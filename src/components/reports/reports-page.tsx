import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BarChart3,
  CalendarClock,
  Database,
  Download,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  LineChart,
  Loader2,
  MoreHorizontal,
  Play,
  Plus,
  Save,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { AnalyticsOverview } from "./analytics-overview";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type {
  Catalog,
  Dsl,
  FilterCondition,
  Measure,
  Ref,
  ReportJob,
  ReportResult,
  SavedReport,
  DrillDownRequest,
} from "./builder/types";
import { FieldPalette } from "./builder/field-palette";
import { DropZones } from "./builder/drop-zones";
import { getFieldLabel } from "./builder/builder-utils";
import { FilterBar } from "./builder/filter-bar";
import { PivotGrid } from "./builder/pivot-grid";
import { DrillDownDrawer } from "./builder/drill-down-drawer";
import { type DatePresetCode, calculateDateRange } from "./builder/date-presets";
import { CLINIC_REPORT_TEMPLATES, type ReportTemplate } from "./builder/report-templates";
import { ReportsGallery } from "./gallery/reports-gallery";
import { ReportViewer } from "./gallery/report-viewer";
import type { ReportCardDefinition } from "./gallery/reports-catalog-data";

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

const terminalStatuses = new Set(["completed", "failed", "cancelled"]);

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

function ExportRow({
  item,
  cancel,
  download,
  copyLink,
  revokeLinks,
}: {
  item: ReportJob;
  cancel: (id: string) => void;
  download: (id: string) => void;
  copyLink: (id: string) => void;
  revokeLinks: (id: string) => void;
}) {
  const active = !terminalStatuses.has(item.status);
  const status = item.expired
    ? "Срок хранения истёк"
    : item.status === "completed"
    ? `Готов · ${Math.max(1, Math.ceil((item.fileSize || 0) / 1024))} КБ${
        item.expiresAt ? ` · до ${new Date(item.expiresAt).toLocaleDateString("ru-RU")}` : ""
      }`
    : item.status === "failed"
    ? "Не удалось сформировать"
    : item.status === "cancelled"
    ? "Отменён"
    : `Формирование · ${item.progress}%`;

  return (
    <div className="flex flex-wrap items-center gap-2.5 rounded-md border px-3 py-2 text-xs">
      <div className="min-w-40 flex-1">
        <p className="truncate font-medium">{item.fileName || `${item.format?.toUpperCase()} отчёт`}</p>
        <p className="text-[11px] text-muted-foreground">{status}</p>
        {active && (
          <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted">
            <div className="h-full bg-primary transition-all" style={{ width: `${item.progress}%` }} />
          </div>
        )}
      </div>
      {item.downloadReady ? (
        <div className="flex flex-wrap gap-1">
          <Button size="sm" className="h-7 text-xs" onClick={() => download(item.id)}>
            <Download className="size-3.5 mr-1" />
            Скачать
          </Button>
          <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => copyLink(item.id)}>
            Копировать ссылку
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            className="size-7"
            aria-label="Отозвать временные ссылки"
            onClick={() => revokeLinks(item.id)}
          >
            <X className="size-3.5" />
          </Button>
        </div>
      ) : active ? (
        <Button
          size="icon-sm"
          variant="ghost"
          className="size-7"
          aria-label="Отменить формирование файла"
          onClick={() => cancel(item.id)}
        >
          <X className="size-3.5" />
        </Button>
      ) : null}
    </div>
  );
}

