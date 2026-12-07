import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  Loader2,
  Play,
  Plus,
  Save,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { formatIsoDateRu, formatTimeZoneRu } from "@/lib/clinic-time";
import { cn } from "@/lib/utils";

type Field = {
  code: string;
  label: string;
  dataType: string;
  valueSource: string;
  options?: Array<{ code: string; label: string }>;
};
type Relation = { code: string; label: string; targetLabel: string; fields: Field[] };
type ReportObject = {
  code: string;
  label: string;
  pluralLabel: string;
  fields: Field[];
  relations: Relation[];
};
type Catalog = {
  version: number;
  objects: ReportObject[];
  limits: {
    synchronousSourceRows: number;
    resultRows: number;
    listSourceRows: number;
    listResultRows: number;
  };
  timeZone: string;
};
type Ref = { field: string; relation?: string | null; alias?: string };
type Measure = Ref & { aggregate: string; alias: string };
type Dsl = {
  version: 1;
  mode?: "aggregate" | "list";
  rootObject: string;
  dimensions: Ref[];
  measures: Measure[];
  filter: unknown;
  sorts: Array<{ key: string; direction: "asc" | "desc" }>;
  comparison: unknown;
};
type Saved = {
  id: string;
  name: string;
  description: string;
  visibility: "personal" | "shared";
  isOwner: boolean;
  dsl: Dsl;
  updatedAt: string;
};
type ResultColumn = { key: string; label: string; dataType: string | null };
type Result = {
  rows: Array<Record<string, unknown>>;
  sourceRows: number;
  truncated: boolean;
  schemaVersion: number;
  generatedAt: string;
  columns?: ResultColumn[];
  comparison?: { rows: Array<Record<string, unknown>>; sourceRows: number };
};
type SavedFilter = Ref & {
  operator?: string;
  value?: unknown;
  op?: "and" | "or";
  children?: Array<Ref & { operator?: string; value?: unknown }>;
};
type ReportJob = {
  id: string;
  kind: "query" | "export";
  format?: "csv" | "xlsx" | "pdf";
  status: string;
  progress: number;
  result?: Result;
  errorCode?: string;
  fileName?: string;
  fileSize?: number;
  downloadReady?: boolean;
  expiresAt?: string | null;
  expired?: boolean;
  purgedAt?: string | null;
  linksRevokedAt?: string | null;
  createdAt?: string;
};
type ScheduleRecipient = { id: number; name: string; role?: string };
type ReportSchedule = {
  id: string;
  savedReportId: string;
  reportName: string;
  name: string;
  format: "csv" | "xlsx" | "pdf";
  cadence: "daily" | "weekly" | "monthly";
  localTime: string;
  weekday?: number | null;
  monthday?: number | null;
  timeZone: string;
  status: "active" | "blocked" | "deactivated";
  blockedReason?: string;
  nextRunAt?: string | null;
  lastRunAt?: string | null;
  recipients: ScheduleRecipient[];
};
type ScheduleForm = {
  id: string;
  savedReportId: string;
  name: string;
  format: "csv" | "xlsx" | "pdf";
  cadence: "daily" | "weekly" | "monthly";
  localTime: string;
  weekday: number;
  monthday: number;
  recipientMembershipIds: number[];
};

type PeriodPreset = "all" | "today" | "7d" | "30d" | "this_month" | "last_month" | "custom";
type ResultViewMode = "both" | "table" | "chart";
type MainTab = "builder" | "files" | "schedules";

const aggregateLabels: Record<string, string> = {
  count: "Количество",
  count_distinct: "Уникальных",
  sum: "Сумма",
  avg: "Среднее",
  min: "Минимум",
  max: "Максимум",
};

const operatorLabels: Record<string, string> = {
  eq: "Равно",
  neq: "Не равно",
  contains: "Содержит",
  gt: "Больше",
  gte: "Больше или равно",
  lt: "Меньше",
  lte: "Меньше или равно",
  is_empty: "Не заполнено",
  is_not_empty: "Заполнено",
};

const periodPresetLabels: Record<PeriodPreset, string> = {
  all: "Всё время",
  today: "Сегодня",
  "7d": "7 дней",
  "30d": "30 дней",
  this_month: "Этот месяц",
  last_month: "Прошлый месяц",
  custom: "Свой период",
};

const terminalStatuses = new Set(["completed", "failed", "cancelled"]);
const numericDataTypes = new Set(["number", "money", "percent"]);

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", ...options });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || "Не удалось выполнить запрос");
  return body;
}

const jsonRequest = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

const refKey = (ref: Ref) => `${ref.relation || "root"}:${ref.field}`;
const parseRef = (value: string): Ref => {
  const [relation, field] = value.split(":");
  return { field, relation: relation === "root" ? null : relation };
};
const listColumnRef = (value: string): Ref => {
  const ref = parseRef(value);
  return { ...ref, alias: ref.relation ? `${ref.relation}_${ref.field}` : ref.field };
};

function isoDateLocal(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function computeDateRange(preset: PeriodPreset): {
  start: string;
  end: string;
  compareStart: string;
  compareEnd: string;
} {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (preset === "today") {
    const prev = new Date(today);
    prev.setDate(prev.getDate() - 1);
    return {
      start: isoDateLocal(today),
      end: isoDateLocal(today),
      compareStart: isoDateLocal(prev),
      compareEnd: isoDateLocal(prev),
    };
  }
  if (preset === "7d") {
    const start = new Date(today);
    start.setDate(start.getDate() - 6);
    const compareEnd = new Date(start);
    compareEnd.setDate(compareEnd.getDate() - 1);
    const compareStart = new Date(compareEnd);
    compareStart.setDate(compareStart.getDate() - 6);
    return {
      start: isoDateLocal(start),
      end: isoDateLocal(today),
      compareStart: isoDateLocal(compareStart),
      compareEnd: isoDateLocal(compareEnd),
    };
  }
  if (preset === "30d") {
    const start = new Date(today);
    start.setDate(start.getDate() - 29);
    const compareEnd = new Date(start);
    compareEnd.setDate(compareEnd.getDate() - 1);
    const compareStart = new Date(compareEnd);
    compareStart.setDate(compareStart.getDate() - 29);
    return {
      start: isoDateLocal(start),
      end: isoDateLocal(today),
      compareStart: isoDateLocal(compareStart),
      compareEnd: isoDateLocal(compareEnd),
    };
  }
  if (preset === "this_month") {
    const start = new Date(today.getFullYear(), today.getMonth(), 1);
    const prevStart = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    const prevEnd = new Date(today.getFullYear(), today.getMonth(), 0);
    return {
      start: isoDateLocal(start),
      end: isoDateLocal(today),
      compareStart: isoDateLocal(prevStart),
      compareEnd: isoDateLocal(prevEnd),
    };
  }
  if (preset === "last_month") {
    const start = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    const end = new Date(today.getFullYear(), today.getMonth(), 0);
    const prevStart = new Date(today.getFullYear(), today.getMonth() - 2, 1);
    const prevEnd = new Date(today.getFullYear(), today.getMonth() - 1, 0);
    return {
      start: isoDateLocal(start),
      end: isoDateLocal(end),
      compareStart: isoDateLocal(prevStart),
      compareEnd: isoDateLocal(prevEnd),
    };
  }
  return { start: "", end: "", compareStart: "", compareEnd: "" };
}

function fieldLabel(object: ReportObject | undefined, value: string) {
  if (!value || !object) return "";
  const ref = parseRef(value);
  if (!ref.relation) return object.fields.find((field) => field.code === ref.field)?.label || ref.field;
  const relation = object.relations.find((item) => item.code === ref.relation);
  return `${relation?.label || ref.relation} · ${relation?.fields.find((field) => field.code === ref.field)?.label || ref.field}`;
}

function formatResultValue(value: unknown, dataType?: string | null, timeZone = "Europe/Moscow") {
  if (value === null || value === undefined || value === "") return "Не указано";
  if (dataType === "datetime" && typeof value === "string") {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) {
      return new Intl.DateTimeFormat("ru-RU", {
        timeZone,
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).format(date);
    }
  }
  if (dataType === "date" && typeof value === "string") {
    if (/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return formatIsoDateRu(value);
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) {
      return new Intl.DateTimeFormat("ru-RU", {
        timeZone,
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      }).format(date);
    }
  }
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    return formatIsoDateRu(value);
  }
  if (dataType === "money" && typeof value === "number") {
    return `${new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(value)} ₽`;
  }
  if (dataType === "percent" && typeof value === "number") {
    return `${new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(value)}%`;
  }
  if (dataType === "boolean") return value ? "Да" : "Нет";
  if (typeof value === "number") {
    return new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(value);
  }
  return String(value);
}

function formatDeltaPct(curr: unknown, prev: unknown) {
  const c = Number(curr);
  const p = Number(prev);
  if (!Number.isFinite(c) || !Number.isFinite(p)) return null;
  if (p === 0) {
    if (c === 0) return { text: "0%", tone: "neutral" as const };
    return { text: "+100%", tone: "positive" as const };
  }
  const pct = Math.round(((c - p) / p) * 100);
  if (pct === 0) return { text: "0%", tone: "neutral" as const };
  return {
    text: `${pct > 0 ? "+" : ""}${pct}%`,
    tone: pct > 0 ? ("positive" as const) : ("negative" as const),
  };
}

function FieldSelect({
  value,
  onChange,
  object,
  emptyLabel = "Выберите поле",
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  object?: ReportObject;
  emptyLabel?: string;
  className?: string;
}) {
  const label = fieldLabel(object, value) || emptyLabel;
  return (
    <Select
      value={value || "__empty__"}
      onValueChange={(next) => onChange(next === "__empty__" ? "" : String(next || ""))}
    >
      <SelectTrigger className={cn("h-9 bg-white text-[13px]", className)}>
        <SelectValue placeholder={emptyLabel}>{label}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="__empty__">{emptyLabel}</SelectItem>
        {object?.fields.map((field) => (
          <SelectItem key={`root:${field.code}`} value={`root:${field.code}`}>
            {field.label}
          </SelectItem>
        ))}
        {object?.relations.flatMap((relation) =>
          relation.fields.map((field) => (
            <SelectItem key={`${relation.code}:${field.code}`} value={`${relation.code}:${field.code}`}>
              {relation.label} · {field.label}
            </SelectItem>
          )),
        )}
      </SelectContent>
    </Select>
  );
}

type StarterExample = {
  id: string;
  name: string;
  hint: string;
  objectCode: string;
  mode: "aggregate" | "list";
  dimensions: string[];
  measures: Array<{ field: string; aggregate: string; alias: string }>;
};

function buildStarterExamples(objects: ReportObject[]): StarterExample[] {
  const byCode = new Map(objects.map((o) => [o.code, o]));
  const items: StarterExample[] = [];

  const invoice = byCode.get("invoice");
  if (invoice) {
    const hasTotal = invoice.fields.some((f) => f.code === "total");
    const hasStatus = invoice.fields.some((f) => f.code === "status");
    if (hasTotal && hasStatus) {
      items.push({
        id: "ex-invoices-status",
        name: "Счета по статусам",
        hint: "Сумма и количество",
        objectCode: "invoice",
        mode: "aggregate",
        dimensions: ["root:status"],
        measures: [
          { field: "root:total", aggregate: "sum", alias: "Сумма" },
          { field: "", aggregate: "count", alias: "Количество" },
        ],
      });
    }
  }

  const appt = byCode.get("appointment");
  if (appt) {
    const hasDoctor = appt.fields.some((f) => f.code === "doctor_id");
    const hasStatus = appt.fields.some((f) => f.code === "status");
    if (hasDoctor) {
      items.push({
        id: "ex-appts-doctor",
        name: "Приёмы по врачам",
        hint: "Загрузка специалистов",
        objectCode: "appointment",
        mode: "aggregate",
        dimensions: ["root:doctor_id"],
        measures: [{ field: "", aggregate: "count", alias: "Количество" }],
      });
    } else if (hasStatus) {
      items.push({
        id: "ex-appts-status",
        name: "Приёмы по статусам",
        hint: "Структура записей",
        objectCode: "appointment",
        mode: "aggregate",
        dimensions: ["root:status"],
        measures: [{ field: "", aggregate: "count", alias: "Количество" }],
      });
    }
  }

  const orderLine = byCode.get("encounter_order_line");
  if (orderLine && orderLine.fields.some((f) => f.code === "name") && orderLine.fields.some((f) => f.code === "total")) {
    items.push({
      id: "ex-services-top",
      name: "Услуги и товары",
      hint: "Выручка по позициям",
      objectCode: "encounter_order_line",
      mode: "aggregate",
      dimensions: ["root:name"],
      measures: [
        { field: "root:total", aggregate: "sum", alias: "Сумма" },
        { field: "", aggregate: "count", alias: "Количество" },
      ],
    });
  }

  const client = byCode.get("client");
  if (client && client.fields.some((f) => f.code === "source")) {
    items.push({
      id: "ex-clients-source",
      name: "Источники клиентов",
      hint: "Откуда приходят клиенты",
      objectCode: "client",
      mode: "aggregate",
      dimensions: ["root:source"],
      measures: [{ field: "", aggregate: "count", alias: "Количество" }],
    });
  }

  return items;
}

