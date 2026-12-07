import { useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  Activity,
  Box,
  Droplets,
  Fence,
  Grid3x3,
  Loader2,
  Monitor,
  NotebookPen,
  Pill,
  Scissors,
  Utensils,
  Wind,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { clinicTimezone, formatClinicDate } from "@/lib/clinic-time";

export type Navigate = (path: string) => void;
export type Option = { id: string | number; name: string; [key: string]: unknown };

export type Place = {
  id: string;
  wardId: string;
  wardName: string;
  branchId: number;
  name: string;
  placeType: string;
  status: string;
  operationalStatus: string;
  note?: string;
  hasOxygen: boolean;
  hasHeating: boolean;
  isIsolation: boolean;
  maxWeight: number | null;
  admissionId: string | null;
  admissionNumber: number | null;
  admissionStatus: string | null;
  petId: number | null;
  petName: string;
  petType: string;
  petBreed: string;
  clientName: string;
  careLevel: string | null;
  doctorName: string;
  admittedAt: string | null;
  expectedDischargeAt: string | null;
  diagnosisSummary: string;
  overdueCount: number;
  pendingCount: number;
  nextOccurrenceAt: string | null;
  nextOccurrenceTitle: string;
  alertSeverity: string | null;
  requiresDoctor: boolean;
  unackHandoverCount: number;
  reservationId: string | null;
  reservationPetName: string;
  reservationClientName: string;
  reservationStartsAt: string | null;
  reservationEndsAt: string | null;
};

export type Ward = {
  id: string;
  branchId: number;
  branchName: string;
  name: string;
  wardType: string;
  status: string;
  operationalStatus: string;
  description?: string;
  capacity: number;
  occupied: number;
  reserved: number;
};

export type AdmissionList = {
  id: string;
  displayNumber: number;
  status: string;
  admittedAt: string;
  expectedDischargeAt: string | null;
  careLevel: string;
  petName: string;
  petType: string;
  petBreed: string;
  clientName: string;
  branchName: string;
  doctorName: string;
  placeName: string;
  wardName: string;
};

export type ShiftOccurrence = {
  id: string;
  admissionId: string;
  admissionNumber: number;
  orderId: string;
  orderType: string;
  title: string;
  instructions: string;
  medicationName: string;
  doseValue: number | null;
  doseUnit: string;
  route: string;
  priority: string;
  scheduleKind: string;
  scheduledAt: string | null;
  status: string;
  completedAt: string | null;
  completedByName: string | null;
  resultNote: string;
  deviationReason: string;
  petId: number;
  petName: string;
  petType: string;
  petBreed: string;
  clientName: string;
  careLevel: string;
  branchId: number;
  branchName: string;
  wardId: string | null;
  wardName: string | null;
  placeName: string | null;
  doctorName: string | null;
};

export type PrnOrder = {
  id: string;
  admissionId: string;
  admissionNumber: number;
  orderType: string;
  title: string;
  instructions: string;
  medicationName: string;
  doseValue: number | null;
  doseUnit: string;
  route: string;
  priority: string;
  petId: number;
  petName: string;
  petType: string;
  wardName: string | null;
  placeName: string | null;
  branchId: number;
};

export type References = {
  branches: Option[];
  staff: Option[];
  patients: Array<{
    id: number;
    alias: string;
    petType: string;
    petBreed: string;
    clientId: number;
    clientName: string;
  }>;
  services: Array<{ id: number; name: string; basePrice: number }>;
  warehouses: Array<{ id: string; name: string; branchId: number }>;
  tariffs: Array<{
    id: string;
    branchId: number;
    name: string;
    careLevel: string;
    billingMode: string;
    unitPrice: number;
  }>;
  places: Array<{ id: string; name: string; wardName: string; branchId: number }>;
  invoices: Array<{ id: number; petId: number; amount: number }>;
};

export type Detail = {
  admission: Record<string, any>;
  placements: Array<Record<string, any>>;
  responsibleHistory: Array<Record<string, any>>;
  handovers: Array<Record<string, any>>;
  orders: Array<Record<string, any>>;
  occurrences: Array<Record<string, any>>;
  observations: Array<Record<string, any>>;
  charges: Array<Record<string, any>>;
  discharges: Array<Record<string, any>>;
};

export const statusLabels: Record<string, string> = {
  admitted: "В стационаре",
  discharge_ready: "Готов к выписке",
  discharged: "Выписан",
  transferred_out: "Переведён",
  scheduled: "Запланировано",
  completed: "Выполнено",
  skipped: "Пропущено",
  cancelled: "Отменено",
  active: "Активно",
  paused: "Приостановлено",
  stopped: "Остановлено",
};

export const careLabels: Record<string, string> = {
  standard: "Стандартный уход",
  enhanced: "Усиленное наблюдение",
  intensive: "Интенсивная терапия",
};

export const isolationLabels: Record<string, string> = {
  none: "Без изоляции",
  barrier: "Барьерная изоляция",
  infectious: "Инфекционная изоляция",
};

export const orderLabels: Record<string, string> = {
  medication: "Препарат",
  procedure: "Процедура",
  nutrition: "Питание",
  monitoring: "Контроль",
};

export const observationLabels: Record<string, string> = {
  vitals: "Виталы",
  nutrition: "Питание",
  output: "Выделения",
  nursing_note: "Сестринская запись",
};

export const wardLabels: Record<string, string> = {
  general: "Общая палата",
  intensive: "Интенсивная терапия",
  infectious: "Инфекционная палата",
  quarantine: "Карантин",
};

export const placeLabels: Record<string, string> = {
  cage: "Клетка",
  box: "Бокс",
  pen: "Вольер",
  oxygen_box: "Кислородный бокс",
};

export const operationalLabels: Record<string, string> = {
  available: "Доступно",
  maintenance: "Дезинфекция",
  unavailable: "Недоступно",
};

export const eventLabels: Record<string, string> = {
  admission: "Поступление",
  transfer: "Перевод",
};

export const severityLabels: Record<string, string> = {
  normal: "Обычное",
  important: "Важное",
  critical: "Критическое",
};

export const scheduleLabels: Record<string, string> = {
  one_time: "Однократно",
  interval: "По интервалу",
  times_daily: "По часам",
  prn: "По необходимости",
};

export const labelOf = (labels: Record<string, string>, value: unknown, fallback = "Не указано") =>
  labels[String(value || "")] || fallback;

const placeIcons: Record<string, typeof Box> = {
  cage: Grid3x3,
  box: Box,
  pen: Fence,
  oxygen_box: Wind,
};

const orderIcons: Record<string, typeof Pill> = {
  medication: Pill,
  procedure: Scissors,
  nutrition: Utensils,
  monitoring: Monitor,
};

const observationIcons: Record<string, typeof Activity> = {
  vitals: Activity,
  nutrition: Utensils,
  output: Droplets,
  nursing_note: NotebookPen,
};

export function PlaceIcon({ type, className }: { type?: string; className?: string }) {
  const Icon = placeIcons[String(type || "")] || Box;
  return <Icon className={className || "size-4"} />;
}

export function OrderTypeIcon({ type, className }: { type?: string; className?: string }) {
  const Icon = orderIcons[String(type || "")] || Pill;
  return <Icon className={className || "size-4"} />;
}

export function ObservationTypeIcon({ type, className }: { type?: string; className?: string }) {
  const Icon = observationIcons[String(type || "")] || Activity;
  return <Icon className={className || "size-4"} />;
}

export async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    credentials: "same-origin",
    ...options,
    headers: { "Content-Type": "application/json", ...(options?.headers || {}) },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(body.error?.message || body.message || "Не удалось выполнить действие");
  }
  return body;
}

