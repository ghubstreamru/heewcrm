import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  ArrowLeft, ArrowRight, ArrowUp, CalendarDays, Columns3,
  KanbanSquare, ListFilter, Loader2, Pin, Plus, Rows3,
  Save, Star, Table2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { RecordActionsMenu, type RecordAction } from "@/components/ui/record-actions-menu";
import { useAuth } from "@/context/auth-context";
import { cn } from "@/lib/utils";

export interface MetadataViewField {
  id: string;
  code: string;
  label: string;
  dataType: string;
  valueSource: string;
  isProtected: number;
}
export interface ViewColumnConfig {
  fieldCode: string;
  order: number;
  width: number;
  visible: boolean;
  frozen: "none" | "left";
}
export interface ViewFilterConfig {
  fieldCode: string;
  dataType?: string;
  operator: string;
  value: unknown;
}
export interface ViewSortConfig { fieldCode: string; direction: "asc" | "desc"; }
export interface MetadataViewDefinition {
  id: string;
  objectId: string;
  type: "table" | "kanban" | "calendar";
  ownerMembershipId: number;
  visibility: "personal" | "shared";
  name: string;
  icon: string;
  position: number;
  columns: ViewColumnConfig[];
  filters: ViewFilterConfig[];
  sorts: ViewSortConfig[];
  group: { fieldCode?: string; direction?: "asc" | "desc" };
  rendererConfig: { groupFieldCode?: string; dateFieldCode?: string; titleFieldCode?: string };
  isFavorite: boolean;
  isPinned: boolean;
  status: string;
}
interface SchemaResponse {
  object: { id: string; code: string; singularLabel: string; pluralLabel: string; icon: string };
  fields: MetadataViewField[];
  views: MetadataViewDefinition[];
}

interface UniversalRecordViewProps<T extends { id: string | number }> {
  objectCode: string;
  records: T[];
  loading?: boolean;
  error?: string;
  defaultColumnCodes: string[];
  primaryFieldCode: string;
  valueMap: (record: T) => Record<string, unknown>;
  renderValue?: (fieldCode: string, value: unknown, record: T) => ReactNode | undefined;
  fixedType?: MetadataViewDefinition["type"];
  onOpenRecord?: (record: T) => void;
  getRecordActions?: (record: T) => RecordAction[];
  onSelectionChange?: (records: T[]) => void;
  onQuickCreateField?: () => void;
  onViewApplied?: (view: MetadataViewDefinition) => void;
  emptyTitle?: string;
  legacyStorageKey?: string;
  legacyColumnMap?: Record<string, string>;
}

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...options?.headers },
    ...options,
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || "Не удалось выполнить запрос");
  return body;
}

function display(value: unknown, dataType?: string) {
  if (value === null || value === undefined || value === "") return "—";
  if (dataType === "boolean") return value ? "Да" : "Нет";
  if (["date", "datetime"].includes(dataType || "")) {
    const date = new Date(String(value));
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString("ru-RU");
  }
  if (dataType === "money") return `${Number(value).toLocaleString("ru-RU")} ₽`;
  if (dataType === "percent") return `${value}%`;
  if (Array.isArray(value)) return value.join(", ") || "—";
  return String(value);
}

function compare(left: unknown, right: unknown) {
  if (left === right) return 0;
  if (left === null || left === undefined || left === "") return 1;
  if (right === null || right === undefined || right === "") return -1;
  if (typeof left === "number" && typeof right === "number") return left - right;
  return String(left).localeCompare(String(right), "ru", { numeric: true, sensitivity: "base" });
}

function matches(value: unknown, filter: ViewFilterConfig) {
  const candidate = value ?? "";
  const expected = filter.value;
  switch (filter.operator) {
    case "eq": return String(candidate) === String(expected);
    case "neq": return String(candidate) !== String(expected);
    case "contains": return String(candidate).toLocaleLowerCase("ru").includes(String(expected).toLocaleLowerCase("ru"));
    case "starts_with": return String(candidate).toLocaleLowerCase("ru").startsWith(String(expected).toLocaleLowerCase("ru"));
    case "gt": return compare(candidate, expected) > 0;
    case "gte": return compare(candidate, expected) >= 0;
    case "lt": return compare(candidate, expected) < 0;
    case "lte": return compare(candidate, expected) <= 0;
    case "in": return Array.isArray(expected) && expected.map(String).includes(String(candidate));
    case "is_empty": return candidate === "" || candidate === null || candidate === undefined;
    default: return true;
  }
}

function defaultColumns(fields: MetadataViewField[], codes: string[]): ViewColumnConfig[] {
  const available = new Set(fields.map((field) => field.code));
  const selected = codes.filter((code) => available.has(code));
  const fallback = fields.filter((field) => !["clinic_id"].includes(field.code)).slice(0, 6).map((field) => field.code);
  return (selected.length ? selected : fallback).map((fieldCode, order) => ({
    fieldCode, order, width: order === 0 ? 240 : 180, visible: true, frozen: order === 0 ? "left" : "none",
  }));
}

