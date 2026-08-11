import { useCallback, useEffect, useState } from "react";
import { addDays, format } from "date-fns";
import {
  ArchiveRestore,
  Ban,
  CalendarClock,
  CheckCircle2,
  Circle,
  FlaskConical,
  ListPlus,
  Loader2,
  Pencil,
  Plus,
  ReceiptText,
  ShieldAlert,
  Star,
} from "lucide-react";
import { toast } from "sonner";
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
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { SurgeryProtocolPanel } from "@/components/medical/surgery-protocol-panel";
import { ClinicalProtocolsPanel } from "@/components/medical/clinical-protocols-panel";

interface EpisodeData {
  episode: { id: string; status: string; appointmentStatus: string };
  readiness: {
    completed: number;
    total: number;
    steps: Array<{ code: string; label: string; complete: boolean }>;
  };
  medicalRecord: { id: number; status: string } | null;
  clinicalItems: Array<{
    id: number;
    itemType: string;
    name: string;
    status: string;
  }>;
  structuredDiagnoses: Array<{
    id: string;
    diagnosisId: string;
    code: string;
    label: string;
    status: "preliminary" | "confirmed";
    clinicalNote: string;
    catalogStatus: "active" | "deactivated";
  }>;
  diagnosisCatalog: DiagnosisCatalogItem[];
  performedServices: Array<{
    id: number;
    name: string;
    quantity: number;
    total: number;
    invoiceId: number;
  }>;
  invoices: Array<{
    id: number;
    status: string;
    amount: number;
    paidAmount: number;
  }>;
  controls: Array<{
    actionType: string;
    entityType: string;
    entityId: number;
    createdAt: string;
  }>;
  services: Array<{
    id: number;
    name: string;
    serviceGroup: string;
    price: number;
  }>;
  assignees: Array<{ id: number; name: string; role: string }>;
  treatmentPlans: TreatmentPlan[];
  laboratoryOrders: Array<{
    id: string;
    displayStatus: string;
    priority: string;
    providerName: string;
    invoiceId: number | null;
    criticalPending: boolean;
    tests: Array<{ id: string; name: string; status: string }>;
    samples: Array<{ id: string; barcode: string; status: string }>;
  }>;
  capabilities: {
    canBillServices: boolean;
    canCreateControl: boolean;
    canWriteMedical: boolean;
    canViewDiagnoses: boolean;
    canUseDiagnoses: boolean;
    canManageDiagnosisCatalog: boolean;
    canViewTreatmentPlans: boolean;
    canManageTreatmentPlans: boolean;
    canViewLaboratory: boolean;
    canOrderLaboratory: boolean;
    canViewSurgery: boolean;
    canManageSurgery: boolean;
    canManageSurgeryMaterials: boolean;
    canCompleteSurgery: boolean;
    canViewClinicalProtocols: boolean;
    canViewClinicalSafety: boolean;
  };
}

interface ClinicalSafetyWarning {
  fingerprint: string;
  code: string;
  ruleVersion: number;
  severity: "critical" | "warning";
  title: string;
  explanation: string;
  sources: Array<{ object: string; id: string | number; field: string }>;
  facts: Record<string, unknown>;
  decision: null | { decision: "acknowledged" | "overridden"; reason: string; createdAt: string; actorName: string };
}

interface ClinicalSafetyData {
  warnings: ClinicalSafetyWarning[];
  counts: { total: number; critical: number; unresolved: number };
  capabilities: { canDecide: boolean; locked: boolean };
}

const clinicalSafetySourceLabels: Record<string, string> = {
  pet_medical_condition: "клинические особенности пациента",
  medical_record_item: "активные назначения",
  medical_record: "измерения веса",
  laboratory_report: "лабораторные результаты",
  laboratory_result: "лабораторные показатели",
};

function clinicalSafetySourcesLabel(sources: ClinicalSafetyWarning["sources"]) {
  const labels = [...new Set(sources.map((source) => clinicalSafetySourceLabels[source.object]).filter(Boolean))];
  return labels.length ? labels.join(" и ") : "структурированные данные клинического эпизода";
}

interface LaboratoryCatalog {
  providers: Array<{ id: string; name: string }>;
  tests: Array<{
    id: string;
    name: string;
    specimenType: string;
    container: string;
    turnaroundMinutes: number;
    serviceId: number | null;
  }>;
}

interface TreatmentPlan {
  id: string;
  problem: string;
  goal: string;
  ownerId: number;
  ownerName: string;
  status: "active" | "completed" | "deviated";
  plannedCost: number;
  actualCost: number;
  interventions: Array<{
    id: string;
    description: string;
    schedule: string;
    dueAt: string | null;
    ownerId: number;
    ownerName: string;
    priority: "required" | "recommended" | "optional";
    plannedCost: number;
    actualCost: number | null;
    status: "planned" | "in_progress" | "completed" | "deviated";
    deviationReason: string;
  }>;
}

interface DiagnosisCatalogItem {
  id: string;
  code: string;
  label: string;
  synonyms: string[];
  speciesScope: string[];
  status: "active" | "deactivated";
  favorite: boolean;
}

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", ...options });
  const body = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(body.error || "Не удалось выполнить действие");
  return body;
}

const money = (value: number) =>
  new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency: "RUB",
    maximumFractionDigits: 2,
  }).format(value || 0);
const itemLabels: Record<string, string> = {
  diagnosis: "Диагноз",
  prescription: "Назначение",
  procedure: "Процедура",
  medication: "Препарат",
};
const priorityLabels = {
  required: "Необходимо",
  recommended: "Желательно",
  optional: "Опционально",
} as const;
const diagnosisStatusLabels = {
  preliminary: "Предварительный",
  confirmed: "Подтверждённый",
} as const;
const invoiceStatusLabels: Record<string, string> = {
  draft: "Черновик, оплата не проведена",
  open: "Выставлен",
  partial: "Оплачен частично",
  paid: "Оплачен",
  overdue: "Просрочен",
  cancelled: "Отменён",
};
const laboratoryStatusLabels: Record<string, string> = {
  ordered: "Назначено",
  collected: "Проба взята",
  sent: "Отправлено",
  in_progress: "В работе",
  ready: "Готово к проверке",
  confirmed: "Подтверждено",
  cancelled: "Отменено",
};

