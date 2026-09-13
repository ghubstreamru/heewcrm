import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Archive,
  ChevronLeft,
  ChevronRight,
  Database,
  Download,
  GitBranch,
  KeyRound,
  Layers,
  Link2,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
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
  metadataLabel,
} from "@/lib/metadata-labels";
import { MetadataIcon } from "@/components/metadata/metadata-icon";
import { METADATA_ICON_OPTIONS } from "@/lib/metadata-icon-options";
import { CustomObjectBehaviorsDialog } from "@/components/settings/custom-object-behaviors-dialog";
import { cn } from "@/lib/utils";

interface ObjectItem {
  id: string;
  code: string;
  singularLabel: string;
  pluralLabel: string;
  icon: string;
  description: string;
  status: string;
  fieldsCount?: number;
  relationsCount?: number;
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

interface VetStarterTemplate {
  id: string;
  title: string;
  description: string;
  badge: string;
  icon: string;
  iconBg: string;
  iconColor: string;
  object: {
    singularLabel: string;
    pluralLabel: string;
    code: string;
    icon: string;
    description: string;
  };
  fields: DraftField[];
  relations: DraftRelation[];
}

const VET_STARTER_TEMPLATES: VetStarterTemplate[] = [
  {
    id: "insurance_policy",
    title: "Страховые полисы и ДМС",
    description: "Учёт программ ДМС животных, договоров страхования, франшиз и лимитов покрытия.",
    badge: "5 полей · 2 связи",
    icon: "shield-check",
    iconBg: "bg-blue-500/10 border-blue-500/20",
    iconColor: "text-blue-600 dark:text-blue-400",
    object: {
      singularLabel: "Страховой полис",
      pluralLabel: "Страховые полисы",
      code: "insurance_policy",
      icon: "shield-check",
      description: "Учёт договоров добровольного страхования и полисов ДМС пациентов клиники",
    },
    fields: [
      { code: "policy_number", label: "Номер полиса", dataType: "text", isRequired: true, isUnique: true, isSensitive: false },
      {
        code: "insurance_company",
        label: "Страховая компания",
        dataType: "select",
        isRequired: true,
        isUnique: false,
        isSensitive: false,
        validation: {
          options: [
            { code: "ingosstrakh", label: "Ингосстрах" },
            { code: "reso", label: "РЕСО-Гарантия" },
            { code: "alfastrakhovanie", label: "АльфаСтрахование" },
            { code: "soglasie", label: "Согласие" },
            { code: "other", label: "Другая СК" },
          ],
        },
      },
      { code: "coverage_limit", label: "Лимит покрытия (₽)", dataType: "money", isRequired: true, isUnique: false, isSensitive: false },
      { code: "deductible", label: "Безусловная франшиза (₽)", dataType: "money", isRequired: false, isUnique: false, isSensitive: false },
      { code: "expires_at", label: "Срок действия до", dataType: "date", isRequired: true, isUnique: false, isSensitive: false },
    ],
    relations: [
      { code: "pet_id", label: "Застрахованный питомец", reverseLabel: "Страховые полисы", targetObjectCode: "pet", isRequired: true },
      { code: "client_id", label: "Страхователь (клиент)", reverseLabel: "Оформленные страховки", targetObjectCode: "client", isRequired: true },
    ],
  },
  {
    id: "pet_chip",
    title: "Микрочипы и клейма",
    description: "Реестр чипирования пациентов с номерами чипов, локализацией и базами данных.",
    badge: "5 полей · 1 связь",
    icon: "tag",
    iconBg: "bg-emerald-500/10 border-emerald-500/20",
    iconColor: "text-emerald-600 dark:text-emerald-400",
    object: {
      singularLabel: "Микрочип",
      pluralLabel: "Микрочипы и клейма",
      code: "pet_chip",
      icon: "tag",
      description: "Реестр идентификационных микрочипов и клейм пациентов клиники",
    },
    fields: [
      { code: "chip_number", label: "Номер микрочипа (15 знаков)", dataType: "text", isRequired: true, isUnique: true, isSensitive: false },
      { code: "implanted_at", label: "Дата чипирования", dataType: "date", isRequired: true, isUnique: false, isSensitive: false },
      {
        code: "chip_database",
        label: "База данных чипов",
        dataType: "select",
        isRequired: true,
        isUnique: false,
        isSensitive: false,
        validation: {
          options: [
            { code: "animal_face", label: "AnimalFace" },
            { code: "freechip", label: "FreeChip" },
            { code: "animal_id", label: "Animal-ID" },
            { code: "international", label: "Международная база" },
          ],
        },
      },
      {
        code: "localization",
        label: "Место введения",
        dataType: "select",
        isRequired: true,
        isUnique: false,
        isSensitive: false,
        validation: {
          options: [
            { code: "withers", label: "Область холки" },
            { code: "left_neck", label: "Левая сторона шеи" },
            { code: "shoulder", label: "Под лопаткой" },
          ],
        },
      },
      { code: "tattoo_number", label: "Номер клейма / татуировки", dataType: "text", isRequired: false, isUnique: false, isSensitive: false },
    ],
    relations: [
      { code: "pet_id", label: "Идентифицированный питомец", reverseLabel: "Электронные чипы", targetObjectCode: "pet", isRequired: true },
    ],
  },
  {
    id: "hotel_booking",
    title: "Зоогостиница и передержка",
    description: "Бронирование номеров и вольеров временного содержания, рацион и график выгула.",
    badge: "5 полей · 2 связи",
    icon: "building-2",
    iconBg: "bg-amber-500/10 border-amber-500/20",
    iconColor: "text-amber-600 dark:text-amber-400",
    object: {
      singularLabel: "Бронь передержки",
      pluralLabel: "Брони передержки",
      code: "hotel_booking",
      icon: "building-2",
      description: "Учет временного размещения пациентов в зоогостинице клиники",
    },
    fields: [
      { code: "room_number", label: "Номер бокса / вольера", dataType: "text", isRequired: true, isUnique: false, isSensitive: false },
      { code: "check_in_at", label: "Дата и время заезда", dataType: "datetime", isRequired: true, isUnique: false, isSensitive: false },
      { code: "check_out_at", label: "Дата и время выезда", dataType: "datetime", isRequired: true, isUnique: false, isSensitive: false },
      {
        code: "diet_type",
        label: "Тип питания",
        dataType: "select",
        isRequired: true,
        isUnique: false,
        isSensitive: false,
        validation: {
          options: [
            { code: "clinic_dry", label: "Сухой корм клиники" },
            { code: "owner_food", label: "Корм владельца" },
            { code: "natural", label: "Натуральный рацион" },
          ],
        },
      },
      { code: "daily_rate", label: "Стоимость за сутки (₽)", dataType: "money", isRequired: true, isUnique: false, isSensitive: false },
    ],
    relations: [
      { code: "pet_id", label: "Постоялец (питомец)", reverseLabel: "История передержек", targetObjectCode: "pet", isRequired: true },
      { code: "client_id", label: "Заказчик (владелец)", reverseLabel: "Заказы зоогостиницы", targetObjectCode: "client", isRequired: true },
    ],
  },
];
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
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "deactivated">("all");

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

