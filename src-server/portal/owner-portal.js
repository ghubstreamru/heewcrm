import { renderPrintDocument, escapeHtml } from "../documents/print-brand.js";

function problem(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

function route(handler) {
  return async (req, res, next) => {
    try {
      await handler(req, res);
    } catch (error) {
      next(error);
    }
  };
}

function portalUser(req) {
  const user = req.currentUser;
  if (!user || user.role !== "client" || !user.clinic_id) {
    throw problem(403, "portal_access_denied", "Кабинет владельца доступен только владельцам питомцев");
  }
  return user;
}

async function bindingFor(db, user) {
  const anyBinding = await db.get(
    `SELECT b.id, b.status, b.suspended_at AS suspendedAt, b.suspension_reason AS suspensionReason
       FROM client_portal_bindings b
      WHERE b.clinic_id=? AND b.membership_id=?
      ORDER BY b.id DESC LIMIT 1`,
    [user.clinic_id, user.id],
  );
  if (anyBinding && (anyBinding.status === "revoked" || anyBinding.suspendedAt)) {
    throw problem(403, "portal_access_suspended", anyBinding.suspensionReason || "Доступ к личному кабинету приостановлен клиникой. Пожалуйста, обратитесь к администратору.");
  }

  let binding = await db.get(
    `SELECT b.id,b.client_id clientId,b.role_in_family roleInFamily,b.status,
            c.full_name clientName
       FROM client_portal_bindings b
       JOIN clients c ON c.id=b.client_id AND c.clinic_id=b.clinic_id
      WHERE b.clinic_id=? AND b.membership_id=? AND b.status='active'
      ORDER BY CASE b.role_in_family WHEN 'primary' THEN 0 WHEN 'family' THEN 1 ELSE 2 END,b.id
      LIMIT 1`,
    [user.clinic_id, user.id],
  );

  if (!binding) {
    const account = await db.get("SELECT email, phone FROM accounts WHERE id=?", [user.account_id]);
    let matches = account?.email
      ? await db.all(
        "SELECT id FROM clients WHERE clinic_id=? AND status='active' AND trim(email)<>'' AND lower(trim(email))=lower(trim(?))",
        [user.clinic_id, account.email],
      )
      : [];

    if (matches.length === 0 && account?.phone) {
      const cleanPhone = account.phone.replace(/\D/g, "");
      if (cleanPhone.length >= 7) {
        const last7 = cleanPhone.slice(-7);
        matches = await db.all(
          "SELECT id FROM clients WHERE clinic_id=? AND status='active' AND replace(replace(replace(replace(replace(phone, ' ', ''), '-', ''), '(', ''), ')', ''), '+', '') LIKE ?",
          [user.clinic_id, `%${last7}`],
        );
      }
    }
    if (matches.length === 1) {
      const existing = await db.get(
        "SELECT id FROM client_portal_bindings WHERE clinic_id=? AND membership_id=? AND client_id=?",
        [user.clinic_id, user.id, matches[0].id],
      );
      if (existing) {
        await db.run("UPDATE client_portal_bindings SET status='active',updated_at=CURRENT_TIMESTAMP WHERE id=?", [existing.id]);
      } else {
        await db.run(
          `INSERT INTO client_portal_bindings
             (clinic_id,membership_id,client_id,role_in_family,status,accepted_at)
           VALUES (?,?,?,'primary','active',CURRENT_TIMESTAMP)`,
          [user.clinic_id, user.id, matches[0].id],
        );
      }
      binding = await db.get(
        `SELECT b.id,b.client_id clientId,b.role_in_family roleInFamily,b.status,
                c.full_name clientName
           FROM client_portal_bindings b
           JOIN clients c ON c.id=b.client_id AND c.clinic_id=b.clinic_id
          WHERE b.clinic_id=? AND b.membership_id=? AND b.status='active'
          ORDER BY b.id DESC LIMIT 1`,
        [user.clinic_id, user.id],
      );
    }
  }
  return binding;
}

async function visiblePets(db, user, binding) {
  if (!binding) return [];
  let access = [];
  try {
    access = await db.all(
      `SELECT pet_id petId,view_medical viewMedical,book,manage_documents manageDocuments,finance,
              preferences_json preferencesJson
         FROM pet_access
        WHERE clinic_id=? AND membership_id=? AND status='active'`,
      [user.clinic_id, user.id],
    );
  } catch {
    access = await db.all(
      `SELECT pet_id petId,view_medical viewMedical,book,manage_documents manageDocuments,finance
         FROM pet_access
        WHERE clinic_id=? AND membership_id=? AND status='active'`,
      [user.clinic_id, user.id],
    );
  }
  const accessByPet = new Map(access.map((item) => [item.petId, item]));
  const rows = await db.all(
    `SELECT id,alias,type,breed,sex,birthday,weight,color,chip_number chipNumber,photo_data_url photoDataUrl,status,updated_at updatedAt
       FROM pets
      WHERE clinic_id=? AND status IN ('active','deceased','archived')
        AND (client_id=? OR id IN (SELECT pet_id FROM pet_access WHERE clinic_id=? AND membership_id=? AND status='active'))
      ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'deceased' THEN 1 ELSE 2 END,alias,id`,
    [user.clinic_id, binding.clientId, user.clinic_id, user.id],
  );
  const result = [];
  for (const pet of rows) {
    const petAcc = accessByPet.get(pet.id);
    let preferences = { accent: "auto", primaryFocus: "balanced", showWeight: true, customPhotoUrl: "" };
    if (petAcc?.preferencesJson) {
      try {
        preferences = { ...preferences, ...JSON.parse(petAcc.preferencesJson) };
      } catch {
        /* default preferences */
      }
    }

    const [appointment, vaccine, invoice, visits] = await Promise.all([
      db.get(
        `SELECT appointment_at appointmentAt,reason,doctor_name doctorName,status,confirmation_status confirmationStatus
           FROM clinic_appointments
          WHERE subdomain=? AND pet_id=? AND (canonical_client_id=? OR client_id=?)
            AND status NOT IN ('completed','cancelled','no_show')
          ORDER BY datetime(appointment_at),id LIMIT 1`,
        [user.subdomain, pet.id, binding.clientId, binding.clientId],
      ),
      db.get(
        `SELECT v.next_due_at nextDueAt,vc.name vaccineName
           FROM vaccination_records v
           LEFT JOIN vaccine_catalog vc ON vc.id=v.vaccine_id AND vc.clinic_id=v.clinic_id
          WHERE v.clinic_id=? AND v.pet_id=? AND v.status='active' AND v.next_due_at IS NOT NULL
            AND date(v.next_due_at)>=date('now')
          ORDER BY date(v.next_due_at),v.id LIMIT 1`,
        [user.clinic_id, pet.id],
      ),
      db.get(
        `SELECT COALESCE(SUM(amount-COALESCE(paid_amount,0)),0) outstanding
           FROM clinic_invoices
          WHERE subdomain=? AND pet_id=? AND (canonical_client_id=? OR client_id=?)
            AND status NOT IN ('cancelled','canceled') AND amount>COALESCE(paid_amount,0)`,
        [user.subdomain, pet.id, binding.clientId, binding.clientId],
      ),
      db.get(
        `SELECT COUNT(*) count FROM medical_records
          WHERE clinic_id=? AND pet_id=? AND status='completed'`,
        [user.clinic_id, pet.id],
      ),
    ]);

    // Аватарка владельца изолирована в кабинете и не перезаписывает врачебную фотокарточку клиники
    const displayPhoto = preferences.customPhotoUrl || pet.photoDataUrl || "";

    result.push({
      id: pet.id,
      alias: pet.alias,
      type: pet.type || "other",
      breed: pet.breed || "",
      sex: pet.sex || "unknown",
      birthday: pet.birthday || null,
      weight: pet.weight == null ? null : Number(pet.weight),
      color: pet.color || "",
      chipNumber: pet.chipNumber || "",
      photoDataUrl: displayPhoto,
      status: pet.status,
      updatedAt: pet.updatedAt,
      preferences,
      summary: {
        nextAppointment: appointment || null,
        nextVaccine: vaccine || null,
        outstandingAmount: Number(invoice?.outstanding || 0),
        completedVisits: Number(visits?.count || 0),
      },
      access: {
        viewMedical: petAcc ? Boolean(petAcc.viewMedical) : binding.roleInFamily === "primary",
        book: petAcc ? Boolean(petAcc.book) : binding.roleInFamily === "primary",
        manageDocuments: petAcc ? Boolean(petAcc.manageDocuments) : binding.roleInFamily === "primary",
        finance: petAcc ? Boolean(petAcc.finance) : binding.roleInFamily === "primary",
      },
    });
  }
  return result;
}

export async function initializeOwnerPortal(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS client_portal_bindings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
      client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
      role_in_family TEXT NOT NULL CHECK(role_in_family IN ('primary','family','sitter')),
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','revoked')),
      invited_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      accepted_at DATETIME,
      revoked_at DATETIME,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id,membership_id,client_id)
    );
    CREATE TABLE IF NOT EXISTS pet_access (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      pet_id INTEGER NOT NULL REFERENCES pets(id) ON DELETE RESTRICT,
      membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
      view_medical INTEGER NOT NULL DEFAULT 0 CHECK(view_medical IN (0,1)),
      book INTEGER NOT NULL DEFAULT 0 CHECK(book IN (0,1)),
      manage_documents INTEGER NOT NULL DEFAULT 0 CHECK(manage_documents IN (0,1)),
      finance INTEGER NOT NULL DEFAULT 0 CHECK(finance IN (0,1)),
      preferences_json TEXT DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','revoked')),
      granted_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      revoked_at DATETIME,
      UNIQUE(clinic_id,pet_id,membership_id)
    );
    CREATE INDEX IF NOT EXISTS idx_client_portal_binding_member
      ON client_portal_bindings(clinic_id,membership_id,status);
    CREATE INDEX IF NOT EXISTS idx_client_portal_binding_client
      ON client_portal_bindings(clinic_id,client_id,status);
    CREATE INDEX IF NOT EXISTS idx_pet_access_member
      ON pet_access(clinic_id,membership_id,status,pet_id);
  `);

  try {
    await db.exec("ALTER TABLE pet_access ADD COLUMN preferences_json TEXT DEFAULT '{}'");
  } catch {
    /* column already exists */
  }
}

export function registerOwnerPortalRoutes({ app, db, requireSession }) {
  app.get("/api/portal/bootstrap", requireSession, route(async (req, res) => {
    const user = portalUser(req);
    const binding = await bindingFor(db, user);
    const clinic = await db.get("SELECT id,name,timezone,subdomain FROM clinics WHERE id=?", [user.clinic_id]);
    const pets = await visiblePets(db, user, binding);
    res.json({
      account: { name: user.name, avatarUrl: user.avatar_url || null },
      clinic: clinic ? { name: clinic.name, timezone: clinic.timezone || "Europe/Moscow", subdomain: clinic.subdomain } : null,
      binding: binding ? { clientId: binding.clientId, clientName: binding.clientName, roleInFamily: binding.roleInFamily } : null,
      pets,
      capabilities: { family: Boolean(binding), booking: Boolean(binding), health: Boolean(binding), finances: Boolean(binding) },
    });
  }));

  app.get("/api/portal/pets/:id", requireSession, route(async (req, res) => {
    const user = portalUser(req);
    const binding = await bindingFor(db, user);
    const pets = await visiblePets(db, user, binding);
    const pet = pets.find((item) => item.id === Number(req.params.id));
    if (!pet) throw problem(404, "pet_not_found", "Питомец не найден или недоступен");
    res.json({ pet });
  }));

  // Загрузка или удаление персональной фотографии питомца владельцем (изолировано в настройках кабинета, не меняет CRM-фото клиники)
  app.put("/api/portal/pets/:id/photo", requireSession, route(async (req, res) => {
    const user = portalUser(req);
    const binding = await bindingFor(db, user);
    const pets = await visiblePets(db, user, binding);
    const pet = pets.find((item) => item.id === Number(req.params.id));
    if (!pet) throw problem(404, "pet_not_found", "Питомец не найден или недоступен");

    const { photoDataUrl } = req.body || {};
    if (photoDataUrl && typeof photoDataUrl === "string" && photoDataUrl.length > 2_500_000) {
      throw problem(400, "photo_too_large", "Размер изображения превышает допустимый предел (2 МБ)");
    }
    const cleanUrl = typeof photoDataUrl === "string" ? photoDataUrl.trim() : "";

    const existing = await db.get(
      "SELECT id, preferences_json preferencesJson FROM pet_access WHERE clinic_id=? AND pet_id=? AND membership_id=?",
      [user.clinic_id, pet.id, user.id],
    );

    let currentPref = {};
    if (existing?.preferencesJson) {
      try {
        currentPref = JSON.parse(existing.preferencesJson);
      } catch {
        /* empty */
      }
    }
    currentPref.customPhotoUrl = cleanUrl;

    if (existing) {
      await db.run(
        "UPDATE pet_access SET preferences_json=?, status='active' WHERE id=?",
        [JSON.stringify(currentPref), existing.id],
      );
    } else {
      await db.run(
        `INSERT INTO pet_access
           (clinic_id, pet_id, membership_id, view_medical, book, manage_documents, finance, status, preferences_json)
         VALUES (?, ?, ?, 1, 1, 1, 1, 'active', ?)`,
        [user.clinic_id, pet.id, user.id, JSON.stringify(currentPref)],
      );
    }

    res.json({ ok: true, photoDataUrl: cleanUrl });
  }));

  // Сохранение персональных настроек отображения карточки питомца (акцент, фокус, показ параметров)
  app.put("/api/portal/pets/:id/preferences", requireSession, route(async (req, res) => {
    const user = portalUser(req);
    const binding = await bindingFor(db, user);
    const pets = await visiblePets(db, user, binding);
    const pet = pets.find((item) => item.id === Number(req.params.id));
    if (!pet) throw problem(404, "pet_not_found", "Питомец не найден или недоступен");

    const raw = req.body?.preferences || req.body || {};
    const allowedAccents = ["auto", "yellow", "lilac", "mint", "peach"];
    const allowedFocus = ["balanced", "health", "appointments", "passport"];

    const existing = await db.get(
      "SELECT id, preferences_json preferencesJson FROM pet_access WHERE clinic_id=? AND pet_id=? AND membership_id=?",
      [user.clinic_id, pet.id, user.id],
    );

    let currentPref = {};
    if (existing?.preferencesJson) {
      try {
        currentPref = JSON.parse(existing.preferencesJson);
      } catch {
        /* empty */
      }
    }

    const nextPref = {
      ...currentPref,
      accent: allowedAccents.includes(raw.accent) ? raw.accent : (currentPref.accent || "auto"),
      primaryFocus: allowedFocus.includes(raw.primaryFocus) ? raw.primaryFocus : (currentPref.primaryFocus || "balanced"),
      showWeight: typeof raw.showWeight === "boolean" ? raw.showWeight : (currentPref.showWeight !== false),
    };

    if (existing) {
      await db.run(
        "UPDATE pet_access SET preferences_json=?, status='active' WHERE id=?",
        [JSON.stringify(nextPref), existing.id],
      );
    } else {
      await db.run(
        `INSERT INTO pet_access
           (clinic_id, pet_id, membership_id, view_medical, book, manage_documents, finance, status, preferences_json)
         VALUES (?, ?, ?, 1, 1, 1, 1, 'active', ?)`,
        [user.clinic_id, pet.id, user.id, JSON.stringify(nextPref)],
      );
    }

    res.json({ ok: true, preferences: nextPref });
  }));

  // D4.5.2: Здоровье и документы — безопасный срез медицинской карты, назначений, вакцинаций и документов
  app.get("/api/portal/pets/:id/health", requireSession, route(async (req, res) => {
    const user = portalUser(req);
    const binding = await bindingFor(db, user);
    const pets = await visiblePets(db, user, binding);
    const pet = pets.find((item) => item.id === Number(req.params.id));
    if (!pet) throw problem(404, "pet_not_found", "Питомец не найден или недоступен");

    if (!pet.access?.viewMedical) {
      throw problem(403, "medical_access_denied", "Доступ к медицинской истории питомца ограничен");
    }

    // 1. Завершённые медицинские карты (черновики draft скрыты от клиента)
    const records = await db.all(
      `SELECT id, doctor_name doctorName, complaint, diagnosis, description, recommendation,
              weight, temperature, status, created_at createdAt, updated_at updatedAt
         FROM medical_records
        WHERE clinic_id=? AND pet_id=? AND status='completed'
        ORDER BY datetime(created_at) DESC, id DESC`,
      [user.clinic_id, pet.id],
    );

    const recordIds = records.map((r) => r.id);
    let items = [];
    if (recordIds.length > 0) {
      const placeholders = recordIds.map(() => "?").join(",");
      items = await db.all(
        `SELECT id, medical_record_id medicalRecordId, item_type itemType, name, details,
                dosage, frequency, duration, status, created_at createdAt
           FROM medical_record_items
          WHERE clinic_id=? AND medical_record_id IN (${placeholders}) AND status='active'
          ORDER BY id ASC`,
        [user.clinic_id, ...recordIds],
      );
    }

    const itemsByRecord = new Map();
    for (const item of items) {
      if (!itemsByRecord.has(item.medicalRecordId)) {
        itemsByRecord.set(item.medicalRecordId, []);
      }
      itemsByRecord.get(item.medicalRecordId).push(item);
    }

    // Активные назначения и лекарства
    const prescriptions = items
      .filter((i) => i.itemType === "prescription" || i.itemType === "medication")
      .map((i) => {
        const parentRecord = records.find((r) => r.id === i.medicalRecordId);
        return {
          id: i.id,
          name: i.name,
          details: i.details,
          dosage: i.dosage,
          frequency: i.frequency,
          duration: i.duration,
          prescribedAt: i.createdAt,
          doctorName: parentRecord?.doctorName || "Лечащий врач",
        };
      });

    // 2. Вакцинации
    const vaccinations = await db.all(
      `SELECT v.id, v.administered_at administeredAt, v.batch_number batchNumber,
              v.expires_at expiresAt, v.dose, v.administration_route administrationRoute,
              v.scheme, v.next_due_at nextDueAt, v.reactions,
              vc.name vaccineName, vc.disease, vc.manufacturer
         FROM vaccination_records v
         LEFT JOIN vaccine_catalog vc ON vc.id=v.vaccine_id AND vc.clinic_id=v.clinic_id
        WHERE v.clinic_id=? AND v.pet_id=? AND COALESCE(v.status,'active')='active'
        ORDER BY datetime(v.administered_at) DESC, v.id DESC`,
      [user.clinic_id, pet.id],
    );

    // 3. Выданные документы (если есть право manageDocuments)
    let documents = [];
    if (pet.access?.manageDocuments !== false) {
      documents = await db.all(
        `SELECT d.id, d.title, d.form_type formType, d.format, d.issued_at issuedAt,
                a.name doctorName
           FROM issued_documents d
           LEFT JOIN accounts a ON a.id = d.issued_by_account_id
          WHERE d.clinic_id=? AND d.pet_id=?
          ORDER BY datetime(d.issued_at) DESC, d.id DESC`,
        [user.clinic_id, pet.id],
      );
    }

    // 4. Запланированные и завершённые приёмы
    const appointments = await db.all(
      `SELECT id, appointment_at appointmentAt, doctor_name doctorName, reason, status,
              confirmation_status confirmationStatus
         FROM clinic_appointments
        WHERE subdomain=? AND pet_id=? AND (canonical_client_id=? OR client_id=?)
        ORDER BY datetime(appointment_at) DESC, id DESC`,
      [user.subdomain, pet.id, binding.clientId, binding.clientId],
    );

    // 5. Единый хронологический таймлайн (timeline)
    const timeline = [];

    for (const r of records) {
      timeline.push({
        id: `med-${r.id}`,
        type: "medical_record",
        date: r.createdAt,
        title: r.diagnosis || "Приём у ветеринарного врача",
        doctorName: r.doctorName,
        details: {
          complaint: r.complaint,
          diagnosis: r.diagnosis,
          recommendation: r.recommendation,
          description: r.description,
          weight: r.weight,
          temperature: r.temperature,
          items: itemsByRecord.get(r.id) || [],
        },
      });
    }

    for (const v of vaccinations) {
      timeline.push({
        id: `vac-${v.id}`,
        type: "vaccination",
        date: v.administeredAt,
        title: `Вакцинация: ${v.vaccineName || "Препарат"}`,
        doctorName: "",
        details: {
          disease: v.disease,
          batchNumber: v.batchNumber,
          nextDueAt: v.nextDueAt,
        },
      });
    }

    for (const d of documents) {
      timeline.push({
        id: `doc-${d.id}`,
        type: "document",
        date: d.issuedAt,
        title: d.title,
        doctorName: d.doctorName,
        details: {
          formType: d.formType,
          documentId: d.id,
        },
      });
    }

    timeline.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    res.json({
      petId: pet.id,
      timeline,
      prescriptions,
      vaccinations,
      documents,
      appointments,
    });
  }));

  // Просмотр или печать выданного документа владельцем
  app.get("/api/portal/documents/:id", requireSession, route(async (req, res) => {
    const user = portalUser(req);
    const binding = await bindingFor(db, user);
    if (!binding) throw problem(403, "portal_access_denied", "Кабинет владельца не связан с профилем клиники");

    const doc = await db.get(
      `SELECT d.id, d.title, d.form_type formType, d.rendered_html renderedHtml, d.issued_at issuedAt,
              d.pet_id petId, a.name doctorName
         FROM issued_documents d
         LEFT JOIN accounts a ON a.id = d.issued_by_account_id
        WHERE d.id=? AND d.clinic_id=?`,
      [Number(req.params.id), user.clinic_id],
    );

    if (!doc) throw problem(404, "document_not_found", "Документ не найден");

    const pets = await visiblePets(db, user, binding);
    const pet = pets.find((p) => p.id === doc.petId);
    if (!pet) throw problem(403, "document_access_denied", "У вас нет доступа к документам этого питомца");

    if (pet.access?.manageDocuments === false) {
      throw problem(403, "document_access_denied", "Доступ к документам питомца ограничен");
    }

    if (req.query.view === "html") {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      return res.send(doc.renderedHtml || "<html><body><p>Содержимое документа недоступно</p></body></html>");
    }

    res.json({
      document: {
        id: doc.id,
        title: doc.title,
        formType: doc.formType,
        issuedAt: doc.issuedAt,
        doctorName: doc.doctorName,
        html: doc.renderedHtml,
      },
    });
  }));

  // D4.5.3: Премиальный финансовый хаб владельца и счета
  app.get("/api/portal/finances", requireSession, route(async (req, res) => {
    const user = portalUser(req);
    const binding = await bindingFor(db, user);
    if (!binding) throw problem(403, "portal_access_denied", "Кабинет владельца не связан с профилем клиники");

    const pets = await visiblePets(db, user, binding);
    const financePets = pets.filter((p) => p.access?.finance !== false);
    const financePetIds = new Set(financePets.map((p) => p.id));

    let targetPetId = null;
    if (req.query.petId) {
      targetPetId = Number(req.query.petId);
      const pet = pets.find((p) => p.id === targetPetId);
      if (!pet) throw problem(404, "pet_not_found", "Питомец не найден");
      if (pet.access?.finance === false) {
        throw problem(403, "finance_access_denied", "Доступ к финансовой информации питомца ограничен");
      }
    }

    const where = [
      "i.subdomain = ?",
      "(i.canonical_client_id = ? OR i.client_id = ?)",
      "i.status IN ('issued', 'paid', 'cancelled')",
    ];
    const params = [user.subdomain, binding.clientId, binding.clientId];

    if (targetPetId) {
      where.push("i.pet_id = ?");
      params.push(targetPetId);
    }

    const invoices = await db.all(
      `SELECT i.id, i.clinic_id AS branchId, b.name AS branchName, i.pet_id AS petId,
              p.alias AS petName, p.type AS petType, i.appointment_id AS appointmentId,
              i.invoice_date AS invoiceDate, i.due_date AS dueDate, i.status,
              i.amount, i.paid_amount AS paidAmount
         FROM clinic_invoices i
         LEFT JOIN clinic_branches b ON b.id = i.clinic_id
         LEFT JOIN pets p ON p.id = i.pet_id
        WHERE ${where.join(" AND ")}
        ORDER BY datetime(i.invoice_date) DESC, i.id DESC`,
      params,
    );

    const allowedInvoices = invoices.filter((inv) => !inv.petId || financePetIds.has(inv.petId));
    const invoiceIds = allowedInvoices.map((inv) => inv.id);
    let items = [];
    let operations = [];

    if (invoiceIds.length > 0) {
      const placeholders = invoiceIds.map(() => "?").join(",");
      items = await db.all(
        `SELECT id, invoice_id AS invoiceId, item_type AS itemType, name, quantity, unit_price AS unitPrice, total
           FROM clinic_invoice_items
          WHERE invoice_id IN (${placeholders})
          ORDER BY id ASC`,
        invoiceIds,
      );

      operations = await db.all(
        `SELECT id, invoice_id AS invoiceId, operation_type AS operationType, amount, method, created_at AS createdAt
           FROM clinic_finance_operations
          WHERE invoice_id IN (${placeholders}) AND operation_type = 'payment'
          ORDER BY datetime(created_at) ASC, id ASC`,
        invoiceIds,
      );
    }

    const itemsByInvoice = new Map();
    for (const item of items) {
      if (!itemsByInvoice.has(item.invoiceId)) itemsByInvoice.set(item.invoiceId, []);
      itemsByInvoice.get(item.invoiceId).push(item);
    }

    const paymentsByInvoice = new Map();
    for (const op of operations) {
      if (!paymentsByInvoice.has(op.invoiceId)) paymentsByInvoice.set(op.invoiceId, []);
      paymentsByInvoice.get(op.invoiceId).push(op);
    }

    const invoiceList = allowedInvoices.map((inv) => ({
      id: inv.id,
      number: `№ ${inv.id}`,
      branchId: inv.branchId,
      branchName: inv.branchName || "Основной филиал",
      petId: inv.petId,
      petName: inv.petName || "Общий счёт",
      petType: inv.petType || null,
      appointmentId: inv.appointmentId,
      invoiceDate: inv.invoiceDate,
      dueDate: inv.dueDate,
      status: inv.status,
      amount: Number(inv.amount) || 0,
      paidAmount: Number(inv.paidAmount) || 0,
      outstandingAmount: Math.max(0, (Number(inv.amount) || 0) - (Number(inv.paidAmount) || 0)),
      items: itemsByInvoice.get(inv.id) || [],
      payments: paymentsByInvoice.get(inv.id) || [],
    }));

    let totalSpent = 0;
    let outstandingTotal = 0;
    let paidCount = 0;
    let issuedCount = 0;

    for (const inv of invoiceList) {
      if (inv.status !== "cancelled") {
        totalSpent += inv.paidAmount;
        if (inv.status === "issued" && inv.outstandingAmount > 0) {
          outstandingTotal += inv.outstandingAmount;
          issuedCount++;
        }
        if (inv.status === "paid") {
          paidCount++;
        }
      }
    }

    const monthNames = ["Янв", "Фев", "Мар", "Апр", "Май", "Июн", "Июл", "Авг", "Сен", "Окт", "Ноя", "Дек"];
    const now = new Date();
    const monthsMap = new Map();

    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      const label = `${monthNames[d.getMonth()]}`;
      monthsMap.set(key, { month: key, label, amount: 0, visitCount: 0 });
    }

    for (const inv of invoiceList) {
      if (inv.status !== "cancelled" && inv.paidAmount > 0 && inv.invoiceDate) {
        const d = new Date(inv.invoiceDate);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
        if (monthsMap.has(key)) {
          const m = monthsMap.get(key);
          m.amount += inv.paidAmount;
          m.visitCount += 1;
        }
      }
    }

    const monthlyTrends = Array.from(monthsMap.values());

    const categoryTotals = {
      therapy: { name: "Терапия и приёмы", amount: 0, color: "#10b981", icon: "Stethoscope" },
      diagnostics: { name: "Диагностика и анализы", amount: 0, color: "#6366f1", icon: "Activity" },
      vaccines: { name: "Вакцинация и профилактика", amount: 0, color: "#8b5cf6", icon: "Syringe" },
      pharmacy: { name: "Медикаменты и аптека", amount: 0, color: "#f59e0b", icon: "Pill" },
    };

    let totalCategorized = 0;
    for (const item of items) {
      const lower = (item.name || "").toLowerCase();
      let cat = categoryTotals.therapy;
      if (lower.includes("вакцин") || lower.includes("привив")) {
        cat = categoryTotals.vaccines;
      } else if (lower.includes("узи") || lower.includes("рентген") || lower.includes("анализ") || lower.includes("диагност") || lower.includes("лаборатор")) {
        cat = categoryTotals.diagnostics;
      } else if (item.itemType === "product" || lower.includes("таб") || lower.includes("сусп") || lower.includes("капл") || lower.includes("мазь") || lower.includes("препарат") || lower.includes("омепразол")) {
        cat = categoryTotals.pharmacy;
      }
      const val = Math.max(0, Number(item.total) || 0);
      cat.amount += val;
      totalCategorized += val;
    }

    const categoryBreakdown = Object.values(categoryTotals).map((cat) => ({
      category: cat.name,
      amount: cat.amount,
      percentage: totalCategorized > 0 ? Math.round((cat.amount / totalCategorized) * 100) : 0,
      color: cat.color,
      icon: cat.icon,
    }));

    const petTotals = new Map();
    for (const p of financePets) {
      petTotals.set(p.id, {
        petId: p.id,
        petName: p.alias,
        amount: 0,
        percentage: 0,
        accent: p.preferences?.accent || "yellow",
      });
    }

    for (const inv of invoiceList) {
      if (inv.status !== "cancelled" && inv.petId && petTotals.has(inv.petId)) {
        petTotals.get(inv.petId).amount += inv.paidAmount;
      }
    }

    const petBreakdown = Array.from(petTotals.values());
    if (totalSpent > 0) {
      for (const p of petBreakdown) {
        p.percentage = Math.round((p.amount / totalSpent) * 100);
      }
    }

    res.json({
      summary: {
        totalSpent,
        outstandingTotal,
        paidInvoicesCount: paidCount,
        activeInvoicesCount: issuedCount,
      },
      monthlyTrends,
      categoryBreakdown,
      petBreakdown,
      invoices: invoiceList,
    });
  }));

  // Печать или просмотр квитанции владельцем
  app.get("/api/portal/invoices/:id/receipt", requireSession, route(async (req, res) => {
    const user = portalUser(req);
    const binding = await bindingFor(db, user);
    if (!binding) throw problem(403, "portal_access_denied", "Кабинет владельца не связан с профилем клиники");

    const inv = await db.get(
      `SELECT i.id, i.clinic_id AS branchId, b.name AS branchName, b.address AS branchAddress,
              b.phone AS branchPhone, i.pet_id AS petId, p.alias AS petName, p.type AS petType,
              i.invoice_date AS invoiceDate, i.status, i.amount, i.paid_amount AS paidAmount,
              cl.name AS clinicName, cl.city AS clinicCity, cl.address AS clinicAddress
         FROM clinic_invoices i
         LEFT JOIN clinic_branches b ON b.id = i.clinic_id
         LEFT JOIN clinics cl ON cl.subdomain = i.subdomain
         LEFT JOIN pets p ON p.id = i.pet_id
        WHERE i.id = ? AND i.subdomain = ? AND (i.canonical_client_id = ? OR i.client_id = ?)`,
      [Number(req.params.id), user.subdomain, binding.clientId, binding.clientId],
    );

    if (!inv) throw problem(404, "invoice_not_found", "Счёт не найден");

    if (inv.petId) {
      const pets = await visiblePets(db, user, binding);
      const pet = pets.find((p) => p.id === inv.petId);
      if (pet && pet.access?.finance === false) {
        throw problem(403, "finance_access_denied", "Доступ к финансам питомца ограничен");
      }
    }

    const items = await db.all(
      `SELECT id, item_type AS itemType, name, quantity, unit_price AS unitPrice, total
         FROM clinic_invoice_items
        WHERE invoice_id = ?
        ORDER BY id ASC`,
      [inv.id],
    );

    const payments = await db.all(
      `SELECT id, amount, method, created_at AS createdAt
         FROM clinic_finance_operations
        WHERE invoice_id = ? AND operation_type = 'payment'
        ORDER BY datetime(created_at) ASC, id ASC`,
      [inv.id],
    );

    if (req.query.view === "html") {
      const clinic = await db.get(
        `SELECT c.name, c.city, c.address, ps.legal_name, ps.inn, ps.kpp, ps.ogrn, ps.legal_address,
                ps.phone, ps.email, ps.website, ps.accent_color, ps.logo_data_url, ps.header_text, ps.footer_text
           FROM clinics c
           LEFT JOIN clinic_print_settings ps ON ps.clinic_id = c.id
          WHERE c.id = ?`,
        [user.clinic_id],
      );

      const client = await db.get(
        "SELECT full_name, phone, email, address, city FROM clients WHERE id = ? AND clinic_id = ?",
        [binding.clientId, user.clinic_id],
      );

      const legalName = clinic?.legal_name || clinic?.name || inv.clinicName || "Ветеринарный госпиталь";
      const legalAddress = clinic?.legal_address || [clinic?.city, clinic?.address].filter(Boolean).join(", ") || inv.clinicAddress || "";
      const isPaid = inv.status === "paid";
      const dateFormatted = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric" }).format(new Date(inv.invoiceDate));

      const itemRows = items.map((it, idx) => `
        <tr>
          <td style="color: #71717a;">${idx + 1}</td>
          <td style="font-weight: 500;">${escapeHtml(it.name)}</td>
          <td class="num">${it.quantity}</td>
          <td class="num">${Number(it.unitPrice).toLocaleString("ru-RU")} ₽</td>
          <td class="num" style="font-weight: 600;">${Number(it.total).toLocaleString("ru-RU")} ₽</td>
        </tr>
      `).join("");

      const content = `
