import { execSync } from "node:child_process";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");

console.log("\x1b[36m======================================================================\x1b[0m");
console.log("\x1b[1m[PRE-FLIGHT] ONE-SHOT VERIFICATION (Definition of Done Guard)\x1b[0m");
console.log("\x1b[36m======================================================================\x1b[0m\n");

const results = [];

function runStep(name, cmd, cwd = root) {
  const t0 = performance.now();
  process.stdout.write(`[RUN] Проверка: \x1b[1m${name}\x1b[0m... `);
  try {
    execSync(cmd, { cwd, stdio: ["ignore", "pipe", "pipe"] });
    const ms = Math.round(performance.now() - t0);
    console.log(`\x1b[32m[PASS] (${ms}ms)\x1b[0m`);
    results.push({ name, status: "PASS", ms });
  } catch (err) {
    const ms = Math.round(performance.now() - t0);
    console.log(`\x1b[31m[FAIL] (${ms}ms)\x1b[0m`);
    const output = err.stderr ? err.stderr.toString() : err.stdout ? err.stdout.toString() : err.message;
    console.log(`\x1b[31m${output.slice(0, 400)}\x1b[0m\n`);
    results.push({ name, status: "FAIL", ms, error: output });
  }
}

// 1. Rust Linter (oxlint)
runStep("Linter (oxlint)", "npx oxlint");

// 2. TypeScript Type Check
runStep("TypeScript Types", "npx tsc --noEmit");

// 3. Backend Syntax
runStep("Backend Syntax (server.js)", "node --check server.js");

// 4. Smoke Test: Auth
runStep("Smoke Test (Auth)", "node scripts/auth-smoke.mjs");

// 5. Smoke Test: Clients
runStep("Smoke Test (Clients)", "node scripts/clients-smoke.mjs");

// 6. Optional UI Healthcheck (configured via HEEW_UI_HEALTHCHECK_SCRIPT)
if (process.env.HEEW_UI_HEALTHCHECK_SCRIPT) {
  runStep("UI Healthcheck", `node "${process.env.HEEW_UI_HEALTHCHECK_SCRIPT}" ${process.env.HEEW_UI_URL || "http://localhost:5173"}`);
}

console.log("\n\x1b[36m======================================================================\x1b[0m");
const allPassed = results.every((r) => r.status === "PASS");

if (allPassed) {
  console.log("\x1b[32m[OK] ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ! Задача полностью соответствует Definition of Done.\x1b[0m");
} else {
  const failed = results.filter((r) => r.status === "FAIL");
  console.log(`\x1b[31m[ERROR] ОБНАРУЖЕНЫ ОШИБКИ (${failed.length}):\x1b[0m`);
  failed.forEach((f) => console.log(`   - \x1b[31m${f.name}\x1b[0m`));
}
console.log("\x1b[36m======================================================================\x1b[0m");

process.exit(allPassed ? 0 : 1);