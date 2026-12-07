import crypto from "node:crypto";
import { chmod, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const MANGO_CALLBACK_URL = "https://app.mango-office.ru/vpbx/commands/callback";

function secretFilePath() {
  return process.env.HEEW_INTEGRATION_KEY_FILE || path.join(process.cwd(), ".heew-integration-key");
}

async function encryptionKey() {
  if (process.env.HEEW_INTEGRATION_KEY) {
    return crypto.createHash("sha256").update(process.env.HEEW_INTEGRATION_KEY).digest();
  }
  const file = secretFilePath();
  try {
    return Buffer.from((await readFile(file, "utf8")).trim(), "base64");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    const key = crypto.randomBytes(32);
    await writeFile(file, key.toString("base64"), { mode: 0o600, flag: "wx" });
    await chmod(file, 0o600);
    return key;
  }
}

async function encrypt(value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", await encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(String(value), "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), encrypted.toString("base64url")].join(".");
}

async function decrypt(value) {
  const [version, iv, tag, payload] = String(value || "").split(".");
  if (version !== "v1" || !payload) throw new Error("Некорректный формат секрета интеграции");
  const decipher = crypto.createDecipheriv("aes-256-gcm", await encryptionKey(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(payload, "base64url")), decipher.final()]).toString("utf8");
}

const sha256 = (value) => crypto.createHash("sha256").update(value).digest("hex");
const cleanPhone = (value) => String(value || "").replace(/\D/g, "").slice(-15);
const cleanExtension = (value) => String(value || "").replace(/\D/g, "").slice(0, 12);

