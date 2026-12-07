import { useEffect, type ComponentType, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { CustomSelect } from "@/components/ui/custom-select";

export interface Branch {
  id: number;
  name: string;
}
export interface Pet {
  id: number;
  alias: string;
}
export interface Client {
  id: number;
  fullName: string;
  pets: Pet[];
}
export interface Options {
  branches: Branch[];
  clients: Client[];
  doctors: Array<{ id: number; name: string }>;
  reasons: Array<{ id: number; name: string }>;
  resources: Array<{ id: number; name: string }>;
  warehouses: Array<{ id: string; name: string; branchId: number | null }>;
}
export interface Service {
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
export interface Invoice {
  id: number;
  branchId: number;
  branchName: string;
  clientId: number;
  clientName: string;
  petName: string;
  invoiceDate: string;
  dueDate?: string | null;
  status: string;
  amount: number;
  paidAmount: number;
}
export interface Shift {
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
export interface InvoiceDetail {
  invoice: {
    id: number;
    branchId: number;
    clientId?: number;
    petId?: number | null;
    appointmentId?: number | null;
    doctorId?: number | null;
    branchName?: string;
    clientName?: string;
    petName?: string;
    doctorName?: string;
    invoiceDate?: string;
    dueDate?: string | null;
    status: string;
    amount: number;
    paid_amount: number;
    paidAmount?: number;
    notes: string;
  };
  items: Array<{
    id: number;
    itemType: string;
    referenceId?: number | null;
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
export interface PaymentRow {
  id: number;
  invoiceId: number | null;
  operationType: string;
  amount: number;
  method: string;
  note?: string;
  createdAt: string;
  branchName: string;
  clientName: string;
  petName: string;
  cashierName: string;
}
export interface ReportData {
  from?: string;
  to?: string;
  branchId?: number | null;
  summary: {
    revenue: number;
    refunds: number;
    netRevenue?: number;
    advanceApplied?: number;
    paidInvoices: number;
    billedTotal?: number;
    billedInvoices?: number;
    debt: number;
    debtInvoices: number;
  };
  methods: Array<{ method: string; amount: number }>;
}
export interface ReceiptRow {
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
export interface AdvanceEntryOption {
  id: string;
  branchId: number;
  branchName: string;
  amount: number;
  method: string;
  createdAt: string;
}
export interface AdvanceRow {
  clientId: number;
  clientName: string;
  balance: number;
  updatedAt: string;
  entries?: AdvanceEntryOption[];
}
export interface ShiftOperation {
  id: number;
  invoiceId: number | null;
  operationType: string;
  amount: number;
  method: string;
  note?: string;
  createdAt: string;
}
export interface ShiftReconciliation {
  shiftId: number;
  status: string;
  openingBalance: number;
  expectedCash: number;
  methods: Array<{ method: string; amount: number }>;
  snapshot: {
    expectedCash: number;
    countedCash: number;
    difference: number;
    methods: Array<{ method: string; amount: number }>;
    note: string;
    createdAt: string;
  } | null;
}

export const money = (v: number) =>
  new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency: "RUB",
    maximumFractionDigits: Number.isInteger(Number(v) || 0) ? 0 : 2,
  }).format(Number(v) || 0);

const ruPluralRules = new Intl.PluralRules("ru-RU");
export function pluralRu(
  count: number,
  one: string,
  few: string,
  many: string,
) {
  const n = Math.abs(Math.trunc(count));
  const form = ruPluralRules.select(n);
  const formatted = new Intl.NumberFormat("ru-RU").format(count);
  if (form === "one") return `${formatted} ${one}`;
  if (form === "few") return `${formatted} ${few}`;
  return `${formatted} ${many}`;
}

export function cleanPersonName(name: string | null | undefined) {
  return String(name || "")
    .replace(/^Д-р\s+/i, "")
    .replace(/\s*\([^)]*\)\s*$/, "")
    .trim();
}

export const invoiceStatuses: Record<string, string> = {
  draft: "Черновик",
  open: "Выставлен",
  partial: "Частично оплачен",
  paid: "Оплачен",
  overdue: "Просрочен",
  cancelled: "Отменён",
};

export const operationLabels: Record<string, string> = {
  payment: "Оплата",
  advance: "Аванс",
  refund: "Возврат",
  cancellation: "Отмена",
  adjustment: "Корректировка",
};

export const methodLabels: Record<string, string> = {
  cash: "Наличные",
  card: "Карта",
  sbp: "СБП",
  bank: "Банк",
  advance: "Аванс",
  other: "Другое",
};

export const receiptTypeLabels: Record<string, string> = {
  sale: "Чек продажи",
  refund: "Чек возврата",
  advance: "Чек аванса",
  advance_refund: "Возврат аванса",
};

export async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", ...options });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Ошибка запроса");
  return data;
}

export const request = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export function Money({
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

export type StatusTone = "positive" | "risk" | "neutral";

export function resolveStatusTone(status: string): StatusTone {
  if (["paid", "payment", "active", "open_shift", "succeeded"].includes(status)) {
    return "positive";
  }
  if (["overdue", "refund", "cancelled", "failed"].includes(status)) {
    return "risk";
  }
  return "neutral";
}

export function StatusDot({
  label,
  tone = "neutral",
  className,
}: {
  label: string;
  tone?: StatusTone;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[12.5px] font-medium",
        tone === "positive" && "text-[#0F766E]",
        tone === "risk" && "text-[#B42318]",
        tone === "neutral" && "text-[#525866]",
        className,
      )}
    >
      <span
        className={cn(
          "size-1.5 shrink-0 rounded-full",
          tone === "positive" && "bg-[#0F766E]",
          tone === "risk" && "bg-[#B42318]",
          tone === "neutral" && "bg-[#98A2B3]",
        )}
      />
      {label}
    </span>
  );
}

export function KpiStrip({
  items,
}: {
  items: Array<{
    label: string;
    value: string;
    sublabel?: string;
    tone?: "default" | "positive" | "risk";
  }>;
}) {
  return (
    <div className="grid grid-cols-1 divide-y divide-[#EEF0F3] overflow-hidden rounded-[12px] border border-[#E4E7EC] bg-white sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
      {items.map((item, idx) => (
        <div
          key={item.label}
          className={cn(
            "px-4 py-3.5",
            idx >= 2 && "sm:border-t sm:border-[#EEF0F3] lg:border-t-0",
            idx % 2 === 1 && "sm:border-l sm:border-[#EEF0F3] lg:border-l-0",
          )}
        >
          <div className="text-[12px] font-medium text-[#868C98]">
            {item.label}
          </div>
          <div
            className={cn(
              "mt-1 font-heading text-[22px] leading-tight font-semibold tracking-[-0.02em] tabular-nums",
              item.tone === "risk" && "text-[#B42318]",
              item.tone === "positive" && "text-[#0F766E]",
              (!item.tone || item.tone === "default") && "text-[#111318]",
            )}
          >
            {item.value}
          </div>
          {item.sublabel && (
            <div className="mt-1 text-[12px] text-[#525866] tabular-nums">
              {item.sublabel}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export function Panel({
  title,
  icon: Icon,
  count,
  action,
  children,
  className,
}: {
  title: string;
  icon?: ComponentType<{ className?: string }>;
  count?: number;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "overflow-hidden rounded-[12px] border border-[#E4E7EC] bg-white",
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EEF0F3] px-4 py-3">
        <div className="flex items-center gap-2">
          {Icon && <Icon className="size-4 text-[#868C98]" />}
          <h2 className="font-heading text-[14.5px] font-semibold tracking-[-0.015em] text-[#111318]">
            {title}
          </h2>
          {count !== undefined && (
            <span className="rounded-md bg-[#F2F4F7] px-1.5 py-0.5 text-[11.5px] font-medium text-[#525866] tabular-nums">
              {count}
            </span>
          )}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function FilterChip({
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
      type="button"
      onClick={onClick}
      className={cn(
        "h-8 shrink-0 cursor-pointer whitespace-nowrap rounded-lg border px-2.5 text-[12.5px] font-medium transition-colors",
        active
          ? "border-[#111318] bg-[#111318] text-white"
          : "border-[#E4E7EC] bg-white text-[#525866] hover:bg-[#F9FAFB] hover:text-[#111318]",
      )}
    >
      {children}
    </button>
  );
}

export function BillingSelect({
  value,
  onChange,
  options,
  placeholder,
  disabled,
  className,
  ariaLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
}) {
  return (
    <CustomSelect
      value={value}
      onChange={onChange}
      options={options}
      placeholder={placeholder}
      disabled={disabled}
      className={className}
      ariaLabel={ariaLabel}
    />
  );
}

export function SlideOverDrawer({
  open,
  onClose,
  title,
  subtitle,
  headerActions,
  footer,
  widthClass = "max-w-[520px]",
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: ReactNode;
  headerActions?: ReactNode;
  footer?: ReactNode;
  widthClass?: string;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#111318]/25 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={cn(
          "flex h-dvh max-h-dvh w-full flex-col border-l border-[#E4E7EC] bg-white",
          widthClass,
        )}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[#EEF0F3] px-5 py-4">
          <div className="min-w-0">
            <h2 className="truncate font-heading text-[17px] font-semibold tracking-[-0.02em] text-[#111318]">
              {title}
            </h2>
            {subtitle && (
              <div className="mt-1 flex flex-wrap items-center gap-2 text-[12.5px] text-[#525866]">
                {subtitle}
              </div>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {headerActions}
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть"
              className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg text-[#525866] transition-colors hover:bg-[#F2F4F7] hover:text-[#111318]"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && (
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-[#EEF0F3] bg-[#FAFBFB] px-5 py-3">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

export function Field({
  label,
  hint,
  className,
  children,
}: {
  label: string;
  hint?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={className}>
      <label className="mb-1.5 block text-[12.5px] font-medium text-[#525866]">
        {label}
      </label>
      {children}
      {hint && <p className="mt-1 text-[11.5px] text-[#868C98]">{hint}</p>}
    </div>
  );
}

export function EmptyState({
  text,
  action,
}: {
  text: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2.5 px-4 py-10 text-center">
      <p className="text-[13.5px] text-[#868C98]">{text}</p>
      {action}
    </div>
  );
}

export function Pagination({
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
    <div className="flex items-center justify-between gap-3 border-t border-[#EEF0F3] bg-[#FAFBFB] px-4 py-2.5 text-[12.5px] text-[#525866]">
      <span className="tabular-nums">
        {from}–{to} из {total}
      </span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
          className="h-7 cursor-pointer rounded-md border border-[#E4E7EC] bg-white px-2.5 text-[12px] font-medium text-[#111318] transition-colors hover:bg-[#F9FAFB] disabled:cursor-not-allowed disabled:opacity-45"
        >
          Назад
        </button>
        <span className="px-1 text-[12px] text-[#868C98] tabular-nums">
          {page} / {pages}
        </span>
        <button
          type="button"
          disabled={page >= pages}
          onClick={() => onPage(page + 1)}
          className="h-7 cursor-pointer rounded-md border border-[#E4E7EC] bg-white px-2.5 text-[12px] font-medium text-[#111318] transition-colors hover:bg-[#F9FAFB] disabled:cursor-not-allowed disabled:opacity-45"
        >
          Вперёд
        </button>
      </div>
    </div>
  );
}

export function ToggleList({
  items,
  selected,
  set,
}: {
  items: Array<{ id: number; name: string }>;
  selected: number[];
  set: (ids: number[]) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {items.map((item) => {
        const active = selected.includes(item.id);
        return (
          <button
            key={item.id}
            type="button"
            onClick={() =>
              set(
                active
                  ? selected.filter((id) => id !== item.id)
                  : [...selected, item.id],
              )
            }
            className={cn(
              "h-7 cursor-pointer rounded-md border px-2.5 text-[12px] font-medium transition-colors",
              active
                ? "border-[#111318] bg-[#111318] text-white"
                : "border-[#E4E7EC] bg-white text-[#525866] hover:bg-[#F9FAFB] hover:text-[#111318]",
            )}
          >
            {cleanPersonName(item.name)}
          </button>
        );
      })}
      <span className="text-[11.5px] text-[#868C98]">
        Пусто — без ограничений
      </span>
    </div>
  );
}
