import React, { useEffect, useState, useCallback } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import {
  Activity,
  RefreshCw,
  ExternalLink,
  ShieldCheck,
  AlertTriangle,
  Clock,
  Play,
  Settings,
  Plus,
  Edit3,
  CheckCircle2,
  Database,
  Globe,
  Layers,
  Zap,
} from "lucide-react";

interface StatusComponent {
  code: string;
  label: string;
  status: "operational" | "degraded" | "outage";
  responseMs: number | null;
  detail: string;
  lastCheckedAt: string | null;
  uptime?: Record<string, number | null>;
}

interface Incident {
  id: number;
  component: string;
  componentLabel: string;
  severity: "outage" | "degraded";
  title: string;
  message: string;
  startedAt: string;
  resolvedAt: string | null;
  status: "active" | "resolved" | "investigating" | "identified" | "monitoring";
  durationSeconds: number | null;
}

interface StatusConfig {
  checkIntervalSeconds: number;
  outageThreshold: number;
}

const COMPONENT_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  web: Globe,
  database: Database,
  worker: Layers,
  backup: ShieldCheck,
  redis: Zap,
};

const STATUS_BADGES: Record<string, { label: string; className: string; dot: string }> = {
  operational: {
    label: "В норме",
    className: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20",
    dot: "bg-emerald-500",
  },
  degraded: {
    label: "Деградация",
    className: "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20",
    dot: "bg-amber-500",
  },
  outage: {
    label: "Сбой",
    className: "bg-red-500/10 text-red-700 dark:text-red-400 border-red-500/20",
    dot: "bg-red-500",
  },
};

