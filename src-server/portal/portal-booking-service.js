import { sendEmail } from "../mail/smtp-service.js";

function problem(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

// ─── Миграция схемы ──────────────────────────────────────────────────────────

export async function initializeBookingSchema(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS clinic_booking_settings (
      clinic_id INTEGER PRIMARY KEY REFERENCES clinics(id) ON DELETE CASCADE,

      -- Главный рубильник
      online_booking_enabled      INTEGER NOT NULL DEFAULT 0,

      -- Разрешённые действия
      allow_new_booking           INTEGER NOT NULL DEFAULT 1,
      allow_reschedule            INTEGER NOT NULL DEFAULT 1,
      allow_cancellation          INTEGER NOT NULL DEFAULT 1,

      -- Режим расчёта слотов
      -- 'schedule' = из сетки смен врачей, 'windows' = из произвольных окон ниже
      slot_mode                   TEXT NOT NULL DEFAULT 'schedule'
                                  CHECK(slot_mode IN ('schedule','windows')),
      -- JSON: [{"day":1,"from":"09:00","to":"18:00"},...]   (0=Вс,1=Пн,…,6=Сб)
      booking_windows_json        TEXT NOT NULL DEFAULT '[]',

      -- Горизонт и минимальный notice записи
      booking_horizon_days        INTEGER NOT NULL DEFAULT 30,
      min_advance_hours           INTEGER NOT NULL DEFAULT 2,

      -- Notice для отмены / переноса
      cancel_notice_hours         INTEGER NOT NULL DEFAULT 24,
      reschedule_notice_hours     INTEGER NOT NULL DEFAULT 4,

      -- Лимит отмен в месяц (0 = без ограничений)
      max_cancellations_per_month INTEGER NOT NULL DEFAULT 3,

      -- Что видит клиент
      show_service_price          INTEGER NOT NULL DEFAULT 0,

      -- Подтверждение: 0 = регистратура вручную, 1 = автоматически
      auto_confirm                INTEGER NOT NULL DEFAULT 0,
      confirmation_message        TEXT NOT NULL DEFAULT '',

      -- Фильтры (NULL = все; JSON-массив ID)
      allowed_branch_ids          TEXT DEFAULT NULL,
      allowed_service_ids         TEXT DEFAULT NULL,

      -- Отправлять уведомления клиенту (при наличии SMTP / UniSender)
      notify_on_confirm           INTEGER NOT NULL DEFAULT 1,
      notify_on_decline           INTEGER NOT NULL DEFAULT 1,

      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS portal_appointment_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id  INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      client_id  INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
      pet_id     INTEGER NOT NULL REFERENCES pets(id) ON DELETE CASCADE,
      binding_id INTEGER NOT NULL REFERENCES client_portal_bindings(id),

      -- Тип заявки
      request_type TEXT NOT NULL
        CHECK(request_type IN ('new','reschedule','cancel')),

      -- Желаемые параметры (для cancel может быть NULL)
      requested_at  DATETIME,
      branch_id     INTEGER REFERENCES clinic_branches(id) ON DELETE SET NULL,
      service_id    INTEGER REFERENCES clinic_services(id) ON DELETE SET NULL,
      client_comment TEXT NOT NULL DEFAULT '',

      -- Для reschedule/cancel — затрагиваемый приём
      target_appointment_id INTEGER REFERENCES clinic_appointments(id) ON DELETE SET NULL,

      -- Статус обработки
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK(status IN ('pending','confirmed','declined','cancelled_by_client')),
      processed_by_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,
      decline_reason TEXT NOT NULL DEFAULT '',
      -- Созданный приём (при auto_confirm или при ручном подтверждении)
      resulting_appointment_id INTEGER REFERENCES clinic_appointments(id) ON DELETE SET NULL,

      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_portal_requests_clinic
      ON portal_appointment_requests(clinic_id, status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_portal_requests_client
      ON portal_appointment_requests(clinic_id, client_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_portal_requests_target
      ON portal_appointment_requests(clinic_id, target_appointment_id);
  `);
}

// ─── Настройки клиники ────────────────────────────────────────────────────────

export async function getBookingSettings(db, clinicId) {
  const row = await db.get(
    "SELECT * FROM clinic_booking_settings WHERE clinic_id=?",
    [clinicId],
  );
  if (!row) {
    return {
      onlineBookingEnabled: false,
      allowNewBooking: true,
      allowReschedule: true,
      allowCancellation: true,
      slotMode: "schedule",
      bookingWindows: [],
      bookingHorizonDays: 30,
      minAdvanceHours: 2,
      cancelNoticeHours: 24,
      rescheduleNoticeHours: 4,
      maxCancellationsPerMonth: 3,
      showServicePrice: false,
      autoConfirm: false,
      confirmationMessage: "",
      allowedBranchIds: null,
      allowedServiceIds: null,
      notifyOnConfirm: true,
      notifyOnDecline: true,
    };
  }
  return serializeSettings(row);
}

function serializeSettings(row) {
  const parseIds = (val) => {
    if (!val) return null;
    try { return JSON.parse(val); } catch { return null; }
  };
  const parseWindows = (val) => {
    try { return JSON.parse(val || "[]"); } catch { return []; }
  };
  return {
    onlineBookingEnabled: Boolean(row.online_booking_enabled),
    allowNewBooking: Boolean(row.allow_new_booking),
    allowReschedule: Boolean(row.allow_reschedule),
    allowCancellation: Boolean(row.allow_cancellation),
    slotMode: row.slot_mode || "schedule",
    bookingWindows: parseWindows(row.booking_windows_json),
    bookingHorizonDays: row.booking_horizon_days ?? 30,
    minAdvanceHours: row.min_advance_hours ?? 2,
    cancelNoticeHours: row.cancel_notice_hours ?? 24,
    rescheduleNoticeHours: row.reschedule_notice_hours ?? 4,
    maxCancellationsPerMonth: row.max_cancellations_per_month ?? 3,
    showServicePrice: Boolean(row.show_service_price),
    autoConfirm: Boolean(row.auto_confirm),
    confirmationMessage: row.confirmation_message || "",
    allowedBranchIds: parseIds(row.allowed_branch_ids),
    allowedServiceIds: parseIds(row.allowed_service_ids),
    notifyOnConfirm: Boolean(row.notify_on_confirm),
    notifyOnDecline: Boolean(row.notify_on_decline),
  };
}

export async function saveBookingSettings(db, clinicId, payload) {
  const p = payload || {};
  const boolCol = (v, def = 1) => (v === undefined ? def : v ? 1 : 0);
  const jsonOrNull = (arr) =>
    Array.isArray(arr) && arr.length > 0 ? JSON.stringify(arr) : null;

  // Валидация числовых полей
  const horizon = Math.max(1, Math.min(365, Number(p.bookingHorizonDays) || 30));
  const minAdv  = Math.max(0, Math.min(168, Number(p.minAdvanceHours) || 2));
  const cancelN = Math.max(0, Math.min(168, Number(p.cancelNoticeHours) || 24));
  const rescN   = Math.max(0, Math.min(168, Number(p.rescheduleNoticeHours) || 4));
  const maxCan  = Math.max(0, Math.min(99, Number(p.maxCancellationsPerMonth) || 3));
  const slotMode = ["schedule", "windows"].includes(p.slotMode) ? p.slotMode : "schedule";

  let windows = [];
  if (Array.isArray(p.bookingWindows)) {
    windows = p.bookingWindows
      .filter((w) => typeof w === "object" && w !== null && typeof w.day === "number")
      .map((w) => ({
        day: Math.max(0, Math.min(6, w.day)),
        from: String(w.from || "09:00").slice(0, 5),
        to: String(w.to || "18:00").slice(0, 5),
      }));
  }

  const existing = await db.get(
    "SELECT clinic_id FROM clinic_booking_settings WHERE clinic_id=?",
    [clinicId],
  );

  if (existing) {
    await db.run(
      `UPDATE clinic_booking_settings SET
        online_booking_enabled=?,allow_new_booking=?,allow_reschedule=?,allow_cancellation=?,
        slot_mode=?,booking_windows_json=?,
        booking_horizon_days=?,min_advance_hours=?,
        cancel_notice_hours=?,reschedule_notice_hours=?,max_cancellations_per_month=?,
        show_service_price=?,auto_confirm=?,confirmation_message=?,
        allowed_branch_ids=?,allowed_service_ids=?,
        notify_on_confirm=?,notify_on_decline=?,
        updated_at=CURRENT_TIMESTAMP
       WHERE clinic_id=?`,
      [
        boolCol(p.onlineBookingEnabled, 0),
        boolCol(p.allowNewBooking), boolCol(p.allowReschedule), boolCol(p.allowCancellation),
        slotMode, JSON.stringify(windows),
        horizon, minAdv, cancelN, rescN, maxCan,
        boolCol(p.showServicePrice, 0), boolCol(p.autoConfirm, 0),
        String(p.confirmationMessage || "").slice(0, 500),
        jsonOrNull(p.allowedBranchIds), jsonOrNull(p.allowedServiceIds),
        boolCol(p.notifyOnConfirm), boolCol(p.notifyOnDecline),
        clinicId,
      ],
    );
  } else {
    await db.run(
      `INSERT INTO clinic_booking_settings
        (clinic_id,online_booking_enabled,allow_new_booking,allow_reschedule,allow_cancellation,
         slot_mode,booking_windows_json,
         booking_horizon_days,min_advance_hours,cancel_notice_hours,reschedule_notice_hours,
         max_cancellations_per_month,show_service_price,auto_confirm,confirmation_message,
         allowed_branch_ids,allowed_service_ids,notify_on_confirm,notify_on_decline)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        clinicId,
        boolCol(p.onlineBookingEnabled, 0),
        boolCol(p.allowNewBooking), boolCol(p.allowReschedule), boolCol(p.allowCancellation),
        slotMode, JSON.stringify(windows),
        horizon, minAdv, cancelN, rescN, maxCan,
        boolCol(p.showServicePrice, 0), boolCol(p.autoConfirm, 0),
        String(p.confirmationMessage || "").slice(0, 500),
        jsonOrNull(p.allowedBranchIds), jsonOrNull(p.allowedServiceIds),
        boolCol(p.notifyOnConfirm), boolCol(p.notifyOnDecline),
      ],
    );
  }
  return getBookingSettings(db, clinicId);
}

// ─── Публичные данные для портала ─────────────────────────────────────────────

export async function getPublicBookingInfo(db, clinicId) {
  const settings = await getBookingSettings(db, clinicId);
  if (!settings.onlineBookingEnabled) {
    // Отдаём только флаг и контактный телефон клиники
    const clinic = await db.get(
      "SELECT ps.phone FROM clinic_print_settings ps WHERE ps.clinic_id=?",
      [clinicId],
    );
    return { enabled: false, phone: clinic?.phone || "" };
  }

  // Доступные филиалы
  let branchQuery = "SELECT id, name, address, phone FROM clinic_branches WHERE subdomain=(SELECT subdomain FROM clinics WHERE id=?) AND status='active'";
  const branchArgs = [clinicId];
  const branches = await db.all(branchQuery, branchArgs);
  const filteredBranches = settings.allowedBranchIds
    ? branches.filter((b) => settings.allowedBranchIds.includes(b.id))
    : branches;

  // Доступные услуги
  let services = await db.all(
    "SELECT id, name, service_group serviceGroup, base_price basePrice, duration_minutes durationMinutes FROM clinic_services WHERE clinic_id=? AND status='active' ORDER BY service_group, name",
    [clinicId],
  );
  if (settings.allowedServiceIds) {
    services = services.filter((s) => settings.allowedServiceIds.includes(s.id));
  }

  return {
    enabled: true,
    allowNewBooking: settings.allowNewBooking,
    allowReschedule: settings.allowReschedule,
    allowCancellation: settings.allowCancellation,
    slotMode: settings.slotMode,
    bookingWindows: settings.bookingWindows,
    bookingHorizonDays: settings.bookingHorizonDays,
    minAdvanceHours: settings.minAdvanceHours,
    cancelNoticeHours: settings.cancelNoticeHours,
    rescheduleNoticeHours: settings.rescheduleNoticeHours,
    autoConfirm: settings.autoConfirm,
    confirmationMessage: settings.confirmationMessage,
    showServicePrice: settings.showServicePrice,
    branches: filteredBranches,
    services: settings.showServicePrice
      ? services
      : services.map((s) => ({ ...s, basePrice: null })),
  };
}

// ─── Расчёт слотов ────────────────────────────────────────────────────────────

export async function getAvailableSlots(db, clinicId, { date, branchId, serviceId }) {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw problem(400, "invalid_date", "Укажите дату в формате YYYY-MM-DD");
  }

  const settings = await getBookingSettings(db, clinicId);
  if (!settings.onlineBookingEnabled) {
    throw problem(403, "booking_disabled", "Онлайн-запись отключена клиникой");
  }

  const nowMs = Date.now();
  const dateMs = new Date(date + "T00:00:00").getTime();
  const horizonMs = nowMs + settings.bookingHorizonDays * 86400_000;
  const minMs = nowMs + settings.minAdvanceHours * 3600_000;

  if (dateMs > horizonMs) {
    return { date, slots: [] };
  }

  // Получаем продолжительность услуги (для размера слота)
  let slotMinutes = 30;
  if (serviceId) {
    const svc = await db.get(
      "SELECT duration_minutes FROM clinic_services WHERE id=? AND clinic_id=?",
      [serviceId, clinicId],
    );
    if (svc) slotMinutes = svc.duration_minutes || 30;
  }

  let windowStart = "09:00";
  let windowEnd   = "18:00";

  if (settings.slotMode === "windows") {
    const dayOfWeek = new Date(date + "T12:00:00").getDay(); // 0=Вс
    const win = settings.bookingWindows.find((w) => w.day === dayOfWeek);
    if (!win) return { date, slots: [] };
    windowStart = win.from;
    windowEnd   = win.to;
  } else {
    // Из сетки смен: ищем врача/ресурс у которого есть смена на этот день
    // Упрощённый вариант: берём рабочее время первого активного врача с графиком
    const shift = await db.get(
      `SELECT shift_start shiftStart, shift_end shiftEnd
         FROM doctor_schedule_slots
        WHERE clinic_id=? AND date(slot_date)=date(?)
          AND (? IS NULL OR branch_id=?)
          AND is_working=1
        LIMIT 1`,
      [clinicId, date, branchId || null, branchId || null],
    ).catch(() => null);

    if (!shift) return { date, slots: [] };
    windowStart = (shift.shiftStart || "09:00").slice(0, 5);
    windowEnd   = (shift.shiftEnd   || "18:00").slice(0, 5);
  }

  // Занятые слоты (существующие подтверждённые приёмы)
  const bookedRows = await db.all(
    `SELECT appointment_at appointmentAt, duration_minutes durationMinutes
       FROM clinic_appointments
      WHERE subdomain=(SELECT subdomain FROM clinics WHERE id=?)
        AND date(appointment_at)=date(?)
        AND status NOT IN ('cancelled','no_show')
        AND (? IS NULL OR branch_id=?)`,
    [clinicId, date, branchId || null, branchId || null],
  ).catch(() => []);

  const bookedIntervals = bookedRows.map((r) => {
    const start = new Date(r.appointmentAt).getTime();
    return { start, end: start + (r.durationMinutes || 30) * 60_000 };
  });

  // Генерация сетки слотов
  const slots = [];
  const [startH, startM] = windowStart.split(":").map(Number);
  const [endH, endM]     = windowEnd.split(":").map(Number);
  let curMinutes = startH * 60 + startM;
  const endMinutes = endH * 60 + endM;

  while (curMinutes + slotMinutes <= endMinutes) {
    const hh = String(Math.floor(curMinutes / 60)).padStart(2, "0");
    const mm = String(curMinutes % 60).padStart(2, "0");
    const slotTime = `${date}T${hh}:${mm}:00`;
    const slotMs   = new Date(slotTime).getTime();

    const isBooked = bookedIntervals.some(
      (b) => slotMs < b.end && slotMs + slotMinutes * 60_000 > b.start,
    );
    const tooSoon = slotMs < minMs;

    if (!isBooked && !tooSoon) {
      slots.push({ time: `${hh}:${mm}`, datetime: slotTime, available: true });
    }

    curMinutes += slotMinutes;
  }

  return { date, slotMinutes, slots };
}

