import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertCircle,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Globe,
  KeyRound,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Terminal,
  Trash2,
  Webhook,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

type Role = { id: number; code: string; name: string };
type Account = { id: string; name: string; status: string; roleId: number; roleName: string; activeTokens: number };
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
  createdAt?: string | null;
};
type Hook = { id: string; serviceAccountId: string; name: string; url: string; events: string[]; status: string; createdAt?: string | null };
type Delivery = { id: string; eventType: string; objectCode: string; status: string; attempts: number; responseStatus?: number | null; lastError?: string | null; createdAt: string };
type Admin = { roles: Role[]; accounts: Account[]; tokens: Token[]; webhooks: Hook[]; deliveries: Delivery[]; allowedScopes: string[]; allowedEvents: string[] };

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", ...options });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || payload.message || "Ошибка запроса");
  return payload;
}

const selectClass = "h-9 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

const EVENT_LABELS: Record<string, string> = {
  "record.created": "Создание записи",
  "record.updated": "Изменение данных",
  "record.deactivated": "Архивация / деактивация",
  "record.restored": "Восстановление из архива",
};

const SCOPE_INFO: Record<string, { label: string; desc: string }> = {
  "schema:read": { label: "Чтение метаданных", desc: "Доступ к списку объектов и структуре полей клиники" },
  "objects:read": { label: "Чтение данных", desc: "Чтение пациентов, медкарточек, счетов и расписания" },
  "objects:write": { label: "Запись и изменение", desc: "Создание и обновление записей через API" },
};

const RATE_PRESETS = [
  { label: "Стандартный (120/мин, 10 000/день)", rate: "120", quota: "10000", desc: "Для онлайн-виджетов сайта, чат-ботов и внешних сервисов" },
  { label: "Высоконагруженный (300/мин, 50 000/день)", rate: "300", quota: "50000", desc: "Для интеграций с внешними лабораториями (Инвитро, VetUnion)" },
  { label: "Внутренний (600/мин, 100 000/день)", rate: "600", quota: "100000", desc: "Для серверов синхронизации 1С и локальных скриптов клиники" },
];