export const StatusManagementTab: React.FC = () => {
  const [components, setComponents] = useState<StatusComponent[]>([]);
  const [activeIncidents, setActiveIncidents] = useState<Incident[]>([]);
  const [allIncidents, setAllIncidents] = useState<Incident[]>([]);
  const [config, setConfig] = useState<StatusConfig>({ checkIntervalSeconds: 60, outageThreshold: 3 });
  const [configForm, setConfigForm] = useState<StatusConfig>({ checkIntervalSeconds: 60, outageThreshold: 3 });
  const [overallStatus, setOverallStatus] = useState<string>("operational");
  const [isLoading, setIsLoading] = useState(false);
  const [isRunningChecks, setIsRunningChecks] = useState(false);
  const [isSavingConfig, setIsSavingConfig] = useState(false);

  // Модальные окна и формы инцидентов
  const [isCreateIncidentOpen, setIsCreateIncidentOpen] = useState(false);
  const [creatingComponent, setCreatingComponent] = useState("web");
  const [creatingSeverity, setCreatingSeverity] = useState<"outage" | "degraded">("outage");
  const [creatingTitle, setCreatingTitle] = useState("");
  const [creatingMessage, setCreatingMessage] = useState("");
  const [isSubmittingIncident, setIsSubmittingIncident] = useState(false);

  const [editingIncident, setEditingIncident] = useState<Incident | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editMessage, setEditMessage] = useState("");
  const [editSeverity, setEditSeverity] = useState<"outage" | "degraded">("outage");
  const [isUpdatingIncident, setIsUpdatingIncident] = useState(false);

  const [resolvingIncident, setResolvingIncident] = useState<Incident | null>(null);
  const [resolveMessage, setResolveMessage] = useState("");
  const [isResolving, setIsResolving] = useState(false);

  const fetchOverview = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetch("/api/admin/status/overview", { credentials: "same-origin" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      setOverallStatus(data.summary?.overall || "operational");
      setComponents(data.summary?.components || []);
      setActiveIncidents(data.summary?.activeIncidents || []);
      setAllIncidents(data.incidents || []);
      if (data.config) {
        setConfig(data.config);
        setConfigForm(data.config);
      }
    } catch {
      toast.error("Не удалось загрузить данные мониторинга статуса");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview]);

  const handleRunChecks = async () => {
    setIsRunningChecks(true);
    try {
      const res = await fetch("/api/admin/status/checks/run", {
        method: "POST",
        credentials: "same-origin",
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      toast.success("Диагностические проверки компонентов выполнены");
      await fetchOverview();
    } catch {
      toast.error("Ошибка при принудительном запуске проверок");
    } finally {
      setIsRunningChecks(false);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingConfig(true);
    try {
      const res = await fetch("/api/admin/status/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          checkIntervalSeconds: Number(configForm.checkIntervalSeconds),
          outageThreshold: Number(configForm.outageThreshold),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Ошибка сохранения настроек");
      }
      setConfig(data.config);
      setConfigForm(data.config);
      toast.success("Параметры проверки и порогов обновлены");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Не удалось сохранить конфигурацию");
    } finally {
      setIsSavingConfig(false);
    }
  };

  const handleCreateIncident = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!creatingTitle.trim()) {
      toast.error("Заголовок инцидента обязателен");
      return;
    }
    setIsSubmittingIncident(true);
    try {
      const res = await fetch("/api/admin/status/incidents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          component: creatingComponent,
          severity: creatingSeverity,
          title: creatingTitle.trim(),
          message: creatingMessage.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Не удалось создать инцидент");
      }
      toast.success("Инцидент опубликован на странице статуса");
      setIsCreateIncidentOpen(false);
      setCreatingTitle("");
      setCreatingMessage("");
      await fetchOverview();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Ошибка создания инцидента");
    } finally {
      setIsSubmittingIncident(false);
    }
  };

  const handleUpdateIncident = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingIncident) return;
    if (!editTitle.trim()) {
      toast.error("Заголовок инцидента обязателен");
      return;
    }
    setIsUpdatingIncident(true);
    try {
      const res = await fetch(`/api/admin/status/incidents/${editingIncident.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          title: editTitle.trim(),
          message: editMessage.trim(),
          severity: editSeverity,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Не удалось обновить инцидент");
      }
      toast.success("Данные инцидента обновлены");
      setEditingIncident(null);
      await fetchOverview();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Ошибка обновления инцидента");
    } finally {
      setIsUpdatingIncident(false);
    }
  };

  const handleResolveIncident = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolvingIncident) return;
    setIsResolving(true);
    try {
      const res = await fetch(`/api/admin/status/incidents/${resolvingIncident.id}/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          message: resolveMessage.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Не удалось закрыть инцидент");
      }
      toast.success("Инцидент успешно закрыт");
      setResolvingIncident(null);
      setResolveMessage("");
      await fetchOverview();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Ошибка закрытия инцидента");
    } finally {
      setIsResolving(false);
    }
  };

  const isConfigDirty =
    configForm.checkIntervalSeconds !== config.checkIntervalSeconds ||
    configForm.outageThreshold !== config.outageThreshold;

  const currentBadge = STATUS_BADGES[overallStatus] || STATUS_BADGES.operational;

  return (
    <div className="space-y-6">
      {/* Верхняя шапка раздела */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border/40 pb-5">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight">Публичная страница статуса</h1>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border ${currentBadge.className}`}
            >
              <span className={`size-2 rounded-full ${currentBadge.dot}`} />
              {currentBadge.label}
            </span>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Мониторинг состояния компонентов, публикация инцидентов и настройка порогов сбоев для status.heew.ru
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={fetchOverview}
            disabled={isLoading}
            className="h-9 gap-1.5 text-xs"
          >
            <RefreshCw className={`size-3.5 ${isLoading ? "animate-spin" : ""}`} />
            <span>Обновить</span>
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={handleRunChecks}
            disabled={isRunningChecks}
            className="h-9 gap-1.5 text-xs"
          >
            <Play className={`size-3.5 ${isRunningChecks ? "animate-pulse" : ""}`} />
            <span>Проверить сейчас</span>
          </Button>

          <Button
            size="sm"
            onClick={() => setIsCreateIncidentOpen(true)}
            className="h-9 gap-1.5 text-xs"
          >
            <Plus className="size-3.5" />
            <span>Создать инцидент</span>
          </Button>

          <a
            href="https://status.heew.ru"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-border/70 hover:bg-muted/50 transition-colors"
          >
            <span>status.heew.ru</span>
            <ExternalLink className="size-3 text-muted-foreground" />
          </a>
        </div>
      </div>

      {/* Сетка компонентов */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold tracking-tight text-foreground uppercase text-[12px] text-muted-foreground">
            Компоненты инфраструктуры
          </h2>
          <span className="text-xs text-muted-foreground">
            Всего компонентов: {components.length}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {components.map((comp) => {
            const Icon = COMPONENT_ICONS[comp.code] || Activity;
            const badge = STATUS_BADGES[comp.status] || STATUS_BADGES.operational;
            const uptime24h = comp.uptime?.["24h"];

            return (
              <Card key={comp.code} className="border-border/60 shadow-xs">
                <CardHeader className="p-4 pb-2 flex flex-row items-center justify-between space-y-0">
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 rounded-md bg-muted/60 text-muted-foreground">
                      <Icon className="size-4 text-foreground" />
                    </div>
                    <div>
                      <CardTitle className="text-sm font-medium">{comp.label}</CardTitle>
                      <span className="text-[11px] font-mono text-muted-foreground">{comp.code}</span>
                    </div>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border ${badge.className}`}
                  >
                    <span className={`size-1.5 rounded-full ${badge.dot}`} />
                    {badge.label}
                  </span>
                </CardHeader>
                <CardContent className="p-4 pt-2 space-y-2">
                  <div className="text-xs text-muted-foreground">
                    {comp.detail || "Все запросы и метрики в пределах нормы"}
                  </div>

                  <div className="pt-2 border-t border-border/40 flex items-center justify-between text-[11px] text-muted-foreground">
                    <div className="flex items-center gap-1">
                      <Clock className="size-3" />
                      <span>Отклик: {comp.responseMs !== null ? `${comp.responseMs} мс` : "—"}</span>
                    </div>
                    {uptime24h !== undefined && uptime24h !== null && (
                      <span>Uptime 24ч: {uptime24h.toFixed(1)}%</span>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </div>
      {/* Активные инциденты */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold tracking-tight uppercase text-[12px] text-muted-foreground">
            Активные инциденты ({activeIncidents.length})
          </h2>
        </div>

        {activeIncidents.length === 0 ? (
          <div className="p-6 rounded-lg border border-border/50 bg-muted/20 text-center">
            <CheckCircle2 className="size-6 text-emerald-600 dark:text-emerald-400 mx-auto mb-2" />
            <p className="text-sm font-medium">Активных инцидентов нет</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              Все компоненты работают стабильно, публичных сообщений о сбоях не опубликовано.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {activeIncidents.map((inc) => (
              <Card key={inc.id} className="border-amber-500/30 bg-amber-500/5 shadow-xs">
                <CardHeader className="p-4 pb-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="size-4 text-amber-600 dark:text-amber-400 shrink-0" />
                    <div>
                      <CardTitle className="text-sm font-semibold text-foreground">{inc.title}</CardTitle>
                      <p className="text-xs text-muted-foreground">
                        Компонент: <span className="font-mono text-foreground font-medium">{inc.componentLabel}</span> • Начало:{" "}
                        {new Date(inc.startedAt).toLocaleString("ru-RU")}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setEditingIncident(inc);
                        setEditTitle(inc.title);
                        setEditMessage(inc.message);
                        setEditSeverity(inc.severity === "degraded" ? "degraded" : "outage");
                      }}
                      className="h-8 text-xs gap-1"
                    >
                      <Edit3 className="size-3" />
                      <span>Редактировать</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="default"
                      onClick={() => {
                        setResolvingIncident(inc);
                        setResolveMessage("Работы успешно завершены, сервисы функционируют штатно.");
                      }}
                      className="h-8 text-xs gap-1 bg-emerald-600 hover:bg-emerald-700 text-white"
                    >
                      <CheckCircle2 className="size-3" />
                      <span>Закрыть</span>
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="p-4 pt-1">
                  <div className="p-3 rounded bg-background/80 border border-border/40 text-xs text-foreground whitespace-pre-wrap font-mono">
                    {inc.message || "Сообщение не заполнено."}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>

      {/* Блок настроек порогов и истории */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 pt-2">
        {/* Форма порогов */}
        <Card className="border-border/60 shadow-xs lg:col-span-1">
          <CardHeader className="p-4 pb-3">
            <div className="flex items-center gap-2">
              <Settings className="size-4 text-muted-foreground" />
              <CardTitle className="text-sm font-semibold">Параметры детекции</CardTitle>
            </div>
            <CardDescription className="text-xs">
              Автоматическое определение деградаций и сбоев фоновым чекером
            </CardDescription>
          </CardHeader>
          <CardContent className="p-4 pt-0">
            <form onSubmit={handleSaveConfig} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-foreground">
                  Интервал проверок (секунды)
                </label>
                <Input
                  type="number"
                  min={10}
                  max={3600}
                  value={configForm.checkIntervalSeconds}
                  onChange={(e) =>
                    setConfigForm((prev) => ({ ...prev, checkIntervalSeconds: parseInt(e.target.value) || 60 }))
                  }
                  className="h-8 text-xs font-mono"
                />
                <p className="text-[11px] text-muted-foreground">
                  Период фонового опроса компонентов (от 10 до 3600 сек). Текущее: {config.checkIntervalSeconds}с.
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-foreground">
                  Порог сбоев до открытия инцидента
                </label>
                <Input
                  type="number"
                  min={1}
                  max={20}
                  value={configForm.outageThreshold}
                  onChange={(e) =>
                    setConfigForm((prev) => ({ ...prev, outageThreshold: parseInt(e.target.value) || 3 }))
                  }
                  className="h-8 text-xs font-mono"
                />
                <p className="text-[11px] text-muted-foreground">
                  Количество последовательных ошибок до автоматической смены статуса (1-20). Текущее: {config.outageThreshold}.
                </p>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={!isConfigDirty || isSavingConfig}
                  onClick={() => setConfigForm(config)}
                  className="h-8 text-xs"
                >
                  Сбросить
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={!isConfigDirty || isSavingConfig}
                  className="h-8 text-xs"
                >
                  {isSavingConfig ? "Сохранение..." : "Сохранить"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        {/* Журнал всех инцидентов */}
        <Card className="border-border/60 shadow-xs lg:col-span-2">
          <CardHeader className="p-4 pb-3 flex flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle className="text-sm font-semibold">Журнал инцидентов</CardTitle>
              <CardDescription className="text-xs">
                История открытых и завершённых сбоев на платформе
              </CardDescription>
            </div>
            <span className="text-xs text-muted-foreground">Всего: {allIncidents.length}</span>
          </CardHeader>
          <CardContent className="p-4 pt-0">
            {allIncidents.length === 0 ? (
              <div className="py-8 text-center text-xs text-muted-foreground">
                История инцидентов пуста
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-border/50 text-muted-foreground">
                      <th className="py-2 px-2 font-medium">Статус</th>
                      <th className="py-2 px-2 font-medium">Компонент</th>
                      <th className="py-2 px-2 font-medium">Заголовок</th>
                      <th className="py-2 px-2 font-medium">Начало</th>
                      <th className="py-2 px-2 font-medium">Завершено</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/30 font-mono">
                    {allIncidents.slice(0, 10).map((inc) => {
                      const isResolved = inc.status === "resolved";
                      return (
                        <tr key={inc.id} className="hover:bg-muted/30 transition-colors">
                          <td className="py-2 px-2">
                            <span
                              className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-sans font-medium ${
                                isResolved
                                  ? "bg-muted text-muted-foreground"
                                  : "bg-amber-500/10 text-amber-700 dark:text-amber-400"
                              }`}
                            >
                              {isResolved ? "Решено" : "Активен"}
                            </span>
                          </td>
                          <td className="py-2 px-2 text-foreground font-sans">{inc.componentLabel}</td>
                          <td className="py-2 px-2 text-foreground font-sans max-w-[200px] truncate" title={inc.title}>
                            {inc.title}
                          </td>
                          <td className="py-2 px-2 text-muted-foreground text-[11px]">
                            {new Date(inc.startedAt).toLocaleString("ru-RU", {
                              day: "2-digit",
                              month: "2-digit",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </td>
                          <td className="py-2 px-2 text-muted-foreground text-[11px]">
                            {inc.resolvedAt
                              ? new Date(inc.resolvedAt).toLocaleString("ru-RU", {
                                  day: "2-digit",
                                  month: "2-digit",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })
                              : "—"}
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
      </div>

      {/* Модалка: Создание инцидента */}
      {isCreateIncidentOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 animate-fade-in">
          <Card className="w-full max-w-lg border-border/80 shadow-lg bg-background">
            <CardHeader className="p-4 pb-2">
              <CardTitle className="text-base font-semibold">Создание ручного инцидента</CardTitle>
              <CardDescription className="text-xs">
                Сообщение будет немедленно опубликовано на публичной странице status.heew.ru
              </CardDescription>
            </CardHeader>
            <CardContent className="p-4 pt-2">
              <form onSubmit={handleCreateIncident} className="space-y-3.5">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-medium">Компонент</label>
                    <select
                      className="w-full h-8 px-2 text-xs rounded-md border border-input bg-background"
                      value={creatingComponent}
                      onChange={(e) => setCreatingComponent(e.target.value)}
                    >
                      {components.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.label} ({c.code})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-medium">Уровень проблемы</label>
                    <select
                      className="w-full h-8 px-2 text-xs rounded-md border border-input bg-background"
                      value={creatingSeverity}
                      onChange={(e) => setCreatingSeverity(e.target.value as "outage" | "degraded")}
                    >
                      <option value="outage">Сбой (Outage)</option>
                      <option value="degraded">Деградация (Degraded)</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium">Краткий заголовок</label>
                  <Input
                    placeholder="Например: Плановые регламентные работы"
                    value={creatingTitle}
                    onChange={(e) => setCreatingTitle(e.target.value)}
                    className="h-8 text-xs"
                    required
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium">Публичное описание для пользователей</label>
                  <Textarea
                    placeholder="Опишите характер работ или причины задержки..."
                    value={creatingMessage}
                    onChange={(e) => setCreatingMessage(e.target.value)}
                    className="text-xs min-h-[90px] font-mono"
                  />
                </div>

                <div className="pt-2 flex items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isSubmittingIncident}
                    onClick={() => setIsCreateIncidentOpen(false)}
                    className="h-8 text-xs"
                  >
                    Отмена
                  </Button>
                  <Button type="submit" size="sm" disabled={isSubmittingIncident} className="h-8 text-xs">
                    {isSubmittingIncident ? "Публикация..." : "Опубликовать инцидент"}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Модалка: Редактирование инцидента */}
      {editingIncident && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 animate-fade-in">
          <Card className="w-full max-w-lg border-border/80 shadow-lg bg-background">
            <CardHeader className="p-4 pb-2">
              <CardTitle className="text-base font-semibold">Обновление информации об инциденте</CardTitle>
              <CardDescription className="text-xs">
                Инцидент #{editingIncident.id} ({editingIncident.componentLabel})
              </CardDescription>
            </CardHeader>
            <CardContent className="p-4 pt-2">
              <form onSubmit={handleUpdateIncident} className="space-y-3.5">
                <div className="space-y-1">
                  <label className="text-xs font-medium">Уровень проблемы</label>
                  <select
                    className="w-full h-8 px-2 text-xs rounded-md border border-input bg-background"
                    value={editSeverity}
                    onChange={(e) => setEditSeverity(e.target.value as "outage" | "degraded")}
                  >
                    <option value="outage">Сбой (Outage)</option>
                    <option value="degraded">Деградация (Degraded)</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium">Заголовок</label>
                  <Input
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="h-8 text-xs"
                    required
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium">Текущий ход устранения / Публичное сообщение</label>
                  <Textarea
                    value={editMessage}
                    onChange={(e) => setEditMessage(e.target.value)}
                    className="text-xs min-h-[90px] font-mono"
                  />
                </div>

                <div className="pt-2 flex items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isUpdatingIncident}
                    onClick={() => setEditingIncident(null)}
                    className="h-8 text-xs"
                  >
                    Отмена
                  </Button>
                  <Button type="submit" size="sm" disabled={isUpdatingIncident} className="h-8 text-xs">
                    {isUpdatingIncident ? "Сохранение..." : "Сохранить изменения"}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Модалка: Закрытие инцидента */}
      {resolvingIncident && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 animate-fade-in">
          <Card className="w-full max-w-lg border-border/80 shadow-lg bg-background">
            <CardHeader className="p-4 pb-2">
              <CardTitle className="text-base font-semibold">Завершение инцидента</CardTitle>
              <CardDescription className="text-xs">
                Инцидент #{resolvingIncident.id} ({resolvingIncident.title}) будет переведён в статус "Решено"
              </CardDescription>
            </CardHeader>
            <CardContent className="p-4 pt-2">
              <form onSubmit={handleResolveIncident} className="space-y-3.5">
                <div className="space-y-1">
                  <label className="text-xs font-medium">Финальное сообщение / Резюме решения</label>
                  <Textarea
                    value={resolveMessage}
                    onChange={(e) => setResolveMessage(e.target.value)}
                    className="text-xs min-h-[90px] font-mono"
                    placeholder="Укажите, что было сделано для устранения сбоя..."
                  />
                </div>

                <div className="pt-2 flex items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isResolving}
                    onClick={() => setResolvingIncident(null)}
                    className="h-8 text-xs"
                  >
                    Отмена
                  </Button>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={isResolving}
                    className="h-8 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                  >
                    {isResolving ? "Закрытие..." : "Подтвердить закрытие"}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
};




