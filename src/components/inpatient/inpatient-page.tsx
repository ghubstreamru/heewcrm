import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Building2,
  CalendarClock,
  Check,
  Clock,
  ClockAlert,
  Flame,
  HeartPulse,
  Loader2,
  Play,
  Plus,
  Search,
  ShieldAlert,
  Stethoscope,
  TriangleAlert,
  Wind,
  Wrench,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/auth-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AnimalTypeIcon } from "@/components/clients/animal-type-icon";
import { animalTypeLabel } from "@/components/clients/animal-type-data";
import { formatClinicDateTime } from "@/lib/clinic-time";
import { cn } from "@/lib/utils";
import { AdmissionWorkspace } from "./admission-workspace";
import { RegistryDrawers } from "./inpatient-drawers";
import {
  EmptyPanel,
  OrderTypeIcon,
  Pick,
  PlaceIcon,
  SlideOverDrawer,
  StatusDot,
  api,
  careLabels,
  formatClinicTimeOnly,
  formatStayDuration,
  labelOf,
  operationalLabels,
  orderLabels,
  patch,
  placeLabels,
  pluralizeRu,
  post,
  statusLabels,
  toLocalDateTimeInput,
  wardLabels,
  type AdmissionList,
  type Navigate,
  type Place,
  type PrnOrder,
  type References,
  type ShiftOccurrence,
  type Ward,
} from "./inpatient-shared";

type RegistryTab = "board" | "shift" | "patients" | "settings";
type PlaceFilter = "all" | "occupied" | "free" | "reserved" | "maintenance";
type ShiftScope = "today" | "overdue" | "scheduled";
type PatientStatusFilter = "active" | "discharge_ready" | "discharged" | "all";

export function InpatientPage({ admissionId, navigate }: { admissionId?: string | null; navigate: Navigate }) {
  if (admissionId) return <AdmissionWorkspace id={admissionId} navigate={navigate} />;
  return <InpatientRegistry navigate={navigate} />;
}

function KpiCell({
  label,
  value,
  sub,
  danger,
  accent,
  active,
  onClick,
}: {
  label: string;
  value: number | string;
  sub?: string;
  danger?: boolean;
  accent?: boolean;
  active?: boolean;
  onClick?: () => void;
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
            danger ? "text-[#B42318]" : accent ? "text-[#0F766E]" : "text-[#111318]",
          )}
        >
          {value}
        </span>
        {sub ? <span className="text-xs text-[#868C98] tabular-nums">{sub}</span> : null}
      </div>
    </button>
  );
}

