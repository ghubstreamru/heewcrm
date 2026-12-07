import { useMemo, useState } from "react";
import { CircleHelp } from "lucide-react";
import { formatIsoDateRu } from "@/lib/clinic-time";
import { cn } from "@/lib/utils";
import {
  ClinicOnboardingCard,
  type OnboardingStatus,
} from "@/components/dashboard/clinic-onboarding-card";

export interface ExecutiveDashboardData {
  generatedAt: string;
  period: {
    preset: "today" | "week" | "month";
    timeZone: string;
    asOf: string;
    start: string;
    end: string;
    localStart: string;
    localEndInclusive: string;
  };
  summary: {
    revenueTotal: number;
    paidTotal: number;
    debtTotal: number;
    openDebtTotal?: number;
    openDebtCount?: number;
    invoicesCount?: number;
    avgCheck: number;
    appointments: number;
    noShows: number;
  };
  comparison: {
    revenueTotal: number;
    paidTotal: number;
    debtTotal: number;
    avgCheck: number;
    appointments: number;
    noShows: number;
  };
  clinics: Array<{
    id: number;
    name: string;
    city: string;
    address: string;
    revenue: number;
    paid: number;
    debt: number;
    appointments: number;
    noShows: number;
    activeDoctors: number;
    criticalStock: number;
    occupancyPercent: number;
  }>;
  financeByDay: Array<{
    date: string;
    revenue: number;
    paid: number;
  }>;
  problems: {
    overdueInvoices: number;
    lowStockItems: number;
    unconfirmedAppointments: number;
    overdueTasks: number;
    emptySlotsToday: number;
    slotDurationMinutes: number;
  };
  debtors: Array<{
    id: number;
    clinicName: string;
    clientName: string;
    petName: string;
    amount: number;
    paidAmount: number;
    dueDate: string;
    status: string;
  }>;
  upcomingAppointments: Array<{
    id: number;
    clinicName: string;
    doctorName: string;
    clientName: string;
    petName: string;
    appointmentAt: string;
    status: string;
    confirmationStatus: string;
    amount: number;
  }>;
  lowStock: Array<{
    id: number;
    clinicName: string;
    title: string;
    quantity: number;
    minQuantity: number;
    unit: string;
  }>;
}

interface ExecutiveDashboardViewProps {
  data: ExecutiveDashboardData | null;
  period: "today" | "week" | "month";
  isLoading: boolean;
  onPeriodChange: (period: "today" | "week" | "month") => void;
  onRefresh: () => void;
  onExplain?: (widgetId: "overview" | "finance" | "clinics" | "schedule" | "stock") => void;
  navigate: (path: string) => void;
  onboarding?: OnboardingStatus | null;
  onboardingDismissed?: boolean;
  onOnboardingChange?: (next: OnboardingStatus) => void;
  onOnboardingDismiss?: () => void;
  onOpenAi?: () => void;
}

const fmtMoney = (value: number) =>
  `${new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 }).format(Math.round(Number(value) || 0))} ₽`;

const fmtNum = (value: number) =>
  new Intl.NumberFormat("ru-RU").format(Number(value) || 0);

const ruPluralRules = new Intl.PluralRules("ru-RU");
function pluralRu(count: number, one: string, few: string, many: string) {
  const form = ruPluralRules.select(Math.abs(count));
  if (form === "one") return `${fmtNum(count)} ${one}`;
  if (form === "few") return `${fmtNum(count)} ${few}`;
  return `${fmtNum(count)} ${many}`;
}

function cleanDoctorName(name: string | null | undefined) {
  return String(name || "")
    .replace(/^Д-р\s+/i, "")
    .replace(/\s*\([^)]*\)\s*$/, "")
    .trim();
}

const fmtDelta = (curr: number, prev: number) => {
  const c = Number(curr) || 0;
  const p = Number(prev) || 0;
  if (p === 0) {
    return c > 0
      ? { text: "+100%", tone: "positive" as const }
      : { text: "0%", tone: "neutral" as const };
  }
  const pct = Math.round(((c - p) / p) * 100);
  if (pct === 0) return { text: "0%", tone: "neutral" as const };
  return {
    text: `${pct > 0 ? "+" : ""}${pct}%`,
    tone: pct > 0 ? ("positive" as const) : ("negative" as const),
  };
};

const fmtTime = (iso: string, timeZone?: string) => {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString("ru-RU", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
  });
};

