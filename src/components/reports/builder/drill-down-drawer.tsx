import { useState, useEffect } from "react";
import { FileSpreadsheet, Layers, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { DrillDownRequest, Dsl, ReportResult } from "./types";
import { toast } from "sonner";

interface DrillDownDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  request: DrillDownRequest | null;
  baseDsl: Dsl;
  timeZone?: string;
  onExportExcel: (customDsl: Dsl, filename: string) => Promise<void>;
}

export function DrillDownDrawer({
  open,
  onOpenChange,
  request,
  baseDsl,
  onExportExcel,
}: DrillDownDrawerProps) {
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [result, setResult] = useState<ReportResult | null>(null);

  // When drawer opens with a request, fetch list-mode data for this specific cell!
  useEffect(() => {
    if (!open || !request) {
      setResult(null);
      return;
    }

    let cancelled = false;

    async function fetchDrillDownRows() {
      setLoading(true);
      try {
        // Construct list DSL with combined filters
        const cellFilters = request?.filters || [];
        const existingFilter = baseDsl.filter;

        let combinedFilter: unknown = null;
        const allFilters = [
          ...(cellFilters || []),
          ...(existingFilter ? [existingFilter] : []),
        ];

        if (allFilters.length === 1) {
          combinedFilter = allFilters[0];
        } else if (allFilters.length > 1) {
          combinedFilter = { op: "and", children: allFilters };
        }

        const drillDownDsl: Dsl = {
          version: 1,
          mode: "list",
          rootObject: baseDsl.rootObject,
          dimensions: [], // Empty dimensions in list mode = all visible fields
          measures: [],
          filter: combinedFilter,
          sorts: [],
          comparison: null,
        };

        const res = await fetch("/api/reports/execute", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ dsl: drillDownDsl }),
        });

        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || "Не удалось загрузить записи детализации");
        }

        const data = await res.json();
        if (!cancelled) {
          setResult(data.result || null);
        }
      } catch (err: unknown) {
        if (!cancelled) {
          toast.error(err instanceof Error ? err.message : "Ошибка загрузки первичных записей");
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    fetchDrillDownRows();

    return () => {
      cancelled = true;
    };
  }, [open, request, baseDsl]);

  const handleExport = async () => {
    if (!request) return;
    setExporting(true);
    try {
      const cellFilters = request.filters || [];
      const existingFilter = baseDsl.filter;
      const allFilters = [
        ...(cellFilters || []),
        ...(existingFilter ? [existingFilter] : []),
      ];

      let combinedFilter: unknown = null;
      if (allFilters.length === 1) {
        combinedFilter = allFilters[0];
      } else if (allFilters.length > 1) {
        combinedFilter = { op: "and", children: allFilters };
      }

      const drillDownDsl: Dsl = {
        version: 1,
        mode: "list",
        rootObject: baseDsl.rootObject,
        dimensions: [],
        measures: [],
        filter: combinedFilter,
        sorts: [],
        comparison: null,
      };

      const filename = `детализация_${request.title.replace(/[^\p{L}\p{N}_-]+/gu, "_")}`;
      await onExportExcel(drillDownDsl, filename);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Не удалось сформировать Excel файл");
    } finally {
      setExporting(false);
    }
  };

  if (!request) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] sm:max-w-4xl p-0 overflow-hidden flex flex-col gap-0 text-xs">
        {/* Header */}
        <div className="flex items-center justify-between border-b bg-muted/20 px-4 py-3">
          <DialogHeader className="space-y-0.5 text-left">
            <DialogTitle className="text-sm font-semibold text-foreground flex items-center gap-2">
              <Layers className="size-4 text-indigo-500" />
              Детализация ячейки: {request.title}
            </DialogTitle>
            <DialogDescription className="text-[11px] text-muted-foreground">
              Первичные записи, сформировавшие показатель «{request.metricLabel}»
            </DialogDescription>
          </DialogHeader>

          <div className="flex items-center gap-2 mr-6">
            <Button
              size="sm"
              variant="outline"
              disabled={exporting || loading}
              onClick={handleExport}
              className="h-7 text-xs gap-1.5 bg-background font-medium hover:border-emerald-500/50"
            >
              {exporting ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <FileSpreadsheet className="size-3.5 text-emerald-600" />
              )}
              <span>Выгрузить срез в Excel (.xlsx)</span>
            </Button>
          </div>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-auto p-4 max-h-[calc(85vh-100px)]">
          {loading ? (
            <div className="py-16 text-center space-y-2">
              <Loader2 className="mx-auto size-6 animate-spin text-primary" />
              <p className="font-medium text-xs">Загрузка первичных записей…</p>
            </div>
          ) : !result || result.rows.length === 0 ? (
            <div className="py-12 text-center text-muted-foreground">
              Первичных записей по данному срезу не найдено.
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px] text-muted-foreground px-1">
                <span>
                  Найдено записей: <strong className="text-foreground font-mono">{result.sourceRows}</strong>
                  {result.truncated && ` (показаны первые ${result.rows.length})`}
                </span>
              </div>

              <div className="rounded-md border overflow-x-auto bg-card">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="border-b bg-muted/60 sticky top-0">
                    <tr>
                      {(result.columns || Object.keys(result.rows[0] || {}).map((k) => ({ key: k, label: k, dataType: null }))).map((col) => (
                        <th
                          key={col.key}
                          className="px-2.5 py-1.5 text-[11px] font-semibold text-muted-foreground whitespace-nowrap"
                        >
                          {col.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {result.rows.map((row, rowIdx) => (
                      <tr key={rowIdx} className="hover:bg-muted/30 transition-colors">
                        {(result.columns || Object.keys(row).map((k) => ({ key: k, label: k, dataType: null }))).map((col) => {
                          const val = row[col.key];
                          const displayStr =
                            val === null || val === undefined || val === ""
                              ? "—"
                              : typeof val === "object"
                              ? JSON.stringify(val)
                              : String(val);
                          return (
                            <td
                              key={col.key}
                              className="px-2.5 py-1.5 text-foreground whitespace-nowrap font-mono text-[11px]"
                            >
                              {displayStr}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
