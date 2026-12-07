import { useCallback, useEffect, useMemo, useState } from "react";
import { Archive, CalendarClock, Loader2, Pencil, Plus, RotateCcw, Search, Trash2 } from "lucide-react";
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
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  SETTINGS_BTN_PRIMARY,
  SETTINGS_BTN_SECONDARY,
  SettingsPageHeader,
  SettingsPanel,
  SettingsStatusDot,
} from "@/components/settings/settings-ui";
import { cn } from "@/lib/utils";

type ResourceStatus = "available" | "unavailable" | "maintenance";

interface Resource {
  id: number;
  branchId: number;
  name: string;
  resourceType: string;
  description: string;
  capacity: number;
  status: "active" | "archived";
  operationalStatus: ResourceStatus;
  sortOrder: number;
}

interface Branch {
  id: number;
  name: string;
}

interface Interval {
  id: number;
  resourceId: number;
  startsAt: string;
  endsAt: string;
  intervalType: ResourceStatus;
  note: string;
}

type Form = Omit<Resource, "id" | "status">;

const TYPES: Record<string, string> = {
  room: "Кабинет",
  operating_room: "Операционная",
  ultrasound: "УЗИ",
  xray: "Рентген",
  laboratory: "Лаборатория",
  equipment: "Оборудование",
  other: "Другое",
};

const STATUSES: Record<ResourceStatus, string> = {
  available: "Доступен",
  unavailable: "Недоступен",
  maintenance: "Обслуживание",
};

const blank = (branchId = 0): Form => ({
  branchId,
  name: "",
  resourceType: "room",
  description: "",
  capacity: 1,
  operationalStatus: "available",
  sortOrder: 0,
});

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", ...options });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Ошибка запроса");
  return data;
}

