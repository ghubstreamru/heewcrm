import React, { useEffect, useState, useRef } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
import { useAuth } from '@/context/auth-context';
import {
  Activity,
  Radio,
  Terminal,
  Copy,
  Pause,
  Play,
  Trash2,
  Search,
  ExternalLink,
  Check,
  Bell,
  Sparkles,
  Smartphone,
  BarChart3,
  Layers,
  HardDrive,
  Shield,
  CheckSquare,
} from 'lucide-react';

interface LogEntry {
  id: string;
  timestamp: string;
  level: string;
  levelNumber: number;
  message: string;
  service: string;
  clinicId: number | null;
  correlationId: string | null;
  durationMs: number | null;
  http?: {
    method: string;
    path: string;
    status: number;
    ip: string;
  };
  error?: {
    name: string;
    message: string;
    stack?: string;
  };
}

interface AlertChannelsConfig {
  loopWebhookUrl: string;
  loopChannel: string;
  loopUsername: string;
  ntfyTopic: string;
  customWebhookUrl: string;
}

interface WeeekConfig {
  configured: boolean;
  apiKey: string;
  apiUrl: string;
  projectId: string;
  boardId: string;
  boardColumnId: string;
  emergencyColumnId: string;
  postMortemColumnId: string;
  autoPostMortem: boolean;
  autoCriticalTask: boolean;
}

