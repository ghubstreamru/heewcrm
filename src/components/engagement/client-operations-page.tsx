import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  AlertTriangle, CalendarClock, CheckCircle2, ChevronRight, CircleAlert, Clock3,
  ListFilter, MessageSquareText, RefreshCw, SearchX, Send, Settings, UsersRound,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/auth-context";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { safeLabel } from "@/lib/domain-labels";
import { cn } from "@/lib/utils";

type Delivery = { id: string; clientName: string; channel: string; status: string; attempts: number; error?: string; providerPrice?: number; providerCurrency?: string; queuedAt: string };
type Waitlist = { id: number; clientName: string; petName: string; reason: string; windowFrom: string; windowTo: string; priority: number; status: string };
type FollowUp = { id: number; clientName: string; petName: string; reason: string; dueFrom: string; dueTo: string; status: string };
type ConfirmationIssue = { id: number; clientName: string; petName: string; appointmentAt: string; status: string };
type DuplicateGroup = { key: string; count: number; ids: number[] };
type Overview = { deliveries: Delivery[]; waitlist: Waitlist[]; followUps: FollowUp[]; confirmationIssues: ConfirmationIssue[]; duplicateGroups: DuplicateGroup[] };
type QueueFilter = "attention" | "appointments" | "messages" | "waitlist" | "followups" | "duplicates";
type Tone = "neutral" | "info" | "warning" | "danger" | "success";

const MINUTE = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;

const dateTime = (value: string) => new Intl.DateTimeFormat("ru-RU", { dateStyle: "short", timeStyle: "short" }).format(new Date(value));
const statusLabel: Record<string, string> = { queued: "В очереди", sent: "Отправлено", delivered: "Доставлено", failed: "Ошибка", active: "Ожидает", offered: "Предложено", booked: "Записан", pending: "Ожидает", contacted: "Связались", cancelled: "Отменено", expired: "Истекло" };
const channelLabel: Record<string, string> = { sms: "SMS", email: "Email", whatsapp: "WhatsApp", telegram: "Telegram" };

