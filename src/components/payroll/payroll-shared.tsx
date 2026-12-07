import { useEffect, type ComponentType, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { CustomSelect } from "@/components/ui/custom-select";

export interface PayrollStaff {
  id: number;
  name: string;
  role: string;
  role_label?: string;
  active?: boolean;
}

export interface PayrollRate {
  id: string;
  membership_id: number;
  version: number;
  effective_from: string;
  effective_to: string | null;
  hourly_rate_minor: number;
  shift_rate_minor: number;
  hourlyRate: number;
  shiftRate: number;
  night_start: string;
  night_end: string;
  night_multiplier_bps: number;
  holiday_multiplier_bps: number;
  created_at: string;
}

export interface PayrollRule {
  id: string;
  membership_id: number;
  version: number;
  basis: "service" | "product" | "category" | "profit";
  selector_type: "all" | "service" | "product" | "service_group" | "inventory_category";
  selector_value: string;
  rate_bps: number;
  ratePercent: number;
  effective_from: string;
  effective_to: string | null;
  created_at: string;
}

export interface PayrollHoliday {
  id: string;
  holiday_date: string;
  name: string;
  created_at?: string;
}

export interface PayrollInvoiceItemOption {
  invoice_id: number;
  status: string;
  invoice_date: string;
  invoice_item_id: number;
  item_type: string;
  reference_id: number | null;
  name: string;
  total: number;
  attributed_bps: number;
}

export interface PayrollAttribution {
  id: string;
  invoice_id: number;
  invoice_item_id: number;
  membership_id: number;
  share_bps: number;
  item_name: string;
  employee_name: string;
}

export interface PayrollRunSummary {
  id: string;
  period_start?: string;
  period_end?: string;
  periodStart?: string;
  periodEnd?: string;
  status: "draft" | "approved" | "locked" | string;
  total: number;
  employeeCount?: number;
  shiftTotal?: number;
  commissionTotal?: number;
  adjustmentTotal?: number;
  created_at?: string;
  approved_at?: string | null;
  locked_at?: string | null;
}

export interface PayrollShiftDetail {
  intervalId: number;
  startsAt: string;
  endsAt: string;
  hours: number;
  weightedHours: number;
  rateVersionId: string;
  amountMinor: number;
}

export interface PayrollCommissionDetail {
  invoiceId: number;
  invoiceItemId: number;
  itemName: string;
  itemType: string;
  shareBps: number;
  ruleVersionId: string;
  basis: string;
  basisMinor: number;
  amountMinor: number;
}

export interface PayrollRunEmployee {
  membershipId: number;
  employeeName: string;
  shift: number;
  commission: number;
  subtotal: number;
  adjustment: number;
  total: number;
  detail: {
    shiftDetails?: PayrollShiftDetail[];
    commissionDetails?: PayrollCommissionDetail[];
    shifts?: number;
    ratePerShiftMinor?: number;
    commissionRateBps?: number;
  };
}

export interface PayrollAdjustment {
  id: string;
  membershipId: number;
  amount: number;
  reason: string;
  created_at: string;
  created_by?: string | null;
}

export interface PayrollRunDetail {
  run: {
    id: string;
    periodStart: string;
    periodEnd: string;
    status: "draft" | "approved" | "locked" | string;
    total: number;
    createdAt?: string;
    approvedAt?: string | null;
    lockedAt?: string | null;
  };
  employees: PayrollRunEmployee[];
  adjustments: PayrollAdjustment[];
}

export interface PayrollContext {
  clinicTimezone?: string;
  staff: PayrollStaff[];
  rates: PayrollRate[];
  rules: PayrollRule[];
  holidays: PayrollHoliday[];
  invoices: PayrollInvoiceItemOption[];
  runs: PayrollRunSummary[];
  services: Array<{ id: number; name: string; service_group?: string | null }>;
  products: Array<{ id: string | number; name: string; category_id?: string | number | null }>;
  categories: Array<{ id: string | number; name: string }>;
  serviceGroups: string[];
  attributions: PayrollAttribution[];
}

export const primaryBtn =
  "inline-flex h-[34px] shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#111318] px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-[#232732] disabled:cursor-not-allowed disabled:opacity-45";

export const tealBtn =
  "inline-flex h-[34px] shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#0F766E] px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-[#0D625B] disabled:cursor-not-allowed disabled:opacity-45";

export const outlineBtn =
  "inline-flex h-[34px] shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#E4E7EC] bg-white px-3 text-[13px] font-medium text-[#111318] transition-colors hover:bg-[#F9FAFB] disabled:cursor-not-allowed disabled:opacity-45";

export const inputCls =
  "h-[34px] w-full rounded-lg border border-[#E4E7EC] bg-white px-3 text-[13px] text-[#111318] placeholder:text-[#868C98] outline-none transition-colors focus:border-[#111318] disabled:cursor-not-allowed disabled:bg-[#F9FAFB] disabled:text-[#868C98]";

const ruPluralRules = new Intl.PluralRules("ru-RU");

export function pluralRu(count: number, one: string, few: string, many: string) {
  const n = Math.abs(Math.trunc(count));
  const form = ruPluralRules.select(n);
  const formatted = new Intl.NumberFormat("ru-RU").format(count);
  if (form === "one") return `${formatted} ${one}`;
  if (form === "few") return `${formatted} ${few}`;
  return `${formatted} ${many}`;
}

export function money(value: number) {
  const num = Number(value) || 0;
  return new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency: "RUB",
    maximumFractionDigits: Number.isInteger(num) ? 0 : 2,
  }).format(num);
}

