import { useCallback, useEffect, useState } from "react";
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Loader2,
  Plus,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  TestTubes,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/auth-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { LabProvidersTab, LabTestsTab } from "./lab-catalog-tabs";
import {
  AcknowledgeDialog,
  LabelReprintDialog,
  ReasonDialog,
  ResultEntryDrawer,
  SampleCollectDialog,
  type SampleFormState,
} from "./lab-modals";
import { LabOrderDetail } from "./lab-order-detail";
import {
  LabStatusDot,
  attachmentPayload,
  dueInfo,
  labDateTime,
  labJson,
  labRequest,
  pluralizeRu,
  printLabel,
  statusLabels,
  type Catalog,
  type LabSummary,
  type LabelData,
  type Order,
  type OrderTest,
  type Report,
  type ResultFlag,
  type Sample,
} from "./lab-shared";

type MainTab = "queue" | "tests" | "providers";
type QueueScope =
  | "active"
  | "pending_verification"
  | "critical"
  | "overdue"
  | "ready"
  | "all"
  | "cancelled";

const PAGE_SIZE = 50;

function isoDateOffset(daysOffset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function KpiCell({
  label,
  value,
  sub,
  danger,
  accent,
  active,
  onClick,
}: {
  label: string;
  value: number;
  sub?: string;
  danger?: boolean;
  accent?: boolean;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex flex-col items-start justify-between px-4 py-3.5 text-left transition-colors hover:bg-[#FAFBFB]",
        active && "bg-[#FAFBFB]",
      )}
    >
      <span className="text-xs font-medium text-[#525866]">{label}</span>
      <div className="mt-1.5 flex items-baseline gap-2">
        <span
          className={cn(
            "font-heading text-2xl font-semibold tracking-[-0.025em] tabular-nums",
            danger ? "text-[#B42318]" : accent ? "text-[#0F766E]" : "text-[#111318]",
          )}
        >
          {value}
        </span>
        {sub ? <span className="text-xs text-[#868C98]">{sub}</span> : null}
      </div>
    </button>
  );
}

