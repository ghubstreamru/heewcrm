import React, {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  BarChart3,
  Bot,
  Box,
  Building2,
  Boxes,
  CalendarDays,
  Check,
  ChevronDown,
  CircleUserRound,
  Columns3,
  CreditCard,
  FileText,
  FileUp,
  FileHeart,
  GitBranch,
  GripVertical,
  LayoutDashboard,
  KeyRound,
  ListTodo,
  LogOut,
  Menu,
  Package,
  PawPrint,
  Pencil,
  PhoneCall,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Stethoscope,
  Syringe,
  Trash2,
  UserRound,
  Users,
  X,
} from "lucide-react";
import { useAuth } from "@/context/auth-context";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { GlobalSearch } from "@/components/ui/global-search";
import { ClientsPage } from "@/components/clients/clients-page";
import { PetsPage } from "@/components/pets/pets-page";
import { PetEditPage } from "@/components/pets/pet-edit-page";
import { AppointmentsPage } from "@/components/appointments/appointments-page";
import { AccessSettingsPage } from "@/components/settings/access-settings-page";
import { AppointmentReasonsPage } from "@/components/settings/appointment-reasons-page";
import { ResourcesPage } from "@/components/settings/resources-page";
import { MedicalRecordsPage } from "@/components/medical/medical-records-page";
import { BillingPage } from "@/components/billing/billing-page";
import { ClinicPreferencesPage } from "@/components/settings/clinic-preferences-page";
import { ViewsLayoutsSettingsPage } from "@/components/settings/views-layouts-settings-page";
import { CustomObjectsSettingsPage } from "@/components/settings/custom-objects-settings-page";
import { ImportJobsPage } from "@/components/settings/import-jobs-page";
import { PublicApiSettingsPage } from "@/components/settings/public-api-settings-page";
import { WorkflowsSettingsPage } from "@/components/settings/workflows-settings-page";
import { AiModelsSettingsPage } from "@/components/settings/ai-models-settings-page";
import { CustomObjectPage } from "@/components/custom-objects/custom-object-page";
import { MetadataIcon } from "@/components/metadata/metadata-icon";
import { setClinicTimezone } from "@/lib/clinic-time";
import { VaccinationsPage } from "@/components/vaccinations/vaccinations-page";
import { DoctorWorkdayPage } from "@/components/dashboard/doctor-workday-page";
import { TasksPage } from "@/components/tasks/tasks-page";
import { TelephonyPage } from "@/components/telephony/telephony-page";
import { IncomingCallPanel } from "@/components/telephony/incoming-call-panel";
import { CopilotSidebar } from "@/components/ai/copilot-sidebar";
const PrintTemplatesPage = lazy(() =>
  import("@/components/documents/print-templates-page").then((module) => ({
    default: module.PrintTemplatesPage,
  })),
);

const settingsNavClass = (active: boolean) =>
  cn(
    "flex w-auto shrink-0 items-center gap-2.5 whitespace-nowrap rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors xl:w-full",
    active && "bg-muted",
  );

type WidgetId =
  "overview" | "clinics" | "finance" | "problems" | "schedule" | "stock";

interface DashboardTab {
  id: string;
  title: string;
  pinned: boolean;
  widgets: WidgetId[];
}

interface DashboardData {
  generatedAt: string;
  period: { preset: "today" | "week" | "month"; start: string; end: string };
  summary: {
    revenueTotal: number;
    paidTotal: number;
    debtTotal: number;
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
  appointmentStatuses: Array<{ status: string; count: number }>;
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
  overdueTasks: Array<{
    id: number;
    title: string;
    priority: string;
    dueAt: string;
    assigneeName: string;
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

const availableWidgets: Array<{
  id: WidgetId;
  title: string;
  description: string;
  icon: React.ElementType;
}> = [
  {
    id: "overview",
    title: "Сводка",
    description: "Ключевые показатели сети",
    icon: BarChart3,
  },
  {
    id: "clinics",
    title: "Клиники",
    description: "Сравнение филиалов",
    icon: Building2,
  },
  {
    id: "problems",
    title: "Внимание",
    description: "Долги, остатки и слоты",
    icon: AlertTriangle,
  },
  {
    id: "finance",
    title: "Финансы",
    description: "Динамика счетов и оплат",
    icon: CreditCard,
  },
  {
    id: "schedule",
    title: "Приемы",
    description: "Ближайшие записи",
    icon: CalendarDays,
  },
  {
    id: "stock",
    title: "Остатки",
    description: "Позиции ниже минимума",
    icon: Package,
  },
];

const defaultTabs: DashboardTab[] = [
  {
    id: "main",
    title: "Основной",
    pinned: true,
    widgets: [
      "overview",
      "clinics",
      "problems",
      "finance",
      "schedule",
      "stock",
    ],
  },
];

const formatMoney = (value: number) =>
  new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency: "RUB",
    maximumFractionDigits: 0,
  }).format(value);

const formatDateTime = (value: string) =>
  new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));

const formatShortDate = (value: string) =>
  new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
  }).format(new Date(value));

function MetricTile({
  title,
  value,
  icon: Icon,
  tone = "neutral",
  comparison,
}: {
  title: string;
  value: string;
  icon: React.ElementType;
  tone?: "neutral" | "good" | "warn" | "info";
  comparison?: number;
}) {
  const toneClass = {
    neutral: "bg-zinc-50 text-zinc-700 border-zinc-200",
    good: "bg-emerald-50 text-emerald-700 border-emerald-200",
    warn: "bg-amber-50 text-amber-800 border-amber-200",
    info: "bg-sky-50 text-sky-700 border-sky-200",
  }[tone];

  return (
    <div className="h-full rounded-lg border border-border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-muted-foreground">{title}</p>
          <p className="mt-2 truncate text-xl font-semibold text-foreground">
            {value}
          </p>
          {comparison !== undefined && (
            <p className="mt-1 text-[11px] text-muted-foreground">
              {comparison === 0 ? "Без изменений" : `${comparison > 0 ? "+" : "−"}${Math.abs(comparison).toLocaleString("ru-RU")} к пред. периоду`}
            </p>
          )}
        </div>
        <div
          className={cn(
            "flex size-8 items-center justify-center rounded-md border",
            toneClass,
          )}
        >
          <Icon className="size-4" />
        </div>
      </div>
    </div>
  );
}

function WidgetFrame({
  title,
  icon: Icon,
  children,
}: {
  title: string;
  icon: React.ElementType;
  children: React.ReactNode;
}) {
  return (
    <section className="flex h-full flex-col rounded-lg border border-border bg-card">
      <div className="flex h-11 items-center gap-2 border-b border-border px-4">
        <Icon className="size-4 text-muted-foreground" />
        <h2 className="text-sm font-semibold">{title}</h2>
      </div>
      <div className="min-h-0 flex-1 p-4">{children}</div>
    </section>
  );
}

function OverviewWidget({ data }: { data: DashboardData }) {
  const comparison = data.comparison || data.summary;
  const moneyDelta = (key: "revenueTotal" | "paidTotal" | "debtTotal" | "avgCheck") => data.summary[key] - comparison[key];
  const countDelta = (key: "appointments" | "noShows") => data.summary[key] - comparison[key];
  return (
    <WidgetFrame title="Итоги периода" icon={BarChart3}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:h-full lg:grid-cols-3 lg:grid-rows-2">
        <MetricTile
          title="Выставлено"
          value={formatMoney(data.summary.revenueTotal)}
          icon={CreditCard}
          tone="info"
          comparison={moneyDelta("revenueTotal")}
        />
        <MetricTile
          title="Оплачено"
          value={formatMoney(data.summary.paidTotal)}
          icon={Check}
          tone="good"
          comparison={moneyDelta("paidTotal")}
        />
        <MetricTile
          title="Долг"
          value={formatMoney(data.summary.debtTotal)}
          icon={AlertTriangle}
          tone="warn"
          comparison={moneyDelta("debtTotal")}
        />
        <MetricTile
          title="Средний чек"
          value={formatMoney(data.summary.avgCheck)}
          icon={BarChart3}
          comparison={moneyDelta("avgCheck")}
        />
        <MetricTile
          title="Приёмов"
          value={String(data.summary.appointments)}
          icon={CalendarDays}
          tone="info"
          comparison={countDelta("appointments")}
        />
        <MetricTile
          title="Неявок"
          value={String(data.summary.noShows)}
          icon={Stethoscope}
          tone="warn"
          comparison={countDelta("noShows")}
        />
      </div>
    </WidgetFrame>
  );
}

