import { useState } from "react";
import {
  ArrowDownToLine,
  ArrowRightLeft,
  Bookmark,
  ClipboardCheck,
  PackageCheck,
  PackagePlus,
  Unlock,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  InvEmptyState,
  InvFilterChip,
  InvPagination,
  InvPanel,
  InvStatusDot,
  invDate,
  invDateTime,
  invMoney,
  invQty,
  outlineBtn,
  primaryBtn,
  type InventoryCount,
  type Purchase,
  type Reservation,
  type Transfer,
} from "./inventory-shared";

export type DocSubTab = "purchases" | "transfers" | "counts" | "reservations";

const PAGE_SIZE = 10;

export function InventoryDocumentsTab({
  subTab,
  onSubTabChange,
  purchases,
  transfers,
  counts,
  reservations,
  canManage,
  canApprove,
  canCreateTransfer,
  canCreateReservation,
  canCreateCount,
  onNewPurchase,
  onOpenPurchase,
  onPostPurchase,
  onCancelPurchase,
  onNewTransfer,
  onShipTransfer,
  onReceiveTransfer,
  onCancelTransfer,
  onNewCount,
  onSubmitCount,
  onCountAction,
  onNewReservation,
  onReleaseReservation,
}: {
  subTab: DocSubTab;
  onSubTabChange: (tab: DocSubTab) => void;
  purchases: Purchase[];
  transfers: Transfer[];
  counts: InventoryCount[];
  reservations: Reservation[];
  canManage: boolean;
  canApprove: boolean;
  canCreateTransfer: boolean;
  canCreateReservation: boolean;
  canCreateCount: boolean;
  onNewPurchase: () => void;
  onOpenPurchase: (purchase: Purchase) => void;
  onPostPurchase: (id: string) => void;
  onCancelPurchase: (id: string) => void;
  onNewTransfer: () => void;
  onShipTransfer: (transfer: Transfer) => void;
  onReceiveTransfer: (transfer: Transfer) => void;
  onCancelTransfer: (transfer: Transfer) => void;
  onNewCount: () => void;
  onSubmitCount: (count: InventoryCount) => void;
  onCountAction: (count: InventoryCount, type: "approve" | "recount" | "cancel") => void;
  onNewReservation: () => void;
  onReleaseReservation: (reservation: Reservation) => void;
}) {
  const [purchaseFilter, setPurchaseFilter] = useState<"all" | "draft" | "posted" | "cancelled">("all");
  const [purchasePage, setPurchasePage] = useState(1);
  const [transferFilter, setTransferFilter] = useState<"all" | "draft" | "shipped" | "received" | "cancelled">("all");
  const [transferPage, setTransferPage] = useState(1);
  const [countFilter, setCountFilter] = useState<"all" | "draft" | "counted" | "recount_requested" | "approved" | "cancelled">("all");
  const [countPage, setCountPage] = useState(1);
  const [reservationFilter, setReservationFilter] = useState<"all" | "active" | "released">("all");
  const [reservationPage, setReservationPage] = useState(1);

  const subTabs: Array<{ id: DocSubTab; label: string; badge: number }> = [
    { id: "purchases", label: "Поступления", badge: purchases.filter((p) => p.status === "draft").length },
    { id: "transfers", label: "Перемещения", badge: transfers.filter((t) => t.status === "shipped").length },
    {
      id: "counts",
      label: "Инвентаризации",
      badge: counts.filter((c) => c.status === "counted" || c.status === "recount_requested").length,
    },
    { id: "reservations", label: "Резервы", badge: reservations.filter((r) => r.status === "active").length },
  ];

  const filteredPurchases =
    purchaseFilter === "all" ? purchases : purchases.filter((p) => p.status === purchaseFilter);
  const purchasePages = Math.max(1, Math.ceil(filteredPurchases.length / PAGE_SIZE));
  const pagedPurchases = filteredPurchases.slice(
    (Math.min(purchasePage, purchasePages) - 1) * PAGE_SIZE,
    Math.min(purchasePage, purchasePages) * PAGE_SIZE,
  );

  const filteredTransfers =
    transferFilter === "all" ? transfers : transfers.filter((t) => t.status === transferFilter);
  const transferPages = Math.max(1, Math.ceil(filteredTransfers.length / PAGE_SIZE));
  const pagedTransfers = filteredTransfers.slice(
    (Math.min(transferPage, transferPages) - 1) * PAGE_SIZE,
    Math.min(transferPage, transferPages) * PAGE_SIZE,
  );

  const filteredCounts =
    countFilter === "all" ? counts : counts.filter((c) => c.status === countFilter);
  const countPages = Math.max(1, Math.ceil(filteredCounts.length / PAGE_SIZE));
  const pagedCounts = filteredCounts.slice(
    (Math.min(countPage, countPages) - 1) * PAGE_SIZE,
    Math.min(countPage, countPages) * PAGE_SIZE,
  );

  const filteredReservations =
    reservationFilter === "all" ? reservations : reservations.filter((r) => r.status === reservationFilter);
  const reservationPages = Math.max(1, Math.ceil(filteredReservations.length / PAGE_SIZE));
  const pagedReservations = filteredReservations.slice(
    (Math.min(reservationPage, reservationPages) - 1) * PAGE_SIZE,
    Math.min(reservationPage, reservationPages) * PAGE_SIZE,
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-[10px] border border-[#E4E7EC] bg-[#ECEEF2] p-0.5">
          {subTabs.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onSubTabChange(item.id)}
              className={cn(
                "flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] px-3 text-[13px] font-medium transition-colors",
                subTab === item.id
                  ? "bg-white text-[#111318] shadow-xs"
                  : "text-[#525866] hover:text-[#111318]",
              )}
            >
              {item.label}
              {item.badge > 0 && (
                <span className="rounded bg-[#F2F4F7] px-1.5 py-0.5 text-[11px] font-medium text-[#525866] tabular-nums">
                  {item.badge}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {subTab === "purchases" && (
        <InvPanel
          title="Поступления от поставщиков"
          icon={ArrowDownToLine}
          count={filteredPurchases.length}
        >
          <div className="flex flex-wrap items-center gap-1.5 border-b border-[#EEF0F3] bg-[#FAFBFB] px-4 py-2.5">
            {(
              [
                ["all", "Все"],
                ["draft", "Черновики"],
                ["posted", "Проведённые"],
                ["cancelled", "Отменённые"],
              ] as const
            ).map(([val, label]) => (
              <InvFilterChip
                key={val}
                active={purchaseFilter === val}
                onClick={() => {
                  setPurchaseFilter(val);
                  setPurchasePage(1);
                }}
              >
                {label}
              </InvFilterChip>
            ))}
          </div>
          <div className="hidden grid-cols-[minmax(160px,1.1fr)_minmax(180px,1.2fr)_120px_120px_190px] gap-3 border-b border-[#EEF0F3] bg-[#FAFBFB] px-4 py-2 text-[11.5px] font-medium text-[#868C98] md:grid">
            <span>Документ</span>
            <span>Поставщик и склад</span>
            <span>Статус</span>
            <span className="text-right">Сумма</span>
            <span className="text-right">Действия</span>
          </div>
          <div className="divide-y divide-[#EEF0F3]">
            {pagedPurchases.map((purchase) => (
              <div
                key={purchase.id}
                onClick={() => onOpenPurchase(purchase)}
                className="grid cursor-pointer items-center gap-2 px-4 py-3 transition-colors hover:bg-[#FAFBFB] md:grid-cols-[minmax(160px,1.1fr)_minmax(180px,1.2fr)_120px_120px_190px] md:gap-3"
              >
                <div className="min-w-0">
                  <div className="truncate text-[13.5px] font-medium text-[#111318]">
                    {purchase.documentNumber}
                  </div>
                  <div className="text-[12px] text-[#868C98] tabular-nums">
                    {invDate(purchase.documentDate)} · {purchase.lineCount} поз.
                    {purchase.expectedAt ? ` · ожидается ${invDate(purchase.expectedAt)}` : ""}
                  </div>
                </div>
                <div className="min-w-0">
                  <div className="truncate text-[13px] text-[#111318]">{purchase.supplierName}</div>
                  <div className="truncate text-[12px] text-[#525866]">{purchase.warehouseName}</div>
                </div>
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
                <div className="text-right text-[13.5px] font-semibold text-[#111318] tabular-nums">
                  {invMoney(purchase.total)}
                </div>
                <div
                  className="flex items-center gap-1.5 md:justify-end"
                  onClick={(e) => e.stopPropagation()}
                >
                  {canManage && purchase.status === "draft" ? (
                    <>
                      <button
                        type="button"
                        className={cn(primaryBtn, "h-8 px-2.5 text-[12px]")}
                        onClick={() => onPostPurchase(purchase.id)}
                      >
                        Провести
                      </button>
                      <button
                        type="button"
                        className={cn(outlineBtn, "h-8 px-2.5 text-[12px]")}
                        onClick={() => onCancelPurchase(purchase.id)}
                      >
                        Отменить
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className={cn(outlineBtn, "h-8 px-2.5 text-[12px]")}
                      onClick={() => onOpenPurchase(purchase)}
                    >
                      Состав
                    </button>
                  )}
                </div>
              </div>
            ))}
            {!pagedPurchases.length && (
              <InvEmptyState
                icon={PackagePlus}
                title="Поставок пока нет"
                description="Создайте приходный документ, проверьте партии и проведите его на склад."
                action={
                  canManage ? (
                    <button type="button" className={primaryBtn} onClick={onNewPurchase}>
                      Новая поставка
                    </button>
                  ) : undefined
                }
              />
            )}
          </div>
          <InvPagination
            page={Math.min(purchasePage, purchasePages)}
            pages={purchasePages}
            total={filteredPurchases.length}
            pageSize={PAGE_SIZE}
            onPage={setPurchasePage}
          />
        </InvPanel>
      )}

      {subTab === "transfers" && (
        <InvPanel
          title="Перемещения между складами"
          icon={ArrowRightLeft}
          count={filteredTransfers.length}
        >
          <div className="flex flex-wrap items-center gap-1.5 border-b border-[#EEF0F3] bg-[#FAFBFB] px-4 py-2.5">
            {(
              [
                ["all", "Все"],
                ["draft", "Черновики"],
                ["shipped", "В пути"],
                ["received", "Принятые"],
                ["cancelled", "Отменённые"],
              ] as const
            ).map(([val, label]) => (
              <InvFilterChip
                key={val}
                active={transferFilter === val}
                onClick={() => {
                  setTransferFilter(val);
                  setTransferPage(1);
                }}
              >
                {label}
              </InvFilterChip>
            ))}
          </div>
          <div className="divide-y divide-[#EEF0F3]">
            {pagedTransfers.map((transfer) => (
              <div key={transfer.id} className="space-y-3 px-4 py-3.5">
                <div className="grid items-start gap-2 md:grid-cols-[minmax(160px,1fr)_minmax(200px,1.2fr)_140px_130px_180px] md:gap-3">
                  <div className="min-w-0">
                    <div className="font-medium text-[#111318]">{transfer.documentNumber}</div>
                    <div className="text-[12px] text-[#868C98]">
                      {invDateTime(transfer.createdAt)}
                      {transfer.createdBy ? ` · ${transfer.createdBy}` : ""}
                    </div>
                  </div>
                  <div className="text-[13px] text-[#111318]">
                    {transfer.fromWarehouseName} → {transfer.toWarehouseName}
                  </div>
                  <InvStatusDot
                    label={
                      transfer.status === "draft"
                        ? "Черновик"
                        : transfer.status === "shipped"
                          ? "В пути"
                          : transfer.status === "cancelled"
                            ? "Отменено"
                            : transfer.hasDiscrepancy
                              ? "С расхождением"
                              : "Принято"
                    }
                    tone={
                      transfer.status === "received" && !transfer.hasDiscrepancy
                        ? "positive"
                        : transfer.hasDiscrepancy || transfer.status === "cancelled"
                          ? "risk"
                          : "neutral"
                    }
                  />
                  <div className="text-[12px] text-[#525866] tabular-nums">
                    {invDate(transfer.documentDate)}
                  </div>
                  <div className="flex flex-wrap gap-1.5 md:justify-end">
                    {canManage && transfer.status === "draft" && (
                      <>
                        <button
                          type="button"
                          className={cn(primaryBtn, "h-8 px-2.5 text-[12px]")}
                          onClick={() => onShipTransfer(transfer)}
                        >
                          Отправить
                        </button>
                        <button
                          type="button"
                          className={cn(outlineBtn, "h-8 px-2.5 text-[12px]")}
                          onClick={() => onCancelTransfer(transfer)}
                        >
                          Отменить
                        </button>
                      </>
                    )}
                    {canManage && transfer.status === "shipped" && (
                      <button
                        type="button"
                        className={cn(primaryBtn, "h-8 px-2.5 text-[12px]")}
                        onClick={() => onReceiveTransfer(transfer)}
                      >
                        <PackageCheck className="size-3.5" />
                        Принять
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {transfer.lines.map((line) => (
                    <div
                      key={line.id}
                      className="rounded-lg border border-[#EEF0F3] bg-[#FAFBFB] px-3 py-1.5 text-[12.5px]"
                    >
                      <span className="font-medium text-[#111318]">{line.itemName}</span>
                      <span className="ml-2 text-[#525866] tabular-nums">
                        {invQty(line.requestedQuantity)} {line.unit}
                      </span>
                    </div>
                  ))}
                </div>
                {transfer.discrepancyReason && (
                  <div className="rounded-lg border border-[#FECDCA] bg-[#FEF3F2] px-3 py-2 text-[12.5px] text-[#B42318]">
                    Причина расхождения: {transfer.discrepancyReason}
                  </div>
                )}
              </div>
            ))}
            {!pagedTransfers.length && (
              <InvEmptyState
                icon={ArrowRightLeft}
                title="Перемещений пока нет"
                description="Перемещайте партии между складами филиалов с раздельной отправкой и приёмкой."
                action={
                  canManage && canCreateTransfer ? (
                    <button type="button" className={primaryBtn} onClick={onNewTransfer}>
                      Новое перемещение
                    </button>
                  ) : undefined
                }
              />
            )}
          </div>
          <InvPagination
            page={Math.min(transferPage, transferPages)}
            pages={transferPages}
            total={filteredTransfers.length}
            pageSize={PAGE_SIZE}
            onPage={setTransferPage}
          />
        </InvPanel>
      )}

      {subTab === "counts" && (
        <InvPanel
          title="Инвентаризации"
          icon={ClipboardCheck}
          count={filteredCounts.length}
        >
          <div className="flex flex-wrap items-center gap-1.5 border-b border-[#EEF0F3] bg-[#FAFBFB] px-4 py-2.5">
            {(
              [
                ["all", "Все"],
                ["draft", "Черновики"],
                ["counted", "Ожидают утверждения"],
                ["recount_requested", "На пересчёте"],
                ["approved", "Подтверждённые"],
                ["cancelled", "Отменённые"],
              ] as const
            ).map(([val, label]) => (
              <InvFilterChip
                key={val}
                active={countFilter === val}
                onClick={() => {
                  setCountFilter(val);
                  setCountPage(1);
                }}
              >
                {label}
              </InvFilterChip>
            ))}
          </div>
          <div className="divide-y divide-[#EEF0F3]">
            {pagedCounts.map((count) => (
              <div key={count.id} className="space-y-3 px-4 py-3.5">
                <div className="grid items-start gap-2 md:grid-cols-[minmax(160px,1fr)_minmax(160px,1fr)_170px_minmax(140px,1fr)_auto] md:gap-3">
                  <div>
                    <div className="font-medium text-[#111318]">{count.documentNumber}</div>
                    <div className="text-[12px] text-[#868C98]">
                      {invDate(count.documentDate)}
                      {count.latestRoundNumber ? ` · подсчёт №${count.latestRoundNumber}` : ""}
                    </div>
                  </div>
                  <div className="text-[13px] text-[#111318]">{count.warehouseName}</div>
                  <InvStatusDot
                    label={
                      count.status === "draft"
                        ? "Черновик"
                        : count.status === "counted"
                          ? count.hasVariance
                            ? "Расхождение"
                            : "Ожидает подтверждения"
                          : count.status === "recount_requested"
                            ? "Нужен пересчёт"
                            : count.status === "approved"
                              ? "Подтверждена"
                              : "Отменена"
                    }
                    tone={
                      count.status === "approved"
                        ? "positive"
                        : count.status === "recount_requested" ||
                            (count.status === "counted" && count.hasVariance) ||
                            count.status === "cancelled"
                          ? "risk"
                          : "neutral"
                    }
                  />
                  <div className="text-[12px] text-[#525866]">
                    {count.recountReason && count.status === "recount_requested" && (
                      <div>Пересчёт: {count.recountReason}</div>
                    )}
                    {count.approvalReason && <div>Основание: {count.approvalReason}</div>}
                    {count.cancelReason && <div>Отмена: {count.cancelReason}</div>}
                  </div>
                  <div className="flex flex-wrap gap-1.5 md:justify-end">
                    {canManage && ["draft", "recount_requested"].includes(count.status) && (
                      <button
                        type="button"
                        className={cn(primaryBtn, "h-8 px-2.5 text-[12px]")}
                        onClick={() => onSubmitCount(count)}
                      >
                        {count.status === "draft" ? "Внести подсчёт" : "Внести пересчёт"}
                      </button>
                    )}
                    {canManage && count.status === "draft" && (
                      <button
                        type="button"
                        className={cn(outlineBtn, "h-8 px-2.5 text-[12px]")}
                        onClick={() => onCountAction(count, "cancel")}
                      >
                        Отменить
                      </button>
                    )}
                    {canApprove && count.status === "counted" && (
                      <>
                        <button
                          type="button"
                          className={cn(primaryBtn, "h-8 px-2.5 text-[12px]")}
                          onClick={() => onCountAction(count, "approve")}
                        >
                          Подтвердить
                        </button>
                        <button
                          type="button"
                          className={cn(outlineBtn, "h-8 px-2.5 text-[12px]")}
                          onClick={() => onCountAction(count, "recount")}
                        >
                          Пересчёт
                        </button>
                      </>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {count.lines.map((line) => {
                    const latest = line.rounds.find((r) => r.roundNumber === count.latestRoundNumber);
                    return (
                      <div
                        key={line.id}
                        className="rounded-lg border border-[#EEF0F3] bg-[#FAFBFB] px-3 py-1.5 text-[12.5px]"
                      >
                        <span className="font-medium text-[#111318]">{line.itemName}</span>
                        {latest && (
                          <span className="ml-2 text-[#525866] tabular-nums">
                            {invQty(latest.countedQuantity)} {line.unit}
                            {Math.abs(latest.varianceQuantity) > 0.0000001 && (
                              <span className="ml-1 font-medium text-[#B42318]">
                                ({latest.varianceQuantity > 0 ? "+" : ""}
                                {invQty(latest.varianceQuantity)})
                              </span>
                            )}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
            {!pagedCounts.length && (
              <InvEmptyState
                icon={ClipboardCheck}
                title="Инвентаризаций пока нет"
                description="Создайте документ по складу и внесите фактические остатки по партиям."
                action={
                  canManage && canCreateCount ? (
                    <button type="button" className={primaryBtn} onClick={onNewCount}>
                      Новая инвентаризация
                    </button>
                  ) : undefined
                }
              />
            )}
          </div>
          <InvPagination
            page={Math.min(countPage, countPages)}
            pages={countPages}
            total={filteredCounts.length}
            pageSize={PAGE_SIZE}
            onPage={setCountPage}
          />
        </InvPanel>
      )}

      {subTab === "reservations" && (
        <InvPanel
          title="Резервы по партиям"
          icon={Bookmark}
          count={filteredReservations.length}
        >
          <div className="flex flex-wrap items-center gap-1.5 border-b border-[#EEF0F3] bg-[#FAFBFB] px-4 py-2.5">
            {(
              [
                ["all", "Все"],
                ["active", "Активные"],
                ["released", "Снятые"],
              ] as const
            ).map(([val, label]) => (
              <InvFilterChip
                key={val}
                active={reservationFilter === val}
                onClick={() => {
                  setReservationFilter(val);
                  setReservationPage(1);
                }}
              >
                {label}
              </InvFilterChip>
            ))}
          </div>
          <div className="divide-y divide-[#EEF0F3]">
            {pagedReservations.map((res) => (
              <div key={res.id} className="space-y-2.5 px-4 py-3.5">
                <div className="grid items-start gap-2 md:grid-cols-[minmax(180px,1.2fr)_minmax(160px,1fr)_120px_150px_auto] md:gap-3">
                  <div>
                    <div className="font-medium text-[#111318]">{res.sourceLabel}</div>
                    {res.note && <div className="text-[12px] text-[#525866]">{res.note}</div>}
                  </div>
                  <div className="text-[13px] text-[#525866]">{res.warehouseName}</div>
                  <InvStatusDot
                    label={res.status === "active" ? "Активен" : "Снят"}
                    tone={res.status === "active" ? "positive" : "neutral"}
                  />
                  <div className="text-[12px] text-[#868C98] tabular-nums">
                    {invDateTime(res.createdAt)}
                  </div>
                  <div className="flex md:justify-end">
                    {canManage && res.status === "active" && (
                      <button
                        type="button"
                        className={cn(outlineBtn, "h-8 px-2.5 text-[12px]")}
                        onClick={() => onReleaseReservation(res)}
                      >
                        <Unlock className="size-3.5" />
                        Снять резерв
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {res.lines.map((line) => (
                    <div
                      key={line.id}
                      className="rounded-lg border border-[#EEF0F3] bg-[#FAFBFB] px-3 py-1.5 text-[12.5px]"
                    >
                      <span className="font-medium text-[#111318]">{line.itemName}</span>
                      <span className="ml-2 text-[#525866] tabular-nums">
                        {invQty(line.requestedQuantity)} {line.unit}
                      </span>
                    </div>
                  ))}
                </div>
                {res.status === "released" && res.releaseReason && (
                  <div className="text-[12px] text-[#868C98]">
                    Резерв снят: {res.releaseReason}
                  </div>
                )}
              </div>
            ))}
            {!pagedReservations.length && (
              <InvEmptyState
                icon={Bookmark}
                title="Резервов пока нет"
                description="Резервируйте партии под предстоящие приёмы или заказы."
                action={
                  canManage && canCreateReservation ? (
                    <button type="button" className={primaryBtn} onClick={onNewReservation}>
                      Новый резерв
                    </button>
                  ) : undefined
                }
              />
            )}
          </div>
          <InvPagination
            page={Math.min(reservationPage, reservationPages)}
            pages={reservationPages}
            total={filteredReservations.length}
            pageSize={PAGE_SIZE}
            onPage={setReservationPage}
          />
        </InvPanel>
      )}
    </div>
  );
}
