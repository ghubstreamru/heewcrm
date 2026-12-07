import { useEffect, type ComponentType, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { CustomSelect } from "@/components/ui/custom-select";
import { formatClinicDate, formatClinicDateTime } from "@/lib/clinic-time";

export type Option = { id: string; code: string; name: string; status: string };
export type Unit = Option & { symbol: string; precision: number };
export type WarehouseOption = Option & {
  branchId: number | null;
  responsibles: Array<{ id: number; name: string }>;
};
export type Supplier = Option & { taxId: string; phone: string; email: string };
export type InventoryOptions = {
  categories: Array<Option & { depletionStrategy: "fefo" | "fifo" }>;
  units: Unit[];
  warehouses: WarehouseOption[];
  suppliers: Supplier[];
  memberships: Array<{ id: number; name: string }>;
  branches: Array<{ id: number; name: string }>;
};

export type Item = {
  id: string;
  code: string;
  name: string;
  categoryId: string;
  categoryName: string;
  depletionStrategy: "fefo" | "fifo";
  barcode: string;
  storageUnitId: string;
  storageUnitName: string;
  storageUnitSymbol: string;
  saleUnitId: string;
  saleUnitName: string;
  saleUnitSymbol: string;
  saleToStorageFactor: number;
  salePrice: number;
  taxRate: number;
  trackBatches: boolean;
  trackSerials: boolean;
  minStock: number;
  quantity: number;
  nearestExpiry: string | null;
  status: "active" | "deactivated";
};

export type ItemBatch = {
  batchId: string;
  batchNumber: string;
  serialNumber: string;
  expiresAt: string | null;
  unitCost: number;
  receivedAt: string;
  warehouseId: string;
  warehouseName: string;
  onHandQuantity: number;
  reservedQuantity: number;
  availableQuantity: number;
};

export type Purchase = {
  id: string;
  documentNumber: string;
  documentDate: string;
  expectedAt: string | null;
  status: "draft" | "posted" | "cancelled";
  supplierId?: string;
  supplierName: string;
  warehouseId?: string;
  warehouseName: string;
  lineCount: number;
  total: number;
  note?: string;
};

export type PurchaseDetail = {
  purchase: {
    id: string;
    supplierId: string;
    warehouseId: string;
    documentNumber: string;
    documentDate: string;
    expectedAt: string | null;
    status: "draft" | "posted" | "cancelled";
    note: string;
    subtotal: number;
    taxTotal: number;
    total: number;
    createdAt: string;
    postedAt: string | null;
  };
  lines: Array<{
    id: string;
    itemId: string;
    itemName: string;
    unit: string;
    quantity: number;
    unitPrice: number;
    taxRate: number;
    batchNumber: string;
    serialNumber: string;
    expiresAt: string | null;
    subtotal: number;
    taxAmount: number;
    total: number;
  }>;
};

export type InventoryAlerts = {
  generatedAt: string;
  expiryDays: number;
  totals: { lowStock: number; expectedReceipts: number; expiry: number };
  lowStock: Array<{
    itemId: string;
    itemName: string;
    unit: string;
    minStock: number;
    onHandQuantity: number;
    expectedPurchaseQuantity: number;
    inTransitQuantity: number;
  }>;
  expectedReceipts: Array<{
    sourceType: "purchase" | "transfer";
    sourceId: string;
    sourceLineId: string;
    documentNumber: string;
    expectedAt: string | null;
    itemId: string;
    itemName: string;
    unit: string;
    quantity: number;
    warehouseId: string;
    warehouseName: string;
    counterpartyName: string;
  }>;
  expiryAlerts: Array<{
    batchId: string;
    batchNumber: string;
    serialNumber: string;
    expiresAt: string;
    quantity: number;
    itemId: string;
    itemName: string;
    unit: string;
    warehouseId: string;
    warehouseName: string;
    daysUntilExpiry: number;
  }>;
};

export type ServiceOption = { id: number; name: string; status: "active" | "archived" };

export type ServiceRecipe = {
  id: string;
  serviceId: number;
  serviceName: string;
  serviceStatus: "active" | "archived";
  version: number;
  status: "draft" | "published" | "deactivated";
  note: string;
  createdAt: string;
  publishedAt: string | null;
  deactivatedAt: string | null;
  createdBy: string;
  publishedBy: string;
  deactivatedBy: string;
  lines: Array<{
    id: string;
    itemId: string;
    itemName: string;
    itemCode: string;
    itemStatus: "active" | "deactivated";
    unit: string;
    quantity: number;
    isRequired: boolean;
    allowSubstitution: boolean;
    note: string;
  }>;
};

export type ConsumptionSourceType = "invoice" | "medical_record" | "vaccination" | "inpatient";
export type ConsumptionSource = {
  id: number | string;
  label: string;
  status: string;
  branchId: number | null;
};

export type ServiceConsumption = {
  id: string;
  sourceType: ConsumptionSourceType;
  sourceId: string;
  sourceLabel: string;
  warehouseId: string;
  warehouseName: string;
  status: "posted" | "reversed";
  totalRevenue: number;
  totalCost: number;
  totalMargin: number;
  reversalReason: string;
  createdBy: string;
  reversedBy: string;
  createdAt: string;
  reversedAt: string | null;
  occurrences: Array<{
    id: string;
    occurrenceType: string;
    occurrenceId: string;
    serviceId: number;
    serviceName: string;
    recipeVersion: number;
    quantity: number;
    revenue: number;
    cost: number;
    margin: number;
    lines: Array<{
      id: string;
      recipeLineId: string;
      originalItemId: string;
      originalItemName: string;
      itemId: string;
      itemName: string;
      itemCode: string;
      requestedQuantity: number;
      consumedQuantity: number;
      required: boolean;
      substituted: boolean;
      unit: string;
      cost: number;
      allocations: Array<{
        id: string;
        batchId: string;
        batchNumber: string;
        serialNumber: string;
        expiresAt: string | null;
        quantity: number;
        unitCost: number;
        cost: number;
        movementId: string;
      }>;
    }>;
  }>;
};

export type ServiceConsumptionPreview = {
  source: {
    id: string;
    type: ConsumptionSourceType;
    label: string;
    status: string;
    branchId: number | null;
    branchName: string;
  };
  warehouse?: { id: string; name: string; branchId: number | null };
  reservation?: { id: string; sourceType: string; sourceId: string } | null;
  existing?: {
    id: string;
    status: "posted" | "reversed";
    totalRevenue: number;
    totalCost: number;
    totalMargin: number;
  } | null;
  consumable: boolean;
  sufficient: boolean;
  warnings: string[];
  totals: { revenue: number; cost: number; margin: number };
  occurrences: Array<{
    occurrenceType: string;
    occurrenceId: string;
    serviceId: number;
    serviceName: string;
    recipeId: string;
    recipeVersion: number;
    quantity: number;
    revenue: number;
    cost: number;
    margin: number;
    lines: Array<{
      recipeLineId: string;
      originalItemId: string;
      originalItemName: string;
      item: {
        id: string;
        name: string;
        code: string;
        unit: string;
        substituted: boolean;
      };
      required: boolean;
      allowSubstitution: boolean;
      requestedQuantity: number;
      consumedQuantity: number;
      shortageQuantity: number;
      strategy: "fefo" | "fifo";
      sufficient: boolean;
      cost: number;
      allocations: Array<{
        batchId: string;
        batchNumber: string;
        serialNumber: string;
        expiresAt: string | null;
        quantity: number;
        unitCost: number;
        cost: number;
      }>;
    }>;
  }>;
};

export type Movement = {
  id: string;
  movementType: "opening" | "receipt" | "reversal";
  quantityDelta: number;
  unitCost: number;
  itemName: string;
  unit: string;
  warehouseId?: string;
  warehouseName: string;
  batchNumber: string;
  serialNumber: string;
  expiresAt: string | null;
  sourceType: string;
  note: string;
  reversesMovementId: string | null;
  isReversed?: boolean;
  actorName: string;
  createdAt: string;
};

export type Transfer = {
  id: string;
  documentNumber: string;
  documentDate: string;
  status: "draft" | "shipped" | "received" | "cancelled";
  note: string;
  discrepancyReason: string;
  cancelReason: string;
  fromWarehouseId: string;
  fromWarehouseName: string;
  toWarehouseId: string;
  toWarehouseName: string;
  createdAt: string;
  shippedAt: string | null;
  receivedAt: string | null;
  cancelledAt: string | null;
  createdBy: string;
  shippedBy: string | null;
  receivedBy: string | null;
  cancelledBy: string | null;
  hasDiscrepancy: boolean;
  lines: Array<{
    id: string;
    itemId: string;
    itemName: string;
    unit: string;
    requestedQuantity: number;
    allocations: Array<{
      id: string;
      batchId: string;
      batchNumber: string;
      serialNumber: string;
      expiresAt: string | null;
      shippedQuantity: number;
      unitCost: number;
      receivedQuantity: number | null;
      varianceQuantity: number | null;
    }>;
  }>;
};

export type DepletionPreview = {
  item: { id: string; name: string; unit: string };
  warehouse: { id: string; name: string };
  strategy: "fefo" | "fifo";
  requestedQuantity: number;
  allocatedQuantity: number;
  shortageQuantity: number;
  sufficient: boolean;
  allocations: Array<{
    batchId: string;
    batchNumber: string;
    serialNumber: string;
    expiresAt: string | null;
    receivedAt: string;
    unitCost: number;
    onHandQuantity: number;
    reservedQuantity: number;
    availableQuantity: number;
    quantity: number;
  }>;
};

export type Reservation = {
  id: string;
  sourceType: "appointment" | "order";
  sourceId: string;
  sourceLabel: string;
  warehouseName: string;
  status: "active" | "released";
  note: string;
  releaseReason: string;
  createdAt: string;
  releasedAt: string | null;
  createdBy: string;
  releasedBy: string | null;
  lines: Array<{
    id: string;
    itemId: string;
    itemName: string;
    unit: string;
    requestedQuantity: number;
    allocations: Array<{
      id: string;
      batchId: string;
      batchNumber: string;
      serialNumber: string;
      expiresAt: string | null;
      quantity: number;
    }>;
  }>;
};

export type ReservationSource = {
  id: number;
  label: string;
  status: string;
  occurredAt: string;
};

export type InventoryCount = {
  id: string;
  documentNumber: string;
  documentDate: string;
  status: "draft" | "counted" | "recount_requested" | "approved" | "cancelled";
  latestRoundNumber: number;
  note: string;
  recountReason: string;
  approvalReason: string;
  cancelReason: string;
  warehouseId: string;
  warehouseName: string;
  createdAt: string;
  countedAt: string | null;
  approvedAt: string | null;
  createdBy: string;
  countedBy: string | null;
  approvedBy: string | null;
  hasVariance: boolean;
  lines: Array<{
    id: string;
    itemId: string;
    itemName: string;
    unit: string;
    trackSerials: boolean;
    batchId: string;
    batchNumber: string;
    serialNumber: string;
    expiresAt: string | null;
    unitCost: number;
    rounds: Array<{
      id: string;
      roundNumber: number;
      note: string;
      submittedAt: string;
      submittedBy: string;
      expectedQuantity: number;
      countedQuantity: number;
      varianceQuantity: number;
      reservedQuantity: number;
    }>;
  }>;
};

export const emptyInventoryOptions: InventoryOptions = {
  categories: [],
  units: [],
  warehouses: [],
  suppliers: [],
  memberships: [],
  branches: [],
};

export async function invApi<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", ...options });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || "Не удалось выполнить операцию");
  return body;
}

