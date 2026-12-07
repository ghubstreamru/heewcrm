import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CalendarClock,
  Check,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Phone,
  Plus,
  Search,
  Syringe,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/auth-context";
import { useAutoRefreshOnFocus } from "@/lib/use-auto-refresh";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RecordActionsMenu, type RecordAction } from "@/components/ui/record-actions-menu";
import { formatClinicDate, formatClinicDateTime } from "@/lib/clinic-time";
import { cn } from "@/lib/utils";
import {
  CancelVaccinationDialog,
  RescheduleReminderDialog,
  VaccinationDetailDrawer,
  VaccinationFormDrawer,
  VaccineCatalogDrawer,
} from "./vaccination-drawers";
import {
  VacSelect,
  VacStatusDot,
  addDaysToIsoDate,
  createEmptyVaccinationForm,
  createEmptyVaccineForm,
  daysUntilDate,
  formatSpeciesLabel,
  pluralizeRu,
  vacApi,
  vacJson,
  type VaccinationFormState,
  type VaccinationOptions,
  type VaccinationRecord,
  type VaccinationReminder,
  type VaccinationSummary,
  type VaccineCatalogItem,
  type VaccineFormState,
} from "./vaccination-shared";

type MainTab = "journal" | "reminders" | "catalog";
type JournalStatus = "all" | "active" | "due_soon" | "overdue" | "cancelled";
type ReminderStatusFilter = "planned" | "sent" | "cancelled" | "all";
type CatalogStatusFilter = "active" | "archived" | "all";

const PAGE_SIZE = 50;

function KpiCell({
  label,
  value,
  sub,
  tone = "default",
  active,
  onClick,
}: {
  label: string;
  value: number;
  sub?: string;
  tone?: "default" | "accent" | "risk";
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex flex-col items-start justify-between px-4 py-3.5 text-left transition-colors hover:bg-[#FAFBFB]",
        active && "bg-[#FAFBFB]",
      )}
    >
      <span className="text-xs font-medium text-[#525866]">{label}</span>
      <div className="mt-1.5 flex items-baseline gap-2">
        <span
          className={cn(
            "font-heading text-2xl font-semibold tracking-[-0.025em] tabular-nums",
            tone === "risk"
              ? "text-[#B42318]"
              : tone === "accent"
                ? "text-[#0F766E]"
                : "text-[#111318]",
          )}
        >
          {value}
        </span>
        {sub ? <span className="text-xs text-[#868C98]">{sub}</span> : null}
      </div>
    </button>
  );
}

