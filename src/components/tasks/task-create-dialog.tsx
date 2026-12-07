import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { addDays, format, setHours, setMinutes } from "date-fns";
import {
  CheckSquare,
  Loader2,
  Phone,
  Plus,
  Search,
  UserRound,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/auth-context";
import { formatClinicDateTime } from "@/lib/clinic-time";
import { cn } from "@/lib/utils";
import { TaskSelect } from "@/components/tasks/task-select";

interface Assignee {
  id: number;
  name: string;
  role: string;
}

interface ClientOption {
  id: number;
  name: string;
  phone: string;
}

interface PetOption {
  id: number;
  name: string;
  species: string;
  clientId: number;
}

interface AppointmentOption {
  id: number;
  appointmentAt: string;
  reason: string;
  petId: number | null;
  petName: string;
  status: string;
}

export interface TaskContext {
  clientId?: number | null;
  clientName?: string;
  petId?: number | null;
  petName?: string;
  appointmentId?: number | null;
  medicalRecordId?: number | null;
}

export interface EditableTaskData {
  id: number;
  taskType: "task" | "call";
  title: string;
  description: string;
  priority: "low" | "normal" | "high" | "urgent";
  assigneeId: number;
  dueAt: string;
  clientId: number | null;
  clientName: string;
  petId: number | null;
  petName: string;
  appointmentId: number | null;
  medicalRecordId: number | null;
}

const ROLE_LABELS: Record<string, string> = {
  clinic_owner: "Владелец",
  admin: "Администратор",
  manager: "Управляющий",
  doctor: "Врач",
  assistant: "Ассистент",
  registrar: "Регистратор",
  accountant: "Бухгалтер",
  laboratory: "Лаборант",
};

const PRIORITY_OPTIONS: Array<{
  value: "low" | "normal" | "high" | "urgent";
  label: string;
  dot: string;
}> = [
  { value: "low", label: "Низкий", dot: "bg-[#98A2B3]" },
  { value: "normal", label: "Обычный", dot: "bg-[#525866]" },
  { value: "high", label: "Высокий", dot: "bg-[#0F766E]" },
  { value: "urgent", label: "Срочный", dot: "bg-[#B42318]" },
];

function cleanStaffName(name: string) {
  return String(name || "")
    .replace(/^Д-р\s+/i, "")
    .replace(/\s*\([^)]+\)\s*$/g, "")
    .trim();
}

function toDatetimeLocalValue(iso: string | Date) {
  const date = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return format(addDays(new Date(), 1), "yyyy-MM-dd'T'10:00");
  }
  return format(date, "yyyy-MM-dd'T'HH:mm");
}

function buildDuePresets() {
  const now = new Date();
  const todayEvening = setMinutes(setHours(now, 18), 0);
  const effectiveToday =
    todayEvening.getTime() > now.getTime()
      ? todayEvening
      : new Date(now.getTime() + 2 * 60 * 60 * 1000);
  const tomorrowMorning = setMinutes(setHours(addDays(now, 1), 10), 0);
  const plus3Days = setMinutes(setHours(addDays(now, 3), 10), 0);
  const plus7Days = setMinutes(setHours(addDays(now, 7), 10), 0);
  return [
    { label: "Сегодня", value: format(effectiveToday, "yyyy-MM-dd'T'HH:mm") },
    { label: "Завтра 10:00", value: format(tomorrowMorning, "yyyy-MM-dd'T'HH:mm") },
    { label: "+3 дня", value: format(plus3Days, "yyyy-MM-dd'T'HH:mm") },
    { label: "+7 дней", value: format(plus7Days, "yyyy-MM-dd'T'HH:mm") },
  ];
}

