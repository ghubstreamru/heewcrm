import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArchiveRestore,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  Download,
  FileText,
  HeartPulse,
  Info as InfoIcon,
  Loader2,
  MessageSquareText,
  Paperclip,
  Pill,
  Plus,
  Printer,
  ShieldAlert,
  ShieldCheck,
  Stethoscope,
  Thermometer,
  Trash2,
  UserRound,
  Weight,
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
import {
  RecordContextSection,
  RecordFact,
  RecordWorkspace,
} from "@/components/ui/record-workspace";
import { AnimalTypeIcon } from "@/components/clients/animal-type-icon";
import { animalTypeLabel } from "@/components/clients/animal-type-data";
import {
  petAgeLabel,
  petSexLabel,
} from "@/components/medical/clinical-pet-header";
import { TaskCreateDialog } from "@/components/tasks/task-create-dialog";
import { ClinicalRichContent, ClinicalRichEditor } from "@/components/medical/clinical-rich-editor";
import { useAuth } from "@/context/auth-context";
import { domainLabel } from "@/lib/domain-labels";
import {
  api,
  buildVersionDiff,
  date,
  fileSize,
  invoiceStatuses,
  isImage,
  itemTypes,
  json,
  money,
  readAsDataUrl,
  recordStatusBadge,
  recordTypes,
  type Detail,
  type LegalEnvelope,
  type VersionDiff,
} from "@/components/medical/medical-records-shared";
import { cn } from "@/lib/utils";

