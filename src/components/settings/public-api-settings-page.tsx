import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Check,
  Copy,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldX,
  Webhook,
} from "lucide-react";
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
import { CustomSelect } from "@/components/ui/custom-select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  SETTINGS_BTN_DANGER,
  SETTINGS_BTN_PRIMARY,
  SETTINGS_BTN_SECONDARY,
  SettingsPageHeader,
  SettingsPanel,
  SettingsStatusDot,
} from "@/components/settings/settings-ui";

type Role = { id: number; code: string; name: string };
type Account = {
  id: string;
  name: string;
  status: string;
  roleId: number;
  roleName: string;
  activeTokens: number;
};
type Token = {
  id: string;
  serviceAccountId: string;
  name: string;
  prefix: string;
  scopes: string[];
  rateLimitPerMinute: number;
  dailyQuota: number;
  revokedAt?: string | null;
  lastUsedAt?: string | null;
};
type Hook = {
  id: string;
  serviceAccountId: string;
  name: string;
  url: string;
  events: string[];
  status: string;
};
type Delivery = {
  id: string;
  eventType: string;
  objectCode: string;
  status: string;
  attempts: number;
  responseStatus?: number | null;
  lastError?: string | null;
  createdAt: string;
};
type Admin = {
  roles: Role[];
  accounts: Account[];
  tokens: Token[];
  webhooks: Hook[];
  deliveries: Delivery[];
  allowedScopes: string[];
  allowedEvents: string[];
};

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", ...options });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(payload.error || payload.message || "Ошибка запроса");
  return payload;
}

