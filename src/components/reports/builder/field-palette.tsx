import { useState, useMemo } from "react";
import {
  Calendar,
  ChevronDown,
  ChevronRight,
  CircleDollarSign,
  Hash,
  Link2,
  Plus,
  Search,
  Tag,
  Type,
} from "lucide-react";
import type { ReportObject, Relation } from "./types";
import { Input } from "@/components/ui/input";

interface FieldPaletteProps {
  object?: ReportObject;
  mode: "aggregate" | "list";
  onAddColumn?: (ref: { field: string; relation?: string | null }) => void;
  onAddRowDimension?: (ref: { field: string; relation?: string | null }) => void;
  onAddColumnDimension?: (ref: { field: string; relation?: string | null }) => void;
  onAddMeasure?: (ref: { field: string; relation?: string | null; aggregate: string }) => void;
  onAddFilter?: (ref: { field: string; relation?: string | null }) => void;
}

function FieldIcon({ dataType }: { dataType: string }) {
  switch (dataType) {
    case "money":
      return <CircleDollarSign className="size-3.5 text-emerald-500 shrink-0" />;
    case "number":
    case "percent":
    case "integer":
    case "float":
      return <Hash className="size-3.5 text-blue-500 shrink-0" />;
    case "date":
    case "datetime":
      return <Calendar className="size-3.5 text-amber-500 shrink-0" />;
    case "select":
      return <Tag className="size-3.5 text-purple-500 shrink-0" />;
    default:
      return <Type className="size-3.5 text-slate-400 shrink-0" />;
  }
}

function fieldTypeBadge(dataType: string): string {
  switch (dataType) {
    case "money":
      return "деньги";
    case "number":
    case "integer":
    case "float":
      return "число";
    case "percent":
      return "%";
    case "date":
    case "datetime":
      return "дата";
    case "select":
      return "список";
    case "boolean":
      return "да/нет";
    default:
      return "текст";
  }
}