function plural(count: number, one: string, few: string, many: string) {
  const mod10 = count % 10; const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

function spanLabel(ms: number) {
  const abs = Math.abs(ms);
  if (abs < HOUR) return `${Math.max(1, Math.round(abs / MINUTE))} мин`;
  if (abs < DAY) return `${Math.round(abs / HOUR)} ч`;
  return `${Math.round(abs / DAY)} дн`;
}

function untilLabel(value: string) {
  const diff = new Date(value).getTime() - Date.now();
  if (diff <= 0) return "уже начался";
  return `через ${spanLabel(diff)}`;
}

function relTime(value: string) {
  const diff = Date.now() - new Date(value).getTime();
  if (diff <= -MINUTE) return `через ${spanLabel(diff)}`;
  if (diff < MINUTE) return "только что";
  return `${spanLabel(diff)} назад`;
}

function isToday(value: string) {
  const date = new Date(value);
  const now = new Date();
  return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
}

function toneForStatus(status: string): Tone {
  if (status === "failed") return "danger";
  if (["not_sent", "pending", "active"].includes(status)) return "warning";
  if (["queued", "sent", "offered", "contacted"].includes(status)) return "info";
  if (["delivered", "booked"].includes(status)) return "success";
  return "neutral";
}

export function ClientOperationsPage({ navigate }: { navigate?: (path: string) => void }) {
  const { user } = useAuth();
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<QueueFilter>("attention");
  const canSendMessages = Boolean(user?.permissions.includes("communications.send"));
  const canManageFollowUps = Boolean(user?.permissions.includes("followups.manage"));

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const response = await fetch("/api/client-operations/overview", { credentials: "same-origin" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || "Не удалось загрузить клиентские операции");
      setData(body);
    } catch (loadError) {
      const message = loadError instanceof Error ? loadError.message : "Ошибка загрузки";
      setError(message); toast.error(message);
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const setFollowUpStatus = async (id: number, status: "contacted" | "cancelled") => {
    const response = await fetch(`/api/client-operations/follow-ups/${id}/status`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status, reason: "Из рабочего центра" }) });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) { toast.error(body.message || "Не удалось изменить план"); return; }
    toast.success("План повторного визита обновлён"); void load();
  };

  const updateDelivery = async (delivery: Delivery) => {
    const action = delivery.status === "failed" ? "retry" : "refresh";
    const response = await fetch(`/api/client-operations/messages/${delivery.id}/${action}`, { method: "POST", credentials: "same-origin" });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) { toast.error(body.message || body.error || "Не удалось обновить доставку"); return; }
    toast.success(action === "retry" ? "Сообщение повторно отправлено" : "Статус доставки обновлён");
    void load();
  };

  const counts = useMemo(() => {
    const deliveries = data?.deliveries || [];
    const waitlist = data?.waitlist || [];
    const followUps = data?.followUps || [];
    const deliveryErrors = deliveries.filter((item) => item.status === "failed").length;
    const activeWaitlist = waitlist.filter((item) => ["active", "offered"].includes(item.status)).length;
    const activeFollowUps = followUps.filter((item) => ["pending", "contacted"].includes(item.status)).length;
    const attention = (data?.confirmationIssues.length || 0) + deliveryErrors + activeWaitlist + activeFollowUps + (data?.duplicateGroups.length || 0);
    return { attention, appointments: data?.confirmationIssues.length || 0, messages: deliveries.length, deliveryErrors, waitlist: activeWaitlist, followups: activeFollowUps, duplicates: data?.duplicateGroups.length || 0 };
  }, [data]);

  const daySummary = useMemo(() => {
    const today = (data?.deliveries || []).filter((item) => isToday(item.queuedAt));
    const delivered = today.filter((item) => item.status === "delivered").length;
    return { sent: today.length, delivered };
  }, [data]);

  const filters: Array<{ id: QueueFilter; label: string; value: number; note: string; icon: typeof CircleAlert; tone?: Tone }> = [
    { id: "attention", label: "Требует внимания", value: counts.attention, note: counts.attention ? `нужно ${plural(counts.attention, "действие", "действия", "действий")}` : "очередь пуста", icon: CircleAlert, tone: counts.attention ? "warning" : "success" },
    { id: "appointments", label: "Подтверждения", value: counts.appointments, note: "не отправлено или ошибка", icon: CalendarClock, tone: counts.appointments ? "warning" : "neutral" },
    { id: "messages", label: "Сообщения", value: counts.messages, note: counts.deliveryErrors ? `${counts.deliveryErrors} с ошибкой` : "ошибок доставки нет", icon: MessageSquareText, tone: counts.deliveryErrors ? "danger" : "neutral" },
    { id: "waitlist", label: "Лист ожидания", value: counts.waitlist, note: "активных запросов", icon: Clock3 },
    { id: "followups", label: "Повторные визиты", value: counts.followups, note: "в работе", icon: RefreshCw },
    { id: "duplicates", label: "Возможные дубли", value: counts.duplicates, note: "групп по телефону", icon: UsersRound, tone: counts.duplicates ? "warning" : "neutral" },
  ];

  const visibleCount = filter === "attention" ? counts.attention : counts[filter];

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0"><h1 className="text-2xl font-semibold">Коммуникации</h1><p className="text-sm text-muted-foreground">Рабочая очередь подтверждений, сообщений и повторных контактов.</p></div>
        <div className="flex flex-wrap gap-2 sm:justify-end">{user?.permissions.includes("communications.manage") && navigate && <Button variant="outline" size="sm" onClick={() => navigate("/settings/integrations")}><Settings className="size-4" />Интеграции</Button>}<Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}><RefreshCw className={cn("size-4", loading && "animate-spin")} />Обновить</Button></div>
      </div>

      <div className="flex max-w-full gap-1 overflow-x-auto rounded-xl border bg-card p-1.5 shadow-sm md:grid md:grid-cols-3 md:overflow-visible xl:grid-cols-6" aria-label="Сводка коммуникаций">
        {filters.map((item) => <MetricButton key={item.id} {...item} active={filter === item.id} onClick={() => setFilter(item.id)} />)}
      </div>

      <Card className="overflow-hidden">
        <CardHeader className="gap-3 border-b pb-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><CardTitle className="text-base">Рабочая очередь</CardTitle><p className="mt-1 text-xs text-muted-foreground">Внутри блоков — от самого срочного к менее срочному.</p></div>
            <div className="inline-flex items-center gap-1 rounded-lg bg-muted px-2.5 py-1 text-xs text-muted-foreground"><ListFilter className="size-3.5" />{filters.find((item) => item.id === filter)?.label}<b className="ml-1 tabular-nums text-foreground">{visibleCount}</b></div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {!data && loading ? <State icon={<RefreshCw className="size-7 animate-spin" />} title="Загружаем коммуникации…" />
            : error && !data ? <State icon={<AlertTriangle className="size-8 text-destructive" />} title="Не удалось загрузить очередь" detail={error} action={<Button variant="outline" onClick={() => void load()}>Повторить</Button>} />
              : <QueueContent filter={filter} data={data!} daySummary={daySummary} navigate={navigate} canSendMessages={canSendMessages} canManageFollowUps={canManageFollowUps} updateDelivery={updateDelivery} setFollowUpStatus={setFollowUpStatus} />}
        </CardContent>
      </Card>
    </div>
  );
}

