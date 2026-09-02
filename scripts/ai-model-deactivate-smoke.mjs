import assert from "node:assert/strict";
import { open } from "sqlite";
import sqlite3 from "sqlite3";
import { initializeAiPlatform, createAiPlatform } from "../src-server/ai/platform.js";

const db = await open({ filename: ":memory:", driver: sqlite3.Database });
await db.exec("PRAGMA foreign_keys=ON");
await db.exec(`
  CREATE TABLE clinics(id INTEGER PRIMARY KEY,subdomain TEXT);
  CREATE TABLE accounts(id INTEGER PRIMARY KEY,name TEXT);
  CREATE TABLE memberships(id INTEGER PRIMARY KEY,account_id INTEGER,clinic_id INTEGER,role TEXT,is_banned INTEGER DEFAULT 0);
  CREATE TABLE audit_log(id INTEGER PRIMARY KEY AUTOINCREMENT,clinic_id INTEGER,account_id INTEGER,membership_id INTEGER,action TEXT,entity_type TEXT,entity_id TEXT,payload TEXT DEFAULT '{}',created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
  INSERT INTO accounts (id,name) VALUES (10,'Admin'),(20,'Owner');
`);
await initializeAiPlatform(db);

const platform = createAiPlatform(db);
const actor = { accountId: 10, membershipId: 100 };

// Create two providers
const p1 = await platform.saveProvider({ code: "openai_main", name: "OpenAI", type: "openai", apiKey: "sk-test1234567890abcdef1234567890ab" }, actor);
const p2 = await platform.saveProvider({ code: "anthropic_main", name: "Anthropic", type: "anthropic", apiKey: "sk-ant-test1234567890abcdef1234567890" }, actor);

// Create two models under different providers
const m1 = await platform.saveModel({ providerId: p1.id, code: "gpt_balanced", modelId: "gpt-4o-balanced", name: "GPT-4o Balanced", capabilities: ["text","tools"], dataClasses: ["general","operational"], qualityTier: "balanced", speedTier: "balanced", status: "published", inputPrice: 500000, outputPrice: 2000000 }, actor);
const m2 = await platform.saveModel({ providerId: p2.id, code: "claude_balanced", modelId: "claude-3.5-balanced", name: "Claude 3.5 Balanced", capabilities: ["text","tools"], dataClasses: ["general","operational"], qualityTier: "balanced", speedTier: "balanced", status: "published", inputPrice: 600000, outputPrice: 3000000 }, actor);

let checks = 0;
const check = (v, msg) => { assert.ok(v, msg); checks++; };

// 1. Both models are published
check(m1.status === "published", "m1 published");
check(m2.status === "published", "m2 published");

// 2. Set up two tenants: one with m1 as default, one with m2
const owner = { accountId: 20, membershipId: 200 };
await db.run("INSERT INTO clinics (id,subdomain) VALUES (1,'c1')");
await db.run("INSERT INTO clinics (id,subdomain) VALUES (2,'c2')");
await db.run("INSERT INTO memberships (id,account_id,clinic_id,role) VALUES (200,20,1,'clinic_owner')");
await db.run("INSERT INTO memberships (id,account_id,clinic_id,role) VALUES (201,20,2,'clinic_owner')");
const owner2 = { accountId: 20, membershipId: 201 };
await platform.saveTenantSettings(1, { routingMode: "manual", defaultModelId: m1.id, monthlyCreditLimit: 500, retentionDays: 30, enabled: true }, owner);
await platform.saveTenantSettings(2, { routingMode: "manual", defaultModelId: m2.id, monthlyCreditLimit: 500, retentionDays: 30, enabled: true }, owner2);

// Verify defaults
const t1 = await db.get("SELECT default_model_id FROM ai_tenant_settings WHERE clinic_id=1");
const t2 = await db.get("SELECT default_model_id FROM ai_tenant_settings WHERE clinic_id=2");
check(t1.default_model_id === m1.id, "tenant 1 defaults to m1");
check(t2.default_model_id === m2.id, "tenant 2 defaults to m2");

// 3. Deactivate m1 — tenant 1 should be reassigned to m2 (only other published model available)
const deactivated = await platform.deleteModel(m1.id, actor);
check(deactivated.status === "deactivated", "m1 deactivated");
check(deactivated.reassignedTenants.length === 1, "1 tenant reassigned");
check(deactivated.reassignedTenants[0].fallbackModelId === m2.id, "reassigned to m2");

// 4. Verify DB state
const t1After = await db.get("SELECT default_model_id FROM ai_tenant_settings WHERE clinic_id=1");
const t2After = await db.get("SELECT default_model_id FROM ai_tenant_settings WHERE clinic_id=2");
check(t1After.default_model_id === m2.id, "tenant 1 now points to m2");
check(t2After.default_model_id === m2.id, "tenant 2 still points to m2");

// 5. Deactivating again is idempotent
const idempotent = await platform.deleteModel(m1.id, actor);
check(idempotent.status === "deactivated", "idempotent deactivate");

// 6. Admin catalog still shows deactivated models
const catalog = await platform.adminCatalog();
const deactivatedInCatalog = catalog.models.find(m => m.id === m1.id);
check(deactivatedInCatalog.status === "deactivated", "deactivated model visible in admin catalog");

// 7. Tenant catalog (for clinic 2) should NOT show deactivated model
const tenantCat = await platform.tenantCatalog(2);
const visible = tenantCat.models.find(m => m.id === m1.id);
check(!visible, "deactivated model absent from tenant catalog");

// 8. Audit log
const auditEntries = await db.all("SELECT action FROM audit_log WHERE entity_type='ai_platform_model'");
check(auditEntries.some(e => e.action === "ai_platform_model.deactivate"), "deactivate audit logged");

console.log(`AI model deactivate smoke passed: ${checks} checks OK`);
await db.close();
