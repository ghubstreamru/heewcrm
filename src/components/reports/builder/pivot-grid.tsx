import { useMemo } from "react";
import type { ReportResult, Ref, Measure, DrillDownRequest } from "./types";
import { ArrowUpDown } from "lucide-react";

interface PivotGridProps {
  result: ReportResult;
  mode: "aggregate" | "list";
  rowDimensions: Ref[];
  columnDimension?: Ref | null;
  measures: Measure[];
  timeZone?: string;
  onCellDrillDown?: (request: DrillDownRequest) => void;
  onSortChange?: (fieldKey: string) => void;
}

function formatValue(value: unknown, dataType?: string | null, timeZone = "Europe/Moscow"): string {
  if (value === null || value === undefined || value === "") return "—";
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
      }).format(date);
    }
  }
  if (dataType === "date" && typeof value === "string") {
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

export function PivotGrid({
  result,
  mode,
  rowDimensions,
  columnDimension,
  measures,
  timeZone = "Europe/Moscow",
  onCellDrillDown,
  onSortChange,
}: PivotGridProps) {
  const rows = useMemo(() => result.rows || [], [result.rows]);
  const columns = result.columns || [];

  // 1. Single row aggregate (KPI Cards view)
  const isKpiOnly = mode === "aggregate" && rowDimensions.length === 0 && !columnDimension && rows.length === 1;

  // 2. 2D Matrix Pivot transformation
  const matrixData = useMemo(() => {
    if (mode !== "aggregate" || !columnDimension || rowDimensions.length === 0) {
      return null;
    }

    const colDimKey = columnDimension.alias || columnDimension.field;
    const rowDimKeys = rowDimensions.map((r) => r.alias || r.field);
    const measureKeys = measures.map((m) => m.alias);

    // Collect distinct column values
    const distinctColValues = Array.from(
      new Set(rows.map((r) => String(r[colDimKey] ?? "—")))
    );

    // Group rows by row dimension keys
    const rowMap = new Map<string, { rowDimValues: Record<string, unknown>; cells: Record<string, Record<string, unknown>> }>();

    for (const r of rows) {
      const rowKeyObj = Object.fromEntries(rowDimKeys.map((k) => [k, r[k]]));
      const rowKeyStr = JSON.stringify(rowKeyObj);
      const colVal = String(r[colDimKey] ?? "—");

      if (!rowMap.has(rowKeyStr)) {
        rowMap.set(rowKeyStr, {
          rowDimValues: rowKeyObj,
          cells: {},
        });
      }

      const entry = rowMap.get(rowKeyStr)!;
      entry.cells[colVal] = Object.fromEntries(measureKeys.map((m) => [m, r[m]]));
    }

    return {
      colDimKey,
      rowDimKeys,
      distinctColValues,
      matrixRows: Array.from(rowMap.values()),
    };
  }, [mode, columnDimension, rowDimensions, measures, rows]);

  // Grand totals for 1D aggregate
  const totals = useMemo(() => {
    if (mode !== "aggregate" || rows.length <= 1) return null;
    const sumMap: Record<string, number> = {};
    for (const m of measures) {
      const key = m.alias;
      let total = 0;
      let count = 0;
      for (const r of rows) {
        const val = r[key];
        if (typeof val === "number") {
          total += val;
          count += 1;
        }
      }
      if (m.aggregate === "avg" && count > 0) {
        sumMap[key] = total / count;
      } else {
        sumMap[key] = total;
      }
    }
    return sumMap;
  }, [mode, rows, measures]);

  if (rows.length === 0) {
    return (
      <div className="py-12 text-center text-muted-foreground text-xs">
        Данных по заданным критериям не найдено.
      </div>
    );
  }

  // 1. KPI Cards only
  if (isKpiOnly) {
    const singleRow = rows[0];
    return (
      <div className="p-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {columns.map((col) => (
            <div
              key={col.key}
              onClick={() =>
                onCellDrillDown?.({
                  title: col.label,
                  cellDimensions: {},
                  filters: [],
                  metricLabel: col.label,
                  metricValue: singleRow[col.key],
                })
              }
              className="cursor-pointer rounded-lg border bg-muted/20 p-3 shadow-2xs hover:border-primary/50 transition-colors"
            >
              <span className="block text-[11px] font-semibold text-muted-foreground uppercase tracking-wider truncate">
                {col.label}
              </span>
              <span className="mt-1.5 block font-mono text-xl font-bold tabular-nums text-foreground">
                {formatValue(singleRow[col.key], col.dataType, timeZone)}
              </span>
              <span className="mt-1 block text-[10px] text-muted-foreground font-medium">
                Нажмите для аудита первичных строк
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // 2. 2D Matrix (Pivot view)
  if (matrixData) {
    const { distinctColValues, matrixRows, rowDimKeys } = matrixData;
    const firstMeasure = measures[0] || { alias: "measure_1", aggregate: "count" };

    return (
      <div className="overflow-x-auto max-h-[650px]">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="sticky top-0 z-10 border-b bg-muted/90 backdrop-blur">
            <tr>
              {rowDimensions.map((dim) => (
                <th
                  key={dim.alias || dim.field}
                  className="px-3 py-2 font-semibold text-muted-foreground whitespace-nowrap text-[11px]"
                >
                  {dim.alias || dim.field}
                </th>
              ))}
              {distinctColValues.map((colVal) => (
                <th
                  key={colVal}
                  className="px-3 py-2 font-semibold text-muted-foreground text-right whitespace-nowrap text-[11px]"
                >
                  {colVal}
                </th>
              ))}
              <th className="px-3 py-2 font-bold text-foreground text-right whitespace-nowrap text-[11px] bg-muted/40">
                Итого
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/50">
            {matrixRows.map((entry, idx) => {
              let rowTotal = 0;
              return (
                <tr key={idx} className="hover:bg-muted/20 transition-colors">
                  {rowDimKeys.map((k) => (
                    <td key={k} className="px-3 py-2 font-medium text-foreground whitespace-nowrap text-xs">
                      {String(entry.rowDimValues[k] ?? "—")}
                    </td>
                  ))}
                  {distinctColValues.map((colVal) => {
                    const cellVal = entry.cells[colVal]?.[firstMeasure.alias];
                    if (typeof cellVal === "number") rowTotal += cellVal;

                    return (
                      <td
                        key={colVal}
                        onClick={() => {
                          if (cellVal !== undefined && cellVal !== null) {
                            onCellDrillDown?.({
                              title: `${Object.values(entry.rowDimValues).join(" · ")} [${colVal}]`,
                              cellDimensions: {
                                ...entry.rowDimValues,
                                [matrixData.colDimKey]: colVal,
                              },
                              filters: [
                                ...rowDimensions.map((rd) => ({
                                  field: rd.field,
                                  relation: rd.relation,
                                  operator: "eq",
                                  value: entry.rowDimValues[rd.alias || rd.field],
                                })),
                                {
                                  field: columnDimension!.field,
                                  relation: columnDimension!.relation,
                                  operator: "eq",
                                  value: colVal,
                                },
                              ],
                              metricLabel: firstMeasure.alias,
                              metricValue: cellVal,
                            });
                          }
                        }}
                        className={`px-3 py-2 text-right font-mono text-xs tabular-nums ${
                          cellVal !== undefined && cellVal !== null
                            ? "cursor-pointer text-foreground hover:bg-primary/10 hover:text-primary font-semibold"
                            : "text-muted-foreground"
                        }`}
                      >
                        {formatValue(cellVal, firstMeasure.aggregate === "count" ? "number" : "money", timeZone)}
                      </td>
                    );
                  })}
                  <td className="px-3 py-2 text-right font-mono font-bold text-xs tabular-nums text-foreground bg-muted/20">
                    {formatValue(rowTotal, firstMeasure.aggregate === "count" ? "number" : "money", timeZone)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  // 3. Standard 1D Table (Flat List or 1D Grouping)
  return (
    <div className="overflow-x-auto max-h-[650px]">
      <table className="w-full border-collapse text-left text-xs">
        <thead className="sticky top-0 z-10 border-b bg-muted/90 backdrop-blur">
          <tr>
            {columns.map((col) => (
              <th
                key={col.key}
                onClick={() => onSortChange?.(col.key)}
                className="cursor-pointer select-none px-3 py-2 font-semibold text-muted-foreground whitespace-nowrap text-[11px] hover:text-foreground"
              >
                <div className="flex items-center gap-1">
                  <span>{col.label}</span>
                  <ArrowUpDown className="size-3 text-muted-foreground/60" />
                </div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border/50">
          {rows.map((row, idx) => (
            <tr key={idx} className="hover:bg-muted/20 transition-colors">
              {columns.map((col) => {
                const val = row[col.key];
                const isMeasure = mode === "aggregate" && measures.some((m) => m.alias === col.key);

                return (
                  <td
                    key={col.key}
                    onClick={() => {
                      if (isMeasure && val !== undefined && val !== null) {
                        const dimFilters = rowDimensions.map((rd) => ({
                          field: rd.field,
                          relation: rd.relation,
                          operator: "eq",
                          value: row[rd.alias || rd.field],
                        }));

                        onCellDrillDown?.({
                          title: rowDimensions.map((rd) => String(row[rd.alias || rd.field] ?? "")).join(" · ") || col.label,
                          cellDimensions: Object.fromEntries(
                            rowDimensions.map((rd) => [rd.alias || rd.field, row[rd.alias || rd.field]])
                          ),
                          filters: dimFilters,
                          metricLabel: col.label,
                          metricValue: val,
                        });
                      }
                    }}
                    className={`px-3 py-2 whitespace-nowrap text-xs font-mono tabular-nums ${
                      isMeasure
                        ? "cursor-pointer text-foreground hover:bg-primary/10 hover:text-primary font-semibold"
                        : "text-foreground"
                    }`}
                  >
                    {formatValue(val, col.dataType, timeZone)}
                  </td>
                );
              })}
            </tr>
          ))}

          {/* Grand totals row for 1D aggregate */}
          {totals && (
            <tr className="border-t-2 border-border bg-muted/40 font-bold">
              {columns.map((col, idx) => {
                const totalVal = totals[col.key];
                return (
                  <td key={col.key} className="px-3 py-2 whitespace-nowrap text-xs font-mono tabular-nums text-foreground">
                    {idx === 0
                      ? "ИТОГО"
                      : totalVal !== undefined
                      ? formatValue(totalVal, col.dataType, timeZone)
                      : ""}
                  </td>
                );
              })}
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