// ─── Создание заявки (портал) ─────────────────────────────────────────────────

export async function createBookingRequest(db, { clinicId, clientId, petId, bindingId, _user, body }) {
  const settings = await getBookingSettings(db, clinicId);
  if (!settings.onlineBookingEnabled) {
    throw problem(403, "booking_disabled", "Онлайн-запись отключена клиникой");
  }

  const { requestType, requestedAt, branchId, serviceId, clientComment, targetAppointmentId } = body || {};

  // Валидация типа
  if (!["new", "reschedule", "cancel"].includes(requestType)) {
    throw problem(400, "invalid_request_type", "Недопустимый тип заявки");
  }
  if (requestType === "new" && !settings.allowNewBooking) {
    throw problem(403, "not_allowed", "Клиника не принимает онлайн-заявки на запись");
  }
  if (requestType === "reschedule" && !settings.allowReschedule) {
    throw problem(403, "not_allowed", "Клиника не принимает онлайн-заявки на перенос");
  }
  if (requestType === "cancel" && !settings.allowCancellation) {
    throw problem(403, "not_allowed", "Клиника не принимает онлайн-заявки на отмену");
  }

  // Для reschedule и cancel нужен целевой приём
  if (requestType !== "new") {
    if (!targetAppointmentId) {
      throw problem(400, "target_required", "Укажите идентификатор приёма");
    }
    const appt = await db.get(
      "SELECT id, appointment_at appointmentAt, status FROM clinic_appointments WHERE id=? AND subdomain=(SELECT subdomain FROM clinics WHERE id=?)",
      [targetAppointmentId, clinicId],
    );
    if (!appt) throw problem(404, "appointment_not_found", "Приём не найден");
    if (!["scheduled", "confirmed"].includes(appt.status)) {
      throw problem(400, "appointment_not_editable", "Этот приём нельзя перенести или отменить в текущем статусе");
    }

    const apptMs   = new Date(appt.appointmentAt).getTime();
    const nowMs    = Date.now();
    const noticeH  = requestType === "cancel" ? settings.cancelNoticeHours : settings.rescheduleNoticeHours;
    if (apptMs - nowMs < noticeH * 3600_000) {
      throw problem(400, "notice_too_short",
        `Изменение возможно не позднее чем за ${noticeH} ч. до приёма`);
    }

    // Лимит отмен
    if (requestType === "cancel" && settings.maxCancellationsPerMonth > 0) {
      const monthStart = new Date();
      monthStart.setDate(1);
      monthStart.setHours(0, 0, 0, 0);
      const { count } = await db.get(
        `SELECT COUNT(*) count FROM portal_appointment_requests
          WHERE clinic_id=? AND client_id=? AND request_type='cancel'
            AND status='confirmed' AND created_at>=?`,
        [clinicId, clientId, monthStart.toISOString()],
      );
      if (count >= settings.maxCancellationsPerMonth) {
        throw problem(429, "cancel_limit_reached",
          `Превышен лимит отмен за текущий месяц (${settings.maxCancellationsPerMonth})`);
      }
    }
  }

  // Для new: проверяем дату
  if (requestType === "new") {
    if (!requestedAt) throw problem(400, "requested_at_required", "Укажите желаемую дату и время");
    const reqMs  = new Date(requestedAt).getTime();
    const nowMs  = Date.now();
    const minMs  = nowMs + settings.minAdvanceHours * 3600_000;
    const maxMs  = nowMs + settings.bookingHorizonDays * 86400_000;
    if (reqMs < minMs) {
      throw problem(400, "too_soon",
        `Минимальное время записи — через ${settings.minAdvanceHours} ч.`);
    }
    if (reqMs > maxMs) {
      throw problem(400, "too_far", `Максимальный горизонт записи — ${settings.bookingHorizonDays} дней`);
    }
  }

  const { lastID: requestId } = await db.run(
    `INSERT INTO portal_appointment_requests
       (clinic_id,client_id,pet_id,binding_id,request_type,requested_at,
        branch_id,service_id,client_comment,target_appointment_id,status)
     VALUES (?,?,?,?,?,?,?,?,?,?,'pending')`,
    [
      clinicId, clientId, petId, bindingId,
      requestType, requestedAt || null,
      branchId || null, serviceId || null,
      String(clientComment || "").slice(0, 500),
      targetAppointmentId || null,
    ],
  );

  let resultingAppointmentId = null;

  // Автоподтверждение
  if (settings.autoConfirm && requestType === "new") {
    const subdomain = await db.get("SELECT subdomain FROM clinics WHERE id=?", [clinicId]);
    const pet = await db.get("SELECT alias, type FROM pets WHERE id=?", [petId]);
    const client = await db.get("SELECT full_name FROM clients WHERE id=?", [clientId]);

    const { lastID: apptId } = await db.run(
      `INSERT INTO clinic_appointments
         (subdomain, clinic_id, canonical_client_id, pet_id, appointment_at,
          duration_minutes, status, confirmation_status, channel, reason, branch_id,
          pet_name, client_name, doctor_name)
       VALUES (?,?,?,?,?,?,  'scheduled','confirmed','portal',?,?,  ?,?,?)`,
      [
        subdomain?.subdomain || "", clinicId, clientId, petId, requestedAt,
        30, // дефолт; сервис услуги уточняет
        String(clientComment || "").slice(0, 200),
        branchId || null,
        pet?.alias || "",
        client?.full_name || "",
        "",
      ],
    ).catch(async () => {
      // clinic_appointments legacy: попробуем без новых колонок
      return db.run(
        `INSERT INTO clinic_appointments
           (subdomain, clinic_id, appointment_at, status, pet_name, client_name, doctor_name)
         VALUES (?,?,?,'scheduled',?,?,'')`,
        [subdomain?.subdomain || "", clinicId, requestedAt, pet?.alias || "", client?.full_name || ""],
      );
    });

    resultingAppointmentId = apptId;
    await db.run(
      `UPDATE portal_appointment_requests
          SET status='confirmed', resulting_appointment_id=?, updated_at=CURRENT_TIMESTAMP
        WHERE id=?`,
      [apptId, requestId],
    );

    await sendBookingNotification(db, clinicId, requestId, "confirmed", settings);
  }

  const req = await db.get("SELECT * FROM portal_appointment_requests WHERE id=?", [requestId]);
  return serializeRequest(req, resultingAppointmentId);
}

