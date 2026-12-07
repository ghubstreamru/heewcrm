import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  FlaskConical,
  MoreHorizontal,
  PackageCheck,
  Plus,
  Printer,
  ShieldAlert,
  X,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  LabFlagDot,
  LabStatusDot,
  ackActionLabels,
  buildTimeline,
  dueInfo,
  flagLabels,
  flagSummary,
  labDateTime,
  type Order,
  type OrderTest,
  type Report,
  type ReportResult,
  type Sample,
} from "./lab-shared";

const STEP_LABELS = [
  { key: "ordered", label: "Назначено" },
  { key: "collected", label: "Забор" },
  { key: "in_progress", label: "В работе" },
  { key: "ready", label: "На проверке" },
  { key: "confirmed", label: "Подтверждено" },
] as const;

function stepIndexForStatus(displayStatus: string): number {
  if (displayStatus === "confirmed") return 4;
  if (displayStatus === "ready") return 3;
  if (displayStatus === "in_progress") return 2;
  if (displayStatus === "collected" || displayStatus === "sent") return 1;
  return 0;
}

function ReportDiff({ reports, report }: { reports: Report[]; report: Report }) {
  const index = reports.findIndex((item) => item.id === report.id);
  const previous = index > 0 ? reports[index - 1] : null;
  const diff = useMemo(() => {
    if (!previous) return null;
    const byCode = new Map(previous.results.map((item) => [item.code, item]));
    const notes: Array<{ kind: "added" | "removed" | "changed"; text: string }> = [];
    const valueText = (result?: ReportResult) =>
      result
        ? `${result.numericValue ?? result.textValue}${result.unit ? ` ${result.unit}` : ""}`
        : "—";
    const currentByCode = new Map(report.results.map((item) => [item.code, item]));
    for (const result of report.results) {
      const before = byCode.get(result.code);
      if (!before) {
        notes.push({
          kind: "added",
          text: `Добавлен показатель: ${result.name} = ${valueText(result)}`,
        });
      } else if (
        String(before.numericValue ?? before.textValue) !==
        String(result.numericValue ?? result.textValue)
      ) {
        notes.push({
          kind: "changed",
          text: `${result.name}: ${valueText(before)} -> ${valueText(result)}`,
        });
      }
      if (before && before.flag !== result.flag) {
        notes.push({
          kind: "changed",
          text: `${result.name}: ${flagLabels[before.flag]} -> ${flagLabels[result.flag]}`,
        });
      }
    }
    for (const [code, result] of byCode) {
      if (!currentByCode.has(code)) {
        notes.push({
          kind: "removed",
          text: `Удалён показатель: ${result.name} = ${valueText(result)}`,
        });
      }
    }
    if (previous.conclusion !== report.conclusion) {
      notes.push({ kind: "changed", text: "Изменено заключение" });
    }
    if (!previous.attachment && report.attachment) {
      notes.push({ kind: "added", text: `Добавлен файл: ${report.attachment.name}` });
    }
    return notes.length ? notes : null;
  }, [previous, report]);

  if (!previous) return null;
  return (
    <details className="mt-2.5 text-xs">
      <summary className="cursor-pointer select-none font-medium text-[#525866] hover:text-[#111318]">
        Отличия от версии {previous.version}
      </summary>
      {diff ? (
        <div className="mt-1.5 space-y-1">
          {diff.map((note, idx) => (
            <p
              key={idx}
              className={cn(
                "rounded-md px-2.5 py-1 text-xs",
                note.kind === "added"
                  ? "bg-[#E6F4F2] text-[#0F766E]"
                  : note.kind === "removed"
                    ? "bg-[#FEF3F2] text-[#B42318]"
                    : "bg-[#F6F7F8] text-[#111318]",
              )}
            >
              {note.kind === "added" ? "+ " : note.kind === "removed" ? "− " : "• "}
              {note.text}
            </p>
          ))}
        </div>
      ) : (
        <p className="mt-1 text-[#868C98]">Содержательных отличий нет.</p>
      )}
    </details>
  );
}

