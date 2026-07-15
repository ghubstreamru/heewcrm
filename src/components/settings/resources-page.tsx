import { useCallback, useEffect, useState } from "react";
import { Archive, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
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
import { Textarea } from "@/components/ui/textarea";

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
const types: Record<string, string> = {
  room: "Кабинет",
  operating_room: "Операционная",
  ultrasound: "УЗИ",
  xray: "Рентген",
  laboratory: "Лаборатория",
  equipment: "Оборудование",
  other: "Другое",
};
const statuses: Record<ResourceStatus, string> = {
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
  const [scheduleFor, setScheduleFor] = useState<Resource | null>(null);
  const [intervals, setIntervals] = useState<Interval[]>([]);
  const [interval, setInterval] = useState({
    startsAt: "",
    endsAt: "",
    intervalType: "maintenance" as ResourceStatus,
    note: "",
  });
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
    load();
  }, [load]);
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
      await load();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Не удалось архивировать ресурс",
      );
    }
  };
  const openSchedule = async (item: Resource) => {
    setScheduleFor(item);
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
        error instanceof Error
          ? error.message
          : "Не удалось загрузить интервалы",
      );
    }
  };
  const addInterval = async () => {
    if (!scheduleFor) return;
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
      await openSchedule(scheduleFor);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Не удалось добавить интервал",
      );
    }
  };
  const removeInterval = async (id: number) => {
    if (!scheduleFor) return;
    await api(`/api/resource-schedules/${id}`, { method: "DELETE" });
    await openSchedule(scheduleFor);
  };
  return (
    <div className="space-y-8">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">Кабинеты и ресурсы</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Кабинеты, оборудование, вместимость и периоды обслуживания по
            филиалам.
          </p>
        </div>
        <Button onClick={() => start()}>
          <Plus />
          Добавить ресурс
        </Button>
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Ресурсы клиники</CardTitle>
          <CardDescription>
            Архивные ресурсы остаются в истории приёмов, но не предлагаются для
            новых записей.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex h-40 items-center justify-center">
              <Loader2 className="animate-spin" />
            </div>
          ) : (
            <div className="divide-y divide-border/60 rounded-xl border">
              {items.map((item) => (
                <div
                  key={item.id}
                  className="grid items-center gap-3 p-4 md:grid-cols-[minmax(0,1fr)_160px_130px_auto]"
                >
                  <div>
                    <div className="font-medium">
                      {item.name}
                      {item.status === "archived" && (
                        <span className="ml-2 text-xs text-muted-foreground">
                          Архив
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {branches.find((b) => b.id === item.branchId)?.name} ·{" "}
                      {types[item.resourceType] || item.resourceType}
                      {item.capacity > 1
                        ? ` · вместимость ${item.capacity}`
                        : ""}
                    </div>
                  </div>
                  <div className="text-sm">
                    {statuses[item.operationalStatus]}
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => openSchedule(item)}
                  >
                    Расписание
                  </Button>
                  <div className="flex justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => start(item)}
                    >
                      <Pencil />
                    </Button>
                    {item.status === "active" && (
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => archive(item)}
                      >
                        <Archive />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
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
              <Select
                value={String(form.branchId || "")}
                onValueChange={(v) => setForm({ ...form, branchId: Number(v) })}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Выберите филиал">
                    {branches.find((branch) => branch.id === form.branchId)?.name}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {branches.map((b) => (
                    <SelectItem key={b.id} value={String(b.id)}>
                      {b.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Тип">
              <Select
                value={form.resourceType}
                onValueChange={(v) => v && setForm({ ...form, resourceType: v })}
              >
                <SelectTrigger>
                  <SelectValue>{types[form.resourceType]}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(types).map(([v, label]) => (
                    <SelectItem key={v} value={v}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Статус">
              <Select
                value={form.operationalStatus}
                onValueChange={(v) =>
                  setForm({ ...form, operationalStatus: v as ResourceStatus })
                }
              >
                <SelectTrigger>
                  <SelectValue>{statuses[form.operationalStatus]}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(statuses).map(([v, label]) => (
                    <SelectItem key={v} value={v}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Вместимость">
              <Input
                type="number"
                min={1}
                max={100}
                value={form.capacity}
                onChange={(e) =>
                  setForm({ ...form, capacity: Number(e.target.value) })
                }
              />
            </Field>
            <Field label="Порядок">
              <Input
                type="number"
                value={form.sortOrder}
                onChange={(e) =>
                  setForm({ ...form, sortOrder: Number(e.target.value) })
                }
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
            <Button variant="outline" onClick={() => setOpen(false)}>
              Отмена
            </Button>
            <Button
              onClick={save}
              disabled={saving || !form.name || !form.branchId}
            >
              {saving && <Loader2 className="animate-spin" />}Сохранить
            </Button>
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
            <Field label="Тип">
              <Select
                value={interval.intervalType}
                onValueChange={(v) =>
                  setInterval({
                    ...interval,
                    intervalType: v as ResourceStatus,
                  })
                }
              >
                <SelectTrigger>
                  <SelectValue>{statuses[interval.intervalType]}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(statuses).map(([v, label]) => (
                    <SelectItem key={v} value={v}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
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
          <Button
            onClick={addInterval}
            disabled={!interval.startsAt || !interval.endsAt}
          >
            Добавить интервал
          </Button>
          <div className="max-h-64 divide-y overflow-auto rounded-lg border">
            {intervals.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between p-3 text-sm"
              >
                <div>
                  <div>{statuses[item.intervalType]}</div>
                  <div className="text-xs text-muted-foreground">
                    {new Date(item.startsAt).toLocaleString("ru-RU")} —{" "}
                    {new Date(item.endsAt).toLocaleString("ru-RU")}
                    {item.note ? ` · ${item.note}` : ""}
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => removeInterval(item.id)}
                >
                  <Trash2 />
                </Button>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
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
      <Label className="mb-2 block">{label}</Label>
      {children}
    </div>
  );
}
