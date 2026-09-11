import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Calendar,
  ExternalLink,
  LayoutGrid,
  Mail,
  MessageSquareText,
  Package,
  PhoneCall,
  Plug,
  RefreshCw,
  Sparkles,
  UploadCloud,
  Webhook,
  Code2,
} from "lucide-react";
import { useAuth } from "@/context/auth-context";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AiModelsSettingsPage } from "@/components/settings/ai-models-settings-page";
import { TelephonyPage } from "@/components/telephony/telephony-page";
import { UnisenderSettings } from "@/components/settings/unisender-settings";
import { ClinicSmtpSettingsCard } from "@/components/settings/clinic-smtp-settings-card";
import { ClinicBookingSettingsCard } from "@/components/settings/clinic-booking-settings-card";
import { ExtensionsSettingsTab } from "@/components/extensions/extensions-settings-tab";

const PartnerDeveloperPortalPage = lazy(() =>
  import("@/components/partners/partner-developer-portal-page").then((m) => ({
    default: m.PartnerDeveloperPortalPage,
  }))
);

type IntegrationTab = "overview" | "unisender" | "mango" | "ai" | "smtp" | "booking" | "extensions" | "dev_portal";

interface UnisenderStatus {
  provider: string;
  active: boolean;
  configured: boolean;
  smsEnabled: boolean;
  emailEnabled: boolean;
}

interface TelephonyStatus {
  enabled: boolean;
  configured: boolean;
  extension: string;
  ready: boolean;
}

interface AiCatalog {
  settings: {
    enabled: boolean;
    monthlyCreditLimit: number;
    usedCredits: number;
    routingMode: string;
  };
}

interface PublicApiOverview {
  accountsCount: number;
  webhooksCount: number;
}