<h1>Акт оказанных услуг и квитанция об оплате № ${escapeHtml(inv.id)}</h1>

<div class="heew-meta">
  <div class="heew-meta__item">
    <div class="heew-meta__label">Клиника / Исполнитель</div>
    <div class="heew-meta__value">${escapeHtml(legalName)}${clinic?.inn ? ` (ИНН ${escapeHtml(clinic.inn)})` : ""}</div>
  </div>
  <div class="heew-meta__item">
    <div class="heew-meta__label">Филиал</div>
    <div class="heew-meta__value">${escapeHtml(inv.branchName || clinic?.name || "Основной филиал")} · ${escapeHtml(inv.branchAddress || clinic?.address || "")}</div>
  </div>
  <div class="heew-meta__item">
    <div class="heew-meta__label">Заказчик (Владелец)</div>
    <div class="heew-meta__value">${escapeHtml(client?.full_name || user.name || "Владелец")}${client?.phone ? ` · ${escapeHtml(client.phone)}` : ""}</div>
  </div>
  <div class="heew-meta__item">
    <div class="heew-meta__label">Пациент</div>
    <div class="heew-meta__value">${escapeHtml(inv.petName || "—")} (${escapeHtml(inv.petType || "Животное")})</div>
  </div>
  <div class="heew-meta__item">
    <div class="heew-meta__label">Дата документа</div>
    <div class="heew-meta__value">${dateFormatted}</div>
  </div>
  <div class="heew-meta__item">
    <div class="heew-meta__label">Статус оплаты</div>
    <div class="heew-meta__value">
      <span class="heew-badge ${isPaid ? "heew-badge--success" : "heew-badge--warning"}">
        ${isPaid ? "Оплачено полностью" : "К оплате"}
      </span>
    </div>
  </div>
