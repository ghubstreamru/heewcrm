import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { sendEmail } from "../mail/smtp-service.js";

function problem(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

async function audit(db, clinicId, actor, action, entityId, payload) {
  try {
    await db.run(
      "INSERT INTO audit_log (clinic_id, account_id, membership_id, action, entity_type, entity_id, payload) VALUES (?,?,?,?,?,?,?)",
      [clinicId, actor?.account_id || null, actor?.membership_id || actor?.id || null, action, "client_portal_access", String(entityId), JSON.stringify(payload || {})],
    );
  } catch (err) {
    console.warn("[Audit Warning] Не удалось записать в audit_log:", err.message);
  }
}

export async function initializePortalAccessSchema(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS client_portal_invitations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      auth_mode TEXT NOT NULL CHECK(auth_mode IN ('credentials', 'link')),
      login_identifier TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'accepted', 'expired', 'revoked')),
      expires_at DATETIME NOT NULL,
      accepted_at DATETIME,
      created_by_membership_id INTEGER NOT NULL REFERENCES memberships(id),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_portal_invitations_token ON client_portal_invitations(token_hash, status);
    CREATE INDEX IF NOT EXISTS idx_portal_invitations_client ON client_portal_invitations(clinic_id, client_id, status);
  `);

  try {
    await db.exec("ALTER TABLE client_portal_bindings ADD COLUMN suspended_at DATETIME");
  } catch {
    /* column already exists */
  }

  try {
    await db.exec("ALTER TABLE client_portal_bindings ADD COLUMN suspension_reason TEXT");
  } catch {
    /* column already exists */
  }
}

export async function getPortalAccessStatus(db, clinicId, clientId) {
  const client = await db.get(
    "SELECT id, full_name AS fullName, email, phone, status FROM clients WHERE id = ? AND clinic_id = ?",
    [clientId, clinicId],
  );
  if (!client) throw problem(404, "client_not_found", "Клиент не найден");

  // Ищем привязку кабинета
  const binding = await db.get(
    `SELECT b.id, b.membership_id AS membershipId, b.status, b.suspended_at AS suspendedAt,
            b.suspension_reason AS suspensionReason, b.invited_at AS invitedAt,
            m.account_id AS accountId, a.email AS accountEmail, a.phone AS accountPhone,
            (SELECT MAX(last_seen_at) FROM sessions WHERE account_id = a.id) AS lastSeenAt
       FROM client_portal_bindings b
       JOIN memberships m ON m.id = b.membership_id
       JOIN accounts a ON a.id = m.account_id
      WHERE b.clinic_id = ? AND b.client_id = ?
      ORDER BY b.id DESC LIMIT 1`,
    [clinicId, clientId],
  );

  // Последнее активное приглашение
  const invitation = await db.get(
    `SELECT id, auth_mode AS authMode, login_identifier AS loginIdentifier,
            status, expires_at AS expiresAt, created_at AS createdAt
       FROM client_portal_invitations
      WHERE clinic_id = ? AND client_id = ?
      ORDER BY id DESC LIMIT 1`,
    [clinicId, clientId],
  );

  let status = "not_activated";
  if (binding) {
    if (binding.status === "revoked" || binding.suspendedAt) {
      status = "suspended";
    } else if (binding.status === "active") {
      status = "active";
    }
  }

  return {
    status,
    client: {
      id: client.id,
      fullName: client.fullName,
      email: client.email || "",
      phone: client.phone || "",
    },
    account: binding ? {
      email: binding.accountEmail || "",
      phone: binding.accountPhone || "",
      lastSeenAt: binding.lastSeenAt || null,
      suspendedAt: binding.suspendedAt || null,
      suspensionReason: binding.suspensionReason || "",
    } : null,
    invitation: invitation ? {
      authMode: invitation.authMode,
      loginIdentifier: invitation.loginIdentifier,
      status: invitation.status,
      expiresAt: invitation.expiresAt,
      isExpired: new Date(invitation.expiresAt) < new Date(),
    } : null,
  };
}

export async function issueCredentialsAccess(db, clinicId, clientId, payload, actor) {
  const { identifierType = "email", password, sendEmail: shouldSendEmail = false } = payload;

  const client = await db.get(
    "SELECT id, full_name AS fullName, email, phone, status FROM clients WHERE id = ? AND clinic_id = ?",
    [clientId, clinicId],
  );
  if (!client) throw problem(404, "client_not_found", "Клиент не найден");

  const identifier = identifierType === "email" ? (client.email || "").trim().toLowerCase() : (client.phone || "").trim();
  if (!identifier) {
    throw problem(400, "missing_identifier", identifierType === "email" ? "У клиента в карточке не указан email" : "У клиента в карточке не указан номер телефона");
  }

  if (!password || password.length < 6) {
    throw problem(400, "password_too_short", "Пароль должен содержать не менее 6 символов");
  }

  const passwordHash = await bcrypt.hash(password, 10);

  // Ищем существующий аккаунт по email или phone
  let account = await db.get(
    "SELECT id, email, phone FROM accounts WHERE (email != '' AND lower(email) = ?) OR (phone != '' AND phone = ?)",
    [identifier.toLowerCase(), identifier],
  );

  if (account) {
    await db.run(
      "UPDATE accounts SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [passwordHash, account.id],
    );
  } else {
    const res = await db.run(
      `INSERT INTO accounts (username, email, phone, password_hash, name)
       VALUES (?, ?, ?, ?, ?)`,
      [identifier, identifierType === "email" ? identifier : "", identifierType === "phone" ? identifier : "", passwordHash, client.fullName],
    );
    account = { id: res.lastID };
  }

  // Проверяем membership
  let member = await db.get(
    "SELECT id FROM memberships WHERE account_id = ? AND clinic_id = ? AND role = 'client'",
    [account.id, clinicId],
  );
  if (!member) {
    const memRes = await db.run(
      `INSERT INTO memberships (account_id, clinic_id, username, role)
       VALUES (?, ?, ?, 'client')`,
      [account.id, clinicId, identifier],
    );
    member = { id: memRes.lastID };
  }

  // Привязка client_portal_bindings
  const existingBinding = await db.get(
    "SELECT id FROM client_portal_bindings WHERE clinic_id = ? AND client_id = ?",
    [clinicId, clientId],
  );
  if (existingBinding) {
    await db.run(
      `UPDATE client_portal_bindings
          SET membership_id = ?, status = 'active', suspended_at = NULL, suspension_reason = NULL, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?`,
      [member.id, existingBinding.id],
    );
  } else {
    await db.run(
      `INSERT INTO client_portal_bindings (clinic_id, membership_id, client_id, role_in_family, status, accepted_at)
       VALUES (?, ?, ?, 'primary', 'active', CURRENT_TIMESTAMP)`,
      [clinicId, member.id, clientId],
    );
  }

  // Отзываем старые приглашения
  await db.run(
    "UPDATE client_portal_invitations SET status = 'revoked', updated_at = CURRENT_TIMESTAMP WHERE clinic_id = ? AND client_id = ? AND status = 'pending'",
    [clinicId, clientId],
  );

  let mailResult = { sent: false };
  if (shouldSendEmail && client.email) {
    const clinic = await db.get("SELECT name FROM clinics WHERE id = ?", [clinicId]);
    const clinicTitle = clinic?.name || "Ветеринарная клиника";

    mailResult = await sendEmail({
      db,
      clinicId,
      to: client.email,
      subject: `Доступ в личный кабинет Heew Care · ${clinicTitle}`,
      text: `Здравствуйте, ${client.fullName}!\n\nВам открыт доступ в личный кабинет клиники ${clinicTitle}.\nЛогин: ${identifier}\nПароль: ${password}\nВход: http://crm.localhost/login`,
      html: `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 540px; margin: 0 auto; padding: 24px; color: #18181b;">
          <h2 style="font-size: 20px; font-weight: 700; margin-bottom: 12px;">Личный кабинет Heew Care</h2>
          <p style="font-size: 14px; color: #52525b; line-height: 1.5;">Здравствуйте, <strong>${client.fullName}</strong>!<br>Вам открыт доступ в личный кабинет клиники <strong>${clinicTitle}</strong>.</p>
          <div style="background: #f4f4f5; border-radius: 12px; padding: 16px; margin: 20px 0; font-size: 14px;">
            <p style="margin: 0 0 8px 0;"><strong>Логин:</strong> <code style="background: #fff; padding: 2px 6px; border-radius: 4px;">${identifier}</code></p>
            <p style="margin: 0;"><strong>Пароль:</strong> <code style="background: #fff; padding: 2px 6px; border-radius: 4px;">${password}</code></p>
          </div>
          <p style="font-size: 13px; color: #71717a;">В личном кабинете вы можете следить за здоровьем питомцев, просматривать назначения врача, прививки и счета.</p>
          <div style="margin-top: 24px;">
            <a href="http://crm.localhost/login" style="background: #18181b; color: #fff; text-decoration: none; padding: 10px 20px; border-radius: 8px; font-weight: 600; font-size: 13px; display: inline-block;">Войти в личный кабинет</a>
          </div>
        </div>
      `,
    });
  }

  await audit(db, clinicId, actor, "portal_access.credentials_issued", clientId, { identifier, emailSent: mailResult.sent });

  return {
    ok: true,
    identifier,
    password,
    emailSent: mailResult.sent,
    mailMethod: mailResult.method || null,
  };
}