export function MedicalRecordDetail({
  recordId,
  navigate,
}: {
  recordId: number;
  navigate?: (path: string) => void;
}) {
  const { user } = useAuth();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [detailError, setDetailError] = useState("");
  const [detailLoading, setDetailLoading] = useState(false);
  const [legalEnvelope, setLegalEnvelope] = useState<LegalEnvelope | null>(null);
  const [legalError, setLegalError] = useState("");
  const [tab, setTab] = useState("record");
  const [signOpen, setSignOpen] = useState(false);
  const [signPassword, setSignPassword] = useState("");
  const [signConfirmed, setSignConfirmed] = useState(false);
  const [signing, setSigning] = useState(false);
  const [versionPreview, setVersionPreview] = useState<LegalEnvelope["versions"][number] | null>(null);
  const [versionDiff, setVersionDiff] = useState<VersionDiff | null | undefined>(undefined);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [completeOpen, setCompleteOpen] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [completeLinkedAppointment, setCompleteLinkedAppointment] = useState(true);
  const [addendum, setAddendum] = useState("");
  const [addendumFiles, setAddendumFiles] = useState<Array<{ file: File; caption: string }>>([]);
  const [addendumSending, setAddendumSending] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [pendingCaption, setPendingCaption] = useState("");
  const [uploading, setUploading] = useState(false);
  const [attachmentView, setAttachmentView] = useState<"timeline" | "grid">("timeline");
  const [previewAttachment, setPreviewAttachment] = useState<Detail["attachments"][number] | null>(null);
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
  const [diarySummary, setDiarySummary] = useState<any>(null);
  const open = useCallback(async (id: number) => {
    setDetailLoading(true);
    setDetailError("");
    setDetail(null);
    setLegalEnvelope(null);
    setLegalError("");
    try {
      const rec = await api<Detail>(`/api/medical-records/${id}`);
      setDetail(rec);
      if (rec.record?.petId) {
        try {
          const ds = await api<any>(`/api/clinical/pets/${rec.record.petId}/diary-summary`);
          setDiarySummary(ds);
        } catch {
          setDiarySummary(null);
        }
      }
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
    void open(recordId);
  }, [recordId, open]);
  const backToList = () => {
    // список хранит фильтры в query своей ссылки, возвращаемся к ним же
    navigate?.(`/medical-records${window.location.search}`);
  };
  const reloadDetail = async () => {
    await open(recordId);
  };
  const archiveDraft = async () => {
    if (!detail || detail.record.status !== "draft") return;
    setArchiving(true);
    try {
      await api(`/api/medical-records/${detail.record.id}/archive`, json({ reason: "Удаление черновика пользователем" }));
      setArchiveOpen(false);
      backToList();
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
      toast.success("Черновик восстановлен");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось восстановить черновик");
    } finally {
      setArchiving(false);
    }
  };
  const completeDraft = async () => {
    if (!detail || detail.record.status !== "draft") return;
    setCompleting(true);
    try {
      const res = await api<{ success: boolean; appointmentCompleted?: boolean }>(
        `/api/medical-records/${detail.record.id}/complete`,
        json({ completeAppointment: completeLinkedAppointment }),
      );
      setCompleteOpen(false);
      await reloadDetail();
      if (res.appointmentCompleted) {
        toast.success("Медицинская запись и приём успешно завершены");
      } else {
        toast.success("Медицинская запись зафиксирована и завершена");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось завершить запись");
    } finally {
      setCompleting(false);
    }
  };
  const submitAddendum = async () => {
    if (!detail || !addendum.trim() || addendumSending) return;
    if (addendumFiles.some((item) => item.file.size > 5 * 1024 * 1024)) {
      toast.error("Максимальный размер файла — 5 МБ");
      return;
    }
    setAddendumSending(true);
    try {
      const attachments = await Promise.all(
        addendumFiles.map(async (item) => ({
          fileName: item.file.name,
          mimeType: item.file.type || "application/octet-stream",
          caption: item.caption.trim(),
          dataUrl: await readAsDataUrl(item.file),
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
  const pickFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file || !detail) return;
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Максимальный размер файла — 5 МБ");
      return;
    }
    setPendingFile(file);
    setPendingCaption("");
    event.target.value = "";
  };
  const upload = async () => {
    if (!pendingFile || !detail) return;
    setUploading(true);
    try {
      await api(
        `/api/medical-records/${detail.record.id}/attachments`,
        json({
          fileName: pendingFile.name,
          mimeType: pendingFile.type,
          caption: pendingCaption.trim(),
          dataUrl: await readAsDataUrl(pendingFile),
        }),
      );
      setPendingFile(null);
      setPendingCaption("");
      await reloadDetail();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Ошибка загрузки");
    } finally {
      setUploading(false);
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

  if (detailError) {
    return (
      <Card>
        <CardContent className="flex min-h-48 flex-col items-center justify-center gap-3 p-6 text-center">
          <ShieldAlert className="size-8 text-destructive" />
          <p className="font-medium">Не удалось открыть медкарту</p>
          <p className="max-w-md text-sm text-muted-foreground">{detailError}</p>
          <Button variant="outline" onClick={backToList}>Вернуться к списку</Button>
        </CardContent>
      </Card>
    );
  }
  if (detailLoading || !detail) {
    return (
      <Card>
        <CardContent className="flex h-48 items-center justify-center">
          <Loader2 className="animate-spin" />
        </CardContent>
      </Card>
    );
  }

  const status = recordStatusBadge(detail.record.status);
  const summary = detail.clinicalSummary;
  const allergies = summary?.conditions.filter((item) => item.conditionType === "allergy") || [];
  const chronic = summary?.conditions.filter((item) => item.conditionType === "chronic") || [];
  const currentWeight = summary?.weights[0];
  const canViewLegal = user?.permissions.includes("document_signatures.view") ?? false;
  const canSign = user?.permissions.includes("document_signatures.sign") ?? false;
  const canWrite = user?.permissions.includes("medical_records.write") ?? false;
  const latestVersion = legalEnvelope?.versions[0];
  const signedByMe = Boolean(
    latestVersion?.signatures.some((signature) => signature.signer.membershipId === user?.id),
  );
  const sortedDiagnoses = [...detail.structuredDiagnoses].sort((a, b) =>
    Number(b.status === "confirmed") - Number(a.status === "confirmed"),
  );

  return (
    <RecordWorkspace
      backLabel="К списку медкарт"
      onBack={backToList}
      activeTab={tab}
      onTabChange={setTab}
      tabs={[
        { id: "record", label: "Протокол приёма" },
        { id: "history", label: `Дополнения и версии${detail.addenda.length ? ` · ${detail.addenda.length}` : ""}` },
        { id: "files", label: `Вложения${detail.attachments.length ? ` · ${detail.attachments.length}` : ""}` },
      ]}
      actions={
        <>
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
          {detail.record.status === "completed" && canViewLegal && latestVersion && (
            <>
              {canSign && !signedByMe && (
                <Button onClick={() => setSignOpen(true)}>
                  <ShieldCheck className="size-4" />
                  Подписать ЭП
                </Button>
              )}
              <Button asChild variant="outline">
                <a href={`/api/legal-documents/medical_record/${detail.record.id}/export`} download>
                  <Printer className="size-4" />
                  Экспорт / Печать
                </a>
              </Button>
            </>
          )}
          {detail.record.status === "draft" && (
            <>
              {canWrite && (
                <Button
                  onClick={() => {
                    setCompleteLinkedAppointment(true);
                    setCompleteOpen(true);
                  }}
                  className="bg-primary hover:bg-primary/90 text-primary-foreground font-medium"
                >
                  <CheckCircle2 className="size-4" />
                  Завершить запись
                </Button>
              )}
              <Button variant="destructive" onClick={() => setArchiveOpen(true)}>
                <Trash2 className="size-4" />
                Удалить черновик
              </Button>
            </>
          )}
          {detail.record.status === "archived" && (
            <Button variant="outline" disabled={archiving} onClick={restoreDraft}>
              <ArchiveRestore className="size-4" />
              Восстановить
            </Button>
          )}
        </>
      }
      sidebar={
        <div className="space-y-4">
          <div className="flex min-w-0 items-center gap-3 rounded-xl bg-gradient-to-br from-muted/70 to-background p-3">
            <AnimalTypeIcon type={summary?.pet.type} className="size-12 shrink-0" iconClassName="size-6.5" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <h1 className="truncate text-lg font-semibold tracking-tight">{detail.record.petName}</h1>
                {status && (
                  <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-semibold", status.className)}>
                    {status.label}
                  </span>
                )}
              </div>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                {[summary ? animalTypeLabel(summary.pet.type) : "", summary?.pet.breed].filter(Boolean).join(" · ") || "Вид не указан"}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {summary?.pet.birthday && <span>{petAgeLabel(summary.pet.birthday)}</span>}
            <span>{summary ? petSexLabel(summary.pet.sex) : ""}</span>
            {summary?.pet.chipNumber && <span>Чип {summary.pet.chipNumber}</span>}
          </div>

          <Button variant="outline" size="sm" className="w-full" onClick={() => navigate?.(`/pets/${detail.record.petId}`)}>
            <UserRound className="size-4" />
            Карточка питомца
          </Button>

          <RecordContextSection title="Владелец">
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className="min-w-0 truncate">{detail.record.clientName}</span>
              <Button size="sm" variant="ghost" className="h-7 shrink-0 px-2 text-xs" onClick={() => navigate?.(`/clients/${detail.record.clientId}`)}>
                Открыть
              </Button>
            </div>
          </RecordContextSection>

          {(allergies.length > 0 || chronic.length > 0) && (
            <RecordContextSection title="Клинические риски">
              {allergies.length > 0 && (
                <div className="mb-2 rounded-lg border border-red-200/70 bg-red-50/60 p-2.5 dark:border-red-900/40 dark:bg-red-950/20">
                  <p className="mb-1 flex items-center gap-1 text-xs font-semibold text-red-700">
                    <AlertTriangle className="size-3.5" />
                    Аллергии
                  </p>
                  <ul className="space-y-1 text-sm">
                    {allergies.map((item) => (
                      <li key={item.id} className="truncate font-medium text-red-800/90" title={item.details || item.name}>
                        {item.name}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {chronic.length > 0 && (
                <div className="rounded-lg border border-amber-200/70 bg-amber-50/60 p-2.5 dark:border-amber-900/40 dark:bg-amber-950/20">
                  <p className="mb-1 flex items-center gap-1 text-xs font-semibold text-amber-700">
                    <HeartPulse className="size-3.5" />
                    Хронические состояния
                  </p>
                  <ul className="space-y-1 text-sm">
                    {chronic.map((item) => (
                      <li key={item.id} className="truncate font-medium" title={item.details || item.name}>
                        {item.name}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </RecordContextSection>
          )}

          <RecordContextSection title="Показатели визита">
            {(detail.record.weight != null || detail.record.temperature != null || currentWeight) ? (
              <div className="grid grid-cols-2 gap-2">
                {detail.record.weight != null && (
                  <VitalTile icon={Weight} label="Вес" value={`${detail.record.weight.toLocaleString("ru-RU")} кг`} tone="sky" />
                )}
                {detail.record.temperature != null && (
                  <VitalTile icon={Thermometer} label="Температура" value={`${detail.record.temperature.toLocaleString("ru-RU")} °C`} tone="orange" />
                )}
                {currentWeight && detail.record.weight == null && (
                  <VitalTile icon={Weight} label="Последний вес" value={`${currentWeight.weight.toLocaleString("ru-RU")} кг`} tone="sky" muted />
                )}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Показатели не зафиксированы.</p>
            )}
          </RecordContextSection>

          <RecordContextSection title="Контекст записи">
            <RecordFact label="Запись" value={`№ ${detail.record.id}`} />
            <RecordFact label="Создана" value={date(detail.record.createdAt)} />
            <RecordFact label="Врач" value={detail.record.doctorName || detail.record.authorName || "Не указан"} />
            <RecordFact label="Тип" value={recordTypes[detail.record.recordType] || "Другое"} />
            {detail.record.appointmentId && (
              <div className="pt-1.5">
                <Button size="sm" variant="outline" className="w-full" onClick={() => navigate?.(`/appointments/${detail.record.appointmentId}`)}>
                  <CalendarClock className="size-4" />
                  Приём и эпизод
                </Button>
              </div>
            )}
          </RecordContextSection>

          {detail.invoice && (
            <RecordContextSection title="Счёт">
              <div className="rounded-lg border p-2.5 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">№ {detail.invoice.id}</span>
                  <span className="rounded-full border px-1.5 py-0.5 text-[11px] text-muted-foreground">
                    {invoiceStatuses[detail.invoice.status] || "Неизвестный"}
                  </span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {money(detail.invoice.amount)} · оплачено {money(detail.invoice.paidAmount)}
                </p>
                <Button size="sm" variant="ghost" className="mt-1 h-7 w-full px-2 text-xs" onClick={() => navigate?.("/billing")}>
                  Открыть в счетах
                </Button>
              </div>
            </RecordContextSection>
          )}
        </div>
      }
    >
      {tab === "record" && (
        <div className="space-y-4">
          {detail.record.status === "draft" && detail.record.appointmentId && detail.record.appointmentStatus !== "completed" && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-blue-500/30 bg-blue-500/5 p-3.5 text-sm">
              <div className="flex items-start gap-2.5">
                <InfoIcon className="mt-0.5 size-4 shrink-0 text-blue-600 dark:text-blue-400" />
                <div>
                  <p className="font-medium text-foreground">
                    Запись заполняется в рамках приёма №{detail.record.appointmentId}
                    {detail.record.appointmentAt ? ` (${date(detail.record.appointmentAt)})` : ""}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Вы можете завершить запись прямо здесь — связанный приём также будет переведён в статус «Завершён».
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {canWrite && (
                  <Button
                    size="sm"
                    onClick={() => {
                      setCompleteLinkedAppointment(true);
                      setCompleteOpen(true);
                    }}
                    className="h-8 text-xs font-medium bg-primary hover:bg-primary/90 text-primary-foreground gap-1"
                  >
                    <CheckCircle2 className="size-3.5" />
                    Завершить запись
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs"
                  onClick={() => navigate?.(`/appointments/${detail.record.appointmentId}`)}
                >
                  Перейти в приём →
                </Button>
              </div>
            </div>
          )}
          {/* Виджет домашнего дневника и комплаенса (D4.6) */}
          {diarySummary && (diarySummary.compliance?.totalLogged > 0 || diarySummary.recentAlerts?.length > 0) && (
            <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4 text-sm space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <HeartPulse className="size-4 text-emerald-600 dark:text-emerald-400" />
                  <span className="font-semibold text-foreground">Домашний мониторинг и соблюдение назначений</span>
                </div>
                {diarySummary.compliance?.complianceRate != null && (
                  <span className={cn(
                    "rounded-full px-2.5 py-0.5 text-xs font-semibold",
                    diarySummary.compliance.complianceRate >= 80
                      ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-400"
                      : "bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-400"
                  )}>
                    Комплаенс: {diarySummary.compliance.complianceRate}%
                  </span>
                )}
              </div>

              <div className="grid gap-2 sm:grid-cols-3 text-xs">
                <div className="rounded-lg bg-background/60 p-2 border">
                  <span className="text-muted-foreground">Принято доз:</span>
                  <p className="font-semibold mt-0.5">{diarySummary.compliance?.takenCount || 0} из {diarySummary.compliance?.totalLogged || 0}</p>
                </div>
                <div className="rounded-lg bg-background/60 p-2 border">
                  <span className="text-muted-foreground">Пропусков:</span>
                  <p className="font-semibold mt-0.5">{diarySummary.compliance?.skippedCount || 0}</p>
                </div>
                <div className="rounded-lg bg-background/60 p-2 border">
                  <span className="text-muted-foreground">Побочных реакций:</span>
                  <p className={cn("font-semibold mt-0.5", diarySummary.compliance?.adverseCount > 0 ? "text-red-600" : "")}>
                    {diarySummary.compliance?.adverseCount || 0}
                  </p>
                </div>
              </div>

              {diarySummary.recentAlerts?.length > 0 && (
                <div className="border-t border-emerald-500/20 pt-2 space-y-1">
                  <p className="text-xs font-medium text-amber-800 dark:text-amber-400">
                    Тревожные отметки владельца за последнее время:
                  </p>
                  {diarySummary.recentAlerts.slice(0, 2).map((alert: any) => (
                    <p key={alert.id} className="text-xs text-muted-foreground">
                      • {date(alert.entryDate)}: {alert.notes || "Зафиксированы тревожные симптомы"}
                    </p>
                  ))}
                </div>
              )}
            </div>
          )}

          <Info title="Жалобы и анамнез" icon={MessageSquareText} text={detail.record.complaint} />
          <Info title="Объективный осмотр" icon={Stethoscope} text={detail.record.description} />
          <Section title="Диагнозы" icon={ClipboardList}>
            {sortedDiagnoses.length ? (
              <div className="space-y-2">
                {sortedDiagnoses.map((item, index) => (
                  <div key={item.id} className={cn("rounded-lg border p-3", index === 0 && item.status === "confirmed" ? "border-emerald-300/60 bg-emerald-50/40 dark:border-emerald-900/40 dark:bg-emerald-950/20" : "bg-muted/30")}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold">{item.label}</span>
                      <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", item.status === "confirmed" ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : "bg-amber-500/10 text-amber-700 dark:text-amber-400")}>
                        {item.status === "confirmed" ? "Подтверждённый" : "Предварительный"}
                      </span>
                      {item.catalogStatus === "deactivated" && (
                        <span className="text-xs text-muted-foreground">справочник деактивирован</span>
                      )}
                    </div>
                    {item.clinicalNote && <p className="mt-1 text-sm text-muted-foreground">{item.clinicalNote}</p>}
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
                Структурированные диагнозы не добавлены. В карточке отображается свободный текст диагноза ниже.
              </p>
            )}
            {detail.record.diagnosis && (
              <div className="mt-3 rounded-lg bg-muted/40 p-3">
                <div className="text-xs font-medium text-muted-foreground">
                  {detail.structuredDiagnoses.length ? "Свободный текст диагноза" : "Диагноз"}
                </div>
                <ClinicalRichContent html={detail.record.diagnosis} className="mt-1" />
              </div>
            )}
            {detail.record.status === "draft" && (
              <div className="mt-3 rounded-lg border border-dashed p-3">
                <p className="mb-2 text-xs font-medium text-muted-foreground">Добавить структурированный диагноз</p>
                <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                  <Input
                    value={clinical.name}
                    onChange={(e) => setClinical({ ...clinical, itemType: "diagnosis", name: e.target.value })}
                    placeholder="Название диагноза"
                  />
                  <Button onClick={addClinical} disabled={!clinical.name.trim()}>
                    <Plus />
                    Добавить
                  </Button>
                </div>
              </div>
            )}
          </Section>
          <Info title="Рекомендации владельцу" icon={HeartPulse} text={detail.record.recommendation} />
          <Section title="Назначения и манипуляции" icon={Pill}>
            {detail.items.length ? (
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full min-w-[720px] text-sm">
                  <thead>
                    <tr className="border-b bg-muted/40 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      <th className="px-3 py-2">Тип</th>
                      <th className="px-3 py-2">Наименование</th>
                      <th className="px-3 py-2">Дозировка</th>
                      <th className="px-3 py-2">Кратность</th>
                      <th className="px-3 py-2">Длительность</th>
                      <th className="px-3 py-2">Комментарий</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.items.map((item) => (
                      <tr key={item.id} className="border-b last:border-0">
                        <td className="px-3 py-2 text-xs font-medium">{itemTypes[item.itemType] || item.itemType}</td>
                        <td className="px-3 py-2 font-medium">{item.name}</td>
                        <td className="px-3 py-2 text-muted-foreground">{item.dosage || "—"}</td>
                        <td className="px-3 py-2 text-muted-foreground">{item.frequency || "—"}</td>
                        <td className="px-3 py-2 text-muted-foreground">{item.duration || "—"}</td>
                        <td className="px-3 py-2 text-muted-foreground">{item.details || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Структурированные назначения и процедуры не добавлены.</p>
            )}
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
                  onChange={(e) => setClinical({ ...clinical, name: e.target.value })}
                  placeholder="Название"
                />
                <Input
                  value={clinical.details}
                  onChange={(e) => setClinical({ ...clinical, details: e.target.value })}
                  placeholder="Комментарий"
                />
                <Input
                  value={clinical.dosage}
                  onChange={(e) => setClinical({ ...clinical, dosage: e.target.value })}
                  placeholder="Дозировка"
                />
                <Input
                  value={clinical.frequency}
                  onChange={(e) => setClinical({ ...clinical, frequency: e.target.value })}
                  placeholder="Частота (например, 2 раза в день)"
                />
                <Input
                  value={clinical.duration}
                  onChange={(e) => setClinical({ ...clinical, duration: e.target.value })}
                  placeholder="Длительность (например, 7 дней)"
                />
                <Button onClick={addClinical}>
                  <Plus />
                  Добавить
                </Button>
              </div>
            )}
          </Section>
          <Section title="Аллергии и хронические состояния" icon={AlertTriangle}>
            <div className="flex flex-wrap gap-2">
              {detail.conditions.length === 0 && (
                <p className="text-sm text-muted-foreground">У питомца нет зарегистрированных аллергий и хронических состояний.</p>
              )}
              {detail.conditions.map((item) => (
                <span
                  key={item.id}
                  className={cn(
                    "rounded-full border px-3 py-1 text-sm",
                    item.conditionType === "allergy" && "border-red-200 bg-red-50/60 text-red-800 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300",
                  )}
                  title={item.details || undefined}
                >
                  {item.conditionType === "allergy" ? "Аллергия" : "Хроническое"}: {item.name}
                </span>
              ))}
            </div>
            {detail.record.status === "draft" && (
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <Filter
                  value={condition.conditionType}
                  set={(v) => setCondition({ ...condition, conditionType: v })}
                  label={condition.conditionType === "allergy" ? "Аллергия" : "Хроническое состояние"}
                  options={{ allergy: "Аллергия", chronic: "Хроническое состояние" }}
                />
                <Input
                  value={condition.name}
                  onChange={(e) => setCondition({ ...condition, name: e.target.value })}
                  placeholder="Название"
                />
                <Input
                  value={condition.details}
                  onChange={(e) => setCondition({ ...condition, details: e.target.value })}
                  placeholder="Комментарий"
                />
                <Button onClick={addCondition}>
                  <Plus />
                  Добавить состояние
                </Button>
              </div>
            )}
          </Section>
        </div>
      )}

      {tab === "history" && (
        <div className="space-y-4">
          {detail.record.status === "completed" && canViewLegal && (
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
                      <p className="mt-1 text-xs text-muted-foreground">Контрольная сумма пересчитана по каноническому snapshot и proof каждой подписи.</p>
                    </div>
                  </div>
                  <p className="text-sm text-muted-foreground">Версия — это зафиксированный экземпляр медкарты на конкретный момент. Подпись относится только к нему; последующее дополнение создаёт следующую версию и не меняет уже подписанную.</p>
                  {legalEnvelope.versions.map((version) => (
                    <div key={version.id} className="rounded-lg border p-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="font-medium">Версия {version.versionNumber} · {version.versionKind === "correction" ? "дополнение" : "завершённая запись"}</p>
                          {version.correctionReason && <p className="mt-1 text-xs text-muted-foreground">{version.correctionReason}</p>}
                          <details className="group mt-1">
                            <summary className="inline-flex cursor-pointer list-none items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground">
                              <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" />
                              Контрольная сумма
                            </summary>
                            <p className="mt-1 break-all font-mono text-[11px] text-muted-foreground">SHA-256 {version.snapshotHash}</p>
                          </details>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-muted-foreground">{date(version.createdAt)}</span>
                          <Button size="sm" variant="outline" onClick={() => openVersionPreview(version)}><EyeIcon />Открыть</Button>
                        </div>
                      </div>
                      <div className="mt-2 space-y-1">
                        {version.signatures.length ? version.signatures.map((signature) => (
                          <p key={signature.id} className="text-sm">
                            <ShieldCheck className="mr-1 inline size-3.5 text-emerald-600" />
                            {signature.signer.name || "Сотрудник"} · {date(signature.signedAt)} · простая электронная подпись
                          </p>
                        )) : <p className="text-sm text-muted-foreground">Подписей пока нет</p>}
                      </div>
                    </div>
                  ))}
                  <div className="flex flex-wrap justify-end gap-2">
                    <Button asChild variant="outline">
                      <a href={`/api/legal-documents/medical_record/${detail.record.id}/export`} download>
                        <Download />
                        Экспорт с проверкой
                      </a>
                    </Button>
                    {canSign && !signedByMe && (
                      <Button onClick={() => setSignOpen(true)}><ShieldCheck />Подписать текущую версию</Button>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">Метод подтверждает сотрудника паролем в активной сессии и не является квалифицированной электронной подписью.</p>
                </div>
              ) : <p className="text-sm text-muted-foreground">Неизменяемая версия ещё не сформирована.</p>}
            </Section>
          )}
          <Section title="Хронология">
            <div className="space-y-3">
              <Timeline
                date={detail.record.createdAt}
                title="Запись создана"
                author={detail.record.authorName || detail.record.doctorName}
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
                  author={detail.record.authorName || detail.record.doctorName}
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
          </Section>
          {detail.record.status === "completed" && (
            <Section title="Новое клиническое дополнение">
              <p className="mb-2 text-xs text-muted-foreground">Исходный документ останется без изменений, а дополнение создаст следующую неизменяемую версию.</p>
              <ClinicalRichEditor value={addendum} onChange={setAddendum} petId={detail.record.petId} contextType="medical_addendum" contextId={detail.record.id} minHeight="150px" placeholder="Новое дополнение, фото или видео без изменения завершённого текста"/>
              {addendumFiles.length > 0 && (
                <div className="mt-2 space-y-1.5">
                  {addendumFiles.map((item, index) => (
                    <div key={`${item.file.name}-${index}`} className="rounded-md border bg-background px-3 py-2">
                      <div className="flex items-center justify-between gap-2 text-sm">
                        <span className="flex min-w-0 items-center gap-2">
                          <Paperclip className="size-4 shrink-0 text-muted-foreground" />
                          <span className="truncate">{item.file.name}</span>
                          <span className="shrink-0 text-xs text-muted-foreground">{fileSize(item.file.size)}</span>
                        </span>
                        <button
                          type="button"
                          aria-label={`Убрать файл ${item.file.name}`}
                          className="rounded p-1 text-muted-foreground hover:bg-muted"
                          onClick={() => setAddendumFiles(addendumFiles.filter((_, i) => i !== index))}
                        >
                          <X className="size-4" />
                        </button>
                      </div>
                      <Input
                        value={item.caption}
                        onChange={(event) =>
                          setAddendumFiles(
                            addendumFiles.map((f, i) =>
                              i === index ? { ...f, caption: event.target.value } : f,
                            ),
                          )
                        }
                        placeholder="Подпись к файлу (необязательно)"
                        className="mt-1.5 h-8 text-xs"
                      />
                    </div>
                  ))}
                </div>
              )}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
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
                        setAddendumFiles([
                          ...addendumFiles,
                          ...files.map((file) => ({ file, caption: "" })),
                        ]);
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
            </Section>
          )}
        </div>
      )}

      {tab === "files" && (
        <div className="space-y-4">
          <Section
            title="Вложения"
            action={detail.record.status === "draft" ? (
              pendingFile ? (
                <div className="flex items-center gap-2">
                  <Input
                    value={pendingCaption}
                    onChange={(event) => setPendingCaption(event.target.value)}
                    placeholder="Подпись к файлу (необязательно)"
                    className="h-9 w-56 text-xs"
                  />
                  <Button size="sm" className="h-9" onClick={() => void upload()} disabled={uploading}>
                    {uploading ? <Loader2 className="size-4 animate-spin" /> : null}
                    Загрузить
                  </Button>
                  <Button size="sm" variant="outline" className="h-9" onClick={() => setPendingFile(null)}>
                    Отмена
                  </Button>
                </div>
              ) : (
                <Label className="inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm">
                  <Paperclip className="size-4" />
                  Прикрепить файл
                  <Input className="hidden" type="file" onChange={pickFile} />
                </Label>
              )
            ) : undefined}
          >
            {detail.attachments.length ? (
              <>
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className="inline-flex rounded-md border bg-muted/40 p-0.5">
                    {(["timeline", "grid"] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setAttachmentView(mode)}
                        className={cn(
                          "rounded px-3 py-1 text-xs font-medium transition-colors",
                          attachmentView === mode
                            ? "bg-background shadow-sm"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {mode === "timeline" ? "История по дням" : "Все файлы"}
                      </button>
                    ))}
                  </div>
                  <p className="text-xs text-muted-foreground">Файлов: {detail.attachments.length}</p>
                </div>

                {attachmentView === "timeline" ? (
                  <div className="space-y-4">
                    {Object.entries(
                      detail.attachments.reduce<Record<string, typeof detail.attachments>>((groups, item) => {
                        const day = String(item.createdAt || "").slice(0, 10);
                        (groups[day] ||= []).push(item);
                        return groups;
                      }, {}),
                    )
                      .sort(([a], [b]) => b.localeCompare(a))
                      .map(([day, items]) => (
                        <div key={day}>
                          <div className="mb-2 flex items-center gap-2">
                            <span className="text-sm font-semibold">
                              {new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric" }).format(new Date(`${day}T00:00:00`))}
                            </span>
                            <span className="text-xs text-muted-foreground">· {items.length} {items.length === 1 ? "файл" : items.length < 5 ? "файла" : "файлов"}</span>
                            <span className="h-px flex-1 bg-border" />
                          </div>
                          <div className="flex flex-wrap gap-3">
                            {items.map((item) => (
                              <AttachmentCard
                                key={item.id}
                                item={item}
                                recordId={detail.record.id}
                                onPreview={isImage(item.mimeType) ? () => setPreviewAttachment(item) : undefined}
                              />
                            ))}
                          </div>
                        </div>
                      ))}
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-3">
                    {detail.attachments.map((item) => (
                      <AttachmentCard
                        key={item.id}
                        item={item}
                        recordId={detail.record.id}
                        onPreview={isImage(item.mimeType) ? () => setPreviewAttachment(item) : undefined}
                      />
                    ))}
                  </div>
                )}
              </>
            ) : (
              <p className="text-sm text-muted-foreground">Файлы не прикреплены.</p>
            )}
          </Section>
        </div>
      )}

      <Dialog
        open={Boolean(previewAttachment)}
        onOpenChange={(open) => {
          if (!open) setPreviewAttachment(null);
        }}
      >
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-4xl">
          {previewAttachment && (
            <>
              <DialogHeader>
                <DialogTitle className="truncate pr-8">{previewAttachment.fileName}</DialogTitle>
              </DialogHeader>
              <img
                src={`/api/medical-records/${detail.record.id}/attachments/${previewAttachment.id}`}
                alt={previewAttachment.fileName}
                className="mx-auto max-h-[70vh] w-auto rounded-lg object-contain"
              />
              <div className="text-sm">
                <p className="font-medium">{previewAttachment.caption || "Без подписи"}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {previewAttachment.mimeType} · {fileSize(previewAttachment.sizeBytes)} ·{" "}
                  {previewAttachment.createdAt ? date(previewAttachment.createdAt) : ""}
                </p>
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
      <AlertDialog open={completeOpen} onOpenChange={setCompleteOpen}>
        <AlertDialogContent className="sm:max-w-[480px]">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-lg">
              <CheckCircle2 className="size-5 text-primary" />
              Завершить медицинскую запись?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-left text-sm text-muted-foreground">
              После завершения запись будет зафиксирована: прямое редактирование основных полей закроется, а дальнейшие уточнения вносятся через клинические дополнения (Addenda).
            </AlertDialogDescription>
          </AlertDialogHeader>

          {detail.record.appointmentId && detail.record.appointmentStatus !== "completed" ? (
            <div className="rounded-lg border border-blue-500/20 bg-blue-500/5 p-3 text-xs space-y-2">
              <div className="flex items-start gap-2">
                <InfoIcon className="mt-0.5 size-4 text-blue-600 dark:text-blue-400 shrink-0" />
                <div className="flex-1">
                  <p className="font-medium text-foreground">
                    Связанный приём №{detail.record.appointmentId}
                    {detail.record.appointmentAt ? ` от ${date(detail.record.appointmentAt)}` : ""}
                  </p>
                  <p className="mt-0.5 text-muted-foreground">
                    Текущий статус приёма:{" "}
                    <span className="font-semibold text-foreground">
                      {domainLabel("appointmentStatus", detail.record.appointmentStatus || "in_progress")}
                    </span>
                  </p>
                </div>
              </div>

              <label className="flex items-center gap-2 cursor-pointer pt-1.5 border-t border-border/50 text-foreground">
                <input
                  type="checkbox"
                  checked={completeLinkedAppointment}
                  onChange={(e) => setCompleteLinkedAppointment(e.target.checked)}
                  className="rounded border-border text-primary focus:ring-primary size-4"
                />
                <span className="font-medium">Завершить связанный приём одновременно</span>
              </label>
              <p className="text-[11px] text-muted-foreground pl-6">
                Приём будет закрыт, а сформированный счёт зафиксирован для оплаты.
              </p>
            </div>
          ) : null}
          <AlertDialogFooter className="pt-2">
            <AlertDialogCancel disabled={completing}>Отмена</AlertDialogCancel>
            <AlertDialogAction
              disabled={completing}
              onClick={(e) => {
                e.preventDefault();
                void completeDraft();
              }}
              className="bg-primary hover:bg-primary/90 text-primary-foreground font-medium gap-1.5"
            >
              {completing ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Завершение…
                </>
              ) : (
                <>
                  <CheckCircle2 className="size-4" />
                  Завершить запись
                </>
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <Dialog open={signOpen} onOpenChange={(open) => { setSignOpen(open); if (!open) { setSignPassword(""); setSignConfirmed(false); } }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Подписать неизменяемую версию</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">Будут зафиксированы ваша личность, роли, назначение подписи, серверное время и proof текущей контрольной суммы. Подпись нельзя изменить или удалить.</p>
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
              <details className="group rounded-lg bg-muted/40 p-3">
                <summary className="cursor-pointer list-none text-xs font-medium text-muted-foreground hover:text-foreground">
                  <span className="inline-flex items-center gap-1"><ChevronDown className="size-3.5 transition-transform group-open:rotate-180" />Контрольная сумма версии</span>
                </summary>
                <p className="mt-1 break-all font-mono text-xs">SHA-256 {versionPreview.snapshotHash}</p>
              </details>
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
    </RecordWorkspace>
  );
}

function EyeIcon() {
  return (
    <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function AttachmentCard({
  item,
  recordId,
  onPreview,
}: {
  item: Detail["attachments"][number];
  recordId: number;
  onPreview?: () => void;
}) {
  const href = `/api/medical-records/${recordId}/attachments/${item.id}`;
  if (onPreview) {
    return (
      <figure
        className="group w-44 overflow-hidden rounded-lg border"
        title={`${item.fileName} · ${fileSize(item.sizeBytes)}`}
      >
        <button
          type="button"
          onClick={onPreview}
          className="relative block w-full cursor-zoom-in overflow-hidden bg-muted/40 text-left"
        >
          <img
            src={href}
            alt={item.fileName}
            loading="lazy"
            className="h-28 w-full object-cover transition-opacity group-hover:opacity-90"
          />
        </button>
        <figcaption className="border-t p-2">
          <p className="truncate text-xs font-medium">{item.fileName}</p>
          <p className="mt-0.5 line-clamp-2 min-h-0 text-[11px] text-muted-foreground">
            {item.caption || "Без подписи"}
          </p>
        </figcaption>
      </figure>
    );
  }
  return (
    <figure
      className="group w-44 overflow-hidden rounded-lg border"
      title={`${item.fileName} · ${fileSize(item.sizeBytes)}`}
    >
      <a
        href={href}
        target="_blank"
        rel="noreferrer"
        className="relative block overflow-hidden bg-muted/40"
      >
        <div className="grid h-28 w-full place-items-center">
          <FileText className="size-8 text-muted-foreground" />
        </div>
      </a>
      <figcaption className="border-t p-2">
        <p className="truncate text-xs font-medium">{item.fileName}</p>
        <p className="mt-0.5 line-clamp-2 min-h-0 text-[11px] text-muted-foreground">
          {item.caption || "Без подписи"}
        </p>
      </figcaption>
    </figure>
  );
}

function VitalTile({
  icon: Icon,
  label,
  value,
  tone = "sky",
  muted = false,
}: {
  icon: typeof Weight;
  label: string;
  value: string;
  tone?: "sky" | "orange";
  muted?: boolean;
}) {
  return (
    <div className={cn("rounded-lg border p-2.5", muted ? "border-dashed bg-muted/20" : "bg-background")}>
      <div className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
        <Icon className={cn("size-3.5", tone === "sky" ? "text-sky-600" : "text-orange-600", muted && "opacity-60")} />
        {label}
      </div>
      <div className="mt-0.5 text-sm font-semibold tabular-nums text-foreground">{value}</div>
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
  action,
  icon: Icon,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border bg-card p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
          {Icon && (
            <span className="flex size-6 items-center justify-center rounded-md bg-primary/10 text-primary">
              <Icon className="size-3.5" />
            </span>
          )}
          {title}
        </h3>
        {action}
      </div>
      {children}
    </section>
  );
}
function Info({ title, icon: Icon, text }: { title: string; icon?: React.ComponentType<{ className?: string }>; text: string }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
        {Icon && (
          <span className="flex size-6 items-center justify-center rounded-md bg-primary/10 text-primary">
            <Icon className="size-3.5" />
          </span>
        )}
        {title}
      </div>
      {text ? <ClinicalRichContent html={text} className="mt-2" /> : <div className="mt-2 text-sm text-muted-foreground">Не заполнено</div>}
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