function InpatientRegistry({ navigate }: { navigate: Navigate }) {
  const { user } = useAuth();
  const permissions = useMemo(() => new Set(user?.permissions || []), [user?.permissions]);
  const canAdmit = permissions.has("hospital.admissions.manage");
  const canSettings = permissions.has("hospital.settings.manage");
  const canExecute = permissions.has("hospital.execute");

  const [board, setBoard] = useState<{ wards: Ward[]; places: Place[] }>({ wards: [], places: [] });
  const [list, setList] = useState<AdmissionList[]>([]);
  const [shiftItems, setShiftItems] = useState<ShiftOccurrence[]>([]);
  const [prnOrders, setPrnOrders] = useState<PrnOrder[]>([]);
  const [refs, setRefs] = useState<References | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [tab, setTab] = useState<RegistryTab>("board");
  const [branchFilter, setBranchFilter] = useState("all");
  const [placeFilter, setPlaceFilter] = useState<PlaceFilter>("all");
  const [search, setSearch] = useState("");
  const [shiftScope, setShiftScope] = useState<ShiftScope>("today");
  const [shiftOrderType, setShiftOrderType] = useState("all");
  const [patientFilter, setPatientFilter] = useState<PatientStatusFilter>("active");

  const [dialog, setDialog] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<Record<string, string>>({});
  const [skipTarget, setSkipTarget] = useState<string | null>(null);
  const [skipReason, setSkipReason] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [b, l, r, s] = await Promise.all([
        api<{ wards: Ward[]; places: Place[] }>("/api/inpatient/board"),
        api<{ items: AdmissionList[] }>("/api/inpatient/admissions?status=all&limit=100"),
        api<References>("/api/inpatient/references"),
        api<{ items: ShiftOccurrence[]; prnOrders: PrnOrder[] }>("/api/inpatient/occurrences?scope=today"),
      ]);
      setBoard(b);
      setList(l.items);
      setRefs(r);
      setShiftItems(s.items || []);
      setPrnOrders(s.prnOrders || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка загрузки стационара");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const freePlaces = useMemo(
    () =>
      board.places.filter(
        (item) =>
          item.status === "active" &&
          item.operationalStatus === "available" &&
          !item.admissionId &&
          !item.reservationId,
      ),
    [board.places],
  );

  const activeAdmissions = useMemo(
    () => list.filter((item) => ["admitted", "discharge_ready"].includes(item.status)),
    [list],
  );

  const totalCapacity = useMemo(
    () => board.places.filter((p) => p.status === "active").length,
    [board.places],
  );
  const occupiedCount = useMemo(
    () => board.places.filter((p) => Boolean(p.admissionId)).length,
    [board.places],
  );
  const occupancyPct = totalCapacity > 0 ? Math.round((occupiedCount / totalCapacity) * 100) : 0;

  const totalOverdue = useMemo(
    () => board.places.reduce((sum, p) => sum + Number(p.overdueCount || 0), 0),
    [board.places],
  );
  const readyForDischargeCount = useMemo(
    () => activeAdmissions.filter((x) => x.status === "discharge_ready").length,
    [activeAdmissions],
  );

  const open = (kind: string, defaults: Record<string, string> = {}) => {
    setForm(defaults);
    setDialog(kind);
  };

  const submit = async (kind: string) => {
    if (!refs) return;
    setBusy(true);
    try {
      if (kind === "ward") {
        await post("/api/inpatient/wards", {
          branchId: Number(form.branchId),
          name: form.name,
          wardType: form.wardType || "general",
          description: form.description,
        });
      }
      if (kind === "place") {
        await post("/api/inpatient/places", {
          wardId: form.wardId,
          name: form.name,
          placeType: form.placeType || "cage",
          hasOxygen: form.hasOxygen === "yes",
          hasHeating: form.hasHeating === "yes",
          isIsolation: form.isIsolation === "yes",
          maxWeight: form.maxWeight || null,
          note: form.note,
        });
      }
      if (kind === "place_status") {
        await patch(`/api/inpatient/places/${form.placeId}/status`, {
          operationalStatus: form.operationalStatus || "available",
          note: form.note || "",
        });
      }
      if (kind === "reservation") {
        const patient = refs.patients.find((item) => String(item.id) === form.petId);
        const selected = freePlaces.find((item) => item.id === form.placeId);
        await post("/api/inpatient/reservations", {
          branchId: selected?.branchId,
          placeId: form.placeId,
          petId: Number(form.petId),
          clientId: patient?.clientId,
          startsAt: form.startsAt ? new Date(form.startsAt).toISOString() : new Date().toISOString(),
          endsAt: form.endsAt ? new Date(form.endsAt).toISOString() : null,
          priority: form.priority || "normal",
          reason: form.reason,
        });
      }
      if (kind === "cancel_reservation") {
        await post(`/api/inpatient/reservations/${form.reservationId}/cancel`, {
          reason: form.reason,
        });
      }
      if (kind === "tariff") {
        await post("/api/inpatient/tariffs", {
          branchId: Number(form.branchId),
          name: form.name,
          careLevel: form.careLevel || "standard",
          serviceId: Number(form.serviceId),
          billingMode: form.billingMode || "rolling_24h",
          unitPrice: Number(form.unitPrice),
          minimumUnits: 1,
          graceMinutes: 0,
        });
      }
      if (kind === "admission") {
        const patient = refs.patients.find((item) => String(item.id) === form.petId);
        await post("/api/inpatient/admissions", {
          petId: Number(form.petId),
          clientId: patient?.clientId,
          branchId: Number(form.branchId),
          placeId: form.placeId,
          reservationId: form.reservationId || null,
          responsibleId: Number(form.responsibleId),
          admittedAt: form.admittedAt ? new Date(form.admittedAt).toISOString() : new Date().toISOString(),
          expectedDischargeAt: form.expectedDischargeAt ? new Date(form.expectedDischargeAt).toISOString() : null,
          reason: form.reason,
          diagnosisSummary: form.diagnosisSummary,
          careLevel: form.careLevel || "standard",
          isolationMode: form.isolationMode || "none",
          admissionWeight: form.admissionWeight || null,
          tariffId: form.tariffId || null,
          invoiceId: form.invoiceId ? Number(form.invoiceId) : null,
        });
      }
      toast.success("Стационар обновлён");
      setDialog(null);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Не удалось сохранить");
    } finally {
      setBusy(false);
    }
  };

  const completeShiftOccurrence = async (occurrenceId: string, status: "complete" | "skip", reasonOverride?: string) => {
    if (status === "skip" && reasonOverride === undefined) {
      setSkipTarget(occurrenceId);
      setSkipReason("");
      return;
    }
    setBusy(true);
    try {
      await post(
        `/api/inpatient/occurrences/${occurrenceId}/${status}`,
        status === "skip"
          ? { reason: (reasonOverride || "Пропущено по решению врача").trim() }
          : { note: "Выполнено по листу смены" },
      );
      toast.success(status === "skip" ? "Пропуск отмечен" : "Назначение выполнено");
      setSkipTarget(null);
      setSkipReason("");
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Ошибка выполнения");
    } finally {
      setBusy(false);
    }
  };

  const triggerShiftPrn = async (orderId: string) => {
    setBusy(true);
    try {
      const created = await post<{ id: string }>(`/api/inpatient/orders/${orderId}/prn`, {});
      await post(`/api/inpatient/occurrences/${created.id}/complete`, { note: "Выполнено по необходимости" });
      toast.success("Назначение по необходимости выполнено");
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Не удалось выполнить");
    } finally {
      setBusy(false);
    }
  };

  const queryNorm = search.trim().toLowerCase();

  const filteredWards = useMemo(() => {
    return board.wards
      .filter((w) => branchFilter === "all" || String(w.branchId) === branchFilter)
      .map((ward) => {
        const places = board.places.filter((p) => {
          if (p.wardId !== ward.id) return false;
          if (placeFilter === "occupied" && !p.admissionId) return false;
          if (placeFilter === "free" && (p.admissionId || p.reservationId || p.operationalStatus !== "available"))
            return false;
          if (placeFilter === "reserved" && (!p.reservationId || p.admissionId)) return false;
          if (placeFilter === "maintenance" && p.operationalStatus === "available") return false;
          if (queryNorm) {
            const hay = `${p.name} ${p.petName} ${p.clientName} ${p.doctorName} ${p.diagnosisSummary} ${ward.name}`.toLowerCase();
            if (!hay.includes(queryNorm)) return false;
          }
          return true;
        });
        return { ward, places };
      })
      .filter(({ places }) => places.length > 0 || (placeFilter === "all" && !queryNorm));
  }, [board.wards, board.places, branchFilter, placeFilter, queryNorm]);

  const filteredShiftItems = useMemo(() => {
    const now = Date.now();
    return shiftItems.filter((item) => {
      if (branchFilter !== "all" && String(item.branchId) !== branchFilter) return false;
      if (shiftOrderType !== "all" && item.orderType !== shiftOrderType) return false;
      const isOverdue = item.status === "scheduled" && item.scheduledAt && new Date(item.scheduledAt).getTime() < now;
      if (shiftScope === "overdue" && !isOverdue) return false;
      if (shiftScope === "scheduled" && item.status !== "scheduled") return false;
      if (queryNorm) {
        const hay = `${item.petName} ${item.clientName} ${item.title} ${item.wardName || ""} ${item.placeName || ""}`.toLowerCase();
        if (!hay.includes(queryNorm)) return false;
      }
      return true;
    });
  }, [shiftItems, branchFilter, shiftOrderType, shiftScope, queryNorm]);

  const filteredPatients = useMemo(() => {
    return list.filter((item) => {
      if (patientFilter === "active" && !["admitted", "discharge_ready"].includes(item.status)) return false;
      if (patientFilter === "discharge_ready" && item.status !== "discharge_ready") return false;
      if (patientFilter === "discharged" && !["discharged", "transferred_out"].includes(item.status)) return false;
      if (queryNorm) {
        const hay = `${item.petName} ${item.clientName} ${item.doctorName} ${item.wardName || ""} ${item.placeName || ""}`.toLowerCase();
        if (!hay.includes(queryNorm)) return false;
      }
      return true;
    });
  }, [list, patientFilter, queryNorm]);

  if (loading) {
    return (
      <div className="flex min-h-72 items-center justify-center gap-2 text-sm text-[#525866]">
        <Loader2 className="size-4 animate-spin" />
        Загружаем стационар...
      </div>
    );
  }

  if (error) {
    return (
      <EmptyPanel
        title="Не удалось загрузить стационар"
        description={error}
        actions={
          <Button variant="outline" onClick={() => void load()}>
            Повторить
          </Button>
        }
      />
    );
  }

  return (
    <div className="w-full space-y-5">
      {/* Row 1: Page Header + Segmented Tabs + Primary Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4">
          <h1 className="font-heading text-[21px] font-semibold tracking-[-0.02em] text-[#111318]">Стационар</h1>
          <div className="inline-flex max-w-full overflow-x-auto rounded-lg bg-[#ECEEF2] p-0.5">
            {(
              [
                { id: "board", label: "Размещение" },
                { id: "shift", label: "Лист смены", count: totalOverdue > 0 ? totalOverdue : shiftItems.filter((x) => x.status === "scheduled").length, alert: totalOverdue > 0 },
                { id: "patients", label: "Пациенты", count: activeAdmissions.length },
                ...(canSettings ? [{ id: "settings" as const, label: "Настройки" }] : []),
              ] as Array<{ id: RegistryTab; label: string; count?: number; alert?: boolean }>
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={cn(
                  "inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                  tab === item.id
                    ? "bg-white text-[#111318] shadow-[0_1px_2px_rgba(17,19,24,0.06)]"
                    : "text-[#525866] hover:text-[#111318]",
                )}
              >
                {item.label}
                {item.count ? (
                  <span
                    className={cn(
                      "rounded px-1.5 py-0.5 text-[10px] font-semibold tabular-nums",
                      item.alert
                        ? "bg-[#FEF3F2] text-[#B42318]"
                        : tab === item.id
                          ? "bg-[#F6F7F8] text-[#111318]"
                          : "bg-white/60 text-[#525866]",
                    )}
                  >
                    {item.count}
                  </span>
                ) : null}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canAdmit && freePlaces.length > 0 ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => open("reservation", { startsAt: toLocalDateTimeInput() })}
              className="h-[34px] border-[#E4E7EC] bg-white text-xs font-medium text-[#111318] hover:bg-[#F6F7F8]"
            >
              <CalendarClock className="mr-1.5 size-3.5" />
              Зарезервировать
            </Button>
          ) : null}
          {canAdmit ? (
            <Button
              size="sm"
              disabled={!freePlaces.length}
              onClick={() =>
                open("admission", {
                  branchId: refs?.branches[0] ? String(refs.branches[0].id) : "",
                  admittedAt: toLocalDateTimeInput(),
                })
              }
              className="h-[34px] bg-[#111318] text-xs font-medium text-white hover:bg-[#232732]"
            >
              <Plus className="mr-1.5 size-3.5" />
              Принять пациента
            </Button>
          ) : null}
        </div>
      </div>

      {/* Full-width KPI Ribbon (ExecutiveDashboardView style) */}
      <div className="grid grid-cols-2 divide-y divide-[#EEF0F3] overflow-hidden rounded-xl border border-[#E4E7EC] bg-white lg:grid-cols-4 lg:divide-x lg:divide-y-0">
        <KpiCell
          label="Пациентов сейчас"
          value={activeAdmissions.length}
          sub={totalCapacity > 0 ? `занятость ${occupancyPct}%` : undefined}
          active={tab === "patients" && patientFilter === "active"}
          onClick={() => {
            setTab("patients");
            setPatientFilter("active");
          }}
        />
        <KpiCell
          label="Свободных мест"
          value={freePlaces.length}
          sub={totalCapacity > 0 ? `из ${totalCapacity}` : undefined}
          accent={freePlaces.length > 0}
          active={tab === "board" && placeFilter === "free"}
          onClick={() => {
            setTab("board");
            setPlaceFilter(placeFilter === "free" ? "all" : "free");
          }}
        />
        <KpiCell
          label="Просрочено назначений"
          value={totalOverdue}
          sub={totalOverdue === 0 ? "всё по графику" : "требуют внимания"}
          danger={totalOverdue > 0}
          active={tab === "shift" && shiftScope === "overdue"}
          onClick={() => {
            setTab("shift");
            setShiftScope(totalOverdue > 0 ? "overdue" : "today");
          }}
        />
        <KpiCell
          label="К выписке"
          value={readyForDischargeCount}
          accent={readyForDischargeCount > 0}
          active={tab === "patients" && patientFilter === "discharge_ready"}
          onClick={() => {
            setTab("patients");
            setPatientFilter("discharge_ready");
          }}
        />
      </div>

      {/* TAB 1: Размещение (Clinical Census Board) */}
      {tab === "board" ? (
        board.wards.length === 0 ? (
          <EmptyPanel
            title="Палаты стационара ещё не настроены"
            description="Создайте первую палату и добавьте в неё боксы или клетки, чтобы принимать пациентов на стационарное лечение."
            actions={
              canSettings ? (
                <Button
                  size="sm"
                  onClick={() => open("ward", { branchId: refs?.branches[0] ? String(refs.branches[0].id) : "" })}
                  className="bg-[#111318] text-white hover:bg-[#232732]"
                >
                  <Plus className="mr-1.5 size-3.5" />
                  Создать первую палату
                </Button>
              ) : null
            }
          />
        ) : board.places.length === 0 ? (
          <EmptyPanel
            title="В палатах пока нет физических мест"
            description="Добавьте хотя бы одну клетку, бокс или кислородную камеру, чтобы начать размещение пациентов."
            actions={
              canSettings ? (
                <Button
                  size="sm"
                  onClick={() => open("place", { wardId: board.wards[0]?.id || "" })}
                  className="bg-[#111318] text-white hover:bg-[#232732]"
                >
                  <Plus className="mr-1.5 size-3.5" />
                  Добавить первое место
                </Button>
              ) : null
            }
          />
        ) : (
          <div className="space-y-4">
            {/* Compact Filter Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E4E7EC] bg-white px-3 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg bg-[#ECEEF2] p-0.5">
                  {(
                    [
                      { id: "all", label: "Все" },
                      { id: "occupied", label: "Занятые" },
                      { id: "free", label: "Свободные" },
                      { id: "reserved", label: "Резерв" },
                      { id: "maintenance", label: "Обслуживание" },
                    ] as Array<{ id: PlaceFilter; label: string }>
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setPlaceFilter(f.id)}
                      className={cn(
                        "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                        placeFilter === f.id ? "bg-white text-[#111318]" : "text-[#525866] hover:text-[#111318]",
                      )}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                {(refs?.branches.length || 0) > 1 ? (
                  <div className="w-48">
                    <Pick
                      value={branchFilter}
                      onChange={setBranchFilter}
                      placeholder="Все филиалы"
                      items={[
                        { value: "all", label: "Все филиалы" },
                        ...(refs?.branches || []).map((b) => ({ value: String(b.id), label: b.name })),
                      ]}
                    />
                  </div>
                ) : null}
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[#868C98]" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Поиск по кличке, врачу, боксу..."
                  className="h-8 border-[#E4E7EC] pl-8 text-xs"
                />
              </div>
            </div>

            {filteredWards.length === 0 ? (
              <EmptyPanel
                title="По выбранным фильтрам мест не найдено"
                actions={
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setBranchFilter("all");
                      setPlaceFilter("all");
                      setSearch("");
                    }}
                  >
                    Сбросить фильтры
                  </Button>
                }
              />
            ) : (
              filteredWards.map(({ ward, places }) => (
                <section
                  key={ward.id}
                  className="overflow-hidden rounded-xl border border-[#E4E7EC] bg-white"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EEF0F3] bg-[#FAFBFB] px-4 py-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <h2 className="truncate font-heading text-sm font-semibold text-[#111318]">{ward.name}</h2>
                      <span className="text-xs text-[#868C98]">
                        {ward.branchName} · {labelOf(wardLabels, ward.wardType, "Палата")}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 text-xs">
                      <span className="text-[#525866] tabular-nums">
                        Занято {ward.occupied} из {ward.capacity}
                      </span>
                      <StatusDot tone={ward.operationalStatus === "available" ? "teal" : "danger"}>
                        {ward.operationalStatus === "available" ? "Доступна" : "Недоступна"}
                      </StatusDot>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
                    {places.map((item) => {
                      const isOccupied = Boolean(item.admissionId);
                      const isReserved = !isOccupied && Boolean(item.reservationId);
                      const isAvailable = !isOccupied && !isReserved && item.operationalStatus === "available";
                      const hasRisk = isOccupied && (item.overdueCount > 0 || item.requiresDoctor || item.alertSeverity === "critical");

                      return (
                        <div
                          key={item.id}
                          onClick={() => isOccupied && item.admissionId && navigate(`/hospital/${item.admissionId}`)}
                          className={cn(
                            "flex min-h-40 flex-col justify-between rounded-xl border p-3.5 transition-colors",
                            isOccupied && "cursor-pointer hover:border-[#111318]/40",
                            hasRisk
                              ? "border-[#FECACA] bg-[#FEF3F2]/30"
                              : isOccupied
                                ? "border-[#E4E7EC] bg-white"
                                : isAvailable
                                  ? "border-[#E4E7EC] bg-[#FAFBFB]/60"
                                  : "border-[#E4E7EC] bg-[#F6F7F8]",
                          )}
                        >
                          {/* Tile Header */}
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2">
                              <PlaceIcon type={item.placeType} className="size-4 shrink-0 text-[#868C98]" />
                              <div className="min-w-0">
                                <p className="truncate text-sm font-semibold text-[#111318]">{item.name}</p>
                                <p className="truncate text-[11px] text-[#868C98]">
                                  {labelOf(placeLabels, item.placeType)}
                                  {item.maxWeight ? ` · до ${item.maxWeight} кг` : ""}
                                </p>
                              </div>
                            </div>
                            <StatusDot
                              tone={
                                isOccupied
                                  ? hasRisk
                                    ? "danger"
                                    : "teal"
                                  : isReserved
                                    ? "danger"
                                    : isAvailable
                                      ? "neutral"
                                      : "danger"
                              }
                            >
                              {isOccupied
                                ? item.admissionStatus === "discharge_ready"
                                  ? "К выписке"
                                  : "Занято"
                                : isReserved
                                  ? "Резерв"
                                  : labelOf(operationalLabels, item.operationalStatus)}
                            </StatusDot>
                          </div>

                          {/* Tile Body */}
                          {isOccupied ? (
                            <div className="mt-3 space-y-2.5">
                              <div className="flex items-start gap-2.5">
                                <AnimalTypeIcon type={item.petType} className="size-9 shrink-0" iconClassName="size-5" />
                                <div className="min-w-0">
                                  <p className="flex items-center gap-1 truncate text-sm font-semibold text-[#111318]">
                                    <span className="truncate">{item.petName}</span>
                                    {item.careLevel === "intensive" ? (
                                      <HeartPulse className="size-3.5 shrink-0 text-[#B42318]" aria-label="Интенсивная терапия" />
                                    ) : null}
                                  </p>
                                  <p className="truncate text-xs text-[#525866]">
                                    {animalTypeLabel(item.petType)}
                                    {item.petBreed ? ` · ${item.petBreed}` : ""}
                                  </p>
                                  <p className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-[#868C98]">
                                    <Stethoscope className="size-3 shrink-0" />
                                    {item.doctorName || "Врач не указан"} · {formatStayDuration(item.admittedAt)}
                                  </p>
                                </div>
                              </div>

                              {/* Clinical Signals Strip */}
                              <div className="space-y-1 border-t border-[#EEF0F3] pt-2 text-[11px]">
                                {item.overdueCount > 0 ? (
                                  <p className="flex items-center gap-1 font-medium text-[#B42318] tabular-nums">
                                    <ClockAlert className="size-3 shrink-0" />
                                    Просрочено: {pluralizeRu(item.overdueCount, ["назначение", "назначения", "назначений"])}
                                  </p>
                                ) : item.nextOccurrenceAt ? (
                                  <p className="flex items-center gap-1 truncate text-[#525866] tabular-nums">
                                    <Clock className="size-3 shrink-0 text-[#0F766E]" />
                                    <span>{formatClinicTimeOnly(item.nextOccurrenceAt)}</span>
                                    <span className="truncate text-[#868C98]">· {item.nextOccurrenceTitle}</span>
                                  </p>
                                ) : (
                                  <p className="text-[#868C98]">Активных назначений нет</p>
                                )}
                                {item.requiresDoctor ? (
                                  <p className="flex items-center gap-1 font-medium text-[#B42318]">
                                    <TriangleAlert className="size-3 shrink-0" />
                                    Требуется осмотр врача
                                  </p>
                                ) : null}
                              </div>
                            </div>
                          ) : isReserved ? (
                            <div className="mt-3 space-y-2">
                              <div className="text-xs">
                                <p className="font-medium text-[#111318]">{item.reservationPetName || "Пациент"}</p>
                                {item.reservationClientName ? (
                                  <p className="text-[#525866]">{item.reservationClientName}</p>
                                ) : null}
                                {item.reservationStartsAt ? (
                                  <p className="mt-0.5 text-[11px] text-[#868C98] tabular-nums">
                                    с {formatClinicDateTime(item.reservationStartsAt)}
                                  </p>
                                ) : null}
                              </div>
                              {canAdmit ? (
                                <div className="flex items-center gap-1.5 border-t border-[#EEF0F3] pt-2">
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      open("cancel_reservation", { reservationId: item.reservationId || "" });
                                    }}
                                    className="h-7 border-[#E4E7EC] bg-white px-2 text-[11px] text-[#B42318] hover:bg-[#FEF3F2]"
                                  >
                                    Отменить резерв
                                  </Button>
                                </div>
                              ) : null}
                            </div>
                          ) : (
                            <div className="mt-3 space-y-2.5">
                              <div className="flex flex-wrap gap-x-2.5 gap-y-1 text-[11px] text-[#525866]">
                                {item.hasOxygen ? (
                                  <span className="inline-flex items-center gap-1">
                                    <Wind className="size-3 text-[#0F766E]" />
                                    Кислород
                                  </span>
                                ) : null}
                                {item.hasHeating ? (
                                  <span className="inline-flex items-center gap-1">
                                    <Flame className="size-3 text-[#525866]" />
                                    Обогрев
                                  </span>
                                ) : null}
                                {item.isIsolation ? (
                                  <span className="inline-flex items-center gap-1">
                                    <ShieldAlert className="size-3 text-[#B42318]" />
                                    Изоляция
                                  </span>
                                ) : null}
                                {!item.hasOxygen && !item.hasHeating && !item.isIsolation ? (
                                  <span className="text-[#868C98]">
                                    {item.note || (isAvailable ? "Готово к размещению" : "Временно недоступно")}
                                  </span>
                                ) : null}
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5 border-t border-[#EEF0F3] pt-2">
                                {isAvailable && canAdmit ? (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        open("admission", {
                                          branchId: String(item.branchId),
                                          placeId: item.id,
                                          admittedAt: toLocalDateTimeInput(),
                                        })
                                      }
                                      className="rounded-md bg-[#111318] px-2.5 py-1 text-[11px] font-medium text-white transition-colors hover:bg-[#232732]"
                                    >
                                      Принять
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        open("reservation", {
                                          placeId: item.id,
                                          startsAt: toLocalDateTimeInput(),
                                        })
                                      }
                                      className="rounded-md border border-[#E4E7EC] bg-white px-2 py-1 text-[11px] font-medium text-[#525866] transition-colors hover:bg-[#F6F7F8] hover:text-[#111318]"
                                    >
                                      Резерв
                                    </button>
                                  </>
                                ) : null}
                                {canSettings ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      open("place_status", {
                                        placeId: item.id,
                                        placeTitle: `${item.wardName} · ${item.name}`,
                                        operationalStatus: item.operationalStatus,
                                        note: item.note || "",
                                      })
                                    }
                                    className="ml-auto inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-[#868C98] transition-colors hover:bg-[#ECEEF2] hover:text-[#111318]"
                                    title="Изменить статус места"
                                  >
                                    <Wrench className="size-3" />
                                    Статус
                                  </button>
                                ) : null}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))
            )}
          </div>
        )
      ) : null}

      {/* TAB 2: Лист смены (Nursing / Treatment Sheet across all patients) */}
      {tab === "shift" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E4E7EC] bg-white px-3 py-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg bg-[#ECEEF2] p-0.5">
                {(
                  [
                    { id: "today", label: "Сегодня и план" },
                    { id: "overdue", label: `Просроченные${totalOverdue > 0 ? ` (${totalOverdue})` : ""}` },
                    { id: "scheduled", label: "Только к выполнению" },
                  ] as Array<{ id: ShiftScope; label: string }>
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setShiftScope(s.id)}
                    className={cn(
                      "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                      shiftScope === s.id ? "bg-white text-[#111318]" : "text-[#525866] hover:text-[#111318]",
                    )}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
              <div className="w-40">
                <Pick
                  value={shiftOrderType}
                  onChange={setShiftOrderType}
                  placeholder="Все типы"
                  items={[
                    { value: "all", label: "Все типы" },
                    ...Object.entries(orderLabels).map(([value, label]) => ({ value, label })),
                  ]}
                />
              </div>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[#868C98]" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Поиск по пациенту или назначению..."
                className="h-8 border-[#E4E7EC] pl-8 text-xs"
              />
            </div>
          </div>

          {filteredShiftItems.length === 0 ? (
            <EmptyPanel
              title={shiftScope === "overdue" ? "Просроченных назначений нет" : "В листе смены пока пусто"}
              description="Плановые препараты, процедуры и замеры по всем активным пациентам стационара отображаются здесь."
            />
          ) : (
            <div className="overflow-x-auto rounded-xl border border-[#E4E7EC] bg-white">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#EEF0F3] bg-[#FAFBFB] text-[#868C98]">
                    <th className="px-4 py-2.5 font-medium">Время</th>
                    <th className="px-3 py-2.5 font-medium">Пациент и место</th>
                    <th className="px-3 py-2.5 font-medium">Назначение</th>
                    <th className="px-3 py-2.5 font-medium">Статус</th>
                    <th className="px-4 py-2.5 text-right font-medium">Действие</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF0F3]">
                  {filteredShiftItems.map((item) => {
                    const isOverdue =
                      item.status === "scheduled" &&
                      item.scheduledAt &&
                      new Date(item.scheduledAt).getTime() < Date.now();
                    const tone =
                      item.status === "completed"
                        ? "teal"
                        : item.status === "skipped" || isOverdue
                          ? "danger"
                          : "neutral";
                    return (
                      <tr key={item.id} className={cn("hover:bg-[#FAFBFB]", isOverdue && "bg-[#FEF3F2]/40")}>
                        <td className="whitespace-nowrap px-4 py-3 font-medium text-[#111318] tabular-nums">
                          <div>{item.scheduledAt ? formatClinicTimeOnly(item.scheduledAt) : "По необходимости"}</div>
                          <div className="text-[11px] font-normal text-[#868C98]">
                            {item.scheduledAt ? formatClinicDateTime(item.scheduledAt).split(",")[0] : ""}
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <button
                            type="button"
                            onClick={() => navigate(`/hospital/${item.admissionId}`)}
                            className="flex items-center gap-2 text-left hover:text-[#0F766E]"
                          >
                            <AnimalTypeIcon type={item.petType} className="size-7 shrink-0" iconClassName="size-4" />
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-[#111318]">{item.petName}</p>
                              <p className="truncate text-[11px] text-[#868C98]">
                                {item.wardName || "—"} · {item.placeName || "—"}
                              </p>
                            </div>
                          </button>
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-1.5">
                            <OrderTypeIcon type={item.orderType} className="size-3.5 shrink-0 text-[#525866]" />
                            <span className="font-medium text-[#111318]">{item.title}</span>
                          </div>
                          {(item.medicationName || item.doseValue != null || item.instructions) ? (
                            <p className="mt-0.5 text-[11px] text-[#525866]">
                              {[
                                item.medicationName,
                                item.doseValue != null ? `${item.doseValue} ${item.doseUnit || ""}`.trim() : "",
                                item.route,
                                item.instructions,
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </p>
                          ) : null}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">
                          <StatusDot tone={tone}>
                            {isOverdue ? "Просрочено" : labelOf(statusLabels, item.status)}
                          </StatusDot>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          {item.status === "scheduled" && canExecute ? (
                            <div className="inline-flex items-center gap-1.5">
                              <Button
                                size="sm"
                                disabled={busy}
                                onClick={() => void completeShiftOccurrence(item.id, "complete")}
                                className="h-7 bg-[#111318] px-2.5 text-xs text-white hover:bg-[#232732]"
                              >
                                <Check className="mr-1 size-3" />
                                Выполнить
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busy}
                                onClick={() => void completeShiftOccurrence(item.id, "skip")}
                                className="h-7 border-[#E4E7EC] bg-white px-2 text-xs text-[#525866]"
                              >
                                <X className="size-3" />
                              </Button>
                            </div>
                          ) : item.completedByName ? (
                            <span className="text-[11px] text-[#868C98]">{item.completedByName}</span>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Active PRN orders across all patients */}
          {prnOrders.length > 0 ? (
            <div className="overflow-hidden rounded-xl border border-[#E4E7EC] bg-white">
              <div className="border-b border-[#EEF0F3] bg-[#FAFBFB] px-4 py-2.5">
                <h2 className="text-xs font-semibold text-[#111318]">
                  Назначения по необходимости ({prnOrders.length})
                </h2>
              </div>
              <div className="divide-y divide-[#EEF0F3]">
                {prnOrders.map((ord) => (
                  <div key={ord.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => navigate(`/hospital/${ord.admissionId}`)}
                          className="font-semibold text-[#111318] hover:text-[#0F766E]"
                        >
                          {ord.petName}
                        </button>
                        <span className="text-[#868C98]">
                          {ord.wardName} · {ord.placeName}
                        </span>
                      </div>
                      <p className="mt-0.5 font-medium text-[#111318]">{ord.title}</p>
                      {ord.instructions ? <p className="text-[#525866]">{ord.instructions}</p> : null}
                    </div>
                    {canExecute ? (
                      <Button
                        size="sm"
                        disabled={busy}
                        onClick={() => void triggerShiftPrn(ord.id)}
                        className="h-7 bg-[#0F766E] px-2.5 text-xs text-white hover:bg-[#0D625B]"
                      >
                        <Play className="mr-1 size-3" />
                        Выполнить сейчас
                      </Button>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* TAB 3: Пациенты */}
      {tab === "patients" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E4E7EC] bg-white px-3 py-2">
            <div className="inline-flex rounded-lg bg-[#ECEEF2] p-0.5">
              {(
                [
                  { id: "active", label: "В стационаре" },
                  { id: "discharge_ready", label: "К выписке" },
                  { id: "discharged", label: "Выписаны" },
                  { id: "all", label: "Все" },
                ] as Array<{ id: PatientStatusFilter; label: string }>
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setPatientFilter(f.id)}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                    patientFilter === f.id ? "bg-white text-[#111318]" : "text-[#525866] hover:text-[#111318]",
                  )}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[#868C98]" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Поиск по пациенту, владельцу, врачу..."
                className="h-8 border-[#E4E7EC] pl-8 text-xs"
              />
            </div>
          </div>

          {filteredPatients.length === 0 ? (
            <EmptyPanel title="Госпитализаций по выбранному фильтру нет" />
          ) : (
            <div className="overflow-x-auto rounded-xl border border-[#E4E7EC] bg-white">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#EEF0F3] bg-[#FAFBFB] text-[#868C98]">
                    <th className="px-4 py-2.5 font-medium">Пациент и владелец</th>
                    <th className="px-3 py-2.5 font-medium">Размещение</th>
                    <th className="px-3 py-2.5 font-medium">Врач и уход</th>
                    <th className="px-3 py-2.5 font-medium">Поступление</th>
                    <th className="px-4 py-2.5 font-medium">Статус</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF0F3]">
                  {filteredPatients.map((item) => (
                    <tr
                      key={item.id}
                      onClick={() => navigate(`/hospital/${item.id}`)}
                      className="cursor-pointer transition-colors hover:bg-[#FAFBFB]"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          <AnimalTypeIcon type={item.petType} className="size-8 shrink-0" iconClassName="size-4" />
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-[#111318]">
                              {item.petName} <span className="font-normal text-[#868C98]">№{item.displayNumber}</span>
                            </p>
                            <p className="truncate text-[11px] text-[#525866]">
                              {animalTypeLabel(item.petType)}
                              {item.petBreed ? ` · ${item.petBreed}` : ""} · {item.clientName}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <p className="font-medium text-[#111318]">
                          {item.wardName || "—"} · {item.placeName || "—"}
                        </p>
                        <p className="mt-0.5 flex items-center gap-1 text-[11px] text-[#868C98]">
                          <Building2 className="size-3 shrink-0" />
                          {item.branchName}
                        </p>
                      </td>
                      <td className="px-3 py-3">
                        <p className="font-medium text-[#111318]">{item.doctorName || "Не назначен"}</p>
                        <p className={cn("mt-0.5 text-[11px]", item.careLevel === "intensive" ? "text-[#B42318]" : "text-[#868C98]")}>
                          {labelOf(careLabels, item.careLevel)}
                        </p>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 tabular-nums">
                        <p className="text-[#111318]">{formatClinicDateTime(item.admittedAt)}</p>
                        <p className="text-[11px] text-[#868C98]">{formatStayDuration(item.admittedAt)}</p>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <StatusDot
                          tone={
                            item.status === "admitted"
                              ? "teal"
                              : item.status === "discharge_ready"
                                ? "danger"
                                : "neutral"
                          }
                        >
                          {labelOf(statusLabels, item.status)}
                        </StatusDot>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}

      {/* TAB 4: Настройки */}
      {tab === "settings" && canSettings ? (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              onClick={() => open("ward", { branchId: refs?.branches[0] ? String(refs.branches[0].id) : "" })}
              className="h-[34px] bg-[#111318] text-xs text-white hover:bg-[#232732]"
            >
              <Plus className="mr-1.5 size-3.5" />
              Добавить палату
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!board.wards.length}
              onClick={() => open("place", { wardId: board.wards[0]?.id || "" })}
              className="h-[34px] border-[#E4E7EC] bg-white text-xs text-[#111318]"
            >
              <Plus className="mr-1.5 size-3.5" />
              Добавить место
            </Button>
            {permissions.has("hospital.billing") ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => open("tariff", { branchId: refs?.branches[0] ? String(refs.branches[0].id) : "" })}
                className="h-[34px] border-[#E4E7EC] bg-white text-xs text-[#111318]"
              >
                <Plus className="mr-1.5 size-3.5" />
                Добавить тариф
              </Button>
            ) : null}
          </div>

          {/* Wards & Places */}
          <div className="overflow-hidden rounded-xl border border-[#E4E7EC] bg-white">
            <div className="border-b border-[#EEF0F3] bg-[#FAFBFB] px-4 py-2.5">
              <h2 className="text-xs font-semibold text-[#111318]">Палаты и места ({board.wards.length})</h2>
            </div>
            {board.wards.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#868C98]">Палаты ещё не созданы</div>
            ) : (
              <div className="divide-y divide-[#EEF0F3]">
                {board.wards.map((ward) => {
                  const wardPlaces = board.places.filter((p) => p.wardId === ward.id);
                  return (
                    <div key={ward.id} className="space-y-2.5 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold text-[#111318]">{ward.name}</p>
                          <p className="text-xs text-[#525866]">
                            {ward.branchName} · {labelOf(wardLabels, ward.wardType)} · мест: {ward.capacity} · занято:{" "}
                            {ward.occupied}
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => open("place", { wardId: ward.id })}
                          className="h-7 border-[#E4E7EC] bg-white text-xs text-[#111318]"
                        >
                          <Plus className="mr-1 size-3" />
                          Место
                        </Button>
                      </div>
                      {wardPlaces.length > 0 ? (
                        <div className="flex flex-wrap gap-2">
                          {wardPlaces.map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              disabled={Boolean(p.admissionId)}
                              onClick={() =>
                                open("place_status", {
                                  placeId: p.id,
                                  placeTitle: `${ward.name} · ${p.name}`,
                                  operationalStatus: p.operationalStatus,
                                  note: p.note || "",
                                })
                              }
                              className="inline-flex items-center gap-2 rounded-lg border border-[#E4E7EC] bg-[#FAFBFB] px-2.5 py-1.5 text-xs transition-colors hover:border-[#111318]/40 disabled:cursor-default disabled:opacity-70"
                            >
                              <span className="font-medium text-[#111318]">{p.name}</span>
                              <StatusDot
                                tone={
                                  p.admissionId
                                    ? "teal"
                                    : p.operationalStatus === "available"
                                      ? "neutral"
                                      : "danger"
                                }
                              >
                                {p.admissionId ? "Занято" : labelOf(operationalLabels, p.operationalStatus)}
                              </StatusDot>
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Tariffs */}
          {refs?.tariffs.length ? (
            <div className="overflow-hidden rounded-xl border border-[#E4E7EC] bg-white">
              <div className="border-b border-[#EEF0F3] bg-[#FAFBFB] px-4 py-2.5">
                <h2 className="text-xs font-semibold text-[#111318]">Тарифы проживания ({refs.tariffs.length})</h2>
              </div>
              <div className="divide-y divide-[#EEF0F3]">
                {refs.tariffs.map((item) => (
                  <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs">
                    <div>
                      <p className="font-semibold text-[#111318]">{item.name}</p>
                      <p className="text-[#525866]">{labelOf(careLabels, item.careLevel)}</p>
                    </div>
                    <p className="font-semibold text-[#111318] tabular-nums">
                      {Number(item.unitPrice || 0).toLocaleString("ru-RU")} ₽ /{" "}
                      {item.billingMode === "hourly" ? "час" : "24 часа"}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      <RegistryDrawers
        dialog={dialog}
        onClose={() => setDialog(null)}
        form={form}
        setForm={setForm}
        refs={refs}
        wards={board.wards}
        freePlaces={freePlaces}
        busy={busy}
        onSubmit={(kind) => void submit(kind)}
      />

      <SlideOverDrawer
        open={Boolean(skipTarget)}
        onOpenChange={(v) => {
          if (!v) {
            setSkipTarget(null);
            setSkipReason("");
          }
        }}
        title="Пропустить назначение"
        description="Выберите быструю причину или укажите комментарий."
        submitLabel="Отметить пропуск"
        submitTone="danger"
        busy={busy}
        onSubmit={() => skipTarget && void completeShiftOccurrence(skipTarget, "skip", skipReason)}
      >
        <div className="flex flex-wrap gap-1.5">
          {["Питомец спит", "Отмена врачом", "Отказ от еды", "Процедура перенесена"].map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => setSkipReason(preset)}
              className={cn(
                "rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors",
                skipReason === preset
                  ? "border-[#111318] bg-[#111318] text-white"
                  : "border-[#E4E7EC] bg-white text-[#525866] hover:bg-[#FAFBFB]",
              )}
            >
              {preset}
            </button>
          ))}
        </div>
        <Input value={skipReason} onChange={(e) => setSkipReason(e.target.value)} placeholder="Причина пропуска" />
      </SlideOverDrawer>
    </div>
  );
}
