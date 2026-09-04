import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  Check,
  CheckCircle2,
  Mail,
  RefreshCw,
  Send,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

interface SmtpSettings {
  configured: boolean;
  host: string;
  port: number;
  secure: boolean;
  username: string;
  hasPassword: boolean;
  fromName: string;
  fromEmail: string;
  isActive: boolean;
  updatedAt?: string;
}

export function ClinicSmtpSettingsCard() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  const [form, setForm] = useState<SmtpSettings>({
    configured: false,
    host: "",
    port: 465,
    secure: true,
    username: "",
    hasPassword: false,
    fromName: "",
    fromEmail: "",
    isActive: true,
  });
  const [passwordInput, setPasswordInput] = useState("");

  const loadSettings = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch("/api/clinic/smtp");
      if (!res.ok) throw new Error("Не удалось загрузить настройки SMTP");
      const json = await res.json();
      setForm(json);
    } catch (err: any) {
      toast.error(err.message || "Ошибка загрузки");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setTestResult(null);
    try {
      const res = await fetch("/api/clinic/smtp", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          host: form.host,
          port: form.port,
          secure: form.secure,
          username: form.username,
          password: passwordInput || undefined,
          fromName: form.fromName,
          fromEmail: form.fromEmail,
          isActive: form.isActive,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Ошибка сохранения настроек");

      setForm(json);
      setPasswordInput("");
      toast.success("Настройки корпоративной почты успешно сохранены");
    } catch (err: any) {
      toast.error(err.message || "Ошибка сохранения");
    } finally {
      setSaving(false);
    }
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await fetch("/api/clinic/smtp/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          host: form.host,
          port: form.port,
          secure: form.secure,
          username: form.username,
          password: passwordInput || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Ошибка проверки SMTP");

      setTestResult({ ok: true, message: json.message || "Соединение успешно установлено" });
      toast.success("Соединение с почтовым сервером успешно установлено");
    } catch (err: any) {
      setTestResult({ ok: false, message: err.message || "Не удалось подключиться к SMTP" });
      toast.error(err.message || "Ошибка проверки соединения");
    } finally {
      setTesting(false);
    }
  };

  if (loading) {
    return (
      <Card>
        <CardContent className="flex items-center justify-center p-8">
          <RefreshCw className="size-5 animate-spin text-muted-foreground" />
          <span className="ml-2 text-xs text-muted-foreground">Загрузка настроек SMTP…</span>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="shadow-sm">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex size-8 items-center justify-center rounded-lg bg-sky-500/10 text-sky-600 dark:text-sky-400">
              <Mail className="size-4" />
            </span>
            <div>
              <CardTitle className="text-base font-semibold">Корпоративная почта (SMTP)</CardTitle>
              <CardDescription className="text-xs">
                Отправка доступов в кабинет, чеков и уведомлений от имени клиники
              </CardDescription>
            </div>
          </div>

          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold border ${
              form.configured && form.isActive
                ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                : "border-zinc-200 bg-zinc-100 text-zinc-600 dark:border-zinc-800 dark:bg-zinc-800 dark:text-zinc-400"
            }`}
          >
            {form.configured && form.isActive ? "[ПОДКЛЮЧЕН]" : "[НЕ НАСТРОЕН]"}
          </span>
        </div>
      </CardHeader>

      <CardContent>
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Сервер исходящей почты (SMTP Host)</Label>
              <Input
                placeholder="smtp.yandex.ru, smtp.mail.ru"
                value={form.host}
                onChange={(e) => setForm({ ...form, host: e.target.value })}
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <Label className="text-xs">Порт</Label>
                <Input
                  type="number"
                  placeholder="465"
                  value={form.port}
                  onChange={(e) => setForm({ ...form, port: Number(e.target.value) || 465 })}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs">Шифрование</Label>
                <div className="flex h-9 items-center gap-2 rounded-md border px-3">
                  <Switch
                    id="secure-switch"
                    checked={form.secure}
                    onCheckedChange={(val) => setForm({ ...form, secure: val })}
                  />
                  <Label htmlFor="secure-switch" className="cursor-pointer text-xs">
                    {form.secure ? "SSL (465)" : "TLS (587)"}
                  </Label>
                </div>
              </div>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Логин / Email аккаунта</Label>
              <Input
                placeholder="info@yourclinic.ru"
                value={form.username}
                onChange={(e) => setForm({ ...form, username: e.target.value })}
                required
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between">
                <Label className="text-xs">Пароль / Пароль приложения</Label>
                {form.hasPassword && !passwordInput && (
                  <span className="text-[10px] text-emerald-600">Сохранён в зашифрованном виде</span>
                )}
              </div>
              <Input
                type="password"
                placeholder={form.hasPassword ? "•••••••• (оставьте пустым для сохранения)" : "Введите пароль"}
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                required={!form.hasPassword}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Имя отправителя</Label>
              <Input
                placeholder="Ветеринарный госпиталь Айболит"
                value={form.fromName}
                onChange={(e) => setForm({ ...form, fromName: e.target.value })}
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Email отправителя (From)</Label>
              <Input
                placeholder="noreply@yourclinic.ru"
                value={form.fromEmail}
                onChange={(e) => setForm({ ...form, fromEmail: e.target.value })}
                required
              />
            </div>
          </div>

          <div className="flex items-center justify-between rounded-lg border p-3">
            <div className="space-y-0.5">
              <Label className="text-xs font-semibold">Использовать почту для отправки сообщений</Label>
              <p className="text-[11px] text-muted-foreground">
                При включении все приглашения в кабинет и квитанции будут уходить через ваш почтовый ящик
              </p>
            </div>
            <Switch
              checked={form.isActive}
              onCheckedChange={(val) => setForm({ ...form, isActive: val })}
            />
          </div>

          {testResult && (
            <div
              className={`flex items-start gap-2.5 rounded-lg border p-3 text-xs ${
                testResult.ok
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
                  : "border-destructive/20 bg-destructive/10 text-destructive"
              }`}
            >
              {testResult.ok ? (
                <CheckCircle2 className="size-4 shrink-0 text-emerald-600 mt-0.5" />
              ) : (
                <XCircle className="size-4 shrink-0 text-destructive mt-0.5" />
              )}
              <div className="flex-1">
                <span className="font-semibold">{testResult.ok ? "Успешно:" : "Ошибка соединения:"} </span>
                <span>{testResult.message}</span>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5 text-xs"
              disabled={testing || saving || !form.host || !form.username}
              onClick={() => void handleTestConnection()}
            >
              {testing ? <RefreshCw className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
              Проверить соединение
            </Button>

            <Button
              type="submit"
              size="sm"
              className="bg-emerald-600 text-white hover:bg-emerald-700"
              disabled={saving}
            >
              {saving ? <RefreshCw className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
              Сохранить настройки
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
