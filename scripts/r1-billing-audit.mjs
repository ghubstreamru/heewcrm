import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sqlite3 from "sqlite3";
import { open } from "sqlite";
import { seedRichDemoData } from "../src-server/demo/rich-demo-seed-service.js";
import { initializeTestDatabase } from "./test-fixture.mjs";

const root = path.resolve(import.meta.dirname, "..");
const temp = await mkdtemp(path.join(os.tmpdir(), "heew-r1-billing-"));
const databasePath = path.join(temp, "database.sqlite");

console.log("======================================================================");
console.log("R1.5 AUDIT: SAAS PRICING, LIMITS ENFORCEMENT & BILLING ENGINE SUITE");
console.log("======================================================================");
console.log(`[INFO] Setting up isolated SQLite sandbox: ${temp}`);

await initializeTestDatabase({ projectRoot: root, databasePath, sourceDatabase: process.env.R1_BILLING_DATABASE });

// 2. Pre-startup database verification
const db = await open({ filename: databasePath, driver: sqlite3.Database });
await seedRichDemoData({ db });

const ownerAccount = await db.get(
  "SELECT a.id AS account_id, a.email, m.id AS membership_id, m.clinic_id, m.role FROM accounts a JOIN memberships m ON m.account_id = a.id WHERE lower(a.email) = 'demo@heew.ru'"
);

if (!ownerAccount) {
  await db.close();
  throw new Error("[CRITICAL] Baseline fixture missing owner account demo@heew.ru");
}

console.log(`[INFO] Fixture verified: Clinic ${ownerAccount.clinic_id}, Owner Account ID ${ownerAccount.account_id}`);
await db.close();

// 3. Spawn isolated test server
const port = 5596;
const origin = `http://127.0.0.1:${port}`;

const serverProcess = spawn(process.execPath, [path.join(root, "server.js")], {
  cwd: temp,
  env: {
    ...process.env,
    HOST: "127.0.0.1",
    PORT: String(port),
    NODE_ENV: "test",
    DATABASE_PATH: databasePath,
    COOKIE_SECRET: "r1_billing_test_secret_for_cookies_key",
  },
  stdio: ["ignore", "pipe", "pipe"],
});

let serverStderr = "";
let serverStdout = "";
serverProcess.stderr.on("data", (chunk) => {
  serverStderr += chunk.toString();
});
serverProcess.stdout.on("data", (chunk) => {
  serverStdout += chunk.toString();
});

// Wait for server to be responsive
let ready = false;
for (let i = 0; i < 60; i++) {
  try {
    const res = await fetch(`${origin}/api/platform/plans`);
    if (res.ok) {
      ready = true;
      break;
    }
  } catch {
    // waiting
  }
  await new Promise((r) => setTimeout(r, 200));
}

if (!ready) {
  serverProcess.kill("SIGKILL");
  throw new Error(`[CRITICAL] Server failed to start on port ${port}. Error log:\n${serverStderr}\n${serverStdout}`);
}

console.log(`[INFO] Server ready and responsive on ${origin}\n`);

let passedTests = 0;
let failedTests = 0;

function assert(condition, testName, details = "") {
  if (condition) {
    console.log(`[PASS] ${testName}`);
    passedTests++;
  } else {
    console.error(`[FAIL] ${testName} ${details ? "- " + details : ""}`);
    failedTests++;
  }
}

