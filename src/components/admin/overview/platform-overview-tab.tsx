import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { 
  Building2, 
  Users, 
  Activity, 
  Bot, 
  CheckCircle2, 
  AlertCircle, 
  ArrowRight, 
  RefreshCw, 
  Calendar,
  Receipt,
  Zap,
  Server,
  Plus,
} from 'lucide-react';

interface PlatformOverviewData {
  clinics: {
    total: number;
  };
  users: {
    total: number;
    banned: number;
    activeSessions: number;
    byRole: {
      super_admin: number;
      clinic_owner: number;
      doctor: number;
      client: number;
    };
  };
  activity24h: {
    appointments: number;
    invoices: number;
    medicalRecords: number;
  };
  ai: {
    totalRuns: number;
    totalCreditsSpent: number;
  };
  billing?: {
    mrrRub: number;
    arrRub: number;
    activeSubscriptions: number;
    trialsCount: number;
    expiringTrialsCount: number;
    pastDueCount: number;
    canceledCount: number;
    totalInvoicesRub: number;
    totalInvoicesCount: number;
    collectedRub: number;
    refundedRub: number;
    storageTotalMb: number;
  } | null;
  system: {
    quickCheck: string;
    timestamp: string;
  };
}

interface PlatformOverviewTabProps {
  onNavigateTab: (tab: string) => void;
  onOpenCreateClinic: () => void;
  onOpenCreateUser: () => void;
}