function QueueContent({ filter, data, daySummary, navigate, canSendMessages, canManageFollowUps, updateDelivery, setFollowUpStatus }: { filter: QueueFilter; data: Overview; daySummary: { sent: number; delivered: number }; navigate?: (path: string) => void; canSendMessages: boolean; canManageFollowUps: boolean; updateDelivery: (item: Delivery) => Promise<void>; setFollowUpStatus: (id: number, status: "contacted" | "cancelled") => Promise<void> }) {
  const failedDeliveries = useMemo(() => data.deliveries.filter((item) => item.status === "failed").sort((left, right) => left.queuedAt.localeCompare(right.queuedAt)), [data.deliveries]);
  const appointments = useMemo(() => [...data.confirmationIssues].sort((left, right) => left.appointmentAt.localeCompare(right.appointmentAt)), [data.confirmationIssues]);
  const activeWaitlist = useMemo(() => data.waitlist.filter((item) => ["active", "offered"].includes(item.status)).sort((left, right) => right.priority - left.priority || left.windowFrom.localeCompare(right.windowFrom)), [data.waitlist]);
  const activeFollowUps = useMemo(() => data.followUps.filter((item) => ["pending", "contacted"].includes(item.status)).sort((left, right) => left.dueTo.localeCompare(right.dueTo)), [data.followUps]);

  if (filter === "attention") {
    const groups: Array<{ id: string; label: string; items: ReactNode[] }> = [
      { id: "delivery", label: "Ошибки доставки", items: failedDeliveries.map((item) => <DeliveryRow key={item.id} item={item} canAct={canSendMessages} updateDelivery={updateDelivery} />) },
      { id: "appointment", label: "Подтверждения приёмов", items: appointments.map((item) => <AppointmentRow key={item.id} item={item} navigate={navigate} />) },
      { id: "waitlist", label: "Лист ожидания", items: activeWaitlist.map((item) => <WaitlistRow key={item.id} item={item} />) },
      { id: "followup", label: "Повторные визиты", items: activeFollowUps.map((item) => <FollowUpRow key={item.id} item={item} canAct={canManageFollowUps} setStatus={setFollowUpStatus} />) },
      { id: "duplicate", label: "Возможные дубли", items: data.duplicateGroups.map((item) => <DuplicateRow key={item.key} item={item} navigate={navigate} />) },
    ].filter((group) => group.items.length);
    if (!groups.length) {
      const summary = daySummary.sent
        ? `Сегодня отправлено ${daySummary.sent} ${plural(daySummary.sent, "сообщение", "сообщения", "сообщений")}, доставлено ${daySummary.delivered}.`
        : "Сегодня сообщений пока не отправлялось.";
      return <State icon={<CheckCircle2 className="size-9 text-emerald-600" />} title="Очередь разобрана" detail={`Ошибок доставки, неподтверждённых приёмов и активных повторных контактов нет. ${summary}`} />;
    }
    return <div>
      {groups.map((group, index) => <div key={group.id}>
        <div className={cn("flex items-center gap-2 bg-muted/50 px-4 py-2 text-xs font-medium text-muted-foreground", index === 0 ? "border-b" : "border-y")}>{group.label}<span className="rounded-full bg-background px-1.5 py-0.5 tabular-nums">{group.items.length}</span></div>
        <div className="divide-y">{group.items}</div>
      </div>)}
    </div>;
  }
  if (filter === "appointments") return appointments.length ? <div className="divide-y">{appointments.map((item) => <AppointmentRow key={item.id} item={item} navigate={navigate} />)}</div> : <EmptyFor label="Неподтверждённых приёмов нет" />;
  if (filter === "messages") return data.deliveries.length ? <div className="divide-y">{data.deliveries.map((item) => <DeliveryRow key={item.id} item={item} canAct={canSendMessages} updateDelivery={updateDelivery} />)}</div> : <EmptyFor label="Сообщений пока нет" />;
  if (filter === "waitlist") return data.waitlist.length ? <div className="divide-y">{data.waitlist.map((item) => <WaitlistRow key={item.id} item={item} />)}</div> : <EmptyFor label="Запросов в листе ожидания нет" />;
  if (filter === "followups") return data.followUps.length ? <div className="divide-y">{data.followUps.map((item) => <FollowUpRow key={item.id} item={item} canAct={canManageFollowUps} setStatus={setFollowUpStatus} />)}</div> : <EmptyFor label="Планов повторного визита нет" />;
  return data.duplicateGroups.length ? <div className="divide-y">{data.duplicateGroups.map((item) => <DuplicateRow key={item.key} item={item} navigate={navigate} />)}</div> : <EmptyFor label="Возможных дублей не найдено" />;
}

