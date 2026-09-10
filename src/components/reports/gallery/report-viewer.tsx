import { useState, useEffect, useCallback, useMemo } from "react";
import {
  ArrowLeft,
  FileSpreadsheet,
  Calendar,
  RefreshCw,
  Loader2,
  Building2,
  Stethoscope,
  Columns3,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { PivotGrid } from "../builder/pivot-grid";
import { DATE_PRESETS, calculateDateRange, type DatePresetCode } from "../builder/date-presets";
import type { ReportCardDefinition } from "./reports-catalog-data";
import type { Catalog, Dsl, FilterCondition, ReportResult, ReportJob, Ref } from "../builder/types";
import { toast } from "sonner";

type Props = {
  report: ReportCardDefinition;
  catalog: Catalog | null;
  onBack: () => void;
};

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", ...options });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || "Не удалось выполнить запрос");
  return body;
}

export function ReportViewer({ report, catalog, onBack }: Props) {
  const [datePreset, setDatePreset] = useState<DatePresetCode>(report.defaultDatePreset);
  const [activeMode, setActiveMode] = useState<"aggregate" | "list">(report.mode);
  const [loading, setLoading] = useState<boolean>(false);
  const [exporting, setExporting] = useState<boolean>(false);
  const [result, setResult] = useState<ReportResult | null>(null);
  const [error, setError] = useState<string>("");

  // Additional Filter State (Status, Branch, Doctor)
  const [selectedStatus, setSelectedStatus] = useState<string>("all");
  const [selectedBranch, setSelectedBranch] = useState<string>("all");
  const [selectedDoctor, setSelectedDoctor] = useState<string>("all");

  // Options for doctors, branches and statuses from catalog or report definition
  const rootObject = useMemo(() => {
    return catalog?.objects.find((obj) => obj.code === report.rootObject) || null;
  }, [catalog, report.rootObject]);

  const statusOptions = useMemo(() => {
    const statusField = rootObject?.fields.find((f) => f.code === "status");
    return statusField?.options || [];
  }, [rootObject]);

  const branchOptions = useMemo(() => {
    return catalog?.branches || [];
  }, [catalog]);

  const doctorOptions = useMemo(() => {
    return catalog?.doctors || [];
  }, [catalog]);

  // Column customization for list/registry mode
  const [selectedColumns, setSelectedColumns] = useState<Ref[]>(() => report.columns || []);

  useEffect(() => {
    setSelectedColumns(report.columns || []);
  }, [report]);

  const availableFields = useMemo(() => {
    if (!rootObject?.fields) return [];
    return rootObject.fields.filter((f) => f.code !== "clinic_id");
  }, [rootObject]);

  const getFieldLabel = useCallback(
    (field: { code: string; label: string }) => {
      const defCol = report.columns?.find((c) => c.field === field.code);
      if (defCol?.alias) return defCol.alias;
      if (field.code === "branch_id") return "Филиал";
      if (field.code === "doctor_id") return "Врач";
      if (field.code === "client_id") return "Владелец";
      if (field.code === "pet_id") return "Питомец";
      if (field.code === "starts_at") return "Дата и время";
      if (field.code === "reason") return "Причина визита";
      if (field.code === "status") return "Статус";
      if (field.code === "created_at") return "Дата создания";
      if (field.code === "updated_at") return "Дата изменения";
      return field.label || field.code;
    },
    [report.columns]
  );

  const isColumnsModified = useMemo(() => {
    const def = report.columns || [];
    if (selectedColumns.length !== def.length) return true;
    return selectedColumns.some((col, idx) => col.field !== def[idx]?.field);
  }, [selectedColumns, report.columns]);

  const toggleColumn = useCallback(
    (field: { code: string; label: string }) => {
      setSelectedColumns((prev) => {
        const exists = prev.some((c) => c.field === field.code);
        if (exists) {
          if (prev.length <= 1) {
            toast.info("В таблице должен оставаться хотя бы один столбец");
            return prev;
          }
          return prev.filter((c) => c.field !== field.code);
        }
        const alias = getFieldLabel(field);
        return [...prev, { field: field.code, alias, relation: null }];
      });
    },
    [getFieldLabel]
  );

  const resetColumns = useCallback(() => {
    setSelectedColumns(report.columns || []);
  }, [report.columns]);

  // Build DSL based on current filter selections
  const dsl = useMemo<Dsl>(() => {
    const filters: FilterCondition[] = [];

    // 1. Date filter
    if (datePreset !== "all_time" && report.dateField) {
      const range = calculateDateRange(datePreset);
      if (range) {
        filters.push(
          { field: report.dateField.field, relation: report.dateField.relation || null, operator: "gte", value: range.start },
          { field: report.dateField.field, relation: report.dateField.relation || null, operator: "lt", value: range.end }
        );
      }
    }

    // 2. Status filter
    if (selectedStatus !== "all") {
      filters.push({ field: "status", relation: null, operator: "eq", value: selectedStatus });
    }

    // 3. Branch filter
    if (selectedBranch !== "all") {
      filters.push({ field: "branch_id", relation: null, operator: "eq", value: Number(selectedBranch) });
    }

    // 4. Doctor filter
    if (selectedDoctor !== "all") {
      filters.push({ field: "doctor_id", relation: null, operator: "eq", value: Number(selectedDoctor) });
    }

    // Default filters from card
    if (report.defaultFilters) {
      filters.push(...report.defaultFilters);
    }

    if (activeMode === "list") {
      return {
        version: 1,
        mode: "list",
        rootObject: report.rootObject,
        dimensions: selectedColumns.length > 0 ? selectedColumns : (report.columns || []),
        measures: [],
        filter: filters.length > 0 ? { op: "and", children: filters } : undefined,
        sorts: [],
      };
    }

    return {
      version: 1,
      mode: "aggregate",
      rootObject: report.rootObject,
      dimensions: [
        ...(report.rowDimensions || []),
        ...(report.columnDimension ? [report.columnDimension] : []),
      ],
      measures: report.measures || [{ field: "", aggregate: "count", alias: "Количество" }],
      filter: filters.length > 0 ? { op: "and", children: filters } : undefined,
      sorts: [],
    };
  }, [datePreset, activeMode, report, selectedStatus, selectedBranch, selectedDoctor, selectedColumns]);

  // Execute query
  const executeQuery = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await api<{ result: ReportResult }>("/api/reports/execute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dsl, execution: "synchronous" }),
      });
      setResult(data.result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Не удалось сформировать отчёт";
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [dsl]);

  // Run on mount or when dsl changes
  useEffect(() => {
    void executeQuery();
  }, [executeQuery]);

  // Export to Excel / CSV
  const handleExport = async (format: "xlsx" | "csv") => {
    setExporting(true);
    try {
      const presetLabel = DATE_PRESETS.find((p) => p.code === datePreset)?.label || "Период";
      const response = await api<{ job: ReportJob }>("/api/reports/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dsl,
          format,
          reportName: `${report.name} (${presetLabel})`,
        }),
      });

      if (response.job?.id) {
        toast.info("Формирование файла экспорта...");
        // Poll job until ready
        const checkInterval = setInterval(async () => {
          try {
            const poll = await api<{ job: ReportJob }>(`/api/report-jobs/${response.job.id}`);
            if (poll.job.status === "completed") {
              clearInterval(checkInterval);
              setExporting(false);
              toast.success("Файл готов");
              window.open(`/api/report-jobs/${poll.job.id}/download`, "_blank");
            } else if (poll.job.status === "failed") {
              clearInterval(checkInterval);
              setExporting(false);
              toast.error("Не удалось сформировать файл");
            }
          } catch {
            clearInterval(checkInterval);
            setExporting(false);
          }
        }, 800);
      }
    } catch (err) {
      setExporting(false);
      toast.error(err instanceof Error ? err.message : "Ошибка экспорта");
    }
  };

  return (
    <div className="space-y-3">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 pb-2 border-b">
        <div className="flex items-center gap-2.5">
          <Button
            size="sm"
            variant="outline"
            onClick={onBack}
            className="h-8 gap-1.5 text-xs text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-3.5" />
            Ко всем отчётам
          </Button>
          <div>
            <h2 className="text-sm font-semibold text-foreground flex items-center gap-2">
              <span>{report.name}</span>
              <span className="rounded-full border px-2 py-0 text-[10px] font-medium text-muted-foreground">
                {activeMode === "aggregate" ? "Сводка" : "Реестр"}
              </span>
            </h2>
            <p className="text-[11px] text-muted-foreground">{report.description}</p>
          </div>
        </div>

        {/* Actions (Export) */}
        <div className="flex items-center gap-2">
          {report.columns && (
            <div className="flex items-center rounded-md border p-0.5 bg-muted/30 text-xs mr-1">
              <button
                type="button"
                onClick={() => setActiveMode("aggregate")}
                className={`rounded px-2 py-1 text-xs font-medium transition-all ${
                  activeMode === "aggregate"
                    ? "bg-background text-foreground shadow-2xs font-semibold"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Сводные итоги
              </button>
              <button
                type="button"
                onClick={() => setActiveMode("list")}
                className={`rounded px-2 py-1 text-xs font-medium transition-all ${
                  activeMode === "list"
                    ? "bg-background text-foreground shadow-2xs font-semibold"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Реестр строк
              </button>
            </div>
          )}

          <Button
            size="sm"
            variant="outline"
            disabled={exporting || loading}
            onClick={() => void handleExport("xlsx")}
            className="h-8 text-xs font-medium border-emerald-600/30 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/20"
          >
            {exporting ? (
              <Loader2 className="size-3.5 mr-1.5 animate-spin" />
            ) : (
              <FileSpreadsheet className="size-3.5 mr-1.5" />
            )}
            В Excel (.xlsx)
          </Button>

          <Button
            size="sm"
            variant="ghost"
            disabled={loading}
            onClick={() => void executeQuery()}
            className="h-8 w-8 p-0"
            title="Обновить данные"
          >
            <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} />
          </Button>
        </div>
      </div>

      {/* Human-Friendly Filter Toolbar */}
      <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-card/60 p-2.5 text-xs">
        {/* Date Period Preset */}
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-medium text-muted-foreground flex items-center gap-1">
            <Calendar className="size-3 text-muted-foreground" />
            Период:
          </span>
          <Select value={datePreset} onValueChange={(val) => { if (val) setDatePreset(val as DatePresetCode); }}>
            <SelectTrigger className="h-7 w-40 text-xs bg-background">
              <SelectValue>
                {DATE_PRESETS.find((p) => p.code === datePreset)?.label || "Текущий месяц"}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {DATE_PRESETS.map((p) => (
                <SelectItem key={p.code} value={p.code} className="text-xs">
                  {p.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Branch Filter (if supported) */}
        {report.supportedFilters.includes("branch") && branchOptions.length > 0 && (
          <div className="flex items-center gap-1.5 border-l pl-2">
            <span className="text-[11px] font-medium text-muted-foreground flex items-center gap-1">
              <Building2 className="size-3 text-muted-foreground" />
              Филиал:
            </span>
            <Select value={selectedBranch} onValueChange={(val) => setSelectedBranch(val || "all")}>
              <SelectTrigger className="h-7 w-36 text-xs bg-background">
                <SelectValue>
                  {selectedBranch === "all"
                    ? "Все филиалы"
                    : branchOptions.find((b) => String(b.id) === String(selectedBranch))?.name || selectedBranch}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all" className="text-xs">
                  Все филиалы
                </SelectItem>
                {branchOptions.map((b) => (
                  <SelectItem key={b.id} value={String(b.id)} className="text-xs">
                    {b.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {/* Doctor Filter (if supported) */}
        {report.supportedFilters.includes("doctor") && doctorOptions.length > 0 && (
          <div className="flex items-center gap-1.5 border-l pl-2">
            <span className="text-[11px] font-medium text-muted-foreground flex items-center gap-1">
              <Stethoscope className="size-3 text-muted-foreground" />
              Врач:
            </span>
            <Select value={selectedDoctor} onValueChange={(val) => setSelectedDoctor(val || "all")}>
              <SelectTrigger className="h-7 w-40 text-xs bg-background">
                <SelectValue>
                  {selectedDoctor === "all"
                    ? "Все врачи"
                    : doctorOptions.find((d) => String(d.id) === String(selectedDoctor))?.name || selectedDoctor}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all" className="text-xs">
                  Все врачи
                </SelectItem>
                {doctorOptions.map((d) => (
                  <SelectItem key={d.id} value={String(d.id)} className="text-xs">
                    {d.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {/* Status Filter (if supported) */}
        {report.supportedFilters.includes("status") && statusOptions.length > 0 && (
          <div className="flex items-center gap-1.5 border-l pl-2">
            <span className="text-[11px] font-medium text-muted-foreground">Статус:</span>
            <Select value={selectedStatus} onValueChange={(val) => setSelectedStatus(val || "all")}>
              <SelectTrigger className="h-7 w-36 text-xs bg-background">
                <SelectValue>
                  {selectedStatus === "all"
                    ? "Все статусы"
                    : statusOptions.find((opt) => opt.code === selectedStatus)?.label || selectedStatus}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all" className="text-xs">
                  Все статусы
                </SelectItem>
                {statusOptions.map((opt) => (
                  <SelectItem key={opt.code} value={opt.code} className="text-xs">
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {/* Column customizer for list / registry mode */}
        {activeMode === "list" && availableFields.length > 0 && (
          <div className="flex items-center gap-1.5 border-l pl-2">
            <Popover>
              <PopoverTrigger
                render={
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 gap-1.5 text-xs bg-background font-normal border-dashed hover:border-primary/50"
                  />
                }
              >
                <Columns3 className="size-3 text-muted-foreground" />
                Колонки
                <span className="rounded bg-muted px-1.5 py-0.2 text-[10px] font-medium text-muted-foreground">
                  {selectedColumns.length}
                </span>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-64 p-2.5">
                <div className="flex items-center justify-between pb-1.5 mb-1.5 border-b text-xs">
                  <span className="font-semibold text-foreground">Настройка колонок</span>
                  {isColumnsModified && (
                    <button
                      type="button"
                      onClick={resetColumns}
                      className="text-[11px] text-primary hover:underline cursor-pointer"
                    >
                      По умолчанию
                    </button>
                  )}
                </div>
                <div className="max-h-60 overflow-y-auto space-y-1 py-0.5 pr-1">
                  {availableFields.map((field) => {
                    const isChecked = selectedColumns.some((col) => col.field === field.code);
                    return (
                      <label
                        key={field.code}
                        className="flex items-center gap-2 px-2 py-1 rounded hover:bg-muted/70 text-xs cursor-pointer select-none"
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleColumn(field)}
                          disabled={isChecked && selectedColumns.length === 1}
                          className="rounded border-input text-primary focus:ring-primary size-3.5"
                        />
                        <span className="flex-1 truncate">{getFieldLabel(field)}</span>
                      </label>
                    );
                  })}
                </div>
              </PopoverContent>
            </Popover>
          </div>
        )}

        {/* Counter badge */}
        <div className="ml-auto text-[11px] text-muted-foreground flex items-center gap-2">
          {loading ? (
            <span className="flex items-center gap-1 text-primary">
              <Loader2 className="size-3 animate-spin" />
              Подсчёт...
            </span>
          ) : result ? (
            <span>
              Строк в выборке: <strong className="text-foreground">{result.sourceRows}</strong>
            </span>
          ) : null}
        </div>
      </div>

      {/* Main Report Table Container */}
      <div className="rounded-lg border bg-card min-h-[350px]">
        {loading && !result ? (
          <div className="flex flex-col items-center justify-center py-20 text-muted-foreground gap-2">
            <Loader2 className="size-6 animate-spin text-primary" />
            <p className="text-xs">Формирование ветеринарного отчёта...</p>
          </div>
        ) : error ? (
          <div className="p-8 text-center text-rose-500 text-xs">
            <p className="font-semibold mb-1">Ошибка загрузки данных</p>
            <p className="text-muted-foreground">{error}</p>
          </div>
        ) : result ? (
          <PivotGrid
            result={result}
            mode={activeMode}
            rowDimensions={
              activeMode === "list"
                ? selectedColumns.length > 0
                  ? selectedColumns
                  : report.columns || []
                : report.rowDimensions || []
            }
            columnDimension={activeMode === "list" ? null : report.columnDimension}
            measures={
              activeMode === "list"
                ? []
                : report.measures || [{ field: "", aggregate: "count", alias: "Количество" }]
            }
          />
        ) : null}
      </div>
    </div>
  );
}