import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  Boxes,
  History,
  Loader2,
  PackagePlus,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Warehouse,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/auth-context";
import { useAutoRefreshOnFocus } from "@/lib/use-auto-refresh";
import { Input } from "@/components/ui/input";
import { RecordActionsMenu, type RecordAction } from "@/components/ui/record-actions-menu";
import { cn } from "@/lib/utils";
import {
  InvEmptyState,
  InvFilterChip,
  InvKpiStrip,
  InvPagination,
  InvPanel,
  InvSelect,
  InvStatusDot,
  emptyInventoryOptions,
  invApi,
  invDate,
  invDateTime,
  invJson,
  invQty,
  outlineBtn,
  pluralRu,
  primaryBtn,
  type ConsumptionSourceType,
  type InventoryAlerts,
  type InventoryCount,
  type InventoryOptions,
  type Item,
  type Movement,
  type Purchase,
  type Reservation,
  type ServiceConsumption,
  type ServiceOption,
  type ServiceRecipe,
  type Transfer,
} from "./inventory-shared";
import {
  DepletionPreviewDrawer,
  DirectoryFormDrawer,
  ItemDetailDrawer,
  ItemFormDrawer,
  MinStockDrawer,
  OpeningBalanceDrawer,
  ReasonConfirmDrawer,
} from "./inventory-item-drawers";
import {
  ConsumptionFormDrawer,
  CountFormDrawer,
  CountSubmitDrawer,
  PurchaseDetailDrawer,
  PurchaseFormDrawer,
  RecipeFormDrawer,
  ReservationFormDrawer,
  TransferFormDrawer,
  TransferReceiveDrawer,
} from "./inventory-doc-drawers";
import { InventoryDocumentsTab, type DocSubTab } from "./inventory-documents-tab";
import { InventoryRecipesTab, type RecipeSubTab } from "./inventory-recipes-tab";

type TopTab = "overview" | "items" | "documents" | "recipes" | "movements" | "directories";

const ITEM_PAGE_SIZE = 14;
const MOVEMENT_PAGE_SIZE = 15;

