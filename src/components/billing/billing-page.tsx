import { useCallback, useEffect, useMemo, useState } from "react";
import type { ComponentType, ReactNode } from "react";
import {
  BarChart3,
  CreditCard,
  FileText,
  LayoutDashboard,
  Loader2,
  Plus,
  ReceiptText,
  RefreshCw,
  Stethoscope,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ExpensesTab } from "./expenses-tab";
import { useAuth } from "@/context/auth-context";
import { formatClinicDate, formatClinicDateTime } from "@/lib/clinic-time";

interface Branch {
  id: number;
  name: string;
}
interface Pet {
  id: number;
  alias: string;
}
interface Client {
  id: number;
  fullName: string;
  pets: Pet[];
}
interface Options {
  branches: Branch[];
  clients: Client[];
  doctors: Array<{ id: number; name: string }>;
  reasons: Array<{ id: number; name: string }>;
  resources: Array<{ id: number; name: string }>;
  warehouses: Array<{ id: string; name: string; branchId: number | null }>;
}
interface Service {
  id: number;
  name: string;
  group: string;
  basePrice: number;
  durationMinutes: number;
  specialization: string;
  status: string;
  branchPrices: Array<{ branchId: number; price: number }>;
  allowedDoctorIds: number[];
  requiredResourceIds: number[];
  appointmentReasonIds: number[];
}
interface Invoice {
  id: number;
  branchId: number;
  branchName: string;
  clientId: number;
  clientName: string;
  petName: string;
  invoiceDate: string;
  status: string;
  amount: number;
  paidAmount: number;
}
interface Shift {
  id: number;
  branchId: number;
  status: string;
  openingBalance: number;
  closingBalance: number | null;
  openedAt: string;
  closedAt: string | null;
  branchName: string;
  openedBy: string;
  closedBy: string;
  operationsTotal: number;
  expectedBalance: number;
}
interface InvoiceDetail {
  invoice: {
    id: number;
    branchId: number;
    status: string;
    amount: number;
    paid_amount: number;
    notes: string;
  };
  items: Array<{
    id: number;
    itemType: string;
    name: string;
    quantity: number;
    unitPrice: number;
    total: number;
  }>;
  operations: Array<{
    id: number;
    paymentId: number | null;
    operationType: string;
    amount: number;
    method: string;
    note: string;
    createdAt: string;
    refundableAmount: number;
  }>;
  inventoryConsumption: {
    items: Array<{
      id: string;
      status: "posted" | "reversed";
      totalRevenue: number;
      totalCost: number;
      totalMargin: number;
      warehouseName: string;
      createdAt: string;
      reversedAt: string | null;
    }>;
    totalRevenue: number;
    totalCost: number;
    totalMargin: number;
  } | null;
}
interface PaymentRow {
  id: number;
  invoiceId: number;
  operationType: string;
  amount: number;
  method: string;
  createdAt: string;
  branchName: string;
  clientName: string;
  petName: string;
  cashierName: string;
}
interface ReportData {
  summary: {
    revenue: number;
    refunds: number;
    paidInvoices: number;
    debt: number;
    debtInvoices: number;
  };
  methods: Array<{ method: string; amount: number }>;
}
interface ReceiptRow {
  id: string;
  invoiceId: number | null;
  receiptType: string;
  status: string;
  fiscalNumber: string;
  amount: number;
  paymentMethod: string;
  createdAt: string;
  branchName: string;
}
interface AdvanceRow {
  clientId: number;
  clientName: string;
  balance: number;
  updatedAt: string;
}
interface ShiftOperation {
  id: number;
  invoiceId: number;
  operationType: string;
  amount: number;
  method: string;
  createdAt: string;
}

const money = (v: number) =>
  new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency: "RUB",
    maximumFractionDigits: 2,
  }).format(v || 0);
