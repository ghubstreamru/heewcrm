import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  ArrowUpRight,
  CalendarPlus,
  Check,
  CheckCircle2,
  Clock3,
  Phone,
  Search,
  UserPlus,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/auth-context";
import { useAutoRefreshOnFocus } from "@/lib/use-auto-refresh";
import { formatClinicDateTime } from "@/lib/clinic-time";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

type ReceptionCase = {
  id: string;
  source: string;
  status: string;
  priority: number;
  branchId: number | null;
  branchName: string;
  contactName: string;
  phone: string;
  petName: string;
  clientId: number | null;
  petId: number | null;
  reason: string;
  complaint: string;
  outcome: string;
  closureReason: string;
  assignedMembershipId: number | null;
  assignedName: string;
  assignedDoctorId: number | null;
  doctorName: string;
  appointmentId: number | null;
  nextActionAt: string | null;
  createdAt: string;
  version: number;
  ageMinutes: number;
  slaBreached: boolean;
};

type ReceptionCaseEvent = {
  id: number;
  eventType: string;
  fromStatus: string;
  toStatus: string;
  payload: Record<string, unknown>;
  createdAt: string;
  actorName: string | null;
};

type TodayVisit = {
  id: number;
  branchId?: number | null;
  branchName: string;
  clientId?: number | null;
  clientName: string;
  clientPhone?: string;
  petId?: number | null;
  petName: string;
  petType?: string;
  petBreed?: string;
  doctorId?: number | null;
  doctorName: string;
  appointmentAt: string;
  durationMinutes?: number;
  room?: string;
  notes?: string;
  channel?: string;
  status: string;
  confirmationStatus: string;
  reason: string;
};

type Options = {
  branches: Array<{ id: number; name: string }>;
  staff: Array<{ id: number; name: string; role: string }>;
  doctors: Array<{ id: number; name: string }>;
};

type Metrics = {
  periodDays: number;
  live: {
    total: number;
    new: number;
    waitingRoom: number;
    unassigned: number;
    callbacks: number;
    overdue: number;
    oldestMinutes: number;
  };
  funnel: {
    created: number;
    identified: number;
    scheduled: number;
    arrived: number;
    started: number;
    completed: number;
  };
  timing: Record<
    "claim" | "resolution" | "waitingRoom" | "assignment",
    { median: number; p90: number; coverage: number }
  >;
  sources: Array<{ source: string; count: number; coverage: string }>;
  outcomes: Array<{ outcome: string; count: number }>;
  branches: Array<{ branch: string; count: number }>;
  staff: Array<{ name: string; total: number; active: number; closed: number; overdue: number }>;
  segments: Record<
    "sources" | "branches" | "outcomes",
    Array<{
      label: string;
      count: number;
      claimMedian: number;
      claimP90: number;
      resolutionMedian: number;
      resolutionP90: number;
    }>
  >;
  daily: Array<{ date: string; count: number }>;
  heatmap: Array<{ weekday: string; hour: number; count: number }>;
  quality: {
    missingPhone: number;
    unlinked: number;
    duplicateRisks: number;
    reopened: number;
    transfers: number;
    completenessPercent: number;
  };
  unmetDemand: number;
};

type ClientCandidate = { id: number; fullName: string; phone: string };
type PetCandidate = { id: number; alias: string; type: string; clientId: number };

type StreamScope =
  | "all"
  | "attention"
  | "visits"
  | "waiting"
  | "cases"
  | "callbacks"
  | "archive";

type SelectedItem =
  | { kind: "visit"; id: number }
  | { kind: "case"; id: string }
  | null;

const HEADING_FONT = {
  fontFamily: "var(--font-heading), 'Onest Variable', 'Inter Variable', sans-serif",
};

const ruPluralRules = new Intl.PluralRules("ru-RU");
function pluralRu(count: number, one: string, few: string, many: string) {
  const form = ruPluralRules.select(Math.abs(count));
  if (form === "one") return `${count} ${one}`;
  if (form === "few") return `${count} ${few}`;
  return `${count} ${many}`;
}

function cleanDoctorName(name: string | null | undefined) {
  return String(name || "")
    .replace(/^Д-р\s+/i, "")
    .replace(/\s*\([^)]*\)\s*$/g, "")
    .trim();
}

const sourceLabels: Record<string, string> = new Proxy(
  {
    phone_manual: "Звонок",
    walk_in: "У стойки",
    mango: "Телефония",
    online: "Онлайн-заявка",
    internal: "Внутреннее",
  },
  { get: (labels, key: string) => labels[key as keyof typeof labels] || "Не указан" },
);

const channelLabels: Record<string, string> = {
  phone: "Телефон",
  site: "Сайт",
  walk_in: "У стойки",
  portal: "Личный кабинет",
  messenger: "Мессенджер",
  reception: "Регистратура",
  internal: "Внутренняя запись",
};

const statusLabels: Record<string, string> = new Proxy(
  {
    new: "Новое",
    in_progress: "В работе",
    needs_clarification: "Нужно уточнить",
    unassigned: "Без врача",
    waiting_room: "У стойки",
    callback: "Перезвонить",
    scheduled: "Записан",
    closed: "Закрыто",
    cancelled: "Отменено",
  },
  { get: (labels, key: string) => labels[key as keyof typeof labels] || "Не определён" },
);

const weekdayLabels: Record<string, string> = {
  Mon: "Пн",
  Tue: "Вт",
  Wed: "Ср",
  Thu: "Чт",
  Fri: "Пт",
  Sat: "Сб",
  Sun: "Вс",
};

const CLOSURE_OUTCOMES = [
  { code: "handled", label: "Консультация оказана" },
  { code: "scheduled", label: "Клиент записан на приём" },
  { code: "no_slot", label: "Нет свободных слотов" },
  { code: "no_doctor", label: "Нет нужного врача" },
  { code: "declined", label: "Отказ клиента" },
  { code: "wrong_number", label: "Ошиблись номером" },
] as const;

const CALLBACK_PRESETS = [
  { label: "Через 15 мин", getIso: () => new Date(Date.now() + 15 * 60 * 1000).toISOString() },
  { label: "Через 1 час", getIso: () => new Date(Date.now() + 60 * 60 * 1000).toISOString() },
  { label: "Через 3 часа", getIso: () => new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString() },
  {
    label: "Завтра в 10:00",
    getIso: () => {
      const d = new Date();
      d.setDate(d.getDate() + 1);
      d.setHours(10, 0, 0, 0);
      return d.toISOString();
    },
  },
] as const;

function presentReceptionOutcome(value: string) {
  const map: Record<string, string> = {
    open: "Открытые",
    handled: "Консультация оказана",
    scheduled: "Записан на приём",
    no_slot: "Нет свободных слотов",
    no_doctor: "Нет нужного врача",
    declined: "Отказ клиента",
    wrong_number: "Ошиблись номером",
    closed: "Закрыто",
    cancelled: "Отменено",
  };
  if (map[value]) return map[value];
  return /^[a-z][a-z0-9_]*$/.test(value) ? "Другой результат" : value;
}

function presentEventLabel(event: ReceptionCaseEvent) {
  switch (event.eventType) {
    case "case.created":
      return "Обращение зарегистрировано";
    case "case.claimed":
      return "Взято в работу";
    case "client.arrived":
      return "Клиент отмечен у стойки";
    case "identity.linked":
      return "Привязана карточка клиента и питомца";
    case "doctor.assigned":
      return "Назначен врач";
    case "case.transferred":
      return "Передано другому сотруднику";
    case "appointment.linked":
      return "Связано с приёмом";
    case "case.status_changed":
      return `Статус: ${statusLabels[event.fromStatus] || "—"} → ${statusLabels[event.toStatus] || "—"}`;
    default:
      return "Обращение обновлено";
  }
}

function presentReceptionMetrics(metrics: Metrics | null) {
  if (!metrics) return null;
  return {
    ...metrics,
    outcomes: metrics.outcomes.map((item) => ({
      ...item,
      outcome: presentReceptionOutcome(item.outcome),
    })),
    segments: {
      ...metrics.segments,
      outcomes: metrics.segments.outcomes.map((item) => ({
        ...item,
        label: presentReceptionOutcome(item.label),
      })),
    },
  };
}

