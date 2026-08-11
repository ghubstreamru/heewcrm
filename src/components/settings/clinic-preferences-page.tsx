import { useEffect, useState } from "react";
import { ArchiveRestore, Building2, Loader2, Pencil, Plus } from "lucide-react";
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
import { setClinicTimezone } from "@/lib/clinic-time";

type Branch = {
  id: number;
  name: string;
  city: string;
  address: string;
  phone: string;
  email: string;
  status: "active" | "deactivated";
};

const emptyBranchForm = {
  name: "",
  city: "",
  address: "",
  phone: "",
  email: "",
};
const zones = [
  ["Europe/Kaliningrad", "Калининград (UTC+2)"],
  ["Europe/Moscow", "Москва (UTC+3)"],
  ["Europe/Samara", "Самара (UTC+4)"],
  ["Asia/Yekaterinburg", "Екатеринбург (UTC+5)"],
  ["Asia/Omsk", "Омск (UTC+6)"],
  ["Asia/Krasnoyarsk", "Красноярск (UTC+7)"],
  ["Asia/Irkutsk", "Иркутск (UTC+8)"],
  ["Asia/Yakutsk", "Якутск (UTC+9)"],
  ["Asia/Vladivostok", "Владивосток (UTC+10)"],
  ["Asia/Magadan", "Магадан (UTC+11)"],
  ["Asia/Kamchatka", "Камчатка (UTC+12)"],
];
const statusLegend = [
  { label: "Запланирован", tone: "border-sky-200 bg-sky-50 text-sky-800" },
  { label: "Подтвержден", tone: "border-indigo-200 bg-indigo-50 text-indigo-800" },
  { label: "Ожидает", tone: "border-amber-200 bg-amber-50 text-amber-900" },
  { label: "Идёт приём", tone: "border-violet-200 bg-violet-50 text-violet-800" },
  { label: "Завершен", tone: "border-emerald-200 bg-emerald-50 text-emerald-800" },
  { label: "Отменен", tone: "border-zinc-200 bg-zinc-100 text-zinc-600" },
  { label: "Не явился", tone: "border-rose-200 bg-rose-50 text-rose-800" },
];
const confirmationLegend = [
  { label: "Не подтвержден", dot: "bg-zinc-300" },
  { label: "Отправлено", dot: "bg-amber-400" },
  { label: "Подтвержден", dot: "bg-emerald-500" },
  { label: "Отказ", dot: "bg-rose-500" },
];
export function ClinicPreferencesPage() {
  const [timezone, setTimezone] = useState("Europe/Moscow");
  const [autoCancel, setAutoCancel] = useState(false);
  const [showIndicators, setShowIndicators] = useState(true);
  const [colorByReason, setColorByReason] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [saved, setSaved] = useState({
    timezone: "Europe/Moscow",
    autoCancel: false,
    showIndicators: true,
    colorByReason: false,
  });
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchesLoading, setBranchesLoading] = useState(true);
  const [branchDialogOpen, setBranchDialogOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<Branch | null>(null);
  const [branchForm, setBranchForm] = useState(emptyBranchForm);
  const [branchBusy, setBranchBusy] = useState(false);
  const [deactivatingBranch, setDeactivatingBranch] = useState<Branch | null>(null);
  const [deactivationReason, setDeactivationReason] = useState("");

  useEffect(() => {
    fetch("/api/clinic/preferences")
      .then((r) => r.json())
      .then((d) => {
        const next = {
          timezone: d.timezone,
          autoCancel: d.auto_cancel_on_decline ?? false,
          showIndicators: d.show_confirmation_indicators ?? true,
          colorByReason: d.color_by_reason ?? false,
        };
        setTimezone(next.timezone);
        setClinicTimezone(next.timezone);
        setAutoCancel(next.autoCancel);
        setShowIndicators(next.showIndicators);
        setColorByReason(next.colorByReason);
        setSaved(next);
        setLoaded(true);
      });
  }, []);

  const loadBranches = async () => {
    setBranchesLoading(true);
    try {
      const response = await fetch("/api/branches?includeDeactivated=true", {
        credentials: "same-origin",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Не удалось загрузить филиалы");
      setBranches(Array.isArray(data.items) ? data.items : []);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось загрузить филиалы");
    } finally {
      setBranchesLoading(false);
    }
  };

  useEffect(() => {
    void loadBranches();
  }, []);

  const openBranchDialog = (branch?: Branch) => {
    setEditingBranch(branch || null);
    setBranchForm(
      branch
        ? {
            name: branch.name,
            city: branch.city,
            address: branch.address,
            phone: branch.phone,
            email: branch.email,
          }
        : emptyBranchForm,
    );
    setBranchDialogOpen(true);
  };

  const saveBranch = async () => {
    setBranchBusy(true);
    try {
      const response = await fetch(
        editingBranch ? `/api/branches/${editingBranch.id}` : "/api/branches",
        {
          method: editingBranch ? "PATCH" : "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(branchForm),
        },
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Не удалось сохранить филиал");
      toast.success(editingBranch ? "Филиал обновлён" : "Филиал создан");
      setBranchDialogOpen(false);
      await loadBranches();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось сохранить филиал");
    } finally {
      setBranchBusy(false);
    }
  };

  const updateBranchStatus = async (
    branch: Branch,
    status: "active" | "deactivated",
    reason = "",
  ) => {
    setBranchBusy(true);
    try {
      const response = await fetch(`/api/branches/${branch.id}/status`, {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status, reason }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Не удалось изменить статус филиала");
      toast.success(status === "active" ? "Филиал восстановлен" : "Филиал деактивирован");
      setDeactivatingBranch(null);
      setDeactivationReason("");
      await loadBranches();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось изменить статус филиала");
    } finally {
      setBranchBusy(false);
    }
  };

  const dirty =
    loaded &&
    (timezone !== saved.timezone ||
      autoCancel !== saved.autoCancel ||
      showIndicators !== saved.showIndicators ||
      colorByReason !== saved.colorByReason);

  const save = async () => {
    const r = await fetch("/api/clinic/preferences", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        timezone,
        auto_cancel_on_decline: autoCancel,
        show_confirmation_indicators: showIndicators,
        color_by_reason: colorByReason,
      }),
    });
    const d = await r.json();
    if (!r.ok) return toast.error(d.error);
    setClinicTimezone(timezone);
    setSaved({ timezone, autoCancel, showIndicators, colorByReason });
    toast.success("Настройки сохранены");
  };

  const reset = () => {
    setTimezone(saved.timezone);
    setAutoCancel(saved.autoCancel);
    setShowIndicators(saved.showIndicators);
    setColorByReason(saved.colorByReason);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Основные настройки</CardTitle>
        <CardDescription>
          Время записей, оплат, медицинских карт и кассовых смен показывается в
          часовом поясе клиники.
        </CardDescription>
      </CardHeader>
      <CardContent className="w-full space-y-6">
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-foreground">Филиалы</h3>
              <p className="text-sm text-muted-foreground">
                Адреса, в которых клиника ведёт приёмы, склад и стационар.
              </p>
            </div>
            <Button onClick={() => openBranchDialog()}>
              <Plus /> Добавить филиал
            </Button>
          </div>

          {branchesLoading ? (
            <div className="grid min-h-28 place-items-center rounded-lg border text-sm text-muted-foreground">
              <Loader2 className="animate-spin" />
              Загружаем филиалы…
            </div>
          ) : branches.length === 0 ? (
            <div className="grid min-h-28 place-items-center rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
              Филиалов пока нет. Добавьте первый филиал клиники.
            </div>
          ) : (
            <div className="grid gap-3 lg:grid-cols-2">
              {branches.map((branch) => (
                <div
                  key={branch.id}
                  className="flex flex-wrap items-start gap-3 rounded-lg border p-4"
                >
                  <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-muted">
                    <Building2 className="size-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium">{branch.name}</p>
                      <span
                        className={
                          branch.status === "active"
                            ? "rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800"
                            : "rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-600"
                        }
                      >
                        {branch.status === "active" ? "Работает" : "Неактивен"}
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {[branch.city, branch.address].filter(Boolean).join(", ") ||
                        "Адрес не указан"}
                    </p>
                    {(branch.phone || branch.email) && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        {[branch.phone, branch.email].filter(Boolean).join(" · ")}
                      </p>
                    )}
                  </div>
                  <div className="flex gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => openBranchDialog(branch)}
                      aria-label={`Изменить филиал ${branch.name}`}
                    >
                      <Pencil />
                    </Button>
                    {branch.status === "active" ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setDeactivationReason("");
                          setDeactivatingBranch(branch);
                        }}
                      >
                        Деактивировать
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={branchBusy}
                        onClick={() => void updateBranchStatus(branch, "active")}
                      >
                        <ArchiveRestore /> Восстановить
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-foreground">Время</h3>
          <div>
            <Label className="mb-2 block" htmlFor="clinic-timezone">
              Часовой пояс
            </Label>
            <Select
              value={timezone}
              onValueChange={(v) => v && setTimezone(v)}
            >
              <SelectTrigger id="clinic-timezone">
                <SelectValue>
                  {zones.find(([id]) => id === timezone)?.[1]}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {zones.map(([id, label]) => (
                  <SelectItem key={id} value={id}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </section>

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-foreground">Календарь</h3>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex items-center justify-between rounded-lg border p-5">
              <div className="space-y-0.5">
                <Label
                  htmlFor="auto-cancel-switch"
                  className="cursor-pointer text-base"
                >
                  Авто-отмена при отказе
                </Label>
                <p className="text-sm text-muted-foreground">
                  Предлагать отменить прием, если статус подтверждения изменен на
                  «Отказ»
                </p>
              </div>
              <Switch
                id="auto-cancel-switch"
                checked={autoCancel}
                onCheckedChange={setAutoCancel}
              />
            </div>

            <div className="flex items-center justify-between rounded-lg border p-5">
              <div className="space-y-0.5">
                <Label
                  htmlFor="indicators-switch"
                  className="cursor-pointer text-base"
                >
                  Индикаторы связи
                </Label>
                <p className="text-sm text-muted-foreground">
                  Показывать цветовые точки статуса подтверждения на карточках
                  приемов
                </p>
              </div>
              <Switch
                id="indicators-switch"
                checked={showIndicators}
                onCheckedChange={setShowIndicators}
              />
            </div>

            <div className="flex items-center justify-between rounded-lg border p-4 sm:col-span-2">
              <div className="space-y-0.5">
                <Label
                  htmlFor="color-by-reason-switch"
                  className="cursor-pointer text-base"
                >
                  Раскрашивать записи по цвету причины
                </Label>
                <p className="text-sm text-muted-foreground">
                  Фон карточки окрашивается в цвет причины приема (задаётся в
                  разделе «Причины приема»)
                </p>
              </div>
              <Switch
                id="color-by-reason-switch"
                checked={colorByReason}
                onCheckedChange={setColorByReason}
              />
            </div>
          </div>

          <div className="space-y-3 rounded-lg border bg-muted/30 p-4">
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Цвета статусов
              </p>
              <div className="flex flex-wrap gap-1.5">
                {statusLegend.map((item) => (
                  <span
                    key={item.label}
                    className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-medium ${item.tone}`}
                  >
                    {item.label}
                  </span>
                ))}
              </div>
            </div>
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Индикаторы подтверждения
              </p>
              <div className="flex flex-wrap gap-3">
                {confirmationLegend.map((item) => (
                  <span
                    key={item.label}
                    className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"
                  >
                    <span
                      className={`size-2.5 rounded-full ring-1 ring-black/5 ${item.dot}`}
                    />
                    {item.label}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </section>
      </CardContent>
      {dirty && (
        <div className="sticky bottom-0 z-10 mt-2 flex items-center gap-2 border-t border-border/60 bg-background/95 p-3 backdrop-blur supports-[backdrop-filter]:bg-background/80">
          <span className="mr-auto text-xs text-muted-foreground">
            Есть несохранённые изменения
          </span>
          <Button variant="ghost" onClick={reset} disabled={!loaded}>
            Отменить
          </Button>
          <Button onClick={save} disabled={!loaded}>
            Сохранить
          </Button>
        </div>
      )}
      <Dialog open={branchDialogOpen} onOpenChange={setBranchDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editingBranch ? "Изменить филиал" : "Новый филиал"}
            </DialogTitle>
            <DialogDescription>
              Филиал станет доступен в расписании, стационаре, складе и финансовых
              документах клиники.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-1">
            <div className="space-y-1.5">
              <Label htmlFor="branch-name">Название</Label>
              <Input
                id="branch-name"
                value={branchForm.name}
                onChange={(event) =>
                  setBranchForm((current) => ({ ...current, name: event.target.value }))
                }
                placeholder="Центральный филиал"
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="branch-city">Город</Label>
                <Input
                  id="branch-city"
                  value={branchForm.city}
                  onChange={(event) =>
                    setBranchForm((current) => ({ ...current, city: event.target.value }))
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="branch-phone">Телефон</Label>
                <Input
                  id="branch-phone"
                  value={branchForm.phone}
                  onChange={(event) =>
                    setBranchForm((current) => ({ ...current, phone: event.target.value }))
                  }
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="branch-address">Адрес</Label>
              <Input
                id="branch-address"
                value={branchForm.address}
                onChange={(event) =>
                  setBranchForm((current) => ({ ...current, address: event.target.value }))
                }
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="branch-email">Email</Label>
              <Input
                id="branch-email"
                type="email"
                value={branchForm.email}
                onChange={(event) =>
                  setBranchForm((current) => ({ ...current, email: event.target.value }))
                }
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBranchDialogOpen(false)}>
              Отмена
            </Button>
            <Button
              disabled={branchBusy || !branchForm.name.trim()}
              onClick={() => void saveBranch()}
            >
              {branchBusy && <Loader2 className="animate-spin" />}
              {editingBranch ? "Сохранить" : "Создать филиал"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(deactivatingBranch)}
        onOpenChange={(open) => !open && setDeactivatingBranch(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Деактивировать филиал?</DialogTitle>
            <DialogDescription>
              Филиал исчезнет из новых записей, но сохранится во всей истории.
              Активные записи и госпитализации должны быть завершены заранее.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="branch-deactivation-reason">Причина</Label>
            <Textarea
              id="branch-deactivation-reason"
              value={deactivationReason}
              onChange={(event) => setDeactivationReason(event.target.value)}
              placeholder="Например: филиал временно закрыт"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeactivatingBranch(null)}>
              Отмена
            </Button>
            <Button
              variant="destructive"
              disabled={branchBusy || !deactivationReason.trim()}
              onClick={() =>
                deactivatingBranch &&
                void updateBranchStatus(
                  deactivatingBranch,
                  "deactivated",
                  deactivationReason,
                )
              }
            >
              {branchBusy && <Loader2 className="animate-spin" />}
              Деактивировать
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
