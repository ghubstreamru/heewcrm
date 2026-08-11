import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CalendarClock, MessageSquareText, RefreshCw, Settings, UsersRound } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/auth-context";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { safeLabel } from "@/lib/domain-labels";

type Delivery = { id: string; clientName: string; channel: string; status: string; attempts: number; error?: string; providerPrice?: number; providerCurrency?: string; queuedAt: string };
type Waitlist = { id: number; clientName: string; petName: string; reason: string; windowFrom: string; windowTo: string; priority: number; status: string };
type FollowUp = { id: number; clientName: string; petName: string; reason: string; dueFrom: string; dueTo: string; status: string };
type ConfirmationIssue = { id: number; clientName: string; petName: string; appointmentAt: string; status: string };
type Overview = { deliveries: Delivery[]; waitlist: Waitlist[]; followUps: FollowUp[]; confirmationIssues: ConfirmationIssue[]; duplicateGroups: Array<{ key: string; count: number; ids: number[] }> };

const dateTime = (value: string) => new Intl.DateTimeFormat("ru-RU", { dateStyle: "short", timeStyle: "short" }).format(new Date(value));
const statusLabel: Record<string, string> = { queued: "В очереди", sent: "Отправлено", delivered: "Доставлено", failed: "Ошибка", active: "Ожидает", offered: "Предложено", booked: "Записан", pending: "Ожидает", contacted: "Связались", cancelled: "Отменено", expired: "Истекло" };

export function ClientOperationsPage({ navigate }: { navigate?: (path: string) => void }) {
  const { user } = useAuth();
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/client-operations/overview", { credentials: "same-origin" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || "Не удалось загрузить клиентские операции");
      setData(body);
    } catch (error) { toast.error(error instanceof Error ? error.message : "Ошибка загрузки"); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const setFollowUpStatus = async (id: number, status: "contacted" | "cancelled") => {
    const response = await fetch(`/api/client-operations/follow-ups/${id}/status`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status, reason: "Из рабочего центра" }) });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) return toast.error(body.message || "Не удалось изменить план");
    toast.success("План повторного визита обновлён"); void load();
  };

  const updateDelivery = async (delivery: Delivery) => {
    const action = delivery.status === "failed" ? "retry" : "refresh";
    const response = await fetch(`/api/client-operations/messages/${delivery.id}/${action}`, { method: "POST", credentials: "same-origin" });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) return toast.error(body.message || body.error || "Не удалось обновить доставку");
    toast.success(action === "retry" ? "Сообщение повторно отправлено" : "Статус доставки обновлён");
    void load();
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div><h1 className="text-xl font-semibold">Коммуникации</h1><p className="text-sm text-muted-foreground">Сообщения, подтверждения, лист ожидания и повторные визиты.</p></div>
        <div className="flex flex-wrap gap-2">{user?.permissions.includes("communications.manage") && navigate && <Button variant="outline" size="sm" onClick={() => navigate("/settings/integrations")}><Settings className="size-4" />Настройки интеграций</Button>}<Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}><RefreshCw className={loading ? "size-4 animate-spin" : "size-4"} />Обновить</Button></div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric icon={MessageSquareText} title="Доставки" value={data?.deliveries.length || 0} note={`${data?.deliveries.filter((item) => item.status === "failed").length || 0} с ошибкой`} />
        <Metric icon={CalendarClock} title="Лист ожидания" value={data?.waitlist.filter((item) => ["active", "offered"].includes(item.status)).length || 0} note="активных запросов" />
        <Metric icon={RefreshCw} title="Повторные визиты" value={data?.followUps.filter((item) => ["pending", "contacted"].includes(item.status)).length || 0} note="требуют внимания" />
        <Metric icon={UsersRound} title="Возможные дубли" value={data?.duplicateGroups.length || 0} note="групп по телефону" />
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <OperationCard title="Неподтверждённые приёмы и ошибки" empty="Проблем с подтверждениями нет">
          {data?.confirmationIssues.map((item) => <Row key={item.id} title={`${item.clientName} · ${item.petName}`} subtitle={dateTime(item.appointmentAt)} status={item.status === "failed" ? "Ошибка доставки" : "Не отправлено"} danger={item.status === "failed"} />)}
        </OperationCard>
        <OperationCard title="Последние сообщения" empty="Сообщений пока нет">
          {data?.deliveries.map((item) => <Row key={item.id} title={item.clientName} subtitle={`${item.channel.toUpperCase()} · ${dateTime(item.queuedAt)} · попыток: ${item.attempts}${item.providerPrice ? ` · ${item.providerPrice} ${item.providerCurrency}` : ""}`} status={safeLabel(statusLabel, item.status, "Статус доставки не определён")} danger={item.status === "failed"} detail={item.error} action={item.status !== "delivered" ? <Button size="sm" variant="outline" onClick={() => void updateDelivery(item)}>{item.status === "failed" ? "Повторить" : "Проверить"}</Button> : undefined} />)}
        </OperationCard>
        <OperationCard title="Лист ожидания" empty="Активных запросов нет">
          {data?.waitlist.map((item) => <Row key={item.id} title={`${item.clientName} · ${item.petName}`} subtitle={`${item.reason} · ${dateTime(item.windowFrom)}—${dateTime(item.windowTo)}`} status={`${safeLabel(statusLabel, item.status, "Статус ожидания не определён")} · приоритет ${item.priority}`} />)}
        </OperationCard>
        <OperationCard title="Планы повторного визита" empty="Планов пока нет">
          {data?.followUps.map((item) => <div key={item.id} className="flex items-center gap-3 border-b py-3 last:border-0"><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{item.clientName} · {item.petName}</p><p className="truncate text-xs text-muted-foreground">{item.reason} · до {dateTime(item.dueTo)}</p></div><span className="text-xs text-muted-foreground">{safeLabel(statusLabel, item.status, "Статус плана не определён")}</span>{item.status === "pending" && <Button size="sm" variant="outline" onClick={() => void setFollowUpStatus(item.id, "contacted")}>Связались</Button>}{["pending", "contacted"].includes(item.status) && <Button size="sm" variant="ghost" onClick={() => void setFollowUpStatus(item.id, "cancelled")}>Отменить</Button>}</div>)}
        </OperationCard>
        <OperationCard title="Контроль дублей" empty="Возможных дублей не найдено">
          {data?.duplicateGroups.map((item) => <Row key={item.key} title={item.key} subtitle={`Карточки: ${item.ids.join(", ")}`} status={`${item.count} шт.`} danger />)}
        </OperationCard>
      </div>
    </div>
  );
}

