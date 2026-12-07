import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { open } from "sqlite";
import sqlite3 from "sqlite3";
import { createAiPlatform, initializeAiPlatform } from "../src-server/ai/platform.js";

const temp = await mkdtemp(path.join(os.tmpdir(), "heew-proxyapi-"));
const key = "platform-smoke-secret-key";

function jsonResponse(status, body) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

async function openDb(name) {
  return open({ filename: path.join(temp, name), driver: sqlite3.Database });
}

async function testMigration() {
  const db = await openDb("migrate.sqlite");
  await db.exec(`
    PRAGMA foreign_keys=OFF;
    CREATE TABLE clinics (id INTEGER PRIMARY KEY);
    CREATE TABLE accounts (id INTEGER PRIMARY KEY);
    CREATE TABLE memberships (id INTEGER PRIMARY KEY);
    CREATE TABLE clinic_roles (id INTEGER PRIMARY KEY);
    CREATE TABLE ai_platform_providers (
      id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, type TEXT NOT NULL CHECK(type IN ('openai','anthropic','google','openai_compatible')),
      name TEXT NOT NULL, base_url TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','deactivated')),
      created_by_account_id INTEGER, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, deactivated_at DATETIME
    );
    CREATE TABLE ai_platform_credentials (
      provider_id TEXT PRIMARY KEY REFERENCES ai_platform_providers(id) ON DELETE CASCADE,
      secret_encrypted TEXT NOT NULL, key_hint TEXT NOT NULL, updated_by_account_id INTEGER,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    INSERT INTO ai_platform_providers (id,code,type,name,base_url,status) VALUES ('old','openai_main','openai','OpenAI','https://api.openai.com/v1','active');
    INSERT INTO ai_platform_credentials (provider_id,secret_encrypted,key_hint) VALUES ('old','v1.secret','••••cret');
  `);
  await initializeAiPlatform(db);
  const providers = await db.get("SELECT COUNT(*) total FROM ai_platform_providers");
  const credentials = await db.get("SELECT COUNT(*) total FROM ai_platform_credentials");
  const schema = await db.get("SELECT sql FROM sqlite_master WHERE type='table' AND name='ai_platform_providers'");
  assert.equal(providers.total, 0);
  assert.equal(credentials.total, 0);
  assert.match(schema.sql, /'proxyapi'/);
  assert.doesNotMatch(schema.sql, /'openai'/);
  await db.close();
}

