import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowLeft,
  BadgeCheck,
  Bed,
  Check,
  CheckCheck,
  Clock,
  ClockAlert,
  Coins,
  DoorOpen,
  FileCheck,
  Inbox,
  Loader2,
  MoreHorizontal,
  Play,
  Plus,
  ShieldAlert,
  Square,
  Stethoscope,
  Syringe,
  TriangleAlert,
  UserRound,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/auth-context";
import { Button } from "@/components/ui/button";
import { AnimalTypeIcon } from "@/components/clients/animal-type-icon";
import { animalTypeLabel } from "@/components/clients/animal-type-data";
import { formatClinicDateTime } from "@/lib/clinic-time";
import { cn } from "@/lib/utils";
import { AdmissionDrawers } from "./inpatient-drawers";
import {
  EmptyPanel,
  ObservationTypeIcon,
  OrderTypeIcon,
  StatusDot,
  api,
  careLabels,
  eventLabels,
  formatClinicTimeOnly,
  formatStayDuration,
  groupByDay,
  isolationLabels,
  labelOf,
  observationLabels,
  orderLabels,
  post,
  scheduleLabels,
  severityLabels,
  statusLabels,
  toLocalDateTimeInput,
  type Detail,
  type Navigate,
  type References,
} from "./inpatient-shared";

type WorkspaceTab = "schedule" | "observations" | "handover" | "history";

