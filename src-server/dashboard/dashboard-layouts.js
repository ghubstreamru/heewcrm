import crypto from "node:crypto";

const VISIBILITIES = new Set(["shared", "personal"]);
const WIDGET_IDS = new Set([
  "overview", "clinics", "finance", "problems", "schedule", "stock",
  "paid_number", "status_table", "revenue_line", "branch_bar", "status_pie", "period_text",
]);

export async function initializeDashboardLayouts(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS dashboard_tabs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      public_id TEXT NOT NULL UNIQUE,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      owner_membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
      title TEXT NOT NULL,
      visibility TEXT NOT NULL DEFAULT 'personal' CHECK(visibility IN ('shared','personal')),
      layout_json TEXT NOT NULL CHECK(json_valid(layout_json)),
      position INTEGER NOT NULL DEFAULT 0,
      row_version INTEGER NOT NULL DEFAULT 1,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id, public_id)
    );
    CREATE INDEX IF NOT EXISTS idx_dashboard_tabs_visible
      ON dashboard_tabs(clinic_id, visibility, owner_membership_id, position, id);
    CREATE TABLE IF NOT EXISTS dashboard_tab_favorites (
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      dashboard_tab_id INTEGER NOT NULL REFERENCES dashboard_tabs(id) ON DELETE CASCADE,
      membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE CASCADE,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (clinic_id, dashboard_tab_id, membership_id)
    );
    CREATE INDEX IF NOT EXISTS idx_dashboard_favorites_member
      ON dashboard_tab_favorites(clinic_id, membership_id, created_at);
    CREATE TRIGGER IF NOT EXISTS trg_dashboard_tab_owner_insert
    BEFORE INSERT ON dashboard_tabs
    WHEN NOT EXISTS (SELECT 1 FROM memberships WHERE id=NEW.owner_membership_id AND clinic_id=NEW.clinic_id)
    BEGIN SELECT RAISE(ABORT, 'dashboard owner must belong to clinic'); END;
    CREATE TRIGGER IF NOT EXISTS trg_dashboard_favorite_tenant_insert
    BEFORE INSERT ON dashboard_tab_favorites
    WHEN NOT EXISTS (
      SELECT 1 FROM dashboard_tabs d JOIN memberships m ON m.id=NEW.membership_id
      WHERE d.id=NEW.dashboard_tab_id AND d.clinic_id=NEW.clinic_id AND m.clinic_id=NEW.clinic_id
    )
    BEGIN SELECT RAISE(ABORT, 'dashboard favorite tenant mismatch'); END;
  `);
}

function fail(message, status = 400) { const error = new Error(message); error.status = status; throw error; }

function normalizeLayout(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) fail("Некорректная раскладка дашборда");
  const version = Number(input.version);
  if (!Number.isInteger(version) || version < 1) fail("Некорректная версия дашборда");
  if (!Array.isArray(input.widgets) || input.widgets.length > 40) fail("На дашборде может быть не более 40 виджетов");
  const instances = new Set();
  const widgets = input.widgets.map((raw) => {
    if (!raw || typeof raw !== "object") fail("Некорректный виджет");
    const instanceId = String(raw.instanceId || "").trim().slice(0, 120);
    const widgetId = String(raw.widgetId || "");
    if (!instanceId || instances.has(instanceId)) fail("У виджетов должны быть уникальные идентификаторы");
    if (!WIDGET_IDS.has(widgetId)) fail("Неизвестный тип виджета");
    if (!["half", "full"].includes(raw.width) || !["compact", "regular", "tall"].includes(raw.height)) fail("Некорректный размер виджета");
    instances.add(instanceId);
    return { instanceId, widgetId, width: raw.width, height: raw.height,
      version: Number.isInteger(Number(raw.version)) && Number(raw.version) > 0 ? Number(raw.version) : 1 };
  });
  return { version, widgets };
}

function normalizeInput(body) {
  const title = String(body?.title || "").trim().slice(0, 80);
  if (!title) fail("Укажите название дашборда");
  const visibility = String(body?.visibility || "personal");
  if (!VISIBILITIES.has(visibility)) fail("Некорректная видимость дашборда");
  return { title, visibility, position: Math.max(0, Number(body?.position) || 0), layout: normalizeLayout(body?.layout) };
}

function mapRow(row) {
  return { id: row.public_id, title: row.title, visibility: row.visibility,
    favorite: Boolean(row.favorite), isOwner: Boolean(row.is_owner),
    ownerMembershipId: row.owner_membership_id, position: row.position,
    rowVersion: row.row_version, layout: JSON.parse(row.layout_json), updatedAt: row.updated_at };
}

export function createDashboardLayoutService(db) {
  const audit = (actor, action, row, payload = {}) => db.run(
    `INSERT INTO audit_log (clinic_id,account_id,membership_id,action,entity_type,entity_id,payload) VALUES (?,?,?,?,?,?,?)`,
    [actor.clinicId, actor.accountId, actor.membershipId, action, "dashboard_tab", row.id, JSON.stringify(payload)],
  );
  const visibleRow = (actor, publicId) => db.get(
    `SELECT * FROM dashboard_tabs WHERE clinic_id=? AND public_id=? AND (visibility='shared' OR owner_membership_id=?)`,
    [actor.clinicId, publicId, actor.membershipId],
  );
  return {
    async list(actor) {
      const rows = await db.all(
        `SELECT d.*, CASE WHEN f.membership_id IS NULL THEN 0 ELSE 1 END favorite,
                CASE WHEN d.owner_membership_id=? THEN 1 ELSE 0 END is_owner
         FROM dashboard_tabs d LEFT JOIN dashboard_tab_favorites f
           ON f.clinic_id=d.clinic_id AND f.dashboard_tab_id=d.id AND f.membership_id=?
         WHERE d.clinic_id=? AND (d.visibility='shared' OR d.owner_membership_id=?)
         ORDER BY favorite DESC,d.position,d.id`,
        [actor.membershipId, actor.membershipId, actor.clinicId, actor.membershipId],
      );
      return rows.map(mapRow);
    },
    async create(actor, body) {
      const input = normalizeInput(body); const publicId = crypto.randomUUID();
      const result = await db.run(
        `INSERT INTO dashboard_tabs (public_id,clinic_id,owner_membership_id,title,visibility,layout_json,position) VALUES (?,?,?,?,?,?,?)`,
        [publicId, actor.clinicId, actor.membershipId, input.title, input.visibility, JSON.stringify(input.layout), input.position],
      );
      const row = await db.get("SELECT * FROM dashboard_tabs WHERE id=?", [result.lastID]);
      await audit(actor, "dashboard.create", row, { visibility: input.visibility });
      return mapRow({ ...row, favorite: 0, is_owner: 1 });
    },
    async update(actor, publicId, body) {
      const current = await visibleRow(actor, publicId); if (!current) fail("Дашборд не найден", 404);
      if (current.visibility === "personal" && current.owner_membership_id !== actor.membershipId) fail("Недостаточно прав", 403);
      const input = normalizeInput(body);
      if (input.visibility === "personal" && current.owner_membership_id !== actor.membershipId) fail("Только автор может сделать общий дашборд персональным", 403);
      await db.run(`UPDATE dashboard_tabs SET title=?,visibility=?,layout_json=?,position=?,row_version=row_version+1,updated_at=CURRENT_TIMESTAMP WHERE clinic_id=? AND id=?`,
        [input.title, input.visibility, JSON.stringify(input.layout), input.position, actor.clinicId, current.id]);
      const row = await db.get(
        `SELECT d.*, EXISTS(SELECT 1 FROM dashboard_tab_favorites f WHERE f.clinic_id=d.clinic_id AND f.dashboard_tab_id=d.id AND f.membership_id=?) favorite,
                CASE WHEN d.owner_membership_id=? THEN 1 ELSE 0 END is_owner FROM dashboard_tabs d WHERE d.clinic_id=? AND d.id=?`,
        [actor.membershipId, actor.membershipId, actor.clinicId, current.id]);
      await audit(actor, "dashboard.update", row, { fromVisibility: current.visibility, visibility: input.visibility });
      return mapRow(row);
    },
    async remove(actor, publicId) {
      const row = await visibleRow(actor, publicId); if (!row) fail("Дашборд не найден", 404);
      if (row.visibility === "personal" && row.owner_membership_id !== actor.membershipId) fail("Недостаточно прав", 403);
      await audit(actor, "dashboard.delete", row, { title: row.title, visibility: row.visibility });
      await db.run("DELETE FROM dashboard_tabs WHERE clinic_id=? AND id=?", [actor.clinicId, row.id]);
    },
    async favorite(actor, publicId, favorite) {
      const row = await visibleRow(actor, publicId); if (!row) fail("Дашборд не найден", 404);
      if (favorite) await db.run("INSERT OR IGNORE INTO dashboard_tab_favorites (clinic_id,dashboard_tab_id,membership_id) VALUES (?,?,?)", [actor.clinicId, row.id, actor.membershipId]);
      else await db.run("DELETE FROM dashboard_tab_favorites WHERE clinic_id=? AND dashboard_tab_id=? AND membership_id=?", [actor.clinicId, row.id, actor.membershipId]);
      await audit(actor, favorite ? "dashboard.favorite" : "dashboard.unfavorite", row);
    },
  };
}

export function registerDashboardLayoutRoutes({ app, service, requirePermission }) {
  const actor = (req) => ({ clinicId: req.currentUser.clinic_id, accountId: req.currentUser.account_id, membershipId: req.currentUser.id });
  const route = (handler) => async (req, res, next) => { try { await handler(req, res); } catch (error) { next(error); } };
  app.get("/api/owner/dashboard/layouts", ...requirePermission("dashboard.manage"), route(async (req, res) => res.json({ items: await service.list(actor(req)) })));
  app.post("/api/owner/dashboard/layouts", ...requirePermission("dashboard.manage"), route(async (req, res) => res.status(201).json({ item: await service.create(actor(req), req.body) })));
  app.put("/api/owner/dashboard/layouts/:id", ...requirePermission("dashboard.manage"), route(async (req, res) => res.json({ item: await service.update(actor(req), req.params.id, req.body) })));
  app.delete("/api/owner/dashboard/layouts/:id", ...requirePermission("dashboard.manage"), route(async (req, res) => { await service.remove(actor(req), req.params.id); res.status(204).end(); }));
  app.put("/api/owner/dashboard/layouts/:id/favorite", ...requirePermission("dashboard.manage"), route(async (req, res) => { await service.favorite(actor(req), req.params.id, Boolean(req.body?.favorite)); res.json({ ok: true }); }));
}
