import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Columns3,
  CopyPlus,
  Loader2,
  Monitor,
  Plus,
  Save,
  Send,
  Smartphone,
} from "lucide-react";
import { toast } from "sonner";
import {
  RecordLayoutPreview,
  type LayoutDefinition,
  type LayoutWidgetDefinition,
} from "@/components/metadata/record-layout";
import { CustomSelect } from "@/components/ui/custom-select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  LAYOUT_SCOPE_LABELS,
  LIFECYCLE_STATUS_LABELS,
  metadataLabel,
} from "@/lib/metadata-labels";
import {
  SETTINGS_BTN_PRIMARY,
  SETTINGS_BTN_SECONDARY,
  SettingsPageHeader,
  SettingsPanel,
  SettingsStatusDot,
} from "@/components/settings/settings-ui";
import { cn } from "@/lib/utils";

interface ObjectSchema {
  object: {
    id: string;
    code: string;
    singularLabel: string;
    pluralLabel: string;
  };
  fields: Array<{ code: string; label: string }>;
}

interface LayoutTargets {
  roles: Array<{ id: number; name: string; code: string }>;
  branches: Array<{ id: number; name: string }>;
}

const OBJECT_OPTIONS = [
  { value: "client", label: "Клиенты" },
  { value: "pet", label: "Питомцы" },
];

const SCOPE_OPTIONS = [
  { value: "global", label: "Вся клиника" },
  { value: "role", label: "Роль" },
  { value: "branch", label: "Филиал" },
  { value: "role_branch", label: "Роль и филиал" },
];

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

