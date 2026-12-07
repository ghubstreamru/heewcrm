export type Delivery = {
  id: string;
  clientId: number;
  clientName: string;
  clientPhone?: string;
  petId?: number | null;
  petName?: string;
  appointmentId?: number | null;
  channel: string;
  purpose: string;
  recipient?: string;
  subject?: string;
  body?: string;
  status: string;
  attempts: number;
  error?: string;
  provider?: string;
  providerPrice?: number;
  providerCurrency?: string;
  queuedAt: string;
  sentAt?: string | null;
  deliveredAt?: string | null;
};

export type WaitlistItem = {
  id: number;
  clientId: number;
  clientName: string;
  clientPhone?: string;
  clientEmail?: string;
  petId: number;
  petName: string;
  reason: string;
  branchIds?: number[];
  doctorIds?: number[];
  windowFrom: string;
  windowTo: string;
  priority: number;
  status: string;
  pendingOfferId?: string | null;
  pendingOfferAt?: string | null;
  pendingOfferExpiresAt?: string | null;
};

export type FollowUpItem = {
  id: number;
  clientId: number;
  clientName: string;
  clientPhone?: string;
  clientEmail?: string;
  petId: number;
  petName: string;
  reason: string;
  dueFrom: string;
  dueTo: string;
  preferredBranchId?: number | null;
  preferredDoctorId?: number | null;
  status: string;
  bookedAppointmentId?: number | null;
};

export type ConfirmationIssue = {
  id: number;
  clientId?: number | null;
  clientName: string;
  clientPhone?: string;
  clientEmail?: string;
  petId?: number | null;
  petName: string;
  doctorId?: number | null;
  doctorName?: string;
  branchId?: number | null;
  branchName?: string;
  reason?: string;
  appointmentAt: string;
  status: string;
};

export type DuplicateClientCard = {
  id: number;
  fullName: string;
  phone: string;
  email: string;
  address: string;
  city: string;
  discount: number;
  petsCount: number;
};

export type DuplicateGroup = {
  key: string;
  count: number;
  ids: number[];
  clients?: DuplicateClientCard[];
};

export type CommunicationTemplate = {
  id: number;
  name: string;
  purpose: "service" | "marketing" | "legal";
  channel: "sms" | "email" | "messenger";
  subject: string;
  body: string;
  status: "active" | "archived";
};

export type IntegrationStatus = {
  provider: string;
  providerLabel: string;
  active: boolean;
  configured: boolean;
  smsEnabled: boolean;
  emailEnabled: boolean;
  smsSender?: string;
  emailSenderEmail?: string;
};

export type ReferenceOption = {
  id: number;
  name: string;
};

export type ClientOperationsOverview = {
  deliveries: Delivery[];
  waitlist: WaitlistItem[];
  followUps: FollowUpItem[];
  confirmationIssues: ConfirmationIssue[];
  duplicateGroups: DuplicateGroup[];
  templates?: CommunicationTemplate[];
  integration?: IntegrationStatus;
  reference?: {
    branches: ReferenceOption[];
    doctors: ReferenceOption[];
  };
};

export type QueueFilter =
  | "attention"
  | "appointments"
  | "messages"
  | "waitlist"
  | "followups"
  | "duplicates";

export type StatusTone = "positive" | "risk" | "neutral";

const MINUTE = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;

const ruPluralRules = new Intl.PluralRules("ru-RU");

export function pluralRu(count: number, one: string, few: string, many: string): string {
  const form = ruPluralRules.select(Math.abs(count));
  if (form === "one") return one;
  if (form === "few") return few;
  return many;
}

export function pluralWithCount(count: number, one: string, few: string, many: string): string {
  return `${new Intl.NumberFormat("ru-RU").format(count)} ${pluralRu(count, one, few, many)}`;
}

export function formatDateTimeRu(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function formatDateRu(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

export function cleanDoctorName(name: string | null | undefined): string {
  return String(name || "")
    .replace(/^Д-р\s+/i, "")
    .replace(/\s*\(Врач\)\s*$/i, "")
    .trim();
}

export function spanLabel(ms: number): string {
  const abs = Math.abs(ms);
  if (abs < HOUR) return `${Math.max(1, Math.round(abs / MINUTE))} мин`;
  if (abs < DAY) return `${Math.round(abs / HOUR)} ч`;
  return `${Math.round(abs / DAY)} дн`;
}

export function untilLabel(value: string): string {
  const diff = new Date(value).getTime() - Date.now();
  if (!Number.isFinite(diff)) return "";
  if (diff <= 0) return "уже начался";
  return `через ${spanLabel(diff)}`;
}

export function relTime(value: string): string {
  const diff = Date.now() - new Date(value).getTime();
  if (!Number.isFinite(diff)) return "";
  if (diff <= -MINUTE) return `через ${spanLabel(diff)}`;
  if (diff < MINUTE) return "только что";
  return `${spanLabel(diff)} назад`;
}

export function isToday(value: string): boolean {
  const date = new Date(value);
  const now = new Date();
  return (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  );
}

export const statusLabels: Record<string, string> = {
  not_sent: "Не отправлено",
  unconfirmed: "Не подтверждено",
  queued: "В очереди",
  sent: "Отправлено",
  delivered: "Доставлено",
  failed: "Ошибка доставки",
  active: "Ожидает слот",
  offered: "Слот предложен",
  booked: "Записан",
  pending: "Ожидает контакта",
  contacted: "Связались",
  cancelled: "Отменено",
  expired: "Истекло",
};

export const channelLabels: Record<string, string> = {
  sms: "SMS",
  email: "Email",
  messenger: "Мессенджер",
  whatsapp: "WhatsApp",
  telegram: "Telegram",
};

export const purposeLabels: Record<string, string> = {
  service: "Сервисное",
  marketing: "Маркетинг",
  legal: "Юридическое",
};

export function statusToneFor(status: string): StatusTone {
  if (status === "failed" || status === "expired") return "risk";
  if (["delivered", "booked", "confirmed", "offered", "contacted"].includes(status)) return "positive";
  return "neutral";
}

export function toLocalDateTimeInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