// ─── Мои заявки (портал) ─────────────────────────────────────────────────────

export async function getClientRequests(db, clinicId, clientId) {
  const rows = await db.all(
    `SELECT r.*, b.name branchName, s.name serviceName,
            p.alias petAlias,
            a.appointment_at targetAt
       FROM portal_appointment_requests r
       LEFT JOIN clinic_branches b ON b.id=r.branch_id
       LEFT JOIN clinic_services s ON s.id=r.service_id
       LEFT JOIN pets p ON p.id=r.pet_id
       LEFT JOIN clinic_appointments a ON a.id=r.target_appointment_id
      WHERE r.clinic_id=? AND r.client_id=?
      ORDER BY r.created_at DESC LIMIT 50`,
    [clinicId, clientId],
  );
  return rows.map(serializeRequest);
}

// ─── Отзыв заявки клиентом ────────────────────────────────────────────────────

export async function cancelClientRequest(db, clinicId, clientId, requestId) {
  const req = await db.get(
    "SELECT id, status FROM portal_appointment_requests WHERE id=? AND clinic_id=? AND client_id=?",
    [requestId, clinicId, clientId],
  );
  if (!req) throw problem(404, "not_found", "Заявка не найдена");
  if (req.status !== "pending") {
    throw problem(400, "not_pending", "Отозвать можно только заявку в статусе ожидания");
  }
  await db.run(
    "UPDATE portal_appointment_requests SET status='cancelled_by_client',updated_at=CURRENT_TIMESTAMP WHERE id=?",
    [requestId],
  );
  return { ok: true };
}

