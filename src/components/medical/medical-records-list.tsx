import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  FileText,
  Paperclip,
  Pill,
  Thermometer,
  Weight,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { AnimalTypeIcon } from "@/components/clients/animal-type-icon";
import { petAgeLabel } from "@/components/medical/clinical-pet-header";
import { clinicalTextPreview } from "@/components/medical/clinical-rich-editor";
import {
  api,
  recordStatusBadge,
  recordTypeTint,
  recordTypes,
  type RecordRow,
} from "@/components/medical/medical-records-shared";
import { clinicTimezone } from "@/lib/clinic-time";
import { cn } from "@/lib/utils";

const pageSize = 50;
// eslint-disable-next-line react/only-export-components
export const listStatuses = ["draft", "completed", "archived"];
// eslint-disable-next-line react/only-export-components
export const dateParam = /^\d{4}-\d{2}-\d{2}$/;

const statusRail: Record<RecordRow["status"], string> = {
  draft: "border-l-amber-400",
  completed: "border-l-emerald-500",
  archived: "border-l-zinc-300 dark:border-l-zinc-600",
};

function parseRecordDate(value: string) {
  const parsed = new Date(
    /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)
      ? `${value.replace(" ", "T")}Z`
      : value,
  );
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function recordTime(value: string) {
  const parsed = parseRecordDate(value);
  if (!parsed) return "";
  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: clinicTimezone(),
    hour: "2-digit",
    minute: "2-digit",
  }).format(parsed);
}

