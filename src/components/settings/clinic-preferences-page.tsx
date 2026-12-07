import { useEffect, useState } from "react";
import { ArchiveRestore, Building2, Loader2, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { CustomSelect } from "@/components/ui/custom-select";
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
import { Textarea } from "@/components/ui/textarea";
import { setClinicTimezone } from "@/lib/clinic-time";
import {
  SETTINGS_BTN_PRIMARY,
  SETTINGS_BTN_SECONDARY,
  SettingsPageHeader,
  SettingsPanel,
  SettingsStatusDot,
} from "@/components/settings/settings-ui";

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

const ZONE_OPTIONS = [
  { value: "Europe/Kaliningrad", label: "Калининград (UTC+2)" },
  { value: "Europe/Moscow", label: "Москва (UTC+3)" },
  { value: "Europe/Samara", label: "Самара (UTC+4)" },
  { value: "Asia/Yekaterinburg", label: "Екатеринбург (UTC+5)" },
  { value: "Asia/Omsk", label: "Омск (UTC+6)" },
  { value: "Asia/Krasnoyarsk", label: "Красноярск (UTC+7)" },
  { value: "Asia/Irkutsk", label: "Иркутск (UTC+8)" },
  { value: "Asia/Yakutsk", label: "Якутск (UTC+9)" },
  { value: "Asia/Vladivostok", label: "Владивосток (UTC+10)" },
  { value: "Asia/Magadan", label: "Магадан (UTC+11)" },
  { value: "Asia/Kamchatka", label: "Камчатка (UTC+12)" },
];

const confirmationLegend = [
  { label: "Не подтверждён", dot: "bg-[#98A2B3]" },
  { label: "Отправлено", dot: "bg-[#667085]" },
  { label: "Подтверждён", dot: "bg-[#0F766E]" },
  { label: "Отказ", dot: "bg-[#B42318]" },
];

export function ClinicPreferencesPage() {
  const [clinicName, setClinicName] = useState("");
  const [timezone, setTimezone] = useState("Europe/Moscow");
  const [autoCancel, setAutoCancel] = useState(false);
  const [showIndicators, setShowIndicators] = useState(true);
  const [colorByReason, setColorByReason] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [prefsSaving, setPrefsSaving] = useState(false);
  const [saved, setSaved] = useState({
    clinicName: "",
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
    let active = true;
    fetch("/api/clinic/preferences", { credentials: "same-origin" })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || "Не удалось загрузить настройки клиники");
        return d;
      })
      .then((d) => {
        if (!active) return;
        const next = {
          clinicName: String(d.clinic_name || ""),
          timezone: d.timezone || "Europe/Moscow",
          autoCancel: Boolean(d.auto_cancel_on_decline),
          showIndicators: d.show_confirmation_indicators ?? true,
          colorByReason: Boolean(d.color_by_reason),
        };
        setClinicName(next.clinicName);
        setTimezone(next.timezone);
        setClinicTimezone(next.timezone);
        setAutoCancel(next.autoCancel);
        setShowIndicators(next.showIndicators);
        setColorByReason(next.colorByReason);
        setSaved(next);
        setLoaded(true);
      })
      .catch((error) => {
        if (!active) return;
        toast.error(error instanceof Error ? error.message : "Не удалось загрузить настройки клиники");
      });
    return () => {
      active = false;
    };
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
    (clinicName.trim() !== saved.clinicName.trim() ||
      timezone !== saved.timezone ||
      autoCancel !== saved.autoCancel ||
      showIndicators !== saved.showIndicators ||
      colorByReason !== saved.colorByReason);

  const save = async () => {
    if (!clinicName.trim()) {
      toast.error("Укажите название клиники");
      return;
    }
    setPrefsSaving(true);
    try {
      const r = await fetch("/api/clinic/preferences", {
        method: "PUT",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clinic_name: clinicName.trim(),
          timezone,
          auto_cancel_on_decline: autoCancel,
          show_confirmation_indicators: showIndicators,
          color_by_reason: colorByReason,
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        toast.error(d.error || "Не удалось сохранить настройки");
        return;
      }
      const next = {
        clinicName: String(d.clinic_name ?? clinicName.trim()),
        timezone,
        autoCancel,
        showIndicators,
        colorByReason,
      };
      setClinicName(next.clinicName);
      setClinicTimezone(timezone);
      setSaved(next);
      toast.success("Настройки сохранены");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось сохранить настройки");
    } finally {
      setPrefsSaving(false);
    }
  };

  const reset = () => {
    setClinicName(saved.clinicName);
    setTimezone(saved.timezone);
    setAutoCancel(saved.autoCancel);
    setShowIndicators(saved.showIndicators);
    setColorByReason(saved.colorByReason);
  };

  const activeBranchesCount = branches.filter((b) => b.status === "active").length;

  return (
    <div className="min-w-0 space-y-5">
      <SettingsPageHeader
        title="Основные и филиалы"
        description="Название клиники, часовой пояс, адреса филиалов и поведение календаря приёмов."
        actions={
          <button
            type="button"
            className={SETTINGS_BTN_PRIMARY}
            onClick={() => openBranchDialog()}
          >
            <Plus className="size-4" />
            Добавить филиал
          </button>
        }
      />

      <SettingsPanel
        title="Профиль клиники и время"
        description="Время записей, оплат, медкарт и кассовых смен отображается в часовом поясе клиники."
      >
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="clinic-name" className="text-[12px] font-medium text-[#525866]">
              Название клиники
            </Label>
            <Input
              id="clinic-name"
              value={clinicName}
              onChange={(event) => setClinicName(event.target.value)}
              placeholder="Ветеринарный центр «Айболит»"
              className="h-9 border-[#E4E7EC] text-[13px]"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-[12px] font-medium text-[#525866]">
              Часовой пояс
            </Label>
            <CustomSelect
              value={timezone}
              onChange={setTimezone}
              options={ZONE_OPTIONS}
              ariaLabel="Часовой пояс клиники"
            />
          </div>
        </div>
      </SettingsPanel>

      <SettingsPanel
        title={`Филиалы (${activeBranchesCount})`}
        description="Адреса, по которым клиника ведёт приёмы, складской учёт и стационар."
        contentClassName="p-0"
      >
        {branchesLoading ? (
          <div className="flex h-32 items-center justify-center gap-2 text-[13px] text-[#525866]">
            <Loader2 className="size-4 animate-spin" />
            Загрузка филиалов…
          </div>
        ) : branches.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 px-6 py-10 text-center">
            <p className="text-[13px] text-[#525866]">
              Филиалов пока нет. Добавьте первый филиал клиники.
            </p>
            <button
              type="button"
              className={SETTINGS_BTN_SECONDARY}
              onClick={() => openBranchDialog()}
            >
              <Plus className="size-4" />
              Добавить филиал
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[#EEF0F3]">
            {branches.map((branch) => (
              <div
                key={branch.id}
                className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-[#FAFBFB]"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border border-[#E4E7EC] bg-[#FAFBFB] text-[#525866]">
                    <Building2 className="size-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="text-[13px] font-medium text-[#111318]">
                        {branch.name}
                      </span>
                      <SettingsStatusDot
                        tone={branch.status === "active" ? "active" : "neutral"}
                        label={branch.status === "active" ? "Работает" : "Неактивен"}
                      />
                    </div>
                    <p className="mt-0.5 text-[12px] text-[#525866]">
                      {[branch.city, branch.address].filter(Boolean).join(", ") ||
                        "Адрес не указан"}
                      {(branch.phone || branch.email) &&
                        ` · ${[branch.phone, branch.email].filter(Boolean).join(" · ")}`}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    className={SETTINGS_BTN_SECONDARY}
                    onClick={() => openBranchDialog(branch)}
                    aria-label={`Изменить филиал ${branch.name}`}
                  >
                    <Pencil className="size-3.5" />
                    Изменить
                  </button>
                  {branch.status === "active" ? (
                    <button
                      type="button"
                      className="inline-flex h-[34px] items-center justify-center rounded-lg px-2.5 text-[12px] font-medium text-[#525866] transition-colors hover:bg-[#FEF3F2] hover:text-[#B42318]"
                      onClick={() => {
                        setDeactivationReason("");
                        setDeactivatingBranch(branch);
                      }}
                    >
                      Деактивировать
                    </button>
                  ) : (
                    <button
                      type="button"
                      className={SETTINGS_BTN_SECONDARY}
                      disabled={branchBusy}
                      onClick={() => void updateBranchStatus(branch, "active")}
                    >
                      <ArchiveRestore className="size-3.5" />
                      Восстановить
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </SettingsPanel>

      <SettingsPanel
        title="Поведение календаря приёмов"
        description="Правила подтверждения визитов и отображения карточек в расписании."
        contentClassName="p-0"
      >
        <div className="divide-y divide-[#EEF0F3]">
          <div className="flex items-center justify-between gap-4 px-5 py-3.5">
            <div className="min-w-0">
              <Label
                htmlFor="auto-cancel-switch"
                className="cursor-pointer text-[13px] font-medium text-[#111318]"
              >
                Предлагать отмену при отказе клиента
              </Label>
              <p className="mt-0.5 text-[12px] text-[#525866]">
                Если статус подтверждения изменён на «Отказ», сразу предлагать отменить приём.
              </p>
            </div>
            <Switch
              id="auto-cancel-switch"
              checked={autoCancel}
              onCheckedChange={setAutoCancel}
            />
          </div>

          <div className="flex items-center justify-between gap-4 px-5 py-3.5">
            <div className="min-w-0">
              <Label
                htmlFor="indicators-switch"
                className="cursor-pointer text-[13px] font-medium text-[#111318]"
              >
                Индикаторы подтверждения на карточках
              </Label>
              <p className="mt-0.5 text-[12px] text-[#525866]">
                Показывать статус подтверждения визита точкой в сетке расписания.
              </p>
            </div>
            <Switch
              id="indicators-switch"
              checked={showIndicators}
              onCheckedChange={setShowIndicators}
            />
          </div>

          <div className="flex items-center justify-between gap-4 px-5 py-3.5">
            <div className="min-w-0">
              <Label
                htmlFor="color-by-reason-switch"
                className="cursor-pointer text-[13px] font-medium text-[#111318]"
              >
                Окрашивать записи по цвету причины приёма
              </Label>
              <p className="mt-0.5 text-[12px] text-[#525866]">
                Использовать цвет из справочника «Причины приёма» в качестве акцента карточки.
              </p>
            </div>
            <Switch
              id="color-by-reason-switch"
              checked={colorByReason}
              onCheckedChange={setColorByReason}
            />
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 bg-[#FAFBFB] px-5 py-3">
            <span className="text-[11px] font-medium text-[#868C98]">
              Индикаторы подтверждения:
            </span>
            {confirmationLegend.map((item) => (
              <span
                key={item.label}
                className="inline-flex items-center gap-1.5 text-[12px] text-[#525866]"
              >
                <span className={`size-2 rounded-full ${item.dot}`} />
                {item.label}
              </span>
            ))}
          </div>
        </div>
      </SettingsPanel>

      {dirty && (
        <div className="sticky bottom-4 z-10 flex items-center justify-between gap-3 rounded-xl border border-[#E4E7EC] bg-white px-4 py-3 shadow-sm">
          <span className="text-[13px] text-[#525866]">
            Есть несохранённые изменения
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className={SETTINGS_BTN_SECONDARY}
              onClick={reset}
              disabled={!loaded || prefsSaving}
            >
              Отменить
            </button>
            <button
              type="button"
              className={SETTINGS_BTN_PRIMARY}
              onClick={() => void save()}
              disabled={!loaded || prefsSaving}
            >
              {prefsSaving && <Loader2 className="size-3.5 animate-spin" />}
              Сохранить изменения
            </button>
          </div>
        </div>
      )}

      <Dialog open={branchDialogOpen} onOpenChange={setBranchDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editingBranch ? "Изменить филиал" : "Новый филиал"}
            </DialogTitle>
            <DialogDescription>
              Филиал станет доступен в расписании, стационаре, складе и финансовых документах.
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
            <button
              type="button"
              className={SETTINGS_BTN_SECONDARY}
              onClick={() => setBranchDialogOpen(false)}
            >
              Отмена
            </button>
            <button
              type="button"
              className={SETTINGS_BTN_PRIMARY}
              disabled={branchBusy || !branchForm.name.trim()}
              onClick={() => void saveBranch()}
            >
              {branchBusy && <Loader2 className="size-3.5 animate-spin" />}
              {editingBranch ? "Сохранить" : "Создать филиал"}
            </button>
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
              Филиал исчезнет из новых записей, но сохранится во всей истории. Активные приёмы и госпитализации должны быть завершены заранее.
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
            <button
              type="button"
              className={SETTINGS_BTN_SECONDARY}
              onClick={() => setDeactivatingBranch(null)}
            >
              Отмена
            </button>
            <button
              type="button"
              className="inline-flex h-[34px] items-center justify-center gap-1.5 rounded-lg bg-[#B42318] px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-[#912018] disabled:opacity-50"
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
              {branchBusy && <Loader2 className="size-3.5 animate-spin" />}
              Деактивировать
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
