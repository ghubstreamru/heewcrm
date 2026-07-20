import { PERMISSION_GROUPS } from "../permissions/catalog.js";

const ROLE_LABELS = {
  clinic_owner: "Владелец клиники",
  doctor: "Врач",
};

const AVATAR_LIMIT_BYTES = 1024 * 1024;
const AVATAR_PATTERN = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/;

function problem(status, message) {
  return Object.assign(new Error(message), { status });
}

function respondError(error, res, next) {
  const status = Number(error?.status || 500);
  if (status >= 400 && status < 500) return res.status(status).json({ error: error.message });
  return next(error);
}

function validateAvatar(value) {
  if (value === "") return "";
  const match = String(value || "").match(AVATAR_PATTERN);
  if (!match) throw problem(400, "Поддерживаются только PNG, JPEG и WebP");
  const bytes = Buffer.from(match[2], "base64");
  if (!bytes.length || bytes.length > AVATAR_LIMIT_BYTES)
    throw problem(400, "Размер аватара не должен превышать 1 МБ");
  const png = bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const jpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const webp = bytes.length >= 12 && bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP";
  if ((match[1] === "png" && !png) || (match[1] === "jpeg" && !jpeg) || (match[1] === "webp" && !webp))
    throw problem(400, "Файл аватара повреждён или имеет неверный формат");
  return `data:image/${match[1]};base64,${match[2]}`;
}

function validateName(value) {
  const name = String(value || "").trim().replace(/\s+/g, " ");
  const hasControlCharacter = [...name].some((character) => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127;
  });
  if (name.length < 2 || name.length > 120 || hasControlCharacter)
    throw problem(400, "Имя должно содержать от 2 до 120 символов");
  return name;
}

function accessAreas(permissions = []) {
  const allowed = new Set(permissions);
  return PERMISSION_GROUPS.filter((group) => group.permissions.some(([code]) => allowed.has(code))).map((group) => ({
    code: group.id,
    label: group.label,
  }));
}

async function audit(tx, req, action, payload) {
  await tx.run(
    `INSERT INTO audit_log (clinic_id, account_id, membership_id, action, entity_type, entity_id, payload)
     VALUES (?, ?, ?, ?, 'account_profile', ?, ?)`,
    [
      req.currentUser.clinic_id,
      req.currentUser.account_id,
      req.currentUser.id,
      action,
      String(req.currentUser.account_id),
      JSON.stringify(payload),
    ],
  );
}

async function loadIdentity(db, req) {
  return db.get(
    `SELECT a.id AS account_id, a.username, a.email, a.phone, a.name,
       COALESCE(a.avatar_data_url, '') AS avatar_url, a.created_at AS account_created_at,
       m.id AS membership_id, m.role AS legacy_role, m.created_at AS membership_created_at,
       c.name AS clinic_name, c.subdomain, COALESCE(c.timezone, 'Europe/Moscow') AS timezone,
       COALESCE(cr.code, CASE WHEN m.role = 'clinic_owner' THEN 'owner' ELSE m.role END) AS role_code,
       COALESCE(cr.name, '') AS role_name
     FROM memberships m
     JOIN accounts a ON a.id = m.account_id
     JOIN clinics c ON c.id = m.clinic_id
     LEFT JOIN membership_role_assignments mra ON mra.membership_id = m.id
     LEFT JOIN clinic_roles cr ON cr.id = mra.role_id AND cr.clinic_id = m.clinic_id
     WHERE m.id = ? AND m.account_id = ? AND m.clinic_id = ? AND m.is_banned = 0 AND a.is_banned = 0`,
    [req.currentUser.id, req.currentUser.account_id, req.currentUser.clinic_id],
  );
}