async function testRuntime() {
  const db = await openDb("runtime.sqlite");
  await db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE clinics (id INTEGER PRIMARY KEY, subdomain TEXT, name TEXT);
    CREATE TABLE accounts (id INTEGER PRIMARY KEY);
    CREATE TABLE memberships (id INTEGER PRIMARY KEY);
    CREATE TABLE clinic_roles (id INTEGER PRIMARY KEY);
    INSERT INTO clinics (id, subdomain, name) VALUES (1, 'myclinic', 'Demo');
    CREATE TABLE audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER, account_id INTEGER, membership_id INTEGER,
      action TEXT, entity_type TEXT, entity_id TEXT, payload TEXT
    );
  `);
  await initializeAiPlatform(db);
  const calls = [];
  let inputRub = 10.5;
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    const href = String(url);
    const body = options.body && typeof options.body === "string" ? JSON.parse(options.body) : null;
    if (href === "https://proxyapi.ru/models/browse") {
      const payload = JSON.stringify({ rows: [
        { key: "openai/gpt-5.4-mini", displayName: "GPT mini", category: "text", contextTokens: 128000, inputModalities: ["text"], capabilities: ["structured"], breakdown: [{ key: "input_tokens", price: inputRub }, { key: "output_tokens", price: 20 }] },
        { key: "openai/gpt-4o-mini-transcribe", displayName: "Transcribe", category: "stt", breakdown: [{ key: "input_seconds", price: 1.55, hint: "за 1 минуту" }] },
      ] });
      const escaped = payload.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
      return { ok: true, status: 200, text: async () => escaped, json: async () => ({}) };
    }
    if (href.endsWith("/models")) return jsonResponse(200, { data: [{ id: "openai/gpt-5.4-mini" }, { id: "openai/gpt-4o-mini-transcribe" }, { id: "bad id" }] });
    if (href.endsWith("/chat/completions")) {
      assert.equal(options.headers.authorization, `Bearer ${key}`);
      if (body.model === "fail-auth") return jsonResponse(401, { error: `secret ${key}` });
      if (body.model === "fail-rate") return jsonResponse(429, { error: "slow down" });
      const content = body.response_format ? "{\"ok\":true}" : "Ответ клиники";
      return jsonResponse(200, { choices: [{ message: { content } }], usage: { prompt_tokens: 11, completion_tokens: 7 } });
    }
    if (href.endsWith("/audio/transcriptions")) {
      assert.equal(options.headers.authorization, `Bearer ${key}`);
      return jsonResponse(200, { text: "Температура нормальная" });
    }
    return jsonResponse(500, { error: key });
  };
  const platform = createAiPlatform(db, { fetchImpl });
  const actor = { accountId: null, membershipId: null, clinicId: 1, permissions: [] };
  const provider = await platform.saveProvider({ code: "proxyapi_main", name: "ProxyAPI", type: "proxyapi", apiKey: key }, actor);
  await assert.rejects(() => platform.saveProvider({ code: "legacy_openai", name: "OpenAI", type: "openai", apiKey: key }, actor), (error) => error.code === "invalid_provider_type");
  await assert.rejects(() => platform.saveProvider({ code: "custom_proxy", name: "Custom", type: "proxyapi", baseUrl: "https://example.com/v1", apiKey: key }, actor), (error) => error.code === "invalid_base_url");
  const synced = await platform.syncModels(provider.id, { creditMultiplierBps: 12500 }, actor);
  assert.equal(synced.created, 2);
  assert.equal(synced.skipped, 1);
  const text = synced.models.find((item) => item.modelId === "openai/gpt-5.4-mini");
  const audio = synced.models.find((item) => item.modelId === "openai/gpt-4o-mini-transcribe");
  assert.equal(text.status, "draft");
  assert.equal(text.inputPrice, Math.round(10.5 * 1_000_000));
  assert.equal(text.outputPrice, 20_000_000);
  assert.equal(text.priceUnit, "tokens");
  assert.deepEqual(text.dataClasses, ["general"]);
  assert.deepEqual(text.capabilities, ["text", "structured_output"]);
  assert.deepEqual(audio.capabilities, ["audio"]);
  assert.equal(audio.priceUnit, "minute");
  assert.equal(audio.inputPrice, Math.round(1.55 * 1_000_000));
  const again = await platform.syncModels(provider.id, {}, actor);
  assert.equal(again.created, 0);
  assert.equal(again.skipped, 3);
  await platform.saveModel({ id: text.id, capabilities: ["text", "structured_output"], dataClasses: ["general"], status: "published", creditMultiplierBps: 15000 }, actor);
  inputRub = 12;
  const repriced = await platform.syncModels(provider.id, { creditMultiplierBps: 10000 }, actor);
  const repricedText = repriced.models.find((item) => item.modelId === "openai/gpt-5.4-mini");
  assert.equal(repriced.updated, 1);
  assert.equal(repricedText.inputPrice, 12_000_000);
  assert.equal(repricedText.creditMultiplierBps, 15000);
  await platform.saveModel({ id: text.id, capabilities: ["text", "structured_output"], dataClasses: ["general"], status: "published" }, actor);
  await platform.saveModel({ id: audio.id, capabilities: ["audio"], dataClasses: ["personal"], status: "published" }, actor);
  const chat = await platform.run({ prompt: "Что с питомцем?", purpose: "chat", dataClasses: ["general"], modelId: text.id }, actor);
  assert.equal(chat.answer, "Ответ клиники");
  assert.equal(chat.usage.inputTokens, 11);
  assert.equal(chat.usage.outputTokens, 7);
  const chatCall = calls.find((call) => call.url.endsWith("/chat/completions"));
  assert.equal(chatCall.url, "https://api.proxyapi.ru/v1/chat/completions");
  const chatBody = JSON.parse(chatCall.options.body);
  assert.equal(chatBody.model, "openai/gpt-5.4-mini");
  assert.equal(chatBody.response_format, undefined);
  assert.ok(chatBody.messages.some((message) => message.role === "user"));
  const draft = await platform.run({ prompt: "Собери черновик представления", purpose: "builder", dataClasses: ["general"], modelId: text.id }, actor);
  assert.equal(draft.answer, "{\"ok\":true}");
  const builderCall = calls.filter((call) => call.url.endsWith("/chat/completions")).at(-1);
  assert.deepEqual(JSON.parse(builderCall.options.body).response_format, { type: "json_object" });
  const transcript = await platform.transcribeAudio({ audioBase64: Buffer.from("voice").toString("base64"), mimeType: "audio/webm", modelId: audio.id }, actor);
  assert.equal(transcript.transcript, "Температура нормальная");
  assert.ok(calls.some((call) => call.url === "https://api.proxyapi.ru/v1/audio/transcriptions"));
  const unauthorized = await platform.saveModel({ providerId: provider.id, code: "fail_auth", modelId: "fail-auth", name: "Отказ ключа", capabilities: ["text"], dataClasses: ["general"], status: "published", inputPrice: 1, outputPrice: 1 }, actor);
  await assert.rejects(() => platform.run({ prompt: "Проверка ключа", modelId: unauthorized.id, dataClasses: ["general"] }, actor), (error) => {
    assert.equal(error.code, "provider_unauthorized");
    assert.equal(error.status, 401);
    assert.equal(error.message.includes(key), false);
    return true;
  });
  const limited = await platform.saveModel({ providerId: provider.id, code: "fail_rate", modelId: "fail-rate", name: "Лимит", capabilities: ["text"], dataClasses: ["general"], status: "published", inputPrice: 1, outputPrice: 1 }, actor);
  await assert.rejects(() => platform.run({ prompt: "Проверка лимита", modelId: limited.id, dataClasses: ["general"] }, actor), (error) => error.code === "provider_rate_limited" && error.status === 429);
  const leak = await db.get("SELECT COUNT(*) total FROM audit_log WHERE payload LIKE ?", [`%${key}%`]);
  assert.equal(leak.total, 0);
  await db.close();
}

try {
  await testMigration();
  await testRuntime();
  console.log("ProxyAPI runtime smoke passed: migration, chat completions, JSON mode, transcription, model sync and safe provider errors.");
} finally {
  await rm(temp, { recursive: true, force: true, maxRetries: 2, retryDelay: 100 }).catch((error) => {
    if (error.code !== "EBUSY") throw error;
  });
}
