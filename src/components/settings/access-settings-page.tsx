import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ChevronDown,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { CustomSelect } from "@/components/ui/custom-select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  SETTINGS_BTN_DANGER,
  SETTINGS_BTN_PRIMARY,
  SETTINGS_BTN_SECONDARY,
  SettingsPageHeader,
  SettingsPanel,
  SettingsStatusDot,
} from "@/components/settings/settings-ui";
import { cn } from "@/lib/utils";

interface PermissionGroup {
  id: string;
  label: string;
  permissions: Array<{ id: string; label: string }>;
}

interface ObjectDefaults {
  view: boolean;
  create: boolean;
  update: boolean;
  deactivate: boolean;
  restore: boolean;
  destroy: boolean;
}

interface ClinicRole {
  id: number;
  name: string;
  code: string;
  description: string;
  isSystem: number;
  editable: boolean;
  permissions: string[];
  objectDefaults: ObjectDefaults;
}

interface ClinicMember {
  id: number;
  name: string;
  email: string;
  legacyRole: string;
  isBanned: number;
  roleId: number;
  roleName: string;
}

interface AccessData {
  permissionGroups: PermissionGroup[];
  roles: ClinicRole[];
  members: ClinicMember[];
}

interface PermissionSimulation {
  role: { id: number; name: string };
  controlPlane: Record<string, boolean>;
  items: Array<{
    object: { id: string; pluralLabel: string; code: string };
    permissions: Record<string, boolean | string>;
    fields: Array<{
      id: string;
      label: string;
      access: "none" | "view" | "edit";
      sensitive: boolean;
      masked: boolean;
    }>;
    recordPolicy: { enabled: false; mode: "all" };
  }>;
}

const emptyObjectDefaults: ObjectDefaults = {
  view: false,
  create: false,
  update: false,
  deactivate: false,
  restore: false,
  destroy: false,
};

const objectDefaultOptions: Array<{
  key: keyof ObjectDefaults;
  label: string;
  description: string;
  destructive?: boolean;
}> = [
  {
    key: "view",
    label: "Просмотр",
    description: "Видеть объект, его записи и доступные поля",
  },
  {
    key: "create",
    label: "Создание",
    description: "Создавать новые записи объекта",
  },
  {
    key: "update",
    label: "Изменение",
    description: "Редактировать записи и доступные поля",
  },
  {
    key: "deactivate",
    label: "Архивация",
    description: "Переводить активные записи в архив",
  },
  {
    key: "restore",
    label: "Восстановление",
    description: "Возвращать записи из архива",
  },
  {
    key: "destroy",
    label: "Окончательное удаление",
    description: "Разрешать безвозвратное удаление архивных записей там, где это допускает объект",
    destructive: true,
  },
];

const SIM_ACTION_LABELS: Record<string, string> = {
  view: "Просмотр",
  create: "Создание",
  update: "Изменение",
  deactivate: "Архивация",
  restore: "Восстановление",
  destroy: "Удаление",
  export: "Экспорт",
};

function sanitizePermissionText(label: string): string {
  return label
    .replace(/\bintake\b/gi, "первичный приём")
    .replace(/\bbackend\b/gi, "сервер")
    .replace(/\bdestroy\b/gi, "окончательное удаление")
    .replace(/\blifecycle\b/gi, "жизненный цикл");
}

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", ...options });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(payload.error || "Не удалось выполнить действие");
  return payload;
}