// ─── Очередь заявок для CRM ───────────────────────────────────────────────────

export async function getCrmRequestQueue(db, clinicId, { status, branchId, page, limit } = {}) {
  const pageNum = Math.max(1, Number(page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(limit) || 30));
  const offset = (pageNum - 1) * pageSize;

  const conditions = ["r.clinic_id=?"];
  const args = [clinicId];

  if (status) { conditions.push("r.status=?"); args.push(status); }
  if (branchId) { conditions.push("r.branch_id=?"); args.push(branchId); }

  const where = conditions.join(" AND ");

  const [rows, { total }] = await Promise.all([
    db.all(
      `SELECT r.*, p.alias petAlias, p.type petType,
              c.full_name clientName, c.phone clientPhone,
              b.name branchName, s.name serviceName,
              ta.appointment_at targetAt,
              m.username processedByUsername
         FROM portal_appointment_requests r
         LEFT JOIN pets p ON p.id=r.pet_id
         LEFT JOIN clients c ON c.id=r.client_id
         LEFT JOIN clinic_branches b ON b.id=r.branch_id
         LEFT JOIN clinic_services s ON s.id=r.service_id
         LEFT JOIN clinic_appointments ta ON ta.id=r.target_appointment_id
         LEFT JOIN memberships m ON m.id=r.processed_by_membership_id
        WHERE ${where}
        ORDER BY r.created_at DESC
        LIMIT ? OFFSET ?`,
      [...args, pageSize, offset],
    ),
    db.get(`SELECT COUNT(*) total FROM portal_appointment_requests r WHERE ${where}`, args),
  ]);

  return {
    requests: rows.map(serializeRequest),
    total: total || 0,
    page: pageNum,
    limit: pageSize,
  };
}