function TableRenderer<T extends { id: string | number }>({
  records, fields, columns, primaryFieldCode, valueMap, selected, setSelected,
  onOpenRecord, onQuickCreateField, getRecordActions, selectionEnabled, renderValue,
}: {
  records: T[]; fields: MetadataViewField[]; columns: ViewColumnConfig[];
  primaryFieldCode: string; valueMap: (record: T) => Record<string, unknown>;
  selected: Set<string | number>; setSelected: (next: Set<string | number>) => void;
  onOpenRecord?: (record: T) => void; onQuickCreateField?: () => void;
  getRecordActions?: (record: T) => RecordAction[];
  selectionEnabled: boolean;
  renderValue?: (fieldCode: string, value: unknown, record: T) => ReactNode | undefined;
}) {
  const fieldMap = new Map(fields.map((field) => [field.code, field]));
  const visible = columns.filter((column) => column.visible).sort((a, b) => a.order - b.order);
  const secondary = visible.filter((column) => column.fieldCode !== primaryFieldCode).slice(0, 4);
  return <>
    <div className="divide-y md:hidden">
      {records.map((record) => {
        const values = valueMap(record);
        const render = (fieldCode: string) => {
          const custom = renderValue?.(fieldCode, values[fieldCode], record);
          return custom === undefined
            ? <span className="block truncate">{display(values[fieldCode], fieldMap.get(fieldCode)?.dataType)}</span>
            : custom;
        };
        return <article key={record.id} className="relative p-3.5 transition hover:bg-muted/35">
          <button type="button" className="block w-full pr-9 text-left" onClick={() => onOpenRecord?.(record)}>
            <div className="truncate font-medium">{display(values[primaryFieldCode])}</div>
            <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2">
              {secondary.map((column) => <div key={column.fieldCode} className="min-w-0">
                <div className="truncate text-[11px] text-muted-foreground">{fieldMap.get(column.fieldCode)?.label || column.fieldCode}</div>
                <div className="min-w-0 text-sm">{render(column.fieldCode)}</div>
              </div>)}
            </div>
          </button>
          {getRecordActions && <div className="absolute right-2.5 top-2.5"><RecordActionsMenu compact label={`Действия: ${display(values[primaryFieldCode])}`} actions={getRecordActions(record)} /></div>}
        </article>;
      })}
    </div>
    <div className="hidden min-w-0 max-w-full overflow-x-auto overscroll-x-contain md:block">
    <table className={cn("min-w-full text-sm tabular-nums", visible.length <= 8 ? "w-full" : "w-max")}>
      <thead className="border-b border-[#EEF0F3] bg-[#FAFBFB] text-left text-[11px] font-medium uppercase tracking-wider text-[#868C98]"><tr>
        {selectionEnabled && <th className="w-11 px-3 py-2.5"><span className="sr-only">Выбор</span></th>}
        {visible.map((column) => <th key={column.fieldCode} className={cn("px-3.5 py-2.5 font-medium whitespace-nowrap", column.frozen === "left" && "sticky z-10 bg-[#FAFBFB]", column.frozen === "left" && (selectionEnabled ? "left-11" : "left-0"))} style={visible.length <= 8 ? undefined : { width: column.width, minWidth: column.width }}>{fieldMap.get(column.fieldCode)?.label || column.fieldCode}</th>)}
        {onQuickCreateField && <th className="w-12 px-2 py-2"><Button size="icon-sm" variant="ghost" onClick={onQuickCreateField} aria-label="Быстро создать поле"><Plus /></Button></th>}
        {getRecordActions && <th className="w-12 px-2 py-2"><span className="sr-only">Действия</span></th>}
      </tr></thead>
      <tbody>{records.map((record) => {
        const values = valueMap(record); const checked = selected.has(record.id);
        const render = (fieldCode: string) => {
          const custom = renderValue?.(fieldCode, values[fieldCode], record);
          return custom === undefined
            ? <span className="block truncate">{display(values[fieldCode], fieldMap.get(fieldCode)?.dataType)}</span>
            : custom;
        };
        return <tr key={record.id} className={cn("border-b border-[#EEF0F3] last:border-0 transition-colors hover:bg-[#F9FAFB]", onOpenRecord && "cursor-pointer", checked && "bg-[#F9FAFB]")} onClick={() => onOpenRecord?.(record)}>
          {selectionEnabled && <td className="px-3 py-3" onClick={(event) => event.stopPropagation()}><input type="checkbox" className="size-4 rounded border-[#D0D5DD] accent-[#111318]" checked={checked} aria-label={`Выбрать ${display(values[primaryFieldCode])}`} onChange={(event) => { const next = new Set(selected); if (event.target.checked) next.add(record.id); else next.delete(record.id); setSelected(next); }} /></td>}
          {visible.map((column) => <td key={column.fieldCode} className={cn("px-3.5 py-3 text-[13px] text-[#111318]", column.frozen === "left" && "sticky z-[1] bg-white", column.frozen === "left" && (selectionEnabled ? "left-11" : "left-0"), column.fieldCode === primaryFieldCode && "font-medium")} style={visible.length <= 8 ? { maxWidth: 280 } : { width: column.width, maxWidth: column.width }}><div className="min-w-0 overflow-hidden">{render(column.fieldCode)}</div></td>)}
          {onQuickCreateField && <td />}
          {getRecordActions && <td className="px-2 py-2" onClick={(event) => event.stopPropagation()}><RecordActionsMenu compact label={`Действия: ${display(values[primaryFieldCode])}`} actions={getRecordActions(record)} /></td>}
        </tr>;
      })}</tbody>
    </table>
    </div>
  </>;
}

