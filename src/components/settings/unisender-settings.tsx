import { useCallback, useEffect, useState } from "react";
import { ExternalLink, Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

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
    setBusy(true);
    try {
      const response = await fetch("/api/communication-integrations/unisender/test", { method: "POST", credentials: "same-origin" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Проверка не пройдена");
      toast.success("UniSender подключён, API-ключ работает");
      await load();
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : "Ошибка проверки");
    } finally { setBusy(false); }
  };

  if (error) return <Card><CardHeader><CardTitle>UniSender недоступен</CardTitle><CardDescription>{error}</CardDescription></CardHeader><CardContent><Button variant="outline" onClick={() => void load()}>Повторить</Button></CardContent></Card>;
  if (!settings) return <div className="flex min-h-48 items-center justify-center"><Loader2 className="size-5 animate-spin" aria-label="Загрузка UniSender" /></div>;

  return <Card>
    <CardHeader>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div><CardTitle className="flex items-center gap-2"><ShieldCheck className="size-4" />UniSender клиники</CardTitle><CardDescription>SMS и email оплачиваются напрямую в UniSender. Heew хранит API-ключ только в зашифрованном виде.</CardDescription></div>
        <a href="https://www.unisender.com/ru/" target="_blank" rel="noreferrer" className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">Личный кабинет<ExternalLink className="size-3" /></a>
      </div>
    </CardHeader>
    <CardContent className="space-y-5">
      <div className="flex flex-wrap gap-5"><Toggle label="Интеграция включена" checked={settings.enabled} onChange={(enabled) => setSettings({ ...settings, enabled })} /><Toggle label="SMS" checked={settings.smsEnabled} onChange={(smsEnabled) => setSettings({ ...settings, smsEnabled })} /><Toggle label="Email" checked={settings.emailEnabled} onChange={(emailEnabled) => setSettings({ ...settings, emailEnabled })} /></div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Field label={`API-ключ${settings.apiKeyHint ? ` (${settings.apiKeyHint})` : ""}`}><Input type="password" autoComplete="new-password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} placeholder={settings.configured ? "Оставьте пустым, чтобы сохранить текущий" : "Вставьте ключ из UniSender"} /></Field>
        <Field label="SMS-отправитель"><Input value={settings.smsSender} onChange={(event) => setSettings({ ...settings, smsSender: event.target.value })} placeholder="Зарегистрированное альфа-имя" /></Field>
        <Field label="Email отправителя"><Input type="email" value={settings.emailSenderEmail} onChange={(event) => setSettings({ ...settings, emailSenderEmail: event.target.value })} placeholder="Подтверждённый адрес" /></Field>
        <Field label="Имя email-отправителя"><Input value={settings.emailSenderName} onChange={(event) => setSettings({ ...settings, emailSenderName: event.target.value })} placeholder="Название клиники" /></Field>
        <Field label="ID списка email"><Input value={settings.emailListId} onChange={(event) => setSettings({ ...settings, emailListId: event.target.value })} placeholder="Например, 123456" /></Field>
      </div>
      {settings.lastError && <p className="text-sm text-destructive">Последняя проверка: {settings.lastError}</p>}
      <div className="flex flex-wrap gap-2"><Button onClick={() => void save()} disabled={busy}>Сохранить</Button><Button variant="outline" onClick={() => void test()} disabled={busy || !settings.configured}>Проверить подключение</Button></div>
    </CardContent>
  </Card>;
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) { return <Label className="gap-2"><Switch checked={checked} onCheckedChange={onChange} />{label}</Label>; }
function Field({ label, children }: { label: string; children: React.ReactNode }) { return <div className="space-y-2"><Label>{label}</Label>{children}</div>; }
