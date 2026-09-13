import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle, CalendarClock, Check, CheckCircle2, ChevronRight,
  Clock3, MessageSquare, MessageSquareText, PhoneCall, RefreshCw,
  Search, Settings, Sparkles, X,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/auth-context";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { safeLabel } from "@/lib/domain-labels";
import { cn } from "@/lib/utils";
import { clinicDateTimeLocalToIso } from "@/lib/clinic-time";

type Delivery = {
  id: string;
  clientId: number;
  clientName: string;
  clientPhone?: string;
  channel: string;
  status: string;
  attempts: number;
  error?: string;
  providerPrice?: number;
  providerCurrency?: string;
  queuedAt: string;
};

type Waitlist = {
  id: number;
  clientId: number;
  clientName: string;
  clientPhone?: string;
  petId: number;
  petName: string;
  reason: string;
  windowFrom: string;
  windowTo: string;
  priority: number;
  status: string;
};

type FollowUp = {
  id: number;
  clientId: number;
  clientName: string;
  clientPhone?: string;
  petId: number;
  petName: string;
  reason: string;
  dueFrom: string;
  dueTo: string;
  status: string;
  bookedAppointmentId?: number;
  preferredBranchId?: number;
  preferredDoctorId?: number;
};

type ConfirmationIssue = {
  id: number;
  branchId: number;
  branchName: string;
  doctorName: string;
  clientName: string;
  clientPhone: string;
  petName: string;
  appointmentAt: string;
  durationMinutes: number;
  reason: string;
  appointmentStatus: string;
  status: string;
};

type Overview = {
  deliveries: Delivery[];
  waitlist: Waitlist[];
  followUps: FollowUp[];
  confirmationIssues: ConfirmationIssue[];
};

type MainTab = "confirmations" | "care" | "waitlist" | "deliveries";

const MINUTE = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;

const dateTime = (value: string) =>
  new Intl.DateTimeFormat("ru-RU", { dateStyle: "short", timeStyle: "short" }).format(new Date(value));

const statusLabel: Record<string, string> = {
  queued: "В очереди",
  sent: "Отправлено",
  delivered: "Доставлено",
  failed: "Ошибка",
  active: "Ожидает",
  offered: "Предложено",
  booked: "Записан",
  pending: "Ожидает звонка",
  contacted: "Связались",
  cancelled: "Отменено",
  expired: "Истекло",
};

const channelLabel: Record<string, string> = {
  sms: "SMS",
  email: "Email",
  whatsapp: "WhatsApp",
  telegram: "Telegram",
};

function cleanPhone(phone?: string): string {
  if (!phone) return "";
  return phone.replace(/[^\d+]/g, "");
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
  return (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  );
}

function isTomorrow(value: string) {
  const date = new Date(value);
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  return (
    date.getFullYear() === tomorrow.getFullYear() &&
    date.getMonth() === tomorrow.getMonth() &&
    date.getDate() === tomorrow.getDate()
  );
}

