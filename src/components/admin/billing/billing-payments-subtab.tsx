import React, { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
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
import { toast } from 'sonner';
import {
  RefreshCw,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Clock,
  Landmark,
  CreditCard,
} from 'lucide-react';

export interface SubscriptionPaymentItem {
  id: string;
  clinicId: number;
  clinicName: string;
  clinicSubdomain: string;
  invoiceId: string;
  invoiceNumber: string;
  planCode: string;
  planName: string;
  amountRub: number;
  currency: string;
  paymentProvider: string;
  providerPaymentId?: string;
  status: string;
  refundAmountRub: number;
  refundReason: string;
  paymentMethod: string;
  paymentUrl?: string;
  paidBy: string;
  createdAt: string;
  updatedAt: string;
}

interface BillingPaymentsSubtabProps {
  onRefreshOverview: () => void;
}

export const BillingPaymentsSubtab: React.FC<BillingPaymentsSubtabProps> = ({
  onRefreshOverview,
}) => {
  const [payments, setPayments] = useState<SubscriptionPaymentItem[]>([]);
  const [_total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState('all');

  // Модалка возврата средств
  const [refundModalPayment, setRefundModalPayment] = useState<SubscriptionPaymentItem | null>(null);
  const [refundReason, setRefundReason] = useState('');
  const [isRefunding, setIsRefunding] = useState(false);

  const fetchPayments = async () => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'all') params.append('status', statusFilter);
      const res = await fetch(`/api/admin/billing/payments?${params.toString()}`, {
        credentials: 'same-origin',
      });
      if (res.ok) {
        const data = await res.json();
        setPayments(data.payments || []);
        setTotal(data.total || 0);
      } else {
        toast.error('Не удалось загрузить журнал платежей');
      }
    } catch {
      toast.error('Ошибка сети при загрузке платежей');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchPayments();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter]);

  const handleRefundSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundModalPayment) return;
    if (!refundReason.trim()) {
      toast.error('Укажите причину возврата');
      return;
    }
    setIsRefunding(true);
    try {
      const res = await fetch(`/api/admin/billing/subscriptions/${refundModalPayment.clinicId}/refund`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          paymentId: refundModalPayment.id,
          reason: refundReason.trim(),
        }),
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(data.message || 'Платёж успешно возвращён');
        setRefundModalPayment(null);
        setRefundReason('');
        fetchPayments();
        onRefreshOverview();
      } else {
        toast.error(data.error || 'Ошибка при проведении возврата');
      }
    } catch {
      toast.error('Сетевая ошибка при возврате средств');
    } finally {
      setIsRefunding(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* Фильтры и строка состояния */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-card p-3 rounded border border-border/80">
        <div className="flex items-center gap-1 p-0.5 bg-muted rounded text-xs font-medium">
          {[
            { id: 'all', label: 'Все платежи' },
            { id: 'succeeded', label: 'Успешные' },
            { id: 'refunded', label: 'Возвраты' },
            { id: 'pending', label: 'В обработке' },
            { id: 'failed', label: 'Ошибки' },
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
          onClick={fetchPayments}
          disabled={isLoading}
          className="h-8 gap-1 text-xs"
        >
          <RefreshCw className={`size-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          Обновить
        </Button>
      </div>

      {/* Таблица платежей */}
      <div className="rounded border border-border/80 bg-card overflow-hidden">
        {isLoading ? (
          <div className="flex justify-center items-center py-16">
            <RefreshCw className="size-6 animate-spin text-primary opacity-60" />
          </div>
        ) : payments.length === 0 ? (
          <div className="text-center py-12 text-xs text-muted-foreground">
            Платежи отсутствуют
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader className="bg-muted/30 border-b border-border/70">
                <TableRow className="hover:bg-transparent">
                  <TableHead className="font-semibold text-xs py-2.5 text-muted-foreground uppercase tracking-wider">Дата & ID</TableHead>
                  <TableHead className="font-semibold text-xs py-2.5 text-muted-foreground uppercase tracking-wider">Клиника & Счёт</TableHead>
                  <TableHead className="font-semibold text-xs py-2.5 text-muted-foreground uppercase tracking-wider">Сумма</TableHead>
                  <TableHead className="font-semibold text-xs py-2.5 text-muted-foreground uppercase tracking-wider">Метод & Провайдер</TableHead>
                  <TableHead className="font-semibold text-xs py-2.5 text-muted-foreground uppercase tracking-wider">Плательщик</TableHead>
                  <TableHead className="font-semibold text-xs py-2.5 text-muted-foreground uppercase tracking-wider">Статус</TableHead>
                  <TableHead className="font-semibold text-xs py-2.5 text-right text-muted-foreground uppercase tracking-wider">Действия</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {payments.map((p) => (
                  <TableRow key={p.id} className="hover:bg-muted/40 transition-colors">
                    <TableCell className="py-3">
                      <div className="space-y-0.5">
                        <p className="text-xs font-semibold text-foreground">
                          {new Date(p.createdAt).toLocaleDateString('ru-RU')}
                        </p>
                        <p className="text-[10px] font-mono text-muted-foreground">
                          {new Date(p.createdAt).toLocaleTimeString('ru-RU')}
                        </p>
                        {p.providerPaymentId && (
                          <code className="text-[10px] font-mono text-muted-foreground/80 block truncate max-w-[120px]">
                            {p.providerPaymentId}
                          </code>
                        )}
                      </div>
                    </TableCell>

                    <TableCell className="py-3">
                      <div className="space-y-0.5">
                        <p className="font-bold text-foreground text-xs">{p.clinicName}</p>
                        <p className="text-[11px] text-muted-foreground font-mono">
                          {p.invoiceNumber}
                        </p>
                      </div>
                    </TableCell>

                    <TableCell className="py-3">
                      <div className="space-y-0.5">
                        <p className="font-black text-foreground text-sm font-mono">
                          {p.amountRub.toLocaleString('ru-RU')} ₽
                        </p>
                        {p.refundAmountRub > 0 && (
                          <span className="text-[11px] font-bold text-destructive">
                            Возврат: {p.refundAmountRub.toLocaleString('ru-RU')} ₽
                          </span>
                        )}
                      </div>
                    </TableCell>

                    <TableCell className="py-3">
                      <div className="space-y-0.5 text-xs">
                        <div className="flex items-center gap-1 font-medium">
                          {p.paymentMethod === 'bank_transfer' ? (
                            <>
                              <Landmark className="size-3 text-amber-600" />
                              <span>По счёту</span>
                            </>
                          ) : (
                            <>
                              <CreditCard className="size-3 text-primary" />
                              <span>ЮKassa / Карта</span>
                            </>
                          )}
                        </div>
                        <span className="text-[10px] font-mono text-muted-foreground">
                          {p.paymentProvider}
                        </span>
                      </div>
                    </TableCell>

                    <TableCell className="py-3">
                      <span className="inline-flex items-center text-[11px] font-medium px-2 py-0.5 rounded bg-muted">
                        {p.paidBy === 'legal' ? 'Юрлицо / ИП' : 'Физлицо'}
                      </span>
                    </TableCell>

                    <TableCell className="py-3">
                      {p.status === 'succeeded' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800">
                          <CheckCircle2 className="size-3" />
                          Оплачен
                        </span>
                      )}
                      {p.status === 'refunded' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-400 border border-amber-200 dark:border-amber-800">
                          <RotateCcw className="size-3" />
                          Возвращён
                        </span>
                      )}
                      {p.status === 'pending' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400 border">
                          <Clock className="size-3" />
                          Ожидает
                        </span>
                      )}
                      {p.status === 'failed' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-400 border border-red-200 dark:border-red-800">
                          <AlertCircle className="size-3" />
                          Ошибка
                        </span>
                      )}
                    </TableCell>

                    <TableCell className="text-right py-3 whitespace-nowrap">
                      {p.status === 'succeeded' ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setRefundModalPayment(p);
                            setRefundReason('');
                          }}
                          className="h-7 text-xs font-semibold text-destructive border-destructive/30 hover:bg-destructive/10"
                        >
                          Возврат
                        </Button>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      {/* Диалог возврата средств */}
      <Dialog open={!!refundModalPayment} onOpenChange={(open) => !open && setRefundModalPayment(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-destructive flex items-center gap-2">
              <RotateCcw className="size-4" />
              Возврат средств: {refundModalPayment?.amountRub.toLocaleString('ru-RU')} ₽
            </DialogTitle>
            <DialogDescription className="text-xs">
              Платёж по счёту {refundModalPayment?.invoiceNumber} ({refundModalPayment?.clinicName}) будет переведён в статус «Возвращён», а чек НПД аннулирован.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleRefundSubmit} className="space-y-3 py-2">
            <div className="space-y-1">
              <Label className="text-xs font-bold">Обоснование возврата</Label>
              <Textarea
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
                placeholder="Укажите официальную причину возврата средств..."
                className="text-xs min-h-[80px]"
                required
              />
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setRefundModalPayment(null)}
                disabled={isRefunding}
              >
                Отмена
              </Button>
              <Button
                type="submit"
                variant="destructive"
                size="sm"
                disabled={isRefunding || !refundReason.trim()}
              >
                {isRefunding ? 'Возврат...' : 'Подтвердить возврат'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};
