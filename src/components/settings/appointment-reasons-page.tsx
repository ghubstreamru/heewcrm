import { useCallback, useEffect, useMemo, useState } from "react";
import { Archive, Loader2, Pencil, Plus, RotateCcw, Search } from "lucide-react";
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
import {
  SETTINGS_BTN_PRIMARY,
  SETTINGS_BTN_SECONDARY,
  SettingsPageHeader,
  SettingsPanel,
  SettingsStatusDot,
} from "@/components/settings/settings-ui";
import { cn } from "@/lib/utils";

export interface AppointmentReason {
  id: number;
  name: string;
  code: string;
  defaultDurationMinutes: number;
  color: string;
  description: string;
  status: "active" | "archived";
  sortOrder: number;
  allowedSpecializations: string[];
  allowedDoctorIds: number[];
  requiredResources: string[];
  patientPreparation: string;
  internalInstructions: string;
  onlineBookingEnabled: boolean;
}

interface Doctor {
  id: number;
  name: string;
}

interface ReasonForm
  extends Omit<
    AppointmentReason,
    "id" | "status" | "allowedSpecializations" | "requiredResources"
  > {
  specializationsText: string;
  resourcesText: string;
}

const COLOR_PRESETS = [
  "#0F766E",
  "#111318",
  "#334155",
  "#0369A1",
  "#4338CA",
  "#B45309",
  "#B42318",
];

const TRANSLIT: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z",
  и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r",
  с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "ts", ч: "ch", ш: "sh", щ: "sch",
  ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
};

function slugifyReasonCode(name: string): string {
  const raw = name
    .toLowerCase()
    .split("")
    .map((ch) => TRANSLIT[ch] ?? ch)
    .join("")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);
  return raw && /^[a-z]/.test(raw) ? raw : raw ? `r_${raw}` : "";
}

const emptyForm = (): ReasonForm => ({
  name: "",
  code: "",
  defaultDurationMinutes: 30,
  color: "#0F766E",
  description: "",
  sortOrder: 0,
  allowedDoctorIds: [],
  specializationsText: "",
  resourcesText: "",
  patientPreparation: "",
  internalInstructions: "",
  onlineBookingEnabled: false,
});

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", ...options });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || "Ошибка запроса");
  return payload;
}