function safeEqual(left, right) {
  const a = Buffer.from(String(left || "").toLowerCase());
  const b = Buffer.from(String(right || "").toLowerCase());
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function callDto(row) {
  return {
    id: row.id,
    providerCallId: row.provider_call_id || "",
    commandId: row.command_id || "",
    direction: row.direction,
    status: row.status,
    fromNumber: row.from_number || "",
    toNumber: row.to_number || "",
    extension: row.extension || "",
    employeeId: row.membership_id,
    employeeName: row.employee_name || "",
    clientId: row.client_id,
    clientName: row.client_name || "",
    taskId: row.task_id,
    startedAt: row.started_at,
    connectedAt: row.connected_at,
    completedAt: row.completed_at,
    durationSeconds: row.duration_seconds || 0,
    disconnectReason: row.disconnect_reason || "",
  };
}

export async function initMangoSchema(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS telephony_integrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL UNIQUE REFERENCES clinics(id) ON DELETE CASCADE,
      provider TEXT NOT NULL DEFAULT 'mango',
      enabled INTEGER NOT NULL DEFAULT 0,
      api_key TEXT NOT NULL DEFAULT '',
      api_salt_encrypted TEXT NOT NULL DEFAULT '',
      webhook_token_hash TEXT NOT NULL DEFAULT '',
      webhook_token_encrypted TEXT NOT NULL DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS telephony_extensions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE CASCADE,
      extension TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id, membership_id),
      UNIQUE(clinic_id, extension)
    );
    CREATE TABLE IF NOT EXISTS telephony_calls (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      provider TEXT NOT NULL DEFAULT 'mango',
      provider_call_id TEXT NOT NULL DEFAULT '',
      command_id TEXT NOT NULL DEFAULT '',
      direction TEXT NOT NULL DEFAULT 'outbound' CHECK(direction IN ('inbound', 'outbound')),
      status TEXT NOT NULL DEFAULT 'created' CHECK(status IN ('created', 'ringing', 'connected', 'completed', 'missed', 'failed')),
      from_number TEXT NOT NULL DEFAULT '',
      to_number TEXT NOT NULL DEFAULT '',
      extension TEXT NOT NULL DEFAULT '',
      membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,
      client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
      task_id INTEGER REFERENCES clinic_tasks(id) ON DELETE SET NULL,
      started_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      connected_at DATETIME,
      completed_at DATETIME,
      duration_seconds INTEGER NOT NULL DEFAULT 0,
      disconnect_reason TEXT NOT NULL DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_telephony_calls_registry ON telephony_calls(clinic_id, started_at DESC, status);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_telephony_provider_call ON telephony_calls(clinic_id, provider, provider_call_id) WHERE provider_call_id <> '';
    CREATE UNIQUE INDEX IF NOT EXISTS idx_telephony_command ON telephony_calls(clinic_id, command_id) WHERE command_id <> '';
  `);
}

async function getIntegration(db, clinicId) {
  return db.get("SELECT * FROM telephony_integrations WHERE clinic_id = ? AND provider = 'mango'", [clinicId]);
}

async function findClientByPhone(db, clinicId, number) {
  const needle = cleanPhone(number);
  if (needle.length < 7) return null;
  const rows = await db.all("SELECT id, full_name, phone, home_phone, work_phone FROM clients WHERE clinic_id = ?", [clinicId]);
  return rows.find((row) => [row.phone, row.home_phone, row.work_phone].some((phone) => {
    const candidate = cleanPhone(phone);
    return candidate.length >= 7 && (candidate.endsWith(needle) || needle.endsWith(candidate));
  })) || null;
}

async function ensureMissedCallTask(db, { clinicId, callId, membershipId, clientId, clientName, number }) {
  const call = await db.get("SELECT task_id FROM telephony_calls WHERE id=? AND clinic_id=?", [callId, clinicId]);
  if (call?.task_id) return call.task_id;
  let assigneeId = membershipId;
  if (!assigneeId) {
    const owner = await db.get("SELECT id FROM memberships WHERE clinic_id=? AND role='clinic_owner' AND is_banned=0 ORDER BY id LIMIT 1", [clinicId]);
    assigneeId = owner?.id;
  }
  if (!assigneeId) return null;
  const dueAt = new Date(Date.now() + 60 * 60000).toISOString();
  const result = await db.run(
    `INSERT INTO clinic_tasks (clinic_id, task_type, title, description, priority, status, assignee_membership_id, due_at, client_id)
     VALUES (?, 'call', ?, ?, 'high', 'new', ?, ?, ?)`,
    [clinicId, `Перезвонить: ${clientName || number || "неизвестный номер"}`.slice(0, 240), "Автоматически создано по пропущенному входящему звонку Mango", assigneeId, dueAt, clientId || null],
  );
  await db.run("UPDATE telephony_calls SET task_id=?, updated_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=? AND task_id IS NULL", [result.lastID, callId, clinicId]);
  await db.run(
    `INSERT INTO clinic_task_history (clinic_id, task_id, action, to_status, note)
     VALUES (?, ?, 'create', 'new', 'Создано автоматически по пропущенному звонку Mango')`,
    [clinicId, result.lastID],
  );
  return result.lastID;
}

function parseParty(party) {
  if (!party) return { number: "", extension: "" };
  if (typeof party === "string") return { number: cleanPhone(party), extension: "" };
  return {
    number: cleanPhone(party.number || party.phone || party.line_number),
    extension: cleanExtension(party.extension || party.ext || party.number_extension),
  };
}

function mapState(payload, connectedAt) {
  const state = String(payload.call_state || payload.state || payload.status || payload.event || "").toLowerCase();
  if (/disconnect|finish|complete|hangup/.test(state)) return connectedAt ? "completed" : "missed";
  if (/fail|busy|reject|cancel/.test(state)) return "failed";
  if (/connect|answered|talk/.test(state)) return "connected";
  return "ringing";
}

export function registerMangoRoutes({ app, getDb, requirePermission, clinicDayRange }) {
  app.get("/api/telephony/settings", ...requirePermission("telephony.manage"), async (req, res) => {
    const db = getDb();
    const integration = await getIntegration(db, req.currentUser.clinic_id);
    const employees = await db.all(
      `SELECT m.id, a.name, m.role, COALESCE(e.extension, '') AS extension
       FROM memberships m JOIN accounts a ON a.id = m.account_id
       LEFT JOIN telephony_extensions e ON e.membership_id = m.id AND e.clinic_id = m.clinic_id
       WHERE m.clinic_id = ? AND m.role NOT IN ('client', 'super_admin')
         AND m.is_banned = 0 AND a.is_banned = 0 ORDER BY a.name`,
      [req.currentUser.clinic_id],
    );
    let webhookToken = "";
    if (integration?.webhook_token_encrypted) webhookToken = await decrypt(integration.webhook_token_encrypted);
    res.json({
      enabled: integration?.enabled === 1,
      apiKey: integration?.api_key || "",
      hasApiSalt: Boolean(integration?.api_salt_encrypted),
      webhookUrl: webhookToken ? `${req.protocol}://${req.get("host")}/api/telephony/mango/webhook/${webhookToken}` : "",
      employees: employees.map((item) => ({ id: item.id, name: item.name, role: item.role, extension: item.extension })),
    });
  });

  app.put("/api/telephony/settings", ...requirePermission("telephony.manage"), async (req, res) => {
    const db = getDb();
    const clinicId = req.currentUser.clinic_id;
    const existing = await getIntegration(db, clinicId);
    const apiKey = String(req.body.apiKey || "").trim().slice(0, 200);
    const apiSalt = String(req.body.apiSalt || "").trim();
    const enabled = req.body.enabled === true ? 1 : 0;
    if (enabled && (!apiKey || (!apiSalt && !existing?.api_salt_encrypted))) {
      return res.status(400).json({ error: "Для включения укажите ключ и соль API Mango" });
    }
    const webhookToken = existing?.webhook_token_encrypted
      ? await decrypt(existing.webhook_token_encrypted)
      : crypto.randomBytes(32).toString("base64url");
    const saltEncrypted = apiSalt ? await encrypt(apiSalt) : (existing?.api_salt_encrypted || "");
    await db.run(
      `INSERT INTO telephony_integrations (clinic_id, provider, enabled, api_key, api_salt_encrypted, webhook_token_hash, webhook_token_encrypted)
       VALUES (?, 'mango', ?, ?, ?, ?, ?)
       ON CONFLICT(clinic_id) DO UPDATE SET enabled=excluded.enabled, api_key=excluded.api_key,
       api_salt_encrypted=excluded.api_salt_encrypted, webhook_token_hash=excluded.webhook_token_hash,
       webhook_token_encrypted=excluded.webhook_token_encrypted, updated_at=CURRENT_TIMESTAMP`,
      [clinicId, enabled, apiKey, saltEncrypted, sha256(webhookToken), await encrypt(webhookToken)],
    );
    const extensions = Array.isArray(req.body.extensions) ? req.body.extensions : [];
    await db.run("DELETE FROM telephony_extensions WHERE clinic_id = ?", [clinicId]);
    const used = new Set();
    for (const item of extensions) {
      const membershipId = Number(item.membershipId);
      const extension = cleanExtension(item.extension);
      if (!membershipId || !extension || used.has(extension)) continue;
      const member = await db.get("SELECT id FROM memberships WHERE id = ? AND clinic_id = ?", [membershipId, clinicId]);
      if (!member) continue;
      used.add(extension);
      await db.run("INSERT INTO telephony_extensions (clinic_id, membership_id, extension) VALUES (?, ?, ?)", [clinicId, membershipId, extension]);
    }
    res.json({ success: true, webhookUrl: `${req.protocol}://${req.get("host")}/api/telephony/mango/webhook/${webhookToken}` });
  });

  app.get("/api/telephony/status", ...requirePermission("telephony.view"), async (req, res) => {
    const db = getDb();
    const integration = await getIntegration(db, req.currentUser.clinic_id);
    const mapping = await db.get("SELECT extension FROM telephony_extensions WHERE clinic_id = ? AND membership_id = ? AND enabled = 1", [req.currentUser.clinic_id, req.currentUser.membership_id]);
    const configured = Boolean(integration?.api_key && integration?.api_salt_encrypted);
    res.json({ enabled: integration?.enabled === 1, configured, extension: mapping?.extension || "", ready: integration?.enabled === 1 && configured && Boolean(mapping?.extension) });
  });

  app.get("/api/telephony/dashboard", ...requirePermission("telephony.view"), async (req, res) => {
    const db = getDb();
    const clinicId = req.currentUser.clinic_id;
    const clinic = await db.get("SELECT timezone FROM clinics WHERE id=?", [clinicId]);
    const timeZone = clinic?.timezone || "Europe/Moscow";
    const now = new Date();
    const { start, end } = clinicDayRange(timeZone, now);
    const weekStart = new Date(start.getTime() - 6 * 86400000);
    const [integration, calls, employees, schedules, activeCalls] = await Promise.all([
      getIntegration(db, clinicId),
      db.all(
        `SELECT * FROM telephony_calls WHERE clinic_id=? AND datetime(started_at)>=datetime(?) AND datetime(started_at)<datetime(?) ORDER BY datetime(started_at)`,
        [clinicId, weekStart.toISOString(), end.toISOString()],
      ),
      db.all(
        `SELECT m.id, a.name, m.role, COALESCE(e.extension,'') AS extension
         FROM memberships m JOIN accounts a ON a.id=m.account_id
         LEFT JOIN telephony_extensions e ON e.clinic_id=m.clinic_id AND e.membership_id=m.id AND e.enabled=1
         WHERE m.clinic_id=? AND m.role NOT IN ('client','super_admin') AND m.is_banned=0 AND a.is_banned=0
         ORDER BY a.name`,
        [clinicId],
      ),
      db.all(
        `SELECT doctor_membership_id AS membershipId, starts_at AS startsAt, ends_at AS endsAt, interval_type AS intervalType
         FROM doctor_schedule_intervals WHERE clinic_id=? AND interval_type IN ('work','on_call')
           AND datetime(starts_at)<datetime(?) AND datetime(ends_at)>datetime(?)`,
        [clinicId, end.toISOString(), start.toISOString()],
      ),
      db.all(
        `SELECT membership_id AS membershipId, status FROM telephony_calls
         WHERE clinic_id=? AND status IN ('created','ringing','connected') AND membership_id IS NOT NULL
         ORDER BY datetime(updated_at) DESC`,
        [clinicId],
      ),
    ]);
    const todayCalls = calls.filter((item) => {
      const timestamp = new Date(item.started_at).getTime();
      return timestamp >= start.getTime() && timestamp < end.getTime();
    });
    const inboundCalls = todayCalls.filter((item) => item.direction === "inbound");
    const answered = inboundCalls.filter((item) => item.connected_at || ["connected", "completed"].includes(item.status));
    const missed = inboundCalls.filter((item) => item.status === "missed");
    const completedDurations = todayCalls.map((item) => Number(item.duration_seconds || 0)).filter((value) => value > 0);
    const hourFormatter = new Intl.DateTimeFormat("ru-RU", { timeZone, hour: "2-digit", hourCycle: "h23" });
    const hourly = Array.from({ length: 13 }, (_, index) => ({ hour: String(index + 8).padStart(2, "0"), inbound: 0, outbound: 0 }));
    for (const call of todayCalls) {
      const hour = hourFormatter.format(new Date(call.started_at)).replace(/\D/g, "").slice(0, 2);
      const bucket = hourly.find((item) => item.hour === hour);
      if (bucket) bucket[call.direction === "inbound" ? "inbound" : "outbound"] += 1;
    }
    const dayFormatter = new Intl.DateTimeFormat("ru-RU", { timeZone, day: "2-digit", month: "2-digit" });
    const weekly = Array.from({ length: 7 }, (_, index) => {
      const dayStart = new Date(weekStart.getTime() + index * 86400000);
      const dayEnd = new Date(dayStart.getTime() + 86400000);
      const items = calls.filter((call) => {
        const timestamp = new Date(call.started_at).getTime();
        return timestamp >= dayStart.getTime() && timestamp < dayEnd.getTime();
      });
      return { date: dayFormatter.format(dayStart), total: items.length, missed: items.filter((item) => item.status === "missed").length };
    });
    const staff = employees.map((employee) => {
      const activeCall = activeCalls.find((item) => item.membershipId === employee.id);
      const intervals = schedules.filter((item) => item.membershipId === employee.id);
      const currentShift = intervals.find((item) => new Date(item.startsAt) <= now && new Date(item.endsAt) > now);
      const nextShift = intervals.find((item) => new Date(item.startsAt) > now);
      let presence = "offline";
      if (activeCall?.status === "connected") presence = "busy";
      else if (activeCall) presence = "calling";
      else if (currentShift) presence = "scheduled";
      else if (nextShift) presence = "later";
      return {
        id: employee.id,
        name: employee.name,
        role: employee.role,
        extension: employee.extension,
        presence,
        shiftStart: currentShift?.startsAt || nextShift?.startsAt || null,
        shiftEnd: currentShift?.endsAt || nextShift?.endsAt || null,
      };
    });
    res.json({
      integration: { enabled: integration?.enabled === 1, configured: Boolean(integration?.api_key && integration?.api_salt_encrypted), provider: "Mango Office" },
      metrics: {
        total: todayCalls.length,
        inbound: inboundCalls.length,
        outbound: todayCalls.filter((item) => item.direction === "outbound").length,
        answered: answered.length,
        missed: missed.length,
        answerRate: inboundCalls.length ? Math.round((answered.length / inboundCalls.length) * 100) : 0,
        averageDurationSeconds: completedDurations.length ? Math.round(completedDurations.reduce((sum, value) => sum + value, 0) / completedDurations.length) : 0,
      },
      hourly,
      weekly,
      staff,
      presenceSource: "heew_schedule",
      generatedAt: now.toISOString(),
    });
  });

  app.get("/api/telephony/calls", ...requirePermission("telephony.view"), async (req, res) => {
    const db = getDb();
    const rows = await db.all(
      `SELECT tc.*, a.name AS employee_name, c.full_name AS client_name
       FROM telephony_calls tc LEFT JOIN memberships m ON m.id=tc.membership_id
       LEFT JOIN accounts a ON a.id=m.account_id LEFT JOIN clients c ON c.id=tc.client_id
       WHERE tc.clinic_id=? ORDER BY datetime(tc.started_at) DESC LIMIT 200`,
      [req.currentUser.clinic_id],
    );
    res.json({ items: rows.map(callDto) });
  });

  app.get("/api/telephony/active", ...requirePermission("telephony.view"), async (req, res) => {
    const db = getDb();
    const rows = await db.all(
      `SELECT tc.*, a.name AS employee_name, c.full_name AS client_name,
         (SELECT p.alias FROM pets p WHERE p.client_id=tc.client_id AND p.clinic_id=tc.clinic_id ORDER BY p.id LIMIT 1) AS pet_name
       FROM telephony_calls tc LEFT JOIN memberships m ON m.id=tc.membership_id
       LEFT JOIN accounts a ON a.id=m.account_id LEFT JOIN clients c ON c.id=tc.client_id
       WHERE tc.clinic_id=? AND tc.direction='inbound' AND tc.status IN ('ringing','connected')
         AND datetime(tc.updated_at)>=datetime('now','-4 hours')
       ORDER BY CASE tc.status WHEN 'connected' THEN 0 ELSE 1 END, datetime(tc.updated_at) DESC LIMIT 5`,
      [req.currentUser.clinic_id],
    );
    res.json({ items: rows.map((row) => ({ ...callDto(row), petName: row.pet_name || "" })) });
  });

  app.post("/api/telephony/calls", ...requirePermission("telephony.call"), async (req, res) => {
    const db = getDb();
    const clinicId = req.currentUser.clinic_id;
    const integration = await getIntegration(db, clinicId);
    if (!integration?.enabled || !integration.api_key || !integration.api_salt_encrypted)
      return res.status(409).json({ error: "Интеграция Mango не настроена или выключена" });
    const mapping = await db.get("SELECT extension FROM telephony_extensions WHERE clinic_id=? AND membership_id=? AND enabled=1", [clinicId, req.currentUser.membership_id]);
    if (!mapping) return res.status(409).json({ error: "Для сотрудника не указан внутренний номер Mango" });
    const clientId = Number(req.body.clientId) || null;
    const taskId = Number(req.body.taskId) || null;
    const client = clientId ? await db.get("SELECT id, phone, home_phone, work_phone FROM clients WHERE id=? AND clinic_id=?", [clientId, clinicId]) : null;
    const task = taskId ? await db.get("SELECT id, client_id FROM clinic_tasks WHERE id=? AND clinic_id=?", [taskId, clinicId]) : null;
    if (clientId && !client) return res.status(400).json({ error: "Клиент не найден в этой клинике" });
    if (taskId && !task) return res.status(400).json({ error: "Задача не найдена в этой клинике" });
    const toNumber = cleanPhone(req.body.toNumber || client?.phone || client?.home_phone || client?.work_phone);
    if (toNumber.length < 7) return res.status(400).json({ error: "Укажите корректный номер телефона" });
    const commandId = crypto.randomUUID();
    const payload = JSON.stringify({ command_id: commandId, from: { extension: mapping.extension }, to_number: toNumber });
    const salt = await decrypt(integration.api_salt_encrypted);
    const body = new URLSearchParams({ vpbx_api_key: integration.api_key, sign: sha256(integration.api_key + payload + salt), json: payload });
    const endpoint = process.env.NODE_ENV === "test" && process.env.MANGO_API_BASE_URL ? `${process.env.MANGO_API_BASE_URL}/vpbx/commands/callback` : MANGO_CALLBACK_URL;
    let response;
    try {
      response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body, signal: AbortSignal.timeout(10000) });
    } catch {
      return res.status(502).json({ error: "Mango не ответил. Проверьте доступность сервиса" });
    }
    if (!response.ok) return res.status(502).json({ error: `Mango отклонил запрос (${response.status})` });
    const result = await db.run(
      `INSERT INTO telephony_calls (clinic_id, command_id, direction, status, from_number, to_number, extension, membership_id, client_id, task_id)
       VALUES (?, ?, 'outbound', 'created', ?, ?, ?, ?, ?, ?)`,
      [clinicId, commandId, mapping.extension, toNumber, mapping.extension, req.currentUser.membership_id, client?.id || task?.client_id || null, taskId],
    );
    if (taskId) await db.run("UPDATE clinic_tasks SET status='in_progress', updated_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=? AND status='new'", [taskId, clinicId]);
    const row = await db.get("SELECT tc.*, a.name AS employee_name, c.full_name AS client_name FROM telephony_calls tc LEFT JOIN memberships m ON m.id=tc.membership_id LEFT JOIN accounts a ON a.id=m.account_id LEFT JOIN clients c ON c.id=tc.client_id WHERE tc.id=?", [result.lastID]);
    res.status(201).json({ call: callDto(row) });
  });

  const recentWebhookDeliveries = new Map();
  const WEBHOOK_REPLAY_TTL_MS = 15 * 60 * 1000;
  const WEBHOOK_MAX_SKEW_MS = 10 * 60 * 1000;

  app.post("/api/telephony/mango/webhook/:token", async (req, res) => {
    const db = getDb();
    const integration = await db.get("SELECT * FROM telephony_integrations WHERE webhook_token_hash=? AND provider='mango' AND enabled=1", [sha256(req.params.token)]);
    if (!integration) return res.status(404).end();
    const json = typeof req.body.json === "string" ? req.body.json : JSON.stringify(req.body || {});
    const apiKey = String(req.body.vpbx_api_key || req.query.vpbx_api_key || integration.api_key);
    const sign = String(req.body.sign || req.query.sign || "");
    const expected = sha256(apiKey + json + await decrypt(integration.api_salt_encrypted));
    if (apiKey !== integration.api_key || !safeEqual(sign, expected)) return res.status(403).end();
    let payload;
    try { payload = typeof req.body.json === "string" ? JSON.parse(req.body.json) : req.body; } catch { return res.status(400).end(); }
    const nowMs = Date.now();
    if (payload.timestamp != null && payload.timestamp !== "") {
      const rawTs = Number(payload.timestamp);
      const tsMs = rawTs > 1e11 ? rawTs : rawTs * 1000;
      if (!Number.isFinite(tsMs) || Math.abs(nowMs - tsMs) > WEBHOOK_MAX_SKEW_MS) {
        return res.status(403).json({ error: "Устаревшая метка времени вебхука" });
      }
    }
    for (const [k, exp] of recentWebhookDeliveries) {
      if (exp <= nowMs) recentWebhookDeliveries.delete(k);
    }
    const replayKey = sha256(`${integration.id}:${sign}:${json}`);
    if (recentWebhookDeliveries.has(replayKey)) {
      return res.json({ accepted: true, duplicate: true });
    }
    recentWebhookDeliveries.set(replayKey, nowMs + WEBHOOK_REPLAY_TTL_MS);
    const from = parseParty(payload.from);
    const to = parseParty(payload.to);
    const extension = from.extension || to.extension || cleanExtension(payload.extension);
    const mapped = extension ? await db.get("SELECT membership_id FROM telephony_extensions WHERE clinic_id=? AND extension=?", [integration.clinic_id, extension]) : null;
    const direction = from.extension || (mapped && from.number === extension) ? "outbound" : "inbound";
    const externalNumber = direction === "outbound" ? to.number : from.number;
    const client = await findClientByPhone(db, integration.clinic_id, externalNumber);
    const providerCallId = String(payload.call_id || payload.entry_id || payload.callId || "").slice(0, 200);
    if (!providerCallId) return res.status(202).json({ accepted: true });
    const existing = await db.get("SELECT * FROM telephony_calls WHERE clinic_id=? AND provider_call_id=?", [integration.clinic_id, providerCallId]);
    const status = mapState(payload, existing?.connected_at);
    const now = new Date(Number(payload.timestamp || 0) > 1e11 ? Number(payload.timestamp) : Date.now()).toISOString();
    if (existing) {
      const connectedAt = existing.connected_at || (status === "connected" ? now : null);
      const completedAt = ["completed", "missed", "failed"].includes(status) ? now : null;
      const duration = connectedAt && completedAt ? Math.max(0, Math.round((new Date(completedAt)-new Date(connectedAt))/1000)) : existing.duration_seconds;
      await db.run(`UPDATE telephony_calls SET status=?, from_number=?, to_number=?, extension=?, membership_id=COALESCE(?,membership_id), client_id=COALESCE(?,client_id), connected_at=COALESCE(?,connected_at), completed_at=COALESCE(?,completed_at), duration_seconds=?, disconnect_reason=?, updated_at=CURRENT_TIMESTAMP WHERE id=?`, [status, from.number, to.number, extension, mapped?.membership_id || null, client?.id || null, connectedAt, completedAt, duration, String(payload.disconnect_reason || "").slice(0, 300), existing.id]);
      if (status === "completed" && existing.task_id) {
        await db.run("UPDATE clinic_tasks SET status='completed', completed_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=? AND status NOT IN ('completed','cancelled')", [existing.task_id, integration.clinic_id]);
      }
      if (status === "missed") await ensureMissedCallTask(db, { clinicId: integration.clinic_id, callId: existing.id, membershipId: mapped?.membership_id || existing.membership_id, clientId: client?.id || existing.client_id, clientName: client?.full_name || "", number: externalNumber });
    } else {
      const inserted = await db.run(`INSERT INTO telephony_calls (clinic_id, provider_call_id, direction, status, from_number, to_number, extension, membership_id, client_id, started_at, connected_at, completed_at, disconnect_reason) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`, [integration.clinic_id, providerCallId, direction, status, from.number, to.number, extension, mapped?.membership_id || null, client?.id || null, now, status === "connected" ? now : null, ["completed","missed","failed"].includes(status) ? now : null, String(payload.disconnect_reason || "").slice(0,300)]);
      if (status === "missed") await ensureMissedCallTask(db, { clinicId: integration.clinic_id, callId: inserted.lastID, membershipId: mapped?.membership_id || null, clientId: client?.id || null, clientName: client?.full_name || "", number: externalNumber });
    }
    res.json({ accepted: true });
  });
}
