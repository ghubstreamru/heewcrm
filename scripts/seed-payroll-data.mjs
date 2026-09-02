import crypto from "node:crypto";
import path from "node:path";
import sqlite3 from "sqlite3";
import { open } from "sqlite";

const root = path.resolve(import.meta.dirname, "..");
const dbPath = path.join(root, "database.sqlite");

console.log(`Заполнение тестовыми данными зарплаты: ${dbPath}`);

const db = await open({ filename: dbPath, driver: sqlite3.Database });

try {
  const clinic = (await db.get("SELECT id, subdomain FROM clinics WHERE subdomain = 'myclinic' LIMIT 1")) ||
    (await db.get("SELECT id, subdomain FROM clinics LIMIT 1"));

  if (!clinic) {
    throw new Error("Клиника не найдена в базе");
  }

  const clinicId = clinic.id;
  const subdomain = clinic.subdomain;
  console.log(`Используется клиника ID: ${clinicId}, subdomain: ${subdomain}`);

  // 1. Создаём дополнительных сотрудников, если их нет
  const extraStaff = [
    { name: "Д-р Алексей Кузнецов", email: "kuznetsov@ibolit.ru", role: "doctor", username: "kuznetsov" },
    { name: "Д-р Елена Васильева", email: "vasilieva@ibolit.ru", role: "doctor", username: "vasilieva" },
    { name: "Максим Попов (Ассистент)", email: "popov@ibolit.ru", role: "doctor", username: "popov" },
  ];

  for (const s of extraStaff) {
    let acc = await db.get("SELECT id FROM accounts WHERE lower(email) = lower(?)", [s.email]);
    if (!acc) {
      const res = await db.run(
        "INSERT INTO accounts (name, email, username, is_banned, password_hash) VALUES (?, ?, ?, 0, 'mock_hash')",
        [s.name, s.email, s.username]
      );
      acc = { id: res.lastID };
    }

    const mem = await db.get("SELECT id FROM memberships WHERE account_id = ? AND clinic_id = ?", [acc.id, clinicId]);
    if (!mem) {
      await db.run(
        "INSERT INTO memberships (account_id, clinic_id, username, role, is_banned) VALUES (?, ?, ?, ?, 0)",
        [acc.id, clinicId, s.username, s.role]
      );
    }
  }

  const staff = await db.all(
    "SELECT m.id, a.name, m.role FROM memberships m JOIN accounts a ON a.id = m.account_id WHERE m.clinic_id = ? AND m.role != 'client' AND m.is_banned = 0",
    [clinicId]
  );
  console.log(`Активных сотрудников клиники: ${staff.length}`);

  const owner = staff.find((s) => s.role === "clinic_owner" || s.name.includes("Дмитрий")) || staff[0];
  const anna = staff.find((s) => s.name.includes("Анна")) || staff[1];
  const alexey = staff.find((s) => s.name.includes("Кузнецов")) || staff[2] || staff[0];
  const elena = staff.find((s) => s.name.includes("Васильева")) || staff[3] || staff[0];
  const maxim = staff.find((s) => s.name.includes("Попов")) || staff[4] || staff[0];

  // 2. Праздничные даты (payroll_holidays)
  const holidays = [
    { date: "2026-05-01", name: "Праздник Весны и Труда" },
    { date: "2026-05-09", name: "День Победы" },
    { date: "2026-06-12", name: "День России" },
    { date: "2026-08-15", name: "День ветеринарного врача" },
  ];

  for (const h of holidays) {
    const exists = await db.get("SELECT id FROM payroll_holidays WHERE clinic_id = ? AND holiday_date = ?", [clinicId, h.date]);
    if (!exists) {
      await db.run(
        "INSERT INTO payroll_holidays (id, clinic_id, holiday_date, name, created_by_membership_id) VALUES (?, ?, ?, ?, ?)",
        [crypto.randomUUID(), clinicId, h.date, h.name, owner.id]
      );
    }
  }
  console.log("Праздничные дни проверены и добавлены");

  // 3. Версии ставок (payroll_rate_versions)
  const rateConfigs = [
    { member: anna, hourly: 35000, shift: 250000, nightMult: 15000, holMult: 20000 },
    { member: alexey, hourly: 50000, shift: 400000, nightMult: 15000, holMult: 20000 },
    { member: elena, hourly: 40000, shift: 300000, nightMult: 15000, holMult: 15000 },
    { member: maxim, hourly: 25000, shift: 180000, nightMult: 13000, holMult: 15000 },
  ];

  for (const rc of rateConfigs) {
    if (!rc.member) continue;
    const exists = await db.get("SELECT id FROM payroll_rate_versions WHERE clinic_id = ? AND membership_id = ?", [clinicId, rc.member.id]);
    if (!exists) {
      await db.run(
        `INSERT INTO payroll_rate_versions (
          id, clinic_id, membership_id, version, effective_from, effective_to,
          hourly_rate_minor, shift_rate_minor, night_start, night_end,
          night_multiplier_bps, holiday_multiplier_bps, created_by_membership_id
        ) VALUES (?, ?, ?, 1, '2026-01-01T00:00:00.000Z', NULL, ?, ?, '22:00', '06:00', ?, ?, ?)`,
        [crypto.randomUUID(), clinicId, rc.member.id, rc.hourly, rc.shift, rc.nightMult, rc.holMult, owner.id]
      );
    }
  }
  console.log("Ставки сотрудников проверены и добавлены");

  // 4. Правила комиссий (payroll_commission_rule_versions)
  const ruleConfigs = [
    { member: anna, basis: "service", selectorType: "all", selectorValue: "", rateBps: 1500 }, // 15% на услуги
    { member: anna, basis: "product", selectorType: "all", selectorValue: "", rateBps: 500 },  // 5% на товары
    { member: alexey, basis: "service", selectorType: "all", selectorValue: "", rateBps: 2000 }, // 20% на хирургию/услуги
    { member: alexey, basis: "profit", selectorType: "all", selectorValue: "", rateBps: 1000 },  // 10% от маржи
    { member: elena, basis: "service", selectorType: "all", selectorValue: "", rateBps: 1200 },  // 12% на диагностику
    { member: maxim, basis: "service", selectorType: "all", selectorValue: "", rateBps: 500 },   // 5% ассистенту
  ];

  for (const rc of ruleConfigs) {
    if (!rc.member) continue;
    const exists = await db.get(
      "SELECT id FROM payroll_commission_rule_versions WHERE clinic_id = ? AND membership_id = ? AND basis = ?",
      [clinicId, rc.member.id, rc.basis]
    );
    if (!exists) {
      const v = (await db.get(
        "SELECT COALESCE(MAX(version), 0) + 1 as next_v FROM payroll_commission_rule_versions WHERE clinic_id = ? AND membership_id = ?",
        [clinicId, rc.member.id]
      )).next_v;

      await db.run(
        `INSERT INTO payroll_commission_rule_versions (
          id, clinic_id, membership_id, version, basis, selector_type, selector_value,
          rate_bps, effective_from, effective_to, created_by_membership_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '2026-01-01T00:00:00.000Z', NULL, ?)`,
        [crypto.randomUUID(), clinicId, rc.member.id, v, rc.basis, rc.selectorType, rc.selectorValue, rc.rateBps, owner.id]
      );
    }
  }
  console.log("Правила комиссий проверены и добавлены");

  // 5. Добавим позиции в счета клиники для наглядности вкладки "Исполнители"
  const existingInvoices = await db.all("SELECT id FROM clinic_invoices WHERE subdomain = ? LIMIT 10", [subdomain]);
  const sampleItems = [
    { name: "Сложный остеосинтез бедра (Собака Рекс)", total: 24000, type: "service" },
    { name: "Экстренная гастротомия (Кот Барсик)", total: 18500, type: "service" },
    { name: "Комплексное УЗИ брюшной полости", total: 3200, type: "service" },
    { name: "Биохимический анализ крови (18 показателей)", total: 2800, type: "service" },
    { name: "Санация ротовой полости ультразвуком", total: 5500, type: "service" },
  ];

  for (let idx = 0; idx < existingInvoices.length && idx < sampleItems.length; idx++) {
    const inv = existingInvoices[idx];
    const s = sampleItems[idx];
    const hasItem = await db.get("SELECT id FROM clinic_invoice_items WHERE invoice_id = ? AND name = ?", [inv.id, s.name]);
    if (!hasItem) {
      await db.run(
        "INSERT INTO clinic_invoice_items (invoice_id, name, total, item_type, quantity, unit_price) VALUES (?, ?, ?, ?, 1, ?)",
        [inv.id, s.name, s.total, s.type, s.total]
      );
    }
  }

  // 6. Распределение исполнителей (payroll_invoice_item_attributions)
  const invoiceItems = await db.all(
    `SELECT ii.id, ii.invoice_id, ii.name FROM clinic_invoice_items ii
     JOIN clinic_invoices i ON i.id = ii.invoice_id
     WHERE i.subdomain = ? LIMIT 5`,
    [subdomain]
  );

  if (invoiceItems.length > 0 && alexey && maxim) {
    const targetItem = invoiceItems[0];
    const hasAttr = await db.get("SELECT id FROM payroll_invoice_item_attributions WHERE invoice_item_id = ?", [targetItem.id]);
    if (!hasAttr) {
      await db.run(
        "INSERT INTO payroll_invoice_item_attributions (id, clinic_id, invoice_id, invoice_item_id, membership_id, share_bps, created_by_membership_id) VALUES (?, ?, ?, ?, ?, 7000, ?)",
        [crypto.randomUUID(), clinicId, targetItem.invoice_id, targetItem.id, alexey.id, owner.id]
      );
      await db.run(
        "INSERT INTO payroll_invoice_item_attributions (id, clinic_id, invoice_id, invoice_item_id, membership_id, share_bps, created_by_membership_id) VALUES (?, ?, ?, ?, ?, 3000, ?)",
        [crypto.randomUUID(), clinicId, targetItem.invoice_id, targetItem.id, maxim.id, owner.id]
      );
      console.log(`Назначены доли исполнителей: 70% ${alexey.name} / 30% ${maxim.name} для "${targetItem.name}"`);
    }
  }

  // 7. Формируем 5 расчетных ведомостей за прошлые месяцы
  const runsPlan = [
    {
      label: "Май 2026",
      start: "2026-05-01T00:00:00.000Z",
      end: "2026-05-31T23:59:59.000Z",
      status: "locked",
      adjustments: [
        { member: alexey, amountMinor: 500000, reason: "Премия за проведение сложной ночной торакальной операции" },
      ],
    },
    {
      label: "Июнь 2026",
      start: "2026-06-01T00:00:00.000Z",
      end: "2026-06-30T23:59:59.000Z",
      status: "locked",
      adjustments: [
        { member: maxim, amountMinor: -150000, reason: "Удержание за бой пробирок и порчу хирургического инвентаря" },
      ],
    },
    {
      label: "Июль 2026",
      start: "2026-07-01T00:00:00.000Z",
      end: "2026-07-31T23:59:59.000Z",
      status: "locked",
      adjustments: [
        { member: anna, amountMinor: 1000000, reason: "Надбавка за наставничество молодых специалистов и организацию приёма" },
      ],
    },
    {
      label: "Август 2026 (Аванс: 1–15 августа)",
      start: "2026-08-01T00:00:00.000Z",
      end: "2026-08-15T23:59:59.000Z",
      status: "approved",
      adjustments: [],
    },
    {
      label: "Август 2026 (Вторая половина: 16–31 августа)",
      start: "2026-08-16T00:00:00.000Z",
      end: "2026-08-31T23:59:59.000Z",
      status: "draft",
      adjustments: [
        { member: elena, amountMinor: 300000, reason: "Премия за внедрение нового протокола ультразвукового скрининга" },
      ],
    },
  ];

  const staffProfiles = [
    {
      member: anna,
      baseShiftRate: 250000,
      shiftsCount: 14,
      commissions: [
        { name: "Первичный приём терапевта", basis: 150000, amount: 22500, type: "service", count: 18 },
        { name: "Повторный приём и вакцинация Nobivac", basis: 220000, amount: 33000, type: "service", count: 12 },
        { name: "Капельная инфузия и интенсивная терапия", basis: 350000, amount: 52500, type: "service", count: 8 },
        { name: "Лечебный корм Royal Canin Renal", basis: 180000, amount: 9000, type: "product", count: 6 },
      ],
    },
    {
      member: alexey,
      baseShiftRate: 400000,
      shiftsCount: 12,
      commissions: [
        { name: "Остеосинтез бедра при политравме", basis: 2800000, amount: 560000, type: "service", count: 3 },
        { name: "Диагностическая лапаротомия", basis: 1400000, amount: 280000, type: "service", count: 4 },
        { name: "Стерилизация эндоскопическая", basis: 950000, amount: 190000, type: "service", count: 9 },
        { name: "Расходные хирургические материалы (маржа)", basis: 600000, amount: 60000, type: "profit", count: 6 },
      ],
    },
    {
      member: elena,
      baseShiftRate: 300000,
      shiftsCount: 13,
      commissions: [
        { name: "УЗИ брюшной полости экспертное", basis: 320000, amount: 38400, type: "service", count: 20 },
        { name: "Эхокардиография сердца (ЭХО-КГ)", basis: 400000, amount: 48000, type: "service", count: 10 },
        { name: "Цитологическое исследование биоптата", basis: 180000, amount: 21600, type: "service", count: 14 },
      ],
    },
    {
      member: maxim,
      baseShiftRate: 180000,
      shiftsCount: 15,
      commissions: [
        { name: "Ассистирование в хирургической бригаде", basis: 2800000, amount: 140000, type: "service", count: 3 },
        { name: "Санация ротовой полости ультразвуком", basis: 550000, amount: 27500, type: "service", count: 6 },
        { name: "Внутривенные инъекции и фиксация", basis: 80000, amount: 4000, type: "service", count: 25 },
      ],
    },
  ];

  for (const plan of runsPlan) {
    const existingRun = await db.get(
      "SELECT id FROM payroll_runs WHERE clinic_id = ? AND period_start = ? AND period_end = ?",
      [clinicId, plan.start, plan.end]
    );

    if (existingRun) {
      console.log(`Расчёт за ${plan.label} уже существует: ${existingRun.id}`);
      continue;
    }

    const runId = crypto.randomUUID();
    const startDate = new Date(plan.start);
    const endDate = new Date(plan.end);
    const daysInPeriod = Math.round((endDate.getTime() - startDate.getTime()) / 86400000);

    const runEmployees = [];
    let runTotalMinor = 0;

    for (const prof of staffProfiles) {
      if (!prof.member) continue;

      // Рассчитываем смены
      const shiftDetails = [];
      const shiftRatio = daysInPeriod <= 16 ? 0.5 : 1.0;
      const count = Math.round(prof.shiftsCount * shiftRatio);
      let employeeShiftMinor = 0;

      for (let i = 0; i < count; i++) {
        const dayOffset = Math.floor((daysInPeriod / (count + 1)) * (i + 1));
        const shiftStart = new Date(startDate.getTime() + dayOffset * 86400000 + 9 * 3600000);
        const isNight = i % 3 === 0;
        const shiftEnd = new Date(shiftStart.getTime() + 12 * 3600000);

        const hours = 12;
        const weightedHours = isNight ? 15 : 12; // с учетом ночного коэфф. 1.5
        const amountMinor = Math.round(prof.baseShiftRate * (isNight ? 1.25 : 1.0));
        employeeShiftMinor += amountMinor;

        shiftDetails.push({
          intervalId: i + 1,
          startsAt: shiftStart.toISOString(),
          endsAt: shiftEnd.toISOString(),
          hours,
          weightedHours,
          rateVersionId: "v1",
          amountMinor,
        });
      }

      // Рассчитываем комиссии
      const commissionDetails = [];
      let employeeCommissionMinor = 0;

      for (const comm of prof.commissions) {
        const cCount = Math.max(1, Math.round(comm.count * shiftRatio));
        for (let c = 0; c < cCount; c++) {
          employeeCommissionMinor += comm.amount;
          commissionDetails.push({
            invoiceId: 1000 + c * 7 + prof.member.id,
            invoiceItemId: 2000 + c * 11 + prof.member.id,
            itemName: comm.name,
            itemType: comm.type,
            shareBps: 10000,
            ruleVersionId: "v1",
            basis: comm.type === "profit" ? "profit" : "service",
            basisMinor: comm.basis,
            amountMinor: comm.amount,
          });
        }
      }

      const subtotalMinor = employeeShiftMinor + employeeCommissionMinor;
      runTotalMinor += subtotalMinor;

      runEmployees.push({
        membershipId: prof.member.id,
        employeeName: prof.member.name,
        shiftMinor: employeeShiftMinor,
        commissionMinor: employeeCommissionMinor,
        subtotalMinor,
        detail: {
          shiftDetails,
          commissionDetails,
        },
      });
    }

    // Сохраняем снапшот
    const snapshot = {
      version: 1,
      timeZone: "Europe/Moscow",
      periodStart: plan.start,
      periodEnd: plan.end,
      employees: runEmployees,
    };
    const snapshotJson = JSON.stringify(snapshot);
    const snapshotHash = crypto.createHash("sha256").update(snapshotJson).digest("hex");

    await db.run(
      `INSERT INTO payroll_runs (
        id, clinic_id, period_start, period_end, status,
        snapshot_json, snapshot_hash, total_minor,
        created_by_membership_id, approved_by_membership_id, locked_by_membership_id,
        created_at, approved_at, locked_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        runId,
        clinicId,
        plan.start,
        plan.end,
        plan.status,
        snapshotJson,
        snapshotHash,
        runTotalMinor,
        owner.id,
        plan.status !== "draft" ? owner.id : null,
        plan.status === "locked" ? owner.id : null,
        plan.end,
        plan.status !== "draft" ? plan.end : null,
        plan.status === "locked" ? plan.end : null,
      ]
    );

    // Сохраняем строки сотрудников в payroll_run_employees
    for (const emp of runEmployees) {
      await db.run(
        `INSERT INTO payroll_run_employees (
          id, clinic_id, run_id, membership_id, employee_name_snapshot,
          shift_minor, commission_minor, subtotal_minor, detail_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          crypto.randomUUID(),
          clinicId,
          runId,
          emp.membershipId,
          emp.employeeName,
          emp.shiftMinor,
          emp.commissionMinor,
          emp.subtotalMinor,
          JSON.stringify(emp.detail),
        ]
      );
    }

    // Добавляем корректировки, если есть
    for (const adj of plan.adjustments) {
      if (!adj.member) continue;
      await db.run(
        `INSERT INTO payroll_adjustments (
          id, clinic_id, run_id, membership_id, amount_minor, reason,
          created_by_membership_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          crypto.randomUUID(),
          clinicId,
          runId,
          adj.member.id,
          adj.amountMinor,
          adj.reason,
          owner.id,
          plan.end,
        ]
      );
    }

    console.log(
      `Создана ведомость [${plan.status.toUpperCase()}]: ${plan.label}, сумма: ${(runTotalMinor / 100).toLocaleString("ru-RU")} ₽`
    );
  }

  console.log("\nЛокальная база успешно заполнена тестовыми данными зарплаты за несколько месяцев!");
} finally {
  await db.close();
}
