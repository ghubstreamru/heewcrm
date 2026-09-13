import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Building2,
  Calendar,
  CheckCircle2,
  Copy,
  CreditCard,
  Eye,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  Package,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Stethoscope,
  Trash2,
  Users,
  X,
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
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
  assignedMembersCount?: number;
  assignedServiceAccountsCount?: number;
}

interface ClinicMember {
  id: number;
  name: string;
  email: string;
  legacyRole: string;
  isBanned: number;
  roleId: number | null;
  roleName: string | null;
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
    description: "Разрешать удаление там, где это допускает жизненный цикл объекта",
    destructive: true,
  },
];

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", ...options });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || "Не удалось выполнить действие");
  }
  return payload;
}

export function AccessSettingsPage() {
  const [data, setData] = useState<AccessData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [activeTab, setActiveTab] = useState("roles");

  // Selected role editor state
  const [selectedRoleId, setSelectedRoleId] = useState<number | null>(null);
  const [roleSearch, setRoleSearch] = useState("");
  const [permSearch, setPermSearch] = useState("");
  const [selectedGroupFilter, setSelectedGroupFilter] = useState("all");

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [permissions, setPermissions] = useState<string[]>([]);
  const [objectDefaults, setObjectDefaults] = useState<ObjectDefaults>(emptyObjectDefaults);
  const [isSaving, setIsSaving] = useState(false);

  // Modals
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [newRoleName, setNewRoleName] = useState("");
  const [newRoleDesc, setNewRoleDesc] = useState("");
  const [templateRoleId, setTemplateRoleId] = useState<string>("none");
  const [isCreatingRole, setIsCreatingRole] = useState(false);

  const [archivingRole, setArchivingRole] = useState<ClinicRole | null>(null);

  // Member tab filters
  const [memberSearch, setMemberSearch] = useState("");
  const [memberRoleFilter, setMemberRoleFilter] = useState("all");
  const [memberStatusFilter, setMemberStatusFilter] = useState("all");

  // Simulation tab state
  const [simRoleId, setSimRoleId] = useState<number | null>(null);
  const [simulation, setSimulation] = useState<PermissionSimulation | null>(null);
  const [simulationLoading, setSimulationLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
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
      const message = error instanceof Error ? error.message : "Не удалось загрузить полномочия";
      setLoadError(message);
      toast.error(message);
    } finally {
      setLoading(false);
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
    if (!selectedRole) return;
    setName(selectedRole.name);
    setDescription(selectedRole.description || "");
    setPermissions(selectedRole.permissions);
    setObjectDefaults(selectedRole.objectDefaults);
  }, [selectedRole]);

  useEffect(() => {
    if (!simRoleId && selectedRoleId) {
      setSimRoleId(selectedRoleId);
    }
  }, [selectedRoleId, simRoleId]);

  const selectRole = (role: ClinicRole) => {
    setSelectedRoleId(role.id);
  };

  const togglePermission = (permission: string, checked: boolean) => {
    setPermissions((current) =>
      checked ? [...new Set([...current, permission])] : current.filter((item) => item !== permission),
    );
  };

  const setGroupPermissions = (group: PermissionGroup, enableAll: boolean) => {
    const groupPermIds = group.permissions.map((p) => p.id);
    setPermissions((current) => {
      if (enableAll) {
        return [...new Set([...current, ...groupPermIds])];
      }
      return current.filter((id) => !groupPermIds.includes(id));
    });
  };

  const saveRole = async () => {
    if (!selectedRole || !name.trim()) return;
    setIsSaving(true);
    try {
      await api(`/api/clinic/roles/${selectedRole.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim(),
          permissions,
          objectDefaults,
        }),
      });
      toast.success("Полномочия роли сохранены");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось сохранить роль");
    } finally {
      setIsSaving(false);
    }
  };

  const handleCreateRole = async () => {
    const trimmed = newRoleName.trim();
    if (!trimmed) return;
    setIsCreatingRole(true);
    try {
      let permsToCopy: string[] = [];
      let defaultsToCopy: ObjectDefaults = emptyObjectDefaults;

      if (templateRoleId !== "none") {
        const source = data?.roles.find((r) => String(r.id) === templateRoleId);
        if (source) {
          permsToCopy = [...source.permissions];
          defaultsToCopy = { ...source.objectDefaults };
        }
      }

      const result = await api<{ id: number }>("/api/clinic/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmed,
          description: newRoleDesc.trim(),
          permissions: permsToCopy,
          objectDefaults: defaultsToCopy,
        }),
      });

      toast.success(`Роль «${trimmed}» успешно создана`);
      setCreateDialogOpen(false);
      setNewRoleName("");
      setNewRoleDesc("");
      setTemplateRoleId("none");
      await load();
      if (result?.id) {
        setSelectedRoleId(result.id);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось создать роль");
    } finally {
      setIsCreatingRole(false);
    }
  };

  const startDuplicateRole = (sourceRole: ClinicRole) => {
    setNewRoleName(`${sourceRole.name} (Копия)`);
    setNewRoleDesc(sourceRole.description ? `Копия роли: ${sourceRole.description}` : "");
    setTemplateRoleId(String(sourceRole.id));
    setCreateDialogOpen(true);
  };

  const archiveRole = async () => {
    if (!archivingRole) return;
    setIsSaving(true);
    try {
      await api(`/api/clinic/roles/${archivingRole.id}`, { method: "DELETE" });
      toast.success(`Роль «${archivingRole.name}» архивирована`);
      setArchivingRole(null);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось архивировать роль");
    } finally {
      setIsSaving(false);
    }
  };

  const assignRole = async (memberId: number, targetRoleId: string) => {
    try {
      await api(`/api/clinic/members/${memberId}/role`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roleId: Number(targetRoleId) }),
      });
      toast.success("Роль сотрудника обновлена");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось назначить роль");
    }
  };

  const loadSimulation = async (targetRoleId: number) => {
    setSimulationLoading(true);
    try {
      const sim = await api<PermissionSimulation>(`/api/clinic/permission-simulator/${targetRoleId}`);
      setSimulation(sim);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось построить симуляцию");
    } finally {
      setSimulationLoading(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="flex h-64 items-center justify-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-5 animate-spin" />
        Загрузка полномочий и ролей клиники…
      </div>
    );
  }

  if (loadError && !data) {
    return (
      <Card>
        <CardContent className="flex min-h-52 flex-col items-center justify-center gap-3 text-center">
          <AlertCircle className="size-6 text-destructive" />
          <p className="text-sm text-destructive">{loadError}</p>
          <Button variant="outline" onClick={() => void load()}>
            <RefreshCw className="mr-2 size-4" />
            Повторить
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (!data) return null;

  // KPI calculations
  const totalRoles = data.roles.length;
  const systemRolesCount = data.roles.filter((r) => r.isSystem).length;
  const customRolesCount = totalRoles - systemRolesCount;

  const totalMembers = data.members.length;
  const assignedMembersCount = data.members.filter((m) => m.roleId !== null || m.legacyRole === "clinic_owner").length;
  const coveragePercent = Math.round((assignedMembersCount / (totalMembers || 1)) * 100);

  const bannedCount = data.members.filter((m) => m.isBanned).length;
  const unassignedCount = data.members.filter((m) => m.roleId === null && m.legacyRole !== "clinic_owner").length;

  const editable = Boolean(selectedRole?.editable);

  // Filtered roles list for left panel
  const filteredRoles = data.roles.filter((r) => {
    if (!roleSearch.trim()) return true;
    const q = roleSearch.toLowerCase();
    return r.name.toLowerCase().includes(q) || r.code.toLowerCase().includes(q) || r.description.toLowerCase().includes(q);
  });

  // Filtered permission groups for right panel
  const filteredPermissionGroups = data.permissionGroups
    .filter((g) => {
      if (selectedGroupFilter === "all") return true;
      return g.id === selectedGroupFilter;
    })
    .map((group) => {
      if (!permSearch.trim()) return group;
      const q = permSearch.toLowerCase();
      const matching = group.permissions.filter(
        (p) => p.label.toLowerCase().includes(q) || p.id.toLowerCase().includes(q),
      );
      return { ...group, permissions: matching };
    })
    .filter((g) => g.permissions.length > 0);

  // Filtered members list
  const filteredMembers = data.members.filter((m) => {
    if (memberSearch.trim()) {
      const q = memberSearch.toLowerCase();
      const matchName = m.name.toLowerCase().includes(q);
      const matchEmail = (m.email || "").toLowerCase().includes(q);
      if (!matchName && !matchEmail) return false;
    }
    if (memberRoleFilter !== "all") {
      if (memberRoleFilter === "owner") {
        if (m.legacyRole !== "clinic_owner") return false;
      } else {
        if (String(m.roleId) !== memberRoleFilter) return false;
      }
    }
    if (memberStatusFilter === "active" && m.isBanned) return false;
    if (memberStatusFilter === "banned" && !m.isBanned) return false;
    return true;
  });

  // Clinical matrix areas
  const simTargetRole = data.roles.find((r) => r.id === simRoleId) || selectedRole || data.roles[0];
  const simPermSet = new Set(simTargetRole?.permissions || []);

  const clinicalAreas = [
    {
      title: "Приёмы и расписание",
      icon: Calendar,
      permKeys: ["appointments.view", "appointments.create", "appointments.update", "appointments.move", "appointments.complete", "appointments.cancel", "appointments.edit_completed", "appointments.override_schedule"],
      criticalPerm: "appointments.edit_completed",
    },
    {
      title: "Медицинские карты",
      icon: Stethoscope,
      permKeys: ["medical_records.view", "medical_records.intake", "medical_records.write", "medical_records.addenda", "medical_records.attach", "medical_templates.manage", "clinical_episodes.view"],
      criticalPerm: "medical_records.write",
    },
    {
      title: "Лаборатория",
      icon: Activity,
      permKeys: ["laboratory.view", "laboratory.order", "laboratory.collect", "laboratory.result", "laboratory.verify", "laboratory.catalog.manage"],
      criticalPerm: "laboratory.verify",
    },
    {
      title: "Хирургия и анестезия",
      icon: Layers,
      permKeys: ["surgery.view", "surgery.manage", "surgery.materials", "surgery.complete"],
      criticalPerm: "surgery.complete",
    },
    {
      title: "Стационар клиники",
      icon: Building2,
      permKeys: ["hospital.view", "hospital.admissions.manage", "hospital.orders.manage", "hospital.execute", "hospital.discharge"],
      criticalPerm: "hospital.discharge",
    },
    {
      title: "Финансы и касса",
      icon: CreditCard,
      permKeys: ["billing.invoices.view", "billing.invoices.manage", "billing.payments.manage", "billing.refunds.manage", "billing.cash_shift.manage", "billing.fiscal.manage", "payroll.view"],
      criticalPerm: "billing.refunds.manage",
    },
    {
      title: "Склад и номенклатура",
      icon: Package,
      permKeys: ["inventory.items.view", "inventory.items.manage", "inventory.movements.manage", "inventory.check.manage"],
      criticalPerm: "inventory.movements.manage",
    },
    {
      title: "Безопасность и настройки",
      icon: KeyRound,
      permKeys: ["staff.manage", "clinic.settings.manage", "audit.view", "api.manage", "custom_objects.manage"],
      criticalPerm: "staff.manage",
    },
  ];

  return (
    <div className="min-w-0 space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Роли и полномочия</h1>
          <p className="text-sm text-muted-foreground">
            Управление правами доступа, ролевыми профилями сотрудников и политиками безопасности Heew ACL.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} />
            Обновить
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setNewRoleName("");
              setNewRoleDesc("");
              setTemplateRoleId("none");
              setCreateDialogOpen(true);
            }}
          >
            <Plus className="size-4" />
            Новая роль
          </Button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="rounded-xl border shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              Профилей ролей
            </CardTitle>
            <div className="flex size-8 items-center justify-center rounded-lg bg-blue-50 text-blue-700">
              <ShieldCheck className="size-4" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{totalRoles}</div>
            <p className="mt-1 text-xs text-muted-foreground">
              {systemRolesCount} системных · {customRolesCount} пользовательских
            </p>
          </CardContent>
        </Card>

        <Card className="rounded-xl border shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              Сотрудников распределено
            </CardTitle>
            <div className="flex size-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
              <Users className="size-4" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {assignedMembersCount} из {totalMembers}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {coveragePercent}% персонала с активной ролью
            </p>
          </CardContent>
        </Card>

        <Card className="rounded-xl border shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              Защита Heew ACL
            </CardTitle>
            <div className="flex size-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-700">
              <Lock className="size-4" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-1.5">
              <span className="inline-flex size-2 rounded-full bg-emerald-500" />
              <div className="text-2xl font-bold">Активна</div>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Ролевая изоляция · Владелец защищен · Аудит
            </p>
          </CardContent>
        </Card>

        <Card className="rounded-xl border shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              Контроль персонала
            </CardTitle>
            <div
              className={cn(
                "flex size-8 items-center justify-center rounded-lg",
                unassignedCount > 0 || bannedCount > 0 ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700",
              )}
            >
              {unassignedCount > 0 || bannedCount > 0 ? (
                <AlertTriangle className="size-4" />
              ) : (
                <CheckCircle2 className="size-4" />
              )}
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {unassignedCount > 0 || bannedCount > 0 ? unassignedCount + bannedCount : "В норме"}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {unassignedCount > 0 ? `${unassignedCount} без роли` : "Все с ролями"}
              {bannedCount > 0 ? ` · ${bannedCount} заблокирован` : ""}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Main Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
        <TabsList className="bg-muted/50 p-1">
          <TabsTrigger value="roles" className="gap-2 text-xs">
            <ShieldCheck className="size-4" />
            Роли и полномочия ({data.roles.length})
          </TabsTrigger>
          <TabsTrigger value="members" className="gap-2 text-xs">
            <Users className="size-4" />
            Сотрудники и назначения ({data.members.length})
          </TabsTrigger>
          <TabsTrigger value="matrix" className="gap-2 text-xs">
            <Eye className="size-4" />
            Матрица и симулятор доступа
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: Roles & Permissions */}
        <TabsContent value="roles" className="space-y-6">
          <div className="grid gap-6 xl:grid-cols-[320px_minmax(0,1fr)]">
            {/* Left Sidebar: Roles List */}
            <Card className="h-fit rounded-xl border shadow-sm">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-sm font-semibold">Профили ролей</CardTitle>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-xs text-primary hover:bg-primary/10"
                    onClick={() => {
                      setNewRoleName("");
                      setNewRoleDesc("");
                      setTemplateRoleId("none");
                      setCreateDialogOpen(true);
                    }}
                  >
                    <Plus className="mr-1 size-3.5" />
                    Создать
                  </Button>
                </div>
                <div className="relative mt-2">
                  <Search className="absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" />
                  <Input
                    placeholder="Поиск роли…"
                    value={roleSearch}
                    onChange={(e) => setRoleSearch(e.target.value)}
                    className="h-8 pl-8 text-xs"
                  />
                  {roleSearch && (
                    <button
                      type="button"
                      onClick={() => setRoleSearch("")}
                      className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground"
                    >
                      <X className="size-3.5" />
                    </button>
                  )}
                </div>
              </CardHeader>
              <CardContent className="space-y-1.5 pt-0 max-h-[720px] overflow-y-auto">
                {filteredRoles.length === 0 ? (
                  <p className="py-6 text-center text-xs text-muted-foreground">Роли не найдены</p>
                ) : (
                  filteredRoles.map((role) => {
                    const isSelected = selectedRoleId === role.id;
                    const memberCount = role.assignedMembersCount ?? 0;
                    return (
                      <div
                        key={role.id}
                        className={cn(
                          "group relative flex flex-col rounded-lg border p-3 text-left transition-all cursor-pointer",
                          isSelected
                            ? "border-primary bg-primary/5 shadow-sm"
                            : "border-transparent hover:border-border hover:bg-muted/40",
                        )}
                        onClick={() => selectRole(role)}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className={cn("text-xs font-semibold", isSelected ? "text-primary" : "text-foreground")}>
                            {role.name}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {role.isSystem ? (
                              <span className="inline-flex items-center rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                                Системная
                              </span>
                            ) : (
                              <span className="inline-flex items-center rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700">
                                Создана клиника
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="mt-1.5 flex items-center justify-between text-[11px] text-muted-foreground">
                          <span>{role.permissions.length} прав</span>
                          <span className="inline-flex items-center rounded bg-muted px-1.5 py-0.5 font-medium text-foreground">
                            {memberCount} сотр.
                          </span>
                        </div>

                        {/* Hover Quick Actions */}
                        <div className="mt-2 flex items-center justify-end gap-1 opacity-90 transition-opacity sm:opacity-0 sm:group-hover:opacity-100">
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-6 px-1.5 text-[10px] text-muted-foreground hover:text-foreground"
                            title="Дублировать эту роль"
                            onClick={(e) => {
                              e.stopPropagation();
                              startDuplicateRole(role);
                            }}
                          >
                            <Copy className="mr-1 size-3" />
                            Копия
                          </Button>
                          {!role.isSystem && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-6 px-1.5 text-[10px] text-destructive hover:bg-destructive/10 hover:text-destructive"
                              title="Архивировать роль"
                              onClick={(e) => {
                                e.stopPropagation();
                                setArchivingRole(role);
                              }}
                            >
                              <Trash2 className="size-3" />
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </CardContent>
            </Card>

            {/* Right Panel: Role Editor */}
            {selectedRole ? (
              <Card className="rounded-xl border shadow-sm">
                <CardHeader className="border-b bg-muted/20 pb-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <div className="flex items-center gap-2">
                        <CardTitle className="text-lg font-bold">{selectedRole.name}</CardTitle>
                        {selectedRole.isSystem ? (
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                            Системный профиль ({selectedRole.code})
                          </span>
                        ) : (
                          <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700">
                            Пользовательский профиль ({selectedRole.code})
                          </span>
                        )}
                        {selectedRole.code === "owner" && (
                          <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
                            Полный доступ
                          </span>
                        )}
                      </div>
                      <CardDescription className="mt-1 text-xs">
                        {selectedRole.code === "owner"
                          ? "Владелец клиники обладает абсолютными правами доступа и не может быть ограничен."
                          : "Изменения полномочий применяются к назначенным сотрудникам мгновенно при следующем действии."}
                      </CardDescription>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => startDuplicateRole(selectedRole)}
                        title="Создать копию этой роли"
                      >
                        <Copy className="size-4" />
                        Дублировать
                      </Button>
                      {!selectedRole.isSystem && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="text-destructive hover:bg-destructive/10"
                          onClick={() => setArchivingRole(selectedRole)}
                          title="Архивировать роль"
                        >
                          <Trash2 className="size-4" />
                          Архивировать
                        </Button>
                      )}
                      {editable && (
                        <Button size="sm" onClick={() => void saveRole()} disabled={isSaving || !name.trim()}>
                          {isSaving && <Loader2 className="mr-2 size-4 animate-spin" />}
                          Сохранить
                        </Button>
                      )}
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="space-y-6 pt-6">
                  {/* Basic Info */}
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="role-name" className="text-xs font-semibold">
                        Название роли
                      </Label>
                      <Input
                        id="role-name"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        disabled={!editable || Boolean(selectedRole.isSystem)}
                        placeholder="Например, Старший администратор"
                      />
                      {selectedRole.isSystem && (
                        <p className="text-[11px] text-muted-foreground">
                          Имя системной роли зафиксировано в платформе Heew. Описание можно редактировать.
                        </p>
                      )}
                    </div>
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="role-desc" className="text-xs font-semibold">
                        Описание и назначение роли
                      </Label>
                      <Textarea
                        id="role-desc"
                        rows={2}
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        disabled={!editable}
                        placeholder="Кратко опишите, для каких должностей клиники предназначен этот профиль…"
                      />
                    </div>
                  </div>

                  {/* Object Defaults */}
                  <section className="overflow-hidden rounded-xl border">
                    <div className="border-b bg-muted/40 px-5 py-3">
                      <div className="flex items-center gap-2 text-sm font-semibold">
                        <ShieldCheck className="size-4 text-primary" />
                        Права по умолчанию для всех объектов
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Применяются к пользовательским и системным объектам без отдельного правила.
                      </p>
                    </div>
                    <div className="grid sm:grid-cols-2">
                      {objectDefaultOptions.map((option) => (
                        <div
                          key={option.key}
                          className="flex min-h-[4.5rem] items-center justify-between gap-4 border-b px-5 py-2.5 sm:odd:border-r"
                        >
                          <div>
                            <div className={cn("text-xs font-semibold", option.destructive && "text-destructive")}>
                              {option.label}
                            </div>
                            <p className="mt-0.5 text-[11px] text-muted-foreground">{option.description}</p>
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
                            aria-label={`${option.label} по умолчанию`}
                          />
                        </div>
                      ))}
                    </div>
                    {objectDefaults.destroy && editable && (
                      <div className="flex gap-2 border-t bg-destructive/5 px-5 py-2.5 text-xs text-destructive">
                        <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                        <p>
                          Внимание: Уничтожение (Destroy) данных разрешено. Protected-схемы клиники защищены ядром Heew.
                        </p>
                      </div>
                    )}
                  </section>

                  {/* Permission Search & Filter Toolbar */}
                  <div className="space-y-3">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-bold">Матрица полномочий роли</h3>
                        <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
                          {permissions.length} активно
                        </span>
                      </div>
                      <div className="relative w-full sm:w-80">
                        <Search className="absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" />
                        <Input
                          placeholder="Поиск прав (касса, запись, удаление)…"
                          value={permSearch}
                          onChange={(e) => setPermSearch(e.target.value)}
                          className="h-8 pl-8 text-xs"
                        />
                        {permSearch && (
                          <button
                            type="button"
                            onClick={() => setPermSearch("")}
                            className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground"
                          >
                            <X className="size-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Category Filter Pills */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <Button
                        size="sm"
                        variant={selectedGroupFilter === "all" ? "default" : "outline"}
                        className="h-6 px-2 text-[11px]"
                        onClick={() => setSelectedGroupFilter("all")}
                      >
                        Все категории ({data.permissionGroups.length})
                      </Button>
                      {data.permissionGroups.map((group) => {
                        const isSelected = selectedGroupFilter === group.id;
                        const activeInGroup = group.permissions.filter((p) => permissions.includes(p.id)).length;
                        return (
                          <Button
                            key={group.id}
                            size="sm"
                            variant={isSelected ? "default" : "outline"}
                            className="h-6 px-2 text-[11px]"
                            onClick={() => setSelectedGroupFilter(group.id)}
                          >
                            {group.label} ({activeInGroup}/{group.permissions.length})
                          </Button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Permission Groups Accordion / Cards */}
                  <div className="space-y-4">
                    {filteredPermissionGroups.length === 0 ? (
                      <div className="rounded-xl border border-dashed p-8 text-center text-xs text-muted-foreground">
                        Полномочия по запросу «{permSearch}» не найдены
                      </div>
                    ) : (
                      filteredPermissionGroups.map((group) => {
                        const activeCount = group.permissions.filter((p) => permissions.includes(p.id)).length;
                        const allActive = activeCount === group.permissions.length;

                        return (
                          <section key={group.id} className="overflow-hidden rounded-xl border">
                            <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/30 px-5 py-3">
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-xs text-foreground uppercase tracking-wider">
                                  {group.label}
                                </span>
                                <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                                  {activeCount} из {group.permissions.length} включено
                                </span>
                              </div>
                              {editable && (
                                <div className="flex items-center gap-1">
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="h-6 px-2 text-[11px] text-primary hover:bg-primary/10"
                                    onClick={() => setGroupPermissions(group, true)}
                                    disabled={allActive}
                                  >
                                    Выбрать все
                                  </Button>
                                  <span className="text-muted-foreground">·</span>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="h-6 px-2 text-[11px] text-muted-foreground hover:text-destructive"
                                    onClick={() => setGroupPermissions(group, false)}
                                    disabled={activeCount === 0}
                                  >
                                    Снять все
                                  </Button>
                                </div>
                              )}
                            </div>

                            <div className="grid gap-0 sm:grid-cols-2 divide-y sm:divide-y-0">
                              {group.permissions.map((permission) => {
                                const isChecked = permissions.includes(permission.id);
                                return (
                                  <div
                                    key={permission.id}
                                    className="flex min-h-[3.5rem] items-center justify-between gap-3 border-b px-5 py-2.5 sm:odd:border-r"
                                  >
                                    <div className="space-y-0.5">
                                      <div className="text-xs font-medium text-foreground">{permission.label}</div>
                                      <code className="font-mono text-[10px] text-muted-foreground">{permission.id}</code>
                                    </div>
                                    <Switch
                                      checked={isChecked}
                                      onCheckedChange={(checked) => togglePermission(permission.id, checked)}
                                      disabled={!editable}
                                      aria-label={permission.label}
                                    />
                                  </div>
                                );
                              })}
                            </div>
                          </section>
                        );
                      })
                    )}
                  </div>

                  {/* Save button footer */}
                  {editable && (
                    <div className="sticky bottom-4 flex justify-end rounded-xl border bg-background/95 p-3 shadow-md backdrop-blur">
                      <Button onClick={() => void saveRole()} disabled={isSaving || !name.trim()}>
                        {isSaving && <Loader2 className="mr-2 size-4 animate-spin" />}
                        Сохранить полномочия
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            ) : (
              <div className="flex h-64 items-center justify-center rounded-xl border border-dashed text-xs text-muted-foreground">
                Выберите роль слева для редактирования
              </div>
            )}
          </div>
        </TabsContent>

        {/* Tab 2: Staff & Assignments */}
        <TabsContent value="members" className="space-y-4">
          <Card className="rounded-xl border shadow-sm">
            <CardHeader className="border-b bg-muted/20 pb-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Users className="size-5 text-primary" />
                    Персонал клиники и распределение ролей
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Назначенные роли действуют строго в рамках текущей клиники и определяют доступ ко всем разделам.
                  </CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative w-full sm:w-64">
                    <Search className="absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" />
                    <Input
                      placeholder="Поиск по имени или email…"
                      value={memberSearch}
                      onChange={(e) => setMemberSearch(e.target.value)}
                      className="h-8 pl-8 text-xs"
                    />
                  </div>
                  <select
                    value={memberRoleFilter}
                    onChange={(e) => setMemberRoleFilter(e.target.value)}
                    className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                  >
                    <option value="all">Все роли</option>
                    <option value="owner">Владелец клиники</option>
                    {data.roles.map((r) => (
                      <option key={r.id} value={String(r.id)}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={memberStatusFilter}
                    onChange={(e) => setMemberStatusFilter(e.target.value)}
                    className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                  >
                    <option value="all">Все статусы</option>
                    <option value="active">Только активные</option>
                    <option value="banned">Только заблокированные</option>
                  </select>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b bg-muted/40 font-semibold text-muted-foreground uppercase tracking-wider text-[11px]">
                    <tr>
                      <th className="px-5 py-3">Сотрудник</th>
                      <th className="px-5 py-3">Статус аккаунта</th>
                      <th className="px-5 py-3">Текущая роль в клинике</th>
                      <th className="px-5 py-3 text-right">Назначить роль</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {filteredMembers.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-8 text-center text-muted-foreground">
                          Сотрудники не найдены
                        </td>
                      </tr>
                    ) : (
                      filteredMembers.map((member) => {
                        const isOwner = member.legacyRole === "clinic_owner";
                        return (
                          <tr key={member.id} className="hover:bg-muted/30 transition-colors">
                            <td className="px-5 py-3.5">
                              <div className="font-semibold text-foreground">{member.name}</div>
                              <div className="text-[11px] text-muted-foreground">{member.email || "Email не указан"}</div>
                            </td>
                            <td className="px-5 py-3.5">
                              {member.isBanned ? (
                                <span className="inline-flex items-center rounded-md bg-rose-50 px-2 py-0.5 text-xs font-medium text-rose-700">
                                  Заблокирован
                                </span>
                              ) : (
                                <span className="inline-flex items-center rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
                                  Активен
                                </span>
                              )}
                            </td>
                            <td className="px-5 py-3.5">
                              {isOwner ? (
                                <span className="inline-flex items-center gap-1.5 rounded-md bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700">
                                  <ShieldCheck className="size-3.5" />
                                  Владелец клиники
                                </span>
                              ) : member.roleName ? (
                                <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-800">
                                  {member.roleName}
                                </span>
                              ) : (
                                <span className="inline-flex items-center rounded-md bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">
                                  Роль не назначена
                                </span>
                              )}
                            </td>
                            <td className="px-5 py-3.5 text-right">
                              {isOwner ? (
                                <span className="text-[11px] text-muted-foreground italic">Защищено ядром Heew</span>
                              ) : (
                                <div className="inline-block w-64 text-left">
                                  <select
                                    value={String(member.roleId || "")}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      if (val) void assignRole(member.id, val);
                                    }}
                                    className="w-full rounded-md border border-input bg-background px-3 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring shadow-sm"
                                  >
                                    <option value="" disabled>
                                      Выберите роль сотрудника…
                                    </option>
                                    {data.roles
                                      .filter((r) => r.code !== "owner")
                                      .map((r) => (
                                        <option key={r.id} value={String(r.id)}>
                                          {r.name} ({r.permissions.length} прав)
                                        </option>
                                      ))}
                                  </select>
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Tab 3: Access Matrix & Simulator */}
        <TabsContent value="matrix" className="space-y-6">
          {/* Role selector for matrix */}
          <Card className="rounded-xl border shadow-sm">
            <CardHeader className="border-b bg-muted/20 pb-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle className="text-base font-bold">Клинический аудит доступа по контурам CRM</CardTitle>
                  <CardDescription className="text-xs">
                    Выберите профиль роли, чтобы проверить реальный уровень полномочий в основных разделах клиники.
                  </CardDescription>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-muted-foreground">Профиль:</span>
                  <select
                    value={String(simRoleId || "")}
                    onChange={(e) => {
                      const id = Number(e.target.value);
                      setSimRoleId(id);
                      setSimulation(null);
                    }}
                    className="h-8 rounded-md border border-input bg-background px-3 text-xs font-medium text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                  >
                    {data.roles.map((r) => (
                      <option key={r.id} value={String(r.id)}>
                        {r.name} ({r.permissions.length} прав)
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </CardHeader>
            <CardContent className="pt-6">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {clinicalAreas.map((area) => {
                  const Icon = area.icon;
                  const activePerms = area.permKeys.filter((k) => simPermSet.has(k)).length;
                  const totalPerms = area.permKeys.length;
                  const hasCritical = simPermSet.has(area.criticalPerm);
                  const isFull = activePerms === totalPerms;
                  const isNone = activePerms === 0;

                  return (
                    <div key={area.title} className="rounded-xl border bg-card p-4 space-y-3 shadow-xs">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <div className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                            <Icon className="size-4" />
                          </div>
                          <span className="text-xs font-bold">{area.title}</span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between">
                        <span className="text-[11px] text-muted-foreground">
                          {activePerms} из {totalPerms} прав
                        </span>
                        {isFull ? (
                          <span className="inline-flex items-center rounded-md bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                            Полный доступ
                          </span>
                        ) : isNone ? (
                          <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                            Нет доступа
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-md bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700">
                            Ограниченный
                          </span>
                        )}
                      </div>

                      <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                        <div
                          className={cn("h-full transition-all", isFull ? "bg-emerald-500" : isNone ? "bg-slate-300" : "bg-blue-500")}
                          style={{ width: `${(activePerms / totalPerms) * 100}%` }}
                        />
                      </div>

                      <div className="text-[11px] text-muted-foreground">
                        Ключевое действие:{" "}
                        <span className={cn("font-medium", hasCritical ? "text-emerald-700" : "text-slate-500")}>
                          {hasCritical ? "Разрешено" : "Запрещено"}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>

          {/* Object & Field Level Simulator */}
          <Card className="rounded-xl border shadow-sm">
            <CardHeader className="border-b bg-muted/20 pb-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle className="text-base font-bold">Симулятор пользовательских объектов и полей</CardTitle>
                  <CardDescription className="text-xs">
                    Проверка видимости полей, маскирования конфиденциальных данных и политик доступа уровня записей.
                  </CardDescription>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => simTargetRole && void loadSimulation(simTargetRole.id)}
                  disabled={simulationLoading}
                >
                  {simulationLoading && <Loader2 className="mr-2 size-4 animate-spin" />}
                  <Eye className="mr-1.5 size-4" />
                  Проверить объекты для «{simTargetRole.name}»
                </Button>
              </div>
            </CardHeader>
            <CardContent className="pt-6">
              {simulation ? (
                <div className="space-y-4">
                  {simulation.items.length === 0 ? (
                    <div className="rounded-xl border border-dashed p-8 text-center text-xs text-muted-foreground">
                      В клинике пока не созданы пользовательские объекты (Custom Objects).
                    </div>
                  ) : (
                    <div className="grid gap-4 md:grid-cols-2">
                      {simulation.items.map((item) => (
                        <div key={item.object.id} className="rounded-xl border p-4 space-y-3 bg-card shadow-xs">
                          <div className="flex items-center justify-between">
                            <div>
                              <div className="font-bold text-sm">{item.object.pluralLabel}</div>
                              <div className="font-mono text-[11px] text-muted-foreground">
                                {item.object.code} · Источник: {String(item.permissions.source)}
                              </div>
                            </div>
                            <span
                              className={cn(
                                "inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold",
                                item.permissions.view
                                  ? "bg-emerald-50 text-emerald-700"
                                  : "bg-rose-50 text-rose-700",
                              )}
                            >
                              {item.permissions.view ? "Видит объект" : "Нет доступа"}
                            </span>
                          </div>

                          <div className="flex flex-wrap gap-1">
                            {Object.entries(item.permissions)
                              .filter(([key]) => !["source", "roleId", "manage"].includes(key))
                              .map(([key, value]) => (
                                <span
                                  key={key}
                                  className={cn(
                                    "rounded px-1.5 py-0.5 text-[10px] font-mono",
                                    value ? "bg-primary/10 text-primary font-semibold" : "bg-muted text-muted-foreground",
                                  )}
                                >
                                  {key}
                                </span>
                              ))}
                          </div>

                          <div className="text-xs text-muted-foreground">
                            Доступно полей:{" "}
                            <span className="font-semibold text-foreground">
                              {item.fields.filter((f) => f.access !== "none").length} из {item.fields.length}
                            </span>
                            {item.fields.some((f) => f.masked) && (
                              <span className="ml-1 text-amber-700">
                                · маскировано: {item.fields.filter((f) => f.masked).length}
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed p-8 text-center text-xs text-muted-foreground">
                  Нажмите «Проверить объекты для «{simTargetRole.name}»», чтобы выполнить симуляцию безопасности.
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Create / Duplicate Role Modal */}
      <Dialog open={createDialogOpen} onOpenChange={setCreateDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {templateRoleId !== "none" ? "Создание роли на основе шаблона" : "Новый профиль роли"}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Задайте название роли и скопируйте базовый набор прав из готового шаблона клиники.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Базовый шаблон полномочий</Label>
              <select
                value={templateRoleId}
                onChange={(e) => setTemplateRoleId(e.target.value)}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
              >
                <option value="none">Пустой профиль (0 прав)</option>
                {data.roles.map((r) => (
                  <option key={r.id} value={String(r.id)}>
                    Копировать из «{r.name}» ({r.permissions.length} прав)
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="new-role-name" className="text-xs font-semibold">
                Название новой роли
              </Label>
              <Input
                id="new-role-name"
                placeholder="Например, Старший администратор или Ночной врач"
                value={newRoleName}
                onChange={(e) => setNewRoleName(e.target.value)}
              />
              {data.roles.some((r) => r.name.toLowerCase() === newRoleName.trim().toLowerCase()) && (
                <p className="text-[11px] font-medium text-amber-600">
                  Роль с таким названием уже существует в этой клинике.
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="new-role-desc" className="text-xs font-semibold">
                Описание роли
              </Label>
              <Textarea
                id="new-role-desc"
                rows={2}
                placeholder="Для каких сотрудников и задач предназначена эта роль…"
                value={newRoleDesc}
                onChange={(e) => setNewRoleDesc(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateDialogOpen(false)}>
              Отмена
            </Button>
            <Button
              disabled={
                isCreatingRole ||
                !newRoleName.trim() ||
                data.roles.some((r) => r.name.toLowerCase() === newRoleName.trim().toLowerCase())
              }
              onClick={() => void handleCreateRole()}
            >
              {isCreatingRole && <Loader2 className="mr-2 size-4 animate-spin" />}
              Создать роль
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Archive Role Alert Dialog */}
      <AlertDialog open={Boolean(archivingRole)} onOpenChange={(open) => !open && setArchivingRole(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Архивировать роль «{archivingRole?.name}»?</AlertDialogTitle>
            <AlertDialogDescription className="text-xs">
              Роль будет архивирована. Перед архивацией убедитесь, что ни один сотрудник или интеграционный аккаунт не используют эту роль.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => void archiveRole()}
              disabled={isSaving}
            >
              {isSaving && <Loader2 className="mr-2 size-4 animate-spin" />}
              Архивировать
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
