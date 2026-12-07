import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, X } from "lucide-react";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export type VaccinationRecord = {
  id: number;
  petId: number;
  clientId: number;
  vaccineId: number;
  doctorId: number | null;
  appointmentId: number | null;
  medicalRecordId: number | null;
  stockBatchId: string | null;
  petName: string;
  petSpecies: string;
  clientName: string;
  clientPhone: string;
  vaccineName: string;
  manufacturer: string;
  vaccineDisease: string;
  vaccineSpecies: string;
  administeredAt: string;
  batchNumber: string;
  expiresAt: string | null;
  dose: string;
  administrationRoute: string;
  scheme: string;
  nextDueAt: string | null;
  contraindications: string;
  reactions: string;
  notes: string;
  status: "active" | "cancelled";
  cancellationReason: string | null;
  cancelledAt: string | null;
  doctorName: string | null;
};

export type VaccinationSummary = {
  total: number;
  active: number;
  cancelled: number;
  overdue: number;
  dueSoon: number;
  plannedReminders: number;
};

export type VaccinationReminder = {
  id: number;
  vaccinationId: number;
  petId: number;
  remindAt: string;
  status: "planned" | "sent" | "cancelled";
  petName: string;
  clientId: number;
  clientName: string;
  clientPhone: string;
  vaccineId: number;
  vaccineName: string;
  nextDueAt: string | null;
};

export type VaccineCatalogItem = {
  id: number;
  name: string;
  manufacturer: string;
  species: string;
  disease: string;
  defaultScheme: string;
  defaultIntervalDays: number | null;
  serviceId: number | null;
  serviceName: string;
  status: "active" | "archived";
  usageCount: number;
};

export type WarehouseBatchOption = {
  id: string;
  itemId: string;
  itemName: string;
  categoryName: string;
  batchNumber: string;
  serialNumber: string;
  expiresAt: string | null;
  unit: string;
  availableQuantity: number;
  recommended: boolean;
};

export type VaccinationOptions = {
  vaccines: Array<{
    id: number;
    name: string;
    manufacturer: string;
    species: string;
    disease: string;
    defaultScheme: string;
    defaultIntervalDays: number | null;
    serviceId: number | null;
  }>;
  pets: Array<{
    id: number;
    alias: string;
    species: string;
    clientName: string;
  }>;
  doctors: Array<{ id: number; name: string }>;
  warehouses: Array<{ id: string; name: string; branchId: number | null }>;
  services: Array<{ id: number; name: string }>;
};

export type VaccinationFormState = {
  vaccineId: number;
  petId: number;
  doctorId: number;
  administeredAt: string;
  stockBatchId: string;
  batchNumber: string;
  expiresAt: string;
  dose: string;
  administrationRoute: string;
  scheme: string;
  nextDueAt: string;
  contraindications: string;
  reactions: string;
  notes: string;
  warehouseId: string;
};

export type VaccineFormState = {
  id?: number;
  name: string;
  manufacturer: string;
  species: string;
  disease: string;
  defaultScheme: string;
  defaultIntervalDays: string;
  serviceId: number;
};

export async function vacApi<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    credentials: "same-origin",
    headers: {
      ...(options?.body ? { "Content-Type": "application/json" } : {}),
      ...(options?.headers || {}),
    },
    ...options,
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(body.error || body.message || "Не удалось выполнить запрос");
  }
  return body;
}

export function vacJson(method: "POST" | "PATCH", body: unknown): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

const pluralRulesRu = new Intl.PluralRules("ru-RU");
export function pluralizeRu(count: number, forms: [string, string, string]): string {
  const cat = pluralRulesRu.select(Math.abs(count));
  if (cat === "one") return `${count} ${forms[0]}`;
  if (cat === "few") return `${count} ${forms[1]}`;
  return `${count} ${forms[2]}`;
}

