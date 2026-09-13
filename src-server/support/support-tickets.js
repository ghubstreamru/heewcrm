import { isPlatformStaff } from "../middleware/permissions.js";

const CATEGORIES = new Set(["access", "incident", "configuration", "billing", "integration", "question", "suggestion"]);
const STATUSES = new Set(["new", "in_progress", "waiting_customer", "resolved", "closed"]);
const LEVELS = new Set(["l1", "l2", "l3"]);
const IMPACTS = new Set(["question", "one_user", "many_users", "outage", "data_risk"]);

function problem(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

function text(value, label, max) {
  const normalized = String(value || "").trim();
  if (!normalized) throw problem(400, "invalid_input", `${label}: заполните поле`);
  if (normalized.length > max) throw problem(400, "invalid_input", `${label}: не более ${max} символов`);
  return normalized;
}

function actor(req) {
  return {
    accountId: Number(req.currentUser.account_id),
    membershipId: Number(req.currentUser.id),
    clinicId: req.currentUser.clinic_id == null ? null : Number(req.currentUser.clinic_id),
    role: String(req.currentUser.role || ""),
    platform: isPlatformStaff(req.currentUser.role),
  };
}

function priorityForImpact(impact) {
  if (impact === "outage" || impact === "data_risk") return "critical";
  if (impact === "many_users") return "high";
  if (impact === "question") return "low";
  return "normal";
}

function slaFor(priority) {
  const hours = {
    critical: [1, 4],
    high: [4, 24],
    normal: [8, 72],
    low: [24, 120],
  }[priority];
  const now = Date.now();
  return {
    firstResponseDueAt: new Date(now + hours[0] * 3_600_000).toISOString(),
    resolutionDueAt: new Date(now + hours[1] * 3_600_000).toISOString(),
  };
}

async function audit(db, req, action, ticketId, clinicId, payload = {}) {
  const current = actor(req);
  await db.run(
    `INSERT INTO audit_log (clinic_id, account_id, membership_id, action, entity_type, entity_id, payload, correlation_id)
     VALUES (?, ?, ?, ?, 'support_ticket', ?, ?, ?)`,
    [clinicId, current.accountId, current.membershipId, action, ticketId, JSON.stringify(payload), req.correlationId || null],
  );
}

export async function initializeSupportTickets(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS support_tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      public_code TEXT UNIQUE,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      requester_account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
      requester_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,
      assigned_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      category TEXT NOT NULL CHECK(category IN ('access','incident','configuration','billing','integration','question','suggestion')),
      subject TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new','in_progress','waiting_customer','resolved','closed')),
      support_level TEXT NOT NULL DEFAULT 'l1' CHECK(support_level IN ('l1','l2','l3')),
      impact TEXT NOT NULL CHECK(impact IN ('question','one_user','many_users','outage','data_risk')),
      priority TEXT NOT NULL CHECK(priority IN ('low','normal','high','critical')),
      source_path TEXT DEFAULT '',
      source_version TEXT DEFAULT '',
      source_correlation_id TEXT DEFAULT '',
      first_response_due_at DATETIME NOT NULL,
      resolution_due_at DATETIME NOT NULL,
      first_responded_at DATETIME,
      resolved_at DATETIME,
      closed_at DATETIME,
      last_message_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_support_tickets_clinic ON support_tickets(clinic_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_support_tickets_queue ON support_tickets(status, support_level, priority, updated_at DESC);

    CREATE TABLE IF NOT EXISTS support_ticket_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_id INTEGER NOT NULL REFERENCES support_tickets(id) ON DELETE RESTRICT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      author_account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
      author_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,
      message_type TEXT NOT NULL CHECK(message_type IN ('reply','internal_note')),
      body TEXT NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_support_ticket_messages_ticket ON support_ticket_messages(ticket_id, id);

    CREATE TABLE IF NOT EXISTS support_ticket_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_id INTEGER NOT NULL REFERENCES support_tickets(id) ON DELETE RESTRICT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      actor_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      event_type TEXT NOT NULL,
      details_json TEXT NOT NULL DEFAULT '{}',
      correlation_id TEXT,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_support_ticket_events_ticket ON support_ticket_events(ticket_id, id);
  `);
}

async function visibleTicket(db, req, id) {
  const current = actor(req);
  const ticket = await db.get(
    `SELECT t.*, c.name AS clinic_name, a.name AS requester_name, aa.name AS assigned_name
       FROM support_tickets t
       JOIN clinics c ON c.id=t.clinic_id
       JOIN accounts a ON a.id=t.requester_account_id
       LEFT JOIN accounts aa ON aa.id=t.assigned_account_id
      WHERE t.id=?`,
    [id],
  );
  if (!ticket) throw problem(404, "ticket_not_found", "Обращение не найдено");
  if (!current.platform && ticket.clinic_id !== current.clinicId) throw problem(404, "ticket_not_found", "Обращение не найдено");
  if (!current.platform && current.role !== "clinic_owner" && ticket.requester_account_id !== current.accountId) {
    throw problem(404, "ticket_not_found", "Обращение не найдено");
  }
  return ticket;
}

export function registerSupportTicketRoutes({ app, db, requireSession }) {
  app.get("/api/support/tickets", requireSession, async (req, res, next) => {
    try {
      const current = actor(req);
      if (!current.platform && !current.clinicId) throw problem(403, "clinic_required", "Выберите рабочее пространство клиники");
      const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
      const offset = Math.max(Number(req.query.offset) || 0, 0);
      const conditions = [];
      const params = [];
      if (current.platform) {
        if (req.query.clinicId) { conditions.push("t.clinic_id=?"); params.push(Number(req.query.clinicId)); }
      } else {
        conditions.push("t.clinic_id=?"); params.push(current.clinicId);
        if (current.role !== "clinic_owner") { conditions.push("t.requester_account_id=?"); params.push(current.accountId); }
      }
      if (req.query.status && STATUSES.has(String(req.query.status))) { conditions.push("t.status=?"); params.push(String(req.query.status)); }
      if (req.query.level && LEVELS.has(String(req.query.level))) { conditions.push("t.support_level=?"); params.push(String(req.query.level)); }
      const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
      const totalRow = await db.get(`SELECT COUNT(*) AS count FROM support_tickets t ${where}`, params);
      const items = await db.all(
        `SELECT t.*, c.name AS clinic_name, a.name AS requester_name, aa.name AS assigned_name,
                (SELECT COUNT(*) FROM support_ticket_messages m WHERE m.ticket_id=t.id AND m.message_type='reply') AS replies_count
           FROM support_tickets t JOIN clinics c ON c.id=t.clinic_id
           JOIN accounts a ON a.id=t.requester_account_id LEFT JOIN accounts aa ON aa.id=t.assigned_account_id
           ${where} ORDER BY CASE t.priority WHEN 'critical' THEN 1 WHEN 'high' THEN 2 WHEN 'normal' THEN 3 ELSE 4 END, t.updated_at DESC LIMIT ? OFFSET ?`,
        [...params, limit, offset],
      );
      res.json({ items, total: Number(totalRow?.count || 0), limit, offset });
    } catch (error) { next(error); }
  });

  app.post("/api/support/tickets", requireSession, async (req, res, next) => {
    try {
      const current = actor(req);
      if (current.platform || !current.clinicId) throw problem(403, "clinic_user_required", "Создайте обращение из рабочего пространства клиники");
      const category = String(req.body.category || "");
      const impact = String(req.body.impact || "");
      if (!CATEGORIES.has(category) || !IMPACTS.has(impact)) throw problem(400, "invalid_input", "Выберите категорию и влияние проблемы");
      const subject = text(req.body.subject, "Тема", 160);
      const body = text(req.body.body, "Описание", 8000);
      const priority = priorityForImpact(impact);
      const sla = slaFor(priority);
      const created = await db.run(
        `INSERT INTO support_tickets (clinic_id, requester_account_id, requester_membership_id, category, subject, impact, priority,
          source_path, source_version, source_correlation_id, first_response_due_at, resolution_due_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [current.clinicId, current.accountId, current.membershipId, category, subject, impact, priority,
          String(req.body.sourcePath || "").slice(0, 500), String(req.body.sourceVersion || "").slice(0, 100),
          String(req.body.correlationId || "").slice(0, 100), sla.firstResponseDueAt, sla.resolutionDueAt],
      );
      const publicCode = `SUP-${String(created.lastID).padStart(6, "0")}`;
      await db.run("UPDATE support_tickets SET public_code=? WHERE id=?", [publicCode, created.lastID]);
      await db.run(
        "INSERT INTO support_ticket_messages (ticket_id, clinic_id, author_account_id, author_membership_id, message_type, body) VALUES (?, ?, ?, ?, 'reply', ?)",
        [created.lastID, current.clinicId, current.accountId, current.membershipId, body],
      );
      await db.run(
        "INSERT INTO support_ticket_events (ticket_id, clinic_id, actor_account_id, event_type, details_json, correlation_id) VALUES (?, ?, ?, 'created', ?, ?)",
        [created.lastID, current.clinicId, current.accountId, JSON.stringify({ category, impact, priority }), req.correlationId || null],
      );
      await audit(db, req, "support_ticket_create", created.lastID, current.clinicId, { publicCode, category, impact, priority });
      res.status(201).json(await visibleTicket(db, req, created.lastID));
    } catch (error) { next(error); }
  });

  app.get("/api/support/tickets/:id", requireSession, async (req, res, next) => {
    try {
      const ticket = await visibleTicket(db, req, Number(req.params.id));
      const current = actor(req);
      const messages = await db.all(
        `SELECT m.id, m.message_type, m.body, m.created_at, a.name AS author_name
           FROM support_ticket_messages m JOIN accounts a ON a.id=m.author_account_id
          WHERE m.ticket_id=? ${current.platform ? "" : "AND m.message_type='reply'"} ORDER BY m.id`,
        [ticket.id],
      );
      res.json({ ticket, messages });
    } catch (error) { next(error); }
  });

  app.post("/api/support/tickets/:id/messages", requireSession, async (req, res, next) => {
    try {
      const ticket = await visibleTicket(db, req, Number(req.params.id));
      const current = actor(req);
      const messageType = req.body.internal ? "internal_note" : "reply";
      if (messageType === "internal_note" && !current.platform) throw problem(403, "internal_note_forbidden", "Внутренние заметки доступны только поддержке");
      if (ticket.status === "closed" || ticket.status === "resolved") {
        throw problem(409, "ticket_not_editable", "Завершённое обращение нельзя дополнить; создайте новое обращение");
      }
      const body = text(req.body.body, "Сообщение", 8000);
      const created = await db.run(
        "INSERT INTO support_ticket_messages (ticket_id, clinic_id, author_account_id, author_membership_id, message_type, body) VALUES (?, ?, ?, ?, ?, ?)",
        [ticket.id, ticket.clinic_id, current.accountId, current.membershipId, messageType, body],
      );
      let nextStatus = ticket.status;
      if (messageType === "reply" && current.platform && !ticket.first_responded_at) {
        nextStatus = "in_progress";
        await db.run("UPDATE support_tickets SET first_responded_at=CURRENT_TIMESTAMP, status=?, updated_at=CURRENT_TIMESTAMP, last_message_at=CURRENT_TIMESTAMP WHERE id=?", [nextStatus, ticket.id]);
      } else if (messageType === "reply" && !current.platform && ticket.status === "waiting_customer") {
        nextStatus = "in_progress";
        await db.run("UPDATE support_tickets SET status=?, updated_at=CURRENT_TIMESTAMP, last_message_at=CURRENT_TIMESTAMP WHERE id=?", [nextStatus, ticket.id]);
      } else {
        await db.run("UPDATE support_tickets SET updated_at=CURRENT_TIMESTAMP, last_message_at=CURRENT_TIMESTAMP WHERE id=?", [ticket.id]);
      }
      await db.run(
        "INSERT INTO support_ticket_events (ticket_id, clinic_id, actor_account_id, event_type, details_json, correlation_id) VALUES (?, ?, ?, ?, ?, ?)",
        [ticket.id, ticket.clinic_id, current.accountId, messageType, JSON.stringify({ messageId: created.lastID, status: nextStatus }), req.correlationId || null],
      );
      await audit(db, req, messageType === "internal_note" ? "support_ticket_internal_note" : "support_ticket_reply", ticket.id, ticket.clinic_id, { messageId: created.lastID, status: nextStatus });
      res.status(201).json({ id: created.lastID, status: nextStatus });
    } catch (error) { next(error); }
  });

  app.patch("/api/support/tickets/:id", requireSession, async (req, res, next) => {
    try {
      const current = actor(req);
      if (!current.platform) throw problem(403, "support_staff_required", "Действие доступно только поддержке");
      const ticket = await visibleTicket(db, req, Number(req.params.id));
      if (ticket.status === "closed") throw problem(409, "ticket_closed", "Закрытое обращение нельзя изменить");
      const status = req.body.status == null ? ticket.status : String(req.body.status);
      const level = req.body.level == null ? ticket.support_level : String(req.body.level);
      if (!STATUSES.has(status) || !LEVELS.has(level)) throw problem(400, "invalid_input", "Некорректный статус или уровень поддержки");
      const assignedAccountId = req.body.assignedAccountId == null ? ticket.assigned_account_id : Number(req.body.assignedAccountId);
      if (assignedAccountId) {
        const assignee = await db.get(
          "SELECT m.id FROM memberships m WHERE m.account_id=? AND m.role IN ('super_admin','tech_support_l1','tech_support_l2','tech_support_l3') LIMIT 1",
          [assignedAccountId],
        );
        if (!assignee) throw problem(400, "invalid_assignee", "Ответственный не найден");
      }
      await db.run(
        `UPDATE support_tickets SET status=?, support_level=?, assigned_account_id=?,
          resolved_at=CASE WHEN ?='resolved' THEN COALESCE(resolved_at,CURRENT_TIMESTAMP) ELSE resolved_at END,
          closed_at=CASE WHEN ?='closed' THEN COALESCE(closed_at,CURRENT_TIMESTAMP) ELSE closed_at END,
          updated_at=CURRENT_TIMESTAMP WHERE id=?`,
        [status, level, assignedAccountId || null, status, status, ticket.id],
      );
      await db.run(
        "INSERT INTO support_ticket_events (ticket_id, clinic_id, actor_account_id, event_type, details_json, correlation_id) VALUES (?, ?, ?, 'updated', ?, ?)",
        [ticket.id, ticket.clinic_id, current.accountId, JSON.stringify({ from: { status: ticket.status, level: ticket.support_level }, to: { status, level }, assignedAccountId: assignedAccountId || null }), req.correlationId || null],
      );
      await audit(db, req, "support_ticket_update", ticket.id, ticket.clinic_id, { status, level, assignedAccountId: assignedAccountId || null });
      res.json(await visibleTicket(db, req, ticket.id));
    } catch (error) { next(error); }
  });
}