export const TelemetryTab: React.FC = () => {
  const { settings } = useAuth();
  const grafanaUrl = settings?.grafana_url || 'https://grafana.heew.ru';
  const [activeTab, setActiveTab] = useState<'grafana' | 'logs' | 'alerts'>('grafana');

  // Live Logs state
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [logLevelFilter, setLogLevelFilter] = useState<string>('ALL');
  const [logSearchQuery, setLogSearchQuery] = useState<string>('');
  const [isStreamingPaused, setIsStreamingPaused] = useState(false);
  const [selectedLogForJson, setSelectedLogForJson] = useState<LogEntry | null>(null);
  const logsContainerRef = useRef<HTMLDivElement>(null);

  // Alerts state
  const [alertChannels, setAlertChannels] = useState<AlertChannelsConfig>({
    loopWebhookUrl: '',
    loopChannel: '#sre-alerts',
    loopUsername: 'Heew SRE Alert Bot',
    ntfyTopic: '',
    customWebhookUrl: '',
  });
  const [isSavingChannels, setIsSavingChannels] = useState(false);
  const [isSendingTest, setIsSendingTest] = useState(false);
  const [copiedMetricUrl, setCopiedMetricUrl] = useState(false);
  const [copiedCommand, setCopiedCommand] = useState(false);

  // WEEEK state
  const [weeekConfig, setWeeekConfig] = useState<WeeekConfig>({
    configured: false,
    apiKey: '',
    apiUrl: 'https://api.weeek.net/public/v1',
    projectId: '1',
    boardId: '1',
    boardColumnId: '4',
    emergencyColumnId: '4',
    postMortemColumnId: '5',
    autoPostMortem: true,
    autoCriticalTask: true,
  });
  const [weeekProjects, setWeeekProjects] = useState<any[]>([]);
  const [weeekColumns, setWeeekColumns] = useState<any[]>([]);
  const [isSavingWeeek, setIsSavingWeeek] = useState(false);
  const [isTestingWeeek, setIsTestingWeeek] = useState(false);

  // SSE поток логов
  useEffect(() => {
    if (activeTab !== 'logs') return;
    const eventSource = new EventSource('/api/admin/telemetry/logs/stream');
    eventSource.onmessage = (event) => {
      if (isStreamingPaused) return;
      try {
        const entry = JSON.parse(event.data) as LogEntry;
        setLogs((prev) => [...prev.slice(-400), entry]);
      } catch {
        // ignore
      }
    };
    return () => eventSource.close();
  }, [activeTab, isStreamingPaused]);

  // Загрузка настроек алертов и WEEEK
  useEffect(() => {
    fetch('/api/admin/telemetry/alerts', { credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json().catch(() => null) : Promise.reject(new Error('alerts'))))
      .then((data) => {
        if (data?.channels) {
          setAlertChannels((prev) => ({
            ...prev,
            loopWebhookUrl: data.channels.loopWebhookUrl || data.channels.mattermostWebhookUrl || prev.loopWebhookUrl,
            loopChannel: data.channels.loopChannel || data.channels.mattermostChannel || prev.loopChannel,
            loopUsername: data.channels.loopUsername || data.channels.mattermostUsername || prev.loopUsername,
            ntfyTopic: data.channels.ntfyTopic || prev.ntfyTopic,
            customWebhookUrl: data.channels.customWebhookUrl || prev.customWebhookUrl,
          }));
        }
      })
      .catch(() => {
        toast.error('Не удалось загрузить настройки каналов оповещений');
      });

    fetch('/api/admin/integrations/weeek/config', { credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json().catch(() => null) : Promise.reject(new Error('weeek'))))
      .then((data) => {
        if (!data) return;
        setWeeekConfig(data);
        if (!data.configured) return;
        fetch('/api/admin/integrations/weeek/projects', { credentials: 'same-origin' })
          .then((res) => (res.ok ? res.json().catch(() => null) : null))
          .then((proj) => {
            if (proj?.projects && Array.isArray(proj.projects)) setWeeekProjects(proj.projects);
          })
          .catch(() => {
            toast.error('Не удалось загрузить проекты WEEEK');
          });
        const targetBoardId = data.boardId || data.defaultBoardId || 1;
        fetch(`/api/admin/integrations/weeek/board-columns?boardId=${encodeURIComponent(String(targetBoardId))}`, { credentials: 'same-origin' })
          .then((res) => (res.ok ? res.json().catch(() => null) : null))
          .then((cols) => {
            if (cols?.columns && Array.isArray(cols.columns)) setWeeekColumns(cols.columns);
          })
          .catch(() => {
            toast.error('Не удалось загрузить колонки доски WEEEK');
          });
      })
      .catch(() => {
        toast.error('Не удалось загрузить конфигурацию WEEEK');
      });
  }, []);

  const handleSaveAlertChannels = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingChannels(true);
    try {
      const res = await fetch('/api/admin/telemetry/alerts/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(alertChannels),
      });
      if (res.ok) {
        toast.success('Настройки оповещений сохранены');
      } else {
        toast.error('Ошибка сохранения настроек');
      }
    } catch {
      toast.error('Ошибка сети');
    } finally {
      setIsSavingChannels(false);
    }
  };

  const handleSaveWeeekConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingWeeek(true);
    try {
      const res = await fetch('/api/admin/integrations/weeek/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(weeekConfig),
      });
      if (res.ok) {
        const data = await res.json();
        setWeeekConfig(data);
        toast.success('Настройки WEEEK сохранены');
      } else {
        toast.error('Ошибка сохранения настроек WEEEK');
      }
    } catch {
      toast.error('Ошибка сети');
    } finally {
      setIsSavingWeeek(false);
    }
  };

  const handleTestWeeekTask = async () => {
    setIsTestingWeeek(true);
    try {
      const res = await fetch('/api/admin/integrations/weeek/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
      });
      const data = await res.json();
      if (res.ok && data.success) {
        toast.success(`Тестовая задача #${data.taskId} успешно создана в WEEEK!`);
      } else {
        toast.error(data.error || 'Не удалось создать задачу в WEEEK');
      }
    } catch (err: any) {
      toast.error(err?.message || 'Ошибка отправки в WEEEK');
    } finally {
      setIsTestingWeeek(false);
    }
  };

  const handleSendTestAlert = async () => {
    setIsSendingTest(true);
    try {
      const res = await fetch('/api/admin/telemetry/alerts/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ channel: 'all' }),
      });
      if (res.ok) {
        toast.success('Тестовая сирена успешно отправлена!');
      } else {
        toast.error('Не удалось отправить тестовый сигнал');
      }
    } catch {
      toast.error('Ошибка отправки');
    } finally {
      setIsSendingTest(false);
    }
  };

  const handleCopyMetricsUrl = () => {
    const fullUrl = `${window.location.origin}/metrics`;
    navigator.clipboard.writeText(fullUrl);
    setCopiedMetricUrl(true);
    toast.success('Prometheus endpoint скопирован: /metrics');
    setTimeout(() => setCopiedMetricUrl(false), 2500);
  };

  const handleCopyDockerCmd = () => {
    navigator.clipboard.writeText('docker compose -f deploy/monitoring/docker-compose.monitoring.yml up -d');
    setCopiedCommand(true);
    toast.success('Команда запуска Docker скопирована в буфер');
    setTimeout(() => setCopiedCommand(false), 2500);
  };

  const filteredLogs = logs.filter((log) => {
    if (logLevelFilter !== 'ALL' && log.level !== logLevelFilter) return false;
    if (logSearchQuery.trim()) {
      const q = logSearchQuery.toLowerCase();
      return (
        log.message.toLowerCase().includes(q) ||
        (log.correlationId && log.correlationId.toLowerCase().includes(q)) ||
        (log.http && log.http.path.toLowerCase().includes(q))
      );
    }
    return true;
  });

  const getLogLevelBadge = (level: string) => {
    switch (level) {
      case 'ERROR':
      case 'FATAL':
        return <span className="px-1.5 py-0.5 rounded text-[9px] font-bold font-mono bg-red-500/20 text-red-600 dark:text-red-400 border border-red-500/30">ERROR</span>;
      case 'WARN':
        return <span className="px-1.5 py-0.5 rounded text-[9px] font-bold font-mono bg-amber-500/20 text-amber-600 dark:text-amber-400 border border-amber-500/30">WARN</span>;
      default:
        return <span className="px-1.5 py-0.5 rounded text-[9px] font-bold font-mono bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">INFO</span>;
    }
  };

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Шапка раздела */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 p-5 rounded-2xl bg-card border border-border/80 shadow-sm">
        <div className="flex items-center gap-3.5">
          <div className="p-3 rounded-2xl bg-primary text-primary-foreground shadow-md shadow-primary/20">
            <BarChart3 className="size-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-black text-foreground tracking-tight">
                Observability Стек: Grafana, Prometheus & Loki
              </h2>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-primary/10 text-primary border border-primary/20">
                Production-Grade
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Промышленный мониторинг на базе временных рядов (PromQL), логов (LogQL), квантилей P95/P99 и экстренных алертов.
            </p>
          </div>
        </div>

        {/* Вкладки */}
        <div className="flex items-center gap-1.5 p-1 rounded-xl bg-muted/50 border border-border/60">
          <button
            onClick={() => setActiveTab('grafana')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
              activeTab === 'grafana'
                ? 'bg-card text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <BarChart3 className="size-3.5 text-primary" />
            Grafana Стек
          </button>
          <button
            onClick={() => setActiveTab('logs')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
              activeTab === 'logs'
                ? 'bg-card text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Radio className="size-3.5 text-emerald-600" />
            Live Логи (Loki SSE)
          </button>
          <button
            onClick={() => setActiveTab('alerts')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
              activeTab === 'alerts'
                ? 'bg-card text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Bell className="size-3.5 text-amber-600" />
            Алерты и каналы
          </button>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 1. ПОДРАЗДЕЛ: GRAFANA СТЕК & ДАШБОРДЫ */}
      {/* ========================================================================= */}
      {activeTab === 'grafana' && (
        <div className="space-y-6">
          {/* Плашка быстрого запуска и перехода */}
          <div className="p-5 rounded-2xl bg-gradient-to-r from-primary/10 via-primary/5 to-transparent border border-primary/20 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 shadow-sm">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="size-2.5 rounded-full bg-emerald-500 animate-pulse" />
                <h3 className="text-sm font-black text-foreground">
                  Локальный Grafana Стек полностью настроен и готов к запуску
                </h3>
              </div>
              <p className="text-xs text-muted-foreground max-w-2xl">
                Prometheus скрапит эндпоинт <code>/metrics</code> каждые 10 секунд. Loki собирает структурированные логи. Grafana автоматически загружает все 3 дашборда при старте.
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Button
                variant="outline"
                size="sm"
                onClick={handleCopyMetricsUrl}
                className="h-8 gap-1.5 text-xs font-semibold rounded-lg bg-card"
              >
                {copiedMetricUrl ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />}
                {copiedMetricUrl ? 'Скопировано!' : 'Prometheus /metrics'}
              </Button>

              <Button
                variant="outline"
                size="sm"
                onClick={handleCopyDockerCmd}
                className="h-8 gap-1.5 text-xs font-semibold rounded-lg bg-card"
              >
                {copiedCommand ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />}
                {copiedCommand ? 'Скопировано!' : 'Команда Docker Compose'}
              </Button>

              <a
                href={grafanaUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 h-8 px-4 text-xs font-bold bg-primary text-primary-foreground hover:bg-primary/90 rounded-lg shadow-sm"
              >
                <ExternalLink className="size-3.5" />
                Открыть Grafana (:3002)
              </a>
            </div>
          </div>

          {/* 3 Готовых Дашборда Grafana */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Дашборд 1 */}
            <Card className="border-border/80 shadow-sm rounded-2xl flex flex-col justify-between">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <span className="p-2 rounded-xl bg-blue-500/10 text-blue-600">
                    <Activity className="size-4" />
                  </span>
                  <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
                    PromQL · Time Series
                  </span>
                </div>
                <CardTitle className="text-sm font-bold text-foreground mt-3">
                  01. Golden Signals & Performance
                </CardTitle>
                <CardDescription className="text-xs leading-relaxed">
                  RPS по HTTP статусам, квантили задержки P50/P90/P95/P99, процент ошибок, память V8 Heap и интенсивность AI-токенов.
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-0 pb-4">
                <p className="text-[10px] font-mono text-muted-foreground p-2 rounded-lg bg-muted/40 border">
                  UID: <code>heew-golden-signals</code>
                </p>
              </CardContent>
            </Card>

            {/* Дашборд 2 */}
            <Card className="border-border/80 shadow-sm rounded-2xl flex flex-col justify-between">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <span className="p-2 rounded-xl bg-purple-500/10 text-purple-600">
                    <Terminal className="size-4" />
                  </span>
                  <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
                    LogQL · Live Stream
                  </span>
                </div>
                <CardTitle className="text-sm font-bold text-foreground mt-3">
                  02. Loki Log Explorer & Incidents
                </CardTitle>
                <CardDescription className="text-xs leading-relaxed">
                  Гистограмма объемов логов по уровням (ERROR, WARN, INFO), изолированный стрим 5xx ошибок и поиск по Correlation ID.
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-0 pb-4">
                <p className="text-[10px] font-mono text-muted-foreground p-2 rounded-lg bg-muted/40 border">
                  UID: <code>heew-loki-logs</code>
                </p>
              </CardContent>
            </Card>

            {/* Дашборд 3 */}
            <Card className="border-border/80 shadow-sm rounded-2xl flex flex-col justify-between">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <span className="p-2 rounded-xl bg-emerald-500/10 text-emerald-600">
                    <HardDrive className="size-4" />
                  </span>
                  <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
                    Storage & Redis
                  </span>
                </div>
                <CardTitle className="text-sm font-bold text-foreground mt-3">
                  03. SQLite, WAL I/O & Redis Health
                </CardTitle>
                <CardDescription className="text-xs leading-relaxed">
                  Размер основного файла базы и журнала WAL, частота чекпоинтов, целостность связей FK и статус подключения Redis.
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-0 pb-4">
                <p className="text-[10px] font-mono text-muted-foreground p-2 rounded-lg bg-muted/40 border">
                  UID: <code>heew-database-redis</code>
                </p>
              </CardContent>
            </Card>
          </div>

          {/* Инструкция по портам и источникам */}
          <Card className="border-border/80 shadow-sm rounded-2xl p-5 space-y-3">
            <p className="text-xs font-bold text-foreground flex items-center gap-2">
              <Layers className="size-4 text-primary" />
              Архитектура мониторинга и сервисов SRE:
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded-xl border bg-card space-y-1">
                <p className="font-bold text-foreground">Grafana UI (SSO)</p>
                <p className="text-[11px] text-muted-foreground">Дашборды метрик, логов и базы данных</p>
                <p className="text-[10px] text-muted-foreground">URL: <a href={grafanaUrl} target="_blank" rel="noreferrer" className="text-primary underline font-bold">{grafanaUrl}</a></p>
              </div>
              <div className="p-3 rounded-xl border bg-card space-y-1">
                <p className="font-bold text-foreground">Prometheus Server</p>
                <p className="text-[11px] text-muted-foreground">Сбор метрик на порту <code>9090</code> (скрапит <code>:5000/metrics</code>)</p>
                <p className="text-[10px] text-muted-foreground">Контур: <span className="font-mono text-foreground font-semibold">127.0.0.1:9090 (Внутренний)</span></p>
              </div>
              <div className="p-3 rounded-xl border bg-card space-y-1">
                <p className="font-bold text-foreground">Grafana Loki</p>
                <p className="text-[11px] text-muted-foreground">Прием и хранение JSON-логов на порту <code>3100</code></p>
                <p className="text-[10px] text-muted-foreground">Контур: <span className="font-mono text-foreground font-semibold">127.0.0.1:3100 (Внутренний)</span></p>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 2. ПОДРАЗДЕЛ: LIVE LOG STREAMER (LOKI SSE) */}
      {/* ========================================================================= */}
      {activeTab === 'logs' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-3 rounded-2xl bg-card border border-border/80 shadow-sm">
            <div className="flex items-center gap-2 flex-1 w-full sm:w-auto">
              <div className="relative flex-1 sm:w-80">
                <Search className="absolute left-3 top-2 size-3.5 text-muted-foreground" />
                <Input
                  type="text"
                  placeholder="Поиск по тексту, пути, correlationId..."
                  value={logSearchQuery}
                  onChange={(e) => setLogSearchQuery(e.target.value)}
                  className="pl-8 h-8 text-xs rounded-lg"
                />
              </div>
              <div className="flex items-center gap-1">
                {['ALL', 'INFO', 'WARN', 'ERROR'].map((lvl) => (
                  <button
                    key={lvl}
                    onClick={() => setLogLevelFilter(lvl)}
                    className={`px-2.5 py-1 rounded-md text-[10px] font-bold transition-all ${
                      logLevelFilter === lvl
                        ? 'bg-primary text-primary-foreground shadow-sm'
                        : 'bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground'
                    }`}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsStreamingPaused(!isStreamingPaused)}
                className={`h-8 gap-1.5 text-xs font-semibold rounded-lg ${isStreamingPaused ? 'bg-amber-500/10 text-amber-700 border-amber-500/30' : ''}`}
              >
                {isStreamingPaused ? <Play className="size-3 text-amber-600" /> : <Pause className="size-3" />}
                {isStreamingPaused ? 'Возобновить' : 'Пауза'}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setLogs([])}
                className="h-8 gap-1.5 text-xs font-semibold rounded-lg text-muted-foreground hover:text-destructive"
              >
                <Trash2 className="size-3" />
                Очистить
              </Button>
            </div>
          </div>

          <div
            ref={logsContainerRef}
            className="p-4 rounded-2xl bg-zinc-950 text-zinc-100 font-mono text-[11px] leading-relaxed max-h-[550px] overflow-y-auto border border-zinc-800 shadow-inner space-y-1"
          >
            {filteredLogs.length === 0 ? (
              <div className="text-center py-16 text-zinc-500">
                <Terminal className="size-8 mx-auto mb-2 opacity-40" />
                Ожидание входящих событий логов...
              </div>
            ) : (
              filteredLogs.map((log) => (
                <div
                  key={log.id}
                  onClick={() => setSelectedLogForJson(log)}
                  className="flex items-start gap-2.5 py-1 px-2 rounded hover:bg-zinc-900 cursor-pointer transition-colors group"
                >
                  <span className="text-zinc-500 shrink-0 text-[10px]">
                    {new Date(log.timestamp).toLocaleTimeString()}
                  </span>
                  <span className="shrink-0">{getLogLevelBadge(log.level)}</span>
                  {log.http && (
                    <span className={`shrink-0 font-bold ${log.http.status >= 500 ? 'text-red-400' : log.http.status >= 400 ? 'text-amber-400' : 'text-cyan-400'}`}>
                      {log.http.method} {log.http.status}
                    </span>
                  )}
                  <span className="text-zinc-200 break-all flex-1">{log.message}</span>
                  {log.durationMs !== null && (
                    <span className="text-zinc-500 shrink-0 text-[10px] font-bold">
                      {log.durationMs}ms
                    </span>
                  )}
                  {log.clinicId && (
                    <span className="px-1.5 py-0.2 rounded bg-zinc-800 text-zinc-400 text-[9px] shrink-0">
                      c:{log.clinicId}
                    </span>
                  )}
                </div>
              ))
            )}
          </div>

          {selectedLogForJson && (
            <Card className="border-border/80 shadow-md rounded-2xl bg-card p-4 space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-foreground flex items-center gap-2">
                  <Terminal className="size-3.5 text-primary" />
                  Детали структурированного события (JSON Context)
                </p>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setSelectedLogForJson(null)}
                  className="h-6 text-xs"
                >
                  Закрыть
                </Button>
              </div>
              <pre className="p-3 rounded-xl bg-zinc-950 text-emerald-400 font-mono text-[11px] overflow-x-auto max-h-64 border border-zinc-800">
                {JSON.stringify(selectedLogForJson, null, 2)}
              </pre>
            </Card>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* 3. ПОДРАЗДЕЛ: АЛЕРТЫ И ОПОВЕЩЕНИЯ (LOOP.RU & NTFY) */}
      {/* ========================================================================= */}
      {activeTab === 'alerts' && (
        <>
          <Card className="border-border/80 shadow-sm rounded-2xl">
            <CardHeader className="pb-3 border-b border-border/60 flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-sm font-bold flex items-center gap-2">
                  <Bell className="size-4 text-primary" />
                  Каналы оперативного оповещения и SRE-эскалации (Loop & Push)
                </CardTitle>
                <CardDescription className="text-xs">
                  Настройте корпоративный мессенджер Loop (https://loop.ru), экстренные Push-сирены Ntfy и чат-ботов.
                </CardDescription>
              </div>
              <Button
                size="sm"
                onClick={handleSendTestAlert}
                disabled={isSendingTest}
                className="h-8 gap-1.5 text-xs font-bold bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl shadow-sm"
              >
                <Sparkles className="size-3.5" />
                {isSendingTest ? 'Отправка...' : '[TEST] Проверить отправку алертов'}
              </Button>
            </CardHeader>
            <CardContent className="p-5">
              <form onSubmit={handleSaveAlertChannels} className="space-y-4">
                {/* 1. Loop (Loop.ru) Webhook */}
                <div className="p-4 rounded-xl border bg-card space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-foreground font-bold text-xs">
                      <Shield className="size-4 text-sky-500" />
                      1. Корпоративный мессенджер Loop (Loop.ru ChatOps)
                    </div>
                    <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-sky-50 text-sky-700 border border-sky-200">
                      Loop.ru · Incoming Webhooks
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Российский защищенный мессенджер <strong>Loop</strong> (IVA Technologies). Укажите URL входящего вебхука из настроек интеграций вашего рабочего пространства:
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <p className="text-[10px] text-muted-foreground mb-1">Loop Incoming Webhook URL:</p>
                      <Input
                        type="url"
                        placeholder="https://your-workspace.loop.ru/hooks/xxxx..."
                        value={alertChannels.loopWebhookUrl}
                        onChange={(e) => setAlertChannels({ ...alertChannels, loopWebhookUrl: e.target.value })}
                        className="text-xs rounded-xl font-mono"
                      />
                    </div>
                    <div>
                      <p className="text-[10px] text-muted-foreground mb-1">Канал (Channel):</p>
                      <Input
                        type="text"
                        placeholder="#sre-alerts"
                        value={alertChannels.loopChannel}
                        onChange={(e) => setAlertChannels({ ...alertChannels, loopChannel: e.target.value })}
                        className="text-xs rounded-xl font-mono"
                      />
                    </div>
                  </div>
                </div>

                {/* 2. Ntfy.sh */}
                <div className="p-4 rounded-xl border bg-card space-y-2">
                  <div className="flex items-center gap-2 text-foreground font-bold text-xs">
                    <Smartphone className="size-4 text-emerald-600" />
                    2. Ntfy.sh (Экстренный Push на телефон · Пробивает беззвучный режим)
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Установите бесплатное приложение <code>ntfy</code> на Android/iOS и укажите имя секретной темы (топика):
                  </p>
                  <Input
                    type="text"
                    placeholder="Например: heew-alerts-vetcrm-987123"
                    value={alertChannels.ntfyTopic}
                    onChange={(e) => setAlertChannels({ ...alertChannels, ntfyTopic: e.target.value })}
                    className="text-xs rounded-xl"
                  />
                </div>

                {/* 3. Custom Webhook */}
                <div className="p-4 rounded-xl border bg-card space-y-2">
                  <div className="flex items-center gap-2 text-foreground font-bold text-xs">
                    <Radio className="size-4 text-purple-600" />
                    3. Пользовательский Webhook (Внешние интеграции и SIEM)
                  </div>
                  <Input
                    type="url"
                    placeholder="https://your-monitoring-system.com/webhook"
                    value={alertChannels.customWebhookUrl}
                    onChange={(e) => setAlertChannels({ ...alertChannels, customWebhookUrl: e.target.value })}
                    className="text-xs rounded-xl font-mono"
                  />
                </div>

                <div className="flex justify-end pt-2">
                  <Button
                    type="submit"
                    disabled={isSavingChannels}
                    className="h-9 px-5 text-xs font-bold bg-primary text-primary-foreground rounded-xl"
                  >
                    {isSavingChannels ? 'Сохранение...' : 'Сохранить все каналы'}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          {/* ========================================================================= */}
          {/* 4. ИНТЕГРАЦИЯ С ТАСК-ТРЕКЕРОМ WEEEK (https://weeek.net) */}
          {/* ========================================================================= */}
          <Card className="border-border/80 shadow-sm rounded-2xl mt-5">
            <CardHeader className="pb-3 border-b border-border/60 flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-sm font-bold flex items-center gap-2">
                  <CheckSquare className="size-4 text-primary" />
                  Интеграция с таск-трекером WEEEK (https://weeek.net)
                </CardTitle>
                <CardDescription className="text-xs">
                  Автоматическое создание задач в WEEEK при инцидентах, фиксация постмортемов и чек-листов надежности.
                </CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <span className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${
                  weeekConfig.configured
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-amber-50 text-amber-700 border-amber-200'
                }`}>
                  {weeekConfig.configured ? '[ПОДКЛЮЧЕНО]' : '[НЕ НАСТРОЕНО]'}
                </span>
                <Button
                  size="sm"
                  onClick={handleTestWeeekTask}
                  disabled={isTestingWeeek}
                  className="h-8 gap-1.5 text-xs font-bold bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl shadow-sm"
                >
                  <Sparkles className="size-3.5" />
                  {isTestingWeeek ? 'Создание...' : '[TEST] Создать задачу в WEEEK'}
                </Button>
              </div>
            </CardHeader>
            <CardContent className="p-5">
              <form onSubmit={handleSaveWeeekConfig} className="space-y-4">
                <div className="p-4 rounded-xl border bg-card space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-foreground font-bold text-xs">
                      <Shield className="size-4 text-sky-500" />
                      REST API WEEEK v1 (Bearer Token)
                    </div>
                    <span className="text-[10px] font-mono text-muted-foreground">
                      https://api.weeek.net/public/v1
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Получите Access Token в настройках рабочего пространства WEEEK (<em>Настройки ➔ API</em>) и укажите его:
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <p className="text-[10px] text-muted-foreground mb-1">WEEEK API Token:</p>
                      <Input
                        type="text"
                        placeholder="Вставьте WEEEK API Token"
                        value={weeekConfig.apiKey}
                        onChange={(e) => setWeeekConfig({ ...weeekConfig, apiKey: e.target.value })}
                        className="text-xs rounded-xl font-mono"
                      />
                    </div>
                    <div>
                      <p className="text-[10px] text-muted-foreground mb-1">ID проекта (Project ID):</p>
                      {weeekProjects.length > 0 ? (
                        <select
                          value={weeekConfig.projectId}
                          onChange={(e) => setWeeekConfig({ ...weeekConfig, projectId: e.target.value })}
                          className="w-full h-9 rounded-xl border border-input bg-background px-3 py-1 text-xs shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring font-mono"
                        >
                          <option value="">(Без привязки к проекту)</option>
                          {weeekProjects.map((p) => (
                            <option key={p.id} value={String(p.id)}>
                              {p.name || p.title || `Проект #${p.id}`} (ID: {p.id})
                            </option>
                          ))}
                        </select>
                      ) : (
                        <Input
                          type="text"
                          placeholder="Например: 1"
                          value={weeekConfig.projectId}
                          onChange={(e) => setWeeekConfig({ ...weeekConfig, projectId: e.target.value })}
                          className="text-xs rounded-xl font-mono"
                        />
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
                    <div>
                      <p className="text-[10px] text-muted-foreground mb-1">ID доски (Board ID):</p>
                      <Input
                        type="text"
                        placeholder="1"
                        value={weeekConfig.boardId}
                        onChange={(e) => setWeeekConfig({ ...weeekConfig, boardId: e.target.value })}
                        className="text-xs rounded-xl font-mono"
                      />
                    </div>
                    <div>
                      <p className="text-[10px] text-muted-foreground mb-1">Колонка аварий [CRITICAL]:</p>
                      {weeekColumns.length > 0 ? (
                        <select
                          value={weeekConfig.emergencyColumnId}
                          onChange={(e) => setWeeekConfig({ ...weeekConfig, emergencyColumnId: e.target.value })}
                          className="w-full h-9 rounded-xl border border-input bg-background px-3 py-1 text-xs shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring font-mono"
                        >
                          {weeekColumns.map((c) => (
                            <option key={c.id} value={String(c.id)}>
                              {c.name} (ID: {c.id})
                            </option>
                          ))}
                        </select>
                      ) : (
                        <Input
                          type="text"
                          placeholder="4"
                          value={weeekConfig.emergencyColumnId}
                          onChange={(e) => setWeeekConfig({ ...weeekConfig, emergencyColumnId: e.target.value })}
                          className="text-xs rounded-xl font-mono"
                        />
                      )}
                    </div>
                    <div>
                      <p className="text-[10px] text-muted-foreground mb-1">Колонка Постмортемов:</p>
                      {weeekColumns.length > 0 ? (
                        <select
                          value={weeekConfig.postMortemColumnId}
                          onChange={(e) => setWeeekConfig({ ...weeekConfig, postMortemColumnId: e.target.value })}
                          className="w-full h-9 rounded-xl border border-input bg-background px-3 py-1 text-xs shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring font-mono"
                        >
                          {weeekColumns.map((c) => (
                            <option key={c.id} value={String(c.id)}>
                              {c.name} (ID: {c.id})
                            </option>
                          ))}
                        </select>
                      ) : (
                        <Input
                          type="text"
                          placeholder="5"
                          value={weeekConfig.postMortemColumnId}
                          onChange={(e) => setWeeekConfig({ ...weeekConfig, postMortemColumnId: e.target.value })}
                          className="text-xs rounded-xl font-mono"
                        />
                      )}
                    </div>
                  </div>
                </div>

                {/* Настройки автоматизации */}
                <div className="p-4 rounded-xl border bg-card space-y-3">
                  <div className="text-foreground font-bold text-xs flex items-center gap-2">
                    <Layers className="size-4 text-indigo-500" />
                    Правила автоматической постановки задач в WEEEK
                  </div>
                  <div className="space-y-2">
                    <label className="flex items-center gap-2.5 text-xs text-foreground cursor-pointer">
                      <input
                        type="checkbox"
                        checked={weeekConfig.autoPostMortem}
                        onChange={(e) => setWeeekConfig({ ...weeekConfig, autoPostMortem: e.target.checked })}
                        className="rounded border-border size-4 text-primary focus:ring-0"
                      />
                      <span>
                        <strong>Авто-Постмортем:</strong> Создавать задачу постмортема с чек-листом доработок при закрытии инцидента (Фаза 2)
                      </span>
                    </label>
                    <label className="flex items-center gap-2.5 text-xs text-foreground cursor-pointer">
                      <input
                        type="checkbox"
                        checked={weeekConfig.autoCriticalTask}
                        onChange={(e) => setWeeekConfig({ ...weeekConfig, autoCriticalTask: e.target.checked })}
                        className="rounded border-border size-4 text-primary focus:ring-0"
                      />
                      <span>
                        <strong>Экстренная задача:</strong> Создавать срочную задачу со статусом «Срочно» и дедлайном сегодня при авариях <code>[CRITICAL]</code>
                      </span>
                    </label>
                  </div>
                </div>

                <div className="flex justify-end pt-2">
                  <Button
                    type="submit"
                    disabled={isSavingWeeek}
                    className="h-9 px-5 text-xs font-bold bg-primary text-primary-foreground rounded-xl"
                  >
                    {isSavingWeeek ? 'Сохранение...' : 'Сохранить настройки WEEEK'}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
};
