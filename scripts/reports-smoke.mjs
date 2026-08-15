import assert from "node:assert/strict";
import sqlite3 from "sqlite3";
import { open } from "sqlite";
import PizZip from "pizzip";
import { createReportBuilderService, initializeReportBuilder } from "../src-server/reports/report-builder.js";
import { renderReportExport } from "../src-server/reports/report-export-formats.js";

const databaseDayDistance = (value, from) => (new Date(value).getTime() - from.getTime()) / 86400000;

const db = await open({ filename: ":memory:", driver: sqlite3.Database });
try {
  await db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE clinics(id INTEGER PRIMARY KEY,subdomain TEXT,timezone TEXT DEFAULT 'Europe/Moscow');
    CREATE TABLE accounts(id INTEGER PRIMARY KEY,is_banned INTEGER DEFAULT 0,name TEXT,email TEXT);
    CREATE TABLE memberships(id INTEGER PRIMARY KEY,clinic_id INTEGER,account_id INTEGER,role TEXT,is_banned INTEGER DEFAULT 0,created_at TEXT,updated_at TEXT);
    CREATE TABLE clinic_roles(id INTEGER PRIMARY KEY,clinic_id INTEGER,code TEXT,status TEXT DEFAULT 'active',is_system INTEGER DEFAULT 0);
    CREATE TABLE membership_role_assignments(membership_id INTEGER,role_id INTEGER);
    CREATE TABLE role_permissions(role_id INTEGER,permission TEXT);
    CREATE TABLE role_object_defaults(clinic_id INTEGER,role_id INTEGER,can_view INTEGER);
    CREATE TABLE metadata_schema_versions(clinic_id INTEGER PRIMARY KEY,current_version INTEGER);
    CREATE TABLE audit_log(id INTEGER PRIMARY KEY AUTOINCREMENT,clinic_id INTEGER,account_id INTEGER,membership_id INTEGER,action TEXT,entity_type TEXT,entity_id TEXT,payload TEXT);
    CREATE TABLE object_definitions(id TEXT PRIMARY KEY,clinic_id INTEGER,definition_type TEXT,code TEXT,singular_label TEXT,plural_label TEXT,status TEXT);
    CREATE TABLE field_definitions(id TEXT PRIMARY KEY,clinic_id INTEGER,object_definition_id TEXT,code TEXT,label TEXT,data_type TEXT,value_source TEXT,is_sensitive INTEGER DEFAULT 0,status TEXT);
    CREATE TABLE custom_object_role_permissions(clinic_id INTEGER,object_definition_id TEXT,role_id INTEGER,can_view INTEGER);
    CREATE TABLE custom_field_role_permissions(clinic_id INTEGER,field_definition_id TEXT,role_id INTEGER,can_view INTEGER);
    CREATE TABLE custom_object_records(id TEXT PRIMARY KEY,clinic_id INTEGER,object_definition_id TEXT,status TEXT,created_at TEXT,updated_at TEXT);
    CREATE TABLE custom_object_record_values(clinic_id INTEGER,record_id TEXT,field_definition_id TEXT,value_text TEXT,value_number TEXT,value_boolean INTEGER,value_date TEXT,value_datetime TEXT,value_json TEXT);
    CREATE TABLE relation_definitions(id TEXT PRIMARY KEY,clinic_id INTEGER,code TEXT,source_object_definition_id TEXT,target_object_definition_id TEXT,source_label TEXT,target_label TEXT,cardinality TEXT,status TEXT);
    CREATE TABLE relation_values(id TEXT PRIMARY KEY,clinic_id INTEGER,relation_definition_id TEXT,source_record_id TEXT,target_record_id TEXT,status TEXT);
    INSERT INTO clinics VALUES(1,'one','Europe/Moscow'),(2,'two','Asia/Kamchatka'); INSERT INTO accounts VALUES(10,0,'Владелец','owner@example.test'),(11,0,'Врач','doctor@example.test'),(20,0,'Другой','other@example.test');
    INSERT INTO memberships VALUES(100,1,10,'clinic_owner',0,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),(101,1,11,'doctor',0,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),(200,2,20,'clinic_owner',0,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP);
    INSERT INTO clinic_roles VALUES(1,1,'owner','active',1),(2,1,'limited','active',0); INSERT INTO membership_role_assignments VALUES(100,1),(101,2); INSERT INTO role_permissions VALUES(2,'reports.view');
    INSERT INTO metadata_schema_versions VALUES(1,7),(2,4);
    INSERT INTO object_definitions VALUES('visit1',1,'custom','visit','Визит','Визиты','active'),('category1',1,'custom','category','Категория','Категории','active'),('visit2',2,'custom','visit','Визит','Визиты','active');
    INSERT INTO field_definitions VALUES('vf1',1,'visit1','amount','Сумма','money','manual',0,'active'),('vf2',1,'visit1','status','Статус','select','manual',0,'active'),('vf3',1,'visit1','visited_at','Дата','date','manual',0,'active'),('cf1',1,'category1','name','Название','text','manual',0,'active'),('otherf',2,'visit2','amount','Сумма','money','manual',0,'active');
    INSERT INTO custom_object_role_permissions VALUES(1,'visit1',2,1),(1,'category1',2,1); INSERT INTO custom_field_role_permissions VALUES(1,'vf2',2,1),(1,'vf3',2,1),(1,'cf1',2,1);
    INSERT INTO relation_definitions VALUES('rel1',1,'visit_category','visit1','category1','Категория','Визиты','many_to_one','active');
    INSERT INTO custom_object_records VALUES('v1',1,'visit1','active',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),('v2',1,'visit1','active',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),('c1',1,'category1','active',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),('foreign',2,'visit2','active',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP);
    INSERT INTO custom_object_record_values VALUES(1,'v1','vf1',NULL,'100',NULL,NULL,NULL,NULL),(1,'v1','vf2','done',NULL,NULL,NULL,NULL,NULL),(1,'v1','vf3',NULL,NULL,NULL,'2026-08-01',NULL,NULL),(1,'v2','vf1',NULL,'50',NULL,NULL,NULL,NULL),(1,'v2','vf2','done',NULL,NULL,NULL,NULL,NULL),(1,'v2','vf3',NULL,NULL,NULL,'2026-08-08',NULL,NULL),(1,'c1','cf1','Терапия',NULL,NULL,NULL,NULL,NULL),(2,'foreign','otherf',NULL,'9999',NULL,NULL,NULL,NULL);
    INSERT INTO relation_values VALUES('rv1',1,'rel1','v1','c1','active'),('rv2',1,'rel1','v2','c1','active');
  `);
  await initializeReportBuilder(db); await initializeReportBuilder(db);
  const service = createReportBuilderService(db);
  const owner = { clinicId: 1, accountId: 10, membershipId: 100, role: "clinic_owner", roleCode: "owner", permissions: ["reports.view", "reports.manage", "sensitive_fields.view"] };
  const limited = { clinicId: 1, accountId: 11, membershipId: 101, role: "doctor", roleCode: "limited", permissions: ["reports.view"] };
  const dsl = { version: 1, rootObject: "visit", dimensions: [{ relation: "visit_category", field: "name", alias: "category" }], measures: [{ field: "amount", aggregate: "sum", alias: "total" }], filter: { field: "status", operator: "eq", value: "done" }, sorts: [{ key: "total", direction: "desc" }] };
  const catalog = await service.catalog(owner); assert.equal(catalog.version, 7); assert.ok(catalog.objects.find((item) => item.code === "visit")?.relations.some((item) => item.code === "visit_category"));
  const output = await service.execute(dsl, owner); assert.equal(output.queued, false); assert.deepEqual(output.result.rows, [{ category: "Терапия", total: 150 }]); assert.equal(output.result.sourceRows, 2);
  const limitedCatalog = await service.catalog(limited); assert.deepEqual(limitedCatalog.objects.find((item) => item.code === "visit")?.fields.map((item) => item.code).sort(), ["status", "visited_at"]);
  await assert.rejects(() => service.execute(dsl, limited), (error) => error.status === 403 && error.code === "field_forbidden");
  const saved = await service.save({ name: "Выручка по категориям", visibility: "shared", dsl }, owner); assert.equal(saved.visibility, "shared"); assert.equal((await service.list(limited)).some((item) => item.id === saved.id), false);
  const queued = await service.execute(dsl, owner, { forceBackground: true, idempotencyKey: "report-run-1" }); assert.equal(queued.queued, true); const replay = await service.execute(dsl, owner, { forceBackground: true, idempotencyKey: "report-run-1" }); assert.equal(replay.replayed, true); assert.equal(replay.job.id, queued.job.id); await service.work(); const completed = await service.job(queued.job.id, owner); assert.equal(completed.status, "completed"); assert.equal(completed.result.rows[0].total, 150);
  for (const format of ["csv", "xlsx", "pdf"]) {
    const created = await service.export(dsl, owner, { format, reportName: "Выручка по категориям", savedReportId: saved.id, idempotencyKey: `export-${format}` });
    assert.equal(created.job.status, "queued"); assert.equal(created.job.progress, 0); assert.equal(created.job.format, format);
    const repeated = await service.export(dsl, owner, { format, reportName: "Выручка", idempotencyKey: `export-${format}` }); assert.equal(repeated.replayed, true); assert.equal(repeated.job.id, created.job.id);
    await service.work(); const exported = await service.job(created.job.id, owner); assert.equal(exported.status, "completed", `${format}: ${exported.errorCode}`); assert.equal(exported.progress, 100); assert.equal(exported.downloadReady, true); assert.ok(exported.fileSize > 20); assert.match(exported.sha256, /^[a-f0-9]{64}$/);
    const file = await service.download(created.job.id, owner); assert.equal(file.fileName.endsWith(`.${format}`), true);
    if (format === "csv") { assert.equal(file.body.subarray(0, 3).toString("hex"), "efbbbf"); assert.match(file.body.toString("utf8"), /Терапия/); }
    if (format === "xlsx") { const zip = new PizZip(file.body); assert.ok(zip.file("xl/workbook.xml")); assert.match(zip.file("xl/worksheets/sheet1.xml").asText(), /Терапия/); }
    if (format === "pdf") { assert.equal(file.body.subarray(0, 5).toString(), "%PDF-"); assert.match(file.body.toString("latin1", 0, 1000), /PDFKit/); }
  }
  const exportList = await service.exportJobs(owner); assert.equal(exportList.length, 3); assert.deepEqual(new Set(exportList.map((item) => item.format)), new Set(["csv", "xlsx", "pdf"]));
  assert.deepEqual(await service.retention(owner), { retentionDays: 7, options: [1, 7, 30] }); await assert.rejects(() => service.saveRetention(365, owner), (error) => error.status === 400 && error.code === "invalid_retention"); assert.equal((await service.saveRetention(1, owner)).retentionDays, 1);
  const firstLink = await service.createDownloadLink(exportList[0].id, owner); assert.match(firstLink.url, /^\/api\/report-downloads\/[A-Za-z0-9_-]{43}$/); assert.equal(firstLink.oneTime, true); const firstRawToken = firstLink.url.split("/").pop(); const storedToken = await db.get("SELECT token_hash FROM report_download_tokens WHERE report_job_id=? ORDER BY created_at DESC", [exportList[0].id]); assert.notEqual(storedToken.token_hash, firstRawToken); assert.match(storedToken.token_hash, /^[a-f0-9]{64}$/);
  const linkedFile = await service.consumeDownloadToken(firstRawToken); assert.equal(linkedFile.fileName, exportList[0].fileName); await assert.rejects(() => service.consumeDownloadToken(firstRawToken), (error) => error.status === 410 && error.code === "download_link_expired");
  const revokedLink = await service.createDownloadLink(exportList[0].id, owner); await service.revokeDownloadLinks(exportList[0].id, owner); await assert.rejects(() => service.consumeDownloadToken(revokedLink.url.split("/").pop()), (error) => error.status === 410); assert.ok((await service.download(exportList[0].id, owner)).body.length > 20);
  await assert.rejects(() => db.run("DELETE FROM report_download_tokens WHERE token_hash=?", [storedToken.token_hash]), /cannot be deleted/); assert.equal((await db.get("SELECT COUNT(*) count FROM audit_log WHERE payload LIKE ?", [`%${firstRawToken}%`])).count, 0);
  const expiring = await service.export(dsl, owner, { format: "csv", reportName: "Короткое хранение" }); assert.ok(databaseDayDistance(expiring.job.expiresAt, new Date()) <= 1.01); await service.work(); await db.run("UPDATE report_jobs SET expires_at='2026-08-14T00:00:00.000Z' WHERE id=?", [expiring.job.id]); await service.work(); const expiredJob = await service.job(expiring.job.id, owner); assert.equal(expiredJob.expired, true); assert.equal(expiredJob.downloadReady, false); assert.ok(expiredJob.purgedAt); assert.ok(expiredJob.sha256); await assert.rejects(() => service.download(expiring.job.id, owner), (error) => error.status === 410 && error.code === "export_expired");
  const formulaSafe = await renderReportExport({ format: "csv", reportName: "Безопасность", columns: [{ key: "value", label: "Значение" }], result: { generatedAt: new Date().toISOString(), sourceRows: 1, rows: [{ value: "=HYPERLINK(\"https://invalid\")" }] } }); assert.match(formulaSafe.body.toString("utf8"), /'=HYPERLINK/);
  const cancelledExport = await service.export(dsl, owner, { format: "csv", reportName: "Отмена" }); await service.cancel(cancelledExport.job.id, owner); await service.work(); assert.equal((await service.job(cancelledExport.job.id, owner)).status, "cancelled"); await assert.rejects(() => service.download(cancelledExport.job.id, owner), (error) => error.status === 409 && error.code === "export_not_ready");
  const limitedDsl = { version: 1, rootObject: "visit", dimensions: [{ field: "status", alias: "status" }], measures: [{ aggregate: "count", alias: "count" }] };
  const safeSaved = await service.save({ name: "Статусы визитов", visibility: "shared", dsl: limitedDsl }, owner);
  assert.deepEqual((await service.scheduleRecipients(saved.id, owner)).map((item) => item.id), [100]);
  assert.deepEqual(new Set((await service.scheduleRecipients(safeSaved.id, owner)).map((item) => item.id)), new Set([100, 101]));
  const schedule = await service.saveSchedule({ savedReportId: safeSaved.id, name: "Ежедневные статусы", format: "xlsx", cadence: "daily", localTime: "09:30", recipientMembershipIds: [100, 101] }, owner);
  assert.equal(schedule.timeZone, "Europe/Moscow"); assert.equal(schedule.recipients.length, 2); assert.equal(new Intl.DateTimeFormat("en-GB", { timeZone: schedule.timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(schedule.nextRunAt)), "09:30");
  await db.run("UPDATE report_schedules SET next_run_at='2026-08-14T06:30:00.000Z' WHERE id=?", [schedule.id]); await service.work();
  assert.equal((await db.get("SELECT COUNT(*) count FROM report_jobs WHERE schedule_id=?", [schedule.id])).count, 2); assert.equal((await db.get("SELECT COUNT(*) count FROM report_schedule_deliveries WHERE schedule_id=? AND status='queued'", [schedule.id])).count, 2);
  await service.work(); await service.work();
  const delivered = await db.get("SELECT COUNT(*) count FROM report_schedule_deliveries WHERE schedule_id=? AND status='delivered'", [schedule.id]); assert.equal(delivered.count, 2);
  const limitedScheduledJob = await db.get("SELECT id FROM report_jobs WHERE schedule_id=? AND owner_membership_id=101", [schedule.id]); assert.equal((await service.job(limitedScheduledJob.id, limited)).downloadReady, true); const limitedLink = await service.createDownloadLink(limitedScheduledJob.id, limited);
  await db.run("UPDATE clinics SET timezone='Asia/Kamchatka' WHERE id=1"); await db.run("UPDATE report_schedules SET next_run_at='2026-08-14T06:45:00.000Z' WHERE id=?", [schedule.id]); await service.work();
  const movedTimeZone = (await service.schedules(owner)).items.find((item) => item.id === schedule.id); assert.equal(movedTimeZone.timeZone, "Asia/Kamchatka"); assert.equal(new Intl.DateTimeFormat("en-GB", { timeZone: movedTimeZone.timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(movedTimeZone.nextRunAt)), "09:30"); assert.equal((await db.get("SELECT COUNT(*) count FROM report_jobs WHERE schedule_id=?", [schedule.id])).count, 2);
  await db.run("UPDATE clinics SET timezone='Europe/Moscow' WHERE id=1"); await db.run("UPDATE report_schedules SET next_run_at='2026-08-14T06:50:00.000Z' WHERE id=?", [schedule.id]); await service.work();
  await assert.rejects(() => service.saveSchedule({ savedReportId: safeSaved.id, name: "Чужой", format: "csv", cadence: "weekly", localTime: "08:00", weekday: 1, recipientMembershipIds: [200] }, owner), (error) => error.status === 403 && error.code === "recipient_forbidden");
  await assert.rejects(() => db.run("INSERT INTO report_schedule_recipients(schedule_id,clinic_id,membership_id) VALUES (?,1,200)", [schedule.id]), /tenant mismatch/);
  const revoked = await service.export(limitedDsl, limited, { format: "csv", reportName: "Отозванный доступ" }); await db.run("DELETE FROM role_permissions WHERE role_id=2 AND permission='reports.view'"); await service.work(); assert.equal((await service.job(revoked.job.id, limited)).status, "failed"); assert.equal((await service.job(revoked.job.id, limited)).errorCode, "reports_forbidden");
  await assert.rejects(() => service.consumeDownloadToken(limitedLink.url.split("/").pop()), (error) => error.status === 403 && error.code === "reports_forbidden");
  await db.run("UPDATE report_schedules SET next_run_at='2026-08-14T07:00:00.000Z' WHERE id=?", [schedule.id]); await service.work(); assert.equal((await db.get("SELECT COUNT(*) count FROM report_schedule_deliveries WHERE schedule_id=? AND status='denied'", [schedule.id])).count, 1);
  await service.deactivateSchedule(schedule.id, owner); assert.equal((await service.schedules(owner)).items.find((item) => item.id === schedule.id).status, "deactivated");
  const foreign = await db.run("INSERT INTO report_jobs (id,clinic_id,owner_membership_id,dsl_json,schema_version,cost_json) VALUES ('foreign-job',2,200,'{}',1,'{}')"); assert.ok(foreign.changes); await assert.rejects(() => service.job("foreign-job", owner), (error) => error.status === 404);
  await assert.rejects(() => service.download(exportList[0].id, { ...owner, clinicId: 2, membershipId: 200 }), (error) => error.status === 404);
  await service.deactivate(saved.id, owner); assert.equal((await service.list(owner)).some((item) => item.id === saved.id), false);
  const audits = await db.get("SELECT COUNT(*) count FROM audit_log WHERE clinic_id=1 AND entity_type='report'"); assert.ok(audits.count >= 4);
  console.log("Report builder smoke passed: metadata DSL, permission-aware exports, clinic-timezone schedules, internal recipients, revocation, tenant isolation and lifecycle.");
} finally { await db.close(); }
