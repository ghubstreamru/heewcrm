import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  CalendarPlus,
  Check,
  CheckCircle2,
  ChevronRight,
  FileText,
  GitMerge,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/auth-context";
import { useAutoRefreshOnFocus } from "@/lib/use-auto-refresh";
import { safeLabel } from "@/lib/domain-labels";
import { cn } from "@/lib/utils";
import {
  ComposeMessageDrawer,
  FollowUpDrawer,
  MergeDuplicatesDrawer,
  StyledSelect,
  TemplatesDrawer,
  WaitlistDrawer,
  type ComposeTarget,
} from "./client-operations-drawers";
import {
  channelLabels,
  cleanDoctorName,
  formatDateRu,
  formatDateTimeRu,
  isToday,
  pluralWithCount,
  relTime,
  spanLabel,
  statusLabels,
  statusToneFor,
  untilLabel,
  type ClientOperationsOverview,
  type ConfirmationIssue,
  type Delivery,
  type DuplicateGroup,
  type FollowUpItem,
  type QueueFilter,
  type StatusTone,
  type WaitlistItem,
} from "./client-operations-types";

export function ClientOperationsPage({ navigate }: { navigate?: (path: string) => void }) {
  const { user } = useAuth();
  const [data, setData] = useState<ClientOperationsOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<QueueFilter>("attention");
  const [searchQuery, setSearchQuery] = useState("");
  const [branchFilter, setBranchFilter] = useState<string>("");

  const [confirmingId, setConfirmingId] = useState<number | null>(null);
  const [acceptingOfferId, setAcceptingOfferId] = useState<string | null>(null);
  const [busyDeliveryId, setBusyDeliveryId] = useState<string | null>(null);
  const [busyFollowUpId, setBusyFollowUpId] = useState<number | null>(null);

  const [composeTarget, setComposeTarget] = useState<ComposeTarget | null>(null);
  const [composeOpen, setComposeOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [waitlistDrawer, setWaitlistDrawer] = useState<{
    open: boolean;
    mode: "create" | "offer";
    item: WaitlistItem | null;
  }>({ open: false, mode: "create", item: null });
  const [followUpDrawer, setFollowUpDrawer] = useState<{
    open: boolean;
    mode: "create" | "schedule";
    item: FollowUpItem | null;
  }>({ open: false, mode: "create", item: null });
  const [mergeGroup, setMergeGroup] = useState<DuplicateGroup | null>(null);

  const permissions = user?.permissions || [];
  const canSendMessages = permissions.includes("communications.send");
  const canManageCommunications = permissions.includes("communications.manage");
  const canConfirmAppointments = permissions.includes("appointments.update");
  const canManageWaitlist = permissions.includes("waitlist.manage");
  const canManageFollowUps = permissions.includes("followups.manage");
  const canMergeClients = permissions.includes("clients.merge");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/client-operations/overview", {
        credentials: "same-origin",
      });
      const body = await response.json();
      if (!response.ok) {
        throw new Error(body.message || body.error || "Не удалось загрузить раздел коммуникаций");
      }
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

  useAutoRefreshOnFocus(() => void load());

  const confirmAppointmentByCall = async (id: number) => {
    setConfirmingId(id);
    try {
      const response = await fetch(`/api/appointments/${id}/confirmation`, {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmationStatus: "confirmed" }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        toast.error(body.error || body.message || "Не удалось подтвердить визит");
        return;
      }
      toast.success("Визит подтверждён по звонку");
      await load();
    } finally {
      setConfirmingId(null);
    }
  };

  const acceptWaitlistOffer = async (offerId: string) => {
    setAcceptingOfferId(offerId);
    try {
      const response = await fetch(`/api/client-operations/waitlist/offers/${offerId}/accept`, {
        method: "POST",
        credentials: "same-origin",
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        toast.error(body.message || body.error || "Не удалось записать по предложению");
        return;
      }
      toast.success("Пациент записан в расписание");
      await load();
    } finally {
      setAcceptingOfferId(null);
    }
  };

  const setFollowUpStatus = async (id: number, status: "contacted" | "cancelled") => {
    setBusyFollowUpId(id);
    try {
      const response = await fetch(`/api/client-operations/follow-ups/${id}/status`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status, reason: "Из раздела «Коммуникации»" }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        toast.error(body.message || "Не удалось обновить план повторного визита");
        return;
      }
      toast.success(status === "contacted" ? "Отмечено: связались с клиентом" : "План отменён");
      await load();
    } finally {
      setBusyFollowUpId(null);
    }
  };

  const updateDelivery = async (delivery: Delivery) => {
    const action = delivery.status === "failed" ? "retry" : "refresh";
    setBusyDeliveryId(delivery.id);
    try {
      const response = await fetch(`/api/client-operations/messages/${delivery.id}/${action}`, {
        method: "POST",
        credentials: "same-origin",
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        toast.error(body.message || body.error || "Не удалось обновить статус доставки");
        return;
      }
      toast.success(
        action === "retry" ? "Сообщение отправлено повторно" : "Статус доставки обновлён",
      );
      await load();
    } finally {
      setBusyDeliveryId(null);
    }
  };

  const branches = data?.reference?.branches || [];
  const doctors = data?.reference?.doctors || [];
  const templates = data?.templates || [];
  const integration = data?.integration;

  const counts = useMemo(() => {
    const deliveries = data?.deliveries || [];
    const waitlist = data?.waitlist || [];
    const followUps = data?.followUps || [];
    const confirmationIssues = data?.confirmationIssues || [];
    const duplicateGroups = data?.duplicateGroups || [];
    const deliveryErrors = deliveries.filter((item) => item.status === "failed").length;
    const activeWaitlist = waitlist.filter((item) => ["active", "offered"].includes(item.status)).length;
    const activeFollowUps = followUps.filter((item) => ["pending", "contacted"].includes(item.status)).length;
    const attention =
      confirmationIssues.length +
      deliveryErrors +
      activeWaitlist +
      activeFollowUps +
      duplicateGroups.length;
    return {
      attention,
      appointments: confirmationIssues.length,
      messages: deliveries.length,
      deliveryErrors,
      waitlist: activeWaitlist,
      followups: activeFollowUps,
      duplicates: duplicateGroups.length,
    };
  }, [data]);

  const daySummary = useMemo(() => {
    const today = (data?.deliveries || []).filter((item) => isToday(item.queuedAt));
    const delivered = today.filter((item) => item.status === "delivered").length;
    return { sent: today.length, delivered };
  }, [data]);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const branchIdNum = branchFilter ? Number(branchFilter) : null;

  const filteredData = useMemo(() => {
    if (!data) return null;
    const matchesText = (fields: Array<string | null | undefined>) => {
      if (!normalizedQuery) return true;
      return fields.some((field) => String(field || "").toLowerCase().includes(normalizedQuery));
    };
    return {
      confirmationIssues: data.confirmationIssues
        .filter((item) => (!branchIdNum || item.branchId === branchIdNum))
        .filter((item) =>
          matchesText([
            item.clientName,
            item.clientPhone,
            item.petName,
            item.doctorName,
            item.branchName,
            item.reason,
          ]),
        )
        .sort((a, b) => a.appointmentAt.localeCompare(b.appointmentAt)),
      deliveries: data.deliveries.filter((item) =>
        matchesText([item.clientName, item.clientPhone, item.recipient, item.petName, item.body, item.error]),
      ),
      waitlist: data.waitlist
        .filter((item) =>
          !branchIdNum || !item.branchIds?.length || item.branchIds.includes(branchIdNum),
        )
        .filter((item) => matchesText([item.clientName, item.clientPhone, item.petName, item.reason])),
      followUps: data.followUps
        .filter((item) => !branchIdNum || !item.preferredBranchId || item.preferredBranchId === branchIdNum)
        .filter((item) => matchesText([item.clientName, item.clientPhone, item.petName, item.reason])),
      duplicateGroups: data.duplicateGroups.filter((item) =>
        matchesText([item.key, ...(item.clients || []).map((c) => c.fullName)]),
      ),
    };
  }, [data, normalizedQuery, branchIdNum]);

  const kpiTabs: Array<{
    id: QueueFilter;
    label: string;
    value: number;
    note: string;
    highlightRisk?: boolean;
  }> = [
    {
      id: "attention",
      label: "Требует внимания",
      value: counts.attention,
      note: counts.attention
        ? pluralWithCount(counts.attention, "действие", "действия", "действий")
        : "очередь разобрана",
    },
    {
      id: "appointments",
      label: "Подтверждения",
      value: counts.appointments,
      note: "предстоящие визиты",
    },
    {
      id: "messages",
      label: "Сообщения",
      value: counts.messages,
      note: counts.deliveryErrors
        ? `${counts.deliveryErrors} с ошибкой`
        : `сегодня: ${daySummary.sent}`,
      highlightRisk: counts.deliveryErrors > 0,
    },
    {
      id: "waitlist",
      label: "Лист ожидания",
      value: counts.waitlist,
      note: "активных запросов",
    },
    {
      id: "followups",
      label: "Повторные визиты",
      value: counts.followups,
      note: "в работе",
    },
    {
      id: "duplicates",
      label: "Дубли клиентов",
      value: counts.duplicates,
      note: "групп по телефону",
      highlightRisk: counts.duplicates > 0,
    },
  ];

  const openCompose = (target: ComposeTarget | null = null) => {
    setComposeTarget(target);
    setComposeOpen(true);
  };

  return (
    <div className="w-full max-w-none space-y-4">
      {/* Row 1: Single-line Header (v3 standard, no eyebrow) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-3">
          <h1
            className="text-[21px] font-semibold tracking-[-0.02em] text-[#111318]"
            style={{ fontFamily: "var(--font-heading)" }}
          >
            Коммуникации
          </h1>
          {integration && (
            <span className="inline-flex items-center gap-1.5 text-[12px] text-[#525866]">
              <span
                className={cn(
                  "size-1.5 rounded-full",
                  integration.active ? "bg-[#0F766E]" : "bg-[#98A2B3]",
                )}
              />
              {integration.active
                ? `${integration.providerLabel}: подключён`
                : "SMS / Email не подключены"}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setTemplatesOpen(true)}
            className="inline-flex h-[34px] items-center gap-1.5 rounded-md border border-[#E4E7EC] bg-white px-3 text-[13px] font-medium text-[#111318] transition-colors hover:bg-[#FAFBFB]"
          >
            <FileText className="size-3.5 text-[#525866]" />
            Шаблоны
            {templates.length > 0 && (
              <span className="tabular-nums text-[#868C98]">{templates.length}</span>
            )}
          </button>

          {canManageCommunications && navigate && (
            <button
              type="button"
              onClick={() => navigate("/settings/integrations")}
              className="inline-flex h-[34px] items-center gap-1.5 rounded-md border border-[#E4E7EC] bg-white px-3 text-[13px] font-medium text-[#111318] transition-colors hover:bg-[#FAFBFB]"
            >
              <Settings className="size-3.5 text-[#525866]" />
              Интеграции
            </button>
          )}

          {canSendMessages && (
            <button
              type="button"
              onClick={() => openCompose(null)}
              className="inline-flex h-[34px] items-center gap-1.5 rounded-md bg-[#111318] px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-[#232732]"
            >
              <Plus className="size-3.5" />
              Написать клиенту
            </button>
          )}
        </div>
      </div>

      {/* Honest calm banner when SMS/Email integration is not configured */}
      {integration && !integration.active && (
        <div className="flex flex-col gap-2 rounded-lg border border-[#E4E7EC] bg-white px-4 py-3 text-[13px] md:flex-row md:items-center md:justify-between">
          <div className="min-w-0 flex-1 text-[#525866]">
            <span className="font-medium text-[#111318]">
              Автоматическая отправка SMS и Email пока не настроена.
            </span>{" "}
            Подтверждение приёмов по звонку, лист ожидания, повторные визиты и объединение дублей работают уже сейчас.
          </div>
          {canManageCommunications && navigate && (
            <button
              type="button"
              onClick={() => navigate("/settings/integrations")}
              className="shrink-0 self-start text-[13px] font-medium text-[#0F766E] hover:underline md:self-center"
            >
              Подключить UniSender
            </button>
          )}
        </div>
      )}

      {/* Unified Full-Width KPI Strip (no separate tile shadows or icon boxes) */}
      <div
        className="grid grid-cols-2 divide-y divide-[#EEF0F3] overflow-hidden rounded-lg border border-[#E4E7EC] bg-white md:grid-cols-3 md:divide-y-0 xl:grid-cols-6 xl:divide-x"
        role="tablist"
        aria-label="Разделы очереди коммуникаций"
      >
        {kpiTabs.map((tab) => {
          const active = filter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setFilter(tab.id)}
              className={cn(
                "relative flex flex-col items-start px-4 py-3.5 text-left transition-colors hover:bg-[#FAFBFB]",
                active && "bg-[#FAFBFB]",
              )}
            >
              <span className="text-[12px] font-medium text-[#525866]">{tab.label}</span>
              <span
                className={cn(
                  "mt-1 text-[22px] font-semibold leading-none tracking-[-0.02em] tabular-nums",
                  tab.highlightRisk ? "text-[#B42318]" : "text-[#111318]",
                )}
                style={{ fontFamily: "var(--font-heading)" }}
              >
                {tab.value}
              </span>
              <span className="mt-1.5 truncate text-[11.5px] text-[#868C98]">{tab.note}</span>
              {active && (
                <span className="absolute inset-x-0 bottom-0 h-[2px] bg-[#111318]" />
              )}
            </button>
          );
        })}
      </div>

      {/* Main Queue Panel (Flat white surface, filter bar + flat rows) */}
      <section className="overflow-hidden rounded-lg border border-[#E4E7EC] bg-white">
        {/* Compact Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#EEF0F3] bg-[#FAFBFB] px-4 py-2.5">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            <div className="relative w-full max-w-[300px]">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[#868C98]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Поиск по клиенту, телефону, питомцу..."
                className="h-8 w-full rounded-md border border-[#E4E7EC] bg-white pl-8 pr-3 text-[12.5px] text-[#111318] placeholder:text-[#868C98] focus:border-[#111318] focus:outline-none"
              />
            </div>

            {branches.length > 1 && (
              <StyledSelect
                ariaLabel="Фильтр по филиалу"
                size="sm"
                value={branchFilter}
                onChange={setBranchFilter}
                className="w-[190px]"
              >
                <option value="">Все филиалы</option>
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </StyledSelect>
            )}

            {(searchQuery || branchFilter) && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setBranchFilter("");
                }}
                className="text-[12px] font-medium text-[#525866] hover:text-[#111318]"
              >
                Сбросить
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {filter === "waitlist" && canManageWaitlist && (
              <button
                type="button"
                onClick={() => setWaitlistDrawer({ open: true, mode: "create", item: null })}
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#111318] px-3 text-[12.5px] font-medium text-white transition-colors hover:bg-[#232732]"
              >
                <Plus className="size-3.5" />
                Добавить в лист ожидания
              </button>
            )}
            {filter === "followups" && canManageFollowUps && (
              <button
                type="button"
                onClick={() => setFollowUpDrawer({ open: true, mode: "create", item: null })}
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#111318] px-3 text-[12.5px] font-medium text-white transition-colors hover:bg-[#232732]"
              >
                <Plus className="size-3.5" />
                Новый план визита
              </button>
            )}
          </div>
        </div>

        {/* Queue Body */}
        {!data && loading ? (
          <EmptyState
            icon={<RefreshCw className="size-6 animate-spin text-[#868C98]" />}
            title="Загружаем очередь коммуникаций..."
          />
        ) : error && !data ? (
          <EmptyState
            icon={<AlertTriangle className="size-6 text-[#B42318]" />}
            title="Не удалось загрузить очередь"
            detail={error}
            action={
              <button
                type="button"
                onClick={() => void load()}
                className="inline-flex h-8 items-center rounded-md border border-[#E4E7EC] bg-white px-3 text-[12.5px] font-medium text-[#111318] hover:bg-[#FAFBFB]"
              >
                Повторить
              </button>
            }
          />
        ) : filteredData ? (
          <QueueBody
            filter={filter}
            data={filteredData}
            daySummary={daySummary}
            navigate={navigate}
            canSendMessages={canSendMessages}
            canConfirmAppointments={canConfirmAppointments}
            canManageWaitlist={canManageWaitlist}
            canManageFollowUps={canManageFollowUps}
            canMergeClients={canMergeClients}
            confirmingId={confirmingId}
            acceptingOfferId={acceptingOfferId}
            busyDeliveryId={busyDeliveryId}
            busyFollowUpId={busyFollowUpId}
            onConfirmByCall={confirmAppointmentByCall}
            onRemindAppointment={(item) => openCompose({ appointment: item })}
            onUpdateDelivery={updateDelivery}
            onOpenWaitlistCreate={() =>
              setWaitlistDrawer({ open: true, mode: "create", item: null })
            }
            onOpenWaitlistOffer={(item) =>
              setWaitlistDrawer({ open: true, mode: "offer", item })
            }
            onAcceptWaitlistOffer={acceptWaitlistOffer}
            onOpenFollowUpCreate={() =>
              setFollowUpDrawer({ open: true, mode: "create", item: null })
            }
            onOpenFollowUpSchedule={(item) =>
              setFollowUpDrawer({ open: true, mode: "schedule", item })
            }
            onSetFollowUpStatus={setFollowUpStatus}
            onOpenMerge={(group) => setMergeGroup(group)}
            onOpenCompose={() => openCompose(null)}
          />
        ) : null}
      </section>

      {/* Slide-Over Drawers */}
      <ComposeMessageDrawer
        open={composeOpen}
        target={composeTarget}
        templates={templates}
        integration={integration}
        navigate={navigate}
        onClose={() => setComposeOpen(false)}
        onSent={load}
      />

      <TemplatesDrawer
        open={templatesOpen}
        templates={templates}
        canManage={canSendMessages}
        onClose={() => setTemplatesOpen(false)}
        onChanged={load}
      />

      <WaitlistDrawer
        open={waitlistDrawer.open}
        mode={waitlistDrawer.mode}
        item={waitlistDrawer.item}
        branches={branches}
        doctors={doctors}
        onClose={() => setWaitlistDrawer((prev) => ({ ...prev, open: false }))}
        onSaved={load}
      />

      <FollowUpDrawer
        open={followUpDrawer.open}
        mode={followUpDrawer.mode}
        item={followUpDrawer.item}
        branches={branches}
        doctors={doctors}
        onClose={() => setFollowUpDrawer((prev) => ({ ...prev, open: false }))}
        onSaved={load}
      />

      <MergeDuplicatesDrawer
        open={Boolean(mergeGroup)}
        group={mergeGroup}
        onClose={() => setMergeGroup(null)}
        onMerged={load}
      />
    </div>
  );
}