async function loadWorkday(db, req, identity, clinicDayRange) {
  const permissions = new Set(req.currentUser.permissions || []);
  const { start, end } = clinicDayRange(identity.timezone);
  const now = new Date().toISOString();
  const canViewSchedule = permissions.has("schedules.view");
  const canViewAppointments = permissions.has("appointments.view");
  const canViewTasks = permissions.has("tasks.view");
  const [schedule, appointments, tasks, taskCounts] = await Promise.all([
    canViewSchedule
      ? db.all(
          `SELECT s.id, s.starts_at AS startsAt, s.ends_at AS endsAt, s.interval_type AS intervalType,
             COALESCE(s.note, '') AS note, b.id AS branchId, b.name AS branchName
           FROM doctor_schedule_intervals s
           JOIN clinic_branches b ON b.id = s.branch_id AND b.subdomain = ?
           WHERE s.clinic_id = ? AND s.doctor_membership_id = ?
             AND datetime(s.starts_at) < datetime(?) AND datetime(s.ends_at) > datetime(?)
           ORDER BY datetime(s.starts_at) LIMIT 10`,
          [identity.subdomain, req.currentUser.clinic_id, req.currentUser.id, end.toISOString(), start.toISOString()],
        )
      : [],
    canViewAppointments
      ? db.all(
          `SELECT ap.id, ap.appointment_at AS appointmentAt, COALESCE(ap.duration_minutes, 30) AS durationMinutes,
             ap.status, ap.client_name AS clientName, ap.pet_name AS petName,
             b.id AS branchId, b.name AS branchName
           FROM clinic_appointments ap
           JOIN clinic_branches b ON b.id = ap.clinic_id
           WHERE b.subdomain = ? AND ap.doctor_membership_id = ?
             AND datetime(ap.appointment_at) >= datetime(?) AND datetime(ap.appointment_at) < datetime(?)
             AND ap.status NOT IN ('cancelled', 'completed')
           ORDER BY datetime(ap.appointment_at) LIMIT 5`,
          [identity.subdomain, req.currentUser.id, now, end.toISOString()],
        )
      : [],
    canViewTasks
      ? db.all(
          `SELECT t.id, t.task_type AS taskType, t.title, t.priority, t.status, t.due_at AS dueAt,
             t.client_id AS clientId, COALESCE(c.full_name, '') AS clientName,
             t.pet_id AS petId, COALESCE(p.alias, '') AS petName
           FROM clinic_tasks t
           LEFT JOIN clients c ON c.id = t.client_id AND c.clinic_id = t.clinic_id
           LEFT JOIN pets p ON p.id = t.pet_id AND p.clinic_id = t.clinic_id
           WHERE t.clinic_id = ? AND t.assignee_membership_id = ?
             AND t.status NOT IN ('completed', 'cancelled') AND t.due_at IS NOT NULL
             AND datetime(t.due_at) < datetime(?)
           ORDER BY CASE WHEN datetime(t.due_at) < datetime(?) THEN 0 ELSE 1 END,
             CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END,
             datetime(t.due_at) LIMIT 5`,
          [req.currentUser.clinic_id, req.currentUser.id, end.toISOString(), now],
        )
      : [],
    canViewTasks
      ? db.get(
          `SELECT COUNT(*) AS total,
             SUM(CASE WHEN datetime(due_at) < datetime(?) THEN 1 ELSE 0 END) AS overdue
           FROM clinic_tasks WHERE clinic_id = ? AND assignee_membership_id = ?
             AND status NOT IN ('completed', 'cancelled') AND due_at IS NOT NULL
             AND datetime(due_at) < datetime(?)`,
          [now, req.currentUser.clinic_id, req.currentUser.id, end.toISOString()],
        )
      : { total: 0, overdue: 0 },
  ]);
  return {
    timezone: identity.timezone,
    day: { startsAt: start.toISOString(), endsAt: end.toISOString() },
    capabilities: { canViewSchedule, canViewAppointments, canViewTasks },
    schedule,
    appointments,
    tasks,
    taskSummary: { total: Number(taskCounts?.total || 0), overdue: Number(taskCounts?.overdue || 0) },
  };
}