function Metric({ icon: Icon, title, value, note }: { icon: typeof AlertTriangle; title: string; value: number; note: string }) { return <Card><CardContent className="flex items-center gap-3 p-4"><div className="rounded-lg bg-muted p-2"><Icon className="size-4" /></div><div><p className="text-xs text-muted-foreground">{title}</p><p className="text-xl font-semibold">{value}</p><p className="text-xs text-muted-foreground">{note}</p></div></CardContent></Card>; }
function OperationCard({ title, empty, children }: { title: string; empty: string; children: React.ReactNode }) { const items = Array.isArray(children) ? children : [children]; return <Card><CardHeader className="pb-2"><CardTitle className="text-sm">{title}</CardTitle></CardHeader><CardContent className="max-h-96 overflow-auto">{items.filter(Boolean).length ? children : <p className="py-8 text-center text-sm text-muted-foreground">{empty}</p>}</CardContent></Card>; }
function Row({ title, subtitle, status, danger, detail, action }: { title: string; subtitle: string; status: string; danger?: boolean; detail?: string; action?: React.ReactNode }) { return <div className="flex items-center gap-3 border-b py-3 last:border-0"><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{title}</p><p className="truncate text-xs text-muted-foreground">{subtitle}</p>{detail && <p className="mt-1 text-xs text-destructive">{detail}</p>}</div><span className={danger ? "flex items-center gap-1 text-xs text-destructive" : "text-xs text-muted-foreground"}>{danger && <AlertTriangle className="size-3" />}{status}</span>{action}</div>; }
