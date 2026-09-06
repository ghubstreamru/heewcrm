import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  ArrowLeft,
  Database,
  Globe,
  Layers,
  ShieldCheck,
  Zap,
  Clock,
  CheckCircle2,
} from "lucide-react";

type ComponentStatusCode = "operational" | "degraded" | "outage";

interface ComponentStatus {
  code: string;
  label: string;
  status: ComponentStatusCode;
  responseMs: number | null;
  detail: string;
  lastCheckedAt: string | null;
  uptime: Record<string, number | null>;
}

interface Incident {
  id: number;
  component: string;
  componentLabel: string;
  severity: string;
  title: string;
  message: string;
  startedAt: string;
  resolvedAt: string | null;
  status: string;
  durationSeconds: number | null;
}

interface StatusSummary {
  generatedAt: string;
  overall: ComponentStatusCode;
  components: ComponentStatus[];
  activeIncidents: Incident[];
}

interface HistoryBucket {
  date: string;
  components: Record<string, string>;
  overall: string;
}

interface StatusHistory {
  days: number;
  buckets: HistoryBucket[];
}

const STATUS_LABELS: Record<string, string> = {
  operational: "Работает",
  degraded: "Нестабильно",
  outage: "Сбой",
  no_data: "Нет данных",
};

const OVERALL_COPY: Record<string, { title: string; subtitle: string }> = {
  operational: {
    title: "Все системы работают",
    subtitle: "Никаких проблем не обнаружено.",
  },
  degraded: {
    title: "Наблюдаются неполадки",
    subtitle: "Отдельные сервисы работают нестабильно.",
  },
  outage: {
    title: "Сбой в работе сервисов",
    subtitle: "Некоторые сервисы временно недоступны.",
  },
};

const STATUS_PILL: Record<string, string> = {
  operational: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
  degraded: "bg-amber-50 text-amber-700 ring-amber-600/25",
  outage: "bg-red-50 text-red-700 ring-red-600/20",
};

const STATUS_DOT: Record<string, string> = {
  operational: "bg-emerald-500",
  degraded: "bg-amber-500",
  outage: "bg-red-500",
};

const CHART_CELL: Record<string, string> = {
  operational: "bg-emerald-400",
  degraded: "bg-amber-400",
  outage: "bg-red-400",
  no_data: "bg-zinc-200 dark:bg-zinc-800",
};

const COMPONENT_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  web: Globe,
  database: Database,
  worker: Layers,
  backup: ShieldCheck,
  redis: Zap,
};

const UPTIME_WINDOWS: Array<{ code: string; label: string }> = [
  { code: "24h", label: "24 часа" },
  { code: "7d", label: "7 дней" },
  { code: "30d", label: "30 дней" },
  { code: "90d", label: "90 дней" },
];

async function request<T>(url: string): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin" });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error((body as { error?: string })?.error || "Не удалось загрузить данные статуса");
  }
  return body as T;
}

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  const time = new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit" }).format(date);
  if (sameDay) return `Сегодня в ${time}`;
  const day = new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
  return day.replace(" в ", ", ");
}

function formatDateOnly(iso: string): string {
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short" }).format(date);
}

function formatDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return "—";
  const totalMinutes = Math.round(seconds / 60);
  if (totalMinutes < 1) return "менее минуты";
  const days = Math.floor(totalMinutes / (24 * 60));
  const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `${days} дн ${hours} ч`;
  if (hours > 0) return `${hours} ч ${minutes} мин`;
  return `${minutes} мин`;
}

function formatUptime(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  return `${value.toFixed(2)}%`;
}