// ключ дня в часовом поясе клиники: "YYYY-MM-DD"
function clinicDayKey(value: string) {
  const parsed = parseRecordDate(value);
  if (!parsed) return "unknown";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: clinicTimezone(),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(parsed);
  const get = (type: string) => parts.find((part) => part.type === type)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function todayKey() {
  return clinicDayKey(new Date().toISOString());
}
function yesterdayKey() {
  return clinicDayKey(new Date(Date.now() - 86_400_000).toISOString());
}

function shortDayLabel(key: string) {
  if (key === "unknown") return "Дата неизвестна";
  const parsed = new Date(`${key}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return key;
  const sameYear =
    parsed.getUTCFullYear() === new Date().getUTCFullYear();
  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: "UTC",
    day: "2-digit",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
  }).format(parsed).replace(".", "");
}

function dayGroupLabel(key: string) {
  if (key === todayKey()) return `Сегодня · ${shortDayLabel(key)}`;
  if (key === yesterdayKey()) return `Вчера · ${shortDayLabel(key)}`;
  return shortDayLabel(key);
}

// фильтры списка живут в query ссылки: переживают F5, прямой вход и возврат из карточки
// eslint-disable-next-line react/only-export-components
export function readListParamsFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const status = params.get("status") || "all";
  const recordType = params.get("recordType") || "all";
  const from = params.get("from") || "";
  const to = params.get("to") || "";
  return {
    query: params.get("query") || "",
    status: listStatuses.includes(status) ? status : "all",
    recordType: recordType in recordTypes ? recordType : "all",
    from: dateParam.test(from) ? from : "",
    to: dateParam.test(to) ? to : "",
    mine: params.get("mine") === "1",
    page: Math.max(1, Number(params.get("page")) || 1),
  };
}

// eslint-disable-next-line react/only-export-components
export function buildListQuery(state: {
  query: string;
  status: string;
  recordType: string;
  from: string;
  to: string;
  mine: boolean;
  page: number;
}) {
  const params = new URLSearchParams();
  if (state.query.trim()) params.set("query", state.query.trim());
  if (state.status !== "all") params.set("status", state.status);
  if (state.recordType !== "all") params.set("recordType", state.recordType);
  if (state.from) params.set("from", state.from);
  if (state.to) params.set("to", state.to);
  if (state.mine) params.set("mine", "1");
  if (state.page > 1) params.set("page", String(state.page));
  return params.toString();
}

function SkeletonRows() {
  return (
    <div className="divide-y">
      {Array.from({ length: 6 }).map((_, index) => (
        <div key={index} className="flex items-center gap-3 p-4">
          <div className="size-9 shrink-0 animate-pulse rounded-full bg-muted" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex items-center gap-2">
              <div className="h-3.5 w-28 animate-pulse rounded bg-muted" />
              <div className="h-3 w-16 animate-pulse rounded bg-muted" />
              <div className="h-3.5 w-1/2 animate-pulse rounded bg-muted" />
            </div>
            <div className="h-3 w-2/3 animate-pulse rounded bg-muted" />
          </div>
          <div className="h-5 w-20 animate-pulse rounded-full bg-muted" />
        </div>
      ))}
    </div>
  );
}

export interface MedicalRecordsFilters {
  query: string;
  status: string;
  recordType: string;
  from: string;
  to: string;
  mine: boolean;
  page: number;
}

export function MedicalRecordsList({
  navigate,
  selectedId = null,
  onSelect,
  onReset,
  filters,
  onFilters,
}: {
  navigate?: (path: string) => void;
  selectedId?: number | null;
  onSelect?: (row: RecordRow) => void;
  onReset?: () => void;
  filters: MedicalRecordsFilters;
  onFilters: {
    setQuery: (value: string) => void;
    setStatus: (value: string) => void;
    setRecordType: (value: string) => void;
    setFrom: (value: string) => void;
    setTo: (value: string) => void;
    setMine: (value: boolean) => void;
    setPage: (value: number | ((prev: number) => number)) => void;
  };
}) {
  const [items, setItems] = useState<RecordRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [focusIndex, setFocusIndex] = useState(-1);
  const rowRefs = useRef<Array<HTMLDivElement | null>>([]);

  const { query, status, recordType, from, to, mine, page } = filters;
  const setPage = onFilters.setPage;

  const toggleCollapsed = (key: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const groups = useMemo(() => {
    const map = new Map<string, RecordRow[]>();
    for (const item of items) {
      const key = clinicDayKey(item.createdAt);
      const list = map.get(key) || [];
      list.push(item);
      map.set(key, list);
    }
    return Array.from(map.entries()).map(([key, rows]) => ({ key, rows }));
  }, [items]);

  const visibleRows = useMemo(
    () => groups.flatMap((group) => (collapsed.has(group.key) ? [] : group.rows)),
    [groups, collapsed],
  );

  const moveFocus = (delta: number) => {
    if (!visibleRows.length) return;
    setFocusIndex((current) => {
      const next = current + delta;
      const clamped = Math.max(0, Math.min(visibleRows.length - 1, next));
      const element = rowRefs.current[clamped];
      if (element) {
        element.focus();
        element.scrollIntoView({ block: "nearest" });
      }
      return clamped;
    });
  };

  useEffect(() => {
    if (selectedId == null) return;
    const index = visibleRows.findIndex((item) => item.id === selectedId);
    if (index >= 0) {
      const element = rowRefs.current[index];
      if (element) element.scrollIntoView({ block: "nearest" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, groups]);

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      moveFocus(1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      moveFocus(-1);
    } else if (event.key === "Enter" && focusIndex >= 0 && visibleRows[focusIndex]) {
      event.preventDefault();
      selectRow(visibleRows[focusIndex]);
    }
  };

  const filtersActive =
    Boolean(query.trim()) ||
    status !== "all" ||
    recordType !== "all" ||
    Boolean(from) ||
    Boolean(to) ||
    mine;

  const queryString = useMemo(
    () => buildListQuery({ query, status, recordType, from, to, mine, page }),
    [query, status, recordType, from, to, mine, page],
  );

  useEffect(() => {
    if (!window.location.pathname.startsWith("/medical-records")) return;
    const url = `${window.location.pathname}${queryString ? `?${queryString}` : ""}`;
    if (window.location.pathname + window.location.search !== url) {
      window.history.replaceState({}, "", url);
    }
  }, [queryString]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set("query", query.trim());
      if (status !== "all") params.set("status", status);
      if (recordType !== "all") params.set("recordType", recordType);
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      if (mine) params.set("mine", "1");
      params.set("limit", String(pageSize));
      params.set("offset", String((page - 1) * pageSize));
      const data = await api<{ items: RecordRow[]; total: number }>(
        `/api/medical-records?${params}`,
      );
      setItems(data.items);
      setTotal(data.total);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Не удалось загрузить медкарты",
      );
    } finally {
      setLoading(false);
    }
  }, [query, status, recordType, from, to, mine, page]);

  useEffect(() => {
    const timer = setTimeout(load, 250);
    return () => clearTimeout(timer);
  }, [load]);

  const openRecord = (id: number) => {
    navigate?.(`/medical-records/${id}${queryString ? `?${queryString}` : ""}`);
  };

  const selectRow = (row: RecordRow) => {
    if (onSelect) onSelect(row);
    else openRecord(row.id);
  };

  return (
    <div className="space-y-4">
      {/* Лента записей, сгруппированная по дням */}
      <Card className="overflow-hidden shadow-xs">
        <CardContent className="p-0">
          {loading ? (
            <SkeletonRows />
          ) : (
            <div onKeyDown={handleKeyDown}>
              {/* Пустое состояние */}
              {items.length === 0 && (
                <div className="flex min-h-56 flex-col items-center justify-center gap-2 p-6 text-center">
                  <div className="flex size-10 items-center justify-center rounded-full bg-muted">
                    <FileText className="size-5 text-muted-foreground" />
                  </div>
                  <p className="text-sm font-medium">
                    {filtersActive
                      ? "По заданным фильтрам ничего не найдено"
                      : "Медицинские карты не найдены"}
                  </p>
                  <p className="max-w-xs text-xs text-muted-foreground">
                    {filtersActive
                      ? "Попробуйте изменить условия поиска или сбросить активные фильтры."
                      : "Медицинская карта формируется при оформлении или завершении приёма."}
                  </p>
                  {filtersActive && (
                    <Button variant="outline" size="sm" className="mt-1 h-8 text-xs" onClick={onReset}>
                      Сбросить фильтры
                    </Button>
                  )}
                </div>
              )}

              {/* Группы по дням */}
              {groups.map((group) => {
                const isCollapsed = collapsed.has(group.key);
                return (
                  <div key={group.key} className="border-b last:border-b-0">
                    <button
                      type="button"
                      onClick={() => toggleCollapsed(group.key)}
                      aria-expanded={!isCollapsed}
                      className={cn(
                        "flex w-full items-center justify-between gap-2 border-b bg-muted/70 px-4 py-2 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground backdrop-blur transition-colors hover:bg-muted/90 hover:text-foreground focus-visible:outline-none",
                        "sticky top-0 z-10",
                      )}
                    >
                      <span className="flex items-center gap-1.5">
                        <ChevronRight
                          className={cn(
                            "size-3.5 shrink-0 transition-transform",
                            !isCollapsed && "rotate-90",
                          )}
                        />
                        {dayGroupLabel(group.key)}
                      </span>
                      <span className="rounded-full bg-background/80 px-2 py-0.5 text-xs font-medium normal-case tracking-normal text-muted-foreground">
                        {group.rows.length}
                      </span>
                    </button>

                    {!isCollapsed && (
                      <div className="divide-y">
                        {group.rows.map((item, index) => {
                          const badge = recordStatusBadge(item.status);
                          const primaryDiag = clinicalTextPreview(item.diagnosis);
                          const complaintText = clinicalTextPreview(item.complaint || item.description);

                          return (
                            <div
                              key={item.id}
                              ref={(element) => { rowRefs.current[index] = element; }}
                              role="button"
                              tabIndex={0}
                              aria-current={selectedId === item.id ? "true" : undefined}
                              onClick={() => selectRow(item)}
                              onKeyDown={(event) => {
                                if (event.key === "Enter" || event.key === " ") {
                                  event.preventDefault();
                                  if (onSelect) onSelect(item);
                                  else openRecord(item.id);
                                }
                              }}
                              className={cn(
                                "group flex w-full cursor-pointer items-start gap-3 border-l-4 p-3.5 text-left transition-colors hover:bg-muted/30 focus-visible:bg-muted/40 focus-visible:outline-none sm:items-center",
                                statusRail[item.status],
                                selectedId === item.id && "bg-primary/5 hover:bg-primary/10",
                              )}
                            >
                              {/* Идентичность питомца */}
                              <AnimalTypeIcon type={item.petType} className="size-9 shrink-0" iconClassName="size-5" />

                              {/* Первая строка: кличка · возраст | диагноз */}
                              <div className="min-w-0 flex-1">
                                <div className="flex min-w-0 items-baseline gap-x-2">
                                  <span className="shrink-0 text-sm font-semibold text-foreground">
                                    {item.petName}
                                  </span>
                                  <span className="shrink-0 text-xs text-muted-foreground">
                                    {petAgeLabel(item.petBirthday)}
                                  </span>
                                  <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
                                    {primaryDiag || (
                                      <span className="font-normal text-muted-foreground">Диагноз не указан</span>
                                    )}
                                  </span>
                                </div>

                                {/* Вторая строка: время · тип · врач · владелец */}
                                <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
                                  <span className="tabular-nums">{recordTime(item.createdAt)}</span>
                                  <span className={cn("rounded-full px-1.5 py-0.5 text-[11px] font-semibold", recordTypeTint[item.recordType] || recordTypeTint.other)}>
                                    {recordTypes[item.recordType] || "Другое"}
                                  </span>
                                  <span className="truncate">{item.authorName || item.doctorName || "Врач не указан"}</span>
                                  <span className="truncate text-muted-foreground/80">
                                    · владелец{" "}
                                    <button
                                      type="button"
                                      onClick={(event) => {
                                        event.stopPropagation();
                                        navigate?.(`/clients/${item.clientId}`);
                                      }}
                                      className="rounded font-medium text-primary hover:underline focus-visible:outline-none"
                                    >
                                      {item.clientName}
                                    </button>
                                  </span>
                                </div>

                                {/* Микро-показатели и счётчики */}
                                {(item.weight != null || item.temperature != null || complaintText || item.itemsCount > 0 || item.addendaCount > 0 || item.attachmentsCount > 0) && (
                                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                    {complaintText && (
                                      <span className="line-clamp-1 max-w-[36ch] text-[11px] text-muted-foreground">
                                        {complaintText}
                                      </span>
                                    )}
                                    {item.weight != null && (
                                      <span className="inline-flex items-center gap-1 rounded-md bg-sky-500/10 px-1.5 py-0.5 text-[11px] font-semibold text-sky-700 dark:text-sky-400">
                                        <Weight className="size-3" />
                                        {item.weight.toLocaleString("ru-RU")} кг
                                      </span>
                                    )}
                                    {item.temperature != null && (
                                      <span className="inline-flex items-center gap-1 rounded-md bg-orange-500/10 px-1.5 py-0.5 text-[11px] font-semibold text-orange-700 dark:text-orange-400">
                                        <Thermometer className="size-3" />
                                        {item.temperature.toLocaleString("ru-RU")} °C
                                      </span>
                                    )}
                                    {item.itemsCount > 0 && (
                                      <span className="inline-flex items-center gap-1 rounded-md bg-muted/50 px-1.5 py-0.5 text-[11px] text-muted-foreground" title="Назначения">
                                        <Pill className="size-3" />
                                        {item.itemsCount}
                                      </span>
                                    )}
                                    {item.addendaCount > 0 && (
                                      <span className="inline-flex items-center gap-1 rounded-md bg-muted/50 px-1.5 py-0.5 text-[11px] text-muted-foreground" title="Дополнения">
                                        <FileText className="size-3" />
                                        {item.addendaCount}
                                      </span>
                                    )}
                                    {item.attachmentsCount > 0 && (
                                      <span className="inline-flex items-center gap-1 rounded-md bg-muted/50 px-1.5 py-0.5 text-[11px] text-muted-foreground" title="Вложения">
                                        <Paperclip className="size-3" />
                                        {item.attachmentsCount}
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>

                              {/* Статус + указатель открытия */}
                              <div className="flex shrink-0 items-center gap-2 self-start pt-1 sm:self-center sm:pt-0">
                                <span
                                  className={cn(
                                    "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold",
                                    badge.className,
                                  )}
                                >
                                  {badge.label}
                                </span>
                                <ChevronRight className="size-4 text-muted-foreground/40 transition-transform group-hover:translate-x-0.5 group-hover:text-muted-foreground" />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Пагинация */}
              {total > pageSize && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/10 px-4 py-3">
                  <p className="text-xs text-muted-foreground">
                    Показано {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} из {total}
                  </p>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 text-xs"
                      disabled={page === 1}
                      onClick={() => setPage((value) => Math.max(1, value - 1))}
                    >
                      <ChevronLeft className="size-3.5" />
                      Назад
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 text-xs"
                      disabled={page * pageSize >= total}
                      onClick={() => setPage((value) => value + 1)}
                    >
                      Дальше
                      <ChevronRight className="size-3.5" />
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
