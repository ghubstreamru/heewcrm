import { useCallback, useEffect, useState } from "react";
import { ArchiveRestore, Loader2, Paperclip, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
  const [items, setItems] = useState<RecordRow[]>([]);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [recordType, setRecordType] = useState("all");
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<Detail | null>(null);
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
  const open = async (id: number) => {
    try {
      setDetail(await api<Detail>(`/api/medical-records/${id}`));
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Не удалось открыть запись",
      );
    }
  };
  useEffect(()=>{if(recordId)void open(recordId)},[recordId]);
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
        <CardHeader>
          <CardTitle className="text-sm">Поиск и фильтры</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-3">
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
            <div className="divide-y">
              {items.map((item) => (
                <button
                  key={item.id}
                  onClick={() => open(item.id)}
                  className="grid w-full gap-3 p-4 text-left hover:bg-muted/40 lg:grid-cols-[155px_minmax(220px,1fr)_minmax(260px,1.4fr)_180px_130px]"
                >
                  <div>
                    <div className="text-sm font-medium">
                      {date(item.createdAt)}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {recordTypes[item.recordType] || "Неизвестный тип записи"}
                    </div>
                  </div>
                  <div className="text-sm">
                    <div className="font-medium">
                      {clinicalTextPreview(item.diagnosis) || "Диагноз не указан"}
                    </div>
                    <div className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                      {clinicalTextPreview(item.complaint || item.description) ||
                        "Жалобы и осмотр не заполнены"}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2 text-xs text-muted-foreground">
                      {item.weight != null && <span>{item.weight} кг</span>}
                      {item.temperature != null && (
                        <span>{item.temperature} °C</span>
                      )}
                      {item.itemsCount > 0 && (
                        <span>Назначений: {item.itemsCount}</span>
                      )}
                    </div>
                  </div>
                  <div>
                    <div className="font-medium">
                      {item.petName} · {item.clientName}
                    </div>
                    <div className="line-clamp-1 text-sm text-muted-foreground">
                      {clinicalTextPreview(item.diagnosis || item.complaint) || "Без описания"}
                    </div>
                  </div>
                  <div className="text-sm">
                    {item.authorName || item.doctorName}
                  </div>
                  <div className="text-sm">
                    {item.status === "completed" ? "Завершена" : item.status === "archived" ? "Удалена" : "Черновик"}
                    {item.addendaCount > 0 && (
                      <div className="text-xs text-muted-foreground">
                        Дополнений: {item.addendaCount}
                      </div>
                    )}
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
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-4xl">
          {detail && (
            <>
              <DialogHeader>
                <DialogTitle>
                  {detail.record.petName} ·{" "}
                  {recordTypes[detail.record.recordType] ||
                    "Неизвестный тип записи"}
                </DialogTitle>
              </DialogHeader>
              <div className="flex flex-wrap justify-end gap-2">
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
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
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
                </div>
              </Section>
              <Section title="Файлы">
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
                <Label className="mt-3 inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm">
                  <Paperclip className="size-4" />
                  Прикрепить файл
                  <Input className="hidden" type="file" onChange={upload} />
                </Label>
              </Section>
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
                  <div className="mt-4 space-y-2">
                    <ClinicalRichEditor value={addendum} onChange={setAddendum} petId={detail.record.petId} contextType="medical_addendum" contextId={detail.record.id} minHeight="150px" placeholder="Новое дополнение, фото или видео без изменения завершённого текста"/>
                    <div className="flex justify-end"><Button onClick={addAddendum}>Добавить</Button></div>
                  </div>
                )}
              </Section>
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