export const invJson = (body: unknown, method = "POST"): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export const invMoney = (value: number) =>
  new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency: "RUB",
    maximumFractionDigits: Number.isInteger(Number(value) || 0) ? 0 : 2,
  }).format(Number(value) || 0);

export const invQty = (value: number) =>
  new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 }).format(Number(value) || 0);

export const invDate = (value?: string | null) =>
  value ? formatClinicDate(value) : "—";

export const invDateTime = (value?: string | null) =>
  value ? formatClinicDateTime(value) : "—";

const ruPluralRules = new Intl.PluralRules("ru-RU");
export function pluralRu(count: number, one: string, few: string, many: string) {
  const n = Math.abs(Math.trunc(count));
  const form = ruPluralRules.select(n);
  const formatted = new Intl.NumberFormat("ru-RU").format(count);
  if (form === "one") return `${formatted} ${one}`;
  if (form === "few") return `${formatted} ${few}`;
  return `${formatted} ${many}`;
}

const CYR_MAP: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z",
  и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r",
  с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "ts", ч: "ch", ш: "sh", щ: "sch",
  ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
};

export function generateInternalCode(name: string, prefix = "item"): string {
  const translit = String(name || "")
    .toLowerCase()
    .split("")
    .map((ch) => (ch in CYR_MAP ? CYR_MAP[ch] : ch))
    .join("")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/_+/g, "_");
  const base = translit && /^[a-z]/.test(translit) ? translit : `${prefix}_${translit || "new"}`;
  const trimmed = base.slice(0, 56).replace(/_+$/, "");
  return trimmed.length >= 2 ? trimmed : `${prefix}_${Date.now().toString(36).slice(-4)}`;
}