export function PublicApiSettingsPage() {
  const [data, setData] = useState<Admin | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [accountName, setAccountName] = useState("");
  const [roleId, setRoleId] = useState("");
  const [tokenAccount, setTokenAccount] = useState("");
  const [tokenName, setTokenName] = useState("Основной токен");
  const [scopes, setScopes] = useState<string[]>([
    "schema:read",
    "objects:read",
  ]);
  const [rate, setRate] = useState("120");
  const [quota, setQuota] = useState("10000");
  const [hookAccount, setHookAccount] = useState("");
  const [hookName, setHookName] = useState("");
  const [hookUrl, setHookUrl] = useState("");
  const [events, setEvents] = useState<string[]>(["record.created"]);
  const [oneTime, setOneTime] = useState<{
    title: string;
    value: string;
  } | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<{
    kind: "token" | "webhook";
    id: string;
    name: string;
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await api<Admin>("/api/public-api/admin");
      setData(result);
      setError("");
      setRoleId((old) => old || String(result.roles[0]?.id || ""));
      setTokenAccount((old) => old || result.accounts[0]?.id || "");
      setHookAccount((old) => old || result.accounts[0]?.id || "");
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Не удалось загрузить настройки API",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Операция не выполнена");
    } finally {
      setBusy(false);
    }
  };

  const toggle = (
    list: string[],
    value: string,
    setter: (next: string[]) => void,
  ) =>
    setter(
      list.includes(value)
        ? list.filter((item) => item !== value)
        : [...list, value],
    );

  const copy = async () => {
    if (!oneTime) return;
    try {
      await navigator.clipboard.writeText(oneTime.value);
      toast.success("Скопировано");
    } catch {
      toast.error("Не удалось скопировать в буфер обмена");
    }
  };

  const roleOptions = useMemo(
    () => (data?.roles || []).map((r) => ({ value: String(r.id), label: r.name })),
    [data],
  );
  const accountOptions = useMemo(
    () => (data?.accounts || []).map((a) => ({ value: a.id, label: a.name })),
    [data],
  );

  if (loading && !data) {
    return (
      <div className="flex h-64 items-center justify-center gap-2 text-[13px] text-[#525866]">
        <Loader2 className="size-4 animate-spin" />
        Загрузка настроек API…
      </div>
    );
  }

  if (error && !data) {
    return (
      <SettingsPanel>
        <div className="flex min-h-48 flex-col items-center justify-center gap-3 text-center">
          <AlertCircle className="size-6 text-[#B42318]" />
          <p className="text-[13px] text-[#111318]">{error}</p>
          <button
            type="button"
            className={SETTINGS_BTN_SECONDARY}
            onClick={() => void load()}
          >
            Повторить
          </button>
        </div>
      </SettingsPanel>
    );
  }

  if (!data) return null;

  return (
    <div className="min-w-0 space-y-5">
      <SettingsPageHeader
        title="Внешний API"
        description="Версионированный REST API (/api/v1), сервисные аккаунты, токены и вебхуки с подписью HMAC-SHA256."
        actions={
          <button
            type="button"
            className={SETTINGS_BTN_SECONDARY}
            onClick={() => void load()}
          >
            <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} />
            Обновить
          </button>
        }
      />

      {oneTime && (
        <SettingsPanel
          title={oneTime.title}
          description="Значение показывается один раз. Сохраните его в защищённом хранилище."
          className="border-[#0F766E]/40"
        >
          <div className="flex flex-wrap gap-2">
            <Input
              readOnly
              value={oneTime.value}
              className="h-9 flex-1 font-mono text-[12px]"
            />
            <button
              type="button"
              className={SETTINGS_BTN_PRIMARY}
              onClick={() => void copy()}
            >
              <Copy className="size-3.5" />
              Копировать
            </button>
            <button
              type="button"
              className={SETTINGS_BTN_SECONDARY}
              onClick={() => setOneTime(null)}
            >
              <Check className="size-3.5" />
              Готово
            </button>
          </div>
        </SettingsPanel>
      )}

      <SettingsPanel
        title="Сервисные аккаунты"
        description="Каждая внешняя интеграция работает от имени роли клиники — ограничения по объектам и полям действуют автоматически."
      >
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-[1fr_220px_auto]">
            <Input
              aria-label="Название сервисного аккаунта"
              value={accountName}
              onChange={(e) => setAccountName(e.target.value)}
              placeholder="Например, Интеграция с лабораторией"
              className="h-9 border-[#E4E7EC] text-[13px]"
            />
            <CustomSelect
              value={roleId}
              onChange={setRoleId}
              options={roleOptions}
              placeholder="Выберите роль"
              ariaLabel="Роль сервисного аккаунта"
            />
            <button
              type="button"
              className={SETTINGS_BTN_PRIMARY}
              disabled={busy || !accountName.trim() || !roleId}
              onClick={() =>
                void run(async () => {
                  await api("/api/public-api/service-accounts", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      name: accountName,
                      roleId: Number(roleId),
                    }),
                  });
                  setAccountName("");
                  await load();
                  toast.success("Сервисный аккаунт создан");
                })
              }
            >
              Создать
            </button>
          </div>
          {data.accounts.length === 0 ? (
            <p className="py-4 text-center text-[13px] text-[#525866]">
              Сервисных аккаунтов пока нет.
            </p>
          ) : (
            <div className="divide-y divide-[#EEF0F3] rounded-lg border border-[#E4E7EC]">
              {data.accounts.map((account) => (
                <div
                  key={account.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
                >
                  <div>
                    <p className="text-[13px] font-medium text-[#111318]">
                      {account.name}
                    </p>
                    <p className="text-[12px] text-[#525866]">
                      Роль: {account.roleName} · активных токенов:{" "}
                      <span className="tabular-nums">{account.activeTokens}</span>
                    </p>
                  </div>
                  <SettingsStatusDot tone="active" label="Активен" />
                </div>
              ))}
            </div>
          )}
        </div>
      </SettingsPanel>

      <SettingsPanel
        title="API-токены"
        description="Токен хранится в виде хеша SHA-256. Области доступа ограничивают, но не расширяют права роли."
      >
        <div className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-[12px] font-medium text-[#525866]">
                Сервисный аккаунт
              </Label>
              <CustomSelect
                value={tokenAccount}
                onChange={setTokenAccount}
                options={accountOptions}
                placeholder="Выберите аккаунт"
                ariaLabel="Сервисный аккаунт токена"
              />
            </div>
            <div className="space-y-1.5">
              <Label
                htmlFor="token-name"
                className="text-[12px] font-medium text-[#525866]"
              >
                Название токена
              </Label>
              <Input
                id="token-name"
                value={tokenName}
                onChange={(e) => setTokenName(e.target.value)}
                placeholder="Основной токен"
                className="h-9 border-[#E4E7EC] text-[13px]"
              />
            </div>
            <div className="space-y-1.5">
              <Label
                htmlFor="token-rate"
                className="text-[12px] font-medium text-[#525866]"
              >
                Лимит запросов в минуту
              </Label>
              <Input
                id="token-rate"
                type="number"
                min="1"
                max="600"
                value={rate}
                onChange={(e) => setRate(e.target.value)}
                className="h-9 border-[#E4E7EC] text-[13px] tabular-nums"
              />
            </div>
            <div className="space-y-1.5">
              <Label
                htmlFor="token-quota"
                className="text-[12px] font-medium text-[#525866]"
              >
                Суточная квота
              </Label>
              <Input
                id="token-quota"
                type="number"
                min="1"
                value={quota}
                onChange={(e) => setQuota(e.target.value)}
                className="h-9 border-[#E4E7EC] text-[13px] tabular-nums"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {data.allowedScopes.map((scope) => (
              <label
                key={scope}
                className="flex cursor-pointer items-center gap-2 rounded-lg border border-[#E4E7EC] bg-[#FAFBFB] px-3 py-1.5 text-[12px] text-[#111318]"
              >
                <input
                  type="checkbox"
                  checked={scopes.includes(scope)}
                  onChange={() => toggle(scopes, scope, setScopes)}
                />
                {scope}
              </label>
            ))}
          </div>

          <button
            type="button"
            className={SETTINGS_BTN_PRIMARY}
            disabled={busy || !tokenAccount || !scopes.length}
            onClick={() =>
              void run(async () => {
                const result = await api<{ token: Token & { token: string } }>(
                  `/api/public-api/service-accounts/${tokenAccount}/tokens`,
                  {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      name: tokenName,
                      scopes,
                      rateLimitPerMinute: Number(rate),
                      dailyQuota: Number(quota),
                    }),
                  },
                );
                setOneTime({
                  title: "Новый API-токен",
                  value: result.token.token,
                });
                await load();
                toast.success("Токен создан");
              })
            }
          >
            <KeyRound className="size-3.5" />
            Создать токен
          </button>

          {data.tokens.length > 0 && (
            <div className="divide-y divide-[#EEF0F3] rounded-lg border border-[#E4E7EC]">
              {data.tokens.map((token) => (
                <div
                  key={token.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
                >
                  <div>
                    <p className="text-[13px] font-medium text-[#111318]">
                      {token.name}{" "}
                      <span className="font-mono text-[11px] text-[#868C98]">
                        {token.prefix}…
                      </span>
                    </p>
                    <p className="text-[12px] tabular-nums text-[#525866]">
                      {token.scopes.join(", ")} · {token.rateLimitPerMinute}/мин
                      · {token.dailyQuota}/сутки
                    </p>
                  </div>
                  {token.revokedAt ? (
                    <SettingsStatusDot tone="neutral" label="Отозван" />
                  ) : (
                    <button
                      type="button"
                      className={SETTINGS_BTN_DANGER}
                      onClick={() =>
                        setConfirmTarget({
                          kind: "token",
                          id: token.id,
                          name: token.name,
                        })
                      }
                    >
                      <ShieldX className="size-3.5" />
                      Отозвать
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </SettingsPanel>

      <SettingsPanel
        title="Вебхуки"
        description="HTTPS-адрес проверяется на безопасность; события подписываются HMAC-SHA256, доставки повторяются и журналируются."
      >
        <div className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2">
            <CustomSelect
              value={hookAccount}
              onChange={setHookAccount}
              options={accountOptions}
              placeholder="Выберите сервисный аккаунт"
              ariaLabel="Сервисный аккаунт вебхука"
            />
            <Input
              value={hookName}
              onChange={(e) => setHookName(e.target.value)}
              placeholder="Название вебхука"
              className="h-9 border-[#E4E7EC] text-[13px]"
            />
            <Input
              className="h-9 border-[#E4E7EC] text-[13px] md:col-span-2"
              type="url"
              value={hookUrl}
              onChange={(e) => setHookUrl(e.target.value)}
              placeholder="https://example.org/heew-webhook"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            {data.allowedEvents.map((event) => (
              <label
                key={event}
                className="flex cursor-pointer items-center gap-2 rounded-lg border border-[#E4E7EC] bg-[#FAFBFB] px-3 py-1.5 text-[12px] text-[#111318]"
              >
                <input
                  type="checkbox"
                  checked={events.includes(event)}
                  onChange={() => toggle(events, event, setEvents)}
                />
                {event}
              </label>
            ))}
          </div>
          <button
            type="button"
            className={SETTINGS_BTN_PRIMARY}
            disabled={
              busy || !hookAccount || !hookName || !hookUrl || !events.length
            }
            onClick={() =>
              void run(async () => {
                const result = await api<{ webhook: Hook & { secret: string } }>(
                  "/api/public-api/webhooks",
                  {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      serviceAccountId: hookAccount,
                      name: hookName,
                      url: hookUrl,
                      events,
                    }),
                  },
                );
                setOneTime({
                  title: "Секрет подписи вебхука",
                  value: result.webhook.secret,
                });
                setHookName("");
                setHookUrl("");
                await load();
                toast.success("Вебхук создан");
              })
            }
          >
            <Webhook className="size-3.5" />
            Создать вебхук
          </button>

          {data.webhooks.length === 0 ? (
            <p className="py-4 text-center text-[13px] text-[#525866]">
              Вебхуков пока нет.
            </p>
          ) : (
            <div className="divide-y divide-[#EEF0F3] rounded-lg border border-[#E4E7EC]">
              {data.webhooks.map((hook) => (
                <div
                  key={hook.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="text-[13px] font-medium text-[#111318]">
                      {hook.name}
                    </p>
                    <p className="truncate text-[12px] text-[#525866]">
                      {hook.url} · {hook.events.join(", ")}
                    </p>
                  </div>
                  {hook.status === "active" ? (
                    <button
                      type="button"
                      className={SETTINGS_BTN_DANGER}
                      onClick={() =>
                        setConfirmTarget({
                          kind: "webhook",
                          id: hook.id,
                          name: hook.name,
                        })
                      }
                    >
                      Выключить
                    </button>
                  ) : (
                    <SettingsStatusDot tone="neutral" label="Выключен" />
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </SettingsPanel>

      <SettingsPanel
        title="Журнал доставок"
        description="Последние 100 попыток отправки событий без содержимого секретов."
        contentClassName="p-0"
      >
        {data.deliveries.length === 0 ? (
          <p className="py-10 text-center text-[13px] text-[#525866]">
            Доставок пока нет.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-[13px]">
              <thead>
                <tr className="border-b border-[#EEF0F3] bg-[#FAFBFB] text-left text-[11px] font-medium text-[#868C98]">
                  <th className="px-4 py-2.5">Событие</th>
                  <th className="px-4 py-2.5">Объект</th>
                  <th className="px-4 py-2.5">Статус</th>
                  <th className="px-4 py-2.5">Попытки</th>
                  <th className="px-4 py-2.5">HTTP / ошибка</th>
                  <th className="px-4 py-2.5">Дата</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF0F3]">
                {data.deliveries.map((item) => (
                  <tr key={item.id} className="hover:bg-[#FAFBFB]">
                    <td className="px-4 py-2.5 text-[#111318]">
                      {item.eventType}
                    </td>
                    <td className="px-4 py-2.5 text-[#525866]">
                      {item.objectCode}
                    </td>
                    <td className="px-4 py-2.5">
                      <SettingsStatusDot
                        tone={
                          item.status === "delivered"
                            ? "active"
                            : item.status === "failed"
                              ? "risk"
                              : "neutral"
                        }
                        label={item.status}
                      />
                    </td>
                    <td className="px-4 py-2.5 tabular-nums text-[#525866]">
                      {item.attempts}
                    </td>
                    <td className="max-w-64 truncate px-4 py-2.5 text-[#525866]">
                      {item.responseStatus || item.lastError || "—"}
                    </td>
                    <td className="px-4 py-2.5 tabular-nums text-[#525866]">
                      {new Date(item.createdAt).toLocaleString("ru-RU")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SettingsPanel>

      <AlertDialog
        open={Boolean(confirmTarget)}
        onOpenChange={(isOpen) => !isOpen && setConfirmTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmTarget?.kind === "token"
                ? "Отозвать API-токен?"
                : "Выключить вебхук?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmTarget?.kind === "token"
                ? `Токен «${confirmTarget.name}» перестанет работать немедленно. Это действие необратимо.`
                : `Вебхук «${confirmTarget?.name}» перестанет получать события.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (!confirmTarget) return;
                const target = confirmTarget;
                setConfirmTarget(null);
                void run(async () => {
                  if (target.kind === "token") {
                    await api(`/api/public-api/tokens/${target.id}/revoke`, {
                      method: "POST",
                    });
                    toast.success("Токен отозван");
                  } else {
                    await api(
                      `/api/public-api/webhooks/${target.id}/deactivate`,
                      { method: "POST" },
                    );
                    toast.success("Вебхук выключен");
                  }
                  await load();
                });
              }}
            >
              {confirmTarget?.kind === "token" ? "Отозвать" : "Выключить"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
