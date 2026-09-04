# Инвентаризация SQLite-специфичного SQL и Locking Assumptions (D5.1.1)

Дата формирования: 2026-09-04  
Статус: Завершено в рамках этапа D5.1.1  
Просканировано серверных файлов: **167**  
Всего выявлено диалектных SQLite-конструкций: **965**  

---

## 1. Сводная матрица по категориям и критичности (Severity Matrix)

| Категория | Severity | Найдено вхождений | Эквивалент в PostgreSQL |
|---|:---:|:---:|---|
| **AUTOINCREMENT Primary Keys** | `P1` | **133** | BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY (или BIGSERIAL) |
| **lastID / Insert ID Retrieval** | `P0` | **277** | INSERT ... RETURNING id с чтением из res.rows[0].id |
| **INSERT OR REPLACE / INSERT OR IGNORE** | `P0` | **57** | INSERT INTO ... ON CONFLICT (cols) DO UPDATE SET ... / DO NOTHING |
| **PRAGMA Statements** | `P1` | **83** | Параметры сессии (SET ...), information_schema, pg_catalog, pg_tables |
| **SQLite Date/Time Functions** | `P1` | **270** | NOW(), CURRENT_TIMESTAMP, to_char(), date_part(), INTERVAL-арифметика |
| **SQLite JSON Functions** | `P1` | **89** | JSONB операторы (->, ->>), jsonb_agg(), jsonb_build_object() |
| **COLLATE NOCASE** | `P2` | **14** | ILIKE, расширение CITEXT или функциональные индексы LOWER(col) |
| **sqlite_master / sqlite_schema Tables** | `P1` | **19** | information_schema.tables, information_schema.columns, pg_tables |
| **Locking & Transaction Assumptions** | `P0` | **23** | PostgreSQL MVCC (READ COMMITTED), SELECT ... FOR UPDATE для блокировок строк |

---

## 2. Анализ Locking Assumptions и модели параллелизма

SQLite и PostgreSQL принципиально отличаются по архитектуре многопоточности и блокировок:

### 2.1 Сериализация записи в SQLite vs MVCC в PostgreSQL

1. **SQLite (текущая модель)**:
   - Единый глобальный писатель (single-writer architecture). Даже в режиме WAL одновременно выполнять транзакцию на запись может ровно одно соединение.
   - В коде используется `BEGIN IMMEDIATE`, чтобы гарантировать захват `RESERVED lock` на старте транзакции и избежать ошибки `SQLITE_BUSY (database is locked)` при последующем `UPGRADE` блокировки.
   - Ограничение: долгие операции в транзакции блокируют все остальные пишущие HTTP-запросы клиники.
   - Вспомогательные механизмы: `PRAGMA busy_timeout = 5000;` и процедура `wal_checkpoint(TRUNCATE)` при автохилинге инцидентов.

2. **PostgreSQL (целевая модель)**:
   - Полноценный **MVCC (Multi-Version Concurrency Control)**.
   - Читатели никогда не блокируют писателей, а писатели не блокируют читателей.
   - Множество одновременных транзакций записи работают параллельно на уровне отдельных строк (**Row-Level Locks**).
   - `BEGIN IMMEDIATE` является недопустимым синтаксисом в PostgreSQL; заменяется на стандартный `BEGIN` с уровнем изоляции `READ COMMITTED` (по умолчанию).
   - Для предотвращения race conditions при одновременном изменении одной строки (например, списание остатка склада или подтверждение счета) в PostgreSQL используется пессимистичная блокировка строки:
     ```sql
     SELECT id, status, paid_amount FROM clinic_invoices WHERE id = $1 FOR UPDATE;
     ```

---

## 3. Детальный реестр вхождений по категориям

### 3.1. AUTOINCREMENT Primary Keys (`P1`, всего: 133)

**Описание:** SQLite INTEGER PRIMARY KEY AUTOINCREMENT syntax  
**Стратегия миграции на PostgreSQL:** BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY (или BIGSERIAL)

