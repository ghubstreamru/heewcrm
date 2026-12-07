import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Calendar,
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
import { AnimalTypeIcon } from "@/components/clients/animal-type-icon";
import { animalTypeLabel } from "@/components/clients/animal-type-data";
import { petAgeLabel } from "@/components/medical/clinical-pet-header";
import { clinicalTextPreview } from "@/components/medical/clinical-rich-editor";
import {
  api,
  cleanDoctorName,
  pluralRu,
  recordStatusBadge,
  recordTypes,
  type MedicalRecordsSummary,
  type RecordRow,
} from "@/components/medical/medical-records-shared";
import { clinicTimezone, formatIsoDateRu } from "@/lib/clinic-time";
import { cn } from "@/lib/utils";

const pageSize = 50;
// eslint-disable-next-line react/only-export-components
export const listStatuses = ["draft", "completed", "archived"];
// eslint-disable-next-line react/only-export-components
export const dateParam = /^\d{4}-\d{2}-\d{2}$/;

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

function dayGroupLabel(key: string) {
  if (key === "unknown") return "Дата неизвестна";
  const formatted = formatIsoDateRu(key);
  if (key === todayKey()) return `Сегодня · ${formatted}`;
  if (key === yesterdayKey()) return `Вчера · ${formatted}`;
  return formatted;
}