// ─── Обработка заявки регистратурой ──────────────────────────────────────────

export async function processRequest(db, clinicId, requestId, membershipId, { action, declineReason, appointmentData }) {
  if (!["confirm", "decline"].includes(action)) {
    throw problem(400, "invalid_action", "Действие должно быть confirm или decline");
  }

  const req = await db.get(
    "SELECT * FROM portal_appointment_requests WHERE id=? AND clinic_id=?",
    [requestId, clinicId],
  );
  if (!req) throw problem(404, "not_found", "Заявка не найдена");
  if (req.status !== "pending") {
    throw problem(409, "already_processed", "Заявка уже обработана");
  }

  const settings = await getBookingSettings(db, clinicId);
  let resultingAppointmentId = null;

  if (action === "confirm") {
    // Для новой записи создаём приём
    if (req.request_type === "new") {
      const subdomain = await db.get("SELECT subdomain FROM clinics WHERE id=?", [clinicId]);
      const pet = await db.get("SELECT alias FROM pets WHERE id=?", [req.pet_id]);
      const client = await db.get("SELECT full_name FROM clients WHERE id=?", [req.client_id]);

      const { lastID: apptId } = await db.run(
        `INSERT INTO clinic_appointments
           (subdomain, clinic_id, canonical_client_id, pet_id, appointment_at,
            duration_minutes, status, confirmation_status, channel, reason,
            branch_id, pet_name, client_name, doctor_name,
            doctor_membership_id)
         VALUES (?,?,?,?,?,?,  'scheduled','confirmed','portal',?,
                 ?,?,?,?,  ?)`,
        [
          subdomain?.subdomain || "", clinicId, req.client_id, req.pet_id, req.requested_at,
          Number(appointmentData?.durationMinutes) || 30,
          String(req.client_comment || "").slice(0, 200),
          req.branch_id || null,
          pet?.alias || "", client?.full_name || "", "",
          appointmentData?.doctorMembershipId || null,
        ],
      ).catch(() =>
        db.run(
          "INSERT INTO clinic_appointments (subdomain,clinic_id,appointment_at,status,pet_name,client_name,doctor_name) VALUES (?,?,?,'scheduled',?,?,'')",
          [subdomain?.subdomain || "", clinicId, req.requested_at, pet?.alias || "", client?.full_name || ""],
        ),
      );

      resultingAppointmentId = apptId;
    }

    // Для cancel — отменяем целевой приём
    if (req.request_type === "cancel" && req.target_appointment_id) {
      await db.run(
        "UPDATE clinic_appointments SET status='cancelled',cancellation_note=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",
        ["Отменён по заявке из Heew Care", req.target_appointment_id],
      );
    }

    await db.run(
      `UPDATE portal_appointment_requests SET
         status='confirmed', processed_by_membership_id=?,
         resulting_appointment_id=?, updated_at=CURRENT_TIMESTAMP
       WHERE id=?`,
      [membershipId, resultingAppointmentId, requestId],
    );

    await sendBookingNotification(db, clinicId, requestId, "confirmed", settings);
  } else {
    await db.run(
      `UPDATE portal_appointment_requests SET
         status='declined', processed_by_membership_id=?,
         decline_reason=?, updated_at=CURRENT_TIMESTAMP
       WHERE id=?`,
      [membershipId, String(declineReason || "").slice(0, 300), requestId],
    );

    await sendBookingNotification(db, clinicId, requestId, "declined", settings, declineReason);
  }

  const updated = await db.get("SELECT * FROM portal_appointment_requests WHERE id=?", [requestId]);
  return serializeRequest(updated, resultingAppointmentId);
}