export async function issueLinkInvitation(db, clinicId, clientId, payload, actor) {
  const { identifierType = "email", sendEmail: shouldSendEmail = false } = payload;

  const client = await db.get(
    "SELECT id, full_name AS fullName, email, phone, status FROM clients WHERE id = ? AND clinic_id = ?",
    [clientId, clinicId],
  );
  if (!client) throw problem(404, "client_not_found", "Клиент не найден");

  const identifier = identifierType === "email" ? (client.email || "").trim().toLowerCase() : (client.phone || "").trim();
  if (!identifier) {
    throw problem(400, "missing_identifier", identifierType === "email" ? "У клиента в карточке не указан email" : "У клиента в карточке не указан номер телефона");
  }

  // Генерируем 256-bit токен
  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
  const expiresAt = new Date(Date.now() + 48 * 3600 * 1000).toISOString();

  // Отзываем предыдущие
  await db.run(
    "UPDATE client_portal_invitations SET status = 'revoked', updated_at = CURRENT_TIMESTAMP WHERE clinic_id = ? AND client_id = ? AND status = 'pending'",
    [clinicId, clientId],
  );

  await db.run(
    `INSERT INTO client_portal_invitations
       (clinic_id, client_id, token_hash, auth_mode, login_identifier, status, expires_at, created_by_membership_id)
     VALUES (?, ?, ?, 'link', ?, 'pending', ?, ?)`,
    [clinicId, clientId, tokenHash, identifier, expiresAt, actor.membership_id],
  );

  const inviteUrl = `/portal/activate?token=${rawToken}`;
  const fullInviteUrl = `http://crm.localhost${inviteUrl}`;

  let mailResult = { sent: false };
  if (shouldSendEmail && client.email) {
    const clinic = await db.get("SELECT name FROM clinics WHERE id = ?", [clinicId]);
    const clinicTitle = clinic?.name || "Ветеринарная клиника";

    mailResult = await sendEmail({
      db,
      clinicId,
      to: client.email,
      subject: `Активация личного кабинета · ${clinicTitle}`,
      text: `Здравствуйте, ${client.fullName}!\n\nВам открыт доступ в личный кабинет Heew Care клиники ${clinicTitle}.\nДля установки пароля и входа перейдите по ссылке (действует 48 часов):\n${fullInviteUrl}`,
      html: `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 540px; margin: 0 auto; padding: 24px; color: #18181b;">
          <h2 style="font-size: 20px; font-weight: 700; margin-bottom: 12px;">Активация кабинета Heew Care</h2>
          <p style="font-size: 14px; color: #52525b; line-height: 1.5;">Здравствуйте, <strong>${client.fullName}</strong>!<br>Вам открыт доступ в личный кабинет питомца клиники <strong>${clinicTitle}</strong>.</p>
          <div style="margin: 24px 0;">
            <a href="${fullInviteUrl}" style="background: #10b981; color: #fff; text-decoration: none; padding: 12px 24px; border-radius: 10px; font-weight: 700; font-size: 14px; display: inline-block;">Установить пароль и войти</a>
          </div>
          <p style="font-size: 12px; color: #a1a1aa; line-height: 1.4;">Ссылка действительна в течение 48 часов. Если кнопка не открывается, скопируйте ссылку в браузер:<br><span style="color: #71717a;">${fullInviteUrl}</span></p>
        </div>
      `,
    });
  }

  await audit(db, clinicId, actor, "portal_access.invite_link_issued", clientId, { identifier, expiresAt, emailSent: mailResult.sent });

  return {
    ok: true,
    token: rawToken,
    inviteUrl,
    fullInviteUrl,
    expiresAt,
    emailSent: mailResult.sent,
    mailMethod: mailResult.method || null,
  };
}

