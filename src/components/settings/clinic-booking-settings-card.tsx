import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  Calendar,
  CheckCircle2,
  Clock,
  Layers,
  Save,
  ShieldAlert,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

interface BookingWindow {
  day: number;
  from: string;
  to: string;
}

interface BookingSettings {
  onlineBookingEnabled: boolean;
  allowNewBooking: boolean;
  allowReschedule: boolean;
  allowCancellation: boolean;
  slotMode: "schedule" | "windows";
  bookingWindows: BookingWindow[];
  bookingHorizonDays: number;
  minAdvanceHours: number;
  cancelNoticeHours: number;
  rescheduleNoticeHours: number;
  maxCancellationsPerMonth: number;
  showServicePrice: boolean;
  autoConfirm: boolean;
  confirmationMessage: string;
  allowedBranchIds: number[] | null;
  allowedServiceIds: number[] | null;
  notifyOnConfirm: boolean;
  notifyOnDecline: boolean;
}

const DAYS_OF_WEEK = [
  { day: 1, label: "Понедельник" },
  { day: 2, label: "Вторник" },
  { day: 3, label: "Среда" },
  { day: 4, label: "Четверг" },
  { day: 5, label: "Пятница" },
  { day: 6, label: "Суббота" },
  { day: 0, label: "Воскресенье" },
];