function StatusPill({ status }: { status: string }) {
  const label = STATUS_LABELS[status] || STATUS_LABELS.no_data;
  const pill = STATUS_PILL[status] || STATUS_PILL.no_data;
  const dot = STATUS_DOT[status] || "bg-zinc-400";
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${pill}`}
    >
      <span className={`size-1.5 rounded-full ${dot}`} />
      <span className="whitespace-nowrap">{label}</span>
    </span>
  );
}

function HistoryChart({ buckets, components }: { buckets: HistoryBucket[]; components: ComponentStatus[] }) {
  const rowFor = (getValue: (bucket: HistoryBucket) => string, label: string, tooltipKey: string) => (
    <div className="flex items-center gap-3">
      <span className="w-32 shrink-0 truncate text-xs text-zinc-500 dark:text-zinc-400">{label}</span>
      <div className="flex flex-1 gap-[2px]">
        {buckets.map((bucket) => {
          const value = getValue(bucket);
          const tooltip = `${formatDateOnly(bucket.date)} — ${STATUS_LABELS[value] || STATUS_LABELS.no_data}`;
          return (
            <div
              key={`${tooltipKey}-${bucket.date}`}
              title={tooltip}
              className={`h-3 flex-1 rounded-[2px] ${CHART_CELL[value] || CHART_CELL.no_data}`}
            />
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="space-y-2.5">
      {rowFor((bucket) => bucket.overall, "Общее состояние", "overall")}
      {components.map((component) =>
        rowFor(
          (bucket) => bucket.components[component.code] || "no_data",
          component.label,
          component.code
        )
      )}
    </div>
  );
}

function IncidentRow({ incident }: { incident: Incident }) {
  const isActive = incident.status === "active";
  return (
    <div className="flex flex-col gap-2 border-b border-black/[0.05] py-4 last:border-0 dark:border-white/[0.06] sm:flex-row sm:items-start sm:gap-4">
      <div className="flex shrink-0 items-center gap-2 sm:w-40 sm:flex-col sm:items-start sm:gap-1">
        <StatusPill status={isActive ? "outage" : incident.severity === "degraded" ? "degraded" : "outage"} />
        {isActive ? (
          <span className="text-xs font-medium text-red-600">Идёт сейчас</span>
        ) : (
          <span className="text-xs text-zinc-500 dark:text-zinc-400">
            {formatDuration(incident.durationSeconds)}
          </span>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-zinc-900 dark:text-white">{incident.title}</p>
        {incident.message && (
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">{incident.message}</p>
        )}
        <p className="mt-1.5 text-xs text-zinc-400 dark:text-zinc-500">
          Начало: {formatDate(incident.startedAt)}
          {incident.resolvedAt ? ` · Конец: ${formatDate(incident.resolvedAt)}` : ""}
        </p>
      </div>
    </div>
  );
}

export const StatusPage: React.FC = () => {
  const [summary, setSummary] = useState<StatusSummary | null>(null);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [history, setHistory] = useState<StatusHistory | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [summaryData, incidentsData, historyData] = await Promise.all([
        request<StatusSummary>("/api/status/summary"),
        request<{ incidents: Incident[] }>("/api/status/incidents"),
        request<StatusHistory>("/api/status/history?days=90"),
      ]);
      setSummary(summaryData);
      setIncidents(incidentsData.incidents || []);
      setHistory(historyData);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось загрузить данные статуса");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
    const timer = setInterval(loadAll, 60 * 1000);
    return () => clearInterval(timer);
  }, [loadAll]);

  const overall = summary?.overall || "operational";
  const overallCopy = OVERALL_COPY[overall] || OVERALL_COPY.operational;

  return (
    <div className="min-h-screen bg-[#f7f6f3] text-zinc-900 dark:bg-zinc-950 dark:text-zinc-50 antialiased">
      <header className="sticky top-0 z-40 border-b border-black/[0.06] bg-[#f7f6f3]/85 backdrop-blur-md dark:border-white/[0.08] dark:bg-zinc-950/85">
        <div className="mx-auto flex h-16 w-[95%] max-w-4xl items-center justify-between px-2 sm:px-4">
          <a href="https://heew.ru" className="flex items-center gap-2.5">
            <img src="/favicon.svg" alt="Heew" className="size-7 object-contain" />
            <div className="flex flex-col">
              <span className="text-sm font-bold tracking-tight leading-none">Heew</span>
              <span className="mt-1 text-[10px] font-medium text-zinc-500 dark:text-zinc-400">
                Статус сервисов
              </span>
            </div>
          </a>
          <a
            href="https://heew.ru"
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium text-zinc-600 transition-colors hover:bg-black/[0.04] hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-white"
          >
            <ArrowLeft className="size-3.5" />
            На главную
          </a>
        </div>
      </header>

      <main className="mx-auto w-[95%] max-w-4xl px-2 py-8 sm:px-4 sm:py-10">
        {loading && summary === null ? (
          <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-sm text-zinc-500 dark:text-zinc-400">
            <Activity className="size-6 animate-pulse text-zinc-400" />
            <span>Загружаем состояние сервисов…</span>
          </div>
        ) : error ? (
          <div className="rounded-2xl border border-red-200 bg-red-50 px-5 py-8 text-center dark:border-red-900/50 dark:bg-red-950/40">
            <p className="text-sm font-medium text-red-700 dark:text-red-300">{error}</p>
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                loadAll();
              }}
              className="mt-4 inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-zinc-800 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200"
            >
              <CheckCircle2 className="size-4" />
              Обновить
            </button>
          </div>
        ) : (
          <>
            <section className="rounded-2xl border border-black/[0.06] bg-white p-5 shadow-sm dark:border-white/[0.08] dark:bg-zinc-900 sm:p-7">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-4">
                  <span className={`flex size-12 shrink-0 items-center justify-center rounded-full ${STATUS_DOT[overall] || "bg-emerald-500"} bg-opacity-15`}>
                    <span className={`size-4 rounded-full ${STATUS_DOT[overall] || "bg-emerald-500"}`} />
                  </span>
                  <div>
                    <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{overallCopy.title}</h1>
                    <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">{overallCopy.subtitle}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 text-xs text-zinc-400 dark:text-zinc-500">
                  <Clock className="size-3.5" />
                  <span>Обновлено: {formatDate(summary?.generatedAt || null)}</span>
                </div>
              </div>

              {summary?.activeIncidents.length ? (
                <div className="mt-5 rounded-xl border border-red-200 bg-red-50/70 px-4 py-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
                  <span className="font-semibold">Активные инциденты: </span>
                  {summary.activeIncidents.map((incident) => incident.title).join(" · ")}
                </div>
              ) : null}
            </section>

            <section className="mt-6 rounded-2xl border border-black/[0.06] bg-white shadow-sm dark:border-white/[0.08] dark:bg-zinc-900">
              <div className="border-b border-black/[0.05] px-5 py-4 sm:px-7 dark:border-white/[0.06]">
                <h2 className="text-sm font-semibold">Сервисы</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-black/[0.05] text-left text-xs text-zinc-400 dark:border-white/[0.06] dark:text-zinc-500">
                      <th className="px-5 py-3 font-medium sm:px-7">Компонент</th>
                      <th className="px-4 py-3 font-medium">Статус</th>
                      {UPTIME_WINDOWS.map((window) => (
                        <th key={window.code} className="px-4 py-3 text-right font-medium">
                          {window.label}
                        </th>
                      ))}
                      <th className="px-5 py-3 text-right font-medium sm:px-7">Отклик</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary?.components.map((component) => {
                      const Icon = COMPONENT_ICONS[component.code] || Activity;
                      return (
                        <tr
                          key={component.code}
                          className="border-b border-black/[0.05] last:border-0 dark:border-white/[0.06]"
                        >
                          <td className="px-5 py-4 sm:px-7">
                            <div className="flex items-center gap-3">
                              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
                                <Icon className="size-4" />
                              </span>
                              <div className="min-w-0">
                                <p className="font-medium text-zinc-900 dark:text-white">{component.label}</p>
                                {component.detail ? (
                                  <p className="truncate text-xs text-zinc-400 dark:text-zinc-500">
                                    {component.detail}
                                  </p>
                                ) : null}
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-4">
                            <StatusPill status={component.status} />
                          </td>
                          {UPTIME_WINDOWS.map((window) => (
                            <td key={window.code} className="px-4 py-4 text-right tabular-nums text-zinc-600 dark:text-zinc-300">
                              {formatUptime(component.uptime[window.code] ?? null)}
                            </td>
                          ))}
                          <td className="px-5 py-4 text-right tabular-nums text-zinc-500 sm:px-7 dark:text-zinc-400">
                            {component.responseMs !== null ? `${component.responseMs} мс` : "—"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            {history && history.buckets.length > 0 ? (
              <section className="mt-6 rounded-2xl border border-black/[0.06] bg-white shadow-sm dark:border-white/[0.08] dark:bg-zinc-900">
                <div className="border-b border-black/[0.05] px-5 py-4 sm:px-7 dark:border-white/[0.06]">
                  <h2 className="text-sm font-semibold">Доступность за {history.days} дней</h2>
                </div>
                <div className="px-5 py-5 sm:px-7">
                  <HistoryChart buckets={history.buckets} components={summary?.components || []} />
                  <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-zinc-400 dark:text-zinc-500">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="size-2.5 rounded-[2px] bg-emerald-400" />
                      Работает
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="size-2.5 rounded-[2px] bg-amber-400" />
                      Нестабильно
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="size-2.5 rounded-[2px] bg-red-400" />
                      Сбой
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="size-2.5 rounded-[2px] bg-zinc-200 dark:bg-zinc-800" />
                      Нет данных
                    </span>
                  </div>
                </div>
              </section>
            ) : null}

            <section className="mt-6 rounded-2xl border border-black/[0.06] bg-white shadow-sm dark:border-white/[0.08] dark:bg-zinc-900">
              <div className="border-b border-black/[0.05] px-5 py-4 sm:px-7 dark:border-white/[0.06]">
                <h2 className="text-sm font-semibold">История простоев</h2>
              </div>
              <div className="px-5 py-2 sm:px-7">
                {incidents.length === 0 ? (
                  <p className="py-5 text-sm text-zinc-400 dark:text-zinc-500">
                    Зарегистрированных простоев нет.
                  </p>
                ) : (
                  incidents.map((incident) => <IncidentRow key={incident.id} incident={incident} />)
                )}
              </div>
            </section>

            <p className="mt-8 text-center text-xs text-zinc-400 dark:text-zinc-600">
              Данные обновляются автоматически каждую минуту. Проверки выполняются встроенным контуром
              мониторинга Heew.
            </p>
          </>
        )}
      </main>

      <footer className="border-t border-black/[0.06] py-6 dark:border-white/[0.08]">
        <div className="mx-auto flex w-[95%] max-w-4xl flex-col items-center justify-between gap-2 px-2 text-xs text-zinc-400 sm:flex-row sm:px-4 dark:text-zinc-500">
          <span>© 2026 Heew CRM.</span>
          <a href="https://heew.ru" className="font-medium text-zinc-500 transition-colors hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white">
            Перейти на heew.ru
          </a>
        </div>
      </footer>
    </div>
  );
};