export const primaryBtn =
  "inline-flex h-[34px] shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#111318] px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-[#232732] disabled:cursor-not-allowed disabled:opacity-45";
export const outlineBtn =
  "inline-flex h-[34px] shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#E4E7EC] bg-white px-3 text-[13px] font-medium text-[#111318] transition-colors hover:bg-[#F9FAFB] disabled:cursor-not-allowed disabled:opacity-45";
export const dangerBtn =
  "inline-flex h-[34px] shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#B42318] px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-[#912018] disabled:cursor-not-allowed disabled:opacity-45";
export const subtleBtn =
  "inline-flex h-8 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-medium text-[#525866] transition-colors hover:bg-[#F2F4F7] hover:text-[#111318] disabled:cursor-not-allowed disabled:opacity-45";

export type InvStatusTone = "positive" | "risk" | "neutral";

export function InvStatusDot({
  label,
  tone = "neutral",
  className,
}: {
  label: string;
  tone?: InvStatusTone;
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

export function InvKpiStrip({
  items,
}: {
  items: Array<{
    label: string;
    value: string;
    sublabel?: string;
    tone?: "default" | "positive" | "risk";
    onClick?: () => void;
  }>;
}) {
  return (
    <div className="grid grid-cols-1 divide-y divide-[#EEF0F3] overflow-hidden rounded-[12px] border border-[#E4E7EC] bg-white sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
      {items.map((item, idx) => {
        const inner = (
          <>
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
          </>
        );
        const cls = cn(
          "px-4 py-3.5 text-left transition-colors",
          idx >= 2 && "sm:border-t sm:border-[#EEF0F3] lg:border-t-0",
          idx % 2 === 1 && "sm:border-l sm:border-[#EEF0F3] lg:border-l-0",
          item.onClick && "cursor-pointer hover:bg-[#FAFBFB]",
        );
        return item.onClick ? (
          <button key={item.label} type="button" onClick={item.onClick} className={cls}>
            {inner}
          </button>
        ) : (
          <div key={item.label} className={cls}>
            {inner}
          </div>
        );
      })}
    </div>
  );
}

export function InvPanel({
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

export function InvFilterChip({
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

export function InvSelect({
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

export function InvField({
  label,
  hint,
  required,
  children,
}: {
  label: string;
  hint?: string;
  required?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label className="block space-y-1.5">
        <span className="block text-[12.5px] font-medium text-[#525866]">
          {label}
          {required && <span className="ml-0.5 text-[#B42318]">*</span>}
        </span>
        {children}
      </label>
      {hint && <p className="text-[11.5px] text-[#868C98]">{hint}</p>}
    </div>
  );
}

export function InvEmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon?: ComponentType<{ className?: string }>;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      {Icon && (
        <div className="mb-3 flex size-10 items-center justify-center rounded-xl border border-[#E4E7EC] bg-[#FAFBFB]">
          <Icon className="size-4.5 text-[#868C98]" />
        </div>
      )}
      <p className="text-[13.5px] font-medium text-[#111318]">{title}</p>
      {description && (
        <p className="mt-1 max-w-md text-[12.5px] text-[#525866]">{description}</p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function InvPagination({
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
          className={cn(outlineBtn, "h-7 px-2.5 text-[12px]")}
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
        >
          Назад
        </button>
        <span className="px-1.5 text-[12px] text-[#868C98] tabular-nums">
          {page} / {pages}
        </span>
        <button
          type="button"
          className={cn(outlineBtn, "h-7 px-2.5 text-[12px]")}
          disabled={page >= pages}
          onClick={() => onPage(page + 1)}
        >
          Вперёд
        </button>
      </div>
    </div>
  );
}

export function InvDrawer({
  open,
  onClose,
  title,
  subtitle,
  headerActions,
  footer,
  widthClass = "max-w-[540px]",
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
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#111318]/30 backdrop-blur-[1px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className={cn(
          "flex h-dvh max-h-dvh w-full flex-col border-l border-[#E4E7EC] bg-white shadow-xl",
          widthClass,
        )}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[#EEF0F3] px-5 py-4">
          <div className="min-w-0">
            <h2 className="font-heading text-[16px] font-semibold tracking-[-0.015em] text-[#111318]">
              {title}
            </h2>
            {subtitle && (
              <div className="mt-0.5 text-[12.5px] text-[#525866]">{subtitle}</div>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {headerActions}
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть"
              className="flex size-8 cursor-pointer items-center justify-center rounded-lg text-[#525866] transition-colors hover:bg-[#F2F4F7] hover:text-[#111318]"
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