export function localTodayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function localDateTimeNow(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function addDaysToIsoDate(baseDateTime: string, days: number): string {
  const base = new Date(baseDateTime || Date.now());
  if (Number.isNaN(base.getTime())) return "";
  base.setDate(base.getDate() + days);
  return `${base.getFullYear()}-${String(base.getMonth() + 1).padStart(2, "0")}-${String(base.getDate()).padStart(2, "0")}`;
}

export function daysUntilDate(isoDate: string | null | undefined): number | null {
  if (!isoDate) return null;
  const clean = String(isoDate).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return null;
  const [ty, tm, td] = localTodayIso().split("-").map(Number);
  const [y, m, d] = clean.split("-").map(Number);
  const todayMs = Date.UTC(ty, tm - 1, td);
  const targetMs = Date.UTC(y, m - 1, d);
  return Math.round((targetMs - todayMs) / 86400000);
}

const SPECIES_LABELS: Record<string, string> = {
  dog: "Собаки",
  cat: "Кошки",
  bird: "Птицы",
  reptile: "Рептилии",
  rodent: "Грызуны",
  rabbit: "Кролики",
  ferret: "Хорьки",
  other: "Другие",
  all: "Все виды",
};

export function formatSpeciesLabel(raw: string | null | undefined): string {
  const value = String(raw || "").trim();
  if (!value) return "—";
  const mapped = SPECIES_LABELS[value.toLowerCase()];
  return mapped || value;
}

export function createEmptyVaccinationForm(
  warehouseId = "",
  overrides?: Partial<VaccinationFormState>,
): VaccinationFormState {
  return {
    vaccineId: 0,
    petId: 0,
    doctorId: 0,
    administeredAt: localDateTimeNow(),
    stockBatchId: "",
    batchNumber: "",
    expiresAt: "",
    dose: "1 доза (1 мл)",
    administrationRoute: "подкожно",
    scheme: "",
    nextDueAt: "",
    contraindications: "",
    reactions: "",
    notes: "",
    warehouseId,
    ...overrides,
  };
}

export function createEmptyVaccineForm(item?: VaccineCatalogItem | null): VaccineFormState {
  if (!item) {
    return {
      name: "",
      manufacturer: "",
      species: "",
      disease: "",
      defaultScheme: "",
      defaultIntervalDays: "365",
      serviceId: 0,
    };
  }
  return {
    id: item.id,
    name: item.name,
    manufacturer: item.manufacturer || "",
    species: formatSpeciesLabel(item.species) === "—" ? "" : formatSpeciesLabel(item.species),
    disease: item.disease || "",
    defaultScheme: item.defaultScheme || "",
    defaultIntervalDays: item.defaultIntervalDays ? String(item.defaultIntervalDays) : "",
    serviceId: item.serviceId || 0,
  };
}

export function VacStatusDot({
  tone,
  label,
  className,
}: {
  tone: "positive" | "risk" | "neutral";
  label: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 text-xs font-medium",
        tone === "positive"
          ? "text-[#0F766E]"
          : tone === "risk"
            ? "text-[#B42318]"
            : "text-[#525866]",
        className,
      )}
    >
      <span
        className={cn(
          "size-1.5 shrink-0 rounded-full",
          tone === "positive"
            ? "bg-[#0F766E]"
            : tone === "risk"
              ? "bg-[#B42318]"
              : "bg-[#98A2B3]",
        )}
      />
      {label}
    </span>
  );
}

export function VacField({
  label,
  hint,
  required,
  className,
  children,
}: {
  label: string;
  hint?: string;
  required?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={className}>
      <Label className="mb-1.5 block text-xs font-medium text-[#525866]">
        {label}
        {required ? <span className="ml-0.5 text-[#B42318]">*</span> : null}
      </Label>
      {children}
      {hint ? <p className="mt-1 text-[11px] text-[#868C98]">{hint}</p> : null}
    </div>
  );
}

export type VacSelectOption = {
  value: string;
  label: string;
  hint?: string;
  group?: string;
};

export function VacSelect({
  value,
  onChange,
  options,
  placeholder = "Выберите...",
  ariaLabel,
  className,
  disabled,
  align = "left",
}: {
  value: string;
  onChange: (value: string) => void;
  options: VacSelectOption[];
  placeholder?: string;
  ariaLabel: string;
  className?: string;
  disabled?: boolean;
  align?: "left" | "right";
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const selected = options.find((opt) => opt.value === value);

  useEffect(() => {
    if (!open) return;
    const onOutside = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  const grouped: Array<{ group: string | null; items: VacSelectOption[] }> = [];
  for (const opt of options) {
    const g = opt.group || null;
    const last = grouped[grouped.length - 1];
    if (last && last.group === g) {
      last.items.push(opt);
    } else {
      grouped.push({ group: g, items: [opt] });
    }
  }

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      <button
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        disabled={disabled}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        className={cn(
          "flex h-9 w-full items-center justify-between gap-2 rounded-lg border border-[#E4E7EC] bg-white px-3 text-left text-sm transition-colors hover:border-[#D0D5DD] focus:border-[#111318] focus:outline-none disabled:cursor-not-allowed disabled:bg-[#F6F7F8] disabled:text-[#868C98]",
          open && "border-[#111318]",
        )}
      >
        <span className={cn("truncate", selected ? "text-[#111318]" : "text-[#868C98]")}>
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown
          className={cn(
            "size-4 shrink-0 text-[#868C98] transition-transform",
            open && "rotate-180 text-[#111318]",
          )}
        />
      </button>

      {open ? (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className={cn(
            "absolute top-full z-[120] mt-1 max-h-64 min-w-full overflow-y-auto rounded-[10px] border border-[#E4E7EC] bg-white p-1 shadow-[0_8px_24px_-4px_rgba(17,19,24,0.12)]",
            align === "right" ? "right-0" : "left-0",
          )}
        >
          {grouped.map((section, idx) => (
            <div key={section.group || `g-${idx}`}>
              {section.group ? (
                <div className="px-2.5 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-[0.05em] text-[#868C98]">
                  {section.group}
                </div>
              ) : null}
              {section.items.map((opt) => {
                const isSelected = opt.value === value;
                return (
                  <button
                    key={opt.value || "__empty"}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                    }}
                    className={cn(
                      "flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-[13px] transition-colors",
                      isSelected
                        ? "bg-[#E6F4F2]/70 font-medium text-[#0F766E]"
                        : "text-[#111318] hover:bg-[#F6F7F8]",
                    )}
                  >
                    <div className="min-w-0">
                      <div className="truncate">{opt.label}</div>
                      {opt.hint ? (
                        <div className="truncate text-[11px] text-[#868C98] tabular-nums">
                          {opt.hint}
                        </div>
                      ) : null}
                    </div>
                    {isSelected ? <Check className="size-3.5 shrink-0 text-[#0F766E]" /> : null}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function VacSlideOver({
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
          "flex h-dvh max-h-dvh w-full flex-col border-l border-[#E4E7EC] bg-white",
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
