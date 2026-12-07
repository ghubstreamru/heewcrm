import React, { useCallback, useEffect, useMemo, useState } from "react";
import { addDays, format } from "date-fns";
import { ru } from "date-fns/locale";
import {
  Bookmark,
  CalendarDays,
  Check,
  CirclePlay,
  Clock3,
  Copy,
  ExternalLink,
  Loader2,
  Pencil,
  Phone,
  Plus,
  RotateCcw,
  Sparkles,
  TimerReset,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { useAuth } from "@/context/auth-context";
import {
  ClinicalPetHeader,
  type ClinicalPetSummary,
} from "@/components/medical/clinical-pet-header";
import { ClinicalRichEditor } from "@/components/medical/clinical-rich-editor";
import { ClinicalEpisodePanel } from "@/components/medical/clinical-episode-panel";
import { animalTypeLabel } from "@/components/clients/animal-type-data";
import { AnimalTypeIcon } from "@/components/clients/animal-type-icon";
import { AppointmentReservationDialog } from "@/components/inventory/appointment-reservation-dialog";
import { TaskCreateDialog } from "@/components/tasks/task-create-dialog";
import {
  RecordWorkspace,
  RecordContextSection,
  RecordFact,
} from "@/components/ui/record-workspace";

type AppointmentStatus =
  | "planned"
  | "confirmed"
  | "arrived"
  | "in_progress"
  | "completed"
  | "cancelled"
  | "no_show";

type ConfirmationStatus =
  | "not_sent"
  | "sent"
  | "delivered"
  | "confirmed"
  | "declined"
  | "failed";

type CardTab =
  | "reception"
  | "workspace"
  | "pet"
  | "episode"
  | "finance"
  | "history";

interface PetOption {
  id: number;
  alias: string;
  type: string;
  breed: string;
}
interface ClientOption {
  id: number;
  fullName: string;
  phone: string;
  primaryBranchId: number | null;
  pets: PetOption[];
}
interface AppointmentOptions {
  branches: Array<{ id: number; name: string; city: string; address: string }>;
  doctors: Array<{ id: number; name: string }>;
  clients: ClientOption[];
  reasons: ReasonOption[];
  resources: ResourceOption[];
  visitResults: StructuredOption[];
  cancellationReasons: StructuredOption[];
  noShowReasons: StructuredOption[];
  preferences: {
    autoCancelOnDecline: boolean;
    showConfirmationIndicators: boolean;
    colorByReason: boolean;
  };
}
interface StructuredOption {
  value: string;
  label: string;
}
interface ResourceOption {
  id: number;
  branchId: number;
  name: string;
  resourceType: string;
  capacity: number;
  operationalStatus: string;
}
interface ReasonOption {
  id: number;
  name: string;
  code: string;
  defaultDurationMinutes: number;
  color: string;
  description: string;
  allowedDoctorIds: number[];
  allowedSpecializations: string[];
  requiredResources: string[];
  patientPreparation: string;
  internalInstructions: string;
}
interface Appointment {
  id: number;
  branchId: number;
  branchName: string;
  clientId: number;
  clientName: string;
  clientPhone: string;
  petId: number;
  petName: string;
  petType: string;
  petBreed: string;
  doctorId: number;
  doctorName: string;
  appointmentAt: string;
  durationMinutes: number;
  reasonId: number | null;
  reason: string;
  resourceId: number | null;
  resourceName: string;
  room: string;
  escorterName: string;
  referral: string;
  notes: string;
  status: AppointmentStatus;
  channel: string;
  confirmationStatus: ConfirmationStatus;
  cancellationNote: string;
  cancellationReasonCode: string;
  visitResultCode: string;
  visitResultNote: string;
  startedAt: string | null;
  completedAt: string | null;
  repeatOfAppointmentId: number | null;
  episodeId: string | null;
}
interface AppointmentMoveHistory {
  id: number;
  fromAppointmentAt: string;
  toAppointmentAt: string;
  fromBranchName: string;
  toBranchName: string;
  fromDoctorName: string;
  toDoctorName: string;
  fromResourceName: string;
  toResourceName: string;
  fromRoom: string;
  toRoom: string;
  movedByName: string;
  createdAt: string;
}
interface ConfirmationEvent {
  id: number;
  fromStatus: string;
  toStatus: string;
  deliveryId: string | null;
  provider: string;
  note: string;
  createdAt: string;
}
interface AppointmentForm {
  clientId: number | null;
  petId: number | null;
  doctorId: number | null;
  branchId: number | null;
  date: Date;
  time: string;
  durationMinutes: number;
  reasonId: number | null;
  reason: string;
  resourceId: number | null;
  room: string;
  escorterName: string;
  referral: string;
  notes: string;
  status: AppointmentStatus;
  channel: string;
  confirmationStatus: ConfirmationStatus;
  overrideSchedule: boolean;
  overrideReason: string;
  cancellationReasonCode?: string;
  cancellationNote?: string;
  visitResultCode?: string;
  visitResultNote?: string;
}
interface MedicalTemplate {
  id: number;
  title: string;
  target: "complaint" | "description" | "diagnosis" | "recommendation";
  content: string;
  isSystem: number;
}
interface MedicalRecord {
  id: number;
  complaint: string;
  diagnosis: string;
  description: string;
  recommendation: string;
  weight: number | null;
  temperature: number | null;
  recordType: string;
  status: "draft" | "completed";
  completedAt: string | null;
}
interface InvoiceRow {
  id: number;
  branchId: number;
  branchName: string;
  clientId: number;
  clientName: string;
  petId: number;
  petName: string;
  appointmentId: number | null;
  invoiceDate: string;
  dueDate: string;
  status: string;
  amount: number;
  paidAmount: number;
  notes: string;
}
interface ApiErrorPayload {
  error?: string;
  requiresConfirmation?: boolean;
  requiresClearConfirmation?: boolean;
  targetIntervals?: number;
  impactedAppointments?: Array<{
    id: number;
    appointmentAt: string;
    reason: string;
  }>;
}

class ApiRequestError extends Error {
  payload: ApiErrorPayload;
  constructor(payload: ApiErrorPayload) {
    super(payload.error || "Не удалось выполнить действие");
    this.payload = payload;
  }
}

const statuses: Array<{
  value: AppointmentStatus;
  label: string;
  tone: string;
}> = [
  { value: "planned", label: "Запланирован", tone: "border-sky-200 bg-sky-50 text-sky-800" },
  { value: "confirmed", label: "Подтвержден", tone: "border-indigo-200 bg-indigo-50 text-indigo-800" },
  { value: "arrived", label: "Ожидает", tone: "border-amber-200 bg-amber-50 text-amber-900" },
  { value: "in_progress", label: "Идет прием", tone: "border-violet-200 bg-violet-50 text-violet-800" },
  { value: "completed", label: "Завершен", tone: "border-emerald-200 bg-emerald-50 text-emerald-800" },
  { value: "cancelled", label: "Отменен", tone: "border-zinc-200 bg-zinc-100 text-zinc-600" },
  { value: "no_show", label: "Не явился", tone: "border-rose-200 bg-rose-50 text-rose-800" },
];

const ladderSteps = [
  { status: "planned", label: "Запись" },
  { status: "confirmed", label: "Подтверждён" },
  { status: "arrived", label: "Пришёл" },
  { status: "in_progress", label: "В работе" },
  { status: "completed", label: "Завершён" },
] as const;

const durations = [15, 20, 30, 40, 45, 60, 90, 120];
const terminalStatuses = new Set<AppointmentStatus>([
  "completed",
  "cancelled",
  "no_show",
]);
const templateTargets: Array<{
  value: MedicalTemplate["target"];
  label: string;
}> = [
  { value: "complaint", label: "Анамнез и жалобы" },
  { value: "description", label: "Осмотр" },
  { value: "diagnosis", label: "Диагноз" },
  { value: "recommendation", label: "Рекомендации" },
];
const confirmationDot: Record<ConfirmationStatus, string> = {
  not_sent: "bg-zinc-300",
  sent: "bg-amber-400",
  delivered: "bg-sky-500",
  confirmed: "bg-emerald-500",
  declined: "bg-rose-500",
  failed: "bg-red-600",
};
const confirmationLabel: Record<ConfirmationStatus, string> = {
  not_sent: "Не отправлено",
  sent: "Отправлено",
  delivered: "Доставлено",
  confirmed: "Подтвержден",
  declined: "Отказ",
  failed: "Ошибка доставки",
};
const invoiceStatuses: Record<string, string> = {
  draft: "Черновик",
  open: "Выставлен",
  partial: "Частично оплачен",
  paid: "Оплачен",
  overdue: "Просрочен",
  cancelled: "Отменён",
};
const channelLabels: Record<string, string> = {
  phone: "Телефон",
  site: "Сайт",
  website: "Сайт",
  whatsapp: "WhatsApp",
  telegram: "Telegram",
  sms: "SMS",
  walk_in: "Личный визит",
  other: "Другое",
};
const recordTypeLabels: Record<string, string> = {
  consultation: "Консультация",
  procedure: "Процедура",
  diagnostic: "Диагностика",
  laboratory: "Лаборатория",
  surgery: "Операция",
  vaccination: "Вакцинация",
  other: "Другое",
};

const emptyForm = (date = new Date()): AppointmentForm => ({
  clientId: null,
  petId: null,
  doctorId: null,
  branchId: null,
  date,
  time: "10:00",
  durationMinutes: 30,
  reasonId: null,
  reason: "",
  resourceId: null,
  room: "",
  escorterName: "",
  referral: "",
  notes: "",
  status: "planned",
  channel: "phone",
  confirmationStatus: "not_sent",
  overrideSchedule: false,
  overrideReason: "",
  cancellationReasonCode: "",
  cancellationNote: "",
  visitResultCode: "",
  visitResultNote: "",
});

function parseAppointmentToForm(appointment: Appointment): AppointmentForm {
  const date = new Date(appointment.appointmentAt);
  return {
    clientId: appointment.clientId,
    petId: appointment.petId,
    doctorId: appointment.doctorId,
    branchId: appointment.branchId,
    date,
    time: format(date, "HH:mm"),
    durationMinutes: appointment.durationMinutes,
    reasonId: appointment.reasonId,
    reason: appointment.reason,
    resourceId: appointment.resourceId,
    room: appointment.room,
    escorterName: appointment.escorterName,
    referral: appointment.referral,
    notes: appointment.notes,
    status: appointment.status,
    channel: appointment.channel || "phone",
    confirmationStatus: appointment.confirmationStatus || "not_sent",
    overrideSchedule: false,
    overrideReason: "",
    cancellationReasonCode: appointment.cancellationReasonCode || "",
    cancellationNote: appointment.cancellationNote || "",
    visitResultCode: appointment.visitResultCode || "",
    visitResultNote: appointment.visitResultNote || "",
  };
}

function appointmentEndTime(form: AppointmentForm) {
  const [hoursValue, minutesValue] = form.time.split(":").map(Number);
  const start = new Date(form.date);
  start.setHours(hoursValue || 0, minutesValue || 0, 0, 0);
  return format(
    new Date(start.getTime() + form.durationMinutes * 60000),
    "HH:mm",
  );
}

function statusMeta(status: AppointmentStatus) {
  return statuses.find((item) => item.value === status) || statuses[0];
}

async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    credentials: "same-origin",
    ...options,
  });
  const payload = (await response.json().catch(() => ({}))) as ApiErrorPayload;
  if (!response.ok) throw new ApiRequestError(payload);
  return payload as T;
}

