import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Archive,
  ChevronLeft,
  ChevronRight,
  Download,
  FileJson,
  GitBranch,
  KeyRound,
  Loader2,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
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
import {
  DATA_TYPE_LABELS,
  LIFECYCLE_STATUS_LABELS,
  metadataLabel,
} from "@/lib/metadata-labels";
import { MetadataIcon } from "@/components/metadata/metadata-icon";
import { METADATA_ICON_OPTIONS } from "@/lib/metadata-icon-options";
import { CustomObjectBehaviorsDialog } from "@/components/settings/custom-object-behaviors-dialog";

interface ObjectItem {
  id: string;
  code: string;
  singularLabel: string;
  pluralLabel: string;
  icon: string;
  description: string;
  status: string;
}
interface DraftField {
  code: string;
  label: string;
  dataType: string;
  isRequired: boolean;
  isUnique: boolean;
  isSensitive: boolean;
  validation?: { options?: Array<{ code: string; label: string }> };
}
interface DraftRelation {
  code: string;
  label: string;
  reverseLabel: string;
  targetObjectCode: string;
  isRequired: boolean;
}
interface PermissionSnapshot {
  roles: Array<{ id: number; code: string; name: string }>;
  objectGrants: Array<{
    role_id: number;
    can_view: number;
    can_create: number;
    can_update: number;
    can_deactivate: number;
    can_restore: number;
    can_destroy: number;
    can_export: number;
  }>;
  fields: Array<{
    id: string;
    code: string;
    label: string;
    isProtected: boolean;
  }>;
  fieldGrants: Array<{
    role_id: number;
    field_definition_id: string;
    can_view: number;
    can_update: number;
    access?: "none" | "view" | "edit";
  }>;
  recordPolicy?: { enabled: false; mode: "all"; reason: string };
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
const emptyObject = () => ({
  singularLabel: "",
  pluralLabel: "",
  code: "",
  icon: "clipboard-list",
  description: "",
});
export function CustomObjectsSettingsPage({
  navigate,
}: {
  navigate: (path: string) => void;
}) {
  const [items, setItems] = useState<ObjectItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [object, setObject] = useState(emptyObject);
  const [fields, setFields] = useState<DraftField[]>([]);
  const [relations, setRelations] = useState<DraftRelation[]>([]);
  const [saving, setSaving] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importJson, setImportJson] = useState("");
  const [impact, setImpact] = useState<{
    object: ObjectItem;
    counts: Record<string, number>;
    total: number;
    confirmationToken: string;
  } | null>(null);
  const [permissionsOpen, setPermissionsOpen] = useState(false);
  const [permissionCode, setPermissionCode] = useState("");
  const [permissionSnapshot, setPermissionSnapshot] =
    useState<PermissionSnapshot | null>(null);
  const [objectGrants, setObjectGrants] = useState<
    Record<number, Record<string, boolean>>
  >({});
  const [fieldGrants, setFieldGrants] = useState<
    Record<string, Record<number, "none" | "view" | "edit">>
  >({});
  const [behaviorsCode, setBehaviorsCode] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setItems(
        (
          await api<{ items: ObjectItem[] }>(
            "/api/custom-objects?includeInactive=true",
          )
        ).items,
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Не удалось загрузить объекты",
      );
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const startWizard = () => {
    setObject(emptyObject());
    setFields([]);
    setRelations([]);
    setStep(0);
    setWizardOpen(true);
  };
  const canContinue =
    step === 0
      ? Boolean(
          object.singularLabel.trim() &&
          object.pluralLabel.trim() &&
          /^[a-z][a-z0-9_]{1,62}$/.test(object.code),
        )
      : step === 1
        ? fields.every(
            (field) =>
              field.label.trim() && /^[a-z][a-z0-9_]{1,62}$/.test(field.code),
          )
        : relations.every(
            (relation) =>
              relation.label.trim() &&
              /^[a-z][a-z0-9_]{1,62}$/.test(relation.code) &&
              relation.targetObjectCode,
          );
  const create = async () => {
    setSaving(true);
    try {
      const result = await api<{ object: ObjectItem }>("/api/custom-objects", {
        method: "POST",
        body: JSON.stringify({
          ...object,
          fields,
          relations,
          reason: "Создание пользовательского объекта через мастер",
        }),
      });
      toast.success(`Объект «${result.object.pluralLabel}» создан`);
      setWizardOpen(false);
      await load();
      navigate(`/objects/${result.object.code}`);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Не удалось создать объект",
      );
    } finally {
      setSaving(false);
    }
  };
  const lifecycle = async (
    item: ObjectItem,
    action: "deactivate" | "restore",
  ) => {
    try {
      await api(`/api/custom-objects/${item.code}/lifecycle/${action}`, {
        method: "POST",
        body: JSON.stringify({
          confirm: true,
          reason:
            action === "restore"
              ? "Восстановление пользовательского объекта"
              : "Деактивация пользовательского объекта",
        }),
      });
      toast.success(
        action === "restore" ? "Объект восстановлен" : "Объект деактивирован",
      );
      await load();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Не удалось изменить состояние",
      );
    }
  };
  const previewImpact = async (item: ObjectItem) => {
    try {
      setImpact(
        await api(`/api/custom-objects/${item.code}/lifecycle/impact`, {
          method: "POST",
          body: JSON.stringify({
            reason: "Просмотр последствий удаления объекта",
          }),
        }),
      );
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Не удалось рассчитать последствия",
      );
    }
  };
  const destroy = async () => {
    if (!impact) return;
    try {
      await api(`/api/custom-objects/${impact.object.code}/lifecycle/destroy`, {
        method: "POST",
        body: JSON.stringify({
          confirm: true,
          confirmationToken: impact.confirmationToken,
          reason:
            "Безвозвратное удаление определения пользовательского объекта",
        }),
      });
      toast.success("Определение объекта удалено безвозвратно");
      setImpact(null);
      await load();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Не удалось удалить объект",
      );
    }
  };
  const download = async (item: ObjectItem, includeData: boolean) => {
    try {
      const definition = await api<Record<string, unknown>>(
        `/api/custom-objects/${item.code}/export?includeData=${includeData}`,
      );
      const blob = new Blob([JSON.stringify(definition, null, 2)], {
        type: "application/json",
      });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `heew-${item.code}${includeData ? "-with-data" : ""}.json`;
      link.click();
      URL.revokeObjectURL(link.href);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Не удалось экспортировать объект",
      );
    }
  };
  const importDefinition = async () => {
    setSaving(true);
    try {
      const definition = JSON.parse(importJson);
      const result = await api<{ object: ObjectItem }>(
        "/api/custom-objects/import",
        {
          method: "POST",
          body: JSON.stringify({
            definition,
            reason: "Импорт определения пользовательского объекта",
          }),
        },
      );
      toast.success(`Объект «${result.object.pluralLabel}» импортирован`);
      setImportOpen(false);
      setImportJson("");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Некорректный JSON");
    } finally {
      setSaving(false);
    }
  };

  const openPermissions = async (code: string) => {
    setPermissionCode(code);
    setPermissionsOpen(true);
    setPermissionSnapshot(null);
    try {
      const snapshot = await api<PermissionSnapshot>(
        `/api/custom-objects/${code}/permissions`,
      );
      setPermissionSnapshot(snapshot);
      setObjectGrants(
        Object.fromEntries(
          snapshot.roles.map((role) => {
            const grant = snapshot.objectGrants.find(
              (item) => item.role_id === role.id,
            );
            return [
              role.id,
              {
                view: grant?.can_view === 1,
                create: grant?.can_create === 1,
                update: grant?.can_update === 1,
                deactivate: grant?.can_deactivate === 1,
                restore: grant?.can_restore === 1,
                destroy: grant?.can_destroy === 1,
                export: grant?.can_export === 1,
              },
            ];
          }),
        ),
      );
      setFieldGrants(
        Object.fromEntries(
          snapshot.fields.map((field) => [
            field.id,
            Object.fromEntries(
              snapshot.roles.map((role) => {
                const grant = snapshot.fieldGrants.find(
                  (item) =>
                    item.role_id === role.id &&
                    item.field_definition_id === field.id,
                );
                return [
                  role.id,
                  grant?.access ||
                    (grant?.can_update === 1
                      ? "edit"
                      : grant?.can_view === 1
                        ? "view"
                        : "none"),
                ];
              }),
            ),
          ]),
        ),
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Не удалось загрузить права",
      );
    }
  };
  const savePermissions = async () => {
    if (!permissionSnapshot) return;
    setSaving(true);
    try {
      await api(`/api/custom-objects/${permissionCode}/permissions`, {
        method: "PUT",
        body: JSON.stringify({
          reason: "Настройка прав пользовательского объекта",
          objectGrants: permissionSnapshot.roles.map((role) => ({
            roleId: role.id,
            canView: objectGrants[role.id]?.view,
            canCreate: objectGrants[role.id]?.create,
            canUpdate: objectGrants[role.id]?.update,
            canDeactivate: objectGrants[role.id]?.deactivate,
            canRestore: objectGrants[role.id]?.restore,
            canDestroy: objectGrants[role.id]?.destroy,
            canExport: objectGrants[role.id]?.export,
          })),
          fieldGrants: permissionSnapshot.fields.flatMap((field) =>
            permissionSnapshot.roles.map((role) => ({
              fieldId: field.id,
              roleId: role.id,
              access: fieldGrants[field.id]?.[role.id] || "none",
            })),
          ),
        }),
      });
      toast.success("Права сохранены");
      setPermissionsOpen(false);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Не удалось сохранить права",
      );
    } finally {
      setSaving(false);
    }
  };

  const targetOptions = useMemo(
    () => [
      { code: "client", label: "Клиент" },
      { code: "pet", label: "Питомец" },
      ...items
        .filter((item) => item.status === "active")
        .map((item) => ({ code: item.code, label: item.singularLabel })),
    ],
    [items],
  );
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Пользовательские объекты</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Создавайте самостоятельные CRM-сущности с полями, связями, правами и
            управляемым жизненным циклом.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setImportOpen(true)}>
            <Upload />
            Импорт
          </Button>
          <Button onClick={startWizard}>
            <Plus />
            Новый объект
          </Button>
        </div>
      </div>
      {loading ? (
        <div className="flex h-52 items-center justify-center rounded-xl border text-sm text-muted-foreground">
          <Loader2 className="mr-2 size-4 animate-spin" />
          Загрузка…
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed p-10 text-center">
          <FileJson className="mx-auto size-9 text-muted-foreground" />
          <h2 className="mt-3 font-medium">
            Пользовательских объектов пока нет
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Создайте первый объект с собственными полями и связями.
          </p>
        </div>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {items.map((item) => (
            <article key={item.id} className="rounded-xl border bg-card p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="flex size-8 items-center justify-center rounded-lg bg-muted">
                      <MetadataIcon code={item.icon} className="size-5" />
                    </span>
                    <h2 className="truncate font-semibold">
                      {item.pluralLabel}
                    </h2>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {item.code} ·{" "}
                    {metadataLabel(LIFECYCLE_STATUS_LABELS, item.status)}
                  </p>
                  <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">
                    {item.description || "Описание не задано"}
                  </p>
                </div>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                {item.status === "active" && (
                  <Button
                    size="sm"
                    onClick={() => navigate(`/objects/${item.code}`)}
                  >
                    Открыть
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => openPermissions(item.code)}
                >
                  <KeyRound />
                  Права
                </Button>
                {item.status === "active" && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setBehaviorsCode(item.code)}
                  >
                    <GitBranch />
                    Условия
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => download(item, false)}
                >
                  <Download />
                  Схема
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => download(item, true)}
                >
                  <Download />С данными
                </Button>
                {item.status === "active" ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="text-destructive"
                    onClick={() => lifecycle(item, "deactivate")}
                  >
                    <Archive />
                    Деактивировать
                  </Button>
                ) : item.status === "deactivated" ? (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => lifecycle(item, "restore")}
                    >
                      <RotateCcw />
                      Восстановить
                    </Button>
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => previewImpact(item)}
                    >
                      <Trash2 />
                      Удалить
                    </Button>
                  </>
                ) : null}
              </div>
            </article>
          ))}
        </div>
      )}

      <CustomObjectBehaviorsDialog
        open={Boolean(behaviorsCode)}
        onOpenChange={(value) => {
          if (!value) setBehaviorsCode("");
        }}
        objectCode={behaviorsCode}
        onChanged={load}
      />

      <Dialog open={wizardOpen} onOpenChange={setWizardOpen}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Мастер пользовательского объекта</DialogTitle>
            <DialogDescription>
              Шаг {step + 1} из 4 ·{" "}
              {
                [
                  "Название и идентификатор",
                  "Поля данных",
                  "Связи",
                  "Проверка перед созданием",
                ][step]
              }
            </DialogDescription>
          </DialogHeader>
          <div className="mb-2 grid grid-cols-4 gap-1">
            {[0, 1, 2, 3].map((index) => (
              <div
                key={index}
                className={`h-1.5 rounded-full ${index <= step ? "bg-primary" : "bg-muted"}`}
              />
            ))}
          </div>
          {step === 0 && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label>Название в единственном числе *</Label>
                <Input
                  className="mt-1.5"
                  value={object.singularLabel}
                  onChange={(event) =>
                    setObject({ ...object, singularLabel: event.target.value })
                  }
                  placeholder="Страховой случай"
                />
              </div>
              <div>
                <Label>Название во множественном числе *</Label>
                <Input
                  className="mt-1.5"
                  value={object.pluralLabel}
                  onChange={(event) =>
                    setObject({ ...object, pluralLabel: event.target.value })
                  }
                  placeholder="Страховые случаи"
                />
              </div>
              <div>
                <Label>Неизменяемый код *</Label>
                <Input
                  className="mt-1.5 font-mono"
                  value={object.code}
                  onChange={(event) =>
                    setObject({
                      ...object,
                      code: event.target.value
                        .toLowerCase()
                        .replace(/[^a-z0-9_]/g, "_"),
                    })
                  }
                  placeholder="insurance_case"
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  Латиница, цифры и подчёркивание. После создания код не
                  меняется.
                </p>
              </div>
              <div className="sm:col-span-2">
                <Label>Иконка</Label>
                <div className="mt-2 grid grid-cols-4 gap-2 sm:grid-cols-6">
                  {METADATA_ICON_OPTIONS.map(([code, label]) => (
                    <button
                      key={code}
                      type="button"
                      title={label}
                      aria-label={label}
                      aria-pressed={object.icon === code}
                      onClick={() => setObject({ ...object, icon: code })}
                      className={`flex min-h-16 flex-col items-center justify-center gap-1 rounded-lg border p-2 text-xs transition-colors ${object.icon === code ? "border-primary bg-primary/10 text-primary" : "hover:bg-muted"}`}
                    >
                      <MetadataIcon code={code} className="size-5" />
                      <span className="line-clamp-1">{label}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="sm:col-span-2">
                <Label>Описание</Label>
                <Textarea
                  className="mt-1.5"
                  value={object.description}
                  onChange={(event) =>
                    setObject({ ...object, description: event.target.value })
                  }
                />
              </div>
            </div>
          )}
          {step === 1 && (
            <div className="space-y-3">
              {fields.map((field, index) => (
                <div
                  key={`${field.code}-${index}`}
                  className="grid gap-2 rounded-lg border p-3 sm:grid-cols-[1fr_1fr_160px_auto]"
                >
                  <Input
                    value={field.label}
                    onChange={(event) =>
                      setFields(
                        fields.map((item, itemIndex) =>
                          itemIndex === index
                            ? { ...item, label: event.target.value }
                            : item,
                        ),
                      )
                    }
                    placeholder="Название поля"
                  />
                  <Input
                    className="font-mono"
                    value={field.code}
                    onChange={(event) =>
                      setFields(
                        fields.map((item, itemIndex) =>
                          itemIndex === index
                            ? {
                                ...item,
                                code: event.target.value
                                  .toLowerCase()
                                  .replace(/[^a-z0-9_]/g, "_"),
                              }
                            : item,
                        ),
                      )
                    }
                    placeholder="field_code"
                  />
                  <Select
                    value={field.dataType}
                    onValueChange={(value) =>
                      setFields(
                        fields.map((item, itemIndex) =>
                          itemIndex === index
                            ? { ...item, dataType: String(value) }
                            : item,
                        ),
                      )
                    }
                  >
                    <SelectTrigger>
                      <SelectValue>
                        {metadataLabel(DATA_TYPE_LABELS, field.dataType)}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {Object.entries(DATA_TYPE_LABELS)
                        .filter(
                          ([code]) =>
                            !["file", "actor", "relation"].includes(code),
                        )
                        .map(([code, label]) => (
                          <SelectItem key={code} value={code}>
                            {label}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label="Удалить поле"
                    onClick={() =>
                      setFields(
                        fields.filter((_, itemIndex) => itemIndex !== index),
                      )
                    }
                  >
                    <Trash2 />
                  </Button>
                  <label className="flex items-center gap-2 text-sm">
                    <Switch
                      checked={field.isRequired}
                      onCheckedChange={(isRequired) =>
                        setFields(
                          fields.map((item, itemIndex) =>
                            itemIndex === index
                              ? { ...item, isRequired }
                              : item,
                          ),
                        )
                      }
                    />
                    Обязательное
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <Switch
                      checked={field.isUnique}
                      onCheckedChange={(isUnique) =>
                        setFields(
                          fields.map((item, itemIndex) =>
                            itemIndex === index ? { ...item, isUnique } : item,
                          ),
                        )
                      }
                    />
                    Уникальное
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <Switch
                      checked={field.isSensitive}
                      onCheckedChange={(isSensitive) =>
                        setFields(
                          fields.map((item, itemIndex) =>
                            itemIndex === index
                              ? { ...item, isSensitive }
                              : item,
                          ),
                        )
                      }
                    />
                    Чувствительное
                  </label>
                  {field.dataType === "select" && (
                    <Textarea
                      className="sm:col-span-2"
                      value={(field.validation?.options || [])
                        .map((option) => `${option.code}:${option.label}`)
                        .join("\n")}
                      onChange={(event) =>
                        setFields(
                          fields.map((item, itemIndex) =>
                            itemIndex === index
                              ? {
                                  ...item,
                                  validation: {
                                    options: event.target.value
                                      .split("\n")
                                      .map((line) => line.trim())
                                      .filter(Boolean)
                                      .map((line, optionIndex) => {
                                        const [rawCode, ...labelParts] =
                                          line.split(":");
                                        return {
                                          code: (labelParts.length
                                            ? rawCode
                                            : `option_${optionIndex + 1}`
                                          )
                                            .trim()
                                            .toLowerCase()
                                            .replace(/[^a-z0-9_]/g, "_"),
                                          label: (labelParts.length
                                            ? labelParts.join(":")
                                            : rawCode
                                          ).trim(),
                                        };
                                      }),
                                  },
                                }
                              : item,
                          ),
                        )
                      }
                      placeholder={"new:Новый\nclosed:Закрыт"}
                    />
                  )}
                </div>
              ))}
              <Button
                variant="outline"
                onClick={() =>
                  setFields([
                    ...fields,
                    {
                      code: `field_${fields.length + 1}`,
                      label: "",
                      dataType: "text",
                      isRequired: false,
                      isUnique: false,
                      isSensitive: false,
                    },
                  ])
                }
              >
                <Plus />
                Добавить поле
              </Button>
            </div>
          )}
          {step === 2 && (
            <div className="space-y-3">
              {relations.map((relation, index) => (
                <div
                  key={`${relation.code}-${index}`}
                  className="grid gap-2 rounded-lg border p-3 sm:grid-cols-2"
                >
                  <Input
                    value={relation.label}
                    onChange={(event) =>
                      setRelations(
                        relations.map((item, itemIndex) =>
                          itemIndex === index
                            ? { ...item, label: event.target.value }
                            : item,
                        ),
                      )
                    }
                    placeholder="Название связи"
                  />
                  <Input
                    className="font-mono"
                    value={relation.code}
                    onChange={(event) =>
                      setRelations(
                        relations.map((item, itemIndex) =>
                          itemIndex === index
                            ? {
                                ...item,
                                code: event.target.value
                                  .toLowerCase()
                                  .replace(/[^a-z0-9_]/g, "_"),
                              }
                            : item,
                        ),
                      )
                    }
                    placeholder="client"
                  />
                  <Select
                    value={relation.targetObjectCode}
                    onValueChange={(targetObjectCode) =>
                      setRelations(
                        relations.map((item, itemIndex) =>
                          itemIndex === index
                            ? {
                                ...item,
                                targetObjectCode: String(targetObjectCode),
                              }
                            : item,
                        ),
                      )
                    }
                  >
                    <SelectTrigger>
                      <SelectValue>
                        {targetOptions.find(
                          (target) => target.code === relation.targetObjectCode,
                        )?.label || "Выберите объект"}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {targetOptions.map((target) => (
                        <SelectItem key={target.code} value={target.code}>
                          {target.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Input
                    value={relation.reverseLabel}
                    onChange={(event) =>
                      setRelations(
                        relations.map((item, itemIndex) =>
                          itemIndex === index
                            ? { ...item, reverseLabel: event.target.value }
                            : item,
                        ),
                      )
                    }
                    placeholder="Обратная подпись"
                  />
                  <label className="flex items-center gap-2 text-sm">
                    <Switch
                      checked={relation.isRequired}
                      onCheckedChange={(isRequired) =>
                        setRelations(
                          relations.map((item, itemIndex) =>
                            itemIndex === index
                              ? { ...item, isRequired }
                              : item,
                          ),
                        )
                      }
                    />
                    Обязательная связь
                  </label>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="justify-self-end text-destructive"
                    onClick={() =>
                      setRelations(
                        relations.filter((_, itemIndex) => itemIndex !== index),
                      )
                    }
                  >
                    <Trash2 />
                    Удалить
                  </Button>
                </div>
              ))}
              <Button
                variant="outline"
                onClick={() =>
                  setRelations([
                    ...relations,
                    {
                      code: `relation_${relations.length + 1}`,
                      label: "",
                      reverseLabel: object.pluralLabel,
                      targetObjectCode: "client",
                      isRequired: false,
                    },
                  ])
                }
              >
                <Plus />
                Добавить связь
              </Button>
            </div>
          )}
          {step === 3 && (
            <div className="space-y-4">
              <div className="rounded-xl border bg-muted/20 p-4">
                <div className="flex items-center gap-3">
                  <span className="flex size-10 items-center justify-center rounded-lg bg-background">
                    <MetadataIcon code={object.icon} className="size-6" />
                  </span>
                  <div>
                    <h3 className="font-semibold">{object.pluralLabel}</h3>
                    <p className="font-mono text-xs text-muted-foreground">
                      {object.code}
                    </p>
                  </div>
                </div>
                <p className="mt-3 text-sm text-muted-foreground">
                  {object.description || "Без описания"}
                </p>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-lg border p-3">
                  <b className="text-sm">Системные поля</b>
                  <p className="mt-1 text-sm text-muted-foreground">
                    5 защищённых полей создаются автоматически
                  </p>
                </div>
                <div className="rounded-lg border p-3">
                  <b className="text-sm">Поля данных</b>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {fields.length}
                  </p>
                </div>
                <div className="rounded-lg border p-3">
                  <b className="text-sm">Связи</b>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {relations.length}
                  </p>
                </div>
              </div>
              <p className="text-sm text-muted-foreground">
                После создания сразу появятся таблица, карточка, формы, поиск и
                пункт основной навигации. Владелец получит полный доступ.
              </p>
            </div>
          )}
          <DialogFooter className="sm:justify-between">
            <Button
              variant="outline"
              onClick={() =>
                step === 0 ? setWizardOpen(false) : setStep(step - 1)
              }
            >
              {step > 0 && <ChevronLeft />}
              {step === 0 ? "Отмена" : "Назад"}
            </Button>
            {step < 3 ? (
              <Button onClick={() => setStep(step + 1)} disabled={!canContinue}>
                Далее
                <ChevronRight />
              </Button>
            ) : (
              <Button onClick={create} disabled={saving}>
                {saving && <Loader2 className="animate-spin" />}Создать объект
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Импорт объекта</DialogTitle>
            <DialogDescription>
              Вставьте JSON, экспортированный из Heew. Существующие объекты не
              перезаписываются.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            className="min-h-72 font-mono text-xs"
            value={importJson}
            onChange={(event) => setImportJson(event.target.value)}
            placeholder={'{"format":"heew.custom-object","version":1,...}'}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setImportOpen(false)}>
              Отмена
            </Button>
            <Button
              onClick={importDefinition}
              disabled={!importJson.trim() || saving}
            >
              <Upload />
              Импортировать
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(impact)}
        onOpenChange={(open) => !open && setImpact(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Безвозвратное удаление объекта</DialogTitle>
            <DialogDescription>
              Определение станет недоступно навсегда. Записи сохраняются в базе
              для аудита и восстановления из backup.
            </DialogDescription>
          </DialogHeader>
          {impact && (
            <div className="space-y-2 rounded-lg border p-3 text-sm">
              {Object.entries({
                records: "Записи",
                values: "Значения",
                relations: "Связи",
                views: "Представления",
                layouts: "Макеты",
              }).map(([key, label]) => (
                <div key={key} className="flex justify-between">
                  <span>{label}</span>
                  <b>{impact.counts[key] || 0}</b>
                </div>
              ))}
              <div className="flex justify-between border-t pt-2">
                <span>Всего зависимостей</span>
                <b>{impact.total}</b>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setImpact(null)}>
              Отмена
            </Button>
            <Button variant="destructive" onClick={destroy}>
              Удалить определение
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={permissionsOpen} onOpenChange={setPermissionsOpen}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>Права объекта и полей</DialogTitle>
            <DialogDescription>
              Владелец всегда сохраняет полный доступ. Поля без доступа не
              возвращаются сервером даже в скрытом JSON.
            </DialogDescription>
          </DialogHeader>
          {!permissionSnapshot ? (
            <div className="flex h-40 items-center justify-center">
              <Loader2 className="animate-spin" />
            </div>
          ) : (
            <div className="space-y-5">
              {permissionSnapshot.roles
                .filter((role) => role.code !== "owner")
                .map((role) => (
                  <section key={role.id} className="rounded-xl border p-4">
                    <h3 className="font-semibold">{role.name}</h3>
                    <div className="mt-3 flex flex-wrap gap-4">
                      {Object.entries({
                        view: "Просмотр",
                        create: "Создание",
                        update: "Изменение",
                        deactivate: "Деактивация",
                        restore: "Восстановление",
                        destroy: "Уничтожение",
                        export: "Экспорт",
                      }).map(([key, label]) => (
                        <label
                          key={key}
                          className="flex items-center gap-2 text-sm"
                        >
                          <Switch
                            checked={objectGrants[role.id]?.[key] || false}
                            onCheckedChange={(checked) =>
                              setObjectGrants((current) => ({
                                ...current,
                                [role.id]: {
                                  ...current[role.id],
                                  [key]: checked,
                                },
                              }))
                            }
                          />
                          {label}
                        </label>
                      ))}
                    </div>
                    <div className="mt-4 overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="border-b text-left">
                            <th className="py-2">Поле</th>
                            <th>Уровень доступа</th>
                          </tr>
                        </thead>
                        <tbody>
                          {permissionSnapshot.fields
                            .filter((field) => !field.isProtected)
                            .map((field) => (
                              <tr
                                key={field.id}
                                className="border-b last:border-0"
                              >
                                <td className="py-2">{field.label}</td>
                                <td>
                                  <Select
                                    value={
                                      fieldGrants[field.id]?.[role.id] || "none"
                                    }
                                    onValueChange={(access) =>
                                      setFieldGrants((current) => ({
                                        ...current,
                                        [field.id]: {
                                          ...current[field.id],
                                          [role.id]: access as
                                            "none" | "view" | "edit",
                                        },
                                      }))
                                    }
                                  >
                                    <SelectTrigger className="w-44">
                                      <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                      <SelectItem value="none">
                                        Нет доступа
                                      </SelectItem>
                                      <SelectItem value="view">
                                        Просмотр
                                      </SelectItem>
                                      <SelectItem value="edit">
                                        Просмотр и изменение
                                      </SelectItem>
                                    </SelectContent>
                                  </Select>
                                </td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                ))}
              {permissionSnapshot.recordPolicy && (
                <p className="rounded-lg border bg-muted/30 p-3 text-xs text-muted-foreground">
                  Уровень записи: {permissionSnapshot.recordPolicy.reason}
                </p>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPermissionsOpen(false)}>
              Закрыть
            </Button>
            <Button
              onClick={savePermissions}
              disabled={!permissionSnapshot || saving}
            >
              Сохранить права
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
