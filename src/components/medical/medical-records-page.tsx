import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArchiveRestore,
  ArrowLeft,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  Loader2,
  Paperclip,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatClinicDateTime } from "@/lib/clinic-time";
import {
  ClinicalPetHeader,
  type ClinicalPetSummary,
} from "@/components/medical/clinical-pet-header";
import { TaskCreateDialog } from "@/components/tasks/task-create-dialog";
import { ClinicalRichContent, ClinicalRichEditor, clinicalTextPreview } from "@/components/medical/clinical-rich-editor";
import { useAuth } from "@/context/auth-context";

interface RecordRow {
  id: number;
  clientId: number;
  petId: number;
  appointmentId: number | null;
  episodeId: string | null;
  clientName: string;
  petName: string;
  doctorName: string;
  authorName: string;
  recordType: string;
  complaint: string;
  diagnosis: string;
  status: "draft" | "completed" | "archived";
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  addendaCount: number;
  itemsCount: number;
  attachmentsCount: number;
  description: string;
  recommendation: string;
  weight: number | null;
  temperature: number | null;
}
interface StructuredDiagnosis {
  id: string;
  diagnosisId: string;
  code: string;
  label: string;
  status: "preliminary" | "confirmed";
  clinicalNote: string;
  createdAt: string;
  confirmedAt: string | null;
  authorName: string | null;
  confirmedByName: string | null;
  catalogStatus: "active" | "deactivated" | null;
}
interface InvoiceSummary {
  id: number;
  status: string;
  amount: number;
  paidAmount: number;
}
interface Detail {
  record: RecordRow & {
    description: string;
    recommendation: string;
    weight: number | null;
    temperature: number | null;
  };
  versions: Array<{
    id: number;
    version: number;
    changeNote: string;
    createdAt: string;
    authorName: string;
    snapshot: Record<string, unknown>;
  }>;
  addenda: Array<{
    id: number;
    content: string;
    createdAt: string;
    authorName: string;
  }>;
  items: Array<{
    id: number;
    itemType: string;
    name: string;
    details: string;
    dosage: string;
    frequency: string;
    duration: string;
  }>;
  structuredDiagnoses: StructuredDiagnosis[];
  conditions: Array<{
    id: number;
    conditionType: string;
    name: string;
    details: string;
    status: string;
  }>;
  attachments: Array<{
    id: number;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    createdAt: string;
  }>;
  clinicalSummary: ClinicalPetSummary;
  invoice: InvoiceSummary | null;
}
interface SnapshotRecord {
  complaint?: string;
  diagnosis?: string;
  description?: string;
  recommendation?: string;
  weight?: number | null;
  temperature?: number | null;
  recordType?: string;
}
interface SnapshotItem {
  id?: number | string;
  itemType?: string;
  name?: string;
  details?: string;
  dosage?: string;
  frequency?: string;
  duration?: string;
}
interface SnapshotDiagnosis {
  id?: number | string;
  code?: string;
  label?: string;
  status?: string;
}
interface SnapshotAddendum {
  id?: number | string;
  content?: string;
  createdAt?: string;
  authorName?: string | null;
}
interface SnapshotAttachment {
  id?: number | string;
  fileName?: string;
}
interface LegalVersionSnapshot {
  record?: SnapshotRecord | null;
  items?: SnapshotItem[] | null;
  diagnoses?: SnapshotDiagnosis[] | null;
  addenda?: SnapshotAddendum[] | null;
  attachments?: SnapshotAttachment[] | null;
  document?: Record<string, unknown> | null;
}
interface LegalEnvelope {
  integrity: "valid" | "invalid";
  versions: Array<{
    id: string;
    versionNumber: number;
    versionKind: "final" | "correction";
    correctionReason: string;
    snapshotHash: string;
    integrity: "valid" | "invalid";
    createdAt: string;
    snapshot: LegalVersionSnapshot | null;
    signatures: Array<{
      id: string;
      purpose: "author_approval" | "clinical_correction" | "document_issue";
      method: string;
      signedAt: string;
      integrity: "valid" | "invalid";
      signer: { membershipId?: number; name?: string; roles?: Array<{ name: string }> };
    }>;
  }>;
}
const recordTypes: Record<string, string> = {
  consultation: "Консультация",
  procedure: "Процедура",
  diagnostic: "Диагностика",
  laboratory: "Лаборатория",
  surgery: "Операция",
  vaccination: "Вакцинация",
  other: "Другое",
};
const itemTypes: Record<string, string> = {
  diagnosis: "Диагноз",
  prescription: "Назначение",
  procedure: "Процедура",
  medication: "Препарат",
};
const invoiceStatuses: Record<string, string> = {
  draft: "Черновик",
  open: "Выставлен",
  partial: "Частично оплачен",
  paid: "Оплачен",
  overdue: "Просрочен",
  cancelled: "Отменён",
};
const money = (value: number) =>
  new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency: "RUB",
    maximumFractionDigits: 2,
  }).format(value || 0);
