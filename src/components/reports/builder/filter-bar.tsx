import { useState, useMemo } from "react";
import { Calendar, Filter, Plus, Trash2 } from "lucide-react";
import type { ReportObject, FilterCondition, Ref } from "./types";
import { DATE_PRESETS, type DatePresetCode } from "./date-presets";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { getFieldLabel } from "./builder-utils";

interface FilterBarProps {
  object?: ReportObject;
  conditions: FilterCondition[];
  onAddCondition: (cond: FilterCondition) => void;
  onUpdateCondition: (index: number, cond: FilterCondition) => void;
  onRemoveCondition: (index: number) => void;
  onClearConditions: () => void;
  // Date period helper
  datePreset: DatePresetCode;
  onDatePresetChange: (preset: DatePresetCode, dateFieldRef: Ref) => void;
  currentDateField?: Ref | null;
  customStartDate?: string;
  customEndDate?: string;
  onCustomDateChange?: (start: string, end: string) => void;
}

const OPERATOR_LABELS: Record<string, string> = {
  eq: "Равно",
  neq: "Не равно",
  contains: "Содержит",
  gt: "Больше",
  gte: "От (>=)",
  lt: "До (<)",
  lte: "Меньше или равно",
  is_empty: "Не заполнено",
  is_not_empty: "Заполнено",
};

