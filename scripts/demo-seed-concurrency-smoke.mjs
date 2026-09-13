import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sqlite3 from "sqlite3";
import { open } from "sqlite";
import { ensureFreshDemoData } from "../src-server/demo/rich-demo-seed-service.js";
import { initializeTestDatabase } from "./test-fixture.mjs";

if (process.argv[2] === "--worker") {
  const db = await open({ filename: process.argv[3], driver: sqlite3.Database });
  try { await ensureFreshDemoData({ db, subdomain: "myclinic", force: true }); }
  finally { await db.close(); }
  process.exit(0);
}

const projectRoot = path.resolve(import.meta.dirname, "..");
const tempDir = await mkdtemp(path.join(os.tmpdir(), "heew-demo-seed-concurrency-"));
const databasePath = path.join(tempDir, "database.sqlite");

function worker() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [import.meta.filename, "--worker", databasePath], { cwd: projectRoot, stdio: "ignore", windowsHide: true });
    child.once("error", reject);
    child.once("exit", (code) => code === 0 ? resolve() : reject(new Error(`Seed worker exited with ${code}`)));
  });
}

async function restartBackendOnce() {
  const port = 5298;
  const child = spawn(process.execPath, [path.join(projectRoot, "server.js")], {
    cwd: tempDir,
    env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), NODE_ENV: "test" },
    stdio: "ignore",
    windowsHide: true,
  });
  try {
    for (let attempt = 0; attempt < 150; attempt += 1) {
      try { if ((await fetch(`http://127.0.0.1:${port}/api/settings`)).ok) return; } catch { /* starting */ }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error("Backend did not start for post-seed migration verification");
  } finally {
    if (child.exitCode === null) {
      const exited = new Promise((resolve) => child.once("exit", resolve));
      child.kill("SIGTERM");
      await exited;
    }
  }
}

try {
  await initializeTestDatabase({ projectRoot, databasePath });
  await Promise.all([worker(), worker()]);
  await restartBackendOnce();
  const db = await open({ filename: databasePath, driver: sqlite3.Database });
  try {
    const duplicateClients = await db.all(
      `SELECT phone_normalized,COUNT(*) count FROM clients
        WHERE clinic_id=(SELECT id FROM clinics WHERE subdomain='myclinic') AND phone_normalized<>''
        GROUP BY phone_normalized HAVING COUNT(*)>1`,
    );
    const duplicatePets = await db.all(
      `SELECT lower(p.alias) alias,c.phone_normalized,COUNT(*) count
         FROM pets p JOIN clients c ON c.id=p.client_id AND c.clinic_id=p.clinic_id
        WHERE p.clinic_id=(SELECT id FROM clinics WHERE subdomain='myclinic')
        GROUP BY lower(p.alias),c.phone_normalized HAVING COUNT(*)>1`,
    );
    if (duplicateClients.length || duplicatePets.length) throw new Error(`Concurrent seed created duplicates: ${JSON.stringify({ duplicateClients, duplicatePets })}`);
    console.log(JSON.stringify({ ok: true, checks: 2 }));
  } finally { await db.close(); }
} finally {
  await rm(tempDir, { recursive: true, force: true });
}