export function ClientOperationsPage({ navigate }: { navigate?: (path: string) => void }) {
  const { user } = useAuth();
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useState<MainTab>("confirmations");
  const [searchQuery, setSearchQuery] = useState("");
  const [confirmDateFilter, setConfirmDateFilter] = useState<"all" | "today" | "tomorrow">("today");

  // Move Appointment Dialog State
  const [rescheduleTarget, setRescheduleTarget] = useState<ConfirmationIssue | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState("");
  const [rescheduling, setRescheduling] = useState(false);

  const canSendMessages = Boolean(user?.permissions.includes("communications.send"));
  const canManageFollowUps = Boolean(user?.permissions.includes("followups.manage"));
  const canUpdateAppointments = Boolean(user?.permissions.includes("appointments.update"));
  const canMoveAppointments = Boolean(user?.permissions.includes("appointments.move"));

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/client-operations/overview", { credentials: "same-origin" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || "Не удалось загрузить данные");
      setData(body);
    } catch (loadError) {
      const message = loadError instanceof Error ? loadError.message : "Ошибка загрузки";
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Actions
  const handleConfirmAppointment = async (id: number) => {
    try {
      const response = await fetch(`/api/client-operations/appointments/${id}/confirmation`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "confirmed", note: "Подтверждено через диспетчерскую" }),
      });
      if (!response.ok) throw new Error("Не удалось подтвердить приём");
      toast.success("Визит подтверждён");
      void load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Ошибка сохранения");
    }
  };

  const handleDeclineAppointment = async (id: number) => {
    try {
      const response = await fetch(`/api/client-operations/appointments/${id}/confirmation`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "declined", autoCancel: true, note: "Отказ через диспетчерскую" }),
      });
      if (!response.ok) throw new Error("Не удалось отметить отказ");
      toast.success("Визит отменён клиентом");
      void load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Ошибка сохранения");
    }
  };

  const handleRescheduleSubmit = async () => {
    if (!rescheduleTarget || !rescheduleDate) return;
    setRescheduling(true);
    try {
      const response = await fetch(`/api/appointments/${rescheduleTarget.id}/move`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          // datetime-local is already expressed in the clinic's local time.
          // Appending Z here shifts the appointment when the browser timezone
          // differs from the clinic timezone (for example Moscow on a UTC host).
          appointmentAt: clinicDateTimeLocalToIso(rescheduleDate),
          durationMinutes: rescheduleTarget.durationMinutes || 30,
          branchId: rescheduleTarget.branchId,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Не удалось перенести приём");
      toast.success("Приём успешно перенесён");
      setRescheduleTarget(null);
      setRescheduleDate("");
      void load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Ошибка переноса");
    } finally {
      setRescheduling(false);
    }
  };

  const setFollowUpStatus = async (id: number, status: "contacted" | "cancelled") => {
    try {
      const response = await fetch(`/api/client-operations/follow-ups/${id}/status`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status, reason: "Отмечено в диспетчерской" }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.message || "Не удалось обновить статус");
      toast.success(status === "contacted" ? "Отмечено: с клиентом связались" : "Контроль отменён");
      void load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Ошибка сохранения");
    }
  };

  const updateDelivery = async (delivery: Delivery) => {
    const action = delivery.status === "failed" ? "retry" : "refresh";
    try {
      const response = await fetch(`/api/client-operations/messages/${delivery.id}/${action}`, {
        method: "POST",
        credentials: "same-origin",
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.message || body.error || "Не удалось обновить доставку");
      toast.success(action === "retry" ? "Сообщение отправлено повторно" : "Статус доставки обновлён");
      void load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Ошибка обновления доставки");
    }
  };

  // Filtered counts
  const counts = useMemo(() => {
    const confirmations = data?.confirmationIssues || [];
    const followUps = (data?.followUps || []).filter((f) => ["pending", "contacted"].includes(f.status));
    const waitlist = (data?.waitlist || []).filter((w) => ["active", "offered"].includes(w.status));
    const failedDeliveries = (data?.deliveries || []).filter((d) => d.status === "failed");
    return {
      confirmations: confirmations.length,
      care: followUps.length,
      waitlist: waitlist.length,
      deliveries: (data?.deliveries || []).length,
      failedDeliveries: failedDeliveries.length,
    };
  }, [data]);

  // Filtered Confirmation issues
  const filteredConfirmations = useMemo(() => {
    let items = data?.confirmationIssues || [];
    if (confirmDateFilter === "today") {
      items = items.filter((i) => isToday(i.appointmentAt));
    } else if (confirmDateFilter === "tomorrow") {
      items = items.filter((i) => isTomorrow(i.appointmentAt));
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      items = items.filter(
        (i) =>
          i.clientName.toLowerCase().includes(q) ||
          i.petName.toLowerCase().includes(q) ||
          i.clientPhone.includes(q) ||
          (i.doctorName || "").toLowerCase().includes(q),
      );
    }
    return items;
  }, [data?.confirmationIssues, confirmDateFilter, searchQuery]);

  // Filtered Care issues
  const filteredFollowUps = useMemo(() => {
    let items = (data?.followUps || []).filter((f) => ["pending", "contacted"].includes(f.status));
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      items = items.filter(
        (f) =>
          f.clientName.toLowerCase().includes(q) ||
          f.petName.toLowerCase().includes(q) ||
          (f.clientPhone || "").includes(q) ||
          f.reason.toLowerCase().includes(q),
      );
    }
    return items.sort((a, b) => a.dueTo.localeCompare(b.dueTo));
  }, [data?.followUps, searchQuery]);

  // Filtered Waitlist
  const filteredWaitlist = useMemo(() => {
    let items = (data?.waitlist || []).filter((w) => ["active", "offered"].includes(w.status));
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      items = items.filter(
        (w) =>
          w.clientName.toLowerCase().includes(q) ||
          w.petName.toLowerCase().includes(q) ||
          (w.clientPhone || "").includes(q) ||
          w.reason.toLowerCase().includes(q),
      );
    }
    return items.sort((a, b) => b.priority - a.priority || a.windowFrom.localeCompare(b.windowFrom));
  }, [data?.waitlist, searchQuery]);

  // Filtered Deliveries
  const filteredDeliveries = useMemo(() => {
    let items = data?.deliveries || [];
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      items = items.filter(
        (d) =>
          d.clientName.toLowerCase().includes(q) ||
          (d.clientPhone || "").includes(q) ||
          d.channel.toLowerCase().includes(q),
      );
    }
    return items;
  }, [data?.deliveries, searchQuery]);

  return (
    <div className="space-y-4">
      {/* Top Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Диспетчерская коммуникаций</h1>
          <p className="text-sm text-muted-foreground">
            Подтверждения визитов, контроль после приёмов и управление связью с клиентами.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {user?.permissions.includes("communications.manage") && navigate && (
            <Button variant="outline" size="sm" onClick={() => navigate("/settings/integrations")}>
              <Settings className="size-4" />
              Интеграции
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={cn("size-4", loading && "animate-spin")} />
            Обновить
          </Button>
        </div>
      </div>

      {/* Main Tabs Navigation */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <TabCard
          active={activeTab === "confirmations"}
          onClick={() => setActiveTab("confirmations")}
          icon={CalendarClock}
          title="Подтверждения визитов"
          badge={counts.confirmations}
          badgeTone={counts.confirmations > 0 ? "warning" : "neutral"}
          subtitle="Неподтверждённые приёмы"
        />
        <TabCard
          active={activeTab === "care"}
          onClick={() => setActiveTab("care")}
          icon={Sparkles}
          title="Забота и контроль"
          badge={counts.care}
          badgeTone={counts.care > 0 ? "info" : "neutral"}
          subtitle="После приёмов и операций"
        />
        <TabCard
          active={activeTab === "waitlist"}
          onClick={() => setActiveTab("waitlist")}
          icon={Clock3}
          title="Лист ожидания"
          badge={counts.waitlist}
          badgeTone="neutral"
          subtitle="Ждут освобождения окон"
        />
        <TabCard
          active={activeTab === "deliveries"}
          onClick={() => setActiveTab("deliveries")}
          icon={MessageSquareText}
          title="Журнал сообщений"
          badge={counts.failedDeliveries > 0 ? `${counts.failedDeliveries} ошибок` : counts.deliveries}
          badgeTone={counts.failedDeliveries > 0 ? "danger" : "neutral"}
          subtitle="SMS и мессенджеры"
        />
      </div>

      {/* Main Card Content */}
      <Card className="overflow-hidden">
        <CardHeader className="gap-3 border-b pb-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            {/* Context Filters */}
            {activeTab === "confirmations" ? (
              <div className="flex items-center gap-1">
                <Button
                  size="sm"
                  variant={confirmDateFilter === "today" ? "secondary" : "ghost"}
                  onClick={() => setConfirmDateFilter("today")}
                >
                  Сегодня
                </Button>
                <Button
                  size="sm"
                  variant={confirmDateFilter === "tomorrow" ? "secondary" : "ghost"}
                  onClick={() => setConfirmDateFilter("tomorrow")}
                >
                  Завтра
                </Button>
                <Button
                  size="sm"
                  variant={confirmDateFilter === "all" ? "secondary" : "ghost"}
                  onClick={() => setConfirmDateFilter("all")}
                >
                  Все ({counts.confirmations})
                </Button>
              </div>
            ) : (
              <CardTitle className="text-base font-medium">
                {activeTab === "care" && "Контрольные контакты и повторные визиты"}
                {activeTab === "waitlist" && "Пациенты в листе ожидания"}
                {activeTab === "deliveries" && "Исходящие сообщения и статус шлюзов"}
              </CardTitle>
            )}

            {/* Quick Search */}
            <div className="relative w-full sm:w-64">
              <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
              <Input
                placeholder="Поиск по клиенту, питомцу, тел…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-9 pl-8 text-sm"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground"
                >
                  <X className="size-4" />
                </button>
              )}
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {loading && !data ? (
            <div className="flex h-56 items-center justify-center text-sm text-muted-foreground">
              <RefreshCw className="mr-2 size-5 animate-spin" />
              Загружаем данные диспетчерской…
            </div>
          ) : error ? (
            <div className="grid min-h-56 place-items-center p-6 text-center">
              <div>
                <AlertTriangle className="mx-auto mb-2 size-8 text-destructive" />
                <p className="font-medium">Не удалось загрузить данные</p>
                <p className="text-sm text-muted-foreground">{error}</p>
                <Button variant="outline" className="mt-4" onClick={() => void load()}>
                  Повторить
                </Button>
              </div>
            </div>
          ) : (
            <>
              {/* TAB 1: CONFIRMATIONS */}
              {activeTab === "confirmations" && (
                filteredConfirmations.length === 0 ? (
                  <EmptyState
                    title="Все визиты подтверждены"
                    detail={
                      confirmDateFilter === "today"
                        ? "На сегодня нет неподтверждённых приёмов. Отличная работа!"
                        : confirmDateFilter === "tomorrow"
                          ? "На завтра неподтверждённых приёмов нет."
                          : "В очереди нет неподтверждённых визитов."
                    }
                  />
                ) : (
                  <div className="divide-y">
                    {filteredConfirmations.map((item) => (
                      <article
                        key={item.id}
                        className="flex flex-col gap-3 p-4 transition-colors hover:bg-muted/30 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-foreground">
                              {dateTime(item.appointmentAt)}
                            </span>
                            <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-400">
                              {untilLabel(item.appointmentAt)}
                            </span>
                            {item.status === "failed" && (
                              <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-xs font-medium text-destructive">
                                Сбой доставки SMS
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2 text-sm">
                            <span className="font-medium text-foreground">{item.clientName}</span>
                            <span className="text-muted-foreground">·</span>
                            <span className="font-medium text-primary">{item.petName}</span>
                            {item.branchName && (
                              <>
                                <span className="text-muted-foreground">·</span>
                                <span className="text-muted-foreground">{item.branchName}</span>
                              </>
                            )}
                            {item.doctorName && (
                              <>
                                <span className="text-muted-foreground">·</span>
                                <span className="text-muted-foreground">Врач: {item.doctorName}</span>
                              </>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground">
                            Причина: {item.reason || "Ветеринарный прием"}
                          </p>
                        </div>

                        {/* Quick Action Buttons */}
                        <div className="flex flex-wrap items-center gap-2 pt-2 sm:pt-0">
                          {item.clientPhone ? (
                            <>
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-8 gap-1.5"
                                asChild
                              >
                                <a href={`tel:${cleanPhone(item.clientPhone)}`}>
                                  <PhoneCall className="size-3.5 text-emerald-600" />
                                  <span>{item.clientPhone}</span>
                                </a>
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-8 gap-1 text-emerald-700 hover:text-emerald-800"
                                asChild
                              >
                                <a
                                  href={`https://wa.me/${cleanPhone(item.clientPhone).replace("+", "")}`}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  <MessageSquare className="size-3.5" />
                                  WhatsApp
                                </a>
                              </Button>
                            </>
                          ) : (
                            <span className="text-xs text-muted-foreground">Телефон не указан</span>
                          )}

                          {canUpdateAppointments && (
                            <>
                              <Button
                                size="sm"
                                className="h-8 bg-emerald-600 hover:bg-emerald-700 text-white gap-1"
                                onClick={() => handleConfirmAppointment(item.id)}
                              >
                                <Check className="size-3.5" />
                                Подтвердил
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-8 text-destructive hover:bg-destructive/10"
                                onClick={() => handleDeclineAppointment(item.id)}
                              >
                                Отказ
                              </Button>
                            </>
                          )}

                          {canMoveAppointments && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-8"
                              onClick={() => {
                                setRescheduleTarget(item);
                                setRescheduleDate(item.appointmentAt.slice(0, 16));
                              }}
                            >
                              Перенести
                            </Button>
                          )}

                          {navigate && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-8 px-2"
                              onClick={() => navigate(`/appointments/${item.id}`)}
                              title="Открыть карточку приема"
                            >
                              <ChevronRight className="size-4" />
                            </Button>
                          )}
                        </div>
                      </article>
                    ))}
                  </div>
                )
              )}

              {/* TAB 2: CARE & FOLLOW-UPS */}
              {activeTab === "care" && (
                filteredFollowUps.length === 0 ? (
                  <EmptyState
                    title="Все контрольные звонки выполнены"
                    detail="На данный момент нет активных планов наблюдения после приёмов или стационара."
                  />
                ) : (
                  <div className="divide-y">
                    {filteredFollowUps.map((item) => {
                      const left = new Date(item.dueTo).getTime() - Date.now();
                      const isOverdue = left < 0;
                      return (
                        <article
                          key={item.id}
                          className="flex flex-col gap-3 p-4 transition-colors hover:bg-muted/30 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-foreground">{item.reason}</span>
                              <span
                                className={cn(
                                  "rounded-full px-2 py-0.5 text-xs font-medium",
                                  isOverdue
                                    ? "bg-destructive/10 text-destructive font-semibold"
                                    : "bg-sky-500/10 text-sky-700 dark:text-sky-400",
                                )}
                              >
                                {isOverdue ? `Просрочено на ${spanLabel(left)}` : `Окно до ${dateTime(item.dueTo)}`}
                              </span>
                              <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                                {safeLabel(statusLabel, item.status, "Ожидает")}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-x-2 text-sm">
                              <span className="font-medium text-foreground">{item.clientName}</span>
                              <span className="text-muted-foreground">·</span>
                              <span className="font-medium text-primary">Пациент: {item.petName}</span>
                            </div>
                          </div>

                          {/* Quick Action Buttons */}
                          <div className="flex flex-wrap items-center gap-2 pt-2 sm:pt-0">
                            {item.clientPhone && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-8 gap-1.5"
                                asChild
                              >
                                <a href={`tel:${cleanPhone(item.clientPhone)}`}>
                                  <PhoneCall className="size-3.5 text-emerald-600" />
                                  <span>{item.clientPhone}</span>
                                </a>
                              </Button>
                            )}

                            {canManageFollowUps && (
                              <>
                                <Button
                                  size="sm"
                                  className="h-8 bg-emerald-600 hover:bg-emerald-700 text-white gap-1"
                                  onClick={() => setFollowUpStatus(item.id, "contacted")}
                                >
                                  <Check className="size-3.5" />
                                  Связались (всё в порядке)
                                </Button>
                                {navigate && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-8"
                                    onClick={() => navigate(`/appointments`)}
                                  >
                                    Записать на приём
                                  </Button>
                                )}
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-8 text-muted-foreground hover:text-destructive"
                                  onClick={() => setFollowUpStatus(item.id, "cancelled")}
                                >
                                  Отменить
                                </Button>
                              </>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )
              )}

              {/* TAB 3: WAITLIST */}
              {activeTab === "waitlist" && (
                filteredWaitlist.length === 0 ? (
                  <EmptyState
                    title="Лист ожидания пуст"
                    detail="Нет клиентов, ожидающих освобождения окон в расписании."
                  />
                ) : (
                  <div className="divide-y">
                    {filteredWaitlist.map((item) => {
                      const windowFrom = new Date(item.windowFrom).getTime() - Date.now();
                      const windowNote =
                        item.status === "offered"
                          ? "Окно уже предложено клиенту"
                          : windowFrom > 0
                            ? `Окно с ${dateTime(item.windowFrom)}`
                            : `Окно открыто до ${dateTime(item.windowTo)}`;
                      return (
                        <article
                          key={item.id}
                          className="flex flex-col gap-3 p-4 transition-colors hover:bg-muted/30 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-foreground">{item.reason}</span>
                              {item.priority > 0 && (
                                <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-xs font-semibold text-amber-700">
                                  Приоритет {item.priority}
                                </span>
                              )}
                              <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                                {windowNote}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-x-2 text-sm">
                              <span className="font-medium text-foreground">{item.clientName}</span>
                              <span className="text-muted-foreground">·</span>
                              <span className="font-medium text-primary">{item.petName}</span>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 pt-2 sm:pt-0">
                            {item.clientPhone && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-8 gap-1.5"
                                asChild
                              >
                                <a href={`tel:${cleanPhone(item.clientPhone)}`}>
                                  <PhoneCall className="size-3.5 text-emerald-600" />
                                  <span>{item.clientPhone}</span>
                                </a>
                              </Button>
                            )}
                            {navigate && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-8"
                                onClick={() => navigate("/appointments")}
                              >
                                Подобрать слот в расписании
                              </Button>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )
              )}

              {/* TAB 4: DELIVERIES LOG */}
              {activeTab === "deliveries" && (
                filteredDeliveries.length === 0 ? (
                  <EmptyState
                    title="Журнал сообщений пуст"
                    detail="Исходящих SMS или сообщений мессенджеров пока не зафиксировано."
                  />
                ) : (
                  <div className="divide-y">
                    {filteredDeliveries.map((item) => {
                      const isFailed = item.status === "failed";
                      const price = item.providerPrice
                        ? ` · ${item.providerPrice} ${item.providerCurrency || "₽"}`
                        : "";
                      return (
                        <article
                          key={item.id}
                          className="flex flex-col gap-3 p-4 transition-colors hover:bg-muted/30 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-medium text-foreground">{item.clientName}</span>
                              <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                                {safeLabel(channelLabel, item.channel, "Канал")}
                              </span>
                              <span
                                className={cn(
                                  "rounded-full px-2 py-0.5 text-xs font-medium",
                                  isFailed
                                    ? "bg-destructive/10 text-destructive font-semibold"
                                    : item.status === "delivered"
                                      ? "bg-emerald-500/10 text-emerald-700"
                                      : "bg-muted text-muted-foreground",
                                )}
                              >
                                {safeLabel(statusLabel, item.status, item.status)}
                              </span>
                            </div>
                            <p className="text-xs text-muted-foreground">
                              В очереди: {relTime(item.queuedAt)} · Попыток: {item.attempts}
                              {price}
                            </p>
                            {item.error && (
                              <p className="text-xs font-medium text-destructive">
                                Ошибка: {item.error}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center gap-2 pt-2 sm:pt-0">
                            {canSendMessages && (
                              <Button
                                size="sm"
                                variant={isFailed ? "default" : "outline"}
                                className={cn("h-8", isFailed && "bg-destructive text-destructive-foreground hover:bg-destructive/90")}
                                onClick={() => void updateDelivery(item)}
                              >
                                {isFailed ? "Повторить отправку" : "Проверить статус"}
                              </Button>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )
              )}
            </>
          )}
        </CardContent>
      </Card>

      {/* Reschedule Dialog */}
      <Dialog open={Boolean(rescheduleTarget)} onOpenChange={(open) => !open && setRescheduleTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Перенос приёма</DialogTitle>
            <DialogDescription>
              {rescheduleTarget?.clientName} · {rescheduleTarget?.petName}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="reschedule-datetime">Новая дата и время визита</Label>
              <Input
                id="reschedule-datetime"
                type="datetime-local"
                value={rescheduleDate}
                onChange={(e) => setRescheduleDate(e.target.value)}
              />
            </div>
            {rescheduleTarget?.doctorName && (
              <p className="text-xs text-muted-foreground">
                Врач: <b>{rescheduleTarget.doctorName}</b> ({rescheduleTarget.branchName})
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRescheduleTarget(null)} disabled={rescheduling}>
              Отмена
            </Button>
            <Button onClick={handleRescheduleSubmit} disabled={!rescheduleDate || rescheduling}>
              {rescheduling ? "Переносим…" : "Сохранить перенос"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function TabCard({
  active,
  onClick,
  icon: Icon,
  title,
  subtitle,
  badge,
  badgeTone = "neutral",
}: {
  active: boolean;
  onClick: () => void;
  icon: typeof CalendarClock;
  title: string;
  subtitle: string;
  badge: number | string;
  badgeTone?: "neutral" | "info" | "warning" | "danger" | "success";
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex flex-col justify-between rounded-xl border p-3.5 text-left transition-all hover:bg-muted/40",
        active
          ? "border-primary bg-primary/5 ring-1 ring-primary shadow-sm"
          : "bg-card text-card-foreground shadow-xs",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className={cn(
            "grid size-8 place-items-center rounded-lg",
            active ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
          )}
        >
          <Icon className="size-4" />
        </span>
        <span
          className={cn(
            "rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums",
            badgeTone === "warning" && "bg-amber-500/15 text-amber-800 dark:text-amber-400",
            badgeTone === "danger" && "bg-destructive/15 text-destructive font-bold",
            badgeTone === "info" && "bg-sky-500/15 text-sky-800 dark:text-sky-400",
            badgeTone === "neutral" && "bg-muted text-muted-foreground",
          )}
        >
          {badge}
        </span>
      </div>
      <div className="mt-3">
        <p className="font-semibold text-sm leading-tight text-foreground">{title}</p>
        <p className="mt-0.5 text-xs text-muted-foreground truncate">{subtitle}</p>
      </div>
    </button>
  );
}

function EmptyState({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="grid min-h-56 place-items-center p-8 text-center">
      <div className="max-w-md">
        <div className="mx-auto mb-3 grid size-12 place-items-center rounded-2xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40">
          <CheckCircle2 className="size-6" />
        </div>
        <h3 className="text-base font-semibold text-foreground">{title}</h3>
        <p className="mt-1 text-sm text-muted-foreground">{detail}</p>
      </div>
    </div>
  );
}