export function IntegrationsSettingsPage({
  initialTab,
  navigate,
}: {
  initialTab?: "unisender" | "mango" | "ai" | "overview" | "extensions";
  navigate?: (path: string) => void;
}) {
  const { user } = useAuth();
  const canUnisender = Boolean(user?.permissions.includes("communications.manage"));
  const canMango = Boolean(user?.permissions.includes("telephony.manage"));
  const canAi = Boolean(
    user?.permissions.some((p) =>
      ["ai.use", "ai.clinical", "ai.builder", "ai.manage"].includes(p),
    ),
  );
  const canPublicApi = Boolean(user?.permissions.includes("api.manage"));
  const canExtensions = Boolean(user?.permissions.includes("clinic_settings.manage"));

  const [activeTab, setActiveTab] = useState<IntegrationTab>(
    initialTab && initialTab !== "overview" ? initialTab : "overview",
  );
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [loading, setLoading] = useState(true);

  const [unisenderStatus, setUnisenderStatus] = useState<UnisenderStatus | null>(null);
  const [telephonyStatus, setTelephonyStatus] = useState<TelephonyStatus | null>(null);
  const [aiCatalog, setAiCatalog] = useState<AiCatalog | null>(null);
  const [publicApiOverview, setPublicApiOverview] = useState<PublicApiOverview | null>(null);

  const loadStatuses = useCallback(async () => {
    setLoading(true);
    try {
      const [uniRes, telRes, aiRes, apiRes] = await Promise.all([
        fetch("/api/communication-integrations/unisender/status", {
          credentials: "same-origin",
        })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
        fetch("/api/telephony/status", { credentials: "same-origin" })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
        fetch("/api/ai/catalog", { credentials: "same-origin" })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
        canPublicApi
          ? fetch("/api/public-api/admin", { credentials: "same-origin" })
              .then((r) => (r.ok ? r.json() : null))
              .then((data) =>
                data
                  ? {
                      accountsCount: Array.isArray(data.accounts) ? data.accounts.length : 0,
                      webhooksCount: Array.isArray(data.webhooks) ? data.webhooks.length : 0,
                    }
                  : null,
              )
              .catch(() => null)
          : Promise.resolve(null),
      ]);

      if (uniRes) setUnisenderStatus(uniRes);
      if (telRes) setTelephonyStatus(telRes);
      if (aiRes) setAiCatalog(aiRes);
      if (apiRes) setPublicApiOverview(apiRes);
    } finally {
      setLoading(false);
    }
  }, [canPublicApi]);

  useEffect(() => {
    void loadStatuses();
  }, [loadStatuses]);

  // Sync initialTab when props change
  useEffect(() => {
    if (initialTab && initialTab !== "overview") {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  // Listen for UniSender status changes
  useEffect(() => {
    const handleUniChange = () => void loadStatuses();
    window.addEventListener("heew:unisender-status-changed", handleUniChange);
    return () => window.removeEventListener("heew:unisender-status-changed", handleUniChange);
  }, [loadStatuses]);

  // Calculate active integrations count
  const activeCount = useMemo(() => {
    let count = 0;
    if (unisenderStatus?.active) count++;
    if (telephonyStatus?.enabled) count++;
    if (aiCatalog?.settings?.enabled) count++;
    if (publicApiOverview && publicApiOverview.accountsCount > 0) count++;
    return count;
  }, [unisenderStatus, telephonyStatus, aiCatalog, publicApiOverview]);

  const totalSupported = 4;

  const categories = [
    { id: "all", label: "Все интеграции", count: 5 },
    { id: "communications", label: "Связь и рассылки", count: 1 },
    { id: "telephony", label: "Телефония", count: 1 },
    { id: "ai", label: "Искусственный интеллект", count: 1 },
    { id: "developers", label: "Для разработчиков", count: 2 },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2.5 text-2xl font-semibold tracking-tight text-foreground">
            <Plug className="size-6 text-emerald-600" />
            Интеграции клиники
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Внешние сервисы, телефония Mango, рассылки UniSender, Heew AI и защищенный Public API в одном центре управления.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void loadStatuses()}
          disabled={loading}
          className="self-start sm:self-auto"
        >
          <RefreshCw className={`mr-1.5 size-4 ${loading ? "animate-spin" : ""}`} />
          Обновить
        </Button>
      </div>

      {/* KPI Cards */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {/* KPI 1: Active Services */}
        <Card className="shadow-sm">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Подключено сервисов
              </span>
              <div className="grid size-8 place-items-center rounded-lg bg-emerald-50 text-emerald-700">
                <Plug className="size-4" />
              </div>
            </div>
            <div className="mt-2 text-2xl font-bold tracking-tight text-foreground">
              {activeCount} из {totalSupported}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {activeCount > 0 ? "Внешние каналы синхронизированы" : "Сервисы ожидают настройки"}
            </p>
          </CardContent>
        </Card>

        {/* KPI 2: UniSender */}
        <Card className="shadow-sm">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Связь и рассылки
              </span>
              <div className="grid size-8 place-items-center rounded-lg bg-sky-50 text-sky-700">
                <MessageSquareText className="size-4" />
              </div>
            </div>
            <div className="mt-2 flex items-center gap-2">
              <span className="text-xl font-bold tracking-tight text-foreground">
                {unisenderStatus?.active ? "Активно" : "UniSender"}
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold border ${
                  unisenderStatus?.active
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : "border-zinc-200 bg-zinc-100 text-zinc-600"
                }`}
              >
                {unisenderStatus?.active ? "[ПОДКЛЮЧЕН]" : "[НЕ НАСТРОЕН]"}
              </span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              SMS: {unisenderStatus?.smsEnabled ? "Вкл" : "Выкл"} · Email:{" "}
              {unisenderStatus?.emailEnabled ? "Вкл" : "Выкл"}
            </p>
          </CardContent>
        </Card>

        {/* KPI 3: Telephony */}
        <Card className="shadow-sm">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Телефония и АТС
              </span>
              <div className="grid size-8 place-items-center rounded-lg bg-emerald-50 text-emerald-700">
                <PhoneCall className="size-4" />
              </div>
            </div>
            <div className="mt-2 flex items-center gap-2">
              <span className="text-xl font-bold tracking-tight text-foreground">
                {telephonyStatus?.enabled ? "Активно" : "Mango Office"}
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold border ${
                  telephonyStatus?.enabled
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : "border-zinc-200 bg-zinc-100 text-zinc-600"
                }`}
              >
                {telephonyStatus?.enabled ? "[ПОДКЛЮЧЕН]" : "[НЕ ПОДКЛЮЧЕНО]"}
              </span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {telephonyStatus?.configured
                ? "АТС настроена · Линии активны"
                : "Ожидает ввода API-ключа"}
            </p>
          </CardContent>
        </Card>

        {/* KPI 4: Heew AI */}
        <Card className="shadow-sm">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Интеллект Heew AI
              </span>
              <div className="grid size-8 place-items-center rounded-lg bg-purple-50 text-purple-700">
                <Sparkles className="size-4" />
              </div>
            </div>
            <div className="mt-2 flex items-center gap-2">
              <span className="text-xl font-bold tracking-tight text-foreground">
                {aiCatalog?.settings?.enabled ? "Активен" : "Отключен"}
              </span>
              <span className="rounded-full border border-purple-200 bg-purple-50 px-2 py-0.5 text-[10px] font-semibold text-purple-700">
                [COPILOT]
              </span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {aiCatalog?.settings
                ? `${(aiCatalog.settings.usedCredits || 0).toLocaleString("ru-RU")} / ${(
                    aiCatalog.settings.monthlyCreditLimit || 10000
                  ).toLocaleString("ru-RU")} токенов`
                : "Лимиты в норме"}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Tabs Navigation */}
      <Tabs
        value={activeTab}
        onValueChange={(val) => setActiveTab(val as IntegrationTab)}
        className="space-y-6"
      >
        <TabsList className="flex h-10 w-fit items-center rounded-lg bg-muted p-1 text-muted-foreground">
          <TabsTrigger
            value="overview"
            className="flex items-center gap-2 rounded-md px-3.5 py-1.5 text-xs font-medium"
          >
            <LayoutGrid className="size-4" />
            Обзор и каталог (5)
          </TabsTrigger>

          {canUnisender && (
            <TabsTrigger
              value="unisender"
              className="flex items-center gap-2 rounded-md px-3.5 py-1.5 text-xs font-medium"
            >
              <MessageSquareText className="size-4" />
              UniSender
              {unisenderStatus?.active && (
                <span className="size-1.5 rounded-full bg-emerald-500" />
              )}
            </TabsTrigger>
          )}

          {canMango && (
            <TabsTrigger
              value="mango"
              className="flex items-center gap-2 rounded-md px-3.5 py-1.5 text-xs font-medium"
            >
              <PhoneCall className="size-4" />
              Mango Office
              {telephonyStatus?.enabled && (
                <span className="size-1.5 rounded-full bg-emerald-500" />
              )}
            </TabsTrigger>
          )}

          {canAi && (
            <TabsTrigger
              value="ai"
              className="flex items-center gap-2 rounded-md px-3.5 py-1.5 text-xs font-medium"
            >
              <Sparkles className="size-4 text-purple-600" />
              Heew AI
              <span className="size-1.5 rounded-full bg-purple-500" />
            </TabsTrigger>
          )}

          <TabsTrigger
            value="smtp"
            className="flex items-center gap-2 rounded-md px-3.5 py-1.5 text-xs font-medium"
          >
            <Mail className="size-4" />
            Почта (SMTP)
          </TabsTrigger>

          <TabsTrigger
            value="booking"
            className="flex items-center gap-2 rounded-md px-3.5 py-1.5 text-xs font-medium"
          >
            <Calendar className="size-4" />
            Онлайн-запись
          </TabsTrigger>

          {canExtensions && (
            <>
              <TabsTrigger
                value="extensions"
                className="flex items-center gap-2 rounded-md px-3.5 py-1.5 text-xs font-medium"
              >
                <Package className="size-4 text-emerald-600" />
                Расширения
              </TabsTrigger>

              <TabsTrigger
                value="dev_portal"
                className="flex items-center gap-2 rounded-md px-3.5 py-1.5 text-xs font-medium"
              >
                <Code2 className="size-4 text-primary" />
                Dev-портал & Партнёры
              </TabsTrigger>
            </>
          )}
        </TabsList>

        {/* Tab 1: Overview & Catalog */}
        <TabsContent value="overview" className="space-y-6 mt-0">
          {/* Category Filter Pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.id)}
                className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                  selectedCategory === cat.id
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "bg-muted text-muted-foreground hover:bg-muted/80 hover:text-foreground"
                }`}
              >
                {cat.label} ({cat.count})
              </button>
            ))}
          </div>

          {/* Cards Grid */}
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {/* Card 1: UniSender */}
            {(selectedCategory === "all" || selectedCategory === "communications") && (
              <Card className="flex flex-col justify-between shadow-sm transition hover:shadow-md">
                <CardHeader className="pb-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="grid size-11 place-items-center rounded-xl border border-sky-100 bg-sky-50 text-sky-600">
                        <MessageSquareText className="size-5" />
                      </div>
                      <div>
                        <CardTitle className="text-base font-semibold">UniSender</CardTitle>
                        <CardDescription className="text-xs">
                          SMS и Email рассылки
                        </CardDescription>
                      </div>
                    </div>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold border ${
                        unisenderStatus?.active
                          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                          : "border-zinc-200 bg-zinc-100 text-zinc-600"
                      }`}
                    >
                      {unisenderStatus?.active ? "[АКТИВНО]" : "[НЕ НАСТРОЕНО]"}
                    </span>
                  </div>
                  <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                    Сервисные напоминания о записях на приём, уведомления о готовности лабораторных анализов и квитанции об оплате.
                  </p>
                </CardHeader>
                <CardContent className="space-y-4 pt-0">
                  <div className="rounded-lg border bg-muted/30 p-2.5 text-xs">
                    <div className="flex justify-between py-0.5">
                      <span className="text-muted-foreground">Канал SMS:</span>
                      <span className="font-medium">
                        {unisenderStatus?.smsEnabled ? "Включен" : "Отключен"}
                      </span>
                    </div>
                    <div className="flex justify-between py-0.5">
                      <span className="text-muted-foreground">Канал Email:</span>
                      <span className="font-medium">
                        {unisenderStatus?.emailEnabled ? "Включен" : "Отключен"}
                      </span>
                    </div>
                    <div className="flex justify-between py-0.5">
                      <span className="text-muted-foreground">API-ключ:</span>
                      <span className="font-medium">
                        {unisenderStatus?.configured ? "Сохранён (AES-256)" : "Не задан"}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t pt-3">
                    <Button
                      size="sm"
                      onClick={() => setActiveTab("unisender")}
                      className="w-full"
                    >
                      Настроить параметры
                      <ArrowRight className="ml-1.5 size-3.5" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Card 2: Mango Office */}
            {(selectedCategory === "all" || selectedCategory === "telephony") && (
              <Card className="flex flex-col justify-between shadow-sm transition hover:shadow-md">
                <CardHeader className="pb-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="grid size-11 place-items-center rounded-xl border border-emerald-100 bg-emerald-50 text-emerald-600">
                        <PhoneCall className="size-5" />
                      </div>
                      <div>
                        <CardTitle className="text-base font-semibold">Mango Office</CardTitle>
                        <CardDescription className="text-xs">
                          Виртуальная АТС
                        </CardDescription>
                      </div>
                    </div>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold border ${
                        telephonyStatus?.enabled
                          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                          : "border-zinc-200 bg-zinc-100 text-zinc-600"
                      }`}
                    >
                      {telephonyStatus?.enabled ? "[АКТИВНО]" : "[НЕ ПОДКЛЮЧЕНО]"}
                    </span>
                  </div>
                  <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                    Всплывающая карточка клиента при входящем звонке в регистратуре, запись разговоров и персональные добавочные номера врачей.
                  </p>
                </CardHeader>
                <CardContent className="space-y-4 pt-0">
                  <div className="rounded-lg border bg-muted/30 p-2.5 text-xs">
                    <div className="flex justify-between py-0.5">
                      <span className="text-muted-foreground">Статус АТС:</span>
                      <span className="font-medium">
                        {telephonyStatus?.enabled ? "Подключена" : "Ожидает настройки"}
                      </span>
                    </div>
                    <div className="flex justify-between py-0.5">
                      <span className="text-muted-foreground">Webhook callback:</span>
                      <span className="font-medium">
                        {telephonyStatus?.configured ? "Настроен" : "Не привязан"}
                      </span>
                    </div>
                    <div className="flex justify-between py-0.5">
                      <span className="text-muted-foreground">Внутренний номер:</span>
                      <span className="font-medium">
                        {telephonyStatus?.extension || "Не назначен"}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t pt-3">
                    <Button
                      size="sm"
                      onClick={() => setActiveTab("mango")}
                      className="w-full"
                    >
                      Настроить телефонию
                      <ArrowRight className="ml-1.5 size-3.5" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Card 3: Heew AI */}
            {(selectedCategory === "all" || selectedCategory === "ai") && (
              <Card className="flex flex-col justify-between shadow-sm transition hover:shadow-md">
                <CardHeader className="pb-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="grid size-11 place-items-center rounded-xl border border-purple-100 bg-purple-50 text-purple-600">
                        <Sparkles className="size-5" />
                      </div>
                      <div>
                        <CardTitle className="text-base font-semibold">Heew AI Copilot</CardTitle>
                        <CardDescription className="text-xs">
                          Искусственный интеллект
                        </CardDescription>
                      </div>
                    </div>
                    <span className="rounded-full border border-purple-200 bg-purple-50 px-2 py-0.5 text-[10px] font-semibold text-purple-700">
                      [АКТИВЕН]
                    </span>
                  </div>
                  <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                    Клинический ассистент врача (анамнез, протоколы лечения, рекомендации), распознавание речи и no-code конструктор процессов.
                  </p>
                </CardHeader>
                <CardContent className="space-y-4 pt-0">
                  <div className="rounded-lg border bg-muted/30 p-2.5 text-xs">
                    <div className="flex justify-between py-0.5">
                      <span className="text-muted-foreground">Маршрутизация:</span>
                      <span className="font-medium">
                        {aiCatalog?.settings?.routingMode === "auto" ? "Автоматическая" : "Ручная"}
                      </span>
                    </div>
                    <div className="flex justify-between py-0.5">
                      <span className="text-muted-foreground">Использовано токенов:</span>
                      <span className="font-medium">
                        {(aiCatalog?.settings?.usedCredits || 0).toLocaleString("ru-RU")} из{" "}
                        {(aiCatalog?.settings?.monthlyCreditLimit || 10000).toLocaleString("ru-RU")}
                      </span>
                    </div>
                    <div className="flex justify-between py-0.5">
                      <span className="text-muted-foreground">Безопасный конструктор:</span>
                      <span className="font-medium">Активен (Human Approval)</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t pt-3">
                    <Button
                      size="sm"
                      onClick={() => setActiveTab("ai")}
                      className="w-full"
                    >
                      Управление и лимиты
                      <ArrowRight className="ml-1.5 size-3.5" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Card 4: Public API */}
            {(selectedCategory === "all" || selectedCategory === "developers") && (
              <Card className="flex flex-col justify-between shadow-sm transition hover:shadow-md">
                <CardHeader className="pb-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="grid size-11 place-items-center rounded-xl border border-amber-100 bg-amber-50 text-amber-600">
                        <Webhook className="size-5" />
                      </div>
                      <div>
                        <CardTitle className="text-base font-semibold">Public API & Webhooks</CardTitle>
                        <CardDescription className="text-xs">
                          Для разработчиков
                        </CardDescription>
                      </div>
                    </div>
                    <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                      [ГОТОВО К СВЯЗИ]
                    </span>
                  </div>
                  <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                    Безопасный REST API для сайта клиники, мобильного приложения, внешних лабораторий и учётных систем (1С).
                  </p>
                </CardHeader>
                <CardContent className="space-y-4 pt-0">
                  <div className="rounded-lg border bg-muted/30 p-2.5 text-xs">
                    <div className="flex justify-between py-0.5">
                      <span className="text-muted-foreground">Сервисных аккаунтов:</span>
                      <span className="font-medium">
                        {publicApiOverview ? `${publicApiOverview.accountsCount} профилей` : "Доступно"}
                      </span>
                    </div>
                    <div className="flex justify-between py-0.5">
                      <span className="text-muted-foreground">Подпись вебхуков:</span>
                      <span className="font-medium">HMAC SHA-256</span>
                    </div>
                    <div className="flex justify-between py-0.5">
                      <span className="text-muted-foreground">Спецификация:</span>
                      <span className="font-medium">OpenAPI / Swagger</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t pt-3">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => navigate?.("/settings/api")}
                      className="w-full"
                    >
                      Открыть Public API
                      <ExternalLink className="ml-1.5 size-3.5" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Card 5: Import & Migrations */}
            {(selectedCategory === "all" || selectedCategory === "developers") && (
              <Card className="flex flex-col justify-between shadow-sm transition hover:shadow-md">
                <CardHeader className="pb-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="grid size-11 place-items-center rounded-xl border border-indigo-100 bg-indigo-50 text-indigo-600">
                        <UploadCloud className="size-5" />
                      </div>
                      <div>
                        <CardTitle className="text-base font-semibold">Импорт и миграция</CardTitle>
                        <CardDescription className="text-xs">
                          Загрузка данных
                        </CardDescription>
                      </div>
                    </div>
                    <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-800">
                      [ДОСТУПНО]
                    </span>
                  </div>
                  <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                    Пакетный перенос клиентов, питомцев, номенклатуры и истории визитов из Excel, CSV или баз других CRM.
                  </p>
                </CardHeader>
                <CardContent className="space-y-4 pt-0">
                  <div className="rounded-lg border bg-muted/30 p-2.5 text-xs">
                    <div className="flex justify-between py-0.5">
                      <span className="text-muted-foreground">Форматы файлов:</span>
                      <span className="font-medium">CSV, Excel (.xlsx)</span>
                    </div>
                    <div className="flex justify-between py-0.5">
                      <span className="text-muted-foreground">Контроль дублей:</span>
                      <span className="font-medium">Автоматический merge</span>
                    </div>
                    <div className="flex justify-between py-0.5">
                      <span className="text-muted-foreground">Безопасность:</span>
                      <span className="font-medium">Dry-run предпросмотр</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t pt-3">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => navigate?.("/settings/imports")}
                      className="w-full"
                    >
                      Перейти к импорту
                      <ExternalLink className="ml-1.5 size-3.5" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Card 6: Extensions Platform */}
            {(selectedCategory === "all" || selectedCategory === "developers") && canExtensions && (
              <Card className="flex flex-col justify-between shadow-sm transition hover:shadow-md">
                <CardHeader className="pb-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="grid size-11 place-items-center rounded-xl border border-emerald-100 bg-emerald-50 text-emerald-600">
                        <Package className="size-5" />
                      </div>
                      <div>
                        <CardTitle className="text-base font-semibold">Платформа расширений</CardTitle>
                        <CardDescription className="text-xs">
                          Внешние модули и коннекторы
                        </CardDescription>
                      </div>
                    </div>
                    <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                      [АКТИВНО]
                    </span>
                  </div>
                  <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                    Партнерские интеграции, лабораторные сервисы, защищенное хранилище секретов AES-256-GCM и OAuth 2.0 подключения.
                  </p>
                </CardHeader>
                <CardContent className="space-y-4 pt-0">
                  <div className="rounded-lg border bg-muted/30 p-2.5 text-xs">
                    <div className="flex justify-between py-0.5">
                      <span className="text-muted-foreground">Безопасность:</span>
                      <span className="font-medium">AES-256-GCM Vault</span>
                    </div>
                    <div className="flex justify-between py-0.5">
                      <span className="text-muted-foreground">Авторизация:</span>
                      <span className="font-medium">OAuth 2.0 + PKCE</span>
                    </div>
                    <div className="flex justify-between py-0.5">
                      <span className="text-muted-foreground">Песочница:</span>
                      <span className="font-medium">Изолированный рантайм</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t pt-3">
                    <Button
                      size="sm"
                      onClick={() => setActiveTab("extensions")}
                      className="w-full"
                    >
                      Управление расширениями
                      <ArrowRight className="ml-1.5 size-3.5" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )}
          </div>
        </TabsContent>

        {/* Tab 2: UniSender */}
        {canUnisender && (
          <TabsContent value="unisender" className="mt-0">
            <UnisenderSettings />
          </TabsContent>
        )}

        {/* Tab 3: Mango Office */}
        {canMango && (
          <TabsContent value="mango" className="mt-0">
            <TelephonyPage settingsOnly navigate={navigate} />
          </TabsContent>
        )}

        {/* Tab 4: Heew AI */}
        {canAi && (
          <TabsContent value="ai" className="mt-0">
            <AiModelsSettingsPage />
          </TabsContent>
        )}

        {/* Tab 5: SMTP */}
        <TabsContent value="smtp" className="mt-0">
          <ClinicSmtpSettingsCard />
        </TabsContent>

        {/* Tab 6: Online Booking */}
        <TabsContent value="booking" className="mt-0">
          <ClinicBookingSettingsCard />
        </TabsContent>

        {/* Tab 7: Extensions Platform */}
        {canExtensions && (
          <>
            <TabsContent value="extensions" className="mt-0">
              <ExtensionsSettingsTab />
            </TabsContent>

            <TabsContent value="dev_portal" className="mt-0 space-y-4">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-3.5 rounded-lg border border-primary/20 bg-primary/5">
                <div>
                  <p className="text-xs font-semibold text-foreground">
                    Выделенный домен: partner.heew.ru
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Для сторонних интеграторов и внешних команд разработки доступен прямой портал без входа в кабинет клиники.
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  asChild
                  className="text-xs h-7 gap-1"
                >
                  <a href="/partner" target="_blank" rel="noreferrer">
                    Открыть в новой вкладке
                    <ExternalLink className="size-3" />
                  </a>
                </Button>
              </div>

              <Suspense fallback={<div className="py-12 text-center text-xs text-muted-foreground">Загрузка кабинета разработчика...</div>}>
                <PartnerDeveloperPortalPage />
              </Suspense>
            </TabsContent>
          </>
        )}
      </Tabs>
    </div>
  );
}