export function FieldPalette({
  object,
  mode,
  onAddColumn,
  onAddRowDimension,
  onAddColumnDimension,
  onAddMeasure,
  onAddFilter,
}: FieldPaletteProps) {
  const [search, setSearch] = useState("");
  const [expandedRelations, setExpandedRelations] = useState<Record<string, boolean>>({});

  const toggleRelation = (code: string) => {
    setExpandedRelations((prev) => ({ ...prev, [code]: !prev[code] }));
  };

  const isNumeric = (dt: string) => ["number", "money", "percent", "integer", "float"].includes(dt);

  const filteredFields = useMemo(() => {
    if (!object) return [];
    const query = search.trim().toLowerCase();
    if (!query) return object.fields;
    return object.fields.filter(
      (f) => f.label.toLowerCase().includes(query) || f.code.toLowerCase().includes(query)
    );
  }, [object, search]);

  const filteredRelations = useMemo(() => {
    if (!object) return [];
    const query = search.trim().toLowerCase();
    if (!query) return object.relations;
    return object.relations
      .map((rel) => {
        const matchesRel = rel.label.toLowerCase().includes(query) || rel.targetLabel.toLowerCase().includes(query);
        const matchingFields = rel.fields.filter(
          (f) => f.label.toLowerCase().includes(query) || f.code.toLowerCase().includes(query)
        );
        if (matchesRel || matchingFields.length > 0) {
          return {
            ...rel,
            fields: matchesRel ? rel.fields : matchingFields,
          };
        }
        return null;
      })
      .filter((r): r is Relation => r !== null);
  }, [object, search]);

  if (!object) {
    return (
      <div className="p-4 text-center text-xs text-muted-foreground">
        Выберите раздел отчёта для просмотра доступных полей.
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col border-r bg-card/40 text-xs">
      <div className="p-2 border-b bg-muted/20">
        <div className="relative">
          <Search className="absolute left-2 top-2 size-3.5 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Поиск полей и связей..."
            className="h-7 pl-7 text-xs bg-background"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-3 divide-y divide-border/40">
        {/* Direct Object Fields */}
        <div className="space-y-1 pt-1 first:pt-0">
          <div className="flex items-center justify-between px-1 py-0.5">
            <span className="font-semibold text-[11px] uppercase tracking-wider text-muted-foreground">
              Поля {object.pluralLabel} ({filteredFields.length})
            </span>
          </div>

          <div className="space-y-1">
            {filteredFields.map((field) => {
              const numeric = isNumeric(field.dataType);
              return (
                <div
                  key={field.code}
                  className="flex flex-col gap-1 rounded border border-border/30 bg-background/60 p-1.5 hover:border-border hover:bg-background transition-colors"
                >
                  <div className="flex min-w-0 items-center justify-between gap-1">
                    <div className="flex min-w-0 items-center gap-1.5 flex-1">
                      <FieldIcon dataType={field.dataType} />
                      <span className="truncate text-foreground font-medium text-xs" title={field.label}>
                        {field.label}
                      </span>
                    </div>
                    <span className="shrink-0 text-[10px] text-muted-foreground font-mono bg-muted/60 px-1 py-0.2 rounded">
                      {fieldTypeBadge(field.dataType)}
                    </span>
                  </div>

                  {/* Explicit intuitive action buttons */}
                  <div className="flex flex-wrap items-center gap-1 pt-0.5 border-t border-border/20">
                    {mode === "list" ? (
                      <button
                        type="button"
                        onClick={() => onAddColumn?.({ field: field.code, relation: null })}
                        className="inline-flex items-center gap-0.5 rounded bg-muted/80 px-1.5 py-0.5 text-[10px] font-medium text-foreground hover:bg-primary/15 hover:text-primary transition-colors"
                      >
                        <Plus className="size-2.5" />
                        Колонка
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => onAddRowDimension?.({ field: field.code, relation: null })}
                          className="inline-flex items-center gap-0.5 rounded bg-muted/80 px-1.5 py-0.5 text-[10px] font-medium text-foreground hover:bg-indigo-50 dark:hover:bg-indigo-950/40 hover:text-indigo-600 transition-colors"
                        >
                          <Plus className="size-2.5" />
                          Строка
                        </button>
                        <button
                          type="button"
                          onClick={() => onAddColumnDimension?.({ field: field.code, relation: null })}
                          className="inline-flex items-center gap-0.5 rounded bg-muted/80 px-1.5 py-0.5 text-[10px] font-medium text-foreground hover:bg-blue-50 dark:hover:bg-blue-950/40 hover:text-blue-600 transition-colors"
                        >
                          <Plus className="size-2.5" />
                          Столбец
                        </button>
                        {numeric && (
                          <button
                            type="button"
                            onClick={() =>
                              onAddMeasure?.({
                                field: field.code,
                                relation: null,
                                aggregate: "sum",
                              })
                            }
                            className="inline-flex items-center gap-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-600 hover:bg-emerald-100 transition-colors"
                          >
                            <Plus className="size-2.5" />
                            Сумма
                          </button>
                        )}
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => onAddFilter?.({ field: field.code, relation: null })}
                      className="inline-flex items-center gap-0.5 rounded bg-amber-50 dark:bg-amber-950/40 px-1.5 py-0.5 text-[10px] font-medium text-amber-600 hover:bg-amber-100 transition-colors ml-auto"
                    >
                      Фильтр
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Relations */}
        {filteredRelations.length > 0 && (
          <div className="space-y-1 pt-2">
            <div className="flex items-center justify-between px-1 py-0.5">
              <span className="font-semibold text-[11px] uppercase tracking-wider text-muted-foreground">
                Связанные данные ({filteredRelations.length})
              </span>
            </div>

            <div className="space-y-1">
              {filteredRelations.map((relation) => {
                const isExpanded = Boolean(expandedRelations[relation.code] || search.trim());
                return (
                  <div key={relation.code} className="rounded border border-border/50 bg-background/50">
                    <button
                      type="button"
                      onClick={() => toggleRelation(relation.code)}
                      className="flex w-full items-center justify-between px-2 py-1.5 text-left font-medium text-muted-foreground hover:text-foreground"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Link2 className="size-3 text-indigo-500 shrink-0" />
                        <span className="truncate text-foreground text-[11px]">
                          {relation.label}
                        </span>
                        <span className="text-[10px] text-muted-foreground font-mono">
                          ({relation.fields.length})
                        </span>
                      </div>
                      {isExpanded ? (
                        <ChevronDown className="size-3 shrink-0 text-muted-foreground" />
                      ) : (
                        <ChevronRight className="size-3 shrink-0 text-muted-foreground" />
                      )}
                    </button>

                    {isExpanded && (
                      <div className="border-t border-border/40 p-1.5 space-y-1 bg-muted/10">
                        {relation.fields.map((field) => {
                          const numeric = isNumeric(field.dataType);
                          return (
                            <div
                              key={`${relation.code}:${field.code}`}
                              className="flex flex-col gap-1 rounded border border-border/30 bg-background/80 p-1.5"
                            >
                              <div className="flex min-w-0 items-center justify-between gap-1">
                                <div className="flex min-w-0 items-center gap-1.5 flex-1">
                                  <FieldIcon dataType={field.dataType} />
                                  <span className="truncate text-foreground text-xs" title={field.label}>
                                    {field.label}
                                  </span>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-1 pt-0.5 border-t border-border/20">
                                {mode === "list" ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onAddColumn?.({
                                        field: field.code,
                                        relation: relation.code,
                                      })
                                    }
                                    className="inline-flex items-center gap-0.5 rounded bg-muted/80 px-1.5 py-0.5 text-[10px] font-medium text-foreground hover:bg-primary/15 hover:text-primary transition-colors"
                                  >
                                    <Plus className="size-2.5" />
                                    Колонка
                                  </button>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onAddRowDimension?.({
                                          field: field.code,
                                          relation: relation.code,
                                        })
                                      }
                                      className="inline-flex items-center gap-0.5 rounded bg-muted/80 px-1.5 py-0.5 text-[10px] font-medium text-foreground hover:bg-indigo-50 dark:hover:bg-indigo-950/40 hover:text-indigo-600 transition-colors"
                                    >
                                      <Plus className="size-2.5" />
                                      Строка
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onAddColumnDimension?.({
                                          field: field.code,
                                          relation: relation.code,
                                        })
                                      }
                                      className="inline-flex items-center gap-0.5 rounded bg-muted/80 px-1.5 py-0.5 text-[10px] font-medium text-foreground hover:bg-blue-50 dark:hover:bg-blue-950/40 hover:text-blue-600 transition-colors"
                                    >
                                      <Plus className="size-2.5" />
                                      Столбец
                                    </button>
                                    {numeric && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          onAddMeasure?.({
                                            field: field.code,
                                            relation: relation.code,
                                            aggregate: "sum",
                                          })
                                        }
                                        className="inline-flex items-center gap-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-600 hover:bg-emerald-100 transition-colors"
                                      >
                                        <Plus className="size-2.5" />
                                        Сумма
                                      </button>
                                    )}
                                  </>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    onAddFilter?.({
                                      field: field.code,
                                      relation: relation.code,
                                    })
                                  }
                                  className="inline-flex items-center gap-0.5 rounded bg-amber-50 dark:bg-amber-950/40 px-1.5 py-0.5 text-[10px] font-medium text-amber-600 hover:bg-amber-100 transition-colors ml-auto"
                                >
                                  Фильтр
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
