import React, { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { useAuth } from '@/context/auth-context';
import {
  Database,
  AlertTriangle,
  RefreshCw,
  Server,
  Layers,
  FileCheck2,
  HardDrive,
  Wrench,
  KeyRound,
  ExternalLink,
  Clock,
} from 'lucide-react';
import { BackgroundJobsTab } from '../jobs/background-jobs-tab';

interface SystemHealthData {
  status: 'healthy' | 'warning' | 'error';
  sqlite: {
    quickCheck: string;
    foreignKeyIssuesCount: number;
    dbSizeBytes: number;
    walSizeBytes: number;
    dbSizeFormatted: string;
    walSizeFormatted: string;
  };
  tableStats: Record<string, number | null>;
  queueStats: {
    pendingImports: number;
    runningWorkflows: number;
    failedWorkflows: number;
    failedWebhooks: number;
  };
  timestamp: string;
}

export const SystemHealthTab: React.FC = () => {
  const { settings } = useAuth();
  const grafanaUrl = settings?.grafana_url || 'https://grafana.heew.ru';
  const [activeSubTab, setActiveSubTab] = useState<'database' | 'jobs'>('database');
  const [data, setData] = useState<SystemHealthData | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSanitizing, setIsSanitizing] = useState(false);
  const [isCheckpointing, setIsCheckpointing] = useState(false);

  const fetchHealth = async () => {
    setIsLoading(true);
    try {
      const res = await fetch('/api/admin/system/health', {
        credentials: 'same-origin',
      });
      if (res.ok) {
        const json = await res.json();
        setData(json);
      } else {
        toast.error('Не удалось загрузить диагностику системы');
      }
    } catch {
      toast.error('Ошибка сети при проверке здоровья системы');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSanitizeFk = async () => {
    setIsSanitizing(true);
    try {
      const res = await fetch('/api/admin/system/sanitize-fk', {
        method: 'POST',
        credentials: 'same-origin',
      });
      if (res.ok) {
        const json = await res.json();
        toast.success(`Целостность базы восстановлена! Удалено ${json.totalDeleted} осиротевших записей`);
        fetchHealth();
      } else {
        toast.error('Не удалось выполнить санацию внешних ключей');
      }
    } catch {
      toast.error('Ошибка сети при выполнении санации');
    } finally {
      setIsSanitizing(false);
    }
  };

  const handleWalCheckpoint = async () => {
    setIsCheckpointing(true);
    try {
      const res = await fetch('/api/admin/system/wal-checkpoint', {
        method: 'POST',
        credentials: 'same-origin',
      });
      if (res.ok) {
        toast.success('WAL Checkpoint (TRUNCATE) выполнен успешно');
        fetchHealth();
      } else {
        toast.error('Не удалось выполнить WAL Checkpoint');
      }
    } catch {
      toast.error('Ошибка сети при выполнении WAL Checkpoint');
    } finally {
      setIsCheckpointing(false);
    }
  };

  useEffect(() => {
    fetchHealth();
  }, []);

  const tableNameLabels: Record<string, string> = {
    clinics: 'Клиники',
    clinic_branches: 'Филиалы',
    accounts: 'Аккаунты (Auth)',
    memberships: 'Членства (Роли)',
    sessions: 'Сессии',
    clinic_appointments: 'Приемы',
    medical_records: 'Медкарты',
    clinic_invoices: 'Счета',
    clinic_payments: 'Оплаты',
    inventory_items: 'Складская номенклатура',
    audit_log: 'Журнал аудита',
    import_jobs: 'Задачи импорта',
    workflow_runs: 'Запуски автоматизаций',
    webhook_deliveries: 'Доставки вебхуков',
    ai_runs: 'Запуски AI',
  };

  const isHealthy = data?.status === 'healthy';
  const hasFkIssues = (data?.sqlite.foreignKeyIssuesCount || 0) > 0;

  return (
    <div className="space-y-4 animate-fade-in">
      {/* Компактный Command Bar с табами хаба */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-card p-2.5 rounded border border-border/80">
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-0.5 p-0.5 bg-muted rounded text-xs font-medium">
            <button
              type="button"
              onClick={() => setActiveSubTab('database')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded transition-colors ${
                activeSubTab === 'database'
                  ? 'bg-background shadow-xs font-semibold text-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Database className="size-3.5" />
              <span>База данных & SQLite</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('jobs')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded transition-colors ${
                activeSubTab === 'jobs'
                  ? 'bg-background shadow-xs font-semibold text-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Clock className="size-3.5" />
              <span>Фоновые задачи & Очереди</span>
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {hasFkIssues && activeSubTab === 'database' && (
            <Button
              variant="default"
              size="sm"
              onClick={handleSanitizeFk}
              disabled={isSanitizing}
              className="h-7.5 gap-1 text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white rounded"
            >
              <Wrench className={`size-3 ${isSanitizing ? 'animate-spin' : ''}`} />
              {isSanitizing ? 'Санация...' : 'Исправить FK ошибки'}
            </Button>
          )}

          <Button
            variant="outline"
            size="sm"
            onClick={fetchHealth}
            disabled={isLoading}
            className="h-7.5 gap-1.5 text-xs rounded border-border/70"
          >
            <RefreshCw className={`size-3 ${isLoading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Обновить</span>
          </Button>
        </div>
      </div>

      {activeSubTab === 'jobs' ? (
        <BackgroundJobsTab />
      ) : (
        <div className="space-y-4 animate-fade-in">
          {/* Статус PRAGMA & Время */}
          <div className="flex items-center justify-between p-3 bg-card rounded border border-border/80 text-xs">
            <div className="flex items-center gap-2">
              <span className={`size-2 rounded-full ${isHealthy ? 'bg-emerald-500' : 'bg-amber-500'}`} />
              <span className="font-semibold text-foreground">PRAGMA quick_check: {data?.sqlite.quickCheck || '...'}</span>
              <span className="text-muted-foreground font-mono">
                · Снимок: {data?.timestamp ? new Date(data.timestamp).toLocaleTimeString() : '—'}
              </span>
            </div>
            <span className={`px-2 py-0.5 rounded text-[10px] font-bold font-mono uppercase ${
              isHealthy ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' : 'bg-amber-500/10 text-amber-700'
            }`}>
              {isHealthy ? 'Целостность 100%' : 'Требуется внимание'}
            </span>
          </div>

      {/* Баннер предупреждения о нарушениях FK, если они есть */}
      {hasFkIssues && (
        <div className="p-3.5 rounded border border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="size-4.5 text-amber-600 shrink-0" />
            <div>
              <p className="text-xs font-bold">
                Обнаружено {data?.sqlite.foreignKeyIssuesCount} осиротевших записей (FK Violations)
              </p>
              <p className="text-[11px] text-muted-foreground leading-relaxed mt-0.5">
                Осиротевшие связи в дочерних таблицах после тестовых запусков. Нажмите «Исправить FK ошибки» для автоматической санации.
              </p>
            </div>
          </div>
          <Button
            size="sm"
            onClick={handleSanitizeFk}
            disabled={isSanitizing}
            className="bg-amber-600 hover:bg-amber-700 text-white font-bold h-7.5 text-xs shrink-0 rounded"
          >
            <Wrench className="size-3.5 mr-1" />
            Исправить
          </Button>
        </div>
      )}

      {/* Сетка метрик БД и файлов */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="border-border/80 shadow-xs rounded">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Размер базы SQLite
            </CardTitle>
            <Database className="size-4 text-primary" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-black text-foreground">{data?.sqlite.dbSizeFormatted || '—'}</div>
            <p className="text-xs text-muted-foreground pt-1">Файл <code>database.sqlite</code></p>
          </CardContent>
        </Card>

        <Card className="border-border/80 shadow-xs rounded">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Журнал WAL
            </CardTitle>
            <HardDrive className="size-4 text-primary" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-black text-foreground">{data?.sqlite.walSizeFormatted || '—'}</div>
            <p className="text-xs text-muted-foreground pt-1">Write-Ahead Log <code>-wal</code></p>
            <Button
              variant="outline"
              size="sm"
              onClick={handleWalCheckpoint}
              disabled={isCheckpointing}
              className="mt-2 h-7 gap-1.5 text-[11px] font-semibold rounded"
            >
              <HardDrive className={`size-3.5 ${isCheckpointing ? 'animate-spin' : ''}`} />
              {isCheckpointing ? 'Checkpoint...' : '1-Click WAL Checkpoint'}
            </Button>
          </CardContent>
        </Card>

        <Card className="border-border/80 shadow-xs rounded">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Целостность FK
            </CardTitle>
            <FileCheck2 className={`size-4 ${data?.sqlite.foreignKeyIssuesCount === 0 ? 'text-emerald-600' : 'text-amber-600'}`} />
          </CardHeader>
          <CardContent>
            <div className={`text-2xl font-black ${data?.sqlite.foreignKeyIssuesCount === 0 ? 'text-emerald-600' : 'text-amber-600'}`}>
              {data?.sqlite.foreignKeyIssuesCount === 0 ? '0 ошибок' : `${data?.sqlite.foreignKeyIssuesCount} нарушений`}
            </div>
            <p className="text-xs text-muted-foreground pt-1">PRAGMA foreign_key_check</p>
          </CardContent>
        </Card>

        <Card className="border-border/80 shadow-xs rounded">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Очередь воркеров
            </CardTitle>
            <Layers className="size-4 text-primary" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-black text-foreground">
              {(data?.queueStats.pendingImports || 0) + (data?.queueStats.runningWorkflows || 0)} в работе
            </div>
            <p className="text-xs text-muted-foreground pt-1">
              Сбоев: {data?.queueStats.failedWorkflows || 0} wf · {data?.queueStats.failedWebhooks || 0} wh
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Счетчики таблиц базы данных */}
      <Card className="border-border/80 shadow-xs bg-card rounded overflow-hidden">
        <CardHeader className="pb-2.5 border-b border-border/60">
          <CardTitle className="text-xs font-bold uppercase tracking-wider flex items-center gap-2 text-foreground">
            <Server className="size-3.5 text-primary" />
            Количество записей в ключевых таблицах платформы
          </CardTitle>
        </CardHeader>
        <CardContent className="p-3.5">
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5">
            {data?.tableStats &&
              Object.entries(data.tableStats).map(([table, count]) => (
                <div
                  key={table}
                  className="p-2.5 rounded border border-border/60 bg-muted/20 hover:bg-muted/40 transition-colors"
                >
                  <p className="text-[10px] font-mono text-muted-foreground truncate" title={table}>
                    {tableNameLabels[table] || table}
                  </p>
                  <p className="text-base font-black text-foreground mt-0.5">
                    {count === null ? '—' : count.toLocaleString()}
                  </p>
                </div>
              ))}
          </div>
        </CardContent>
      </Card>

      {/* Центр Идентификации & SSO (OpenID Connect IdP) */}
      <Card className="border-border/80 shadow-xs bg-card rounded overflow-hidden">
        <CardHeader className="pb-2.5 border-b border-border/60 flex flex-row items-center justify-between">
          <div className="space-y-0.5">
            <CardTitle className="text-xs font-bold uppercase tracking-wider flex items-center gap-2 text-foreground">
              <KeyRound className="size-3.5 text-primary" />
              Единый Центр Авторизации SSO (OpenID Connect IdP)
            </CardTitle>
            <p className="text-[11px] text-muted-foreground">
              Стандарт OAuth 2.0 / OpenID Connect Core 1.0 с поддержкой PKCE (S256) и сквозного входа в сервисы.
            </p>
          </div>
          <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
            OIDC АКТИВЕН
          </span>
        </CardHeader>
        <CardContent className="p-3.5 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            <div className="p-3 rounded border border-border/70 bg-muted/20 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-foreground">Grafana Monitoring</span>
                <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-primary/10 text-primary">
                  OAuth2 SSO
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Сквозная авторизация в дашборды мониторинга с автоматическим маппингом ролей.
              </p>
              <a
                href={`${grafanaUrl}/login/generic_oauth`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline pt-1"
              >
                Войти в Grafana через SSO
                <ExternalLink className="size-3" />
              </a>
            </div>

            <div className="p-3 rounded border border-border/70 bg-muted/20 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-foreground">Super Admin Backoffice</span>
                <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-primary/10 text-primary">
                  Внутренний
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Единая сессия управления платформой, клиниками и телеметрией без повторного входа.
              </p>
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-600 dark:text-emerald-400 pt-1">
                Сессия синхронизирована
              </span>
            </div>

            <div className="p-3 rounded border border-border/70 bg-muted/20 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-foreground">Портал Клиентов</span>
                <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-primary/10 text-primary">
                  PKCE Flow
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Защищенный доступ владельцев животных к медицинской истории и назначениям.
              </p>
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-muted-foreground pt-1">
                Поддержка мобильных клиентов
              </span>
            </div>
          </div>

          <div className="p-2.5 rounded bg-muted/40 border border-border/60 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
            <div className="flex items-center gap-2">
              <span className="text-muted-foreground">Discovery:</span>
              <a href="/.well-known/openid-configuration" target="_blank" rel="noreferrer" className="text-primary hover:underline">
                /.well-known/openid-configuration
              </a>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-muted-foreground">JWKS:</span>
              <a href="/api/oauth/jwks.json" target="_blank" rel="noreferrer" className="text-primary hover:underline">
                /api/oauth/jwks.json
              </a>
            </div>
          </div>
        </CardContent>
      </Card>
        </div>
      )}
    </div>
  );
};