/* ─── Queue Content Router ────────────────────────────────────────────────── */

function QueueBody({
  filter,
  data,
  daySummary,
  navigate,
  canSendMessages,
  canConfirmAppointments,
  canManageWaitlist,
  canManageFollowUps,
  canMergeClients,
  confirmingId,
  acceptingOfferId,
  busyDeliveryId,
  busyFollowUpId,
  onConfirmByCall,
  onRemindAppointment,
  onUpdateDelivery,
  onOpenWaitlistCreate,
  onOpenWaitlistOffer,
  onAcceptWaitlistOffer,
  onOpenFollowUpCreate,
  onOpenFollowUpSchedule,
  onSetFollowUpStatus,
  onOpenMerge,
  onOpenCompose,
}: {
  filter: QueueFilter;
  data: {
    confirmationIssues: ConfirmationIssue[];
    deliveries: Delivery[];
    waitlist: WaitlistItem[];
    followUps: FollowUpItem[];
    duplicateGroups: DuplicateGroup[];
  };
  daySummary: { sent: number; delivered: number };
  navigate?: (path: string) => void;
  canSendMessages: boolean;
  canConfirmAppointments: boolean;
  canManageWaitlist: boolean;
  canManageFollowUps: boolean;
  canMergeClients: boolean;
  confirmingId: number | null;
  acceptingOfferId: string | null;
  busyDeliveryId: string | null;
  busyFollowUpId: number | null;
  onConfirmByCall: (id: number) => Promise<void>;
  onRemindAppointment: (item: ConfirmationIssue) => void;
  onUpdateDelivery: (item: Delivery) => Promise<void>;
  onOpenWaitlistCreate: () => void;
  onOpenWaitlistOffer: (item: WaitlistItem) => void;
  onAcceptWaitlistOffer: (offerId: string) => Promise<void>;
  onOpenFollowUpCreate: () => void;
  onOpenFollowUpSchedule: (item: FollowUpItem) => void;
  onSetFollowUpStatus: (id: number, status: "contacted" | "cancelled") => Promise<void>;
  onOpenMerge: (group: DuplicateGroup) => void;
  onOpenCompose: () => void;
}) {
  const failedDeliveries = useMemo(
    () =>
      data.deliveries
        .filter((item) => item.status === "failed")
        .sort((a, b) => a.queuedAt.localeCompare(b.queuedAt)),
    [data.deliveries],
  );
  const activeWaitlist = useMemo(
    () =>
      data.waitlist
        .filter((item) => ["active", "offered"].includes(item.status))
        .sort((a, b) => b.priority - a.priority || a.windowFrom.localeCompare(b.windowFrom)),
    [data.waitlist],
  );
  const activeFollowUps = useMemo(
    () =>
      data.followUps
        .filter((item) => ["pending", "contacted"].includes(item.status))
        .sort((a, b) => a.dueTo.localeCompare(b.dueTo)),
    [data.followUps],
  );

  const renderAppointment = (item: ConfirmationIssue) => (
    <AppointmentRow
      key={item.id}
      item={item}
      navigate={navigate}
      canConfirm={canConfirmAppointments}
      canSend={canSendMessages}
      confirming={confirmingId === item.id}
      onConfirm={onConfirmByCall}
      onRemind={onRemindAppointment}
    />
  );

  const renderDelivery = (item: Delivery) => (
    <DeliveryRow
      key={item.id}
      item={item}
      canAct={canSendMessages}
      busy={busyDeliveryId === item.id}
      onUpdate={onUpdateDelivery}
    />
  );

  const renderWaitlist = (item: WaitlistItem) => (
    <WaitlistRow
      key={item.id}
      item={item}
      canManage={canManageWaitlist}
      accepting={Boolean(item.pendingOfferId && acceptingOfferId === item.pendingOfferId)}
      onOffer={() => onOpenWaitlistOffer(item)}
      onAcceptOffer={onAcceptWaitlistOffer}
    />
  );

  const renderFollowUp = (item: FollowUpItem) => (
    <FollowUpRow
      key={item.id}
      item={item}
      canManage={canManageFollowUps}
      busy={busyFollowUpId === item.id}
      onSchedule={() => onOpenFollowUpSchedule(item)}
      onSetStatus={onSetFollowUpStatus}
    />
  );

  const renderDuplicate = (item: DuplicateGroup) => (
    <DuplicateRow
      key={item.key}
      item={item}
      canMerge={canMergeClients}
      navigate={navigate}
      onOpenMerge={() => onOpenMerge(item)}
    />
  );

  if (filter === "attention") {
    const groups: Array<{ id: string; label: string; items: ReactNode[] }> = [
      { id: "delivery", label: "Ошибки доставки", items: failedDeliveries.map(renderDelivery) },
      {
        id: "appointment",
        label: "Подтверждения предстоящих приёмов",
        items: data.confirmationIssues.map(renderAppointment),
      },
      { id: "waitlist", label: "Лист ожидания", items: activeWaitlist.map(renderWaitlist) },
      { id: "followup", label: "Повторные визиты", items: activeFollowUps.map(renderFollowUp) },
      {
        id: "duplicate",
        label: "Возможные дубли клиентов",
        items: data.duplicateGroups.map(renderDuplicate),
      },
    ].filter((group) => group.items.length > 0);

    if (!groups.length) {
      const summary = daySummary.sent
        ? `Сегодня отправлено ${pluralWithCount(daySummary.sent, "сообщение", "сообщения", "сообщений")}, доставлено ${daySummary.delivered}.`
        : "Сегодня сообщений пока не отправлялось.";
      return (
        <EmptyState
          icon={<CheckCircle2 className="size-7 text-[#0F766E]" />}
          title="Очередь разобрана"
          detail={`Ошибок доставки, неподтверждённых приёмов и просроченных контактов нет. ${summary}`}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              {canSendMessages && (
                <button
                  type="button"
                  onClick={onOpenCompose}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#111318] px-3 text-[12.5px] font-medium text-white hover:bg-[#232732]"
                >
                  <Send className="size-3.5" />
                  Написать клиенту
                </button>
              )}
              {navigate && (
                <button
                  type="button"
                  onClick={() => navigate("/appointments")}
                  className="inline-flex h-8 items-center rounded-md border border-[#E4E7EC] bg-white px-3 text-[12.5px] font-medium text-[#111318] hover:bg-[#FAFBFB]"
                >
                  Перейти в расписание
                </button>
              )}
            </div>
          }
        />
      );
    }

    return (
      <div>
        {groups.map((group, index) => (
          <div key={group.id}>
            <div
              className={cn(
                "flex items-center justify-between bg-[#FAFBFB] px-4 py-2 text-[11.5px] font-medium uppercase tracking-[0.03em] text-[#868C98]",
                index === 0 ? "border-b border-[#EEF0F3]" : "border-y border-[#EEF0F3]",
              )}
            >
              <span>{group.label}</span>
              <span className="tabular-nums text-[#525866]">{group.items.length}</span>
            </div>
            <div className="divide-y divide-[#EEF0F3]">{group.items}</div>
          </div>
        ))}
      </div>
    );
  }

  if (filter === "appointments") {
    return data.confirmationIssues.length ? (
      <div className="divide-y divide-[#EEF0F3]">
        {data.confirmationIssues.map(renderAppointment)}
      </div>
    ) : (
      <EmptyState
        title="Неподтверждённых приёмов нет"
        detail="Все предстоящие записи подтверждены."
        action={
          navigate && (
            <button
              type="button"
              onClick={() => navigate("/appointments")}
              className="inline-flex h-8 items-center rounded-md border border-[#E4E7EC] bg-white px-3 text-[12.5px] font-medium text-[#111318] hover:bg-[#FAFBFB]"
            >
              Открыть расписание
            </button>
          )
        }
      />
    );
  }

  if (filter === "messages") {
    return data.deliveries.length ? (
      <div className="divide-y divide-[#EEF0F3]">{data.deliveries.map(renderDelivery)}</div>
    ) : (
      <EmptyState
        title="Сообщений пока нет"
        detail="Здесь появится журнал отправленных SMS и Email с их статусами доставки."
        action={
          <div className="flex flex-wrap justify-center gap-2">
            {canSendMessages && (
              <button
                type="button"
                onClick={onOpenCompose}
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#111318] px-3 text-[12.5px] font-medium text-white hover:bg-[#232732]"
              >
                <Send className="size-3.5" />
                Отправить первое сообщение
              </button>
            )}
            {navigate && (
              <button
                type="button"
                onClick={() => navigate("/settings/integrations")}
                className="inline-flex h-8 items-center rounded-md border border-[#E4E7EC] bg-white px-3 text-[12.5px] font-medium text-[#111318] hover:bg-[#FAFBFB]"
              >
                Настроить SMS / Email
              </button>
            )}
          </div>
        }
      />
    );
  }

  if (filter === "waitlist") {
    return data.waitlist.length ? (
      <div className="divide-y divide-[#EEF0F3]">{data.waitlist.map(renderWaitlist)}</div>
    ) : (
      <EmptyState
        title="Лист ожидания пуст"
        detail="Добавляйте сюда клиентов, которые ждут освободившегося окна у нужного врача."
        action={
          canManageWaitlist && (
            <button
              type="button"
              onClick={onOpenWaitlistCreate}
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#111318] px-3 text-[12.5px] font-medium text-white hover:bg-[#232732]"
            >
              <Plus className="size-3.5" />
              Добавить в лист ожидания
            </button>
          )
        }
      />
    );
  }

  if (filter === "followups") {
    return data.followUps.length ? (
      <div className="divide-y divide-[#EEF0F3]">{data.followUps.map(renderFollowUp)}</div>
    ) : (
      <EmptyState
        title="Планов повторного визита нет"
        detail="Создайте план, чтобы вовремя напомнить владельцу о повторном осмотре или вакцинации."
        action={
          canManageFollowUps && (
            <button
              type="button"
              onClick={onOpenFollowUpCreate}
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#111318] px-3 text-[12.5px] font-medium text-white hover:bg-[#232732]"
            >
              <Plus className="size-3.5" />
              Новый план визита
            </button>
          )
        }
      />
    );
  }

  return data.duplicateGroups.length ? (
    <div className="divide-y divide-[#EEF0F3]">{data.duplicateGroups.map(renderDuplicate)}</div>
  ) : (
    <EmptyState
      title="Возможных дублей не найдено"
      detail="Повторяющихся номеров телефона среди активных карточек клиентов нет."
    />
  );
}

