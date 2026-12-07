import crypto from "node:crypto";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import bcrypt from "bcryptjs";

const root = path.resolve(import.meta.dirname, "..");
const dbFile = process.env.HEEW_DB_FILE || path.join(root, "database.sqlite");
const db = new DatabaseSync(dbFile);

const uid = (seed) => {
  const hex = crypto.createHash("sha256").update(`heew-demo:${seed}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
};

function isoOffset(daysOffset, hourUtc = 8, minute = 0) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysOffset);
  d.setUTCHours(hourUtc, minute, 0, 0);
  return d.toISOString();
}

function dateOffset(daysOffset) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysOffset);
  return d.toISOString().slice(0, 10);
}

try {
  db.exec("PRAGMA foreign_keys = ON");
  db.exec("BEGIN TRANSACTION");

  const clinic = db.prepare("SELECT id, subdomain FROM clinics WHERE subdomain = 'myclinic'").get();
  if (!clinic) {
    throw new Error("Клиника 'myclinic' не найдена в database.sqlite");
  }
  const clinicId = clinic.id;

  // 1. Clean clinic name
  db.prepare("UPDATE clinics SET name = 'Ветеринарный центр «Айболит»' WHERE id = ?").run(clinicId);

  const branches = db
    .prepare("SELECT id, name FROM clinic_branches WHERE subdomain = 'myclinic' ORDER BY id")
    .all();
  const branch1 = branches[0]?.id || 1;
  const branch2 = branches[1]?.id || branch1;
  const branch3 = branches[2]?.id || branch1;

  // Roles map
  const roles = db.prepare("SELECT id, code FROM clinic_roles WHERE clinic_id = ?").all(clinicId);
  const roleByCode = new Map(roles.map((r) => [r.code, r.id]));

  const ownerRow = db
    .prepare(
      "SELECT m.id as membershipId, a.id as accountId FROM memberships m JOIN accounts a ON a.id = m.account_id WHERE m.clinic_id = ? AND m.role = 'clinic_owner' ORDER BY m.id LIMIT 1",
    )
    .get(clinicId);
  const annaRow = db
    .prepare(
      "SELECT m.id as membershipId, a.id as accountId FROM memberships m JOIN accounts a ON a.id = m.account_id WHERE m.clinic_id = ? AND a.email = 'anna@ibolit.ru' LIMIT 1",
    )
    .get(clinicId);

  const ownerAccountId = ownerRow?.accountId || 1;
  const ownerMembershipId = ownerRow?.membershipId || 2;
  const annaMembershipId = annaRow?.membershipId || 3;
  const annaAccountId = annaRow?.accountId || 3;

  // Ensure Anna has clean name
  db.prepare("UPDATE accounts SET name = 'Анна Смирнова' WHERE id = ?").run(annaAccountId);

  // 2. Ensure demo staff accounts: Registrar, Accountant, 2nd & 3rd Doctors
  function ensureStaff({ email, username, name, phone, password, roleCode }) {
    let acc = db.prepare("SELECT id FROM accounts WHERE email = ?").get(email);
    if (!acc) {
      const hash = bcrypt.hashSync(password, 10);
      const res = db
        .prepare("INSERT INTO accounts (username, email, phone, password_hash, name) VALUES (?, ?, ?, ?, ?)")
        .run(username, email, phone, hash, name);
      acc = { id: Number(res.lastInsertRowid) };
    }
    let mem = db
      .prepare("SELECT id FROM memberships WHERE account_id = ? AND clinic_id = ?")
      .get(acc.id, clinicId);
    if (!mem) {
      const res = db
        .prepare("INSERT INTO memberships (account_id, clinic_id, username, role) VALUES (?, ?, ?, 'doctor')")
        .run(acc.id, clinicId, username);
      mem = { id: Number(res.lastInsertRowid) };
    }
    const roleId = roleByCode.get(roleCode);
    if (roleId) {
      const existingAssign = db
        .prepare("SELECT 1 FROM membership_role_assignments WHERE membership_id = ? AND role_id = ?")
        .get(mem.id, roleId);
      if (!existingAssign) {
        db.prepare("INSERT INTO membership_role_assignments (membership_id, role_id) VALUES (?, ?)").run(mem.id, roleId);
      }
    }
    return { accountId: acc.id, membershipId: mem.id, name };
  }

  const registrar = ensureStaff({
    email: "reception@ibolit.ru",
    username: "reception",
    name: "Елена Соколова",
    phone: "+7 916 555-01-10",
    password: "reception123",
    roleCode: "registrar",
  });
  const accountant = ensureStaff({
    email: "accountant@ibolit.ru",
    username: "accountant",
    name: "Ольга Морозова",
    phone: "+7 916 555-01-11",
    password: "accountant123",
    roleCode: "accountant",
  });
  const doctor2 = ensureStaff({
    email: "ivan@ibolit.ru",
    username: "ivan_vet",
    name: "Иван Кузнецов",
    phone: "+7 916 555-01-12",
    password: "doctor123",
    roleCode: "doctor",
  });
  const doctor3 = ensureStaff({
    email: "elena.vet@ibolit.ru",
    username: "ekaterina_vet",
    name: "Екатерина Лебедева",
    phone: "+7 916 555-01-13",
    password: "doctor123",
    roleCode: "doctor",
  });

  // 3. Populate client sources so Reports -> «Источники клиентов» is meaningful
  const clientSources = ["website", "referral", "reception", "social", "advertising", "referral", "website"];
  const clients = db.prepare("SELECT id FROM clients WHERE clinic_id = ? ORDER BY id").all(clinicId);
  clients.forEach((c, idx) => {
    db.prepare("UPDATE clients SET source = ? WHERE id = ? AND (source IS NULL OR source = '')").run(
      clientSources[idx % clientSources.length],
      c.id,
    );
  });

  // 4. Update appointments: assign doctors, clean doctor_name, realistic reasons, confirmation mix
  const doctorsCycle = [
    { id: annaMembershipId, name: "Анна Смирнова" },
    { id: doctor2.membershipId, name: doctor2.name },
    { id: doctor3.membershipId, name: doctor3.name },
  ];
  const reasonsCycle = [
    "Первичный приём терапевта",
    "УЗИ брюшной полости и консультация",
    "Повторный осмотр терапевта",
    "Стоматологическая санация",
    "Плановая вакцинация",
    "Хирургическая консультация",
    "Дерматологический приём",
    "Ежегодный чек-ап",
    "Контрольный осмотр после лечения",
    "Вакцинация и оформление паспорта",
  ];
  const appointments = db
    .prepare("SELECT id, clinic_id, canonical_client_id, pet_id, status, confirmation_status, appointment_at FROM clinic_appointments WHERE subdomain = 'myclinic' ORDER BY id")
    .all();
  const doctorByBranch = new Map([
    [branch1, doctorsCycle[0]],
    [branch2, doctorsCycle[1]],
    [branch3, doctorsCycle[2]],
  ]);
  appointments.forEach((appt, idx) => {
    const doc = doctorByBranch.get(appt.clinic_id) || doctorsCycle[idx % doctorsCycle.length];
    const reason = reasonsCycle[idx % reasonsCycle.length];
    let conf = appt.confirmation_status;
    if (appt.status === "completed" || appt.status === "in_progress") {
      conf = "confirmed";
    } else if (idx % 2 === 0) {
      conf = "confirmed";
    } else {
      conf = "not_sent";
    }
    db.prepare(
      "UPDATE clinic_appointments SET doctor_membership_id = ?, doctor_name = ?, reason = ?, confirmation_status = ? WHERE id = ?",
    ).run(doc.id, doc.name, reason, conf, appt.id);
    db.prepare("UPDATE clinical_episodes SET doctor_membership_id = ? WHERE appointment_id = ? AND clinic_id = ?").run(
      doc.id,
      appt.id,
      clinicId,
    );
  });

  // 5. Seed doctor_schedule_intervals (today + next 6 days) so branch occupancy % works
  const existingShifts = db
    .prepare("SELECT COUNT(*) as c FROM doctor_schedule_intervals WHERE clinic_id = ?")
    .get(clinicId).c;
  if (existingShifts === 0) {
    const insertShift = db.prepare(
      `INSERT INTO doctor_schedule_intervals (clinic_id, branch_id, doctor_membership_id, starts_at, ends_at, interval_type, note, created_by_account_id)
       VALUES (?, ?, ?, ?, ?, 'work', ?, ?)`,
    );
    const branchDoctors = [
      { branchId: branch1, doctorId: annaMembershipId },
      { branchId: branch2, doctorId: doctor2.membershipId },
      { branchId: branch3, doctorId: doctor3.membershipId },
    ];
    for (let dayOffset = 0; dayOffset <= 6; dayOffset += 1) {
      for (const bd of branchDoctors) {
        insertShift.run(
          clinicId,
          bd.branchId,
          bd.doctorId,
          isoOffset(dayOffset, 6, 0),  // 09:00 MSK
          isoOffset(dayOffset, 15, 0), // 18:00 MSK
          "Дневная смена",
          ownerAccountId,
        );
      }
    }
  }

  // 6. Seed clinic_services (16 services)
  const existingServices = db.prepare("SELECT COUNT(*) as c FROM clinic_services WHERE clinic_id = ?").get(clinicId).c;
  if (existingServices === 0) {
    const servicesData = [
      ["Первичный приём терапевта", "Терапия", 2200, 30, "Терапевт"],
      ["Повторный приём терапевта", "Терапия", 1600, 20, "Терапевт"],
      ["Консультация дерматолога", "Терапия", 2800, 40, "Дерматолог"],
      ["УЗИ брюшной полости", "Диагностика", 3200, 40, "Диагност"],
      ["Рентгенография (1 проекция)", "Диагностика", 2400, 20, "Диагност"],
      ["ЭхоКГ сердца", "Диагностика", 3800, 45, "Кардиолог"],
      ["Вакцинация комплексная (Nobivac)", "Вакцинация", 2900, 20, "Терапевт"],
      ["Вакцинация кошек (Tricat Trio)", "Вакцинация", 2600, 20, "Терапевт"],
      ["Общий клинический анализ крови (ОАК)", "Лаборатория", 1400, 15, "Лаборант"],
      ["Биохимический анализ крови расширенный", "Лаборатория", 2800, 15, "Лаборант"],
      ["Общий анализ мочи", "Лаборатория", 1100, 15, "Лаборант"],
      ["Ультразвуковая чистка зубов", "Стоматология", 6500, 60, "Стоматолог"],
      ["Хирургическая обработка раны", "Хирургия", 3400, 40, "Хирург"],
      ["Инфузионная терапия (капельница)", "Терапия", 1900, 60, "Терапевт"],
      ["Стационар дневной (стандарт)", "Стационар", 2500, 60, "Стационар"],
      ["Стационар ОРИТ (сутки)", "Стационар", 6800, 60, "Реаниматолог"],
    ];
    const insertSrv = db.prepare(
      `INSERT INTO clinic_services (clinic_id, name, service_group, base_price, duration_minutes, specialization, status, created_by_account_id)
       VALUES (?, ?, ?, ?, ?, ?, 'active', ?)`,
    );
    const insertPrice = db.prepare(
      "INSERT OR IGNORE INTO clinic_service_branch_prices (service_id, branch_id, price) VALUES (?, ?, ?)",
    );
    for (const [name, group, price, dur, spec] of servicesData) {
      const res = insertSrv.run(clinicId, name, group, price, dur, spec, ownerAccountId);
      const sid = Number(res.lastInsertRowid);
      insertPrice.run(sid, branch1, price);
      insertPrice.run(sid, branch2, price);
      insertPrice.run(sid, branch3, Math.round(price * 0.95));
    }
  }
  const services = db.prepare("SELECT id, name, base_price FROM clinic_services WHERE clinic_id = ? ORDER BY id").all(clinicId);
  const srvByName = new Map(services.map((s) => [s.name, s]));
  const firstServiceId = services[0]?.id || null;

  // 7. Synchronize clinic_invoices: updated_at, doctor_membership_id, appointment_id, clinic_invoice_items, clinic_finance_operations, encounter_order_lines
  const invoices = db
    .prepare("SELECT * FROM clinic_invoices WHERE subdomain = 'myclinic' ORDER BY id")
    .all();

  const invoiceLinePresets = {
    1: [
      ["Первичный приём терапевта", 1, 2200],
      ["Общий клинический анализ крови (ОАК)", 1, 1400],
      ["Общий анализ мочи", 1, 1200],
    ], // 4800
    2: [
      ["Первичный приём терапевта", 1, 2200],
      ["УЗИ брюшной полости", 1, 3200],
      ["Биохимический анализ крови расширенный", 1, 2200],
    ], // 7600
    3: [
      ["Ультразвуковая чистка зубов", 1, 6500],
      ["ЭхоКГ сердца", 1, 3800],
      ["Первичный приём терапевта", 1, 2200],
    ], // 12500
    4: [
      ["Хирургическая обработка раны", 1, 3400],
      ["Стационар ОРИТ (сутки)", 1, 6800],
      ["Общий клинический анализ крови (ОАК)", 1, 1200],
    ], // 11400
    5: [
      ["Вакцинация комплексная (Nobivac)", 1, 2900],
      ["Повторный приём терапевта", 1, 1200],
    ], // 4100
    6: [
      ["Консультация дерматолога", 1, 2800],
      ["Биохимический анализ крови расширенный", 1, 3000],
    ], // 5800
    7: [
      ["ЭхоКГ сердца", 1, 3800],
      ["УЗИ брюшной полости", 1, 3200],
      ["Рентгенография (1 проекция)", 1, 2400],
    ], // 9400
    8: [
      ["Первичный приём терапевта", 1, 2200],
      ["Общий клинический анализ крови (ОАК)", 1, 1400],
    ], // 3600
  };

  const warehouse1 = db
    .prepare("SELECT id FROM inventory_warehouses WHERE clinic_id = ? AND status = 'active' ORDER BY id LIMIT 1")
    .get(clinicId)?.id || null;

  for (let i = 0; i < invoices.length; i += 1) {
    const inv = invoices[i];
    const linkedAppt = appointments[i] || appointments[0];
    const doc = doctorsCycle[i % doctorsCycle.length];
    db.prepare(
      `UPDATE clinic_invoices
       SET updated_at = COALESCE(updated_at, invoice_date),
           doctor_membership_id = COALESCE(doctor_membership_id, ?),
           appointment_id = COALESCE(appointment_id, ?)
       WHERE id = ?`,
    ).run(doc.id, linkedAppt?.id || null, inv.id);

    const existingItems = db
      .prepare("SELECT COUNT(*) as c FROM clinic_invoice_items WHERE invoice_id = ?")
      .get(inv.id).c;
    if (existingItems === 0) {
      const lines = invoiceLinePresets[inv.id] || [["Первичный приём терапевта", 1, Number(inv.amount || 0)]];
      const ep = linkedAppt
        ? db.prepare("SELECT id FROM clinical_episodes WHERE appointment_id = ? AND clinic_id = ?").get(linkedAppt.id, clinicId)
        : null;

      for (let li = 0; li < lines.length; li += 1) {
        const [itemName, qty, unitPrice] = lines[li];
        const srv = srvByName.get(itemName);
        const total = qty * unitPrice;
        const itemRes = db
          .prepare(
            `INSERT INTO clinic_invoice_items (invoice_id, item_type, reference_id, name, quantity, unit_price, total, tax_code)
             VALUES (?, 'service', ?, ?, ?, ?, ?, 'none')`,
          )
          .run(inv.id, srv?.id || firstServiceId, itemName, qty, unitPrice, total);
        const invoiceItemId = Number(itemRes.lastInsertRowid);

        if (ep && linkedAppt) {
          const eolId = uid(`eol:${inv.id}:${li}`);
          db.prepare(
            `INSERT OR IGNORE INTO encounter_order_lines
             (id, clinic_id, episode_id, appointment_id, item_type, reference_id, item_name_snapshot, unit_snapshot, quantity, unit_price_minor, discount_bps, tax_rate, total_minor, warehouse_id, status, invoice_id, invoice_item_id, idempotency_key, created_by_membership_id, performed_by_membership_id, created_at, updated_at, performed_at)
             VALUES (?, ?, ?, ?, 'service', ?, ?, 'усл.', ?, ?, 0, 0, ?, ?, 'performed', ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).run(
            eolId,
            clinicId,
            ep.id,
            linkedAppt.id,
            String(srv?.id || firstServiceId || 1),
            itemName,
            qty,
            Math.round(unitPrice * 100),
            Math.round(total * 100),
            warehouse1,
            inv.id,
            invoiceItemId,
            `seed-eol-${inv.id}-${li}`,
            doc.id,
            doc.id,
            inv.invoice_date,
            inv.invoice_date,
            inv.invoice_date,
          );
        }
      }
    }
  }

  // Sync clinic_payments -> clinic_finance_operations so Billing Payments/Summary/Reports match 100%
  const existingOps = db.prepare("SELECT COUNT(*) as c FROM clinic_finance_operations WHERE clinic_id = ?").get(clinicId).c;
  if (existingOps === 0) {
    const payments = db
      .prepare("SELECT * FROM clinic_payments WHERE subdomain = 'myclinic' ORDER BY id")
      .all();
    const cashShift = db.prepare("SELECT id FROM clinic_cash_shifts WHERE clinic_id = ? ORDER BY id LIMIT 1").get(clinicId);
    const insertOp = db.prepare(
      `INSERT INTO clinic_finance_operations (clinic_id, branch_id, invoice_id, payment_id, cash_shift_id, operation_type, amount, method, note, account_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const p of payments) {
      db.prepare("UPDATE clinic_payments SET account_id = COALESCE(account_id, ?) WHERE id = ?").run(
        registrar.accountId,
        p.id,
      );
      insertOp.run(
        clinicId,
        p.clinic_id,
        p.invoice_id,
        p.id,
        p.method === "cash" ? (cashShift?.id || null) : null,
        p.operation_type || "payment",
        p.amount,
        p.method || "card",
        p.note || `Оплата по счёту №${p.invoice_id}`,
        registrar.accountId,
        p.payment_date,
      );
    }
  }

  // 8. Seed medical_records (ensure >= 6 records)
  const existingMedRecords = db.prepare("SELECT COUNT(*) as c FROM medical_records WHERE clinic_id = ?").get(clinicId).c;
  const pets = db.prepare("SELECT id, client_id, alias, type FROM pets WHERE clinic_id = ? ORDER BY id").all(clinicId);
  if (existingMedRecords < 6 && pets.length >= 6) {
    const recordsData = [
      {
        petIdx: 0,
        docName: "Анна Смирнова",
        authorId: annaAccountId,
        complaint: "Снижение аппетита последние 2 дня, периодическая рвота шерстью.",
        diagnosis: "Острый гастрит, трихобезоар",
        description: "Слизистые розовые, ЧСС 142 уд/мин, брюшная стенка мягкая, умеренная болезненность в эпигастрии.",
        recommendation: "Мальт-паста 3 см 1 раз в день 7 дней, диета Gastrointestinal 14 дней, контроль через 5 дней.",
        weight: 4.8,
        temp: 38.6,
        status: "completed",
        daysAgo: 2,
      },
      {
        petIdx: 1,
        docName: doctor2.name,
        authorId: doctor2.accountId,
        complaint: "Хромота на правую тазовую конечность после активной прогулки.",
        diagnosis: "Растяжение связок коленного сустава (лёгкая степень)",
        description: "При пальпации умеренная болезненность, симптом выдвижного ящика отрицательный, отёк минимальный.",
        recommendation: "Ограничение нагрузок на 10 дней, Онсиор 20 мг по 1 таб. 1 раз в день 5 дней.",
        weight: 12.4,
        temp: 38.4,
        status: "completed",
        daysAgo: 1,
      },
      {
        petIdx: 2,
        docName: "Анна Смирнова",
        authorId: annaAccountId,
        complaint: "Вялость, отказ от корма, учащённое мочеиспускание малыми порциями.",
        diagnosis: "Идиопатический цистит кошек (ИЦК)",
        description: "Мочевой пузырь умеренно наполнен, болезненный. Проведено УЗИ: взвесь в просвете, конкрементов нет.",
        recommendation: "Стационарное наблюдение, спазмолитическая и инфузионная терапия, корм Urinary S/O.",
        weight: 3.9,
        temp: 39.1,
        status: "completed",
        daysAgo: 1,
      },
      {
        petIdx: 3,
        docName: doctor3.name,
        authorId: doctor3.accountId,
        complaint: "Плановая санация ротовой полости, неприятный запах изо рта.",
        diagnosis: "Зубной камень II степени, локальный гингивит",
        description: "Выполнена ультразвуковая чистка зубов под ингаляционной анестезией, полировка эмали. Выход из наркоза спокойный.",
        recommendation: "Гель Дентаведин на дёсны 2 раза в день 7 дней, мягкий корм 3 дня.",
        weight: 31.2,
        temp: 38.3,
        status: "completed",
        daysAgo: 3,
      },
      {
        petIdx: 4,
        docName: doctor2.name,
        authorId: doctor2.accountId,
        complaint: "Ежегодная плановая вакцинация и профилактический осмотр.",
        diagnosis: "Клинически здорова",
        description: "Лимфоузлы не увеличены, аускультация без хрипов, шерстный покров блестящий. Введена вакцина Nobivac DHPPi+RL.",
        recommendation: "Наблюдение 24 часа, не купать 5 дней, следующая вакцинация через 12 месяцев.",
        weight: 28.5,
        temp: 38.5,
        status: "completed",
        daysAgo: 4,
      },
      {
        petIdx: 5,
        docName: doctor3.name,
        authorId: doctor3.accountId,
        complaint: "Зуд в области ушных раковин, тёмные выделения из левого уха.",
        diagnosis: "Наружный малассезиозный отит",
        description: "Отоскопия: гиперемия слухового прохода, барабанная перепонка интактна. Мазок: Malassezia +++.",
        recommendation: "Лосьон ПреОтик 1 раз в день, капли Суролан по 4 капли 2 раза в день 10 дней.",
        weight: 6.1,
        temp: 38.7,
        status: "completed",
        daysAgo: 5,
      },
    ];
    const insertMr = db.prepare(
      `INSERT INTO medical_records (clinic_id, client_id, pet_id, doctor_name, complaint, diagnosis, description, recommendation, weight, temperature, status, record_type, author_account_id, completed_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'consultation', ?, ?, ?, ?)`,
    );
    const insertMrv = db.prepare(
      `INSERT INTO medical_record_versions (clinic_id, medical_record_id, version, snapshot_json, change_note, created_by_account_id, created_at)
       VALUES (?, ?, 1, ?, 'Первичное заполнение карты', ?, ?)`,
    );
    for (const r of recordsData) {
      const pet = pets[r.petIdx];
      const ts = isoOffset(-r.daysAgo, 9, 30);
      const res = insertMr.run(
        clinicId,
        pet.client_id,
        pet.id,
        r.docName,
        r.complaint,
        r.diagnosis,
        r.description,
        r.recommendation,
        r.weight,
        r.temp,
        r.status,
        r.authorId,
        ts,
        ts,
        ts,
      );
      const mrId = Number(res.lastInsertRowid);
      insertMrv.run(
        clinicId,
        mrId,
        JSON.stringify({
          complaint: r.complaint,
          diagnosis: r.diagnosis,
          description: r.description,
          recommendation: r.recommendation,
          weight: r.weight,
          temperature: r.temp,
        }),
        r.authorId,
        ts,
      );
    }
  }
  const medRecords = db.prepare("SELECT id, pet_id, client_id FROM medical_records WHERE clinic_id = ? ORDER BY id").all(clinicId);

  // 9. Seed Inpatient (2 wards, 4 places, 2 tariffs, 2 active admissions, orders, observations)
  const existingWards = db.prepare("SELECT COUNT(*) as c FROM inpatient_wards WHERE clinic_id = ?").get(clinicId).c;
  if (existingWards === 0 && pets.length >= 7) {
    const ward1Id = uid("ward:general");
    const ward2Id = uid("ward:intensive");
    db.prepare(
      `INSERT INTO inpatient_wards (id, clinic_id, branch_id, code, name, ward_type, description, status, operational_status, sort_order, created_by_account_id)
       VALUES (?, ?, ?, 'therapy_ward', 'Терапевтический стационар', 'general', 'Дневное и суточное наблюдение стабильных пациентов', 'active', 'available', 1, ?)`,
    ).run(ward1Id, clinicId, branch1, ownerAccountId);
    db.prepare(
      `INSERT INTO inpatient_wards (id, clinic_id, branch_id, code, name, ward_type, description, status, operational_status, sort_order, created_by_account_id)
       VALUES (?, ?, ?, 'icu_ward', 'Отделение интенсивной терапии (ОРИТ)', 'intensive', 'Круглосуточный мониторинг и кислородная поддержка', 'active', 'available', 2, ?)`,
    ).run(ward2Id, clinicId, branch1, ownerAccountId);

    const place1Id = uid("place:t1");
    const place2Id = uid("place:t2");
    const place3Id = uid("place:icu1");
    const place4Id = uid("place:icu2");
    const insertPlace = db.prepare(
      `INSERT INTO inpatient_places (id, clinic_id, ward_id, code, name, place_type, has_oxygen, has_heating, is_isolation, max_weight, status, operational_status, sort_order, created_by_account_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'active', 'available', ?, ?)`,
    );
    insertPlace.run(place1Id, clinicId, ward1Id, "box_t1", "Бокс Т-1", "box", 0, 1, 15, 1, ownerAccountId);
    insertPlace.run(place2Id, clinicId, ward1Id, "box_t2", "Бокс Т-2", "cage", 0, 1, 35, 2, ownerAccountId);
    insertPlace.run(place3Id, clinicId, ward2Id, "oxy_1", "Кислородный бокс ОРИТ-1", "oxygen_box", 1, 1, 20, 1, ownerAccountId);
    insertPlace.run(place4Id, clinicId, ward2Id, "oxy_2", "Кислородный бокс ОРИТ-2", "oxygen_box", 1, 1, 40, 2, ownerAccountId);

    const stdSrv = srvByName.get("Стационар дневной (стандарт)")?.id || firstServiceId;
    const icuSrv = srvByName.get("Стационар ОРИТ (сутки)")?.id || firstServiceId;
    const tariff1Id = uid("tariff:std");
    const tariff2Id = uid("tariff:icu");
    db.prepare(
      `INSERT INTO inpatient_tariffs (id, clinic_id, branch_id, name, care_level, service_id, billing_mode, unit_price_minor, minimum_units, grace_minutes, status, created_by_membership_id)
       VALUES (?, ?, ?, 'Стандартный уход (сутки)', 'standard', ?, 'rolling_24h', 250000, 1, 30, 'active', ?)`,
    ).run(tariff1Id, clinicId, branch1, stdSrv, ownerMembershipId);
    db.prepare(
      `INSERT INTO inpatient_tariffs (id, clinic_id, branch_id, name, care_level, service_id, billing_mode, unit_price_minor, minimum_units, grace_minutes, status, created_by_membership_id)
       VALUES (?, ?, ?, 'Интенсивная терапия ОРИТ', 'intensive', ?, 'rolling_24h', 680000, 1, 15, 'active', ?)`,
    ).run(tariff2Id, clinicId, branch1, icuSrv, ownerMembershipId);

    const petMotya = pets[2];
    const petCharlie = pets[6];
    const adm1Id = uid("adm:1");
    const adm2Id = uid("adm:2");
    const insertAdm = db.prepare(
      `INSERT INTO inpatient_admissions (id, clinic_id, display_number, branch_id, client_id, pet_id, reason, diagnosis_summary, care_level, isolation_mode, admission_weight, responsible_membership_id, admitted_at, expected_discharge_at, status, tariff_id, billing_mode, unit_price_minor, created_by_membership_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'none', ?, ?, ?, ?, 'admitted', ?, 'rolling_24h', ?, ?)`,
    );
    insertAdm.run(
      adm1Id, clinicId, 1, branch1, petMotya.client_id, petMotya.id,
      "Инфузионная терапия при остром цистите", "Идиопатический цистит кошек", "standard", 3.9,
      annaMembershipId, isoOffset(-1, 8, 0), isoOffset(1, 12, 0), tariff1Id, 250000, annaMembershipId,
    );
    insertAdm.run(
      adm2Id, clinicId, 2, branch1, petCharlie.client_id, petCharlie.id,
      "Послеоперационный мониторинг и обезболивание", "Восстановление после хирургического вмешательства", "intensive", 11.2,
      doctor2.membershipId, isoOffset(0, 5, 30), isoOffset(2, 12, 0), tariff2Id, 680000, doctor2.membershipId,
    );

    db.prepare(
      `INSERT INTO inpatient_placements (id, clinic_id, admission_id, place_id, started_at, event_type, reason, actor_membership_id)
       VALUES (?, ?, ?, ?, ?, 'admission', 'Первичное размещение', ?)`,
    ).run(uid("plc:1"), clinicId, adm1Id, place1Id, isoOffset(-1, 8, 0), annaMembershipId);
    db.prepare(
      `INSERT INTO inpatient_placements (id, clinic_id, admission_id, place_id, started_at, event_type, reason, actor_membership_id)
       VALUES (?, ?, ?, ?, ?, 'admission', 'Размещение в ОРИТ', ?)`,
    ).run(uid("plc:2"), clinicId, adm2Id, place3Id, isoOffset(0, 5, 30), doctor2.membershipId);

    // Inpatient orders + vitals
    const ord1Id = uid("iord:1");
    const rev1Id = uid("irev:1");
    db.prepare(
      `INSERT INTO inpatient_orders (id, clinic_id, admission_id, order_type, status, current_revision, created_by_membership_id)
       VALUES (?, ?, ?, 'medication', 'active', 1, ?)`,
    ).run(ord1Id, clinicId, adm1Id, annaMembershipId);
    db.prepare(
      `INSERT INTO inpatient_order_revisions (id, clinic_id, order_id, revision, title, instructions, medication_name, dose_value, dose_unit, route, schedule_kind, schedule_json, starts_at, priority, owner_membership_id, author_membership_id)
       VALUES (?, ?, ?, 1, 'Инфузия Рингер-Локка 15 мл/ч', 'Медленно через инфузомат, контроль диуреза', 'Рингер-Локк', 15, 'мл/ч', 'в/в', 'interval', '{"everyHours":6}', ?, 'required', ?, ?)`,
    ).run(rev1Id, clinicId, ord1Id, isoOffset(-1, 8, 30), annaMembershipId, annaMembershipId);
    db.prepare(
      `INSERT INTO inpatient_order_occurrences (id, clinic_id, admission_id, order_id, revision_id, scheduled_at, status, completed_by_membership_id, completed_at)
       VALUES (?, ?, ?, ?, ?, ?, 'completed', ?, ?)`,
    ).run(uid("iocc:1"), clinicId, adm1Id, ord1Id, rev1Id, isoOffset(0, 6, 0), annaMembershipId, isoOffset(0, 6, 15));

    db.prepare(
      `INSERT INTO inpatient_observations (id, clinic_id, admission_id, observation_type, measured_at, temperature, heart_rate, respiratory_rate, spo2, weight, consciousness, severity, note, author_membership_id)
       VALUES (?, ?, ?, 'vitals', ?, 38.6, 148, 28, 99, 3.9, 'ясное', 'normal', 'Состояние стабильное, аппетит появился', ?)`,
    ).run(uid("iobs:1"), clinicId, adm1Id, isoOffset(0, 6, 30), annaMembershipId);
    db.prepare(
      `INSERT INTO inpatient_observations (id, clinic_id, admission_id, observation_type, measured_at, temperature, heart_rate, respiratory_rate, spo2, weight, consciousness, severity, note, author_membership_id)
       VALUES (?, ?, ?, 'vitals', ?, 38.3, 104, 24, 98, 11.2, 'ясное', 'important', 'Контроль боли каждые 2 часа, дыхание ровное', ?)`,
    ).run(uid("iobs:2"), clinicId, adm2Id, isoOffset(0, 6, 45), doctor2.membershipId);
  }

  // 9b. Idempotent enrichment of Inpatient demo data (places, shift occurrences, PRN, vitals trends, handover, reservation)
  const wardGeneral = db.prepare("SELECT id FROM inpatient_wards WHERE clinic_id = ? AND code = 'therapy_ward'").get(clinicId);
  const wardIcu = db.prepare("SELECT id FROM inpatient_wards WHERE clinic_id = ? AND code = 'icu_ward'").get(clinicId);
  const adm1Row = db.prepare("SELECT id, pet_id, client_id FROM inpatient_admissions WHERE clinic_id = ? AND display_number = 1").get(clinicId);
  const adm2Row = db.prepare("SELECT id, pet_id, client_id FROM inpatient_admissions WHERE clinic_id = ? AND display_number = 2").get(clinicId);

  if (wardGeneral && wardIcu && adm1Row && adm2Row) {
    // Extra places: isolation box (maintenance) + ICU box 3 (free)
    db.prepare(
      `INSERT OR IGNORE INTO inpatient_places (id, clinic_id, ward_id, code, name, place_type, has_oxygen, has_heating, is_isolation, max_weight, status, operational_status, note, sort_order, created_by_account_id)
       VALUES (?, ?, ?, 'box_t3_iso', 'Изолятор Т-3', 'box', 0, 1, 1, 20, 'active', 'maintenance', 'Кварцевание и дезинфекция до 16:00', 3, ?)`,
    ).run(uid("place:t3"), clinicId, wardGeneral.id, ownerAccountId);

    // Active reservation on Бокс Т-2
    const boxT2 = db.prepare("SELECT id FROM inpatient_places WHERE clinic_id = ? AND code = 'box_t2'").get(clinicId);
    const reservePet = pets[0];
    if (boxT2 && reservePet) {
      db.prepare(
        `INSERT OR IGNORE INTO inpatient_reservations (id, clinic_id, branch_id, place_id, client_id, pet_id, starts_at, ends_at, priority, reason, status, created_by_membership_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'normal', 'Плановое наблюдение после стоматологической санации', 'active', ?)`,
      ).run(
        uid("ires:1"),
        clinicId,
        branch1,
        boxT2.id,
        reservePet.client_id,
        reservePet.id,
        new Date(Date.now() - 3600000).toISOString(),
        new Date(Date.now() + 18 * 3600000).toISOString(),
        annaMembershipId,
      );
    }

    // Additional scheduled & overdue orders/occurrences for Shift Sheet
    const ord1Id = uid("iord:1");
    const rev1Id = uid("irev:1");
    const nowMs = Date.now();
    // Upcoming infusion for adm1
    db.prepare(
      `INSERT OR IGNORE INTO inpatient_order_occurrences (id, clinic_id, admission_id, order_id, revision_id, scheduled_at, status)
       VALUES (?, ?, ?, ?, ?, ?, 'scheduled')`,
    ).run(uid("iocc:1b"), clinicId, adm1Row.id, ord1Id, rev1Id, new Date(nowMs + 2 * 3600000).toISOString());

    // Overdue analgesia order for adm2 (ICU)
    const ord2Id = uid("iord:2");
    const rev2Id = uid("irev:2");
    db.prepare(
      `INSERT OR IGNORE INTO inpatient_orders (id, clinic_id, admission_id, order_type, status, current_revision, created_by_membership_id)
       VALUES (?, ?, ?, 'medication', 'active', 1, ?)`,
    ).run(ord2Id, clinicId, adm2Row.id, doctor2.membershipId);
    db.prepare(
      `INSERT OR IGNORE INTO inpatient_order_revisions (id, clinic_id, order_id, revision, title, instructions, medication_name, dose_value, dose_unit, route, schedule_kind, schedule_json, starts_at, priority, owner_membership_id, author_membership_id)
       VALUES (?, ?, ?, 1, 'Анальгезия (Лидокаин ИПС)', 'Проверить шкалу боли перед введением', 'Лидокаин 2%', 1.2, 'мл', 'в/в', 'interval', '{"intervalMinutes":240}', ?, 'required', ?, ?)`,
    ).run(rev2Id, clinicId, ord2Id, new Date(nowMs - 4 * 3600000).toISOString(), doctor2.membershipId, doctor2.membershipId);
    db.prepare(
      `INSERT OR IGNORE INTO inpatient_order_occurrences (id, clinic_id, admission_id, order_id, revision_id, scheduled_at, status)
       VALUES (?, ?, ?, ?, ?, ?, 'scheduled')`,
    ).run(uid("iocc:2a"), clinicId, adm2Row.id, ord2Id, rev2Id, new Date(nowMs - 45 * 60000).toISOString());
    db.prepare(
      `INSERT OR IGNORE INTO inpatient_order_occurrences (id, clinic_id, admission_id, order_id, revision_id, scheduled_at, status)
       VALUES (?, ?, ?, ?, ?, ?, 'scheduled')`,
    ).run(uid("iocc:2b"), clinicId, adm2Row.id, ord2Id, rev2Id, new Date(nowMs + 3 * 3600000).toISOString());

    // Monitoring order for adm2
    const ord3Id = uid("iord:3");
    const rev3Id = uid("irev:3");
    db.prepare(
      `INSERT OR IGNORE INTO inpatient_orders (id, clinic_id, admission_id, order_type, status, current_revision, created_by_membership_id)
       VALUES (?, ?, ?, 'monitoring', 'active', 1, ?)`,
    ).run(ord3Id, clinicId, adm2Row.id, doctor2.membershipId);
    db.prepare(
      `INSERT OR IGNORE INTO inpatient_order_revisions (id, clinic_id, order_id, revision, title, instructions, schedule_kind, schedule_json, starts_at, priority, owner_membership_id, author_membership_id)
       VALUES (?, ?, ?, 1, 'Контроль АД, ЧСС и SpO₂', 'Зафиксировать показатели в карте виталов', 'interval', '{"intervalMinutes":120}', ?, 'required', ?, ?)`,
    ).run(rev3Id, clinicId, ord3Id, new Date(nowMs - 2 * 3600000).toISOString(), doctor2.membershipId, doctor2.membershipId);
    db.prepare(
      `INSERT OR IGNORE INTO inpatient_order_occurrences (id, clinic_id, admission_id, order_id, revision_id, scheduled_at, status)
       VALUES (?, ?, ?, ?, ?, ?, 'scheduled')`,
    ).run(uid("iocc:3a"), clinicId, adm2Row.id, ord3Id, rev3Id, new Date(nowMs + 45 * 60000).toISOString());

    // PRN order for adm2
    const ord4Id = uid("iord:4");
    const rev4Id = uid("irev:4");
    db.prepare(
      `INSERT OR IGNORE INTO inpatient_orders (id, clinic_id, admission_id, order_type, status, current_revision, created_by_membership_id)
       VALUES (?, ?, ?, 'medication', 'active', 1, ?)`,
    ).run(ord4Id, clinicId, adm2Row.id, doctor2.membershipId);
    db.prepare(
      `INSERT OR IGNORE INTO inpatient_order_revisions (id, clinic_id, order_id, revision, title, instructions, medication_name, dose_value, dose_unit, route, schedule_kind, schedule_json, starts_at, priority, owner_membership_id, author_membership_id)
       VALUES (?, ?, ?, 1, 'Дополнительное обезболивание при боли > 4 баллов', 'При выраженном беспокойстве или тахикардии > 140', 'Мелоксикам', 0.4, 'мл', 'п/к', 'prn', '{}', ?, 'recommended', ?, ?)`,
    ).run(rev4Id, clinicId, ord4Id, new Date(nowMs - 2 * 3600000).toISOString(), doctor2.membershipId, doctor2.membershipId);

    // Extra vitals & nutrition observations for trend table
    db.prepare(
      `INSERT OR IGNORE INTO inpatient_observations (id, clinic_id, admission_id, observation_type, measured_at, temperature, heart_rate, respiratory_rate, spo2, weight, systolic_pressure, diastolic_pressure, crt_seconds, consciousness, severity, requires_doctor, note, author_membership_id)
       VALUES (?, ?, ?, 'vitals', ?, 38.9, 156, 30, 98, 3.9, 128, 82, 1.5, 'ясное', 'normal', 0, 'Вечерний замер: диурез сохранён, слизистые розовые', ?)`,
    ).run(uid("iobs:1b"), clinicId, adm1Row.id, new Date(nowMs - 6 * 3600000).toISOString(), annaMembershipId);
    db.prepare(
      `INSERT OR IGNORE INTO inpatient_observations (id, clinic_id, admission_id, observation_type, measured_at, intake_kind, offered_amount, consumed_amount, severity, note, author_membership_id)
       VALUES (?, ?, ?, 'nutrition', ?, 'Паштет Urinary S/O', 85, 65, 'normal', 'Поела самостоятельно с хорошим аппетитом', ?)`,
    ).run(uid("iobs:1c"), clinicId, adm1Row.id, new Date(nowMs - 3 * 3600000).toISOString(), annaMembershipId);

    db.prepare(
      `INSERT OR IGNORE INTO inpatient_observations (id, clinic_id, admission_id, observation_type, measured_at, temperature, heart_rate, respiratory_rate, spo2, weight, systolic_pressure, diastolic_pressure, crt_seconds, consciousness, severity, requires_doctor, note, author_membership_id)
       VALUES (?, ?, ?, 'vitals', ?, 38.1, 118, 28, 97, 11.2, 115, 72, 2.0, 'ясное', 'important', 1, 'Умеренная болезненность в области шва, рекомендован осмотр дежурного врача', ?)`,
    ).run(uid("iobs:2b"), clinicId, adm2Row.id, new Date(nowMs - 90 * 60000).toISOString(), doctor2.membershipId);

    // Shift handover awaiting acknowledgement for adm2
    db.prepare(
      `INSERT OR IGNORE INTO inpatient_handovers (id, clinic_id, admission_id, recipient_membership_id, condition_summary, risks, changes, pending, author_membership_id)
       VALUES (?, ?, ?, ?, 'Пациент вышел из наркоза, дышит самостоятельно на кислороде 1 л/мин, слизистые розовые.', 'Контроль послеоперационной боли и АД каждые 2 часа.', 'Снижена скорость инфузии до поддерживающей.', 'Осмотр дежурного врача, плановая анальгезия и вечерний контроль ОАК.', ?)`,
    ).run(uid("ihand:1"), clinicId, adm2Row.id, annaMembershipId, doctor2.membershipId);
  }

  // 10. Seed Laboratory (provider, 4 tests + analytes, 4 orders + reports + results)
  const existingLabTests = db.prepare("SELECT COUNT(*) as c FROM laboratory_tests WHERE clinic_id = ?").get(clinicId).c;
  if (existingLabTests === 0 && medRecords.length >= 4 && appointments.length >= 4) {
    const prov1Id = uid("labprov:internal");
    const prov2Id = uid("labprov:external");
    db.prepare(
      `INSERT INTO laboratory_providers (id, clinic_id, code, name, provider_type, status, created_by_account_id)
       VALUES (?, ?, 'internal_lab', 'Собственная лаборатория «Айболит»', 'internal', 'active', ?)`,
    ).run(prov1Id, clinicId, ownerAccountId);
    db.prepare(
      `INSERT INTO laboratory_providers (id, clinic_id, code, name, provider_type, status, created_by_account_id)
       VALUES (?, ?, 'vettest_ext', 'ВетТест Диагностика', 'external', 'active', ?)`,
    ).run(prov2Id, clinicId, ownerAccountId);

    const testsDef = [
      {
        id: uid("labtest:cbc"),
        code: "cbc_blood",
        name: "Общий клинический анализ крови (ОАК)",
        discipline: "Гематология",
        specimen: "Цельная кровь (ЭДТА)",
        container: "Пробирка с фиолетовой крышкой (ЭДТА)",
        tat: 60,
        serviceId: srvByName.get("Общий клинический анализ крови (ОАК)")?.id || firstServiceId,
        analytes: [
          ["wbc", "Лейкоциты (WBC)", "10^9/л", 5.5, 16.9],
          ["rbc", "Эритроциты (RBC)", "10^12/л", 5.5, 8.5],
          ["hgb", "Гемоглобин (HGB)", "г/л", 110, 170],
          ["plt", "Тромбоциты (PLT)", "10^9/л", 175, 500],
        ],
      },
      {
        id: uid("labtest:biochem"),
        code: "biochem_ext",
        name: "Биохимический анализ крови расширенный",
        discipline: "Биохимия",
        specimen: "Сыворотка крови",
        container: "Пробирка с активатором свёртывания",
        tat: 180,
        serviceId: srvByName.get("Биохимический анализ крови расширенный")?.id || firstServiceId,
        analytes: [
          ["alt", "АЛТ (ALT)", "Ед/л", 10, 75],
          ["crea", "Креатинин", "мкмоль/л", 44, 140],
          ["urea", "Мочевина", "ммоль/л", 3.5, 9.2],
          ["glu", "Глюкоза", "ммоль/л", 3.9, 6.7],
        ],
      },
      {
        id: uid("labtest:urine"),
        code: "urinalysis",
        name: "Общий анализ мочи + осадок",
        discipline: "Общеклиническая",
        specimen: "Моча",
        container: "Стерильный контейнер 60 мл",
        tat: 90,
        serviceId: srvByName.get("Общий анализ мочи")?.id || firstServiceId,
        analytes: [
          ["ph", "Кислотность (pH)", "ед.", 5.5, 7.0],
          ["sg", "Относительная плотность", "г/л", 1.015, 1.045],
        ],
      },
      {
        id: uid("labtest:cyto"),
        code: "skin_cytology",
        name: "Цитология мазка-отпечатка",
        discipline: "Цитология",
        specimen: "Мазок на предметном стекле",
        container: "Транспортный бокс для стёкол",
        tat: 120,
        serviceId: srvByName.get("Консультация дерматолога")?.id || firstServiceId,
        analytes: [["conclusion", "Микроскопия", "", null, null]],
      },
    ];

    const insertTest = db.prepare(
      `INSERT INTO laboratory_tests (id, clinic_id, code, name, kind, discipline, specimen_type, container, turnaround_minutes, service_id, status, created_by_account_id)
       VALUES (?, ?, ?, ?, 'test', ?, ?, ?, ?, ?, 'active', ?)`,
    );
    const insertAnalyte = db.prepare(
      `INSERT INTO laboratory_test_analytes (id, clinic_id, test_id, code, name, value_type, unit, position)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    const analyteIds = new Map();
    for (const t of testsDef) {
      insertTest.run(t.id, clinicId, t.code, t.name, t.discipline, t.specimen, t.container, t.tat, t.serviceId, ownerAccountId);
      t.analytes.forEach(([acode, aname, aunit], idx) => {
        const aid = uid(`analyte:${t.code}:${acode}`);
        analyteIds.set(`${t.code}:${acode}`, aid);
        insertAnalyte.run(aid, clinicId, t.id, acode, aname, aunit ? "number" : "text", aunit, idx + 1);
      });
    }

    // 4 realistic lab orders
    const ordersSpec = [
      { idx: 0, test: testsDef[0], status: "confirmed", priority: "routine", question: "Исключить воспалительный процесс при гастрите", values: [11.2, 7.1, 138, 290] },
      { idx: 1, test: testsDef[1], status: "confirmed", priority: "urgent", question: "Предоперационный профиль почки/печень", values: [52, 118, 7.4, 5.6] },
      { idx: 2, test: testsDef[2], status: "ready", priority: "urgent", question: "Контроль осадка при цистите", values: [7.4, 1.032] },
      { idx: 3, test: testsDef[0], status: "in_progress", priority: "routine", question: "Плановый скрининг перед санацией", values: null },
    ];

    for (const spec of ordersSpec) {
      const appt = appointments[spec.idx];
      const ep = db.prepare("SELECT id FROM clinical_episodes WHERE appointment_id = ? AND clinic_id = ?").get(appt.id, clinicId);
      const mr = medRecords[spec.idx] || medRecords[0];
      if (!ep || !mr) continue;
      const orderId = uid(`laborder:${spec.idx}`);
      const otId = uid(`labot:${spec.idx}`);
      db.prepare(
        `INSERT INTO laboratory_orders (id, clinic_id, episode_id, appointment_id, medical_record_id, client_id, pet_id, provider_id, priority, clinical_question, status, idempotency_key, created_by_membership_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ordered', ?, ?, ?, ?)`,
      ).run(
        orderId, clinicId, ep.id, appt.id, mr.id, appt.canonical_client_id, appt.pet_id,
        prov1Id, spec.priority, spec.question, `seed-lab-${spec.idx}`, annaMembershipId, isoOffset(-spec.idx, 9, 0), isoOffset(-spec.idx, 9, 0),
      );
      db.prepare(
        `INSERT INTO laboratory_order_tests (id, clinic_id, order_id, test_id, test_code_snapshot, test_name_snapshot, specimen_type_snapshot, container_snapshot, turnaround_minutes_snapshot, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(otId, clinicId, orderId, spec.test.id, spec.test.code, spec.test.name, spec.test.specimen, spec.test.container, spec.test.tat, spec.status);

      if (spec.values) {
        const repId = uid(`labrep:${spec.idx}`);
        db.prepare(
          `INSERT INTO laboratory_reports (id, clinic_id, order_test_id, version, status, source, conclusion, created_by_membership_id, verified_by_membership_id, verified_at)
           VALUES (?, ?, ?, 1, ?, 'manual', ?, ?, ?, ?)`,
        ).run(
          repId, clinicId, otId, spec.status === "confirmed" ? "final" : "preliminary",
          spec.status === "confirmed" ? "Показатели в пределах референсных значений." : "Умеренное защелачивание мочи, рекомендован контроль через 7 дней.",
          annaMembershipId, spec.status === "confirmed" ? annaMembershipId : null, spec.status === "confirmed" ? isoOffset(-spec.idx, 11, 0) : null,
        );
        spec.test.analytes.forEach(([acode, aname, aunit, rLow, rHigh], ai) => {
          const val = spec.values[ai];
          const flag = rHigh !== null && val > rHigh ? "abnormal_high" : rLow !== null && val < rLow ? "abnormal_low" : "normal";
          db.prepare(
            `INSERT INTO laboratory_results (id, clinic_id, report_id, analyte_id, analyte_code_snapshot, analyte_name_snapshot, value_type_snapshot, numeric_value, unit_snapshot, reference_low, reference_high, flag)
             VALUES (?, ?, ?, ?, ?, ?, 'number', ?, ?, ?, ?, ?)`,
          ).run(uid(`labres:${spec.idx}:${ai}`), clinicId, repId, analyteIds.get(`${spec.test.code}:${acode}`), acode, aname, val, aunit, rLow, rHigh, flag);
        });
      }
    }
  }

  // 11. Seed Vaccinations (4 vaccines, 6 records, 2 reminders)
  const existingVaccines = db.prepare("SELECT COUNT(*) as c FROM vaccine_catalog WHERE clinic_id = ?").get(clinicId).c;
  if (existingVaccines === 0 && pets.length >= 6) {
    const vacSrvDog = srvByName.get("Вакцинация комплексная (Nobivac)")?.id || firstServiceId;
    const vacSrvCat = srvByName.get("Вакцинация кошек (Tricat Trio)")?.id || firstServiceId;
    const insertVac = db.prepare(
      `INSERT INTO vaccine_catalog (clinic_id, name, manufacturer, species, disease, default_scheme, default_interval_days, service_id, status, created_by_account_id)
       VALUES (?, ?, ?, ?, ?, ?, 365, ?, 'active', ?)`,
    );
    const v1 = Number(insertVac.run(clinicId, "Nobivac DHPPi + RL", "MSD Animal Health", "dog", "Чума, парвовирус, гепатит, бешенство", "Ежегодно", vacSrvDog, ownerAccountId).lastInsertRowid);
    const v2 = Number(insertVac.run(clinicId, "Nobivac Tricat Trio", "MSD Animal Health", "cat", "Панлейкопения, ринотрахеит, калицивироз", "Ежегодно", vacSrvCat, ownerAccountId).lastInsertRowid);
    const v3 = Number(insertVac.run(clinicId, "Eurican DHPPI2-LR", "Boehringer Ingelheim", "dog", "Комплексная + бешенство", "Ежегодно", vacSrvDog, ownerAccountId).lastInsertRowid);
    const v4 = Number(insertVac.run(clinicId, "Пуревакс RCPCh", "Boehringer Ingelheim", "cat", "Вирусные инфекции кошек", "Ежегодно", vacSrvCat, ownerAccountId).lastInsertRowid);

    const insertRec = db.prepare(
      `INSERT INTO vaccination_records (clinic_id, vaccine_id, pet_id, client_id, doctor_membership_id, administered_at, batch_number, expires_at, dose, administration_route, scheme, next_due_at, notes, created_by_account_id, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, '2028-06-30', '1 доза (1 мл)', 'п/к', 'Ежегодная ревакцинация', ?, ?, ?, 'active')`,
    );
    const insertRem = db.prepare(
      `INSERT INTO vaccination_reminders (clinic_id, vaccination_id, pet_id, remind_at, status)
       VALUES (?, ?, ?, ?, 'planned')`,
    );

    const vacSpecs = [
      { petIdx: 0, vacId: v2, docId: annaMembershipId, daysAgo: 350, nextInDays: 15, batch: "NT-2025-812", remind: true },
      { petIdx: 1, vacId: v1, docId: doctor2.membershipId, daysAgo: 340, nextInDays: 25, batch: "NV-2025-409", remind: true },
      { petIdx: 2, vacId: v4, docId: annaMembershipId, daysAgo: 120, nextInDays: 245, batch: "PR-2026-118", remind: false },
      { petIdx: 3, vacId: v3, docId: doctor3.membershipId, daysAgo: 60, nextInDays: 305, batch: "EU-2026-225", remind: false },
      { petIdx: 4, vacId: v1, docId: doctor2.membershipId, daysAgo: 4, nextInDays: 361, batch: "NV-2026-041", remind: false },
      { petIdx: 5, vacId: v2, docId: doctor3.membershipId, daysAgo: 15, nextInDays: 350, batch: "NT-2026-304", remind: false },
    ];
    for (const vs of vacSpecs) {
      const pet = pets[vs.petIdx];
      const recRes = insertRec.run(
        clinicId, vs.vacId, pet.id, pet.client_id, vs.docId,
        isoOffset(-vs.daysAgo, 10, 0), vs.batch, dateOffset(vs.nextInDays),
        "Перенесено без осложнений", ownerAccountId,
      );
      if (vs.remind) {
        insertRem.run(clinicId, Number(recRes.lastInsertRowid), pet.id, dateOffset(Math.max(1, vs.nextInDays - 7)));
      }
    }
  }

  // 12. Seed Diagnosis Catalog (10) & Clinical Protocols (3)
  const existingDiag = db.prepare("SELECT COUNT(*) as c FROM diagnosis_catalog WHERE clinic_id = ?").get(clinicId).c;
  if (existingDiag === 0) {
    const diagnoses = [
      ["gastritis_acute", "Острый гастрит", ["гастрит", "рвота"], ["dog", "cat"]],
      ["feline_ic", "Идиопатический цистит кошек (ИЦК)", ["цистит", "уроцистит"], ["cat"]],
      ["otitis_ext", "Наружный отит", ["отит", "воспаление уха"], ["dog", "cat"]],
      ["dental_tartar", "Зубной камень и гингивит", ["зубной камень", "гингивит"], ["dog", "cat"]],
      ["allergic_derm", "Аллергический дерматит", ["дерматит", "аллергия", "зуд"], ["dog", "cat"]],
      ["ckd_stage2", "Хроническая болезнь почек (ХБП II ст.)", ["хбп", "почечная недостаточность"], ["cat", "dog"]],
      ["pancreatitis", "Острый панкреатит", ["панкреатит"], ["dog", "cat"]],
      ["ligament_sprain", "Растяжение связок конечности", ["хромота", "растяжение"], ["dog"]],
      ["uri_feline", "Респираторная инфекция верхних дыхательных путей", ["ринотрахеит", "калицивироз"], ["cat"]],
      ["healthy_check", "Клинически здоров (профилактический осмотр)", ["здоров", "вакцинация"], ["all"]],
    ];
    const insertDiag = db.prepare(
      `INSERT INTO diagnosis_catalog (id, clinic_id, code, label, synonyms_json, species_scope_json, status, created_by_account_id, updated_by_account_id)
       VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
    );
    for (const [code, label, syn, species] of diagnoses) {
      insertDiag.run(uid(`diag:${code}`), clinicId, code, label, JSON.stringify(syn), JSON.stringify(species), ownerAccountId, ownerAccountId);
    }
  }

  const existingProto = db.prepare("SELECT COUNT(*) as c FROM clinical_protocol_definitions WHERE clinic_id = ?").get(clinicId).c;
  if (existingProto === 0) {
    const protocols = [
      {
        code: "proto_gastritis",
        label: "Острый гастрит — базовый протокол",
        problem: "Рвота и снижение аппетита у собак и кошек",
        species: ["dog", "cat"],
        steps: [
          { title: "Оценка гидратации и температуры", kind: "examination" },
          { title: "ОАК и биохимия крови", kind: "lab" },
          { title: "Гастропротекторная терапия и диета GI", kind: "treatment" },
        ],
      },
      {
        code: "proto_vaccination",
        label: "Плановая вакцинация",
        problem: "Ежегодная иммунизация собак и кошек",
        species: ["dog", "cat"],
        steps: [
          { title: "Термометрия и аускультация", kind: "examination" },
          { title: "Проверка дегельминтизации", kind: "checklist" },
          { title: "Введение вакцины и запись в паспорт", kind: "procedure" },
        ],
      },
      {
        code: "proto_dental",
        label: "Санация ротовой полости",
        problem: "Зубной камень, гингивит, пародонтит",
        species: ["dog", "cat"],
        steps: [
          { title: "Предоперационное ЭхоКГ и анализы крови", kind: "lab" },
          { title: "Ультразвуковая чистка и полировка", kind: "procedure" },
          { title: "Послеоперационная антисептическая обработка", kind: "treatment" },
        ],
      },
    ];
    for (const p of protocols) {
      const pid = uid(`proto:${p.code}`);
      const vid = uid(`protov:${p.code}:1`);
      db.prepare(
        `INSERT INTO clinical_protocol_definitions (id, clinic_id, code, label, problem, status, current_version_id, created_by_account_id, updated_by_account_id)
         VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
      ).run(pid, clinicId, p.code, p.label, p.problem, vid, ownerAccountId, ownerAccountId);
      db.prepare(
        `INSERT INTO clinical_protocol_versions (id, clinic_id, protocol_id, version_number, label_snapshot, problem_snapshot, species_scope_json, context_terms_json, steps_json, published_by_account_id)
         VALUES (?, ?, ?, 1, ?, ?, ?, '[]', ?, ?)`,
      ).run(vid, clinicId, pid, p.label, p.problem, JSON.stringify(p.species), JSON.stringify(p.steps), ownerAccountId);
    }
  }

  // 13. Seed Payroll (rates, commission rules, 1 approved payroll run)
  const existingPayroll = db.prepare("SELECT COUNT(*) as c FROM payroll_rate_versions WHERE clinic_id = ?").get(clinicId).c;
  if (existingPayroll === 0) {
    const periodStart = `${dateOffset(-29)}T00:00:00.000Z`;
    const periodEnd = `${dateOffset(0)}T23:59:59.000Z`;
    const staffPayroll = [
      { memId: annaMembershipId, name: "Анна Смирнова", shiftRate: 450000, hourlyRate: 60000, commBps: 2000, shifts: 12, commMinor: 384000 },
      { memId: doctor2.membershipId, name: doctor2.name, shiftRate: 420000, hourlyRate: 55000, commBps: 1800, shifts: 10, commMinor: 295000 },
      { memId: doctor3.membershipId, name: doctor3.name, shiftRate: 400000, hourlyRate: 52000, commBps: 1500, shifts: 9, commMinor: 218000 },
      { memId: registrar.membershipId, name: registrar.name, shiftRate: 280000, hourlyRate: 35000, commBps: 0, shifts: 14, commMinor: 0 },
      { memId: accountant.membershipId, name: accountant.name, shiftRate: 320000, hourlyRate: 40000, commBps: 0, shifts: 12, commMinor: 0 },
    ];
    for (const sp of staffPayroll) {
      db.prepare(
        `INSERT INTO payroll_rate_versions (id, clinic_id, membership_id, version, effective_from, hourly_rate_minor, shift_rate_minor, created_by_membership_id)
         VALUES (?, ?, ?, 1, ?, ?, ?, ?)`,
      ).run(uid(`prate:${sp.memId}`), clinicId, sp.memId, periodStart, sp.hourlyRate, sp.shiftRate, ownerMembershipId);
      if (sp.commBps > 0) {
        db.prepare(
          `INSERT INTO payroll_commission_rule_versions (id, clinic_id, membership_id, version, basis, selector_type, selector_value, rate_bps, effective_from, created_by_membership_id)
           VALUES (?, ?, ?, 1, 'service', 'all', '', ?, ?, ?)`,
        ).run(uid(`pcomm:${sp.memId}`), clinicId, sp.memId, sp.commBps, periodStart, ownerMembershipId);
      }
    }

    const runId = uid("prun:current");
    let totalMinor = 0;
    const empSummary = staffPayroll.map((sp) => {
      const shiftMinor = sp.shiftRate * sp.shifts;
      const subtotalMinor = shiftMinor + sp.commMinor;
      totalMinor += subtotalMinor;
      return { ...sp, shiftMinor, subtotalMinor };
    });
    const snapshot = JSON.stringify({ periodStart, periodEnd, employees: empSummary.length, totalMinor });
    const snapshotHash = crypto.createHash("sha256").update(snapshot).digest("hex");

    db.prepare(
      `INSERT INTO payroll_runs (id, clinic_id, period_start, period_end, status, snapshot_json, snapshot_hash, total_minor, created_by_membership_id, approved_by_membership_id, approved_at)
       VALUES (?, ?, ?, ?, 'approved', ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
    ).run(runId, clinicId, periodStart, periodEnd, snapshot, snapshotHash, totalMinor, ownerMembershipId, ownerMembershipId);

    for (const emp of empSummary) {
      db.prepare(
        `INSERT INTO payroll_run_employees (id, clinic_id, run_id, membership_id, employee_name_snapshot, shift_minor, commission_minor, subtotal_minor, detail_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        uid(`prunemp:${emp.memId}`), clinicId, runId, emp.memId, emp.name,
        emp.shiftMinor, emp.commMinor, emp.subtotalMinor,
        JSON.stringify({ shifts: emp.shifts, ratePerShiftMinor: emp.shiftRate, commissionRateBps: emp.commBps }),
      );
    }
  }

  // 14. Clean up demo_* codes and DEMO-* batch numbers in inventory
  const inventoryRenames = [
    ["demo_nobivac_dhppi", "nobivac_dhppi", "NV-2026-041"],
    ["demo_syringe_5ml", "syringe_5ml", "SH-2026-108"],
    ["demo_catheter_22g", "catheter_22g", "KT-2026-022"],
    ["demo_recovery_food", "recovery_food", "RC-2026-089"],
    ["demo_gloves_m", "gloves_m", "GL-2026-310"],
    ["demo_glucose_strips", "glucose_strips", "GS-2026-014"],
  ];
  for (const [oldCode, newCode, batchNum] of inventoryRenames) {
    const item = db.prepare("SELECT id FROM inventory_items WHERE clinic_id = ? AND code = ?").get(clinicId, oldCode);
    if (item) {
      db.prepare("UPDATE inventory_items SET code = ? WHERE id = ?").run(newCode, item.id);
      db.prepare("UPDATE inventory_batches SET batch_number = ? WHERE item_id = ? AND batch_number LIKE 'DEMO-%'").run(batchNum, item.id);
    }
  }

  // 15. Clean up QA task and seed realistic clinic tasks
  db.prepare(
    `UPDATE clinic_tasks
     SET title = 'Подтвердить запись Марии Орловой на вакцинацию',
         description = 'Связаться с клиентом, напомнить принести ветпаспорт Барсика.',
         priority = 'high',
         status = 'new',
         assignee_membership_id = ?,
         client_id = 1,
         pet_id = 1,
         due_at = ?
     WHERE clinic_id = ? AND title LIKE 'QA %'`,
  ).run(registrar.membershipId, isoOffset(-1, 14, 0), clinicId);

  const taskCount = db.prepare("SELECT COUNT(*) as c FROM clinic_tasks WHERE clinic_id = ?").get(clinicId).c;
  if (taskCount < 3) {
    db.prepare(
      `INSERT INTO clinic_tasks (clinic_id, task_type, title, description, priority, status, assignee_membership_id, due_at, client_id, pet_id, created_by_account_id)
       VALUES (?, 'call', 'Сообщить результаты анализа мочи Елене Волковой', 'Передать рекомендации врача Анны Смирновой по диете Urinary.', 'normal', 'in_progress', ?, ?, 3, 3, ?)`,
    ).run(clinicId, annaMembershipId, isoOffset(0, 15, 0), ownerAccountId);
    db.prepare(
      `INSERT INTO clinic_tasks (clinic_id, task_type, title, description, priority, status, assignee_membership_id, due_at, created_by_account_id)
       VALUES (?, 'task', 'Заказать вакцины Nobivac DHPPi и катетеры 22G', 'Остаток ниже минимального порога в филиалах Центр и Север.', 'high', 'new', ?, ?, ?)`,
    ).run(clinicId, registrar.membershipId, isoOffset(1, 10, 0), ownerAccountId);
  }

  // Close any stale open cash shifts from prior tests so billing shift workflows start clean
  db.prepare(
    "UPDATE clinic_cash_shifts SET status = 'closed', closing_balance = COALESCE(closing_balance, opening_balance), closed_at = COALESCE(closed_at, CURRENT_TIMESTAMP) WHERE clinic_id = ? AND status = 'open'",
  ).run(clinicId);

  db.exec("COMMIT");

  // Summary report
  const summary = {
    clinic: db.prepare("SELECT name FROM clinics WHERE id = ?").get(clinicId)?.name,
    staff: db.prepare("SELECT a.email, a.name, cr.code as role FROM memberships m JOIN accounts a ON a.id = m.account_id LEFT JOIN membership_role_assignments mra ON mra.membership_id = m.id LEFT JOIN clinic_roles cr ON cr.id = mra.role_id WHERE m.clinic_id = ? AND m.role != 'client'").all(clinicId),
    services: db.prepare("SELECT COUNT(*) c FROM clinic_services WHERE clinic_id = ?").get(clinicId).c,
    invoiceItems: db.prepare("SELECT COUNT(*) c FROM clinic_invoice_items").get().c,
    financeOps: db.prepare("SELECT COUNT(*) c, COALESCE(SUM(amount),0) total FROM clinic_finance_operations WHERE clinic_id = ?").get(clinicId),
    encounterLines: db.prepare("SELECT COUNT(*) c FROM encounter_order_lines WHERE clinic_id = ?").get(clinicId).c,
    shifts: db.prepare("SELECT COUNT(*) c FROM doctor_schedule_intervals WHERE clinic_id = ?").get(clinicId).c,
    medicalRecords: db.prepare("SELECT COUNT(*) c FROM medical_records WHERE clinic_id = ?").get(clinicId).c,
    inpatientAdmissions: db.prepare("SELECT COUNT(*) c FROM inpatient_admissions WHERE clinic_id = ?").get(clinicId).c,
    labOrders: db.prepare("SELECT COUNT(*) c FROM laboratory_orders WHERE clinic_id = ?").get(clinicId).c,
    vaccinations: db.prepare("SELECT COUNT(*) c FROM vaccination_records WHERE clinic_id = ?").get(clinicId).c,
    payrollRuns: db.prepare("SELECT COUNT(*) c FROM payroll_runs WHERE clinic_id = ?").get(clinicId).c,
    diagnoses: db.prepare("SELECT COUNT(*) c FROM diagnosis_catalog WHERE clinic_id = ?").get(clinicId).c,
    protocols: db.prepare("SELECT COUNT(*) c FROM clinical_protocol_definitions WHERE clinic_id = ?").get(clinicId).c,
  };
  console.log("[OK] Rich demo seed completed:", JSON.stringify(summary, null, 2));
} catch (err) {
  try { db.exec("ROLLBACK"); } catch {}
  console.error("[ERROR] Rich demo seed failed:", err);
  process.exit(1);
} finally {
  db.close();
}
