import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Archive,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  Settings,
  Sparkles,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { UniversalRecordView } from "@/components/metadata/universal-record-view";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { DATA_TYPE_LABELS, metadataLabel } from "@/lib/metadata-labels";
import { MetadataIcon } from "@/components/metadata/metadata-icon";

interface CustomField {
  id: string;
  code: string;
  label: string;
  description: string;
  dataType: string;
  valueSource: string;
  validation: {
    options?: Array<{ code: string; label: string; status?: string }>;
  };
  isRequired: boolean;
  isProtected: boolean;
  isSensitive?: boolean;
  isMasked?: boolean;
  behavior?: {
    visibilityExpression?: unknown;
    requiredExpression?: unknown;
    defaultConfig?: { kind: string };
    optionFilterExpression?: unknown;
    formulaExpression?: unknown;
    rollupConfig?: unknown;
    isIndexed?: boolean;
  };
}
interface CustomRelation {
  id: string;
  code: string;
  label: string;
  targetObjectCode: string;
  targetLabel: string;
}
interface CustomRecord {
  id: string;
  status: string;
  position: number;
  createdAt: string;
  updatedAt: string;
  values: Record<string, unknown>;
  relations: Record<string, string>;
  explanations?: Record<string, Record<string, unknown>>;
  fieldStates?: Record<string, FieldState>;
}
interface FieldState {
  visible: boolean;
  required: boolean;
  computed: boolean;
  defaultValue: unknown;
}
interface Evaluation {
  values: Record<string, unknown>;
  states: Record<string, FieldState>;
  explanations: Record<string, Record<string, unknown>>;
  selectOptions: Record<
    string,
    Array<{ code: string; label: string; status?: string }>
  >;
}
interface ObjectResult {
  object: {
    id: string;
    code: string;
    singularLabel: string;
    pluralLabel: string;
    icon: string;
    description: string;
  };
  fields: CustomField[];
  relations: CustomRelation[];
  items: CustomRecord[];
  permissions: {
    view: boolean;
    create: boolean;
    update: boolean;
    deactivate: boolean;
    restore: boolean;
  };
}

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...options?.headers },
    ...options,
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(body.error || "Не удалось выполнить запрос");
  return body;
}