export function TaskCreateDialog({
  context = {},
  label = "Новая задача",
  variant = "outline",
  onCreated,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
  initialTask = null,
  hideTrigger = false,
}: {
  context?: TaskContext;
  label?: string;
  variant?: "outline" | "secondary" | "default";
  onCreated?: () => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  initialTask?: EditableTaskData | null;
  hideTrigger?: boolean;
}) {
  const { user } = useAuth();
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setOpen = useCallback((next: boolean) => {
    if (controlledOnOpenChange) controlledOnOpenChange(next);
    else setInternalOpen(next);
  }, [controlledOnOpenChange]);

  const isEditMode = Boolean(initialTask);
  const [loading, setLoading] = useState(false);
  const [assignees, setAssignees] = useState<Assignee[]>([]);

  const [taskType, setTaskType] = useState<"task" | "call">("task");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<"low" | "normal" | "high" | "urgent">("normal");
  const [assigneeId, setAssigneeId] = useState("");
  const [dueAt, setDueAt] = useState(() =>
    format(addDays(new Date(), 1), "yyyy-MM-dd'T'10:00"),
  );

  // Linked CRM context state
  const [selectedClientId, setSelectedClientId] = useState<number | null>(null);
  const [selectedClientName, setSelectedClientName] = useState("");
  const [selectedPetId, setSelectedPetId] = useState<number | null>(null);
  const [selectedAppointmentId, setSelectedAppointmentId] = useState<number | null>(null);
  const [selectedMedicalRecordId, setSelectedMedicalRecordId] = useState<number | null>(null);

  const [clientQuery, setClientQuery] = useState("");
  const [clientDropdownOpen, setClientDropdownOpen] = useState(false);
  const [clientOptions, setClientOptions] = useState<ClientOption[]>([]);
  const [petOptions, setPetOptions] = useState<PetOption[]>([]);
  const [appointmentOptions, setAppointmentOptions] = useState<AppointmentOption[]>([]);
  const [searchingClients, setSearchingClients] = useState(false);

  const clientPickerRef = useRef<HTMLDivElement | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);

  const canViewClients = Boolean(user?.permissions.includes("clients.view"));
  const canViewPets = Boolean(user?.permissions.includes("pets.view"));
  const canViewAppointments = Boolean(user?.permissions.includes("appointments.view"));
  const hasLockedContext = Boolean(!isEditMode && (context.clientId || context.petId || context.appointmentId || context.medicalRecordId));
  const duePresets = useMemo(() => (open ? buildDuePresets() : []), [open]);

  // Reset form when drawer opens
  useEffect(() => {
    if (!open) return;
    window.dispatchEvent(new CustomEvent("heew:close-copilot"));
    if (initialTask) {
      setTaskType(initialTask.taskType);
      setTitle(initialTask.title);
      setDescription(initialTask.description || "");
      setPriority(initialTask.priority);
      setAssigneeId(String(initialTask.assigneeId || ""));
      setDueAt(toDatetimeLocalValue(initialTask.dueAt));
      setSelectedClientId(initialTask.clientId ?? null);
      setSelectedClientName(initialTask.clientName || "");
      setSelectedPetId(initialTask.petId ?? null);
      setSelectedAppointmentId(initialTask.appointmentId ?? null);
      setSelectedMedicalRecordId(initialTask.medicalRecordId ?? null);
    } else {
      setTaskType("task");
      setTitle("");
      setDescription("");
      setPriority("normal");
      setDueAt(format(addDays(new Date(), 1), "yyyy-MM-dd'T'10:00"));
      setSelectedClientId(context.clientId ?? null);
      setSelectedClientName(context.clientName || "");
      setSelectedPetId(context.petId ?? null);
      setSelectedAppointmentId(context.appointmentId ?? null);
      setSelectedMedicalRecordId(context.medicalRecordId ?? null);
    }
    setClientQuery("");
    setClientDropdownOpen(false);
    window.setTimeout(() => titleInputRef.current?.focus(), 60);
  }, [open, initialTask, context.clientId, context.clientName, context.petId, context.appointmentId, context.medicalRecordId]);

  // Load assignees
  useEffect(() => {
    if (!open) return;
    fetch("/api/tasks/options", { credentials: "same-origin" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Ошибка загрузки сотрудников");
        setAssignees(data.assignees || []);
        if (!initialTask) {
          setAssigneeId((current) =>
            current ||
            String(
              data.assignees?.find((item: Assignee) => item.id === user?.id)?.id ||
                data.currentMembershipId ||
                data.assignees?.[0]?.id ||
                "",
            ),
          );
        }
      })
      .catch((error) => toast.error(error.message));
  }, [open, user?.id, initialTask]);

  // Search clients when drawer is open and user types or opens dropdown
  useEffect(() => {
    if (!open || !canViewClients || hasLockedContext) return;
    setSearchingClients(true);
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams();
      if (clientQuery.trim()) params.set("query", clientQuery.trim());
      fetch(`/api/tasks/context-options?${params}`, { credentials: "same-origin" })
        .then(async (res) => {
          const data = await res.json().catch(() => ({}));
          if (res.ok) setClientOptions(data.clients || []);
        })
        .finally(() => setSearchingClients(false));
    }, 150);
    return () => window.clearTimeout(timer);
  }, [open, canViewClients, hasLockedContext, clientQuery]);

  // Fetch dependent pets and appointments when client changes
  useEffect(() => {
    if (!open || !selectedClientId) {
      setPetOptions([]);
      setAppointmentOptions([]);
      return;
    }
    const params = new URLSearchParams({ clientId: String(selectedClientId) });
    fetch(`/api/tasks/context-options?${params}`, { credentials: "same-origin" })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (res.ok) {
          setPetOptions(data.pets || []);
          setAppointmentOptions(data.appointments || []);
        }
      })
      .catch(() => {});
  }, [open, selectedClientId]);

  // Close client dropdown on outside click
  useEffect(() => {
    if (!clientDropdownOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (clientPickerRef.current && !clientPickerRef.current.contains(event.target as Node)) {
        setClientDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [clientDropdownOpen]);

  // Escape key handling: close inner dropdown first, only then close drawer
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (clientDropdownOpen) {
        event.preventDefault();
        event.stopPropagation();
        setClientDropdownOpen(false);
        return;
      }
      const activeTag = document.activeElement?.tagName;
      if (activeTag === "SELECT") {
        // Let native select close itself without closing the drawer
        return;
      }
      event.preventDefault();
      setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, clientDropdownOpen, setOpen]);

  const submit = async () => {
    if (!title.trim() || !assigneeId || !dueAt) {
      toast.error("Укажите название, ответственного и срок");
      return;
    }
    if (taskType === "call" && !selectedClientId) {
      toast.error("Для звонка выберите клиента");
      return;
    }
    setLoading(true);
    try {
      const payload = {
        taskType,
        title: title.trim(),
        description: description.trim(),
        priority,
        assigneeId: Number(assigneeId),
        dueAt: new Date(dueAt).toISOString(),
        clientId: selectedClientId,
        petId: selectedPetId,
        appointmentId: selectedAppointmentId,
        medicalRecordId: selectedMedicalRecordId,
      };
      const url = isEditMode ? `/api/tasks/${initialTask!.id}` : "/api/tasks";
      const method = isEditMode ? "PUT" : "POST";
      const response = await fetch(url, {
        method,
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(
          data.error || (isEditMode ? "Не удалось обновить задачу" : "Не удалось создать задачу"),
        );
      }
      toast.success(
        isEditMode
          ? "Задача обновлена"
          : taskType === "call"
            ? "Задача на звонок создана"
            : "Задача создана",
      );
      setOpen(false);
      onCreated?.();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Ошибка сохранения задачи");
    } finally {
      setLoading(false);
    }
  };

  const requiredPermission = isEditMode ? "tasks.manage" : "tasks.create";
  if (!user?.permissions.includes(requiredPermission)) return null;

  const lockedContextLabel = [context.petName, context.clientName]
    .filter(Boolean)
    .join(" · ");

  const triggerClass =
    variant === "default"
      ? "inline-flex h-[34px] items-center gap-1.5 rounded-lg bg-[#111318] px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-[#232732]"
      : variant === "secondary"
        ? "inline-flex h-[34px] items-center gap-1.5 rounded-lg border border-[#E4E7EC] bg-[#FAFBFB] px-3 text-[13px] font-medium text-[#111318] transition-colors hover:bg-[#F2F4F7]"
        : "inline-flex h-[34px] items-center gap-1.5 rounded-lg border border-[#E4E7EC] bg-white px-3 text-[13px] font-medium text-[#111318] transition-colors hover:bg-[#F9FAFB]";

  const drawer = open
    ? createPortal(
        <div
          className="fixed inset-0 z-50 flex justify-end bg-[#111318]/30"
          role="dialog"
          aria-modal="true"
          aria-labelledby="task-drawer-title"
          onClick={(event) => {
            if (event.target === event.currentTarget) setOpen(false);
          }}
        >
          <div className="flex h-dvh max-h-dvh w-full max-w-[460px] flex-col border-l border-[#E4E7EC] bg-white">
            {/* Header */}
            <div className="flex shrink-0 items-center justify-between border-b border-[#EEF0F3] px-6 py-4">
              <div className="min-w-0">
                <h2
                  id="task-drawer-title"
                  className="text-[17px] font-semibold tracking-[-0.02em] text-[#111318]"
                  style={{ fontFamily: "var(--font-heading)" }}
                >
                  {isEditMode ? "Редактировать задачу" : "Новая задача"}
                </h2>
                {hasLockedContext && lockedContextLabel ? (
                  <p className="mt-0.5 truncate text-xs text-[#525866]">{lockedContextLabel}</p>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Закрыть панель"
                className="grid size-8 shrink-0 place-items-center rounded-lg text-[#525866] transition-colors hover:bg-[#F2F4F7] hover:text-[#111318]"
              >
                <X className="size-4" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
              {/* Type segmented control */}
              <div>
                <span className="mb-1.5 block text-xs font-medium text-[#525866]">
                  Тип действия
                </span>
                <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#ECEEF2] p-1">
                  <button
                    type="button"
                    onClick={() => setTaskType("task")}
                    className={cn(
                      "flex h-8 items-center justify-center gap-1.5 rounded-md text-[13px] font-medium transition-colors",
                      taskType === "task"
                        ? "bg-white text-[#111318]"
                        : "text-[#525866] hover:text-[#111318]",
                    )}
                  >
                    <CheckSquare className="size-3.5" />
                    Задача
                  </button>
                  <button
                    type="button"
                    onClick={() => setTaskType("call")}
                    className={cn(
                      "flex h-8 items-center justify-center gap-1.5 rounded-md text-[13px] font-medium transition-colors",
                      taskType === "call"
                        ? "bg-white text-[#111318]"
                        : "text-[#525866] hover:text-[#111318]",
                    )}
                  >
                    <Phone className="size-3.5" />
                    Перезвонить
                  </button>
                </div>
                {taskType === "call" && !selectedClientId ? (
                  <p className="mt-1.5 text-xs text-[#0F766E]">
                    Выберите клиента ниже, чтобы привязать звонок.
                  </p>
                ) : null}
              </div>

              {/* Title */}
              <div>
                <label
                  htmlFor="task-title-input"
                  className="mb-1.5 block text-xs font-medium text-[#525866]"
                >
                  Название <span className="text-[#B42318]">*</span>
                </label>
                <input
                  ref={titleInputRef}
                  id="task-title-input"
                  type="text"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                      event.preventDefault();
                      void submit();
                    }
                  }}
                  placeholder={
                    taskType === "call"
                      ? "Уточнить состояние питомца после приёма"
                      : "Что нужно сделать"
                  }
                  className="h-9 w-full rounded-lg border border-[#E4E7EC] bg-white px-3 text-sm text-[#111318] placeholder:text-[#868C98] focus:border-[#111318] focus:outline-none"
                />
              </div>

              {/* Description */}
              <div>
                <label
                  htmlFor="task-description-input"
                  className="mb-1.5 block text-xs font-medium text-[#525866]"
                >
                  Описание
                </label>
                <textarea
                  id="task-description-input"
                  rows={3}
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  placeholder="Контекст, детали и ожидаемый результат"
                  className="w-full resize-none rounded-lg border border-[#E4E7EC] bg-white px-3 py-2 text-sm text-[#111318] placeholder:text-[#868C98] focus:border-[#111318] focus:outline-none"
                />
              </div>

              {/* Priority & Assignee */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <span className="mb-1.5 block text-xs font-medium text-[#525866]">
                    Приоритет
                  </span>
                  <TaskSelect
                    ariaLabel="Приоритет"
                    value={priority}
                    onChange={(next) =>
                      setPriority(next as "low" | "normal" | "high" | "urgent")
                    }
                    options={PRIORITY_OPTIONS}
                  />
                </div>

                <div>
                  <span className="mb-1.5 block text-xs font-medium text-[#525866]">
                    Ответственный <span className="text-[#B42318]">*</span>
                  </span>
                  <TaskSelect
                    ariaLabel="Ответственный"
                    value={assigneeId}
                    onChange={setAssigneeId}
                    placeholder="Выберите сотрудника"
                    options={assignees.map((item) => ({
                      value: String(item.id),
                      label: `${cleanStaffName(item.name)}${ROLE_LABELS[item.role] ? ` · ${ROLE_LABELS[item.role]}` : ""}`,
                    }))}
                  />
                </div>
              </div>

              {/* Due date + quick presets */}
              <div>
                <label
                  htmlFor="task-due-input"
                  className="mb-1.5 block text-xs font-medium text-[#525866]"
                >
                  Срок выполнения <span className="text-[#B42318]">*</span>
                </label>
                <div className="mb-2 flex flex-wrap gap-1.5">
                  {duePresets.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => setDueAt(preset.value)}
                      className={cn(
                        "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors",
                        dueAt === preset.value
                          ? "border-[#111318] bg-[#111318] text-white"
                          : "border-[#E4E7EC] bg-[#FAFBFB] text-[#525866] hover:border-[#CFD5DF] hover:text-[#111318]",
                      )}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
                <input
                  id="task-due-input"
                  type="datetime-local"
                  value={dueAt}
                  onChange={(event) => setDueAt(event.target.value)}
                  className="h-9 w-full rounded-lg border border-[#E4E7EC] bg-white px-3 text-sm tabular-nums text-[#111318] focus:border-[#111318] focus:outline-none"
                />
              </div>

              {/* CRM Context Binding */}
              {canViewClients && !hasLockedContext ? (
                <div className="space-y-3 border-t border-[#EEF0F3] pt-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-[#525866]">
                      Привязка к клиенту, питомцу или приёму
                    </span>
                    {selectedClientId ? (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedClientId(null);
                          setSelectedClientName("");
                          setSelectedPetId(null);
                          setSelectedAppointmentId(null);
                          setClientQuery("");
                        }}
                        className="text-xs font-medium text-[#525866] hover:text-[#111318]"
                      >
                        Очистить
                      </button>
                    ) : null}
                  </div>

                  {/* Client Picker */}
                  <div ref={clientPickerRef} className="relative">
                    {selectedClientId ? (
                      <div className="flex h-9 items-center justify-between rounded-lg border border-[#E4E7EC] bg-[#FAFBFB] px-3 text-sm text-[#111318]">
                        <span className="flex min-w-0 items-center gap-2 truncate">
                          <UserRound className="size-3.5 shrink-0 text-[#525866]" />
                          <span className="truncate font-medium">
                            {selectedClientName || `Клиент №${selectedClientId}`}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedClientId(null);
                            setSelectedClientName("");
                            setSelectedPetId(null);
                            setSelectedAppointmentId(null);
                            setClientDropdownOpen(true);
                          }}
                          aria-label="Снять выбор клиента"
                          className="ml-2 text-[#868C98] hover:text-[#111318]"
                        >
                          <X className="size-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="relative">
                        <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-[#868C98]" />
                        <input
                          type="text"
                          value={clientQuery}
                          onFocus={() => setClientDropdownOpen(true)}
                          onChange={(event) => {
                            setClientQuery(event.target.value);
                            setClientDropdownOpen(true);
                          }}
                          placeholder="Найти клиента по имени или телефону"
                          className="h-9 w-full rounded-lg border border-[#E4E7EC] bg-white pl-8 pr-3 text-sm text-[#111318] placeholder:text-[#868C98] focus:border-[#111318] focus:outline-none"
                        />
                      </div>
                    )}

                    {clientDropdownOpen && !selectedClientId ? (
                      <div className="absolute left-0 right-0 top-[calc(100%+4px)] z-20 max-h-52 overflow-y-auto rounded-lg border border-[#E4E7EC] bg-white py-1 shadow-md">
                        {searchingClients ? (
                          <div className="flex items-center justify-center gap-2 py-4 text-xs text-[#868C98]">
                            <Loader2 className="size-3.5 animate-spin" />
                            Поиск клиентов...
                          </div>
                        ) : clientOptions.length === 0 ? (
                          <div className="px-3 py-3 text-xs text-[#868C98]">
                            Клиенты не найдены
                          </div>
                        ) : (
                          clientOptions.map((client) => (
                            <button
                              key={client.id}
                              type="button"
                              onClick={() => {
                                setSelectedClientId(client.id);
                                setSelectedClientName(client.name);
                                setSelectedPetId(null);
                                setSelectedAppointmentId(null);
                                setClientDropdownOpen(false);
                              }}
                              className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm transition-colors hover:bg-[#F6F7F8]"
                            >
                              <span className="truncate font-medium text-[#111318]">
                                {client.name}
                              </span>
                              {client.phone ? (
                                <span className="shrink-0 text-xs tabular-nums text-[#868C98]">
                                  {client.phone}
                                </span>
                              ) : null}
                            </button>
                          ))
                        )}
                      </div>
                    ) : null}
                  </div>

                  {/* Dependent Pet & Appointment selectors */}
                  {selectedClientId ? (
                    <div className="grid gap-3 sm:grid-cols-2">
                      {canViewPets ? (
                        <div>
                          <span className="mb-1 block text-xs text-[#525866]">
                            Питомец
                          </span>
                          <TaskSelect
                            ariaLabel="Питомец"
                            value={selectedPetId ? String(selectedPetId) : ""}
                            onChange={(next) =>
                              setSelectedPetId(next ? Number(next) : null)
                            }
                            options={[
                              { value: "", label: "Не выбран" },
                              ...petOptions.map((pet) => ({
                                value: String(pet.id),
                                label: pet.name,
                              })),
                            ]}
                          />
                        </div>
                      ) : null}

                      {canViewAppointments ? (
                        <div>
                          <span className="mb-1 block text-xs text-[#525866]">
                            Приём
                          </span>
                          <TaskSelect
                            ariaLabel="Приём"
                            value={selectedAppointmentId ? String(selectedAppointmentId) : ""}
                            onChange={(next) => {
                              const nextId = next ? Number(next) : null;
                              setSelectedAppointmentId(nextId);
                              if (nextId) {
                                const match = appointmentOptions.find((a) => a.id === nextId);
                                if (match?.petId && !selectedPetId) {
                                  setSelectedPetId(match.petId);
                                }
                              }
                            }}
                            options={[
                              { value: "", label: "Без привязки" },
                              ...appointmentOptions.map((ap) => ({
                                value: String(ap.id),
                                label: `${formatClinicDateTime(ap.appointmentAt)}${ap.petName ? ` · ${ap.petName}` : ""}`,
                              })),
                            ]}
                          />
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>

            {/* Sticky Footer */}
            <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[#EEF0F3] bg-[#FAFBFB] px-6 py-3.5">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="h-9 rounded-lg border border-[#E4E7EC] bg-white px-4 text-[13px] font-medium text-[#111318] transition-colors hover:bg-[#F2F4F7]"
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={() => void submit()}
                disabled={loading}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#111318] px-4 text-[13px] font-medium text-white transition-colors hover:bg-[#232732] disabled:opacity-50"
              >
                {loading ? <Loader2 className="size-3.5 animate-spin" /> : null}
                {isEditMode ? "Сохранить изменения" : "Создать задачу"}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )
    : null;

  return (
    <>
      {!hideTrigger ? (
        <button type="button" className={triggerClass} onClick={() => setOpen(true)}>
          <Plus className="size-4" />
          {label}
        </button>
      ) : null}
      {drawer}
    </>
  );
}