function AppointmentRow({ item, navigate }: { item: ConfirmationIssue; navigate?: (path: string) => void }) {
  return <QueueRow icon={<CalendarClock />} title={`${item.clientName} · ${item.petName}`} subtitle={`Приём ${dateTime(item.appointmentAt)} · ${untilLabel(item.appointmentAt)}`} status={item.status === "failed" ? "Ошибка доставки" : "Не отправлено"} tone={item.status === "failed" ? "danger" : "warning"} action={navigate && <Button size="sm" variant="ghost" onClick={() => navigate(`/appointments/${item.id}`)}>Открыть приём<ChevronRight /></Button>} />;
}
function DeliveryRow({ item, canAct, updateDelivery }: { item: Delivery; canAct: boolean; updateDelivery: (item: Delivery) => Promise<void> }) {
  const price = item.providerPrice ? ` · ${item.providerPrice} ${item.providerCurrency || ""}` : "";
  const waiting = item.status === "queued" ? `в очереди ${relTime(item.queuedAt).replace(" назад", "")}` : relTime(item.queuedAt);
  return <QueueRow icon={<Send />} title={item.clientName} subtitle={`${safeLabel(channelLabel, item.channel, "Канал не определён")} · ${waiting} · попыток: ${item.attempts}${price}`} detail={item.error} status={safeLabel(statusLabel, item.status, "Статус не определён")} tone={toneForStatus(item.status)} action={canAct && item.status !== "delivered" && <Button size="sm" variant="outline" onClick={() => void updateDelivery(item)}>{item.status === "failed" ? "Повторить" : "Проверить"}</Button>} />;
}
function WaitlistRow({ item }: { item: Waitlist }) {
  const windowFrom = new Date(item.windowFrom).getTime() - Date.now();
  const windowNote = item.status === "offered" ? "окно предложено" : windowFrom > 0 ? `окно откроется через ${spanLabel(windowFrom)}` : `окно открыто, до ${dateTime(item.windowTo)}`;
  return <QueueRow icon={<Clock3 />} title={`${item.clientName} · ${item.petName}`} subtitle={`${item.reason} · ${windowNote}`} status={safeLabel(statusLabel, item.status, "Статус не определён")} tone={toneForStatus(item.status)} meta={item.priority > 0 ? `Приоритет ${item.priority}` : undefined} />;
}
function FollowUpRow({ item, canAct, setStatus }: { item: FollowUp; canAct: boolean; setStatus: (id: number, status: "contacted" | "cancelled") => Promise<void> }) {
  const active = ["pending", "contacted"].includes(item.status);
  const left = new Date(item.dueTo).getTime() - Date.now();
  const dueNote = left < 0 ? `просрочено на ${spanLabel(left)}` : `осталось ${spanLabel(left)}`;
  return <QueueRow icon={<RefreshCw />} title={`${item.clientName} · ${item.petName}`} subtitle={`${item.reason} · окно до ${dateTime(item.dueTo)} · ${dueNote}`} status={safeLabel(statusLabel, item.status, "Статус не определён")} tone={left < 0 && active ? "warning" : toneForStatus(item.status)} action={active && canAct && <div className="flex flex-wrap justify-end gap-1.5">{item.status === "pending" && <Button size="sm" variant="outline" onClick={() => void setStatus(item.id, "contacted")}>Связались</Button>}<Button size="sm" variant="ghost" onClick={() => void setStatus(item.id, "cancelled")}>Отменить</Button></div>} />;
}
function DuplicateRow({ item, navigate }: { item: DuplicateGroup; navigate?: (path: string) => void }) {
  return <QueueRow icon={<UsersRound />} title={item.key} subtitle={`Совпадает телефон у ${item.count} ${plural(item.count, "карточки", "карточек", "карточек")} клиентов`} status="Нужна проверка" tone="warning" action={navigate && <Button size="sm" variant="ghost" onClick={() => navigate(`/clients?search=${encodeURIComponent(item.key)}`)}>Проверить в реестре<ChevronRight /></Button>} />;
}