const fmtShortDate = (iso: string, timeZone?: string) => {
  if (!iso) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso.trim())) return formatIsoDateRu(iso);
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("ru-RU", {
    timeZone,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
};

const fmtPeriodRange = (period: ExecutiveDashboardData["period"]) => {
  const start = formatIsoDateRu(period.localStart);
  const end = formatIsoDateRu(period.localEndInclusive);
  return start === end ? start : `${start} — ${end}`;
};

function statusMeta(row: ExecutiveDashboardData["upcomingAppointments"][number]) {
  if (row.confirmationStatus === "confirmed") {
    return { dot: "bg-[#0F766E]", text: "Подтвержден" };
  }
  if (row.status === "in_progress") {
    return { dot: "bg-[#0F766E]", text: "На приеме" };
  }
  if (row.status === "cancelled" || row.status === "no_show") {
    return { dot: "bg-[#B42318]", text: row.status === "no_show" ? "Неявка" : "Отменен" };
  }
  return { dot: "bg-[#98A2B3]", text: "Ожидает подтверждения" };
}

export function ExecutiveDashboardView({
  data,
  period,
  isLoading,
  onPeriodChange,
  onRefresh,
  onExplain,
  navigate,
  onboarding,
  onboardingDismissed,
  onOnboardingChange,
  onOnboardingDismiss,
  onOpenAi,
}: ExecutiveDashboardViewProps) {
  const [rightTab, setRightTab] = useState<"debtors" | "stock">("debtors");
  const [hoveredChartIdx, setHoveredChartIdx] = useState<number | null>(null);
  const [tooltipPos, setTooltipPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const financeSeries = useMemo(() => {
    const raw = data?.financeByDay ?? [];
    if (!raw.length || !data?.period?.localStart || !data?.period?.localEndInclusive) {
      return raw;
    }
    const byDate = new Map(raw.map((item) => [String(item.date).slice(0, 10), item]));
    const start = new Date(`${data.period.localStart}T00:00:00Z`);
    const end = new Date(`${data.period.localEndInclusive}T00:00:00Z`);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
      return raw;
    }
    const filled: Array<{ date: string; revenue: number; paid: number }> = [];
    const cursor = new Date(start);
    let guard = 0;
    while (cursor <= end && guard < 62) {
      const iso = cursor.toISOString().slice(0, 10);
      const found = byDate.get(iso);
      filled.push({
        date: iso,
        revenue: Number(found?.revenue) || 0,
        paid: Number(found?.paid) || 0,
      });
      cursor.setUTCDate(cursor.getUTCDate() + 1);
      guard += 1;
    }
    return filled;
  }, [data?.financeByDay, data?.period?.localEndInclusive, data?.period?.localStart]);

  const chartGeometry = useMemo(() => {
    const W = 760;
    const H = 216;
    const padL = 48;
    const padR = 14;
    const padT = 14;
    const padB = 28;
    const chartW = W - padL - padR;
    const chartH = H - padT - padB;
    const rawMax = financeSeries.reduce(
      (max, item) => Math.max(max, Number(item.revenue) || 0, Number(item.paid) || 0),
      1000,
    );
    const stepUnit = rawMax > 40000 ? 5000 : rawMax > 10000 ? 2000 : 1000;
    const niceMax = Math.ceil(rawMax / (stepUnit * 4)) * stepUnit * 4;
    const step = financeSeries.length > 0 ? chartW / financeSeries.length : chartW;
    const barW = Math.min(22, Math.max(8, step * 0.36));
    return { W, H, padL, padR, padT, padB, chartW, chartH, niceMax, step, barW };
  }, [financeSeries]);

  const summary = data?.summary;
  const comparison = data?.comparison;
  const clinics = data?.clinics ?? [];
  const upcoming = data?.upcomingAppointments ?? [];
  const debtors = data?.debtors ?? [];
  const lowStock = data?.lowStock ?? [];
  const problems = data?.problems;

  const revDelta = summary && comparison ? fmtDelta(summary.revenueTotal, comparison.revenueTotal) : null;
  const apptDelta = summary && comparison ? fmtDelta(summary.appointments, comparison.appointments) : null;
  const paidRate =
    summary && summary.revenueTotal > 0
      ? Math.round((summary.paidTotal / summary.revenueTotal) * 100)
      : 0;
  const totalDoctors = clinics.reduce((acc, item) => acc + (Number(item.activeDoctors) || 0), 0);

  const attentionItems = problems
    ? [
        {
          key: "overdueInvoices",
          label: "Просроченные счета",
          count: Number(problems.overdueInvoices) || 0,
          critical: true,
          to: "/billing",
        },
        {
          key: "unconfirmed",
          label: "Неподтвержденные приемы",
          count: Number(problems.unconfirmedAppointments) || 0,
          critical: false,
          to: "/appointments",
        },
        {
          key: "tasks",
          label: "Просроченные задачи",
          count: Number(problems.overdueTasks) || 0,
          critical: true,
          to: "/tasks",
        },
        {
          key: "lowStock",
          label: "Низкий остаток",
          count: Number(problems.lowStockItems) || 0,
          critical: false,
          to: "/inventory",
        },
        {
          key: "slots",
          label: "Свободные слоты сегодня",
          count: Number(problems.emptySlotsToday) || 0,
          critical: false,
          to: "/appointments",
        },
      ].filter((item) => item.count > 0)
    : [];

  const isEmptyClinic =
    !isLoading && data && data.summary.appointments === 0 && data.summary.revenueTotal === 0;

  return (
    <div className="w-full max-w-none bg-[#F6F7F8] px-4 pb-9 pt-4 text-[#111318] lg:px-7 lg:pt-5">
      {/* Header */}
      <header className="mb-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-baseline gap-3">
          <h1
            className="text-[21px] font-semibold leading-tight tracking-[-0.02em] text-[#111318]"
            style={{ fontFamily: "var(--font-heading)" }}
          >
            Дашборд
          </h1>
          {data && (
            <span className="text-[13px] font-normal text-[#868C98]">
              {fmtPeriodRange(data.period)}
              {clinics.length > 0 ? ` · ${pluralRu(clinics.length, "филиал", "филиала", "филиалов")}` : ""}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div
            className="inline-flex rounded-lg bg-[#ECEEF2] p-[3px]"
            role="tablist"
            aria-label="Период дашборда"
          >
            {(
              [
                { id: "today", label: "Сегодня" },
                { id: "week", label: "7 дней" },
                { id: "month", label: "30 дней" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={period === opt.id}
                onClick={() => onPeriodChange(opt.id)}
                className={cn(
                  "rounded-[6px] px-3 py-1.5 text-[12.5px] font-medium transition-colors",
                  period === opt.id
                    ? "bg-white text-[#111318] shadow-[0_1px_2px_rgba(17,19,24,0.06)]"
                    : "text-[#525866] hover:text-[#111318]",
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onRefresh}
            disabled={isLoading}
            className="inline-flex h-[34px] items-center rounded-lg border border-[#E4E7EC] bg-white px-3.5 text-[13px] font-medium text-[#525866] transition-colors hover:border-[#CBD0D8] hover:text-[#111318] disabled:opacity-60"
          >
            {isLoading ? "Обновление..." : "Обновить"}
          </button>

          <button
            type="button"
            onClick={() => navigate("/appointments/new")}
            className="inline-flex h-[34px] items-center rounded-lg border border-[#111318] bg-[#111318] px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-[#232732]"
          >
            Новый прием
          </button>
        </div>
      </header>

      {isLoading && !data ? (
        <div className="flex h-64 items-center justify-center rounded-[10px] border border-[#E4E7EC] bg-white text-[13px] text-[#868C98]">
          Загрузка данных дашборда...
        </div>
      ) : !data || !summary ? (
        <div className="flex h-64 items-center justify-center rounded-[10px] border border-[#E4E7EC] bg-white text-[13px] text-[#868C98]">
          Данные дашборда недоступны
        </div>
      ) : (
        <>
          {/* Live clinic launch onboarding checklist */}
          {onboarding && !onboarding.allDone && !onboardingDismissed && onOnboardingChange && onOnboardingDismiss ? (
            <ClinicOnboardingCard
              status={onboarding}
              navigate={navigate}
              onUpdated={onOnboardingChange}
              onDismiss={onOnboardingDismiss}
              onOpenAi={onOpenAi}
            />
          ) : isEmptyClinic && !onboardingDismissed ? (
            <section className="mb-4 rounded-[10px] border border-[#E4E7EC] bg-white p-5">
              <div className="mb-3.5">
                <h2
                  className="text-[15px] font-semibold tracking-[-0.01em] text-[#111318]"
                  style={{ fontFamily: "var(--font-heading)" }}
                >
                  Быстрый старт клиники
                </h2>
                <p className="mt-1 text-[13px] text-[#525866]">
                  Основной филиал, склад и причины приема уже настроены. Выполните три шага для начала работы:
                </p>
              </div>
              <div className="grid gap-3 md:grid-cols-3">
                <div className="flex flex-col justify-between gap-3 rounded-lg border border-[#EEF0F3] bg-[#FAFBFB] p-3.5">
                  <div>
                    <p className="text-[13px] font-medium text-[#111318]">1. Добавьте первого клиента и питомца</p>
                    <p className="mt-1 text-[12px] text-[#525866]">Или создайте их прямо из формы записи на прием.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate("/clients")}
                    className="w-fit rounded-md border border-[#E4E7EC] bg-white px-3 py-1.5 text-[12.5px] font-medium text-[#111318] hover:border-[#CBD0D8]"
                  >
                    Открыть клиентов
                  </button>
                </div>
                <div className="flex flex-col justify-between gap-3 rounded-lg border border-[#EEF0F3] bg-[#FAFBFB] p-3.5">
                  <div>
                    <p className="text-[13px] font-medium text-[#111318]">2. Создайте первый прием</p>
                    <p className="mt-1 text-[12px] text-[#525866]">Выберите врача и слот в расписании клиники.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate("/appointments/new")}
                    className="w-fit rounded-md bg-[#111318] px-3 py-1.5 text-[12.5px] font-medium text-white hover:bg-[#232732]"
                  >
                    Новая запись
                  </button>
                </div>
                <div className="flex flex-col justify-between gap-3 rounded-lg border border-[#EEF0F3] bg-[#FAFBFB] p-3.5">
                  <div>
                    <p className="text-[13px] font-medium text-[#111318]">3. Настройте услуги и сотрудников</p>
                    <p className="mt-1 text-[12px] text-[#525866]">Добавьте прайс-лист и доступы для врачей.</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => navigate("/billing")}
                      className="rounded-md border border-[#E4E7EC] bg-white px-3 py-1.5 text-[12.5px] font-medium text-[#111318] hover:border-[#CBD0D8]"
                    >
                      Услуги
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate("/settings/access")}
                      className="rounded-md border border-[#E4E7EC] bg-white px-3 py-1.5 text-[12.5px] font-medium text-[#111318] hover:border-[#CBD0D8]"
                    >
                      Сотрудники
                    </button>
                  </div>
                </div>
              </div>
            </section>
          ) : null}

          {/* Unified Architectural KPI Strip */}
          <section
            aria-label="Ключевые показатели"
            className="mb-3.5 grid grid-cols-2 overflow-hidden rounded-[10px] border border-[#E4E7EC] bg-white md:grid-cols-3 xl:grid-cols-5"
          >
            <div className="flex min-w-0 flex-col gap-1.5 border-b border-r border-[#EEF0F3] px-5 py-4 xl:border-b-0">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-[12px] font-medium text-[#525866]">Выручка</span>
                {onExplain && (
                  <button
                    type="button"
                    onClick={() => onExplain("overview")}
                    className="text-[#868C98] hover:text-[#111318]"
                    aria-label="Как рассчитана сводка"
                    title="Как рассчитано"
                  >
                    <CircleHelp className="size-3.5" />
                  </button>
                )}
              </div>
              <span
                className="truncate text-[23px] font-semibold leading-[1.15] tracking-[-0.025em] text-[#111318] tabular-nums"
                style={{ fontFamily: "var(--font-heading)" }}
              >
                {fmtMoney(summary.revenueTotal)}
              </span>
              <span className="flex items-center gap-1.5 text-[12px] text-[#868C98] tabular-nums">
                {revDelta && (
                  <span
                    className={cn(
                      "font-medium",
                      revDelta.tone === "positive" && "text-[#0F766E]",
                      revDelta.tone === "negative" && "text-[#B42318]",
                    )}
                  >
                    {revDelta.text}
                  </span>
                )}
                <span>к пред. периоду</span>
              </span>
            </div>

            <div className="flex min-w-0 flex-col gap-1.5 border-b border-r border-[#EEF0F3] px-5 py-4 xl:border-b-0">
              <span className="truncate text-[12px] font-medium text-[#525866]">Оплачено</span>
              <span
                className="truncate text-[23px] font-semibold leading-[1.15] tracking-[-0.025em] text-[#111318] tabular-nums"
                style={{ fontFamily: "var(--font-heading)" }}
              >
                {fmtMoney(summary.paidTotal)}
              </span>
              <span className="text-[12px] text-[#868C98] tabular-nums">
                Оплачиваемость {paidRate}%
              </span>
            </div>

            <div className="flex min-w-0 flex-col gap-1.5 border-b border-r border-[#EEF0F3] px-5 py-4 xl:border-b-0">
              <span className="truncate text-[12px] font-medium text-[#525866]">
                Дебиторская задолженность
              </span>
              <span
                className={cn(
                  "truncate text-[23px] font-semibold leading-[1.15] tracking-[-0.025em] tabular-nums",
                  (summary.openDebtTotal ?? summary.debtTotal) > 0 ? "text-[#B42318]" : "text-[#111318]",
                )}
                style={{ fontFamily: "var(--font-heading)" }}
              >
                {fmtMoney(summary.openDebtTotal ?? summary.debtTotal)}
              </span>
              <span className="text-[12px] text-[#868C98] tabular-nums">
                {(summary.openDebtCount ?? debtors.length) > 0
                  ? `На текущий момент · ${pluralRu(summary.openDebtCount ?? debtors.length, "открытый счёт", "открытых счёта", "открытых счетов")}`
                  : "Открытой задолженности нет"}
              </span>
            </div>

            <div className="flex min-w-0 flex-col gap-1.5 border-r border-[#EEF0F3] px-5 py-4">
              <span className="truncate text-[12px] font-medium text-[#525866]">Приемы</span>
              <span
                className="truncate text-[23px] font-semibold leading-[1.15] tracking-[-0.025em] text-[#111318] tabular-nums"
                style={{ fontFamily: "var(--font-heading)" }}
              >
                {fmtNum(summary.appointments)}
              </span>
              <span className="flex items-center gap-1.5 text-[12px] text-[#868C98] tabular-nums">
                {apptDelta && (
                  <span
                    className={cn(
                      "font-medium",
                      apptDelta.tone === "positive" && "text-[#0F766E]",
                      apptDelta.tone === "negative" && "text-[#B42318]",
                    )}
                  >
                    {apptDelta.text}
                  </span>
                )}
                <span>· неявки: {fmtNum(summary.noShows)}</span>
              </span>
            </div>

            <div className="flex min-w-0 flex-col gap-1.5 px-5 py-4">
              <span className="truncate text-[12px] font-medium text-[#525866]">Средний чек</span>
              <span
                className="truncate text-[23px] font-semibold leading-[1.15] tracking-[-0.025em] text-[#111318] tabular-nums"
                style={{ fontFamily: "var(--font-heading)" }}
              >
                {fmtMoney(summary.avgCheck)}
              </span>
              <span className="text-[12px] text-[#868C98] tabular-nums">
                {summary.invoicesCount && summary.invoicesCount > 0
                  ? pluralRu(summary.invoicesCount, "счёт за период", "счёта за период", "счетов за период")
                  : "По счетам периода"}
              </span>
            </div>
          </section>

          {/* Quiet Operational Attention Strip */}
          {attentionItems.length > 0 && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[#E4E7EC] bg-white px-4 py-2.5 lg:px-5">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
                {attentionItems.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => navigate(item.to)}
                    className="inline-flex items-center gap-2 text-[12.5px] text-[#525866] transition-colors hover:text-[#111318]"
                  >
                    <span
                      className={cn(
                        "size-1.5 shrink-0 rounded-full",
                        item.critical ? "bg-[#B42318]" : "bg-[#98A2B3]",
                      )}
                    />
                    <span>{item.label}:</span>
                    <strong
                      className={cn(
                        "font-semibold tabular-nums",
                        item.critical ? "text-[#B42318]" : "text-[#111318]",
                      )}
                    >
                      {fmtNum(item.count)}
                    </strong>
                  </button>
                ))}
              </div>
              <span className="text-[12px] text-[#868C98] tabular-nums">
                Обновлено {fmtTime(data.generatedAt, data.period.timeZone)}
              </span>
            </div>
          )}

          {/* Top Analytical Row: 8 cols Chart + 4 cols Branches */}
          <div className="mb-4 grid grid-cols-1 gap-4 xl:grid-cols-12">
            <section className="flex min-w-0 flex-col rounded-[10px] border border-[#E4E7EC] bg-white xl:col-span-8">
              <div className="flex min-h-[50px] items-center justify-between gap-3 border-b border-[#EEF0F3] px-5 py-3">
                <div className="flex items-center gap-2">
                  <h2
                    className="text-[14px] font-semibold tracking-[-0.01em] text-[#111318]"
                    style={{ fontFamily: "var(--font-heading)" }}
                  >
                    Динамика выручки и оплат
                  </h2>
                  {onExplain && (
                    <button
                      type="button"
                      onClick={() => onExplain("finance")}
                      className="text-[#868C98] hover:text-[#111318]"
                      aria-label="Как рассчитана динамика"
                      title="Как рассчитано"
                    >
                      <CircleHelp className="size-3.5" />
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-4 text-[12px] text-[#525866]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2.5 rounded-[2px] bg-[#D5DAE2]" />
                    Начислено
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2.5 rounded-[2px] bg-[#0F766E]" />
                    Оплачено
                  </span>
                </div>
              </div>

              <div className="relative flex flex-1 flex-col justify-between px-5 pb-3.5 pt-4">
                {financeSeries.length === 0 ? (
                  <div className="py-12 text-center text-[13px] text-[#868C98]">
                    Нет финансовых данных за выбранный период
                  </div>
                ) : (
                  <>
                    <svg
                      viewBox={`0 0 ${chartGeometry.W} ${chartGeometry.H}`}
                      className="block h-[220px] w-full"
                      preserveAspectRatio="none"
                      onMouseLeave={() => setHoveredChartIdx(null)}
                    >
                      {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
                        const y =
                          chartGeometry.padT +
                          chartGeometry.chartH -
                          ratio * chartGeometry.chartH;
                        const val = Math.round(chartGeometry.niceMax * ratio);
                        const label = val >= 1000 ? `${Math.round(val / 1000)}k` : String(val);
                        return (
                          <g key={ratio}>
                            <line
                              x1={chartGeometry.padL}
                              y1={y}
                              x2={chartGeometry.W - chartGeometry.padR}
                              y2={y}
                              stroke="#EEF0F3"
                              strokeWidth="1"
                            />
                            <text
                              x={chartGeometry.padL - 8}
                              y={y + 4}
                              textAnchor="end"
                              fill="#868C98"
                              fontSize="10.5"
                              className="tabular-nums"
                            >
                              {label}
                            </text>
                          </g>
                        );
                      })}

                      {financeSeries.map((item, idx) => {
                        const rev = Number(item.revenue) || 0;
                        const paid = Number(item.paid) || 0;
                        const cx =
                          chartGeometry.padL +
                          idx * chartGeometry.step +
                          chartGeometry.step / 2;
                        const revH = Math.max(0, (rev / chartGeometry.niceMax) * chartGeometry.chartH);
                        const paidH = Math.max(0, (paid / chartGeometry.niceMax) * chartGeometry.chartH);
                        const showLabel =
                          financeSeries.length <= 10 ||
                          idx % Math.ceil(financeSeries.length / 8) === 0 ||
                          idx === financeSeries.length - 1;
                        return (
                          <g
                            key={item.date}
                            className="cursor-pointer"
                            onMouseMove={(e) => {
                              const rect = e.currentTarget.ownerSVGElement?.getBoundingClientRect();
                              if (!rect) return;
                              setHoveredChartIdx(idx);
                              setTooltipPos({
                                x: Math.min(rect.width - 176, Math.max(8, e.clientX - rect.left + 12)),
                                y: Math.max(8, e.clientY - rect.top - 56),
                              });
                            }}
                          >
                            <rect
                              x={cx - chartGeometry.step / 2}
                              y={chartGeometry.padT}
                              width={chartGeometry.step}
                              height={chartGeometry.chartH}
                              fill={hoveredChartIdx === idx ? "rgba(17, 19, 24, 0.03)" : "transparent"}
                            />
                            {revH > 0 && (
                              <rect
                                x={cx - chartGeometry.barW - 1}
                                y={chartGeometry.padT + chartGeometry.chartH - revH}
                                width={chartGeometry.barW}
                                height={revH}
                                rx="2"
                                fill="#D5DAE2"
                              />
                            )}
                            {paidH > 0 && (
                              <rect
                                x={cx + 1}
                                y={chartGeometry.padT + chartGeometry.chartH - paidH}
                                width={chartGeometry.barW}
                                height={paidH}
                                rx="2"
                                fill="#0F766E"
                              />
                            )}
                            {showLabel && (
                              <text
                                x={cx}
                                y={chartGeometry.H - 8}
                                textAnchor="middle"
                                fill="#868C98"
                                fontSize="10.5"
                              >
                                {fmtShortDate(item.date)}
                              </text>
                            )}
                          </g>
                        );
                      })}
                    </svg>

                    {hoveredChartIdx !== null && financeSeries[hoveredChartIdx] && (
                      <div
                        className="pointer-events-none absolute z-20 whitespace-nowrap rounded-md bg-[#111318] px-2.5 py-2 text-[12px] leading-snug text-white shadow-sm"
                        style={{ left: tooltipPos.x, top: tooltipPos.y }}
                      >
                        <div className="mb-0.5 font-semibold">
                          {fmtShortDate(financeSeries[hoveredChartIdx].date)}
                        </div>
                        <div className="tabular-nums text-white/80">
                          Начислено: {fmtMoney(financeSeries[hoveredChartIdx].revenue)}
                        </div>
                        <div className="tabular-nums text-white">
                          Оплачено: {fmtMoney(financeSeries[hoveredChartIdx].paid)}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            </section>

            <section className="flex min-w-0 flex-col rounded-[10px] border border-[#E4E7EC] bg-white xl:col-span-4">
              <div className="flex min-h-[50px] items-center justify-between gap-3 border-b border-[#EEF0F3] px-5 py-3">
                <div className="flex items-baseline gap-2">
                  <h2
                    className="text-[14px] font-semibold tracking-[-0.01em] text-[#111318]"
                    style={{ fontFamily: "var(--font-heading)" }}
                  >
                    Филиалы и загрузка
                  </h2>
                  {totalDoctors > 0 && (
                    <span className="text-[12px] text-[#868C98] tabular-nums">
                      · {pluralRu(totalDoctors, "врач в смене", "врача в смене", "врачей в смене")}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => navigate("/settings")}
                  className="text-[12.5px] font-medium text-[#525866] hover:text-[#111318]"
                >
                  Управление
                </button>
              </div>
              <div className="flex flex-col divide-y divide-[#EEF0F3]">
                {clinics.length === 0 ? (
                  <div className="py-10 text-center text-[13px] text-[#868C98]">
                    Нет активных филиалов
                  </div>
                ) : (
                  clinics.map((clinic) => (
                    <div key={clinic.id} className="flex flex-col gap-1.5 px-5 py-3.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-[13.5px] font-medium text-[#111318]">
                          {clinic.name}
                        </span>
                        <span className="shrink-0 text-[13.5px] font-semibold text-[#111318] tabular-nums">
                          {fmtMoney(clinic.revenue)}
                        </span>
                      </div>
                      <div className="h-[3px] w-full overflow-hidden rounded-full bg-[#ECEEF2]">
                        <div
                          className="h-full rounded-full bg-[#0F766E]"
                          style={{
                            width: `${Math.min(100, Math.max(0, Number(clinic.occupancyPercent) || 0))}%`,
                          }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[12px] text-[#868C98] tabular-nums">
                        <span className="truncate">
                          {clinic.city || clinic.address || "Основной филиал"} ·{" "}
                          {pluralRu(clinic.appointments, "приём", "приёма", "приёмов")}
                        </span>
                        <span className="shrink-0">
                          {Number(clinic.occupancyPercent) > 0
                            ? `Загрузка ${Math.round(Number(clinic.occupancyPercent))}%`
                            : "Смены не заданы"}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>

          {/* Bottom Operational Row: 7 cols Upcoming Appointments + 5 cols Debtors/Stock */}
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
            <section className="flex min-w-0 flex-col rounded-[10px] border border-[#E4E7EC] bg-white xl:col-span-7">
              <div className="flex min-h-[50px] items-center justify-between gap-3 border-b border-[#EEF0F3] px-5 py-3">
                <h2
                  className="text-[14px] font-semibold tracking-[-0.01em] text-[#111318]"
                  style={{ fontFamily: "var(--font-heading)" }}
                >
                  Ближайшие приемы
                </h2>
                <button
                  type="button"
                  onClick={() => navigate("/appointments")}
                  className="text-[12.5px] font-medium text-[#525866] hover:text-[#111318]"
                >
                  Все приемы
                </button>
              </div>
              <div className="w-full overflow-x-auto">
                {upcoming.length === 0 ? (
                  <div className="py-10 text-center text-[13px] text-[#868C98]">
                    На ближайшее время приемов нет
                  </div>
                ) : (
                  <table className="w-full border-collapse text-[13px]">
                    <thead>
                      <tr className="border-b border-[#EEF0F3] bg-[#FAFBFB] text-left text-[11.5px] font-medium text-[#868C98]">
                        <th className="whitespace-nowrap px-4 py-2.5 font-medium">Время</th>
                        <th className="whitespace-nowrap px-4 py-2.5 font-medium">Пациент и клиент</th>
                        <th className="whitespace-nowrap px-4 py-2.5 font-medium">Врач / Филиал</th>
                        <th className="whitespace-nowrap px-4 py-2.5 font-medium">Статус</th>
                        <th className="whitespace-nowrap px-4 py-2.5 text-right font-medium">Сумма</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EEF0F3]">
                      {upcoming.slice(0, 7).map((row) => {
                        const st = statusMeta(row);
                        return (
                          <tr
                            key={row.id}
                            onClick={() => navigate(`/appointments/${row.id}`)}
                            className="cursor-pointer transition-colors hover:bg-[#F9FAFB]"
                          >
                            <td className="whitespace-nowrap px-4 py-2.5 tabular-nums">
                              <strong className="font-semibold text-[#111318]">
                                {fmtTime(row.appointmentAt, data.period.timeZone)}
                              </strong>
                              <span className="mt-0.5 block text-[12px] text-[#868C98]">
                                {fmtShortDate(row.appointmentAt, data.period.timeZone)}
                              </span>
                            </td>
                            <td className="px-4 py-2.5">
                              <strong className="font-medium text-[#111318]">
                                {row.petName || "Пациент"}
                              </strong>
                              <span className="mt-0.5 block text-[12px] text-[#868C98]">
                                {row.clientName || "—"}
                              </span>
                            </td>
                            <td className="px-4 py-2.5 text-[#111318]">
                              {cleanDoctorName(row.doctorName) || "Не назначен"}
                              <span className="mt-0.5 block text-[12px] text-[#868C98]">
                                {row.clinicName}
                              </span>
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5">
                              <span className="inline-flex items-center gap-1.5 text-[12px] text-[#525866]">
                                <span className={cn("size-1.5 rounded-full", st.dot)} />
                                {st.text}
                              </span>
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5 text-right font-medium text-[#111318] tabular-nums">
                              {fmtMoney(row.amount)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </section>

            <section className="flex min-w-0 flex-col rounded-[10px] border border-[#E4E7EC] bg-white xl:col-span-5">
              <div className="flex min-h-[50px] items-center justify-between gap-3 border-b border-[#EEF0F3] px-5">
                <div className="flex items-center gap-5" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={rightTab === "debtors"}
                    onClick={() => setRightTab("debtors")}
                    className={cn(
                      "inline-flex items-center gap-1.5 border-b-2 py-3.5 text-[13.5px] font-medium transition-colors",
                      rightTab === "debtors"
                        ? "border-[#111318] text-[#111318]"
                        : "border-transparent text-[#868C98] hover:text-[#525866]",
                    )}
                  >
                    <span>Дебиторка</span>
                    <span className="rounded-full bg-[#F0F2F5] px-1.5 py-0.5 text-[11px] text-[#525866] tabular-nums">
                      {debtors.length}
                    </span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={rightTab === "stock"}
                    onClick={() => setRightTab("stock")}
                    className={cn(
                      "inline-flex items-center gap-1.5 border-b-2 py-3.5 text-[13.5px] font-medium transition-colors",
                      rightTab === "stock"
                        ? "border-[#111318] text-[#111318]"
                        : "border-transparent text-[#868C98] hover:text-[#525866]",
                    )}
                  >
                    <span>Низкий остаток</span>
                    <span className="rounded-full bg-[#F0F2F5] px-1.5 py-0.5 text-[11px] text-[#525866] tabular-nums">
                      {lowStock.length}
                    </span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => navigate(rightTab === "debtors" ? "/billing" : "/inventory")}
                  className="text-[12.5px] font-medium text-[#525866] hover:text-[#111318]"
                >
                  {rightTab === "debtors" ? "Все счета" : "Склад"}
                </button>
              </div>

              <div className="w-full overflow-x-auto">
                {rightTab === "debtors" ? (
                  debtors.length === 0 ? (
                    <div className="py-10 text-center text-[13px] text-[#868C98]">
                      Открытой задолженности нет
                    </div>
                  ) : (
                    <table className="w-full border-collapse text-[13px]">
                      <thead>
                        <tr className="border-b border-[#EEF0F3] bg-[#FAFBFB] text-left text-[11.5px] font-medium text-[#868C98]">
                          <th className="whitespace-nowrap px-4 py-2.5 font-medium">Клиент / Питомец</th>
                          <th className="whitespace-nowrap px-4 py-2.5 font-medium">Срок</th>
                          <th className="whitespace-nowrap px-4 py-2.5 text-right font-medium">Остаток долга</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EEF0F3]">
                        {debtors.slice(0, 7).map((row) => {
                          const debt = Math.max(0, (Number(row.amount) || 0) - (Number(row.paidAmount) || 0));
                          return (
                            <tr
                              key={row.id}
                              onClick={() => navigate("/billing")}
                              className="cursor-pointer transition-colors hover:bg-[#F9FAFB]"
                            >
                              <td className="px-4 py-2.5">
                                <strong className="font-medium text-[#111318]">
                                  {row.clientName || "Клиент"}
                                </strong>
                                <span className="mt-0.5 block text-[12px] text-[#868C98]">
                                  {row.petName}
                                  {row.clinicName ? ` · ${row.clinicName}` : ""}
                                </span>
                              </td>
                              <td className="whitespace-nowrap px-4 py-2.5 text-[#525866] tabular-nums">
                                {row.dueDate ? fmtShortDate(row.dueDate) : "—"}
                              </td>
                              <td className="whitespace-nowrap px-4 py-2.5 text-right font-semibold text-[#B42318] tabular-nums">
                                {fmtMoney(debt)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )
                ) : lowStock.length === 0 ? (
                  <div className="py-10 text-center text-[13px] text-[#868C98]">
                    Все складские позиции в норме
                  </div>
                ) : (
                  <table className="w-full border-collapse text-[13px]">
                    <thead>
                      <tr className="border-b border-[#EEF0F3] bg-[#FAFBFB] text-left text-[11.5px] font-medium text-[#868C98]">
                        <th className="whitespace-nowrap px-4 py-2.5 font-medium">Позиция</th>
                        <th className="whitespace-nowrap px-4 py-2.5 text-right font-medium">Остаток</th>
                        <th className="whitespace-nowrap px-4 py-2.5 text-right font-medium">Мин.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EEF0F3]">
                      {lowStock.slice(0, 7).map((item) => (
                        <tr
                          key={item.id}
                          onClick={() => navigate("/inventory")}
                          className="cursor-pointer transition-colors hover:bg-[#F9FAFB]"
                        >
                          <td className="px-4 py-2.5">
                            <strong className="font-medium text-[#111318]">{item.title}</strong>
                            <span className="mt-0.5 block text-[12px] text-[#868C98]">
                              {item.clinicName}
                            </span>
                          </td>
                          <td
                            className={cn(
                              "whitespace-nowrap px-4 py-2.5 text-right font-semibold tabular-nums",
                              Number(item.quantity) <= 0 ? "text-[#B42318]" : "text-[#111318]",
                            )}
                          >
                            {fmtNum(item.quantity)} {item.unit}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-right text-[#868C98] tabular-nums">
                            {fmtNum(item.minQuantity)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
