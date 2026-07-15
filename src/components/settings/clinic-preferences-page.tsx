import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { setClinicTimezone } from "@/lib/clinic-time";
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
    </Card>
  );
}
