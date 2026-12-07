import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Archive,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { InvoicePrintModal } from "@/components/documents/print-preview-modal";
import { formatClinicDate, formatClinicDateTime } from "@/lib/clinic-time";
import {
  BillingSelect,
  Field,
  Money,
  SlideOverDrawer,
  StatusDot,
  ToggleList,
  cleanPersonName,
  invoiceStatuses,
  methodLabels,
  money,
  operationLabels,
  resolveStatusTone,
  type AdvanceRow,
  type Branch,
  type Invoice,
  type InvoiceDetail,
  type Options,
  type Service,
  type Shift,
  type ShiftOperation,
  type ShiftReconciliation,
} from "./billing-shared";

const primaryBtn =
  "inline-flex h-[34px] cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#111318] px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-[#232732] disabled:cursor-not-allowed disabled:opacity-45";
const outlineBtn =
  "inline-flex h-[34px] cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#E4E7EC] bg-white px-3 text-[13px] font-medium text-[#111318] transition-colors hover:bg-[#F9FAFB] disabled:cursor-not-allowed disabled:opacity-45";
const dangerBtn =
  "inline-flex h-[34px] cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#FECDCA] bg-[#FEF3F2] px-3 text-[13px] font-medium text-[#B42318] transition-colors hover:bg-[#FEE4E2] disabled:cursor-not-allowed disabled:opacity-45";

