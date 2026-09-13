import { spawn } from "node:child_process";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const projectRoot = path.resolve(import.meta.dirname, "..");
const tempDir = await mkdtemp(path.join(os.tmpdir(), "heew-ai-knowledge-api-smoke-"));
await copyFile(path.join(projectRoot, "database.sqlite"), path.join(tempDir, "database.sqlite"));

const port = 5297;
const baseUrl = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [path.join(projectRoot, "server.js")], {
  cwd: tempDir,
  env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), NODE_ENV: "test" },
  stdio: ["ignore", "pipe", "pipe"],
  windowsHide: true,
});

let stderr = "";
server.stderr.on("data", (chunk) => { stderr += chunk.toString(); });

async function request(url, options = {}, cookie = "") {
  const headers = new Headers(options.headers || {});
  if (cookie) headers.set("Cookie", cookie);
  const response = await fetch(`${baseUrl}${url}`, { ...options, headers });
  return { response, body: await response.json().catch(() => ({})) };
}

async function waitForServer() {
  for (let attempt = 0; attempt < 150; attempt += 1) {
    try { if ((await fetch(`${baseUrl}/api/settings`)).ok) return; } catch { /* starting */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Test server did not start. ${stderr.slice(-2000)}`);
}

try {
  await waitForServer();
  const login = await request("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identifier: "owner@ibolit.ru", password: "owner123" }),
  });
  if (!login.response.ok) throw new Error(`Login failed: ${JSON.stringify(login.body)}`);
  const cookie = (login.response.headers.get("set-cookie") || "").split(";")[0];

  const status = await request("/api/ai/knowledge/status", {}, cookie);
  if (status.response.status !== 200 || !status.body.snapshot?.id || !Array.isArray(status.body.reviews)) {
    throw new Error(`Knowledge status failed: ${status.response.status} ${JSON.stringify(status.body)}`);
  }

  const invalidAction = await request("/api/ai/knowledge/reviews/not-a-review/reopen", { method: "POST" }, cookie);
  if (invalidAction.response.status !== 400) {
    throw new Error(`Invalid review action must return 400, got ${invalidAction.response.status}`);
  }

  const learning = await request("/api/ai/knowledge/learning", {}, cookie);
  if (learning.response.status !== 200 || !learning.body.counts || !Array.isArray(learning.body.patterns)) {
    throw new Error(`Knowledge learning status failed: ${learning.response.status} ${JSON.stringify(learning.body)}`);
  }
  const invalidPatternAction = await request("/api/ai/knowledge/learning/not-a-pattern/reopen", { method: "POST" }, cookie);
  if (invalidPatternAction.response.status !== 400) {
    throw new Error(`Invalid learning action must return 400, got ${invalidPatternAction.response.status}`);
  }

  console.log(JSON.stringify({ ok: true, checks: 4, snapshotId: status.body.snapshot.id }));
} finally {
  if (server.exitCode === null) {
    const exited = new Promise((resolve) => server.once("exit", resolve));
    server.kill("SIGTERM");
    await exited;
  }
  await rm(tempDir, { recursive: true, force: true });
}
