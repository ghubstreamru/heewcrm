import React from 'react';
import { Button } from '@/components/ui/button';
import {
  CreditCard,
  TrendingUp,
  Building2,
  Receipt,
  RefreshCw,
  HardDrive,
  CheckCircle2,
  Calendar,
  ArrowRight,
} from 'lucide-react';

export interface BillingOverviewData {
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
}

interface BillingOverviewSubtabProps {
  metrics: BillingOverviewData | null;
  isLoading: boolean;
  onRefresh: () => void;
  onSwitchTab: (tab: 'plans' | 'subscriptions' | 'invoices' | 'payments' | 'npd' | 'gateway') => void;
}

export const BillingOverviewSubtab: React.FC<BillingOverviewSubtabProps> = ({
  metrics,
  isLoading,
  onRefresh,
  onSwitchTab,
}) => {
  return (
    <div className="space-y-4">
      {/* Верхний статус-бар */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-card p-4 rounded border border-border/80">
        <div>
          <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
            <TrendingUp className="size-4 text-primary" />
            Финансовые показатели и метрики SaaS-платформы
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Сводка регулярного дохода (MRR/ARR), конверсии пробных периодов и поступлений
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={onRefresh}
          disabled={isLoading}
          className="h-8 gap-1.5 text-xs font-semibold self-start sm:self-auto"
        >
          <RefreshCw className={`size-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          Обновить метрики
        </Button>
      </div>

      {/* 4 Главные KPI карточки */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* MRR */}
        <div
          onClick={() => onSwitchTab('subscriptions')}
          className="rounded border border-border/80 bg-card p-4 shadow-xs hover:border-primary/40 transition-all cursor-pointer group flex flex-col justify-between"
        >
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">MRR (Месячный доход)</span>
              <div className="p-1.5 rounded bg-primary/10 text-primary">
                <CreditCard className="size-4" />
              </div>
            </div>
            <p className="text-2xl font-black text-foreground mt-2 tracking-tight">
              {isLoading ? '...' : `${(metrics?.mrrRub ?? 0).toLocaleString('ru-RU')} ₽`}
            </p>
          </div>
          <div className="pt-3 border-t border-border/50 mt-3 flex items-center justify-between text-xs font-mono">
            <span className="text-muted-foreground text-[11px]">ARR прогноз</span>
            <span className="font-bold text-foreground">
              {(metrics?.arrRub ?? 0).toLocaleString('ru-RU')} ₽
            </span>
          </div>
        </div>

        {/* Активные клиенты */}
        <div
          onClick={() => onSwitchTab('subscriptions')}
          className="rounded border border-border/80 bg-card p-4 shadow-xs hover:border-primary/40 transition-all cursor-pointer group flex flex-col justify-between"
        >
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Платные подписки</span>
              <div className="p-1.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="size-4" />
              </div>
            </div>
            <p className="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-2 tracking-tight">
              {isLoading ? '...' : (metrics?.activeSubscriptions ?? 0)}
            </p>
          </div>
          <div className="pt-3 border-t border-border/50 mt-3 flex items-center justify-between text-xs">
            <span className="text-muted-foreground text-[11px]">Действующих договоров</span>
            <span className="text-primary font-bold flex items-center gap-1 group-hover:translate-x-0.5 transition-transform text-xs">
              Реестр <ArrowRight className="size-3" />
            </span>
          </div>
        </div>

        {/* Триалы и внимание */}
        <div
          onClick={() => onSwitchTab('subscriptions')}
          className="rounded border border-border/80 bg-card p-4 shadow-xs hover:border-primary/40 transition-all cursor-pointer group flex flex-col justify-between"
        >
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Триалы & Внимание</span>
              <div className="p-1.5 rounded bg-blue-500/10 text-blue-600 dark:text-blue-400">
                <Calendar className="size-4" />
              </div>
            </div>
            <div className="flex items-baseline gap-2 mt-2">
              <p className="text-2xl font-black text-foreground tracking-tight">
                {isLoading ? '...' : (metrics?.trialsCount ?? 0)}
              </p>
              <span className="text-xs text-muted-foreground">клиник в триале</span>
            </div>
          </div>
          <div className="pt-3 border-t border-border/50 mt-3 flex items-center justify-between text-xs">
            <span className="text-amber-600 font-bold text-[11px]">
              Истекают (7 дн): {metrics?.expiringTrialsCount ?? 0}
            </span>
            {(metrics?.pastDueCount ?? 0) > 0 ? (
              <span className="text-destructive font-bold text-[11px]">
                Просрочки: {metrics?.pastDueCount}
              </span>
            ) : (
              <span className="text-muted-foreground text-[11px]">Без просрочек</span>
            )}
          </div>
        </div>

        {/* Собранная выручка YTD */}
        <div
          onClick={() => onSwitchTab('payments')}
          className="rounded border border-border/80 bg-card p-4 shadow-xs hover:border-primary/40 transition-all cursor-pointer group flex flex-col justify-between"
        >
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Поступления {new Date().getFullYear()}</span>
              <div className="p-1.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                <Receipt className="size-4" />
              </div>
            </div>
            <p className="text-2xl font-black text-foreground mt-2 tracking-tight">
              {isLoading ? '...' : `${(metrics?.collectedRub ?? 0).toLocaleString('ru-RU')} ₽`}
            </p>
          </div>
          <div className="pt-3 border-t border-border/50 mt-3 flex items-center justify-between text-xs font-mono">
            <span className="text-muted-foreground text-[11px]">Счетов выставлено: {metrics?.totalInvoicesCount ?? 0}</span>
            <span className="text-primary font-bold flex items-center gap-1 group-hover:translate-x-0.5 transition-transform text-xs">
              Платежи <ArrowRight className="size-3" />
            </span>
          </div>
        </div>
      </div>

      {/* Дополнительные блоки аналитики */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {/* Статусы подписок */}
        <div className="rounded border border-border/80 bg-card p-4 shadow-xs space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
            <Building2 className="size-3.5 text-primary" />
            Распределение тенантов по статусам
          </h4>
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between py-1 border-b border-border/40">
              <span className="text-muted-foreground">Активные платные</span>
              <span className="font-bold text-emerald-600">{metrics?.activeSubscriptions ?? 0}</span>
            </div>
            <div className="flex items-center justify-between py-1 border-b border-border/40">
              <span className="text-muted-foreground">Пробный период (60 дн.)</span>
              <span className="font-bold text-blue-600">{metrics?.trialsCount ?? 0}</span>
            </div>
            <div className="flex items-center justify-between py-1 border-b border-border/40">
              <span className="text-muted-foreground">В грейс-периоде / Просрочены</span>
              <span className="font-bold text-amber-600">{metrics?.pastDueCount ?? 0}</span>
            </div>
            <div className="flex items-center justify-between py-1">
              <span className="text-muted-foreground">Отменены</span>
              <span className="font-bold text-zinc-500">{metrics?.canceledCount ?? 0}</span>
            </div>
          </div>
        </div>

        {/* Финансовая сводка */}
        <div className="rounded border border-border/80 bg-card p-4 shadow-xs space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
            <Receipt className="size-3.5 text-primary" />
            Движение средств {new Date().getFullYear()}
          </h4>
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between py-1 border-b border-border/40">
              <span className="text-muted-foreground">Выставлено счетов на сумму</span>
              <span className="font-bold font-mono">{(metrics?.totalInvoicesRub ?? 0).toLocaleString('ru-RU')} ₽</span>
            </div>
            <div className="flex items-center justify-between py-1 border-b border-border/40">
              <span className="text-muted-foreground">Фактически оплачено</span>
              <span className="font-bold font-mono text-emerald-600">{(metrics?.collectedRub ?? 0).toLocaleString('ru-RU')} ₽</span>
            </div>
            <div className="flex items-center justify-between py-1">
              <span className="text-muted-foreground">Возвращено клиентам</span>
              <span className="font-bold font-mono text-destructive">{(metrics?.refundedRub ?? 0).toLocaleString('ru-RU')} ₽</span>
            </div>
          </div>
        </div>

        {/* Хранилище платформы */}
        <div className="rounded border border-border/80 bg-card p-4 shadow-xs space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
            <HardDrive className="size-3.5 text-primary" />
            Инфраструктурные ресурсы
          </h4>
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between py-1 border-b border-border/40">
              <span className="text-muted-foreground">Занято диска всеми клиниками</span>
              <span className="font-bold font-mono">{metrics?.storageTotalMb ?? 0} MB</span>
            </div>
            <div className="flex items-center justify-between py-1 border-b border-border/40">
              <span className="text-muted-foreground">Тарифная модель</span>
              <span className="font-bold">SaaS Flat + Quotas</span>
            </div>
            <div className="flex items-center justify-between py-1">
              <span className="text-muted-foreground">Платёжные методы</span>
              <span className="font-bold text-muted-foreground">ЮKassa / Безнал</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