export function ResourcesPage() {
  const [items, setItems] = useState<Resource[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Resource | null>(null);
  const [form, setForm] = useState<Form>(blank());
  const [saving, setSaving] = useState(false);
  const [archivingResource, setArchivingResource] = useState<Resource | null>(null);
  const [scheduleFor, setScheduleFor] = useState<Resource | null>(null);
  const [intervals, setIntervals] = useState<Interval[]>([]);
  const [interval, setInterval] = useState({
    startsAt: "",
    endsAt: "",
    intervalType: "maintenance" as ResourceStatus,
    note: "",
  });
  const [query, setQuery] = useState("");
  const [branchFilter, setBranchFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<"active" | "archived" | "all">("active");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [resources, branchData] = await Promise.all([
        api<{ items: Resource[] }>("/api/resources?includeArchived=true"),
        api<{ items: Branch[] }>("/api/branches"),
      ]);
      setItems(resources.items);
      setBranches(branchData.items || []);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Не удалось загрузить ресурсы",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter !== "all" && item.status !== statusFilter) return false;
      if (branchFilter && String(item.branchId) !== branchFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        (TYPES[item.resourceType] || item.resourceType).toLowerCase().includes(q)
      );
    });
  }, [items, query, branchFilter, statusFilter]);

  const start = (item?: Resource) => {
    setEditing(item || null);
    setForm(
      item
        ? {
            branchId: item.branchId,
            name: item.name,
            resourceType: item.resourceType,
            description: item.description,
            capacity: item.capacity,
            operationalStatus: item.operationalStatus,
            sortOrder: item.sortOrder,
          }
        : blank(branches[0]?.id),
    );
    setOpen(true);
  };

  const save = async () => {
    setSaving(true);
    try {
      await api(editing ? `/api/resources/${editing.id}` : "/api/resources", {
        method: editing ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      toast.success(editing ? "Ресурс обновлён" : "Ресурс создан");
      setOpen(false);
      await load();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Не удалось сохранить ресурс",
      );
    } finally {
      setSaving(false);
    }
  };

  const archive = async (item: Resource) => {
    try {
      await api(`/api/resources/${item.id}`, { method: "DELETE" });
      toast.success("Ресурс перемещён в архив");
      setArchivingResource(null);
      await load();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Не удалось архивировать ресурс",
      );
    }
  };

  const restore = async (item: Resource) => {
    try {
      await api(`/api/resources/${item.id}/restore`, { method: "POST" });
      toast.success("Ресурс восстановлен");
      await load();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Не удалось восстановить ресурс",
      );
    }
  };

  const openSchedule = async (item: Resource) => {
    setScheduleFor(item);
    setIntervals([]);
    const from = new Date();
    from.setMonth(from.getMonth() - 1);
    const to = new Date();
    to.setFullYear(to.getFullYear() + 1);
    try {
      const data = await api<{ items: Interval[] }>(
        `/api/resource-schedules?resourceId=${item.id}&from=${from.toISOString()}&to=${to.toISOString()}`,
      );
      setIntervals(data.items);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Не удалось загрузить интервалы",
      );
    }
  };

  const addInterval = async () => {
    if (!scheduleFor) return;
    if (!interval.startsAt || !interval.endsAt) {
      toast.error("Укажите начало и окончание интервала");
      return;
    }
    if (new Date(interval.endsAt) <= new Date(interval.startsAt)) {
      toast.error("Окончание интервала должно быть позже начала");
      return;
    }
    try {
      await api("/api/resource-schedules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...interval, resourceId: scheduleFor.id }),
      });
      setInterval({
        startsAt: "",
        endsAt: "",
        intervalType: "maintenance",
        note: "",
      });
      toast.success("Интервал добавлен");
      await openSchedule(scheduleFor);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Не удалось добавить интервал",
      );
    }
  };

  const removeInterval = async (id: number) => {
    if (!scheduleFor) return;
    try {
      await api(`/api/resource-schedules/${id}`, { method: "DELETE" });
      toast.success("Интервал удалён");
      await openSchedule(scheduleFor);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Не удалось удалить интервал",
      );
    }
  };

  const branchOptions = useMemo(
    () => branches.map((b) => ({ value: String(b.id), label: b.name })),
    [branches],
  );
  const typeOptions = useMemo(
    () => Object.entries(TYPES).map(([value, label]) => ({ value, label })),
    [],
  );
  const statusOptions = useMemo(
    () => Object.entries(STATUSES).map(([value, label]) => ({ value, label })),
    [],
  );

  return (
    <div className="min-w-0 space-y-5">
      <SettingsPageHeader
        title="Кабинеты и ресурсы"
        description="Кабинеты, операционные, диагностическое оборудование и периоды обслуживания по филиалам."
        actions={
          <button type="button" className={SETTINGS_BTN_PRIMARY} onClick={() => start()}>
            <Plus className="size-4" />
            Добавить ресурс
          </button>
        }
      />

      <SettingsPanel contentClassName="p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EEF0F3] bg-[#FAFBFB] px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-[#868C98]" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Поиск кабинета или типа…"
                className="h-8 border-[#E4E7EC] bg-white pl-8 text-[13px]"
              />
            </div>
            {branches.length > 1 && (
              <div className="w-48">
                <CustomSelect
                  size="sm"
                  value={branchFilter}
                  onChange={setBranchFilter}
                  placeholder="Все филиалы"
                  options={branchOptions}
                  ariaLabel="Фильтр по филиалу"
                />
              </div>
            )}
          </div>
          <div className="inline-flex rounded-lg bg-[#ECEEF2] p-0.5">
            {(
              [
                ["active", "Активные"],
                ["archived", "Архив"],
                ["all", "Все"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={cn(
                  "rounded-md px-2.5 py-1 text-[12px] font-medium transition-colors",
                  statusFilter === key
                    ? "bg-white text-[#111318]"
                    : "text-[#525866] hover:text-[#111318]",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="flex h-40 items-center justify-center gap-2 text-[13px] text-[#525866]">
            <Loader2 className="size-4 animate-spin" />
            Загрузка ресурсов…
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 px-6 py-12 text-center">
            <p className="text-[13px] text-[#525866]">
              {items.length === 0
                ? "Кабинетов и ресурсов пока нет."
                : "По текущему фильтру ресурсов не найдено."}
            </p>
            {items.length === 0 && (
              <button type="button" className={SETTINGS_BTN_SECONDARY} onClick={() => start()}>
                <Plus className="size-4" />
                Добавить первый ресурс
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-[#EEF0F3]">
            {filteredItems.map((item) => (
              <div
                key={item.id}
                className="grid items-center gap-3 px-5 py-3.5 transition-colors hover:bg-[#FAFBFB] md:grid-cols-[minmax(0,1fr)_140px_130px_auto]"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[13px] font-medium text-[#111318]">
                      {item.name}
                    </span>
                    {item.status === "archived" && (
                      <SettingsStatusDot tone="neutral" label="Архив" />
                    )}
                  </div>
                  <p className="mt-0.5 text-[12px] text-[#525866]">
                    {branches.find((b) => b.id === item.branchId)?.name} ·{" "}
                    {TYPES[item.resourceType] || item.resourceType}
                    {item.capacity > 1 ? ` · вместимость ${item.capacity}` : ""}
                  </p>
                </div>
                <div>
                  <SettingsStatusDot
                    tone={
                      item.operationalStatus === "available"
                        ? "active"
                        : item.operationalStatus === "unavailable"
                          ? "risk"
                          : "neutral"
                    }
                    label={STATUSES[item.operationalStatus]}
                  />
                </div>
                <div>
                  <button
                    type="button"
                    className={SETTINGS_BTN_SECONDARY}
                    onClick={() => void openSchedule(item)}
                  >
                    <CalendarClock className="size-3.5" />
                    Расписание
                  </button>
                </div>
                <div className="flex justify-end gap-1">
                  <button
                    type="button"
                    className={SETTINGS_BTN_SECONDARY}
                    aria-label={`Редактировать ${item.name}`}
                    onClick={() => start(item)}
                  >
                    <Pencil className="size-3.5" />
                  </button>
                  {item.status === "active" ? (
                    <button
                      type="button"
                      className={SETTINGS_BTN_SECONDARY}
                      aria-label={`Архивировать ${item.name}`}
                      onClick={() => setArchivingResource(item)}
                    >
                      <Archive className="size-3.5" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      className={SETTINGS_BTN_SECONDARY}
                      aria-label={`Восстановить ${item.name}`}
                      onClick={() => void restore(item)}
                    >
                      <RotateCcw className="size-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </SettingsPanel>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editing ? "Редактировать ресурс" : "Новый ресурс"}
            </DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Название">
              <Input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </Field>
            <Field label="Филиал">
              <CustomSelect
                value={String(form.branchId || "")}
                onChange={(v) => setForm({ ...form, branchId: Number(v) })}
                options={branchOptions}
                placeholder="Выберите филиал"
                ariaLabel="Филиал ресурса"
              />
            </Field>
            <Field label="Тип">
              <CustomSelect
                value={form.resourceType}
                onChange={(v) => v && setForm({ ...form, resourceType: v })}
                options={typeOptions}
                ariaLabel="Тип ресурса"
              />
            </Field>
            <Field label="Статус">
              <CustomSelect
                value={form.operationalStatus}
                onChange={(v) =>
                  setForm({ ...form, operationalStatus: v as ResourceStatus })
                }
                options={statusOptions}
                ariaLabel="Статус ресурса"
              />
            </Field>
            <Field label="Вместимость">
              <Input
                type="number"
                min={1}
                max={100}
                value={form.capacity}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  setForm({ ...form, capacity: Number.isFinite(n) && n > 0 ? n : 1 });
                }}
              />
            </Field>
            <Field label="Порядок">
              <Input
                type="number"
                value={form.sortOrder}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  setForm({ ...form, sortOrder: Number.isFinite(n) ? n : 0 });
                }}
              />
            </Field>
            <Field label="Описание" className="sm:col-span-2">
              <Textarea
                value={form.description}
                onChange={(e) =>
                  setForm({ ...form, description: e.target.value })
                }
              />
            </Field>
          </div>
          <DialogFooter>
            <button
              type="button"
              className={SETTINGS_BTN_SECONDARY}
              onClick={() => setOpen(false)}
            >
              Отмена
            </button>
            <button
              type="button"
              className={SETTINGS_BTN_PRIMARY}
              onClick={() => void save()}
              disabled={saving || !form.name.trim() || !form.branchId}
            >
              {saving && <Loader2 className="size-3.5 animate-spin" />}
              Сохранить
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(scheduleFor)}
        onOpenChange={(value) => !value && setScheduleFor(null)}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Доступность: {scheduleFor?.name}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Начало">
              <Input
                type="datetime-local"
                value={interval.startsAt}
                onChange={(e) =>
                  setInterval({ ...interval, startsAt: e.target.value })
                }
              />
            </Field>
            <Field label="Окончание">
              <Input
                type="datetime-local"
                value={interval.endsAt}
                onChange={(e) =>
                  setInterval({ ...interval, endsAt: e.target.value })
                }
              />
            </Field>
            <Field label="Тип интервала">
              <CustomSelect
                value={interval.intervalType}
                onChange={(v) =>
                  setInterval({
                    ...interval,
                    intervalType: v as ResourceStatus,
                  })
                }
                options={statusOptions}
                ariaLabel="Тип интервала"
              />
            </Field>
            <Field label="Комментарий">
              <Input
                value={interval.note}
                onChange={(e) =>
                  setInterval({ ...interval, note: e.target.value })
                }
              />
            </Field>
          </div>
          <button
            type="button"
            className={SETTINGS_BTN_PRIMARY}
            onClick={() => void addInterval()}
            disabled={!interval.startsAt || !interval.endsAt}
          >
            Добавить интервал
          </button>
          <div className="max-h-64 divide-y divide-[#EEF0F3] overflow-auto rounded-lg border border-[#E4E7EC]">
            {intervals.length === 0 ? (
              <div className="p-6 text-center text-[13px] text-[#525866]">
                Интервалы недоступности и обслуживания не заданы.
              </div>
            ) : (
              intervals.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between p-3 text-[13px]"
                >
                  <div>
                    <div className="font-medium text-[#111318]">
                      {STATUSES[item.intervalType]}
                    </div>
                    <div className="text-[12px] tabular-nums text-[#525866]">
                      {new Date(item.startsAt).toLocaleString("ru-RU")} —{" "}
                      {new Date(item.endsAt).toLocaleString("ru-RU")}
                      {item.note ? ` · ${item.note}` : ""}
                    </div>
                  </div>
                  <button
                    type="button"
                    className={SETTINGS_BTN_SECONDARY}
                    aria-label="Удалить интервал"
                    onClick={() => void removeInterval(item.id)}
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(archivingResource)}
        onOpenChange={(isOpen) => !isOpen && setArchivingResource(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Архивировать ресурс?</AlertDialogTitle>
            <AlertDialogDescription>
              Ресурс «{archivingResource?.name}» останется в истории прошлых приёмов, но не будет предлагаться для новых записей. Его можно восстановить позже.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => archivingResource && void archive(archivingResource)}
            >
              Архивировать
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function Field({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={className}>
      <Label className="mb-1.5 block text-[12px] font-medium text-[#525866]">
        {label}
      </Label>
      {children}
    </div>
  );
}