export function AdmissionWorkspace({ id, navigate }: { id: string; navigate: Navigate }) {
  const { user } = useAuth();
  const permissions = useMemo(() => new Set(user?.permissions || []), [user?.permissions]);

  const [data, setData] = useState<Detail | null>(null);
  const [refs, setRefs] = useState<References | null>(null);
  const [estimate, setEstimate] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<WorkspaceTab>("schedule");
  const [obsFilter, setObsFilter] = useState("all");
  const [obsView, setObsView] = useState<"trends" | "feed">("trends");
  const [dialog, setDialog] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<Record<string, string>>({});
  const [skipTarget, setSkipTarget] = useState<string | null>(null);
  const [skipReason, setSkipReason] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [detail, references] = await Promise.all([
        api<Detail>(`/api/inpatient/admissions/${id}`),
        api<References>("/api/inpatient/references"),
      ]);
      setData(detail);
      setRefs(references);
      if (permissions.has("hospital.billing")) {
        setEstimate(await api(`/api/inpatient/admissions/${id}/estimate`));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось загрузить госпитализацию");
    } finally {
      setLoading(false);
    }
  }, [id, permissions]);

  useEffect(() => {
    void load();
  }, [load]);

  const open = (kind: string, defaults: Record<string, string> = {}) => {
    setMenuOpen(false);
    setForm(defaults);
    setDialog(kind);
  };

  const act = async (kind: string) => {
    if (!data) return;
    setBusy(true);
    try {
      if (kind === "transfer") {
        await post(`/api/inpatient/admissions/${id}/transfer`, {
          placeId: form.placeId,
          at: form.at || new Date().toISOString(),
          reason: form.reason,
        });
      }
      if (kind === "responsible") {
        await post(`/api/inpatient/admissions/${id}/responsible`, {
          responsibleId: Number(form.responsibleId),
          reason: form.reason,
        });
      }
      if (kind === "handover") {
        await post(`/api/inpatient/admissions/${id}/handovers`, {
          recipientId: form.recipientId || null,
          conditionSummary: form.conditionSummary,
          risks: form.risks,
          changes: form.changes,
          pending: form.pending,
        });
      }
      if (kind === "order") {
        await post(`/api/inpatient/admissions/${id}/orders`, {
          orderType: form.orderType || "medication",
          title: form.title,
          instructions: form.instructions,
          medicationName: form.medicationName,
          doseValue: form.doseValue || null,
          doseUnit: form.doseUnit,
          route: form.route,
          serviceId: form.serviceId || null,
          serviceQuantity: form.serviceQuantity || 1,
          scheduleKind: form.scheduleKind || "one_time",
          startsAt: form.startsAt ? new Date(form.startsAt).toISOString() : new Date().toISOString(),
          endsAt: form.endsAt ? new Date(form.endsAt).toISOString() : null,
          intervalMinutes: form.intervalMinutes || null,
          localTimes: (form.localTimes || "")
            .split(",")
            .map((x) => x.trim())
            .filter(Boolean),
          priority: form.priority || "required",
          ownerId: form.ownerId || null,
        });
      }
      if (kind === "stop_order") {
        await post(`/api/inpatient/orders/${form.orderId}/stop`, {
          reason: form.reason,
        });
      }
      if (kind === "observation") {
        await post(`/api/inpatient/admissions/${id}/observations`, {
          observationType: form.observationType || "vitals",
          measuredAt: form.measuredAt ? new Date(form.measuredAt).toISOString() : new Date().toISOString(),
          temperature: form.temperature || null,
          heartRate: form.heartRate || null,
          respiratoryRate: form.respiratoryRate || null,
          spo2: form.spo2 || null,
          systolicPressure: form.systolicPressure || null,
          diastolicPressure: form.diastolicPressure || null,
          crtSeconds: form.crtSeconds || null,
          painScore: form.painScore || null,
          consciousness: form.consciousness || "",
          oxygenSupport: form.oxygenSupport || "",
          weight: form.weight || null,
          intakeKind: form.intakeKind,
          offeredAmount: form.offeredAmount || null,
          consumedAmount: form.consumedAmount || null,
          outputKind: form.outputKind,
          amount: form.amount || null,
          unit: form.unit,
          note: form.note,
          severity: form.severity || "normal",
          requiresDoctor: form.requiresDoctor === "yes",
        });
      }
      if (kind === "ready") {
        await post(`/api/inpatient/admissions/${id}/discharge-ready`, {
          overrideReason: form.overrideReason,
        });
      }
      if (kind === "discharge") {
        await post(`/api/inpatient/admissions/${id}/discharge`, {
          finalDiagnosis: form.finalDiagnosis,
          courseSummary: form.courseSummary,
          conditionAtDischarge: form.conditionAtDischarge,
          medications: form.medications,
          nutrition: form.nutrition,
          restrictions: form.restrictions,
          woundCare: form.woundCare,
          warningSigns: form.warningSigns,
          recommendations: form.recommendations,
          followUpAt: form.followUpAt ? new Date(form.followUpAt).toISOString() : null,
          outcome: form.outcome || "home",
          ownerInformed: form.ownerInformed === "yes",
        });
      }
      if (kind === "charges") {
        const res = await post<{ addedUnits: number }>(`/api/inpatient/admissions/${id}/charges/sync`, {});
        toast.success(
          res.addedUnits > 0
            ? `Начислено проживание (${res.addedUnits} ед.)`
            : "Все периоды проживания уже начислены",
        );
        setDialog(null);
        await load();
        return;
      }
      toast.success("Госпитализация обновлена");
      setDialog(null);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Не удалось выполнить действие");
    } finally {
      setBusy(false);
    }
  };

  const completeOccurrence = async (occurrenceId: string, status: "complete" | "skip", reasonOverride?: string) => {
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
          : { note: "Выполнено по назначению" },
      );
      toast.success(status === "skip" ? "Пропуск отмечен" : "Выполнение отмечено");
      setSkipTarget(null);
      setSkipReason("");
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Не удалось обновить назначение");
    } finally {
      setBusy(false);
    }
  };

  const triggerPrn = async (orderId: string) => {
    setBusy(true);
    try {
      const created = await post<{ id: string }>(`/api/inpatient/orders/${orderId}/prn`, {});
      await post(`/api/inpatient/occurrences/${created.id}/complete`, { note: "Выполнено по необходимости" });
      toast.success("Назначение по необходимости выполнено");
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Не удалось выполнить назначение");
    } finally {
      setBusy(false);
    }
  };

  const acknowledgeHandover = async (handoverId: string) => {
    setBusy(true);
    try {
      await post(`/api/inpatient/handovers/${handoverId}/acknowledge`, {});
      toast.success("Смена принята");
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Не удалось подтвердить передачу");
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-72 items-center justify-center gap-2 text-sm text-[#525866]">
        <Loader2 className="size-4 animate-spin" />
        Загружаем карту госпитализации...
      </div>
    );
  }

  if (error || !data) {
    return (
      <EmptyPanel
        title={error || "Госпитализация не найдена"}
        actions={
          <Button variant="outline" onClick={() => navigate("/hospital")}>
            Вернуться в стационар
          </Button>
        }
      />
    );
  }

  const a = data.admission;
  const active = ["admitted", "discharge_ready"].includes(a.status);
  const pendingOcc = data.occurrences.filter((o) => o.status === "scheduled");
  const overdueOcc = pendingOcc.filter((o) => o.scheduled_at && new Date(o.scheduled_at) < new Date());
  const activeOrders = data.orders.filter((o) => o.status === "active");
  const unackHandovers = data.handovers.filter((h) => !h.acknowledged_at);
  const flags = data.observations.filter(
    (o) => ["important", "critical"].includes(String(o.severity)) || Number(o.requires_doctor) === 1,
  );
  const latestFlag = flags[0];
  const vitalsRows = data.observations.filter((o) => o.observation_type === "vitals");
  const latestVitals = vitalsRows[0] || null;

  const statusTone = a.status === "admitted" ? "teal" : a.status === "discharge_ready" ? "danger" : "neutral";

  return (
    <div className="w-full space-y-5">
      {/* Row 1: Compact top bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate("/hospital")}
            className="h-8 border-[#E4E7EC] bg-white text-[#111318] hover:bg-[#F6F7F8]"
          >
            <ArrowLeft className="mr-1.5 size-3.5" />
            К стационару
          </Button>
          <div className="flex min-w-0 items-center gap-2.5">
            <h1 className="truncate font-heading text-[21px] font-semibold tracking-[-0.02em] text-[#111318]">
              {a.petName}
            </h1>
            <span className="text-sm text-[#868C98] tabular-nums">№{a.displayNumber}</span>
            <StatusDot tone={statusTone}>{labelOf(statusLabels, a.status)}</StatusDot>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {active && permissions.has("hospital.observe") ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => open("observation", { measuredAt: toLocalDateTimeInput() })}
              className="h-[34px] border-[#E4E7EC] bg-white text-[#111318] hover:bg-[#F6F7F8]"
            >
              <Activity className="mr-1.5 size-3.5" />
              Наблюдение
            </Button>
          ) : null}
          {active && permissions.has("hospital.orders.manage") ? (
            <Button
              size="sm"
              onClick={() => open("order", { startsAt: toLocalDateTimeInput() })}
              className="h-[34px] bg-[#111318] text-white hover:bg-[#232732]"
            >
              <Plus className="mr-1.5 size-3.5" />
              Назначить
            </Button>
          ) : null}
          {active ? (
            <div className="relative">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setMenuOpen((v) => !v)}
                className="h-[34px] w-[34px] border-[#E4E7EC] bg-white p-0 text-[#525866] hover:bg-[#F6F7F8] hover:text-[#111318]"
                aria-label="Дополнительные действия"
              >
                <MoreHorizontal className="size-4" />
              </Button>
              {menuOpen ? (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setMenuOpen(false)} />
                  <div className="absolute right-0 z-40 mt-1.5 w-56 rounded-xl border border-[#E4E7EC] bg-white p-1 shadow-sm">
                    {permissions.has("hospital.handover") ? (
                      <button
                        type="button"
                        onClick={() => open("handover")}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[#111318] hover:bg-[#F6F7F8]"
                      >
                        <Inbox className="size-3.5 text-[#525866]" />
                        Передать смену
                      </button>
                    ) : null}
                    {permissions.has("hospital.admissions.manage") ? (
                      <>
                        <button
                          type="button"
                          onClick={() => open("transfer")}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[#111318] hover:bg-[#F6F7F8]"
                        >
                          <DoorOpen className="size-3.5 text-[#525866]" />
                          Перевести в другое место
                        </button>
                        <button
                          type="button"
                          onClick={() => open("responsible", { responsibleId: String(a.responsibleId || "") })}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[#111318] hover:bg-[#F6F7F8]"
                        >
                          <UserRound className="size-3.5 text-[#525866]" />
                          Сменить врача
                        </button>
                      </>
                    ) : null}
                    {permissions.has("hospital.billing") ? (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          void act("charges");
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[#111318] hover:bg-[#F6F7F8]"
                      >
                        <Coins className="size-3.5 text-[#525866]" />
                        Начислить проживание
                      </button>
                    ) : null}
                  </div>
                </>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {/* Strict 2-column v3 grid: sticky left summary (320px) + right workspace */}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
        {/* Left sticky summary column */}
        <aside className="space-y-4 lg:sticky lg:top-20">
          <div className="divide-y divide-[#EEF0F3] overflow-hidden rounded-xl border border-[#E4E7EC] bg-white">
            {/* Patient identity */}
            <div className="p-4">
              <div className="flex items-start gap-3">
                <AnimalTypeIcon type={a.petType} className="size-11 shrink-0" iconClassName="size-6" />
                <div className="min-w-0">
                  <button
                    type="button"
                    onClick={() => navigate(`/pets/${a.petId}`)}
                    className="block truncate font-heading text-base font-semibold text-[#111318] hover:text-[#0F766E]"
                  >
                    {a.petName}
                  </button>
                  <p className="truncate text-xs text-[#525866]">
                    {animalTypeLabel(a.petType)}
                    {a.petBreed ? ` · ${a.petBreed}` : ""}
                  </p>
                  <button
                    type="button"
                    onClick={() => navigate(`/clients/${a.clientId}`)}
                    className="mt-1 block truncate text-xs text-[#0F766E] hover:underline"
                  >
                    {a.clientName}
                  </button>
                </div>
              </div>
            </div>

            {/* Placement & Care */}
            <div className="space-y-2.5 p-4 text-xs">
              <div className="flex items-start justify-between gap-3">
                <span className="shrink-0 text-[#868C98]">Размещение</span>
                <div className="min-w-0 text-right">
                  <p className="font-medium text-[#111318]">{a.currentPlaceName || "—"}</p>
                  {a.currentWardName ? <p className="text-[11px] text-[#868C98]">{a.currentWardName}</p> : null}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#868C98]">Врач</span>
                <div className="flex items-center gap-1.5">
                  <span className="truncate font-medium text-[#111318]">{a.doctorName || "Не назначен"}</span>
                  {active && permissions.has("hospital.admissions.manage") ? (
                    <button
                      type="button"
                      onClick={() => open("responsible", { responsibleId: String(a.responsibleId || "") })}
                      className="text-[11px] font-medium text-[#0F766E] hover:underline"
                    >
                      Сменить
                    </button>
                  ) : null}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#868C98]">Уровень ухода</span>
                <span
                  className={cn(
                    "font-medium",
                    a.careLevel === "intensive" ? "text-[#B42318]" : "text-[#111318]",
                  )}
                >
                  {labelOf(careLabels, a.careLevel)}
                </span>
              </div>
              {a.isolationMode && a.isolationMode !== "none" ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#868C98]">Изоляция</span>
                  <span className="inline-flex items-center gap-1 font-medium text-[#B42318]">
                    <ShieldAlert className="size-3" />
                    {labelOf(isolationLabels, a.isolationMode)}
                  </span>
                </div>
              ) : null}
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#868C98]">В стационаре</span>
                <span className="font-medium text-[#111318] tabular-nums">{formatStayDuration(a.admittedAt)}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#868C98]">Поступление</span>
                <span className="text-[#525866] tabular-nums">{formatClinicDateTime(a.admittedAt)}</span>
              </div>
              {a.expectedDischargeAt ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#868C98]">План выписки</span>
                  <span className="text-[#525866] tabular-nums">{formatClinicDateTime(a.expectedDischargeAt)}</span>
                </div>
              ) : null}
            </div>

            {/* Diagnosis & Reason */}
            {(a.diagnosisSummary || a.reason) ? (
              <div className="space-y-1.5 p-4">
                <p className="text-[11px] font-medium text-[#868C98]">Диагноз и причина</p>
                {a.diagnosisSummary ? (
                  <p className="text-xs font-medium text-[#111318]">{a.diagnosisSummary}</p>
                ) : null}
                {a.reason ? <p className="text-xs text-[#525866]">{a.reason}</p> : null}
              </div>
            ) : null}

            {/* Latest vitals */}
            <div className="p-4">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-medium text-[#868C98]">Последние виталы</p>
                {latestVitals ? (
                  <span className="text-[11px] text-[#868C98] tabular-nums">
                    {formatClinicTimeOnly(latestVitals.measured_at)}
                  </span>
                ) : null}
              </div>
              {latestVitals ? (
                <div className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
                  {latestVitals.temperature != null ? (
                    <div>
                      <span className="text-[#868C98]">Температура</span>
                      <p className="font-semibold text-[#111318] tabular-nums">
                        {String(latestVitals.temperature).replace(".", ",")} °C
                      </p>
                    </div>
                  ) : null}
                  {latestVitals.heart_rate != null ? (
                    <div>
                      <span className="text-[#868C98]">ЧСС</span>
                      <p className="font-semibold text-[#111318] tabular-nums">{latestVitals.heart_rate} уд/мин</p>
                    </div>
                  ) : null}
                  {latestVitals.respiratory_rate != null ? (
                    <div>
                      <span className="text-[#868C98]">ЧДД</span>
                      <p className="font-semibold text-[#111318] tabular-nums">{latestVitals.respiratory_rate} /мин</p>
                    </div>
                  ) : null}
                  {latestVitals.spo2 != null ? (
                    <div>
                      <span className="text-[#868C98]">SpO₂</span>
                      <p className="font-semibold text-[#111318] tabular-nums">{latestVitals.spo2}%</p>
                    </div>
                  ) : null}
                  {latestVitals.weight != null ? (
                    <div>
                      <span className="text-[#868C98]">Вес</span>
                      <p className="font-semibold text-[#111318] tabular-nums">
                        {String(latestVitals.weight).replace(".", ",")} кг
                      </p>
                    </div>
                  ) : null}
                </div>
              ) : (
                <p className="mt-1.5 text-xs text-[#868C98]">Замеров ещё нет</p>
              )}
            </div>

            {/* Clinical alerts */}
            {(overdueOcc.length > 0 || latestFlag) ? (
              <div className="space-y-2 bg-[#FEF3F2]/60 p-4">
                {overdueOcc.length > 0 ? (
                  <div className="flex items-center gap-1.5 text-xs font-medium text-[#B42318]">
                    <ClockAlert className="size-3.5 shrink-0" />
                    Просрочено назначений: {overdueOcc.length}
                  </div>
                ) : null}
                {latestFlag ? (
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-[#B42318]">
                      <TriangleAlert className="size-3.5 shrink-0" />
                      {labelOf(severityLabels, latestFlag.severity)}
                      {Number(latestFlag.requires_doctor) === 1 ? " · нужен врач" : ""}
                    </div>
                    {latestFlag.note ? (
                      <p className="line-clamp-2 text-xs text-[#525866]">{latestFlag.note}</p>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* Financial estimate */}
            {estimate ? (
              <div className="space-y-2 p-4">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-[#868C98]">Текущая оценка</span>
                  <span className="font-heading text-base font-semibold text-[#111318] tabular-nums">
                    {Number(estimate.currentTotal || 0).toLocaleString("ru-RU")} ₽
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs text-[#525866] tabular-nums">
                  <span>Проживание ({estimate.accommodation?.units || 0} ед.)</span>
                  <span>{Number(estimate.accommodation?.total || 0).toLocaleString("ru-RU")} ₽</span>
                </div>
                <div className="flex items-center justify-between text-xs text-[#525866] tabular-nums">
                  <span>Услуги по назначениям</span>
                  <span>{Number(estimate.performedServices || 0).toLocaleString("ru-RU")} ₽</span>
                </div>
                {active && permissions.has("hospital.billing") && a.invoiceId ? (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => void act("charges")}
                    className="mt-1 h-8 w-full border-[#E4E7EC] bg-white text-xs text-[#111318] hover:bg-[#F6F7F8]"
                  >
                    <Coins className="mr-1.5 size-3.5" />
                    Начислить в счёт №{a.invoiceId}
                  </Button>
                ) : null}
              </div>
            ) : null}

            {/* Discharge CTA */}
            {active && permissions.has("hospital.discharge") ? (
              <div className="bg-[#FAFBFB] p-4">
                {a.status === "admitted" ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => open("ready")}
                    className="h-9 w-full border-[#E4E7EC] bg-white text-xs font-medium text-[#111318] hover:bg-[#F6F7F8]"
                  >
                    <CheckCheck className="mr-1.5 size-3.5 text-[#0F766E]" />
                    Отметить готовым к выписке
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    onClick={() => open("discharge", { finalDiagnosis: a.diagnosisSummary || "", ownerInformed: "yes" })}
                    className="h-9 w-full bg-[#0F766E] text-xs font-medium text-white hover:bg-[#0D625B]"
                  >
                    <FileCheck className="mr-1.5 size-3.5" />
                    Оформить выписку
                  </Button>
                )}
              </div>
            ) : null}
          </div>
        </aside>

        {/* Right workspace column */}
        <section className="min-w-0 space-y-4">
          {/* Segmented tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex max-w-full overflow-x-auto rounded-lg bg-[#ECEEF2] p-0.5">
              {(
                [
                  { id: "schedule", label: "Лист выполнения", count: pendingOcc.length },
                  { id: "observations", label: "Наблюдения", count: data.observations.length },
                  { id: "handover", label: "Передачи", count: unackHandovers.length, alert: unackHandovers.length > 0 },
                  { id: "history", label: "История и выписка", count: 0 },
                ] as const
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
                  {item.count > 0 ? (
                    <span
                      className={cn(
                        "rounded px-1.5 py-0.5 text-[10px] font-semibold tabular-nums",
                        "alert" in item && item.alert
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

          {/* TAB: Лист выполнения */}
          {tab === "schedule" ? (
            <div className="space-y-4">
              {/* Active orders bar (including PRN and Stop actions) */}
              {activeOrders.length > 0 ? (
                <div className="overflow-hidden rounded-xl border border-[#E4E7EC] bg-white">
                  <div className="flex items-center justify-between border-b border-[#EEF0F3] bg-[#FAFBFB] px-4 py-2.5">
                    <h2 className="text-xs font-semibold text-[#111318]">
                      Активные назначения ({activeOrders.length})
                    </h2>
                  </div>
                  <div className="divide-y divide-[#EEF0F3]">
                    {activeOrders.map((ord) => (
                      <div key={ord.id} className="flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex min-w-0 flex-1 items-start gap-2.5">
                          <span className="mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-lg border border-[#EEF0F3] bg-[#FAFBFB] text-[#525866]">
                            <OrderTypeIcon type={ord.order_type} className="size-3.5" />
                          </span>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-medium text-[#111318]">{ord.title}</span>
                              <span className="text-xs text-[#868C98]">
                                {labelOf(orderLabels, ord.order_type)} · {labelOf(scheduleLabels, ord.schedule_kind)}
                              </span>
                            </div>
                            <p className="mt-0.5 text-xs text-[#525866]">
                              {[
                                ord.medication_name,
                                ord.dose_value != null ? `${ord.dose_value} ${ord.dose_unit || ""}`.trim() : "",
                                ord.route,
                                ord.instructions,
                              ]
                                .filter(Boolean)
                                .join(" · ") || "Без дополнительных указаний"}
                            </p>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {active && ord.schedule_kind === "prn" && permissions.has("hospital.execute") ? (
                            <Button
                              size="sm"
                              disabled={busy}
                              onClick={() => void triggerPrn(ord.id)}
                              className="h-8 bg-[#0F766E] text-xs text-white hover:bg-[#0D625B]"
                            >
                              <Play className="mr-1 size-3" />
                              Выполнить сейчас
                            </Button>
                          ) : null}
                          {active && permissions.has("hospital.orders.manage") ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              onClick={() => open("stop_order", { orderId: ord.id, orderTitle: ord.title })}
                              className="h-8 border-[#E4E7EC] bg-white text-xs text-[#525866] hover:border-[#FECACA] hover:bg-[#FEF3F2] hover:text-[#B42318]"
                            >
                              <Square className="mr-1 size-3" />
                              Остановить
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {/* Scheduled & historical occurrences */}
              {data.occurrences.length === 0 ? (
                <EmptyPanel
                  title="Плановых выполнений пока нет"
                  description="Создайте назначение с расписанием, чтобы оно появилось в листе выполнения."
                  actions={
                    active && permissions.has("hospital.orders.manage") ? (
                      <Button
                        size="sm"
                        onClick={() => open("order", { startsAt: toLocalDateTimeInput() })}
                        className="bg-[#111318] text-white hover:bg-[#232732]"
                      >
                        <Syringe className="mr-1.5 size-3.5" />
                        Добавить назначение
                      </Button>
                    ) : null
                  }
                />
              ) : (
                groupByDay(data.occurrences, (o) => (o.scheduled_at ? String(o.scheduled_at) : null)).map((group) => (
                  <div key={group.key} className="overflow-hidden rounded-xl border border-[#E4E7EC] bg-white">
                    <div className="border-b border-[#EEF0F3] bg-[#FAFBFB] px-4 py-2">
                      <h3 className="text-xs font-semibold text-[#525866]">{group.label}</h3>
                    </div>
                    <div className="divide-y divide-[#EEF0F3]">
                      {group.items.map((item) => {
                        const overdue =
                          item.status === "scheduled" &&
                          item.scheduled_at &&
                          new Date(item.scheduled_at) < new Date();
                        const tone =
                          item.status === "completed"
                            ? "teal"
                            : item.status === "skipped" || overdue
                              ? "danger"
                              : "neutral";
                        return (
                          <div
                            key={item.id}
                            className={cn(
                              "grid grid-cols-1 items-center gap-3 px-4 py-3 md:grid-cols-[110px_minmax(0,1fr)_130px_auto]",
                              overdue && "bg-[#FEF3F2]/40",
                            )}
                          >
                            <div className="flex items-center gap-1.5 text-xs font-medium text-[#111318] tabular-nums">
                              <Clock className={cn("size-3.5", overdue ? "text-[#B42318]" : "text-[#868C98]")} />
                              <span>{item.scheduled_at ? formatClinicTimeOnly(item.scheduled_at) : "По необходимости"}</span>
                            </div>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-medium text-[#111318]">{item.title}</span>
                                <span className="text-xs text-[#868C98]">{labelOf(orderLabels, item.order_type)}</span>
                              </div>
                              {item.result_note ? (
                                <p className="mt-0.5 text-xs text-[#525866]">
                                  {item.result_note}
                                  {item.completed_by_name ? ` · ${item.completed_by_name}` : ""}
                                </p>
                              ) : null}
                              {item.deviation_reason ? (
                                <p className="mt-0.5 text-xs text-[#B42318]">{item.deviation_reason}</p>
                              ) : null}
                            </div>
                            <div>
                              <StatusDot tone={tone}>
                                {overdue ? "Просрочено" : labelOf(statusLabels, item.status)}
                              </StatusDot>
                            </div>
                            <div className="flex items-center justify-end gap-1.5">
                              {item.status === "scheduled" && active && permissions.has("hospital.execute") ? (
                                <>
                                  <Button
                                    size="sm"
                                    disabled={busy}
                                    onClick={() => void completeOccurrence(item.id, "complete")}
                                    className="h-7 bg-[#111318] px-2.5 text-xs text-white hover:bg-[#232732]"
                                  >
                                    <Check className="mr-1 size-3" />
                                    Выполнить
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    disabled={busy}
                                    onClick={() => void completeOccurrence(item.id, "skip")}
                                    className="h-7 border-[#E4E7EC] bg-white px-2 text-xs text-[#525866] hover:bg-[#F6F7F8]"
                                  >
                                    <X className="size-3" />
                                  </Button>
                                </>
                              ) : null}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>
          ) : null}

          {/* TAB: Наблюдения (Тренды | Лента) */}
          {tab === "observations" ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E4E7EC] bg-white px-3 py-2">
                <div className="flex flex-wrap items-center gap-1">
                  {[{ value: "all", label: "Все" }, ...Object.entries(observationLabels).map(([value, label]) => ({ value, label }))].map(
                    (item) => (
                      <button
                        key={item.value}
                        type="button"
                        onClick={() => {
                          setObsFilter(item.value);
                          if (item.value !== "all" && item.value !== "vitals") setObsView("feed");
                        }}
                        className={cn(
                          "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                          obsFilter === item.value
                            ? "bg-[#111318] text-white"
                            : "text-[#525866] hover:bg-[#F6F7F8] hover:text-[#111318]",
                        )}
                      >
                        {item.label}
                      </button>
                    ),
                  )}
                </div>
                <div className="inline-flex rounded-lg bg-[#ECEEF2] p-0.5">
                  <button
                    type="button"
                    onClick={() => setObsView("trends")}
                    className={cn(
                      "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                      obsView === "trends" ? "bg-white text-[#111318]" : "text-[#525866]",
                    )}
                  >
                    Динамика виталов
                  </button>
                  <button
                    type="button"
                    onClick={() => setObsView("feed")}
                    className={cn(
                      "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                      obsView === "feed" ? "bg-white text-[#111318]" : "text-[#525866]",
                    )}
                  >
                    Лента
                  </button>
                </div>
              </div>

              {data.observations.length === 0 ? (
                <EmptyPanel
                  title="Наблюдений пока нет"
                  description="Фиксируйте жизненные показатели, питание, диурез и сестринские заметки."
                  actions={
                    active && permissions.has("hospital.observe") ? (
                      <Button
                        size="sm"
                        onClick={() => open("observation", { measuredAt: toLocalDateTimeInput() })}
                        className="bg-[#111318] text-white hover:bg-[#232732]"
                      >
                        <Activity className="mr-1.5 size-3.5" />
                        Добавить наблюдение
                      </Button>
                    ) : null
                  }
                />
              ) : obsView === "trends" && (obsFilter === "all" || obsFilter === "vitals") ? (
                vitalsRows.length === 0 ? (
                  <EmptyPanel title="Замеров витальных показателей пока нет" description="Переключитесь на «Ленту» или добавьте замер виталов." />
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-[#E4E7EC] bg-white">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[#EEF0F3] bg-[#FAFBFB] text-[#868C98]">
                          <th className="px-4 py-2.5 font-medium">Время</th>
                          <th className="px-3 py-2.5 font-medium">T, °C</th>
                          <th className="px-3 py-2.5 font-medium">ЧСС</th>
                          <th className="px-3 py-2.5 font-medium">ЧДД</th>
                          <th className="px-3 py-2.5 font-medium">SpO₂</th>
                          <th className="px-3 py-2.5 font-medium">Вес, кг</th>
                          <th className="px-3 py-2.5 font-medium">АД / СНК</th>
                          <th className="px-4 py-2.5 font-medium">Примечание</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EEF0F3]">
                        {vitalsRows.map((row) => {
                          const isAlert = row.severity !== "normal" || Number(row.requires_doctor) === 1;
                          return (
                            <tr key={row.id} className={cn(isAlert && "bg-[#FEF3F2]/50")}>
                              <td className="whitespace-nowrap px-4 py-2.5 font-medium text-[#111318] tabular-nums">
                                <div>{formatClinicDateTime(row.measured_at)}</div>
                                <div className="text-[11px] font-normal text-[#868C98]">{row.author_name}</div>
                              </td>
                              <td className="whitespace-nowrap px-3 py-2.5 font-semibold text-[#111318] tabular-nums">
                                {row.temperature != null ? String(row.temperature).replace(".", ",") : "—"}
                              </td>
                              <td className="whitespace-nowrap px-3 py-2.5 text-[#111318] tabular-nums">
                                {row.heart_rate != null ? row.heart_rate : "—"}
                              </td>
                              <td className="whitespace-nowrap px-3 py-2.5 text-[#111318] tabular-nums">
                                {row.respiratory_rate != null ? row.respiratory_rate : "—"}
                              </td>
                              <td className="whitespace-nowrap px-3 py-2.5 text-[#111318] tabular-nums">
                                {row.spo2 != null ? `${row.spo2}%` : "—"}
                              </td>
                              <td className="whitespace-nowrap px-3 py-2.5 text-[#111318] tabular-nums">
                                {row.weight != null ? String(row.weight).replace(".", ",") : "—"}
                              </td>
                              <td className="whitespace-nowrap px-3 py-2.5 text-[#525866] tabular-nums">
                                {row.systolic_pressure != null
                                  ? `${row.systolic_pressure}/${row.diastolic_pressure ?? "—"}`
                                  : row.crt_seconds != null
                                    ? `СНК ${row.crt_seconds}с`
                                    : "—"}
                              </td>
                              <td className="px-4 py-2.5 text-[#525866]">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {isAlert ? (
                                    <StatusDot tone="danger">
                                      {Number(row.requires_doctor) === 1
                                        ? "Нужен врач"
                                        : labelOf(severityLabels, row.severity)}
                                    </StatusDot>
                                  ) : null}
                                  <span>{row.note || "—"}</span>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )
              ) : (
                groupByDay(
                  data.observations.filter((o) => obsFilter === "all" || o.observation_type === obsFilter),
                  (o) => (o.measured_at ? String(o.measured_at) : null),
                ).map((group) => (
                  <div key={group.key} className="overflow-hidden rounded-xl border border-[#E4E7EC] bg-white">
                    <div className="border-b border-[#EEF0F3] bg-[#FAFBFB] px-4 py-2">
                      <h3 className="text-xs font-semibold text-[#525866]">{group.label}</h3>
                    </div>
                    <div className="divide-y divide-[#EEF0F3]">
                      {group.items.map((item) => {
                        const isAlert = item.severity !== "normal" || Number(item.requires_doctor) === 1;
                        return (
                          <div key={item.id} className={cn("space-y-2 px-4 py-3", isAlert && "bg-[#FEF3F2]/40")}>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <ObservationTypeIcon type={item.observation_type} className="size-3.5 text-[#525866]" />
                                <span className="text-sm font-medium text-[#111318]">
                                  {labelOf(observationLabels, item.observation_type)}
                                </span>
                                {item.severity !== "normal" ? (
                                  <StatusDot tone="danger">{labelOf(severityLabels, item.severity)}</StatusDot>
                                ) : null}
                                {Number(item.requires_doctor) === 1 ? (
                                  <StatusDot tone="danger">Нужен врач</StatusDot>
                                ) : null}
                              </div>
                              <span className="text-xs text-[#868C98] tabular-nums">
                                {formatClinicDateTime(item.measured_at)} · {item.author_name}
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#111318] tabular-nums">
                              {item.temperature != null ? <span>T: <b>{String(item.temperature).replace(".", ",")} °C</b></span> : null}
                              {item.heart_rate != null ? <span>ЧСС: <b>{item.heart_rate} уд/мин</b></span> : null}
                              {item.respiratory_rate != null ? <span>ЧДД: <b>{item.respiratory_rate} /мин</b></span> : null}
                              {item.spo2 != null ? <span>SpO₂: <b>{item.spo2}%</b></span> : null}
                              {item.weight != null ? <span>Вес: <b>{String(item.weight).replace(".", ",")} кг</b></span> : null}
                              {item.intake_kind ? (
                                <span>
                                  Питание ({item.intake_kind}):{" "}
                                  <b>
                                    предл. {item.offered_amount ?? "—"} / потреб. {item.consumed_amount ?? "—"}
                                  </b>
                                </span>
                              ) : null}
                              {item.output_kind ? (
                                <span>
                                  Выделения ({item.output_kind}):{" "}
                                  <b>
                                    {item.amount ?? "—"} {item.unit || ""}
                                  </b>
                                </span>
                              ) : null}
                            </div>
                            {item.note ? <p className="whitespace-pre-wrap text-xs text-[#525866]">{item.note}</p> : null}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>
          ) : null}

          {/* TAB: Передачи смены */}
          {tab === "handover" ? (
            data.handovers.length === 0 ? (
              <EmptyPanel
                title="Передач смены пока нет"
                description="Зафиксируйте сводку состояния и риски для дежурного врача следующей смены."
                actions={
                  active && permissions.has("hospital.handover") ? (
                    <Button size="sm" onClick={() => open("handover")} className="bg-[#111318] text-white hover:bg-[#232732]">
                      <Inbox className="mr-1.5 size-3.5" />
                      Передать смену
                    </Button>
                  ) : null
                }
              />
            ) : (
              <div className="divide-y divide-[#EEF0F3] overflow-hidden rounded-xl border border-[#E4E7EC] bg-white">
                {data.handovers.map((item) => (
                  <div key={item.id} className="space-y-2 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="text-sm font-semibold text-[#111318]">{item.author_name}</span>
                        {item.recipient_name ? (
                          <span className="text-xs text-[#525866]">→ {item.recipient_name}</span>
                        ) : (
                          <span className="text-xs text-[#868C98]">→ Вся смена</span>
                        )}
                        {item.acknowledged_at ? (
                          <StatusDot tone="teal">
                            Принята{item.acknowledged_name ? ` · ${item.acknowledged_name}` : ""}
                          </StatusDot>
                        ) : (
                          <StatusDot tone="danger">Ожидает подтверждения</StatusDot>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-[#868C98] tabular-nums">{formatClinicDateTime(item.created_at)}</span>
                        {!item.acknowledged_at && active && permissions.has("hospital.handover") ? (
                          <Button
                            size="sm"
                            disabled={busy}
                            onClick={() => void acknowledgeHandover(item.id)}
                            className="h-7 bg-[#0F766E] px-2.5 text-xs text-white hover:bg-[#0D625B]"
                          >
                            <BadgeCheck className="mr-1 size-3.5" />
                            Принять смену
                          </Button>
                        ) : null}
                      </div>
                    </div>
                    <p className="whitespace-pre-wrap text-sm text-[#111318]">{item.condition_summary}</p>
                    {item.risks ? (
                      <p className="text-xs text-[#B42318]">
                        <span className="font-semibold">Риски:</span> {item.risks}
                      </p>
                    ) : null}
                    {item.changes ? (
                      <p className="text-xs text-[#525866]">
                        <span className="font-semibold text-[#111318]">Изменения:</span> {item.changes}
                      </p>
                    ) : null}
                    {item.pending ? (
                      <p className="text-xs text-[#525866]">
                        <span className="font-semibold text-[#111318]">Ожидается:</span> {item.pending}
                      </p>
                    ) : null}
                  </div>
                ))}
              </div>
            )
          ) : null}

          {/* TAB: История и выписка */}
          {tab === "history" ? (
            <div className="space-y-4">
              {data.discharges.length > 0 ? (
                <div className="divide-y divide-[#EEF0F3] overflow-hidden rounded-xl border border-[#CCFBF1] bg-[#F5FAF9]">
                  {data.discharges.map((d) => (
                    <div key={d.id} className="space-y-2 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0F766E]">
                          <FileCheck className="size-4" />
                          Выписка · версия {d.version}
                        </span>
                        <span className="text-xs text-[#525866] tabular-nums">{formatClinicDateTime(d.created_at)}</span>
                      </div>
                      <p className="text-sm font-medium text-[#111318]">{d.final_diagnosis}</p>
                      <p className="text-xs text-[#525866]">{d.course_summary}</p>
                      {d.recommendations ? (
                        <p className="text-xs text-[#111318]">
                          <span className="font-semibold">Рекомендации:</span> {d.recommendations}
                        </p>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : null}

              <div className="overflow-hidden rounded-xl border border-[#E4E7EC] bg-white">
                <div className="border-b border-[#EEF0F3] bg-[#FAFBFB] px-4 py-2.5">
                  <h3 className="text-xs font-semibold text-[#111318]">История размещений</h3>
                </div>
                <div className="divide-y divide-[#EEF0F3]">
                  {data.placements.map((item) => (
                    <div key={item.id} className="flex items-start gap-3 px-4 py-3 text-xs">
                      <span className="mt-0.5 text-[#525866]">
                        {item.event_type === "transfer" ? <DoorOpen className="size-4" /> : <Bed className="size-4" />}
                      </span>
                      <div className="min-w-0">
                        <p className="font-medium text-[#111318]">
                          {labelOf(eventLabels, item.event_type)}: {item.ward_name} · {item.place_name}
                        </p>
                        <p className="mt-0.5 text-[#868C98] tabular-nums">
                          {formatClinicDateTime(item.started_at)}
                          {item.ended_at ? ` — ${formatClinicDateTime(item.ended_at)}` : " — сейчас"} ·{" "}
                          {item.actor_name || "Сотрудник"}
                        </p>
                        {item.reason ? <p className="mt-1 text-[#525866]">{item.reason}</p> : null}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {data.responsibleHistory.length > 0 ? (
                <div className="overflow-hidden rounded-xl border border-[#E4E7EC] bg-white">
                  <div className="border-b border-[#EEF0F3] bg-[#FAFBFB] px-4 py-2.5">
                    <h3 className="text-xs font-semibold text-[#111318]">История ответственных врачей</h3>
                  </div>
                  <div className="divide-y divide-[#EEF0F3]">
                    {data.responsibleHistory.map((item) => (
                      <div key={item.id} className="flex items-start gap-3 px-4 py-3 text-xs">
                        <Stethoscope className="mt-0.5 size-4 text-[#525866]" />
                        <div className="min-w-0">
                          <p className="font-medium text-[#111318]">
                            {item.from_name ? `${item.from_name} → ` : ""}
                            {item.to_name}
                          </p>
                          <p className="mt-0.5 text-[#868C98] tabular-nums">
                            {formatClinicDateTime(item.created_at)}
                            {item.reason ? ` · ${item.reason}` : ""}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </section>
      </div>

      <AdmissionDrawers
        dialog={dialog}
        onClose={() => setDialog(null)}
        form={form}
        setForm={setForm}
        refs={refs}
        branchId={Number(a.branchId)}
        busy={busy}
        onSubmit={(kind) => void act(kind)}
        skipTarget={skipTarget}
        skipReason={skipReason}
        setSkipReason={setSkipReason}
        onCloseSkip={() => {
          setSkipTarget(null);
          setSkipReason("");
        }}
        onConfirmSkip={() => skipTarget && void completeOccurrence(skipTarget, "skip", skipReason)}
      />
    </div>
  );
}