try {
  // -------------------------------------------------------------
  // SUITE 1: Public Plans Catalog
  // -------------------------------------------------------------
  console.log("--- SUITE 1: Public Plans Catalog ---");
  const plansRes = await fetch(`${origin}/api/platform/plans`);
  const plansData = await plansRes.json();

  assert(plansRes.status === 200, "GET /api/platform/plans returns HTTP 200");
  assert(Array.isArray(plansData.plans), "Plans response contains plans array");
  assert(plansData.plans.length === 4, `Expected 4 plans, got ${plansData.plans.length}`);

  const planCodes = plansData.plans.map((p) => p.code);
  assert(
    planCodes.includes("solo") && planCodes.includes("clinic") && planCodes.includes("hospital") && planCodes.includes("network"),
    "Catalog contains solo, clinic, hospital, and network plans"
  );

  const solo = plansData.plans.find((p) => p.code === "solo");
  assert(solo?.priceMonthlyRub === 1490 || solo?.price_monthly_rub === 1490, "Solo plan monthly price is 1 490 RUB");
  assert(solo?.limits?.max_active_doctors === 2, "Solo plan doctor quota is 2");

  const clinic = plansData.plans.find((p) => p.code === "clinic");
  assert(clinic?.priceMonthlyRub === 3990 || clinic?.price_monthly_rub === 3990, "Clinic plan monthly price is 3 990 RUB");
  assert(clinic?.limits?.max_active_doctors === 6, "Clinic plan doctor quota is 6");

  // -------------------------------------------------------------
  // SUITE 2: Authentication & Subscription Status
  // -------------------------------------------------------------
  console.log("\n--- SUITE 2: Authentication & Subscription Status ---");

  // Login as owner using identifier and owner123
  const loginRes = await fetch(`${origin}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identifier: "demo@heew.ru", password: "owner123" }),
  });
  const cookieHeader = (loginRes.headers.get("set-cookie") || "").split(";")[0];
  assert(loginRes.status === 200, "Owner successfully authenticated with identifier 'demo@heew.ru'");

  const subRes = await fetch(`${origin}/api/platform/subscription`, {
    headers: { Cookie: cookieHeader },
  });
  const subData = await subRes.json();

  assert(subRes.status === 200, "GET /api/platform/subscription returns HTTP 200 for authenticated clinic owner");
  assert(Boolean(subData.subscription), "Subscription payload contains subscription object");
  assert(subData.subscription?.clinicId === ownerAccount.clinic_id, `Subscription clinic ID matches (${ownerAccount.clinic_id})`);
  assert(
    ["trialing", "active"].includes(subData.subscription?.status),
    `Subscription has valid active/trialing status (${subData.subscription?.status})`
  );
  assert(subData.subscription?.usage !== undefined, "Subscription usage counters returned");
  assert(typeof subData.subscription?.usage?.activeDoctorsCount === "number", "Active doctors count is reported");

  // -------------------------------------------------------------
  // SUITE 3: Quota Check Endpoint
  // -------------------------------------------------------------
  console.log("\n--- SUITE 3: Quota Check Endpoint ---");
  const quotaRes = await fetch(`${origin}/api/platform/subscription/check-limit?resource=doctor_seats`, {
    headers: { Cookie: cookieHeader },
  });
  const quotaData = await quotaRes.json();
  assert(quotaRes.status === 200, "GET /api/platform/subscription/check-limit returns HTTP 200");
  assert(typeof quotaData.allowed === "boolean", "Quota check returns boolean allowed");

  // -------------------------------------------------------------
  // SUITE 4: Doctor Seats Limit Enforcement Gate (Zero 500)
  // -------------------------------------------------------------
  console.log("\n--- SUITE 4: Doctor Seats Limit Enforcement Gate ---");
  const testDb = await open({ filename: databasePath, driver: sqlite3.Database });

  // Switch clinic subscription to 'solo' plan (max 2 doctors)
  await testDb.run(
    "UPDATE clinic_subscriptions SET plan_code = 'solo' WHERE clinic_id = ?",
    [ownerAccount.clinic_id]
  );

  // Ensure clinic already has at least 2 doctors
  const doctors = await testDb.all(
    "SELECT id, role FROM memberships WHERE clinic_id = ? AND role = 'doctor' AND is_banned = 0",
    [ownerAccount.clinic_id]
  );

  // Pick a non-doctor member or create one
  let nonDoctor = await testDb.get(
    "SELECT id, role FROM memberships WHERE clinic_id = ? AND role NOT IN ('doctor', 'clinic_owner') AND is_banned = 0 LIMIT 1",
    [ownerAccount.clinic_id]
  );

  if (!nonDoctor) {
    const fakeAcc = await testDb.run(
      "INSERT INTO accounts (email, password_hash) VALUES ('assistant_test@test.local', 'mock_hash')"
    );
    const fakeMem = await testDb.run(
      "INSERT INTO memberships (account_id, clinic_id, role, username) VALUES (?, ?, 'assistant', 'Test Assistant')",
      [fakeAcc.lastID, ownerAccount.clinic_id]
    );
    nonDoctor = { id: fakeMem.lastID, role: "assistant" };
  }

  // If there are less than 2 doctors, promote existing to reach 2
  if (doctors.length < 2) {
    const needed = 2 - doctors.length;
    const candidates = await testDb.all(
      "SELECT id FROM memberships WHERE clinic_id = ? AND role NOT IN ('doctor', 'clinic_owner') AND id != ? LIMIT ?",
      [ownerAccount.clinic_id, nonDoctor.id, needed]
    );
    for (const c of candidates) {
      await testDb.run("UPDATE memberships SET role = 'doctor' WHERE id = ?", [c.id]);
    }
  }

  await testDb.close();

  // Now clinic has >= 2 doctors. Attempting to promote nonDoctor to 'doctor' MUST fail with 403 limit_exceeded
  const promoteRes = await fetch(`${origin}/api/clinic/members/${nonDoctor.id}/role`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookieHeader,
    },
    body: JSON.stringify({ role: "doctor" }),
  });

  const promoteData = await promoteRes.json();
  assert(
    promoteRes.status === 403,
    `Promoting doctor exceeding solo quota returned HTTP 403 (actual: ${promoteRes.status})`
  );
  assert(
    promoteData.code === "limit_exceeded",
    `Error code is 'limit_exceeded' (actual: ${promoteData.code})`
  );
  assert(
    promoteData.error && promoteData.error.includes("Лимит активных врачей"),
    `Clear Russian explanatory message: "${promoteData.error}"`
  );

  // -------------------------------------------------------------
  // SUITE 5: Invoice Creation & Idempotent Payments
  // -------------------------------------------------------------
  console.log("\n--- SUITE 5: Invoice Creation & Idempotent Payments ---");

  const invoiceRes = await fetch(`${origin}/api/platform/subscription/invoice`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookieHeader,
    },
    body: JSON.stringify({
      planCode: "hospital",
      billingPeriod: "monthly",
      paymentMethod: "card",
    }),
  });
  const invoiceData = await invoiceRes.json();

  assert(invoiceRes.status === 201, "Invoice created successfully with HTTP 201");
  assert(Boolean(invoiceData.invoice?.id), "Invoice has unique ID");
  assert(invoiceData.invoice?.plan_code === "hospital", "Invoice plan code is hospital");
  assert(invoiceData.invoice?.amount_rub === 7990, "Invoice amount matches hospital plan (7 990 RUB)");

  // Payment with Idempotency-Key
  const testIdempotencyKey = `idemp_${Date.now()}_test`;
  const payRes = await fetch(`${origin}/api/platform/subscription/pay`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": testIdempotencyKey,
      Cookie: cookieHeader,
    },
    body: JSON.stringify({
      invoiceId: invoiceData.invoice.id,
      paymentProvider: "yookassa",
      providerPaymentId: `yk_${Date.now()}`,
    }),
  });
  const payData = await payRes.json();

  assert(payRes.status === 201, "Payment processed successfully with HTTP 201");
  assert(payData.success === true, "Payment marked success: true");
  assert(payData.payment?.status === "succeeded", "Payment status is succeeded");

  // Verify Subscription updated to active and hospital
  const subAfterPay = await fetch(`${origin}/api/platform/subscription`, {
    headers: { Cookie: cookieHeader },
  });
  const subAfterPayData = await subAfterPay.json();
  assert(subAfterPayData.subscription.status === "active", "Subscription status transitioned to active");
  assert(subAfterPayData.subscription.planCode === "hospital", "Subscription plan upgraded to hospital");

  // Re-sending payment with the SAME Idempotency-Key MUST be idempotent (HTTP 200, isDuplicate: true)
  const replayRes = await fetch(`${origin}/api/platform/subscription/pay`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": testIdempotencyKey,
      Cookie: cookieHeader,
    },
    body: JSON.stringify({
      invoiceId: invoiceData.invoice.id,
      paymentProvider: "yookassa",
    }),
  });
  const replayData = await replayRes.json();

  assert(replayRes.status === 200, "Replay payment returned HTTP 200");
  assert(replayData.isDuplicate === true, "Replay payment flagged as duplicate without double charging");

  // -------------------------------------------------------------
  // SUITE 6: Refund Lifecycle
  // -------------------------------------------------------------
  console.log("\n--- SUITE 6: Refund Lifecycle ---");
  const refundRes = await fetch(`${origin}/api/platform/subscription/refund`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookieHeader,
    },
    body: JSON.stringify({
      paymentId: payData.payment.id,
      reason: "Клиент передумал в рамках 90-дневной гарантии",
    }),
  });
  const refundData = await refundRes.json();

  assert(refundRes.status === 200, "Refund request completed with HTTP 200");
  assert(refundData.status === "refunded", "Refund marked payment status as refunded");

  // -------------------------------------------------------------
  // SUITE 7: Grace Period Verification
  // -------------------------------------------------------------
  console.log("\n--- SUITE 7: Grace Period Verification ---");
  const graceDb = await open({ filename: databasePath, driver: sqlite3.Database });

  // Move period end to yesterday
  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  await graceDb.run(
    "UPDATE clinic_subscriptions SET current_period_ends_at = ?, grace_period_ends_at = NULL WHERE clinic_id = ?",
    [yesterday, ownerAccount.clinic_id]
  );
  await graceDb.close();

  const graceRes = await fetch(`${origin}/api/platform/subscription`, {
    headers: { Cookie: cookieHeader },
  });
  const graceData = await graceRes.json();

  assert(graceData.subscription.status === "past_due", "Expired subscription transitioned to past_due");
  assert(graceData.subscription.isGracePeriodActive === true, "7-day grace period is active");
  assert(Boolean(graceData.subscription.gracePeriodEndsAt), "Grace period end date is calculated");

} catch (err) {
  console.error("[CRITICAL UNCAUGHT ERROR]:", err);
  failedTests++;
} finally {
  console.log("\n[INFO] Tearing down test server and temporary database...");
  serverProcess.kill("SIGKILL");
  try {
    await rm(temp, { recursive: true, force: true });
  } catch {
    // ignore
  }
}

console.log("\n======================================================================");
console.log(`TOTAL SUITES: 7 | PASSED: ${passedTests} | FAILED: ${failedTests}`);
console.log("======================================================================");

if (failedTests > 0) {
  process.exit(1);
} else {
  console.log("[STATUS] All R1.5 SaaS billing and limits checks PASSED successfully.\n");
  process.exit(0);
}
