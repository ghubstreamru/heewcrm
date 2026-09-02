export interface StaffMember {
  id: number;
  name: string;
  role: string;
}

export interface PayrollRun {
  id: string;
  period_start?: string;
  period_end?: string;
  periodStart?: string;
  periodEnd?: string;
  status: "draft" | "approved" | "locked" | string;
  total_minor?: number;
  adjustment_minor?: number;
  total: number;
  createdAt?: string;
  created_at?: string;
  approvedAt?: string;
  lockedAt?: string;
}

export interface ShiftDetail {
  intervalId: number | string;
  startsAt: string;
  endsAt: string;
  hours: number;
  weightedHours: number;
  rateVersionId: string;
  amountMinor: number;
}

export interface CommissionDetail {
  invoiceId: number;
  invoiceItemId: number;
  itemName: string;
  itemType: "service" | "product" | string;
  shareBps: number;
  ruleVersionId: string;
  basis: "service" | "product" | "category" | "profit" | string;
  basisMinor: number;
  amountMinor: number;
}

export interface EmployeeDetailSnapshot {
  shiftDetails?: ShiftDetail[];
  commissionDetails?: CommissionDetail[];
}

export interface RunEmployee {
  membershipId: number;
  employeeName: string;
  shift: number;
  commission: number;
  subtotal: number;
  adjustment: number;
  total: number;
  detail: EmployeeDetailSnapshot;
}

export interface AdjustmentItem {
  id: string;
  membershipId: number;
  amount: number;
  amount_minor?: number;
  reason: string;
  created_at: string;
  created_by?: string;
}

export interface PayrollRunDetail {
  run: PayrollRun;
  employees: RunEmployee[];
  adjustments: AdjustmentItem[];
}

export interface RateVersion {
  id: string;
  clinic_id?: number;
  membership_id: number;
  version: number;
  effective_from: string;
  effective_to?: string | null;
  hourly_rate_minor: number;
  shift_rate_minor: number;
  hourlyRate: number;
  shiftRate: number;
  night_start: string;
  night_end: string;
  night_multiplier_bps: number;
  holiday_multiplier_bps: number;
}

export interface CommissionRule {
  id: string;
  clinic_id?: number;
  membership_id: number;
  version: number;
  basis: "service" | "product" | "category" | "profit" | string;
  selector_type: "all" | "service" | "product" | "service_group" | "inventory_category" | string;
  selector_value: string;
  rate_bps: number;
  ratePercent: number;
  effective_from: string;
  effective_to?: string | null;
}

export interface HolidayItem {
  id: string;
  holiday_date: string;
  name: string;
}

export interface InvoiceAttributionItem {
  id: string;
  invoice_id: number;
  invoice_item_id: number;
  membership_id: number;
  share_bps: number;
  item_name: string;
  employee_name: string;
}

export interface InvoiceContextItem {
  invoice_id: number;
  status: string;
  invoice_date: string;
  invoice_item_id: number;
  item_type: string;
  reference_id: number | string;
  name: string;
  total: number;
  attributed_bps: number;
}

export interface PayrollContext {
  staff: StaffMember[];
  rates: RateVersion[];
  rules: CommissionRule[];
  holidays: HolidayItem[];
  invoices: InvoiceContextItem[];
  runs: PayrollRun[];
  services: Array<{ id: number; name: string; service_group?: string }>;
  products: Array<{ id: number | string; name: string; category_id?: number | string }>;
  categories: Array<{ id: number | string; name: string }>;
  serviceGroups: string[];
  attributions: InvoiceAttributionItem[];
}

export const formatMoney = (value: number | null | undefined): string => {
  return new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency: "RUB",
    maximumFractionDigits: 2,
  }).format(value || 0);
};

export const formatMoneyInt = (value: number | null | undefined): string => {
  return new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency: "RUB",
    maximumFractionDigits: 0,
  }).format(value || 0);
};

export const formatDay = (value: string | null | undefined): string => {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(d);
};

export const formatDateTime = (value: string | null | undefined): string => {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
};

export const formatTime = (value: string | null | undefined): string => {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
};

export const STATUS_LABELS: Record<string, string> = {
  draft: "Черновик",
  approved: "Подтверждён",
  locked: "Закрыт",
};

export const BASIS_LABELS: Record<string, string> = {
  service: "Услуги",
  product: "Товары",
  category: "Категория",
  profit: "Чистая прибыль",
};

export const SELECTOR_LABELS: Record<string, string> = {
  all: "Все позиции",
  service: "Конкретная услуга",
  product: "Конкретный товар",
  service_group: "Группа услуг",
  inventory_category: "Категория товаров",
};