// Фильтры списка живут в query ссылки: переживают F5, прямой вход и возврат из карточки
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
    <div className="divide-y divide-[#EEF0F3]">
      {Array.from({ length: 6 }).map((_, index) => (
        <div key={index} className="flex items-center gap-3 px-4 py-3.5">
          <div className="size-9 shrink-0 animate-pulse rounded-full bg-[#F2F4F7]" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex items-center gap-2">
              <div className="h-3.5 w-24 animate-pulse rounded bg-[#F2F4F7]" />
              <div className="h-3.5 w-1/2 animate-pulse rounded bg-[#F2F4F7]" />
            </div>
            <div className="h-3 w-2/3 animate-pulse rounded bg-[#F2F4F7]" />
          </div>
          <div className="h-4 w-16 animate-pulse rounded bg-[#F2F4F7]" />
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
  onLoaded,
  filters,
  onFilters,
}: {
  navigate?: (path: string) => void;
  selectedId?: number | null;
  onSelect?: (row: RecordRow) => void;
  onReset?: () => void;
  onLoaded?: (payload: {
    items: RecordRow[];
    total: number;
    summary?: MedicalRecordsSummary;
  }) => void;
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
  const onLoadedRef = useRef(onLoaded);
  onLoadedRef.current = onLoaded;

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

  const visibleIndexById = useMemo(() => {
    const map = new Map<number, number>();
    visibleRows.forEach((row, idx) => map.set(row.id, idx));
    return map;
  }, [visibleRows]);

  const moveFocus = (delta: number) => {
    if (!visibleRows.length) return;
    setFocusIndex((current) => {
      const base =
        current >= 0
          ? current
          : selectedId != null
            ? (visibleIndexById.get(selectedId) ?? 0)
            : 0;
      const clamped = Math.max(0, Math.min(visibleRows.length - 1, base + delta));
      const element = rowRefs.current[clamped];
      if (element) {
        element.focus();
        element.scrollIntoView({ block: "nearest" });
      }
      if (onSelect && visibleRows[clamped]) {
        onSelect(visibleRows[clamped]);
      }
      return clamped;
    });
  };

  useEffect(() => {
    if (selectedId == null) return;
    const index = visibleIndexById.get(selectedId);
    if (index != null) {
      setFocusIndex(index);
      const element = rowRefs.current[index];
      if (element) element.scrollIntoView({ block: "nearest" });
    }
  }, [selectedId, visibleIndexById]);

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
      const data = await api<{
        items: RecordRow[];
        total: number;
        summary?: MedicalRecordsSummary;
      }>(`/api/medical-records?${params}`);
      setItems(data.items);
      setTotal(data.total);
      onLoadedRef.current?.({
        items: data.items,
        total: data.total,
        summary: data.summary,
      });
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
    const timer = setTimeout(load, 220);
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
    <div className="overflow-hidden rounded-[10px] border border-[#E4E7EC] bg-white">
      {loading ? (
        <SkeletonRows />
      ) : (
        <div onKeyDown={handleKeyDown}>
          {items.length === 0 && (
            <div className="flex min-h-72 flex-col items-center justify-center gap-2.5 px-6 py-10 text-center">
              <div className="flex size-10 items-center justify-center rounded-full bg-[#F6F7F8] text-[#525866]">
                <FileText className="size-5" />
              </div>
              <p
                className="text-[15px] font-semibold text-[#111318]"
                style={{ fontFamily: "var(--font-heading)" }}
              >
                {filtersActive
                  ? "По заданным фильтрам записи не найдены"
                  : "Медицинских карт пока нет"}
              </p>
              <p className="max-w-sm text-[13px] text-[#525866]">
                {filtersActive
                  ? "Измените поисковый запрос или сбросьте активные фильтры, чтобы увидеть все записи."
                  : "Медкарта создаётся автоматически при начале приёма в расписании."}
              </p>
              <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
                {filtersActive ? (
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-[34px] border-[#E4E7EC] bg-white text-[13px] text-[#111318] hover:bg-[#FAFBFB]"
                    onClick={onReset}
                  >
                    Сбросить фильтры
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    className="h-[34px] bg-[#111318] text-[13px] text-white hover:bg-[#232732]"
                    onClick={() => navigate?.("/appointments")}
                  >
                    <Calendar className="size-3.5" />
                    Перейти в расписание
                  </Button>
                )}
              </div>
            </div>
          )}

          {groups.map((group) => {
            const isCollapsed = collapsed.has(group.key);
            return (
              <div key={group.key} className="border-b border-[#EEF0F3] last:border-b-0">
                <button
                  type="button"
                  onClick={() => toggleCollapsed(group.key)}
                  aria-expanded={!isCollapsed}
                  className="sticky top-0 z-10 flex w-full items-center justify-between gap-2 border-b border-[#EEF0F3] bg-[#FAFBFB] px-4 py-2 text-left text-[12px] font-semibold text-[#525866] transition-colors hover:bg-[#F2F4F7] hover:text-[#111318] focus-visible:outline-none"
                >
                  <span className="flex items-center gap-1.5 tabular-nums">
                    <ChevronRight
                      className={cn(
                        "size-3.5 shrink-0 text-[#868C98] transition-transform",
                        !isCollapsed && "rotate-90",
                      )}
                    />
                    {dayGroupLabel(group.key)}
                  </span>
                  <span className="text-[11px] font-medium tabular-nums text-[#868C98]">
                    {pluralRu(group.rows.length, "запись", "записи", "записей")}
                  </span>
                </button>

                {!isCollapsed && (
                  <div className="divide-y divide-[#EEF0F3]">
                    {group.rows.map((item) => {
                      const badge = recordStatusBadge(item.status);
                      const primaryDiag = clinicalTextPreview(item.diagnosis);
                      const complaintText = clinicalTextPreview(
                        item.complaint || item.description,
                      );
                      const doctorName =
                        cleanDoctorName(item.authorName || item.doctorName) ||
                        "Врач не указан";
                      const petAge = item.petBirthday ? petAgeLabel(item.petBirthday) : "";
                      const petKind = animalTypeLabel(item.petType);
                      const isSelected = selectedId === item.id;
                      const globalIndex = visibleIndexById.get(item.id) ?? -1;

                      return (
                        <div
                          key={item.id}
                          ref={(element) => {
                            if (globalIndex >= 0) rowRefs.current[globalIndex] = element;
                          }}
                          role="button"
                          tabIndex={0}
                          aria-current={isSelected ? "true" : undefined}
                          onClick={() => selectRow(item)}
                          onDoubleClick={() => openRecord(item.id)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter" || event.key === " ") {
                              event.preventDefault();
                              selectRow(item);
                            }
                          }}
                          className={cn(
                            "group flex w-full cursor-pointer items-start gap-3 px-4 py-3 text-left transition-colors focus-visible:bg-[#F5FAF9] focus-visible:outline-none",
                            isSelected
                              ? "bg-[#F5FAF9]"
                              : "bg-white hover:bg-[#FAFBFB]",
                          )}
                        >
                          <AnimalTypeIcon
                            type={item.petType}
                            className="mt-0.5 size-8 shrink-0"
                            iconClassName="size-4"
                          />

                          <div className="min-w-0 flex-1">
                            {/* Строка 1: Питомец + диагноз + статус */}
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                                <span
                                  className={cn(
                                    "shrink-0 text-[13.5px] font-semibold",
                                    isSelected ? "text-[#0F766E]" : "text-[#111318]",
                                  )}
                                >
                                  {item.petName}
                                </span>
                                {(petKind || petAge) && (
                                  <span className="shrink-0 text-[12px] text-[#868C98]">
                                    {[petKind, petAge].filter(Boolean).join(" · ")}
                                  </span>
                                )}
                              </div>

                              <span
                                className={cn(
                                  "inline-flex shrink-0 items-center gap-1.5 pt-0.5 text-[12px] font-medium",
                                  badge.textClassName,
                                )}
                              >
                                <span
                                  className={cn(
                                    "size-1.5 rounded-full",
                                    badge.dotClassName,
                                  )}
                                />
                                {badge.label}
                              </span>
                            </div>

                            {/* Строка 2: Диагноз или чистая выжимка жалоб */}
                            <p className="mt-0.5 line-clamp-1 text-[13px] font-medium text-[#111318]">
                              {primaryDiag || (
                                <span className="font-normal text-[#868C98]">
                                  {complaintText || "Диагноз не указан"}
                                </span>
                              )}
                            </p>

                            {/* Строка 3: Время · Тип · Врач · Владелец */}
                            <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px] text-[#525866]">
                              <span className="tabular-nums text-[#868C98]">
                                {recordTime(item.createdAt)}
                              </span>
                              <span className="text-[#D0D5DD]">·</span>
                              <span>{recordTypes[item.recordType] || "Другое"}</span>
                              <span className="text-[#D0D5DD]">·</span>
                              <span className="truncate">{doctorName}</span>
                              <span className="text-[#D0D5DD]">·</span>
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  navigate?.(`/clients/${item.clientId}`);
                                }}
                                className="truncate font-medium text-[#0F766E] hover:underline focus-visible:outline-none"
                              >
                                {item.clientName}
                              </button>
                            </div>

                            {/* Строка 4: Сдержанные показатели и счётчики */}
                            {(item.weight != null ||
                              item.temperature != null ||
                              item.itemsCount > 0 ||
                              item.addendaCount > 0 ||
                              item.attachmentsCount > 0) && (
                              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] tabular-nums text-[#525866]">
                                {item.weight != null && (
                                  <span className="inline-flex items-center gap-1 rounded bg-[#F6F7F8] px-1.5 py-0.5 font-medium">
                                    <Weight className="size-3 text-[#868C98]" />
                                    {item.weight.toLocaleString("ru-RU")} кг
                                  </span>
                                )}
                                {item.temperature != null && (
                                  <span className="inline-flex items-center gap-1 rounded bg-[#F6F7F8] px-1.5 py-0.5 font-medium">
                                    <Thermometer className="size-3 text-[#868C98]" />
                                    {item.temperature.toLocaleString("ru-RU")} °C
                                  </span>
                                )}
                                {item.itemsCount > 0 && (
                                  <span
                                    className="inline-flex items-center gap-1 rounded bg-[#F6F7F8] px-1.5 py-0.5"
                                    title="Назначения"
                                  >
                                    <Pill className="size-3 text-[#868C98]" />
                                    {item.itemsCount}
                                  </span>
                                )}
                                {item.addendaCount > 0 && (
                                  <span
                                    className="inline-flex items-center gap-1 rounded bg-[#F6F7F8] px-1.5 py-0.5"
                                    title="Дополнения"
                                  >
                                    <FileText className="size-3 text-[#868C98]" />
                                    {item.addendaCount}
                                  </span>
                                )}
                                {item.attachmentsCount > 0 && (
                                  <span
                                    className="inline-flex items-center gap-1 rounded bg-[#F6F7F8] px-1.5 py-0.5"
                                    title="Вложения"
                                  >
                                    <Paperclip className="size-3 text-[#868C98]" />
                                    {item.attachmentsCount}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}

          {total > pageSize && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EEF0F3] bg-[#FAFBFB] px-4 py-2.5">
              <p className="text-[12px] tabular-nums text-[#525866]">
                Показано {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} из{" "}
                {pluralRu(total, "записи", "записей", "записей")}
              </p>
              <div className="flex gap-1.5">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 border-[#E4E7EC] bg-white text-[12px] text-[#111318] hover:bg-[#F2F4F7]"
                  disabled={page === 1}
                  onClick={() => setPage((value) => Math.max(1, value - 1))}
                >
                  <ChevronLeft className="size-3.5" />
                  Назад
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 border-[#E4E7EC] bg-white text-[12px] text-[#111318] hover:bg-[#F2F4F7]"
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
    </div>
  );
}
