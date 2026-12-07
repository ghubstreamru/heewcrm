import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  addDays,
  addMonths,
  addWeeks,
  eachDayOfInterval,
  endOfDay,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  startOfDay,
  startOfMonth,
  startOfWeek,
  subDays,
  subMonths,
  subWeeks,
} from "date-fns";
import { ru } from "date-fns/locale";
import {
  BarChart3,
  Bookmark,
  CalendarDays,
  CalendarRange,
  Check,
  ChevronLeft,
  ChevronRight,
  CirclePlay,
  Copy,
  ExternalLink,
  Loader2,
  Moon,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  UsersRound,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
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
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { SavedViews } from "@/components/ui/saved-views";
import { cn } from "@/lib/utils";
import { formatClinicDateTime } from "@/lib/clinic-time";
import { useAuth } from "@/context/auth-context";
import {
  ClinicalPetHeader,
  type ClinicalPetSummary,
} from "@/components/medical/clinical-pet-header";
import { ClinicalRichEditor } from "@/components/medical/clinical-rich-editor";
import { TaskCreateDialog } from "@/components/tasks/task-create-dialog";
import { ClinicalEpisodePanel } from "@/components/medical/clinical-episode-panel";
import { animalTypeLabel } from "@/components/clients/animal-type-data";
import { AppointmentReservationDialog } from "@/components/inventory/appointment-reservation-dialog";
import { AppointmentCardPage } from "@/components/appointments/appointment-card-page";

type View = "calendar" | "kanban" | "list" | "schedule";
type CalendarMode = "doctors" | "day" | "week" | "month";
type AppointmentStatus =
  | "planned"
  | "confirmed"
  | "arrived"
  | "in_progress"
  | "completed"
  | "completed"
  | "cancelled"
  | "no_show";

type ConfirmationStatus = "not_sent" | "sent" | "delivered" | "confirmed" | "declined" | "failed";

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
type ScheduleIntervalType =
  "work" | "on_call" | "unavailable" | "vacation" | "sick_leave";
interface ScheduleInterval {
  id: number;
  branchId: number;
  doctorId: number;
  doctorName: string;
  startsAt: string;
  endsAt: string;
  intervalType: ScheduleIntervalType;
  note: string;
}
interface ScheduleTemplate {
  id: number;
  name: string;
  startTime: string;
  endTime: string;
  intervalType: ScheduleIntervalType;
  isSystem: number;
}
interface ScheduleConflict {
  id: number;
  doctorId: number;
  appointmentAt: string;
  durationMinutes: number;
  reason: string;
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
  {
    value: "planned",
    label: "Запланирован",
    tone: "border-sky-200 bg-sky-50 text-sky-800",
  },
  {
    value: "confirmed",
    label: "Подтвержден",
    tone: "border-indigo-200 bg-indigo-50 text-indigo-800",
  },
  {
    value: "arrived",
    label: "Ожидает",
    tone: "border-amber-200 bg-amber-50 text-amber-900",
  },
  {
    value: "in_progress",
    label: "Идет прием",
    tone: "border-violet-200 bg-violet-50 text-violet-800",
  },
  {
    value: "completed",
    label: "Завершен",
    tone: "border-emerald-200 bg-emerald-50 text-emerald-800",
  },
  {
    value: "cancelled",
    label: "Отменен",
    tone: "border-zinc-200 bg-zinc-100 text-zinc-600",
  },
  {
    value: "no_show",
    label: "Не явился",
    tone: "border-rose-200 bg-rose-50 text-rose-800",
  },
];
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
const hours = Array.from({ length: 13 }, (_, index) => index + 8);
const HOUR_HEIGHT = 60;
const scheduleTypes: Array<{
  value: ScheduleIntervalType;
  label: string;
  tone: string;
}> = [
  {
    value: "work",
    label: "Прием",
    tone: "border-emerald-200 bg-emerald-50 text-emerald-800",
  },
  {
    value: "on_call",
    label: "Дежурство",
    tone: "border-indigo-200 bg-indigo-50 text-indigo-800",
  },
  {
    value: "unavailable",
    label: "Выходной",
    tone: "border-zinc-200 bg-zinc-100 text-zinc-600",
  },
  {
    value: "vacation",
    label: "Отпуск",
    tone: "border-amber-200 bg-amber-50 text-amber-900",
  },
  {
    value: "sick_leave",
    label: "Больничный",
    tone: "border-rose-200 bg-rose-50 text-rose-800",
  },
];

function shiftCountLabel(count: number) {
  const tens = count % 100;
  const units = count % 10;
  const word = tens >= 11 && tens <= 14 ? "смен" : units === 1 ? "смена" : units >= 2 && units <= 4 ? "смены" : "смен";
  return `${count} ${word} за период`;
}

const shortWeekdayLabels = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];

function shortWeekday(date: Date) {
  return shortWeekdayLabels[date.getDay()];
}

function splitScheduleDoctorName(name: string) {
  const match = name.match(/^(.*?)\s*\(([^)]+)\)$/);
  return match ? { name: match[1], role: match[2] } : { name, role: "" };
}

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