function FieldEditor({
  field,
  value,
  onChange,
  options,
}: {
  field: CustomField;
  value: unknown;
  onChange: (value: unknown) => void;
  options?: Array<{ code: string; label: string; status?: string }>;
}) {
  if (field.dataType === "boolean")
    return (
      <div className="flex h-9 items-center">
        <Switch checked={value === true} onCheckedChange={onChange} />
      </div>
    );
  if (["select", "multi_select"].includes(field.dataType)) {
    const selected = Array.isArray(value)
      ? value
      : value
        ? [String(value)]
        : [];
    const available = options || field.validation.options || [];
    if (field.dataType === "multi_select")
      return (
        <div className="flex flex-wrap gap-2 rounded-md border p-2">
          {available
            .filter((item) => item.status !== "deactivated")
            .map((option) => (
              <label
                key={option.code}
                className="flex items-center gap-1.5 text-sm"
              >
                <input
                  type="checkbox"
                  checked={selected.includes(option.code)}
                  onChange={(event) =>
                    onChange(
                      event.target.checked
                        ? [...selected, option.code]
                        : selected.filter((code) => code !== option.code),
                    )
                  }
                />
                {option.label}
              </label>
            ))}
        </div>
      );
    return (
      <Select
        value={String(value || "none")}
        onValueChange={(next) => onChange(next === "none" ? null : next)}
      >
        <SelectTrigger>
          <SelectValue>
            {available.find((option) => option.code === value)?.label ||
              "Не выбрано"}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="none">Не выбрано</SelectItem>
          {available
            .filter((item) => item.status !== "deactivated")
            .map((option) => (
              <SelectItem key={option.code} value={option.code}>
                {option.label}
              </SelectItem>
            ))}
        </SelectContent>
      </Select>
    );
  }
  if (field.dataType === "long_text")
    return (
      <Textarea
        value={String(value || "")}
        onChange={(event) => onChange(event.target.value)}
        rows={4}
      />
    );
  const type =
    field.dataType === "date"
      ? "date"
      : field.dataType === "datetime"
        ? "datetime-local"
        : ["number", "money", "percent"].includes(field.dataType)
          ? "number"
          : field.dataType === "email"
            ? "email"
            : field.dataType === "url"
              ? "url"
              : "text";
  return (
    <Input
      type={type}
      step={
        ["number", "money", "percent"].includes(field.dataType)
          ? "any"
          : undefined
      }
      value={String(value ?? "")}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

export function CustomObjectPage({
  objectCode,
  navigate,
}: {
  objectCode: string;
  navigate: (path: string) => void;
}) {
  const [result, setResult] = useState<ObjectResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<CustomRecord | null>(null);
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [relations, setRelations] = useState<Record<string, string>>({});
  const [relationOptions, setRelationOptions] = useState<
    Record<string, Array<{ id: string; label: string }>>
  >({});
  const [saving, setSaving] = useState(false);
  const [evaluation, setEvaluation] = useState<Evaluation | null>(null);
  const [bannerDismissed, setBannerDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(`crm_dismiss_obj_banner_${objectCode}`) === "true";
    } catch {
      return false;
    }
  });

  const dismissBanner = () => {
    setBannerDismissed(true);
    try {
      localStorage.setItem(`crm_dismiss_obj_banner_${objectCode}`, "true");
    } catch {
      // ignore
    }
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await api<ObjectResult>(
        `/api/custom-objects/${objectCode}/records?status=${showArchived ? "deactivated" : "active"}&search=${encodeURIComponent(search)}`,
      );
      setResult(data);
    } catch (nextError) {
      setError(
        nextError instanceof Error
          ? nextError.message
          : "Не удалось загрузить записи",
      );
    } finally {
      setLoading(false);
    }
  }, [objectCode, search, showArchived]);
  useEffect(() => {
    load();
  }, [load]);

  const editableFields = useMemo(
    () =>
      result?.fields.filter(
        (field) =>
          !field.isProtected &&
          !["relation", "formula", "rollup"].includes(field.valueSource),
      ) || [],
    [result],
  );
  const computedFields = useMemo(
    () =>
      result?.fields.filter((field) =>
        ["formula", "rollup"].includes(field.valueSource),
      ) || [],
    [result],
  );
  const openEditor = async (record?: CustomRecord) => {
    if (!result) return;
    const editableValues = Object.fromEntries(
      Object.entries(record?.values || {}).filter(
        ([code]) =>
          !result.fields.find((field) => field.code === code)?.isMasked,
      ),
    );
    setEditing(record || null);
    setValues(editableValues);
    setRelations(record?.relations || {});
    setEvaluation(
      record
        ? {
            values: editableValues,
            states: record.fieldStates || {},
            explanations: record.explanations || {},
            selectOptions: {},
          }
        : null,
    );
    setEditorOpen(true);
  };
  useEffect(() => {
    if (!editorOpen || !result) return;
    const timeout = window.setTimeout(async () => {
      try {
        const next = await api<Evaluation>(
          `/api/custom-objects/${objectCode}/evaluate`,
          {
            method: "POST",
            body: JSON.stringify({ recordId: editing?.id, values, relations }),
          },
        );
        setEvaluation(next);
        setValues((current) => {
          const merged = { ...current };
          let changed = false;
          for (const [code, value] of Object.entries(next.values))
            if (
              (merged[code] === undefined ||
                merged[code] === null ||
                merged[code] === "") &&
              value !== null &&
              value !== undefined &&
              !["formula", "rollup"].includes(
                result.fields.find((field) => field.code === code)
                  ?.valueSource || "",
              )
            ) {
              merged[code] = value;
              changed = true;
            }
          return changed ? merged : current;
        });
        const entries = await Promise.all(
          result.relations.map(
            async (relation) =>
              [
                relation.code,
                (
                  await api<{ items: Array<{ id: string; label: string }> }>(
                    `/api/custom-objects/${objectCode}/relation-options/${relation.targetObjectCode}`,
                    {
                      method: "POST",
                      body: JSON.stringify({
                        fieldCode: relation.code,
                        values: next.values,
                      }),
                    },
                  )
                ).items,
              ] as const,
          ),
        );
        setRelationOptions(Object.fromEntries(entries));
      } catch (nextError) {
        toast.error(
          nextError instanceof Error
            ? nextError.message
            : "Не удалось рассчитать условия формы",
        );
      }
    }, 180);
    return () => window.clearTimeout(timeout);
  }, [editorOpen, editing?.id, objectCode, relations, result, values]);
  const save = async () => {
    setSaving(true);
    try {
      const normalizedValues = { ...values };
      for (const field of editableFields)
        if (field.dataType === "datetime" && normalizedValues[field.code])
          normalizedValues[field.code] = new Date(
            String(normalizedValues[field.code]),
          ).toISOString();
      await api(
        `/api/custom-objects/${objectCode}/records${editing ? `/${editing.id}` : ""}`,
        {
          method: editing ? "PUT" : "POST",
          body: JSON.stringify({
            values: normalizedValues,
            relations,
            position: editing?.position || 0,
          }),
        },
      );
      toast.success(editing ? "Запись сохранена" : "Запись создана");
      setEditorOpen(false);
      await load();
    } catch (nextError) {
      toast.error(
        nextError instanceof Error
          ? nextError.message
          : "Не удалось сохранить запись",
      );
    } finally {
      setSaving(false);
    }
  };
  const changeStatus = async (record: CustomRecord) => {
    const next = record.status === "active" ? "deactivated" : "active";
    try {
      await api(
        `/api/custom-objects/${objectCode}/records/${record.id}/status`,
        {
          method: "PUT",
          body: JSON.stringify({ status: next, confirm: true }),
        },
      );
      toast.success(
        next === "active" ? "Запись восстановлена" : "Запись деактивирована",
      );
      setEditorOpen(false);
      await load();
    } catch (nextError) {
      toast.error(
        nextError instanceof Error
          ? nextError.message
          : "Не удалось изменить статус",
      );
    }
  };

  if (error)
    return (
      <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-8 text-center">
        <h1 className="font-semibold">Раздел недоступен</h1>
        <p className="mt-1 text-sm text-muted-foreground">{error}</p>
        <Button className="mt-4" variant="outline" onClick={load}>
          Повторить
        </Button>
      </div>
    );
  if (!result)
    return (
      <div className="flex h-64 items-center justify-center text-sm text-muted-foreground">
        <Loader2 className="mr-2 size-4 animate-spin" />
        Загрузка объекта…
      </div>
    );

  const primaryField =
    editableFields.find((field) =>
      ["text", "phone", "email"].includes(field.dataType),
    ) || editableFields[0];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="flex size-8 items-center justify-center rounded-lg bg-muted">
              <MetadataIcon code={result.object.icon} className="size-5" />
            </span>
            <h1 className="text-xl font-semibold">
              {result.object.pluralLabel}
            </h1>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {result.object.description ||
              `Записи объекта «${result.object.singularLabel}»`}
          </p>
        </div>
        {result.permissions.create && !showArchived && (
          <Button onClick={() => openEditor()}>
            <Plus />
            Создать
          </Button>
        )}
      </div>

      {!bannerDismissed && (
        <div className="relative flex flex-col gap-3 rounded-xl border border-primary/20 bg-primary/5 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Sparkles className="size-5" />
            </div>
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-foreground">
                  Это настраиваемый объект клиники
                </h2>
                <span className="inline-flex items-center rounded-sm bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                  Конструктор No-Code
                </span>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed max-w-3xl">
                В Heew владельцы клиник могут самостоятельно создавать любые нужные разделы — например,
                страховые полисы (ДМС), диспансеризацию, направления в лабораторию, учёт оборудования или передержку.
                Вы сами определяете набор полей, типы данных и связи с клиентами и питомцами.
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 self-end sm:self-center">
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate("/settings/objects")}
              className="gap-1.5 text-xs bg-background shadow-xs hover:bg-muted"
            >
              <Settings className="size-3.5" />
              Конструктор объектов
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={dismissBanner}
              className="size-8 text-muted-foreground hover:text-foreground"
              title="Скрыть подсказку"
            >
              <X className="size-4" />
            </Button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-64 flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-9"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={`Поиск: ${result.object.pluralLabel.toLocaleLowerCase("ru")}`}
          />
        </div>
        <Button
          variant={showArchived ? "secondary" : "outline"}
          onClick={() => setShowArchived((value) => !value)}
        >
          {showArchived ? <RotateCcw /> : <Archive />}
          {showArchived ? "Активные записи" : "Деактивированные"}
        </Button>
      </div>
      <UniversalRecordView
        objectCode={objectCode}
        records={result.items}
        loading={loading}
        error={error}
        defaultColumnCodes={editableFields
          .slice(0, 6)
          .map((field) => field.code)}
        primaryFieldCode={primaryField?.code || "id"}
        valueMap={(record) => ({
          ...record.values,
          id: record.id,
          created_at: record.createdAt,
          updated_at: record.updatedAt,
        })}
        onOpenRecord={(record) => openEditor(record)}
        emptyTitle={
          showArchived
            ? "Деактивированных записей нет"
            : `Пока нет записей «${result.object.pluralLabel}»`
        }
      />
      <Dialog open={editorOpen} onOpenChange={setEditorOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {editing
                ? result.object.singularLabel
                : `Новый объект: ${result.object.singularLabel.toLocaleLowerCase("ru")}`}
            </DialogTitle>
            <DialogDescription>
              {editing
                ? `ID ${editing.id}`
                : "Заполните данные. Обязательные поля отмечены звёздочкой."}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            {editableFields
              .filter(
                (field) => evaluation?.states[field.code]?.visible !== false,
              )
              .map((field) => (
                <div
                  key={field.id}
                  className={
                    field.dataType === "long_text" ? "sm:col-span-2" : ""
                  }
                >
                  <Label>
                    {field.label}
                    {(evaluation?.states[field.code]?.required ??
                    field.isRequired)
                      ? " *"
                      : ""}
                  </Label>
                  <div className="mt-1.5">
                    <FieldEditor
                      field={field}
                      value={values[field.code]}
                      options={evaluation?.selectOptions[field.code]}
                      onChange={(value) =>
                        setValues((current) => ({
                          ...current,
                          [field.code]: value,
                        }))
                      }
                    />
                  </div>
                  {field.isMasked && editing && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Текущее значение скрыто. Новый ввод заменит его.
                    </p>
                  )}
                  {field.description && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {field.description}
                    </p>
                  )}
                  <p className="sr-only">
                    {metadataLabel(DATA_TYPE_LABELS, field.dataType)}
                  </p>
                </div>
              ))}
            {result.relations
              .filter(
                (relation) =>
                  evaluation?.states[relation.code]?.visible !== false,
              )
              .map((relation) => (
                <div key={relation.id}>
                  <Label>
                    {relation.label}
                    {(evaluation?.states[relation.code]?.required ??
                    result.fields.find((field) => field.code === relation.code)
                      ?.isRequired)
                      ? " *"
                      : ""}
                  </Label>
                  <Select
                    value={relations[relation.code] || "none"}
                    onValueChange={(value) =>
                      setRelations((current) => ({
                        ...current,
                        [relation.code]: value === "none" ? "" : String(value),
                      }))
                    }
                  >
                    <SelectTrigger className="mt-1.5">
                      <SelectValue>
                        {relationOptions[relation.code]?.find(
                          (item) => item.id === relations[relation.code],
                        )?.label || "Не выбрано"}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Не выбрано</SelectItem>
                      {(relationOptions[relation.code] || []).map((item) => (
                        <SelectItem key={item.id} value={item.id}>
                          {item.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ))}
            {computedFields
              .filter(
                (field) => evaluation?.states[field.code]?.visible !== false,
              )
              .map((field) => (
                <div
                  key={field.id}
                  className="rounded-lg border bg-muted/20 p-3"
                >
                  <Label>{field.label}</Label>
                  <p className="mt-1 text-lg font-semibold">
                    {String(evaluation?.values[field.code] ?? "—")}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {field.valueSource === "formula"
                      ? "Рассчитано по формуле"
                      : `Агрегация по связи · источников: ${evaluation?.explanations[field.code]?.relatedRecordCount ?? 0}`}
                  </p>
                </div>
              ))}
          </div>
          <DialogFooter className="flex-wrap sm:justify-between">
            {editing &&
            (editing.status === "active"
              ? result.permissions.deactivate
              : result.permissions.restore) ? (
              <Button
                variant="outline"
                className={
                  editing.status === "active" ? "text-destructive" : ""
                }
                onClick={() => changeStatus(editing)}
              >
                {editing.status === "active" ? <Archive /> : <RotateCcw />}
                {editing.status === "active"
                  ? "Деактивировать"
                  : "Восстановить"}
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setEditorOpen(false)}>
                Закрыть
              </Button>
              {(!editing ||
                (result.permissions.update && editing.status === "active")) && (
                <Button onClick={save} disabled={saving}>
                  {saving && <Loader2 className="animate-spin" />}Сохранить
                </Button>
              )}
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <button
        type="button"
        className="sr-only"
        onClick={() => navigate(`/objects/${objectCode}`)}
      >
        Обновить адрес раздела
      </button>
    </div>
  );
}