export function AppointmentReasonsPage() {
  const [items, setItems] = useState<AppointmentReason[]>([]);
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [editing, setEditing] = useState<AppointmentReason | null>(null);
  const [form, setForm] = useState<ReasonForm>(emptyForm());
  const [codeTouched, setCodeTouched] = useState(false);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [archivingItem, setArchivingItem] = useState<AppointmentReason | null>(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "archived">("active");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [reasons, options] = await Promise.all([
        api<{ items: AppointmentReason[] }>("/api/appointment-reasons?includeArchived=true"),
        api<{ doctors: Doctor[] }>("/api/appointments/options"),
      ]);
      setItems(reasons.items);
      setDoctors(options.doctors);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось загрузить причины");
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
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
      );
    });
  }, [items, query, statusFilter]);

  const startCreate = () => {
    setEditing(null);
    setForm(emptyForm());
    setCodeTouched(false);
    setOpen(true);
  };

  const startEdit = (item: AppointmentReason) => {
    setEditing(item);
    setCodeTouched(true);
    setForm({
      name: item.name,
      code: item.code,
      defaultDurationMinutes: item.defaultDurationMinutes,
      color: item.color,
      description: item.description,
      sortOrder: item.sortOrder,
      allowedDoctorIds: item.allowedDoctorIds,
      specializationsText: item.allowedSpecializations.join(", "),
      resourcesText: item.requiredResources.join(", "),
      patientPreparation: item.patientPreparation,
      internalInstructions: item.internalInstructions,
      onlineBookingEnabled: item.onlineBookingEnabled,
    });
    setOpen(true);
  };

  const save = async () => {
    setSaving(true);
    try {
      const resolvedCode = form.code.trim() || slugifyReasonCode(form.name);
      const body = {
        ...form,
        code: resolvedCode,
        allowedSpecializations: form.specializationsText
          .split(",")
          .map((value) => value.trim())
          .filter(Boolean),
        requiredResources: form.resourcesText
          .split(",")
          .map((value) => value.trim())
          .filter(Boolean),
      };
      await api(
        editing ? `/api/appointment-reasons/${editing.id}` : "/api/appointment-reasons",
        {
          method: editing ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      toast.success(editing ? "Причина обновлена" : "Причина создана");
      setOpen(false);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось сохранить причину");
    } finally {
      setSaving(false);
    }
  };

  const changeStatus = async (item: AppointmentReason) => {
    try {
      await api(
        item.status === "active"
          ? `/api/appointment-reasons/${item.id}`
          : `/api/appointment-reasons/${item.id}/restore`,
        { method: item.status === "active" ? "DELETE" : "POST" },
      );
      toast.success(
        item.status === "active" ? "Причина архивирована" : "Причина восстановлена",
      );
      setArchivingItem(null);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось изменить статус");
    }
  };

  return (
    <div className="min-w-0 space-y-5">
      <SettingsPageHeader
        title="Причины приёма"
        description="Справочник длительности, цветовых меток, допустимых врачей и инструкций подготовки."
        actions={
          <button type="button" className={SETTINGS_BTN_PRIMARY} onClick={startCreate}>
            <Plus className="size-4" />
            Новая причина
          </button>
        }
      />

      <SettingsPanel contentClassName="p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EEF0F3] bg-[#FAFBFB] px-4 py-3">
          <div className="relative min-w-[220px] flex-1 max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-[#868C98]" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Поиск по названию или описанию…"
              className="h-8 border-[#E4E7EC] bg-white pl-8 text-[13px]"
            />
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
            Загрузка справочника…
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 px-6 py-12 text-center">
            <p className="text-[13px] text-[#525866]">
              {items.length === 0
                ? "Причин приёма пока нет."
                : "По текущему фильтру причин не найдено."}
            </p>
            {items.length === 0 && (
              <button type="button" className={SETTINGS_BTN_SECONDARY} onClick={startCreate}>
                <Plus className="size-4" />
                Создать первую причину
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-[#EEF0F3]">
            {filteredItems.map((item) => (
              <div
                key={item.id}
                className="grid items-center gap-3 px-5 py-3.5 transition-colors hover:bg-[#FAFBFB] md:grid-cols-[minmax(0,1fr)_100px_120px_auto]"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <span
                    className="mt-1.5 size-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: item.color }}
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13px] font-medium text-[#111318]">
                        {item.name}
                      </span>
                      {item.status === "archived" && (
                        <SettingsStatusDot tone="neutral" label="Архив" />
                      )}
                      {item.onlineBookingEnabled && item.status === "active" && (
                        <SettingsStatusDot tone="active" label="Онлайн-запись" />
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-[12px] text-[#525866]">
                      {item.description || "Без описания"}
                    </p>
                  </div>
                </div>
                <div className="text-[13px] tabular-nums text-[#111318]">
                  {item.defaultDurationMinutes} мин
                </div>
                <div className="text-[12px] tabular-nums text-[#868C98]">
                  Порядок: {item.sortOrder}
                </div>
                <div className="flex justify-end gap-1">
                  <button
                    type="button"
                    className={SETTINGS_BTN_SECONDARY}
                    onClick={() => startEdit(item)}
                    aria-label={`Редактировать ${item.name}`}
                  >
                    <Pencil className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    className={SETTINGS_BTN_SECONDARY}
                    onClick={() =>
                      item.status === "active"
                        ? setArchivingItem(item)
                        : void changeStatus(item)
                    }
                    aria-label={
                      item.status === "active"
                        ? `Архивировать ${item.name}`
                        : `Восстановить ${item.name}`
                    }
                  >
                    {item.status === "active" ? (
                      <Archive className="size-3.5" />
                    ) : (
                      <RotateCcw className="size-3.5" />
                    )}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </SettingsPanel>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {editing ? "Редактировать причину" : "Новая причина приёма"}
            </DialogTitle>
            <DialogDescription>
              Настройки применяются к новым записям. Прошлые приёмы не изменяются.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Название" className="sm:col-span-2">
              <Input
                value={form.name}
                onChange={(event) => {
                  const nextName = event.target.value;
                  setForm((cur) => ({
                    ...cur,
                    name: nextName,
                    code: codeTouched ? cur.code : slugifyReasonCode(nextName),
                  }));
                }}
                placeholder="Первичный терапевтический осмотр"
              />
            </Field>
            <Field label="Длительность, мин">
              <Input
                type="number"
                min="5"
                max="480"
                value={form.defaultDurationMinutes}
                onChange={(event) => {
                  const n = Number(event.target.value);
                  setForm({
                    ...form,
                    defaultDurationMinutes: Number.isFinite(n) && n > 0 ? n : 5,
                  });
                }}
              />
            </Field>
            <Field label="Порядок сортировки">
              <Input
                type="number"
                value={form.sortOrder}
                onChange={(event) => {
                  const n = Number(event.target.value);
                  setForm({ ...form, sortOrder: Number.isFinite(n) ? n : 0 });
                }}
              />
            </Field>
            <Field label="Цвет в календаре" className="sm:col-span-2">
              <div className="flex flex-wrap items-center gap-2">
                {COLOR_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    aria-label={`Цвет ${preset}`}
                    onClick={() => setForm({ ...form, color: preset })}
                    className={cn(
                      "size-7 rounded-full border transition-transform",
                      form.color.toUpperCase() === preset
                        ? "scale-110 ring-2 ring-[#111318] ring-offset-2"
                        : "border-black/10 hover:scale-105",
                    )}
                    style={{ backgroundColor: preset }}
                  />
                ))}
                <Input
                  value={form.color}
                  onChange={(event) => setForm({ ...form, color: event.target.value })}
                  className="ml-auto h-8 w-28 font-mono text-[12px]"
                  aria-label="Код цвета HEX"
                />
              </div>
            </Field>
            <Field label="Специализации (через запятую)">
              <Input
                value={form.specializationsText}
                onChange={(event) =>
                  setForm({ ...form, specializationsText: event.target.value })
                }
              />
            </Field>
            <Field label="Необходимые ресурсы">
              <Input
                value={form.resourcesText}
                onChange={(event) =>
                  setForm({ ...form, resourcesText: event.target.value })
                }
                placeholder="УЗИ, операционная"
              />
            </Field>
            <Field label="Описание" className="sm:col-span-2">
              <Textarea
                value={form.description}
                onChange={(event) =>
                  setForm({ ...form, description: event.target.value })
                }
                rows={2}
              />
            </Field>
            <Field label="Допустимые врачи" className="sm:col-span-2">
              <div className="flex flex-wrap gap-1.5">
                {doctors.map((doctor) => {
                  const selected = form.allowedDoctorIds.includes(doctor.id);
                  return (
                    <button
                      key={doctor.id}
                      type="button"
                      onClick={() =>
                        setForm({
                          ...form,
                          allowedDoctorIds: selected
                            ? form.allowedDoctorIds.filter((id) => id !== doctor.id)
                            : [...form.allowedDoctorIds, doctor.id],
                        })
                      }
                      className={cn(
                        "rounded-lg border px-2.5 py-1 text-[12px] font-medium transition-colors",
                        selected
                          ? "border-[#111318] bg-[#111318] text-white"
                          : "border-[#E4E7EC] bg-white text-[#525866] hover:bg-[#F9FAFB]",
                      )}
                    >
                      {doctor.name}
                    </button>
                  );
                })}
                <span className="self-center text-[12px] text-[#868C98]">
                  Если не выбрано — доступны все врачи
                </span>
              </div>
            </Field>
            <Field label="Подготовка пациента" className="sm:col-span-2">
              <Textarea
                value={form.patientPreparation}
                onChange={(event) =>
                  setForm({ ...form, patientPreparation: event.target.value })
                }
                rows={2}
              />
            </Field>
            <Field label="Внутренние инструкции" className="sm:col-span-2">
              <Textarea
                value={form.internalInstructions}
                onChange={(event) =>
                  setForm({ ...form, internalInstructions: event.target.value })
                }
                rows={2}
              />
            </Field>
            <div className="flex items-center justify-between rounded-lg border border-[#E4E7EC] bg-[#FAFBFB] px-3.5 py-3 sm:col-span-2">
              <div>
                <Label htmlFor="online-reason" className="text-[13px] font-medium text-[#111318]">
                  Доступна для онлайн-записи
                </Label>
                <p className="text-[12px] text-[#525866]">
                  Причина будет отображаться владельцам питомцев в личном кабинете.
                </p>
              </div>
              <Switch
                id="online-reason"
                checked={form.onlineBookingEnabled}
                onCheckedChange={(onlineBookingEnabled) =>
                  setForm({ ...form, onlineBookingEnabled })
                }
              />
            </div>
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
              disabled={saving || !form.name.trim()}
            >
              {saving && <Loader2 className="size-3.5 animate-spin" />}
              Сохранить
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(archivingItem)}
        onOpenChange={(isOpen) => !isOpen && setArchivingItem(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Архивировать причину приёма?</AlertDialogTitle>
            <AlertDialogDescription>
              Причина «{archivingItem?.name}» сохранится в прошлых приёмах, но станет недоступна для новых записей. Её можно восстановить позже.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => archivingItem && void changeStatus(archivingItem)}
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