export const post = <T = any>(url: string, body: unknown) =>
  api<T>(url, { method: "POST", body: JSON.stringify(body) });

export const patch = <T = any>(url: string, body: unknown) =>
  api<T>(url, { method: "PATCH", body: JSON.stringify(body) });

const pluralRu = new Intl.PluralRules("ru-RU");
export function pluralizeRu(count: number, forms: [string, string, string]) {
  const cat = pluralRu.select(Math.abs(count));
  if (cat === "one") return `${count} ${forms[0]}`;
  if (cat === "few") return `${count} ${forms[1]}`;
  return `${count} ${forms[2]}`;
}

/** Local YYYY-MM-DDTHH:mm string in clinic timezone (fixes UTC+3 drift in datetime-local inputs). */
export function toLocalDateTimeInput(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("sv-SE", {
    timeZone: clinicTimezone(),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
    .formatToParts(date)
    .reduce<Record<string, string>>((acc, p) => {
      acc[p.type] = p.value;
      return acc;
    }, {});
  const hh = parts.hour === "24" ? "00" : parts.hour || "00";
  return `${parts.year}-${parts.month}-${parts.day}T${hh}:${parts.minute || "00"}`;
}

export function formatClinicTimeOnly(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const text = String(value);
  const date =
    value instanceof Date
      ? value
      : new Date(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(text) ? `${text.replace(" ", "T")}Z` : text);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: clinicTimezone(),
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function formatStayDuration(admittedAt: string | null | undefined): string {
  if (!admittedAt) return "—";
  const start = new Date(
    /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(admittedAt) ? `${admittedAt.replace(" ", "T")}Z` : admittedAt,
  );
  if (Number.isNaN(start.getTime())) return "—";
  const diffMin = Math.max(0, Math.floor((Date.now() - start.getTime()) / 60000));
  const days = Math.floor(diffMin / 1440);
  const hours = Math.floor((diffMin % 1440) / 60);
  const mins = diffMin % 60;
  if (days > 0) return `${days} дн. ${hours} ч`;
  if (hours > 0) return `${hours} ч ${mins} мин`;
  return `${mins} мин`;
}

export function relativeDay(value: string) {
  const today = formatClinicDate(new Date());
  const date = formatClinicDate(value);
  if (date === today) return "Сегодня";
  const yesterday = new Date(Date.now() - 86400000);
  if (date === formatClinicDate(yesterday)) return "Вчера";
  const tomorrow = new Date(Date.now() + 86400000);
  if (date === formatClinicDate(tomorrow)) return "Завтра";
  return date;
}

export function groupByDay<T>(
  items: T[],
  getDate: (item: T) => string | null,
): Array<{ key: string; label: string; items: T[] }> {
  const groups: Array<{ key: string; label: string; items: T[] }> = [];
  const map = new Map<string, { key: string; label: string; items: T[] }>();
  for (const item of items) {
    const at = getDate(item);
    const key = at ? formatClinicDate(at) : "__fallback__";
    const lkey = at ? relativeDay(at) : "Без даты";
    let group = map.get(key);
    if (!group) {
      group = { key, label: lkey, items: [] };
      map.set(key, group);
      groups.push(group);
    }
    group.items.push(item);
  }
  return groups;
}

export function StatusDot({
  tone = "neutral",
  children,
  className,
}: {
  tone?: "teal" | "danger" | "neutral";
  children: ReactNode;
  className?: string;
}) {
  const dotClass =
    tone === "teal"
      ? "bg-[#0F766E]"
      : tone === "danger"
        ? "bg-[#B42318]"
        : "bg-[#98A2B3]";
  const textClass =
    tone === "teal"
      ? "text-[#0F766E]"
      : tone === "danger"
        ? "text-[#B42318]"
        : "text-[#525866]";
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs font-medium", textClass, className)}>
      <span className={cn("size-1.5 shrink-0 rounded-full", dotClass)} />
      {children}
    </span>
  );
}

export function EmptyPanel({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex min-h-48 flex-col items-center justify-center rounded-xl border border-dashed border-[#D0D5DD] bg-white px-6 py-10 text-center">
      <p className="font-heading text-base font-semibold text-[#111318]">{title}</p>
      {description ? <p className="mt-1.5 max-w-md text-sm text-[#525866]">{description}</p> : null}
      {actions ? <div className="mt-4 flex flex-wrap items-center justify-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs font-medium text-[#525866]">{label}</Label>
      {children}
      {hint ? <p className="text-[11px] text-[#868C98]">{hint}</p> : null}
    </div>
  );
}

export function Pick({
  value,
  onChange,
  placeholder,
  items,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  items: Array<{ value: string; label: string }>;
  disabled?: boolean;
}) {
  const selected = items.find((item) => item.value === value);
  return (
    <Select value={value} onValueChange={(next) => onChange(String(next || ""))} disabled={disabled}>
      <SelectTrigger className="h-9 border-[#E4E7EC] bg-white text-sm text-[#111318]">
        <SelectValue placeholder={placeholder}>{selected?.label || placeholder}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function SlideOverDrawer({
  open,
  onOpenChange,
  title,
  description,
  children,
  onSubmit,
  submitLabel = "Сохранить",
  submitTone = "primary",
  busy = false,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  onSubmit: () => void;
  submitLabel?: string;
  submitTone?: "primary" | "danger";
  busy?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onOpenChange(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={title}>
      <div
        className="fixed inset-0 bg-[#111318]/30 transition-opacity"
        onClick={() => !busy && onOpenChange(false)}
      />
      <div className="relative z-10 flex h-dvh max-h-dvh w-full max-w-[460px] flex-col border-l border-[#E4E7EC] bg-white">
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[#EEF0F3] px-5 py-4">
          <div className="min-w-0">
            <h2 className="font-heading text-base font-semibold tracking-[-0.015em] text-[#111318]">{title}</h2>
            {description ? <p className="mt-0.5 text-xs text-[#525866]">{description}</p> : null}
          </div>
          <button
            type="button"
            onClick={() => !busy && onOpenChange(false)}
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-[#868C98] transition-colors hover:bg-[#F6F7F8] hover:text-[#111318]"
            aria-label="Закрыть"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <div className="grid gap-4">{children}</div>
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[#EEF0F3] bg-[#FAFBFB] px-5 py-3">
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => onOpenChange(false)}
            className="h-9 border-[#E4E7EC] bg-white text-[#111318] hover:bg-[#F6F7F8]"
          >
            Отмена
          </Button>
          <Button
            type="button"
            disabled={busy}
            onClick={onSubmit}
            className={cn(
              "h-9 text-white",
              submitTone === "danger"
                ? "bg-[#B42318] hover:bg-[#912018]"
                : "bg-[#111318] hover:bg-[#232732]",
            )}
          >
            {busy ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : null}
            {submitLabel}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
