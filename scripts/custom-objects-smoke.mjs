import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { open } from "sqlite";
import sqlite3 from "sqlite3";
import { sanitizeForAiContext } from "../src-server/permissions/data-redaction.js";

const projectRoot = path.resolve(import.meta.dirname, "..");
const tempDir = await mkdtemp(path.join(os.tmpdir(), "heew-custom-objects-smoke-"));
const port = 5320;
const baseUrl = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [path.join(projectRoot, "server.js")], {
  cwd: tempDir,
  env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), NODE_ENV: "test", HEEW_DEMO_MODE: "1" },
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
const json = (method, body) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
async function login(identifier, password) {
  const result = await request("/api/auth/login", json("POST", { identifier, password }));
  assert.equal(result.response.status, 200, `Login failed: ${JSON.stringify(result.body)}`);
  return (result.response.headers.get("set-cookie") || "").split(";")[0];
}
async function waitForServer() {
  for (let attempt = 0; attempt < 300; attempt += 1) {
    try { if ((await fetch(`${baseUrl}/api/settings`)).ok) return; } catch { /* starting */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Server did not start: ${stderr}`);
}

const insuranceDefinition = {
  singularLabel: "Страховой случай",
  pluralLabel: "Страховые случаи",
  code: "insurance_case",
  icon: "shield-check",
  description: "Страховые обращения клиентов",
  reason: "Custom object smoke create",
  fields: [
    { code: "case_number", label: "Номер случая", dataType: "text", isRequired: true, isUnique: true },
    { code: "incident_date", label: "Дата события", dataType: "date", isRequired: true },
    { code: "claim_status", label: "Статус", dataType: "select", isRequired: true, validation: { options: [{ code: "new", label: "Новый" }, { code: "closed", label: "Закрыт" }] } },
    { code: "description", label: "Описание", dataType: "long_text", isSensitive: true },
  ],
  relations: [
    { code: "client", label: "Клиент", reverseLabel: "Страховые случаи", targetObjectCode: "client", isRequired: true },
    { code: "pet", label: "Питомец", reverseLabel: "Страховые случаи", targetObjectCode: "pet", isRequired: true },
  ],
};

try {
  assert.deepEqual(sanitizeForAiContext({ values: { public: "ok", secret: "raw" } }, [{ code: "public" }, { code: "secret", isSensitive: true }], false).values, { public: "ok", secret: "••••" });
  await waitForServer();
  const ownerCookie = await login("owner@ibolit.ru", "owner123");
  const doctorCookie = await login("anna@ibolit.ru", "doctor123");

  const created = await request("/api/custom-objects", json("POST", insuranceDefinition), ownerCookie);
  assert.equal(created.response.status, 201);
  assert.equal(created.body.object.code, "insurance_case");

  const schema = await request("/api/custom-objects/insurance_case", {}, ownerCookie);
  assert.equal(schema.response.status, 200);
  assert.equal(schema.body.fields.filter((field) => field.isProtected).length, 5);
  assert.deepEqual(schema.body.relations.map((relation) => relation.code).sort(), ["client", "pet"]);
  const metadataSchema = await request("/api/metadata/schema/insurance_case", {}, ownerCookie);
  assert.equal(metadataSchema.response.status, 200);
  assert.ok(metadataSchema.body.views.length >= 1);

  const clients = await request("/api/clients?limit=1", {}, ownerCookie);
  const pets = await request("/api/pets?limit=1", {}, ownerCookie);
  const clientId = String(clients.body.items[0].id);
  const petId = String(pets.body.items[0].id);
  const recordPayload = { values: { case_number: "INS-001", incident_date: "2026-07-16", claim_status: "new", description: "Первичное обращение" }, relations: { client: clientId, pet: petId } };
  const record = await request("/api/custom-objects/insurance_case/records", json("POST", recordPayload), ownerCookie);
  assert.equal(record.response.status, 201);
  assert.equal(record.body.record.relations.client, clientId);

  const duplicate = await request("/api/custom-objects/insurance_case/records", json("POST", recordPayload), ownerCookie);
  assert.equal(duplicate.response.status, 400);
  assert.match(duplicate.body.error, /уникальным/);
  const search = await request("/api/custom-objects/insurance_case/records?search=INS-001", {}, ownerCookie);
  assert.equal(search.body.items.length, 1);

  const isolatedDb = await open({ filename: path.join(tempDir, "database.sqlite"), driver: sqlite3.Database });
  await isolatedDb.run("INSERT INTO clinics (subdomain, name) VALUES ('other-smoke', 'Other clinic')");
  const otherClinic = await isolatedDb.get("SELECT id FROM clinics WHERE subdomain='other-smoke'");
  const otherClient = await isolatedDb.run("INSERT INTO clients (clinic_id, full_name, status) VALUES (?, 'Other tenant client', 'active')", [otherClinic.id]);
  await isolatedDb.close();
  const crossTenant = await request("/api/custom-objects/insurance_case/records", json("POST", { ...recordPayload, values: { ...recordPayload.values, case_number: "INS-002" }, relations: { client: String(otherClient.lastID), pet: petId } }), ownerCookie);
  assert.equal(crossTenant.response.status, 400);
  assert.match(crossTenant.body.error, /не найдена в этой клинике/);

  const beforeGrant = await request("/api/custom-objects", {}, doctorCookie);
  assert.equal(beforeGrant.body.items.some((item) => item.code === "insurance_case"), false);
  const permissions = await request("/api/custom-objects/insurance_case/permissions", {}, ownerCookie);
  const doctorRole = permissions.body.roles.find((role) => role.code === "doctor");
  const caseNumberField = permissions.body.fields.find((field) => field.code === "case_number");
  const descriptionField = permissions.body.fields.find((field) => field.code === "description");
  const accessSettings = await request("/api/clinic/access", {}, ownerCookie);
  const doctorAccessRole = accessSettings.body.roles.find((role) => role.code === "doctor");
  const globalGrant = await request(`/api/clinic/roles/${doctorRole.id}`, json("PUT", {
    name: doctorAccessRole.name,
    description: doctorAccessRole.description,
    permissions: doctorAccessRole.permissions,
    objectDefaults: { view: true, create: false, update: false, deactivate: false, restore: false, destroy: false },
  }), ownerCookie);
  assert.equal(globalGrant.response.status, 200);
  const inheritedList = await request("/api/custom-objects/insurance_case/records", {}, doctorCookie);
  assert.equal(inheritedList.response.status, 200);
  assert.ok(inheritedList.body.fields.some((field) => field.code === "case_number"));
  assert.equal(inheritedList.body.permissions.source, "global");
  const inheritedCreateDenied = await request("/api/custom-objects/insurance_case/records", json("POST", { values: { case_number: "GLOBAL-DENIED" } }), doctorCookie);
  assert.equal(inheritedCreateDenied.response.status, 403);
  const ownerArchivedRecord = await request(`/api/custom-objects/insurance_case/records/${record.body.record.id}/status`, json("PUT", { status: "deactivated", confirm: true }), ownerCookie);
  assert.equal(ownerArchivedRecord.response.status, 200);
  const inheritedRestoreDenied = await request(`/api/custom-objects/insurance_case/records/${record.body.record.id}/status`, json("PUT", { status: "active", confirm: true }), doctorCookie);
  assert.equal(inheritedRestoreDenied.response.status, 403);
  const globalRestoreGrant = await request(`/api/clinic/roles/${doctorRole.id}`, json("PUT", {
    name: doctorAccessRole.name,
    description: doctorAccessRole.description,
    permissions: doctorAccessRole.permissions,
    objectDefaults: { view: true, create: false, update: false, deactivate: false, restore: true, destroy: false },
  }), ownerCookie);
  assert.equal(globalRestoreGrant.response.status, 200);
  const inheritedRestore = await request(`/api/custom-objects/insurance_case/records/${record.body.record.id}/status`, json("PUT", { status: "active", confirm: true }), doctorCookie);
  assert.equal(inheritedRestore.response.status, 200);
  const grant = await request("/api/custom-objects/insurance_case/permissions", json("PUT", {
    reason: "Custom object least privilege smoke",
    objectGrants: [{ roleId: doctorRole.id, canView: true, canCreate: false, canUpdate: false, canDeactivate: false, canRestore: true, canDestroy: false, canExport: true }],
    fieldGrants: [
      { roleId: doctorRole.id, fieldId: caseNumberField.id, access: "view" },
      { roleId: doctorRole.id, fieldId: descriptionField.id, access: "view" },
    ],
  }), ownerCookie);
  assert.equal(grant.response.status, 200);
  const doctorList = await request("/api/custom-objects/insurance_case/records", {}, doctorCookie);
  assert.equal(doctorList.response.status, 200);
  assert.deepEqual(doctorList.body.fields.map((field) => field.code).sort(), ["case_number", "description"]);
  assert.equal(doctorList.body.items[0].values.description, "••••");
  assert.equal(JSON.stringify(doctorList.body).includes("Первичное обращение"), false);
  assert.equal(doctorList.body.relations.length, 0);
  assert.equal(doctorList.body.permissions.source, "object");
  const deniedCreate = await request("/api/custom-objects/insurance_case/records", json("POST", { values: { case_number: "DENIED" } }), doctorCookie);
  assert.equal(deniedCreate.response.status, 403);
  const doctorExport = await request("/api/custom-objects/insurance_case/export?includeData=true", {}, doctorCookie);
  assert.equal(doctorExport.response.status, 200);
  assert.equal(doctorExport.body.records[0].values.description, "••••");
  const simulation = await request(`/api/clinic/permission-simulator/${doctorRole.id}`, {}, ownerCookie);
  assert.equal(simulation.response.status, 200);
  const simulatedObject = simulation.body.items.find((item) => item.object.code === "insurance_case");
  assert.equal(simulatedObject.permissions.restore, true);
  assert.equal(simulatedObject.permissions.deactivate, false);
  assert.equal(simulatedObject.fields.find((field) => field.code === "description").masked, true);
  assert.equal(simulatedObject.recordPolicy.enabled, false);
  const otherTenantSimulation = await request("/api/clinic/permission-simulator/999999", {}, ownerCookie);
  assert.equal(otherTenantSimulation.response.status, 404);
  const removeClientAccess = await request(`/api/clinic/roles/${doctorRole.id}`, json("PUT", {
    name: doctorAccessRole.name,
    description: doctorAccessRole.description,
    permissions: doctorAccessRole.permissions.filter((permission) => permission !== "clients.view"),
    objectDefaults: { view: true, create: false, update: false, deactivate: false, restore: true, destroy: false },
  }), ownerCookie);
  assert.equal(removeClientAccess.response.status, 200);
  const deniedRelationOptions = await request("/api/custom-objects/insurance_case/relation-options/client", {}, doctorCookie);
  assert.deepEqual(deniedRelationOptions.body.items, []);

  const exported = await request("/api/custom-objects/insurance_case/export?includeData=true", {}, ownerCookie);
  assert.equal(exported.response.status, 200);
  assert.equal(exported.body.records.length, 1);
  exported.body.object.code = "imported_case";
  exported.body.object.singularLabel = "Импортированный случай";
  exported.body.object.pluralLabel = "Импортированные случаи";
  const imported = await request("/api/custom-objects/import", json("POST", { definition: exported.body, reason: "Custom object import smoke" }), ownerCookie);
  assert.equal(imported.response.status, 201);
  const importedRecords = await request("/api/custom-objects/imported_case/records", {}, ownerCookie);
  assert.equal(importedRecords.body.items.length, 1);

  const deactivate = await request("/api/custom-objects/imported_case/lifecycle/deactivate", json("POST", { confirm: true, reason: "Lifecycle smoke deactivate" }), ownerCookie);
  assert.equal(deactivate.body.status, "deactivated");
  const impact = await request("/api/custom-objects/imported_case/lifecycle/impact", json("POST", { reason: "Lifecycle smoke impact" }), ownerCookie);
  assert.equal(impact.response.status, 200);
  assert.equal(impact.body.counts.records, 1);
  const destroy = await request("/api/custom-objects/imported_case/lifecycle/destroy", json("POST", { confirm: true, confirmationToken: impact.body.confirmationToken, reason: "Lifecycle smoke destroy" }), ownerCookie);
  assert.equal(destroy.body.status, "destroyed");

  console.log("Custom objects smoke passed: 53 checks.");
} finally {
  server.kill();
  await new Promise((resolve) => server.once("exit", resolve));
  await rm(tempDir, { recursive: true, force: true });
}