export function ReportsPage({ canManage }: { canManage: boolean }) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [saved, setSaved] = useState<SavedReport[]>([]);
  const [exports, setExports] = useState<ReportJob[]>([]);
  const [schedules, setSchedules] = useState<ReportSchedule[]>([]);
  const [clinicTimeZone, setClinicTimeZone] = useState("Europe/Moscow");
  const [scheduleRecipients, setScheduleRecipients] = useState<ScheduleRecipient[]>([]);
  const [retentionDays, setRetentionDays] = useState(7);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Report Builder State
  const [root, setRoot] = useState("");
  const [mode, setMode] = useState<"aggregate" | "list">("aggregate");
  const [columns, setColumns] = useState<Ref[]>([]);
  const [rowDimensions, setRowDimensions] = useState<Ref[]>([]);
  const [columnDimension, setColumnDimension] = useState<Ref | null>(null);
  const [measures, setMeasures] = useState<Measure[]>([
    { field: "", aggregate: "count", alias: "Количество" },
  ]);

  // Filters State
  const [datePreset, setDatePreset] = useState<DatePresetCode>("this_month");
  const [currentDateField, setCurrentDateField] = useState<Ref | null>(null);
  const [dateConditions, setDateConditions] = useState<FilterCondition[]>([]);
  const [customFilterConditions, setCustomFilterConditions] = useState<FilterCondition[]>([]);
  const [customStartDate, setCustomStartDate] = useState("");
  const [customEndDate, setCustomEndDate] = useState("");

  // Sort State
  const [sortField, setSortField] = useState("");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");

  // Metadata / Identity
  const [name, setName] = useState("Новый отчёт");
  const [visibility, setVisibility] = useState<"personal" | "shared">("personal");
  const [activeId, setActiveId] = useState("");

  // Results & Execution State
  const [result, setResult] = useState<ReportResult | null>(null);
  const [job, setJob] = useState<ReportJob | null>(null);
  const [activeTab, setActiveTab] = useState<"overview" | "gallery" | "builder">("gallery");
  const [selectedGalleryReport, setSelectedGalleryReport] = useState<ReportCardDefinition | null>(null);

  // Drill-down State
  const [drillDownRequest, setDrillDownRequest] = useState<DrillDownRequest | null>(null);
  const [drillDownOpen, setDrillDownOpen] = useState(false);

  // Dialogs
  const [savedOpen, setSavedOpen] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [filesOpen, setFilesOpen] = useState(false);
  const [savedSearch, setSavedSearch] = useState("");
  const [schedulesOpen, setSchedulesOpen] = useState(false);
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

  const previewTimerRef = useRef<number | null>(null);

  const activeSaved = useMemo(() => saved.find((item) => item.id === activeId), [saved, activeId]);
  const object = useMemo(
    () => catalog?.objects.find((item) => item.code === root) || catalog?.objects[0],
    [catalog, root]
  );

  // Combined filters
  const allConditions = useMemo(
    () => [...dateConditions, ...customFilterConditions],
    [dateConditions, customFilterConditions]
  );

  // Initial Load
  const load = useCallback(
    async (showLoader = true) => {
      if (showLoader) setLoading(true);
      try {
        const [metadata, reports, exportJobs, scheduleData, retention] = await Promise.all([
          api<Catalog>("/api/reports/catalog"),
          api<{ items: SavedReport[] }>("/api/reports"),
          api<{ items: ReportJob[] }>("/api/report-export-jobs"),
          canManage
            ? api<{ items: ReportSchedule[]; timeZone?: string }>("/api/report-schedules")
            : Promise.resolve({ items: [] as ReportSchedule[], timeZone: "Europe/Moscow" }),
          api<{ retentionDays: number }>("/api/report-retention"),
        ]);
        setCatalog(metadata);
        setSaved(reports.items);
        setExports(exportJobs.items);
        setSchedules(scheduleData.items);
        setClinicTimeZone(metadata.timeZone || scheduleData.timeZone || "Europe/Moscow");
        setRetentionDays(retention.retentionDays);

        const preferredRoot =
          metadata.objects.find((o) => o.code === "appointment")?.code ||
          metadata.objects[0]?.code ||
          "";
        setRoot((current) => current || preferredRoot);

        // Setup default date field & preset
        const activeObj =
          metadata.objects.find((o) => o.code === preferredRoot) || metadata.objects[0];
        if (activeObj) {
          const firstDate = activeObj.fields.find((f) =>
            ["starts_at", "appointment_at", "created_at", "invoice_date"].includes(f.code)
          );
          if (firstDate) {
            const initialDateRef: Ref = { field: firstDate.code, relation: null };
            setCurrentDateField(initialDateRef);
            const range = calculateDateRange("this_month");
            if (range) {
              setDateConditions([
                { field: initialDateRef.field, relation: null, operator: "gte", value: range.start },
                { field: initialDateRef.field, relation: null, operator: "lt", value: range.end },
              ]);
            }
          }
          if (preferredRoot === "appointment") {
            setRowDimensions([{ field: "doctor_id", alias: "Врач" }]);
            setMeasures([{ field: "", aggregate: "count", alias: "Приёмов" }]);
          }
        }
        setError("");
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "Не удалось загрузить отчёты");
      } finally {
        if (showLoader) setLoading(false);
      }
    },
    [canManage]
  );

  useEffect(() => {
    void load();
  }, [load]);

  // Polling for running export or query job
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
            toast.success("Отчёт готов");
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

  // Load schedule recipients when schedule dialog opens
  useEffect(() => {
    if (!schedulesOpen || !scheduleForm.savedReportId) {
      setScheduleRecipients([]);
      return;
    }
    void api<{ items: ScheduleRecipient[] }>(
      `/api/report-schedules/recipients?savedReportId=${encodeURIComponent(scheduleForm.savedReportId)}`
    )
      .then(({ items }) => {
        setScheduleRecipients(items);
        setScheduleForm((current) => ({
          ...current,
          recipientMembershipIds: current.recipientMembershipIds.filter((id) =>
            items.some((item) => item.id === id)
          ),
        }));
      })
      .catch((caught) =>
        toast.error(caught instanceof Error ? caught.message : "Не удалось загрузить получателей")
      );
  }, [schedulesOpen, scheduleForm.savedReportId]);

  // Build current DSL object
  const buildCurrentDsl = useCallback((): Dsl => {
    let combinedDimensions: Ref[] = [];
    if (mode === "list") {
      combinedDimensions = columns.length
        ? columns.map((col) => ({
            ...col,
            alias: col.relation ? `${col.relation}_${col.field}` : col.field,
          }))
        : [];
    } else {
      // In aggregate mode: row dimensions + optional column dimension
      const dims = [...rowDimensions];
      if (columnDimension) {
        dims.push(columnDimension);
      }
      combinedDimensions = dims.map((dim, idx) => ({
        ...dim,
        alias: dim.alias || `dimension_${idx + 1}`,
      }));
    }

    const builtMeasures: Measure[] =
      mode === "list"
        ? []
        : measures.map((m, idx) => ({
            ...(m.field ? { field: m.field, relation: m.relation || null } : { field: "", relation: null }),
            aggregate: m.aggregate,
            alias: m.alias || `measure_${idx + 1}`,
          }));

    const validConditions = allConditions.filter((c) => c.field);
    let filterDsl: unknown = null;
    if (validConditions.length === 1) {
      filterDsl = {
        field: validConditions[0].field,
        relation: validConditions[0].relation || null,
        operator: validConditions[0].operator,
        ...(!["is_empty", "is_not_empty"].includes(validConditions[0].operator)
          ? { value: validConditions[0].value }
          : {}),
      };
    } else if (validConditions.length > 1) {
      filterDsl = {
        op: "and",
        children: validConditions.map((c) => ({
          field: c.field,
          relation: c.relation || null,
          operator: c.operator,
          ...(!["is_empty", "is_not_empty"].includes(c.operator) ? { value: c.value } : {}),
        })),
      };
    }

    return {
      version: 1,
      mode,
      rootObject: root,
      dimensions: combinedDimensions,
      measures: builtMeasures,
      filter: filterDsl,
      sorts: sortField ? [{ key: sortField, direction: sortDirection }] : [],
      comparison: null,
    };
  }, [
    mode,
    columns,
    rowDimensions,
    columnDimension,
    measures,
    allConditions,
    sortField,
    sortDirection,
    root,
  ]);

  // Execute full query
  const runFullQuery = async () => {
    if (!root) return;
    setBusy(true);
    try {
      const currentDsl = buildCurrentDsl();
      const response = await api<{ queued: boolean; result?: ReportResult; job?: ReportJob }>(
        "/api/reports/execute",
        jsonRequest("POST", { dsl: currentDsl })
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
  };

  // Debounced Live Preview
  useEffect(() => {
    if (!root || activeTab !== "builder") return;

    if (previewTimerRef.current) {
      window.clearTimeout(previewTimerRef.current);
    }

    previewTimerRef.current = window.setTimeout(async () => {
      try {
        const previewDsl = buildCurrentDsl();
        const response = await api<{ queued: boolean; result?: ReportResult; job?: ReportJob }>(
          "/api/reports/execute",
          jsonRequest("POST", { dsl: previewDsl })
        );
        if (!response.queued && response.result) {
          setResult(response.result);
        }
      } catch {
        // Silent ignore on typing/intermediate preview states
      }
    }, 450);

    return () => {
      if (previewTimerRef.current) {
        window.clearTimeout(previewTimerRef.current);
      }
    };
  }, [
    root,
    mode,
    columns,
    rowDimensions,
    columnDimension,
    measures,
    allConditions,
    sortField,
    sortDirection,
    activeTab,
    buildCurrentDsl,
  ]);

  // Exports
  const startExport = async (format: "csv" | "xlsx" | "pdf") => {
    setBusy(true);
    try {
      const currentDsl = buildCurrentDsl();
      const response = await api<{ job: ReportJob }>("/api/reports/export", {
        ...jsonRequest("POST", {
          dsl: currentDsl,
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
      setFilesOpen(true);
      toast.message("Файл поставлен в очередь формирования");
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Не удалось создать файл");
    } finally {
      setBusy(false);
    }
  };

  // Export specific drill-down slice directly to Excel (.xlsx)
  const handleDrillDownExcelExport = async (drillDownDsl: Dsl, filename: string) => {
    try {
      const response = await api<{ job: ReportJob }>("/api/reports/export", {
        ...jsonRequest("POST", {
          dsl: drillDownDsl,
          format: "xlsx",
          reportName: filename,
        }),
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID(),
        },
      });
      setJob(response.job);
      setExports((items) => [response.job, ...items]);
      setFilesOpen(true);
      toast.success("Выгрузка среза в Excel запущена. Файл откроется в списке выгрузок.");
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Не удалось экспортировать срез");
    }
  };

  // Cancel job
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
      { method: "POST" }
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

  const revokeDownloadLinks = async (id: string) => {
    if (
      !window.confirm(
        "Отозвать все неиспользованные ссылки на этот файл? Сам файл останется доступен до окончания срока хранения."
      )
    )
      return;
    try {
      await api(`/api/report-export-jobs/${id}/download-links`, { method: "DELETE" });
      setExports((items) =>
        items.map((item) =>
          item.id === id ? { ...item, linksRevokedAt: new Date().toISOString() } : item
        )
      );
      toast.success("Временные ссылки отозваны");
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Не удалось отозвать ссылки");
    }
  };

  const updateRetention = async (days: number) => {
    try {
      const res = await api<{ retentionDays: number }>(
        "/api/report-retention",
        jsonRequest("PUT", { retentionDays: days })
      );
      setRetentionDays(res.retentionDays);
      toast.success("Срок хранения новых файлов обновлён");
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Не удалось изменить срок хранения");
    }
  };

  // Save report
  const save = async () => {
    setBusy(true);
    try {
      const payload = {
        name,
        visibility,
        dsl: buildCurrentDsl(),
        presentation: { view: "table" },
      };
      const response = await api<{ item: SavedReport }>(
        activeId ? `/api/reports/${activeId}` : "/api/reports",
        jsonRequest(activeId ? "PUT" : "POST", payload)
      );
      setActiveId(response.item.id);
      setSaveOpen(false);
      await load(false);
      toast.success("Отчёт сохранён");
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Не удалось сохранить отчёт");
    } finally {
      setBusy(false);
    }
  };

  const openSchedules = () => {
    const selected = activeId || saved[0]?.id || "";
    setScheduleForm({
      id: "",
      savedReportId: selected,
      name: selected
        ? `Расписание: ${saved.find((item) => item.id === selected)?.name || "отчёт"}`
        : "",
      format: "xlsx",
      cadence: "weekly",
      localTime: "09:00",
      weekday: 1,
      monthday: 1,
      recipientMembershipIds: [],
    });
    setSchedulesOpen(true);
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
      const payload = { ...scheduleForm };
      await api(
        scheduleForm.id ? `/api/report-schedules/${scheduleForm.id}` : "/api/report-schedules",
        jsonRequest(scheduleForm.id ? "PUT" : "POST", payload)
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

  const deactivateSchedule = async (id: string) => {
    if (!window.confirm("Отключить расписание? Уже созданные файлы останутся у получателей.")) return;
    try {
      await api(`/api/report-schedules/${id}`, { method: "DELETE" });
      await load(false);
      toast.success("Расписание отключено");
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Не удалось отключить расписание");
    }
  };

  const openSaved = (item: SavedReport) => {
    const nextMode = item.dsl.mode === "list" ? "list" : "aggregate";
    setActiveId(item.id);
    setName(item.name);
    setVisibility(item.visibility);
    setMode(nextMode);
    setRoot(item.dsl.rootObject);

    if (nextMode === "list") {
      setColumns(item.dsl.dimensions || []);
      setRowDimensions([]);
      setColumnDimension(null);
    } else {
      setColumns([]);
      setRowDimensions(item.dsl.dimensions || []);
      setColumnDimension(null);
    }

    setMeasures(
      item.dsl.measures.length
        ? item.dsl.measures
        : [{ field: "", aggregate: "count", alias: "Количество" }]
    );

    const filterObj = item.dsl.filter as { op?: string; children?: FilterCondition[]; field?: string } | null;
    if (filterObj && filterObj.children) {
      setCustomFilterConditions(filterObj.children);
    } else if (filterObj && filterObj.field) {
      setCustomFilterConditions([filterObj as FilterCondition]);
    } else {
      setCustomFilterConditions([]);
    }

    const sort = item.dsl.sorts?.[0];
    setSortField(sort?.key || "");
    setSortDirection(sort?.direction === "asc" ? "asc" : "desc");

    setResult(null);
    setSavedOpen(false);
  };

  const removeSaved = async (id: string) => {
    if (
      !window.confirm("Убрать сохранённый отчёт? История сформированных файлов останется доступна.")
    )
      return;
    try {
      await api(`/api/reports/${id}`, { method: "DELETE" });
      if (activeId === id) {
        setActiveId("");
        setName("Новый отчёт");
      }
      await load(false);
      toast.success("Отчёт удалён из сохранённых");
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Не удалось удалить отчёт");
    }
  };

  const resetReport = () => {
    setActiveId("");
    setName("Новый отчёт");
    setVisibility("personal");
    setMode("aggregate");
    setColumns([]);
    setRowDimensions([]);
    setColumnDimension(null);
    setMeasures([{ field: "", aggregate: "count", alias: "Количество" }]);
    setCustomFilterConditions([]);
    setSortField("");
    setSortDirection("asc");
    setDatePreset("this_month");
    setResult(null);
  };

  const applyTemplate = (tpl: ReportTemplate) => {
    setActiveId("");
    setName(tpl.name);
    setMode(tpl.mode);
    setRoot(tpl.rootObject);
    setColumns(tpl.columns || []);
    setRowDimensions(tpl.rowDimensions || []);
    setColumnDimension(tpl.columnDimension || null);
    setMeasures(tpl.measures || [{ field: "", aggregate: "count", alias: "Количество" }]);
    setCustomFilterConditions([]);
    setDatePreset(tpl.datePreset);
    if (tpl.dateField) {
      setCurrentDateField(tpl.dateField);
      const range = calculateDateRange(tpl.datePreset);
      if (range) {
        setDateConditions([
          { field: tpl.dateField.field, relation: tpl.dateField.relation, operator: "gte", value: range.start },
          { field: tpl.dateField.field, relation: tpl.dateField.relation, operator: "lt", value: range.end },
        ]);
      } else {
        setDateConditions([]);
      }
    }
    setResult(null);
    toast.success(`Применён шаблон: ${tpl.name}`);
  };

  const handleDatePresetChange = (preset: DatePresetCode, dateFieldRef: Ref) => {
    setDatePreset(preset);
    setCurrentDateField(dateFieldRef);

    if (preset === "all_time") {
      setDateConditions([]);
      return;
    }

    if (preset === "custom") {
      if (customStartDate && customEndDate) {
        setDateConditions([
          { field: dateFieldRef.field, relation: dateFieldRef.relation, operator: "gte", value: customStartDate },
          { field: dateFieldRef.field, relation: dateFieldRef.relation, operator: "lt", value: customEndDate },
        ]);
      }
      return;
    }

    const range = calculateDateRange(preset);
    if (range) {
      setDateConditions([
        { field: dateFieldRef.field, relation: dateFieldRef.relation, operator: "gte", value: range.start },
        { field: dateFieldRef.field, relation: dateFieldRef.relation, operator: "lt", value: range.end },
      ]);
    }
  };

  const handleCustomDateChange = (start: string, end: string) => {
    setCustomStartDate(start);
    setCustomEndDate(end);
    if (currentDateField && start && end) {
      setDateConditions([
        { field: currentDateField.field, relation: currentDateField.relation, operator: "gte", value: start },
        { field: currentDateField.field, relation: currentDateField.relation, operator: "lt", value: end },
      ]);
    }
  };

  const timeZone = catalog?.timeZone || clinicTimeZone || "Europe/Moscow";

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center text-xs text-muted-foreground">
        <Loader2 className="mr-2 size-4 animate-spin" />
        Загрузка конструктора отчётов…
      </div>
    );
  }

  if (error) {
    return (
      <Card className="border-destructive/30">
        <CardHeader className="py-4">
          <CardTitle className="text-sm font-semibold">Отчёты временно недоступны</CardTitle>
          <CardDescription className="text-xs">{error}</CardDescription>
        </CardHeader>
        <CardContent className="pb-4">
          <Button size="sm" variant="outline" onClick={() => void load()}>
            Повторить
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (!catalog?.objects.length) {
    return (
      <Card>
        <CardHeader className="py-4">
          <CardTitle className="text-sm font-semibold">Нет доступных данных</CardTitle>
          <CardDescription className="text-xs">
            У вашей роли пока нет разделов, из которых можно построить отчёт.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <div className="min-w-0 space-y-2.5 text-xs">
      {/* Top Header: InSales / Professional SaaS Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 pb-2.5 dark:border-slate-800">
        <div className="flex min-w-0 items-center gap-3">
          <h1 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">
            {activeTab === "overview" ? "Сводка" : "Отчёты клиники"}
          </h1>

          {/* Clean Segmented Switcher */}
          <div className="inline-flex h-8 rounded-lg border border-slate-200 bg-slate-100/70 p-0.5 dark:border-slate-800 dark:bg-slate-900 shadow-2xs">
            <button
              type="button"
              onClick={() => {
                setActiveTab("gallery");
                setSelectedGalleryReport(null);
              }}
              className={`flex items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-all ${
                activeTab === "gallery"
                  ? "bg-white text-slate-900 shadow-xs font-semibold dark:bg-slate-800 dark:text-white"
                  : "text-slate-500 hover:text-slate-900 dark:text-slate-400"
              }`}
            >
              <BarChart3 className="size-3.5 text-indigo-600" />
              Готовые отчёты
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("overview")}
              className={`flex items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-all ${
                activeTab === "overview"
                  ? "bg-white text-slate-900 shadow-xs font-semibold dark:bg-slate-800 dark:text-white"
                  : "text-slate-500 hover:text-slate-900 dark:text-slate-400"
              }`}
            >
              <LineChart className="size-3.5 text-blue-600" />
              Сводка
            </button>
          </div>

          {activeTab === "builder" && activeSaved && (
            <span className="rounded-full border px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
              {activeSaved.visibility === "shared" ? "Общий" : "Личный"}
            </span>
          )}
        </div>

        {activeTab === "builder" && (
          <div className="flex flex-wrap items-center gap-1.5">
            <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setSavedOpen(true)}>
              <FolderOpen className="size-3.5 mr-1" />
              Открыть
              {saved.length > 0 && (
                <span className="ml-1 rounded bg-muted px-1 text-[10px] font-mono">{saved.length}</span>
              )}
            </Button>

            <Button size="sm" variant="outline" className="h-7 text-xs" onClick={resetReport}>
              <Plus className="size-3.5 mr-1" />
              Новый
            </Button>

            <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setSaveOpen(true)}>
              <Save className="size-3.5 mr-1" />
              Сохранить
            </Button>

            <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setFilesOpen(true)}>
              <Download className="size-3.5 mr-1" />
              Файлы
              {exports.length > 0 && (
                <span className="ml-1 rounded bg-muted px-1 text-[10px] font-mono">{exports.length}</span>
              )}
            </Button>

            {canManage && (
              <Button size="sm" variant="outline" className="h-7 text-xs" onClick={openSchedules}>
                <CalendarClock className="size-3.5 mr-1" />
                Расписания
              </Button>
            )}

            <Popover>
              <PopoverTrigger render={<Button size="icon-sm" variant="ghost" className="size-7" aria-label="Быстрый экспорт"/>}>
                <MoreHorizontal className="size-3.5" />
              </PopoverTrigger>
              <PopoverContent align="end" className="w-48 p-1">
                <div className="px-2 py-1 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                  Экспорт отчёта
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 w-full justify-start text-xs"
                  disabled={busy || !root}
                  onClick={() => void startExport("csv")}
                >
                  <FileSpreadsheet className="size-3.5 mr-1.5 text-blue-500" />
                  CSV (Таблица)
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 w-full justify-start text-xs"
                  disabled={busy || !root}
                  onClick={() => void startExport("xlsx")}
                >
                  <FileSpreadsheet className="size-3.5 mr-1.5 text-emerald-600" />
                  Excel (.xlsx)
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 w-full justify-start text-xs"
                  disabled={busy || !root}
                  onClick={() => void startExport("pdf")}
                >
                  <FileText className="size-3.5 mr-1.5 text-rose-500" />
                  PDF Документ
                </Button>
              </PopoverContent>
            </Popover>
          </div>
        )}
      </div>

      {/* Tab 1: Overview */}
      {activeTab === "overview" && <AnalyticsOverview />}

      {/* Tab 2: Reports Gallery & Direct Viewer */}
      {activeTab === "gallery" && (
        selectedGalleryReport ? (
          <ReportViewer
            report={selectedGalleryReport}
            catalog={catalog}
            onBack={() => setSelectedGalleryReport(null)}
          />
        ) : (
          <ReportsGallery
            onSelectReport={(report) => setSelectedGalleryReport(report)}
          />
        )
      )}

      {/* Tab 3: Modern 3-Panel Builder (Advanced OLAP) */}
      {activeTab === "builder" && (
        <div className="space-y-2.5">
          {/* Quick Starter Templates Ribbon */}
          <div className="flex items-center gap-1.5 overflow-x-auto rounded-lg border bg-muted/20 px-2.5 py-1.5 text-xs">
            <span className="shrink-0 text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
              Готовые сценарии:
            </span>
            {CLINIC_REPORT_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => applyTemplate(tpl)}
                className="shrink-0 rounded-md border border-border/70 bg-background px-2.5 py-1 text-xs font-medium text-foreground hover:border-primary/60 hover:bg-primary/5 transition-all shadow-2xs"
                title={tpl.description}
              >
                {tpl.name}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-[260px_1fr] gap-3 items-start">
          {/* Left Column: Field Palette */}
          <div className="rounded-lg border bg-card shadow-2xs overflow-hidden h-[calc(100vh-140px)] sticky top-2">
            <FieldPalette
              object={object}
              mode={mode}
              onAddColumn={(ref) => setColumns((cur) => [...cur, ref])}
              onAddRowDimension={(ref) => setRowDimensions((cur) => [...cur, ref])}
              onAddColumnDimension={(ref) => setColumnDimension(ref)}
              onAddMeasure={(m) =>
                setMeasures((cur) => [
                  ...cur,
                  {
                    field: m.field,
                    relation: m.relation,
                    aggregate: m.aggregate,
                    alias: `${m.aggregate.toUpperCase()} (${getFieldLabel(object, m)})`,
                  },
                ])
              }
              onAddFilter={(ref) =>
                setCustomFilterConditions((cur) => [
                  ...cur,
                  { field: ref.field, relation: ref.relation, operator: "eq", value: "" },
                ])
              }
            />
          </div>

          {/* Right Area: Control Ribbon + DropZones + FilterBar + Live Canvas */}
          <div className="space-y-2.5 min-w-0">
            {/* Command Bar: Object & Mode Selector */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card/60 p-2 shadow-2xs backdrop-blur">
              <div className="flex flex-wrap items-center gap-2">
                {/* Object selector */}
                <div className="flex items-center gap-1.5 rounded-md border bg-muted/40 px-2 py-1">
                  <Database className="size-3.5 text-blue-500" />
                  <span className="text-[11px] font-medium text-muted-foreground">Раздел:</span>
                  <Select
                    value={root}
                    onValueChange={(code) => {
                      if (!code) return;
                      setRoot(code);
                      setColumns([]);
                      setRowDimensions([]);
                      setColumnDimension(null);
                      setMeasures([{ field: "", aggregate: "count", alias: "Количество" }]);
                      setCustomFilterConditions([]);
                      setSortField("");
                      setResult(null);
                    }}
                  >
                    <SelectTrigger className="h-6 border-none bg-transparent px-1 font-semibold shadow-none focus:ring-0 text-xs">
                      <SelectValue>{object?.pluralLabel || "Выберите"}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {catalog.objects.map((obj) => (
                        <SelectItem key={obj.code} value={obj.code} className="text-xs">
                          <span className="font-medium">{obj.pluralLabel}</span>
                          <span className="ml-2 font-mono text-[10px] text-muted-foreground">
                            ({obj.fields.length} полей)
                          </span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Segmented Mode Control */}
                <div className="inline-flex h-7 rounded-md border bg-muted/30 p-0.5">
                  <button
                    type="button"
                    aria-pressed={mode === "aggregate"}
                    onClick={() => setMode("aggregate")}
                    className={`rounded px-2.5 text-[11px] font-medium transition-colors ${
                      mode === "aggregate"
                        ? "bg-background text-foreground shadow-2xs font-semibold"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Сводная матрица (Итоги)
                  </button>
                  <button
                    type="button"
                    aria-pressed={mode === "list"}
                    onClick={() => setMode("list")}
                    className={`rounded px-2.5 text-[11px] font-medium transition-colors ${
                      mode === "list"
                        ? "bg-background text-foreground shadow-2xs font-semibold"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Реестр записей (Список)
                  </button>
                </div>
              </div>

              {/* Action Buttons: Run & Live Indicator */}
              <div className="flex items-center gap-1.5">
                <span className="inline-flex items-center gap-1 rounded bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                  <Sparkles className="size-3" />
                  Живой предпросмотр
                </span>

                <Button
                  size="sm"
                  className="h-7 gap-1.5 bg-primary px-3 text-xs font-semibold text-primary-foreground shadow-2xs hover:bg-primary/90"
                  disabled={busy || !root}
                  onClick={() => void runFullQuery()}
                >
                  {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Play className="size-3.5 fill-current" />}
                  Построить целиком
                </Button>
              </div>
            </div>

            {/* DropZones (Rows, Matrix Columns, Values / Columns) */}
            <DropZones
              object={object}
              mode={mode}
              columns={columns}
              onAddColumn={(col) => setColumns((cur) => [...cur, col])}
              onRemoveColumn={(idx) => setColumns((cur) => cur.filter((_, i) => i !== idx))}
              rowDimensions={rowDimensions}
              columnDimension={columnDimension}
              measures={measures}
              onAddRowDimension={(dim) => setRowDimensions((cur) => [...cur, dim])}
              onRemoveRowDimension={(idx) => setRowDimensions((cur) => cur.filter((_, i) => i !== idx))}
              onSetColumnDimension={(dim) => setColumnDimension(dim)}
              onAddMeasure={(m) => setMeasures((cur) => [...cur, m])}
              onUpdateMeasure={(idx, m) =>
                setMeasures((cur) => cur.map((it, i) => (i === idx ? m : it)))
              }
              onRemoveMeasure={(idx) => setMeasures((cur) => cur.filter((_, i) => i !== idx))}
            />

            {/* Smart Filter Bar */}
            <FilterBar
              object={object}
              conditions={customFilterConditions}
              onAddCondition={(c) => setCustomFilterConditions((cur) => [...cur, c])}
              onUpdateCondition={(idx, c) =>
                setCustomFilterConditions((cur) => cur.map((it, i) => (i === idx ? c : it)))
              }
              onRemoveCondition={(idx) =>
                setCustomFilterConditions((cur) => cur.filter((_, i) => i !== idx))
              }
              onClearConditions={() => setCustomFilterConditions([])}
              datePreset={datePreset}
              onDatePresetChange={handleDatePresetChange}
              currentDateField={currentDateField}
              customStartDate={customStartDate}
              customEndDate={customEndDate}
              onCustomDateChange={handleCustomDateChange}
            />

            {/* Results Grid Container */}
            <div className="rounded-lg border bg-card shadow-2xs overflow-hidden">
              {/* Results Status Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/20 px-3 py-1.5">
                <div className="flex items-center gap-2">
                  <BarChart3 className="size-3.5 text-muted-foreground" />
                  <span className="font-semibold text-foreground">Результат</span>
                  {result && (
                    <span className="text-muted-foreground text-[11px] font-mono">
                      {result.sourceRows} записей · {new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date(result.generatedAt))}
                      {result.truncated && ` (показаны первые ${result.rows.length})`}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-[10px] text-muted-foreground italic">
                    Кликните по любой ячейке для аудита первичных строк
                  </span>
                </div>
              </div>

              {/* Data Grid Body */}
              {busy && !result ? (
                <div className="space-y-2 py-16 text-center">
                  <Loader2 className="mx-auto size-6 animate-spin text-primary" />
                  <p className="font-medium text-xs">Расчёт отчёта по всей клинике…</p>
                </div>
              ) : !result ? (
                <div className="py-16 text-center text-muted-foreground">
                  <BarChart3 className="mx-auto mb-2 size-8 text-muted-foreground/50" />
                  <p className="font-medium text-xs">Отчёт готов к построению</p>
                  <p className="mt-1 text-[11px]">Выберите поля или измените фильтры для отображения данных.</p>
                </div>
              ) : (
                <PivotGrid
                  result={result}
                  mode={mode}
                  rowDimensions={rowDimensions}
                  columnDimension={columnDimension}
                  measures={measures}
                  timeZone={timeZone}
                  onCellDrillDown={(req) => {
                    setDrillDownRequest(req);
                    setDrillDownOpen(true);
                  }}
                  onSortChange={(key) => {
                    if (sortField === key) {
                      setSortDirection((cur) => (cur === "asc" ? "desc" : "asc"));
                    } else {
                      setSortField(key);
                      setSortDirection("asc");
                    }
                  }}
                />
              )}
            </div>
          </div>
        </div>
      </div>
      )}

      {/* Drill-down Slide-over Drawer with Direct Excel Export */}
      <DrillDownDrawer
        open={drillDownOpen}
        onOpenChange={setDrillDownOpen}
        request={drillDownRequest}
        baseDsl={buildCurrentDsl()}
        timeZone={timeZone}
        onExportExcel={handleDrillDownExcelExport}
      />

      {/* Dialog: Save Report */}
      <Dialog open={saveOpen} onOpenChange={setSaveOpen}>
        <DialogContent className="sm:max-w-md text-xs">
          <DialogHeader className="pb-2">
            <DialogTitle className="text-base">Сохранить отчёт</DialogTitle>
            <DialogDescription className="text-xs">
              Сохранённый отчёт сохраняет выбранные поля, фильтры и группировку.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1">
              <Label htmlFor="report-name" className="text-xs">
                Название отчёта
              </Label>
              <Input
                id="report-name"
                className="h-8 text-xs"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Например: Выработка врачей за месяц"
              />
            </div>

            {canManage && (
              <div className="space-y-1">
                <Label className="text-xs">Видимость</Label>
                <Select
                  value={visibility}
                  onValueChange={(val) => setVisibility(val as "personal" | "shared")}
                >
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="personal">Личный (только для меня)</SelectItem>
                    <SelectItem value="shared">Общий (для всех сотрудников клиники)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
          <DialogFooter className="pt-2">
            <Button size="sm" variant="outline" onClick={() => setSaveOpen(false)}>
              Отмена
            </Button>
            <Button size="sm" disabled={busy || !name.trim()} onClick={() => void save()}>
              {busy ? <Loader2 className="size-3.5 animate-spin mr-1" /> : null}
              Сохранить
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog: Open Saved Reports */}
      <Dialog open={savedOpen} onOpenChange={setSavedOpen}>
        <DialogContent className="sm:max-w-xl text-xs">
          <DialogHeader className="pb-2">
            <DialogTitle className="text-base">Сохранённые отчёты</DialogTitle>
            <DialogDescription className="text-xs">
              Выберите отчёт для продолжения работы.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <div className="relative">
              <Search className="absolute left-2 top-2.5 size-3.5 text-muted-foreground" />
              <Input
                value={savedSearch}
                onChange={(e) => setSavedSearch(e.target.value)}
                placeholder="Поиск по названию..."
                className="h-8 pl-7 text-xs"
              />
            </div>
            <div className="max-h-72 overflow-y-auto space-y-1 divide-y divide-border">
              {saved.length === 0 ? (
                <p className="py-8 text-center text-muted-foreground text-xs">
                  Сохранённых отчётов пока нет.
                </p>
              ) : (
                saved
                  .filter((s) => s.name.toLowerCase().includes(savedSearch.toLowerCase()))
                  .map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between p-2 hover:bg-muted/40 rounded transition-colors"
                    >
                      <button
                        type="button"
                        className="flex-1 text-left min-w-0 pr-2"
                        onClick={() => openSaved(item)}
                      >
                        <span className="block font-medium truncate text-foreground text-xs">
                          {item.name}
                        </span>
                        <span className="block text-[10px] text-muted-foreground">
                          {item.visibility === "shared" ? "Общий" : "Личный"} · Обновлён{" "}
                          {new Date(item.updatedAt).toLocaleDateString("ru-RU")}
                        </span>
                      </button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        className="size-7 text-muted-foreground hover:text-destructive"
                        onClick={() => void removeSaved(item.id)}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  ))
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Dialog: Schedules */}
      <Dialog open={schedulesOpen} onOpenChange={setSchedulesOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl text-xs">
          <DialogHeader className="pb-2">
            <DialogTitle className="text-base">Регламентные расписания отчётов</DialogTitle>
            <DialogDescription className="text-xs">
              Автоматическая генерация и рассылка отчётов сотрудникам по расписанию.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 md:grid-cols-2 py-2">
            {/* Form */}
            <div className="space-y-3">
              <div className="space-y-1">
                <Label className="text-xs">Отчёт</Label>
                <Select
                  value={scheduleForm.savedReportId}
                  onValueChange={(val) =>
                    setScheduleForm((cur) => ({ ...cur, savedReportId: val || "" }))
                  }
                >
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue placeholder="Выберите сохранённый отчёт" />
                  </SelectTrigger>
                  <SelectContent>
                    {saved.map((item) => (
                      <SelectItem key={item.id} value={item.id} className="text-xs">
                        {item.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label htmlFor="schedule-name" className="text-xs">
                  Название расписания
                </Label>
                <Input
                  id="schedule-name"
                  className="h-8 text-xs"
                  value={scheduleForm.name}
                  onChange={(e) => setScheduleForm((cur) => ({ ...cur, name: e.target.value }))}
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label className="text-xs">Формат</Label>
                  <Select
                    value={scheduleForm.format}
                    onValueChange={(val) =>
                      setScheduleForm((cur) => ({
                        ...cur,
                        format: val as ScheduleForm["format"],
                      }))
                    }
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="xlsx">Excel (.xlsx)</SelectItem>
                      <SelectItem value="pdf">PDF</SelectItem>
                      <SelectItem value="csv">CSV</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="schedule-time" className="text-xs">
                    Время
                  </Label>
                  <Input
                    id="schedule-time"
                    type="time"
                    className="h-8 text-xs"
                    value={scheduleForm.localTime}
                    onChange={(e) =>
                      setScheduleForm((cur) => ({ ...cur, localTime: e.target.value }))
                    }
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-xs">Периодичность</Label>
                <Select
                  value={scheduleForm.cadence}
                  onValueChange={(val) =>
                    setScheduleForm((cur) => ({
                      ...cur,
                      cadence: val as ScheduleForm["cadence"],
                    }))
                  }
                >
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue />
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
                    onValueChange={(val) =>
                      setScheduleForm((cur) => ({ ...cur, weekday: Number(val) }))
                    }
                  >
                    <SelectTrigger className="h-8 text-xs mt-1">
                      <SelectValue />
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
              </div>

              <fieldset className="space-y-1.5">
                <legend className="font-medium text-foreground text-xs">Получатели</legend>
                {scheduleRecipients.length === 0 ? (
                  <p className="rounded border border-dashed p-2 text-[11px] text-muted-foreground">
                    Нет активных сотрудников с доступом к полям отчёта.
                  </p>
                ) : (
                  scheduleRecipients.map((rec) => (
                    <label
                      key={rec.id}
                      className="flex cursor-pointer items-center gap-2 rounded border p-1.5 text-xs hover:bg-muted/30"
                    >
                      <input
                        type="checkbox"
                        checked={scheduleForm.recipientMembershipIds.includes(rec.id)}
                        onChange={(e) =>
                          setScheduleForm((cur) => ({
                            ...cur,
                            recipientMembershipIds: e.target.checked
                              ? [...cur.recipientMembershipIds, rec.id]
                              : cur.recipientMembershipIds.filter((id) => id !== rec.id),
                          }))
                        }
                      />
                      <span className="truncate font-medium">{rec.name}</span>
                    </label>
                  ))
                )}
              </fieldset>

              <Button
                size="sm"
                className="w-full h-8 text-xs"
                disabled={
                  scheduleBusy ||
                  !scheduleForm.savedReportId ||
                  !scheduleForm.name.trim() ||
                  !scheduleForm.recipientMembershipIds.length
                }
                onClick={() => void saveSchedule()}
              >
                {scheduleBusy && <Loader2 className="size-3.5 animate-spin mr-1" />}
                {scheduleForm.id ? "Сохранить изменения" : "Создать расписание"}
              </Button>
            </div>

            {/* Existing Schedules */}
            <div className="space-y-2 border-t pt-3 md:border-t-0 md:border-l md:pl-4 md:pt-0">
              <span className="font-semibold text-muted-foreground text-[11px] uppercase tracking-wider">
                Текущие расписания ({schedules.length})
              </span>
              {schedules.length === 0 ? (
                <div className="rounded border border-dashed py-8 text-center text-muted-foreground text-xs">
                  Расписаний пока нет
                </div>
              ) : (
                schedules.map((item) => (
                  <div key={item.id} className="rounded border p-2 text-xs">
                    <div className="flex items-start gap-2">
                      <button
                        type="button"
                        className="min-w-0 flex-1 text-left"
                        onClick={() => editSchedule(item)}
                      >
                        <span className="block truncate font-medium text-foreground">{item.name}</span>
                        <span className="block text-[10px] text-muted-foreground">
                          {item.reportName} · {item.format.toUpperCase()} · {item.recipients.length} получ.
                        </span>
                        <span className="block text-[10px] text-muted-foreground">
                          {item.status === "active" && item.nextRunAt
                            ? `След.: ${new Date(item.nextRunAt).toLocaleString("ru-RU", {
                                timeZone: item.timeZone,
                              })}`
                            : item.status === "blocked"
                            ? "Остановлено политикой"
                            : "Отключено"}
                        </span>
                      </button>
                      {item.status !== "deactivated" && (
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          className="size-6 text-muted-foreground hover:text-destructive"
                          onClick={() => void deactivateSchedule(item.id)}
                        >
                          <X className="size-3.5" />
                        </Button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Dialog: Ready Files */}
      <Dialog open={filesOpen} onOpenChange={setFilesOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl text-xs">
          <DialogHeader className="pb-2">
            <DialogTitle className="text-base">Готовые файлы и выгрузки</DialogTitle>
            <DialogDescription className="text-xs">
              Файлы доступны только вам. Ссылка на скачивание действует 10 минут.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded border bg-muted/20 px-3 py-2">
            <div>
              <p className="font-medium text-foreground">Срок хранения новых файлов</p>
              <p className="text-[11px] text-muted-foreground">
                После очистки контрольная сумма и аудит сохраняются.
              </p>
            </div>
            {canManage ? (
              <Select
                value={String(retentionDays)}
                onValueChange={(val) => void updateRetention(Number(val))}
              >
                <SelectTrigger className="h-7 w-32 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="1">1 день</SelectItem>
                  <SelectItem value="7">7 дней</SelectItem>
                  <SelectItem value="30">30 дней</SelectItem>
                </SelectContent>
              </Select>
            ) : (
              <span className="font-mono text-xs">{retentionDays} дн.</span>
            )}
          </div>

          {exports.length === 0 ? (
            <div className="rounded border border-dashed py-8 text-center text-muted-foreground text-xs">
              Файлов пока нет
            </div>
          ) : (
            <div className="space-y-1.5">
              {exports.map((item) => (
                <ExportRow
                  key={item.id}
                  item={item}
                  cancel={(id) => void cancelJob(id)}
                  download={(id) => void downloadExport(id)}
                  copyLink={(id) => void copyDownloadLink(id)}
                  revokeLinks={(id) => void revokeDownloadLinks(id)}
                />
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