export function VaccinationsPage({
  navigate,
}: {
  navigate?: (path: string) => void;
}) {
  const { user } = useAuth();
  const canManage = Boolean(user?.permissions.includes("vaccinations.manage"));

  const [mainTab, setMainTab] = useState<MainTab>("journal");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  // Data
  const [items, setItems] = useState<VaccinationRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState<VaccinationSummary>({
    total: 0,
    active: 0,
    cancelled: 0,
    overdue: 0,
    dueSoon: 0,
    plannedReminders: 0,
  });
  const [options, setOptions] = useState<VaccinationOptions>({
    vaccines: [],
    pets: [],
    doctors: [],
    warehouses: [],
    services: [],
  });
  const [reminders, setReminders] = useState<VaccinationReminder[]>([]);
  const [catalog, setCatalog] = useState<VaccineCatalogItem[]>([]);

  // Journal filters
  const [statusFilter, setStatusFilter] = useState<JournalStatus>("all");
  const [query, setQuery] = useState("");
  const [vaccineFilter, setVaccineFilter] = useState("");
  const [doctorFilter, setDoctorFilter] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [page, setPage] = useState(1);

  // Reminders & Catalog filters
  const [reminderStatus, setReminderStatus] = useState<ReminderStatusFilter>("planned");
  const [reminderQuery, setReminderQuery] = useState("");
  const [catalogStatus, setCatalogStatus] = useState<CatalogStatusFilter>("active");
  const [catalogQuery, setCatalogQuery] = useState("");

  // Drawers & dialogs
  const [detailRecord, setDetailRecord] = useState<VaccinationRecord | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<VaccinationFormState>(() => createEmptyVaccinationForm());
  const [catalogDrawerOpen, setCatalogDrawerOpen] = useState(false);
  const [vaccineForm, setVaccineForm] = useState<VaccineFormState>(() => createEmptyVaccineForm());
  const [cancelling, setCancelling] = useState<VaccinationRecord | null>(null);
  const [cancellationReason, setCancellationReason] = useState("");
  const [rescheduling, setRescheduling] = useState<VaccinationReminder | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState("");

  const loadJournal = useCallback(async () => {
    const qs = new URLSearchParams({
      status: statusFilter,
      page: String(page),
      limit: String(PAGE_SIZE),
    });
    if (query.trim()) qs.set("q", query.trim());
    if (vaccineFilter) qs.set("vaccineId", vaccineFilter);
    if (doctorFilter) qs.set("doctorId", doctorFilter);
    if (fromDate) qs.set("from", fromDate);
    if (toDate) qs.set("to", toDate);
    const res = await vacApi<{
      items: VaccinationRecord[];
      total: number;
      summary: VaccinationSummary;
    }>(`/api/vaccinations?${qs.toString()}`);
    setItems(res.items || []);
    setTotal(Number(res.total || 0));
    if (res.summary) setSummary(res.summary);
  }, [statusFilter, page, query, vaccineFilter, doctorFilter, fromDate, toDate]);

  const loadSupporting = useCallback(async () => {
    const [optRes, remRes, catRes] = await Promise.all([
      vacApi<VaccinationOptions>("/api/vaccinations/options"),
      vacApi<{ items: VaccinationReminder[] }>("/api/vaccination-reminders?limit=200"),
      vacApi<{ items: VaccineCatalogItem[] }>("/api/vaccines"),
    ]);
    setOptions(optRes);
    setReminders(remRes.items || []);
    setCatalog(catRes.items || []);
  }, []);

  const loadAll = useCallback(
    async (silent = false) => {
      try {
        if (!silent) setError("");
        await Promise.all([loadJournal(), loadSupporting()]);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Не удалось загрузить раздел «Вакцинации»");
      } finally {
        setLoading(false);
      }
    },
    [loadJournal, loadSupporting],
  );

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useAutoRefreshOnFocus(() => void loadAll(true));

  // Reset page when filters change
  useEffect(() => {
    setPage(1);
  }, [statusFilter, query, vaccineFilter, doctorFilter, fromDate, toDate]);

  const hasJournalFilters = Boolean(
    statusFilter !== "all" || query.trim() || vaccineFilter || doctorFilter || fromDate || toDate,
  );

  const resetJournalFilters = () => {
    setStatusFilter("all");
    setQuery("");
    setVaccineFilter("");
    setDoctorFilter("");
    setFromDate("");
    setToDate("");
    setPage(1);
  };

  const openCreateVaccination = (prefill?: { petId?: number; vaccineId?: number }) => {
    const defaultWh = options.warehouses[0]?.id || "";
    const selectedVaccine = prefill?.vaccineId
      ? options.vaccines.find((v) => v.id === prefill.vaccineId)
      : undefined;
    const base = createEmptyVaccinationForm(defaultWh, {
      petId: prefill?.petId || 0,
      vaccineId: prefill?.vaccineId || 0,
      scheme: selectedVaccine?.defaultScheme || "",
    });
    if (selectedVaccine?.defaultIntervalDays) {
      base.nextDueAt = addDaysToIsoDate(base.administeredAt, Number(selectedVaccine.defaultIntervalDays));
    }
    setForm(base);
    setFormOpen(true);
  };

  const handleSaveVaccination = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await vacApi(
        "/api/vaccinations",
        vacJson("POST", {
          ...form,
          administeredAt: new Date(form.administeredAt).toISOString(),
        }),
      );
      setFormOpen(false);
      setDetailRecord(null);
      await loadAll(true);
      toast.success("Вакцинация записана");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Не удалось записать вакцинацию");
    } finally {
      setSaving(false);
    }
  };

  const handleCancelVaccination = async () => {
    if (!cancelling || !cancellationReason.trim() || saving) return;
    setSaving(true);
    try {
      await vacApi(
        `/api/vaccinations/${cancelling.id}/cancel`,
        vacJson("POST", { reason: cancellationReason.trim() }),
      );
      setCancelling(null);
      setCancellationReason("");
      setDetailRecord(null);
      await loadAll(true);
      toast.success("Вакцинация отменена, материалы возвращены на склад");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Не удалось отменить вакцинацию");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveVaccine = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const payload = {
        name: vaccineForm.name.trim(),
        manufacturer: vaccineForm.manufacturer.trim(),
        species: vaccineForm.species.trim(),
        disease: vaccineForm.disease.trim(),
        defaultScheme: vaccineForm.defaultScheme.trim(),
        defaultIntervalDays: vaccineForm.defaultIntervalDays.trim()
          ? Number(vaccineForm.defaultIntervalDays)
          : null,
        serviceId: vaccineForm.serviceId || null,
      };
      if (vaccineForm.id) {
        await vacApi(`/api/vaccines/${vaccineForm.id}`, vacJson("PATCH", payload));
        toast.success("Вакцина обновлена");
      } else {
        await vacApi("/api/vaccines", vacJson("POST", payload));
        toast.success("Вакцина добавлена в справочник");
      }
      setCatalogDrawerOpen(false);
      await loadAll(true);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Не удалось сохранить вакцину");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleVaccineArchive = async (item: VaccineCatalogItem) => {
    const nextStatus = item.status === "active" ? "archived" : "active";
    try {
      await vacApi(`/api/vaccines/${item.id}`, vacJson("PATCH", { status: nextStatus }));
      await loadAll(true);
      toast.success(
        nextStatus === "archived" ? "Вакцина перенесена в архив" : "Вакцина восстановлена",
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Не удалось изменить статус вакцины");
    }
  };

  const handleSeedCatalog = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const res = await vacApi<{ message: string; created: number }>(
        "/api/vaccines/seed",
        vacJson("POST", {}),
      );
      await loadAll(true);
      toast.success(res.message || "Справочник заполнен");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Не удалось заполнить справочник");
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateReminderStatus = async (
    reminder: VaccinationReminder,
    status: "planned" | "sent" | "cancelled",
  ) => {
    try {
      await vacApi(`/api/vaccination-reminders/${reminder.id}`, vacJson("PATCH", { status }));
      await loadAll(true);
      toast.success(
        status === "sent"
          ? "Напоминание отмечено как отправленное"
          : status === "cancelled"
            ? "Напоминание отменено"
            : "Напоминание возвращено в план",
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Не удалось обновить напоминание");
    }
  };

  const handleRescheduleReminder = async () => {
    if (!rescheduling || !rescheduleDate || saving) return;
    setSaving(true);
    try {
      await vacApi(
        `/api/vaccination-reminders/${rescheduling.id}`,
        vacJson("PATCH", { remindAt: rescheduleDate, status: "planned" }),
      );
      setRescheduling(null);
      setRescheduleDate("");
      await loadAll(true);
      toast.success("Дата напоминания обновлена");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Не удалось перенести напоминание");
    } finally {
      setSaving(false);
    }
  };

  const filteredReminders = useMemo(() => {
    const q = reminderQuery.trim().toLowerCase();
    return reminders.filter((item) => {
      if (reminderStatus !== "all" && item.status !== reminderStatus) return false;
      if (!q) return true;
      return (
        item.petName.toLowerCase().includes(q) ||
        item.clientName.toLowerCase().includes(q) ||
        item.vaccineName.toLowerCase().includes(q) ||
        (item.clientPhone || "").toLowerCase().includes(q)
      );
    });
  }, [reminders, reminderStatus, reminderQuery]);

  const filteredCatalog = useMemo(() => {
    const q = catalogQuery.trim().toLowerCase();
    return catalog.filter((item) => {
      if (catalogStatus !== "all" && item.status !== catalogStatus) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        (item.manufacturer || "").toLowerCase().includes(q) ||
        (item.disease || "").toLowerCase().includes(q) ||
        formatSpeciesLabel(item.species).toLowerCase().includes(q)
      );
    });
  }, [catalog, catalogStatus, catalogQuery]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  if (loading) {
    return (
      <div className="flex min-h-72 items-center justify-center text-[#868C98]">
        <Loader2 className="size-5 animate-spin" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex min-h-48 flex-col items-center justify-center gap-3 rounded-xl border border-[#FECDCA] bg-white p-6 text-sm text-[#B42318]">
        <p>{error}</p>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void loadAll()}
          className="border-[#E4E7EC] text-[#111318]"
        >
          Повторить
        </Button>
      </div>
    );
  }

  return (
    <div className="w-full space-y-4">
      {/* Row 1: Unified v3 Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4">
          <h1 className="font-heading text-[21px] font-semibold tracking-[-0.02em] text-[#111318]">
            Вакцинации
          </h1>
          <div className="inline-flex rounded-lg bg-[#ECEEF2] p-0.5 text-xs">
            {(
              [
                ["journal", "Журнал"],
                [
                  "reminders",
                  summary.plannedReminders > 0
                    ? `Напоминания · ${summary.plannedReminders}`
                    : "Напоминания",
                ],
                ["catalog", "Справочник вакцин"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setMainTab(key)}
                className={cn(
                  "rounded-md px-3 py-1.5 font-medium transition-colors tabular-nums",
                  mainTab === key
                    ? "bg-white text-[#111318]"
                    : "text-[#525866] hover:text-[#111318]",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {canManage && mainTab === "catalog" ? (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setVaccineForm(createEmptyVaccineForm());
                setCatalogDrawerOpen(true);
              }}
              className="h-8.5 bg-[#111318] px-3.5 text-xs font-medium text-white hover:bg-[#232732]"
            >
              <Plus className="size-3.5" />
              Новая вакцина
            </Button>
          ) : canManage ? (
            <Button
              type="button"
              size="sm"
              onClick={() => openCreateVaccination()}
              className="h-8.5 bg-[#111318] px-3.5 text-xs font-medium text-white hover:bg-[#232732]"
            >
              <Plus className="size-3.5" />
              Записать вакцинацию
            </Button>
          ) : null}
        </div>
      </div>

      {/* KPI Strip (single flat bar with vertical dividers) */}
      <div className="grid grid-cols-2 divide-y divide-[#EEF0F3] overflow-hidden rounded-xl border border-[#E4E7EC] bg-white sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <KpiCell
          label="Активные записи"
          value={summary.active}
          sub={summary.cancelled > 0 ? `${summary.cancelled} отм.` : undefined}
          active={mainTab === "journal" && statusFilter === "active"}
          onClick={() => {
            setMainTab("journal");
            setStatusFilter(statusFilter === "active" ? "all" : "active");
          }}
        />
        <KpiCell
          label="Ревакцинация до 30 дн."
          value={summary.dueSoon}
          tone={summary.dueSoon > 0 ? "accent" : "default"}
          active={mainTab === "journal" && statusFilter === "due_soon"}
          onClick={() => {
            setMainTab("journal");
            setStatusFilter(statusFilter === "due_soon" ? "all" : "due_soon");
          }}
        />
        <KpiCell
          label="Просрочено"
          value={summary.overdue}
          tone={summary.overdue > 0 ? "risk" : "default"}
          active={mainTab === "journal" && statusFilter === "overdue"}
          onClick={() => {
            setMainTab("journal");
            setStatusFilter(statusFilter === "overdue" ? "all" : "overdue");
          }}
        />
        <KpiCell
          label="Напоминания в плане"
          value={summary.plannedReminders}
          active={mainTab === "reminders"}
          onClick={() => {
            setMainTab("reminders");
            setReminderStatus("planned");
          }}
        />
      </div>

      {/* TAB 1: JOURNAL */}
      {mainTab === "journal" ? (
        <div className="overflow-hidden rounded-xl border border-[#E4E7EC] bg-white">
          {/* Compact Filter Bar */}
          <div className="flex flex-wrap items-center gap-2 border-b border-[#EEF0F3] bg-[#FAFBFB] px-4 py-2.5">
            <div className="relative min-w-[180px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[#868C98]" />
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Питомец, владелец, вакцина, серия..."
                className="h-9 border-[#E4E7EC] bg-white pl-8 text-sm text-[#111318] placeholder:text-[#868C98]"
              />
            </div>

            <div className="inline-flex shrink-0 rounded-lg bg-[#ECEEF2] p-0.5 text-xs">
              {(
                [
                  ["all", "Все"],
                  ["active", "Активные"],
                  ["overdue", "Просроченные"],
                  ["cancelled", "Отменённые"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setStatusFilter(key)}
                  className={cn(
                    "whitespace-nowrap rounded-md px-2.5 py-1 font-medium transition-colors",
                    statusFilter === key
                      ? "bg-white text-[#111318]"
                      : "text-[#525866] hover:text-[#111318]",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>

            <VacSelect
              ariaLabel="Фильтр по вакцине"
              placeholder="Все вакцины"
              value={vaccineFilter}
              onChange={setVaccineFilter}
              className="w-36 shrink-0"
              options={[
                { value: "", label: "Все вакцины" },
                ...options.vaccines.map((vaccine) => ({
                  value: String(vaccine.id),
                  label: vaccine.name,
                })),
              ]}
            />

            <VacSelect
              ariaLabel="Фильтр по врачу"
              placeholder="Все врачи"
              value={doctorFilter}
              onChange={setDoctorFilter}
              className="w-36 shrink-0"
              options={[
                { value: "", label: "Все врачи" },
                ...options.doctors.map((doctor) => ({
                  value: String(doctor.id),
                  label: doctor.name,
                })),
              ]}
            />

            <div className="flex shrink-0 items-center gap-1.5">
              <label className="flex items-center gap-1 text-xs text-[#525866]">
                <span>С</span>
                <Input
                  type="date"
                  aria-label="Дата с"
                  value={fromDate}
                  onChange={(event) => setFromDate(event.target.value)}
                  className="h-9 w-[124px] border-[#E4E7EC] bg-white px-2 text-xs text-[#111318] tabular-nums"
                />
              </label>
              <label className="flex items-center gap-1 text-xs text-[#525866]">
                <span>По</span>
                <Input
                  type="date"
                  aria-label="Дата по"
                  value={toDate}
                  onChange={(event) => setToDate(event.target.value)}
                  className="h-9 w-[124px] border-[#E4E7EC] bg-white px-2 text-xs text-[#111318] tabular-nums"
                />
              </label>
            </div>

            {hasJournalFilters ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={resetJournalFilters}
                className="ml-auto h-9 px-2.5 text-xs text-[#525866] hover:bg-[#ECEEF2] hover:text-[#111318]"
              >
                <X className="size-3.5" />
                Сбросить
              </Button>
            ) : null}
          </div>

          {/* Table Header */}
          <div className="hidden border-b border-[#EEF0F3] bg-[#FAFBFB] px-4 py-2.5 text-[11px] font-medium uppercase tracking-[0.04em] text-[#868C98] md:grid md:grid-cols-[155px_minmax(0,1fr)_minmax(0,1.25fr)_190px_40px] md:items-center md:gap-3">
            <span>Дата и статус</span>
            <span>Питомец и владелец</span>
            <span>Вакцина и серия</span>
            <span>Врач и след. дата</span>
            <span className="sr-only">Действия</span>
          </div>

          {/* Table Body */}
          <div className="divide-y divide-[#EEF0F3]">
            {items.map((item) => {
              const daysLeft = item.status !== "cancelled" ? daysUntilDate(item.nextDueAt) : null;
              const isOverdue = daysLeft !== null && daysLeft < 0;
              const isDueSoon = daysLeft !== null && daysLeft >= 0 && daysLeft <= 30;
              const rowActions: RecordAction[] = [
                {
                  id: "detail",
                  label: "Открыть подробности",
                  onSelect: () => setDetailRecord(item),
                },
                ...(navigate
                  ? [
                      {
                        id: "pet",
                        label: "Карточка питомца",
                        onSelect: () => navigate(`/pets/${item.petId}`),
                      },
                    ]
                  : []),
                ...(canManage && item.status !== "cancelled"
                  ? [
                      {
                        id: "revac",
                        label: "Провести ревакцинацию",
                        onSelect: () =>
                          openCreateVaccination({
                            petId: item.petId,
                            vaccineId: item.vaccineId,
                          }),
                      },
                      {
                        id: "cancel",
                        label: "Отменить вакцинацию",
                        destructive: true,
                        onSelect: () => {
                          setCancelling(item);
                          setCancellationReason("");
                        },
                      },
                    ]
                  : []),
              ];

              return (
                <div
                  key={item.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setDetailRecord(item)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      setDetailRecord(item);
                    }
                  }}
                  className={cn(
                    "grid cursor-pointer gap-2 px-4 py-3 text-left transition-colors md:grid-cols-[155px_minmax(0,1fr)_minmax(0,1.25fr)_190px_40px] md:items-center md:gap-3",
                    isOverdue ? "bg-[#FEF3F2]/40 hover:bg-[#FEF3F2]/70" : "hover:bg-[#FAFBFB]",
                  )}
                >
                  {/* Date & status */}
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[#111318] tabular-nums">
                      {formatClinicDateTime(item.administeredAt)}
                    </div>
                    <div className="mt-1">
                      <VacStatusDot
                        tone={
                          item.status === "cancelled"
                            ? "neutral"
                            : isOverdue
                              ? "risk"
                              : "positive"
                        }
                        label={
                          item.status === "cancelled"
                            ? "Отменена"
                            : isOverdue
                              ? "Просрочена"
                              : "Активна"
                        }
                      />
                    </div>
                  </div>

                  {/* Pet & owner */}
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        navigate?.(`/pets/${item.petId}`);
                      }}
                      className="max-w-full truncate text-left text-sm font-medium text-[#111318] hover:text-[#0F766E] hover:underline"
                    >
                      {item.petName}
                    </button>
                    <div className="truncate text-xs text-[#525866]">
                      {item.clientName}
                      {item.petSpecies ? ` · ${formatSpeciesLabel(item.petSpecies)}` : ""}
                    </div>
                  </div>

                  {/* Vaccine & batch */}
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-[#111318]">
                      {item.vaccineName}
                    </div>
                    <div className="truncate text-xs text-[#868C98] tabular-nums">
                      {[
                        item.manufacturer,
                        item.batchNumber ? `серия ${item.batchNumber}` : "",
                        item.expiresAt ? `до ${formatClinicDate(item.expiresAt)}` : "",
                      ]
                        .filter(Boolean)
                        .join(" · ") || "—"}
                    </div>
                  </div>

                  {/* Doctor & next due */}
                  <div className="min-w-0">
                    <div className="truncate text-sm text-[#111318]">
                      {item.doctorName || "Врач не указан"}
                    </div>
                    {item.status !== "cancelled" && item.nextDueAt ? (
                      <div
                        className={cn(
                          "mt-0.5 truncate text-xs tabular-nums",
                          isOverdue
                            ? "font-medium text-[#B42318]"
                            : isDueSoon
                              ? "font-medium text-[#0F766E]"
                              : "text-[#868C98]",
                        )}
                      >
                        След. {formatClinicDate(item.nextDueAt)}
                      </div>
                    ) : item.status === "cancelled" && item.cancelledAt ? (
                      <div className="mt-0.5 truncate text-xs text-[#868C98] tabular-nums">
                        Отм. {formatClinicDate(item.cancelledAt)}
                      </div>
                    ) : null}
                  </div>

                  {/* Actions */}
                  <div className="flex justify-end">
                    <RecordActionsMenu
                      actions={rowActions}
                      compact
                      className="text-[#525866] hover:bg-[#ECEEF2] hover:text-[#111318]"
                    />
                  </div>
                </div>
              );
            })}

            {items.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
                <Syringe className="size-7 text-[#98A2B3]" />
                <p className="text-sm font-medium text-[#111318]">
                  {hasJournalFilters ? "Записи по фильтрам не найдены" : "Вакцинаций пока нет"}
                </p>
                <p className="max-w-sm text-xs text-[#525866]">
                  {hasJournalFilters
                    ? "Попробуйте изменить условия поиска или сбросить фильтры."
                    : "Запишите первую вакцинацию, чтобы вести журнал и автоматические напоминания о ревакцинации."}
                </p>
                {hasJournalFilters ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={resetJournalFilters}
                    className="mt-2 h-8.5 border-[#E4E7EC] text-xs text-[#111318]"
                  >
                    Сбросить фильтры
                  </Button>
                ) : canManage ? (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => openCreateVaccination()}
                    className="mt-2 h-8.5 bg-[#111318] text-xs text-white hover:bg-[#232732]"
                  >
                    <Plus className="size-3.5" />
                    Записать вакцинацию
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>

          {/* Pagination */}
          {total > PAGE_SIZE ? (
            <div className="flex items-center justify-between border-t border-[#EEF0F3] bg-[#FAFBFB] px-4 py-2.5 text-xs text-[#525866]">
              <span className="tabular-nums">
                Показано {items.length} из {pluralizeRu(total, ["записи", "записей", "записей"])}
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="h-7.5 border-[#E4E7EC] bg-white px-2 text-xs text-[#111318]"
                >
                  <ChevronLeft className="size-3.5" />
                  Назад
                </Button>
                <span className="px-2 tabular-nums">
                  {page} / {totalPages}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="h-7.5 border-[#E4E7EC] bg-white px-2 text-xs text-[#111318]"
                >
                  Вперёд
                  <ChevronRight className="size-3.5" />
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* TAB 2: REMINDERS */}
      {mainTab === "reminders" ? (
        <div className="overflow-hidden rounded-xl border border-[#E4E7EC] bg-white">
          <div className="flex flex-wrap items-center gap-2 border-b border-[#EEF0F3] bg-[#FAFBFB] px-4 py-3">
            <div className="relative min-w-[220px] flex-1 max-w-sm">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[#868C98]" />
              <Input
                value={reminderQuery}
                onChange={(event) => setReminderQuery(event.target.value)}
                placeholder="Питомец, владелец, телефон, вакцина..."
                className="h-9 border-[#E4E7EC] bg-white pl-8 text-sm text-[#111318] placeholder:text-[#868C98]"
              />
            </div>

            <div className="inline-flex rounded-lg bg-[#ECEEF2] p-0.5 text-xs">
              {(
                [
                  ["planned", "В плане"],
                  ["sent", "Отправленные"],
                  ["cancelled", "Отменённые"],
                  ["all", "Все"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setReminderStatus(key)}
                  className={cn(
                    "rounded-md px-2.5 py-1 font-medium transition-colors",
                    reminderStatus === key
                      ? "bg-white text-[#111318]"
                      : "text-[#525866] hover:text-[#111318]",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="hidden border-b border-[#EEF0F3] bg-[#FAFBFB] px-4 py-2.5 text-[11px] font-medium uppercase tracking-[0.04em] text-[#868C98] md:grid md:grid-cols-[165px_minmax(0,1fr)_minmax(0,1fr)_120px_210px] md:items-center md:gap-3">
            <span>Дата напоминания</span>
            <span>Питомец и владелец</span>
            <span>Вакцина</span>
            <span>Статус</span>
            <span className="text-right">Действия</span>
          </div>

          <div className="divide-y divide-[#EEF0F3]">
            {filteredReminders.map((rem) => {
              const daysLeft = rem.status === "planned" ? daysUntilDate(rem.remindAt) : null;
              const isOverdue = daysLeft !== null && daysLeft < 0;
              const isToday = daysLeft === 0;
              const remActions: RecordAction[] = canManage
                ? [
                    ...(rem.status !== "sent"
                      ? [
                          {
                            id: "sent",
                            label: "Отметить отправленным",
                            onSelect: () => void handleUpdateReminderStatus(rem, "sent"),
                          },
                        ]
                      : []),
                    {
                      id: "reschedule",
                      label: "Перенести дату",
                      onSelect: () => {
                        setRescheduling(rem);
                        setRescheduleDate(String(rem.remindAt).slice(0, 10));
                      },
                    },
                    ...(rem.status !== "cancelled"
                      ? [
                          {
                            id: "cancel",
                            label: "Отменить напоминание",
                            destructive: true,
                            onSelect: () => void handleUpdateReminderStatus(rem, "cancelled"),
                          },
                        ]
                      : [
                          {
                            id: "restore",
                            label: "Вернуть в план",
                            onSelect: () => void handleUpdateReminderStatus(rem, "planned"),
                          },
                        ]),
                  ]
                : [];

              return (
                <div
                  key={rem.id}
                  className={cn(
                    "grid gap-2 px-4 py-3 md:grid-cols-[165px_minmax(0,1fr)_minmax(0,1fr)_120px_210px] md:items-center md:gap-3",
                    isOverdue ? "bg-[#FEF3F2]/40" : "hover:bg-[#FAFBFB]",
                  )}
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[#111318] tabular-nums">
                      {formatClinicDate(rem.remindAt)}
                    </div>
                    {daysLeft !== null ? (
                      <div
                        className={cn(
                          "mt-0.5 text-xs tabular-nums",
                          isOverdue
                            ? "font-medium text-[#B42318]"
                            : isToday
                              ? "font-medium text-[#0F766E]"
                              : "text-[#868C98]",
                        )}
                      >
                        {isOverdue
                          ? `Просрочено на ${pluralizeRu(Math.abs(daysLeft), ["день", "дня", "дней"])}`
                          : isToday
                            ? "Сегодня"
                            : `Через ${pluralizeRu(daysLeft, ["день", "дня", "дней"])}`}
                      </div>
                    ) : null}
                  </div>

                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => navigate?.(`/pets/${rem.petId}`)}
                      className="max-w-full truncate text-left text-sm font-medium text-[#111318] hover:text-[#0F766E] hover:underline"
                    >
                      {rem.petName}
                    </button>
                    <div className="flex flex-wrap items-center gap-x-2 text-xs text-[#525866]">
                      <span className="truncate">{rem.clientName}</span>
                      {rem.clientPhone ? (
                        <span className="inline-flex items-center gap-1 text-[#868C98] tabular-nums">
                          <Phone className="size-3" />
                          {rem.clientPhone}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  <div className="min-w-0">
                    <div className="truncate text-sm text-[#111318]">{rem.vaccineName}</div>
                    {rem.nextDueAt ? (
                      <div className="text-xs text-[#868C98] tabular-nums">
                        Срок ревакцинации: {formatClinicDate(rem.nextDueAt)}
                      </div>
                    ) : null}
                  </div>

                  <div>
                    <VacStatusDot
                      tone={
                        rem.status === "sent"
                          ? "positive"
                          : rem.status === "cancelled"
                            ? "neutral"
                            : isOverdue
                              ? "risk"
                              : "neutral"
                      }
                      label={
                        rem.status === "sent"
                          ? "Отправлено"
                          : rem.status === "cancelled"
                            ? "Отменено"
                            : "В плане"
                      }
                    />
                  </div>

                  <div className="flex items-center justify-end gap-1.5">
                    {canManage && rem.status === "planned" ? (
                      <>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            openCreateVaccination({
                              petId: rem.petId,
                              vaccineId: rem.vaccineId,
                            })
                          }
                          className="h-7.5 border-[#E4E7EC] bg-white px-2.5 text-xs text-[#111318] hover:bg-[#F6F7F8]"
                        >
                          Провести
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => void handleUpdateReminderStatus(rem, "sent")}
                          title="Отметить отправленным"
                          className="h-7.5 border-[#E4E7EC] bg-white px-2 text-xs text-[#0F766E] hover:bg-[#E6F4F2]/50"
                        >
                          <Check className="size-3.5" />
                        </Button>
                      </>
                    ) : null}
                    <RecordActionsMenu
                      actions={remActions}
                      compact
                      className="text-[#525866] hover:bg-[#ECEEF2] hover:text-[#111318]"
                    />
                  </div>
                </div>
              );
            })}

            {filteredReminders.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
                <CalendarClock className="size-7 text-[#98A2B3]" />
                <p className="text-sm font-medium text-[#111318]">Напоминаний нет</p>
                <p className="max-w-sm text-xs text-[#525866]">
                  Напоминания создаются автоматически при записи вакцинации с указанной датой
                  следующей ревакцинации.
                </p>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* TAB 3: VACCINE CATALOG */}
      {mainTab === "catalog" ? (
        <div className="overflow-hidden rounded-xl border border-[#E4E7EC] bg-white">
          <div className="flex flex-wrap items-center gap-2 border-b border-[#EEF0F3] bg-[#FAFBFB] px-4 py-3">
            <div className="relative min-w-[220px] flex-1 max-w-sm">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[#868C98]" />
              <Input
                value={catalogQuery}
                onChange={(event) => setCatalogQuery(event.target.value)}
                placeholder="Поиск по названию, производителю, заболеванию..."
                className="h-9 border-[#E4E7EC] bg-white pl-8 text-sm text-[#111318] placeholder:text-[#868C98]"
              />
            </div>

            <div className="inline-flex rounded-lg bg-[#ECEEF2] p-0.5 text-xs">
              {(
                [
                  ["active", "Активные"],
                  ["archived", "Архив"],
                  ["all", "Все"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setCatalogStatus(key)}
                  className={cn(
                    "rounded-md px-2.5 py-1 font-medium transition-colors",
                    catalogStatus === key
                      ? "bg-white text-[#111318]"
                      : "text-[#525866] hover:text-[#111318]",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>

            {canManage && catalog.length === 0 ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={saving}
                onClick={() => void handleSeedCatalog()}
                className="ml-auto h-9 border-[#E4E7EC] bg-white text-xs text-[#111318]"
              >
                Заполнить базовый справочник
              </Button>
            ) : null}
          </div>

          <div className="hidden border-b border-[#EEF0F3] bg-[#FAFBFB] px-4 py-2.5 text-[11px] font-medium uppercase tracking-[0.04em] text-[#868C98] lg:grid lg:grid-cols-[minmax(0,1.2fr)_110px_minmax(0,1.3fr)_110px_minmax(0,1fr)_90px_40px] lg:items-center lg:gap-3">
            <span>Вакцина и производитель</span>
            <span>Вид</span>
            <span>Заболевания и схема</span>
            <span>Интервал</span>
            <span>Услуга (норма)</span>
            <span>Статус</span>
            <span className="sr-only">Действия</span>
          </div>

          <div className="divide-y divide-[#EEF0F3]">
            {filteredCatalog.map((item) => {
              const actions: RecordAction[] = canManage
                ? [
                    {
                      id: "edit",
                      label: "Редактировать",
                      onSelect: () => {
                        setVaccineForm(createEmptyVaccineForm(item));
                        setCatalogDrawerOpen(true);
                      },
                    },
                    {
                      id: "archive",
                      label: item.status === "active" ? "Перенести в архив" : "Восстановить",
                      destructive: item.status === "active",
                      onSelect: () => void handleToggleVaccineArchive(item),
                    },
                  ]
                : [];

              return (
                <div
                  key={item.id}
                  className="grid gap-2 px-4 py-3 hover:bg-[#FAFBFB] lg:grid-cols-[minmax(0,1.2fr)_110px_minmax(0,1.3fr)_110px_minmax(0,1fr)_90px_40px] lg:items-center lg:gap-3"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-[#111318]">{item.name}</div>
                    <div className="truncate text-xs text-[#868C98]">
                      {item.manufacturer || "Производитель не указан"}
                      {item.usageCount > 0
                        ? ` · ${pluralizeRu(item.usageCount, ["введение", "введения", "введений"])}`
                        : ""}
                    </div>
                  </div>

                  <div className="truncate text-xs font-medium text-[#525866]">
                    {formatSpeciesLabel(item.species)}
                  </div>

                  <div className="min-w-0">
                    <div className="truncate text-xs text-[#111318]">{item.disease || "—"}</div>
                    {item.defaultScheme ? (
                      <div className="truncate text-xs text-[#868C98]">{item.defaultScheme}</div>
                    ) : null}
                  </div>

                  <div className="text-xs text-[#525866] tabular-nums">
                    {item.defaultIntervalDays
                      ? pluralizeRu(item.defaultIntervalDays, ["день", "дня", "дней"])
                      : "—"}
                  </div>

                  <div className="truncate text-xs text-[#525866]">
                    {item.serviceName || "Не привязана"}
                  </div>

                  <div>
                    <VacStatusDot
                      tone={item.status === "active" ? "positive" : "neutral"}
                      label={item.status === "active" ? "Активна" : "Архив"}
                    />
                  </div>

                  <div className="flex justify-end">
                    <RecordActionsMenu
                      actions={actions}
                      compact
                      className="text-[#525866] hover:bg-[#ECEEF2] hover:text-[#111318]"
                    />
                  </div>
                </div>
              );
            })}

            {filteredCatalog.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
                <Syringe className="size-7 text-[#98A2B3]" />
                <p className="text-sm font-medium text-[#111318]">
                  {catalog.length ? "Вакцины по фильтру не найдены" : "Справочник вакцин пуст"}
                </p>
                {canManage && catalog.length === 0 ? (
                  <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={saving}
                      onClick={() => void handleSeedCatalog()}
                      className="h-8.5 border-[#E4E7EC] text-xs text-[#111318]"
                    >
                      Заполнить базовый справочник
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        setVaccineForm(createEmptyVaccineForm());
                        setCatalogDrawerOpen(true);
                      }}
                      className="h-8.5 bg-[#111318] text-xs text-white hover:bg-[#232732]"
                    >
                      <Plus className="size-3.5" />
                      Добавить вакцину
                    </Button>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Drawers & Dialogs */}
      <VaccinationDetailDrawer
        record={detailRecord}
        canManage={canManage}
        onClose={() => setDetailRecord(null)}
        onNavigate={navigate}
        onRevaccinate={(record) => {
          setDetailRecord(null);
          openCreateVaccination({ petId: record.petId, vaccineId: record.vaccineId });
        }}
        onRequestCancel={(record) => {
          setCancelling(record);
          setCancellationReason("");
        }}
      />

      <VaccinationFormDrawer
        open={formOpen}
        form={form}
        options={options}
        saving={saving}
        onChange={setForm}
        onClose={() => setFormOpen(false)}
        onSubmit={() => void handleSaveVaccination()}
      />

      <VaccineCatalogDrawer
        open={catalogDrawerOpen}
        form={vaccineForm}
        services={options.services}
        saving={saving}
        onChange={setVaccineForm}
        onClose={() => setCatalogDrawerOpen(false)}
        onSubmit={() => void handleSaveVaccine()}
      />

      <CancelVaccinationDialog
        record={cancelling}
        reason={cancellationReason}
        saving={saving}
        onReasonChange={setCancellationReason}
        onClose={() => setCancelling(null)}
        onConfirm={() => void handleCancelVaccination()}
      />

      <RescheduleReminderDialog
        reminder={rescheduling}
        date={rescheduleDate}
        saving={saving}
        onDateChange={setRescheduleDate}
        onClose={() => setRescheduling(null)}
        onConfirm={() => void handleRescheduleReminder()}
      />
    </div>
  );
}