</div>

<table>
  <thead>
    <tr>
      <th style="width: 36px;">№</th>
      <th>Услуга / Препарат / Товар</th>
      <th class="num" style="width: 80px;">Кол-во</th>
      <th class="num" style="width: 110px;">Цена</th>
      <th class="num" style="width: 120px;">Сумма</th>
    </tr>
  </thead>
  <tbody>
    ${itemRows}
    <tr class="heew-total">
      <td colspan="4">Итого к оплате:</td>
      <td class="num">${Number(inv.amount).toLocaleString("ru-RU")} ₽</td>
    </tr>
    ${Number(inv.paidAmount) > 0 ? `
    <tr style="font-weight: 600; color: #15803d;">
      <td colspan="4">Оплачено:</td>
      <td class="num">${Number(inv.paidAmount).toLocaleString("ru-RU")} ₽</td>
    </tr>
    ` : ""}
  </tbody>
</table>

${payments.length > 0 ? `
<h2>История платежей по счёту</h2>
<table>
  <thead>
    <tr>
      <th>Дата и время операции</th>
      <th>Способ оплаты</th>
      <th class="num">Сумма операции</th>
    </tr>
  </thead>
  <tbody>
    ${payments.map((p) => `
      <tr>
        <td>${new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(p.createdAt))}</td>
        <td>${p.method === "card" ? "Банковская карта" : p.method === "cash" ? "Наличные" : "Безналичный платёж"}</td>
        <td class="num" style="font-weight: 600; color: #15803d;">${Number(p.amount).toLocaleString("ru-RU")} ₽</td>
      </tr>
    `).join("")}
  </tbody>
</table>
` : ""}

