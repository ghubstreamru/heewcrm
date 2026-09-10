import { Columns, Hash, Plus, Rows, X } from "lucide-react";
import type { ReportObject, Ref, Measure } from "./types";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { getFieldLabel } from "./builder-utils";

interface DropZonesProps {
  object?: ReportObject;
  mode: "aggregate" | "list";
  // List mode
  columns: Ref[];
  onAddColumn: (ref: Ref) => void;
  onRemoveColumn: (index: number) => void;
  // Aggregate mode
  rowDimensions: Ref[];
  columnDimension?: Ref | null;
  measures: Measure[];
  onAddRowDimension: (ref: Ref) => void;
  onRemoveRowDimension: (index: number) => void;
  onSetColumnDimension: (ref: Ref | null) => void;
  onAddMeasure: (measure: Measure) => void;
  onUpdateMeasure: (index: number, measure: Measure) => void;
  onRemoveMeasure: (index: number) => void;
}

const AGGREGATE_LABELS: Record<string, string> = {
  count: "Количество",
  count_distinct: "Уникальных",
  sum: "Сумма",
  avg: "Среднее",
  min: "Минимум",
  max: "Максимум",
};

export function DropZones({
  object,
  mode,
  columns,
  onAddColumn,
  onRemoveColumn,
  rowDimensions,
  columnDimension,
  measures,
  onAddRowDimension,
  onRemoveRowDimension,
  onSetColumnDimension,
  onAddMeasure,
  onUpdateMeasure,
  onRemoveMeasure,
}: DropZonesProps) {
  if (!object) return null;

  if (mode === "list") {
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/20 p-2.5 text-xs">
        <div className="flex items-center gap-1.5 font-semibold text-muted-foreground">
          <Columns className="size-3.5 text-blue-500" />
          <span>Выводимые колонки:</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 flex-1">
          {columns.length === 0 ? (
            <span className="text-muted-foreground italic text-[11px]">
              Все стандартные поля ({object.pluralLabel})
            </span>
          ) : (
            columns.map((col, idx) => (
              <div
                key={`${col.relation || "root"}:${col.field}-${idx}`}
                className="flex items-center gap-1 rounded-md border bg-background px-2 py-0.5 shadow-2xs"
              >
                <span className="font-medium text-foreground text-[11px]">
                  {getFieldLabel(object, col)}
                </span>
                <button
                  type="button"
                  onClick={() => onRemoveColumn(idx)}
                  className="rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <X className="size-3" />
                </button>
              </div>
            ))
          )}
        </div>

        {/* Quick Add Popover */}
        <Popover>
          <PopoverTrigger render={<Button size="sm" variant="outline" className="h-6 gap-1 px-2 text-[11px]"/>}>
            <Plus className="size-3" />
            Добавить колонку
          </PopoverTrigger>
          <PopoverContent align="end" className="max-h-72 w-56 overflow-y-auto p-1 text-xs">
            <div className="px-2 py-1 text-[10px] font-semibold text-muted-foreground uppercase">
              Поля {object.pluralLabel}
            </div>
            {object.fields.map((f) => (
              <Button
                key={f.code}
                variant="ghost"
                size="sm"
                className="h-7 w-full justify-start text-xs font-normal truncate"
                onClick={() =>
                  onAddColumn({
                    field: f.code,
                    relation: null,
                    alias: f.label,
                  })
                }
              >
                {f.label}
              </Button>
            ))}
          </PopoverContent>
        </Popover>
      </div>
    );
  }

  // Aggregate / Pivot Mode
  return (
    <div className="grid gap-2 sm:grid-cols-3 rounded-lg border bg-muted/20 p-2.5 text-xs">
      {/* 1. Rows (Grouping) */}
      <div className="space-y-1.5 rounded-md border bg-background/80 p-2 shadow-2xs">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 font-semibold text-foreground text-[11px]">
            <Rows className="size-3.5 text-indigo-500" />
            <span>Строки (группировка)</span>
          </div>
          <Popover>
            <PopoverTrigger render={<Button size="sm" variant="ghost" className="h-5 px-1.5 text-[10px] text-indigo-600 font-semibold"/>}>
              <Plus className="size-2.5 mr-0.5" />
              Группа
            </PopoverTrigger>
            <PopoverContent align="end" className="max-h-72 w-56 overflow-y-auto p-1 text-xs">
              <div className="px-2 py-1 text-[10px] font-semibold text-muted-foreground uppercase">
                Группировать по полю
              </div>
              {object.fields.map((f) => (
                <Button
                  key={f.code}
                  variant="ghost"
                  size="sm"
                  className="h-7 w-full justify-start text-xs font-normal truncate"
                  onClick={() =>
                    onAddRowDimension({
                      field: f.code,
                      relation: null,
                      alias: f.label,
                    })
                  }
                >
                  {f.label}
                </Button>
              ))}
            </PopoverContent>
          </Popover>
        </div>

        <div className="min-h-12 space-y-1">
          {rowDimensions.length === 0 ? (
            <div className="py-2 text-center text-muted-foreground text-[11px] italic">
              Общий итог по клинике (без строк)
            </div>
          ) : (
            rowDimensions.map((dim, idx) => (
              <div
                key={`${dim.relation || "root"}:${dim.field}-${idx}`}
                className="flex items-center justify-between rounded bg-muted/50 px-2 py-1"
              >
                <span className="truncate font-medium text-foreground text-[11px]">
                  {getFieldLabel(object, dim)}
                </span>
                <button
                  type="button"
                  onClick={() => onRemoveRowDimension(idx)}
                  className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <X className="size-3" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* 2. Columns (Matrix Pivot Dimension) */}
      <div className="space-y-1.5 rounded-md border bg-background/80 p-2 shadow-2xs">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 font-semibold text-foreground text-[11px]">
            <Columns className="size-3.5 text-blue-500" />
            <span>Столбцы матрицы (разрез)</span>
          </div>
          {columnDimension ? (
            <button
              type="button"
              onClick={() => onSetColumnDimension(null)}
              className="text-[10px] text-destructive hover:underline"
            >
              Убрать
            </button>
          ) : (
            <Popover>
              <PopoverTrigger render={<Button size="sm" variant="ghost" className="h-5 px-1.5 text-[10px] text-blue-600 font-semibold"/>}>
                <Plus className="size-2.5 mr-0.5" />
                Разбить
              </PopoverTrigger>
              <PopoverContent align="end" className="max-h-72 w-56 overflow-y-auto p-1 text-xs">
                <div className="px-2 py-1 text-[10px] font-semibold text-muted-foreground uppercase">
                  Разбить столбцы матрицы по полю
                </div>
                {object.fields.map((f) => (
                  <Button
                    key={f.code}
                    variant="ghost"
                    size="sm"
                    className="h-7 w-full justify-start text-xs font-normal truncate"
                    onClick={() =>
                      onSetColumnDimension({
                        field: f.code,
                        relation: null,
                        alias: f.label,
                      })
                    }
                  >
                    {f.label}
                  </Button>
                ))}
              </PopoverContent>
            </Popover>
          )}
        </div>

        <div className="min-h-12 space-y-1">
          {!columnDimension ? (
            <div className="py-2 text-center text-muted-foreground text-[11px] italic">
              Без разделения колонок
            </div>
          ) : (
            <div className="flex items-center justify-between rounded bg-blue-50/50 dark:bg-blue-950/30 border border-blue-200/50 dark:border-blue-900/50 px-2 py-1">
              <span className="truncate font-medium text-foreground text-[11px]">
                {getFieldLabel(object, columnDimension)}
              </span>
              <button
                type="button"
                onClick={() => onSetColumnDimension(null)}
                className="rounded p-0.5 text-muted-foreground hover:text-foreground"
              >
                <X className="size-3" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 3. Values / Measures */}
      <div className="space-y-1.5 rounded-md border bg-background/80 p-2 shadow-2xs">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 font-semibold text-foreground text-[11px]">
            <Hash className="size-3.5 text-emerald-500" />
            <span>Показатели (что считаем)</span>
          </div>
          <Button
            size="sm"
            variant="ghost"
            className="h-5 px-1.5 text-[10px] text-emerald-600 hover:text-emerald-700 font-semibold"
            disabled={measures.length >= 8}
            onClick={() =>
              onAddMeasure({
                field: "",
                relation: null,
                aggregate: "count",
                alias: "Количество",
              })
            }
          >
            <Plus className="size-2.5 mr-0.5" />
            Метрика
          </Button>
        </div>

        <div className="min-h-12 space-y-1">
          {measures.map((m, idx) => (
            <div
              key={`${m.relation || "root"}:${m.field}-${idx}`}
              className="flex items-center gap-1.5 rounded bg-muted/50 px-1.5 py-1"
            >
              <div className="w-24 shrink-0">
                <Select
                  value={m.aggregate}
                  onValueChange={(val) => {
                    const nextVal = String(val || "count");
                    onUpdateMeasure(idx, {
                      ...m,
                      aggregate: nextVal,
                      alias: m.field
                        ? `${AGGREGATE_LABELS[nextVal] || nextVal} (${getFieldLabel(object, m)})`
                        : "Количество",
                    });
                  }}
                >
                  <SelectTrigger className="h-6 text-[10px]">
                    <SelectValue>{AGGREGATE_LABELS[m.aggregate] || m.aggregate}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(AGGREGATE_LABELS).map(([code, label]) => (
                      <SelectItem key={code} value={code} className="text-xs">
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <span
                className="flex-1 truncate font-medium text-foreground text-[11px]"
                title={m.field ? getFieldLabel(object, m) : "Все записи"}
              >
                {m.field ? getFieldLabel(object, m) : "Все записи"}
              </span>

              <button
                type="button"
                disabled={measures.length <= 1}
                onClick={() => onRemoveMeasure(idx)}
                className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-destructive disabled:opacity-30"
              >
                <X className="size-3" />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
