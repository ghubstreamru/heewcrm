import React, { useState, useEffect, useCallback } from 'react';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/context/auth-context';
import { toast } from 'sonner';
import {
  Activity,
  AlertOctagon,
  CheckCircle2,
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
} from 'lucide-react';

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

  const TAB_LABELS: Record<string, string> = {
    overview: 'Обзор платформы',
    clinics: 'Клиники',
    users: 'Пользователи',
    telemetry: 'Телеметрия',
    jobs: 'Фоновые задачи',
    incidents: 'Инциденты',
    audit: 'Журнал аудита',
    wiki: 'База знаний',
    settings: 'Настройки',
  };

  const fetchIncidents = useCallback(async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams();
      if (statusFilter !== 'all') params.append('status', statusFilter);
      if (severityFilter !== 'all') params.append('severity', severityFilter);
      if (searchQuery.trim()) params.append('search', searchQuery.trim());

      const res = await fetch(`/api/admin/incidents?${params.toString()}`, { credentials: 'same-origin' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Ошибка загрузки журнала инцидентов');
      setIncidents(data.items || []);
      if (data.kpi) setKpi(data.kpi);
    } catch (err: any) {
      toast.error(err?.message || 'Ошибка загрузки журнала инцидентов');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, severityFilter, searchQuery]);

  const openIncidentDetails = useCallback(async (incidentId: string) => {
    try {
      // 1. Фиксация MTTA (Acknowledge)
      fetch(`/api/admin/incidents/${incidentId}/acknowledge`, {
        method: 'POST',
        credentials: 'same-origin',
      }).catch(() => {});

      // 2. Загрузка полных деталей и таймлайна
      const res = await fetch(`/api/admin/incidents/${incidentId}`, { credentials: 'same-origin' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Не удалось загрузить инцидент');
      setSelectedIncident(data);
      setPostMortemInput(data.post_mortem_notes || '');
    } catch (err: any) {
      toast.error(err?.message || 'Не удалось загрузить инцидент');
    }
  }, []);

  useEffect(() => {
    fetchIncidents();
  }, [fetchIncidents]);

  // Deep-Linking из URL при первом открытии: ?tab=incidents&id=INC-...
  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const incidentIdFromUrl = urlParams.get('id');
    if (incidentIdFromUrl) {
      openIncidentDetails(incidentIdFromUrl);
    }
  }, [openIncidentDetails]);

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
        toast.info(`Переход в раздел: ${TAB_LABELS[targetTab] || 'Обзор платформы'}`);
        return;
      } catch {
        toast.error('Не удалось открыть целевой объект');
      }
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
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Ошибка применения действия');

      toast.success(`[ФАЗА 1 ВЫПОЛНЕНА] ${data.actionResult}`);
      fetchIncidents();
      openIncidentDetails(incidentId);
    } catch (err: any) {
      toast.error(err?.message || 'Ошибка применения действия');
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
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ postMortemNotes: postMortemInput.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Ошибка закрытия инцидента');

      toast.success(`[ИНЦИДЕНТ ЗАКРЫТ] Первопричина устранена в источнике`);
      fetchIncidents();
      setSelectedIncident(null);
    } catch (err: any) {
      toast.error(err?.message || 'Ошибка закрытия инцидента');
    } finally {
      setActionInProgress(false);
    }
  };

  const handleSimulate = async (scenario: string) => {
    try {
      let realClinicId: number | null = null;
      const clinicsRes = await fetch('/api/admin/clinics?limit=1', { credentials: 'same-origin' }).catch(() => null);
      if (clinicsRes?.ok) {
        const clinicsData = await clinicsRes.json().catch(() => ({}));
        const firstClinic = clinicsData.items?.[0] || clinicsData.clinics?.[0];
        if (firstClinic?.id) realClinicId = Number(firstClinic.id);
      }

      let payload = {};
      switch (scenario) {
        case 'sqlite_lock':
          payload = {
            type: 'SQLITE_LOCK_BUSY',
            title: 'Блокировка базы данных SQLite (SQLITE_BUSY)',
            severity: 'critical',
            clinicId: realClinicId,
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
            clinicId: realClinicId,
            route: 'POST /api/billing/invoices/pay',
            fileLocation: 'src-server/billing/invoices.js:210',
            rootCause: 'Mutex lock held > 30s due to interrupted client payment session',
            details: { lockKey: 'billing:active_lock' },
          };
          break;
        case 'fatal_unrecoverable':
          payload = {
            type: 'FATAL_CORRUPTION_SIMULATION',
            title: 'Фатальный сбой схемы (Требует ручного решения инженера)',
            severity: 'critical',
            clinicId: realClinicId,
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
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Ошибка симуляции');

      toast.success(
        data.status === 'auto_healed'
          ? `[АВТОХИЛИНГ УСПЕШЕН] Инцидент #${data.incidentId} устранен за ${data.durationMs} мс`
          : `[ЭСКАЛАЦИЯ] Создан инцидент #${data.incidentId}. Алерт отправлен.`
      );
      fetchIncidents();
    } catch (err: any) {
      toast.error(err?.message || 'Ошибка симуляции инцидента');
    }
  };

  const copySupportScript = (script: string) => {
    navigator.clipboard.writeText(script);
    setCopiedText(true);
    toast.success('Скрипт для клиентов скопирован');
    setTimeout(() => setCopiedText(false), 2000);
  };

  return (
    <div className="space-y-6 animate-fade-in">
      {/* 1. Верхняя панель SRE KPI метрик */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-5 rounded-2xl border bg-card shadow-sm space-y-2">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-bold uppercase tracking-wider">Успешность Автохилинга</span>
            <Zap className="size-4 text-emerald-500" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-black text-foreground font-mono">
              {kpi.selfHealingSuccessRatePercent}%
            </span>
            <span className="text-xs text-emerald-600 font-bold">
              ({kpi.autoHealedCount} из {kpi.totalIncidents})
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground">Доля сбоев, устраненных роботом без участия человека</p>
        </Card>

        <Card className="p-5 rounded-2xl border bg-card shadow-sm space-y-2">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-bold uppercase tracking-wider">MTTR Автохилинга</span>
            <Clock className="size-4 text-primary" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-black text-foreground font-mono">
              {kpi.avgAutoHealDurationMs}
            </span>
            <span className="text-xs text-muted-foreground font-bold">миллисекунд</span>
          </div>
          <p className="text-[11px] text-muted-foreground">Скорость автоматического восстановления сервиса</p>
        </Card>

        <Card className="p-5 rounded-2xl border bg-card shadow-sm space-y-2">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-bold uppercase tracking-wider">MTTA (Время реакции)</span>
            <UserCheck className="size-4 text-amber-500" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-black text-foreground font-mono">
              {kpi.avgMttaMs > 0 ? (kpi.avgMttaMs / 1000).toFixed(1) : '0'}
            </span>
            <span className="text-xs text-muted-foreground font-bold">секунд</span>
          </div>
          <p className="text-[11px] text-muted-foreground">Время от фиксации сбоя до открытия карточки инженером</p>
        </Card>

        <Card className="p-5 rounded-2xl border bg-card shadow-sm space-y-2">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-bold uppercase tracking-wider">MTTR Ручного решения</span>
            <Terminal className="size-4 text-red-500" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-black text-foreground font-mono">
              {kpi.avgManualResolveDurationMs > 0 ? (kpi.avgManualResolveDurationMs / 1000).toFixed(1) : '0'}
            </span>
            <span className="text-xs text-muted-foreground font-bold">секунд</span>
          </div>
          <p className="text-[11px] text-muted-foreground">Полное время ликвидации аварии и первопричины</p>
        </Card>
      </div>

      {/* 2. Интерактивный полигон боевых сценариев */}
      <Card className="p-5 rounded-2xl border bg-muted/30 shadow-sm space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Play className="size-4 text-primary" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-foreground">
              Тестовый полигон сценариев (SRE Validation Suite)
            </h3>
          </div>
          <span className="text-[11px] text-muted-foreground">Проверка работы матрицы решений и Deep-Link алертов</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <Button
            variant="outline"
            size="sm"
            onClick={() => handleSimulate('sqlite_lock')}
            className="text-xs h-9 justify-start gap-2 border-emerald-500/30 hover:bg-emerald-500/10 text-foreground"
          >
            <HardDrive className="size-3.5 text-emerald-600" />
            <span>Тест 1: Блокировка SQLite (Auto)</span>
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => handleSimulate('dlq_backlog')}
            className="text-xs h-9 justify-start gap-2 border-emerald-500/30 hover:bg-emerald-500/10 text-foreground"
          >
            <RotateCcw className="size-3.5 text-emerald-600" />
            <span>Тест 2: Зависание DLQ (Auto)</span>
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => handleSimulate('stuck_mutex')}
            className="text-xs h-9 justify-start gap-2 border-emerald-500/30 hover:bg-emerald-500/10 text-foreground"
          >
            <Activity className="size-3.5 text-emerald-600" />
            <span>Тест 3: Зависший Mutex (Auto)</span>
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => handleSimulate('fatal_unrecoverable')}
            className="text-xs h-9 justify-start gap-2 border-red-500/30 hover:bg-red-500/10 text-red-600 dark:text-red-400"
          >
            <AlertOctagon className="size-3.5 text-red-600" />
            <span>Тест 4: Сбой схемы (Manual 2-Phase)</span>
          </Button>
        </div>
      </Card>

      {/* 3. Журнал инцидентов */}
      <Card className="rounded-2xl border shadow-sm p-6 space-y-5">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h3 className="text-base font-bold text-foreground">Журнал Инцидентов и Решений</h3>
            <Button
              variant="ghost"
              size="sm"
              onClick={fetchIncidents}
              disabled={loading}
              className="h-8 px-2.5 text-xs text-muted-foreground gap-1.5"
            >
              <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
              Обновить
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-64">
              <Search className="absolute left-3 top-2.5 size-3.5 text-muted-foreground" />
              <Input
                type="text"
                placeholder="Поиск по ID, ошибке, эндпоинту..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-8 h-8 text-xs rounded-lg"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-8 text-xs px-2.5 rounded-lg border bg-card text-foreground"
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
              className="h-8 text-xs px-2.5 rounded-lg border bg-card text-foreground"
            >
              <option value="all">Все приоритеты</option>
              <option value="critical">CRITICAL</option>
              <option value="warning">WARNING</option>
              <option value="info">INFO</option>
            </select>
          </div>
        </div>

        {/* Таблица */}
        <div className="rounded-xl border overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse font-mono">
            <thead>
              <tr className="border-b bg-muted/40 text-muted-foreground font-bold text-[11px]">
                <th className="p-3">Инцидент ID / Время</th>
                <th className="p-3">Локализация & Причина</th>
                <th className="p-3">Приоритет</th>
                <th className="p-3">Статус Решения</th>
                <th className="p-3">MTTR</th>
                <th className="p-3 text-right">Действие</th>
              </tr>
            </thead>
            <tbody className="divide-y text-foreground font-sans">
              {incidents.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-muted-foreground text-xs font-sans">
                    Инцидентов не зафиксировано. Система работает в штатном режиме.
                  </td>
                </tr>
              ) : (
                incidents.map((inc) => (
                  <tr key={inc.id} className="hover:bg-muted/30 transition-colors">
                    <td className="p-3 font-mono text-[11px]">
                      <div className="font-bold text-primary">{inc.id}</div>
                      <div className="text-[10px] text-muted-foreground">
                        {new Date(inc.started_at).toLocaleTimeString('ru-RU')} МСК
                      </div>
                    </td>

                    <td className="p-3">
                      <div className="font-bold text-foreground text-xs">{inc.title}</div>
                      <div className="text-[11px] text-muted-foreground font-mono truncate max-w-md">
                        {inc.route} · {inc.clinic_id ? `Клиника ID ${inc.clinic_id}` : 'Глобально'}
                      </div>
                    </td>

                    <td className="p-3">
                      <span
                        className={`text-[10px] px-2 py-0.5 rounded font-mono font-bold ${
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

                    <td className="p-3">
                      <span
                        className={`text-[10px] px-2 py-0.5 rounded font-mono font-bold ${
                          inc.status === 'auto_healed'
                            ? 'bg-emerald-500/15 text-emerald-600 border border-emerald-500/30'
                            : inc.status === 'mitigated'
                            ? 'bg-amber-500/15 text-amber-600 border border-amber-500/30'
                            : inc.status === 'resolved'
                            ? 'bg-muted text-muted-foreground border'
                            : 'bg-red-500/15 text-red-600 border border-red-500/30 animate-pulse'
                        }`}
                      >
                        [{inc.status.toUpperCase()}]
                      </span>
                    </td>

                    <td className="p-3 font-mono text-xs text-muted-foreground">
                      {inc.duration_ms > 0 ? (
                        inc.duration_ms < 1000 ? `${inc.duration_ms} мс` : `${(inc.duration_ms / 1000).toFixed(1)} с`
                      ) : (
                        'В процессе'
                      )}
                    </td>

                    <td className="p-3 text-right">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => openIncidentDetails(inc.id)}
                        className="h-7 text-xs px-2.5 rounded-lg"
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
      </Card>

      {/* 4. Модальное окно: 2-Phase Resolution & Second-by-Second Timeline */}
      {selectedIncident && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <Card className="w-full max-w-3xl rounded-2xl border bg-card p-6 shadow-2xl space-y-5 animate-scale-in max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between border-b pb-4">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-[11px] px-2 py-0.5 rounded font-mono font-bold bg-primary/10 text-primary border border-primary/20">
                    #{selectedIncident.id}
                  </span>
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded font-mono font-bold ${
                      selectedIncident.status === 'auto_healed'
                        ? 'bg-emerald-500/15 text-emerald-600 border border-emerald-500/30'
                        : selectedIncident.status === 'mitigated'
                        ? 'bg-amber-500/15 text-amber-600 border border-amber-500/30'
                        : selectedIncident.status === 'resolved'
                        ? 'bg-muted text-muted-foreground border'
                        : 'bg-red-500/15 text-red-600 border border-red-500/30'
                    }`}
                  >
                    [{selectedIncident.status.toUpperCase()}]
                  </span>
                </div>
                <h3 className="text-lg font-black text-foreground">{selectedIncident.title}</h3>
              </div>
              <Button variant="ghost" size="sm" onClick={() => setSelectedIncident(null)} className="h-8 w-8 p-0">
                ✕
              </Button>
            </div>

            <div className="space-y-5 text-xs">
              {/* Локализация и Первопричина */}
              <div className="p-3.5 rounded-xl border bg-muted/30 space-y-1.5 font-mono text-[11px]">
                <p className="font-bold text-foreground flex items-center justify-between">
                  <span>Эндпоинт: {selectedIncident.route}</span>
                  <span className="text-muted-foreground">
                    {selectedIncident.clinic_id ? `Клиника ID ${selectedIncident.clinic_id}` : 'Глобальный контур'}
                  </span>
                </p>
                <p className="text-muted-foreground text-[10px]">Файл: {selectedIncident.file_location}</p>
                <p className="text-red-600 dark:text-red-400 pt-1 font-sans">
                  <strong>Первопричина:</strong> {selectedIncident.root_cause}
                </p>
              </div>

              {/* ДВУХФАЗНЫЙ ПУЛЬТ ЛИКВИДАЦИИ АВАРИИ */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* ФАЗА 1: СКОРАЯ ПОМОЩЬ */}
                <div className="p-4 rounded-xl border bg-card space-y-3 border-amber-500/30">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                      Фаза 1: Скорая помощь (Mitigation)
                    </span>
                    {selectedIncident.status === 'mitigated' || selectedIncident.status === 'resolved' || selectedIncident.status === 'auto_healed' ? (
                      <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-600 font-mono font-bold">
                        ВЫПОЛНЕНО
                      </span>
                    ) : (
                      <span className="text-[10px] px-2 py-0.5 rounded bg-red-500/15 text-red-600 font-mono font-bold">
                        ТРЕБУЕТСЯ
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Снимает простой клиники за секунды. Сервис восстанавливается, врачи продолжают работу.
                  </p>

                  <Button
                    onClick={() => handleMitigate(selectedIncident.id)}
                    disabled={
                      actionInProgress ||
                      selectedIncident.status === 'mitigated' ||
                      selectedIncident.status === 'resolved' ||
                      selectedIncident.status === 'auto_healed'
                    }
                    className="w-full text-xs h-9 gap-2 bg-amber-600 hover:bg-amber-700 text-white font-bold"
                  >
                    <Zap className="size-3.5" />
                    <span>{selectedIncident.matched_remedy_label}</span>
                  </Button>
                </div>

                {/* ФАЗА 2: ГЛОБАЛЬНОЕ ИСПРАВЛЕНИЕ */}
                <div className="p-4 rounded-xl border bg-card space-y-3 border-primary/30">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-primary">
                      Фаза 2: Устранение первопричины
                    </span>
                    {selectedIncident.status === 'resolved' ? (
                      <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-600 font-mono font-bold">
                        ЗАКРЫТ
                      </span>
                    ) : (
                      <span className="text-[10px] px-2 py-0.5 rounded bg-muted text-muted-foreground font-mono">
                        ОЖИДАЕТ
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Исправление поврежденного объекта в источнике данных клиники.
                  </p>

                  <div className="space-y-2">
                    {selectedIncident.clinic_id ? (
                      <Button
                        type="button"
                        variant="default"
                        onClick={() => handleImpersonateAndOpen(selectedIncident.clinic_id!)}
                        disabled={actionInProgress}
                        className="w-full text-xs h-8 gap-1.5 font-bold bg-primary hover:bg-primary/90 text-primary-foreground transition-colors shadow-sm"
                      >
                        <UserCheck className="size-3.5" />
                        <span>Войти в клинику и открыть формулу</span>
                      </Button>
                    ) : null}

                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => handleOpenTargetObject(selectedIncident.target_deep_link)}
                      className="w-full text-xs h-8 gap-1.5 font-medium border hover:bg-muted text-foreground transition-colors"
                    >
                      <ExternalLink className="size-3 text-muted-foreground" />
                      <span>{selectedIncident.clinic_id ? 'Открыть карточку клиники в Backoffice' : 'Открыть объект первопричины'}</span>
                    </Button>

                    <Button
                      onClick={() => handleResolveRootCause(selectedIncident.id)}
                      disabled={actionInProgress || selectedIncident.status === 'resolved'}
                      className="w-full text-xs h-8 gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                    >
                      <CheckCircle2 className="size-3" />
                      <span>Первопричина устранена</span>
                    </Button>
                  </div>
                </div>
              </div>

              {/* Заметка постмортема */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
                  Заметка постмортема (Что было сделано в источнике):
                </label>
                <Input
                  type="text"
                  placeholder="Например: Скорректирован синтаксис формулы в карточке питомца..."
                  value={postMortemInput}
                  onChange={(e) => setPostMortemInput(e.target.value)}
                  className="h-8 text-xs font-sans rounded-lg"
                />
              </div>

              {/* ПОСЕКУНДНЫЙ ТАЙМЛАЙН */}
              <div className="space-y-2 pt-2 border-t">
                <h4 className="font-bold text-foreground text-xs uppercase tracking-wider flex items-center justify-between">
                  <span>Посекундный аудит таймлайна:</span>
                  <span className="text-muted-foreground font-mono text-[10px]">
                    MTTA: {(selectedIncident.mtta_ms / 1000).toFixed(1)}с | MTTR:{' '}
                    {(selectedIncident.duration_ms / 1000).toFixed(1)}с
                  </span>
                </h4>
                <div className="p-3 rounded-xl border bg-muted/20 space-y-2 max-h-48 overflow-y-auto font-mono text-[11px]">
                  {selectedIncident.timeline && selectedIncident.timeline.length > 0 ? (
                    selectedIncident.timeline.map((evt) => (
                      <div key={evt.id} className="flex items-start gap-2 border-b border-muted pb-1.5 last:border-0 last:pb-0">
                        <span className="text-muted-foreground text-[10px] whitespace-nowrap">
                          {new Date(evt.created_at).toLocaleTimeString('ru-RU')}
                        </span>
                        <span className="font-bold text-primary text-[10px]">[{evt.event_type}]</span>
                        <span className="text-foreground text-[11px] font-sans flex-1">{evt.message}</span>
                      </div>
                    ))
                  ) : (
                    <p className="text-muted-foreground text-xs font-sans">Таймлайн формируется...</p>
                  )}
                </div>
              </div>

              {/* Скрипт для клиентов */}
              <div className="pt-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => copySupportScript(selectedIncident.support_script)}
                  className="w-full text-xs h-8 gap-1.5 text-muted-foreground border"
                >
                  {copiedText ? <Check className="size-3 text-emerald-600" /> : <Copy className="size-3" />}
                  Скопировать готовый ответ для чата клиники
                </Button>
              </div>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
};
