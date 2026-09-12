import { spawn } from "node:child_process";
import { copyFile } from "node:fs/promises";
import path from "node:path";
import sqlite3 from "sqlite3";
import { open } from "sqlite";

export async function initializeTestDatabase({ projectRoot, databasePath, sourceDatabase }) {
  if (sourceDatabase) {
    await copyFile(sourceDatabase, databasePath);
    return;
  }

  const bootstrap = spawn(process.execPath, [path.join(projectRoot, "server.js")], {
    cwd: path.dirname(databasePath),
    env: {
      ...process.env,
      HOST: "127.0.0.1",
      PORT: "0",
      NODE_ENV: "test",
      DATABASE_PATH: databasePath,
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  let stdout = "";
  let stderr = "";
  bootstrap.stdout.on("data", (chunk) => { stdout += chunk.toString(); });
  bootstrap.stderr.on("data", (chunk) => { stderr += chunk.toString(); });

  try {
    for (let attempt = 0; attempt < 600; attempt += 1) {
      if (stdout.includes("Сервер запущен")) break;
      if (bootstrap.exitCode !== null) throw new Error(`Fixture bootstrap failed: ${stderr || stdout}`);
      if (attempt === 599) throw new Error(`Fixture bootstrap timed out: ${stderr || stdout}`);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  } finally {
    if (bootstrap.exitCode === null) {
      bootstrap.kill("SIGINT");
      await new Promise((resolve) => bootstrap.once("exit", resolve));
    }
  }

  const fixture = await open({ filename: databasePath, driver: sqlite3.Database });
  try {
    await fixture.get("PRAGMA wal_checkpoint(TRUNCATE)");
    const integrity = await fixture.get("PRAGMA integrity_check");
    if (integrity?.integrity_check !== "ok") throw new Error("Fresh test database failed integrity_check");
  } finally {
    await fixture.close();
  }
}
