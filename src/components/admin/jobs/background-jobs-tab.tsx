import React, { useEffect, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { toast } from 'sonner';
import {
  Zap,
  FileSpreadsheet,
  Webhook,
  RefreshCw,
  RotateCw,
  Layers,
  Activity,
  Play,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Database,
  Bot,
  Sparkles,
} from 'lucide-react';

interface WorkerStateItem {
  id: string;
  name: string;
  category: 'maintenance' | 'database' | 'integrations' | 'ai' | 'automation';
  intervalMs: number;
  intervalFormatted: string;
  description: string;
  isEnabled: boolean;
  lastRunAt: string | null;
  nextRunAt: string;
  lastStatus: 'idle' | 'running' | 'success' | 'error';
  lastDurationMs: number;
  lastItemsProcessed: number;
  lastError: string | null;
}

interface WorkerRunHistoryItem {
  id: string;
  worker_id: string;
  worker_name: string;
  started_at: string;
  finished_at: string | null;
  duration_ms: number | null;
  status: 'running' | 'success' | 'error';
  items_processed: number;
  details: Record<string, unknown>;
  error_message: string | null;
  triggered_by: string;
}

interface WorkflowRunItem {
  id: string;
  clinic_id: number;
  workflow_definition_id: string;
  workflow_version_number: number;
  trigger_type: string;
  status: string;
  error_message: string | null;
  attempt: number;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
  clinic_name: string;
  subdomain: string;
}

interface ImportJobItem {
  id: string;
  clinic_id: number;
  status: string;
  progress: number;
  file_name: string;
  format: string;
  target_object_code: string;
  error_code: string | null;
  error_message: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  clinic_name: string;
  subdomain: string;
  author_name: string;
}

interface WebhookDeliveryItem {
  id: string;
  clinic_id: number;
  subscription_id: string;
  event_type: string;
  object_code: string;
  record_id: string;
  status: string;
  attempts: number;
  response_status: number | null;
  last_error: string | null;
  created_at: string;
  delivered_at: string | null;
  clinic_name: string;
  subdomain: string;
}

export const BackgroundJobsTab: React.FC = () => {
  const [mainTab, setMainTab] = useState<'workers' | 'queues'>('workers');
  const [queueSubTab, setQueueSubTab] = useState<'workflows' | 'imports' | 'webhooks'>('workflows');
  const [isLoading, setIsLoading] = useState(false);
  const [isRunningAll, setIsRunningAll] = useState(false);
  const [runningWorkerId, setRunningWorkerId] = useState<string | null>(null);

  // Списки воркеров и истории
  const [workers, setWorkers] = useState<WorkerStateItem[]>([]);
  const [workerHistory, setWorkerHistory] = useState<WorkerRunHistoryItem[]>([]);

  // Списки очередей интеграций
  const [workflows, setWorkflows] = useState<WorkflowRunItem[]>([]);
  const [imports, setImports] = useState<ImportJobItem[]>([]);
  const [webhooks, setWebhooks] = useState<WebhookDeliveryItem[]>([]);

  const fetchWorkers = async () => {
    try {
      const res = await fetch('/api/admin/workers', { credentials: 'same-origin' });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        toast.error(errData.error || 'Не удалось загрузить список воркеров');
        return;
      }
      const data = await res.json().catch(() => ({}));
      setWorkers(data.workers || []);
    } catch {
      toast.error('Ошибка сети при загрузке воркеров');
    }
  };

  const fetchWorkerHistory = async () => {
    try {
      const res = await fetch('/api/admin/workers/history?limit=30', { credentials: 'same-origin' });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        toast.error(errData.error || 'Не удалось загрузить историю запусков');
        return;
      }
      const data = await res.json().catch(() => ({}));
      setWorkerHistory(data.history || []);
    } catch {
      toast.error('Ошибка сети при загрузке истории воркеров');
    }
  };

  const fetchWorkflows = async () => {
    setIsLoading(true);
    try {
      const res = await fetch('/api/admin/jobs/workflows', { credentials: 'same-origin' });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        toast.error(errData.error || 'Не удалось загрузить автоматизации');
        return;
      }
      const data = await res.json().catch(() => ({}));
      setWorkflows(data.items || []);
    } catch {
      toast.error('Ошибка при загрузке автоматизаций');
    } finally {
      setIsLoading(false);
    }
  };

  const fetchImports = async () => {
    setIsLoading(true);
    try {
      const res = await fetch('/api/admin/jobs/imports', { credentials: 'same-origin' });
      if (res.ok) {
        const data = await res.json();
        setImports(data.items || []);
      }
    } catch {
      toast.error('Ошибка при загрузке задач импорта');
    } finally {
      setIsLoading(false);
    }
  };

  const fetchWebhooks = async () => {
    setIsLoading(true);
    try {
      const res = await fetch('/api/admin/jobs/webhooks', { credentials: 'same-origin' });
      if (res.ok) {
        const data = await res.json();
        setWebhooks(data.items || []);
      }
    } catch {
      toast.error('Ошибка при загрузке вебхуков');
    } finally {
      setIsLoading(false);
    }
  };

  const handleRunAllMaintenance = async () => {
    setIsRunningAll(true);
    try {
      const res = await fetch('/api/admin/workers/run-all', {
        method: 'POST',
        credentials: 'same-origin',
      });
      if (res.ok) {
        toast.success('Регламентный цикл обслуживания платформы успешно завершен!');
        fetchWorkers();
        fetchWorkerHistory();
      } else {
        toast.error('Ошибка при выполнении регламентного обслуживания');
      }
    } catch {
      toast.error('Ошибка сети при запуске обслуживания');
    } finally {
      setIsRunningAll(false);
    }
  };

  const handleRunSingleWorker = async (workerId: string, workerName: string) => {
    setRunningWorkerId(workerId);
    try {
      const res = await fetch(`/api/admin/workers/${workerId}/run`, {
        method: 'POST',
        credentials: 'same-origin',
      });
      if (res.ok) {
        const data = await res.json();
        toast.success(`Воркер "${workerName}" выполнен за ${data.durationMs}ms (обработано: ${data.itemsProcessed})`);
        fetchWorkers();
        fetchWorkerHistory();
      } else {
        toast.error(`Ошибка при выполнении воркера "${workerName}"`);
      }
    } catch {
      toast.error('Ошибка сети при запуске воркера');
    } finally {
      setRunningWorkerId(null);
    }
  };

  const handleRetryWorkflow = async (id: string) => {
    try {
      const res = await fetch(`/api/admin/jobs/workflows/${id}/retry`, {
        method: 'POST',
        credentials: 'same-origin',
      });
      if (res.ok) {
        toast.success('Запуск автоматизации отправлен на повторное выполнение');
        fetchWorkflows();
      } else {
        toast.error('Не удалось перезапустить автоматизацию');
      }
    } catch {
      toast.error('Ошибка сети');
    }
  };

  const handleRetryWebhook = async (id: string) => {
    try {
      const res = await fetch(`/api/admin/jobs/webhooks/${id}/retry`, {
        method: 'POST',
        credentials: 'same-origin',
      });
      if (res.ok) {
        toast.success('Вебхук отправлен на повторную доставку');
        fetchWebhooks();
      } else {
        toast.error('Не удалось отправить вебхук');
      }
    } catch {
      toast.error('Ошибка сети');
    }
  };

  useEffect(() => {
    if (mainTab === 'workers') {
      fetchWorkers();
      fetchWorkerHistory();
    } else {
      if (queueSubTab === 'workflows') fetchWorkflows();
      if (queueSubTab === 'imports') fetchImports();
      if (queueSubTab === 'webhooks') fetchWebhooks();
    }
  }, [mainTab, queueSubTab]);

  const getWorkerCategoryBadge = (cat: string) => {
    switch (cat) {
      case 'database':
        return <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300">База данных</span>;
      case 'integrations':
        return <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-300">Интеграции</span>;
      case 'ai':
        return <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">AI Модели</span>;
      case 'automation':
        return <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-pink-100 text-pink-800 dark:bg-pink-950 dark:text-pink-300">Автоматизация</span>;
      default:
        return <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-zinc-100 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-300">Регламент</span>;
    }
  };

  const getWorkerCategoryIcon = (cat: string) => {
    switch (cat) {
      case 'database':
        return <Database className="size-4 text-blue-600" />;
      case 'integrations':
        return <Webhook className="size-4 text-purple-600" />;
      case 'ai':
        return <Bot className="size-4 text-amber-600" />;
      case 'automation':
        return <Zap className="size-4 text-pink-600" />;
      default:
        return <Activity className="size-4 text-primary" />;
    }
  };

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Главный переключатель раздела */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 p-4 rounded-2xl bg-card border border-border/80 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-primary/10 text-primary border border-primary/20">
            <Layers className="size-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-foreground flex items-center gap-2">
              Управление воркерами & Фоновые очереди
            </h2>
            <p className="text-xs text-muted-foreground">
              Автоматические регламенты платформы, фоновые демоны и повтор сбойных задач.
            </p>
          </div>
        </div>

        {/* Табы верхнего уровня */}
        <div className="flex items-center gap-1.5 p-1 rounded-xl bg-muted/50 border border-border/60">
          <button
            onClick={() => setMainTab('workers')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
              mainTab === 'workers'
                ? 'bg-card text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Activity className="size-3.5 text-primary" />
            Автоматические воркеры ({workers.length})
          </button>
          <button
            onClick={() => setMainTab('queues')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
              mainTab === 'queues'
                ? 'bg-card text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Layers className="size-3.5" />
            Очереди интеграций
          </button>
        </div>
      </div>

      {/* 1. ПОДРАЗДЕЛ: АВТОМАТИЧЕСКИЕ ВОРКЕРЫ ПЛАТФОРМЫ */}
      {mainTab === 'workers' && (
        <div className="space-y-6">
          {/* Баннер быстрого запуска полного обслуживания */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 p-5 rounded-2xl bg-gradient-to-r from-primary/10 via-card to-card border border-primary/20 shadow-sm">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-primary text-primary-foreground">
                <Sparkles className="size-5" />
              </div>
              <div>
                <p className="text-sm font-black text-foreground">
                  Комплексное регламентное обслуживание платформы
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Выполняет чекпоинт WAL, очистку просроченных сессий, автоповтор вебхуков и проверку целостности FK в один клик.
                </p>
              </div>
            </div>

            <Button
              size="sm"
              onClick={handleRunAllMaintenance}
              disabled={isRunningAll}
              className="h-9 px-4 text-xs font-bold gap-1.5 bg-primary text-primary-foreground hover:bg-primary/90 shadow-sm rounded-xl shrink-0"
            >
              <Zap className={`size-3.5 ${isRunningAll ? 'animate-spin' : ''}`} />
              {isRunningAll ? 'Выполняется...' : 'Запустить полное обслуживание'}
            </Button>
          </div>

          {/* Сетка карточек воркеров */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {workers.map((w) => {
              const isRunning = runningWorkerId === w.id || w.lastStatus === 'running';
              return (
                <Card key={w.id} className="border-border/80 shadow-sm rounded-2xl flex flex-col justify-between">
                  <CardHeader className="pb-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <div className="p-2 rounded-lg bg-muted/40 border">
                          {getWorkerCategoryIcon(w.category)}
                        </div>
                        <div>
                          <CardTitle className="text-xs font-bold text-foreground">
                            {w.name}
                          </CardTitle>
                          <p className="text-[10px] text-muted-foreground font-mono mt-0.5">
                            {w.id}
                          </p>
                        </div>
                      </div>
                      {getWorkerCategoryBadge(w.category)}
                    </div>
                    <CardDescription className="text-[11px] leading-relaxed pt-2">
                      {w.description}
                    </CardDescription>
                  </CardHeader>

                  <CardContent className="pt-0 space-y-3">
                    <div className="p-2.5 rounded-xl bg-muted/20 border border-border/60 space-y-1.5 text-[11px]">
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground flex items-center gap-1">
                          <Clock className="size-3" /> Интервал:
                        </span>
                        <span className="font-semibold text-foreground">{w.intervalFormatted}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">Последний запуск:</span>
                        <span className="font-mono text-[10px] text-foreground">
                          {w.lastRunAt ? new Date(w.lastRunAt).toLocaleTimeString() : 'Еще не запускался'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">Обработано / Время:</span>
                        <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                          {w.lastItemsProcessed} строк ({w.lastDurationMs}ms)
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <div className="flex items-center gap-1.5">
                        <span className={`size-2 rounded-full ${w.lastStatus === 'error' ? 'bg-red-500 animate-pulse' : 'bg-emerald-500'}`} />
                        <span className="text-[11px] font-semibold text-muted-foreground capitalize">
                          {w.lastStatus === 'error' ? 'Сбой' : 'Готов'}
                        </span>
                      </div>

                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleRunSingleWorker(w.id, w.name)}
                        disabled={isRunning}
                        className="h-7 text-xs font-semibold gap-1 rounded-lg hover:bg-primary/5 hover:text-primary hover:border-primary/30"
                      >
                        <Play className={`size-3 ${isRunning ? 'animate-spin' : ''}`} />
                        Запустить
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>

          {/* Журнал истории прогонов воркеров */}
          <Card className="border-border/80 shadow-sm rounded-2xl overflow-hidden">
            <CardHeader className="pb-3 border-b border-border/60 flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-sm font-bold flex items-center gap-2">
                  <Activity className="size-4 text-primary" />
                  Журнал выполнения воркеров (Platform Worker Runs)
                </CardTitle>
                <CardDescription className="text-xs">
                  История автоматических и ручных запусков с детализацией обработанных объектов.
                </CardDescription>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  fetchWorkers();
                  fetchWorkerHistory();
                }}
                className="h-8 gap-1.5 text-xs font-semibold rounded-lg"
              >
                <RefreshCw className="size-3.5" />
                Обновить
              </Button>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="text-xs font-bold w-44">Время запуска</TableHead>
                      <TableHead className="text-xs font-bold">Воркер</TableHead>
                      <TableHead className="text-xs font-bold">Триггер</TableHead>
                      <TableHead className="text-xs font-bold">Статус</TableHead>
                      <TableHead className="text-xs font-bold text-right">Обработано</TableHead>
                      <TableHead className="text-xs font-bold text-right">Длительность</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {workerHistory.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={6} className="text-center py-8 text-xs text-muted-foreground">
                          История запусков пуста
                        </TableCell>
                      </TableRow>
                    ) : (
                      workerHistory.map((run) => (
                        <TableRow key={run.id} className="text-xs">
                          <TableCell className="font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                            {new Date(run.started_at.includes('T') ? run.started_at : `${run.started_at.replace(' ', 'T')}Z`).toLocaleString()}
                          </TableCell>
                          <TableCell>
                            <p className="font-bold text-foreground">{run.worker_name}</p>
                            <p className="text-[10px] font-mono text-muted-foreground">{run.worker_id}</p>
                          </TableCell>
                          <TableCell>
                            <span className="px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-muted text-muted-foreground border">
                              {run.triggered_by}
                            </span>
                          </TableCell>
                          <TableCell>
                            {run.status === 'success' ? (
                              <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold text-[11px]">
                                <CheckCircle2 className="size-3.5" /> Успех
                              </span>
                            ) : run.status === 'error' ? (
                              <span className="inline-flex items-center gap-1 text-destructive font-semibold text-[11px]" title={run.error_message || ''}>
                                <AlertTriangle className="size-3.5" /> Сбой
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-primary font-semibold text-[11px]">
                                <RotateCw className="size-3.5 animate-spin" /> В процессе
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="text-right font-semibold text-foreground">
                            {run.items_processed} {Math.abs(run.items_processed) % 100 >= 11 && Math.abs(run.items_processed) % 100 <= 14 ? 'строк' : Math.abs(run.items_processed) % 10 === 1 ? 'строка' : Math.abs(run.items_processed) % 10 >= 2 && Math.abs(run.items_processed) % 10 <= 4 ? 'строки' : 'строк'}
                          </TableCell>
                          <TableCell className="text-right font-mono text-[11px] text-muted-foreground">
                            {run.duration_ms !== null ? `${run.duration_ms} ms` : '—'}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* 2. ПОДРАЗДЕЛ: ОЧЕРЕДИ ИНТЕГРАЦИЙ (Workflows, Imports, Webhooks) */}
      {mainTab === 'queues' && (
        <div className="space-y-6">
          {/* Подтабы очередей */}
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-1.5 p-1 rounded-xl bg-muted/40 border border-border/60">
              <button
                onClick={() => setQueueSubTab('workflows')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                  queueSubTab === 'workflows'
                    ? 'bg-card text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Zap className="size-3.5 text-primary" />
                Автоматизации ({workflows.length})
              </button>
              <button
                onClick={() => setQueueSubTab('imports')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                  queueSubTab === 'imports'
                    ? 'bg-card text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <FileSpreadsheet className="size-3.5 text-emerald-600" />
                Импорты ({imports.length})
              </button>
              <button
                onClick={() => setQueueSubTab('webhooks')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                  queueSubTab === 'webhooks'
                    ? 'bg-card text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Webhook className="size-3.5 text-purple-600" />
                Вебхуки ({webhooks.length})
              </button>
            </div>

            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                if (queueSubTab === 'workflows') fetchWorkflows();
                if (queueSubTab === 'imports') fetchImports();
                if (queueSubTab === 'webhooks') fetchWebhooks();
              }}
              disabled={isLoading}
              className="h-8 gap-1.5 text-xs font-semibold rounded-lg"
            >
              <RefreshCw className={`size-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              Обновить
            </Button>
          </div>

          {/* Таблица Workflows */}
          {queueSubTab === 'workflows' && (
            <Card className="border-border/80 shadow-sm rounded-2xl overflow-hidden">
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead className="text-xs font-bold">Клиника</TableHead>
                        <TableHead className="text-xs font-bold">Триггер</TableHead>
                        <TableHead className="text-xs font-bold">Статус</TableHead>
                        <TableHead className="text-xs font-bold">Попытка</TableHead>
                        <TableHead className="text-xs font-bold">Дата создания</TableHead>
                        <TableHead className="text-xs font-bold text-right">Действие</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {workflows.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={6} className="text-center py-8 text-xs text-muted-foreground">
                            Запуски автоматизаций не найдены
                          </TableCell>
                        </TableRow>
                      ) : (
                        workflows.map((item) => (
                          <TableRow key={item.id} className="text-xs">
                            <TableCell>
                              <p className="font-bold text-foreground">{item.clinic_name}</p>
                              <p className="text-[10px] font-mono text-muted-foreground">{item.subdomain}</p>
                            </TableCell>
                            <TableCell className="font-mono text-[11px]">{item.trigger_type}</TableCell>
                            <TableCell>
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${item.status === 'completed' ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300' : item.status === 'failed' ? 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300' : 'bg-muted text-muted-foreground'}`}>
                                {item.status}
                              </span>
                            </TableCell>
                            <TableCell className="font-semibold">{item.attempt}</TableCell>
                            <TableCell className="font-mono text-[11px] text-muted-foreground">
                              {new Date(item.created_at).toLocaleString()}
                            </TableCell>
                            <TableCell className="text-right">
                              {item.status === 'failed' && (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => handleRetryWorkflow(item.id)}
                                  className="h-7 text-xs font-semibold rounded-lg"
                                >
                                  Повторить
                                </Button>
                              )}
                            </TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Таблица Imports */}
          {queueSubTab === 'imports' && (
            <Card className="border-border/80 shadow-sm rounded-2xl overflow-hidden">
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead className="text-xs font-bold">Клиника</TableHead>
                        <TableHead className="text-xs font-bold">Файл</TableHead>
                        <TableHead className="text-xs font-bold">Объект</TableHead>
                        <TableHead className="text-xs font-bold">Статус</TableHead>
                        <TableHead className="text-xs font-bold">Прогресс</TableHead>
                        <TableHead className="text-xs font-bold">Создано</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {imports.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={6} className="text-center py-8 text-xs text-muted-foreground">
                            Задачи импорта не найдены
                          </TableCell>
                        </TableRow>
                      ) : (
                        imports.map((item) => (
                          <TableRow key={item.id} className="text-xs">
                            <TableCell>
                              <p className="font-bold text-foreground">{item.clinic_name}</p>
                              <p className="text-[10px] font-mono text-muted-foreground">{item.subdomain}</p>
                            </TableCell>
                            <TableCell className="font-mono text-[11px]">{item.file_name}</TableCell>
                            <TableCell className="font-semibold">{item.target_object_code}</TableCell>
                            <TableCell>
                              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-muted text-muted-foreground">
                                {item.status}
                              </span>
                            </TableCell>
                            <TableCell className="font-bold">{item.progress}%</TableCell>
                            <TableCell className="font-mono text-[11px] text-muted-foreground">
                              {new Date(item.created_at).toLocaleString()}
                            </TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Таблица Webhooks */}
          {queueSubTab === 'webhooks' && (
            <Card className="border-border/80 shadow-sm rounded-2xl overflow-hidden">
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead className="text-xs font-bold">Клиника</TableHead>
                        <TableHead className="text-xs font-bold">Событие</TableHead>
                        <TableHead className="text-xs font-bold">Статус</TableHead>
                        <TableHead className="text-xs font-bold">Попыток</TableHead>
                        <TableHead className="text-xs font-bold">HTTP Ответ</TableHead>
                        <TableHead className="text-xs font-bold text-right">Действие</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {webhooks.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={6} className="text-center py-8 text-xs text-muted-foreground">
                            События доставки вебхуков не найдены
                          </TableCell>
                        </TableRow>
                      ) : (
                        webhooks.map((item) => (
                          <TableRow key={item.id} className="text-xs">
                            <TableCell>
                              <p className="font-bold text-foreground">{item.clinic_name}</p>
                              <p className="text-[10px] font-mono text-muted-foreground">{item.subdomain}</p>
                            </TableCell>
                            <TableCell className="font-mono text-[11px] font-bold">{item.event_type}</TableCell>
                            <TableCell>
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${item.status === 'delivered' ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300' : 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300'}`}>
                                {item.status}
                              </span>
                            </TableCell>
                            <TableCell className="font-semibold">{item.attempts}</TableCell>
                            <TableCell className="font-mono text-[11px]">
                              {item.response_status ? `HTTP ${item.response_status}` : '—'}
                            </TableCell>
                            <TableCell className="text-right">
                              {item.status === 'failed' && (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => handleRetryWebhook(item.id)}
                                  className="h-7 text-xs font-semibold rounded-lg"
                                >
                                  Повторить
                                </Button>
                              )}
                            </TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </div>
  );
};