export async function resetClientPassword(db, clinicId, clientId, payload, actor) {
  const { mode = "manual", newPassword, sendEmail: shouldSendEmail = false } = payload;

  const client = await db.get(
    "SELECT id, full_name AS fullName, email, phone FROM clients WHERE id = ? AND clinic_id = ?",
    [clientId, clinicId],
  );
  if (!client) throw problem(404, "client_not_found", "Клиент не найден");

  if (mode === "manual") {
    if (!newPassword || newPassword.length < 6) {
      throw problem(400, "password_too_short", "Пароль должен содержать не менее 6 символов");
    }

    const binding = await db.get(
      "SELECT membership_id FROM client_portal_bindings WHERE clinic_id = ? AND client_id = ?",
      [clinicId, clientId],
    );
    if (!binding) {
      // Создаем доступ через credentials
      return issueCredentialsAccess(db, clinicId, clientId, { password: newPassword, sendEmail: shouldSendEmail }, actor);
    }

    const member = await db.get("SELECT account_id FROM memberships WHERE id = ?", [binding.membership_id]);
    if (!member) throw problem(404, "account_not_found", "Учетная запись клиента не найдена");

    const passwordHash = await bcrypt.hash(newPassword, 10);
    await db.run("UPDATE accounts SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", [passwordHash, member.account_id]);

    // Инвалидируем существующие сессии чтобы заставить войти с новым паролем
    await db.run("DELETE FROM sessions WHERE account_id = ?", [member.account_id]);

    let mailResult = { sent: false };
    if (shouldSendEmail && client.email) {
      mailResult = await sendEmail({
        db,
        clinicId,
        to: client.email,
        subject: "Ваш пароль в личный кабинет изменён",
        text: `Здравствуйте, ${client.fullName}!\n\nВаш новый пароль для входа: ${newPassword}\nВход: http://crm.localhost/login`,
        html: `<p>Здравствуйте, ${client.fullName}!<br>Ваш новый пароль в личный кабинет: <strong>${newPassword}</strong></p>`,
      });
    }

    await audit(db, clinicId, actor, "portal_access.password_reset", clientId, { mode: "manual", emailSent: mailResult.sent });

    return { ok: true, mode: "manual", password: newPassword, emailSent: mailResult.sent };
  }

  // mode === 'link': создаем ссылку-приглашение для смены пароля
  return issueLinkInvitation(db, clinicId, clientId, { identifierType: "email", sendEmail: shouldSendEmail }, actor);
}