function formatAge(minutes: number) {
  if (minutes < 1) return "только что";
  if (minutes < 60) return `${minutes} мин`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} ч ${minutes % 60} мин`;
  return `${Math.floor(minutes / 1440)} д`;
}

function formatTimeHHMM(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
}

function visitStatusMeta(visit: TodayVisit) {
  if (visit.status === "completed") {
    return { dot: "bg-[#0F766E]", text: "Завершён", tone: "text-[#0F766E]" };
  }
  if (visit.status === "in_progress") {
    return { dot: "bg-[#0F766E]", text: "На приёме", tone: "text-[#0F766E]" };
  }
  if (visit.status === "arrived") {
    return { dot: "bg-[#0F766E]", text: "В клинике", tone: "text-[#111318]" };
  }
  if (visit.confirmationStatus === "confirmed") {
    return { dot: "bg-[#0F766E]", text: "Подтверждён", tone: "text-[#525866]" };
  }
  return { dot: "bg-[#98A2B3]", text: "Ждёт подтверждения", tone: "text-[#525866]" };
}

function caseStatusMeta(item: ReceptionCase) {
  if (item.slaBreached) {
    return { dot: "bg-[#B42318]", text: statusLabels[item.status], tone: "text-[#B42318]" };
  }
  if (item.status === "waiting_room" || item.status === "scheduled" || item.status === "closed") {
    return { dot: "bg-[#0F766E]", text: statusLabels[item.status], tone: "text-[#0F766E]" };
  }
  if (item.status === "cancelled") {
    return { dot: "bg-[#B42318]", text: statusLabels[item.status], tone: "text-[#B42318]" };
  }
  return { dot: "bg-[#98A2B3]", text: statusLabels[item.status], tone: "text-[#525866]" };
}

async function api<T>(url: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", ...options });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.message || body.error || "Не удалось выполнить запрос");
  return body as T;
}

const emptyForm = (defaultBranchId = "") => ({
  source: "phone_manual",
  branchId: defaultBranchId,
  contactName: "",
  phone: "",
  petName: "",
  petType: "",
  reason: "",
  complaint: "",
  priority: "50",
  clientId: "",
  petId: "",
  createProfiles: true,
});

export function ReceptionWorkspacePage({ navigate }: { navigate: (path: string) => void }) {
  const { user } = useAuth();
  const canManage = user?.permissions.includes("reception.manage") ?? false;
  const canMetrics = user?.permissions.includes("reception.metrics") ?? false;

  const [items, setItems] = useState<ReceptionCase[]>([]);
  const [todayVisits, setTodayVisits] = useState<TodayVisit[]>([]);
  const [options, setOptions] = useState<Options>({ branches: [], staff: [], doctors: [] });
  const [metrics, setMetrics] = useState<Metrics | null>(null);

  const [view, setView] = useState<"desk" | "metrics">("desk");
  const [period, setPeriod] = useState(30);
  const [scope, setScope] = useState<StreamScope>("all");
  const [branchFilter, setBranchFilter] = useState<string>("");
  const [query, setQuery] = useState("");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [selected, setSelected] = useState<SelectedItem>(null);
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);

  // Drawer state for creating a new case / walk-in
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    if (drawerOpen || mobileInspectorOpen) {
      window.dispatchEvent(new CustomEvent("heew:close-copilot"));
    }
  }, [drawerOpen, mobileInspectorOpen]);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(emptyForm());
  const [clientLookup, setClientLookup] = useState("");
  const [clients, setClients] = useState<ClientCandidate[]>([]);
  const [pets, setPets] = useState<PetCandidate[]>([]);

  // Case events timeline cache for the selected case
  const [caseEvents, setCaseEvents] = useState<ReceptionCaseEvent[]>([]);
  const [eventsLoading, setEventsLoading] = useState(false);

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const caseQueryStatus = scope === "archive" ? "all" : "active";

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);
      const todayEnd = new Date();
      todayEnd.setHours(23, 59, 59, 999);

      const [casesBody, optionsBody, metricsBody, apptsBody] = await Promise.all([
        api<{ items: ReceptionCase[] }>(
          `/api/reception/cases?status=${encodeURIComponent(caseQueryStatus)}&limit=150`,
        ),
        api<Options>("/api/reception/options"),
        canMetrics ? api<Metrics>(`/api/reception/metrics?days=${period}`) : Promise.resolve(null),
        api<{ items: TodayVisit[] }>(
          `/api/appointments?from=${encodeURIComponent(todayStart.toISOString())}&to=${encodeURIComponent(todayEnd.toISOString())}`,
        ).catch(() => ({ items: [] })),
      ]);

      setItems(casesBody.items || []);
      setOptions(optionsBody);
      setMetrics(presentReceptionMetrics(metricsBody));
      setTodayVisits(
        (apptsBody.items || [])
          .filter((item) => !["cancelled", "no_show"].includes(item.status))
          .sort(
            (a, b) => new Date(a.appointmentAt).getTime() - new Date(b.appointmentAt).getTime(),
          ),
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось загрузить данные регистратуры");
    } finally {
      setLoading(false);
    }
  }, [canMetrics, caseQueryStatus, period]);

  useEffect(() => {
    void load();
  }, [load]);

  useAutoRefreshOnFocus(() => void load());

  // Fetch timeline events whenever a reception case is selected
  const selectedCaseId = selected?.kind === "case" ? selected.id : null;
  useEffect(() => {
    if (!selectedCaseId) {
      setCaseEvents([]);
      return;
    }
    let cancelled = false;
    setEventsLoading(true);
    void api<{ case: ReceptionCase; events: ReceptionCaseEvent[] }>(
      `/api/reception/cases/${selectedCaseId}`,
    )
      .then((body) => {
        if (!cancelled) setCaseEvents(body.events || []);
      })
      .catch(() => {
        if (!cancelled) setCaseEvents([]);
      })
      .finally(() => {
        if (!cancelled) setEventsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedCaseId]);

  // Smart client search inside creation drawer
  useEffect(() => {
    const needle = clientLookup.trim();
    if (!drawerOpen || form.clientId || needle.length < 2) {
      setClients([]);
      return;
    }
    const timeout = window.setTimeout(() => {
      void api<{ items: ClientCandidate[] }>(
        `/api/clients?query=${encodeURIComponent(needle)}&limit=6`,
      )
        .then((body) => setClients((body.items || []).slice(0, 6)))
        .catch(() => setClients([]));
    }, 220);
    return () => window.clearTimeout(timeout);
  }, [clientLookup, drawerOpen, form.clientId]);

  // Close drawer on Escape
  useEffect(() => {
    if (!drawerOpen && !mobileInspectorOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (drawerOpen) setDrawerOpen(false);
        else if (mobileInspectorOpen) setMobileInspectorOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen, mobileInspectorOpen]);

  const openDrawer = (source: "phone_manual" | "walk_in") => {
    const defaultBranch =
      branchFilter || (options.branches.length === 1 ? String(options.branches[0].id) : "");
    setForm({ ...emptyForm(defaultBranch), source });
    setClientLookup("");
    setClients([]);
    setPets([]);
    setDrawerOpen(true);
  };

  const selectClient = async (client: ClientCandidate) => {
    setForm((current) => ({
      ...current,
      clientId: String(client.id),
      contactName: client.fullName,
      phone: client.phone || current.phone,
      petId: "",
      createProfiles: false,
    }));
    setClientLookup("");
    setClients([]);
    try {
      const body = await api<{ items: PetCandidate[] }>(
        `/api/pets?search=${encodeURIComponent(client.fullName)}&limit=100`,
      );
      setPets((body.items || []).filter((pet) => pet.clientId === client.id));
    } catch {
      setPets([]);
    }
  };

  const clearSelectedClient = () => {
    setForm((current) => ({
      ...current,
      clientId: "",
      petId: "",
      contactName: "",
      phone: "",
      createProfiles: true,
    }));
    setPets([]);
  };

  const patchCase = async (item: ReceptionCase, changes: Record<string, unknown>) => {
    try {
      const body = await api<{ case: ReceptionCase }>(`/api/reception/cases/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...changes, version: item.version }),
      });
      setItems((current) =>
        current
          .map((candidate) => (candidate.id === item.id ? body.case : candidate))
          .filter(
            (candidate) =>
              caseQueryStatus !== "active" || !["closed", "cancelled"].includes(candidate.status),
          ),
      );
      toast.success("Обращение обновлено");
      void load();
      // Refresh timeline if still selected
      if (selectedCaseId === item.id) {
        void api<{ events: ReceptionCaseEvent[] }>(`/api/reception/cases/${item.id}`)
          .then((detail) => setCaseEvents(detail.events || []))
          .catch(() => {});
      }
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Не удалось обновить обращение");
    }
  };

  const confirmVisit = async (visit: TodayVisit) => {
    try {
      await api(`/api/appointments/${visit.id}/confirmation`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmationStatus: "confirmed" }),
      });
      toast.success("Визит подтверждён");
      await load();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Не удалось подтвердить визит");
    }
  };

  const markVisitArrived = async (visit: TodayVisit) => {
    try {
      await api(`/api/appointments/${visit.id}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "arrived" }),
      });
      toast.success("Пациент отмечен как прибывший");
      await load();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Не удалось обновить статус");
    }
  };

  const createCase = async () => {
    setSaving(true);
    try {
      const created = await api<{ case: ReceptionCase; duplicates: ClientCandidate[] }>(
        "/api/reception/cases",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": crypto.randomUUID(),
          },
          body: JSON.stringify({
            source: form.source,
            branchId: form.branchId || null,
            contactName: form.contactName,
            phone: form.phone,
            petName: form.petName,
            clientId: form.clientId || null,
            petId: form.petId || null,
            reason: form.reason,
            complaint: form.complaint,
            priority: Number(form.priority),
          }),
        },
      );
      let currentCase = created.case;
      if (!form.clientId && form.createProfiles && form.contactName && form.phone) {
        try {
          const clientBody = await api<{ client: { id: number } }>("/api/clients", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              fullName: form.contactName,
              phone: form.phone,
              primaryBranchId: form.branchId || null,
              source: "reception",
            }),
          });
          let petId: number | null = null;
          if (form.petName) {
            const petBody = await api<{ id: number }>(`/api/clients/${clientBody.client.id}/pets`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ alias: form.petName, type: form.petType }),
            });
            petId = petBody.id;
          }
          const linked = await api<{ case: ReceptionCase }>(
            `/api/reception/cases/${currentCase.id}`,
            {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                version: currentCase.version,
                clientId: clientBody.client.id,
                petId,
              }),
            },
          );
          currentCase = linked.case;
        } catch (caught) {
          toast.warning("Обращение сохранено, но карточки требуют проверки", {
            description: caught instanceof Error ? caught.message : undefined,
          });
        }
      } else if (form.clientId && !form.petId && form.createProfiles && form.petName) {
        try {
          const petBody = await api<{ id: number }>(`/api/clients/${form.clientId}/pets`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ alias: form.petName, type: form.petType }),
          });
          currentCase = (
            await api<{ case: ReceptionCase }>(`/api/reception/cases/${currentCase.id}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                version: currentCase.version,
                clientId: Number(form.clientId),
                petId: petBody.id,
              }),
            })
          ).case;
        } catch (caught) {
          toast.warning("Обращение сохранено, питомец требует проверки", {
            description: caught instanceof Error ? caught.message : undefined,
          });
        }
      }
      if (created.duplicates?.length && !form.clientId) {
        toast.warning("Найден возможный дубль клиента", {
          description: created.duplicates.map((item) => item.fullName).join(", "),
        });
      }
      toast.success(
        form.source === "walk_in" ? "Пациент добавлен в очередь у стойки" : "Обращение создано",
      );
      setDrawerOpen(false);
      setSelected({ kind: "case", id: currentCase.id });
      await load();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Не удалось создать обращение");
    } finally {
      setSaving(false);
    }
  };

  // Filtered datasets (unified search + branch filter across visits AND cases)
  const normalizedQuery = query.trim().toLowerCase();

  const branchFilteredVisits = useMemo(() => {
    if (!branchFilter) return todayVisits;
    const branchObj = options.branches.find((b) => String(b.id) === branchFilter);
    return todayVisits.filter(
      (v) =>
        String(v.branchId || "") === branchFilter ||
        (branchObj && v.branchName === branchObj.name),
    );
  }, [branchFilter, options.branches, todayVisits]);

  const branchFilteredCases = useMemo(() => {
    if (!branchFilter) return items;
    return items.filter((c) => String(c.branchId || "") === branchFilter);
  }, [branchFilter, items]);

  const activeCasesOnly = useMemo(
    () => branchFilteredCases.filter((c) => !["closed", "cancelled"].includes(c.status)),
    [branchFilteredCases],
  );

  // KPI counts for the unified strip
  const kpi = useMemo(() => {
    const visitsTotal = branchFilteredVisits.length;
    const visitsCompleted = branchFilteredVisits.filter((v) => v.status === "completed").length;
    const visitsUnconfirmed = branchFilteredVisits.filter(
      (v) =>
        v.confirmationStatus !== "confirmed" &&
        !["completed", "in_progress", "arrived"].includes(v.status),
    ).length;
    const waitingNow =
      branchFilteredVisits.filter((v) => v.status === "arrived").length +
      activeCasesOnly.filter((c) => c.status === "waiting_room").length;
    const casesActive = activeCasesOnly.length;
    const casesOverdue = activeCasesOnly.filter((c) => c.slaBreached).length;
    const attentionCount = casesOverdue + visitsUnconfirmed;
    return {
      visitsTotal,
      visitsCompleted,
      visitsUnconfirmed,
      waitingNow,
      casesActive,
      casesOverdue,
      attentionCount,
    };
  }, [activeCasesOnly, branchFilteredVisits]);

  // Search-filtered items for the current scope
  const matchedVisits = useMemo(() => {
    const matchesSearch = (v: TodayVisit) => {
      if (!normalizedQuery) return true;
      const haystack = [
        v.clientName,
        v.clientPhone,
        v.petName,
        v.doctorName,
        v.branchName,
        v.reason,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    };

    if (scope === "cases" || scope === "callbacks" || scope === "archive") return [];
    let list = branchFilteredVisits.filter(matchesSearch);
    if (scope === "attention") {
      list = list.filter(
        (v) =>
          v.confirmationStatus !== "confirmed" &&
          !["completed", "in_progress", "arrived"].includes(v.status),
      );
    } else if (scope === "waiting") {
      list = list.filter((v) => v.status === "arrived");
    }
    return list;
  }, [branchFilteredVisits, normalizedQuery, scope]);

  const matchedCases = useMemo(() => {
    const matchesSearch = (c: ReceptionCase) => {
      if (!normalizedQuery) return true;
      const haystack = [
        c.contactName,
        c.phone,
        c.petName,
        c.reason,
        c.complaint,
        c.doctorName,
        c.branchName,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    };

    if (scope === "visits") return [];
    let list = branchFilteredCases.filter(matchesSearch);
    if (scope === "archive") {
      list = list.filter((c) => ["closed", "cancelled"].includes(c.status));
    } else {
      list = list.filter((c) => !["closed", "cancelled"].includes(c.status));
      if (scope === "attention") list = list.filter((c) => c.slaBreached);
      else if (scope === "waiting") list = list.filter((c) => c.status === "waiting_room");
      else if (scope === "callbacks") list = list.filter((c) => c.status === "callback");
    }
    return list;
  }, [branchFilteredCases, normalizedQuery, scope]);

  // Flat ordered list for keyboard navigation (↑/↓) and auto-selection
  const flatOrder = useMemo<Array<{ kind: "visit"; id: number } | { kind: "case"; id: string }>>(
    () => [
      ...matchedCases
        .filter((c) => c.slaBreached)
        .map((c) => ({ kind: "case" as const, id: c.id })),
      ...matchedVisits.map((v) => ({ kind: "visit" as const, id: v.id })),
      ...matchedCases
        .filter((c) => !c.slaBreached)
        .map((c) => ({ kind: "case" as const, id: c.id })),
    ],
    [matchedCases, matchedVisits],
  );

  // Keep a valid selection on desktop
  useEffect(() => {
    if (!flatOrder.length) {
      setSelected(null);
      return;
    }
    const stillExists =
      selected && flatOrder.some((entry) => entry.kind === selected.kind && entry.id === selected.id);
    if (!stillExists) {
      setSelected(flatOrder[0]);
    }
  }, [flatOrder, selected]);

  // Keyboard navigation (ArrowUp / ArrowDown) in the unified inbox
  useEffect(() => {
    if (view !== "desk" || drawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        if (!flatOrder.length) return;
        event.preventDefault();
        const currentIndex = selected
          ? flatOrder.findIndex((e) => e.kind === selected.kind && e.id === selected.id)
          : -1;
        const nextIndex =
          event.key === "ArrowDown"
            ? Math.min(flatOrder.length - 1, currentIndex + 1)
            : Math.max(0, currentIndex - 1);
        setSelected(flatOrder[nextIndex]);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen, flatOrder, selected, view]);

  const selectedVisit =
    selected?.kind === "visit"
      ? todayVisits.find((v) => v.id === selected.id) || null
      : null;
  const selectedCase =
    selected?.kind === "case" ? items.find((c) => c.id === selected.id) || null : null;

  const urgentCases = useMemo(() => matchedCases.filter((c) => c.slaBreached), [matchedCases]);
  const regularCases = useMemo(() => matchedCases.filter((c) => !c.slaBreached), [matchedCases]);

  const handleSelectRow = (target: SelectedItem) => {
    setSelected(target);
    if (typeof window !== "undefined" && !window.matchMedia("(min-width: 1024px)").matches) {
      setMobileInspectorOpen(true);
    }
  };

  const scopeTabs: Array<{ id: StreamScope; label: string; count?: number }> = [
    { id: "all", label: "Все на сегодня", count: kpi.visitsTotal + kpi.casesActive },
    { id: "attention", label: "Требуют внимания", count: kpi.attentionCount },
    { id: "visits", label: "Приёмы", count: kpi.visitsTotal },
    { id: "waiting", label: "У стойки", count: kpi.waitingNow },
    { id: "cases", label: "Обращения", count: kpi.casesActive },
    {
      id: "callbacks",
      label: "Перезвоны",
      count: activeCasesOnly.filter((c) => c.status === "callback").length,
    },
    { id: "archive", label: "Закрытые" },
  ];

  return (
    <div className="w-full max-w-none pb-6 text-[#111318]">
      {/* Row 1: Single clean header */}
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1
            className="text-[21px] font-semibold leading-tight tracking-[-0.02em] text-[#111318]"
            style={HEADING_FONT}
          >
            Регистратура
          </h1>
          <div className="inline-flex items-center rounded-[8px] bg-[#ECEEF2] p-0.5">
            <button
              type="button"
              onClick={() => setView("desk")}
              className={cn(
                "h-7 rounded-[6px] px-3 text-[13px] font-medium transition-colors",
                view === "desk"
                  ? "bg-white text-[#111318] shadow-[0_1px_2px_rgba(17,19,24,0.06)]"
                  : "text-[#525866] hover:text-[#111318]",
              )}
            >
              Рабочий стол
            </button>
            {canMetrics && (
              <button
                type="button"
                onClick={() => setView("metrics")}
                className={cn(
                  "h-7 rounded-[6px] px-3 text-[13px] font-medium transition-colors",
                  view === "metrics"
                    ? "bg-white text-[#111318] shadow-[0_1px_2px_rgba(17,19,24,0.06)]"
                    : "text-[#525866] hover:text-[#111318]",
                )}
              >
                Аналитика
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {view === "desk" && options.branches.length > 1 && (
            <StyledSelect
              ariaLabel="Филиал"
              value={branchFilter}
              onChange={setBranchFilter}
              className="w-auto min-w-[152px]"
              triggerClassName="h-[34px]"
              options={[
                { value: "", label: "Все филиалы" },
                ...options.branches.map((branch) => ({
                  value: String(branch.id),
                  label: branch.name,
                })),
              ]}
            />
          )}

          {view === "metrics" && (
            <div className="inline-flex items-center rounded-[8px] bg-[#ECEEF2] p-0.5">
              {[7, 30, 90].map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => setPeriod(days)}
                  className={cn(
                    "h-7 rounded-[6px] px-2.5 text-[12px] font-medium tabular-nums transition-colors",
                    period === days
                      ? "bg-white text-[#111318] shadow-[0_1px_2px_rgba(17,19,24,0.06)]"
                      : "text-[#525866] hover:text-[#111318]",
                  )}
                >
                  {days} дн
                </button>
              ))}
            </div>
          )}

          {canManage && (
            <>
              <button
                type="button"
                onClick={() => openDrawer("walk_in")}
                className="inline-flex h-[34px] items-center gap-1.5 rounded-[8px] border border-[#E4E7EC] bg-white px-3 text-[13px] font-medium text-[#111318] transition-colors hover:bg-[#F9FAFB]"
              >
                <UserPlus className="size-3.5 text-[#525866]" />
                Пришёл без записи
              </button>
              <button
                type="button"
                onClick={() => openDrawer("phone_manual")}
                className="inline-flex h-[34px] items-center gap-1.5 rounded-[8px] bg-[#111318] px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-[#232732]"
              >
                <Phone className="size-3.5" />
                Новое обращение
              </button>
            </>
          )}
        </div>
      </header>

      {error ? (
        <div className="rounded-[10px] border border-[#FECDCA] bg-[#FEF3F2] px-6 py-8 text-center">
          <AlertTriangle className="mx-auto mb-2 size-5 text-[#B42318]" />
          <p className="text-[14px] font-medium text-[#111318]">{error}</p>
          <p className="mt-1 text-[13px] text-[#525866]">
            Проверьте подключение и повторите загрузку очереди.
          </p>
          <button
            type="button"
            onClick={() => void load()}
            className="mt-4 inline-flex h-[34px] items-center rounded-[8px] bg-[#111318] px-4 text-[13px] font-medium text-white hover:bg-[#232732]"
          >
            Повторить
          </button>
        </div>
      ) : view === "desk" ? (
        <div className="space-y-3.5">
          {/* Unified Full-Width KPI Strip (Vercel-style hairline dividers, interactive filters) */}
          <section
            aria-label="Сводка смены"
            className="grid grid-cols-2 divide-y divide-[#EEF0F3] overflow-hidden rounded-[10px] border border-[#E4E7EC] bg-white sm:grid-cols-3 lg:grid-cols-5 lg:divide-x lg:divide-y-0"
          >
            <KpiCell
              label="Приёмы сегодня"
              value={kpi.visitsTotal}
              note={
                kpi.visitsCompleted > 0
                  ? `${pluralRu(kpi.visitsCompleted, "завершён", "завершены", "завершены")}`
                  : "по расписанию"
              }
              active={scope === "visits"}
              onClick={() => setScope(scope === "visits" ? "all" : "visits")}
            />
            <KpiCell
              label="Ждут подтверждения"
              value={kpi.visitsUnconfirmed}
              note={kpi.visitsUnconfirmed > 0 ? "нужно связаться" : "все подтверждены"}
              active={scope === "attention"}
              onClick={() => setScope(scope === "attention" ? "all" : "attention")}
            />
            <KpiCell
              label="У стойки сейчас"
              value={kpi.waitingNow}
              note={kpi.waitingNow > 0 ? "ожидают в клинике" : "холл свободен"}
              accent={kpi.waitingNow > 0 ? "teal" : "neutral"}
              active={scope === "waiting"}
              onClick={() => setScope(scope === "waiting" ? "all" : "waiting")}
            />
            <KpiCell
              label="Активные обращения"
              value={kpi.casesActive}
              note={
                activeCasesOnly.filter((c) => c.status === "callback").length > 0
                  ? `${pluralRu(activeCasesOnly.filter((c) => c.status === "callback").length, "перезвон", "перезвона", "перезвонов")}`
                  : "входящие и заявки"
              }
              active={scope === "cases"}
              onClick={() => setScope(scope === "cases" ? "all" : "cases")}
            />
            <KpiCell
              label="Превышено ожидание"
              value={kpi.casesOverdue}
              note={kpi.casesOverdue > 0 ? "требуют ответа сейчас" : "в рамках нормы"}
              accent={kpi.casesOverdue > 0 ? "danger" : "neutral"}
              active={scope === "attention" && kpi.casesOverdue > 0}
              onClick={() => setScope(scope === "attention" ? "all" : "attention")}
            />
          </section>

          {/* Compact Unified Filter Bar */}
          <div className="flex flex-col gap-2.5 rounded-[10px] border border-[#E4E7EC] bg-white px-3 py-2.5 xl:flex-row xl:items-center xl:justify-between">
            <div className="relative min-w-0 flex-1 xl:max-w-[360px]">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[#868C98]" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Клиент, телефон, питомец, врач или причина..."
                className="h-8 w-full rounded-[7px] border border-[#E4E7EC] bg-[#FAFBFB] pl-8 pr-7 text-[13px] text-[#111318] placeholder:text-[#868C98] outline-none transition-colors focus:border-[#111318] focus:bg-white"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Очистить поиск"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[#868C98] hover:text-[#111318]"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {scopeTabs.map((tab) => {
                const isActive = scope === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setScope(tab.id)}
                    className={cn(
                      "inline-flex h-8 items-center gap-1.5 rounded-[7px] px-2.5 text-[12.5px] font-medium transition-colors",
                      isActive
                        ? "bg-[#111318] text-white"
                        : "text-[#525866] hover:bg-[#F3F4F6] hover:text-[#111318]",
                    )}
                  >
                    <span>{tab.label}</span>
                    {typeof tab.count === "number" && (
                      <span
                        className={cn(
                          "tabular-nums text-[11px]",
                          isActive ? "text-white/75" : "text-[#868C98]",
                        )}
                      >
                        {tab.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Master-Detail Unified Front Desk */}
          <div className="grid items-start gap-3.5 lg:grid-cols-[minmax(0,1.2fr)_minmax(360px,0.8fr)]">
            {/* Left Pane: Unified Stream */}
            <section
              aria-label="Поток регистратуры"
              className="overflow-hidden rounded-[10px] border border-[#E4E7EC] bg-white"
            >
              {loading && flatOrder.length === 0 ? (
                <div className="divide-y divide-[#EEF0F3]">
                  {Array.from({ length: 6 }, (_, idx) => (
                    <div key={idx} className="flex items-center justify-between gap-4 px-4 py-3.5">
                      <div className="flex-1 space-y-2">
                        <div className="h-3.5 w-48 animate-pulse rounded bg-[#EEF0F3]" />
                        <div className="h-3 w-72 animate-pulse rounded bg-[#F3F4F6]" />
                      </div>
                      <div className="h-5 w-20 animate-pulse rounded bg-[#EEF0F3]" />
                    </div>
                  ))}
                </div>
              ) : flatOrder.length === 0 ? (
                <div className="flex min-h-[340px] flex-col items-center justify-center px-6 py-12 text-center">
                  <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full border border-[#E4E7EC] bg-[#FAFBFB] text-[#0F766E]">
                    <CheckCircle2 className="size-5" />
                  </div>
                  <p className="text-[14px] font-semibold text-[#111318]">
                    {query
                      ? "По вашему запросу ничего не найдено"
                      : scope === "attention"
                        ? "Срочных задач сейчас нет"
                        : "В этом фильтре записей нет"}
                  </p>
                  <p className="mt-1 max-w-sm text-[13px] text-[#525866]">
                    {query
                      ? "Попробуйте изменить запрос или сбросить фильтр по филиалу."
                      : "Зарегистрируйте входящий звонок или визит без записи — они появятся здесь мгновенно."}
                  </p>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    {(query || scope !== "all" || branchFilter) && (
                      <button
                        type="button"
                        onClick={() => {
                          setQuery("");
                          setScope("all");
                          setBranchFilter("");
                        }}
                        className="inline-flex h-[34px] items-center rounded-[8px] border border-[#E4E7EC] bg-white px-3 text-[13px] font-medium text-[#111318] hover:bg-[#F9FAFB]"
                      >
                        Сбросить фильтры
                      </button>
                    )}
                    {canManage && !query && (
                      <button
                        type="button"
                        onClick={() => openDrawer("phone_manual")}
                        className="inline-flex h-[34px] items-center gap-1.5 rounded-[8px] bg-[#111318] px-3.5 text-[13px] font-medium text-white hover:bg-[#232732]"
                      >
                        <Phone className="size-3.5" />
                        Новое обращение
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div>
                  {/* Group 1: Overdue / Urgent Cases */}
                  {urgentCases.length > 0 && (
                    <div>
                      <StreamGroupHeader
                        title="Превышено время ответа"
                        count={urgentCases.length}
                        danger
                      />
                      <div className="divide-y divide-[#EEF0F3]">
                        {urgentCases.map((item) => (
                          <CaseStreamRow
                            key={item.id}
                            item={item}
                            selected={selected?.kind === "case" && selected.id === item.id}
                            onClick={() => handleSelectRow({ kind: "case", id: item.id })}
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Group 2: Today's Appointments */}
                  {matchedVisits.length > 0 && (
                    <div>
                      <StreamGroupHeader
                        title="Приёмы сегодня"
                        count={matchedVisits.length}
                        actionLabel="Всё расписание"
                        onAction={() => navigate("/appointments")}
                      />
                      <div className="divide-y divide-[#EEF0F3]">
                        {matchedVisits.map((visit) => (
                          <VisitStreamRow
                            key={visit.id}
                            visit={visit}
                            canManage={canManage}
                            selected={selected?.kind === "visit" && selected.id === visit.id}
                            onClick={() => handleSelectRow({ kind: "visit", id: visit.id })}
                            onConfirm={() => void confirmVisit(visit)}
                            onArrive={() => void markVisitArrived(visit)}
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Group 3: Incoming & Walk-in Cases */}
                  {regularCases.length > 0 && (
                    <div>
                      <StreamGroupHeader
                        title={
                          scope === "archive"
                            ? "Закрытые и отменённые обращения"
                            : "Обращения и живая очередь"
                        }
                        count={regularCases.length}
                      />
                      <div className="divide-y divide-[#EEF0F3]">
                        {regularCases.map((item) => (
                          <CaseStreamRow
                            key={item.id}
                            item={item}
                            selected={selected?.kind === "case" && selected.id === item.id}
                            onClick={() => handleSelectRow({ kind: "case", id: item.id })}
                          />
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* Right Pane: Sticky Context Inspector (Desktop) */}
            <aside className="hidden lg:block">
              <div className="sticky top-4 overflow-hidden rounded-[10px] border border-[#E4E7EC] bg-white">
                {selectedVisit ? (
                  <VisitInspector
                    visit={selectedVisit}
                    canManage={canManage}
                    onConfirm={() => void confirmVisit(selectedVisit)}
                    onArrive={() => void markVisitArrived(selectedVisit)}
                    navigate={navigate}
                  />
                ) : selectedCase ? (
                  <CaseInspector
                    item={selectedCase}
                    events={caseEvents}
                    eventsLoading={eventsLoading}
                    options={options}
                    canManage={canManage}
                    onPatch={patchCase}
                    navigate={navigate}
                  />
                ) : (
                  <div className="flex min-h-[340px] flex-col items-center justify-center px-6 text-center">
                    <p className="text-[13px] font-medium text-[#525866]">
                      Выберите приём или обращение слева
                    </p>
                    <p className="mt-1 text-[12px] text-[#868C98]">
                      Используйте клавиши ↑ и ↓ для быстрой навигации по списку
                    </p>
                  </div>
                )}
              </div>
            </aside>
          </div>
        </div>
      ) : (
        metrics && (
          <MetricsView metrics={metrics} />
        )
      )}

      {/* Mobile Inspector Drawer */}
      {mobileInspectorOpen &&
        (selectedVisit || selectedCase) &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="fixed inset-0 z-50 flex h-dvh w-screen justify-end bg-[#111318]/25 lg:hidden">
            <div
              className="flex h-dvh max-h-dvh w-full max-w-[440px] flex-col border-l border-[#E4E7EC] bg-white"
              role="dialog"
              aria-modal="true"
            >
              <div className="flex shrink-0 items-center justify-between border-b border-[#EEF0F3] px-4 py-3">
                <span className="text-[13px] font-semibold text-[#111318]">
                  {selectedVisit ? "Детали приёма" : "Детали обращения"}
                </span>
                <button
                  type="button"
                  onClick={() => setMobileInspectorOpen(false)}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-[#525866] hover:bg-[#F3F4F6]"
                >
                  <X className="size-4" />
                </button>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto">
                {selectedVisit ? (
                  <VisitInspector
                    visit={selectedVisit}
                    canManage={canManage}
                    onConfirm={() => void confirmVisit(selectedVisit)}
                    onArrive={() => void markVisitArrived(selectedVisit)}
                    navigate={navigate}
                  />
                ) : (
                  selectedCase && (
                    <CaseInspector
                      item={selectedCase}
                      events={caseEvents}
                      eventsLoading={eventsLoading}
                      options={options}
                      canManage={canManage}
                      onPatch={patchCase}
                      navigate={navigate}
                    />
                  )
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* Right Slide-Over Drawer: New Case / Walk-in */}
      {drawerOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex h-dvh w-screen justify-end bg-[#111318]/20"
            onClick={(event) => {
              if (event.target === event.currentTarget) setDrawerOpen(false);
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="reception-drawer-title"
              className="flex h-dvh max-h-dvh w-full max-w-[460px] flex-col border-l border-[#E4E7EC] bg-white shadow-[-8px_0_24px_rgba(17,19,24,0.08)]"
            >
              <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[#EEF0F3] px-5 py-4">
                <div>
                  <h2
                    id="reception-drawer-title"
                    className="text-[16px] font-semibold tracking-[-0.015em] text-[#111318]"
                    style={HEADING_FONT}
                  >
                    {form.source === "walk_in" ? "Пришёл без записи" : "Новое обращение"}
                  </h2>
                  <p className="mt-0.5 text-[12.5px] text-[#525866]">
                    Зафиксируйте контакт и причину — запись появится в потоке сразу.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label="Закрыть панель"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-[#525866] hover:bg-[#F3F4F6] hover:text-[#111318]"
                >
                  <X className="size-4" />
                </button>
              </div>

              <div className="min-h-0 flex-1 divide-y divide-[#EEF0F3] overflow-y-auto px-5">
                {/* Section 1: Source & Branch */}
                <div className="grid grid-cols-2 gap-3 py-4">
                  <div>
                    <Label className="mb-1.5 block text-[12px] font-medium text-[#525866]">
                      Источник
                    </Label>
                    <StyledSelect
                      ariaLabel="Источник"
                      value={form.source}
                      onChange={(value) => setForm({ ...form, source: value })}
                      options={[
                        { value: "phone_manual", label: "Звонок" },
                        { value: "walk_in", label: "У стойки" },
                        { value: "online", label: "Онлайн-заявка" },
                        { value: "internal", label: "Внутреннее" },
                      ]}
                    />
                  </div>
                  <div>
                    <Label className="mb-1.5 block text-[12px] font-medium text-[#525866]">
                      {form.source === "walk_in" ? "Филиал *" : "Филиал"}
                    </Label>
                    <StyledSelect
                      ariaLabel="Филиал"
                      value={form.branchId}
                      onChange={(value) => setForm({ ...form, branchId: value })}
                      options={[
                        { value: "", label: "Не выбран" },
                        ...options.branches.map((branch) => ({
                          value: String(branch.id),
                          label: branch.name,
                        })),
                      ]}
                    />
                  </div>
                </div>

                {/* Section 2: Client & Pet (Single smart search OR new contact) */}
                <div className="space-y-3 py-4">
                  {form.clientId ? (
                    <div className="flex items-center justify-between gap-2 rounded-[8px] border border-[#E4E7EC] bg-[#FAFBFB] px-3 py-2">
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-medium text-[#111318]">
                          {form.contactName}
                        </p>
                        <p className="text-[12px] tabular-nums text-[#525866]">
                          {form.phone || "Телефон не указан"}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={clearSelectedClient}
                        className="shrink-0 text-[12px] font-medium text-[#525866] hover:text-[#111318]"
                      >
                        Сменить
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="relative">
                        <Label className="mb-1.5 block text-[12px] font-medium text-[#525866]">
                          Найти клиента в базе
                        </Label>
                        <div className="relative">
                          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[#868C98]" />
                          <Input
                            value={clientLookup}
                            onChange={(event) => setClientLookup(event.target.value)}
                            placeholder="Начните вводить ФИО или номер телефона"
                            className="h-9 border-[#E4E7EC] bg-[#FAFBFB] pl-8 text-[13px] focus:bg-white"
                          />
                        </div>
                        {clients.length > 0 && (
                          <div className="absolute z-20 mt-1 w-full overflow-hidden rounded-[8px] border border-[#E4E7EC] bg-white py-1 shadow-[0_8px_24px_rgba(17,19,24,0.08)]">
                            {clients.map((client) => (
                              <button
                                key={client.id}
                                type="button"
                                onClick={() => void selectClient(client)}
                                className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[13px] hover:bg-[#F9FAFB]"
                              >
                                <span className="truncate font-medium text-[#111318]">
                                  {client.fullName}
                                </span>
                                <span className="shrink-0 tabular-nums text-[12px] text-[#525866]">
                                  {client.phone}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <Label className="mb-1.5 block text-[12px] font-medium text-[#525866]">
                            Имя клиента
                          </Label>
                          <Input
                            value={form.contactName}
                            onChange={(event) =>
                              setForm({ ...form, contactName: event.target.value })
                            }
                            placeholder="Иван Петров"
                            className="h-9 border-[#E4E7EC] text-[13px]"
                          />
                        </div>
                        <div>
                          <Label className="mb-1.5 block text-[12px] font-medium text-[#525866]">
                            Телефон
                          </Label>
                          <Input
                            value={form.phone}
                            onChange={(event) => setForm({ ...form, phone: event.target.value })}
                            placeholder="+7 (999) 000-00-00"
                            className="h-9 border-[#E4E7EC] text-[13px] tabular-nums"
                          />
                        </div>
                      </div>
                    </>
                  )}

                  {pets.length > 0 && (
                    <div>
                      <Label className="mb-1.5 block text-[12px] font-medium text-[#525866]">
                        Питомец клиента
                      </Label>
                      <StyledSelect
                        ariaLabel="Питомец клиента"
                        value={form.petId}
                        onChange={(value) => {
                          const pet = pets.find((item) => String(item.id) === value);
                          setForm({
                            ...form,
                            petId: value,
                            petName: pet?.alias || "",
                            createProfiles: !value,
                          });
                        }}
                        options={[
                          { value: "", label: "Новый или не указан" },
                          ...pets.map((pet) => ({
                            value: String(pet.id),
                            label: `${pet.alias}${pet.type ? ` · ${pet.type}` : ""}`,
                          })),
                        ]}
                      />
                    </div>
                  )}

                  {!form.petId && (
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <Label className="mb-1.5 block text-[12px] font-medium text-[#525866]">
                          Кличка питомца
                        </Label>
                        <Input
                          value={form.petName}
                          onChange={(event) => setForm({ ...form, petName: event.target.value })}
                          placeholder="Барсик"
                          className="h-9 border-[#E4E7EC] text-[13px]"
                        />
                      </div>
                      <div>
                        <Label className="mb-1.5 block text-[12px] font-medium text-[#525866]">
                          Вид
                        </Label>
                        <StyledSelect
                          ariaLabel="Вид питомца"
                          value={form.petType}
                          onChange={(value) => setForm({ ...form, petType: value })}
                          options={[
                            { value: "", label: "Не указан" },
                            { value: "Кошка", label: "Кошка" },
                            { value: "Собака", label: "Собака" },
                            { value: "Другое", label: "Другое" },
                          ]}
                        />
                      </div>
                    </div>
                  )}

                  {!form.petId && (
                    <label className="flex cursor-pointer items-center gap-2 pt-0.5 text-[12.5px] text-[#525866]">
                      <input
                        type="checkbox"
                        checked={form.createProfiles}
                        onChange={(event) =>
                          setForm({ ...form, createProfiles: event.target.checked })
                        }
                        className="size-3.5 rounded border-[#D0D5DD] accent-[#111318]"
                      />
                      {form.clientId
                        ? "Сохранить нового питомца в карточку клиента"
                        : "Создать карточки клиента и питомца в базе"}
                    </label>
                  )}
                </div>

                {/* Section 3: Reason, Notes, Priority */}
                <div className="space-y-3 py-4">
                  <div>
                    <Label className="mb-1.5 block text-[12px] font-medium text-[#525866]">
                      Причина обращения *
                    </Label>
                    <Input
                      value={form.reason}
                      onChange={(event) => setForm({ ...form, reason: event.target.value })}
                      placeholder="Первичный осмотр, вакцинация, консультация..."
                      className="h-9 border-[#E4E7EC] text-[13px]"
                    />
                  </div>
                  <div>
                    <Label className="mb-1.5 block text-[12px] font-medium text-[#525866]">
                      Подробности со слов владельца
                    </Label>
                    <Textarea
                      rows={3}
                      value={form.complaint}
                      onChange={(event) => setForm({ ...form, complaint: event.target.value })}
                      placeholder="Кратко опишите запрос или симптомы"
                      className="border-[#E4E7EC] text-[13px]"
                    />
                  </div>
                  <div>
                    <Label className="mb-1.5 block text-[12px] font-medium text-[#525866]">
                      Срочность
                    </Label>
                    <div className="grid grid-cols-4 gap-1 rounded-[8px] bg-[#ECEEF2] p-0.5">
                      {[
                        { value: "25", label: "Низкая" },
                        { value: "50", label: "Обычная" },
                        { value: "75", label: "Высокая" },
                        { value: "100", label: "Срочно" },
                      ].map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setForm({ ...form, priority: opt.value })}
                          className={cn(
                            "h-7 rounded-[6px] text-[12px] font-medium transition-colors",
                            form.priority === opt.value
                              ? opt.value === "100"
                                ? "bg-[#B42318] text-white"
                                : "bg-white text-[#111318] shadow-[0_1px_2px_rgba(17,19,24,0.06)]"
                              : "text-[#525866] hover:text-[#111318]",
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[#EEF0F3] bg-[#FAFBFB] px-5 py-3">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setDrawerOpen(false)}
                  className="h-[34px] border-[#E4E7EC] bg-white text-[13px] text-[#111318]"
                >
                  Отмена
                </Button>
                <button
                  type="button"
                  disabled={
                    saving ||
                    !form.reason.trim() ||
                    (form.source === "walk_in" && !form.branchId) ||
                    (!form.clientId && !form.contactName.trim() && !form.phone.trim())
                  }
                  onClick={() => void createCase()}
                  className="inline-flex h-[34px] items-center rounded-[8px] bg-[#111318] px-4 text-[13px] font-medium text-white transition-colors hover:bg-[#232732] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {saving
                    ? "Сохраняем..."
                    : form.source === "walk_in"
                      ? "Поставить в очередь"
                      : "Создать обращение"}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Subcomponents: KPI Strip, Stream Groups & Rows                             */
/* -------------------------------------------------------------------------- */

function KpiCell({
  label,
  value,
  note,
  accent = "neutral",
  active = false,
  onClick,
}: {
  label: string;
  value: number;
  note: string;
  accent?: "neutral" | "teal" | "danger";
  active?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex flex-col items-start px-4 py-3 text-left transition-colors",
        active ? "bg-[#F3F5F7]" : "hover:bg-[#FAFBFB]",
      )}
    >
      <span className="text-[12px] font-medium text-[#525866]">{label}</span>
      <span
        className={cn(
          "mt-1 text-[22px] font-semibold leading-none tracking-[-0.02em] tabular-nums",
          accent === "danger"
            ? "text-[#B42318]"
            : accent === "teal"
              ? "text-[#0F766E]"
              : "text-[#111318]",
        )}
        style={HEADING_FONT}
      >
        {value}
      </span>
      <span className="mt-1.5 text-[11.5px] text-[#868C98]">{note}</span>
    </button>
  );
}

function StreamGroupHeader({
  title,
  count,
  danger = false,
  actionLabel,
  onAction,
}: {
  title: string;
  count: number;
  danger?: boolean;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2 border-y border-[#EEF0F3] bg-[#FAFBFB] px-4 py-2 first:border-t-0">
      <div className="flex items-center gap-2">
        <span
          className={cn(
            "text-[12px] font-semibold",
            danger ? "text-[#B42318]" : "text-[#525866]",
          )}
        >
          {title}
        </span>
        <span className="text-[11.5px] tabular-nums text-[#868C98]">{count}</span>
      </div>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="inline-flex items-center gap-1 text-[12px] font-medium text-[#0F766E] hover:underline"
        >
          {actionLabel}
          <ArrowUpRight className="size-3" />
        </button>
      )}
    </div>
  );
}

function VisitStreamRow({
  visit,
  canManage,
  selected,
  onClick,
  onConfirm,
  onArrive,
}: {
  visit: TodayVisit;
  canManage: boolean;
  selected: boolean;
  onClick: () => void;
  onConfirm: () => void;
  onArrive: () => void;
}) {
  const status = visitStatusMeta(visit);
  const doctor = cleanDoctorName(visit.doctorName);
  const canConfirm =
    canManage &&
    visit.confirmationStatus !== "confirmed" &&
    !["completed", "in_progress", "arrived"].includes(visit.status);
  const canArrive = canManage && ["planned", "confirmed"].includes(visit.status);

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onClick();
        }
      }}
      className={cn(
        "flex cursor-pointer flex-wrap items-center justify-between gap-3 px-4 py-3 text-left transition-colors outline-none focus-visible:bg-[#F3F5F7]",
        selected ? "bg-[#F3F5F7]" : "hover:bg-[#FAFBFB]",
      )}
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <span className="w-11 shrink-0 pt-0.5 text-[13px] font-semibold tabular-nums text-[#111318]">
          {formatTimeHHMM(visit.appointmentAt)}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="truncate text-[13.5px] font-medium text-[#111318]">
              {visit.petName || "Питомец"}
            </span>
            <span className="truncate text-[13px] text-[#525866]">{visit.clientName}</span>
          </div>
          <p className="mt-0.5 truncate text-[12px] text-[#868C98]">
            {[doctor, visit.branchName, visit.reason].filter(Boolean).join(" · ")}
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <span className={cn("inline-flex items-center gap-1.5 text-[12px]", status.tone)}>
          <span className={cn("h-1.5 w-1.5 rounded-full", status.dot)} />
          {status.text}
        </span>

        {canConfirm && (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onConfirm();
            }}
            className="inline-flex h-7 items-center rounded-[6px] border border-[#0F766E]/35 bg-white px-2.5 text-[12px] font-medium text-[#0F766E] transition-colors hover:bg-[#E6F4F2]"
          >
            Подтвердить
          </button>
        )}
        {canArrive && (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onArrive();
            }}
            className="inline-flex h-7 items-center rounded-[6px] bg-[#111318] px-2.5 text-[12px] font-medium text-white transition-colors hover:bg-[#232732]"
          >
            Пришёл
          </button>
        )}
      </div>
    </div>
  );
}

function CaseStreamRow({
  item,
  selected,
  onClick,
}: {
  item: ReceptionCase;
  selected: boolean;
  onClick: () => void;
}) {
  const status = caseStatusMeta(item);
  const doctor = cleanDoctorName(item.doctorName);

  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex w-full items-start justify-between gap-3 px-4 py-3 text-left transition-colors outline-none focus-visible:bg-[#F3F5F7]",
        selected ? "bg-[#F3F5F7]" : "hover:bg-[#FAFBFB]",
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="truncate text-[13.5px] font-medium text-[#111318]">
            {item.contactName || item.phone || "Неизвестный клиент"}
          </span>
          {item.petName && (
            <span className="truncate text-[13px] text-[#525866]">· {item.petName}</span>
          )}
          {item.priority >= 100 && (
            <span className="text-[11px] font-semibold text-[#B42318]">Срочно</span>
          )}
        </div>
        <p className="mt-0.5 truncate text-[13px] text-[#525866]">{item.reason}</p>
        <p className="mt-0.5 truncate text-[12px] text-[#868C98]">
          {[sourceLabels[item.source], item.branchName, doctor].filter(Boolean).join(" · ")}
        </p>
      </div>

      <div className="flex shrink-0 flex-col items-end gap-1 pt-0.5">
        <span className={cn("inline-flex items-center gap-1.5 text-[12px]", status.tone)}>
          <span className={cn("h-1.5 w-1.5 rounded-full", status.dot)} />
          {status.text}
        </span>
        <span
          className={cn(
            "text-[11.5px] tabular-nums",
            item.slaBreached ? "font-medium text-[#B42318]" : "text-[#868C98]",
          )}
        >
          {formatAge(item.ageMinutes)}
        </span>
      </div>
    </button>
  );
}

/* -------------------------------------------------------------------------- */
/* Right-Hand Inspectors (Visit & Reception Case)                             */
/* -------------------------------------------------------------------------- */

function VisitInspector({
  visit,
  canManage,
  onConfirm,
  onArrive,
  navigate,
}: {
  visit: TodayVisit;
  canManage: boolean;
  onConfirm: () => void;
  onArrive: () => void;
  navigate: (path: string) => void;
}) {
  const status = visitStatusMeta(visit);
  const doctor = cleanDoctorName(visit.doctorName);
  const canConfirm =
    canManage &&
    visit.confirmationStatus !== "confirmed" &&
    !["completed", "in_progress", "arrived"].includes(visit.status);
  const canArrive = canManage && ["planned", "confirmed"].includes(visit.status);

  return (
    <div className="divide-y divide-[#EEF0F3]">
      <div className="px-5 py-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2
              className="truncate text-[16px] font-semibold tracking-[-0.015em] text-[#111318]"
              style={HEADING_FONT}
            >
              {visit.petName || "Питомец"}
            </h2>
            <p className="mt-0.5 text-[13px] text-[#525866]">{visit.clientName}</p>
          </div>
          <span className={cn("inline-flex shrink-0 items-center gap-1.5 text-[12px]", status.tone)}>
            <span className={cn("h-1.5 w-1.5 rounded-full", status.dot)} />
            {status.text}
          </span>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          {canArrive && (
            <button
              type="button"
              onClick={onArrive}
              className="inline-flex h-8 items-center gap-1.5 rounded-[7px] bg-[#111318] px-3 text-[12.5px] font-medium text-white hover:bg-[#232732]"
            >
              <Check className="size-3.5" />
              Отметить приход
            </button>
          )}
          {canConfirm && (
            <button
              type="button"
              onClick={onConfirm}
              className="inline-flex h-8 items-center rounded-[7px] border border-[#0F766E]/40 bg-white px-3 text-[12.5px] font-medium text-[#0F766E] hover:bg-[#E6F4F2]"
            >
              Подтвердить визит
            </button>
          )}
          <button
            type="button"
            onClick={() => navigate(`/appointments/${visit.id}`)}
            className="inline-flex h-8 items-center gap-1 rounded-[7px] border border-[#E4E7EC] bg-white px-3 text-[12.5px] font-medium text-[#111318] hover:bg-[#F9FAFB]"
          >
            Карточка приёма
            <ArrowUpRight className="size-3.5 text-[#868C98]" />
          </button>
        </div>
      </div>

      <dl className="divide-y divide-[#EEF0F3] px-5 text-[13px]">
        <DetailRow label="Время приёма" value={formatTimeHHMM(visit.appointmentAt)} tabular />
        <DetailRow label="Врач" value={doctor || "Не назначен"} />
        <DetailRow label="Филиал" value={visit.branchName || "Не указан"} />
        {visit.room && <DetailRow label="Кабинет" value={visit.room} />}
        {visit.clientPhone && (
          <div className="flex items-center justify-between gap-3 py-2.5">
            <dt className="text-[#868C98]">Телефон</dt>
            <dd>
              <a
                href={`tel:${visit.clientPhone}`}
                className="font-medium tabular-nums text-[#0F766E] hover:underline"
              >
                {visit.clientPhone}
              </a>
            </dd>
          </div>
        )}
        <DetailRow label="Причина" value={visit.reason || "Не указана"} />
        {visit.channel && (
          <DetailRow
            label="Канал записи"
            value={channelLabels[visit.channel] || visit.channel}
          />
        )}
      </dl>

      {visit.notes && (
        <div className="px-5 py-3.5">
          <p className="text-[12px] font-medium text-[#868C98]">Заметка к визиту</p>
          <p className="mt-1 whitespace-pre-wrap text-[13px] leading-relaxed text-[#111318]">
            {visit.notes}
          </p>
        </div>
      )}

      {(visit.clientId || visit.petId) && (
        <div className="flex flex-wrap gap-2 px-5 py-3.5">
          {visit.clientId && (
            <button
              type="button"
              onClick={() => navigate(`/clients/${visit.clientId}`)}
              className="inline-flex h-8 items-center gap-1 rounded-[7px] border border-[#E4E7EC] bg-white px-2.5 text-[12.5px] font-medium text-[#111318] hover:bg-[#F9FAFB]"
            >
              Клиент
              <ArrowUpRight className="size-3.5 text-[#868C98]" />
            </button>
          )}
          {visit.petId && (
            <button
              type="button"
              onClick={() => navigate(`/pets/${visit.petId}`)}
              className="inline-flex h-8 items-center gap-1 rounded-[7px] border border-[#E4E7EC] bg-white px-2.5 text-[12.5px] font-medium text-[#111318] hover:bg-[#F9FAFB]"
            >
              Питомец
              <ArrowUpRight className="size-3.5 text-[#868C98]" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function CaseInspector({
  item,
  events,
  eventsLoading,
  options,
  canManage,
  onPatch,
  navigate,
}: {
  item: ReceptionCase;
  events: ReceptionCaseEvent[];
  eventsLoading: boolean;
  options: Options;
  canManage: boolean;
  onPatch: (item: ReceptionCase, changes: Record<string, unknown>) => Promise<void>;
  navigate: (path: string) => void;
}) {
  const [callbackMenuOpen, setCallbackMenuOpen] = useState(false);
  const [closePanelOpen, setClosePanelOpen] = useState(false);
  const [closeOutcome, setCloseOutcome] = useState<string>("handled");
  const [closeNote, setCloseNote] = useState("");

  useEffect(() => {
    setCallbackMenuOpen(false);
    setClosePanelOpen(false);
    setCloseOutcome(item.appointmentId ? "scheduled" : "handled");
    setCloseNote("");
  }, [item.id, item.appointmentId]);

  const status = caseStatusMeta(item);
  const isTerminal = ["closed", "cancelled"].includes(item.status);
  const doctor = cleanDoctorName(item.doctorName);

  const handleCloseSubmit = async () => {
    const selectedLabel =
      CLOSURE_OUTCOMES.find((o) => o.code === closeOutcome)?.label || "Обработано регистратурой";
    await onPatch(item, {
      status: "closed",
      outcome: closeOutcome,
      closureReason: closeNote.trim() || selectedLabel,
    });
    setClosePanelOpen(false);
  };

  return (
    <div className="divide-y divide-[#EEF0F3]">
      {/* Header */}
      <div className="px-5 py-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2
              className="truncate text-[16px] font-semibold tracking-[-0.015em] text-[#111318]"
              style={HEADING_FONT}
            >
              {item.contactName || item.phone || "Обращение"}
            </h2>
            <p className="mt-0.5 text-[13px] text-[#525866]">
              {[item.petName || "Питомец не указан", sourceLabels[item.source]].join(" · ")}
            </p>
          </div>
          <span className={cn("inline-flex shrink-0 items-center gap-1.5 text-[12px]", status.tone)}>
            <span className={cn("h-1.5 w-1.5 rounded-full", status.dot)} />
            {status.text}
          </span>
        </div>

        <div
          className={cn(
            "mt-3 flex items-center gap-2 rounded-[7px] px-3 py-2 text-[12.5px] tabular-nums",
            item.slaBreached
              ? "bg-[#FEF3F2] font-medium text-[#B42318]"
              : "bg-[#FAFBFB] text-[#525866]",
          )}
        >
          {item.slaBreached ? (
            <AlertTriangle className="size-3.5 shrink-0" />
          ) : (
            <Clock3 className="size-3.5 shrink-0 text-[#868C98]" />
          )}
          <span>
            Ожидание {formatAge(item.ageMinutes)}
            {item.slaBreached ? " · Превышено время ответа" : ""}
          </span>
        </div>

        {/* Primary & Secondary Actions */}
        {canManage && !isTerminal && (
          <div className="mt-3 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              {item.status === "new" ? (
                <button
                  type="button"
                  onClick={() =>
                    void onPatch(item, { status: "in_progress", assignedMembershipId: undefined })
                  }
                  className="inline-flex h-8 items-center rounded-[7px] bg-[#111318] px-3 text-[12.5px] font-medium text-white hover:bg-[#232732]"
                >
                  Взять в работу
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => navigate("/appointments")}
                  className="inline-flex h-8 items-center gap-1.5 rounded-[7px] bg-[#111318] px-3 text-[12.5px] font-medium text-white hover:bg-[#232732]"
                >
                  <CalendarPlus className="size-3.5" />
                  Записать на приём
                </button>
              )}

              {item.status === "new" && (
                <button
                  type="button"
                  onClick={() => navigate("/appointments")}
                  className="inline-flex h-8 items-center gap-1.5 rounded-[7px] border border-[#E4E7EC] bg-white px-2.5 text-[12.5px] font-medium text-[#111318] hover:bg-[#F9FAFB]"
                >
                  <CalendarPlus className="size-3.5 text-[#525866]" />
                  Записать
                </button>
              )}

              {item.status !== "waiting_room" && item.status !== "scheduled" && (
                <button
                  type="button"
                  onClick={() => {
                    setCallbackMenuOpen((open) => !open);
                    setClosePanelOpen(false);
                  }}
                  className={cn(
                    "inline-flex h-8 items-center rounded-[7px] border px-2.5 text-[12.5px] font-medium transition-colors",
                    callbackMenuOpen
                      ? "border-[#111318] bg-[#F3F5F7] text-[#111318]"
                      : "border-[#E4E7EC] bg-white text-[#111318] hover:bg-[#F9FAFB]",
                  )}
                >
                  Перезвонить
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setClosePanelOpen((open) => !open);
                  setCallbackMenuOpen(false);
                }}
                className={cn(
                  "inline-flex h-8 items-center gap-1 rounded-[7px] border px-2.5 text-[12.5px] font-medium transition-colors",
                  closePanelOpen
                    ? "border-[#111318] bg-[#F3F5F7] text-[#111318]"
                    : "border-[#E4E7EC] bg-white text-[#525866] hover:bg-[#F9FAFB] hover:text-[#111318]",
                )}
              >
                <CheckCircle2 className="size-3.5" />
                Закрыть
              </button>
            </div>

            {callbackMenuOpen && (
              <div className="rounded-[8px] border border-[#E4E7EC] bg-[#FAFBFB] p-2.5">
                <p className="mb-2 text-[11.5px] font-medium text-[#525866]">
                  Когда перезвонить клиенту
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {CALLBACK_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        setCallbackMenuOpen(false);
                        void onPatch(item, {
                          status: "callback",
                          nextActionAt: preset.getIso(),
                        });
                      }}
                      className="h-7 rounded-[6px] border border-[#E4E7EC] bg-white px-2.5 text-[12px] font-medium text-[#111318] hover:border-[#111318]"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {closePanelOpen && (
              <div className="space-y-2 rounded-[8px] border border-[#E4E7EC] bg-[#FAFBFB] p-3">
                <p className="text-[12px] font-medium text-[#111318]">Результат обращения</p>
                <StyledSelect
                  ariaLabel="Результат обращения"
                  value={closeOutcome}
                  onChange={setCloseOutcome}
                  compact
                  options={CLOSURE_OUTCOMES.map((opt) => ({
                    value: opt.code,
                    label: opt.label,
                  }))}
                />
                <Input
                  value={closeNote}
                  onChange={(event) => setCloseNote(event.target.value)}
                  placeholder="Комментарий (необязательно)"
                  className="h-8 border-[#E4E7EC] bg-white text-[12.5px]"
                />
                <div className="flex justify-end gap-1.5 pt-0.5">
                  <button
                    type="button"
                    onClick={() => setClosePanelOpen(false)}
                    className="h-7 rounded-[6px] px-2.5 text-[12px] text-[#525866] hover:text-[#111318]"
                  >
                    Отмена
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCloseSubmit()}
                    className="h-7 rounded-[6px] bg-[#111318] px-3 text-[12px] font-medium text-white hover:bg-[#232732]"
                  >
                    Завершить
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {canManage && isTerminal && (
          <div className="mt-3">
            <button
              type="button"
              onClick={() => void onPatch(item, { status: "in_progress" })}
              className="inline-flex h-8 items-center rounded-[7px] border border-[#E4E7EC] bg-white px-3 text-[12.5px] font-medium text-[#111318] hover:bg-[#F9FAFB]"
            >
              Вернуть в работу
            </button>
          </div>
        )}
      </div>

      {/* Reason & Complaint */}
      <div className="px-5 py-3.5">
        <p className="text-[12px] font-medium text-[#868C98]">Причина обращения</p>
        <p className="mt-1 text-[13.5px] font-medium text-[#111318]">{item.reason}</p>
        {item.complaint && (
          <p className="mt-1.5 whitespace-pre-wrap text-[13px] leading-relaxed text-[#525866]">
            {item.complaint}
          </p>
        )}
      </div>

      {/* Key-value details */}
      <dl className="divide-y divide-[#EEF0F3] px-5 text-[13px]">
        {item.phone && (
          <div className="flex items-center justify-between gap-3 py-2.5">
            <dt className="text-[#868C98]">Телефон</dt>
            <dd>
              <a
                href={`tel:${item.phone}`}
                className="font-medium tabular-nums text-[#0F766E] hover:underline"
              >
                {item.phone}
              </a>
            </dd>
          </div>
        )}
        <DetailRow label="Филиал" value={item.branchName || "Не выбран"} />
        <DetailRow label="Ответственный" value={item.assignedName || "Не назначен"} />
        <div className="flex items-center justify-between gap-3 py-2">
          <dt className="text-[#868C98]">Врач</dt>
          <dd>
            {canManage && !isTerminal && options.doctors.length > 0 ? (
              <StyledSelect
                ariaLabel="Назначить врача"
                value={String(item.assignedDoctorId || "")}
                onChange={(value) => {
                  const docId = value ? Number(value) : null;
                  void onPatch(item, {
                    assignedDoctorId: docId,
                    ...(docId && item.status === "waiting_room" ? { status: "in_progress" } : {}),
                  });
                }}
                compact
                className="max-w-[190px]"
                options={[
                  { value: "", label: "Не назначен" },
                  ...options.doctors.map((d) => ({
                    value: String(d.id),
                    label: cleanDoctorName(d.name),
                  })),
                ]}
              />
            ) : (
              <span className="font-medium text-[#111318]">{doctor || "Не назначен"}</span>
            )}
          </dd>
        </div>
        {item.nextActionAt && (
          <DetailRow
            label="Следующий контакт"
            value={formatClinicDateTime(item.nextActionAt)}
            tabular
          />
        )}
        {item.closureReason && <DetailRow label="Итог" value={item.closureReason} />}
      </dl>

      {/* Entity Links */}
      {(item.clientId || item.petId || item.appointmentId) && (
        <div className="flex flex-wrap gap-2 px-5 py-3">
          {item.clientId && (
            <button
              type="button"
              onClick={() => navigate(`/clients/${item.clientId}`)}
              className="inline-flex h-7 items-center gap-1 rounded-[6px] border border-[#E4E7EC] bg-white px-2.5 text-[12px] font-medium text-[#111318] hover:bg-[#F9FAFB]"
            >
              Клиент
              <ArrowUpRight className="size-3 text-[#868C98]" />
            </button>
          )}
          {item.petId && (
            <button
              type="button"
              onClick={() => navigate(`/pets/${item.petId}`)}
              className="inline-flex h-7 items-center gap-1 rounded-[6px] border border-[#E4E7EC] bg-white px-2.5 text-[12px] font-medium text-[#111318] hover:bg-[#F9FAFB]"
            >
              Питомец
              <ArrowUpRight className="size-3 text-[#868C98]" />
            </button>
          )}
          {item.appointmentId && (
            <button
              type="button"
              onClick={() => navigate(`/appointments/${item.appointmentId}`)}
              className="inline-flex h-7 items-center gap-1 rounded-[6px] border border-[#E4E7EC] bg-white px-2.5 text-[12px] font-medium text-[#111318] hover:bg-[#F9FAFB]"
            >
              Приём
              <ArrowUpRight className="size-3 text-[#868C98]" />
            </button>
          )}
        </div>
      )}

      {/* Event Timeline */}
      <div className="px-5 py-3.5">
        <p className="mb-2.5 text-[12px] font-medium text-[#868C98]">История обращения</p>
        {eventsLoading ? (
          <div className="space-y-2">
            <div className="h-3 w-40 animate-pulse rounded bg-[#EEF0F3]" />
            <div className="h-3 w-52 animate-pulse rounded bg-[#F3F4F6]" />
          </div>
        ) : events.length === 0 ? (
          <p className="text-[12.5px] text-[#868C98]">
            Создано {formatClinicDateTime(item.createdAt)}
          </p>
        ) : (
          <ol className="space-y-2">
            {events.slice(-6).map((event) => (
              <li key={event.id} className="flex items-start justify-between gap-3 text-[12px]">
                <div className="flex min-w-0 items-start gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#D0D5DD]" />
                  <span className="text-[#111318]">
                    {presentEventLabel(event)}
                    {event.actorName && (
                      <span className="text-[#868C98]"> · {event.actorName}</span>
                    )}
                  </span>
                </div>
                <span className="shrink-0 tabular-nums text-[#868C98]">
                  {formatClinicDateTime(event.createdAt)}
                </span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}

function DetailRow({
  label,
  value,
  tabular = false,
}: {
  label: string;
  value: string;
  tabular?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-2.5">
      <dt className="shrink-0 text-[#868C98]">{label}</dt>
      <dd className={cn("text-right font-medium text-[#111318]", tabular && "tabular-nums")}>
        {value}
      </dd>
    </div>
  );
}

const EMPTY_SELECT_SENTINEL = "__empty__";

function StyledSelect({
  value,
  onChange,
  options,
  ariaLabel,
  compact = false,
  className = "",
  triggerClassName = "",
}: {
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
  ariaLabel?: string;
  compact?: boolean;
  className?: string;
  triggerClassName?: string;
}) {
  const mappedValue = value === "" ? EMPTY_SELECT_SENTINEL : value;
  const selectedLabel =
    options.find((opt) => opt.value === value)?.label ?? options[0]?.label ?? "";

  return (
    <div className={cn("w-full", className)}>
      <Select
        value={mappedValue}
        onValueChange={(next) => {
          const resolved = !next || next === EMPTY_SELECT_SENTINEL ? "" : String(next);
          onChange(resolved);
        }}
      >
        <SelectTrigger
          aria-label={ariaLabel}
          className={cn(
            "w-full rounded-[8px] border-[#E4E7EC] bg-white px-3 text-[#111318] shadow-none transition-colors hover:border-[#D0D5DD] focus-visible:border-[#111318] focus-visible:ring-0",
            compact
              ? "data-[size=default]:h-8 px-2.5 text-[12.5px]"
              : "data-[size=default]:h-9 text-[13px]",
            triggerClassName,
          )}
        >
          <span className="truncate text-left">{selectedLabel}</span>
        </SelectTrigger>
        <SelectContent className="rounded-[8px] border border-[#E4E7EC] bg-white p-1 shadow-[0_8px_24px_rgba(17,19,24,0.08)]">
          {options.map((opt) => (
            <SelectItem
              key={opt.value === "" ? EMPTY_SELECT_SENTINEL : opt.value}
              value={opt.value === "" ? EMPTY_SELECT_SENTINEL : opt.value}
              className="rounded-[6px] py-1.5 text-[13px] text-[#111318] focus:bg-[#F3F4F6] focus:text-[#111318]"
            >
              {opt.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Analytics View (Heew v3: Quiet, Hairline Panels, Zero Jargon)              */
/* -------------------------------------------------------------------------- */

function MetricsView({ metrics }: { metrics: Metrics }) {
  const funnel = Object.entries(metrics.funnel) as Array<[keyof Metrics["funnel"], number]>;
  const funnelLabels: Record<keyof Metrics["funnel"], string> = {
    created: "Зарегистрировано обращений",
    identified: "Определены клиент и питомец",
    scheduled: "Записаны на приём",
    arrived: "Прибыли в клинику",
    started: "Приём начат врачом",
    completed: "Приём завершён",
  };
  const maxHeat = Math.max(1, ...metrics.heatmap.map((item) => item.count));

  return (
    <div className="space-y-4">
      {/* Unified KPI Strip */}
      <section className="grid grid-cols-2 divide-y divide-[#EEF0F3] overflow-hidden rounded-[10px] border border-[#E4E7EC] bg-white lg:grid-cols-4 lg:divide-x lg:divide-y-0">
        <div className="px-4 py-3.5">
          <p className="text-[12px] font-medium text-[#525866]">В работе сейчас</p>
          <p
            className="mt-1 text-[22px] font-semibold tabular-nums tracking-[-0.02em] text-[#111318]"
            style={HEADING_FONT}
          >
            {metrics.live.total}
          </p>
          <p className="mt-1 text-[11.5px] text-[#868C98]">
            {pluralRu(metrics.live.new, "новое", "новых", "новых")}
          </p>
        </div>
        <div className="px-4 py-3.5">
          <p className="text-[12px] font-medium text-[#525866]">У стойки</p>
          <p
            className="mt-1 text-[22px] font-semibold tabular-nums tracking-[-0.02em] text-[#0F766E]"
            style={HEADING_FONT}
          >
            {metrics.live.waitingRoom}
          </p>
          <p className="mt-1 text-[11.5px] tabular-nums text-[#868C98]">
            макс. ожидание: {formatAge(metrics.live.oldestMinutes)}
          </p>
        </div>
        <div className="px-4 py-3.5">
          <p className="text-[12px] font-medium text-[#525866]">Превышено время ответа</p>
          <p
            className={cn(
              "mt-1 text-[22px] font-semibold tabular-nums tracking-[-0.02em]",
              metrics.live.overdue > 0 ? "text-[#B42318]" : "text-[#111318]",
            )}
            style={HEADING_FONT}
          >
            {metrics.live.overdue}
          </p>
          <p className="mt-1 text-[11.5px] text-[#868C98]">
            {pluralRu(metrics.live.unassigned, "без врача", "без врача", "без врача")}
          </p>
        </div>
        <div className="px-4 py-3.5">
          <p className="text-[12px] font-medium text-[#525866]">Неудовлетворённый спрос</p>
          <p
            className="mt-1 text-[22px] font-semibold tabular-nums tracking-[-0.02em] text-[#111318]"
            style={HEADING_FONT}
          >
            {metrics.unmetDemand}
          </p>
          <p className="mt-1 text-[11.5px] text-[#868C98]">
            {pluralRu(metrics.live.callbacks, "перезвон в очереди", "перезвона в очереди", "перезвонов в очереди")}
          </p>
        </div>
      </section>

      {!metrics.funnel.created ? (
        <div className="rounded-[10px] border border-[#E4E7EC] bg-white px-6 py-12 text-center">
          <p className="text-[14px] font-semibold text-[#111318]">
            За выбранный период ({metrics.periodDays} дн.) обращений нет
          </p>
          <p className="mx-auto mt-1 max-w-md text-[13px] text-[#525866]">
            Воронка конверсии, скорость обработки и пиковые часы появятся автоматически после
            первых зарегистрированных обращений.
          </p>
        </div>
      ) : (
        <>
          <div className="grid gap-4 xl:grid-cols-2">
            {/* Funnel */}
            <section className="overflow-hidden rounded-[10px] border border-[#E4E7EC] bg-white">
              <div className="border-b border-[#EEF0F3] px-4 py-3">
                <h2 className="text-[14px] font-semibold text-[#111318]" style={HEADING_FONT}>
                  Путь обращения
                </h2>
              </div>
              <div className="space-y-3.5 p-4">
                {funnel.map(([key, value]) => {
                  const pct = metrics.funnel.created
                    ? Math.round((value / metrics.funnel.created) * 100)
                    : 0;
                  return (
                    <div key={key}>
                      <div className="mb-1.5 flex items-baseline justify-between gap-2 text-[12.5px]">
                        <span className="text-[#111318]">{funnelLabels[key]}</span>
                        <span className="tabular-nums text-[#525866]">
                          <strong className="font-semibold text-[#111318]">{value}</strong>
                          <span className="ml-1.5 text-[#868C98]">{pct}%</span>
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-[#EEF0F3]">
                        <div
                          className="h-full rounded-full bg-[#0F766E]"
                          style={{ width: `${Math.max(value ? 3 : 0, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Speed */}
            <section className="overflow-hidden rounded-[10px] border border-[#E4E7EC] bg-white">
              <div className="border-b border-[#EEF0F3] px-4 py-3">
                <h2 className="text-[14px] font-semibold text-[#111318]" style={HEADING_FONT}>
                  Скорость обработки
                </h2>
              </div>
              <div className="divide-y divide-[#EEF0F3]">
                <TimingRow label="До взятия в работу" value={metrics.timing.claim} />
                <TimingRow label="До назначения врача" value={metrics.timing.assignment} />
                <TimingRow label="Ожидание у стойки" value={metrics.timing.waitingRoom} />
                <TimingRow label="До итогового решения" value={metrics.timing.resolution} />
              </div>
            </section>
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            {/* Sources */}
            <section className="overflow-hidden rounded-[10px] border border-[#E4E7EC] bg-white">
              <div className="border-b border-[#EEF0F3] px-4 py-3">
                <h2 className="text-[14px] font-semibold text-[#111318]" style={HEADING_FONT}>
                  Источники обращений
                </h2>
              </div>
              <div className="divide-y divide-[#EEF0F3]">
                {metrics.sources.map((item) => (
                  <div
                    key={item.source}
                    className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13px]"
                  >
                    <span className="text-[#111318]">
                      {sourceLabels[item.source] || item.source}
                    </span>
                    <span className="flex items-center gap-2 tabular-nums">
                      <span className="text-[11.5px] text-[#868C98]">
                        {item.coverage === "automatic" ? "автоматически" : "вручную в CRM"}
                      </span>
                      <strong className="font-semibold text-[#111318]">{item.count}</strong>
                    </span>
                  </div>
                ))}
              </div>
            </section>

            {/* Data Quality */}
            <section className="overflow-hidden rounded-[10px] border border-[#E4E7EC] bg-white">
              <div className="flex items-baseline justify-between border-b border-[#EEF0F3] px-4 py-3">
                <h2 className="text-[14px] font-semibold text-[#111318]" style={HEADING_FONT}>
                  Полнота заполнения
                </h2>
                <span
                  className="text-[16px] font-semibold tabular-nums text-[#0F766E]"
                  style={HEADING_FONT}
                >
                  {metrics.quality.completenessPercent}%
                </span>
              </div>
              <div className="grid grid-cols-2 divide-y divide-[#EEF0F3] sm:grid-cols-5 sm:divide-x sm:divide-y-0">
                <QualityCell value={metrics.quality.unlinked} label="Без привязки" />
                <QualityCell value={metrics.quality.duplicateRisks} label="Возможные дубли" />
                <QualityCell value={metrics.quality.missingPhone} label="Без телефона" />
                <QualityCell value={metrics.quality.reopened} label="Переоткрыты" />
                <QualityCell value={metrics.quality.transfers} label="Передачи" />
              </div>
            </section>

            <BreakdownPanel
              title="Нагрузка по филиалам"
              items={metrics.branches.map((item) => ({ label: item.branch, value: item.count }))}
            />
            <BreakdownPanel
              title="Итоги обращений"
              items={metrics.outcomes.map((item) => ({ label: item.outcome, value: item.count }))}
            />
          </div>

          {/* Staff workload */}
          {metrics.staff.length > 0 && (
            <section className="overflow-hidden rounded-[10px] border border-[#E4E7EC] bg-white">
              <div className="border-b border-[#EEF0F3] px-4 py-3">
                <h2 className="text-[14px] font-semibold text-[#111318]" style={HEADING_FONT}>
                  Распределение по сотрудникам
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-[#EEF0F3] bg-[#FAFBFB] text-[11.5px] font-medium text-[#868C98]">
                      <th className="px-4 py-2.5 font-medium">Сотрудник</th>
                      <th className="px-4 py-2.5 text-right font-medium">Всего</th>
                      <th className="px-4 py-2.5 text-right font-medium">Активных</th>
                      <th className="px-4 py-2.5 text-right font-medium">Закрыто</th>
                      <th className="px-4 py-2.5 text-right font-medium">Просрочено</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF0F3]">
                    {metrics.staff.map((member) => (
                      <tr key={member.name} className="hover:bg-[#FAFBFB]">
                        <td className="px-4 py-2.5 font-medium text-[#111318]">{member.name}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-[#111318]">
                          {member.total}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-[#525866]">
                          {member.active}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-[#0F766E]">
                          {member.closed}
                        </td>
                        <td
                          className={cn(
                            "px-4 py-2.5 text-right tabular-nums",
                            member.overdue > 0
                              ? "font-medium text-[#B42318]"
                              : "text-[#868C98]",
                          )}
                        >
                          {member.overdue}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Heatmap */}
          <section className="overflow-hidden rounded-[10px] border border-[#E4E7EC] bg-white">
            <div className="border-b border-[#EEF0F3] px-4 py-3">
              <h2 className="text-[14px] font-semibold text-[#111318]" style={HEADING_FONT}>
                Пиковые часы обращений
              </h2>
            </div>
            <div className="overflow-x-auto p-4">
              <div className="grid min-w-[680px] grid-cols-[36px_repeat(12,minmax(44px,1fr))] gap-1 text-[11px] tabular-nums">
                <div />
                {Array.from({ length: 12 }, (_, index) => (
                  <div key={index} className="text-center text-[#868C98]">
                    {String(index * 2).padStart(2, "0")}:00
                  </div>
                ))}
                {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].flatMap((day) => [
                  <div key={`${day}-label`} className="flex items-center text-[#525866]">
                    {weekdayLabels[day]}
                  </div>,
                  ...Array.from({ length: 12 }, (_, index) => {
                    const count = metrics.heatmap
                      .filter(
                        (item) =>
                          item.weekday === day &&
                          item.hour >= index * 2 &&
                          item.hour < index * 2 + 2,
                      )
                      .reduce((sum, item) => sum + item.count, 0);
                    const intensity = count ? 0.14 + (count / maxHeat) * 0.72 : 0;
                    return (
                      <div
                        key={`${day}-${index}`}
                        title={`${weekdayLabels[day]}, ${String(index * 2).padStart(2, "0")}:00–${String(index * 2 + 2).padStart(2, "0")}:00 · ${pluralRu(count, "обращение", "обращения", "обращений")}`}
                        className="flex h-7 items-center justify-center rounded-[5px] text-[11px] font-medium"
                        style={{
                          backgroundColor: count
                            ? `rgba(15, 118, 110, ${intensity})`
                            : "#F3F4F6",
                          color: intensity > 0.5 ? "#FFFFFF" : "#111318",
                        }}
                      >
                        {count || ""}
                      </div>
                    );
                  }),
                ])}
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

function TimingRow({
  label,
  value,
}: {
  label: string;
  value: { median: number; p90: number; coverage: number };
}) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3 text-[13px]">
      <div>
        <p className="font-medium text-[#111318]">{label}</p>
        <p className="text-[11.5px] tabular-nums text-[#868C98]">
          {value.coverage > 0
            ? `90% обращений до ${value.p90} мин · ${pluralRu(value.coverage, "запись", "записи", "записей")}`
            : "Недостаточно данных"}
        </p>
      </div>
      <span className="text-[16px] font-semibold tabular-nums text-[#111318]" style={HEADING_FONT}>
        {value.coverage > 0 ? `${value.median} мин` : "—"}
      </span>
    </div>
  );
}

function QualityCell({ value, label }: { value: number; label: string }) {
  return (
    <div className="px-3.5 py-3 text-center">
      <p
        className="text-[18px] font-semibold tabular-nums text-[#111318]"
        style={HEADING_FONT}
      >
        {value}
      </p>
      <p className="mt-0.5 text-[11.5px] text-[#868C98]">{label}</p>
    </div>
  );
}

function BreakdownPanel({
  title,
  items,
}: {
  title: string;
  items: Array<{ label: string; value: number }>;
}) {
  const max = Math.max(1, ...items.map((item) => item.value));
  return (
    <section className="overflow-hidden rounded-[10px] border border-[#E4E7EC] bg-white">
      <div className="border-b border-[#EEF0F3] px-4 py-3">
        <h2 className="text-[14px] font-semibold text-[#111318]" style={HEADING_FONT}>
          {title}
        </h2>
      </div>
      <div className="space-y-3 p-4">
        {items.length ? (
          items.map((item) => (
            <div key={item.label}>
              <div className="mb-1 flex items-baseline justify-between gap-2 text-[12.5px]">
                <span className="truncate text-[#111318]">{item.label}</span>
                <strong className="shrink-0 font-semibold tabular-nums text-[#111318]">
                  {item.value}
                </strong>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-[#EEF0F3]">
                <div
                  className="h-full rounded-full bg-[#0F766E]"
                  style={{ width: `${Math.max(4, (item.value / max) * 100)}%` }}
                />
              </div>
            </div>
          ))
        ) : (
          <p className="py-6 text-center text-[13px] text-[#868C98]">Нет данных</p>
        )}
      </div>
    </section>
  );
}
