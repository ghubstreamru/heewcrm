import React, { useState, useEffect, useCallback } from 'react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/context/auth-context';
import { toast } from 'sonner';
import {
  Activity,
  AlertOctagon,
  Clock,
  RefreshCw,
  Search,
  Terminal,
  Zap,
  Play,
  Copy,
  Check,
  RotateCcw,
  HardDrive,
  ExternalLink,
  UserCheck,
  Bell,
  Smartphone,
  Shield,
  Sparkles,
  CheckSquare,
  Radio,
} from 'lucide-react';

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

interface TimelineEvent {
  id: number;
  incident_id: string;
  event_type: string;
  message: string;
  created_at: string;
  actor: string;
}

interface IncidentItem {
  id: string;
  fingerprint: string;
  title: string;
  severity: 'critical' | 'warning' | 'info';
  status: 'active' | 'mitigated' | 'auto_healed' | 'resolved' | 'failed';
  clinic_id: number | null;
  route: string;
  file_location: string;
  root_cause: string;
  matched_remedy_action: string;
  matched_remedy_label: string;
  target_entity_type: string;
  target_entity_id: string;
  target_deep_link: string;
  auto_heal_attempted: number;
  auto_heal_success: number;
  auto_heal_recipe: string;
  started_at: string;
  acknowledged_at: string | null;
  mitigated_at: string | null;
  resolved_at: string | null;
  mtta_ms: number;
  duration_ms: number;
  resolved_by: string | null;
  support_script: string;
  post_mortem_notes: string;
  timeline?: TimelineEvent[];
}

interface IncidentsKpi {
  totalIncidents: number;
  autoHealedCount: number;
  manualResolvedCount: number;
  activeOrFailedCount: number;
  selfHealingSuccessRatePercent: number;
  avgAutoHealDurationMs: number;
  avgManualResolveDurationMs: number;
  avgMttaMs: number;
}

interface IncidentsTabProps {
  onNavigateTab?: (tabId: string, params?: Record<string, string>) => void;
}

