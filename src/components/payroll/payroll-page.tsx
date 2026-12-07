import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CalendarDays,
  ChevronRight,
  FileSpreadsheet,
  Loader2,
  LockKeyhole,
  Percent,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/context/auth-context";
import {
  EmptyState,
  KpiStrip,
  Panel,
  StatusDot,
  basisLabels,
  cleanPersonName,
  formatPayrollDay,
  money,
  outlineBtn,
  payrollApi,
  pluralRu,
  primaryBtn,
  resolveRuleTargetLabel,
  runStatusTone,
  staffRoleLabel,
  statusLabels,
  type PayrollContext,
  type PayrollRate,
  type PayrollRule,
  type PayrollRunDetail,
  type PayrollRunSummary,
  type PayrollStaff,
} from "./payroll-shared";
import {
  EmployeeMotivationDrawer,
  PayrollEditorDrawer,
  RunDetailDrawer,
  type PayrollEditorKind,
} from "./payroll-drawers";

type PayrollTab = "runs" | "staff" | "settings";

function defaultDateTimeLocal(daysOffset = 0, time = "00:00") {
  const d = new Date(Date.now() + daysOffset * 86400000);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}T${time}`;
}

export function PayrollPage() {
  const { user } = useAuth();
  const canView = Boolean(user?.permissions.includes("payroll.view"));
  const canManage = Boolean(user?.permissions.includes("payroll.manage"));
  const canApprove = Boolean(user?.permissions.includes("payroll.approve"));

  const [tab, setTab] = useState<PayrollTab>("runs");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [context, setContext] = useState<PayrollContext | null>(null);
  const [mine, setMine] = useState<PayrollRunSummary[]>([]);
  const [detail, setDetail] = useState<PayrollRunDetail | null>(null);
  const [selectedStaffId, setSelectedStaffId] = useState<number | null>(null);

  const [editorKind, setEditorKind] = useState<PayrollEditorKind | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const [runStatusFilter, setRunStatusFilter] = useState<string>("all");
  const [staffSearch, setStaffSearch] = useState("");
  const [staffFilter, setStaffFilter] = useState<"all" | "configured" | "unconfigured">("all");

  const tz = context?.clinicTimezone;

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      if (canView) {
        const data = await payrollApi<PayrollContext>("/api/payroll/context");
        setContext(data);
      } else {
        const data = await payrollApi<{ items: PayrollRunSummary[] }>("/api/payroll/me");
        setMine(data.items || []);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось загрузить данные раздела");
    } finally {
      setLoading(false);
    }
  }, [canView]);

  useEffect(() => {
    void load();
  }, [load]);

  const openDetail = async (id: string, self = !canView) => {
    try {
      const data = await payrollApi<PayrollRunDetail>(
        self ? `/api/payroll/me/${id}` : `/api/payroll/runs/${id}`,
      );
      setDetail(data);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Не удалось открыть ведомость");
    }
  };

  const openEditor = (kind: PayrollEditorKind, initialForm: Record<string, string> = {}) => {
    const defaults: Record<string, string> = {};
    if (kind === "run") {
      defaults.periodStart = defaultDateTimeLocal(-30, "00:00");
      defaults.periodEnd = defaultDateTimeLocal(-1, "23:59");
    } else if (kind === "rate") {
      defaults.effectiveFrom = defaultDateTimeLocal(0, "00:00");
      defaults.nightStart = "22:00";
      defaults.nightEnd = "06:00";
      defaults.nightMultiplier = "1";
      defaults.holidayMultiplier = "1";
    } else if (kind === "rule") {
      defaults.basis = "service";
      defaults.selectorType = "all";
      defaults.effectiveFrom = defaultDateTimeLocal(0, "00:00");
    }
    setForm({ ...defaults, ...initialForm });
    setEditorKind(kind);
  };

  const submitMutation = async (path: string, body: unknown, method: "POST" | "DELETE" = "POST") => {
    setSubmitting(true);
    try {
      await payrollApi(path, {
        method,
        body: method === "DELETE" ? undefined : JSON.stringify(body),
      });
      toast.success(method === "DELETE" ? "Запись удалена" : "Изменения сохранены");
      const activeDetailId = detail?.run.id;
      const wasAdjustment = editorKind === "adjustment";
      setEditorKind(null);
      setForm({});
      await load();
      if (wasAdjustment && activeDetailId) {
        await openDetail(activeDetailId, !canView);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Не удалось сохранить изменения");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRunAction = async (action: "approve" | "lock") => {
    if (!detail) return;
    setSubmitting(true);
    try {
      await payrollApi(`/api/payroll/runs/${detail.run.id}/${action}`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      toast.success(action === "approve" ? "Ведомость подтверждена" : "Расчётный период закрыт");
      const id = detail.run.id;
      await load();
      await openDetail(id, false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Не удалось изменить статус ведомости");
    } finally {
      setSubmitting(false);
    }
  };

  const handleEditorSubmit = () => {
    if (!editorKind) return;
    if (editorKind === "run") {
      if (!form.periodStart || !form.periodEnd) {
        toast.error("Укажите начало и окончание периода");
        return;
      }
      if (form.periodEnd < form.periodStart) {
        toast.error("Дата окончания периода не может быть раньше начала");
        return;
      }
      void submitMutation("/api/payroll/runs", {
        periodStart: form.periodStart,
        periodEnd: form.periodEnd,
      });
    } else if (editorKind === "rate") {
      const hourlyRate = Number(form.hourlyRate || 0);
      const shiftRate = Number(form.shiftRate || 0);
      if (!Number(form.membershipId)) {
        toast.error("Выберите сотрудника");
        return;
      }
      if (hourlyRate < 0 || shiftRate < 0) {
        toast.error("Ставка не может быть отрицательной");
        return;
      }
      void submitMutation("/api/payroll/rates", {
        ...form,
        membershipId: Number(form.membershipId),
        hourlyRate,
        shiftRate,
        effectiveTo: form.effectiveTo || undefined,
        nightMultiplier:
          form.nightMultiplier === undefined || form.nightMultiplier === ""
            ? 1
            : Number(form.nightMultiplier),
        holidayMultiplier:
          form.holidayMultiplier === undefined || form.holidayMultiplier === ""
            ? 1
            : Number(form.holidayMultiplier),
      });
    } else if (editorKind === "rule") {
      const ratePercent = Number(form.ratePercent);
      if (!Number(form.membershipId) || !Number.isFinite(ratePercent) || ratePercent < 0 || ratePercent > 100) {
        toast.error("Выберите сотрудника и укажите процент от 0 до 100");
        return;
      }
      void submitMutation("/api/payroll/rules", {
        ...form,
        membershipId: Number(form.membershipId),
        ratePercent,
        effectiveTo: form.effectiveTo || undefined,
      });
    } else if (editorKind === "attribution") {
      const sharePercent = Number(form.sharePercent);
      if (!Number(form.invoiceItemId) || !Number(form.membershipId) || !Number.isFinite(sharePercent) || sharePercent <= 0 || sharePercent > 100) {
        toast.error("Выберите позицию, сотрудника и долю от 1 до 100%");
        return;
      }
      void submitMutation("/api/payroll/attributions", {
        invoiceItemId: Number(form.invoiceItemId),
        membershipId: Number(form.membershipId),
        sharePercent,
      });
    } else if (editorKind === "holiday") {
      if (!form.date || !String(form.name || "").trim()) {
        toast.error("Укажите дату и название праздничного дня");
        return;
      }
      void submitMutation("/api/payroll/holidays", {
        date: form.date,
        name: String(form.name).trim(),
      });
    } else if (editorKind === "adjustment" && detail) {
      const amount = Number(form.amount);
      if (!Number(form.membershipId) || !Number.isFinite(amount) || amount === 0 || !String(form.reason || "").trim()) {
        toast.error("Укажите сотрудника, ненулевую сумму и причину корректировки");
        return;
      }
      void submitMutation(`/api/payroll/runs/${detail.run.id}/adjustments`, {
        membershipId: Number(form.membershipId),
        amount,
        reason: String(form.reason).trim(),
      });
    }
  };

  const ratesByMember = useMemo(() => {
    const map = new Map<number, PayrollRate[]>();
    for (const rate of context?.rates || []) {
      const list = map.get(rate.membership_id) || [];
      list.push(rate);
      map.set(rate.membership_id, list);
    }
    return map;
  }, [context?.rates]);

  const rulesByMember = useMemo(() => {
    const map = new Map<number, PayrollRule[]>();
    for (const rule of context?.rules || []) {
      const list = map.get(rule.membership_id) || [];
      list.push(rule);
      map.set(rule.membership_id, list);
    }
    return map;
  }, [context?.rules]);

  const activeStaff = useMemo(
    () => (context?.staff || []).filter((s) => s.active !== false),
    [context?.staff],
  );

  const filteredRuns = useMemo(() => {
    const list = context?.runs || [];
    if (runStatusFilter === "all") return list;
    return list.filter((r) => r.status === runStatusFilter);
  }, [context?.runs, runStatusFilter]);

  const filteredStaff = useMemo(() => {
    const q = staffSearch.trim().toLowerCase();
    return activeStaff.filter((member) => {
      const hasRate = (ratesByMember.get(member.id)?.length || 0) > 0;
      if (staffFilter === "configured" && !hasRate) return false;
      if (staffFilter === "unconfigured" && hasRate) return false;
      if (!q) return true;
      const role = staffRoleLabel(member).toLowerCase();
      return cleanPersonName(member.name).toLowerCase().includes(q) || role.includes(q);
    });
  }, [activeStaff, ratesByMember, staffFilter, staffSearch]);

  const selectedStaff: PayrollStaff | null = useMemo(
    () => (context?.staff || []).find((s) => s.id === selectedStaffId) || null,
    [context?.staff, selectedStaffId],
  );

  if (loading) {
    return (
      <div className="flex min-h-[420px] items-center justify-center gap-2 text-[13px] text-[#525866]">
        <Loader2 className="size-4 animate-spin text-[#868C98]" />
        Загружаем данные по зарплате…
      </div>
    );
  }

  if (error) {
    return (
      <div className="w-full max-w-none space-y-4">
        <Panel title="Не удалось загрузить раздел «Зарплата»">
          <EmptyState
            title="Ошибка загрузки"
            description={error}
            action={
              <button type="button" onClick={() => void load()} className={outlineBtn}>
                <RefreshCw className="size-3.5" />
                Повторить попытку
              </button>
            }
          />
        </Panel>
      </div>
    );
  }

  // Self-service view for doctors / staff with payroll.self.view only
  if (!canView) {
    const latestRun = mine[0];
    const totalPaid = mine.reduce((sum, r) => sum + (Number(r.total) || 0), 0);
    const lockedCount = mine.filter((r) => r.status === "locked").length;

    return (
      <div className="w-full max-w-none space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-heading text-[21px] font-semibold tracking-[-0.02em] text-[#111318]">
              Моя зарплата
            </h1>
            <p className="mt-0.5 text-[13px] text-[#525866]">
              Подтверждённые и закрытые расчётные листки. Данные коллег скрыты.
            </p>
          </div>
          <button type="button" onClick={() => void load()} className={outlineBtn}>
            <RefreshCw className="size-3.5" />
            Обновить
          </button>
        </div>

        <KpiStrip
          columns={3}
          items={[
            {
              label: "Последний расчёт",
              value: latestRun ? money(latestRun.total) : "—",
              sublabel: latestRun
                ? `${formatPayrollDay(latestRun.periodStart, tz)} — ${formatPayrollDay(latestRun.periodEnd, tz)}`
                : "Нет подтверждённых ведомостей",
              tone: latestRun ? "positive" : "default",
            },
            {
              label: "Всего начислено",
              value: money(totalPaid),
              sublabel: pluralRu(mine.length, "расчётный период", "расчётных периода", "расчётных периодов"),
            },
            {
              label: "Закрытых периодов",
              value: String(lockedCount),
              sublabel:
                mine.length - lockedCount > 0
                  ? `${pluralRu(mine.length - lockedCount, "период", "периода", "периодов")} на утверждении`
                  : "Все периоды закрыты",
            },
          ]}
        />

        <Panel title="Расчётные периоды" icon={FileSpreadsheet} count={mine.length}>
          {mine.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-[13px]">
                <thead>
                  <tr className="border-b border-[#EEF0F3] bg-[#FAFBFB] text-[11.5px] font-medium text-[#868C98]">
                    <th className="py-2.5 pr-3 pl-4">Период</th>
                    <th className="px-3 py-2.5">Статус</th>
                    <th className="px-3 py-2.5 text-right">К выплате</th>
                    <th className="py-2.5 pr-4 pl-3 text-right">Детализация</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF0F3]">
                  {mine.map((run) => (
                    <tr
                      key={run.id}
                      onClick={() => void openDetail(run.id, true)}
                      className="cursor-pointer transition-colors hover:bg-[#FAFBFB]"
                    >
                      <td className="py-3 pr-3 pl-4 font-medium text-[#111318] tabular-nums">
                        {formatPayrollDay(run.periodStart, tz)} —{" "}
                        {formatPayrollDay(run.periodEnd, tz)}
                      </td>
                      <td className="px-3 py-3">
                        <StatusDot
                          label={statusLabels[run.status] || run.status}
                          tone={runStatusTone(run.status)}
                        />
                      </td>
                      <td className="px-3 py-3 text-right font-semibold text-[#111318] tabular-nums">
                        {money(run.total)}
                      </td>
                      <td className="py-3 pr-4 pl-3 text-right">
                        <span className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[#0F766E]">
                          Открыть листок
                          <ChevronRight className="size-3.5" />
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              title="Подтверждённых расчётов пока нет"
              description="Как только бухгалтер или руководитель подтвердит расчёт за период, ваш расчётный листок появится здесь."
            />
          )}
        </Panel>

        <RunDetailDrawer
          detail={detail}
          timeZone={tz}
          selfMode
          onClose={() => setDetail(null)}
        />
      </div>
    );
  }

  // Management view (Owner / Accountant / Manager)
  const runs = context?.runs || [];
  const latestRun = runs[0];
  const configuredStaffCount = activeStaff.filter(
    (s) => (ratesByMember.get(s.id)?.length || 0) > 0,
  ).length;
  const openRunsCount = runs.filter((r) => r.status !== "locked").length;

  const primaryCta = () => {
    if (!canManage) return null;
    if (tab === "runs") {
      return (
        <button type="button" onClick={() => openEditor("run")} className={primaryBtn}>
          <Plus className="size-4" />
          Новый расчёт
        </button>
      );
    }
    if (tab === "staff") {
      return (
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => openEditor("rule")} className={outlineBtn}>
            <Percent className="size-3.5" />
            Правило комиссии
          </button>
          <button type="button" onClick={() => openEditor("rate")} className={primaryBtn}>
            <Plus className="size-4" />
            Версия ставки
          </button>
        </div>
      );
    }
    return (
      <button type="button" onClick={() => openEditor("attribution")} className={primaryBtn}>
        <Plus className="size-4" />
        Назначить долю
      </button>
    );
  };

  return (
    <div className="w-full max-w-none space-y-5">
      {/* Row 1: Unified v3 header with segmented tabs + top-right Primary CTA */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4">
          <h1 className="font-heading text-[21px] font-semibold tracking-[-0.02em] text-[#111318]">
            Зарплата
          </h1>
          <div
            role="tablist"
            aria-label="Разделы зарплаты"
            className="inline-flex items-center rounded-[10px] bg-[#ECEEF2] p-0.5"
          >
            {(
              [
                { id: "runs", label: "Ведомости", count: runs.length },
                { id: "staff", label: "Мотивация сотрудников", count: activeStaff.length },
                {
                  id: "settings",
                  label: "Доли и праздники",
                  count: (context?.attributions.length || 0) + (context?.holidays.length || 0),
                },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                onClick={() => setTab(item.id)}
                className={cn(
                  "inline-flex h-[30px] cursor-pointer items-center gap-1.5 rounded-[8px] px-3 text-[13px] font-medium transition-colors",
                  tab === item.id
                    ? "bg-white text-[#111318]"
                    : "text-[#525866] hover:text-[#111318]",
                )}
              >
                <span>{item.label}</span>
                <span
                  className={cn(
                    "text-[11.5px] tabular-nums",
                    tab === item.id ? "text-[#525866]" : "text-[#868C98]",
                  )}
                >
                  {item.count}
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void load()}
            className={outlineBtn}
            title="Обновить данные"
          >
            <RefreshCw className="size-3.5" />
            Обновить
          </button>
          {primaryCta()}
        </div>
      </div>

      {/* KPI Strip */}
      <KpiStrip
        items={[
          {
            label: "Последняя ведомость",
            value: latestRun ? money(latestRun.total) : "0 ₽",
            sublabel: latestRun
              ? `${formatPayrollDay(latestRun.period_start, tz)} — ${formatPayrollDay(latestRun.period_end, tz)}`
              : "Расчёты не сформированы",
            tone: latestRun ? "positive" : "default",
          },
          {
            label: "Ведомостей в работе",
            value: String(openRunsCount),
            sublabel:
              runs.length > 0
                ? `Всего ${pluralRu(runs.length, "период", "периода", "периодов")}`
                : "Создайте первый черновик",
          },
          {
            label: "Ставки настроены",
            value: `${configuredStaffCount} из ${activeStaff.length}`,
            sublabel:
              activeStaff.length - configuredStaffCount > 0
                ? `${pluralRu(activeStaff.length - configuredStaffCount, "сотрудник", "сотрудника", "сотрудников")} без ставки`
                : "У всех активных сотрудников",
          },
          {
            label: "Правила комиссий",
            value: String(context?.rules.length || 0),
            sublabel: `${pluralRu(context?.holidays.length || 0, "праздничная дата", "праздничные даты", "праздничных дат")}`,
          },
        ]}
      />

      {/* TAB 1: Payroll Runs */}
      {tab === "runs" && (
        <Panel
          title="Расчётные ведомости"
          icon={FileSpreadsheet}
          count={filteredRuns.length}
          action={
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "all", label: "Все" },
                  { id: "draft", label: "Черновики" },
                  { id: "approved", label: "Подтверждённые" },
                  { id: "locked", label: "Закрытые" },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setRunStatusFilter(f.id)}
                  className={cn(
                    "h-7 cursor-pointer rounded-md border px-2.5 text-[12px] font-medium transition-colors",
                    runStatusFilter === f.id
                      ? "border-[#111318] bg-[#111318] text-white"
                      : "border-[#E4E7EC] bg-white text-[#525866] hover:bg-[#F9FAFB] hover:text-[#111318]",
                  )}
                >
                  {f.label}
                </button>
              ))}
            </div>
          }
        >
          {filteredRuns.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-[13px]">
                <thead>
                  <tr className="border-b border-[#EEF0F3] bg-[#FAFBFB] text-[11.5px] font-medium text-[#868C98]">
                    <th className="py-2.5 pr-3 pl-4">Период</th>
                    <th className="px-3 py-2.5">Сотрудники</th>
                    <th className="px-3 py-2.5 text-right">Смены</th>
                    <th className="px-3 py-2.5 text-right">Комиссии</th>
                    <th className="px-3 py-2.5 text-right">Корректировки</th>
                    <th className="px-3 py-2.5 text-right">Итого к выплате</th>
                    <th className="px-3 py-2.5">Статус</th>
                    <th className="py-2.5 pr-4 pl-3 text-right">Действие</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF0F3]">
                  {filteredRuns.map((run) => {
                    const adj = Number(run.adjustmentTotal || 0);
                    return (
                      <tr
                        key={run.id}
                        onClick={() => void openDetail(run.id)}
                        className="cursor-pointer transition-colors hover:bg-[#FAFBFB]"
                      >
                        <td className="py-3 pr-3 pl-4 font-medium text-[#111318] tabular-nums">
                          <div className="flex items-center gap-1.5">
                            {run.status === "locked" && (
                              <LockKeyhole className="size-3.5 shrink-0 text-[#868C98]" />
                            )}
                            <span>
                              {formatPayrollDay(run.period_start, tz)} —{" "}
                              {formatPayrollDay(run.period_end, tz)}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-3 text-[#525866] tabular-nums">
                          {run.employeeCount
                            ? pluralRu(run.employeeCount, "человек", "человека", "человек")
                            : "—"}
                        </td>
                        <td className="px-3 py-3 text-right text-[#525866] tabular-nums">
                          {money(run.shiftTotal || 0)}
                        </td>
                        <td className="px-3 py-3 text-right text-[#525866] tabular-nums">
                          {money(run.commissionTotal || 0)}
                        </td>
                        <td
                          className={cn(
                            "px-3 py-3 text-right tabular-nums",
                            adj < 0
                              ? "text-[#B42318]"
                              : adj > 0
                                ? "text-[#0F766E]"
                                : "text-[#868C98]",
                          )}
                        >
                          {adj > 0 ? `+${money(adj)}` : money(adj)}
                        </td>
                        <td className="px-3 py-3 text-right font-semibold text-[#111318] tabular-nums">
                          {money(run.total)}
                        </td>
                        <td className="px-3 py-3">
                          <StatusDot
                            label={statusLabels[run.status] || run.status}
                            tone={runStatusTone(run.status)}
                          />
                        </td>
                        <td className="py-3 pr-4 pl-3 text-right">
                          <span className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[#0F766E]">
                            Открыть
                            <ChevronRight className="size-3.5" />
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              title="Ведомостей по выбранному фильтру нет"
              description="Сформируйте черновик расчёта за завершённый период — система автоматически учтёт смены, оплаченные счета, скидки и возвраты."
              action={
                canManage ? (
                  <button type="button" onClick={() => openEditor("run")} className={primaryBtn}>
                    <Plus className="size-4" />
                    Новый расчёт
                  </button>
                ) : undefined
              }
            />
          )}
        </Panel>
      )}

      {/* TAB 2: Employee Motivation Matrix */}
      {tab === "staff" && (
        <Panel
          title="Условия оплаты и мотивации сотрудников"
          icon={Users}
          count={filteredStaff.length}
          action={
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-[#868C98]" />
                <input
                  type="text"
                  value={staffSearch}
                  onChange={(e) => setStaffSearch(e.target.value)}
                  placeholder="Поиск по ФИО или роли…"
                  className="h-8 w-52 rounded-lg border border-[#E4E7EC] bg-white pr-3 pl-8 text-[12.5px] text-[#111318] placeholder:text-[#868C98] outline-none focus:border-[#111318]"
                />
              </div>
              <div className="flex items-center gap-1">
                {(
                  [
                    { id: "all", label: "Все" },
                    { id: "configured", label: "Настроены" },
                    { id: "unconfigured", label: "Без ставки" },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setStaffFilter(f.id)}
                    className={cn(
                      "h-8 cursor-pointer rounded-lg border px-2.5 text-[12px] font-medium transition-colors",
                      staffFilter === f.id
                        ? "border-[#111318] bg-[#111318] text-white"
                        : "border-[#E4E7EC] bg-white text-[#525866] hover:bg-[#F9FAFB] hover:text-[#111318]",
                    )}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
          }
        >
          {filteredStaff.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-[13px]">
                <thead>
                  <tr className="border-b border-[#EEF0F3] bg-[#FAFBFB] text-[11.5px] font-medium text-[#868C98]">
                    <th className="py-2.5 pr-3 pl-4">Сотрудник</th>
                    <th className="px-3 py-2.5">Текущая ставка</th>
                    <th className="px-3 py-2.5">Ночь / Праздник</th>
                    <th className="px-3 py-2.5">Правила комиссий</th>
                    <th className="px-3 py-2.5">Статус</th>
                    <th className="py-2.5 pr-4 pl-3 text-right">История</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF0F3]">
                  {filteredStaff.map((member) => {
                    const memberRates = ratesByMember.get(member.id) || [];
                    const currentRate = memberRates[0];
                    const memberRules = rulesByMember.get(member.id) || [];

                    return (
                      <tr
                        key={member.id}
                        onClick={() => setSelectedStaffId(member.id)}
                        className="cursor-pointer transition-colors hover:bg-[#FAFBFB]"
                      >
                        <td className="py-3 pr-3 pl-4">
                          <div className="font-medium text-[#111318]">
                            {cleanPersonName(member.name)}
                          </div>
                          <div className="text-[12px] text-[#868C98]">
                            {staffRoleLabel(member)}
                          </div>
                        </td>
                        <td className="px-3 py-3 tabular-nums">
                          {currentRate ? (
                            <div>
                              <div className="font-medium text-[#111318]">
                                {currentRate.shiftRate > 0 && (
                                  <span>{money(currentRate.shiftRate)} / смена</span>
                                )}
                                {currentRate.shiftRate > 0 && currentRate.hourlyRate > 0 && (
                                  <span className="text-[#868C98]"> · </span>
                                )}
                                {currentRate.hourlyRate > 0 && (
                                  <span>{money(currentRate.hourlyRate)} / час</span>
                                )}
                              </div>
                              <div className="text-[11.5px] text-[#868C98]">
                                вер. {currentRate.version} · с{" "}
                                {formatPayrollDay(currentRate.effective_from, tz)}
                              </div>
                            </div>
                          ) : (
                            <span className="text-[#868C98]">Не задана</span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-[#525866] tabular-nums">
                          {currentRate ? (
                            <span>
                              ×{Number(currentRate.night_multiplier_bps) / 10000} / ×
                              {Number(currentRate.holiday_multiplier_bps) / 10000}
                            </span>
                          ) : (
                            <span className="text-[#868C98]">—</span>
                          )}
                        </td>
                        <td className="px-3 py-3">
                          {memberRules.length > 0 ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {memberRules.slice(0, 2).map((rule) => (
                                <span
                                  key={rule.id}
                                  className="inline-flex items-center gap-1 rounded-md border border-[#E4E7EC] bg-[#FAFBFB] px-2 py-0.5 text-[12px] text-[#111318] tabular-nums"
                                >
                                  <span className="font-semibold text-[#0F766E]">
                                    {rule.ratePercent}%
                                  </span>
                                  <span className="max-w-[140px] truncate text-[#525866]">
                                    {rule.selector_type === "all"
                                      ? basisLabels[rule.basis]
                                      : resolveRuleTargetLabel(rule, context)}
                                  </span>
                                </span>
                              ))}
                              {memberRules.length > 2 && (
                                <span className="text-[11.5px] text-[#868C98] tabular-nums">
                                  +{memberRules.length - 2}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-[12.5px] text-[#868C98]">Только оклад</span>
                          )}
                        </td>
                        <td className="px-3 py-3">
                          <StatusDot
                            label={currentRate ? "Настроено" : "Нет ставки"}
                            tone={currentRate ? "positive" : "neutral"}
                          />
                        </td>
                        <td className="py-3 pr-4 pl-3 text-right">
                          <span className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[#0F766E]">
                            Условия
                            <ChevronRight className="size-3.5" />
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              title="Сотрудники не найдены"
              description="Измените параметры поиска или фильтра, чтобы увидеть сотрудников клиники."
            />
          )}
        </Panel>
      )}

      {/* TAB 3: Attributions & Holidays */}
      {tab === "settings" && (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <Panel
            title="Распределение долей по счетам"
            icon={Percent}
            count={context?.attributions.length || 0}
            action={
              canManage ? (
                <button
                  type="button"
                  onClick={() => openEditor("attribution")}
                  className={outlineBtn}
                >
                  <Plus className="size-3.5" />
                  Назначить долю
                </button>
              ) : undefined
            }
          >
            <div className="border-b border-[#EEF0F3] bg-[#FAFBFB] px-4 py-2.5 text-[12.5px] text-[#525866]">
              Явные доли нужны, если одну услугу в счёте выполняли несколько специалистов (например,
              хирург 70% и ассистент 30%). Если доли не заданы, 100% автоматически начисляется врачу
              счёта.
            </div>
            {(context?.attributions.length || 0) > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-[#EEF0F3] bg-[#FAFBFB] text-[11.5px] font-medium text-[#868C98]">
                      <th className="py-2.5 pr-3 pl-4">Сотрудник</th>
                      <th className="px-3 py-2.5">Счёт и позиция</th>
                      <th className="px-3 py-2.5 text-right">Доля</th>
                      {canManage && <th className="w-12 py-2.5 pr-4 pl-2" />}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF0F3]">
                    {context!.attributions.map((item) => (
                      <tr key={item.id} className="hover:bg-[#FAFBFB]">
                        <td className="py-2.5 pr-3 pl-4 font-medium text-[#111318]">
                          {item.employee_name}
                        </td>
                        <td className="px-3 py-2.5 text-[#525866]">
                          <span className="font-medium text-[#111318] tabular-nums">
                            Счёт №{item.invoice_id}
                          </span>
                          <span className="text-[#868C98]"> · </span>
                          <span>{item.item_name}</span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold text-[#0F766E] tabular-nums">
                          {Number(item.share_bps) / 100}%
                        </td>
                        {canManage && (
                          <td className="py-2.5 pr-4 pl-2 text-right">
                            <button
                              type="button"
                              aria-label="Удалить долю"
                              onClick={() =>
                                void submitMutation(
                                  `/api/payroll/attributions/${item.id}`,
                                  {},
                                  "DELETE",
                                )
                              }
                              className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md text-[#868C98] transition-colors hover:bg-[#FEF3F2] hover:text-[#B42318]"
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState
                title="Явные доли не назначены"
                description="Сейчас все услуги начисляются на 100% врачу, указанному в счёте."
              />
            )}
          </Panel>

          <Panel
            title="Праздничные даты"
            icon={CalendarDays}
            count={context?.holidays.length || 0}
            action={
              canManage ? (
                <button
                  type="button"
                  onClick={() => openEditor("holiday")}
                  className={outlineBtn}
                >
                  <Plus className="size-3.5" />
                  Добавить дату
                </button>
              ) : undefined
            }
          >
            <div className="border-b border-[#EEF0F3] bg-[#FAFBFB] px-4 py-2.5 text-[12.5px] text-[#525866]">
              В отмеченные дни для смен применяется праздничный коэффициент из ставки сотрудника.
            </div>
            {(context?.holidays.length || 0) > 0 ? (
              <div className="divide-y divide-[#EEF0F3]">
                {context!.holidays.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-[#FAFBFB]"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-medium text-[#111318]">
                        {item.name}
                      </div>
                      <div className="text-[12px] text-[#868C98] tabular-nums">
                        {formatPayrollDay(item.holiday_date, tz)}
                      </div>
                    </div>
                    {canManage && (
                      <button
                        type="button"
                        aria-label="Удалить дату"
                        onClick={() =>
                          void submitMutation(`/api/payroll/holidays/${item.id}`, {}, "DELETE")
                        }
                        className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-[#868C98] transition-colors hover:bg-[#FEF3F2] hover:text-[#B42318]"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState
                title="Праздничные даты не заданы"
                description="Добавьте государственные праздники, чтобы смены в эти дни рассчитывались с повышенным коэффициентом."
              />
            )}
          </Panel>
        </div>
      )}

      {/* Drawers */}
      <RunDetailDrawer
        detail={detail}
        timeZone={tz}
        canApprove={canApprove}
        canManage={canManage}
        busy={submitting}
        onClose={() => setDetail(null)}
        onAction={(action) => void handleRunAction(action)}
        onAdjust={(membershipId) =>
          openEditor("adjustment", membershipId ? { membershipId: String(membershipId) } : {})
        }
      />

      <EmployeeMotivationDrawer
        staff={selectedStaff}
        rates={selectedStaff ? ratesByMember.get(selectedStaff.id) || [] : []}
        rules={selectedStaff ? rulesByMember.get(selectedStaff.id) || [] : []}
        context={context}
        canManage={canManage}
        onClose={() => setSelectedStaffId(null)}
        onAddRate={(membershipId) => {
          setSelectedStaffId(null);
          openEditor("rate", { membershipId: String(membershipId) });
        }}
        onAddRule={(membershipId) => {
          setSelectedStaffId(null);
          openEditor("rule", { membershipId: String(membershipId) });
        }}
      />

      <PayrollEditorDrawer
        kind={editorKind}
        form={form}
        setForm={setForm}
        context={context}
        detail={detail}
        submitting={submitting}
        onClose={() => {
          setEditorKind(null);
          setForm({});
        }}
        onSubmit={handleEditorSubmit}
      />
    </div>
  );
}
