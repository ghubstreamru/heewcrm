import { useCallback, useEffect, useState } from "react";
import { ArchiveRestore, Download, Eye, Loader2, Paperclip, Plus, Search, ShieldAlert, ShieldCheck, Trash2 } from "lucide-react";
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
  description: string;
  recommendation: string;
  weight: number | null;
  temperature: number | null;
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
    snapshot: {
      record?: Record<string, unknown>;
      items?: Array<Record<string, unknown>>;
      diagnoses?: Array<Record<string, unknown>>;
      addenda?: Array<Record<string, unknown>>;
      document?: Record<string, unknown>;
    } | null;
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

export function MedicalRecordsPage({recordId,navigate}:{recordId?:number|null;navigate?:(path:string)=>void}) {
  const { user } = useAuth();
  const [items, setItems] = useState<RecordRow[]>([]);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [recordType, setRecordType] = useState("all");
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [legalEnvelope, setLegalEnvelope] = useState<LegalEnvelope | null>(null);
  const [legalError, setLegalError] = useState("");
  const [signOpen, setSignOpen] = useState(false);
  const [signPassword, setSignPassword] = useState("");
  const [signConfirmed, setSignConfirmed] = useState(false);
  const [signing, setSigning] = useState(false);
  const [versionPreview, setVersionPreview] = useState<LegalEnvelope["versions"][number] | null>(null);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [addendum, setAddendum] = useState("");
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
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set("query", query.trim());
      if (status !== "all") params.set("status", status);
      if (recordType !== "all") params.set("recordType", recordType);
      const data = await api<{ items: RecordRow[] }>(
        `/api/medical-records?${params}`,
      );
      setItems(data.items);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Не удалось загрузить медкарты",
      );
    } finally {
      setLoading(false);
    }
  }, [query, status, recordType]);
  useEffect(() => {
    const timer = setTimeout(load, 250);
    return () => clearTimeout(timer);
  }, [load]);
  const open = useCallback(async (id: number) => {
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
      } else {
        setLegalEnvelope(null);
        setLegalError("");
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Не удалось открыть запись",
      );
    }
  }, [user]);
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
  useEffect(()=>{if(recordId)void open(recordId)},[recordId, open]);
  const reloadDetail = async () => {
    if (detail) await open(detail.record.id);
  };
  const archiveDraft = async () => {
    if (!detail || detail.record.status !== "draft") return;
    setArchiving(true);
    try {
      await api(`/api/medical-records/${detail.record.id}/archive`, json({ reason: "Удаление черновика пользователем" }));
      setArchiveOpen(false);
      setDetail(null);
      if (recordId) navigate?.("/medical-records");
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
  const addAddendum = async () => {
    if (!detail || !addendum.trim()) return;
    try {
      await api(
        `/api/medical-records/${detail.record.id}/addenda`,
        json({ content: addendum }),
      );
      setAddendum("");
      await reloadDetail();
      toast.success("Дополнение добавлено");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Ошибка");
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
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        await api(
          `/api/medical-records/${detail.record.id}/attachments`,
          json({
            fileName: file.name,
            mimeType: file.type,
            dataUrl: reader.result,
          }),
        );
        await reloadDetail();
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Ошибка загрузки");
      }
    };
    reader.readAsDataURL(file);
  };
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold">Медицинские карты</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Реестр клинических записей, история изменений и дополнения.
        </p>
      </div>
      <Card>
        <CardContent className="flex flex-wrap gap-3 p-3">
          <div className="relative min-w-64 flex-1">
            <Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" />
            <Input
              className="pl-9"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Питомец, клиент, врач, диагноз"
            />
          </div>
          <Filter
            value={status}
            set={setStatus}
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
            set={setRecordType}
            label={recordType === "all" ? "Все типы" : recordTypes[recordType]}
            options={{ all: "Все типы", ...recordTypes }}
          />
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
                <div className="flex min-h-48 flex-col items-center justify-center px-4 text-center">
                  <p className="font-medium">Медкарты не найдены</p>
                  <p className="mt-1 text-sm text-muted-foreground">Измените фильтры или начните приём из расписания.</p>
                </div>
              )}
              {items.map((item) => (
                <button
                  key={item.id}
                  onClick={() => open(item.id)}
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
                      {item.weight != null && <span>{item.weight} кг</span>}
                      {item.temperature != null && <span>{item.temperature} °C</span>}
                      {item.itemsCount > 0 && <span>Назначений: {item.itemsCount}</span>}
                      {item.addendaCount > 0 && <span>Дополнений: {item.addendaCount}</span>}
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
            </div>
          )}
        </CardContent>
      </Card>
      <Dialog
        open={Boolean(detail)}
        onOpenChange={(value) => {if(!value){setDetail(null);if(recordId)navigate?.("/medical-records")}}}
      >
        <DialogContent className="max-h-[94vh] overflow-y-auto p-0 sm:max-w-6xl">
          {detail && (
            <>
              <div className="sticky top-0 z-10 border-b bg-background/95 px-5 py-4 backdrop-blur supports-[backdrop-filter]:bg-background/85">
                <DialogHeader>
                  <DialogTitle className="flex flex-wrap items-center gap-2 pr-8">
                    <span>{detail.record.petName} · {recordTypes[detail.record.recordType] || "Неизвестный тип записи"}</span>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${detail.record.status === "completed" ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : detail.record.status === "archived" ? "bg-muted text-muted-foreground" : "bg-amber-500/10 text-amber-700 dark:text-amber-400"}`}>
                      {detail.record.status === "completed" ? "Завершена" : detail.record.status === "archived" ? "В архиве" : "Черновик"}
                    </span>
                  </DialogTitle>
                </DialogHeader>
                <p className="mt-1 text-xs text-muted-foreground">№ {detail.record.id} · {date(detail.record.createdAt)} · {detail.record.authorName || detail.record.doctorName || "Автор не указан"}</p>
              </div>
              <div className="space-y-4 px-5 pb-6">
              <div className="flex flex-wrap justify-end gap-2 pt-4">
                <Button variant="outline" onClick={()=>navigate?.(`/pets/${detail.record.petId}`)}>Питомец</Button>
                <Button variant="outline" onClick={()=>navigate?.(`/clients/${detail.record.clientId}`)}>Владелец</Button>
                {detail.record.appointmentId&&<Button variant="outline" onClick={()=>navigate?.(`/appointments/${detail.record.appointmentId}`)}>Исходный приём</Button>}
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
              {(detail.record.status === "draft" || detail.attachments.length > 0) && <Section title="Файлы">
                <div className="space-y-1">
                  {detail.attachments.map((item) => (
                    <a
                      key={item.id}
                      href={`/api/medical-records/${detail.record.id}/attachments/${item.id}`}
                      target="_blank"
                      className="flex items-center gap-2 text-sm underline"
                    >
                      <Paperclip className="size-4" />
                      {item.fileName} · {Math.ceil(item.sizeBytes / 1024)} КБ
                    </a>
                  ))}
                </div>
                {detail.record.status === "draft" && <Label className="mt-3 inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm">
                  <Paperclip className="size-4" />
                  Прикрепить файл
                  <Input className="hidden" type="file" onChange={upload} />
                </Label>}
              </Section>}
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
                              <Button size="sm" variant="outline" onClick={() => setVersionPreview(version)}><Eye />Открыть</Button>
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
                  )}{" "}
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
                    <div className="flex justify-end"><Button onClick={addAddendum}>Добавить</Button></div>
                  </div>
                )}
              </Section>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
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
      <Dialog open={Boolean(versionPreview)} onOpenChange={(open) => { if (!open) setVersionPreview(null); }}>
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
              <div className="break-all rounded-lg bg-muted/40 p-3 font-mono text-xs">SHA-256 {versionPreview.snapshotHash}</div>
              {versionPreview.snapshot?.record ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <VersionField title="Жалобы" value={versionPreview.snapshot.record.complaint} />
                  <VersionField title="Осмотр" value={versionPreview.snapshot.record.description} />
                  <VersionField title="Диагноз" value={versionPreview.snapshot.record.diagnosis} />
                  <VersionField title="Рекомендации" value={versionPreview.snapshot.record.recommendation} />
                </div>
              ) : <p className="text-sm text-muted-foreground">Содержимое snapshot недоступно для отображения.</p>}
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
              <p className="text-xs text-muted-foreground">Это сохранённый snapshot, а не текущие данные формы. Он нужен для проверки того, что именно было подписано и выдано в конкретный момент.</p>
            </>
          )}
        </DialogContent>
      </Dialog>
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