export async function toggleClientSuspension(db, clinicId, clientId, payload, actor) {
  const { suspend, reason = "" } = payload;

  const binding = await db.get(
    "SELECT id, membership_id FROM client_portal_bindings WHERE clinic_id = ? AND client_id = ?",
    [clinicId, clientId],
  );
  if (!binding) throw problem(404, "binding_not_found", "Кабинет клиента не активирован");

  const member = await db.get("SELECT account_id FROM memberships WHERE id = ?", [binding.membership_id]);

  if (suspend) {
    await db.run(
      "UPDATE client_portal_bindings SET status = 'revoked', suspended_at = CURRENT_TIMESTAMP, suspension_reason = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [(reason || "Доступ приостановлен администратором клиники").trim(), binding.id],
    );

    // Удаляем активные сессии
    if (member?.account_id) {
      await db.run("DELETE FROM sessions WHERE account_id = ?", [member.account_id]);
    }
  } else {
    await db.run(
      "UPDATE client_portal_bindings SET status = 'active', suspended_at = NULL, suspension_reason = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [binding.id],
    );
  }

  await audit(db, clinicId, actor, suspend ? "portal_access.suspended" : "portal_access.unsuspended", clientId, { reason: reason || "" });

  return getPortalAccessStatus(db, clinicId, clientId);
}