function KanbanRenderer<T extends { id: string | number }>({ records, fields, groupCode, primaryFieldCode, valueMap, onOpenRecord, getRecordActions }: {
  records: T[]; fields: MetadataViewField[]; groupCode: string; primaryFieldCode: string;
  valueMap: (record: T) => Record<string, unknown>; onOpenRecord?: (record: T) => void;
  getRecordActions?: (record: T) => RecordAction[];
}) {
  const groups = new Map<string, T[]>();
  for (const record of records) {
    const label = display(valueMap(record)[groupCode]);
    groups.set(label, [...(groups.get(label) || []), record]);
  }
  const groupLabel = fields.find((field) => field.code === groupCode)?.label || "Группа";
  return <div className="flex min-h-64 gap-3 overflow-x-auto p-3" aria-label={`Доска по полю ${groupLabel}`}>
    {[...groups.entries()].map(([label, items]) => <section key={label} className="w-72 shrink-0 rounded-xl bg-muted/45 p-2.5">
      <header className="mb-2 flex items-center justify-between px-1 text-sm font-medium"><span>{label}</span><span className="rounded-full bg-background px-2 py-0.5 text-xs text-muted-foreground">{items.length}</span></header>
      <div className="space-y-2">{items.map((record) => <div key={record.id} role={onOpenRecord ? "button" : undefined} tabIndex={onOpenRecord ? 0 : undefined} onClick={() => onOpenRecord?.(record)} onKeyDown={(event) => { if (onOpenRecord && (event.key === "Enter" || event.key === " ")) onOpenRecord(record); }} className={cn("relative w-full rounded-lg border bg-card p-3 text-left shadow-sm transition hover:border-primary/30 hover:shadow", onOpenRecord && "cursor-pointer")}><div className="flex items-start gap-2"><div className="min-w-0 flex-1"><div className="truncate font-medium">{display(valueMap(record)[primaryFieldCode])}</div><div className="mt-1 text-xs text-muted-foreground">№{record.id}</div></div>{getRecordActions && <div onClick={(event) => event.stopPropagation()}><RecordActionsMenu compact label={`Действия: ${display(valueMap(record)[primaryFieldCode])}`} actions={getRecordActions(record)} /></div>}</div></div>)}</div>
    </section>)}
  </div>;
}