function StatusBadge({ status }: { status: AppointmentStatus }) {
  const meta = statusMeta(status);
  return (
    <span
      className={cn(
        "inline-flex rounded-full border px-2 py-0.5 text-xs font-medium",
        meta.tone,
      )}
    >
      {meta.label}
    </span>
  );
}

function ConfirmationIndicator({ status }: { status: ConfirmationStatus }) {
  return (
    <span
      title={confirmationLabel[status]}
      aria-label={confirmationLabel[status]}
      className={cn(
        "inline-block size-2.5 rounded-full ring-1 ring-black/5",
        confirmationDot[status],
      )}
    />
  );
}

function StringSelect({
  value,
  onValueChange,
  items,
  placeholder = "Выберите значение",
}: {
  value: string;
  onValueChange: (value: string) => void;
  items: Array<{ value: string; label: string }>;
  placeholder?: string;
}) {
  return (
    <Select value={value} onValueChange={(next) => next && onValueChange(next)}>
      <SelectTrigger className="w-full">
        <SelectValue>
          {items.find((item) => item.value === value)?.label || value || placeholder}
        </SelectValue>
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

function EntitySelect({
  value,
  onValueChange,
  placeholder,
  items,
  triggerClassName,
}: {
  value: number | null;
  onValueChange: (value: number | null) => void;
  placeholder: string;
  items: Array<{ id: number; label: string }>;
  triggerClassName?: string;
}) {
  return (
    <Select
      value={value ? String(value) : ""}
      onValueChange={(next) => onValueChange(next ? Number(next) : null)}
    >
      <SelectTrigger className={cn("w-full", triggerClassName)}>
        <SelectValue>
          {items.find((item) => item.id === value)?.label || placeholder}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.id} value={String(item.id)}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function Field({
  label,
  className,
  required,
  children,
}: {
  label: string;
  className?: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label className="flex gap-1">
        {label}
        {required && <span className="text-red-500">*</span>}
      </Label>
      {children}
    </div>
  );
}

function StatusLadder({
  status,
  startedAt,
}: {
  status: AppointmentStatus;
  startedAt: string | null;
}) {
  const currentIndex = Math.max(
    ladderSteps.findIndex((step) => step.status === status),
    0,
  );
  const [tick, forceTick] = useState(0);
  useEffect(() => {
    if (status !== "in_progress") return;
    const timer = window.setInterval(() => forceTick((value) => value + 1), 30000);
    return () => window.clearInterval(timer);
  }, [status]);
  const elapsedMinutes = useMemo(() => {
    void tick;
    if (status !== "in_progress" || !startedAt) return 0;
    const trimmed = startedAt.trim();
    const normalizedStartedAt = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(trimmed)
      ? `${trimmed.replace(" ", "T")}Z`
      : trimmed;
    const startedMs = new Date(normalizedStartedAt).getTime();
    if (Number.isNaN(startedMs)) return 0;
    return Math.max(0, Math.floor((Date.now() - startedMs) / 60000));
  }, [status, startedAt, tick]);
  const elapsedLabel =
    elapsedMinutes >= 60
      ? `${Math.floor(elapsedMinutes / 60)} ч ${elapsedMinutes % 60} мин`
      : `${elapsedMinutes} мин`;

  if (status === "cancelled" || status === "no_show") return null;

  return (
    <div className="flex flex-col gap-2">
      <ol className="flex items-center gap-1" aria-label="Статус приёма">
        {ladderSteps.map((step, index) => {
          const done = index <= currentIndex;
          const current = index === currentIndex;
          return (
            <li key={step.status} className="flex min-w-0 flex-1 items-center gap-1">
              <div className="flex min-w-0 flex-col items-center gap-1 sm:flex-row sm:gap-1.5">
                <span
                  className={cn(
                    "flex size-6 shrink-0 items-center justify-center rounded-full border text-xs",
                    done
                      ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                      : "border-zinc-200 bg-white text-zinc-400",
                    current && "ring-2 ring-emerald-200",
                  )}
                >
                  {done ? <Check className="size-3.5" /> : index + 1}
                </span>
                <span
                  className={cn(
                    "truncate text-[11px] font-medium",
                    done ? "text-emerald-800" : "text-zinc-400",
                    current && "text-emerald-900",
                  )}
                >
                  {step.label}
                </span>
              </div>
              {index < ladderSteps.length - 1 && (
                <span
                  className={cn(
                    "h-px min-w-2 flex-1",
                    index < currentIndex ? "bg-emerald-300" : "bg-zinc-200",
                  )}
                />
              )}
            </li>
          );
        })}
      </ol>
      {status === "in_progress" && (
        <div className="inline-flex w-fit items-center gap-1.5 rounded-full border border-violet-200 bg-violet-50 px-2.5 py-1 text-xs font-medium text-violet-800">
          <TimerReset className="size-3.5" />
          В приёме {elapsedLabel}
        </div>
      )}
    </div>
  );
}

const emptyMedicalRecord = (): MedicalRecord => ({
  id: 0,
  complaint: "",
  diagnosis: "",
  description: "",
  recommendation: "",
  weight: null,
  temperature: null,
  recordType: "consultation",
  status: "draft",
  completedAt: null,
});

export function AppointmentCardPage({
  appointmentId,
  isNew = false,
  navigate,
}: {
  appointmentId: number | null;
  isNew?: boolean;
  navigate: (path: string) => void;
}) {
  const { user } = useAuth();
  const [appointment, setAppointment] = useState<Appointment | null>(null);
  const [options, setOptions] = useState<AppointmentOptions | null>(null);
  const [form, setForm] = useState<AppointmentForm>(() => emptyForm());
  const [editing, setEditing] = useState(false);
  const [activeTab, setActiveTab] = useState<CardTab>("reception");
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [medical, setMedical] = useState<MedicalRecord | null>(null);
  const [clinicalSummary, setClinicalSummary] =
    useState<ClinicalPetSummary | null>(null);
  const [episodeRevision, setEpisodeRevision] = useState(0);
  const [moveHistory, setMoveHistory] = useState<AppointmentMoveHistory[]>([]);
  const [confirmations, setConfirmations] = useState<ConfirmationEvent[]>([]);
  const [medicalTemplates, setMedicalTemplates] = useState<MedicalTemplate[]>([]);
  const [petAppointments, setPetAppointments] = useState<Appointment[]>([]);
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [structuredStatus, setStructuredStatus] = useState<{
    appointment: Appointment;
    status: "completed" | "cancelled" | "no_show";
  } | null>(null);
  const [structuredStatusCode, setStructuredStatusCode] = useState("");
  const [structuredStatusNote, setStructuredStatusNote] = useState("");
  const [repeatSource, setRepeatSource] = useState<Appointment | null>(null);
  const [repeatDate, setRepeatDate] = useState(new Date());
  const [repeatTime, setRepeatTime] = useState("09:00");
  const [reservationAppointment, setReservationAppointment] =
    useState<Appointment | null>(null);
  const [declineCancelConfirmation, setDeclineCancelConfirmation] =
    useState(false);
  const [declinedAutoCancel, setDeclinedAutoCancel] = useState(false);

  const canViewWorkspace = Boolean(user?.permissions.includes("medical_records.view"));
  const canWriteWorkspace = Boolean(user?.permissions.includes("medical_records.write"));
  const canViewEpisode = Boolean(user?.permissions.includes("clinical_episodes.view"));
  const canViewFinance = Boolean(user?.permissions.includes("billing.invoices.view"));
  const canCreateClient = Boolean(user?.permissions.includes("clients.manage"));
  const [quickClientOpen, setQuickClientOpen] = useState(false);
  const [quickClientSaving, setQuickClientSaving] = useState(false);
  const [quickClientForm, setQuickClientForm] = useState({
    fullName: "",
    phone: "",
    petAlias: "",
    petType: "cat",
    petBreed: "",
  });

  const handleQuickCreateClient = async () => {
    if (!quickClientForm.fullName.trim() || !quickClientForm.petAlias.trim()) {
      toast.error("Укажите ФИО клиента и кличку питомца");
      return;
    }
    setQuickClientSaving(true);
    try {
      const createdClient = await api<{ id?: number; client?: { id: number } }>("/api/clients", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: quickClientForm.fullName.trim(),
          phone: quickClientForm.phone.trim(),
          primaryBranchId: form.branchId || options?.branches?.[0]?.id || null,
        }),
      });
      const newClientId = Number(createdClient.id || createdClient.client?.id);
      if (!newClientId) throw new Error("Не удалось получить ID созданного клиента");
      const createdPet = await api<{ id?: number; pet?: { id: number } }>(
        `/api/clients/${newClientId}/pets`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            alias: quickClientForm.petAlias.trim(),
            type: quickClientForm.petType,
            breed: quickClientForm.petBreed.trim(),
          }),
        },
      );
      const newPetId = Number(createdPet.id || createdPet.pet?.id) || null;
      await loadOptions();
      setForm((current) => ({
        ...current,
        clientId: newClientId,
        petId: newPetId,
        branchId: current.branchId || options?.branches?.[0]?.id || null,
      }));
      setQuickClientOpen(false);
      setQuickClientForm({ fullName: "", phone: "", petAlias: "", petType: "cat", petBreed: "" });
      toast.success("Клиент и питомец добавлены и выбраны в записи");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось создать клиента");
    } finally {
      setQuickClientSaving(false);
    }
  };

  const selectedClient =
    options?.clients.find((client) => client.id === form.clientId) || null;
  const structuredStatusOptions =
    structuredStatus?.status === "completed"
      ? options?.visitResults || []
      : structuredStatus?.status === "no_show"
        ? options?.noShowReasons || []
        : options?.cancellationReasons || [];

  const loadTemplates = useCallback(async () => {
    try {
      const result = await api<{ items: MedicalTemplate[] }>(
        "/api/medical-record-templates",
      );
      setMedicalTemplates(result.items);
    } catch {
      setMedicalTemplates([]);
    }
  }, []);

  const loadOptions = useCallback(async () => {
    try {
      const loaded = await api<AppointmentOptions>("/api/appointments/options");
      setOptions(loaded);
      const params = new URLSearchParams(window.location.search);
      const clientParam = Number(params.get("clientId")) || null;
      const petParam = Number(params.get("petId")) || null;
      if (clientParam) {
        const matchedClient = loaded.clients.find((c) => c.id === clientParam);
        if (matchedClient) {
          setForm((current) => ({
            ...current,
            clientId: matchedClient.id,
            petId: petParam
              ? matchedClient.pets.find((p) => p.id === petParam)?.id || current.petId
              : matchedClient.pets.length === 1
                ? matchedClient.pets[0].id
                : current.petId,
            branchId: current.branchId || matchedClient.primaryBranchId || loaded.branches[0]?.id || null,
          }));
        }
      }
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Не удалось загрузить справочники",
      );
    }
  }, []);

  const loadAppointmentData = useCallback(
    async (id: number) => {
      setIsLoading(true);
      try {
        const [appointmentRes, optionsRes, movesRes, confirmationsRes, workspaceRes] =
          await Promise.all([
            api<{ appointment: Appointment }>(`/api/appointments/${id}`),
            api<AppointmentOptions>("/api/appointments/options"),
            api<{ items: AppointmentMoveHistory[] }>(
              `/api/appointments/${id}/moves`,
            ),
            api<{ items: ConfirmationEvent[] }>(
              `/api/client-operations/appointments/${id}/confirmations`,
            ),
            canViewWorkspace
              ? api<{
                  appointment: Appointment;
                  medicalRecord: MedicalRecord | null;
                  clinicalSummary: ClinicalPetSummary;
                }>(`/api/appointments/${id}/workspace`)
              : Promise.resolve(null),
          ]);
        const appt = appointmentRes.appointment;
        setAppointment(appt);
        setOptions(optionsRes);
        setMoveHistory(movesRes.items);
        setConfirmations(confirmationsRes.items);
        if (canViewWorkspace && workspaceRes) {
          setMedical(workspaceRes.medicalRecord || emptyMedicalRecord());
          setClinicalSummary(workspaceRes.clinicalSummary);
        }
        setForm(parseAppointmentToForm(appt));
        setEditing(false);
        if (user?.role === "doctor" && canWriteWorkspace) {
          setActiveTab("workspace");
        } else {
          setActiveTab("reception");
        }
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Не удалось загрузить приём",
        );
      } finally {
        setIsLoading(false);
      }
    },
    [canViewWorkspace, canWriteWorkspace, user?.role],
  );

  useEffect(() => {
    loadTemplates();
    if (isNew) {
      setOptions(null);
      setAppointment(null);
      const params = new URLSearchParams(window.location.search);
      const prefilled = emptyForm();
      const dateParam = params.get("date");
      const timeParam = params.get("time");
      if (dateParam) {
        const parsed = new Date(`${dateParam}T00:00:00`);
        if (!Number.isNaN(parsed.getTime())) prefilled.date = parsed;
      }
      if (timeParam) prefilled.time = timeParam;
      setForm(prefilled);
      setEditing(true);
      setActiveTab("reception");
      setIsLoading(false);
      void loadOptions();
      return;
    }
    if (!appointmentId) return;
    loadAppointmentData(appointmentId);
  }, [appointmentId, isNew, loadAppointmentData, loadTemplates, loadOptions]);

  useEffect(() => {
    if (!appointment?.petId) return;
    let active = true;
    const now = new Date();
    const from = new Date(now.getTime() - 180 * 24 * 60 * 60 * 1000).toISOString();
    const to = new Date(now.getTime() + 180 * 24 * 60 * 60 * 1000).toISOString();
    api<{ items: Appointment[] }>(
      `/api/appointments?petId=${appointment.petId}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
    )
      .then((result) => {
        if (active) setPetAppointments(result.items);
      })
      .catch(() => {
        if (active) setPetAppointments([]);
      });
    return () => {
      active = false;
    };
  }, [appointment?.petId]);

  useEffect(() => {
    if (!appointment?.id || !canViewFinance) return;
    let active = true;
    api<{ items: InvoiceRow[] }>(
      `/api/billing/invoices?appointmentId=${appointment.id}`,
    )
      .then((result) => {
        if (active) setInvoices(result.items);
      })
      .catch(() => {
        if (active) setInvoices([]);
      });
    return () => {
      active = false;
    };
  }, [appointment?.id, canViewFinance]);

  const refreshWorkspace = useCallback(
    async (id: number) => {
      if (!canViewWorkspace) return;
      try {
        const result = await api<{
          appointment: Appointment;
          medicalRecord: MedicalRecord | null;
          clinicalSummary: ClinicalPetSummary;
        }>(`/api/appointments/${id}/workspace`);
        setAppointment(result.appointment);
        setMedical(result.medicalRecord || emptyMedicalRecord());
        setClinicalSummary(result.clinicalSummary);
        setEpisodeRevision((value) => value + 1);
      } catch {
        toast.error("Не удалось обновить рабочее место");
      }
    },
    [canViewWorkspace],
  );

  const reloadAppointment = useCallback(async () => {
    if (!appointmentId) return;
    try {
      const result = await api<{ appointment: Appointment }>(
        `/api/appointments/${appointmentId}`,
      );
      setAppointment(result.appointment);
    } catch {
      toast.error("Не удалось обновить приём");
    }
  }, [appointmentId]);

  const applyStatusChange = async (
    target: Appointment,
    status: AppointmentStatus,
    payload: Record<string, string> = {},
  ) => {
    try {
      await api(`/api/appointments/${target.id}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status, ...payload }),
      });
      toast.success(
        status === "completed"
          ? "Прием завершен"
          : status === "cancelled"
            ? "Отмена сохранена"
            : status === "no_show"
              ? "Неявка сохранена"
              : "Статус обновлен",
      );
      await Promise.all([
        reloadAppointment(),
        refreshWorkspace(target.id),
        canViewWorkspace
          ? api<{ items: ConfirmationEvent[] }>(
              `/api/client-operations/appointments/${target.id}/confirmations`,
            ).then((result) => setConfirmations(result.items))
          : Promise.resolve(),
      ]);
      return true;
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Не удалось изменить статус",
      );
      return false;
    }
  };

  const changeStatus = (
    target: Appointment,
    status: AppointmentStatus,
  ) => {
    if (status === "cancelled" && options?.preferences.autoCancelOnDecline) {
      setStructuredStatus({ appointment: target, status: "cancelled" });
      setStructuredStatusCode(target.cancellationReasonCode || "");
      setStructuredStatusNote(target.cancellationNote || "");
      return;
    }
    if (terminalStatuses.has(status)) {
      setStructuredStatus({
        appointment: target,
        status: status as "completed" | "cancelled" | "no_show",
      });
      setStructuredStatusCode(
        status === "completed"
          ? target.visitResultCode
          : target.cancellationReasonCode,
      );
      setStructuredStatusNote(
        status === "completed"
          ? target.visitResultNote
          : target.cancellationNote,
      );
      return;
    }
    void applyStatusChange(target, status);
  };

  const saveStructuredStatus = async () => {
    if (!structuredStatusCode || !structuredStatus) {
      toast.error(
        structuredStatus?.status === "completed"
          ? "Укажите результат приема"
          : "Укажите причину",
      );
      return;
    }
    setIsSaving(true);
    const success = await applyStatusChange(
      structuredStatus.appointment,
      structuredStatus.status,
      structuredStatus.status === "completed"
        ? { resultCode: structuredStatusCode, note: structuredStatusNote }
        : { reasonCode: structuredStatusCode, note: structuredStatusNote },
    );
    if (success) {
      setStructuredStatus(null);
      if (appointmentId) await loadAppointmentData(appointmentId);
    }
    setIsSaving(false);
  };

  const startAppointment = async () => {
    if (!appointment) return;
    setIsSaving(true);
    try {
      await api(`/api/appointments/${appointment.id}/start`, {
        method: "POST",
      });
      await Promise.all([
        reloadAppointment(),
        refreshWorkspace(appointment.id),
      ]);
      setActiveTab("workspace");
      toast.success("Прием запущен");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Не удалось запустить прием",
      );
    } finally {
      setIsSaving(false);
    }
  };

  const saveWorkspace = async (complete = false) => {
    if (!appointment || !medical) return;
    setIsSaving(true);
    try {
      await api(`/api/appointments/${appointment.id}/workspace`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(medical),
      });
      setEpisodeRevision((value) => value + 1);
      if (complete) {
        changeStatus(appointment, "completed");
        toast.success("Медкарта сохранена. Укажите результат приема");
      } else {
        await refreshWorkspace(appointment.id);
        toast.success("Черновик сохранен");
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Не удалось сохранить прием",
      );
    } finally {
      setIsSaving(false);
    }
  };

  const applyMedicalTemplate = (template: MedicalTemplate) => {
    setMedical((current) => {
      if (!current) return current;
      const previous = String(current[template.target] || "").trim();
      return {
        ...current,
        [template.target]: previous
          ? `${previous}\n\n${template.content}`
          : template.content,
      };
    });
    toast.success(`Шаблон «${template.title}» добавлен`);
  };

  const openRepeat = (target: Appointment) => {
    const sourceDate = new Date(target.appointmentAt);
    let proposedDate = addDays(sourceDate, 7);
    if (proposedDate <= new Date()) {
      proposedDate = addDays(new Date(), 7);
      proposedDate.setHours(sourceDate.getHours(), sourceDate.getMinutes(), 0, 0);
    }
    setRepeatSource(target);
    setRepeatDate(proposedDate);
    setRepeatTime(format(proposedDate, "HH:mm"));
  };

  const createRepeatAppointment = async () => {
    if (!repeatSource) return;
    const [hoursValue, minutesValue] = repeatTime.split(":").map(Number);
    const appointmentAt = new Date(repeatDate);
    appointmentAt.setHours(hoursValue, minutesValue, 0, 0);
    if (Number.isNaN(appointmentAt.getTime()) || appointmentAt <= new Date()) {
      toast.error("Выберите будущие дату и время");
      return;
    }
    setIsSaving(true);
    try {
      const result = await api<{ appointment: Appointment }>(
        `/api/appointments/${repeatSource.id}/repeat`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ appointmentAt: appointmentAt.toISOString() }),
        },
      );
      toast.success("Повторный визит создан");
      setRepeatSource(null);
      navigate(`/appointments/${result.appointment.id}`);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Не удалось создать повторный визит",
      );
    } finally {
      setIsSaving(false);
    }
  };

  const saveAppointment = async () => {
    const isCreate = isNew || !appointment;
    const target = appointment;
    const canKeepLegacyDoctor = Boolean(
      target &&
        !form.doctorId &&
        target.doctorName &&
        ["completed", "cancelled", "no_show"].includes(target.status),
    );
    if (
      !form.clientId ||
      !form.petId ||
      (!form.doctorId && !canKeepLegacyDoctor) ||
      !form.branchId ||
      !form.reason.trim() ||
      (isCreate && !form.reasonId)
    ) {
      toast.error("Заполните обязательные поля");
      return;
    }
    if (
      (form.confirmationStatus === "declined" || form.status === "cancelled") &&
      options?.preferences.autoCancelOnDecline &&
      form.status !== "completed" &&
      !declineCancelConfirmation &&
      !declinedAutoCancel
    ) {
      setDeclineCancelConfirmation(true);
      return;
    }
    if (form.status === "completed" && !form.visitResultCode) {
      toast.error("Укажите результат приема");
      return;
    }
    if (
      (form.status === "cancelled" || form.status === "no_show") &&
      !form.cancellationReasonCode
    ) {
      toast.error("Укажите причину");
      return;
    }
    const [hoursValue, minutesValue] = form.time.split(":").map(Number);
    const appointmentAt = new Date(form.date);
    appointmentAt.setHours(hoursValue, minutesValue, 0, 0);

    setIsSaving(true);
    try {
      const isStatusChangedToTerminal = Boolean(
        target &&
          form.status !== target.status &&
          ["completed", "cancelled", "no_show"].includes(form.status),
      );
      const payload = { ...form, appointmentAt: appointmentAt.toISOString() };
      let finalStatus = form.status;
      if (declineCancelConfirmation) finalStatus = "cancelled";
      if (isStatusChangedToTerminal || declineCancelConfirmation) {
        if (target) {
          payload.status = target.status;
        } else {
          payload.status = finalStatus;
        }
      }
      const result = await api<{ appointment: Appointment }>(
        target ? `/api/appointments/${target.id}` : "/api/appointments",
        {
          method: target ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      if (target && (isStatusChangedToTerminal || declineCancelConfirmation)) {
        const statusPayload: Record<string, string> = {};
        if (finalStatus === "completed") {
          statusPayload.reasonCode = form.visitResultCode || "";
          statusPayload.comment = form.visitResultNote || "";
        } else {
          statusPayload.reasonCode = form.cancellationReasonCode || "client_request";
          statusPayload.comment = form.cancellationNote || "";
        }
        await api(`/api/appointments/${target.id}/status`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: finalStatus, ...statusPayload }),
        });
      }
      setDeclineCancelConfirmation(false);
      setDeclinedAutoCancel(false);
      if (isCreate) {
        const created = result.appointment;
        setAppointment(created);
        navigate(`/appointments/${created.id}`);
        toast.success("Запись создана");
      } else {
        toast.success("Запись обновлена");
        if (target) await loadAppointmentData(target.id);
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Не удалось сохранить запись",
      );
    } finally {
      setIsSaving(false);
    }
  };

  const tabs = useMemo(() => {
    const result: Array<{ id: CardTab; label: string }> = [
      { id: "reception", label: "Приём" },
    ];
    if (!isNew) {
      if (canViewWorkspace)
        result.push({ id: "workspace", label: "Рабочее место" });
      if (canViewWorkspace || canViewEpisode)
        result.push({ id: "pet", label: "Питомец" });
      if (canViewEpisode) result.push({ id: "episode", label: "Эпизод" });
      if (canViewFinance) result.push({ id: "finance", label: "Финансы" });
      result.push({ id: "history", label: "История" });
    }
    return result;
  }, [isNew, canViewWorkspace, canViewEpisode, canViewFinance]);

  const historyEvents = useMemo(() => {
    const events: Array<{
      key: string;
      date: Date;
      kind: "move" | "confirmation";
      title: string;
      detail: string;
    }> = [];
    for (const item of moveHistory) {
      events.push({
        key: `move-${item.id}`,
        date: new Date(item.createdAt),
        kind: "move",
        title: `Перенос с ${format(new Date(item.fromAppointmentAt), "dd.MM HH:mm")} на ${format(new Date(item.toAppointmentAt), "dd.MM HH:mm")}`,
        detail: [
          item.fromBranchName !== item.toBranchName
            ? `${item.fromBranchName} → ${item.toBranchName}`
            : "",
          item.fromDoctorName !== item.toDoctorName
            ? `${item.fromDoctorName} → ${item.toDoctorName}`
            : "",
          item.fromRoom !== item.toRoom
            ? `${item.fromRoom || "—"} → ${item.toRoom || "—"}`
            : "",
          item.movedByName ? `Изменил(а): ${item.movedByName}` : "",
        ]
          .filter(Boolean)
          .join(" · "),
      });
    }
    for (const item of confirmations) {
      events.push({
        key: `confirmation-${item.id}`,
        date: new Date(item.createdAt),
        kind: "confirmation",
        title: `Подтверждение: ${confirmationLabel[item.toStatus as ConfirmationStatus] || item.toStatus}`,
        detail: [item.note, item.provider ? `Канал: ${item.provider}` : ""]
          .filter(Boolean)
          .join(" · "),
      });
    }
    return events.sort((a, b) => b.date.getTime() - a.date.getTime());
  }, [moveHistory, confirmations]);

  const financeSummary = useMemo(() => {
    const total = invoices.reduce((sum, item) => sum + Number(item.amount || 0), 0);
    const paid = invoices.reduce(
      (sum, item) => sum + Number(item.paidAmount || 0),
      0,
    );
    return { total, paid, balance: total - paid };
  }, [invoices]);

  const canComplete =
    appointment?.status === "in_progress" &&
    Boolean(user?.permissions.includes("appointments.complete"));

  if (isLoading && !appointment && !isNew) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="animate-spin" />
        Загружаем приём...
      </div>
    );
  }

  const backToSchedule = () => navigate("/appointments");

  const sidebar = (
    <div className="space-y-5">
      {!isNew && appointment && (
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <AnimalTypeIcon type={appointment.petType} />
              <h2 className="truncate text-lg font-semibold">
                {appointment.petName}
              </h2>
            </div>
            <p className="mt-0.5 truncate text-sm text-muted-foreground">
              {[appointment.petType ? animalTypeLabel(appointment.petType) : null, appointment.petBreed]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            title="Карточка питомца"
            aria-label="Карточка питомца"
            onClick={() => navigate(`/pets/${appointment.petId}`)}
          >
            <ExternalLink />
          </Button>
        </div>
      )}

      <RecordContextSection title="Владелец">
        {appointment?.clientName || "—"}
        {appointment?.clientPhone && (
          <div className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
            <Phone className="size-3.5" />
            <a href={`tel:${appointment.clientPhone}`} className="hover:underline">
              {appointment.clientPhone}
            </a>
          </div>
        )}
        {appointment && (
          <Button
            variant="outline"
            size="sm"
            className="mt-2 w-full"
            onClick={() => navigate(`/clients/${appointment.clientId}`)}
          >
            Карточка клиента
          </Button>
        )}
      </RecordContextSection>

      <RecordContextSection title="Приём">
        {!isNew && appointment && (
          <div className="mb-2 flex items-center gap-1.5 text-sm">
            <ConfirmationIndicator status={appointment.confirmationStatus} />
            <span className="text-muted-foreground">
              {confirmationLabel[appointment.confirmationStatus]}
            </span>
          </div>
        )}
        <RecordFact
          label="Время"
          value={
            appointment
              ? `${format(new Date(appointment.appointmentAt), "d MMM yyyy, HH:mm", { locale: ru })} · ${appointment.durationMinutes} мин`
              : "—"
          }
        />
        <RecordFact label="Врач" value={appointment?.doctorName || "—"} />
        <RecordFact label="Филиал" value={appointment?.branchName || "—"} />
        {appointment?.resourceName || appointment?.room ? (
          <RecordFact
            label="Кабинет"
            value={appointment.resourceName || appointment.room || "—"}
          />
        ) : null}
        <RecordFact label="Причина" value={appointment?.reason || "—"} />
        {appointment?.channel ? (
          <RecordFact
            label="Канал"
            value={channelLabels[appointment.channel] || appointment.channel}
          />
        ) : null}
        {appointment?.referral ? (
          <RecordFact label="Направление" value={appointment.referral} />
        ) : null}
        {appointment?.escorterName ? (
          <RecordFact label="Сопровождающий" value={appointment.escorterName} />
        ) : null}
      </RecordContextSection>

      {!isNew && appointment?.repeatOfAppointmentId && (
        <RecordContextSection title="Повторный визит">
          <Button
            variant="outline"
            size="sm"
            className="w-full"
            onClick={() =>
              navigate(`/appointments/${appointment.repeatOfAppointmentId}`)
            }
          >
            Создан от приёма #{appointment.repeatOfAppointmentId}
          </Button>
        </RecordContextSection>
      )}

      {!isNew && appointment?.episodeId && canViewEpisode && (
        <RecordContextSection title="Эпизод">
          <div className="space-y-1.5 text-sm">
            <div className="font-medium">
              Клинический эпизод
            </div>
            {appointment.status === "completed" && appointment.visitResultCode ? (
              <div className="text-xs text-muted-foreground">
                Результат: {appointment.visitResultCode}
              </div>
            ) : null}
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-xs"
              onClick={() => setActiveTab("episode")}
            >
              Открыть эпизод
            </Button>
          </div>
        </RecordContextSection>
      )}

      {!isNew && appointment?.notes ? (
        <RecordContextSection title="Заметки">
          <p className="whitespace-pre-wrap text-sm">{appointment.notes}</p>
        </RecordContextSection>
      ) : null}

      {isNew && (
        <RecordContextSection title="Новая запись">
          <p className="text-sm text-muted-foreground">
            Заполните форму, чтобы создать запись на приём. Система проверит
            занятость врача, кабинета и питомца.
          </p>
        </RecordContextSection>
      )}
    </div>
  );

  const receptionView = () => {
    if (isNew || editing) {
      return (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Клиент" className="sm:col-span-2" required>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                <Combobox
                  items={options?.clients || []}
                  value={selectedClient}
                  onValueChange={(client: ClientOption | null) =>
                    setForm((current) => ({
                      ...current,
                      clientId: client?.id || null,
                      petId: client?.pets?.length === 1 ? client.pets[0].id : null,
                      branchId: client?.primaryBranchId || current.branchId,
                    }))
                  }
                  itemToStringLabel={(client: ClientOption) => client.fullName}
                  itemToStringValue={(client: ClientOption) => client.fullName}
                  isItemEqualToValue={(item: ClientOption, value: ClientOption) =>
                    item.id === value.id
                  }
                >
                  <ComboboxInput placeholder="Найдите клиента по имени" showClear />
                  <ComboboxContent>
                    <ComboboxEmpty>Клиент не найден</ComboboxEmpty>
                    <ComboboxList>
                      {(client: ClientOption) => (
                        <ComboboxItem key={client.id} value={client}>
                          <div>
                            <div>{client.fullName}</div>
                            <div className="text-xs text-muted-foreground">
                              {client.phone || "Без телефона"} ·{" "}
                              {client.pets.map((pet: PetOption) => pet.alias).join(", ") ||
                                "Без питомцев"}
                            </div>
                          </div>
                        </ComboboxItem>
                      )}
                    </ComboboxList>
                  </ComboboxContent>
                </Combobox>
              </div>
              {canCreateClient && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="shrink-0"
                  onClick={() => setQuickClientOpen(true)}
                >
                  <Plus className="size-4" />
                  Новый клиент
                </Button>
              )}
            </div>
          </Field>
          <Field label="Питомец" required>
            <EntitySelect
              value={form.petId}
              onValueChange={(value) => setForm({ ...form, petId: value })}
              placeholder="Выберите питомца"
              items={(selectedClient?.pets || []).map((pet) => ({
                id: pet.id,
                label: `${pet.alias}${pet.type ? ` · ${animalTypeLabel(pet.type)}` : ""}`,
              }))}
            />
          </Field>
          <Field label="Врач" required>
            <EntitySelect
              value={form.doctorId}
              onValueChange={(value) => setForm({ ...form, doctorId: value })}
              placeholder={
                appointment && !form.doctorId && appointment.doctorName
                  ? `${appointment.doctorName} · историческая запись`
                  : "Выберите врача"
              }
              items={(options?.doctors || []).map((doctor) => ({
                id: doctor.id,
                label: doctor.name,
              }))}
            />
          </Field>
          <Field label="Филиал" required>
            <EntitySelect
              value={form.branchId}
              onValueChange={(value) => setForm({ ...form, branchId: value })}
              placeholder="Выберите филиал"
              items={(options?.branches || []).map((branch) => ({
                id: branch.id,
                label: branch.name,
              }))}
            />
          </Field>
          <Field label="Причина приёма" required>
            <EntitySelect
              value={form.reasonId}
              onValueChange={(reasonId) => {
                const selectedReason = (options?.reasons || []).find(
                  (item) => item.id === reasonId,
                );
                setForm((current) => ({
                  ...current,
                  reasonId,
                  reason: selectedReason?.name || current.reason,
                  durationMinutes:
                    selectedReason?.defaultDurationMinutes ||
                    current.durationMinutes,
                }));
              }}
              placeholder={
                appointment && !form.reasonId && form.reason
                  ? `${form.reason} · историческая причина`
                  : "Выберите причину приёма"
              }
              items={(options?.reasons || []).map((reason) => ({
                id: reason.id,
                label: `${reason.name} · ${reason.defaultDurationMinutes} мин`,
              }))}
            />
          </Field>
          <Field label="Кабинет или ресурс">
            <EntitySelect
              value={form.resourceId}
              onValueChange={(resourceId) =>
                setForm({
                  ...form,
                  resourceId,
                  room:
                    options?.resources.find((item) => item.id === resourceId)
                      ?.name || "",
                })
              }
              placeholder={
                appointment && !form.resourceId && form.room
                  ? `Историческое значение: ${form.room}`
                  : "Выберите ресурс"
              }
              items={(options?.resources || [])
                .filter(
                  (item) =>
                    item.branchId === form.branchId &&
                    item.operationalStatus === "available",
                )
                .map((item) => ({
                  id: item.id,
                  label: `${item.name}${item.capacity > 1 ? ` · вместимость ${item.capacity}` : ""}`,
                }))}
            />
          </Field>
          <Field label="Дата" required>
            <Popover>
              <PopoverTrigger
                render={
                  <Button variant="outline" className="w-full justify-start font-normal" />
                }
              >
                <CalendarDays />
                {format(form.date, "d MMMM yyyy", { locale: ru })}
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0">
                <Calendar
                  mode="single"
                  selected={form.date}
                  onSelect={(date) => date && setForm({ ...form, date })}
                  locale={ru}
                  weekStartsOn={1}
                />
              </PopoverContent>
            </Popover>
          </Field>
          <Field label="Время" required>
            <Input
              type="time"
              value={form.time}
              onChange={(event) =>
                setForm({ ...form, time: event.target.value })
              }
            />
          </Field>
          <Field label="Длительность" required>
            <EntitySelect
              value={form.durationMinutes}
              onValueChange={(value) =>
                setForm({ ...form, durationMinutes: value || 30 })
              }
              placeholder="Длительность"
              items={durations.map((duration) => ({
                id: duration,
                label: `${duration} мин`,
              }))}
            />
          </Field>
          <Field label="Окончание">
            <Input
              value={appointmentEndTime(form)}
              readOnly
              className="bg-muted/40"
            />
          </Field>
          <Field label="Статус">
            <StringSelect
              value={form.status}
              onValueChange={(value) =>
                setForm({ ...form, status: value as AppointmentStatus })
              }
              items={statuses.map((item) => ({
                value: item.value,
                label: item.label,
              }))}
            />
          </Field>
          {terminalStatuses.has(form.status) && (
            <div className="grid gap-4 rounded-lg border bg-muted/10 p-3 sm:col-span-2 sm:grid-cols-2">
              <Field
                label={
                  form.status === "completed"
                    ? "Результат приема"
                    : form.status === "no_show"
                      ? "Причина неявки"
                      : "Причина отмены"
                }
                required
              >
                <StringSelect
                  value={
                    (form.status === "completed"
                      ? form.visitResultCode
                      : form.cancellationReasonCode) || ""
                  }
                  onValueChange={(value) =>
                    setForm({
                      ...form,
                      ...(form.status === "completed"
                        ? { visitResultCode: value }
                        : { cancellationReasonCode: value }),
                    })
                  }
                  items={
                    form.status === "completed"
                      ? options?.visitResults || []
                      : form.status === "no_show"
                        ? options?.noShowReasons || []
                        : options?.cancellationReasons || []
                  }
                  placeholder="Выберите значение"
                />
              </Field>
              <Field label="Комментарий к статусу">
                <Input
                  value={
                    (form.status === "completed"
                      ? form.visitResultNote
                      : form.cancellationNote) || ""
                  }
                  onChange={(event) =>
                    setForm({
                      ...form,
                      ...(form.status === "completed"
                        ? { visitResultNote: event.target.value }
                        : { cancellationNote: event.target.value }),
                    })
                  }
                  placeholder="Необязательное уточнение"
                />
              </Field>
            </div>
          )}
          <div className="grid gap-4 sm:col-span-2 sm:grid-cols-2">
            <Field label="Канал записи">
              <StringSelect
                value={form.channel}
                onValueChange={(value) => setForm({ ...form, channel: value })}
                items={Object.entries(channelLabels).map(([value, label]) => ({
                  value,
                  label,
                }))}
              />
            </Field>
            <Field label="Сопровождающий">
              <Input
                value={form.escorterName}
                onChange={(event) =>
                  setForm({ ...form, escorterName: event.target.value })
                }
                placeholder="Имя сопровождающего"
              />
            </Field>
            <Field label="Направление" className="sm:col-span-2">
              <Input
                value={form.referral}
                onChange={(event) =>
                  setForm({ ...form, referral: event.target.value })
                }
                placeholder="Источник направления"
              />
            </Field>
            <Field label="Заметки" className="sm:col-span-2">
              <Textarea
                rows={3}
                value={form.notes}
                onChange={(event) => setForm({ ...form, notes: event.target.value })}
                placeholder="Внутренние заметки"
              />
            </Field>
          </div>
        </div>
      );
    }
    return (
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Клиент">
          <div className="rounded-lg border bg-muted/20 px-3 py-2 text-sm">
            {appointment?.clientName || "—"}
          </div>
        </Field>
        <Field label="Питомец">
          <div className="rounded-lg border bg-muted/20 px-3 py-2 text-sm">
            {appointment?.petName || "—"}
          </div>
        </Field>
        <Field label="Врач">
          <div className="rounded-lg border bg-muted/20 px-3 py-2 text-sm">
            {appointment?.doctorName || "—"}
          </div>
        </Field>
        <Field label="Филиал">
          <div className="rounded-lg border bg-muted/20 px-3 py-2 text-sm">
            {appointment?.branchName || "—"}
          </div>
        </Field>
        <Field label="Дата и время">
          <div className="rounded-lg border bg-muted/20 px-3 py-2 text-sm">
            {appointment
              ? `${format(new Date(appointment.appointmentAt), "d MMMM yyyy, HH:mm", { locale: ru })} · ${appointment.durationMinutes} мин`
              : "—"}
          </div>
        </Field>
        <Field label="Кабинет">
          <div className="rounded-lg border bg-muted/20 px-3 py-2 text-sm">
            {appointment?.resourceName || appointment?.room || "—"}
          </div>
        </Field>
        <Field label="Причина">
          <div className="rounded-lg border bg-muted/20 px-3 py-2 text-sm">
            {appointment?.reason || "—"}
          </div>
        </Field>
        {appointment?.channel ? (
          <Field label="Канал">
            <div className="rounded-lg border bg-muted/20 px-3 py-2 text-sm">
              {channelLabels[appointment.channel] || appointment.channel}
            </div>
          </Field>
        ) : null}
        {appointment?.referral ? (
          <Field label="Направление" className="sm:col-span-2">
            <div className="rounded-lg border bg-muted/20 px-3 py-2 text-sm">
              {appointment.referral}
            </div>
          </Field>
        ) : null}
        {appointment?.escorterName ? (
          <Field label="Сопровождающий">
            <div className="rounded-lg border bg-muted/20 px-3 py-2 text-sm">
              {appointment.escorterName}
            </div>
          </Field>
        ) : null}
        {appointment?.notes ? (
          <Field label="Заметки" className="sm:col-span-2">
            <div className="whitespace-pre-wrap rounded-lg border bg-muted/20 px-3 py-2 text-sm">
              {appointment.notes}
            </div>
          </Field>
        ) : null}
        {appointment?.visitResultCode ? (
          <Field label="Результат" className="sm:col-span-2">
            <div className="rounded-lg border bg-muted/20 px-3 py-2 text-sm">
              {appointment.visitResultCode}
              {appointment.visitResultNote ? ` — ${appointment.visitResultNote}` : ""}
            </div>
          </Field>
        ) : null}
        {appointment?.cancellationReasonCode ? (
          <Field label="Причина отмены" className="sm:col-span-2">
            <div className="rounded-lg border bg-muted/20 px-3 py-2 text-sm">
              {appointment.cancellationReasonCode}
              {appointment.cancellationNote ? ` — ${appointment.cancellationNote}` : ""}
            </div>
          </Field>
        ) : null}
      </div>
    );
  };

  const workspaceView = () => {
    if (!appointment) return null;
    const canUseAi = Boolean(user?.permissions.includes("ai.use"));
    const openAiWithPrompt = (prompt: string, autoSend = false) => {
      window.dispatchEvent(
        new CustomEvent("heew:open-copilot", {
          detail: { prompt, autoSend },
        }),
      );
    };
    return (
      <div className="space-y-4">
        {clinicalSummary && <ClinicalPetHeader summary={clinicalSummary} />}
        {canUseAi && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[#E4E7EC] bg-white px-3.5 py-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-[#E6F4F2] text-[#0F766E]">
                <Sparkles className="size-3.5" />
              </span>
              <div className="min-w-0">
                <p className="text-[12.5px] font-semibold text-[#111318]">
                  Heew AI для приёма
                </p>
                <p className="text-[11px] text-[#868C98]">
                  Подготовит сводку или черновик осмотра — подтверждение остаётся за врачом
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  openAiWithPrompt(
                    `Дай краткую сводку по пациенту ${appointment.petName}`,
                    true,
                  )
                }
                className="inline-flex h-7 items-center rounded-md border border-[#E4E7EC] bg-[#FAFBFB] px-2.5 text-[12px] font-medium text-[#111318] transition-colors hover:border-[#CFD5DF] hover:bg-white"
              >
                Сводка по пациенту
              </button>
              {canWriteWorkspace && (
                <button
                  type="button"
                  onClick={() =>
                    openAiWithPrompt(
                      `Создай черновик медкарты для питомца ${appointment.petName}: жалобы: , осмотр: , план: `,
                      false,
                    )
                  }
                  className="inline-flex h-7 items-center rounded-md bg-[#111318] px-2.5 text-[12px] font-medium text-white transition-colors hover:bg-[#232732]"
                >
                  Разобрать диктовку осмотра
                </button>
              )}
            </div>
          </div>
        )}
        {canWriteWorkspace ? (
          <>
            {medicalTemplates.length > 0 && (
              <div className="rounded-[10px] border border-[#E4E7EC] bg-[#FAFBFB] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[12.5px] font-semibold text-[#111318]">Клинические шаблоны</p>
                  <span className="text-[11.5px] text-[#868C98]">
                    Вставка в нужный раздел без удаления введённого текста
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {medicalTemplates.map((template) => (
                    <Button
                      key={template.id}
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 bg-white px-2.5 text-[12px] font-medium text-[#111318] hover:border-[#111318]/40"
                      onClick={() => applyMedicalTemplate(template)}
                    >
                      <span>{template.title}</span>
                      <span className="ml-1.5 text-[10.5px] font-normal text-[#868C98]">
                        {templateTargets.find((item) => item.value === template.target)?.label}
                      </span>
                    </Button>
                  ))}
                </div>
              </div>
            )}
            {medical && (
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Тип записи">
                  <StringSelect
                    value={medical.recordType || "consultation"}
                    onValueChange={(recordType) =>
                      setMedical({ ...medical, recordType })
                    }
                    items={Object.entries(recordTypeLabels).map(
                      ([value, label]) => ({ value, label }),
                    )}
                  />
                </Field>
                <Field label="Вес, кг">
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={medical.weight ?? ""}
                    onChange={(event) =>
                      setMedical({
                        ...medical,
                        weight: event.target.value
                          ? Number(event.target.value)
                          : null,
                      })
                    }
                  />
                </Field>
                <Field label="Температура, °C">
                  <Input
                    type="number"
                    min="20"
                    max="50"
                    step="0.1"
                    value={medical.temperature ?? ""}
                    onChange={(event) =>
                      setMedical({
                        ...medical,
                        temperature: event.target.value
                          ? Number(event.target.value)
                          : null,
                      })
                    }
                  />
                </Field>
                <Field label="Жалобы и анамнез" className="sm:col-span-3">
                  <ClinicalRichEditor
                    value={medical.complaint || ""}
                    onChange={(complaint) => setMedical({ ...medical, complaint })}
                    petId={appointment.petId}
                    contextType="medical_complaint"
                    minHeight="130px"
                  />
                </Field>
                <Field label="Осмотр" className="sm:col-span-3">
                  <ClinicalRichEditor
                    value={medical.description || ""}
                    onChange={(description) =>
                      setMedical({ ...medical, description })
                    }
                    petId={appointment.petId}
                    contextType="medical_exam"
                    minHeight="150px"
                  />
                </Field>
                <Field label="Диагноз" className="sm:col-span-3">
                  <ClinicalRichEditor
                    value={medical.diagnosis || ""}
                    onChange={(diagnosis) => setMedical({ ...medical, diagnosis })}
                    petId={appointment.petId}
                    contextType="medical_diagnosis"
                    minHeight="110px"
                  />
                </Field>
                <Field label="Назначения и рекомендации" className="sm:col-span-3">
                  <ClinicalRichEditor
                    value={medical.recommendation || ""}
                    onChange={(recommendation) =>
                      setMedical({ ...medical, recommendation })
                    }
                    petId={appointment.petId}
                    contextType="medical_recommendation"
                    minHeight="130px"
                  />
                </Field>
              </div>
            )}
            <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#EEF0F3] bg-white/95 px-4 py-3 backdrop-blur">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  onClick={() => saveWorkspace(false)}
                  disabled={isSaving || !medical}
                >
                  {isSaving && <Loader2 className="animate-spin" />}
                  Сохранить черновик
                </Button>
                {canComplete && (
                  <Button
                    className="bg-[#111318] text-white hover:bg-[#232732]"
                    onClick={() => saveWorkspace(true)}
                    disabled={isSaving || !medical}
                  >
                    {isSaving && <Loader2 className="animate-spin" />}
                    Завершить приём
                  </Button>
                )}
                {appointment.status !== "in_progress" &&
                  !terminalStatuses.has(appointment.status) &&
                  user?.permissions.includes("appointments.start") && (
                    <Button
                      className="bg-[#0F766E] text-white hover:bg-[#0D625B]"
                      onClick={startAppointment}
                      disabled={isSaving}
                    >
                      <CirclePlay />
                      Начать приём
                    </Button>
                  )}
              </div>
            </div>
          </>
        ) : (
          <p className="rounded-lg border bg-muted/20 p-4 text-sm text-muted-foreground">
            Нет прав на изменение медицинской записи.
          </p>
        )}
        {canViewEpisode && (
          <div className="border-t border-[#EEF0F3] pt-4">
            <ClinicalEpisodePanel
              appointmentId={appointment.id}
              revision={episodeRevision}
            />
          </div>
        )}
      </div>
    );
  };

  const petView = () => {
    if (!appointment) return null;
    return (
      <div className="space-y-4">
        {clinicalSummary && <ClinicalPetHeader summary={clinicalSummary} />}
        <RecordContextSection title="История приёмов питомца">
          {petAppointments.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              У питомца пока нет приёмов в этом периоде.
            </p>
          ) : (
            <div className="space-y-2">
              {petAppointments.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(`/appointments/${item.id}`)}
                  className={cn(
                    "flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left text-sm transition-colors hover:bg-muted/40",
                    item.id === appointment.id && "border-foreground/30 bg-muted/30",
                  )}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{item.reason}</span>
                    <span className="block text-xs text-muted-foreground">
                      {format(new Date(item.appointmentAt), "d MMM yyyy, HH:mm", {
                        locale: ru,
                      })}{" "}
                      · {item.doctorName}
                    </span>
                  </span>
                  <StatusBadge status={item.status} />
                </button>
              ))}
            </div>
          )}
        </RecordContextSection>
      </div>
    );
  };

  const episodeView = () => {
    if (!appointment) return null;
    return <ClinicalEpisodePanel appointmentId={appointment.id} revision={episodeRevision} />;
  };

  const financeView = () => {
    if (!appointment) return null;
    if (!canViewFinance) {
      return (
        <p className="rounded-lg border bg-muted/20 p-4 text-sm text-muted-foreground">
          Нет прав на просмотр счетов.
        </p>
      );
    }
    if (invoices.length === 0) {
      return (
        <p className="rounded-lg border bg-muted/20 p-4 text-sm text-muted-foreground">
          Счетов для этого приёма пока нет.
        </p>
      );
    }
    return (
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg border bg-muted/20 p-3">
            <div className="text-xs text-muted-foreground">Выставлено</div>
            <div className="text-lg font-semibold">
              {financeSummary.total.toLocaleString("ru-RU")} ₽
            </div>
          </div>
          <div className="rounded-lg border bg-muted/20 p-3">
            <div className="text-xs text-muted-foreground">Оплачено</div>
            <div className="text-lg font-semibold text-emerald-700">
              {financeSummary.paid.toLocaleString("ru-RU")} ₽
            </div>
          </div>
          <div className="rounded-lg border bg-muted/20 p-3">
            <div className="text-xs text-muted-foreground">Остаток</div>
            <div className="text-lg font-semibold text-amber-700">
              {financeSummary.balance.toLocaleString("ru-RU")} ₽
            </div>
          </div>
        </div>
        <div className="space-y-2">
          {invoices.map((item) => (
            <div
              key={item.id}
              className="flex flex-col gap-1 rounded-lg border px-3 py-2 text-sm sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <div className="font-medium">
                  Счет №{item.id}
                  <span
                    className={cn(
                      "ml-2 inline-flex rounded-full border px-2 py-0.5 text-xs",
                      item.status === "paid"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                        : item.status === "cancelled"
                          ? "border-zinc-200 bg-zinc-100 text-zinc-600"
                          : "border-amber-200 bg-amber-50 text-amber-900",
                    )}
                  >
                    {invoiceStatuses[item.status] || item.status}
                  </span>
                </div>
                <div className="text-xs text-muted-foreground">
                  {format(new Date(item.invoiceDate), "d MMM yyyy", { locale: ru })}
                  {item.notes ? ` · ${item.notes}` : ""}
                </div>
              </div>
              <div className="text-right">
                <div>{Number(item.amount || 0).toLocaleString("ru-RU")} ₽</div>
                <div className="text-xs text-muted-foreground">
                  оплачено {Number(item.paidAmount || 0).toLocaleString("ru-RU")} ₽
                </div>
              </div>
            </div>
          ))}
        </div>
        <Button variant="outline" size="sm" onClick={() => navigate("/billing")}>
          Перейти в биллинг
        </Button>
      </div>
    );
  };

  const historyView = () => {
    if (!appointment) return null;
    return (
      <div className="space-y-2">
        {historyEvents.length === 0 ? (
          <p className="rounded-lg border bg-muted/20 p-4 text-sm text-muted-foreground">
            История пуста. Переносы и подтверждения появятся здесь.
          </p>
        ) : (
          historyEvents.map((event) => (
            <div
              key={event.key}
              className="flex items-start gap-3 rounded-lg border px-3 py-2"
            >
              <span
                className={cn(
                  "mt-0.5 size-2 shrink-0 rounded-full",
                  event.kind === "move"
                    ? "bg-sky-500"
                    : event.kind === "confirmation"
                      ? "bg-emerald-500"
                      : "bg-zinc-300",
                )}
              />
              <div className="min-w-0">
                <div className="text-sm font-medium">{event.title}</div>
                {event.detail ? (
                  <div className="text-xs text-muted-foreground">{event.detail}</div>
                ) : null}
                <div className="text-xs text-muted-foreground">
                  {format(event.date, "d MMM yyyy, HH:mm", { locale: ru })}
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    );
  };

  const actions = (
    <>
      {!isNew && appointment && (
        <TaskCreateDialog
          variant="outline"
          context={{
            clientId: appointment.clientId,
            clientName: appointment.clientName,
            petId: appointment.petId,
            petName: appointment.petName,
            appointmentId: appointment.id,
          }}
        />
      )}
      {!isNew &&
        appointment &&
        !terminalStatuses.has(appointment.status) &&
        appointment.confirmationStatus !== "confirmed" &&
        user?.permissions.includes("appointments.update") && (
          <Button
            variant="outline"
            className="border-[#0F766E]/40 text-[#0F766E] hover:bg-[#E6F4F2]"
            onClick={async () => {
              setIsSaving(true);
              try {
                await api(`/api/appointments/${appointment.id}/confirmation`, {
                  method: "PATCH",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ confirmationStatus: "confirmed" }),
                });
                toast.success("Визит подтверждён");
                await loadAppointmentData(appointment.id);
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Не удалось подтвердить визит");
              } finally {
                setIsSaving(false);
              }
            }}
            disabled={isSaving}
          >
            <Check className="size-4" />
            Подтвердить визит
          </Button>
        )}
      {!isNew &&
        appointment &&
        !terminalStatuses.has(appointment.status) &&
        (appointment.status !== "in_progress" ? (
          <Button
            className="bg-[#111318] text-white hover:bg-[#232732]"
            onClick={startAppointment}
            disabled={isSaving}
          >
            {isSaving && <Loader2 className="animate-spin" />}
            Начать приём
          </Button>
        ) : activeTab !== "workspace" ? (
          <Button
            className="bg-[#0F766E] text-white hover:bg-[#0D625B]"
            onClick={() => setActiveTab("workspace")}
          >
            Перейти к осмотру
          </Button>
        ) : null)}
      {!isNew &&
        appointment &&
        user?.permissions.includes("appointments.update") &&
        !terminalStatuses.has(appointment.status) && (
          <Button
            variant="outline"
            onClick={() => setEditing((value) => !value)}
            disabled={isSaving}
          >
            <Pencil />
            {editing ? "Свернуть форму" : "Изменить"}
          </Button>
        )}
      {!isNew &&
        appointment &&
        appointment.status === "completed" &&
        appointment.doctorId &&
        user?.permissions.includes("appointments.create") && (
          <Button
            variant="outline"
            onClick={() => openRepeat(appointment)}
            disabled={isSaving}
          >
            <Copy />
            Повторить
          </Button>
        )}
      {!isNew &&
        appointment &&
        user?.permissions.includes("inventory.manage") &&
        !terminalStatuses.has(appointment.status) && (
          <Button
            variant="outline"
            onClick={() => setReservationAppointment(appointment)}
            disabled={isSaving}
          >
            <Bookmark />
            Зарезервировать
          </Button>
        )}
      {!isNew &&
        appointment &&
        user?.permissions.includes("appointments.update") &&
        !terminalStatuses.has(appointment.status) && (
          <Button
            variant="outline"
            className="text-destructive"
            onClick={() => changeStatus(appointment, "cancelled")}
            disabled={isSaving}
          >
            <Trash2 />
            Отменить
          </Button>
        )}
      {!isNew &&
        appointment &&
        user?.permissions.includes("appointments.update") &&
        !terminalStatuses.has(appointment.status) && (
          <Button
            variant="outline"
            className="text-destructive"
            onClick={() => changeStatus(appointment, "no_show")}
            disabled={isSaving}
          >
            <Clock3 />
            Неявка
          </Button>
        )}
      {isNew && (
        <Button onClick={saveAppointment} disabled={isSaving}>
          {isSaving && <Loader2 className="animate-spin" />}
          Создать запись
        </Button>
      )}
      {!isNew &&
        appointment &&
        (editing || isSaving) && (
          <Button onClick={saveAppointment} disabled={isSaving}>
            {isSaving && <Loader2 className="animate-spin" />}
            Сохранить изменения
          </Button>
        )}
    </>
  );

  const cancelledBanner =
    !isNew &&
    appointment &&
    (appointment.status === "cancelled" || appointment.status === "no_show") ? (
      <div
        className={cn(
          "rounded-xl border px-4 py-3",
          appointment.status === "no_show"
            ? "border-rose-200 bg-rose-50 text-rose-800"
            : "border-zinc-200 bg-zinc-50 text-zinc-600",
        )}
      >
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Trash2 className="size-4" />
          {appointment.status === "no_show" ? "Питомец не явился" : "Приём отменён"}
        </div>
        {appointment.cancellationReasonCode ? (
          <div className="mt-1 text-sm">
            Причина: {appointment.cancellationReasonCode}
          </div>
        ) : null}
        {appointment.cancellationNote ? (
          <div className="mt-0.5 text-sm opacity-80">
            {appointment.cancellationNote}
          </div>
        ) : null}
        {appointment.status === "cancelled" &&
          user?.permissions.includes("appointments.update") && (
            <Button
              variant="outline"
              size="sm"
              className="mt-2"
              onClick={() => changeStatus(appointment, "planned")}
            >
              <RotateCcw />
              Восстановить
            </Button>
          )}
      </div>
    ) : null;

  return (
    <div className="min-w-0 space-y-3">
      <div className="flex flex-col gap-2 rounded-xl border bg-card p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            {!isNew && appointment ? (
              <div className="flex items-center gap-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-full border bg-muted/30">
                  <AnimalTypeIcon type={appointment.petType} />
                </div>
                <div className="min-w-0">
                  <h1 className="truncate text-lg font-semibold leading-tight">
                    {appointment.petName}
                    <span className="font-normal text-muted-foreground">
                      {" "}
                      · {appointment.clientName}
                    </span>
                  </h1>
                  <p className="truncate text-sm text-muted-foreground">
                    {format(new Date(appointment.appointmentAt), "d MMMM yyyy", {
                      locale: ru,
                    })}{" "}
                    в {format(new Date(appointment.appointmentAt), "HH:mm")} ·{" "}
                    {appointment.reason}
                  </p>
                </div>
              </div>
            ) : (
              <h1 className="text-lg font-semibold">Новая запись на приём</h1>
            )}
            <div className="mt-3">
              <StatusLadder
                status={appointment?.status || "planned"}
                startedAt={appointment?.startedAt || null}
              />
            </div>
          </div>
        </div>
        {cancelledBanner}
      </div>

      <RecordWorkspace
        backLabel="К расписанию"
        onBack={backToSchedule}
        actions={actions}
        sidebar={sidebar}
        tabs={tabs}
        activeTab={activeTab}
        onTabChange={(tab) => setActiveTab(tab as CardTab)}
      >
        {activeTab === "reception" && receptionView()}
        {activeTab === "workspace" && workspaceView()}
        {activeTab === "pet" && petView()}
        {activeTab === "episode" && episodeView()}
        {activeTab === "finance" && financeView()}
        {activeTab === "history" && historyView()}
      </RecordWorkspace>

      <Dialog
        open={Boolean(structuredStatus)}
        onOpenChange={(open) => !open && setStructuredStatus(null)}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {structuredStatus?.status === "completed"
                ? "Результат приема"
                : structuredStatus?.status === "no_show"
                  ? "Причина неявки"
                  : "Причина отмены"}
            </DialogTitle>
            <DialogDescription>
              {structuredStatus?.appointment.petName} ·{" "}
              {structuredStatus?.appointment.clientName}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            <Field
              label={
                structuredStatus?.status === "completed"
                  ? "Структурированный результат"
                  : "Структурированная причина"
              }
            >
              <StringSelect
                value={structuredStatusCode}
                onValueChange={setStructuredStatusCode}
                items={structuredStatusOptions}
                placeholder="Выберите значение"
              />
            </Field>
            <Field label="Комментарий">
              <Textarea
                rows={4}
                value={structuredStatusNote}
                onChange={(event) => setStructuredStatusNote(event.target.value)}
                placeholder="Необязательное уточнение"
              />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setStructuredStatus(null)}>
              Отмена
            </Button>
            <Button onClick={saveStructuredStatus} disabled={isSaving}>
              {isSaving && <Loader2 className="animate-spin" />}
              Сохранить
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={declineCancelConfirmation}
        onOpenChange={(next) => {
          if (!next) setDeclineCancelConfirmation(false);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Отменить прием?</DialogTitle>
            <DialogDescription>
              Статус подтверждения изменен на «Отказ». Хотите отменить этот прием и
              освободить время в календаре?
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setDeclineCancelConfirmation(false);
                setDeclinedAutoCancel(true);
                void saveAppointment();
              }}
            >
              Нет, оставить
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                void saveAppointment();
              }}
            >
              Да, отменить
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(repeatSource)}
        onOpenChange={(open) => !open && setRepeatSource(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Повторный визит</DialogTitle>
            <DialogDescription>
              {repeatSource?.petName} · {repeatSource?.clientName}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-2 sm:grid-cols-2">
            <Field label="Дата" required>
              <Popover>
                <PopoverTrigger
                  render={
                    <Button variant="outline" className="w-full justify-start font-normal" />
                  }
                >
                  <CalendarDays />
                  {format(repeatDate, "d MMMM yyyy", { locale: ru })}
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0">
                  <Calendar
                    mode="single"
                    selected={repeatDate}
                    onSelect={(date) => date && setRepeatDate(date)}
                    locale={ru}
                    weekStartsOn={1}
                  />
                </PopoverContent>
              </Popover>
            </Field>
            <Field label="Время" required>
              <Input
                type="time"
                value={repeatTime}
                onChange={(event) => setRepeatTime(event.target.value)}
              />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRepeatSource(null)}>
              Отмена
            </Button>
            <Button onClick={createRepeatAppointment} disabled={isSaving}>
              {isSaving && <Loader2 className="animate-spin" />}
              Создать повторный визит
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={quickClientOpen} onOpenChange={setQuickClientOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Новый клиент и питомец</DialogTitle>
            <DialogDescription>
              Создайте клиента и питомца прямо сейчас — они сразу подставятся в запись.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <Field label="ФИО владельца" required>
              <Input
                value={quickClientForm.fullName}
                onChange={(e) => setQuickClientForm((f) => ({ ...f, fullName: e.target.value }))}
                placeholder="Иванова Мария Сергеевна"
              />
            </Field>
            <Field label="Телефон">
              <Input
                value={quickClientForm.phone}
                onChange={(e) => setQuickClientForm((f) => ({ ...f, phone: e.target.value }))}
                placeholder="+7 999 000-00-00"
              />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Кличка питомца" required>
                <Input
                  value={quickClientForm.petAlias}
                  onChange={(e) => setQuickClientForm((f) => ({ ...f, petAlias: e.target.value }))}
                  placeholder="Мурзик"
                />
              </Field>
              <Field label="Вид животного">
                <select
                  className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                  value={quickClientForm.petType}
                  onChange={(e) => setQuickClientForm((f) => ({ ...f, petType: e.target.value }))}
                >
                  <option value="cat">Кошка</option>
                  <option value="dog">Собака</option>
                  <option value="bird">Птица</option>
                  <option value="reptile">Рептилия</option>
                  <option value="other">Другое</option>
                </select>
              </Field>
            </div>
            <Field label="Порода">
              <Input
                value={quickClientForm.petBreed}
                onChange={(e) => setQuickClientForm((f) => ({ ...f, petBreed: e.target.value }))}
                placeholder="Например, Британская или Корги"
              />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setQuickClientOpen(false)} disabled={quickClientSaving}>
              Отмена
            </Button>
            <Button onClick={handleQuickCreateClient} disabled={quickClientSaving}>
              {quickClientSaving && <Loader2 className="animate-spin" />}
              Создать и выбрать
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {reservationAppointment && (
        <AppointmentReservationDialog
          appointmentId={reservationAppointment.id}
          appointmentLabel={`Приём #${reservationAppointment.id} · ${reservationAppointment.petName}`}
          open
          onOpenChange={(open) => {
            if (!open) setReservationAppointment(null);
          }}
        />
      )}
    </div>
  );
}