export const PlatformOverviewTab: React.FC<PlatformOverviewTabProps> = ({
  onNavigateTab,
  onOpenCreateClinic,
  onOpenCreateUser,
}) => {
  const [data, setData] = useState<PlatformOverviewData | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const fetchOverview = async () => {
    setIsLoading(true);
    try {
      const res = await fetch('/api/admin/overview', { credentials: 'same-origin' });
      if (res.ok) {
        const json = await res.json();
        setData(json);
      } else {
        toast.error('Не удалось загрузить сводку платформы');
      }
    } catch {
      toast.error('Ошибка сети при загрузке сводки');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchOverview();
  }, []);

  const isHealthy = data?.system.quickCheck === 'ok';

  return (
    <div className="space-y-6 animate-fade-in">
      {/* 1. Статус-бар платформы */}
      <div className="rounded border border-border/80 bg-card p-4 shadow-xs">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className={`p-2 rounded ${isHealthy ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20' : 'bg-amber-500/10 text-amber-600 border border-amber-500/20'}`}>
              {isHealthy ? <CheckCircle2 className="size-4.5" /> : <AlertCircle className="size-4.5" />}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <p className="text-sm font-bold text-foreground">
                  {isHealthy ? 'Состояние платформы: В норме' : 'Состояние платформы: Требуется проверка'}
                </p>
                <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-muted text-muted-foreground border">
                  SQLite
                </span>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5 flex items-center gap-2">
                <span>Активных сессий: <strong>{data?.users.activeSessions ?? '—'}</strong></span>
                <span>·</span>
                <span>Синхронизировано: {data?.system.timestamp ? new Date(data.system.timestamp).toLocaleTimeString() : '—'}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-end sm:self-auto flex-wrap">
            <Button
              variant="outline"
              size="sm"
              onClick={onOpenCreateUser}
              className="h-7.5 gap-1.5 text-xs font-semibold rounded hidden md:inline-flex"
            >
              <Plus className="size-3.5" />
              Пользователь
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={onOpenCreateClinic}
              className="h-7.5 gap-1.5 text-xs font-bold rounded text-primary border-primary/30 hover:bg-primary/5"
            >
              <Plus className="size-3.5" />
              Клиника
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={fetchOverview}
              disabled={isLoading}
              className="h-7.5 gap-1.5 text-xs font-semibold rounded"
            >
              <RefreshCw className={`size-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              Обновить
            </Button>
          </div>
        </div>
      </div>

      {/* 2. Четыре ключевые метрики (KPI Cards) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {/* Карточка 1: Клиники */}
        <div
          onClick={() => onNavigateTab('clinics')}
          className="rounded border border-border/80 bg-card p-4 shadow-xs hover:border-primary/40 transition-all cursor-pointer group flex flex-col justify-between"
        >
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Клиники (Tenants)</span>
              <div className="p-1.5 rounded bg-blue-500/10 text-blue-600 dark:text-blue-400">
                <Building2 className="size-4" />
              </div>
            </div>
            <p className="text-2xl font-black text-foreground mt-2 tracking-tight">
              {isLoading ? '...' : (data?.clinics.total ?? 0)}
            </p>
          </div>
          <div className="pt-3 border-t border-border/50 mt-3 flex items-center justify-between text-xs">
            <span className="text-muted-foreground text-[11px]">Зарегистрировано</span>
            <span className="text-primary font-bold flex items-center gap-1 group-hover:translate-x-0.5 transition-transform text-xs">
              Реестр <ArrowRight className="size-3" />
            </span>
          </div>
        </div>

        {/* Карточка 2: Пользователи */}
        <div
          onClick={() => onNavigateTab('users')}
          className="rounded border border-border/80 bg-card p-4 shadow-xs hover:border-primary/40 transition-all cursor-pointer group flex flex-col justify-between"
        >
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Пользователи</span>
              <div className="p-1.5 rounded bg-purple-500/10 text-purple-600 dark:text-purple-400">
                <Users className="size-4" />
              </div>
            </div>
            <p className="text-2xl font-black text-foreground mt-2 tracking-tight">
              {isLoading ? '...' : (data?.users.total ?? 0)}
            </p>
          </div>
          <div className="pt-3 border-t border-border/50 mt-3 flex items-center gap-1.5 flex-wrap text-[10px] font-mono text-muted-foreground">
            <span className="bg-muted px-1.5 py-0.5 rounded font-bold">{data?.users.byRole.clinic_owner ?? 0} вл.</span>
            <span className="bg-muted px-1.5 py-0.5 rounded font-bold">{data?.users.byRole.doctor ?? 0} врач.</span>
            <span className="bg-muted px-1.5 py-0.5 rounded font-bold">{data?.users.byRole.client ?? 0} клинт.</span>
          </div>
        </div>

        {/* Карточка 3: Активность 24ч */}
        <div className="rounded border border-border/80 bg-card p-4 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Активность за 24 часа</span>
              <div className="p-1.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                <Activity className="size-4" />
              </div>
            </div>
            <div className="flex items-baseline gap-2 mt-2">
              <p className="text-2xl font-black text-foreground tracking-tight">
                {isLoading ? '...' : ((data?.activity24h.appointments ?? 0) + (data?.activity24h.invoices ?? 0) + (data?.activity24h.medicalRecords ?? 0))}
              </p>
              <span className="text-xs text-muted-foreground">событий</span>
            </div>
          </div>
          <div className="pt-3 border-t border-border/50 mt-3 flex items-center justify-between text-[11px] text-muted-foreground font-mono">
            <span className="flex items-center gap-1"><Calendar className="size-3 text-primary" /> {data?.activity24h.appointments ?? 0} приемов</span>
            <span className="flex items-center gap-1"><Receipt className="size-3 text-emerald-600" /> {data?.activity24h.invoices ?? 0} счетов</span>
          </div>
        </div>

        {/* Карточка 4: AI Экономика */}
        <div
          onClick={() => onNavigateTab('ai')}
          className="rounded border border-border/80 bg-card p-4 shadow-xs hover:border-primary/40 transition-all cursor-pointer group flex flex-col justify-between"
        >
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">AI Экономика</span>
              <div className="p-1.5 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400">
                <Bot className="size-4" />
              </div>
            </div>
            <div className="flex items-baseline gap-2 mt-2">
              <p className="text-2xl font-black text-foreground tracking-tight">
                {isLoading ? '...' : (data?.ai.totalCreditsSpent?.toLocaleString() ?? 0)}
              </p>
              <span className="text-xs text-muted-foreground">credits</span>
            </div>
          </div>
          <div className="pt-3 border-t border-border/50 mt-3 flex items-center justify-between text-xs">
            <span className="text-muted-foreground text-[11px]">Списано кредитов</span>
            <span className="text-primary font-bold flex items-center gap-1 group-hover:translate-x-0.5 transition-transform text-xs">
              AI Hub <ArrowRight className="size-3" />
            </span>
          </div>
        </div>
      </div>

      {/* 2.1. SaaS Биллинг и монетизация (D6.1.4) */}
      <div className="rounded border border-border/80 bg-card p-4 shadow-xs">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              SaaS Монетизация & Финансы платформы
            </span>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onNavigateTab('billing')}
            className="h-6 text-xs text-primary font-bold gap-1 p-0 hover:bg-transparent"
          >
            Управление биллингом <ArrowRight className="size-3" />
          </Button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {/* MRR */}
          <div
            onClick={() => onNavigateTab('billing')}
            className="p-3 rounded border border-border/60 bg-muted/20 hover:border-primary/40 cursor-pointer transition-all flex flex-col justify-between"
          >
            <div>
              <span className="text-[10px] font-bold uppercase text-muted-foreground">MRR (Ежемесячный доход)</span>
              <p className="text-xl font-black text-foreground mt-1">
                {isLoading ? '...' : `${(data?.billing?.mrrRub ?? 0).toLocaleString('ru-RU')} ₽`}
              </p>
            </div>
            <p className="text-[11px] text-muted-foreground mt-2 font-mono">
              ARR: {(data?.billing?.arrRub ?? 0).toLocaleString('ru-RU')} ₽
            </p>
          </div>

          {/* Активные подписки */}
          <div
            onClick={() => onNavigateTab('billing')}
            className="p-3 rounded border border-border/60 bg-muted/20 hover:border-primary/40 cursor-pointer transition-all flex flex-col justify-between"
          >
            <div>
              <span className="text-[10px] font-bold uppercase text-muted-foreground">Платные подписки</span>
              <p className="text-xl font-black text-emerald-600 dark:text-emerald-400 mt-1">
                {isLoading ? '...' : (data?.billing?.activeSubscriptions ?? 0)}
              </p>
            </div>
            <p className="text-[11px] text-muted-foreground mt-2">
              Активных платных клиентов
            </p>
          </div>

          {/* Триалы и просрочки */}
          <div
            onClick={() => onNavigateTab('billing')}
            className="p-3 rounded border border-border/60 bg-muted/20 hover:border-primary/40 cursor-pointer transition-all flex flex-col justify-between"
          >
            <div>
              <span className="text-[10px] font-bold uppercase text-muted-foreground">Триалы & Внимание</span>
              <div className="flex items-baseline gap-2 mt-1">
                <p className="text-xl font-black text-foreground">
                  {isLoading ? '...' : (data?.billing?.trialsCount ?? 0)}
                </p>
                <span className="text-xs text-muted-foreground">в триале</span>
              </div>
            </div>
            <div className="flex items-center gap-2 mt-2 text-[11px]">
              <span className="text-amber-600 font-bold">Истекают: {data?.billing?.expiringTrialsCount ?? 0}</span>
              {(data?.billing?.pastDueCount ?? 0) > 0 && (
                <span className="text-destructive font-bold">Просрочки: {data?.billing?.pastDueCount}</span>
              )}
            </div>
          </div>

          {/* Собрано за год */}
          <div
            onClick={() => onNavigateTab('billing')}
            className="p-3 rounded border border-border/60 bg-muted/20 hover:border-primary/40 cursor-pointer transition-all flex flex-col justify-between"
          >
            <div>
              <span className="text-[10px] font-bold uppercase text-muted-foreground">Поступления YTD</span>
              <p className="text-xl font-black text-foreground mt-1">
                {isLoading ? '...' : `${(data?.billing?.collectedRub ?? 0).toLocaleString('ru-RU')} ₽`}
              </p>
            </div>
            <p className="text-[11px] text-muted-foreground mt-2 font-mono">
              Счетов: {data?.billing?.totalInvoicesCount ?? 0}
            </p>
          </div>
        </div>
      </div>

      {/* 3. Быстрые переходы по доменам управления */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="p-4 rounded border border-border/80 bg-card shadow-xs flex flex-col justify-between hover:border-primary/30 transition-all">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <div className="p-1.5 rounded bg-blue-500/10 text-blue-600 dark:text-blue-400">
                <Building2 className="size-4" />
              </div>
              <h3 className="text-xs font-bold text-foreground">Управление Клиниками</h3>
            </div>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              Просмотр всех тенантов, филиалов, вход от имени владельца в 1 клик и управление Feature Flags.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => onNavigateTab('clinics')}
            className="w-full mt-3 h-7.5 text-xs font-semibold gap-1.5 rounded"
          >
            Открыть реестр клиник <ArrowRight className="size-3" />
          </Button>
        </div>

        <div className="p-4 rounded border border-border/80 bg-card shadow-xs flex flex-col justify-between hover:border-primary/30 transition-all">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <div className="p-1.5 rounded bg-purple-500/10 text-purple-600 dark:text-purple-400">
                <Zap className="size-4" />
              </div>
              <h3 className="text-xs font-bold text-foreground">AI Платформа & Модели</h3>
            </div>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              Управление провайдерами, публикация моделей, закупочные тарифы и коэффициенты наценки.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => onNavigateTab('ai')}
            className="w-full mt-3 h-7.5 text-xs font-semibold gap-1.5 rounded"
          >
            Открыть AI Hub <ArrowRight className="size-3" />
          </Button>
        </div>

        <div className="p-4 rounded border border-border/80 bg-card shadow-xs flex flex-col justify-between hover:border-primary/30 transition-all">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <div className="p-1.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                <Server className="size-4" />
              </div>
              <h3 className="text-xs font-bold text-foreground">Здоровье БД & Очереди</h3>
            </div>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              Диагностика SQLite базы данных, целостность (PRAGMA quick_check), размеры файлов и очереди воркеров.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => onNavigateTab('system')}
            className="w-full mt-3 h-7.5 text-xs font-semibold gap-1.5 rounded"
          >
            Диагностика системы <ArrowRight className="size-3" />
          </Button>
        </div>
      </div>
    </div>
  );
};