// ─── Уведомление клиенту ──────────────────────────────────────────────────────

async function sendBookingNotification(db, clinicId, requestId, eventType, settings, declineReason = "") {
  try {
    const shouldNotify = eventType === "confirmed" ? settings.notifyOnConfirm : settings.notifyOnDecline;
    if (!shouldNotify) return;

    const req = await db.get(
      `SELECT r.*, p.alias petAlias, c.full_name clientName, s.name serviceName
         FROM portal_appointment_requests r
         LEFT JOIN pets p ON p.id=r.pet_id
         LEFT JOIN clients c ON c.id=r.client_id
         LEFT JOIN clinic_services s ON s.id=r.service_id
        WHERE r.id=?`,
      [requestId],
    );
    if (!req) return;

    const account = await db.get(
      `SELECT a.email FROM accounts a
         JOIN memberships m ON m.account_id=a.id
         JOIN client_portal_bindings b ON b.membership_id=m.id
        WHERE b.id=? LIMIT 1`,
      [req.binding_id],
    );
    if (!account?.email) return;

    const clinic = await db.get("SELECT name FROM clinics WHERE id=?", [clinicId]);
    const clinicName = clinic?.name || "Клиника";
    const petAlias = req.petAlias || "Питомец";

    const typeLabels = { new: "записи на приём", reschedule: "переноса приёма", cancel: "отмены приёма" };
    const typeLabel = typeLabels[req.request_type] || "заявки";

    let subject, html;
    if (eventType === "confirmed") {
      subject = `Heew Care — заявка подтверждена (${petAlias})`;
      const dtStr = req.requested_at
        ? new Date(req.requested_at).toLocaleString("ru", { timeZone: "Europe/Moscow", dateStyle: "long", timeStyle: "short" })
        : "";
      const extra = settings.confirmationMessage ? `<p>${settings.confirmationMessage}</p>` : "";
      html = `
        <p>Здравствуйте, ${req.clientName}!</p>
        <p>Ваша заявка на <strong>${typeLabel}</strong> для питомца <strong>${petAlias}</strong> подтверждена клиникой <strong>${clinicName}</strong>.</p>
        ${dtStr ? `<p>Дата и время: <strong>${dtStr}</strong></p>` : ""}
        ${req.serviceName ? `<p>Услуга: ${req.serviceName}</p>` : ""}
        ${extra}
        <p>Вы можете просмотреть статус в личном кабинете Heew Care.</p>
      `;
    } else {
      subject = `Heew Care — заявка отклонена (${petAlias})`;
      html = `
        <p>Здравствуйте, ${req.clientName}!</p>
        <p>К сожалению, ваша заявка на <strong>${typeLabel}</strong> для питомца <strong>${petAlias}</strong> отклонена клиникой <strong>${clinicName}</strong>.</p>
        ${declineReason ? `<p>Причина: ${declineReason}</p>` : ""}
        <p>Пожалуйста, свяжитесь с клиникой для записи по телефону.</p>
      `;
    }

    await sendEmail({ db, clinicId, to: account.email, subject, html, text: html.replace(/<[^>]+>/g, "") });
  } catch {
    // Уведомление — некритичная операция, не роняем запрос
  }
}

