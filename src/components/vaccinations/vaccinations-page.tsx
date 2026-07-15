import { useCallback, useEffect, useState } from "react";
import { Plus, Syringe } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import { formatClinicDateTime } from "@/lib/clinic-time";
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
export function VaccinationsPage({navigate}:{navigate?:(path:string)=>void}) {
  const { user } = useAuth();
  const canManage = user?.permissions.includes("vaccinations.manage");
  const [items, setItems] = useState<any[]>([]),
    [options, setOptions] = useState<any>({
      vaccines: [],
      pets: [],
      doctors: [],
    }),
    [reminders, setReminders] = useState<any[]>([]),
    [open, setOpen] = useState(false),
    [catalogOpen, setCatalogOpen] = useState(false);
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
  });
  const [vaccine, setVaccine] = useState({
    name: "",
    manufacturer: "",
    species: "",
    disease: "",
    defaultScheme: "",
    defaultIntervalDays: 365,
  });
  const load = useCallback(async () => {
    const [a, b, c] = await Promise.all([
      api<any>("/api/vaccinations"),
      api<any>("/api/vaccinations/options"),
      api<any>("/api/vaccination-reminders"),
    ]);
    setItems(a.items);
    setOptions(b);
    setReminders(c.items);
  }, []);
  useEffect(() => {
    load().catch((e) => toast.error(e.message));
  }, [load]);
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
  return (
    <div className="space-y-5">
      <div className="flex justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Вакцинации</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Журнал введений и будущие напоминания.
          </p>
        </div>
        {canManage && (
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setCatalogOpen(true)}>
              Справочник вакцин
            </Button>
            <Button onClick={() => setOpen(true)}>
              <Plus />
              Добавить вакцинацию
            </Button>
          </div>
        )}
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Журнал вакцинаций</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y">
              {items.map((item) => (
                <button
                  key={item.id}
                  onClick={()=>navigate?.(`/pets/${item.petId}`)}
                  className="grid w-full gap-2 p-4 text-left hover:bg-muted/40 md:grid-cols-[150px_1fr_1fr_180px]"
                >
                  <span>{formatClinicDateTime(item.administeredAt)}</span>
                  <span>
                    <b>{item.petName}</b>
                    <small className="block text-muted-foreground">
                      {item.clientName}
                    </small>
                  </span>
                  <span>
                    <b>{item.vaccineName}</b>
                    <small className="block text-muted-foreground">
                      {item.manufacturer}
                      {item.batchNumber ? ` · серия ${item.batchNumber}` : ""}
                    </small>
                  </span>
                  <span>
                    {item.doctorName || "Врач не указан"}
                    {item.nextDueAt && (
                      <small className="block text-muted-foreground">
                        Следующая: {formatClinicDateTime(item.nextDueAt)}
                      </small>
                    )}
                  </span>
                </button>
              ))}
              {!items.length && (
                <div className="p-10 text-center text-sm text-muted-foreground">
                  Вакцинаций пока нет
                </div>
              )}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Будущие напоминания</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {reminders
              .filter((item) => item.status === "planned")
              .slice(0, 20)
              .map((item) => (
                <div key={item.id} className="rounded-lg border p-3 text-sm">
                  <b>{item.petName}</b>
                  <div>{item.vaccineName}</div>
                  <div className="text-xs text-muted-foreground">
                    {formatClinicDateTime(item.remindAt)}
                  </div>
                </div>
              ))}
            {!reminders.some((item)=>item.status==="planned") && (
              <div className="text-sm text-muted-foreground">
                Напоминаний пока нет
              </div>
            )}
          </CardContent>
        </Card>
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