export function registerProfileRoutes({ app, db, requireClinicUser, verifyPassword, hashPassword, clinicDayRange }) {
  app.get("/api/profile", requireClinicUser, async (req, res, next) => {
    try {
      const identity = await loadIdentity(db, req);
      if (!identity) throw problem(404, "Профиль сотрудника не найден");
      res.json({
        profile: {
          accountId: identity.account_id,
          membershipId: identity.membership_id,
          name: identity.name,
          avatarUrl: identity.avatar_url,
          email: identity.email || "",
          phone: identity.phone || "",
          username: identity.username,
          accountCreatedAt: identity.account_created_at,
          membershipCreatedAt: identity.membership_created_at,
          clinic: { name: identity.clinic_name },
          role: {
            code: identity.role_code,
            name: identity.role_name || ROLE_LABELS[identity.legacy_role] || "Сотрудник",
          },
          status: "active",
          accessAreas: accessAreas(req.currentUser.permissions),
          canManageStaff: req.currentUser.permissions?.includes("staff.manage") || false,
        },
        workday: await loadWorkday(db, req, identity, clinicDayRange),
      });
    } catch (error) {
      respondError(error, res, next);
    }
  });

  app.patch("/api/profile", requireClinicUser, async (req, res, next) => {
    try {
      const allowed = new Set(["name", "avatarDataUrl"]);
      const keys = Object.keys(req.body || {});
      if (!keys.length || keys.some((key) => !allowed.has(key)))
        throw problem(400, "Можно изменить только имя и аватар");
      const existing = await loadIdentity(db, req);
      if (!existing) throw problem(404, "Профиль сотрудника не найден");
      const name = keys.includes("name") ? validateName(req.body.name) : existing.name;
      const avatar = keys.includes("avatarDataUrl") ? validateAvatar(req.body.avatarDataUrl) : existing.avatar_url;
      const changedFields = [];
      if (name !== existing.name) changedFields.push("name");
      if (avatar !== existing.avatar_url) changedFields.push("avatar");
      if (changedFields.length) {
        await db.exec("BEGIN IMMEDIATE");
        try {
          await db.run("UPDATE accounts SET name = ?, avatar_data_url = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", [name, avatar, req.currentUser.account_id]);
          await audit(db, req, "update", { changedFields });
          await db.exec("COMMIT");
        } catch (error) {
          await db.exec("ROLLBACK");
          throw error;
        }
      }
      res.json({ profile: { name, avatarUrl: avatar }, changedFields });
    } catch (error) {
      respondError(error, res, next);
    }
  });

  app.post("/api/profile/change-password", requireClinicUser, async (req, res, next) => {
    try {
      const currentPassword = String(req.body.currentPassword || "");
      const newPassword = String(req.body.newPassword || "");
      if (!currentPassword) throw problem(400, "Введите текущий пароль");
      if (newPassword.length < 8 || newPassword.length > 128)
        throw problem(400, "Новый пароль должен содержать от 8 до 128 символов");
      if (currentPassword === newPassword) throw problem(400, "Новый пароль должен отличаться от текущего");
      const account = await db.get("SELECT * FROM accounts WHERE id = ?", [req.currentUser.account_id]);
      if (!account || !(await verifyPassword(account, currentPassword)))
        throw problem(403, "Текущий пароль указан неверно");
      const passwordHash = await hashPassword(newPassword);
      await db.exec("BEGIN IMMEDIATE");
      try {
        await db.run("UPDATE accounts SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", [passwordHash, req.currentUser.account_id]);
        const revoked = await db.run("DELETE FROM sessions WHERE account_id = ? AND id <> ?", [req.currentUser.account_id, req.session.session_id]);
        await audit(db, req, "password_change", { revokedSessions: Number(revoked.changes || 0) });
        await db.exec("COMMIT");
        res.json({ success: true, revokedSessions: Number(revoked.changes || 0) });
      } catch (error) {
        await db.exec("ROLLBACK");
        throw error;
      }
    } catch (error) {
      respondError(error, res, next);
    }
  });

  app.post("/api/profile/revoke-other-sessions", requireClinicUser, async (req, res, next) => {
    try {
      await db.exec("BEGIN IMMEDIATE");
      try {
        const revoked = await db.run("DELETE FROM sessions WHERE account_id = ? AND id <> ?", [req.currentUser.account_id, req.session.session_id]);
        const count = Number(revoked.changes || 0);
        await audit(db, req, "sessions_revoke", { revokedSessions: count });
        await db.exec("COMMIT");
        res.json({ success: true, revokedSessions: count });
      } catch (error) {
        await db.exec("ROLLBACK");
        throw error;
      }
    } catch (error) {
      respondError(error, res, next);
    }
  });
}