function smartDefaultsFor(obj: ReportObject | undefined): {
  dimensions: string[];
  measures: Array<{ field: string; aggregate: string; alias: string }>;
  sortField: string;
} {
  if (!obj) {
    return {
      dimensions: [],
      measures: [{ field: "", aggregate: "count", alias: "Количество" }],
      sortField: "",
    };
  }
  const has = (code: string) => obj.fields.some((f) => f.code === code);
  if (obj.code === "invoice") {
    return {
      dimensions: has("status") ? ["root:status"] : [],
      measures: has("total")
        ? [
            { field: "root:total", aggregate: "sum", alias: "Сумма" },
            { field: "", aggregate: "count", alias: "Количество" },
          ]
        : [{ field: "", aggregate: "count", alias: "Количество" }],
      sortField: "measure_1",
    };
  }
  if (obj.code === "appointment") {
    const dim = has("doctor_id") ? "root:doctor_id" : has("status") ? "root:status" : "";
    return {
      dimensions: dim ? [dim] : [],
      measures: [{ field: "", aggregate: "count", alias: "Количество" }],
      sortField: "measure_1",
    };
  }
  if (obj.code === "encounter_order_line") {
    return {
      dimensions: has("name") ? ["root:name"] : has("item_type") ? ["root:item_type"] : [],
      measures: has("total")
        ? [
            { field: "root:total", aggregate: "sum", alias: "Сумма" },
            { field: "", aggregate: "count", alias: "Количество" },
          ]
        : [{ field: "", aggregate: "count", alias: "Количество" }],
      sortField: "measure_1",
    };
  }
  if (obj.code === "payment") {
    return {
      dimensions: [],
      measures: has("amount")
        ? [
            { field: "root:amount", aggregate: "sum", alias: "Сумма" },
            { field: "", aggregate: "count", alias: "Количество" },
          ]
        : [{ field: "", aggregate: "count", alias: "Количество" }],
      sortField: "",
    };
  }
  if (obj.code === "client") {
    const dim = has("source") ? "root:source" : has("client_type") ? "root:client_type" : has("status") ? "root:status" : "";
    return {
      dimensions: dim ? [dim] : [],
      measures: [{ field: "", aggregate: "count", alias: "Количество" }],
      sortField: "measure_1",
    };
  }
  if (obj.code === "pet") {
    const dim = has("type") ? "root:type" : has("status") ? "root:status" : "";
    return {
      dimensions: dim ? [dim] : [],
      measures: [{ field: "", aggregate: "count", alias: "Количество" }],
      sortField: "measure_1",
    };
  }
  const fallbackDim = has("status") ? "root:status" : "";
  return {
    dimensions: fallbackDim ? [fallbackDim] : [],
    measures: [{ field: "", aggregate: "count", alias: "Количество" }],
    sortField: fallbackDim ? "measure_1" : "",
  };
}

function preferredDateFieldKey(obj: ReportObject | undefined) {
  if (!obj) return "";
  const dates = [
    ...obj.fields.map((field) => ({ field, relation: null as string | null })),
    ...obj.relations.flatMap((relation) =>
      relation.fields.map((field) => ({ field, relation: relation.code })),
    ),
  ].filter((item) => ["date", "datetime"].includes(item.field.dataType));
  if (!dates.length) return "";
  const priority = ["invoice_date", "starts_at", "payment_date", "created_at"];
  for (const code of priority) {
    const found = dates.find((item) => !item.relation && item.field.code === code);
    if (found) return `root:${found.field.code}`;
  }
  const nonUpdated = dates.find((item) => item.field.code !== "updated_at") || dates[0];
  return `${nonUpdated.relation || "root"}:${nonUpdated.field.code}`;
}