const pageSize = 50;
async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", ...options });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Ошибка запроса");
  return data;
}
const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});
const date = (value: string) => formatClinicDateTime(value);
const isImage = (mimeType: string) => mimeType.startsWith("image/");
const fileSize = (bytes: number) =>
  bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} МБ`
    : `${Math.max(1, Math.round(bytes / 1024))} КБ`;
const readAsDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(`Не удалось прочитать ${file.name}`));
    reader.readAsDataURL(file);
  });

interface VersionDiff {
  fieldDiffs: Array<{ label: string; before: string; after: string }>;
  notes: Array<{ kind: "added" | "removed" | "changed"; text: string }>;
}
const snapshotText = (value: unknown) =>
  clinicalTextPreview(typeof value === "string" ? value : value == null ? "" : String(value));
function buildVersionDiff(
  current: LegalVersionSnapshot | null,
  previous: LegalVersionSnapshot | null,
): VersionDiff | null {
  if (!previous) return null;
  const fieldLabels: Array<[keyof SnapshotRecord, string]> = [
    ["complaint", "Жалобы"],
    ["description", "Осмотр"],
    ["diagnosis", "Диагноз"],
    ["recommendation", "Рекомендации"],
    ["weight", "Вес"],
    ["temperature", "Температура"],
    ["recordType", "Тип записи"],
  ];
  const fieldDiffs = fieldLabels
    .filter(([key]) => {
      const before = current?.record?.[key];
      const after = previous.record?.[key];
      return String(before ?? "") !== String(after ?? "");
    })
    .map(([key, label]) => ({
      label,
      before:
        key === "recordType"
          ? recordTypes[String(previous.record?.[key] || "")] || "—"
          : key === "weight"
            ? previous.record?.[key] != null
              ? `${previous.record?.[key]} кг`
              : "—"
            : key === "temperature"
              ? previous.record?.[key] != null
                ? `${previous.record?.[key]} °C`
                : "—"
              : snapshotText(previous.record?.[key]) || "—",
      after:
        key === "recordType"
          ? recordTypes[String(current?.record?.[key] || "")] || "—"
          : key === "weight"
            ? current?.record?.[key] != null
              ? `${current?.record?.[key]} кг`
              : "—"
            : key === "temperature"
              ? current?.record?.[key] != null
                ? `${current?.record?.[key]} °C`
                : "—"
              : snapshotText(current?.record?.[key]) || "—",
    }));
  const notes: VersionDiff["notes"] = [];
  const byId = <T extends { id?: number | string }>(list: T[] | null | undefined) =>
    new Map((list || []).map((item) => [String(item.id ?? ""), item] as const));
  const currentItemMap = byId(current?.items);
  const previousItemMap = byId(previous.items);
  for (const [id, item] of currentItemMap) {
    const before = previousItemMap.get(id);
    if (!before) {
      notes.push({ kind: "added", text: `Добавлено назначение: ${snapshotText(item?.name) || "без названия"}` });
    } else if (
      ["name", "details", "dosage", "frequency", "duration"].some(
        (field) => String((item as Record<string, unknown>)?.[field] ?? "") !== String((before as Record<string, unknown>)?.[field] ?? ""),
      )
    ) {
      notes.push({ kind: "changed", text: `Изменено назначение: ${snapshotText(item?.name) || "без названия"}` });
    }
  }
  for (const [id, item] of previousItemMap) {
    if (!currentItemMap.has(id))
      notes.push({ kind: "removed", text: `Удалено назначение: ${snapshotText(item?.name) || "без названия"}` });
  }
  const currentDiagnosisMap = byId(current?.diagnoses);
  const previousDiagnosisMap = byId(previous.diagnoses);
  for (const [id, item] of currentDiagnosisMap) {
    const before = previousDiagnosisMap.get(id);
    if (!before) {
      notes.push({ kind: "added", text: `Добавлен диагноз: ${snapshotText(item?.label) || snapshotText(item?.code) || "без названия"}` });
    } else if (String(item?.status || "") !== String(before?.status || "")) {
      notes.push({
        kind: "changed",
        text: `Диагноз «${snapshotText(item?.label) || "без названия"}»: ${before?.status === "confirmed" ? "подтверждённый" : "предварительный"} → ${item?.status === "confirmed" ? "подтверждённый" : "предварительный"}`,
      });
    }
  }
  for (const [id, item] of previousDiagnosisMap) {
    if (!currentDiagnosisMap.has(id))
      notes.push({ kind: "removed", text: `Удалён диагноз: ${snapshotText(item?.label) || snapshotText(item?.code) || "без названия"}` });
  }
  const currentAddenda = byId(current?.addenda);
  const previousAddenda = byId(previous.addenda);
  const newAddenda = [...currentAddenda.keys()].filter((id) => !previousAddenda.has(id));
  if (newAddenda.length)
    notes.push({ kind: "added", text: `Добавлено дополнений: ${newAddenda.length}` });
  const currentAttachments = byId(current?.attachments);
  const previousAttachments = byId(previous.attachments);
  for (const [id, item] of currentAttachments) {
    if (!previousAttachments.has(id))
      notes.push({ kind: "added", text: `Добавлен файл: ${snapshotText(item?.fileName) || "без имени"}` });
  }
  for (const [id, item] of previousAttachments) {
    if (!currentAttachments.has(id))
      notes.push({ kind: "removed", text: `Удалён файл: ${snapshotText(item?.fileName) || "без имени"}` });
  }
  if (!fieldDiffs.length && !notes.length) return null;
  return { fieldDiffs, notes };
}

export function MedicalRecordsPage({recordId,navigate}:{recordId?:number|null;navigate?:(path:string)=>void}) {
  const { user } = useAuth();
  const [items, setItems] = useState<RecordRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [recordType, setRecordType] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [mine, setMine] = useState(false);
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [detailError, setDetailError] = useState("");
  const [detailLoading, setDetailLoading] = useState(false);
  const [legalEnvelope, setLegalEnvelope] = useState<LegalEnvelope | null>(null);
  const [legalError, setLegalError] = useState("");
  const [signOpen, setSignOpen] = useState(false);
  const [signPassword, setSignPassword] = useState("");
  const [signConfirmed, setSignConfirmed] = useState(false);
  const [signing, setSigning] = useState(false);
  const [versionPreview, setVersionPreview] = useState<LegalEnvelope["versions"][number] | null>(null);
  const [versionDiff, setVersionDiff] = useState<VersionDiff | null | undefined>(undefined);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [addendum, setAddendum] = useState("");
  const [addendumFiles, setAddendumFiles] = useState<File[]>([]);
  const [addendumSending, setAddendumSending] = useState(false);
  const [clinical, setClinical] = useState({
    itemType: "diagnosis",
    name: "",
    details: "",
    dosage: "",
    frequency: "",
    duration: "",
  });
  const [condition, setCondition] = useState({
    conditionType: "allergy",
    name: "",
    details: "",
  });
  const filtersActive =
    Boolean(query.trim()) ||
    status !== "all" ||
    recordType !== "all" ||
    Boolean(from) ||
    Boolean(to) ||
    mine;
  const resetFilters = () => {
    setQuery("");
    setStatus("all");
    setRecordType("all");
    setFrom("");
    setTo("");
    setMine(false);
    setPage(1);
  };
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set("query", query.trim());
      if (status !== "all") params.set("status", status);
      if (recordType !== "all") params.set("recordType", recordType);
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      if (mine) params.set("mine", "1");
      params.set("limit", String(pageSize));
      params.set("offset", String((page - 1) * pageSize));
      const data = await api<{ items: RecordRow[]; total: number }>(
        `/api/medical-records?${params}`,
      );
      setItems(data.items);
      setTotal(data.total);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Не удалось загрузить медкарты",
      );
    } finally {
      setLoading(false);
    }
  }, [query, status, recordType, from, to, mine, page]);
  useEffect(() => {
    const timer = setTimeout(load, 250);
    return () => clearTimeout(timer);
  }, [load]);
  const open = useCallback(async (id: number) => {
    setDetailLoading(true);
    setDetailError("");
    setDetail(null);
    setLegalEnvelope(null);
    setLegalError("");
    try {
      setDetail(await api<Detail>(`/api/medical-records/${id}`));
      if (user?.permissions.includes("document_signatures.view")) {
        try {
          setLegalEnvelope(await api<LegalEnvelope>(`/api/legal-documents/medical_record/${id}`));
          setLegalError("");
        } catch (error) {
          setLegalEnvelope(null);
          setLegalError(error instanceof Error ? error.message : "Не удалось проверить целостность");
        }
      }
    } catch (error) {
      setDetailError(error instanceof Error ? error.message : "Не удалось открыть запись");
    } finally {
      setDetailLoading(false);
    }
  }, [user]);
  useEffect(() => {
    if (recordId) void open(recordId);
  }, [recordId, open]);
  const backToList = () => {
    setDetail(null);
    setDetailError("");
    setVersionPreview(null);
    setVersionDiff(undefined);
    navigate?.("/medical-records");
  };
  const reloadDetail = async () => {
    if (recordId) await open(recordId);
  };
  const archiveDraft = async () => {
    if (!detail || detail.record.status !== "draft") return;
    setArchiving(true);
    try {
      await api(`/api/medical-records/${detail.record.id}/archive`, json({ reason: "Удаление черновика пользователем" }));
      setArchiveOpen(false);
      backToList();
      await load();
      toast.success("Черновик удалён и сохранён в архиве");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось удалить черновик");
    } finally {
      setArchiving(false);
    }
  };
  const restoreDraft = async () => {
    if (!detail || detail.record.status !== "archived") return;
    setArchiving(true);
    try {
      await api(`/api/medical-records/${detail.record.id}/restore`, json({ reason: "Восстановление черновика пользователем" }));
      await reloadDetail();
      await load();
      toast.success("Черновик восстановлен");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось восстановить черновик");
    } finally {
      setArchiving(false);
    }
  };
  const submitAddendum = async () => {
    if (!detail || !addendum.trim() || addendumSending) return;
    if (addendumFiles.some((file) => file.size > 5 * 1024 * 1024)) {
      toast.error("Максимальный размер файла — 5 МБ");
      return;
    }
    setAddendumSending(true);
    try {
      const attachments = await Promise.all(
        addendumFiles.map(async (file) => ({
          fileName: file.name,
          mimeType: file.type || "application/octet-stream",
          dataUrl: await readAsDataUrl(file),
        })),
      );
      await api(
        `/api/medical-records/${detail.record.id}/addenda`,
        json({ content: addendum, attachments }),
      );
      setAddendum("");
      setAddendumFiles([]);
      await reloadDetail();
      toast.success("Дополнение добавлено");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Ошибка");
    } finally {
      setAddendumSending(false);
    }
  };
  const addClinical = async () => {
    if (!detail || !clinical.name.trim()) return;
    try {
      await api(
        `/api/medical-records/${detail.record.id}/items`,
        json(clinical),
      );
      setClinical({
        ...clinical,
        name: "",
        details: "",
        dosage: "",
        frequency: "",
        duration: "",
      });
      await reloadDetail();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Ошибка");
    }
  };
  const addCondition = async () => {
    if (!detail || !condition.name.trim()) return;
    try {
      await api(
        `/api/medical-records/${detail.record.id}/conditions`,
        json(condition),
      );
      setCondition({ ...condition, name: "", details: "" });
      await reloadDetail();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Ошибка");
    }
  };
  const upload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file || !detail) return;
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Максимальный размер файла — 5 МБ");
      return;
    }
    try {
      await api(
        `/api/medical-records/${detail.record.id}/attachments`,
        json({
          fileName: file.name,
          mimeType: file.type,
          dataUrl: await readAsDataUrl(file),
        }),
      );
      await reloadDetail();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Ошибка загрузки");
    } finally {
      event.target.value = "";
    }
  };
  const signLatest = async () => {
    if (!detail || !legalEnvelope?.versions[0]) return;
    setSigning(true);
    try {
      const latest = legalEnvelope.versions[0];
      const result = await api<{ envelope: LegalEnvelope }>(`/api/legal-documents/medical_record/${detail.record.id}/sign`, json({
        password: signPassword,
        confirmed: signConfirmed,
        purpose: latest.versionKind === "correction" ? "clinical_correction" : "author_approval",
      }));
      setLegalEnvelope(result.envelope);
      setSignOpen(false);
      setSignPassword("");
      setSignConfirmed(false);
      toast.success("Неизменяемая версия подписана");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось подписать версию");
    } finally {
      setSigning(false);
    }
  };
  const openVersionPreview = (version: LegalEnvelope["versions"][number]) => {
    setVersionPreview(version);
    const index = legalEnvelope?.versions.findIndex((item) => item.id === version.id) ?? -1;
    const previous = index >= 0 ? legalEnvelope?.versions[index + 1] : undefined;
    setVersionDiff(previous ? buildVersionDiff(version.snapshot, previous.snapshot) : undefined);
  };
  const addendumInputRef = useRef<HTMLInputElement>(null);
  if (recordId) {
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <Button variant="ghost" size="sm" onClick={backToList} className="mb-1 -ml-2">
              <ArrowLeft />
              К списку медкарт
            </Button>
            {detail ? (
              <h1 className="flex flex-wrap items-center gap-2 text-xl font-semibold">
                <span>{detail.record.petName} · {recordTypes[detail.record.recordType] || "Неизвестный тип записи"}</span>
                <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${detail.record.status === "completed" ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : detail.record.status === "archived" ? "bg-muted text-muted-foreground" : "bg-amber-500/10 text-amber-700 dark:text-amber-400"}`}>
                  {detail.record.status === "completed" ? "Завершена" : detail.record.status === "archived" ? "В архиве" : "Черновик"}
                </span>
              </h1>
            ) : (
              <h1 className="text-xl font-semibold">Медицинская карта</h1>
            )}
            {detail && (
              <p className="mt-1 text-xs text-muted-foreground">№ {detail.record.id} · {date(detail.record.createdAt)} · {detail.record.authorName || detail.record.doctorName || "Автор не указан"}</p>
            )}
          </div>
          {detail && (
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" onClick={()=>navigate?.(`/pets/${detail.record.petId}`)}>Питомец</Button>
              <Button variant="outline" onClick={()=>navigate?.(`/clients/${detail.record.clientId}`)}>Владелец</Button>
              {detail.record.appointmentId && (
                <Button variant="outline" onClick={()=>navigate?.(`/appointments/${detail.record.appointmentId}`)}>
                  <CalendarClock />
                  Приём и эпизод
                </Button>
              )}
              <TaskCreateDialog
                context={{
                  clientId: detail.record.clientId,
                  clientName: detail.record.clientName,
                  petId: detail.record.petId,
                  petName: detail.record.petName,
                  appointmentId: detail.record.appointmentId,
                  medicalRecordId: detail.record.id,
                }}
              />
              {detail.record.status === "draft" && (
                <Button variant="destructive" onClick={() => setArchiveOpen(true)}>
                  <Trash2 />
                  Удалить черновик
                </Button>
              )}
              {detail.record.status === "archived" && (
                <Button variant="outline" disabled={archiving} onClick={restoreDraft}>
                  <ArchiveRestore />
                  Восстановить
                </Button>
              )}
            </div>
          )}
        </div>
        {detailError ? (
          <Card>
            <CardContent className="flex min-h-48 flex-col items-center justify-center gap-3 p-6 text-center">
              <ShieldAlert className="size-8 text-destructive" />
              <p className="font-medium">Не удалось открыть медкарту</p>
              <p className="max-w-md text-sm text-muted-foreground">{detailError}</p>
              <Button variant="outline" onClick={backToList}>Вернуться к списку</Button>
            </CardContent>
          </Card>
        ) : detailLoading || !detail ? (
          <Card>
            <CardContent className="flex h-48 items-center justify-center">
              <Loader2 className="animate-spin" />
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-4">
            <ClinicalPetHeader summary={detail.clinicalSummary} />
            <div className="grid gap-4 md:grid-cols-2">
              <Info title="Жалобы" text={detail.record.complaint} />
              <Info title="Осмотр" text={detail.record.description} />
              <Info title="Диагноз" text={detail.record.diagnosis} />
              <Info
                title="Рекомендации"
                text={detail.record.recommendation}
              />
            </div>
            <Section title="Структурированные диагнозы">
              {detail.structuredDiagnoses.length ? (
                <div className="space-y-2">
                  {detail.structuredDiagnoses.map((item) => (
                    <div key={item.id} className="rounded-lg bg-muted/50 px-3 py-2 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <b>{item.label}</b>
                        {item.code && <span className="rounded border px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">{item.code}</span>}
                        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${item.status === "confirmed" ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : "bg-amber-500/10 text-amber-700 dark:text-amber-400"}`}>
                          {item.status === "confirmed" ? "Подтверждённый" : "Предварительный"}
                        </span>
                        {item.catalogStatus === "deactivated" && (
                          <span className="text-xs text-muted-foreground">справочник деактивирован</span>
                        )}
                      </div>
                      {item.clinicalNote && <p className="mt-1 text-muted-foreground">{item.clinicalNote}</p>}
                      <p className="mt-1 text-xs text-muted-foreground">
                        {item.authorName ? `${item.authorName} · ` : ""}{date(item.createdAt)}
                        {item.status === "confirmed" && item.confirmedAt
                          ? ` · подтверждён${item.confirmedByName ? ` ${item.confirmedByName}` : ""} ${date(item.confirmedAt)}`
                          : ""}
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Структурированные диагнозы не добавлены. В карточке отображается свободный текст диагноза выше.
                </p>
              )}
            </Section>
            {detail.invoice && (
              <Section title="Счёт">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-sm">
                    <b>№ {detail.invoice.id}</b>
                    <span className="ml-2 rounded-full border px-2 py-0.5 text-xs font-medium">
                      {invoiceStatuses[detail.invoice.status] || "Неизвестный статус"}
                    </span>
                    <p className="mt-1 text-muted-foreground">
                      Сумма {money(detail.invoice.amount)} · оплачено {money(detail.invoice.paidAmount)}
                    </p>
                  </div>
                  <Button variant="outline" onClick={()=>navigate?.("/billing")}>Открыть в счетах</Button>
                </div>
              </Section>
            )}
            <Section title="Диагнозы, назначения, процедуры и препараты">
              <div className="space-y-2">
                {detail.items.length === 0 && <p className="text-sm text-muted-foreground">Структурированные назначения и процедуры не добавлены.</p>}
                {detail.items.map((item) => (
                  <div key={item.id} className="rounded-lg border p-3">
                    <b>
                      {itemTypes[item.itemType]}: {item.name}
                    </b>
                    <div className="text-sm text-muted-foreground">
                      {[
                        item.details,
                        item.dosage,
                        item.frequency,
                        item.duration,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  </div>
                ))}
              </div>
              {detail.record.status === "draft" && (
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <Filter
                    value={clinical.itemType}
                    set={(v) => setClinical({ ...clinical, itemType: v })}
                    label={itemTypes[clinical.itemType]}
                    options={itemTypes}
                  />
                  <Input
                    value={clinical.name}
                    onChange={(e) =>
                      setClinical({ ...clinical, name: e.target.value })
                    }
                    placeholder="Название"
                  />
                  <Input
                    value={clinical.details}
                    onChange={(e) =>
                      setClinical({ ...clinical, details: e.target.value })
                    }
                    placeholder="Подробности"
                  />
                  <Input
                    value={clinical.dosage}
                    onChange={(e) =>
                      setClinical({ ...clinical, dosage: e.target.value })
                    }
                    placeholder="Дозировка"
                  />
                  <Input
                    value={clinical.frequency}
                    onChange={(e) =>
                      setClinical({ ...clinical, frequency: e.target.value })
                    }
                    placeholder="Частота (например, 2 раза в день)"
                  />
                  <Input
                    value={clinical.duration}
                    onChange={(e) =>
                      setClinical({ ...clinical, duration: e.target.value })
                    }
                    placeholder="Длительность (например, 7 дней)"
                  />
                  <Button onClick={addClinical}>
                    <Plus />
                    Добавить
                  </Button>
                </div>
              )}
            </Section>
            <Section title="Аллергии и хронические состояния">
              <div className="flex flex-wrap gap-2">
                {detail.conditions.length === 0 && <p className="text-sm text-muted-foreground">У питомца нет зарегистрированных аллергий и хронических состояний.</p>}
                {detail.conditions.map((item) => (
                  <span
                    key={item.id}
                    className="rounded-full border px-3 py-1 text-sm"
                    title={item.details || undefined}
                  >
                    {item.conditionType === "allergy"
                      ? "Аллергия"
                      : "Хроническое"}
                    : {item.name}
                  </span>
                ))}
              </div>
              {detail.record.status === "draft" && <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <Filter
                  value={condition.conditionType}
                  set={(v) =>
                    setCondition({ ...condition, conditionType: v })
                  }
                  label={
                    condition.conditionType === "allergy"
                      ? "Аллергия"
                      : "Хроническое состояние"
                  }
                  options={{
                    allergy: "Аллергия",
                    chronic: "Хроническое состояние",
                  }}
                />
                <Input
                  value={condition.name}
                  onChange={(e) =>
                    setCondition({ ...condition, name: e.target.value })
                  }
                  placeholder="Название"
                />
                <Input
                  value={condition.details}
                  onChange={(e) =>
                    setCondition({ ...condition, details: e.target.value })
                  }
                  placeholder="Комментарий"
                />
                <Button onClick={addCondition}>
                  <Plus />
                  Добавить состояние
                </Button>
              </div>}
            </Section>
            <Section title="Файлы">
              {detail.attachments.length ? (
                <>
                  <div className="flex flex-wrap gap-3">
                    {detail.attachments.filter((item) => isImage(item.mimeType)).map((item) => (
                      <a
                        key={item.id}
                        href={`/api/medical-records/${detail.record.id}/attachments/${item.id}`}
                        target="_blank"
                        className="group relative block overflow-hidden rounded-lg border"
                        title={`${item.fileName} · ${fileSize(item.sizeBytes)}`}
                      >
                        <img
                          src={`/api/medical-records/${detail.record.id}/attachments/${item.id}`}
                          alt={item.fileName}
                          loading="lazy"
                          className="h-24 w-32 object-cover transition-opacity group-hover:opacity-90"
                        />
                      </a>
                    ))}
                  </div>
                  <div className="mt-2 space-y-1">
                    {detail.attachments.filter((item) => !isImage(item.mimeType)).map((item) => (
                      <a
                        key={item.id}
                        href={`/api/medical-records/${detail.record.id}/attachments/${item.id}`}
                        target="_blank"
                        className="flex items-center gap-2 text-sm underline"
                      >
                        <Paperclip className="size-4 shrink-0" />
                        {item.fileName} · {fileSize(item.sizeBytes)}
                      </a>
                    ))}
                  </div>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">Файлы не прикреплены.</p>
              )}
              {detail.record.status === "draft" && <Label className="mt-3 inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm">
                <Paperclip className="size-4" />
                Прикрепить файл
                <Input className="hidden" type="file" onChange={upload} />
              </Label>}
            </Section>
            {detail.record.status === "completed" && user?.permissions.includes("document_signatures.view") && (
              <Section title="Подписи и целостность">
                {legalError ? (
                  <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
                    <ShieldAlert className="mt-0.5 size-4 shrink-0" />
                    <span>{legalError}</span>
                  </div>
                ) : legalEnvelope?.versions.length ? (
                  <div className="space-y-3">
                    <div className={`flex items-start gap-2 rounded-lg border p-3 text-sm ${legalEnvelope.integrity === "valid" ? "border-emerald-500/30 bg-emerald-500/5" : "border-destructive/40 bg-destructive/5 text-destructive"}`}>
                      {legalEnvelope.integrity === "valid" ? <ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-600" /> : <ShieldAlert className="mt-0.5 size-4 shrink-0" />}
                      <div>
                        <p className="font-medium">{legalEnvelope.integrity === "valid" ? "Целостность всех версий подтверждена" : "Обнаружено нарушение целостности"}</p>
                        <p className="mt-1 text-xs text-muted-foreground">SHA-256 пересчитан по каноническому snapshot и proof каждой подписи.</p>
                      </div>
                    </div>
                    <p className="text-sm text-muted-foreground">Версия — это зафиксированный экземпляр медкарты на конкретный момент. Подпись относится только к нему; последующее дополнение создаёт следующую версию и не меняет уже подписанную.</p>
                    {legalEnvelope.versions.map((version) => (
                      <div key={version.id} className="rounded-lg border p-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="font-medium">Версия {version.versionNumber} · {version.versionKind === "correction" ? "дополнение" : "завершённая запись"}</p>
                            <p className="mt-1 break-all font-mono text-[11px] text-muted-foreground">SHA-256 {version.snapshotHash}</p>
                            {version.correctionReason && <p className="mt-1 text-xs text-muted-foreground">{version.correctionReason}</p>}
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-muted-foreground">{date(version.createdAt)}</span>
                            <Button size="sm" variant="outline" onClick={() => openVersionPreview(version)}><Eye />Открыть</Button>
                          </div>
                        </div>
                        <div className="mt-2 space-y-1">
                          {version.signatures.length ? version.signatures.map((signature) => (
                            <p key={signature.id} className="text-sm">
                              {signature.integrity === "valid" ? "✓" : "!"} {signature.signer.name || "Сотрудник"} · {date(signature.signedAt)} · простая электронная подпись
                            </p>
                          )) : <p className="text-sm text-muted-foreground">Подписей пока нет</p>}
                        </div>
                      </div>
                    ))}
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button asChild variant="outline">
                        <a href={`/api/legal-documents/medical_record/${detail.record.id}/export`} download>
                          <Download />Экспорт с проверкой
                        </a>
                      </Button>
                      {user.permissions.includes("document_signatures.sign") && !legalEnvelope.versions[0].signatures.some((signature) => signature.signer.membershipId === user.id) && (
                        <Button onClick={() => setSignOpen(true)}><ShieldCheck />Подписать текущую версию</Button>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">Метод подтверждает сотрудника паролем в активной сессии и не является квалифицированной электронной подписью.</p>
                  </div>
                ) : <p className="text-sm text-muted-foreground">Неизменяемая версия ещё не сформирована.</p>}
              </Section>
            )}
            <Section title="Временная шкала">
              <div className="space-y-3">
                <Timeline
                  date={detail.record.createdAt}
                  title="Запись создана"
                  author={
                    detail.record.authorName || detail.record.doctorName
                  }
                />
                {detail.versions.map((v) => (
                  <Timeline
                    key={v.id}
                    date={v.createdAt}
                    title={`Версия ${v.version}${v.changeNote ? ` · ${v.changeNote}` : ""}`}
                    author={v.authorName}
                  />
                ))}
                {detail.record.completedAt && (
                  <Timeline
                    date={detail.record.completedAt}
                    title="Запись завершена"
                    author={
                      detail.record.authorName || detail.record.doctorName
                    }
                  />
                )}
                {detail.addenda.map((a) => (
                  <Timeline
                    key={a.id}
                    date={a.createdAt}
                    title="Дополнение"
                    author={a.authorName}
                    text={a.content}
                  />
                ))}
              </div>
              {detail.record.status === "completed" && (
                <div className="mt-4 space-y-2 rounded-lg border bg-muted/20 p-3">
                  <div>
                    <p className="font-medium">Новое клиническое дополнение</p>
                    <p className="text-xs text-muted-foreground">Исходный документ останется без изменений, а дополнение создаст следующую неизменяемую версию.</p>
                  </div>
                  <ClinicalRichEditor value={addendum} onChange={setAddendum} petId={detail.record.petId} contextType="medical_addendum" contextId={detail.record.id} minHeight="150px" placeholder="Новое дополнение, фото или видео без изменения завершённого текста"/>
                  {addendumFiles.length > 0 && (
                    <div className="space-y-1">
                      {addendumFiles.map((file, index) => (
                        <div key={`${file.name}-${index}`} className="flex items-center justify-between gap-2 rounded-md border bg-background px-3 py-1.5 text-sm">
                          <span className="flex min-w-0 items-center gap-2">
                            <Paperclip className="size-4 shrink-0 text-muted-foreground" />
                            <span className="truncate">{file.name}</span>
                            <span className="shrink-0 text-xs text-muted-foreground">{fileSize(file.size)}</span>
                          </span>
                          <button
                            type="button"
                            aria-label={`Убрать файл ${file.name}`}
                            className="rounded p-1 text-muted-foreground hover:bg-muted"
                            onClick={() => setAddendumFiles(addendumFiles.filter((_, i) => i !== index))}
                          >
                            <X className="size-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Label className="inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm">
                      <Paperclip className="size-4" />
                      {addendumFiles.length ? `Файлов: ${addendumFiles.length}` : "Прикрепить файлы"}
                      <Input
                        ref={addendumInputRef}
                        className="hidden"
                        type="file"
                        multiple
                        onChange={(event) => {
                          const files = Array.from(event.target.files || []);
                          if (addendumFiles.length + files.length > 10) {
                            toast.error("Не больше 10 файлов на одно дополнение");
                          } else {
                            setAddendumFiles([...addendumFiles, ...files]);
                          }
                          event.target.value = "";
                        }}
                      />
                    </Label>
                    <div className="flex justify-end">
                      <Button onClick={submitAddendum} disabled={addendumSending || !addendum.trim()}>
                        {addendumSending ? "Добавление…" : "Добавить"}
                      </Button>
                    </div>
                  </div>
                </div>
              )}
            </Section>
          </div>
        )}
        <AlertDialog open={archiveOpen} onOpenChange={setArchiveOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Удалить черновик медкарты?</AlertDialogTitle>
              <AlertDialogDescription>
                Черновик исчезнет из рабочего списка, но останется в архиве и журнале действий. Завершённые медкарты удалить нельзя.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={archiving}>Отмена</AlertDialogCancel>
              <AlertDialogAction disabled={archiving} onClick={archiveDraft}>
                {archiving ? "Удаление…" : "Удалить черновик"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        <Dialog open={signOpen} onOpenChange={(open) => { setSignOpen(open); if (!open) { setSignPassword(""); setSignConfirmed(false); } }}>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Подписать неизменяемую версию</DialogTitle>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">Будут зафиксированы ваша личность, роли, назначение подписи, серверное время и proof текущего SHA-256. Подпись нельзя изменить или удалить.</p>
            <div className="space-y-2">
              <Label htmlFor="signature-password">Пароль текущего аккаунта</Label>
              <Input id="signature-password" type="password" autoComplete="current-password" value={signPassword} onChange={(event) => setSignPassword(event.target.value)} />
            </div>
            <label className="flex items-start gap-2 text-sm">
              <input className="mt-1" type="checkbox" checked={signConfirmed} onChange={(event) => setSignConfirmed(event.target.checked)} />
              <span>Подтверждаю содержание текущей версии и осознаю, что исправление возможно только новой версией или дополнением.</span>
            </label>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setSignOpen(false)} disabled={signing}>Отмена</Button>
              <Button onClick={signLatest} disabled={signing || !signPassword || !signConfirmed}>{signing ? "Подписание…" : "Подписать"}</Button>
            </div>
          </DialogContent>
        </Dialog>
        <Dialog open={Boolean(versionPreview)} onOpenChange={(open) => { if (!open) { setVersionPreview(null); setVersionDiff(undefined); } }}>
          <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
            {versionPreview && (
              <>
                <DialogHeader>
                  <DialogTitle>Неизменяемая версия {versionPreview.versionNumber}</DialogTitle>
                </DialogHeader>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/30 p-3 text-sm">
                  <span>{versionPreview.versionKind === "correction" ? "Версия с дополнением" : "Завершённая медкарта"} · {date(versionPreview.createdAt)}</span>
                  <span className={versionPreview.integrity === "valid" ? "text-emerald-700 dark:text-emerald-400" : "text-destructive"}>{versionPreview.integrity === "valid" ? "Целостность подтверждена" : "Целостность нарушена"}</span>
                </div>
                {versionDiff !== undefined && (
                  <Section title="Изменения относительно предыдущей версии">
                    {versionDiff === null ? (
                      <p className="text-sm text-muted-foreground">Содержательных отличий от предыдущей версии нет.</p>
                    ) : (
                      <div className="space-y-2">
                        {versionDiff.fieldDiffs.map((diff) => (
                          <div key={diff.label} className="rounded-lg border p-3 text-sm">
                            <p className="font-medium">{diff.label}</p>
                            <div className="mt-1 grid gap-1 sm:grid-cols-2">
                              <div className="rounded bg-destructive/5 p-2 text-muted-foreground">
                                <span className="text-xs font-medium uppercase tracking-wide">Было</span>
                                <p className="mt-0.5 line-clamp-3">{diff.before}</p>
                              </div>
                              <div className="rounded bg-emerald-500/5 p-2">
                                <span className="text-xs font-medium uppercase tracking-wide text-emerald-700 dark:text-emerald-400">Стало</span>
                                <p className="mt-0.5 line-clamp-3">{diff.after}</p>
                              </div>
                            </div>
                          </div>
                        ))}
                        {versionDiff.notes.map((note, index) => (
                          <p key={index} className={`rounded-lg px-3 py-2 text-sm ${note.kind === "added" ? "bg-emerald-500/5 text-emerald-700 dark:text-emerald-400" : note.kind === "removed" ? "bg-destructive/5 text-destructive" : "bg-muted/50"}`}>
                            {note.kind === "added" ? "+ " : note.kind === "removed" ? "− " : "• "}{note.text}
                          </p>
                        ))}
                      </div>
                    )}
                  </Section>
                )}
                <div className="break-all rounded-lg bg-muted/40 p-3 font-mono text-xs">SHA-256 {versionPreview.snapshotHash}</div>
                {versionPreview.snapshot?.record ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <VersionField title="Жалобы" value={versionPreview.snapshot.record.complaint} />
                    <VersionField title="Осмотр" value={versionPreview.snapshot.record.description} />
                    <VersionField title="Диагноз" value={versionPreview.snapshot.record.diagnosis} />
                    <VersionField title="Рекомендации" value={versionPreview.snapshot.record.recommendation} />
                  </div>
                ) : <p className="text-sm text-muted-foreground">Содержимое snapshot недоступно для отображения.</p>}
                <Section title="Зафиксированные диагнозы">
                  {versionPreview.snapshot?.diagnoses?.length ? versionPreview.snapshot.diagnoses.map((item, index) => (
                    <div key={String(item.id || index)} className="border-b py-2 text-sm last:border-0">
                      <p className="font-medium">{String(item.label || item.code || "Диагноз")}{item.status ? ` · ${item.status === "confirmed" ? "подтверждённый" : "предварительный"}` : ""}</p>
                    </div>
                  )) : <p className="text-sm text-muted-foreground">Диагнозов в этой версии нет.</p>}
                </Section>
                <Section title="Зафиксированные назначения">
                  {versionPreview.snapshot?.items?.length ? versionPreview.snapshot.items.map((item, index) => (
                    <div key={String(item.id || index)} className="border-b py-2 text-sm last:border-0">
                      <p className="font-medium">{String(item.name || "Назначение")}</p>
                      <p className="text-muted-foreground">{[item.details, item.dosage, item.frequency, item.duration].filter(Boolean).map(String).join(" · ") || "Без дополнительных параметров"}</p>
                    </div>
                  )) : <p className="text-sm text-muted-foreground">Назначений в этой версии нет.</p>}
                </Section>
                <Section title="Дополнения в этой версии">
                  {versionPreview.snapshot?.addenda?.length ? versionPreview.snapshot.addenda.map((item, index) => (
                    <div key={String(item.id || index)} className="border-b py-2 text-sm last:border-0">
                      <ClinicalRichContent html={String(item.content || "")} />
                      <p className="mt-1 text-xs text-muted-foreground">{item.createdAt ? date(String(item.createdAt)) : ""}{item.authorName ? ` · ${String(item.authorName)}` : ""}</p>
                    </div>
                  )) : <p className="text-sm text-muted-foreground">Дополнений в этой версии нет.</p>}
                </Section>
                {Boolean(versionPreview.snapshot?.attachments?.length) && (
                  <Section title="Файлы в этой версии">
                    {versionPreview.snapshot?.attachments?.map((item, index) => (
                      <p key={String(item.id || index)} className="border-b py-2 text-sm last:border-0">
                        <Paperclip className="mr-1 inline size-4 text-muted-foreground" />
                        {String(item.fileName || "Файл")}
                      </p>
                    ))}
                  </Section>
                )}
                <p className="text-xs text-muted-foreground">Это сохранённый snapshot, а не текущие данные формы. Он нужен для проверки того, что именно было подписано и выдано в конкретный момент.</p>
              </>
            )}
          </DialogContent>
        </Dialog>
      </div>
    );
  }
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold">Медицинские карты</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Реестр клинических записей, история изменений и дополнения.
        </p>
      </div>
      <Card>
        <CardContent className="flex flex-wrap items-center gap-3 p-3">
          <div className="relative min-w-64 flex-1">
            <Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" />
            <Input
              className="pl-9"
              value={query}
              onChange={(e) => { setQuery(e.target.value); setPage(1); }}
              placeholder="Питомец, клиент, врач, диагноз, осмотр"
            />
          </div>
          <Filter
            value={status}
            set={(v) => { setStatus(v); setPage(1); }}
            label={
              status === "all"
                ? "Все статусы"
                : status === "draft"
                  ? "Черновики"
                  : status === "completed"
                    ? "Завершённые"
                    : "Удалённые"
            }
            options={{
              all: "Все статусы",
              draft: "Черновики",
              completed: "Завершённые",
              archived: "Удалённые",
            }}
          />
          <Filter
            value={recordType}
            set={(v) => { setRecordType(v); setPage(1); }}
            label={recordType === "all" ? "Все типы" : recordTypes[recordType]}
            options={{ all: "Все типы", ...recordTypes }}
          />
          <Input
            type="date"
            className="w-40"
            value={from}
            max={to || undefined}
            onChange={(e) => { setFrom(e.target.value); setPage(1); }}
            title="Записи с даты"
            aria-label="Записи с даты"
          />
          <Input
            type="date"
            className="w-40"
            value={to}
            min={from || undefined}
            onChange={(e) => { setTo(e.target.value); setPage(1); }}
            title="Записи по дату"
            aria-label="Записи по дату"
          />
          <Button
            variant={mine ? "default" : "outline"}
            onClick={() => {
              if (mine) {
                setMine(false);
                setStatus("all");
              } else {
                setMine(true);
                setStatus("draft");
              }
              setPage(1);
            }}
          >
            Мои черновики
          </Button>
          {filtersActive && (
            <Button variant="ghost" onClick={resetFilters}>
              <X />
              Сбросить
            </Button>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardContent className="p-0">
          {loading ? (
            <div className="flex h-48 items-center justify-center">
              <Loader2 className="animate-spin" />
            </div>
          ) : (
            <div>
              <div className="hidden grid-cols-[140px_minmax(180px,1fr)_minmax(260px,1.5fr)_170px_120px] gap-4 border-b bg-muted/30 px-4 py-2 text-xs font-medium uppercase tracking-wide text-muted-foreground lg:grid">
                <span>Дата и тип</span>
                <span>Пациент</span>
                <span>Клиническая запись</span>
                <span>Врач</span>
                <span>Статус</span>
              </div>
              {items.length === 0 && (
                <div className="flex min-h-48 flex-col items-center justify-center gap-2 px-4 text-center">
                  <p className="font-medium">{filtersActive ? "По заданным фильтрам ничего не найдено" : "Медкарты не найдены"}</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {filtersActive ? "Попробуйте изменить условия поиска." : "Начните приём из расписания."}
                  </p>
                  {filtersActive && (
                    <Button variant="outline" size="sm" className="mt-2" onClick={resetFilters}>
                      Сбросить фильтры
                    </Button>
                  )}
                </div>
              )}
              {items.map((item) => (
                <button
                  key={item.id}
                  onClick={() => navigate?.(`/medical-records/${item.id}`)}
                  className="grid w-full gap-3 border-b p-4 text-left transition-colors last:border-b-0 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring lg:grid-cols-[140px_minmax(180px,1fr)_minmax(260px,1.5fr)_170px_120px] lg:items-center lg:gap-4"
                >
                  <div>
                    <div className="text-sm font-medium">
                      {date(item.createdAt)}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {recordTypes[item.recordType] || "Неизвестный тип записи"}
                    </div>
                  </div>
                  <div>
                    <div className="font-medium">{item.petName}</div>
                    <div className="line-clamp-1 text-sm text-muted-foreground">{item.clientName}</div>
                  </div>
                  <div className="min-w-0 text-sm">
                    <div className="truncate font-medium">{clinicalTextPreview(item.diagnosis) || "Диагноз не указан"}</div>
                    <div className="mt-1 line-clamp-1 text-xs text-muted-foreground">{clinicalTextPreview(item.complaint || item.description) || "Жалобы и осмотр не заполнены"}</div>
                    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      {item.weight != null && <span>{item.weight.toLocaleString("ru-RU")} кг</span>}
                      {item.temperature != null && <span>{item.temperature.toLocaleString("ru-RU")} °C</span>}
                      {item.itemsCount > 0 && <span>Назначений: {item.itemsCount}</span>}
                      {item.addendaCount > 0 && <span>Дополнений: {item.addendaCount}</span>}
                      {item.attachmentsCount > 0 && (
                        <span className="inline-flex items-center gap-1">
                          <Paperclip className="size-3" />
                          {item.attachmentsCount}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="line-clamp-2 text-sm">{item.authorName || item.doctorName || "Не указан"}</div>
                  <div>
                    <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${item.status === "completed" ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : item.status === "archived" ? "bg-muted text-muted-foreground" : "bg-amber-500/10 text-amber-700 dark:text-amber-400"}`}>
                      {item.status === "completed" ? "Завершена" : item.status === "archived" ? "В архиве" : "Черновик"}
                    </span>
                  </div>
                </button>
              ))}
              {total > pageSize && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3">
                  <p className="text-sm text-muted-foreground">
                    Показано {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} из {total}
                  </p>
                  <div className="flex gap-2">
                    <Button variant="outline" size="sm" disabled={page === 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>
                      <ChevronLeft />Назад
                    </Button>
                    <Button variant="outline" size="sm" disabled={page * pageSize >= total} onClick={() => setPage((value) => value + 1)}>
                      Дальше<ChevronRight />
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
function Filter({
  value,
  set,
  label,
  options,
}: {
  value: string;
  set: (v: string) => void;
  label: string;
  options: Record<string, string>;
}) {
  return (
    <Select value={value} onValueChange={(v) => v && set(v)}>
      <SelectTrigger className="w-48">
        <SelectValue>{label}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {Object.entries(options).map(([v, l]) => (
          <SelectItem key={v} value={v}>
            {l}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border p-4">
      <h3 className="mb-3 font-semibold">{title}</h3>
      {children}
    </div>
  );
}
function Info({ title, text }: { title: string; text: string }) {
  return (
    <div className="rounded-lg bg-muted/40 p-3">
      <div className="text-xs font-medium text-muted-foreground">{title}</div>
      {text ? <ClinicalRichContent html={text} className="mt-1"/> : <div className="mt-1 text-sm">—</div>}
    </div>
  );
}
function VersionField({ title, value }: { title: string; value: unknown }) {
  const html = typeof value === "string" ? value : "";
  return (
    <div className="rounded-lg border p-3">
      <div className="text-xs font-medium text-muted-foreground">{title}</div>
      {html ? <ClinicalRichContent html={html} className="mt-1" /> : <div className="mt-1 text-sm">—</div>}
    </div>
  );
}
function Timeline({
  date: at,
  title,
  author,
  text,
}: {
  date: string;
  title: string;
  author: string;
  text?: string;
}) {
  return (
    <div className="border-l-2 pl-3">
      <div className="text-sm font-medium">{title}</div>
      <div className="text-xs text-muted-foreground">
        {date(at)} · {author || "Автор не указан"}
      </div>
      {text && <ClinicalRichContent html={text} className="mt-1"/>}
    </div>
  );
}