export function ClinicalEpisodePanel({
  appointmentId,
  revision = 0,
}: {
  appointmentId: number;
  revision?: number;
}) {
  const [data, setData] = useState<EpisodeData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [serviceId, setServiceId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [itemType, setItemType] = useState("prescription");
  const [itemName, setItemName] = useState("");
  const [itemDetails, setItemDetails] = useState("");
  const [diagnosisSearch, setDiagnosisSearch] = useState("");
  const [diagnosisId, setDiagnosisId] = useState("");
  const [diagnosisStatus, setDiagnosisStatus] = useState<
    "preliminary" | "confirmed"
  >("preliminary");
  const [diagnosisNote, setDiagnosisNote] = useState("");
  const [catalogItems, setCatalogItems] = useState<DiagnosisCatalogItem[]>([]);
  const [catalogEditingId, setCatalogEditingId] = useState<string | null>(null);
  const [catalogCode, setCatalogCode] = useState("");
  const [catalogLabel, setCatalogLabel] = useState("");
  const [catalogSynonyms, setCatalogSynonyms] = useState("");
  const [catalogSpecies, setCatalogSpecies] = useState<string[]>(["all"]);
  const [showCatalogEditor, setShowCatalogEditor] = useState(false);
  const [catalogStatusTarget, setCatalogStatusTarget] =
    useState<DiagnosisCatalogItem | null>(null);
  const [controlKind, setControlKind] = useState("follow_up");
  const [reason, setReason] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  const [dueFrom, setDueFrom] = useState(() =>
    format(addDays(new Date(), 7), "yyyy-MM-dd'T'10:00"),
  );
  const [dueTo, setDueTo] = useState(() =>
    format(addDays(new Date(), 14), "yyyy-MM-dd'T'18:00"),
  );
  const [planProblem, setPlanProblem] = useState("");
  const [planGoal, setPlanGoal] = useState("");
  const [planIntervention, setPlanIntervention] = useState("");
  const [planSchedule, setPlanSchedule] = useState("");
  const [planOwnerId, setPlanOwnerId] = useState("");
  const [planPriority, setPlanPriority] = useState<
    "required" | "recommended" | "optional"
  >("required");
  const [planCost, setPlanCost] = useState("0");
  const [planDueAt, setPlanDueAt] = useState("");
  const [addingToPlanId, setAddingToPlanId] = useState<string | null>(null);
  const [checkpointTarget, setCheckpointTarget] = useState<{
    planId: string;
    interventionId: string;
    status: "in_progress" | "completed" | "deviated";
  } | null>(null);
  const [actualCost, setActualCost] = useState("0");
  const [deviationReason, setDeviationReason] = useState("");
  const [laboratoryCatalog, setLaboratoryCatalog] = useState<LaboratoryCatalog>(
    { providers: [], tests: [] },
  );
  const [laboratoryTestIds, setLaboratoryTestIds] = useState<string[]>([]);
  const [laboratoryProviderId, setLaboratoryProviderId] = useState("");
  const [laboratoryPriority, setLaboratoryPriority] = useState<
    "routine" | "urgent"
  >("routine");
  const [laboratoryQuestion, setLaboratoryQuestion] = useState("");
  const [laboratoryBill, setLaboratoryBill] = useState(true);
  const [clinicalSafety, setClinicalSafety] = useState<ClinicalSafetyData | null>(null);
  const [safetyDecision, setSafetyDecision] = useState<{ warning: ClinicalSafetyWarning; decision: "acknowledged" | "overridden" } | null>(null);
  const [safetyReason, setSafetyReason] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const next = await request<EpisodeData>(
        `/api/clinical-episodes/appointments/${appointmentId}`,
      );
      setData(next);
      if (next.capabilities.canViewClinicalSafety) {
        setClinicalSafety(await request<ClinicalSafetyData>(`/api/clinical-episodes/${next.episode.id}/safety`));
      } else setClinicalSafety(null);
      setDiagnosisId((current) =>
        current && next.diagnosisCatalog.some((item) => item.id === current)
          ? current
          : String(next.diagnosisCatalog[0]?.id || ""),
      );
      setServiceId((current) => current || String(next.services[0]?.id || ""));
      setAssigneeId(
        (current) => current || String(next.assignees[0]?.id || ""),
      );
      setPlanOwnerId(
        (current) => current || String(next.assignees[0]?.id || ""),
      );
      if (next.capabilities.canViewLaboratory) {
        const catalog = await request<LaboratoryCatalog>(
          "/api/laboratory/catalog",
        );
        setLaboratoryCatalog(catalog);
        setLaboratoryProviderId(
          (current) => current || catalog.providers[0]?.id || "",
        );
      }
      if (next.capabilities.canManageDiagnosisCatalog) {
        const catalog = await request<{ items: DiagnosisCatalogItem[] }>(
          "/api/diagnoses?includeDeactivated=true",
        );
        setCatalogItems(catalog.items);
      } else setCatalogItems([]);
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Не удалось загрузить эпизод",
      );
    } finally {
      setLoading(false);
    }
  }, [appointmentId]);

  useEffect(() => {
    void revision;
    void load();
  }, [load, revision]);

  const visibleDiagnosisCatalog = (data?.diagnosisCatalog || []).filter(
    (item) => {
      const query = diagnosisSearch.trim().toLocaleLowerCase("ru-RU");
      return (
        !query ||
        [item.code, item.label, ...item.synonyms].some((value) =>
          value.toLocaleLowerCase("ru-RU").includes(query),
        )
      );
    },
  );
  const selectedDiagnosis = data?.diagnosisCatalog.find(
    (item) => item.id === diagnosisId,
  );

  const decideSafetyWarning = async () => {
    if (!data || !safetyDecision) return;
    if (safetyDecision.decision === "overridden" && !safetyReason.trim()) return toast.error("Укажите клиническую причину решения врача");
    setSaving(true);
    try {
      await request(`/api/clinical-episodes/${data.episode.id}/safety-decisions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ warningFingerprint: safetyDecision.warning.fingerprint, decision: safetyDecision.decision, reason: safetyReason }),
      });
      toast.success(safetyDecision.decision === "overridden" ? "Решение врача зафиксировано" : "Ознакомление зафиксировано");
      setSafetyDecision(null);
      setSafetyReason("");
      setClinicalSafety(await request<ClinicalSafetyData>(`/api/clinical-episodes/${data.episode.id}/safety`));
    } catch (saveError) {
      toast.error(saveError instanceof Error ? saveError.message : "Не удалось зафиксировать решение");
    } finally { setSaving(false); }
  };

  const createLaboratoryOrder = async () => {
    if (!data || !laboratoryTestIds.length)
      return toast.error("Выберите исследования");
    setSaving(true);
    try {
      await request(
        `/api/clinical-episodes/${data.episode.id}/laboratory-orders`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": crypto.randomUUID(),
          },
          body: JSON.stringify({
            testIds: laboratoryTestIds,
            providerId: laboratoryProviderId || null,
            priority: laboratoryPriority,
            clinicalQuestion: laboratoryQuestion,
            addToInvoice: laboratoryBill,
          }),
        },
      );
      setLaboratoryTestIds([]);
      setLaboratoryQuestion("");
      toast.success("Лабораторная заявка создана");
      await load();
    } catch (saveError) {
      toast.error(
        saveError instanceof Error
          ? saveError.message
          : "Не удалось создать заявку",
      );
    } finally {
      setSaving(false);
    }
  };

  const addService = async () => {
    if (!data || !serviceId || Number(quantity) <= 0)
      return toast.error("Выберите услугу и количество");
    setSaving(true);
    try {
      await request(`/api/clinical-episodes/${data.episode.id}/services`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: JSON.stringify({
          serviceId: Number(serviceId),
          quantity: Number(quantity),
        }),
      });
      toast.success(
        "Услуга добавлена в черновик счёта. Оплата не проводилась.",
      );
      await load();
    } catch (saveError) {
      toast.error(
        saveError instanceof Error
          ? saveError.message
          : "Не удалось добавить услугу",
      );
    } finally {
      setSaving(false);
    }
  };

  const addClinicalItem = async () => {
    if (!data?.medicalRecord || !itemName.trim())
      return toast.error("Укажите клиническое назначение");
    setSaving(true);
    try {
      await request(`/api/medical-records/${data.medicalRecord.id}/items`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          itemType,
          name: itemName,
          details: itemDetails,
        }),
      });
      setItemName("");
      setItemDetails("");
      toast.success("Клиническое назначение добавлено");
      await load();
    } catch (saveError) {
      toast.error(
        saveError instanceof Error
          ? saveError.message
          : "Не удалось добавить назначение",
      );
    } finally {
      setSaving(false);
    }
  };

  const addDiagnosis = async () => {
    if (!data?.medicalRecord || !diagnosisId)
      return toast.error("Выберите диагноз из справочника");
    setSaving(true);
    try {
      await request(`/api/medical-records/${data.medicalRecord.id}/diagnoses`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          diagnosisId,
          status: diagnosisStatus,
          clinicalNote: diagnosisNote,
        }),
      });
      setDiagnosisNote("");
      toast.success(
        diagnosisStatus === "confirmed"
          ? "Подтверждённый диагноз добавлен"
          : "Предварительный диагноз добавлен",
      );
      await load();
    } catch (saveError) {
      toast.error(
        saveError instanceof Error
          ? saveError.message
          : "Не удалось добавить диагноз",
      );
    } finally {
      setSaving(false);
    }
  };

  const confirmDiagnosis = async (id: string) => {
    setSaving(true);
    try {
      await request(`/api/medical-record-diagnoses/${id}/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      toast.success("Диагноз подтверждён");
      await load();
    } catch (saveError) {
      toast.error(
        saveError instanceof Error
          ? saveError.message
          : "Не удалось подтвердить диагноз",
      );
    } finally {
      setSaving(false);
    }
  };

  const toggleFavorite = async () => {
    if (!selectedDiagnosis) return;
    setSaving(true);
    try {
      await request(`/api/diagnoses/${selectedDiagnosis.id}/favorite`, {
        method: selectedDiagnosis.favorite ? "DELETE" : "POST",
        headers: { "Content-Type": "application/json" },
        body: selectedDiagnosis.favorite ? undefined : "{}",
      });
      await load();
    } catch (saveError) {
      toast.error(
        saveError instanceof Error
          ? saveError.message
          : "Не удалось изменить избранное",
      );
    } finally {
      setSaving(false);
    }
  };

  const resetCatalogEditor = () => {
    setCatalogEditingId(null);
    setCatalogCode("");
    setCatalogLabel("");
    setCatalogSynonyms("");
    setCatalogSpecies(["all"]);
    setShowCatalogEditor(false);
  };

  const editCatalogItem = (item?: DiagnosisCatalogItem) => {
    setCatalogEditingId(item?.id || null);
    setCatalogCode(item?.code || "");
    setCatalogLabel(item?.label || "");
    setCatalogSynonyms(item?.synonyms.join(", ") || "");
    setCatalogSpecies(item?.speciesScope.length ? item.speciesScope : ["all"]);
    setShowCatalogEditor(true);
  };

  const toggleCatalogSpecies = (species: string) => {
    if (species === "all") return setCatalogSpecies(["all"]);
    const withoutAll = catalogSpecies.filter((item) => item !== "all");
    const next = withoutAll.includes(species)
      ? withoutAll.filter((item) => item !== species)
      : [...withoutAll, species];
    setCatalogSpecies(next.length ? next : ["all"]);
  };

  const saveCatalogItem = async () => {
    if (!catalogCode.trim() || !catalogLabel.trim())
      return toast.error("Укажите код и название диагноза");
    setSaving(true);
    try {
      await request(
        catalogEditingId
          ? `/api/diagnoses/${catalogEditingId}`
          : "/api/diagnoses",
        {
          method: catalogEditingId ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            code: catalogCode,
            label: catalogLabel,
            synonyms: catalogSynonyms
              .split(",")
              .map((item) => item.trim())
              .filter(Boolean),
            speciesScope: catalogSpecies,
          }),
        },
      );
      toast.success(
        catalogEditingId ? "Диагноз обновлён" : "Диагноз добавлен в справочник",
      );
      resetCatalogEditor();
      await load();
    } catch (saveError) {
      toast.error(
        saveError instanceof Error
          ? saveError.message
          : "Не удалось сохранить диагноз",
      );
    } finally {
      setSaving(false);
    }
  };

  const persistCatalogStatus = async (item: DiagnosisCatalogItem) => {
    setSaving(true);
    try {
      await request(
        `/api/diagnoses/${item.id}/${item.status === "active" ? "deactivate" : "restore"}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        },
      );
      toast.success(
        item.status === "active"
          ? "Диагноз деактивирован; история сохранена"
          : "Диагноз восстановлен",
      );
      await load();
    } catch (saveError) {
      toast.error(
        saveError instanceof Error
          ? saveError.message
          : "Не удалось изменить статус диагноза",
      );
    } finally {
      setSaving(false);
      setCatalogStatusTarget(null);
    }
  };

  const changeCatalogStatus = async (item: DiagnosisCatalogItem) => {
    if (item.status === "active") {
      setCatalogStatusTarget(item);
      return;
    }
    await persistCatalogStatus(item);
  };

  const addControl = async () => {
    if (!data || !reason.trim()) return toast.error("Укажите причину контроля");
    if (controlKind === "task" && !assigneeId)
      return toast.error("Выберите ответственного");
    const startsAt = new Date(dueFrom),
      endsAt = new Date(dueTo);
    if (
      !Number.isFinite(startsAt.getTime()) ||
      (controlKind === "follow_up" && !Number.isFinite(endsAt.getTime()))
    )
      return toast.error("Проверьте срок контроля");
    setSaving(true);
    try {
      await request(`/api/clinical-episodes/${data.episode.id}/control`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: JSON.stringify(
          controlKind === "follow_up"
            ? {
                kind: controlKind,
                reason,
                dueFrom: startsAt.toISOString(),
                dueTo: endsAt.toISOString(),
              }
            : {
                kind: controlKind,
                reason,
                dueAt: startsAt.toISOString(),
                assigneeId: Number(assigneeId),
              },
        ),
      });
      setReason("");
      toast.success(
        controlKind === "follow_up"
          ? "План повторного визита создан"
          : "Контрольная задача создана",
      );
      await load();
    } catch (saveError) {
      toast.error(
        saveError instanceof Error
          ? saveError.message
          : "Не удалось создать контроль",
      );
    } finally {
      setSaving(false);
    }
  };

  const createTreatmentPlan = async () => {
    if (
      !data ||
      (!addingToPlanId && (!planProblem.trim() || !planGoal.trim())) ||
      !planIntervention.trim() ||
      !planSchedule.trim() ||
      !planOwnerId
    )
      return toast.error(
        "Заполните проблему, цель, intervention, расписание и ответственного",
      );
    setSaving(true);
    try {
      const payload = {
        intervention: planIntervention,
        schedule: planSchedule,
        dueAt: planDueAt ? new Date(planDueAt).toISOString() : null,
        ownerId: Number(planOwnerId),
        priority: planPriority,
        plannedCost: Number(planCost),
      };
      await request(
        addingToPlanId
          ? `/api/treatment-plans/${addingToPlanId}/interventions`
          : `/api/clinical-episodes/${data.episode.id}/treatment-plans`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            addingToPlanId
              ? payload
              : { ...payload, problem: planProblem, goal: planGoal },
          ),
        },
      );
      setPlanProblem("");
      setPlanGoal("");
      setPlanIntervention("");
      setPlanSchedule("");
      setPlanCost("0");
      setPlanDueAt("");
      toast.success(
        addingToPlanId
          ? "Контрольная точка добавлена"
          : "План лечения и первая контрольная точка созданы",
      );
      setAddingToPlanId(null);
      await load();
    } catch (saveError) {
      toast.error(
        saveError instanceof Error
          ? saveError.message
          : "Не удалось создать план лечения",
      );
    } finally {
      setSaving(false);
    }
  };

  const saveCheckpoint = async () => {
    if (!checkpointTarget) return;
    if (checkpointTarget.status === "deviated" && !deviationReason.trim())
      return toast.error("Укажите причину отклонения");
    setSaving(true);
    try {
      await request(
        `/api/treatment-plans/${checkpointTarget.planId}/interventions/${checkpointTarget.interventionId}/status`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            status: checkpointTarget.status,
            actualCost:
              checkpointTarget.status === "in_progress"
                ? null
                : Number(actualCost),
            deviationReason,
          }),
        },
      );
      toast.success(
        checkpointTarget.status === "completed"
          ? "Контрольная точка выполнена"
          : checkpointTarget.status === "deviated"
            ? "Отклонение зафиксировано"
            : "Контрольная точка начата",
      );
      setCheckpointTarget(null);
      setActualCost("0");
      setDeviationReason("");
      await load();
    } catch (saveError) {
      toast.error(
        saveError instanceof Error
          ? saveError.message
          : "Не удалось обновить контрольную точку",
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading)
    return (
      <Card>
        <CardContent className="flex h-28 items-center justify-center">
          <Loader2 className="animate-spin" />
        </CardContent>
      </Card>
    );
  if (error)
    return (
      <Card className="border-destructive/40">
        <CardContent className="p-4 text-sm text-destructive">
          {error}
          <Button className="ml-3" variant="outline" size="sm" onClick={load}>
            Повторить
          </Button>
        </CardContent>
      </Card>
    );
  if (!data)
    return (
      <Card>
        <CardContent className="p-4 text-sm text-muted-foreground">
          Клинический эпизод пока не создан.
        </CardContent>
      </Card>
    );

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="text-sm">Клинический эпизод</CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">
              Единая связь приёма, медкарты, счёта и контроля
            </p>
          </div>
          <span className="rounded-full bg-muted px-3 py-1 text-xs font-medium">
            Готово {data.readiness.completed} из {data.readiness.total}
          </span>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {clinicalSafety && (
          <section aria-label="Клиническая безопасность" className="rounded-xl border border-amber-200 bg-amber-50/40 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-medium"><ShieldAlert className="size-4 text-amber-700" />Клиническая безопасность</div>
              <span className="rounded-full bg-background px-2.5 py-1 text-xs font-medium">Требуют решения: {clinicalSafety.counts.unresolved}</span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">Предупреждения помогают проверить данные, но не заменяют клиническое решение врача.</p>
            <div className="mt-3 space-y-2">
              {clinicalSafety.warnings.length === 0 && <p className="rounded-lg border bg-background p-3 text-sm text-muted-foreground">По доступным структурированным данным предупреждений нет.</p>}
              {clinicalSafety.warnings.map((item) => (
                <div key={item.fingerprint} className={`rounded-lg border bg-background p-3 text-sm ${item.severity === "critical" ? "border-red-300" : "border-amber-200"}`}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div><b className={item.severity === "critical" ? "text-red-700" : "text-amber-800"}>{item.title}</b><p className="mt-1 text-muted-foreground">{item.explanation}</p></div>
                    <span className="rounded-full bg-muted px-2 py-1 text-[10px] font-medium">{item.severity === "critical" ? "Критично" : "Проверить"}</span>
                  </div>
                  <details className="mt-2 text-xs text-muted-foreground"><summary className="cursor-pointer font-medium">Почему показано</summary><div className="mt-1">Проверка основана на данных: {clinicalSafetySourcesLabel(item.sources)}.</div></details>
                  {item.decision ? <p className="mt-2 text-xs font-medium text-emerald-700">{item.decision.decision === "overridden" ? "Решение врача" : "Ознакомление"}: {item.decision.actorName || "Сотрудник"} · {item.decision.reason || "без комментария"}</p> : clinicalSafety.capabilities.canDecide && !clinicalSafety.capabilities.locked ? <div className="mt-2 flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={() => { setSafetyDecision({ warning: item, decision: "acknowledged" }); setSafetyReason(""); }}>Ознакомлен</Button><Button size="sm" variant="outline" onClick={() => { setSafetyDecision({ warning: item, decision: "overridden" }); setSafetyReason(""); }}>Продолжить по решению врача</Button></div> : <p className="mt-2 text-xs text-muted-foreground">Решение доступно врачу с соответствующим полномочием в активном эпизоде.</p>}
                  {safetyDecision?.warning.fingerprint === item.fingerprint && <div className="mt-3 space-y-2 rounded-lg bg-muted/40 p-3"><Label htmlFor={`safety-reason-${item.fingerprint}`}>{safetyDecision.decision === "overridden" ? "Клиническая причина решения" : "Комментарий (необязательно)"}</Label><Textarea id={`safety-reason-${item.fingerprint}`} value={safetyReason} onChange={(event) => setSafetyReason(event.target.value)} placeholder="Зафиксируйте принятое решение" /><div className="flex gap-2"><Button size="sm" disabled={saving || (safetyDecision.decision === "overridden" && !safetyReason.trim())} onClick={() => void decideSafetyWarning()}>Зафиксировать</Button><Button size="sm" variant="ghost" onClick={() => { setSafetyDecision(null); setSafetyReason(""); }}>Отмена</Button></div></div>}
                </div>
              ))}
            </div>
          </section>
        )}
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {data.readiness.steps.map((step) => (
            <div
              key={step.code}
              className={`flex items-center gap-2 rounded-lg border p-2 text-sm ${step.complete ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "bg-amber-50 text-amber-950"}`}
            >
              {step.complete ? (
                <CheckCircle2 className="size-4 shrink-0" />
              ) : (
                <Circle className="size-4 shrink-0" />
              )}
              {step.label}
            </div>
          ))}
        </div>

        {data.capabilities.canViewLaboratory && (
          <div className="rounded-xl border p-3">
            <div className="flex items-center gap-2 font-medium">
              <FlaskConical className="size-4" />
              Лабораторные исследования
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Заявка, образец и результат имеют отдельную историю. Добавление в
              счёт создаёт только draft.
            </p>
            <div className="mt-3 space-y-2">
              {data.laboratoryOrders.map((order) => (
                <div
                  key={order.id}
                  className={`rounded-lg border p-3 text-sm ${order.criticalPending ? "border-red-300 bg-red-50" : "bg-muted/20"}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <b>{order.tests.map((item) => item.name).join(", ")}</b>
                    <span className="rounded-full bg-background px-2 py-1 text-xs">
                      {laboratoryStatusLabels[order.displayStatus] ||
                        order.displayStatus}
                    </span>
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {order.priority === "urgent" ? "Срочно" : "Обычно"}
                    {order.providerName ? ` · ${order.providerName}` : ""}
                    {order.samples[0]
                      ? ` · проба ${order.samples[0].barcode}`
                      : " · ожидает забора"}
                    {order.invoiceId ? ` · счёт №${order.invoiceId}` : ""}
                  </div>
                  {order.criticalPending && (
                    <p className="mt-2 font-medium text-red-700">
                      Критическое значение: требуется действие врача в разделе
                      «Лаборатория».
                    </p>
                  )}
                </div>
              ))}
              {!data.laboratoryOrders.length && (
                <p className="rounded-lg bg-muted/30 p-3 text-sm text-muted-foreground">
                  Исследования пока не назначены.
                </p>
              )}
            </div>
            {data.capabilities.canOrderLaboratory &&
              data.medicalRecord?.status === "draft" &&
              data.episode.status === "active" && (
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <Label className="mb-2 block">Исследования</Label>
                    <div className="grid gap-2 rounded-lg border p-3 sm:grid-cols-2">
                      {laboratoryCatalog.tests.map((test) => (
                        <label
                          key={test.id}
                          className="flex cursor-pointer items-start gap-2 text-sm"
                        >
                          <input
                            type="checkbox"
                            className="mt-1"
                            checked={laboratoryTestIds.includes(test.id)}
                            onChange={() =>
                              setLaboratoryTestIds((current) =>
                                current.includes(test.id)
                                  ? current.filter((id) => id !== test.id)
                                  : [...current, test.id],
                              )
                            }
                          />
                          <span>
                            <b>{test.name}</b>
                            <span className="block text-xs text-muted-foreground">
                              {test.specimenType} · {test.container} · ~
                              {Math.ceil(test.turnaroundMinutes / 60)} ч
                            </span>
                          </span>
                        </label>
                      ))}
                      {!laboratoryCatalog.tests.length && (
                        <p className="text-sm text-muted-foreground">
                          Справочник пуст. Администратор добавляет исследования
                          в разделе «Лаборатория».
                        </p>
                      )}
                    </div>
                  </div>
                  <div>
                    <Label className="mb-2 block">Лаборатория</Label>
                    <Select
                      value={laboratoryProviderId}
                      onValueChange={(value) =>
                        value && setLaboratoryProviderId(value)
                      }
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="Не выбрана">
                          {
                            laboratoryCatalog.providers.find(
                              (item) => item.id === laboratoryProviderId,
                            )?.name
                          }
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {laboratoryCatalog.providers.map((item) => (
                          <SelectItem key={item.id} value={item.id}>
                            {item.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label className="mb-2 block">Срочность</Label>
                    <Select
                      value={laboratoryPriority}
                      onValueChange={(value) =>
                        value &&
                        setLaboratoryPriority(value as "routine" | "urgent")
                      }
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue>
                          {laboratoryPriority === "urgent"
                            ? "Срочно"
                            : "Обычно"}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="routine">Обычно</SelectItem>
                        <SelectItem value="urgent">Срочно</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="sm:col-span-2">
                    <Label className="mb-2 block">Клинический вопрос</Label>
                    <Textarea
                      value={laboratoryQuestion}
                      onChange={(event) =>
                        setLaboratoryQuestion(event.target.value)
                      }
                      placeholder="Что требуется подтвердить или исключить"
                    />
                  </div>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={laboratoryBill}
                      onChange={(event) =>
                        setLaboratoryBill(event.target.checked)
                      }
                    />
                    Добавить связанные услуги в draft-счёт
                  </label>
                  <div className="flex justify-end">
                    <Button
                      disabled={saving || !laboratoryTestIds.length}
                      onClick={createLaboratoryOrder}
                    >
                      Создать заявку
                    </Button>
                  </div>
                </div>
              )}
          </div>
        )}

        {data.capabilities.canViewTreatmentPlans && (
          <div className="rounded-xl border p-3">
            <div className="flex items-center gap-2 font-medium">
              <CheckCircle2 className="size-4" />
              Планы лечения и контрольные точки
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Плановая и фактическая стоимость — клиническая оценка; счёт здесь
              не изменяется.
            </p>
            <div className="mt-3 space-y-3">
              {data.treatmentPlans.map((plan) => (
                <div
                  key={plan.id}
                  className="rounded-lg border bg-muted/20 p-3"
                >
                  <div className="flex flex-wrap justify-between gap-2 text-sm">
                    <div>
                      <b>{plan.problem}</b>
                      <div className="text-muted-foreground">
                        Цель: {plan.goal} · ответственный: {plan.ownerName}
                      </div>
                    </div>
                    <span className="rounded-full bg-background px-2 py-1 text-xs">
                      {plan.status === "active"
                        ? "В работе"
                        : plan.status === "completed"
                          ? "Выполнен"
                          : "С отклонением"}
                    </span>
                  </div>
                  <div className="mt-2 space-y-2">
                    {plan.interventions.map((item) => (
                      <div
                        key={item.id}
                        className="rounded-md bg-background p-2 text-sm"
                      >
                        <div className="flex flex-wrap justify-between gap-2">
                          <span>
                            <b>{item.description}</b> ·{" "}
                            {item.priority === "required"
                              ? "необходимо"
                              : item.priority === "recommended"
                                ? "желательно"
                                : "опционально"}
                          </span>
                          <span>
                            {item.status === "planned"
                              ? "Запланировано"
                              : item.status === "in_progress"
                                ? "В работе"
                                : item.status === "completed"
                                  ? "Выполнено"
                                  : "Отклонено"}
                          </span>
                        </div>
                        <div className="mt-1 text-xs text-muted-foreground">
                          {item.schedule}
                          {item.dueAt
                            ? ` · до ${format(new Date(item.dueAt), "dd.MM.yyyy HH:mm")}`
                            : ""}{" "}
                          · {item.ownerName} · план {money(item.plannedCost)}
                          {item.actualCost !== null
                            ? ` · факт ${money(item.actualCost)}`
                            : ""}
                          {item.deviationReason
                            ? ` · причина: ${item.deviationReason}`
                            : ""}
                        </div>
                        {data.capabilities.canManageTreatmentPlans &&
                          plan.status === "active" &&
                          ["planned", "in_progress"].includes(item.status) && (
                            <div className="mt-2 flex flex-wrap gap-1">
                              {item.status === "planned" && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() =>
                                    setCheckpointTarget({
                                      planId: plan.id,
                                      interventionId: item.id,
                                      status: "in_progress",
                                    })
                                  }
                                >
                                  Начать
                                </Button>
                              )}
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  setCheckpointTarget({
                                    planId: plan.id,
                                    interventionId: item.id,
                                    status: "completed",
                                  })
                                }
                              >
                                Выполнить
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() =>
                                  setCheckpointTarget({
                                    planId: plan.id,
                                    interventionId: item.id,
                                    status: "deviated",
                                  })
                                }
                              >
                                Отклонение
                              </Button>
                            </div>
                          )}
                      </div>
                    ))}
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium">
                      Итого: план {money(plan.plannedCost)} · факт{" "}
                      {money(plan.actualCost)}
                    </span>
                    {data.capabilities.canManageTreatmentPlans &&
                      plan.status === "active" && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setAddingToPlanId(plan.id)}
                        >
                          Добавить контрольную точку
                        </Button>
                      )}
                  </div>
                </div>
              ))}
            </div>
            {!data.treatmentPlans.length && (
              <p className="mt-3 rounded-lg bg-muted/30 p-3 text-sm text-muted-foreground">
                План лечения пока не создан.
              </p>
            )}
            {data.capabilities.canManageTreatmentPlans &&
              data.medicalRecord?.status === "draft" &&
              data.episode.status === "active" && (
                <div className="mt-4 grid gap-2 sm:grid-cols-2">
                  {addingToPlanId && (
                    <div className="sm:col-span-2 flex items-center justify-between rounded-lg bg-muted/40 p-2 text-sm">
                      <span>
                        Новая точка в плане «
                        {
                          data.treatmentPlans.find(
                            (item) => item.id === addingToPlanId,
                          )?.problem
                        }
                        »
                      </span>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setAddingToPlanId(null)}
                      >
                        Отмена
                      </Button>
                    </div>
                  )}
                  {!addingToPlanId && (
                    <>
                      <div>
                        <Label
                          htmlFor="treatment-problem"
                          className="mb-2 block"
                        >
                          Проблема
                        </Label>
                        <Input
                          id="treatment-problem"
                          value={planProblem}
                          onChange={(event) =>
                            setPlanProblem(event.target.value)
                          }
                          placeholder="Что требует лечения"
                        />
                      </div>
                      <div>
                        <Label htmlFor="treatment-goal" className="mb-2 block">
                          Цель
                        </Label>
                        <Input
                          id="treatment-goal"
                          value={planGoal}
                          onChange={(event) => setPlanGoal(event.target.value)}
                          placeholder="Ожидаемый клинический результат"
                        />
                      </div>
                    </>
                  )}
                  <div className="sm:col-span-2">
                    <Label
                      htmlFor="treatment-intervention"
                      className="mb-2 block"
                    >
                      Лечебное действие
                    </Label>
                    <Textarea
                      id="treatment-intervention"
                      value={planIntervention}
                      onChange={(event) =>
                        setPlanIntervention(event.target.value)
                      }
                      placeholder="Препарат, процедура или другое вмешательство"
                    />
                  </div>
                  <div>
                    <Label htmlFor="treatment-schedule" className="mb-2 block">
                      Схема и график
                    </Label>
                    <Input
                      id="treatment-schedule"
                      value={planSchedule}
                      onChange={(event) => setPlanSchedule(event.target.value)}
                      placeholder="Например: 2 раза в день 7 дней"
                    />
                  </div>
                  <div>
                    <Label htmlFor="treatment-due" className="mb-2 block">
                      Контрольный срок
                    </Label>
                    <Input
                      id="treatment-due"
                      type="datetime-local"
                      value={planDueAt}
                      onChange={(event) => setPlanDueAt(event.target.value)}
                    />
                  </div>
                  <div>
                    <Label htmlFor="treatment-owner" className="mb-2 block">
                      Ответственный
                    </Label>
                    <Select
                      value={planOwnerId}
                      onValueChange={(value) => value && setPlanOwnerId(value)}
                    >
                      <SelectTrigger id="treatment-owner" className="w-full">
                        <SelectValue placeholder="Выберите сотрудника">
                          {
                            data.assignees.find(
                              (item) => String(item.id) === planOwnerId,
                            )?.name
                          }
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {data.assignees.map((item) => (
                          <SelectItem key={item.id} value={String(item.id)}>
                            {item.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="treatment-priority" className="mb-2 block">
                      Важность
                    </Label>
                    <Select
                      value={planPriority}
                      onValueChange={(value) =>
                        value && setPlanPriority(value as typeof planPriority)
                      }
                    >
                      <SelectTrigger id="treatment-priority" className="w-full">
                        <SelectValue>
                          {priorityLabels[planPriority]}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="required">Необходимо</SelectItem>
                        <SelectItem value="recommended">Желательно</SelectItem>
                        <SelectItem value="optional">Опционально</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label
                      htmlFor="treatment-planned-cost"
                      className="mb-2 block"
                    >
                      Плановая стоимость, ₽
                    </Label>
                    <Input
                      id="treatment-planned-cost"
                      type="number"
                      min="0"
                      step="0.01"
                      value={planCost}
                      onChange={(event) => setPlanCost(event.target.value)}
                    />
                  </div>
                  <div className="flex items-end justify-end">
                    <Button
                      variant="outline"
                      disabled={saving}
                      onClick={createTreatmentPlan}
                    >
                      {addingToPlanId ? "Добавить точку" : "Создать план"}
                    </Button>
                  </div>
                </div>
              )}
          </div>
        )}

        {data.capabilities.canViewDiagnoses && data.medicalRecord && (
          <div className="rounded-xl border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-medium">
                <ListPlus className="size-4" />
                Структурированные диагнозы
              </div>
              {data.capabilities.canManageDiagnosisCatalog && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    showCatalogEditor ? resetCatalogEditor() : editCatalogItem()
                  }
                >
                  <Plus />
                  {showCatalogEditor ? "Закрыть редактор" : "Новый диагноз"}
                </Button>
              )}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Диагноз сохраняется со снимком кода и названия. Изменение
              справочника не переписывает медкарту.
            </p>
            <div className="mt-3 space-y-2">
              {data.structuredDiagnoses.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/50 px-3 py-2 text-sm"
                >
                  <div>
                    <b>{item.label}</b>
                    <div className="text-xs text-muted-foreground">
                      {item.status === "confirmed"
                        ? "Подтверждённый"
                        : "Предварительный"}
                      {item.catalogStatus === "deactivated"
                        ? " · справочник деактивирован"
                        : ""}
                      {item.clinicalNote ? ` · ${item.clinicalNote}` : ""}
                    </div>
                  </div>
                  {item.status === "preliminary" &&
                    data.medicalRecord?.status === "draft" &&
                    data.capabilities.canUseDiagnoses && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={saving}
                        onClick={() => confirmDiagnosis(item.id)}
                      >
                        Подтвердить
                      </Button>
                    )}
                </div>
              ))}
              {!data.structuredDiagnoses.length && (
                <p className="rounded-lg bg-muted/30 p-3 text-sm text-muted-foreground">
                  Структурированные диагнозы пока не добавлены. Свободный текст
                  ниже остаётся доступен для совместимости.
                </p>
              )}
            </div>
            {data.capabilities.canUseDiagnoses &&
              data.medicalRecord.status === "draft" && (
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <Input
                    className="sm:col-span-2"
                    aria-label="Поиск диагноза"
                    value={diagnosisSearch}
                    onChange={(event) => setDiagnosisSearch(event.target.value)}
                    placeholder="Поиск по коду, названию или синониму"
                  />
                  <div className="flex gap-2 sm:col-span-2">
                    <Select
                      value={diagnosisId}
                      onValueChange={(value) => value && setDiagnosisId(value)}
                    >
                      <SelectTrigger className="min-w-0 flex-1">
                        <SelectValue placeholder="Выберите диагноз">
                          {selectedDiagnosis
                            ? `${selectedDiagnosis.favorite ? "★ " : ""}${selectedDiagnosis.label}`
                            : undefined}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {visibleDiagnosisCatalog.map((item) => (
                          <SelectItem key={item.id} value={item.id}>
                            {item.favorite ? "★ " : ""}
                            {item.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      disabled={!selectedDiagnosis || saving}
                      onClick={toggleFavorite}
                      aria-label={
                        selectedDiagnosis?.favorite
                          ? "Убрать диагноз из избранного"
                          : "Добавить диагноз в избранное"
                      }
                    >
                      <Star
                        className={
                          selectedDiagnosis?.favorite ? "fill-current" : ""
                        }
                      />
                    </Button>
                  </div>
                  {!data.diagnosisCatalog.length && (
                    <p className="sm:col-span-2 text-sm text-muted-foreground">
                      Для вида этого питомца нет активных диагнозов.
                      Администратор может добавить их в справочник.
                    </p>
                  )}
                  <div>
                    <Label className="mb-2 block">Клинический статус</Label>
                    <Select
                      value={diagnosisStatus}
                      onValueChange={(value) =>
                        value &&
                        setDiagnosisStatus(value as "preliminary" | "confirmed")
                      }
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue>
                          {diagnosisStatusLabels[diagnosisStatus]}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="preliminary">
                          Предварительный
                        </SelectItem>
                        <SelectItem value="confirmed">
                          Подтверждённый
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label className="mb-2 block">Примечание</Label>
                    <Input
                      value={diagnosisNote}
                      onChange={(event) => setDiagnosisNote(event.target.value)}
                      placeholder="Основание или уточнение"
                    />
                  </div>
                  <div className="flex justify-end sm:col-span-2">
                    <Button
                      variant="outline"
                      onClick={addDiagnosis}
                      disabled={saving || !diagnosisId}
                    >
                      Добавить диагноз
                    </Button>
                  </div>
                </div>
              )}

            {data.capabilities.canManageDiagnosisCatalog &&
              showCatalogEditor && (
                <div className="mt-4 rounded-lg border bg-muted/20 p-3">
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div>
                      <Label className="mb-2 block">Неизменяемый код</Label>
                      <Input
                        value={catalogCode}
                        onChange={(event) => setCatalogCode(event.target.value)}
                        disabled={Boolean(catalogEditingId)}
                        placeholder="acute_gastritis"
                      />
                    </div>
                    <div>
                      <Label className="mb-2 block">Название</Label>
                      <Input
                        value={catalogLabel}
                        onChange={(event) =>
                          setCatalogLabel(event.target.value)
                        }
                        placeholder="Острый гастрит"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <Label className="mb-2 block">
                        Синонимы через запятую
                      </Label>
                      <Input
                        value={catalogSynonyms}
                        onChange={(event) =>
                          setCatalogSynonyms(event.target.value)
                        }
                        placeholder="гастрит, воспаление желудка"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <Label className="mb-2 block">Виды животных</Label>
                      <div className="flex flex-wrap gap-3">
                        {[
                          ["all", "Все"],
                          ["cat", "Кошки"],
                          ["dog", "Собаки"],
                          ["other", "Другие"],
                        ].map(([value, label]) => (
                          <label
                            key={value}
                            className="flex items-center gap-2 text-sm"
                          >
                            <input
                              type="checkbox"
                              checked={catalogSpecies.includes(value)}
                              onChange={() => toggleCatalogSpecies(value)}
                            />
                            {label}
                          </label>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="mt-3 flex justify-end gap-2">
                    <Button variant="ghost" onClick={resetCatalogEditor}>
                      Отмена
                    </Button>
                    <Button onClick={saveCatalogItem} disabled={saving}>
                      {catalogEditingId ? "Сохранить" : "Создать"}
                    </Button>
                  </div>
                </div>
              )}
            {data.capabilities.canManageDiagnosisCatalog && (
              <div className="mt-4 space-y-1">
                <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Управление справочником
                </p>
                {catalogItems.slice(0, 20).map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm"
                  >
                    <span>
                      <b>{item.label}</b> · внутренний код{" "}
                      <span className="font-mono text-xs">{item.code}</span> ·{" "}
                      {item.status === "active" ? "активен" : "деактивирован"}
                    </span>
                    <span className="flex gap-1">
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`Редактировать диагноз ${item.label}`}
                        onClick={() => editCatalogItem(item)}
                      >
                        <Pencil />
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={
                          item.status === "active"
                            ? `Деактивировать диагноз ${item.label}`
                            : `Восстановить диагноз ${item.label}`
                        }
                        onClick={() => changeCatalogStatus(item)}
                      >
                        {item.status === "active" ? (
                          <Ban />
                        ) : (
                          <ArchiveRestore />
                        )}
                      </Button>
                    </span>
                  </div>
                ))}
                {!catalogItems.length && (
                  <p className="text-sm text-muted-foreground">
                    Справочник пуст.
                  </p>
                )}
                {catalogItems.length > 20 && (
                  <p className="text-xs text-muted-foreground">
                    Показаны первые 20 записей из {catalogItems.length}.
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {data.capabilities.canWriteMedical && data.medicalRecord && (
          <div className="rounded-xl border p-3">
            <div className="flex items-center gap-2 font-medium">
              <ListPlus className="size-4" />
              Назначения и процедуры
            </div>
            <div className="mt-3 space-y-1">
              {data.clinicalItems
                .filter(
                  (item) =>
                    item.status === "active" && item.itemType !== "diagnosis",
                )
                .map((item) => (
                  <div
                    key={item.id}
                    className="rounded-md bg-muted/50 px-3 py-2 text-sm"
                  >
                    <b>{itemLabels[item.itemType] || "Клиническая запись"}:</b>{" "}
                    {item.name}
                  </div>
                ))}
            </div>
            {data.medicalRecord.status === "draft" && (
              <div className="mt-3 grid gap-2 sm:grid-cols-[180px_minmax(0,1fr)]">
                <Select
                  value={itemType}
                  onValueChange={(value) => value && setItemType(value)}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue>
                      {itemLabels[itemType] || "Клиническая запись"}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="prescription">Назначение</SelectItem>
                    <SelectItem value="procedure">Процедура</SelectItem>
                    <SelectItem value="medication">Препарат</SelectItem>
                  </SelectContent>
                </Select>
                <Input
                  value={itemName}
                  onChange={(event) => setItemName(event.target.value)}
                  placeholder="Название"
                />
                <Input
                  className="sm:col-span-2"
                  value={itemDetails}
                  onChange={(event) => setItemDetails(event.target.value)}
                  placeholder="Подробности, схема или ожидаемый результат"
                />
                <div className="flex justify-end sm:col-span-2">
                  <Button
                    variant="outline"
                    onClick={addClinicalItem}
                    disabled={saving}
                  >
                    Добавить назначение
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

        {data.capabilities.canBillServices && (
          <div className="rounded-xl border p-3">
            <div className="flex items-center gap-2 font-medium">
              <ReceiptText className="size-4" />
              Оказанные услуги
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Цена берётся из справочника филиала. Создаётся только черновик
              счёта — выставление и оплата выполняются отдельно.
            </p>
            <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_100px_auto]">
              <Select
                value={serviceId}
                onValueChange={(value) => value && setServiceId(value)}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Выберите услугу">
                    {
                      data.services.find(
                        (item) => String(item.id) === serviceId,
                      )?.name
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {data.services.map((item) => (
                    <SelectItem key={item.id} value={String(item.id)}>
                      {item.name} · {money(item.price)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Input
                aria-label="Количество услуг"
                type="number"
                min="0.01"
                max="100"
                step="0.01"
                value={quantity}
                onChange={(event) => setQuantity(event.target.value)}
              />
              <Button
                onClick={addService}
                disabled={
                  saving || data.episode.appointmentStatus !== "in_progress"
                }
              >
                {saving && <Loader2 className="animate-spin" />}Добавить
              </Button>
            </div>
            {!data.services.length && (
              <p className="mt-3 text-sm text-muted-foreground">
                В справочнике нет активных услуг.
              </p>
            )}
            <div className="mt-3 space-y-1">
              {data.performedServices.map((item) => (
                <div
                  key={item.id}
                  className="flex justify-between gap-3 rounded-md bg-muted/50 px-3 py-2 text-sm"
                >
                  <span>
                    {item.name} × {item.quantity}
                  </span>
                  <span>
                    {money(item.total)} · счёт №{item.invoiceId}
                  </span>
                </div>
              ))}
            </div>
            {data.invoices.map((invoice) => (
              <p
                key={invoice.id}
                className="mt-2 text-xs text-muted-foreground"
              >
                Счёт №{invoice.id}: {money(invoice.amount)} ·{" "}
                {invoiceStatusLabels[invoice.status] || "Статус не определён"}
              </p>
            ))}
          </div>
        )}

        {data.capabilities.canCreateControl && (
          <div className="rounded-xl border p-3">
            <div className="flex items-center gap-2 font-medium">
              <CalendarClock className="size-4" />
              Контроль после лечения
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div>
                <Label className="mb-2 block">Формат</Label>
                <Select
                  value={controlKind}
                  onValueChange={(value) => value && setControlKind(value)}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue>
                      {controlKind === "follow_up"
                        ? "План повторного визита"
                        : "Задача сотруднику"}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="follow_up">
                      План повторного визита
                    </SelectItem>
                    <SelectItem value="task">Задача сотруднику</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {controlKind === "task" && (
                <div>
                  <Label className="mb-2 block">Ответственный</Label>
                  <Select
                    value={assigneeId}
                    onValueChange={(value) => value && setAssigneeId(value)}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Выберите сотрудника">
                        {
                          data.assignees.find(
                            (item) => String(item.id) === assigneeId,
                          )?.name
                        }
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {data.assignees.map((item) => (
                        <SelectItem key={item.id} value={String(item.id)}>
                          {item.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              <div>
                <Label className="mb-2 block">
                  {controlKind === "follow_up" ? "Начало окна" : "Срок"}
                </Label>
                <Input
                  type="datetime-local"
                  value={dueFrom}
                  onChange={(event) => setDueFrom(event.target.value)}
                />
              </div>
              {controlKind === "follow_up" && (
                <div>
                  <Label className="mb-2 block">Конец окна</Label>
                  <Input
                    type="datetime-local"
                    value={dueTo}
                    onChange={(event) => setDueTo(event.target.value)}
                  />
                </div>
              )}
              <div className="sm:col-span-2">
                <Label className="mb-2 block">
                  Причина и ожидаемый результат
                </Label>
                <Textarea
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder="Например: контроль состояния и результатов терапии"
                />
              </div>
            </div>
            <div className="mt-3 flex justify-end">
              <Button variant="outline" onClick={addControl} disabled={saving}>
                {saving && <Loader2 className="animate-spin" />}Создать контроль
              </Button>
            </div>
            {data.controls.length > 0 && (
              <p className="mt-2 text-xs text-muted-foreground">
                Создано контрольных действий: {data.controls.length}
              </p>
            )}
          </div>
        )}
        {data.capabilities.canViewSurgery && (
          <SurgeryProtocolPanel
            episodeId={data.episode.id}
            canManage={data.capabilities.canManageSurgery}
            canManageMaterials={data.capabilities.canManageSurgeryMaterials}
            canComplete={data.capabilities.canCompleteSurgery}
          />
        )}
        {data.capabilities.canViewClinicalProtocols && (
          <ClinicalProtocolsPanel episodeId={data.episode.id} />
        )}
      </CardContent>
      <AlertDialog
        open={Boolean(catalogStatusTarget)}
        onOpenChange={(open) => {
          if (!open) setCatalogStatusTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Деактивировать диагноз?</AlertDialogTitle>
            <AlertDialogDescription>
              «{catalogStatusTarget?.label}» исчезнет из выбора для новых
              медкарт. Уже сохранённые диагнозы, их коды, названия и история
              останутся без изменений.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              disabled={saving}
              onClick={() =>
                catalogStatusTarget && persistCatalogStatus(catalogStatusTarget)
              }
            >
              Деактивировать
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={Boolean(checkpointTarget)}
        onOpenChange={(open) => {
          if (!open) setCheckpointTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {checkpointTarget?.status === "completed"
                ? "Отметить выполнение"
                : checkpointTarget?.status === "deviated"
                  ? "Зафиксировать отклонение"
                  : "Начать выполнение"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              Переход сохранится в неизменяемой истории плана лечения.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {checkpointTarget?.status !== "in_progress" && (
            <div>
              <Label htmlFor="treatment-actual-cost" className="mb-2 block">
                Фактическая стоимость, ₽
              </Label>
              <Input
                id="treatment-actual-cost"
                type="number"
                min="0"
                step="0.01"
                value={actualCost}
                onChange={(event) => setActualCost(event.target.value)}
              />
            </div>
          )}
          {checkpointTarget?.status === "deviated" && (
            <div>
              <Label
                htmlFor="treatment-deviation-reason"
                className="mb-2 block"
              >
                Причина отклонения
              </Label>
              <Textarea
                id="treatment-deviation-reason"
                value={deviationReason}
                onChange={(event) => setDeviationReason(event.target.value)}
                placeholder="Почему план изменён или не выполнен"
              />
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction disabled={saving} onClick={saveCheckpoint}>
              Подтвердить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
