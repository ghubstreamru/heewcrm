import { Children, isValidElement, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  Check,
  ChevronDown,
  GitMerge,
  Loader2,
  Plus,
  Search,
  Send,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import {
  channelLabels,
  cleanDoctorName,
  formatDateTimeRu,
  pluralWithCount,
  purposeLabels,
  toLocalDateTimeInput,
  type CommunicationTemplate,
  type ConfirmationIssue,
  type DuplicateGroup,
  type FollowUpItem,
  type IntegrationStatus,
  type ReferenceOption,
  type WaitlistItem,
} from "./client-operations-types";

/* ─── Shared Slide-Over Drawer (Portal, h-dvh, sticky footer) ─────────────── */

function SlideOverDrawer({
  open,
  onClose,
  title,
  subtitle,
  widthClass = "max-w-[500px]",
  footer,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  widthClass?: string;
  footer?: ReactNode;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    window.dispatchEvent(new CustomEvent("heew:close-copilot"));
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#111318]/35"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className={cn(
          "flex h-dvh max-h-dvh w-full flex-col border-l border-[#E4E7EC] bg-white text-[#111318]",
          widthClass,
        )}
      >
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-[#EEF0F3] px-5 py-4">
          <div className="min-w-0">
            <h2
              className="truncate text-[17px] font-semibold tracking-[-0.02em] text-[#111318]"
              style={{ fontFamily: "var(--font-heading)" }}
            >
              {title}
            </h2>
            {subtitle && (
              <p className="mt-0.5 text-[12.5px] leading-snug text-[#525866]">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть панель"
            className="grid size-8 shrink-0 place-items-center rounded-md border border-transparent text-[#525866] transition-colors hover:border-[#E4E7EC] hover:bg-[#FAFBFB] hover:text-[#111318]"
          >
            <X className="size-4" />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>

        {footer && (
          <footer className="flex shrink-0 items-center justify-end gap-2 border-t border-[#EEF0F3] bg-[#FAFBFB] px-5 py-3.5">
            {footer}
          </footer>
        )}
      </div>
    </div>,
    document.body,
  );
}

/* ─── Uniform Custom Select (zero native triangles, exact centering) ──────── */

export function StyledSelect({
  value,
  onChange,
  disabled,
  id,
  ariaLabel,
  size = "md",
  className,
  children,
}: {
  value: string | number;
  onChange: (value: string) => void;
  disabled?: boolean;
  id?: string;
  ariaLabel?: string;
  size?: "sm" | "md";
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const options = useMemo(() => {
    const items: Array<{ value: string; label: string; disabled?: boolean }> = [];
    Children.forEach(children, (child) => {
      if (!isValidElement(child)) return;
      const props = child.props as { value?: string | number; children?: ReactNode; disabled?: boolean };
      const rawVal = props.value !== undefined ? String(props.value) : "";
      const rawLabel =
        typeof props.children === "string" || typeof props.children === "number"
          ? String(props.children)
          : Children.toArray(props.children)
              .map((part) => (typeof part === "string" || typeof part === "number" ? String(part) : ""))
              .join("");
      items.push({ value: rawVal, label: rawLabel.trim(), disabled: Boolean(props.disabled) });
    });
    return items;
  }, [children]);

  const currentValue = String(value ?? "");
  const selected = options.find((opt) => opt.value === currentValue) || options[0];

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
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
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      <button
        id={id}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        className={cn(
          "flex w-full items-center justify-between gap-2 rounded-md border border-[#E4E7EC] bg-white px-3 text-left transition-colors focus:border-[#111318] focus:outline-none disabled:cursor-not-allowed disabled:bg-[#F6F7F8] disabled:text-[#868C98]",
          size === "sm" ? "h-8 text-[12.5px]" : "h-9 text-[13px]",
          selected?.value === "" ? "text-[#525866]" : "text-[#111318]",
        )}
      >
        <span className="min-w-0 flex-1 truncate">{selected?.label || "Выберите..."}</span>
        <ChevronDown
          className={cn(
            "size-3.5 shrink-0 text-[#868C98] transition-transform",
            open && "rotate-180",
          )}
        />
      </button>

      {open && !disabled && (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className="absolute left-0 right-0 z-[120] mt-1 max-h-60 overflow-y-auto rounded-[10px] border border-[#E4E7EC] bg-white p-1 shadow-[0_8px_24px_-4px_rgba(17,19,24,0.12)]"
        >
          {options.map((opt, idx) => {
            const isSelected = opt.value === currentValue;
            return (
              <button
                key={`${opt.value}-${idx}`}
                type="button"
                role="option"
                aria-selected={isSelected}
                disabled={opt.disabled}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={cn(
                  "flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-[13px] transition-colors hover:bg-[#F6F7F8] disabled:cursor-not-allowed disabled:opacity-45",
                  isSelected
                    ? "bg-[#E6F4F2]/70 font-medium text-[#0F766E]"
                    : "text-[#111318]",
                )}
              >
                <span className="truncate">{opt.label}</span>
                {isSelected && <Check className="size-3.5 shrink-0 text-[#0F766E]" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

const INPUT_CLASS =
  "h-9 w-full rounded-md border border-[#E4E7EC] bg-white px-3 text-[13px] text-[#111318] placeholder:text-[#868C98] transition-colors focus:border-[#111318] focus:outline-none disabled:bg-[#F6F7F8] disabled:text-[#868C98]";
const TEXTAREA_CLASS =
  "w-full rounded-md border border-[#E4E7EC] bg-white px-3 py-2 text-[13px] leading-relaxed text-[#111318] placeholder:text-[#868C98] transition-colors focus:border-[#111318] focus:outline-none";
const LABEL_CLASS = "mb-1.5 block text-[12px] font-medium text-[#525866]";
const PRIMARY_BTN =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-md bg-[#111318] px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-[#232732] disabled:cursor-not-allowed disabled:opacity-50";
const SECONDARY_BTN =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-[#E4E7EC] bg-white px-3.5 text-[13px] font-medium text-[#111318] transition-colors hover:bg-[#FAFBFB] disabled:cursor-not-allowed disabled:opacity-50";

/* ─── Client + Pet Search Picker ──────────────────────────────────────────── */

type PickedClient = {
  id: number;
  fullName: string;
  phone: string;
  email: string;
};

type PickedPet = {
  id: number;
  alias: string;
};

function ClientPetPicker({
  clientId,
  petId,
  requirePet,
  onSelectClient,
  onSelectPet,
}: {
  clientId: number | null;
  petId: number | null;
  requirePet?: boolean;
  onSelectClient: (client: PickedClient | null) => void;
  onSelectPet: (petId: number | null) => void;
}) {
  const [query, setQuery] = useState("");
  const [clients, setClients] = useState<PickedClient[]>([]);
  const [loadingClients, setLoadingClients] = useState(false);
  const [pets, setPets] = useState<PickedPet[]>([]);
  const [loadingPets, setLoadingPets] = useState(false);

  const searchClients = useCallback(async (q: string) => {
    setLoadingClients(true);
    try {
      const url = `/api/clients?limit=25${q.trim() ? `&query=${encodeURIComponent(q.trim())}` : ""}`;
      const res = await fetch(url, { credentials: "same-origin" });
      if (!res.ok) return;
      const body = await res.json();
      const rows = Array.isArray(body.clients)
        ? body.clients
        : Array.isArray(body.items)
          ? body.items
          : [];
      setClients(
        rows.map((row: Record<string, unknown>) => ({
          id: Number(row.id),
          fullName: String(row.fullName || row.full_name || "Без имени"),
          phone: String(row.phone || ""),
          email: String(row.email || ""),
        })),
      );
    } finally {
      setLoadingClients(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void searchClients(query), 200);
    return () => window.clearTimeout(timer);
  }, [query, searchClients]);

  useEffect(() => {
    if (!clientId) {
      setPets([]);
      return;
    }
    let active = true;
    setLoadingPets(true);
    fetch(`/api/clients/${clientId}`, { credentials: "same-origin" })
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => {
        if (!active || !body) return;
        const list = Array.isArray(body.pets) ? body.pets : [];
        const mapped = list.map((p: Record<string, unknown>) => ({
          id: Number(p.id),
          alias: String(p.alias || p.name || `Питомец #${p.id}`),
        }));
        setPets(mapped);
        if (mapped.length === 1 && !petId) onSelectPet(mapped[0].id);
      })
      .finally(() => {
        if (active) setLoadingPets(false);
      });
    return () => {
      active = false;
    };
  }, [clientId, petId, onSelectPet]);

  return (
    <div className="space-y-3">
      <div>
        <label className={LABEL_CLASS}>Клиент</label>
        <div className="relative mb-2">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[#868C98]" />
          <input
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Поиск по имени или телефону..."
            className={cn(INPUT_CLASS, "pl-8")}
          />
        </div>
        <StyledSelect
          ariaLabel="Выбор клиента"
          value={clientId ?? ""}
          onChange={(val) => {
            const id = Number(val) || null;
            const found = clients.find((item) => item.id === id) || null;
            onSelectClient(found);
            onSelectPet(null);
          }}
        >
          <option value="">
            {loadingClients ? "Загрузка списка клиентов..." : "Выберите клиента"}
          </option>
          {clients.map((item) => (
            <option key={item.id} value={item.id}>
              {item.fullName}
              {item.phone ? ` · ${item.phone}` : ""}
            </option>
          ))}
        </StyledSelect>
      </div>

      <div>
        <label className={LABEL_CLASS}>
          Питомец {requirePet ? "" : "(необязательно)"}
        </label>
        <StyledSelect
          ariaLabel="Выбор питомца"
          value={petId ?? ""}
          disabled={!clientId || loadingPets}
          onChange={(val) => onSelectPet(Number(val) || null)}
        >
          <option value="">
            {!clientId
              ? "Сначала выберите клиента"
              : loadingPets
                ? "Загрузка питомцев..."
                : pets.length
                  ? "Выберите питомца"
                  : "У клиента нет активных питомцев"}
          </option>
          {pets.map((item) => (
            <option key={item.id} value={item.id}>
              {item.alias}
            </option>
          ))}
        </StyledSelect>
      </div>
    </div>
  );
}

/* ─── 1. Compose / Send Reminder Drawer ───────────────────────────────────── */

export type ComposeTarget = {
  appointment?: ConfirmationIssue;
  clientId?: number;
  clientName?: string;
  clientPhone?: string;
  clientEmail?: string;
  petId?: number | null;
  petName?: string;
};

type MessagePreviewDto = {
  id: string;
  clientName: string;
  petName: string;
  channel: string;
  purpose: string;
  recipient: string;
  subject: string;
  body: string;
};

export function ComposeMessageDrawer({
  open,
  target,
  templates,
  integration,
  navigate,
  onClose,
  onSent,
}: {
  open: boolean;
  target: ComposeTarget | null;
  templates: CommunicationTemplate[];
  integration?: IntegrationStatus;
  navigate?: (path: string) => void;
  onClose: () => void;
  onSent: () => Promise<void>;
}) {
  const activeTemplates = useMemo(
    () => templates.filter((item) => item.status === "active"),
    [templates],
  );
  const [clientId, setClientId] = useState<number | null>(null);
  const [clientMeta, setClientMeta] = useState<PickedClient | null>(null);
  const [petId, setPetId] = useState<number | null>(null);
  const [channel, setChannel] = useState<"sms" | "email">("sms");
  const [purpose, setPurpose] = useState<"service" | "marketing" | "legal">("service");
  const [templateId, setTemplateId] = useState<string>("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [preview, setPreview] = useState<MessagePreviewDto | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [sending, setSending] = useState(false);
  const [formError, setFormError] = useState("");

  useEffect(() => {
    if (!open) return;
    setPreview(null);
    setFormError("");
    setTemplateId("");
    const appt = target?.appointment;
    if (appt) {
      setClientId(appt.clientId ?? null);
      setClientMeta(
        appt.clientId
          ? {
              id: appt.clientId,
              fullName: appt.clientName,
              phone: appt.clientPhone || "",
              email: appt.clientEmail || "",
            }
          : null,
      );
      setPetId(appt.petId ?? null);
      setChannel(appt.clientPhone ? "sms" : appt.clientEmail ? "email" : "sms");
      setPurpose("service");
      setSubject(`Напоминание о приёме — ${appt.petName}`);
      setBody(
        `Здравствуйте, {{client.name}}! Напоминаем о приёме для {{pet.name}} {{appointment.date}}${appt.branchName ? ` (${appt.branchName})` : ""}. Подтвердите, пожалуйста, визит.`,
      );
    } else if (target?.clientId) {
      setClientId(target.clientId);
      setClientMeta({
        id: target.clientId,
        fullName: target.clientName || "",
        phone: target.clientPhone || "",
        email: target.clientEmail || "",
      });
      setPetId(target.petId ?? null);
      setChannel("sms");
      setPurpose("service");
      setSubject("");
      setBody("");
    } else {
      setClientId(null);
      setClientMeta(null);
      setPetId(null);
      setChannel("sms");
      setPurpose("service");
      setSubject("");
      setBody("");
    }
  }, [open, target]);

  const applyTemplate = (idStr: string) => {
    setTemplateId(idStr);
    setPreview(null);
    const tpl = activeTemplates.find((item) => String(item.id) === idStr);
    if (!tpl) return;
    if (tpl.channel === "sms" || tpl.channel === "email") setChannel(tpl.channel);
    setPurpose(tpl.purpose);
    setSubject(tpl.subject || "");
    setBody(tpl.body || "");
  };

  const buildPreview = async () => {
    if (!clientId) {
      setFormError("Выберите клиента для отправки.");
      return;
    }
    if (!body.trim()) {
      setFormError("Введите текст сообщения.");
      return;
    }
    setPreviewing(true);
    setFormError("");
    try {
      const response = await fetch("/api/client-operations/messages/preview", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientId,
          petId: petId || undefined,
          appointmentId: target?.appointment?.id || undefined,
          templateId: templateId ? Number(templateId) : undefined,
          channel,
          purpose,
          subject: channel === "email" ? subject : undefined,
          body,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setFormError(data.message || data.error || "Не удалось подготовить предпросмотр");
        return;
      }
      setPreview(data.preview);
    } finally {
      setPreviewing(false);
    }
  };

  const sendMessage = async () => {
    if (!preview) return;
    setSending(true);
    setFormError("");
    try {
      const response = await fetch("/api/client-operations/messages/send", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          previewId: preview.id,
          idempotencyKey: `ui-msg-${preview.id}`,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setFormError(data.message || data.error || "Не удалось отправить сообщение");
        return;
      }
      toast.success("Сообщение поставлено в отправку");
      await onSent();
      onClose();
    } finally {
      setSending(false);
    }
  };

  const channelReady =
    channel === "sms" ? Boolean(integration?.smsEnabled) : Boolean(integration?.emailEnabled);

  return (
    <SlideOverDrawer
      open={open}
      onClose={onClose}
      title={target?.appointment ? "Отправить напоминание о приёме" : "Написать клиенту"}
      subtitle={
        target?.appointment
          ? `${target.appointment.clientName} · ${target.appointment.petName} · ${formatDateTimeRu(target.appointment.appointmentAt)}`
          : "Проверка согласия и предпросмотр текста перед отправкой."
      }
      footer={
        <>
          <button type="button" onClick={onClose} className={SECONDARY_BTN}>
            Отмена
          </button>
          {!preview ? (
            <button
              type="button"
              onClick={() => void buildPreview()}
              disabled={previewing || !clientId || !body.trim()}
              className={PRIMARY_BTN}
            >
              {previewing && <Loader2 className="size-3.5 animate-spin" />}
              Проверить и подготовить
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setPreview(null)}
                className={SECONDARY_BTN}
                disabled={sending}
              >
                Изменить текст
              </button>
              <button
                type="button"
                onClick={() => void sendMessage()}
                disabled={sending}
                className={PRIMARY_BTN}
              >
                {sending ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Send className="size-3.5" />
                )}
                Отправить {channelLabels[preview.channel]}
              </button>
            </>
          )}
        </>
      }
    >
      <div className="space-y-4">
        {integration && !channelReady && (
          <div className="rounded-md border border-[#E4E7EC] bg-[#FAFBFB] px-3.5 py-3 text-[12.5px] text-[#525866]">
            <p className="font-medium text-[#111318]">
              Канал {channelLabels[channel]} сейчас не подключён в UniSender
            </p>
            <p className="mt-1">
              Вы можете подготовить предпросмотр и проверить согласие клиента, но реальная отправка потребует настройки провайдера.
            </p>
            {navigate && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  navigate("/settings/integrations");
                }}
                className="mt-2 font-medium text-[#0F766E] hover:underline"
              >
                Открыть настройки интеграций
              </button>
            )}
          </div>
        )}

        {target?.appointment ? (
          <div className="rounded-md border border-[#EEF0F3] bg-[#FAFBFB] px-3.5 py-2.5 text-[12.5px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-[#111318]">
                {target.appointment.clientName} · {target.appointment.petName}
              </span>
              <span className="tabular-nums text-[#525866]">
                {target.appointment.clientPhone || target.appointment.clientEmail || "Нет контактов"}
              </span>
            </div>
            {(target.appointment.doctorName || target.appointment.branchName) && (
              <p className="mt-1 text-[#868C98]">
                {[cleanDoctorName(target.appointment.doctorName), target.appointment.branchName]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            )}
          </div>
        ) : (
          <ClientPetPicker
            clientId={clientId}
            petId={petId}
            onSelectClient={(picked) => {
              setClientId(picked?.id ?? null);
              setClientMeta(picked);
              setPreview(null);
            }}
            onSelectPet={(id) => {
              setPetId(id);
              setPreview(null);
            }}
          />
        )}

        {clientMeta && (
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-[#525866]">
            <span>
              Телефон:{" "}
              <strong className="font-medium tabular-nums text-[#111318]">
                {clientMeta.phone || "не указан"}
              </strong>
            </span>
            <span>
              Email:{" "}
              <strong className="font-medium text-[#111318]">
                {clientMeta.email || "не указан"}
              </strong>
            </span>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={LABEL_CLASS}>Канал</label>
            <StyledSelect
              ariaLabel="Канал отправки"
              value={channel}
              onChange={(val) => {
                setChannel(val as "sms" | "email");
                setPreview(null);
              }}
            >
              <option value="sms">SMS</option>
              <option value="email">Email</option>
            </StyledSelect>
          </div>
          <div>
            <label className={LABEL_CLASS}>Цель сообщения</label>
            <StyledSelect
              ariaLabel="Цель сообщения"
              value={purpose}
              onChange={(val) => {
                setPurpose(val as "service" | "marketing" | "legal");
                setPreview(null);
              }}
            >
              <option value="service">Сервисное (напоминание)</option>
              <option value="marketing">Маркетинг</option>
              <option value="legal">Юридическое</option>
            </StyledSelect>
          </div>
        </div>

        {activeTemplates.length > 0 && (
          <div>
            <label className={LABEL_CLASS}>Шаблон (необязательно)</label>
            <StyledSelect
              ariaLabel="Шаблон сообщения"
              value={templateId}
              onChange={applyTemplate}
            >
              <option value="">Без шаблона</option>
              {activeTemplates.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.name} ({channelLabels[tpl.channel] || tpl.channel})
                </option>
              ))}
            </StyledSelect>
          </div>
        )}

        {channel === "email" && (
          <div>
            <label className={LABEL_CLASS}>Тема письма</label>
            <input
              type="text"
              value={subject}
              onChange={(event) => {
                setSubject(event.target.value);
                setPreview(null);
              }}
              placeholder="Напоминание о приёме"
              className={INPUT_CLASS}
            />
          </div>
        )}

        <div>
          <label className={LABEL_CLASS}>Текст сообщения</label>
          <textarea
            rows={4}
            value={body}
            onChange={(event) => {
              setBody(event.target.value);
              setPreview(null);
            }}
            placeholder="Введите текст. Доступны переменные {{client.name}}, {{pet.name}}, {{appointment.date}}, {{clinic.name}}"
            className={TEXTAREA_CLASS}
          />
          <p className="mt-1 text-[11.5px] text-[#868C98]">
            Переменные подставляются автоматически при предпросмотре.
          </p>
        </div>

        {formError && (
          <div className="flex items-start gap-2 rounded-md border border-[#FECDCA] bg-[#FEF3F2] px-3 py-2.5 text-[12.5px] text-[#B42318]">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <span>{formError}</span>
          </div>
        )}

        {preview && (
          <div className="rounded-md border border-[#0F766E]/30 bg-[#E6F4F2]/40 p-3.5">
            <div className="flex items-center justify-between gap-2 text-[12px] font-medium text-[#0F766E]">
              <span>Предпросмотр готов · согласие подтверждено</span>
              <span className="tabular-nums">{preview.recipient}</span>
            </div>
            {preview.subject && (
              <p className="mt-2 text-[12.5px] font-medium text-[#111318]">
                Тема: {preview.subject}
              </p>
            )}
            <p className="mt-1.5 whitespace-pre-wrap text-[13px] leading-relaxed text-[#111318]">
              {preview.body}
            </p>
          </div>
        )}
      </div>
    </SlideOverDrawer>
  );
}

/* ─── 2. Templates Management Drawer ──────────────────────────────────────── */

const TEMPLATE_VARIABLES = [
  { token: "{{client.name}}", label: "Имя клиента" },
  { token: "{{pet.name}}", label: "Кличка питомца" },
  { token: "{{appointment.date}}", label: "Дата приёма" },
  { token: "{{appointment.reason}}", label: "Причина" },
  { token: "{{clinic.name}}", label: "Клиника" },
];

export function TemplatesDrawer({
  open,
  templates,
  canManage,
  onClose,
  onChanged,
}: {
  open: boolean;
  templates: CommunicationTemplate[];
  canManage: boolean;
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [channel, setChannel] = useState<"sms" | "email">("sms");
  const [purpose, setPurpose] = useState<"service" | "marketing" | "legal">("service");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);

  const resetForm = () => {
    setName("");
    setChannel("sms");
    setPurpose("service");
    setSubject("");
    setBody("");
    setCreating(false);
  };

  const handleCreate = async () => {
    if (!name.trim() || !body.trim()) {
      toast.error("Заполните название и текст шаблона");
      return;
    }
    setSaving(true);
    try {
      const response = await fetch("/api/client-operations/templates", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          channel,
          purpose,
          subject: channel === "email" ? subject.trim() : "",
          body: body.trim(),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        toast.error(data.message || data.error || "Не удалось создать шаблон");
        return;
      }
      toast.success("Шаблон создан");
      resetForm();
      await onChanged();
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (tpl: CommunicationTemplate) => {
    setBusyId(tpl.id);
    try {
      const nextStatus = tpl.status === "active" ? "archived" : "active";
      const response = await fetch(`/api/client-operations/templates/${tpl.id}`, {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!response.ok) {
        toast.error("Не удалось изменить статус шаблона");
        return;
      }
      toast.success(nextStatus === "archived" ? "Шаблон архивирован" : "Шаблон восстановлен");
      await onChanged();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <SlideOverDrawer
      open={open}
      onClose={onClose}
      title="Шаблоны сообщений"
      subtitle="Готовые тексты для напоминаний о приёмах и повторных контактов."
      widthClass="max-w-[540px]"
      footer={
        creating ? (
          <>
            <button type="button" onClick={resetForm} className={SECONDARY_BTN}>
              Отмена
            </button>
            <button
              type="button"
              onClick={() => void handleCreate()}
              disabled={saving}
              className={PRIMARY_BTN}
            >
              {saving && <Loader2 className="size-3.5 animate-spin" />}
              Сохранить шаблон
            </button>
          </>
        ) : (
          <>
            <button type="button" onClick={onClose} className={SECONDARY_BTN}>
              Закрыть
            </button>
            {canManage && (
              <button
                type="button"
                onClick={() => setCreating(true)}
                className={PRIMARY_BTN}
              >
                <Plus className="size-3.5" />
                Новый шаблон
              </button>
            )}
          </>
        )
      }
    >
      {creating ? (
        <div className="space-y-4">
          <div>
            <label className={LABEL_CLASS}>Название шаблона</label>
            <input
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Напоминание за сутки до приёма"
              className={INPUT_CLASS}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={LABEL_CLASS}>Канал</label>
              <StyledSelect
                ariaLabel="Канал шаблона"
                value={channel}
                onChange={(val) => setChannel(val as "sms" | "email")}
              >
                <option value="sms">SMS</option>
                <option value="email">Email</option>
              </StyledSelect>
            </div>
            <div>
              <label className={LABEL_CLASS}>Назначение</label>
              <StyledSelect
                ariaLabel="Назначение шаблона"
                value={purpose}
                onChange={(val) => setPurpose(val as "service" | "marketing" | "legal")}
              >
                <option value="service">Сервисное</option>
                <option value="marketing">Маркетинг</option>
                <option value="legal">Юридическое</option>
              </StyledSelect>
            </div>
          </div>
          {channel === "email" && (
            <div>
              <label className={LABEL_CLASS}>Тема письма</label>
              <input
                type="text"
                value={subject}
                onChange={(event) => setSubject(event.target.value)}
                placeholder="Напоминание о визите в {{clinic.name}}"
                className={INPUT_CLASS}
              />
            </div>
          )}
          <div>
            <label className={LABEL_CLASS}>Текст шаблона</label>
            <textarea
              rows={4}
              value={body}
              onChange={(event) => setBody(event.target.value)}
              placeholder="Здравствуйте, {{client.name}}! Ждём вас с {{pet.name}} {{appointment.date}}."
              className={TEXTAREA_CLASS}
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {TEMPLATE_VARIABLES.map((v) => (
                <button
                  key={v.token}
                  type="button"
                  onClick={() => setBody((prev) => `${prev}${prev && !prev.endsWith(" ") ? " " : ""}${v.token}`)}
                  className="rounded border border-[#E4E7EC] bg-[#FAFBFB] px-2 py-0.5 text-[11px] text-[#525866] transition-colors hover:border-[#111318] hover:text-[#111318]"
                >
                  + {v.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : templates.length === 0 ? (
        <div className="py-12 text-center">
          <p className="text-[14px] font-medium text-[#111318]">Шаблонов пока нет</p>
          <p className="mt-1 text-[12.5px] text-[#525866]">
            Создайте первый шаблон напоминания, чтобы отправлять сообщения в два клика.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-[#EEF0F3] rounded-lg border border-[#E4E7EC]">
          {templates.map((tpl) => (
            <div key={tpl.id} className="px-4 py-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-[13.5px] font-medium text-[#111318]">
                      {tpl.name}
                    </span>
                    <span className="text-[11.5px] text-[#868C98]">
                      {channelLabels[tpl.channel] || tpl.channel} · {purposeLabels[tpl.purpose] || tpl.purpose}
                    </span>
                  </div>
                  {tpl.subject && (
                    <p className="mt-0.5 text-[12px] text-[#525866]">Тема: {tpl.subject}</p>
                  )}
                  <p className="mt-1 line-clamp-2 text-[12.5px] text-[#525866]">{tpl.body}</p>
                </div>
                {canManage && (
                  <button
                    type="button"
                    disabled={busyId === tpl.id}
                    onClick={() => void toggleStatus(tpl)}
                    className="shrink-0 text-[12px] font-medium text-[#525866] hover:text-[#111318] disabled:opacity-50"
                  >
                    {tpl.status === "active" ? "В архив" : "Восстановить"}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </SlideOverDrawer>
  );
}

/* ─── 3. Waitlist Drawer (Create Request OR Offer Slot) ───────────────────── */

export function WaitlistDrawer({
  open,
  mode,
  item,
  branches,
  doctors,
  onClose,
  onSaved,
}: {
  open: boolean;
  mode: "create" | "offer";
  item: WaitlistItem | null;
  branches: ReferenceOption[];
  doctors: ReferenceOption[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [clientId, setClientId] = useState<number | null>(null);
  const [petId, setPetId] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  const [windowFrom, setWindowFrom] = useState("");
  const [windowTo, setWindowTo] = useState("");
  const [priority, setPriority] = useState("1");

  const [branchId, setBranchId] = useState<string>("");
  const [doctorId, setDoctorId] = useState<string>("");
  const [appointmentAt, setAppointmentAt] = useState("");
  const [durationMinutes, setDurationMinutes] = useState("30");
  const [expiresMinutes, setExpiresMinutes] = useState("60");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  useEffect(() => {
    if (!open) return;
    setFormError("");
    const now = new Date();
    const start = new Date(now.getTime() + 2 * 3_600_000);
    const end = new Date(now.getTime() + 7 * 86_400_000);
    if (mode === "create") {
      setClientId(null);
      setPetId(null);
      setReason("");
      setWindowFrom(toLocalDateTimeInput(start));
      setWindowTo(toLocalDateTimeInput(end));
      setPriority("1");
    } else if (item) {
      setBranchId(String(item.branchIds?.[0] || branches[0]?.id || ""));
      setDoctorId(String(item.doctorIds?.[0] || doctors[0]?.id || ""));
      const minDate = Math.max(Date.now() + 3_600_000, new Date(item.windowFrom).getTime());
      setAppointmentAt(toLocalDateTimeInput(new Date(minDate)));
      setDurationMinutes("30");
      setExpiresMinutes("60");
    }
  }, [open, mode, item, branches, doctors]);

  const submit = async () => {
    setSaving(true);
    setFormError("");
    try {
      if (mode === "create") {
        if (!clientId || !petId || !reason.trim()) {
          setFormError("Выберите клиента, питомца и укажите причину обращения.");
          return;
        }
        const response = await fetch("/api/client-operations/waitlist", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            clientId,
            petId,
            reason: reason.trim(),
            windowFrom: new Date(windowFrom).toISOString(),
            windowTo: new Date(windowTo).toISOString(),
            priority: Number(priority) || 0,
          }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          setFormError(data.message || data.error || "Не удалось создать запрос");
          return;
        }
        toast.success("Запрос добавлен в лист ожидания");
      } else if (item) {
        if (!branchId || !doctorId || !appointmentAt) {
          setFormError("Выберите филиал, врача и время слота.");
          return;
        }
        const response = await fetch(`/api/client-operations/waitlist/${item.id}/offers`, {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            branchId: Number(branchId),
            doctorId: Number(doctorId),
            appointmentAt: new Date(appointmentAt).toISOString(),
            durationMinutes: Number(durationMinutes) || 30,
            expiresMinutes: Number(expiresMinutes) || 60,
          }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          setFormError(data.message || data.error || "Не удалось предложить слот");
          return;
        }
        toast.success("Слот предложен клиенту");
      }
      await onSaved();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <SlideOverDrawer
      open={open}
      onClose={onClose}
      title={mode === "create" ? "Добавить в лист ожидания" : "Предложить свободный слот"}
      subtitle={
        mode === "offer" && item
          ? `${item.clientName} · ${item.petName} · окно ${formatDateTimeRu(item.windowFrom)} — ${formatDateTimeRu(item.windowTo)}`
          : "Фиксируйте запрос пациента на освободившееся окно в расписании."
      }
      footer={
        <>
          <button type="button" onClick={onClose} className={SECONDARY_BTN}>
            Отмена
          </button>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={saving}
            className={PRIMARY_BTN}
          >
            {saving && <Loader2 className="size-3.5 animate-spin" />}
            {mode === "create" ? "Добавить запрос" : "Предложить слот"}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {mode === "create" ? (
          <>
            <ClientPetPicker
              clientId={clientId}
              petId={petId}
              requirePet
              onSelectClient={(picked) => setClientId(picked?.id ?? null)}
              onSelectPet={setPetId}
            />
            <div>
              <label className={LABEL_CLASS}>Причина визита</label>
              <input
                type="text"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder="Например: повторный осмотр хирурга"
                className={INPUT_CLASS}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={LABEL_CLASS}>Желательно с</label>
                <input
                  type="datetime-local"
                  value={windowFrom}
                  onChange={(event) => setWindowFrom(event.target.value)}
                  className={cn(INPUT_CLASS, "tabular-nums")}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Желательно до</label>
                <input
                  type="datetime-local"
                  value={windowTo}
                  onChange={(event) => setWindowTo(event.target.value)}
                  className={cn(INPUT_CLASS, "tabular-nums")}
                />
              </div>
            </div>
            <div>
              <label className={LABEL_CLASS}>Приоритет (0 — обычный, выше — срочнее)</label>
              <StyledSelect
                ariaLabel="Приоритет"
                value={priority}
                onChange={setPriority}
              >
                <option value="0">Обычный (0)</option>
                <option value="1">Повышенный (1)</option>
                <option value="2">Высокий (2)</option>
                <option value="3">Срочный (3)</option>
              </StyledSelect>
            </div>
          </>
        ) : (
          <>
            {item && (
              <div className="rounded-md border border-[#EEF0F3] bg-[#FAFBFB] px-3.5 py-2.5 text-[12.5px]">
                <p className="font-medium text-[#111318]">{item.reason}</p>
                {item.clientPhone && (
                  <p className="mt-1 tabular-nums text-[#525866]">Телефон: {item.clientPhone}</p>
                )}
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={LABEL_CLASS}>Филиал</label>
                <StyledSelect
                  ariaLabel="Филиал"
                  value={branchId}
                  onChange={setBranchId}
                >
                  <option value="">Выберите филиал</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </StyledSelect>
              </div>
              <div>
                <label className={LABEL_CLASS}>Врач</label>
                <StyledSelect
                  ariaLabel="Врач"
                  value={doctorId}
                  onChange={setDoctorId}
                >
                  <option value="">Выберите врача</option>
                  {doctors.map((d) => (
                    <option key={d.id} value={d.id}>
                      {cleanDoctorName(d.name)}
                    </option>
                  ))}
                </StyledSelect>
              </div>
            </div>
            <div>
              <label className={LABEL_CLASS}>Дата и время слота</label>
              <input
                type="datetime-local"
                value={appointmentAt}
                onChange={(event) => setAppointmentAt(event.target.value)}
                className={cn(INPUT_CLASS, "tabular-nums")}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={LABEL_CLASS}>Длительность, мин</label>
                <StyledSelect
                  ariaLabel="Длительность"
                  value={durationMinutes}
                  onChange={setDurationMinutes}
                >
                  <option value="15">15 минут</option>
                  <option value="30">30 минут</option>
                  <option value="45">45 минут</option>
                  <option value="60">60 минут</option>
                </StyledSelect>
              </div>
              <div>
                <label className={LABEL_CLASS}>Резерв слота, мин</label>
                <StyledSelect
                  ariaLabel="Срок действия предложения"
                  value={expiresMinutes}
                  onChange={setExpiresMinutes}
                >
                  <option value="30">30 минут</option>
                  <option value="60">1 час</option>
                  <option value="180">3 часа</option>
                  <option value="720">12 часов</option>
                </StyledSelect>
              </div>
            </div>
          </>
        )}

        {formError && (
          <div className="flex items-start gap-2 rounded-md border border-[#FECDCA] bg-[#FEF3F2] px-3 py-2.5 text-[12.5px] text-[#B42318]">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <span>{formError}</span>
          </div>
        )}
      </div>
    </SlideOverDrawer>
  );
}

/* ─── 4. Follow-Up Drawer (Create Plan OR Schedule Appointment) ────────────── */

export function FollowUpDrawer({
  open,
  mode,
  item,
  branches,
  doctors,
  onClose,
  onSaved,
}: {
  open: boolean;
  mode: "create" | "schedule";
  item: FollowUpItem | null;
  branches: ReferenceOption[];
  doctors: ReferenceOption[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [clientId, setClientId] = useState<number | null>(null);
  const [petId, setPetId] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  const [dueFrom, setDueFrom] = useState("");
  const [dueTo, setDueTo] = useState("");
  const [branchId, setBranchId] = useState<string>("");
  const [doctorId, setDoctorId] = useState<string>("");
  const [appointmentAt, setAppointmentAt] = useState("");
  const [durationMinutes, setDurationMinutes] = useState("30");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  useEffect(() => {
    if (!open) return;
    setFormError("");
    const now = new Date();
    if (mode === "create") {
      setClientId(null);
      setPetId(null);
      setReason("");
      setDueFrom(toLocalDateTimeInput(new Date(now.getTime() + 7 * 86_400_000)));
      setDueTo(toLocalDateTimeInput(new Date(now.getTime() + 14 * 86_400_000)));
      setBranchId(String(branches[0]?.id || ""));
      setDoctorId(String(doctors[0]?.id || ""));
    } else if (item) {
      setBranchId(String(item.preferredBranchId || branches[0]?.id || ""));
      setDoctorId(String(item.preferredDoctorId || doctors[0]?.id || ""));
      const targetTime = Math.max(Date.now() + 2 * 3_600_000, new Date(item.dueFrom).getTime());
      setAppointmentAt(toLocalDateTimeInput(new Date(targetTime)));
      setDurationMinutes("30");
    }
  }, [open, mode, item, branches, doctors]);

  const submit = async () => {
    setSaving(true);
    setFormError("");
    try {
      if (mode === "create") {
        if (!clientId || !petId || !reason.trim()) {
          setFormError("Выберите клиента, питомца и укажите причину повторного визита.");
          return;
        }
        const response = await fetch("/api/client-operations/follow-ups", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            clientId,
            petId,
            reason: reason.trim(),
            dueFrom: new Date(dueFrom).toISOString(),
            dueTo: new Date(dueTo).toISOString(),
            preferredBranchId: branchId ? Number(branchId) : undefined,
            preferredDoctorId: doctorId ? Number(doctorId) : undefined,
          }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          setFormError(data.message || data.error || "Не удалось создать план");
          return;
        }
        toast.success("План повторного визита создан");
      } else if (item) {
        if (!branchId || !doctorId || !appointmentAt) {
          setFormError("Укажите филиал, врача и время приёма.");
          return;
        }
        const response = await fetch(`/api/client-operations/follow-ups/${item.id}/schedule`, {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            branchId: Number(branchId),
            doctorId: Number(doctorId),
            appointmentAt: new Date(appointmentAt).toISOString(),
            durationMinutes: Number(durationMinutes) || 30,
          }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          setFormError(data.message || data.error || "Не удалось записать на приём");
          return;
        }
        if (data.scheduled) {
          toast.success("Повторный визит записан в расписание");
        } else {
          toast.info(`Слот не подошёл (${data.reason || "проверьте график"}) — создана задача в «Задачах»`);
        }
      }
      await onSaved();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <SlideOverDrawer
      open={open}
      onClose={onClose}
      title={mode === "create" ? "Новый план повторного визита" : "Записать на повторный визит"}
      subtitle={
        mode === "schedule" && item
          ? `${item.clientName} · ${item.petName} · ${item.reason}`
          : "Контроль возврата пациента на повторный осмотр, снятие швов или ревакцинацию."
      }
      footer={
        <>
          <button type="button" onClick={onClose} className={SECONDARY_BTN}>
            Отмена
          </button>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={saving}
            className={PRIMARY_BTN}
          >
            {saving && <Loader2 className="size-3.5 animate-spin" />}
            {mode === "create" ? "Создать план" : "Записать на приём"}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {mode === "create" ? (
          <>
            <ClientPetPicker
              clientId={clientId}
              petId={petId}
              requirePet
              onSelectClient={(picked) => setClientId(picked?.id ?? null)}
              onSelectPet={setPetId}
            />
            <div>
              <label className={LABEL_CLASS}>Причина повторного визита</label>
              <input
                type="text"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder="Например: снятие швов, контрольный анализ крови"
                className={INPUT_CLASS}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={LABEL_CLASS}>Окно с</label>
                <input
                  type="datetime-local"
                  value={dueFrom}
                  onChange={(event) => setDueFrom(event.target.value)}
                  className={cn(INPUT_CLASS, "tabular-nums")}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Окно до</label>
                <input
                  type="datetime-local"
                  value={dueTo}
                  onChange={(event) => setDueTo(event.target.value)}
                  className={cn(INPUT_CLASS, "tabular-nums")}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={LABEL_CLASS}>Предпочтительный филиал</label>
                <StyledSelect
                  ariaLabel="Предпочтительный филиал"
                  value={branchId}
                  onChange={setBranchId}
                >
                  <option value="">Любой</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </StyledSelect>
              </div>
              <div>
                <label className={LABEL_CLASS}>Предпочтительный врач</label>
                <StyledSelect
                  ariaLabel="Предпочтительный врач"
                  value={doctorId}
                  onChange={setDoctorId}
                >
                  <option value="">Любой</option>
                  {doctors.map((d) => (
                    <option key={d.id} value={d.id}>
                      {cleanDoctorName(d.name)}
                    </option>
                  ))}
                </StyledSelect>
              </div>
            </div>
          </>
        ) : (
          <>
            {item && (
              <div className="rounded-md border border-[#EEF0F3] bg-[#FAFBFB] px-3.5 py-2.5 text-[12.5px]">
                <p className="font-medium text-[#111318]">
                  Окно возврата: {formatDateTimeRu(item.dueFrom)} — {formatDateTimeRu(item.dueTo)}
                </p>
                {item.clientPhone && (
                  <p className="mt-1 tabular-nums text-[#525866]">Телефон: {item.clientPhone}</p>
                )}
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={LABEL_CLASS}>Филиал</label>
                <StyledSelect
                  ariaLabel="Филиал"
                  value={branchId}
                  onChange={setBranchId}
                >
                  <option value="">Выберите филиал</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </StyledSelect>
              </div>
              <div>
                <label className={LABEL_CLASS}>Врач</label>
                <StyledSelect
                  ariaLabel="Врач"
                  value={doctorId}
                  onChange={setDoctorId}
                >
                  <option value="">Выберите врача</option>
                  {doctors.map((d) => (
                    <option key={d.id} value={d.id}>
                      {cleanDoctorName(d.name)}
                    </option>
                  ))}
                </StyledSelect>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={LABEL_CLASS}>Дата и время приёма</label>
                <input
                  type="datetime-local"
                  value={appointmentAt}
                  onChange={(event) => setAppointmentAt(event.target.value)}
                  className={cn(INPUT_CLASS, "tabular-nums")}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Длительность</label>
                <StyledSelect
                  ariaLabel="Длительность приёма"
                  value={durationMinutes}
                  onChange={setDurationMinutes}
                >
                  <option value="15">15 минут</option>
                  <option value="30">30 минут</option>
                  <option value="45">45 минут</option>
                  <option value="60">60 минут</option>
                </StyledSelect>
              </div>
            </div>
          </>
        )}

        {formError && (
          <div className="flex items-start gap-2 rounded-md border border-[#FECDCA] bg-[#FEF3F2] px-3 py-2.5 text-[12.5px] text-[#B42318]">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <span>{formError}</span>
          </div>
        )}
      </div>
    </SlideOverDrawer>
  );
}

/* ─── 5. Merge Duplicates Drawer (Impact Preview + Confirm) ───────────────── */

type MergePreviewDto = {
  id: string;
  survivor: { id: number; name: string; phone: string; email: string };
  source: { id: number; name: string; phone: string; email: string };
  impact: { pets: number; appointments: number; invoices: number; tasks: number };
};

export function MergeDuplicatesDrawer({
  open,
  group,
  onClose,
  onMerged,
}: {
  open: boolean;
  group: DuplicateGroup | null;
  onClose: () => void;
  onMerged: () => Promise<void>;
}) {
  const clients = group?.clients || [];
  const [survivorId, setSurvivorId] = useState<string>("");
  const [sourceId, setSourceId] = useState<string>("");
  const [preview, setPreview] = useState<MergePreviewDto | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [merging, setMerging] = useState(false);
  const [formError, setFormError] = useState("");

  useEffect(() => {
    if (!open || !group) return;
    setPreview(null);
    setFormError("");
    const ids = group.ids || [];
    setSurvivorId(ids[0] ? String(ids[0]) : "");
    setSourceId(ids[1] ? String(ids[1]) : "");
  }, [open, group]);

  const loadPreview = async () => {
    if (!survivorId || !sourceId || survivorId === sourceId) {
      setFormError("Выберите две разные карточки для объединения.");
      return;
    }
    setLoadingPreview(true);
    setFormError("");
    try {
      const response = await fetch("/api/client-operations/merge/preview", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          survivorId: Number(survivorId),
          sourceId: Number(sourceId),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setFormError(data.message || data.error || "Не удалось рассчитать влияние слияния");
        return;
      }
      setPreview(data.preview);
    } finally {
      setLoadingPreview(false);
    }
  };

  const confirmMerge = async () => {
    if (!preview) return;
    setMerging(true);
    setFormError("");
    try {
      const response = await fetch("/api/client-operations/merge", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          previewId: preview.id,
          selectedValues: {},
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setFormError(data.message || data.error || "Не удалось объединить карточки");
        return;
      }
      toast.success("Карточки объединены, дубликат архивирован");
      await onMerged();
      onClose();
    } finally {
      setMerging(false);
    }
  };

  return (
    <SlideOverDrawer
      open={open}
      onClose={onClose}
      title="Объединение дублей"
      subtitle={
        group
          ? `Телефон ${group.key} · найдено ${pluralWithCount(group.count, "карточка", "карточки", "карточек")}`
          : undefined
      }
      widthClass="max-w-[540px]"
      footer={
        <>
          <button type="button" onClick={onClose} className={SECONDARY_BTN}>
            Отмена
          </button>
          {!preview ? (
            <button
              type="button"
              onClick={() => void loadPreview()}
              disabled={loadingPreview || !survivorId || !sourceId || survivorId === sourceId}
              className={PRIMARY_BTN}
            >
              {loadingPreview && <Loader2 className="size-3.5 animate-spin" />}
              Рассчитать перенос данных
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void confirmMerge()}
              disabled={merging}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md bg-[#B42318] px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-[#912018] disabled:opacity-50"
            >
              {merging ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <GitMerge className="size-3.5" />
              )}
              Подтвердить объединение
            </button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={LABEL_CLASS}>Основная карточка (останется)</label>
            <StyledSelect
              ariaLabel="Основная карточка"
              value={survivorId}
              onChange={(val) => {
                setSurvivorId(val);
                setPreview(null);
              }}
            >
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  #{c.id} {c.fullName}
                </option>
              ))}
            </StyledSelect>
          </div>
          <div>
            <label className={LABEL_CLASS}>Дубликат (будет архивирован)</label>
            <StyledSelect
              ariaLabel="Карточка дубликата"
              value={sourceId}
              onChange={(val) => {
                setSourceId(val);
                setPreview(null);
              }}
            >
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  #{c.id} {c.fullName}
                </option>
              ))}
            </StyledSelect>
          </div>
        </div>

        {clients.length > 0 && (
          <div className="divide-y divide-[#EEF0F3] rounded-lg border border-[#E4E7EC]">
            {clients.map((c) => {
              const isSurvivor = String(c.id) === survivorId;
              const isSource = String(c.id) === sourceId;
              return (
                <div key={c.id} className="px-3.5 py-2.5 text-[12.5px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-[#111318]">
                      #{c.id} {c.fullName}
                    </span>
                    {isSurvivor && (
                      <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[#0F766E]">
                        <Check className="size-3" /> Основная
                      </span>
                    )}
                    {isSource && !isSurvivor && (
                      <span className="text-[11.5px] font-medium text-[#B42318]">В архив</span>
                    )}
                  </div>
                  <p className="mt-0.5 tabular-nums text-[#525866]">
                    {[
                      c.phone || "нет телефона",
                      c.email || "нет email",
                      pluralWithCount(c.petsCount, "питомец", "питомца", "питомцев"),
                    ].join(" · ")}
                  </p>
                </div>
              );
            })}
          </div>
        )}

        {preview && (
          <div className="rounded-md border border-[#E4E7EC] bg-[#FAFBFB] p-3.5 text-[12.5px]">
            <p className="font-medium text-[#111318]">
              Из карточки «{preview.source.name}» в «{preview.survivor.name}» будут перенесены:
            </p>
            <div className="mt-2.5 grid grid-cols-2 gap-2 tabular-nums">
              <div className="rounded border border-[#EEF0F3] bg-white px-3 py-2">
                <span className="text-[#868C98]">Питомцы</span>
                <p className="text-[15px] font-semibold text-[#111318]">{preview.impact.pets}</p>
              </div>
              <div className="rounded border border-[#EEF0F3] bg-white px-3 py-2">
                <span className="text-[#868C98]">Приёмы</span>
                <p className="text-[15px] font-semibold text-[#111318]">
                  {preview.impact.appointments}
                </p>
              </div>
              <div className="rounded border border-[#EEF0F3] bg-white px-3 py-2">
                <span className="text-[#868C98]">Счета</span>
                <p className="text-[15px] font-semibold text-[#111318]">
                  {preview.impact.invoices}
                </p>
              </div>
              <div className="rounded border border-[#EEF0F3] bg-white px-3 py-2">
                <span className="text-[#868C98]">Задачи</span>
                <p className="text-[15px] font-semibold text-[#111318]">{preview.impact.tasks}</p>
              </div>
            </div>
            <p className="mt-2.5 text-[12px] text-[#525866]">
              История обращений, медкарт и платежей сохранится полностью. Карточка-дубликат будет переведена в архив с записью в журнал аудита.
            </p>
          </div>
        )}

        {formError && (
          <div className="flex items-start gap-2 rounded-md border border-[#FECDCA] bg-[#FEF3F2] px-3 py-2.5 text-[12.5px] text-[#B42318]">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <span>{formError}</span>
          </div>
        )}
      </div>
    </SlideOverDrawer>
  );
}
