import { useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { Label } from "@/components/ui/label";
import { formatClinicDateTime } from "@/lib/clinic-time";
import { cn } from "@/lib/utils";

export type ResultFlag =
  | "normal"
  | "abnormal_low"
  | "abnormal_high"
  | "abnormal"
  | "critical_low"
  | "critical_high"
  | "critical";

export type AnalyteRange = {
  version: number;
  referenceLow: number | null;
  referenceHigh: number | null;
  criticalLow: number | null;
  criticalHigh: number | null;
  qualitativeNormal: string;
};

export type ReportResult = {
  id: string;
  code: string;
  name: string;
  valueType: string;
  numericValue: number | null;
  textValue: string;
  unit: string;
  method: string;
  referenceLow: number | null;
  referenceHigh: number | null;
  criticalLow: number | null;
  criticalHigh: number | null;
  flag: ResultFlag;
};

export type Report = {
  id: string;
  version: number;
  status: string;
  source: string;
  conclusion: string;
  correctionReason: string;
  correctedFromId: string | null;
  attachment: { name: string; mimeType: string } | null;
  verifiedAt: string | null;
  createdAt: string;
  critical: boolean;
  results: ReportResult[];
  acknowledgment: {
    actionCode: string;
    note: string;
    actorName: string;
    createdAt: string;
  } | null;
};

export type OrderAnalyte = {
  id: string;
  code: string;
  name: string;
  valueType: string;
  unit: string;
  method: string;
  position: number;
  range: AnalyteRange | null;
};

export type OrderTest = {
  id: string;
  testId: string;
  code: string;
  name: string;
  specimenType: string;
  container: string;
  turnaroundMinutes: number;
  status: string;
  kind: string;
  discipline: string;
  analytes: OrderAnalyte[];
  reports: Report[];
};

export type Sample = {
  id: string;
  parentSampleId: string | null;
  barcode: string;
  specimenType: string;
  container: string;
  status: string;
  volume: string;
  qualityFlags: string[];
  rejectionReason: string;
  collectorName: string;
  collectedAt: string | null;
  createdAt: string;
  events: Array<{
    id: string;
    eventType: string;
    fromStatus: string;
    toStatus: string;
    location: string;
    note: string;
    actorName: string;
    createdAt: string;
  }>;
};

export type Order = {
  id: string;
  episodeId: string;
  appointmentId: number;
  medicalRecordId: number;
  clientId: number;
  clientName: string;
  petId: number;
  petName: string;
  petType: string;
  priority: string;
  clinicalQuestion: string;
  status: string;
  displayStatus: string;
  providerId: string | null;
  providerName: string;
  invoiceId: number | null;
  createdAt: string;
  tests: OrderTest[];
  samples: Sample[];
  criticalPending: boolean;
};

export type Analyte = {
  id: string;
  code: string;
  name: string;
  valueType: string;
  unit: string;
  method: string;
  position: number;
  ranges: Array<{
    id: string;
    version: number;
    species: string;
    sex: string;
    minAgeDays?: number | null;
    maxAgeDays?: number | null;
    referenceLow: number | null;
    referenceHigh: number | null;
    criticalLow: number | null;
    criticalHigh: number | null;
    qualitativeNormal: string;
    status: string;
  }>;
};

export type CatalogTest = {
  id: string;
  code: string;
  name: string;
  kind: string;
  discipline: string;
  specimenType: string;
  container: string;
  minimumVolume: string;
  preparation: string;
  storageInstructions: string;
  turnaroundMinutes: number;
  serviceId: number | null;
  status: string;
  analytes: Analyte[];
};

export type CatalogProvider = {
  id: string;
  code: string;
  name: string;
  providerType: string;
  status: string;
};

export type Catalog = {
  providers: CatalogProvider[];
  tests: CatalogTest[];
  services: Array<{
    id: number;
    name: string;
    serviceGroup: string;
    basePrice: number;
  }>;
};

export type LabSummary = {
  active: number;
  pendingVerification: number;
  critical: number;
  overdue: number;
  confirmed: number;
  total: number;
};

export type TimelineEntry = {
  id: string;
  at: string;
  label: string;
  detail?: string;
  actor?: string;
  note?: string;
  tone: "neutral" | "accent" | "risk";
};

export const statusLabels: Record<string, string> = {
  active: "Активно",
  deactivated: "В архиве",
  ordered: "Назначено",
  collected: "Проба взята",
  sent: "Отправлено",
  in_progress: "В работе",
  ready: "На проверке",
  confirmed: "Подтверждено",
  cancelled: "Отменено",
  planned: "Ожидает забора",
  received: "Принято в работу",
  rejected: "Отклонено",
  preliminary: "Предварительный",
  final: "Подтверждён",
  superseded: "Заменён",
};

export const flagLabels: Record<ResultFlag, string> = {
  normal: "Норма",
  abnormal_low: "Ниже нормы",
  abnormal_high: "Выше нормы",
  abnormal: "Отклонение",
  critical_low: "Критически низко",
  critical_high: "Критически высоко",
  critical: "Критическое",
};

export const providerTypeLabels: Record<string, string> = {
  internal: "Внутренняя",
  external: "Внешняя",
  instrument: "Анализатор",
};

export const speciesLabels: Record<string, string> = {
  all: "Все виды",
  cat: "Кошка",
  dog: "Собака",
  other: "Другой вид",
};

export const sexLabels: Record<string, string> = {
  all: "Любой пол",
  male: "Самец",
  female: "Самка",
};

export const ackActionLabels: Record<string, string> = {
  contacted_owner: "Связался с владельцем",
  urgent_visit: "Назначил срочный приём",
  repeat_test: "Назначил повторное исследование",
  treatment_changed: "Изменил план лечения",
  hospitalized: "Госпитализация",
  no_action: "Действие не требуется",
};

const pluralRulesRu = new Intl.PluralRules("ru-RU");
export function pluralizeRu(count: number, forms: [string, string, string]) {
  const category = pluralRulesRu.select(Math.abs(count));
  if (category === "one") return `${count} ${forms[0]}`;
  if (category === "few") return `${count} ${forms[1]}`;
  return `${count} ${forms[2]}`;
}

export function parseUtcDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const text = String(value).trim();
  if (!text) return null;
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(text)
    ? `${text.replace(" ", "T")}Z`
    : text;
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function labDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  return formatClinicDateTime(value);
}