export function FilterBar({
  object,
  conditions,
  onAddCondition,
  onUpdateCondition,
  onRemoveCondition,
  onClearConditions,
  datePreset,
  onDatePresetChange,
  currentDateField,
  customStartDate,
  customEndDate,
  onCustomDateChange,
}: FilterBarProps) {
  const [isFilterTrayOpen, setIsFilterTrayOpen] = useState(false);

  const dateFields = useMemo(() => {
    if (!object) return [];
    const list: Array<{ field: string; relation: string | null; label: string }> = [];
    object.fields.forEach((f) => {
      if (["date", "datetime"].includes(f.dataType)) {
        list.push({ field: f.code, relation: null, label: f.label });
      }
    });
    object.relations.forEach((rel) => {
      rel.fields.forEach((f) => {
        if (["date", "datetime"].includes(f.dataType)) {
          list.push({
            field: f.code,
            relation: rel.code,
            label: `${rel.label} → ${f.label}`,
          });
        }
      });
    });
    return list;
  }, [object]);

  // Default date field: starts_at, created_at, appointment_at, or invoice_date
  const activeDateField = useMemo(() => {
    if (currentDateField) return currentDateField;
    const preferred = dateFields.find((f) =>
      ["appointment_at", "starts_at", "created_at", "invoice_date"].includes(f.field)
    );
    return preferred
      ? { field: preferred.field, relation: preferred.relation }
      : dateFields[0]
      ? { field: dateFields[0].field, relation: dateFields[0].relation }
      : null;
  }, [currentDateField, dateFields]);

  if (!object) return null;

  const currentPresetLabel =
    DATE_PRESETS.find((p) => p.code === datePreset)?.label || "Период";

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card/70 px-3 py-1.5 text-xs shadow-2xs backdrop-blur">
        {/* Left: Quick Date Preset */}
        <div className="flex flex-wrap items-center gap-2">
          {dateFields.length > 0 && activeDateField && (
            <div className="flex items-center gap-1.5 rounded-md border bg-muted/40 px-2 py-1">
              <Calendar className="size-3.5 text-blue-500 shrink-0" />
              <span className="text-[11px] text-muted-foreground font-medium">Период:</span>

              <Select
                value={datePreset}
                onValueChange={(val) => {
                  if (val) onDatePresetChange(val as DatePresetCode, activeDateField);
                }}
              >
                <SelectTrigger className="h-6 border-none bg-transparent px-1 font-semibold shadow-none focus:ring-0 text-xs text-foreground">
                  <SelectValue>{currentPresetLabel}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {DATE_PRESETS.map((p) => (
                    <SelectItem key={p.code} value={p.code} className="text-xs">
                      {p.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {datePreset === "custom" && (
                <div className="flex items-center gap-1 pl-1 border-l">
                  <Input
                    type="date"
                    value={customStartDate || ""}
                    onChange={(e) =>
                      onCustomDateChange?.(e.target.value, customEndDate || "")
                    }
                    className="h-6 w-28 px-1 text-[11px]"
                  />
                  <span className="text-muted-foreground">—</span>
                  <Input
                    type="date"
                    value={customEndDate || ""}
                    onChange={(e) =>
                      onCustomDateChange?.(customStartDate || "", e.target.value)
                    }
                    className="h-6 w-28 px-1 text-[11px]"
                  />
                </div>
              )}

              {dateFields.length > 1 && (
                <Popover>
                  <PopoverTrigger render={<button type="button" className="text-[11px] text-muted-foreground underline hover:text-foreground font-medium"/>}>
                    ({getFieldLabel(object, activeDateField)})
                  </PopoverTrigger>
                  <PopoverContent align="start" className="w-56 p-1 text-xs">
                    <div className="px-2 py-1 text-[10px] font-semibold text-muted-foreground uppercase">
                      Поле даты для фильтра
                    </div>
                    {dateFields.map((df) => (
                      <Button
                        key={`${df.relation || "root"}:${df.field}`}
                        variant="ghost"
                        size="sm"
                        className="h-7 w-full justify-start text-xs font-normal"
                        onClick={() =>
                          onDatePresetChange(datePreset, {
                            field: df.field,
                            relation: df.relation,
                          })
                        }
                      >
                        {df.label}
                      </Button>
                    ))}
                  </PopoverContent>
                </Popover>
              )}
            </div>
          )}

          {/* Conditions count indicator button */}
          <Button
            size="sm"
            variant={isFilterTrayOpen ? "secondary" : "outline"}
            className={`h-7 gap-1.5 text-xs ${
              conditions.length > 0 ? "border-amber-500/50 text-foreground" : "text-muted-foreground"
            }`}
            onClick={() => setIsFilterTrayOpen(!isFilterTrayOpen)}
          >
            <Filter className="size-3.5 text-amber-500" />
            <span>Доп. условия:</span>
            <span className="font-semibold text-foreground">
              {conditions.length > 0 ? `${conditions.length}` : "Нет"}
            </span>
          </Button>
        </div>

        {/* Right: Quick Add Condition */}
        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant="ghost"
            className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
            onClick={() => {
              const defaultField = object.fields[0];
              if (defaultField) {
                onAddCondition({
                  field: defaultField.code,
                  relation: null,
                  operator: "eq",
                  value: "",
                });
                setIsFilterTrayOpen(true);
              }
            }}
          >
            <Plus className="size-3 mr-1 text-primary" />
            Добавить условие
          </Button>
        </div>
      </div>

      {/* Expandable Tray for custom filter conditions */}
      {isFilterTrayOpen && (
        <div className="rounded-lg border border-border/80 bg-background p-3 text-xs shadow-2xs space-y-2">
          <div className="flex items-center justify-between border-b pb-2">
            <span className="font-semibold tracking-tight text-foreground">
              Условия фильтрации ({conditions.length})
            </span>
            {conditions.length > 0 && (
              <Button
                size="sm"
                variant="ghost"
                className="h-6 text-[11px] text-destructive hover:text-destructive"
                onClick={onClearConditions}
              >
                Очистить все
              </Button>
            )}
          </div>

          {conditions.length === 0 ? (
            <div className="py-4 text-center text-muted-foreground text-[11px]">
              Дополнительных условий пока нет. Нажмите «Добавить условие» выше или выберите нужное поле в левой палитре.
            </div>
          ) : (
            <div className="space-y-1.5">
              {conditions.map((cond, index) => {
                const targetField = cond.relation
                  ? object.relations.find((r) => r.code === cond.relation)?.fields.find((f) => f.code === cond.field)
                  : object.fields.find((f) => f.code === cond.field);

                const hasOptions = targetField?.dataType === "select" && Array.isArray(targetField.options);

                return (
                  <div key={index} className="flex flex-wrap items-center gap-1.5 rounded-md border bg-muted/20 p-1.5">
                    {/* Field label */}
                    <div className="w-44 font-medium text-foreground text-xs truncate">
                      {getFieldLabel(object, cond)}
                    </div>

                    {/* Operator */}
                    <div className="w-32 shrink-0">
                      <Select
                        value={cond.operator}
                        onValueChange={(val) => {
                          if (val) onUpdateCondition(index, { ...cond, operator: val });
                        }}
                      >
                        <SelectTrigger className="h-7 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {Object.entries(OPERATOR_LABELS).map(([code, label]) => (
                            <SelectItem key={code} value={code} className="text-xs">
                              {label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    {/* Value Input */}
                    {!["is_empty", "is_not_empty"].includes(cond.operator) && (
                      <div className="flex-1 min-w-[140px]">
                        {hasOptions ? (
                          <Select
                            value={String(cond.value ?? "")}
                            onValueChange={(val) =>
                              onUpdateCondition(index, { ...cond, value: val ?? "" })
                            }
                          >
                            <SelectTrigger className="h-7 text-xs">
                              <SelectValue placeholder="Выберите значение" />
                            </SelectTrigger>
                            <SelectContent>
                              {targetField.options?.map((opt) => (
                                <SelectItem key={opt.code} value={opt.code} className="text-xs">
                                  {opt.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : (
                          <Input
                            value={String(cond.value ?? "")}
                            onChange={(e) =>
                              onUpdateCondition(index, { ...cond, value: e.target.value })
                            }
                            placeholder="Значение..."
                            className="h-7 text-xs"
                          />
                        )}
                      </div>
                    )}

                    <Button
                      size="icon-sm"
                      variant="ghost"
                      className="size-7 text-muted-foreground hover:text-destructive"
                      onClick={() => onRemoveCondition(index)}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
