import React, { useEffect, useState, useRef } from 'react';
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
  BarChart3,
  HardDrive,
  Layers,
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

export const TelemetryTab: React.FC = () => {
  const { settings } = useAuth();
  const grafanaUrl = settings?.grafana_url || 'https://grafana.heew.ru';
  const [activeTab, setActiveTab] = useState<'grafana' | 'logs'>('grafana');

  // Live Logs state
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [logLevelFilter, setLogLevelFilter] = useState<string>('ALL');
  const [logSearchQuery, setLogSearchQuery] = useState<string>('');
  const [isStreamingPaused, setIsStreamingPaused] = useState(false);
  const [selectedLogForJson, setSelectedLogForJson] = useState<LogEntry | null>(null);
  const logsContainerRef = useRef<HTMLDivElement>(null);

  const [copiedMetricUrl, setCopiedMetricUrl] = useState(false);
  const [copiedCommand, setCopiedCommand] = useState(false);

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
      {/* Шапка раздела & Command Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-3 rounded border border-border/80 bg-card">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded bg-primary/10 text-primary">
            <BarChart3 className="size-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-foreground">
                Observability Стек: Grafana, Prometheus & Loki
              </h2>
              <span className="px-1.5 py-0.2 rounded text-[10px] font-mono font-bold bg-primary/10 text-primary border border-primary/20">
                Production-Grade
              </span>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Промышленный мониторинг на базе временных рядов (PromQL), логов (LogQL) и квантилей P95/P99.
            </p>
          </div>
        </div>

        {/* Вкладки */}
        <div className="flex items-center gap-1 p-0.5 rounded bg-muted/50 border border-border/60 shrink-0">
          <button
            onClick={() => setActiveTab('grafana')}
            className={`px-3 py-1 rounded text-xs font-semibold transition-all flex items-center gap-1.5 ${
              activeTab === 'grafana'
                ? 'bg-card text-foreground shadow-xs border border-border/60'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <BarChart3 className="size-3.5 text-primary" />
            Grafana Стек
          </button>
          <button
            onClick={() => setActiveTab('logs')}
            className={`px-3 py-1 rounded text-xs font-semibold transition-all flex items-center gap-1.5 ${
              activeTab === 'logs'
                ? 'bg-card text-foreground shadow-xs border border-border/60'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Radio className="size-3.5 text-emerald-600" />
            Live Логи (Loki SSE)
          </button>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 1. ПОДРАЗДЕЛ: GRAFANA СТЕК & ДАШБОРДЫ */}
      {/* ========================================================================= */}
      {/* ========================================================================= */}
      {/* 1. ПОДРАЗДЕЛ: GRAFANA СТЕК & ДАШБОРДЫ */}
      {/* ========================================================================= */}
      {activeTab === 'grafana' && (
        <div className="space-y-3">
          {/* Плашка быстрого запуска и перехода */}
          <div className="p-3 rounded bg-muted/30 border border-border/80 flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <span className="size-2 rounded-full bg-emerald-500 animate-pulse" />
                <h3 className="text-xs font-bold text-foreground">
                  Локальный Grafana Стек настроен и готов к мониторингу
                </h3>
              </div>
              <p className="text-[11px] text-muted-foreground max-w-2xl">
                Prometheus скрапит эндпоинт <code>/metrics</code> каждые 10 секунд. Loki собирает структурированные логи. Grafana автоматически подключает дашборды при старте.
              </p>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <Button
                variant="outline"
                size="sm"
                onClick={handleCopyMetricsUrl}
                className="h-7 text-xs rounded border-border/80 gap-1"
              >
                {copiedMetricUrl ? <Check className="size-3 text-emerald-600" /> : <Copy className="size-3" />}
                {copiedMetricUrl ? 'Скопировано!' : 'Prometheus /metrics'}
              </Button>

              <Button
                variant="outline"
                size="sm"
                onClick={handleCopyDockerCmd}
                className="h-7 text-xs rounded border-border/80 gap-1"
              >
                {copiedCommand ? <Check className="size-3 text-emerald-600" /> : <Copy className="size-3" />}
                {copiedCommand ? 'Скопировано!' : 'Команда Docker Compose'}
              </Button>

              <a
                href={grafanaUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 h-7 px-3 text-xs font-semibold bg-primary text-primary-foreground hover:bg-primary/90 rounded"
              >
                <ExternalLink className="size-3" />
                Открыть Grafana (:3002)
              </a>
            </div>
          </div>

          {/* 3 Готовых Дашборда Grafana */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {/* Дашборд 1 */}
            <div className="p-3 rounded border border-border/80 bg-card space-y-2 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <span className="p-1.5 rounded bg-blue-500/10 text-blue-600">
                    <Activity className="size-3.5" />
                  </span>
                  <span className="text-[9px] font-bold text-muted-foreground uppercase tracking-wider">
                    PromQL · Time Series
                  </span>
                </div>
                <h4 className="text-xs font-bold text-foreground mt-2">
                  01. Golden Signals & Performance
                </h4>
                <p className="text-[11px] text-muted-foreground mt-1 leading-snug">
                  RPS по HTTP статусам, квантили задержки P50/P90/P95/P99, процент ошибок, память V8 Heap и интенсивность AI-токенов.
                </p>
              </div>
              <div className="pt-2 border-t border-border/60">
                <code className="text-[10px] text-muted-foreground font-mono">
                  UID: heew-golden-signals
                </code>
              </div>
            </div>

            {/* Дашборд 2 */}
            <div className="p-3 rounded border border-border/80 bg-card space-y-2 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <span className="p-1.5 rounded bg-purple-500/10 text-purple-600">
                    <Terminal className="size-3.5" />
                  </span>
                  <span className="text-[9px] font-bold text-muted-foreground uppercase tracking-wider">
                    LogQL · Live Stream
                  </span>
                </div>
                <h4 className="text-xs font-bold text-foreground mt-2">
                  02. Loki Log Explorer & Incidents
                </h4>
                <p className="text-[11px] text-muted-foreground mt-1 leading-snug">
                  Гистограмма объемов логов по уровням (ERROR, WARN, INFO), изолированный стрим 5xx ошибок и поиск по Correlation ID.
                </p>
              </div>
              <div className="pt-2 border-t border-border/60">
                <code className="text-[10px] text-muted-foreground font-mono">
                  UID: heew-loki-logs
                </code>
              </div>
            </div>

            {/* Дашборд 3 */}
            <div className="p-3 rounded border border-border/80 bg-card space-y-2 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <span className="p-1.5 rounded bg-emerald-500/10 text-emerald-600">
                    <HardDrive className="size-3.5" />
                  </span>
                  <span className="text-[9px] font-bold text-muted-foreground uppercase tracking-wider">
                    Storage & Redis
                  </span>
                </div>
                <h4 className="text-xs font-bold text-foreground mt-2">
                  03. SQLite, WAL I/O & Redis Health
                </h4>
                <p className="text-[11px] text-muted-foreground mt-1 leading-snug">
                  Размер основного файла базы и журнала WAL, частота чекпоинтов, целостность связей FK и статус подключения Redis.
                </p>
              </div>
              <div className="pt-2 border-t border-border/60">
                <code className="text-[10px] text-muted-foreground font-mono">
                  UID: heew-database-redis
                </code>
              </div>
            </div>
          </div>

          {/* Инструкция по портам и источникам */}
          <div className="rounded border border-border/80 bg-card p-3 space-y-2">
            <p className="text-xs font-bold text-foreground flex items-center gap-1.5">
              <Layers className="size-3.5 text-primary" />
              Архитектура мониторинга и сервисов SRE:
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
              <div className="p-2.5 rounded border border-border/60 bg-muted/20 space-y-0.5">
                <p className="font-bold text-foreground text-xs">Grafana UI (SSO)</p>
                <p className="text-[11px] text-muted-foreground">Дашборды метрик, логов и базы данных</p>
                <p className="text-[10px] text-muted-foreground">URL: <a href={grafanaUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline font-semibold">{grafanaUrl}</a></p>
              </div>
              <div className="p-2.5 rounded border border-border/60 bg-muted/20 space-y-0.5">
                <p className="font-bold text-foreground text-xs">Prometheus Server</p>
                <p className="text-[11px] text-muted-foreground">Сбор метрик на порту <code>9090</code> (скрапит <code>:5000/metrics</code>)</p>
                <p className="text-[10px] text-muted-foreground">Контур: <span className="font-mono text-foreground font-semibold">127.0.0.1:9090</span></p>
              </div>
              <div className="p-2.5 rounded border border-border/60 bg-muted/20 space-y-0.5">
                <p className="font-bold text-foreground text-xs">Grafana Loki</p>
                <p className="text-[11px] text-muted-foreground">Прием и хранение JSON-логов на порту <code>3100</code></p>
                <p className="text-[10px] text-muted-foreground">Контур: <span className="font-mono text-foreground font-semibold">127.0.0.1:3100</span></p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 2. ПОДРАЗДЕЛ: LIVE LOG STREAMER (LOKI SSE) */}
      {/* ========================================================================= */}
      {activeTab === 'logs' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 p-2.5 rounded bg-card border border-border/80">
            <div className="flex items-center gap-2 flex-1 w-full sm:w-auto">
              <div className="relative flex-1 sm:w-80">
                <Search className="absolute left-2.5 top-2 size-3.5 text-muted-foreground" />
                <Input
                  type="text"
                  placeholder="Поиск по тексту, пути, correlationId..."
                  value={logSearchQuery}
                  onChange={(e) => setLogSearchQuery(e.target.value)}
                  className="pl-8 h-8 text-xs rounded border-border/80"
                />
              </div>
              <div className="flex items-center gap-1">
                {['ALL', 'INFO', 'WARN', 'ERROR'].map((lvl) => (
                  <button
                    key={lvl}
                    onClick={() => setLogLevelFilter(lvl)}
                    className={`px-2 py-1 rounded text-[10px] font-bold transition-all ${
                      logLevelFilter === lvl
                        ? 'bg-primary text-primary-foreground shadow-xs'
                        : 'bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground'
                    }`}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsStreamingPaused(!isStreamingPaused)}
                className={`h-8 gap-1.5 text-xs font-semibold rounded border-border/80 ${isStreamingPaused ? 'bg-amber-500/10 text-amber-700 border-amber-500/30' : ''}`}
              >
                {isStreamingPaused ? <Play className="size-3 text-amber-600" /> : <Pause className="size-3" />}
                {isStreamingPaused ? 'Возобновить' : 'Пауза'}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setLogs([])}
                className="h-8 gap-1.5 text-xs font-semibold rounded border-border/80 text-muted-foreground hover:text-destructive"
              >
                <Trash2 className="size-3" />
                Очистить
              </Button>
            </div>
          </div>

          <div
            ref={logsContainerRef}
            className="p-3 rounded bg-zinc-950 text-zinc-100 font-mono text-[11px] leading-relaxed max-h-[550px] overflow-y-auto border border-zinc-800 shadow-inner space-y-0.5"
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
            <div className="border border-border/80 shadow-md rounded bg-card p-3 space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-foreground flex items-center gap-1.5">
                  <Terminal className="size-3.5 text-primary" />
                  Детали структурированного события (JSON Context)
                </p>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setSelectedLogForJson(null)}
                  className="h-6 text-xs px-2"
                >
                  Закрыть
                </Button>
              </div>
              <pre className="p-2.5 rounded bg-zinc-950 text-emerald-400 font-mono text-[11px] overflow-x-auto max-h-64 border border-zinc-800">
                {JSON.stringify(selectedLogForJson, null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