export function ReportsPage({ canManage }: { canManage: boolean }) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [saved, setSaved] = useState<Saved[]>([]);
  const [exports, setExports] = useState<ReportJob[]>([]);
  const [schedules, setSchedules] = useState<ReportSchedule[]>([]);
  const [clinicTimeZone, setClinicTimeZone] = useState("Europe/Moscow");
  const [scheduleRecipients, setScheduleRecipients] = useState<ScheduleRecipient[]>([]);
  const [retentionDays, setRetentionDays] = useState(7);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [mainTab, setMainTab] = useState<MainTab>("builder");

  // Builder state
  const [root, setRoot] = useState("");
  const [mode, setMode] = useState<"aggregate" | "list">("aggregate");
  const [dimensions, setDimensions] = useState<string[]>([]);
  const [measures, setMeasures] = useState<Array<{ field: string; aggregate: string; alias: string }>>([
    { field: "", aggregate: "count", alias: "Количество" },
  ]);
  const [conditions, setConditions] = useState<Array<{ field: string; operator: string; value: string }>>([]);
  const [filterJoin, setFilterJoin] = useState<"and" | "or">("and");
  const [sortField, setSortField] = useState("");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("desc");

  // Period + comparison
  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>("all");
  const [periodField, setPeriodField] = useState("");
  const [period, setPeriod] = useState({ start: "", end: "", compareStart: "", compareEnd: "" });
  const [compareEnabled, setCompareEnabled] = useState(false);

  // Report identity & UI
  const [name, setName] = useState("Новый отчёт");
  const [visibility, setVisibility] = useState<"personal" | "shared">("personal");
  const [activeId, setActiveId] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [job, setJob] = useState<ReportJob | null>(null);
  const [builderExpanded, setBuilderExpanded] = useState(true);
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [savedSearch, setSavedSearch] = useState("");

  // Result table & chart state
  const [resultView, setResultView] = useState<ResultViewMode>("both");
  const [resultSearch, setResultSearch] = useState("");
  const [tableSort, setTableSort] = useState<{ key: string; dir: "asc" | "desc" } | null>(null);
  const [chartMeasureKey, setChartMeasureKey] = useState("");

  // Schedules form
  const [scheduleBusy, setScheduleBusy] = useState(false);
  const [scheduleForm, setScheduleForm] = useState<ScheduleForm>({
    id: "",
    savedReportId: "",
    name: "",
    format: "xlsx",
    cadence: "weekly",
    localTime: "09:00",
    weekday: 1,
    monthday: 1,
    recipientMembershipIds: [],
  });

  const object = useMemo(
    () => catalog?.objects.find((item) => item.code === root),
    [catalog, root],
  );
  const activeSaved = useMemo(
    () => saved.find((item) => item.id === activeId),
    [saved, activeId],
  );
  const starterExamples = useMemo(
    () => buildStarterExamples(catalog?.objects || []),
    [catalog],
  );

  const dateFields = useMemo(
    () =>
      object
        ? [
            ...object.fields.map((field) => ({ field, relation: null as string | null })),
            ...object.relations.flatMap((relation) =>
              relation.fields.map((field) => ({ field, relation: relation.code })),
            ),
          ].filter((item) => ["date", "datetime"].includes(item.field.dataType))
        : [],
    [object],
  );

  const defaultDateFieldKey = useMemo(() => preferredDateFieldKey(object), [object]);

  useEffect(() => {
    if (!periodField && defaultDateFieldKey) {
      setPeriodField(defaultDateFieldKey);
    }
  }, [defaultDateFieldKey, periodField]);

  const filteredSaved = useMemo(
    () =>
      saved.filter((item) =>
        item.name.toLocaleLowerCase("ru").includes(savedSearch.trim().toLocaleLowerCase("ru")),
      ),
    [saved, savedSearch],
  );

  const mySavedReports = useMemo(
    () => filteredSaved.filter((item) => item.isOwner),
    [filteredSaved],
  );
  const sharedSavedReports = useMemo(
    () => filteredSaved.filter((item) => item.visibility === "shared" && !item.isOwner),
    [filteredSaved],
  );

  const optionsForRef = useCallback(
    (value: string) => {
      if (!value || !object) return [];
      const ref = parseRef(value);
      if (!ref.relation) return object.fields.find((field) => field.code === ref.field)?.options || [];
      const relation = object.relations.find((item) => item.code === ref.relation);
      return relation?.fields.find((field) => field.code === ref.field)?.options || [];
    },
    [object],
  );

  const sortOptions = useMemo(() => {
    if (!object) return [];
    if (mode === "list") {
      if (dimensions.length) {
        return dimensions.map((value) => ({ value, label: fieldLabel(object, value) }));
      }
      return object.fields.map((field) => ({ value: field.code, label: field.label }));
    }
    return [
      ...dimensions.map((value, index) => ({
        value: `dimension_${index + 1}`,
        label: fieldLabel(object, value),
      })),
      ...measures.map((measure, index) => ({
        value: `measure_${index + 1}`,
        label: measure.field
          ? `${aggregateLabels[measure.aggregate]} · ${fieldLabel(object, measure.field)}`
          : "Количество",
      })),
    ];
  }, [object, mode, dimensions, measures]);

  const sortKeyFor = useCallback(
    (value: string) => (mode === "aggregate" || !dimensions.length ? value : listColumnRef(value).alias || value),
    [mode, dimensions.length],
  );

  const load = useCallback(
    async (showLoader = true) => {
      if (showLoader) setLoading(true);
      try {
        const [metadata, reports, exportJobs, scheduleData, retention] = await Promise.all([
          api<Catalog>("/api/reports/catalog"),
          api<{ items: Saved[] }>("/api/reports"),
          api<{ items: ReportJob[] }>("/api/report-export-jobs"),
          canManage
            ? api<{ items: ReportSchedule[]; timeZone: string }>("/api/report-schedules")
            : Promise.resolve({ items: [], timeZone: "Europe/Moscow" }),
          api<{ retentionDays: number }>("/api/report-retention"),
        ]);
        setCatalog(metadata);
        setSaved(reports.items);
        setExports(exportJobs.items);
        setSchedules(scheduleData.items);
        setClinicTimeZone(metadata.timeZone || scheduleData.timeZone || "Europe/Moscow");
        setRetentionDays(retention.retentionDays);
        setRoot((current) => {
          if (current) return current;
          const preferredOrder = ["invoice", "appointment", "encounter_order_line", "client", "pet"];
          const chosenObj =
            preferredOrder.map((c) => metadata.objects.find((o) => o.code === c)).find(Boolean) ||
            metadata.objects[0];
          if (chosenObj) {
            const defaults = smartDefaultsFor(chosenObj);
            setDimensions(defaults.dimensions);
            setMeasures(defaults.measures);
            setSortField(defaults.sortField);
            setPeriodField(preferredDateFieldKey(chosenObj));
            return chosenObj.code;
          }
          return "";
        });
        setScheduleForm((current) =>
          current.savedReportId || !reports.items.length
            ? current
            : {
                ...current,
                savedReportId: reports.items[0].id,
                name: `Выгрузка: ${reports.items[0].name}`,
              },
        );
        setError("");
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "Не удалось загрузить отчёты");
      } finally {
        if (showLoader) setLoading(false);
      }
    },
    [canManage],
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!job || terminalStatuses.has(job.status)) return;
    const timer = window.setInterval(() => {
      void api<{ job: ReportJob }>(`/api/report-jobs/${job.id}`)
        .then(({ job: next }) => {
          setJob(next);
          if (next.kind === "export") {
            setExports((items) => [next, ...items.filter((item) => item.id !== next.id)]);
          }
          if (next.status === "completed" && next.kind === "query" && next.result) {
            setResult(next.result);
            toast.success("Отчёт построен");
          }
          if (next.status === "completed" && next.kind === "export") {
            toast.success("Файл готов к скачиванию");
          }
          if (next.status === "failed") {
            toast.error(next.kind === "export" ? "Не удалось сформировать файл" : "Не удалось построить отчёт");
          }
        })
        .catch(() => undefined);
    }, 700);
    return () => window.clearInterval(timer);
  }, [job]);

  useEffect(() => {
    if (mainTab !== "schedules" || !scheduleForm.savedReportId) {
      setScheduleRecipients([]);
      return;
    }
    void api<{ items: ScheduleRecipient[] }>(
      `/api/report-schedules/recipients?savedReportId=${encodeURIComponent(scheduleForm.savedReportId)}`,
    )
      .then(({ items }) => {
        setScheduleRecipients(items);
        setScheduleForm((current) => ({
          ...current,
          recipientMembershipIds: current.recipientMembershipIds.filter((id) =>
            items.some((item) => item.id === id),
          ),
        }));
      })
      .catch((caught) =>
        toast.error(caught instanceof Error ? caught.message : "Не удалось загрузить получателей"),
      );
  }, [mainTab, scheduleForm.savedReportId]);

  const buildDsl = useCallback(
    (overrides?: {
      root?: string;
      mode?: "aggregate" | "list";
      dimensions?: string[];
      measures?: Array<{ field: string; aggregate: string; alias: string }>;
      conditions?: Array<{ field: string; operator: string; value: string }>;
      filterJoin?: "and" | "or";
      sortField?: string;
      sortDirection?: "asc" | "desc";
      periodPreset?: PeriodPreset;
      periodField?: string;
      period?: { start: string; end: string; compareStart: string; compareEnd: string };
      compareEnabled?: boolean;
    }): Dsl => {
      const rRoot = overrides?.root ?? root;
      const rMode = overrides?.mode ?? mode;
      const rDims = overrides?.dimensions ?? dimensions;
      const rMeasures = overrides?.measures ?? measures;
      const rConditions = overrides?.conditions ?? conditions;
      const rJoin = overrides?.filterJoin ?? filterJoin;
      const rSortField = overrides?.sortField ?? sortField;
      const rSortDir = overrides?.sortDirection ?? sortDirection;
      const rPreset = overrides?.periodPreset ?? periodPreset;
      const rPeriodField = overrides?.periodField ?? (periodField || defaultDateFieldKey);
      const rPeriod = overrides?.period ?? period;
      const rCompare = overrides?.compareEnabled ?? compareEnabled;

      const userConditions = rConditions
        .filter((item) => item.field)
        .map((item) => ({
          ...parseRef(item.field),
          operator: item.operator,
          ...(!["is_empty", "is_not_empty"].includes(item.operator) ? { value: item.value } : {}),
        }));

      // If quick period is selected and comparison is NOT enabled, apply period as date range filters
      const periodFilters: Array<Record<string, unknown>> = [];
      const useComparison =
        rMode !== "list" &&
        rCompare &&
        rPreset !== "all" &&
        Boolean(rPeriodField) &&
        Boolean(rPeriod.start && rPeriod.end && rPeriod.compareStart && rPeriod.compareEnd);

      if (!useComparison && rPreset !== "all" && rPeriodField && rPeriod.start && rPeriod.end) {
        const ref = parseRef(rPeriodField);
        periodFilters.push(
          { ...ref, operator: "gte", value: `${rPeriod.start}T00:00:00` },
          { ...ref, operator: "lte", value: `${rPeriod.end}T23:59:59` },
        );
      }

      let filter: unknown = null;
      if (userConditions.length && periodFilters.length) {
        filter = {
          op: "and",
          children: [
            ...periodFilters,
            userConditions.length === 1 ? userConditions[0] : { op: rJoin, children: userConditions },
          ],
        };
      } else if (periodFilters.length) {
        filter = { op: "and", children: periodFilters };
      } else if (userConditions.length) {
        filter = { op: rJoin, children: userConditions };
      }

      return {
        version: 1,
        mode: rMode,
        rootObject: rRoot,
        dimensions:
          rMode === "list"
            ? rDims.map((value) => listColumnRef(value))
            : rDims.map((value, index) => ({ ...parseRef(value), alias: `dimension_${index + 1}` })),
        measures:
          rMode === "list"
            ? []
            : rMeasures.map((measure, index) => ({
                ...(measure.field ? parseRef(measure.field) : { field: "", relation: null }),
                aggregate: measure.aggregate,
                alias: `measure_${index + 1}`,
              })),
        filter,
        sorts: rSortField ? [{ key: sortKeyFor(rSortField), direction: rSortDir }] : [],
        comparison: useComparison ? { ...parseRef(rPeriodField), ...rPeriod } : null,
      };
    },
    [
      root,
      mode,
      dimensions,
      measures,
      conditions,
      filterJoin,
      sortField,
      sortDirection,
      periodPreset,
      periodField,
      defaultDateFieldKey,
      period,
      compareEnabled,
      sortKeyFor,
    ],
  );

  const executeDsl = useCallback(async (dslPayload: Dsl) => {
    setBusy(true);
    setTableSort(null);
    setResultSearch("");
    try {
      const response = await api<{ queued: boolean; result?: Result; job?: ReportJob }>(
        "/api/reports/execute",
        jsonRequest("POST", { dsl: dslPayload }),
      );
      if (response.queued && response.job) {
        setJob({ ...response.job, kind: "query" });
        setResult(null);
        toast.message("Отчёт строится в фоне");
      } else {
        setResult(response.result || null);
        setJob(null);
      }
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Не удалось построить отчёт");
    } finally {
      setBusy(false);
    }
  }, []);

  const run = () => void executeDsl(buildDsl());

  const applyPeriodPreset = (nextPreset: PeriodPreset) => {
    setPeriodPreset(nextPreset);
    if (nextPreset === "all") {
      setCompareEnabled(false);
      setPeriod({ start: "", end: "", compareStart: "", compareEnd: "" });
      if (result) {
        void executeDsl(
          buildDsl({
            periodPreset: "all",
            compareEnabled: false,
            period: { start: "", end: "", compareStart: "", compareEnd: "" },
          }),
        );
      }
      return;
    }
    if (nextPreset === "custom") {
      setShowAdvancedFilters(true);
      return;
    }
    const nextRange = computeDateRange(nextPreset);
    setPeriod(nextRange);
    if (result) {
      void executeDsl(
        buildDsl({
          periodPreset: nextPreset,
          period: nextRange,
        }),
      );
    }
  };

  const applyStarterExample = (example: StarterExample) => {
    const obj = catalog?.objects.find((item) => item.code === example.objectCode);
    const nextDateField = preferredDateFieldKey(obj);
    setActiveId("");
    setName(example.name);
    setVisibility("personal");
    setRoot(example.objectCode);
    setMode(example.mode);
    setDimensions(example.dimensions);
    setMeasures(example.measures);
    setConditions([]);
    setFilterJoin("and");
    setSortField("measure_1");
    setSortDirection("desc");
    setPeriodPreset("all");
    setPeriodField(nextDateField);
    setPeriod({ start: "", end: "", compareStart: "", compareEnd: "" });
    setCompareEnabled(false);
    setMainTab("builder");
    void executeDsl(
      buildDsl({
        root: example.objectCode,
        mode: example.mode,
        dimensions: example.dimensions,
        measures: example.measures,
        conditions: [],
        sortField: "measure_1",
        sortDirection: "desc",
        periodPreset: "all",
        periodField: nextDateField,
        period: { start: "", end: "", compareStart: "", compareEnd: "" },
        compareEnabled: false,
      }),
    );
  };

  const openSaved = (item: Saved) => {
    const nextMode = item.dsl.mode === "list" ? "list" : "aggregate";
    const nextDimensions = item.dsl.dimensions.map(refKey);
    const nextMeasures = item.dsl.measures.map((measure) => ({
      field: measure.field ? refKey(measure) : "",
      aggregate: measure.aggregate,
      alias: measure.alias,
    }));
    const filterTree = item.dsl.filter as SavedFilter | null;
    let nextJoin: "and" | "or" = "and";
    let nextConditions: Array<{ field: string; operator: string; value: string }> = [];
    if (filterTree && (filterTree.op === "and" || filterTree.op === "or")) {
      nextJoin = filterTree.op;
      nextConditions = (filterTree.children || [])
        .filter((child) => child.field)
        .map((child) => ({
          field: child.relation ? `${child.relation}:${child.field}` : `root:${child.field}`,
          operator: child.operator || "eq",
          value: child.value === undefined ? "" : String(child.value),
        }));
    } else if (filterTree?.field) {
      nextConditions = [
        {
          field: filterTree.relation ? `${filterTree.relation}:${filterTree.field}` : `root:${filterTree.field}`,
          operator: filterTree.operator || "eq",
          value: filterTree.value === undefined ? "" : String(filterTree.value),
        },
      ];
    }
    const sort = item.dsl.sorts?.[0];
    let nextSortField = "";
    if (sort?.key) {
      if (nextMode === "aggregate" || !nextDimensions.length) nextSortField = sort.key;
      else nextSortField = nextDimensions.find((value) => listColumnRef(value).alias === sort.key) || "";
    }
    const nextSortDir = sort?.direction === "asc" ? "asc" : "desc";
    const comparison = item.dsl.comparison as (Ref & typeof period) | null;
    const nextCompare = Boolean(comparison);
    const nextPeriodField = comparison?.field ? refKey(comparison) : "";
    const nextPeriod = comparison
      ? {
          start: comparison.start,
          end: comparison.end,
          compareStart: comparison.compareStart,
          compareEnd: comparison.compareEnd,
        }
      : { start: "", end: "", compareStart: "", compareEnd: "" };

    setActiveId(item.id);
    setName(item.name);
    setVisibility(item.visibility);
    setMode(nextMode);
    setRoot(item.dsl.rootObject);
    setDimensions(nextDimensions);
    setMeasures(nextMeasures.length ? nextMeasures : [{ field: "", aggregate: "count", alias: "Количество" }]);
    setFilterJoin(nextJoin);
    setConditions(nextConditions);
    setSortField(nextSortField);
    setSortDirection(nextSortDir);
    setCompareEnabled(nextCompare);
    setPeriodField(nextPeriodField);
    setPeriod(nextPeriod);
    setPeriodPreset(nextCompare ? "custom" : "all");
    setBuilderExpanded(false);
    setMainTab("builder");
    void executeDsl(item.dsl);
  };

  const resetReport = () => {
    setActiveId("");
    setName("Новый отчёт");
    setVisibility("personal");
    setMode("aggregate");
    setDimensions([]);
    setMeasures([{ field: "", aggregate: "count", alias: "Количество" }]);
    setConditions([]);
    setFilterJoin("and");
    setSortField("");
    setSortDirection("desc");
    setPeriodPreset("all");
    setCompareEnabled(false);
    setPeriodField(defaultDateFieldKey);
    setPeriod({ start: "", end: "", compareStart: "", compareEnd: "" });
    setResult(null);
    setBuilderExpanded(true);
    setMainTab("builder");
  };

  const startExport = async (format: "csv" | "xlsx" | "pdf") => {
    setBusy(true);
    try {
      const response = await api<{ job: ReportJob }>("/api/reports/export", {
        ...jsonRequest("POST", {
          dsl: buildDsl(),
          format,
          reportName: name,
          savedReportId: activeId || null,
        }),
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID(),
        },
      });
      setJob(response.job);
      setExports((items) => [response.job, ...items]);
      setMainTab("files");
      toast.message("Файл поставлен в очередь");
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Не удалось создать файл");
    } finally {
      setBusy(false);
    }
  };

  const cancelJob = async (id: string) => {
    try {
      await api(`/api/report-jobs/${id}/cancel`, { method: "POST" });
      const current = job?.id === id ? job : exports.find((item) => item.id === id);
      if (!current) return;
      const next = { ...current, status: "cancelled" };
      if (job?.id === id) setJob(next);
      setExports((items) => items.map((item) => (item.id === id ? next : item)));
      toast.message("Формирование отменено");
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Не удалось отменить формирование");
    }
  };

  const requestDownloadLink = (id: string) =>
    api<{ url: string; expiresAt: string; oneTime: boolean }>(
      `/api/report-export-jobs/${id}/download-link`,
      { method: "POST" },
    );

  const downloadExport = async (id: string) => {
    try {
      const link = await requestDownloadLink(id);
      const anchor = document.createElement("a");
      anchor.href = link.url;
      anchor.rel = "noreferrer";
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Не удалось скачать файл");
    }
  };

  const copyDownloadLink = async (id: string) => {
    try {
      const link = await requestDownloadLink(id);
      await navigator.clipboard.writeText(`${window.location.origin}${link.url}`);
      toast.success("Одноразовая ссылка скопирована и действует 10 минут");
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Не удалось скопировать ссылку");
    }
  };

  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  const revokeDownloadLinks = (id: string) => {
    setPendingConfirm({
      title: "Отозвать временные ссылки?",
      description:
        "Все неиспользованные ссылки на этот файл перестанут работать. Сам файл останется доступен до окончания срока хранения.",
      confirmLabel: "Отозвать",
      onConfirm: async () => {
        try {
          await api(`/api/report-export-jobs/${id}/download-links`, { method: "DELETE" });
          setExports((items) =>
            items.map((item) => (item.id === id ? { ...item, linksRevokedAt: new Date().toISOString() } : item)),
          );
          toast.success("Временные ссылки отозваны");
        } catch (caught) {
          toast.error(caught instanceof Error ? caught.message : "Не удалось отозвать ссылки");
        }
      },
    });
  };

  const updateRetention = async (days: number) => {
    try {
      const updated = await api<{ retentionDays: number }>(
        "/api/report-retention",
        jsonRequest("PUT", { retentionDays: days }),
      );
      setRetentionDays(updated.retentionDays);
      toast.success("Срок хранения новых файлов обновлён");
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Не удалось изменить срок хранения");
    }
  };

  const save = async (asNew = false) => {
    setBusy(true);
    try {
      const targetId = asNew ? "" : activeId;
      const payload = {
        name: name.trim(),
        visibility,
        dsl: buildDsl(),
        presentation: { view: resultView },
      };
      const response = await api<{ item: Saved }>(
        targetId ? `/api/reports/${targetId}` : "/api/reports",
        jsonRequest(targetId ? "PUT" : "POST", payload),
      );
      setActiveId(response.item.id);
      setSaveOpen(false);
      await load(false);
      toast.success(targetId ? "Изменения сохранены" : "Отчёт сохранён");
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Не удалось сохранить отчёт");
    } finally {
      setBusy(false);
    }
  };

  const removeSaved = (id: string) => {
    setPendingConfirm({
      title: "Удалить сохранённый отчёт?",
      description: "История сформированных файлов останется доступна.",
      confirmLabel: "Удалить",
      onConfirm: async () => {
        try {
          await api(`/api/reports/${id}`, { method: "DELETE" });
          if (activeId === id) {
            setActiveId("");
            setName("Новый отчёт");
          }
          await load(false);
          toast.success("Отчёт удалён");
        } catch (caught) {
          toast.error(caught instanceof Error ? caught.message : "Не удалось удалить отчёт");
        }
      },
    });
  };

  const editSchedule = (item: ReportSchedule) => {
    setScheduleForm({
      id: item.id,
      savedReportId: item.savedReportId,
      name: item.name,
      format: item.format,
      cadence: item.cadence,
      localTime: item.localTime,
      weekday: item.weekday || 1,
      monthday: item.monthday || 1,
      recipientMembershipIds: item.recipients.map((recipient) => recipient.id),
    });
  };

  const saveSchedule = async () => {
    setScheduleBusy(true);
    try {
      await api(
        scheduleForm.id ? `/api/report-schedules/${scheduleForm.id}` : "/api/report-schedules",
        jsonRequest(scheduleForm.id ? "PUT" : "POST", scheduleForm),
      );
      await load(false);
      setScheduleForm((current) => ({ ...current, id: "" }));
      toast.success(scheduleForm.id ? "Расписание обновлено" : "Расписание создано");
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Не удалось сохранить расписание");
    } finally {
      setScheduleBusy(false);
    }
  };

  const deactivateSchedule = (id: string) => {
    setPendingConfirm({
      title: "Отключить расписание?",
      description: "Уже созданные файлы останутся у получателей.",
      confirmLabel: "Отключить",
      onConfirm: async () => {
        try {
          await api(`/api/report-schedules/${id}`, { method: "DELETE" });
          await load(false);
          toast.success("Расписание отключено");
        } catch (caught) {
          toast.error(caught instanceof Error ? caught.message : "Не удалось отключить расписание");
        }
      },
    });
  };

  // Derived result helpers
  const columns = useMemo(() => result?.columns || [], [result]);
  const timeZone = catalog?.timeZone || clinicTimeZone || "Europe/Moscow";
  const metricRow =
    result && mode === "aggregate" && dimensions.length === 0 && result.rows.length === 1
      ? result.rows[0]
      : null;

  const numericColumns = useMemo(
    () =>
      columns.filter(
        (col) =>
          numericDataTypes.has(col.dataType || "") ||
          col.key.startsWith("measure_"),
      ),
    [columns],
  );

  const dimensionColumn = useMemo(
    () => columns.find((col) => col.key.startsWith("dimension_")) || columns[0],
    [columns],
  );

  const activeChartMeasure = useMemo(() => {
    if (!numericColumns.length) return null;
    return numericColumns.find((c) => c.key === chartMeasureKey) || numericColumns[0];
  }, [numericColumns, chartMeasureKey]);

  const canShowChart = Boolean(
    result &&
      mode === "aggregate" &&
      dimensions.length > 0 &&
      result.rows.length > 0 &&
      activeChartMeasure &&
      dimensionColumn,
  );

  const displayedRows = useMemo(() => {
    if (!result?.rows) return [];
    const query = resultSearch.trim().toLocaleLowerCase("ru");
    let rows = result.rows;
    if (query) {
      rows = rows.filter((row) =>
        columns.some((col) =>
          formatResultValue(row[col.key], col.dataType, timeZone)
            .toLocaleLowerCase("ru")
            .includes(query),
        ),
      );
    }
    if (tableSort) {
      const { key, dir } = tableSort;
      rows = [...rows].sort((a, b) => {
        const av = a[key];
        const bv = b[key];
        if (typeof av === "number" && typeof bv === "number") {
          return dir === "asc" ? av - bv : bv - av;
        }
        return dir === "asc"
          ? String(av ?? "").localeCompare(String(bv ?? ""), "ru")
          : String(bv ?? "").localeCompare(String(av ?? ""), "ru");
      });
    }
    return rows;
  }, [result, resultSearch, columns, timeZone, tableSort]);

  const totalsRow = useMemo(() => {
    if (!result || mode !== "aggregate" || displayedRows.length <= 1) return null;
    const sums: Record<string, number | null> = {};
    let hasAny = false;
    for (const col of columns) {
      const isNum = numericDataTypes.has(col.dataType || "") || col.key.startsWith("measure_");
      if (!isNum) {
        sums[col.key] = null;
        continue;
      }
      let total = 0;
      let count = 0;
      for (const row of displayedRows) {
        const val = row[col.key];
        if (typeof val === "number" && Number.isFinite(val)) {
          total += val;
          count += 1;
        }
      }
      sums[col.key] = count > 0 ? total : null;
      if (count > 0) hasAny = true;
    }
    return hasAny ? sums : null;
  }, [result, mode, displayedRows, columns]);

  const humanSummary = useMemo(() => {
    const parts: string[] = [];
    if (object) parts.push(object.pluralLabel);
    if (mode === "aggregate") {
      const mText = measures
        .map((m) => (m.field ? `${aggregateLabels[m.aggregate]} (${fieldLabel(object, m.field)})` : "Количество"))
        .join(", ");
      if (mText) parts.push(mText);
      if (dimensions.length) {
        parts.push(`по: ${dimensions.map((d) => fieldLabel(object, d)).join(", ")}`);
      } else {
        parts.push("общим итогом");
      }
    } else {
      parts.push(
        dimensions.length
          ? `колонки: ${dimensions.map((d) => fieldLabel(object, d)).join(", ")}`
          : "все доступные колонки",
      );
    }
    if (periodPreset !== "all") {
      parts.push(
        periodPreset === "custom" && period.start && period.end
          ? `${formatIsoDateRu(period.start)} — ${formatIsoDateRu(period.end)}`
          : periodPresetLabels[periodPreset].toLocaleLowerCase("ru"),
      );
    }
    const activeConds = conditions.filter((c) => c.field).length;
    if (activeConds > 0) parts.push(`фильтров: ${activeConds}`);
    return parts.join(" · ");
  }, [object, mode, measures, dimensions, periodPreset, period, conditions]);

  const activeSchedulesCount = schedules.filter((s) => s.status === "active").length;

  if (loading) {
    return (
      <div className="flex h-72 w-full items-center justify-center bg-[#F6F7F8] text-[13px] text-[#868C98]">
        <Loader2 className="mr-2 size-4 animate-spin" />
        Загрузка отчётов...
      </div>
    );
  }

  if (error) {
    return (
      <div className="w-full bg-[#F6F7F8] p-6">
        <div className="rounded-[10px] border border-[#E4E7EC] bg-white p-6">
          <h1 className="text-[17px] font-semibold text-[#111318]">Отчёты временно недоступны</h1>
          <p className="mt-1 text-[13px] text-[#525866]">{error}</p>
          <button
            type="button"
            onClick={() => void load()}
            className="mt-4 inline-flex h-[34px] items-center rounded-lg border border-[#E4E7EC] bg-white px-3.5 text-[13px] font-medium text-[#111318] hover:border-[#CBD0D8]"
          >
            Повторить
          </button>
        </div>
      </div>
    );
  }

  if (!catalog?.objects.length) {
    return (
      <div className="w-full bg-[#F6F7F8] p-6">
        <div className="rounded-[10px] border border-[#E4E7EC] bg-white p-6">
          <h1 className="text-[17px] font-semibold text-[#111318]">Нет доступных данных</h1>
          <p className="mt-1 text-[13px] text-[#525866]">
            У вашей роли пока нет доступа к разделам, по которым можно построить отчёт.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[calc(100vh-3rem)] w-full max-w-none bg-[#F6F7F8] px-4 pb-10 pt-4 text-[#111318] lg:px-7 lg:pt-5">
      {/* Top Header */}
      <header className="mb-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4">
          <h1
            className="text-[21px] font-semibold leading-tight tracking-[-0.02em] text-[#111318]"
            style={{ fontFamily: "var(--font-heading)" }}
          >
            Отчёты
          </h1>

          <div className="inline-flex rounded-lg bg-[#ECEEF2] p-[3px]" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mainTab === "builder"}
              onClick={() => setMainTab("builder")}
              className={cn(
                "rounded-[6px] px-3 py-1.5 text-[12.5px] font-medium transition-colors",
                mainTab === "builder"
                  ? "bg-white text-[#111318] shadow-[0_1px_2px_rgba(17,19,24,0.06)]"
                  : "text-[#525866] hover:text-[#111318]",
              )}
            >
              Конструктор
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mainTab === "files"}
              onClick={() => setMainTab("files")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-[6px] px-3 py-1.5 text-[12.5px] font-medium transition-colors",
                mainTab === "files"
                  ? "bg-white text-[#111318] shadow-[0_1px_2px_rgba(17,19,24,0.06)]"
                  : "text-[#525866] hover:text-[#111318]",
              )}
            >
              <span>Готовые файлы</span>
              {exports.length > 0 && (
                <span className="rounded-full bg-[#ECEEF2] px-1.5 py-0.2 text-[11px] tabular-nums text-[#525866]">
                  {exports.length}
                </span>
              )}
            </button>
            {canManage && (
              <button
                type="button"
                role="tab"
                aria-selected={mainTab === "schedules"}
                onClick={() => setMainTab("schedules")}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-[6px] px-3 py-1.5 text-[12.5px] font-medium transition-colors",
                  mainTab === "schedules"
                    ? "bg-white text-[#111318] shadow-[0_1px_2px_rgba(17,19,24,0.06)]"
                    : "text-[#525866] hover:text-[#111318]",
                )}
              >
                <span>Расписания</span>
                {activeSchedulesCount > 0 && (
                  <span className="rounded-full bg-[#ECEEF2] px-1.5 py-0.2 text-[11px] tabular-nums text-[#525866]">
                    {activeSchedulesCount}
                  </span>
                )}
              </button>
            )}
          </div>
        </div>

        {mainTab === "builder" && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSaveOpen(true)}
              className="inline-flex h-[34px] items-center gap-1.5 rounded-lg border border-[#E4E7EC] bg-white px-3 text-[13px] font-medium text-[#525866] transition-colors hover:border-[#CBD0D8] hover:text-[#111318]"
            >
              <Save className="size-3.5" />
              Сохранить
            </button>

            <Popover>
              <PopoverTrigger
                render={
                  <button
                    type="button"
                    disabled={busy || !root}
                    className="inline-flex h-[34px] items-center gap-1.5 rounded-lg border border-[#E4E7EC] bg-white px-3 text-[13px] font-medium text-[#525866] transition-colors hover:border-[#CBD0D8] hover:text-[#111318] disabled:opacity-50"
                  />
                }
              >
                <Download className="size-3.5" />
                Экспорт
                <ChevronDown className="size-3.5" />
              </PopoverTrigger>
              <PopoverContent align="end" className="w-48 p-1.5">
                <button
                  type="button"
                  onClick={() => void startExport("xlsx")}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13px] text-[#111318] hover:bg-[#F6F7F8]"
                >
                  <FileSpreadsheet className="size-4 text-[#0F766E]" />
                  Excel (.xlsx)
                </button>
                <button
                  type="button"
                  onClick={() => void startExport("csv")}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13px] text-[#111318] hover:bg-[#F6F7F8]"
                >
                  <FileSpreadsheet className="size-4 text-[#525866]" />
                  Таблица CSV
                </button>
                <button
                  type="button"
                  onClick={() => void startExport("pdf")}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13px] text-[#111318] hover:bg-[#F6F7F8]"
                >
                  <FileText className="size-4 text-[#525866]" />
                  Документ PDF
                </button>
              </PopoverContent>
            </Popover>

            <button
              type="button"
              onClick={resetReport}
              className="inline-flex h-[34px] items-center gap-1.5 rounded-lg border border-[#111318] bg-[#111318] px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-[#232732]"
            >
              <Plus className="size-3.5" />
              Новый отчёт
            </button>
          </div>
        )}
      </header>

      {/* TAB 1: BUILDER */}
      {mainTab === "builder" && (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[264px_minmax(0,1fr)]">
          {/* Left Library Sidebar */}
          <aside className="rounded-[10px] border border-[#E4E7EC] bg-white">
            <div className="border-b border-[#EEF0F3] p-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[#868C98]" />
                <input
                  type="text"
                  value={savedSearch}
                  onChange={(e) => setSavedSearch(e.target.value)}
                  placeholder="Поиск отчёта..."
                  className="h-8 w-full rounded-md border border-[#E4E7EC] bg-[#FAFBFB] pl-8 pr-2.5 text-[12.5px] text-[#111318] placeholder:text-[#868C98] focus:border-[#111318] focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <div className="divide-y divide-[#EEF0F3]">
              {/* My saved */}
              <div className="p-3">
                <p className="mb-2 px-1.5 text-[11px] font-medium uppercase tracking-[0.06em] text-[#868C98]">
                  Мои отчёты ({mySavedReports.length})
                </p>
                {mySavedReports.length === 0 ? (
                  <p className="px-1.5 py-2 text-[12px] text-[#868C98]">
                    {savedSearch ? "Ничего не найдено" : "Пока нет сохранённых"}
                  </p>
                ) : (
                  <div className="space-y-0.5">
                    {mySavedReports.map((item) => (
                      <div
                        key={item.id}
                        className={cn(
                          "group flex items-center gap-1 rounded-md px-2 py-1.5 transition-colors",
                          activeId === item.id ? "bg-[#F0F2F5] text-[#111318]" : "text-[#525866] hover:bg-[#FAFBFB] hover:text-[#111318]",
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => openSaved(item)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <span className="block truncate text-[13px] font-medium">{item.name}</span>
                          <span className="block truncate text-[11px] text-[#868C98]">
                            {catalog.objects.find((o) => o.code === item.dsl.rootObject)?.pluralLabel || "Отчёт"}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void removeSaved(item.id)}
                          aria-label={`Удалить отчёт ${item.name}`}
                          className="hidden size-6 shrink-0 items-center justify-center rounded text-[#868C98] hover:bg-white hover:text-[#B42318] group-hover:flex"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Shared clinic reports */}
              <div className="p-3">
                <p className="mb-2 px-1.5 text-[11px] font-medium uppercase tracking-[0.06em] text-[#868C98]">
                  Отчёты клиники ({sharedSavedReports.length})
                </p>
                {sharedSavedReports.length === 0 ? (
                  <p className="px-1.5 py-2 text-[12px] text-[#868C98]">
                    {savedSearch ? "Ничего не найдено" : "Общих отчётов пока нет"}
                  </p>
                ) : (
                  <div className="space-y-0.5">
                    {sharedSavedReports.map((item) => (
                      <div
                        key={item.id}
                        className={cn(
                          "group flex items-center gap-1 rounded-md px-2 py-1.5 transition-colors",
                          activeId === item.id ? "bg-[#F0F2F5] text-[#111318]" : "text-[#525866] hover:bg-[#FAFBFB] hover:text-[#111318]",
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => openSaved(item)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <span className="block truncate text-[13px] font-medium">{item.name}</span>
                          <span className="block truncate text-[11px] text-[#868C98]">
                            {catalog.objects.find((o) => o.code === item.dsl.rootObject)?.pluralLabel || "Отчёт"}
                          </span>
                        </button>
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => void removeSaved(item.id)}
                            aria-label={`Удалить отчёт ${item.name}`}
                            className="hidden size-6 shrink-0 items-center justify-center rounded text-[#868C98] hover:bg-white hover:text-[#B42318] group-hover:flex"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Starter examples */}
              {starterExamples.length > 0 && !savedSearch && (
                <div className="p-3">
                  <p className="mb-1.5 px-1.5 text-[11px] font-medium uppercase tracking-[0.06em] text-[#868C98]">
                    Примеры для старта
                  </p>
                  <p className="mb-2 px-1.5 text-[11.5px] leading-snug text-[#868C98]">
                    Откройте любой пример, измените под себя и сохраните.
                  </p>
                  <div className="space-y-0.5">
                    {starterExamples.map((ex) => (
                      <button
                        key={ex.id}
                        type="button"
                        onClick={() => applyStarterExample(ex)}
                        className="block w-full rounded-md px-2 py-1.5 text-left transition-colors hover:bg-[#FAFBFB]"
                      >
                        <span className="block truncate text-[12.5px] font-medium text-[#111318]">
                          {ex.name}
                        </span>
                        <span className="block truncate text-[11px] text-[#868C98]">{ex.hint}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </aside>

          {/* Right Main Workspace */}
          <div className="min-w-0 space-y-4">
            {/* Builder Configuration Panel */}
            <section className="rounded-[10px] border border-[#E4E7EC] bg-white">
              {/* Report Title & Mode Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EEF0F3] px-5 py-3.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <h2
                    className="truncate text-[16px] font-semibold tracking-[-0.015em] text-[#111318]"
                    style={{ fontFamily: "var(--font-heading)" }}
                  >
                    {activeSaved?.name || name || "Новый отчёт"}
                  </h2>
                  <span className="shrink-0 rounded-full bg-[#F0F2F5] px-2 py-0.5 text-[11px] font-medium text-[#525866]">
                    {activeSaved ? (activeSaved.visibility === "shared" ? "Общий" : "Личный") : "Черновик"}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex rounded-lg bg-[#ECEEF2] p-[2px]">
                    <button
                      type="button"
                      onClick={() => setMode("aggregate")}
                      className={cn(
                        "rounded-[6px] px-2.5 py-1 text-[12px] font-medium transition-colors",
                        mode === "aggregate"
                          ? "bg-white text-[#111318] shadow-[0_1px_2px_rgba(17,19,24,0.06)]"
                          : "text-[#525866] hover:text-[#111318]",
                      )}
                    >
                      Аналитика и итоги
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMode("list");
                        setCompareEnabled(false);
                        setDimensions([]);
                        setSortField("");
                      }}
                      className={cn(
                        "rounded-[6px] px-2.5 py-1 text-[12px] font-medium transition-colors",
                        mode === "list"
                          ? "bg-white text-[#111318] shadow-[0_1px_2px_rgba(17,19,24,0.06)]"
                          : "text-[#525866] hover:text-[#111318]",
                      )}
                    >
                      Таблица записей
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setBuilderExpanded((v) => !v)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E4E7EC] bg-white px-2.5 text-[12.5px] font-medium text-[#525866] hover:border-[#CBD0D8] hover:text-[#111318]"
                  >
                    <SlidersHorizontal className="size-3.5" />
                    {builderExpanded ? "Свернуть настройки" : "Настроить отчёт"}
                    {builderExpanded ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
                  </button>
                </div>
              </div>

              {/* Plain-language mode explanation for new users */}
              {builderExpanded && (
                <div className="border-b border-[#EEF0F3] bg-white px-5 py-2 text-[12px] text-[#525866]">
                  {mode === "aggregate" ? (
                    <span>
                      <strong className="font-medium text-[#111318]">Аналитика и итоги</strong> — считает
                      суммы, количество и средние значения, группирует по выбранным полям и строит график
                      (например, выручка по врачам или приёмы по статусам).
                    </span>
                  ) : (
                    <span>
                      <strong className="font-medium text-[#111318]">Таблица записей</strong> — выводит
                      список всех подходящих строк с выбранными колонками для просмотра и выгрузки в Excel.
                    </span>
                  )}
                </div>
              )}

              {/* Quick Period Bar (always visible) */}
              {dateFields.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EEF0F3] bg-[#FAFBFB] px-5 py-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="mr-1 text-[12px] font-medium text-[#868C98]">Период:</span>
                    {(["all", "today", "7d", "30d", "this_month", "last_month", "custom"] as PeriodPreset[]).map(
                      (preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => applyPeriodPreset(preset)}
                          className={cn(
                            "rounded-md px-2.5 py-1 text-[12px] font-medium transition-colors",
                            periodPreset === preset
                              ? "bg-[#111318] text-white"
                              : "bg-white text-[#525866] ring-1 ring-[#E4E7EC] hover:text-[#111318]",
                          )}
                        >
                          {periodPresetLabels[preset]}
                        </button>
                      ),
                    )}
                    {periodPreset !== "all" && period.start && period.end && (
                      <span className="ml-1.5 text-[12px] text-[#868C98] tabular-nums">
                        {fieldLabel(object, periodField || defaultDateFieldKey) || "Дата"}:{" "}
                        {formatIsoDateRu(period.start)} — {formatIsoDateRu(period.end)}
                      </span>
                    )}
                  </div>

                  {mode === "aggregate" && periodPreset !== "all" && (
                    <label className="inline-flex cursor-pointer items-center gap-2 text-[12px] text-[#525866]">
                      <Switch
                        checked={compareEnabled}
                        onCheckedChange={(checked) => {
                          setCompareEnabled(checked);
                          let nextPeriod = period;
                          if (checked && periodPreset === "custom" && !period.compareStart) {
                            const fallback = computeDateRange("30d");
                            nextPeriod = {
                              start: period.start || fallback.start,
                              end: period.end || fallback.end,
                              compareStart: period.compareStart || fallback.compareStart,
                              compareEnd: period.compareEnd || fallback.compareEnd,
                            };
                            setPeriod(nextPeriod);
                          }
                          if (result) {
                            void executeDsl(
                              buildDsl({
                                compareEnabled: checked,
                                period: nextPeriod,
                              }),
                            );
                          }
                        }}
                      />
                      <span>Сравнить с прошлым периодом</span>
                    </label>
                  )}
                </div>
              )}

              {/* Expanded Builder Body */}
              {builderExpanded && (
                <div className="divide-y divide-[#EEF0F3]">
                  {/* 1. Data Source */}
                  <div className="px-5 py-4">
                    <div className="mb-2.5 flex items-baseline justify-between gap-2">
                      <span className="text-[12.5px] font-semibold text-[#111318]">
                        Источник данных
                      </span>
                      <span className="text-[12px] text-[#868C98]">
                        Выберите раздел CRM, по которому строится отчёт
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {catalog.objects.map((item) => {
                        const active = root === item.code;
                        return (
                          <button
                            key={item.code}
                            type="button"
                            onClick={() => {
                              setRoot(item.code);
                              if (mode === "list") {
                                setDimensions([]);
                                setMeasures([]);
                                setSortField("");
                              } else {
                                const defaults = smartDefaultsFor(item);
                                setDimensions(defaults.dimensions);
                                setMeasures(defaults.measures);
                                setSortField(defaults.sortField);
                              }
                              setConditions([]);
                              setCompareEnabled(false);
                              setPeriodField(preferredDateFieldKey(item));
                              setPeriodPreset("all");
                              setPeriod({ start: "", end: "", compareStart: "", compareEnd: "" });
                              setResult(null);
                            }}
                            className={cn(
                              "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12.5px] font-medium transition-colors",
                              active
                                ? "border-[#0F766E] bg-[#E6F4F2] text-[#0F766E]"
                                : "border-[#E4E7EC] bg-white text-[#525866] hover:border-[#CBD0D8] hover:text-[#111318]",
                            )}
                          >
                            {active && <Check className="size-3.5" />}
                            {item.pluralLabel}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 2. Measures & Dimensions OR List Columns */}
                  {mode === "aggregate" ? (
                    <div className="grid grid-cols-1 divide-y divide-[#EEF0F3] xl:grid-cols-2 xl:divide-x xl:divide-y-0">
                      {/* Measures */}
                      <div className="space-y-3 px-5 py-4">
                        <div>
                          <span className="text-[12.5px] font-semibold text-[#111318]">Показатели</span>
                          <p className="text-[12px] text-[#868C98]">Что именно нужно посчитать</p>
                        </div>
                        <div className="space-y-2">
                          {measures.map((measure, index) => (
                            <div
                              key={index}
                              className="grid grid-cols-[minmax(0,1fr)_148px_auto] items-center gap-2"
                            >
                              <FieldSelect
                                value={measure.field}
                                object={object}
                                emptyLabel="Все записи"
                                onChange={(field) =>
                                  setMeasures((items) =>
                                    items.map((item, idx) =>
                                      idx === index
                                        ? {
                                            ...item,
                                            field,
                                            aggregate: field ? item.aggregate : "count",
                                          }
                                        : item,
                                    ),
                                  )
                                }
                              />
                              <Select
                                value={measure.aggregate}
                                onValueChange={(aggregate) =>
                                  setMeasures((items) =>
                                    items.map((item, idx) =>
                                      idx === index ? { ...item, aggregate: String(aggregate) } : item,
                                    ),
                                  )
                                }
                              >
                                <SelectTrigger className="h-9 bg-white text-[13px]">
                                  <SelectValue>{aggregateLabels[measure.aggregate]}</SelectValue>
                                </SelectTrigger>
                                <SelectContent>
                                  {Object.keys(aggregateLabels)
                                    .filter((agg) => measure.field || agg === "count")
                                    .map((agg) => (
                                      <SelectItem key={agg} value={agg}>
                                        {aggregateLabels[agg]}
                                      </SelectItem>
                                    ))}
                                </SelectContent>
                              </Select>
                              <button
                                type="button"
                                disabled={measures.length === 1}
                                onClick={() =>
                                  setMeasures((items) => items.filter((_, idx) => idx !== index))
                                }
                                aria-label="Удалить показатель"
                                className="flex size-8 items-center justify-center rounded-md text-[#868C98] hover:bg-[#F6F7F8] hover:text-[#B42318] disabled:opacity-30"
                              >
                                <Trash2 className="size-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                        <button
                          type="button"
                          disabled={measures.length >= 8}
                          onClick={() =>
                            setMeasures((items) => [
                              ...items,
                              { field: "", aggregate: "count", alias: "Количество" },
                            ])
                          }
                          className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#0F766E] hover:underline disabled:opacity-40"
                        >
                          <Plus className="size-3.5" />
                          Добавить показатель
                        </button>
                      </div>

                      {/* Grouping / Dimensions */}
                      <div className="space-y-3 px-5 py-4">
                        <div>
                          <span className="text-[12.5px] font-semibold text-[#111318]">
                            Группировка (разбивка)
                          </span>
                          <p className="text-[12px] text-[#868C98]">
                            Оставьте пустым для одного общего итога или выберите поле для сравнения
                          </p>
                        </div>
                        {dimensions.length === 0 ? (
                          <div className="rounded-lg border border-dashed border-[#E4E7EC] bg-[#FAFBFB] px-3.5 py-2.5 text-[12.5px] text-[#868C98]">
                            Общий итог без разбивки по строкам
                          </div>
                        ) : (
                          <div className="space-y-2">
                            {dimensions.map((value, index) => (
                              <div key={`${value}-${index}`} className="flex items-center gap-2">
                                <div className="flex-1">
                                  <FieldSelect
                                    value={value}
                                    object={object}
                                    onChange={(next) =>
                                      setDimensions((items) =>
                                        items.map((item, idx) => (idx === index ? next : item)),
                                      )
                                    }
                                  />
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDimensions((items) => items.filter((_, idx) => idx !== index))
                                  }
                                  aria-label="Удалить группировку"
                                  className="flex size-8 items-center justify-center rounded-md text-[#868C98] hover:bg-[#F6F7F8] hover:text-[#B42318]"
                                >
                                  <Trash2 className="size-3.5" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                        <button
                          type="button"
                          disabled={dimensions.length >= 8}
                          onClick={() => {
                            const firstCandidate =
                              object?.fields.find((f) => f.code !== "id")?.code ||
                              object?.fields[0]?.code ||
                              "id";
                            setDimensions((items) => [...items, `root:${firstCandidate}`]);
                          }}
                          className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#0F766E] hover:underline disabled:opacity-40"
                        >
                          <Plus className="size-3.5" />
                          Добавить группировку
                        </button>
                      </div>
                    </div>
                  ) : (
                    /* List Mode Columns Picker */
                    <div className="space-y-3 px-5 py-4">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <div>
                          <span className="text-[12.5px] font-semibold text-[#111318]">
                            Колонки таблицы
                          </span>
                          <p className="text-[12px] text-[#868C98]">
                            Если ничего не выбрано — выводятся все доступные поля раздела
                          </p>
                        </div>
                        {dimensions.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setDimensions([])}
                            className="text-[12px] font-medium text-[#525866] hover:text-[#111318]"
                          >
                            Сбросить (вывести все поля)
                          </button>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {object?.fields.map((field) => {
                          const key = `root:${field.code}`;
                          const selected = dimensions.includes(key);
                          return (
                            <button
                              key={key}
                              type="button"
                              onClick={() =>
                                setDimensions((items) =>
                                  selected ? items.filter((v) => v !== key) : [...items, key],
                                )
                              }
                              className={cn(
                                "inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[12px] transition-colors",
                                selected
                                  ? "border-[#111318] bg-[#111318] text-white"
                                  : "border-[#E4E7EC] bg-white text-[#525866] hover:border-[#CBD0D8] hover:text-[#111318]",
                              )}
                            >
                              {selected && <Check className="size-3" />}
                              {field.label}
                            </button>
                          );
                        })}
                      </div>
                      {object && object.relations.length > 0 && (
                        <div className="max-w-xs pt-1">
                          <FieldSelect
                            value=""
                            object={object}
                            emptyLabel="Добавить поле из связанного раздела..."
                            onChange={(next) => {
                              if (!next) return;
                              setDimensions((items) => (items.includes(next) ? items : [...items, next]));
                            }}
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {/* 3. Filters, Custom Period & Sorting */}
                  <div className="px-5 py-3.5">
                    <button
                      type="button"
                      onClick={() => setShowAdvancedFilters((v) => !v)}
                      className="flex w-full items-center justify-between text-left"
                    >
                      <span className="inline-flex items-center gap-2 text-[12.5px] font-semibold text-[#111318]">
                        <Filter className="size-3.5 text-[#525866]" />
                        Фильтры, даты и сортировка
                        {conditions.filter((c) => c.field).length > 0 && (
                          <span className="rounded-full bg-[#E6F4F2] px-2 py-0.5 text-[11px] font-medium text-[#0F766E] tabular-nums">
                            {conditions.filter((c) => c.field).length}
                          </span>
                        )}
                      </span>
                      <span className="text-[12px] text-[#868C98]">
                        {showAdvancedFilters ? "Скрыть" : "Показать"}
                      </span>
                    </button>

                    {(showAdvancedFilters || periodPreset === "custom") && (
                      <div className="mt-4 space-y-4">
                        {/* Custom Date Period */}
                        {dateFields.length > 0 && (periodPreset === "custom" || compareEnabled) && (
                          <div className="rounded-lg border border-[#EEF0F3] bg-[#FAFBFB] p-3.5">
                            <div className="grid gap-3 md:grid-cols-3">
                              <div className="space-y-1">
                                <Label className="text-[12px] text-[#525866]">Поле даты</Label>
                                <FieldSelect
                                  value={periodField}
                                  object={object}
                                  emptyLabel="Выберите поле даты"
                                  onChange={setPeriodField}
                                />
                              </div>
                              <div className="space-y-1">
                                <Label className="text-[12px] text-[#525866]">Основной период</Label>
                                <div className="grid grid-cols-2 gap-1.5">
                                  <Input
                                    type="date"
                                    className="h-9 bg-white text-[12.5px]"
                                    value={period.start}
                                    onChange={(e) =>
                                      setPeriod((cur) => ({ ...cur, start: e.target.value }))
                                    }
                                  />
                                  <Input
                                    type="date"
                                    className="h-9 bg-white text-[12.5px]"
                                    value={period.end}
                                    onChange={(e) =>
                                      setPeriod((cur) => ({ ...cur, end: e.target.value }))
                                    }
                                  />
                                </div>
                              </div>
                              {compareEnabled && mode === "aggregate" && (
                                <div className="space-y-1">
                                  <Label className="text-[12px] text-[#525866]">
                                    Период сравнения
                                  </Label>
                                  <div className="grid grid-cols-2 gap-1.5">
                                    <Input
                                      type="date"
                                      className="h-9 bg-white text-[12.5px]"
                                      value={period.compareStart}
                                      onChange={(e) =>
                                        setPeriod((cur) => ({ ...cur, compareStart: e.target.value }))
                                      }
                                    />
                                    <Input
                                      type="date"
                                      className="h-9 bg-white text-[12.5px]"
                                      value={period.compareEnd}
                                      onChange={(e) =>
                                        setPeriod((cur) => ({ ...cur, compareEnd: e.target.value }))
                                      }
                                    />
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        )}

                        {/* Filter Conditions */}
                        <div className="space-y-2.5">
                          <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-[#525866]">
                            <span>Отбирать записи, где выполнены</span>
                            <Select
                              value={filterJoin}
                              onValueChange={(v) => setFilterJoin(v as "and" | "or")}
                            >
                              <SelectTrigger className="h-8 w-40 bg-white text-[12.5px]">
                                <SelectValue>
                                  {filterJoin === "and" ? "все условия" : "любое условие"}
                                </SelectValue>
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="and">все условия</SelectItem>
                                <SelectItem value="or">любое условие</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>

                          {conditions.map((condition, index) => {
                            const fieldOptions = optionsForRef(condition.field);
                            const noValue = ["is_empty", "is_not_empty"].includes(condition.operator);
                            return (
                              <div
                                key={index}
                                className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_170px_minmax(0,1fr)_auto]"
                              >
                                <FieldSelect
                                  value={condition.field}
                                  object={object}
                                  emptyLabel="Выберите поле"
                                  onChange={(field) =>
                                    setConditions((items) =>
                                      items.map((item, idx) =>
                                        idx === index
                                          ? {
                                              ...item,
                                              field,
                                              value:
                                                field &&
                                                fieldOptions.some((o) => o.code === item.value)
                                                  ? item.value
                                                  : "",
                                            }
                                          : item,
                                      ),
                                    )
                                  }
                                />
                                <Select
                                  value={condition.operator}
                                  disabled={!condition.field}
                                  onValueChange={(v) =>
                                    setConditions((items) =>
                                      items.map((item, idx) =>
                                        idx === index ? { ...item, operator: String(v) } : item,
                                      ),
                                    )
                                  }
                                >
                                  <SelectTrigger className="h-9 bg-white text-[13px]">
                                    <SelectValue>{operatorLabels[condition.operator]}</SelectValue>
                                  </SelectTrigger>
                                  <SelectContent>
                                    {Object.keys(operatorLabels).map((op) => (
                                      <SelectItem key={op} value={op}>
                                        {operatorLabels[op]}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                                {noValue ? (
                                  <div />
                                ) : fieldOptions.length > 0 ? (
                                  <Select
                                    value={condition.value}
                                    onValueChange={(v) =>
                                      setConditions((items) =>
                                        items.map((item, idx) =>
                                          idx === index ? { ...item, value: String(v) } : item,
                                        ),
                                      )
                                    }
                                  >
                                    <SelectTrigger className="h-9 bg-white text-[13px]">
                                      <SelectValue>
                                        {fieldOptions.find((o) => o.code === condition.value)
                                          ?.label || "Выберите значение"}
                                      </SelectValue>
                                    </SelectTrigger>
                                    <SelectContent>
                                      {fieldOptions.map((o) => (
                                        <SelectItem key={o.code} value={o.code}>
                                          {o.label}
                                        </SelectItem>
                                      ))}
                                    </SelectContent>
                                  </Select>
                                ) : (
                                  <Input
                                    className="h-9 bg-white text-[13px]"
                                    value={condition.value}
                                    disabled={!condition.field}
                                    onChange={(e) =>
                                      setConditions((items) =>
                                        items.map((item, idx) =>
                                          idx === index ? { ...item, value: e.target.value } : item,
                                        ),
                                      )
                                    }
                                    placeholder="Значение"
                                  />
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setConditions((items) => items.filter((_, idx) => idx !== index))
                                  }
                                  aria-label="Удалить условие"
                                  className="flex size-9 items-center justify-center rounded-md text-[#868C98] hover:bg-[#F6F7F8] hover:text-[#B42318]"
                                >
                                  <Trash2 className="size-3.5" />
                                </button>
                              </div>
                            );
                          })}

                          <button
                            type="button"
                            disabled={conditions.length >= 8}
                            onClick={() =>
                              setConditions((items) => [
                                ...items,
                                { field: "", operator: "eq", value: "" },
                              ])
                            }
                            className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#0F766E] hover:underline disabled:opacity-40"
                          >
                            <Plus className="size-3.5" />
                            Добавить фильтр
                          </button>
                        </div>

                        {/* Sort */}
                        <div className="flex flex-wrap items-center gap-2 border-t border-[#EEF0F3] pt-3">
                          <span className="text-[12.5px] font-medium text-[#525866]">Сортировка:</span>
                          <Select
                            value={sortField || "__none__"}
                            onValueChange={(v) => setSortField(v === "__none__" ? "" : String(v))}
                          >
                            <SelectTrigger className="h-8 w-56 bg-white text-[12.5px]">
                              <SelectValue>
                                {sortOptions.find((o) => o.value === sortField)?.label ||
                                  "Без сортировки"}
                              </SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="__none__">Без сортировки</SelectItem>
                              {sortOptions.map((o) => (
                                <SelectItem key={o.value} value={o.value}>
                                  {o.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <Select
                            value={sortDirection}
                            disabled={!sortField}
                            onValueChange={(v) => setSortDirection(v as "asc" | "desc")}
                          >
                            <SelectTrigger className="h-8 w-36 bg-white text-[12.5px]">
                              <SelectValue>
                                {sortDirection === "asc" ? "По возрастанию" : "По убыванию"}
                              </SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="asc">По возрастанию</SelectItem>
                              <SelectItem value="desc">По убыванию</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Run Footer Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#EEF0F3] bg-[#FAFBFB] px-5 py-3">
                <p className="min-w-0 truncate text-[12.5px] text-[#525866]" title={humanSummary}>
                  {humanSummary}
                </p>
                <button
                  type="button"
                  disabled={busy || !root || (mode === "aggregate" && !measures.length)}
                  onClick={run}
                  className="inline-flex h-[34px] shrink-0 items-center gap-1.5 rounded-lg bg-[#0F766E] px-4 text-[13px] font-medium text-white transition-colors hover:bg-[#0D625B] disabled:opacity-50"
                >
                  {busy ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Play className="size-3.5 fill-current" />
                  )}
                  Построить отчёт
                </button>
              </div>
            </section>

            {/* Result Panel */}
            <section className="overflow-hidden rounded-[10px] border border-[#E4E7EC] bg-white">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EEF0F3] px-5 py-3">
                <div>
                  <h3
                    className="text-[14px] font-semibold tracking-[-0.01em] text-[#111318]"
                    style={{ fontFamily: "var(--font-heading)" }}
                  >
                    Результат
                  </h3>
                  <p className="text-[12px] text-[#868C98] tabular-nums">
                    {job?.kind === "query" && !terminalStatuses.has(job.status)
                      ? `Формирование отчёта · ${job.progress}%`
                      : result
                        ? `Учтено записей: ${result.sourceRows.toLocaleString("ru-RU")} · ${new Date(
                            result.generatedAt,
                          ).toLocaleString("ru-RU")}${
                            result.truncated
                              ? ` · показаны первые ${
                                  mode === "list"
                                    ? catalog.limits.listResultRows
                                    : catalog.limits.resultRows
                                } строк`
                              : ""
                          }`
                        : "Выберите параметры выше и нажмите «Построить отчёт»"}
                  </p>
                </div>

                {result && result.rows.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    {!metricRow && (
                      <div className="relative">
                        <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[#868C98]" />
                        <input
                          type="text"
                          value={resultSearch}
                          onChange={(e) => setResultSearch(e.target.value)}
                          placeholder="Фильтр по строкам..."
                          className="h-8 w-44 rounded-md border border-[#E4E7EC] bg-[#FAFBFB] pl-8 pr-2.5 text-[12px] text-[#111318] placeholder:text-[#868C98] focus:border-[#111318] focus:bg-white focus:outline-none"
                        />
                      </div>
                    )}

                    {canShowChart && (
                      <div className="inline-flex rounded-lg bg-[#ECEEF2] p-[2px]">
                        {(
                          [
                            { id: "both", label: "Всё" },
                            { id: "chart", label: "График" },
                            { id: "table", label: "Таблица" },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setResultView(opt.id)}
                            className={cn(
                              "rounded-[5px] px-2.5 py-1 text-[12px] font-medium transition-colors",
                              resultView === opt.id
                                ? "bg-white text-[#111318] shadow-[0_1px_2px_rgba(17,19,24,0.06)]"
                                : "text-[#525866] hover:text-[#111318]",
                            )}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Result Body */}
              {job?.kind === "query" && !terminalStatuses.has(job.status) ? (
                <div className="space-y-3 py-14 text-center">
                  <Loader2 className="mx-auto size-6 animate-spin text-[#0F766E]" />
                  <p className="text-[13.5px] font-medium text-[#111318]">Собираем данные...</p>
                  <div className="mx-auto h-1.5 max-w-sm overflow-hidden rounded-full bg-[#ECEEF2]">
                    <div
                      className="h-full bg-[#0F766E] transition-all"
                      style={{ width: `${job.progress}%` }}
                    />
                  </div>
                </div>
              ) : !result ? (
                <div className="px-6 py-14 text-center">
                  <div className="mx-auto mb-3 flex size-10 items-center justify-center rounded-lg bg-[#F0F2F5] text-[#525866]">
                    <BarChart3 className="size-5" />
                  </div>
                  <p className="text-[14px] font-medium text-[#111318]">Отчёт ещё не построен</p>
                  <p className="mx-auto mt-1 max-w-md text-[12.5px] text-[#868C98]">
                    Выберите источник данных и показатели в конструкторе выше или откройте один из
                    примеров в левой колонке.
                  </p>
                </div>
              ) : result.rows.length === 0 ? (
                <div className="px-6 py-14 text-center">
                  <p className="text-[14px] font-medium text-[#111318]">По выбранным условиям данных нет</p>
                  <p className="mt-1 text-[12.5px] text-[#868C98]">
                    Попробуйте расширить период или убрать часть фильтров.
                  </p>
                </div>
              ) : (
                <div>
                  {/* Single Summary KPI Strip */}
                  {metricRow && (
                    <div
                      className={cn(
                        "grid divide-y divide-[#EEF0F3] sm:divide-x sm:divide-y-0",
                        columns.length === 1
                          ? "grid-cols-1"
                          : columns.length === 2
                            ? "grid-cols-1 sm:grid-cols-2"
                            : columns.length === 3
                              ? "grid-cols-1 sm:grid-cols-3"
                              : "grid-cols-2 lg:grid-cols-4",
                      )}
                    >
                      {columns.map((col, idx) => {
                        const compareRow = result.comparison?.rows?.[0];
                        const delta = compareRow
                          ? formatDeltaPct(metricRow[col.key], compareRow[col.key])
                          : null;
                        return (
                          <div key={`${col.key}-${idx}`} className="px-5 py-5">
                            <p className="text-[12px] font-medium text-[#525866]">{col.label}</p>
                            <p
                              className="mt-1.5 truncate text-[24px] font-semibold tracking-[-0.025em] text-[#111318] tabular-nums"
                              style={{ fontFamily: "var(--font-heading)" }}
                            >
                              {formatResultValue(metricRow[col.key], col.dataType, timeZone)}
                            </p>
                            {compareRow && (
                              <p className="mt-1 text-[12px] text-[#868C98] tabular-nums">
                                {delta && (
                                  <span
                                    className={cn(
                                      "mr-1.5 font-medium",
                                      delta.tone === "positive" && "text-[#0F766E]",
                                      delta.tone === "negative" && "text-[#B42318]",
                                    )}
                                  >
                                    {delta.text}
                                  </span>
                                )}
                                <span>
                                  ранее:{" "}
                                  {formatResultValue(compareRow[col.key], col.dataType, timeZone)}
                                </span>
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Horizontal Bar Chart for Grouped Aggregates */}
                  {canShowChart &&
                    (resultView === "both" || resultView === "chart") &&
                    activeChartMeasure &&
                    dimensionColumn && (
                      <div className="border-b border-[#EEF0F3] px-5 py-4">
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[12.5px] font-medium text-[#525866]">
                            Распределение по показателю: <strong className="text-[#111318]">{activeChartMeasure.label}</strong>
                          </span>
                          {numericColumns.length > 1 && (
                            <div className="flex flex-wrap gap-1">
                              {numericColumns.map((col) => (
                                <button
                                  key={col.key}
                                  type="button"
                                  onClick={() => setChartMeasureKey(col.key)}
                                  className={cn(
                                    "rounded-md px-2 py-0.5 text-[11.5px] font-medium transition-colors",
                                    activeChartMeasure.key === col.key
                                      ? "bg-[#E6F4F2] text-[#0F766E]"
                                      : "text-[#868C98] hover:text-[#111318]",
                                  )}
                                >
                                  {col.label}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                        {(() => {
                          const chartRows = displayedRows.slice(0, 12);
                          const maxVal = Math.max(
                            1,
                            ...chartRows.map((r) => Math.abs(Number(r[activeChartMeasure.key]) || 0)),
                          );
                          const sumVal = chartRows.reduce(
                            (acc, r) => acc + Math.max(0, Number(r[activeChartMeasure.key]) || 0),
                            0,
                          );
                          return (
                            <div className="space-y-2.5">
                              {chartRows.map((row, idx) => {
                                const val = Number(row[activeChartMeasure.key]) || 0;
                                const widthPct = Math.max(1.5, (Math.abs(val) / maxVal) * 100);
                                const share = sumVal > 0 ? Math.round((Math.max(0, val) / sumVal) * 100) : 0;
                                const rawLabel = formatResultValue(
                                  row[dimensionColumn.key],
                                  dimensionColumn.dataType,
                                  timeZone,
                                );
                                const label = rawLabel === "—" ? "Не указано" : rawLabel;
                                return (
                                  <div
                                    key={idx}
                                    className="grid grid-cols-[minmax(120px,220px)_minmax(0,1fr)_120px] items-center gap-3 text-[12.5px]"
                                  >
                                    <span className="truncate font-medium text-[#111318]" title={label}>
                                      {label}
                                    </span>
                                    <div className="h-2.5 w-full overflow-hidden rounded-[3px] bg-[#EEF0F3]">
                                      <div
                                        className="h-full rounded-[3px] bg-[#0F766E] transition-all"
                                        style={{ width: `${widthPct}%` }}
                                      />
                                    </div>
                                    <span className="text-right font-medium text-[#111318] tabular-nums">
                                      {formatResultValue(val, activeChartMeasure.dataType, timeZone)}
                                      <span className="ml-1.5 text-[11px] font-normal text-[#868C98]">
                                        {share}%
                                      </span>
                                    </span>
                                  </div>
                                );
                              })}
                              {displayedRows.length > 12 && (
                                <p className="pt-1 text-[11.5px] text-[#868C98]">
                                  На графике показаны первые 12 строк. Полный список доступен в таблице ниже.
                                </p>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    )}

                  {/* Data Table */}
                  {!metricRow && (resultView === "both" || resultView === "table" || !canShowChart) && (
                    <div className="w-full overflow-x-auto">
                      <table className="w-full min-w-[540px] border-collapse text-[13px]">
                        <thead>
                          <tr className="border-b border-[#EEF0F3] bg-[#FAFBFB] text-[11.5px] font-medium text-[#868C98]">
                            {columns.map((col, idx) => {
                              const isNum =
                                numericDataTypes.has(col.dataType || "") ||
                                col.key.startsWith("measure_");
                              const sorted = tableSort?.key === col.key;
                              return (
                                <th
                                  key={`${col.key}-${idx}`}
                                  className={cn(
                                    "whitespace-nowrap px-4 py-2.5 font-medium",
                                    isNum ? "text-right" : "text-left",
                                  )}
                                >
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setTableSort((cur) =>
                                        cur?.key === col.key
                                          ? { key: col.key, dir: cur.dir === "asc" ? "desc" : "asc" }
                                          : { key: col.key, dir: isNum ? "desc" : "asc" },
                                      )
                                    }
                                    className={cn(
                                      "inline-flex items-center gap-1 hover:text-[#111318]",
                                      sorted && "text-[#111318]",
                                    )}
                                  >
                                    <span>{col.label}</span>
                                    {sorted &&
                                      (tableSort.dir === "asc" ? (
                                        <ArrowUp className="size-3" />
                                      ) : (
                                        <ArrowDown className="size-3" />
                                      ))}
                                  </button>
                                </th>
                              );
                            })}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EEF0F3]">
                          {displayedRows.map((row, rIdx) => (
                            <tr key={rIdx} className="transition-colors hover:bg-[#F9FAFB]">
                              {columns.map((col) => {
                                const isNum =
                                  numericDataTypes.has(col.dataType || "") ||
                                  col.key.startsWith("measure_");
                                return (
                                  <td
                                    key={col.key}
                                    className={cn(
                                      "px-4 py-2.5 text-[#111318]",
                                      isNum && "text-right font-medium tabular-nums",
                                    )}
                                  >
                                    {formatResultValue(row[col.key], col.dataType, timeZone)}
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                        {totalsRow && (
                          <tfoot>
                            <tr className="border-t border-[#E4E7EC] bg-[#FAFBFB] font-semibold text-[#111318]">
                              {columns.map((col, idx) => {
                                const isNum =
                                  numericDataTypes.has(col.dataType || "") ||
                                  col.key.startsWith("measure_");
                                return (
                                  <td
                                    key={col.key}
                                    className={cn(
                                      "px-4 py-2.5",
                                      isNum && "text-right tabular-nums",
                                    )}
                                  >
                                    {idx === 0 && totalsRow[col.key] === null
                                      ? "Итого"
                                      : totalsRow[col.key] !== null
                                        ? formatResultValue(totalsRow[col.key], col.dataType, timeZone)
                                        : ""}
                                  </td>
                                );
                              })}
                            </tr>
                          </tfoot>
                        )}
                      </table>
                    </div>
                  )}

      {/* Inline delta comparison for grouped reports */}
                  {result.comparison && !metricRow && (() => {
                    const dimCols = columns.filter((col) => !col.key.startsWith("measure_"));
                    const measureCols = columns.filter((col) => col.key.startsWith("measure_"));
                    const primaryMeasure = measureCols[0];
                    if (!primaryMeasure) return null;
                    const rowKey = (r: Record<string, unknown>) =>
                      dimCols.map((c) => String(r[c.key] ?? "")).join("||");
                    const prevMap = new Map(
                      result.comparison.rows.map((r) => [rowKey(r), r]),
                    );
                    return (
                      <div className="border-t border-[#E4E7EC] px-5 py-4">
                        <p className="mb-2.5 text-[12.5px] font-semibold text-[#111318]">
                          Сравнение с прошлым периодом · записей в прошлом периоде:{" "}
                          <span className="tabular-nums">
                            {result.comparison.sourceRows.toLocaleString("ru-RU")}
                          </span>
                        </p>
                        <div className="overflow-x-auto rounded-lg border border-[#EEF0F3]">
                          <table className="w-full min-w-[540px] border-collapse text-[13px]">
                            <thead>
                              <tr className="border-b border-[#EEF0F3] bg-[#FAFBFB] text-[11.5px] font-medium text-[#868C98]">
                                {dimCols.map((col) => (
                                  <th key={col.key} className="whitespace-nowrap px-4 py-2 text-left font-medium">
                                    {col.label}
                                  </th>
                                ))}
                                <th className="whitespace-nowrap px-4 py-2 text-right font-medium">
                                  Текущий ({primaryMeasure.label})
                                </th>
                                <th className="whitespace-nowrap px-4 py-2 text-right font-medium">
                                  Было
                                </th>
                                <th className="whitespace-nowrap px-4 py-2 text-right font-medium">
                                  Изменение
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#EEF0F3]">
                              {displayedRows.map((row, idx) => {
                                const prev = prevMap.get(rowKey(row));
                                const currVal = row[primaryMeasure.key];
                                const prevVal = prev ? prev[primaryMeasure.key] : 0;
                                const delta = formatDeltaPct(currVal, prevVal);
                                return (
                                  <tr key={idx}>
                                    {dimCols.map((col) => (
                                      <td key={col.key} className="px-4 py-2 text-[#111318]">
                                        {formatResultValue(row[col.key], col.dataType, timeZone)}
                                      </td>
                                    ))}
                                    <td className="px-4 py-2 text-right font-medium tabular-nums text-[#111318]">
                                      {formatResultValue(currVal, primaryMeasure.dataType, timeZone)}
                                    </td>
                                    <td className="px-4 py-2 text-right tabular-nums text-[#525866]">
                                      {formatResultValue(prevVal, primaryMeasure.dataType, timeZone)}
                                    </td>
                                    <td
                                      className={cn(
                                        "px-4 py-2 text-right font-medium tabular-nums",
                                        delta?.tone === "positive" && "text-[#0F766E]",
                                        delta?.tone === "negative" && "text-[#B42318]",
                                        (!delta || delta.tone === "neutral") && "text-[#868C98]",
                                      )}
                                    >
                                      {delta ? delta.text : "—"}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* TAB 2: READY FILES */}
      {mainTab === "files" && (
        <section className="rounded-[10px] border border-[#E4E7EC] bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EEF0F3] px-5 py-4">
            <div>
              <h2
                className="text-[15px] font-semibold text-[#111318]"
                style={{ fontFamily: "var(--font-heading)" }}
              >
                Готовые файлы
              </h2>
              <p className="mt-0.5 text-[12.5px] text-[#868C98]">
                Сформированные выгрузки хранятся в вашем личном разделе и доступны для скачивания.
              </p>
            </div>
            <div className="flex items-center gap-2.5 text-[12.5px] text-[#525866]">
              <span>Хранение файлов:</span>
              {canManage ? (
                <Select
                  value={String(retentionDays)}
                  onValueChange={(v) => void updateRetention(Number(v))}
                >
                  <SelectTrigger className="h-8 w-32 bg-white text-[12.5px]">
                    <SelectValue>
                      {retentionDays === 1 ? "1 день" : `${retentionDays} дней`}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="1">1 день</SelectItem>
                    <SelectItem value="7">7 дней</SelectItem>
                    <SelectItem value="30">30 дней</SelectItem>
                  </SelectContent>
                </Select>
              ) : (
                <strong className="font-medium text-[#111318]">
                  {retentionDays === 1 ? "1 день" : `${retentionDays} дней`}
                </strong>
              )}
            </div>
          </div>

          {exports.length === 0 ? (
            <div className="py-14 text-center text-[13px] text-[#868C98]">
              Выгруженных файлов пока нет. Нажмите «Экспорт» в конструкторе отчётов.
            </div>
          ) : (
            <div className="divide-y divide-[#EEF0F3]">
              {exports.map((item) => {
                const active = !terminalStatuses.has(item.status);
                const statusText = item.expired
                  ? "Срок хранения истёк"
                  : item.status === "completed"
                    ? `Готов · ${Math.max(1, Math.ceil((item.fileSize || 0) / 1024))} КБ${
                        item.expiresAt
                          ? ` · до ${new Date(item.expiresAt).toLocaleDateString("ru-RU")}`
                          : ""
                      }`
                    : item.status === "failed"
                      ? "Не удалось сформировать"
                      : item.status === "cancelled"
                        ? "Отменён"
                        : `Формирование · ${item.progress}%`;

                return (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5"
                  >
                    <div className="min-w-48 flex-1">
                      <p className="truncate text-[13.5px] font-medium text-[#111318]">
                        {item.fileName || `Отчёт (${(item.format || "xlsx").toUpperCase()})`}
                      </p>
                      <p className="mt-0.5 text-[12px] text-[#868C98] tabular-nums">{statusText}</p>
                      {active && (
                        <div className="mt-2 h-1.5 max-w-xs overflow-hidden rounded-full bg-[#ECEEF2]">
                          <div
                            className="h-full bg-[#0F766E] transition-all"
                            style={{ width: `${item.progress}%` }}
                          />
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {item.downloadReady ? (
                        <>
                          <button
                            type="button"
                            onClick={() => void downloadExport(item.id)}
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#111318] px-3 text-[12.5px] font-medium text-white hover:bg-[#232732]"
                          >
                            <Download className="size-3.5" />
                            Скачать
                          </button>
                          <button
                            type="button"
                            onClick={() => void copyDownloadLink(item.id)}
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E4E7EC] bg-white px-3 text-[12.5px] font-medium text-[#525866] hover:border-[#CBD0D8] hover:text-[#111318]"
                          >
                            <Copy className="size-3.5" />
                            Ссылка
                          </button>
                          <button
                            type="button"
                            onClick={() => void revokeDownloadLinks(item.id)}
                            title="Отозвать временные ссылки"
                            className="inline-flex size-8 items-center justify-center rounded-lg border border-[#E4E7EC] bg-white text-[#868C98] hover:border-[#CBD0D8] hover:text-[#B42318]"
                          >
                            <X className="size-3.5" />
                          </button>
                        </>
                      ) : active ? (
                        <button
                          type="button"
                          onClick={() => void cancelJob(item.id)}
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E4E7EC] bg-white px-3 text-[12.5px] font-medium text-[#525866] hover:text-[#B42318]"
                        >
                          Отменить
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB 3: SCHEDULES */}
      {mainTab === "schedules" && canManage && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          <section className="rounded-[10px] border border-[#E4E7EC] bg-white xl:col-span-5">
            <div className="border-b border-[#EEF0F3] px-5 py-3.5">
              <h2
                className="text-[14px] font-semibold text-[#111318]"
                style={{ fontFamily: "var(--font-heading)" }}
              >
                {scheduleForm.id ? "Редактировать расписание" : "Новое расписание"}
              </h2>
              <p className="mt-0.5 text-[12px] text-[#868C98]">
                Часовой пояс клиники: {formatTimeZoneRu(clinicTimeZone)}
              </p>
            </div>

            {saved.length === 0 ? (
              <div className="p-6 text-center">
                <p className="text-[13px] text-[#525866]">
                  Чтобы настроить регулярную выгрузку, сначала сохраните хотя бы один отчёт в конструкторе.
                </p>
                <button
                  type="button"
                  onClick={() => setMainTab("builder")}
                  className="mt-3 inline-flex h-8 items-center rounded-lg bg-[#111318] px-3.5 text-[12.5px] font-medium text-white hover:bg-[#232732]"
                >
                  Перейти в конструктор
                </button>
              </div>
            ) : (
              <div className="space-y-4 p-5">
                <div className="space-y-1.5">
                  <Label className="text-[12.5px] text-[#525866]">Сохранённый отчёт</Label>
                  <Select
                    value={scheduleForm.savedReportId}
                    onValueChange={(value) =>
                      setScheduleForm((cur) => ({
                        ...cur,
                        savedReportId: String(value),
                        recipientMembershipIds: [],
                      }))
                    }
                  >
                    <SelectTrigger className="h-9 bg-white text-[13px]">
                      <SelectValue>
                        {saved.find((s) => s.id === scheduleForm.savedReportId)?.name ||
                          "Выберите отчёт"}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {saved.map((item) => (
                        <SelectItem key={item.id} value={item.id}>
                          {item.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="schedule-name" className="text-[12.5px] text-[#525866]">
                    Название расписания
                  </Label>
                  <Input
                    id="schedule-name"
                    className="h-9 bg-white text-[13px]"
                    value={scheduleForm.name}
                    onChange={(e) => setScheduleForm((cur) => ({ ...cur, name: e.target.value }))}
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-[12.5px] text-[#525866]">Формат файла</Label>
                    <Select
                      value={scheduleForm.format}
                      onValueChange={(v) =>
                        setScheduleForm((cur) => ({ ...cur, format: v as ScheduleForm["format"] }))
                      }
                    >
                      <SelectTrigger className="h-9 bg-white text-[13px]">
                        <SelectValue>
                          {scheduleForm.format === "xlsx"
                            ? "Excel (.xlsx)"
                            : scheduleForm.format.toUpperCase()}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="xlsx">Excel (.xlsx)</SelectItem>
                        <SelectItem value="csv">CSV</SelectItem>
                        <SelectItem value="pdf">PDF</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="schedule-time" className="text-[12.5px] text-[#525866]">
                      Время запуска
                    </Label>
                    <Input
                      id="schedule-time"
                      type="time"
                      className="h-9 bg-white text-[13px]"
                      value={scheduleForm.localTime}
                      onChange={(e) =>
                        setScheduleForm((cur) => ({ ...cur, localTime: e.target.value }))
                      }
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label className="text-[12.5px] text-[#525866]">Периодичность</Label>
                  <Select
                    value={scheduleForm.cadence}
                    onValueChange={(v) =>
                      setScheduleForm((cur) => ({ ...cur, cadence: v as ScheduleForm["cadence"] }))
                    }
                  >
                    <SelectTrigger className="h-9 bg-white text-[13px]">
                      <SelectValue>
                        {scheduleForm.cadence === "daily"
                          ? "Каждый день"
                          : scheduleForm.cadence === "weekly"
                            ? "Каждую неделю"
                            : "Каждый месяц"}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="daily">Каждый день</SelectItem>
                      <SelectItem value="weekly">Каждую неделю</SelectItem>
                      <SelectItem value="monthly">Каждый месяц</SelectItem>
                    </SelectContent>
                  </Select>

                  {scheduleForm.cadence === "weekly" && (
                    <Select
                      value={String(scheduleForm.weekday)}
                      onValueChange={(v) =>
                        setScheduleForm((cur) => ({ ...cur, weekday: Number(v) }))
                      }
                    >
                      <SelectTrigger className="h-9 bg-white text-[13px]">
                        <SelectValue>
                          {
                            [
                              "Понедельник",
                              "Вторник",
                              "Среда",
                              "Четверг",
                              "Пятница",
                              "Суббота",
                              "Воскресенье",
                            ][scheduleForm.weekday - 1]
                          }
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {[
                          "Понедельник",
                          "Вторник",
                          "Среда",
                          "Четверг",
                          "Пятница",
                          "Суббота",
                          "Воскресенье",
                        ].map((label, idx) => (
                          <SelectItem key={label} value={String(idx + 1)}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}

                  {scheduleForm.cadence === "monthly" && (
                    <Input
                      type="number"
                      min={1}
                      max={28}
                      className="h-9 bg-white text-[13px]"
                      value={scheduleForm.monthday}
                      onChange={(e) =>
                        setScheduleForm((cur) => ({ ...cur, monthday: Number(e.target.value) }))
                      }
                    />
                  )}
                </div>

                <fieldset className="space-y-2">
                  <legend className="text-[12.5px] font-medium text-[#525866]">Получатели</legend>
                  {scheduleRecipients.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-[#E4E7EC] p-3 text-[12px] text-[#868C98]">
                      Нет сотрудников с полным доступом ко всем полям этого отчёта.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {scheduleRecipients.map((recipient) => (
                        <label
                          key={recipient.id}
                          className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-[#EEF0F3] px-3 py-2 text-[13px] hover:bg-[#FAFBFB]"
                        >
                          <input
                            type="checkbox"
                            checked={scheduleForm.recipientMembershipIds.includes(recipient.id)}
                            onChange={(e) =>
                              setScheduleForm((cur) => ({
                                ...cur,
                                recipientMembershipIds: e.target.checked
                                  ? [...cur.recipientMembershipIds, recipient.id]
                                  : cur.recipientMembershipIds.filter((id) => id !== recipient.id),
                              }))
                            }
                          />
                          <span className="truncate font-medium text-[#111318]">{recipient.name}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </fieldset>

                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    disabled={
                      scheduleBusy ||
                      !scheduleForm.savedReportId ||
                      !scheduleForm.name.trim() ||
                      !scheduleForm.recipientMembershipIds.length
                    }
                    onClick={() => void saveSchedule()}
                    className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#111318] px-4 text-[13px] font-medium text-white hover:bg-[#232732] disabled:opacity-40"
                  >
                    {scheduleBusy && <Loader2 className="size-3.5 animate-spin" />}
                    {scheduleForm.id ? "Сохранить изменения" : "Создать расписание"}
                  </button>
                  {scheduleForm.id && (
                    <button
                      type="button"
                      onClick={() => setScheduleForm((cur) => ({ ...cur, id: "" }))}
                      className="inline-flex h-9 items-center rounded-lg border border-[#E4E7EC] bg-white px-3 text-[13px] text-[#525866] hover:text-[#111318]"
                    >
                      Отмена
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>

          <section className="rounded-[10px] border border-[#E4E7EC] bg-white xl:col-span-7">
            <div className="border-b border-[#EEF0F3] px-5 py-3.5">
              <h2
                className="text-[14px] font-semibold text-[#111318]"
                style={{ fontFamily: "var(--font-heading)" }}
              >
                Активные и прошлые расписания
              </h2>
            </div>
            {schedules.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-14 text-center">
                <CalendarClock className="mb-2.5 size-5 text-[#868C98]" />
                <p className="text-[13.5px] font-medium text-[#111318]">Расписаний пока нет</p>
                <p className="mt-1 text-[12.5px] text-[#868C98]">
                  Настройте автоматическую выгрузку отчёта слева.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#EEF0F3]">
                {schedules.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-start justify-between gap-3 px-5 py-3.5 hover:bg-[#FAFBFB]"
                  >
                    <button
                      type="button"
                      onClick={() => editSchedule(item)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className={cn(
                            "size-1.5 rounded-full",
                            item.status === "active"
                              ? "bg-[#0F766E]"
                              : item.status === "blocked"
                                ? "bg-[#B42318]"
                                : "bg-[#98A2B3]",
                          )}
                        />
                        <span className="truncate text-[13.5px] font-medium text-[#111318]">
                          {item.name}
                        </span>
                      </div>
                      <p className="mt-1 text-[12px] text-[#525866]">
                        {item.reportName} ·{" "}
                        {item.format === "xlsx" ? "Excel" : item.format.toUpperCase()} ·{" "}
                        {item.recipients.length} получат.
                      </p>
                      <p className="mt-0.5 text-[11.5px] text-[#868C98] tabular-nums">
                        {item.status === "active" && item.nextRunAt
                          ? `Следующий запуск: ${new Date(item.nextRunAt).toLocaleString("ru-RU", {
                              timeZone: item.timeZone,
                            })}`
                          : item.status === "blocked"
                            ? "Остановлено политикой доступа"
                            : "Отключено"}
                      </p>
                    </button>
                    {item.status !== "deactivated" && (
                      <button
                        type="button"
                        onClick={() => void deactivateSchedule(item.id)}
                        aria-label={`Отключить расписание ${item.name}`}
                        className="flex size-8 items-center justify-center rounded-md text-[#868C98] hover:bg-white hover:text-[#B42318]"
                      >
                        <X className="size-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Save Report Dialog */}
      <Dialog open={saveOpen} onOpenChange={setSaveOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{activeId ? "Сохранить отчёт" : "Новый сохранённый отчёт"}</DialogTitle>
            <DialogDescription>
              Отчёт появится в левой библиотеке и будет запускаться в один клик.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="report-name">Название</Label>
              <Input
                id="report-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoFocus
              />
            </div>
            <div className="space-y-1.5">
              <Label>Кому доступен</Label>
              <Select
                value={visibility}
                onValueChange={(v) => setVisibility(v as "personal" | "shared")}
              >
                <SelectTrigger>
                  <SelectValue>
                    {visibility === "shared"
                      ? "Всей клинике (с учётом прав доступа)"
                      : "Только мне"}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="personal">Только мне</SelectItem>
                  {canManage && (
                    <SelectItem value="shared">Всей клинике (с учётом прав доступа)</SelectItem>
                  )}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter className="gap-2 sm:justify-between">
            {activeId ? (
              <button
                type="button"
                disabled={busy || !name.trim()}
                onClick={() => void save(true)}
                className="inline-flex h-9 items-center rounded-lg border border-[#E4E7EC] bg-white px-3 text-[13px] font-medium text-[#525866] hover:text-[#111318]"
              >
                Сохранить как копию
              </button>
            ) : (
              <div />
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setSaveOpen(false)}
                className="inline-flex h-9 items-center rounded-lg border border-[#E4E7EC] bg-white px-3.5 text-[13px] font-medium text-[#525866] hover:text-[#111318]"
              >
                Отмена
              </button>
              <button
                type="button"
                disabled={busy || !name.trim()}
                onClick={() => void save(false)}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#111318] px-4 text-[13px] font-medium text-white hover:bg-[#232732] disabled:opacity-50"
              >
                {busy && <Loader2 className="size-3.5 animate-spin" />}
                Сохранить
              </button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={pendingConfirm !== null}
        onOpenChange={(open) => {
          if (!open) setPendingConfirm(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pendingConfirm?.title}</AlertDialogTitle>
            <AlertDialogDescription>{pendingConfirm?.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                const action = pendingConfirm?.onConfirm;
                setPendingConfirm(null);
                if (action) void action();
              }}
            >
              {pendingConfirm?.confirmLabel || "Подтвердить"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
