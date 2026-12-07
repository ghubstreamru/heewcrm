import React, {
  createContext,
  Suspense,
  lazy,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Bed,
  Box,
  Building2,
  Boxes,
  CalendarDays,
  ChartLine,
  ChartPie,
  Check,
  Clock3,
  ChevronDown,
  ChevronUp,
  CircleHelp,
  CircleUserRound,
  Columns3,
  Copy,
  CreditCard,
  FileText,
  FileUp,
  FileHeart,
  FlaskConical,
  GitBranch,
  GripVertical,
  LayoutDashboard,
  KeyRound,
  ListTodo,
  LogOut,
  Menu,
  MessageSquareText,
  Minus,
  Package,
  PawPrint,
  Pencil,
  PhoneCall,
  Pin,
  PinOff,
  Plug,
  Plus,
  Rows3,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Syringe,
  Table2,
  TextQuote,
  Trash2,
  TrendingDown,
  TrendingUp,
  UserRound,
  Users,
  WalletCards,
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
import { ClientOperationsPage } from "@/components/engagement/client-operations-page";
import { ReceptionWorkspacePage } from "@/components/reception/reception-workspace-page";
import { UnisenderReportsPage } from "@/components/engagement/unisender-reports-page";
import { AccessSettingsPage } from "@/components/settings/access-settings-page";
import { AppointmentReasonsPage } from "@/components/settings/appointment-reasons-page";
import { ResourcesPage } from "@/components/settings/resources-page";
import { MedicalRecordsPage } from "@/components/medical/medical-records-page";
import { LaboratoryPage } from "@/components/laboratory/laboratory-page";
import { BillingPage } from "@/components/billing/billing-page";
import { ClinicPreferencesPage } from "@/components/settings/clinic-preferences-page";
import { ViewsLayoutsSettingsPage } from "@/components/settings/views-layouts-settings-page";
import { CustomObjectsSettingsPage } from "@/components/settings/custom-objects-settings-page";
import { ImportJobsPage } from "@/components/settings/import-jobs-page";
import { PublicApiSettingsPage } from "@/components/settings/public-api-settings-page";
import { WorkflowsSettingsPage } from "@/components/settings/workflows-settings-page";
import { IntegrationsSettingsPage } from "@/components/settings/integrations-settings-page";
import { CustomObjectPage } from "@/components/custom-objects/custom-object-page";
import { MetadataIcon } from "@/components/metadata/metadata-icon";
import { formatIsoDateRu, formatTimeZoneRu, setClinicTimezone } from "@/lib/clinic-time";
import { VaccinationsPage } from "@/components/vaccinations/vaccinations-page";
import { DoctorWorkdayPage } from "@/components/dashboard/doctor-workday-page";
import { ExecutiveDashboardView } from "@/components/dashboard/executive-dashboard-view";
import { type OnboardingStatus } from "@/components/dashboard/clinic-onboarding-card";
import { TasksPage } from "@/components/tasks/tasks-page";
import { TelephonyPage } from "@/components/telephony/telephony-page";
import { IncomingCallPanel } from "@/components/telephony/incoming-call-panel";
import { CopilotSidebar } from "@/components/ai/copilot-sidebar";
import { ProfilePage } from "@/components/profile/profile-page";
import { InventoryPage } from "@/components/inventory/inventory-page";
import { InpatientPage } from "@/components/inpatient/inpatient-page";
import { PayrollPage } from "@/components/payroll/payroll-page";
import { ReportsPage } from "@/components/reports/reports-page";
const PrintTemplatesPage = lazy(() =>
  import("@/components/documents/print-templates-page").then((module) => ({
    default: module.PrintTemplatesPage,
  })),
);

const settingsNavClass = (active: boolean) =>
  cn(
    "flex w-auto min-w-0 shrink-0 items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] transition-colors lg:w-full",
    active
      ? "bg-[#F3F4F6] font-medium text-[#111318]"
      : "font-normal text-[#525866] hover:bg-[#F9FAFB] hover:text-[#111318]",
  );

function settingsEntryPath(permissions: string[] = []) {
  const allowed = new Set(permissions);
  if (allowed.has("clinic_settings.manage")) return "/settings/general";
  if (allowed.has("documents.manage")) return "/settings/documents";
  if (allowed.has("appointment_reasons.manage")) return "/settings/appointment-reasons";
  if (allowed.has("resources.manage")) return "/settings/resources";
  if (allowed.has("telephony.manage")) return "/settings/telephony";
  if (allowed.has("communications.manage")) return "/settings/integrations";
  if (allowed.has("views.manage") || allowed.has("layouts.manage")) return "/settings/views-layouts";
  if (allowed.has("objects.manage")) return "/settings/objects";
  if (allowed.has("workflow.manage") || allowed.has("workflow.run")) return "/settings/workflows";
  if (allowed.has("imports.manage")) return "/settings/imports";
  if (allowed.has("api.manage")) return "/settings/api";
  if (["ai.builder", "ai.manage"].some((permission) => allowed.has(permission))) return "/settings/ai";
  if (allowed.has("staff.manage")) return "/settings/access";
  return null;
}

type NavigationItem = {
  id: string;
  label: string;
  path: string;
  active: boolean;
  visible: boolean;
  icon?: React.ComponentType<{ className?: string }>;
  metadataIcon?: string;
};

type WidgetId =
  | "overview"
  | "clinics"
  | "finance"
  | "problems"
  | "schedule"
  | "stock"
  | "paid_number"
  | "status_table"
  | "revenue_line"
  | "branch_bar"
  | "status_pie"
  | "period_text";

type DashboardWidgetType =
  | "system"
  | "number"
  | "table"
  | "line"
  | "bar"
  | "pie"
  | "text";

interface DashboardTab {
  id: string;
  title: string;
  pinned: boolean;
  visibility: "shared" | "personal";
  isOwner: boolean;
  version: number;
  widgets: DashboardWidgetInstance[];
}

type DashboardWidgetWidth = "half" | "full";
type DashboardWidgetHeight = "compact" | "regular" | "tall";

interface DashboardWidgetInstance {
  instanceId: string;
  widgetId: WidgetId;
  width: DashboardWidgetWidth;
  height: DashboardWidgetHeight;
  version: number;
}

interface DashboardStorageEnvelope {
  schemaVersion: 2;
  tabs: DashboardTab[];
}

interface DashboardMetricExplanation {
  sources: Array<{
    object: string;
    label: string;
    fields: string[];
    canOpen: boolean;
  }>;
  metrics: Array<{ label: string; formula: string }>;
}

interface DashboardSourceRecord {
  id: string;
  title: string;
  subtitle: string;
  occurredAt: string | null;
  href: string | null;
  values: Array<{ label: string; value: string }>;
}

interface DashboardAppliedFilter {
  scope: "selected_period" | "clinic_day" | "as_of_future" | "overdue_as_of" | "current_state" | "all_records";
  label: string;
  timeZone: string;
  asOf: string;
  start: string | null;
  end: string | null;
  localStart: string | null;
  localEndInclusive: string | null;
}

interface DashboardDataQuality {
  state: "ready" | "empty" | "incomplete";
  records: number;
  incompleteRecords: number;
  issues: Array<{
    code: string;
    label: string;
    object: string;
    fields: string[];
    count: number;
  }>;
}

interface DashboardData {
  generatedAt: string;
  metricExplanations: Partial<Record<WidgetId, DashboardMetricExplanation>>;
  dataQuality: Partial<Record<WidgetId, DashboardDataQuality>>;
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
  type: DashboardWidgetType;
}> = [
  {
    id: "overview",
    title: "Сводка",
    description: "Ключевые показатели сети",
    icon: BarChart3,
    type: "system",
  },
  {
    id: "clinics",
    title: "Клиники",
    description: "Сравнение филиалов",
    icon: Building2,
    type: "system",
  },
  {
    id: "problems",
    title: "Внимание",
    description: "Долги, остатки и слоты",
    icon: AlertTriangle,
    type: "system",
  },
  {
    id: "finance",
    title: "Счета и оплаты",
    description: "Динамика счетов и оплат",
    icon: CreditCard,
    type: "system",
  },
  {
    id: "schedule",
    title: "Приемы",
    description: "Ближайшие записи",
    icon: CalendarDays,
    type: "system",
  },
  {
    id: "stock",
    title: "Остатки",
    description: "Позиции ниже минимума",
    icon: Package,
    type: "system",
  },
  {
    id: "paid_number",
    title: "Оплачено за период",
    description: "Один крупный показатель и сравнение",
    icon: CreditCard,
    type: "number",
  },
  {
    id: "status_table",
    title: "Статусы приёмов",
    description: "Точная таблица количества и долей",
    icon: Table2,
    type: "table",
  },
  {
    id: "revenue_line",
    title: "Тренд выставленных счетов",
    description: "Изменение суммы счетов по дням",
    icon: ChartLine,
    type: "line",
  },
  {
    id: "branch_bar",
    title: "Оплата по филиалам",
    description: "Сравнение филиалов по оплатам",
    icon: BarChart3,
    type: "bar",
  },
  {
    id: "status_pie",
    title: "Структура приёмов",
    description: "Доли статусов в выбранном периоде",
    icon: ChartPie,
    type: "pie",
  },
  {
    id: "period_text",
    title: "Комментарий по периоду",
    description: "Краткая управленческая расшифровка",
    icon: TextQuote,
    type: "text",
  },
];

const defaultWidgetSize = (
  widgetId: WidgetId,
): Pick<DashboardWidgetInstance, "width" | "height"> => ({
  width:
    widgetId === "overview" || widgetId === "clinics" ? "full" : "half",
  height:
    widgetId === "overview" || widgetId === "paid_number"
      ? "compact"
      : "regular",
});

const createWidgetInstance = (
  widgetId: WidgetId,
  instanceId: string = crypto.randomUUID(),
): DashboardWidgetInstance => ({
  instanceId,
  widgetId,
  ...defaultWidgetSize(widgetId),
  version: 1,
});

const defaultTabs: DashboardTab[] = [
  {
    id: "main",
    title: "Основной",
    pinned: true,
    visibility: "shared",
    isOwner: true,
    version: 1,
    widgets: (
      ["overview", "clinics", "problems", "finance", "schedule", "stock"] as WidgetId[]
    ).map((widgetId, index) =>
      createWidgetInstance(widgetId, `main-${widgetId}-${index + 1}`),
    ),
  },
];

const availableWidgetIds = new Set<WidgetId>(
  availableWidgets.map((widget) => widget.id),
);
const isServerDashboardId = (value: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

const normalizeDashboardTabs = (value: unknown): DashboardTab[] => {
  const candidate = value as
    | DashboardStorageEnvelope
    | Array<Record<string, unknown>>
    | null;
  const rawTabs = Array.isArray(candidate)
    ? candidate
    : candidate?.schemaVersion === 2 && Array.isArray(candidate.tabs)
      ? candidate.tabs
      : [];

  return rawTabs
    .slice(0, 20)
    .map((rawTab, tabIndex) => {
      const tab = rawTab as unknown as Record<string, unknown>;
      const tabId =
        typeof tab.id === "string" && tab.id.trim()
          ? tab.id.trim().slice(0, 80)
          : `dashboard-${tabIndex + 1}`;
      const rawWidgets = Array.isArray(tab.widgets) ? tab.widgets : [];
      const widgets = rawWidgets
        .slice(0, 40)
        .map((rawWidget, widgetIndex) => {
          const legacyWidgetId =
            typeof rawWidget === "string" ? rawWidget : null;
          const widget =
            rawWidget && typeof rawWidget === "object"
              ? (rawWidget as Record<string, unknown>)
              : null;
          const widgetId = String(
            legacyWidgetId || widget?.widgetId || "",
          ) as WidgetId;
          if (!availableWidgetIds.has(widgetId)) return null;
          const defaults = defaultWidgetSize(widgetId);
          return {
            instanceId:
              typeof widget?.instanceId === "string" && widget.instanceId
                ? widget.instanceId.slice(0, 120)
                : `${tabId}-${widgetId}-${widgetIndex + 1}`,
            widgetId,
            width:
              widget?.width === "half" || widget?.width === "full"
                ? widget.width
                : defaults.width,
            height:
              widget?.height === "compact" ||
              widget?.height === "regular" ||
              widget?.height === "tall"
                ? widget.height
                : defaults.height,
            version:
              Number.isInteger(widget?.version) && Number(widget?.version) > 0
                ? Number(widget?.version)
                : 1,
          } satisfies DashboardWidgetInstance;
        })
        .filter((widget): widget is DashboardWidgetInstance => Boolean(widget));
      return {
        id: tabId,
        title:
          typeof tab.title === "string" && tab.title.trim()
            ? tab.title.trim().slice(0, 80)
            : `Дашборд ${tabIndex + 1}`,
        pinned: Boolean(tab.pinned),
        visibility: tab.visibility === "personal" ? "personal" : "shared",
        isOwner: tab.isOwner !== false,
        version:
          Number.isInteger(tab.version) && Number(tab.version) > 0
            ? Number(tab.version)
            : 1,
        widgets,
      } satisfies DashboardTab;
    })
    .filter((tab) => tab.widgets.length <= 40);
};

const widgetTypeLabels: Record<DashboardWidgetType, string> = {
  system: "Системный",
  number: "Число",
  table: "Таблица",
  line: "Линия",
  bar: "Столбцы",
  pie: "Круговая",
  text: "Текст",
};

const widgetHeightLabels: Record<DashboardWidgetHeight, string> = {
  compact: "Компактный",
  regular: "Обычный",
  tall: "Высокий",
};

const formatMoney = (value: number) =>
  new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency: "RUB",
    maximumFractionDigits: 0,
  }).format(value);

const formatDateTime = (value: string, timeZone?: string) =>
  new Intl.DateTimeFormat("ru-RU", {
    timeZone,
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));

const formatDashboardPeriod = (period: DashboardData["period"]) => {
  const start = formatIsoDateRu(period.localStart);
  const end = formatIsoDateRu(period.localEndInclusive);
  return start === end ? start : `${start} — ${end}`;
};

const formatTimeZone = (timeZone: string, instant: string) =>
  formatTimeZoneRu(timeZone, instant);

const formatShortDate = (value: string) =>
  new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
  }).format(new Date(value));

const appointmentStatusMeta: Record<
  string,
  { label: string; color: string; chartColor: string }
> = {
  planned: {
    label: "Запланированы",
    color: "bg-slate-400",
    chartColor: "#94a3b8",
  },
  confirmed: {
    label: "Подтверждены",
    color: "bg-sky-500",
    chartColor: "#0ea5e9",
  },
  arrived: {
    label: "Ожидают",
    color: "bg-amber-500",
    chartColor: "#f59e0b",
  },
  in_progress: {
    label: "На приёме",
    color: "bg-violet-500",
    chartColor: "#8b5cf6",
  },
  completed: {
    label: "Завершены",
    color: "bg-emerald-500",
    chartColor: "#10b981",
  },
  cancelled: {
    label: "Отменены",
    color: "bg-rose-400",
    chartColor: "#fb7185",
  },
  no_show: {
    label: "Не явились",
    color: "bg-red-600",
    chartColor: "#dc2626",
  },
};

