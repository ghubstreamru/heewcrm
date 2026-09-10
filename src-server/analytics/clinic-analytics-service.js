export function createClinicAnalyticsService({ db }) {
  function round(val, decimals = 1) {
    if (typeof val !== "number" || Number.isNaN(val)) return 0;
    const factor = Math.pow(10, decimals);
    return Math.round(val * factor) / factor;
  }

  function calcDelta(current, previous) {
    const diff = round(current - previous, 2);
    if (!previous || previous === 0) {
      return { diff, percent: current > 0 ? 100 : 0, trend: current > 0 ? "up" : current < 0 ? "down" : "neutral" };
    }
    const percent = round(((current - previous) / Math.abs(previous)) * 100, 1);
    return {
      diff,
      percent,
      trend: percent > 0.5 ? "up" : percent < -0.5 ? "down" : "neutral",
    };
  }

  function formatIsoDate(d) {
    if (typeof d === "string") return d.slice(0, 10);
    const date = new Date(d);
    return date.toISOString().slice(0, 10);
  }

  // Расчет суточного распределения ежемесячных расходов
  function calculateMonthlyExpenseShare(expenseAmount, periodMonth, start, end) {
    const [yearStr, monthStr] = (periodMonth || "").split("-");
    const year = Number(yearStr);
    const month = Number(monthStr) - 1; // 0-11

    if (Number.isNaN(year) || Number.isNaN(month)) return expenseAmount;

    // Первый и последний день месяца расхода (UTC)
    const monthStart = new Date(Date.UTC(year, month, 1, 0, 0, 0, 0));
    const monthEnd = new Date(Date.UTC(year, month + 1, 0, 23, 59, 59, 999));
    const totalDaysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

    // Границы пересечения с периодом отчёта
    const intersectStart = Math.max(monthStart.getTime(), start.getTime());
    const intersectEnd = Math.min(monthEnd.getTime(), end.getTime());

    if (intersectStart > intersectEnd) return 0;

    const intersectDays = Math.ceil((intersectEnd - intersectStart) / 86400000);
    const shareRatio = Math.min(1, Math.max(0, intersectDays / totalDaysInMonth));
    return round(expenseAmount * shareRatio, 2);
  }

  return {
    async getOverview(clinicId, { startDate, endDate, compareStartDate, compareEndDate, branchId }) {
      const clinic = await db.get("SELECT id, subdomain, name, timezone FROM clinics WHERE id = ?", [clinicId]);
      if (!clinic) {
        throw new Error("Клиника не найдена");
      }
      const subdomain = clinic.subdomain || "";
      const timeZone = clinic.timezone || "Europe/Moscow";

      const now = new Date();
      let start, end;
      if (startDate && typeof startDate === "string" && startDate.length === 10) {
        const [y, m, d] = startDate.split("-").map(Number);
        start = new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0));
      } else {
        start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
      }

      if (endDate && typeof endDate === "string" && endDate.length === 10) {
        const [y, m, d] = endDate.split("-").map(Number);
        end = new Date(Date.UTC(y, m - 1, d, 23, 59, 59, 999));
      } else {
        end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59, 999));
      }

      const periodDurationMs = end.getTime() - start.getTime();

      let compStart, compEnd;
      if (compareStartDate && typeof compareStartDate === "string" && compareStartDate.length === 10) {
        const [y, m, d] = compareStartDate.split("-").map(Number);
        compStart = new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0));
      } else {
        compStart = new Date(start.getTime() - periodDurationMs - 1);
      }

      if (compareEndDate && typeof compareEndDate === "string" && compareEndDate.length === 10) {
        const [y, m, d] = compareEndDate.split("-").map(Number);
        compEnd = new Date(Date.UTC(y, m - 1, d, 23, 59, 59, 999));
      } else {
        compEnd = new Date(start.getTime() - 1);
      }

      const startIso = start.toISOString();
      const endIso = end.toISOString();
      const compStartIso = compStart.toISOString();
      const compEndIso = compEnd.toISOString();

      const branchFilter = branchId && branchId !== "all" ? Number(branchId) : null;
      const branchSql = branchFilter ? " AND clinic_id = ?" : "";
      const branchParams = branchFilter ? [branchFilter] : [];

      // 1. ВЫРУЧКА И ПЛАТЕЖИ (реальные чеки минус возвраты)
      const curPaymentsGross = await db.get(
        `SELECT COALESCE(SUM(amount), 0) as total, COUNT(id) as count
         FROM clinic_payments
         WHERE subdomain = ? AND payment_date >= ? AND payment_date <= ? AND operation_type != 'refund'${branchSql}`,
        [subdomain, startIso, endIso, ...branchParams]
      );

      const curRefunds = await db.get(
        `SELECT COALESCE(SUM(ABS(amount)), 0) as total, COUNT(id) as count
         FROM clinic_payments
         WHERE subdomain = ? AND payment_date >= ? AND payment_date <= ? AND operation_type = 'refund'${branchSql}`,
        [subdomain, startIso, endIso, ...branchParams]
      );

      const prevPaymentsGross = await db.get(
        `SELECT COALESCE(SUM(amount), 0) as total, COUNT(id) as count
         FROM clinic_payments
         WHERE subdomain = ? AND payment_date >= ? AND payment_date <= ? AND operation_type != 'refund'${branchSql}`,
        [subdomain, compStartIso, compEndIso, ...branchParams]
      );

      const prevRefunds = await db.get(
        `SELECT COALESCE(SUM(ABS(amount)), 0) as total, COUNT(id) as count
         FROM clinic_payments
         WHERE subdomain = ? AND payment_date >= ? AND payment_date <= ? AND operation_type = 'refund'${branchSql}`,
        [subdomain, compStartIso, compEndIso, ...branchParams]
      );

      const totalRevenue = round(Math.max(0, (curPaymentsGross?.total || 0) - (curRefunds?.total || 0)), 2);
      const prevTotalRevenue = round(Math.max(0, (prevPaymentsGross?.total || 0) - (prevRefunds?.total || 0)), 2);

      // Средний чек
      const curInvoices = await db.get(
        `SELECT COALESCE(AVG(amount), 0) as avg_check, COUNT(id) as total_invoices
         FROM clinic_invoices
         WHERE subdomain = ? AND invoice_date >= ? AND invoice_date <= ? AND status IN ("paid", "partially_paid")${branchSql}`,
        [subdomain, startIso, endIso, ...branchParams]
      );

      const prevInvoices = await db.get(
        `SELECT COALESCE(AVG(amount), 0) as avg_check, COUNT(id) as total_invoices
         FROM clinic_invoices
         WHERE subdomain = ? AND invoice_date >= ? AND invoice_date <= ? AND status IN ("paid", "partially_paid")${branchSql}`,
        [subdomain, compStartIso, compEndIso, ...branchParams]
      );

      // Визиты и приёмы
      const curAppointmentsRows = await db.all(
        `SELECT status, COUNT(id) as cnt, COUNT(DISTINCT client_name) as clients, COUNT(DISTINCT pet_name) as pets
         FROM clinic_appointments
         WHERE subdomain = ? AND appointment_at >= ? AND appointment_at <= ?${branchSql}
         GROUP BY status`,
        [subdomain, startIso, endIso, ...branchParams]
      );

      let curCompletedAppointments = 0;
      let curCancelledAppointments = 0;
      let curNoShowAppointments = 0;
      let curTotalAppointments = 0;
      let curUniqueClients = 0;
      let curUniquePets = 0;

      for (const row of curAppointmentsRows || []) {
        const count = Number(row.cnt) || 0;
        curTotalAppointments += count;
        if (row.status === "completed") curCompletedAppointments = count;
        if (row.status === "cancelled") curCancelledAppointments = count;
        if (row.status === "no_show") curNoShowAppointments = count;
        curUniqueClients += Number(row.clients) || 0;
        curUniquePets += Number(row.pets) || 0;
      }

      const prevAppointmentsRows = await db.all(
        `SELECT status, COUNT(id) as cnt, COUNT(DISTINCT pet_name) as pets
         FROM clinic_appointments
         WHERE subdomain = ? AND appointment_at >= ? AND appointment_at <= ?${branchSql}
         GROUP BY status`,
        [subdomain, compStartIso, compEndIso, ...branchParams]
      );

      let prevCompletedAppointments = 0;
      let prevUniquePets = 0;
      for (const row of prevAppointmentsRows || []) {
        if (row.status === "completed") prevCompletedAppointments = Number(row.cnt) || 0;
        prevUniquePets += Number(row.pets) || 0;
      }

      // 2. БАНКОВСКИЙ ЭКВАЙРИНГ ПО ПЕРВИЧНЫМ ЧЕКАМ
      const branchesList = await db.all(
        "SELECT id, name, card_acquiring_rate, sbp_acquiring_rate FROM clinic_branches WHERE subdomain = ? AND status = 'active'",
        [subdomain]
      );
      const branchRateMap = new Map();
      for (const b of branchesList || []) {
        branchRateMap.set(b.id, {
          cardRate: Number(b.card_acquiring_rate) || 0.019,
          sbpRate: Number(b.sbp_acquiring_rate) || 0.007,
        });
      }

      const curPaymentMethodRows = await db.all(
        `SELECT method, clinic_id as branch_id, COUNT(id) as cnt, COALESCE(SUM(amount), 0) as total
         FROM clinic_payments
         WHERE subdomain = ? AND payment_date >= ? AND payment_date <= ? AND operation_type != 'refund'${branchSql}
         GROUP BY method, clinic_id`,
        [subdomain, startIso, endIso, ...branchParams]
      );

      let totalAcquiringCost = 0;
      const acquiringDetails = {
        card: { count: 0, amount: 0, fee: 0 },
        sbp: { count: 0, amount: 0, fee: 0 },
        cash: { count: 0, amount: 0, fee: 0 },
        other: { count: 0, amount: 0, fee: 0 },
      };

      for (const pm of curPaymentMethodRows || []) {
        const rates = branchRateMap.get(pm.branch_id) || { cardRate: 0.019, sbpRate: 0.007 };
        const amount = Number(pm.total) || 0;
        const count = Number(pm.cnt) || 0;

        if (pm.method === "card") {
          const fee = round(amount * rates.cardRate, 2);
          totalAcquiringCost += fee;
          acquiringDetails.card.count += count;
          acquiringDetails.card.amount += amount;
          acquiringDetails.card.fee += fee;
        } else if (pm.method === "sbp") {
          const fee = round(amount * rates.sbpRate, 2);
          totalAcquiringCost += fee;
          acquiringDetails.sbp.count += count;
          acquiringDetails.sbp.amount += amount;
          acquiringDetails.sbp.fee += fee;
        } else if (pm.method === "cash") {
          acquiringDetails.cash.count += count;
          acquiringDetails.cash.amount += amount;
        } else {
          acquiringDetails.other.count += count;
          acquiringDetails.other.amount += amount;
        }
      }
      totalAcquiringCost = round(totalAcquiringCost, 2);

      // Сравнение эквайринга за прошлый период
      const prevPaymentMethodRows = await db.all(
        `SELECT method, clinic_id as branch_id, COALESCE(SUM(amount), 0) as total
         FROM clinic_payments
         WHERE subdomain = ? AND payment_date >= ? AND payment_date <= ? AND operation_type != 'refund'${branchSql}
         GROUP BY method, clinic_id`,
        [subdomain, compStartIso, compEndIso, ...branchParams]
      );

      let prevAcquiringCost = 0;
      for (const pm of prevPaymentMethodRows || []) {
        const rates = branchRateMap.get(pm.branch_id) || { cardRate: 0.019, sbpRate: 0.007 };
        const amount = Number(pm.total) || 0;
        if (pm.method === "card") prevAcquiringCost += round(amount * rates.cardRate, 2);
        else if (pm.method === "sbp") prevAcquiringCost += round(amount * rates.sbpRate, 2);
      }
      prevAcquiringCost = round(prevAcquiringCost, 2);

      // 3. СЕБЕСТОИМОСТЬ СПИСАННЫХ МЕДИКАМЕНТОВ И РАСХОДНИКОВ (COGS)
      let cogsCost = 0;
      let cogsMovementsCount = 0;
      try {
        const cogsResult = await db.get(
          `SELECT
             COUNT(id) as cnt,
             COALESCE(SUM(ABS(quantity_delta) * COALESCE(unit_cost, 0)), 0) as total_cogs
           FROM inventory_stock_movements
           WHERE clinic_id = ? AND movement_type IN ('out_sale', 'out_consumption', 'out_write_off', 'consumption')
             AND created_at >= ? AND created_at <= ?`,
          [clinic.id, startIso, endIso]
        );
        cogsCost = round(cogsResult?.total_cogs || 0, 2);
        cogsMovementsCount = Number(cogsResult?.cnt) || 0;
      } catch (err) {
        cogsCost = 0;
      }

      let prevCogsCost = 0;
      try {
        const prevCogsResult = await db.get(
          `SELECT COALESCE(SUM(ABS(quantity_delta) * COALESCE(unit_cost, 0)), 0) as total_cogs
           FROM inventory_stock_movements
           WHERE clinic_id = ? AND movement_type IN ('out_sale', 'out_consumption', 'out_write_off', 'consumption')
             AND created_at >= ? AND created_at <= ?`,
          [clinic.id, compStartIso, compEndIso]
        );
        prevCogsCost = round(prevCogsResult?.total_cogs || 0, 2);
      } catch (err) {
        prevCogsCost = 0;
      }

      // 4. ОПЕРАЦИОННЫЕ РАСХОДЫ (OPEX) ИЗ ТАБЛИЦЫ clinic_expenses
      const expenseBranchSql = branchFilter ? " AND (e.branch_id = ? OR e.branch_id IS NULL)" : "";
      const expenseBranchParams = branchFilter ? [branchFilter] : [];

      const recordedExpenses = await db.all(
        `SELECT
           e.id,
           e.amount,
           e.period_type,
           e.period_month,
           e.expense_date,
           c.name as category_name,
           c.code as category_code,
           c.cost_type
         FROM clinic_expenses e
         JOIN clinic_expense_categories c ON c.id = e.category_id
         WHERE e.clinic_id = ?${expenseBranchSql}`,
        [clinic.id, ...expenseBranchParams]
      );

      const opexBreakdownMap = new Map();
      let totalRecordedOpex = 0;
      let recordedExpensesCount = 0;

      const startDateStr = formatIsoDate(start);
      const endDateStr = formatIsoDate(end);

      for (const exp of recordedExpenses || []) {
        let periodAmount = 0;
        if (exp.period_type === "one_time") {
          if (exp.expense_date >= startDateStr && exp.expense_date <= endDateStr) {
            periodAmount = Number(exp.amount) || 0;
            recordedExpensesCount++;
          }
        } else if (exp.period_type === "monthly") {
          periodAmount = calculateMonthlyExpenseShare(Number(exp.amount) || 0, exp.period_month, start, end);
          if (periodAmount > 0) recordedExpensesCount++;
        }

        if (periodAmount > 0) {
          totalRecordedOpex += periodAmount;
          const currentCatTotal = opexBreakdownMap.get(exp.category_name) || 0;
          opexBreakdownMap.set(exp.category_name, round(currentCatTotal + periodAmount, 2));
        }
      }
      totalRecordedOpex = round(totalRecordedOpex, 2);

      // Расходы за период сравнения
      let prevRecordedOpex = 0;
      const compStartDateStr = formatIsoDate(compStart);
      const compEndDateStr = formatIsoDate(compEnd);

      for (const exp of recordedExpenses || []) {
        let periodAmount = 0;
        if (exp.period_type === "one_time") {
          if (exp.expense_date >= compStartDateStr && exp.expense_date <= compEndDateStr) {
            periodAmount = Number(exp.amount) || 0;
          }
        } else if (exp.period_type === "monthly") {
          periodAmount = calculateMonthlyExpenseShare(Number(exp.amount) || 0, exp.period_month, compStart, compEnd);
        }
        if (periodAmount > 0) prevRecordedOpex += periodAmount;
      }
      prevRecordedOpex = round(prevRecordedOpex, 2);

      // 5. ИТОГОВЫЙ P&L
      const mainExpenses = cogsCost; // Прямая себестоимость (COGS)
      const prevMainExpenses = prevCogsCost;

      const additionalExpenses = round(totalAcquiringCost + totalRecordedOpex, 2);
      const prevAdditionalExpenses = round(prevAcquiringCost + prevRecordedOpex, 2);

      const netProfit = round(totalRevenue - mainExpenses - additionalExpenses, 2);
      const prevNetProfit = round(prevTotalRevenue - prevMainExpenses - prevAdditionalExpenses, 2);

      // 6. ДЕТАЛИЗАЦИЯ КАТЕГОРИЙ ВЫРУЧКИ (Услуги vs Зооаптека)
      const categoryRows = await db.all(
        `SELECT
           item_type,
           name,
           COUNT(id) as count,
           COALESCE(SUM(total), 0) as total_revenue
         FROM clinic_invoice_items
         WHERE invoice_id IN (
           SELECT id FROM clinic_invoices
           WHERE subdomain = ? AND invoice_date >= ? AND invoice_date <= ?${branchSql}
         )
         GROUP BY item_type, name
         ORDER BY total_revenue DESC
         LIMIT 20`,
        [subdomain, startIso, endIso, ...branchParams]
      );

      let serviceRevenue = 0;
      let productRevenue = 0;
      let otherRevenue = 0;

      for (const row of categoryRows || []) {
        if (row.item_type === "service") serviceRevenue += row.total_revenue;
        else if (row.item_type === "product") productRevenue += row.total_revenue;
        else otherRevenue += row.total_revenue;
      }
      const totalItemRevenue = serviceRevenue + productRevenue + otherRevenue || 1;

      const revenueCategories = [
        { key: "service", label: "Ветеринарные услуги", amount: round(serviceRevenue, 2), share: round((serviceRevenue / totalItemRevenue) * 100, 1) },
        { key: "product", label: "Зооаптека и препараты", amount: round(productRevenue, 2), share: round((productRevenue / totalItemRevenue) * 100, 1) },
        ...(otherRevenue > 0 ? [{ key: "other", label: "Прочее", amount: round(otherRevenue, 2), share: round((otherRevenue / totalItemRevenue) * 100, 1) }] : []),
      ];

      // 7. КАНАЛЫ ЗАПИСИ
      const channelRows = await db.all(
        `SELECT
           COALESCE(channel, 'site') as channel,
           COUNT(id) as count,
           COALESCE(SUM(amount), 0) as revenue
         FROM clinic_appointments
         WHERE subdomain = ? AND appointment_at >= ? AND appointment_at <= ?${branchSql}
         GROUP BY COALESCE(channel, 'site')
         ORDER BY revenue DESC`,
        [subdomain, startIso, endIso, ...branchParams]
      );

      const channelLabels = {
        site: "Онлайн-запись (Сайт / Портал)",
        phone: "Регистратура (Телефон / Звонок)",
        vk: "ВКонтакте",
        telegram: "Telegram-бот",
        direct: "Визит без записи",
      };

      let totalChannelRevenue = 0;
      for (const r of channelRows || []) totalChannelRevenue += r.revenue;
      totalChannelRevenue = totalChannelRevenue || 1;

      const salesChannels = (channelRows || []).map((ch) => ({
        key: ch.channel,
        label: channelLabels[ch.channel] || ch.channel,
        count: ch.count,
        revenue: round(ch.revenue, 2),
        share: round((ch.revenue / totalChannelRevenue) * 100, 1),
      }));

      // 8. ДИНАМИКА ДНЕЙ (Timeline)
      const curDailyPayments = await db.all(
        `SELECT date(payment_date) as day, COALESCE(SUM(amount), 0) as revenue
         FROM clinic_payments
         WHERE subdomain = ? AND payment_date >= ? AND payment_date <= ? AND operation_type != 'refund'${branchSql}
         GROUP BY date(payment_date)
         ORDER BY day ASC`,
        [subdomain, startIso, endIso, ...branchParams]
      );

      const curDailyAppointments = await db.all(
        `SELECT date(appointment_at) as day, COUNT(id) as appointments
         FROM clinic_appointments
         WHERE subdomain = ? AND appointment_at >= ? AND appointment_at <= ? AND status = "completed"${branchSql}
         GROUP BY date(appointment_at)
         ORDER BY day ASC`,
        [subdomain, startIso, endIso, ...branchParams]
      );

      const prevDailyPayments = await db.all(
        `SELECT date(payment_date) as day, COALESCE(SUM(amount), 0) as revenue
         FROM clinic_payments
         WHERE subdomain = ? AND payment_date >= ? AND payment_date <= ? AND operation_type != 'refund'${branchSql}
         GROUP BY date(payment_date)
         ORDER BY day ASC`,
        [subdomain, compStartIso, compEndIso, ...branchParams]
      );

      const prevDailyAppointments = await db.all(
        `SELECT date(appointment_at) as day, COUNT(id) as appointments
         FROM clinic_appointments
         WHERE subdomain = ? AND appointment_at >= ? AND appointment_at <= ? AND status = "completed"${branchSql}
         GROUP BY date(appointment_at)
         ORDER BY day ASC`,
        [subdomain, compStartIso, compEndIso, ...branchParams]
      );

      const curPayMap = new Map((curDailyPayments || []).map((r) => [r.day, r.revenue]));
      const curAppMap = new Map((curDailyAppointments || []).map((r) => [r.day, r.appointments]));
      const prevPayList = (prevDailyPayments || []).map((r) => r.revenue);
      const prevAppList = (prevDailyAppointments || []).map((r) => r.appointments);

      const timeline = [];
      const dayCursor = new Date(start);

      for (let i = 0; i < 90; i++) {
        const dayStr = dayCursor.toISOString().slice(0, 10);
        const curRev = round(curPayMap.get(dayStr) || 0, 2);
        const curApp = curAppMap.get(dayStr) || 0;
        const prevRev = round(prevPayList[i] || 0, 2);
        const prevApp = prevAppList[i] || 0;

        timeline.push({
          date: dayStr,
          dayIndex: i + 1,
          current: { revenue: curRev, appointments: curApp },
          previous: { revenue: prevRev, appointments: prevApp },
        });

        dayCursor.setUTCDate(dayCursor.getUTCDate() + 1);
        if (dayCursor > end) break;
      }

      // 9. СТАТИСТИКА ПО ВРАЧАМ
      const doctorRows = await db.all(
        `SELECT
           doctor_name,
           COUNT(id) as appointments_count,
           COALESCE(SUM(amount), 0) as total_revenue,
           COALESCE(AVG(amount), 0) as avg_check
         FROM clinic_appointments
         WHERE subdomain = ? AND appointment_at >= ? AND appointment_at <= ? AND status = "completed" AND doctor_name != ""${branchSql}
         GROUP BY doctor_name
         ORDER BY total_revenue DESC
         LIMIT 15`,
        [subdomain, startIso, endIso, ...branchParams]
      );

      const doctorStats = (doctorRows || []).map((doc) => ({
        doctorName: doc.doctor_name,
        appointmentsCount: doc.appointments_count,
        revenue: round(doc.total_revenue, 2),
        averageCheck: round(doc.avg_check, 2),
      }));

      // 10. ВНИМАНИЕ И СИГНАЛЫ
      const cancellationRate = curTotalAppointments > 0 ? round((curCancelledAppointments / curTotalAppointments) * 100, 1) : 0;
      const noShowRate = curTotalAppointments > 0 ? round((curNoShowAppointments / curTotalAppointments) * 100, 1) : 0;
      const attentionSignals = [];

      if (cancellationRate > 15) {
        attentionSignals.push({
          type: "warning",
          category: "Отмены",
          title: `Высокая доля отмен записей: ${cancellationRate}%`,
          description: `${curCancelledAppointments} из ${curTotalAppointments} приёмов отменены клиентами. Рекомендуется включить SMS/VK напоминания за сутки.`,
        });
      }

      if (noShowRate > 8) {
        attentionSignals.push({
          type: "danger",
          category: "Неявки",
          title: `Неявка пациентов без предупреждения: ${noShowRate}%`,
          description: `${curNoShowAppointments} пациентов не явились на приём. Потери расписания составляют более ${noShowRate}%.`,
        });
      }

      if (totalRecordedOpex === 0) {
        attentionSignals.push({
          type: "info",
          category: "Учёт расходов",
          title: "Не внесены постоянные расходы за выбранный период",
          description: "Для расчета точной чистой прибыли внесите расходы на аренду, коммуналку и оклады во вкладке «Финансы → Расходы».",
        });
      }

      // 11. АУДИТ РАСЧЕТОВ (Дерево источников данных / Drilldown)
      const calculationAudit = {
        revenue: {
          title: "Выручка клиники",
          formula: "Сумма поступивших оплат клиентов за вычетом оформленных возвратов за выбранный период",
          sourceTables: [
            { name: "Кассовые чеки и оплаты", rowsCount: Number(curPaymentsGross?.count) || 0, sum: round(curPaymentsGross?.total || 0, 2) },
            { name: "Возвраты клиентам", rowsCount: Number(curRefunds?.count) || 0, sum: -round(curRefunds?.total || 0, 2) },
          ],
          breakdown: [
            { label: "Оплата приёмов и ветеринарных услуг", amount: round(serviceRevenue, 2), source: "Позиции счетов: услуги врачей" },
            { label: "Продажи зооаптеки и товаров", amount: round(productRevenue, 2), source: "Позиции счетов: медикаменты и товары" },
          ],
          status: "verified",
        },
        cogs: {
          title: "Себестоимость медикаментов и расходников",
          formula: "Сумма фактически списанных препаратов по закупочной цене партии со склада (FEFO)",
          sourceTables: [
            { name: "Складские списания и рецептуры", rowsCount: cogsMovementsCount, sum: cogsCost },
          ],
          breakdown: [
            { label: "Списания медикаментов и расходных материалов", amount: cogsCost, source: "Журнал партионных списаний склада (FEFO)" },
          ],
          warning: cogsMovementsCount === 0 ? "Списаний материалов со склада за данный период не зафиксировано" : null,
          status: cogsMovementsCount > 0 ? "verified" : "partial",
        },
        acquiring: {
          title: "Банковский эквайринг",
          formula: "Сумма удержанных комиссий по безналичным платежам по ставкам обслуживающих банков филиалов",
          sourceTables: [
            { name: "Безналичные оплаты картой", rowsCount: acquiringDetails.card.count, sum: round(acquiringDetails.card.amount, 2), fee: acquiringDetails.card.fee },
            { name: "Оплаты через СБП (QR-код)", rowsCount: acquiringDetails.sbp.count, sum: round(acquiringDetails.sbp.amount, 2), fee: acquiringDetails.sbp.fee },
            { name: "Оплаты наличными в кассу", rowsCount: acquiringDetails.cash.count, sum: round(acquiringDetails.cash.amount, 2), fee: 0 },
          ],
          breakdown: [
            { label: "Комиссия за эквайринг банковских карт", amount: acquiringDetails.card.fee, rate: "Ставка эквайринга филиала (~1.9%)" },
            { label: "Комиссия Системы быстрых платежей (СБП)", amount: acquiringDetails.sbp.fee, rate: "Льготная ставка СБП (~0.7%)" },
          ],
          status: "verified",
        },
        opex: {
          title: "Операционные и накладные расходы",
          formula: "Фактический эквайринг + прямые платежи за период + календарная доля ежемесячных расходов (аренда, оклады)",
          sourceTables: [
            { name: "Журнал расходов клиники", rowsCount: recordedExpensesCount, sum: totalRecordedOpex },
            { name: "Банковский эквайринг", rowsCount: acquiringDetails.card.count + acquiringDetails.sbp.count, sum: totalAcquiringCost },
          ],
          breakdown: [
            { label: "Банковский эквайринг", amount: totalAcquiringCost },
            ...Array.from(opexBreakdownMap.entries()).map(([name, sum]) => ({
              label: name,
              amount: sum,
            })),
          ],
          warning: totalRecordedOpex === 0 ? "Внимание: расходы на аренду и оклады за этот месяц еще не внесены в журнал расходов" : null,
          status: totalRecordedOpex > 0 ? "verified" : "partial",
        },
        profit: {
          title: "Операционная прибыль",
          formula: "Выручка клиники − Себестоимость медикаментов − Банковский эквайринг − Накладные расходы",
          sourceTables: [],
          breakdown: [
            { label: "Выручка клиники", amount: totalRevenue },
            { label: "Себестоимость медикаментов и материалов", amount: -mainExpenses },
            { label: "Эквайринг и операционные расходы", amount: -additionalExpenses },
          ],
          status: totalRecordedOpex > 0 ? "verified" : "partial",
        },
      };

      // Дополнительные расходы для плашки интерфейса
      const additionalExpenseItems = [
        { label: "Банковский эквайринг", amount: totalAcquiringCost },
        ...Array.from(opexBreakdownMap.entries()).map(([name, sum]) => ({
          label: name,
          amount: sum,
        })),
      ];

      return {
        clinic: {
          id: clinic.id,
          name: clinic.name,
          timeZone,
        },
        period: {
          start: formatIsoDate(start),
          end: formatIsoDate(end),
          compareStart: formatIsoDate(compStart),
          compareEnd: formatIsoDate(compEnd),
        },
        pnl: {
          income: {
            title: "Доходы",
            amount: totalRevenue,
            previous: prevTotalRevenue,
            delta: calcDelta(totalRevenue, prevTotalRevenue),
            share: 100,
            items: [
              { label: "Оплата приёмов и услуг", amount: round(serviceRevenue, 2) },
              { label: "Зооаптека и товары", amount: round(productRevenue, 2) },
            ],
          },
          mainExpenses: {
            title: "Себестоимость медикаментов",
            amount: mainExpenses,
            previous: prevMainExpenses,
            delta: calcDelta(mainExpenses, prevMainExpenses),
            share: totalRevenue > 0 ? round((mainExpenses / totalRevenue) * 100, 1) : 0,
            items: [
              { label: "Списания препаратов и расходников", amount: cogsCost },
            ],
          },
          additionalExpenses: {
            title: "Операционные расходы",
            amount: additionalExpenses,
            previous: prevAdditionalExpenses,
            delta: calcDelta(additionalExpenses, prevAdditionalExpenses),
            share: totalRevenue > 0 ? round((additionalExpenses / totalRevenue) * 100, 1) : 0,
            items: additionalExpenseItems,
          },
          profit: {
            title: "Операционная прибыль",
            amount: netProfit,
            previous: prevNetProfit,
            delta: calcDelta(netProfit, prevNetProfit),
            share: totalRevenue > 0 ? round((netProfit / totalRevenue) * 100, 1) : 0,
            diffLabel: netProfit >= prevNetProfit
              ? `Прибыль выросла на ${round(netProfit - prevNetProfit, 0)} ₽ по сравнению с предыдущим периодом`
              : `Прибыль снизилась на ${round(prevNetProfit - netProfit, 0)} ₽ по сравнению с предыдущим периодом`,
          },
        },
        kpis: {
          revenue: {
            current: totalRevenue,
            previous: prevTotalRevenue,
            delta: calcDelta(totalRevenue, prevTotalRevenue),
          },
          averageCheck: {
            current: round(curInvoices?.avg_check || 0, 2),
            previous: round(prevInvoices?.avg_check || 0, 2),
            delta: calcDelta(curInvoices?.avg_check || 0, prevInvoices?.avg_check || 0),
          },
          appointments: {
            current: curCompletedAppointments,
            previous: prevCompletedAppointments,
            delta: calcDelta(curCompletedAppointments, prevCompletedAppointments),
          },
          patients: {
            current: curUniquePets,
            previous: prevUniquePets,
            delta: calcDelta(curUniquePets, prevUniquePets),
          },
        },
        calculationAudit,
        salesChannels,
        timeline,
        revenueCategories,
        doctorStats,
        topServices: (categoryRows || []).map((cat) => ({
          name: cat.name,
          type: cat.item_type,
          count: cat.count,
          revenue: round(cat.total_revenue, 2),
        })),
        attentionSignals,
        branches: branchesList || [],
      };
    },
  };
}