export function formatTurnaround(minutes: number | null | undefined): string {
  const value = Math.max(1, Math.round(Number(minutes) || 0));
  if (!minutes) return "—";
  if (value < 60) return `${value} мин`;
  if (value % 1440 === 0) return pluralizeRu(value / 1440, ["день", "дня", "дней"]);
  if (value >= 1440) {
    const days = Math.floor(value / 1440);
    const hours = Math.round((value % 1440) / 60);
    return hours ? `${days} дн ${hours} ч` : pluralizeRu(days, ["день", "дня", "дней"]);
  }
  const hours = Math.floor(value / 60);
  const rem = value % 60;
  return rem ? `${hours} ч ${rem} мин` : `${hours} ч`;
}

export function durationText(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60000));
  if (minutes < 60) return `${minutes} мин`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ч${minutes % 60 ? ` ${minutes % 60} мин` : ""}`;
  return `${Math.floor(hours / 24)} дн`;
}

export function dueInfo(createdAt: string, turnaroundMinutes?: number | null) {
  if (!turnaroundMinutes) return null;
  const created = parseUtcDate(createdAt);
  if (!created) return null;
  const dueAt = new Date(created.getTime() + turnaroundMinutes * 60000);
  const overdueMs = Date.now() - dueAt.getTime();
  if (overdueMs > 0) {
    return { overdue: true as const, label: `Просрочено на ${durationText(overdueMs)}` };
  }
  return { overdue: false as const, label: `До ${labDateTime(dueAt.toISOString())}` };
}

export function rangeText(analyte: {
  valueType: string;
  unit: string;
  range: AnalyteRange | null;
}): string {
  const range = analyte.range;
  if (!range) return "Референс не задан";
  if (analyte.valueType === "number") {
    const parts: string[] = [];
    if (range.referenceLow !== null || range.referenceHigh !== null) {
      parts.push(`норма ${range.referenceLow ?? "—"}–${range.referenceHigh ?? "—"}`);
    }
    if (range.criticalLow !== null || range.criticalHigh !== null) {
      parts.push(`крит. < ${range.criticalLow ?? "—"} / > ${range.criticalHigh ?? "—"}`);
    }
    return parts.join(" · ") || "Референс не задан";
  }
  return range.qualitativeNormal ? `норма: «${range.qualitativeNormal}»` : "Норма не задана";
}

export function previewNumericFlag(
  rawValue: string,
  range: AnalyteRange | null,
): ResultFlag | null {
  if (!rawValue.trim()) return null;
  const value = Number(rawValue.replace(",", "."));
  if (!Number.isFinite(value)) return null;
  if (range?.criticalLow != null && value < range.criticalLow) return "critical_low";
  if (range?.criticalHigh != null && value > range.criticalHigh) return "critical_high";
  if (range?.referenceLow != null && value < range.referenceLow) return "abnormal_low";
  if (range?.referenceHigh != null && value > range.referenceHigh) return "abnormal_high";
  return "normal";
}

export function flagSummary(results: ReportResult[]) {
  return {
    critical: results.filter((item) => item.flag.startsWith("critical")).length,
    abnormal: results.filter(
      (item) => !item.flag.startsWith("critical") && item.flag !== "normal",
    ).length,
  };
}

export function buildTimeline(order: Order): TimelineEntry[] {
  const entries: TimelineEntry[] = [
    { id: "created", at: order.createdAt, label: "Заявка создана", tone: "neutral" },
  ];
  for (const sample of order.samples) {
    for (const event of sample.events) {
      const eventLabel =
        event.eventType === "label_printed"
          ? `${sample.barcode} · Печать этикетки`
          : `${sample.barcode} · ${statusLabels[event.toStatus] || event.eventType}`;
      entries.push({
        id: event.id,
        at: event.createdAt,
        label: eventLabel,
        actor: event.actorName,
        note: event.note,
        tone:
          event.toStatus === "rejected"
            ? "risk"
            : event.toStatus === "received"
              ? "accent"
              : "neutral",
      });
    }
  }
  for (const test of order.tests) {
    for (const report of test.reports) {
      const context = `${test.name} · версия ${report.version}`;
      entries.push({
        id: `report-${report.id}`,
        at: report.createdAt,
        label:
          report.version === 1
            ? `${test.name}: введён результат`
            : `${test.name}: исправление результата`,
        detail: report.correctionReason || context,
        tone: "neutral",
      });
      if (report.verifiedAt) {
        entries.push({
          id: `verify-${report.id}`,
          at: report.verifiedAt,
          label: `${test.name}: результат подтверждён`,
          detail: context,
          tone: "accent",
        });
      }
      if (report.acknowledgment) {
        entries.push({
          id: `ack-${report.id}`,
          at: report.acknowledgment.createdAt,
          label: `${test.name}: врач зафиксировал действие`,
          actor: report.acknowledgment.actorName,
          note: report.acknowledgment.note,
          tone: "risk",
        });
      }
    }
  }
  return entries.sort((a, b) => {
    const timeA = parseUtcDate(a.at)?.getTime() ?? 0;
    const timeB = parseUtcDate(b.at)?.getTime() ?? 0;
    return timeA - timeB;
  });
}

const TRANSLIT: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z",
  и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r",
  с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "ts", ч: "ch", ш: "sh", щ: "sch",
  ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
};

export function slugifyCode(input: string, fallback = "item"): string {
  const lowered = String(input || "").trim().toLowerCase();
  let result = "";
  for (const ch of lowered) {
    if (TRANSLIT[ch] !== undefined) result += TRANSLIT[ch];
    else if (/[a-z0-9]/.test(ch)) result += ch;
    else result += "_";
  }
  const cleaned = result.replace(/_+/g, "_").replace(/^_+|_+$/g, "").slice(0, 56);
  if (!cleaned) return `${fallback}_1`;
  if (!/^[a-z]/.test(cleaned)) return `${fallback}_${cleaned}`.slice(0, 60);
  if (cleaned.length < 2) return `${cleaned}_1`;
  return cleaned;
}

export async function labRequest<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      ...(options?.headers || {}),
    },
    ...options,
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error(
      body.message || body.error || "Не удалось выполнить действие",
    ) as Error & { code?: string; status?: number };
    err.code = body.code;
    err.status = response.status;
    throw err;
  }
  return body;
}

export function labJson(method: string, body: unknown): RequestInit {
  return { method, body: JSON.stringify(body) };
}

export async function attachmentPayload(file: File | null) {
  if (!file) return null;
  if (file.size > 8 * 1024 * 1024) {
    throw new Error("Файл должен быть не больше 8 МБ");
  }
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = () => reject(new Error("Не удалось прочитать файл"));
    reader.readAsDataURL(file);
  });
  return { name: file.name, mimeType: file.type, data };
}

export type LabelData = {
  barcode: string;
  petName: string;
  specimenType: string;
  container: string;
  collectedAt: string | null;
};

function escapeHtml(value: string): string {
  return String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function printLabel(
  data: LabelData,
  context: { clientName?: string; volume?: string },
) {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.position = "fixed";
  frame.style.right = "0";
  frame.style.bottom = "0";
  frame.style.width = "0";
  frame.style.height = "0";
  frame.style.border = "0";
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  if (!doc) {
    frame.remove();
    return;
  }
  const petName = escapeHtml(data.petName);
  const specimen = escapeHtml(data.specimenType);
  const container = escapeHtml(data.container);
  const volume = context.volume ? ` · ${escapeHtml(context.volume)}` : "";
  const clientName = context.clientName
    ? `<p class="meta">${escapeHtml(context.clientName)}</p>`
    : "";
  const collected = data.collectedAt
    ? `<p class="meta">${escapeHtml(labDateTime(data.collectedAt))}</p>`
    : "";
  const barcode = escapeHtml(data.barcode);

  doc.open();
  doc.write(`<!doctype html><html><head><meta charset="utf-8"><style>
    @page { size: 50mm auto; margin: 0 }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif; width: 50mm; box-sizing: border-box; margin: 0; padding: 2mm; color: #111318; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .bar { height: 2px; background: #111318; margin-bottom: 2mm; }
    .pet { font-size: 13px; font-weight: 700; margin: 0 0 1.5mm; }
    .meta { font-size: 9.5px; color: #525866; margin: 0 0 1mm; }
    .meta strong { color: #111318; font-weight: 600; }
    .bc-wrap { margin-top: 2mm; border-top: 1px dashed #111318; padding-top: 1.5mm; }
    .bc { font-family: "Courier New", monospace; font-size: 12px; font-weight: 700; letter-spacing: 0.5px; word-break: break-all; margin: 0; }
  </style></head><body>
    <div class="bar"></div>
    <p class="pet">${petName}</p>
    <p class="meta"><strong>${specimen}</strong> · ${container}${volume}</p>
    ${clientName}
    ${collected}
    <div class="bc-wrap"><p class="bc">${barcode}</p></div>
  </body></html>`);
  doc.close();
  window.setTimeout(() => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    window.setTimeout(() => frame.remove(), 1500);
  }, 250);
}

export function LabField({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div>
      <Label className="mb-1.5 block text-xs font-medium text-[#525866]">{label}</Label>
      {children}
      {hint ? <p className="mt-1 text-[11px] text-[#868C98]">{hint}</p> : null}
    </div>
  );
}

export function LabStatusDot({
  status,
  className,
}: {
  status: string;
  className?: string;
}) {
  const isPositive = ["ready", "confirmed", "final", "received", "active"].includes(status);
  const isRisk = ["rejected", "cancelled"].includes(status);
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 text-xs font-medium",
        isRisk ? "text-[#B42318]" : isPositive ? "text-[#0F766E]" : "text-[#525866]",
        className,
      )}
    >
      <span
        className={cn(
          "size-1.5 shrink-0 rounded-full",
          isRisk ? "bg-[#B42318]" : isPositive ? "bg-[#0F766E]" : "bg-[#98A2B3]",
        )}
      />
      {statusLabels[status] || status}
    </span>
  );
}

export function LabFlagDot({ flag }: { flag: ResultFlag }) {
  const isCritical = flag.startsWith("critical");
  const isNormal = flag === "normal";
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 text-xs font-medium",
        isCritical ? "text-[#B42318]" : isNormal ? "text-[#0F766E]" : "text-[#111318]",
      )}
    >
      <span
        className={cn(
          "size-1.5 shrink-0 rounded-full",
          isCritical ? "bg-[#B42318]" : isNormal ? "bg-[#0F766E]" : "bg-[#525866]",
        )}
      />
      {flagLabels[flag]}
    </span>
  );
}

export function LabSlideOver({
  open,
  onClose,
  title,
  description,
  widthClass = "sm:max-w-[540px]",
  footer,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  widthClass?: string;
  footer?: ReactNode;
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

  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#111318]/30 backdrop-blur-[1px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={cn(
          "flex h-dvh w-full flex-col border-l border-[#E4E7EC] bg-white",
          widthClass,
        )}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[#EEF0F3] px-6 py-4">
          <div className="min-w-0">
            <h2 className="font-heading text-[17px] font-semibold tracking-[-0.02em] text-[#111318]">
              {title}
            </h2>
            {description ? (
              <p className="mt-0.5 text-xs text-[#525866]">{description}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="flex size-8 shrink-0 items-center justify-center rounded-lg text-[#525866] transition-colors hover:bg-[#F6F7F8] hover:text-[#111318]"
          >
            <X className="size-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer ? (
          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[#EEF0F3] bg-[#FAFBFB] px-6 py-3.5">
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
