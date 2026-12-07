import { useCallback, useEffect, useMemo, useState } from "react";
import type { ComponentType } from "react";
import {
  BarChart3,
  CreditCard,
  FileText,
  LayoutDashboard,
  Loader2,
  Plus,
  ReceiptText,
  Search,
  Stethoscope,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/context/auth-context";
import { useAutoRefreshOnFocus } from "@/lib/use-auto-refresh";
import { formatClinicDate, formatClinicDateTime } from "@/lib/clinic-time";
import {
  BillingSelect,
  EmptyState,
  FilterChip,
  KpiStrip,
  Money,
  Pagination,
  Panel,
  StatusDot,
  api,
  cleanPersonName,
  invoiceStatuses,
  methodLabels,
  money,
  operationLabels,
  pluralRu,
  receiptTypeLabels,
  request,
  resolveStatusTone,
  type AdvanceRow,
  type Branch,
  type Invoice,
  type InvoiceDetail,
  type Options,
  type PaymentRow,
  type ReceiptRow,
  type ReportData,
  type Service,
  type Shift,
  type ShiftOperation,
  type ShiftReconciliation,
} from "./billing-shared";
import {
  AdvanceDrawer,
  AdvanceRefundDrawer,
  CloseShiftDrawer,
  InvoiceCreateDrawer,
  InvoiceDetailDrawer,
  OpenShiftDrawer,
  PaymentDrawer,
  ServiceDrawer,
  ShiftDetailDrawer,
} from "./billing-drawers";

type BillingTab =
  | "today"
  | "invoices"
  | "payments"
  | "cash"
  | "services"
  | "reports";

const VALID_TABS = new Set<BillingTab>([
  "today",
  "invoices",
  "payments",
  "cash",
  "services",
  "reports",
]);

const PAYMENT_PAGE_SIZE = 12;
const INVOICE_PAGE_SIZE = 12;
const SERVICE_PAGE_SIZE = 14;
const SHIFT_PAGE_SIZE = 10;

const primaryBtn =
  "inline-flex h-[34px] shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#111318] px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-[#232732] disabled:cursor-not-allowed disabled:opacity-45";
const outlineBtn =
  "inline-flex h-[34px] shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#E4E7EC] bg-white px-3 text-[13px] font-medium text-[#111318] transition-colors hover:bg-[#F9FAFB] disabled:cursor-not-allowed disabled:opacity-45";

function isoDaysAgo(days: number) {
  return new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
}

export function BillingPage() {
  const { user } = useAuth();
  const has = (permission: string) =>
    Boolean(user?.permissions.includes(permission));

  const canViewInvoices = has("billing.invoices.view");
  const canCreateInvoice = has("billing.invoices.create");
  const canEditDraft = has("billing.invoices.edit_draft");
  const canCancelInvoice = has("billing.invoices.cancel");
  const canIssueInvoice = has("billing.invoices.issue");
  const canDiscount = has("billing.invoices.discount");
  const canProcessPayments = has("billing.payments.create");
  const canRefund = has("billing.payments.refund");
  const canViewServices = has("billing.services.view");
  const canManageServices = has("billing.services.manage");
  const canEditServicePrices = has("billing.services.prices");
  const canArchiveService = has("billing.services.archive");
  const canViewCash = has("billing.cash.view");
  const canOpenCash = has("billing.cash.open");
  const canCloseCash = has("billing.cash.close");
  const canResolveDifference = has("billing.cash.resolve_difference");
  const canViewAdvances = has("billing.advances.view");
  const canManageAdvances = has("billing.advances.manage");
  const canDeposit = has("billing.cash.deposit");
  const canWithdraw = has("billing.cash.withdraw");
  const canViewPayments = has("billing.payments.view");
  const canViewReports = has("billing.reports.view");

  const [tab, setTab] = useState<BillingTab>(() => {
    const param = new URLSearchParams(window.location.search).get("tab");
    return param && VALID_TABS.has(param as BillingTab)
      ? (param as BillingTab)
      : "today";
  });

  const [options, setOptions] = useState<Options>({
    branches: [],
    clients: [],
    doctors: [],
    reasons: [],
    resources: [],
    warehouses: [],
  });
  const [services, setServices] = useState<Service[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [report, setReport] = useState<ReportData | null>(null);
  const [receipts, setReceipts] = useState<ReceiptRow[]>([]);
  const [advances, setAdvances] = useState<AdvanceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Filters
  const [invoiceStatus, setInvoiceStatus] = useState("");
  const [invoiceBranch, setInvoiceBranch] = useState("");
  const [invoiceQuery, setInvoiceQuery] = useState("");
  const [invoicePage, setInvoicePage] = useState(1);

  const [payOperation, setPayOperation] = useState("");
  const [payMethod, setPayMethod] = useState("");
  const [payBranch, setPayBranch] = useState("");
  const [payQuery, setPayQuery] = useState("");
  const [payPage, setPayPage] = useState(1);

  const [serviceQuery, setServiceQuery] = useState("");
  const [serviceGroup, setServiceGroup] = useState("");
  const [showArchivedServices, setShowArchivedServices] = useState(false);
  const [servicePage, setServicePage] = useState(1);

  const [shiftPage, setShiftPage] = useState(1);

  // Report filters
  const [reportPreset, setReportPreset] = useState<"7" | "30" | "90" | "custom">("30");
  const [reportFrom, setReportFrom] = useState(() => isoDaysAgo(30));
  const [reportTo, setReportTo] = useState(() => isoDaysAgo(0));
  const [reportBranch, setReportBranch] = useState("");
  const [reportLoading, setReportLoading] = useState(false);

  // Drawers
  const [serviceDrawerOpen, setServiceDrawerOpen] = useState(false);
  const [editingService, setEditingService] = useState<Service | null>(null);
  const [invoiceCreateOpen, setInvoiceCreateOpen] = useState(false);
  const [advanceOpen, setAdvanceOpen] = useState(false);
  const [refundingAdvance, setRefundingAdvance] = useState<AdvanceRow | null>(
    null,
  );
  const [payingInvoice, setPayingInvoice] = useState<Invoice | null>(null);
  const [invoiceDetail, setInvoiceDetail] = useState<InvoiceDetail | null>(null);
  const [openingShiftBranch, setOpeningShiftBranch] = useState<Branch | null>(null);
  const [closingShift, setClosingShift] = useState<Shift | null>(null);
  const [selectedShift, setSelectedShift] = useState<Shift | null>(null);
  const [shiftOperations, setShiftOperations] = useState<ShiftOperation[]>([]);
  const [shiftReconciliation, setShiftReconciliation] =
    useState<ShiftReconciliation | null>(null);

  const loadReport = useCallback(
    async (from: string, to: string, branchId: string) => {
      if (!canViewReports) return null;
      const params = new URLSearchParams({ from, to });
      if (branchId) params.set("branchId", branchId);
      return api<ReportData>(`/api/billing/reports/summary?${params.toString()}`);
    },
    [canViewReports],
  );

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setError("");
      try {
        const [
          opts,
          svc,
          inv,
          shift,
          paymentRows,
          reportData,
          receiptRows,
          advanceRows,
        ] = await Promise.all([
          api<Options>("/api/billing/options"),
          canViewServices
            ? api<{ items: Service[] }>("/api/services?includeArchived=true")
            : Promise.resolve({ items: [] }),
          canViewInvoices
            ? api<{ items: Invoice[] }>("/api/billing/invoices")
            : Promise.resolve({ items: [] }),
          canViewCash
            ? api<{ items: Shift[] }>("/api/billing/cash-shifts")
            : Promise.resolve({ items: [] }),
          canViewPayments
            ? api<{ items: PaymentRow[] }>("/api/billing/payments")
            : Promise.resolve({ items: [] }),
          loadReport(reportFrom, reportTo, reportBranch),
          canViewPayments
            ? api<{ items: ReceiptRow[] }>("/api/billing/fiscal/receipts")
            : Promise.resolve({ items: [] }),
          canViewAdvances
            ? api<{ items: AdvanceRow[] }>("/api/billing/advances")
            : Promise.resolve({ items: [] }),
        ]);
        setOptions(opts);
        setServices(svc.items);
        setInvoices(inv.items);
        setShifts(shift.items);
        setPayments(paymentRows.items);
        setReport(reportData);
        setReceipts(receiptRows.items);
        setAdvances(advanceRows.items);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Не удалось загрузить финансы",
        );
      } finally {
        setLoading(false);
      }
    },
    [
      canViewCash,
      canViewInvoices,
      canViewServices,
      canViewPayments,
      canViewAdvances,
      loadReport,
      reportFrom,
      reportTo,
      reportBranch,
    ],
  );

  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  useAutoRefreshOnFocus(() => {
    load(true).catch(() => {});
  });

  // Refetch report when report filters change
  useEffect(() => {
    if (!canViewReports || loading) return;
    setReportLoading(true);
    loadReport(reportFrom, reportTo, reportBranch)
      .then((data) => {
        if (data) setReport(data);
      })
      .catch((err) => {
        toast.error(
          err instanceof Error ? err.message : "Не удалось обновить отчёт",
        );
      })
      .finally(() => setReportLoading(false));
  }, [canViewReports, loadReport, reportFrom, reportTo, reportBranch, loading]);

  const openInvoice = useCallback(async (id: number) => {
    try {
      const detail = await api<InvoiceDetail>(`/api/billing/invoices/${id}`);
      setInvoiceDetail(detail);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Не удалось открыть счёт");
    }
  }, []);

  // Deep-link invoiceId on cold start
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const idParam = Number(params.get("invoiceId") || params.get("id"));
    if (idParam > 0 && canViewInvoices) {
      openInvoice(idParam).catch(() => {});
    }
  }, [canViewInvoices, openInvoice]);

  const switchTab = (next: BillingTab) => {
    setTab(next);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", next);
    url.searchParams.delete("invoiceId");
    window.history.replaceState({}, "", url.toString());
  };

  // Permission fallback for current tab
  useEffect(() => {
    if (tab === "invoices" && !canViewInvoices)
      setTab(
        canViewPayments
          ? "payments"
          : canViewServices
            ? "services"
            : canViewCash
              ? "cash"
              : "reports",
      );
    else if (tab === "payments" && !canViewPayments)
      setTab(
        canViewInvoices
          ? "invoices"
          : canViewServices
            ? "services"
            : canViewCash
              ? "cash"
              : "reports",
      );
    else if (tab === "services" && !canViewServices)
      setTab(canViewInvoices ? "invoices" : canViewCash ? "cash" : "reports");
    else if (tab === "cash" && !canViewCash)
      setTab(
        canViewInvoices
          ? "invoices"
          : canViewPayments
            ? "payments"
            : canViewServices
              ? "services"
              : "reports",
      );
    else if (tab === "reports" && !canViewReports)
      setTab(
        canViewInvoices
          ? "invoices"
          : canViewPayments
            ? "payments"
            : canViewServices
              ? "services"
              : "cash",
      );
  }, [
    tab,
    canViewInvoices,
    canViewServices,
    canViewCash,
    canViewPayments,
    canViewReports,
  ]);

  const openShiftForBranch = useCallback(
    (branchId: number) =>
      shifts.find((item) => item.branchId === branchId && item.status === "open"),
    [shifts],
  );

  // Derived data
  const attention = useMemo(
    () =>
      invoices.filter((item) =>
        ["open", "partial", "overdue"].includes(item.status),
      ),
    [invoices],
  );
  const activeShifts = useMemo(
    () => shifts.filter((item) => item.status === "open"),
    [shifts],
  );

  const invoiceStatusCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of invoices) {
      if (invoiceBranch && String(item.branchId) !== invoiceBranch) continue;
      counts[item.status] = (counts[item.status] || 0) + 1;
    }
    return counts;
  }, [invoices, invoiceBranch]);

  const filteredInvoices = useMemo(() => {
    const query = invoiceQuery.trim().toLowerCase();
    return invoices.filter((item) => {
      if (invoiceBranch && String(item.branchId) !== invoiceBranch) return false;
      if (invoiceStatus && item.status !== invoiceStatus) return false;
      if (!query) return true;
      return (
        String(item.id) === query ||
        item.clientName.toLowerCase().includes(query) ||
        (item.petName || "").toLowerCase().includes(query) ||
        (item.branchName || "").toLowerCase().includes(query)
      );
    });
  }, [invoices, invoiceBranch, invoiceStatus, invoiceQuery]);

  const invoicePages = Math.max(
    1,
    Math.ceil(filteredInvoices.length / INVOICE_PAGE_SIZE),
  );
  const pagedInvoices = useMemo(
    () =>
      filteredInvoices.slice(
        (invoicePage - 1) * INVOICE_PAGE_SIZE,
        invoicePage * INVOICE_PAGE_SIZE,
      ),
    [filteredInvoices, invoicePage],
  );

  const operationCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of payments) {
      counts[item.operationType] = (counts[item.operationType] || 0) + 1;
    }
    return counts;
  }, [payments]);

  const filteredPayments = useMemo(() => {
    const query = payQuery.trim().toLowerCase();
    return payments.filter((item) => {
      if (payOperation && item.operationType !== payOperation) return false;
      if (payMethod && item.method !== payMethod) return false;
      if (payBranch && item.branchName !== payBranch) return false;
      if (!query) return true;
      return (
        String(item.invoiceId || "") === query ||
        (item.clientName || "").toLowerCase().includes(query) ||
        (item.petName || "").toLowerCase().includes(query) ||
        (item.cashierName || "").toLowerCase().includes(query)
      );
    });
  }, [payments, payOperation, payMethod, payBranch, payQuery]);

  const paymentPages = Math.max(
    1,
    Math.ceil(filteredPayments.length / PAYMENT_PAGE_SIZE),
  );
  const pagedPayments = useMemo(
    () =>
      filteredPayments.slice(
        (payPage - 1) * PAYMENT_PAGE_SIZE,
        payPage * PAYMENT_PAGE_SIZE,
      ),
    [filteredPayments, payPage],
  );

  const serviceGroups = useMemo(() => {
    const set = new Set<string>();
    for (const s of services) {
      if (s.group) set.add(s.group);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "ru"));
  }, [services]);

  const filteredServices = useMemo(() => {
    const query = serviceQuery.trim().toLowerCase();
    return services.filter((item) => {
      if (!showArchivedServices && item.status !== "active") return false;
      if (serviceGroup && item.group !== serviceGroup) return false;
      if (!query) return true;
      return (
        item.name.toLowerCase().includes(query) ||
        (item.group || "").toLowerCase().includes(query) ||
        (item.specialization || "").toLowerCase().includes(query)
      );
    });
  }, [services, showArchivedServices, serviceGroup, serviceQuery]);

  const servicePages = Math.max(
    1,
    Math.ceil(filteredServices.length / SERVICE_PAGE_SIZE),
  );
  const pagedServices = useMemo(
    () =>
      filteredServices.slice(
        (servicePage - 1) * SERVICE_PAGE_SIZE,
        servicePage * SERVICE_PAGE_SIZE,
      ),
    [filteredServices, servicePage],
  );

  const shiftPages = Math.max(1, Math.ceil(shifts.length / SHIFT_PAGE_SIZE));
  const pagedShifts = useMemo(
    () =>
      shifts.slice(
        (shiftPage - 1) * SHIFT_PAGE_SIZE,
        shiftPage * SHIFT_PAGE_SIZE,
      ),
    [shifts, shiftPage],
  );

  useEffect(() => setInvoicePage(1), [invoiceStatus, invoiceBranch, invoiceQuery]);
  useEffect(() => setPayPage(1), [payOperation, payMethod, payBranch, payQuery]);
  useEffect(
    () => setServicePage(1),
    [serviceQuery, serviceGroup, showArchivedServices],
  );

  // Actions
  const handleCreateInvoice = async (payload: {
    branchId: number;
    clientId: number;
    petId: number;
    doctorId: number;
    dueDate: string;
    notes: string;
    items: Array<{
      itemType: string;
      referenceId: number;
      name: string;
      quantity: number;
      unitPrice: number;
    }>;
    issueNow: boolean;
  }) => {
    try {
      const created = await api<{ id: number }>(
        "/api/billing/invoices",
        request("POST", {
          branchId: payload.branchId,
          clientId: payload.clientId,
          petId: payload.petId || undefined,
          doctorId: payload.doctorId || undefined,
          dueDate: payload.dueDate || undefined,
          notes: payload.notes,
          items: payload.items,
        }),
      );
      if (payload.issueNow && canIssueInvoice) {
        const defaultWh = options.warehouses.find(
          (w) => !w.branchId || w.branchId === payload.branchId,
        )?.id;
        await api(
          `/api/billing/invoices/${created.id}/issue`,
          request("POST", { warehouseId: defaultWh || undefined }),
        );
      }
      setInvoiceCreateOpen(false);
      await load(true);
      toast.success(
        payload.issueNow ? `Счёт №${created.id} создан и выставлен` : `Черновик счёта №${created.id} создан`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Ошибка создания счёта");
    }
  };

  const handleUpdateDraftInvoice = async (
    invoiceId: number,
    payload: {
      dueDate: string;
      notes: string;
      items: Array<{
        itemType: string;
        referenceId: number;
        name: string;
        quantity: number;
        unitPrice: number;
      }>;
    },
  ) => {
    try {
      await api(
        `/api/billing/invoices/${invoiceId}`,
        request("PUT", {
          dueDate: payload.dueDate || null,
          notes: payload.notes,
          items: payload.items,
        }),
      );
      await openInvoice(invoiceId);
      await load(true);
      toast.success("Черновик счёта обновлён");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Ошибка редактирования черновика",
      );
    }
  };

  const handleRefundAdvance = async (payload: {
    entryId: string;
    branchId: number;
    method: string;
    amount: number;
    reason: string;
  }) => {
    try {
      const shift = openShiftForBranch(payload.branchId);
      if (payload.method === "cash" && !shift) {
        throw new Error("Для наличного возврата откройте кассовую смену филиала");
      }
      await api(`/api/billing/advances/${payload.entryId}/refund`, {
        ...request("POST", {
          amount: payload.amount,
          reason: payload.reason,
          cashShiftId: shift?.id,
        }),
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID(),
        },
      });
      setRefundingAdvance(null);
      await load(true);
      toast.success("Возврат аванса проведён");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Ошибка возврата аванса");
    }
  };

  const handleIssueInvoice = async (invoiceId: number, warehouseId: string) => {
    try {
      await api(
        `/api/billing/invoices/${invoiceId}/issue`,
        request("POST", { warehouseId: warehouseId || undefined }),
      );
      await openInvoice(invoiceId);
      await load(true);
      toast.success("Счёт выставлен");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Ошибка выставления");
    }
  };

  const handleCancelInvoice = async (invoiceId: number) => {
    try {
      await api(
        `/api/billing/invoices/${invoiceId}/cancel`,
        request("POST", { note: "Отмена из карточки счёта" }),
      );
      setInvoiceDetail(null);
      await load(true);
      toast.success("Счёт отменён");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Ошибка отмены");
    }
  };

  const handleRefundInvoice = async (
    invoiceId: number,
    branchId: number,
    paymentId: number,
    amount: number,
    note: string,
  ) => {
    try {
      await api(`/api/billing/payments/${paymentId}/refunds`, {
        ...request("POST", {
          amount,
          reason: note,
          cashShiftId: openShiftForBranch(branchId)?.id,
        }),
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID(),
        },
      });
      await openInvoice(invoiceId);
      await load(true);
      toast.success("Возврат проведён");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Ошибка возврата");
    }
  };

  const handlePayInvoice = async (
    invoice: Invoice,
    amount: number,
    method: string,
    note: string,
  ) => {
    try {
      if (method === "advance") {
        await api("/api/billing/advances/apply", {
          ...request("POST", { invoiceId: invoice.id, amount }),
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": crypto.randomUUID(),
          },
        });
        setPayingInvoice(null);
        await load(true);
        toast.success("Аванс применён к счёту");
        return;
      }
      const shift = openShiftForBranch(invoice.branchId);
      if (method === "cash" && !shift) {
        throw new Error("Для наличной оплаты откройте кассовую смену филиала");
      }
      await api(`/api/billing/invoices/${invoice.id}/payments`, {
        ...request("POST", { amount, method, note, cashShiftId: shift?.id }),
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID(),
        },
      });
      setPayingInvoice(null);
      await load(true);
      toast.success("Оплата проведена");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Ошибка оплаты");
    }
  };

  const handleReceiveAdvance = async (payload: {
    clientId: number;
    branchId: number;
    amount: number;
    method: string;
    note: string;
  }) => {
    try {
      const shift = openShiftForBranch(payload.branchId);
      if (payload.method === "cash" && !shift) {
        throw new Error("Для наличного аванса откройте кассовую смену филиала");
      }
      await api("/api/billing/advances", {
        ...request("POST", { ...payload, cashShiftId: shift?.id }),
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID(),
        },
      });
      setAdvanceOpen(false);
      await load(true);
      toast.success("Аванс принят и чек сформирован");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Ошибка аванса");
    }
  };

  const handleSaveService = async (
    editingId: number | null,
    payload: {
      name: string;
      group: string;
      basePrice: number;
      durationMinutes: number;
      specialization: string;
      allowedDoctorIds: number[];
      requiredResourceIds: number[];
      appointmentReasonIds: number[];
      branchPrices: Array<{ branchId: number; price: number }>;
    },
  ) => {
    try {
      await api(
        editingId ? `/api/services/${editingId}` : "/api/services",
        request(editingId ? "PUT" : "POST", payload),
      );
      setServiceDrawerOpen(false);
      await load(true);
      toast.success(editingId ? "Услуга обновлена" : "Услуга создана");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Ошибка сохранения услуги");
    }
  };

  const handleArchiveService = async (id: number) => {
    try {
      await api(`/api/services/${id}`, { method: "DELETE" });
      setServiceDrawerOpen(false);
      await load(true);
      toast.success("Услуга перенесена в архив");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Ошибка архивации");
    }
  };

  const handleRestoreService = async (id: number) => {
    try {
      await api(`/api/services/${id}/restore`, { method: "POST" });
      setServiceDrawerOpen(false);
      await load(true);
      toast.success("Услуга восстановлена");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Ошибка восстановления");
    }
  };

  const handleOpenShift = async (branchId: number, openingBalance: number) => {
    try {
      await api(
        "/api/billing/cash-shifts/open",
        request("POST", { branchId, openingBalance }),
      );
      setOpeningShiftBranch(null);
      await load(true);
      toast.success("Кассовая смена открыта");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Ошибка открытия смены");
    }
  };

  const handleCloseShift = async (
    shiftId: number,
    closingBalance: number,
    differenceNote: string,
  ) => {
    try {
      await api(
        `/api/billing/cash-shifts/${shiftId}/close`,
        request("POST", { closingBalance, differenceNote }),
      );
      setClosingShift(null);
      await load(true);
      toast.success("Кассовая смена закрыта");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Ошибка закрытия смены");
    }
  };

  const showShift = async (shift: Shift) => {
    try {
      const [opsData, reconData] = await Promise.all([
        api<{ items: ShiftOperation[] }>(
          `/api/billing/cash-shifts/${shift.id}/operations`,
        ),
        api<ShiftReconciliation>(
          `/api/billing/cash-shifts/${shift.id}/reconciliation`,
        ),
      ]);
      setSelectedShift(shift);
      setShiftOperations(opsData.items);
      setShiftReconciliation(reconData);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Не удалось загрузить смену",
      );
    }
  };

  const handleAdjustCash = async (
    shiftId: number,
    type: "deposit" | "withdraw",
    amount: number,
    note: string,
  ) => {
    try {
      await api(
        `/api/billing/cash-shifts/${shiftId}/adjustments`,
        request("POST", { type, amount, note }),
      );
      await load(true);
      if (selectedShift) {
        const updated = shifts.find((s) => s.id === shiftId) || selectedShift;
        await showShift({
          ...updated,
          operationsTotal:
            updated.operationsTotal + (type === "deposit" ? amount : -amount),
          expectedBalance:
            updated.expectedBalance + (type === "deposit" ? amount : -amount),
        });
      }
      toast.success(type === "deposit" ? "Внесение проведено" : "Изъятие проведено");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Ошибка кассовой операции");
    }
  };

  const segments: Array<{
    id: BillingTab;
    label: string;
    icon: ComponentType<{ className?: string }>;
    visible: boolean;
    count?: number;
  }> = [
    { id: "today", label: "Сегодня", icon: LayoutDashboard, visible: true },
    {
      id: "invoices",
      label: "Счета",
      icon: FileText,
      visible: canViewInvoices,
      count: attention.length,
    },
    {
      id: "payments",
      label: "Оплаты",
      icon: CreditCard,
      visible: canViewPayments,
      count: payments.length,
    },
    {
      id: "cash",
      label: "Касса",
      icon: ReceiptText,
      visible: canViewCash,
      count: activeShifts.length,
    },
    {
      id: "services",
      label: "Услуги",
      icon: Stethoscope,
      visible: canViewServices,
    },
    {
      id: "reports",
      label: "Отчёты",
      icon: BarChart3,
      visible: canViewReports,
    },
  ];

  const applyReportPreset = (preset: "7" | "30" | "90" | "custom") => {
    setReportPreset(preset);
    if (preset !== "custom") {
      setReportFrom(isoDaysAgo(Number(preset)));
      setReportTo(isoDaysAgo(0));
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[360px] items-center justify-center">
        <Loader2 className="size-5 animate-spin text-[#868C98]" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-[12px] border border-[#FECDCA] bg-[#FEF3F2] p-6 text-center">
        <p className="text-[13.5px] font-medium text-[#B42318]">{error}</p>
        <button
          type="button"
          className={cn(outlineBtn, "mt-3")}
          onClick={() => void load()}
        >
          Повторить загрузку
        </button>
      </div>
    );
  }

  const reportMethodsTotal = (report?.methods || []).reduce(
    (sum, m) => sum + Math.max(0, Number(m.amount) || 0),
    0,
  );

  return (
    <div className="w-full max-w-none space-y-4">
      {/* Unified 1-line v3 header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4">
          <h1 className="font-heading text-[21px] leading-tight font-semibold tracking-[-0.025em] text-[#111318]">
            Финансы
          </h1>
          <nav
            aria-label="Разделы финансов"
            className="no-scrollbar flex max-w-full items-center gap-0.5 overflow-x-auto rounded-[10px] bg-[#ECEEF2] p-1"
          >
            {segments
              .filter((s) => s.visible)
              .map((segment) => {
                const active = tab === segment.id;
                return (
                  <button
                    key={segment.id}
                    type="button"
                    onClick={() => switchTab(segment.id)}
                    className={cn(
                      "flex h-7 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[7px] px-2.5 text-[13px] font-medium transition-colors",
                      active
                        ? "bg-white text-[#111318] shadow-[0_1px_2px_rgba(16,24,40,0.06)]"
                        : "text-[#525866] hover:text-[#111318]",
                    )}
                  >
                    <segment.icon className="size-3.5 opacity-75" />
                    {segment.label}
                    {segment.count !== undefined && segment.count > 0 && (
                      <span
                        className={cn(
                          "rounded px-1.5 py-0 text-[11px] font-medium tabular-nums",
                          active
                            ? "bg-[#111318] text-white"
                            : "bg-white/70 text-[#525866]",
                        )}
                      >
                        {segment.count}
                      </span>
                    )}
                  </button>
                );
              })}
          </nav>
        </div>

        <div className="flex items-center gap-2">
          {(tab === "today" || tab === "invoices") && canCreateInvoice && (
            <button
              type="button"
              className={primaryBtn}
              onClick={() => setInvoiceCreateOpen(true)}
            >
              <Plus className="size-4" />
              Новый счёт
            </button>
          )}
          {tab === "payments" && canManageAdvances && (
            <button
              type="button"
              className={primaryBtn}
              onClick={() => setAdvanceOpen(true)}
            >
              <Plus className="size-4" />
              Принять аванс
            </button>
          )}
          {tab === "services" && canManageServices && (
            <button
              type="button"
              className={primaryBtn}
              onClick={() => {
                setEditingService(null);
                setServiceDrawerOpen(true);
              }}
            >
              <Plus className="size-4" />
              Новая услуга
            </button>
          )}
        </div>
      </div>

      {/* TAB: TODAY */}
      {tab === "today" && (
        <div className="space-y-4">
          <KpiStrip
            items={[
              {
                label: "Выручка за 30 дней",
                value: money(report?.summary.revenue || 0),
                sublabel: pluralRu(
                  report?.summary.paidInvoices || 0,
                  "оплаченный счёт",
                  "оплаченных счёта",
                  "оплаченных счетов",
                ),
                tone: "positive",
              },
              {
                label: "Возвраты за 30 дней",
                value: money(report?.summary.refunds || 0),
                sublabel:
                  (report?.summary.refunds || 0) > 0
                    ? `Чистая выручка ${money(report?.summary.netRevenue ?? (report?.summary.revenue || 0) - (report?.summary.refunds || 0))}`
                    : "Возвратов не было",
                tone: (report?.summary.refunds || 0) > 0 ? "risk" : "default",
              },
              {
                label: "Текущая задолженность",
                value: money(report?.summary.debt || 0),
                sublabel: pluralRu(
                  report?.summary.debtInvoices || 0,
                  "открытый счёт",
                  "открытых счёта",
                  "открытых счетов",
                ),
                tone: (report?.summary.debt || 0) > 0 ? "risk" : "default",
              },
              {
                label: "Активные смены",
                value: String(activeShifts.length),
                sublabel: activeShifts.length
                  ? `В кассах ${money(activeShifts.reduce((s, sh) => s + sh.expectedBalance, 0))}`
                  : "Кассовые смены не открыты",
              },
            ]}
          />

          {/* Compact Shift Strip */}
          {canViewCash && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[#E4E7EC] bg-white px-4 py-3">
              <div className="flex flex-wrap items-center gap-2.5 text-[13px]">
                <span className="font-medium text-[#111318]">
                  Кассы на {formatClinicDate(new Date())}
                </span>
                <span className="text-[#E4E7EC]">|</span>
                {activeShifts.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-3">
                    {activeShifts.map((sh) => (
                      <button
                        key={sh.id}
                        type="button"
                        onClick={() => void showShift(sh)}
                        className="inline-flex cursor-pointer items-center gap-1.5 text-[12.5px] text-[#525866] hover:text-[#111318]"
                      >
                        <StatusDot label={sh.branchName} tone="positive" />
                        <Money
                          className="font-medium text-[#111318]"
                          value={sh.expectedBalance}
                        />
                      </button>
                    ))}
                  </div>
                ) : (
                  <span className="text-[#868C98]">
                    Нет открытых кассовых смен
                  </span>
                )}
              </div>
              <button
                type="button"
                className={outlineBtn}
                onClick={() => switchTab("cash")}
              >
                Управление кассами
              </button>
            </div>
          )}

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(340px,0.6fr)]">
            <Panel
              title="Ожидают расчёта"
              icon={FileText}
              count={attention.length}
              action={
                canViewInvoices && (
                  <button
                    type="button"
                    onClick={() => switchTab("invoices")}
                    className="cursor-pointer text-[12.5px] font-medium text-[#0F766E] hover:underline"
                  >
                    Все счета
                  </button>
                )
              }
            >
              {attention.length > 0 ? (
                <table className="w-full border-collapse text-[13px]">
                  <thead>
                    <tr className="border-b border-[#EEF0F3] bg-[#FAFBFB] text-left text-[11.5px] font-medium text-[#868C98]">
                      <th className="px-4 py-2 font-medium">Клиент и счёт</th>
                      <th className="px-4 py-2 font-medium">Статус</th>
                      <th className="px-4 py-2 text-right font-medium">К оплате</th>
                      <th className="px-4 py-2 text-right font-medium">Действие</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF0F3]">
                    {attention.slice(0, 8).map((item) => (
                      <tr
                        key={item.id}
                        onClick={() => void openInvoice(item.id)}
                        className="cursor-pointer transition-colors hover:bg-[#FAFBFB]"
                      >
                        <td className="px-4 py-2.5">
                          <div className="font-medium text-[#111318]">
                            {item.clientName}
                            {item.petName ? ` · ${item.petName}` : ""}
                          </div>
                          <div className="text-[12px] text-[#868C98] tabular-nums">
                            Счёт №{item.id} · {item.branchName} ·{" "}
                            {formatClinicDate(item.invoiceDate)}
                          </div>
                        </td>
                        <td className="px-4 py-2.5">
                          <StatusDot
                            label={invoiceStatuses[item.status] || item.status}
                            tone={resolveStatusTone(item.status)}
                          />
                        </td>
                        <td className="px-4 py-2.5 text-right font-semibold text-[#111318]">
                          <Money value={Math.max(0, item.amount - item.paidAmount)} />
                        </td>
                        <td
                          className="px-4 py-2.5 text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {canProcessPayments ? (
                            <button
                              type="button"
                              onClick={() => setPayingInvoice(item)}
                              className="inline-flex h-7 cursor-pointer items-center rounded-md bg-[#111318] px-2.5 text-[12px] font-medium text-white transition-colors hover:bg-[#232732]"
                            >
                              Оплатить
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void openInvoice(item.id)}
                              className="inline-flex h-7 cursor-pointer items-center rounded-md border border-[#E4E7EC] bg-white px-2.5 text-[12px] font-medium text-[#111318] hover:bg-[#F9FAFB]"
                            >
                              Открыть
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <EmptyState text="Счетов, ожидающих оплаты, нет" />
              )}
            </Panel>

            <Panel
              title="Последние операции"
              icon={CreditCard}
              action={
                canViewPayments && (
                  <button
                    type="button"
                    onClick={() => switchTab("payments")}
                    className="cursor-pointer text-[12.5px] font-medium text-[#0F766E] hover:underline"
                  >
                    Весь журнал
                  </button>
                )
              }
            >
              {payments.length > 0 ? (
                <div className="divide-y divide-[#EEF0F3]">
                  {payments.slice(0, 8).map((item) => (
                    <div
                      key={item.id}
                      onClick={() => {
                        if (item.invoiceId) void openInvoice(item.invoiceId);
                      }}
                      className={cn(
                        "flex items-center justify-between gap-3 px-4 py-2.5 text-[13px]",
                        item.invoiceId && "cursor-pointer hover:bg-[#FAFBFB]",
                      )}
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium text-[#111318]">
                          {item.clientName ||
                            operationLabels[item.operationType] ||
                            item.operationType}
                        </div>
                        <div className="text-[12px] text-[#868C98] tabular-nums">
                          {item.invoiceId
                            ? `Счёт №${item.invoiceId}`
                            : "Авансовый счёт"}{" "}
                          · {methodLabels[item.method] || item.method} ·{" "}
                          {formatClinicDate(item.createdAt)}
                        </div>
                      </div>
                      <Money
                        className={cn(
                          "font-semibold",
                          item.amount < 0 ? "text-[#B42318]" : "text-[#0F766E]",
                        )}
                        value={item.amount}
                      />
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState text="Финансовых операций пока нет" />
              )}
            </Panel>
          </div>
        </div>
      )}

      {/* TAB: INVOICES */}
      {tab === "invoices" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 rounded-[12px] border border-[#E4E7EC] bg-white p-3">
            <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-[#868C98]" />
              <input
                type="text"
                value={invoiceQuery}
                onChange={(e) => setInvoiceQuery(e.target.value)}
                placeholder="Клиент, питомец или № счёта"
                className="h-[34px] w-full rounded-lg border border-[#E4E7EC] bg-white pr-3 pl-8 text-[13px] text-[#111318] placeholder:text-[#868C98] outline-none focus:border-[#111318]"
              />
            </div>
            {options.branches.length > 1 && (
              <BillingSelect
                ariaLabel="Фильтр по филиалу"
                className="w-48"
                value={invoiceBranch}
                onChange={setInvoiceBranch}
                placeholder="Все филиалы"
                options={options.branches.map((b) => ({
                  value: String(b.id),
                  label: b.name,
                }))}
              />
            )}
            <div className="no-scrollbar flex max-w-full items-center gap-1.5 overflow-x-auto">
              {["", "draft", "open", "partial", "overdue", "paid", "cancelled"].map(
                (status) => (
                  <FilterChip
                    key={status || "all"}
                    active={invoiceStatus === status}
                    onClick={() => setInvoiceStatus(status)}
                  >
                    {status
                      ? `${invoiceStatuses[status]}${invoiceStatusCounts[status] ? ` · ${invoiceStatusCounts[status]}` : ""}`
                      : `Все · ${invoices.filter((i) => !invoiceBranch || String(i.branchId) === invoiceBranch).length}`}
                  </FilterChip>
                ),
              )}
            </div>
          </div>

          <Panel
            title="Реестр счетов"
            icon={FileText}
            count={filteredInvoices.length}
          >
            {pagedInvoices.length > 0 ? (
              <table className="w-full border-collapse text-[13px]">
                <thead>
                  <tr className="border-b border-[#EEF0F3] bg-[#FAFBFB] text-left text-[11.5px] font-medium text-[#868C98]">
                    <th className="w-[72px] px-4 py-2.5 font-medium">№</th>
                    <th className="px-4 py-2.5 font-medium">Клиент и питомец</th>
                    <th className="px-4 py-2.5 font-medium">Филиал и дата</th>
                    <th className="w-[120px] px-4 py-2.5 text-right font-medium">
                      Сумма
                    </th>
                    <th className="w-[140px] px-4 py-2.5 text-right font-medium">
                      Оплачено / долг
                    </th>
                    <th className="w-[155px] px-4 py-2.5 font-medium">Статус</th>
                    <th className="w-[120px] px-4 py-2.5 text-right font-medium">
                      Действие
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF0F3]">
                  {pagedInvoices.map((item) => {
                    const remaining = Math.max(0, item.amount - item.paidAmount);
                    const canPay =
                      canProcessPayments &&
                      ["open", "partial", "overdue"].includes(item.status) &&
                      remaining > 0;
                    return (
                      <tr
                        key={item.id}
                        onClick={() => void openInvoice(item.id)}
                        className="cursor-pointer transition-colors hover:bg-[#FAFBFB]"
                      >
                        <td className="px-4 py-3 font-medium text-[#111318] tabular-nums">
                          №{item.id}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-[#111318]">
                            {item.clientName}
                          </div>
                          {item.petName && (
                            <div className="text-[12px] text-[#868C98]">
                              {item.petName}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-[#525866]">
                          <div>{item.branchName}</div>
                          <div className="text-[12px] text-[#868C98] tabular-nums">
                            {formatClinicDate(item.invoiceDate)}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-medium text-[#111318]">
                          <Money value={item.amount} />
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="text-[#0F766E]">
                            <Money value={item.paidAmount} />
                          </div>
                          {remaining > 0 && item.status !== "cancelled" && (
                            <div className="text-[11.5px] text-[#B42318]">
                              долг <Money value={remaining} />
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <StatusDot
                            label={invoiceStatuses[item.status] || item.status}
                            tone={resolveStatusTone(item.status)}
                          />
                        </td>
                        <td
                          className="px-4 py-3 text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {canPay ? (
                            <button
                              type="button"
                              onClick={() => setPayingInvoice(item)}
                              className="inline-flex h-7 cursor-pointer items-center rounded-md bg-[#111318] px-2.5 text-[12px] font-medium text-white transition-colors hover:bg-[#232732]"
                            >
                              Оплатить
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void openInvoice(item.id)}
                              className="inline-flex h-7 cursor-pointer items-center rounded-md border border-[#E4E7EC] bg-white px-2.5 text-[12px] font-medium text-[#525866] hover:bg-[#F9FAFB] hover:text-[#111318]"
                            >
                              Открыть
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <EmptyState
                text={
                  invoiceQuery || invoiceStatus || invoiceBranch
                    ? "По выбранным фильтрам счета не найдены"
                    : "Счетов пока нет"
                }
              />
            )}
            <Pagination
              page={invoicePage}
              pages={invoicePages}
              total={filteredInvoices.length}
              pageSize={INVOICE_PAGE_SIZE}
              onPage={setInvoicePage}
            />
          </Panel>
        </div>
      )}

      {/* TAB: PAYMENTS */}
      {tab === "payments" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 rounded-[12px] border border-[#E4E7EC] bg-white p-3">
            <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-[#868C98]" />
              <input
                type="text"
                value={payQuery}
                onChange={(e) => setPayQuery(e.target.value)}
                placeholder="Клиент, счёт или кассир"
                className="h-[34px] w-full rounded-lg border border-[#E4E7EC] bg-white pr-3 pl-8 text-[13px] text-[#111318] placeholder:text-[#868C98] outline-none focus:border-[#111318]"
              />
            </div>
            {options.branches.length > 1 && (
              <BillingSelect
                ariaLabel="Филиал"
                className="w-44"
                value={payBranch}
                onChange={setPayBranch}
                placeholder="Все филиалы"
                options={options.branches.map((b) => ({
                  value: b.name,
                  label: b.name,
                }))}
              />
            )}
            <BillingSelect
              ariaLabel="Способ оплаты"
              className="w-40"
              value={payMethod}
              onChange={setPayMethod}
              placeholder="Все способы"
              options={Object.entries(methodLabels).map(([value, label]) => ({
                value,
                label,
              }))}
            />
            <div className="no-scrollbar flex max-w-full items-center gap-1.5 overflow-x-auto">
              {["", "payment", "advance", "refund"].map((type) => (
                <FilterChip
                  key={type || "all"}
                  active={payOperation === type}
                  onClick={() => setPayOperation(type)}
                >
                  {type
                    ? `${operationLabels[type]}${operationCounts[type] ? ` · ${operationCounts[type]}` : ""}`
                    : `Все · ${payments.length}`}
                </FilterChip>
              ))}
            </div>
          </div>

          <Panel
            title="Журнал операций"
            icon={CreditCard}
            count={filteredPayments.length}
          >
            {pagedPayments.length > 0 ? (
              <table className="w-full border-collapse text-[13px]">
                <thead>
                  <tr className="border-b border-[#EEF0F3] bg-[#FAFBFB] text-left text-[11.5px] font-medium text-[#868C98]">
                    <th className="w-[155px] px-4 py-2.5 font-medium">
                      Дата и время
                    </th>
                    <th className="px-4 py-2.5 font-medium">
                      Клиент · основание · филиал
                    </th>
                    <th className="w-[130px] px-4 py-2.5 font-medium">
                      Операция
                    </th>
                    <th className="w-[125px] px-4 py-2.5 text-right font-medium">
                      Сумма
                    </th>
                    <th className="w-[175px] px-4 py-2.5 font-medium">
                      Способ · кассир
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF0F3]">
                  {pagedPayments.map((item) => (
                    <tr
                      key={item.id}
                      onClick={() => {
                        if (item.invoiceId) void openInvoice(item.invoiceId);
                      }}
                      className={cn(
                        "transition-colors",
                        item.invoiceId && "cursor-pointer hover:bg-[#FAFBFB]",
                      )}
                    >
                      <td className="px-4 py-3 text-[#525866] tabular-nums">
                        {formatClinicDateTime(item.createdAt)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-[#111318]">
                          {item.clientName || "Клиент не указан"}
                          {item.petName ? ` · ${item.petName}` : ""}
                        </div>
                        <div className="text-[12px] text-[#868C98]">
                          {item.invoiceId
                            ? `Счёт №${item.invoiceId}`
                            : "Авансовый счёт"}{" "}
                          · {item.branchName}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <StatusDot
                          label={
                            operationLabels[item.operationType] ||
                            item.operationType
                          }
                          tone={resolveStatusTone(item.operationType)}
                        />
                      </td>
                      <td
                        className={cn(
                          "px-4 py-3 text-right font-semibold",
                          item.amount < 0 ? "text-[#B42318]" : "text-[#111318]",
                        )}
                      >
                        <Money value={item.amount} />
                      </td>
                      <td className="px-4 py-3">
                        <div className="text-[#111318]">
                          {methodLabels[item.method] || "Другое"}
                        </div>
                        <div className="text-[12px] text-[#868C98]">
                          {cleanPersonName(item.cashierName) || "—"}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <EmptyState text="Операций по выбранным условиям нет" />
            )}
            <Pagination
              page={payPage}
              pages={paymentPages}
              total={filteredPayments.length}
              pageSize={PAYMENT_PAGE_SIZE}
              onPage={setPayPage}
            />
          </Panel>

          <div className="grid gap-4 xl:grid-cols-2">
            {canViewAdvances && (
              <Panel
                title="Авансы клиентов"
                icon={Wallet}
                count={advances.length}
              >
                {advances.length > 0 ? (
                  <div className="divide-y divide-[#EEF0F3]">
                    {advances.map((item) => (
                      <div
                        key={item.clientId}
                        className="flex items-center justify-between gap-3 px-4 py-3 text-[13px]"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium text-[#111318]">
                            {item.clientName}
                          </div>
                          <div className="text-[12px] text-[#868C98] tabular-nums">
                            Обновлён {formatClinicDateTime(item.updatedAt)}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2.5">
                          <Money
                            className="font-semibold text-[#0F766E]"
                            value={item.balance}
                          />
                          {canManageAdvances &&
                            item.balance > 0 &&
                            (item.entries?.length || 0) > 0 && (
                              <button
                                type="button"
                                onClick={() => setRefundingAdvance(item)}
                                className="inline-flex h-7 cursor-pointer items-center rounded-md border border-[#E4E7EC] bg-white px-2.5 text-[12px] font-medium text-[#525866] transition-colors hover:bg-[#F9FAFB] hover:text-[#111318]"
                              >
                                Вернуть
                              </button>
                            )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <EmptyState text="Активных клиентских авансов нет" />
                )}
              </Panel>
            )}

            <Panel
              title="Фискальные чеки"
              icon={ReceiptText}
              count={receipts.length}
            >
              {receipts.length > 0 ? (
                <div className="divide-y divide-[#EEF0F3]">
                  {receipts.slice(0, 10).map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13px]"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium text-[#111318]">
                          {receiptTypeLabels[item.receiptType] || "Чек продажи"}
                        </div>
                        <div className="text-[12px] text-[#868C98] tabular-nums">
                          {item.fiscalNumber} · {item.branchName} ·{" "}
                          {formatClinicDateTime(item.createdAt)}
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <Money
                          className="block font-semibold text-[#111318]"
                          value={item.amount}
                        />
                        <StatusDot
                          label={
                            item.status === "succeeded" ? "Сформирован" : "Ошибка"
                          }
                          tone={item.status === "succeeded" ? "positive" : "risk"}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState text="Фискальных чеков пока нет" />
              )}
            </Panel>
          </div>
        </div>
      )}

      {/* TAB: CASH */}
      {tab === "cash" && (
        <div className="space-y-4">
          <div className="grid gap-3 md:grid-cols-3">
            {options.branches.map((branch) => {
              const shift = openShiftForBranch(branch.id);
              return (
                <div
                  key={branch.id}
                  className="flex flex-col justify-between rounded-[12px] border border-[#E4E7EC] bg-white p-4"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-heading text-[14.5px] font-semibold text-[#111318]">
                        {branch.name}
                      </h3>
                      <StatusDot
                        label={shift ? "Смена открыта" : "Закрыта"}
                        tone={shift ? "positive" : "neutral"}
                      />
                    </div>
                    {shift ? (
                      <div className="mt-3 space-y-1">
                        <div className="font-heading text-[22px] font-semibold text-[#111318] tabular-nums">
                          <Money value={shift.expectedBalance} />
                        </div>
                        <div className="text-[12px] text-[#525866] tabular-nums">
                          Смена №{shift.id} · с {formatClinicDateTime(shift.openedAt)}
                        </div>
                        <div className="text-[12px] text-[#868C98] tabular-nums">
                          Начальный: {money(shift.openingBalance)} · операции:{" "}
                          {money(shift.operationsTotal)}
                        </div>
                      </div>
                    ) : (
                      <p className="mt-3 text-[13px] text-[#868C98]">
                        Кассовая смена филиала не открыта. Откройте смену для
                        приёма наличных оплат.
                      </p>
                    )}
                  </div>
                  <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#EEF0F3] pt-3">
                    {shift ? (
                      <>
                        <button
                          type="button"
                          className={outlineBtn}
                          onClick={() => void showShift(shift)}
                        >
                          Операции
                        </button>
                        {canCloseCash && (
                          <button
                            type="button"
                            className={primaryBtn}
                            onClick={() => setClosingShift(shift)}
                          >
                            Закрыть смену
                          </button>
                        )}
                      </>
                    ) : canOpenCash ? (
                      <button
                        type="button"
                        className={primaryBtn}
                        onClick={() => setOpeningShiftBranch(branch)}
                      >
                        Открыть смену
                      </button>
                    ) : (
                      <span className="text-[12px] text-[#868C98]">
                        Нет прав на открытие смены
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <Panel
            title="История кассовых смен"
            icon={ReceiptText}
            count={shifts.length}
          >
            {pagedShifts.length > 0 ? (
              <table className="w-full border-collapse text-[13px]">
                <thead>
                  <tr className="border-b border-[#EEF0F3] bg-[#FAFBFB] text-left text-[11.5px] font-medium text-[#868C98]">
                    <th className="w-[180px] px-4 py-2.5 font-medium">
                      Смена и филиал
                    </th>
                    <th className="px-4 py-2.5 font-medium">
                      Ответственный и период
                    </th>
                    <th className="w-[120px] px-4 py-2.5 font-medium">Статус</th>
                    <th className="w-[140px] px-4 py-2.5 text-right font-medium">
                      Наличные операции
                    </th>
                    <th className="w-[140px] px-4 py-2.5 text-right font-medium">
                      Остаток
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF0F3]">
                  {pagedShifts.map((shift) => (
                    <tr
                      key={shift.id}
                      onClick={() => void showShift(shift)}
                      className="cursor-pointer transition-colors hover:bg-[#FAFBFB]"
                    >
                      <td className="px-4 py-3 font-medium text-[#111318]">
                        №{shift.id} · {shift.branchName}
                      </td>
                      <td className="px-4 py-3">
                        <div className="text-[#111318]">
                          {cleanPersonName(shift.openedBy) ||
                            "Ответственный не указан"}
                        </div>
                        <div className="text-[12px] text-[#868C98] tabular-nums">
                          {formatClinicDateTime(shift.openedAt)} —{" "}
                          {shift.closedAt
                            ? formatClinicDateTime(shift.closedAt)
                            : "открыта"}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <StatusDot
                          label={shift.status === "open" ? "Открыта" : "Закрыта"}
                          tone={shift.status === "open" ? "positive" : "neutral"}
                        />
                      </td>
                      <td className="px-4 py-3 text-right text-[#525866]">
                        <Money value={shift.operationsTotal} />
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-[#111318]">
                        <Money
                          value={
                            shift.status === "closed" &&
                            shift.closingBalance !== null
                              ? shift.closingBalance
                              : shift.expectedBalance
                          }
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <EmptyState text="Кассовых смен пока нет" />
            )}
            <Pagination
              page={shiftPage}
              pages={shiftPages}
              total={shifts.length}
              pageSize={SHIFT_PAGE_SIZE}
              onPage={setShiftPage}
            />
          </Panel>
        </div>
      )}

      {/* TAB: SERVICES */}
      {tab === "services" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 rounded-[12px] border border-[#E4E7EC] bg-white p-3">
            <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-[#868C98]" />
              <input
                type="text"
                value={serviceQuery}
                onChange={(e) => setServiceQuery(e.target.value)}
                placeholder="Поиск по названию, группе или врачу"
                className="h-[34px] w-full rounded-lg border border-[#E4E7EC] bg-white pr-3 pl-8 text-[13px] text-[#111318] placeholder:text-[#868C98] outline-none focus:border-[#111318]"
              />
            </div>
            {serviceGroups.length > 0 && (
              <BillingSelect
                ariaLabel="Группа услуг"
                className="w-48"
                value={serviceGroup}
                onChange={setServiceGroup}
                placeholder="Все группы"
                options={serviceGroups.map((g) => ({ value: g, label: g }))}
              />
            )}
            {canManageServices && (
              <FilterChip
                active={showArchivedServices}
                onClick={() => setShowArchivedServices((v) => !v)}
              >
                Показать архив
              </FilterChip>
            )}
          </div>

          <Panel
            title="Прайс-лист услуг"
            icon={Stethoscope}
            count={filteredServices.length}
          >
            {pagedServices.length > 0 ? (
              <table className="w-full border-collapse text-[13px]">
                <thead>
                  <tr className="border-b border-[#EEF0F3] bg-[#FAFBFB] text-left text-[11.5px] font-medium text-[#868C98]">
                    <th className="px-4 py-2.5 font-medium">Услуга</th>
                    <th className="w-[180px] px-4 py-2.5 font-medium">
                      Группа и профиль
                    </th>
                    <th className="w-[120px] px-4 py-2.5 text-right font-medium">
                      Базовая цена
                    </th>
                    <th className="w-[115px] px-4 py-2.5 text-right font-medium">
                      Длительность
                    </th>
                    <th className="w-[115px] px-4 py-2.5 font-medium">Статус</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF0F3]">
                  {pagedServices.map((item) => (
                    <tr
                      key={item.id}
                      onClick={() => {
                        if (!canManageServices) return;
                        setEditingService(item);
                        setServiceDrawerOpen(true);
                      }}
                      className={cn(
                        "transition-colors",
                        canManageServices && "cursor-pointer hover:bg-[#FAFBFB]",
                      )}
                    >
                      <td className="px-4 py-3">
                        <div className="font-medium text-[#111318]">
                          {item.name}
                        </div>
                        {item.branchPrices.length > 0 && (
                          <div className="text-[11.5px] text-[#868C98]">
                            Индивидуальные цены для{" "}
                            {pluralRu(
                              item.branchPrices.length,
                              "филиала",
                              "филиалов",
                              "филиалов",
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-[#525866]">
                        <div>{item.group || "Без группы"}</div>
                        {item.specialization && (
                          <div className="text-[12px] text-[#868C98]">
                            {item.specialization}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-[#111318]">
                        <Money value={item.basePrice} />
                      </td>
                      <td className="px-4 py-3 text-right text-[#525866] tabular-nums">
                        {item.durationMinutes} мин
                      </td>
                      <td className="px-4 py-3">
                        <StatusDot
                          label={item.status === "active" ? "Активна" : "Архив"}
                          tone={item.status === "active" ? "positive" : "neutral"}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <EmptyState
                text={
                  serviceQuery || serviceGroup
                    ? "Услуги по выбранным фильтрам не найдены"
                    : "Прайс-лист пока пуст"
                }
              />
            )}
            <Pagination
              page={servicePage}
              pages={servicePages}
              total={filteredServices.length}
              pageSize={SERVICE_PAGE_SIZE}
              onPage={setServicePage}
            />
          </Panel>
        </div>
      )}

      {/* TAB: REPORTS */}
      {tab === "reports" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[#E4E7EC] bg-white p-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ["7", "7 дней"],
                  ["30", "30 дней"],
                  ["90", "90 дней"],
                  ["custom", "Свой период"],
                ] as const
              ).map(([preset, label]) => (
                <FilterChip
                  key={preset}
                  active={reportPreset === preset}
                  onClick={() => applyReportPreset(preset)}
                >
                  {label}
                </FilterChip>
              ))}
              {reportPreset === "custom" && (
                <div className="flex items-center gap-1.5 pl-1">
                  <input
                    type="date"
                    aria-label="Дата начала периода"
                    value={reportFrom}
                    onChange={(e) => setReportFrom(e.target.value)}
                    className="h-8 rounded-lg border border-[#E4E7EC] bg-white px-2.5 text-[12.5px] text-[#111318] tabular-nums outline-none focus:border-[#111318]"
                  />
                  <span className="text-[#868C98]">—</span>
                  <input
                    type="date"
                    aria-label="Дата окончания периода"
                    value={reportTo}
                    onChange={(e) => setReportTo(e.target.value)}
                    className="h-8 rounded-lg border border-[#E4E7EC] bg-white px-2.5 text-[12.5px] text-[#111318] tabular-nums outline-none focus:border-[#111318]"
                  />
                </div>
              )}
            </div>
            <div className="flex items-center gap-2.5">
              {reportLoading && (
                <Loader2 className="size-4 animate-spin text-[#868C98]" />
              )}
              {options.branches.length > 1 && (
                <BillingSelect
                  ariaLabel="Филиал отчёта"
                  className="w-52"
                  value={reportBranch}
                  onChange={setReportBranch}
                  placeholder="Все филиалы"
                  options={options.branches.map((b) => ({
                    value: String(b.id),
                    label: b.name,
                  }))}
                />
              )}
            </div>
          </div>

          {report && (
            <>
              <KpiStrip
                items={[
                  {
                    label: "Поступления за период",
                    value: money(report.summary.revenue),
                    sublabel: pluralRu(
                      report.summary.paidInvoices,
                      "оплаченный счёт",
                      "оплаченных счёта",
                      "оплаченных счетов",
                    ),
                    tone: "positive",
                  },
                  {
                    label: "Чистая выручка",
                    value: money(
                      report.summary.netRevenue ??
                        report.summary.revenue - report.summary.refunds,
                    ),
                    sublabel: `Возвраты: ${money(report.summary.refunds)}`,
                  },
                  {
                    label: "Выставлено за период",
                    value: money(report.summary.billedTotal ?? 0),
                    sublabel: pluralRu(
                      report.summary.billedInvoices ?? 0,
                      "выставленный счёт",
                      "выставленных счёта",
                      "выставленных счетов",
                    ),
                  },
                  {
                    label: "Текущая задолженность",
                    value: money(report.summary.debt),
                    sublabel: pluralRu(
                      report.summary.debtInvoices,
                      "открытый счёт",
                      "открытых счёта",
                      "открытых счетов",
                    ),
                    tone: report.summary.debt > 0 ? "risk" : "default",
                  },
                ]}
              />

              <Panel title="Структура поступлений по способам оплаты" icon={CreditCard}>
                {report.methods.length > 0 ? (
                  <div className="divide-y divide-[#EEF0F3]">
                    {report.methods.map((item) => {
                      const share =
                        reportMethodsTotal > 0
                          ? Math.round(
                              (Math.max(0, item.amount) / reportMethodsTotal) *
                                100,
                            )
                          : 0;
                      return (
                        <div
                          key={item.method}
                          className="grid items-center gap-3 px-4 py-3 sm:grid-cols-[160px_minmax(0,1fr)_140px]"
                        >
                          <span className="text-[13.5px] font-medium text-[#111318]">
                            {methodLabels[item.method] || "Другое"}
                          </span>
                          <div className="flex items-center gap-3">
                            <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#EEF0F3]">
                              <div
                                className="h-full rounded-full bg-[#0F766E] transition-all"
                                style={{ width: `${Math.min(100, share)}%` }}
                              />
                            </div>
                            <span className="w-10 text-right text-[12px] text-[#868C98] tabular-nums">
                              {share}%
                            </span>
                          </div>
                          <Money
                            className="text-right text-[13.5px] font-semibold text-[#111318]"
                            value={item.amount}
                          />
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <EmptyState text="Поступлений за выбранный период нет" />
                )}
              </Panel>
            </>
          )}
        </div>
      )}

      {/* SLIDE-OVER DRAWERS */}
      <InvoiceDetailDrawer
        detail={invoiceDetail}
        options={options}
        services={services}
        canProcessPayments={canProcessPayments}
        canRefund={canRefund}
        canIssueInvoice={canIssueInvoice}
        canCancelInvoice={canCancelInvoice}
        canEditDraft={canEditDraft}
        canDiscount={canDiscount}
        onClose={() => setInvoiceDetail(null)}
        onStartPay={(inv) => setPayingInvoice(inv)}
        onIssue={handleIssueInvoice}
        onCancel={handleCancelInvoice}
        onRefund={handleRefundInvoice}
        onUpdateDraft={handleUpdateDraftInvoice}
      />

      <AdvanceRefundDrawer
        advance={refundingAdvance}
        openShiftForBranch={openShiftForBranch}
        onClose={() => setRefundingAdvance(null)}
        onConfirm={handleRefundAdvance}
      />

      <InvoiceCreateDrawer
        open={invoiceCreateOpen}
        options={options}
        services={services}
        canDiscount={canDiscount}
        canIssueInvoice={canIssueInvoice}
        onClose={() => setInvoiceCreateOpen(false)}
        onSubmit={handleCreateInvoice}
      />

      <PaymentDrawer
        invoice={payingInvoice}
        advances={advances}
        openShiftForBranch={openShiftForBranch}
        onClose={() => setPayingInvoice(null)}
        onPay={handlePayInvoice}
      />

      <AdvanceDrawer
        open={advanceOpen}
        options={options}
        openShiftForBranch={openShiftForBranch}
        onClose={() => setAdvanceOpen(false)}
        onSubmit={handleReceiveAdvance}
      />

      <ServiceDrawer
        open={serviceDrawerOpen}
        editing={editingService}
        options={options}
        canEditServicePrices={canEditServicePrices}
        canArchiveService={canArchiveService}
        onClose={() => setServiceDrawerOpen(false)}
        onSave={handleSaveService}
        onArchive={handleArchiveService}
        onRestore={handleRestoreService}
      />

      <OpenShiftDrawer
        branch={openingShiftBranch}
        onClose={() => setOpeningShiftBranch(null)}
        onConfirm={handleOpenShift}
      />

      <CloseShiftDrawer
        shift={closingShift}
        canResolveDifference={canResolveDifference}
        onClose={() => setClosingShift(null)}
        onConfirm={handleCloseShift}
      />

      <ShiftDetailDrawer
        shift={selectedShift}
        operations={shiftOperations}
        reconciliation={shiftReconciliation}
        canDeposit={canDeposit}
        canWithdraw={canWithdraw}
        onClose={() => {
          setSelectedShift(null);
          setShiftReconciliation(null);
        }}
        onAdjust={handleAdjustCash}
      />
    </div>
  );
}