  const createFromTemplate = async (template: VetStarterTemplate) => {
    setSaving(true);
    try {
      const result = await api<{ object: ObjectItem }>("/api/custom-objects", {
        method: "POST",
        body: JSON.stringify({
          ...template.object,
          fields: template.fields,
          relations: template.relations,
          reason: `Развертывание стартового ветеринарного объекта «${template.title}»`,
        }),
      });
      toast.success(`Объект «${result.object.pluralLabel}» успешно создан`);
      await load();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Не удалось создать объект",
      );
    } finally {
      setSaving(false);
    }
  };

  const applyWizardPreset = (template: VetStarterTemplate) => {
    setObject({ ...template.object });
    setFields([...template.fields]);
    setRelations([...template.relations]);
    toast.info(`Применен шаблон «${template.title}». Проверьте параметры и нажмите «Далее».`);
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
  const [isDestroying, setIsDestroying] = useState(false);
  const previewImpact = async (item: ObjectItem) => {
    try {
      if (item.status === "active") {
        await api(`/api/custom-objects/${item.code}/lifecycle/deactivate`, {
          method: "POST",
          body: JSON.stringify({
            confirm: true,
            reason: "Подготовка к удалению пользовательского объекта",
          }),
        });
      }
      const impactData = await api<{
        object: ObjectItem;
        counts: Record<string, number>;
        total: number;
        confirmationToken: string;
      }>(`/api/custom-objects/${item.code}/lifecycle/impact`, {
        method: "POST",
        body: JSON.stringify({
          reason: "Просмотр последствий удаления объекта",
        }),
      });
      setImpact(impactData);
      await load();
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
    setIsDestroying(true);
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
    } finally {
      setIsDestroying(false);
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
  const totalObjects = items.length;
  const activeObjects = items.filter((i) => i.status === "active").length;
  const totalFields = items.reduce((sum, i) => sum + (i.fieldsCount || 0), 0);
  const totalRelations = items.reduce((sum, i) => sum + (i.relationsCount || 0), 0);

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (statusFilter !== "all" && item.status !== statusFilter) return false;
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      return (
        item.pluralLabel.toLowerCase().includes(q) ||
        item.singularLabel.toLowerCase().includes(q) ||
        item.code.toLowerCase().includes(q) ||
        (item.description && item.description.toLowerCase().includes(q))
      );
    });
  }, [items, searchQuery, statusFilter]);

  return (
    <div className="space-y-6 pb-20">
      {/* 1. Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-foreground">Пользовательские объекты</h1>
          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
            Создавайте самостоятельные CRM-сущности с полями, связями, правами и управляемым жизненным циклом
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setImportOpen(true)} className="h-8 text-xs gap-1.5 shadow-xs">
            <Upload className="size-3.5" />
            Импорт схемы
          </Button>
          <Button size="sm" onClick={startWizard} className="h-8 text-xs gap-1.5 shadow-xs">
            <Plus className="size-3.5" />
            Новый объект
          </Button>
        </div>
      </div>

      {/* 2. KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-border/70 bg-card p-4 shadow-xs flex items-center gap-3.5">
          <div className="size-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <Layers className="size-5" />
          </div>
          <div>
            <div className="text-xl font-bold leading-none text-foreground">{totalObjects}</div>
            <div className="text-xs text-muted-foreground mt-1">Всего объектов ({activeObjects} акт.)</div>
          </div>
        </div>

        <div className="rounded-2xl border border-border/70 bg-card p-4 shadow-xs flex items-center gap-3.5">
          <div className="size-10 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <Database className="size-5" />
          </div>
          <div>
            <div className="text-xl font-bold leading-none text-foreground">{totalFields}</div>
            <div className="text-xs text-muted-foreground mt-1">Пользовательских полей</div>
          </div>
        </div>

        <div className="rounded-2xl border border-border/70 bg-card p-4 shadow-xs flex items-center gap-3.5">
          <div className="size-10 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
            <Link2 className="size-5" />
          </div>
          <div>
            <div className="text-xl font-bold leading-none text-foreground">{totalRelations}</div>
            <div className="text-xs text-muted-foreground mt-1">Связей с ядром (питомцы, клиенты)</div>
          </div>
        </div>

        <div className="rounded-2xl border border-border/70 bg-card p-4 shadow-xs flex items-center gap-3.5">
          <div className="size-10 rounded-xl bg-purple-500/10 text-purple-600 dark:text-purple-400 flex items-center justify-center shrink-0">
            <ShieldCheck className="size-5" />
          </div>
          <div>
            <div className="text-xl font-bold leading-none text-foreground">Защищено</div>
            <div className="text-xs text-muted-foreground mt-1">Проверка последствий и ролевой доступ</div>
          </div>
        </div>
      </div>

      {/* 3. Search and Filters */}
      {items.length > 0 && (
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-card p-2.5 rounded-2xl border border-border/60 shadow-xs">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Поиск по названию, коду или описанию..."
              className="pl-9 h-8 text-xs bg-muted/30 border-border/50"
            />
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setStatusFilter("all")}
              className={cn(
                "px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer",
                statusFilter === "all" ? "bg-primary text-primary-foreground font-semibold shadow-xs" : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
              )}
            >
              Все ({items.length})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter("active")}
              className={cn(
                "px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer",
                statusFilter === "active" ? "bg-primary text-primary-foreground font-semibold shadow-xs" : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
              )}
            >
              Активные ({activeObjects})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter("deactivated")}
              className={cn(
                "px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer",
                statusFilter === "deactivated" ? "bg-primary text-primary-foreground font-semibold shadow-xs" : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
              )}
            >
              Архив ({items.filter(i => i.status === "deactivated").length})
            </button>
          </div>
        </div>
      )}

      {/* 4. Content Area */}
      {loading ? (
        <div className="flex h-52 items-center justify-center rounded-2xl border bg-card text-xs text-muted-foreground">
          <Loader2 className="mr-2 size-4 animate-spin text-primary" />
          Загрузка объектов…
        </div>
      ) : items.length === 0 ? (
        /* Интеллектуальный Empty State с ветеринарными шаблонами */
        <div className="rounded-2xl border border-dashed border-border/80 bg-card/60 p-6 sm:p-10 space-y-8">
          <div className="text-center max-w-xl mx-auto space-y-2">
            <div className="size-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mx-auto mb-3 shadow-xs">
              <Sparkles className="size-6" />
            </div>
            <h2 className="text-lg font-bold text-foreground tracking-tight">
              Пользовательские объекты расширяют клинические возможности Heew CRM
            </h2>
            <p className="text-xs sm:text-sm text-muted-foreground">
              Создавайте отраслевые ветеринарные сущности с автоматической валидацией, связями с пациентами и ролевыми правами доступа.
            </p>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Готовые ветеринарные шаблоны (развертывание в 1 клик):
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {VET_STARTER_TEMPLATES.map((tpl) => (
                <div
                  key={tpl.id}
                  className="rounded-2xl border border-border/70 bg-card p-4 flex flex-col justify-between hover:shadow-sm transition-all space-y-4"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className={cn("size-9 rounded-xl flex items-center justify-center border", tpl.iconBg)}>
                        <MetadataIcon code={tpl.icon} className={cn("size-4.5", tpl.iconColor)} />
                      </div>
                      <span className="font-mono text-[10px] font-bold text-muted-foreground rounded bg-muted/60 px-1.5 py-0.5 border border-border/40">
                        {tpl.badge}
                      </span>
                    </div>

                    <div>
                      <h3 className="font-bold text-sm text-foreground">{tpl.title}</h3>
                      <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                        {tpl.description}
                      </p>
                    </div>
                  </div>

                  <Button
                    onClick={() => createFromTemplate(tpl)}
                    disabled={saving}
                    size="sm"
                    className="w-full text-xs font-semibold h-8 gap-1.5 shadow-xs cursor-pointer"
                  >
                    {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
                    Развернуть шаблон
                  </Button>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-border/40 flex items-center justify-center">
            <Button
              variant="outline"
              onClick={startWizard}
              size="sm"
              className="text-xs gap-1.5 h-8 cursor-pointer"
            >
              <Plus className="size-3.5" />
              Собрать собственный объект с нуля в мастере
            </Button>
          </div>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="rounded-2xl border border-dashed p-10 text-center text-muted-foreground bg-card">
          <p className="text-sm font-medium">Ничего не найдено по запросу «{searchQuery}»</p>
          <Button variant="outline" size="sm" onClick={() => { setSearchQuery(""); setStatusFilter("all"); }} className="mt-3 text-xs">
            Сбросить фильтры
          </Button>
        </div>
      ) : (
        /* Список карточек объектов */
        <div className="grid gap-4 md:grid-cols-2">
          {filteredItems.map((item) => (
            <article
              key={item.id}
              className="rounded-2xl border border-border/70 bg-card p-5 shadow-xs flex flex-col justify-between space-y-4 hover:border-border transition-all"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="flex size-10 items-center justify-center rounded-xl bg-primary/10 border border-primary/20 text-primary shrink-0">
                      <MetadataIcon code={item.icon} className="size-5" />
                    </span>
                    <div className="min-w-0">
                      <h2 className="truncate font-bold text-sm text-foreground">
                        {item.pluralLabel}
                      </h2>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <span className="font-mono text-[11px] text-muted-foreground bg-muted/60 px-1.5 py-0.2 rounded border border-border/40">
                          {item.code}
                        </span>
                        {item.status === "active" ? (
                          <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-500/15 border border-emerald-500/25 px-1.5 py-0.5 rounded">
                            Активен
                          </span>
                        ) : (
                          <span className="text-[10px] font-semibold text-zinc-600 dark:text-zinc-400 bg-zinc-500/15 border border-zinc-500/25 px-1.5 py-0.5 rounded">
                            В архиве
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-1 text-[11px] text-muted-foreground shrink-0 font-medium">
                    <span className="rounded-full bg-muted/50 px-2 py-0.5 border border-border/40">
                      Полей: {item.fieldsCount || 0}
                    </span>
                    <span className="rounded-full bg-muted/50 px-2 py-0.5 border border-border/40">
                      Связей: {item.relationsCount || 0}
                    </span>
                  </div>
                </div>

                <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                  {item.description || "Описание пользовательского объекта не задано."}
                </p>
              </div>

              {/* Действия карточки */}
              <div className="space-y-2 pt-3 border-t border-border/40">
                <div className="flex flex-wrap items-center gap-2">
                  {item.status === "active" && (
                    <Button
                      size="sm"
                      onClick={() => navigate(`/objects/${item.code}`)}
                      className="text-xs h-7.5 gap-1 font-semibold shadow-xs cursor-pointer"
                    >
                      Открыть реестр
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => openPermissions(item.code)}
                    className="text-xs h-7.5 gap-1 cursor-pointer"
                  >
                    <KeyRound className="size-3" />
                    Права
                  </Button>
                  {item.status === "active" && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setBehaviorsCode(item.code)}
                      className="text-xs h-7.5 gap-1 cursor-pointer"
                    >
                      <GitBranch className="size-3" />
                      Условия
                    </Button>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 text-xs pt-1 border-t border-border/20">
                  <div className="flex items-center gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => download(item, false)}
                      className="h-6 px-1.5 text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
                      title="Скачать JSON схему"
                    >
                      <Download className="size-3 mr-1" />
                      Схема
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => download(item, true)}
                      className="h-6 px-1.5 text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
                      title="Экспортировать схему с записями"
                    >
                      <Download className="size-3 mr-1" />
                      С данными
                    </Button>
                  </div>

                  {item.status === "active" ? (
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-6 px-2 text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
                        title="Переместить в архив"
                        onClick={() => lifecycle(item, "deactivate")}
                      >
                        <Archive className="size-3 mr-1" />
                        В архив
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-6 px-2 text-[11px] text-destructive hover:bg-destructive/10 cursor-pointer font-medium"
                        title="Удалить объект"
                        onClick={() => previewImpact(item)}
                      >
                        <Trash2 className="size-3 mr-1" />
                        Удалить
                      </Button>
                    </div>
                  ) : item.status === "deactivated" ? (
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => lifecycle(item, "restore")}
                        className="h-6 px-2 text-[11px] cursor-pointer"
                      >
                        <RotateCcw className="size-3 mr-1" />
                        Восстановить
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => previewImpact(item)}
                        className="h-6 px-2 text-[11px] cursor-pointer"
                      >
                        <Trash2 className="size-3 mr-1" />
                        Удалить навсегда
                      </Button>
                    </div>
                  ) : null}
                </div>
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
            <div className="space-y-4">
              <div className="rounded-xl border border-primary/20 bg-primary/5 p-3">
                <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block mb-2">
                  Быстрые ветеринарные заготовки:
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {VET_STARTER_TEMPLATES.map((tpl) => (
                    <Button
                      key={tpl.id}
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs bg-background hover:bg-muted gap-1.5 cursor-pointer shadow-none"
                      onClick={() => applyWizardPreset(tpl)}
                    >
                      <MetadataIcon code={tpl.icon} className="size-3 text-primary" />
                      <span>{tpl.title}</span>
                    </Button>
                  ))}
                </div>
              </div>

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
            <Button variant="outline" disabled={isDestroying} onClick={() => setImpact(null)}>
              Отмена
            </Button>
            <Button variant="destructive" disabled={isDestroying} onClick={destroy}>
              {isDestroying && <Loader2 className="mr-1.5 size-3.5 animate-spin" />}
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
