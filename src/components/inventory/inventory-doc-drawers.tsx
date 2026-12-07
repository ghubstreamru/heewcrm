import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  InvDrawer,
  InvField,
  InvSelect,
  InvStatusDot,
  dangerBtn,
  invApi,
  invDate,
  invJson,
  invMoney,
  invQty,
  outlineBtn,
  primaryBtn,
  subtleBtn,
  type ConsumptionSource,
  type ConsumptionSourceType,
  type InventoryCount,
  type InventoryOptions,
  type Item,
  type Purchase,
  type PurchaseDetail,
  type ReservationSource,
  type ServiceConsumptionPreview,
  type ServiceOption,
  type ServiceRecipe,
  type Transfer,
} from "./inventory-shared";

export function PurchaseDetailDrawer({
  purchase,
  canManage,
  busy,
  onClose,
  onPost,
  onCancel,
}: {
  purchase: Purchase | null;
  canManage: boolean;
  busy: boolean;
  onClose: () => void;
  onPost: (id: string) => void;
  onCancel: (id: string) => void;
}) {
  const [detail, setDetail] = useState<PurchaseDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!purchase) return;
    let active = true;
    setLoading(true);
    setError("");
    invApi<PurchaseDetail>(`/api/inventory/purchases/${purchase.id}`)
      .then((res) => {
        if (active) setDetail(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Не удалось загрузить поставку");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [purchase]);

  if (!purchase) return null;

  return (
    <InvDrawer
      open={Boolean(purchase)}
      onClose={onClose}
      title={`Поставка ${purchase.documentNumber}`}
      subtitle={
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <span>{purchase.supplierName}</span>
          <span>·</span>
          <span>{purchase.warehouseName}</span>
          <span>·</span>
          <InvStatusDot
            label={
              purchase.status === "posted"
                ? "Проведена"
                : purchase.status === "draft"
                  ? "Черновик"
                  : "Отменена"
            }
            tone={
              purchase.status === "posted"
                ? "positive"
                : purchase.status === "cancelled"
                  ? "risk"
                  : "neutral"
            }
          />
        </div>
      }
      widthClass="max-w-[600px]"
      footer={
        <>
          <button type="button" className={outlineBtn} onClick={onClose}>
            Закрыть
          </button>
          {canManage && purchase.status === "draft" && (
            <>
              <button
                type="button"
                className={dangerBtn}
                disabled={busy}
                onClick={() => onCancel(purchase.id)}
              >
                Отменить
              </button>
              <button
                type="button"
                className={primaryBtn}
                disabled={busy}
                onClick={() => onPost(purchase.id)}
              >
                {busy && <Loader2 className="size-3.5 animate-spin" />}
                Провести поставку
              </button>
            </>
          )}
        </>
      }
    >
      {loading ? (
        <div className="flex items-center justify-center py-12 text-[13px] text-[#525866]">
          <Loader2 className="mr-2 size-4 animate-spin" />
          Загружаем состав поставки…
        </div>
      ) : error ? (
        <div className="rounded-lg border border-[#FECDCA] bg-[#FEF3F2] px-3.5 py-2.5 text-[12.5px] text-[#B42318]">
          {error}
        </div>
      ) : detail ? (
        <div className="space-y-4">
          <div className="divide-y divide-[#EEF0F3] rounded-[10px] border border-[#E4E7EC]">
            <div className="flex justify-between px-3.5 py-2.5 text-[13px]">
              <span className="text-[#525866]">Дата документа</span>
              <span className="font-medium text-[#111318] tabular-nums">
                {invDate(detail.purchase.documentDate)}
              </span>
            </div>
            {detail.purchase.expectedAt && (
              <div className="flex justify-between px-3.5 py-2.5 text-[13px]">
                <span className="text-[#525866]">Ожидаемый приход</span>
                <span className="font-medium text-[#111318] tabular-nums">
                  {invDate(detail.purchase.expectedAt)}
                </span>
              </div>
            )}
            {detail.purchase.note && (
              <div className="flex justify-between gap-4 px-3.5 py-2.5 text-[13px]">
                <span className="text-[#525866]">Комментарий</span>
                <span className="text-right text-[#111318]">{detail.purchase.note}</span>
              </div>
            )}
          </div>

          <div className="overflow-hidden rounded-[10px] border border-[#E4E7EC]">
            <div className="grid grid-cols-[minmax(0,1fr)_80px_90px_95px] gap-2 border-b border-[#EEF0F3] bg-[#FAFBFB] px-3.5 py-2 text-[11.5px] font-medium text-[#868C98]">
              <span>Позиция</span>
              <span className="text-right">Кол-во</span>
              <span className="text-right">Цена</span>
              <span className="text-right">Сумма</span>
            </div>
            <div className="divide-y divide-[#EEF0F3]">
              {detail.lines.map((line) => (
                <div
                  key={line.id}
                  className="grid grid-cols-[minmax(0,1fr)_80px_90px_95px] items-center gap-2 px-3.5 py-2.5 text-[12.5px]"
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium text-[#111318]">{line.itemName}</div>
                    <div className="text-[11.5px] text-[#868C98]">
                      {line.serialNumber
                        ? `Серия ${line.serialNumber}`
                        : line.batchNumber
                          ? `Партия ${line.batchNumber}`
                          : "Без партии"}
                      {line.expiresAt ? ` · до ${invDate(line.expiresAt)}` : ""}
                    </div>
                  </div>
                  <div className="text-right tabular-nums text-[#111318]">
                    {invQty(line.quantity)} {line.unit}
                  </div>
                  <div className="text-right tabular-nums text-[#525866]">
                    {invMoney(line.unitPrice)}
                  </div>
                  <div className="text-right font-medium tabular-nums text-[#111318]">
                    {invMoney(line.total)}
                  </div>
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between border-t border-[#EEF0F3] bg-[#FAFBFB] px-3.5 py-2.5 text-[13px]">
              <span className="text-[#525866]">
                Итого (вкл. налог {invMoney(detail.purchase.taxTotal)})
              </span>
              <span className="font-heading text-[15px] font-semibold tabular-nums text-[#111318]">
                {invMoney(detail.purchase.total)}
              </span>
            </div>
          </div>
        </div>
      ) : null}
    </InvDrawer>
  );
}

export function PurchaseFormDrawer({
  open,
  options,
  activeItems,
  busy,
  onClose,
  onSubmit,
}: {
  open: boolean;
  options: InventoryOptions;
  activeItems: Item[];
  busy: boolean;
  onClose: () => void;
  onSubmit: (payload: Record<string, unknown>) => void;
}) {
  const activeSuppliers = options.suppliers.filter((s) => s.status === "active");
  const activeWarehouses = options.warehouses.filter((w) => w.status === "active");

  const [supplierId, setSupplierId] = useState("");
  const [warehouseId, setWarehouseId] = useState("");
  const [documentNumber, setDocumentNumber] = useState("");
  const [documentDate, setDocumentDate] = useState(new Date().toISOString().slice(0, 10));
  const [expectedAt, setExpectedAt] = useState("");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState([
    { itemId: "", quantity: 1, unitPrice: 0, taxRate: 20, batchNumber: "", serialNumber: "", expiresAt: "" },
  ]);

  const defaultSupplierId = activeSuppliers[0]?.id || "";
  const defaultWarehouseId = activeWarehouses[0]?.id || "";

  useEffect(() => {
    if (!open) return;
    const now = new Date().toISOString();
    setSupplierId(defaultSupplierId);
    setWarehouseId(defaultWarehouseId);
    setDocumentNumber(`ПР-${now.slice(0, 10).replaceAll("-", "")}-${now.slice(11, 16).replace(":", "")}`);
    setDocumentDate(now.slice(0, 10));
    setExpectedAt("");
    setNote("");
    setLines([{ itemId: "", quantity: 1, unitPrice: 0, taxRate: 20, batchNumber: "", serialNumber: "", expiresAt: "" }]);
  }, [open, defaultSupplierId, defaultWarehouseId]);

  const total = useMemo(
    () =>
      lines.reduce(
        (sum, l) => sum + Number(l.quantity || 0) * Number(l.unitPrice || 0) * (1 + Number(l.taxRate || 0) / 100),
        0,
      ),
    [lines],
  );

  return (
    <InvDrawer
      open={open}
      onClose={onClose}
      title="Новая поставка"
      subtitle="Сначала сохраняется черновик. Остатки обновятся после отдельного проведения."
      widthClass="max-w-[680px]"
      footer={
        <>
          <div className="mr-auto text-[13px] text-[#525866]">
            Итого с налогом:{" "}
            <span className="font-heading text-[15px] font-semibold text-[#111318] tabular-nums">
              {invMoney(total)}
            </span>
          </div>
          <button type="button" className={outlineBtn} onClick={onClose}>
            Отмена
          </button>
          <button
            type="button"
            className={primaryBtn}
            disabled={
              busy ||
              !supplierId ||
              !warehouseId ||
              !documentNumber.trim() ||
              !documentDate ||
              lines.some((l) => {
                const selectedItem = activeItems.find((i) => i.id === l.itemId);
                return (
                  !l.itemId ||
                  l.quantity <= 0 ||
                  l.unitPrice < 0 ||
                  l.taxRate < 0 ||
                  l.taxRate > 100 ||
                  (selectedItem?.trackBatches && !l.batchNumber.trim()) ||
                  (selectedItem?.trackSerials && !l.serialNumber.trim())
                );
              })
            }
            onClick={() =>
              onSubmit({ supplierId, warehouseId, documentNumber, documentDate, expectedAt, note, lines })
            }
          >
            {busy && <Loader2 className="size-3.5 animate-spin" />}
            Сохранить черновик
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3.5 sm:grid-cols-2">
          <InvField label="Поставщик" required>
            <InvSelect
              value={supplierId}
              onChange={setSupplierId}
              placeholder="Выберите поставщика"
              options={activeSuppliers.map((s) => ({ value: s.id, label: s.name }))}
            />
          </InvField>
          <InvField label="Склад" required>
            <InvSelect
              value={warehouseId}
              onChange={setWarehouseId}
              placeholder="Выберите склад"
              options={activeWarehouses.map((w) => ({ value: w.id, label: w.name }))}
            />
          </InvField>
          <InvField label="Номер документа" required>
            <Input value={documentNumber} onChange={(e) => setDocumentNumber(e.target.value)} />
          </InvField>
          <InvField label="Дата документа" required>
            <Input type="date" value={documentDate} onChange={(e) => setDocumentDate(e.target.value)} />
          </InvField>
          <InvField label="Ожидаемая дата прихода">
            <Input type="date" value={expectedAt} onChange={(e) => setExpectedAt(e.target.value)} />
          </InvField>
        </div>

        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-[13px] font-semibold text-[#111318]">Позиции поставки</h3>
            <button
              type="button"
              className={subtleBtn}
              onClick={() =>
                setLines([
                  ...lines,
                  { itemId: "", quantity: 1, unitPrice: 0, taxRate: 20, batchNumber: "", serialNumber: "", expiresAt: "" },
                ])
              }
            >
              <Plus className="size-3.5" />
              Добавить строку
            </button>
          </div>
          {lines.map((line, idx) => {
            const item = activeItems.find((entry) => entry.id === line.itemId);
            return (
              <div key={idx} className="space-y-3 rounded-[10px] border border-[#E4E7EC] bg-[#FAFBFB] p-3">
                <div className="grid gap-2.5 sm:grid-cols-[minmax(0,1fr)_90px_100px_80px_auto]">
                  <InvField label="Позиция" required>
                    <InvSelect
                      value={line.itemId}
                      placeholder="Выберите позицию"
                      options={activeItems.map((entry) => ({
                        value: entry.id,
                        label: `${entry.name} (${entry.storageUnitSymbol})`,
                      }))}
                      onChange={(val) => {
                        const sel = activeItems.find((entry) => entry.id === val);
                        const next = [...lines];
                        next[idx] = {
                          ...next[idx],
                          itemId: val,
                          taxRate: sel?.taxRate ?? 20,
                          quantity: sel?.trackSerials ? 1 : next[idx].quantity,
                        };
                        setLines(next);
                      }}
                    />
                  </InvField>
                  <InvField label="Кол-во">
                    <Input
                      type="number"
                      min="0.000001"
                      step="0.001"
                      disabled={item?.trackSerials}
                      value={line.quantity}
                      onChange={(e) => {
                        const next = [...lines];
                        next[idx] = { ...line, quantity: Number(e.target.value) };
                        setLines(next);
                      }}
                    />
                  </InvField>
                  <InvField label="Цена, ₽">
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={line.unitPrice}
                      onChange={(e) => {
                        const next = [...lines];
                        next[idx] = { ...line, unitPrice: Number(e.target.value) };
                        setLines(next);
                      }}
                    />
                  </InvField>
                  <InvField label="НДС, %">
                    <Input
                      type="number"
                      min="0"
                      max="100"
                      step="0.01"
                      value={line.taxRate}
                      onChange={(e) => {
                        const next = [...lines];
                        next[idx] = { ...line, taxRate: Number(e.target.value) };
                        setLines(next);
                      }}
                    />
                  </InvField>
                  <div className="flex items-end">
                    <button
                      type="button"
                      disabled={lines.length === 1}
                      onClick={() => setLines(lines.filter((_, i) => i !== idx))}
                      aria-label="Удалить строку"
                      className="flex size-[34px] cursor-pointer items-center justify-center rounded-lg text-[#868C98] hover:bg-[#FEF3F2] hover:text-[#B42318] disabled:opacity-30"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-3">
                  {item?.trackBatches && (
                    <InvField label="Номер партии" required>
                      <Input
                        value={line.batchNumber}
                        onChange={(e) => {
                          const next = [...lines];
                          next[idx] = { ...line, batchNumber: e.target.value };
                          setLines(next);
                        }}
                      />
                    </InvField>
                  )}
                  {item?.trackSerials && (
                    <InvField label="Серийный номер" required>
                      <Input
                        value={line.serialNumber}
                        onChange={(e) => {
                          const next = [...lines];
                          next[idx] = { ...line, serialNumber: e.target.value };
                          setLines(next);
                        }}
                      />
                    </InvField>
                  )}
                  <InvField label="Срок годности">
                    <Input
                      type="date"
                      value={line.expiresAt}
                      onChange={(e) => {
                        const next = [...lines];
                        next[idx] = { ...line, expiresAt: e.target.value };
                        setLines(next);
                      }}
                    />
                  </InvField>
                </div>
              </div>
            );
          })}
        </div>

        <InvField label="Комментарий">
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
        </InvField>
      </div>
    </InvDrawer>
  );
}

export function TransferFormDrawer({
  open,
  options,
  activeItems,
  busy,
  onClose,
  onSubmit,
}: {
  open: boolean;
  options: InventoryOptions;
  activeItems: Item[];
  busy: boolean;
  onClose: () => void;
  onSubmit: (payload: Record<string, unknown>) => void;
}) {
  const activeWarehouses = options.warehouses.filter((w) => w.status === "active");
  const [documentNumber, setDocumentNumber] = useState("");
  const [documentDate, setDocumentDate] = useState(new Date().toISOString().slice(0, 10));
  const [fromWarehouseId, setFromWarehouseId] = useState("");
  const [toWarehouseId, setToWarehouseId] = useState("");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState([{ itemId: "", quantity: 1 }]);

  const defaultFromWarehouseId = activeWarehouses[0]?.id || "";
  const defaultToWarehouseId = activeWarehouses[1]?.id || "";

  useEffect(() => {
    if (!open) return;
    const now = new Date().toISOString();
    setDocumentNumber(`ПМ-${now.slice(0, 10).replaceAll("-", "")}-${now.slice(11, 16).replace(":", "")}`);
    setDocumentDate(now.slice(0, 10));
    setFromWarehouseId(defaultFromWarehouseId);
    setToWarehouseId(defaultToWarehouseId);
    setNote("");
    setLines([{ itemId: "", quantity: 1 }]);
  }, [open, defaultFromWarehouseId, defaultToWarehouseId]);

  return (
    <InvDrawer
      open={open}
      onClose={onClose}
      title="Новое перемещение"
      subtitle="Партии подберутся автоматически при подтверждении отправки."
      widthClass="max-w-[580px]"
      footer={
        <>
          <button type="button" className={outlineBtn} onClick={onClose}>
            Отмена
          </button>
          <button
            type="button"
            className={primaryBtn}
            disabled={
              busy ||
              !documentNumber.trim() ||
              !documentDate ||
              !fromWarehouseId ||
              !toWarehouseId ||
              fromWarehouseId === toWarehouseId ||
              lines.some((l) => !l.itemId || l.quantity <= 0)
            }
            onClick={() =>
              onSubmit({ documentNumber, documentDate, fromWarehouseId, toWarehouseId, note, lines })
            }
          >
            {busy && <Loader2 className="size-3.5 animate-spin" />}
            Сохранить черновик
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3.5 sm:grid-cols-2">
          <InvField label="Номер перемещения" required>
            <Input value={documentNumber} onChange={(e) => setDocumentNumber(e.target.value)} />
          </InvField>
          <InvField label="Дата" required>
            <Input type="date" value={documentDate} onChange={(e) => setDocumentDate(e.target.value)} />
          </InvField>
          <InvField label="Склад отправления" required>
            <InvSelect
              value={fromWarehouseId}
              onChange={setFromWarehouseId}
              placeholder="Выберите склад"
              options={activeWarehouses.map((w) => ({ value: w.id, label: w.name }))}
            />
          </InvField>
          <InvField label="Склад назначения" required>
            <InvSelect
              value={toWarehouseId}
              onChange={setToWarehouseId}
              placeholder="Выберите склад"
              options={activeWarehouses
                .filter((w) => w.id !== fromWarehouseId)
                .map((w) => ({ value: w.id, label: w.name }))}
            />
          </InvField>
        </div>

        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-[13px] font-semibold text-[#111318]">Позиции</h3>
            <button
              type="button"
              className={subtleBtn}
              disabled={lines.length >= 100}
              onClick={() => setLines([...lines, { itemId: "", quantity: 1 }])}
            >
              <Plus className="size-3.5" />
              Добавить строку
            </button>
          </div>
          {lines.map((line, idx) => {
            const item = activeItems.find((entry) => entry.id === line.itemId);
            return (
              <div
                key={idx}
                className="grid gap-2.5 rounded-[10px] border border-[#E4E7EC] bg-[#FAFBFB] p-3 sm:grid-cols-[minmax(0,1fr)_130px_auto]"
              >
                <InvField label="Позиция" required>
                  <InvSelect
                    value={line.itemId}
                    placeholder="Выберите позицию"
                    options={activeItems.map((entry) => ({ value: entry.id, label: entry.name }))}
                    onChange={(val) => {
                      const next = [...lines];
                      next[idx] = { ...line, itemId: val };
                      setLines(next);
                    }}
                  />
                </InvField>
                <InvField label={`Кол-во${item ? `, ${item.storageUnitSymbol}` : ""}`}>
                  <Input
                    type="number"
                    min="0.000001"
                    step="0.001"
                    value={line.quantity}
                    onChange={(e) => {
                      const next = [...lines];
                      next[idx] = { ...line, quantity: Number(e.target.value) };
                      setLines(next);
                    }}
                  />
                </InvField>
                <div className="flex items-end">
                  <button
                    type="button"
                    disabled={lines.length === 1}
                    onClick={() => setLines(lines.filter((_, i) => i !== idx))}
                    aria-label="Удалить"
                    className="flex size-[34px] cursor-pointer items-center justify-center rounded-lg text-[#868C98] hover:bg-[#FEF3F2] hover:text-[#B42318] disabled:opacity-30"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <InvField label="Комментарий">
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
        </InvField>
      </div>
    </InvDrawer>
  );
}

export function TransferReceiveDrawer({
  transfer,
  busy,
  onClose,
  onSubmit,
}: {
  transfer: Transfer | null;
  busy: boolean;
  onClose: () => void;
  onSubmit: (
    transferId: string,
    allocations: Array<{ allocationId: string; receivedQuantity: number }>,
    discrepancyReason: string,
  ) => void;
}) {
  const [receipt, setReceipt] = useState<Array<{ allocationId: string; receivedQuantity: number }>>([]);
  const [discrepancyReason, setDiscrepancyReason] = useState("");

  useEffect(() => {
    if (!transfer) return;
    setReceipt(
      transfer.lines.flatMap((line) =>
        line.allocations.map((a) => ({ allocationId: a.id, receivedQuantity: a.shippedQuantity })),
      ),
    );
    setDiscrepancyReason("");
  }, [transfer]);

  if (!transfer) return null;

  const allAllocations = transfer.lines.flatMap((l) => l.allocations);
  const hasDiscrepancy = receipt.some((entry) => {
    const alloc = allAllocations.find((a) => a.id === entry.allocationId);
    return alloc && Math.abs(alloc.shippedQuantity - entry.receivedQuantity) > 0.0000001;
  });
  const invalid = receipt.some((entry) => {
    const alloc = allAllocations.find((a) => a.id === entry.allocationId);
    return !alloc || entry.receivedQuantity < 0 || entry.receivedQuantity > alloc.shippedQuantity;
  });

  return (
    <InvDrawer
      open={Boolean(transfer)}
      onClose={onClose}
      title={`Приёмка · ${transfer.documentNumber}`}
      subtitle={`${transfer.fromWarehouseName} → ${transfer.toWarehouseName}`}
      widthClass="max-w-[580px]"
      footer={
        <>
          <button type="button" className={outlineBtn} onClick={onClose}>
            Отмена
          </button>
          <button
            type="button"
            className={primaryBtn}
            disabled={busy || invalid || (hasDiscrepancy && !discrepancyReason.trim())}
            onClick={() => onSubmit(transfer.id, receipt, discrepancyReason)}
          >
            {busy && <Loader2 className="size-3.5 animate-spin" />}
            Подтвердить приёмку
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="space-y-2.5">
          {transfer.lines.flatMap((line) =>
            line.allocations.map((alloc) => {
              const row = receipt.find((r) => r.allocationId === alloc.id);
              return (
                <div
                  key={alloc.id}
                  className="grid items-end gap-3 rounded-[10px] border border-[#E4E7EC] bg-[#FAFBFB] p-3 sm:grid-cols-[minmax(0,1fr)_160px]"
                >
                  <div>
                    <div className="text-[13px] font-medium text-[#111318]">{line.itemName}</div>
                    <div className="mt-0.5 text-[12px] text-[#525866]">
                      {alloc.serialNumber
                        ? `Серия ${alloc.serialNumber}`
                        : alloc.batchNumber
                          ? `Партия ${alloc.batchNumber}`
                          : "Без номера"}
                      {" · "}отправлено {invQty(alloc.shippedQuantity)} {line.unit}
                    </div>
                  </div>
                  <InvField label={`Принято, ${line.unit}`}>
                    <Input
                      type="number"
                      min="0"
                      max={alloc.shippedQuantity}
                      step="0.001"
                      value={row?.receivedQuantity ?? 0}
                      onChange={(e) =>
                        setReceipt((curr) =>
                          curr.map((r) =>
                            r.allocationId === alloc.id
                              ? { ...r, receivedQuantity: Number(e.target.value) }
                              : r,
                          ),
                        )
                      }
                    />
                  </InvField>
                </div>
              );
            }),
          )}
        </div>

        {hasDiscrepancy && (
          <InvField
            label="Причина расхождения"
            required
            hint="Обязательна при недостаче и сохраняется в истории документа."
          >
            <Textarea
              value={discrepancyReason}
              onChange={(e) => setDiscrepancyReason(e.target.value)}
              placeholder="Например: повреждение упаковки при перевозке"
              rows={3}
            />
          </InvField>
        )}
      </div>
    </InvDrawer>
  );
}

export function ReservationFormDrawer({
  open,
  options,
  activeItems,
  canUseAppointment,
  canUseOrder,
  busy,
  onClose,
  onSubmit,
}: {
  open: boolean;
  options: InventoryOptions;
  activeItems: Item[];
  canUseAppointment: boolean;
  canUseOrder: boolean;
  busy: boolean;
  onClose: () => void;
  onSubmit: (payload: Record<string, unknown>) => void;
}) {
  const activeWarehouses = options.warehouses.filter((w) => w.status === "active");
  const [sourceType, setSourceType] = useState<"appointment" | "order">(
    canUseAppointment ? "appointment" : "order",
  );
  const [sourceId, setSourceId] = useState("");
  const [warehouseId, setWarehouseId] = useState("");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState([{ itemId: "", quantity: 1 }]);
  const [sources, setSources] = useState<ReservationSource[]>([]);
  const [sourcesLoading, setSourcesLoading] = useState(false);

  const loadSources = useCallback(async (type: "appointment" | "order") => {
    setSourcesLoading(true);
    try {
      const res = await invApi<{ items: ReservationSource[] }>(
        `/api/inventory/reservation-sources?type=${type}`,
      );
      setSources(res.items);
      setSourceId(res.items[0] ? String(res.items[0].id) : "");
    } catch {
      setSources([]);
      setSourceId("");
    } finally {
      setSourcesLoading(false);
    }
  }, []);

  const defaultResWarehouseId = activeWarehouses[0]?.id || "";

  useEffect(() => {
    if (!open) return;
    const defType = canUseAppointment ? "appointment" : "order";
    setSourceType(defType);
    setWarehouseId(defaultResWarehouseId);
    setNote("");
    setLines([{ itemId: "", quantity: 1 }]);
    void loadSources(defType);
  }, [open, canUseAppointment, defaultResWarehouseId, loadSources]);

  const sourceOptions = [
    ...(canUseAppointment ? [{ value: "appointment", label: "Приём" }] : []),
    ...(canUseOrder ? [{ value: "order", label: "Счёт / заказ" }] : []),
  ];

  return (
    <InvDrawer
      open={open}
      onClose={onClose}
      title="Новый резерв"
      subtitle="Партии подберутся автоматически без списания со склада."
      widthClass="max-w-[580px]"
      footer={
        <>
          <button type="button" className={outlineBtn} onClick={onClose}>
            Отмена
          </button>
          <button
            type="button"
            className={primaryBtn}
            disabled={
              busy ||
              sourcesLoading ||
              !sourceId ||
              !warehouseId ||
              lines.some((l) => !l.itemId || l.quantity <= 0)
            }
            onClick={() =>
              onSubmit({ sourceType, sourceId: Number(sourceId), warehouseId, note, lines })
            }
          >
            {busy && <Loader2 className="size-3.5 animate-spin" />}
            Создать резерв
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3.5 sm:grid-cols-2">
          <InvField label="Тип источника" required>
            <InvSelect
              value={sourceType}
              options={sourceOptions}
              onChange={(val) => {
                const next = val as "appointment" | "order";
                setSourceType(next);
                void loadSources(next);
              }}
            />
          </InvField>
          <InvField label={sourceType === "appointment" ? "Приём" : "Заказ"} required>
            <InvSelect
              value={sourceId}
              disabled={sourcesLoading}
              placeholder={sourcesLoading ? "Загружаем…" : "Выберите источник"}
              options={sources.map((s) => ({
                value: String(s.id),
                label: `${s.label} · ${invDate(s.occurredAt)}`,
              }))}
              onChange={setSourceId}
            />
          </InvField>
          <InvField label="Склад" required>
            <InvSelect
              value={warehouseId}
              placeholder="Выберите склад"
              options={activeWarehouses.map((w) => ({ value: w.id, label: w.name }))}
              onChange={setWarehouseId}
            />
          </InvField>
          <InvField label="Комментарий">
            <Input value={note} onChange={(e) => setNote(e.target.value)} />
          </InvField>
        </div>

        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-[13px] font-semibold text-[#111318]">Позиции резерва</h3>
            <button
              type="button"
              className={subtleBtn}
              disabled={lines.length >= 100}
              onClick={() => setLines([...lines, { itemId: "", quantity: 1 }])}
            >
              <Plus className="size-3.5" />
              Добавить строку
            </button>
          </div>
          {lines.map((line, idx) => {
            const item = activeItems.find((entry) => entry.id === line.itemId);
            return (
              <div
                key={idx}
                className="grid gap-2.5 rounded-[10px] border border-[#E4E7EC] bg-[#FAFBFB] p-3 sm:grid-cols-[minmax(0,1fr)_130px_auto]"
              >
                <InvField label="Позиция" required>
                  <InvSelect
                    value={line.itemId}
                    placeholder="Выберите позицию"
                    options={activeItems.map((entry) => ({ value: entry.id, label: entry.name }))}
                    onChange={(val) => {
                      const next = [...lines];
                      next[idx] = { ...line, itemId: val };
                      setLines(next);
                    }}
                  />
                </InvField>
                <InvField label={`Кол-во${item ? `, ${item.storageUnitSymbol}` : ""}`}>
                  <Input
                    type="number"
                    min="0.000001"
                    step="0.001"
                    value={line.quantity}
                    onChange={(e) => {
                      const next = [...lines];
                      next[idx] = { ...line, quantity: Number(e.target.value) };
                      setLines(next);
                    }}
                  />
                </InvField>
                <div className="flex items-end">
                  <button
                    type="button"
                    disabled={lines.length === 1}
                    onClick={() => setLines(lines.filter((_, i) => i !== idx))}
                    aria-label="Удалить"
                    className="flex size-[34px] cursor-pointer items-center justify-center rounded-lg text-[#868C98] hover:bg-[#FEF3F2] hover:text-[#B42318] disabled:opacity-30"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </InvDrawer>
  );
}

export function CountFormDrawer({
  open,
  options,
  activeItems,
  busy,
  onClose,
  onSubmit,
}: {
  open: boolean;
  options: InventoryOptions;
  activeItems: Item[];
  busy: boolean;
  onClose: () => void;
  onSubmit: (payload: Record<string, unknown>) => void;
}) {
  const activeWarehouses = options.warehouses.filter((w) => w.status === "active");
  const stockedItems = activeItems.filter((i) => i.quantity > 0);
  const [documentNumber, setDocumentNumber] = useState("");
  const [documentDate, setDocumentDate] = useState(new Date().toISOString().slice(0, 10));
  const [warehouseId, setWarehouseId] = useState("");
  const [note, setNote] = useState("");
  const [itemIds, setItemIds] = useState<string[]>([]);

  const defaultCountWarehouseId = activeWarehouses[0]?.id || "";
  const defaultStockedIds = useMemo(() => stockedItems.map((i) => i.id), [stockedItems]);

  useEffect(() => {
    if (!open) return;
    const now = new Date().toISOString();
    setDocumentNumber(`ИНВ-${now.slice(0, 10).replaceAll("-", "")}-${now.slice(11, 16).replace(":", "")}`);
    setDocumentDate(now.slice(0, 10));
    setWarehouseId(defaultCountWarehouseId);
    setNote("");
    setItemIds(defaultStockedIds);
  }, [open, defaultCountWarehouseId, defaultStockedIds]);

  return (
    <InvDrawer
      open={open}
      onClose={onClose}
      title="Новая инвентаризация"
      subtitle="В документ попадут партии с положительным остатком на выбранном складе."
      widthClass="max-w-[580px]"
      footer={
        <>
          <button type="button" className={outlineBtn} onClick={onClose}>
            Отмена
          </button>
          <button
            type="button"
            className={primaryBtn}
            disabled={busy || !documentNumber.trim() || !documentDate || !warehouseId || !itemIds.length}
            onClick={() => onSubmit({ documentNumber, documentDate, warehouseId, note, itemIds })}
          >
            {busy && <Loader2 className="size-3.5 animate-spin" />}
            Создать документ
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3.5 sm:grid-cols-2">
          <InvField label="Номер документа" required>
            <Input value={documentNumber} onChange={(e) => setDocumentNumber(e.target.value)} />
          </InvField>
          <InvField label="Дата" required>
            <Input type="date" value={documentDate} onChange={(e) => setDocumentDate(e.target.value)} />
          </InvField>
          <InvField label="Склад" required>
            <InvSelect
              value={warehouseId}
              placeholder="Выберите склад"
              options={activeWarehouses.map((w) => ({ value: w.id, label: w.name }))}
              onChange={setWarehouseId}
            />
          </InvField>
          <InvField label="Комментарий">
            <Input value={note} onChange={(e) => setNote(e.target.value)} />
          </InvField>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[12.5px] font-medium text-[#525866]">
              Позиции ({itemIds.length} из {stockedItems.length})
            </span>
            <button
              type="button"
              className={subtleBtn}
              onClick={() => setItemIds(itemIds.length ? [] : stockedItems.map((i) => i.id))}
            >
              {itemIds.length ? "Снять выбор" : "Выбрать все"}
            </button>
          </div>
          <div className="grid max-h-72 gap-1.5 overflow-y-auto rounded-[10px] border border-[#E4E7EC] p-2.5 sm:grid-cols-2">
            {stockedItems.map((item) => (
              <label
                key={item.id}
                className="flex cursor-pointer items-start gap-2 rounded-lg px-2.5 py-2 hover:bg-[#F9FAFB]"
              >
                <input
                  type="checkbox"
                  className="mt-0.5 size-4"
                  checked={itemIds.includes(item.id)}
                  onChange={(e) =>
                    setItemIds(
                      e.target.checked
                        ? [...itemIds, item.id]
                        : itemIds.filter((id) => id !== item.id),
                    )
                  }
                />
                <span className="min-w-0 text-[13px]">
                  <span className="block truncate font-medium text-[#111318]">{item.name}</span>
                  <span className="text-[11.5px] text-[#868C98] tabular-nums">
                    {invQty(item.quantity)} {item.storageUnitSymbol}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </div>
      </div>
    </InvDrawer>
  );
}

export function CountSubmitDrawer({
  count,
  busy,
  onClose,
  onSubmit,
}: {
  count: InventoryCount | null;
  busy: boolean;
  onClose: () => void;
  onSubmit: (
    countId: string,
    entries: Array<{ lineId: string; countedQuantity: number }>,
    note: string,
  ) => void;
}) {
  const [entries, setEntries] = useState<Array<{ lineId: string; countedQuantity: string }>>([]);
  const [note, setNote] = useState("");

  useEffect(() => {
    if (!count) return;
    setEntries(count.lines.map((l) => ({ lineId: l.id, countedQuantity: "" })));
    setNote("");
  }, [count]);

  if (!count) return null;

  return (
    <InvDrawer
      open={Boolean(count)}
      onClose={onClose}
      title={`${count.status === "recount_requested" ? "Повторный пересчёт" : "Фактический подсчёт"} · ${count.documentNumber}`}
      subtitle="Внесите фактическое количество по каждой партии."
      widthClass="max-w-[580px]"
      footer={
        <>
          <button type="button" className={outlineBtn} onClick={onClose}>
            Отмена
          </button>
          <button
            type="button"
            className={primaryBtn}
            disabled={busy || entries.some((e) => e.countedQuantity === "" || Number(e.countedQuantity) < 0)}
            onClick={() =>
              onSubmit(
                count.id,
                entries.map((e) => ({ lineId: e.lineId, countedQuantity: Number(e.countedQuantity) })),
                note,
              )
            }
          >
            {busy && <Loader2 className="size-3.5 animate-spin" />}
            Отправить подсчёт
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="space-y-2.5">
          {count.lines.map((line) => {
            const row = entries.find((e) => e.lineId === line.id);
            return (
              <div
                key={line.id}
                className="grid items-end gap-3 rounded-[10px] border border-[#E4E7EC] bg-[#FAFBFB] p-3 sm:grid-cols-[minmax(0,1fr)_170px]"
              >
                <div>
                  <div className="text-[13px] font-medium text-[#111318]">{line.itemName}</div>
                  <div className="mt-0.5 text-[12px] text-[#525866]">
                    {line.serialNumber
                      ? `Серия ${line.serialNumber}`
                      : line.batchNumber
                        ? `Партия ${line.batchNumber}`
                        : "Без номера"}
                    {line.expiresAt ? ` · до ${invDate(line.expiresAt)}` : ""}
                  </div>
                </div>
                <InvField
                  label={`Факт, ${line.unit}`}
                  hint={line.trackSerials ? "Только 0 или 1" : undefined}
                >
                  <Input
                    type="number"
                    min="0"
                    max={line.trackSerials ? 1 : undefined}
                    step={line.trackSerials ? 1 : 0.001}
                    value={row?.countedQuantity ?? ""}
                    onChange={(e) =>
                      setEntries((curr) =>
                        curr.map((c) =>
                          c.lineId === line.id ? { ...c, countedQuantity: e.target.value } : c,
                        ),
                      )
                    }
                  />
                </InvField>
              </div>
            );
          })}
        </div>
        <InvField label="Комментарий к подсчёту">
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
        </InvField>
      </div>
    </InvDrawer>
  );
}

export function RecipeFormDrawer({
  open,
  editingRecipe,
  sourceRecipe,
  services,
  activeItems,
  busy,
  onClose,
  onSubmit,
}: {
  open: boolean;
  editingRecipe: ServiceRecipe | null;
  sourceRecipe: ServiceRecipe | null;
  services: ServiceOption[];
  activeItems: Item[];
  busy: boolean;
  onClose: () => void;
  onSubmit: (payload: Record<string, unknown>, editingId?: string) => void;
}) {
  const activeServices = services.filter((s) => s.status === "active");
  const [serviceId, setServiceId] = useState("");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState([
    { itemId: "", quantity: 1, isRequired: true, allowSubstitution: false, note: "" },
  ]);

  const defaultServiceId = String(activeServices[0]?.id || "");

  useEffect(() => {
    if (!open) return;
    const base = editingRecipe || sourceRecipe;
    setServiceId(base ? String(base.serviceId) : defaultServiceId);
    setNote(base?.note || "");
    setLines(
      base?.lines.length
        ? base.lines.map((l) => ({
            itemId: l.itemId,
            quantity: l.quantity,
            isRequired: l.isRequired,
            allowSubstitution: l.allowSubstitution,
            note: l.note,
          }))
        : [{ itemId: "", quantity: 1, isRequired: true, allowSubstitution: false, note: "" }],
    );
  }, [open, editingRecipe, sourceRecipe, defaultServiceId]);

  return (
    <InvDrawer
      open={open}
      onClose={onClose}
      title={editingRecipe ? "Редактировать черновик нормы" : "Новая норма расхода"}
      subtitle="Количество задаётся в единицах хранения. Публикация выполняется отдельно."
      widthClass="max-w-[620px]"
      footer={
        <>
          <button type="button" className={outlineBtn} onClick={onClose}>
            Отмена
          </button>
          <button
            type="button"
            className={primaryBtn}
            disabled={busy || !serviceId || lines.some((l) => !l.itemId || l.quantity <= 0)}
            onClick={() =>
              onSubmit({ serviceId: Number(serviceId), note, lines }, editingRecipe?.id)
            }
          >
            {busy && <Loader2 className="size-3.5 animate-spin" />}
            Сохранить черновик
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3.5 sm:grid-cols-2">
          <InvField label="Услуга" required>
            <InvSelect
              value={serviceId}
              disabled={Boolean(editingRecipe)}
              placeholder="Выберите услугу"
              options={activeServices.map((s) => ({ value: String(s.id), label: s.name }))}
              onChange={setServiceId}
            />
          </InvField>
          <InvField label="Комментарий к версии">
            <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Что изменилось" />
          </InvField>
        </div>

        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-[13px] font-semibold text-[#111318]">Состав нормы</h3>
            <button
              type="button"
              className={subtleBtn}
              onClick={() =>
                setLines([
                  ...lines,
                  { itemId: "", quantity: 1, isRequired: true, allowSubstitution: false, note: "" },
                ])
              }
            >
              <Plus className="size-3.5" />
              Добавить позицию
            </button>
          </div>
          {lines.map((line, idx) => {
            const item = activeItems.find((entry) => entry.id === line.itemId);
            return (
              <div key={idx} className="space-y-3 rounded-[10px] border border-[#E4E7EC] bg-[#FAFBFB] p-3">
                <div className="grid gap-2.5 sm:grid-cols-[minmax(0,1fr)_120px_auto]">
                  <InvField label="Складская позиция" required>
                    <InvSelect
                      value={line.itemId}
                      placeholder="Выберите позицию"
                      options={activeItems.map((entry) => ({
                        value: entry.id,
                        label: `${entry.name} (${entry.storageUnitSymbol})`,
                      }))}
                      onChange={(val) => {
                        const next = [...lines];
                        next[idx] = { ...line, itemId: val };
                        setLines(next);
                      }}
                    />
                  </InvField>
                  <InvField label={`Кол-во${item ? `, ${item.storageUnitSymbol}` : ""}`}>
                    <Input
                      type="number"
                      min="0.000001"
                      step="0.001"
                      value={line.quantity}
                      onChange={(e) => {
                        const next = [...lines];
                        next[idx] = { ...line, quantity: Number(e.target.value) };
                        setLines(next);
                      }}
                    />
                  </InvField>
                  <div className="flex items-end">
                    <button
                      type="button"
                      disabled={lines.length === 1}
                      onClick={() => setLines(lines.filter((_, i) => i !== idx))}
                      aria-label="Удалить"
                      className="flex size-[34px] cursor-pointer items-center justify-center rounded-lg text-[#868C98] hover:bg-[#FEF3F2] hover:text-[#B42318] disabled:opacity-30"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-3">
                  <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-[#E4E7EC] bg-white px-3 py-2 text-[12.5px]">
                    Обязательная
                    <Switch
                      checked={line.isRequired}
                      onCheckedChange={(checked) => {
                        const next = [...lines];
                        next[idx] = { ...line, isRequired: checked };
                        setLines(next);
                      }}
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-[#E4E7EC] bg-white px-3 py-2 text-[12.5px]">
                    Замена
                    <Switch
                      checked={line.allowSubstitution}
                      onCheckedChange={(checked) => {
                        const next = [...lines];
                        next[idx] = { ...line, allowSubstitution: checked };
                        setLines(next);
                      }}
                    />
                  </label>
                  <Input
                    value={line.note}
                    onChange={(e) => {
                      const next = [...lines];
                      next[idx] = { ...line, note: e.target.value };
                      setLines(next);
                    }}
                    placeholder="Примечание"
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </InvDrawer>
  );
}

export function ConsumptionFormDrawer({
  open,
  options,
  activeItems,
  sourceTypes,
  canManageConsumptions,
  busy,
  onClose,
  onPosted,
}: {
  open: boolean;
  options: InventoryOptions;
  activeItems: Item[];
  sourceTypes: Array<{ value: ConsumptionSourceType; label: string }>;
  canManageConsumptions: boolean;
  busy: boolean;
  onClose: () => void;
  onPosted: (payload: Record<string, unknown>) => void;
}) {
  const activeWarehouses = options.warehouses.filter((w) => w.status === "active");
  const [sourceType, setSourceType] = useState<ConsumptionSourceType>(sourceTypes[0]?.value || "invoice");
  const [sourceId, setSourceId] = useState("");
  const [warehouseId, setWarehouseId] = useState("");
  const [substitutions, setSubstitutions] = useState<Record<string, string>>({});
  const [sources, setSources] = useState<ConsumptionSource[]>([]);
  const [sourcesLoading, setSourcesLoading] = useState(false);
  const [preview, setPreview] = useState<ServiceConsumptionPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [error, setError] = useState("");

  const loadSources = useCallback(async (type: ConsumptionSourceType) => {
    setSourcesLoading(true);
    setPreview(null);
    setError("");
    try {
      const res = await invApi<{ items: ConsumptionSource[] }>(
        `/api/inventory/service-consumption-sources?sourceType=${type}`,
      );
      setSources(res.items);
      const first = res.items[0];
      setSourceId(first ? String(first.id) : "");
      const matching = activeWarehouses.find(
        (w) => !first?.branchId || !w.branchId || w.branchId === first.branchId,
      );
      setWarehouseId(matching?.id || activeWarehouses[0]?.id || "");
      setSubstitutions({});
    } catch (err) {
      setSources([]);
      setError(err instanceof Error ? err.message : "Не удалось загрузить источники");
    } finally {
      setSourcesLoading(false);
    }
  }, [activeWarehouses]);

  const defaultSourceType = sourceTypes[0]?.value || "invoice";

  useEffect(() => {
    if (!open) return;
    setSourceType(defaultSourceType);
    void loadSources(defaultSourceType);
  }, [open, defaultSourceType, loadSources]);

  const runPreview = async () => {
    if (!sourceId || !warehouseId) return;
    setPreviewLoading(true);
    setError("");
    try {
      const res = await invApi<ServiceConsumptionPreview>(
        "/api/inventory/service-consumptions/preview",
        invJson({ sourceType, sourceId, warehouseId, substitutions }),
      );
      setPreview(res);
    } catch (err) {
      setPreview(null);
      setError(err instanceof Error ? err.message : "Не удалось рассчитать списание");
    } finally {
      setPreviewLoading(false);
    }
  };

  return (
    <InvDrawer
      open={open}
      onClose={onClose}
      title="Провести списание по услуге"
      subtitle="Сначала проверьте партии и себестоимость, затем подтвердите списание."
      widthClass="max-w-[640px]"
      footer={
        <>
          <button type="button" className={outlineBtn} onClick={onClose}>
            Закрыть
          </button>
          <button
            type="button"
            className={outlineBtn}
            disabled={previewLoading || !sourceId || !warehouseId}
            onClick={() => void runPreview()}
          >
            {previewLoading && <Loader2 className="size-3.5 animate-spin" />}
            {preview ? "Пересчитать" : "Проверить партии"}
          </button>
          {canManageConsumptions && (
            <button
              type="button"
              className={primaryBtn}
              disabled={
                busy ||
                !preview ||
                !preview.consumable ||
                !preview.sufficient ||
                Boolean(preview.existing)
              }
              onClick={() => onPosted({ sourceType, sourceId, warehouseId, substitutions })}
            >
              {busy && <Loader2 className="size-3.5 animate-spin" />}
              Провести списание
            </button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3.5 sm:grid-cols-3">
          <InvField label="Тип источника" required>
            <InvSelect
              value={sourceType}
              options={sourceTypes}
              onChange={(val) => {
                const next = val as ConsumptionSourceType;
                setSourceType(next);
                void loadSources(next);
              }}
            />
          </InvField>
          <InvField label="Источник" required>
            <InvSelect
              value={sourceId}
              disabled={sourcesLoading}
              placeholder={sourcesLoading ? "Загружаем…" : "Выберите источник"}
              options={sources.map((s) => ({ value: String(s.id), label: s.label }))}
              onChange={(val) => {
                setSourceId(val);
                setPreview(null);
              }}
            />
          </InvField>
          <InvField label="Склад" required>
            <InvSelect
              value={warehouseId}
              placeholder="Выберите склад"
              options={activeWarehouses.map((w) => ({ value: w.id, label: w.name }))}
              onChange={(val) => {
                setWarehouseId(val);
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
                "rounded-[10px] border p-3.5",
                preview.sufficient && preview.consumable && !preview.existing
                  ? "border-[#CCEBE7] bg-[#E6F4F2]"
                  : "border-[#FECDCA] bg-[#FEF3F2]",
              )}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="text-[13px] font-semibold text-[#111318]">
                  {preview.existing
                    ? "Источник уже проведён"
                    : preview.consumable
                      ? preview.sufficient
                        ? "Материалы доступны к списанию"
                        : "Не хватает обязательных материалов"
                      : "У источника нет новых услуг с нормами"}
                </div>
                <div className="grid grid-cols-3 gap-3 text-right text-[12px] tabular-nums">
                  <div>
                    <span className="block text-[#525866]">Выручка</span>
                    <b className="text-[#111318]">{invMoney(preview.totals.revenue)}</b>
                  </div>
                  <div>
                    <span className="block text-[#525866]">Себест.</span>
                    <b className="text-[#111318]">{invMoney(preview.totals.cost)}</b>
                  </div>
                  <div>
                    <span className="block text-[#525866]">Маржа</span>
                    <b className="text-[#0F766E]">{invMoney(preview.totals.margin)}</b>
                  </div>
                </div>
              </div>
              {preview.warnings.length > 0 && (
                <ul className="mt-2 space-y-1 text-[12px] text-[#525866]">
                  {preview.warnings.map((w) => (
                    <li key={w}>· {w}</li>
                  ))}
                </ul>
              )}
            </div>

            {preview.occurrences.map((occ) => (
              <div
                key={`${occ.occurrenceType}:${occ.occurrenceId}`}
                className="space-y-2.5 rounded-[10px] border border-[#E4E7EC] p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[13px] font-semibold text-[#111318]">{occ.serviceName}</div>
                    <div className="text-[11.5px] text-[#868C98]">
                      Версия нормы {occ.recipeVersion} · {invQty(occ.quantity)} усл.
                    </div>
                  </div>
                  <div className="text-[12px] text-[#525866] tabular-nums">
                    Маржа: <b className="text-[#111318]">{invMoney(occ.margin)}</b>
                  </div>
                </div>
                {occ.lines.map((line) => (
                  <div key={line.recipeLineId} className="rounded-lg bg-[#FAFBFB] p-2.5 text-[12px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[#111318]">
                        {line.item.name} · нужно {invQty(line.requestedQuantity)} {line.item.unit}
                      </span>
                      <span className="font-semibold tabular-nums text-[#111318]">
                        {invMoney(line.cost)}
                      </span>
                    </div>
                    {line.allowSubstitution && (
                      <div className="mt-2 max-w-xs">
                        <InvSelect
                          value={substitutions[line.recipeLineId] || line.originalItemId}
                          options={[
                            { value: line.originalItemId, label: `${line.originalItemName} (по норме)` },
                            ...activeItems
                              .filter(
                                (item) =>
                                  item.id !== line.originalItemId &&
                                  item.storageUnitSymbol === line.item.unit,
                              )
                              .map((item) => ({ value: item.id, label: item.name })),
                          ]}
                          onChange={(val) => {
                            const next = { ...substitutions };
                            if (val === line.originalItemId) delete next[line.recipeLineId];
                            else next[line.recipeLineId] = val;
                            setSubstitutions(next);
                            setPreview(null);
                          }}
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
    </InvDrawer>
  );
}