function MetricButton({ icon: Icon, label, value, note, tone = "neutral", active, onClick }: { icon: typeof CircleAlert; label: string; value: number; note: string; tone?: Tone; active: boolean; onClick: () => void }) {
  return <button type="button" onClick={onClick} className={cn("flex min-w-[168px] flex-1 items-center gap-2.5 rounded-lg px-3 py-2 text-left transition-colors hover:bg-muted md:min-w-0", active && "bg-primary/10 ring-1 ring-inset ring-primary/20", tone === "danger" && value > 0 && "text-rose-700", tone === "warning" && value > 0 && "text-amber-700", tone === "success" && "text-emerald-700")}><span className={cn("grid size-8 shrink-0 place-items-center rounded-lg bg-muted", active && "bg-background")}><Icon className="size-4" /></span><span className="min-w-0"><span className="flex items-baseline gap-2"><span className="truncate text-xs text-muted-foreground">{label}</span><b className="tabular-nums text-foreground">{value}</b></span><span className="block truncate text-[11px] text-muted-foreground">{note}</span></span></button>;
}
function QueueRow({ icon, title, subtitle, detail, status, tone, meta, action }: { icon: ReactNode; title: string; subtitle: string; detail?: string; status: string; tone: Tone; meta?: string; action?: ReactNode }) {
  return <article className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 px-4 py-3.5 transition-colors hover:bg-muted/25 sm:flex sm:items-center sm:gap-3"><span className={cn("grid size-9 shrink-0 place-items-center rounded-lg bg-muted [&_svg]:size-4", tone === "danger" && "bg-rose-50 text-rose-700", tone === "warning" && "bg-amber-50 text-amber-700", tone === "info" && "bg-sky-50 text-sky-700", tone === "success" && "bg-emerald-50 text-emerald-700")}>{icon}</span><div className="min-w-0 flex-1"><div className="flex min-w-0 flex-wrap items-center gap-2"><p className="truncate text-sm font-medium">{title}</p>{meta && <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">{meta}</span>}</div><p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>{detail && <p className="mt-1 text-xs text-destructive">{detail}</p>}</div><div className="col-span-2 flex shrink-0 flex-wrap items-center justify-between gap-2 pl-12 sm:col-auto sm:justify-end sm:pl-0"><StatusBadge tone={tone}>{status}</StatusBadge>{action}</div></article>;
}
function StatusBadge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={cn("inline-flex rounded-full bg-muted px-2.5 py-1 text-[11px] font-medium text-muted-foreground", tone === "danger" && "bg-rose-50 text-rose-700", tone === "warning" && "bg-amber-50 text-amber-700", tone === "info" && "bg-sky-50 text-sky-700", tone === "success" && "bg-emerald-50 text-emerald-700")}>{children}</span>;
}
function EmptyFor({ label }: { label: string }) { return <State icon={<SearchX className="size-8 text-muted-foreground/50" />} title={label} detail="Здесь появятся записи, когда они потребуют работы." />; }
function State({ icon, title, detail, action }: { icon: ReactNode; title: string; detail?: string; action?: ReactNode }) { return <div className="grid min-h-56 place-items-center p-6 text-center"><div><div className="mx-auto mb-3 grid size-11 place-items-center rounded-xl bg-muted text-muted-foreground">{icon}</div><p className="font-medium">{title}</p>{detail && <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">{detail}</p>}{action && <div className="mt-4">{action}</div>}</div></div>; }