function CalendarRenderer<T extends { id: string | number }>({ records, dateCode, titleCode, valueMap, onOpenRecord, getRecordActions }: {
  records: T[]; dateCode: string; titleCode: string; valueMap: (record: T) => Record<string, unknown>; onOpenRecord?: (record: T) => void;
  getRecordActions?: (record: T) => RecordAction[];
}) {
  const days = new Map<string, T[]>();
  for (const record of records) {
    const raw = valueMap(record)[dateCode]; const parsed = raw ? new Date(String(raw)) : null;
    const key = parsed && !Number.isNaN(parsed.getTime()) ? parsed.toISOString().slice(0, 10) : "Без даты";
    days.set(key, [...(days.get(key) || []), record]);
  }
  return <div className="grid gap-3 p-3 sm:grid-cols-2 xl:grid-cols-3">{[...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, items]) => <section key={day} className="min-h-36 rounded-xl border bg-card p-3"><header className="mb-3 flex items-center gap-2 border-b pb-2 text-sm font-medium"><CalendarDays className="size-4 text-muted-foreground" />{day === "Без даты" ? day : new Date(`${day}T12:00:00`).toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" })}</header><div className="space-y-2">{items.map((record) => <div key={record.id} className={cn("flex items-center gap-2 rounded-lg bg-muted/45 px-3 py-2 text-sm hover:bg-muted", onOpenRecord && "cursor-pointer")} onClick={() => onOpenRecord?.(record)}><span className="min-w-0 flex-1 truncate font-medium">{display(valueMap(record)[titleCode])}</span>{getRecordActions && <div onClick={(event) => event.stopPropagation()}><RecordActionsMenu compact label={`Действия: ${display(valueMap(record)[titleCode])}`} actions={getRecordActions(record)} /></div>}</div>)}</div></section>)}</div>;
}

export function UniversalRecordView<T extends { id: string | number }>({
  objectCode, records, loading = false, error, defaultColumnCodes, primaryFieldCode,
  valueMap, onOpenRecord, getRecordActions, onSelectionChange, onQuickCreateField, onViewApplied,
  renderValue, fixedType, emptyTitle = "По выбранным условиям записи не найдены", legacyStorageKey, legacyColumnMap,
}: UniversalRecordViewProps<T>) {
  const { user } = useAuth();
  const canManageShared = Boolean(user?.permissions.includes("views.manage"));
  const [schema, setSchema] = useState<SchemaResponse | null>(null);
  const [schemaError, setSchemaError] = useState("");
  const [activeId, setActiveId] = useState("");
  const [draft, setDraft] = useState<MetadataViewDefinition | null>(null);
  const [type, setType] = useState<MetadataViewDefinition["type"]>("table");
  const [selected, setSelected] = useState<Set<string | number>>(new Set());
  const [configOpen, setConfigOpen] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [name, setName] = useState("");
  const [shared, setShared] = useState(false);
  const [saving, setSaving] = useState(false);

  const loadSchema = useCallback(async () => {
    try {
      setSchemaError("");
      const data = await api<SchemaResponse>(`/api/metadata/schema/${objectCode}`);
      setSchema(data);
      setActiveId((current) => current && data.views.some((view) => view.id === current)
        ? current : data.views.find((view) => view.isFavorite)?.id || data.views[0]?.id || "");
    } catch (loadError) {
      setSchemaError(loadError instanceof Error ? loadError.message : "Не удалось загрузить схему");
    }
  }, [objectCode]);
  useEffect(() => { loadSchema(); }, [loadSchema]);

  const active = useMemo(() => schema?.views.find((view) => view.id === activeId) || null, [activeId, schema]);
  const [baselineJson, setBaselineJson] = useState("");
  const isDirty = useMemo(() => {
    if (!draft) return false;
    if (active) return JSON.stringify(draft) !== JSON.stringify(active);
    return Boolean(baselineJson) && JSON.stringify(draft) !== baselineJson;
  }, [active, baselineJson, draft]);
  useEffect(() => {
    if (!schema || !legacyStorageKey || !legacyColumnMap) return;
    const marker = `heew_metadata_view_migrated:${objectCode}:${legacyStorageKey}`;
    if (localStorage.getItem(marker)) return;
    let stored: unknown;
    try { stored = JSON.parse(localStorage.getItem(legacyStorageKey) || "null"); }
    catch { localStorage.setItem(marker, "invalid"); return; }
    if (!Array.isArray(stored) || !stored.length) { localStorage.setItem(marker, "empty"); return; }
    const codes = stored.map(String).map((code) => legacyColumnMap[code]).filter(Boolean);
    const available = new Set(schema.fields.map((field) => field.code));
    const columns = [...new Set(codes)].filter((code) => available.has(code)).map((fieldCode, order) => ({ fieldCode, order, width: order === 0 ? 240 : 180, visible: true, frozen: order === 0 ? "left" as const : "none" as const }));
    if (!columns.length) { localStorage.setItem(marker, "unsupported"); return; }
    localStorage.setItem(marker, "pending");
    api<{ view: MetadataViewDefinition }>("/api/metadata/views", {
      method: "POST",
      body: JSON.stringify({ objectId: schema.object.id, type: "table", visibility: "personal", name: "Моя прежняя таблица", icon: schema.object.icon, position: schema.views.length, columns, filters: [], sorts: [], group: {}, rendererConfig: {}, isFavorite: false, isPinned: false, reason: "Миграция локальной настройки таблицы в metadata view" }),
    }).then(({ view }) => { localStorage.setItem(marker, view.id); setActiveId(view.id); loadSchema(); })
      .catch(() => { localStorage.removeItem(marker); });
  }, [legacyColumnMap, legacyStorageKey, loadSchema, objectCode, schema]);
  useEffect(() => {
    if (!schema) return;
    if (active) {
      setDraft(structuredClone(active)); setBaselineJson(JSON.stringify(active)); setType(active.type); onViewApplied?.(active);
    } else {
      const initialView: MetadataViewDefinition = {
        id: "", objectId: schema.object.id, type: "table", ownerMembershipId: user?.id || 0,
        visibility: "personal", name: `Все ${schema.object.pluralLabel.toLocaleLowerCase("ru")}`,
        icon: schema.object.icon, position: 0, columns: defaultColumns(schema.fields, defaultColumnCodes),
        filters: [], sorts: [], group: {}, rendererConfig: {}, isFavorite: false, isPinned: false,
        status: "active",
      };
      setDraft(initialView);
      setBaselineJson(JSON.stringify(initialView));
      setType("table");
    }
  }, [active, defaultColumnCodes, onViewApplied, schema, user?.id]);

  const prepared = useMemo(() => {
    if (!draft) return records;
    const filtered = records.filter((record) => draft.filters.every((filter) => matches(valueMap(record)[filter.fieldCode], filter)));
    return [...filtered].sort((left, right) => {
      for (const sort of draft.sorts) {
        const result = compare(valueMap(left)[sort.fieldCode], valueMap(right)[sort.fieldCode]);
        if (result) return sort.direction === "desc" ? -result : result;
      }
      return 0;
    });
  }, [draft, records, valueMap]);

  const updateDraft = (patch: Partial<MetadataViewDefinition>) => setDraft((current) => current ? { ...current, ...patch } : current);
  const updateColumns = (columns: ViewColumnConfig[]) => updateDraft({ columns: columns.map((column, order) => ({ ...column, order })) });
  const chooseType = (nextType: MetadataViewDefinition["type"]) => {
    setType(nextType);
    if (!draft || !schema) return;
    const groupField = draft.group.fieldCode || schema.fields.find((field) => ["select", "relation", "actor", "boolean"].includes(field.dataType))?.code || "status";
    const dateField = schema.fields.find((field) => ["date", "datetime"].includes(field.dataType))?.code || "created_at";
    updateDraft({
      id: draft.id && draft.type !== nextType ? "" : draft.id,
      type: nextType,
      rendererConfig: nextType === "kanban" ? { groupFieldCode: groupField }
        : nextType === "calendar" ? { dateFieldCode: dateField, titleFieldCode: primaryFieldCode } : {},
    });
  };

  const saveExisting = async (patch: Partial<MetadataViewDefinition> = {}) => {
    if (!draft?.id) { setSaveOpen(true); return; }
    setSaving(true);
    try {
      const payload = { ...draft, ...patch, reason: "Сохранение конфигурации представления" };
      const result = await api<{ view: MetadataViewDefinition }>(`/api/metadata/views/${draft.id}`, { method: "PUT", body: JSON.stringify(payload) });
      setDraft(result.view); toast.success("Представление сохранено"); await loadSchema();
    } catch (saveError) { toast.error(saveError instanceof Error ? saveError.message : "Ошибка сохранения"); }
    finally { setSaving(false); }
  };
  const createView = async () => {
    if (!schema || !draft || !name.trim()) return;
    setSaving(true);
    try {
      const result = await api<{ view: MetadataViewDefinition }>("/api/metadata/views", {
        method: "POST",
        body: JSON.stringify({ ...draft, id: undefined, objectId: schema.object.id, type, name: name.trim(), visibility: shared ? "shared" : "personal", reason: "Создание пользовательского представления" }),
      });
      setSaveOpen(false); setName(""); setActiveId(result.view.id); toast.success("Представление создано"); await loadSchema();
    } catch (saveError) { toast.error(saveError instanceof Error ? saveError.message : "Ошибка создания"); }
    finally { setSaving(false); }
  };
  const applySelection = (next: Set<string | number>) => {
    setSelected(next); onSelectionChange?.(records.filter((record) => next.has(record.id)));
  };

  if (schemaError || error) return <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-8 text-center"><p className="font-medium">Не удалось показать представление</p><p className="mt-1 text-sm text-muted-foreground">{schemaError || error}</p><Button className="mt-4" variant="outline" onClick={loadSchema}>Повторить</Button></div>;
  if (!schema || !draft) return <div className="flex h-48 items-center justify-center rounded-xl border text-sm text-muted-foreground"><Loader2 className="mr-2 size-4 animate-spin" />Загружаем опубликованную схему…</div>;

  const rendererType = fixedType || type;
  const groupCode = draft.rendererConfig.groupFieldCode || draft.group.fieldCode || "status";
  const dateCode = draft.rendererConfig.dateFieldCode || "created_at";
  const titleCode = draft.rendererConfig.titleFieldCode || primaryFieldCode;
  return <div className="min-w-0 max-w-full overflow-hidden rounded-[10px] border border-[#E4E7EC] bg-white" style={{ contain: "inline-size" }}>
    <div className="flex flex-wrap items-center gap-2 border-b border-[#EEF0F3] px-3 py-2.5">
      <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
        {schema.views.map((view) => <button key={view.id} type="button" onClick={() => setActiveId(view.id)} className={cn("flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[13px] transition-colors", activeId === view.id ? "bg-[#F2F4F7] font-medium text-[#111318]" : "text-[#525866] hover:bg-[#F9FAFB] hover:text-[#111318]")}>
          {view.isPinned && <Pin className="size-3" />}{view.isFavorite && <Star className="size-3 fill-current" />}{view.name}
        </button>)}
        {!schema.views.length && <span className="hidden px-2 text-xs text-[#868C98] sm:inline">Все {schema.object.pluralLabel.toLocaleLowerCase("ru")}</span>}
      </div>
      {!fixedType && <div className="flex items-center rounded-lg bg-[#ECEEF2] p-0.5" aria-label="Тип представления">
        {([ ["table", Table2, "Таблица"], ["kanban", KanbanSquare, "Доска"], ["calendar", CalendarDays, "Календарь"] ] as const).map(([value, Icon, label]) => <button key={value} type="button" aria-label={label} title={label} onClick={() => chooseType(value)} className={cn("rounded-md p-1.5 transition-colors", type === value ? "bg-white text-[#111318]" : "text-[#525866] hover:text-[#111318]")}><Icon className="size-4" /></button>)}
      </div>}
      <Button size="sm" variant="outline" className="h-8 border-[#E4E7EC] bg-white text-[13px] text-[#111318] hover:bg-[#F9FAFB]" onClick={() => setConfigOpen(true)}><ListFilter className="size-3.5" />Настроить</Button>
      {isDirty && <Button size="sm" className="h-8 bg-[#111318] text-[13px] text-white hover:bg-[#232732]" onClick={() => draft.id ? saveExisting() : setSaveOpen(true)} disabled={saving}><Save className="size-3.5" />Сохранить</Button>}
    </div>
    {selected.size > 0 && <div className="border-b bg-muted/30 px-3 py-2 text-sm">Выбрано записей: <b>{selected.size}</b></div>}
    {loading ? <div className="flex h-48 items-center justify-center text-sm text-muted-foreground"><Loader2 className="mr-2 size-4 animate-spin" />Загрузка записей…</div>
      : prepared.length === 0 ? <div className="flex h-48 flex-col items-center justify-center p-6 text-center"><Rows3 className="mb-3 size-8 text-muted-foreground/60" /><p className="font-medium">{emptyTitle}</p><p className="mt-1 text-sm text-muted-foreground">Измените фильтры или создайте первую запись.</p></div>
      : rendererType === "kanban" ? <KanbanRenderer records={prepared} fields={schema.fields} groupCode={groupCode} primaryFieldCode={primaryFieldCode} valueMap={valueMap} onOpenRecord={onOpenRecord} getRecordActions={getRecordActions} />
        : rendererType === "calendar" ? <CalendarRenderer records={prepared} dateCode={dateCode} titleCode={titleCode} valueMap={valueMap} onOpenRecord={onOpenRecord} getRecordActions={getRecordActions} />
          : <TableRenderer records={prepared} fields={schema.fields} columns={draft.columns} primaryFieldCode={primaryFieldCode} valueMap={valueMap} renderValue={renderValue} selected={selected} setSelected={applySelection} selectionEnabled={Boolean(onSelectionChange)} onOpenRecord={onOpenRecord} onQuickCreateField={onQuickCreateField} getRecordActions={getRecordActions} />}

    <Dialog open={configOpen} onOpenChange={setConfigOpen}><DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-2xl"><DialogHeader><DialogTitle>Настройка представления</DialogTitle><DialogDescription>Порядок, ширина, видимость, закрепление, фильтры, многоуровневая сортировка и группировка сохраняются на сервере.</DialogDescription></DialogHeader>
      <div className="space-y-6">
        <section className="space-y-2"><div className="flex items-center gap-2 text-sm font-semibold"><Columns3 className="size-4" />Колонки</div>{draft.columns.map((column, index) => { const field = schema.fields.find((item) => item.code === column.fieldCode); return <div key={column.fieldCode} className="grid items-center gap-2 rounded-lg border p-2 sm:grid-cols-[minmax(120px,1fr)_auto_auto_auto]"><span className="truncate text-sm font-medium">{field?.label || column.fieldCode}</span><div className="flex items-center gap-1"><Button size="icon-sm" variant="ghost" disabled={index === 0} onClick={() => { const next = [...draft.columns]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; updateColumns(next); }} aria-label="Переместить влево"><ArrowLeft /></Button><Button size="icon-sm" variant="ghost" disabled={index === draft.columns.length - 1} onClick={() => { const next = [...draft.columns]; [next[index + 1], next[index]] = [next[index], next[index + 1]]; updateColumns(next); }} aria-label="Переместить вправо"><ArrowRight /></Button></div><div className="flex items-center gap-1"><Button size="icon-sm" variant="ghost" onClick={() => updateColumns(draft.columns.map((item) => item.fieldCode === column.fieldCode ? { ...item, width: Math.max(80, item.width - 20) } : item))} aria-label="Уменьшить ширину">−</Button><span className="w-12 text-center text-xs text-muted-foreground">{column.width}</span><Button size="icon-sm" variant="ghost" onClick={() => updateColumns(draft.columns.map((item) => item.fieldCode === column.fieldCode ? { ...item, width: Math.min(640, item.width + 20) } : item))} aria-label="Увеличить ширину">+</Button></div><div className="flex items-center gap-3"><Switch checked={column.visible} onCheckedChange={(visible) => updateColumns(draft.columns.map((item) => item.fieldCode === column.fieldCode ? { ...item, visible } : item))} aria-label={`Показывать ${field?.label || column.fieldCode}`} /><Button size="icon-sm" variant={column.frozen === "left" ? "secondary" : "ghost"} onClick={() => updateColumns(draft.columns.map((item) => item.fieldCode === column.fieldCode ? { ...item, frozen: item.frozen === "left" ? "none" : "left" } : item))} aria-label="Закрепить колонку"><Pin /></Button></div></div>; })}
          <Select value="" onValueChange={(fieldCode) => fieldCode && updateColumns([...draft.columns, { fieldCode, order: draft.columns.length, width: 180, visible: true, frozen: "none" }])}><SelectTrigger><SelectValue>Добавить колонку…</SelectValue></SelectTrigger><SelectContent>{schema.fields.filter((field) => !draft.columns.some((column) => column.fieldCode === field.code)).map((field) => <SelectItem key={field.code} value={field.code}>{field.label}</SelectItem>)}</SelectContent></Select>
        </section>
        <section className="space-y-2"><div className="text-sm font-semibold">Фильтры</div>{draft.filters.map((filter, index) => <div key={`${filter.fieldCode}-${index}`} className="grid gap-2 sm:grid-cols-[1fr_150px_1fr_auto]"><Select value={filter.fieldCode} onValueChange={(fieldCode) => updateDraft({ filters: draft.filters.map((item, itemIndex) => itemIndex === index ? { ...item, fieldCode: fieldCode || item.fieldCode } : item) })}><SelectTrigger><SelectValue>{schema.fields.find((field) => field.code === filter.fieldCode)?.label || "Выберите поле"}</SelectValue></SelectTrigger><SelectContent>{schema.fields.map((field) => <SelectItem key={field.code} value={field.code}>{field.label}</SelectItem>)}</SelectContent></Select><Select value={filter.operator} onValueChange={(operator) => updateDraft({ filters: draft.filters.map((item, itemIndex) => itemIndex === index ? { ...item, operator: operator || item.operator } : item) })}><SelectTrigger><SelectValue>{{ eq: "Равно", neq: "Не равно", contains: "Содержит", starts_with: "Начинается с", gt: "Больше", gte: "Не меньше", lt: "Меньше", lte: "Не больше", is_empty: "Не заполнено" }[filter.operator] || "Условие"}</SelectValue></SelectTrigger><SelectContent>{Object.entries({ eq: "Равно", neq: "Не равно", contains: "Содержит", starts_with: "Начинается с", gt: "Больше", gte: "Не меньше", lt: "Меньше", lte: "Не больше", is_empty: "Не заполнено" }).map(([operator, label]) => <SelectItem key={operator} value={operator}>{label}</SelectItem>)}</SelectContent></Select><Input value={String(filter.value ?? "")} disabled={filter.operator === "is_empty"} onChange={(event) => updateDraft({ filters: draft.filters.map((item, itemIndex) => itemIndex === index ? { ...item, value: event.target.value } : item) })} /><Button size="icon" variant="ghost" onClick={() => updateDraft({ filters: draft.filters.filter((_, itemIndex) => itemIndex !== index) })} aria-label="Удалить фильтр">×</Button></div>)}<Button size="sm" variant="outline" onClick={() => updateDraft({ filters: [...draft.filters, { fieldCode: schema.fields[0]?.code || primaryFieldCode, operator: "eq", value: "" }] })}><Plus />Фильтр</Button></section>
        <section className="space-y-2"><div className="text-sm font-semibold">Сортировка</div>{draft.sorts.map((sort, index) => <div key={`${sort.fieldCode}-${index}`} className="grid gap-2 sm:grid-cols-[1fr_140px_auto_auto]"><Select value={sort.fieldCode} onValueChange={(fieldCode) => updateDraft({ sorts: draft.sorts.map((item, itemIndex) => itemIndex === index ? { ...item, fieldCode: fieldCode || item.fieldCode } : item) })}><SelectTrigger><SelectValue>{schema.fields.find((field) => field.code === sort.fieldCode)?.label || "Выберите поле"}</SelectValue></SelectTrigger><SelectContent>{schema.fields.map((field) => <SelectItem key={field.code} value={field.code}>{field.label}</SelectItem>)}</SelectContent></Select><Select value={sort.direction} onValueChange={(direction) => updateDraft({ sorts: draft.sorts.map((item, itemIndex) => itemIndex === index ? { ...item, direction: (direction || item.direction) as "asc" | "desc" } : item) })}><SelectTrigger><SelectValue>{sort.direction === "desc" ? "По убыванию" : "По возрастанию"}</SelectValue></SelectTrigger><SelectContent><SelectItem value="asc">По возрастанию</SelectItem><SelectItem value="desc">По убыванию</SelectItem></SelectContent></Select><Button size="icon-sm" variant="ghost" disabled={index === 0} onClick={() => { const next = [...draft.sorts]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; updateDraft({ sorts: next }); }} aria-label="Поднять сортировку"><ArrowUp /></Button><Button size="icon-sm" variant="ghost" onClick={() => updateDraft({ sorts: draft.sorts.filter((_, itemIndex) => itemIndex !== index) })} aria-label="Удалить сортировку">×</Button></div>)}{draft.sorts.length < 5 && <Button size="sm" variant="outline" onClick={() => updateDraft({ sorts: [...draft.sorts, { fieldCode: schema.fields[0]?.code || primaryFieldCode, direction: "asc" }] })}><Plus />Сортировка</Button>}</section>
        <section className="grid gap-3 sm:grid-cols-2"><div className="space-y-2"><Label>Группировка</Label><Select value={draft.group.fieldCode || "none"} onValueChange={(fieldCode) => updateDraft({ group: !fieldCode || fieldCode === "none" ? {} : { fieldCode, direction: "asc" } })}><SelectTrigger><SelectValue>{draft.group.fieldCode ? schema.fields.find((field) => field.code === draft.group.fieldCode)?.label || "Выберите поле" : "Без группировки"}</SelectValue></SelectTrigger><SelectContent><SelectItem value="none">Без группировки</SelectItem>{schema.fields.filter((field) => ["select", "relation", "actor", "boolean"].includes(field.dataType)).map((field) => <SelectItem key={field.code} value={field.code}>{field.label}</SelectItem>)}</SelectContent></Select></div>{type === "calendar" && <div className="space-y-2"><Label>Поле даты</Label><Select value={dateCode} onValueChange={(dateFieldCode) => dateFieldCode && updateDraft({ rendererConfig: { ...draft.rendererConfig, dateFieldCode, titleFieldCode: titleCode } })}><SelectTrigger><SelectValue>{schema.fields.find((field) => field.code === dateCode)?.label || "Выберите поле даты"}</SelectValue></SelectTrigger><SelectContent>{schema.fields.filter((field) => ["date", "datetime"].includes(field.dataType)).map((field) => <SelectItem key={field.code} value={field.code}>{field.label}</SelectItem>)}</SelectContent></Select></div>}</section>
        <section className="flex flex-wrap gap-3"><label className="flex items-center gap-2 text-sm"><Switch checked={draft.isFavorite} onCheckedChange={(isFavorite) => updateDraft({ isFavorite })} /><Star className="size-4" />Избранное</label><label className="flex items-center gap-2 text-sm"><Switch checked={draft.isPinned} onCheckedChange={(isPinned) => updateDraft({ isPinned })} /><Pin className="size-4" />Закрепить в навигации</label></section>
      </div><DialogFooter><Button variant="outline" onClick={() => setConfigOpen(false)}>Закрыть</Button><Button onClick={async () => { await saveExisting(); setConfigOpen(false); }} disabled={saving}><Save />Сохранить</Button></DialogFooter></DialogContent></Dialog>

    <Dialog open={saveOpen} onOpenChange={setSaveOpen}><DialogContent className="sm:max-w-md"><DialogHeader><DialogTitle>Новое представление</DialogTitle><DialogDescription>Сохраните текущую конфигурацию как персональную или общую для клиники.</DialogDescription></DialogHeader><div className="space-y-4"><div className="space-y-2"><Label htmlFor={`${objectCode}-view-name`}>Название</Label><Input id={`${objectCode}-view-name`} value={name} onChange={(event) => setName(event.target.value)} placeholder="Например, Активные клиенты" /></div>{canManageShared && <label className="flex items-center gap-2 text-sm"><Switch checked={shared} onCheckedChange={setShared} />Общее представление</label>}</div><DialogFooter><Button variant="outline" onClick={() => setSaveOpen(false)}>Отмена</Button><Button onClick={createView} disabled={!name.trim() || saving}>{saving && <Loader2 className="animate-spin" />}Создать</Button></DialogFooter></DialogContent></Dialog>
  </div>;
}