/* ─── Individual Flat Queue Rows ──────────────────────────────────────────── */

function StatusDot({ tone, label }: { tone: StatusTone; label: string }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-[12px] font-medium">
      <span
        className={cn(
          "size-1.5 rounded-full",
          tone === "positive" && "bg-[#0F766E]",
          tone === "risk" && "bg-[#B42318]",
          tone === "neutral" && "bg-[#98A2B3]",
        )}
      />
      <span
        className={cn(
          tone === "positive" && "text-[#0F766E]",
          tone === "risk" && "text-[#B42318]",
          tone === "neutral" && "text-[#525866]",
        )}
      >
        {label}
      </span>
    </span>
  );
}

function AppointmentRow({
  item,
  navigate,
  canConfirm,
  canSend,
  confirming,
  onConfirm,
  onRemind,
}: {
  item: ConfirmationIssue;
  navigate?: (path: string) => void;
  canConfirm: boolean;
  canSend: boolean;
  confirming: boolean;
  onConfirm: (id: number) => Promise<void>;
  onRemind: (item: ConfirmationIssue) => void;
}) {
  const doctor = cleanDoctorName(item.doctorName);
  const metaParts = [
    formatDateTimeRu(item.appointmentAt),
    untilLabel(item.appointmentAt),
    doctor,
    item.branchName,
    item.reason,
  ].filter(Boolean);

  return (
    <article className="flex flex-col gap-3 px-4 py-3.5 transition-colors hover:bg-[#FAFBFB] lg:flex-row lg:items-center lg:justify-between">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="text-[13.5px] font-medium text-[#111318]">
            {item.clientName} · {item.petName}
          </span>
          {item.clientPhone && (
            <a
              href={`tel:${item.clientPhone}`}
              className="inline-flex items-center gap-1 text-[12.5px] font-medium tabular-nums text-[#0F766E] hover:underline"
            >
              <Phone className="size-3" />
              {item.clientPhone}
            </a>
          )}
          <StatusDot
            tone={item.status === "failed" ? "risk" : "neutral"}
            label={safeLabel(statusLabels, item.status, "Не подтверждено")}
          />
        </div>
        <p className="mt-1 truncate text-[12.5px] tabular-nums text-[#525866]">
          {metaParts.join(" · ")}
        </p>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {canConfirm && (
          <button
            type="button"
            disabled={confirming}
            onClick={() => void onConfirm(item.id)}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#0F766E]/35 bg-white px-2.5 text-[12.5px] font-medium text-[#0F766E] transition-colors hover:bg-[#E6F4F2]/60 disabled:opacity-50"
          >
            <Check className="size-3.5" />
            {confirming ? "Сохраняем..." : "Подтвердить по звонку"}
          </button>
        )}
        {canSend && item.clientId && (
          <button
            type="button"
            onClick={() => onRemind(item)}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#E4E7EC] bg-white px-2.5 text-[12.5px] font-medium text-[#111318] transition-colors hover:bg-[#FAFBFB]"
          >
            <Send className="size-3.5 text-[#525866]" />
            Напомнить
          </button>
        )}
        {navigate && (
          <button
            type="button"
            onClick={() => navigate(`/appointments/${item.id}`)}
            className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-[12.5px] font-medium text-[#525866] transition-colors hover:bg-[#ECEEF2]/60 hover:text-[#111318]"
          >
            Приём
            <ChevronRight className="size-3.5" />
          </button>
        )}
      </div>
    </article>
  );
}

function DeliveryRow({
  item,
  canAct,
  busy,
  onUpdate,
}: {
  item: Delivery;
  canAct: boolean;
  busy: boolean;
  onUpdate: (item: Delivery) => Promise<void>;
}) {
  const price = item.providerPrice
    ? `${item.providerPrice} ${item.providerCurrency || "RUB"}`
    : "";
  const metaParts = [
    safeLabel(channelLabels, item.channel, "Канал"),
    item.recipient,
    formatDateTimeRu(item.queuedAt),
    relTime(item.queuedAt),
    `попыток: ${item.attempts}`,
    price,
  ].filter(Boolean);

  return (
    <article className="flex flex-col gap-3 px-4 py-3.5 transition-colors hover:bg-[#FAFBFB] lg:flex-row lg:items-center lg:justify-between">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="text-[13.5px] font-medium text-[#111318]">
            {item.clientName}
            {item.petName ? ` · ${item.petName}` : ""}
          </span>
          <StatusDot
            tone={statusToneFor(item.status)}
            label={safeLabel(statusLabels, item.status, "Статус")}
          />
        </div>
        <p className="mt-1 truncate text-[12.5px] tabular-nums text-[#525866]">
          {metaParts.join(" · ")}
        </p>
        {item.body && (
          <p className="mt-1 line-clamp-1 text-[12px] text-[#868C98]">{item.body}</p>
        )}
        {item.error && (
          <p className="mt-1 text-[12px] font-medium text-[#B42318]">{item.error}</p>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {canAct && item.status !== "delivered" && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void onUpdate(item)}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#E4E7EC] bg-white px-2.5 text-[12.5px] font-medium text-[#111318] transition-colors hover:bg-[#FAFBFB] disabled:opacity-50"
          >
            {item.status === "failed" ? "Повторить" : "Проверить статус"}
          </button>
        )}
      </div>
    </article>
  );
}

function WaitlistRow({
  item,
  canManage,
  accepting,
  onOffer,
  onAcceptOffer,
}: {
  item: WaitlistItem;
  canManage: boolean;
  accepting: boolean;
  onOffer: () => void;
  onAcceptOffer: (offerId: string) => Promise<void>;
}) {
  const isActive = ["active", "offered"].includes(item.status);
  const windowLabel = `${formatDateRu(item.windowFrom)} — ${formatDateRu(item.windowTo)}`;

  return (
    <article className="flex flex-col gap-3 px-4 py-3.5 transition-colors hover:bg-[#FAFBFB] lg:flex-row lg:items-center lg:justify-between">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="text-[13.5px] font-medium text-[#111318]">
            {item.clientName} · {item.petName}
          </span>
          {item.clientPhone && (
            <a
              href={`tel:${item.clientPhone}`}
              className="inline-flex items-center gap-1 text-[12.5px] font-medium tabular-nums text-[#0F766E] hover:underline"
            >
              <Phone className="size-3" />
              {item.clientPhone}
            </a>
          )}
          <StatusDot
            tone={statusToneFor(item.status)}
            label={safeLabel(statusLabels, item.status, item.status)}
          />
          {item.priority > 0 && (
            <span className="text-[11.5px] font-medium tabular-nums text-[#525866]">
              Приоритет {item.priority}
            </span>
          )}
        </div>
        <p className="mt-1 truncate text-[12.5px] tabular-nums text-[#525866]">
          {item.reason} · окно {windowLabel}
          {item.pendingOfferAt ? ` · предложен слот ${formatDateTimeRu(item.pendingOfferAt)}` : ""}
        </p>
      </div>

      {canManage && isActive && (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {item.pendingOfferId && (
            <button
              type="button"
              disabled={accepting}
              onClick={() => void onAcceptOffer(item.pendingOfferId!)}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#0F766E]/35 bg-white px-2.5 text-[12.5px] font-medium text-[#0F766E] transition-colors hover:bg-[#E6F4F2]/60 disabled:opacity-50"
            >
              <CalendarPlus className="size-3.5" />
              {accepting ? "Записываем..." : "Записать по предложению"}
            </button>
          )}
          <button
            type="button"
            onClick={onOffer}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#E4E7EC] bg-white px-2.5 text-[12.5px] font-medium text-[#111318] transition-colors hover:bg-[#FAFBFB]"
          >
            {item.pendingOfferId ? "Другой слот" : "Предложить слот"}
          </button>
        </div>
      )}
    </article>
  );
}

function FollowUpRow({
  item,
  canManage,
  busy,
  onSchedule,
  onSetStatus,
}: {
  item: FollowUpItem;
  canManage: boolean;
  busy: boolean;
  onSchedule: () => void;
  onSetStatus: (id: number, status: "contacted" | "cancelled") => Promise<void>;
}) {
  const active = ["pending", "contacted"].includes(item.status);
  const diff = new Date(item.dueTo).getTime() - Date.now();
  const overdue = active && diff < 0;
  const dueText = overdue
    ? `просрочено на ${spanLabel(diff)}`
    : `до ${formatDateRu(item.dueTo)}`;

  return (
    <article className="flex flex-col gap-3 px-4 py-3.5 transition-colors hover:bg-[#FAFBFB] lg:flex-row lg:items-center lg:justify-between">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="text-[13.5px] font-medium text-[#111318]">
            {item.clientName} · {item.petName}
          </span>
          {item.clientPhone && (
            <a
              href={`tel:${item.clientPhone}`}
              className="inline-flex items-center gap-1 text-[12.5px] font-medium tabular-nums text-[#0F766E] hover:underline"
            >
              <Phone className="size-3" />
              {item.clientPhone}
            </a>
          )}
          <StatusDot
            tone={overdue ? "risk" : statusToneFor(item.status)}
            label={overdue ? "Просрочено" : safeLabel(statusLabels, item.status, item.status)}
          />
        </div>
        <p className="mt-1 truncate text-[12.5px] tabular-nums text-[#525866]">
          {item.reason} · окно {formatDateRu(item.dueFrom)} — {formatDateRu(item.dueTo)} · {dueText}
        </p>
      </div>

      {canManage && active && (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onSchedule}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#0F766E]/35 bg-white px-2.5 text-[12.5px] font-medium text-[#0F766E] transition-colors hover:bg-[#E6F4F2]/60 disabled:opacity-50"
          >
            <CalendarPlus className="size-3.5" />
            Записать
          </button>
          {item.status === "pending" && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void onSetStatus(item.id, "contacted")}
              className="inline-flex h-8 items-center rounded-md border border-[#E4E7EC] bg-white px-2.5 text-[12.5px] font-medium text-[#111318] transition-colors hover:bg-[#FAFBFB] disabled:opacity-50"
            >
              Связались
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => void onSetStatus(item.id, "cancelled")}
            className="inline-flex h-8 items-center rounded-md px-2 text-[12.5px] font-medium text-[#525866] transition-colors hover:bg-[#ECEEF2]/60 hover:text-[#B42318] disabled:opacity-50"
          >
            Отменить
          </button>
        </div>
      )}
    </article>
  );
}