const unknownAppointmentStatus = {
  label: "Другой статус",
  color: "bg-zinc-400",
  chartColor: "#a1a1aa",
};

function MetricTile({
  title,
  value,
  icon: Icon,
  tone = "neutral",
  comparison,
  comparisonUnit = "count",
  inverseComparison = false,
}: {
  title: string;
  value: string;
  icon: React.ElementType;
  tone?: "neutral" | "good" | "warn" | "danger" | "info";
  comparison?: number;
  comparisonUnit?: "count" | "money";
  inverseComparison?: boolean;
}) {
  const widgetHeight = useContext(DashboardSizeContext);
  const compact = widgetHeight === "compact";
  const toneStyle = {
    neutral: {
      icon: "border-zinc-200 bg-zinc-50 text-zinc-700",
      glow: "bg-zinc-200/50",
    },
    good: {
      icon: "border-emerald-200 bg-emerald-50 text-emerald-700",
      glow: "bg-emerald-200/50",
    },
    warn: {
      icon: "border-amber-200 bg-amber-50 text-amber-800",
      glow: "bg-amber-200/50",
    },
    danger: {
      icon: "border-rose-200 bg-rose-50 text-rose-700",
      glow: "bg-rose-200/50",
    },
    info: {
      icon: "border-sky-200 bg-sky-50 text-sky-700",
      glow: "bg-sky-200/50",
    },
  }[tone];
  const hasComparison = comparison !== undefined && Number.isFinite(comparison);
  const comparisonIsNeutral = comparison === 0;
  const comparisonIsPositive =
    hasComparison &&
    !comparisonIsNeutral &&
    (inverseComparison ? comparison < 0 : comparison > 0);
  const ComparisonIcon = comparisonIsNeutral
    ? Minus
    : comparison && comparison > 0
      ? TrendingUp
      : TrendingDown;
  const comparisonValue =
    comparison === undefined
      ? ""
      : comparison === 0
        ? "Без изменений"
        : `${comparison > 0 ? "+" : "−"}${Math.abs(comparison).toLocaleString("ru-RU")}${comparisonUnit === "money" ? " ₽" : ""}`;

  return (
    <div
      className={cn(
        "group relative flex h-full min-h-0 flex-col overflow-hidden rounded-xl bg-muted/35 transition-colors hover:bg-muted/55",
        compact ? "p-2 sm:p-3" : "p-4",
      )}
    >
      <div
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute -right-8 -top-8 size-20 rounded-full opacity-40 blur-2xl transition-opacity group-hover:opacity-70",
          toneStyle.glow,
        )}
      />
      <div className="relative flex shrink-0 items-start justify-between gap-3">
        <p className="pt-0.5 text-xs font-medium text-muted-foreground sm:text-sm">
          {title}
        </p>
        <div
          className={cn(
            "shrink-0 items-center justify-center rounded-lg border",
            compact ? "hidden sm:flex" : "flex",
            compact ? "size-7" : "size-8",
            toneStyle.icon,
          )}
        >
          <Icon className={compact ? "size-3.5" : "size-4"} />
        </div>
      </div>
      <p
        className={cn(
          "relative shrink-0 truncate font-semibold tracking-tight tabular-nums text-foreground",
          compact ? "mt-1 text-lg xl:text-xl" : "mt-2 text-xl xl:text-2xl",
        )}
      >
        {value}
      </p>
      {hasComparison && (
        <div className={cn("relative mt-auto flex shrink-0 flex-wrap items-center gap-1.5", compact ? "pt-1" : "pt-3")}>
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums",
              comparisonIsNeutral && "bg-muted text-muted-foreground",
              comparisonIsPositive && "bg-emerald-50 text-emerald-700",
              !comparisonIsNeutral &&
                !comparisonIsPositive &&
                "bg-rose-50 text-rose-700",
            )}
          >
            <ComparisonIcon className="size-3.5" aria-hidden="true" />
            {comparisonValue}
          </span>
          <span className={cn("text-[11px] text-muted-foreground", compact && "hidden 2xl:inline")}>
            к прошлому периоду
          </span>
        </div>
      )}
    </div>
  );
}

const DashboardQualityContext = createContext<DashboardDataQuality | null>(null);
const DashboardSizeContext = createContext<DashboardWidgetHeight>("regular");

function WidgetFrame({
  title,
  icon: Icon,
  children,
}: {
  title: string;
  icon: React.ElementType;
  children: React.ReactNode;
}) {
  const quality = useContext(DashboardQualityContext);
  const widgetHeight = useContext(DashboardSizeContext);
  return (
    <section className="flex h-full flex-col overflow-hidden rounded-xl border border-border/80 bg-card shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex h-11 shrink-0 items-center gap-2 border-b border-border/70 px-4">
        <span className="flex size-7 items-center justify-center rounded-lg bg-muted/70 text-muted-foreground">
          <Icon className="size-3.5" />
        </span>
        <h2 className="text-sm font-semibold">{title}</h2>
      </div>
      <div className={cn("min-h-0 flex-1 overflow-auto", widgetHeight === "compact" ? "p-3" : "p-4")}>
        {quality?.state === "incomplete" && (
          <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-amber-950" role="status">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-700" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-xs font-semibold">Показатель рассчитан по неполным данным</p>
                <ul className="mt-1 space-y-1 text-xs leading-5 text-amber-900/85">
                  {quality.issues.map((item) => (
                    <li key={item.code}>{item.label}: {item.count.toLocaleString("ru-RU")}</li>
                  ))}
                </ul>
                <p className="mt-1 text-[11px] text-amber-800">Исправьте записи или откройте «Как рассчитано», чтобы проверить источник.</p>
              </div>
            </div>
          </div>
        )}
        {children}
      </div>
    </section>
  );
}

const dashboardEmptyCopy: Record<WidgetId, { title: string; description: string; action: string; path: string }> = {
  overview: { title: "Пока нечего сравнивать", description: "Добавьте счета или приёмы — сводка и сравнение с прошлым периодом появятся автоматически.", action: "Перейти к приёмам", path: "/appointments" },
  clinics: { title: "Филиалы ещё не добавлены", description: "После настройки филиалов здесь появятся выручка, приёмы, врачи и загрузка по каждому адресу.", action: "Открыть настройки", path: "/settings/general" },
  finance: { title: "Счетов и оплат не было", description: "В выбранном периоде нет счетов. График появится после первого выставленного счёта.", action: "Перейти к счетам", path: "/billing" },
  problems: { title: "Очередь пока пуста", description: "Здесь появятся просроченные счета и задачи, неподтверждённые записи и критичные остатки.", action: "Перейти к задачам", path: "/tasks" },
  schedule: { title: "Ближайших записей нет", description: "Новые будущие приёмы появятся здесь по времени клиники.", action: "Открыть расписание", path: "/appointments" },
  stock: { title: "Склад пока не заполнен", description: "Добавьте позиции и минимальные остатки, чтобы видеть своевременные предупреждения.", action: "Перейти на склад", path: "/inventory" },
  paid_number: { title: "Оплат за период нет", description: "Показатель и сравнение появятся после оплаты счёта в выбранном периоде.", action: "Перейти к счетам", path: "/billing" },
  status_table: { title: "Приёмов за период нет", description: "Таблица заполнится, когда в выбранном периоде появятся записи со статусами.", action: "Открыть расписание", path: "/appointments" },
  revenue_line: { title: "Счетов за период нет", description: "Линия тренда появится после первого выставленного счёта — нулевые точки не дорисовываются.", action: "Перейти к счетам", path: "/billing" },
  branch_bar: { title: "Оплат по филиалам нет", description: "Диаграмма появится, когда в выбранном периоде будет зафиксирована хотя бы одна оплата.", action: "Перейти к счетам", path: "/billing" },
  status_pie: { title: "Структуру пока не из чего собрать", description: "Диаграмма появится после первого приёма в выбранном периоде.", action: "Открыть расписание", path: "/appointments" },
  period_text: { title: "Комментарий появится вместе с данными", description: "Автоматическое резюме формируется только из реальных счетов, приёмов и очередей внимания.", action: "Перейти к приёмам", path: "/appointments" },
};

function DashboardEmptyState({ id, navigate }: { id: WidgetId; navigate: (path: string) => void }) {
  const copy = dashboardEmptyCopy[id];
  const widget = availableWidgets.find((item) => item.id === id)!;
  const Icon = widget.icon;
  return (
    <WidgetFrame title={widget.title} icon={Icon}>
      <div className="flex h-full min-h-28 items-center justify-center px-2 py-4 text-center">
        <div className="flex max-w-lg flex-col items-center">
          <div className="flex size-9 items-center justify-center rounded-xl bg-muted text-muted-foreground">
            <Icon className="size-4" aria-hidden="true" />
          </div>
          <h3 className="mt-3 text-sm font-semibold">{copy.title}</h3>
          <p className="mt-1.5 max-w-md text-xs leading-5 text-muted-foreground sm:text-sm">{copy.description}</p>
          <button type="button" className="mt-3 text-xs font-medium text-foreground underline-offset-4 hover:underline" onClick={() => navigate(copy.path)}>
            {copy.action} <span aria-hidden="true">→</span>
          </button>
        </div>
      </div>
    </WidgetFrame>
  );
}

function OverviewWidget({ data }: { data: DashboardData }) {
  const comparison = data.comparison || data.summary;
  const moneyDelta = (key: "revenueTotal" | "paidTotal" | "debtTotal" | "avgCheck") => data.summary[key] - comparison[key];
  const countDelta = (key: "appointments" | "noShows") => data.summary[key] - comparison[key];
  return (
    <WidgetFrame title="Итоги периода" icon={BarChart3}>
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-3">
        <MetricTile
          title="Выставлено"
          value={formatMoney(data.summary.revenueTotal)}
          icon={CreditCard}
          tone="info"
          comparison={moneyDelta("revenueTotal")}
          comparisonUnit="money"
        />
        <MetricTile
          title="Оплачено"
          value={formatMoney(data.summary.paidTotal)}
          icon={Check}
          tone="good"
          comparison={moneyDelta("paidTotal")}
          comparisonUnit="money"
        />
        <MetricTile
          title="Долг"
          value={formatMoney(data.summary.debtTotal)}
          icon={AlertTriangle}
          tone="warn"
          comparison={moneyDelta("debtTotal")}
          comparisonUnit="money"
          inverseComparison
        />
        <MetricTile
          title="Средний чек"
          value={formatMoney(data.summary.avgCheck)}
          icon={BarChart3}
          comparison={moneyDelta("avgCheck")}
          comparisonUnit="money"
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
          tone="danger"
          comparison={countDelta("noShows")}
          inverseComparison
        />
      </div>
    </WidgetFrame>
  );
}

