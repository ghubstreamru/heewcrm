import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArchiveRestore,
  ArrowRight,
  CalendarClock,
  ChevronDown,
  Download,
  FileText,
  HeartPulse,
  Loader2,
  Paperclip,
  Plus,
  Printer,
  ShieldAlert,
  ShieldCheck,
  Thermometer,
  UserRound,
  Weight,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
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
import { RecordActionsMenu } from "@/components/ui/record-actions-menu";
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
import {
  api,
  buildVersionDiff,
  cleanDoctorName,
  date,
  fileSize,
  invoiceStatuses,
  isImage,
  itemTypes,
  json,
  money,
  pluralRu,
  readAsDataUrl,
  recordStatusBadge,
  recordTypes,
  type Detail,
  type LegalEnvelope,
  type VersionDiff,
} from "@/components/medical/medical-records-shared";
import { formatIsoDateRu } from "@/lib/clinic-time";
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
  const [addendum, setAddendum] = useState("");
  const [addendumFiles, setAddendumFiles] = useState<Array<{ file: File; caption: string }>>([]);
  const [addendumSending, setAddendumSending] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [pendingCaption, setPendingCaption] = useState("");
  const [uploading, setUploading] = useState(false);
  const [attachmentView, setAttachmentView] = useState<"timeline" | "grid">("timeline");
  const [previewAttachment, setPreviewAttachment] = useState<Detail["attachments"][number] | null>(null);
  const [diagnosisDraft, setDiagnosisDraft] = useState("");
  const [clinical, setClinical] = useState({
    itemType: "prescription",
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
  const open = useCallback(async (id: number) => {
    setDetailLoading(true);
    setDetailError("");
    setDetail(null);
    setLegalEnvelope(null);
    setLegalError("");
    try {
      const detailData = await api<Detail>(`/api/medical-records/${id}`);
      setDetail(detailData);
      if (detailData.record.status === "completed" && user?.permissions.includes("document_signatures.view")) {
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
  const addDiagnosisItem = async () => {
    if (!detail || !diagnosisDraft.trim()) return;
    try {
      await api(
        `/api/medical-records/${detail.record.id}/items`,
        json({ itemType: "diagnosis", name: diagnosisDraft.trim(), details: "", dosage: "", frequency: "", duration: "" }),
      );
      setDiagnosisDraft("");
      await reloadDetail();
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
      <div className="flex min-h-48 flex-col items-center justify-center gap-3 rounded-[10px] border border-[#E4E7EC] bg-white p-6 text-center">
        <ShieldAlert className="size-7 text-[#B42318]" />
        <p className="text-[15px] font-semibold text-[#111318]">Не удалось открыть медкарту</p>
        <p className="max-w-md text-[13px] text-[#525866]">{detailError}</p>
        <Button variant="outline" className="h-[34px] border-[#E4E7EC] bg-white text-[13px]" onClick={backToList}>
          Вернуться к списку
        </Button>
      </div>
    );
  }
  if (detailLoading || !detail) {
    return (
      <div className="flex h-48 items-center justify-center rounded-[10px] border border-[#E4E7EC] bg-white">
        <Loader2 className="size-5 animate-spin text-[#868C98]" />
      </div>
    );
  }

  const status = recordStatusBadge(detail.record.status);
  const summary = detail.clinicalSummary;
  const allergies = summary?.conditions.filter((item) => item.conditionType === "allergy") || [];
  const chronic = summary?.conditions.filter((item) => item.conditionType === "chronic") || [];
  const currentWeight = summary?.weights[0];
  const canViewLegal = user?.permissions.includes("document_signatures.view") ?? false;
  const canSign = user?.permissions.includes("document_signatures.sign") ?? false;
  const latestVersion = legalEnvelope?.versions[0];
  const signedByMe = Boolean(
    latestVersion?.signatures.some((signature) => signature.signer.membershipId === user?.id),
  );
  const sortedDiagnoses = [...detail.structuredDiagnoses].sort((a, b) =>
    Number(b.status === "confirmed") - Number(a.status === "confirmed"),
  );
  const doctorName = cleanDoctorName(detail.record.doctorName || detail.record.authorName) || "Не указан";

  return (
    <RecordWorkspace
      backLabel="К списку медкарт"
      onBack={backToList}
      activeTab={tab}
      onTabChange={setTab}
      tabs={[
        { id: "record", label: "Протокол приёма" },
        { id: "history", label: `Дополнения и история${detail.addenda.length ? ` · ${detail.addenda.length}` : ""}` },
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
              <Button asChild size="sm" className="h-[34px] bg-[#111318] text-[13px] text-white hover:bg-[#232732]">
                <a href={`/api/legal-documents/medical_record/${detail.record.id}/export`} download>
                  <Printer className="size-3.5" />
                  Печать / PDF
                </a>
              </Button>
              {canSign && !signedByMe && (
                <RecordActionsMenu
                  compact
                  className="h-[34px] w-[34px] border border-[#E4E7EC] bg-white text-[#525866] hover:bg-[#FAFBFB] hover:text-[#111318]"
                  actions={[
                    {
                      id: "sign",
                      label: "Утвердить подписью (ПЭП)",
                      onSelect: () => setSignOpen(true),
                    },
                  ]}
                />
              )}
            </>
          )}
          {detail.record.status === "draft" && detail.record.appointmentId && (
            <Button
              size="sm"
              className="h-[34px] bg-[#111318] text-[13px] text-white hover:bg-[#232732]"
              onClick={() => navigate?.(`/appointments/${detail.record.appointmentId}`)}
            >
              Продолжить приём
              <ArrowRight className="size-3.5" />
            </Button>
          )}
          {detail.record.status === "draft" && (
            <RecordActionsMenu
              compact
              className="h-[34px] w-[34px] border border-[#E4E7EC] bg-white text-[#525866] hover:bg-[#FAFBFB] hover:text-[#111318]"
              actions={[
                {
                  id: "archive",
                  label: "Удалить черновик",
                  destructive: true,
                  onSelect: () => setArchiveOpen(true),
                },
              ]}
            />
          )}
          {detail.record.status === "archived" && (
            <Button
              variant="outline"
              size="sm"
              className="h-[34px] border-[#E4E7EC] bg-white text-[13px] text-[#111318]"
              disabled={archiving}
              onClick={restoreDraft}
            >
              <ArchiveRestore className="size-3.5" />
              Восстановить
            </Button>
          )}
        </>
      }
      sidebar={
        <div className="space-y-4">
          <div className="flex min-w-0 items-center gap-3">
            <AnimalTypeIcon type={summary?.pet.type} className="size-11 shrink-0" iconClassName="size-5.5" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1
                  className="truncate text-[18px] font-semibold tracking-[-0.02em] text-[#111318]"
                  style={{ fontFamily: "var(--font-heading)" }}
                >
                  {detail.record.petName}
                </h1>
                <span className={cn("inline-flex items-center gap-1.5 text-[12px] font-medium", status.textClassName)}>
                  <span className={cn("size-1.5 rounded-full", status.dotClassName)} />
                  {status.label}
                </span>
              </div>
              <p className="mt-0.5 truncate text-[12.5px] text-[#525866]">
                {[summary ? animalTypeLabel(summary.pet.type) : "", summary?.pet.breed].filter(Boolean).join(" · ") || "Вид не указан"}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-x-2.5 gap-y-1 text-[12px] text-[#525866]">
            {summary?.pet.birthday && <span>{petAgeLabel(summary.pet.birthday)}</span>}
            {summary && <span>{petSexLabel(summary.pet.sex)}</span>}
            {summary?.pet.chipNumber && <span className="tabular-nums">Чип {summary.pet.chipNumber}</span>}
          </div>

          <Button
            variant="outline"
            size="sm"
            className="h-[34px] w-full border-[#E4E7EC] bg-white text-[13px] text-[#111318] hover:bg-[#FAFBFB]"
            onClick={() => navigate?.(`/pets/${detail.record.petId}`)}
          >
            <UserRound className="size-3.5 text-[#525866]" />
            Карточка питомца
          </Button>

          <RecordContextSection title="Владелец">
            <div className="flex items-center justify-between gap-2 text-[13.5px]">
              <span className="min-w-0 truncate font-medium text-[#111318]">{detail.record.clientName}</span>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 shrink-0 px-2 text-[12px] text-[#0F766E] hover:bg-[#F5FAF9] hover:text-[#0F766E]"
                onClick={() => navigate?.(`/clients/${detail.record.clientId}`)}
              >
                Открыть
              </Button>
            </div>
          </RecordContextSection>

          {(allergies.length > 0 || chronic.length > 0) && (
            <RecordContextSection title="Клинические риски">
              <div className="space-y-2">
                {allergies.length > 0 && (
                  <div className="rounded-lg border border-[#FECACA] bg-[#FEF3F2] p-2.5">
                    <p className="mb-1 flex items-center gap-1.5 text-[11.5px] font-semibold text-[#B42318]">
                      <AlertTriangle className="size-3.5" />
                      Аллергии
                    </p>
                    <ul className="space-y-0.5 text-[13px]">
                      {allergies.map((item) => (
                        <li key={item.id} className="truncate font-medium text-[#B42318]" title={item.details || item.name}>
                          {item.name}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {chronic.length > 0 && (
                  <div className="rounded-lg border border-[#E4E7EC] bg-[#FAFBFB] p-2.5">
                    <p className="mb-1 flex items-center gap-1.5 text-[11.5px] font-semibold text-[#525866]">
                      <HeartPulse className="size-3.5" />
                      Хронические состояния
                    </p>
                    <ul className="space-y-0.5 text-[13px]">
                      {chronic.map((item) => (
                        <li key={item.id} className="truncate font-medium text-[#111318]" title={item.details || item.name}>
                          {item.name}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </RecordContextSection>
          )}

          <RecordContextSection title="Показатели визита">
            {(detail.record.weight != null || detail.record.temperature != null || currentWeight) ? (
              <div className="grid grid-cols-2 gap-2">
                {detail.record.weight != null && (
                  <VitalTile icon={Weight} label="Вес" value={`${detail.record.weight.toLocaleString("ru-RU")} кг`} />
                )}
                {detail.record.temperature != null && (
                  <VitalTile icon={Thermometer} label="Температура" value={`${detail.record.temperature.toLocaleString("ru-RU")} °C`} />
                )}
                {currentWeight && detail.record.weight == null && (
                  <VitalTile icon={Weight} label="Последний вес" value={`${currentWeight.weight.toLocaleString("ru-RU")} кг`} muted />
                )}
              </div>
            ) : (
              <p className="text-[13px] text-[#868C98]">Показатели не зафиксированы.</p>
            )}
          </RecordContextSection>

          <RecordContextSection title="Контекст записи">
            <RecordFact label="Запись" value={<span className="tabular-nums">№ {detail.record.id}</span>} />
            <RecordFact label="Создана" value={<span className="tabular-nums">{date(detail.record.createdAt)}</span>} />
            <RecordFact label="Врач" value={doctorName} />
            <RecordFact label="Тип" value={recordTypes[detail.record.recordType] || "Другое"} />
            {detail.record.appointmentId && (
              <div className="pt-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="h-[34px] w-full border-[#E4E7EC] bg-white text-[13px] text-[#111318] hover:bg-[#FAFBFB]"
                  onClick={() => navigate?.(`/appointments/${detail.record.appointmentId}`)}
                >
                  <CalendarClock className="size-3.5 text-[#525866]" />
                  Приём и эпизод
                </Button>
              </div>
            )}
          </RecordContextSection>

          {detail.invoice && (
            <RecordContextSection title="Счёт">
              <div className="space-y-1.5 text-[13px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium tabular-nums text-[#111318]">№ {detail.invoice.id}</span>
                  <span className="text-[12px] text-[#525866]">
                    {invoiceStatuses[detail.invoice.status] || "Неизвестный"}
                  </span>
                </div>
                <p className="text-[12.5px] tabular-nums text-[#525866]">
                  {money(detail.invoice.amount)} · оплачено {money(detail.invoice.paidAmount)}
                </p>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 w-full justify-start px-0 text-[12.5px] text-[#0F766E] hover:bg-transparent hover:underline"
                  onClick={() => navigate?.("/billing")}
                >
                  Открыть в финансах
                </Button>
              </div>
            </RecordContextSection>
          )}
        </div>
      }
    >
      {tab === "record" && (
        <div className="divide-y divide-[#EEF0F3]">
          <Info title="Жалобы и анамнез" text={detail.record.complaint} />
          <Info title="Объективный осмотр" text={detail.record.description} />
          <Section title="Диагнозы">
            {sortedDiagnoses.length ? (
              <div className="divide-y divide-[#EEF0F3] rounded-lg border border-[#E4E7EC]">
                {sortedDiagnoses.map((item) => (
                  <div key={item.id} className="px-3.5 py-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[13.5px] font-semibold text-[#111318]">{item.label}</span>
                      <span className={cn("inline-flex items-center gap-1.5 text-[12px] font-medium", item.status === "confirmed" ? "text-[#0F766E]" : "text-[#525866]")}>
                        <span className={cn("size-1.5 rounded-full", item.status === "confirmed" ? "bg-[#0F766E]" : "bg-[#98A2B3]")} />
                        {item.status === "confirmed" ? "Подтверждённый" : "Предварительный"}
                      </span>
                    </div>
                    {item.catalogStatus === "deactivated" && (
                      <span className="text-[11.5px] text-[#868C98]">Справочник деактивирован</span>
                    )}
                    {item.clinicalNote && <p className="mt-1 text-[13px] text-[#525866]">{item.clinicalNote}</p>}
                    <p className="mt-1 text-[11.5px] tabular-nums text-[#868C98]">
                      {item.authorName ? `${cleanDoctorName(item.authorName)} · ` : ""}{date(item.createdAt)}
                      {item.status === "confirmed" && item.confirmedAt
                        ? ` · подтверждён${item.confirmedByName ? ` ${cleanDoctorName(item.confirmedByName)}` : ""} ${date(item.confirmedAt)}`
                        : ""}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[13px] text-[#868C98]">
                Структурированные диагнозы не добавлены.
              </p>
            )}
            {detail.record.diagnosis && (
              <div className="mt-3 rounded-lg bg-[#FAFBFB] px-3.5 py-2.5">
                <div className="text-[11.5px] font-medium text-[#868C98]">
                  {detail.structuredDiagnoses.length ? "Свободный текст диагноза" : "Диагноз"}
                </div>
                <ClinicalRichContent html={detail.record.diagnosis} className="mt-1 text-[13.5px] text-[#111318]" />
              </div>
            )}
            {detail.record.status === "draft" && (
              <div className="mt-3 rounded-lg border border-dashed border-[#D0D5DD] p-3">
                <p className="mb-2 text-[12px] font-medium text-[#525866]">Добавить диагноз</p>
                <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                  <Input
                    className="h-[34px] border-[#E4E7EC] text-[13px]"
                    value={diagnosisDraft}
                    onChange={(e) => setDiagnosisDraft(e.target.value)}
                    placeholder="Название диагноза"
                  />
                  <Button
                    size="sm"
                    className="h-[34px] bg-[#111318] text-[13px] text-white hover:bg-[#232732]"
                    onClick={addDiagnosisItem}
                    disabled={!diagnosisDraft.trim()}
                  >
                    <Plus className="size-3.5" />
                    Добавить
                  </Button>
                </div>
              </div>
            )}
          </Section>
          <Info title="Рекомендации владельцу" text={detail.record.recommendation} />
          <Section title="Назначения и манипуляции">
            {detail.items.length ? (
              <div className="overflow-x-auto rounded-lg border border-[#E4E7EC]">
                <table className="w-full text-[13px]">
                  <thead>
                    <tr className="border-b border-[#EEF0F3] bg-[#FAFBFB] text-left text-[11px] font-semibold uppercase tracking-[0.04em] text-[#868C98]">
                      <th className="px-3 py-2">Тип</th>
                      <th className="px-3 py-2">Наименование</th>
                      <th className="px-3 py-2">Дозировка</th>
                      <th className="px-3 py-2">Кратность</th>
                      <th className="px-3 py-2">Длительность</th>
                      <th className="px-3 py-2">Комментарий</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF0F3]">
                    {detail.items.map((item) => (
                      <tr key={item.id}>
                        <td className="px-3 py-2 text-[12px] text-[#525866]">{itemTypes[item.itemType] || item.itemType}</td>
                        <td className="px-3 py-2 font-medium text-[#111318]">{item.name}</td>
                        <td className="px-3 py-2 text-[#525866]">{item.dosage || "—"}</td>
                        <td className="px-3 py-2 text-[#525866]">{item.frequency || "—"}</td>
                        <td className="px-3 py-2 text-[#525866]">{item.duration || "—"}</td>
                        <td className="px-3 py-2 text-[#525866]">{item.details || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-[13px] text-[#868C98]">Структурированные назначения и процедуры не добавлены.</p>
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
                  className="h-[34px] border-[#E4E7EC] text-[13px]"
                  value={clinical.name}
                  onChange={(e) => setClinical({ ...clinical, name: e.target.value })}
                  placeholder="Название"
                />
                <Input
                  className="h-[34px] border-[#E4E7EC] text-[13px]"
                  value={clinical.details}
                  onChange={(e) => setClinical({ ...clinical, details: e.target.value })}
                  placeholder="Комментарий"
                />
                <Input
                  className="h-[34px] border-[#E4E7EC] text-[13px]"
                  value={clinical.dosage}
                  onChange={(e) => setClinical({ ...clinical, dosage: e.target.value })}
                  placeholder="Дозировка"
                />
                <Input
                  className="h-[34px] border-[#E4E7EC] text-[13px]"
                  value={clinical.frequency}
                  onChange={(e) => setClinical({ ...clinical, frequency: e.target.value })}
                  placeholder="Частота (например, 2 раза в день)"
                />
                <Input
                  className="h-[34px] border-[#E4E7EC] text-[13px]"
                  value={clinical.duration}
                  onChange={(e) => setClinical({ ...clinical, duration: e.target.value })}
                  placeholder="Длительность (например, 7 дней)"
                />
                <Button
                  size="sm"
                  className="h-[34px] w-fit bg-[#111318] text-[13px] text-white hover:bg-[#232732]"
                  onClick={addClinical}
                  disabled={!clinical.name.trim()}
                >
                  <Plus className="size-3.5" />
                  Добавить назначение
                </Button>
              </div>
            )}
          </Section>
          <Section title="Аллергии и хронические состояния">
            <div className="flex flex-wrap gap-2">
              {detail.conditions.length === 0 && (
                <p className="text-[13px] text-[#868C98]">У питомца нет зарегистрированных аллергий и хронических состояний.</p>
              )}
              {detail.conditions.map((item) => (
                <span
                  key={item.id}
                  className={cn(
                    "rounded-md border px-2.5 py-1 text-[12.5px] font-medium",
                    item.conditionType === "allergy"
                      ? "border-[#FECACA] bg-[#FEF3F2] text-[#B42318]"
                      : "border-[#E4E7EC] bg-[#FAFBFB] text-[#111318]",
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
                  className="h-[34px] border-[#E4E7EC] text-[13px]"
                  value={condition.name}
                  onChange={(e) => setCondition({ ...condition, name: e.target.value })}
                  placeholder="Название"
                />
                <Input
                  className="h-[34px] border-[#E4E7EC] text-[13px]"
                  value={condition.details}
                  onChange={(e) => setCondition({ ...condition, details: e.target.value })}
                  placeholder="Комментарий"
                />
                <Button
                  size="sm"
                  className="h-[34px] w-fit bg-[#111318] text-[13px] text-white hover:bg-[#232732]"
                  onClick={addCondition}
                  disabled={!condition.name.trim()}
                >
                  <Plus className="size-3.5" />
                  Добавить состояние
                </Button>
              </div>
            )}
          </Section>
        </div>
      )}

      {tab === "history" && (
        <div className="divide-y divide-[#EEF0F3]">
          {detail.record.status === "completed" && (
            <Section title="Новое дополнение">
              <p className="mb-2 text-[12.5px] text-[#525866]">Дополнение сохранится в истории без изменения исходного протокола осмотра.</p>
              <ClinicalRichEditor value={addendum} onChange={setAddendum} petId={detail.record.petId} contextType="medical_addendum" contextId={detail.record.id} minHeight="130px" placeholder="Добавьте уточнение, динамику состояния, фото или видео…"/>
              {addendumFiles.length > 0 && (
                <div className="mt-2 space-y-1.5">
                  {addendumFiles.map((item, index) => (
                    <div key={`${item.file.name}-${index}`} className="rounded-md border border-[#E4E7EC] bg-white px-3 py-2">
                      <div className="flex items-center justify-between gap-2 text-[13px]">
                        <span className="flex min-w-0 items-center gap-2">
                          <Paperclip className="size-4 shrink-0 text-[#868C98]" />
                          <span className="truncate text-[#111318]">{item.file.name}</span>
                          <span className="shrink-0 text-[12px] text-[#868C98]">{fileSize(item.file.size)}</span>
                        </span>
                        <button
                          type="button"
                          aria-label={`Убрать файл ${item.file.name}`}
                          className="rounded p-1 text-[#868C98] hover:bg-[#F2F4F7] hover:text-[#111318]"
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
                        className="mt-1.5 h-8 border-[#E4E7EC] text-[12px]"
                      />
                    </div>
                  ))}
                </div>
              )}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <Label className="inline-flex h-[34px] cursor-pointer items-center gap-2 rounded-md border border-[#E4E7EC] bg-white px-3 text-[13px] text-[#111318] hover:bg-[#FAFBFB]">
                  <Paperclip className="size-3.5 text-[#525866]" />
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
                  <Button
                    size="sm"
                    className="h-[34px] bg-[#111318] text-[13px] text-white hover:bg-[#232732]"
                    onClick={submitAddendum}
                    disabled={addendumSending || !addendum.trim()}
                  >
                    {addendumSending ? "Добавление…" : "Добавить дополнение"}
                  </Button>
                </div>
              </div>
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
          {detail.record.status === "completed" && canViewLegal && (
            <div className="py-4">
              {legalError ? (
                <div className="flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF3F2] p-3 text-[13px] text-[#B42318]">
                  <ShieldAlert className="mt-0.5 size-4 shrink-0" />
                  <span>{legalError}</span>
                </div>
              ) : legalEnvelope?.versions.length ? (
                <details className="group rounded-lg border border-[#E4E7EC] bg-[#FAFBFB]">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-3.5 py-2.5 text-[13px] text-[#525866] hover:text-[#111318]">
                    <span className="flex items-center gap-2">
                      {legalEnvelope.integrity === "valid" ? (
                        <ShieldCheck className="size-4 shrink-0 text-[#0F766E]" />
                      ) : (
                        <ShieldAlert className="size-4 shrink-0 text-[#B42318]" />
                      )}
                      <span className="font-medium text-[#111318]">
                        {legalEnvelope.integrity === "valid"
                          ? "Документ защищён от изменений"
                          : "Обнаружено нарушение целостности"}
                      </span>
                      <span className="text-[12px] text-[#868C98]">
                        · {pluralRu(legalEnvelope.versions.length, "версия", "версии", "версий")}
                        {latestVersion?.signatures.length
                          ? ` · подписано (${latestVersion.signatures.length})`
                          : ""}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1 text-[12px] text-[#868C98]">
                      Подробнее
                      <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" />
                    </span>
                  </summary>
                  <div className="space-y-3 border-t border-[#EEF0F3] bg-white p-3.5">
                    <div className="divide-y divide-[#EEF0F3] rounded-lg border border-[#E4E7EC]">
                      {legalEnvelope.versions.map((version) => (
                        <div key={version.id} className="p-3">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <p className="text-[13px] font-medium text-[#111318]">
                                Версия {version.versionNumber} · {version.versionKind === "correction" ? "дополнение" : "завершённая запись"}
                              </p>
                              {version.correctionReason && (
                                <p className="mt-0.5 text-[12px] text-[#525866]">{version.correctionReason}</p>
                              )}
                              <details className="group/hash mt-1">
                                <summary className="inline-flex cursor-pointer list-none items-center gap-1 text-[11.5px] text-[#868C98] hover:text-[#111318]">
                                  <ChevronDown className="size-3 transition-transform group-open/hash:rotate-180" />
                                  Контрольная сумма
                                </summary>
                                <p className="mt-1 break-all font-mono text-[11px] text-[#868C98]">SHA-256 {version.snapshotHash}</p>
                              </details>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="text-[12px] tabular-nums text-[#868C98]">{date(version.createdAt)}</span>
                              <Button size="sm" variant="outline" className="h-7 border-[#E4E7EC] bg-white px-2.5 text-[12px]" onClick={() => openVersionPreview(version)}>
                                <EyeIcon />
                                Открыть
                              </Button>
                            </div>
                          </div>
                          {version.signatures.length > 0 && (
                            <div className="mt-2 space-y-1">
                              {version.signatures.map((signature) => (
                                <p key={signature.id} className="text-[12.5px] text-[#111318]">
                                  <ShieldCheck className="mr-1 inline size-3.5 text-[#0F766E]" />
                                  {cleanDoctorName(signature.signer.name) || "Сотрудник"} · <span className="tabular-nums">{date(signature.signedAt)}</span>
                                </p>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11.5px] text-[#868C98]">
                        Подпись подтверждает сотрудника паролем сессии (ПЭП).
                      </span>
                      <div className="flex items-center gap-2">
                        <Button asChild variant="outline" size="sm" className="h-8 border-[#E4E7EC] bg-white text-[12px]">
                          <a href={`/api/legal-documents/medical_record/${detail.record.id}/export`} download>
                            <Download className="size-3.5" />
                            Экспорт
                          </a>
                        </Button>
                        {canSign && !signedByMe && (
                          <Button size="sm" variant="outline" className="h-8 border-[#E4E7EC] bg-white text-[12px] text-[#111318]" onClick={() => setSignOpen(true)}>
                            <ShieldCheck className="size-3.5 text-[#0F766E]" />
                            Подписать
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                </details>
              ) : null}
            </div>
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
                  <div className="inline-flex rounded-lg bg-[#ECEEF2] p-0.5">
                    {(["timeline", "grid"] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setAttachmentView(mode)}
                        className={cn(
                          "rounded-[6px] px-3 py-1 text-[12px] font-medium transition-colors",
                          attachmentView === mode
                            ? "bg-white text-[#111318]"
                            : "text-[#525866] hover:text-[#111318]",
                        )}
                      >
                        {mode === "timeline" ? "История по дням" : "Все файлы"}
                      </button>
                    ))}
                  </div>
                  <p className="text-[12px] tabular-nums text-[#868C98]">
                    {pluralRu(detail.attachments.length, "файл", "файла", "файлов")}
                  </p>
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
                            <span className="text-[13px] font-semibold tabular-nums text-[#111318]">
                              {formatIsoDateRu(day)}
                            </span>
                            <span className="text-[12px] tabular-nums text-[#868C98]">
                              · {pluralRu(items.length, "файл", "файла", "файлов")}
                            </span>
                            <span className="h-px flex-1 bg-[#EEF0F3]" />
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
      <Dialog open={signOpen} onOpenChange={(open) => { setSignOpen(open); if (!open) { setSignPassword(""); setSignConfirmed(false); } }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Подписать неизменяемую версию</DialogTitle>
          </DialogHeader>
          <p className="text-[13px] text-[#525866]">Будут зафиксированы ваша личность, роли, назначение подписи, серверное время и контрольная сумма документа. Подпись нельзя изменить или удалить.</p>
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
              ) : <p className="text-[13px] text-[#868C98]">Содержимое зафиксированной копии недоступно для отображения.</p>}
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
              <p className="text-[12px] text-[#868C98]">Это зафиксированная копия документа, а не текущие данные формы. Она позволяет проверить, что именно было подписано и выдано в конкретный момент.</p>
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
  muted = false,
}: {
  icon: typeof Weight;
  label: string;
  value: string;
  muted?: boolean;
}) {
  return (
    <div className={cn("rounded-lg border border-[#E4E7EC] px-2.5 py-2", muted ? "border-dashed bg-[#FAFBFB]" : "bg-white")}>
      <div className="flex items-center gap-1 text-[11px] font-medium text-[#868C98]">
        <Icon className="size-3.5 text-[#868C98]" />
        {label}
      </div>
      <div className="mt-0.5 text-[14px] font-semibold tabular-nums text-[#111318]">{value}</div>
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
      <SelectTrigger className="h-[34px] w-full border-[#E4E7EC] bg-white text-[13px]">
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
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="py-4 first:pt-0 last:pb-0">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <h3
          className="text-[14px] font-semibold text-[#111318]"
          style={{ fontFamily: "var(--font-heading)" }}
        >
          {title}
        </h3>
        {action}
      </div>
      {children}
    </section>
  );
}
function Info({ title, text }: { title: string; text: string }) {
  return (
    <div className="py-4 first:pt-0 last:pb-0">
      <h3
        className="text-[14px] font-semibold text-[#111318]"
        style={{ fontFamily: "var(--font-heading)" }}
      >
        {title}
      </h3>
      {text ? (
        <ClinicalRichContent html={text} className="mt-2 text-[13.5px] text-[#111318]" />
      ) : (
        <div className="mt-1.5 text-[13px] text-[#868C98]">Не заполнено</div>
      )}
    </div>
  );
}
function VersionField({ title, value }: { title: string; value: unknown }) {
  const html = typeof value === "string" ? value : "";
  return (
    <div className="rounded-lg border border-[#E4E7EC] p-3">
      <div className="text-[11.5px] font-medium text-[#868C98]">{title}</div>
      {html ? <ClinicalRichContent html={html} className="mt-1 text-[13px] text-[#111318]" /> : <div className="mt-1 text-[13px] text-[#868C98]">—</div>}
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
    <div className="border-l-2 border-[#E4E7EC] pl-3">
      <div className="text-[13.5px] font-medium text-[#111318]">{title}</div>
      <div className="text-[12px] tabular-nums text-[#868C98]">
        {date(at)} · {cleanDoctorName(author) || "Автор не указан"}
      </div>
      {text && <ClinicalRichContent html={text} className="mt-1 text-[13px] text-[#111318]" />}
    </div>
  );
}