export function InventoryPage() {
  const { user } = useAuth();
  const canManage = Boolean(user?.permissions.includes("inventory.manage"));
  const canApprove = Boolean(user?.permissions.includes("inventory.approve"));
  const canViewRecipes = Boolean(user?.permissions.includes("billing.services.view"));
  const canManageRecipes = canManage && Boolean(user?.permissions.includes("billing.services.manage"));
  const canUseAppointmentSource = Boolean(user?.permissions.includes("appointments.view"));
  const canUseOrderSource = Boolean(user?.permissions.includes("billing.invoices.view"));

  const consumptionSourceTypes = useMemo(
    () =>
      [
        user?.permissions.includes("billing.invoices.view") && { value: "invoice" as const, label: "Счёт" },
        user?.permissions.includes("medical_records.view") && { value: "medical_record" as const, label: "Медкарта" },
        user?.permissions.includes("vaccinations.view") && { value: "vaccination" as const, label: "Вакцинация" },
        user?.permissions.includes("hospital.view") && { value: "inpatient" as const, label: "Стационар" },
      ].filter(Boolean) as Array<{ value: ConsumptionSourceType; label: string }>,
    [user?.permissions],
  );
  const canViewConsumptions = consumptionSourceTypes.length > 0;
  const canManageConsumptions =
    canManage &&
    Boolean(
      user?.permissions.some((p) =>
        ["billing.invoices.issue", "medical_records.write", "vaccinations.manage", "hospital.execute"].includes(p),
      ),
    );

  // Navigation
  const [tab, setTab] = useState<TopTab>("overview");
  const [docSubTab, setDocSubTab] = useState<DocSubTab>("purchases");
  const [recipeSubTab, setRecipeSubTab] = useState<RecipeSubTab>("recipes");

  // Data
  const [options, setOptions] = useState<InventoryOptions>(emptyInventoryOptions);
  const [items, setItems] = useState<Item[]>([]);
  const [activeItems, setActiveItems] = useState<Item[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [movements, setMovements] = useState<Movement[]>([]);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [counts, setCounts] = useState<InventoryCount[]>([]);
  const [alerts, setAlerts] = useState<InventoryAlerts | null>(null);
  const [services, setServices] = useState<ServiceOption[]>([]);
  const [serviceRecipes, setServiceRecipes] = useState<ServiceRecipe[]>([]);
  const [serviceConsumptions, setServiceConsumptions] = useState<ServiceConsumption[]>([]);

  // Filters
  const [query, setQuery] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [warehouseFilter, setWarehouseFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [itemFilter, setItemFilter] = useState<"all" | "low" | "empty">("all");
  const [itemPage, setItemPage] = useState(1);
  const [movementFilter, setMovementFilter] = useState<
    "all" | "receipt" | "opening" | "consumption" | "transfer" | "count" | "reversal"
  >("all");
  const [movementWarehouseFilter, setMovementWarehouseFilter] = useState("");
  const [movementPage, setMovementPage] = useState(1);

  // Status
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Drawers
  const [detailItem, setDetailItem] = useState<Item | null>(null);
  const [itemFormOpen, setItemFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<Item | null>(null);
  const [openingItem, setOpeningItem] = useState<Item | null>(null);
  const [previewItem, setPreviewItem] = useState<Item | null>(null);
  const [minStockItem, setMinStockItem] = useState<Item | null>(null);
  const [directoryType, setDirectoryType] = useState<"category" | "unit" | "warehouse" | "supplier" | null>(null);

  const [detailPurchase, setDetailPurchase] = useState<Purchase | null>(null);
  const [purchaseFormOpen, setPurchaseFormOpen] = useState(false);
  const [transferFormOpen, setTransferFormOpen] = useState(false);
  const [transferToReceive, setTransferToReceive] = useState<Transfer | null>(null);
  const [reservationFormOpen, setReservationFormOpen] = useState(false);
  const [countFormOpen, setCountFormOpen] = useState(false);
  const [countToSubmit, setCountToSubmit] = useState<InventoryCount | null>(null);
  const [recipeFormOpen, setRecipeFormOpen] = useState(false);
  const [editingRecipe, setEditingRecipe] = useState<ServiceRecipe | null>(null);
  const [sourceRecipe, setSourceRecipe] = useState<ServiceRecipe | null>(null);
  const [consumptionFormOpen, setConsumptionFormOpen] = useState(false);

  // Generic reason/confirm drawer
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    reasonLabel?: string;
    reasonPlaceholder?: string;
    requireReason?: boolean;
    confirmLabel: string;
    destructive?: boolean;
    onConfirm: (reason: string) => Promise<void>;
    successMessage: string;
  } | null>(null);

  const load = useCallback(
    async (quiet = false) => {
      if (!quiet) setLoading(true);
      setError("");
      try {
        const itemParams = new URLSearchParams({
          limit: "100",
          status: showArchived ? "deactivated" : "active",
          query,
        });
        if (warehouseFilter) itemParams.set("warehouseId", warehouseFilter);
        if (categoryFilter) itemParams.set("categoryId", categoryFilter);

        const [
          nextOptions,
          nextItems,
          nextActiveItems,
          nextAlerts,
          nextReservations,
          nextTransfers,
          nextCounts,
          nextPurchases,
          nextMovements,
          nextServices,
          nextRecipes,
          nextConsumptions,
        ] = await Promise.all([
          invApi<InventoryOptions>("/api/inventory/options"),
          invApi<{ items: Item[] }>(`/api/inventory/items?${itemParams}`),
          invApi<{ items: Item[] }>("/api/inventory/items?limit=100&status=active"),
          invApi<InventoryAlerts>("/api/inventory/alerts?limit=100&expiryDays=30"),
          invApi<{ items: Reservation[] }>("/api/inventory/reservations?limit=100"),
          invApi<{ items: Transfer[] }>("/api/inventory/transfers?limit=100"),
          invApi<{ items: InventoryCount[] }>("/api/inventory/counts?limit=100"),
          invApi<{ items: Purchase[] }>("/api/inventory/purchases?limit=100"),
          invApi<{ items: Movement[] }>("/api/inventory/movements?limit=100"),
          canViewRecipes
            ? invApi<{ items: ServiceOption[] }>("/api/services?includeArchived=true")
            : Promise.resolve({ items: [] }),
          canViewRecipes
            ? invApi<{ items: ServiceRecipe[] }>(
                `/api/inventory/service-recipes?limit=100${canManageRecipes ? "&includeDraft=true" : ""}`,
              )
            : Promise.resolve({ items: [] }),
          canViewConsumptions
            ? invApi<{ items: ServiceConsumption[] }>("/api/inventory/service-consumptions?limit=100")
            : Promise.resolve({ items: [] }),
        ]);

        setOptions(nextOptions);
        setItems(nextItems.items);
        setActiveItems(nextActiveItems.items);
        setAlerts(nextAlerts);
        setReservations(nextReservations.items);
        setTransfers(nextTransfers.items);
        setCounts(nextCounts.items);
        setPurchases(nextPurchases.items);
        setMovements(nextMovements.items);
        setServices(nextServices.items);
        setServiceRecipes(nextRecipes.items);
        setServiceConsumptions(nextConsumptions.items);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Не удалось загрузить склад");
      } finally {
        setLoading(false);
      }
    },
    [canManageRecipes, canViewConsumptions, canViewRecipes, categoryFilter, query, showArchived, warehouseFilter],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 200);
    return () => window.clearTimeout(timer);
  }, [load]);

  useAutoRefreshOnFocus(() => void load(true));

  const run = async (operation: () => Promise<void>, successMessage: string) => {
    setBusy(true);
    try {
      await operation();
      toast.success(successMessage);
      await load(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Не удалось выполнить операцию");
    } finally {
      setBusy(false);
    }
  };

  const canReverseConsumption = (c: ServiceConsumption) =>
    canManage &&
    Boolean(
      c.sourceType === "invoice"
        ? user?.permissions.includes("billing.invoices.cancel")
        : c.sourceType === "medical_record"
          ? user?.permissions.includes("medical_records.write")
          : c.sourceType === "inpatient"
            ? user?.permissions.includes("hospital.execute")
            : user?.permissions.includes("vaccinations.manage"),
    );

  const activeWarehouses = options.warehouses.filter((w) => w.status === "active");
  const activeCategories = options.categories.filter((c) => c.status === "active");
  const alertTotal = alerts ? alerts.totals.lowStock + alerts.totals.expiry : 0;
  const openDocsCount =
    purchases.filter((p) => p.status === "draft").length +
    transfers.filter((t) => t.status === "shipped").length +
    counts.filter((c) => c.status === "counted" || c.status === "recount_requested").length +
    reservations.filter((r) => r.status === "active").length;

  const topTabs: Array<{ id: TopTab; label: string; count?: number; visible: boolean }> = [
    { id: "overview", label: "Обзор", count: alertTotal || undefined, visible: true },
    { id: "items", label: "Остатки", count: activeItems.length || undefined, visible: true },
    { id: "documents", label: "Документы", count: openDocsCount || undefined, visible: true },
    {
      id: "recipes",
      label: "Списания и нормы",
      visible: canViewRecipes || canViewConsumptions,
    },
    { id: "movements", label: "Движения", visible: true },
    { id: "directories", label: "Справочники", visible: true },
  ];

  // Filtered items
  const filteredItems = useMemo(() => {
    if (itemFilter === "low") return items.filter((e) => e.minStock > 0 && e.quantity <= e.minStock);
    if (itemFilter === "empty") return items.filter((e) => e.quantity <= 0);
    return items;
  }, [items, itemFilter]);
  const itemPages = Math.max(1, Math.ceil(filteredItems.length / ITEM_PAGE_SIZE));
  const safeItemPage = Math.min(itemPage, itemPages);
  const pagedItems = filteredItems.slice(
    (safeItemPage - 1) * ITEM_PAGE_SIZE,
    safeItemPage * ITEM_PAGE_SIZE,
  );

  // Filtered movements
  const filteredMovements = useMemo(() => {
    return movements.filter((entry) => {
      if (movementWarehouseFilter && entry.warehouseId !== movementWarehouseFilter) return false;
      if (movementFilter === "all") return true;
      if (movementFilter === "receipt") return entry.sourceType === "purchase";
      if (movementFilter === "consumption") return entry.sourceType === "service_consumption";
      if (movementFilter === "transfer") return entry.sourceType.startsWith("transfer_");
      if (movementFilter === "count") return entry.sourceType === "inventory_count_approval";
      return entry.movementType === movementFilter;
    });
  }, [movements, movementFilter, movementWarehouseFilter]);
  const movementPages = Math.max(1, Math.ceil(filteredMovements.length / MOVEMENT_PAGE_SIZE));
  const safeMovementPage = Math.min(movementPage, movementPages);
  const pagedMovements = filteredMovements.slice(
    (safeMovementPage - 1) * MOVEMENT_PAGE_SIZE,
    safeMovementPage * MOVEMENT_PAGE_SIZE,
  );

  // Contextual Primary CTA
  const renderPrimaryCta = () => {
    if (!canManage) return null;
    if (tab === "overview" || tab === "items") {
      return (
        <button
          type="button"
          className={primaryBtn}
          onClick={() => {
            setEditingItem(null);
            setItemFormOpen(true);
          }}
        >
          <Plus className="size-4" />
          Новая позиция
        </button>
      );
    }
    if (tab === "documents") {
      if (docSubTab === "purchases") {
        return (
          <button type="button" className={primaryBtn} onClick={() => setPurchaseFormOpen(true)}>
            <PackagePlus className="size-4" />
            Новая поставка
          </button>
        );
      }
      if (docSubTab === "transfers") {
        return (
          <button
            type="button"
            className={primaryBtn}
            disabled={activeWarehouses.length < 2}
            onClick={() => setTransferFormOpen(true)}
          >
            <Plus className="size-4" />
            Новое перемещение
          </button>
        );
      }
      if (docSubTab === "counts") {
        return (
          <button
            type="button"
            className={primaryBtn}
            disabled={!activeItems.some((e) => e.quantity > 0)}
            onClick={() => setCountFormOpen(true)}
          >
            <Plus className="size-4" />
            Инвентаризация
          </button>
        );
      }
      if (docSubTab === "reservations" && (canUseAppointmentSource || canUseOrderSource)) {
        return (
          <button type="button" className={primaryBtn} onClick={() => setReservationFormOpen(true)}>
            <Plus className="size-4" />
            Новый резерв
          </button>
        );
      }
    }
    if (tab === "recipes") {
      if (recipeSubTab === "recipes" && canManageRecipes) {
        return (
          <button
            type="button"
            className={primaryBtn}
            onClick={() => {
              setEditingRecipe(null);
              setSourceRecipe(null);
              setRecipeFormOpen(true);
            }}
          >
            <Plus className="size-4" />
            Новая норма
          </button>
        );
      }
      if (recipeSubTab === "consumptions" && canManageConsumptions) {
        return (
          <button type="button" className={primaryBtn} onClick={() => setConsumptionFormOpen(true)}>
            <Plus className="size-4" />
            Провести списание
          </button>
        );
      }
    }
    return null;
  };

  const itemActions = (item: Item): RecordAction[] => {
    const actions: RecordAction[] = [
      {
        id: "detail",
        label: "Карточка и партии",
        onSelect: () => setDetailItem(item),
      },
    ];
    if (item.status === "active") {
      actions.push({
        id: "preview",
        label: "Подбор партий",
        onSelect: () => setPreviewItem(item),
      });
    }
    if (canManage && item.status === "active") {
      actions.push(
        {
          id: "edit",
          label: "Редактировать",
          onSelect: () => {
            setEditingItem(item);
            setItemFormOpen(true);
          },
        },
        {
          id: "opening",
          label: "Начальный остаток",
          onSelect: () => setOpeningItem(item),
        },
        {
          id: "min-stock",
          label: "Изменить минимум",
          onSelect: () => setMinStockItem(item),
        },
        {
          id: "deactivate",
          label: "В архив",
          destructive: true,
          onSelect: () =>
            void run(
              async () => {
                await invApi(`/api/inventory/items/${item.id}/status`, invJson({ status: "deactivated" }, "PATCH"));
              },
              "Позиция перенесена в архив",
            ),
        },
      );
    }
    if (canManage && item.status === "deactivated") {
      actions.push({
        id: "restore",
        label: "Восстановить",
        onSelect: () =>
          void run(
            async () => {
              await invApi(`/api/inventory/items/${item.id}/status`, invJson({ status: "active" }, "PATCH"));
            },
            "Позиция восстановлена",
          ),
      });
    }
    return actions;
  };

  if (loading) {
    return (
      <div className="flex min-h-[420px] items-center justify-center text-[13.5px] text-[#525866]">
        <Loader2 className="mr-2 size-4 animate-spin" />
        Загружаем склад…
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex min-h-[280px] flex-col items-center justify-center gap-3 rounded-[12px] border border-[#FECDCA] bg-white p-8 text-center">
        <AlertCircle className="size-7 text-[#B42318]" />
        <div>
          <p className="font-heading text-[15px] font-semibold text-[#111318]">
            Склад временно недоступен
          </p>
          <p className="mt-1 text-[13px] text-[#525866]">{error}</p>
        </div>
        <button type="button" className={outlineBtn} onClick={() => void load()}>
          <RefreshCw className="size-3.5" />
          Повторить
        </button>
      </div>
    );
  }

  return (
    <div className="w-full max-w-none space-y-4">
      {/* Row 1: Title + 6 tabs in 1 row + actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4">
          <h1 className="font-heading text-[21px] leading-tight font-semibold tracking-[-0.02em] text-[#111318]">
            Склад
          </h1>
          <nav
            aria-label="Разделы склада"
            className="no-scrollbar flex max-w-full items-center gap-0.5 overflow-x-auto rounded-[10px] border border-[#E4E7EC] bg-[#ECEEF2] p-0.5"
          >
            {topTabs
              .filter((t) => t.visible)
              .map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={cn(
                    "flex h-8 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[8px] px-3 text-[13px] font-medium transition-colors",
                    tab === t.id
                      ? "bg-white text-[#111318] shadow-xs"
                      : "text-[#525866] hover:text-[#111318]",
                  )}
                >
                  {t.label}
                  {t.count !== undefined && (
                    <span
                      className={cn(
                        "rounded px-1.5 py-0.5 text-[11px] font-medium tabular-nums",
                        tab === t.id
                          ? "bg-[#F2F4F7] text-[#111318]"
                          : "bg-white/70 text-[#525866]",
                      )}
                    >
                      {t.count}
                    </span>
                  )}
                </button>
              ))}
          </nav>
        </div>

        <div className="flex items-center gap-2">
          {renderPrimaryCta()}
        </div>
      </div>

      {/* TAB 1: OVERVIEW */}
      {tab === "overview" && alerts && (
        <div className="space-y-4">
          <InvKpiStrip
            items={[
              {
                label: "Активных позиций",
                value: String(activeItems.length),
                sublabel: pluralRu(activeWarehouses.length, "активный склад", "активных склада", "активных складов"),
                onClick: () => {
                  setItemFilter("all");
                  setTab("items");
                },
              },
              {
                label: "Ниже минимума",
                value: String(alerts.totals.lowStock),
                sublabel: alerts.totals.lowStock > 0 ? "Требуется пополнение" : "Запас в норме",
                tone: alerts.totals.lowStock > 0 ? "risk" : "positive",
                onClick: () => {
                  setItemFilter("low");
                  setTab("items");
                },
              },
              {
                label: "Срок годности (30 дн.)",
                value: String(alerts.totals.expiry),
                sublabel: alerts.totals.expiry > 0 ? "Партии требуют контроля" : "Близких сроков нет",
                tone: alerts.totals.expiry > 0 ? "risk" : "default",
              },
              {
                label: "Ожидаемые приходы",
                value: String(alerts.totals.expectedReceipts),
                sublabel: "Поставки и перемещения в пути",
                onClick: () => {
                  setDocSubTab("purchases");
                  setTab("documents");
                },
              },
            ]}
          />

          <div className="grid gap-4 xl:grid-cols-3">
            <InvPanel
              title="Ниже минимума"
              icon={AlertTriangle}
              count={alerts.totals.lowStock}
            >
              <div className="divide-y divide-[#EEF0F3]">
                {alerts.lowStock.map((entry) => {
                  const full = activeItems.find((i) => i.id === entry.itemId);
                  return (
                    <div
                      key={entry.itemId}
                      onClick={() => full && setDetailItem(full)}
                      className={cn(
                        "flex items-center justify-between gap-3 px-4 py-3 transition-colors",
                        full && "cursor-pointer hover:bg-[#FAFBFB]",
                      )}
                    >
                      <div className="min-w-0">
                        <div className="truncate text-[13.5px] font-medium text-[#111318]">
                          {entry.itemName}
                        </div>
                        <div className="mt-0.5 text-[12px] text-[#868C98]">
                          В поставках: {invQty(entry.expectedPurchaseQuantity)} {entry.unit}
                          {" · "}в пути: {invQty(entry.inTransitQuantity)} {entry.unit}
                        </div>
                      </div>
                      <div className="shrink-0 text-right text-[13px] font-semibold text-[#B42318] tabular-nums">
                        {invQty(entry.onHandQuantity)} / {invQty(entry.minStock)} {entry.unit}
                      </div>
                    </div>
                  );
                })}
                {!alerts.lowStock.length && (
                  <InvEmptyState title="Все позиции выше минимума" />
                )}
              </div>
            </InvPanel>

            <InvPanel
              title="Сроки партий"
              icon={AlertCircle}
              count={alerts.totals.expiry}
            >
              <div className="divide-y divide-[#EEF0F3]">
                {alerts.expiryAlerts.map((entry) => (
                  <div
                    key={`${entry.batchId}:${entry.warehouseId}`}
                    className="flex items-center justify-between gap-3 px-4 py-3"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-[13.5px] font-medium text-[#111318]">
                          {entry.itemName}
                        </span>
                        <InvStatusDot
                          label={
                            entry.daysUntilExpiry < 0
                              ? `истёк ${Math.abs(entry.daysUntilExpiry)} дн.`
                              : entry.daysUntilExpiry === 0
                                ? "истекает сегодня"
                                : `${entry.daysUntilExpiry} дн.`
                          }
                          tone="risk"
                        />
                      </div>
                      <div className="mt-0.5 text-[12px] text-[#525866]">
                        {entry.serialNumber
                          ? `Серия ${entry.serialNumber}`
                          : entry.batchNumber
                            ? `Партия ${entry.batchNumber}`
                            : "Без номера"}
                        {" · "}до {invDate(entry.expiresAt)}
                      </div>
                      <div className="text-[11.5px] text-[#868C98]">{entry.warehouseName}</div>
                    </div>
                    <div className="shrink-0 text-right text-[13px] font-semibold text-[#111318] tabular-nums">
                      {invQty(entry.quantity)} {entry.unit}
                    </div>
                  </div>
                ))}
                {!alerts.expiryAlerts.length && (
                  <InvEmptyState title="Партий с близким сроком нет" />
                )}
              </div>
            </InvPanel>

            <InvPanel
              title="Ожидаемые приходы"
              icon={PackagePlus}
              count={alerts.totals.expectedReceipts}
            >
              <div className="divide-y divide-[#EEF0F3]">
                {alerts.expectedReceipts.map((entry) => (
                  <div
                    key={`${entry.sourceType}:${entry.sourceId}:${entry.sourceLineId}`}
                    className="flex items-center justify-between gap-3 px-4 py-3"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-[13.5px] font-medium text-[#111318]">
                        {entry.itemName}
                      </div>
                      <div className="mt-0.5 text-[12px] text-[#525866]">
                        {entry.sourceType === "purchase" ? "Поставка" : "Перемещение"}{" "}
                        {entry.documentNumber}
                        {entry.counterpartyName ? ` · ${entry.counterpartyName}` : ""}
                      </div>
                      <div className="text-[11.5px] text-[#868C98]">
                        {entry.warehouseName}
                        {" · "}
                        {entry.expectedAt
                          ? `ожидается ${invDate(entry.expectedAt)}`
                          : entry.sourceType === "transfer"
                            ? "в пути"
                            : "дата не задана"}
                      </div>
                    </div>
                    <div className="shrink-0 text-right text-[13px] font-semibold text-[#111318] tabular-nums">
                      {invQty(entry.quantity)} {entry.unit}
                    </div>
                  </div>
                ))}
                {!alerts.expectedReceipts.length && (
                  <InvEmptyState title="Ожидаемых приходов нет" />
                )}
              </div>
            </InvPanel>
          </div>
        </div>
      )}

      {/* TAB 2: ITEMS */}
      {tab === "items" && (
        <InvPanel
          title={showArchived ? "Архив товаров" : "Товары и остатки"}
          icon={Boxes}
          count={filteredItems.length}
        >
          {/* Compact Filter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#EEF0F3] bg-[#FAFBFB] px-4 py-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <InvFilterChip
                active={itemFilter === "all"}
                onClick={() => {
                  setItemFilter("all");
                  setItemPage(1);
                }}
              >
                Все{items.length ? ` · ${items.length}` : ""}
              </InvFilterChip>
              <InvFilterChip
                active={itemFilter === "low"}
                onClick={() => {
                  setItemFilter("low");
                  setItemPage(1);
                }}
              >
                Ниже минимума
                {items.some((e) => e.minStock > 0 && e.quantity <= e.minStock)
                  ? ` · ${items.filter((e) => e.minStock > 0 && e.quantity <= e.minStock).length}`
                  : ""}
              </InvFilterChip>
              <InvFilterChip
                active={itemFilter === "empty"}
                onClick={() => {
                  setItemFilter("empty");
                  setItemPage(1);
                }}
              >
                Без остатка
                {items.some((e) => e.quantity <= 0)
                  ? ` · ${items.filter((e) => e.quantity <= 0).length}`
                  : ""}
              </InvFilterChip>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="w-44">
                <InvSelect
                  ariaLabel="Фильтр по складу"
                  value={warehouseFilter}
                  placeholder="Все склады"
                  options={activeWarehouses.map((w) => ({ value: w.id, label: w.name }))}
                  onChange={(val) => {
                    setWarehouseFilter(val);
                    setItemPage(1);
                  }}
                />
              </div>
              <div className="w-40">
                <InvSelect
                  ariaLabel="Фильтр по категории"
                  value={categoryFilter}
                  placeholder="Все категории"
                  options={activeCategories.map((c) => ({ value: c.id, label: c.name }))}
                  onChange={(val) => {
                    setCategoryFilter(val);
                    setItemPage(1);
                  }}
                />
              </div>
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-[#868C98]" />
                <Input
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setItemPage(1);
                  }}
                  placeholder="Название или штрихкод"
                  className="h-[34px] w-56 border-[#E4E7EC] bg-white pl-8 text-[13px]"
                />
              </div>
              <button
                type="button"
                className={cn(outlineBtn, showArchived && "border-[#111318] bg-[#111318] text-white hover:bg-[#232732]")}
                onClick={() => {
                  setShowArchived((v) => !v);
                  setItemPage(1);
                }}
              >
                <Archive className="size-3.5" />
                {showArchived ? "Активные" : "Архив"}
              </button>
            </div>
          </div>

          {/* Zero-scroll 1440px table */}
          <div className="hidden grid-cols-[minmax(280px,2fr)_minmax(120px,0.9fr)_110px_85px_125px_110px_48px] gap-3 border-b border-[#EEF0F3] bg-[#FAFBFB] px-4 py-2 text-[11.5px] font-medium text-[#868C98] md:grid">
            <span>Позиция</span>
            <span>Категория</span>
            <span className="text-right">Остаток</span>
            <span className="text-right">Минимум</span>
            <span>Учёт</span>
            <span>Срок до</span>
            <span />
          </div>

          <div className="divide-y divide-[#EEF0F3]">
            {pagedItems.map((item) => {
              const isLow = item.minStock > 0 && item.quantity <= item.minStock;
              return (
                <div
                  key={item.id}
                  onClick={() => setDetailItem(item)}
                  className="grid cursor-pointer items-center gap-2 px-4 py-3 transition-colors hover:bg-[#FAFBFB] md:grid-cols-[minmax(280px,2fr)_minmax(120px,0.9fr)_110px_85px_125px_110px_48px] md:gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-[13.5px] font-medium text-[#111318]">
                        {item.name}
                      </span>
                      {isLow && item.status === "active" && (
                        <InvStatusDot label="Ниже минимума" tone="risk" />
                      )}
                      {item.status === "deactivated" && (
                        <InvStatusDot label="В архиве" tone="neutral" />
                      )}
                    </div>
                    {item.barcode && (
                      <div className="mt-0.5 truncate text-[12px] text-[#868C98] tabular-nums">
                        {item.barcode}
                      </div>
                    )}
                  </div>

                  <div className="truncate text-[13px] text-[#525866]">{item.categoryName}</div>

                  <div
                    className={cn(
                      "text-[13.5px] font-semibold tabular-nums md:text-right",
                      isLow ? "text-[#B42318]" : "text-[#111318]",
                    )}
                  >
                    {invQty(item.quantity)} {item.storageUnitSymbol}
                  </div>

                  <div className="text-[13px] text-[#525866] tabular-nums md:text-right">
                    {invQty(item.minStock)}
                  </div>

                  <div className="text-[12.5px] text-[#525866]">
                    {item.trackSerials ? "Серийный" : item.trackBatches ? "По партиям" : "Без партий"}
                  </div>

                  <div className="text-[12.5px] text-[#525866] tabular-nums">
                    {invDate(item.nearestExpiry)}
                  </div>

                  <div className="flex justify-end" onClick={(e) => e.stopPropagation()}>
                    <RecordActionsMenu compact actions={itemActions(item)} />
                  </div>
                </div>
              );
            })}
            {!pagedItems.length && (
              <InvEmptyState
                icon={Boxes}
                title={
                  showArchived
                    ? "В архиве нет позиций"
                    : query || warehouseFilter || categoryFilter || itemFilter !== "all"
                      ? "Ничего не найдено по заданным фильтрам"
                      : "Товаров пока нет"
                }
                description={
                  canManage && !showArchived
                    ? "Добавьте первый товар или препарат, затем внесите остаток или оформите поставку."
                    : undefined
                }
                action={
                  canManage && !showArchived ? (
                    <button
                      type="button"
                      className={primaryBtn}
                      onClick={() => {
                        setEditingItem(null);
                        setItemFormOpen(true);
                      }}
                    >
                      Новая позиция
                    </button>
                  ) : undefined
                }
              />
            )}
          </div>

          <InvPagination
            page={safeItemPage}
            pages={itemPages}
            total={filteredItems.length}
            pageSize={ITEM_PAGE_SIZE}
            onPage={setItemPage}
          />
        </InvPanel>
      )}

      {/* TAB 3: DOCUMENTS */}
      {tab === "documents" && (
        <InventoryDocumentsTab
          subTab={docSubTab}
          onSubTabChange={setDocSubTab}
          purchases={purchases}
          transfers={transfers}
          counts={counts}
          reservations={reservations}
          canManage={canManage}
          canApprove={canApprove}
          canCreateTransfer={activeWarehouses.length >= 2}
          canCreateReservation={canUseAppointmentSource || canUseOrderSource}
          canCreateCount={activeItems.some((e) => e.quantity > 0)}
          onNewPurchase={() => setPurchaseFormOpen(true)}
          onOpenPurchase={(p) => setDetailPurchase(p)}
          onPostPurchase={(id) =>
            void run(async () => {
              await invApi(`/api/inventory/purchases/${id}/post`, { method: "POST" });
              setDetailPurchase(null);
            }, "Поставка проведена, остатки обновлены")
          }
          onCancelPurchase={(id) =>
            void run(async () => {
              await invApi(`/api/inventory/purchases/${id}/cancel`, invJson({ reasonCode: "user_cancelled" }));
              setDetailPurchase(null);
            }, "Черновик поставки отменён")
          }
          onNewTransfer={() => setTransferFormOpen(true)}
          onShipTransfer={(transfer) =>
            setConfirmState({
              title: "Подтвердить отправку?",
              description: `${transfer.documentNumber}: ${transfer.fromWarehouseName} → ${transfer.toWarehouseName}. Партии покинут склад отправления.`,
              confirmLabel: "Отправить",
              successMessage: "Перемещение отправлено",
              onConfirm: async () => {
                await invApi(`/api/inventory/transfers/${transfer.id}/ship`, { method: "POST" });
              },
            })
          }
          onReceiveTransfer={(transfer) => setTransferToReceive(transfer)}
          onCancelTransfer={(transfer) =>
            setConfirmState({
              title: "Отменить перемещение?",
              description: `${transfer.documentNumber}. Остатки не изменятся.`,
              reasonLabel: "Причина отмены",
              requireReason: true,
              confirmLabel: "Отменить черновик",
              destructive: true,
              successMessage: "Черновик перемещения отменён",
              onConfirm: async (reason) => {
                await invApi(`/api/inventory/transfers/${transfer.id}/cancel`, invJson({ reason }));
              },
            })
          }
          onNewCount={() => setCountFormOpen(true)}
          onSubmitCount={(count) => setCountToSubmit(count)}
          onCountAction={(count, type) =>
            setConfirmState({
              title:
                type === "approve"
                  ? "Подтвердить инвентаризацию?"
                  : type === "recount"
                    ? "Запросить повторный пересчёт?"
                    : "Отменить черновик?",
              description:
                type === "approve"
                  ? "Система сверит остатки и активные резервы. Расхождение создаст корректирующие записи."
                  : type === "recount"
                    ? "Предыдущий подсчёт сохранится в истории, можно будет внести новый."
                    : "Документ сохранится в истории без изменения остатков.",
              reasonLabel: type === "approve" ? "Основание подтверждения" : "Причина",
              requireReason: type !== "approve" || count.hasVariance,
              confirmLabel:
                type === "approve" ? "Подтвердить" : type === "recount" ? "Запросить пересчёт" : "Отменить",
              destructive: type === "cancel",
              successMessage:
                type === "approve"
                  ? "Инвентаризация подтверждена"
                  : type === "recount"
                    ? "Повторный пересчёт запрошен"
                    : "Черновик отменён",
              onConfirm: async (reason) => {
                const endpoint = type === "recount" ? "request-recount" : type;
                await invApi(`/api/inventory/counts/${count.id}/${endpoint}`, invJson({ reason }));
              },
            })
          }
          onNewReservation={() => setReservationFormOpen(true)}
          onReleaseReservation={(res) =>
            setConfirmState({
              title: "Снять резерв?",
              description: `${res.sourceLabel} · ${res.warehouseName}. Партии снова станут доступны для использования.`,
              reasonLabel: "Причина снятия",
              requireReason: true,
              confirmLabel: "Снять резерв",
              destructive: true,
              successMessage: "Резерв снят",
              onConfirm: async (reason) => {
                await invApi(`/api/inventory/reservations/${res.id}/release`, invJson({ reason }));
              },
            })
          }
        />
      )}

      {/* TAB 4: RECIPES & CONSUMPTIONS */}
      {tab === "recipes" && (canViewRecipes || canViewConsumptions) && (
        <InventoryRecipesTab
          subTab={recipeSubTab}
          onSubTabChange={setRecipeSubTab}
          canViewRecipes={canViewRecipes}
          canManageRecipes={canManageRecipes}
          canViewConsumptions={canViewConsumptions}
          canManageConsumptions={canManageConsumptions}
          canReverseConsumption={canReverseConsumption}
          recipes={serviceRecipes}
          consumptions={serviceConsumptions}
          onNewRecipe={() => {
            setEditingRecipe(null);
            setSourceRecipe(null);
            setRecipeFormOpen(true);
          }}
          onEditRecipe={(r) => {
            setEditingRecipe(r);
            setSourceRecipe(null);
            setRecipeFormOpen(true);
          }}
          onNewVersionRecipe={(r) => {
            setEditingRecipe(null);
            setSourceRecipe(r);
            setRecipeFormOpen(true);
          }}
          onRecipeAction={(recipe, type) =>
            setConfirmState({
              title: type === "publish" ? "Опубликовать норму расхода?" : "Убрать норму в архив?",
              description:
                type === "publish"
                  ? `Версия ${recipe.version} станет рабочей для «${recipe.serviceName}».`
                  : "Норма перестанет применяться, её история сохранится.",
              reasonLabel: type === "deactivate" ? "Причина" : undefined,
              requireReason: type === "deactivate",
              confirmLabel: type === "publish" ? "Опубликовать" : "В архив",
              destructive: type === "deactivate",
              successMessage: type === "publish" ? "Норма опубликована" : "Норма перенесена в архив",
              onConfirm: async (reason) => {
                await invApi(
                  `/api/inventory/service-recipes/${recipe.id}/${type}`,
                  invJson(type === "deactivate" ? { reason } : {}),
                );
              },
            })
          }
          onNewConsumption={() => setConsumptionFormOpen(true)}
          onReverseConsumption={(c) =>
            setConfirmState({
              title: "Отменить списание?",
              description: `${c.sourceLabel}. Списанные материалы вернутся обратно на склад, а запись об отмене сохранится в журнале.`,
              reasonLabel: "Причина отмены",
              reasonPlaceholder: "Например: услуга отменена, материалы возвращены",
              requireReason: true,
              confirmLabel: "Отменить списание",
              destructive: true,
              successMessage: "Списание отменено, остатки возвращены",
              onConfirm: async (reason) => {
                await invApi(`/api/inventory/service-consumptions/${c.id}/reverse`, invJson({ reason }));
              },
            })
          }
        />
      )}

      {/* TAB 5: MOVEMENTS */}
      {tab === "movements" && (
        <InvPanel title="Журнал движений" icon={History} count={filteredMovements.length}>
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#EEF0F3] bg-[#FAFBFB] px-4 py-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ["all", "Все"],
                  ["receipt", "Поставки"],
                  ["opening", "Начальные"],
                  ["consumption", "Списания услуг"],
                  ["transfer", "Перемещения"],
                  ["count", "Инвентаризация"],
                  ["reversal", "Отмены"],
                ] as const
              ).map(([val, label]) => (
                <InvFilterChip
                  key={val}
                  active={movementFilter === val}
                  onClick={() => {
                    setMovementFilter(val);
                    setMovementPage(1);
                  }}
                >
                  {label}
                </InvFilterChip>
              ))}
            </div>
            <div className="w-48">
              <InvSelect
                ariaLabel="Склад"
                value={movementWarehouseFilter}
                placeholder="Все склады"
                options={activeWarehouses.map((w) => ({ value: w.id, label: w.name }))}
                onChange={(val) => {
                  setMovementWarehouseFilter(val);
                  setMovementPage(1);
                }}
              />
            </div>
          </div>

          <div className="hidden grid-cols-[112px_minmax(130px,1.2fr)_minmax(145px,1.3fr)_82px_minmax(125px,1.1fr)_88px_84px] gap-3 border-b border-[#EEF0F3] bg-[#FAFBFB] px-4 py-2 text-[11.5px] font-medium text-[#868C98] md:grid">
            <span>Дата</span>
            <span>Позиция</span>
            <span>Склад и партия</span>
            <span className="text-right">Изменение</span>
            <span>Операция</span>
            <span>Сотрудник</span>
            <span className="text-right">Действие</span>
          </div>

          <div className="divide-y divide-[#EEF0F3]">
            {pagedMovements.map((m) => (
              <div
                key={m.id}
                className="grid items-center gap-2 px-4 py-3 md:grid-cols-[112px_minmax(130px,1.2fr)_minmax(145px,1.3fr)_82px_minmax(125px,1.1fr)_88px_84px] md:gap-3"
              >
                <div className="text-[12px] text-[#525866] tabular-nums">
                  {invDateTime(m.createdAt)}
                </div>
                <div className="truncate text-[13.5px] font-medium text-[#111318]">{m.itemName}</div>
                <div className="min-w-0">
                  <div className="truncate text-[13px] text-[#111318]">{m.warehouseName}</div>
                  <div className="truncate text-[12px] text-[#868C98]">
                    {m.serialNumber
                      ? `Серия ${m.serialNumber}`
                      : m.batchNumber
                        ? `Партия ${m.batchNumber}`
                        : "Без партии"}
                    {m.expiresAt ? ` · до ${invDate(m.expiresAt)}` : ""}
                  </div>
                </div>
                <div
                  className={cn(
                    "text-right text-[13.5px] font-semibold tabular-nums",
                    m.quantityDelta > 0 ? "text-[#0F766E]" : "text-[#B42318]",
                  )}
                >
                  {m.quantityDelta > 0 ? "+" : ""}
                  {invQty(m.quantityDelta)} {m.unit}
                </div>
                <div className="min-w-0 text-[12.5px] text-[#111318]">
                  <div>
                    {m.sourceType === "inventory_count_approval"
                      ? "Инвентаризация"
                      : m.sourceType === "transfer_shipment"
                        ? "Перемещение · отправка"
                        : m.sourceType === "transfer_receipt"
                          ? "Перемещение · приёмка"
                          : m.sourceType === "service_consumption"
                            ? "Списание по услуге"
                            : m.sourceType === "service_consumption_reversal"
                              ? "Отмена списания"
                              : m.movementType === "opening"
                                ? "Ввод остатка"
                                : m.movementType === "receipt"
                                  ? "Поставка"
                                  : "Отмена операции"}
                  </div>
                  {m.note && <div className="truncate text-[11.5px] text-[#868C98]">{m.note}</div>}
                </div>
                <div className="truncate text-[12.5px] text-[#525866]">{m.actorName || "Система"}</div>
                <div className="flex md:justify-end">
                  {m.isReversed ? (
                    <span className="text-[12px] text-[#868C98]">Отменено</span>
                  ) : (
                    canManage &&
                    m.movementType !== "reversal" &&
                    !m.sourceType.startsWith("transfer_") &&
                    !m.sourceType.startsWith("service_consumption") && (
                      <button
                        type="button"
                        className={cn(outlineBtn, "h-7 px-2 text-[12px]")}
                        onClick={() =>
                          setConfirmState({
                            title: "Отменить операцию?",
                            description: `${m.itemName} (${m.quantityDelta > 0 ? "+" : ""}${invQty(m.quantityDelta)} ${m.unit}). Остаток скорректируется автоматически, а в журнале сохранится запись об отмене.`,
                            reasonLabel: "Причина отмены",
                            requireReason: true,
                            confirmLabel: "Отменить операцию",
                            destructive: true,
                            successMessage: "Операция отменена",
                            onConfirm: async (reason) => {
                              await invApi(`/api/inventory/movements/${m.id}/reverse`, invJson({ reason }));
                            },
                          })
                        }
                      >
                        <RotateCcw className="size-3" />
                        Отменить
                      </button>
                    )
                  )}
                </div>
              </div>
            ))}
            {!pagedMovements.length && (
              <InvEmptyState
                icon={History}
                title="Движений пока нет"
                description="Проведите поставку, начальный остаток или перемещение — каждая операция фиксируется в журнале."
              />
            )}
          </div>
          <InvPagination
            page={safeMovementPage}
            pages={movementPages}
            total={filteredMovements.length}
            pageSize={MOVEMENT_PAGE_SIZE}
            onPage={setMovementPage}
          />
        </InvPanel>
      )}

      {/* TAB 6: DIRECTORIES */}
      {tab === "directories" && (
        <div className="grid gap-4 xl:grid-cols-2">
          <InvPanel
            title="Категории"
            icon={Warehouse}
            count={options.categories.length}
            action={
              canManage ? (
                <button
                  type="button"
                  className={cn(outlineBtn, "h-8 px-2.5 text-[12px]")}
                  onClick={() => setDirectoryType("category")}
                >
                  <Plus className="size-3.5" />
                  Добавить
                </button>
              ) : undefined
            }
          >
            <div className="divide-y divide-[#EEF0F3]">
              {options.categories.map((cat) => (
                <div key={cat.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div>
                    <div className="text-[13.5px] font-medium text-[#111318]">{cat.name}</div>
                    <div className="text-[12px] text-[#868C98]">
                      Списание: {cat.depletionStrategy === "fifo" ? "сначала ранние партии" : "сначала ближайший срок"}
                    </div>
                  </div>
                  {canManage && (
                    <div className="w-60">
                      <InvSelect
                        value={cat.depletionStrategy}
                        disabled={busy}
                        options={[
                          { value: "fefo", label: "По сроку годности (ближайший)" },
                          { value: "fifo", label: "По дате поставки (ранние)" },
                        ]}
                        onChange={(val) =>
                          void run(async () => {
                            await invApi(
                              `/api/inventory/categories/${cat.id}/depletion-strategy`,
                              invJson({ depletionStrategy: val }, "PATCH"),
                            );
                          }, "Порядок списания обновлён")
                        }
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>
          </InvPanel>

          <InvPanel
            title="Склады и ответственные"
            icon={Warehouse}
            count={options.warehouses.length}
            action={
              canManage ? (
                <button
                  type="button"
                  className={cn(outlineBtn, "h-8 px-2.5 text-[12px]")}
                  onClick={() => setDirectoryType("warehouse")}
                >
                  <Plus className="size-3.5" />
                  Добавить
                </button>
              ) : undefined
            }
          >
            <div className="divide-y divide-[#EEF0F3]">
              {options.warehouses.map((w) => (
                <div key={w.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div>
                    <div className="text-[13.5px] font-medium text-[#111318]">{w.name}</div>
                    <div className="text-[12px] text-[#868C98]">
                      {w.responsibles.length
                        ? `Ответственные: ${w.responsibles.map((p) => p.name).join(", ")}`
                        : "Ответственные не назначены"}
                    </div>
                  </div>
                  <InvStatusDot
                    label={w.status === "active" ? "Активен" : "Архив"}
                    tone={w.status === "active" ? "positive" : "neutral"}
                  />
                </div>
              ))}
            </div>
          </InvPanel>

          <InvPanel
            title="Поставщики"
            icon={Warehouse}
            count={options.suppliers.length}
            action={
              canManage ? (
                <button
                  type="button"
                  className={cn(outlineBtn, "h-8 px-2.5 text-[12px]")}
                  onClick={() => setDirectoryType("supplier")}
                >
                  <Plus className="size-3.5" />
                  Добавить
                </button>
              ) : undefined
            }
          >
            <div className="divide-y divide-[#EEF0F3]">
              {options.suppliers.map((s) => (
                <div key={s.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div>
                    <div className="text-[13.5px] font-medium text-[#111318]">{s.name}</div>
                    <div className="text-[12px] text-[#868C98]">
                      {[s.taxId && `ИНН ${s.taxId}`, s.phone, s.email].filter(Boolean).join(" · ") ||
                        "Реквизиты не указаны"}
                    </div>
                  </div>
                  <InvStatusDot
                    label={s.status === "active" ? "Активен" : "Архив"}
                    tone={s.status === "active" ? "positive" : "neutral"}
                  />
                </div>
              ))}
              {!options.suppliers.length && (
                <InvEmptyState
                  title="Поставщиков пока нет"
                  description="Добавьте поставщика, чтобы оформлять поступления на склад."
                />
              )}
            </div>
          </InvPanel>

          <InvPanel
            title="Единицы измерения"
            icon={Warehouse}
            count={options.units.length}
            action={
              canManage ? (
                <button
                  type="button"
                  className={cn(outlineBtn, "h-8 px-2.5 text-[12px]")}
                  onClick={() => setDirectoryType("unit")}
                >
                  <Plus className="size-3.5" />
                  Добавить
                </button>
              ) : undefined
            }
          >
            <div className="divide-y divide-[#EEF0F3]">
              {options.units.map((u) => (
                <div key={u.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="text-[13.5px] font-medium text-[#111318]">
                    {u.name} <span className="text-[#868C98]">({u.symbol})</span>
                  </div>
                  <div className="text-[12px] text-[#868C98] tabular-nums">
                    Точность: {u.precision}
                  </div>
                </div>
              ))}
            </div>
          </InvPanel>
        </div>
      )}

      {/* PORTAL SLIDE-OVER DRAWERS */}
      <ItemDetailDrawer
        item={detailItem}
        canManage={canManage}
        onClose={() => setDetailItem(null)}
        onEdit={(item) => {
          setDetailItem(null);
          setEditingItem(item);
          setItemFormOpen(true);
        }}
        onOpening={(item) => {
          setDetailItem(null);
          setOpeningItem(item);
        }}
        onPreview={(item) => {
          setDetailItem(null);
          setPreviewItem(item);
        }}
        onToggleStatus={(item) =>
          void run(async () => {
            const next = item.status === "deactivated" ? "active" : "deactivated";
            await invApi(`/api/inventory/items/${item.id}/status`, invJson({ status: next }, "PATCH"));
            setDetailItem(null);
          }, item.status === "deactivated" ? "Позиция восстановлена" : "Позиция перенесена в архив")
        }
      />

      <ItemFormDrawer
        open={itemFormOpen}
        editingItem={editingItem}
        options={options}
        busy={busy}
        onClose={() => {
          setItemFormOpen(false);
          setEditingItem(null);
        }}
        onSubmit={(payload, editingId) =>
          void run(async () => {
            if (editingId) {
              await invApi(`/api/inventory/items/${editingId}`, invJson(payload, "PATCH"));
            } else {
              await invApi("/api/inventory/items", invJson(payload));
            }
            setItemFormOpen(false);
            setEditingItem(null);
          }, editingId ? "Позиция обновлена" : "Позиция создана")
        }
      />

      <OpeningBalanceDrawer
        item={openingItem}
        options={options}
        busy={busy}
        onClose={() => setOpeningItem(null)}
        onSubmit={(payload) =>
          void run(async () => {
            await invApi("/api/inventory/opening-balances", invJson(payload));
            setOpeningItem(null);
          }, "Начальный остаток добавлен")
        }
      />

      <DepletionPreviewDrawer
        item={previewItem}
        options={options}
        onClose={() => setPreviewItem(null)}
      />

      <MinStockDrawer
        item={minStockItem}
        busy={busy}
        onClose={() => setMinStockItem(null)}
        onSave={(itemId, minStock) =>
          void run(async () => {
            await invApi(`/api/inventory/items/${itemId}/min-stock`, invJson({ minStock }, "PATCH"));
            setMinStockItem(null);
          }, "Минимальный остаток обновлён")
        }
      />

      <DirectoryFormDrawer
        type={directoryType}
        options={options}
        busy={busy}
        onClose={() => setDirectoryType(null)}
        onSubmit={(endpoint, payload) =>
          void run(async () => {
            await invApi(`/api/inventory/${endpoint}`, invJson(payload));
            setDirectoryType(null);
          }, "Запись добавлена в справочник")
        }
      />

      <PurchaseDetailDrawer
        purchase={detailPurchase}
        canManage={canManage}
        busy={busy}
        onClose={() => setDetailPurchase(null)}
        onPost={(id) =>
          void run(async () => {
            await invApi(`/api/inventory/purchases/${id}/post`, { method: "POST" });
            setDetailPurchase(null);
          }, "Поставка проведена")
        }
        onCancel={(id) =>
          void run(async () => {
            await invApi(`/api/inventory/purchases/${id}/cancel`, invJson({ reasonCode: "user_cancelled" }));
            setDetailPurchase(null);
          }, "Черновик отменён")
        }
      />

      <PurchaseFormDrawer
        open={purchaseFormOpen}
        options={options}
        activeItems={activeItems}
        busy={busy}
        onClose={() => setPurchaseFormOpen(false)}
        onSubmit={(payload) =>
          void run(async () => {
            await invApi("/api/inventory/purchases", invJson(payload));
            setPurchaseFormOpen(false);
            setTab("documents");
            setDocSubTab("purchases");
          }, "Черновик поставки сохранён")
        }
      />

      <TransferFormDrawer
        open={transferFormOpen}
        options={options}
        activeItems={activeItems}
        busy={busy}
        onClose={() => setTransferFormOpen(false)}
        onSubmit={(payload) =>
          void run(async () => {
            await invApi("/api/inventory/transfers", invJson(payload));
            setTransferFormOpen(false);
            setTab("documents");
            setDocSubTab("transfers");
          }, "Черновик перемещения сохранён")
        }
      />

      <TransferReceiveDrawer
        transfer={transferToReceive}
        busy={busy}
        onClose={() => setTransferToReceive(null)}
        onSubmit={(transferId, allocations, discrepancyReason) =>
          void run(async () => {
            await invApi(
              `/api/inventory/transfers/${transferId}/receive`,
              invJson({ allocations, discrepancyReason }),
            );
            setTransferToReceive(null);
          }, "Перемещение принято")
        }
      />

      <ReservationFormDrawer
        open={reservationFormOpen}
        options={options}
        activeItems={activeItems}
        canUseAppointment={canUseAppointmentSource}
        canUseOrder={canUseOrderSource}
        busy={busy}
        onClose={() => setReservationFormOpen(false)}
        onSubmit={(payload) =>
          void run(async () => {
            await invApi("/api/inventory/reservations", invJson(payload));
            setReservationFormOpen(false);
            setTab("documents");
            setDocSubTab("reservations");
          }, "Резерв создан")
        }
      />

      <CountFormDrawer
        open={countFormOpen}
        options={options}
        activeItems={activeItems}
        busy={busy}
        onClose={() => setCountFormOpen(false)}
        onSubmit={(payload) =>
          void run(async () => {
            await invApi("/api/inventory/counts", invJson(payload));
            setCountFormOpen(false);
            setTab("documents");
            setDocSubTab("counts");
          }, "Черновик инвентаризации создан")
        }
      />

      <CountSubmitDrawer
        count={countToSubmit}
        busy={busy}
        onClose={() => setCountToSubmit(null)}
        onSubmit={(countId, entries, note) =>
          void run(async () => {
            await invApi(`/api/inventory/counts/${countId}/submit`, invJson({ entries, note }));
            setCountToSubmit(null);
          }, "Подсчёт сохранён")
        }
      />

      <RecipeFormDrawer
        open={recipeFormOpen}
        editingRecipe={editingRecipe}
        sourceRecipe={sourceRecipe}
        services={services}
        activeItems={activeItems}
        busy={busy}
        onClose={() => {
          setRecipeFormOpen(false);
          setEditingRecipe(null);
          setSourceRecipe(null);
        }}
        onSubmit={(payload, editingId) =>
          void run(async () => {
            const url = editingId
              ? `/api/inventory/service-recipes/${editingId}`
              : "/api/inventory/service-recipes";
            await invApi(url, invJson(payload, editingId ? "PUT" : "POST"));
            setRecipeFormOpen(false);
            setEditingRecipe(null);
            setSourceRecipe(null);
            setTab("recipes");
            setRecipeSubTab("recipes");
          }, editingId ? "Черновик нормы обновлён" : "Черновик нормы создан")
        }
      />

      <ConsumptionFormDrawer
        open={consumptionFormOpen}
        options={options}
        activeItems={activeItems}
        sourceTypes={consumptionSourceTypes}
        canManageConsumptions={canManageConsumptions}
        busy={busy}
        onClose={() => setConsumptionFormOpen(false)}
        onPosted={(payload) =>
          void run(async () => {
            await invApi("/api/inventory/service-consumptions", invJson(payload));
            setConsumptionFormOpen(false);
            setTab("recipes");
            setRecipeSubTab("consumptions");
          }, "Материалы списаны по фактическим партиям")
        }
      />

      {confirmState && (
        <ReasonConfirmDrawer
          open={Boolean(confirmState)}
          title={confirmState.title}
          description={confirmState.description}
          reasonLabel={confirmState.reasonLabel}
          reasonPlaceholder={confirmState.reasonPlaceholder}
          requireReason={confirmState.requireReason}
          confirmLabel={confirmState.confirmLabel}
          destructive={confirmState.destructive}
          busy={busy}
          onClose={() => setConfirmState(null)}
          onConfirm={(reason) =>
            void run(async () => {
              await confirmState.onConfirm(reason);
              setConfirmState(null);
            }, confirmState.successMessage)
          }
        />
      )}
    </div>
  );
}