export function PublicApiSettingsPage() {
  const [data, setData] = useState<Admin | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useState("integrations");

  // Account creation form/modal
  const [accountDialogOpen, setAccountDialogOpen] = useState(false);
  const [accountName, setAccountName] = useState("");
  const [roleId, setRoleId] = useState("");

  // Token creation dialog
  const [tokenDialogOpen, setTokenDialogOpen] = useState(false);
  const [tokenAccount, setTokenAccount] = useState("");
  const [tokenName, setTokenName] = useState("Основной токен");
  const [scopes, setScopes] = useState<string[]>(["schema:read", "objects:read"]);
  const [selectedPreset, setSelectedPreset] = useState(0);
  const [rate, setRate] = useState("120");
  const [quota, setQuota] = useState("10000");

  // Webhook creation form
  const [hookDialogOpen, setHookDialogOpen] = useState(false);
  const [hookAccount, setHookAccount] = useState("");
  const [hookName, setHookName] = useState("");
  const [hookUrl, setHookUrl] = useState("");
  const [events, setEvents] = useState<string[]>(["record.created", "record.updated"]);

  // Secret revelation modal (one-time)
  const [oneTime, setOneTime] = useState<{ title: string; subtitle: string; value: string } | null>(null);

  // Deliveries search & filter
  const [deliverySearch, setDeliverySearch] = useState("");
  const [deliveryFilter, setDeliveryFilter] = useState<"all" | "success" | "error">("all");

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
      setError(e instanceof Error ? e.message : "Не удалось загрузить настройки API");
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

  const toggle = (list: string[], value: string, setter: (next: string[]) => void) =>
    setter(list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);

  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    toast.success("Скопировано в буфер обмена");
  };

  // Quickstart preset handler
  const applyPresetAccount = async (name: string, roleCode: string) => {
    if (!data) return;
    const targetRole = data.roles.find((r) => r.code === roleCode) || data.roles[0];
    if (!targetRole) return;

    const existing = data.accounts.find((a) => a.name.toLowerCase() === name.toLowerCase());
    if (existing) {
      if (existing.status === "revoked") {
        await run(async () => {
          await api("/api/public-api/service-accounts", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name, roleId: targetRole.id, reuseExisting: true }),
          });
          await load();
          toast.success(`Интеграция «${name}» восстановлена`);
          setTokenAccount(existing.id);
          setTokenDialogOpen(true);
        });
        return;
      }
      setTokenAccount(existing.id);
      setTokenDialogOpen(true);
      toast.info(`Интеграция «${name}» уже подключена. Открыт выпуск ключа API.`);
      return;
    }

    await run(async () => {
      const created = await api<{ account: { id: string } }>("/api/public-api/service-accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, roleId: targetRole.id }),
      });
      await load();
      toast.success(`Интеграция «${name}» создана с ролью «${targetRole.name}»`);
      if (created?.account?.id) {
        setTokenAccount(created.account.id);
        setTokenDialogOpen(true);
      }
    });
  };

  if (loading && !data) {
    return (
      <div className="flex h-64 items-center justify-center gap-2 text-muted-foreground">
        <Loader2 className="size-5 animate-spin" />
        Загрузка параметров API…
      </div>
    );
  }

  if (error && !data) {
    return (
      <Card>
        <CardContent className="flex min-h-52 flex-col items-center justify-center gap-3 text-center">
          <AlertCircle className="size-6 text-destructive" />
          <p className="text-sm text-destructive">{error}</p>
          <Button variant="outline" onClick={() => void load()}>
            Повторить
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (!data) return null;

  const activeTokensCount = data.tokens.filter((t) => !t.revokedAt).length;
  const activeHooksCount = data.webhooks.filter((h) => h.status === "active").length;

  const filteredDeliveries = data.deliveries.filter((d) => {
    if (deliverySearch) {
      const q = deliverySearch.toLowerCase();
      const match = d.eventType.toLowerCase().includes(q) || d.objectCode.toLowerCase().includes(q) || String(d.responseStatus || "").includes(q);
      if (!match) return false;
    }
    if (deliveryFilter === "success") return (d.responseStatus && d.responseStatus >= 200 && d.responseStatus < 300) || d.status === "delivered";
    if (deliveryFilter === "error") return (d.responseStatus && d.responseStatus >= 400) || d.status === "failed";
    return true;
  });

  return (
    <div className="min-w-0 space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Публичный API и интеграции</h1>
          <p className="text-sm text-muted-foreground">
            Безопасный доступ к данным клиники для виджетов записи, лабораторий, 1С и внешних сервисов с ролевой изоляцией данных.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} />
            Обновить
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => window.open("/api/v1/openapi.json", "_blank")}
            title="Открыть OpenAPI спецификацию"
          >
            <ExternalLink className="size-4" />
            OpenAPI
          </Button>
          <Button size="sm" onClick={() => setAccountDialogOpen(true)}>
            <Plus className="size-4" />
            Новая интеграция
          </Button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="rounded-xl border bg-card p-4 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
              <Building2 className="size-5" />
            </div>
            <div>
              <div className="text-2xl font-bold">{data.accounts.length}</div>
              <div className="text-xs text-muted-foreground">Интеграционных профилей</div>
            </div>
          </div>
        </Card>

        <Card className="rounded-xl border bg-card p-4 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
              <KeyRound className="size-5" />
            </div>
            <div>
              <div className="text-2xl font-bold">{activeTokensCount} из {data.tokens.length}</div>
              <div className="text-xs text-muted-foreground">Действующих API-ключей</div>
            </div>
          </div>
        </Card>

        <Card className="rounded-xl border bg-card p-4 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-lg bg-sky-50 text-sky-600">
              <Webhook className="size-5" />
            </div>
            <div>
              <div className="text-2xl font-bold">{activeHooksCount}</div>
              <div className="text-xs text-muted-foreground">Активных вебхуков</div>
            </div>
          </div>
        </Card>

        <Card className="rounded-xl border bg-card p-4 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-lg bg-purple-50 text-purple-600">
              <ShieldCheck className="size-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-purple-900">Защита Heew ACL</div>
              <div className="text-xs text-muted-foreground">SSRF Guard · HMAC · Scopes</div>
            </div>
          </div>
        </Card>
      </div>

      {/* Secret Revelation Dialog */}
      {oneTime && (
        <Dialog open={Boolean(oneTime)} onOpenChange={(open) => !open && setOneTime(null)}>
          <DialogContent className="max-w-xl">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-base font-semibold text-emerald-800">
                <Lock className="size-5 text-emerald-600" />
                {oneTime.title}
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                {oneTime.subtitle}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3 py-2">
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <p className="font-semibold">Сохраните ключ прямо сейчас!</p>
                <p>В целях безопасности этот секрет показывается <strong>только один раз</strong>. В базе данных CRM хранится исключительно его SHA-256 хэш.</p>
              </div>
              <div className="flex items-center gap-2">
                <Input readOnly value={oneTime.value} className="font-mono text-xs select-all bg-muted" />
                <Button variant="outline" size="sm" onClick={() => void copy(oneTime.value)}>
                  <Copy className="size-4" />
                  Копировать
                </Button>
              </div>
            </div>
            <DialogFooter>
              <Button onClick={() => setOneTime(null)}>
                <Check className="size-4" />
                Я сохранил ключ
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Create Account Modal */}
      <Dialog open={accountDialogOpen} onOpenChange={setAccountDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Новый интеграционный аккаунт</DialogTitle>
            <DialogDescription className="text-xs">
              Интеграция работает в рамках разрешений выбранной роли клиники: ограничения объектов и полей применяются автоматически.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold">Название системы или интеграции</label>
              <Input
                placeholder="Например, Виджет онлайн-записи на сайте"
                value={accountName}
                onChange={(e) => setAccountName(e.target.value)}
              />
              {data.accounts.some((a) => a.name.toLowerCase() === accountName.trim().toLowerCase() && a.status === "active") && (
                <p className="text-[11px] font-medium text-amber-600">
                  Интеграционный профиль с таким названием уже существует и активен.
                </p>
              )}
              {data.accounts.some((a) => a.name.toLowerCase() === accountName.trim().toLowerCase() && a.status === "revoked") && (
                <p className="text-[11px] font-medium text-blue-600">
                  Этот профиль был ранее отозван. При сохранении он будет восстановлен.
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold">Роль клиники для доступа</label>
              <select className={selectClass} value={roleId} onChange={(e) => setRoleId(e.target.value)}>
                {data.roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.code})
                  </option>
                ))}
              </select>
              <p className="text-xs text-muted-foreground">
                API получит доступ только к тем объектам и полям, которые разрешены данной роли.
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAccountDialogOpen(false)}>
              Отмена
            </Button>
            <Button
              disabled={
                busy ||
                !accountName.trim() ||
                !roleId ||
                data.accounts.some((a) => a.name.toLowerCase() === accountName.trim().toLowerCase() && a.status === "active")
              }
              onClick={() =>
                void run(async () => {
                  const isRevoked = data.accounts.some((a) => a.name.toLowerCase() === accountName.trim().toLowerCase() && a.status === "revoked");
                  await api("/api/public-api/service-accounts", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ name: accountName.trim(), roleId: Number(roleId), reuseExisting: isRevoked }),
                  });
                  setAccountName("");
                  setAccountDialogOpen(false);
                  await load();
                  toast.success(isRevoked ? "Интеграционный профиль восстановлен" : "Интеграционный аккаунт создан");
                })
              }
            >
              Создать аккаунт
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create Token Modal */}
      <Dialog open={tokenDialogOpen} onOpenChange={setTokenDialogOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <KeyRound className="size-5 text-emerald-600" />
              Выпуск нового ключа API
            </DialogTitle>
            <DialogDescription className="text-xs">
              Ключ авторизует внешние HTTP-запросы через заголовок <code>Authorization: Bearer &lt;токен&gt;</code>.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold">Интеграционный аккаунт</label>
              <select className={selectClass} value={tokenAccount} onChange={(e) => setTokenAccount(e.target.value)}>
                {data.accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name} (роль: {acc.roleName})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold">Назначение ключа</label>
              <Input
                placeholder="Например, Боевой ключ для сайта клиники"
                value={tokenName}
                onChange={(e) => setTokenName(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <label className="text-xs font-semibold">Лимиты и частота запросов</label>
              <div className="grid gap-2">
                {RATE_PRESETS.map((preset, idx) => (
                  <label
                    key={preset.label}
                    className={`flex cursor-pointer items-start gap-3 rounded-lg border p-2.5 text-xs transition-colors ${
                      selectedPreset === idx ? "border-primary bg-primary/5" : "hover:bg-muted/50"
                    }`}
                  >
                    <input
                      type="radio"
                      name="ratePreset"
                      className="mt-0.5"
                      checked={selectedPreset === idx}
                      onChange={() => {
                        setSelectedPreset(idx);
                        setRate(preset.rate);
                        setQuota(preset.quota);
                      }}
                    />
                    <div>
                      <div className="font-medium text-foreground">{preset.label}</div>
                      <div className="text-muted-foreground">{preset.desc}</div>
                    </div>
                  </label>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-semibold">Разрешенные области доступа (Scopes)</label>
              <div className="space-y-1.5">
                {data.allowedScopes.map((scope) => {
                  const info = SCOPE_INFO[scope] || { label: scope, desc: "" };
                  const isChecked = scopes.includes(scope);
                  return (
                    <label
                      key={scope}
                      className={`flex cursor-pointer items-center justify-between rounded-md border p-2 text-xs transition-colors ${
                        isChecked ? "border-primary bg-primary/5" : "hover:bg-muted/30"
                      }`}
                    >
                      <div>
                        <div className="font-medium">{info.label} <code className="text-muted-foreground font-mono">({scope})</code></div>
                        <div className="text-muted-foreground">{info.desc}</div>
                      </div>
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggle(scopes, scope, setScopes)}
                        className="size-4"
                      />
                    </label>
                  );
                })}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTokenDialogOpen(false)}>
              Отмена
            </Button>
            <Button
              disabled={busy || !tokenAccount || !tokenName.trim() || !scopes.length}
              onClick={() =>
                void run(async () => {
                  const result = await api<{ token: Token & { token: string } }>(
                    `/api/public-api/service-accounts/${tokenAccount}/tokens`,
                    {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        name: tokenName.trim(),
                        scopes,
                        rateLimitPerMinute: Number(rate),
                        dailyQuota: Number(quota),
                      }),
                    },
                  );
                  setTokenDialogOpen(false);
                  setOneTime({
                    title: "Новый API-ключ выпущен",
                    subtitle: `Ключ для интеграции «${tokenName}». Скопируйте и передайте разработчику.`,
                    value: result.token.token,
                  });
                  await load();
                  toast.success("Ключ API успешно сгенерирован");
                })
              }
            >
              Сгенерировать ключ
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create Webhook Modal */}
      <Dialog open={hookDialogOpen} onOpenChange={setHookDialogOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Webhook className="size-5 text-sky-600" />
              Подключение нового вебхука
            </DialogTitle>
            <DialogDescription className="text-xs">
              CRM будет отправлять POST-уведомления с подписью HMAC-SHA256 на внешний адрес при наступлении событий.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold">Интеграционный аккаунт</label>
              <select className={selectClass} value={hookAccount} onChange={(e) => setHookAccount(e.target.value)}>
                {data.accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name} (роль: {acc.roleName})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold">Название вебхука</label>
              <Input
                placeholder="Например, Синхронизация с сервером лаборатории"
                value={hookName}
                onChange={(e) => setHookName(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold">URL обработчика (Endpoint)</label>
              <Input
                type="url"
                placeholder="https://api.yourclinic.ru/webhooks/heew"
                value={hookUrl}
                onChange={(e) => setHookUrl(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Адрес проверяется на безопасность: SSRF-защита блокирует обращения к приватным сетям.
              </p>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-semibold">Отслеживаемые события клиники</label>
              <div className="grid gap-1.5 sm:grid-cols-2">
                {data.allowedEvents.map((evt) => {
                  const isChecked = events.includes(evt);
                  return (
                    <label
                      key={evt}
                      className={`flex cursor-pointer items-center justify-between rounded-md border p-2 text-xs transition-colors ${
                        isChecked ? "border-primary bg-primary/5" : "hover:bg-muted/30"
                      }`}
                    >
                      <div>
                        <div className="font-medium">{EVENT_LABELS[evt] || evt}</div>
                        <code className="text-muted-foreground font-mono text-[10px]">{evt}</code>
                      </div>
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggle(events, evt, setEvents)}
                        className="size-4"
                      />
                    </label>
                  );
                })}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setHookDialogOpen(false)}>
              Отмена
            </Button>
            <Button
              disabled={busy || !hookAccount || !hookName.trim() || !hookUrl.trim() || !events.length}
              onClick={() =>
                void run(async () => {
                  const result = await api<{ webhook: Hook & { secret: string } }>("/api/public-api/webhooks", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      serviceAccountId: hookAccount,
                      name: hookName.trim(),
                      url: hookUrl.trim(),
                      events,
                    }),
                  });
                  setHookDialogOpen(false);
                  setHookName("");
                  setHookUrl("");
                  setOneTime({
                    title: "Секрет подписи вебхука (HMAC Secret)",
                    subtitle: `Используйте этот секрет для валидации входящего заголовка x-heew-signature на вашем сервере.`,
                    value: result.webhook.secret,
                  });
                  await load();
                  toast.success("Вебхук успешно подключен");
                })
              }
            >
              Создать вебхук
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <TabsList className="grid w-full grid-cols-4 lg:w-[680px]">
          <TabsTrigger value="integrations">Интеграции и ключи ({data.accounts.length})</TabsTrigger>
          <TabsTrigger value="webhooks">Вебхуки ({data.webhooks.length})</TabsTrigger>
          <TabsTrigger value="deliveries">Журнал доставок ({data.deliveries.length})</TabsTrigger>
          <TabsTrigger value="docs">Руководство и cURL</TabsTrigger>
        </TabsList>

        {/* Tab 1: Integrations & API Keys */}
        <TabsContent value="integrations" className="space-y-6">
          {/* Quickstart presets banner */}
          <Card className="rounded-xl border bg-muted/20 shadow-none">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-semibold">Готовые профили интеграций клиники в 1 клик</CardTitle>
              <CardDescription className="text-xs">
                Выберите типовой сценарий, чтобы мгновенно создать профиль с правильной ролевой изоляцией:
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void applyPresetAccount("Виджет записи на сайт", "registrar")}
                  className="flex flex-col items-start rounded-lg border bg-background p-3 text-left transition-colors hover:border-blue-400 hover:bg-blue-50/20"
                >
                  <div className="flex items-center gap-2 font-medium text-xs text-foreground">
                    <Globe className="size-4 text-blue-600" />
                    Виджет онлайн-записи
                  </div>
                  <div className="mt-1 text-[11px] text-muted-foreground">
                    Роль: Регистраторы. Доступ к расписанию и приёмам.
                  </div>
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void applyPresetAccount("Внешняя ветлаборатория", "laboratory")}
                  className="flex flex-col items-start rounded-lg border bg-background p-3 text-left transition-colors hover:border-emerald-400 hover:bg-emerald-50/20"
                >
                  <div className="flex items-center gap-2 font-medium text-xs text-foreground">
                    <Activity className="size-4 text-emerald-600" />
                    Ветлаборатория (VetUnion)
                  </div>
                  <div className="mt-1 text-[11px] text-muted-foreground">
                    Роль: Лаборант. Загрузка анализов в медкарты.
                  </div>
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void applyPresetAccount("1С: Синхронизация счетов", "accountant")}
                  className="flex flex-col items-start rounded-lg border bg-background p-3 text-left transition-colors hover:border-amber-400 hover:bg-amber-50/20"
                >
                  <div className="flex items-center gap-2 font-medium text-xs text-foreground">
                    <Building2 className="size-4 text-amber-600" />
                    1С: Бухгалтерия и склад
                  </div>
                  <div className="mt-1 text-[11px] text-muted-foreground">
                    Роль: Бухгалтер. Доступ к счетам и номенклатуре.
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setAccountDialogOpen(true)}
                  className="flex flex-col items-start rounded-lg border border-dashed bg-background p-3 text-left transition-colors hover:border-primary hover:bg-muted/40"
                >
                  <div className="flex items-center gap-2 font-medium text-xs text-foreground">
                    <Plus className="size-4 text-primary" />
                    Собственная интеграция
                  </div>
                  <div className="mt-1 text-[11px] text-muted-foreground">
                    Выбор произвольной роли и тонкая настройка прав.
                  </div>
                </button>
              </div>
            </CardContent>
          </Card>

          {/* Accounts & Tokens List */}
          {data.accounts.length === 0 ? (
            <Card className="rounded-xl border border-dashed p-10 text-center">
              <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-muted">
                <Building2 className="size-6 text-muted-foreground" />
              </div>
              <h3 className="mt-4 text-base font-semibold">Интеграционные профили еще не созданы</h3>
              <p className="mt-1 text-xs text-muted-foreground">
                Создайте первый профиль выше через готовые шаблоны (Виджет сайта, Лаборатория или 1С), чтобы выпустить API-ключи.
              </p>
            </Card>
          ) : (
            <div className="space-y-4">
              {data.accounts.map((account) => {
                const accountTokens = data.tokens.filter((t) => t.serviceAccountId === account.id);
                return (
                  <Card key={account.id} className="rounded-xl border shadow-sm">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <CardTitle className="text-base font-bold">{account.name}</CardTitle>
                          <span className="inline-flex items-center rounded-md bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700">
                            Роль: {account.roleName}
                          </span>
                          {account.status === "revoked" ? (
                            <span className="inline-flex items-center rounded-md bg-rose-50 px-2 py-0.5 text-xs font-medium text-rose-700">
                              Отозван
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
                              Активен
                            </span>
                          )}
                        </div>
                        <CardDescription className="mt-1 text-xs">
                          Идентификатор: <code className="font-mono text-[11px]">{account.id}</code> · Активных ключей: {account.activeTokens}
                        </CardDescription>
                      </div>
                      <div className="flex items-center gap-2">
                        {account.status === "revoked" ? (
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-xs text-primary"
                            onClick={() =>
                              void run(async () => {
                                await api("/api/public-api/service-accounts", {
                                  method: "POST",
                                  headers: { "Content-Type": "application/json" },
                                  body: JSON.stringify({ name: account.name, roleId: account.roleId, reuseExisting: true }),
                                });
                                await load();
                                toast.success(`Интеграционный профиль «${account.name}» восстановлен`);
                              })
                            }
                          >
                            <RefreshCw className="size-3.5" />
                            Восстановить
                          </Button>
                        ) : (
                          <>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setTokenAccount(account.id);
                                setTokenDialogOpen(true);
                              }}
                            >
                              <KeyRound className="size-4" />
                              Выпустить ключ API
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
                              title="Отозвать весь интеграционный профиль"
                              onClick={() =>
                                window.confirm(`Отозвать интеграционный профиль «${account.name}»? Все связанные ключи и вебхуки будут отключены.`) &&
                                void run(async () => {
                                  await api(`/api/public-api/service-accounts/${account.id}/revoke`, { method: "POST" });
                                  await load();
                                  toast.success(`Интеграционный профиль «${account.name}» отозван`);
                                })
                              }
                            >
                              <Trash2 className="size-3.5" />
                              Отозвать профиль
                            </Button>
                          </>
                        )}
                      </div>
                    </CardHeader>
                    <CardContent className="pt-0">
                      {accountTokens.length === 0 ? (
                        <div className="rounded-lg border border-dashed p-3 text-center text-xs text-muted-foreground">
                          Для этого аккаунта пока нет выпущенных ключей API. Нажмите «Выпустить ключ API», чтобы разрешить подключения.
                        </div>
                      ) : (
                        <div className="divide-y rounded-lg border">
                          {accountTokens.map((token) => (
                            <div key={token.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
                              <div className="space-y-1">
                                <div className="flex items-center gap-2">
                                  <span className="font-semibold text-xs text-foreground">{token.name}</span>
                                  <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                                    {token.prefix}…
                                  </span>
                                  {token.revokedAt ? (
                                    <span className="inline-flex items-center rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-medium text-rose-700">
                                      Отозван
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
                                      Активен
                                    </span>
                                  )}
                                </div>
                                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                  <span>Лимит: {token.rateLimitPerMinute}/мин · {token.dailyQuota}/сутки</span>
                                  <span>·</span>
                                  <span>Права: {token.scopes.join(", ")}</span>
                                </div>
                              </div>
                              <div className="flex items-center gap-2">
                                {!token.revokedAt && (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
                                    onClick={() =>
                                      window.confirm(`Отозвать ключ «${token.name}»? Внешние сервисы сразу потеряют доступ к API клиники.`) &&
                                      void run(async () => {
                                        await api(`/api/public-api/tokens/${token.id}/revoke`, { method: "POST" });
                                        await load();
                                        toast.success("Ключ API успешно отозван");
                                      })
                                    }
                                  >
                                    <Trash2 className="size-3.5" />
                                    Отозвать
                                  </Button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>

        {/* Tab 2: Webhooks */}
        <TabsContent value="webhooks" className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold">Вебхуки исходящих уведомлений</h3>
              <p className="text-xs text-muted-foreground">
                Автоматическая отправка уведомлений во внешние сервисы при изменении пациентов, приемов или счетов.
              </p>
            </div>
            <Button
              size="sm"
              disabled={data.accounts.length === 0}
              onClick={() => {
                if (data.accounts.length > 0) {
                  setHookAccount(data.accounts[0].id);
                  setHookDialogOpen(true);
                }
              }}
            >
              <Webhook className="size-4" />
              Подключить вебхук
            </Button>
          </div>

          {data.webhooks.length === 0 ? (
            <Card className="rounded-xl border border-dashed p-10 text-center">
              <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-sky-50 text-sky-600">
                <Webhook className="size-6" />
              </div>
              <h3 className="mt-4 text-base font-semibold">Вебхуки пока не подключены</h3>
              <p className="mt-1 text-xs text-muted-foreground">
                Подключите вебхук, чтобы моментально передавать информацию о новых записях или пациентах в чат-боты, лаборатории или учетные системы.
              </p>
            </Card>
          ) : (
            <div className="grid gap-3">
              {data.webhooks.map((hook) => (
                <Card key={hook.id} className="rounded-xl border shadow-sm">
                  <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-sm">{hook.name}</span>
                        {hook.status === "active" ? (
                          <span className="inline-flex items-center rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
                            Активен
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                            Отключен
                          </span>
                        )}
                      </div>
                      <div className="font-mono text-xs text-muted-foreground">{hook.url}</div>
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        {hook.events.map((evt) => (
                          <span key={evt} className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground font-mono">
                            {evt}
                          </span>
                        ))}
                      </div>
                    </div>
                    <div>
                      {hook.status === "active" && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
                          onClick={() =>
                            window.confirm("Отключить этот вебхук? Доставка событий на данный URL прекратится.") &&
                            void run(async () => {
                              await api(`/api/public-api/webhooks/${hook.id}/deactivate`, { method: "POST" });
                              await load();
                              toast.success("Вебхук отключен");
                            })
                          }
                        >
                          Отключить
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        {/* Tab 3: Deliveries Log */}
        <TabsContent value="deliveries" className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full sm:w-72">
              <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
              <Input
                placeholder="Поиск по событию или объекту…"
                value={deliverySearch}
                onChange={(e) => setDeliverySearch(e.target.value)}
                className="pl-8 text-xs"
              />
            </div>
            <div className="flex items-center gap-1">
              <Button
                size="sm"
                variant={deliveryFilter === "all" ? "default" : "outline"}
                onClick={() => setDeliveryFilter("all")}
                className="text-xs"
              >
                Все ({data.deliveries.length})
              </Button>
              <Button
                size="sm"
                variant={deliveryFilter === "success" ? "default" : "outline"}
                onClick={() => setDeliveryFilter("success")}
                className="text-xs"
              >
                Успешно
              </Button>
              <Button
                size="sm"
                variant={deliveryFilter === "error" ? "default" : "outline"}
                onClick={() => setDeliveryFilter("error")}
                className="text-xs"
              >
                Ошибки
              </Button>
            </div>
          </div>

          <Card className="rounded-xl border shadow-sm">
            <CardContent className="p-0">
              {filteredDeliveries.length === 0 ? (
                <div className="py-12 text-center text-xs text-muted-foreground">
                  Доставок вебхуков пока не зарегистрировано
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b bg-muted/30 text-muted-foreground">
                        <th className="p-3 font-semibold">Событие</th>
                        <th className="p-3 font-semibold">Объект</th>
                        <th className="p-3 font-semibold">Статус</th>
                        <th className="p-3 font-semibold">Попытки</th>
                        <th className="p-3 font-semibold">HTTP ответ / ошибка</th>
                        <th className="p-3 font-semibold">Дата и время</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {filteredDeliveries.map((item) => {
                        const isOk = (item.responseStatus && item.responseStatus >= 200 && item.responseStatus < 300) || item.status === "delivered";
                        return (
                          <tr key={item.id} className="hover:bg-muted/20 transition-colors">
                            <td className="p-3 font-mono text-[11px] font-medium">{item.eventType}</td>
                            <td className="p-3 font-mono text-[11px]">{item.objectCode}</td>
                            <td className="p-3">
                              {isOk ? (
                                <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700">
                                  <CheckCircle2 className="size-3" />
                                  HTTP {item.responseStatus || 200}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 rounded bg-rose-50 px-2 py-0.5 font-medium text-rose-700">
                                  <XCircle className="size-3" />
                                  {item.responseStatus ? `HTTP ${item.responseStatus}` : item.status}
                                </span>
                              )}
                            </td>
                            <td className="p-3">{item.attempts}</td>
                            <td className="max-w-xs truncate p-3 font-mono text-[11px] text-muted-foreground">
                              {item.lastError || "OK"}
                            </td>
                            <td className="p-3 text-muted-foreground whitespace-nowrap">
                              {new Date(item.createdAt).toLocaleString("ru-RU")}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Tab 4: Documentation & cURL */}
        <TabsContent value="docs" className="space-y-4">
          <Card className="rounded-xl border shadow-sm">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Terminal className="size-5 text-primary" />
                Быстрый старт для разработчика
              </CardTitle>
              <CardDescription className="text-xs">
                Все запросы выполняются по стандарту REST API с аутентификацией через заголовок <code>Authorization: Bearer &lt;токен&gt;</code>.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <label className="text-xs font-semibold">Базовый URL REST API клиники</label>
                <div className="flex items-center gap-2">
                  <Input readOnly value={`${window.location.origin}/api/v1`} className="font-mono text-xs bg-muted" />
                  <Button size="sm" variant="outline" onClick={() => void copy(`${window.location.origin}/api/v1`)}>
                    <Copy className="size-4" />
                    Копировать
                  </Button>
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold">1. Пример запроса: Получение списка пациентов</label>
                <div className="relative rounded-lg bg-slate-950 p-3 text-xs text-slate-100 font-mono">
                  <pre className="overflow-x-auto whitespace-pre-wrap">
                    {`curl -X GET "${window.location.origin}/api/v1/patient?limit=10" \\\n  -H "Authorization: Bearer <ВАШ_ТОКЕН>" \\\n  -H "Content-Type: application/json"`}
                  </pre>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="absolute right-2 top-2 size-7 p-0 text-slate-400 hover:text-white hover:bg-slate-800"
                    onClick={() =>
                      void copy(
                        `curl -X GET "${window.location.origin}/api/v1/patient?limit=10" -H "Authorization: Bearer <ВАШ_ТОКЕН>" -H "Content-Type: application/json"`,
                      )
                    }
                  >
                    <Copy className="size-3.5" />
                  </Button>
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold">2. Пример запроса: Создание записи на приём (Виджет сайта)</label>
                <div className="relative rounded-lg bg-slate-950 p-3 text-xs text-slate-100 font-mono">
                  <pre className="overflow-x-auto whitespace-pre-wrap">
                    {`curl -X POST "${window.location.origin}/api/v1/clinic_appointments" \\\n  -H "Authorization: Bearer <ВАШ_ТОКЕН>" \\\n  -H "Content-Type: application/json" \\\n  -d '{\n    "patient_name": "Барсик",\n    "client_phone": "+79991234567",\n    "reason": "Первичный осмотр",\n    "appointment_date": "2026-09-04T10:00:00Z"\n  }'`}
                  </pre>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="absolute right-2 top-2 size-7 p-0 text-slate-400 hover:text-white hover:bg-slate-800"
                    onClick={() =>
                      void copy(
                        `curl -X POST "${window.location.origin}/api/v1/clinic_appointments" -H "Authorization: Bearer <ВАШ_ТОКЕН>" -H "Content-Type: application/json" -d '{"patient_name": "Барсик", "client_phone": "+79991234567", "reason": "Первичный осмотр"}'`,
                      )
                    }
                  >
                    <Copy className="size-3.5" />
                  </Button>
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold">3. Проверка подписи вебхука (Node.js crypto)</label>
                <div className="relative rounded-lg bg-slate-950 p-3 text-xs text-slate-100 font-mono">
                  <pre className="overflow-x-auto whitespace-pre-wrap">
                    {`import crypto from "node:crypto";\n\nfunction verifyHeewWebhook(payloadBody, secret, signatureHeader) {\n  const expected = "sha256=" + crypto.createHmac("sha256", secret).update(payloadBody).digest("hex");\n  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signatureHeader));\n}`}
                  </pre>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