function DuplicateRow({
  item,
  canMerge,
  navigate,
  onOpenMerge,
}: {
  item: DuplicateGroup;
  canMerge: boolean;
  navigate?: (path: string) => void;
  onOpenMerge: () => void;
}) {
  const names = (item.clients || []).map((c) => c.fullName).join(", ");
  return (
    <article className="flex flex-col gap-3 px-4 py-3.5 transition-colors hover:bg-[#FAFBFB] lg:flex-row lg:items-center lg:justify-between">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="text-[13.5px] font-medium tabular-nums text-[#111318]">{item.key}</span>
          <StatusDot tone="risk" label="Нужна проверка" />
        </div>
        <p className="mt-1 truncate text-[12.5px] text-[#525866]">
          Совпадает телефон у {pluralWithCount(item.count, "карточки", "карточек", "карточек")}
          {names ? `: ${names}` : ""}
        </p>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {canMerge && (item.clients?.length || 0) >= 2 && (
          <button
            type="button"
            onClick={onOpenMerge}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#E4E7EC] bg-white px-2.5 text-[12.5px] font-medium text-[#111318] transition-colors hover:bg-[#FAFBFB]"
          >
            <GitMerge className="size-3.5 text-[#525866]" />
            Сравнить и объединить
          </button>
        )}
        {navigate && (
          <button
            type="button"
            onClick={() => navigate(`/clients?search=${encodeURIComponent(item.key)}`)}
            className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-[12.5px] font-medium text-[#525866] transition-colors hover:bg-[#ECEEF2]/60 hover:text-[#111318]"
          >
            В реестре
            <ChevronRight className="size-3.5" />
          </button>
        )}
      </div>
    </article>
  );
}

function EmptyState({
  icon,
  title,
  detail,
  action,
}: {
  icon?: ReactNode;
  title: string;
  detail?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex min-h-[220px] flex-col items-center justify-center px-6 py-10 text-center">
      {icon && <div className="mb-3">{icon}</div>}
      <p className="text-[14px] font-medium text-[#111318]">{title}</p>
      {detail && <p className="mt-1 max-w-md text-[13px] text-[#525866]">{detail}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
