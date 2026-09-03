import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, ExternalLink, Info, Loader2, RefreshCw, ShieldAlert, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { formatClinicDateTime } from "@/lib/clinic-time";

type IntegrationSettings = {
  enabled: boolean;
  smsEnabled: boolean;
  emailEnabled: boolean;
  configured: boolean;
  apiKeyHint: string;
  smsSender: string;
  emailSenderName: string;
  emailSenderEmail: string;
  emailListId: string;
  lastTestedAt: string | null;
  lastError: string;
};

export function UnisenderSettings() {
  const [settings, setSettings] = useState<IntegrationSettings | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const response = await fetch("/api/communication-integrations/unisender", { credentials: "same-origin" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Не удалось загрузить настройки UniSender");
      setSettings(body);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Ошибка загрузки");
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const save = async () => {
    if (!settings) return;
    setBusy(true);
    try {
      const response = await fetch("/api/communication-integrations/unisender", {
        method: "PUT",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...settings, apiKey }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Не удалось сохранить настройки");
      setSettings(body);
      setApiKey("");
      window.dispatchEvent(new Event("heew:unisender-status-changed"));
      toast.success("Настройки UniSender сохранены");
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : "Ошибка сохранения");
    } finally { setBusy(false); }
  };

  const test = async () => {
    setTesting(true);
    try {
      const response = await fetch("/api/communication-integrations/unisender/test", { method: "POST", credentials: "same-origin" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Проверка не пройдена");
      toast.success("UniSender подключён, API-ключ работает");
      await load();
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : "Ошибка проверки");
      await load();
    } finally { setTesting(false); }
  };

  const disconnect = async () => {
    if (!window.confirm("Отключить интеграцию с UniSender? Ключ API и настройки каналов будут сброшены.")) return;
    setBusy(true);
    try {
      const response = await fetch("/api/communication-integrations/unisender", { method: "DELETE", credentials: "same-origin" });
      if (!response.ok) throw new Error("Не удалось отключить UniSender");
      toast.success("Интеграция UniSender отключена");
      await load();
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : "Ошибка при отключении");
    } finally { setBusy(false); }
  };

  if (error) return (
    <Card>
      <CardHeader>
        <CardTitle>UniSender недоступен</CardTitle>
        <CardDescription>{error}</CardDescription>
      </CardHeader>
      <CardContent>
        <Button variant="outline" onClick={() => void load()}>Повторить</Button>
      </CardContent>
    </Card>
  );

  if (!settings) return (
    <div className="flex min-h-48 items-center justify-center">
      <Loader2 className="size-5 animate-spin text-muted-foreground" aria-label="Загрузка UniSender" />
    </div>
  );

  const isFullyActive = settings.enabled && settings.configured;

  return (
    <div className="space-y-6">
      <Card className="overflow-hidden border shadow-sm">
        <CardHeader className="border-b bg-muted/20">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <CardTitle className="text-lg font-semibold">UniSender клиники</CardTitle>
                <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-700 border border-sky-100">
                  SMS & Email
                </span>
                {isFullyActive ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 border border-emerald-100">
                    <CheckCircle2 className="size-3" />
                    [АКТИВНО]
                  </span>
                ) : (
                  <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-600 border border-zinc-200">
                    [НЕ НАСТРОЕНО]
                  </span>
                )}
              </div>
              <CardDescription className="mt-1">
                Отправка сервисных SMS-напоминаний о визитах, уведомлений о готовности анализов и выписок на Email.
              </CardDescription>
            </div>
            <a
              href="https://www.unisender.com/ru/"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-3 py-1.5 text-xs font-medium text-muted-foreground transition hover:bg-accent hover:text-foreground"
            >
              Личный кабинет UniSender
              <ExternalLink className="size-3" />
            </a>
          </div>
        </CardHeader>

        <CardContent className="space-y-6 pt-6">
          {/* Security & Status Banner */}
          <div className={`rounded-xl border p-4 text-xs leading-relaxed ${
            isFullyActive 
              ? "border-emerald-200 bg-emerald-50/50 text-emerald-950" 
              : "border-sky-200 bg-sky-50/50 text-sky-950"
          }`}>
            <div className="flex items-start gap-2.5">
              {isFullyActive ? (
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-600" />
              ) : (
                <Info className="mt-0.5 size-4 shrink-0 text-sky-600" />
              )}
              <div className="space-y-1">
                <div className="font-semibold text-sm">
                  {isFullyActive ? "Защищённое подключение активно" : "Интеграция ожидает подключения"}
                </div>
                <div className="text-muted-foreground text-xs">
                  {isFullyActive ? (
                    <>
                      API-ключ зашифрован в базе данных (AES-256-GCM) с подсказкой {settings.apiKeyHint}. 
                      {settings.lastTestedAt && (
                        <span> Последняя проверка: {formatClinicDateTime(settings.lastTestedAt)}.</span>
                      )}
                    </>
                  ) : (
                    "Ключ API получается в личном кабинете UniSender: Настройки аккаунта -> Интеграция и API -> Создать ключ доступа."
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Last Error Banner if present */}
          {settings.lastError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-4 text-xs text-rose-950">
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="mt-0.5 size-4 shrink-0 text-rose-600" />
                <div>
                  <div className="font-semibold">Ошибка связи с провайдером</div>
                  <div className="mt-0.5 text-rose-800">{settings.lastError}</div>
                </div>
              </div>
            </div>
          )}

          {/* Channel Activation Switches */}
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border bg-card p-4">
              <div className="flex items-center justify-between">
                <Label htmlFor="uni-enabled" className="font-semibold text-sm cursor-pointer">
                  Интеграция активна
                </Label>
                <Switch
                  id="uni-enabled"
                  checked={settings.enabled}
                  onCheckedChange={(enabled) => setSettings({ ...settings, enabled })}
                />
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Мастер-переключатель использования UniSender клиники.
              </p>
            </div>

            <div className="rounded-xl border bg-card p-4">
              <div className="flex items-center justify-between">
                <Label htmlFor="uni-sms" className="font-semibold text-sm cursor-pointer">
                  Канал SMS
                </Label>
                <Switch
                  id="uni-sms"
                  checked={settings.smsEnabled}
                  onCheckedChange={(smsEnabled) => setSettings({ ...settings, smsEnabled })}
                />
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Отправка SMS-напоминаний о записи и приёмах.
              </p>
            </div>

            <div className="rounded-xl border bg-card p-4">
              <div className="flex items-center justify-between">
                <Label htmlFor="uni-email" className="font-semibold text-sm cursor-pointer">
                  Канал Email
                </Label>
                <Switch
                  id="uni-email"
                  checked={settings.emailEnabled}
                  onCheckedChange={(emailEnabled) => setSettings({ ...settings, emailEnabled })}
                />
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Отправка электронных писем, результатов анализов и счетов.
              </p>
            </div>
          </div>

          {/* Configuration Form */}
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-medium">
                API-ключ UniSender {settings.apiKeyHint ? `(${settings.apiKeyHint})` : ""}
              </Label>
              <Input
                type="password"
                autoComplete="new-password"
                value={apiKey}
                onChange={(event) => setApiKey(event.target.value)}
                placeholder={settings.configured ? "Оставьте пустым без изменений" : "Вставьте ключ из кабинета"}
                className="font-mono text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-medium">SMS-отправитель (Альфа-имя)</Label>
              <Input
                value={settings.smsSender}
                onChange={(event) => setSettings({ ...settings, smsSender: event.target.value })}
                placeholder="Зарегистрированное имя, напр. VETCLINIC"
                className="text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-medium">Email отправителя</Label>
              <Input
                type="email"
                value={settings.emailSenderEmail}
                onChange={(event) => setSettings({ ...settings, emailSenderEmail: event.target.value })}
                placeholder="Подтверждённый адрес, напр. info@clinic.ru"
                className="text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-medium">Имя отправителя в письме</Label>
              <Input
                value={settings.emailSenderName}
                onChange={(event) => setSettings({ ...settings, emailSenderName: event.target.value })}
                placeholder="Название клиники, напр. Ветклиника «Айболит»"
                className="text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-medium">ID списка рассылки Email</Label>
              <Input
                value={settings.emailListId}
                onChange={(event) => setSettings({ ...settings, emailListId: event.target.value })}
                placeholder="Например, 123456"
                className="text-sm"
              />
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-5">
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => void save()} disabled={busy} className="min-w-32">
                {busy && <Loader2 className="mr-2 size-4 animate-spin" />}
                Сохранить
              </Button>
              <Button
                variant="outline"
                onClick={() => void test()}
                disabled={testing || busy || !settings.configured}
              >
                {testing ? (
                  <Loader2 className="mr-2 size-4 animate-spin" />
                ) : (
                  <RefreshCw className="mr-2 size-4" />
                )}
                Проверить подключение
              </Button>
            </div>

            {settings.configured && (
              <Button
                variant="ghost"
                onClick={() => void disconnect()}
                disabled={busy}
                className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
              >
                <Trash2 className="mr-1.5 size-4" />
                Сбросить параметры
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