export function formatPayrollDay(value: string | null | undefined, timeZone?: string) {
  if (!value) return "—";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split("-");
    return `${d}.${m}.${y}`;
  }
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  if (/T23:59:59(\.000)?Z$/.test(value)) {
    const [y, m, d] = value.slice(0, 10).split("-");
    return `${d}.${m}.${y}`;
  }
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    ...(timeZone ? { timeZone } : {}),
  }).format(date);
}

export function formatPayrollDateTime(value: string | null | undefined, timeZone?: string) {
  if (!value) return "—";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    ...(timeZone ? { timeZone } : {}),
  }).format(date);
}

export function formatTimeOnly(value: string | null | undefined, timeZone?: string) {
  if (!value) return "—";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  return new Intl.DateTimeFormat("ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
    ...(timeZone ? { timeZone } : {}),
  }).format(date);
}

export const statusLabels: Record<string, string> = {
  draft: "Черновик",
  approved: "Подтверждён",
  locked: "Закрыт",
};

export const roleLabels: Record<string, string> = {
  clinic_owner: "Владелец клиники",
  owner: "Владелец клиники",
  admin: "Администратор",
  manager: "Управляющий",
  doctor: "Ветеринарный врач",
  registrar: "Регистратор",
  accountant: "Бухгалтер",
  assistant: "Ассистент",
  laboratory: "Лаборант",
};

export function cleanPersonName(name: string | null | undefined) {
  return String(name || "")
    .replace(/^Д-р\s+/i, "")
    .replace(/\s*\([^)]*\)\s*$/, "")
    .trim();
}

export function staffRoleLabel(staff: Pick<PayrollStaff, "role" | "role_label">) {
  if (staff.role_label && staff.role_label.trim()) return staff.role_label.trim();
  return roleLabels[staff.role] || staff.role;
}

export const basisLabels: Record<string, string> = {
  service: "Услуги",
  product: "Товары",
  category: "Категория",
  profit: "Прибыль",
};

export const allowedSelectorsByBasis: Record<string, Array<{ value: string; label: string }>> = {
  service: [
    { value: "all", label: "Все услуги" },
    { value: "service", label: "Конкретная услуга" },
    { value: "service_group", label: "Группа услуг" },
  ],
  product: [
    { value: "all", label: "Все товары" },
    { value: "product", label: "Конкретный товар" },
    { value: "inventory_category", label: "Категория товаров" },
  ],
  category: [
    { value: "service_group", label: "Группа услуг" },
    { value: "inventory_category", label: "Категория товаров" },
  ],
  profit: [
    { value: "all", label: "Все позиции" },
    { value: "service", label: "Конкретная услуга" },
    { value: "product", label: "Конкретный товар" },
    { value: "service_group", label: "Группа услуг" },
    { value: "inventory_category", label: "Категория товаров" },
  ],
};

export function resolveRuleTargetLabel(rule: PayrollRule, context: PayrollContext | null) {
  if (rule.selector_type === "all") {
    if (rule.basis === "service") return "Все услуги";
    if (rule.basis === "product") return "Все товары";
    return "Все позиции";
  }
  if (rule.selector_type === "service") {
    return (
      context?.services.find((item) => String(item.id) === String(rule.selector_value))?.name ||
      "Архивная услуга"
    );
  }
  if (rule.selector_type === "product") {
    return (
      context?.products.find((item) => String(item.id) === String(rule.selector_value))?.name ||
      "Архивный товар"
    );
  }
  if (rule.selector_type === "inventory_category") {
    return (
      context?.categories.find((item) => String(item.id) === String(rule.selector_value))?.name ||
      "Архивная категория"
    );
  }
  return rule.selector_value || "Не указано";
}

export async function payrollApi<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
    ...init,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || "Не удалось выполнить запрос");
  }
  return data as T;
}

export type StatusTone = "positive" | "risk" | "neutral";

export function runStatusTone(status: string): StatusTone {
  if (status === "approved" || status === "locked") return "positive";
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
  columns = 4,
}: {
  items: Array<{
    label: string;
    value: string;
    sublabel?: string;
    tone?: "default" | "positive" | "risk";
  }>;
  columns?: 3 | 4;
}) {
  return (
    <div
      className={cn(
        "grid grid-cols-1 divide-y divide-[#EEF0F3] overflow-hidden rounded-[12px] border border-[#E4E7EC] bg-white sm:grid-cols-2 sm:divide-y-0 lg:divide-x",
        columns === 3 ? "lg:grid-cols-3" : "lg:grid-cols-4",
      )}
    >
      {items.map((item, idx) => (
        <div
          key={item.label}
          className={cn(
            "px-4 py-3.5",
            idx >= 2 && "sm:border-t sm:border-[#EEF0F3] lg:border-t-0",
            idx % 2 === 1 && "sm:border-l sm:border-[#EEF0F3] lg:border-l-0",
          )}
        >
          <div className="text-[12px] font-medium text-[#868C98]">{item.label}</div>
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
            <div className="mt-1 text-[12px] text-[#525866] tabular-nums">{item.sublabel}</div>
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

export function PayrollSelect({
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
              aria-label="Закрыть панель"
              className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg border border-transparent text-[#525866] transition-colors hover:border-[#E4E7EC] hover:bg-[#F9FAFB] hover:text-[#111318]"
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

export function FieldGroup({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label className="block text-[12.5px] font-medium text-[#111318]">{label}</label>
      {children}
      {hint && <p className="text-[11.5px] text-[#868C98]">{hint}</p>}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <div className="font-heading text-[14.5px] font-semibold text-[#111318]">{title}</div>
      {description && (
        <p className="mt-1 max-w-md text-[13px] text-[#525866]">{description}</p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
