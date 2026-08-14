import { useCallback, useEffect, useState } from "react";
import {
  BarChart3,
  CreditCard,
  FileText,
  LayoutDashboard,
  Loader2,
  Plus,
  ReceiptText,
  Stethoscope,
} from "lucide-react";
import { toast } from "sonner";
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
interface ReceiptRow { id:string; invoiceId:number|null; receiptType:string; status:string; fiscalNumber:string; amount:number; paymentMethod:string; createdAt:string; branchName:string }
interface AdvanceRow { clientId:number; clientName:string; balance:number; updatedAt:string }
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
  const canViewAdvances = has("billing.advances.view"), canManageAdvances = has("billing.advances.manage");
  const canDeposit = has("billing.cash.deposit"), canWithdraw = has("billing.cash.withdraw");
  const canViewPayments = has("billing.payments.view"),
    canViewReports = has("billing.reports.view");
  const [tab, setTab] = useState<
    "today" | "invoices" | "payments" | "services" | "cash" | "reports"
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
  const [receipts,setReceipts]=useState<ReceiptRow[]>([]),[advances,setAdvances]=useState<AdvanceRow[]>([]);
  const [loading, setLoading] = useState(true);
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
  const [advanceOpen,setAdvanceOpen]=useState(false),[advance,setAdvance]=useState({clientId:0,branchId:0,amount:0,method:"card",cashShiftId:0,note:""});
  const [cashAdjustment,setCashAdjustment]=useState({type:"deposit",amount:0,note:""});
  const [selectedShift, setSelectedShift] = useState<Shift | null>(null);
  const [closingShift, setClosingShift] = useState<Shift | null>(null);
  const [closingBalance, setClosingBalance] = useState(0);
  const [differenceNote, setDifferenceNote] = useState("");
  const [shiftOperations, setShiftOperations] = useState<
    Array<{
      id: number;
      invoiceId: number;
      operationType: string;
      amount: number;
      method: string;
      createdAt: string;
    }>
  >([]);
  const [payment, setPayment] = useState({
    amount: 0,
    method: "card",
    note: "",
  });
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [opts, svc, inv, shift, paymentRows, reportData,receiptRows,advanceRows] =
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
          canViewPayments ? api<{items:ReceiptRow[]}>("/api/billing/fiscal/receipts") : Promise.resolve({items:[]}),
          canViewAdvances ? api<{items:AdvanceRow[]}>("/api/billing/advances") : Promise.resolve({items:[]}),
        ]);
      setOptions(opts);
      setServices(svc.items);
      setInvoices(inv.items);
      setShifts(shift.items);
      setPayments(paymentRows.items);
      setReport(reportData);
      setReceipts(receiptRows.items); setAdvances(advanceRows.items);
    } catch (error) {
      toast.error(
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
    load();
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
      setTab(canViewInvoices ? "invoices" : "cash");
    else if (tab === "cash" && !canViewCash)
      setTab(
        canViewInvoices
          ? "invoices"
          : canViewPayments
            ? "payments"
            : "services",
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
          !warehouse.branchId || warehouse.branchId === detail.invoice.branchId)?.id
          || options.warehouses[0]?.id
          || "",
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
        {...request("POST", {amount:refund.amount,reason:refund.note,cashShiftId:openShiftForBranch(invoiceDetail.invoice.branchId)?.id}),headers:{"Content-Type":"application/json","Idempotency-Key":crypto.randomUUID()}},
      );
      await openInvoice(invoiceDetail.invoice.id);
      await load();
      toast.success("Возврат проведён");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Ошибка возврата");
    }
  };
  const openShiftForBranch=(branchId:number)=>shifts.find(item=>item.branchId===branchId&&item.status==="open");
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
      if(payment.method==="advance"){
        await api("/api/billing/advances/apply",{...request("POST",{invoiceId:paying.id,amount:payment.amount}),headers:{"Content-Type":"application/json","Idempotency-Key":crypto.randomUUID()}});
        setPaying(null);await load();toast.success("Аванс применён к счёту");return;
      }
      const shift=openShiftForBranch(paying.branchId);
      if(payment.method==="cash"&&!shift) throw new Error("Для наличной оплаты откройте кассовую смену филиала");
      await api(
        `/api/billing/invoices/${paying.id}/payments`,
        {...request("POST", {...payment,cashShiftId:shift?.id}),headers:{"Content-Type":"application/json","Idempotency-Key":crypto.randomUUID()}},
      );
      setPaying(null);
      await load();
      toast.success("Оплата проведена");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Ошибка оплаты");
    }
  };
  const receiveAdvance=async()=>{try{const shift=openShiftForBranch(advance.branchId);if(advance.method==="cash"&&!shift)throw new Error("Для наличного аванса откройте кассовую смену филиала");await api("/api/billing/advances",{...request("POST",{...advance,cashShiftId:shift?.id}),headers:{"Content-Type":"application/json","Idempotency-Key":crypto.randomUUID()}});setAdvanceOpen(false);await load();toast.success("Аванс принят и чек сформирован");}catch(error){toast.error(error instanceof Error?error.message:"Ошибка аванса")}};
  const adjustCash=async()=>{if(!selectedShift)return;try{await api(`/api/billing/cash-shifts/${selectedShift.id}/adjustments`,request("POST",cashAdjustment));setCashAdjustment({...cashAdjustment,amount:0,note:""});await showShift(selectedShift);await load();toast.success(cashAdjustment.type==="deposit"?"Внесение проведено":"Изъятие проведено");}catch(error){toast.error(error instanceof Error?error.message:"Ошибка кассы")}};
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
    const data = await api<{ items: typeof shiftOperations }>(
      `/api/billing/cash-shifts/${shift.id}/operations`,
    );
    setShiftOperations(data.items);
  };
  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-xl font-semibold">Финансы</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Услуги, счета, оплаты и кассовые смены.
          </p>
        </div>
        {tab === "invoices" && canCreateInvoice && (
          <Button onClick={() => setInvoiceOpen(true)}>
            <Plus />
            Новый счёт
          </Button>
        )}
        {tab === "payments" && canManageAdvances && <Button onClick={()=>{setAdvance({clientId:options.clients[0]?.id||0,branchId:options.branches[0]?.id||0,amount:0,method:"card",cashShiftId:0,note:""});setAdvanceOpen(true)}}><Plus/>Принять аванс</Button>}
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
      <div className="grid gap-4 xl:grid-cols-[210px_minmax(0,1fr)]">
        <Card className="h-fit">
          <CardContent className="space-y-1 p-2">
            <NavButton
              active={tab === "today"}
              icon={LayoutDashboard}
              label="Сегодня"
              onClick={() => setTab("today")}
            />
            <div className="px-3 pb-1 pt-3 text-xs font-medium text-muted-foreground">
              Операции
            </div>
            {canViewInvoices && (
              <NavButton
                active={tab === "invoices"}
                icon={FileText}
                label="Счета"
                onClick={() => setTab("invoices")}
                count={
                  invoices.filter((item) =>
                    ["open", "partial", "overdue"].includes(item.status),
                  ).length
                }
              />
            )}{" "}
            {canViewPayments && (
              <NavButton
                active={tab === "payments"}
                icon={CreditCard}
                label="Оплаты"
                onClick={() => setTab("payments")}
              />
            )}{" "}
            {canViewCash && (
              <NavButton
                active={tab === "cash"}
                icon={ReceiptText}
                label="Кассовые смены"
                onClick={() => setTab("cash")}
              />
            )}
            <div className="px-3 pb-1 pt-3 text-xs font-medium text-muted-foreground">
              Управление
            </div>
            {canViewServices && (
              <NavButton
                active={tab === "services"}
                icon={Stethoscope}
                label="Услуги и цены"
                onClick={() => setTab("services")}
              />
            )}{" "}
            {canViewReports && (
              <NavButton
                active={tab === "reports"}
                icon={BarChart3}
                label="Отчёты"
                onClick={() => setTab("reports")}
              />
            )}
          </CardContent>
        </Card>
        <div className="min-w-0 space-y-4">
          {loading ? (
            <div className="flex h-48 items-center justify-center">
              <Loader2 className="animate-spin" />
            </div>
          ) : tab === "today" ? (
            <TodayView
              invoices={invoices}
              payments={payments}
              shifts={shifts}
              report={report}
              canProcessPayments={canProcessPayments}
              onOpenInvoice={openInvoice}
              onPay={(item) => {
                setPaying(item);
                setPayment({
                  amount: Math.max(0, item.amount - item.paidAmount),
                  method: "card",
                  note: "",
                });
              }}
            />
          ) : tab === "invoices" ? (
            <Card>
              <CardContent className="p-0">
                <div className="divide-y">
                  {invoices.map((item) => (
                    <div
                      key={item.id}
                      className="grid items-center gap-3 p-4 md:grid-cols-[90px_minmax(0,1fr)_140px_130px_auto]"
                    >
                      <div className="font-medium">№{item.id}</div>
                      <div>
                        <div>
                          {item.clientName}
                          {item.petName ? ` · ${item.petName}` : ""}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {item.branchName} ·{" "}
                          {formatClinicDate(item.invoiceDate)}
                        </div>
                      </div>
                      <div>{money(item.amount)}</div>
                      <div>
                        <div>{invoiceStatuses[item.status] || "Неизвестный статус"}</div>
                        <div className="text-xs text-muted-foreground">
                          Оплачено {money(item.paidAmount)}
                        </div>
                      </div>
                      <div className="flex gap-1">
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
                            onClick={() => {
                              setPaying(item);
                              setPayment({
                                amount: Math.max(
                                  0,
                                  item.amount - item.paidAmount,
                                ),
                                method: "card",
                                note: "",
                              });
                            }}
                          >
                            <CreditCard />
                            Оплатить
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          ) : tab === "payments" ? (
            <div className="space-y-4">
            {canViewAdvances&&<Card><CardHeader><CardTitle className="text-sm">Авансы клиентов</CardTitle></CardHeader><CardContent className="p-0"><div className="divide-y">{advances.map(item=><div key={item.clientId} className="flex items-center justify-between gap-3 p-4"><div><b>{item.clientName}</b><p className="text-xs text-muted-foreground">Доступный остаток</p></div><b>{money(item.balance)}</b></div>)}{!advances.length&&<div className="p-6 text-center text-sm text-muted-foreground">Неиспользованных авансов нет</div>}</div></CardContent></Card>}
            <Card>
              <CardContent className="p-0">
                <div className="divide-y">
                  {payments.map((item) => (
                    <div
                      key={item.id}
                      className="grid gap-2 p-4 md:grid-cols-[150px_minmax(0,1fr)_130px_130px_160px]"
                    >
                      <span>{formatClinicDateTime(item.createdAt)}</span>
                      <span>
                        {item.clientName}
                        {item.petName ? ` · ${item.petName}` : ""}
                        <small className="block text-muted-foreground">
                          Счёт №{item.invoiceId} · {item.branchName}
                        </small>
                      </span>
                      <span>
                        {operationLabels[item.operationType] ||
                          item.operationType}
                      </span>
                      <b>{money(item.amount)}</b>
                      <span>
                        {methodLabels[item.method] || "Неизвестный способ"}
                        <small className="block text-muted-foreground">
                          {item.cashierName || "—"}
                        </small>
                      </span>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
            <Card><CardHeader><CardTitle className="text-sm">Фискальные чеки</CardTitle></CardHeader><CardContent className="p-0"><div className="divide-y">{receipts.map(item=><div key={item.id} className="grid gap-2 p-4 text-sm md:grid-cols-[160px_1fr_140px_140px]"><span>{formatClinicDateTime(item.createdAt)}</span><span>{item.receiptType==="refund"?"Чек возврата":item.receiptType==="advance"?"Чек аванса":"Чек продажи"}<small className="block text-muted-foreground">{item.fiscalNumber} · {item.branchName}</small></span><b>{money(item.amount)}</b><span>{item.status==="succeeded"?"Сформирован":"Ошибка"}</span></div>)}{!receipts.length&&<div className="p-6 text-center text-sm text-muted-foreground">Чеков пока нет</div>}</div></CardContent></Card>
            </div>
          ) : tab === "services" ? (
            <Card>
              <CardContent className="p-0">
                <div className="divide-y">
                  {services.map((item) => (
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
                      className="grid w-full items-center gap-3 p-4 text-left hover:bg-muted/40 md:grid-cols-[minmax(0,1fr)_160px_120px_100px]"
                    >
                      <div>
                        <div className="font-medium">{item.name}</div>
                        <div className="text-xs text-muted-foreground">
                          {item.group || "Без группы"}
                          {item.specialization
                            ? ` · ${item.specialization}`
                            : ""}
                        </div>
                      </div>
                      <div>{money(item.basePrice)}</div>
                      <div>{item.durationMinutes} мин</div>
                      <div>
                        {item.status === "active" ? "Активна" : "Архив"}
                      </div>
                    </button>
                  ))}
                </div>
              </CardContent>
            </Card>
          ) : tab === "reports" ? (
            <div className="space-y-4">
              {report && (
                <>
                  <div className="grid gap-4 md:grid-cols-4">
                    <Metric
                      title="Выручка"
                      value={money(report.summary.revenue)}
                    />
                    <Metric
                      title="Возвраты"
                      value={money(report.summary.refunds)}
                    />
                    <Metric
                      title="Задолженность"
                      value={money(report.summary.debt)}
                    />
                    <Metric
                      title="Оплаченных счетов"
                      value={String(report.summary.paidInvoices)}
                    />
                  </div>
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-sm">Способы оплаты</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      {report.methods.map((item) => (
                        <div
                          key={item.method}
                          className="flex justify-between border-b py-2"
                        >
                          <span>
                            {methodLabels[item.method] || "Неизвестный способ"}
                          </span>
                          <b>{money(item.amount)}</b>
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                </>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid gap-4 md:grid-cols-2">
                {options.branches.map((branch) => {
                  const shift = shifts.find(
                    (s) => s.branchId === branch.id && s.status === "open",
                  );
                  return (
                    <Card key={branch.id}>
                      <CardHeader>
                        <CardTitle className="text-sm">{branch.name}</CardTitle>
                      </CardHeader>
                      <CardContent>
                        {shift ? (
                          <div>
                            <div className="text-sm">
                              Смена открыта{" "}
                              {formatClinicDateTime(shift.openedAt)}
                            </div>
                            <div className="mt-2 text-xs text-muted-foreground">
                              Начальный остаток: {money(shift.openingBalance)}
                            </div>
                            {canCloseCash && (
                              <Button
                                className="mt-3"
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
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">
                    История кассовых смен
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  <div className="divide-y">
                    {shifts.map((shift) => (
                      <button
                        key={shift.id}
                        onClick={() => showShift(shift)}
                        className="grid w-full gap-2 p-3 text-left hover:bg-muted/40 md:grid-cols-[150px_1fr_130px_130px]"
                      >
                        <span>
                          Смена №{shift.id} · {shift.branchName}
                        </span>
                        <span>
                          {shift.openedBy || "Ответственный не указан"} ·{" "}
                          {formatClinicDateTime(shift.openedAt)} —{" "}
                          {shift.closedAt
                            ? formatClinicDateTime(shift.closedAt)
                            : "открыта"}
                        </span>
                        <span>
                          {shift.status === "open" ? "Открыта" : "Закрыта"}
                        </span>
                        <span>{money(shift.operationsTotal)}</span>
                      </button>
                    ))}
                  </div>
                </CardContent>
              </Card>
            </div>
          )}
        </div>
      </div>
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
      <Dialog open={advanceOpen} onOpenChange={setAdvanceOpen}><DialogContent><DialogHeader><DialogTitle>Принять аванс</DialogTitle></DialogHeader><div className="space-y-3"><Field label="Клиент"><Picker value={advance.clientId} set={clientId=>setAdvance({...advance,clientId})} placeholder="Выберите клиента" items={options.clients.map(item=>({id:item.id,name:item.fullName}))}/></Field><Field label="Филиал"><Picker value={advance.branchId} set={branchId=>setAdvance({...advance,branchId})} placeholder="Выберите филиал" items={options.branches}/></Field><Field label="Сумма"><Input type="number" min={0.01} value={advance.amount} onChange={e=>setAdvance({...advance,amount:Number(e.target.value)})}/></Field><Field label="Способ оплаты"><Select value={advance.method} onValueChange={method=>method&&setAdvance({...advance,method})}><SelectTrigger><SelectValue>{methodLabels[advance.method]}</SelectValue></SelectTrigger><SelectContent>{["cash","card","sbp","bank","other"].map(method=><SelectItem key={method} value={method}>{methodLabels[method]}</SelectItem>)}</SelectContent></Select></Field><Field label="Комментарий"><Textarea value={advance.note} onChange={e=>setAdvance({...advance,note:e.target.value})}/></Field></div><DialogFooter><Button variant="outline" onClick={()=>setAdvanceOpen(false)}>Отмена</Button><Button onClick={receiveAdvance} disabled={!advance.clientId||!advance.branchId||advance.amount<=0}>Принять и сформировать чек</Button></DialogFooter></DialogContent></Dialog>
      <Dialog
        open={Boolean(paying)}
        onOpenChange={(v) => !v && setPaying(null)}
      >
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
              <div className="divide-y rounded-lg border">
                {invoiceDetail.items.map((item) => (
                  <div
                    key={item.id}
                    className="flex justify-between p-3 text-sm"
                  >
                    <span>
                      {item.name} · {item.quantity} × {money(item.unitPrice)}
                    </span>
                    <b>{money(item.total)}</b>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-3 rounded-lg bg-muted/40 p-3">
                <div>
                  Итого: <b>{money(invoiceDetail.invoice.amount)}</b>
                </div>
                <div>
                  Оплачено: <b>{money(invoiceDetail.invoice.paid_amount)}</b>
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
                      <div><span className="block text-muted-foreground">Выручка</span><b>{money(invoiceDetail.inventoryConsumption.totalRevenue)}</b></div>
                      <div><span className="block text-muted-foreground">Себестоимость</span><b>{money(invoiceDetail.inventoryConsumption.totalCost)}</b></div>
                      <div><span className="block text-muted-foreground">Маржа</span><b>{money(invoiceDetail.inventoryConsumption.totalMargin)}</b></div>
                    </div>
                  </div>
                  {invoiceDetail.inventoryConsumption.items.map((item) => (
                    <p key={item.id} className="mt-2 text-xs text-muted-foreground">
                      {item.warehouseName} · {item.status === "posted" ? "проведено" : "сторнировано"} · {money(item.totalCost)}
                    </p>
                  ))}
                  {!invoiceDetail.inventoryConsumption.items.length && (
                    <p className="mt-2 text-xs text-muted-foreground">
                      Списания ещё не проводились или у услуг нет опубликованных норм.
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
                </div>
              </div>
              {canRefund && invoiceDetail.invoice.paid_amount > 0 && (
                <div className="grid gap-2 sm:grid-cols-2">
                  <Select value={String(refund.paymentId||"")} onValueChange={(value)=>{const op=invoiceDetail.operations.find(item=>item.paymentId===Number(value));setRefund({paymentId:Number(value),amount:Number(op?.refundableAmount||0),note:""})}}><SelectTrigger className="sm:col-span-2"><SelectValue placeholder="Выберите исходную оплату" /></SelectTrigger><SelectContent>{invoiceDetail.operations.filter(op=>op.paymentId&&op.refundableAmount>0).map(op=><SelectItem key={op.paymentId} value={String(op.paymentId)}>{formatClinicDateTime(op.createdAt)} · {methodLabels[op.method]||op.method} · доступно {money(op.refundableAmount)}</SelectItem>)}</SelectContent></Select>
                  <Input
                    type="number"
                    min={0.01}
                    max={invoiceDetail.invoice.paid_amount}
                    value={refund.amount}
                    onChange={(e) =>
                      setRefund({ ...refund, amount: Number(e.target.value) })
                    }
                  />
                  <Input value={refund.note} onChange={e=>setRefund({...refund,note:e.target.value})} placeholder="Причина возврата" />
                  <Button
                    variant="outline"
                    onClick={refundInvoice}
                    disabled={!refund.paymentId||refund.amount <= 0||!refund.note.trim()}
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
                        <Select value={issueWarehouseId} onValueChange={(value) => setIssueWarehouseId(value || "")}>
                          <SelectTrigger className="sm:w-56" aria-label="Склад списания">
                            <SelectValue placeholder="Склад списания" />
                          </SelectTrigger>
                          <SelectContent>
                            {options.warehouses
                              .filter((warehouse) =>
                                !warehouse.branchId || warehouse.branchId === invoiceDetail.invoice.branchId)
                              .map((warehouse) => (
                                <SelectItem key={warehouse.id} value={warehouse.id}>{warehouse.name}</SelectItem>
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
                  <b>{money(selectedShift.openingBalance)}</b>
                </div>
                <div className="rounded-lg bg-muted/40 p-3">
                  Операции
                  <br />
                  <b>{money(selectedShift.operationsTotal)}</b>
                </div>
                <div className="rounded-lg bg-muted/40 p-3">
                  Ожидаемый остаток
                  <br />
                  <b>{money(selectedShift.expectedBalance)}</b>
                </div>
              </div>
              <div className="divide-y rounded-lg border">
                {shiftOperations.map((op) => (
                  <div
                    key={op.id}
                    className="grid grid-cols-[1fr_auto] p-3 text-sm"
                  >
                    <span>
                      {operationLabels[op.operationType] || op.operationType} ·
                      счёт №{op.invoiceId} ·{" "}
                      {methodLabels[op.method] || "Неизвестный способ"}
                      <small className="block text-muted-foreground">
                        {formatClinicDateTime(op.createdAt)}
                      </small>
                    </span>
                    <b>{money(op.amount)}</b>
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
              {selectedShift.status==="open"&&(canDeposit||canWithdraw)&&<div className="grid gap-2 border-t pt-4 sm:grid-cols-3"><Select value={cashAdjustment.type} onValueChange={value=>value&&setCashAdjustment({...cashAdjustment,type:value})}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{canDeposit&&<SelectItem value="deposit">Внесение</SelectItem>}{canWithdraw&&<SelectItem value="withdraw">Изъятие</SelectItem>}</SelectContent></Select><Input type="number" min={0.01} value={cashAdjustment.amount} onChange={e=>setCashAdjustment({...cashAdjustment,amount:Number(e.target.value)})} placeholder="Сумма"/><Input value={cashAdjustment.note} onChange={e=>setCashAdjustment({...cashAdjustment,note:e.target.value})} placeholder="Основание"/><Button className="sm:col-span-3" variant="outline" onClick={adjustCash} disabled={cashAdjustment.amount<=0||!cashAdjustment.note.trim()}>Провести кассовую операцию</Button></div>}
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
                  <b>{money(closingShift.expectedBalance)}</b>
                </div>
                <div className="rounded-lg bg-muted/40 p-3">
                  Расхождение
                  <br />
                  <b>{money(closingBalance - closingShift.expectedBalance)}</b>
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
function Metric({ title, value }: { title: string; value: string }) {
  return (
    <Card>
      <CardContent className="p-4">
        <div className="text-xs text-muted-foreground">{title}</div>
        <div className="mt-1 text-xl font-semibold">{value}</div>
      </CardContent>
    </Card>
  );
}
function NavButton({
  active,
  icon: Icon,
  label,
  onClick,
  count,
}: {
  active: boolean;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  onClick: () => void;
  count?: number;
}) {
  return (
    <button
      onClick={onClick}
      className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium ${active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`}
    >
      <Icon className="size-4" />
      <span className="flex-1">{label}</span>
      {Boolean(count) && (
        <span
          className={`rounded-full px-2 py-0.5 text-xs ${active ? "bg-primary-foreground/15" : "bg-muted text-foreground"}`}
        >
          {count}
        </span>
      )}
    </button>
  );
}
function TodayView({
  invoices,
  payments,
  shifts,
  report,
  canProcessPayments,
  onOpenInvoice,
  onPay,
}: {
  invoices: Invoice[];
  payments: PaymentRow[];
  shifts: Shift[];
  report: ReportData | null;
  canProcessPayments: boolean;
  onOpenInvoice: (id: number) => void;
  onPay: (invoice: Invoice) => void;
}) {
  const attention = invoices.filter((item) =>
    ["open", "partial", "overdue"].includes(item.status),
  );
  const activeShift = shifts.find((item) => item.status === "open");
  const today = new Date().toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-4 p-5">
          <div>
            <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Финансовый день · {today}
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
        </CardContent>
      </Card>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric title="Выручка" value={money(report?.summary.revenue || 0)} />
        <Metric title="Возвраты" value={money(report?.summary.refunds || 0)} />
        <Metric
          title="Задолженность"
          value={money(report?.summary.debt || 0)}
        />
        <Metric title="Требуют внимания" value={String(attention.length)} />
      </div>
      <div className="grid gap-4 2xl:grid-cols-[minmax(0,1.35fr)_minmax(320px,0.65fr)]">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Ожидают расчёта</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y">
              {attention.slice(0, 8).map((item) => (
                <div
                  key={item.id}
                  className="grid items-center gap-3 p-3 sm:grid-cols-[minmax(0,1fr)_120px_auto]"
                >
                  <button
                    className="text-left"
                    onClick={() => onOpenInvoice(item.id)}
                  >
                    <div className="font-medium">
                      {item.clientName}
                      {item.petName ? ` · ${item.petName}` : ""}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      Счёт №{item.id} ·{" "}
                      {invoiceStatuses[item.status] || "Неизвестный статус"}
                    </div>
                  </button>
                  <div className="text-right font-semibold tabular-nums">
                    {money(item.amount - item.paidAmount)}
                  </div>
                  {canProcessPayments && (
                    <Button size="sm" onClick={() => onPay(item)}>
                      Оплатить
                    </Button>
                  )}
                </div>
              ))}
              {!attention.length && (
                <div className="p-8 text-center text-sm text-muted-foreground">
                  Счетов, требующих внимания, нет
                </div>
              )}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Последние операции</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1">
            {payments.slice(0, 8).map((item) => (
              <div
                key={item.id}
                className="flex justify-between gap-3 border-b py-2 text-sm"
              >
                <div>
                  <div>
                    {operationLabels[item.operationType] || item.operationType}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Счёт №{item.invoiceId} ·{" "}
                    {methodLabels[item.method] || "Неизвестный способ"}
                  </div>
                </div>
                <b className="tabular-nums">{money(item.amount)}</b>
              </div>
            ))}
            {!payments.length && (
              <div className="py-8 text-center text-sm text-muted-foreground">
                Операций пока нет
              </div>
            )}
          </CardContent>
        </Card>
      </div>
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
  children: React.ReactNode;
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