export function ViewsLayoutsSettingsPage() {
  const [objectCode, setObjectCode] = useState("client");
  const [schema, setSchema] = useState<ObjectSchema | null>(null);
  const [items, setItems] = useState<LayoutDefinition[]>([]);
  const [targets, setTargets] = useState<LayoutTargets>({
    roles: [],
    branches: [],
  });
  const [selectedId, setSelectedId] = useState("");
  const [draft, setDraft] = useState<LayoutDefinition | null>(null);
  const [preview, setPreview] = useState<"desktop" | "mobile">("desktop");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const nextSchema = await api<ObjectSchema>(
        `/api/metadata/schema/${objectCode}`,
      );
      const [result, nextTargets] = await Promise.all([
        api<{ items: LayoutDefinition[] }>(
          `/api/metadata/layouts?objectId=${nextSchema.object.id}`,
        ),
        api<LayoutTargets>("/api/metadata/layout-targets"),
      ]);
      setSchema(nextSchema);
      setItems(result.items);
      setTargets(nextTargets);
      setSelectedId((current) =>
        result.items.some((item) => item.id === current)
          ? current
          : result.items[0]?.id || "",
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Не удалось загрузить макеты",
      );
    } finally {
      setLoading(false);
    }
  }, [objectCode]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const selected = items.find((item) => item.id === selectedId);
    setDraft(selected ? structuredClone(selected) : null);
  }, [items, selectedId]);

  const editable = Boolean(draft && !draft.isSystem && draft.status === "draft");

  const createDraft = async () => {
    if (!schema) return;
    const source = items.find((item) => item.status === "published") || items[0];
    const tabs =
      source?.tabs.map((tab) => ({
        code: tab.code,
        label: tab.label,
        widgets: tab.widgets.map((widget) => ({
          code: widget.code,
          type: widget.type,
          title: widget.title,
          fieldCodes: widget.fieldCodes,
          settings: widget.settings,
        })),
      })) || [
        {
          code: "overview",
          label: "Обзор",
          widgets: [
            {
              code: objectCode === "pet" ? "clinical_header" : "identity",
              type: objectCode === "pet" ? "clinical_header" : "fields",
              title: "Основная информация",
              fieldCodes: schema.fields.slice(0, 6).map((field) => field.code),
              settings: {},
            },
            ...(objectCode === "pet"
              ? [
                  {
                    code: "medical_timeline",
                    type: "timeline",
                    title: "Медицинская история",
                    fieldCodes: [],
                    settings: {},
                  },
                ]
              : []),
          ],
        },
      ];
    setSaving(true);
    try {
      const result = await api<{ layout: LayoutDefinition }>(
        "/api/metadata/layouts",
        {
          method: "POST",
          body: JSON.stringify({
            objectId: schema.object.id,
            name: `Новый макет: ${schema.object.singularLabel}`,
            scope: "global",
            position: items.length,
            tabs,
            reason: "Создание черновика макета",
          }),
        },
      );
      await load();
      setSelectedId(result.layout.id);
      toast.success("Черновик макета создан");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Не удалось создать макет",
      );
    } finally {
      setSaving(false);
    }
  };

  const updateTab = (
    tabCode: string,
    patch: { label?: string; widgets?: LayoutWidgetDefinition[] },
  ) =>
    setDraft((current) =>
      current
        ? {
            ...current,
            tabs: current.tabs.map((tab) =>
              tab.code === tabCode ? { ...tab, ...patch } : tab,
            ),
          }
        : current,
    );

  const toggleWidgetField = (
    tabCode: string,
    widgetCode: string,
    fieldCode: string,
  ) => {
    setDraft((current) => {
      if (!current) return current;
      return {
        ...current,
        tabs: current.tabs.map((tab) => {
          if (tab.code !== tabCode) return tab;
          return {
            ...tab,
            widgets: tab.widgets.map((widget) => {
              if (widget.code !== widgetCode) return widget;
              const exists = widget.fieldCodes.includes(fieldCode);
              return {
                ...widget,
                fieldCodes: exists
                  ? widget.fieldCodes.filter((c) => c !== fieldCode)
                  : [...widget.fieldCodes, fieldCode],
              };
            }),
          };
        }),
      };
    });
  };

  const persistDraft = async () => {
    if (!draft) return false;
    await api(`/api/metadata/layouts/${draft.id}`, {
      method: "PUT",
      body: JSON.stringify({
        name: draft.name,
        scope: draft.scope,
        roleId: draft.roleId,
        branchId: draft.branchId,
        position: draft.position,
        tabs: draft.tabs,
        reason: "Сохранение макета из настроек",
      }),
    });
    return true;
  };

  const save = async () => {
    if (!draft) return false;
    setSaving(true);
    try {
      await persistDraft();
      await load();
      toast.success("Макет сохранён");
      return true;
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Не удалось сохранить макет",
      );
      return false;
    } finally {
      setSaving(false);
    }
  };

  const publish = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      await persistDraft();
      await api(`/api/metadata/layouts/${draft.id}/status`, {
        method: "PUT",
        body: JSON.stringify({
          status: "published",
          confirm: true,
          reason: "Публикация проверенного макета",
        }),
      });
      await load();
      toast.success("Макет опубликован");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Не удалось опубликовать макет",
      );
    } finally {
      setSaving(false);
    }
  };

  const fieldOptions = useMemo(() => schema?.fields || [], [schema]);
  const fieldLabels = useMemo(
    () =>
      Object.fromEntries(fieldOptions.map((field) => [field.code, field.label])),
    [fieldOptions],
  );
  const roleOptions = useMemo(
    () => targets.roles.map((r) => ({ value: String(r.id), label: r.name })),
    [targets.roles],
  );
  const branchOptions = useMemo(
    () => targets.branches.map((b) => ({ value: String(b.id), label: b.name })),
    [targets.branches],
  );
  const layoutOptions = useMemo(
    () =>
      items.map((item) => ({
        value: item.id,
        label: `${item.name} · ${metadataLabel(LIFECYCLE_STATUS_LABELS, item.status)}`,
      })),
    [items],
  );

  return (
    <div className="min-w-0 space-y-5">
      <SettingsPageHeader
        title="Макеты карточек"
        description="Настройка карточек клиентов и питомцев по ролям и филиалам с предпросмотром."
        actions={
          <div className="flex items-center gap-2">
            {editable && (
              <>
                <button
                  type="button"
                  className={SETTINGS_BTN_SECONDARY}
                  onClick={() => void save()}
                  disabled={saving}
                >
                  <Save className="size-3.5" />
                  Сохранить
                </button>
                <button
                  type="button"
                  className={SETTINGS_BTN_PRIMARY}
                  onClick={() => void publish()}
                  disabled={saving}
                >
                  <Send className="size-3.5" />
                  Опубликовать
                </button>
              </>
            )}
            <button
              type="button"
              className={editable ? SETTINGS_BTN_SECONDARY : SETTINGS_BTN_PRIMARY}
              onClick={() => void createDraft()}
              disabled={saving || loading}
            >
              <CopyPlus className="size-3.5" />
              Новый макет
            </button>
          </div>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E4E7EC] bg-white px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="w-40">
            <CustomSelect
              size="sm"
              value={objectCode}
              onChange={(value) => {
                setObjectCode(value || "client");
                setSelectedId("");
              }}
              options={OBJECT_OPTIONS}
              ariaLabel="Объект макета"
            />
          </div>
          <div className="w-72">
            <CustomSelect
              size="sm"
              value={selectedId}
              onChange={setSelectedId}
              options={layoutOptions}
              placeholder={loading ? "Загрузка…" : "Выберите макет"}
              ariaLabel="Выбор макета"
              disabled={loading || items.length === 0}
            />
          </div>
        </div>
        {draft && (
          <div className="flex items-center gap-3">
            <span className="text-[12px] text-[#525866]">
              {metadataLabel(LAYOUT_SCOPE_LABELS, draft.scope)}
              {draft.isSystem ? " · системный" : ""}
            </span>
            <SettingsStatusDot
              tone={draft.status === "published" ? "active" : "neutral"}
              label={metadataLabel(LIFECYCLE_STATUS_LABELS, draft.status)}
            />
          </div>
        )}
      </div>

      {loading ? (
        <div className="flex h-64 items-center justify-center gap-2 rounded-xl border border-[#E4E7EC] bg-white text-[13px] text-[#525866]">
          <Loader2 className="size-4 animate-spin" />
          Загрузка макетов…
        </div>
      ) : !draft ? (
        <div className="flex min-h-64 items-center justify-center rounded-xl border border-[#E4E7EC] bg-white text-[13px] text-[#525866]">
          Выберите или создайте макет
        </div>
      ) : (
        <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(380px,0.95fr)]">
          <div className="min-w-0 space-y-4">
            {editable && (
              <SettingsPanel title="Параметры черновика">
                <div className="grid gap-3 md:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label className="text-[12px] font-medium text-[#525866]">
                      Название
                    </Label>
                    <Input
                      value={draft.name}
                      onChange={(event) =>
                        setDraft({ ...draft, name: event.target.value })
                      }
                      className="h-9 border-[#E4E7EC] text-[13px]"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-[12px] font-medium text-[#525866]">
                      Область действия
                    </Label>
                    <CustomSelect
                      value={draft.scope}
                      onChange={(value) =>
                        setDraft({
                          ...draft,
                          scope: (value || "global") as LayoutDefinition["scope"],
                          roleId: null,
                          branchId: null,
                        })
                      }
                      options={SCOPE_OPTIONS}
                      ariaLabel="Область действия макета"
                    />
                  </div>
                  {draft.scope.includes("role") && (
                    <div className="space-y-1.5">
                      <Label className="text-[12px] font-medium text-[#525866]">
                        Роль
                      </Label>
                      <CustomSelect
                        value={draft.roleId ? String(draft.roleId) : ""}
                        onChange={(value) =>
                          setDraft({
                            ...draft,
                            roleId: value ? Number(value) : null,
                          })
                        }
                        options={roleOptions}
                        placeholder="Не выбрана"
                        ariaLabel="Роль макета"
                      />
                    </div>
                  )}
                  {draft.scope.includes("branch") && (
                    <div className="space-y-1.5">
                      <Label className="text-[12px] font-medium text-[#525866]">
                        Филиал
                      </Label>
                      <CustomSelect
                        value={draft.branchId ? String(draft.branchId) : ""}
                        onChange={(value) =>
                          setDraft({
                            ...draft,
                            branchId: value ? Number(value) : null,
                          })
                        }
                        options={branchOptions}
                        placeholder="Не выбран"
                        ariaLabel="Филиал макета"
                      />
                    </div>
                  )}
                </div>
              </SettingsPanel>
            )}

            {draft.tabs.map((tab) => (
              <SettingsPanel
                key={tab.code}
                title={`Вкладка: ${tab.label}`}
                description={
                  !editable
                    ? "Системный или опубликованный макет защищён от прямых правок — создайте новый черновик на его основе."
                    : undefined
                }
                actions={
                  editable ? (
                    <button
                      type="button"
                      className={SETTINGS_BTN_SECONDARY}
                      onClick={() =>
                        updateTab(tab.code, {
                          widgets: [
                            ...tab.widgets,
                            {
                              id: `new-${Date.now()}`,
                              code: `fields_${Date.now()}`,
                              type: "fields",
                              title: "Новый блок полей",
                              fieldCodes: fieldOptions[0]
                                ? [fieldOptions[0].code]
                                : [],
                              settings: {},
                              position: tab.widgets.length,
                              isProtected: false,
                            },
                          ],
                        })
                      }
                    >
                      <Plus className="size-3.5" />
                      Добавить блок
                    </button>
                  ) : undefined
                }
              >
                <div className="space-y-4">
                  {editable && (
                    <div className="flex items-center gap-2">
                      <Columns3 className="size-4 shrink-0 text-[#868C98]" />
                      <Input
                        value={tab.label}
                        onChange={(event) =>
                          updateTab(tab.code, { label: event.target.value })
                        }
                        className="h-8 max-w-xs border-[#E4E7EC] text-[13px]"
                      />
                    </div>
                  )}
                  <div className="divide-y divide-[#EEF0F3] rounded-lg border border-[#E4E7EC]">
                    {tab.widgets.map((widget) => {
                      const activeFields = fieldOptions.filter((f) =>
                        widget.fieldCodes.includes(f.code),
                      );
                      return (
                        <div key={widget.code} className="p-3.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[13px] font-medium text-[#111318]">
                              {widget.title}
                            </span>
                            {widget.isProtected && (
                              <span className="text-[11px] text-[#868C98]">
                                Обязательный блок
                              </span>
                            )}
                          </div>
                          {!editable || widget.isProtected ? (
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {activeFields.length === 0 ? (
                                <span className="text-[12px] text-[#868C98]">
                                  Системный контент блока
                                </span>
                              ) : (
                                activeFields.map((field) => (
                                  <span
                                    key={field.code}
                                    className="rounded-md border border-[#E4E7EC] bg-[#FAFBFB] px-2 py-0.5 text-[12px] text-[#111318]"
                                  >
                                    {field.label}
                                  </span>
                                ))
                              )}
                            </div>
                          ) : (
                            <div className="mt-2.5 flex flex-wrap gap-1.5">
                              {fieldOptions.map((field) => {
                                const selected = widget.fieldCodes.includes(
                                  field.code,
                                );
                                return (
                                  <button
                                    key={field.code}
                                    type="button"
                                    onClick={() =>
                                      toggleWidgetField(
                                        tab.code,
                                        widget.code,
                                        field.code,
                                      )
                                    }
                                    className={cn(
                                      "rounded-md border px-2 py-0.5 text-[12px] transition-colors",
                                      selected
                                        ? "border-[#0F766E] bg-[#E6F4F2] font-medium text-[#0F766E]"
                                        : "border-[#E4E7EC] bg-white text-[#525866] hover:bg-[#F9FAFB]",
                                    )}
                                  >
                                    {field.label}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </SettingsPanel>
            ))}
          </div>

          <div className="h-fit xl:sticky xl:top-20">
            <SettingsPanel
              title="Предпросмотр"
              actions={
                <div className="inline-flex rounded-lg bg-[#ECEEF2] p-0.5">
                  <button
                    type="button"
                    onClick={() => setPreview("desktop")}
                    aria-label="Предпросмотр на компьютере"
                    className={cn(
                      "rounded-md p-1.5 transition-colors",
                      preview === "desktop"
                        ? "bg-white text-[#111318]"
                        : "text-[#525866] hover:text-[#111318]",
                    )}
                  >
                    <Monitor className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreview("mobile")}
                    aria-label="Предпросмотр на телефоне"
                    className={cn(
                      "rounded-md p-1.5 transition-colors",
                      preview === "mobile"
                        ? "bg-white text-[#111318]"
                        : "text-[#525866] hover:text-[#111318]",
                    )}
                  >
                    <Smartphone className="size-3.5" />
                  </button>
                </div>
              }
              contentClassName="bg-[#FAFBFB] p-4"
            >
              <RecordLayoutPreview
                layout={draft}
                compact={preview === "mobile"}
                fieldLabels={fieldLabels}
              />
            </SettingsPanel>
          </div>
        </div>
      )}
    </div>
  );
}
