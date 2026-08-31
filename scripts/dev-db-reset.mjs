import { copyFile, unlink } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

const root = path.resolve(import.meta.dirname, "..");
const dbFile = path.join(root, "database.sqlite");

console.log("\x1b[36m[DB-RESET] Сброс базы данных SQLite...\x1b[0m");

if (existsSync(dbFile)) {
  const bakFile = path.join(root, "database.sqlite.bak");
  await copyFile(dbFile, bakFile);
  console.log(`\x1b[33m[DB-RESET] Бэкап сохранен в: ${bakFile}\x1b[0m`);
  try { await unlink(dbFile); } catch {}
  try { await unlink(`${dbFile}-wal`); } catch {}
  try { await unlink(`${dbFile}-shm`); } catch {}
}

const proc = spawn(process.execPath, ["server.js"], {
  cwd: root,
  env: { ...process.env, PORT: "5098", HOST: "127.0.0.1", DEMO_MODE: "true" },
  stdio: ["ignore", "pipe", "pipe"],
  windowsHide: true,
});

let output = "";
proc.stdout.on("data", (d) => { output += d.toString(); });
proc.stderr.on("data", (d) => { output += d.toString(); });

for (let i = 0; i < 40; i++) {
  await new Promise((r) => setTimeout(r, 100));
  if (existsSync(dbFile)) {
    console.log("\x1b[32m[DB-RESET] ✅ Чистая база данных успешно создана и инициализирована!\x1b[0m");
    break;
  }
}

proc.kill();
process.exit(0);
