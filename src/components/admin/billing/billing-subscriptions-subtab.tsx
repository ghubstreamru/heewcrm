import React, { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { toast } from 'sonner';
import {
  RefreshCw,
  Search,
  Users,
  GitBranch,
  Bot,
} from 'lucide-react';

export interface SubscriptionItem {
  id: string;
  clinicId: number;
  clinicName: string;
  clinicSubdomain: string;
  clinicCity: string;
  clinicCreatedAt: string;
  ownerEmail: string;
  ownerName: string;
  planCode: string;
  planName: string;
  status: string;
  effectiveStatus: string;
  billingPeriod: string;
  trialStartsAt: string | null;
  trialEndsAt: string | null;
  currentPeriodStartsAt: string;
  currentPeriodEndsAt: string;
  gracePeriodEndsAt: string | null;
  daysRemaining: number;
  autoRenew: boolean;
  cancelReason: string;
  priceMonthlyRub: number;
  priceYearlyRub: number;
  limits: Record<string, any>;
  usage: {
    activeDoctorsCount: number;
    branchesCount: number;
    storageMbUsed: number;
    aiRequestsThisMonth: number;
  };
}

interface BillingSubscriptionsSubtabProps {
  plans: Array<{ code: string; name: string; isArchived?: boolean; isActive?: boolean }>;
  onRefreshOverview: () => void;
}

export const BillingSubscriptionsSubtab: React.FC<BillingSubscriptionsSubtabProps> = ({
  plans,
  onRefreshOverview,
}) => {
  const [subscriptions, setSubscriptions] = useState<SubscriptionItem[]>([]);
  const [_total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');

  // Модальные окна действий
  const [extendModalSub, setExtendModalSub] = useState<SubscriptionItem | null>(null);
  const [extendDays, setExtendDays] = useState('30');
  const [extendReason, setExtendReason] = useState('');
  const [isExtending, setIsExtending] = useState(false);

  const [changePlanModalSub, setChangePlanModalSub] = useState<SubscriptionItem | null>(null);
  const [targetPlanCode, setTargetPlanCode] = useState('');
  const [changePlanReason, setChangePlanReason] = useState('');
  const [isChangingPlan, setIsChangingPlan] = useState(false);

  const [restartTrialModalSub, setRestartTrialModalSub] = useState<SubscriptionItem | null>(null);
  const [trialDays, setTrialDays] = useState('60');
  const [isRestartingTrial, setIsRestartingTrial] = useState(false);

  const fetchSubscriptions = async () => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'all') params.append('status', statusFilter);
      if (search.trim()) params.append('search', search.trim());
      const res = await fetch(`/api/admin/billing/subscriptions?${params.toString()}`, {
        credentials: 'same-origin',
      });
      if (res.ok) {
        const data = await res.json();
        setSubscriptions(data.subscriptions || []);
        setTotal(data.total || 0);
      } else {
        toast.error('Не удалось загрузить реестр подписок');
      }
    } catch {
      toast.error('Ошибка сети при загрузке подписок');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchSubscriptions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter, search]);

  // Обработчик продления подписки
  const handleExtendSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!extendModalSub) return;
    setIsExtending(true);
    try {
      const res = await fetch(`/api/admin/billing/subscriptions/${extendModalSub.clinicId}/extend`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ days: Number(extendDays) || 30, reason: extendReason.trim() }),
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(data.message || 'Подписка успешно продлена');
        setExtendModalSub(null);
        setExtendReason('');
        fetchSubscriptions();
        onRefreshOverview();
      } else {
        toast.error(data.error || 'Ошибка при продлении подписки');
      }
    } catch {
      toast.error('Сетевая ошибка при продлении подписки');
    } finally {
      setIsExtending(false);
    }
  };

  // Обработчик смены тарифа
  const handleChangePlanSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!changePlanModalSub || !targetPlanCode) return;
    setIsChangingPlan(true);
    try {
      const res = await fetch(`/api/admin/billing/subscriptions/${changePlanModalSub.clinicId}/plan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ planCode: targetPlanCode, reason: changePlanReason.trim() }),
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(data.message || 'Тариф успешно изменён');
        setChangePlanModalSub(null);
        setChangePlanReason('');
        fetchSubscriptions();
        onRefreshOverview();
      } else {
        toast.error(data.error || 'Ошибка при смене тарифа');
      }
    } catch {
      toast.error('Сетевая ошибка при смене тарифа');
    } finally {
      setIsChangingPlan(false);
    }
  };

  // Обработчик перезапуска триала
  const handleRestartTrialSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restartTrialModalSub) return;
    setIsRestartingTrial(true);
    try {
      const res = await fetch(`/api/admin/billing/subscriptions/${restartTrialModalSub.clinicId}/trial`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ days: Number(trialDays) || 60 }),
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(data.message || 'Пробный период успешно перезапущен');
        setRestartTrialModalSub(null);
        fetchSubscriptions();
        onRefreshOverview();
      } else {
        toast.error(data.error || 'Ошибка при перезапуске триала');
      }
    } catch {
      toast.error('Сетевая ошибка при перезапуске триала');
    } finally {
      setIsRestartingTrial(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* Фильтры и поиск */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-card p-3 rounded border border-border/80">
        <div className="flex items-center gap-2 flex-1 max-w-sm">
          <div className="relative w-full">
            <Search className="absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Поиск по клинике, поддомену, городу..."
              className="pl-8 h-8 text-xs rounded"
            />
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Фильтры по статусу */}
          <div className="flex items-center gap-1 p-0.5 bg-muted rounded text-xs font-medium">
            {[
              { id: 'all', label: 'Все' },
              { id: 'active', label: 'Активные' },
              { id: 'trialing', label: 'Триалы' },
              { id: 'past_due', label: 'Просрочки' },
              { id: 'canceled', label: 'Отменены' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={`px-2.5 py-1 rounded transition-colors text-xs ${
                  statusFilter === f.id
                    ? 'bg-card text-foreground font-bold shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={fetchSubscriptions}
            disabled={isLoading}
            className="h-8 gap-1 text-xs"
          >
            <RefreshCw className={`size-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            Обновить
          </Button>
        </div>
      </div>

      {/* Таблица подписок */}
      <div className="rounded border border-border/80 bg-card overflow-hidden">
        {isLoading ? (
          <div className="flex justify-center items-center py-16">
            <RefreshCw className="size-6 animate-spin text-primary opacity-60" />
          </div>
        ) : subscriptions.length === 0 ? (
          <div className="text-center py-12 text-xs text-muted-foreground">
            {search ? 'Подписки по вашему запросу не найдены' : 'Подписки клиник отсутствуют'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader className="bg-muted/30 border-b border-border/70">
                <TableRow className="hover:bg-transparent">
                  <TableHead className="font-semibold text-xs py-2.5 text-muted-foreground uppercase tracking-wider">Клиника / Тенант</TableHead>
                  <TableHead className="font-semibold text-xs py-2.5 text-muted-foreground uppercase tracking-wider">Тариф</TableHead>
                  <TableHead className="font-semibold text-xs py-2.5 text-muted-foreground uppercase tracking-wider">Статус & Период</TableHead>
                  <TableHead className="font-semibold text-xs py-2.5 text-muted-foreground uppercase tracking-wider">Квоты (Врачи / Фил / AI)</TableHead>
                  <TableHead className="font-semibold text-xs py-2.5 text-right text-muted-foreground uppercase tracking-wider">Управление</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {subscriptions.map((s) => (
                  <TableRow key={s.id} className="hover:bg-muted/40 transition-colors">
                    {/* Клиника */}
                    <TableCell className="py-3">
                      <div className="space-y-0.5">
                        <p className="font-bold text-foreground text-sm flex items-center gap-1.5">
                          {s.clinicName}
                        </p>
                        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                          <code className="text-xs font-mono font-bold bg-primary/10 text-primary px-1.5 py-0.2 rounded">
                            {s.clinicSubdomain}
                          </code>
                          {s.ownerEmail && (
                            <span>· {s.ownerEmail}</span>
                          )}
                        </div>
                      </div>
                    </TableCell>

                    {/* Тариф */}
                    <TableCell className="py-3">
                      <div className="space-y-0.5">
                        <span className="inline-flex items-center text-xs font-bold px-2 py-0.5 rounded bg-primary/10 text-primary border border-primary/20">
                          {s.planName}
                        </span>
                        <p className="text-[11px] text-muted-foreground font-mono">
                          {s.billingPeriod === 'yearly' ? 'Годовой' : 'Месячный'}
                        </p>
                      </div>
                    </TableCell>

                    {/* Статус и период */}
                    <TableCell className="py-3">
                      <div className="space-y-1 text-xs">
                        <div>
                          {s.effectiveStatus === 'active' && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800">
                              Активна ({s.daysRemaining} дн.)
                            </span>
                          )}
                          {s.effectiveStatus === 'trialing' && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-400 border border-blue-200 dark:border-blue-800">
                              Триал ({s.daysRemaining} дн.)
                            </span>
                          )}
                          {s.effectiveStatus === 'past_due' && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-400 border border-red-200 dark:border-red-800">
                              Просрочка ({s.daysRemaining} дн.)
                            </span>
                          )}
                          {s.effectiveStatus === 'canceled' && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400 border">
                              Отменена
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-muted-foreground font-mono">
                          до {new Date(s.currentPeriodEndsAt).toLocaleDateString('ru-RU')}
                        </p>
                      </div>
                    </TableCell>

                    {/* Квоты и использование */}
                    <TableCell className="py-3">
                      <div className="space-y-1 text-xs">
                        <div className="flex items-center gap-2 text-muted-foreground">
                          <span className="flex items-center gap-1 font-mono">
                            <Users className="size-3 text-primary" />
                            {s.usage.activeDoctorsCount} / {s.limits.max_active_doctors ?? '∞'} вр.
                          </span>
                          <span>·</span>
                          <span className="flex items-center gap-1 font-mono">
                            <GitBranch className="size-3 text-muted-foreground" />
                            {s.usage.branchesCount} / {s.limits.max_branches ?? '∞'} фил.
                          </span>
                        </div>
                        <div className="flex items-center gap-2 text-[11px] text-muted-foreground font-mono">
                          <span className="flex items-center gap-1">
                            <Bot className="size-3 text-purple-600" />
                            {s.usage.aiRequestsThisMonth} / {s.limits.max_ai_requests_per_month ?? '∞'} AI
                          </span>
                          <span>·</span>
                          <span>{s.usage.storageMbUsed} MB</span>
                        </div>
                      </div>
                    </TableCell>

                    {/* Действия управления */}
                    <TableCell className="text-right py-3 space-x-1.5 whitespace-nowrap">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setExtendModalSub(s);
                          setExtendDays('30');
                          setExtendReason('');
                        }}
                        className="h-7 text-xs font-semibold"
                        title="Продлить текущий период"
                      >
                        Продлить
                      </Button>

                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setChangePlanModalSub(s);
                          setTargetPlanCode(s.planCode);
                          setChangePlanReason('');
                        }}
                        className="h-7 text-xs font-semibold"
                        title="Сменить тарифный план"
                      >
                        Тариф
                      </Button>

                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setRestartTrialModalSub(s);
                          setTrialDays('60');
                        }}
                        className="h-7 text-xs font-semibold text-blue-600 hover:text-blue-700 hover:bg-blue-50"
                        title="Перезапустить пробный период"
                      >
                        Триал
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      {/* Диалог 1: Продление подписки */}
      <Dialog open={!!extendModalSub} onOpenChange={(open) => !open && setExtendModalSub(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">
              Продление подписки: {extendModalSub?.clinicName}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Укажите количество дней для продления текущего периода без выставления счёта.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleExtendSubmit} className="space-y-3 py-2">
            <div className="space-y-1">
              <Label className="text-xs font-bold">Количество дней продления</Label>
              <Input
                type="number"
                min="1"
                max="365"
                value={extendDays}
                onChange={(e) => setExtendDays(e.target.value)}
                className="h-8 text-xs font-mono"
                required
              />
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-bold">Обоснование / Комментарий</Label>
              <Input
                value={extendReason}
                onChange={(e) => setExtendReason(e.target.value)}
                placeholder="Например: Компенсация за техработы"
                className="h-8 text-xs"
              />
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setExtendModalSub(null)}
                disabled={isExtending}
              >
                Отмена
              </Button>
              <Button type="submit" size="sm" disabled={isExtending}>
                {isExtending ? 'Продление...' : 'Продлить подписку'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Диалог 2: Принудительная смена тарифа */}
      <Dialog open={!!changePlanModalSub} onOpenChange={(open) => !open && setChangePlanModalSub(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">
              Смена тарифа: {changePlanModalSub?.clinicName}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Принудительный перевод клиники на выбранный тарифный план администратором.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleChangePlanSubmit} className="space-y-3 py-2">
            <div className="space-y-1">
              <Label className="text-xs font-bold">Новый тарифный план</Label>
              <Select value={targetPlanCode} onValueChange={(val) => setTargetPlanCode(val || '')}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue placeholder="Выберите тариф" />
                </SelectTrigger>
                <SelectContent>
                  {plans.map((p) => (
                    <SelectItem key={p.code} value={p.code} className="text-xs">
                      {p.name} ({p.code})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-bold">Причина смены тарифа</Label>
              <Input
                value={changePlanReason}
                onChange={(e) => setChangePlanReason(e.target.value)}
                placeholder="Обязательное обоснование смены тарифа"
                className="h-8 text-xs"
                required
              />
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setChangePlanModalSub(null)}
                disabled={isChangingPlan}
              >
                Отмена
              </Button>
              <Button type="submit" size="sm" disabled={isChangingPlan || !targetPlanCode}>
                {isChangingPlan ? 'Сохранение...' : 'Сменить тариф'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Диалог 3: Перезапуск пробного периода */}
      <Dialog open={!!restartTrialModalSub} onOpenChange={(open) => !open && setRestartTrialModalSub(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">
              Перезапуск пробного периода: {restartTrialModalSub?.clinicName}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Устанавливает статус подписки в «Триал» на указанное число дней от текущего момента.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleRestartTrialSubmit} className="space-y-3 py-2">
            <div className="space-y-1">
              <Label className="text-xs font-bold">Длительность триала (дней)</Label>
              <Input
                type="number"
                min="1"
                max="180"
                value={trialDays}
                onChange={(e) => setTrialDays(e.target.value)}
                className="h-8 text-xs font-mono"
                required
              />
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setRestartTrialModalSub(null)}
                disabled={isRestartingTrial}
              >
                Отмена
              </Button>
              <Button type="submit" size="sm" disabled={isRestartingTrial}>
                {isRestartingTrial ? 'Сброс...' : 'Перезапустить триал'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};
