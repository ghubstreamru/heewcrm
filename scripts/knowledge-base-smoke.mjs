import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { initializeTestDatabase } from "./test-fixture.mjs";

const root = path.resolve(import.meta.dirname, "..");
const temp = await mkdtemp(path.join(os.tmpdir(), "heew-knowledge-base-"));
const databasePath = path.join(temp, "database.sqlite");
const port = 5624;
const origin = `http://127.0.0.1:${port}`;
await initializeTestDatabase({ projectRoot: root, databasePath });

const server = spawn(process.execPath, [path.join(root, "server.js")], {
  cwd: temp,
  env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), NODE_ENV: "test", DATABASE_PATH: databasePath },
  stdio: ["ignore", "pipe", "pipe"],
  windowsHide: true,
});
let stderr = "";
server.stderr.on("data", (chunk) => { stderr += chunk.toString(); });

async function request(pathname, options = {}, cookie = "") {
  const headers = new Headers(options.headers || {});
  if (cookie) headers.set("Cookie", cookie);
  const response = await fetch(`${origin}${pathname}`, { ...options, headers });
  return { response, body: await response.json().catch(() => ({})) };
}
const json = (method, body) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

try {
  for (let attempt = 0; attempt < 300; attempt += 1) {
    try { if ((await fetch(`${origin}/api/knowledge`)).ok) break; } catch {}
    if (attempt === 299) throw new Error(`Knowledge base smoke server did not start: ${stderr}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  const catalog = await request("/api/knowledge");
  assert.equal(catalog.response.status, 200);
  assert.equal(catalog.body.categories.length, 15);
  assert.equal(catalog.body.categories.flatMap((category) => category.articles).length, 119);
  assert.equal(catalog.body.categories.flatMap((category) => category.articles).filter((article) => article.status === "published").length, 3);

  const first = await request("/api/knowledge/articles/first-60-minutes");
  assert.equal(first.response.status, 200);
  assert.equal(first.body.article.code, "KB-001");
  assert.equal(first.body.article.title, "Быстрый старт владельца: первые 60 минут");
  assert.ok(first.body.article.bodyMarkdown.length > 5000);
  const second = await request("/api/knowledge/articles/interface-and-navigation");
  assert.equal(second.response.status, 200);
  assert.equal(second.body.article.code, "KB-002");
  assert.ok(second.body.article.bodyMarkdown.length > 5000);
  assert.match(second.body.article.bodyMarkdown, /Ctrl\+K/);
  const third = await request("/api/knowledge/articles/first-working-day-checklist");
  assert.equal(third.response.status, 200);
  assert.equal(third.body.article.code, "KB-003");
  assert.ok(third.body.article.bodyMarkdown.length > 7000);
  assert.match(third.body.article.bodyMarkdown, /Когда клиника ещё не готова к запуску/);
  assert.equal((await request("/api/knowledge/articles/where-to-get-help")).response.status, 404);
  assert.equal((await request("/api/admin/knowledge")).response.status, 401);

  const login = await request("/api/auth/login", json("POST", { identifier: "admin@heew.ru", password: "admin123" }));
  assert.equal(login.response.status, 200, JSON.stringify(login.body));
  const cookie = (login.response.headers.get("set-cookie") || "").split(";")[0];
  const adminCatalog = await request("/api/admin/knowledge", {}, cookie);
  assert.equal(adminCatalog.response.status, 200);
  const draft = adminCatalog.body.articles.find((article) => article.code === "KB-004");
  assert.ok(draft);

  const saved = await request(`/api/admin/knowledge/articles/${draft.id}`, json("PUT", {
    title: draft.title,
    summary: "Проверка редакционного жизненного цикла",
    bodyMarkdown: "### Проверка\n\nСодержимое тестовой статьи.",
  }), cookie);
  assert.equal(saved.response.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.article.status, "draft");

  const published = await request(`/api/admin/knowledge/articles/${draft.id}/publish`, { method: "POST" }, cookie);
  assert.equal(published.response.status, 200, JSON.stringify(published.body));
  assert.equal((await request("/api/knowledge/articles/where-to-get-help")).response.status, 200);

  const archived = await request(`/api/admin/knowledge/articles/${draft.id}/archive`, { method: "POST" }, cookie);
  assert.equal(archived.response.status, 200);
  assert.equal((await request("/api/knowledge/articles/where-to-get-help")).response.status, 404);
  const editArchived = await request(`/api/admin/knowledge/articles/${draft.id}`, json("PUT", {
    title: draft.title, summary: "", bodyMarkdown: "Нельзя изменить",
  }), cookie);
  assert.equal(editArchived.response.status, 400);
  const restored = await request(`/api/admin/knowledge/articles/${draft.id}/restore`, { method: "POST" }, cookie);
  assert.equal(restored.response.status, 200);
  assert.equal(restored.body.article.status, "draft");
  assert.equal((await request(`/api/admin/knowledge/articles/${draft.id}/restore`, { method: "POST" }, cookie)).response.status, 400);

  assert.doesNotMatch(stderr, /SQLITE_(?:ERROR|CONSTRAINT)|Необработанная ошибка API/);
  console.log("Knowledge base smoke: 15 категорий, 119 статей, 3 публикации, RBAC и жизненный цикл — PASS");
} finally {
  if (server.exitCode === null) {
    server.kill("SIGINT");
    await new Promise((resolve) => server.once("exit", resolve));
  }
  await rm(temp, { recursive: true, force: true });
}