function QueueRow({
  item,
  selected,
  onOpen,
}: {
  item: Order;
  selected: boolean;
  onOpen: (id: string) => void;
}) {
  const due = dueInfo(
    item.createdAt,
    item.tests.reduce((max, test) => Math.max(max, test.turnaroundMinutes || 0), 0) || null,
  );
  const showDue =
    due && !["confirmed", "cancelled", "ready"].includes(item.displayStatus);

  return (
    <button
      type="button"
      onClick={() => onOpen(item.id)}
      className={cn(
        "block w-full px-4 py-3.5 text-left transition-colors",
        item.criticalPending
          ? selected
            ? "bg-[#FEF3F2]"
            : "bg-[#FEF3F2]/50 hover:bg-[#FEF3F2]/80"
          : selected
            ? "bg-[#F6F7F8]"
            : "bg-white hover:bg-[#FAFBFB]",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate text-sm font-medium text-[#111318]">
              {item.petName}
            </span>
            <span className="truncate text-xs text-[#868C98]">{item.clientName}</span>
            {item.priority === "urgent" ? (
              <span className="shrink-0 rounded bg-[#FEF3F2] px-1.5 py-0.5 text-[10px] font-medium text-[#B42318]">
                Срочно
              </span>
            ) : null}
          </div>
          <p className="mt-1 line-clamp-1 text-xs text-[#525866]">
            {item.tests.map((test) => test.name).join(", ")}
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[#868C98] tabular-nums">
            <span>{labDateTime(item.createdAt)}</span>
            {item.providerName ? <span>{item.providerName}</span> : null}
            {showDue ? (
              <span
                className={cn(
                  "inline-flex items-center gap-1",
                  due.overdue ? "font-medium text-[#B42318]" : "text-[#868C98]",
                )}
              >
                <Clock className="size-3" />
                {due.label}
              </span>
            ) : null}
          </div>
          {item.criticalPending ? (
            <p className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-[#B42318]">
              <ShieldAlert className="size-3.5" />
              Требуется действие врача
            </p>
          ) : null}
        </div>
        <div className="shrink-0 pt-0.5">
          <LabStatusDot status={item.displayStatus} />
        </div>
      </div>
    </button>
  );
}

export function LaboratoryPage({
  navigate,
  orderId,
}: {
  navigate: (path: string) => void;
  orderId?: string | null;
}) {
  const { user } = useAuth();
  const [mainTab, setMainTab] = useState<MainTab>("queue");
  const [createTestSignal, setCreateTestSignal] = useState(0);
  const [createProviderSignal, setCreateProviderSignal] = useState(0);

  const [orders, setOrders] = useState<Order[]>([]);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [summary, setSummary] = useState<LabSummary>({
    active: 0,
    pendingVerification: 0,
    critical: 0,
    overdue: 0,
    confirmed: 0,
    total: 0,
  });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [extraOrder, setExtraOrder] = useState<Order | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const [scope, setScope] = useState<QueueScope>("active");
  const [query, setQuery] = useState("");
  const [providerFilter, setProviderFilter] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);

  // Operational modals state
  const [sampleOpen, setSampleOpen] = useState(false);
  const [sampleForm, setSampleForm] = useState<SampleFormState>({
    specimenType: "",
    container: "",
    volume: "",
    barcode: "",
    parentSampleId: "",
  });
  const [resultTarget, setResultTarget] = useState<OrderTest | null>(null);
  const [resultValues, setResultValues] = useState<
    Record<string, { value: string; flag: ResultFlag }>
  >({});
  const [conclusion, setConclusion] = useState("");
  const [resultFile, setResultFile] = useState<File | null>(null);
  const [correctionTarget, setCorrectionTarget] = useState<Report | null>(null);
  const [correctionReason, setCorrectionReason] = useState("");
  const [ackTarget, setAckTarget] = useState<Report | null>(null);
  const [ackAction, setAckAction] = useState("contacted_owner");
  const [ackNote, setAckNote] = useState("");
  const [reasonAction, setReasonAction] = useState<
    { kind: "reject"; sample: Sample } | { kind: "cancel" } | null
  >(null);
  const [reason, setReason] = useState("");
  const [labelTarget, setLabelTarget] = useState<Sample | null>(null);
  const [labelReason, setLabelReason] = useState("");

  const can = useCallback(
    (permission: string) => Boolean(user?.permissions.includes(permission)),
    [user?.permissions],
  );
  const canManageCatalog = can("laboratory.catalog.manage");

  const filtersActive =
    Boolean(query.trim()) || providerFilter !== "all" || Boolean(from) || Boolean(to);
  const activeFilterCount =
    (providerFilter !== "all" ? 1 : 0) + (from ? 1 : 0) + (to ? 1 : 0);

  const load = useCallback(async () => {
    try {
      setError("");
      const params = new URLSearchParams({
        scope,
        limit: String(PAGE_SIZE),
        offset: String((page - 1) * PAGE_SIZE),
      });
      if (query.trim()) params.set("query", query.trim());
      if (providerFilter !== "all") params.set("providerId", providerFilter);
      if (from) params.set("from", from);
      if (to) params.set("to", to);

      const [queue, nextCatalog, nextSummary] = await Promise.all([
        labRequest<{ items: Order[]; total: number }>(`/api/laboratory/orders?${params}`),
        labRequest<Catalog>("/api/laboratory/catalog"),
        labRequest<LabSummary>("/api/laboratory/summary"),
      ]);
      setOrders(queue.items);
      setTotal(queue.total);
      setCatalog(nextCatalog);
      setSummary(nextSummary);
      setSelectedId((current) =>
        current && queue.items.some((item) => item.id === current)
          ? current
          : queue.items[0]?.id || null,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось загрузить лабораторию");
    } finally {
      setLoading(false);
    }
  }, [scope, query, providerFilter, from, to, page]);

  useEffect(() => {
    const timer = setTimeout(load, 200);
    return () => clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    if (orderId) {
      setMainTab("queue");
      setSelectedId(orderId);
      setMobileDetailOpen(true);
    }
  }, [orderId]);

  useEffect(() => {
    if (!orderId) {
      setExtraOrder(null);
      return;
    }
    if (orders.some((item) => item.id === orderId)) {
      setExtraOrder(null);
      return;
    }
    if (extraOrder?.id === orderId) return;
    void labRequest<Order>(`/api/laboratory/orders/${orderId}`)
      .then(setExtraOrder)
      .catch(() => setExtraOrder(null));
  }, [orderId, orders, extraOrder]);

  const selected =
    orders.find((item) => item.id === selectedId) ||
    (extraOrder && extraOrder.id === selectedId ? extraOrder : null);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Не удалось выполнить действие");
    } finally {
      setBusy(false);
    }
  };

  const resetFilters = () => {
    setQuery("");
    setProviderFilter("all");
    setFrom("");
    setTo("");
    setPage(1);
  };

  const openOrder = (id: string) => {
    setSelectedId(id);
    setMobileDetailOpen(true);
    navigate(`/laboratory/${id}`);
  };

  const closeDetail = () => {
    setSelectedId(null);
    setMobileDetailOpen(false);
    navigate("/laboratory");
  };

  const collectSample = () =>
    void run(async () => {
      if (!selected) return;
      await labRequest(
        `/api/laboratory/orders/${selected.id}/samples`,
        labJson("POST", {
          ...sampleForm,
          parentSampleId: sampleForm.parentSampleId || null,
        }),
      );
      setSampleOpen(false);
      setSampleForm({
        specimenType: "",
        container: "",
        volume: "",
        barcode: "",
        parentSampleId: "",
      });
      toast.success("Проба зарегистрирована");
    });

  const transitionSample = (sample: Sample, status: string) => {
    if (status === "rejected") {
      setReason("");
      setReasonAction({ kind: "reject", sample });
      return;
    }
    void run(async () => {
      await labRequest(
        `/api/laboratory/samples/${sample.id}/status`,
        labJson("PATCH", { status, location: "Лаборатория" }),
      );
      toast.success(statusLabels[status] || "Статус обновлён");
    });
  };

  const confirmReason = () =>
    void run(async () => {
      if (!reasonAction || !reason.trim()) return;
      if (reasonAction.kind === "reject") {
        await labRequest(
          `/api/laboratory/samples/${reasonAction.sample.id}/status`,
          labJson("PATCH", {
            status: "rejected",
            reason: reason.trim(),
            location: "Лаборатория",
          }),
        );
        toast.success("Проба отклонена; требуется повторный забор");
      } else if (selected) {
        await labRequest(
          `/api/laboratory/orders/${selected.id}/cancel`,
          labJson("POST", { reason: reason.trim() }),
        );
        toast.success("Заявка отменена");
      }
      setReasonAction(null);
      setReason("");
    });

  const openResult = (test: OrderTest) => {
    setResultTarget(test);
    setCorrectionTarget(null);
    setCorrectionReason("");
    setResultValues(
      Object.fromEntries(
        (test.analytes || []).map((item) => [
          item.id,
          { value: "", flag: "normal" as ResultFlag },
        ]),
      ),
    );
    setConclusion("");
    setResultFile(null);
  };

  const openCorrection = (test: OrderTest, report: Report) => {
    setResultTarget(test);
    setCorrectionTarget(report);
    setCorrectionReason("");
    setResultValues(
      Object.fromEntries(
        (test.analytes || []).map((item) => {
          const previous = report.results.find((res) => res.code === item.code);
          return [
            item.id,
            {
              value:
                previous == null
                  ? ""
                  : previous.numericValue != null
                    ? String(previous.numericValue)
                    : previous.textValue,
              flag: (previous?.flag as ResultFlag) || ("normal" as ResultFlag),
            },
          ];
        }),
      ),
    );
    setConclusion(report.conclusion || "");
    setResultFile(null);
  };

  const saveResult = () =>
    void run(async () => {
      if (!resultTarget) return;
      const results = Object.entries(resultValues)
        .filter(([, value]) => value.value.trim())
        .map(([analyteId, value]) => ({
          analyteId,
          value: value.value,
          flag: value.flag,
        }));
      if (correctionTarget) {
        await labRequest(
          `/api/laboratory/reports/${correctionTarget.id}/corrections`,
          labJson("POST", {
            correctionReason: correctionReason.trim(),
            results,
            conclusion,
            attachment: await attachmentPayload(resultFile),
          }),
        );
        setResultTarget(null);
        setCorrectionTarget(null);
        toast.success("Исправленная версия сохранена и ожидает подтверждения");
        return;
      }
      await labRequest(
        `/api/laboratory/order-tests/${resultTarget.id}/reports`,
        labJson("POST", {
          results,
          conclusion,
          attachment: await attachmentPayload(resultFile),
        }),
      );
      setResultTarget(null);
      toast.success("Предварительный результат сохранён");
    });

  const verifyReport = (report: Report) =>
    void run(async () => {
      await labRequest(`/api/laboratory/reports/${report.id}/verify`, labJson("POST", {}));
      toast.success(
        report.critical
          ? "Результат подтверждён; врачу требуется зафиксировать действие"
          : "Результат подтверждён",
      );
    });

  const acknowledgeReport = () =>
    void run(async () => {
      if (!ackTarget) return;
      await labRequest(
        `/api/laboratory/reports/${ackTarget.id}/acknowledge`,
        labJson("POST", { actionCode: ackAction, note: ackNote }),
      );
      setAckTarget(null);
      setAckNote("");
      toast.success("Клиническое ознакомление зафиксировано");
    });

  const printSampleLabel = (sample: Sample, reprintReason = "") => {
    void (async () => {
      try {
        const data = await labRequest<LabelData>(
          `/api/laboratory/samples/${sample.id}/label`,
          labJson("POST", { reason: reprintReason }),
        );
        printLabel(data, { clientName: selected?.clientName, volume: sample.volume });
        setLabelTarget(null);
        setLabelReason("");
        toast.success("Этикетка отправлена на печать");
        await load();
      } catch (e) {
        const err = e as Error & { code?: string };
        if (
          !reprintReason &&
          (err.code === "reprint_reason_required" ||
            err.message.toLowerCase().includes("повторной печати"))
        ) {
          setLabelReason("");
          setLabelTarget(sample);
          return;
        }
        toast.error(err.message || "Не удалось напечатать этикетку");
      }
    })();
  };

  if (loading) {
    return (
      <div className="flex min-h-72 items-center justify-center text-[#868C98]">
        <Loader2 className="size-5 animate-spin" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex min-h-48 flex-col items-center justify-center gap-3 rounded-xl border border-[#FECDCA] bg-white p-6 text-sm text-[#B42318]">
        <p>{error}</p>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void load()}
          className="border-[#E4E7EC] text-[#111318]"
        >
          Повторить
        </Button>
      </div>
    );
  }

  return (
    <div className="w-full space-y-4">
      {/* Row 1: Unified v3 Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4">
          <h1 className="font-heading text-[21px] font-semibold tracking-[-0.02em] text-[#111318]">
            Лаборатория
          </h1>
          <div className="inline-flex rounded-lg bg-[#ECEEF2] p-0.5 text-xs">
            {(
              [
                ["queue", "Очередь"],
                ["tests", "Справочник тестов"],
                ["providers", "Лаборатории"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setMainTab(key)}
                className={cn(
                  "rounded-md px-3 py-1.5 font-medium transition-colors",
                  mainTab === key
                    ? "bg-white text-[#111318]"
                    : "text-[#525866] hover:text-[#111318]",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {mainTab === "tests" && canManageCatalog ? (
            <Button
              size="sm"
              onClick={() => setCreateTestSignal((n) => n + 1)}
              className="h-[34px] bg-[#111318] px-3.5 text-xs font-medium text-white hover:bg-[#232732]"
            >
              <Plus className="size-3.5" />
              Новое исследование
            </Button>
          ) : mainTab === "providers" && canManageCatalog ? (
            <Button
              size="sm"
              onClick={() => setCreateProviderSignal((n) => n + 1)}
              className="h-[34px] bg-[#111318] px-3.5 text-xs font-medium text-white hover:bg-[#232732]"
            >
              <Plus className="size-3.5" />
              Новая лаборатория
            </Button>
          ) : (
            <Button
              size="sm"
              onClick={() => navigate("/appointments")}
              className="h-[34px] bg-[#111318] px-3.5 text-xs font-medium text-white hover:bg-[#232732]"
            >
              <Calendar className="size-3.5" />
              К расписанию приёмов
            </Button>
          )}
        </div>
      </div>

      {mainTab === "tests" ? (
        <LabTestsTab
          catalog={catalog}
          canManage={canManageCatalog}
          busy={busy}
          run={run}
          createSignal={createTestSignal}
        />
      ) : mainTab === "providers" ? (
        <LabProvidersTab
          catalog={catalog}
          canManage={canManageCatalog}
          busy={busy}
          run={run}
          createSignal={createProviderSignal}
        />
      ) : (
        <>
          {/* KPI Strip */}
          <div className="grid grid-cols-2 divide-y divide-[#EEF0F3] overflow-hidden rounded-xl border border-[#E4E7EC] bg-white sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
            <KpiCell
              label="В работе"
              value={summary.active}
              sub="текущая очередь"
              active={scope === "active"}
              onClick={() => {
                setScope("active");
                setPage(1);
              }}
            />
            <KpiCell
              label="На проверке"
              value={summary.pendingVerification}
              sub="ждут подтверждения"
              accent={summary.pendingVerification > 0}
              active={scope === "pending_verification"}
              onClick={() => {
                setScope("pending_verification");
                setPage(1);
              }}
            />
            <KpiCell
              label="Критические"
              value={summary.critical}
              sub="реакция врача"
              danger={summary.critical > 0}
              active={scope === "critical"}
              onClick={() => {
                setScope("critical");
                setPage(1);
              }}
            />
            <KpiCell
              label="Просрочено"
              value={summary.overdue}
              sub="превышен срок"
              danger={summary.overdue > 0}
              active={scope === "overdue"}
              onClick={() => {
                setScope("overdue");
                setPage(1);
              }}
            />
          </div>

          {/* Filter Bar */}
          <div className="space-y-3 rounded-xl border border-[#E4E7EC] bg-white p-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="no-scrollbar inline-flex max-w-full overflow-x-auto rounded-lg bg-[#ECEEF2] p-0.5 text-xs">
                {(
                  [
                    ["active", "В работе"],
                    ["pending_verification", "На проверке"],
                    [
                      "critical",
                      summary.critical > 0
                        ? `Критические · ${summary.critical}`
                        : "Критические",
                    ],
                    ["ready", "Готовые"],
                    ["all", "Все"],
                    ["cancelled", "Отменённые"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setScope(key);
                      setPage(1);
                    }}
                    className={cn(
                      "whitespace-nowrap rounded-md px-2.5 py-1.5 font-medium transition-colors",
                      scope === key
                        ? "bg-white text-[#111318]"
                        : "text-[#525866] hover:text-[#111318]",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="relative min-w-52 flex-1">
                <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-[#868C98]" />
                <Input
                  className="h-9 border-[#E4E7EC] pl-9 text-xs"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Штрих-код, питомец, владелец, исследование"
                />
              </div>

              <Button
                variant="outline"
                size="sm"
                onClick={() => setFiltersOpen((v) => !v)}
                className={cn(
                  "h-9 border-[#E4E7EC] px-3 text-xs text-[#111318]",
                  (filtersOpen || activeFilterCount > 0) && "bg-[#FAFBFB]",
                )}
              >
                <SlidersHorizontal className="size-3.5" />
                Фильтры
                {activeFilterCount > 0 ? (
                  <span className="ml-1 rounded-full bg-[#111318] px-1.5 py-0.5 text-[10px] font-semibold text-white tabular-nums">
                    {activeFilterCount}
                  </span>
                ) : null}
              </Button>
            </div>

            {filtersOpen ? (
              <div className="flex flex-wrap items-end gap-3 border-t border-[#EEF0F3] pt-3">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#868C98]">
                    Лаборатория
                  </label>
                  <Select
                    value={providerFilter}
                    onValueChange={(value) => {
                      if (value) {
                        setProviderFilter(value);
                        setPage(1);
                      }
                    }}
                  >
                    <SelectTrigger className="h-9 w-52 text-xs">
                      <SelectValue>
                        {providerFilter === "all"
                          ? "Все лаборатории"
                          : catalog?.providers.find((item) => item.id === providerFilter)
                              ?.name || "Все лаборатории"}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Все лаборатории</SelectItem>
                      {(catalog?.providers || [])
                        .filter((item) => item.status === "active")
                        .map((item) => (
                          <SelectItem key={item.id} value={item.id}>
                            {item.name}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#868C98]">
                    С даты
                  </label>
                  <Input
                    type="date"
                    className="h-9 w-40 border-[#E4E7EC] text-xs tabular-nums"
                    value={from}
                    max={to || undefined}
                    onChange={(e) => {
                      setFrom(e.target.value);
                      setPage(1);
                    }}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#868C98]">
                    По дату
                  </label>
                  <Input
                    type="date"
                    className="h-9 w-40 border-[#E4E7EC] text-xs tabular-nums"
                    value={to}
                    min={from || undefined}
                    onChange={(e) => {
                      setTo(e.target.value);
                      setPage(1);
                    }}
                  />
                </div>

                <div className="flex items-center gap-1.5 pb-0.5">
                  {(
                    [
                      ["Сегодня", 0],
                      ["7 дней", -6],
                      ["30 дней", -29],
                    ] as const
                  ).map(([label, offset]) => (
                    <button
                      key={label}
                      type="button"
                      onClick={() => {
                        setFrom(isoDateOffset(offset));
                        setTo(isoDateOffset(0));
                        setPage(1);
                      }}
                      className="h-8 rounded-md border border-[#E4E7EC] bg-[#FAFBFB] px-2.5 text-xs text-[#525866] hover:bg-[#ECEEF2] hover:text-[#111318]"
                    >
                      {label}
                    </button>
                  ))}
                  {filtersActive ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={resetFilters}
                      className="h-8 px-2.5 text-xs text-[#525866] hover:text-[#111318]"
                    >
                      <X className="size-3.5" />
                      Сбросить
                    </Button>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>

          {/* Empty state vs Split Workspace */}
          {total === 0 ? (
            <div className="flex min-h-64 flex-col items-center justify-center rounded-xl border border-[#E4E7EC] bg-white px-6 py-10 text-center">
              <TestTubes className="size-8 text-[#868C98]" />
              <p className="mt-3 font-heading text-base font-semibold text-[#111318]">
                {filtersActive
                  ? "По заданным фильтрам заявок нет"
                  : !catalog?.tests.length
                    ? "Справочник исследований ещё не настроен"
                    : scope === "active"
                      ? "Активных заявок сейчас нет"
                      : "Заявок в этой выборке нет"}
              </p>
              <p className="mt-1 max-w-md text-xs text-[#525866]">
                {filtersActive
                  ? "Измените условия поиска или сбросьте фильтры."
                  : !catalog?.tests.length
                    ? "Сначала добавьте исследования в справочник, после чего врачи смогут назначать их во время приёма."
                    : "Врач назначает исследования из карточки активного приёма. Все назначенные заявки автоматически появляются здесь."}
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {filtersActive ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={resetFilters}
                    className="h-9 border-[#E4E7EC] text-xs text-[#111318]"
                  >
                    Сбросить фильтры
                  </Button>
                ) : !catalog?.tests.length && canManageCatalog ? (
                  <Button
                    size="sm"
                    onClick={() => setMainTab("tests")}
                    className="h-9 bg-[#111318] px-3.5 text-xs text-white hover:bg-[#232732]"
                  >
                    Перейти в справочник тестов
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => navigate("/appointments")}
                    className="h-9 border-[#E4E7EC] text-xs text-[#111318]"
                  >
                    Открыть расписание приёмов
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_540px]">
              {/* Left: Queue list */}
              <div className="min-w-0">
                <div className="overflow-hidden rounded-xl border border-[#E4E7EC] bg-white">
                  <div className="flex items-center justify-between border-b border-[#EEF0F3] bg-[#FAFBFB] px-4 py-2.5">
                    <span className="text-xs font-semibold text-[#111318]">
                      Очередь заявок
                    </span>
                    <span className="text-xs text-[#868C98] tabular-nums">
                      {pluralizeRu(total, ["заявка", "заявки", "заявок"])}
                    </span>
                  </div>
                  <div className="divide-y divide-[#EEF0F3]">
                    {orders.map((item) => (
                      <QueueRow
                        key={item.id}
                        item={item}
                        selected={selectedId === item.id}
                        onOpen={openOrder}
                      />
                    ))}
                  </div>
                  {total > PAGE_SIZE ? (
                    <div className="flex items-center justify-between border-t border-[#EEF0F3] bg-[#FAFBFB] px-4 py-2.5">
                      <p className="text-xs text-[#868C98] tabular-nums">
                        Показано {(page - 1) * PAGE_SIZE + 1}–
                        {Math.min(page * PAGE_SIZE, total)} из {total}
                      </p>
                      <div className="flex gap-1.5">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={page === 1}
                          onClick={() => setPage((v) => Math.max(1, v - 1))}
                          className="h-7 border-[#E4E7EC] px-2.5 text-xs text-[#111318]"
                        >
                          <ChevronLeft className="size-3.5" />
                          Назад
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={page * PAGE_SIZE >= total}
                          onClick={() => setPage((v) => v + 1)}
                          className="h-7 border-[#E4E7EC] px-2.5 text-xs text-[#111318]"
                        >
                          Дальше
                          <ChevronRight className="size-3.5" />
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>

              {/* Right: Spacious 540px Sticky Inspector */}
              {selected ? (
                <div
                  className={cn(
                    "fixed inset-0 z-50 overflow-hidden bg-white xl:sticky xl:top-4 xl:z-0 xl:max-h-[calc(100vh-5.5rem)] xl:rounded-xl xl:border xl:border-[#E4E7EC]",
                    !mobileDetailOpen && "hidden xl:block",
                  )}
                  aria-label="Карточка лабораторной заявки"
                >
                  <LabOrderDetail
                    order={selected}
                    can={can}
                    busy={busy}
                    navigate={navigate}
                    onClose={closeDetail}
                    onCancel={() => {
                      setReason("");
                      setReasonAction({ kind: "cancel" });
                    }}
                    onCollect={() => {
                      const first = selected.tests[0];
                      setSampleForm({
                        specimenType: first?.specimenType || "",
                        container: first?.container || "",
                        volume: "",
                        barcode: "",
                        parentSampleId:
                          selected.samples.find((item) => item.status === "rejected")
                            ?.id || "",
                      });
                      setSampleOpen(true);
                    }}
                    onTransition={transitionSample}
                    onResult={openResult}
                    onCorrection={openCorrection}
                    onVerify={verifyReport}
                    onAck={setAckTarget}
                    onLabel={printSampleLabel}
                  />
                </div>
              ) : null}
            </div>
          )}
        </>
      )}

      {/* Operational Modals & Drawers */}
      <SampleCollectDialog
        open={sampleOpen}
        onOpenChange={setSampleOpen}
        form={sampleForm}
        onChange={setSampleForm}
        busy={busy}
        onSubmit={collectSample}
      />

      <ResultEntryDrawer
        test={resultTarget}
        correctionTarget={correctionTarget}
        values={resultValues}
        onValuesChange={setResultValues}
        conclusion={conclusion}
        onConclusionChange={setConclusion}
        correctionReason={correctionReason}
        onCorrectionReasonChange={setCorrectionReason}
        onFileChange={setResultFile}
        busy={busy}
        onClose={() => {
          setResultTarget(null);
          setCorrectionTarget(null);
        }}
        onSave={saveResult}
      />

      <AcknowledgeDialog
        open={Boolean(ackTarget)}
        onOpenChange={(open) => !open && setAckTarget(null)}
        action={ackAction}
        onActionChange={setAckAction}
        note={ackNote}
        onNoteChange={setAckNote}
        busy={busy}
        onSubmit={acknowledgeReport}
      />

      <ReasonDialog
        action={reasonAction}
        reason={reason}
        onReasonChange={setReason}
        busy={busy}
        onClose={() => {
          setReasonAction(null);
          setReason("");
        }}
        onConfirm={confirmReason}
      />

      <LabelReprintDialog
        sample={labelTarget}
        reason={labelReason}
        onReasonChange={setLabelReason}
        busy={busy}
        onClose={() => {
          setLabelTarget(null);
          setLabelReason("");
        }}
        onPrint={() => labelTarget && printSampleLabel(labelTarget, labelReason.trim())}
      />
    </div>
  );
}