<div class="heew-signatures">
  <div>
    <div class="heew-signatures__label">От клиники (Исполнитель)</div>
    <div class="heew-signatures__line"></div>
    <div class="heew-signatures__caption">
      <span>Подпись / Штамп</span>
      <span>М.П.</span>
    </div>
  </div>
  <div>
    <div class="heew-signatures__label">Заказчик (Владелец животного)</div>
    <div class="heew-signatures__line"></div>
    <div class="heew-signatures__caption">
      <span>${escapeHtml(client?.full_name || user.name || "")}</span>
      <span>Подпись</span>
    </div>
  </div>
</div>

<div class="no-print" style="margin-top: 36px; text-align: center;">
  <button onclick="window.print()" style="background: #18181b; color: #fff; border: none; padding: 10px 24px; border-radius: 12px; font-size: 13px; font-weight: 600; cursor: pointer; box-shadow: 0 2px 8px rgba(0,0,0,0.15);">
    Распечатать квитанцию
  </button>
</div>
`;

      const html = renderPrintDocument({
        title: `Квитанция № ${inv.id}`,
        content,
        branding: {
          accentColor: clinic?.accent_color,
          logoDataUrl: clinic?.logo_data_url,
          legalName,
          legalAddress,
          headerText: clinic?.header_text,
          footerText: clinic?.footer_text,
          phone: clinic?.phone,
          email: clinic?.email,
          website: clinic?.website,
        },
      });

      res.setHeader("Content-Type", "text/html; charset=utf-8");
      return res.send(html);
    }

    res.json({
      invoice: {
        id: inv.id,
        branchName: inv.branchName,
        petName: inv.petName,
        invoiceDate: inv.invoiceDate,
        status: inv.status,
        amount: inv.amount,
        paidAmount: inv.paidAmount,
        items,
        payments,
      },
    });
  }));
}
