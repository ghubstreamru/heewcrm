import { useEffect, useState } from "react";
import { Loader2, Pencil, PackagePlus, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  InvDrawer,
  InvEmptyState,
  InvField,
  InvSelect,
  InvStatusDot,
  dangerBtn,
  generateInternalCode,
  invApi,
  invDate,
  invMoney,
  invQty,
  outlineBtn,
  primaryBtn,
  type DepletionPreview,
  type InventoryOptions,
  type Item,
  type ItemBatch,
} from "./inventory-shared";

export function ItemDetailDrawer({
  item,
  canManage,
  onClose,
  onEdit,
  onOpening,
  onPreview,
  onToggleStatus,
}: {
  item: Item | null;
  canManage: boolean;
  onClose: () => void;
  onEdit: (item: Item) => void;
  onOpening: (item: Item) => void;
  onPreview: (item: Item) => void;
  onToggleStatus: (item: Item) => void;
}) {
  const [batches, setBatches] = useState<ItemBatch[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!item) return;
    let active = true;
    setLoading(true);
    setError("");
    invApi<{ batches: ItemBatch[] }>(`/api/inventory/items/${item.id}/batches`)
      .then((res) => {
        if (active) setBatches(res.batches);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Не удалось загрузить партии");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [item]);

  if (!item) return null;
  const isLow = item.minStock > 0 && item.quantity <= item.minStock;

  return (
    <InvDrawer
      open={Boolean(item)}
      onClose={onClose}
      title={item.name}
      subtitle={
        <div className="mt-1 flex flex-wrap items-center gap-2.5">
          <span>{item.categoryName}</span>
          <span>·</span>
          <InvStatusDot
            label={
              item.status === "deactivated"
                ? "В архиве"
                : isLow
                  ? "Ниже минимума"
                  : "Активна"
            }
            tone={
              item.status === "deactivated"
                ? "neutral"
                : isLow
                  ? "risk"
                  : "positive"
            }
          />
        </div>
      }
      headerActions={
        canManage && item.status === "active" ? (
          <button
            type="button"
            className={cn(outlineBtn, "h-8 px-2.5 text-[12.5px]")}
            onClick={() => onEdit(item)}
          >
            <Pencil className="size-3.5" />
            Изменить
          </button>
        ) : undefined
      }
      footer={
        <>
          <button type="button" className={outlineBtn} onClick={onClose}>
            Закрыть
          </button>
          {item.status === "active" && (
            <button type="button" className={outlineBtn} onClick={() => onPreview(item)}>
              <Search className="size-3.5" />
              Подбор партий
            </button>
          )}
          {canManage && item.status === "active" && (
            <button type="button" className={primaryBtn} onClick={() => onOpening(item)}>
              <PackagePlus className="size-3.5" />
              Внести остаток
            </button>
          )}
          {canManage && item.status === "deactivated" && (
            <button type="button" className={primaryBtn} onClick={() => onToggleStatus(item)}>
              Восстановить
            </button>
          )}
        </>
      }
      widthClass="max-w-[560px]"
    >
      <div className="space-y-5">
        <div className="grid grid-cols-3 divide-x divide-[#EEF0F3] rounded-[10px] border border-[#E4E7EC] bg-[#FAFBFB]">
          <div className="px-3.5 py-3">
            <div className="text-[11.5px] text-[#868C98]">Остаток</div>
            <div
              className={cn(
                "mt-0.5 font-heading text-[18px] font-semibold tabular-nums",
                isLow ? "text-[#B42318]" : "text-[#111318]",
              )}
            >
              {invQty(item.quantity)} {item.storageUnitSymbol}
            </div>
          </div>
          <div className="px-3.5 py-3">
            <div className="text-[11.5px] text-[#868C98]">Минимум</div>
            <div className="mt-0.5 font-heading text-[18px] font-semibold text-[#111318] tabular-nums">
              {invQty(item.minStock)} {item.storageUnitSymbol}
            </div>
          </div>
          <div className="px-3.5 py-3">
            <div className="text-[11.5px] text-[#868C98]">Цена продажи</div>
            <div className="mt-0.5 font-heading text-[18px] font-semibold text-[#111318] tabular-nums">
              {item.salePrice > 0 ? invMoney(item.salePrice) : "—"}
            </div>
          </div>
        </div>

        <div className="divide-y divide-[#EEF0F3] rounded-[10px] border border-[#E4E7EC]">
          <div className="flex items-center justify-between px-3.5 py-2.5 text-[13px]">
            <span className="text-[#525866]">Порядок списания</span>
            <span className="font-medium text-[#111318]">
              {item.depletionStrategy === "fifo" ? "Сначала ранние поставки" : "Сначала ближайший срок"}
            </span>
          </div>
          <div className="flex items-center justify-between px-3.5 py-2.5 text-[13px]">
            <span className="text-[#525866]">Учёт</span>
            <span className="font-medium text-[#111318]">
              {item.trackSerials ? "Серийный" : item.trackBatches ? "По партиям" : "Без партий"}
            </span>
          </div>
          <div className="flex items-center justify-between px-3.5 py-2.5 text-[13px]">
            <span className="text-[#525866]">Единица хранения / продажи</span>
            <span className="font-medium text-[#111318]">
              {item.storageUnitSymbol}
              {item.saleUnitSymbol !== item.storageUnitSymbol
                ? ` · 1 ${item.saleUnitSymbol} = ${invQty(item.saleToStorageFactor)} ${item.storageUnitSymbol}`
                : ""}
            </span>
          </div>
          <div className="flex items-center justify-between px-3.5 py-2.5 text-[13px]">
            <span className="text-[#525866]">Штрихкод</span>
            <span className="font-medium text-[#111318] tabular-nums">{item.barcode || "Не указан"}</span>
          </div>
          <div className="flex items-center justify-between px-3.5 py-2.5 text-[13px]">
            <span className="text-[#525866]">Ставка налога</span>
            <span className="font-medium text-[#111318] tabular-nums">{item.taxRate}%</span>
          </div>
          <div className="flex items-center justify-between px-3.5 py-2.5 text-[13px]">
            <span className="text-[#525866]">Ближайший срок годности</span>
            <span className="font-medium text-[#111318] tabular-nums">{invDate(item.nearestExpiry)}</span>
          </div>
        </div>

        <div>
          <h3 className="mb-2 text-[13px] font-semibold text-[#111318]">
            Партии на складах
          </h3>
          {loading ? (
            <div className="flex items-center justify-center py-8 text-[13px] text-[#525866]">
              <Loader2 className="mr-2 size-4 animate-spin" />
              Загружаем партии…
            </div>
          ) : error ? (
            <div className="rounded-lg border border-[#FECDCA] bg-[#FEF3F2] px-3.5 py-2.5 text-[12.5px] text-[#B42318]">
              {error}
            </div>
          ) : !batches.length ? (
            <div className="rounded-[10px] border border-[#E4E7EC]">
              <InvEmptyState
                title="Остатков по партиям нет"
                description="Внесите начальный остаток или проведите поставку, чтобы появились партии."
              />
            </div>
          ) : (
            <div className="divide-y divide-[#EEF0F3] overflow-hidden rounded-[10px] border border-[#E4E7EC]">
              {batches.map((batch) => (
                <div
                  key={`${batch.batchId}:${batch.warehouseId}`}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-medium text-[#111318]">
                      {batch.warehouseName}
                    </div>
                    <div className="mt-0.5 text-[12px] text-[#525866]">
                      {batch.serialNumber
                        ? `Серия ${batch.serialNumber}`
                        : batch.batchNumber
                          ? `Партия ${batch.batchNumber}`
                          : "Без номера"}
                      {batch.expiresAt ? ` · до ${invDate(batch.expiresAt)}` : ""}
                      {batch.unitCost > 0 ? ` · ${invMoney(batch.unitCost)}` : ""}
                    </div>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <div className="text-[13px] font-semibold text-[#111318]">
                      {invQty(batch.availableQuantity)} {item.storageUnitSymbol}
                    </div>
                    {batch.reservedQuantity > 0 && (
                      <div className="text-[11.5px] text-[#868C98]">
                        в резерве {invQty(batch.reservedQuantity)}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </InvDrawer>
  );
}

export function ItemFormDrawer({
  open,
  editingItem,
  options,
  busy,
  onClose,
  onSubmit,
}: {
  open: boolean;
  editingItem: Item | null;
  options: InventoryOptions;
  busy: boolean;
  onClose: () => void;
  onSubmit: (payload: Record<string, unknown>, editingId?: string) => void;
}) {
  const activeCategories = options.categories.filter((c) => c.status === "active");
  const activeUnits = options.units.filter((u) => u.status === "active");

  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [showCodeField, setShowCodeField] = useState(false);
  const [categoryId, setCategoryId] = useState("");
  const [barcode, setBarcode] = useState("");
  const [storageUnitId, setStorageUnitId] = useState("");
  const [saleUnitId, setSaleUnitId] = useState("");
  const [saleToStorageFactor, setSaleToStorageFactor] = useState(1);
  const [salePrice, setSalePrice] = useState(0);
  const [taxRate, setTaxRate] = useState(20);
  const [minStock, setMinStock] = useState(0);
  const [trackBatches, setTrackBatches] = useState(true);
  const [trackSerials, setTrackSerials] = useState(false);

  const defaultCategoryId = activeCategories[0]?.id || "";
  const defaultUnitId = activeUnits[0]?.id || "";

  useEffect(() => {
    if (!open) return;
    if (editingItem) {
      setName(editingItem.name);
      setCode(editingItem.code);
      setShowCodeField(false);
      setCategoryId(editingItem.categoryId);
      setBarcode(editingItem.barcode);
      setStorageUnitId(editingItem.storageUnitId);
      setSaleUnitId(editingItem.saleUnitId);
      setSaleToStorageFactor(editingItem.saleToStorageFactor);
      setSalePrice(editingItem.salePrice);
      setTaxRate(editingItem.taxRate);
      setMinStock(editingItem.minStock);
      setTrackBatches(editingItem.trackBatches);
      setTrackSerials(editingItem.trackSerials);
    } else {
      setName("");
      setCode("");
      setShowCodeField(false);
      setCategoryId(defaultCategoryId);
      setBarcode("");
      setStorageUnitId(defaultUnitId);
      setSaleUnitId(defaultUnitId);
      setSaleToStorageFactor(1);
      setSalePrice(0);
      setTaxRate(20);
      setMinStock(0);
      setTrackBatches(true);
      setTrackSerials(false);
    }
  }, [open, editingItem, defaultCategoryId, defaultUnitId]);

  const handleSave = () => {
    if (editingItem) {
      onSubmit(
        {
          name,
          categoryId,
          barcode,
          saleUnitId,
          saleToStorageFactor,
          salePrice,
          taxRate,
          minStock,
        },
        editingItem.id,
      );
    } else {
      const resolvedCode = code.trim() || generateInternalCode(name, "item");
      onSubmit({
        code: resolvedCode,
        name,
        categoryId,
        barcode,
        storageUnitId,
        saleUnitId,
        saleToStorageFactor,
        salePrice,
        taxRate,
        trackBatches,
        trackSerials,
        minStock,
      });
    }
  };

  return (
    <InvDrawer
      open={open}
      onClose={onClose}
      title={editingItem ? "Редактирование позиции" : "Новая складская позиция"}
      subtitle={
        editingItem
          ? "Единица хранения и тип учёта фиксируются при создании позиции."
          : "Заполните параметры товара или препарата. Внутренний код сформируется автоматически."
      }
      footer={
        <>
          <button type="button" className={outlineBtn} onClick={onClose}>
            Отмена
          </button>
          <button
            type="button"
            className={primaryBtn}
            disabled={busy || !name.trim() || !categoryId || !storageUnitId || !saleUnitId}
            onClick={handleSave}
          >
            {busy && <Loader2 className="size-3.5 animate-spin" />}
            {editingItem ? "Сохранить изменения" : "Создать позицию"}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <InvField label="Название" required>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Например: Вакцина Nobivac DHPPI"
          />
        </InvField>

        <div className="grid gap-3.5 sm:grid-cols-2">
          <InvField label="Категория" required>
            <InvSelect
              value={categoryId}
              onChange={setCategoryId}
              placeholder="Выберите категорию"
              options={activeCategories.map((c) => ({ value: c.id, label: c.name }))}
            />
          </InvField>
          <InvField label="Штрихкод">
            <Input
              value={barcode}
              onChange={(e) => setBarcode(e.target.value)}
              placeholder="EAN-13 или внутренний"
            />
          </InvField>
        </div>

        <div className="grid gap-3.5 sm:grid-cols-2">
          <InvField label="Единица хранения" required>
            <InvSelect
              value={storageUnitId}
              onChange={setStorageUnitId}
              disabled={Boolean(editingItem)}
              placeholder="Выберите единицу"
              options={activeUnits.map((u) => ({ value: u.id, label: `${u.name} (${u.symbol})` }))}
            />
          </InvField>
          <InvField label="Единица продажи" required>
            <InvSelect
              value={saleUnitId}
              onChange={setSaleUnitId}
              placeholder="Выберите единицу"
              options={activeUnits.map((u) => ({ value: u.id, label: `${u.name} (${u.symbol})` }))}
            />
          </InvField>
        </div>

        <div className="grid gap-3.5 sm:grid-cols-2">
          <InvField label="Ед. хранения в ед. продажи">
            <Input
              type="number"
              min="0.000001"
              step="0.001"
              value={saleToStorageFactor}
              onChange={(e) => setSaleToStorageFactor(Number(e.target.value))}
            />
          </InvField>
          <InvField label="Минимальный остаток">
            <Input
              type="number"
              min="0"
              step="0.001"
              value={minStock}
              onChange={(e) => setMinStock(Number(e.target.value))}
            />
          </InvField>
        </div>

        <div className="grid gap-3.5 sm:grid-cols-2">
          <InvField label="Цена продажи, ₽">
            <Input
              type="number"
              min="0"
              step="0.01"
              value={salePrice}
              onChange={(e) => setSalePrice(Number(e.target.value))}
            />
          </InvField>
          <InvField label="Налог, %">
            <Input
              type="number"
              min="0"
              max="100"
              step="0.01"
              value={taxRate}
              onChange={(e) => setTaxRate(Number(e.target.value))}
            />
          </InvField>
        </div>

        {!editingItem && (
          <div className="divide-y divide-[#EEF0F3] rounded-[10px] border border-[#E4E7EC]">
            <label className="flex cursor-pointer items-center justify-between gap-3 px-3.5 py-3 text-[13px] text-[#111318]">
              <span>Учёт по партиям и срокам годности</span>
              <Switch checked={trackBatches} onCheckedChange={setTrackBatches} />
            </label>
            <label className="flex cursor-pointer items-center justify-between gap-3 px-3.5 py-3 text-[13px] text-[#111318]">
              <span>Серийный учёт (поштучно)</span>
              <Switch
                checked={trackSerials}
                onCheckedChange={(checked) => {
                  setTrackSerials(checked);
                  if (checked) setTrackBatches(true);
                }}
              />
            </label>
          </div>
        )}

        {!editingItem && (
          <div>
            <button
              type="button"
              onClick={() => setShowCodeField((v) => !v)}
              className="cursor-pointer text-[12px] font-medium text-[#525866] hover:text-[#111318]"
            >
              {showCodeField ? "Скрыть внутренний код" : "Задать внутренний код вручную"}
            </button>
            {showCodeField && (
              <div className="mt-2">
                <InvField
                  label="Внутренний код (латиница)"
                  hint="Если оставить пустым, сформируется автоматически из названия."
                >
                  <Input
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder={generateInternalCode(name || "nobivac", "item")}
                  />
                </InvField>
              </div>
            )}
          </div>
        )}
      </div>
    </InvDrawer>
  );
}

export function OpeningBalanceDrawer({
  item,
  options,
  busy,
  onClose,
  onSubmit,
}: {
  item: Item | null;
  options: InventoryOptions;
  busy: boolean;
  onClose: () => void;
  onSubmit: (payload: Record<string, unknown>) => void;
}) {
  const activeWarehouses = options.warehouses.filter((w) => w.status === "active");
  const [warehouseId, setWarehouseId] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [unitCost, setUnitCost] = useState(0);
  const [batchNumber, setBatchNumber] = useState("");
  const [serialNumber, setSerialNumber] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [note, setNote] = useState("");

  const defaultWarehouseId = activeWarehouses[0]?.id || "";

  useEffect(() => {
    if (!item) return;
    setWarehouseId(defaultWarehouseId);
    setQuantity(1);
    setUnitCost(0);
    setBatchNumber("");
    setSerialNumber("");
    setExpiresAt("");
    setNote("");
  }, [item, defaultWarehouseId]);

  if (!item) return null;

  return (
    <InvDrawer
      open={Boolean(item)}
      onClose={onClose}
      title="Начальный остаток"
      subtitle={`${item.name} · будет добавлено неизменяемое движение по складу.`}
      footer={
        <>
          <button type="button" className={outlineBtn} onClick={onClose}>
            Отмена
          </button>
          <button
            type="button"
            className={primaryBtn}
            disabled={busy || !warehouseId || quantity <= 0}
            onClick={() =>
              onSubmit({
                itemId: item.id,
                warehouseId,
                quantity: item.trackSerials ? 1 : quantity,
                unitCost,
                batchNumber,
                serialNumber,
                expiresAt,
                note,
              })
            }
          >
            {busy && <Loader2 className="size-3.5 animate-spin" />}
            Добавить остаток
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <InvField label="Склад" required>
          <InvSelect
            value={warehouseId}
            onChange={setWarehouseId}
            placeholder="Выберите склад"
            options={activeWarehouses.map((w) => ({ value: w.id, label: w.name }))}
          />
        </InvField>
        <div className="grid gap-3.5 sm:grid-cols-2">
          <InvField label={`Количество, ${item.storageUnitSymbol}`} required>
            <Input
              type="number"
              min="0.000001"
              step="0.001"
              disabled={item.trackSerials}
              value={item.trackSerials ? 1 : quantity}
              onChange={(e) => setQuantity(Number(e.target.value))}
            />
          </InvField>
          <InvField label="Себестоимость за ед., ₽">
            <Input
              type="number"
              min="0"
              step="0.01"
              value={unitCost}
              onChange={(e) => setUnitCost(Number(e.target.value))}
            />
          </InvField>
        </div>
        {item.trackBatches && (
          <InvField label="Номер партии" required>
            <Input value={batchNumber} onChange={(e) => setBatchNumber(e.target.value)} />
          </InvField>
        )}
        {item.trackSerials && (
          <InvField label="Серийный номер" required>
            <Input value={serialNumber} onChange={(e) => setSerialNumber(e.target.value)} />
          </InvField>
        )}
        <InvField label="Срок годности">
          <Input type="date" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
        </InvField>
        <InvField label="Комментарий">
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} />
        </InvField>
      </div>
    </InvDrawer>
  );
}

export function DepletionPreviewDrawer({
  item,
  options,
  onClose,
}: {
  item: Item | null;
  options: InventoryOptions;
  onClose: () => void;
}) {
  const activeWarehouses = options.warehouses.filter((w) => w.status === "active");
  const [warehouseId, setWarehouseId] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [preview, setPreview] = useState<DepletionPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const defaultWarehouseId = activeWarehouses[0]?.id || "";

  useEffect(() => {
    if (!item) return;
    setWarehouseId(defaultWarehouseId);
    setQuantity(1);
    setPreview(null);
    setError("");
  }, [item, defaultWarehouseId]);

  if (!item) return null;

  const runPreview = async () => {
    if (!warehouseId || quantity <= 0) return;
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({
        itemId: item.id,
        warehouseId,
        quantity: String(quantity),
      });
      setPreview(await invApi<DepletionPreview>(`/api/inventory/depletion-preview?${params}`));
    } catch (err) {
      setPreview(null);
      setError(err instanceof Error ? err.message : "Не удалось подобрать партии");
    } finally {
      setLoading(false);
    }
  };

  return (
    <InvDrawer
      open={Boolean(item)}
      onClose={onClose}
      title={`Подбор партий · ${item.name}`}
      subtitle="Предпросмотр не резервирует остаток. Просроченные и пустые партии не участвуют."
      footer={
        <>
          <button type="button" className={outlineBtn} onClick={onClose}>
            Закрыть
          </button>
          <button
            type="button"
            className={primaryBtn}
            disabled={loading || !warehouseId || quantity <= 0}
            onClick={() => void runPreview()}
          >
            {loading && <Loader2 className="size-3.5 animate-spin" />}
            Подобрать партии
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3.5 sm:grid-cols-2">
          <InvField label="Склад" required>
            <InvSelect
              value={warehouseId}
              onChange={(v) => {
                setWarehouseId(v);
                setPreview(null);
              }}
              placeholder="Выберите склад"
              options={activeWarehouses.map((w) => ({ value: w.id, label: w.name }))}
            />
          </InvField>
          <InvField label={`Количество, ${item.storageUnitSymbol}`} required>
            <Input
              type="number"
              min="0.000001"
              step="0.001"
              value={quantity}
              onChange={(e) => {
                setQuantity(Number(e.target.value));
                setPreview(null);
              }}
            />
          </InvField>
        </div>

        {error && (
          <div className="rounded-lg border border-[#FECDCA] bg-[#FEF3F2] px-3.5 py-2.5 text-[12.5px] text-[#B42318]">
            {error}
          </div>
        )}

        {preview && (
          <div className="space-y-3">
            <div
              className={cn(
                "rounded-[10px] border px-3.5 py-3 text-[13px]",
                preview.sufficient
                  ? "border-[#CCEBE7] bg-[#E6F4F2] text-[#0F766E]"
                  : "border-[#FECDCA] bg-[#FEF3F2] text-[#B42318]",
              )}
            >
              <span className="font-semibold">{preview.strategy.toUpperCase()}</span>
              {" · "}подобрано {invQty(preview.allocatedQuantity)} из {invQty(preview.requestedQuantity)}{" "}
              {preview.item.unit}
              {!preview.sufficient && ` · дефицит ${invQty(preview.shortageQuantity)} ${preview.item.unit}`}
            </div>

            {preview.allocations.length > 0 ? (
              <div className="divide-y divide-[#EEF0F3] overflow-hidden rounded-[10px] border border-[#E4E7EC]">
                {preview.allocations.map((alloc) => (
                  <div key={alloc.batchId} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-[#111318]">
                        {alloc.serialNumber
                          ? `Серия ${alloc.serialNumber}`
                          : alloc.batchNumber
                            ? `Партия ${alloc.batchNumber}`
                            : "Без номера"}
                      </div>
                      <div className="text-[12px] text-[#525866]">
                        {alloc.expiresAt ? `До ${invDate(alloc.expiresAt)}` : "Без срока"}
                        {" · "}доступно {invQty(alloc.availableQuantity)} {preview.item.unit}
                        {alloc.reservedQuantity > 0 ? ` (резерв ${invQty(alloc.reservedQuantity)})` : ""}
                      </div>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <div className="text-[13px] font-semibold text-[#111318]">
                        {invQty(alloc.quantity)} {preview.item.unit}
                      </div>
                      <div className="text-[11.5px] text-[#868C98]">{invMoney(alloc.unitCost)}</div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-[10px] border border-[#E4E7EC]">
                <InvEmptyState title="Пригодных партий на этом складе нет" />
              </div>
            )}
          </div>
        )}
      </div>
    </InvDrawer>
  );
}

export function DirectoryFormDrawer({
  type,
  options,
  busy,
  onClose,
  onSubmit,
}: {
  type: "category" | "unit" | "warehouse" | "supplier" | null;
  options: InventoryOptions;
  busy: boolean;
  onClose: () => void;
  onSubmit: (endpoint: string, payload: Record<string, unknown>) => void;
}) {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [depletionStrategy, setDepletionStrategy] = useState("fefo");
  const [symbol, setSymbol] = useState("");
  const [precision, setPrecision] = useState(0);
  const [branchId, setBranchId] = useState("");
  const [responsibles, setResponsibles] = useState<number[]>([]);
  const [taxId, setTaxId] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");

  useEffect(() => {
    if (!type) return;
    setName("");
    setCode("");
    setDepletionStrategy("fefo");
    setSymbol("");
    setPrecision(0);
    setBranchId("");
    setResponsibles([]);
    setTaxId("");
    setPhone("");
    setEmail("");
  }, [type]);

  if (!type) return null;

  const titles = {
    category: "Новая категория",
    unit: "Новая единица измерения",
    warehouse: "Новый склад",
    supplier: "Новый поставщик",
  };
  const endpoints = {
    category: "categories",
    unit: "units",
    warehouse: "warehouses",
    supplier: "suppliers",
  };

  return (
    <InvDrawer
      open={Boolean(type)}
      onClose={onClose}
      title={titles[type]}
      subtitle="Внутренний код сформируется автоматически из названия."
      footer={
        <>
          <button type="button" className={outlineBtn} onClick={onClose}>
            Отмена
          </button>
          <button
            type="button"
            className={primaryBtn}
            disabled={busy || !name.trim() || (type === "unit" && !symbol.trim())}
            onClick={() =>
              onSubmit(endpoints[type], {
                code: code.trim() || generateInternalCode(name, type),
                name,
                depletionStrategy,
                symbol,
                precision,
                branchId: branchId ? Number(branchId) : null,
                responsibleMembershipIds: responsibles,
                taxId,
                phone,
                email,
              })
            }
          >
            {busy && <Loader2 className="size-3.5 animate-spin" />}
            Создать
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <InvField label="Название" required>
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </InvField>

        {type === "category" && (
          <InvField label="Стратегия списания">
            <InvSelect
              value={depletionStrategy}
              onChange={setDepletionStrategy}
              options={[
                { value: "fefo", label: "По сроку годности (ближайший)" },
                { value: "fifo", label: "По дате поставки (ранние)" },
              ]}
            />
          </InvField>
        )}

        {type === "unit" && (
          <div className="grid gap-3.5 sm:grid-cols-2">
            <InvField label="Обозначение" required>
              <Input value={symbol} onChange={(e) => setSymbol(e.target.value)} placeholder="шт, мл, фл" />
            </InvField>
            <InvField label="Знаков после запятой">
              <Input
                type="number"
                min="0"
                max="6"
                value={precision}
                onChange={(e) => setPrecision(Number(e.target.value))}
              />
            </InvField>
          </div>
        )}

        {type === "warehouse" && (
          <>
            <InvField label="Филиал">
              <InvSelect
                value={branchId}
                onChange={setBranchId}
                placeholder="Без привязки к филиалу"
                options={options.branches.map((b) => ({ value: String(b.id), label: b.name }))}
              />
            </InvField>
            <InvField label="Материально ответственные">
              <div className="grid gap-2 rounded-[10px] border border-[#E4E7EC] p-3 sm:grid-cols-2">
                {options.memberships.map((m) => (
                  <label key={m.id} className="flex cursor-pointer items-center gap-2 text-[13px] text-[#111318]">
                    <input
                      type="checkbox"
                      className="size-4 rounded border-[#D0D5DD]"
                      checked={responsibles.includes(m.id)}
                      onChange={(e) =>
                        setResponsibles(
                          e.target.checked
                            ? [...responsibles, m.id]
                            : responsibles.filter((id) => id !== m.id),
                        )
                      }
                    />
                    <span className="truncate">{m.name}</span>
                  </label>
                ))}
              </div>
            </InvField>
          </>
        )}

        {type === "supplier" && (
          <div className="grid gap-3.5 sm:grid-cols-2">
            <InvField label="ИНН">
              <Input value={taxId} onChange={(e) => setTaxId(e.target.value)} />
            </InvField>
            <InvField label="Телефон">
              <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
            </InvField>
            <div className="sm:col-span-2">
              <InvField label="Email">
                <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
              </InvField>
            </div>
          </div>
        )}
      </div>
    </InvDrawer>
  );
}

export function ReasonConfirmDrawer({
  open,
  title,
  description,
  reasonLabel,
  reasonPlaceholder,
  requireReason = true,
  confirmLabel,
  destructive = false,
  busy,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  description: string;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  requireReason?: boolean;
  confirmLabel: string;
  destructive?: boolean;
  busy: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (open) setReason("");
  }, [open]);

  return (
    <InvDrawer
      open={open}
      onClose={onClose}
      title={title}
      subtitle={description}
      widthClass="max-w-[460px]"
      footer={
        <>
          <button type="button" className={outlineBtn} onClick={onClose}>
            Назад
          </button>
          <button
            type="button"
            className={destructive ? dangerBtn : primaryBtn}
            disabled={busy || (requireReason && Boolean(reasonLabel) && !reason.trim())}
            onClick={() => onConfirm(reason)}
          >
            {busy && <Loader2 className="size-3.5 animate-spin" />}
            {confirmLabel}
          </button>
        </>
      }
    >
      {reasonLabel ? (
        <InvField
          label={reasonLabel}
          required={requireReason}
          hint={!requireReason ? "Комментарий необязателен." : undefined}
        >
          <Textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={reasonPlaceholder}
            rows={4}
          />
        </InvField>
      ) : (
        <div className="rounded-[10px] border border-[#E4E7EC] bg-[#FAFBFB] p-3.5 text-[13px] text-[#525866]">
          {description}
        </div>
      )}
    </InvDrawer>
  );
}

export function MinStockDrawer({
  item,
  busy,
  onClose,
  onSave,
}: {
  item: Item | null;
  busy: boolean;
  onClose: () => void;
  onSave: (itemId: string, minStock: number) => void;
}) {
  const [value, setValue] = useState(0);

  useEffect(() => {
    if (item) setValue(item.minStock);
  }, [item]);

  if (!item) return null;

  return (
    <InvDrawer
      open={Boolean(item)}
      onClose={onClose}
      title="Минимальный остаток"
      subtitle={`${item.name} · порог в единицах хранения (${item.storageUnitSymbol}).`}
      widthClass="max-w-[420px]"
      footer={
        <>
          <button type="button" className={outlineBtn} onClick={onClose}>
            Отмена
          </button>
          <button
            type="button"
            className={primaryBtn}
            disabled={busy || value < 0}
            onClick={() => onSave(item.id, value)}
          >
            {busy && <Loader2 className="size-3.5 animate-spin" />}
            Сохранить
          </button>
        </>
      }
    >
      <InvField label={`Минимум, ${item.storageUnitSymbol}`}>
        <Input
          type="number"
          min="0"
          step="0.001"
          value={value}
          onChange={(e) => setValue(Number(e.target.value))}
        />
      </InvField>
    </InvDrawer>
  );
}