export async function verifyInvitationToken(db, rawToken) {
  if (!rawToken || typeof rawToken !== "string") {
    throw problem(400, "invalid_token", "Токен активации не указан");
  }

  const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");

  const invitation = await db.get(
    `SELECT i.id, i.clinic_id AS clinicId, i.client_id AS clientId,
            i.login_identifier AS loginIdentifier, i.status, i.expires_at AS expiresAt,
            c.full_name AS clientName, c.email AS clientEmail, c.phone AS clientPhone,
            cl.name AS clinicName, cl.subdomain, cl.city, cl.address,
            ps.logo_data_url AS logoDataUrl, ps.accent_color AS accentColor
       FROM client_portal_invitations i
       JOIN clients c ON c.id = i.client_id
       JOIN clinics cl ON cl.id = i.clinic_id
       LEFT JOIN clinic_print_settings ps ON ps.clinic_id = i.clinic_id
      WHERE i.token_hash = ?`,
    [tokenHash],
  );

  if (!invitation) {
    throw problem(404, "invitation_not_found", "Ссылка активации недействительна или не существует");
  }

  if (invitation.status === "accepted") {
    throw problem(410, "invitation_already_used", "Эта ссылка активации уже была использована. Вы можете войти со своим паролем.");
  }

  if (invitation.status === "revoked") {
    throw problem(410, "invitation_revoked", "Ссылка активации была отозвана клиникой. Обратитесь к администратору.");
  }

  if (new Date(invitation.expiresAt) < new Date()) {
    throw problem(410, "invitation_expired", "Срок действия ссылки активации истёк. Запросите новую ссылку в клинике.");
  }

  // Получаем список питомцев
  const pets = await db.all(
    "SELECT id, alias, type, breed, photo_data_url AS photoDataUrl FROM pets WHERE client_id = ? AND clinic_id = ? AND status != 'archived'",
    [invitation.clientId, invitation.clinicId],
  );

  return {
    valid: true,
    client: {
      id: invitation.clientId,
      fullName: invitation.clientName,
      email: invitation.clientEmail || "",
      phone: invitation.clientPhone || "",
      loginIdentifier: invitation.loginIdentifier,
    },
    clinic: {
      id: invitation.clinicId,
      name: invitation.clinicName,
      subdomain: invitation.subdomain,
      city: invitation.city,
      address: invitation.address,
      logoDataUrl: invitation.logoDataUrl || "",
      accentColor: invitation.accentColor || "#10b981",
    },
    pets,
  };
}