function ClinicsWidget({ data }: { data: DashboardData }) {
  return (
    <WidgetFrame title="Филиалы" icon={Building2}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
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
      activeTone: "text-red-700",
    },
    {
      title: "Неподтверждённые записи",
      value: data.problems.unconfirmedAppointments,
      activeTone: "text-amber-700",
    },
    {
      title: "Критичные остатки",
      value: data.problems.lowStockItems,
      activeTone: "text-amber-700",
    },
    {
      title: "Просроченные задачи",
      value: data.problems.overdueTasks,
      activeTone: "text-rose-700",
    },
  ];
  const statusTotal = data.appointmentStatuses.reduce(
    (sum, item) => sum + item.count,
    0,
  );

  return (
    <WidgetFrame title="Очередь руководителя" icon={AlertTriangle}>
      <div className="grid grid-cols-2 gap-2">
        {problems.map((item) => (
          <div
            key={item.title}
            className="min-w-0 rounded-lg bg-muted/45 p-3"
          >
            <p className="break-words text-xs text-muted-foreground">{item.title}</p>
            <p className={cn("mt-1.5 text-2xl font-semibold tabular-nums", item.value > 0 ? item.activeTone : "text-emerald-700")}>
              {item.value}
            </p>
            {item.value === 0 && <p className="mt-0.5 text-[11px] text-emerald-700">Нет проблем</p>}
          </div>
        ))}
      </div>
      <div className="mt-3 rounded-lg bg-muted/25 p-3">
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
                  className={(appointmentStatusMeta[item.status] || unknownAppointmentStatus).color}
                  style={{ width: `${(item.count / statusTotal) * 100}%` }}
                  title={`${(appointmentStatusMeta[item.status] || unknownAppointmentStatus).label}: ${item.count}`}
                />
              ))}
            </div>
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
              {data.appointmentStatuses.map((item) => (
                <div key={item.status} className="flex items-center gap-1.5 text-xs">
                  <span className={cn("size-2 rounded-full", (appointmentStatusMeta[item.status] || unknownAppointmentStatus).color)} />
                  <span className="text-muted-foreground">{(appointmentStatusMeta[item.status] || unknownAppointmentStatus).label}</span>
                  <span className="font-semibold">{item.count}</span>
                </div>
              ))}
            </div>
          </>
        ) : (
          <p className="py-3 text-center text-xs text-muted-foreground">В выбранном периоде записей нет</p>
        )}
      </div>
      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <div className="rounded-lg bg-muted/25 p-3">
          <p className="text-sm font-medium">Просроченные счета</p>
          <div className="mt-2 space-y-2">
            {data.debtors.length ? data.debtors.map((invoice) => (
              <button key={invoice.id} onClick={() => navigate(`/billing?invoiceId=${invoice.id}`)} className="flex w-full items-center justify-between gap-3 rounded-md text-left text-xs hover:bg-muted/60">
                <span className="min-w-0"><span className="block truncate font-medium">{invoice.clientName}{invoice.petName ? ` · ${invoice.petName}` : ""}</span><span className="text-muted-foreground">{invoice.clinicName} · {formatShortDate(invoice.dueDate)}</span></span>
                <span className="shrink-0 font-medium text-rose-700">{formatMoney(invoice.amount - invoice.paidAmount)}</span>
              </button>
            )) : <p className="py-3 text-xs text-muted-foreground">Просроченных счетов нет</p>}
          </div>
        </div>
        <div className="rounded-lg bg-muted/25 p-3">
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
    <WidgetFrame title="Счета и оплаты" icon={CreditCard}>
      <div className="flex h-full min-h-0 flex-col">
        {data.financeByDay.length ? (
          <div className="relative flex min-h-44 flex-1 pt-1">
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
            className="grid w-full grid-cols-[1fr_auto] gap-3 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-muted/60"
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
            <div key={item.id} className="rounded-lg bg-muted/30 p-3">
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

function PaidNumberWidget({ data }: { data: DashboardData }) {
  return (
    <WidgetFrame title="Оплачено за период" icon={CreditCard}>
      <MetricTile
        title="Получено от клиентов"
        value={formatMoney(data.summary.paidTotal)}
        icon={Check}
        tone="good"
        comparison={data.summary.paidTotal - data.comparison.paidTotal}
        comparisonUnit="money"
      />
    </WidgetFrame>
  );
}

function StatusTableWidget({ data }: { data: DashboardData }) {
  const total = data.appointmentStatuses.reduce(
    (sum, item) => sum + item.count,
    0,
  );
  const rows = [...data.appointmentStatuses].sort(
    (left, right) => right.count - left.count,
  );

  return (
    <WidgetFrame title="Статусы приёмов" icon={Table2}>
      {rows.length ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="pb-2 font-medium">Статус</th>
                <th className="pb-2 text-right font-medium">Приёмов</th>
                <th className="pb-2 text-right font-medium">Доля</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((item) => {
                const meta =
                  appointmentStatusMeta[item.status] ||
                  unknownAppointmentStatus;
                return (
                  <tr key={item.status} className="border-b last:border-0">
                    <td className="py-3">
                      <span className="flex items-center gap-2 font-medium">
                        <span className={cn("size-2 rounded-full", meta.color)} />
                        {meta.label}
                      </span>
                    </td>
                    <td className="py-3 text-right font-semibold tabular-nums">
                      {item.count}
                    </td>
                    <td className="py-3 text-right text-muted-foreground tabular-nums">
                      {total ? Math.round((item.count / total) * 100) : 0}%
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="flex min-h-48 items-center justify-center text-sm text-muted-foreground">
          В выбранном периоде приёмов нет
        </p>
      )}
    </WidgetFrame>
  );
}

function RevenueLineWidget({ data }: { data: DashboardData }) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const maxValue = Math.max(1, ...data.financeByDay.map((item) => item.revenue));
  const pointFor = (value: number, index: number) => ({
    x:
      data.financeByDay.length === 1
        ? 200
        : 12 + (index / (data.financeByDay.length - 1)) * 376,
    y: 170 - (value / maxValue) * 148,
  });
  const points = data.financeByDay.map((item, index) =>
    pointFor(item.revenue, index),
  );
  const selected =
    activeIndex === null ? null : data.financeByDay[activeIndex];

  return (
    <WidgetFrame title="Тренд выставленных счетов" icon={ChartLine}>
      {data.financeByDay.length ? (
        <div className="flex min-h-64 flex-col">
          <div className="relative min-h-52 flex-1">
            {selected && (
              <div className="pointer-events-none absolute right-2 top-1 z-10 rounded-lg border bg-popover px-3 py-2 text-xs shadow-md">
                <p className="font-medium">{formatShortDate(selected.date)}</p>
                <p className="mt-1 text-sky-700">
                  Выставлено: {formatMoney(selected.revenue)}
                </p>
              </div>
            )}
            <svg
              viewBox="0 0 400 190"
              preserveAspectRatio="none"
              className="absolute inset-0 size-full overflow-visible"
              role="img"
              aria-label="Динамика выставленных счетов по дням"
            >
              {[22, 71, 120, 170].map((y) => (
                <line
                  key={y}
                  x1="12"
                  x2="388"
                  y1={y}
                  y2={y}
                  className="stroke-border"
                  strokeDasharray="4 5"
                  vectorEffect="non-scaling-stroke"
                />
              ))}
              <polyline
                points={points.map((point) => `${point.x},${point.y}`).join(" ")}
                fill="none"
                className="stroke-sky-500"
                strokeWidth="3"
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
              {points.map((point, index) => (
                <circle
                  key={data.financeByDay[index].date}
                  cx={point.x}
                  cy={point.y}
                  r={activeIndex === index ? 5 : 3.5}
                  className="fill-card stroke-sky-500"
                  strokeWidth="2.5"
                  vectorEffect="non-scaling-stroke"
                />
              ))}
            </svg>
            <div className="absolute inset-0 flex">
              {data.financeByDay.map((day, index) => (
                <button
                  key={day.date}
                  type="button"
                  className="h-full min-w-7 flex-1 rounded outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  aria-label={`${formatShortDate(day.date)}. Выставлено ${formatMoney(day.revenue)}`}
                  onMouseEnter={() => setActiveIndex(index)}
                  onMouseLeave={() => setActiveIndex(null)}
                  onFocus={() => setActiveIndex(index)}
                  onBlur={() => setActiveIndex(null)}
                />
              ))}
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between text-[11px] text-muted-foreground">
            <span>{formatShortDate(data.financeByDay[0].date)}</span>
            <span>Максимум: {formatMoney(maxValue)}</span>
            <span>{formatShortDate(data.financeByDay.at(-1)!.date)}</span>
          </div>
        </div>
      ) : (
        <p className="flex min-h-64 items-center justify-center text-sm text-muted-foreground">
          За выбранный период счетов не было
        </p>
      )}
    </WidgetFrame>
  );
}

function BranchBarWidget({ data }: { data: DashboardData }) {
  const branches = [...data.clinics].sort((left, right) => right.paid - left.paid);
  const maxPaid = Math.max(1, ...branches.map((branch) => branch.paid));

  return (
    <WidgetFrame title="Оплата по филиалам" icon={BarChart3}>
      {branches.length ? (
        <div className="space-y-4 py-1">
          {branches.map((branch) => (
            <div key={branch.id}>
              <div className="mb-1.5 flex items-center justify-between gap-3 text-xs">
                <span className="truncate font-medium">{branch.name}</span>
                <span className="shrink-0 font-semibold tabular-nums">
                  {formatMoney(branch.paid)}
                </span>
              </div>
              <div className="h-3 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full min-w-0.5 rounded-full bg-emerald-500 transition-[width]"
                  style={{ width: `${(branch.paid / maxPaid) * 100}%` }}
                  title={`${branch.name}: ${formatMoney(branch.paid)}`}
                />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="flex min-h-48 items-center justify-center text-sm text-muted-foreground">
          Филиалы ещё не добавлены
        </p>
      )}
    </WidgetFrame>
  );
}

function StatusPieWidget({ data }: { data: DashboardData }) {
  const total = data.appointmentStatuses.reduce(
    (sum, item) => sum + item.count,
    0,
  );
  let cursor = 0;
  const segments = data.appointmentStatuses.map((item) => {
    const start = cursor;
    cursor += total ? (item.count / total) * 100 : 0;
    const meta = appointmentStatusMeta[item.status] || unknownAppointmentStatus;
    return { ...item, meta, start, end: cursor };
  });
  const gradient = segments.length
    ? `conic-gradient(${segments
        .map(
          (segment) =>
            `${segment.meta.chartColor} ${segment.start}% ${segment.end}%`,
        )
        .join(", ")})`
    : undefined;

  return (
    <WidgetFrame title="Структура приёмов" icon={ChartPie}>
      {total ? (
        <div className="grid min-h-64 items-center gap-6 sm:grid-cols-[180px_1fr]">
          <div
            className="relative mx-auto size-44 rounded-full"
            style={{ background: gradient }}
            role="img"
            aria-label={`Структура ${total} приёмов по статусам`}
          >
            <div className="absolute inset-8 flex flex-col items-center justify-center rounded-full bg-card shadow-inner">
              <span className="text-3xl font-semibold tabular-nums">{total}</span>
              <span className="text-xs text-muted-foreground">приёмов</span>
            </div>
          </div>
          <div className="space-y-2.5">
            {segments.map((segment) => (
              <div
                key={segment.status}
                className="flex items-center gap-2 text-xs"
              >
                <span
                  className="size-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: segment.meta.chartColor }}
                />
                <span className="min-w-0 flex-1 truncate text-muted-foreground">
                  {segment.meta.label}
                </span>
                <span className="font-semibold tabular-nums">
                  {Math.round((segment.count / total) * 100)}%
                </span>
                <span className="w-6 text-right tabular-nums text-muted-foreground">
                  {segment.count}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <p className="flex min-h-64 items-center justify-center text-sm text-muted-foreground">
          В выбранном периоде приёмов нет
        </p>
      )}
    </WidgetFrame>
  );
}

function PeriodTextWidget({ data }: { data: DashboardData }) {
  const paidDelta = data.summary.paidTotal - data.comparison.paidTotal;
  const debtDelta = data.summary.debtTotal - data.comparison.debtTotal;
  const attentionTotal =
    data.problems.overdueInvoices +
    data.problems.unconfirmedAppointments +
    data.problems.lowStockItems +
    data.problems.overdueTasks;
  const notes = [
    paidDelta === 0
      ? `Оплаты остались на уровне прошлого периода — ${formatMoney(data.summary.paidTotal)}.`
      : `Оплаты ${paidDelta > 0 ? "выросли" : "снизились"} на ${formatMoney(Math.abs(paidDelta))} и составили ${formatMoney(data.summary.paidTotal)}.`,
    debtDelta === 0
      ? `Объём долга не изменился: ${formatMoney(data.summary.debtTotal)}.`
      : `Долг ${debtDelta < 0 ? "сократился" : "увеличился"} на ${formatMoney(Math.abs(debtDelta))}.`,
    data.summary.appointments
      ? `Проведено и запланировано ${data.summary.appointments.toLocaleString("ru-RU")} приёмов; неявок — ${data.summary.noShows.toLocaleString("ru-RU")}.`
      : "В выбранном периоде приёмов пока нет.",
    attentionTotal
      ? `В очереди руководителя ${attentionTotal.toLocaleString("ru-RU")} пунктов, требующих внимания.`
      : "Критичных пунктов в очереди руководителя нет.",
  ];

  return (
    <WidgetFrame title="Комментарий по периоду" icon={TextQuote}>
      <div className="flex h-full min-h-0 flex-col px-1 py-0.5">
        <p className="text-sm font-semibold">Коротко о ситуации</p>
        <ul className="mt-4 space-y-3 text-sm leading-6 text-foreground/85">
          {notes.map((note) => (
            <li key={note} className="flex gap-3">
              <span className="mt-2 size-1.5 shrink-0 rounded-full bg-sky-500" />
              <span>{note}</span>
            </li>
          ))}
        </ul>
        <p className="mt-auto pt-5 text-xs text-muted-foreground">
          Сформировано автоматически из показателей выбранного периода.
        </p>
      </div>
    </WidgetFrame>
  );
}

function DashboardWidget({ id, data, size, navigate }: { id: WidgetId; data: DashboardData; size: DashboardWidgetHeight; navigate:(path:string)=>void }) {
  const quality = data.dataQuality?.[id] || null;
  let content: React.ReactNode;
  if (quality?.state === "empty") content = <DashboardEmptyState id={id} navigate={navigate} />;
  else if (id === "overview") content = <OverviewWidget data={data} />;
  else if (id === "clinics") content = <ClinicsWidget data={data} />;
  else if (id === "finance") content = <FinanceWidget data={data} />;
  else if (id === "problems") content = <ProblemsWidget data={data} navigate={navigate} />;
  else if (id === "schedule") content = <ScheduleWidget data={data} navigate={navigate} />;
  else if (id === "stock") content = <StockWidget data={data} />;
  else if (id === "paid_number") content = <PaidNumberWidget data={data} />;
  else if (id === "status_table") content = <StatusTableWidget data={data} />;
  else if (id === "revenue_line") content = <RevenueLineWidget data={data} />;
  else if (id === "branch_bar") content = <BranchBarWidget data={data} />;
  else if (id === "status_pie") content = <StatusPieWidget data={data} />;
  else content = <PeriodTextWidget data={data} />;
  return (
    <DashboardSizeContext.Provider value={size}>
      <DashboardQualityContext.Provider value={quality}>{content}</DashboardQualityContext.Provider>
    </DashboardSizeContext.Provider>
  );
}

const DASHBOARD_FIELD_LABELS: Record<string, string> = {
  id: "Номер",
  name: "Название",
  clinic_id: "Филиал",
  branch_id: "Филиал",
  amount: "Сумма счёта",
  paid_amount: "Оплаченная сумма",
  invoice_date: "Дата счёта",
  due_date: "Срок оплаты",
  appointment_at: "Дата и время приёма",
  status: "Статус",
  confirmation_status: "Статус подтверждения",
  doctor_membership_id: "Врач",
  starts_at: "Начало смены",
  ends_at: "Окончание смены",
  interval_type: "Тип интервала",
  due_at: "Срок выполнения",
  quantity: "Текущий остаток",
  min_quantity: "Минимальный остаток",
  unit: "Единица измерения",
};

function WidgetExplanationContent({ explanation, widgetId, period, onNavigate }: {
  explanation: DashboardMetricExplanation;
  widgetId: WidgetId;
  period: DashboardData["period"];
  onNavigate: (path: string) => void;
}) {
  const [activeSource, setActiveSource] = useState<string | null>(null);
  const [records, setRecords] = useState<DashboardSourceRecord[]>([]);
  const [recordsError, setRecordsError] = useState("");
  const [recordsLoading, setRecordsLoading] = useState(false);
  const [appliedFilter, setAppliedFilter] = useState<DashboardAppliedFilter | null>(null);

  useEffect(() => {
    setActiveSource(null);
    setRecords([]);
    setRecordsError("");
    setAppliedFilter(null);
  }, [widgetId, period.asOf]);

  const openSource = async (objectCode: string) => {
    if (activeSource === objectCode) {
      setActiveSource(null);
      setRecords([]);
      setRecordsError("");
      setAppliedFilter(null);
      return;
    }
    setActiveSource(objectCode);
    setRecords([]);
    setRecordsError("");
    setAppliedFilter(null);
    setRecordsLoading(true);
    try {
      const params = new URLSearchParams({ widgetId, object: objectCode, period: period.preset, asOf: period.asOf, limit: "25" });
      const response = await fetch(`/api/owner/dashboard/source-records?${params}`, { credentials: "same-origin" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Не удалось загрузить исходные записи");
      setRecords(Array.isArray(payload.items) ? payload.items : []);
      setAppliedFilter(payload.appliedFilter || null);
    } catch (error) {
      setRecordsError(error instanceof Error ? error.message : "Не удалось загрузить исходные записи");
    } finally {
      setRecordsLoading(false);
    }
  };

  return (
    <div className="space-y-5 text-[13px] text-[#525866]">
      <div className="divide-y divide-[#EEF0F3] rounded-[10px] border border-[#E4E7EC] bg-[#FAFBFB]">
        {explanation.metrics.map((metric) => (
          <div key={`${metric.label}:${metric.formula}`} className="px-4 py-3 leading-relaxed">
            <p className="font-semibold text-[#111318]">{metric.label}</p>
            <p className="mt-0.5 text-[12.5px] text-[#525866]">{metric.formula}</p>
          </div>
        ))}
      </div>

      <div className="space-y-3" aria-label="Источники данных">
        <p className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[#868C98]">
          Источники данных
        </p>
        {explanation.sources.map((source) => {
          const valueHeaders =
            activeSource === source.object && records.length > 0
              ? records[0].values.map((v) => v.label)
              : [];
          return (
            <div
              key={source.object}
              className="overflow-hidden rounded-[10px] border border-[#E4E7EC] bg-white"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-[13.5px] font-semibold text-[#111318]">{source.label}</p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {source.fields.map((field) => (
                      <span
                        key={field}
                        className="rounded-md bg-[#F2F4F7] px-2 py-0.5 text-[11.5px] text-[#525866]"
                      >
                        {DASHBOARD_FIELD_LABELS[field] || field}
                      </span>
                    ))}
                  </div>
                </div>
                {source.canOpen ? (
                  <button
                    type="button"
                    onClick={() => void openSource(source.object)}
                    className="inline-flex h-8 shrink-0 items-center rounded-lg border border-[#E4E7EC] bg-white px-3 text-[12.5px] font-medium text-[#111318] transition-colors hover:border-[#CBD0D8] hover:bg-[#FAFBFB]"
                  >
                    {activeSource === source.object ? "Скрыть записи" : "Показать записи"}
                  </button>
                ) : (
                  <span className="text-[12px] text-[#868C98]">Нет доступа к записям</span>
                )}
              </div>

              {activeSource === source.object && (
                <div className="border-t border-[#EEF0F3]" aria-live="polite">
                  {appliedFilter && (
                    <div className="border-b border-[#EEF0F3] bg-[#FAFBFB] px-4 py-2 text-[12px] text-[#525866] tabular-nums">
                      <span className="font-medium text-[#111318]">Фильтр:</span>{" "}
                      {appliedFilter.label} · {formatTimeZoneRu(appliedFilter.timeZone, appliedFilter.asOf)}
                      {appliedFilter.localStart &&
                        appliedFilter.localEndInclusive &&
                        ` · ${formatIsoDateRu(appliedFilter.localStart)} — ${formatIsoDateRu(appliedFilter.localEndInclusive)}`}
                    </div>
                  )}

                  {recordsLoading ? (
                    <p className="py-6 text-center text-[12.5px] text-[#868C98]">
                      Загружаем записи...
                    </p>
                  ) : recordsError ? (
                    <p className="bg-[#FEF3F2] px-4 py-3 text-[12.5px] text-[#B42318]">
                      {recordsError}
                    </p>
                  ) : records.length === 0 ? (
                    <p className="py-6 text-center text-[12.5px] text-[#868C98]">
                      Подходящих записей нет.
                    </p>
                  ) : (
                    <div className="w-full overflow-x-auto">
                      <table className="w-full border-collapse text-[12.5px]">
                        <thead>
                          <tr className="border-b border-[#EEF0F3] bg-[#FAFBFB] text-left text-[11px] font-medium text-[#868C98]">
                            <th className="px-4 py-2 font-medium">Запись</th>
                            {valueHeaders.map((header) => (
                              <th
                                key={header}
                                className={cn(
                                  "whitespace-nowrap px-3 py-2 font-medium",
                                  ["Выставлено", "Оплачено", "Остаток", "Минимум"].includes(header)
                                    ? "text-right"
                                    : "text-left",
                                )}
                              >
                                {header}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EEF0F3]">
                          {records.map((record) => (
                            <tr
                              key={record.id}
                              onClick={record.href ? () => onNavigate(record.href!) : undefined}
                              className={cn(
                                "transition-colors",
                                record.href && "cursor-pointer hover:bg-[#F9FAFB]",
                              )}
                            >
                              <td className="min-w-[180px] px-4 py-2.5">
                                <p className="font-medium text-[#111318]">{record.title}</p>
                                {record.subtitle && (
                                  <p className="mt-0.5 text-[11.5px] text-[#868C98]">
                                    {record.subtitle}
                                  </p>
                                )}
                              </td>
                              {record.values.map((val) => {
                                const isNumeric = [
                                  "Выставлено",
                                  "Оплачено",
                                  "Остаток",
                                  "Минимум",
                                ].includes(val.label);
                                const isStatus = val.label === "Статус";
                                const statusDot =
                                  val.value === "Оплачен" ||
                                  val.value === "Подтверждён" ||
                                  val.value === "Завершён"
                                    ? "bg-[#0F766E]"
                                    : val.value === "Просрочен" ||
                                        val.value === "Неявка" ||
                                        val.value === "Отменён"
                                      ? "bg-[#B42318]"
                                      : "bg-[#98A2B3]";
                                return (
                                  <td
                                    key={`${record.id}:${val.label}`}
                                    className={cn(
                                      "whitespace-nowrap px-3 py-2.5",
                                      isNumeric
                                        ? "text-right font-medium text-[#111318] tabular-nums"
                                        : "text-[#525866]",
                                    )}
                                  >
                                    {isStatus ? (
                                      <span className="inline-flex items-center gap-1.5">
                                        <span className={cn("size-1.5 rounded-full", statusDot)} />
                                        {val.value}
                                      </span>
                                    ) : (
                                      val.value
                                    )}
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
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

  if (id === "paid_number") {
    return (
      <div className="flex h-full items-center justify-between gap-3 rounded-md bg-emerald-50 px-3">
        <div>
          <div className="h-1.5 w-14 rounded bg-emerald-200" />
          <div className="mt-2 text-lg font-semibold text-emerald-800">24 800 ₽</div>
        </div>
        <div className="size-7 rounded-lg border border-emerald-200 bg-white" />
      </div>
    );
  }

  if (id === "status_table") {
    return (
      <div className="space-y-1.5">
        {[82, 64, 46].map((width) => (
          <div key={width} className="flex items-center gap-2 border-b pb-1.5 last:border-0">
            <div className="size-1.5 rounded-full bg-sky-400" />
            <div className="h-1.5 rounded bg-zinc-300" style={{ width: `${width}%` }} />
            <div className="ml-auto h-1.5 w-5 rounded bg-zinc-400" />
          </div>
        ))}
      </div>
    );
  }

  if (id === "revenue_line") {
    return (
      <svg viewBox="0 0 160 56" className="size-full" aria-hidden="true">
        <path d="M2 45 L31 35 L62 39 L94 18 L126 26 L158 8" fill="none" stroke="#0ea5e9" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        {["2,45", "31,35", "62,39", "94,18", "126,26", "158,8"].map((point) => {
          const [cx, cy] = point.split(",");
          return <circle key={point} cx={cx} cy={cy} r="2.5" fill="white" stroke="#0ea5e9" strokeWidth="2" />;
        })}
      </svg>
    );
  }

  if (id === "branch_bar") {
    return (
      <div className="flex h-full items-end gap-3 px-3">
        {[74, 46, 60].map((height) => (
          <div key={height} className="flex flex-1 items-end">
            <div className="w-full rounded-t bg-emerald-400" style={{ height: `${height}%` }} />
          </div>
        ))}
      </div>
    );
  }

  if (id === "status_pie") {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="relative size-12 rounded-full" style={{ background: "conic-gradient(#0ea5e9 0 42%, #10b981 42% 73%, #f59e0b 73% 88%, #fb7185 88% 100%)" }}>
          <div className="absolute inset-3 rounded-full bg-zinc-50" />
        </div>
      </div>
    );
  }

  if (id === "period_text") {
    return (
      <div className="space-y-2 py-1">
        {[88, 72, 80].map((width) => (
          <div key={width} className="flex items-center gap-2">
            <div className="size-1.5 rounded-full bg-sky-400" />
            <div className="h-1.5 rounded bg-zinc-300" style={{ width: `${width}%` }} />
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
  const serverMigrationKey = `${storageKey}_server_migrated_v1`;
  const [tabs, setTabs] = useState<DashboardTab[]>(defaultTabs);
  const [activeTabId, setActiveTabId] = useState(defaultTabs[0].id);
  const [dashboardStorageReady, setDashboardStorageReady] = useState(false);
  const [dashboardServerReady, setDashboardServerReady] = useState(false);
  const [widgetSearch, setWidgetSearch] = useState("");
  const [widgetTypeFilter, setWidgetTypeFilter] = useState<"all" | DashboardWidgetType>("all");
  const [selectedWidgetId, setSelectedWidgetId] = useState<WidgetId>("overview");
  const [data, setData] = useState<DashboardData | null>(null);
  const [dashboardPeriod, setDashboardPeriod] = useState<"today" | "week" | "month">("week");
  const [isLoading, setIsLoading] = useState(true);
  const [isDashboardEditing, setIsDashboardEditing] = useState(false);
  const [isWidgetDialogOpen, setIsWidgetDialogOpen] = useState(false);
  const [explanationWidgetId, setExplanationWidgetId] = useState<WidgetId | null>(null);
  const [isRenameDialogOpen, setIsRenameDialogOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [onboarding, setOnboarding] = useState<OnboardingStatus | null>(null);
  const onboardingDismissKey = `heew.onboarding.dismissed.${user?.subdomain ?? "default"}`;
  const [onboardingDismissed, setOnboardingDismissed] = useState<boolean>(
    () => localStorage.getItem(`heew.onboarding.dismissed.${user?.subdomain ?? "default"}`) === "true",
  );
  const fetchOnboarding = useCallback(async () => {
    if (!user?.subdomain || user.role === "client") return;
    try {
      const res = await fetch("/api/onboarding/status", { credentials: "same-origin" });
      if (res.ok) {
        const payload = await res.json().catch(() => null);
        if (payload && Array.isArray(payload.steps)) {
          setOnboarding(payload);
        }
      }
    } catch {
      // non-blocking onboarding check
    }
  }, [user?.subdomain, user?.role]);
  useEffect(() => {
    setOnboardingDismissed(localStorage.getItem(onboardingDismissKey) === "true");
  }, [onboardingDismissKey]);
  const dismissOnboarding = useCallback(() => {
    setOnboardingDismissed(true);
    localStorage.setItem(onboardingDismissKey, "true");
  }, [onboardingDismissKey]);
  const [renameValue, setRenameValue] = useState("");
  const [draggedWidgetId, setDraggedWidgetId] = useState<string | null>(null);
  const [currentPath, setCurrentPath] = useState(window.location.pathname);
  useEffect(() => {
    void fetchOnboarding();
  }, [fetchOnboarding, currentPath]);
  const [customObjects, setCustomObjects] = useState<Array<{ code: string; pluralLabel: string; icon: string }>>([]);
  const [customObjectsLoaded, setCustomObjectsLoaded] = useState(false);
  const [telephonyEnabled, setTelephonyEnabled] = useState(false);
  const [unisenderReportsEnabled, setUnisenderReportsEnabled] = useState<boolean | null>(null);
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const latestTabsRef = useRef(tabs);
  latestTabsRef.current = tabs;
  const authenticatedUserId = user?.id;
  const isClientsRoute =
    currentPath === "/clients" || currentPath.startsWith("/clients/");
  const isPetsRoute =
    currentPath === "/pets" || currentPath.startsWith("/pets/");
  const isAppointmentsRoute =
    currentPath === "/appointments" || currentPath.startsWith("/appointments/");
  const isClientOperationsRoute =
    currentPath === "/client-operations" ||
    currentPath === "/communications" ||
    currentPath === "/engagement";
  const isReceptionRoute = currentPath === "/reception";
  const isUnisenderReportsRoute = currentPath === "/unisender-reports";
  const isMedicalRoute = currentPath === "/medical" || currentPath === "/medical-records" || currentPath.startsWith("/medical-records/");
  const isLaboratoryRoute = currentPath === "/laboratory" || currentPath.startsWith("/laboratory/");
  const isTasksRoute = currentPath === "/tasks" || currentPath.startsWith("/tasks/");
  const isTelephonyRoute = currentPath === "/telephony";
  const isBillingRoute = currentPath === "/billing";
  const isInventoryRoute = currentPath === "/inventory";
  const isInpatientRoute =
    currentPath === "/hospital" ||
    currentPath.startsWith("/hospital/") ||
    currentPath === "/inpatient" ||
    currentPath.startsWith("/inpatient/");
  const isPayrollRoute = currentPath === "/payroll";
  const isReportsRoute = currentPath === "/reports";
  const isProfileRoute = currentPath === "/profile";
  const availableSettingsPath = settingsEntryPath(user?.permissions);
  const customObjectCode = currentPath.match(/^\/objects\/([a-z][a-z0-9_]*)$/)?.[1] || "";
  const isCustomObjectRoute = Boolean(customObjectCode);
  const isVaccinationsRoute = currentPath === "/vaccinations";
  const isSettingsRoute =
    currentPath === "/settings" ||
    currentPath.startsWith("/settings/") ||
    currentPath === "/documents";
  const canViewDashboard =
    user?.permissions.includes("dashboard.manage") ?? false;
  const isDoctorWorkdayRoute = user?.role === "doctor" &&
    (currentPath === "/workday" || (currentPath === "/" && !canViewDashboard));
  const isDashboardRoute = currentPath === "/" && canViewDashboard;
  const selectedClientId = isClientsRoute
    ? Number(currentPath.match(/^\/clients\/(\d+)/)?.[1]) || null
    : null;
  const selectedPetId = isPetsRoute
    ? Number(currentPath.match(/^\/pets\/(\d+)/)?.[1]) || null
    : null;
  const isPetEditRoute = isPetsRoute && currentPath.endsWith("/edit");
  const selectedAppointmentId = isAppointmentsRoute ? Number(currentPath.match(/^\/appointments\/(\d+)/)?.[1]) || null : null;
  const isAppointmentNewRoute = isAppointmentsRoute && currentPath === "/appointments/new";
  const selectedMedicalRecordId = isMedicalRoute ? Number(currentPath.match(/^\/medical-records\/(\d+)/)?.[1]) || null : null;
  const selectedTaskId = isTasksRoute ? Number(currentPath.match(/^\/tasks\/(\d+)/)?.[1]) || null : null;
  const selectedAdmissionId = isInpatientRoute
    ? currentPath.match(/^\/(?:hospital|inpatient)\/([0-9a-f-]+)$/i)?.[1] || null
    : null;
  const selectedLaboratoryOrderId = isLaboratoryRoute ? currentPath.match(/^\/laboratory\/([0-9a-f-]{36})/i)?.[1] || null : null;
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

  useEffect(() => {
    if (!user?.permissions.includes("communications.view")) {
      setUnisenderReportsEnabled(false);
      return;
    }
    const loadStatus = () => { void fetch("/api/communication-integrations/unisender/status", { credentials: "same-origin" })
      .then(async (response) => response.ok ? response.json() : null)
      .then((status) => setUnisenderReportsEnabled(Boolean(status?.active)))
      .catch(() => setUnisenderReportsEnabled(false)); };
    loadStatus();
    window.addEventListener("heew:unisender-status-changed", loadStatus);
    return () => window.removeEventListener("heew:unisender-status-changed", loadStatus);
  }, [user]);

  const navigate = (path: string) => {
    const routePath = path.split("?")[0];
    if (window.location.pathname + window.location.search !== path)
      window.history.pushState({}, "", path);
    setCurrentPath(routePath);
    setMobileNavOpen(false);
  };

  useEffect(() => {
    if (!user) return;

    const permissions = user.permissions;
    if (
      currentPath === "/settings" &&
      !permissions.includes("clinic_settings.manage") &&
      availableSettingsPath
    ) {
      window.history.replaceState({}, "", availableSettingsPath);
      setCurrentPath(availableSettingsPath);
      return;
    }
    const canManageAiSettings = permissions.some((permission) =>
      ["ai.builder", "ai.manage"].includes(permission),
    );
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
      (currentPath === "/settings/integrations" &&
        (permissions.includes("communications.manage") ||
          permissions.includes("telephony.manage") ||
          canManageAiSettings)) ||
      (currentPath === "/settings/views-layouts" &&
        (permissions.includes("views.manage") || permissions.includes("layouts.manage"))) ||
      ((currentPath === "/settings/objects" || currentPath === "/settings/custom-objects") &&
        permissions.includes("objects.manage")) ||
      (currentPath === "/settings/imports" && permissions.includes("imports.manage")) ||
      (currentPath === "/settings/api" && permissions.includes("api.manage")) ||
      (currentPath === "/settings/workflows" &&
        (permissions.includes("workflow.manage") || permissions.includes("workflow.run"))) ||
      (currentPath === "/settings/ai" && canManageAiSettings) ||
      (currentPath === "/settings/access" && permissions.includes("staff.manage"));
    const routeAllowed =
      (isDashboardRoute && canViewDashboard) ||
      isProfileRoute ||
      (isDoctorWorkdayRoute && permissions.includes("appointments.view")) ||
      (isClientsRoute && permissions.includes("clients.view")) ||
      (isPetsRoute && permissions.includes("pets.view")) ||
      (isAppointmentsRoute && permissions.includes("appointments.view")) ||
      (isReceptionRoute && permissions.includes("reception.view")) ||
      (isClientOperationsRoute && permissions.includes("communications.view")) ||
      (isUnisenderReportsRoute && permissions.includes("communications.view") && unisenderReportsEnabled !== false) ||
      (isMedicalRoute && permissions.includes("medical_records.view")) ||
      (isLaboratoryRoute && permissions.includes("laboratory.view")) ||
      (isTasksRoute && permissions.includes("tasks.view")) ||
      (isTelephonyRoute && permissions.includes("telephony.view") && telephonyEnabled) ||
      (isVaccinationsRoute && permissions.includes("vaccinations.view")) ||
      (isBillingRoute && permissions.some((permission) => permission.startsWith("billing."))) ||
      (isInventoryRoute && permissions.includes("inventory.view")) ||
      (isInpatientRoute && permissions.includes("hospital.census.view")) ||
      (isPayrollRoute && (permissions.includes("payroll.view") || permissions.includes("payroll.self.view"))) ||
      (isReportsRoute && permissions.includes("reports.view")) ||
      (isCustomObjectRoute && (permissions.includes("objects.manage") || !customObjectsLoaded || customObjects.some((object) => object.code === customObjectCode))) ||
      (isSettingsRoute && canOpenSettings);

    if (routeAllowed) return;

    const roleFallback = user.role === "doctor" && permissions.includes("appointments.view")
      ? "/"
      : permissions.includes("reception.manage") && !permissions.includes("medical_records.view")
        ? "/reception"
        : permissions.some((permission) => permission.startsWith("billing.")) && !permissions.includes("appointments.view")
          ? "/billing"
          : permissions.includes("medical_records.view") && !permissions.includes("appointments.create")
            ? "/medical-records"
            : null;
    const fallback = canViewDashboard
      ? "/"
      : roleFallback
        ? roleFallback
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
    availableSettingsPath,
    canViewDashboard,
    currentPath,
    isAppointmentsRoute,
    isReceptionRoute,
    isClientOperationsRoute,
    isUnisenderReportsRoute,
    isBillingRoute,
    isInventoryRoute,
    isReportsRoute,
    isInpatientRoute,
    isPayrollRoute,
    isClientsRoute,
    isDashboardRoute,
    isDoctorWorkdayRoute,
    isMedicalRoute,
    isLaboratoryRoute,
    isCustomObjectRoute,
    isPetsRoute,
    isProfileRoute,
    isTasksRoute,
    isTelephonyRoute,
    isSettingsRoute,
    isVaccinationsRoute,
    customObjectCode,
    customObjects,
    customObjectsLoaded,
    telephonyEnabled,
    unisenderReportsEnabled,
    user,
  ]);

  const activeTab = useMemo(
    () => tabs.find((tab) => tab.id === activeTabId) || tabs[0],
    [activeTabId, tabs],
  );
  const filteredWidgets = useMemo(() => {
    const query = widgetSearch.trim().toLocaleLowerCase("ru");
    return availableWidgets.filter((widget) => {
      const typeMatches = widgetTypeFilter === "all" ||
        (widgetTypeFilter === "line" ? ["line", "bar", "pie"].includes(widget.type) : widget.type === widgetTypeFilter);
      return typeMatches && (!query || `${widget.title} ${widget.description}`.toLocaleLowerCase("ru").includes(query));
    });
  }, [widgetSearch, widgetTypeFilter]);
  const selectedWidget = availableWidgets.find((widget) => widget.id === selectedWidgetId) || availableWidgets[0];
  const SelectedWidgetIcon = selectedWidget.icon;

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
      if (e.key === "Escape") setMobileNavOpen(false);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setSearchOpen(o => !o); }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "j" && user?.permissions.includes("ai.use")) { e.preventDefault(); setCopilotOpen(o => !o); }
    };
    const openCopilotHandler = () => {
      if (user?.permissions.includes("ai.use")) setCopilotOpen(true);
    };
    window.addEventListener("heew:open-copilot", openCopilotHandler);
    document.addEventListener("keydown", handler);
    return () => {
      window.removeEventListener("heew:open-copilot", openCopilotHandler);
      document.removeEventListener("keydown", handler);
    };
  }, [user?.permissions]);

  useEffect(() => {
    setDashboardStorageReady(false);
    const saved = localStorage.getItem(storageKey);
    if (!saved) {
      setTabs(defaultTabs);
      setActiveTabId(defaultTabs[0].id);
      setDashboardStorageReady(true);
      return;
    }

    try {
      const parsedTabs = normalizeDashboardTabs(JSON.parse(saved));
      if (parsedTabs.length > 0) {
        setTabs(parsedTabs);
        setActiveTabId(parsedTabs[0].id);
      } else {
        setTabs(defaultTabs);
        setActiveTabId(defaultTabs[0].id);
      }
    } catch {
      localStorage.removeItem(storageKey);
      setTabs(defaultTabs);
      setActiveTabId(defaultTabs[0].id);
    }
    setDashboardStorageReady(true);
  }, [storageKey]);

  useEffect(() => {
    if (!dashboardStorageReady) return;
    const envelope: DashboardStorageEnvelope = { schemaVersion: 2, tabs };
    localStorage.setItem(storageKey, JSON.stringify(envelope));
  }, [dashboardStorageReady, storageKey, tabs]);

  const dashboardTabPayload = useCallback(
    (tab: DashboardTab, position: number) => ({
      title: tab.title,
      visibility: tab.visibility,
      position,
      layout: { version: tab.version, widgets: tab.widgets },
    }),
    [],
  );

  useEffect(() => {
    if (!dashboardStorageReady || !canViewDashboard || !authenticatedUserId) return;
    let cancelled = false;
    setDashboardServerReady(false);
    void (async () => {
      try {
        const response = await fetch("/api/owner/dashboard/layouts", { credentials: "same-origin" });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Не удалось загрузить дашборды");
        let items = Array.isArray(payload.items) ? payload.items : [];
        if (items.length === 0) {
          const hasMigrated = localStorage.getItem(serverMigrationKey) === "1";
          const sourceTabs = hasMigrated ? [{ ...defaultTabs[0], visibility: "personal" as const, pinned: false }] : latestTabsRef.current;
          const migrated = [];
          for (const [position, tab] of sourceTabs.entries()) {
            const createResponse = await fetch("/api/owner/dashboard/layouts", {
              method: "POST",
              credentials: "same-origin",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(dashboardTabPayload({ ...tab, visibility: hasMigrated ? "personal" : position === 0 ? "shared" : "personal" }, position)),
            });
            const created = await createResponse.json();
            if (!createResponse.ok) throw new Error(created.error || "Не удалось перенести дашборд");
            migrated.push(created.item);
          }
          items = migrated;
        }
        localStorage.setItem(serverMigrationKey, "1");
        if (cancelled) return;
        const serverTabs = normalizeDashboardTabs(items.map((item: Record<string, unknown>) => ({
          id: item.id,
          title: item.title,
          pinned: item.favorite,
          visibility: item.visibility,
          isOwner: item.isOwner,
          version: (item.layout as Record<string, unknown>)?.version,
          widgets: (item.layout as Record<string, unknown>)?.widgets,
        })));
        if (serverTabs.length > 0) {
          setTabs(serverTabs);
          setActiveTabId((current) => serverTabs.some((tab) => tab.id === current) ? current : serverTabs[0].id);
        }
        setDashboardServerReady(true);
      } catch (error) {
        if (!cancelled) toast.error(error instanceof Error ? error.message : "Не удалось загрузить дашборды");
      }
    })();
    return () => { cancelled = true; };
  }, [authenticatedUserId, canViewDashboard, dashboardStorageReady, dashboardTabPayload, serverMigrationKey]);

  useEffect(() => {
    if (!dashboardServerReady) return;
    const timer = window.setTimeout(() => {
      void Promise.all(tabs.filter((tab) => isServerDashboardId(tab.id)).map(async (tab, position) => {
        const response = await fetch(`/api/owner/dashboard/layouts/${encodeURIComponent(tab.id)}`, {
          method: "PUT",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(dashboardTabPayload(tab, position)),
        });
        if (!response.ok) throw new Error();
      })).catch(() => toast.error("Не удалось сохранить изменения дашборда"));
    }, 600);
    return () => window.clearTimeout(timer);
  }, [dashboardServerReady, dashboardTabPayload, tabs]);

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
        metricExplanations: payload.metricExplanations || {},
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
    if (!isDashboardRoute) setIsDashboardEditing(false);
  }, [isDashboardRoute]);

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

  const updateActiveTab = (
    update: (tab: DashboardTab) => DashboardTab,
  ) => {
    updateTabs(
      tabs.map((tab) => {
        if (tab.id !== activeTab.id) return tab;
        const next = update(tab);
        return next === tab ? tab : { ...next, version: tab.version + 1 };
      }),
    );
  };

  const addTab = async () => {
    const temporaryId = `dashboard-${Date.now()}`;
    const draftTab: DashboardTab = {
      id: temporaryId,
      title: `Дашборд ${tabs.length + 1}`,
      pinned: false,
      visibility: "personal",
      isOwner: true,
      version: 1,
      widgets: (["overview", "clinics", "problems"] as WidgetId[]).map(
        (widgetId) => createWidgetInstance(widgetId),
      ),
    };
    updateTabs([...tabs, draftTab], temporaryId);
    if (!dashboardServerReady) return;
    try {
      const response = await fetch("/api/owner/dashboard/layouts", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(dashboardTabPayload(draftTab, tabs.length)),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Не удалось создать дашборд");
      setTabs((current) => current.map((tab) => tab.id === temporaryId ? { ...tab, id: payload.item.id } : tab));
      setActiveTabId(payload.item.id);
    } catch (error) {
      setTabs((current) => current.filter((tab) => tab.id !== temporaryId));
      setActiveTabId(activeTab.id);
      toast.error(error instanceof Error ? error.message : "Не удалось создать дашборд");
    }
  };

  const openRenameDialog = () => {
    setRenameValue(activeTab.title);
    setIsRenameDialogOpen(true);
  };

  const renameTab = () => {
    const title = renameValue.trim();
    if (!title) return;
    updateActiveTab((tab) => ({ ...tab, title }));
    setIsRenameDialogOpen(false);
  };

  const togglePin = () => {
    const favorite = !activeTab.pinned;
    updateActiveTab((tab) => ({ ...tab, pinned: favorite }));
    if (dashboardServerReady) void fetch(`/api/owner/dashboard/layouts/${encodeURIComponent(activeTab.id)}/favorite`, {
      method: "PUT",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ favorite }),
    }).then((response) => { if (!response.ok) throw new Error(); }).catch(() => {
      updateActiveTab((tab) => ({ ...tab, pinned: !favorite }));
      toast.error("Не удалось изменить избранное");
    });
  };

  const toggleVisibility = () => {
    if (!activeTab.isOwner && activeTab.visibility === "shared") {
      toast.info("Только автор может сделать общий дашборд персональным");
      return;
    }
    updateActiveTab((tab) => ({ ...tab, visibility: tab.visibility === "shared" ? "personal" : "shared" }));
  };

  const deleteTab = async () => {
    if (tabs.length === 1) return;
    if (dashboardServerReady) {
      const response = await fetch(`/api/owner/dashboard/layouts/${encodeURIComponent(activeTab.id)}`, {
        method: "DELETE",
        credentials: "same-origin",
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        toast.error(payload.error || "Не удалось удалить дашборд");
        return;
      }
    }
    const nextTabs = tabs.filter((tab) => tab.id !== activeTab.id);
    updateTabs(nextTabs, nextTabs[0].id);
    setIsDashboardEditing(false);
    setIsDeleteDialogOpen(false);
  };

  const toggleWidget = (widgetId: WidgetId) => {
    const hasWidget = activeTab.widgets.some(
      (widget) => widget.widgetId === widgetId,
    );
    updateActiveTab((tab) => ({
      ...tab,
      widgets: hasWidget
        ? tab.widgets.filter((widget) => widget.widgetId !== widgetId)
        : [...tab.widgets, createWidgetInstance(widgetId)],
    }));
  };

  const moveWidget = (sourceId: string, targetId: string) => {
    if (sourceId === targetId) return;

    const widgets = [...activeTab.widgets];
    const sourceIndex = widgets.findIndex(
      (widget) => widget.instanceId === sourceId,
    );
    const targetIndex = widgets.findIndex(
      (widget) => widget.instanceId === targetId,
    );
    if (sourceIndex === -1 || targetIndex === -1) return;

    const [movedWidget] = widgets.splice(sourceIndex, 1);
    widgets.splice(targetIndex, 0, movedWidget);
    updateActiveTab((tab) => ({ ...tab, widgets }));
  };

  const moveWidgetByOffset = (instanceId: string, offset: -1 | 1) => {
    const index = activeTab.widgets.findIndex(
      (widget) => widget.instanceId === instanceId,
    );
    const target = activeTab.widgets[index + offset];
    if (index === -1 || !target) return;
    moveWidget(instanceId, target.instanceId);
  };

  const updateWidgetInstance = (
    instanceId: string,
    update: (widget: DashboardWidgetInstance) => DashboardWidgetInstance,
  ) => {
    updateActiveTab((tab) => ({
      ...tab,
      widgets: tab.widgets.map((widget) =>
        widget.instanceId === instanceId
          ? { ...update(widget), version: widget.version + 1 }
          : widget,
      ),
    }));
  };

  const duplicateWidget = (instanceId: string) => {
    updateActiveTab((tab) => {
      const index = tab.widgets.findIndex(
        (widget) => widget.instanceId === instanceId,
      );
      if (index === -1) return tab;
      const source = tab.widgets[index];
      const duplicate = {
        ...source,
        instanceId: crypto.randomUUID(),
        version: 1,
      };
      const widgets = [...tab.widgets];
      widgets.splice(index + 1, 0, duplicate);
      return { ...tab, widgets };
    });
    toast.success("Копия виджета добавлена");
  };

  const removeWidget = (instanceId: string) => {
    updateActiveTab((tab) => ({
      ...tab,
      widgets: tab.widgets.filter(
        (widget) => widget.instanceId !== instanceId,
      ),
    }));
  };

  const toggleWidgetWidth = (widget: DashboardWidgetInstance) => {
    updateWidgetInstance(widget.instanceId, (current) => ({
      ...current,
      width: current.width === "half" ? "full" : "half",
    }));
  };

  const cycleWidgetHeight = (widget: DashboardWidgetInstance) => {
    const heights: DashboardWidgetHeight[] = ["compact", "regular", "tall"];
    updateWidgetInstance(widget.instanceId, (current) => ({
      ...current,
      height: heights[(heights.indexOf(current.height) + 1) % heights.length],
    }));
  };

  const navigationSections = [
    {
      id: "main",
      label: "Главное",
      items: [
        { id: "dashboard", label: "Обзор", path: "/", icon: LayoutDashboard, active: isDashboardRoute, visible: canViewDashboard },
        { id: "reports", label: "Отчёты", path: "/reports", icon: BarChart3, active: isReportsRoute, visible: Boolean(user?.permissions.includes("reports.view")) },
        { id: "doctor-day", label: "Мой день", path: "/workday", icon: Stethoscope, active: isDoctorWorkdayRoute, visible: user?.role === "doctor" && Boolean(user.permissions.includes("appointments.view")) },
      ],
    },
    {
      id: "work",
      label: "Работа",
      items: [
        { id: "appointments", label: "Расписание", path: "/appointments", icon: CalendarDays, active: isAppointmentsRoute, visible: Boolean(user?.permissions.includes("appointments.view")) },
        { id: "reception", label: "Регистратура", path: "/reception", icon: UserRound, active: isReceptionRoute, visible: Boolean(user?.permissions.includes("reception.view")) },
        { id: "tasks", label: "Задачи", path: "/tasks", icon: ListTodo, active: isTasksRoute, visible: Boolean(user?.permissions.includes("tasks.view")) },
      ],
    },
    {
      id: "clients",
      label: "Клиенты",
      items: [
        { id: "clients", label: "Клиенты", path: "/clients", icon: Users, active: isClientsRoute, visible: Boolean(user?.permissions.includes("clients.view")) },
        { id: "pets", label: "Питомцы", path: "/pets", icon: PawPrint, active: isPetsRoute, visible: Boolean(user?.permissions.includes("pets.view")) },
        { id: "communications", label: "Коммуникации", path: "/client-operations", icon: MessageSquareText, active: isClientOperationsRoute, visible: user?.role !== "doctor" && Boolean(user?.permissions.includes("communications.view")) },
        { id: "mailing-reports", label: "Отчёты рассылок", path: "/unisender-reports", icon: ChartLine, active: isUnisenderReportsRoute, visible: Boolean(user?.permissions.includes("communications.view") && unisenderReportsEnabled) },
        { id: "telephony", label: "Телефония", path: "/telephony", icon: PhoneCall, active: isTelephonyRoute, visible: Boolean(user?.permissions.includes("telephony.view") && telephonyEnabled) },
      ],
    },
    {
      id: "medicine",
      label: "Медицина",
      items: [
        { id: "medical-records", label: "Медкарты", path: "/medical-records", icon: FileHeart, active: isMedicalRoute, visible: Boolean(user?.permissions.includes("medical_records.view")) },
        { id: "hospital", label: "Стационар", path: "/hospital", icon: Bed, active: isInpatientRoute, visible: Boolean(user?.permissions.includes("hospital.census.view")) },
        { id: "laboratory", label: "Лаборатория", path: "/laboratory", icon: FlaskConical, active: isLaboratoryRoute, visible: Boolean(user?.permissions.includes("laboratory.view")) },
        { id: "vaccinations", label: "Вакцинации", path: "/vaccinations", icon: Syringe, active: isVaccinationsRoute, visible: Boolean(user?.permissions.includes("vaccinations.view")) },
      ],
    },
    {
      id: "accounting",
      label: "Учёт",
      items: [
        { id: "billing", label: "Финансы", path: "/billing", icon: CreditCard, active: isBillingRoute, visible: Boolean(user?.permissions.some((permission) => permission.startsWith("billing."))) },
        { id: "inventory", label: "Склад", path: "/inventory", icon: Package, active: isInventoryRoute, visible: (user?.role !== "doctor" || Boolean(user?.permissions.includes("inventory.manage"))) && Boolean(user?.permissions.includes("inventory.view")) },
        { id: "payroll", label: user?.permissions.includes("payroll.view") ? "Зарплата" : "Моя зарплата", path: "/payroll", icon: WalletCards, active: isPayrollRoute, visible: Boolean(user?.permissions.includes("payroll.view") || user?.permissions.includes("payroll.self.view")) },
      ],
    },
    {
      id: "custom",
      label: "Объекты клиники",
      items: customObjects.map((object) => ({
        id: `object-${object.code}`,
        label: object.pluralLabel,
        path: `/objects/${object.code}`,
        active: customObjectCode === object.code,
        visible: true,
        metadataIcon: object.icon,
      })),
    },
  ].map((section) => ({ ...section, items: section.items.filter((item) => item.visible) as NavigationItem[] }))
    .filter((section) => section.items.length > 0);

  return (
    <div className="min-h-screen overflow-x-hidden bg-background text-foreground">
      {mobileNavOpen&&<button className="fixed inset-0 z-20 bg-black/35 lg:hidden" aria-label="Закрыть меню" onClick={()=>setMobileNavOpen(false)}/>}<aside className={cn("fixed inset-y-0 left-0 z-30 w-60 border-r border-[#E4E7EC] bg-white lg:flex lg:flex-col",mobileNavOpen?"flex flex-col":"hidden")}>
        {isSettingsRoute ? (
          <>
            <div className="flex h-13 items-center border-b border-[#EEF0F3] px-3">
              <button
                type="button"
                onClick={() => navigate("/")}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] font-medium text-[#525866] transition-colors hover:bg-[#F3F4F6] hover:text-[#111318]"
              >
                <ArrowLeft className="size-4 shrink-0" />
                <span className="truncate">Вернуться в CRM</span>
              </button>
            </div>
            <nav
              className="flex-1 space-y-4 overflow-y-auto px-2.5 py-3"
              aria-label="Навигация настроек"
            >
              {(user?.permissions.includes("clinic_settings.manage") ||
                user?.permissions.includes("documents.manage") ||
                user?.permissions.includes("appointment_reasons.manage") ||
                user?.permissions.includes("resources.manage")) && (
                <div>
                  <p className="mb-1 px-2.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-[#868C98]">
                    Клиника
                  </p>
                  <div className="space-y-0.5">
                    {user?.permissions.includes("clinic_settings.manage") && (
                      <button
                        type="button"
                        onClick={() => navigate("/settings/general")}
                        className={settingsNavClass(
                          currentPath === "/settings/general" ||
                            currentPath === "/settings",
                        )}
                      >
                        <Settings className="size-4 shrink-0" />
                        <span className="truncate">Основные и филиалы</span>
                      </button>
                    )}
                    {user?.permissions.includes("documents.manage") && (
                      <button
                        type="button"
                        onClick={() => navigate("/settings/documents")}
                        className={settingsNavClass(
                          currentPath === "/settings/documents" ||
                            currentPath === "/documents",
                        )}
                      >
                        <FileText className="size-4 shrink-0" />
                        <span className="truncate">Документы и печать</span>
                      </button>
                    )}
                    {user?.permissions.includes(
                      "appointment_reasons.manage",
                    ) && (
                      <button
                        type="button"
                        onClick={() =>
                          navigate("/settings/appointment-reasons")
                        }
                        className={settingsNavClass(
                          currentPath === "/settings/appointment-reasons",
                        )}
                      >
                        <CalendarDays className="size-4 shrink-0" />
                        <span className="truncate">Причины приёма</span>
                      </button>
                    )}
                    {user?.permissions.includes("resources.manage") && (
                      <button
                        type="button"
                        onClick={() => navigate("/settings/resources")}
                        className={settingsNavClass(
                          currentPath === "/settings/resources",
                        )}
                      >
                        <Building2 className="size-4 shrink-0" />
                        <span className="truncate">Кабинеты и ресурсы</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {user?.permissions.includes("staff.manage") && (
                <div>
                  <p className="mb-1 px-2.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-[#868C98]">
                    Команда и доступ
                  </p>
                  <div className="space-y-0.5">
                    <button
                      type="button"
                      onClick={() => navigate("/settings/access")}
                      className={settingsNavClass(
                        currentPath === "/settings/access",
                      )}
                    >
                      <ShieldCheck className="size-4 shrink-0" />
                      <span className="truncate">Роли и сотрудники</span>
                    </button>
                  </div>
                </div>
              )}

              {(user?.permissions.includes("communications.manage") ||
                user?.permissions.includes("telephony.manage") ||
                user?.permissions.some((permission) =>
                  ["ai.builder", "ai.manage"].includes(permission),
                ) ||
                user?.permissions.includes("imports.manage")) && (
                <div>
                  <p className="mb-1 px-2.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-[#868C98]">
                    Интеграции и данные
                  </p>
                  <div className="space-y-0.5">
                    {(user?.permissions.includes("communications.manage") ||
                      user?.permissions.includes("telephony.manage") ||
                      user?.permissions.some((permission) =>
                        ["ai.builder", "ai.manage"].includes(permission),
                      )) && (
                      <button
                        type="button"
                        onClick={() => navigate("/settings/integrations")}
                        className={settingsNavClass(
                          [
                            "/settings/integrations",
                            "/settings/telephony",
                            "/settings/ai",
                          ].includes(currentPath),
                        )}
                      >
                        <Plug className="size-4 shrink-0" />
                        <span className="truncate">Интеграции</span>
                      </button>
                    )}
                    {user?.permissions.includes("imports.manage") && (
                      <button
                        type="button"
                        onClick={() => navigate("/settings/imports")}
                        className={settingsNavClass(
                          currentPath === "/settings/imports",
                        )}
                      >
                        <FileUp className="size-4 shrink-0" />
                        <span className="truncate">Импорт данных</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {(user?.permissions.includes("views.manage") ||
                user?.permissions.includes("layouts.manage") ||
                user?.permissions.includes("objects.manage") ||
                user?.permissions.includes("workflow.manage") ||
                user?.permissions.includes("workflow.run") ||
                user?.permissions.includes("api.manage")) && (
                <details
                  className="group border-t border-[#EEF0F3] pt-3"
                  open={[
                    "/settings/views-layouts",
                    "/settings/objects",
                    "/settings/custom-objects",
                    "/settings/workflows",
                    "/settings/api",
                  ].includes(currentPath)}
                >
                  <summary className="mb-1 flex cursor-pointer list-none items-center justify-between px-2.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-[#868C98] hover:text-[#111318]">
                    <span>Расширенные</span>
                    <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" />
                  </summary>
                  <div className="mt-1 space-y-0.5">
                    {(user?.permissions.includes("views.manage") ||
                      user?.permissions.includes("layouts.manage")) && (
                      <button
                        type="button"
                        onClick={() => navigate("/settings/views-layouts")}
                        className={settingsNavClass(
                          currentPath === "/settings/views-layouts",
                        )}
                      >
                        <Columns3 className="size-4 shrink-0" />
                        <span className="truncate">Макеты карточек</span>
                      </button>
                    )}
                    {user?.permissions.includes("objects.manage") && (
                      <button
                        type="button"
                        onClick={() => navigate("/settings/objects")}
                        className={settingsNavClass(
                          currentPath === "/settings/objects" ||
                            currentPath === "/settings/custom-objects",
                        )}
                      >
                        <Box className="size-4 shrink-0" strokeWidth={2} />
                        <span className="truncate">Свои объекты</span>
                      </button>
                    )}
                    {(user?.permissions.includes("workflow.manage") ||
                      user?.permissions.includes("workflow.run")) && (
                      <button
                        type="button"
                        onClick={() => navigate("/settings/workflows")}
                        className={settingsNavClass(
                          currentPath === "/settings/workflows",
                        )}
                      >
                        <GitBranch className="size-4 shrink-0" />
                        <span className="truncate">Автоматизации</span>
                      </button>
                    )}
                    {user?.permissions.includes("api.manage") && (
                      <button
                        type="button"
                        onClick={() => navigate("/settings/api")}
                        className={settingsNavClass(
                          currentPath === "/settings/api",
                        )}
                      >
                        <KeyRound className="size-4 shrink-0" />
                        <span className="truncate">Внешний API</span>
                      </button>
                    )}
                  </div>
                </details>
              )}
            </nav>
          </>
        ) : (
          <>
        <div className="flex h-13 items-center justify-between gap-2 border-b border-[#EEF0F3] px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <img src="/favicon.svg" alt="" className="size-7 shrink-0" />
            <div className="min-w-0">
              <p className="truncate font-heading text-sm font-semibold leading-none tracking-[-0.015em] text-[#111318]">Heew</p>
              <p className="mt-0.5 truncate text-[11px] text-[#868C98]">
                {user?.clinic_name && !/^Клиника\s+[a-z0-9_-]+$/i.test(user.clinic_name)
                  ? user.clinic_name
                  : data?.clinics?.[0]?.name?.split(" ")[0] || user?.clinic_name || "Клиника"}
              </p>
            </div>
          </div>
        </div>

        <nav className="flex-1 space-y-4 overflow-y-auto px-2.5 py-3" aria-label="Основная навигация">
          {navigationSections.map((section) => (
            <section key={section.id} aria-labelledby={`navigation-${section.id}`}>
              <h2 id={`navigation-${section.id}`} className="mb-1 px-2.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-[#868C98]">
                {section.label}
              </h2>
              <div className="space-y-0.5">
                {section.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigate(item.path)}
                      className={cn(
                        "group flex min-h-8 w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] transition-colors",
                        item.active
                          ? "bg-[#F3F4F6] font-medium text-[#111318]"
                          : "font-normal text-[#525866] hover:bg-[#F9FAFB] hover:text-[#111318]",
                      )}
                    >
                      {Icon ? (
                        <Icon
                          className={cn(
                            "size-4 shrink-0 transition-colors",
                            item.active
                              ? "text-[#111318]"
                              : "text-[#868C98] group-hover:text-[#111318]",
                          )}
                        />
                      ) : (
                        <MetadataIcon code={item.metadataIcon} />
                      )}
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </nav>

        {onboarding && !onboarding.allDone && !onboardingDismissed && (
          <div className="border-t border-[#EEF0F3] px-2.5 py-2.5">
            <button
              type="button"
              onClick={() => {
                const nextStep = onboarding.steps.find((step) => !step.done);
                if (isDashboardRoute && nextStep) {
                  navigate(nextStep.href);
                } else {
                  navigate("/");
                }
              }}
              className="w-full rounded-lg border border-[#E4E7EC] bg-[#FAFBFB] p-2.5 text-left transition-colors hover:border-[#CFD5DF] hover:bg-white"
            >
              <div className="flex items-center justify-between gap-2 text-[11.5px]">
                <span className="font-semibold text-[#111318]">Запуск клиники</span>
                <span className="font-medium text-[#0F766E] tabular-nums">
                  {onboarding.completedCount}/{onboarding.totalCount}
                </span>
              </div>
              <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-[#ECEEF2]">
                <div
                  className="h-full rounded-full bg-[#0F766E] transition-all"
                  style={{
                    width: `${Math.max(8, Math.round((onboarding.completedCount / Math.max(1, onboarding.totalCount)) * 100))}%`,
                  }}
                />
              </div>
              <p className="mt-1.5 truncate text-[11px] text-[#525866]">
                Далее: {onboarding.steps.find((step) => !step.done)?.title || "Обзор"}
              </p>
            </button>
          </div>
        )}

        {availableSettingsPath && <div className="border-t border-[#EEF0F3] p-2.5">
            <button
              type="button"
              className={cn(
                "group flex min-h-8 w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] transition-colors",
                isSettingsRoute
                  ? "bg-[#F3F4F6] font-medium text-[#111318]"
                  : "font-normal text-[#525866] hover:bg-[#F9FAFB] hover:text-[#111318]",
              )}
              onClick={() => navigate(availableSettingsPath)}
            >
              <Settings className={cn("size-4 shrink-0 transition-colors", isSettingsRoute ? "text-[#111318]" : "text-[#868C98] group-hover:text-[#111318]")} />
              Настройки
            </button>
        </div>}
          </>
        )}
      </aside>

      <div className="min-w-0 lg:pl-60">
        <header className="sticky top-0 z-20 border-b border-border/80 bg-card/90 backdrop-blur-md">
          <div className="flex h-13 items-stretch justify-between"><Button variant="ghost" size="icon" className="m-2 mr-0 lg:hidden" aria-label="Открыть меню" onClick={()=>setMobileNavOpen(true)}><Menu/></Button>
            <div className="flex min-w-0 flex-1 items-stretch overflow-x-auto">
              {isProfileRoute ? (
                <div className="flex h-full items-center gap-2 px-4 text-sm font-medium"><UserRound className="size-4 text-muted-foreground" />Мой профиль</div>
              ) : isClientsRoute ? (
                <div className="flex h-full items-center gap-2 px-4 text-sm font-medium">
                  <Users className="size-4 text-muted-foreground" />
                  {selectedClientId ? "Карточка клиента" : "Клиенты"}
                </div>
          ) : isPetsRoute ? (
                <div className="flex h-full items-center gap-2 px-4 text-sm font-medium"><PawPrint className="size-4 text-muted-foreground" />{selectedPetId ? "Карточка питомца" : "Питомцы"}</div>
              ) : isAppointmentsRoute ? (
                <div className="flex h-full items-center gap-2 px-4 text-sm font-medium">
                  <CalendarDays className="size-4 text-muted-foreground" />
                  Расписание
                </div>
              ) : isReceptionRoute ? (
                <div className="flex h-full items-center gap-2 px-4 text-sm font-medium">
                  <UserRound className="size-4 text-muted-foreground" />
                  Регистратура
                </div>
              ) : isClientOperationsRoute ? (
                <div className="flex h-full items-center gap-2 px-4 text-sm font-medium">
                  <MessageSquareText className="size-4 text-muted-foreground" />
                  Коммуникации
                </div>
              ) : isUnisenderReportsRoute ? (
                <div className="flex h-full items-center gap-2 px-4 text-sm font-medium">
                  <ChartLine className="size-4 text-muted-foreground" />
                  Отчёты рассылок
                </div>
              ) : isMedicalRoute ? (
                <div className="flex h-full items-center gap-2 px-4 text-sm font-medium">
                  <FileHeart className="size-4 text-muted-foreground" />
                  Медицинские карты
                </div>
              ) : isLaboratoryRoute ? (
                <div className="flex h-full items-center gap-2 px-4 text-sm font-medium">
                  <FlaskConical className="size-4 text-muted-foreground" />
                  Лаборатория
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
              ) : isInventoryRoute ? (
                <div className="flex h-full items-center gap-2 px-4 text-sm font-medium">
                  <Package className="size-4 text-muted-foreground" />
                  Склад
                </div>
              ) : isInpatientRoute ? (
                <div className="flex h-full items-center gap-2 px-4 text-sm font-medium">
                  <Bed className="size-4 text-muted-foreground" />
                  Стационар
                </div>
              ) : isReportsRoute ? (
                <div className="flex h-full items-center gap-2 px-4 text-sm font-medium">
                  <BarChart3 className="size-4 text-muted-foreground" />
                  Отчёты
                </div>
              ) : isPayrollRoute ? (
                <div className="flex h-full items-center gap-2 px-4 text-sm font-medium">
                  <WalletCards className="size-4 text-muted-foreground" />
                  {user?.permissions.includes("payroll.view") ? "Зарплата" : "Моя зарплата"}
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
                tabs.map((tab, idx) => (
                  <button
                    key={tab.id}
                    onClick={() => {
                      setActiveTabId(tab.id);
                      if (idx === 0) setIsDashboardEditing(false);
                    }}
                    className={cn(
                      "flex h-full min-w-28 max-w-52 items-center gap-2 border-b-2 border-r border-r-border/60 px-3.5 text-sm transition-colors",
                      tab.id === activeTab.id
                        ? "border-b-[#111318] bg-white font-semibold text-[#111318]"
                        : "border-b-transparent bg-transparent font-medium text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                    )}
                  >
                    {tab.pinned && idx > 0 && <Pin className="size-3.5" />}
                    <span className="truncate">{idx === 0 && tab.title === "Основной" ? "Обзор" : tab.title}</span>
                    {tab.visibility === "personal" && idx > 0 && (
                      <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">Личный</span>
                    )}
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
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Поиск по клинике"
              className="flex h-full shrink-0 items-center gap-2.5 border-x border-border px-3 text-sm text-muted-foreground hover:bg-muted/50 lg:min-w-56 lg:px-4"
            >
              <Search className="size-4 shrink-0" />
              <span className="hidden flex-1 text-left lg:inline">Поиск по клинике…</span>
              <kbd className="pointer-events-none hidden rounded-md border bg-muted px-1.5 py-0.5 text-[10px] font-medium lg:inline">
                {typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent) ? "⌘K" : "Ctrl K"}
              </kbd>
            </button>

            <div className="flex h-full max-w-[calc(100vw-4rem)] shrink-0 items-center overflow-x-auto lg:max-w-none lg:overflow-visible">
              {isDashboardRoute && activeTab.id !== tabs[0]?.id && (
                <div className="flex h-full items-center gap-1 px-2">
                  <Button
                    variant={isDashboardEditing ? "secondary" : "ghost"}
                    size="sm"
                    onClick={() => setIsDashboardEditing((editing) => !editing)}
                    aria-label={isDashboardEditing ? "Завершить настройку макета" : "Настроить макет"}
                    title={isDashboardEditing ? "Готово" : "Настроить макет"}
                  >
                    {isDashboardEditing ? <Check className="size-4" /> : <Pencil className="size-4" />}
                    <span className="hidden sm:inline">{isDashboardEditing ? "Готово" : "Настроить макет"}</span>
                  </Button>
                  {isDashboardEditing && (
                    <>
                      <Button variant="ghost" size="sm" onClick={() => setIsWidgetDialogOpen(true)}>
                        <Plus className="size-4" />
                        Виджет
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
                        title={activeTab.pinned ? "Убрать из избранного" : "Добавить в избранное"}
                        aria-label={activeTab.pinned ? "Убрать из избранного" : "Добавить в избранное"}
                      >
                        {activeTab.pinned ? <PinOff className="size-4" /> : <Pin className="size-4" />}
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={toggleVisibility}
                        title={activeTab.visibility === "shared" ? "Общий для руководителей" : "Только мой"}
                        aria-label={activeTab.visibility === "shared" ? "Сделать персональным" : "Сделать общим"}
                      >
                        {activeTab.visibility === "shared" ? <Users className="size-4" /> : <UserRound className="size-4" />}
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
                    </>
                  )}
                </div>
              )}

              {user?.permissions.includes("ai.use") && (
                <button
                  type="button"
                  className={cn(
                    "flex h-full shrink-0 items-center gap-2 border-l border-border px-3.5 text-[13px] font-medium transition-colors",
                    copilotOpen
                      ? "bg-[#F3F4F6] text-[#111318]"
                      : "text-[#525866] hover:bg-muted/50 hover:text-[#111318]",
                  )}
                  onClick={() => setCopilotOpen((prev) => !prev)}
                  aria-label="Открыть Heew AI"
                  aria-pressed={copilotOpen}
                  title="Heew AI (Ctrl+J)"
                >
                  <Sparkles className="size-4 shrink-0 text-[#0F766E]" />
                  <span className="hidden sm:inline">Heew AI</span>
                  <kbd className="pointer-events-none hidden rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground lg:inline">
                    {typeof navigator !== "undefined" &&
                    /Mac|iPhone|iPad/i.test(
                      navigator.platform || navigator.userAgent,
                    )
                      ? "⌘J"
                      : "Ctrl J"}
                  </kbd>
                </button>
              )}

              <div
                ref={profileMenuRef}
                className="relative h-full border-l border-border"
              >
                <button
                  type="button"
                  className="flex h-full max-w-14 items-center justify-center gap-2 px-3 text-sm hover:bg-muted sm:max-w-56 sm:justify-start"
                  onClick={() => setIsProfileMenuOpen((open) => !open)}
                  aria-haspopup="menu"
                  aria-expanded={isProfileMenuOpen}
                >
                  {user?.avatarUrl ? <img src={user.avatarUrl} alt="" className="size-7 shrink-0 rounded-full border object-cover" /> : <CircleUserRound className="size-5 shrink-0 text-muted-foreground" />}
                  <span className="hidden truncate font-medium sm:block">
                    {(user?.name || user?.username || "Пользователь").replace(/\s*\([^)]*\)\s*$/, "")}
                  </span>
                  <ChevronDown
                    className={cn(
                      "hidden size-3.5 shrink-0 text-muted-foreground transition-transform sm:block",
                      isProfileMenuOpen && "rotate-180",
                    )}
                  />
                </button>

                {isProfileMenuOpen && (
                  <div
                    className="fixed right-3 top-14 z-50 w-52 rounded-lg border border-border bg-card p-1 shadow-xl"
                    role="menu"
                  >
                    <div className="border-b border-border px-2.5 py-2">
                      <p className="truncate text-sm font-medium">{(user?.name || user?.username || "Пользователь").replace(/\s*\([^)]*\)\s*$/, "")}</p>
                      <p className="truncate text-xs text-muted-foreground">{user?.role === "clinic_owner" ? "Владелец клиники" : user?.role === "doctor" ? "Врач" : "Сотрудник клиники"}</p>
                    </div>
                    <button
                      type="button"
                      className="mt-1 flex h-9 w-full items-center gap-2 rounded-md px-2.5 text-left text-sm hover:bg-muted"
                      role="menuitem"
                      onClick={() => { setIsProfileMenuOpen(false); navigate("/profile"); }}
                    >
                      <UserRound className="size-4 text-muted-foreground" />
                      Мой профиль
                    </button>
                    {availableSettingsPath && <button
                      type="button"
                      className="flex h-9 w-full items-center gap-2 rounded-md px-2.5 text-left text-sm hover:bg-muted"
                      role="menuitem"
                      onClick={() => { setIsProfileMenuOpen(false); navigate(availableSettingsPath); }}
                    >
                      <Settings className="size-4 text-muted-foreground" />
                      Настройки
                    </button>}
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

        <main className={cn(
          "min-w-0 space-y-3 p-3 lg:p-4",
          isDashboardRoute && !isDashboardEditing && activeTab.id === tabs[0]?.id
            ? "min-h-[calc(100vh-3rem)] space-y-0 bg-[#F6F7F8] p-0 lg:p-0"
            : isDashboardRoute && "min-h-[calc(100vh-3rem)] bg-[#F6F7F8]",
          isReportsRoute && "min-h-[calc(100vh-3rem)] space-y-0 bg-[#F6F7F8] p-0 lg:p-0",
          isAppointmentsRoute && !selectedAppointmentId && !isAppointmentNewRoute && "min-h-[calc(100vh-3rem)] space-y-0 bg-white p-0 lg:p-0",
          isPetsRoute && isPetEditRoute && "lg:p-0 lg:space-y-0",
        )}>
          {isProfileRoute ? (
            <ProfilePage />
          ) : isPetsRoute && isPetEditRoute ? (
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
            <AppointmentsPage
              navigate={navigate}
              appointmentId={selectedAppointmentId}
              isNew={isAppointmentNewRoute}
            />
          ) : isReceptionRoute ? (
            <ReceptionWorkspacePage navigate={navigate} />
          ) : isClientOperationsRoute ? (
            <ClientOperationsPage navigate={navigate} />
          ) : isUnisenderReportsRoute ? (
            <UnisenderReportsPage />
          ) : isMedicalRoute ? (
            <MedicalRecordsPage recordId={selectedMedicalRecordId} navigate={navigate} />
          ) : isLaboratoryRoute ? (
            <LaboratoryPage navigate={navigate} orderId={selectedLaboratoryOrderId} />
          ) : isInpatientRoute ? (
            <InpatientPage admissionId={selectedAdmissionId} navigate={navigate} />
          ) : isPayrollRoute ? (
            <PayrollPage />
          ) : isReportsRoute ? (
            <ReportsPage canManage={Boolean(user?.permissions.includes("reports.manage"))} />
          ) : isTasksRoute ? (
            <TasksPage navigate={navigate} taskId={selectedTaskId} />
          ) : isTelephonyRoute ? (
            <TelephonyPage navigate={navigate} />
          ) : isBillingRoute ? (
            <BillingPage />
          ) : isVaccinationsRoute ? (
            <VaccinationsPage navigate={navigate} />
          ) : isInventoryRoute ? (
            <InventoryPage />
          ) : isCustomObjectRoute ? (
            <CustomObjectPage objectCode={customObjectCode} navigate={navigate} />
          ) : isSettingsRoute ? (
            <div className="w-full max-w-none min-w-0">
              {currentPath === "/settings/access" ? (
                <AccessSettingsPage />
              ) : currentPath === "/settings/appointment-reasons" ? (
                <AppointmentReasonsPage />
              ) : currentPath === "/settings/resources" ? (
                <ResourcesPage />
              ) : currentPath === "/settings/general" ||
                currentPath === "/settings" ? (
                <ClinicPreferencesPage />
              ) : currentPath === "/settings/integrations" ? (
                <IntegrationsSettingsPage />
              ) : currentPath === "/settings/telephony" ? (
                <IntegrationsSettingsPage initialTab="mango" />
              ) : currentPath === "/settings/views-layouts" ? (
                <ViewsLayoutsSettingsPage />
              ) : currentPath === "/settings/objects" ||
                currentPath === "/settings/custom-objects" ? (
                <CustomObjectsSettingsPage navigate={navigate} />
              ) : currentPath === "/settings/workflows" ? (
                <WorkflowsSettingsPage />
              ) : currentPath === "/settings/ai" ? (
                <IntegrationsSettingsPage initialTab="ai" />
              ) : currentPath === "/settings/imports" ? (
                <ImportJobsPage />
              ) : currentPath === "/settings/api" ? (
                <PublicApiSettingsPage />
              ) : (
                <Suspense
                  fallback={
                    <div className="flex h-64 items-center justify-center text-sm text-[#525866]">
                      Загрузка редактора…
                    </div>
                  }
                >
                  <PrintTemplatesPage />
                </Suspense>
              )}
            </div>
          ) : !isDashboardEditing && activeTab.id === tabs[0]?.id ? (
            <ExecutiveDashboardView
              data={data}
              period={dashboardPeriod}
              isLoading={isLoading}
              onPeriodChange={setDashboardPeriod}
              onRefresh={() => {
                void fetchDashboard();
                void fetchOnboarding();
              }}
              onExplain={(widgetId) => setExplanationWidgetId(widgetId)}
              navigate={navigate}
              onboarding={onboarding}
              onboardingDismissed={onboardingDismissed}
              onOnboardingChange={setOnboarding}
              onOnboardingDismiss={dismissOnboarding}
              onOpenAi={
                user?.permissions.includes("ai.use")
                  ? () => setCopilotOpen(true)
                  : undefined
              }
            />
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-card px-3 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                <div className="flex rounded-lg bg-muted/70 p-1" aria-label="Период дашборда">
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
                        dashboardPeriod === value ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {data && (
                  <div className="flex flex-wrap items-center justify-end gap-2 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1 rounded-full bg-muted/70 px-2 py-1 font-medium text-foreground" title="Все границы периода и показатели рассчитаны в часовом поясе клиники">
                      <Clock3 className="size-3.5" aria-hidden="true" />
                      {formatTimeZone(data.period.timeZone, data.generatedAt)}
                    </span>
                    <span className="rounded-full bg-muted/70 px-2 py-1 font-medium">
                      {formatDashboardPeriod(data.period)}
                    </span>
                    {isDashboardEditing && (
                      <span className="rounded-full bg-muted/70 px-2 py-1 font-medium">
                        Версия {activeTab.version}
                      </span>
                    )}
                    <span>Данные на {formatDateTime(data.generatedAt, data.period.timeZone)}</span>
                  </div>
                )}
              </div>

              {isLoading && (
                <div className="flex h-64 items-center justify-center rounded-lg border border-border bg-card text-sm text-muted-foreground">
                  Загрузка данных...
                </div>
              )}

              {!isLoading && data && data.summary.appointments === 0 && data.summary.revenueTotal === 0 && (
                <Card className="border-primary/25 bg-card">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base">Быстрый старт клиники</CardTitle>
                    <p className="text-sm text-muted-foreground">
                      Основной филиал, склад и причины приёма уже настроены. Выполните три шага, чтобы начать работу:
                    </p>
                  </CardHeader>
                  <CardContent className="grid gap-3 md:grid-cols-3">
                    <div className="flex flex-col justify-between gap-3 rounded-lg border bg-muted/20 p-3">
                      <div>
                        <p className="text-sm font-medium">1. Добавьте первого клиента и питомца</p>
                        <p className="mt-1 text-xs text-muted-foreground">Или создайте их прямо из формы записи на приём.</p>
                      </div>
                      <Button size="sm" variant="outline" className="w-fit" onClick={() => navigate("/clients")}>
                        Открыть клиентов
                      </Button>
                    </div>
                    <div className="flex flex-col justify-between gap-3 rounded-lg border bg-muted/20 p-3">
                      <div>
                        <p className="text-sm font-medium">2. Создайте первый приём</p>
                        <p className="mt-1 text-xs text-muted-foreground">Кликните по любому слоту календаря или создайте запись.</p>
                      </div>
                      <Button size="sm" className="w-fit" onClick={() => navigate("/appointments/new")}>
                        Новая запись
                      </Button>
                    </div>
                    <div className="flex flex-col justify-between gap-3 rounded-lg border bg-muted/20 p-3">
                      <div>
                        <p className="text-sm font-medium">3. Добавьте услуги и сотрудников</p>
                        <p className="mt-1 text-xs text-muted-foreground">Настройте прайс-лист и доступы для врачей и регистраторов.</p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" variant="outline" onClick={() => navigate("/billing")}>
                          Услуги
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => navigate("/settings/access")}>
                          Сотрудники
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )}

              {!isLoading && data && (
                <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
                  {activeTab.widgets.length === 0 && (
                    <div className="rounded-lg border border-border bg-card p-8 text-center text-sm text-muted-foreground xl:col-span-2">
                      В этом дашборде пока нет виджетов.
                    </div>
                  )}
                  {activeTab.widgets.map((widget, widgetIndex) => (
                    <div
                      key={widget.instanceId}
                      onPointerEnter={() => {
                        if (draggedWidgetId)
                          moveWidget(draggedWidgetId, widget.instanceId);
                      }}
                      className={cn(
                        "group relative min-w-0 rounded-lg transition",
                        widget.width === "full" && "xl:col-span-2",
                        widget.widgetId === "overview" && "min-h-[17rem]",
                        widget.height === "compact" && widget.widgetId !== "overview" && "min-h-60",
                        widget.height === "regular" && widget.widgetId !== "overview" && "min-h-[23rem]",
                        widget.height === "tall" && widget.widgetId !== "overview" && "min-h-[32rem]",
                        draggedWidgetId === widget.instanceId && "opacity-50",
                      )}
                    >
                      {!isDashboardEditing && (
                        <button
                          type="button"
                          className="absolute right-3 top-2 z-10 flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                          aria-label="Как рассчитан виджет"
                          title="Как рассчитано"
                          onClick={() => setExplanationWidgetId(widget.widgetId)}
                        >
                          <CircleHelp className="size-4" />
                        </button>
                      )}
                      {isDashboardEditing && (
                      <div className="absolute -top-3 right-2 z-20 flex items-center rounded-lg border border-border bg-card p-0.5 shadow-sm">
                        <button
                          type="button"
                          className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                          aria-label="Как рассчитан виджет"
                          title="Как рассчитано"
                          onClick={() => setExplanationWidgetId(widget.widgetId)}
                        >
                          <CircleHelp className="size-4" />
                        </button>
                        <button
                          type="button"
                          className="flex size-7 cursor-grab items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground active:cursor-grabbing"
                          aria-label="Перетащить виджет"
                          title="Перетащить"
                          onPointerDown={(event) => {
                            if (event.button !== 0) return;
                            event.preventDefault();
                            setDraggedWidgetId(widget.instanceId);
                          }}
                        >
                          <GripVertical className="size-4" />
                        </button>
                        <button
                          type="button"
                          disabled={widgetIndex === 0}
                          className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30"
                          aria-label="Переместить выше"
                          title="Выше"
                          onClick={() => moveWidgetByOffset(widget.instanceId, -1)}
                        >
                          <ChevronUp className="size-4" />
                        </button>
                        <button
                          type="button"
                          disabled={widgetIndex === activeTab.widgets.length - 1}
                          className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30"
                          aria-label="Переместить ниже"
                          title="Ниже"
                          onClick={() => moveWidgetByOffset(widget.instanceId, 1)}
                        >
                          <ChevronDown className="size-4" />
                        </button>
                        <button
                          type="button"
                          className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                          aria-label={widget.width === "half" ? "Растянуть на всю ширину" : "Сделать в половину ширины"}
                          title={widget.width === "half" ? "На всю ширину" : "Половина ширины"}
                          onClick={() => toggleWidgetWidth(widget)}
                        >
                          <Columns3 className="size-4" />
                        </button>
                        <button
                          type="button"
                          className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                          aria-label={`Изменить высоту. Сейчас: ${widgetHeightLabels[widget.height]}`}
                          title={`Высота: ${widgetHeightLabels[widget.height]}`}
                          onClick={() => cycleWidgetHeight(widget)}
                        >
                          <Rows3 className="size-4" />
                        </button>
                        <button
                          type="button"
                          className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                          aria-label="Дублировать виджет"
                          title="Дублировать"
                          onClick={() => duplicateWidget(widget.instanceId)}
                        >
                          <Copy className="size-4" />
                        </button>
                        <button
                          type="button"
                          className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-rose-50 hover:text-rose-700"
                          aria-label="Удалить виджет"
                          title="Удалить"
                          onClick={() => removeWidget(widget.instanceId)}
                        >
                          <Trash2 className="size-4" />
                        </button>
                      </div>
                      )}
                      <DashboardWidget id={widget.widgetId} data={data} size={widget.height} navigate={navigate} />
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </main>
      </div>

      {user?.permissions.includes("ai.use") && (
        <CopilotSidebar
          route={currentPath}
          navigate={navigate}
          open={copilotOpen}
          onOpenChange={setCopilotOpen}
          hideFloatingTrigger
        />
      )}

      <Dialog open={explanationWidgetId !== null} onOpenChange={(open) => !open && setExplanationWidgetId(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              Как рассчитано: {availableWidgets.find((widget) => widget.id === explanationWidgetId)?.title || "Виджет"}
            </DialogTitle>
            <DialogDescription>
              Формулы и поля, из которых собран показатель за выбранный период.
            </DialogDescription>
          </DialogHeader>
          {explanationWidgetId && data?.metricExplanations[explanationWidgetId] ? (
            <WidgetExplanationContent
              explanation={data.metricExplanations[explanationWidgetId]!}
              widgetId={explanationWidgetId}
              period={data.period}
              onNavigate={(path) => {
                setExplanationWidgetId(null);
                navigate(path);
              }}
            />
          ) : (
            <p className="py-8 text-center text-sm text-muted-foreground">Описание расчёта недоступно.</p>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={isWidgetDialogOpen} onOpenChange={setIsWidgetDialogOpen}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0 sm:max-w-4xl">
          <DialogHeader className="border-b px-5 py-4 pr-12">
            <DialogTitle>Добавить виджет</DialogTitle>
            <DialogDescription>
              Выберите показатель для «{activeTab.title}». Уже добавлено: {activeTab.widgets.length}
            </DialogDescription>
          </DialogHeader>

          <div className="grid min-h-0 overflow-hidden md:grid-cols-[minmax(0,1.15fr)_minmax(280px,.85fr)]">
            <section className="flex min-h-0 flex-col border-r border-border">
              <div className="space-y-3 border-b p-4">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={widgetSearch}
                    onChange={(event) => setWidgetSearch(event.target.value)}
                    placeholder="Найти виджет…"
                    aria-label="Поиск виджетов"
                    className="h-10 pl-9"
                  />
                </div>
                <div className="flex gap-1.5 overflow-x-auto pb-0.5" role="group" aria-label="Тип виджета">
                  {([
                    ["all", "Все"], ["system", "Сводки"], ["number", "Числа"],
                    ["table", "Таблицы"], ["line", "Графики"], ["text", "Текст"],
                  ] as const).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setWidgetTypeFilter(value)}
                      className={cn(
                        "h-8 shrink-0 rounded-full border px-3 text-xs font-medium transition-colors",
                        widgetTypeFilter === value
                          ? "border-zinc-900 bg-zinc-900 text-white"
                          : "border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground",
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto p-2 [scrollbar-gutter:stable]">
                {filteredWidgets.length === 0 ? (
                  <div className="flex h-56 flex-col items-center justify-center text-center">
                    <Search className="mb-3 size-7 text-muted-foreground" />
                    <p className="text-sm font-medium">Ничего не найдено</p>
                    <p className="mt-1 text-xs text-muted-foreground">Измените запрос или выберите другой тип</p>
                  </div>
                ) : filteredWidgets.map((widget) => {
                  const enabledCount = activeTab.widgets.filter((instance) => instance.widgetId === widget.id).length;
                  const Icon = widget.icon;
                  return (
                    <button
                      key={widget.id}
                      type="button"
                      onClick={() => setSelectedWidgetId(widget.id)}
                      onDoubleClick={() => toggleWidget(widget.id)}
                      className={cn(
                        "group flex w-full items-center gap-3 rounded-lg border border-transparent px-3 py-2.5 text-left transition-colors hover:bg-muted/70",
                        selectedWidget.id === widget.id && "border-border bg-muted",
                      )}
                    >
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-background">
                        <Icon className="size-4 text-muted-foreground" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="truncate text-sm font-medium">{widget.title}</span>
                          {enabledCount > 0 && (
                            <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                              Добавлен{enabledCount > 1 ? ` · ${enabledCount}` : ""}
                            </span>
                          )}
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-muted-foreground">{widget.description}</span>
                      </span>
                      <ChevronDown className="size-4 -rotate-90 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                    </button>
                  );
                })}
              </div>
              <div className="border-t p-3 md:hidden">
                <Button className="w-full" onClick={() => toggleWidget(selectedWidget.id)}>
                  {activeTab.widgets.some((instance) => instance.widgetId === selectedWidget.id) ? (
                    <><X className="size-4" /> Убрать «{selectedWidget.title}»</>
                  ) : (
                    <><Plus className="size-4" /> Добавить «{selectedWidget.title}»</>
                  )}
                </Button>
              </div>
            </section>

            <aside className="hidden min-h-0 flex-col bg-zinc-50/70 p-5 md:flex">
              <div className="flex items-start gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border bg-white shadow-sm">
                  <SelectedWidgetIcon className="size-5 text-muted-foreground" />
                </span>
                <div className="min-w-0">
                  <h3 className="font-semibold">{selectedWidget.title}</h3>
                  <p className="mt-1 text-sm leading-5 text-muted-foreground">{selectedWidget.description}</p>
                </div>
              </div>
              <span className="mt-4 w-fit rounded-full border bg-white px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
                {widgetTypeLabels[selectedWidget.type]}
              </span>
              <div className="mt-5 flex min-h-48 flex-1 items-center rounded-xl border bg-white p-5 shadow-sm">
                <div className="w-full overflow-hidden"><WidgetPreview id={selectedWidget.id} /></div>
              </div>
              <p className="mt-4 text-xs leading-5 text-muted-foreground">
                Размер и положение можно изменить на самом дашборде.
              </p>
              <Button className="mt-3 w-full" onClick={() => toggleWidget(selectedWidget.id)}>
                {activeTab.widgets.some((instance) => instance.widgetId === selectedWidget.id) ? (
                  <><X className="size-4" /> Убрать все</>
                ) : (
                  <><Plus className="size-4" /> Добавить на дашборд</>
                )}
              </Button>
            </aside>
          </div>

          <DialogFooter className="mx-0 mb-0 flex-row items-center justify-between rounded-none border-t bg-background px-5 py-3 sm:justify-between">
            <span className="text-xs text-muted-foreground">Двойной клик по строке — быстро добавить</span>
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