// ─── Сериализатор ─────────────────────────────────────────────────────────────

function serializeRequest(row, resultingAppointmentId = null) {
  if (!row) return null;
  return {
    id: row.id,
    requestType: row.request_type,
    status: row.status,
    requestedAt: row.requested_at || null,
    branchId: row.branch_id || null,
    branchName: row.branchName || null,
    serviceId: row.service_id || null,
    serviceName: row.serviceName || null,
    petId: row.pet_id,
    petAlias: row.petAlias || null,
    clientName: row.clientName || null,
    clientPhone: row.clientPhone || null,
    clientComment: row.client_comment || "",
    targetAppointmentId: row.target_appointment_id || null,
    targetAt: row.targetAt || null,
    declineReason: row.decline_reason || "",
    resultingAppointmentId: row.resulting_appointment_id || resultingAppointmentId || null,
    processedByUsername: row.processedByUsername || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// ─── Регистрация роутов ───────────────────────────────────────────────────────

export function registerBookingRoutes({ app, db, requireSession, requireClinicUser }) {

  // ── Портальные роуты (клиент) ────────────────────────────────────────────

  // Публичные настройки + списки филиалов/услуг
  app.get("/api/portal/booking/info", requireSession, async (req, res, next) => {
    try {
      const user = req.currentUser;
      if (!user?.clinic_id) return res.status(403).json({ error: "portal_access_denied" });
      const info = await getPublicBookingInfo(db, user.clinic_id);
      res.json(info);
    } catch (e) { next(e); }
  });

  // Слоты на дату
  app.get("/api/portal/booking/slots", requireSession, async (req, res, next) => {
    try {
      const user = req.currentUser;
      if (!user?.clinic_id) return res.status(403).json({ error: "portal_access_denied" });
      const { date, branchId, serviceId } = req.query;
      const result = await getAvailableSlots(db, user.clinic_id, {
        date,
        branchId: branchId ? Number(branchId) : null,
        serviceId: serviceId ? Number(serviceId) : null,
      });
      res.json(result);
    } catch (e) { next(e); }
  });

  // Создать заявку
  app.post("/api/portal/booking/requests", requireSession, async (req, res, next) => {
    try {
      const user = req.currentUser;
      if (!user?.clinic_id || user.role !== "client") {
        return res.status(403).json({ error: "portal_access_denied" });
      }

      // Получаем binding и client_id
      const binding = await db.get(
        "SELECT id, client_id clientId FROM client_portal_bindings WHERE clinic_id=? AND membership_id=? AND status='active' LIMIT 1",
        [user.clinic_id, user.id],
      );
      if (!binding) return res.status(403).json({ error: "no_binding", message: "Не найдена привязка к клинике" });

      // Pet должен принадлежать клиенту
      const petId = Number(req.body?.petId);
      if (!petId) return res.status(400).json({ error: "pet_required", message: "Укажите питомца" });
      const pet = await db.get(
        "SELECT id FROM pets WHERE id=? AND clinic_id=? AND client_id=?",
        [petId, user.clinic_id, binding.clientId],
      );
      if (!pet) return res.status(403).json({ error: "pet_not_found", message: "Питомец не найден или недоступен" });

      const result = await createBookingRequest(db, {
        clinicId: user.clinic_id,
        clientId: binding.clientId,
        petId,
        bindingId: binding.id,
        user,
        body: req.body,
      });
      res.status(201).json({ request: result });
    } catch (e) { next(e); }
  });

  // Мои заявки
  app.get("/api/portal/booking/requests", requireSession, async (req, res, next) => {
    try {
      const user = req.currentUser;
      if (!user?.clinic_id || user.role !== "client") {
        return res.status(403).json({ error: "portal_access_denied" });
      }
      const binding = await db.get(
        "SELECT client_id clientId FROM client_portal_bindings WHERE clinic_id=? AND membership_id=? AND status='active' LIMIT 1",
        [user.clinic_id, user.id],
      );
      if (!binding) return res.json({ requests: [] });
      const requests = await getClientRequests(db, user.clinic_id, binding.clientId);
      res.json({ requests });
    } catch (e) { next(e); }
  });

  // Отозвать заявку
  app.delete("/api/portal/booking/requests/:id", requireSession, async (req, res, next) => {
    try {
      const user = req.currentUser;
      if (!user?.clinic_id || user.role !== "client") {
        return res.status(403).json({ error: "portal_access_denied" });
      }
      const binding = await db.get(
        "SELECT client_id clientId FROM client_portal_bindings WHERE clinic_id=? AND membership_id=? AND status='active' LIMIT 1",
        [user.clinic_id, user.id],
      );
      if (!binding) return res.status(403).json({ error: "no_binding" });
      const result = await cancelClientRequest(db, user.clinic_id, binding.clientId, Number(req.params.id));
      res.json(result);
    } catch (e) { next(e); }
  });

  // ── CRM-роуты (сотрудник клиники) ─────────────────────────────────────────

  // Получить настройки
  app.get("/api/clinic/booking-settings", requireClinicUser, async (req, res, next) => {
    try {
      const settings = await getBookingSettings(db, req.currentUser.clinic_id);
      res.json({ settings });
    } catch (e) { next(e); }
  });

  // Сохранить настройки
  app.put("/api/clinic/booking-settings", requireClinicUser, async (req, res, next) => {
    try {
      const user = req.currentUser;
      // Только владелец клиники или менеджер
      if (!["clinic_owner", "clinic_manager"].includes(user.role)) {
        return res.status(403).json({ error: "forbidden", message: "Недостаточно прав для изменения настроек онлайн-записи" });
      }
      const settings = await saveBookingSettings(db, user.clinic_id, req.body);
      res.json({ settings });
    } catch (e) { next(e); }
  });

  // Очередь заявок для CRM
  app.get("/api/clinic/booking-settings/requests", requireClinicUser, async (req, res, next) => {
    try {
      const { status, branchId, page, limit } = req.query;
      const result = await getCrmRequestQueue(db, req.currentUser.clinic_id, {
        status, branchId: branchId ? Number(branchId) : null,
        page, limit,
      });
      res.json(result);
    } catch (e) { next(e); }
  });

  // Обработать заявку (confirm / decline)
  app.put("/api/clinic/booking-settings/requests/:id", requireClinicUser, async (req, res, next) => {
    try {
      const result = await processRequest(
        db,
        req.currentUser.clinic_id,
        Number(req.params.id),
        req.currentUser.id,
        req.body,
      );
      res.json({ request: result });
    } catch (e) { next(e); }
  });
}