export function InvoiceDetailDrawer({
  detail,
  options,
  services,
  canProcessPayments,
  canRefund,
  canIssueInvoice,
  canCancelInvoice,
  canEditDraft,
  canDiscount,
  onClose,
  onStartPay,
  onIssue,
  onCancel,
  onRefund,
  onUpdateDraft,
}: {
  detail: InvoiceDetail | null;
  options: Options;
  services: Service[];
  canProcessPayments: boolean;
  canRefund: boolean;
  canIssueInvoice: boolean;
  canCancelInvoice: boolean;
  canEditDraft: boolean;
  canDiscount: boolean;
  onClose: () => void;
  onStartPay: (invoice: Invoice) => void;
  onIssue: (invoiceId: number, warehouseId: string) => Promise<void>;
  onCancel: (invoiceId: number) => Promise<void>;
  onRefund: (
    invoiceId: number,
    branchId: number,
    paymentId: number,
    amount: number,
    note: string,
  ) => Promise<void>;
  onUpdateDraft: (
    invoiceId: number,
    payload: {
      dueDate: string;
      notes: string;
      items: Array<{
        itemType: string;
        referenceId: number;
        name: string;
        quantity: number;
        unitPrice: number;
      }>;
    },
  ) => Promise<void>;
}) {
  const [issueWarehouseId, setIssueWarehouseId] = useState("");
  const [showRefundForm, setShowRefundForm] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [printModalOpen, setPrintModalOpen] = useState(false);
  const [editingDraft, setEditingDraft] = useState(false);
  const [draftLines, setDraftLines] = useState<
    Array<{
      key: string;
      itemType: string;
      referenceId: number;
      name: string;
      quantity: number;
      unitPrice: number;
    }>
  >([]);
  const [draftDiscount, setDraftDiscount] = useState(0);
  const [draftDueDate, setDraftDueDate] = useState("");
  const [draftNotes, setDraftNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [refund, setRefund] = useState({ paymentId: 0, amount: 0, note: "" });

  const activeServices = useMemo(
    () => services.filter((s) => s.status === "active"),
    [services],
  );

  const refundableOps = useMemo(
    () =>
      (detail?.operations || []).filter(
        (op) => op.paymentId && Number(op.refundableAmount) > 0,
      ),
    [detail],
  );

  useEffect(() => {
    if (!detail) return;
    setShowRefundForm(false);
    setConfirmCancel(false);
    setPrintModalOpen(false);
    setEditingDraft(false);
    const defaultWh =
      options.warehouses.find(
        (w) => !w.branchId || w.branchId === detail.invoice.branchId,
      )?.id ||
      options.warehouses[0]?.id ||
      "";
    setIssueWarehouseId(defaultWh);
    const firstRefundable = detail.operations.find(
      (op) => op.paymentId && Number(op.refundableAmount) > 0,
    );
    setRefund({
      paymentId: firstRefundable?.paymentId || 0,
      amount: Number(firstRefundable?.refundableAmount || 0),
      note: "",
    });
  }, [detail, options.warehouses]);

  if (!detail) return null;

  const inv = detail.invoice;
  const paidAmount = Number(inv.paidAmount ?? inv.paid_amount ?? 0);
  const remaining = Math.max(0, Number(inv.amount || 0) - paidAmount);
  const canPayNow =
    canProcessPayments &&
    inv.status !== "draft" &&
    inv.status !== "cancelled" &&
    remaining > 0;
  const canEditThisDraft =
    canEditDraft && inv.status === "draft" && paidAmount === 0;
  const branchWarehouses = options.warehouses.filter(
    (w) => !w.branchId || w.branchId === inv.branchId,
  );

  const resolveBranchPrice = (serviceId: number) => {
    const svc = activeServices.find((s) => s.id === serviceId);
    if (!svc) return 0;
    const bp = svc.branchPrices.find((p) => p.branchId === inv.branchId);
    return bp ? bp.price : svc.basePrice;
  };

  const startEditDraft = () => {
    const nonDiscount = detail.items.filter((i) => i.itemType !== "discount");
    const discountSum = detail.items
      .filter((i) => i.itemType === "discount")
      .reduce((sum, i) => sum + Math.abs(Number(i.total || 0)), 0);
    setDraftLines(
      nonDiscount.length
        ? nonDiscount.map((i) => ({
            key: crypto.randomUUID(),
            itemType: i.itemType,
            referenceId: Number(i.referenceId || 0),
            name: i.name,
            quantity: Number(i.quantity || 1),
            unitPrice: Number(i.unitPrice || 0),
          }))
        : [
            {
              key: crypto.randomUUID(),
              itemType: "service",
              referenceId: activeServices[0]?.id || 0,
              name: activeServices[0]?.name || "",
              quantity: 1,
              unitPrice: activeServices[0]
                ? resolveBranchPrice(activeServices[0].id)
                : 0,
            },
          ],
    );
    setDraftDiscount(discountSum);
    setDraftDueDate(inv.dueDate ? String(inv.dueDate).slice(0, 10) : "");
    setDraftNotes(inv.notes || "");
    setEditingDraft(true);
  };

  const draftSubtotal = draftLines.reduce(
    (sum, l) => sum + Number(l.unitPrice || 0) * Math.max(1, Number(l.quantity || 1)),
    0,
  );
  const draftTotal = Math.max(
    0,
    draftSubtotal - (canDiscount ? Math.max(0, draftDiscount) : 0),
  );

  const saveDraftEdits = async () => {
    const valid = draftLines.filter((l) => l.name.trim() && l.quantity > 0);
    if (!valid.length) return;
    const items = valid.map((l) => ({
      itemType: l.itemType,
      referenceId: l.referenceId,
      name: l.name.trim(),
      quantity: l.quantity,
      unitPrice: l.unitPrice,
    }));
    if (canDiscount && draftDiscount > 0) {
      items.push({
        itemType: "discount",
        referenceId: 0,
        name: "Скидка",
        quantity: 1,
        unitPrice: draftDiscount,
      });
    }
    setSubmitting(true);
    try {
      await onUpdateDraft(inv.id, {
        dueDate: draftDueDate,
        notes: draftNotes,
        items,
      });
      setEditingDraft(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SlideOverDrawer
      open={Boolean(detail)}
      onClose={onClose}
      title={`Счёт №${inv.id}`}
      widthClass="max-w-[580px]"
      subtitle={
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
          <StatusDot
            label={invoiceStatuses[inv.status] || inv.status}
            tone={resolveStatusTone(inv.status)}
          />
          <span className="text-[#868C98] tabular-nums">
            Оплачено {money(paidAmount)} из {money(inv.amount)}
          </span>
        </div>
      }
      headerActions={
        <>
          {canEditThisDraft && !editingDraft && (
            <button
              type="button"
              className={outlineBtn}
              onClick={startEditDraft}
            >
              <Pencil className="size-3.5" />
              Изменить
            </button>
          )}
          {canPayNow && (
            <button
              type="button"
              className={primaryBtn}
              onClick={() => {
                onClose();
                onStartPay({
                  id: inv.id,
                  branchId: inv.branchId,
                  branchName: inv.branchName || "",
                  clientId: inv.clientId || 0,
                  clientName: inv.clientName || "",
                  petName: inv.petName || "",
                  invoiceDate: inv.invoiceDate || "",
                  dueDate: inv.dueDate || null,
                  status: inv.status,
                  amount: inv.amount,
                  paidAmount,
                });
              }}
            >
              Принять оплату
            </button>
          )}
          <button
            type="button"
            className={outlineBtn}
            onClick={() => setPrintModalOpen(true)}
          >
            <Printer className="size-3.5" />
            Печать
          </button>
        </>
      }
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {canCancelInvoice &&
              paidAmount === 0 &&
              inv.status !== "cancelled" &&
              (!confirmCancel ? (
                <button
                  type="button"
                  className={dangerBtn}
                  onClick={() => setConfirmCancel(true)}
                >
                  Отменить счёт
                </button>
              ) : (
                <div className="flex items-center gap-1.5">
                  <span className="text-[12px] font-medium text-[#B42318]">
                    Отменить счёт?
                  </span>
                  <button
                    type="button"
                    className={dangerBtn}
                    disabled={submitting}
                    onClick={async () => {
                      setSubmitting(true);
                      try {
                        await onCancel(inv.id);
                      } finally {
                        setSubmitting(false);
                      }
                    }}
                  >
                    Да, отменить
                  </button>
                  <button
                    type="button"
                    className={outlineBtn}
                    onClick={() => setConfirmCancel(false)}
                  >
                    Нет
                  </button>
                </div>
              ))}
            {canRefund && refundableOps.length > 0 && !showRefundForm && (
              <button
                type="button"
                className={outlineBtn}
                onClick={() => setShowRefundForm(true)}
              >
                <RotateCcw className="size-3.5" />
                Оформить возврат
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canIssueInvoice && inv.status === "draft" && (
              <>
                {branchWarehouses.length > 0 && (
                  <BillingSelect
                    ariaLabel="Склад списания"
                    className="w-44"
                    value={issueWarehouseId}
                    onChange={setIssueWarehouseId}
                    options={branchWarehouses.map((w) => ({
                      value: w.id,
                      label: w.name,
                    }))}
                  />
                )}
                <button
                  type="button"
                  className={primaryBtn}
                  disabled={submitting}
                  onClick={async () => {
                    setSubmitting(true);
                    try {
                      await onIssue(inv.id, issueWarehouseId);
                    } finally {
                      setSubmitting(false);
                    }
                  }}
                >
                  Выставить счёт
                </button>
              </>
            )}
            <button type="button" className={outlineBtn} onClick={onClose}>
              Закрыть
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-5">
        <div className="grid gap-3 rounded-[10px] border border-[#E4E7EC] bg-[#FAFBFB] p-3.5 text-[13px] sm:grid-cols-2">
          <div>
            <span className="block text-[11.5px] text-[#868C98]">
              Клиент и питомец
            </span>
            <span className="font-medium text-[#111318]">
              {inv.clientName || "Клиент не указан"}
              {inv.petName ? ` · ${inv.petName}` : ""}
            </span>
          </div>
          <div>
            <span className="block text-[11.5px] text-[#868C98]">
              Филиал и врач
            </span>
            <span className="font-medium text-[#111318]">
              {inv.branchName || "Основной филиал"}
              {inv.doctorName ? ` · ${cleanPersonName(inv.doctorName)}` : ""}
            </span>
          </div>
          <div>
            <span className="block text-[11.5px] text-[#868C98]">
              Дата счёта
            </span>
            <span className="tabular-nums text-[#111318]">
              {inv.invoiceDate ? formatClinicDate(inv.invoiceDate) : "—"}
            </span>
          </div>
          <div>
            <span className="block text-[11.5px] text-[#868C98]">
              Срок оплаты
            </span>
            <span className="tabular-nums text-[#111318]">
              {inv.dueDate ? formatClinicDate(inv.dueDate) : "—"}
            </span>
          </div>
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="font-heading text-[13.5px] font-semibold text-[#111318]">
              Состав счёта
            </h3>
            {editingDraft && (
              <button
                type="button"
                onClick={() =>
                  setDraftLines((prev) => [
                    ...prev,
                    {
                      key: crypto.randomUUID(),
                      itemType: "service",
                      referenceId: activeServices[0]?.id || 0,
                      name: activeServices[0]?.name || "",
                      quantity: 1,
                      unitPrice: activeServices[0]
                        ? resolveBranchPrice(activeServices[0].id)
                        : 0,
                    },
                  ])
                }
                className="inline-flex cursor-pointer items-center gap-1 text-[12.5px] font-medium text-[#0F766E] hover:underline"
              >
                <Plus className="size-3.5" />
                Добавить услугу
              </button>
            )}
          </div>
          {editingDraft ? (
            <div className="space-y-3 rounded-[10px] border border-[#E4E7EC] bg-[#FAFBFB] p-3.5">
              <div className="space-y-2">
                {draftLines.map((line) => (
                  <div
                    key={line.key}
                    className="grid grid-cols-[minmax(0,1fr)_68px_90px_28px] items-center gap-2"
                  >
                    {line.itemType === "service" && activeServices.length > 0 ? (
                      <BillingSelect
                        ariaLabel="Услуга"
                        value={line.referenceId ? String(line.referenceId) : ""}
                        onChange={(v) => {
                          const svc = activeServices.find(
                            (s) => s.id === Number(v),
                          );
                          if (!svc) return;
                          setDraftLines((prev) =>
                            prev.map((item) =>
                              item.key === line.key
                                ? {
                                    ...item,
                                    referenceId: svc.id,
                                    name: svc.name,
                                    unitPrice: resolveBranchPrice(svc.id),
                                  }
                                : item,
                            ),
                          );
                        }}
                        placeholder="Выберите услугу"
                        options={activeServices.map((s) => ({
                          value: String(s.id),
                          label: `${s.name} — ${money(resolveBranchPrice(s.id))}`,
                        }))}
                      />
                    ) : (
                      <Input
                        className="h-[34px] bg-white"
                        value={line.name}
                        onChange={(e) =>
                          setDraftLines((prev) =>
                            prev.map((item) =>
                              item.key === line.key
                                ? { ...item, name: e.target.value }
                                : item,
                            ),
                          )
                        }
                      />
                    )}
                    <Input
                      type="number"
                      min={1}
                      className="h-[34px] bg-white text-right tabular-nums"
                      value={line.quantity}
                      onChange={(e) =>
                        setDraftLines((prev) =>
                          prev.map((item) =>
                            item.key === line.key
                              ? {
                                  ...item,
                                  quantity: Math.max(
                                    1,
                                    Number(e.target.value) || 1,
                                  ),
                                }
                              : item,
                          ),
                        )
                      }
                    />
                    <Money
                      className="text-right text-[13px] font-medium text-[#111318]"
                      value={line.unitPrice * line.quantity}
                    />
                    <button
                      type="button"
                      disabled={draftLines.length <= 1}
                      aria-label="Удалить позицию"
                      onClick={() =>
                        setDraftLines((prev) =>
                          prev.filter((item) => item.key !== line.key),
                        )
                      }
                      className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md text-[#868C98] hover:bg-[#EEF0F3] hover:text-[#B42318] disabled:cursor-not-allowed disabled:opacity-30"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                ))}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {canDiscount && (
                  <Field label="Скидка, ₽">
                    <Input
                      type="number"
                      min={0}
                      max={draftSubtotal}
                      className="h-[34px] bg-white tabular-nums"
                      value={draftDiscount}
                      onChange={(e) =>
                        setDraftDiscount(
                          Math.max(0, Number(e.target.value) || 0),
                        )
                      }
                    />
                  </Field>
                )}
                <Field label="Срок оплаты">
                  <Input
                    type="date"
                    className="h-[34px] bg-white tabular-nums"
                    value={draftDueDate}
                    onChange={(e) => setDraftDueDate(e.target.value)}
                  />
                </Field>
              </div>
              <Field label="Комментарий">
                <Textarea
                  rows={2}
                  className="bg-white"
                  value={draftNotes}
                  onChange={(e) => setDraftNotes(e.target.value)}
                />
              </Field>
              <div className="flex items-center justify-between border-t border-[#EEF0F3] pt-3">
                <div className="text-[13px] text-[#525866]">
                  Новый итог:{" "}
                  <Money
                    className="font-semibold text-[#111318]"
                    value={draftTotal}
                  />
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    className={outlineBtn}
                    onClick={() => setEditingDraft(false)}
                  >
                    Отмена
                  </button>
                  <button
                    type="button"
                    className={primaryBtn}
                    disabled={submitting || draftLines.length === 0}
                    onClick={() => void saveDraftEdits()}
                  >
                    Сохранить черновик
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="overflow-hidden rounded-[10px] border border-[#E4E7EC]">
            {detail.items.length > 0 ? (
              <table className="w-full border-collapse text-[13px]">
                <thead>
                  <tr className="border-b border-[#EEF0F3] bg-[#FAFBFB] text-left text-[11.5px] font-medium text-[#868C98]">
                    <th className="px-3 py-2 font-medium">Услуга / позиция</th>
                    <th className="px-3 py-2 text-right font-medium">Кол-во</th>
                    <th className="px-3 py-2 text-right font-medium">Цена</th>
                    <th className="px-3 py-2 text-right font-medium">Сумма</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF0F3]">
                  {detail.items.map((item) => (
                    <tr key={item.id}>
                      <td className="px-3 py-2 font-medium text-[#111318]">
                        {item.name}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-[#525866]">
                        {item.quantity}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-[#525866]">
                        {money(item.unitPrice)}
                      </td>
                      <td
                        className={cn(
                          "px-3 py-2 text-right font-medium tabular-nums",
                          item.total < 0 ? "text-[#0F766E]" : "text-[#111318]",
                        )}
                      >
                        <Money value={item.total} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="p-4 text-center text-[13px] text-[#868C98]">
                Позиции счёта не детализированы
              </p>
            )}
            <div className="grid grid-cols-3 divide-x divide-[#EEF0F3] border-t border-[#EEF0F3] bg-[#FAFBFB]">
              <div className="px-3 py-2.5">
                <span className="block text-[11px] text-[#868C98]">Итого</span>
                <Money
                  className="text-[14px] font-semibold text-[#111318]"
                  value={inv.amount}
                />
              </div>
              <div className="px-3 py-2.5">
                <span className="block text-[11px] text-[#868C98]">
                  Оплачено
                </span>
                <Money
                  className="text-[14px] font-semibold text-[#0F766E]"
                  value={paidAmount}
                />
              </div>
              <div className="px-3 py-2.5">
                <span className="block text-[11px] text-[#868C98]">
                  К оплате
                </span>
                <Money
                  className={cn(
                    "text-[14px] font-semibold",
                    remaining > 0 ? "text-[#B42318]" : "text-[#111318]",
                  )}
                  value={remaining}
                />
              </div>
            </div>
          </div>
          )}
        </div>

        {inv.notes && (
          <div className="rounded-[10px] border border-[#EEF0F3] bg-[#FAFBFB] px-3.5 py-2.5 text-[13px] text-[#525866]">
            <span className="mb-0.5 block text-[11.5px] font-medium text-[#868C98]">
              Комментарий
            </span>
            {inv.notes}
          </div>
        )}

        {detail.inventoryConsumption &&
          detail.inventoryConsumption.items.length > 0 && (
            <div className="rounded-[10px] border border-[#E4E7EC] p-3.5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="font-heading text-[13.5px] font-semibold text-[#111318]">
                    Себестоимость расходников
                  </h3>
                  <p className="text-[12px] text-[#868C98]">
                    Списано по опубликованным нормам расхода
                  </p>
                </div>
                <div className="flex gap-4 text-right text-[12px]">
                  <div>
                    <span className="block text-[#868C98]">Себестоимость</span>
                    <Money
                      className="font-medium text-[#111318]"
                      value={detail.inventoryConsumption.totalCost}
                    />
                  </div>
                  <div>
                    <span className="block text-[#868C98]">Маржа</span>
                    <Money
                      className="font-medium text-[#0F766E]"
                      value={detail.inventoryConsumption.totalMargin}
                    />
                  </div>
                </div>
              </div>
              <div className="mt-2.5 divide-y divide-[#EEF0F3] border-t border-[#EEF0F3] pt-2 text-[12.5px] text-[#525866]">
                {detail.inventoryConsumption.items.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between py-1.5"
                  >
                    <span>
                      {item.warehouseName} ·{" "}
                      {item.status === "posted" ? "проведено" : "отменено"}
                    </span>
                    <Money value={item.totalCost} />
                  </div>
                ))}
              </div>
            </div>
          )}

        <div>
          <h3 className="mb-2 font-heading text-[13.5px] font-semibold text-[#111318]">
            История операций
          </h3>
          <div className="divide-y divide-[#EEF0F3] rounded-[10px] border border-[#E4E7EC]">
            {detail.operations.map((op) => (
              <div
                key={op.id}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-[13px]"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <StatusDot
                      label={
                        operationLabels[op.operationType] || op.operationType
                      }
                      tone={resolveStatusTone(op.operationType)}
                    />
                    <span className="text-[12.5px] text-[#525866]">
                      {methodLabels[op.method] || "Другое"}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11.5px] text-[#868C98] tabular-nums">
                    {formatClinicDateTime(op.createdAt)}
                    {op.note ? ` · ${op.note}` : ""}
                  </div>
                </div>
                <Money
                  className={cn(
                    "font-semibold",
                    op.amount < 0 ? "text-[#B42318]" : "text-[#111318]",
                  )}
                  value={op.amount}
                />
              </div>
            ))}
            {!detail.operations.length && (
              <p className="px-3.5 py-5 text-center text-[13px] text-[#868C98]">
                Операций по счёту пока нет
              </p>
            )}
          </div>
        </div>

        {canRefund && showRefundForm && refundableOps.length > 0 && (
          <div className="space-y-3 rounded-[10px] border border-[#FECDCA] bg-[#FEF3F2]/50 p-3.5">
            <div className="flex items-center justify-between">
              <h3 className="font-heading text-[13.5px] font-semibold text-[#B42318]">
                Оформление возврата
              </h3>
              <button
                type="button"
                className="cursor-pointer text-[12px] text-[#525866] hover:text-[#111318]"
                onClick={() => setShowRefundForm(false)}
              >
                Скрыть
              </button>
            </div>
            <Field label="Исходная оплата">
              <BillingSelect
                ariaLabel="Исходная оплата"
                value={String(refund.paymentId || "")}
                onChange={(value) => {
                  const op = refundableOps.find(
                    (item) => item.paymentId === Number(value),
                  );
                  setRefund({
                    paymentId: Number(value),
                    amount: Number(op?.refundableAmount || 0),
                    note: refund.note,
                  });
                }}
                options={refundableOps.map((op) => ({
                  value: String(op.paymentId),
                  label: `${formatClinicDateTime(op.createdAt)} · ${methodLabels[op.method] || op.method} · доступно ${money(op.refundableAmount)}`,
                }))}
              />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Сумма возврата, ₽">
                <Input
                  type="number"
                  min={0.01}
                  max={
                    refundableOps.find((op) => op.paymentId === refund.paymentId)
                      ?.refundableAmount || undefined
                  }
                  step="0.01"
                  value={refund.amount}
                  onChange={(e) =>
                    setRefund({ ...refund, amount: Number(e.target.value) })
                  }
                />
              </Field>
              <Field label="Причина возврата">
                <Input
                  value={refund.note}
                  onChange={(e) =>
                    setRefund({ ...refund, note: e.target.value })
                  }
                  placeholder="Обязательно укажите причину"
                />
              </Field>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                className={dangerBtn}
                disabled={
                  submitting ||
                  !refund.paymentId ||
                  refund.amount <= 0 ||
                  (() => {
                    const selectedOp = refundableOps.find(
                      (op) => op.paymentId === refund.paymentId,
                    );
                    return Boolean(
                      selectedOp && refund.amount > selectedOp.refundableAmount,
                    );
                  })() ||
                  !refund.note.trim()
                }
                onClick={async () => {
                  setSubmitting(true);
                  try {
                    await onRefund(
                      inv.id,
                      inv.branchId,
                      refund.paymentId,
                      refund.amount,
                      refund.note.trim(),
                    );
                    setShowRefundForm(false);
                  } finally {
                    setSubmitting(false);
                  }
                }}
              >
                Подтвердить возврат
              </button>
            </div>
          </div>
        )}
      </div>
      <InvoicePrintModal
        invoiceId={printModalOpen ? inv.id : null}
        onClose={() => setPrintModalOpen(false)}
      />
    </SlideOverDrawer>
  );
}

interface DraftLine {
  key: string;
  serviceId: number;
  quantity: number;
}

export function InvoiceCreateDrawer({
  open,
  options,
  services,
  canDiscount,
  canIssueInvoice,
  onClose,
  onSubmit,
}: {
  open: boolean;
  options: Options;
  services: Service[];
  canDiscount: boolean;
  canIssueInvoice: boolean;
  onClose: () => void;
  onSubmit: (payload: {
    branchId: number;
    clientId: number;
    petId: number;
    doctorId: number;
    dueDate: string;
    notes: string;
    items: Array<{
      itemType: string;
      referenceId: number;
      name: string;
      quantity: number;
      unitPrice: number;
    }>;
    issueNow: boolean;
  }) => Promise<void>;
}) {
  const activeServices = useMemo(
    () => services.filter((s) => s.status === "active"),
    [services],
  );
  const [branchId, setBranchId] = useState(0);
  const [clientId, setClientId] = useState(0);
  const [petId, setPetId] = useState(0);
  const [doctorId, setDoctorId] = useState(0);
  const [dueDate, setDueDate] = useState("");
  const [discount, setDiscount] = useState(0);
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const wasOpenRef = useRef(false);

  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (!justOpened) return;
    setBranchId(options.branches[0]?.id || 0);
    setClientId(0);
    setPetId(0);
    setDoctorId(0);
    setDueDate("");
    setDiscount(0);
    setNotes("");
    setLines([
      {
        key: crypto.randomUUID(),
        serviceId: activeServices[0]?.id || 0,
        quantity: 1,
      },
    ]);
  }, [open, options.branches, activeServices]);

  const selectedClient = options.clients.find((c) => c.id === clientId);

  const resolvePrice = (serviceId: number) => {
    const svc = activeServices.find((s) => s.id === serviceId);
    if (!svc) return 0;
    const bp = svc.branchPrices.find((p) => p.branchId === branchId);
    return bp ? bp.price : svc.basePrice;
  };

  const subtotal = lines.reduce(
    (sum, line) => sum + resolvePrice(line.serviceId) * Math.max(0, line.quantity),
    0,
  );
  const effectiveDiscount = canDiscount ? Math.max(0, Math.min(discount, subtotal)) : 0;
  const total = Math.max(0, subtotal - effectiveDiscount);
  const validLines = lines.filter((l) => l.serviceId > 0 && l.quantity > 0);
  const canSubmit =
    branchId > 0 &&
    clientId > 0 &&
    validLines.length > 0 &&
    discount >= 0 &&
    (!canDiscount || discount <= subtotal) &&
    total >= 0;

  const handleCreate = async (issueNow: boolean) => {
    if (!canSubmit) return;
    const items = validLines.map((line) => {
      const svc = activeServices.find((s) => s.id === line.serviceId)!;
      return {
        itemType: "service",
        referenceId: svc.id,
        name: svc.name,
        quantity: line.quantity,
        unitPrice: resolvePrice(svc.id),
      };
    });
    if (canDiscount && effectiveDiscount > 0) {
      items.push({
        itemType: "discount",
        referenceId: 0,
        name: "Скидка",
        quantity: 1,
        unitPrice: effectiveDiscount,
      });
    }
    setSubmitting(true);
    try {
      await onSubmit({
        branchId,
        clientId,
        petId,
        doctorId,
        dueDate,
        notes,
        items,
        issueNow,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SlideOverDrawer
      open={open}
      onClose={onClose}
      title="Новый счёт"
      widthClass="max-w-[560px]"
      footer={
        <>
          <button type="button" className={outlineBtn} onClick={onClose}>
            Отмена
          </button>
          <button
            type="button"
            className={outlineBtn}
            disabled={!canSubmit || submitting}
            onClick={() => void handleCreate(false)}
          >
            Сохранить черновик
          </button>
          {canIssueInvoice && (
            <button
              type="button"
              className={primaryBtn}
              disabled={!canSubmit || submitting}
              onClick={() => void handleCreate(true)}
            >
              Создать и выставить
            </button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Филиал">
            <BillingSelect
              ariaLabel="Филиал"
              value={branchId ? String(branchId) : ""}
              onChange={(v) => setBranchId(Number(v))}
              placeholder="Выберите филиал"
              options={options.branches.map((b) => ({
                value: String(b.id),
                label: b.name,
              }))}
            />
          </Field>
          <Field label="Врач (необязательно)">
            <BillingSelect
              ariaLabel="Врач"
              value={doctorId ? String(doctorId) : ""}
              onChange={(v) => setDoctorId(Number(v))}
              placeholder="Не указан"
              options={options.doctors.map((d) => ({
                value: String(d.id),
                label: cleanPersonName(d.name),
              }))}
            />
          </Field>
          <Field label="Клиент">
            <BillingSelect
              ariaLabel="Клиент"
              value={clientId ? String(clientId) : ""}
              onChange={(v) => {
                const nextClient = Number(v);
                setClientId(nextClient);
                const found = options.clients.find((c) => c.id === nextClient);
                setPetId(found?.pets.length === 1 ? found.pets[0].id : 0);
              }}
              placeholder="Выберите клиента"
              options={options.clients.map((c) => ({
                value: String(c.id),
                label: c.fullName,
              }))}
            />
          </Field>
          <Field label="Питомец">
            <BillingSelect
              ariaLabel="Питомец"
              value={petId ? String(petId) : ""}
              disabled={!selectedClient || selectedClient.pets.length === 0}
              onChange={(v) => setPetId(Number(v))}
              placeholder={
                selectedClient ? "Без привязки к питомцу" : "Сначала выберите клиента"
              }
              options={(selectedClient?.pets || []).map((p) => ({
                value: String(p.id),
                label: p.alias,
              }))}
            />
          </Field>
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[12.5px] font-medium text-[#525866]">
              Позиции счёта
            </span>
            <button
              type="button"
              onClick={() =>
                setLines((prev) => [
                  ...prev,
                  {
                    key: crypto.randomUUID(),
                    serviceId: activeServices[0]?.id || 0,
                    quantity: 1,
                  },
                ])
              }
              className="inline-flex cursor-pointer items-center gap-1 text-[12.5px] font-medium text-[#0F766E] hover:underline"
            >
              <Plus className="size-3.5" />
              Добавить услугу
            </button>
          </div>
          <div className="space-y-2 rounded-[10px] border border-[#E4E7EC] bg-[#FAFBFB] p-3">
            {lines.map((line) => {
              const unitPrice = resolvePrice(line.serviceId);
              return (
                <div
                  key={line.key}
                  className="grid grid-cols-[minmax(0,1fr)_72px_92px_28px] items-center gap-2"
                >
                  <BillingSelect
                    ariaLabel="Услуга"
                    value={line.serviceId ? String(line.serviceId) : ""}
                    onChange={(v) =>
                      setLines((prev) =>
                        prev.map((item) =>
                          item.key === line.key
                            ? { ...item, serviceId: Number(v) }
                            : item,
                        ),
                      )
                    }
                    placeholder="Выберите услугу"
                    options={activeServices.map((s) => ({
                      value: String(s.id),
                      label: `${s.name} — ${money(resolvePrice(s.id))}`,
                    }))}
                  />
                  <Input
                    type="number"
                    min={1}
                    className="h-[34px] bg-white text-right tabular-nums"
                    value={line.quantity}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((item) =>
                          item.key === line.key
                            ? { ...item, quantity: Math.max(1, Number(e.target.value) || 1) }
                            : item,
                        ),
                      )
                    }
                  />
                  <Money
                    className="text-right text-[13px] font-medium text-[#111318]"
                    value={unitPrice * line.quantity}
                  />
                  <button
                    type="button"
                    disabled={lines.length <= 1}
                    aria-label="Удалить позицию"
                    onClick={() =>
                      setLines((prev) => prev.filter((item) => item.key !== line.key))
                    }
                    className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md text-[#868C98] hover:bg-[#EEF0F3] hover:text-[#B42318] disabled:cursor-not-allowed disabled:opacity-30"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {canDiscount && (
            <Field label="Скидка, ₽">
              <Input
                type="number"
                min={0}
                max={subtotal}
                className="h-[34px] tabular-nums"
                value={discount}
                onChange={(e) => setDiscount(Math.max(0, Number(e.target.value) || 0))}
              />
            </Field>
          )}
          <Field label="Срок оплаты (необязательно)">
            <Input
              type="date"
              className="h-[34px] tabular-nums"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
          </Field>
        </div>

        <Field label="Комментарий">
          <Textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Например, назначение или особые условия расчёта"
          />
        </Field>

        <div className="flex items-center justify-between rounded-[10px] border border-[#E4E7EC] bg-[#FAFBFB] px-4 py-3">
          <span className="text-[13px] font-medium text-[#525866]">
            Итого к оплате
          </span>
          <Money
            className="font-heading text-[20px] font-semibold text-[#111318]"
            value={total}
          />
        </div>
      </div>
    </SlideOverDrawer>
  );
}

export function PaymentDrawer({
  invoice,
  advances,
  openShiftForBranch,
  onClose,
  onPay,
}: {
  invoice: Invoice | null;
  advances: AdvanceRow[];
  openShiftForBranch: (branchId: number) => Shift | undefined;
  onClose: () => void;
  onPay: (
    invoice: Invoice,
    amount: number,
    method: string,
    note: string,
  ) => Promise<void>;
}) {
  const [amount, setAmount] = useState(0);
  const [method, setMethod] = useState("card");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const remaining = invoice
    ? Math.max(0, Number(invoice.amount || 0) - Number(invoice.paidAmount || 0))
    : 0;

  useEffect(() => {
    if (!invoice) return;
    setAmount(Math.max(0, Number(invoice.amount || 0) - Number(invoice.paidAmount || 0)));
    setMethod("card");
    setNote("");
  }, [invoice]);

  if (!invoice) return null;

  const shift = openShiftForBranch(invoice.branchId);
  const clientAdvance = advances.find((a) => a.clientId === invoice.clientId);
  const missingCashShift = method === "cash" && !shift;
  const insufficientAdvance =
    method === "advance" && amount > Number(clientAdvance?.balance || 0);

  return (
    <SlideOverDrawer
      open={Boolean(invoice)}
      onClose={onClose}
      title={`Оплата счёта №${invoice.id}`}
      subtitle={`${invoice.clientName}${invoice.petName ? ` · ${invoice.petName}` : ""}`}
      widthClass="max-w-[440px]"
      footer={
        <>
          <button type="button" className={outlineBtn} onClick={onClose}>
            Отмена
          </button>
          <button
            type="button"
            className={primaryBtn}
            disabled={
              submitting ||
              amount <= 0 ||
              amount > remaining + 0.001 ||
              missingCashShift ||
              insufficientAdvance
            }
            onClick={async () => {
              setSubmitting(true);
              try {
                await onPay(invoice, amount, method, note);
              } finally {
                setSubmitting(false);
              }
            }}
          >
            Провести оплату
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 rounded-[10px] border border-[#E4E7EC] bg-[#FAFBFB] p-3.5 text-[13px]">
          <div>
            <span className="block text-[11.5px] text-[#868C98]">
              Сумма счёта
            </span>
            <Money className="font-semibold text-[#111318]" value={invoice.amount} />
          </div>
          <div>
            <span className="block text-[11.5px] text-[#868C98]">
              Остаток к оплате
            </span>
            <Money className="font-semibold text-[#B42318]" value={remaining} />
          </div>
        </div>

        <Field label="Сумма оплаты, ₽">
          <div className="flex gap-2">
            <Input
              type="number"
              min={0.01}
              max={remaining}
              step="0.01"
              className="h-[34px] tabular-nums"
              value={amount}
              onChange={(e) => setAmount(Number(e.target.value))}
            />
            {amount !== remaining && (
              <button
                type="button"
                className={outlineBtn}
                onClick={() => setAmount(remaining)}
              >
                Полностью
              </button>
            )}
          </div>
        </Field>

        <Field label="Способ оплаты">
          <BillingSelect
            ariaLabel="Способ оплаты"
            value={method}
            onChange={setMethod}
            options={Object.entries(methodLabels).map(([value, label]) => ({
              value,
              label,
            }))}
          />
        </Field>

        {missingCashShift && (
          <div className="flex items-start gap-2 rounded-[10px] border border-[#FECDCA] bg-[#FEF3F2] p-3 text-[12.5px] text-[#B42318]">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <span>
              Для наличной оплаты сначала откройте кассовую смену в филиале «
              {invoice.branchName}» во вкладке «Касса».
            </span>
          </div>
        )}

        {method === "advance" && (
          <div
            className={cn(
              "rounded-[10px] border p-3 text-[12.5px]",
              insufficientAdvance
                ? "border-[#FECDCA] bg-[#FEF3F2] text-[#B42318]"
                : "border-[#E4E7EC] bg-[#FAFBFB] text-[#525866]",
            )}
          >
            Доступный аванс клиента:{" "}
            <Money
              className="font-semibold text-[#111318]"
              value={clientAdvance?.balance || 0}
            />
          </div>
        )}

        <Field label="Комментарий (необязательно)">
          <Input
            className="h-[34px]"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Номер чека терминала или примечание"
          />
        </Field>
      </div>
    </SlideOverDrawer>
  );
}

export function AdvanceDrawer({
  open,
  options,
  openShiftForBranch,
  onClose,
  onSubmit,
}: {
  open: boolean;
  options: Options;
  openShiftForBranch: (branchId: number) => Shift | undefined;
  onClose: () => void;
  onSubmit: (payload: {
    clientId: number;
    branchId: number;
    amount: number;
    method: string;
    note: string;
  }) => Promise<void>;
}) {
  const [clientId, setClientId] = useState(0);
  const [branchId, setBranchId] = useState(0);
  const [amount, setAmount] = useState(0);
  const [method, setMethod] = useState("card");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setClientId(options.clients[0]?.id || 0);
    setBranchId(options.branches[0]?.id || 0);
    setAmount(0);
    setMethod("card");
    setNote("");
  }, [open, options.branches, options.clients]);

  const missingCashShift = method === "cash" && !openShiftForBranch(branchId);

  return (
    <SlideOverDrawer
      open={open}
      onClose={onClose}
      title="Принять аванс"
      widthClass="max-w-[440px]"
      footer={
        <>
          <button type="button" className={outlineBtn} onClick={onClose}>
            Отмена
          </button>
          <button
            type="button"
            className={primaryBtn}
            disabled={
              submitting || !clientId || !branchId || amount <= 0 || missingCashShift
            }
            onClick={async () => {
              setSubmitting(true);
              try {
                await onSubmit({ clientId, branchId, amount, method, note });
              } finally {
                setSubmitting(false);
              }
            }}
          >
            Принять и сформировать чек
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Клиент">
          <BillingSelect
            ariaLabel="Клиент"
            value={clientId ? String(clientId) : ""}
            onChange={(v) => setClientId(Number(v))}
            placeholder="Выберите клиента"
            options={options.clients.map((c) => ({
              value: String(c.id),
              label: c.fullName,
            }))}
          />
        </Field>
        <Field label="Филиал">
          <BillingSelect
            ariaLabel="Филиал"
            value={branchId ? String(branchId) : ""}
            onChange={(v) => setBranchId(Number(v))}
            placeholder="Выберите филиал"
            options={options.branches.map((b) => ({
              value: String(b.id),
              label: b.name,
            }))}
          />
        </Field>
        <Field label="Сумма аванса, ₽">
          <Input
            type="number"
            min={0.01}
            step="0.01"
            className="h-[34px] tabular-nums"
            value={amount}
            onChange={(e) => setAmount(Number(e.target.value))}
          />
        </Field>
        <Field label="Способ оплаты">
          <BillingSelect
            ariaLabel="Способ оплаты"
            value={method}
            onChange={setMethod}
            options={["cash", "card", "sbp", "bank", "other"].map((m) => ({
              value: m,
              label: methodLabels[m],
            }))}
          />
        </Field>
        {missingCashShift && (
          <div className="flex items-start gap-2 rounded-[10px] border border-[#FECDCA] bg-[#FEF3F2] p-3 text-[12.5px] text-[#B42318]">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <span>Для наличного аванса откройте кассовую смену этого филиала.</span>
          </div>
        )}
        <Field label="Комментарий">
          <Textarea
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Например, депозит на стационар"
          />
        </Field>
      </div>
    </SlideOverDrawer>
  );
}

export function ServiceDrawer({
  open,
  editing,
  options,
  canEditServicePrices,
  canArchiveService,
  onClose,
  onSave,
  onArchive,
  onRestore,
}: {
  open: boolean;
  editing: Service | null;
  options: Options;
  canEditServicePrices: boolean;
  canArchiveService: boolean;
  onClose: () => void;
  onSave: (
    editingId: number | null,
    payload: {
      name: string;
      group: string;
      basePrice: number;
      durationMinutes: number;
      specialization: string;
      allowedDoctorIds: number[];
      requiredResourceIds: number[];
      appointmentReasonIds: number[];
      branchPrices: Array<{ branchId: number; price: number }>;
    },
  ) => Promise<void>;
  onArchive: (id: number) => Promise<void>;
  onRestore: (id: number) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [group, setGroup] = useState("");
  const [basePrice, setBasePrice] = useState(0);
  const [durationMinutes, setDurationMinutes] = useState(30);
  const [specialization, setSpecialization] = useState("");
  const [allowedDoctorIds, setAllowedDoctorIds] = useState<number[]>([]);
  const [requiredResourceIds, setRequiredResourceIds] = useState<number[]>([]);
  const [appointmentReasonIds, setAppointmentReasonIds] = useState<number[]>([]);
  const [branchOverrides, setBranchOverrides] = useState<Record<number, string>>({});
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setConfirmArchive(false);
    if (editing) {
      setName(editing.name);
      setGroup(editing.group);
      setBasePrice(editing.basePrice);
      setDurationMinutes(editing.durationMinutes);
      setSpecialization(editing.specialization);
      setAllowedDoctorIds(editing.allowedDoctorIds);
      setRequiredResourceIds(editing.requiredResourceIds);
      setAppointmentReasonIds(editing.appointmentReasonIds);
      const map: Record<number, string> = {};
      for (const bp of editing.branchPrices) {
        map[bp.branchId] = String(bp.price);
      }
      setBranchOverrides(map);
    } else {
      setName("");
      setGroup("");
      setBasePrice(0);
      setDurationMinutes(30);
      setSpecialization("");
      setAllowedDoctorIds([]);
      setRequiredResourceIds([]);
      setAppointmentReasonIds([]);
      setBranchOverrides({});
    }
  }, [open, editing]);

  const handleSave = async () => {
    if (!name.trim()) return;
    const branchPrices = options.branches
      .filter((b) => branchOverrides[b.id] !== undefined && branchOverrides[b.id].trim() !== "")
      .map((b) => ({ branchId: b.id, price: Number(branchOverrides[b.id]) }))
      .filter((bp) => Number.isFinite(bp.price) && bp.price >= 0);

    setSubmitting(true);
    try {
      await onSave(editing?.id || null, {
        name: name.trim(),
        group: group.trim(),
        basePrice,
        durationMinutes,
        specialization: specialization.trim(),
        allowedDoctorIds,
        requiredResourceIds,
        appointmentReasonIds,
        branchPrices,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SlideOverDrawer
      open={open}
      onClose={onClose}
      title={editing ? "Редактировать услугу" : "Новая услуга"}
      widthClass="max-w-[540px]"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div>
            {editing &&
              canArchiveService &&
              (editing.status === "active" ? (
                !confirmArchive ? (
                  <button
                    type="button"
                    className={dangerBtn}
                    onClick={() => setConfirmArchive(true)}
                  >
                    <Archive className="size-3.5" />В архив
                  </button>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <span className="text-[12px] font-medium text-[#B42318]">
                      Архивировать?
                    </span>
                    <button
                      type="button"
                      className={dangerBtn}
                      disabled={submitting}
                      onClick={async () => {
                        setSubmitting(true);
                        try {
                          await onArchive(editing.id);
                        } finally {
                          setSubmitting(false);
                        }
                      }}
                    >
                      Да
                    </button>
                    <button
                      type="button"
                      className={outlineBtn}
                      onClick={() => setConfirmArchive(false)}
                    >
                      Нет
                    </button>
                  </div>
                )
              ) : (
                <button
                  type="button"
                  className={outlineBtn}
                  disabled={submitting}
                  onClick={async () => {
                    setSubmitting(true);
                    try {
                      await onRestore(editing.id);
                    } finally {
                      setSubmitting(false);
                    }
                  }}
                >
                  Восстановить из архива
                </button>
              ))}
          </div>
          <div className="flex items-center gap-2">
            <button type="button" className={outlineBtn} onClick={onClose}>
              Отмена
            </button>
            <button
              type="button"
              className={primaryBtn}
              disabled={!name.trim() || submitting}
              onClick={() => void handleSave()}
            >
              Сохранить
            </button>
          </div>
        </div>
      }
    >
      <div className="grid gap-3.5 sm:grid-cols-2">
        <Field label="Название услуги">
          <Input
            className="h-[34px]"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Например, Первичный приём терапевта"
          />
        </Field>
        <Field label="Группа">
          <Input
            className="h-[34px]"
            value={group}
            onChange={(e) => setGroup(e.target.value)}
            placeholder="Терапия, Диагностика, Хирургия"
          />
        </Field>
        {canEditServicePrices && (
          <Field label="Базовая цена, ₽">
            <Input
              type="number"
              min={0}
              className="h-[34px] tabular-nums"
              value={basePrice}
              onChange={(e) => setBasePrice(Number(e.target.value))}
            />
          </Field>
        )}
        <Field label="Длительность, мин">
          <Input
            type="number"
            min={5}
            max={480}
            className="h-[34px] tabular-nums"
            value={durationMinutes}
            onChange={(e) => setDurationMinutes(Number(e.target.value))}
          />
        </Field>
        <Field label="Специализация" className="sm:col-span-2">
          <Input
            className="h-[34px]"
            value={specialization}
            onChange={(e) => setSpecialization(e.target.value)}
            placeholder="Например, Терапевт"
          />
        </Field>

        {canEditServicePrices && options.branches.length > 0 && (
          <div className="space-y-2.5 rounded-[10px] border border-[#E4E7EC] bg-[#FAFBFB] p-3.5 sm:col-span-2">
            <div>
              <div className="text-[12.5px] font-medium text-[#111318]">
                Индивидуальные цены по филиалам
              </div>
              <p className="text-[11.5px] text-[#868C98]">
                Оставьте пустым, чтобы использовать базовую цену ({money(basePrice)})
              </p>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {options.branches.map((branch) => (
                <Field key={branch.id} label={branch.name}>
                  <Input
                    type="number"
                    min={0}
                    className="h-[34px] bg-white tabular-nums"
                    placeholder={String(basePrice)}
                    value={branchOverrides[branch.id] ?? ""}
                    onChange={(e) =>
                      setBranchOverrides((prev) => ({
                        ...prev,
                        [branch.id]: e.target.value,
                      }))
                    }
                  />
                </Field>
              ))}
            </div>
          </div>
        )}

        <Field label="Допустимые врачи" className="sm:col-span-2">
          <ToggleList
            items={options.doctors}
            selected={allowedDoctorIds}
            set={setAllowedDoctorIds}
          />
        </Field>
        <Field label="Необходимые ресурсы" className="sm:col-span-2">
          <ToggleList
            items={options.resources}
            selected={requiredResourceIds}
            set={setRequiredResourceIds}
          />
        </Field>
        <Field label="Причины приёма" className="sm:col-span-2">
          <ToggleList
            items={options.reasons}
            selected={appointmentReasonIds}
            set={setAppointmentReasonIds}
          />
        </Field>
      </div>
    </SlideOverDrawer>
  );
}

export function OpenShiftDrawer({
  branch,
  onClose,
  onConfirm,
}: {
  branch: Branch | null;
  onClose: () => void;
  onConfirm: (branchId: number, openingBalance: number) => Promise<void>;
}) {
  const [openingBalance, setOpeningBalance] = useState(0);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (branch) setOpeningBalance(0);
  }, [branch]);

  if (!branch) return null;

  return (
    <SlideOverDrawer
      open={Boolean(branch)}
      onClose={onClose}
      title="Открытие кассовой смены"
      subtitle={branch.name}
      widthClass="max-w-[420px]"
      footer={
        <>
          <button type="button" className={outlineBtn} onClick={onClose}>
            Отмена
          </button>
          <button
            type="button"
            className={primaryBtn}
            disabled={submitting || openingBalance < 0}
            onClick={async () => {
              setSubmitting(true);
              try {
                await onConfirm(branch.id, openingBalance);
              } finally {
                setSubmitting(false);
              }
            }}
          >
            Открыть смену
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <Field
          label="Начальный остаток наличных в кассе, ₽"
          hint="Сумма разменных наличных на момент начала смены"
        >
          <Input
            type="number"
            min={0}
            step="0.01"
            className="h-[34px] tabular-nums"
            value={openingBalance}
            onChange={(e) => setOpeningBalance(Math.max(0, Number(e.target.value) || 0))}
          />
        </Field>
      </div>
    </SlideOverDrawer>
  );
}

export function CloseShiftDrawer({
  shift,
  canResolveDifference,
  onClose,
  onConfirm,
}: {
  shift: Shift | null;
  canResolveDifference: boolean;
  onClose: () => void;
  onConfirm: (
    shiftId: number,
    closingBalance: number,
    differenceNote: string,
  ) => Promise<void>;
}) {
  const [closingBalance, setClosingBalance] = useState(0);
  const [differenceNote, setDifferenceNote] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!shift) return;
    setClosingBalance(shift.expectedBalance);
    setDifferenceNote("");
  }, [shift]);

  if (!shift) return null;

  const diff = Math.round((closingBalance - shift.expectedBalance) * 100) / 100;

  return (
    <SlideOverDrawer
      open={Boolean(shift)}
      onClose={onClose}
      title={`Закрытие смены №${shift.id}`}
      subtitle={shift.branchName}
      widthClass="max-w-[440px]"
      footer={
        <>
          <button type="button" className={outlineBtn} onClick={onClose}>
            Отмена
          </button>
          <button
            type="button"
            className={primaryBtn}
            disabled={
              submitting ||
              (diff !== 0 && (!canResolveDifference || !differenceNote.trim()))
            }
            onClick={async () => {
              setSubmitting(true);
              try {
                await onConfirm(shift.id, closingBalance, differenceNote);
              } finally {
                setSubmitting(false);
              }
            }}
          >
            Закрыть смену
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 rounded-[10px] border border-[#E4E7EC] bg-[#FAFBFB] p-3.5 text-[13px]">
          <div>
            <span className="block text-[11.5px] text-[#868C98]">
              Ожидаемый остаток
            </span>
            <Money
              className="text-[15px] font-semibold text-[#111318]"
              value={shift.expectedBalance}
            />
          </div>
          <div>
            <span className="block text-[11.5px] text-[#868C98]">
              Расхождение
            </span>
            <Money
              className={cn(
                "text-[15px] font-semibold",
                diff !== 0 ? "text-[#B42318]" : "text-[#0F766E]",
              )}
              value={diff}
            />
          </div>
        </div>
        <Field label="Фактический остаток наличных, ₽">
          <Input
            type="number"
            step="0.01"
            className="h-[34px] tabular-nums"
            value={closingBalance}
            onChange={(e) => setClosingBalance(Number(e.target.value))}
          />
        </Field>
        {diff !== 0 && (
          <Field label="Причина расхождения">
            <Textarea
              rows={3}
              value={differenceNote}
              onChange={(e) => setDifferenceNote(e.target.value)}
              placeholder="Обязательный комментарий для сверки кассы"
            />
            {!canResolveDifference && (
              <p className="mt-1.5 text-[12px] text-[#B42318]">
                Недостаточно прав для закрытия смены с расхождением.
              </p>
            )}
          </Field>
        )}
      </div>
    </SlideOverDrawer>
  );
}

export function ShiftDetailDrawer({
  shift,
  operations,
  reconciliation,
  canDeposit,
  canWithdraw,
  onClose,
  onAdjust,
}: {
  shift: Shift | null;
  operations: ShiftOperation[];
  reconciliation: ShiftReconciliation | null;
  canDeposit: boolean;
  canWithdraw: boolean;
  onClose: () => void;
  onAdjust: (
    shiftId: number,
    type: "deposit" | "withdraw",
    amount: number,
    note: string,
  ) => Promise<void>;
}) {
  const [adjType, setAdjType] = useState<"deposit" | "withdraw">("deposit");
  const [adjAmount, setAdjAmount] = useState(0);
  const [adjNote, setAdjNote] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!shift) return;
    setAdjType(canDeposit ? "deposit" : "withdraw");
    setAdjAmount(0);
    setAdjNote("");
  }, [shift, canDeposit]);

  if (!shift) return null;

  return (
    <SlideOverDrawer
      open={Boolean(shift)}
      onClose={onClose}
      title={`Кассовая смена №${shift.id}`}
      subtitle={
        <>
          <StatusDot
            label={shift.status === "open" ? "Открыта" : "Закрыта"}
            tone={shift.status === "open" ? "positive" : "neutral"}
          />
          <span className="text-[#868C98]">·</span>
          <span>{shift.branchName}</span>
        </>
      }
      widthClass="max-w-[540px]"
      footer={
        <button type="button" className={outlineBtn} onClick={onClose}>
          Закрыть
        </button>
      }
    >
      <div className="space-y-5">
        <div className="grid grid-cols-3 divide-x divide-[#EEF0F3] rounded-[10px] border border-[#E4E7EC] bg-[#FAFBFB]">
          <div className="px-3.5 py-3">
            <span className="block text-[11.5px] text-[#868C98]">
              Начальный остаток
            </span>
            <Money
              className="mt-0.5 text-[15px] font-semibold text-[#111318]"
              value={shift.openingBalance}
            />
          </div>
          <div className="px-3.5 py-3">
            <span className="block text-[11.5px] text-[#868C98]">
              Наличные операции
            </span>
            <Money
              className="mt-0.5 text-[15px] font-semibold text-[#111318]"
              value={shift.operationsTotal}
            />
          </div>
          <div className="px-3.5 py-3">
            <span className="block text-[11.5px] text-[#868C98]">
              Ожидаемый остаток
            </span>
            <Money
              className="mt-0.5 text-[15px] font-semibold text-[#0F766E]"
              value={shift.expectedBalance}
            />
          </div>
        </div>

        {reconciliation && reconciliation.methods.length > 0 && (
          <div>
            <h3 className="mb-2 font-heading text-[13.5px] font-semibold text-[#111318]">
              Итоги по способам оплаты
            </h3>
            <div className="divide-y divide-[#EEF0F3] rounded-[10px] border border-[#E4E7EC]">
              {reconciliation.methods.map((m) => (
                <div
                  key={m.method}
                  className="flex items-center justify-between px-3.5 py-2 text-[13px]"
                >
                  <span className="text-[#525866]">
                    {methodLabels[m.method] || m.method}
                  </span>
                  <Money className="font-medium text-[#111318]" value={m.amount} />
                </div>
              ))}
            </div>
          </div>
        )}

        <div>
          <h3 className="mb-2 font-heading text-[13.5px] font-semibold text-[#111318]">
            Операции смены
          </h3>
          <div className="divide-y divide-[#EEF0F3] rounded-[10px] border border-[#E4E7EC]">
            {operations.map((op) => (
              <div
                key={op.id}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-[13px]"
              >
                <div className="min-w-0">
                  <div className="font-medium text-[#111318]">
                    {operationLabels[op.operationType] || op.operationType}
                    {" · "}
                    {op.invoiceId
                      ? `Счёт №${op.invoiceId}`
                      : op.operationType === "adjustment"
                        ? op.amount >= 0
                          ? "Внесение в кассу"
                          : "Изъятие из кассы"
                        : "Авансовый счёт"}
                    {" · "}
                    {methodLabels[op.method] || op.method}
                  </div>
                  <div className="text-[11.5px] text-[#868C98] tabular-nums">
                    {formatClinicDateTime(op.createdAt)}
                    {op.note ? ` · ${op.note}` : ""}
                  </div>
                </div>
                <Money
                  className={cn(
                    "font-semibold",
                    op.amount < 0 ? "text-[#B42318]" : "text-[#111318]",
                  )}
                  value={op.amount}
                />
              </div>
            ))}
            {!operations.length && (
              <div className="p-6 text-center text-[13px] text-[#868C98]">
                Операций в смене нет
              </div>
            )}
          </div>
        </div>

        <div className="text-[12px] text-[#868C98]">
          Открыл: {cleanPersonName(shift.openedBy) || "—"} (
          {formatClinicDateTime(shift.openedAt)})
          {shift.closedAt
            ? ` · Закрыл: ${cleanPersonName(shift.closedBy) || "—"} (${formatClinicDateTime(shift.closedAt)})`
            : ""}
        </div>

        {shift.status === "open" && (canDeposit || canWithdraw) && (
          <div className="space-y-3 rounded-[10px] border border-[#E4E7EC] bg-[#FAFBFB] p-3.5">
            <h3 className="font-heading text-[13.5px] font-semibold text-[#111318]">
              Внесение / изъятие наличных
            </h3>
            <div className="grid gap-2.5 sm:grid-cols-3">
              <BillingSelect
                ariaLabel="Тип кассовой операции"
                value={adjType}
                onChange={(v) => setAdjType(v as "deposit" | "withdraw")}
                options={[
                  ...(canDeposit ? [{ value: "deposit", label: "Внесение" }] : []),
                  ...(canWithdraw ? [{ value: "withdraw", label: "Изъятие" }] : []),
                ]}
              />
              <Input
                type="number"
                min={0.01}
                step="0.01"
                className="h-[34px] bg-white tabular-nums"
                value={adjAmount}
                onChange={(e) => setAdjAmount(Number(e.target.value))}
                placeholder="Сумма, ₽"
              />
              <Input
                className="h-[34px] bg-white"
                value={adjNote}
                onChange={(e) => setAdjNote(e.target.value)}
                placeholder="Основание"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                className={outlineBtn}
                disabled={submitting || adjAmount <= 0 || !adjNote.trim()}
                onClick={async () => {
                  setSubmitting(true);
                  try {
                    await onAdjust(shift.id, adjType, adjAmount, adjNote.trim());
                    setAdjAmount(0);
                    setAdjNote("");
                  } finally {
                    setSubmitting(false);
                  }
                }}
              >
                Провести операцию
              </button>
            </div>
          </div>
        )}
      </div>
    </SlideOverDrawer>
  );
}


export function AdvanceRefundDrawer({
  advance,
  openShiftForBranch,
  onClose,
  onConfirm,
}: {
  advance: AdvanceRow | null;
  openShiftForBranch: (branchId: number) => Shift | undefined;
  onClose: () => void;
  onConfirm: (payload: {
    entryId: string;
    branchId: number;
    method: string;
    amount: number;
    reason: string;
  }) => Promise<void>;
}) {
  const entries = advance?.entries || [];
  const [entryId, setEntryId] = useState("");
  const [amount, setAmount] = useState(0);
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!advance) return;
    setEntryId(advance.entries?.[0]?.id || "");
    setAmount(Math.max(0, Number(advance.balance || 0)));
    setReason("");
  }, [advance]);

  if (!advance) return null;

  const selectedEntry = entries.find((e) => e.id === entryId) || entries[0];
  const maxAmount = Math.max(0, Number(advance.balance || 0));
  const missingCashShift =
    selectedEntry?.method === "cash" &&
    !openShiftForBranch(selectedEntry.branchId);

  return (
    <SlideOverDrawer
      open={Boolean(advance)}
      onClose={onClose}
      title="Возврат аванса"
      subtitle={advance.clientName}
      widthClass="max-w-[440px]"
      footer={
        <>
          <button type="button" className={outlineBtn} onClick={onClose}>
            Отмена
          </button>
          <button
            type="button"
            className={dangerBtn}
            disabled={
              submitting ||
              !selectedEntry ||
              amount <= 0 ||
              amount > maxAmount + 0.001 ||
              !reason.trim() ||
              missingCashShift
            }
            onClick={async () => {
              if (!selectedEntry) return;
              setSubmitting(true);
              try {
                await onConfirm({
                  entryId: selectedEntry.id,
                  branchId: selectedEntry.branchId,
                  method: selectedEntry.method,
                  amount,
                  reason: reason.trim(),
                });
              } finally {
                setSubmitting(false);
              }
            }}
          >
            Вернуть аванс
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="rounded-[10px] border border-[#E4E7EC] bg-[#FAFBFB] p-3.5 text-[13px]">
          <span className="block text-[11.5px] text-[#868C98]">
            Доступный остаток аванса
          </span>
          <Money
            className="mt-0.5 text-[16px] font-semibold text-[#0F766E]"
            value={maxAmount}
          />
        </div>

        <Field label="Исходное поступление аванса">
          <BillingSelect
            ariaLabel="Исходное поступление аванса"
            value={entryId}
            onChange={setEntryId}
            options={entries.map((e) => ({
              value: e.id,
              label: `${formatClinicDate(e.createdAt)} · ${e.branchName} · ${methodLabels[e.method] || e.method} (${money(e.amount)})`,
            }))}
          />
        </Field>

        <Field label="Сумма возврата, ₽">
          <Input
            type="number"
            min={0.01}
            max={maxAmount}
            step="0.01"
            className="h-[34px] tabular-nums"
            value={amount}
            onChange={(e) => setAmount(Number(e.target.value))}
          />
        </Field>

        {missingCashShift && selectedEntry && (
          <div className="flex items-start gap-2 rounded-[10px] border border-[#FECDCA] bg-[#FEF3F2] p-3 text-[12.5px] text-[#B42318]">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <span>
              Для наличного возврата откройте кассовую смену филиала «
              {selectedEntry.branchName}».
            </span>
          </div>
        )}

        <Field label="Причина возврата">
          <Textarea
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Обязательно укажите основание возврата"
          />
        </Field>
      </div>
    </SlideOverDrawer>
  );
}
