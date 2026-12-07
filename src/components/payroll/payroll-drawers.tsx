import { useEffect, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  LockKeyhole,
  Plus,
  SlidersHorizontal,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  FieldGroup,
  PayrollSelect,
  SlideOverDrawer,
  StatusDot,
  allowedSelectorsByBasis,
  basisLabels,
  cleanPersonName,
  formatPayrollDateTime,
  formatPayrollDay,
  formatTimeOnly,
  inputCls,
  money,
  outlineBtn,
  pluralRu,
  primaryBtn,
  resolveRuleTargetLabel,
  runStatusTone,
  staffRoleLabel,
  statusLabels,
  tealBtn,
  type PayrollContext,
  type PayrollRate,
  type PayrollRule,
  type PayrollRunDetail,
  type PayrollStaff,
} from "./payroll-shared";

export type PayrollEditorKind =
  | "run"
  | "rate"
  | "rule"
  | "attribution"
  | "holiday"
  | "adjustment";

export function RunDetailDrawer({
  detail,
  timeZone,
  canApprove,
  canManage,
  selfMode = false,
  busy = false,
  onClose,
  onAction,
  onAdjust,
}: {
  detail: PayrollRunDetail | null;
  timeZone?: string;
  canApprove?: boolean;
  canManage?: boolean;
  selfMode?: boolean;
  busy?: boolean;
  onClose: () => void;
  onAction?: (action: "approve" | "lock") => void;
  onAdjust?: (membershipId?: number) => void;
}) {
  const [expandedIds, setExpandedIds] = useState<Set<number>>(new Set());

  useEffect(() => {
    setExpandedIds(new Set());
  }, [detail?.run?.id]);

  if (!detail) return null;

  const toggleRow = (id: number) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const shiftSum = detail.employees.reduce((s, e) => s + e.shift, 0);
  const commissionSum = detail.employees.reduce((s, e) => s + e.commission, 0);
  const adjustmentSum = detail.employees.reduce((s, e) => s + e.adjustment, 0);

  return (
    <SlideOverDrawer
      open={Boolean(detail)}
      onClose={onClose}
      widthClass="max-w-[720px]"
      title={
        selfMode
          ? `Расчётный листок · ${formatPayrollDay(detail.run.periodStart, timeZone)} — ${formatPayrollDay(detail.run.periodEnd, timeZone)}`
          : `Ведомость · ${formatPayrollDay(detail.run.periodStart, timeZone)} — ${formatPayrollDay(detail.run.periodEnd, timeZone)}`
      }
      subtitle={
        <>
          <StatusDot
            label={statusLabels[detail.run.status] || detail.run.status}
            tone={runStatusTone(detail.run.status)}
          />
          <span className="text-[#868C98]">·</span>
          <span>
            {pluralRu(detail.employees.length, "сотрудник", "сотрудника", "сотрудников")}
          </span>
          {detail.run.lockedAt && (
            <>
              <span className="text-[#868C98]">·</span>
              <span>Закрыт {formatPayrollDay(detail.run.lockedAt, timeZone)}</span>
            </>
          )}
        </>
      }
      footer={
        <>
          {!selfMode && canManage && detail.run.status !== "locked" && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onAdjust?.()}
              className={outlineBtn}
            >
              <SlidersHorizontal className="size-3.5" />
              Корректировка
            </button>
          )}
          {!selfMode && canApprove && detail.run.status === "draft" && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onAction?.("approve")}
              className={tealBtn}
            >
              <CheckCircle2 className="size-3.5" />
              Подтвердить ведомость
            </button>
          )}
          {!selfMode && canApprove && detail.run.status === "approved" && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onAction?.("lock")}
              className={primaryBtn}
            >
              <LockKeyhole className="size-3.5" />
              Закрыть период
            </button>
          )}
          <button type="button" onClick={onClose} className={outlineBtn}>
            Закрыть
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="grid grid-cols-2 divide-y divide-[#EEF0F3] overflow-hidden rounded-[10px] border border-[#E4E7EC] bg-[#FAFBFB] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
          <div className="px-3.5 py-2.5">
            <div className="text-[11.5px] font-medium text-[#868C98]">Смены и оклад</div>
            <div className="mt-0.5 font-heading text-[16px] font-semibold text-[#111318] tabular-nums">
              {money(shiftSum)}
            </div>
          </div>
          <div className="px-3.5 py-2.5">
            <div className="text-[11.5px] font-medium text-[#868C98]">Комиссии</div>
            <div className="mt-0.5 font-heading text-[16px] font-semibold text-[#111318] tabular-nums">
              {money(commissionSum)}
            </div>
          </div>
          <div className="px-3.5 py-2.5">
            <div className="text-[11.5px] font-medium text-[#868C98]">Корректировки</div>
            <div
              className={cn(
                "mt-0.5 font-heading text-[16px] font-semibold tabular-nums",
                adjustmentSum < 0
                  ? "text-[#B42318]"
                  : adjustmentSum > 0
                    ? "text-[#0F766E]"
                    : "text-[#111318]",
              )}
            >
              {adjustmentSum > 0 ? `+${money(adjustmentSum)}` : money(adjustmentSum)}
            </div>
          </div>
          <div className="px-3.5 py-2.5">
            <div className="text-[11.5px] font-medium text-[#868C98]">Итого к выплате</div>
            <div className="mt-0.5 font-heading text-[16px] font-semibold text-[#0F766E] tabular-nums">
              {money(detail.run.total)}
            </div>
          </div>
        </div>

        <div className="overflow-hidden rounded-[10px] border border-[#E4E7EC]">
          <div className="grid grid-cols-[minmax(0,1.6fr)_repeat(4,minmax(0,1fr))] items-center border-b border-[#EEF0F3] bg-[#FAFBFB] px-3.5 py-2.5 text-[11.5px] font-medium text-[#868C98]">
            <div className="pr-2">Сотрудник</div>
            <div className="px-2 text-right">Смены</div>
            <div className="px-2 text-right">Комиссия</div>
            <div className="px-2 text-right">Коррекции</div>
            <div className="pl-2 text-right">Итого</div>
          </div>
          <div className="divide-y divide-[#EEF0F3] text-[13px]">
            {detail.employees.map((emp) => {
              const isOpen = selfMode || expandedIds.has(emp.membershipId);
              const shiftItems = emp.detail?.shiftDetails || [];
              const commItems = emp.detail?.commissionDetails || [];
              const shiftsCount = shiftItems.length || Number(emp.detail?.shifts || 0);
              const commCount =
                commItems.length || (emp.commission > 0 && emp.detail?.commissionRateBps ? 1 : 0);
              const empAdj = detail.adjustments.filter(
                (adj) => adj.membershipId === emp.membershipId,
              );

              return (
                <div key={emp.membershipId}>
                  <div
                    onClick={() => !selfMode && toggleRow(emp.membershipId)}
                    className={cn(
                      "grid grid-cols-[minmax(0,1.6fr)_repeat(4,minmax(0,1fr))] items-center px-3.5 py-3 transition-colors",
                      !selfMode && "cursor-pointer hover:bg-[#FAFBFB]",
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-2 pr-2">
                      {!selfMode && (
                        <span className="text-[#868C98]">
                          {isOpen ? (
                            <ChevronDown className="size-3.5" />
                          ) : (
                            <ChevronRight className="size-3.5" />
                          )}
                        </span>
                      )}
                      <div className="min-w-0">
                        <div className="truncate font-medium text-[#111318]">
                          {cleanPersonName(emp.employeeName)}
                        </div>
                        <div className="text-[11.5px] text-[#868C98] tabular-nums">
                          {pluralRu(shiftsCount, "смена", "смены", "смен")} ·{" "}
                          {pluralRu(commCount, "начисление", "начисления", "начислений")}
                        </div>
                      </div>
                    </div>
                    <div className="px-2 text-right text-[#525866] tabular-nums">
                      {money(emp.shift)}
                    </div>
                    <div className="px-2 text-right text-[#525866] tabular-nums">
                      {money(emp.commission)}
                    </div>
                    <div
                      className={cn(
                        "px-2 text-right tabular-nums",
                        emp.adjustment < 0
                          ? "text-[#B42318]"
                          : emp.adjustment > 0
                            ? "text-[#0F766E]"
                            : "text-[#868C98]",
                      )}
                    >
                      {emp.adjustment > 0 ? `+${money(emp.adjustment)}` : money(emp.adjustment)}
                    </div>
                    <div className="pl-2 text-right font-semibold text-[#111318] tabular-nums">
                      {money(emp.total)}
                    </div>
                  </div>

                  {isOpen && (
                    <div className="space-y-3 border-t border-[#EEF0F3] bg-[#FAFBFB] px-4 py-3 text-[12px]">
                      {shiftItems.length > 0 ? (
                        <div>
                          <div className="mb-1.5 font-medium text-[#525866]">
                            Отработанные смены ({shiftItems.length})
                          </div>
                          <div className="divide-y divide-[#EEF0F3] rounded-lg border border-[#E4E7EC] bg-white">
                            {shiftItems.map((sh) => (
                              <div
                                key={`${sh.intervalId}-${sh.startsAt}`}
                                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 tabular-nums"
                              >
                                <span className="text-[#111318]">
                                  {formatPayrollDay(sh.startsAt, timeZone)},{" "}
                                  {formatTimeOnly(sh.startsAt, timeZone)}–
                                  {formatTimeOnly(sh.endsAt, timeZone)}
                                </span>
                                <span className="text-[#525866]">
                                  {sh.hours.toFixed(1)} ч
                                  {Math.abs(sh.weightedHours - sh.hours) > 0.05
                                    ? ` (с коэфф. ${sh.weightedHours.toFixed(1)} ч)`
                                    : ""}
                                </span>
                                <span className="font-medium text-[#111318]">
                                  {money(sh.amountMinor / 100)}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      ) : emp.detail?.shifts ? (
                        <div className="rounded-lg border border-[#E4E7EC] bg-white px-3 py-2 text-[#525866] tabular-nums">
                          Отработано {pluralRu(emp.detail.shifts, "смена", "смены", "смен")} по
                          ставке {money((emp.detail.ratePerShiftMinor || 0) / 100)} за смену.
                        </div>
                      ) : null}

                      {commItems.length > 0 ? (
                        <div>
                          <div className="mb-1.5 font-medium text-[#525866]">
                            Начисления по комиссиям ({commItems.length})
                          </div>
                          <div className="divide-y divide-[#EEF0F3] rounded-lg border border-[#E4E7EC] bg-white">
                            {commItems.map((cm) => (
                              <div
                                key={`${cm.invoiceId}-${cm.invoiceItemId}`}
                                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 tabular-nums"
                              >
                                <span className="text-[#111318]">
                                  Счёт №{cm.invoiceId} · {cm.itemName}
                                </span>
                                <span className="text-[#525866]">
                                  доля {(cm.shareBps / 100).toFixed(0)}% · база{" "}
                                  {money(cm.basisMinor / 100)}
                                </span>
                                <span className="font-medium text-[#0F766E]">
                                  {money(cm.amountMinor / 100)}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      ) : emp.commission > 0 && emp.detail?.commissionRateBps ? (
                        <div className="rounded-lg border border-[#E4E7EC] bg-white px-3 py-2 text-[#525866] tabular-nums">
                          Комиссия за услуги по ставке{" "}
                          {(emp.detail.commissionRateBps / 100).toFixed(0)}%:{" "}
                          <span className="font-medium text-[#111318]">
                            {money(emp.commission)}
                          </span>
                        </div>
                      ) : null}

                      {empAdj.length > 0 && (
                        <div>
                          <div className="mb-1.5 font-medium text-[#525866]">
                            Корректировки ({empAdj.length})
                          </div>
                          <div className="divide-y divide-[#EEF0F3] rounded-lg border border-[#E4E7EC] bg-white">
                            {empAdj.map((adj) => (
                              <div
                                key={adj.id}
                                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                              >
                                <div className="min-w-0">
                                  <div className="text-[#111318]">{adj.reason}</div>
                                  <div className="text-[11px] text-[#868C98] tabular-nums">
                                    {cleanPersonName(adj.created_by) || "Сотрудник"} ·{" "}
                                    {formatPayrollDateTime(adj.created_at, timeZone)}
                                  </div>
                                </div>
                                <span
                                  className={cn(
                                    "font-medium tabular-nums",
                                    adj.amount < 0 ? "text-[#B42318]" : "text-[#0F766E]",
                                  )}
                                >
                                  {adj.amount > 0 ? `+${money(adj.amount)}` : money(adj.amount)}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {!selfMode && canManage && detail.run.status !== "locked" && (
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => onAdjust?.(emp.membershipId)}
                            className="inline-flex cursor-pointer items-center gap-1 text-[12px] font-medium text-[#0F766E] hover:underline"
                          >
                            <Plus className="size-3.5" />
                            Добавить корректировку
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </SlideOverDrawer>
  );
}

export function EmployeeMotivationDrawer({
  staff,
  rates,
  rules,
  context,
  canManage,
  onClose,
  onAddRate,
  onAddRule,
}: {
  staff: PayrollStaff | null;
  rates: PayrollRate[];
  rules: PayrollRule[];
  context: PayrollContext | null;
  canManage: boolean;
  onClose: () => void;
  onAddRate: (membershipId: number) => void;
  onAddRule: (membershipId: number) => void;
}) {
  if (!staff) return null;
  const tz = context?.clinicTimezone;

  return (
    <SlideOverDrawer
      open={Boolean(staff)}
      onClose={onClose}
      widthClass="max-w-[600px]"
      title={cleanPersonName(staff.name)}
      subtitle={
        <>
          <span>{staffRoleLabel(staff)}</span>
          <span className="text-[#868C98]">·</span>
          <StatusDot
            label={staff.active === false ? "Деактивирован" : "Активный сотрудник"}
            tone={staff.active === false ? "neutral" : "positive"}
          />
        </>
      }
      footer={
        <>
          {canManage && staff.active !== false && (
            <>
              <button
                type="button"
                onClick={() => onAddRule(staff.id)}
                className={outlineBtn}
              >
                <Plus className="size-3.5" />
                Правило комиссии
              </button>
              <button
                type="button"
                onClick={() => onAddRate(staff.id)}
                className={primaryBtn}
              >
                <Plus className="size-3.5" />
                Новая ставка
              </button>
            </>
          )}
          <button type="button" onClick={onClose} className={outlineBtn}>
            Закрыть
          </button>
        </>
      }
    >
      <div className="space-y-6">
        <div>
          <div className="mb-2.5 flex items-center justify-between">
            <h3 className="font-heading text-[14px] font-semibold text-[#111318]">
              Версии ставок ({rates.length})
            </h3>
            <span className="text-[11.5px] text-[#868C98]">
              История неизменяема для точности прошлых расчётов
            </span>
          </div>
          {rates.length > 0 ? (
            <div className="divide-y divide-[#EEF0F3] overflow-hidden rounded-[10px] border border-[#E4E7EC]">
              {rates.map((rate, idx) => (
                <div key={rate.id} className="bg-white px-4 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-[#111318]">Версия {rate.version}</span>
                      {idx === 0 && <StatusDot label="Актуальная" tone="positive" />}
                    </div>
                    <span className="text-[12px] text-[#525866] tabular-nums">
                      с {formatPayrollDay(rate.effective_from, tz)}
                      {rate.effective_to
                        ? ` до ${formatPayrollDay(rate.effective_to, tz)}`
                        : " · бессрочно"}
                    </span>
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-[12.5px] text-[#525866] tabular-nums sm:grid-cols-4">
                    <div>
                      <span className="text-[#868C98]">Смена: </span>
                      <span className="font-medium text-[#111318]">{money(rate.shiftRate)}</span>
                    </div>
                    <div>
                      <span className="text-[#868C98]">Час: </span>
                      <span className="font-medium text-[#111318]">{money(rate.hourlyRate)}</span>
                    </div>
                    <div>
                      <span className="text-[#868C98]">Ночь: </span>
                      <span className="font-medium text-[#111318]">
                        ×{Number(rate.night_multiplier_bps) / 10000}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#868C98]">Праздник: </span>
                      <span className="font-medium text-[#111318]">
                        ×{Number(rate.holiday_multiplier_bps) / 10000}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-[10px] border border-dashed border-[#E4E7EC] px-4 py-6 text-center text-[13px] text-[#525866]">
              Ставки за смену и час ещё не заданы.
            </div>
          )}
        </div>

        <div>
          <div className="mb-2.5 flex items-center justify-between">
            <h3 className="font-heading text-[14px] font-semibold text-[#111318]">
              Правила комиссий ({rules.length})
            </h3>
          </div>
          {rules.length > 0 ? (
            <div className="divide-y divide-[#EEF0F3] overflow-hidden rounded-[10px] border border-[#E4E7EC]">
              {rules.map((rule) => (
                <div
                  key={rule.id}
                  className="flex flex-wrap items-center justify-between gap-2 bg-white px-4 py-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-[13px]">
                      <span className="font-medium text-[#111318]">
                        {basisLabels[rule.basis] || rule.basis}
                      </span>
                      <span className="text-[#868C98]">·</span>
                      <span className="truncate text-[#525866]">
                        {resolveRuleTargetLabel(rule, context)}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11.5px] text-[#868C98] tabular-nums">
                      Версия {rule.version} · с {formatPayrollDay(rule.effective_from, tz)}
                      {rule.effective_to ? ` до ${formatPayrollDay(rule.effective_to, tz)}` : ""}
                    </div>
                  </div>
                  <div className="font-heading text-[15px] font-semibold text-[#0F766E] tabular-nums">
                    {rule.ratePercent}%
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-[10px] border border-dashed border-[#E4E7EC] px-4 py-6 text-center text-[13px] text-[#525866]">
              Правила комиссий не назначены (начисляется только оклад / смены).
            </div>
          )}
        </div>
      </div>
    </SlideOverDrawer>
  );
}

export function PayrollEditorDrawer({
  kind,
  form,
  setForm,
  context,
  detail,
  submitting,
  onClose,
  onSubmit,
}: {
  kind: PayrollEditorKind | null;
  form: Record<string, string>;
  setForm: (value: Record<string, string>) => void;
  context: PayrollContext | null;
  detail: PayrollRunDetail | null;
  submitting: boolean;
  onClose: () => void;
  onSubmit: () => void;
}) {
  if (!kind) return null;

  const set = (key: string, value: string) => setForm({ ...form, [key]: value });
  const activeStaff = (context?.staff || []).filter((item) => item.active !== false);
  const selectorOptions =
    allowedSelectorsByBasis[form.basis || "service"] || allowedSelectorsByBasis.profit;

  const titles: Record<PayrollEditorKind, string> = {
    run: "Новый расчёт зарплаты",
    rate: "Новая версия ставки",
    rule: "Новое правило комиссии",
    attribution: "Назначить исполнителя строки счёта",
    holiday: "Добавить праздничную дату",
    adjustment: "Корректировка начисления",
  };

  const subtitles: Record<PayrollEditorKind, string> = {
    run: "Формирует черновик ведомости по сменам и оплаченным счетам за закрытый период.",
    rate: "Сохраняется как новая неизменяемая версия с датой начала действия.",
    rule: "Процент начисляется от оплаченной суммы с учётом скидок, возвратов и долей.",
    attribution: "Если доли не заданы явно, 100% услуги относится к врачу счёта.",
    holiday: "В праздничные дни применяется праздничный коэффициент ставки.",
    adjustment: "Премия или удержание фиксируется в ведомости с автором и причиной.",
  };

  return (
    <SlideOverDrawer
      open={Boolean(kind)}
      onClose={onClose}
      widthClass="max-w-[480px]"
      title={titles[kind]}
      subtitle={subtitles[kind]}
      footer={
        <>
          <button type="button" onClick={onClose} className={outlineBtn}>
            Отмена
          </button>
          <button type="button" disabled={submitting} onClick={onSubmit} className={primaryBtn}>
            {submitting ? "Сохраняем…" : "Сохранить"}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {(kind === "rate" || kind === "rule" || kind === "attribution") && (
          <FieldGroup label="Сотрудник">
            <PayrollSelect
              ariaLabel="Сотрудник"
              value={form.membershipId || ""}
              onChange={(v) => set("membershipId", v)}
              placeholder="Выберите сотрудника"
              options={activeStaff.map((item) => ({
                value: String(item.id),
                label: `${cleanPersonName(item.name)} — ${staffRoleLabel(item)}`,
              }))}
            />
          </FieldGroup>
        )}

        {kind === "adjustment" && (
          <FieldGroup label="Сотрудник">
            <PayrollSelect
              ariaLabel="Сотрудник"
              value={form.membershipId || ""}
              onChange={(v) => set("membershipId", v)}
              placeholder="Выберите сотрудника"
              options={(detail?.employees || []).map((item) => ({
                value: String(item.membershipId),
                label: item.employeeName,
              }))}
            />
          </FieldGroup>
        )}

        {kind === "run" && (
          <>
            <FieldGroup label="Начало периода">
              <input
                aria-label="Начало периода"
                type="datetime-local"
                className={inputCls}
                value={form.periodStart || ""}
                onChange={(e) => set("periodStart", e.target.value)}
              />
            </FieldGroup>
            <FieldGroup
              label="Окончание периода"
              hint="Расчёт доступен только по завершённым периодам (не в будущем)."
            >
              <input
                aria-label="Окончание периода"
                type="datetime-local"
                className={inputCls}
                value={form.periodEnd || ""}
                onChange={(e) => set("periodEnd", e.target.value)}
              />
            </FieldGroup>
          </>
        )}

        {kind === "rate" && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <FieldGroup label="Ставка за смену, ₽">
                <input
                  aria-label="За смену, ₽"
                  type="number"
                  min="0"
                  placeholder="4500"
                  className={cn(inputCls, "tabular-nums")}
                  value={form.shiftRate || ""}
                  onChange={(e) => set("shiftRate", e.target.value)}
                />
              </FieldGroup>
              <FieldGroup label="Ставка за час, ₽">
                <input
                  aria-label="За час, ₽"
                  type="number"
                  min="0"
                  placeholder="600"
                  className={cn(inputCls, "tabular-nums")}
                  value={form.hourlyRate || ""}
                  onChange={(e) => set("hourlyRate", e.target.value)}
                />
              </FieldGroup>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <FieldGroup label="Действует с">
                <input
                  aria-label="Действует с"
                  type="datetime-local"
                  className={inputCls}
                  value={form.effectiveFrom || ""}
                  onChange={(e) => set("effectiveFrom", e.target.value)}
                />
              </FieldGroup>
              <FieldGroup label="Действует до" hint="Необязательно">
                <input
                  aria-label="Действует до"
                  type="datetime-local"
                  className={inputCls}
                  value={form.effectiveTo || ""}
                  onChange={(e) => set("effectiveTo", e.target.value)}
                />
              </FieldGroup>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <FieldGroup label="Ночные часы с">
                <input
                  aria-label="Ночь с"
                  type="time"
                  className={inputCls}
                  value={form.nightStart || "22:00"}
                  onChange={(e) => set("nightStart", e.target.value)}
                />
              </FieldGroup>
              <FieldGroup label="Ночные часы до">
                <input
                  aria-label="Ночь до"
                  type="time"
                  className={inputCls}
                  value={form.nightEnd || "06:00"}
                  onChange={(e) => set("nightEnd", e.target.value)}
                />
              </FieldGroup>
              <FieldGroup label="Коэффициент ночи">
                <input
                  aria-label="Коэффициент ночи"
                  type="number"
                  step="0.1"
                  min="0"
                  className={cn(inputCls, "tabular-nums")}
                  value={form.nightMultiplier ?? "1"}
                  onChange={(e) => set("nightMultiplier", e.target.value)}
                />
              </FieldGroup>
              <FieldGroup label="Коэффициент праздника">
                <input
                  aria-label="Коэффициент праздника"
                  type="number"
                  step="0.1"
                  min="0"
                  className={cn(inputCls, "tabular-nums")}
                  value={form.holidayMultiplier ?? "1"}
                  onChange={(e) => set("holidayMultiplier", e.target.value)}
                />
              </FieldGroup>
            </div>
          </>
        )}

        {kind === "rule" && (
          <>
            <FieldGroup label="База расчёта">
              <PayrollSelect
                ariaLabel="База"
                value={form.basis || ""}
                onChange={(nextBasis) => {
                  const nextSelectors = allowedSelectorsByBasis[nextBasis] || [];
                  setForm({
                    ...form,
                    basis: nextBasis,
                    selectorType: nextSelectors[0]?.value || "all",
                    selectorValue: "",
                  });
                }}
                placeholder="Выберите базу"
                options={[
                  { value: "service", label: "Услуги" },
                  { value: "product", label: "Товары" },
                  { value: "category", label: "Категория" },
                  { value: "profit", label: "Прибыль (маржа)" },
                ]}
              />
            </FieldGroup>
            <FieldGroup label="Область действия">
              <PayrollSelect
                ariaLabel="Выбор"
                value={form.selectorType || ""}
                onChange={(v) => setForm({ ...form, selectorType: v, selectorValue: "" })}
                placeholder="Выберите область"
                options={selectorOptions}
              />
            </FieldGroup>
            {form.selectorType && form.selectorType !== "all" && (
              <FieldGroup label="Конкретный объект">
                <PayrollSelect
                  ariaLabel="Объект правила"
                  value={form.selectorValue || ""}
                  onChange={(v) => set("selectorValue", v)}
                  placeholder="Выберите из справочника"
                  options={(form.selectorType === "service"
                    ? context?.services || []
                    : form.selectorType === "product"
                      ? context?.products || []
                      : form.selectorType === "inventory_category"
                        ? context?.categories || []
                        : (context?.serviceGroups || []).map((value) => ({
                            id: value,
                            name: value,
                          }))
                  ).map((item) => ({
                    value: String(item.id),
                    label: String(item.name),
                  }))}
                />
              </FieldGroup>
            )}
            <FieldGroup label="Процент комиссии, %">
              <input
                aria-label="Процент"
                type="number"
                min="0.01"
                max="100"
                step="0.01"
                placeholder="15"
                className={cn(inputCls, "tabular-nums")}
                value={form.ratePercent || ""}
                onChange={(e) => set("ratePercent", e.target.value)}
              />
            </FieldGroup>
            <div className="grid grid-cols-2 gap-3">
              <FieldGroup label="Действует с">
                <input
                  aria-label="Действует с"
                  type="datetime-local"
                  className={inputCls}
                  value={form.effectiveFrom || ""}
                  onChange={(e) => set("effectiveFrom", e.target.value)}
                />
              </FieldGroup>
              <FieldGroup label="Действует до" hint="Необязательно">
                <input
                  aria-label="Действует до"
                  type="datetime-local"
                  className={inputCls}
                  value={form.effectiveTo || ""}
                  onChange={(e) => set("effectiveTo", e.target.value)}
                />
              </FieldGroup>
            </div>
          </>
        )}

        {kind === "attribution" && (
          <>
            <FieldGroup label="Строка выставленного счёта">
              <PayrollSelect
                ariaLabel="Строка выставленного счёта"
                value={form.invoiceItemId || ""}
                onChange={(v) => set("invoiceItemId", v)}
                placeholder="Выберите строку счёта"
                options={(context?.invoices || []).map((item) => ({
                  value: String(item.invoice_item_id),
                  label: `Счёт №${item.invoice_id} · ${item.name} (свободно ${(100 - Number(item.attributed_bps) / 100).toFixed(0)}%)`,
                }))}
              />
            </FieldGroup>
            <FieldGroup
              label="Доля исполнителя, %"
              hint="Сумма долей всех исполнителей по одной строке не может превышать 100%."
            >
              <input
                aria-label="Доля, %"
                type="number"
                min="0.01"
                max="100"
                placeholder="50"
                className={cn(inputCls, "tabular-nums")}
                value={form.sharePercent || ""}
                onChange={(e) => set("sharePercent", e.target.value)}
              />
            </FieldGroup>
          </>
        )}

        {kind === "holiday" && (
          <>
            <FieldGroup label="Дата">
              <input
                aria-label="Дата"
                type="date"
                className={inputCls}
                value={form.date || ""}
                onChange={(e) => set("date", e.target.value)}
              />
            </FieldGroup>
            <FieldGroup label="Название праздника">
              <input
                aria-label="Название"
                type="text"
                placeholder="Например, Новогодние каникулы"
                className={inputCls}
                value={form.name || ""}
                onChange={(e) => set("name", e.target.value)}
              />
            </FieldGroup>
          </>
        )}

        {kind === "adjustment" && (
          <>
            <FieldGroup
              label="Сумма, ₽"
              hint="Положительное число — премия, отрицательное — удержание."
            >
              <input
                aria-label="Сумма, ₽"
                type="number"
                step="0.01"
                placeholder="2500 или -1000"
                className={cn(inputCls, "tabular-nums")}
                value={form.amount || ""}
                onChange={(e) => set("amount", e.target.value)}
              />
            </FieldGroup>
            <FieldGroup label="Причина корректировки">
              <input
                aria-label="Причина"
                type="text"
                placeholder="Например, премия за ночное дежурство"
                className={inputCls}
                value={form.reason || ""}
                onChange={(e) => set("reason", e.target.value)}
              />
            </FieldGroup>
          </>
        )}
      </div>
    </SlideOverDrawer>
  );
}
