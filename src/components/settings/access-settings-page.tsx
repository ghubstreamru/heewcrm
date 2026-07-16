import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Loader2,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Users,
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
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
    label: "Деактивация",
    description: "Переводить активные записи в архив",
  },
  {
    key: "restore",
    label: "Восстановление",
    description: "Возвращать записи из архива",
  },
  {
    key: "destroy",
    label: "Уничтожение",
    description: "Разрешать destroy там, где lifecycle объекта это допускает",
    destructive: true,
  },
];

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", ...options });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(payload.error || "Не удалось выполнить действие");
  return payload;
}

export function AccessSettingsPage() {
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
    load();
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
    setIsCreating(true);
    setSelectedRoleId(null);
    setName("");
    setDescription("");
    setPermissions([]);
    setObjectDefaults(emptyObjectDefaults);
  };
  const togglePermission = (permission: string, checked: boolean) =>
    setPermissions((current) =>
      checked
        ? [...new Set([...current, permission])]
        : current.filter((item) => item !== permission),
    );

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

  if (!data && loadError)
    return (
      <div className="flex min-h-64 flex-col items-center justify-center gap-3 rounded-xl border border-dashed p-6 text-center">
        <AlertTriangle className="size-6 text-destructive" />
        <div>
          <p className="font-medium">Не удалось загрузить роли</p>
          <p className="mt-1 text-sm text-muted-foreground">{loadError}</p>
        </div>
        <Button variant="outline" onClick={load}>
          <RotateCcw />
          Повторить
        </Button>
      </div>
    );
  if (!data)
    return (
      <div className="flex h-64 items-center justify-center text-sm text-muted-foreground">
        <Loader2 className="mr-2 size-4 animate-spin" />
        Загрузка полномочий…
      </div>
    );
  const editable = isCreating || Boolean(selectedRole?.editable);

  return (
    <div className="access-settings space-y-8">
      <div>
        <h1 className="text-xl font-semibold">Роли и полномочия</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Настройте доступ сотрудников. Ограничения всегда проверяются backend.
        </p>
      </div>
      <div className="grid gap-6 xl:grid-cols-[280px_minmax(0,1fr)]">
        <Card className="h-fit">
          <CardHeader>
            <CardTitle className="text-sm">Роли клиники</CardTitle>
            <CardDescription>
              Системные и пользовательские профили
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-1.5">
            {data.roles.map((role) => (
              <button
                key={role.id}
                type="button"
                onClick={() => selectRole(role)}
                className={cn(
                  "w-full rounded-lg px-3 py-2.5 text-left text-sm transition-colors",
                  selectedRoleId === role.id && !isCreating
                    ? "bg-muted font-medium"
                    : "hover:bg-muted/60",
                )}
              >
                <div>{role.name}</div>
                <div className="mt-0.5 text-xs text-muted-foreground">
                  {role.isSystem ? "Системная роль" : "Пользовательская роль"} ·{" "}
                  {role.permissions.length} прав
                </div>
              </button>
            ))}
            <Button
              variant="outline"
              className="mt-3 w-full"
              onClick={startCreate}
            >
              <Plus />
              Новая роль
            </Button>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <div className="flex items-start justify-between gap-4">
              <div>
                <CardTitle>
                  {isCreating ? "Новая роль" : selectedRole?.name}
                </CardTitle>
                <CardDescription>
                  {selectedRole?.code === "owner"
                    ? "Владелец всегда имеет полный доступ."
                    : "Изменения применятся к сотрудникам с этой ролью при следующем запросе."}
                </CardDescription>
              </div>
              {selectedRole && !selectedRole.isSystem && (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setArchivingRole(selectedRole)}
                  aria-label="Архивировать роль"
                >
                  <Trash2 />
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="role-name">Название</Label>
                <Input
                  id="role-name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  disabled={!editable || Boolean(selectedRole?.isSystem)}
                />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="role-description">Описание</Label>
                <Textarea
                  id="role-description"
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  disabled={!editable}
                />
              </div>
            </div>
            <section className="overflow-hidden rounded-xl border">
              <div className="border-b bg-muted/40 px-5 py-4">
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <ShieldCheck className="size-4" />
                  Права по умолчанию для всех объектов
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  Применяются к пользовательским объектам без индивидуального
                  правила. Точечные настройки объекта и поля имеют приоритет.
                </p>
              </div>
              <div className="grid sm:grid-cols-2">
                {objectDefaultOptions.map((option) => (
                  <div
                    key={option.key}
                    className="flex min-h-20 items-center justify-between gap-4 border-b px-5 py-3 sm:odd:border-r"
                  >
                    <div>
                      <div
                        className={cn(
                          "text-sm font-medium",
                          option.destructive && "text-destructive",
                        )}
                      >
                        {option.label}
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">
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
                <div className="flex gap-2 border-t bg-destructive/5 px-5 py-3 text-xs text-destructive">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                  <p>
                    Destroy останется ограничен lifecycle объекта,
                    protected-правилами и отдельным backend-разрешением
                    управления схемой.
                  </p>
                </div>
              )}
            </section>
            <div className="space-y-4">
              {data.permissionGroups.map((group) => (
                <section
                  key={group.id}
                  className="rounded-xl border overflow-hidden"
                >
                  <div className="border-b bg-muted/40 px-5 py-3.5 text-sm font-semibold">
                    {group.label}
                  </div>
                  <div className="grid gap-0 sm:grid-cols-2">
                    {group.permissions.map((permission) => (
                      <div
                        key={permission.id}
                        className="flex min-h-[3.5rem] items-center justify-between gap-4 border-b px-5 py-3 last:border-b-0 sm:[&:nth-last-child(2)]:border-b-0"
                      >
                        <div>
                          <div className="text-sm">{permission.label}</div>
                          <code className="text-[11px] text-muted-foreground">
                            {permission.id}
                          </code>
                        </div>
                        <Switch
                          checked={permissions.includes(permission.id)}
                          onCheckedChange={(checked) =>
                            togglePermission(permission.id, checked)
                          }
                          disabled={!editable}
                          aria-label={permission.label}
                        />
                      </div>
                    ))}
                  </div>
                </section>
              ))}
            </div>
            {!isCreating && selectedRole && (
              <section className="rounded-xl border">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-muted/40 px-5 py-4">
                  <div>
                    <div className="text-sm font-semibold">
                      Что увидит эта роль
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Эффективные права, маски и статус политик уровня записи.
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    onClick={loadSimulation}
                    disabled={simulationLoading}
                  >
                    {simulationLoading && <Loader2 className="animate-spin" />}
                    Проверить доступ
                  </Button>
                </div>
                {simulation && (
                  <div className="grid gap-3 p-4 md:grid-cols-2">
                    {simulation.items.length === 0 ? (
                      <p className="text-sm text-muted-foreground">
                        Пользовательских объектов пока нет.
                      </p>
                    ) : (
                      simulation.items.map((item) => (
                        <article
                          key={item.object.id}
                          className="rounded-lg border p-3"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <b className="text-sm">
                                {item.object.pluralLabel}
                              </b>
                              <div className="font-mono text-[11px] text-muted-foreground">
                                {item.object.code} ·{" "}
                                {String(item.permissions.source)}
                              </div>
                            </div>
                            <span className="text-xs">
                              {item.permissions.view ? "видит" : "нет доступа"}
                            </span>
                          </div>
                          <div className="mt-2 flex flex-wrap gap-1">
                            {Object.entries(item.permissions)
                              .filter(
                                ([key]) =>
                                  !["source", "roleId", "manage"].includes(key),
                              )
                              .map(([key, value]) => (
                                <span
                                  key={key}
                                  className={cn(
                                    "rounded px-1.5 py-0.5 text-[11px]",
                                    value
                                      ? "bg-primary/10 text-primary"
                                      : "bg-muted text-muted-foreground",
                                  )}
                                >
                                  {key}
                                </span>
                              ))}
                          </div>
                          <div className="mt-2 text-xs text-muted-foreground">
                            Поля:{" "}
                            {
                              item.fields.filter(
                                (field) => field.access !== "none",
                              ).length
                            }
                            /{item.fields.length}; маскировано:{" "}
                            {item.fields.filter((field) => field.masked).length}
                            . Политики записей отключены.
                          </div>
                        </article>
                      ))
                    )}
                  </div>
                )}
              </section>
            )}
            {editable && (
              <div className="flex justify-end">
                <Button onClick={saveRole} disabled={isSaving || !name.trim()}>
                  {isSaving && <Loader2 className="animate-spin" />}Сохранить
                  полномочия
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Users className="size-4" />
            Сотрудники
          </CardTitle>
          <CardDescription>
            Назначение профиля доступа действует в пределах текущей клиники.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="divide-y divide-border/60 rounded-xl border">
            {data.members.map((member) => (
              <div
                key={member.id}
                className="grid items-center gap-3 p-4 sm:grid-cols-[minmax(0,1fr)_260px]"
              >
                <div>
                  <div className="text-sm font-medium">{member.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {member.email || "Email не указан"}
                    {member.isBanned ? " · заблокирован" : ""}
                  </div>
                </div>
                {member.legacyRole === "clinic_owner" ? (
                  <div className="flex items-center gap-2 text-sm font-medium">
                    <ShieldCheck className="size-4" />
                    Владелец
                  </div>
                ) : (
                  <Select
                    value={String(member.roleId || "")}
                    onValueChange={(value) =>
                      value && assignRole(member.id, value)
                    }
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue>
                        {member.roleName || "Выберите роль"}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {data.roles
                        .filter((role) => role.code !== "owner")
                        .map((role) => (
                          <SelectItem key={role.id} value={String(role.id)}>
                            {role.name}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
      <AlertDialog
        open={Boolean(archivingRole)}
        onOpenChange={(open) => !open && setArchivingRole(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Архивировать роль?</AlertDialogTitle>
            <AlertDialogDescription>
              Роль можно архивировать только после назначения сотрудникам
              другого профиля доступа.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={archiveRole}>
              Архивировать
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