export function AccessSettingsPage() {
  const [sectionTab, setSectionTab] = useState<"roles" | "members">("roles");
  const [data, setData] = useState<AccessData | null>(null);
  const [selectedRoleId, setSelectedRoleId] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [permissions, setPermissions] = useState<string[]>([]);
  const [objectDefaults, setObjectDefaults] =
    useState<ObjectDefaults>(emptyObjectDefaults);
  const [isCreating, setIsCreating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [archivingRole, setArchivingRole] = useState<ClinicRole | null>(null);
  const [loadError, setLoadError] = useState("");
  const [simulation, setSimulation] = useState<PermissionSimulation | null>(
    null,
  );
  const [simulationLoading, setSimulationLoading] = useState(false);
  const [permQuery, setPermQuery] = useState("");
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const [memberQuery, setMemberQuery] = useState("");
  const [memberRoleFilter, setMemberRoleFilter] = useState("");

  const load = useCallback(async () => {
    setLoadError("");
    try {
      const result = await api<AccessData>("/api/clinic/access");
      setData(result);
      setSelectedRoleId((current) =>
        current && result.roles.some((role) => role.id === current)
          ? current
          : result.roles[0]?.id || null,
      );
      setOpenGroups((prev) =>
        Object.keys(prev).length > 0
          ? prev
          : Object.fromEntries(
              result.permissionGroups.slice(0, 2).map((g) => [g.id, true]),
            ),
      );
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Не удалось загрузить полномочия";
      setLoadError(message);
      toast.error(message);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const selectedRole = useMemo(
    () => data?.roles.find((role) => role.id === selectedRoleId) || null,
    [data, selectedRoleId],
  );

  useEffect(() => {
    if (!selectedRole || isCreating) return;
    setName(selectedRole.name);
    setDescription(selectedRole.description || "");
    setPermissions(selectedRole.permissions);
    setObjectDefaults(selectedRole.objectDefaults);
  }, [isCreating, selectedRole]);

  const selectRole = (role: ClinicRole) => {
    setIsCreating(false);
    setSelectedRoleId(role.id);
    setSimulation(null);
  };

  const startCreate = () => {
    setSectionTab("roles");
    setIsCreating(true);
    setSelectedRoleId(null);
    setName("");
    setDescription("");
    setPermissions([]);
    setObjectDefaults(emptyObjectDefaults);
    setSimulation(null);
  };

  const togglePermission = (permission: string, checked: boolean) =>
    setPermissions((current) =>
      checked
        ? [...new Set([...current, permission])]
        : current.filter((item) => item !== permission),
    );

  const toggleGroupAll = (group: PermissionGroup, enable: boolean) => {
    const ids = group.permissions.map((p) => p.id);
    setPermissions((current) =>
      enable
        ? [...new Set([...current, ...ids])]
        : current.filter((id) => !ids.includes(id)),
    );
  };

  const loadSimulation = async () => {
    if (!selectedRoleId) return;
    setSimulationLoading(true);
    try {
      setSimulation(
        await api<PermissionSimulation>(
          `/api/clinic/permission-simulator/${selectedRoleId}`,
        ),
      );
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Не удалось построить симуляцию",
      );
    } finally {
      setSimulationLoading(false);
    }
  };

  const saveRole = async () => {
    if (!name.trim()) return;
    setIsSaving(true);
    try {
      await api(
        isCreating
          ? "/api/clinic/roles"
          : `/api/clinic/roles/${selectedRoleId}`,
        {
          method: isCreating ? "POST" : "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name,
            description,
            permissions,
            objectDefaults,
          }),
        },
      );
      toast.success(isCreating ? "Роль создана" : "Полномочия сохранены");
      setIsCreating(false);
      await load();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Не удалось сохранить роль",
      );
    } finally {
      setIsSaving(false);
    }
  };

  const archiveRole = async () => {
    if (!archivingRole) return;
    setIsSaving(true);
    try {
      await api(`/api/clinic/roles/${archivingRole.id}`, { method: "DELETE" });
      toast.success("Роль архивирована");
      setArchivingRole(null);
      await load();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Не удалось архивировать роль",
      );
    } finally {
      setIsSaving(false);
    }
  };

  const assignRole = async (memberId: number, roleId: string) => {
    try {
      await api(`/api/clinic/members/${memberId}/role`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roleId: Number(roleId) }),
      });
      toast.success("Роль сотрудника обновлена");
      await load();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Не удалось назначить роль",
      );
    }
  };

  const filteredGroups = useMemo(() => {
    if (!data) return [];
    const q = permQuery.trim().toLowerCase();
    if (!q) return data.permissionGroups;
    return data.permissionGroups
      .map((group) => {
        const groupMatch = sanitizePermissionText(group.label)
          .toLowerCase()
          .includes(q);
        const matchedPerms = groupMatch
          ? group.permissions
          : group.permissions.filter((p) =>
              sanitizePermissionText(p.label).toLowerCase().includes(q),
            );
        return { ...group, permissions: matchedPerms };
      })
      .filter((group) => group.permissions.length > 0);
  }, [data, permQuery]);

  const filteredMembers = useMemo(() => {
    if (!data) return [];
    const q = memberQuery.trim().toLowerCase();
    return data.members.filter((m) => {
      if (memberRoleFilter && String(m.roleId) !== memberRoleFilter) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        (m.email || "").toLowerCase().includes(q)
      );
    });
  }, [data, memberQuery, memberRoleFilter]);

  const assignableRoleOptions = useMemo(
    () =>
      (data?.roles || [])
        .filter((role) => role.code !== "owner")
        .map((role) => ({ value: String(role.id), label: role.name })),
    [data],
  );

  const allRoleFilterOptions = useMemo(
    () =>
      (data?.roles || []).map((role) => ({
        value: String(role.id),
        label: role.name,
      })),
    [data],
  );

  if (!data && loadError) {
    return (
      <div className="flex min-h-64 flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-[#E4E7EC] bg-white p-6 text-center">
        <AlertTriangle className="size-6 text-[#B42318]" />
        <div>
          <p className="font-medium text-[#111318]">Не удалось загрузить роли</p>
          <p className="mt-1 text-[13px] text-[#525866]">{loadError}</p>
        </div>
        <button type="button" className={SETTINGS_BTN_SECONDARY} onClick={() => void load()}>
          <RotateCcw className="size-3.5" />
          Повторить
        </button>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex h-64 items-center justify-center gap-2 text-[13px] text-[#525866]">
        <Loader2 className="size-4 animate-spin" />
        Загрузка полномочий…
      </div>
    );
  }

  const editable = isCreating || Boolean(selectedRole?.editable);
  const allExpanded =
    data.permissionGroups.length > 0 &&
    data.permissionGroups.every((g) => openGroups[g.id]);

  return (
    <div className="access-settings min-w-0 space-y-5">
      <SettingsPageHeader
        title="Роли и сотрудники"
        description="Управление профилями доступа и назначение ролей сотрудникам клиники. Ограничения проверяются на сервере."
        actions={
          <button type="button" className={SETTINGS_BTN_PRIMARY} onClick={startCreate}>
            <Plus className="size-4" />
            Новая роль
          </button>
        }
      />

      <div className="inline-flex rounded-lg bg-[#ECEEF2] p-0.5">
        <button
          type="button"
          onClick={() => setSectionTab("roles")}
          className={cn(
            "rounded-md px-3.5 py-1.5 text-[13px] font-medium transition-colors",
            sectionTab === "roles"
              ? "bg-white text-[#111318]"
              : "text-[#525866] hover:text-[#111318]",
          )}
        >
          Роли ({data.roles.length})
        </button>
        <button
          type="button"
          onClick={() => setSectionTab("members")}
          className={cn(
            "rounded-md px-3.5 py-1.5 text-[13px] font-medium transition-colors",
            sectionTab === "members"
              ? "bg-white text-[#111318]"
              : "text-[#525866] hover:text-[#111318]",
          )}
        >
          Сотрудники ({data.members.length})
        </button>
      </div>

      {sectionTab === "roles" ? (
        <div className="grid gap-5 lg:grid-cols-[240px_minmax(0,1fr)]">
          <aside className="h-fit rounded-xl border border-[#E4E7EC] bg-white p-2.5 lg:sticky lg:top-20">
            <div className="px-2 pb-2 text-[11px] font-medium text-[#868C98]">
              Профили доступа
            </div>
            <div className="space-y-0.5">
              {data.roles.map((role) => (
                <button
                  key={role.id}
                  type="button"
                  onClick={() => selectRole(role)}
                  className={cn(
                    "w-full rounded-lg px-2.5 py-2 text-left transition-colors",
                    selectedRoleId === role.id && !isCreating
                      ? "bg-[#F3F4F6] text-[#111318]"
                      : "text-[#525866] hover:bg-[#F9FAFB] hover:text-[#111318]",
                  )}
                >
                  <div className="truncate text-[13px] font-medium">{role.name}</div>
                  <div className="mt-0.5 text-[11px] tabular-nums text-[#868C98]">
                    {role.isSystem ? "Системная" : "Своя"} · {role.permissions.length} прав
                  </div>
                </button>
              ))}
            </div>
          </aside>

          <div className="min-w-0 space-y-5">
            {editable && (
              <SettingsPanel
                title={isCreating ? "Новая роль" : selectedRole?.name || "Роль"}
                description="Изменения применяются к сотрудникам с этой ролью при следующем запросе."
                actions={
                  <div className="flex items-center gap-2">
                    {selectedRole && !selectedRole.isSystem && (
                      <button
                        type="button"
                        className={SETTINGS_BTN_DANGER}
                        onClick={() => setArchivingRole(selectedRole)}
                        aria-label="Архивировать роль"
                      >
                        <Trash2 className="size-3.5" />
                        Архивировать
                      </button>
                    )}
                    <button
                      type="button"
                      className={SETTINGS_BTN_PRIMARY}
                      onClick={() => void saveRole()}
                      disabled={isSaving || !name.trim()}
                    >
                      {isSaving && <Loader2 className="size-3.5 animate-spin" />}
                      Сохранить полномочия
                    </button>
                  </div>
                }
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="role-name" className="text-[12px] font-medium text-[#525866]">
                      Название
                    </Label>
                    <Input
                      id="role-name"
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      disabled={Boolean(selectedRole?.isSystem)}
                      className="h-9 border-[#E4E7EC] text-[13px]"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="role-description" className="text-[12px] font-medium text-[#525866]">
                      Описание
                    </Label>
                    <Input
                      id="role-description"
                      value={description}
                      onChange={(event) => setDescription(event.target.value)}
                      placeholder="Краткое описание зоны ответственности"
                      className="h-9 border-[#E4E7EC] text-[13px]"
                    />
                  </div>
                </div>
              </SettingsPanel>
            )}

            <SettingsPanel
              title={
                !editable && selectedRole
                  ? `${selectedRole.name} — полномочия (${permissions.length})`
                  : `Матрица полномочий (${permissions.length})`
              }
              description={
                selectedRole?.code === "owner"
                  ? "Владелец всегда имеет полный доступ ко всем разделам клиники."
                  : "Включайте доступ по модулям или найдите нужное право через поиск."
              }
              actions={
                <button
                  type="button"
                  className={SETTINGS_BTN_SECONDARY}
                  onClick={() =>
                    setOpenGroups(
                      Object.fromEntries(
                        data.permissionGroups.map((g) => [g.id, !allExpanded]),
                      ),
                    )
                  }
                >
                  {allExpanded ? "Свернуть все" : "Развернуть все"}
                </button>
              }
              contentClassName="p-0"
            >
              <div className="border-b border-[#EEF0F3] bg-[#FAFBFB] px-4 py-3">
                <div className="relative max-w-md">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-[#868C98]" />
                  <Input
                    value={permQuery}
                    onChange={(event) => setPermQuery(event.target.value)}
                    placeholder="Найти право или модуль…"
                    className="h-8 border-[#E4E7EC] bg-white pl-8 text-[13px]"
                  />
                </div>
              </div>

              {filteredGroups.length === 0 ? (
                <div className="px-6 py-10 text-center text-[13px] text-[#525866]">
                  По запросу «{permQuery}» прав не найдено.
                </div>
              ) : (
                <div className="divide-y divide-[#EEF0F3]">
                  {filteredGroups.map((group) => {
                    const selectedCount = group.permissions.filter((p) =>
                      permissions.includes(p.id),
                    ).length;
                    const isOpen = Boolean(permQuery.trim()) || Boolean(openGroups[group.id]);
                    const allSelected =
                      group.permissions.length > 0 &&
                      selectedCount === group.permissions.length;

                    return (
                      <div key={group.id}>
                        <div className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-[#FAFBFB]">
                          <button
                            type="button"
                            onClick={() =>
                              setOpenGroups((prev) => ({
                                ...prev,
                                [group.id]: !prev[group.id],
                              }))
                            }
                            className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                          >
                            <ChevronDown
                              className={cn(
                                "size-4 shrink-0 text-[#868C98] transition-transform",
                                !isOpen && "-rotate-90",
                              )}
                            />
                            <span className="truncate text-[13px] font-medium text-[#111318]">
                              {sanitizePermissionText(group.label)}
                            </span>
                            <span className="shrink-0 text-[12px] tabular-nums text-[#868C98]">
                              {selectedCount} / {group.permissions.length}
                            </span>
                          </button>
                          {editable && (
                            <button
                              type="button"
                              onClick={() => toggleGroupAll(group, !allSelected)}
                              className="shrink-0 text-[12px] font-medium text-[#0F766E] hover:underline"
                            >
                              {allSelected ? "Снять все" : "Выбрать все"}
                            </button>
                          )}
                        </div>
                        {isOpen && (
                          <div className="grid border-t border-[#EEF0F3] bg-[#FAFBFB]/50 sm:grid-cols-2">
                            {group.permissions.map((permission) => {
                              const cleanLabel = sanitizePermissionText(permission.label);
                              return (
                                <div
                                  key={permission.id}
                                  className="flex min-h-[48px] items-center justify-between gap-4 border-b border-[#EEF0F3] px-5 py-2 sm:odd:border-r"
                                >
                                  <span className="text-[13px] text-[#111318]">
                                    {cleanLabel}
                                  </span>
                                  <Switch
                                    checked={permissions.includes(permission.id)}
                                    onCheckedChange={(checked) =>
                                      togglePermission(permission.id, checked)
                                    }
                                    disabled={!editable}
                                    aria-label={cleanLabel}
                                  />
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </SettingsPanel>

            <details className="group overflow-hidden rounded-xl border border-[#E4E7EC] bg-white">
              <summary className="flex cursor-pointer list-none items-center justify-between bg-[#FAFBFB] px-5 py-3.5 hover:bg-[#F3F4F6]/60">
                <div>
                  <div className="font-heading text-[14px] font-semibold text-[#111318]">
                    Права по умолчанию для пользовательских объектов
                  </div>
                  <p className="mt-0.5 text-[12px] text-[#525866]">
                    Применяются к своим объектам без индивидуального правила.
                  </p>
                </div>
                <ChevronDown className="size-4 shrink-0 text-[#868C98] transition-transform group-open:rotate-180" />
              </summary>
              <div className="grid border-t border-[#EEF0F3] sm:grid-cols-2">
                {objectDefaultOptions.map((option) => (
                  <div
                    key={option.key}
                    className="flex min-h-[68px] items-center justify-between gap-4 border-b border-[#EEF0F3] px-5 py-3 sm:odd:border-r"
                  >
                    <div className="min-w-0">
                      <div
                        className={cn(
                          "text-[13px] font-medium",
                          option.destructive ? "text-[#B42318]" : "text-[#111318]",
                        )}
                      >
                        {option.label}
                      </div>
                      <p className="mt-0.5 text-[12px] text-[#525866]">
                        {option.description}
                      </p>
                    </div>
                    <Switch
                      checked={objectDefaults[option.key]}
                      onCheckedChange={(checked) =>
                        setObjectDefaults((current) => ({
                          ...current,
                          [option.key]: checked,
                        }))
                      }
                      disabled={!editable}
                      aria-label={`${option.label} по умолчанию для всех объектов`}
                    />
                  </div>
                ))}
              </div>
              {objectDefaults.destroy && editable && (
                <div className="flex items-start gap-2 bg-[#FEF3F2] px-5 py-3 text-[12px] text-[#B42318]">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                  <p>
                    Окончательное удаление ограничено правилами жизненного цикла объекта, защищёнными медицинскими и финансовыми данными и правом управления схемой.
                  </p>
                </div>
              )}
            </details>

            {!isCreating && selectedRole && (
              <SettingsPanel
                title="Проверка эффективного доступа"
                description="Показывает итоговые права выбранной роли по пользовательским объектам и полям."
                actions={
                  <button
                    type="button"
                    className={SETTINGS_BTN_SECONDARY}
                    onClick={() => void loadSimulation()}
                    disabled={simulationLoading}
                  >
                    {simulationLoading && <Loader2 className="size-3.5 animate-spin" />}
                    Проверить доступ
                  </button>
                }
              >
                {!simulation ? (
                  <p className="text-[13px] text-[#525866]">
                    Нажмите «Проверить доступ», чтобы рассчитать фактические права роли.
                  </p>
                ) : simulation.items.length === 0 ? (
                  <p className="text-[13px] text-[#525866]">
                    Пользовательских объектов пока нет.
                  </p>
                ) : (
                  <div className="divide-y divide-[#EEF0F3] rounded-lg border border-[#EEF0F3]">
                    {simulation.items.map((item) => (
                      <div
                        key={item.object.id}
                        className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-[13px] font-medium text-[#111318]">
                              {item.object.pluralLabel}
                            </span>
                            <SettingsStatusDot
                              tone={item.permissions.view ? "active" : "neutral"}
                              label={item.permissions.view ? "Есть доступ" : "Скрыт"}
                            />
                          </div>
                          <div className="mt-1 flex flex-wrap gap-1.5 text-[11px] text-[#525866]">
                            {Object.entries(item.permissions)
                              .filter(
                                ([key, value]) =>
                                  Boolean(value) &&
                                  !["source", "roleId", "manage"].includes(key),
                              )
                              .map(([key]) => (
                                <span
                                  key={key}
                                  className="rounded bg-[#E6F4F2] px-1.5 py-0.5 text-[#0F766E]"
                                >
                                  {SIM_ACTION_LABELS[key] || key}
                                </span>
                              ))}
                          </div>
                        </div>
                        <div className="text-[12px] tabular-nums text-[#525866]">
                          Доступно полей:{" "}
                          {item.fields.filter((f) => f.access !== "none").length} /{" "}
                          {item.fields.length}
                          {item.fields.some((f) => f.masked) &&
                            ` · скрыто маской: ${item.fields.filter((f) => f.masked).length}`}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </SettingsPanel>
            )}
          </div>
        </div>
      ) : (
        <SettingsPanel
          title="Сотрудники клиники"
          description="Назначение профиля доступа действует в пределах текущей клиники."
          contentClassName="p-0"
        >
          <div className="flex flex-wrap items-center gap-2 border-b border-[#EEF0F3] bg-[#FAFBFB] px-4 py-3">
            <div className="relative min-w-[220px] flex-1 max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-[#868C98]" />
              <Input
                value={memberQuery}
                onChange={(event) => setMemberQuery(event.target.value)}
                placeholder="Поиск по имени или email…"
                className="h-8 border-[#E4E7EC] bg-white pl-8 text-[13px]"
              />
            </div>
            <div className="w-52">
              <CustomSelect
                size="sm"
                value={memberRoleFilter}
                onChange={setMemberRoleFilter}
                placeholder="Все роли"
                options={allRoleFilterOptions}
                ariaLabel="Фильтр сотрудников по роли"
              />
            </div>
          </div>

          {filteredMembers.length === 0 ? (
            <div className="px-6 py-10 text-center text-[13px] text-[#525866]">
              Сотрудники не найдены.
            </div>
          ) : (
            <div className="divide-y divide-[#EEF0F3]">
              {filteredMembers.map((member) => (
                <div
                  key={member.id}
                  className="grid items-center gap-3 px-5 py-3.5 transition-colors hover:bg-[#FAFBFB] sm:grid-cols-[minmax(0,1fr)_240px]"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13px] font-medium text-[#111318]">
                        {member.name}
                      </span>
                      {member.isBanned ? (
                        <SettingsStatusDot tone="risk" label="Заблокирован" />
                      ) : (
                        <SettingsStatusDot tone="active" label="Активен" />
                      )}
                    </div>
                    <div className="mt-0.5 text-[12px] text-[#525866]">
                      {member.email || "Email не указан"}
                    </div>
                  </div>
                  {member.legacyRole === "clinic_owner" ? (
                    <div className="flex items-center gap-2 text-[13px] font-medium text-[#111318]">
                      <ShieldCheck className="size-4 text-[#0F766E]" />
                      Владелец клиники
                    </div>
                  ) : (
                    <CustomSelect
                      size="sm"
                      value={String(member.roleId || "")}
                      onChange={(value) => value && void assignRole(member.id, value)}
                      options={assignableRoleOptions}
                      placeholder="Выберите роль"
                      ariaLabel={`Роль для ${member.name}`}
                    />
                  )}
                </div>
              ))}
            </div>
          )}
        </SettingsPanel>
      )}

      <AlertDialog
        open={Boolean(archivingRole)}
        onOpenChange={(open) => !open && setArchivingRole(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Архивировать роль?</AlertDialogTitle>
            <AlertDialogDescription>
              Роль «{archivingRole?.name}» можно архивировать только после назначения сотрудникам другого профиля доступа.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => void archiveRole()}
            >
              Архивировать
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
