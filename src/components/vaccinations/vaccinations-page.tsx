import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  Loader2,
  Plus,
  RefreshCw,
  Syringe,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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
import { formatClinicDate, formatClinicDateTime } from "@/lib/clinic-time";
import { useAuth } from "@/context/auth-context";
async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const r = await fetch(url, { credentials: "same-origin", ...options }),
    d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || "Ошибка");
  return d;
}
const post = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});
const statusTone: Record<string, string> = {
  active: "bg-emerald-50 text-emerald-700",
  cancelled: "bg-muted text-muted-foreground",
};
function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-xs font-medium",
        statusTone[status] || "bg-muted text-muted-foreground",
      )}
    >
      {status === "cancelled" ? "Отменена" : "Активна"}
    </span>
  );
}
function ScopeButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      className={cn(
        "whitespace-nowrap rounded-md px-3 py-1.5 text-sm",
        active
          ? "bg-background font-medium shadow-sm"
          : "text-muted-foreground hover:text-foreground",
      )}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
const today = () => new Date().toISOString().slice(0, 10);
export function VaccinationsPage({navigate}:{navigate?:(path:string)=>void}) {
  const { user } = useAuth();
  const canManage = user?.permissions.includes("vaccinations.manage");
  const [items, setItems] = useState<any[]>([]),
    [options, setOptions] = useState<any>({
      vaccines: [],
      pets: [],
      doctors: [],
      warehouses: [],
      services: [],
    }),
    [reminders, setReminders] = useState<any[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [scope, setScope] = useState("all"),
    [open, setOpen] = useState(false),
    [catalogOpen, setCatalogOpen] = useState(false),
    [cancelling, setCancelling] = useState<any | null>(null);
  const [cancellationReason, setCancellationReason] = useState("");
  const [form, setForm] = useState({
    vaccineId: 0,
    petId: 0,
    doctorId: 0,
    administeredAt: new Date().toISOString().slice(0, 16),
    batchNumber: "",
    expiresAt: "",
    dose: "",
    administrationRoute: "подкожно",
    scheme: "",
    nextDueAt: "",
    contraindications: "",
    reactions: "",
    notes: "",
    warehouseId: "",
  });
  const [vaccine, setVaccine] = useState({
    name: "",
    manufacturer: "",
    species: "",
    disease: "",
    defaultScheme: "",
    defaultIntervalDays: 365,
    serviceId: 0,
  });
  const load = useCallback(async () => {
    try {
      setError("");
      const [a, b, c] = await Promise.all([
        api<any>("/api/vaccinations"),
        api<any>("/api/vaccinations/options"),
        api<any>("/api/vaccination-reminders"),
      ]);
      setItems(a.items);
      setOptions(b);
      setReminders(c.items);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось загрузить вакцинации");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load().catch(() => {});
  }, [load]);
  const visibleItems = useMemo(() => {
    if (scope === "active") return items.filter((item) => item.status !== "cancelled");
    if (scope === "cancelled") return items.filter((item) => item.status === "cancelled");
    return items;
  }, [items, scope]);
  const activeCount = items.filter((item) => item.status !== "cancelled").length;
  const cancelledCount = items.length - activeCount;
  const plannedReminders = useMemo(
    () =>
      reminders
        .filter((item) => item.status === "planned")
        .sort((a, b) => a.remindAt.localeCompare(b.remindAt))
        .slice(0, 20),
    [reminders],
  );
  const save = async () => {
    try {
      await api(
        "/api/vaccinations",
        post({
          ...form,
          administeredAt: new Date(form.administeredAt).toISOString(),
        }),
      );
      setOpen(false);
      await load();
      toast.success("Вакцинация записана");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Ошибка");
    }
  };
  const saveVaccine = async () => {
    try {
      await api("/api/vaccines", post(vaccine));
      setCatalogOpen(false);
      await load();
      toast.success("Вакцина добавлена");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Ошибка");
    }
  };
  const cancelVaccination = async () => {
    if (!cancelling || !cancellationReason.trim()) return;
    try {
      await api(
        `/api/vaccinations/${cancelling.id}/cancel`,
        post({ reason: cancellationReason }),
      );
      setCancelling(null);
      setCancellationReason("");
      await load();
      toast.success("Вакцинация отменена, складское списание сторнировано");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Ошибка отмены");
    }
  };
  if (loading)
    return (
      <div className="flex min-h-72 items-center justify-center">
        <Loader2 className="animate-spin" />
      </div>
    );
  if (error)
    return (
      <Card className="border-destructive/40">
        <CardContent className="flex min-h-40 flex-col items-center justify-center gap-3 text-sm text-destructive">
          <p>{error}</p>
          <Button variant="outline" onClick={() => void load()}>
            Повторить
          </Button>
        </CardContent>
      </Card>
    );
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Вакцинации</h1>
          <p className="text-sm text-muted-foreground">
            Журнал введений и будущие напоминания.
          </p>
        </div>
        {canManage && (
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setCatalogOpen(true)}>
              Справочник вакцин
            </Button>
            <Button onClick={() => {
              setForm((current) => ({
                ...current,
                warehouseId: current.warehouseId || options.warehouses[0]?.id || "",
              }));
              setOpen(true);
            }}>
              <Plus />
              Добавить вакцинацию
            </Button>
          </div>
        )}
      </div>
      <div className="space-y-2 rounded-xl border bg-card p-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <div className="no-scrollbar flex max-w-full overflow-x-auto rounded-lg bg-muted p-1">
            <ScopeButton active={scope === "all"} onClick={() => setScope("all")}>
              Все{items.length ? ` · ${items.length}` : ""}
            </ScopeButton>
            <ScopeButton active={scope === "active"} onClick={() => setScope("active")}>
              Активные{activeCount ? ` · ${activeCount}` : ""}
            </ScopeButton>
            <ScopeButton active={scope === "cancelled"} onClick={() => setScope("cancelled")}>
              Отменённые{cancelledCount ? ` · ${cancelledCount}` : ""}
            </ScopeButton>
          </div>
          <div className="ml-auto">
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => void load()}
              aria-label="Обновить"
              title="Обновить"
            >
              <RefreshCw />
            </Button>
          </div>
        </div>
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0">
          <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
            <div className="flex items-center justify-between border-b px-4 py-2.5">
              <h2 className="flex items-center gap-2 text-sm font-semibold">
                <Syringe className="size-4 text-muted-foreground" />
                Журнал вакцинаций
              </h2>
              <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                {visibleItems.length}
              </span>
            </div>
            <div className="hidden border-b bg-muted/30 px-4 py-2 text-xs font-medium text-muted-foreground md:grid md:grid-cols-[150px_minmax(0,1fr)_minmax(0,1.1fr)_170px] md:gap-3">
              <span>Дата</span>
              <span>Питомец</span>
              <span>Вакцина</span>
              <span>Врач и следующая</span>
            </div>
            <div className="divide-y">
              {visibleItems.map((item) => {
                const overdue =
                  item.status !== "cancelled" &&
                  Boolean(item.nextDueAt) &&
                  String(item.nextDueAt).slice(0, 10) < today();
                return (
                  <div
                    key={item.id}
                    className={cn(
                      "group relative px-4 py-3.5 transition-colors hover:bg-muted/35",
                      overdue &&
                        "before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-amber-500",
                    )}
                  >
                    <div className="flex items-start gap-3">
                      <div className="min-w-0 flex-1 grid gap-2 md:grid-cols-[150px_minmax(0,1fr)_minmax(0,1.1fr)_170px] md:gap-3">
                        <div>
                          <div className="text-sm font-medium">
                            {formatClinicDateTime(item.administeredAt)}
                          </div>
                          <div className="mt-1">
                            <StatusBadge status={item.status} />
                          </div>
                          {item.status === "cancelled" && (
                            <div className="mt-1 text-xs text-destructive">
                              Отменена
                              {item.cancelledAt
                                ? ` · ${formatClinicDateTime(item.cancelledAt)}`
                                : ""}
                            </div>
                          )}
                        </div>
                        <button
                          onClick={() => navigate?.(`/pets/${item.petId}`)}
                          className="min-w-0 text-left"
                        >
                          <div className="truncate font-medium group-hover:underline">
                            {item.petName}
                          </div>
                          <div className="truncate text-xs text-muted-foreground">
                            {item.clientName}
                          </div>
                        </button>
                        <div className="min-w-0">
                          <div className="truncate font-medium">
                            {item.vaccineName}
                          </div>
                          <div className="truncate text-xs text-muted-foreground">
                            {item.manufacturer}
                            {item.batchNumber
                              ? ` · серия ${item.batchNumber}`
                              : ""}
                          </div>
                        </div>
                        <div className="min-w-0">
                          <div className="truncate text-sm">
                            {item.doctorName || "Врач не указан"}
                          </div>
                          {item.nextDueAt && item.status !== "cancelled" && (
                            <div
                              className={cn(
                                "mt-1 flex items-center gap-1 text-xs",
                                overdue
                                  ? "font-medium text-amber-700"
                                  : "text-muted-foreground",
                              )}
                            >
                              {overdue && <AlertTriangle className="size-3 shrink-0" />}
                              <span className="truncate">
                                {overdue
                                  ? `Просрочена · ${formatClinicDate(item.nextDueAt)}`
                                  : `Следующая · ${formatClinicDate(item.nextDueAt)}`}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                      {canManage && item.status !== "cancelled" && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-8 shrink-0 px-2 text-xs text-destructive"
                          onClick={() => {
                            setCancelling(item);
                            setCancellationReason("");
                          }}
                        >
                          Отменить
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
              {!visibleItems.length && (
                <div className="p-8 text-center text-sm text-muted-foreground">
                  {items.length
                    ? scope === "cancelled"
                      ? "Отменённых вакцинаций нет"
                      : "Активных вакцинаций нет"
                    : "Вакцинаций пока нет"}
                </div>
              )}
            </div>
          </div>
        </div>
        <div className="h-fit overflow-hidden rounded-xl border bg-card shadow-sm">
          <div className="flex items-center justify-between border-b px-4 py-2.5">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <CalendarClock className="size-4 text-muted-foreground" />
              Будущие напоминания
            </h2>
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
              {plannedReminders.length}
            </span>
          </div>
          <div className="divide-y">
            {plannedReminders.map((item) => {
              const overdue = String(item.remindAt).slice(0, 10) < today();
              const isToday = String(item.remindAt).slice(0, 10) === today();
              return (
                <div
                  key={item.id}
                  className={cn("px-4 py-3", overdue && "bg-rose-50/50")}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">
                        {item.petName}
                      </div>
                      <div className="truncate text-xs text-muted-foreground">
                        {item.vaccineName}
                      </div>
                    </div>
                    <span
                      className={cn(
                        "shrink-0 text-xs",
                        overdue
                          ? "font-medium text-rose-700"
                          : isToday
                            ? "font-medium text-amber-700"
                            : "text-muted-foreground",
                      )}
                    >
                      {formatClinicDate(item.remindAt)}
                    </span>
                  </div>
                  {overdue && (
                    <div className="mt-1 flex items-center gap-1 text-xs font-medium text-rose-700">
                      <AlertTriangle className="size-3" />
                      Просрочено
                    </div>
                  )}
                </div>
              );
            })}
            {!plannedReminders.length && (
              <div className="p-8 text-center text-sm text-muted-foreground">
                Напоминаний пока нет
              </div>
            )}
          </div>
        </div>
      </div>
      <Dialog open={catalogOpen} onOpenChange={setCatalogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Новая вакцина</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <F l="Название">
              <Input
                value={vaccine.name}
                onChange={(e) =>
                  setVaccine({ ...vaccine, name: e.target.value })
                }
              />
            </F>
            <F l="Производитель">
              <Input
                value={vaccine.manufacturer}
                onChange={(e) =>
                  setVaccine({ ...vaccine, manufacturer: e.target.value })
                }
              />
            </F>
            <F l="Для каких животных">
              <Input
                value={vaccine.species}
                onChange={(e) =>
                  setVaccine({ ...vaccine, species: e.target.value })
                }
              />
            </F>
            <F l="От каких заболеваний">
              <Input
                value={vaccine.disease}
                onChange={(e) =>
                  setVaccine({ ...vaccine, disease: e.target.value })
                }
              />
            </F>
            <F l="Схема">
              <Input
                value={vaccine.defaultScheme}
                onChange={(e) =>
                  setVaccine({ ...vaccine, defaultScheme: e.target.value })
                }
              />
            </F>
            <F l="Повтор через, дней">
              <Input
                type="number"
                value={vaccine.defaultIntervalDays}
                onChange={(e) =>
                  setVaccine({
                    ...vaccine,
                    defaultIntervalDays: Number(e.target.value),
                  })
                }
              />
            </F>
            {options.services.length > 0 && (
              <Pick
                label="Услуга для нормы расхода"
                value={vaccine.serviceId}
                items={options.services}
                set={(value) => setVaccine({ ...vaccine, serviceId: value })}
              />
            )}
          </div>
          <DialogFooter>
            <Button onClick={saveVaccine} disabled={!vaccine.name}>
              Сохранить
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Новая вакцинация</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <Pick
              label="Вакцина"
              value={form.vaccineId}
              items={options.vaccines}
              set={(v) => setForm({ ...form, vaccineId: v })}
            />
            <Pick
              label="Питомец"
              value={form.petId}
              items={options.pets.map((p: any) => ({
                id: p.id,
                name: `${p.alias} · ${p.clientName}`,
              }))}
              set={(v) => setForm({ ...form, petId: v })}
            />
            <Pick
              label="Врач"
              value={form.doctorId}
              items={options.doctors}
              set={(v) => setForm({ ...form, doctorId: v })}
            />
            {options.warehouses.length > 0 && (
              <F l="Склад списания">
                <Select
                  value={form.warehouseId}
                  onValueChange={(value) => setForm({ ...form, warehouseId: value || "" })}
                >
                  <SelectTrigger aria-label="Склад списания">
                    <SelectValue placeholder="Выберите склад" />
                  </SelectTrigger>
                  <SelectContent>
                    {options.warehouses.map((warehouse: any) => (
                      <SelectItem key={warehouse.id} value={warehouse.id}>{warehouse.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </F>
            )}
            <F l="Дата и время">
              <Input
                type="datetime-local"
                value={form.administeredAt}
                onChange={(e) =>
                  setForm({ ...form, administeredAt: e.target.value })
                }
              />
            </F>
            <F l="Серия">
              <Input
                value={form.batchNumber}
                onChange={(e) =>
                  setForm({ ...form, batchNumber: e.target.value })
                }
              />
            </F>
            <F l="Срок годности">
              <Input
                type="date"
                value={form.expiresAt}
                onChange={(e) =>
                  setForm({ ...form, expiresAt: e.target.value })
                }
              />
            </F>
            <F l="Доза">
              <Input
                value={form.dose}
                onChange={(e) => setForm({ ...form, dose: e.target.value })}
              />
            </F>
            <F l="Способ введения">
              <Input
                value={form.administrationRoute}
                onChange={(e) =>
                  setForm({ ...form, administrationRoute: e.target.value })
                }
              />
            </F>
            <F l="Следующая дата">
              <Input
                type="date"
                value={form.nextDueAt}
                onChange={(e) =>
                  setForm({ ...form, nextDueAt: e.target.value })
                }
              />
            </F>
            <F l="Схема">
              <Input
                value={form.scheme}
                onChange={(e) => setForm({ ...form, scheme: e.target.value })}
              />
            </F>
            <F l="Противопоказания" c="sm:col-span-2">
              <Textarea
                value={form.contraindications}
                onChange={(e) =>
                  setForm({ ...form, contraindications: e.target.value })
                }
              />
            </F>
            <F l="Реакции" c="sm:col-span-2">
              <Textarea
                value={form.reactions}
                onChange={(e) =>
                  setForm({ ...form, reactions: e.target.value })
                }
              />
            </F>
          </div>
          <DialogFooter>
            <Button
              onClick={save}
              disabled={!form.vaccineId || !form.petId || !form.doctorId}
            >
              <Syringe />
              Сохранить вакцинацию
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={Boolean(cancelling)} onOpenChange={(value) => !value && setCancelling(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Отменить вакцинацию?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Запись останется в истории. Если материалы были списаны по норме, система создаст компенсирующие складские движения.
          </p>
          <F l="Причина отмены">
            <Textarea
              value={cancellationReason}
              onChange={(event) => setCancellationReason(event.target.value)}
              placeholder="Почему запись и расход материалов отменяются"
            />
          </F>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCancelling(null)}>Назад</Button>
            <Button
              variant="destructive"
              disabled={!cancellationReason.trim()}
              onClick={() => void cancelVaccination()}
            >
              Отменить и сторнировать
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
function F({
  l,
  c,
  children,
}: {
  l: string;
  c?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={c}>
      <Label className="mb-2 block">{l}</Label>
      {children}
    </div>
  );
}
function Pick({
  label,
  value,
  items,
  set,
}: {
  label: string;
  value: number;
  items: any[];
  set: (v: number) => void;
}) {
  const item = items.find((i) => i.id === value);
  return (
    <F l={label}>
      <Select
        value={value ? String(value) : ""}
        onValueChange={(v) => set(Number(v))}
      >
        <SelectTrigger>
          <SelectValue placeholder="Выберите">{item?.name}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {items.map((i) => (
            <SelectItem key={i.id} value={String(i.id)}>
              {i.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </F>
  );
}