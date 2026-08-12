import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  ArrowDownToLine,
  ArrowRightLeft,
  Bookmark,
  Boxes,
  ClipboardCheck,
  History,
  Loader2,
  ListOrdered,
  PackagePlus,
  PackageCheck,
  PackageMinus,
  Bell,
  ClipboardList,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings2,
  Unlock,
  Warehouse,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/auth-context";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

type Option = { id: string; code: string; name: string; status: string };
type Unit = Option & { symbol: string; precision: number };
type WarehouseOption = Option & {
  branchId: number | null;
  responsibles: Array<{ id: number; name: string }>;
};
type Supplier = Option & { taxId: string; phone: string; email: string };
type InventoryOptions = {
  categories: Array<Option & { depletionStrategy: "fefo" | "fifo" }>;
  units: Unit[];
  warehouses: WarehouseOption[];
  suppliers: Supplier[];
  memberships: Array<{ id: number; name: string }>;
  branches: Array<{ id: number; name: string }>;
};
type Item = {
  id: string;
  code: string;
  name: string;
  categoryId: string;
  categoryName: string;
  depletionStrategy: "fefo" | "fifo";
  barcode: string;
  storageUnitSymbol: string;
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
type Purchase = {
  id: string;
  documentNumber: string;
  documentDate: string;
  expectedAt: string | null;
  status: "draft" | "posted" | "cancelled";
  supplierName: string;
  warehouseName: string;
  lineCount: number;
  total: number;
};
type InventoryAlerts = {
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
type ServiceOption = { id: number; name: string; status: "active" | "archived" };
type ServiceRecipe = {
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
type ConsumptionSourceType = "invoice" | "medical_record" | "vaccination";
type ConsumptionSource = {
  id: number;
  label: string;
  status: string;
  branchId: number | null;
};
type ServiceConsumption = {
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
type ServiceConsumptionPreview = {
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
type Movement = {
  id: string;
  movementType: "opening" | "receipt" | "reversal";
  quantityDelta: number;
  unitCost: number;
  itemName: string;
  unit: string;
  warehouseName: string;
  batchNumber: string;
  serialNumber: string;
  expiresAt: string | null;
  sourceType: string;
  note: string;
  reversesMovementId: string | null;
  actorName: string;
  createdAt: string;
};
type Transfer = {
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
type DepletionPreview = {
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
type Reservation = {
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
type ReservationSource = {
  id: number;
  label: string;
  status: string;
  occurredAt: string;
};
type InventoryCount = {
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

const emptyOptions: InventoryOptions = {
  categories: [],
  units: [],
  warehouses: [],
  suppliers: [],
  memberships: [],
  branches: [],
};

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", ...options });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || "Не удалось выполнить операцию");
  return body;
}

const json = (body: unknown, method = "POST"): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

const money = (value: number) =>
  new Intl.NumberFormat("ru-RU", { style: "currency", currency: "RUB", maximumFractionDigits: 2 }).format(value || 0);

const date = (value?: string | null) =>
  value ? new Intl.DateTimeFormat("ru-RU").format(new Date(value)) : "—";

function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: React.ReactNode;
  hint?: string;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="block space-y-1.5">
        <span className="block">{label}</span>
        {children}
      </Label>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function NativeSelect({
  value,
  onChange,
  children,
  disabled,
}: {
  value: string | number;
  onChange: (value: string) => void;
  children: React.ReactNode;
  disabled?: boolean;
}) {
  return (
    <select
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
    >
      {children}
    </select>
  );
}

export function InventoryPage() {
  const { user } = useAuth();
  const canManage = Boolean(user?.permissions.includes("inventory.manage"));
  const canApprove = Boolean(user?.permissions.includes("inventory.approve"));
  const canViewRecipes = Boolean(user?.permissions.includes("billing.services.view"));
  const canManageRecipes = canManage && Boolean(user?.permissions.includes("billing.services.manage"));
  const canUseAppointmentSource = Boolean(user?.permissions.includes("appointments.view"));
  const canUseOrderSource = Boolean(user?.permissions.includes("billing.invoices.view"));
  const consumptionSourceTypes = [
    user?.permissions.includes("billing.invoices.view") && { value: "invoice" as const, label: "Счёт" },
    user?.permissions.includes("medical_records.view") && { value: "medical_record" as const, label: "Медкарта" },
    user?.permissions.includes("vaccinations.view") && { value: "vaccination" as const, label: "Вакцинация" },
  ].filter(Boolean) as Array<{ value: ConsumptionSourceType; label: string }>;
  const canViewConsumptions = consumptionSourceTypes.length > 0;
  const canManageConsumptions = canManage && Boolean(
    user?.permissions.some((permission) =>
      ["billing.invoices.issue", "medical_records.write", "vaccinations.manage"].includes(permission)),
  );
  const [tab, setTab] = useState<"alerts" | "recipes" | "consumptions" | "items" | "reservations" | "transfers" | "counts" | "purchases" | "movements" | "directories">("alerts");
  const [options, setOptions] = useState<InventoryOptions>(emptyOptions);
  const [items, setItems] = useState<Item[]>([]);
  const [recipeItems, setRecipeItems] = useState<Item[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [movements, setMovements] = useState<Movement[]>([]);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [counts, setCounts] = useState<InventoryCount[]>([]);
  const [alerts, setAlerts] = useState<InventoryAlerts | null>(null);
  const [services, setServices] = useState<ServiceOption[]>([]);
  const [serviceRecipes, setServiceRecipes] = useState<ServiceRecipe[]>([]);
  const [serviceConsumptions, setServiceConsumptions] = useState<ServiceConsumption[]>([]);
  const [query, setQuery] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [itemOpen, setItemOpen] = useState(false);
  const [openingOpen, setOpeningOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [purchaseOpen, setPurchaseOpen] = useState(false);
  const [reservationOpen, setReservationOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferToShip, setTransferToShip] = useState<Transfer | null>(null);
  const [transferToReceive, setTransferToReceive] = useState<Transfer | null>(null);
  const [transferToCancel, setTransferToCancel] = useState<Transfer | null>(null);
  const [transferReceipt, setTransferReceipt] = useState<Array<{ allocationId: string; receivedQuantity: number }>>([]);
  const [transferDiscrepancyReason, setTransferDiscrepancyReason] = useState("");
  const [transferCancelReason, setTransferCancelReason] = useState("");
  const [countOpen, setCountOpen] = useState(false);
  const [countToSubmit, setCountToSubmit] = useState<InventoryCount | null>(null);
  const [countEntries, setCountEntries] = useState<Array<{ lineId: string; countedQuantity: string }>>([]);
  const [countRoundNote, setCountRoundNote] = useState("");
  const [countAction, setCountAction] = useState<{ count: InventoryCount; type: "approve" | "recount" | "cancel" } | null>(null);
  const [countActionReason, setCountActionReason] = useState("");
  const [reservationSources, setReservationSources] = useState<ReservationSource[]>([]);
  const [reservationSourcesLoading, setReservationSourcesLoading] = useState(false);
  const [reservationToRelease, setReservationToRelease] = useState<Reservation | null>(null);
  const [releaseReason, setReleaseReason] = useState("");
  const [directory, setDirectory] = useState<"category" | "unit" | "warehouse" | "supplier" | null>(null);
  const [reverseMovement, setReverseMovement] = useState<Movement | null>(null);
  const [reverseReason, setReverseReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [selectedItem, setSelectedItem] = useState<Item | null>(null);
  const [minStockItem, setMinStockItem] = useState<Item | null>(null);
  const [minStockValue, setMinStockValue] = useState(0);
  const [recipeOpen, setRecipeOpen] = useState(false);
  const [editingRecipe, setEditingRecipe] = useState<ServiceRecipe | null>(null);
  const [recipeAction, setRecipeAction] = useState<{ recipe: ServiceRecipe; type: "publish" | "deactivate" } | null>(null);
  const [recipeActionReason, setRecipeActionReason] = useState("");
  const [consumptionOpen, setConsumptionOpen] = useState(false);
  const [consumptionSources, setConsumptionSources] = useState<ConsumptionSource[]>([]);
  const [consumptionSourcesLoading, setConsumptionSourcesLoading] = useState(false);
  const [consumptionPreview, setConsumptionPreview] = useState<ServiceConsumptionPreview | null>(null);
  const [consumptionPreviewLoading, setConsumptionPreviewLoading] = useState(false);
  const [consumptionPreviewError, setConsumptionPreviewError] = useState("");
  const [consumptionToReverse, setConsumptionToReverse] = useState<ServiceConsumption | null>(null);
  const [consumptionReverseReason, setConsumptionReverseReason] = useState("");
  const [previewWarehouseId, setPreviewWarehouseId] = useState("");
  const [previewQuantity, setPreviewQuantity] = useState(1);
  const [preview, setPreview] = useState<DepletionPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState("");

  const [itemForm, setItemForm] = useState({
    code: "",
    name: "",
    categoryId: "",
    barcode: "",
    storageUnitId: "",
    saleUnitId: "",
    saleToStorageFactor: 1,
    salePrice: 0,
    taxRate: 20,
    trackBatches: true,
    trackSerials: false,
    minStock: 0,
  });
  const [openingForm, setOpeningForm] = useState({
    warehouseId: "",
    quantity: 1,
    unitCost: 0,
    batchNumber: "",
    serialNumber: "",
    expiresAt: "",
    note: "",
  });
  const [directoryForm, setDirectoryForm] = useState({
    code: "",
    name: "",
    depletionStrategy: "fefo",
    symbol: "",
    precision: 0,
    branchId: "",
    responsibleMembershipIds: [] as number[],
    taxId: "",
    phone: "",
    email: "",
  });
  const [purchaseForm, setPurchaseForm] = useState({
    supplierId: "",
    warehouseId: "",
    documentNumber: "",
    documentDate: new Date().toISOString().slice(0, 10),
    expectedAt: "",
    note: "",
    lines: [
      { itemId: "", quantity: 1, unitPrice: 0, taxRate: 20, batchNumber: "", serialNumber: "", expiresAt: "" },
    ],
  });
  const [reservationForm, setReservationForm] = useState({
    sourceType: "appointment" as "appointment" | "order",
    sourceId: "",
    warehouseId: "",
    note: "",
    lines: [{ itemId: "", quantity: 1 }],
  });
  const [transferForm, setTransferForm] = useState({
    documentNumber: "",
    documentDate: new Date().toISOString().slice(0, 10),
    fromWarehouseId: "",
    toWarehouseId: "",
    note: "",
    lines: [{ itemId: "", quantity: 1 }],
  });
  const [countForm, setCountForm] = useState({
    documentNumber: "",
    documentDate: new Date().toISOString().slice(0, 10),
    warehouseId: "",
    note: "",
    itemIds: [] as string[],
  });
  const [recipeForm, setRecipeForm] = useState({
    serviceId: "",
    note: "",
    lines: [{ itemId: "", quantity: 1, isRequired: true, allowSubstitution: false, note: "" }],
  });
  const [consumptionForm, setConsumptionForm] = useState({
    sourceType: (consumptionSourceTypes[0]?.value || "invoice") as ConsumptionSourceType,
    sourceId: "",
    warehouseId: "",
    substitutions: {} as Record<string, string>,
  });

  const load = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const status = showArchived ? "deactivated" : "active";
      const [nextOptions, nextItems, nextAlerts, nextReservations, nextTransfers, nextCounts, nextPurchases, nextMovements, nextServices, nextRecipes, nextRecipeItems, nextConsumptions] = await Promise.all([
        api<InventoryOptions>("/api/inventory/options"),
        api<{ items: Item[] }>(`/api/inventory/items?limit=100&status=${status}&query=${encodeURIComponent(query)}`),
        api<InventoryAlerts>("/api/inventory/alerts?limit=100&expiryDays=30"),
        api<{ items: Reservation[] }>("/api/inventory/reservations?limit=100"),
        api<{ items: Transfer[] }>("/api/inventory/transfers?limit=100"),
        api<{ items: InventoryCount[] }>("/api/inventory/counts?limit=100"),
        api<{ items: Purchase[] }>("/api/inventory/purchases?limit=100"),
        api<{ items: Movement[] }>("/api/inventory/movements?limit=100"),
        canViewRecipes ? api<{ items: ServiceOption[] }>("/api/services?includeArchived=true") : Promise.resolve({ items: [] }),
        canViewRecipes
          ? api<{ items: ServiceRecipe[] }>(`/api/inventory/service-recipes?limit=100${canManageRecipes ? "&includeDraft=true" : ""}`)
          : Promise.resolve({ items: [] }),
        canViewRecipes
          ? api<{ items: Item[] }>("/api/inventory/items?limit=100&status=active")
          : Promise.resolve({ items: [] }),
        canViewConsumptions
          ? api<{ items: ServiceConsumption[] }>("/api/inventory/service-consumptions?limit=100")
          : Promise.resolve({ items: [] }),
      ]);
      setOptions(nextOptions);
      setItems(nextItems.items);
      setAlerts(nextAlerts);
      setReservations(nextReservations.items);
      setTransfers(nextTransfers.items);
      setCounts(nextCounts.items);
      setPurchases(nextPurchases.items);
      setMovements(nextMovements.items);
      setServices(nextServices.items);
      setServiceRecipes(nextRecipes.items);
      setRecipeItems(nextRecipeItems.items);
      setServiceConsumptions(nextConsumptions.items);
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "Не удалось загрузить склад");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [canManageRecipes, canViewConsumptions, canViewRecipes, query, showArchived]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 250);
    return () => window.clearTimeout(timer);
  }, [load]);

  const resetItem = () => {
    const unit = options.units.find((entry) => entry.status === "active");
    const category = options.categories.find((entry) => entry.status === "active");
    setItemForm({
      code: "",
      name: "",
      categoryId: category?.id || "",
      barcode: "",
      storageUnitId: unit?.id || "",
      saleUnitId: unit?.id || "",
      saleToStorageFactor: 1,
      salePrice: 0,
      taxRate: 20,
      trackBatches: true,
      trackSerials: false,
      minStock: 0,
    });
  };

  const run = async (operation: () => Promise<void>, success: string) => {
    setBusy(true);
    try {
      await operation();
      toast.success(success);
      await load(true);
    } catch (nextError) {
      toast.error(nextError instanceof Error ? nextError.message : "Не удалось выполнить операцию");
    } finally {
      setBusy(false);
    }
  };

  const openOpening = (item: Item) => {
    setSelectedItem(item);
    setOpeningForm({
      warehouseId: options.warehouses.find((entry) => entry.status === "active")?.id || "",
      quantity: 1,
      unitCost: 0,
      batchNumber: "",
      serialNumber: "",
      expiresAt: "",
      note: "",
    });
    setOpeningOpen(true);
  };

  const openPreview = (item: Item) => {
    setSelectedItem(item);
    setPreviewWarehouseId(options.warehouses.find((entry) => entry.status === "active")?.id || "");
    setPreviewQuantity(1);
    setPreview(null);
    setPreviewError("");
    setPreviewOpen(true);
  };

  const loadPreview = async () => {
    if (!selectedItem || !previewWarehouseId || previewQuantity <= 0) return;
    setPreviewLoading(true);
    setPreviewError("");
    try {
      const params = new URLSearchParams({
        itemId: selectedItem.id,
        warehouseId: previewWarehouseId,
        quantity: String(previewQuantity),
      });
      setPreview(await api<DepletionPreview>(`/api/inventory/depletion-preview?${params}`));
    } catch (nextError) {
      setPreview(null);
      setPreviewError(nextError instanceof Error ? nextError.message : "Не удалось подобрать партии");
    } finally {
      setPreviewLoading(false);
    }
  };

  const loadReservationSources = async (sourceType: "appointment" | "order") => {
    setReservationSourcesLoading(true);
    try {
      const result = await api<{ items: ReservationSource[] }>(`/api/inventory/reservation-sources?type=${sourceType}`);
      setReservationSources(result.items);
      setReservationForm((current) => ({
        ...current,
        sourceType,
        sourceId: result.items[0] ? String(result.items[0].id) : "",
      }));
    } catch (nextError) {
      setReservationSources([]);
      toast.error(nextError instanceof Error ? nextError.message : "Не удалось загрузить источники резерва");
    } finally {
      setReservationSourcesLoading(false);
    }
  };

  const openReservation = () => {
    const sourceType = canUseAppointmentSource ? "appointment" : "order";
    setReservationForm({
      sourceType,
      sourceId: "",
      warehouseId: options.warehouses.find((entry) => entry.status === "active")?.id || "",
      note: "",
      lines: [{ itemId: "", quantity: 1 }],
    });
    setReservationSources([]);
    setReservationOpen(true);
    void loadReservationSources(sourceType);
  };

  const openTransfer = () => {
    const activeWarehouses = options.warehouses.filter((entry) => entry.status === "active");
    const now = new Date().toISOString();
    setTransferForm({
      documentNumber: `TR-${now.slice(0, 10).replaceAll("-", "")}-${now.slice(11, 19).replaceAll(":", "")}`,
      documentDate: now.slice(0, 10),
      fromWarehouseId: activeWarehouses[0]?.id || "",
      toWarehouseId: activeWarehouses[1]?.id || "",
      note: "",
      lines: [{ itemId: "", quantity: 1 }],
    });
    setTransferOpen(true);
  };

  const openTransferReceipt = (transfer: Transfer) => {
    setTransferToReceive(transfer);
    setTransferReceipt(transfer.lines.flatMap((line) => line.allocations.map((allocation) => ({
      allocationId: allocation.id,
      receivedQuantity: allocation.shippedQuantity,
    }))));
    setTransferDiscrepancyReason("");
  };

  const openCount = () => {
    const now = new Date().toISOString();
    setCountForm({
      documentNumber: `INV-${now.slice(0, 10).replaceAll("-", "")}-${now.slice(11, 19).replaceAll(":", "")}`,
      documentDate: now.slice(0, 10),
      warehouseId: options.warehouses.find((entry) => entry.status === "active")?.id || "",
      note: "",
      itemIds: items.filter((entry) => entry.status === "active" && entry.quantity > 0).map((entry) => entry.id),
    });
    setCountOpen(true);
  };

  const openRecipe = (source?: ServiceRecipe, edit = false) => {
    setEditingRecipe(edit && source ? source : null);
    setRecipeForm({
      serviceId: source ? String(source.serviceId) : String(services.find((entry) => entry.status === "active")?.id || ""),
      note: source?.note || "",
      lines: source?.lines.length
        ? source.lines.map((line) => ({
            itemId: line.itemId,
            quantity: line.quantity,
            isRequired: line.isRequired,
            allowSubstitution: line.allowSubstitution,
            note: line.note,
          }))
        : [{ itemId: "", quantity: 1, isRequired: true, allowSubstitution: false, note: "" }],
    });
    setRecipeOpen(true);
  };

  const loadConsumptionSources = async (nextType: ConsumptionSourceType) => {
    setConsumptionSourcesLoading(true);
    setConsumptionPreview(null);
    setConsumptionPreviewError("");
    try {
      const result = await api<{ items: ConsumptionSource[] }>(
        `/api/inventory/service-consumption-sources?sourceType=${nextType}`,
      );
      setConsumptionSources(result.items);
      const first = result.items[0];
      const matchingWarehouse = options.warehouses.find((warehouse) =>
        warehouse.status === "active"
        && (!first?.branchId || !warehouse.branchId || warehouse.branchId === first.branchId));
      setConsumptionForm((current) => ({
        ...current,
        sourceType: nextType,
        sourceId: first ? String(first.id) : "",
        warehouseId: matchingWarehouse?.id
          || options.warehouses.find((warehouse) => warehouse.status === "active")?.id
          || "",
        substitutions: {},
      }));
    } catch (nextError) {
      setConsumptionSources([]);
      setConsumptionPreviewError(
        nextError instanceof Error ? nextError.message : "Не удалось загрузить источники",
      );
    } finally {
      setConsumptionSourcesLoading(false);
    }
  };

  const openConsumption = () => {
    const nextType = consumptionSourceTypes[0]?.value || "invoice";
    setConsumptionForm({
      sourceType: nextType,
      sourceId: "",
      warehouseId: options.warehouses.find((warehouse) => warehouse.status === "active")?.id || "",
      substitutions: {},
    });
    setConsumptionSources([]);
    setConsumptionPreview(null);
    setConsumptionPreviewError("");
    setConsumptionOpen(true);
    void loadConsumptionSources(nextType);
  };

  const loadConsumptionPreview = async () => {
    if (!consumptionForm.sourceId || !consumptionForm.warehouseId) return;
    setConsumptionPreviewLoading(true);
    setConsumptionPreviewError("");
    try {
      setConsumptionPreview(await api<ServiceConsumptionPreview>(
        "/api/inventory/service-consumptions/preview",
        json(consumptionForm),
      ));
    } catch (nextError) {
      setConsumptionPreview(null);
      setConsumptionPreviewError(
        nextError instanceof Error ? nextError.message : "Не удалось рассчитать списание",
      );
    } finally {
      setConsumptionPreviewLoading(false);
    }
  };

  const postConsumption = () => run(async () => {
    await api("/api/inventory/service-consumptions", json(consumptionForm));
    setConsumptionOpen(false);
    setConsumptionPreview(null);
  }, "Материалы списаны по фактическим партиям");

  const openCountSubmit = (count: InventoryCount) => {
    setCountToSubmit(count);
    setCountEntries(count.lines.map((line) => ({ lineId: line.id, countedQuantity: "" })));
    setCountRoundNote("");
  };

  const latestCountRound = (line: InventoryCount["lines"][number], count: InventoryCount) =>
    line.rounds.find((round) => round.roundNumber === count.latestRoundNumber);

  const purchaseTotal = useMemo(
    () =>
      purchaseForm.lines.reduce(
        (sum, line) => sum + Number(line.quantity || 0) * Number(line.unitPrice || 0) * (1 + Number(line.taxRate || 0) / 100),
        0,
      ),
    [purchaseForm.lines],
  );
  const canReverseConsumption = (consumption: ServiceConsumption) => canManage && Boolean(
    consumption.sourceType === "invoice"
      ? user?.permissions.includes("billing.invoices.cancel")
      : consumption.sourceType === "medical_record"
        ? user?.permissions.includes("medical_records.write")
        : user?.permissions.includes("vaccinations.manage"),
  );
  const inventoryTabs: Array<{ value: typeof tab; label: string; icon: typeof Boxes }> = [
    { value: "alerts", label: `Контроль${alerts && (alerts.totals.lowStock + alerts.totals.expiry) > 0 ? ` · ${alerts.totals.lowStock + alerts.totals.expiry}` : ""}`, icon: Bell },
    ...(canViewRecipes ? [{ value: "recipes" as const, label: "Нормы услуг", icon: ClipboardList }] : []),
    ...(canViewConsumptions ? [{ value: "consumptions" as const, label: "Списания услуг", icon: PackageMinus }] : []),
    { value: "items", label: "Остатки", icon: Boxes },
    { value: "reservations", label: "Резервы", icon: Bookmark },
    { value: "transfers", label: "Перемещения", icon: ArrowRightLeft },
    { value: "counts", label: "Инвентаризации", icon: ClipboardCheck },
    { value: "purchases", label: "Поступления", icon: ArrowDownToLine },
    { value: "movements", label: "Движения", icon: History },
    { value: "directories", label: "Справочники", icon: Settings2 },
  ];

  if (loading) {
    return (
      <div className="flex min-h-[420px] items-center justify-center text-sm text-muted-foreground">
        <Loader2 className="mr-2 size-5 animate-spin" />
        Загружаем склад…
      </div>
    );
  }

  if (error) {
    return (
      <Card className="border-destructive/30">
        <CardContent className="flex min-h-[260px] flex-col items-center justify-center gap-3 text-center">
          <AlertCircle className="size-8 text-destructive" />
          <div>
            <p className="font-medium">Склад временно недоступен</p>
            <p className="mt-1 text-sm text-muted-foreground">{error}</p>
          </div>
          <Button variant="outline" onClick={() => void load()}>
            <RefreshCw />
            Повторить
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
        <div>
          <h1 className="text-xl font-semibold">Склад</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Номенклатура, поступления, партии и неизменяемая история движений.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" disabled={refreshing} onClick={() => void load(true)}>
            <RefreshCw className={cn(refreshing && "animate-spin")} />
            Обновить
          </Button>
          {canManage && (
            <>
              {(canUseAppointmentSource || canUseOrderSource) && (
                <Button variant="outline" size="sm" onClick={openReservation}>
                  <Bookmark />
                  Новый резерв
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={openTransfer} disabled={options.warehouses.filter((entry) => entry.status === "active").length < 2}>
                <ArrowRightLeft />
                Перемещение
              </Button>
              <Button variant="outline" size="sm" onClick={openCount} disabled={!items.some((entry) => entry.status === "active" && entry.quantity > 0)}>
                <ClipboardCheck />
                Инвентаризация
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setPurchaseOpen(true);
                  setPurchaseForm((current) => ({
                    ...current,
                    supplierId: current.supplierId || options.suppliers.find((entry) => entry.status === "active")?.id || "",
                    warehouseId: current.warehouseId || options.warehouses.find((entry) => entry.status === "active")?.id || "",
                  }));
                }}
              >
                <PackagePlus />
                Новая поставка
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  resetItem();
                  setItemOpen(true);
                }}
              >
                <Plus />
                Позиция
              </Button>
            </>
          )}
        </div>
      </div>

      <div className="flex gap-1 overflow-x-auto rounded-lg border bg-card p-1">
        {inventoryTabs.map(({ value, label, icon: Icon }) => (
          <button
            key={value}
            onClick={() => setTab(value)}
            className={cn(
              "flex shrink-0 items-center gap-2 rounded-md px-3 py-2 text-sm font-medium",
              tab === value ? "bg-foreground text-background" : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <Icon className="size-4" />
            {label}
          </button>
        ))}
      </div>

      {tab === "alerts" && alerts && (
        <div className="grid gap-4 xl:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <AlertTriangle className="size-4 text-amber-600" />
                Ниже минимума · {alerts.totals.lowStock}
              </CardTitle>
              <p className="text-xs text-muted-foreground">Фактический clinic-wide ledger без прибавления ожидаемых поставок.</p>
            </CardHeader>
            <CardContent className="space-y-2">
              {alerts.lowStock.map((entry) => (
                <div key={entry.itemId} className="rounded-lg border p-3">
                  <div className="flex items-start justify-between gap-3">
                    <b className="text-sm">{entry.itemName}</b>
                    <span className="text-sm font-semibold tabular-nums text-amber-700">
                      {entry.onHandQuantity.toLocaleString("ru-RU")} / {entry.minStock.toLocaleString("ru-RU")} {entry.unit}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    В draft-поставках: {entry.expectedPurchaseQuantity.toLocaleString("ru-RU")} {entry.unit}
                    {" · "}в пути: {entry.inTransitQuantity.toLocaleString("ru-RU")} {entry.unit}
                  </p>
                </div>
              ))}
              {!alerts.lowStock.length && <div className="py-10 text-center text-sm text-muted-foreground">Все позиции выше заданного минимума</div>}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <PackagePlus className="size-4 text-blue-600" />
                Ожидаемые приходы · {alerts.totals.expectedReceipts}
              </CardTitle>
              <p className="text-xs text-muted-foreground">План не влияет на фактический или доступный остаток.</p>
            </CardHeader>
            <CardContent className="space-y-2">
              {alerts.expectedReceipts.map((entry) => (
                <div key={`${entry.sourceType}:${entry.sourceId}:${entry.sourceLineId}`} className="rounded-lg border p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <b className="text-sm">{entry.itemName}</b>
                      <p className="text-xs text-muted-foreground">
                        {entry.sourceType === "purchase" ? "Поставка" : "Перемещение"} {entry.documentNumber} · {entry.counterpartyName}
                      </p>
                    </div>
                    <span className="font-semibold tabular-nums">{entry.quantity.toLocaleString("ru-RU")} {entry.unit}</span>
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">
                    {entry.warehouseName} · {entry.expectedAt ? `ожидается ${date(entry.expectedAt)}` : entry.sourceType === "transfer" ? "отправлено, ожидает приёмки" : "дата не задана"}
                  </p>
                </div>
              ))}
              {!alerts.expectedReceipts.length && <div className="py-10 text-center text-sm text-muted-foreground">Ожидаемых приходов нет</div>}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <AlertCircle className="size-4 text-destructive" />
                Сроки партий · {alerts.totals.expiry}
              </CardTitle>
              <p className="text-xs text-muted-foreground">Положительный остаток, истёкший или истекающий в ближайшие {alerts.expiryDays} дней.</p>
            </CardHeader>
            <CardContent className="space-y-2">
              {alerts.expiryAlerts.map((entry) => (
                <div key={`${entry.batchId}:${entry.warehouseId}`} className={cn("rounded-lg border p-3", entry.daysUntilExpiry < 0 && "border-destructive/40 bg-destructive/5")}>
                  <div className="flex items-start justify-between gap-3">
                    <b className="text-sm">{entry.itemName}</b>
                    <span className={cn("text-xs font-semibold", entry.daysUntilExpiry < 0 ? "text-destructive" : "text-amber-700")}>
                      {entry.daysUntilExpiry < 0 ? `истёк ${Math.abs(entry.daysUntilExpiry)} дн. назад` : entry.daysUntilExpiry === 0 ? "истекает сегодня" : `${entry.daysUntilExpiry} дн.`}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {entry.serialNumber ? `серия ${entry.serialNumber}` : entry.batchNumber ? `партия ${entry.batchNumber}` : "без номера"} · до {date(entry.expiresAt)}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">{entry.warehouseName} · {entry.quantity.toLocaleString("ru-RU")} {entry.unit}</p>
                </div>
              ))}
              {!alerts.expiryAlerts.length && <div className="py-10 text-center text-sm text-muted-foreground">Партий с близким сроком нет</div>}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "recipes" && canViewRecipes && (
        <Card>
          <CardHeader className="gap-3 border-b sm:flex-row sm:items-start sm:justify-between">
            <div>
              <CardTitle className="text-base">Нормы расхода по услугам</CardTitle>
              <p className="mt-1 max-w-3xl text-xs text-muted-foreground">
                Опубликованная версия задаёт количество в единицах хранения. При проведении услуги система повторно проверяет доступность, выбирает фактические партии по FEFO/FIFO и фиксирует себестоимость.
              </p>
            </div>
            {canManageRecipes && (
              <Button size="sm" onClick={() => openRecipe()}>
                <Plus />
                Новая норма
              </Button>
            )}
          </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y">
              {serviceRecipes.map((recipe) => (
                <div key={recipe.id} className="space-y-3 p-4">
                  <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-start">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <b>{recipe.serviceName}</b>
                        <span className="rounded-full bg-muted px-2 py-1 text-xs">Версия {recipe.version}</span>
                        <span className={cn(
                          "rounded-full px-2 py-1 text-xs",
                          recipe.status === "published" && "bg-emerald-100 text-emerald-800",
                          recipe.status === "draft" && "bg-amber-100 text-amber-800",
                          recipe.status === "deactivated" && "bg-muted text-muted-foreground",
                        )}>
                          {recipe.status === "published" ? "Опубликована" : recipe.status === "draft" ? "Черновик" : "Деактивирована"}
                        </span>
                        {recipe.serviceStatus !== "active" && (
                          <span className="rounded-full bg-muted px-2 py-1 text-xs text-muted-foreground">Услуга в архиве</span>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Создано {new Date(recipe.createdAt).toLocaleString("ru-RU")}
                        {recipe.createdBy ? ` · ${recipe.createdBy}` : ""}
                        {recipe.publishedAt ? ` · опубликовано ${new Date(recipe.publishedAt).toLocaleString("ru-RU")}` : ""}
                      </p>
                      {recipe.note && <p className="mt-2 max-w-3xl text-sm text-muted-foreground">{recipe.note}</p>}
                    </div>
                    {canManageRecipes && (
                      <div className="flex flex-wrap gap-2">
                        {recipe.status === "draft" && (
                          <>
                            <Button variant="outline" size="sm" onClick={() => openRecipe(recipe, true)}>Редактировать</Button>
                            <Button size="sm" onClick={() => {
                              setRecipeAction({ recipe, type: "publish" });
                              setRecipeActionReason("");
                            }}>Опубликовать</Button>
                          </>
                        )}
                        {recipe.status === "published" && (
                          <>
                            <Button variant="outline" size="sm" onClick={() => openRecipe(recipe)}>Новая версия</Button>
                            <Button variant="outline" size="sm" onClick={() => {
                              setRecipeAction({ recipe, type: "deactivate" });
                              setRecipeActionReason("");
                            }}>Деактивировать</Button>
                          </>
                        )}
                        {recipe.status === "draft" && (
                          <Button variant="ghost" size="sm" onClick={() => {
                            setRecipeAction({ recipe, type: "deactivate" });
                            setRecipeActionReason("");
                          }}>Отбросить черновик</Button>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                    {recipe.lines.map((line) => (
                      <div key={line.id} className="rounded-lg border p-3">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <b className="text-sm">{line.itemName}</b>
                            <p className="text-xs text-muted-foreground">{line.itemCode}</p>
                          </div>
                          <span className="font-semibold tabular-nums">{line.quantity.toLocaleString("ru-RU")} {line.unit}</span>
                        </div>
                        <p className="mt-2 text-xs text-muted-foreground">
                          {line.isRequired ? "Обязательная позиция" : "Необязательная позиция"}
                          {" · "}{line.allowSubstitution ? "замена разрешена" : "без замены"}
                        </p>
                        {line.note && <p className="mt-1 text-xs text-muted-foreground">{line.note}</p>}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
              {!serviceRecipes.length && (
                <div className="flex min-h-52 flex-col items-center justify-center gap-2 p-8 text-center">
                  <ClipboardList className="size-8 text-muted-foreground/60" />
                  <p className="font-medium">Норм расхода пока нет</p>
                  <p className="max-w-lg text-sm text-muted-foreground">
                    {canManageRecipes
                      ? "Создайте черновик для активной услуги, проверьте состав и опубликуйте версию."
                      : "Опубликованные нормы появятся здесь после настройки владельцем склада."}
                  </p>
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {tab === "consumptions" && canViewConsumptions && (
        <Card>
          <CardHeader className="gap-3 border-b sm:flex-row sm:items-start sm:justify-between">
            <div>
              <CardTitle className="text-base">Фактические списания по услугам</CardTitle>
              <p className="mt-1 max-w-3xl text-xs text-muted-foreground">
                Документ хранит использованную версию нормы, партии, закупочную стоимость и маржу. Отмена создаёт компенсирующие движения и не удаляет историю.
              </p>
            </div>
            {canManageConsumptions && (
              <Button size="sm" onClick={openConsumption}>
                <PackageMinus />
                Провести списание
              </Button>
            )}
          </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y">
              {serviceConsumptions.map((consumption) => (
                <div key={consumption.id} className="space-y-3 p-4">
                  <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-start">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <b>{consumption.sourceLabel}</b>
                        <span className={cn(
                          "rounded-full px-2 py-1 text-xs",
                          consumption.status === "posted"
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-muted text-muted-foreground",
                        )}>
                          {consumption.status === "posted" ? "Проведено" : "Сторнировано"}
                        </span>
                        <span className="rounded-full bg-muted px-2 py-1 text-xs">
                          {consumption.sourceType === "invoice"
                            ? "Счёт"
                            : consumption.sourceType === "medical_record"
                              ? "Медкарта"
                              : "Вакцинация"}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {consumption.warehouseName} · {new Date(consumption.createdAt).toLocaleString("ru-RU")}
                        {consumption.createdBy ? ` · ${consumption.createdBy}` : ""}
                      </p>
                      {consumption.reversalReason && (
                        <p className="mt-1 text-xs text-muted-foreground">
                          Сторно: {consumption.reversalReason}
                          {consumption.reversedAt ? ` · ${new Date(consumption.reversedAt).toLocaleString("ru-RU")}` : ""}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="grid grid-cols-3 gap-2 text-right text-xs">
                        <div><span className="block text-muted-foreground">Выручка</span><b>{money(consumption.totalRevenue)}</b></div>
                        <div><span className="block text-muted-foreground">Себестоимость</span><b>{money(consumption.totalCost)}</b></div>
                        <div><span className="block text-muted-foreground">Маржа</span><b>{money(consumption.totalMargin)}</b></div>
                      </div>
                      {consumption.status === "posted" && canReverseConsumption(consumption) && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setConsumptionToReverse(consumption);
                            setConsumptionReverseReason("");
                          }}
                        >
                          <RotateCcw />
                          Сторнировать
                        </Button>
                      )}
                    </div>
                  </div>
                  <div className="space-y-2">
                    {consumption.occurrences.map((occurrence) => (
                      <div key={occurrence.id} className="rounded-lg border p-3">
                        <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-start">
                          <div>
                            <b className="text-sm">{occurrence.serviceName}</b>
                            <p className="text-xs text-muted-foreground">
                              Версия нормы {occurrence.recipeVersion} · {occurrence.quantity.toLocaleString("ru-RU")} усл.
                            </p>
                          </div>
                          <p className="text-xs tabular-nums text-muted-foreground">
                            {money(occurrence.revenue)} − {money(occurrence.cost)} = <b className="text-foreground">{money(occurrence.margin)}</b>
                          </p>
                        </div>
                        <div className="mt-3 grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                          {occurrence.lines.map((line) => (
                            <div key={line.id} className="rounded-md bg-muted/40 p-2.5">
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <b className="text-xs">{line.itemName}</b>
                                  <p className="text-[11px] text-muted-foreground">
                                    {line.substituted ? `Замена вместо ${line.originalItemName}` : line.itemCode}
                                  </p>
                                </div>
                                <span className="text-xs font-semibold tabular-nums">
                                  {line.consumedQuantity.toLocaleString("ru-RU")} {line.unit}
                                </span>
                              </div>
                              <p className="mt-1 text-[11px] text-muted-foreground">
                                {line.required ? "Обязательная" : "Необязательная"} · {money(line.cost)}
                              </p>
                              {line.allocations.map((allocation) => (
                                <p key={allocation.id} className="mt-1 text-[11px] text-muted-foreground">
                                  {allocation.serialNumber
                                    ? `серия ${allocation.serialNumber}`
                                    : allocation.batchNumber
                                      ? `партия ${allocation.batchNumber}`
                                      : "без номера"}
                                  {" · "}{allocation.quantity.toLocaleString("ru-RU")} × {money(allocation.unitCost)}
                                </p>
                              ))}
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
              {!serviceConsumptions.length && (
                <div className="flex min-h-52 flex-col items-center justify-center gap-2 p-8 text-center">
                  <PackageMinus className="size-8 text-muted-foreground/60" />
                  <p className="font-medium">Проведённых списаний пока нет</p>
                  <p className="max-w-xl text-sm text-muted-foreground">
                    Выставление счёта и вакцинация проводят опубликованные нормы автоматически. Здесь можно заранее проверить партии или провести источник вручную.
                  </p>
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {tab === "items" && (
        <Card>
          <CardHeader className="gap-3 border-b sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-base">{showArchived ? "Деактивированная номенклатура" : "Фактические остатки"}</CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">Количество рассчитано по ledger, прямое редактирование недоступно.</p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
                <Input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  className="pl-8 sm:w-64"
                  placeholder="Название, код или штрихкод"
                />
              </div>
              <Button variant="outline" size="sm" onClick={() => setShowArchived((value) => !value)}>
                <Archive />
                {showArchived ? "Активные" : "Архив"}
              </Button>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] text-sm">
                <thead className="border-b bg-muted/30 text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 font-medium">Позиция</th>
                    <th className="px-4 py-3 font-medium">Категория</th>
                    <th className="px-4 py-3 text-right font-medium">Остаток</th>
                    <th className="px-4 py-3 text-right font-medium">Минимум</th>
                    <th className="px-4 py-3 font-medium">Учёт</th>
                    <th className="px-4 py-3 font-medium">Ближайший срок</th>
                    <th className="px-4 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {items.map((item) => (
                    <tr key={item.id} className="align-top hover:bg-muted/20">
                      <td className="px-4 py-3">
                        <div className="font-medium">{item.name}</div>
                        <div className="mt-0.5 text-xs text-muted-foreground">
                          {item.code}
                          {item.barcode ? ` · ${item.barcode}` : ""}
                        </div>
                      </td>
                      <td className="px-4 py-3">{item.categoryName}</td>
                      <td className={cn("px-4 py-3 text-right font-semibold tabular-nums", item.quantity <= item.minStock && "text-amber-700")}>
                        {item.quantity.toLocaleString("ru-RU")} {item.storageUnitSymbol}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">{item.minStock.toLocaleString("ru-RU")}</td>
                      <td className="px-4 py-3 text-xs text-muted-foreground">
                        {item.trackSerials ? "Серийный" : item.trackBatches ? "По партиям" : "Без партий"}
                        {item.saleUnitSymbol !== item.storageUnitSymbol && (
                          <span className="block">1 {item.saleUnitSymbol} = {item.saleToStorageFactor} {item.storageUnitSymbol}</span>
                        )}
                      </td>
                      <td className="px-4 py-3">{date(item.nearestExpiry)}</td>
                      <td className="px-4 py-3 text-right">
                        {item.status === "active" && (
                          <div className="flex justify-end gap-1">
                            <Button variant="outline" size="sm" onClick={() => openPreview(item)}>
                              <ListOrdered />
                              Подбор партий
                            </Button>
                            {canManage && <>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => {
                                  setMinStockItem(item);
                                  setMinStockValue(item.minStock);
                                }}
                              >
                                Минимум
                              </Button>
                              <Button variant="outline" size="sm" onClick={() => openOpening(item)}>
                                Начальный остаток
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() =>
                                  void run(
                                    async () => {
                                      await api(`/api/inventory/items/${item.id}/status`, json({ status: "deactivated" }, "PATCH"));
                                    },
                                    "Позиция деактивирована",
                                  )
                                }
                              >
                                Деактивировать
                              </Button>
                            </>}
                          </div>
                        )}
                        {canManage && item.status === "deactivated" && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              void run(
                                async () => {
                                  await api(`/api/inventory/items/${item.id}/status`, json({ status: "active" }, "PATCH"));
                                },
                                "Позиция восстановлена",
                              )
                            }
                          >
                            Восстановить
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!items.length && (
              <div className="flex min-h-52 flex-col items-center justify-center gap-2 p-8 text-center">
                <Boxes className="size-8 text-muted-foreground/60" />
                <p className="font-medium">{showArchived ? "Деактивированных позиций нет" : "Номенклатура пока пуста"}</p>
                <p className="max-w-md text-sm text-muted-foreground">
                  {canManage ? "Создайте первую позицию, затем внесите начальный остаток или проведите поставку." : "Пользователь с правом управления складом ещё не добавил позиции."}
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {tab === "reservations" && (
        <Card>
          <CardHeader className="gap-2 border-b sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-base">Резервы по партиям</CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">
                Активные резервы уменьшают доступность в FEFO/FIFO preview, но не меняют фактический ledger-остаток.
              </p>
            </div>
            {canManage && (canUseAppointmentSource || canUseOrderSource) && (
              <Button size="sm" onClick={openReservation}><Bookmark />Новый резерв</Button>
            )}
          </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y">
              {reservations.map((reservation) => (
                <div key={reservation.id} className="space-y-3 p-4">
                  <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <b>{reservation.sourceLabel}</b>
                        <span className={cn(
                          "rounded-full px-2 py-1 text-xs",
                          reservation.status === "active" ? "bg-blue-100 text-blue-800" : "bg-muted text-muted-foreground",
                        )}>
                          {reservation.status === "active" ? "Активен" : "Освобождён"}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {reservation.warehouseName} · {new Date(reservation.createdAt).toLocaleString("ru-RU")}
                        {reservation.createdBy ? ` · ${reservation.createdBy}` : ""}
                      </p>
                    </div>
                    {canManage && reservation.status === "active" && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setReservationToRelease(reservation);
                          setReleaseReason("");
                        }}
                      >
                        <Unlock />
                        Освободить
                      </Button>
                    )}
                  </div>
                  <div className="grid gap-2 lg:grid-cols-2">
                    {reservation.lines.map((line) => (
                      <div key={line.id} className="rounded-lg border p-3 text-sm">
                        <div className="flex items-center justify-between gap-3">
                          <b>{line.itemName}</b>
                          <b className="tabular-nums">{line.requestedQuantity.toLocaleString("ru-RU")} {line.unit}</b>
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {line.allocations.map((allocation) => (
                            allocation.serialNumber
                              ? `серия ${allocation.serialNumber}: ${allocation.quantity.toLocaleString("ru-RU")}`
                              : `${allocation.batchNumber || "без номера"}: ${allocation.quantity.toLocaleString("ru-RU")}`
                          )).join(" · ")}
                        </p>
                      </div>
                    ))}
                  </div>
                  {reservation.note && <p className="text-sm text-muted-foreground">{reservation.note}</p>}
                  {reservation.status === "released" && (
                    <p className="text-xs text-muted-foreground">
                      Освобождён{reservation.releasedBy ? ` · ${reservation.releasedBy}` : ""}
                      {reservation.releaseReason ? ` · ${reservation.releaseReason}` : ""}
                    </p>
                  )}
                </div>
              ))}
              {!reservations.length && (
                <div className="flex min-h-52 flex-col items-center justify-center gap-2 p-8 text-center">
                  <Bookmark className="size-8 text-muted-foreground/60" />
                  <p className="font-medium">Резервов пока нет</p>
                  <p className="max-w-md text-sm text-muted-foreground">
                    {canManage ? "Создайте резерв под предстоящий приём или заказ." : "Активные и освобождённые резервы появятся здесь."}
                  </p>
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {tab === "transfers" && (
        <Card>
          <CardHeader className="gap-2 border-b sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-base">Перемещения между складами</CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">
                Отправка списывает партии со склада-источника, приёмка ставит фактическое количество на склад назначения.
              </p>
            </div>
            {canManage && (
              <Button size="sm" onClick={openTransfer} disabled={options.warehouses.filter((entry) => entry.status === "active").length < 2}>
                <ArrowRightLeft />
                Новое перемещение
              </Button>
            )}
          </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y">
              {transfers.map((transfer) => (
                <div key={transfer.id} className="space-y-3 p-4">
                  <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-start">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <b>{transfer.documentNumber}</b>
                        <span className={cn(
                          "rounded-full px-2 py-1 text-xs",
                          transfer.status === "received" && !transfer.hasDiscrepancy && "bg-emerald-100 text-emerald-800",
                          transfer.status === "received" && transfer.hasDiscrepancy && "bg-amber-100 text-amber-800",
                          transfer.status === "shipped" && "bg-blue-100 text-blue-800",
                          transfer.status === "draft" && "bg-muted text-foreground",
                          transfer.status === "cancelled" && "bg-muted text-muted-foreground",
                        )}>
                          {transfer.status === "draft" ? "Черновик" : transfer.status === "shipped" ? "В пути" : transfer.status === "cancelled" ? "Отменён" : transfer.hasDiscrepancy ? "Принят с расхождением" : "Принят"}
                        </span>
                      </div>
                      <p className="mt-1 text-sm">{transfer.fromWarehouseName} → {transfer.toWarehouseName}</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {date(transfer.documentDate)} · создано {new Date(transfer.createdAt).toLocaleString("ru-RU")}
                        {transfer.createdBy ? ` · ${transfer.createdBy}` : ""}
                      </p>
                    </div>
                    {canManage && (
                      <div className="flex flex-wrap gap-2">
                        {transfer.status === "draft" && <>
                          <Button size="sm" onClick={() => setTransferToShip(transfer)}>
                            Отправить
                          </Button>
                          <Button variant="outline" size="sm" onClick={() => {
                            setTransferToCancel(transfer);
                            setTransferCancelReason("");
                          }}>
                            Отменить
                          </Button>
                        </>}
                        {transfer.status === "shipped" && (
                          <Button size="sm" onClick={() => openTransferReceipt(transfer)}>
                            <PackageCheck />
                            Принять
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="grid gap-2 lg:grid-cols-2">
                    {transfer.lines.map((line) => (
                      <div key={line.id} className="rounded-lg border p-3 text-sm">
                        <div className="flex items-center justify-between gap-3">
                          <b>{line.itemName}</b>
                          <b className="tabular-nums">{line.requestedQuantity.toLocaleString("ru-RU")} {line.unit}</b>
                        </div>
                        {line.allocations.length > 0 && (
                          <div className="mt-2 space-y-1 text-xs text-muted-foreground">
                            {line.allocations.map((allocation) => (
                              <p key={allocation.id}>
                                {allocation.serialNumber ? `серия ${allocation.serialNumber}` : allocation.batchNumber ? `партия ${allocation.batchNumber}` : "без номера"}
                                {" · отправлено "}
                                {allocation.shippedQuantity.toLocaleString("ru-RU")} {line.unit}
                                {allocation.receivedQuantity !== null && (
                                  <> · принято {allocation.receivedQuantity.toLocaleString("ru-RU")} {line.unit}
                                    {allocation.varianceQuantity ? ` · расхождение ${allocation.varianceQuantity.toLocaleString("ru-RU")}` : ""}
                                  </>
                                )}
                              </p>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                  {transfer.note && <p className="text-sm text-muted-foreground">{transfer.note}</p>}
                  {transfer.discrepancyReason && (
                    <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                      Причина расхождения: {transfer.discrepancyReason}
                    </p>
                  )}
                  {transfer.cancelReason && <p className="text-xs text-muted-foreground">Причина отмены: {transfer.cancelReason}</p>}
                </div>
              ))}
              {!transfers.length && (
                <div className="flex min-h-52 flex-col items-center justify-center gap-2 p-8 text-center">
                  <ArrowRightLeft className="size-8 text-muted-foreground/60" />
                  <p className="font-medium">Перемещений пока нет</p>
                  <p className="max-w-md text-sm text-muted-foreground">
                    {canManage
                      ? options.warehouses.filter((entry) => entry.status === "active").length < 2
                        ? "Для перемещения нужны минимум два активных склада."
                        : "Создайте черновик, затем отдельно подтвердите отправку и приёмку."
                      : "Отправленные и завершённые перемещения появятся здесь."}
                  </p>
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {tab === "counts" && (
        <Card>
          <CardHeader className="gap-2 border-b sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-base">Инвентаризации</CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">
                Каждый подсчёт сохраняется отдельным раундом. Расхождение меняет ledger только после подтверждения.
              </p>
            </div>
            {canManage && (
              <Button size="sm" onClick={openCount} disabled={!items.some((entry) => entry.status === "active" && entry.quantity > 0)}>
                <ClipboardCheck />
                Новая инвентаризация
              </Button>
            )}
          </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y">
              {counts.map((count) => (
                <div key={count.id} className="space-y-3 p-4">
                  <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-start">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <b>{count.documentNumber}</b>
                        <span className={cn(
                          "rounded-full px-2 py-1 text-xs",
                          count.status === "approved" && "bg-emerald-100 text-emerald-800",
                          count.status === "counted" && "bg-blue-100 text-blue-800",
                          count.status === "recount_requested" && "bg-amber-100 text-amber-900",
                          count.status === "draft" && "bg-muted text-foreground",
                          count.status === "cancelled" && "bg-muted text-muted-foreground",
                        )}>
                          {count.status === "draft"
                            ? "Черновик"
                            : count.status === "counted"
                              ? count.hasVariance ? "Ожидает approval · есть variance" : "Ожидает approval"
                              : count.status === "recount_requested"
                                ? "Нужен повторный пересчёт"
                                : count.status === "approved"
                                  ? count.hasVariance ? "Подтверждена с корректировкой" : "Подтверждена"
                                  : "Отменена"}
                        </span>
                      </div>
                      <p className="mt-1 text-sm">{count.warehouseName} · {date(count.documentDate)}</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Создано {new Date(count.createdAt).toLocaleString("ru-RU")}
                        {count.createdBy ? ` · ${count.createdBy}` : ""}
                        {count.latestRoundNumber ? ` · раунд ${count.latestRoundNumber}` : ""}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {canManage && ["draft", "recount_requested"].includes(count.status) && (
                        <Button size="sm" onClick={() => openCountSubmit(count)}>
                          {count.status === "draft" ? "Внести подсчёт" : "Внести пересчёт"}
                        </Button>
                      )}
                      {canManage && count.status === "draft" && (
                        <Button variant="outline" size="sm" onClick={() => {
                          setCountAction({ count, type: "cancel" });
                          setCountActionReason("");
                        }}>
                          Отменить
                        </Button>
                      )}
                      {canApprove && count.status === "counted" && (
                        <>
                          <Button size="sm" onClick={() => {
                            setCountAction({ count, type: "approve" });
                            setCountActionReason("");
                          }}>
                            Подтвердить
                          </Button>
                          <Button variant="outline" size="sm" onClick={() => {
                            setCountAction({ count, type: "recount" });
                            setCountActionReason("");
                          }}>
                            Запросить пересчёт
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="grid gap-2 lg:grid-cols-2">
                    {count.lines.map((line) => {
                      const latest = latestCountRound(line, count);
                      return (
                        <div key={line.id} className="rounded-lg border p-3 text-sm">
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <b>{line.itemName}</b>
                              <p className="mt-1 text-xs text-muted-foreground">
                                {line.serialNumber ? `Серия ${line.serialNumber}` : line.batchNumber ? `Партия ${line.batchNumber}` : "Без номера партии"}
                                {line.expiresAt ? ` · до ${date(line.expiresAt)}` : ""}
                              </p>
                            </div>
                            {latest && (
                              <div className="text-right tabular-nums">
                                <b>{latest.countedQuantity.toLocaleString("ru-RU")} {line.unit}</b>
                                <p className={cn("text-xs", Math.abs(latest.varianceQuantity) > 0.0000001 ? "text-amber-700" : "text-muted-foreground")}>
                                  ожидалось {latest.expectedQuantity.toLocaleString("ru-RU")}
                                  {" · "}
                                  variance {latest.varianceQuantity > 0 ? "+" : ""}{latest.varianceQuantity.toLocaleString("ru-RU")}
                                </p>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {count.note && <p className="text-sm text-muted-foreground">{count.note}</p>}
                  {count.recountReason && count.status === "recount_requested" && (
                    <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                      Причина пересчёта: {count.recountReason}
                    </p>
                  )}
                  {count.approvalReason && <p className="text-xs text-muted-foreground">Основание approval: {count.approvalReason}</p>}
                  {count.cancelReason && <p className="text-xs text-muted-foreground">Причина отмены: {count.cancelReason}</p>}
                </div>
              ))}
              {!counts.length && (
                <div className="flex min-h-52 flex-col items-center justify-center gap-2 p-8 text-center">
                  <ClipboardCheck className="size-8 text-muted-foreground/60" />
                  <p className="font-medium">Инвентаризаций пока нет</p>
                  <p className="max-w-md text-sm text-muted-foreground">
                    {canManage ? "Создайте документ по складу и выберите позиции для фактического подсчёта." : "Завершённые и ожидающие решения документы появятся здесь."}
                  </p>
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {tab === "purchases" && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Приходные документы</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y">
              {purchases.map((purchase) => (
                <div key={purchase.id} className="grid gap-3 p-4 md:grid-cols-[1fr_1fr_140px_160px_auto] md:items-center">
                  <div>
                    <p className="font-medium">{purchase.documentNumber}</p>
                    <p className="text-xs text-muted-foreground">{date(purchase.documentDate)} · {purchase.lineCount} поз.</p>
                    {purchase.expectedAt && <p className="text-xs text-muted-foreground">Ожидается {date(purchase.expectedAt)}</p>}
                  </div>
                  <div>
                    <p>{purchase.supplierName}</p>
                    <p className="text-xs text-muted-foreground">{purchase.warehouseName}</p>
                  </div>
                  <span className={cn(
                    "w-fit rounded-full px-2 py-1 text-xs",
                    purchase.status === "posted" && "bg-emerald-100 text-emerald-800",
                    purchase.status === "draft" && "bg-amber-100 text-amber-800",
                    purchase.status === "cancelled" && "bg-muted text-muted-foreground",
                  )}>
                    {purchase.status === "posted" ? "Проведён" : purchase.status === "draft" ? "Черновик" : "Отменён"}
                  </span>
                  <b className="tabular-nums">{money(purchase.total)}</b>
                  {canManage && purchase.status === "draft" && (
                    <div className="flex gap-1 md:justify-end">
                      <Button
                        size="sm"
                        onClick={() =>
                          void run(
                            async () => {
                              await api(`/api/inventory/purchases/${purchase.id}/post`, { method: "POST" });
                            },
                            "Поставка проведена, движения созданы",
                          )
                        }
                      >
                        Провести
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          void run(
                            async () => {
                              await api(`/api/inventory/purchases/${purchase.id}/cancel`, json({ reasonCode: "user_cancelled" }));
                            },
                            "Черновик отменён",
                          )
                        }
                      >
                        Отменить
                      </Button>
                    </div>
                  )}
                </div>
              ))}
              {!purchases.length && <div className="p-10 text-center text-sm text-muted-foreground">Поставок пока нет</div>}
            </div>
          </CardContent>
        </Card>
      )}

      {tab === "movements" && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Неизменяемый журнал движений</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-sm">
                <thead className="border-b bg-muted/30 text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 font-medium">Дата</th>
                    <th className="px-4 py-3 font-medium">Позиция</th>
                    <th className="px-4 py-3 font-medium">Склад / партия</th>
                    <th className="px-4 py-3 text-right font-medium">Изменение</th>
                    <th className="px-4 py-3 font-medium">Источник</th>
                    <th className="px-4 py-3 font-medium">Автор</th>
                    <th className="px-4 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {movements.map((movement) => (
                    <tr key={movement.id} className="align-top">
                      <td className="px-4 py-3 whitespace-nowrap">{new Date(movement.createdAt).toLocaleString("ru-RU")}</td>
                      <td className="px-4 py-3 font-medium">{movement.itemName}</td>
                      <td className="px-4 py-3">
                        {movement.warehouseName}
                        <span className="block text-xs text-muted-foreground">
                          {movement.serialNumber ? `серия ${movement.serialNumber}` : movement.batchNumber ? `партия ${movement.batchNumber}` : "без партии"}
                          {movement.expiresAt ? ` · до ${date(movement.expiresAt)}` : ""}
                        </span>
                      </td>
                      <td className={cn("px-4 py-3 text-right font-semibold tabular-nums", movement.quantityDelta > 0 ? "text-emerald-700" : "text-destructive")}>
                        {movement.quantityDelta > 0 ? "+" : ""}{movement.quantityDelta.toLocaleString("ru-RU")} {movement.unit}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {movement.sourceType === "inventory_count_approval"
                          ? "Инвентаризация · variance"
                          : movement.sourceType === "transfer_shipment"
                          ? "Перемещение · отправка"
                          : movement.sourceType === "transfer_receipt"
                            ? "Перемещение · приёмка"
                            : movement.movementType === "opening"
                              ? "Начальный остаток"
                              : movement.movementType === "receipt"
                                ? "Поставка"
                                : "Сторно"}
                        {movement.note && <span className="block max-w-64 text-muted-foreground">{movement.note}</span>}
                      </td>
                      <td className="px-4 py-3">{movement.actorName || "Система"}</td>
                      <td className="px-4 py-3 text-right">
                        {canManage && movement.movementType !== "reversal" && !movement.sourceType.startsWith("transfer_") && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setReverseMovement(movement);
                              setReverseReason("");
                            }}
                          >
                            <RotateCcw />
                            Сторно
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!movements.length && <div className="p-10 text-center text-sm text-muted-foreground">Движений пока нет</div>}
          </CardContent>
        </Card>
      )}

      {tab === "directories" && (
        <div className="grid gap-4 xl:grid-cols-2">
          <DirectoryCard
            title="Категории"
            action={canManage ? () => setDirectory("category") : undefined}
            items={options.categories.map((entry) => ({
              id: entry.id,
              title: entry.name,
              secondary: `${entry.code} · ${entry.depletionStrategy.toUpperCase()}`,
              status: entry.status,
              control: canManage ? (
                <NativeSelect
                  value={entry.depletionStrategy}
                  onChange={(value) =>
                    void run(
                      async () => {
                        await api(
                          `/api/inventory/categories/${entry.id}/depletion-strategy`,
                          json({ depletionStrategy: value }, "PATCH"),
                        );
                      },
                      `Стратегия ${value.toUpperCase()} сохранена`,
                    )
                  }
                  disabled={busy}
                >
                  <option value="fefo">FEFO · ближайший срок</option>
                  <option value="fifo">FIFO · ранняя поставка</option>
                </NativeSelect>
              ) : undefined,
            }))}
          />
          <DirectoryCard
            title="Единицы измерения"
            action={canManage ? () => setDirectory("unit") : undefined}
            items={options.units.map((entry) => ({
              id: entry.id,
              title: `${entry.name} (${entry.symbol})`,
              secondary: `${entry.code} · знаков после запятой: ${entry.precision}`,
              status: entry.status,
            }))}
          />
          <DirectoryCard
            title="Склады и ответственные"
            action={canManage ? () => setDirectory("warehouse") : undefined}
            items={options.warehouses.map((entry) => ({
              id: entry.id,
              title: entry.name,
              secondary: `${entry.code}${entry.responsibles.length ? ` · ${entry.responsibles.map((person) => person.name).join(", ")}` : " · ответственные не назначены"}`,
              status: entry.status,
            }))}
          />
          <DirectoryCard
            title="Поставщики"
            action={canManage ? () => setDirectory("supplier") : undefined}
            items={options.suppliers.map((entry) => ({
              id: entry.id,
              title: entry.name,
              secondary: `${entry.code}${entry.taxId ? ` · ИНН ${entry.taxId}` : ""}${entry.phone ? ` · ${entry.phone}` : ""}`,
              status: entry.status,
            }))}
          />
        </div>
      )}

      <Dialog open={countOpen} onOpenChange={setCountOpen}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Новая инвентаризация</DialogTitle>
            <DialogDescription>
              Выберите склад и позиции. В документ попадут все партии с фактическим положительным остатком на выбранном складе.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Номер документа">
              <Input value={countForm.documentNumber} onChange={(event) => setCountForm({ ...countForm, documentNumber: event.target.value })} />
            </Field>
            <Field label="Дата">
              <Input type="date" value={countForm.documentDate} onChange={(event) => setCountForm({ ...countForm, documentDate: event.target.value })} />
            </Field>
            <Field label="Склад">
              <NativeSelect value={countForm.warehouseId} onChange={(value) => setCountForm({ ...countForm, warehouseId: value })}>
                <option value="">Выберите склад</option>
                {options.warehouses.filter((entry) => entry.status === "active").map((entry) => (
                  <option key={entry.id} value={entry.id}>{entry.name}</option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Комментарий">
              <Input value={countForm.note} onChange={(event) => setCountForm({ ...countForm, note: event.target.value })} />
            </Field>
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-3">
              <Label>Позиции</Label>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setCountForm({
                  ...countForm,
                  itemIds: countForm.itemIds.length ? [] : items.filter((entry) => entry.status === "active" && entry.quantity > 0).map((entry) => entry.id),
                })}
              >
                {countForm.itemIds.length ? "Снять выбор" : "Выбрать все"}
              </Button>
            </div>
            <div className="grid max-h-64 gap-2 overflow-y-auto rounded-lg border p-3 sm:grid-cols-2">
              {items.filter((entry) => entry.status === "active" && entry.quantity > 0).map((item) => (
                <label key={item.id} className="flex cursor-pointer items-start gap-2 rounded-md p-2 hover:bg-muted">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-4"
                    checked={countForm.itemIds.includes(item.id)}
                    onChange={(event) => setCountForm({
                      ...countForm,
                      itemIds: event.target.checked
                        ? [...countForm.itemIds, item.id]
                        : countForm.itemIds.filter((id) => id !== item.id),
                    })}
                  />
                  <span className="text-sm">
                    <b className="block">{item.name}</b>
                    <span className="text-xs text-muted-foreground">{item.quantity.toLocaleString("ru-RU")} {item.storageUnitSymbol} во всех складах</span>
                  </span>
                </label>
              ))}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCountOpen(false)}>Отмена</Button>
            <Button
              disabled={busy || !countForm.documentNumber.trim() || !countForm.documentDate || !countForm.warehouseId || !countForm.itemIds.length}
              onClick={() => void run(async () => {
                await api("/api/inventory/counts", json(countForm));
                setCountOpen(false);
                setTab("counts");
              }, "Черновик инвентаризации создан")}
            >
              {busy && <Loader2 className="animate-spin" />}
              Создать документ
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(countToSubmit)} onOpenChange={(open) => !open && setCountToSubmit(null)}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>
              {countToSubmit?.status === "recount_requested" ? "Повторный пересчёт" : "Фактический подсчёт"} · {countToSubmit?.documentNumber}
            </DialogTitle>
            <DialogDescription>
              Внесите количество по каждой партии. Ожидаемый остаток будет снят из ledger атомарно при отправке.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {countToSubmit?.lines.map((line) => {
              const entry = countEntries.find((candidate) => candidate.lineId === line.id);
              return (
                <div key={line.id} className="grid gap-3 rounded-lg border p-3 sm:grid-cols-[1fr_190px] sm:items-end">
                  <div>
                    <b className="text-sm">{line.itemName}</b>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {line.serialNumber ? `Серия ${line.serialNumber}` : line.batchNumber ? `Партия ${line.batchNumber}` : "Без номера партии"}
                      {line.expiresAt ? ` · до ${date(line.expiresAt)}` : ""}
                    </p>
                  </div>
                  <Field label={`Фактически, ${line.unit}`} hint={line.trackSerials ? "Для серийной позиции: 0 или 1." : undefined}>
                    <Input
                      type="number"
                      min="0"
                      max={line.trackSerials ? 1 : undefined}
                      step={line.trackSerials ? 1 : 0.001}
                      value={entry?.countedQuantity ?? ""}
                      onChange={(event) => setCountEntries((current) => current.map((candidate) => (
                        candidate.lineId === line.id ? { ...candidate, countedQuantity: event.target.value } : candidate
                      )))}
                    />
                  </Field>
                </div>
              );
            })}
          </div>
          <Field label="Комментарий к раунду">
            <Textarea value={countRoundNote} onChange={(event) => setCountRoundNote(event.target.value)} />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCountToSubmit(null)}>Отмена</Button>
            <Button
              disabled={busy || countEntries.some((entry) => entry.countedQuantity === "" || Number(entry.countedQuantity) < 0)}
              onClick={() => void run(async () => {
                await api(`/api/inventory/counts/${countToSubmit?.id}/submit`, json({
                  entries: countEntries.map((entry) => ({ lineId: entry.lineId, countedQuantity: Number(entry.countedQuantity) })),
                  note: countRoundNote,
                }));
                setCountToSubmit(null);
              }, countToSubmit?.status === "recount_requested" ? "Повторный пересчёт сохранён" : "Подсчёт сохранён")}
            >
              {busy && <Loader2 className="animate-spin" />}
              Отправить подсчёт
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(countAction)} onOpenChange={(open) => !open && setCountAction(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {countAction?.type === "approve" ? "Подтвердить инвентаризацию?" : countAction?.type === "recount" ? "Запросить повторный пересчёт?" : "Отменить черновик?"}
            </DialogTitle>
            <DialogDescription>
              {countAction?.type === "approve"
                ? "Сервер повторно сверит ledger и активные резервы. Ненулевая variance создаст компенсирующие движения; действие необратимо."
                : countAction?.type === "recount"
                  ? "Текущий раунд останется в истории, следующий подсчёт будет сохранён новым раундом."
                  : "Документ останется в истории без изменения складского остатка."}
            </DialogDescription>
          </DialogHeader>
          <Field
            label={countAction?.type === "approve" ? "Основание подтверждения" : "Причина"}
            hint={countAction?.type === "approve" && !countAction.count.hasVariance ? "Для нулевого расхождения комментарий необязателен." : undefined}
          >
            <Textarea value={countActionReason} onChange={(event) => setCountActionReason(event.target.value)} />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCountAction(null)}>Назад</Button>
            <Button
              variant={countAction?.type === "cancel" ? "destructive" : "default"}
              disabled={busy || Boolean(countAction && (countAction.type !== "approve" || countAction.count.hasVariance) && !countActionReason.trim())}
              onClick={() => void run(async () => {
                if (!countAction) return;
                const endpoint = countAction.type === "recount" ? "request-recount" : countAction.type;
                await api(`/api/inventory/counts/${countAction.count.id}/${endpoint}`, json({ reason: countActionReason }));
                setCountAction(null);
              }, countAction?.type === "approve" ? "Инвентаризация подтверждена" : countAction?.type === "recount" ? "Повторный пересчёт запрошен" : "Черновик отменён")}
            >
              {busy && <Loader2 className="animate-spin" />}
              {countAction?.type === "approve" ? "Подтвердить" : countAction?.type === "recount" ? "Запросить пересчёт" : "Отменить"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={transferOpen} onOpenChange={setTransferOpen}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Новое перемещение</DialogTitle>
            <DialogDescription>
              Черновик не меняет остатки. Партии будут подобраны по FEFO/FIFO только при подтверждении отправки.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Номер перемещения">
              <Input value={transferForm.documentNumber} onChange={(event) => setTransferForm({ ...transferForm, documentNumber: event.target.value })} />
            </Field>
            <Field label="Дата">
              <Input type="date" value={transferForm.documentDate} onChange={(event) => setTransferForm({ ...transferForm, documentDate: event.target.value })} />
            </Field>
            <Field label="Склад отправления">
              <NativeSelect value={transferForm.fromWarehouseId} onChange={(value) => setTransferForm({ ...transferForm, fromWarehouseId: value })}>
                <option value="">Выберите склад</option>
                {options.warehouses.filter((entry) => entry.status === "active").map((entry) => (
                  <option key={entry.id} value={entry.id}>{entry.name}</option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Склад назначения">
              <NativeSelect value={transferForm.toWarehouseId} onChange={(value) => setTransferForm({ ...transferForm, toWarehouseId: value })}>
                <option value="">Выберите склад</option>
                {options.warehouses.filter((entry) => entry.status === "active" && entry.id !== transferForm.fromWarehouseId).map((entry) => (
                  <option key={entry.id} value={entry.id}>{entry.name}</option>
                ))}
              </NativeSelect>
            </Field>
          </div>
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold">Позиции</h3>
              <Button
                variant="outline"
                size="sm"
                disabled={transferForm.lines.length >= 100}
                onClick={() => setTransferForm({ ...transferForm, lines: [...transferForm.lines, { itemId: "", quantity: 1 }] })}
              >
                <Plus />
                Строка
              </Button>
            </div>
            {transferForm.lines.map((line, index) => {
              const item = recipeItems.find((entry) => entry.id === line.itemId);
              return (
                <div key={index} className="grid gap-3 rounded-lg border p-3 sm:grid-cols-[1fr_180px_auto]">
                  <Field label="Позиция">
                    <NativeSelect value={line.itemId} onChange={(value) => {
                      const lines = [...transferForm.lines];
                      lines[index] = { ...line, itemId: value };
                      setTransferForm({ ...transferForm, lines });
                    }}>
                      <option value="">Выберите позицию</option>
                      {items.filter((entry) => entry.status === "active").map((entry) => (
                        <option key={entry.id} value={entry.id}>{entry.name}</option>
                      ))}
                    </NativeSelect>
                  </Field>
                  <Field label={`Количество${item ? `, ${item.storageUnitSymbol}` : ""}`}>
                    <Input type="number" min="0.000001" step="0.001" value={line.quantity} onChange={(event) => {
                      const lines = [...transferForm.lines];
                      lines[index] = { ...line, quantity: Number(event.target.value) };
                      setTransferForm({ ...transferForm, lines });
                    }} />
                  </Field>
                  <div className="flex items-end">
                    <Button variant="ghost" disabled={transferForm.lines.length === 1} onClick={() => setTransferForm({
                      ...transferForm,
                      lines: transferForm.lines.filter((_, lineIndex) => lineIndex !== index),
                    })}>Удалить</Button>
                  </div>
                </div>
              );
            })}
          </div>
          <Field label="Комментарий">
            <Textarea value={transferForm.note} onChange={(event) => setTransferForm({ ...transferForm, note: event.target.value })} />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTransferOpen(false)}>Отмена</Button>
            <Button
              disabled={
                busy ||
                !transferForm.documentNumber.trim() ||
                !transferForm.documentDate ||
                !transferForm.fromWarehouseId ||
                !transferForm.toWarehouseId ||
                transferForm.fromWarehouseId === transferForm.toWarehouseId ||
                transferForm.lines.some((line) => !line.itemId || line.quantity <= 0)
              }
              onClick={() => void run(async () => {
                await api("/api/inventory/transfers", json(transferForm));
                setTransferOpen(false);
                setTab("transfers");
              }, "Черновик перемещения сохранён")}
            >
              {busy && <Loader2 className="animate-spin" />}
              Сохранить черновик
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(transferToShip)} onOpenChange={(open) => !open && setTransferToShip(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Подтвердить отправку?</DialogTitle>
            <DialogDescription>
              {transferToShip?.documentNumber}: {transferToShip?.fromWarehouseName} → {transferToShip?.toWarehouseName}. Партии будут зафиксированы, а отправленное количество сразу покинет доступный остаток склада-источника.
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-lg border bg-muted/30 p-3 text-sm">
            После отправки документ нельзя отменить или вернуть в черновик. Следующий шаг — приёмка на складе назначения.
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTransferToShip(null)}>Назад</Button>
            <Button onClick={() => void run(async () => {
              await api(`/api/inventory/transfers/${transferToShip?.id}/ship`, { method: "POST" });
              setTransferToShip(null);
            }, "Перемещение отправлено")}>
              {busy && <Loader2 className="animate-spin" />}
              Подтвердить отправку
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(transferToReceive)} onOpenChange={(open) => !open && setTransferToReceive(null)}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Приёмка · {transferToReceive?.documentNumber}</DialogTitle>
            <DialogDescription>
              Укажите фактически принятое количество по каждой партии. Превышение отправленного количества запрещено.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {transferToReceive?.lines.flatMap((line) => line.allocations.map((allocation) => {
              const receipt = transferReceipt.find((entry) => entry.allocationId === allocation.id);
              return (
                <div key={allocation.id} className="grid gap-3 rounded-lg border p-3 sm:grid-cols-[1fr_190px] sm:items-end">
                  <div>
                    <b className="text-sm">{line.itemName}</b>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {allocation.serialNumber ? `Серия ${allocation.serialNumber}` : allocation.batchNumber ? `Партия ${allocation.batchNumber}` : "Без номера партии"}
                      {" · отправлено "}
                      {allocation.shippedQuantity.toLocaleString("ru-RU")} {line.unit}
                    </p>
                  </div>
                  <Field label={`Принято, ${line.unit}`}>
                    <Input
                      type="number"
                      min="0"
                      max={allocation.shippedQuantity}
                      step="0.001"
                      value={receipt?.receivedQuantity ?? 0}
                      onChange={(event) => setTransferReceipt((current) => current.map((entry) => (
                        entry.allocationId === allocation.id ? { ...entry, receivedQuantity: Number(event.target.value) } : entry
                      )))}
                    />
                  </Field>
                </div>
              );
            }))}
          </div>
          {transferToReceive && transferReceipt.some((entry) => {
            const allocation = transferToReceive.lines.flatMap((line) => line.allocations).find((candidate) => candidate.id === entry.allocationId);
            return allocation && Math.abs(allocation.shippedQuantity - entry.receivedQuantity) > 0.0000001;
          }) && (
            <Field label="Причина расхождения" hint="Обязательна при недостаче; будет сохранена в аудите и истории перемещения.">
              <Textarea value={transferDiscrepancyReason} onChange={(event) => setTransferDiscrepancyReason(event.target.value)} placeholder="Например: повреждение при перевозке" />
            </Field>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setTransferToReceive(null)}>Отмена</Button>
            <Button
              disabled={busy || transferReceipt.some((entry) => {
                const allocation = transferToReceive?.lines.flatMap((line) => line.allocations).find((candidate) => candidate.id === entry.allocationId);
                return !allocation || entry.receivedQuantity < 0 || entry.receivedQuantity > allocation.shippedQuantity;
              }) || Boolean(transferToReceive && transferReceipt.some((entry) => {
                const allocation = transferToReceive.lines.flatMap((line) => line.allocations).find((candidate) => candidate.id === entry.allocationId);
                return allocation && Math.abs(allocation.shippedQuantity - entry.receivedQuantity) > 0.0000001;
              }) && !transferDiscrepancyReason.trim())}
              onClick={() => void run(async () => {
                await api(`/api/inventory/transfers/${transferToReceive?.id}/receive`, json({
                  allocations: transferReceipt,
                  discrepancyReason: transferDiscrepancyReason,
                }));
                setTransferToReceive(null);
              }, "Перемещение принято")}
            >
              {busy && <Loader2 className="animate-spin" />}
              Подтвердить приёмку
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(transferToCancel)} onOpenChange={(open) => !open && setTransferToCancel(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Отменить черновик?</DialogTitle>
            <DialogDescription>
              {transferToCancel?.documentNumber}. Остатки не изменятся, документ сохранится в истории со статусом «Отменён».
            </DialogDescription>
          </DialogHeader>
          <Field label="Причина отмены">
            <Textarea value={transferCancelReason} onChange={(event) => setTransferCancelReason(event.target.value)} />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTransferToCancel(null)}>Назад</Button>
            <Button
              variant="destructive"
              disabled={busy || !transferCancelReason.trim()}
              onClick={() => void run(async () => {
                await api(`/api/inventory/transfers/${transferToCancel?.id}/cancel`, json({ reason: transferCancelReason }));
                setTransferToCancel(null);
              }, "Черновик перемещения отменён")}
            >
              {busy && <Loader2 className="animate-spin" />}
              Отменить черновик
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={reservationOpen} onOpenChange={setReservationOpen}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Новый резерв</DialogTitle>
            <DialogDescription>
              Партии фиксируются атомарно по текущей FEFO/FIFO стратегии. Фактическое списание и движение не создаются.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Тип источника">
              <NativeSelect
                value={reservationForm.sourceType}
                onChange={(value) => {
                  const sourceType = value as "appointment" | "order";
                  setReservationForm({ ...reservationForm, sourceType, sourceId: "" });
                  void loadReservationSources(sourceType);
                }}
              >
                {canUseAppointmentSource && <option value="appointment">Приём</option>}
                {canUseOrderSource && <option value="order">Заказ</option>}
              </NativeSelect>
            </Field>
            <Field label={reservationForm.sourceType === "appointment" ? "Приём" : "Заказ"}>
              <NativeSelect
                value={reservationForm.sourceId}
                onChange={(value) => setReservationForm({ ...reservationForm, sourceId: value })}
                disabled={reservationSourcesLoading}
              >
                <option value="">{reservationSourcesLoading ? "Загружаем…" : "Выберите источник"}</option>
                {reservationSources.map((source) => (
                  <option key={source.id} value={source.id}>
                    {source.label} · {date(source.occurredAt)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Склад">
              <NativeSelect
                value={reservationForm.warehouseId}
                onChange={(value) => setReservationForm({ ...reservationForm, warehouseId: value })}
              >
                <option value="">Выберите склад</option>
                {options.warehouses.filter((entry) => entry.status === "active").map((entry) => (
                  <option key={entry.id} value={entry.id}>{entry.name}</option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Комментарий">
              <Input value={reservationForm.note} onChange={(event) => setReservationForm({ ...reservationForm, note: event.target.value })} />
            </Field>
          </div>
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold">Позиции резерва</h3>
              <Button
                variant="outline"
                size="sm"
                disabled={reservationForm.lines.length >= 100}
                onClick={() => setReservationForm({
                  ...reservationForm,
                  lines: [...reservationForm.lines, { itemId: "", quantity: 1 }],
                })}
              >
                <Plus />
                Строка
              </Button>
            </div>
            {reservationForm.lines.map((line, index) => {
              const item = items.find((entry) => entry.id === line.itemId);
              return (
                <div key={index} className="grid gap-3 rounded-lg border p-3 sm:grid-cols-[1fr_180px_auto]">
                  <Field label="Позиция">
                    <NativeSelect
                      value={line.itemId}
                      onChange={(value) => {
                        const lines = [...reservationForm.lines];
                        lines[index] = { ...line, itemId: value };
                        setReservationForm({ ...reservationForm, lines });
                      }}
                    >
                      <option value="">Выберите позицию</option>
                      {items.filter((entry) => entry.status === "active").map((entry) => (
                        <option key={entry.id} value={entry.id}>{entry.name}</option>
                      ))}
                    </NativeSelect>
                  </Field>
                  <Field label={`Количество${item ? `, ${item.storageUnitSymbol}` : ""}`}>
                    <Input
                      type="number"
                      min="0.000001"
                      step="0.001"
                      value={line.quantity}
                      onChange={(event) => {
                        const lines = [...reservationForm.lines];
                        lines[index] = { ...line, quantity: Number(event.target.value) };
                        setReservationForm({ ...reservationForm, lines });
                      }}
                    />
                  </Field>
                  <div className="flex items-end">
                    <Button
                      variant="ghost"
                      disabled={reservationForm.lines.length === 1}
                      onClick={() => setReservationForm({
                        ...reservationForm,
                        lines: reservationForm.lines.filter((_, lineIndex) => lineIndex !== index),
                      })}
                    >
                      Удалить
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
          {!reservationSourcesLoading && !reservationSources.length && (
            <div role="status" className="rounded-lg border bg-muted/30 p-3 text-sm text-muted-foreground">
              Доступных {reservationForm.sourceType === "appointment" ? "приёмов" : "заказов"} для резерва нет.
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setReservationOpen(false)}>Отмена</Button>
            <Button
              disabled={
                busy ||
                reservationSourcesLoading ||
                !reservationForm.sourceId ||
                !reservationForm.warehouseId ||
                reservationForm.lines.some((line) => !line.itemId || line.quantity <= 0)
              }
              onClick={() =>
                void run(
                  async () => {
                    await api("/api/inventory/reservations", json({
                      ...reservationForm,
                      sourceId: Number(reservationForm.sourceId),
                    }));
                    setReservationOpen(false);
                    setTab("reservations");
                  },
                  "Резерв создан по выбранным партиям",
                )
              }
            >
              {busy && <Loader2 className="animate-spin" />}
              Создать резерв
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Подбор партий · {selectedItem?.name}</DialogTitle>
            <DialogDescription>
              Preview не резервирует остаток. Истёкшие и пустые партии не участвуют в подборе.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Склад">
              <NativeSelect value={previewWarehouseId} onChange={(value) => {
                setPreviewWarehouseId(value);
                setPreview(null);
              }}>
                <option value="">Выберите склад</option>
                {options.warehouses.filter((entry) => entry.status === "active").map((entry) => (
                  <option key={entry.id} value={entry.id}>{entry.name}</option>
                ))}
              </NativeSelect>
            </Field>
            <Field label={`Количество, ${selectedItem?.storageUnitSymbol || "ед."}`}>
              <Input
                type="number"
                min="0.000001"
                step="0.001"
                value={previewQuantity}
                onChange={(event) => {
                  setPreviewQuantity(Number(event.target.value));
                  setPreview(null);
                }}
              />
            </Field>
          </div>
          {previewError && (
            <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
              {previewError}
            </div>
          )}
          {preview && (
            <div className="space-y-3">
              <div className={cn(
                "rounded-lg border p-3 text-sm",
                preview.sufficient ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-amber-200 bg-amber-50 text-amber-900",
              )}>
                <b>{preview.strategy.toUpperCase()}</b>
                {" · "}
                подобрано {preview.allocatedQuantity.toLocaleString("ru-RU")} из {preview.requestedQuantity.toLocaleString("ru-RU")} {preview.item.unit}
                {!preview.sufficient && ` · дефицит ${preview.shortageQuantity.toLocaleString("ru-RU")} ${preview.item.unit}`}
              </div>
              <div className="divide-y rounded-lg border">
                {preview.allocations.map((allocation, index) => (
                  <div key={allocation.batchId} className="grid gap-2 p-3 text-sm sm:grid-cols-[36px_1fr_auto] sm:items-center">
                    <span className="text-muted-foreground">{index + 1}</span>
                    <div>
                      <b>{allocation.serialNumber ? `Серия ${allocation.serialNumber}` : allocation.batchNumber ? `Партия ${allocation.batchNumber}` : "Без номера партии"}</b>
                      <p className="text-xs text-muted-foreground">
                        {allocation.expiresAt ? `годен до ${date(allocation.expiresAt)}` : "без срока"}
                        {" · "}
                        доступно {allocation.availableQuantity.toLocaleString("ru-RU")} {preview.item.unit}
                        {allocation.reservedQuantity > 0 && (
                          <> · в других резервах {allocation.reservedQuantity.toLocaleString("ru-RU")} {preview.item.unit}</>
                        )}
                      </p>
                    </div>
                    <b className="tabular-nums">−{allocation.quantity.toLocaleString("ru-RU")} {preview.item.unit}</b>
                  </div>
                ))}
                {!preview.allocations.length && (
                  <div className="p-6 text-center text-sm text-muted-foreground">Пригодных партий с остатком нет</div>
                )}
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPreviewOpen(false)}>Закрыть</Button>
            <Button disabled={previewLoading || !previewWarehouseId || previewQuantity <= 0} onClick={() => void loadPreview()}>
              {previewLoading && <Loader2 className="animate-spin" />}
              Рассчитать
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={consumptionOpen} onOpenChange={setConsumptionOpen}>
        <DialogContent className="max-h-[94vh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>Проведение нормы расхода</DialogTitle>
            <DialogDescription>
              Preview не блокирует остаток. При проведении партии и доступность повторно проверяются атомарно, после чего фиксируются себестоимость и маржа.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 md:grid-cols-3">
            <Field label="Источник">
              <NativeSelect
                value={consumptionForm.sourceType}
                onChange={(value) => void loadConsumptionSources(value as ConsumptionSourceType)}
              >
                {consumptionSourceTypes.map((entry) => (
                  <option key={entry.value} value={entry.value}>{entry.label}</option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Документ или запись">
              <NativeSelect
                value={consumptionForm.sourceId}
                disabled={consumptionSourcesLoading}
                onChange={(value) => {
                  const source = consumptionSources.find((entry) => String(entry.id) === value);
                  const matchingWarehouse = options.warehouses.find((warehouse) =>
                    warehouse.status === "active"
                    && (!source?.branchId || !warehouse.branchId || warehouse.branchId === source.branchId));
                  setConsumptionForm({
                    ...consumptionForm,
                    sourceId: value,
                    warehouseId: matchingWarehouse?.id || consumptionForm.warehouseId,
                    substitutions: {},
                  });
                  setConsumptionPreview(null);
                  setConsumptionPreviewError("");
                }}
              >
                <option value="">{consumptionSourcesLoading ? "Загружаем…" : "Выберите источник"}</option>
                {consumptionSources.map((source) => (
                  <option key={source.id} value={source.id}>{source.label}</option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Склад">
              <NativeSelect
                value={consumptionForm.warehouseId}
                onChange={(value) => {
                  setConsumptionForm({ ...consumptionForm, warehouseId: value });
                  setConsumptionPreview(null);
                  setConsumptionPreviewError("");
                }}
              >
                <option value="">Выберите склад</option>
                {options.warehouses.filter((entry) => entry.status === "active").map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.name}{entry.branchId ? ` · ${options.branches.find((branch) => branch.id === entry.branchId)?.name || "филиал"}` : ""}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </div>
          {!consumptionSourcesLoading && !consumptionSources.length && (
            <div role="status" className="rounded-lg border bg-muted/30 p-4 text-sm text-muted-foreground">
              Доступных источников этого типа нет.
            </div>
          )}
          {consumptionPreviewError && (
            <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
              {consumptionPreviewError}
            </div>
          )}
          {consumptionPreview && (
            <div className="space-y-3">
              <div className={cn(
                "rounded-lg border p-3",
                consumptionPreview.sufficient
                  ? "border-emerald-200 bg-emerald-50"
                  : "border-amber-200 bg-amber-50",
              )}>
                <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-start">
                  <div>
                    <b className="text-sm">
                      {consumptionPreview.existing
                        ? "Источник уже проведён"
                        : consumptionPreview.consumable
                          ? consumptionPreview.sufficient
                            ? "Материалы доступны"
                            : "Есть обязательный дефицит"
                          : "Новых норм для проведения нет"}
                    </b>
                    {consumptionPreview.reservation && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        Активный резерв источника будет использован и освобождён после проведения.
                      </p>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-3 text-right text-xs">
                    <div><span className="block text-muted-foreground">Выручка</span><b>{money(consumptionPreview.totals.revenue)}</b></div>
                    <div><span className="block text-muted-foreground">Себестоимость</span><b>{money(consumptionPreview.totals.cost)}</b></div>
                    <div><span className="block text-muted-foreground">Маржа</span><b>{money(consumptionPreview.totals.margin)}</b></div>
                  </div>
                </div>
                {consumptionPreview.warnings.length > 0 && (
                  <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                    {consumptionPreview.warnings.map((warning) => <li key={warning}>• {warning}</li>)}
                  </ul>
                )}
              </div>
              {consumptionPreview.occurrences.map((occurrence) => (
                <div key={`${occurrence.occurrenceType}:${occurrence.occurrenceId}`} className="rounded-lg border p-3">
                  <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-start">
                    <div>
                      <b className="text-sm">{occurrence.serviceName}</b>
                      <p className="text-xs text-muted-foreground">
                        Норма v{occurrence.recipeVersion} · {occurrence.quantity.toLocaleString("ru-RU")} усл.
                      </p>
                    </div>
                    <p className="text-xs tabular-nums text-muted-foreground">
                      {money(occurrence.revenue)} − {money(occurrence.cost)} = <b className="text-foreground">{money(occurrence.margin)}</b>
                    </p>
                  </div>
                  <div className="mt-3 space-y-2">
                    {occurrence.lines.map((line) => (
                      <div key={line.recipeLineId} className="rounded-md bg-muted/40 p-3">
                        <div className="grid gap-3 md:grid-cols-[1fr_220px_auto] md:items-start">
                          <div>
                            <b className="text-xs">{line.item.name}</b>
                            <p className="text-[11px] text-muted-foreground">
                              {line.required ? "Обязательная" : "Необязательная"} · {line.strategy.toUpperCase()}
                              {" · "}нужно {line.requestedQuantity.toLocaleString("ru-RU")} {line.item.unit}
                              {!line.sufficient && ` · дефицит ${line.shortageQuantity.toLocaleString("ru-RU")} ${line.item.unit}`}
                            </p>
                          </div>
                          {line.allowSubstitution ? (
                            <Field label="Явная замена">
                              <NativeSelect
                                value={consumptionForm.substitutions[line.recipeLineId] || line.originalItemId}
                                onChange={(value) => {
                                  const substitutions = { ...consumptionForm.substitutions };
                                  if (value === line.originalItemId) delete substitutions[line.recipeLineId];
                                  else substitutions[line.recipeLineId] = value;
                                  setConsumptionForm({ ...consumptionForm, substitutions });
                                  setConsumptionPreview(null);
                                }}
                              >
                                <option value={line.originalItemId}>{line.originalItemName} (по норме)</option>
                                {recipeItems
                                  .filter((item) =>
                                    item.id !== line.originalItemId
                                    && item.status === "active"
                                    && item.storageUnitSymbol === line.item.unit)
                                  .map((item) => (
                                    <option key={item.id} value={item.id}>{item.name}</option>
                                  ))}
                              </NativeSelect>
                            </Field>
                          ) : <div />}
                          <b className="text-xs tabular-nums">{money(line.cost)}</b>
                        </div>
                        <div className="mt-2 space-y-1">
                          {line.allocations.map((allocation) => (
                            <p key={allocation.batchId} className="text-[11px] text-muted-foreground">
                              {allocation.serialNumber
                                ? `Серия ${allocation.serialNumber}`
                                : allocation.batchNumber
                                  ? `Партия ${allocation.batchNumber}`
                                  : "Без номера"}
                              {" · "}{allocation.quantity.toLocaleString("ru-RU")} {line.item.unit}
                              {" × "}{money(allocation.unitCost)} = {money(allocation.cost)}
                            </p>
                          ))}
                          {!line.allocations.length && (
                            <p className="text-[11px] text-muted-foreground">Пригодных партий с доступным остатком нет.</p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setConsumptionOpen(false)}>Закрыть</Button>
            <Button
              variant="outline"
              disabled={
                consumptionPreviewLoading
                || !consumptionForm.sourceId
                || !consumptionForm.warehouseId
              }
              onClick={() => void loadConsumptionPreview()}
            >
              {consumptionPreviewLoading && <Loader2 className="animate-spin" />}
              {consumptionPreview ? "Пересчитать" : "Проверить партии"}
            </Button>
            {canManageConsumptions && (
              <Button
                disabled={
                  busy
                  || !consumptionPreview
                  || !consumptionPreview.consumable
                  || !consumptionPreview.sufficient
                  || Boolean(consumptionPreview.existing)
                }
                onClick={() => void postConsumption()}
              >
                {busy && <Loader2 className="animate-spin" />}
                Провести списание
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(consumptionToReverse)} onOpenChange={(open) => !open && setConsumptionToReverse(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Сторнировать списание?</DialogTitle>
            <DialogDescription>
              Для каждой исходной партии будет создано положительное компенсирующее движение. Исходный документ и себестоимость сохранятся в истории.
            </DialogDescription>
          </DialogHeader>
          <Field label="Причина сторно">
            <Textarea
              value={consumptionReverseReason}
              onChange={(event) => setConsumptionReverseReason(event.target.value)}
              placeholder="Например, услуга отменена, материалы возвращены"
            />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConsumptionToReverse(null)}>Назад</Button>
            <Button
              variant="destructive"
              disabled={busy || !consumptionReverseReason.trim()}
              onClick={() => void run(async () => {
                if (!consumptionToReverse) return;
                await api(
                  `/api/inventory/service-consumptions/${consumptionToReverse.id}/reverse`,
                  json({ reason: consumptionReverseReason }),
                );
                setConsumptionToReverse(null);
                setConsumptionReverseReason("");
              }, "Списание сторнировано компенсирующими движениями")}
            >
              {busy && <Loader2 className="animate-spin" />}
              Сторнировать
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={recipeOpen} onOpenChange={setRecipeOpen}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{editingRecipe ? "Редактировать черновик нормы" : "Новая версия нормы расхода"}</DialogTitle>
            <DialogDescription>
              Количество задаётся в единицах хранения. Публикация выполняется отдельно после проверки состава.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Услуга">
              <NativeSelect
                value={recipeForm.serviceId}
                disabled={Boolean(editingRecipe)}
                onChange={(value) => setRecipeForm({ ...recipeForm, serviceId: value })}
              >
                <option value="">Выберите услугу</option>
                {services.filter((entry) => entry.status === "active").map((entry) => (
                  <option key={entry.id} value={entry.id}>{entry.name}</option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Комментарий к версии">
              <Input value={recipeForm.note} onChange={(event) => setRecipeForm({ ...recipeForm, note: event.target.value })} placeholder="Что изменилось в норме" />
            </Field>
          </div>
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold">Состав нормы</h3>
                <p className="text-xs text-muted-foreground">Одна складская позиция может присутствовать только один раз.</p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setRecipeForm({
                  ...recipeForm,
                  lines: [...recipeForm.lines, { itemId: "", quantity: 1, isRequired: true, allowSubstitution: false, note: "" }],
                })}
              >
                <Plus />
                Позиция
              </Button>
            </div>
            {recipeForm.lines.map((line, index) => {
              const item = items.find((entry) => entry.id === line.itemId);
              return (
                <div key={index} className="grid gap-3 rounded-lg border p-3 md:grid-cols-12">
                  <div className="md:col-span-5">
                    <Field label="Складская позиция">
                      <NativeSelect value={line.itemId} onChange={(value) => {
                        const lines = [...recipeForm.lines];
                        lines[index] = { ...line, itemId: value };
                        setRecipeForm({ ...recipeForm, lines });
                      }}>
                        <option value="">Выберите позицию</option>
                        {recipeItems.map((entry) => (
                          <option key={entry.id} value={entry.id}>{entry.name} ({entry.storageUnitSymbol})</option>
                        ))}
                      </NativeSelect>
                    </Field>
                  </div>
                  <div className="md:col-span-3">
                    <Field label={`Количество${item ? `, ${item.storageUnitSymbol}` : ""}`}>
                      <Input type="number" min="0.000001" step="0.001" value={line.quantity} onChange={(event) => {
                        const lines = [...recipeForm.lines];
                        lines[index] = { ...line, quantity: Number(event.target.value) };
                        setRecipeForm({ ...recipeForm, lines });
                      }} />
                    </Field>
                  </div>
                  <div className="flex items-end md:col-span-4">
                    <Button
                      variant="ghost"
                      className="w-full"
                      disabled={recipeForm.lines.length === 1}
                      onClick={() => setRecipeForm({ ...recipeForm, lines: recipeForm.lines.filter((_, lineIndex) => lineIndex !== index) })}
                    >
                      Удалить строку
                    </Button>
                  </div>
                  <label className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm md:col-span-4">
                    Обязательная
                    <Switch checked={line.isRequired} onCheckedChange={(checked) => {
                      const lines = [...recipeForm.lines];
                      lines[index] = { ...line, isRequired: checked };
                      setRecipeForm({ ...recipeForm, lines });
                    }} />
                  </label>
                  <label className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm md:col-span-4">
                    Разрешить замену
                    <Switch checked={line.allowSubstitution} onCheckedChange={(checked) => {
                      const lines = [...recipeForm.lines];
                      lines[index] = { ...line, allowSubstitution: checked };
                      setRecipeForm({ ...recipeForm, lines });
                    }} />
                  </label>
                  <div className="md:col-span-4">
                    <Field label="Примечание">
                      <Input value={line.note} onChange={(event) => {
                        const lines = [...recipeForm.lines];
                        lines[index] = { ...line, note: event.target.value };
                        setRecipeForm({ ...recipeForm, lines });
                      }} placeholder="Например, допустимый аналог" />
                    </Field>
                  </div>
                </div>
              );
            })}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRecipeOpen(false)}>Отмена</Button>
            <Button
              disabled={busy || !recipeForm.serviceId || recipeForm.lines.some((line) => !line.itemId || line.quantity <= 0)}
              onClick={() => void run(async () => {
                const endpoint = editingRecipe
                  ? `/api/inventory/service-recipes/${editingRecipe.id}`
                  : "/api/inventory/service-recipes";
                await api(endpoint, json({ ...recipeForm, serviceId: Number(recipeForm.serviceId) }, editingRecipe ? "PUT" : "POST"));
                setRecipeOpen(false);
                setTab("recipes");
              }, editingRecipe ? "Черновик нормы обновлён" : "Черновик нормы создан")}
            >
              {busy && <Loader2 className="animate-spin" />}
              Сохранить черновик
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(recipeAction)} onOpenChange={(open) => !open && setRecipeAction(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{recipeAction?.type === "publish" ? "Опубликовать норму расхода?" : "Деактивировать норму?"}</DialogTitle>
            <DialogDescription>
              {recipeAction?.type === "publish"
                ? `Версия ${recipeAction.recipe.version} станет рабочей. Предыдущая опубликованная версия этой услуги будет сохранена в истории как деактивированная.`
                : "Норма перестанет быть рабочей, но её версия и строки сохранятся в неизменяемой истории."}
            </DialogDescription>
          </DialogHeader>
          {recipeAction?.type === "deactivate" && (
            <Field label="Причина">
              <Textarea value={recipeActionReason} onChange={(event) => setRecipeActionReason(event.target.value)} placeholder="Почему норма больше не применяется" />
            </Field>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setRecipeAction(null)}>Отмена</Button>
            <Button
              disabled={busy || (recipeAction?.type === "deactivate" && !recipeActionReason.trim())}
              onClick={() => void run(async () => {
                if (!recipeAction) return;
                await api(
                  `/api/inventory/service-recipes/${recipeAction.recipe.id}/${recipeAction.type}`,
                  json(recipeAction.type === "deactivate" ? { reason: recipeActionReason } : {}),
                );
                setRecipeAction(null);
              }, recipeAction?.type === "publish" ? "Норма опубликована" : "Норма деактивирована")}
            >
              {busy && <Loader2 className="animate-spin" />}
              {recipeAction?.type === "publish" ? "Опубликовать" : "Деактивировать"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={itemOpen} onOpenChange={setItemOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Новая складская позиция</DialogTitle>
            <DialogDescription>Внутренний код после создания не меняется.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Внутренний код"><Input value={itemForm.code} onChange={(event) => setItemForm({ ...itemForm, code: event.target.value })} placeholder="nobivac_dhppi" /></Field>
            <Field label="Название"><Input value={itemForm.name} onChange={(event) => setItemForm({ ...itemForm, name: event.target.value })} /></Field>
            <Field label="Категория">
              <NativeSelect value={itemForm.categoryId} onChange={(value) => setItemForm({ ...itemForm, categoryId: value })}>
                <option value="">Выберите категорию</option>
                {options.categories.filter((entry) => entry.status === "active").map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Штрихкод"><Input value={itemForm.barcode} onChange={(event) => setItemForm({ ...itemForm, barcode: event.target.value })} /></Field>
            <Field label="Единица хранения">
              <NativeSelect value={itemForm.storageUnitId} onChange={(value) => setItemForm({ ...itemForm, storageUnitId: value })}>
                <option value="">Выберите единицу</option>
                {options.units.filter((entry) => entry.status === "active").map((entry) => <option key={entry.id} value={entry.id}>{entry.name} ({entry.symbol})</option>)}
              </NativeSelect>
            </Field>
            <Field label="Единица продажи">
              <NativeSelect value={itemForm.saleUnitId} onChange={(value) => setItemForm({ ...itemForm, saleUnitId: value })}>
                <option value="">Выберите единицу</option>
                {options.units.filter((entry) => entry.status === "active").map((entry) => <option key={entry.id} value={entry.id}>{entry.name} ({entry.symbol})</option>)}
              </NativeSelect>
            </Field>
            <Field label="Единиц хранения в единице продажи"><Input type="number" min="0.000001" step="0.001" value={itemForm.saleToStorageFactor} onChange={(event) => setItemForm({ ...itemForm, saleToStorageFactor: Number(event.target.value) })} /></Field>
            <Field label="Цена продажи"><Input type="number" min="0" step="0.01" value={itemForm.salePrice} onChange={(event) => setItemForm({ ...itemForm, salePrice: Number(event.target.value) })} /></Field>
            <Field label="Налог, %"><Input type="number" min="0" max="100" step="0.01" value={itemForm.taxRate} onChange={(event) => setItemForm({ ...itemForm, taxRate: Number(event.target.value) })} /></Field>
            <Field label="Минимальный остаток"><Input type="number" min="0" step="0.001" value={itemForm.minStock} onChange={(event) => setItemForm({ ...itemForm, minStock: Number(event.target.value) })} /></Field>
            <div className="space-y-3 rounded-lg border p-3">
              <label className="flex items-center justify-between gap-3 text-sm">
                Учёт по партиям
                <Switch checked={itemForm.trackBatches} onCheckedChange={(checked) => setItemForm({ ...itemForm, trackBatches: checked })} />
              </label>
              <label className="flex items-center justify-between gap-3 text-sm">
                Серийный учёт
                <Switch checked={itemForm.trackSerials} onCheckedChange={(checked) => setItemForm({ ...itemForm, trackSerials: checked, trackBatches: checked || itemForm.trackBatches })} />
              </label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setItemOpen(false)}>Отмена</Button>
            <Button
              disabled={busy}
              onClick={() =>
                void run(
                  async () => {
                    await api("/api/inventory/items", json(itemForm));
                    setItemOpen(false);
                  },
                  "Позиция создана",
                )
              }
            >
              {busy && <Loader2 className="animate-spin" />}
              Создать
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(minStockItem)} onOpenChange={(open) => !open && setMinStockItem(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Минимальный остаток</DialogTitle>
            <DialogDescription>{minStockItem?.name}. Порог задаётся в единицах хранения и используется в контроле склада.</DialogDescription>
          </DialogHeader>
          <Field label={`Минимум, ${minStockItem?.storageUnitSymbol || ""}`}>
            <Input type="number" min="0" step="0.001" value={minStockValue} onChange={(event) => setMinStockValue(Number(event.target.value))} />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMinStockItem(null)}>Отмена</Button>
            <Button
              disabled={busy || minStockValue < 0}
              onClick={() => void run(async () => {
                await api(`/api/inventory/items/${minStockItem?.id}/min-stock`, json({ minStock: minStockValue }, "PATCH"));
                setMinStockItem(null);
              }, "Минимальный остаток обновлён")}
            >
              {busy && <Loader2 className="animate-spin" />}
              Сохранить
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={openingOpen} onOpenChange={setOpeningOpen}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Начальный остаток</DialogTitle>
            <DialogDescription>{selectedItem?.name}. Будет добавлено неизменяемое движение; исправление выполняется сторно.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <Field label="Склад">
              <NativeSelect value={openingForm.warehouseId} onChange={(value) => setOpeningForm({ ...openingForm, warehouseId: value })}>
                <option value="">Выберите склад</option>
                {options.warehouses.filter((entry) => entry.status === "active").map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Количество"><Input type="number" min="0.000001" step="0.001" value={openingForm.quantity} onChange={(event) => setOpeningForm({ ...openingForm, quantity: Number(event.target.value) })} /></Field>
            <Field label="Себестоимость за единицу"><Input type="number" min="0" step="0.01" value={openingForm.unitCost} onChange={(event) => setOpeningForm({ ...openingForm, unitCost: Number(event.target.value) })} /></Field>
            {selectedItem?.trackBatches && <Field label="Номер партии"><Input value={openingForm.batchNumber} onChange={(event) => setOpeningForm({ ...openingForm, batchNumber: event.target.value })} /></Field>}
            {selectedItem?.trackSerials && <Field label="Серийный номер"><Input value={openingForm.serialNumber} onChange={(event) => setOpeningForm({ ...openingForm, serialNumber: event.target.value })} /></Field>}
            <Field label="Срок годности"><Input type="date" value={openingForm.expiresAt} onChange={(event) => setOpeningForm({ ...openingForm, expiresAt: event.target.value })} /></Field>
            <Field label="Комментарий"><Textarea value={openingForm.note} onChange={(event) => setOpeningForm({ ...openingForm, note: event.target.value })} /></Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpeningOpen(false)}>Отмена</Button>
            <Button
              disabled={busy || !selectedItem}
              onClick={() =>
                void run(
                  async () => {
                    await api("/api/inventory/opening-balances", json({ itemId: selectedItem?.id, ...openingForm }));
                    setOpeningOpen(false);
                  },
                  "Начальный остаток добавлен",
                )
              }
            >
              {busy && <Loader2 className="animate-spin" />}
              Добавить движение
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={purchaseOpen} onOpenChange={setPurchaseOpen}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>Новая поставка</DialogTitle>
            <DialogDescription>Сначала сохраняется черновик. Остатки изменятся только после отдельного проведения.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Поставщик">
              <NativeSelect value={purchaseForm.supplierId} onChange={(value) => setPurchaseForm({ ...purchaseForm, supplierId: value })}>
                <option value="">Выберите поставщика</option>
                {options.suppliers.filter((entry) => entry.status === "active").map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Склад">
              <NativeSelect value={purchaseForm.warehouseId} onChange={(value) => setPurchaseForm({ ...purchaseForm, warehouseId: value })}>
                <option value="">Выберите склад</option>
                {options.warehouses.filter((entry) => entry.status === "active").map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Номер документа"><Input value={purchaseForm.documentNumber} onChange={(event) => setPurchaseForm({ ...purchaseForm, documentNumber: event.target.value })} /></Field>
            <Field label="Дата документа"><Input type="date" value={purchaseForm.documentDate} onChange={(event) => setPurchaseForm({ ...purchaseForm, documentDate: event.target.value })} /></Field>
            <Field label="Ожидаемая дата прихода"><Input type="date" value={purchaseForm.expectedAt} onChange={(event) => setPurchaseForm({ ...purchaseForm, expectedAt: event.target.value })} /></Field>
          </div>
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Позиции поставки</h3>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPurchaseForm({
                  ...purchaseForm,
                  lines: [...purchaseForm.lines, { itemId: "", quantity: 1, unitPrice: 0, taxRate: 20, batchNumber: "", serialNumber: "", expiresAt: "" }],
                })}
              >
                <Plus />
                Строка
              </Button>
            </div>
            {purchaseForm.lines.map((line, index) => {
              const item = items.find((entry) => entry.id === line.itemId);
              return (
                <div key={index} className="grid gap-3 rounded-lg border p-3 md:grid-cols-12">
                  <div className="md:col-span-4">
                    <Field label="Позиция">
                      <NativeSelect
                        value={line.itemId}
                        onChange={(value) => {
                          const selected = items.find((entry) => entry.id === value);
                          const lines = [...purchaseForm.lines];
                          lines[index] = { ...lines[index], itemId: value, taxRate: selected?.taxRate ?? 20, quantity: selected?.trackSerials ? 1 : lines[index].quantity };
                          setPurchaseForm({ ...purchaseForm, lines });
                        }}
                      >
                        <option value="">Выберите позицию</option>
                        {items.filter((entry) => entry.status === "active").map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
                      </NativeSelect>
                    </Field>
                  </div>
                  <div className="md:col-span-2"><Field label="Количество"><Input type="number" min="0.000001" step="0.001" disabled={item?.trackSerials} value={line.quantity} onChange={(event) => {
                    const lines = [...purchaseForm.lines]; lines[index] = { ...line, quantity: Number(event.target.value) }; setPurchaseForm({ ...purchaseForm, lines });
                  }} /></Field></div>
                  <div className="md:col-span-2"><Field label="Цена"><Input type="number" min="0" step="0.01" value={line.unitPrice} onChange={(event) => {
                    const lines = [...purchaseForm.lines]; lines[index] = { ...line, unitPrice: Number(event.target.value) }; setPurchaseForm({ ...purchaseForm, lines });
                  }} /></Field></div>
                  <div className="md:col-span-2"><Field label="Налог, %"><Input type="number" min="0" max="100" step="0.01" value={line.taxRate} onChange={(event) => {
                    const lines = [...purchaseForm.lines]; lines[index] = { ...line, taxRate: Number(event.target.value) }; setPurchaseForm({ ...purchaseForm, lines });
                  }} /></Field></div>
                  <div className="flex items-end md:col-span-2"><Button variant="ghost" className="w-full" disabled={purchaseForm.lines.length === 1} onClick={() => setPurchaseForm({ ...purchaseForm, lines: purchaseForm.lines.filter((_, lineIndex) => lineIndex !== index) })}>Удалить</Button></div>
                  {item?.trackBatches && <div className="md:col-span-4"><Field label="Партия"><Input value={line.batchNumber} onChange={(event) => {
                    const lines = [...purchaseForm.lines]; lines[index] = { ...line, batchNumber: event.target.value }; setPurchaseForm({ ...purchaseForm, lines });
                  }} /></Field></div>}
                  {item?.trackSerials && <div className="md:col-span-4"><Field label="Серийный номер"><Input value={line.serialNumber} onChange={(event) => {
                    const lines = [...purchaseForm.lines]; lines[index] = { ...line, serialNumber: event.target.value }; setPurchaseForm({ ...purchaseForm, lines });
                  }} /></Field></div>}
                  <div className="md:col-span-4"><Field label="Срок годности"><Input type="date" value={line.expiresAt} onChange={(event) => {
                    const lines = [...purchaseForm.lines]; lines[index] = { ...line, expiresAt: event.target.value }; setPurchaseForm({ ...purchaseForm, lines });
                  }} /></Field></div>
                </div>
              );
            })}
          </div>
          <Field label="Комментарий"><Textarea value={purchaseForm.note} onChange={(event) => setPurchaseForm({ ...purchaseForm, note: event.target.value })} /></Field>
          <div className="flex items-center justify-between rounded-lg bg-muted p-3">
            <span className="text-sm text-muted-foreground">Итого с налогом</span>
            <b className="text-lg tabular-nums">{money(purchaseTotal)}</b>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPurchaseOpen(false)}>Отмена</Button>
            <Button
              disabled={busy}
              onClick={() =>
                void run(
                  async () => {
                    await api("/api/inventory/purchases", json(purchaseForm));
                    setPurchaseOpen(false);
                    setTab("purchases");
                  },
                  "Черновик поставки сохранён",
                )
              }
            >
              {busy && <Loader2 className="animate-spin" />}
              Сохранить черновик
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(directory)} onOpenChange={(open) => !open && setDirectory(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {directory === "category" ? "Новая категория" : directory === "unit" ? "Новая единица" : directory === "warehouse" ? "Новый склад" : "Новый поставщик"}
            </DialogTitle>
            <DialogDescription>Код используется во внутренних ссылках и после создания не меняется.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Внутренний код"><Input value={directoryForm.code} onChange={(event) => setDirectoryForm({ ...directoryForm, code: event.target.value })} /></Field>
            <Field label="Название"><Input value={directoryForm.name} onChange={(event) => setDirectoryForm({ ...directoryForm, name: event.target.value })} /></Field>
            {directory === "category" && <Field label="Стратегия списания"><NativeSelect value={directoryForm.depletionStrategy} onChange={(value) => setDirectoryForm({ ...directoryForm, depletionStrategy: value })}><option value="fefo">FEFO</option><option value="fifo">FIFO</option></NativeSelect></Field>}
            {directory === "unit" && <>
              <Field label="Обозначение"><Input value={directoryForm.symbol} onChange={(event) => setDirectoryForm({ ...directoryForm, symbol: event.target.value })} /></Field>
              <Field label="Точность"><Input type="number" min="0" max="6" value={directoryForm.precision} onChange={(event) => setDirectoryForm({ ...directoryForm, precision: Number(event.target.value) })} /></Field>
            </>}
            {directory === "warehouse" && <>
              <Field label="Филиал"><NativeSelect value={directoryForm.branchId} onChange={(value) => setDirectoryForm({ ...directoryForm, branchId: value })}><option value="">Без филиала</option>{options.branches.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</NativeSelect></Field>
              <div className="sm:col-span-2">
                <Field label="Материально ответственные">
                  <div className="grid gap-2 rounded-lg border p-3 sm:grid-cols-2">
                    {options.memberships.map((membership) => (
                      <label key={membership.id} className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={directoryForm.responsibleMembershipIds.includes(membership.id)}
                          onChange={(event) => setDirectoryForm({
                            ...directoryForm,
                            responsibleMembershipIds: event.target.checked
                              ? [...directoryForm.responsibleMembershipIds, membership.id]
                              : directoryForm.responsibleMembershipIds.filter((id) => id !== membership.id),
                          })}
                        />
                        {membership.name}
                      </label>
                    ))}
                  </div>
                </Field>
              </div>
            </>}
            {directory === "supplier" && <>
              <Field label="ИНН"><Input value={directoryForm.taxId} onChange={(event) => setDirectoryForm({ ...directoryForm, taxId: event.target.value })} /></Field>
              <Field label="Телефон"><Input value={directoryForm.phone} onChange={(event) => setDirectoryForm({ ...directoryForm, phone: event.target.value })} /></Field>
              <Field label="Email"><Input type="email" value={directoryForm.email} onChange={(event) => setDirectoryForm({ ...directoryForm, email: event.target.value })} /></Field>
            </>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDirectory(null)}>Отмена</Button>
            <Button
              disabled={busy || !directory}
              onClick={() =>
                void run(
                  async () => {
                    const endpoint = directory === "category" ? "categories" : directory === "unit" ? "units" : directory === "warehouse" ? "warehouses" : "suppliers";
                    await api(`/api/inventory/${endpoint}`, json({
                      ...directoryForm,
                      branchId: directoryForm.branchId ? Number(directoryForm.branchId) : null,
                    }));
                    setDirectory(null);
                    setDirectoryForm({ code: "", name: "", depletionStrategy: "fefo", symbol: "", precision: 0, branchId: "", responsibleMembershipIds: [], taxId: "", phone: "", email: "" });
                  },
                  "Справочник обновлён",
                )
              }
            >
              {busy && <Loader2 className="animate-spin" />}
              Создать
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(reservationToRelease)} onOpenChange={(open) => !open && setReservationToRelease(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Освободить резерв?</DialogTitle>
            <DialogDescription>
              {reservationToRelease?.sourceLabel}. Партии снова станут доступны для новых резервов; история и allocations сохранятся.
            </DialogDescription>
          </DialogHeader>
          <Field label="Причина освобождения">
            <Textarea
              value={releaseReason}
              onChange={(event) => setReleaseReason(event.target.value)}
              placeholder="Например: приём отменён или заказ изменён"
            />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReservationToRelease(null)}>Отмена</Button>
            <Button
              disabled={busy || !releaseReason.trim()}
              onClick={() =>
                void run(
                  async () => {
                    await api(
                      `/api/inventory/reservations/${reservationToRelease?.id}/release`,
                      json({ reason: releaseReason }),
                    );
                    setReservationToRelease(null);
                  },
                  "Резерв освобождён",
                )
              }
            >
              {busy && <Loader2 className="animate-spin" />}
              Освободить
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(reverseMovement)} onOpenChange={(open) => !open && setReverseMovement(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Сторнировать движение?</DialogTitle>
            <DialogDescription>Исходная запись сохранится. Будет создано новое компенсирующее движение на противоположное количество.</DialogDescription>
          </DialogHeader>
          <Field label="Причина"><Textarea value={reverseReason} onChange={(event) => setReverseReason(event.target.value)} placeholder="Опишите причину исправления" /></Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReverseMovement(null)}>Отмена</Button>
            <Button
              variant="destructive"
              disabled={busy || !reverseReason.trim()}
              onClick={() =>
                void run(
                  async () => {
                    await api(`/api/inventory/movements/${reverseMovement?.id}/reverse`, json({ reason: reverseReason }));
                    setReverseMovement(null);
                  },
                  "Компенсирующее движение создано",
                )
              }
            >
              {busy && <Loader2 className="animate-spin" />}
              Создать сторно
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function DirectoryCard({
  title,
  items,
  action,
}: {
  title: string;
  items: Array<{ id: string; title: string; secondary: string; status: string; control?: React.ReactNode }>;
  action?: () => void;
}) {
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between">
        <CardTitle className="text-base">{title}</CardTitle>
        {action && <Button variant="outline" size="sm" onClick={action}><Plus />Добавить</Button>}
      </CardHeader>
      <CardContent className="space-y-2">
        {items.map((item) => (
          <div key={item.id} className="rounded-lg border p-3">
            <div className="flex items-center justify-between gap-3">
              <b className="text-sm">{item.title}</b>
              {item.status !== "active" && <span className="rounded-full bg-muted px-2 py-1 text-xs text-muted-foreground">Деактивирован</span>}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">{item.secondary}</p>
            {item.control && <div className="mt-3 max-w-xs">{item.control}</div>}
          </div>
        ))}
        {!items.length && (
          <div className="flex min-h-28 flex-col items-center justify-center text-sm text-muted-foreground">
            <Warehouse className="mb-2 size-6 opacity-60" />
            Пока пусто
          </div>
        )}
      </CardContent>
    </Card>
  );
}