const invoiceStatuses: Record<string, string> = {
  draft: "Черновик",
  open: "Выставлен",
  partial: "Частично оплачен",
  paid: "Оплачен",
  overdue: "Просрочен",
  cancelled: "Отменён",
};
const operationLabels: Record<string, string> = {
  payment: "Оплата",
  advance: "Аванс",
  refund: "Возврат",
  cancellation: "Отмена",
  adjustment: "Корректировка",
};
const methodLabels: Record<string, string> = {
  cash: "Наличные",
  card: "Карта",
  sbp: "СБП",
  bank: "Банк",
  advance: "Аванс",
  other: "Другое",
};
const invoiceTone: Record<string, string> = {
  draft: "border-zinc-200 bg-zinc-100 text-zinc-600",
  open: "border-sky-200 bg-sky-50 text-sky-700",
  partial: "border-amber-200 bg-amber-50 text-amber-700",
  paid: "border-emerald-200 bg-emerald-50 text-emerald-700",
  overdue: "border-red-200 bg-red-50 text-red-700",
  cancelled: "border-zinc-200 bg-zinc-100 text-zinc-500",
};
const operationTone: Record<string, string> = {
  payment: "border-emerald-200 bg-emerald-50 text-emerald-700",
  advance: "border-sky-200 bg-sky-50 text-sky-700",
  refund: "border-red-200 bg-red-50 text-red-700",
  cancellation: "border-zinc-200 bg-zinc-100 text-zinc-600",
  adjustment: "border-violet-200 bg-violet-50 text-violet-700",
};
const PAYMENT_PAGE_SIZE = 12;
const INVOICE_PAGE_SIZE = 12;
const SERVICE_PAGE_SIZE = 12;
const SHIFT_PAGE_SIZE = 10;

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", ...options });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Ошибка запроса");
  return data;
}
const request = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export function BillingPage() {
  const { user } = useAuth();
  const has = (permission: string) =>
    Boolean(user?.permissions.includes(permission));
  const canViewInvoices = has("billing.invoices.view"),
    canCreateInvoice = has("billing.invoices.create"),
    canCancelInvoice = has("billing.invoices.cancel"),
    canIssueInvoice = has("billing.invoices.issue");
  const canDiscount = has("billing.invoices.discount");
  const canProcessPayments = has("billing.payments.create"),
    canRefund = has("billing.payments.refund");
  const canViewServices = has("billing.services.view"),
    canManageServices = has("billing.services.manage"),
    canEditServicePrices = has("billing.services.prices");
  const canViewCash = has("billing.cash.view"),
    canOpenCash = has("billing.cash.open"),
    canCloseCash = has("billing.cash.close");
  const canResolveDifference = has("billing.cash.resolve_difference");
  const canViewAdvances = has("billing.advances.view"),
    canManageAdvances = has("billing.advances.manage");
  const canDeposit = has("billing.cash.deposit"),
    canWithdraw = has("billing.cash.withdraw");
  const canViewPayments = has("billing.payments.view"),
    canViewReports = has("billing.reports.view");
  const [tab, setTab] = useState<
    "today" | "invoices" | "payments" | "services" | "cash" | "expenses" | "reports"
  >("today");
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
  const [invoiceStatus, setInvoiceStatus] = useState("");
  const [invoiceQuery, setInvoiceQuery] = useState("");
  const [invoicePage, setInvoicePage] = useState(1);
  const [payOperation, setPayOperation] = useState("");
  const [payPage, setPayPage] = useState(1);
  const [serviceQuery, setServiceQuery] = useState("");
  const [servicePage, setServicePage] = useState(1);
  const [shiftPage, setShiftPage] = useState(1);
  const [serviceOpen, setServiceOpen] = useState(false);
  const [editingService, setEditingService] = useState<Service | null>(null);
  const [serviceForm, setServiceForm] = useState({
    name: "",
    group: "",
    basePrice: 0,
    durationMinutes: 30,
    specialization: "",
    allowedDoctorIds: [] as number[],
    requiredResourceIds: [] as number[],
    appointmentReasonIds: [] as number[],
    branchPrices: [] as Array<{ branchId: number; price: number }>,
  });
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const [invoiceForm, setInvoiceForm] = useState({
    branchId: 0,
    clientId: 0,
    petId: 0,
    serviceId: 0,
    quantity: 1,
    discount: 0,
    notes: "",
  });
  const [paying, setPaying] = useState<Invoice | null>(null);
  const [invoiceDetail, setInvoiceDetail] = useState<InvoiceDetail | null>(
    null,
  );
  const [issueWarehouseId, setIssueWarehouseId] = useState("");
  const [refund, setRefund] = useState({ paymentId: 0, amount: 0, note: "" });
  const [advanceOpen, setAdvanceOpen] = useState(false);
  const [advance, setAdvance] = useState({
    clientId: 0,
    branchId: 0,
    amount: 0,
    method: "card",
    cashShiftId: 0,
    note: "",
  });
  const [cashAdjustment, setCashAdjustment] = useState({
    type: "deposit",
    amount: 0,
    note: "",
  });
  const [selectedShift, setSelectedShift] = useState<Shift | null>(null);
  const [closingShift, setClosingShift] = useState<Shift | null>(null);
  const [closingBalance, setClosingBalance] = useState(0);
  const [differenceNote, setDifferenceNote] = useState("");
  const [shiftOperations, setShiftOperations] = useState<ShiftOperation[]>([]);
  const [payment, setPayment] = useState({
    amount: 0,
    method: "card",
    note: "",
  });
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [opts, svc, inv, shift, paymentRows, reportData, receiptRows, advanceRows] =
        await Promise.all([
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
          canViewReports
            ? api<ReportData>("/api/billing/reports/summary")
            : Promise.resolve(null),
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
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Не удалось загрузить финансы",
      );
    } finally {
      setLoading(false);
    }
  }, [
    canViewCash,
    canViewInvoices,
    canViewServices,
    canViewPayments,
    canViewReports,
    canViewAdvances,
  ]);
  useEffect(() => {
    load().catch(() => {});
  }, [load]);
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
  const selectedClient = options.clients.find(
    (c) => c.id === invoiceForm.clientId,
  );
  const selectedService = services.find((s) => s.id === invoiceForm.serviceId);
  const servicePrice = selectedService
    ? (selectedService.branchPrices.find(
        (p) => p.branchId === invoiceForm.branchId,
      )?.price ?? selectedService.basePrice)
    : 0;
  const invoiceTotal = Math.max(
    0,
    servicePrice * invoiceForm.quantity - invoiceForm.discount,
  );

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
  const filteredInvoices = useMemo(() => {
    const query = invoiceQuery.trim().toLowerCase();
    return invoices.filter((item) => {
      if (invoiceStatus && item.status !== invoiceStatus) return false;
      if (!query) return true;
      return (
        String(item.id) === query ||
        item.clientName.toLowerCase().includes(query) ||
        (item.petName || "").toLowerCase().includes(query)
      );
    });
  }, [invoices, invoiceStatus, invoiceQuery]);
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
  const filteredPayments = useMemo(
    () =>
      payOperation
        ? payments.filter((item) => item.operationType === payOperation)
        : payments,
    [payments, payOperation],
  );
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
  const filteredServices = useMemo(() => {
    const query = serviceQuery.trim().toLowerCase();
    if (!query) return services;
    return services.filter(
      (item) =>
        item.name.toLowerCase().includes(query) ||
        (item.group || "").toLowerCase().includes(query),
    );
  }, [services, serviceQuery]);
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
  const pagedShifts = useMemo(
    () =>
      shifts.slice(
        (shiftPage - 1) * SHIFT_PAGE_SIZE,
        shiftPage * SHIFT_PAGE_SIZE,
      ),
    [shifts, shiftPage],
  );
  const shiftPages = Math.max(
    1,
    Math.ceil(shifts.length / SHIFT_PAGE_SIZE),
  );

  useEffect(() => {
    setInvoicePage(1);
  }, [invoiceStatus, invoiceQuery]);
  useEffect(() => {
    setPayPage(1);
  }, [payOperation]);
  useEffect(() => {
    setServicePage(1);
  }, [serviceQuery]);

  const openShiftForBranch = (branchId: number) =>
    shifts.find((item) => item.branchId === branchId && item.status === "open");
  const createService = async () => {
    try {
      await api(
        editingService ? `/api/services/${editingService.id}` : "/api/services",
        request(editingService ? "PUT" : "POST", serviceForm),
      );
      setServiceOpen(false);
      await load();
      toast.success(editingService ? "Услуга обновлена" : "Услуга создана");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Ошибка");
    }
  };
  const openInvoice = async (id: number) => {
    try {
      const detail = await api<InvoiceDetail>(`/api/billing/invoices/${id}`);
      setInvoiceDetail(detail);
      setIssueWarehouseId(
        options.warehouses.find((warehouse) =>
          !warehouse.branchId || warehouse.branchId === detail.invoice.branchId,
        )?.id ||
          options.warehouses[0]?.id ||
          "",
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Ошибка");
    }
  };
  const refundInvoice = async () => {
    if (!invoiceDetail || !refund.paymentId) return;
    try {
      await api(
        `/api/billing/payments/${refund.paymentId}/refunds`,
        {
          ...request("POST", {
            amount: refund.amount,
            reason: refund.note,
            cashShiftId: openShiftForBranch(invoiceDetail.invoice.branchId)?.id,
          }),
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": crypto.randomUUID(),
          },
        },
      );
      await openInvoice(invoiceDetail.invoice.id);
      await load();
      toast.success("Возврат проведён");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Ошибка возврата");
    }
  };
  const cancelInvoice = async () => {
    if (!invoiceDetail) return;
    try {
      await api(
        `/api/billing/invoices/${invoiceDetail.invoice.id}/cancel`,
        request("POST", { note: "Отмена из карточки счёта" }),
      );
      setInvoiceDetail(null);
      await load();
      toast.success("Счёт отменён");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Ошибка отмены");
    }
  };
  const issueInvoice = async () => {
    if (!invoiceDetail) return;
    try {
      await api(
        `/api/billing/invoices/${invoiceDetail.invoice.id}/issue`,
        request("POST", { warehouseId: issueWarehouseId || undefined }),
      );
      await openInvoice(invoiceDetail.invoice.id);
      await load();
      toast.success("Счёт выставлен");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Ошибка");
    }
  };
  const createInvoice = async () => {
    if (!selectedService) return;
    const items = [
      {
        itemType: "service",
        referenceId: selectedService.id,
        name: selectedService.name,
        quantity: invoiceForm.quantity,
        unitPrice: servicePrice,
      },
    ];
    if (canDiscount && invoiceForm.discount > 0)
      items.push({
        itemType: "discount",
        referenceId: 0,
        name: "Скидка",
        quantity: 1,
        unitPrice: invoiceForm.discount,
      });
    try {
      await api(
        "/api/billing/invoices",
        request("POST", { ...invoiceForm, items }),
      );
      setInvoiceOpen(false);
      await load();
      toast.success("Счёт создан");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Ошибка");
    }
  };
  const pay = async () => {
    if (!paying) return;
    try {
      if (payment.method === "advance") {
        await api("/api/billing/advances/apply", {
          ...request("POST", {
            invoiceId: paying.id,
            amount: payment.amount,
          }),
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": crypto.randomUUID(),
          },
        });
        setPaying(null);
        await load();
        toast.success("Аванс применён к счёту");
        return;
      }
      const shift = openShiftForBranch(paying.branchId);
      if (payment.method === "cash" && !shift)
        throw new Error(
          "Для наличной оплаты откройте кассовую смену филиала",
        );
      await api(
        `/api/billing/invoices/${paying.id}/payments`,
        {
          ...request("POST", { ...payment, cashShiftId: shift?.id }),
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": crypto.randomUUID(),
          },
        },
      );
      setPaying(null);
      await load();
      toast.success("Оплата проведена");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Ошибка оплаты");
    }
  };
  const receiveAdvance = async () => {
    try {
      const shift = openShiftForBranch(advance.branchId);
      if (advance.method === "cash" && !shift)
        throw new Error("Для наличного аванса откройте кассовую смену филиала");
      await api("/api/billing/advances", {
        ...request("POST", { ...advance, cashShiftId: shift?.id }),
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID(),
        },
      });
      setAdvanceOpen(false);
      await load();
      toast.success("Аванс принят и чек сформирован");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Ошибка аванса");
    }
  };
  const adjustCash = async () => {
    if (!selectedShift) return;
    try {
      await api(
        `/api/billing/cash-shifts/${selectedShift.id}/adjustments`,
        request("POST", cashAdjustment),
      );
      setCashAdjustment({ ...cashAdjustment, amount: 0, note: "" });
      await showShift(selectedShift);
      await load();
      toast.success(
        cashAdjustment.type === "deposit"
          ? "Внесение проведено"
          : "Изъятие проведено",
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Ошибка кассы");
    }
  };
  const openShift = async (branchId: number) => {
    try {
      await api(
        "/api/billing/cash-shifts/open",
        request("POST", { branchId, openingBalance: 0 }),
      );
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Ошибка кассы");
    }
  };
  const closeShift = async () => {
    if (!closingShift) return;
    try {
      await api(
        `/api/billing/cash-shifts/${closingShift.id}/close`,
        request("POST", { closingBalance, differenceNote }),
      );
      setClosingShift(null);
      await load();
      toast.success("Кассовая смена закрыта");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Ошибка кассы");
    }
  };
  const showShift = async (shift: Shift) => {
    setSelectedShift(shift);
    const data = await api<{ items: ShiftOperation[] }>(
      `/api/billing/cash-shifts/${shift.id}/operations`,
    );
    setShiftOperations(data.items);
  };

  const segments: Array<{
    id: typeof tab;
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
      id: "expenses",
      label: "Расходы",
      icon: Wallet,
      visible: canViewInvoices,
    },
    {
      id: "reports",
      label: "Отчёты",
      icon: BarChart3,
      visible: canViewReports,
    },
  ];

  const startPay = (item: Invoice) => {
    setPaying(item);
    setPayment({
      amount: Math.max(0, item.amount - item.paidAmount),
      method: "card",
      note: "",
    });
  };

  const invoiceStatusCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of invoices) {
      counts[item.status] = (counts[item.status] || 0) + 1;
    }
    return counts;
  }, [invoices]);
  const operationCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of payments) {
      counts[item.operationType] = (counts[item.operationType] || 0) + 1;
    }
    return counts;
  }, [payments]);

  if (loading)
    return (
      <div className="flex min-h-72 items-center justify-center">
        <Loader2 className="animate-spin" />
      </div>
    );
  if (error)
    return (
      <Card className="border-destructive/40">
        <CardContent className="flex min-h-40 flex-col items-center justify-center gap-3 text-sm text-destructive">
          <p>{error}</p>
          <Button variant="outline" onClick={() => void load()}>
            Повторить
          </Button>
        </CardContent>
      </Card>
    );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Финансы</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Услуги, счета, оплаты и кассовые смены.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {tab === "invoices" && canCreateInvoice && (
            <Button onClick={() => setInvoiceOpen(true)}>
              <Plus />
              Новый счёт
            </Button>
          )}
          {tab === "payments" && canManageAdvances && (
            <Button
              onClick={() => {
                setAdvance({
                  clientId: options.clients[0]?.id || 0,
                  branchId: options.branches[0]?.id || 0,
                  amount: 0,
                  method: "card",
                  cashShiftId: 0,
                  note: "",
                });
                setAdvanceOpen(true);
              }}
            >
              <Plus />
              Принять аванс
            </Button>
          )}
          {tab === "services" && canManageServices && (
            <Button
              onClick={() => {
                setEditingService(null);
                setServiceForm({
                  name: "",
                  group: "",
                  basePrice: 0,
                  durationMinutes: 30,
                  specialization: "",
                  allowedDoctorIds: [],
                  requiredResourceIds: [],
                  appointmentReasonIds: [],
                  branchPrices: options.branches.map((b) => ({
                    branchId: b.id,
                    price: 0,
                  })),
                });
                setServiceOpen(true);
              }}
            >
              <Plus />
              Новая услуга
            </Button>
          )}
        </div>
      </div>

      <div className="space-y-2 rounded-xl border bg-card p-3 shadow-sm">
        <div className="no-scrollbar flex max-w-full overflow-x-auto rounded-lg bg-muted p-1">
          {segments
            .filter((segment) => segment.visible)
            .map((segment) => (
              <button
                key={segment.id}
                className={cn(
                  "flex shrink-0 items-center gap-2 whitespace-nowrap rounded-md px-3 py-1.5 text-sm",
                  tab === segment.id
                    ? "bg-background font-medium shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
                onClick={() => setTab(segment.id)}
              >
                <segment.icon className="size-4" />
                {segment.label}
                {segment.count !== undefined && segment.count > 0 && (
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-xs",
                      tab === segment.id
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted-foreground/10 text-muted-foreground",
                    )}
                  >
                    {segment.count}
                  </span>
                )}
              </button>
            ))}
          <div className="ml-auto self-center pl-2">
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => void load()}
              aria-label="Обновить"
              title="Обновить"
            >
              <RefreshCw />
            </Button>
          </div>
        </div>
      </div>

      {tab === "today" ? (
        <TodayContent
          attention={attention}
          payments={payments}
          activeShifts={activeShifts}
          report={report}
          canProcessPayments={canProcessPayments}
          onOpenInvoice={openInvoice}
          onPay={startPay}
        />
      ) : tab === "invoices" ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              className="w-full sm:w-64"
              placeholder="Поиск: клиент, питомец или № счёта"
              value={invoiceQuery}
              onChange={(e) => setInvoiceQuery(e.target.value)}
            />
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
                      : `Все${invoices.length ? ` · ${invoices.length}` : ""}`}
                  </FilterChip>
                ),
              )}
            </div>
          </div>
          <SectionCard
            title="Счета"
            icon={FileText}
            action={
              <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                {filteredInvoices.length}
              </span>
            }
          >
            <ColumnHead cols="md:grid-cols-[70px_minmax(0,1fr)_minmax(0,1fr)_110px_160px_auto]">
              <span>№</span>
              <span>Клиент и питомец</span>
              <span>Филиал · дата</span>
              <span className="text-right">Сумма</span>
              <span>Статус</span>
              <span className="text-right">Действия</span>
            </ColumnHead>
            <div className="divide-y">
              {pagedInvoices.map((item) => (
                <div
                  key={item.id}
                  className="grid items-center gap-2 p-3 sm:p-4 md:grid-cols-[70px_minmax(0,1fr)_minmax(0,1fr)_110px_160px_auto] md:gap-3"
                >
                  <span className="font-medium">№{item.id}</span>
                  <div className="min-w-0">
                    <div className="truncate font-medium">
                      {item.clientName}
                      {item.petName ? ` · ${item.petName}` : ""}
                    </div>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {item.branchName}
                    <span className="block">
                      {formatClinicDate(item.invoiceDate)}
                    </span>
                  </div>
                  <Money className="md:text-right" value={item.amount} />
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={item.status} />
                    <span className="text-xs text-muted-foreground">
                      оплачено {money(item.paidAmount)}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1 md:justify-end">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => openInvoice(item.id)}
                    >
                      Открыть
                    </Button>
                    {canProcessPayments && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={
                          item.status === "draft" ||
                          item.status === "paid" ||
                          item.status === "cancelled"
                        }
                        onClick={() => startPay(item)}
                      >
                        <CreditCard />
                        Оплатить
                      </Button>
                    )}
                  </div>
                </div>
              ))}
              {!pagedInvoices.length && (
                <EmptyState
                  text={
                    invoiceQuery || invoiceStatus
                      ? "Ничего не найдено по выбранным условиям"
                      : "Счетов пока нет"
                  }
                />
              )}
            </div>
            <Pagination
              page={invoicePage}
              pages={invoicePages}
              total={filteredInvoices.length}
              pageSize={INVOICE_PAGE_SIZE}
              onPage={setInvoicePage}
            />
          </SectionCard>
        </div>
      ) : tab === "payments" ? (
        <div className="space-y-3">
          {canViewAdvances && (
            <SectionCard title="Авансы клиентов" icon={Wallet}>
              <div className="divide-y">
                {advances.map((item) => (
                  <div
                    key={item.clientId}
                    className="flex items-center justify-between gap-3 p-3 sm:p-4"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium">
                        {item.clientName}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        Доступный остаток · обновлён{" "}
                        {formatClinicDateTime(item.updatedAt)}
                      </div>
                    </div>
                    <Money className="font-semibold" value={item.balance} />
                  </div>
                ))}
                {!advances.length && (
                  <EmptyState text="Неиспользованных авансов нет" />
                )}
              </div>
            </SectionCard>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <div className="no-scrollbar flex max-w-full items-center gap-1.5 overflow-x-auto">
              {["", ...Object.keys(operationLabels)].map((type) => (
                <FilterChip
                  key={type || "all"}
                  active={payOperation === type}
                  onClick={() => setPayOperation(type)}
                >
                  {type
                    ? `${operationLabels[type]}${operationCounts[type] ? ` · ${operationCounts[type]}` : ""}`
                    : `Все${payments.length ? ` · ${payments.length}` : ""}`}
                </FilterChip>
              ))}
            </div>
          </div>
          <SectionCard
            title="Журнал операций"
            icon={CreditCard}
            action={
              <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                {filteredPayments.length}
              </span>
            }
          >
            <ColumnHead cols="md:grid-cols-[150px_minmax(0,1fr)_120px_110px_150px]">
              <span>Дата и время</span>
              <span>Клиент · счёт · филиал</span>
              <span>Операция</span>
              <span className="text-right">Сумма</span>
              <span>Способ · кассир</span>
            </ColumnHead>
            <div className="divide-y">
              {pagedPayments.map((item) => (
                <div
                  key={item.id}
                  className="grid gap-1 p-3 sm:p-4 md:grid-cols-[150px_minmax(0,1fr)_120px_110px_150px] md:gap-3 md:items-center"
                >
                  <span className="text-sm">
                    {formatClinicDateTime(item.createdAt)}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate font-medium">
                      {item.clientName}
                      {item.petName ? ` · ${item.petName}` : ""}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      Счёт №{item.invoiceId} · {item.branchName}
                    </div>
                  </div>
                  <span>
                    <StatusBadge
                      status={item.operationType}
                      tone={operationTone[item.operationType]}
                    >
                      {operationLabels[item.operationType] ||
                        item.operationType}
                    </StatusBadge>
                  </span>
                  <Money className="font-semibold md:text-right" value={item.amount} />
                  <div>
                    <span>{methodLabels[item.method] || "Неизвестный способ"}</span>
                    <span className="block text-xs text-muted-foreground">
                      {item.cashierName || "—"}
                    </span>
                  </div>
                </div>
              ))}
              {!pagedPayments.length && (
                <EmptyState
                  text={
                    payOperation
                      ? "Операций такого типа пока нет"
                      : "Операций пока нет"
                  }
                />
              )}
            </div>
            <Pagination
              page={payPage}
              pages={paymentPages}
              total={filteredPayments.length}
              pageSize={PAYMENT_PAGE_SIZE}
              onPage={setPayPage}
            />
          </SectionCard>
          <SectionCard title="Фискальные чеки" icon={ReceiptText}>
            <ColumnHead cols="md:grid-cols-[150px_minmax(0,1fr)_110px_120px]">
              <span>Дата и время</span>
              <span>Чек · номер · филиал</span>
              <span className="text-right">Сумма</span>
              <span>Статус</span>
            </ColumnHead>
            <div className="divide-y">
              {receipts.map((item) => (
                <div
                  key={item.id}
                  className="grid gap-1 p-3 text-sm sm:p-4 md:grid-cols-[150px_minmax(0,1fr)_110px_120px] md:gap-3 md:items-center"
                >
                  <span>{formatClinicDateTime(item.createdAt)}</span>
                  <div className="min-w-0">
                    <div className="truncate font-medium">
                      {item.receiptType === "refund"
                        ? "Чек возврата"
                        : item.receiptType === "advance"
                          ? "Чек аванса"
                          : "Чек продажи"}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {item.fiscalNumber} · {item.branchName}
                    </div>
                  </div>
                  <Money className="md:text-right" value={item.amount} />
                  <StatusBadge
                    status={item.status}
                    tone={
                      item.status === "succeeded"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                        : "border-red-200 bg-red-50 text-red-700"
                    }
                  >
                    {item.status === "succeeded" ? "Сформирован" : "Ошибка"}
                  </StatusBadge>
                </div>
              ))}
              {!receipts.length && (
                <EmptyState text="Чеков пока нет" />
              )}
            </div>
          </SectionCard>
        </div>
      ) : tab === "services" ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              className="w-full sm:w-64"
              placeholder="Поиск по названию или группе"
              value={serviceQuery}
              onChange={(e) => setServiceQuery(e.target.value)}
            />
          </div>
          <SectionCard
            title="Услуги и цены"
            icon={Stethoscope}
            action={
              <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                {filteredServices.length}
              </span>
            }
          >
            <ColumnHead cols="md:grid-cols-[minmax(0,1fr)_110px_90px_100px]">
              <span>Услуга</span>
              <span className="text-right">Базовая цена</span>
              <span>Длительность</span>
              <span>Статус</span>
            </ColumnHead>
            <div className="divide-y">
              {pagedServices.map((item) => (
                <button
                  key={item.id}
                  onClick={() => {
                    if (!canManageServices) return;
                    setEditingService(item);
                    setServiceForm({
                      name: item.name,
                      group: item.group,
                      basePrice: item.basePrice,
                      durationMinutes: item.durationMinutes,
                      specialization: item.specialization,
                      allowedDoctorIds: item.allowedDoctorIds,
                      requiredResourceIds: item.requiredResourceIds,
                      appointmentReasonIds: item.appointmentReasonIds,
                      branchPrices: options.branches.map((branch) => ({
                        branchId: branch.id,
                        price:
                          item.branchPrices.find(
                            (p) => p.branchId === branch.id,
                          )?.price ?? item.basePrice,
                      })),
                    });
                    setServiceOpen(true);
                  }}
                  className={cn(
                    "grid w-full items-center gap-1 p-3 text-left sm:p-4 md:grid-cols-[minmax(0,1fr)_110px_90px_100px] md:gap-3",
                    canManageServices && "hover:bg-muted/40",
                  )}
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium">{item.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {item.group || "Без группы"}
                      {item.specialization
                        ? ` · ${item.specialization}`
                        : ""}
                    </div>
                  </div>
                  <Money className="md:text-right" value={item.basePrice} />
                  <span className="text-sm">{item.durationMinutes} мин</span>
                  <StatusBadge
                    status={item.status}
                    tone={
                      item.status === "active"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                        : "border-zinc-200 bg-zinc-100 text-zinc-500"
                    }
                  >
                    {item.status === "active" ? "Активна" : "Архив"}
                  </StatusBadge>
                </button>
              ))}
              {!pagedServices.length && (
                <EmptyState
                  text={
                    serviceQuery
                      ? "Ничего не найдено по запросу"
                      : "Услуг пока нет"
                  }
                />
              )}
            </div>
            <Pagination
              page={servicePage}
              pages={servicePages}
              total={filteredServices.length}
              pageSize={SERVICE_PAGE_SIZE}
              onPage={setServicePage}
            />
          </SectionCard>
        </div>
      ) : tab === "expenses" ? (
        <ExpensesTab
          branches={options.branches}
          canManage={canIssueInvoice}
        />
      ) : tab === "reports" ? (
        <div className="space-y-3">
          {report && (
            <>
              <KpiGrid
                items={[
                  {
                    title: "Выручка",
                    value: money(report.summary.revenue),
                  },
                  {
                    title: "Возвраты",
                    value: money(report.summary.refunds),
                    tone: "danger",
                  },
                  {
                    title: "Задолженность",
                    value: money(report.summary.debt),
                    tone: report.summary.debt > 0 ? "danger" : undefined,
                  },
                  {
                    title: "Оплаченных счетов",
                    value: String(report.summary.paidInvoices),
                  },
                ]}
              />
              <SectionCard title="Способы оплаты" icon={CreditCard}>
                <div className="divide-y">
                  {report.methods.map((item) => (
                    <div
                      key={item.method}
                      className="flex items-center justify-between gap-3 p-3 sm:p-4"
                    >
                      <span>
                        {methodLabels[item.method] || "Неизвестный способ"}
                      </span>
                      <Money className="font-medium" value={item.amount} />
                    </div>
                  ))}
                  {!report.methods.length && (
                    <EmptyState text="Оплат в выбранном периоде нет" />
                  )}
                </div>
              </SectionCard>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="grid gap-3 md:grid-cols-2">
            {options.branches.map((branch) => {
              const shift = shifts.find(
                (item) => item.branchId === branch.id && item.status === "open",
              );
              return (
                <Card key={branch.id}>
                  <CardHeader>
                    <CardTitle className="text-sm">{branch.name}</CardTitle>
                  </CardHeader>
                  <CardContent>
                    {shift ? (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <StatusBadge
                            status="open"
                            tone="border-emerald-200 bg-emerald-50 text-emerald-700"
                          >
                            Открыта
                          </StatusBadge>
                          <Money className="font-semibold" value={shift.expectedBalance} />
                        </div>
                        <div className="text-sm">
                          Смена №{shift.id} · открыта{" "}
                          {formatClinicDateTime(shift.openedAt)}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          Начальный остаток: {money(shift.openingBalance)} ·
                          операции {money(shift.operationsTotal)}
                        </div>
                        {canCloseCash && (
                          <Button
                            className="mt-1"
                            variant="outline"
                            onClick={() => {
                              setClosingShift(shift);
                              setClosingBalance(shift.expectedBalance);
                              setDifferenceNote("");
                            }}
                          >
                            Закрыть смену
                          </Button>
                        )}
                      </div>
                    ) : canOpenCash ? (
                      <Button onClick={() => openShift(branch.id)}>
                        <ReceiptText />
                        Открыть смену
                      </Button>
                    ) : (
                      <span className="text-sm text-muted-foreground">
                        Смена не открыта
                      </span>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
          <SectionCard
            title="История кассовых смен"
            icon={ReceiptText}
            action={
              <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                {shifts.length}
              </span>
            }
          >
            <ColumnHead cols="md:grid-cols-[140px_minmax(0,1fr)_90px_120px]">
              <span>Смена</span>
              <span>Ответственный · период</span>
              <span>Статус</span>
              <span className="text-right">Операции</span>
            </ColumnHead>
            <div className="divide-y">
              {pagedShifts.map((shift) => (
                <button
                  key={shift.id}
                  onClick={() => void showShift(shift)}
                  className="grid w-full gap-1 p-3 text-left hover:bg-muted/40 sm:p-4 md:grid-cols-[140px_minmax(0,1fr)_90px_120px] md:gap-3 md:items-center"
                >
                  <span className="font-medium">
                    №{shift.id} · {shift.branchName}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-sm">
                      {shift.openedBy || "Ответственный не указан"}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {formatClinicDateTime(shift.openedAt)} —{" "}
                      {shift.closedAt
                        ? formatClinicDateTime(shift.closedAt)
                        : "открыта"}
                    </div>
                  </div>
                  <StatusBadge
                    status={shift.status}
                    tone={
                      shift.status === "open"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                        : "border-zinc-200 bg-zinc-100 text-zinc-600"
                    }
                  >
                    {shift.status === "open" ? "Открыта" : "Закрыта"}
                  </StatusBadge>
                  <Money className="md:text-right" value={shift.operationsTotal} />
                </button>
              ))}
              {!pagedShifts.length && (
                <EmptyState text="Кассовых смен пока нет" />
              )}
            </div>
            <Pagination
              page={shiftPage}
              pages={shiftPages}
              total={shifts.length}
              pageSize={SHIFT_PAGE_SIZE}
              onPage={setShiftPage}
            />
          </SectionCard>
        </div>
      )}

      <Dialog open={serviceOpen} onOpenChange={setServiceOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {editingService ? "Редактировать услугу" : "Новая услуга"}
            </DialogTitle>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Название">
              <Input
                value={serviceForm.name}
                onChange={(e) =>
                  setServiceForm({ ...serviceForm, name: e.target.value })
                }
              />
            </Field>
            <Field label="Группа">
              <Input
                value={serviceForm.group}
                onChange={(e) =>
                  setServiceForm({ ...serviceForm, group: e.target.value })
                }
              />
            </Field>
            {canEditServicePrices && (
              <Field label="Базовая цена">
                <Input
                  type="number"
                  min={0}
                  value={serviceForm.basePrice}
                  onChange={(e) =>
                    setServiceForm({
                      ...serviceForm,
                      basePrice: Number(e.target.value),
                    })
                  }
                />
              </Field>
            )}
            <Field label="Длительность, мин">
              <Input
                type="number"
                min={5}
                value={serviceForm.durationMinutes}
                onChange={(e) =>
                  setServiceForm({
                    ...serviceForm,
                    durationMinutes: Number(e.target.value),
                  })
                }
              />
            </Field>
            <Field label="Специализация" className="sm:col-span-2">
              <Input
                value={serviceForm.specialization}
                onChange={(e) =>
                  setServiceForm({
                    ...serviceForm,
                    specialization: e.target.value,
                  })
                }
              />
            </Field>
            <Field label="Допустимые врачи" className="sm:col-span-2">
              <ToggleList
                items={options.doctors}
                selected={serviceForm.allowedDoctorIds}
                set={(allowedDoctorIds) =>
                  setServiceForm({ ...serviceForm, allowedDoctorIds })
                }
              />
            </Field>
            <Field label="Необходимые ресурсы" className="sm:col-span-2">
              <ToggleList
                items={options.resources}
                selected={serviceForm.requiredResourceIds}
                set={(requiredResourceIds) =>
                  setServiceForm({ ...serviceForm, requiredResourceIds })
                }
              />
            </Field>
            <Field label="Причины приёма" className="sm:col-span-2">
              <ToggleList
                items={options.reasons}
                selected={serviceForm.appointmentReasonIds}
                set={(appointmentReasonIds) =>
                  setServiceForm({ ...serviceForm, appointmentReasonIds })
                }
              />
            </Field>
            {canEditServicePrices &&
              options.branches.map((branch) => (
                <Field key={branch.id} label={`Цена: ${branch.name}`}>
                  <Input
                    type="number"
                    min={0}
                    value={
                      serviceForm.branchPrices.find(
                        (p) => p.branchId === branch.id,
                      )?.price || 0
                    }
                    onChange={(e) =>
                      setServiceForm({
                        ...serviceForm,
                        branchPrices: serviceForm.branchPrices.map((p) =>
                          p.branchId === branch.id
                            ? { ...p, price: Number(e.target.value) }
                            : p,
                        ),
                      })
                    }
                  />
                </Field>
              ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setServiceOpen(false)}>
              Отмена
            </Button>
            <Button onClick={createService} disabled={!serviceForm.name}>
              Сохранить
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={invoiceOpen} onOpenChange={setInvoiceOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Новый счёт</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Филиал">
              <Picker
                value={invoiceForm.branchId}
                set={(v) => setInvoiceForm({ ...invoiceForm, branchId: v })}
                placeholder="Выберите филиал"
                items={options.branches}
              />
            </Field>
            <Field label="Клиент">
              <Picker
                value={invoiceForm.clientId}
                set={(v) =>
                  setInvoiceForm({ ...invoiceForm, clientId: v, petId: 0 })
                }
                placeholder="Выберите клиента"
                items={options.clients.map((c) => ({
                  id: c.id,
                  name: c.fullName,
                }))}
              />
            </Field>
            <Field label="Питомец">
              <Picker
                value={invoiceForm.petId}
                set={(v) => setInvoiceForm({ ...invoiceForm, petId: v })}
                placeholder="Выберите питомца"
                items={(selectedClient?.pets || []).map((p) => ({
                  id: p.id,
                  name: p.alias,
                }))}
              />
            </Field>
            <Field label="Услуга">
              <Picker
                value={invoiceForm.serviceId}
                set={(v) => setInvoiceForm({ ...invoiceForm, serviceId: v })}
                placeholder="Выберите услугу"
                items={services.filter((s) => s.status === "active")}
              />
            </Field>
            <Field label="Количество">
              <Input
                type="number"
                min={1}
                value={invoiceForm.quantity}
                onChange={(e) =>
                  setInvoiceForm({
                    ...invoiceForm,
                    quantity: Number(e.target.value),
                  })
                }
              />
            </Field>
            {canDiscount && (
              <Field label="Скидка">
                <Input
                  type="number"
                  min={0}
                  value={invoiceForm.discount}
                  onChange={(e) =>
                    setInvoiceForm({
                      ...invoiceForm,
                      discount: Number(e.target.value),
                    })
                  }
                />
              </Field>
            )}
            <Field label="Комментарий" className="sm:col-span-2">
              <Textarea
                value={invoiceForm.notes}
                onChange={(e) =>
                  setInvoiceForm({ ...invoiceForm, notes: e.target.value })
                }
              />
            </Field>
            <div className="text-lg font-semibold sm:col-span-2">
              Итого: {money(invoiceTotal)}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setInvoiceOpen(false)}>
              Отмена
            </Button>
            <Button
              onClick={createInvoice}
              disabled={
                !invoiceForm.branchId ||
                !invoiceForm.clientId ||
                !invoiceForm.serviceId
              }
            >
              Создать
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={advanceOpen} onOpenChange={setAdvanceOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Принять аванс</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <Field label="Клиент">
              <Picker
                value={advance.clientId}
                set={(clientId) => setAdvance({ ...advance, clientId })}
                placeholder="Выберите клиента"
                items={options.clients.map((item) => ({
                  id: item.id,
                  name: item.fullName,
                }))}
              />
            </Field>
            <Field label="Филиал">
              <Picker
                value={advance.branchId}
                set={(branchId) => setAdvance({ ...advance, branchId })}
                placeholder="Выберите филиал"
                items={options.branches}
              />
            </Field>
            <Field label="Сумма">
              <Input
                type="number"
                min={0.01}
                value={advance.amount}
                onChange={(e) =>
                  setAdvance({ ...advance, amount: Number(e.target.value) })
                }
              />
            </Field>
            <Field label="Способ оплаты">
              <Select
                value={advance.method}
                onValueChange={(method) =>
                  method && setAdvance({ ...advance, method })
                }
              >
                <SelectTrigger>
                  <SelectValue>{methodLabels[advance.method]}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {["cash", "card", "sbp", "bank", "other"].map((method) => (
                    <SelectItem key={method} value={method}>
                      {methodLabels[method]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Комментарий">
              <Textarea
                value={advance.note}
                onChange={(e) => setAdvance({ ...advance, note: e.target.value })}
              />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAdvanceOpen(false)}>
              Отмена
            </Button>
            <Button
              onClick={receiveAdvance}
              disabled={
                !advance.clientId || !advance.branchId || advance.amount <= 0
              }
            >
              Принять и сформировать чек
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(paying)} onOpenChange={(v) => !v && setPaying(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Оплата счёта №{paying?.id}</DialogTitle>
          </DialogHeader>
          <Field label="Сумма">
            <Input
              type="number"
              min={0.01}
              value={payment.amount}
              onChange={(e) =>
                setPayment({ ...payment, amount: Number(e.target.value) })
              }
            />
          </Field>
          <Field label="Оплатил через">
            <Select
              value={payment.method}
              onValueChange={(v) => v && setPayment({ ...payment, method: v })}
            >
              <SelectTrigger>
                <SelectValue>
                  {
                    (
                      {
                        cash: "Наличные",
                        card: "Карта",
                        sbp: "СБП",
                        bank: "Банк",
                        advance: "Аванс",
                        other: "Другое",
                      } as Record<string, string>
                    )[payment.method]
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {Object.entries({
                  cash: "Наличные",
                  card: "Карта",
                  sbp: "СБП",
                  bank: "Банк",
                  advance: "Аванс",
                  other: "Другое",
                }).map(([v, l]) => (
                  <SelectItem key={v} value={v}>
                    {l}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <DialogFooter>
            <Button onClick={pay} disabled={payment.amount <= 0}>
              Провести оплату
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(invoiceDetail)}
        onOpenChange={(v) => !v && setInvoiceDetail(null)}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Счёт №{invoiceDetail?.invoice.id}</DialogTitle>
          </DialogHeader>
          {invoiceDetail && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge
                  status={invoiceDetail.invoice.status}
                  tone={invoiceTone[invoiceDetail.invoice.status]}
                >
                  {invoiceStatuses[invoiceDetail.invoice.status] ||
                    "Неизвестный статус"}
                </StatusBadge>
                <span className="text-xs text-muted-foreground">
                  Оплачено {money(invoiceDetail.invoice.paid_amount)} из{" "}
                  {money(invoiceDetail.invoice.amount)}
                </span>
              </div>
              <div className="divide-y rounded-lg border">
                {invoiceDetail.items.map((item) => (
                  <div
                    key={item.id}
                    className="flex justify-between gap-3 p-3 text-sm"
                  >
                    <span className="min-w-0">
                      {item.name} · {item.quantity} × {money(item.unitPrice)}
                    </span>
                    <Money className="font-medium" value={item.total} />
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-3 rounded-lg bg-muted/40 p-3">
                <div>
                  Итого: <Money className="font-semibold" value={invoiceDetail.invoice.amount} />
                </div>
                <div>
                  Оплачено: <Money className="font-semibold" value={invoiceDetail.invoice.paid_amount} />
                </div>
              </div>
              {invoiceDetail.inventoryConsumption && (
                <div className="rounded-lg border p-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="font-medium">Фактическая себестоимость</h3>
                      <p className="text-xs text-muted-foreground">
                        По проведённым партиям опубликованных норм расхода.
                      </p>
                    </div>
                    <div className="grid grid-cols-3 gap-4 text-right text-xs">
                      <div>
                        <span className="block text-muted-foreground">Выручка</span>
                        <Money value={invoiceDetail.inventoryConsumption.totalRevenue} />
                      </div>
                      <div>
                        <span className="block text-muted-foreground">Себестоимость</span>
                        <Money value={invoiceDetail.inventoryConsumption.totalCost} />
                      </div>
                      <div>
                        <span className="block text-muted-foreground">Маржа</span>
                        <Money value={invoiceDetail.inventoryConsumption.totalMargin} />
                      </div>
                    </div>
                  </div>
                  {invoiceDetail.inventoryConsumption.items.map((item) => (
                    <p
                      key={item.id}
                      className="mt-2 text-xs text-muted-foreground"
                    >
                      {item.warehouseName} ·{" "}
                      {item.status === "posted" ? "проведено" : "сторнировано"} ·{" "}
                      {money(item.totalCost)}
                    </p>
                  ))}
                  {!invoiceDetail.inventoryConsumption.items.length && (
                    <p className="mt-2 text-xs text-muted-foreground">
                      Списания ещё не проводились или у услуг нет опубликованных
                      норм.
                    </p>
                  )}
                </div>
              )}
              <div>
                <h3 className="mb-2 font-medium">История операций</h3>
                <div className="space-y-2">
                  {invoiceDetail.operations.map((op) => (
                    <div key={op.id} className="rounded-lg border p-2 text-sm">
                      <b>
                        {operationLabels[op.operationType] || op.operationType}
                      </b>{" "}
                      · {money(op.amount)} ·{" "}
                      {methodLabels[op.method] || "Неизвестный способ"}
                      <div className="text-xs text-muted-foreground">
                        {formatClinicDateTime(op.createdAt)}
                        {op.note ? ` · ${op.note}` : ""}
                      </div>
                    </div>
                  ))}
                  {!invoiceDetail.operations.length && (
                    <p className="text-sm text-muted-foreground">
                      Операций по счёту пока нет
                    </p>
                  )}
                </div>
              </div>
              {canRefund && invoiceDetail.invoice.paid_amount > 0 && (
                <div className="grid gap-2 sm:grid-cols-2">
                  <Select
                    value={String(refund.paymentId || "")}
                    onValueChange={(value) => {
                      const op = invoiceDetail.operations.find(
                        (item) => item.paymentId === Number(value),
                      );
                      setRefund({
                        paymentId: Number(value),
                        amount: Number(op?.refundableAmount || 0),
                        note: "",
                      });
                    }}
                  >
                    <SelectTrigger className="sm:col-span-2">
                      <SelectValue placeholder="Выберите исходную оплату" />
                    </SelectTrigger>
                    <SelectContent>
                      {invoiceDetail.operations
                        .filter((op) => op.paymentId && op.refundableAmount > 0)
                        .map((op) => (
                          <SelectItem
                            key={op.paymentId}
                            value={String(op.paymentId)}
                          >
                            {formatClinicDateTime(op.createdAt)} ·{" "}
                            {methodLabels[op.method] || op.method} · доступно{" "}
                            {money(op.refundableAmount)}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                  <Input
                    type="number"
                    min={0.01}
                    max={invoiceDetail.invoice.paid_amount}
                    value={refund.amount}
                    onChange={(e) =>
                      setRefund({ ...refund, amount: Number(e.target.value) })
                    }
                  />
                  <Input
                    value={refund.note}
                    onChange={(e) =>
                      setRefund({ ...refund, note: e.target.value })
                    }
                    placeholder="Причина возврата"
                  />
                  <Button
                    variant="outline"
                    onClick={refundInvoice}
                    disabled={
                      !refund.paymentId || refund.amount <= 0 || !refund.note.trim()
                    }
                  >
                    Оформить возврат
                  </Button>
                </div>
              )}
              <DialogFooter>
                {canIssueInvoice &&
                  invoiceDetail.invoice.status === "draft" && (
                    <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
                      {options.warehouses.length > 0 && (
                        <Select
                          value={issueWarehouseId}
                          onValueChange={(value) =>
                            setIssueWarehouseId(value || "")
                          }
                        >
                          <SelectTrigger
                            className="sm:w-56"
                            aria-label="Склад списания"
                          >
                            <SelectValue placeholder="Склад списания" />
                          </SelectTrigger>
                          <SelectContent>
                            {options.warehouses
                              .filter(
                                (warehouse) =>
                                  !warehouse.branchId ||
                                  warehouse.branchId ===
                                    invoiceDetail.invoice.branchId,
                              )
                              .map((warehouse) => (
                                <SelectItem
                                  key={warehouse.id}
                                  value={warehouse.id}
                                >
                                  {warehouse.name}
                                </SelectItem>
                              ))}
                          </SelectContent>
                        </Select>
                      )}
                      <Button onClick={issueInvoice}>Выставить счёт</Button>
                    </div>
                  )}
                {canCancelInvoice &&
                  invoiceDetail.invoice.paid_amount === 0 &&
                  invoiceDetail.invoice.status !== "cancelled" && (
                    <Button variant="destructive" onClick={cancelInvoice}>
                      Отменить счёт
                    </Button>
                  )}
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(selectedShift)}
        onOpenChange={(v) => !v && setSelectedShift(null)}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Кассовая смена №{selectedShift?.id}</DialogTitle>
          </DialogHeader>
          {selectedShift && (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-lg bg-muted/40 p-3">
                  Начальный остаток
                  <br />
                  <Money className="font-semibold" value={selectedShift.openingBalance} />
                </div>
                <div className="rounded-lg bg-muted/40 p-3">
                  Операции
                  <br />
                  <Money className="font-semibold" value={selectedShift.operationsTotal} />
                </div>
                <div className="rounded-lg bg-muted/40 p-3">
                  Ожидаемый остаток
                  <br />
                  <Money className="font-semibold" value={selectedShift.expectedBalance} />
                </div>
              </div>
              <div className="divide-y rounded-lg border">
                {shiftOperations.map((op) => (
                  <div
                    key={op.id}
                    className="grid grid-cols-[1fr_auto] gap-2 p-3 text-sm"
                  >
                    <span>
                      {operationLabels[op.operationType] || op.operationType} ·
                      счёт №{op.invoiceId} ·{" "}
                      {methodLabels[op.method] || "Неизвестный способ"}
                      <small className="block text-muted-foreground">
                        {formatClinicDateTime(op.createdAt)}
                      </small>
                    </span>
                    <Money className="font-medium" value={op.amount} />
                  </div>
                ))}
                {!shiftOperations.length && (
                  <div className="p-6 text-center text-sm text-muted-foreground">
                    Операций в смене нет
                  </div>
                )}
              </div>
              <div className="text-xs text-muted-foreground">
                Открыл: {selectedShift.openedBy || "—"}
                {selectedShift.closedBy
                  ? ` · Закрыл: ${selectedShift.closedBy}`
                  : ""}
              </div>
              {selectedShift.status === "open" &&
                (canDeposit || canWithdraw) && (
                  <div className="grid gap-2 border-t pt-4 sm:grid-cols-3">
                    <Select
                      value={cashAdjustment.type}
                      onValueChange={(value) =>
                        value && setCashAdjustment({ ...cashAdjustment, type: value })
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {canDeposit && <SelectItem value="deposit">Внесение</SelectItem>}
                        {canWithdraw && <SelectItem value="withdraw">Изъятие</SelectItem>}
                      </SelectContent>
                    </Select>
                    <Input
                      type="number"
                      min={0.01}
                      value={cashAdjustment.amount}
                      onChange={(e) =>
                        setCashAdjustment({
                          ...cashAdjustment,
                          amount: Number(e.target.value),
                        })
                      }
                      placeholder="Сумма"
                    />
                    <Input
                      value={cashAdjustment.note}
                      onChange={(e) =>
                        setCashAdjustment({
                          ...cashAdjustment,
                          note: e.target.value,
                        })
                      }
                      placeholder="Основание"
                    />
                    <Button
                      className="sm:col-span-3"
                      variant="outline"
                      onClick={adjustCash}
                      disabled={
                        cashAdjustment.amount <= 0 || !cashAdjustment.note.trim()
                      }
                    >
                      Провести кассовую операцию
                    </Button>
                  </div>
                )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(closingShift)}
        onOpenChange={(v) => !v && setClosingShift(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Закрытие смены №{closingShift?.id}</DialogTitle>
          </DialogHeader>
          {closingShift && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-lg bg-muted/40 p-3">
                  Ожидаемый остаток
                  <br />
                  <Money className="font-semibold" value={closingShift.expectedBalance} />
                </div>
                <div className="rounded-lg bg-muted/40 p-3">
                  Расхождение
                  <br />
                  <Money
                    className={cn(
                      "font-semibold",
                      closingBalance - closingShift.expectedBalance !== 0 &&
                        "text-destructive",
                    )}
                    value={closingBalance - closingShift.expectedBalance}
                  />
                </div>
              </div>
              <Field label="Фактический остаток">
                <Input
                  type="number"
                  value={closingBalance}
                  onChange={(e) => setClosingBalance(Number(e.target.value))}
                />
              </Field>
              {closingBalance !== closingShift.expectedBalance && (
                <Field label="Причина расхождения">
                  <Textarea
                    value={differenceNote}
                    onChange={(e) => setDifferenceNote(e.target.value)}
                    placeholder="Обязательный комментарий"
                  />
                </Field>
              )}
              <DialogFooter>
                <Button variant="outline" onClick={() => setClosingShift(null)}>
                  Отмена
                </Button>
                <Button
                  onClick={closeShift}
                  disabled={
                    closingBalance !== closingShift.expectedBalance &&
                    (!canResolveDifference || !differenceNote.trim())
                  }
                >
                  Закрыть смену
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function TodayContent({
  attention,
  payments,
  activeShifts,
  report,
  canProcessPayments,
  onOpenInvoice,
  onPay,
}: {
  attention: Invoice[];
  payments: PaymentRow[];
  activeShifts: Shift[];
  report: ReportData | null;
  canProcessPayments: boolean;
  onOpenInvoice: (id: number) => void;
  onPay: (invoice: Invoice) => void;
}) {
  const activeShift = activeShifts[0];
  const today = new Date();
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4 shadow-sm">
        <div>
          <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Финансовый день · {formatClinicDate(today)}
          </div>
          <div className="mt-1 text-xl font-semibold">
            {activeShift
              ? `Смена №${activeShift.id} открыта`
              : "Открытой смены нет"}
          </div>
          <div className="mt-1 text-sm text-muted-foreground">
            {activeShift
              ? `${activeShift.branchName} · ${activeShift.openedBy || "Ответственный не указан"}`
              : "Перейдите в кассовые смены для начала работы"}
          </div>
        </div>
        {activeShift && (
          <div className="text-right">
            <div className="text-xs text-muted-foreground">
              Ожидаемый остаток
            </div>
            <div className="text-2xl font-semibold tabular-nums">
              {money(activeShift.expectedBalance)}
            </div>
          </div>
        )}
      </div>
      <KpiGrid
        items={[
          { title: "Выручка", value: money(report?.summary.revenue || 0) },
          {
            title: "Возвраты",
            value: money(report?.summary.refunds || 0),
            tone: (report?.summary.refunds || 0) > 0 ? "danger" : undefined,
          },
          {
            title: "Задолженность",
            value: money(report?.summary.debt || 0),
            tone: (report?.summary.debt || 0) > 0 ? "danger" : undefined,
          },
          { title: "Требуют внимания", value: String(attention.length) },
        ]}
      />
      <div className="grid gap-3 2xl:grid-cols-[minmax(0,1.35fr)_minmax(320px,0.65fr)]">
        <SectionCard
          title="Ожидают расчёта"
          icon={FileText}
          action={
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
              {attention.length}
            </span>
          }
        >
          <ColumnHead cols="md:grid-cols-[minmax(0,1fr)_120px_auto]">
            <span>Клиент и питомец</span>
            <span className="text-right">К оплате</span>
            <span className="text-right">Действия</span>
          </ColumnHead>
          <div className="divide-y">
            {attention.slice(0, 8).map((item) => (
              <div
                key={item.id}
                className="grid items-center gap-2 p-3 md:grid-cols-[minmax(0,1fr)_120px_auto] md:gap-3"
              >
                <button className="text-left" onClick={() => onOpenInvoice(item.id)}>
                  <div className="truncate font-medium">
                    {item.clientName}
                    {item.petName ? ` · ${item.petName}` : ""}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Счёт №{item.id} ·{" "}
                    {invoiceStatuses[item.status] || "Неизвестный статус"}
                  </div>
                </button>
                <Money
                  className="font-semibold md:text-right"
                  value={item.amount - item.paidAmount}
                />
                {canProcessPayments && (
                  <Button size="sm" onClick={() => onPay(item)}>
                    Оплатить
                  </Button>
                )}
              </div>
            ))}
            {!attention.length && (
              <EmptyState text="Счетов, требующих внимания, нет" />
            )}
          </div>
        </SectionCard>
        <SectionCard title="Последние операции" icon={CreditCard}>
          <div className="divide-y">
            {payments.slice(0, 8).map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 p-3 text-sm"
              >
                <div className="min-w-0">
                  <div className="truncate font-medium">
                    {operationLabels[item.operationType] || item.operationType}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Счёт №{item.invoiceId} ·{" "}
                    {methodLabels[item.method] || "Неизвестный способ"}
                  </div>
                </div>
                <Money className="font-medium" value={item.amount} />
              </div>
            ))}
            {!payments.length && (
              <EmptyState text="Операций пока нет" />
            )}
          </div>
        </SectionCard>
      </div>
    </div>
  );
}

function StatusBadge({
  status,
  tone,
  children,
  className,
}: {
  status: string;
  tone?: string;
  children?: ReactNode;
  className?: string;
}) {
  const meta = (invoiceTone[status] ||
    operationTone[status] ||
    "border-zinc-200 bg-zinc-100 text-zinc-600") as string;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium",
        tone || meta,
        className,
      )}
    >
      {children ??
        (invoiceStatuses[status] || operationLabels[status] || status)}
    </span>
  );
}

function Money({
  value,
  className,
}: {
  value: number;
  className?: string;
}) {
  return (
    <span className={cn("whitespace-nowrap tabular-nums", className)}>
      {money(value)}
    </span>
  );
}

function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      className={cn(
        "shrink-0 whitespace-nowrap rounded-full border px-3 py-1 text-xs font-medium transition-colors",
        active
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function SectionCard({
  title,
  icon: Icon,
  action,
  children,
}: {
  title: string;
  icon?: ComponentType<{ className?: string }>;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
      <div className="flex items-center justify-between gap-3 border-b px-4 py-2.5">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          {Icon && <Icon className="size-4 text-muted-foreground" />}
          {title}
        </h2>
        {action}
      </div>
      {children}
    </div>
  );
}

function ColumnHead({
  cols,
  children,
}: {
  cols: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "hidden border-b bg-muted/30 px-4 py-2 text-xs font-medium text-muted-foreground md:grid md:gap-3",
        cols,
      )}
    >
      {children}
    </div>
  );
}

function EmptyState({ text }: { text: string }) {
  return (
    <div className="px-4 py-10 text-center text-sm text-muted-foreground">
      {text}
    </div>
  );
}

function Pagination({
  page,
  pages,
  total,
  pageSize,
  onPage,
}: {
  page: number;
  pages: number;
  total: number;
  pageSize: number;
  onPage: (page: number) => void;
}) {
  if (total <= pageSize) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  return (
    <div className="flex items-center justify-between gap-3 border-t px-4 py-2.5 text-sm text-muted-foreground">
      <span className="tabular-nums">
        {from}–{to} из {total}
      </span>
      <div className="flex items-center gap-1">
        <Button
          size="sm"
          variant="outline"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
        >
          Назад
        </Button>
        <span className="px-1 text-xs tabular-nums">
          стр. {page} из {pages}
        </span>
        <Button
          size="sm"
          variant="outline"
          disabled={page >= pages}
          onClick={() => onPage(page + 1)}
        >
          Вперёд
        </Button>
      </div>
    </div>
  );
}

function KpiGrid({
  items,
}: {
  items: Array<{
    title: string;
    value: string;
    tone?: "danger" | "success" | "neutral";
  }>;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {items.map((item) => (
        <Card key={item.title}>
          <CardContent className="p-4">
            <div className="text-xs font-medium text-muted-foreground">
              {item.title}
            </div>
            <div
              className={cn(
                "mt-1 text-2xl font-semibold tabular-nums",
                item.tone === "danger" && "text-destructive",
                item.tone === "success" && "text-emerald-600",
              )}
            >
              {item.value}
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function ToggleList({
  items,
  selected,
  set,
}: {
  items: Array<{ id: number; name: string }>;
  selected: number[];
  set: (ids: number[]) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {items.map((item) => {
        const active = selected.includes(item.id);
        return (
          <Button
            key={item.id}
            type="button"
            size="sm"
            variant={active ? "default" : "outline"}
            onClick={() =>
              set(
                active
                  ? selected.filter((id) => id !== item.id)
                  : [...selected, item.id],
              )
            }
          >
            {item.name}
          </Button>
        );
      })}
      <span className="self-center text-xs text-muted-foreground">
        Пусто — без ограничений
      </span>
    </div>
  );
}

function Field({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={className}>
      <Label className="mb-2 block">{label}</Label>
      {children}
    </div>
  );
}

function Picker({
  value,
  set,
  placeholder,
  items,
}: {
  value: number;
  set: (v: number) => void;
  placeholder: string;
  items: Array<{ id: number; name: string }>;
}) {
  const selected = items.find((i) => i.id === value);
  return (
    <Select
      value={value ? String(value) : ""}
      onValueChange={(v) => set(Number(v))}
    >
      <SelectTrigger>
        <SelectValue placeholder={placeholder}>{selected?.name}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {items.map((i) => (
          <SelectItem key={i.id} value={String(i.id)}>
            {i.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}