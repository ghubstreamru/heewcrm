import crypto from "node:crypto";
import { chmod, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import nodemailer from "nodemailer";

function problem(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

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
  if (!value) return "";
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", await encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(String(value), "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), encrypted.toString("base64url")].join(".");
}

async function decrypt(value) {
  if (!value) return "";
  const [version, iv, tag, payload] = String(value || "").split(".");
  if (version !== "v1" || !payload) throw new Error("Некорректный формат секрета");
  const decipher = crypto.createDecipheriv("aes-256-gcm", await encryptionKey(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(payload, "base64url")), decipher.final()]).toString("utf8");
}

export async function initializeSmtpSchema(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS clinic_smtp_settings (
      clinic_id INTEGER PRIMARY KEY REFERENCES clinics(id) ON DELETE CASCADE,
      host TEXT NOT NULL,
      port INTEGER NOT NULL DEFAULT 465,
      secure INTEGER NOT NULL DEFAULT 1,
      username TEXT NOT NULL,
      password_encrypted TEXT NOT NULL,
      from_name TEXT NOT NULL,
      from_email TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);
}

export async function getSmtpSettings(db, clinicId) {
  const row = await db.get(
    `SELECT clinic_id AS clinicId, host, port, secure, username,
            password_encrypted AS passwordEncrypted,
            from_name AS fromName, from_email AS fromEmail,
            is_active AS isActive, updated_at AS updatedAt
       FROM clinic_smtp_settings
      WHERE clinic_id = ?`,
    [clinicId],
  );
  if (!row) {
    return {
      configured: false,
      host: "",
      port: 465,
      secure: true,
      username: "",
      hasPassword: false,
      fromName: "",
      fromEmail: "",
      isActive: true,
    };
  }

  return {
    configured: true,
    host: row.host,
    port: row.port,
    secure: Boolean(row.secure),
    username: row.username,
    hasPassword: Boolean(row.passwordEncrypted),
    fromName: row.fromName,
    fromEmail: row.fromEmail,
    isActive: Boolean(row.isActive),
    updatedAt: row.updatedAt,
  };
}

export async function saveSmtpSettings(db, clinicId, payload) {
  const { host, port = 465, secure = true, username, password, fromName, fromEmail, isActive = true } = payload;

  if (!host || typeof host !== "string" || !host.trim()) {
    throw problem(400, "invalid_host", "Укажите адрес SMTP-сервера");
  }
  if (!username || typeof username !== "string" || !username.trim()) {
    throw problem(400, "invalid_username", "Укажите логин для SMTP");
  }
  if (!fromEmail || typeof fromEmail !== "string" || !fromEmail.includes("@")) {
    throw problem(400, "invalid_from_email", "Укажите корректный email отправителя");
  }

  const existing = await db.get("SELECT password_encrypted FROM clinic_smtp_settings WHERE clinic_id = ?", [clinicId]);

  let passwordEncrypted = existing?.password_encrypted || "";
  if (password && typeof password === "string" && password.trim()) {
    passwordEncrypted = await encrypt(password.trim());
  } else if (!passwordEncrypted) {
    throw problem(400, "password_required", "Укажите пароль для подключения к SMTP");
  }

  await db.run(
    `INSERT INTO clinic_smtp_settings
       (clinic_id, host, port, secure, username, password_encrypted, from_name, from_email, is_active, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(clinic_id) DO UPDATE SET
       host = excluded.host,
       port = excluded.port,
       secure = excluded.secure,
       username = excluded.username,
       password_encrypted = excluded.password_encrypted,
       from_name = excluded.from_name,
       from_email = excluded.from_email,
       is_active = excluded.is_active,
       updated_at = CURRENT_TIMESTAMP`,
    [clinicId, host.trim(), Number(port) || 465, secure ? 1 : 0, username.trim(), passwordEncrypted, (fromName || "").trim(), fromEmail.trim(), isActive ? 1 : 0],
  );

  return getSmtpSettings(db, clinicId);
}