function periodFor(mode: CalendarMode, anchor: Date) {
  if (mode === "day" || mode === "doctors")
    return { from: startOfDay(anchor), to: endOfDay(anchor), days: [anchor] };
  if (mode === "week") {
    const from = startOfWeek(anchor, { weekStartsOn: 1 });
    return {
      from,
      to: endOfWeek(anchor, { weekStartsOn: 1 }),
      days: eachDayOfInterval({ start: from, end: addDays(from, 6) }),
    };
  }
  const monthStart = startOfMonth(anchor);
  const from = startOfWeek(monthStart, { weekStartsOn: 1 });
  const to = endOfWeek(endOfMonth(anchor), { weekStartsOn: 1 });
  return { from, to, days: eachDayOfInterval({ start: from, end: to }) };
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

export function AppointmentsPage({
  navigate,
  appointmentId,
  isNew = false,
}: {
  navigate: (path: string) => void;
  appointmentId?: number | null;
  isNew?: boolean;
}) {
  const { user } = useAuth();
  const [view, setView] = useState<View>("calendar");
  const [calendarMode, setCalendarMode] = useState<CalendarMode>("doctors");
  const [previewAppointment, setPreviewAppointment] = useState<Appointment | null>(null);
  const [anchor, setAnchor] = useState(new Date());
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [options, setOptions] = useState<AppointmentOptions>({
    branches: [],
    doctors: [],
    clients: [],
    reasons: [],
    resources: [],
    visitResults: [],
    cancellationReasons: [],
    noShowReasons: [],
    preferences: {
      autoCancelOnDecline: false,
      showConfirmationIndicators: true,
      colorByReason: false,
    },
  });
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [branchFilter, setBranchFilter] = useState("all");
  const [doctorFilter, setDoctorFilter] = useState("all");
  const [resourceFilter, setResourceFilter] = useState("all");
  const [isLoading, setIsLoading] = useState(true);
  const [editing, setEditing] = useState<Appointment | null>(null);
  const [form, setForm] = useState<AppointmentForm>(emptyForm());
  const [isFormOpen, setIsFormOpen] = useState(false);
  const queryPrefillAppliedRef = useRef(false);
  const [reservationAppointment, setReservationAppointment] = useState<Appointment | null>(null);
  const [declineCancelConfirmation, setDeclineCancelConfirmation] = useState(false);
  const [declinedAutoCancel, setDeclinedAutoCancel] = useState(false);
  const [pendingCancelAppointment, setPendingCancelAppointment] = useState<Appointment | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [workspaceAppointment, setWorkspaceAppointment] =
    useState<Appointment | null>(null);
  const [episodeRevision, setEpisodeRevision] = useState(0);
  const [medical, setMedical] = useState<MedicalRecord | null>(null);
  const [clinicalSummary, setClinicalSummary] =
    useState<ClinicalPetSummary | null>(null);
  const [structuredStatus, setStructuredStatus] = useState<{
    appointment: Appointment;
    status: "completed" | "cancelled" | "no_show";
  } | null>(null);
  const [structuredStatusCode, setStructuredStatusCode] = useState("");
  const [structuredStatusNote, setStructuredStatusNote] = useState("");
  const [moveHistory] = useState<AppointmentMoveHistory[]>([]);
  const [isMoveHistoryLoading] = useState(false);
  const [repeatSource, setRepeatSource] = useState<Appointment | null>(null);
  const [repeatDate, setRepeatDate] = useState(new Date());
  const [repeatTime, setRepeatTime] = useState("09:00");
  const [medicalTemplates, setMedicalTemplates] = useState<MedicalTemplate[]>(
    [],
  );
  const [isTemplateDialogOpen, setIsTemplateDialogOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] =
    useState<MedicalTemplate | null>(null);
  const [archivingTemplate, setArchivingTemplate] =
    useState<MedicalTemplate | null>(null);
  const [calendarSchedule, setCalendarSchedule] = useState<ScheduleInterval[]>(
    [],
  );
  const [templateForm, setTemplateForm] = useState<{
    title: string;
    target: MedicalTemplate["target"];
    content: string;
  }>({ title: "", target: "complaint", content: "" });

  const period = useMemo(
    () => periodFor(calendarMode, anchor),
    [calendarMode, anchor],
  );
  const selectedClient =
    options.clients.find((client) => client.id === form.clientId) || null;
  const selectedReason =
    options.reasons.find((reason) => reason.id === form.reasonId) || null;
  const reasonColorOf = (appt: Appointment): string | undefined =>
    options.preferences.colorByReason
      ? options.reasons.find((reason) => reason.id === appt.reasonId)?.color
      : undefined;
  const structuredStatusOptions =
    structuredStatus?.status === "completed"
      ? options.visitResults
      : structuredStatus?.status === "no_show"
        ? options.noShowReasons
        : options.cancellationReasons;

  const loadOptions = useCallback(async () => {
    try {
      setOptions(await api<AppointmentOptions>("/api/appointments/options"));
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Не удалось загрузить справочники",
      );
    }
  }, []);

  const loadMedicalTemplates = useCallback(async () => {
    try {
      const result = await api<{ items: MedicalTemplate[] }>(
        "/api/medical-record-templates",
      );
      setMedicalTemplates(result.items);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Не удалось загрузить клинические шаблоны",
      );
    }
  }, []);

  const loadAppointments = useCallback(async () => {
    setIsLoading(true);
    const params = new URLSearchParams({
      from: period.from.toISOString(),
      to: new Date(period.to.getTime() + 1).toISOString(),
    });
    if (query.trim()) params.set("query", query.trim());
    if (statusFilter === "archived") params.set("archived", "1");
    else if (statusFilter !== "all") params.set("status", statusFilter);
    else if (options?.preferences.autoCancelOnDecline)
      params.set("hideCancelled", "1");
    if (branchFilter !== "all") params.set("branchId", branchFilter);
    if (doctorFilter !== "all") params.set("doctorId", doctorFilter);
    if (resourceFilter !== "all") params.set("resourceId", resourceFilter);
    try {
      const result = await api<{ items: Appointment[] }>(
        `/api/appointments?${params}`,
      );
      setAppointments(result.items);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Не удалось загрузить приемы",
      );
    } finally {
      setIsLoading(false);
    }
  }, [
    branchFilter,
    doctorFilter,
    resourceFilter,
    period.from,
    period.to,
    query,
    statusFilter,
    options,
  ]);

  useEffect(() => {
    if (!isNew) return;
    const params = new URLSearchParams(window.location.search);
    params.set("new", "1");
    navigate(`/appointments?${params.toString()}`);
  }, [isNew, navigate]);

  useEffect(() => {
    if (isNew || appointmentId || queryPrefillAppliedRef.current) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("new") !== "1") return;
    if (!options.branches.length && !options.clients.length) return;
    queryPrefillAppliedRef.current = true;
    const base = emptyForm(anchor);
    const dateParam = params.get("date");
    const timeParam = params.get("time");
    const clientParam = Number(params.get("clientId")) || null;
    const petParam = Number(params.get("petId")) || null;
    const doctorParam = Number(params.get("doctorId")) || null;
    if (dateParam) {
      const parsed = new Date(`${dateParam}T00:00:00`);
      if (!Number.isNaN(parsed.getTime())) base.date = parsed;
    }
    if (timeParam) base.time = timeParam;
    if (doctorParam) base.doctorId = doctorParam;
    if (clientParam) {
      const matched = options.clients.find((c) => c.id === clientParam);
      if (matched) {
        base.clientId = matched.id;
        base.petId = petParam
          ? matched.pets.find((p) => p.id === petParam)?.id || null
          : matched.pets.length === 1
            ? matched.pets[0].id
            : null;
        base.branchId = matched.primaryBranchId || options.branches[0]?.id || null;
      }
    }
    if (!base.branchId && options.branches.length > 0) {
      base.branchId = options.branches[0].id;
    }
    setEditing(null);
    setForm(base);
    setIsFormOpen(true);
  }, [anchor, appointmentId, isNew, options.branches, options.clients]);

  useEffect(() => {
    if (!isFormOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsFormOpen(false);
        if (appointmentId) navigate("/appointments");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [appointmentId, isFormOpen, navigate]);

  useEffect(() => {
    loadOptions();
    loadMedicalTemplates();
  }, [loadMedicalTemplates, loadOptions]);
  useEffect(() => {
    const timer = window.setTimeout(loadAppointments, 250);
    return () => window.clearTimeout(timer);
  }, [loadAppointments]);

  useEffect(() => {
    if (!isNew && !appointmentId) {
      void loadAppointments();
    }
  }, [isNew, appointmentId, loadAppointments]);
  useEffect(() => {
    const branchIds =
      branchFilter !== "all"
        ? [branchFilter]
        : options.branches.map((b) => String(b.id));
    if (!branchIds.length) {
      setCalendarSchedule([]);
      return;
    }
    Promise.all(
      branchIds.map((bId) => {
        const params = new URLSearchParams({
          from: period.from.toISOString(),
          to: new Date(period.to.getTime() + 1).toISOString(),
          branchId: bId,
        });
        return api<{ items: ScheduleInterval[] }>(`/api/doctor-schedules?${params}`)
          .then((result) => result.items || [])
          .catch(() => []);
      }),
    ).then((groups) => {
      const merged = groups.flat();
      setCalendarSchedule(
        doctorFilter !== "all"
          ? merged.filter((item) => String(item.doctorId) === doctorFilter)
          : merged,
      );
    });
  }, [branchFilter, doctorFilter, options.branches, period.from, period.to]);

  const openCreate = (date = anchor, hour = 10, prefilledDoctorId?: number | null) => {
    setEditing(null);
    const base = emptyForm(date);
    base.time = `${String(hour).padStart(2, "0")}:00`;
    if (prefilledDoctorId) {
      base.doctorId = prefilledDoctorId;
    } else if (doctorFilter !== "all") {
      base.doctorId = Number(doctorFilter) || null;
    }
    if (branchFilter !== "all") {
      base.branchId = Number(branchFilter) || null;
    } else if (options.branches.length > 0) {
      base.branchId = options.branches[0].id;
    }
    setForm(base);
    setIsFormOpen(true);
  };

const openEdit = (appointment: Appointment) => {
    navigate(`/appointments/${appointment.id}`);
  };

  const openRepeat = (appointment: Appointment) => {
    const sourceDate = new Date(appointment.appointmentAt);
    let proposedDate = addDays(sourceDate, 7);
    if (proposedDate <= new Date()) {
      proposedDate = addDays(new Date(), 7);
      proposedDate.setHours(sourceDate.getHours(), sourceDate.getMinutes(), 0, 0);
    }
    setRepeatSource(appointment);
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
      await api(`/api/appointments/${repeatSource.id}/repeat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ appointmentAt: appointmentAt.toISOString() }),
      });
      toast.success("Повторный визит создан");
      setRepeatSource(null);
      setAnchor(appointmentAt);
      await loadAppointments();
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
    const canKeepLegacyDoctor = Boolean(
      editing &&
      !form.doctorId &&
      editing.doctorName &&
      ["completed", "cancelled", "no_show"].includes(editing.status),
    );
    if (
      !form.clientId ||
      !form.petId ||
      (!form.doctorId && !canKeepLegacyDoctor) ||
      !form.branchId ||
      !form.reason.trim() ||
      (!editing && !form.reasonId)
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
    if ((form.status === "cancelled" || form.status === "no_show") && !form.cancellationReasonCode) {
      toast.error("Укажите причину");
      return;
    }
    const [hoursValue, minutesValue] = form.time.split(":").map(Number);
    const appointmentAt = new Date(form.date);
    appointmentAt.setHours(hoursValue, minutesValue, 0, 0);

    setIsSaving(true);
    try {
      const isStatusChangedToTerminal =
        editing &&
        form.status !== editing.status &&
        ["completed", "cancelled", "no_show"].includes(form.status);

      const payload = {
        ...form,
        appointmentAt: appointmentAt.toISOString(),
      };
      
      let finalStatus = form.status;

      if (declineCancelConfirmation) {
        finalStatus = "cancelled";
      }

      if (isStatusChangedToTerminal || declineCancelConfirmation) {
        if (editing) {
           payload.status = editing.status; // Keep original status for the PUT request
        } else {
           payload.status = finalStatus;
        }
      }

      // 1. Save general fields
      await api(
        editing ? `/api/appointments/${editing.id}` : "/api/appointments",
        {
          method: editing ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      
      // 2. Apply terminal status if it was changed
      if (editing && (isStatusChangedToTerminal || declineCancelConfirmation)) {
        const statusPayload: Record<string, string> = {};
        if (finalStatus === "completed") {
          statusPayload.reasonCode = form.visitResultCode || "";
          statusPayload.comment = form.visitResultNote || "";
        } else {
          statusPayload.reasonCode = form.cancellationReasonCode || "client_request";
          statusPayload.comment = form.cancellationNote || "";
        }

        await api(`/api/appointments/${editing.id}/status`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: finalStatus, ...statusPayload }),
        });
      }

      toast.success(editing ? "Запись обновлена" : "Запись создана");
      setIsFormOpen(false);
      setDeclineCancelConfirmation(false);
      await loadAppointments();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Не удалось сохранить запись",
      );
    } finally {
      setIsSaving(false);
      setDeclinedAutoCancel(false);
    }
  };

  const applyStatusChange = async (
    appointment: Appointment,
    status: AppointmentStatus,
    payload: Record<string, string> = {},
  ) => {
    try {
      await api(`/api/appointments/${appointment.id}/status`, {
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
      if (status === "completed" && workspaceAppointment?.id === appointment.id) {
        setWorkspaceAppointment(null);
        setClinicalSummary(null);
      }
      await loadAppointments();
      return true;
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Не удалось изменить статус",
      );
      return false;
    }
  };

  const changeStatus = (
    appointment: Appointment,
    status: AppointmentStatus,
  ) => {
    if (status === "cancelled" && options?.preferences.autoCancelOnDecline) {
      setPendingCancelAppointment(appointment);
      return;
    }
    if (terminalStatuses.has(status)) {
      setStructuredStatus({
        appointment,
        status: status as "completed" | "cancelled" | "no_show",
      });
      setStructuredStatusCode(
        status === "completed"
          ? appointment.visitResultCode
          : appointment.cancellationReasonCode,
      );
      setStructuredStatusNote(
        status === "completed"
          ? appointment.visitResultNote
          : appointment.cancellationNote,
      );
      return;
    }
    void applyStatusChange(appointment, status);
  };

  const handleAutoCancelConfirm = () => {
    if (!pendingCancelAppointment) return;
    const appointment = pendingCancelAppointment;
    setPendingCancelAppointment(null);
    setStructuredStatus({
      appointment,
      status: "cancelled",
    });
    setStructuredStatusCode(appointment.cancellationReasonCode || "");
    setStructuredStatusNote(appointment.cancellationNote || "");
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
    if (success) setStructuredStatus(null);
    setIsSaving(false);
  };

  const startAppointment = async (appointment: Appointment) => {
    try {
      await api(`/api/appointments/${appointment.id}/start`, {
        method: "POST",
      });
      const workspace = await api<{
        appointment: Appointment;
        medicalRecord: MedicalRecord;
        clinicalSummary: ClinicalPetSummary;
      }>(`/api/appointments/${appointment.id}/workspace`);
      setWorkspaceAppointment(workspace.appointment);
      setMedical(workspace.medicalRecord);
      setClinicalSummary(workspace.clinicalSummary);
      setEpisodeRevision((value) => value + 1);
      await loadAppointments();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Не удалось запустить прием",
      );
    }
  };

  const saveWorkspace = async (complete = false) => {
    if (!workspaceAppointment || !medical) return;
    setIsSaving(true);
    try {
      await api(`/api/appointments/${workspaceAppointment.id}/workspace`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(medical),
      });
      setEpisodeRevision((value) => value + 1);
      if (complete) {
        changeStatus(workspaceAppointment, "completed");
      } else {
        const refreshed = await api<{
          clinicalSummary: ClinicalPetSummary;
        }>(`/api/appointments/${workspaceAppointment.id}/workspace`);
        setClinicalSummary(refreshed.clinicalSummary);
      }
      toast.success(
        complete
          ? "Медкарта сохранена. Укажите результат приема"
          : "Черновик сохранен",
      );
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

  const openCreateMedicalTemplate = () => {
    setEditingTemplate(null);
    setTemplateForm({ title: "", target: "complaint", content: "" });
    setIsTemplateDialogOpen(true);
  };

  const openEditMedicalTemplate = (template: MedicalTemplate) => {
    setEditingTemplate(template);
    setTemplateForm({
      title: template.title,
      target: template.target,
      content: template.content,
    });
    setIsTemplateDialogOpen(true);
  };

  const saveMedicalTemplate = async () => {
    if (!templateForm.title.trim() || !templateForm.content.trim()) {
      toast.error("Заполните название и текст шаблона");
      return;
    }
    setIsSaving(true);
    try {
      await api(
        editingTemplate
          ? `/api/medical-record-templates/${editingTemplate.id}`
          : "/api/medical-record-templates",
        {
          method: editingTemplate ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(templateForm),
        },
      );
      toast.success(
        editingTemplate
          ? "Клинический шаблон обновлен"
          : "Клинический шаблон создан",
      );
      setIsTemplateDialogOpen(false);
      setEditingTemplate(null);
      setTemplateForm({ title: "", target: "complaint", content: "" });
      await loadMedicalTemplates();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Не удалось сохранить шаблон",
      );
    } finally {
      setIsSaving(false);
    }
  };

  const archiveMedicalTemplate = async () => {
    if (!archivingTemplate) return;
    setIsSaving(true);
    try {
      await api(`/api/medical-record-templates/${archivingTemplate.id}`, {
        method: "DELETE",
      });
      toast.success("Клинический шаблон перемещен в архив");
      setArchivingTemplate(null);
      await loadMedicalTemplates();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Не удалось архивировать шаблон",
      );
    } finally {
      setIsSaving(false);
    }
  };

  const movePeriod = (direction: -1 | 1) => {
    if (calendarMode === "day" || calendarMode === "doctors")
      setAnchor(direction < 0 ? subDays(anchor, 1) : addDays(anchor, 1));
    else if (calendarMode === "week")
      setAnchor(direction < 0 ? subWeeks(anchor, 1) : addWeeks(anchor, 1));
    else setAnchor(direction < 0 ? subMonths(anchor, 1) : addMonths(anchor, 1));
  };

  if (appointmentId) {
    return (
      <AppointmentCardPage key={appointmentId} appointmentId={appointmentId} navigate={navigate} />
    );
  }

  const activeFilterCount =
    (branchFilter !== "all" ? 1 : 0) +
    (doctorFilter !== "all" ? 1 : 0) +
    (resourceFilter !== "all" ? 1 : 0) +
    (statusFilter !== "all" ? 1 : 0);

  const periodLabel =
    calendarMode === "day" || calendarMode === "doctors"
      ? format(anchor, "dd.MM.yyyy (EEEEEE)", { locale: ru })
      : calendarMode === "week"
        ? `${format(period.from, "dd.MM")} — ${format(period.to, "dd.MM.yyyy")}`
        : format(anchor, "LLLL yyyy", { locale: ru });

  return (
    <div className="flex min-h-[calc(100vh-3.5rem)] w-full max-w-none flex-col bg-[#F6F7F8]">
      {/* Compact 2-Row Clinical Dispatch Header */}
      <div className="border-b border-[#E4E7EC] bg-white px-4 lg:px-6">
        {/* Row 1: Title + Section tabs | View switcher + Primary CTA */}
        <div className="flex h-[52px] items-center justify-between gap-3 border-b border-[#EEF0F3]">
          <div className="flex items-center gap-6">
            <h1
              className="text-[20px] font-semibold leading-none tracking-[-0.02em] text-[#111318]"
              style={{ fontFamily: "var(--font-heading)" }}
            >
              Расписание
            </h1>
            <nav className="flex h-[52px] items-stretch gap-5" aria-label="Раздел расписания">
              <button
                type="button"
                onClick={() => view === "schedule" && setView("calendar")}
                className={cn(
                  "inline-flex items-center border-b-2 text-[13px] font-medium transition-colors",
                  view !== "schedule"
                    ? "border-[#111318] text-[#111318]"
                    : "border-transparent text-[#525866] hover:text-[#111318]",
                )}
              >
                Приёмы
              </button>
              {user?.permissions.includes("schedules.view") && (
                <button
                  type="button"
                  onClick={() => setView("schedule")}
                  className={cn(
                    "inline-flex items-center border-b-2 text-[13px] font-medium transition-colors",
                    view === "schedule"
                      ? "border-[#111318] text-[#111318]"
                      : "border-transparent text-[#525866] hover:text-[#111318]",
                  )}
                >
                  Графики смен
                </button>
              )}
            </nav>
          </div>

          <div className="flex items-center gap-2.5">
            {view !== "schedule" && (
              <div
                className="inline-flex rounded-lg bg-[#ECEEF2] p-[3px]"
                role="tablist"
                aria-label="Вид расписания"
              >
                {(
                  [
                    { id: "calendar", label: "Календарь" },
                    { id: "kanban", label: "Очередь дня" },
                    { id: "list", label: "Список" },
                  ] as const
                ).map((tabItem) => (
                  <button
                    key={tabItem.id}
                    type="button"
                    role="tab"
                    aria-selected={view === tabItem.id}
                    onClick={() => setView(tabItem.id)}
                    className={cn(
                      "rounded-[6px] px-2.5 py-1 text-[12.5px] font-medium transition-colors",
                      view === tabItem.id
                        ? "bg-white text-[#111318] shadow-[0_1px_2px_rgba(17,19,24,0.06)]"
                        : "text-[#525866] hover:text-[#111318]",
                    )}
                  >
                    {tabItem.label}
                  </button>
                ))}
              </div>
            )}
            {view !== "schedule" && user?.permissions.includes("appointments.create") && (
              <button
                type="button"
                onClick={() => openCreate()}
                className="inline-flex h-[34px] items-center gap-1.5 rounded-lg bg-[#111318] px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-[#232732]"
              >
                <Plus className="size-4" />
                Новая запись
              </button>
            )}
          </div>
        </div>

        {/* Row 2: Unified Date Nav + Calendar Mode + Search + Compact Filters Popover */}
        {view !== "schedule" && (
          <div className="flex flex-wrap items-center justify-between gap-2.5 py-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center rounded-lg border border-[#E4E7EC] bg-white">
                <button
                  type="button"
                  onClick={() => movePeriod(-1)}
                  className="flex h-8 w-8 items-center justify-center text-[#525866] hover:bg-[#F6F7F8] hover:text-[#111318]"
                  aria-label="Предыдущий период"
                >
                  <ChevronLeft className="size-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setAnchor(new Date())}
                  className="h-8 border-x border-[#EEF0F3] px-2.5 text-[12.5px] font-medium text-[#111318] hover:bg-[#F6F7F8]"
                >
                  Сегодня
                </button>
                <button
                  type="button"
                  onClick={() => movePeriod(1)}
                  className="flex h-8 w-8 items-center justify-center text-[#525866] hover:bg-[#F6F7F8] hover:text-[#111318]"
                  aria-label="Следующий период"
                >
                  <ChevronRight className="size-4" />
                </button>
              </div>
              <span className="text-[13.5px] font-semibold capitalize tabular-nums text-[#111318]">
                {periodLabel}
              </span>
              {view === "calendar" && (
                <div className="ml-1 inline-flex rounded-lg bg-[#ECEEF2] p-[2px]" role="tablist" aria-label="Масштаб календаря">
                  {(
                    [
                      { id: "doctors", label: "По врачам" },
                      { id: "day", label: "День" },
                      { id: "week", label: "Неделя" },
                      { id: "month", label: "Месяц" },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      role="tab"
                      aria-selected={calendarMode === m.id}
                      onClick={() => setCalendarMode(m.id)}
                      className={cn(
                        "rounded-[6px] px-2.5 py-1 text-[12px] font-medium transition-colors",
                        calendarMode === m.id
                          ? "bg-white text-[#111318] shadow-[0_1px_2px_rgba(17,19,24,0.06)]"
                          : "text-[#525866] hover:text-[#111318]",
                      )}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-64">
                <Search className="pointer-events-none absolute left-2.5 top-2 size-4 text-[#868C98]" />
                <Input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Поиск по клиенту, питомцу..."
                  className="h-8 border-[#E4E7EC] bg-[#FAFBFB] pl-8 text-[12.5px] focus-visible:bg-white"
                />
              </div>

              <Popover>
                <PopoverTrigger
                  render={
                    <button
                      type="button"
                      className={cn(
                        "inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-[12.5px] font-medium transition-colors",
                        activeFilterCount > 0
                          ? "border-[#0F766E]/40 bg-[#E6F4F2] text-[#0F766E]"
                          : "border-[#E4E7EC] bg-white text-[#525866] hover:text-[#111318]",
                      )}
                    >
                      <SlidersHorizontal className="size-3.5" />
                      <span>Фильтры</span>
                      {activeFilterCount > 0 && (
                        <span className="rounded-full bg-[#0F766E] px-1.5 py-0.2 text-[11px] font-semibold tabular-nums text-white">
                          {activeFilterCount}
                        </span>
                      )}
                    </button>
                  }
                />
                <PopoverContent align="end" className="w-72 space-y-3 p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[13px] font-semibold text-[#111318]">Фильтры расписания</span>
                    {activeFilterCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setBranchFilter("all");
                          setDoctorFilter("all");
                          setResourceFilter("all");
                          setStatusFilter("all");
                        }}
                        className="text-[12px] font-medium text-[#0F766E] hover:underline"
                      >
                        Сбросить
                      </button>
                    )}
                  </div>
                  <div className="space-y-2.5">
                    <div className="space-y-1">
                      <Label className="text-[11.5px] text-[#525866]">Филиал</Label>
                      <FilterSelect
                        className="w-full"
                        value={branchFilter}
                        onValueChange={setBranchFilter}
                        placeholder="Все филиалы"
                        items={options.branches.map((item) => ({ value: String(item.id), label: item.name }))}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11.5px] text-[#525866]">Врач</Label>
                      <FilterSelect
                        className="w-full"
                        value={doctorFilter}
                        onValueChange={setDoctorFilter}
                        placeholder="Все врачи"
                        items={options.doctors.map((item) => ({ value: String(item.id), label: item.name }))}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11.5px] text-[#525866]">Кабинет / ресурс</Label>
                      <FilterSelect
                        className="w-full"
                        value={resourceFilter}
                        onValueChange={setResourceFilter}
                        placeholder="Все ресурсы"
                        items={options.resources
                          .filter((item) => branchFilter === "all" || String(item.branchId) === branchFilter)
                          .map((item) => ({ value: String(item.id), label: item.name }))}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11.5px] text-[#525866]">Статус</Label>
                      <FilterSelect
                        className="w-full"
                        value={statusFilter}
                        onValueChange={setStatusFilter}
                        placeholder="Все статусы"
                        items={[
                          ...statuses.map((item) => ({ value: item.value, label: item.label })),
                          ...(options?.preferences.autoCancelOnDecline
                            ? [{ value: "archived", label: "Архив (отменённые)" }]
                            : []),
                        ]}
                      />
                    </div>
                    <div className="border-t border-[#EEF0F3] pt-2.5">
                      <SavedViews
                        pageKey="appointments"
                        align="start"
                        triggerClassName="w-full justify-between"
                        currentFilters={{ branchFilter, doctorFilter, resourceFilter, statusFilter }}
                        currentColumns={[]}
                        currentSortField=""
                        currentSortDirection="asc"
                        onApply={(savedView) => {
                          const f = savedView.filters as Record<string, string>;
                          if (f.branchFilter) setBranchFilter(f.branchFilter);
                          if (f.doctorFilter) setDoctorFilter(f.doctorFilter);
                          if (f.resourceFilter) setResourceFilter(f.resourceFilter);
                          if (f.statusFilter) setStatusFilter(f.statusFilter);
                        }}
                      />
                    </div>
                  </div>
                </PopoverContent>
              </Popover>
            </div>
          </div>
        )}
      </div>

      <div
        className={cn(
          "flex-1 overflow-auto",
          view === "calendar" ? "bg-white p-0" : "bg-[#F6F7F8] p-3.5 lg:px-6 lg:py-4",
        )}
      >
        {view === "calendar" && (
          <CalendarView
            mode={calendarMode}
            anchor={anchor}
            period={period}
            appointments={appointments}
            doctors={options.doctors}
            schedule={calendarSchedule}
            isLoading={isLoading}
            openCreate={openCreate}
            openEdit={(item) => setPreviewAppointment(item)}
            showConfirmationIndicators={options?.preferences?.showConfirmationIndicators ?? true}
            reasonColorOf={reasonColorOf}
          />
        )}
        {view === "kanban" && (
          <KanbanView
            appointments={appointments}
            isLoading={isLoading}
            navigate={navigate}
            openEdit={openEdit}
            openRepeat={openRepeat}
            startAppointment={startAppointment}
            changeStatus={changeStatus}
            showConfirmationIndicators={options?.preferences?.showConfirmationIndicators ?? true}
            reasonColorOf={reasonColorOf}
          />
        )}
        {view === "list" && (
          <ListView
            appointments={appointments}
            isLoading={isLoading}
            navigate={navigate}
            openEdit={openEdit}
            openRepeat={openRepeat}
            startAppointment={startAppointment}
            changeStatus={changeStatus}
            showConfirmationIndicators={options?.preferences?.showConfirmationIndicators ?? true}
            reasonColorOf={reasonColorOf}
          />
        )}
        {view === "schedule" && user?.permissions.includes("schedules.view") && (
          <ScheduleManager
            options={options}
            initialWeek={anchor}
            canManage={Boolean(user.permissions.includes("schedules.manage"))}
          />
        )}
      </div>

      {/* Right Slide-Over Quick Preview Drawer for Calendar Appointments */}
      {previewAppointment && createPortal(
        <div className="fixed inset-0 z-50 flex justify-end bg-black/20" onClick={() => setPreviewAppointment(null)}>
          <aside
            className="flex h-dvh max-h-dvh w-full max-w-[420px] flex-col border-l border-[#E4E7EC] bg-white shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[#EEF0F3] px-5 py-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-[12px] font-medium text-[#525866] tabular-nums">
                  <span
                    className={cn(
                      "size-2 rounded-full",
                      previewAppointment.status === "in_progress" || previewAppointment.status === "confirmed" || previewAppointment.status === "completed"
                        ? "bg-[#0F766E]"
                        : previewAppointment.status === "no_show" || previewAppointment.status === "cancelled"
                          ? "bg-[#B42318]"
                          : "bg-[#98A2B3]",
                    )}
                  />
                  <span>{statusMeta(previewAppointment.status).label}</span>
                  <span>·</span>
                  <span>
                    {format(new Date(previewAppointment.appointmentAt), "dd.MM.yyyy, HH:mm")}
                  </span>
                </div>
                <h2
                  className="mt-1 truncate text-[18px] font-semibold tracking-[-0.02em] text-[#111318]"
                  style={{ fontFamily: "var(--font-heading)" }}
                >
                  {previewAppointment.petName}
                </h2>
                <p className="truncate text-[13px] text-[#525866]">
                  {previewAppointment.clientName}
                  {previewAppointment.clientPhone ? ` · ${previewAppointment.clientPhone}` : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewAppointment(null)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#868C98] hover:bg-[#F6F7F8] hover:text-[#111318]"
                aria-label="Закрыть"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 text-[13px]">
              <div className="grid grid-cols-2 gap-3 rounded-[10px] border border-[#EEF0F3] bg-[#FAFBFB] p-3.5">
                <div>
                  <span className="block text-[11px] text-[#868C98]">Врач</span>
                  <span className="font-medium text-[#111318]">{previewAppointment.doctorName || "Не назначен"}</span>
                </div>
                <div>
                  <span className="block text-[11px] text-[#868C98]">Филиал</span>
                  <span className="font-medium text-[#111318]">{previewAppointment.branchName}</span>
                </div>
                <div>
                  <span className="block text-[11px] text-[#868C98]">Длительность</span>
                  <span className="tabular-nums text-[#111318]">{previewAppointment.durationMinutes} мин</span>
                </div>
                <div>
                  <span className="block text-[11px] text-[#868C98]">Подтверждение</span>
                  <span className="text-[#111318]">
                    {confirmationLabel[previewAppointment.confirmationStatus] || "Не отправлено"}
                  </span>
                </div>
              </div>

              {previewAppointment.reason && (
                <div>
                  <span className="block text-[11.5px] font-medium text-[#868C98]">Причина обращения</span>
                  <p className="mt-1 text-[13.5px] text-[#111318]">{previewAppointment.reason}</p>
                </div>
              )}

              {previewAppointment.notes && (
                <div>
                  <span className="block text-[11.5px] font-medium text-[#868C98]">Заметки</span>
                  <p className="mt-1 whitespace-pre-wrap rounded-lg border border-[#EEF0F3] bg-[#FAFBFB] p-2.5 text-[12.5px] text-[#525866]">
                    {previewAppointment.notes}
                  </p>
                </div>
              )}
            </div>

            <div className="space-y-2 border-t border-[#EEF0F3] bg-[#FAFBFB] px-5 py-3.5">
              <div className="flex flex-wrap gap-2">
                {previewAppointment.confirmationStatus !== "confirmed" &&
                  !terminalStatuses.has(previewAppointment.status) &&
                  user?.permissions.includes("appointments.update") && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="flex-1 border-[#0F766E]/40 bg-white text-[#0F766E] hover:bg-[#E6F4F2]"
                      onClick={async () => {
                        try {
                          await api(`/api/appointments/${previewAppointment.id}/confirmation`, {
                            method: "PATCH",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ confirmationStatus: "confirmed" }),
                          });
                          toast.success("Визит подтверждён");
                          setPreviewAppointment(null);
                          await loadAppointments();
                        } catch (err) {
                          toast.error(err instanceof Error ? err.message : "Не удалось подтвердить");
                        }
                      }}
                    >
                      <Check className="size-3.5" />
                      Подтвердить
                    </Button>
                  )}
                {["planned", "confirmed"].includes(previewAppointment.status) && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="flex-1 bg-white"
                    onClick={async () => {
                      await changeStatus(previewAppointment, "arrived");
                      setPreviewAppointment(null);
                    }}
                  >
                    Пришёл
                  </Button>
                )}
                {!["cancelled", "no_show", "completed"].includes(previewAppointment.status) && (
                  <Button
                    size="sm"
                    className="flex-1 bg-[#111318] text-white hover:bg-[#232732]"
                    onClick={() => {
                      const target = previewAppointment;
                      setPreviewAppointment(null);
                      void startAppointment(target);
                    }}
                  >
                    <CirclePlay className="size-3.5" />
                    {previewAppointment.status === "in_progress" ? "Открыть приём" : "Начать приём"}
                  </Button>
                )}
              </div>
              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    const cid = previewAppointment.clientId;
                    setPreviewAppointment(null);
                    navigate(`/clients/${cid}`);
                  }}
                  className="text-[12.5px] font-medium text-[#525866] hover:text-[#111318]"
                >
                  Карточка клиента
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const id = previewAppointment.id;
                    setPreviewAppointment(null);
                    navigate(`/appointments/${id}`);
                  }}
                  className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[#0F766E] hover:underline"
                >
                  Открыть полную карточку
                  <ExternalLink className="size-3.5" />
                </button>
              </div>
            </div>
          </aside>
        </div>,
        document.body,
      )}

      {isFormOpen && createPortal(
        <div
          className="fixed inset-0 z-40 flex justify-end bg-[#111318]/25"
          role="dialog"
          aria-modal="true"
          aria-labelledby="appointment-drawer-title"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setIsFormOpen(false);
              if (appointmentId) navigate("/appointments");
            }
          }}
        >
          <aside className="flex h-dvh max-h-dvh w-full max-w-[540px] flex-col border-l border-[#E4E7EC] bg-white">
            <div className="flex shrink-0 items-center justify-between border-b border-[#EEF0F3] px-6 py-4">
              <div className="min-w-0">
                <h2
                  id="appointment-drawer-title"
                  className="text-[17px] font-semibold tracking-[-0.02em] text-[#111318]"
                  style={{ fontFamily: "var(--font-heading)" }}
                >
                  {editing
                    ? "Редактировать или перенести запись"
                    : "Новая запись на приём"}
                </h2>
                <p className="mt-0.5 text-xs text-[#525866]">
                  Система проверит занятость врача, кабинета и питомца.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsFormOpen(false);
                  if (appointmentId) navigate("/appointments");
                }}
                aria-label="Закрыть панель"
                className="grid size-8 shrink-0 place-items-center rounded-lg text-[#525866] transition-colors hover:bg-[#F2F4F7] hover:text-[#111318]"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          
          <Tabs defaultValue="main" className="w-full">
            <TabsList className="grid w-full grid-cols-3 mb-4">
              <TabsTrigger value="main">Основное</TabsTrigger>
              <TabsTrigger value="additional">Дополнительно</TabsTrigger>
              <TabsTrigger value="history" disabled={!editing}>История</TabsTrigger>
            </TabsList>
            
            <TabsContent value="main" className="mt-0">
              <div className="grid gap-4 sm:grid-cols-2">
<Field label="Клиент" className="sm:col-span-2" required>
              <Combobox
                items={options.clients}
                value={selectedClient}
                onValueChange={(client: ClientOption | null) =>
                  setForm((current) => ({
                    ...current,
                    clientId: client?.id || null,
                    petId: null,
                    branchId: client?.primaryBranchId || current.branchId,
                  }))
                }
                itemToStringLabel={(client: ClientOption) => client.fullName}
                itemToStringValue={(client: ClientOption) => client.fullName}
                isItemEqualToValue={(item: ClientOption, value: ClientOption) =>
                  item.id === value.id
                }
              >
                <ComboboxInput
                  placeholder="Найдите клиента по имени"
                  showClear
                />
                <ComboboxContent>
                  <ComboboxEmpty>Клиент не найден</ComboboxEmpty>
                  <ComboboxList>
                    {(client: ClientOption) => (
                      <ComboboxItem key={client.id} value={client}>
                        <div>
                          <div>{client.fullName}</div>
                          <div className="text-xs text-muted-foreground">
                            {client.phone || "Без телефона"} ·{" "}
                            {client.pets
                              .map((pet: PetOption) => pet.alias)
                              .join(", ") || "Без питомцев"}
                          </div>
                        </div>
                      </ComboboxItem>
                    )}
                  </ComboboxList>
                </ComboboxContent>
              </Combobox>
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
                  editing && !form.doctorId && editing.doctorName
                    ? `${editing.doctorName} · историческая запись`
                    : "Выберите врача"
                }
                items={options.doctors.map((doctor) => ({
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
                items={options.branches.map((branch) => ({
                  id: branch.id,
                  label: branch.name,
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
                      options.resources.find((item) => item.id === resourceId)
                        ?.name || "",
                  })
                }
                placeholder={
                  editing && !form.resourceId && form.room
                    ? `Историческое значение: ${form.room}`
                    : "Выберите ресурс"
                }
                items={options.resources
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
                    <Button
                      variant="outline"
                      className="w-full justify-start font-normal"
                    />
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
              <div className="grid gap-4 py-2 sm:col-span-2 sm:grid-cols-2 rounded-lg border bg-muted/10 p-3">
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
                        ? options.visitResults
                        : form.status === "no_show"
                          ? options.noShowReasons
                          : options.cancellationReasons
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
            <Field label="Причина" className="sm:col-span-2" required>
              <EntitySelect
                value={form.reasonId}
                onValueChange={(reasonId) => {
                  const reason = options.reasons.find(
                    (item) => item.id === reasonId,
                  );
                  setForm({
                    ...form,
                    reasonId,
                    reason: reason?.name || form.reason,
                    durationMinutes:
                      reason?.defaultDurationMinutes || form.durationMinutes,
                  });
                }}
                placeholder={
                  editing && !form.reasonId
                    ? `Историческая причина: ${form.reason}`
                    : "Выберите причину приема"
                }
                items={options.reasons.map((reason) => ({
                  id: reason.id,
                  label: `${reason.name} · ${reason.defaultDurationMinutes} мин`,
                }))}
              />
            </Field>
            {selectedReason && (
              <div className="rounded-lg border bg-muted/20 p-3 text-xs text-muted-foreground sm:col-span-2">
                <div className="font-medium text-foreground">
                  {selectedReason.description || selectedReason.name}
                </div>
                {selectedReason.requiredResources.length > 0 && (
                  <div className="mt-1">
                    Ресурсы: {selectedReason.requiredResources.join(", ")}
                  </div>
                )}
                {selectedReason.patientPreparation && (
                  <div className="mt-1">
                    Подготовка: {selectedReason.patientPreparation}
                  </div>
                )}
                {selectedReason.internalInstructions && (
                  <div className="mt-1">
                    Внутренние инструкции: {selectedReason.internalInstructions}
                  </div>
                )}
              </div>
            )}
            
            </div>
            </TabsContent>

            <TabsContent value="additional" className="mt-0">
              <div className="grid gap-4 sm:grid-cols-2">
<Field label="Канал записи">
              <StringSelect
                value={form.channel}
                onValueChange={(value) => setForm({ ...form, channel: value })}
                items={[
                  { value: "phone", label: "Телефон" },
                  { value: "site", label: "Сайт" },
                  { value: "walk_in", label: "Без записи" },
                  { value: "messenger", label: "Мессенджер" },
                  { value: "other", label: "Другое" },
                ]}
              />
            </Field>
            <Field label="Статус подтверждения">
              <StringSelect
                value={form.confirmationStatus}
                onValueChange={(value) =>
                  setForm({ ...form, confirmationStatus: value as ConfirmationStatus })
                }
                items={[
                  { value: "not_sent", label: "Не отправлено" },
                  { value: "delivered", label: "Доставлено" },
                  { value: "failed", label: "Ошибка доставки" },
                  { value: "sent", label: "Отправлено" },
                  { value: "confirmed", label: "Подтвержден" },
                  { value: "declined", label: "Отказ" },
                ]}
              />
            </Field>
            <Field label="Сопровождающий">
              <Input
                value={form.escorterName}
                onChange={(event) =>
                  setForm({ ...form, escorterName: event.target.value })
                }
                placeholder="Кто привел питомца"
              />
            </Field>
            <Field label="Направление / источник">
              <Input
                value={form.referral}
                onChange={(event) =>
                  setForm({ ...form, referral: event.target.value })
                }
                placeholder="Направивший врач, клиника или источник"
              />
            </Field>
            <Field label="Примечание" className="sm:col-span-2">
              <Textarea
                value={form.notes}
                onChange={(event) =>
                  setForm({ ...form, notes: event.target.value })
                }
                placeholder="Важная информация для администратора и врача"
              />
            </Field>
            {user?.permissions.includes("appointments.override_schedule") && (
              <div className="flex items-center justify-between gap-4 rounded-lg border p-3 sm:col-span-2">
                <div>
                  <Label htmlFor="override-schedule">
                    Разрешить запись вне графика
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Используйте только как подтвержденное исключение. Действие
                    попадет в аудит.
                  </p>
                </div>
                <Switch
                  id="override-schedule"
                  checked={form.overrideSchedule}
                  onCheckedChange={(overrideSchedule) =>
                    setForm({
                      ...form,
                      overrideSchedule,
                      overrideReason: overrideSchedule
                        ? form.overrideReason
                        : "",
                    })
                  }
                />
              </div>
            )}
            {user?.permissions.includes("appointments.override_schedule") &&
              form.overrideSchedule && (
                <Field label="Причина исключения" className="sm:col-span-2">
                  <Textarea
                    value={form.overrideReason}
                    onChange={(event) =>
                      setForm({ ...form, overrideReason: event.target.value })
                    }
                    placeholder="Почему запись должна быть создана вне рабочего графика"
                  />
                </Field>
              )}
              </div>
            </TabsContent>

            <TabsContent value="history" className="mt-0">
{editing && (
              <div className="rounded-lg border bg-muted/20 p-3 text-sm sm:col-span-2">
                <div className="font-medium">История переносов</div>
                {isMoveHistoryLoading ? (
                  <div className="mt-3 flex items-center gap-2 text-muted-foreground">
                    <Loader2 className="size-4 animate-spin" />
                    Загружаем историю
                  </div>
                ) : moveHistory.length === 0 ? (
                  <div className="mt-2 text-muted-foreground">
                    Запись еще не переносили
                  </div>
                ) : (
                  <div className="mt-3 space-y-3">
                    {moveHistory.map((item) => {
                      const changes = [
                        item.fromBranchName !== item.toBranchName
                          ? `Филиал: ${item.fromBranchName || "Не указан"} → ${item.toBranchName || "Не указан"}`
                          : null,
                        item.fromDoctorName !== item.toDoctorName
                          ? `Врач: ${item.fromDoctorName || "Не указан"} → ${item.toDoctorName || "Не указан"}`
                          : null,
                        item.fromResourceName !== item.toResourceName
                          ? `Ресурс: ${item.fromResourceName || "Не указан"} → ${item.toResourceName || "Не указан"}`
                          : null,
                        item.fromRoom !== item.toRoom
                          ? `Кабинет: ${item.fromRoom || "Не указан"} → ${item.toRoom || "Не указан"}`
                          : null,
                      ].filter(Boolean);

                      return (
                        <div
                          key={item.id}
                          className="rounded-md border bg-background p-3"
                        >
                          <div className="font-medium">
                            {formatClinicDateTime(item.fromAppointmentAt)} →{" "}
                            {formatClinicDateTime(item.toAppointmentAt)}
                          </div>
                          {changes.length > 0 && (
                            <div className="mt-1 space-y-0.5 text-muted-foreground">
                              {changes.map((change) => (
                                <div key={change}>{change}</div>
                              ))}
                            </div>
                          )}
                          <div className="mt-2 text-xs text-muted-foreground">
                            {item.movedByName || "Сотрудник"} ·{" "}
                            {formatClinicDateTime(item.createdAt)}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
            </TabsContent>
          </Tabs>
            </div>
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[#EEF0F3] bg-[#FAFBFB] px-6 py-3.5">
              <div className="flex flex-wrap gap-2">
                {editing && (
                  <TaskCreateDialog
                    variant="secondary"
                    context={{
                      clientId: editing.clientId,
                      clientName: editing.clientName,
                      petId: editing.petId,
                      petName: editing.petName,
                      appointmentId: editing.id,
                    }}
                  />
                )}
                {editing?.petId&&<Button variant="outline" className="h-[34px] border-[#E4E7EC] bg-white text-[13px]" onClick={()=>navigate(`/pets/${editing.petId}`)}>Питомец</Button>}
                {editing?.clientId&&<Button variant="outline" className="h-[34px] border-[#E4E7EC] bg-white text-[13px]" onClick={()=>navigate(`/clients/${editing.clientId}`)}>Владелец</Button>}
                {editing &&
                  user?.permissions.includes("inventory.manage") &&
                  !["cancelled", "no_show", "completed"].includes(editing.status) && (
                    <Button
                      variant="outline"
                      className="h-[34px] border-[#E4E7EC] bg-white text-[13px]"
                      onClick={() => setReservationAppointment(editing)}
                      disabled={isSaving}
                    >
                      <Bookmark />
                      Зарезервировать
                    </Button>
                  )}
                {editing &&
                  user?.permissions.includes("appointments.start") &&
                  !["cancelled", "no_show", "completed"].includes(
                    editing.status,
                  ) && (
                    <Button
                      variant="secondary"
                      className="h-[34px] text-[13px]"
                      onClick={() => {
                        setDeclineCancelConfirmation(false);
                        setIsFormOpen(false);
                        setEditing(null);
                        setForm(emptyForm());
                        loadAppointments();
                        startAppointment(editing);
                      }}
                      disabled={isSaving}
                    >
                      <CirclePlay />
                      {editing.status === "in_progress"
                        ? "Открыть прием"
                        : "Начать прием"}
                    </Button>
                  )}
                {editing?.status === "completed" &&
                  editing.doctorId &&
                  user?.permissions.includes("appointments.create") && (
                    <Button
                      variant="secondary"
                      className="h-[34px] text-[13px]"
                      onClick={() => {
                        setIsFormOpen(false);
                        openRepeat(editing);
                      }}
                      disabled={isSaving}
                    >
                      <Copy />
                      Повторный визит
                    </Button>
                  )}
              </div>
              <div className="ml-auto flex justify-end gap-2">
                <Button
                  variant="outline"
                  className="h-[34px] border-[#E4E7EC] bg-white text-[13px] text-[#111318]"
                  onClick={() => {setIsFormOpen(false);if(appointmentId)navigate("/appointments")}}
                >
                  Отмена
                </Button>
                {((editing &&
                  user?.permissions.includes("appointments.update")) ||
                  (!editing &&
                    user?.permissions.includes("appointments.create"))) && (
                  <Button
                    onClick={saveAppointment}
                    disabled={isSaving}
                    className="h-[34px] bg-[#111318] px-3.5 text-[13px] font-medium text-white hover:bg-[#232732]"
                  >
                    {isSaving && <Loader2 className="animate-spin" />}
                    {editing ? "Сохранить изменения" : "Создать запись"}
                  </Button>
                )}
              </div>
            </div>
          </aside>
        </div>,
        document.body,
      )}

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

      <Dialog
        open={Boolean(repeatSource)}
        onOpenChange={(open) => !open && setRepeatSource(null)}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Повторный визит</DialogTitle>
            <DialogDescription>
              {repeatSource?.petName} · {repeatSource?.clientName}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-2 sm:grid-cols-2">
            <div className="rounded-lg border bg-muted/30 p-3 text-sm sm:col-span-2">
              <div className="font-medium">Повторный прием</div>
              <div className="mt-1 text-muted-foreground">
                {repeatSource?.doctorName} · {repeatSource?.branchName}
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                Связан с завершенным приемом от{" "}
                {repeatSource && formatClinicDateTime(repeatSource.appointmentAt)}
              </div>
            </div>
            <Field label="Дата">
              <Popover>
                <PopoverTrigger
                  render={
                    <Button
                      variant="outline"
                      className="w-full justify-start font-normal"
                    />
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
            <Field label="Время">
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

      <Dialog
        open={Boolean(workspaceAppointment)}
        onOpenChange={(open) => {
          if (!open) {
            setWorkspaceAppointment(null);
            setClinicalSummary(null);
          }
        }}
      >
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>Рабочее место врача</DialogTitle>
            <DialogDescription>
              {workspaceAppointment &&
                `${workspaceAppointment.petName} · ${workspaceAppointment.clientName} · ${workspaceAppointment.reason}`}
            </DialogDescription>
          </DialogHeader>
          {clinicalSummary && <ClinicalPetHeader summary={clinicalSummary} />}
          {workspaceAppointment && user?.permissions.includes("clinical_episodes.view") && (
            <ClinicalEpisodePanel appointmentId={workspaceAppointment.id} revision={episodeRevision} />
          )}
          <div className="rounded-xl border bg-muted/20 p-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium">Клинические шаблоны</p>
                <p className="text-xs text-muted-foreground">
                  Добавляют заготовку в нужный раздел, не удаляя введенный
                  текст.
                </p>
              </div>
              {user?.permissions.includes("medical_templates.manage") && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={openCreateMedicalTemplate}
                >
                  <Plus />
                  Новый шаблон
                </Button>
              )}
            </div>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {medicalTemplates.map((template) => (
                <div
                  key={template.id}
                  className="flex items-center gap-1 rounded-lg border bg-background p-1"
                >
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-auto min-w-0 flex-1 justify-start py-2 text-left"
                    onClick={() => applyMedicalTemplate(template)}
                  >
                    <span className="min-w-0">
                      <span className="block truncate">{template.title}</span>
                      <span className="block text-[10px] font-normal text-muted-foreground">
                        {
                          templateTargets.find(
                            (item) => item.value === template.target,
                          )?.label
                        }
                        {template.isSystem ? " · системный" : ""}
                      </span>
                    </span>
                  </Button>
                  {user?.permissions.includes("medical_templates.manage") &&
                    !template.isSystem && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        title="Редактировать шаблон"
                        aria-label={`Редактировать шаблон ${template.title}`}
                        onClick={() => openEditMedicalTemplate(template)}
                      >
                        <Pencil />
                      </Button>
                    )}
                  {user?.permissions.includes("medical_templates.manage") &&
                    !template.isSystem && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        title="Архивировать шаблон"
                        aria-label={`Архивировать шаблон ${template.title}`}
                        onClick={() => setArchivingTemplate(template)}
                      >
                        <Trash2 />
                      </Button>
                    )}
                </div>
              ))}
            </div>
          </div>
          {medical && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Тип медицинской записи" className="sm:col-span-2">
                <StringSelect
                  value={medical.recordType || "consultation"}
                  onValueChange={(recordType) =>
                    setMedical({ ...medical, recordType })
                  }
                  items={[
                    { value: "consultation", label: "Консультация" },
                    { value: "procedure", label: "Процедура" },
                    { value: "diagnostic", label: "Диагностика" },
                    { value: "laboratory", label: "Лаборатория" },
                    { value: "surgery", label: "Операция" },
                    { value: "vaccination", label: "Вакцинация" },
                    { value: "other", label: "Другое" },
                  ]}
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
              <Field label="Жалобы и анамнез" className="sm:col-span-2">
                <ClinicalRichEditor value={medical.complaint||""} onChange={(complaint)=>setMedical({...medical,complaint})} petId={workspaceAppointment?.petId||0} contextType="medical_complaint" minHeight="150px"/>
              </Field>
              <Field label="Осмотр" className="sm:col-span-2">
                <ClinicalRichEditor value={medical.description||""} onChange={(description)=>setMedical({...medical,description})} petId={workspaceAppointment?.petId||0} contextType="medical_exam" minHeight="180px"/>
              </Field>
              <Field label="Диагноз" className="sm:col-span-2">
                <ClinicalRichEditor value={medical.diagnosis||""} onChange={(diagnosis)=>setMedical({...medical,diagnosis})} petId={workspaceAppointment?.petId||0} contextType="medical_diagnosis" minHeight="130px"/>
              </Field>
              <Field label="Рекомендации" className="sm:col-span-2">
                <ClinicalRichEditor value={medical.recommendation||""} onChange={(recommendation)=>setMedical({...medical,recommendation})} petId={workspaceAppointment?.petId||0} contextType="medical_recommendation" minHeight="150px"/>
              </Field>
            </div>
          )}
          <DialogFooter>
            {user?.permissions.includes("medical_records.write") && (
              <Button
                variant="outline"
                onClick={() => saveWorkspace(false)}
                disabled={isSaving}
              >
                Сохранить черновик
              </Button>
            )}
            {user?.permissions.includes("appointments.complete") && (
              <Button onClick={() => saveWorkspace(true)} disabled={isSaving}>
                Завершить прием
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      
      <AlertDialog
        open={declineCancelConfirmation}
        onOpenChange={(next) => {
          if (!next) setDeclineCancelConfirmation(false);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Отменить прием?</AlertDialogTitle>
            <AlertDialogDescription>
              Статус подтверждения изменен на «Отказ». Хотите отменить этот прием и освободить время в календаре?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={() => {
                setDeclineCancelConfirmation(false);
                setDeclinedAutoCancel(true);
                saveAppointment(); // Save without cancelling
              }}
            >
              Нет, оставить
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                // saveAppointment will pick up declineCancelConfirmation=true and set status to cancelled
                saveAppointment();
              }}
            >
              Да, отменить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={Boolean(pendingCancelAppointment)}
        onOpenChange={(next) => {
          if (!next) setPendingCancelAppointment(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Отменить прием?</AlertDialogTitle>
            <AlertDialogDescription>
              Запись будет скрыта из календаря. Выберите причину отмены на следующем шаге.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setPendingCancelAppointment(null)}>
              Нет
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={handleAutoCancelConfirm}
            >
              Да, отменить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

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
              {structuredStatus?.appointment.petName} · {structuredStatus?.appointment.clientName}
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
              Сохранить статус
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={isTemplateDialogOpen}
        onOpenChange={(open) => {
          setIsTemplateDialogOpen(open);
          if (!open) setEditingTemplate(null);
        }}
      >
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>
              {editingTemplate
                ? "Редактировать клинический шаблон"
                : "Новый клинический шаблон"}
            </DialogTitle>
            <DialogDescription>
              Шаблон будет доступен врачам этой клиники в рабочем месте приема.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            <Field label="Название">
              <Input
                value={templateForm.title}
                onChange={(event) =>
                  setTemplateForm({
                    ...templateForm,
                    title: event.target.value,
                  })
                }
                placeholder="Например, первичный гастроэнтерологический анамнез"
              />
            </Field>
            <Field label="Раздел">
              <StringSelect
                value={templateForm.target}
                onValueChange={(value) =>
                  setTemplateForm({
                    ...templateForm,
                    target: value as MedicalTemplate["target"],
                  })
                }
                items={templateTargets}
              />
            </Field>
            <Field label="Текст шаблона">
              <Textarea
                rows={10}
                value={templateForm.content}
                onChange={(event) =>
                  setTemplateForm({
                    ...templateForm,
                    content: event.target.value,
                  })
                }
                placeholder="Перечень вопросов, пунктов осмотра или рекомендаций"
              />
            </Field>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setIsTemplateDialogOpen(false)}
            >
              Отмена
            </Button>
            <Button onClick={saveMedicalTemplate} disabled={isSaving}>
              {isSaving && <Loader2 className="animate-spin" />}
              {editingTemplate ? "Сохранить изменения" : "Создать шаблон"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(archivingTemplate)}
        onOpenChange={(open) => !open && setArchivingTemplate(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Архивировать шаблон?</AlertDialogTitle>
            <AlertDialogDescription>
              Шаблон «{archivingTemplate?.title}» исчезнет из рабочего места
              врача. Уже добавленный в медкарту текст останется без изменений.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isSaving}>Отмена</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={archiveMedicalTemplate}
              disabled={isSaving}
            >
              {isSaving && <Loader2 className="animate-spin" />}Архивировать
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

    </div>
  );
}
interface ScheduleEditorState {
  id?: number;
  branchId: number;
  doctorId: number;
  startDate: Date;
  endDate: Date;
  startTime: string;
  endTime: string;
  intervalType: ScheduleIntervalType;
  note: string;
}

function ScheduleManager({
  options,
  initialWeek,
  canManage,
}: {
  options: AppointmentOptions;
  initialWeek: Date;
  canManage: boolean;
}) {
  const [week, setWeek] = useState(() =>
    startOfWeek(initialWeek, { weekStartsOn: 1 }),
  );
  const [branchId, setBranchId] = useState<number | null>(null);
  const [intervals, setIntervals] = useState<ScheduleInterval[]>([]);
  const [templates, setTemplates] = useState<ScheduleTemplate[]>([]);
  const [scheduleConflicts, setScheduleConflicts] = useState<
    ScheduleConflict[]
  >([]);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [editor, setEditor] = useState<ScheduleEditorState | null>(null);
  const [bulkDoctorIds, setBulkDoctorIds] = useState<number[]>([]);
  const [doctorQuery, setDoctorQuery] = useState("");
  const [scheduleMode, setScheduleMode] = useState<"team" | "coverage">("team");
  const [weekSpan, setWeekSpan] = useState<1 | 2 | 4>(1);
  const [coverageDay, setCoverageDay] = useState<Date | null>(null);
  const [activeTemplateId, setActiveTemplateId] = useState<string>("none");
  const [deleting, setDeleting] = useState<ScheduleInterval | null>(null);
  const [impactConfirmation, setImpactConfirmation] = useState<{
    kind: "update" | "delete";
    count: number;
  } | null>(null);
  const [isTemplatesOpen, setIsTemplatesOpen] = useState(false);
  const [templateEditor, setTemplateEditor] = useState<{
    id?: number;
    name: string;
    startTime: string;
    endTime: string;
    intervalType: ScheduleIntervalType;
  } | null>(null);
  const [deletingTemplate, setDeletingTemplate] =
    useState<ScheduleTemplate | null>(null);
  const [copyEditor, setCopyEditor] = useState<{
    mode: "day" | "week";
    sourceDate: Date;
    targetDate: Date;
    doctorIds: number[];
    clearTarget: boolean;
  } | null>(null);
  const [copyClearConfirmation, setCopyClearConfirmation] = useState<{
    intervals: number;
    appointments: number;
  } | null>(null);
  const [isSavingSchedule, setIsSavingSchedule] = useState(false);
  const [patternEditor, setPatternEditor] = useState<{
    doctorIds: number[];
    from: Date;
    to: Date;
    workDays: number;
    restDays: number;
    startTime: string;
    endTime: string;
    intervalType: ScheduleIntervalType;
    note: string;
  } | null>(null);
  const days = useMemo(
    () => eachDayOfInterval({ start: week, end: addDays(week, weekSpan * 7 - 1) }),
    [week, weekSpan],
  );
  const visibleDoctors = useMemo(() => {
    const query = doctorQuery.trim().toLocaleLowerCase("ru");
    return query
      ? options.doctors.filter((doctor) =>
          doctor.name.toLocaleLowerCase("ru").includes(query),
        )
      : options.doctors;
  }, [doctorQuery, options.doctors]);
  const allVisibleDoctorsSelected = visibleDoctors.length > 0 && visibleDoctors.every((doctor) => bulkDoctorIds.includes(doctor.id));
  const toggleVisibleDoctorSelection = () => {
    const visibleIds = visibleDoctors.map((doctor) => doctor.id);
    setBulkDoctorIds(allVisibleDoctorsSelected
      ? bulkDoctorIds.filter((id) => !visibleIds.includes(id))
      : [...new Set([...bulkDoctorIds, ...visibleIds])]);
  };

  useEffect(() => {
    if (!branchId && options.branches.length)
      setBranchId(options.branches[0].id);
  }, [branchId, options.branches]);
  useEffect(() => {
    if (!bulkDoctorIds.length && options.doctors[0])
      setBulkDoctorIds([options.doctors[0].id]);
  }, [bulkDoctorIds.length, options.doctors]);
  useEffect(() => {
    if (activeTemplateId === "none" && templates[0])
      setActiveTemplateId(String(templates[0].id));
  }, [activeTemplateId, templates]);

  const load = useCallback(async () => {
    if (!branchId) return;
    setIsLoading(true);
    setLoadError("");
    try {
      const params = new URLSearchParams({
        from: week.toISOString(),
        to: addDays(week, weekSpan * 7).toISOString(),
        branchId: String(branchId),
      });
      const result = await api<{
        items: ScheduleInterval[];
        templates: ScheduleTemplate[];
        conflicts: ScheduleConflict[];
      }>(`/api/doctor-schedules?${params}`);
      setIntervals(result.items);
      setTemplates(result.templates);
      setScheduleConflicts(result.conflicts || []);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Не удалось загрузить график");
      toast.error(
        error instanceof Error ? error.message : "Не удалось загрузить график",
      );
    } finally {
      setIsLoading(false);
    }
  }, [branchId, week, weekSpan]);
  useEffect(() => {
    load();
  }, [load]);

  const openEditor = (doctorId: number, day: Date) => {
    if (branchId) {
      const template = templates.find(
        (item) => String(item.id) === activeTemplateId,
      );
      const selectedDoctorIds = bulkDoctorIds.includes(doctorId)
        ? bulkDoctorIds
        : [doctorId];
      setBulkDoctorIds(selectedDoctorIds);
      setEditor({
        branchId,
        doctorId,
        startDate: day,
        endDate: day,
        startTime: template?.startTime || "09:00",
        endTime: template?.endTime || "18:00",
        intervalType: template?.intervalType || "work",
        note: "",
      });
    }
  };
  const editInterval = (interval: ScheduleInterval) => {
    const startsAt = new Date(interval.startsAt);
    const endsAt = new Date(interval.endsAt);
    setBulkDoctorIds([interval.doctorId]);
    setEditor({
      id: interval.id,
      branchId: interval.branchId,
      doctorId: interval.doctorId,
      startDate: startsAt,
      endDate: endsAt,
      startTime: format(startsAt, "HH:mm"),
      endTime: format(endsAt, "HH:mm"),
      intervalType: interval.intervalType,
      note: interval.note,
    });
  };
  const applyTemplate = (templateId: string) => {
    const template = templates.find((item) => String(item.id) === templateId);
    if (template && editor)
      setEditor({
        ...editor,
        startTime: template.startTime,
        endTime: template.endTime,
        intervalType: template.intervalType,
      });
  };
  const saveInterval = async (confirmImpact = false) => {
    if (!editor) return;
    const [startHour, startMinute] = editor.startTime.split(":").map(Number);
    const [endHour, endMinute] = editor.endTime.split(":").map(Number);
    const startsAt = new Date(editor.startDate);
    startsAt.setHours(startHour, startMinute, 0, 0);
    const endsAt = new Date(editor.endDate);
    endsAt.setHours(endHour, endMinute, 0, 0);
    if (endsAt <= startsAt && isSameDay(editor.startDate, editor.endDate))
      endsAt.setDate(endsAt.getDate() + 1);
    setIsSavingSchedule(true);
    try {
      const isBulk = !editor.id && bulkDoctorIds.length > 1;
      await api(
        editor.id
          ? `/api/doctor-schedules/${editor.id}`
          : isBulk
            ? "/api/doctor-schedules/bulk"
            : "/api/doctor-schedules",
        {
          method: editor.id ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            branchId: editor.branchId,
            doctorId: editor.doctorId,
            doctorIds: bulkDoctorIds,
            startsAt: startsAt.toISOString(),
            endsAt: endsAt.toISOString(),
            intervalType: editor.intervalType,
            note: editor.note,
            confirmImpact,
          }),
        },
      );
      toast.success(
        editor.id
          ? "Интервал обновлен"
          : isBulk
            ? `Интервалы добавлены врачам: ${bulkDoctorIds.length}`
            : "Интервал добавлен",
      );
      setEditor(null);
      setImpactConfirmation(null);
      await load();
    } catch (error) {
      if (
        error instanceof ApiRequestError &&
        error.payload.requiresConfirmation
      )
        setImpactConfirmation({
          kind: "update",
          count: error.payload.impactedAppointments?.length || 0,
        });
      else
        toast.error(
          error instanceof Error
            ? error.message
            : "Не удалось сохранить интервал",
        );
    } finally {
      setIsSavingSchedule(false);
    }
  };
  const deleteInterval = async (confirmImpact = false) => {
    if (!deleting) return;
    setIsSavingSchedule(true);
    try {
      await api(
        `/api/doctor-schedules/${deleting.id}${confirmImpact ? "?confirmImpact=true" : ""}`,
        { method: "DELETE" },
      );
      toast.success("Интервал удален");
      if (editor?.id === deleting.id) setEditor(null);
      setDeleting(null);
      setImpactConfirmation(null);
      await load();
    } catch (error) {
      if (
        error instanceof ApiRequestError &&
        error.payload.requiresConfirmation
      )
        setImpactConfirmation({
          kind: "delete",
          count: error.payload.impactedAppointments?.length || 0,
        });
      else
        toast.error(
          error instanceof Error
            ? error.message
            : "Не удалось удалить интервал",
        );
    } finally {
      setIsSavingSchedule(false);
    }
  };
  const copySchedule = async (confirmClear = false) => {
    if (!branchId || !copyEditor || !copyEditor.doctorIds.length) return;
    setIsSavingSchedule(true);
    try {
      const sourceFrom =
        copyEditor.mode === "week"
          ? startOfWeek(copyEditor.sourceDate, { weekStartsOn: 1 })
          : startOfDay(copyEditor.sourceDate);
      const targetFrom =
        copyEditor.mode === "week"
          ? startOfWeek(copyEditor.targetDate, { weekStartsOn: 1 })
          : startOfDay(copyEditor.targetDate);
      const result = await api<{ created: number; removed: number }>(
        `/api/doctor-schedules/copy-${copyEditor.mode}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            branchId,
            sourceFrom: sourceFrom.toISOString(),
            targetFrom: targetFrom.toISOString(),
            doctorIds: copyEditor.doctorIds,
            clearTarget: copyEditor.clearTarget,
            confirmClear,
          }),
        },
      );
      toast.success(
        `Скопировано интервалов: ${result.created}${result.removed ? `, заменено: ${result.removed}` : ""}`,
      );
      setWeek(startOfWeek(targetFrom, { weekStartsOn: 1 }));
      setCopyEditor(null);
      setCopyClearConfirmation(null);
    } catch (error) {
      if (
        error instanceof ApiRequestError &&
        error.payload.requiresClearConfirmation
      )
        setCopyClearConfirmation({
          intervals: error.payload.targetIntervals || 0,
          appointments: error.payload.impactedAppointments?.length || 0,
        });
      else
        toast.error(
          error instanceof Error
            ? error.message
            : "Не удалось скопировать график",
        );
    } finally {
      setIsSavingSchedule(false);
    }
  };
  const saveScheduleTemplate = async () => {
    if (!templateEditor) return;
    setIsSavingSchedule(true);
    try {
      await api(
        templateEditor.id
          ? `/api/doctor-schedule-templates/${templateEditor.id}`
          : "/api/doctor-schedule-templates",
        {
          method: templateEditor.id ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(templateEditor),
        },
      );
      toast.success(templateEditor.id ? "Шаблон обновлен" : "Шаблон создан");
      setTemplateEditor(null);
      await load();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Не удалось сохранить шаблон",
      );
    } finally {
      setIsSavingSchedule(false);
    }
  };
  const archiveScheduleTemplate = async () => {
    if (!deletingTemplate) return;
    setIsSavingSchedule(true);
    try {
      await api(`/api/doctor-schedule-templates/${deletingTemplate.id}`, {
        method: "DELETE",
      });
      toast.success("Шаблон архивирован");
      setDeletingTemplate(null);
      await load();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Не удалось архивировать шаблон",
      );
    } finally {
      setIsSavingSchedule(false);
    }
  };

  const patternIntervals = useMemo(() => {
    if (!patternEditor) return [];
    const result: Array<{ startsAt: string; endsAt: string }> = [];
    const cycleLength = patternEditor.workDays + patternEditor.restDays;
    for (
      let day = startOfDay(patternEditor.from), index = 0;
      day <= endOfDay(patternEditor.to);
      day = addDays(day, 1), index += 1
    ) {
      if (index % cycleLength >= patternEditor.workDays) continue;
      const [startHour, startMinute] = patternEditor.startTime.split(":").map(Number);
      const [endHour, endMinute] = patternEditor.endTime.split(":").map(Number);
      const startsAt = new Date(day);
      startsAt.setHours(startHour, startMinute, 0, 0);
      const endsAt = new Date(day);
      endsAt.setHours(endHour, endMinute, 0, 0);
      if (endsAt <= startsAt) endsAt.setDate(endsAt.getDate() + 1);
      result.push({ startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() });
    }
    return result;
  }, [patternEditor]);

  const openPattern = (preset: "day22" | "night22" | "weekdays" = "day22") => {
    const presets = {
      day22: { workDays: 2, restDays: 2, startTime: "09:00", endTime: "21:00", note: "Дневной цикл 2/2" },
      night22: { workDays: 2, restDays: 2, startTime: "21:00", endTime: "09:00", note: "Ночной цикл 2/2" },
      weekdays: { workDays: 5, restDays: 2, startTime: "09:00", endTime: "18:00", note: "Рабочая неделя 5/2" },
    }[preset];
    setPatternEditor({
      doctorIds: bulkDoctorIds.length
        ? bulkDoctorIds
        : options.doctors[0]
          ? [options.doctors[0].id]
          : [],
      from: startOfDay(week),
      to: addDays(startOfDay(week), 27),
      intervalType: "work",
      ...presets,
    });
  };

  const applyPattern = async () => {
    if (!branchId || !patternEditor?.doctorIds.length || !patternIntervals.length) return;
    setIsSavingSchedule(true);
    try {
      const result = await api<{ created: number }>("/api/doctor-schedules/pattern", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          branchId,
          doctorIds: patternEditor.doctorIds,
          intervals: patternIntervals,
          intervalType: patternEditor.intervalType,
          note: patternEditor.note,
        }),
      });
      toast.success(`График применён: ${result.created} смен`);
      setPatternEditor(null);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось применить цикл");
    } finally {
      setIsSavingSchedule(false);
    }
  };

  return (
    <>
      <section className="space-y-3" aria-labelledby="schedule-heading">
        <div className="rounded-[10px] border border-[#E4E7EC] bg-white px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <h2 id="schedule-heading" className="text-[15px] font-semibold text-[#111318]">
                Графики смен
              </h2>
              <span className="text-[13px] tabular-nums text-[#525866]">
                {format(week, "dd.MM")} — {format(days[days.length - 1], "dd.MM.yyyy")}
              </span>
              <div className="w-52">
                <EntitySelect
                  value={branchId}
                  onValueChange={setBranchId}
                  placeholder="Выберите филиал"
                  items={options.branches.map((branch) => ({ id: branch.id, label: branch.name }))}
                  triggerClassName="h-8 text-xs"
                  triggerStyle={{ height: 32 }}
                />
              </div>
              <div className="inline-flex items-center rounded-lg border border-[#E4E7EC] bg-white">
                <button type="button" className="flex h-8 w-8 items-center justify-center text-[#525866] hover:bg-[#F6F7F8]" onClick={() => setWeek(subWeeks(week, weekSpan))} aria-label="Предыдущий период"><ChevronLeft className="size-4" /></button>
                <button type="button" className="h-8 border-x border-[#EEF0F3] px-2.5 text-xs font-medium text-[#111318] hover:bg-[#F6F7F8]" onClick={() => setWeek(startOfWeek(new Date(), { weekStartsOn: 1 }))}>Сегодня</button>
                <button type="button" className="flex h-8 w-8 items-center justify-center text-[#525866] hover:bg-[#F6F7F8]" onClick={() => setWeek(addWeeks(week, weekSpan))} aria-label="Следующий период"><ChevronRight className="size-4" /></button>
              </div>
              <div className="inline-flex rounded-lg bg-[#ECEEF2] p-[2px]" aria-label="Количество недель">
                {([1, 2, 4] as const).map((span) => (
                  <button
                    key={span}
                    type="button"
                    onClick={() => setWeekSpan(span)}
                    className={cn(
                      "rounded-[6px] px-2 py-1 text-xs font-medium transition-colors",
                      weekSpan === span ? "bg-white text-[#111318] shadow-xs" : "text-[#525866] hover:text-[#111318]",
                    )}
                  >
                    {span} нед.
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg bg-[#ECEEF2] p-[2px]" aria-label="Режим графика">
                <button
                  type="button"
                  onClick={() => setScheduleMode("team")}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-[6px] px-2.5 py-1 text-xs font-medium transition-colors",
                    scheduleMode === "team" ? "bg-white text-[#111318] shadow-xs" : "text-[#525866] hover:text-[#111318]",
                  )}
                >
                  <UsersRound className="size-3.5" /> Команда
                </button>
                <button
                  type="button"
                  onClick={() => setScheduleMode("coverage")}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-[6px] px-2.5 py-1 text-xs font-medium transition-colors",
                    scheduleMode === "coverage" ? "bg-white text-[#111318] shadow-xs" : "text-[#525866] hover:text-[#111318]",
                  )}
                >
                  <BarChart3 className="size-3.5" /> Покрытие
                </button>
              </div>
              {canManage && !editor && (
                <button
                  type="button"
                  disabled={!options.doctors.length}
                  onClick={() => {
                    const doctorId = bulkDoctorIds[0] || options.doctors[0]?.id;
                    if (doctorId) openEditor(doctorId, new Date());
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#111318] px-3 text-xs font-medium text-white transition-colors hover:bg-[#232732] disabled:opacity-50"
                >
                  <Plus className="size-3.5" /> Добавить смену
                </button>
              )}
            </div>
          </div>
          {canManage && scheduleMode === "team" && !editor && (
            <div className="mt-3 flex flex-col gap-3 rounded-lg bg-muted/50 p-3 lg:flex-row lg:items-end">
              <div className="min-w-0 flex-1 space-y-1.5 lg:max-w-md">
                <Label className="text-xs text-muted-foreground">Шаблон быстрой смены</Label>
                {templates.length ? (
                  <StringSelect
                    value={activeTemplateId}
                    onValueChange={setActiveTemplateId}
                    items={templates.map((template) => ({ value: String(template.id), label: `${template.name} · ${template.startTime}–${template.endTime}` }))}
                  />
                ) : (
                  <div className="flex h-9 items-center rounded-md border bg-white px-3 text-sm text-muted-foreground">
                    Шаблоны загружаются…
                  </div>
                )}
                <p className="text-xs text-muted-foreground">Выберите сотрудников и нажмите на ячейку дня.</p>
              </div>
              <div className="flex flex-wrap justify-center gap-2 lg:ml-auto">
                <Button size="sm" variant="outline" onClick={() => openPattern("day22")} disabled={!options.doctors.length}><CalendarRange /> По циклу</Button>
                <Button size="sm" variant="outline" onClick={() => setCopyEditor({ mode: "week", sourceDate: week, targetDate: addWeeks(week, 1), doctorIds: bulkDoctorIds, clearTarget: false })} disabled={isSavingSchedule || !intervals.length || !bulkDoctorIds.length}><Copy /> Копировать</Button>
                <Button size="sm" variant="ghost" onClick={() => setIsTemplatesOpen(true)}>Шаблоны</Button>
              </div>
            </div>
          )}
          {scheduleMode === "team" && !editor && <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5 xl:justify-start">{scheduleTypes.map((type) => <span key={type.value} className={cn("rounded-full border px-2 py-1 text-[10px]", type.tone)}>{type.label}</span>)}</div>}
        </div>

        {loadError && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
            <span>{loadError}</span>
            <Button size="sm" variant="outline" onClick={load}>Повторить</Button>
          </div>
        )}

        {editor && (
          <div className="rounded-xl border border-primary/20 bg-white p-4 shadow-xs" aria-label="Настройка смены">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div><h3 className="font-semibold">{editor.id ? "Настройка смены" : "Новая смена"}</h3><p className="text-xs text-muted-foreground">{bulkDoctorIds.length > 1 && !editor.id ? `${bulkDoctorIds.length} сотрудника · ` : ""}{format(editor.startDate, "d MMMM", { locale: ru })}</p></div>
              <Button size="icon-sm" variant="ghost" onClick={() => setEditor(null)} aria-label="Закрыть настройку смены"><X /></Button>
            </div>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-6 xl:items-end">
              {!editor.id && <Field label="Шаблон смены" className="xl:col-span-2"><StringSelect value={activeTemplateId} onValueChange={(value) => { setActiveTemplateId(value); applyTemplate(value); }} items={templates.map((template) => ({ value: String(template.id), label: `${template.name} · ${template.startTime}–${template.endTime}` }))} /></Field>}
              <Field label={bulkDoctorIds.length > 1 && !editor.id ? "Сотрудники" : "Сотрудник"} className="xl:col-span-2"><div className="flex h-9 items-center truncate rounded-md border bg-muted/30 px-3 text-sm">{(editor.id ? options.doctors.filter((doctor) => doctor.id === editor.doctorId) : options.doctors.filter((doctor) => bulkDoctorIds.includes(doctor.id))).map((doctor) => doctor.name).join(", ") || "Не выбран"}</div></Field>
              <Field label="Дата"><Input type="date" value={format(editor.startDate, "yyyy-MM-dd")} onChange={(event) => { const date = new Date(`${event.target.value}T00:00:00`); if (!Number.isNaN(date.getTime())) setEditor({ ...editor, startDate: date, endDate: date }); }} /></Field>
              <Field label="Тип"><StringSelect value={editor.intervalType} onValueChange={(intervalType) => setEditor({ ...editor, intervalType: intervalType as ScheduleIntervalType })} items={scheduleTypes.map((type) => ({ value: type.value, label: type.label }))} /></Field>
              {["vacation", "sick_leave", "unavailable"].includes(editor.intervalType) && <Field label="Дата окончания"><Input type="date" min={format(editor.startDate, "yyyy-MM-dd")} value={format(editor.endDate, "yyyy-MM-dd")} onChange={(event) => { const date = new Date(`${event.target.value}T00:00:00`); if (!Number.isNaN(date.getTime())) setEditor({ ...editor, endDate: date }); }} /></Field>}
              <Field label="Начало"><Input type="time" value={editor.startTime} onChange={(event) => setEditor({ ...editor, startTime: event.target.value })} /></Field>
              <Field label="Окончание"><Input type="time" value={editor.endTime} onChange={(event) => setEditor({ ...editor, endTime: event.target.value })} /></Field>
              <Field label="Примечание" className="xl:col-span-2"><Input value={editor.note} onChange={(event) => setEditor({ ...editor, note: event.target.value })} placeholder="Замена, хирургия или другой контекст" /></Field>
              <div className="flex gap-2 md:col-span-2 xl:col-span-2 xl:justify-end">{editor.id && <Button variant="outline" className="text-destructive" onClick={() => { const interval = intervals.find((item) => item.id === editor.id); if (interval) setDeleting(interval); }}><Trash2 />Удалить</Button>}<Button onClick={() => saveInterval()} disabled={isSavingSchedule}>{isSavingSchedule && <Loader2 className="animate-spin" />}{editor.id ? "Сохранить" : bulkDoctorIds.length > 1 ? `Добавить ${bulkDoctorIds.length} сотрудникам` : "Добавить смену"}</Button></div>
            </div>
            {editor.endTime <= editor.startTime && <div className="mt-3 flex items-center gap-2 rounded-lg bg-indigo-50 p-2 text-xs text-indigo-800"><Moon className="size-4" />Смена закончится на следующие сутки</div>}
          </div>
        )}

        <div className="grid gap-3">
          <div className="min-w-0 overflow-hidden rounded-xl border bg-white">
            {scheduleMode === "team" ? (
              <>
                <div className="border-b bg-zinc-50/70 p-3 sm:hidden">
                  <div className="relative">
                    <Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" />
                    <Input value={doctorQuery} onChange={(event) => setDoctorQuery(event.target.value)} placeholder="Найти врача" className="h-9 bg-white pl-9" />
                  </div>
                  {canManage && visibleDoctors.length > 0 && (
                    <button type="button" className="mt-2 block w-full text-center text-[11px] text-muted-foreground hover:text-foreground" onClick={toggleVisibleDoctorSelection}>
                      {allVisibleDoctorsSelected ? "Снять выбор" : "Выбрать всех найденных"}
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-[148px_minmax(0,1fr)] sm:grid-cols-[240px_minmax(0,1fr)]">
                <div className="border-r bg-zinc-50/70">
                  <div className="flex h-20 flex-col justify-center gap-1.5 border-b p-3">
                    <div className="relative hidden sm:block">
                      <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
                      <Input value={doctorQuery} onChange={(event) => setDoctorQuery(event.target.value)} placeholder="Найти врача" className="h-9 bg-white pl-8" />
                    </div>
                    <span className="text-center text-xs font-medium sm:hidden">Сотрудники</span>
                    {canManage && visibleDoctors.length > 0 && (
                      <button type="button" className="hidden text-left text-[11px] text-muted-foreground hover:text-foreground sm:block" onClick={toggleVisibleDoctorSelection}>
                        {allVisibleDoctorsSelected ? "Снять выбор" : "Выбрать всех найденных"}
                      </button>
                    )}
                  </div>
                  {visibleDoctors.map((doctor) => {
                    const selected = bulkDoctorIds.includes(doctor.id);
                    const doctorIntervals = intervals.filter((item) => item.doctorId === doctor.id && ["work", "on_call"].includes(item.intervalType));
                    const displayDoctor = splitScheduleDoctorName(doctor.name);
                    return (
                      <button
                        type="button"
                        key={doctor.id}
                        className={cn("flex h-20 w-full items-center gap-2.5 overflow-hidden border-b px-3 text-left transition-colors sm:gap-3 sm:px-4", canManage && "hover:bg-muted/70", selected && canManage && "bg-primary/5")}
                        onClick={() => canManage && setBulkDoctorIds(selected ? bulkDoctorIds.filter((id) => id !== doctor.id) : [...bulkDoctorIds, doctor.id])}
                        aria-label={doctor.name}
                      >
                        {canManage && (
                          <span
                            aria-hidden="true"
                            className={cn(
                              "grid size-5 shrink-0 place-items-center rounded-[5px] border bg-white text-transparent",
                              selected && "border-primary bg-primary text-primary-foreground",
                            )}
                          >
                            <Check className="size-3.5" strokeWidth={3} />
                          </span>
                        )}
                        <span className="min-w-0 flex-1 overflow-hidden">
                          <span className="line-clamp-2 text-xs font-medium leading-tight sm:text-sm sm:leading-snug">
                            {displayDoctor.name}<span className="hidden sm:inline">{displayDoctor.role ? ` (${displayDoctor.role})` : ""}</span>
                          </span>
                          <span className="mt-1 block truncate text-[10px] text-muted-foreground sm:text-[11px]">{doctorIntervals.length ? shiftCountLabel(doctorIntervals.length) : "График не заполнен"}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
                <div className="overflow-x-auto" aria-label={`Матрица смен на ${weekSpan === 1 ? "одну неделю" : `${weekSpan} недели`}`}>
                  <div className="min-w-max">
                    <div className="grid h-20" style={{ gridTemplateColumns: `repeat(${days.length}, 104px)` }}>
                      {days.map((day, index) => {
                        const dayStart = startOfDay(day);
                        const dayEnd = addDays(dayStart, 1);
                        const coverage = intervals.filter((item) => ["work", "on_call"].includes(item.intervalType) && new Date(item.startsAt) >= dayStart && new Date(item.startsAt) < dayEnd).length;
                        return (
                          <div key={day.toISOString()} className={cn("flex flex-col items-center justify-center border-b border-r bg-zinc-50/70 px-1", index % 7 === 0 && "border-l-2", isSameDay(day, new Date()) && "bg-blue-50")}>
                            <span className="text-[10px] text-muted-foreground">{shortWeekday(day)}</span>
                            <span className={cn("mt-0.5 grid size-7 place-items-center rounded-full text-sm font-semibold", isSameDay(day, new Date()) && "bg-primary text-primary-foreground")}>{format(day, "d")}</span>
                            <span className={cn("mt-1 rounded-full px-1.5 py-0.5 text-[9px] font-medium", coverage === 0 ? "bg-rose-100 text-rose-700" : coverage === 1 ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-700")}>{coverage ? `${coverage} врач.` : "нет смен"}</span>
                          </div>
                        );
                      })}
                    </div>
                    {visibleDoctors.map((doctor) => (
                      <div key={doctor.id} className="grid h-20" style={{ gridTemplateColumns: `repeat(${days.length}, 104px)` }}>
                        {days.map((day, index) => {
                          const dayStart = startOfDay(day);
                          const dayEnd = addDays(dayStart, 1);
                          const cell = intervals.filter((item) => {
                            if (item.doctorId !== doctor.id) return false;
                            const startsAt = new Date(item.startsAt);
                            const endsAt = new Date(item.endsAt);
                            return ["vacation", "sick_leave", "unavailable"].includes(item.intervalType)
                              ? startsAt < dayEnd && endsAt > dayStart
                              : startsAt >= dayStart && startsAt < dayEnd;
                          });
                          const conflicts = scheduleConflicts.filter((item) => item.doctorId === doctor.id && new Date(item.appointmentAt) >= dayStart && new Date(item.appointmentAt) < dayEnd);
                          return (
                            <div key={day.toISOString()} className={cn("group relative border-b border-r p-2", index % 7 === 0 && "border-l-2", isSameDay(day, new Date()) && "bg-blue-50/40", conflicts.length && "bg-rose-50")}>
                              {cell.map((item) => {
                                const meta = scheduleTypes.find((type) => type.value === item.intervalType) || scheduleTypes[0];
                                const startsAt = new Date(item.startsAt);
                                const endsAt = new Date(item.endsAt);
                                const overnight = !isSameDay(startsAt, endsAt);
                                return (
                                  <button key={item.id} type="button" onClick={() => canManage && editInterval(item)} className={cn("w-full rounded-md border p-2 text-left text-[10px] leading-tight transition-shadow", meta.tone, canManage && "hover:shadow-sm")}>
                                    <span className="flex items-center gap-1 font-semibold">{overnight && <Moon className="size-3" />}{format(startsAt, "HH:mm")}–{format(endsAt, "HH:mm")}{overnight && <sup>+1</sup>}</span>
                                    <span className="mt-1 block truncate opacity-75">{meta.label}</span>
                                  </button>
                                );
                              })}
                              {conflicts.length > 0 && <span className="absolute right-1 top-1 grid size-4 place-items-center rounded-full bg-rose-600 text-[9px] font-bold text-white" title="Приёмы вне графика">{conflicts.length}</span>}
                              {canManage && !cell.length && (
                              <button type="button" onClick={() => openEditor(doctor.id, day)} className="grid size-full min-h-16 place-items-center rounded-md text-muted-foreground/35 transition-colors hover:bg-muted/60 hover:text-muted-foreground focus:text-muted-foreground" aria-label={`Добавить смену: ${doctor.name}, ${format(day, "d MMMM", { locale: ru })}`}><Plus className="size-4" /></button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
              </>
            ) : (
              <div className="p-3">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
                  {days.map((day) => {
                    const dayStart = startOfDay(day);
                    const dayEnd = addDays(dayStart, 1);
                    const dayIntervals = intervals.filter((item) => {
                      const startsAt = new Date(item.startsAt);
                      const endsAt = new Date(item.endsAt);
                      return ["vacation", "sick_leave", "unavailable"].includes(item.intervalType)
                        ? startsAt < dayEnd && endsAt > dayStart
                        : startsAt >= dayStart && startsAt < dayEnd;
                    });
                    const working = dayIntervals.filter((item) => ["work", "on_call"].includes(item.intervalType));
                    const night = working.filter((item) => !isSameDay(new Date(item.startsAt), new Date(item.endsAt))).length;
                    const conflicts = scheduleConflicts.filter((item) => new Date(item.appointmentAt) >= dayStart && new Date(item.appointmentAt) < dayEnd).length;
                    const hasDetails = dayIntervals.length > 0 || conflicts > 0;
                    return (
                      <button type="button" key={day.toISOString()} onClick={() => hasDetails && setCoverageDay(day)} disabled={!hasDetails} className={cn("rounded-lg border p-3 text-left transition-all", isSameDay(day, new Date()) && "border-primary bg-blue-50/50", conflicts && "border-rose-300", hasDetails && "cursor-pointer hover:-translate-y-0.5 hover:border-primary/60 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40", !hasDetails && "cursor-default")} aria-label={hasDetails ? `Подробнее о покрытии ${format(day, "d MMMM", { locale: ru })}` : undefined}>
                        <div className="text-[10px] text-muted-foreground">{shortWeekday(day)}</div>
                        <div className="text-base font-semibold">{format(day, "d MMM", { locale: ru })}</div>
                        <div className="mt-4 text-2xl font-semibold">{working.length}</div>
                        <div className="text-[11px] text-muted-foreground">врачей в смене</div>
                        <div className="mt-3 space-y-1 text-[11px]">
                          <div className="flex items-center gap-1"><Moon className="size-3" /> Ночью: {night}</div>
                          <div className={conflicts ? "font-medium text-rose-700" : "text-muted-foreground"}>Вне графика: {conflicts}</div>
                        </div>
                        {hasDetails && <div className="mt-3 text-[11px] font-medium text-primary">Подробнее</div>}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            {!visibleDoctors.length && scheduleMode === "team" && (
              <div className="p-10 text-center text-sm text-muted-foreground">{options.doctors.length ? "По запросу врачи не найдены" : "Сначала добавьте сотрудников с ролью врача"}</div>
            )}
            {isLoading && <div className="border-t p-3 text-center text-sm text-muted-foreground"><Loader2 className="mr-2 inline animate-spin" />Загружаем график…</div>}
          </div>

        </div>
        {!canManage && <div className="px-1 text-xs text-muted-foreground">Доступен просмотр собственного и общего графика</div>}
      </section>
      <Dialog open={Boolean(coverageDay)} onOpenChange={(next) => !next && setCoverageDay(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{coverageDay ? format(coverageDay, "d MMMM, EEEE", { locale: ru }) : "Покрытие дня"}</DialogTitle>
            <DialogDescription>Смены, отсутствия и приёмы вне графика за выбранный день.</DialogDescription>
          </DialogHeader>
          {coverageDay && (() => {
            const dayStart = startOfDay(coverageDay);
            const dayEnd = addDays(dayStart, 1);
            const dayIntervals = intervals.filter((item) => {
              const startsAt = new Date(item.startsAt);
              const endsAt = new Date(item.endsAt);
              return ["vacation", "sick_leave", "unavailable"].includes(item.intervalType)
                ? startsAt < dayEnd && endsAt > dayStart
                : startsAt >= dayStart && startsAt < dayEnd;
            });
            const dayConflicts = scheduleConflicts.filter((item) => new Date(item.appointmentAt) >= dayStart && new Date(item.appointmentAt) < dayEnd);
            return (
              <div className="space-y-5">
                {dayIntervals.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-sm font-semibold">Сотрудники и смены</h4>
                    {dayIntervals.map((item) => {
                      const meta = scheduleTypes.find((type) => type.value === item.intervalType) || scheduleTypes[0];
                      const startsAt = new Date(item.startsAt);
                      const endsAt = new Date(item.endsAt);
                      return (
                        <div key={item.id} className="rounded-lg border p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-sm font-medium">{item.doctorName}</span>
                            <span className={cn("rounded-full border px-2 py-0.5 text-[10px]", meta.tone)}>{meta.label}</span>
                          </div>
                          <div className="mt-1 text-sm text-muted-foreground">
                            {["work", "on_call"].includes(item.intervalType)
                              ? `${format(startsAt, "HH:mm")}–${format(endsAt, "HH:mm")}${isSameDay(startsAt, endsAt) ? "" : " · до следующего дня"}`
                              : `${format(startsAt, "d MMM")} — ${format(endsAt, "d MMM")}`}
                          </div>
                          {item.note && <p className="mt-2 text-xs text-muted-foreground">{item.note}</p>}
                        </div>
                      );
                    })}
                  </div>
                )}
                {dayConflicts.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-sm font-semibold text-rose-700">Приёмы вне графика</h4>
                    {dayConflicts.map((item) => (
                      <div key={item.id} className="rounded-lg border border-rose-200 bg-rose-50/60 p-3">
                        <div className="flex items-center justify-between gap-3 text-sm">
                          <span className="font-medium">{options.doctors.find((doctor) => doctor.id === item.doctorId)?.name || "Врач"}</span>
                          <span>{format(new Date(item.appointmentAt), "HH:mm")} · {item.durationMinutes} мин.</span>
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">{item.reason || "Причина не указана"}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(patternEditor)}
        onOpenChange={(next) => !next && setPatternEditor(null)}
      >
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Заполнить график по циклу</DialogTitle>
            <DialogDescription>
              Первый выбранный день считается первым рабочим днём цикла. Существующие смены не заменяются: пересечение остановит применение целиком.
            </DialogDescription>
          </DialogHeader>
          {patternEditor && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Врачи" className="sm:col-span-2">
                <div className="flex flex-wrap gap-2">
                  {options.doctors.map((doctor) => {
                    const selected = patternEditor.doctorIds.includes(doctor.id);
                    return (
                      <Button
                        key={doctor.id}
                        type="button"
                        size="sm"
                        variant={selected ? "default" : "outline"}
                        onClick={() => setPatternEditor({
                          ...patternEditor,
                          doctorIds: selected
                            ? patternEditor.doctorIds.filter((id) => id !== doctor.id)
                            : [...patternEditor.doctorIds, doctor.id],
                        })}
                      >
                        {doctor.name}
                      </Button>
                    );
                  })}
                </div>
              </Field>
              <Field label="Начать с">
                <Input
                  type="date"
                  value={format(patternEditor.from, "yyyy-MM-dd")}
                  onChange={(event) => {
                    const from = new Date(`${event.target.value}T00:00:00`);
                    if (!Number.isNaN(from.getTime())) setPatternEditor({
                      ...patternEditor,
                      from,
                      to: patternEditor.to < from ? addDays(from, 27) : patternEditor.to,
                    });
                  }}
                />
              </Field>
              <Field label="Заполнить до">
                <Input
                  type="date"
                  min={format(patternEditor.from, "yyyy-MM-dd")}
                  max={format(addDays(patternEditor.from, 119), "yyyy-MM-dd")}
                  value={format(patternEditor.to, "yyyy-MM-dd")}
                  onChange={(event) => {
                    const to = new Date(`${event.target.value}T00:00:00`);
                    if (!Number.isNaN(to.getTime())) setPatternEditor({ ...patternEditor, to });
                  }}
                />
              </Field>
              <Field label="Рабочих дней подряд">
                <Input
                  type="number"
                  min={1}
                  max={14}
                  value={patternEditor.workDays}
                  onChange={(event) => setPatternEditor({
                    ...patternEditor,
                    workDays: Math.min(14, Math.max(1, Number(event.target.value) || 1)),
                  })}
                />
              </Field>
              <Field label="Выходных дней подряд">
                <Input
                  type="number"
                  min={1}
                  max={14}
                  value={patternEditor.restDays}
                  onChange={(event) => setPatternEditor({
                    ...patternEditor,
                    restDays: Math.min(14, Math.max(1, Number(event.target.value) || 1)),
                  })}
                />
              </Field>
              <Field label="Начало смены">
                <Input type="time" value={patternEditor.startTime} onChange={(event) => setPatternEditor({ ...patternEditor, startTime: event.target.value })} />
              </Field>
              <Field label="Окончание смены">
                <Input type="time" value={patternEditor.endTime} onChange={(event) => setPatternEditor({ ...patternEditor, endTime: event.target.value })} />
              </Field>
              <Field label="Тип смены">
                <StringSelect
                  value={patternEditor.intervalType}
                  onValueChange={(intervalType) => setPatternEditor({ ...patternEditor, intervalType: intervalType as ScheduleIntervalType })}
                  items={scheduleTypes.filter((type) => ["work", "on_call"].includes(type.value)).map((type) => ({ value: type.value, label: type.label }))}
                />
              </Field>
              <Field label="Примечание">
                <Input value={patternEditor.note} onChange={(event) => setPatternEditor({ ...patternEditor, note: event.target.value })} placeholder="Например, ночной цикл 2/2" />
              </Field>
              <div className="rounded-lg border bg-muted/40 p-3 sm:col-span-2">
                <div className="text-sm font-medium">
                  Будет создано {patternIntervals.length * patternEditor.doctorIds.length} смен
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {patternEditor.doctorIds.length} врач(а) · {patternIntervals.length} смен каждому · цикл {patternEditor.workDays}/{patternEditor.restDays}
                  {patternEditor.endTime <= patternEditor.startTime ? " · окончание на следующие сутки" : ""}
                </p>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPatternEditor(null)}>Отмена</Button>
            <Button
              onClick={applyPattern}
              disabled={isSavingSchedule || !patternEditor?.doctorIds.length || !patternIntervals.length || patternIntervals.length * (patternEditor?.doctorIds.length || 0) > 1000}
            >
              {isSavingSchedule && <Loader2 className="animate-spin" />}
              Применить график
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog
        open={Boolean(deleting)}
        onOpenChange={(next) => !next && setDeleting(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить интервал графика?</AlertDialogTitle>
            <AlertDialogDescription>
              Сначала система проверит будущие приемы врача. Если они затронуты,
              потребуется отдельное подтверждение.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => deleteInterval()}
              disabled={isSavingSchedule}
            >
              Удалить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={Boolean(impactConfirmation)}
        onOpenChange={(next) => !next && setImpactConfirmation(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              График связан с будущими приемами
            </AlertDialogTitle>
            <AlertDialogDescription>
              Будет затронуто приемов: {impactConfirmation?.count || 0}. Приемы
              сохранятся, но могут оказаться вне нового графика. Подтвердите это
              действие отдельно.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Вернуться</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() =>
                impactConfirmation?.kind === "delete"
                  ? deleteInterval(true)
                  : saveInterval(true)
              }
              disabled={isSavingSchedule}
            >
              Подтвердить изменение
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <Dialog open={isTemplatesOpen} onOpenChange={setIsTemplatesOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Шаблоны смен</DialogTitle>
            <DialogDescription>
              Системные шаблоны доступны всем клиникам. Пользовательские шаблоны
              принадлежат только текущей клинике.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {templates.map((template) => (
              <div
                key={template.id}
                className="flex items-center gap-3 rounded-lg border p-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{template.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {template.startTime}–{template.endTime} ·{" "}
                    {
                      scheduleTypes.find(
                        (type) => type.value === template.intervalType,
                      )?.label
                    }
                    {template.isSystem ? " · системный" : ""}
                  </div>
                </div>
                {!template.isSystem && (
                  <>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() =>
                        setTemplateEditor({
                          id: template.id,
                          name: template.name,
                          startTime: template.startTime,
                          endTime: template.endTime,
                          intervalType: template.intervalType,
                        })
                      }
                      aria-label={`Редактировать шаблон ${template.name}`}
                    >
                      <Pencil />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => setDeletingTemplate(template)}
                      aria-label={`Архивировать шаблон ${template.name}`}
                    >
                      <Trash2 />
                    </Button>
                  </>
                )}
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsTemplatesOpen(false)}>
              Закрыть
            </Button>
            <Button
              onClick={() =>
                setTemplateEditor({
                  name: "",
                  startTime: "09:00",
                  endTime: "18:00",
                  intervalType: "work",
                })
              }
            >
              <Plus />
              Новый шаблон
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(templateEditor)}
        onOpenChange={(next) => !next && setTemplateEditor(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {templateEditor?.id
                ? "Редактировать шаблон"
                : "Новый шаблон смены"}
            </DialogTitle>
            <DialogDescription>
              Шаблон ускоряет добавление типовых интервалов.
            </DialogDescription>
          </DialogHeader>
          {templateEditor && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Название" className="sm:col-span-2">
                <Input
                  value={templateEditor.name}
                  onChange={(event) =>
                    setTemplateEditor({
                      ...templateEditor,
                      name: event.target.value,
                    })
                  }
                  placeholder="Например, Хирургическая смена"
                />
              </Field>
              <Field label="Начало">
                <Input
                  type="time"
                  value={templateEditor.startTime}
                  onChange={(event) =>
                    setTemplateEditor({
                      ...templateEditor,
                      startTime: event.target.value,
                    })
                  }
                />
              </Field>
              <Field label="Окончание">
                <Input
                  type="time"
                  value={templateEditor.endTime}
                  onChange={(event) =>
                    setTemplateEditor({
                      ...templateEditor,
                      endTime: event.target.value,
                    })
                  }
                />
              </Field>
              <Field label="Тип" className="sm:col-span-2">
                <StringSelect
                  value={templateEditor.intervalType}
                  onValueChange={(intervalType) =>
                    setTemplateEditor({
                      ...templateEditor,
                      intervalType: intervalType as ScheduleIntervalType,
                    })
                  }
                  items={scheduleTypes.map((type) => ({
                    value: type.value,
                    label: type.label,
                  }))}
                />
              </Field>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setTemplateEditor(null)}>
              Отмена
            </Button>
            <Button
              onClick={saveScheduleTemplate}
              disabled={isSavingSchedule || !templateEditor?.name.trim()}
            >
              Сохранить
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog
        open={Boolean(deletingTemplate)}
        onOpenChange={(next) => !next && setDeletingTemplate(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Архивировать шаблон?</AlertDialogTitle>
            <AlertDialogDescription>
              Шаблон «{deletingTemplate?.name}» больше не будет доступен для
              новых интервалов. Уже созданные графики не изменятся.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={archiveScheduleTemplate}
            >
              Архивировать
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <Dialog
        open={Boolean(copyEditor)}
        onOpenChange={(next) => !next && setCopyEditor(null)}
      >
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Копировать график</DialogTitle>
            <DialogDescription>
              Выберите день или неделю, целевой период и врачей.
            </DialogDescription>
          </DialogHeader>
          {copyEditor && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Режим" className="sm:col-span-2">
                <StringSelect
                  value={copyEditor.mode}
                  onValueChange={(mode) =>
                    setCopyEditor({
                      ...copyEditor,
                      mode: mode as "day" | "week",
                    })
                  }
                  items={[
                    { value: "day", label: "Один день" },
                    { value: "week", label: "Неделя" },
                  ]}
                />
              </Field>
              <Field label="Источник">
                <Popover>
                  <PopoverTrigger
                    render={
                      <Button
                        variant="outline"
                        className="w-full justify-start font-normal"
                      />
                    }
                  >
                    <CalendarDays />
                    {format(copyEditor.sourceDate, "d MMM yyyy", {
                      locale: ru,
                    })}
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0">
                    <Calendar
                      mode="single"
                      selected={copyEditor.sourceDate}
                      onSelect={(sourceDate) =>
                        sourceDate &&
                        setCopyEditor({ ...copyEditor, sourceDate })
                      }
                      locale={ru}
                      weekStartsOn={1}
                    />
                  </PopoverContent>
                </Popover>
              </Field>
              <Field label="Куда">
                <Popover>
                  <PopoverTrigger
                    render={
                      <Button
                        variant="outline"
                        className="w-full justify-start font-normal"
                      />
                    }
                  >
                    <CalendarDays />
                    {format(copyEditor.targetDate, "d MMM yyyy", {
                      locale: ru,
                    })}
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0">
                    <Calendar
                      mode="single"
                      selected={copyEditor.targetDate}
                      onSelect={(targetDate) =>
                        targetDate &&
                        setCopyEditor({ ...copyEditor, targetDate })
                      }
                      locale={ru}
                      weekStartsOn={1}
                    />
                  </PopoverContent>
                </Popover>
              </Field>
              <Field label="Врачи" className="sm:col-span-2">
                <div className="flex flex-wrap gap-2">
                  {options.doctors.map((doctor) => {
                    const selected = copyEditor.doctorIds.includes(doctor.id);
                    return (
                      <Button
                        key={doctor.id}
                        type="button"
                        size="sm"
                        variant={selected ? "default" : "outline"}
                        onClick={() =>
                          setCopyEditor({
                            ...copyEditor,
                            doctorIds: selected
                              ? copyEditor.doctorIds.filter(
                                  (id) => id !== doctor.id,
                                )
                              : [...copyEditor.doctorIds, doctor.id],
                          })
                        }
                      >
                        {doctor.name}
                      </Button>
                    );
                  })}
                </div>
              </Field>
              <div className="flex items-center justify-between gap-4 rounded-lg border p-3 sm:col-span-2">
                <div>
                  <Label htmlFor="clear-target">Очистить целевой период</Label>
                  <p className="text-xs text-muted-foreground">
                    Потребует отдельного подтверждения, если там уже есть
                    интервалы.
                  </p>
                </div>
                <Switch
                  id="clear-target"
                  checked={copyEditor.clearTarget}
                  onCheckedChange={(clearTarget) =>
                    setCopyEditor({ ...copyEditor, clearTarget })
                  }
                />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setCopyEditor(null)}>
              Отмена
            </Button>
            <Button
              onClick={() => copySchedule()}
              disabled={isSavingSchedule || !copyEditor?.doctorIds.length}
            >
              Копировать
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog
        open={Boolean(copyClearConfirmation)}
        onOpenChange={(next) => !next && setCopyClearConfirmation(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Заменить целевой график?</AlertDialogTitle>
            <AlertDialogDescription>
              Будет удалено интервалов: {copyClearConfirmation?.intervals || 0}.
              Связанных будущих приемов:{" "}
              {copyClearConfirmation?.appointments || 0}. Приемы сохранятся и
              могут оказаться вне графика.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Вернуться</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => copySchedule(true)}
            >
              Очистить и скопировать
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function CalendarView({
  mode,
  anchor,
  period,
  appointments,
  doctors,
  schedule,
  isLoading,
  openCreate,
  openEdit,
  showConfirmationIndicators,
  reasonColorOf,
}: {
  mode: CalendarMode;
  anchor: Date;
  period: ReturnType<typeof periodFor>;
  appointments: Appointment[];
  doctors: Array<{ id: number; name: string }>;
  schedule: ScheduleInterval[];
  isLoading: boolean;
  openCreate: (date?: Date, hour?: number, doctorId?: number | null) => void;
  openEdit: (appointment: Appointment) => void;
  showConfirmationIndicators?: boolean;
  reasonColorOf?: (appointment: Appointment) => string | undefined;
}) {
  return (
    <div className="bg-white">
      {isLoading ? (
        <Loading />
      ) : mode === "doctors" ? (
        <DoctorsDayGrid
          day={anchor}
          doctors={doctors}
          appointments={appointments}
          schedule={schedule}
          openCreate={openCreate}
          openEdit={openEdit}
        />
      ) : mode === "month" ? (
        <MonthGrid
          anchor={anchor}
          days={period.days}
          appointments={appointments}
          openCreate={openCreate}
          openEdit={openEdit}
          showConfirmationIndicators={showConfirmationIndicators}
          reasonColorOf={reasonColorOf}
        />
      ) : (
        <TimeGrid
          days={period.days}
          appointments={appointments}
          schedule={schedule}
          openCreate={openCreate}
          openEdit={openEdit}
          showConfirmationIndicators={showConfirmationIndicators}
          reasonColorOf={reasonColorOf}
        />
      )}
    </div>
  );
}

function DoctorsDayGrid({
  day,
  doctors,
  appointments,
  schedule,
  openCreate,
  openEdit,
}: {
  day: Date;
  doctors: Array<{ id: number; name: string }>;
  appointments: Appointment[];
  schedule: ScheduleInterval[];
  openCreate: (date?: Date, hour?: number, doctorId?: number | null) => void;
  openEdit: (appointment: Appointment) => void;
}) {
  const clinicalDoctors = doctors.filter((doc) => !/владелец/i.test(doc.name));
  const columns = clinicalDoctors.length > 0 ? clinicalDoctors : doctors;
  const dayAppointments = appointments.filter((item) =>
    isSameDay(new Date(item.appointmentAt), day),
  );

  if (!columns.length) {
    return (
      <div className="py-12 text-center text-sm text-[#868C98]">
        Нет врачей для отображения сетки
      </div>
    );
  }

  return (
    <div className="min-w-[320px] overflow-auto">
      <div
        className="grid border-b border-[#EEF0F3] bg-[#FAFBFB]"
        style={{
          gridTemplateColumns: `60px repeat(${columns.length}, minmax(220px, 1fr))`,
        }}
      >
        <div className="p-2.5 text-center text-[11px] font-medium text-[#868C98]">Время</div>
        {columns.map((doc) => {
          const count = dayAppointments.filter((a) => a.doctorId === doc.id).length;
          const docShifts = schedule.filter(
            (s) =>
              s.doctorId === doc.id &&
              (s.intervalType === "work" || s.intervalType === "on_call") &&
              isSameDay(new Date(s.startsAt), day),
          );
          const shiftText = docShifts.length
            ? `${format(new Date(docShifts[0].startsAt), "HH:mm")}–${format(new Date(docShifts[0].endsAt), "HH:mm")}`
            : "Смена не задана";
          return (
            <div
              key={doc.id}
              className="flex items-center justify-between gap-2 border-l border-[#EEF0F3] px-3 py-2"
            >
              <div className="min-w-0">
                <div className="truncate text-[13px] font-semibold text-[#111318]">{doc.name}</div>
                <div className="flex items-center gap-1.5 text-[11px] tabular-nums text-[#868C98]">
                  <span className={cn("size-1.5 rounded-full", docShifts.length ? "bg-[#0F766E]" : "bg-[#D0D5DD]")} />
                  <span>{shiftText}</span>
                </div>
              </div>
              <span className="shrink-0 rounded-full bg-[#ECEEF2] px-2 py-0.5 text-[11px] font-medium tabular-nums text-[#525866]">
                {count}
              </span>
            </div>
          );
        })}
      </div>
      <div
        className="grid"
        style={{
          gridTemplateColumns: `60px repeat(${columns.length}, minmax(220px, 1fr))`,
        }}
      >
        <div className="bg-[#FAFBFB]">
          {hours.map((hour) => (
            <div
              key={hour}
              className="border-b border-[#EEF0F3] pr-2 pt-1 text-right text-[11.5px] tabular-nums text-[#868C98]"
              style={{ height: HOUR_HEIGHT }}
            >
              {String(hour).padStart(2, "0")}:00
            </div>
          ))}
        </div>
        {columns.map((doc) => {
          const docShifts = schedule.filter(
            (s) =>
              s.doctorId === doc.id &&
              (s.intervalType === "work" || s.intervalType === "on_call"),
          );
          return (
            <div
              key={doc.id}
              className="relative border-l border-[#EEF0F3] bg-[#F6F7F8]/60"
              style={{ height: hours.length * HOUR_HEIGHT }}
            >
              {docShifts.map((item) => {
                const dayStart = new Date(day);
                dayStart.setHours(8, 0, 0, 0);
                const dayEnd = new Date(day);
                dayEnd.setHours(21, 0, 0, 0);
                const start = new Date(Math.max(new Date(item.startsAt).getTime(), dayStart.getTime()));
                const end = new Date(Math.min(new Date(item.endsAt).getTime(), dayEnd.getTime()));
                if (end <= start) return null;
                const top = ((start.getTime() - dayStart.getTime()) / 3600000) * HOUR_HEIGHT;
                const height = ((end.getTime() - start.getTime()) / 3600000) * HOUR_HEIGHT;
                return (
                  <div
                    key={`doc-shift-${item.id}`}
                    className="pointer-events-none absolute left-0 right-0 z-[1] bg-white"
                    style={{ top, height }}
                  />
                );
              })}
              {hours.map((hour) => (
                <button
                  key={hour}
                  type="button"
                  className="relative z-[2] block w-full border-b border-[#EEF0F3] bg-transparent text-left transition-colors hover:bg-[#E6F4F2]/35"
                  style={{ height: HOUR_HEIGHT }}
                  onClick={() => openCreate(day, hour, doc.id)}
                  aria-label={`Записать к врачу ${doc.name} на ${hour}:00`}
                />
              ))}
              {dayAppointments
                .filter((item) => item.doctorId === doc.id)
                .map((item) => {
                  const date = new Date(item.appointmentAt);
                  const rawTop = (((date.getHours() - 8) * 60 + date.getMinutes()) / 60) * HOUR_HEIGHT;
                  const rawHeight = (item.durationMinutes / 60) * HOUR_HEIGHT;
                  const top = rawTop + 2;
                  const height = Math.max(24, rawHeight - 4);
                  const isActive = item.status === "in_progress" || item.status === "confirmed" || item.status === "completed";
                  const isRisk = item.status === "no_show" || item.status === "cancelled";
                  const dotClass = isActive ? "bg-[#0F766E]" : isRisk ? "bg-[#B42318]" : "bg-[#667085]";
                  const cardTone = isActive
                    ? "border-[#99D5CD] bg-[#E6F4F2] hover:bg-[#D7EEEB]"
                    : isRisk
                      ? "border-[#FECDCA] bg-[#FEF3F2] hover:bg-[#FDE4E2]"
                      : "border-[#D8DDE6] bg-[#F2F4F7] hover:bg-[#E9ECF1]";
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => openEdit(item)}
                      className={cn(
                        "absolute left-1.5 right-1.5 z-10 overflow-hidden rounded-[6px] border text-left transition-colors",
                        height < 36 ? "flex items-center justify-between gap-2 px-2 py-0" : "px-2.5 py-1",
                        cardTone,
                      )}
                      style={{ top, height }}
                    >
                      {height < 36 ? (
                        <>
                          <span
                            className="flex min-w-0 items-center gap-1.5 text-[12px] leading-none"
                            title={`${format(date, "HH:mm")} · ${item.petName} (${item.clientName})${item.reason ? ` — ${item.reason}` : ""}`}
                          >
                            <span className={cn("size-1.5 shrink-0 rounded-full", dotClass)} />
                            <span className="shrink-0 font-semibold tabular-nums text-[#111318]">
                              {format(date, "HH:mm")}
                            </span>
                            <span className="min-w-0 truncate font-medium text-[#111318]">
                              {item.petName}
                              <span className="font-normal text-[#525866]"> · {item.clientName}</span>
                            </span>
                          </span>
                          <span className="shrink-0 text-[11px] font-medium text-[#525866]">
                            {statusMeta(item.status).label}
                          </span>
                        </>
                      ) : (
                        <>
                          <div className="flex items-center justify-between gap-1.5 text-[11px] leading-tight">
                            <span className="inline-flex items-center gap-1.5 font-semibold tabular-nums text-[#111318]">
                              <span className={cn("size-1.5 shrink-0 rounded-full", dotClass)} />
                              {format(date, "HH:mm")}
                            </span>
                            <span className="truncate text-[#525866]">{statusMeta(item.status).label}</span>
                          </div>
                          <div className="mt-0.5 truncate text-[12px] font-medium leading-tight text-[#111318]">
                            {item.petName} · <span className="font-normal text-[#525866]">{item.clientName}</span>
                          </div>
                          {item.reason && height >= 50 && (
                            <div className="mt-0.5 truncate text-[11px] leading-tight text-[#667085]">
                              {item.reason}
                            </div>
                          )}
                        </>
                      )}
                    </button>
                  );
                })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function TimeGrid({
  days,
  appointments,
  schedule,
  openCreate,
  openEdit,
  showConfirmationIndicators,
  reasonColorOf: _reasonColorOf,
}: {
  days: Date[];
  appointments: Appointment[];
  schedule: ScheduleInterval[];
  openCreate: (date?: Date, hour?: number) => void;
  openEdit: (appointment: Appointment) => void;
  showConfirmationIndicators?: boolean;
  reasonColorOf?: (appointment: Appointment) => string | undefined;
}) {
  return (
    <div className="min-w-[320px] overflow-auto md:min-w-[760px]">
      <div
        className="grid border-b"
        style={{
          gridTemplateColumns: `64px repeat(${days.length}, minmax(130px, 1fr))`,
        }}
      >
        <div />
        {days.map((day) => (
          <div
            key={day.toISOString()}
            className={cn(
              "border-l border-[#EEF0F3] p-2 text-center text-xs",
              isSameDay(day, new Date()) ? "bg-[#E6F4F2]/70 text-[#0F766E]" : "bg-[#FAFBFB] text-[#525866]",
            )}
          >
            <div className="font-semibold tabular-nums">
              {shortWeekday(day)}, {format(day, "dd.MM")}
            </div>
          </div>
        ))}
      </div>
      <div
        className="grid"
        style={{
          gridTemplateColumns: `64px repeat(${days.length}, minmax(130px, 1fr))`,
        }}
      >
        <div>
          {hours.map((hour) => (
            <div
              key={hour}
              className="border-b pr-2 pt-1 text-right text-xs text-muted-foreground"
              style={{ height: HOUR_HEIGHT }}
            >
              {String(hour).padStart(2, "0")}:00
            </div>
          ))}
        </div>
        {days.map((day) => (
          <div
            key={day.toISOString()}
            className="relative border-l"
            style={{ height: hours.length * HOUR_HEIGHT }}
          >
            {hours.map((hour) => (
              <button
                key={hour}
                className="block w-full border-b text-left hover:bg-zinc-50"
                style={{ height: HOUR_HEIGHT }}
                onClick={() => openCreate(day, hour)}
                aria-label={`Создать запись ${format(day, "dd.MM")} ${hour}:00`}
              />
            ))}
            {schedule
              .filter(
                (item) =>
                  item.intervalType === "work" ||
                  item.intervalType === "on_call",
              )
              .map((item) => {
                const dayStart = new Date(day);
                dayStart.setHours(8, 0, 0, 0);
                const dayEnd = new Date(day);
                dayEnd.setHours(21, 0, 0, 0);
                const start = new Date(
                  Math.max(
                    new Date(item.startsAt).getTime(),
                    dayStart.getTime(),
                  ),
                );
                const end = new Date(
                  Math.min(new Date(item.endsAt).getTime(), dayEnd.getTime()),
                );
                if (end <= start) return null;
                const top =
                  ((start.getTime() - dayStart.getTime()) / 3600000) *
                  HOUR_HEIGHT;
                const height =
                  ((end.getTime() - start.getTime()) / 3600000) * HOUR_HEIGHT;
                return (
                  <div
                    key={`schedule-${item.id}-${day.toISOString()}`}
                    className={cn(
                      "pointer-events-none absolute left-0 right-0 z-[1] border-y",
                      item.intervalType === "on_call"
                        ? "border-indigo-200 bg-indigo-50/50"
                        : "border-emerald-200 bg-emerald-50/50",
                    )}
                    style={{ top, height }}
                  >
                    <span className="px-1 text-[10px] text-muted-foreground">
                      {item.intervalType === "on_call"
                        ? "Дежурство"
                        : "Рабочее время"}
                    </span>
                  </div>
                );
              })}
            {appointments
              .filter((item) => isSameDay(new Date(item.appointmentAt), day))
              .map((item) => {
                const date = new Date(item.appointmentAt);
                const rawTop =
                  (((date.getHours() - 8) * 60 + date.getMinutes()) / 60) *
                  HOUR_HEIGHT;
                const rawHeight = (item.durationMinutes / 60) * HOUR_HEIGHT;
                const top = rawTop + 2;
                const height = Math.max(24, rawHeight - 4);
                const isActive = item.status === "in_progress" || item.status === "confirmed" || item.status === "completed";
                const isRisk = item.status === "no_show" || item.status === "cancelled";
                const dotClass = isActive ? "bg-[#0F766E]" : isRisk ? "bg-[#B42318]" : "bg-[#667085]";
                return (
                  <button
                    key={item.id}
                    type="button"
                    title={`${item.clientName} · ${item.petName} · ${item.doctorName} · ${item.reason}`}
                    onClick={() => openEdit(item)}
                    className={cn(
                      "absolute left-1 right-1 z-10 overflow-hidden rounded-[6px] border text-left transition-colors",
                      height < 36 ? "flex items-center px-1.5 py-0" : "px-2 py-1",
                      isActive
                        ? "border-[#99D5CD] bg-[#E6F4F2] hover:bg-[#D7EEEB]"
                        : isRisk
                          ? "border-[#FECDCA] bg-[#FEF3F2] hover:bg-[#FDE4E2]"
                          : "border-[#D8DDE6] bg-[#F2F4F7] hover:bg-[#E9ECF1]",
                    )}
                    style={{ top, height }}
                  >
                    {height < 36 ? (
                      <div className="flex w-full items-center gap-1.5 truncate text-[11.5px] font-medium leading-none text-[#111318]">
                        {showConfirmationIndicators && (
                          <span className={cn("size-1.5 shrink-0 rounded-full", dotClass)} />
                        )}
                        <span className="shrink-0 font-semibold tabular-nums">{format(date, "HH:mm")}</span>
                        <span className="truncate">{item.petName}</span>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center gap-1.5 truncate text-[11.5px] font-semibold leading-tight text-[#111318]">
                          <span className="shrink-0 tabular-nums">{format(date, "HH:mm")}</span>
                          {showConfirmationIndicators && (
                            <span className={cn("size-1.5 shrink-0 rounded-full", dotClass)} />
                          )}
                          <span className="truncate">{item.petName}</span>
                        </div>
                        <div className="mt-0.5 truncate text-[10.5px] leading-tight text-[#525866]">
                          {item.reason || item.clientName}
                        </div>
                      </>
                    )}
                  </button>
                );
              })}
          </div>
        ))}
      </div>
    </div>
  );
}

function MonthGrid({
  anchor,
  days,
  appointments,
  openCreate,
  openEdit,
  showConfirmationIndicators,
  reasonColorOf,
}: {
  anchor: Date;
  days: Date[];
  appointments: Appointment[];
  openCreate: (date?: Date, hour?: number) => void;
  openEdit: (appointment: Appointment) => void;
  showConfirmationIndicators?: boolean;
  reasonColorOf?: (appointment: Appointment) => string | undefined;
}) {
  return (
    <div className="grid min-w-[320px] grid-cols-7 md:min-w-[760px]">
      {["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"].map((day) => (
        <div
          key={day}
          className="border-b border-r p-2 text-center text-xs font-medium text-muted-foreground"
        >
          {day}
        </div>
      ))}
      {days.map((day) => {
        const dayItems = appointments.filter((item) =>
          isSameDay(new Date(item.appointmentAt), day),
        );
        return (
          <div
            key={day.toISOString()}
            onDoubleClick={() => openCreate(day)}
            className={cn(
              "min-h-28 border-b border-r p-1.5",
              !isSameMonth(day, anchor) && "bg-zinc-50 text-muted-foreground",
            )}
          >
            <div
              className={cn(
                "mb-1 size-6 rounded-full text-center text-xs leading-6",
                isSameDay(day, new Date()) && "bg-zinc-900 text-white",
              )}
            >
              {format(day, "d")}
            </div>
            {dayItems.slice(0, 3).map((item) => {
              const rc = reasonColorOf?.(item);
              return (
              <button
                key={item.id}
                onClick={() => openEdit(item)}
                className={cn(
                  "mb-1 block w-full truncate rounded border px-1.5 py-1 text-left text-[11px]",
                  rc ? "" : statusMeta(item.status).tone,
                )}
                style={
                  rc
                    ? {
                        backgroundColor: withAlpha(rc, 0.14),
                        borderLeft: `3px solid ${rc}`,
                      }
                    : undefined
                }
              >
                {format(new Date(item.appointmentAt), "HH:mm")}{" "}
                {showConfirmationIndicators && (
                  <span className="mr-0.5 inline-flex align-middle text-[10px]">
                    <ConfirmationIndicator status={item.confirmationStatus} />
                  </span>
                )}
                {item.petName}
              </button>
            );
            })}
            {dayItems.length > 3 && (
              <div className="text-[11px] text-muted-foreground">
                Еще {dayItems.length - 3}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function KanbanView({
  appointments,
  isLoading,
  navigate,
  openEdit,
  openRepeat,
  startAppointment,
  changeStatus,
  showConfirmationIndicators,
  reasonColorOf,
}: ViewProps) {
  if (isLoading) return <Loading />;
  const columns: Array<{ id: string; label: string; dot: string; statuses: AppointmentStatus[] }> = [
    { id: "expected", label: "Ожидаются", dot: "bg-[#98A2B3]", statuses: ["planned", "confirmed"] },
    { id: "arrived", label: "В клинике", dot: "bg-[#525866]", statuses: ["arrived"] },
    { id: "in_progress", label: "На приёме", dot: "bg-[#0F766E]", statuses: ["in_progress"] },
    { id: "completed", label: "Завершены", dot: "bg-[#111318]", statuses: ["completed"] },
  ];
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
      {columns.map((col) => {
        const items = appointments.filter((item) => col.statuses.includes(item.status));
        return (
          <section
            key={col.id}
            className="min-w-0 rounded-[10px] border border-[#E4E7EC] bg-white"
          >
            <div className="flex items-center justify-between border-b border-[#EEF0F3] px-3.5 py-2.5">
              <span className="inline-flex items-center gap-2 text-[13px] font-semibold text-[#111318]">
                <span className={cn("size-2 rounded-full", col.dot)} />
                {col.label}
              </span>
              <span className="rounded-full bg-[#F0F2F5] px-2 py-0.5 text-[11px] font-medium tabular-nums text-[#525866]">
                {items.length}
              </span>
            </div>
            <div className="space-y-2 p-2.5">
              {items.map((item) => (
                <AppointmentCard
                  key={item.id}
                  appointment={item}
                  navigate={navigate}
                  openEdit={openEdit}
                  openRepeat={openRepeat}
                  startAppointment={startAppointment}
                  changeStatus={changeStatus}
                  showConfirmationIndicators={showConfirmationIndicators}
                  reasonColor={reasonColorOf?.(item)}
                />
              ))}
              {!items.length && (
                <div className="p-6 text-center text-xs text-[#868C98]">
                  Нет приёмов
                </div>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function ListView({
  appointments,
  isLoading,
  navigate,
  openEdit,
  openRepeat,
  startAppointment,
  changeStatus,
  showConfirmationIndicators,
  reasonColorOf,
}: ViewProps) {
  if (isLoading) return <Loading />;
  return (
    <div className="overflow-hidden rounded-xl border bg-white">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-zinc-50 text-left text-xs text-muted-foreground">
            <tr>
              <th className="border-b px-3 py-2 font-medium">Дата и время</th>
              <th className="border-b px-3 py-2 font-medium">Клиент / питомец</th>
              <th className="hidden border-b px-3 py-2 font-medium md:table-cell">Причина</th>
              <th className="hidden border-b px-3 py-2 font-medium md:table-cell">Врач</th>
              <th className="hidden border-b px-3 py-2 font-medium lg:table-cell">Филиал / кабинет</th>
              <th className="border-b px-3 py-2 font-medium">Статус</th>
              <th className="hidden border-b px-3 py-2 font-medium sm:table-cell">Действия</th>
            </tr>
          </thead>
          <tbody>
            {appointments.map((item) => {
              const rc = reasonColorOf?.(item);
              return (
              <tr
                key={item.id}
                className="border-b last:border-0 hover:bg-zinc-50"
                style={
                  rc
                    ? { boxShadow: `inset 3px 0 0 ${rc}`, backgroundColor: withAlpha(rc, 0.08) }
                    : undefined
                }
              >
                <td className="px-3 py-3">
                  <div className="font-medium">
                    {format(new Date(item.appointmentAt), "dd.MM.yyyy HH:mm")}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {item.durationMinutes} мин
                  </div>
                </td>
                <td className="px-3 py-3">
                  <button
                    className="text-left font-medium hover:underline"
                    onClick={() => navigate(`/clients/${item.clientId}`)}
                  >
                    {item.clientName}
                  </button>
                  <div className="text-xs text-muted-foreground">
                    {showConfirmationIndicators && (
                      <span className="mr-1 inline-flex text-[10px]">
                        <ConfirmationIndicator status={item.confirmationStatus} />
                      </span>
                    )}
                    {item.petName}{" "}
                    {item.clientPhone && (
                      <span className="whitespace-nowrap">· {item.clientPhone}</span>
                    )}
                  </div>
                </td>
                <td className="hidden max-w-56 px-3 py-3 md:table-cell">
                  <div className="truncate">{item.reason}</div>
                </td>
                <td className="hidden px-3 py-3 md:table-cell">{item.doctorName}</td>
                <td className="hidden px-3 py-3 lg:table-cell">
                  {item.branchName}
                  <div className="text-xs text-muted-foreground">
                    {item.room || "Без кабинета"}
                  </div>
                </td>
                <td className="px-3 py-3">
                  <StatusSelect
                    appointment={item}
                    changeStatus={changeStatus}
                  />
                </td>
                <td className="hidden px-3 py-3 sm:table-cell">
                  <QuickActions
                    appointment={item}
                    navigate={navigate}
                    openEdit={openEdit}
                    openRepeat={openRepeat}
                    startAppointment={startAppointment}
                    changeStatus={changeStatus}
                  />
                </td>
              </tr>
            );
            })}
            {!appointments.length && (
              <tr>
                <td
                  colSpan={7}
                  className="p-12 text-center text-muted-foreground"
                >
                  Приемы не найдены
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

interface ViewProps {
  appointments: Appointment[];
  isLoading: boolean;
  navigate: (path: string) => void;
  openEdit: (appointment: Appointment) => void;
  openRepeat: (appointment: Appointment) => void;
  startAppointment: (appointment: Appointment) => void;
  changeStatus: (appointment: Appointment, status: AppointmentStatus) => void;
  showConfirmationIndicators?: boolean;
  reasonColorOf?: (appointment: Appointment) => string | undefined;
}

function withAlpha(hex: string, alpha: number): string {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match) return hex;
  const value = parseInt(match[1], 16);
  const r = (value >> 16) & 255;
  const g = (value >> 8) & 255;
  const b = value & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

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

function AppointmentCard({
  appointment,
  navigate,
  openEdit,
  openRepeat,
  startAppointment,
  changeStatus,
  showConfirmationIndicators,
  reasonColor,
}: { appointment: Appointment } & Omit<
  ViewProps,
  "appointments" | "isLoading"
> & { reasonColor?: string }) {
  return (
    <div
      className={cn(
        "rounded-lg border p-3 shadow-sm",
        reasonColor ? "" : "bg-white",
      )}
      style={
        reasonColor
          ? {
              backgroundColor: withAlpha(reasonColor, 0.14),
              borderLeft: `3px solid ${reasonColor}`,
            }
          : undefined
      }
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold">
          {format(new Date(appointment.appointmentAt), "dd MMM, HH:mm", {
            locale: ru,
          })}
        </span>
        <span className="text-xs text-muted-foreground">
          {appointment.durationMinutes} мин
        </span>
      </div>
      <button
        onClick={() => navigate(`/clients/${appointment.clientId}`)}
        className="mt-2 block text-left text-sm font-semibold hover:underline"
      >
        {showConfirmationIndicators && (
          <span className="mr-1 inline-flex text-xs">
            <ConfirmationIndicator status={appointment.confirmationStatus} />
          </span>
        )}
        {appointment.petName} · {appointment.clientName}
      </button>
      <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
        {appointment.reason}
      </p>
      <div className="mt-2 text-xs">
        {appointment.doctorName}
        <br />
        {appointment.branchName}
        {appointment.room ? ` · ${appointment.room}` : ""}
      </div>
      <div className="mt-3">
        <StatusSelect appointment={appointment} changeStatus={changeStatus} />
      </div>
      <div className="mt-2">
        <QuickActions
          appointment={appointment}
          navigate={navigate}
          openEdit={openEdit}
          openRepeat={openRepeat}
          startAppointment={startAppointment}
          changeStatus={changeStatus}
        />
      </div>
    </div>
  );
}

function QuickActions({
  appointment,
  navigate,
  openEdit,
  openRepeat,
  startAppointment,
  changeStatus,
}: {
  appointment: Appointment;
  navigate: (path: string) => void;
  openEdit: (appointment: Appointment) => void;
  openRepeat: (appointment: Appointment) => void;
  startAppointment: (appointment: Appointment) => void;
  changeStatus: (appointment: Appointment, status: AppointmentStatus) => void;
}) {
  const { user } = useAuth();
  return (
    <div className="flex items-center gap-1.5">
      {!["cancelled", "no_show", "completed"].includes(appointment.status) && (
        <Button
          size="sm"
          className={cn(
            "h-7 px-2.5 text-xs text-white",
            appointment.status === "in_progress"
              ? "bg-[#0F766E] hover:bg-[#0D625B]"
              : "bg-[#111318] hover:bg-[#232732]",
          )}
          onClick={() => startAppointment(appointment)}
        >
          <CirclePlay className="size-3.5" />
          {appointment.status === "in_progress" ? "Открыть" : "Начать"}
        </Button>
      )}
      {appointment.status === "completed" &&
        appointment.doctorId &&
        user?.permissions.includes("appointments.create") && (
          <Button
            variant="outline"
            size="sm"
            className="h-7 px-2.5 text-xs"
            onClick={() => openRepeat(appointment)}
          >
            <Copy className="size-3.5" />
            Повторить
          </Button>
        )}
      {(appointment.status === "cancelled" || appointment.status === "no_show") &&
        user?.permissions.includes("appointments.update") && (
          <Button
            variant="outline"
            size="sm"
            className="h-7 px-2.5 text-xs"
            onClick={() => changeStatus(appointment, "planned")}
          >
            <RotateCcw className="size-3.5" />
            Восстановить
          </Button>
        )}
      <details className="relative">
        <summary className="flex h-7 w-7 cursor-pointer list-none items-center justify-center rounded-md border border-[#E4E7EC] bg-white text-xs font-semibold text-[#525866] hover:bg-[#F6F7F8]">
          ...
        </summary>
        <div className="absolute right-0 z-20 mt-1 w-44 rounded-lg border border-[#E4E7EC] bg-white p-1 shadow-md">
          <button
            type="button"
            className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-[#111318] hover:bg-[#F6F7F8]"
            onClick={() => openEdit(appointment)}
          >
            <Pencil className="size-3.5 text-[#868C98]" />
            Открыть карточку
          </button>
          <button
            type="button"
            className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-[#111318] hover:bg-[#F6F7F8]"
            onClick={() => navigate(`/clients/${appointment.clientId}`)}
          >
            <ExternalLink className="size-3.5 text-[#868C98]" />
            Карточка клиента
          </button>
          {!terminalStatuses.has(appointment.status) &&
            user?.permissions.includes("appointments.update") && (
              <button
                type="button"
                className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-[#B42318] hover:bg-[#FEF3F2]"
                onClick={() => changeStatus(appointment, "cancelled")}
              >
                <Trash2 className="size-3.5" />
                Отменить запись
              </button>
            )}
        </div>
      </details>
    </div>
  );
}

function StatusSelect({
  appointment,
  changeStatus,
}: {
  appointment: Appointment;
  changeStatus: (appointment: Appointment, status: AppointmentStatus) => void;
}) {
  return (
    <Select
      value={appointment.status}
      onValueChange={(value) =>
        value && changeStatus(appointment, value as AppointmentStatus)
      }
    >
      <SelectTrigger size="sm" className="w-full min-w-32">
        <SelectValue>{statusMeta(appointment.status).label}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {statuses.map((status) => (
          <SelectItem key={status.value} value={status.value}>
            {status.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function FilterSelect({
  value,
  onValueChange,
  placeholder,
  items,
  className = "w-36 shrink-0",
}: {
  value: string;
  onValueChange: (value: string) => void;
  placeholder: string;
  items: Array<{ value: string; label: string }>;
  className?: string;
}) {
  return (
    <Select value={value} onValueChange={(next) => next && onValueChange(next)}>
      <SelectTrigger className={className}>
        <SelectValue>
          {items.find((item) => item.value === value)?.label || placeholder}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">{placeholder}</SelectItem>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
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
          {items.find((item) => item.value === value)?.label ||
            value ||
            placeholder}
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
  triggerStyle,
}: {
  value: number | null;
  onValueChange: (value: number | null) => void;
  placeholder: string;
  items: Array<{ id: number; label: string }>;
  triggerClassName?: string;
  triggerStyle?: React.CSSProperties;
}) {
  return (
    <Select
      value={value ? String(value) : ""}
      onValueChange={(next) => onValueChange(next ? Number(next) : null)}
    >
      <SelectTrigger className={cn("w-full", triggerClassName)} style={triggerStyle}>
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
function Loading() {
  return (
    <div className="flex min-h-64 items-center justify-center gap-2 text-sm text-muted-foreground">
      <Loader2 className="animate-spin" />
      Загружаем приемы...
    </div>
  );
}