| Файл | Количество | Примеры строк |
|---|:---:|---|
| `server.js` | 50 | Строки: 994, 1011, 1023, 1038, 1066 (и ещё 45)<br><code>id INTEGER PRIMARY KEY AUTOINCREMENT,</code> |
| `src-server/ai/copilot.js` | 3 | Строки: 192, 203, 209<br><code>id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER NOT NULL REFERENCES clin</code> |
| `src-server/clinical/diagnoses.js` | 1 | Строки: 137<br><code>id INTEGER PRIMARY KEY AUTOINCREMENT,</code> |
| `src-server/clinical/episodes.js` | 1 | Строки: 68<br><code>id INTEGER PRIMARY KEY AUTOINCREMENT,</code> |
| `src-server/dashboard/dashboard-layouts.js` | 1 | Строки: 12<br><code>id INTEGER PRIMARY KEY AUTOINCREMENT,</code> |
| `src-server/db/dialect-inventory.js` | 5 | Строки: 8, 9, 10, 12, 109<br><code>autoincrement: {</code> |
| `src-server/engagement/client-operations.js` | 4 | Строки: 67, 76, 107, 116<br><code>id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER NOT NULL REFERENCES clin</code> |
| `src-server/imports/import-jobs.js` | 1 | Строки: 301<br><code>id INTEGER PRIMARY KEY AUTOINCREMENT,</code> |
| `src-server/integrations/mango.js` | 3 | Строки: 78, 90, 101<br><code>id INTEGER PRIMARY KEY AUTOINCREMENT,</code> |
| `src-server/integrations/unisender.js` | 1 | Строки: 115<br><code>id INTEGER PRIMARY KEY AUTOINCREMENT,clinic_id INTEGER NOT NULL REFERENCES clini</code> |
| `src-server/metadata/client-field-migration.js` | 1 | Строки: 161<br><code>id INTEGER PRIMARY KEY AUTOINCREMENT,</code> |
| `src-server/metadata/object-definitions.js` | 1 | Строки: 206<br><code>id INTEGER PRIMARY KEY AUTOINCREMENT,</code> |
| `src-server/portal/owner-portal.js` | 2 | Строки: 194, 207<br><code>id INTEGER PRIMARY KEY AUTOINCREMENT,</code> |
| `src-server/portal/portal-access-service.js` | 1 | Строки: 23<br><code>id INTEGER PRIMARY KEY AUTOINCREMENT,</code> |
| `src-server/portal/portal-booking-service.js` | 1 | Строки: 59<br><code>id INTEGER PRIMARY KEY AUTOINCREMENT,</code> |
| `src-server/portal/portal-diary-service.js` | 3 | Строки: 217, 262, 286<br><code>id INTEGER PRIMARY KEY AUTOINCREMENT,</code> |
| `src-server/reception/reception.js` | 1 | Строки: 131<br><code>id INTEGER PRIMARY KEY AUTOINCREMENT,</code> |
| `src-server/sso/oidc-service.js` | 3 | Строки: 120, 132, 148<br><code>id INTEGER PRIMARY KEY AUTOINCREMENT,</code> |
| `src-server/telemetry/incidents.js` | 1 | Строки: 54<br><code>id INTEGER PRIMARY KEY AUTOINCREMENT,</code> |
| `scripts/ai-model-deactivate-smoke.mjs` | 1 | Строки: 12<br><code>CREATE TABLE audit_log(id INTEGER PRIMARY KEY AUTOINCREMENT,clinic_id INTEGER,ac</code> |
| `scripts/client-custom-fields-baseline-smoke.mjs` | 1 | Строки: 10<br><code>id INTEGER PRIMARY KEY AUTOINCREMENT,</code> |
| `scripts/client-field-migration-smoke.mjs` | 2 | Строки: 39, 47<br><code>id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER, account_id INTEGER,</code> |
| `scripts/copilot-e2e-dialog-scenarios.mjs` | 14 | Строки: 65, 66, 67, 68, 69 (и ещё 9)<br><code>CREATE TABLE audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER,</code> |
| `scripts/copilot-emergency-smoke.mjs` | 6 | Строки: 34, 35, 36, 37, 40 (и ещё 1)<br><code>CREATE TABLE audit_log(id INTEGER PRIMARY KEY AUTOINCREMENT,clinic_id INTEGER,ac</code> |
| `scripts/copilot-followup-smoke.mjs` | 14 | Строки: 19, 20, 21, 23, 24 (и ещё 9)<br><code>CREATE TABLE audit_log(id INTEGER PRIMARY KEY AUTOINCREMENT,clinic_id INTEGER,ac</code> |
| `scripts/copilot-smoke.mjs` | 2 | Строки: 8, 20<br><code>try{await db.exec(`PRAGMA foreign_keys=ON;CREATE TABLE clinics(id INTEGER PRIMAR</code> |
| `scripts/field-definitions-smoke.mjs` | 1 | Строки: 55<br><code>id INTEGER PRIMARY KEY AUTOINCREMENT,</code> |
| `scripts/layout-definitions-smoke.mjs` | 1 | Строки: 39<br><code>id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER, account_id INTEGER,</code> |
| `scripts/object-definitions-smoke.mjs` | 1 | Строки: 44<br><code>id INTEGER PRIMARY KEY AUTOINCREMENT,</code> |
| `scripts/relations-smoke.mjs` | 1 | Строки: 31<br><code>id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER, account_id INTEGER,</code> |
| `scripts/reports-smoke.mjs` | 1 | Строки: 21<br><code>CREATE TABLE audit_log(id INTEGER PRIMARY KEY AUTOINCREMENT,clinic_id INTEGER,ac</code> |
| `scripts/sql-inventory-smoke.mjs` | 1 | Строки: 50<br><code>assert.ok(md.includes('AUTOINCREMENT Primary Keys'), 'Отчёт должен содержать кат</code> |
| `scripts/view-definitions-smoke.mjs` | 1 | Строки: 34<br><code>id INTEGER PRIMARY KEY AUTOINCREMENT,</code> |
| `scripts/workflow-definitions-smoke.mjs` | 1 | Строки: 31<br><code>CREATE TABLE audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER,</code> |
| `scripts/workflow-recipes-smoke.mjs` | 1 | Строки: 10<br><code>try{await db.exec(`PRAGMA foreign_keys=ON;CREATE TABLE clinics(id INTEGER PRIMAR</code> |

### 3.2. lastID / Insert ID Retrieval (`P0`, всего: 277)

**Описание:** Получение идентификатора вставленной строки через свойство lastID драйвера SQLite  
**Стратегия миграции на PostgreSQL:** INSERT ... RETURNING id с чтением из res.rows[0].id

| Файл | Количество | Примеры строк |
|---|:---:|---|
| `server.js` | 102 | Строки: 1185, 2255, 2267, 2499, 2570 (и ещё 97)<br><code>result.lastID,</code> |
| `src-server/billing/fiscalization.js` | 7 | Строки: 62, 63, 74, 75, 76 (и ещё 2)<br><code>const operation=await tx.run("INSERT INTO clinic_finance_operations (clinic_id,b</code> |
| `src-server/clinical/encounter-orders.js` | 1 | Строки: 134<br><code>await withTransaction(db,async tx=>{let invoice=await tx.get("SELECT * FROM clin</code> |
| `src-server/clinical/episodes.js` | 5 | Строки: 308, 312, 315, 338, 346<br><code>invoice = { id: created.lastID };</code> |
| `src-server/clinical/inpatient.js` | 2 | Строки: 324, 330<br><code>app.post("/api/inpatient/occurrences/:id/complete",...requirePermission("hospita</code> |
| `src-server/clinical/laboratory.js` | 2 | Строки: 358, 360<br><code>await withTransaction(db,async(tx)=>{if(bill){const unbillable=tests.find((item)</code> |
| `src-server/dashboard/dashboard-layouts.js` | 1 | Строки: 115<br><code>const row = await db.get("SELECT * FROM dashboard_tabs WHERE id=?", [result.last</code> |
| `src-server/db/dialect-inventory.js` | 2 | Строки: 18, 20<br><code>title: 'lastID / Insert ID Retrieval',</code> |
| `src-server/db/dialect.js` | 1 | Строки: 156<br><code>id: rawResult.lastID ?? null,</code> |
| `src-server/domain/domain-commands.js` | 8 | Строки: 161, 164, 192, 198, 200 (и ещё 3)<br><code>if(normalized.type==="client.create"){const duplicate=values.phone?await tx.get(</code> |
| `src-server/engagement/client-operations.js` | 8 | Строки: 325, 345, 421, 427, 431 (и ещё 3)<br><code>res.status(201).json({ id: result.lastID, granted });</code> |
| `src-server/imports/import-jobs.js` | 1 | Строки: 548<br><code>id = result.lastID;</code> |
| `src-server/integrations/mango.js` | 5 | Строки: 157, 161, 163, 411, 449<br><code>await db.run("UPDATE telephony_calls SET task_id=?, updated_at=CURRENT_TIMESTAMP</code> |
| `src-server/portal/portal-access-service.js` | 4 | Строки: 155, 169, 491, 505<br><code>account = { id: res.lastID };</code> |
| `src-server/portal/portal-booking-service.js` | 3 | Строки: 472, 494, 642<br><code>const { lastID: requestId } = await db.run(</code> |
| `src-server/portal/portal-diary-service.js` | 2 | Строки: 659, 760<br><code>const entryId = entryResult.lastID;</code> |
| `scripts/clinical-episodes-smoke.mjs` | 14 | Строки: 21, 27, 49, 50, 51 (и ещё 9)<br><code>service = { id: created.lastID, name: "Осмотр D2.1", price: 1500 };</code> |
| `scripts/clinical-protocols-smoke.mjs` | 4 | Строки: 45, 46, 47, 90<br><code>const started=ok(await request(`/api/appointments/${appointment.lastID}/start`,j</code> |
| `scripts/clinical-safety-smoke.mjs` | 7 | Строки: 19, 24, 42, 43, 47 (и ещё 2)<br><code>const insertedAppointment=await fixture.get("SELECT id,subdomain FROM clinic_app</code> |
| `scripts/copilot-smoke.mjs` | 1 | Строки: 46<br><code>const addendumPet=await db.run("INSERT INTO pets(clinic_id,client_id,alias,type,</code> |
| `scripts/custom-objects-smoke.mjs` | 1 | Строки: 100<br><code>const crossTenant = await request("/api/custom-objects/insurance_case/records", </code> |
| `scripts/dashboard-layouts-smoke.mjs` | 3 | Строки: 71, 73, 75<br><code>const managerMembership = await db.run("INSERT INTO memberships (account_id,clin</code> |
| `scripts/dashboard-smoke.mjs` | 20 | Строки: 140, 153, 154, 163, 169 (и ещё 15)<br><code>[doctorAccount.lastID, clinic.id, "capacity-doctor"],</code> |
| `scripts/diagnoses-smoke.mjs` | 4 | Строки: 62, 64, 69, 110<br><code>const started = ok(await request(`/api/appointments/${appointment.lastID}/start`</code> |
| `scripts/document-signatures-smoke.mjs` | 7 | Строки: 48, 50, 52, 54, 56 (и ещё 2)<br><code>const issuedRead = ok(await request(`/api/issued-documents/${issuedDocument.last</code> |
| `scripts/encounter-orders-smoke.mjs` | 4 | Строки: 16, 30, 32, 34<br><code>let service=await fixture.get("SELECT id,name,base_price price FROM clinic_servi</code> |
| `scripts/inpatient-smoke.mjs` | 1 | Строки: 52<br><code>const admitted=ok(await request("/api/inpatient/admissions",json({branchId:branc</code> |
| `scripts/laboratory-smoke.mjs` | 10 | Строки: 18, 22, 23, 60, 61 (и ещё 5)<br><code>if(context&&!service){const createdService=await fixture.run("INSERT INTO clinic</code> |
| `scripts/owner-portal-smoke.mjs` | 29 | Строки: 51, 53, 54, 58, 59 (и ещё 24)<br><code>const pet = await db.run("INSERT INTO pets (clinic_id,client_id,alias,type,breed</code> |
| `scripts/payroll-smoke.mjs` | 2 | Строки: 38, 40<br><code>if(!otherClinic){const createdClinic=await tenantSetup.run("INSERT INTO clinics </code> |
| `scripts/portal-access-smoke.mjs` | 2 | Строки: 65, 147<br><code>const clientId = newClient.lastID;</code> |
| `scripts/portal-booking-smoke.mjs` | 4 | Строки: 67, 73, 84, 90<br><code>const clientId = clientRecord.lastID \|\| clientRecord.id;</code> |
| `scripts/portal-diary-smoke.mjs` | 2 | Строки: 67, 73<br><code>const clientId = clientRecord.lastID \|\| clientRecord.id;</code> |
| `scripts/seed-payroll-data.mjs` | 1 | Строки: 39<br><code>acc = { id: res.lastID };</code> |
| `scripts/service-consumptions-smoke.mjs` | 2 | Строки: 451, 487<br><code>record = { id: createdRecord.lastID };</code> |
| `scripts/service-recipes-smoke.mjs` | 2 | Строки: 96, 148<br><code>foreignClinic = { id: createdClinic.lastID };</code> |
| `scripts/sql-inventory-smoke.mjs` | 1 | Строки: 134<br><code>const sqliteNorm = normalizeInsertResult({ lastID: 105, changes: 1 }, DIALECTS.S</code> |
| `scripts/surgery-smoke.mjs` | 2 | Строки: 40, 42<br><code>const started=ok(await request(`/api/appointments/${appointment.lastID}/start`,j</code> |

### 3.3. INSERT OR REPLACE / INSERT OR IGNORE (`P0`, всего: 57)

**Описание:** Диалектные конструкции SQLite для обработки конфликтов уникальности  
**Стратегия миграции на PostgreSQL:** INSERT INTO ... ON CONFLICT (cols) DO UPDATE SET ... / DO NOTHING

| Файл | Количество | Примеры строк |
|---|:---:|---|
| `server.js` | 29 | Строки: 630, 656, 662, 672, 683 (и ещё 24)<br><code>"INSERT OR IGNORE INTO role_permissions (role_id,permission) VALUES (?,?)",</code> |
| `src-server/ai/platform.js` | 2 | Строки: 245, 411<br><code>await db.run("INSERT OR IGNORE INTO ai_tenant_settings (clinic_id) VALUES (?)", </code> |
| `src-server/clinical/diagnoses.js` | 1 | Строки: 233<br><code>await db.run("INSERT OR IGNORE INTO diagnosis_favorites (clinic_id,account_id,di</code> |
| `src-server/clinical/episodes.js` | 2 | Строки: 112, 143<br><code>INSERT OR IGNORE INTO clinical_episodes</code> |
| `src-server/dashboard/dashboard-layouts.js` | 1 | Строки: 141<br><code>if (favorite) await db.run("INSERT OR IGNORE INTO dashboard_tab_favorites (clini</code> |
| `src-server/engagement/client-operations.js` | 2 | Строки: 208, 209<br><code>await db.run("INSERT OR IGNORE INTO loyalty_rules (clinic_id) SELECT id FROM cli</code> |
| `src-server/inventory/inventory.js` | 1 | Строки: 865<br><code>`INSERT OR IGNORE INTO inventory_units</code> |
| `src-server/metadata/custom-objects.js` | 1 | Строки: 361<br><code>if (ownerRole) await tx.run(`INSERT OR REPLACE INTO custom_object_role_permissio</code> |
| `src-server/public-api/public-api.js` | 1 | Строки: 379<br><code>await db.run(`INSERT OR IGNORE INTO webhook_deliveries (id,clinic_id,subscriptio</code> |
| `src-server/reports/report-builder.js` | 3 | Строки: 465, 467, 468<br><code>const inserted = await db.run("INSERT OR IGNORE INTO report_jobs (id,clinic_id,o</code> |
| `src-server/workflows/workflow-engine.js` | 3 | Строки: 407, 415, 576<br><code>`INSERT OR IGNORE INTO workflow_notifications (id, clinic_id, run_id, recipient_</code> |
| `scripts/auth-smoke.mjs` | 1 | Строки: 21<br><code>`INSERT OR IGNORE INTO users</code> |
| `scripts/clinical-episodes-smoke.mjs` | 1 | Строки: 25<br><code>await fixture.run("INSERT OR IGNORE INTO clinics (subdomain,name,city,address,st</code> |
| `scripts/clinical-protocols-smoke.mjs` | 1 | Строки: 19<br><code>await fixture.run("INSERT OR IGNORE INTO clinics (subdomain,name,city,address,st</code> |
| `scripts/clinical-safety-smoke.mjs` | 1 | Строки: 21<br><code>await fixture.run("INSERT OR IGNORE INTO clinics (subdomain,name,city,address,st</code> |
| `scripts/diagnoses-smoke.mjs` | 1 | Строки: 21<br><code>await fixture.run("INSERT OR IGNORE INTO clinics (subdomain,name,city,address,st</code> |
| `scripts/laboratory-smoke.mjs` | 1 | Строки: 26<br><code>await fixture.run("INSERT OR IGNORE INTO clinics (subdomain,name,city,address,st</code> |
| `scripts/permissions-smoke.mjs` | 1 | Строки: 267<br><code>`INSERT OR IGNORE INTO role_permissions (role_id, permission)</code> |
| `scripts/portal-booking-smoke.mjs` | 1 | Строки: 76<br><code>"INSERT OR REPLACE INTO client_portal_bindings (clinic_id, membership_id, client</code> |
| `scripts/portal-diary-smoke.mjs` | 1 | Строки: 77<br><code>"INSERT OR REPLACE INTO client_portal_bindings (clinic_id, membership_id, client</code> |
| `scripts/service-consumptions-smoke.mjs` | 1 | Строки: 87<br><code>"INSERT OR IGNORE INTO role_permissions(role_id,permission) VALUES (?,?)",</code> |
| `scripts/service-recipes-smoke.mjs` | 1 | Строки: 84<br><code>"INSERT OR IGNORE INTO role_permissions (role_id,permission) VALUES (?,'billing.</code> |

### 3.4. PRAGMA Statements (`P1`, всего: 83)

**Описание:** Команды PRAGMA для настройки параметров, WAL, проверки целостности и интроспекции  
**Стратегия миграции на PostgreSQL:** Параметры сессии (SET ...), information_schema, pg_catalog, pg_tables

| Файл | Количество | Примеры строк |
|---|:---:|---|
| `server.js` | 10 | Строки: 991, 1081, 1092, 1121, 1126 (и ещё 5)<br><code>PRAGMA foreign_keys = ON;</code> |
| `src-server/admin/admin-service.js` | 7 | Строки: 56, 282, 283, 820, 825 (и ещё 2)<br><code>const quickCheck = (await db.get('PRAGMA quick_check;'))?.quick_check \|\| 'unkn</code> |
| `src-server/admin/admin-worker.js` | 7 | Строки: 27, 45, 125, 126, 127 (и ещё 2)<br><code>description: 'Выполняет PRAGMA wal_checkpoint(PASSIVE) и PRAGMA optimize для пре</code> |
| `src-server/ai/copilot.js` | 1 | Строки: 223<br><code>const conversationColumns=await db.all("PRAGMA table_info(ai_conversations)");</code> |
| `src-server/billing/fiscalization.js` | 2 | Строки: 41, 42<br><code>const columns=await db.all("PRAGMA table_info(clinic_invoice_items)");if(!column</code> |
| `src-server/clinical/episodes.js` | 1 | Строки: 46<br><code>const columns = await db.all(`PRAGMA table_info(${table})`);</code> |
| `src-server/db/dialect-inventory.js` | 2 | Строки: 34, 253<br><code>title: 'PRAGMA Statements',</code> |
| `src-server/engagement/client-operations.js` | 1 | Строки: 60<br><code>const columns = await db.all(`PRAGMA table_info(${table})`);</code> |
| `src-server/imports/import-jobs.js` | 1 | Строки: 331<br><code>const columns = new Set((await db.all("PRAGMA table_info(import_jobs)")).map((co</code> |
| `src-server/inventory/inventory.js` | 1 | Строки: 79<br><code>const columns = await db.all(`PRAGMA table_info(${table})`);</code> |
| `src-server/inventory/service-consumptions.js` | 1 | Строки: 984<br><code>const vaccinationColumns = await db.all("PRAGMA table_info(vaccination_records)"</code> |
| `src-server/legacy/client-custom-fields-baseline.js` | 4 | Строки: 24, 26, 28, 32<br><code>const columns = await db.all(`PRAGMA table_info(${quoteIdentifier(tableName)})`)</code> |
| `src-server/metadata/client-field-migration.js` | 1 | Строки: 183<br><code>const mappingColumns = await db.all("PRAGMA table_info(client_field_definition_m</code> |
| `src-server/metadata/custom-objects.js` | 2 | Строки: 208, 211<br><code>const objectPermissionColumns = new Set((await db.all("PRAGMA table_info(custom_</code> |
| `src-server/metadata/field-definitions.js` | 1 | Строки: 181<br><code>const columns = await db.all("PRAGMA table_info(field_definitions)");</code> |
| `src-server/metadata/object-definitions.js` | 1 | Строки: 191<br><code>const columns = await db.all("PRAGMA table_info(object_definitions)");</code> |
| `src-server/metadata/view-definitions.js` | 1 | Строки: 351<br><code>const columns = await db.all("PRAGMA table_info(view_definitions)");</code> |
| `src-server/portal/portal-diary-service.js` | 1 | Строки: 314<br><code>const attCols = await db.all("PRAGMA table_info(pet_diary_attachments)");</code> |
| `src-server/reports/report-builder.js` | 2 | Строки: 149, 175<br><code>const jobColumns = new Set((await db.all("PRAGMA table_info(report_jobs)")).map(</code> |
| `src-server/telemetry/incidents.js` | 2 | Строки: 281, 484<br><code>await db.run(`PRAGMA wal_checkpoint(TRUNCATE)`);</code> |
| `src-server/workflows/workflow-definitions.js` | 1 | Строки: 229<br><code>const columns = await db.all("PRAGMA table_info(workflow_versions)");</code> |
| `src-server/workflows/workflow-engine.js` | 2 | Строки: 268, 270<br><code>const runColumns = new Set((await db.all("PRAGMA table_info(workflow_runs)")).ma</code> |
| `scripts/ai-model-deactivate-smoke.mjs` | 1 | Строки: 7<br><code>await db.exec("PRAGMA foreign_keys=ON");</code> |
| `scripts/client-field-migration-smoke.mjs` | 1 | Строки: 31<br><code>PRAGMA foreign_keys = ON;</code> |
| `scripts/clinic-settings-smoke.mjs` | 1 | Строки: 100<br><code>const columns = await verify.all("PRAGMA table_info(clinic_branches)");</code> |
| `scripts/copilot-e2e-dialog-scenarios.mjs` | 1 | Строки: 61<br><code>PRAGMA foreign_keys = ON;</code> |
| `scripts/copilot-emergency-smoke.mjs` | 1 | Строки: 30<br><code>PRAGMA foreign_keys=ON;</code> |
| `scripts/copilot-followup-smoke.mjs` | 1 | Строки: 15<br><code>PRAGMA foreign_keys=ON;</code> |
| `scripts/copilot-smoke.mjs` | 1 | Строки: 8<br><code>try{await db.exec(`PRAGMA foreign_keys=ON;CREATE TABLE clinics(id INTEGER PRIMAR</code> |
| `scripts/dev-db-preset.mjs` | 2 | Строки: 24, 99<br><code>db.exec("PRAGMA foreign_keys = OFF");</code> |
| `scripts/field-definitions-smoke.mjs` | 4 | Строки: 25, 790, 795, 799<br><code>await db.exec("PRAGMA foreign_keys = ON");</code> |
| `scripts/layout-definitions-smoke.mjs` | 1 | Строки: 23<br><code>PRAGMA foreign_keys = ON;</code> |
| `scripts/object-definitions-smoke.mjs` | 3 | Строки: 18, 358, 360<br><code>await db.exec("PRAGMA foreign_keys = ON");</code> |
| `scripts/relations-smoke.mjs` | 1 | Строки: 23<br><code>PRAGMA foreign_keys = ON;</code> |
| `scripts/reports-smoke.mjs` | 1 | Строки: 12<br><code>await db.exec(`PRAGMA foreign_keys=ON;</code> |
| `scripts/sanitize-db-fk.mjs` | 5 | Строки: 26, 34, 37, 62, 64<br><code>await execute(db, 'PRAGMA foreign_keys = OFF;');</code> |
| `scripts/schema-sync.mjs` | 1 | Строки: 31<br><code>const cols = db.prepare(`PRAGMA table_info(${t})`).all();</code> |
| `scripts/super-admin-smoke.mjs` | 1 | Строки: 102<br><code>assert.equal(overview.body.system.quickCheck, "ok", "PRAGMA quick_check should b</code> |
| `scripts/view-definitions-smoke.mjs` | 2 | Строки: 24, 199<br><code>PRAGMA foreign_keys = ON;</code> |
| `scripts/workflow-definitions-smoke.mjs` | 1 | Строки: 27<br><code>PRAGMA foreign_keys = ON;</code> |
| `scripts/workflow-recipes-smoke.mjs` | 2 | Строки: 10, 16<br><code>try{await db.exec(`PRAGMA foreign_keys=ON;CREATE TABLE clinics(id INTEGER PRIMAR</code> |

### 3.5. SQLite Date/Time Functions (`P1`, всего: 270)

**Описание:** Функции datetime('now'), strftime(), date('now'), julianday()  
**Стратегия миграции на PostgreSQL:** NOW(), CURRENT_TIMESTAMP, to_char(), date_part(), INTERVAL-арифметика

| Файл | Количество | Примеры строк |
|---|:---:|---|
| `server.js` | 111 | Строки: 4986, 4993, 5001, 5002, 5086 (и ещё 106)<br><code>AND datetime(starts_at) < datetime(?) AND datetime(ends_at) > datetime(?)`,</code> |
| `src-server/admin/admin-service.js` | 4 | Строки: 36, 39, 40, 41<br><code>const activeSessions = (await db.get('SELECT COUNT(*) as count FROM sessions WHE</code> |
| `src-server/admin/admin-worker.js` | 6 | Строки: 118, 192, 205, 236, 255 (и ещё 1)<br><code>`DELETE FROM sessions WHERE expires_at IS NOT NULL AND expires_at < datetime('no</code> |
| `src-server/ai/copilot.js` | 9 | Строки: 232, 248, 277, 282, 337 (и ещё 4)<br><code>const retentionExpiry=()=>(retentionZero?"'9999-12-31 23:59:59'":"datetime('now'</code> |
| `src-server/ai/platform.js` | 9 | Строки: 247, 252, 254, 256, 261 (и ещё 4)<br><code>await db.run("UPDATE ai_runs SET input_redacted=NULL,output_redacted=NULL WHERE </code> |
| `src-server/billing/fiscalization.js` | 1 | Строки: 72<br><code>app.get("/api/billing/fiscal/receipts",requirePermission("billing.payments.view"</code> |
| `src-server/clinical/encounter-orders.js` | 1 | Строки: 69<br><code>const rows = await tx.all(`WITH ledger AS (SELECT batch_id,SUM(quantity_delta) b</code> |
| `src-server/clinical/episodes.js` | 1 | Строки: 206<br><code>WHERE d.clinic_id=? AND d.episode_id=? ORDER BY datetime(d.created_at),d.id`, [c</code> |
| `src-server/clinical/inpatient.js` | 11 | Строки: 77, 79, 245, 250, 259 (и ещё 6)<br><code>const occupied = await db.get(`SELECT id FROM inpatient_placements WHERE clinic_</code> |
| `src-server/clinical/protocols.js` | 2 | Строки: 134, 191<br><code>WHERE r.clinic_id=? AND r.episode_id=? ORDER BY datetime(r.created_at),r.id`, [c</code> |
| `src-server/clinical/safety.js` | 4 | Строки: 102, 105, 115, 118<br><code>ORDER BY datetime(mi.created_at) DESC,mi.id DESC LIMIT 100`, [current.clinicId, </code> |
| `src-server/clinical/surgery.js` | 1 | Строки: 203<br><code>WHERE b.clinic_id=? AND b.item_id=? AND (b.expires_at IS NULL OR b.expires_at>=d</code> |
| `src-server/clinical/treatment-plans.js` | 2 | Строки: 68, 70<br><code>const plans = await db.all(`SELECT p.*,a.name owner_name FROM treatment_plans p </code> |
| `src-server/db/dialect-inventory.js` | 1 | Строки: 44<br><code>description: 'Функции datetime(\'now\'), strftime(), date(\'now\'), julianday()'</code> |
| `src-server/db/dialect.js` | 2 | Строки: 38, 62<br><code>return isPostgres(dialect) ? 'NOW()' : "datetime('now')";</code> |
| `src-server/domain/domain-commands.js` | 5 | Строки: 187, 188, 195, 198, 200<br><code>if(configured){const covering=await tx.get("SELECT id FROM doctor_schedule_inter</code> |
| `src-server/engagement/client-operations.js` | 16 | Строки: 228, 262, 272, 274, 297 (и ещё 11)<br><code>ORDER BY CASE WHEN channel=? THEN 0 ELSE 1 END, datetime(created_at) DESC, id DE</code> |
| `src-server/imports/import-jobs.js` | 1 | Строки: 749<br><code>VALUES (?, ?, 'queued', ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', ?))`,</code> |
| `src-server/integrations/mango.js` | 6 | Строки: 262, 276, 282, 356, 370 (и ещё 1)<br><code>`SELECT * FROM telephony_calls WHERE clinic_id=? AND datetime(started_at)>=datet</code> |
| `src-server/inventory/inventory.js` | 12 | Строки: 256, 959, 1061, 1068, 1075 (и ещё 7)<br><code>AND (b.expires_at IS NULL OR b.expires_at>=date('now'))</code> |
| `src-server/inventory/service-consumptions.js` | 4 | Строки: 412, 1167, 1219, 1239<br><code>AND (b.expires_at IS NULL OR b.expires_at>=date('now'))</code> |
| `src-server/payroll/payroll.js` | 9 | Строки: 88, 89, 91, 93, 124 (и ещё 4)<br><code>db.all("SELECT * FROM payroll_rate_versions WHERE clinic_id=? AND datetime(effec</code> |
| `src-server/portal/owner-portal.js` | 9 | Строки: 131, 139, 374, 426, 439 (и ещё 4)<br><code>ORDER BY datetime(appointment_at),id LIMIT 1`,</code> |
| `src-server/portal/portal-diary-service.js` | 8 | Строки: 384, 482, 514, 873, 883 (и ещё 3)<br><code>ORDER BY datetime(e.entry_date) DESC, e.id DESC</code> |
| `src-server/public-api/public-api.js` | 4 | Строки: 171, 226, 228, 407<br><code>await db.run("DELETE FROM api_idempotency WHERE created_at < datetime('now','-24</code> |
| `src-server/reception/reception.js` | 5 | Строки: 246, 348, 349, 350, 387<br><code>const items = await db.all(`${CASE_SELECT} WHERE ${where.join(" AND ")} ORDER BY</code> |
| `src-server/reports/report-builder.js` | 7 | Строки: 97, 432, 433, 451, 477 (и ещё 2)<br><code>expires_at DATETIME NOT NULL DEFAULT (datetime('now','+7 days')), UNIQUE(clinic_</code> |
| `src-server/telemetry/domain-metrics.js` | 10 | Строки: 39, 53, 70, 89, 113 (и ещё 5)<br><code>WHERE date >= date('now', 'start of day')</code> |
| `src-server/workflows/workflow-engine.js` | 3 | Строки: 482, 515, 579<br><code>"UPDATE workflow_runs SET status = 'waiting', context_json = ?, next_attempt_at </code> |
| `scripts/client-field-migration-smoke.mjs` | 1 | Строки: 171<br><code>"UPDATE client_field_migration_states SET switched_at = datetime('now', '-15 day</code> |
| `scripts/clinical-safety-smoke.mjs` | 1 | Строки: 16<br><code>await fixture.run("INSERT INTO medical_records (clinic_id,client_id,pet_id,docto</code> |
| `scripts/import-jobs-smoke.mjs` | 1 | Строки: 211<br><code>VALUES (?, ?, 'completed', 100, 'other.csv', 'private-other-path', 'text/csv', 8</code> |
| `scripts/inpatient-smoke.mjs` | 1 | Строки: 82<br><code>const rows=await Promise.all([verify.get("SELECT COUNT(*) count FROM inpatient_p</code> |
| `scripts/sql-inventory-smoke.mjs` | 2 | Строки: 64, 72<br><code>assert.equal(sqlNow(DIALECTS.SQLITE), "datetime('now')", 'sqlNow для sqlite');</code> |

### 3.6. SQLite JSON Functions (`P1`, всего: 89)

**Описание:** Функции json_extract, json_group_array, json_array, json_object, json_each  
**Стратегия миграции на PostgreSQL:** JSONB операторы (->, ->>), jsonb_agg(), jsonb_build_object()

| Файл | Количество | Примеры строк |
|---|:---:|---|
| `server.js` | 2 | Строки: 8300, 10435<br><code>COALESCE(json_group_array(json_object('id', p.id, 'alias', p.alias, 'type', p.ty</code> |
| `src-server/admin/admin-service.js` | 1 | Строки: 117<br><code>SELECT json_object(</code> |
| `src-server/ai/copilot.js` | 6 | Строки: 143, 151, 158, 162, 177 (и ещё 1)<br><code>context_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(context_json)), expires</code> |
| `src-server/ai/platform.js` | 8 | Строки: 96, 97, 120, 131, 132 (и ещё 3)<br><code>model_id TEXT NOT NULL, name TEXT NOT NULL, capabilities_json TEXT NOT NULL CHEC</code> |
| `src-server/dashboard/dashboard-layouts.js` | 1 | Строки: 18<br><code>layout_json TEXT NOT NULL CHECK(json_valid(layout_json)),</code> |
| `src-server/db/dialect.js` | 1 | Строки: 73<br><code>return `json_extract(${column}, '$.${cleanField}')`;</code> |
| `src-server/engagement/client-operations.js` | 6 | Строки: 119, 120, 140, 150, 166 (и ещё 1)<br><code>branch_ids_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(branch_ids_json)),</code> |
| `src-server/imports/import-jobs.js` | 3 | Строки: 317, 318, 319<br><code>record_ids_json TEXT NOT NULL CHECK(json_valid(record_ids_json)),</code> |
| `src-server/inventory/inventory.js` | 1 | Строки: 920<br><code>COALESCE(json_group_array(json_object('id',m.id,'name',a.name)) FILTER(WHERE m.i</code> |
| `src-server/metadata/custom-field-behaviors.js` | 6 | Строки: 20, 21, 22, 23, 24 (и ещё 1)<br><code>visibility_expression_json TEXT CHECK(visibility_expression_json IS NULL OR json</code> |
| `src-server/metadata/custom-objects.js` | 1 | Строки: 150<br><code>value_json TEXT CHECK(value_json IS NULL OR json_valid(value_json)),</code> |
| `src-server/metadata/field-definitions.js` | 13 | Строки: 217, 219, 329, 334, 354 (и ещё 8)<br><code>CHECK(json_valid(default_config_json) AND json_type(default_config_json) = 'obje</code> |
| `src-server/metadata/layout-definitions.js` | 4 | Строки: 158, 160, 242, 261<br><code>CHECK(json_valid(field_codes_json) AND json_type(field_codes_json) = 'array'),</code> |
| `src-server/metadata/object-definitions.js` | 3 | Строки: 249, 271, 293<br><code>json_object(</code> |
| `src-server/metadata/relations.js` | 2 | Строки: 130, 146<br><code>json_object('id', NEW.id, 'code', NEW.code, 'sourceObjectId', NEW.source_object_</code> |
| `src-server/metadata/view-definitions.js` | 14 | Строки: 254, 256, 258, 260, 262 (и ещё 9)<br><code>CHECK(json_valid(columns_json) AND json_type(columns_json) = 'array'),</code> |
| `src-server/public-api/public-api.js` | 3 | Строки: 102, 139, 157<br><code>scopes_json TEXT NOT NULL CHECK(json_valid(scopes_json)),</code> |
| `src-server/reception/reception.js` | 1 | Строки: 137<br><code>payload_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(payload_json)),</code> |
| `src-server/reports/report-builder.js` | 3 | Строки: 83, 92, 95<br><code>dsl_json TEXT NOT NULL CHECK(json_valid(dsl_json)), presentation_json TEXT NOT N</code> |
| `src-server/workflows/workflow-definitions.js` | 3 | Строки: 138, 139, 145<br><code>recipe_json TEXT CHECK (recipe_json IS NULL OR json_valid(recipe_json)),</code> |
| `src-server/workflows/workflow-engine.js` | 6 | Строки: 184, 185, 186, 190, 212 (и ещё 1)<br><code>input_json TEXT NOT NULL CHECK (json_valid(input_json)),</code> |
| `scripts/sql-inventory-smoke.mjs` | 1 | Строки: 79<br><code>assert.equal(sqlJsonExtract('payload', '$.client.name', DIALECTS.SQLITE), "json_</code> |

### 3.7. COLLATE NOCASE (`P2`, всего: 14)

**Описание:** Регистронезависимое сравнение через SQLite-специфичный COLLATE NOCASE  
**Стратегия миграции на PostgreSQL:** ILIKE, расширение CITEXT или функциональные индексы LOWER(col)

| Файл | Количество | Примеры строк |
|---|:---:|---|
| `server.js` | 8 | Строки: 12686, 12693, 12697, 12701, 12713 (и ещё 3)<br><code>where.push("c.email LIKE ? COLLATE NOCASE");</code> |
| `src-server/clinical/diagnoses.js` | 1 | Строки: 164<br><code>ORDER BY favorite DESC,d.label COLLATE NOCASE,d.code LIMIT 500`,</code> |
| `src-server/clinical/episodes.js` | 1 | Строки: 211<br><code>ORDER BY favorite DESC,d.label COLLATE NOCASE,d.code LIMIT 500`, [current.accoun</code> |
| `src-server/clinical/protocols.js` | 1 | Строки: 110<br><code>WHERE d.clinic_id=? ${includeDeactivated ? "" : "AND d.status='active'"} ORDER B</code> |
| `src-server/db/dialect-inventory.js` | 2 | Строки: 58, 60<br><code>title: 'COLLATE NOCASE',</code> |
| `src-server/search.js` | 1 | Строки: 129<br><code>fieldConditions.push(`${field} LIKE ? COLLATE NOCASE`);</code> |

### 3.8. sqlite_master / sqlite_schema Tables (`P1`, всего: 19)

**Описание:** Прямые запросы к системным таблицам каталога схемы SQLite  
**Стратегия миграции на PostgreSQL:** information_schema.tables, information_schema.columns, pg_tables

| Файл | Количество | Примеры строк |
|---|:---:|---|
| `server.js` | 2 | Строки: 1090, 1093<br><code>const membershipsSqlRow = await db.get("SELECT sql FROM sqlite_master WHERE type</code> |
| `src-server/admin/admin-service.js` | 1 | Строки: 811<br><code>const triggers = await db.all("SELECT name, sql FROM sqlite_master WHERE type = </code> |
| `src-server/db/dialect-inventory.js` | 3 | Строки: 64, 65, 66<br><code>sqlite_master: {</code> |
| `src-server/db/dialect.js` | 1 | Строки: 168<br><code>return "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 's</code> |
| `src-server/legacy/client-custom-fields-baseline.js` | 1 | Строки: 19<br><code>"SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = ?",</code> |
| `src-server/metadata/field-definitions.js` | 1 | Строки: 178<br><code>"SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'field_definitio</code> |
| `src-server/metadata/view-definitions.js` | 3 | Строки: 426, 674, 678<br><code>"SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'user_ta</code> |
| `scripts/ai-model-registry-smoke.mjs` | 1 | Строки: 24<br><code>const db=await open({filename:path.join(temp,"database.sqlite"),driver:sqlite3.D</code> |
| `scripts/dev-db-preset.mjs` | 1 | Строки: 28<br><code>const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").a</code> |
| `scripts/metadata-expressions-smoke.mjs` | 1 | Строки: 126<br><code>const indexes = await db.all("SELECT name FROM sqlite_master WHERE type='index' </code> |
| `scripts/object-definitions-smoke.mjs` | 1 | Строки: 356<br><code>"SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'object_definitio</code> |
| `scripts/sanitize-db-fk.mjs` | 1 | Строки: 29<br><code>const triggers = await queryAll(db, "SELECT name, sql FROM sqlite_master WHERE t</code> |
| `scripts/schema-sync.mjs` | 1 | Строки: 20<br><code>const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND</code> |
| `scripts/sql-inventory-smoke.mjs` | 1 | Строки: 143<br><code>assert.ok(getTableNamesQuery(DIALECTS.SQLITE).includes('sqlite_master'));</code> |

### 3.9. Locking & Transaction Assumptions (`P0`, всего: 23)

**Описание:** Предположения об однопоточной сериализации SQLite, BEGIN IMMEDIATE, checkpointing  
**Стратегия миграции на PostgreSQL:** PostgreSQL MVCC (READ COMMITTED), SELECT ... FOR UPDATE для блокировок строк

| Файл | Количество | Примеры строк |
|---|:---:|---|
| `server.js` | 1 | Строки: 14905<br><code>const info = await db.get("PRAGMA wal_checkpoint(TRUNCATE)");</code> |
| `src-server/admin/admin-worker.js` | 3 | Строки: 27, 126, 135<br><code>description: 'Выполняет PRAGMA wal_checkpoint(PASSIVE) и PRAGMA optimize для пре</code> |
| `src-server/db/dialect-inventory.js` | 4 | Строки: 76, 251, 253, 259<br><code>description: 'Предположения об однопоточной сериализации SQLite, BEGIN IMMEDIATE</code> |
| `src-server/db/dialect.js` | 2 | Строки: 98, 105<br><code>* SQLite uses BEGIN IMMEDIATE to avoid writer deadlock UPGRADE issues</code> |
| `src-server/db/transactions.js` | 1 | Строки: 2<br><code>await db.exec('BEGIN IMMEDIATE');</code> |
| `src-server/profile/profile.js` | 3 | Строки: 132, 160, 178<br><code>await db.exec("BEGIN IMMEDIATE");</code> |
| `src-server/telemetry/incidents.js` | 6 | Строки: 105, 107, 280, 281, 483 (и ещё 1)<br><code>if (text.includes('sqlite_busy') \|\| text.includes('database is locked') \|\| t</code> |
| `scripts/sql-inventory-smoke.mjs` | 3 | Строки: 51, 99, 102<br><code>assert.ok(md.includes('BEGIN IMMEDIATE'), 'Отчёт должен содержать анализ BEGIN I</code> |


---

## 4. Архитектурный план перехода (D5.1.2 - D5.1.4)

1. **D5.1.2 (Dual-environment integration tests)**:
   - Внедрение абстракции `src-server/db/dialect.js` во все базовые репозитории (`connection.js`, `transactions.js`, CRUD-сервисы).
   - Запуск интеграционного тестового стенда с поддержкой переключения драйверов:
     `DB_DIALECT=postgres DATABASE_URL=postgres://heew:pass@localhost:5432/heew_crm`.
2. **D5.1.3 (Backup, transfer, verification и rollback rehearsal)**:
   - Скрипт трансляции схемы SQLite `CREATE TABLE` в PostgreSQL DDL с учётом `BIGSERIAL`, `BOOLEAN`, `TIMESTAMPTZ`.
   - Процесс двунаправленной выгрузки/загрузки данных с верификацией контрольных сумм и хешей записей.
3. **D5.1.4 (Изоляция от AI/Workflow)**:
   - Сохранение строгого запрета на объединение миграции движка БД с экспериментами AI или крупными рефакторингами бизнес-логики.