export async function completeActivation(db, rawToken, payload, sessionCreator) {
  const { chosenIdentifier, password } = payload;
  const verification = await verifyInvitationToken(db, rawToken);

  if (!password || password.length < 6) {
    throw problem(400, "password_too_short", "Пароль должен содержать не менее 6 символов");
  }

  const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
  const identifier = (chosenIdentifier || verification.client.loginIdentifier || verification.client.email || verification.client.phone).trim();

  const isEmail = identifier.includes("@");
  const passwordHash = await bcrypt.hash(password, 10);

  // Ищем или создаем аккаунт
  let account = await db.get(
    "SELECT id, email, phone FROM accounts WHERE (email != '' AND lower(email) = ?) OR (phone != '' AND phone = ?)",
    [identifier.toLowerCase(), identifier],
  );

  if (account) {
    await db.run(
      "UPDATE accounts SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [passwordHash, account.id],
    );
  } else {
    const res = await db.run(
      `INSERT INTO accounts (username, email, phone, password_hash, name)
       VALUES (?, ?, ?, ?, ?)`,
      [identifier, isEmail ? identifier : "", !isEmail ? identifier : "", passwordHash, verification.client.fullName],
    );
    account = { id: res.lastID };
  }

  // Привязываем membership
  let member = await db.get(
    "SELECT id FROM memberships WHERE account_id = ? AND clinic_id = ? AND role = 'client'",
    [account.id, verification.clinic.id],
  );
  if (!member) {
    const memRes = await db.run(
      `INSERT INTO memberships (account_id, clinic_id, username, role)
       VALUES (?, ?, ?, 'client')`,
      [account.id, verification.clinic.id, identifier],
    );
    member = { id: memRes.lastID };
  }

  // Привязка client_portal_bindings
  const existingBinding = await db.get(
    "SELECT id FROM client_portal_bindings WHERE clinic_id = ? AND client_id = ?",
    [verification.clinic.id || 1, verification.client.id],
  );
  if (existingBinding) {
    await db.run(
      "UPDATE client_portal_bindings SET membership_id = ?, status = 'active', accepted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [member.id, existingBinding.id],
    );
  } else {
    await db.run(
      `INSERT INTO client_portal_bindings (clinic_id, membership_id, client_id, role_in_family, status, accepted_at)
       VALUES (?, ?, ?, 'primary', 'active', CURRENT_TIMESTAMP)`,
      [verification.clinic.id || 1, member.id, verification.client.id],
    );
  }

  // Помечаем приглашение как accepted
  await db.run(
    "UPDATE client_portal_invitations SET status = 'accepted', accepted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE token_hash = ?",
    [tokenHash],
  );

  let sessionToken = null;
  if (typeof sessionCreator === "function") {
    sessionToken = await sessionCreator(account.id, member.id);
  }

  return {
    ok: true,
    sessionToken,
    client: verification.client,
  };
}

export function registerPortalAccessRoutes({ app, db, requireClinicUser, createSession, setSessionCookie }) {
  // Получение статуса доступа клиента в ЛК
  app.get("/api/clients/:id/portal-access", requireClinicUser, async (req, res, next) => {
    try {
      const result = await getPortalAccessStatus(db, req.currentUser.clinic_id, Number(req.params.id));
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Выдача доступа через логин и сгенерированный пароль
  app.post("/api/clients/:id/portal-access/credentials", requireClinicUser, async (req, res, next) => {
    try {
      const result = await issueCredentialsAccess(db, req.currentUser.clinic_id, Number(req.params.id), req.body || {}, req.currentUser);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Создание одноразовой ссылки-приглашения
  app.post("/api/clients/:id/portal-access/invite-link", requireClinicUser, async (req, res, next) => {
    try {
      const result = await issueLinkInvitation(db, req.currentUser.clinic_id, Number(req.params.id), req.body || {}, req.currentUser);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Сброс / восстановление пароля
  app.post("/api/clients/:id/portal-access/reset-password", requireClinicUser, async (req, res, next) => {
    try {
      const result = await resetClientPassword(db, req.currentUser.clinic_id, Number(req.params.id), req.body || {}, req.currentUser);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Блокировка / разблокировка доступа
  app.post("/api/clients/:id/portal-access/toggle-suspend", requireClinicUser, async (req, res, next) => {
    try {
      const result = await toggleClientSuspension(db, req.currentUser.clinic_id, Number(req.params.id), req.body || {}, req.currentUser);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Публичная проверка ссылки активации
  app.get("/api/portal/activate/verify", async (req, res, next) => {
    try {
      const result = await verifyInvitationToken(db, String(req.query.token || ""));
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Завершение самостоятельной активации
  app.post("/api/portal/activate/complete", async (req, res, next) => {
    try {
      const result = await completeActivation(
        db,
        String(req.body?.token || ""),
        req.body || {},
        async (accountId, membershipId) => {
          if (typeof createSession === "function") {
            return createSession(accountId, membershipId);
          }
          return null;
        },
      );

      if (result.sessionToken && typeof setSessionCookie === "function") {
        setSessionCookie(res, result.sessionToken);
      }

      res.json({ ok: true, client: result.client });
    } catch (err) {
      next(err);
    }
  });
}