export function ClinicBookingSettingsCard() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState<BookingSettings>({
    onlineBookingEnabled: false,
    allowNewBooking: true,
    allowReschedule: true,
    allowCancellation: true,
    slotMode: "schedule",
    bookingWindows: [],
    bookingHorizonDays: 30,
    minAdvanceHours: 2,
    cancelNoticeHours: 24,
    rescheduleNoticeHours: 4,
    maxCancellationsPerMonth: 3,
    showServicePrice: false,
    autoConfirm: false,
    confirmationMessage: "",
    allowedBranchIds: null,
    allowedServiceIds: null,
    notifyOnConfirm: true,
    notifyOnDecline: true,
  });

  const loadSettings = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch("/api/clinic/booking-settings");
      if (!res.ok) throw new Error("Не удалось загрузить настройки онлайн-записи");
      const json = await res.json();
      if (json.settings) {
        setForm(json.settings);
      }
    } catch (err: any) {
      toast.error(err.message || "Ошибка загрузки настроек");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    try {
      setSaving(true);
      const res = await fetch("/api/clinic/booking-settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || data.error || "Не удалось сохранить настройки");
      }
      setForm(data.settings);
      toast.success("Настройки онлайн-записи сохранены");
    } catch (err: any) {
      toast.error(err.message || "Ошибка сохранения");
    } finally {
      setSaving(false);
    }
  };

  const toggleDayWindow = (day: number) => {
    setForm((prev) => {
      const exists = prev.bookingWindows.some((w) => w.day === day);
      if (exists) {
        return { ...prev, bookingWindows: prev.bookingWindows.filter((w) => w.day !== day) };
      }
      return {
        ...prev,
        bookingWindows: [...prev.bookingWindows, { day, from: "09:00", to: "18:00" }].sort(
          (a, b) => a.day - b.day,
        ),
      };
    });
  };

  const updateDayTime = (day: number, field: "from" | "to", val: string) => {
    setForm((prev) => ({
      ...prev,
      bookingWindows: prev.bookingWindows.map((w) => (w.day === day ? { ...w, [field]: val } : w)),
    }));
  };

  if (loading) {
    return (
      <Card className="rounded-xl border shadow-sm p-6 text-center text-sm text-muted-foreground">
        Загрузка параметров онлайн-записи...
      </Card>
    );
  }

  return (
    <Card className="rounded-xl border shadow-sm">
      <CardHeader>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950/30">
              <Calendar className="size-5" />
            </div>
            <div>
              <CardTitle className="text-base font-semibold">
                Онлайн-запись клиентов (Heew Care)
              </CardTitle>
              <CardDescription className="text-xs">
                Управление приёмом заявок на запись, перенос и отмену приёмов из личного кабинета владельца
              </CardDescription>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">
              {form.onlineBookingEnabled ? "Запись включена" : "Запись отключена"}
            </span>
            <Switch
              checked={form.onlineBookingEnabled}
              onCheckedChange={(checked) => setForm((p) => ({ ...p, onlineBookingEnabled: checked }))}
            />
          </div>
        </div>
      </CardHeader>

      <CardContent>
        <form onSubmit={handleSave} className="space-y-6">
          {!form.onlineBookingEnabled && (
            <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-4 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/20 dark:text-amber-200 flex items-start gap-2.5">
              <ShieldAlert className="size-4 shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold">Онлайн-запись сейчас выключена.</span> В личном кабинете Heew Care клиенты увидят информационную карточку с контактами клиники и предложением записаться по телефону.
              </div>
            </div>
          )}

          {/* Секция 1: Разрешённые операции */}
          <div className="space-y-3">
            <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Доступные сценарии в кабинете
            </Label>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="flex items-center justify-between rounded-lg border p-3">
                <div className="space-y-0.5">
                  <div className="text-xs font-medium">Новая запись</div>
                  <div className="text-[11px] text-muted-foreground">Запись на приём</div>
                </div>
                <Switch
                  checked={form.allowNewBooking}
                  disabled={!form.onlineBookingEnabled}
                  onCheckedChange={(c) => setForm((p) => ({ ...p, allowNewBooking: c }))}
                />
              </div>

              <div className="flex items-center justify-between rounded-lg border p-3">
                <div className="space-y-0.5">
                  <div className="text-xs font-medium">Перенос приёма</div>
                  <div className="text-[11px] text-muted-foreground">Выбор другого слота</div>
                </div>
                <Switch
                  checked={form.allowReschedule}
                  disabled={!form.onlineBookingEnabled}
                  onCheckedChange={(c) => setForm((p) => ({ ...p, allowReschedule: c }))}
                />
              </div>

              <div className="flex items-center justify-between rounded-lg border p-3">
                <div className="space-y-0.5">
                  <div className="text-xs font-medium">Отмена приёма</div>
                  <div className="text-[11px] text-muted-foreground">Снятие брони слота</div>
                </div>
                <Switch
                  checked={form.allowCancellation}
                  disabled={!form.onlineBookingEnabled}
                  onCheckedChange={(c) => setForm((p) => ({ ...p, allowCancellation: c }))}
                />
              </div>
            </div>
          </div>

          {/* Секция 2: Режим подтверждения и отображения цен */}
          <div className="space-y-3">
            <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Политика обработки заявок
            </Label>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="flex items-center justify-between rounded-lg border p-3">
                <div className="space-y-0.5 pr-2">
                  <div className="text-xs font-medium">Автоматическое подтверждение</div>
                  <div className="text-[11px] text-muted-foreground">
                    Сразу создавать подтверждённый приём в расписании (без одобрения регистратурой)
                  </div>
                </div>
                <Switch
                  checked={form.autoConfirm}
                  disabled={!form.onlineBookingEnabled}
                  onCheckedChange={(c) => setForm((p) => ({ ...p, autoConfirm: c }))}
                />
              </div>

              <div className="flex items-center justify-between rounded-lg border p-3">
                <div className="space-y-0.5 pr-2">
                  <div className="text-xs font-medium">Отображать базовые цены услуг</div>
                  <div className="text-[11px] text-muted-foreground">
                    Показывать ориентировочную стоимость при выборе услуги в портале
                  </div>
                </div>
                <Switch
                  checked={form.showServicePrice}
                  disabled={!form.onlineBookingEnabled}
                  onCheckedChange={(c) => setForm((p) => ({ ...p, showServicePrice: c }))}
                />
              </div>
            </div>
          </div>

          {/* Секция 3: Режим слотов (сетка смен vs произвольные окна) */}
          <div className="space-y-3">
            <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Источник свободных слотов
            </Label>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <button
                type="button"
                disabled={!form.onlineBookingEnabled}
                onClick={() => setForm((p) => ({ ...p, slotMode: "schedule" }))}
                className={`flex items-start gap-3 rounded-lg border p-3.5 text-left transition-colors ${
                  form.slotMode === "schedule"
                    ? "border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/20"
                    : "hover:bg-muted/50"
                }`}
              >
                <Clock className="size-4 shrink-0 mt-0.5 text-emerald-600" />
                <div className="space-y-1">
                  <div className="text-xs font-semibold">Из расписания смен врачей</div>
                  <div className="text-[11px] text-muted-foreground">
                    Слоты строятся строго по графику смен сотрудников и занятым записям в CRM
                  </div>
                </div>
              </button>

              <button
                type="button"
                disabled={!form.onlineBookingEnabled}
                onClick={() => setForm((p) => ({ ...p, slotMode: "windows" }))}
                className={`flex items-start gap-3 rounded-lg border p-3.5 text-left transition-colors ${
                  form.slotMode === "windows"
                    ? "border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/20"
                    : "hover:bg-muted/50"
                }`}
              >
                <Layers className="size-4 shrink-0 mt-0.5 text-emerald-600" />
                <div className="space-y-1">
                  <div className="text-xs font-semibold">Фиксированные окна онлайн-приёма</div>
                  <div className="text-[11px] text-muted-foreground">
                    Запись открывается только в заданные часы по дням недели
                  </div>
                </div>
              </button>
            </div>

            {form.slotMode === "windows" && form.onlineBookingEnabled && (
              <div className="rounded-lg border p-4 space-y-3 bg-muted/20">
                <div className="text-xs font-medium text-foreground">
                  Настройка часов онлайн-записи по дням недели:
                </div>
                <div className="space-y-2">
                  {DAYS_OF_WEEK.map(({ day, label }) => {
                    const win = form.bookingWindows.find((w) => w.day === day);
                    const active = Boolean(win);
                    return (
                      <div key={day} className="flex items-center justify-between text-xs py-1 border-b last:border-0">
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            id={`day-${day}`}
                            checked={active}
                            onChange={() => toggleDayWindow(day)}
                            className="rounded border-muted-foreground/30 text-emerald-600 focus:ring-emerald-500"
                          />
                          <label htmlFor={`day-${day}`} className="font-medium cursor-pointer">
                            {label}
                          </label>
                        </div>
                        {active && (
                          <div className="flex items-center gap-1.5">
                            <Input
                              type="time"
                              value={win?.from || "09:00"}
                              onChange={(e) => updateDayTime(day, "from", e.target.value)}
                              className="h-7 w-24 text-xs"
                            />
                            <span className="text-muted-foreground">—</span>
                            <Input
                              type="time"
                              value={win?.to || "18:00"}
                              onChange={(e) => updateDayTime(day, "to", e.target.value)}
                              className="h-7 w-24 text-xs"
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Секция 4: Временные лимиты и правила */}
          <div className="space-y-3">
            <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Временные ограничения
            </Label>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="horizon" className="text-xs font-medium">
                  Горизонт записи (дни)
                </Label>
                <Input
                  id="horizon"
                  type="number"
                  min={1}
                  max={365}
                  value={form.bookingHorizonDays}
                  disabled={!form.onlineBookingEnabled}
                  onChange={(e) => setForm((p) => ({ ...p, bookingHorizonDays: Number(e.target.value) || 30 }))}
                  className="text-xs"
                />
                <p className="text-[11px] text-muted-foreground">Максимальный срок бронирования вперёд</p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="minAdv" className="text-xs font-medium">
                  Минимум до приёма (часы)
                </Label>
                <Input
                  id="minAdv"
                  type="number"
                  min={0}
                  max={168}
                  value={form.minAdvanceHours}
                  disabled={!form.onlineBookingEnabled}
                  onChange={(e) => setForm((p) => ({ ...p, minAdvanceHours: Number(e.target.value) || 2 }))}
                  className="text-xs"
                />
                <p className="text-[11px] text-muted-foreground">Ближайшее доступное время</p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="cancelNotice" className="text-xs font-medium">
                  Notice для отмены (часы)
                </Label>
                <Input
                  id="cancelNotice"
                  type="number"
                  min={0}
                  max={168}
                  value={form.cancelNoticeHours}
                  disabled={!form.onlineBookingEnabled}
                  onChange={(e) => setForm((p) => ({ ...p, cancelNoticeHours: Number(e.target.value) || 24 }))}
                  className="text-xs"
                />
                <p className="text-[11px] text-muted-foreground">Не позднее скольких часов до визита</p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
              <div className="space-y-1.5">
                <Label htmlFor="rescNotice" className="text-xs font-medium">
                  Notice для переноса (часы)
                </Label>
                <Input
                  id="rescNotice"
                  type="number"
                  min={0}
                  max={168}
                  value={form.rescheduleNoticeHours}
                  disabled={!form.onlineBookingEnabled}
                  onChange={(e) => setForm((p) => ({ ...p, rescheduleNoticeHours: Number(e.target.value) || 4 }))}
                  className="text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="maxCancel" className="text-xs font-medium">
                  Лимит отмен в месяц
                </Label>
                <Input
                  id="maxCancel"
                  type="number"
                  min={0}
                  max={99}
                  value={form.maxCancellationsPerMonth}
                  disabled={!form.onlineBookingEnabled}
                  onChange={(e) => setForm((p) => ({ ...p, maxCancellationsPerMonth: Number(e.target.value) || 3 }))}
                  className="text-xs"
                />
                <p className="text-[11px] text-muted-foreground">0 = без ограничений</p>
              </div>
            </div>
          </div>

          {/* Секция 5: Сообщение после записи */}
          <div className="space-y-1.5">
            <Label htmlFor="confirmMsg" className="text-xs font-medium">
              Памятка для владельца (сообщение после отправки заявки)
            </Label>
            <Input
              id="confirmMsg"
              placeholder="Например: Возьмите с собой ветеринарный паспорт. Животное должно быть голодным за 6 часов до УЗИ."
              value={form.confirmationMessage}
              disabled={!form.onlineBookingEnabled}
              onChange={(e) => setForm((p) => ({ ...p, confirmationMessage: e.target.value }))}
              className="text-xs"
            />
          </div>

          {/* Секция 6: Уведомления */}
          <div className="flex items-center justify-between rounded-lg border p-3">
            <div className="space-y-0.5">
              <div className="text-xs font-medium flex items-center gap-1.5">
                <CheckCircle2 className="size-3.5 text-emerald-600" />
                Email-уведомления клиентам
              </div>
              <div className="text-[11px] text-muted-foreground">
                Отправлять письма при подтверждении или отклонении заявки (используется SMTP или UniSender клиники)
              </div>
            </div>
            <Switch
              checked={form.notifyOnConfirm}
              disabled={!form.onlineBookingEnabled}
              onCheckedChange={(c) => setForm((p) => ({ ...p, notifyOnConfirm: c, notifyOnDecline: c }))}
            />
          </div>

          <div className="flex justify-end pt-2">
            <Button type="submit" disabled={saving} className="gap-2 text-xs">
              <Save className="size-4" />
              {saving ? "Сохранение..." : "Сохранить параметры"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