function ClinicsWidget({ data }: { data: DashboardData }) {
  return (
    <WidgetFrame title="Филиалы" icon={Building2}>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-xs font-medium text-muted-foreground">
              <th className="pb-2">Филиал</th>
              <th className="pb-2">Выставлено</th>
              <th className="pb-2">Оплачено</th>
              <th className="pb-2">Долг</th>
              <th className="pb-2">Приёмы</th>
              <th className="pb-2">Неявки</th>
              <th className="pb-2">Врачи</th>
              <th className="pb-2">Загрузка</th>
            </tr>
          </thead>
          <tbody>
            {data.clinics.map((clinic) => (
              <tr key={clinic.id} className="border-b last:border-0">
                <td className="py-3">
                  <p className="font-medium">{clinic.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {clinic.address}
                  </p>
                </td>
                <td className="py-3 font-medium">
                  {formatMoney(clinic.revenue)}
                </td>
                <td className="py-3">{formatMoney(clinic.paid)}</td>
                <td
                  className={cn(
                    "py-3 font-medium",
                    clinic.debt > 0 && "text-amber-700",
                  )}
                >
                  {formatMoney(clinic.debt)}
                </td>
                <td className="py-3">{clinic.appointments}</td>
                <td className={cn("py-3", clinic.noShows > 0 && "font-medium text-rose-700")}>{clinic.noShows}</td>
                <td className="py-3">{clinic.activeDoctors}</td>
                <td className="py-3">
                  <div className="flex items-center gap-2">
                    <div className="h-2 w-24 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full bg-sky-500"
                        style={{ width: `${clinic.occupancyPercent}%` }}
                      />
                    </div>
                    <span className="w-10 text-xs text-muted-foreground">
                      {clinic.occupancyPercent}%
                    </span>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </WidgetFrame>
  );
}

function ProblemsWidget({ data, navigate }: { data: DashboardData; navigate: (path: string) => void }) {
  const problems = [
    {
      title: "Просроченные счета",
      value: data.problems.overdueInvoices,
      tone: "text-red-700",
    },
    {
      title: "Неподтверждённые записи",
      value: data.problems.unconfirmedAppointments,
      tone: "text-amber-700",
    },
    {
      title: "Критичные остатки",
      value: data.problems.lowStockItems,
      tone: "text-amber-700",
    },
    {
      title: "Просроченные задачи",
      value: data.problems.overdueTasks,
      tone: "text-rose-700",
    },
  ];
  const statusMeta: Record<string, { label: string; color: string }> = {
    planned: { label: "Запланированы", color: "bg-slate-400" },
    confirmed: { label: "Подтверждены", color: "bg-sky-500" },
    arrived: { label: "Ожидают", color: "bg-amber-500" },
    in_progress: { label: "На приеме", color: "bg-violet-500" },
    completed: { label: "Завершены", color: "bg-emerald-500" },
    cancelled: { label: "Отменены", color: "bg-rose-400" },
    no_show: { label: "Не явились", color: "bg-red-600" },
  };
  const statusTotal = data.appointmentStatuses.reduce(
    (sum, item) => sum + item.count,
    0,
  );

  return (
    <WidgetFrame title="Очередь руководителя" icon={AlertTriangle}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
        {problems.map((item) => (
          <div
            key={item.title}
            className="rounded-lg border border-border bg-muted/20 p-3"
          >
            <p className="text-xs text-muted-foreground">{item.title}</p>
            <p className={cn("mt-2 text-2xl font-semibold", item.tone)}>
              {item.value}
            </p>
          </div>
        ))}
      </div>
      <div className="mt-4 rounded-lg border border-border p-3">
        <div className="mb-3 flex items-center justify-between gap-3">
          <p className="text-sm font-medium">Записи за период по статусам</p>
          <span className="text-xs text-muted-foreground">Всего {statusTotal}</span>
        </div>
        {statusTotal > 0 ? (
          <>
            <div className="flex h-3 overflow-hidden rounded-full bg-muted">
              {data.appointmentStatuses.map((item) => (
                <div
                  key={item.status}
                  className={statusMeta[item.status]?.color || "bg-zinc-400"}
                  style={{ width: `${(item.count / statusTotal) * 100}%` }}
                  title={`${statusMeta[item.status]?.label || "Неизвестный статус"}: ${item.count}`}
                />
              ))}
            </div>
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
              {data.appointmentStatuses.map((item) => (
                <div key={item.status} className="flex items-center gap-1.5 text-xs">
                  <span className={cn("size-2 rounded-full", statusMeta[item.status]?.color || "bg-zinc-400")} />
                  <span className="text-muted-foreground">{statusMeta[item.status]?.label || "Неизвестный статус"}</span>
                  <span className="font-semibold">{item.count}</span>
                </div>
              ))}
            </div>
          </>
        ) : (
          <p className="py-3 text-center text-xs text-muted-foreground">В выбранном периоде записей нет</p>
        )}
      </div>
      <div className="mt-4 grid gap-3 lg:grid-cols-2">
        <div className="rounded-lg border border-border p-3">
          <p className="text-sm font-medium">Просроченные счета</p>
          <div className="mt-2 space-y-2">
            {data.debtors.length ? data.debtors.map((invoice) => (
              <button key={invoice.id} onClick={() => navigate("/billing")} className="flex w-full items-center justify-between gap-3 rounded-md text-left text-xs hover:bg-muted/60">
                <span className="min-w-0"><span className="block truncate font-medium">{invoice.clientName}{invoice.petName ? ` · ${invoice.petName}` : ""}</span><span className="text-muted-foreground">{invoice.clinicName} · {formatShortDate(invoice.dueDate)}</span></span>
                <span className="shrink-0 font-medium text-rose-700">{formatMoney(invoice.amount - invoice.paidAmount)}</span>
              </button>
            )) : <p className="py-3 text-xs text-muted-foreground">Просроченных счетов нет</p>}
          </div>
        </div>
        <div className="rounded-lg border border-border p-3">
          <p className="text-sm font-medium">Просроченные задачи</p>
          <div className="mt-2 space-y-2">
            {data.overdueTasks.length ? data.overdueTasks.map((task) => (
              <button key={task.id} onClick={() => navigate(`/tasks/${task.id}`)} className="flex w-full items-center justify-between gap-3 rounded-md text-left text-xs hover:bg-muted/60">
                <span className="min-w-0"><span className="block truncate font-medium">{task.title}</span><span className="text-muted-foreground">{task.assigneeName} · {formatDateTime(task.dueAt)}</span></span>
                <span className="shrink-0 font-medium text-rose-700">{task.priority === "urgent" ? "Срочно" : "Просрочено"}</span>
              </button>
            )) : <p className="py-3 text-xs text-muted-foreground">Просроченных задач нет</p>}
          </div>
        </div>
      </div>
    </WidgetFrame>
  );
}

function FinanceWidget({ data }: { data: DashboardData }) {
  const [activeDay, setActiveDay] = useState<number | null>(null);
  const maxValue = Math.max(
    1,
    ...data.financeByDay.map((day) => Math.max(day.revenue, day.paid)),
  );
  const axisValues = [maxValue, maxValue * 0.75, maxValue * 0.5, maxValue * 0.25, 0];
  const compactMoney = (value: number) =>
    new Intl.NumberFormat("ru-RU", {
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(value);
  const selectedDay = activeDay === null ? null : data.financeByDay[activeDay];

  return (
    <WidgetFrame title="Динамика денег" icon={CreditCard}>
      <div className="flex h-full min-h-72 flex-col">
        {data.financeByDay.length ? (
          <div className="relative flex min-h-64 flex-1 pt-2">
            <div className="flex w-12 shrink-0 flex-col justify-between pb-7 pr-2 text-right text-[10px] text-muted-foreground">
              {axisValues.map((value) => <span key={value}>{compactMoney(value)}</span>)}
            </div>
            <div className="min-w-0 flex-1 overflow-x-auto overflow-y-hidden">
              <div className="relative h-full" style={{ minWidth: `${Math.max(420, data.financeByDay.length * 54)}px` }}>
                {[0, 25, 50, 75, 100].map((percent) => (
                  <div key={percent} className="pointer-events-none absolute left-0 right-0 border-t border-dashed border-border/80" style={{ bottom: `calc(28px + (100% - 76px) * ${percent / 100})` }} />
                ))}
                {selectedDay && (
                  <div className="pointer-events-none absolute right-2 top-0 z-10 rounded-lg border bg-popover px-3 py-2 text-xs shadow-md">
                    <p className="font-medium">{formatShortDate(selectedDay.date)}</p>
                    <p className="mt-1 text-sky-700">Выставлено: {formatMoney(selectedDay.revenue)}</p>
                    <p className="text-emerald-700">Оплачено: {formatMoney(selectedDay.paid)}</p>
                  </div>
                )}
                <div className="relative z-[1] flex h-full items-stretch gap-2 pt-12">
                  {data.financeByDay.map((day, index) => (
                    <div
                      key={day.date}
                      className="group flex min-w-11 flex-1 flex-col outline-none"
                      tabIndex={0}
                      aria-label={`${formatShortDate(day.date)}. Выставлено ${formatMoney(day.revenue)}. Оплачено ${formatMoney(day.paid)}`}
                      onMouseEnter={() => setActiveDay(index)}
                      onMouseLeave={() => setActiveDay(null)}
                      onFocus={() => setActiveDay(index)}
                      onBlur={() => setActiveDay(null)}
                    >
                      <div className="flex min-h-0 flex-1 items-end justify-center gap-1 rounded-t group-focus-visible:ring-2 group-focus-visible:ring-ring">
                        <div className="w-3.5 rounded-t bg-sky-500 transition-[height,filter] group-hover:brightness-90" style={{ height: day.revenue === 0 ? "2px" : `${Math.max(3, (day.revenue / maxValue) * 100)}%` }} />
                        <div className="w-3.5 rounded-t bg-emerald-500 transition-[height,filter] group-hover:brightness-90" style={{ height: day.paid === 0 ? "2px" : `${Math.max(3, (day.paid / maxValue) * 100)}%` }} />
                      </div>
                      <span className="h-7 pt-2 text-center text-[11px] text-muted-foreground">{formatShortDate(day.date)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        ) : <p className="flex flex-1 items-center justify-center text-sm text-muted-foreground">За выбранный период движения денег не было</p>}
        <div className="mt-3 flex shrink-0 gap-4 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-sky-500" /> Выставлено</span>
          <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-emerald-500" /> Оплачено</span>
          <span className="ml-auto hidden text-[11px] sm:inline">Наведите на дату, чтобы увидеть значения</span>
        </div>
      </div>
    </WidgetFrame>
  );
}

function ScheduleWidget({ data,navigate }: { data: DashboardData;navigate:(path:string)=>void }) {
  return (
    <WidgetFrame title="Ближайшие приемы" icon={CalendarDays}>
      <div className="space-y-2">
        {data.upcomingAppointments.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">Ближайших записей нет</p>}
        {data.upcomingAppointments.map((appointment) => (
          <button
            key={appointment.id}
            onClick={()=>navigate(`/appointments/${appointment.id}`)}
            className="grid w-full grid-cols-[1fr_auto] gap-3 rounded-lg border border-border p-3 text-left hover:bg-muted/40"
          >
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">
                {appointment.clientName} · {appointment.petName}
              </p>
              <p className="mt-1 truncate text-xs text-muted-foreground">
                {appointment.clinicName} · {appointment.doctorName} · {appointment.confirmationStatus === "confirmed" ? "Подтверждена" : "Не подтверждена"}
              </p>
            </div>
            <div className="text-right">
              <p className="text-sm font-medium">
                {formatDateTime(appointment.appointmentAt)}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {formatMoney(appointment.amount)}
              </p>
            </div>
          </button>
        ))}
      </div>
    </WidgetFrame>
  );
}

function StockWidget({ data }: { data: DashboardData }) {
  return (
    <WidgetFrame title="Критичные остатки" icon={Package}>
      <div className="space-y-2">
        {data.lowStock.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">Критичных остатков нет</p>}
        {data.lowStock.map((item) => {
          const percent = Math.min(
            100,
            Math.round((item.quantity / item.minQuantity) * 100),
          );
          return (
            <div key={item.id} className="rounded-lg border border-border p-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{item.title}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {item.clinicName}
                  </p>
                </div>
                <p className="text-sm font-semibold text-amber-700">
                  {item.quantity} / {item.minQuantity} {item.unit}
                </p>
              </div>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full bg-amber-500"
                  style={{ width: `${percent}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </WidgetFrame>
  );
}

function DashboardWidget({ id, data,navigate }: { id: WidgetId; data: DashboardData;navigate:(path:string)=>void }) {
  if (id === "overview") return <OverviewWidget data={data} />;
  if (id === "clinics") return <ClinicsWidget data={data} />;
  if (id === "finance") return <FinanceWidget data={data} />;
  if (id === "problems") return <ProblemsWidget data={data} navigate={navigate} />;
  if (id === "schedule") return <ScheduleWidget data={data} navigate={navigate} />;
  return <StockWidget data={data} />;
}

function WidgetPreview({ id }: { id: WidgetId }) {
  if (id === "overview") {
    return (
      <div className="grid h-full grid-cols-2 gap-1.5">
        {[70, 54, 82, 38].map((width) => (
          <div
            key={width}
            className="rounded-md border border-border bg-background p-1.5"
          >
            <div className="h-1.5 w-8 rounded bg-muted" />
            <div
              className="mt-2 h-2 rounded bg-zinc-300"
              style={{ width: `${width}%` }}
            />
          </div>
        ))}
      </div>
    );
  }

  if (id === "clinics") {
    return (
      <div className="space-y-1.5">
        {[70, 48, 58].map((width) => (
          <div
            key={width}
            className="grid grid-cols-[1fr_44px] items-center gap-2"
          >
            <div
              className="h-2 rounded bg-zinc-300"
              style={{ width: `${width}%` }}
            />
            <div className="h-1.5 rounded-full bg-sky-400" />
          </div>
        ))}
      </div>
    );
  }

  if (id === "finance") {
    return (
      <div className="flex h-12 items-end gap-1.5">
        {[36, 62, 44, 78, 52, 68].map((height, index) => (
          <div key={height} className="flex flex-1 items-end gap-0.5">
            <div
              className="w-full rounded-t bg-sky-400"
              style={{ height: `${Math.max(10, Math.round(height / 1.8))}px` }}
            />
            <div
              className="w-full rounded-t bg-emerald-400"
              style={{
                height: `${Math.max(8, Math.round((height - index * 4) / 1.8))}px`,
              }}
            />
          </div>
        ))}
      </div>
    );
  }

  if (id === "problems") {
    return (
      <div className="grid h-full grid-cols-2 gap-1.5">
        <div className="rounded-md bg-amber-100" />
        <div className="rounded-md bg-red-100" />
        <div className="rounded-md bg-sky-100" />
        <div className="rounded-md bg-zinc-200" />
      </div>
    );
  }

  if (id === "schedule") {
    return (
      <div className="space-y-1.5">
        {[86, 68, 76].map((width) => (
          <div
            key={width}
            className="rounded-md border border-border bg-background p-1.5"
          >
            <div
              className="h-1.5 rounded bg-zinc-300"
              style={{ width: `${width}%` }}
            />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      {[52, 74, 38].map((width) => (
        <div key={width}>
          <div
            className="mb-1 h-1 rounded bg-zinc-300"
            style={{ width: `${width}%` }}
          />
          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-amber-400"
              style={{ width: `${width}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

export const OwnerDashboard: React.FC = () => {
  const { user, logout } = useAuth();
  const storageKey = `owner_dashboard_tabs_${user?.id ?? "guest"}`;
  const [tabs, setTabs] = useState<DashboardTab[]>(defaultTabs);
  const [activeTabId, setActiveTabId] = useState(defaultTabs[0].id);
  const [data, setData] = useState<DashboardData | null>(null);
  const [dashboardPeriod, setDashboardPeriod] = useState<"today" | "week" | "month">("week");
  const [isLoading, setIsLoading] = useState(true);
  const [isWidgetDialogOpen, setIsWidgetDialogOpen] = useState(false);
  const [isRenameDialogOpen, setIsRenameDialogOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [draggedWidgetId, setDraggedWidgetId] = useState<WidgetId | null>(null);
  const [currentPath, setCurrentPath] = useState(window.location.pathname);
  const [customObjects, setCustomObjects] = useState<Array<{ code: string; pluralLabel: string; icon: string }>>([]);
  const [customObjectsLoaded, setCustomObjectsLoaded] = useState(false);
  const [telephonyEnabled, setTelephonyEnabled] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const isClientsRoute =
    currentPath === "/clients" || currentPath.startsWith("/clients/");
  const isPetsRoute =
    currentPath === "/pets" || currentPath.startsWith("/pets/");
  const isAppointmentsRoute =
    currentPath === "/appointments" || currentPath.startsWith("/appointments/");
  const isMedicalRoute = currentPath === "/medical-records" || currentPath.startsWith("/medical-records/");
  const isTasksRoute = currentPath === "/tasks" || currentPath.startsWith("/tasks/");
  const isTelephonyRoute = currentPath === "/telephony";
  const isBillingRoute = currentPath === "/billing";
  const customObjectCode = currentPath.match(/^\/objects\/([a-z][a-z0-9_]*)$/)?.[1] || "";
  const isCustomObjectRoute = Boolean(customObjectCode);
  const isVaccinationsRoute = currentPath === "/vaccinations";
  const isSettingsRoute =
    currentPath === "/settings" ||
    currentPath.startsWith("/settings/") ||
    currentPath === "/documents";
  const canViewDashboard =
    user?.permissions.includes("dashboard.manage") ?? false;
  const isDoctorWorkdayRoute = currentPath === "/" && user?.role === "doctor";
  const isDashboardRoute = currentPath === "/" && !isDoctorWorkdayRoute;
  const selectedClientId = isClientsRoute
    ? Number(currentPath.match(/^\/clients\/(\d+)/)?.[1]) || null
    : null;
  const selectedPetId = isPetsRoute
    ? Number(currentPath.match(/^\/pets\/(\d+)/)?.[1]) || null
    : null;
  const isPetEditRoute = isPetsRoute && currentPath.endsWith("/edit");
  const selectedAppointmentId = isAppointmentsRoute ? Number(currentPath.match(/^\/appointments\/(\d+)/)?.[1]) || null : null;
  const selectedMedicalRecordId = isMedicalRoute ? Number(currentPath.match(/^\/medical-records\/(\d+)/)?.[1]) || null : null;
  const selectedTaskId = isTasksRoute ? Number(currentPath.match(/^\/tasks\/(\d+)/)?.[1]) || null : null;
  const [mobileNavOpen,setMobileNavOpen]=useState(false);

  useEffect(() => {
    if (!user?.permissions.includes("telephony.view")) {
      setTelephonyEnabled(false);
      return;
    }
    void fetch("/api/telephony/status", { credentials: "same-origin" })
      .then(async (response) => response.ok ? response.json() : null)
      .then((status) => setTelephonyEnabled(Boolean(status?.enabled && status?.configured)))
      .catch(() => setTelephonyEnabled(false));
  }, [user]);

  const navigate = (path: string) => {
    if (window.location.pathname !== path)
      window.history.pushState({}, "", path);
    setCurrentPath(path);
    setMobileNavOpen(false);
  };

  useEffect(() => {
    if (!user) return;

    const permissions = user.permissions;
    const canOpenSettings =
      ((currentPath === "/settings/general" || currentPath === "/settings") &&
        permissions.includes("clinic_settings.manage")) ||
      ((currentPath === "/settings/documents" || currentPath === "/documents") &&
        permissions.includes("documents.manage")) ||
      (currentPath === "/settings/appointment-reasons" &&
        permissions.includes("appointment_reasons.manage")) ||
      (currentPath === "/settings/resources" &&
        permissions.includes("resources.manage")) ||
      (currentPath === "/settings/telephony" &&
        permissions.includes("telephony.manage")) ||
      (currentPath === "/settings/views-layouts" &&
        (permissions.includes("views.manage") || permissions.includes("layouts.manage"))) ||
      (currentPath === "/settings/objects" && permissions.includes("objects.manage")) ||
      (currentPath === "/settings/imports" && permissions.includes("imports.manage")) ||
      (currentPath === "/settings/api" && permissions.includes("api.manage")) ||
      (currentPath === "/settings/workflows" &&
        (permissions.includes("workflow.manage") || permissions.includes("workflow.run"))) ||
      (currentPath === "/settings/ai" && permissions.some((permission) => ["ai.use", "ai.clinical", "ai.builder", "ai.manage"].includes(permission))) ||
      (currentPath === "/settings/access" && permissions.includes("staff.manage"));
    const routeAllowed =
      (isDashboardRoute && canViewDashboard) ||
      (isDoctorWorkdayRoute && permissions.includes("appointments.view")) ||
      (isClientsRoute && permissions.includes("clients.view")) ||
      (isPetsRoute && permissions.includes("pets.view")) ||
      (isAppointmentsRoute && permissions.includes("appointments.view")) ||
      (isMedicalRoute && permissions.includes("medical_records.view")) ||
      (isTasksRoute && permissions.includes("tasks.view")) ||
      (isTelephonyRoute && permissions.includes("telephony.view") && telephonyEnabled) ||
      (isVaccinationsRoute && permissions.includes("vaccinations.view")) ||
      (isBillingRoute && permissions.some((permission) => permission.startsWith("billing."))) ||
      (isCustomObjectRoute && (permissions.includes("objects.manage") || !customObjectsLoaded || customObjects.some((object) => object.code === customObjectCode))) ||
      (isSettingsRoute && canOpenSettings);

    if (routeAllowed) return;

    const fallback = canViewDashboard
      ? "/"
      : permissions.includes("appointments.view")
        ? "/appointments"
        : permissions.includes("clients.view")
          ? "/clients"
          : permissions.includes("pets.view")
            ? "/pets"
          : permissions.includes("medical_records.view")
            ? "/medical-records"
            : permissions.includes("tasks.view")
              ? "/tasks"
            : permissions.includes("telephony.view") && telephonyEnabled
              ? "/telephony"
            : permissions.includes("vaccinations.view")
              ? "/vaccinations"
              : permissions.some((permission) => permission.startsWith("billing."))
                ? "/billing"
                : null;

    if (fallback && fallback !== currentPath) {
      window.history.replaceState({}, "", fallback);
      setCurrentPath(fallback);
      toast.error("Раздел недоступен. Открыт первый доступный раздел.");
    }
  }, [
    canViewDashboard,
    currentPath,
    isAppointmentsRoute,
    isBillingRoute,
    isClientsRoute,
    isDashboardRoute,
    isDoctorWorkdayRoute,
    isMedicalRoute,
    isCustomObjectRoute,
    isPetsRoute,
    isTasksRoute,
    isTelephonyRoute,
    isSettingsRoute,
    isVaccinationsRoute,
    customObjectCode,
    customObjects,
    customObjectsLoaded,
    telephonyEnabled,
    user,
  ]);

  const activeTab = useMemo(
    () => tabs.find((tab) => tab.id === activeTabId) || tabs[0],
    [activeTabId, tabs],
  );

  useEffect(() => {
    const syncPath = () => setCurrentPath(window.location.pathname);
    window.addEventListener("popstate", syncPath);
    return () => window.removeEventListener("popstate", syncPath);
  }, []);
  useEffect(() => {
    fetch("/api/clinic/preferences")
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => data?.timezone && setClinicTimezone(data.timezone))
      .catch(() => {});
  }, [user?.id]);

  useEffect(() => {
    if (!user) return;
    fetch("/api/custom-objects", { credentials: "same-origin" })
      .then((response) => response.ok ? response.json() : { items: [] })
      .then((data) => setCustomObjects(Array.isArray(data.items) ? data.items : []))
      .catch(() => setCustomObjects([]))
      .finally(() => setCustomObjectsLoaded(true));
  }, [currentPath, user]);

  useEffect(() => {
    if (!isProfileMenuOpen) return;

    const closeOnOutsideClick = (event: MouseEvent) => {
      if (!profileMenuRef.current?.contains(event.target as Node)) {
        setIsProfileMenuOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsProfileMenuOpen(false);
    };

    document.addEventListener("mousedown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [isProfileMenuOpen]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") { e.preventDefault(); setSearchOpen(o => !o); }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, []);

  useEffect(() => {
    const saved = localStorage.getItem(storageKey);
    if (!saved) return;

    try {
      const parsedTabs = JSON.parse(saved) as DashboardTab[];
      if (parsedTabs.length > 0) {
        setTabs(parsedTabs);
        setActiveTabId(parsedTabs[0].id);
      }
    } catch {
      localStorage.removeItem(storageKey);
    }
  }, [storageKey]);

  useEffect(() => {
    localStorage.setItem(storageKey, JSON.stringify(tabs));
  }, [storageKey, tabs]);

  const fetchDashboard = useCallback(async () => {
    if (!user || !canViewDashboard) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    try {
      const response = await fetch(`/api/owner/dashboard?period=${dashboardPeriod}`, {
        credentials: "same-origin",
      });
      const payload = await response.json();
      if (!response.ok) {
        toast.error(payload.error || "Не удалось загрузить дашборд");
        return;
      }
      const summary = {
        ...payload.summary,
        appointments: payload.summary?.appointments ?? 0,
        noShows: payload.summary?.noShows ?? 0,
      };
      setData({
        ...payload,
        summary,
        comparison: payload.comparison || summary,
        clinics: (payload.clinics || []).map((clinic: DashboardData["clinics"][number]) => ({
          ...clinic,
          appointments: clinic.appointments ?? 0,
          noShows: clinic.noShows ?? 0,
        })),
        problems: {
          ...payload.problems,
          unconfirmedAppointments: payload.problems?.unconfirmedAppointments ?? 0,
          overdueTasks: payload.problems?.overdueTasks ?? 0,
        },
        appointmentStatuses: payload.appointmentStatuses || [],
        debtors: payload.debtors || [],
        overdueTasks: payload.overdueTasks || [],
        financeByDay: payload.financeByDay || [],
        upcomingAppointments: payload.upcomingAppointments || [],
        lowStock: payload.lowStock || [],
      });
    } catch {
      toast.error("Нет соединения с сервером");
    } finally {
      setIsLoading(false);
    }
  }, [canViewDashboard, dashboardPeriod, user]);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard]);

  useEffect(() => {
    const stopDragging = () => setDraggedWidgetId(null);
    window.addEventListener("pointerup", stopDragging);
    window.addEventListener("blur", stopDragging);

    return () => {
      window.removeEventListener("pointerup", stopDragging);
      window.removeEventListener("blur", stopDragging);
    };
  }, []);

  const updateTabs = (nextTabs: DashboardTab[], nextActiveId = activeTabId) => {
    const sorted = [...nextTabs].sort(
      (a, b) => Number(b.pinned) - Number(a.pinned),
    );
    setTabs(sorted);
    setActiveTabId(nextActiveId);
  };

  const addTab = () => {
    const id = `dashboard-${Date.now()}`;
    const nextTab: DashboardTab = {
      id,
      title: `Дашборд ${tabs.length + 1}`,
      pinned: false,
      widgets: ["overview", "clinics", "problems"],
    };
    updateTabs([...tabs, nextTab], id);
  };

  const openRenameDialog = () => {
    setRenameValue(activeTab.title);
    setIsRenameDialogOpen(true);
  };

  const renameTab = () => {
    const title = renameValue.trim();
    if (!title) return;
    updateTabs(
      tabs.map((tab) => (tab.id === activeTab.id ? { ...tab, title } : tab)),
    );
    setIsRenameDialogOpen(false);
  };

  const togglePin = () => {
    updateTabs(
      tabs.map((tab) =>
        tab.id === activeTab.id ? { ...tab, pinned: !tab.pinned } : tab,
      ),
    );
  };

  const deleteTab = () => {
    if (tabs.length === 1) return;
    const nextTabs = tabs.filter((tab) => tab.id !== activeTab.id);
    updateTabs(nextTabs, nextTabs[0].id);
    setIsDeleteDialogOpen(false);
  };

  const toggleWidget = (widgetId: WidgetId) => {
    const hasWidget = activeTab.widgets.includes(widgetId);
    const widgets = hasWidget
      ? activeTab.widgets.filter((id) => id !== widgetId)
      : [...activeTab.widgets, widgetId];

    updateTabs(
      tabs.map((tab) => (tab.id === activeTab.id ? { ...tab, widgets } : tab)),
    );
  };

  const moveWidget = (sourceId: WidgetId, targetId: WidgetId) => {
    if (sourceId === targetId) return;

    const widgets = [...activeTab.widgets];
    const sourceIndex = widgets.indexOf(sourceId);
    const targetIndex = widgets.indexOf(targetId);
    if (sourceIndex === -1 || targetIndex === -1) return;

    const [movedWidget] = widgets.splice(sourceIndex, 1);
    widgets.splice(targetIndex, 0, movedWidget);
    updateTabs(
      tabs.map((tab) => (tab.id === activeTab.id ? { ...tab, widgets } : tab)),
    );
  };

  return (
    <div className="min-h-screen bg-zinc-50 text-foreground">
      {mobileNavOpen&&<button className="fixed inset-0 z-20 bg-black/35 lg:hidden" aria-label="Закрыть меню" onClick={()=>setMobileNavOpen(false)}/>}<aside className={cn("fixed inset-y-0 left-0 z-30 w-64 border-r border-border bg-card lg:flex lg:flex-col",mobileNavOpen?"flex flex-col":"hidden")}>
        <div className="flex h-12 items-center gap-3 border-b border-border px-5">
          <img src="/favicon.svg" alt="" className="size-7 shrink-0" />
          <p className="truncate text-sm font-semibold">Heew</p>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {canViewDashboard && (
            <button
              onClick={() => navigate("/")}
              className={cn(
                "flex h-9 w-full items-center gap-2 rounded-lg px-3 text-sm font-medium",
                isDashboardRoute
                  ? "bg-zinc-900 text-white"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <LayoutDashboard className="size-4" />
              Дашборд
            </button>
          )}
          {user?.role === "doctor" && user.permissions.includes("appointments.view") && (
            <button
              onClick={() => navigate("/")}
              className={cn(
                "flex h-9 w-full items-center gap-2 rounded-lg px-3 text-sm font-medium",
                isDoctorWorkdayRoute
                  ? "bg-zinc-900 text-white"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <Stethoscope className="size-4" />
              Мой день
            </button>
          )}
          {user?.permissions.includes("clients.view") && (
            <button
              onClick={() => navigate("/clients")}
              className={cn(
                "flex h-9 w-full items-center gap-2 rounded-lg px-3 text-sm font-medium",
                isClientsRoute
                  ? "bg-zinc-900 text-white"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <Users className="size-4" />
              Клиенты
            </button>
          )}
          {user?.permissions.includes("pets.view") && (
            <button
              onClick={() => navigate("/pets")}
              className={cn(
                "flex h-9 w-full items-center gap-2 rounded-lg px-3 text-sm font-medium",
                isPetsRoute
                  ? "bg-zinc-900 text-white"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <PawPrint className="size-4" />
              Питомцы
            </button>
          )}
          {user?.permissions.includes("appointments.view") && (
            <button
              onClick={() => navigate("/appointments")}
              className={cn(
                "flex h-9 w-full items-center gap-2 rounded-lg px-3 text-sm font-medium",
                isAppointmentsRoute
                  ? "bg-zinc-900 text-white"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <CalendarDays className="size-4" />
              Приемы
            </button>
          )}
          {user?.permissions.includes("medical_records.view") && (
            <button
              onClick={() => navigate("/medical-records")}
              className={cn(
                "flex h-9 w-full items-center gap-2 rounded-lg px-3 text-sm font-medium",
                isMedicalRoute
                  ? "bg-zinc-900 text-white"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <FileHeart className="size-4" />
              Медкарты
            </button>
          )}
          {user?.permissions.includes("tasks.view") && (
            <button
              onClick={() => navigate("/tasks")}
              className={cn(
                "flex h-9 w-full items-center gap-2 rounded-lg px-3 text-sm font-medium",
                isTasksRoute
                  ? "bg-zinc-900 text-white"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <ListTodo className="size-4" />
              Задачи
            </button>
          )}
          {user?.permissions.includes("telephony.view") && telephonyEnabled && (
            <button
              onClick={() => navigate("/telephony")}
              className={cn(
                "flex h-9 w-full items-center gap-2 rounded-lg px-3 text-sm font-medium",
                isTelephonyRoute
                  ? "bg-zinc-900 text-white"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <PhoneCall className="size-4" />
              Телефония
            </button>
          )}
          {user?.permissions.includes("vaccinations.view") && (
            <button
              onClick={() => navigate("/vaccinations")}
              className={cn(
                "flex h-9 w-full items-center gap-2 rounded-lg px-3 text-sm font-medium",
                isVaccinationsRoute
                  ? "bg-zinc-900 text-white"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <Syringe className="size-4" />
              Вакцинации
            </button>
          )}
          {user?.permissions.some((permission) =>
            permission.startsWith("billing."),
          ) && (
            <button
              onClick={() => navigate("/billing")}
              className={cn(
                "flex h-9 w-full items-center gap-2 rounded-lg px-3 text-sm font-medium",
                isBillingRoute
                  ? "bg-zinc-900 text-white"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <CreditCard className="size-4" />
              Финансы
            </button>
          )}
          {customObjects.map((object) => (
            <button
              key={object.code}
              onClick={() => navigate(`/objects/${object.code}`)}
              className={cn(
                "flex h-9 w-full items-center gap-2 rounded-lg px-3 text-sm font-medium",
                customObjectCode === object.code
                  ? "bg-zinc-900 text-white"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <MetadataIcon code={object.icon} />
              <span className="truncate">{object.pluralLabel}</span>
            </button>
          ))}
          <button onClick={()=>toast.info("Модуль «Склад» готовится к запуску",{description:"Раздел останется в основной навигации и откроется после завершения учёта партий и остатков."})} className="flex h-9 w-full items-center gap-2 rounded-lg px-3 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground">
            <Package className="size-4" />
            Склад
          </button>
        </nav>

        <div className="border-t border-border p-3">
          {(user?.permissions.includes("documents.manage") ||
            user?.permissions.includes("appointment_reasons.manage") ||
            user?.permissions.includes("resources.manage") ||
            user?.permissions.includes("telephony.manage") ||
            user?.permissions.includes("views.manage") ||
            user?.permissions.includes("layouts.manage") ||
            user?.permissions.includes("objects.manage") ||
            user?.permissions.includes("workflow.manage") ||
            user?.permissions.includes("workflow.run") ||
            user?.permissions.includes("ai.manage") ||
            user?.permissions.includes("clinic_settings.manage") ||
            user?.permissions.includes("staff.manage")) && (
            <Button
              variant={isSettingsRoute ? "secondary" : "ghost"}
              className="mb-1 w-full justify-start"
              onClick={() =>
                navigate(
                  user?.permissions.includes("clinic_settings.manage")
                    ? "/settings/general"
                    : user?.permissions.includes("documents.manage")
                      ? "/settings/documents"
                      : user?.permissions.includes("appointment_reasons.manage")
                        ? "/settings/appointment-reasons"
                        : user?.permissions.includes("resources.manage")
                          ? "/settings/resources"
                          : user?.permissions.includes("telephony.manage")
                            ? "/settings/telephony"
                          : user?.permissions.includes("views.manage") || user?.permissions.includes("layouts.manage")
                            ? "/settings/views-layouts"
                          : user?.permissions.includes("objects.manage")
                            ? "/settings/objects"
                           : user?.permissions.includes("workflow.manage") ||
                               user?.permissions.includes("workflow.run")
                             ? "/settings/workflows"
                           : user?.permissions.includes("ai.manage")
                             ? "/settings/ai"
                           : "/settings/access",
                )
              }
            >
              <Settings className="size-4" />
              Настройки
            </Button>
          )}
          <Button
            variant="ghost"
            className="w-full justify-start"
            onClick={logout}
          >
            <LogOut className="size-4" />
            Выйти
          </Button>
        </div>
      </aside>

      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 border-b border-border bg-card">
          <div className="flex h-12 items-stretch justify-between"><Button variant="ghost" size="icon" className="m-2 mr-0 lg:hidden" aria-label="Открыть меню" onClick={()=>setMobileNavOpen(true)}><Menu/></Button>
            <div className="flex min-w-0 flex-1 items-stretch overflow-x-auto">
              {isClientsRoute ? (
                <div className="flex h-full items-center gap-2 px-4 text-sm font-medium">
                  <Users className="size-4 text-muted-foreground" />
                  {selectedClientId ? "Карточка клиента" : "Клиенты"}
                </div>
          ) : isPetsRoute ? (
                <div className="flex h-full items-center gap-2 px-4 text-sm font-medium"><PawPrint className="size-4 text-muted-foreground" />{selectedPetId ? "Карточка питомца" : "Питомцы"}</div>
              ) : isAppointmentsRoute ? (
                <div className="flex h-full items-center gap-2 px-4 text-sm font-medium">
                  <CalendarDays className="size-4 text-muted-foreground" />
                  Приемы
                </div>
              ) : isMedicalRoute ? (
                <div className="flex h-full items-center gap-2 px-4 text-sm font-medium">
                  <FileHeart className="size-4 text-muted-foreground" />
                  Медицинские карты
                </div>
              ) : isTasksRoute ? (
                <div className="flex h-full items-center gap-2 px-4 text-sm font-medium">
                  <ListTodo className="size-4 text-muted-foreground" />
                  Задачи
                </div>
              ) : isTelephonyRoute ? (
                <div className="flex h-full items-center gap-2 px-4 text-sm font-medium">
                  <PhoneCall className="size-4 text-muted-foreground" />
                  Телефония
                </div>
              ) : isBillingRoute ? (
                <div className="flex h-full items-center gap-2 px-4 text-sm font-medium">
                  <CreditCard className="size-4 text-muted-foreground" />
                  Финансы
                </div>
              ) : isVaccinationsRoute ? (
                <div className="flex h-full items-center gap-2 px-4 text-sm font-medium">
                  <Syringe className="size-4 text-muted-foreground" />
                  Вакцинации
                </div>
              ) : isCustomObjectRoute ? (
                <div className="flex h-full items-center gap-2 px-4 text-sm font-medium">
                  <Boxes className="size-4 text-muted-foreground" />
                  {customObjects.find((object) => object.code === customObjectCode)?.pluralLabel || "Пользовательский объект"}
                </div>
              ) : isDoctorWorkdayRoute ? (
                <div className="flex h-full items-center gap-2 px-4 text-sm font-medium">
                  <Stethoscope className="size-4 text-muted-foreground" />
                  Мой рабочий день
                </div>
              ) : isSettingsRoute ? (
                <div className="flex h-full items-center gap-2 px-4 text-sm font-medium">
                  <Settings className="size-4 text-muted-foreground" />
                  Настройки
                </div>
              ) : (
                tabs.map((tab) => (
                  <button
                    key={tab.id}
                    onClick={() => setActiveTabId(tab.id)}
                    className={cn(
                      "flex h-full min-w-32 max-w-52 items-center gap-2 border-x border-y-0 px-3 text-sm transition-colors",
                      tab.id === activeTab.id
                        ? "border-border bg-zinc-50 text-foreground"
                        : "border-transparent bg-transparent text-muted-foreground hover:border-border hover:bg-muted hover:text-foreground",
                    )}
                  >
                    {tab.pinned && <Pin className="size-3.5" />}
                    <span className="truncate">{tab.title}</span>
                  </button>
                ))
              )}
              {isDashboardRoute && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="h-full w-10 rounded-none"
                  onClick={addTab}
                  title="Создать дашборд"
                  aria-label="Создать дашборд"
                >
                  <Plus className="size-4" />
                </Button>
              )}
            </div>

            <button
              onClick={() => setSearchOpen(true)}
              className="hidden h-full shrink-0 items-center gap-2.5 border-x border-border px-4 text-sm text-muted-foreground hover:bg-muted/50 lg:flex lg:min-w-56"
            >
              <Search className="size-4" />
              <span className="flex-1 text-left">Поиск по клинике…</span>
              <kbd className="pointer-events-none rounded-md border bg-muted px-1.5 py-0.5 text-[10px] font-medium">⌘K</kbd>
            </button>

            <div className="flex h-full shrink-0 items-center">
              {isDashboardRoute && (
                <div className="flex h-full items-center gap-1 px-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setIsWidgetDialogOpen(true)}
                  >
                    <Plus className="size-4" />
                    Виджеты
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={openRenameDialog}
                    title="Переименовать"
                    aria-label="Переименовать"
                  >
                    <Pencil className="size-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={togglePin}
                    title={activeTab.pinned ? "Открепить" : "Закрепить"}
                    aria-label={activeTab.pinned ? "Открепить" : "Закрепить"}
                  >
                    {activeTab.pinned ? (
                      <PinOff className="size-4" />
                    ) : (
                      <Pin className="size-4" />
                    )}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setIsDeleteDialogOpen(true)}
                    disabled={tabs.length === 1}
                    title="Удалить"
                    aria-label="Удалить"
                  >
                    <Trash2 className="size-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={fetchDashboard}
                    disabled={isLoading}
                    title="Обновить данные"
                    aria-label="Обновить данные"
                  >
                    <RefreshCw
                      className={cn("size-4", isLoading && "animate-spin")}
                    />
                  </Button>
                </div>
              )}

              <div
                ref={profileMenuRef}
                className="relative h-full border-l border-border"
              >
                <button
                  type="button"
                  className="flex h-full max-w-56 items-center gap-2 px-3 text-sm hover:bg-muted"
                  onClick={() => setIsProfileMenuOpen((open) => !open)}
                  aria-haspopup="menu"
                  aria-expanded={isProfileMenuOpen}
                >
                  <CircleUserRound className="size-5 shrink-0 text-muted-foreground" />
                  <span className="truncate font-medium">
                    {user?.name || user?.username || "Пользователь"}
                  </span>
                  <ChevronDown
                    className={cn(
                      "size-3.5 shrink-0 text-muted-foreground transition-transform",
                      isProfileMenuOpen && "rotate-180",
                    )}
                  />
                </button>

                {isProfileMenuOpen && (
                  <div
                    className="absolute right-2 top-[calc(100%+0.25rem)] z-50 w-48 rounded-lg border border-border bg-card p-1 shadow-lg"
                    role="menu"
                  >
                    {(
                      [
                        ["Профиль", UserRound, ""],
                        ["Настройки", Settings, "/settings/general"],
                        ["Тариф", CreditCard, ""],
                      ] as const
                    ).map(([label, Icon, path]) => (
                      <button
                        key={String(label)}
                        type="button"
                        className="flex h-9 w-full items-center gap-2 rounded-md px-2.5 text-left text-sm hover:bg-muted"
                        role="menuitem"
                        onClick={() => {
                          setIsProfileMenuOpen(false);
                          if (path) navigate(path);
                          else
                            toast.info(
                              `Раздел «${String(label)}» скоро будет доступен`,
                            );
                        }}
                      >
                        <Icon className="size-4 text-muted-foreground" />
                        {String(label)}
                        {!path&&<span className="ml-auto text-[10px] text-muted-foreground">В разработке</span>}
                      </button>
                    ))}
                    <div className="my-1 border-t border-border" />
                    <button
                      type="button"
                      className="flex h-9 w-full items-center gap-2 rounded-md px-2.5 text-left text-sm text-destructive hover:bg-destructive/10"
                      role="menuitem"
                      onClick={logout}
                    >
                      <LogOut className="size-4" />
                      Выход
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        {telephonyEnabled && <IncomingCallPanel navigate={navigate} />}

        <main className={cn("space-y-3 p-3 lg:p-4", isPetsRoute && isPetEditRoute && "lg:p-0 lg:space-y-0")}>
          {isPetsRoute && isPetEditRoute ? (
            <PetEditPage petId={selectedPetId!} navigate={navigate} />
          ) : isDoctorWorkdayRoute ? (
            <DoctorWorkdayPage navigate={navigate} />
          ) : isClientsRoute ? (
            <ClientsPage
              clientId={selectedClientId}
              onOpenClient={(id) => navigate(`/clients/${id}`)}
              onOpenPet={(id) => navigate(`/pets/${id}`)}
              onBackToList={() => navigate("/clients")}
              onNavigate={navigate}
            />
          ) : isPetsRoute ? (
            <PetsPage petId={selectedPetId} navigate={navigate} />
          ) : isAppointmentsRoute ? (
            <AppointmentsPage navigate={navigate} appointmentId={selectedAppointmentId} />
          ) : isMedicalRoute ? (
            <MedicalRecordsPage recordId={selectedMedicalRecordId} navigate={navigate} />
          ) : isTasksRoute ? (
            <TasksPage navigate={navigate} taskId={selectedTaskId} />
          ) : isTelephonyRoute ? (
            <TelephonyPage navigate={navigate} />
          ) : isBillingRoute ? (
            <BillingPage />
          ) : isVaccinationsRoute ? (
            <VaccinationsPage navigate={navigate} />
          ) : isCustomObjectRoute ? (
            <CustomObjectPage objectCode={customObjectCode} navigate={navigate} />
          ) : isSettingsRoute ? (
            <div className="grid min-w-0 gap-6 xl:grid-cols-[260px_minmax(0,1fr)]">
              <Card className="h-fit min-w-0">
                <CardHeader>
                  <CardTitle className="text-sm">Настройки клиники</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div>
                    <p className="px-3 pb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Клиника
                    </p>
                    <div className="flex gap-1 overflow-x-auto pb-1 xl:flex-col xl:gap-0 xl:space-y-1 xl:overflow-visible xl:pb-0">
                      {user?.permissions.includes("clinic_settings.manage") && (
                        <button
                          onClick={() => navigate("/settings/general")}
                          className={settingsNavClass(
                            currentPath === "/settings/general" ||
                              currentPath === "/settings",
                          )}
                        >
                          <Settings className="size-4" />
                          Основные
                        </button>
                      )}
                      {user?.permissions.includes("documents.manage") && (
                        <button
                          onClick={() => navigate("/settings/documents")}
                          className={settingsNavClass(
                            currentPath === "/settings/documents",
                          )}
                        >
                          <FileText className="size-4" />
                          Документы и печать
                        </button>
                      )}
                      {user?.permissions.includes(
                        "appointment_reasons.manage",
                      ) && (
                        <button
                          onClick={() =>
                            navigate("/settings/appointment-reasons")
                          }
                          className={settingsNavClass(
                            currentPath === "/settings/appointment-reasons",
                          )}
                        >
                          <CalendarDays className="size-4" />
                          Причины приема
                        </button>
                      )}
                      {user?.permissions.includes("resources.manage") && (
                        <button
                          onClick={() => navigate("/settings/resources")}
                          className={settingsNavClass(
                            currentPath === "/settings/resources",
                          )}
                        >
                          <Building2 className="size-4" />
                          Кабинеты и ресурсы
                        </button>
                      )}
                      {(user?.permissions.includes("views.manage") || user?.permissions.includes("layouts.manage")) && (
                        <button
                          onClick={() => navigate("/settings/views-layouts")}
                          className={settingsNavClass(currentPath === "/settings/views-layouts")}
                        >
                          <Columns3 className="size-4" />
                          Представления и макеты
                        </button>
                      )}
                      {user?.permissions.includes("objects.manage") && (
                        <button
                          onClick={() => navigate("/settings/objects")}
                          className={settingsNavClass(currentPath === "/settings/objects")}
                        >
                          <Box className="size-4 shrink-0" strokeWidth={2} />
                          Пользовательские объекты
                        </button>
                      )}
                      {(user?.permissions.includes("workflow.manage") ||
                        user?.permissions.includes("workflow.run")) && (
                        <button
                          onClick={() => navigate("/settings/workflows")}
                          className={settingsNavClass(currentPath === "/settings/workflows")}
                        >
                          <GitBranch className="size-4 shrink-0" />
                          Автоматизации
                        </button>
                      )}
                      {user?.permissions.some((permission) => ["ai.use", "ai.clinical", "ai.builder", "ai.manage"].includes(permission)) && (
                        <button
                          onClick={() => navigate("/settings/ai")}
                          className={settingsNavClass(currentPath === "/settings/ai")}
                        >
                          <Bot className="size-4 shrink-0" />
                          Heew AI
                        </button>
                      )}
                      {user?.permissions.includes("imports.manage") && (
                        <button
                          onClick={() => navigate("/settings/imports")}
                          className={settingsNavClass(currentPath === "/settings/imports")}
                        >
                          <FileUp className="size-4 shrink-0" />
                          Импорт данных
                        </button>
                      )}
                      {user?.permissions.includes("api.manage") && (
                        <button
                          onClick={() => navigate("/settings/api")}
                          className={settingsNavClass(currentPath === "/settings/api")}
                        >
                          <KeyRound className="size-4 shrink-0" />
                          Public API
                        </button>
                      )}
                    </div>
                  </div>
                  <div>
                    <p className="px-3 pb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Роли и интеграции
                    </p>
                    <div className="flex gap-1 overflow-x-auto pb-1 xl:flex-col xl:gap-0 xl:space-y-1 xl:overflow-visible xl:pb-0">
                      {user?.permissions.includes("staff.manage") && (
                        <button
                          onClick={() => navigate("/settings/access")}
                          className={settingsNavClass(
                            currentPath === "/settings/access",
                          )}
                        >
                          <ShieldCheck className="size-4" />
                          Роли и полномочия
                        </button>
                      )}
                      {user?.permissions.includes("telephony.manage") && (
                        <button
                          onClick={() => navigate("/settings/telephony")}
                          className={settingsNavClass(
                            currentPath === "/settings/telephony",
                          )}
                        >
                          <PhoneCall className="size-4" />
                          Mango Office
                        </button>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
              {currentPath === "/settings/access" ? (
                <AccessSettingsPage />
              ) : currentPath === "/settings/appointment-reasons" ? (
                <AppointmentReasonsPage />
              ) : currentPath === "/settings/resources" ? (
                <ResourcesPage />
              ) : currentPath === "/settings/general" ||
                currentPath === "/settings" ? (
                <ClinicPreferencesPage />
              ) : currentPath === "/settings/telephony" ? (
                <TelephonyPage settingsOnly />
              ) : currentPath === "/settings/views-layouts" ? (
                <ViewsLayoutsSettingsPage />
              ) : currentPath === "/settings/objects" ? (
                <CustomObjectsSettingsPage navigate={navigate} />
              ) : currentPath === "/settings/workflows" ? (
                <WorkflowsSettingsPage />
              ) : currentPath === "/settings/ai" ? (
                <AiModelsSettingsPage />
              ) : currentPath === "/settings/imports" ? (
                <ImportJobsPage />
              ) : currentPath === "/settings/api" ? (
                <PublicApiSettingsPage />
              ) : (
                <Suspense
                  fallback={
                    <div className="flex h-64 items-center justify-center text-sm text-muted-foreground">
                      Загрузка редактора…
                    </div>
                  }
                >
                  <PrintTemplatesPage />
                </Suspense>
              )}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <div className="flex rounded-lg border border-border bg-card p-1" aria-label="Период дашборда">
                  {([
                    ["today", "Сегодня"],
                    ["week", "7 дней"],
                    ["month", "30 дней"],
                  ] as const).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setDashboardPeriod(value)}
                      className={cn(
                        "rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                        dashboardPeriod === value ? "bg-zinc-900 text-white" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {data && <p className="text-xs text-muted-foreground">Обновлено {formatDateTime(data.generatedAt)}</p>}
              </div>

              {isLoading && (
                <div className="flex h-64 items-center justify-center rounded-lg border border-border bg-card text-sm text-muted-foreground">
                  Загрузка данных...
                </div>
              )}

              {!isLoading && data && (
                <div className="grid grid-cols-1 gap-4 xl:auto-rows-fr xl:grid-cols-2">
                  {activeTab.widgets.length === 0 && (
                    <div className="rounded-lg border border-border bg-card p-8 text-center text-sm text-muted-foreground xl:col-span-2">
                      В этом дашборде пока нет виджетов.
                    </div>
                  )}
                  {activeTab.widgets.map((widgetId) => (
                    <div
                      key={widgetId}
                      onPointerDown={(event) => {
                        if (event.button !== 0) return;
                        setDraggedWidgetId(widgetId);
                      }}
                      onPointerEnter={() => {
                        if (draggedWidgetId)
                          moveWidget(draggedWidgetId, widgetId);
                      }}
                      className={cn(
                        "group relative h-full cursor-grab select-none rounded-lg transition active:cursor-grabbing",
                        widgetId === "overview" || widgetId === "clinics"
                          ? "xl:col-span-2"
                          : "",
                        draggedWidgetId === widgetId && "opacity-50",
                      )}
                    >
                      <div className="absolute right-2 top-2 z-10 flex size-7 items-center justify-center rounded-md text-muted-foreground opacity-0 transition group-hover:bg-background group-hover:opacity-100">
                        <GripVertical className="size-4" />
                      </div>
                      <DashboardWidget id={widgetId} data={data} navigate={navigate} />
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </main>
      </div>

      {user?.permissions.includes("ai.use") && <CopilotSidebar route={currentPath} navigate={navigate} />}

      <Dialog open={isWidgetDialogOpen} onOpenChange={setIsWidgetDialogOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Виджеты дашборда</DialogTitle>
            <DialogDescription>{activeTab.title}</DialogDescription>
          </DialogHeader>
          <div className="grid max-h-[62vh] gap-3 overflow-y-auto pr-1 sm:grid-cols-2">
            {availableWidgets.map((widget) => {
              const isEnabled = activeTab.widgets.includes(widget.id);
              const Icon = widget.icon;
              return (
                <button
                  key={widget.id}
                  onClick={() => toggleWidget(widget.id)}
                  className={cn(
                    "min-h-36 rounded-lg border p-3 text-left transition hover:bg-muted/50",
                    isEnabled
                      ? "border-zinc-300 bg-card"
                      : "border-border bg-background text-muted-foreground",
                  )}
                >
                  <span className="flex items-start justify-between gap-3">
                    <span className="flex min-w-0 items-start gap-2">
                      <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md border border-border bg-background">
                        <Icon className="size-4 text-muted-foreground" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-foreground">
                          {widget.title}
                        </span>
                        <span className="mt-0.5 block text-xs text-muted-foreground">
                          {widget.description}
                        </span>
                      </span>
                    </span>
                    {isEnabled ? (
                      <Check className="size-4 shrink-0 text-emerald-600" />
                    ) : (
                      <X className="size-4 shrink-0 text-muted-foreground" />
                    )}
                  </span>
                  <span className="mt-3 block h-16 rounded-md border border-border bg-zinc-50 p-2">
                    <WidgetPreview id={widget.id} />
                  </span>
                </button>
              );
            })}
          </div>
          <DialogFooter>
            <Button onClick={() => setIsWidgetDialogOpen(false)}>Готово</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={isRenameDialogOpen} onOpenChange={setIsRenameDialogOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Название дашборда</DialogTitle>
            <DialogDescription>{activeTab.title}</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              renameTab();
            }}
            className="space-y-4"
          >
            <Input
              value={renameValue}
              onChange={(event) => setRenameValue(event.target.value)}
              autoFocus
              className="h-10"
            />
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsRenameDialogOpen(false)}
              >
                Отмена
              </Button>
              <Button type="submit" disabled={!renameValue.trim()}>
                Сохранить
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Удалить дашборд</DialogTitle>
            <DialogDescription>{activeTab.title}</DialogDescription>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Вкладка и ее набор виджетов будут удалены из этого рабочего места.
          </p>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsDeleteDialogOpen(false)}
            >
              Отмена
            </Button>
            <Button type="button" variant="destructive" onClick={deleteTab}>
              Удалить
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <GlobalSearch open={searchOpen} onOpenChange={setSearchOpen} />
    </div>
  );
};
