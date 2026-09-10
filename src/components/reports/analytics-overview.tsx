import { useState, useEffect, useCallback } from "react";
import { format, parseISO } from "date-fns";
import { ru } from "date-fns/locale";
import {
  TrendingUp,
  TrendingDown,
  Minus,
  RefreshCw,
  Building2,
  Calendar as CalendarIcon,
  HelpCircle,
  Link2,
  Unlink,
  CheckCircle2,
  AlertTriangle,
  Info,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { AnalyticsTimelineChart, type TimelinePoint } from "./analytics-timeline-chart";

type Delta = {
  diff: number;
  percent: number;
  trend: "up" | "down" | "neutral";
};

type PnlSection = {
  title: string;
  amount: number;
  previous: number;
  delta: Delta;
  share: number;
  items?: Array<{ label: string; amount: number }>;
  diffLabel?: string;
};

type AuditItem = {
  title: string;
  formula: string;
  sourceTables: Array<{
    name: string;
    rowsCount: number;
    sum: number;
    fee?: number;
  }>;
  breakdown: Array<{
    label: string;
    amount: number;
    source?: string;
    rate?: string;
  }>;
  warning?: string | null;
  status: "verified" | "partial";
};

type OverviewData = {
  clinic: {
    id: number;
    name: string;
    timeZone: string;
  };
  period: {
    start: string;
    end: string;
    compareStart: string;
    compareEnd: string;
  };
  pnl: {
    income: PnlSection;
    mainExpenses: PnlSection;
    additionalExpenses: PnlSection;
    profit: PnlSection;
  };
  kpis: {
    revenue: { current: number; previous: number; delta: Delta };
    averageCheck: { current: number; previous: number; delta: Delta };
    appointments: { current: number; previous: number; delta: Delta };
    patients: { current: number; previous: number; delta: Delta };
  };
  calculationAudit?: {
    revenue: AuditItem;
    cogs: AuditItem;
    acquiring: AuditItem;
    opex: AuditItem;
    profit: AuditItem;
  };
  salesChannels: Array<{
    key: string;
    label: string;
    count: number;
    revenue: number;
    share: number;
  }>;
  timeline: TimelinePoint[];
  doctorStats: Array<{
    doctorName: string;
    appointmentsCount: number;
    revenue: number;
    averageCheck: number;
  }>;
  topServices: Array<{
    name: string;
    type: string;
    count: number;
    revenue: number;
  }>;
  attentionSignals: Array<{
    type: "warning" | "danger" | "success" | "info";
    category: string;
    title: string;
    description: string;
  }>;
  branches: Array<{
    id: number;
    name: string;
  }>;
};

export function AnalyticsOverview() {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<OverviewData | null>(null);

  // Вспомогательный метод получения локальной строки даты YYYY-MM-DD
  const toLocalDateString = (d: Date): string => {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  };

  // Выбранные даты (текущий период и период сравнения)
  const [startDate, setStartDate] = useState<string>(() => {
    const now = new Date();
    return toLocalDateString(new Date(now.getFullYear(), now.getMonth(), 1));
  });
  const [endDate, setEndDate] = useState<string>(() => {
    const now = new Date();
    return toLocalDateString(new Date(now.getFullYear(), now.getMonth() + 1, 0));
  });

  const [compareStartDate, setCompareStartDate] = useState<string>("");
  const [compareEndDate, setCompareEndDate] = useState<string>("");
  const [linkPeriods, setLinkPeriods] = useState<boolean>(true); // Связь периодов замкнута по умолчанию
  const compareEnabled = true;

  // Пресет периода
  const [activePreset, setActivePreset] = useState<string>("month");

  // Фильтры
  const [branchFilter, setBranchFilter] = useState<string>("all");
  const [channelFilter, setChannelFilter] = useState<string>("all");
  const [chartMetric, setChartMetric] = useState<"revenue" | "appointments">("revenue");
  const [tableTab, setTableTab] = useState<"doctors" | "services" | "daily">("doctors");

  // Модалка аудита расчетов
  const [auditMetricKey, setAuditMetricKey] = useState<keyof NonNullable<OverviewData["calculationAudit"]> | null>(null);

  // Вычисление дат пресета
  const applyPreset = (preset: string) => {
    setActivePreset(preset);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    let start = new Date(today);
    let end = new Date(today);

    if (preset === "today") {
      // today
    } else if (preset === "yesterday") {
      start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
      end = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
    } else if (preset === "7days") {
      start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6);
    } else if (preset === "30days") {
      start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 29);
    } else if (preset === "month") {
      start = new Date(now.getFullYear(), now.getMonth(), 1);
      end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    } else if (preset === "last_month") {
      start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      end = new Date(now.getFullYear(), now.getMonth(), 0);
    }

    const sIso = toLocalDateString(start);
    const eIso = toLocalDateString(end);
    setStartDate(sIso);
    setEndDate(eIso);

    if (linkPeriods) {
      const durationMs = end.getTime() - start.getTime();
      const compS = new Date(start.getTime() - durationMs - 86400000);
      const compE = new Date(start.getTime() - 86400000);
      setCompareStartDate(toLocalDateString(compS));
      setCompareEndDate(toLocalDateString(compE));
    }
  };

  // Пересчет дат сравнения при ручном изменении дат текущего периода (если цепь замкнута)
  const handleStartDateChange = (val: string) => {
    setStartDate(val);
    setActivePreset("custom");
    if (linkPeriods && val && endDate) {
      const s = new Date(val);
      const e = new Date(endDate);
      const dur = e.getTime() - s.getTime();
      if (!Number.isNaN(dur) && dur >= 0) {
        setCompareStartDate(toLocalDateString(new Date(s.getTime() - dur - 86400000)));
        setCompareEndDate(toLocalDateString(new Date(s.getTime() - 86400000)));
      }
    }
  };

  const handleEndDateChange = (val: string) => {
    setEndDate(val);
    setActivePreset("custom");
    if (linkPeriods && startDate && val) {
      const s = new Date(startDate);
      const e = new Date(val);
      const dur = e.getTime() - s.getTime();
      if (!Number.isNaN(dur) && dur >= 0) {
        setCompareStartDate(toLocalDateString(new Date(s.getTime() - dur - 86400000)));
        setCompareEndDate(toLocalDateString(new Date(s.getTime() - 86400000)));
      }
    }
  };

  const loadData = useCallback(async () => {
    if (!startDate || !endDate) return;
    setLoading(true);
    try {
      const params = new URLSearchParams({
        startDate,
        endDate,
      });
      if (compareEnabled) {
        if (compareStartDate) params.set("compareStartDate", compareStartDate);
        if (compareEndDate) params.set("compareEndDate", compareEndDate);
      }
      if (branchFilter !== "all") {
        params.set("branchId", branchFilter);
      }

      const res = await fetch(`/api/analytics/overview?${params.toString()}`, {
        credentials: "same-origin",
      });
      if (!res.ok) {
        throw new Error("Не удалось загрузить данные аналитики");
      }
      const json = await res.json();
      setData(json);

      // Синхронизация дат сравнения при первом ответе
      if (!compareStartDate && json.period?.compareStart) {
        setCompareStartDate(json.period.compareStart);
      }
      if (!compareEndDate && json.period?.compareEnd) {
        setCompareEndDate(json.period.compareEnd);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Ошибка загрузки аналитики";
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate, compareStartDate, compareEndDate, compareEnabled, branchFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const formatMoney = (val: number) =>
    `${new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 }).format(val)} ₽`;

  const renderDelta = (delta: Delta, invertColors = false) => {
    const isUp = delta.trend === "up";
    const isDown = delta.trend === "down";

    let colorClass = "text-slate-400";
    if (isUp) {
      colorClass = invertColors ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400";
    } else if (isDown) {
      colorClass = invertColors ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400";
    }

    return (
      <span className={`inline-flex items-center gap-0.5 font-sans font-medium text-xs tabular-nums ${colorClass}`}>
        {isUp && <TrendingUp className="size-3.5 stroke-[2.5]" />}
        {isDown && <TrendingDown className="size-3.5 stroke-[2.5]" />}
        {!isUp && !isDown && <Minus className="size-3.5" />}
        {delta.percent > 0 ? `${delta.percent}%` : `${Math.abs(delta.percent)}%`}
      </span>
    );
  };

  const activeAudit = auditMetricKey && data?.calculationAudit ? data.calculationAudit[auditMetricKey] : null;

  return (
    <div className="space-y-4 text-xs font-sans pb-28">
      {/* 1. Верхняя панель фильтров и управление датами */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 pb-3 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-2">
          {/* Канал записи */}
          <Select value={channelFilter} onValueChange={(val) => setChannelFilter(val || "all")}>
            <SelectTrigger className="h-8 w-36 rounded-md border-slate-200 bg-white text-xs font-medium dark:border-slate-700 dark:bg-slate-900 shadow-2xs">
              <SelectValue>
                {channelFilter === "all"
                  ? "Все каналы"
                  : channelFilter === "site"
                  ? "Онлайн-запись"
                  : channelFilter === "phone"
                  ? "Регистратура"
                  : channelFilter === "vk"
                  ? "ВКонтакте"
                  : channelFilter === "telegram"
                  ? "Telegram"
                  : channelFilter}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Все каналы</SelectItem>
              <SelectItem value="site">Онлайн-запись</SelectItem>
              <SelectItem value="phone">Регистратура</SelectItem>
              <SelectItem value="vk">ВКонтакте</SelectItem>
              <SelectItem value="telegram">Telegram</SelectItem>
            </SelectContent>
          </Select>

          {/* Филиал */}
          {data?.branches && data.branches.length > 0 && (
            <Select value={branchFilter} onValueChange={(val) => setBranchFilter(val || "all")}>
              <SelectTrigger className="h-8 w-40 rounded-md border-slate-200 bg-white text-xs font-medium dark:border-slate-700 dark:bg-slate-900 shadow-2xs">
                <Building2 className="size-3.5 mr-1 text-slate-400" />
                <SelectValue>
                  {branchFilter === "all"
                    ? "Все филиалы"
                    : data.branches.find((b) => String(b.id) === branchFilter)?.name || "Филиал"}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Все филиалы</SelectItem>
                {data.branches.map((b) => (
                  <SelectItem key={b.id} value={String(b.id)}>
                    {b.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          {/* Быстрые пресеты */}
          <div className="inline-flex h-8 rounded-md border border-slate-200 bg-slate-50/80 p-0.5 dark:border-slate-800 dark:bg-slate-900 shadow-2xs">
            {[
              { key: "today", label: "Сегодня" },
              { key: "yesterday", label: "Вчера" },
              { key: "7days", label: "7 дней" },
              { key: "30days", label: "30 дней" },
              { key: "month", label: "Этот месяц" },
              { key: "last_month", label: "Прошлый месяц" },
            ].map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => applyPreset(p.key)}
                className={`rounded px-2.5 text-xs font-medium transition-all ${
                  activePreset === p.key
                    ? "bg-white text-blue-600 shadow-xs font-semibold dark:bg-slate-800 dark:text-blue-400"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* Интерактивный DateRangePicker и управление сравнением */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Плашка текущего периода (клик открывает Popover выбора дат) */}
          <Popover>
            <PopoverTrigger
              className="flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-slate-700 hover:bg-slate-50 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 shadow-2xs transition-colors cursor-pointer"
              title="Нажмите для изменения диапазона дат"
            >
              <CalendarIcon className="size-3.5 text-blue-500" />
              <span className="font-medium text-slate-500">Период:</span>
              <span className="font-mono tabular-nums font-semibold">{startDate} — {endDate}</span>
            </PopoverTrigger>
            <PopoverContent className="w-auto min-w-[300px] p-3 space-y-3" align="end">
              <div className="pb-2 border-b border-slate-100 dark:border-slate-800 space-y-1">
                <div className="font-semibold text-xs text-foreground">Диапазон текущего периода</div>
                <div className="text-[11px] font-mono text-blue-600 dark:text-blue-400 bg-blue-50/70 dark:bg-blue-950/40 px-2 py-0.5 rounded w-fit">
                  {startDate} — {endDate}
                </div>
              </div>
              <div className="flex justify-center">
                <Calendar
                  mode="range"
                  selected={
                    startDate && endDate
                      ? { from: parseISO(startDate), to: parseISO(endDate) }
                      : startDate
                      ? { from: parseISO(startDate), to: undefined }
                      : undefined
                  }
                  onSelect={(range) => {
                    if (range?.from) {
                      const fromStr = format(range.from, "yyyy-MM-dd");
                      if (range.to) {
                        const toStr = format(range.to, "yyyy-MM-dd");
                        handleStartDateChange(fromStr);
                        handleEndDateChange(toStr);
                      } else {
                        handleStartDateChange(fromStr);
                      }
                    }
                  }}
                  locale={ru}
                  weekStartsOn={1}
                />
              </div>
              <div className="pt-2 flex items-center justify-between border-t border-slate-100 dark:border-slate-800">
                <span className="text-[11px] text-muted-foreground">Выберите даты</span>
                <Button size="sm" className="h-7 text-xs" onClick={() => loadData()}>
                  Применить
                </Button>
              </div>
            </PopoverContent>
          </Popover>

          {/* Кнопка блокировки/разблокировки связи периодов */}
          <button
            type="button"
            onClick={() => setLinkPeriods(!linkPeriods)}
            title={
              linkPeriods
                ? "Связь активна: период сравнения автоматически повторяет длительность текущего"
                : "Связь отключена: вы можете вручную выбрать произвольные даты для сравнения"
            }
            className={`rounded-md border p-1.5 transition-colors ${
              linkPeriods
                ? "border-blue-300 bg-blue-50 text-blue-600 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-400"
                : "border-amber-300 bg-amber-50 text-amber-600 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-400"
            }`}
          >
            {linkPeriods ? <Link2 className="size-3.5" /> : <Unlink className="size-3.5" />}
          </button>

          {/* Плашка периода сравнения */}
          {compareEnabled && (
            <Popover>
              <PopoverTrigger
                disabled={linkPeriods}
                className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs shadow-2xs transition-colors ${
                  linkPeriods
                    ? "border-slate-200 bg-slate-50/70 text-slate-500 dark:border-slate-800 dark:bg-slate-900/50 cursor-default"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 cursor-pointer"
                }`}
                title={linkPeriods ? "Связан с текущим периодом" : "Нажмите для выбора дат сравнения"}
              >
                <span className="font-medium text-slate-400">Сравнение:</span>
                <span className="font-mono tabular-nums font-semibold">
                  {compareStartDate || "—"} — {compareEndDate || "—"}
                </span>
              </PopoverTrigger>
              {!linkPeriods && (
                <PopoverContent className="w-auto min-w-[300px] p-3 space-y-3" align="end">
                  <div className="pb-2 border-b border-slate-100 dark:border-slate-800 space-y-1">
                    <div className="font-semibold text-xs text-foreground">Диапазон для сравнения</div>
                    <div className="text-[11px] font-mono text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded w-fit">
                      {compareStartDate || "—"} — {compareEndDate || "—"}
                    </div>
                  </div>
                  <div className="flex justify-center">
                    <Calendar
                      mode="range"
                      selected={
                        compareStartDate && compareEndDate
                          ? { from: parseISO(compareStartDate), to: parseISO(compareEndDate) }
                          : compareStartDate
                          ? { from: parseISO(compareStartDate), to: undefined }
                          : undefined
                      }
                      onSelect={(range) => {
                        if (range?.from) {
                          const fromStr = format(range.from, "yyyy-MM-dd");
                          if (range.to) {
                            const toStr = format(range.to, "yyyy-MM-dd");
                            setCompareStartDate(fromStr);
                            setCompareEndDate(toStr);
                          } else {
                            setCompareStartDate(fromStr);
                          }
                        }
                      }}
                      locale={ru}
                      weekStartsOn={1}
                    />
                  </div>
                  <div className="pt-2 flex items-center justify-between border-t border-slate-100 dark:border-slate-800">
                    <span className="text-[11px] text-muted-foreground">Выберите даты</span>
                    <Button size="sm" className="h-7 text-xs" onClick={() => loadData()}>
                      Применить
                    </Button>
                  </div>
                </PopoverContent>
              )}
            </Popover>
          )}

          {/* Кнопка обновления */}
          <Button
            variant="outline"
            size="sm"
            className="h-8 w-8 p-0"
            onClick={() => void loadData()}
            disabled={loading}
            title="Обновить данные"
          >
            <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} />
          </Button>
        </div>
      </div>

      {/* 2. P&L Financial Ribbon: Прозрачный финансовый отчёт клиники */}
      {data?.pnl && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-slate-700 dark:text-slate-300 text-xs uppercase tracking-wider">
              Отчёт о прибылях и убытках (P&L клиники)
            </span>
            <span className="text-[11px] text-muted-foreground">
              Нажмите на любую карточку или знак «?», чтобы увидеть формулу и первичные документы
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {/* Доходы / Выручка */}
            <div
              onClick={() => setAuditMetricKey("revenue")}
              className="cursor-pointer rounded-lg border border-slate-200/80 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900 shadow-2xs hover:border-blue-300 hover:shadow-xs transition-all group"
            >
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                <span className="font-medium text-xs">Доходы (Выручка)</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setAuditMetricKey("revenue");
                  }}
                  className="text-slate-400 hover:text-blue-600 p-0.5 rounded"
                  title="Показать формулу и первичные чеки"
                >
                  <HelpCircle className="size-3.5" />
                </button>
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-xl font-bold tracking-tight text-slate-900 dark:text-white tabular-nums">
                  {formatMoney(data.pnl.income.amount)}
                </span>
                {renderDelta(data.pnl.income.delta)}
              </div>
              <div className="mt-2.5 space-y-1 border-t border-slate-100 pt-2 text-[11px] dark:border-slate-800">
                {data.pnl.income.items?.map((it) => (
                  <div key={it.label} className="flex justify-between text-slate-500 dark:text-slate-400">
                    <span className="truncate">{it.label}</span>
                    <span className="font-medium text-slate-700 dark:text-slate-300 tabular-nums">
                      {formatMoney(it.amount)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Себестоимость медикаментов и расходников */}
            <div
              onClick={() => setAuditMetricKey("cogs")}
              className="cursor-pointer rounded-lg border border-slate-200/80 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900 shadow-2xs hover:border-blue-300 hover:shadow-xs transition-all group"
            >
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                <span className="font-medium text-xs">Себестоимость медикаментов</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setAuditMetricKey("cogs");
                  }}
                  className="text-slate-400 hover:text-blue-600 p-0.5 rounded"
                  title="Показать складские партии FEFO"
                >
                  <HelpCircle className="size-3.5" />
                </button>
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-xl font-bold tracking-tight text-slate-900 dark:text-white tabular-nums">
                  {formatMoney(data.pnl.mainExpenses.amount)}
                </span>
                {renderDelta(data.pnl.mainExpenses.delta, true)}
              </div>
              <div className="mt-2.5 space-y-1 border-t border-slate-100 pt-2 text-[11px] dark:border-slate-800">
                {data.pnl.mainExpenses.items?.map((it) => (
                  <div key={it.label} className="flex justify-between text-slate-500 dark:text-slate-400">
                    <span className="truncate">{it.label}</span>
                    <span className="font-medium text-slate-700 dark:text-slate-300 tabular-nums">
                      {formatMoney(it.amount)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Операционные расходы */}
            <div
              onClick={() => setAuditMetricKey("opex")}
              className="cursor-pointer rounded-lg border border-slate-200/80 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900 shadow-2xs hover:border-blue-300 hover:shadow-xs transition-all group"
            >
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                <span className="font-medium text-xs">Операционные расходы</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setAuditMetricKey("opex");
                  }}
                  className="text-slate-400 hover:text-blue-600 p-0.5 rounded"
                  title="Показать расшифровку эквайринга и аренды"
                >
                  <HelpCircle className="size-3.5" />
                </button>
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-xl font-bold tracking-tight text-slate-900 dark:text-white tabular-nums">
                  {formatMoney(data.pnl.additionalExpenses.amount)}
                </span>
                {renderDelta(data.pnl.additionalExpenses.delta, true)}
              </div>
              <div className="mt-2.5 space-y-1 border-t border-slate-100 pt-2 text-[11px] dark:border-slate-800">
                {data.pnl.additionalExpenses.items?.slice(0, 3).map((it) => (
                  <div key={it.label} className="flex justify-between text-slate-500 dark:text-slate-400">
                    <span className="truncate">{it.label}</span>
                    <span className="font-medium text-slate-700 dark:text-slate-300 tabular-nums">
                      {formatMoney(it.amount)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Операционная прибыль */}
            <div
              onClick={() => setAuditMetricKey("profit")}
              className="cursor-pointer rounded-lg border border-slate-200/80 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900 shadow-2xs hover:border-blue-300 hover:shadow-xs transition-all group"
            >
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                <span className="font-medium text-xs">Операционная прибыль</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setAuditMetricKey("profit");
                  }}
                  className="text-slate-400 hover:text-blue-600 p-0.5 rounded"
                  title="Показать формулу расчета прибыли"
                >
                  <HelpCircle className="size-3.5" />
                </button>
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className={`text-xl font-bold tracking-tight tabular-nums ${data.pnl.profit.amount >= 0 ? "text-slate-900 dark:text-white" : "text-rose-600 dark:text-rose-400"}`}>
                  {formatMoney(data.pnl.profit.amount)}
                </span>
                {renderDelta(data.pnl.profit.delta)}
              </div>
              <div className="mt-2.5 border-t border-slate-100 pt-2 text-[11px] text-slate-500 dark:border-slate-800">
                {data.pnl.profit.diffLabel}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 3. Сигналы внимания и информационные алерты */}
      {data?.attentionSignals && data.attentionSignals.length > 0 && (
        <div className="space-y-1.5">
          {data.attentionSignals.map((sig, idx) => (
            <div
              key={idx}
              className={`flex items-start gap-2.5 rounded-lg border p-3 text-xs ${
                sig.type === "danger"
                  ? "border-rose-200 bg-rose-50/70 text-rose-900 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-200"
                  : sig.type === "warning"
                  ? "border-amber-200 bg-amber-50/70 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200"
                  : sig.type === "info"
                  ? "border-sky-200 bg-sky-50/70 text-sky-900 dark:border-sky-900/50 dark:bg-sky-950/40 dark:text-sky-200"
                  : "border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-200"
              }`}
            >
              {sig.type === "danger" || sig.type === "warning" ? (
                <AlertTriangle className="size-4 shrink-0 mt-0.5" />
              ) : (
                <Info className="size-4 shrink-0 mt-0.5" />
              )}
              <div className="space-y-0.5">
                <span className="font-semibold">{sig.title}</span>
                <p className="text-[11px] opacity-90 leading-relaxed">{sig.description}</p>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 4. Интерактивный график динамики (Timeline) */}
      {data?.timeline && (
        <div className="rounded-lg border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 shadow-2xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Динамика выручки и визитов
              </h3>
              <p className="text-[11px] text-muted-foreground">
                Сопоставление текущего периода и периода сравнения день-в-день
              </p>
            </div>
            <div className="inline-flex rounded-md border border-slate-200 bg-slate-50/80 p-0.5 dark:border-slate-800 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setChartMetric("revenue")}
                className={`rounded px-2.5 py-1 text-xs font-medium transition-all ${
                  chartMetric === "revenue"
                    ? "bg-white text-blue-600 shadow-xs font-semibold dark:bg-slate-800 dark:text-blue-400"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
              >
                Выручка (₽)
              </button>
              <button
                type="button"
                onClick={() => setChartMetric("appointments")}
                className={`rounded px-2.5 py-1 text-xs font-medium transition-all ${
                  chartMetric === "appointments"
                    ? "bg-white text-blue-600 shadow-xs font-semibold dark:bg-slate-800 dark:text-blue-400"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
              >
                Завершённые приёмы
              </button>
            </div>
          </div>

          <AnalyticsTimelineChart data={data.timeline} metric={chartMetric} />
        </div>
      )}

      {/* 5. Таблицы детализации: Врачи, Услуги, Каналы записи */}
      <div className="rounded-lg border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between border-b border-slate-100 pb-2.5 dark:border-slate-800">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setTableTab("doctors")}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                tableTab === "doctors"
                  ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                  : "text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              }`}
            >
              Выработка врачей
            </button>
            <button
              type="button"
              onClick={() => setTableTab("services")}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                tableTab === "services"
                  ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                  : "text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              }`}
            >
              Топ-услуги и зооаптека
            </button>
          </div>
        </div>

        {tableTab === "doctors" && data?.doctorStats && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 text-slate-400 dark:border-slate-800">
                <tr>
                  <th className="py-2 px-3 font-medium">Врач</th>
                  <th className="py-2 px-3 font-medium text-center">Приёмов</th>
                  <th className="py-2 px-3 font-medium text-right">Средний чек</th>
                  <th className="py-2 px-3 font-medium text-right">Выручка</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                {data.doctorStats.map((doc) => (
                  <tr key={doc.doctorName} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                    <td className="py-2 px-3 font-medium text-slate-900 dark:text-slate-100">
                      {doc.doctorName}
                    </td>
                    <td className="py-2 px-3 text-center tabular-nums text-slate-600 dark:text-slate-300">
                      {doc.appointmentsCount}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums text-slate-600 dark:text-slate-300">
                      {formatMoney(doc.averageCheck)}
                    </td>
                    <td className="py-2 px-3 text-right font-semibold text-slate-900 dark:text-white tabular-nums">
                      {formatMoney(doc.revenue)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tableTab === "services" && data?.topServices && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 text-slate-400 dark:border-slate-800">
                <tr>
                  <th className="py-2 px-3 font-medium">Наименование</th>
                  <th className="py-2 px-3 font-medium">Категория</th>
                  <th className="py-2 px-3 font-medium text-center">Оказаний</th>
                  <th className="py-2 px-3 font-medium text-right">Сумма выручки</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                {data.topServices.map((srv, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                    <td className="py-2 px-3 font-medium text-slate-900 dark:text-slate-100">
                      {srv.name}
                    </td>
                    <td className="py-2 px-3 text-slate-500">
                      {srv.type === "service" ? "Ветеринарная услуга" : "Товар / Препарат"}
                    </td>
                    <td className="py-2 px-3 text-center tabular-nums text-slate-600 dark:text-slate-300">
                      {srv.count}
                    </td>
                    <td className="py-2 px-3 text-right font-semibold text-slate-900 dark:text-white tabular-nums">
                      {formatMoney(srv.revenue)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 6. МОДАЛЬНОЕ ОКНО АУДИТА РАСЧЕТОВ («Откуда эта цифра?») */}
      <Dialog open={Boolean(auditMetricKey)} onOpenChange={(open) => !open && setAuditMetricKey(null)}>
        <DialogContent className="max-w-lg p-5">
          {activeAudit && (
            <div className="space-y-4">
              <DialogHeader className="pb-2 border-b border-slate-100 dark:border-slate-800 pr-7">
                <div className="flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <DialogTitle className="text-base font-bold text-slate-900 dark:text-slate-100 leading-snug">
                      {activeAudit.title}
                    </DialogTitle>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                        activeAudit.status === "verified"
                          ? "bg-emerald-50 text-emerald-700 border border-emerald-200/60 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/50"
                          : "bg-amber-50 text-amber-700 border border-amber-200/60 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/50"
                      }`}
                    >
                      {activeAudit.status === "verified" ? (
                        <>
                          <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                          Подтверждено документами
                        </>
                      ) : (
                        <>
                          <AlertTriangle className="size-3.5 text-amber-600 dark:text-amber-400" />
                          Частично заполнено
                        </>
                      )}
                    </span>
                  </div>
                </div>
                <DialogDescription className="text-xs text-slate-500 pt-1">
                  Прозрачный аудит: первичные реестры клиники, логика расчета и детальные слагаемые.
                </DialogDescription>
              </DialogHeader>

              {/* Формула расчета */}
              <div className="rounded-md border border-slate-200/80 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-900/50">
                <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block mb-1">
                  Логика и формула расчета
                </span>
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300 leading-relaxed">
                  {activeAudit.formula}
                </p>
              </div>

              {/* Первичные источники данных */}
              {activeAudit.sourceTables && activeAudit.sourceTables.length > 0 && (
                <div className="space-y-1.5">
                  <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block">
                    Первичные учетные реестры
                  </span>
                  <div className="divide-y divide-slate-100 rounded-md border border-slate-200/80 text-xs dark:divide-slate-800 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                    {activeAudit.sourceTables.map((src, i) => (
                      <div key={i} className="flex items-center justify-between px-3 py-2">
                        <div className="space-y-0.5">
                          <span className="font-medium text-slate-800 dark:text-slate-200">{src.name}</span>
                          <p className="text-[10px] text-slate-400">
                            Количество записей: {src.rowsCount}
                          </p>
                        </div>
                        <div className="text-right font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                          {formatMoney(src.sum)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Детализация слагаемых */}
              <div className="space-y-1.5">
                <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block">
                  Детализация слагаемых суммы
                </span>
                <div className="divide-y divide-slate-100 rounded-md border border-slate-200/80 text-xs dark:divide-slate-800 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                  {activeAudit.breakdown.map((item, i) => (
                    <div key={i} className="flex items-center justify-between px-3 py-2">
                      <div className="space-y-0.5">
                        <span className="text-slate-700 dark:text-slate-300">{item.label}</span>
                        {item.rate && (
                          <p className="text-[10px] text-blue-600 dark:text-blue-400 font-medium">
                            {item.rate}
                          </p>
                        )}
                        {item.source && (
                          <p className="text-[10px] text-slate-400">
                            {item.source}
                          </p>
                        )}
                      </div>
                      <div className="text-right font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {formatMoney(item.amount)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Предупреждения */}
              {activeAudit.warning && (
                <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50/70 p-2.5 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
                  <AlertTriangle className="size-4 shrink-0 mt-0.5 text-amber-600" />
                  <p className="leading-relaxed text-[11px]">{activeAudit.warning}</p>
                </div>
              )}

              <div className="flex justify-end pt-1">
                <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => setAuditMetricKey(null)}>
                  Понятно
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