export async function testSmtpConnection(settings, passwordRaw = null) {
  const { host, port, secure, username, passwordEncrypted } = settings;
  const password = passwordRaw || (passwordEncrypted ? await decrypt(passwordEncrypted) : "");

  if (!password) {
    throw problem(400, "password_required", "Пароль SMTP не задан");
  }

  const transporter = nodemailer.createTransport({
    host,
    port: Number(port) || 465,
    secure: Boolean(secure),
    auth: {
      user: username,
      pass: password,
    },
    connectionTimeout: 8000,
    greetingTimeout: 5000,
    socketTimeout: 10000,
  });

  try {
    await transporter.verify();
    return { ok: true, message: "Соединение с почтовым сервером успешно установлено" };
  } catch (err) {
    const message = err.message || "Ошибка соединения с SMTP";
    throw problem(422, "smtp_connection_failed", `Не удалось подключиться к SMTP: ${message}`);
  }
}

export async function sendEmail({ db, clinicId, to, subject, html, text }) {
  if (!to || !to.includes("@")) {
    return { sent: false, reason: "invalid_recipient_email" };
  }

  // 1. Корпоративный SMTP клиники
  const smtpRow = await db.get(
    `SELECT host, port, secure, username, password_encrypted, from_name, from_email, is_active
       FROM clinic_smtp_settings
      WHERE clinic_id = ? AND is_active = 1`,
    [clinicId],
  );

  if (smtpRow && smtpRow.host && smtpRow.password_encrypted) {
    try {
      const password = await decrypt(smtpRow.password_encrypted);
      const transporter = nodemailer.createTransport({
        host: smtpRow.host,
        port: Number(smtpRow.port) || 465,
        secure: Boolean(smtpRow.secure),
        auth: {
          user: smtpRow.username,
          pass: password,
        },
        connectionTimeout: 8000,
        greetingTimeout: 5000,
      });

      const fromHeader = smtpRow.from_name
        ? `"${smtpRow.from_name}" <${smtpRow.from_email || smtpRow.username}>`
        : smtpRow.from_email || smtpRow.username;

      const info = await transporter.sendMail({
        from: fromHeader,
        to,
        subject,
        text,
        html,
      });

      return { sent: true, method: "smtp", messageId: info.messageId };
    } catch (err) {
      console.warn(`[SMTP Warning] Ошибка отправки через корпоративный SMTP клиники ${clinicId}:`, err.message);
    }
  }

  return { sent: false, method: "manual", reason: "no_active_mail_provider" };
}

export function registerSmtpRoutes({ app, db, requireClinicUser }) {
  app.get("/api/clinic/smtp", requireClinicUser, async (req, res, next) => {
    try {
      const settings = await getSmtpSettings(db, req.currentUser.clinic_id);
      res.json(settings);
    } catch (err) {
      next(err);
    }
  });

  app.put("/api/clinic/smtp", requireClinicUser, async (req, res, next) => {
    try {
      const updated = await saveSmtpSettings(db, req.currentUser.clinic_id, req.body || {});
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/clinic/smtp/test", requireClinicUser, async (req, res, next) => {
    try {
      const settings = await getSmtpSettings(db, req.currentUser.clinic_id);
      const rawPassword = req.body?.password;
      const testResult = await testSmtpConnection(
        {
          host: req.body?.host || settings.host,
          port: req.body?.port || settings.port,
          secure: req.body?.secure !== undefined ? req.body.secure : settings.secure,
          username: req.body?.username || settings.username,
          passwordEncrypted: (await db.get("SELECT password_encrypted FROM clinic_smtp_settings WHERE clinic_id = ?", [req.currentUser.clinic_id]))?.password_encrypted,
        },
        rawPassword,
      );
      res.json(testResult);
    } catch (err) {
      next(err);
    }
  });
}