export function LabOrderDetail({
  order,
  can,
  busy,
  navigate,
  onClose,
  onCancel,
  onCollect,
  onTransition,
  onResult,
  onCorrection,
  onVerify,
  onAck,
  onLabel,
}: {
  order: Order;
  can: (permission: string) => boolean;
  busy: boolean;
  navigate: (path: string) => void;
  onClose: () => void;
  onCancel: () => void;
  onCollect: () => void;
  onTransition: (sample: Sample, status: string) => void;
  onResult: (test: OrderTest) => void;
  onCorrection: (test: OrderTest, report: Report) => void;
  onVerify: (report: Report) => void;
  onAck: (report: Report) => void;
  onLabel: (sample: Sample) => void;
}) {
  const [innerTab, setInnerTab] = useState<"work" | "history">("work");
  const [menuOpen, setMenuOpen] = useState(false);

  const orderDue = dueInfo(
    order.createdAt,
    order.tests.reduce((max, test) => Math.max(max, test.turnaroundMinutes || 0), 0) || null,
  );
  const timeline = useMemo(() => buildTimeline(order), [order]);
  const hasReceivedSample = order.samples.some((item) => item.status === "received");
  const firstPendingSample = order.samples.find((item) =>
    ["collected", "sent"].includes(item.status),
  );
  const firstTestAwaitingResult = order.tests.find(
    (test) => !test.reports.some((report) => report.status !== "superseded"),
  );
  const firstReportAwaitingVerify = order.tests
    .flatMap((test) => test.reports)
    .find((report) => report.status === "preliminary");
  const firstReportAwaitingAck = order.tests
    .flatMap((test) => test.reports)
    .find((report) => report.critical && report.status === "final" && !report.acknowledgment);

  const currentStep = stepIndexForStatus(order.displayStatus);
  const isCancelled = order.status === "cancelled";

  // Determine single contextual Primary CTA for the next operational step
  const nextAction = useMemo(() => {
    if (isCancelled) return null;
    if (firstReportAwaitingAck && can("laboratory.acknowledge")) {
      return {
        label: "Зафиксировать действие врача",
        danger: true,
        onClick: () => onAck(firstReportAwaitingAck),
      };
    }
    if (firstReportAwaitingVerify && can("laboratory.verify")) {
      return {
        label: "Подтвердить результат",
        danger: false,
        onClick: () => onVerify(firstReportAwaitingVerify),
      };
    }
    if (hasReceivedSample && firstTestAwaitingResult && can("laboratory.result")) {
      return {
        label: `Ввести результат: ${firstTestAwaitingResult.name}`,
        danger: false,
        onClick: () => onResult(firstTestAwaitingResult),
      };
    }
    if (firstPendingSample && can("laboratory.collect")) {
      return {
        label: "Принять пробу в работу",
        danger: false,
        onClick: () => onTransition(firstPendingSample, "received"),
      };
    }
    if (!hasReceivedSample && !firstPendingSample && can("laboratory.collect")) {
      return {
        label: "Зарегистрировать забор пробы",
        danger: false,
        onClick: onCollect,
      };
    }
    return null;
  }, [
    isCancelled,
    firstReportAwaitingAck,
    firstReportAwaitingVerify,
    hasReceivedSample,
    firstTestAwaitingResult,
    firstPendingSample,
    can,
    onAck,
    onVerify,
    onResult,
    onTransition,
    onCollect,
  ]);

  const canCancel =
    order.status === "ordered" &&
    can("laboratory.order") &&
    !order.tests.some((test) => test.reports.length > 0);

  return (
    <div className="flex h-full flex-col bg-white">
      {/* Header */}
      <div className="shrink-0 border-b border-[#EEF0F3] px-5 py-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <LabStatusDot status={order.displayStatus} />
              {order.priority === "urgent" ? (
                <span className="inline-flex items-center rounded bg-[#FEF3F2] px-1.5 py-0.5 text-[11px] font-medium text-[#B42318]">
                  Срочно
                </span>
              ) : null}
              {order.criticalPending ? (
                <span className="inline-flex items-center gap-1 rounded bg-[#FEF3F2] px-1.5 py-0.5 text-[11px] font-medium text-[#B42318]">
                  <ShieldAlert className="size-3" />
                  Требует врача
                </span>
              ) : null}
            </div>
            <h2 className="mt-1.5 truncate font-heading text-lg font-semibold tracking-[-0.02em] text-[#111318]">
              {order.petName}
            </h2>
            <p className="mt-0.5 text-xs text-[#525866] tabular-nums">
              {order.clientName} · {labDateTime(order.createdAt)}
              {order.providerName ? ` · ${order.providerName}` : ""}
            </p>
            {orderDue &&
            !["confirmed", "cancelled", "ready"].includes(order.displayStatus) ? (
              <p
                className={cn(
                  "mt-1 inline-flex items-center gap-1 text-xs tabular-nums",
                  orderDue.overdue ? "font-medium text-[#B42318]" : "text-[#868C98]",
                )}
              >
                <Clock className="size-3" />
                {orderDue.label}
              </p>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {canCancel ? (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setMenuOpen((value) => !value)}
                  aria-label="Действия с заявкой"
                  className="flex size-8 items-center justify-center rounded-lg text-[#525866] transition-colors hover:bg-[#F6F7F8] hover:text-[#111318]"
                >
                  <MoreHorizontal className="size-4" />
                </button>
                {menuOpen ? (
                  <>
                    <div
                      className="fixed inset-0 z-10"
                      onClick={() => setMenuOpen(false)}
                    />
                    <div className="absolute right-0 top-9 z-20 w-48 rounded-lg border border-[#E4E7EC] bg-white p-1 shadow-md">
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onCancel();
                        }}
                        className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs font-medium text-[#B42318] transition-colors hover:bg-[#FEF3F2]"
                      >
                        <XCircle className="size-3.5" />
                        Отменить заявку
                      </button>
                    </div>
                  </>
                ) : null}
              </div>
            ) : null}
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть заявку"
              className="flex size-8 items-center justify-center rounded-lg text-[#525866] transition-colors hover:bg-[#F6F7F8] hover:text-[#111318] xl:hidden"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>

        {/* Navigation links */}
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
          <button
            type="button"
            onClick={() => navigate(`/appointments/${order.appointmentId}`)}
            className="inline-flex items-center gap-1 font-medium text-[#0F766E] hover:underline"
          >
            К приёму
            <ExternalLink className="size-3" />
          </button>
          <span className="text-[#E4E7EC]">|</span>
          <button
            type="button"
            onClick={() => navigate(`/medical-records/${order.medicalRecordId}`)}
            className="inline-flex items-center gap-1 font-medium text-[#525866] hover:text-[#111318] hover:underline"
          >
            Медкарта
          </button>
          <span className="text-[#E4E7EC]">|</span>
          <button
            type="button"
            onClick={() => navigate(`/pets/${order.petId}`)}
            className="inline-flex items-center gap-1 font-medium text-[#525866] hover:text-[#111318] hover:underline"
          >
            Питомец
          </button>
          {order.invoiceId ? (
            <>
              <span className="text-[#E4E7EC]">|</span>
              <button
                type="button"
                onClick={() => navigate("/billing")}
                className="inline-flex items-center gap-1 font-medium text-[#525866] tabular-nums hover:text-[#111318] hover:underline"
              >
                Счёт №{order.invoiceId}
              </button>
            </>
          ) : null}
        </div>

        {/* Progress Stepper */}
        {!isCancelled ? (
          <div className="mt-4">
            <div className="grid grid-cols-5 gap-1">
              {STEP_LABELS.map((step, index) => {
                const done = index < currentStep;
                const active = index === currentStep;
                return (
                  <div key={step.key} className="min-w-0">
                    <div
                      className={cn(
                        "h-1 rounded-full transition-colors",
                        done || active ? "bg-[#0F766E]" : "bg-[#EEF0F3]",
                      )}
                    />
                    <p
                      className={cn(
                        "mt-1 truncate text-[10px]",
                        active
                          ? "font-semibold text-[#111318]"
                          : done
                            ? "text-[#0F766E]"
                            : "text-[#868C98]",
                      )}
                    >
                      {step.label}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* Single contextual Primary CTA */}
        {nextAction ? (
          <div className="mt-3.5">
            <Button
              size="sm"
              disabled={busy}
              onClick={nextAction.onClick}
              className={cn(
                "h-9 w-full justify-center text-xs font-medium",
                nextAction.danger
                  ? "bg-[#B42318] text-white hover:bg-[#912018]"
                  : "bg-[#111318] text-white hover:bg-[#232732]",
              )}
            >
              {nextAction.label}
            </Button>
          </div>
        ) : null}

        {/* Internal tabs */}
        <div className="mt-4 flex gap-4 border-t border-[#EEF0F3] pt-3 text-xs">
          <button
            type="button"
            onClick={() => setInnerTab("work")}
            className={cn(
              "pb-0.5 font-medium transition-colors",
              innerTab === "work"
                ? "border-b-2 border-[#111318] text-[#111318]"
                : "text-[#868C98] hover:text-[#525866]",
            )}
          >
            Образцы и результаты
          </button>
          <button
            type="button"
            onClick={() => setInnerTab("history")}
            className={cn(
              "pb-0.5 font-medium tabular-nums transition-colors",
              innerTab === "history"
                ? "border-b-2 border-[#111318] text-[#111318]"
                : "text-[#868C98] hover:text-[#525866]",
            )}
          >
            Хронология ({timeline.length})
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        {innerTab === "history" ? (
          <div className="border-l border-[#E4E7EC] pl-4">
            {timeline.map((entry) => (
              <div key={entry.id} className="relative pb-4 last:pb-0">
                <span
                  className={cn(
                    "absolute -left-[21px] top-1 size-2.5 rounded-full border-2 border-white",
                    entry.tone === "risk"
                      ? "bg-[#B42318]"
                      : entry.tone === "accent"
                        ? "bg-[#0F766E]"
                        : "bg-[#98A2B3]",
                  )}
                />
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                  <span className="font-medium text-[#111318]">{entry.label}</span>
                  <span className="text-[11px] text-[#868C98] tabular-nums">
                    {labDateTime(entry.at)}
                  </span>
                </div>
                {entry.detail ? (
                  <p className="mt-0.5 text-xs text-[#525866]">{entry.detail}</p>
                ) : null}
                {entry.actor ? (
                  <p className="mt-0.5 text-[11px] text-[#868C98]">{entry.actor}</p>
                ) : null}
                {entry.note ? (
                  <p className="mt-1 rounded-md bg-[#F6F7F8] px-2.5 py-1.5 text-xs text-[#525866]">
                    {entry.note}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-5">
            {order.criticalPending ? (
              <div className="flex gap-2.5 rounded-lg border border-[#FECDCA] bg-[#FEF3F2] px-3.5 py-3 text-xs text-[#B42318]">
                <ShieldAlert className="mt-0.5 size-4 shrink-0" />
                <div>
                  <p className="font-semibold">
                    Критический результат требует реакции врача
                  </p>
                  <p className="mt-0.5 text-[#B42318]/90">
                    Необходимо зафиксировать клиническое действие по подтверждённому
                    результату.
                  </p>
                </div>
              </div>
            ) : null}

            {order.clinicalQuestion ? (
              <div className="rounded-lg border border-[#EEF0F3] bg-[#FAFBFB] px-3.5 py-2.5">
                <p className="text-[11px] font-medium text-[#868C98]">
                  Клинический вопрос врача
                </p>
                <p className="mt-0.5 text-sm text-[#111318]">{order.clinicalQuestion}</p>
              </div>
            ) : null}

            {/* Samples */}
            <section>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[#111318]">
                  <PackageCheck className="size-3.5 text-[#525866]" />
                  Образцы ({order.samples.length})
                </h3>
                {can("laboratory.collect") && order.status === "ordered" ? (
                  <button
                    type="button"
                    onClick={onCollect}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#0F766E] hover:underline"
                  >
                    <Plus className="size-3.5" />
                    Добавить пробу
                  </button>
                ) : null}
              </div>

              {!order.samples.length ? (
                <div className="rounded-lg border border-dashed border-[#E4E7EC] px-3.5 py-3 text-xs text-[#525866]">
                  Проба ещё не зарегистрирована. Нажмите «Добавить пробу», чтобы
                  присвоить штрих-код и вести историю передачи образца.
                </div>
              ) : (
                <div className="divide-y divide-[#EEF0F3] rounded-lg border border-[#E4E7EC]">
                  {order.samples.map((sample) => (
                    <div
                      key={sample.id}
                      className={cn(
                        "px-3.5 py-3",
                        sample.status === "rejected" && "bg-[#FEF3F2]/50",
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-mono text-xs font-semibold text-[#111318]">
                            {sample.barcode}
                          </p>
                          <p className="mt-0.5 text-xs text-[#525866]">
                            {sample.specimenType} · {sample.container}
                            {sample.volume ? ` · ${sample.volume}` : ""}
                          </p>
                        </div>
                        <LabStatusDot status={sample.status} />
                      </div>
                      {sample.rejectionReason ? (
                        <p className="mt-1.5 text-xs text-[#B42318]">
                          Причина отклонения: {sample.rejectionReason}
                        </p>
                      ) : null}
                      {can("laboratory.collect") ? (
                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                          {sample.status !== "rejected" ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              onClick={() => onLabel(sample)}
                              className="h-7 border-[#E4E7EC] px-2.5 text-xs text-[#111318]"
                            >
                              <Printer className="size-3" />
                              Этикетка
                            </Button>
                          ) : null}
                          {sample.status === "collected" ? (
                            <>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busy}
                                onClick={() => onTransition(sample, "sent")}
                                className="h-7 border-[#E4E7EC] px-2.5 text-xs text-[#111318]"
                              >
                                Отправить
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busy}
                                onClick={() => onTransition(sample, "received")}
                                className="h-7 border-[#0F766E]/30 bg-[#E6F4F2]/60 px-2.5 text-xs text-[#0F766E] hover:bg-[#E6F4F2]"
                              >
                                Принять в работу
                              </Button>
                            </>
                          ) : null}
                          {sample.status === "sent" ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              onClick={() => onTransition(sample, "received")}
                              className="h-7 border-[#0F766E]/30 bg-[#E6F4F2]/60 px-2.5 text-xs text-[#0F766E] hover:bg-[#E6F4F2]"
                            >
                              Принять в работу
                            </Button>
                          ) : null}
                          {["collected", "sent"].includes(sample.status) ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={busy}
                              onClick={() => onTransition(sample, "rejected")}
                              className="h-7 px-2 text-xs text-[#B42318] hover:bg-[#FEF3F2] hover:text-[#B42318]"
                            >
                              Отклонить
                            </Button>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Tests and Results */}
            <section>
              <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[#111318]">
                <FlaskConical className="size-3.5 text-[#525866]" />
                Исследования и результаты ({order.tests.length})
              </h3>
              <div className="space-y-3">
                {order.tests.map((test) => {
                  const testDue = dueInfo(order.createdAt, test.turnaroundMinutes);
                  const hasActiveReport = test.reports.some(
                    (report) => report.status !== "superseded",
                  );
                  return (
                    <div
                      key={test.id}
                      className="overflow-hidden rounded-lg border border-[#E4E7EC]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EEF0F3] bg-[#FAFBFB] px-3.5 py-2.5">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#111318]">{test.name}</p>
                          <p className="text-xs text-[#868C98]">
                            {test.specimenType} · {test.container}
                          </p>
                          {testDue &&
                          !["confirmed", "ready", "cancelled"].includes(test.status) ? (
                            <p
                              className={cn(
                                "mt-0.5 inline-flex items-center gap-1 text-[11px] tabular-nums",
                                testDue.overdue
                                  ? "font-medium text-[#B42318]"
                                  : "text-[#868C98]",
                              )}
                            >
                              <Clock className="size-3" />
                              {testDue.label}
                            </p>
                          ) : null}
                        </div>
                        <div className="flex items-center gap-2">
                          <LabStatusDot status={test.status} />
                          {can("laboratory.result") &&
                          order.status === "ordered" &&
                          !hasActiveReport ? (
                            hasReceivedSample ? (
                              <Button
                                size="sm"
                                onClick={() => onResult(test)}
                                className="h-7 bg-[#111318] px-2.5 text-xs text-white hover:bg-[#232732]"
                              >
                                Ввести результат
                              </Button>
                            ) : (
                              <span
                                className="text-[11px] text-[#868C98]"
                                title="Сначала примите пробу в работу"
                              >
                                Ожидает пробу
                              </span>
                            )
                          ) : null}
                        </div>
                      </div>

                      {test.reports.length ? (
                        <div className="divide-y divide-[#EEF0F3]">
                          {test.reports.map((report) => {
                            const flags = flagSummary(report.results);
                            return (
                              <div
                                key={report.id}
                                className={cn(
                                  "px-3.5 py-3",
                                  report.status === "superseded" && "opacity-60",
                                  report.critical &&
                                    report.status === "final" &&
                                    !report.acknowledgment &&
                                    "bg-[#FEF3F2]/40",
                                )}
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-xs font-semibold text-[#111318] tabular-nums">
                                      Версия {report.version}
                                    </span>
                                    <LabStatusDot status={report.status} />
                                    {flags.critical > 0 ? (
                                      <span className="text-[11px] font-medium text-[#B42318] tabular-nums">
                                        · {flags.critical} крит.
                                      </span>
                                    ) : null}
                                    {flags.abnormal > 0 ? (
                                      <span className="text-[11px] font-medium text-[#525866] tabular-nums">
                                        · {flags.abnormal} откл.
                                      </span>
                                    ) : null}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {report.attachment ? (
                                      <a
                                        href={`/api/laboratory/reports/${report.id}/attachment`}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="inline-flex h-7 items-center gap-1 rounded-md border border-[#E4E7EC] px-2 text-xs text-[#525866] hover:bg-[#F6F7F8] hover:text-[#111318]"
                                      >
                                        <FileText className="size-3" />
                                        <span className="max-w-28 truncate">
                                          {report.attachment.name}
                                        </span>
                                      </a>
                                    ) : null}
                                    {report.status === "preliminary" &&
                                    can("laboratory.verify") ? (
                                      <Button
                                        size="sm"
                                        disabled={busy}
                                        onClick={() => onVerify(report)}
                                        className="h-7 bg-[#0F766E] px-2.5 text-xs text-white hover:bg-[#0D655E]"
                                      >
                                        <CheckCircle2 className="size-3.5" />
                                        Подтвердить
                                      </Button>
                                    ) : null}
                                    {report.status === "final" &&
                                    can("laboratory.result") ? (
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        disabled={busy}
                                        onClick={() => onCorrection(test, report)}
                                        className="h-7 border-[#E4E7EC] px-2.5 text-xs text-[#111318]"
                                      >
                                        Исправить
                                      </Button>
                                    ) : null}
                                  </div>
                                </div>

                                {/* 3-column result table */}
                                <div className="mt-2.5 overflow-hidden rounded-md border border-[#EEF0F3]">
                                  <table className="w-full text-left text-xs">
                                    <thead className="border-b border-[#EEF0F3] bg-[#FAFBFB] text-[11px] font-medium text-[#868C98]">
                                      <tr>
                                        <th className="px-2.5 py-1.5 font-medium">
                                          Показатель и норма
                                        </th>
                                        <th className="px-2.5 py-1.5 text-right font-medium">
                                          Значение
                                        </th>
                                        <th className="px-2.5 py-1.5 text-right font-medium">
                                          Оценка
                                        </th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-[#EEF0F3]">
                                      {report.results.map((result) => (
                                        <tr
                                          key={result.id}
                                          className={cn(
                                            result.flag.startsWith("critical") &&
                                              "bg-[#FEF3F2]",
                                          )}
                                        >
                                          <td className="px-2.5 py-2">
                                            <p className="font-medium text-[#111318]">
                                              {result.name}
                                            </p>
                                            <p className="text-[11px] text-[#868C98] tabular-nums">
                                              {result.referenceLow !== null ||
                                              result.referenceHigh !== null
                                                ? `норма ${result.referenceLow ?? "—"}–${result.referenceHigh ?? "—"}`
                                                : "Референс не задан"}
                                            </p>
                                          </td>
                                          <td className="whitespace-nowrap px-2.5 py-2 text-right font-semibold text-[#111318] tabular-nums">
                                            {result.numericValue ?? result.textValue}
                                            {result.unit ? ` ${result.unit}` : ""}
                                          </td>
                                          <td className="whitespace-nowrap px-2.5 py-2 text-right">
                                            <LabFlagDot flag={result.flag} />
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>

                                {report.conclusion ? (
                                  <p className="mt-2.5 text-xs text-[#111318]">
                                    <span className="font-medium text-[#525866]">
                                      Заключение:{" "}
                                    </span>
                                    {report.conclusion}
                                  </p>
                                ) : null}
                                {report.correctionReason ? (
                                  <p className="mt-1.5 text-xs text-[#525866]">
                                    Причина исправления: {report.correctionReason}
                                  </p>
                                ) : null}

                                <ReportDiff reports={test.reports} report={report} />

                                {report.acknowledgment ? (
                                  <div className="mt-2.5 flex items-start gap-2 rounded-md border border-[#0F766E]/20 bg-[#E6F4F2]/50 px-3 py-2 text-xs text-[#111318]">
                                    <Check className="mt-0.5 size-3.5 shrink-0 text-[#0F766E]" />
                                    <div className="min-w-0">
                                      <p className="font-medium">
                                        {ackActionLabels[report.acknowledgment.actionCode] ||
                                          "Действие зафиксировано"}{" "}
                                        · {report.acknowledgment.actorName}
                                      </p>
                                      <p className="mt-0.5 text-[#525866]">
                                        {report.acknowledgment.note}
                                      </p>
                                      <p className="mt-0.5 text-[11px] text-[#868C98] tabular-nums">
                                        {labDateTime(report.acknowledgment.createdAt)}
                                      </p>
                                    </div>
                                  </div>
                                ) : report.critical &&
                                  report.status === "final" &&
                                  can("laboratory.acknowledge") ? (
                                  <Button
                                    size="sm"
                                    onClick={() => onAck(report)}
                                    className="mt-2.5 h-8 bg-[#B42318] px-3 text-xs text-white hover:bg-[#912018]"
                                  >
                                    <AlertTriangle className="size-3.5" />
                                    Зафиксировать действие врача
                                  </Button>
                                ) : null}
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="px-3.5 py-3 text-xs text-[#868C98]">
                          Результаты ещё не внесены.
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