export const IncidentsTab: React.FC<IncidentsTabProps> = ({ onNavigateTab }) => {
  const { impersonateClinic } = useAuth();
  const [activeSubTab, setActiveSubTab] = useState<'incidents' | 'channels'>('incidents');
  const [incidents, setIncidents] = useState<IncidentItem[]>([]);
  const [kpi, setKpi] = useState<IncidentsKpi>({
    totalIncidents: 0,
    autoHealedCount: 0,
    manualResolvedCount: 0,
    activeOrFailedCount: 0,
    selfHealingSuccessRatePercent: 100,
    avgAutoHealDurationMs: 0,
    avgManualResolveDurationMs: 0,
    avgMttaMs: 0,
  });
  const [loading, setLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [severityFilter, setSeverityFilter] = useState<string>('all');
  const [selectedIncident, setSelectedIncident] = useState<IncidentItem | null>(null);
  const [actionInProgress, setActionInProgress] = useState<boolean>(false);
  const [copiedText, setCopiedText] = useState<boolean>(false);
  const [postMortemInput, setPostMortemInput] = useState<string>('');

  // Каналы оповещений
  const [alertChannels, setAlertChannels] = useState<AlertChannelsConfig>({
    loopWebhookUrl: '',
    loopChannel: '#sre-alerts',
    loopUsername: 'Heew SRE Alert Bot',
    ntfyTopic: '',
    customWebhookUrl: '',
  });
  const [isSavingChannels, setIsSavingChannels] = useState(false);
  const [isSendingTest, setIsSendingTest] = useState(false);

  // WEEEK интеграция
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

  const fetchIncidents = useCallback(async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams();
      if (statusFilter !== 'all') params.append('status', statusFilter);
      if (severityFilter !== 'all') params.append('severity', severityFilter);
      if (searchQuery.trim()) params.append('search', searchQuery.trim());

      const res = await fetch(`/api/admin/incidents?${params.toString()}`);
      if (!res.ok) throw new Error('Ошибка загрузки журнала инцидентов');
      const data = await res.json();
      setIncidents(data.items || []);
      if (data.kpi) setKpi(data.kpi);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, severityFilter, searchQuery]);

  const openIncidentDetails = useCallback(async (incidentId: string) => {
    try {
      // 1. Фиксация MTTA (Acknowledge)
      fetch(`/api/admin/incidents/${incidentId}/acknowledge`, { method: 'POST' }).catch(() => {});

      // 2. Загрузка полных деталей и таймлайна
      const res = await fetch(`/api/admin/incidents/${incidentId}`);
      if (!res.ok) throw new Error('Не удалось загрузить инцидент');
      const data = await res.json();
      setSelectedIncident(data);
      setPostMortemInput(data.post_mortem_notes || '');
    } catch (err: any) {
      toast.error(err.message);
    }
  }, []);

  // Deep-Linking из URL: ?tab=incidents&id=INC-...
  useEffect(() => {
    fetchIncidents();
    const urlParams = new URLSearchParams(window.location.search);
    const incidentIdFromUrl = urlParams.get('id');
    if (incidentIdFromUrl) {
      openIncidentDetails(incidentIdFromUrl);
    }
  }, [fetchIncidents, openIncidentDetails]);

  // Загрузка настроек каналов и WEEEK при открытии вкладки каналов
  useEffect(() => {
    if (activeSubTab === 'channels') {
      fetch('/api/admin/telemetry/alerts', { credentials: 'same-origin' })
        .then((res) => (res.ok ? res.json() : null))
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
        .catch(() => {});

      fetch('/api/admin/integrations/weeek/config', { credentials: 'same-origin' })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data) setWeeekConfig(data);
        })
        .catch(() => {});

      fetch('/api/admin/integrations/weeek/projects', { credentials: 'same-origin' })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data?.projects && Array.isArray(data.projects)) setWeeekProjects(data.projects);
        })
        .catch(() => {});

      fetch('/api/admin/integrations/weeek/board-columns?boardId=1', { credentials: 'same-origin' })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data?.columns && Array.isArray(data.columns)) setWeeekColumns(data.columns);
        })
        .catch(() => {});
    }
  }, [activeSubTab]);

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
        toast.success('Настройки каналов оповещений сохранены');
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
        toast.success('Тестовый сигнал тревоги успешно отправлен во все активные каналы!');
      } else {
        toast.error('Не удалось отправить тестовый сигнал');
      }
    } catch {
      toast.error('Ошибка отправки');
    } finally {
      setIsSendingTest(false);
    }
  };

  // Навигация к целевому объекту первопричины (клиника, счет, база данных)
  const handleOpenTargetObject = (deepLink: string) => {
    if (!deepLink) return;

    if (deepLink.startsWith('/') || deepLink.includes('tab=')) {
      try {
        const url = new URL(deepLink, window.location.origin);
        const targetTab = url.searchParams.get('tab') || 'overview';
        const targetId = url.searchParams.get('id');

        if (onNavigateTab) {
          onNavigateTab(targetTab, targetId ? { id: targetId } : undefined);
        } else {
          window.history.pushState({}, '', deepLink);
          window.dispatchEvent(new Event('popstate'));
        }
        setSelectedIncident(null);
        toast.info(`Переход в раздел: ${targetTab}`);
        return;
      } catch {}
    }
    window.open(deepLink, '_blank');
  };

  const handleImpersonateAndOpen = async (clinicId: number, targetPath: string = '/settings/custom-objects') => {
    setActionInProgress(true);
    try {
      const ok = await impersonateClinic(clinicId);
      if (ok) {
        setSelectedIncident(null);
        window.history.pushState({}, '', targetPath);
        window.dispatchEvent(new Event('popstate'));
      }
    } finally {
      setActionInProgress(false);
    }
  };

  // Фаза 1: Скорая помощь (Mitigation)
  const handleMitigate = async (incidentId: string) => {
    try {
      setActionInProgress(true);
      const res = await fetch(`/api/admin/incidents/${incidentId}/remediate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Ошибка применения действия');

      toast.success(`[ФАЗА 1 ВЫПОЛНЕНА] ${data.actionResult}`);
      fetchIncidents();
      openIncidentDetails(incidentId);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setActionInProgress(false);
    }
  };

  // Фаза 2: Глобальное устранение первопричины (Root Cause Fix)
  const handleResolveRootCause = async (incidentId: string) => {
    try {
      setActionInProgress(true);
      const res = await fetch(`/api/admin/incidents/${incidentId}/resolve-root-cause`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ postMortemNotes: postMortemInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Ошибка закрытия инцидента');

      toast.success(`[ИНЦИДЕНТ ЗАКРЫТ] Первопричина устранена в источнике`);
      fetchIncidents();
      setSelectedIncident(null);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setActionInProgress(false);
    }
  };

  const handleSimulate = async (scenario: string) => {
    try {
      let payload = {};
      switch (scenario) {
        case 'sqlite_lock':
          payload = {
            type: 'SQLITE_LOCK_BUSY',
            title: 'Блокировка базы данных SQLite (SQLITE_BUSY)',
            severity: 'critical',
            clinicId: 5,
            route: 'POST /api/appointments',
            fileLocation: 'src-server/appointments/appointments.js:142',
            rootCause: 'database is locked: transaction lock acquisition timeout (10000ms exceeded)',
          };
          break;
        case 'dlq_backlog':
          payload = {
            type: 'WEBHOOK_DLQ_OVERFLOW',
            title: 'Переполнение очереди исходящих вебхуков DLQ (> 200)',
            severity: 'warning',
            clinicId: null,
            route: 'POST /api/integrations/mango/webhook',
            fileLocation: 'src-server/telephony/mango-adapter.js:88',
            rootCause: '504 Gateway Timeout from external webhook receiver',
          };
          break;
        case 'stuck_mutex':
          payload = {
            type: 'MUTEX_LOCK_TIMEOUT',
            title: 'Залипшая распределенная блокировка счета (lock:billing)',
            severity: 'warning',
            clinicId: 12,
            route: 'POST /api/billing/invoices/pay',
            fileLocation: 'src-server/billing/invoices.js:210',
            rootCause: 'Mutex lock held > 30s due to interrupted client payment session',
            details: { lockKey: 'billing:invoice_9410' },
          };
          break;
        case 'fatal_unrecoverable':
          payload = {
            type: 'FATAL_CORRUPTION_SIMULATION',
            title: 'Фатальный сбой схемы (Требует ручного решения инженера)',
            severity: 'critical',
            clinicId: 1,
            route: 'POST /api/custom-schema/apply',
            fileLocation: 'src-server/metadata/compiler.js:314',
            rootCause: 'Fatal syntax compilation error in dynamic expression parser',
          };
          break;
        default:
          return;
      }

      const res = await fetch('/api/admin/incidents/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Ошибка симуляции');

      toast.success(
        data.status === 'auto_healed'
          ? `[АВТОХИЛИНГ УСПЕШЕН] Инцидент #${data.incidentId} устранен за ${data.durationMs} мс`
          : `[ЭСКАЛАЦИЯ] Создан инцидент #${data.incidentId}. Алерт отправлен в VK.`
      );
      fetchIncidents();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const copySupportScript = (script: string) => {
    navigator.clipboard.writeText(script);
    setCopiedText(true);
    toast.success('Скрипт для клиентов скопирован');
    setTimeout(() => setCopiedText(false), 2000);
  };

  return (
    <div className="space-y-4">
      {/* 1. Command Bar & Sub-Tabs */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 border-b border-border/80 pb-3">
        <div className="flex items-center gap-1 bg-muted/40 p-0.5 rounded border border-border/60">
          <button
            type="button"
            onClick={() => setActiveSubTab('incidents')}
            className={`px-3 py-1 text-xs font-semibold rounded transition-colors flex items-center gap-1.5 ${
              activeSubTab === 'incidents'
                ? 'bg-background text-foreground shadow-xs border border-border/60'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Activity className="size-3.5 text-primary" />
            Инциденты & Автохилинг
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('channels')}
            className={`px-3 py-1 text-xs font-semibold rounded transition-colors flex items-center gap-1.5 ${
              activeSubTab === 'channels'
                ? 'bg-background text-foreground shadow-xs border border-border/60'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Bell className="size-3.5 text-amber-500" />
            Каналы оповещений & WEEEK
          </button>
        </div>

        {activeSubTab === 'incidents' && (
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={fetchIncidents}
              disabled={loading}
              className="h-8 text-xs rounded border-border/80 gap-1.5"
            >
              <RefreshCw className={`size-3 ${loading ? 'animate-spin' : ''}`} />
              Обновить
            </Button>
          </div>
        )}

        {activeSubTab === 'channels' && (
          <Button
            size="sm"
            onClick={handleSendTestAlert}
            disabled={isSendingTest}
            className="h-8 text-xs font-semibold rounded gap-1.5 bg-primary text-primary-foreground"
          >
            <Sparkles className="size-3.5" />
            {isSendingTest ? 'Отправка...' : '[TEST] Отправить тестовый алерт'}
          </Button>
        )}
      </div>

      {/* ========================================================================= */}
      {/* 2. ПОДВКЛАДКА 1: ЦЕНТР ИНЦИДЕНТОВ & АВТОХИЛИНГ */}
      {/* ========================================================================= */}
      {activeSubTab === 'incidents' && (
        <div className="space-y-4">
          {/* Сетка KPI SRE */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
            <div className="p-3 rounded border border-border/80 bg-card/60 space-y-1">
              <div className="flex items-center justify-between text-muted-foreground">
                <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                  Автохилинг
                </span>
                <Zap className="size-3.5 text-emerald-600" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-xl font-black text-foreground font-mono">
                  {kpi.selfHealingSuccessRatePercent}%
                </span>
                <span className="text-[10px] text-emerald-600 font-semibold font-mono">
                  ({kpi.autoHealedCount}/{kpi.totalIncidents})
                </span>
              </div>
              <p className="text-[10px] text-muted-foreground">Устранено без участия человека</p>
            </div>

            <div className="p-3 rounded border border-border/80 bg-card/60 space-y-1">
              <div className="flex items-center justify-between text-muted-foreground">
                <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                  MTTR Авто
                </span>
                <Clock className="size-3.5 text-primary" />
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="text-xl font-black text-foreground font-mono">
                  {kpi.avgAutoHealDurationMs}
                </span>
                <span className="text-[10px] text-muted-foreground font-mono">мс</span>
              </div>
              <p className="text-[10px] text-muted-foreground">Скорость автовосстановления</p>
            </div>

            <div className="p-3 rounded border border-border/80 bg-card/60 space-y-1">
              <div className="flex items-center justify-between text-muted-foreground">
                <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                  MTTA Реакция
                </span>
                <UserCheck className="size-3.5 text-amber-500" />
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="text-xl font-black text-foreground font-mono">
                  {kpi.avgMttaMs > 0 ? (kpi.avgMttaMs / 1000).toFixed(1) : '0'}
                </span>
                <span className="text-[10px] text-muted-foreground font-mono">сек</span>
              </div>
              <p className="text-[10px] text-muted-foreground">Время открытия карточки инженером</p>
            </div>

            <div className="p-3 rounded border border-border/80 bg-card/60 space-y-1">
              <div className="flex items-center justify-between text-muted-foreground">
                <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                  MTTR Ручной
                </span>
                <Terminal className="size-3.5 text-red-500" />
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="text-xl font-black text-foreground font-mono">
                  {kpi.avgManualResolveDurationMs > 0 ? (kpi.avgManualResolveDurationMs / 1000).toFixed(1) : '0'}
                </span>
                <span className="text-[10px] text-muted-foreground font-mono">сек</span>
              </div>
              <p className="text-[10px] text-muted-foreground">Полная ликвидация первопричины</p>
            </div>
          </div>

          {/* Боевой полигон симуляций */}
          <div className="p-3 rounded border border-border/80 bg-muted/20 space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Play className="size-3 text-primary" />
                <span className="text-[11px] font-bold uppercase tracking-wider text-foreground">
                  Тестовый полигон симуляции аварий
                </span>
              </div>
              <span className="text-[10px] text-muted-foreground">
                Верификация матрицы самоисцеления и триггеров алертов
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleSimulate('sqlite_lock')}
                className="text-xs h-8 justify-start gap-1.5 rounded border-border/80 text-foreground"
              >
                <HardDrive className="size-3 text-emerald-600" />
                <span>Блокировка SQLite (Auto)</span>
              </Button>

              <Button
                variant="outline"
                size="sm"
                onClick={() => handleSimulate('dlq_backlog')}
                className="text-xs h-8 justify-start gap-1.5 rounded border-border/80 text-foreground"
              >
                <RotateCcw className="size-3 text-emerald-600" />
                <span>Зависание DLQ (Auto)</span>
              </Button>

              <Button
                variant="outline"
                size="sm"
                onClick={() => handleSimulate('stuck_mutex')}
                className="text-xs h-8 justify-start gap-1.5 rounded border-border/80 text-foreground"
              >
                <Activity className="size-3 text-emerald-600" />
                <span>Зависший Mutex (Auto)</span>
              </Button>

              <Button
                variant="outline"
                size="sm"
                onClick={() => handleSimulate('fatal_unrecoverable')}
                className="text-xs h-8 justify-start gap-1.5 rounded border-red-500/30 hover:bg-red-500/10 text-red-600 dark:text-red-400"
              >
                <AlertOctagon className="size-3 text-red-500" />
                <span>Сбой схемы (Manual)</span>
              </Button>
            </div>
          </div>

          {/* Фильтры и поиск */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2">
            <div className="relative flex-1 max-w-sm">
              <Search className="absolute left-2.5 top-2 size-3.5 text-muted-foreground" />
              <Input
                type="text"
                placeholder="Поиск по ID, ошибке, эндпоинту..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-8 h-8 text-xs rounded border-border/80"
              />
            </div>

            <div className="flex items-center gap-2">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-8 text-xs px-2 rounded border border-border/80 bg-background text-foreground"
              >
                <option value="all">Все статусы</option>
                <option value="auto_healed">AUTO_HEALED</option>
                <option value="mitigated">MITIGATED (Скорая помощь)</option>
                <option value="resolved">RESOLVED (Закрыт)</option>
                <option value="active">ACTIVE</option>
                <option value="failed">FAILED</option>
              </select>

              <select
                value={severityFilter}
                onChange={(e) => setSeverityFilter(e.target.value)}
                className="h-8 text-xs px-2 rounded border border-border/80 bg-background text-foreground"
              >
                <option value="all">Все приоритеты</option>
                <option value="critical">CRITICAL</option>
                <option value="warning">WARNING</option>
                <option value="info">INFO</option>
              </select>
            </div>
          </div>

          {/* Таблица инцидентов */}
          <div className="rounded border border-border/80 overflow-x-auto bg-card">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-border/80 bg-muted/40 text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
                  <th className="py-2 px-3 font-mono">ID / Время</th>
                  <th className="py-2 px-3">Инцидент & Локализация</th>
                  <th className="py-2 px-3">Уровень</th>
                  <th className="py-2 px-3">Статус</th>
                  <th className="py-2 px-3 font-mono">MTTR</th>
                  <th className="py-2 px-3 text-right">Действие</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {incidents.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-muted-foreground text-xs">
                      Инцидентов не зафиксировано. Система работает в штатном режиме.
                    </td>
                  </tr>
                ) : (
                  incidents.map((inc) => (
                    <tr key={inc.id} className="hover:bg-muted/20 transition-colors h-10">
                      <td className="py-1.5 px-3 font-mono text-[11px]">
                        <div className="font-bold text-primary">{inc.id}</div>
                        <div className="text-[10px] text-muted-foreground">
                          {new Date(inc.started_at).toLocaleTimeString('ru-RU')}
                        </div>
                      </td>

                      <td className="py-1.5 px-3">
                        <div className="font-semibold text-foreground text-xs leading-tight">{inc.title}</div>
                        <div className="text-[10px] text-muted-foreground font-mono truncate max-w-sm">
                          {inc.route} · {inc.clinic_id ? `Клиника #${inc.clinic_id}` : 'Платформа'}
                        </div>
                      </td>

                      <td className="py-1.5 px-3">
                        <span
                          className={`text-[9px] px-1.5 py-0.5 rounded font-mono font-bold ${
                            inc.severity === 'critical'
                              ? 'bg-red-500/15 text-red-600 border border-red-500/30'
                              : inc.severity === 'warning'
                              ? 'bg-amber-500/15 text-amber-600 border border-amber-500/30'
                              : 'bg-blue-500/15 text-blue-600 border border-blue-500/30'
                          }`}
                        >
                          [{inc.severity.toUpperCase()}]
                        </span>
                      </td>

                      <td className="py-1.5 px-3">
                        <span
                          className={`text-[9px] px-1.5 py-0.5 rounded font-mono font-bold ${
                            inc.status === 'auto_healed'
                              ? 'bg-emerald-500/15 text-emerald-600 border border-emerald-500/30'
                              : inc.status === 'mitigated'
                              ? 'bg-amber-500/15 text-amber-600 border border-amber-500/30'
                              : inc.status === 'resolved'
                              ? 'bg-muted text-muted-foreground border border-border/80'
                              : 'bg-red-500/15 text-red-600 border border-red-500/30 animate-pulse'
                          }`}
                        >
                          [{inc.status.toUpperCase()}]
                        </span>
                      </td>

                      <td className="py-1.5 px-3 font-mono text-[11px] text-muted-foreground">
                        {inc.duration_ms > 0 ? (
                          inc.duration_ms < 1000 ? `${inc.duration_ms} мс` : `${(inc.duration_ms / 1000).toFixed(1)} с`
                        ) : (
                          'Активен'
                        )}
                      </td>

                      <td className="py-1.5 px-3 text-right">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => openIncidentDetails(inc.id)}
                          className="h-7 text-xs px-2 rounded border-border/80"
                        >
                          Анатомия
                        </Button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 3. ПОДВКЛАДКА 2: КАНАЛЫ ОПОВЕЩЕНИЙ & WEEEK */}
      {/* ========================================================================= */}
      {activeSubTab === 'channels' && (
        <div className="space-y-4">
          {/* Каналы SRE-оповещений */}
          <div className="rounded border border-border/80 bg-card p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-border/60 pb-2">
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 font-bold text-xs text-foreground">
                  <Bell className="size-3.5 text-primary" />
                  Каналы оперативных оповещений платформы
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Маршрутизация критических сбоев, фатальных ошибок и отчетов автохилинга.
                </p>
              </div>
            </div>

            <form onSubmit={handleSaveAlertChannels} className="space-y-3 pt-1">
              {/* Loop.ru */}
              <div className="p-3 rounded border border-border/60 bg-muted/20 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                    <Shield className="size-3.5 text-sky-500" />
                    1. Корпоративный мессенджер Loop (Loop.ru Incoming Webhook)
                  </span>
                  <span className="text-[9px] font-mono font-semibold px-1.5 py-0.5 rounded bg-sky-50 dark:bg-sky-950 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800">
                    Loop.ru
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div className="sm:col-span-2">
                    <label className="text-[10px] text-muted-foreground block mb-0.5">Webhook URL:</label>
                    <Input
                      type="url"
                      placeholder="https://your-org.loop.ru/hooks/xxxx..."
                      value={alertChannels.loopWebhookUrl}
                      onChange={(e) => setAlertChannels({ ...alertChannels, loopWebhookUrl: e.target.value })}
                      className="text-xs rounded font-mono h-8 border-border/80"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-muted-foreground block mb-0.5">Канал (Channel):</label>
                    <Input
                      type="text"
                      placeholder="#sre-alerts"
                      value={alertChannels.loopChannel}
                      onChange={(e) => setAlertChannels({ ...alertChannels, loopChannel: e.target.value })}
                      className="text-xs rounded font-mono h-8 border-border/80"
                    />
                  </div>
                </div>
              </div>

              {/* Ntfy.sh */}
              <div className="p-3 rounded border border-border/60 bg-muted/20 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                    <Smartphone className="size-3.5 text-emerald-600" />
                    2. Ntfy.sh (Push-сирены дежурным на телефон)
                  </span>
                  <span className="text-[9px] font-mono font-semibold px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                    ntfy.sh
                  </span>
                </div>
                <p className="text-[10px] text-muted-foreground">
                  Пробивает беззвучный режим Android/iOS. Введите название секретного топика:
                </p>
                <Input
                  type="text"
                  placeholder="heew-sre-alerts-team"
                  value={alertChannels.ntfyTopic}
                  onChange={(e) => setAlertChannels({ ...alertChannels, ntfyTopic: e.target.value })}
                  className="text-xs rounded font-mono h-8 border-border/80"
                />
              </div>

              {/* Custom Webhook */}
              <div className="p-3 rounded border border-border/60 bg-muted/20 space-y-1.5">
                <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                  <Radio className="size-3.5 text-purple-500" />
                  3. Пользовательский Webhook (Внешние SIEM / ChatOps)
                </span>
                <Input
                  type="url"
                  placeholder="https://monitoring.internal/webhook"
                  value={alertChannels.customWebhookUrl}
                  onChange={(e) => setAlertChannels({ ...alertChannels, customWebhookUrl: e.target.value })}
                  className="text-xs rounded font-mono h-8 border-border/80"
                />
              </div>

              <div className="flex justify-end pt-1">
                <Button
                  type="submit"
                  disabled={isSavingChannels}
                  className="h-8 px-4 text-xs font-semibold rounded bg-primary text-primary-foreground"
                >
                  {isSavingChannels ? 'Сохранение...' : 'Сохранить каналы оповещений'}
                </Button>
              </div>
            </form>
          </div>

          {/* WEEEK Таск-трекер */}
          <div className="rounded border border-border/80 bg-card p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-border/60 pb-2">
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 font-bold text-xs text-foreground">
                  <CheckSquare className="size-3.5 text-primary" />
                  Интеграция с таск-трекером WEEEK (https://weeek.net)
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Автопостановка экстренных задач дежурным инженерам и сбор постмортемов после инцидентов.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded border ${
                    weeekConfig.configured
                      ? 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20'
                      : 'bg-amber-500/10 text-amber-600 border-amber-500/20'
                  }`}
                >
                  {weeekConfig.configured ? '[ПОДКЛЮЧЕНО]' : '[НЕ НАСТРОЕНО]'}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleTestWeeekTask}
                  disabled={isTestingWeeek}
                  className="h-7 text-xs rounded border-border/80 gap-1"
                >
                  <Sparkles className="size-3" />
                  {isTestingWeeek ? 'Создание...' : 'Тестовая задача в WEEEK'}
                </Button>
              </div>
            </div>

            <form onSubmit={handleSaveWeeekConfig} className="space-y-3 pt-1">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="sm:col-span-2">
                  <label className="text-[10px] text-muted-foreground block mb-0.5">WEEEK API Token:</label>
                  <Input
                    type="password"
                    placeholder="Вставьте Access Token из настроек WEEEK"
                    value={weeekConfig.apiKey}
                    onChange={(e) => setWeeekConfig({ ...weeekConfig, apiKey: e.target.value })}
                    className="text-xs rounded font-mono h-8 border-border/80"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-muted-foreground block mb-0.5">ID проекта (Project ID):</label>
                  {weeekProjects.length > 0 ? (
                    <select
                      value={weeekConfig.projectId}
                      onChange={(e) => setWeeekConfig({ ...weeekConfig, projectId: e.target.value })}
                      className="w-full h-8 rounded border border-border/80 bg-background px-2 text-xs font-mono text-foreground"
                    >
                      <option value="">(Без проекта)</option>
                      {weeekProjects.map((p) => (
                        <option key={p.id} value={String(p.id)}>
                          {p.name || p.title || `Проект #${p.id}`}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <Input
                      type="text"
                      placeholder="1"
                      value={weeekConfig.projectId}
                      onChange={(e) => setWeeekConfig({ ...weeekConfig, projectId: e.target.value })}
                      className="text-xs rounded font-mono h-8 border-border/80"
                    />
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label className="text-[10px] text-muted-foreground block mb-0.5">ID доски (Board ID):</label>
                  <Input
                    type="text"
                    placeholder="1"
                    value={weeekConfig.boardId}
                    onChange={(e) => setWeeekConfig({ ...weeekConfig, boardId: e.target.value })}
                    className="text-xs rounded font-mono h-8 border-border/80"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-muted-foreground block mb-0.5">Колонка аварий [CRITICAL]:</label>
                  {weeekColumns.length > 0 ? (
                    <select
                      value={weeekConfig.emergencyColumnId}
                      onChange={(e) => setWeeekConfig({ ...weeekConfig, emergencyColumnId: e.target.value })}
                      className="w-full h-8 rounded border border-border/80 bg-background px-2 text-xs font-mono text-foreground"
                    >
                      {weeekColumns.map((c) => (
                        <option key={c.id} value={String(c.id)}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <Input
                      type="text"
                      placeholder="4"
                      value={weeekConfig.emergencyColumnId}
                      onChange={(e) => setWeeekConfig({ ...weeekConfig, emergencyColumnId: e.target.value })}
                      className="text-xs rounded font-mono h-8 border-border/80"
                    />
                  )}
                </div>
                <div>
                  <label className="text-[10px] text-muted-foreground block mb-0.5">Колонка Постмортемов:</label>
                  {weeekColumns.length > 0 ? (
                    <select
                      value={weeekConfig.postMortemColumnId}
                      onChange={(e) => setWeeekConfig({ ...weeekConfig, postMortemColumnId: e.target.value })}
                      className="w-full h-8 rounded border border-border/80 bg-background px-2 text-xs font-mono text-foreground"
                    >
                      {weeekColumns.map((c) => (
                        <option key={c.id} value={String(c.id)}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <Input
                      type="text"
                      placeholder="5"
                      value={weeekConfig.postMortemColumnId}
                      onChange={(e) => setWeeekConfig({ ...weeekConfig, postMortemColumnId: e.target.value })}
                      className="text-xs rounded font-mono h-8 border-border/80"
                    />
                  )}
                </div>
              </div>

              {/* Чекбоксы правил */}
              <div className="pt-2 border-t border-border/60 space-y-1.5">
                <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={weeekConfig.autoPostMortem}
                    onChange={(e) => setWeeekConfig({ ...weeekConfig, autoPostMortem: e.target.checked })}
                    className="rounded border-border/80 size-3.5 text-primary"
                  />
                  <span>
                    <strong>Авто-Постмортем:</strong> Создавать задачу анализа и чек-листа при закрытии инцидента (Фаза 2)
                  </span>
                </label>
                <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={weeekConfig.autoCriticalTask}
                    onChange={(e) => setWeeekConfig({ ...weeekConfig, autoCriticalTask: e.target.checked })}
                    className="rounded border-border/80 size-3.5 text-primary"
                  />
                  <span>
                    <strong>Экстренная задача:</strong> Автоматически создавать задачу со статусом «Срочно» при сбоях <code>[CRITICAL]</code>
                  </span>
                </label>
              </div>

              <div className="flex justify-end pt-1">
                <Button
                  type="submit"
                  disabled={isSavingWeeek}
                  className="h-8 px-4 text-xs font-semibold rounded bg-primary text-primary-foreground"
                >
                  {isSavingWeeek ? 'Сохранение...' : 'Сохранить настройки WEEEK'}
                </Button>
              </div>
</form>
          </div>

          {/* WEEEK Таск-трекер */}
          <div className="rounded border border-border/80 bg-card p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-border/60 pb-2">
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 font-bold text-xs text-foreground">
                  <CheckSquare className="size-3.5 text-primary" />
                  Интеграция с таск-трекером WEEEK (https://weeek.net)
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Автопостановка экстренных задач дежурным инженерам и сбор постмортемов после инцидентов.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded border ${
                    weeekConfig.configured
                      ? 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20'
                      : 'bg-amber-500/10 text-amber-600 border-amber-500/20'
                  }`}
                >
                  {weeekConfig.configured ? '[ПОДКЛЮЧЕНО]' : '[НЕ НАСТРОЕНО]'}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleTestWeeekTask}
                  disabled={isTestingWeeek}
                  className="h-7 text-xs rounded border-border/80 gap-1"
                >
                  <Sparkles className="size-3" />
                  {isTestingWeeek ? 'Создание...' : 'Тестовая задача в WEEEK'}
                </Button>
              </div>
            </div>

            <form onSubmit={handleSaveWeeekConfig} className="space-y-3 pt-1">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="sm:col-span-2">
                  <label className="text-[10px] text-muted-foreground block mb-0.5">WEEEK API Token:</label>
                  <Input
                    type="password"
                    placeholder="Вставьте Access Token из настроек WEEEK"
                    value={weeekConfig.apiKey}
                    onChange={(e) => setWeeekConfig({ ...weeekConfig, apiKey: e.target.value })}
                    className="text-xs rounded font-mono h-8 border-border/80"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-muted-foreground block mb-0.5">ID проекта (Project ID):</label>
                  {weeekProjects.length > 0 ? (
                    <select
                      value={weeekConfig.projectId}
                      onChange={(e) => setWeeekConfig({ ...weeekConfig, projectId: e.target.value })}
                      className="w-full h-8 rounded border border-border/80 bg-background px-2 text-xs font-mono text-foreground"
                    >
                      <option value="">(Без проекта)</option>
                      {weeekProjects.map((p) => (
                        <option key={p.id} value={String(p.id)}>
                          {p.name || p.title || `Проект #${p.id}`}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <Input
                      type="text"
                      placeholder="1"
                      value={weeekConfig.projectId}
                      onChange={(e) => setWeeekConfig({ ...weeekConfig, projectId: e.target.value })}
                      className="text-xs rounded font-mono h-8 border-border/80"
                    />
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label className="text-[10px] text-muted-foreground block mb-0.5">ID доски (Board ID):</label>
                  <Input
                    type="text"
                    placeholder="1"
                    value={weeekConfig.boardId}
                    onChange={(e) => setWeeekConfig({ ...weeekConfig, boardId: e.target.value })}
                    className="text-xs rounded font-mono h-8 border-border/80"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-muted-foreground block mb-0.5">Колонка аварий [CRITICAL]:</label>
                  {weeekColumns.length > 0 ? (
                    <select
                      value={weeekConfig.emergencyColumnId}
                      onChange={(e) => setWeeekConfig({ ...weeekConfig, emergencyColumnId: e.target.value })}
                      className="w-full h-8 rounded border border-border/80 bg-background px-2 text-xs font-mono text-foreground"
                    >
                      {weeekColumns.map((c) => (
                        <option key={c.id} value={String(c.id)}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <Input
                      type="text"
                      placeholder="4"
                      value={weeekConfig.emergencyColumnId}
                      onChange={(e) => setWeeekConfig({ ...weeekConfig, emergencyColumnId: e.target.value })}
                      className="text-xs rounded font-mono h-8 border-border/80"
                    />
                  )}
                </div>
                <div>
                  <label className="text-[10px] text-muted-foreground block mb-0.5">Колонка Постмортемов:</label>
                  {weeekColumns.length > 0 ? (
                    <select
                      value={weeekConfig.postMortemColumnId}
                      onChange={(e) => setWeeekConfig({ ...weeekConfig, postMortemColumnId: e.target.value })}
                      className="w-full h-8 rounded border border-border/80 bg-background px-2 text-xs font-mono text-foreground"
                    >
                      {weeekColumns.map((c) => (
                        <option key={c.id} value={String(c.id)}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <Input
                      type="text"
                      placeholder="5"
                      value={weeekConfig.postMortemColumnId}
                      onChange={(e) => setWeeekConfig({ ...weeekConfig, postMortemColumnId: e.target.value })}
                      className="text-xs rounded font-mono h-8 border-border/80"
                    />
                  )}
                </div>
              </div>

              {/* Чекбоксы правил */}
              <div className="pt-2 border-t border-border/60 space-y-1.5">
                <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={weeekConfig.autoPostMortem}
                    onChange={(e) => setWeeekConfig({ ...weeekConfig, autoPostMortem: e.target.checked })}
                    className="rounded border-border/80 size-3.5 text-primary"
                  />
                  <span>
                    <strong>Авто-Постмортем:</strong> Создавать задачу анализа и чек-листа при закрытии инцидента (Фаза 2)
                  </span>
                </label>
                <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={weeekConfig.autoCriticalTask}
                    onChange={(e) => setWeeekConfig({ ...weeekConfig, autoCriticalTask: e.target.checked })}
                    className="rounded border-border/80 size-3.5 text-primary"
                  />
                  <span>
                    <strong>Экстренная задача:</strong> Автоматически создавать задачу со статусом «Срочно» при сбоях <code>[CRITICAL]</code>
                  </span>
                </label>
              </div>

              <div className="flex justify-end pt-1">
                <Button
                  type="submit"
                  disabled={isSavingWeeek}
                  className="h-8 px-4 text-xs font-semibold rounded bg-primary text-primary-foreground"
                >
                  {isSavingWeeek ? 'Сохранение...' : 'Сохранить настройки WEEEK'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}      {/* ========================================================================= */}
      {/* 4. МОДАЛЬНОЕ ОКНО: АНАТОМИЯ СБОЯ & 2-PHASE RESOLUTION */}
      {/* ========================================================================= */}
      {selectedIncident && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-3xl rounded border border-border/80 bg-card p-5 shadow-2xl space-y-4 animate-scale-in max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between border-b border-border/60 pb-3">
              <div>
                <div className="flex items-center gap-1.5 mb-1">
                  <span className="text-[10px] px-1.5 py-0.5 rounded font-mono font-bold bg-primary/10 text-primary border border-primary/20">
                    #{selectedIncident.id}
                  </span>
                  <span
                    className={`text-[9px] px-1.5 py-0.5 rounded font-mono font-bold ${
                      selectedIncident.status === 'auto_healed'
                        ? 'bg-emerald-500/15 text-emerald-600 border border-emerald-500/30'
                        : selectedIncident.status === 'mitigated'
                        ? 'bg-amber-500/15 text-amber-600 border border-amber-500/30'
                        : selectedIncident.status === 'resolved'
                        ? 'bg-muted text-muted-foreground border border-border/80'
                        : 'bg-red-500/15 text-red-600 border border-red-500/30'
                    }`}
                  >
                    [{selectedIncident.status.toUpperCase()}]
                  </span>
                </div>
                <h3 className="text-base font-bold text-foreground">{selectedIncident.title}</h3>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setSelectedIncident(null)}
                className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
              >
                ✕
              </Button>
            </div>

            {/* Карточка локализации сбоя */}
            <div className="p-3 rounded border border-border/80 bg-muted/20 space-y-2 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] font-mono">
                <div>
                  <span className="text-muted-foreground">Маршрут API: </span>
                  <span className="text-foreground font-semibold">{selectedIncident.route}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Файл: </span>
                  <span className="text-foreground font-semibold">{selectedIncident.file_location}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Клиника: </span>
                  <span className="text-foreground font-semibold">
                    {selectedIncident.clinic_id ? `#${selectedIncident.clinic_id}` : 'Глобально'}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground">Время старта: </span>
                  <span className="text-foreground font-semibold">
                    {new Date(selectedIncident.started_at).toLocaleString('ru-RU')}
                  </span>
                </div>
              </div>

              <div className="pt-2 border-t border-border/60">
                <span className="text-muted-foreground block text-[10px] uppercase font-bold tracking-wider mb-0.5">
                  Первопричина (Root Cause Error):
                </span>
                <code className="text-red-600 dark:text-red-400 font-mono text-xs break-all">
                  {selectedIncident.root_cause}
                </code>
              </div>

              {/* Целевой объект сбоя и быстрый переход */}
              {(selectedIncident.target_entity_type || selectedIncident.clinic_id) && (
                <div className="pt-2 border-t border-border/60 flex items-center justify-between gap-2">
                  <div className="text-[11px] text-muted-foreground">
                    <span>Объект: </span>
                    <strong className="text-foreground font-mono">
                      {selectedIncident.target_entity_type || 'клиника'} #{selectedIncident.target_entity_id || selectedIncident.clinic_id}
                    </strong>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {selectedIncident.target_deep_link && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => handleOpenTargetObject(selectedIncident.target_deep_link)}
                        className="h-6 text-[10px] px-2 rounded border-border/80 gap-1"
                      >
                        <ExternalLink className="size-3 text-primary" />
                        Перейти к объекту
                      </Button>
                    )}
                    {selectedIncident.clinic_id && (
                      <Button
                        type="button"
                        variant="default"
                        size="sm"
                        onClick={() => handleImpersonateAndOpen(selectedIncident.clinic_id!)}
                        disabled={actionInProgress}
                        className="h-6 text-[10px] px-2 rounded bg-primary text-primary-foreground gap-1"
                      >
                        <UserCheck className="size-3" />
                        Войти в клинику
                      </Button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Двухфазное решение */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* Фаза 1 */}
              <div className="p-3 rounded border border-border/80 bg-card space-y-2 flex flex-col justify-between">
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 text-foreground font-bold text-xs">
                    <Zap className="size-3.5 text-amber-500 shrink-0" />
                    Фаза 1: Скорая помощь (Mitigation)
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Мгновенная локализация ущерба (сброс кэша, снятие лока или перезапуск задачи).
                  </p>
                </div>
                <div className="pt-2">
                  <Button
                    size="sm"
                    onClick={() => handleMitigate(selectedIncident.id)}
                    disabled={
                      actionInProgress ||
                      selectedIncident.status === 'auto_healed' ||
                      selectedIncident.status === 'resolved'
                    }
                    className="w-full min-h-8 h-auto py-1.5 px-3 text-xs font-semibold rounded bg-amber-600 hover:bg-amber-700 text-white whitespace-normal text-center leading-snug"
                  >
                    {actionInProgress ? 'Применение...' : `Применить: ${selectedIncident.matched_remedy_label || 'Скорая помощь'}`}
                  </Button>
                </div>
              </div>

              {/* Фаза 2 */}
              <div className="p-3 rounded border border-border/80 bg-card space-y-2 flex flex-col justify-between">
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 text-foreground font-bold text-xs">
                    <Shield className="size-3.5 text-emerald-600 shrink-0" />
                    Фаза 2: Закрытие и Постмортем
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Устранение корневой причины и фиксация выводов для предотвращения рецидива.
                  </p>
                </div>
                <div className="pt-2">
                  <Button
                    size="sm"
                    onClick={() => handleResolveRootCause(selectedIncident.id)}
                    disabled={actionInProgress || selectedIncident.status === 'resolved'}
                    className="w-full min-h-8 h-auto py-1.5 px-3 text-xs font-semibold rounded bg-emerald-600 hover:bg-emerald-700 text-white whitespace-normal text-center leading-snug"
                  >
                    {actionInProgress ? 'Закрытие...' : 'Закрыть инцидент (Root Cause Fixed)'}
                  </Button>
                </div>
              </div>
            </div>

            {/* Заметки инженера */}
            <div className="space-y-1">
              <label className="text-[10px] text-muted-foreground uppercase font-bold tracking-wider block">
                Заметки инженера для Постмортема:
              </label>
              <textarea
                value={postMortemInput}
                onChange={(e) => setPostMortemInput(e.target.value)}
                rows={2}
                placeholder="Что было сделано для предотвращения подобного сбоя в будущем..."
                className="w-full p-2 text-xs rounded border border-border/80 bg-background text-foreground font-mono focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>

            {/* Скрипт для поддержки */}
            {selectedIncident.support_script && (
              <div className="p-3 rounded border border-border/80 bg-muted/20 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Скрипт для оператора техподдержки
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => copySupportScript(selectedIncident.support_script)}
                    className="h-6 text-[10px] gap-1 px-1.5"
                  >
                    {copiedText ? <Check className="size-3 text-emerald-600" /> : <Copy className="size-3" />}
                    {copiedText ? 'Скопировано' : 'Копировать'}
                  </Button>
                </div>
                <p className="text-xs text-foreground font-mono bg-background p-2 rounded border border-border/60">
                  {selectedIncident.support_script}
                </p>
              </div>
            )}

            {/* Таймлайн событий */}
            {selectedIncident.timeline && selectedIncident.timeline.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-border/60">
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                  Таймлайн событий инцидента:
                </span>
                <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                  {selectedIncident.timeline.map((event) => (
                    <div
                      key={event.id}
                      className="p-2 rounded border border-border/60 bg-muted/10 text-xs flex items-center justify-between font-mono"
                    >
                      <div className="space-y-0.5">
                        <span className="text-primary font-bold text-[11px] block">[{event.event_type}]</span>
                        <span className="text-muted-foreground text-[10px]">{event.message}</span>
                      </div>
                      <div className="text-right text-[10px] text-muted-foreground shrink-0">
                        <div>{new Date(event.created_at).toLocaleTimeString('ru-RU')}</div>
                        <div>{event.actor}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
