import { useCallback, useEffect, useState } from "react";
import { ExternalLink, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  SETTINGS_BTN_PRIMARY,
  SETTINGS_BTN_SECONDARY,
  SettingsPanel,
  SettingsStatusDot,
} from "@/components/settings/settings-ui";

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
      const response = await fetch("/api/communication-integrations/unisender", {
        credentials: "same-origin",
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok)
        throw new Error(body.error || "Не удалось загрузить настройки UniSender");
      setSettings(body);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Ошибка загрузки");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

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
      if (!response.ok)
        throw new Error(body.error || "Не удалось сохранить настройки");
      setSettings(body);
      setApiKey("");
      window.dispatchEvent(new Event("heew:unisender-status-changed"));
      toast.success("Настройки UniSender сохранены");
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : "Ошибка сохранения");
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setBusy(true);
    try {
      const response = await fetch(
        "/api/communication-integrations/unisender/test",
        { method: "POST", credentials: "same-origin" },
      );
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Проверка не пройдена");
      toast.success("UniSender подключён, API-ключ работает");
      await load();
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : "Ошибка проверки");
    } finally {
      setBusy(false);
    }
  };

  if (error) {
    return (
      <SettingsPanel
        title="UniSender недоступен"
        description={error}
        actions={
          <button
            type="button"
            className={SETTINGS_BTN_SECONDARY}
            onClick={() => void load()}
          >
            Повторить
          </button>
        }
      >
        <p className="text-[13px] text-[#525866]">
          Проверьте подключение к серверу и попробуйте снова.
        </p>
      </SettingsPanel>
    );
  }

  if (!settings) {
    return (
      <div className="flex min-h-48 items-center justify-center gap-2 text-[13px] text-[#525866]">
        <Loader2 className="size-4 animate-spin" aria-label="Загрузка UniSender" />
        Загрузка настроек…
      </div>
    );
  }

  const statusTone = settings.lastError
    ? "risk"
    : settings.enabled && settings.configured
      ? "active"
      : "neutral";
  const statusLabel = settings.lastError
    ? "Ошибка проверки"
    : settings.enabled && settings.configured
      ? "Подключён"
      : settings.configured
        ? "Выключен"
        : "Не настроен";

  return (
    <SettingsPanel
      title="UniSender — SMS и Email"
      description="Отправка напоминаний и рассылок оплачивается напрямую в UniSender. API-ключ хранится в зашифрованном виде."
      actions={
        <div className="flex items-center gap-3">
          <SettingsStatusDot tone={statusTone} label={statusLabel} />
          <a
            href="https://www.unisender.com/ru/"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-[12px] font-medium text-[#525866] hover:text-[#111318]"
          >
            Личный кабинет
            <ExternalLink className="size-3" />
          </a>
        </div>
      }
    >
      <div className="space-y-5">
        <div className="flex flex-wrap gap-6 rounded-lg border border-[#EEF0F3] bg-[#FAFBFB] px-4 py-3">
          <Toggle
            label="Интеграция включена"
            checked={settings.enabled}
            onChange={(enabled) => setSettings({ ...settings, enabled })}
          />
          <Toggle
            label="SMS-уведомления"
            checked={settings.smsEnabled}
            onChange={(smsEnabled) => setSettings({ ...settings, smsEnabled })}
          />
          <Toggle
            label="Email-рассылки"
            checked={settings.emailEnabled}
            onChange={(emailEnabled) =>
              setSettings({ ...settings, emailEnabled })
            }
          />
        </div>

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <Field
            label={`API-ключ${settings.apiKeyHint ? ` (${settings.apiKeyHint})` : ""}`}
          >
            <Input
              type="password"
              autoComplete="new-password"
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              placeholder={
                settings.configured
                  ? "Оставьте пустым, чтобы сохранить текущий"
                  : "Вставьте ключ из UniSender"
              }
              className="h-9 border-[#E4E7EC] text-[13px]"
            />
          </Field>
          <Field label="SMS-отправитель">
            <Input
              value={settings.smsSender}
              onChange={(event) =>
                setSettings({ ...settings, smsSender: event.target.value })
              }
              placeholder="Зарегистрированное альфа-имя"
              className="h-9 border-[#E4E7EC] text-[13px]"
            />
          </Field>
          <Field label="Email отправителя">
            <Input
              type="email"
              value={settings.emailSenderEmail}
              onChange={(event) =>
                setSettings({
                  ...settings,
                  emailSenderEmail: event.target.value,
                })
              }
              placeholder="Подтверждённый адрес"
              className="h-9 border-[#E4E7EC] text-[13px]"
            />
          </Field>
          <Field label="Имя email-отправителя">
            <Input
              value={settings.emailSenderName}
              onChange={(event) =>
                setSettings({
                  ...settings,
                  emailSenderName: event.target.value,
                })
              }
              placeholder="Название клиники"
              className="h-9 border-[#E4E7EC] text-[13px]"
            />
          </Field>
          <Field label="ID списка email">
            <Input
              value={settings.emailListId}
              onChange={(event) =>
                setSettings({ ...settings, emailListId: event.target.value })
              }
              placeholder="Например, 123456"
              className="h-9 border-[#E4E7EC] text-[13px]"
            />
          </Field>
        </div>

        {settings.lastError && (
          <div className="rounded-lg border border-[#FECDCA] bg-[#FEF3F2] px-3.5 py-2.5 text-[12px] text-[#B42318]">
            Последняя проверка: {settings.lastError}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            className={SETTINGS_BTN_PRIMARY}
            onClick={() => void save()}
            disabled={busy}
          >
            {busy && <Loader2 className="size-3.5 animate-spin" />}
            Сохранить
          </button>
          <button
            type="button"
            className={SETTINGS_BTN_SECONDARY}
            onClick={() => void test()}
            disabled={busy || !settings.configured}
          >
            Проверить подключение
          </button>
        </div>
      </div>
    </SettingsPanel>
  );
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <Label className="cursor-pointer gap-2 text-[13px] font-medium text-[#111318]">
      <Switch checked={checked} onCheckedChange={onChange} />
      {label}
    </Label>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-[12px] font-medium text-[#525866]">{label}</Label>
      {children}
    </div>
  );
}
