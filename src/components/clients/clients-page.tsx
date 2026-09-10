import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { format, parseISO } from "date-fns";
import { ru } from "date-fns/locale";
import type { DateRange } from "react-day-picker";
import { toast } from "sonner";
import {
  CalendarDays,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Eye,
  Mail,
  Pencil,
  Phone,
  Printer,
  Plus,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  SquarePen,
  Trash2,
  UserRound,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { SavedViews } from "@/components/ui/saved-views";
import { ArchiveRecordDialog } from "@/components/ui/archive-record-dialog";
import { RecordActionsMenu } from "@/components/ui/record-actions-menu";
import { UniversalRecordView } from "@/components/metadata/universal-record-view";
import { useEffectiveRecordLayout } from "@/components/metadata/record-layout";
import { cn } from "@/lib/utils";
import { AnimalTypeIcon } from "@/components/clients/animal-type-icon";
import {
  animalTypeLabel,
  animalTypeOptions,
  normalizeAnimalType,
} from "@/components/clients/animal-type-data";
import { useAuth } from "@/context/auth-context";
import { formatClinicDate } from "@/lib/clinic-time";
import { petAgeLabel } from "@/components/medical/clinical-pet-header";
import { TaskCreateDialog } from "@/components/tasks/task-create-dialog";
import { ClientPortalAccessCard } from "@/components/clients/client-portal-access-card";
import { RecordContextSection, RecordFact, RecordWorkspace } from "@/components/ui/record-workspace";
import { domainLabel } from "@/lib/domain-labels";
import { DATA_TYPE_LABELS, metadataLabel } from "@/lib/metadata-labels";

interface Branch {
  id: number;
  name: string;
}

interface ClientListItem {
  id: number;
  fullName: string;
  phone: string;
  email: string;
  branchName: string;
  petNames: string;
  pets?: ClientPetSummary[];
  petsCount: number;
  lastVisitAt: string | null;
  debt: number;
  status: "active" | "archived";
  vip: number;
  inBlacklist: number;
  city: string;
  source: string;
  clientType: "permanent" | "temporary";
  discount: number;
  createdAt: string;
  customValues: Record<string, string>;
  manager?: ClientManager | null;
}

interface ClientManager {
  id: number;
  name: string;
  roleName: string;
  roleCode: string;
  avatarUrl: string;
  status?: "active" | "deactivated";
}

interface ClientCustomField {
  id: number;
  name: string;
  fieldType: "text" | "number" | "date" | "boolean" | "select";
  options: string[];
  createdAt: string;
}

interface ClientRecord extends ClientListItem {
  firstName: string;
  lastName: string;
  middleName: string;
  birthDate: string | null;
  gender: "male" | "female" | "unknown";
  secondaryEmail: string;
  preferredContact: "phone" | "email" | "messenger" | "any";
  preferredContactTime: string;
  country: string;
  region: string;
  district: string;
  building: string;
  entrance: string;
  floor: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  emergencyContactRelation: string;
  journalNumber: string;
  labNumber: string;
  loyaltyCardNumber: string;
  occupation: string;
  organizationName: string;
  organizationInn: string;
  consentPersonalData: number;
  consentMarketing: number;
  homePhone: string;
  workPhone: string;
  city: string;
  address: string;
  zip: string;
  apartment: string;
  clientType: "permanent" | "temporary";
  passportSeries: string;
  passportNumber: string;
  passportIssuedBy: string;
  passportIssuedAt: string | null;
  source: string;
  discount: number;
  note: string;
  unsubscribe: number;
  primaryBranchId: number | null;
  createdAt: string;
  updatedAt: string;
  nextVisitAt: string | null;
  invoicedAmount: number;
  paidAmount: number;
  balance: number;
}

interface PetRecord {
  id: number;
  alias: string;
  type: string;
  breed: string;
  sex: "male" | "female" | "unknown";
  birthday: string | null;
  weight: number | null;
  color: string;
  chipNumber: string;
  labNumber: string;
  note: string;
  status: "active" | "deceased" | "archived";
  deathDate: string | null;
  deathNote: string;
}

interface ClientOption {
  id: number;
  fullName: string;
}

interface ClientPetSummary {
  id: number;
  alias: string;
  type: string;
}

interface ClientArchiveImpact {
  activePets: number;
  futureAppointments: number;
}

interface Admission {
  id: number;
  appointmentAt: string;
  status: string;
  channel: string;
  amount: number;
  doctorName: string;
  petName: string;
  branchName: string;
}

interface Invoice {
  id: number;
  invoiceDate: string;
  dueDate: string | null;
  status: string;
  amount: number;
  paidAmount: number;
  petName: string;
  branchName: string;
}

interface MedicalRecord {
  id: number;
  petName: string;
  doctor_name: string;
  complaint: string;
  diagnosis: string;
  description: string;
  recommendation: string;
  status: string;
  created_at: string;
}

interface ClientContact {
  id: number;
  type: string;
  result: string;
  comment: string;
  responsibleName: string;
  contactedAt: string;
  petName: string;
}
interface Payment {
  id: number;
  paymentDate: string;
  amount: number;
  method: string;
  invoiceId: number;
  branchName: string;
}
interface DocumentTemplateOption {
  id: number;
  name: string;
  formType: string;
  format: "html" | "docx";
  isSystem: number;
  isActive: number;
  version: number;
  approvalStatus: string;
}
interface IssuedDocumentOption {
  id: number;
  title: string;
  formType: string;
  format: "html" | "docx";
  templateVersion: number;
  contentHash: string;
  issuedAt: string;
  petAlias: string;
  issuedBy: string;
}

interface ClientsPageProps {
  clientId: number | null;
  onOpenClient: (id: number) => void;
  onOpenPet: (id: number) => void;
  onBackToList: () => void;
  onNavigate: (path:string)=>void;
}

interface ClientFormState {
  fullName: string;
  firstName: string;
  lastName: string;
  middleName: string;
  birthDate: string;
  gender: "male" | "female" | "unknown";
  phone: string;
  homePhone: string;
  workPhone: string;
  email: string;
  secondaryEmail: string;
  preferredContact: "phone" | "email" | "messenger" | "any";
  preferredContactTime: string;
  primaryBranchId: string;
  city: string;
  country: string;
  region: string;
  district: string;
  address: string;
  zip: string;
  apartment: string;
  building: string;
  entrance: string;
  floor: string;
  clientType: "permanent" | "temporary";
  passportSeries: string;
  passportNumber: string;
  passportIssuedBy: string;
  passportIssuedAt: string;
  source: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  emergencyContactRelation: string;
  journalNumber: string;
  labNumber: string;
  loyaltyCardNumber: string;
  occupation: string;
  organizationName: string;
  organizationInn: string;
  discount: string;
  note: string;
  vip: boolean;
  unsubscribe: boolean;
  inBlacklist: boolean;
  consentPersonalData: boolean;
  consentMarketing: boolean;
  customValues: Record<string, string>;
}

interface PetFormState {
  alias: string;
  type: string;
  breed: string;
  sex: "male" | "female" | "unknown";
  birthday: string;
  weight: string;
  color: string;
  chipNumber: string;
  labNumber: string;
  note: string;
  status: "active" | "deceased" | "archived";
  deathDate: string;
  deathNote: string;
}

interface ClientFilters {
  branchId: string;
  status: "active" | "archived" | "all";
  blacklist: "all" | "false" | "true";
  phone: string;
  email: string;
  petName: string;
  petType: string;
  breed: string;
  sex: "" | "male" | "female" | "unknown";
  doctor: string;
  diagnosis: string;
  invoiceDateFrom: string;
  invoiceDateTo: string;
}

const emptyClientForm: ClientFormState = {
  fullName: "",
  firstName: "", lastName: "", middleName: "", birthDate: "", gender: "unknown",
  phone: "",
  homePhone: "",
  workPhone: "",
  email: "",
  secondaryEmail: "", preferredContact: "phone", preferredContactTime: "",
  primaryBranchId: "",
  city: "",
  country: "Россия", region: "", district: "",
  address: "",
  zip: "",
  apartment: "",
  building: "", entrance: "", floor: "",
  clientType: "permanent",
  passportSeries: "",
  passportNumber: "",
  passportIssuedBy: "",
  passportIssuedAt: "",
  source: "",
  emergencyContactName: "", emergencyContactPhone: "", emergencyContactRelation: "",
  journalNumber: "", labNumber: "", loyaltyCardNumber: "", occupation: "",
  organizationName: "", organizationInn: "",
  discount: "0",
  note: "",
  vip: false,
  unsubscribe: false,
  inBlacklist: false,
  consentPersonalData: false, consentMarketing: false,
  customValues: {},
};

const emptyPetForm: PetFormState = {
  alias: "",
  type: "",
  breed: "",
  sex: "unknown",
  birthday: "",
  weight: "",
  color: "",
  chipNumber: "",
  labNumber: "",
  note: "",
  status: "active",
  deathDate: "",
  deathNote: "",
};

const defaultClientFilters: ClientFilters = {
  branchId: "",
  status: "active",
  blacklist: "all",
  phone: "",
  email: "",
  petName: "",
  petType: "",
  breed: "",
  sex: "",
  doctor: "",
  diagnosis: "",
  invoiceDateFrom: "",
  invoiceDateTo: "",
};

const formatMoney = (value: number) =>
  new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency: "RUB",
    maximumFractionDigits: 0,
  }).format(value || 0);
const formatDate = (value: string | null | undefined) =>
  value ? formatClinicDate(value) : "—";
const parseDate = (value: string) => (value ? parseISO(value) : undefined);
const formatPickerDate = (value: Date) => format(value, "dd.MM.yyyy");
const formatApiDate = (value: Date) => format(value, "yyyy-MM-dd");
const clinicalPreview = (value: string) =>
  String(value || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const parseRecordDate = (value: string | null | undefined) => {
  if (!value) return null;
  const parsed = new Date(
    /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)
      ? `${value.replace(" ", "T")}Z`
      : value,
  );
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const formatClientAddress = (c: {
  zip?: string;
  country?: string;
  region?: string;
  city?: string;
  district?: string;
  address?: string;
  building?: string;
  apartment?: string;
}) => {
  const rawParts = [
    c.zip,
    c.country,
    c.region,
    c.city,
    c.district,
    c.address,
    c.building,
    c.apartment && `кв. ${c.apartment}`,
  ].filter(Boolean) as string[];

  const deduped: string[] = [];
  for (const part of rawParts) {
    const norm = part.trim().replace(/^г\.\s*/i, "").toLowerCase();
    const prevNorm =
      deduped.length > 0
        ? deduped[deduped.length - 1].trim().replace(/^г\.\s*/i, "").toLowerCase()
        : "";
    if (norm && norm === prevNorm) continue;
    deduped.push(part);
  }
  return deduped.join(", ");
};
async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", ...options });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || "Ошибка запроса");
  return payload;
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}

function DatePicker({
  value,
  onChange,
  placeholder = "Выберите дату",
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const selected = parseDate(value);
  const [visibleMonth, setVisibleMonth] = useState(selected || new Date());
  const monthNames = [
    "Январь",
    "Февраль",
    "Март",
    "Апрель",
    "Май",
    "Июнь",
    "Июль",
    "Август",
    "Сентябрь",
    "Октябрь",
    "Ноябрь",
    "Декабрь",
  ];
  const currentYear = new Date().getFullYear();
  const years = Array.from({ length: 101 }, (_, index) => currentYear - index);

  useEffect(() => {
    if (open) setVisibleMonth(value ? parseISO(value) : new Date());
  }, [open, value]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="outline"
            className="w-full justify-start font-normal"
          />
        }
      >
        <CalendarDays className="size-4 text-muted-foreground" />
        <span className={cn(!selected && "text-muted-foreground")}>
          {selected ? formatPickerDate(selected) : placeholder}
        </span>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-0">
        <div className="grid grid-cols-[1fr_96px] gap-2 border-b p-2">
          <Select
            value={String(visibleMonth.getMonth())}
            onValueChange={(month) =>
              setVisibleMonth(
                new Date(visibleMonth.getFullYear(), Number(month), 1),
              )
            }
          >
            <SelectTrigger className="w-full">
              <SelectValue>{monthNames[visibleMonth.getMonth()]}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {monthNames.map((month, index) => (
                <SelectItem key={month} value={String(index)}>
                  {month}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={String(visibleMonth.getFullYear())}
            onValueChange={(year) =>
              setVisibleMonth(
                new Date(Number(year), visibleMonth.getMonth(), 1),
              )
            }
          >
            <SelectTrigger className="w-full">
              <SelectValue>{visibleMonth.getFullYear()}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {years.map((year) => (
                <SelectItem key={year} value={String(year)}>
                  {year}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Calendar
          mode="single"
          selected={selected}
          onSelect={(date) => {
            onChange(date ? formatApiDate(date) : "");
            setOpen(false);
          }}
          locale={ru}
          weekStartsOn={1}
          disabled={{ after: new Date() }}
          month={visibleMonth}
          onMonthChange={setVisibleMonth}
        />
        {selected && (
          <div className="border-t p-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="w-full"
              onClick={() => {
                onChange("");
                setOpen(false);
              }}
            >
              Очистить дату
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

function DateRangePicker({
  from,
  to,
  onChange,
}: {
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const selected: DateRange | undefined = from
    ? { from: parseDate(from), to: parseDate(to) }
    : undefined;
  const label = selected?.from
    ? selected.to
      ? `${formatPickerDate(selected.from)} — ${formatPickerDate(selected.to)}`
      : `с ${formatPickerDate(selected.from)}`
    : "Выберите начало и конец";

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="outline"
            className="w-full justify-start font-normal"
          />
        }
      >
        <CalendarDays className="size-4 text-muted-foreground" />
        <span className={cn(!selected?.from && "text-muted-foreground")}>
          {label}
        </span>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-auto max-w-[calc(100vw-2rem)] overflow-x-auto p-0"
      >
        <Calendar
          mode="range"
          selected={selected}
          onSelect={(range) => {
            if (!selected?.from || selected.to) {
              onChange(range?.from ? formatApiDate(range.from) : "", "");
              return;
            }
            onChange(
              range?.from ? formatApiDate(range.from) : "",
              range?.to ? formatApiDate(range.to) : "",
            );
            if (range?.to) setOpen(false);
          }}
          locale={ru}
          weekStartsOn={1}
          numberOfMonths={2}
          defaultMonth={selected?.from}
        />
        {selected?.from && (
          <div className="border-t p-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="w-full"
              onClick={() => {
                onChange("", "");
                setOpen(false);
              }}
            >
              Очистить период
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

function ClientDocumentsDialog({
  open,
  onOpenChange,
  clientId,
  pets,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  clientId: number;
  pets: PetRecord[];
}) {
  const [templates, setTemplates] = useState<DocumentTemplateOption[]>([]);
  const [issued, setIssued] = useState<IssuedDocumentOption[]>([]);
  const [templateId, setTemplateId] = useState("");
  const [petId, setPetId] = useState("none");
  const [previewDocument, setPreviewDocument] = useState<{
    format: "html" | "docx";
    html: string;
    fileBase64: string;
    fileName: string;
  } | null>(null);
  const [loading, setLoading] = useState(false);

  const loadIssued = useCallback(
    () =>
      api<{ items: IssuedDocumentOption[] }>(
        `/api/clients/${clientId}/documents`,
      ).then(({ items }) => setIssued(items)),
    [clientId],
  );
  useEffect(() => {
    if (!open) return;
    Promise.all([
      api<{ items: DocumentTemplateOption[] }>("/api/document-templates"),
      loadIssued(),
    ])
      .then(([{ items }]) => {
        const available = items.filter(
          (item) =>
            !item.isSystem &&
            item.isActive &&
            item.approvalStatus === "approved",
        );
        setTemplates(available);
        setTemplateId(String(available[0]?.id || ""));
        setPetId(pets[0] ? String(pets[0].id) : "none");
        setPreviewDocument(null);
      })
      .catch((error) => toast.error(error.message));
  }, [open, pets, loadIssued]);

  const preview = async () => {
    setLoading(true);
    try {
      setPreviewDocument(
        await api(`/api/clients/${clientId}/document-preview`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            templateId: Number(templateId),
            petId: petId === "none" ? null : Number(petId),
          }),
        }),
      );
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Не удалось сформировать документ",
      );
    } finally {
      setLoading(false);
    }
  };

  const downloadDocx = (base64: string, fileName: string) => {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1)
      bytes[index] = binary.charCodeAt(index);
    const url = URL.createObjectURL(
      new Blob([bytes], {
        type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    link.click();
    URL.revokeObjectURL(url);
  };

  const printHtml = (html: string) => {
    const popup = window.open("", "_blank");
    if (!popup) {
      toast.error("Браузер заблокировал окно печати");
      return;
    }
    popup.opener = null;
    popup.document.write(html);
    popup.document.close();
    popup.focus();
    popup.print();
  };

  const issueDocument = async () => {
    if (!previewDocument) return;
    setLoading(true);
    try {
      const result = await api<{
        html: string;
        fileBase64: string;
        fileName: string;
        document: { format: "html" | "docx" };
      }>(`/api/clients/${clientId}/documents/issue`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          templateId: Number(templateId),
          petId: petId === "none" ? null : Number(petId),
        }),
      });
      await loadIssued();
      toast.success("Неизменяемый экземпляр сохранен в истории клиента");
      if (result.document.format === "docx")
        downloadDocx(result.fileBase64, result.fileName);
      else printHtml(result.html);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Не удалось выдать документ",
      );
    } finally {
      setLoading(false);
    }
  };

  const openIssued = async (id: number) => {
    try {
      const { document: item } = await api<{
        document: {
          format: "html" | "docx";
          html: string;
          fileBase64: string;
          fileName: string;
        };
      }>(`/api/issued-documents/${id}`);
      if (item.format === "docx") downloadDocx(item.fileBase64, item.fileName);
      else printHtml(item.html);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Не удалось открыть документ",
      );
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>Печатные формы</DialogTitle>
          <DialogDescription>
            Выдавать можно только утвержденные клиникой версии. Каждый выданный
            экземпляр сохраняется неизменяемым.
          </DialogDescription>
        </DialogHeader>
        {templates.length ? (
          <>
            <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
              <Field label="Шаблон">
                <Select
                  value={templateId}
                  onValueChange={(value) => {
                    setTemplateId(String(value));
                    setPreviewDocument(null);
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue>
                      {templates.find((item) => String(item.id) === templateId)
                        ?.name || "Выберите форму"}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {templates.map((item) => (
                      <SelectItem key={item.id} value={String(item.id)}>
                        {item.name} · v{item.version}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Питомец">
                <Select
                  value={petId}
                  onValueChange={(value) => {
                    setPetId(String(value));
                    setPreviewDocument(null);
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue>
                      {pets.find((pet) => String(pet.id) === petId)?.alias ||
                        "Без питомца"}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Без питомца</SelectItem>
                    {pets.map((pet) => (
                      <SelectItem key={pet.id} value={String(pet.id)}>
                        {pet.alias}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Button
                className="self-end"
                onClick={preview}
                disabled={!templateId || loading}
              >
                {loading ? "Формируем…" : "Предпросмотр"}
              </Button>
            </div>
            {previewDocument ? (
              previewDocument.format === "html" ? (
                <iframe
                  title="Предпросмотр печатной формы"
                  sandbox=""
                  srcDoc={previewDocument.html}
                  className="h-[520px] w-full rounded-lg border bg-white"
                />
              ) : (
                <div className="flex h-52 flex-col items-center justify-center rounded-lg border bg-muted/30 text-center">
                  <Download className="mb-2 size-7 text-muted-foreground" />
                  <p className="font-medium">DOCX готов к выдаче</p>
                  <p className="text-sm text-muted-foreground">
                    После фиксации файл будет сохранен в истории и загружен.
                  </p>
                </div>
              )
            ) : (
              <div className="flex h-60 items-center justify-center rounded-lg border border-dashed text-sm text-muted-foreground">
                Документ появится здесь перед выдачей
              </div>
            )}
          </>
        ) : (
          <div className="rounded-lg border border-dashed p-8 text-center">
            <ShieldCheck className="mx-auto mb-3 size-8 text-muted-foreground" />
            <p className="font-medium">Нет утвержденных форм</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Владелец клиники должен создать копию базовой формы и утвердить ее
              в «Настройки → Документы и печать».
            </p>
          </div>
        )}
        {issued.length ? (
          <div className="space-y-2 border-t pt-4">
            <h3 className="text-sm font-semibold">Ранее выданные документы</h3>
            {issued.slice(0, 5).map((item) => (
              <button
                key={item.id}
                onClick={() => openIssued(item.id)}
                className="flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-sm hover:bg-muted"
              >
                <span>
                  <span className="block font-medium">{item.title}</span>
                  <span className="text-xs text-muted-foreground">
                    {formatDate(item.issuedAt)} · версия {item.templateVersion}
                    {item.petAlias ? ` · ${item.petAlias}` : ""}
                  </span>
                </span>
                <Download className="size-4 text-muted-foreground" />
              </button>
            ))}
          </div>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Закрыть
          </Button>
          <Button
            onClick={issueDocument}
            disabled={!previewDocument || loading}
          >
            <ShieldCheck />
            {previewDocument?.format === "docx"
              ? "Зафиксировать и скачать"
              : "Зафиксировать и печатать"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ClientFormDialog({
  open,
  onOpenChange,
  branches,
  customFields,
  initial,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  branches: Branch[];
  customFields: ClientCustomField[];
  initial?: ClientRecord | null;
  onSaved: (client: ClientRecord) => void;
}) {
  const [form, setForm] = useState<ClientFormState>(emptyClientForm);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setForm(
      initial
        ? {
            fullName: initial.fullName,
            firstName: initial.firstName || "",
            lastName: initial.lastName || "",
            middleName: initial.middleName || "",
            birthDate: initial.birthDate || "",
            gender: initial.gender || "unknown",
            phone: initial.phone || "",
            homePhone: initial.homePhone || "",
            workPhone: initial.workPhone || "",
            email: initial.email || "",
            secondaryEmail: initial.secondaryEmail || "",
            preferredContact: initial.preferredContact || "phone",
            preferredContactTime: initial.preferredContactTime || "",
            primaryBranchId: initial.primaryBranchId
              ? String(initial.primaryBranchId)
              : "",
            city: initial.city || "",
            country: initial.country || "Россия",
            region: initial.region || "",
            district: initial.district || "",
            address: initial.address || "",
            zip: initial.zip || "",
            apartment: initial.apartment || "",
            building: initial.building || "",
            entrance: initial.entrance || "",
            floor: initial.floor || "",
            clientType: initial.clientType || "permanent",
            passportSeries: initial.passportSeries || "",
            passportNumber: initial.passportNumber || "",
            passportIssuedBy: initial.passportIssuedBy || "",
            passportIssuedAt: initial.passportIssuedAt || "",
            source: initial.source || "",
            emergencyContactName: initial.emergencyContactName || "",
            emergencyContactPhone: initial.emergencyContactPhone || "",
            emergencyContactRelation: initial.emergencyContactRelation || "",
            journalNumber: initial.journalNumber || "",
            labNumber: initial.labNumber || "",
            loyaltyCardNumber: initial.loyaltyCardNumber || "",
            occupation: initial.occupation || "",
            organizationName: initial.organizationName || "",
            organizationInn: initial.organizationInn || "",
            discount: String(initial.discount || 0),
            note: initial.note || "",
            vip: Boolean(initial.vip),
            unsubscribe: Boolean(initial.unsubscribe),
            inBlacklist: Boolean(initial.inBlacklist),
            consentPersonalData: Boolean(initial.consentPersonalData),
            consentMarketing: Boolean(initial.consentMarketing),
            customValues: initial.customValues || {},
          }
        : emptyClientForm,
    );
  }, [initial, open]);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      const payload = await api<{ client: ClientRecord }>(
        initial ? `/api/clients/${initial.id}` : "/api/clients",
        {
          method: initial ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...form,
            primaryBranchId: form.primaryBranchId
              ? Number(form.primaryBranchId)
              : null,
            discount: Number(form.discount) || 0,
          }),
        },
      );
      toast.success(initial ? "Карточка клиента обновлена" : "Клиент добавлен");
      onSaved(payload.client);
      onOpenChange(false);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Не удалось сохранить клиента",
      );
    } finally {
      setSaving(false);
    }
  };

  const update = <K extends keyof ClientFormState>(
    key: K,
    value: ClientFormState[K],
  ) => setForm((current) => ({ ...current, [key]: value }));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
        <form onSubmit={save}>
          <DialogHeader>
            <DialogTitle>
              {initial ? "Редактировать клиента" : "Новый клиент"}
            </DialogTitle>
            <DialogDescription>
              Основные данные владельца питомцев. Телефон или email обязателен.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-5 sm:grid-cols-2">
            <Field label="ФИО">
              <Input
                value={form.fullName}
                onChange={(e) => update("fullName", e.target.value)}
                required
              />
            </Field>
            <Field label="Фамилия"><Input value={form.lastName} onChange={(e) => update("lastName", e.target.value)} /></Field>
            <Field label="Имя"><Input value={form.firstName} onChange={(e) => update("firstName", e.target.value)} /></Field>
            <Field label="Отчество"><Input value={form.middleName} onChange={(e) => update("middleName", e.target.value)} /></Field>
            <Field label="Дата рождения"><DatePicker value={form.birthDate} onChange={(value) => update("birthDate", value)} /></Field>
            <Field label="Пол"><Select value={form.gender} onValueChange={(value) => value && update("gender", value as ClientFormState["gender"])}><SelectTrigger className="w-full"><SelectValue>{{unknown:"Не указан",male:"Мужской",female:"Женский"}[form.gender]}</SelectValue></SelectTrigger><SelectContent><SelectItem value="unknown">Не указан</SelectItem><SelectItem value="male">Мужской</SelectItem><SelectItem value="female">Женский</SelectItem></SelectContent></Select></Field>
            <Field label="Филиал">
              <Select
                value={form.primaryBranchId || "none"}
                onValueChange={(value) =>
                  update(
                    "primaryBranchId",
                    value === "none" ? "" : String(value),
                  )
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue>
                    {branches.find(
                      (branch) => String(branch.id) === form.primaryBranchId,
                    )?.name || "Не выбран"}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Не выбран</SelectItem>
                  {branches.map((branch) => (
                    <SelectItem key={branch.id} value={String(branch.id)}>
                      {branch.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Телефон">
              <Input
                value={form.phone}
                onChange={(e) => update("phone", e.target.value)}
              />
            </Field>
            <Field label="Домашний телефон">
              <Input
                value={form.homePhone}
                onChange={(e) => update("homePhone", e.target.value)}
              />
            </Field>
            <Field label="Рабочий телефон">
              <Input
                value={form.workPhone}
                onChange={(e) => update("workPhone", e.target.value)}
              />
            </Field>
            <Field label="Email">
              <Input
                type="email"
                value={form.email}
                onChange={(e) => update("email", e.target.value)}
              />
            </Field>
            <Field label="Дополнительный email"><Input type="email" value={form.secondaryEmail} onChange={(e) => update("secondaryEmail", e.target.value)} /></Field>
            <Field label="Предпочтительный канал"><Select value={form.preferredContact} onValueChange={(value) => value && update("preferredContact", value as ClientFormState["preferredContact"])}><SelectTrigger className="w-full"><SelectValue>{{phone:"Телефон",email:"Email",messenger:"Мессенджер",any:"Любой"}[form.preferredContact]}</SelectValue></SelectTrigger><SelectContent><SelectItem value="phone">Телефон</SelectItem><SelectItem value="email">Email</SelectItem><SelectItem value="messenger">Мессенджер</SelectItem><SelectItem value="any">Любой</SelectItem></SelectContent></Select></Field>
            <Field label="Удобное время связи"><Input value={form.preferredContactTime} onChange={(e) => update("preferredContactTime", e.target.value)} placeholder="Например, после 18:00" /></Field>
            <Field label="Тип клиента">
              <Select
                value={form.clientType}
                onValueChange={(value) =>
                  update("clientType", value as ClientFormState["clientType"])
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue>
                    {form.clientType === "temporary"
                      ? "Временный"
                      : "Постоянный"}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="permanent">Постоянный</SelectItem>
                  <SelectItem value="temporary">Временный</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label="Город">
              <Input
                value={form.city}
                onChange={(e) => update("city", e.target.value)}
              />
            </Field>
            <Field label="Страна"><Input value={form.country} onChange={(e) => update("country", e.target.value)} /></Field>
            <Field label="Регион"><Input value={form.region} onChange={(e) => update("region", e.target.value)} /></Field>
            <Field label="Район"><Input value={form.district} onChange={(e) => update("district", e.target.value)} /></Field>
            <Field label="Адрес">
              <Input
                value={form.address}
                onChange={(e) => update("address", e.target.value)}
              />
            </Field>
            <Field label="Индекс">
              <Input
                value={form.zip}
                onChange={(e) => update("zip", e.target.value)}
              />
            </Field>
            <Field label="Квартира">
              <Input
                value={form.apartment}
                onChange={(e) => update("apartment", e.target.value)}
              />
            </Field>
            <Field label="Корпус / строение"><Input value={form.building} onChange={(e) => update("building", e.target.value)} /></Field>
            <Field label="Подъезд"><Input value={form.entrance} onChange={(e) => update("entrance", e.target.value)} /></Field>
            <Field label="Этаж"><Input value={form.floor} onChange={(e) => update("floor", e.target.value)} /></Field>
            <Field label="Серия паспорта">
              <Input
                value={form.passportSeries}
                onChange={(e) => update("passportSeries", e.target.value)}
              />
            </Field>
            <Field label="Номер паспорта">
              <Input
                value={form.passportNumber}
                onChange={(e) => update("passportNumber", e.target.value)}
              />
            </Field>
            <div className="sm:col-span-2">
              <Field label="Кем выдан">
                <Input
                  value={form.passportIssuedBy}
                  onChange={(e) => update("passportIssuedBy", e.target.value)}
                />
              </Field>
            </div>
            <Field label="Дата выдачи">
              <DatePicker
                value={form.passportIssuedAt}
                onChange={(value) => update("passportIssuedAt", value)}
              />
            </Field>
            <Field label="Источник">
              <Input
                value={form.source}
                onChange={(e) => update("source", e.target.value)}
                placeholder="Рекомендация, интернет…"
              />
            </Field>
            <Field label="Номер журнала"><Input value={form.journalNumber} onChange={(e) => update("journalNumber", e.target.value)} /></Field>
            <Field label="Лабораторный номер"><Input value={form.labNumber} onChange={(e) => update("labNumber", e.target.value)} /></Field>
            <Field label="Карта лояльности"><Input value={form.loyaltyCardNumber} onChange={(e) => update("loyaltyCardNumber", e.target.value)} /></Field>
            <Field label="Род занятий"><Input value={form.occupation} onChange={(e) => update("occupation", e.target.value)} /></Field>
            <Field label="Экстренный контакт"><Input value={form.emergencyContactName} onChange={(e) => update("emergencyContactName", e.target.value)} /></Field>
            <Field label="Телефон экстренного контакта"><Input value={form.emergencyContactPhone} onChange={(e) => update("emergencyContactPhone", e.target.value)} /></Field>
            <Field label="Кем приходится"><Input value={form.emergencyContactRelation} onChange={(e) => update("emergencyContactRelation", e.target.value)} /></Field>
            <Field label="Организация"><Input value={form.organizationName} onChange={(e) => update("organizationName", e.target.value)} /></Field>
            <Field label="ИНН организации"><Input value={form.organizationInn} onChange={(e) => update("organizationInn", e.target.value)} /></Field>
            <Field label="Скидка, %">
              <Input
                type="number"
                min="0"
                max="100"
                value={form.discount}
                onChange={(e) => update("discount", e.target.value)}
              />
            </Field>
            <div className="sm:col-span-2">
              <Field label="Заметка">
                <Textarea
                  value={form.note}
                  onChange={(e) => update("note", e.target.value)}
                />
              </Field>
            </div>
            {customFields.length > 0 && (
              <div className="sm:col-span-2 mt-2 border-t pt-5">
                <h3 className="text-sm font-semibold">Поля клиники</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Дополнительные данные, настроенные для карточек клиентов.
                </p>
              </div>
            )}
            {customFields.map((field) => {
              const value = form.customValues[String(field.id)] || "";
              const setValue = (next: string) =>
                update("customValues", {
                  ...form.customValues,
                  [String(field.id)]: next,
                });
              return (
                <Field key={field.id} label={field.name}>
                  {field.fieldType === "boolean" ? (
                    <div className="flex h-10 items-center justify-between rounded-md border px-3">
                      <span className="text-sm text-muted-foreground">
                        {value === "1" ? "Да" : "Нет"}
                      </span>
                      <Switch checked={value === "1"} onCheckedChange={(checked) => setValue(checked ? "1" : "0")} />
                    </div>
                  ) : field.fieldType === "date" ? (
                    <DatePicker value={value} onChange={setValue} />
                  ) : field.fieldType === "select" ? (
                    <Select value={value || "none"} onValueChange={(next) => next && setValue(next === "none" ? "" : next)}>
                      <SelectTrigger className="w-full"><SelectValue>{value || "Не выбрано"}</SelectValue></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">Не выбрано</SelectItem>
                        {field.options.map((option) => <SelectItem key={option} value={option}>{option}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input
                      type={field.fieldType === "number" ? "number" : "text"}
                      value={value}
                      onChange={(event) => setValue(event.target.value)}
                    />
                  )}
                </Field>
              );
            })}
            <label className="flex items-center gap-2 text-sm">
              <Switch
                checked={form.vip}
                onCheckedChange={(checked) => update("vip", checked)}
              />{" "}
              VIP-клиент
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Switch
                checked={form.inBlacklist}
                onCheckedChange={(checked) => update("inBlacklist", checked)}
              />{" "}
              Черный список
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Switch
                checked={form.unsubscribe}
                onCheckedChange={(checked) => update("unsubscribe", checked)}
              />{" "}
              Не получать рассылку
            </label>
            <label className="flex items-center gap-2 text-sm"><Switch checked={form.consentPersonalData} onCheckedChange={(checked) => update("consentPersonalData", checked)} /> Согласие на обработку персональных данных</label>
            <label className="flex items-center gap-2 text-sm"><Switch checked={form.consentMarketing} onCheckedChange={(checked) => update("consentMarketing", checked)} /> Согласие на информационные сообщения</label>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Отмена
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Сохраняем…" : "Сохранить"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PetFormDialog({
  open,
  onOpenChange,
  clientId,
  clientOptions,
  initial,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  clientId: number;
  clientOptions: ClientOption[];
  initial?: PetRecord | null;
  onSaved: () => void;
}) {
  const [form, setForm] = useState<PetFormState>(emptyPetForm);
  const [saving, setSaving] = useState(false);
  const [targetClientId, setTargetClientId] = useState(String(clientId));

  useEffect(() => {
    setForm(
      initial
        ? {
            alias: initial.alias,
            type: initial.type || "",
            breed: initial.breed || "",
            sex: initial.sex,
            birthday: initial.birthday || "",
            weight: initial.weight == null ? "" : String(initial.weight),
            color: initial.color || "",
            chipNumber: initial.chipNumber || "",
            labNumber: initial.labNumber || "",
            note: initial.note || "",
            status: initial.status,
            deathDate: initial.deathDate || "",
            deathNote: initial.deathNote || "",
          }
        : emptyPetForm,
    );
    setTargetClientId(String(clientId));
  }, [clientId, initial, open]);

  const update = <K extends keyof PetFormState>(
    key: K,
    value: PetFormState[K],
  ) => setForm((current) => ({ ...current, [key]: value }));
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      await api(
        initial ? `/api/pets/${initial.id}` : `/api/clients/${clientId}/pets`,
        {
          method: initial ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(form),
        },
      );
      if (initial && form.status !== initial.status) {
        await api(`/api/pets/${initial.id}/status`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            status: form.status,
            deathDate: form.deathDate,
            deathNote: form.deathNote,
          }),
        });
      }
      if (initial && targetClientId !== String(clientId)) {
        await api(`/api/pets/${initial.id}/transfer`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ clientId: Number(targetClientId) }),
        });
      }
      toast.success(initial ? "Питомец обновлен" : "Питомец добавлен");
      onSaved();
      onOpenChange(false);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Не удалось сохранить питомца",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <form onSubmit={save}>
          <DialogHeader>
            <DialogTitle>
              {initial ? "Редактировать питомца" : "Добавить питомца"}
            </DialogTitle>
            <DialogDescription>
              Основные данные пациента клиники.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-5 sm:grid-cols-2">
            <Field label="Кличка">
              <Input
                value={form.alias}
                onChange={(e) => update("alias", e.target.value)}
                required
              />
            </Field>
            <Field label="Вид">
              <Select
                value={normalizeAnimalType(form.type)}
                onValueChange={(value) =>
                  update(
                    "type",
                    animalTypeOptions.find((option) => option.value === value)
                      ?.label || "Другое",
                  )
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue>{animalTypeLabel(form.type)}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {animalTypeOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      <span className="flex items-center gap-2">
                        <AnimalTypeIcon
                          type={option.label}
                          className="size-7"
                        />
                        {option.label}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Порода">
              <Input
                value={form.breed}
                onChange={(e) => update("breed", e.target.value)}
              />
            </Field>
            <Field label="Пол">
              <Select
                value={form.sex}
                onValueChange={(value) =>
                  update("sex", value as PetFormState["sex"])
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue>
                    {
                      { unknown: "Не указан", male: "Самец", female: "Самка" }[
                        form.sex
                      ]
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="unknown">Не указан</SelectItem>
                  <SelectItem value="male">Самец</SelectItem>
                  <SelectItem value="female">Самка</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label="Дата рождения">
              <DatePicker
                value={form.birthday}
                onChange={(value) => update("birthday", value)}
              />
            </Field>
            <Field label="Вес, кг">
              <Input
                type="number"
                step="0.01"
                min="0"
                value={form.weight}
                onChange={(e) => update("weight", e.target.value)}
              />
            </Field>
            <Field label="Окрас">
              <Input
                value={form.color}
                onChange={(e) => update("color", e.target.value)}
              />
            </Field>
            <Field label="Номер чипа">
              <Input
                value={form.chipNumber}
                onChange={(e) => update("chipNumber", e.target.value)}
              />
            </Field>
            <Field label="Лабораторный номер">
              <Input
                value={form.labNumber}
                onChange={(e) => update("labNumber", e.target.value)}
              />
            </Field>
            {initial && (
              <Field label="Статус">
                <Select
                  value={form.status}
                  onValueChange={(value) =>
                    update("status", value as PetFormState["status"])
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue>
                      {
                        { active: "Жив", deceased: "Умер", archived: "Архив" }[
                          form.status
                        ]
                      }
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="active">Жив</SelectItem>
                    <SelectItem value="deceased">Умер</SelectItem>
                    <SelectItem value="archived">Архив</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            )}
            {initial && (
              <Field label="Владелец">
                <Select
                  value={targetClientId}
                  onValueChange={(value) => setTargetClientId(String(value))}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue>
                      {clientOptions.find(
                        (option) => String(option.id) === targetClientId,
                      )?.fullName || "Текущий владелец"}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {clientOptions.map((option) => (
                      <SelectItem key={option.id} value={String(option.id)}>
                        {option.fullName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            )}
            {initial && form.status === "deceased" && (
              <Field label="Дата смерти">
                <DatePicker
                  value={form.deathDate}
                  onChange={(value) => update("deathDate", value)}
                />
              </Field>
            )}
            {initial && form.status === "deceased" && (
              <div className="sm:col-span-2">
                <Field label="Причина / примечание">
                  <Textarea
                    value={form.deathNote}
                    onChange={(e) => update("deathNote", e.target.value)}
                  />
                </Field>
              </div>
            )}
            <div className="sm:col-span-2">
              <Field label="Примечание">
                <Textarea
                  value={form.note}
                  onChange={(e) => update("note", e.target.value)}
                />
              </Field>
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Отмена
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Сохраняем…" : "Сохранить"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function InlineClientFilters({
  branches,
  value,
  onChange,
  loading,
  canViewFinance,
}: {
  branches: Branch[];
  value: ClientFilters;
  onChange: (filters: ClientFilters) => void;
  loading: boolean;
  canViewFinance: boolean;
}) {
  const update = <K extends keyof ClientFilters>(
    key: K,
    next: ClientFilters[K],
  ) => onChange({ ...value, [key]: next });
  const updateInvoicePeriod = (from: string, to: string) =>
    onChange({ ...value, invoiceDateFrom: from, invoiceDateTo: to });

  return (
    <div className="rounded-lg border border-border bg-card">
      <div className="flex h-10 items-center justify-between border-b px-3">
        <div className="flex items-center gap-2 text-sm font-medium">
          <SlidersHorizontal className="size-4" />
          Фильтры{" "}
          <span className="text-xs font-normal text-muted-foreground">
            {loading ? "Обновляем…" : "результаты обновляются автоматически"}
          </span>
        </div>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => onChange(defaultClientFilters)}
        >
          Очистить
        </Button>
      </div>
      <div className="space-y-4 p-3">
        <section>
          <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Клиент
          </h3>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Field label="Филиал">
              <Select
                value={value.branchId || "all"}
                onValueChange={(next) =>
                  update("branchId", next === "all" ? "" : String(next))
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue>
                    {branches.find(
                      (branch) => String(branch.id) === value.branchId,
                    )?.name || "Все филиалы"}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Все филиалы</SelectItem>
                  {branches.map((branch) => (
                    <SelectItem key={branch.id} value={String(branch.id)}>
                      {branch.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Статус">
              <Select
                value={value.status}
                onValueChange={(next) =>
                  update("status", next as ClientFilters["status"])
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue>
                    {
                      { active: "Активные", archived: "Архив", all: "Все" }[
                        value.status
                      ]
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">Активные</SelectItem>
                  <SelectItem value="archived">Архив</SelectItem>
                  <SelectItem value="all">Все</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label="Статус доверия">
              <Select
                value={value.blacklist}
                onValueChange={(next) =>
                  update("blacklist", next as ClientFilters["blacklist"])
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue>
                    {
                      {
                        all: "Любой",
                        false: "Не в черном списке",
                        true: "Черный список",
                      }[value.blacklist]
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Любой</SelectItem>
                  <SelectItem value="false">Не в черном списке</SelectItem>
                  <SelectItem value="true">Черный список</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label="Телефон">
              <Input
                value={value.phone}
                onChange={(event) => update("phone", event.target.value)}
                placeholder="Часть номера"
              />
            </Field>
            <Field label="Email">
              <Input
                value={value.email}
                onChange={(event) => update("email", event.target.value)}
                placeholder="name@example.ru"
              />
            </Field>
          </div>
        </section>
        <section className="border-t pt-3">
          <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Питомец и история
          </h3>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
            <Field label="Кличка">
              <Input
                value={value.petName}
                onChange={(event) => update("petName", event.target.value)}
              />
            </Field>
            <Field label="Вид">
              <Input
                value={value.petType}
                onChange={(event) => update("petType", event.target.value)}
                placeholder="Собака, кошка…"
              />
            </Field>
            <Field label="Порода">
              <Input
                value={value.breed}
                onChange={(event) => update("breed", event.target.value)}
              />
            </Field>
            <Field label="Пол">
              <Select
                value={value.sex || "all"}
                onValueChange={(next) =>
                  update(
                    "sex",
                    next === "all" ? "" : (next as ClientFilters["sex"]),
                  )
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue>
                    {value.sex
                      ? {
                          male: "Самец",
                          female: "Самка",
                          unknown: "Не указан",
                        }[value.sex]
                      : "Любой"}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Любой</SelectItem>
                  <SelectItem value="male">Самец</SelectItem>
                  <SelectItem value="female">Самка</SelectItem>
                  <SelectItem value="unknown">Не указан</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label="Врач">
              <Input
                value={value.doctor}
                onChange={(event) => update("doctor", event.target.value)}
              />
            </Field>
            <Field label="Диагноз">
              <Input
                value={value.diagnosis}
                onChange={(event) => update("diagnosis", event.target.value)}
              />
            </Field>
            {canViewFinance && (
              <Field label="Период счетов">
                <DateRangePicker
                  from={value.invoiceDateFrom}
                  to={value.invoiceDateTo}
                  onChange={updateInvoicePeriod}
                />
              </Field>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

function ClientQuickInspector({
  client,
  canManage,
  canViewFinance,
  onClose,
  onOpen,
  onEdit,
}: {
  client: ClientListItem;
  canManage: boolean;
  canViewFinance: boolean;
  onClose: () => void;
  onOpen: () => void;
  onEdit: () => void;
}) {
  return (
    <aside
      aria-label={`Краткая карточка ${client.fullName}`}
      className="fixed inset-x-0 bottom-0 top-12 z-40 overflow-y-auto border-t bg-background p-4 shadow-2xl xl:sticky xl:top-16 xl:z-0 xl:max-h-[calc(100vh-5rem)] xl:rounded-xl xl:border xl:shadow-sm"
    >
      <div className="flex items-start gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-sm font-semibold text-white">
          {client.fullName.split(/\s+/).map((part) => part[0]).join("").slice(0, 2)}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h2 className="truncate text-lg font-semibold">{client.fullName}</h2>
            {client.status === "archived" && <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">Архив</span>}
          </div>
          <p className="text-xs text-muted-foreground">Клиент №{client.id}</p>
        </div>
        <Button size="icon-sm" variant="ghost" onClick={onClose} aria-label="Закрыть краткую карточку"><X /></Button>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2">
        <Button className="col-span-2" onClick={onOpen}><Eye />Открыть карточку</Button>
        <Button variant="outline" disabled={!client.phone} onClick={() => client.phone && (window.location.href = `tel:${client.phone}`)}><Phone />Позвонить</Button>
        {canManage ? <Button variant="outline" onClick={onEdit}><Pencil />Изменить</Button> : <TaskCreateDialog context={{ clientId: client.id, clientName: client.fullName }} label="Поручение" />}
      </div>
      {canManage && <div className="mt-2 [&>button]:w-full"><TaskCreateDialog context={{ clientId: client.id, clientName: client.fullName }} label="Новое поручение" /></div>}

      <div className="mt-5 space-y-1 rounded-xl border bg-muted/15 p-3">
        <InspectorRow label="Телефон" value={client.phone || "Не указан"} />
        <InspectorRow label="Email" value={client.email || "Не указан"} />
        <InspectorRow label="Питомцы" value={<ClientPets pets={client.pets} fallback={client.petNames || "Нет питомцев"} compact />} />
        <InspectorRow label="Филиал" value={client.branchName || "Не назначен"} />
        <InspectorRow label="Последний визит" value={formatDate(client.lastVisitAt)} />
        {canViewFinance && <InspectorRow label={client.debt > 0 ? "Долг" : "Задолженность"} value={formatMoney(client.debt)} tone={client.debt > 0 ? "warning" : "default"} />}
      </div>

      <div className="mt-4 rounded-xl border p-3">
        <p className="text-xs text-muted-foreground">Менеджер клиента</p>
        <p className="mt-1 text-sm font-medium">{client.manager?.name || "Не назначен"}</p>
        {client.manager && <p className="text-xs text-muted-foreground">{client.manager.roleName}</p>}
      </div>
    </aside>
  );
}

function ClientPets({ pets, fallback = "—", compact = false }: { pets?: ClientPetSummary[]; fallback?: string; compact?: boolean }) {
  if (!pets?.length) return <span className="text-muted-foreground">{fallback}</span>;
  return <span className={cn("flex min-w-0 flex-wrap", compact ? "justify-end gap-1.5" : "gap-2")}>
    {pets.map((pet) => <span key={pet.id} className="inline-flex min-w-0 items-center gap-1.5 rounded-full bg-muted/60 py-1 pl-1 pr-2 text-xs font-medium">
      <AnimalTypeIcon type={pet.type} className="size-6" iconClassName="size-3.5" />
      <span className="truncate">{pet.alias} <span className="font-normal text-muted-foreground">({animalTypeLabel(pet.type)})</span></span>
    </span>)}
  </span>;
}

function InspectorRow({ label, value, tone = "default" }: { label: string; value: React.ReactNode; tone?: "default" | "warning" }) {
  return <div className="grid grid-cols-[110px_minmax(0,1fr)] gap-3 border-b py-2 text-sm last:border-0">
    <span className="text-muted-foreground">{label}</span>
    <span className={cn("min-w-0 break-words text-right font-medium", tone === "warning" && "text-amber-700")}>{value}</span>
  </div>;
}

function ClientFieldsDialog({
  open,
  onOpenChange,
  fields,
  onChanged,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fields: ClientCustomField[];
  onChanged: () => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [fieldType, setFieldType] = useState<ClientCustomField["fieldType"]>("text");
  const [options, setOptions] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<ClientCustomField | null>(null);
  const [previewing, setPreviewing] = useState(false);

  useEffect(() => { setPreviewing(false); }, [fieldType, name, options]);

  const createField = async () => {
    setSaving(true);
    try {
      await api("/api/client-fields", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          fieldType,
          options: options.split("\n").map((item) => item.trim()).filter(Boolean),
        }),
      });
      setName("");
      setOptions("");
      setFieldType("text");
      setPreviewing(false);
      await onChanged();
      toast.success("Поле клиента добавлено");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось добавить поле");
    } finally {
      setSaving(false);
    }
  };

  const deleteField = async () => {
    if (!deleting) return;
    setSaving(true);
    try {
      await api(`/api/client-fields/${deleting.id}`, { method: "DELETE" });
      setDeleting(null);
      await onChanged();
      toast.success("Поле и его значения удалены");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось удалить поле");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Поля клиентов</DialogTitle>
            <DialogDescription>
              Добавляйте данные, нужные именно вашей клинике. Системные поля защищены, а созданные здесь можно удалить.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 rounded-lg border bg-muted/20 p-4 sm:grid-cols-[1fr_180px]">
            <Field label="Название поля"><Input value={name} onChange={(event) => setName(event.target.value)} placeholder="Например, номер договора" /></Field>
            <Field label="Тип данных">
              <Select value={fieldType} onValueChange={(value) => setFieldType(value as ClientCustomField["fieldType"])}>
                <SelectTrigger className="w-full"><SelectValue>{metadataLabel(DATA_TYPE_LABELS, fieldType)}</SelectValue></SelectTrigger>
                <SelectContent>
                  <SelectItem value="text">Текст</SelectItem>
                  <SelectItem value="number">Число</SelectItem>
                  <SelectItem value="date">Дата</SelectItem>
                  <SelectItem value="boolean">Да / нет</SelectItem>
                  <SelectItem value="select">Выбор из списка</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            {fieldType === "select" && (
              <div className="sm:col-span-2">
                <Field label="Варианты — по одному в строке">
                  <Textarea value={options} onChange={(event) => setOptions(event.target.value)} placeholder={"Первый вариант\nВторой вариант"} />
                </Field>
              </div>
            )}
            {previewing && (
              <div className="sm:col-span-2 rounded-lg border bg-card p-3">
                <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Предпросмотр поля</div>
                <Label className="mt-2 block">{name}</Label>
                {fieldType === "boolean" ? <Switch className="mt-2" aria-label={name} />
                  : fieldType === "select" ? <Select><SelectTrigger className="mt-2"><SelectValue placeholder="Выберите значение" /></SelectTrigger><SelectContent>{options.split("\n").map((item) => item.trim()).filter(Boolean).map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent></Select>
                    : <Input className="mt-2" type={fieldType === "number" ? "number" : fieldType === "date" ? "date" : "text"} placeholder="Так поле будет выглядеть в карточке клиента" />}
                <p className="mt-2 text-xs text-muted-foreground">После подтверждения поле появится в формах и станет доступно в metadata-представлениях.</p>
              </div>
            )}
            <div className="sm:col-span-2 flex justify-end">
              <Button onClick={() => previewing ? createField() : setPreviewing(true)} disabled={saving || !name.trim() || (fieldType === "select" && options.split("\n").filter((item) => item.trim()).length < 2)}>
                <Plus className="size-4" />{previewing ? "Подтвердить и добавить" : "Предпросмотр"}
              </Button>
            </div>
          </div>
          <div className="space-y-2">
            <div>
              <h3 className="text-sm font-semibold">Пользовательские поля</h3>
              <p className="text-xs text-muted-foreground">Они появятся в форме клиента и в настройках колонок таблицы.</p>
            </div>
            {fields.length === 0 ? (
              <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Дополнительных полей пока нет</div>
            ) : fields.map((field) => (
              <div key={field.id} className="flex items-center gap-3 rounded-lg border p-3">
                <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{field.name}</p><p className="text-xs text-muted-foreground">{{ text: "Текст", number: "Число", date: "Дата", boolean: "Да / нет", select: "Выбор из списка" }[field.fieldType]}</p></div>
                <Button size="icon-sm" variant="ghost" className="text-destructive" aria-label={`Удалить поле ${field.name}`} onClick={() => setDeleting(field)}><Trash2 className="size-4" /></Button>
              </div>
            ))}
          </div>
          <DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)}>Закрыть</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={Boolean(deleting)} onOpenChange={(next) => !next && setDeleting(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Удалить поле «{deleting?.name}»?</DialogTitle><DialogDescription>Поле и все заполненные значения клиентов будут удалены без возможности восстановления. Системные данные клиента не изменятся.</DialogDescription></DialogHeader>
          <DialogFooter><Button variant="outline" onClick={() => setDeleting(null)}>Отмена</Button><Button variant="destructive" disabled={saving} onClick={deleteField}>Удалить поле</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export const ClientsPage: React.FC<ClientsPageProps> = ({
  clientId,
  onOpenClient,
  onOpenPet,
  onBackToList,
  onNavigate,
}) => {
  const { user } = useAuth();
  const canManage = Boolean(user?.permissions.includes("clients.manage"));
  const canArchiveClients = Boolean(
    canManage &&
    user?.permissions.includes("pets.manage") &&
    user.permissions.includes("appointments.cancel"),
  );
  const canRestoreClients = Boolean(canManage && user?.permissions.includes("pets.manage"));
  const canViewFinance = Boolean(
    user?.permissions.includes("billing.invoices.view"),
  );
  const [branches, setBranches] = useState<Branch[]>([]);
  const [items, setItems] = useState<ClientListItem[]>([]);
  const [total, setTotal] = useState(0);
  const initialQuery = () => new URLSearchParams(window.location.search).get("search") || "";
  const [query, setQuery] = useState(initialQuery);
  const [filters, setFilters] = useState<ClientFilters>(defaultClientFilters);
  const [debouncedQuery, setDebouncedQuery] = useState(initialQuery);
  const [debouncedFilters, setDebouncedFilters] =
    useState<ClientFilters>(defaultClientFilters);
  const [sort, setSort] = useState("name");
  const [direction, setDirection] = useState("asc");
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [selectedClientId, setSelectedClientId] = useState<number | null>(null);
  const [clientDialogOpen, setClientDialogOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<ClientRecord | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<ClientListItem | null>(null);
  const [archiveImpact, setArchiveImpact] = useState<ClientArchiveImpact | null>(null);
  const [archiving, setArchiving] = useState(false);
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [fieldsOpen, setFieldsOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [customFields, setCustomFields] = useState<ClientCustomField[]>([]);
  type ColumnId = string;
  const columnOptions: Array<{ id: ColumnId; label: string; group: "Основные" | "Дополнительные" | "Поля клиники" }> = [
    { id: "client", label: "Клиент", group: "Основные" },
    { id: "phone", label: "Телефон", group: "Основные" },
    { id: "email", label: "Email", group: "Основные" },
    { id: "pets", label: "Питомцы", group: "Основные" },
    { id: "branch", label: "Филиал", group: "Основные" },
    { id: "lastVisit", label: "Последний визит", group: "Основные" },
    { id: "city", label: "Город", group: "Дополнительные" },
    { id: "clientType", label: "Тип клиента", group: "Дополнительные" },
    { id: "source", label: "Источник", group: "Дополнительные" },
    { id: "discount", label: "Скидка", group: "Дополнительные" },
    { id: "status", label: "Статус", group: "Дополнительные" },
    { id: "createdAt", label: "Дата создания", group: "Дополнительные" },
    ...(canViewFinance ? [{ id: "debt", label: "Долг", group: "Основные" as const }] : []),
    ...customFields.map((field) => ({ id: `custom:${field.id}`, label: field.name, group: "Поля клиники" as const })),
  ];
  const [visibleColumns, setVisibleColumns] = useState<ColumnId[]>(() => {
    try {
      const stored = JSON.parse(localStorage.getItem("heew_clients_columns") || "[]") as string[];
      const migrated = stored.flatMap((id) => id === "contacts" ? ["phone", "email"] : [id]);
      return migrated.length
        ? [...new Set(migrated)]
        : ["client", "phone", "email", "pets", "branch", "lastVisit", ...(canViewFinance ? ["debt"] : [])];
    } catch {
      return ["client", "phone", "email", "pets", "branch", "lastVisit", ...(canViewFinance ? ["debt"] : [])];
    }
  });
  const toggleColumn = (id: ColumnId) =>
    setVisibleColumns((current) => {
      const next = current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id];
      if (!next.length) return current;
      return next;
    });
  const requestIdRef = useRef(0);
  const limit = 25;

  const loadBranches = useCallback(async () => {
    try {
      setBranches((await api<{ items: Branch[] }>("/api/branches")).items);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Не удалось загрузить филиалы",
      );
    }
  }, []);

  const loadCustomFields = useCallback(async () => {
    try {
      const fields = (await api<{ items: ClientCustomField[] }>("/api/client-fields")).items;
      setCustomFields(fields);
      const validCustomColumns = new Set(fields.map((field) => `custom:${field.id}`));
      setVisibleColumns((current) => {
        const next = current.filter((id) => !id.startsWith("custom:") || validCustomColumns.has(id));
        return next;
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось загрузить поля клиентов");
    }
  }, []);

  const loadClients = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setLoading(true);
    try {
      const params = new URLSearchParams({
        query: debouncedQuery,
        status: debouncedFilters.status,
        sort,
        direction,
        limit: String(limit),
        offset: String(offset),
      });
      Object.entries(debouncedFilters).forEach(([key, value]) => {
        if (key !== "status" && value && value !== "all")
          params.set(key, value);
      });
      const payload = await api<{ items: ClientListItem[]; total: number }>(
        `/api/clients?${params}`,
      );
      if (requestId === requestIdRef.current) {
        setItems(payload.items);
        setTotal(payload.total);
        setSelectedClientId((current) =>
          current && payload.items.some((item) => item.id === current)
            ? current
            : null,
        );
      }
    } catch (error) {
      if (requestId === requestIdRef.current)
        toast.error(
          error instanceof Error
            ? error.message
            : "Не удалось загрузить клиентов",
        );
    } finally {
      if (requestId === requestIdRef.current) setLoading(false);
    }
  }, [debouncedFilters, debouncedQuery, direction, offset, sort]);

  useEffect(() => {
    loadBranches();
    loadCustomFields();
  }, [loadBranches, loadCustomFields]);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query);
      setDebouncedFilters(filters);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [filters, query]);
  useEffect(() => {
    if (!clientId) loadClients();
  }, [clientId, loadClients]);
  useEffect(() => {
    setOffset(0);
  }, [query, filters, sort, direction]);

  const selectedClient =
    items.find((item) => item.id === selectedClientId) || null;
  const filtersPending =
    loading || query !== debouncedQuery || filters !== debouncedFilters;
  const activeFilters = useMemo(() => {
    const labels: Partial<Record<keyof ClientFilters, string>> = {
      branchId: branches.find(
        (branch) => String(branch.id) === filters.branchId,
      )?.name,
      status:
        filters.status === "archived"
          ? "Архив"
          : filters.status === "all"
            ? "Все статусы"
            : undefined,
      blacklist:
        filters.blacklist === "true"
          ? "Черный список"
          : filters.blacklist === "false"
            ? "Не в черном списке"
            : undefined,
      phone: filters.phone && `Телефон: ${filters.phone}`,
      email: filters.email && `Email: ${filters.email}`,
      petName: filters.petName && `Кличка: ${filters.petName}`,
      petType: filters.petType && `Вид: ${filters.petType}`,
      breed: filters.breed && `Порода: ${filters.breed}`,
      sex:
        filters.sex &&
        `Пол: ${{ male: "самец", female: "самка", unknown: "не указан" }[filters.sex]}`,
      doctor: filters.doctor && `Врач: ${filters.doctor}`,
      diagnosis: filters.diagnosis && `Диагноз: ${filters.diagnosis}`,
      invoiceDateFrom:
        filters.invoiceDateFrom &&
        `Период счетов: ${formatPickerDate(parseISO(filters.invoiceDateFrom))}${filters.invoiceDateTo ? ` — ${formatPickerDate(parseISO(filters.invoiceDateTo))}` : ""}`,
      invoiceDateTo:
        !filters.invoiceDateFrom && filters.invoiceDateTo
          ? `Период счетов: по ${formatPickerDate(parseISO(filters.invoiceDateTo))}`
          : undefined,
    };
    return Object.entries(labels).filter(
      (entry): entry is [keyof ClientFilters, string] => Boolean(entry[1]),
    );
  }, [branches, filters]);

  const removeFilter = (key: keyof ClientFilters) =>
    setFilters((current) =>
      key === "invoiceDateFrom" || key === "invoiceDateTo"
        ? {
            ...current,
            invoiceDateFrom: "",
            invoiceDateTo: "",
          }
        : {
            ...current,
            [key]:
              key === "status" ? "active" : key === "blacklist" ? "all" : "",
          },
    );

  const editSelectedClient = async () => {
    if (!selectedClientId) return;
    try {
      const payload = await api<{ client: ClientRecord }>(
        `/api/clients/${selectedClientId}`,
      );
      setEditingClient(payload.client);
      setClientDialogOpen(true);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Не удалось открыть редактирование",
      );
    }
  };

  const changeClientArchiveStatus = async (
    client: ClientListItem,
    status: "active" | "archived",
    reason = "",
  ) => {
    setArchiving(true);
    try {
      const result = await api<{ archivedPets?: number; cancelledAppointments?: number; restoredPets?: number }>(`/api/clients/${client.id}/${status === "archived" ? "archive" : "restore"}`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
      toast.success(status === "archived"
        ? `Клиент в архиве: питомцев ${result.archivedPets || 0}, будущих приёмов отменено ${result.cancelledAppointments || 0}`
        : `Клиент восстановлен, питомцев восстановлено: ${result.restoredPets || 0}`);
      setArchiveTarget(null);
      setArchiveImpact(null);
      await loadClients();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось изменить статус клиента");
    } finally {
      setArchiving(false);
    }
  };

  const prepareClientArchive = async (client: ClientListItem) => {
    try {
      const impact = await api<ClientArchiveImpact>(`/api/clients/${client.id}/archive-impact`);
      setArchiveImpact(impact);
      setArchiveTarget(client);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось рассчитать последствия архивации");
    }
  };

  if (clientId)
    return (
      <ClientDetails
        clientId={clientId}
        branches={branches}
        customFields={customFields}
        onBack={onBackToList}
        onOpenPet={onOpenPet}
        onNavigate={onNavigate}
      />
    );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Клиенты</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Владельцы питомцев и история работы клиники
          </p>
        </div>
        {canManage && (
          <Button
            onClick={() => {
              setEditingClient(null);
              setClientDialogOpen(true);
            }}
          >
            <Plus className="size-4" />
            Добавить клиента
          </Button>
        )}
      </div>

      <div className="flex min-w-0 flex-wrap gap-2 rounded-lg border border-border bg-card p-3">
        <div className="relative min-w-44 flex-1">
          <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-8"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ФИО, телефон, email или кличка"
          />
        </div>
        <Select
          value={`${sort}:${direction}`}
          onValueChange={(value) => {
            const [nextSort, nextDirection] = String(value).split(":");
            setSort(nextSort);
            setDirection(nextDirection);
          }}
        >
          <SelectTrigger className="w-40">
            <SelectValue>
              {
                (
                  {
                    "name:asc": "По имени",
                    "createdAt:desc": "Сначала новые",
                    "lastVisitAt:desc": "По последнему визиту",
                    "debt:desc": "По задолженности",
                  } as Record<string, string>
                )[`${sort}:${direction}`]
              }
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="name:asc">По имени</SelectItem>
            <SelectItem value="createdAt:desc">Сначала новые</SelectItem>
            <SelectItem value="lastVisitAt:desc">
              По последнему визиту
            </SelectItem>
            {canViewFinance && (
              <SelectItem value="debt:desc">По задолженности</SelectItem>
            )}
          </SelectContent>
        </Select>
        <Button className="hidden" variant="outline" onClick={() => setColumnsOpen(true)} aria-hidden="true" tabIndex={-1}>
          <SlidersHorizontal className="size-4" />
          Настроить таблицу
        </Button>
        <Button variant={filtersOpen ? "secondary" : "outline"} onClick={() => setFiltersOpen((open) => !open)}>
          <SlidersHorizontal className="size-4" />
          Фильтры{activeFilters.length ? ` · ${activeFilters.length}` : ""}
        </Button>
        {canManage && <RecordActionsMenu label="Управление" actions={[{
          id: "fields",
          label: "Поля клиентов",
          onSelect: () => setFieldsOpen(true),
        }]} />}
        <div className="hidden" aria-hidden="true"><SavedViews
          pageKey="clients"
          currentFilters={filters}
          currentColumns={visibleColumns}
          currentSortField={sort}
          currentSortDirection={direction}
          onApply={(view) => {
            setFilters(view.filters as ClientFilters);
            setVisibleColumns((view.columns_list as ColumnId[]).flatMap((id) => id === "contacts" ? ["phone", "email"] : [id]));
            if (view.sort_field) setSort(view.sort_field);
            if (view.sort_direction) setDirection(view.sort_direction);
          }}
        /></div>
        {activeFilters.length > 0 && (
          <div className="flex basis-full flex-wrap items-center gap-1.5 border-t pt-3">
            {activeFilters.map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => removeFilter(key)}
                className="flex h-7 items-center gap-1 rounded-full bg-muted px-2.5 text-xs text-foreground transition-colors hover:bg-muted/70"
              >
                {label}
                <X className="size-3" />
              </button>
            ))}
            <Button
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-xs"
              onClick={() => setFilters(defaultClientFilters)}
            >
              Очистить все
            </Button>
          </div>
        )}
      </div>

      {filtersOpen && <InlineClientFilters
          branches={branches}
          value={filters}
          onChange={setFilters}
          loading={filtersPending}
          canViewFinance={canViewFinance}
        />}

      <div className={cn("grid min-w-0 gap-4", selectedClient && "xl:grid-cols-[minmax(0,1fr)_360px]")}>
        <div className="min-w-0 space-y-4">
          <UniversalRecordView
            objectCode="client"
            records={items}
            loading={loading}
            fixedType="table"
            defaultColumnCodes={["full_name", "pet_names", "phone", "last_visit_at", ...(canViewFinance ? ["debt"] : []), "primary_branch_id"]}
            primaryFieldCode="full_name"
            valueMap={(client) => ({
              id: client.id, full_name: client.fullName, phone: client.phone, email: client.email,
              pet_names: client.petNames, primary_branch_id: client.branchName,
              last_visit_at: client.lastVisitAt, debt: client.debt, city: client.city,
              client_type: client.clientType, source: client.source, discount: client.discount,
              status: client.status, created_at: client.createdAt,
            })}
            renderValue={(fieldCode, value, client) => {
              if (fieldCode === "pet_names") {
                return <ClientPets pets={client.pets} fallback={client.petNames || "—"} />;
              }
              if (fieldCode === "client_type") {
                const typeLabels: Record<string, string> = {
                  permanent: "Постоянный",
                  temporary: "Временный",
                  vip: "VIP",
                  new: "Новый",
                };
                const label = typeLabels[String(value || "")] || String(value || "—");
                const isVip = value === "vip";
                return (
                  <span className={cn(
                    "inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium",
                    isVip ? "bg-amber-500/10 text-amber-700 border border-amber-500/20 dark:text-amber-400"
                          : "bg-muted text-muted-foreground"
                  )}>
                    {label}
                  </span>
                );
              }
              if (fieldCode === "debt" && typeof value === "number") {
                return (
                  <span className={cn(value > 0 && "font-medium text-destructive")}>
                    {value.toLocaleString("ru-RU")} ₽
                  </span>
                );
              }
              if (fieldCode === "status") {
                return client.status === "archived" ? (
                  <span className="text-muted-foreground">В архиве</span>
                ) : (
                  <span>Активен</span>
                );
              }
              return undefined;
            }}
            onOpenRecord={(client) => setSelectedClientId(client.id)}
            getRecordActions={(client) => [{
              id: "open",
              label: "Открыть карточку",
              onSelect: () => onOpenClient(client.id),
            }, ...(client.status === "archived"
              ? canRestoreClients ? [{
                id: "restore",
                label: "Восстановить",
                onSelect: () => void changeClientArchiveStatus(client, "active"),
              }] : []
              : canArchiveClients ? [{
                id: "archive",
                label: "Переместить в архив",
                destructive: true,
                onSelect: () => void prepareClientArchive(client),
              }] : [])]}
            onQuickCreateField={canManage ? () => setFieldsOpen(true) : undefined}
            legacyStorageKey="heew_clients_columns"
            legacyColumnMap={{ client: "full_name", phone: "phone", email: "email", pets: "pet_names", branch: "primary_branch_id", lastVisit: "last_visit_at", debt: "debt", city: "city", clientType: "client_type", source: "source", discount: "discount", status: "status", createdAt: "created_at" }}
          />
          <div className="flex items-center justify-between rounded-lg border bg-card px-3 py-2 text-xs text-muted-foreground sm:px-4">
            <span>Показано {items.length} из {total}</span>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - limit))}>Назад</Button>
              <Button size="sm" variant="outline" disabled={offset + limit >= total} onClick={() => setOffset(offset + limit)}>Далее</Button>
            </div>
          </div>
        </div>
        {selectedClient && <ClientQuickInspector
          client={selectedClient}
          canManage={canManage}
          canViewFinance={canViewFinance}
          onClose={() => setSelectedClientId(null)}
          onOpen={() => onOpenClient(selectedClient.id)}
          onEdit={() => void editSelectedClient()}
        />}
      </div>
      <div className="hidden overflow-hidden rounded-lg border border-border bg-card" aria-hidden="true">
        {selectedClient && (
          <div className="flex flex-wrap items-center gap-2 border-b bg-muted/20 px-3 py-2">
            <span className="mr-auto text-sm">
              <span className="font-medium">{selectedClient.fullName}</span>
              <span className="ml-2 text-muted-foreground">выбран</span>
            </span>
            <Button
              size="sm"
              variant="outline"
              onClick={() => onOpenClient(selectedClient.id)}
            >
              <Eye className="size-4" />
              Открыть
            </Button>
            {canManage && (
              <Button size="sm" variant="outline" onClick={editSelectedClient}>
                <SquarePen className="size-4" />
                Редактировать
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              disabled={!selectedClient.phone}
              onClick={() => {
                if (selectedClient.phone)
                  window.location.href = `tel:${selectedClient.phone}`;
              }}
            >
              <Phone className="size-4" />
              Позвонить
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!selectedClient.email}
              onClick={() => {
                if (selectedClient.email)
                  window.location.href = `mailto:${selectedClient.email}`;
              }}
            >
              <Mail className="size-4" />
              Написать
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="Снять выбор"
              title="Снять выбор"
              onClick={() => setSelectedClientId(null)}
            >
              <X className="size-4" />
            </Button>
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
              <tr>
                <th className="w-11 px-4 py-3">
                  <span className="sr-only">Выбор</span>
                </th>
                {visibleColumns.includes("client") && (
                  <th className="px-4 py-3">Клиент</th>
                )}
                {visibleColumns.includes("phone") && <th className="px-4 py-3">Телефон</th>}
                {visibleColumns.includes("email") && <th className="hidden px-4 py-3 sm:table-cell">Email</th>}
                {visibleColumns.includes("pets") && (
                  <th className="hidden px-4 py-3 md:table-cell">Питомцы</th>
                )}
                {visibleColumns.includes("branch") && (
                  <th className="hidden px-4 py-3 lg:table-cell">Филиал</th>
                )}
                {visibleColumns.includes("lastVisit") && (
                  <th className="hidden px-4 py-3 lg:table-cell">Последний визит</th>
                )}
                {canViewFinance && visibleColumns.includes("debt") && (
                  <th className="hidden px-4 py-3 text-right md:table-cell">Долг</th>
                )}
                {visibleColumns.includes("city") && <th className="px-4 py-3">Город</th>}
                {visibleColumns.includes("clientType") && <th className="px-4 py-3">Тип</th>}
                {visibleColumns.includes("source") && <th className="px-4 py-3">Источник</th>}
                {visibleColumns.includes("discount") && <th className="px-4 py-3 text-right">Скидка</th>}
                {visibleColumns.includes("status") && <th className="px-4 py-3">Статус</th>}
                {visibleColumns.includes("createdAt") && <th className="px-4 py-3">Создан</th>}
                {customFields.filter((field) => visibleColumns.includes(`custom:${field.id}`)).map((field) => <th key={field.id} className="px-4 py-3">{field.name}</th>)}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td
                    colSpan={visibleColumns.length + 1}
                    className="h-40 text-center text-muted-foreground"
                  >
                    Загрузка клиентов…
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td
                    colSpan={visibleColumns.length + 1}
                    className="h-40 text-center text-muted-foreground"
                  >
                    Клиенты не найдены
                  </td>
                </tr>
              ) : (
                items.map((client) => (
                  <tr
                    key={client.id}
                    className={cn(
                      "cursor-pointer border-b last:border-0 hover:bg-muted/40",
                      selectedClientId === client.id && "bg-muted/50",
                    )}
                    onClick={() => onOpenClient(client.id)}
                  >
                    <td
                      className="px-4 py-3"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <input
                        type="checkbox"
                        aria-label={`Выбрать ${client.fullName}`}
                        className="size-4 rounded border-input accent-zinc-900"
                        checked={selectedClientId === client.id}
                        onChange={(event) =>
                          setSelectedClientId(
                            event.target.checked ? client.id : null,
                          )
                        }
                      />
                    </td>
                    {visibleColumns.includes("client") && (
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <span className="flex size-8 items-center justify-center rounded-full bg-muted">
                            <UserRound className="size-4" />
                          </span>
                          <span>
                            <span className="font-medium">
                              {client.fullName}
                            </span>
                            <span className="mt-0.5 flex gap-1">
                              {client.vip ? (
                                <span className="text-[10px] font-medium text-primary">
                                  VIP
                                </span>
                              ) : null}
                              {client.inBlacklist ? (
                                <span className="text-[10px] font-medium text-destructive">
                                  Черный список
                                </span>
                              ) : null}
                            </span>
                          </span>
                        </div>
                      </td>
                    )}
                    {visibleColumns.includes("phone") && <td className="px-4 py-3 whitespace-nowrap">{client.phone || "—"}</td>}
                    {visibleColumns.includes("email") && <td className="hidden px-4 py-3 sm:table-cell">{client.email || "—"}</td>}
                    {visibleColumns.includes("pets") && (
                      <td className="hidden px-4 py-3 md:table-cell">{client.petNames || "—"}</td>
                    )}
                    {visibleColumns.includes("branch") && (
                      <td className="hidden px-4 py-3 lg:table-cell">{client.branchName || "—"}</td>
                    )}
                    {visibleColumns.includes("lastVisit") && (
                      <td className="hidden px-4 py-3 lg:table-cell">
                        {formatDate(client.lastVisitAt)}
                      </td>
                    )}
                    {canViewFinance && visibleColumns.includes("debt") && (
                      <td
                        className={cn(
                          "hidden px-4 py-3 text-right font-medium md:table-cell",
                          client.debt > 0 && "text-destructive",
                        )}
                      >
                        {formatMoney(client.debt)}
                      </td>
                    )}
                    {visibleColumns.includes("city") && <td className="px-4 py-3">{client.city || "—"}</td>}
                    {visibleColumns.includes("clientType") && <td className="px-4 py-3">{client.clientType === "temporary" ? "Временный" : "Постоянный"}</td>}
                    {visibleColumns.includes("source") && <td className="px-4 py-3">{client.source || "—"}</td>}
                    {visibleColumns.includes("discount") && <td className="px-4 py-3 text-right">{client.discount ? `${client.discount}%` : "—"}</td>}
                    {visibleColumns.includes("status") && <td className="px-4 py-3">{client.status === "archived" ? "Архив" : "Активен"}</td>}
                    {visibleColumns.includes("createdAt") && <td className="px-4 py-3 whitespace-nowrap">{formatDate(client.createdAt)}</td>}
                    {customFields.filter((field) => visibleColumns.includes(`custom:${field.id}`)).map((field) => {
                      const value = client.customValues?.[String(field.id)] || "";
                      return <td key={field.id} className="px-4 py-3">{field.fieldType === "boolean" ? (value === "1" ? "Да" : "Нет") : field.fieldType === "date" ? formatDate(value) : value || "—"}</td>;
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between border-t px-4 py-2 text-xs text-muted-foreground">
          <span>
            Показано {items.length} из {total}
          </span>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - limit))}
            >
              Назад
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={offset + limit >= total}
              onClick={() => setOffset(offset + limit)}
            >
              Далее
            </Button>
          </div>
        </div>
      </div>
      <Dialog open={columnsOpen} onOpenChange={setColumnsOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Настройка таблицы</DialogTitle>
            <DialogDescription>
              Выберите информацию, которую удобно видеть в списке клиентов.
              Настройка сохранится на этом устройстве.
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[60vh] space-y-4 overflow-y-auto pr-1">
            {(["Основные", "Дополнительные", "Поля клиники"] as const).map((group) => {
              const options = columnOptions.filter((column) => column.group === group);
              if (!options.length) return null;
              return <section key={group} className="space-y-2"><h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{group}</h3>{options.map((column) => (
                <div key={column.id} className="flex w-full items-center justify-between rounded-lg border p-3 text-left text-sm">
                  <span>{column.label}</span><Switch aria-label={`Показывать колонку ${column.label}`} checked={visibleColumns.includes(column.id)} onCheckedChange={() => toggleColumn(column.id)} />
                </div>
              ))}</section>;
            })}
          </div>
          <DialogFooter>
            <Button onClick={() => setColumnsOpen(false)}>Готово</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ClientFieldsDialog open={fieldsOpen} onOpenChange={setFieldsOpen} fields={customFields} onChanged={async () => { await loadCustomFields(); await loadClients(); }} />
      <ClientFormDialog
        open={clientDialogOpen}
        onOpenChange={setClientDialogOpen}
        branches={branches}
        customFields={customFields}
        initial={editingClient}
        onSaved={(client) => {
          loadClients();
          onOpenClient(client.id);
        }}
      />
      <ArchiveRecordDialog
        open={Boolean(archiveTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setArchiveTarget(null);
            setArchiveImpact(null);
          }
        }}
        title={`Переместить «${archiveTarget?.fullName || "клиента"}» в архив?`}
        description={`Будут архивированы клиент и ${archiveImpact?.activePets || 0} активных питомцев. ${archiveImpact?.futureAppointments || 0} будущих приёмов до начала будут отменены. Прошлые и завершённые приёмы, медкарты и документы сохранятся.`}
        loading={archiving}
        onConfirm={(reason) => archiveTarget ? changeClientArchiveStatus(archiveTarget, "archived", reason) : undefined}
      />
    </div>
  );
};

function ClientDetails({
  clientId,
  branches,
  customFields,
  onBack,
  onOpenPet,
  onNavigate,
}: {
  clientId: number;
  branches: Branch[];
  customFields: ClientCustomField[];
  onBack: () => void;
  onOpenPet: (id: number) => void;
  onNavigate: (path:string)=>void;
}) {
  const { user } = useAuth();
  const canManage = Boolean(user?.permissions.includes("clients.manage"));
  const canArchiveClients = Boolean(
    canManage &&
    user?.permissions.includes("pets.manage") &&
    user.permissions.includes("appointments.cancel"),
  );
  const canRestoreClients = Boolean(canManage && user?.permissions.includes("pets.manage"));
  const canManageDocuments = Boolean(
    user?.permissions.includes("documents.manage"),
  );
  const canViewInvoices = Boolean(
    user?.permissions.includes("billing.invoices.view"),
  );
  const canViewPayments = Boolean(
    user?.permissions.includes("billing.payments.view"),
  );
  const canViewManager = Boolean(
    user?.permissions.includes("clients.manager.view"),
  );
  const canManageManager = Boolean(
    user?.permissions.includes("clients.manager.manage"),
  );
  const [client, setClient] = useState<ClientRecord | null>(null);
  const [pets, setPets] = useState<PetRecord[]>([]);
  const [admissions, setAdmissions] = useState<Admission[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [medical, setMedical] = useState<MedicalRecord[]>([]);
  const [contacts, setContacts] = useState<ClientContact[]>([]);
  const [clientOptions, setClientOptions] = useState<ClientOption[]>([]);
  const [managerOptions, setManagerOptions] = useState<ClientManager[]>([]);
  const [managerSaving, setManagerSaving] = useState(false);
  const [tab, setTab] = useState("summary");
  const [loading, setLoading] = useState(true);
  const [clientDialogOpen, setClientDialogOpen] = useState(false);
  const [petDialogOpen, setPetDialogOpen] = useState(false);
  const [editingPet, setEditingPet] = useState<PetRecord | null>(null);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [archiveImpact, setArchiveImpact] = useState<ClientArchiveImpact | null>(null);
  const [archiving, setArchiving] = useState(false);
  const [documentsOpen, setDocumentsOpen] = useState(false);
  const { layout } = useEffectiveRecordLayout("client");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [
        detail,
        admissionsData,
        invoicesData,
        paymentsData,
        medicalData,
        contactsData,
        optionsData,
        managersData,
      ] = await Promise.all([
        api<{ client: ClientRecord; pets: PetRecord[] }>(
          `/api/clients/${clientId}`,
        ),
        api<{ items: Admission[] }>(`/api/clients/${clientId}/admissions`),
        canViewInvoices
          ? api<{ items: Invoice[] }>(`/api/clients/${clientId}/invoices`)
          : Promise.resolve({ items: [] }),
        canViewPayments
          ? api<{ items: Payment[] }>(`/api/clients/${clientId}/payments`)
          : Promise.resolve({ items: [] }),
        api<{ items: MedicalRecord[] }>(
          `/api/clients/${clientId}/medical-records`,
        ),
        api<{ items: ClientContact[] }>(`/api/clients/${clientId}/contacts`),
        api<{ items: ClientOption[] }>("/api/client-options"),
        canViewManager
          ? api<{ items: ClientManager[] }>("/api/client-managers")
          : Promise.resolve({ items: [] }),
      ]);
      setClient(detail.client);
      setPets(detail.pets);
      setAdmissions(admissionsData.items);
      setInvoices(invoicesData.items);
      setPayments(paymentsData.items);
      setMedical(medicalData.items);
      setContacts(contactsData.items);
      setClientOptions(optionsData.items);
      setManagerOptions(managersData.items);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Не удалось загрузить карточку клиента",
      );
    } finally {
      setLoading(false);
    }
  }, [canViewInvoices, canViewManager, canViewPayments, clientId]);

  const changeArchiveStatus = async (status: "active" | "archived", reason = "") => {
    if (!client) return;
    setArchiving(true);
    try {
      const result = await api<{ archivedPets?: number; cancelledAppointments?: number; restoredPets?: number }>(`/api/clients/${client.id}/${status === "archived" ? "archive" : "restore"}`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
      toast.success(status === "archived"
        ? `Клиент в архиве: питомцев ${result.archivedPets || 0}, будущих приёмов отменено ${result.cancelledAppointments || 0}`
        : `Клиент восстановлен, питомцев восстановлено: ${result.restoredPets || 0}`);
      setArchiveOpen(false);
      setArchiveImpact(null);
      if (status === "archived") onBack();
      else await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось изменить статус клиента");
    } finally {
      setArchiving(false);
    }
  };

  const prepareArchive = async () => {
    try {
      const impact = await api<ClientArchiveImpact>(`/api/clients/${clientId}/archive-impact`);
      setArchiveImpact(impact);
      setArchiveOpen(true);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось рассчитать последствия архивации");
    }
  };

  const changeManager = async (membershipId: string) => {
    if (!client || !membershipId) return;
    setManagerSaving(true);
    try {
      const result = await api<{ manager: ClientManager }>(
        `/api/clients/${client.id}/manager`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ membershipId: Number(membershipId) }),
        },
      );
      setClient((current) => current ? { ...current, manager: result.manager } : current);
      toast.success("Менеджер клиента изменён");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось изменить менеджера");
    } finally {
      setManagerSaving(false);
    }
  };

  useEffect(() => {
    load();
  }, [load]);
  if (loading || !client)
    return (
      <div className="flex h-64 items-center justify-center text-sm text-muted-foreground">
        Загрузка карточки…
      </div>
    );

  const tabs = [
    { id: "summary", label: layout?.tabs[0]?.label || "Обзор" },
    { id: "contacts", label: `История ${contacts.length}` },
    { id: "admissions", label: `Приёмы ${admissions.length}` },
    { id: "medical", label: `Медицина ${medical.length}` },
    ...((canViewInvoices || canViewPayments) ? [{ id: "finance", label: `Финансы ${invoices.length + payments.length}` }] : []),
  ];

  return (
    <>
      <RecordWorkspace
        backLabel="К списку клиентов"
        onBack={onBack}
        activeTab={tab}
        onTabChange={setTab}
        tabs={tabs}
        actions={<>
          <TaskCreateDialog context={{ clientId: client.id, clientName: client.fullName }} />
          {canManageDocuments && <Button variant="outline" onClick={() => setDocumentsOpen(true)}><Printer className="size-4" />Документы</Button>}
          {canManage && <Button variant="outline" onClick={() => setClientDialogOpen(true)}><Pencil className="size-4" />Редактировать</Button>}
          {((client.status === "archived" && canRestoreClients) || (client.status !== "archived" && canArchiveClients)) && <RecordActionsMenu actions={[client.status === "archived" ? {
            id: "restore", label: "Восстановить", onSelect: () => void changeArchiveStatus("active"),
          } : {
            id: "archive", label: "Переместить в архив", destructive: true, onSelect: () => void prepareArchive(),
          }]} />}
          {canManage && <Button onClick={() => { setEditingPet(null); setPetDialogOpen(true); }}><Plus className="size-4" />Добавить питомца</Button>}
        </>}
        sidebar={<div className="space-y-4">
          <div className="flex min-w-0 gap-3">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-white"><UserRound className="size-5" /></span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <h1 className="truncate text-xl font-semibold">{client.fullName}</h1>
                {client.vip ? <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">VIP</span> : null}
                {client.inBlacklist ? <span className="rounded bg-destructive/10 px-1.5 py-0.5 text-[10px] font-semibold text-destructive">Чёрный список</span> : null}
                {client.status === "archived" ? <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold">Архив</span> : null}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">Клиент №{client.id} · {client.branchName || "Филиал не выбран"}</p>
            </div>
          </div>

          <RecordContextSection title="Связь">
            <RecordFact label="Телефон" value={client.phone || "Не указан"} />
            <RecordFact label="Email" value={client.email || "Не указан"} />
            <RecordFact label="Предпочтение" value={{ phone: "Телефон", email: "Email", messenger: "Мессенджер", any: "Любой" }[client.preferredContact]} />
          </RecordContextSection>

          <ClientPortalAccessCard
            clientId={client.id}
            clientFullName={client.fullName}
            clientEmail={client.email}
            clientPhone={client.phone}
            canManage={canManage}
          />

          <RecordContextSection title={`Питомцы · ${pets.length}`} action={canManage ? <Button size="sm" variant="ghost" onClick={() => { setEditingPet(null); setPetDialogOpen(true); }}><Plus />Добавить</Button> : undefined}>
            <div className="space-y-2">
              {pets.map((pet) => <button key={pet.id} type="button" className="flex w-full items-center gap-2.5 rounded-lg border p-2.5 text-left transition hover:bg-muted/40" onClick={() => onOpenPet(pet.id)}>
                <AnimalTypeIcon type={pet.type} className="size-8" iconClassName="size-4.5" />
                <span className="min-w-0 flex-1"><b className="block truncate text-sm">{pet.alias}</b><span className="block truncate text-xs text-muted-foreground">{animalTypeLabel(pet.type)}{pet.breed ? ` · ${pet.breed}` : ""}</span></span>
                <span className="text-xs text-primary">Открыть</span>
              </button>)}
              {!pets.length && <p className="rounded-lg border border-dashed p-3 text-center text-xs text-muted-foreground">Питомцев пока нет</p>}
            </div>
          </RecordContextSection>

          <RecordContextSection title="Рабочий контекст">
            <RecordFact label="Последний визит" value={formatDate(client.lastVisitAt)} />
            <RecordFact label="Ближайший визит" value={formatDate(client.nextVisitAt)} />
            {canViewInvoices && <>
              <RecordFact label="Счета" value={formatMoney(client.invoicedAmount)} />
              <RecordFact label="Оплачено" value={formatMoney(client.paidAmount)} />
              <RecordFact label={client.balance < 0 ? "Долг" : client.balance > 0 ? "Аванс" : "Баланс"} value={formatMoney(Math.abs(client.balance))} tone={client.balance < 0 ? "warning" : "default"} />
            </>}
          </RecordContextSection>

          {canViewManager && <RecordContextSection title="Менеджер">
            <div className="mb-2 flex min-w-0 items-center gap-2.5">
              {client.manager?.avatarUrl ? <img src={client.manager.avatarUrl} alt="" className="size-8 rounded-full object-cover" /> : <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold">{(client.manager?.name || "—").split(/\s+/).map((part) => part[0]).join("").slice(0, 2)}</span>}
              <span className="min-w-0"><b className="block truncate text-sm">{client.manager?.name || "Не назначен"}</b>{client.manager && <span className="block text-xs text-muted-foreground">{client.manager.roleName}{client.manager.status === "deactivated" ? " · деактивирован" : ""}</span>}</span>
            </div>
            {canManageManager && <Select value={client.manager ? String(client.manager.id) : null} onValueChange={(value) => value && changeManager(value)} disabled={managerSaving || managerOptions.length === 0}>
              <SelectTrigger id="client-manager-select" className="w-full"><SelectValue>{managerSaving ? "Сохранение…" : client.manager?.name || "Выберите сотрудника"}</SelectValue></SelectTrigger>
              <SelectContent>{managerOptions.map((manager) => <SelectItem key={manager.id} value={String(manager.id)}>{manager.name} · {manager.roleName}</SelectItem>)}</SelectContent>
            </Select>}
          </RecordContextSection>}
        </div>}
      >
      {tab === "summary" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="Контактные данные">
            {client.phone ? (
              <Info label="Мобильный">
                <PhoneValue
                  phone={client.phone}
                  isPreferred={client.preferredContact === "phone"}
                  isMessenger={client.preferredContact === "messenger"}
                />
              </Info>
            ) : null}
            <Info label="Домашний" value={client.homePhone} />
            <Info label="Рабочий" value={client.workPhone} />
            {client.email ? (
              <Info label="Email">
                <EmailValue
                  email={client.email}
                  isPreferred={client.preferredContact === "email"}
                />
              </Info>
            ) : null}
            <Info label="Доп. email" value={client.secondaryEmail} />
            <Info label="Дата рождения" value={client.birthDate ? formatDate(client.birthDate) : ""} />
            <Info
              label="Канал связи"
              value={
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-medium">
                    {{
                      phone: "Телефонный звонок",
                      email: "Email (почта)",
                      messenger: "Мессенджер (WhatsApp / Telegram)",
                      any: "Любой удобный способ",
                    }[client.preferredContact] || "Любой"}
                  </span>
                  {client.preferredContactTime ? (
                    <span className="text-xs text-muted-foreground">
                      · Удобно: {client.preferredContactTime}
                    </span>
                  ) : null}
                </div>
              }
            />
            <Info label="Адрес" value={formatClientAddress(client)} />
            <Info label="Источник" value={client.source} />
            <Info
              label="Экстренный контакт"
              value={[
                client.emergencyContactName,
                client.emergencyContactRelation,
                client.emergencyContactPhone,
              ]
                .filter(Boolean)
                .join(" · ")}
            />
          </Panel>
          <Panel title="Документы и статус">
            <Info
              label="Тип клиента"
              value={
                client.clientType === "temporary" ? "Временный" : "Постоянный"
              }
            />
            <Info
              label="Паспорт"
              value={[client.passportSeries, client.passportNumber]
                .filter(Boolean)
                .join(" ")}
            />
            <Info label="Кем выдан" value={client.passportIssuedBy} />
            <Info
              label="Дата выдачи"
              value={
                client.passportIssuedAt
                  ? formatPickerDate(parseISO(client.passportIssuedAt))
                  : ""
              }
            />
            <Info label="Скидка" value={<span className="font-semibold">{client.discount || 0}%</span>} />
            <Info label="Номер журнала" value={client.journalNumber} />
            <Info label="Лабораторный №" value={client.labNumber} />
            <Info label="Карта лояльности" value={client.loyaltyCardNumber} />
            <Info label="Организация" value={[client.organizationName,client.organizationInn&&`ИНН ${client.organizationInn}`].filter(Boolean).join(" · ")} />
            <Info label="Согласия" value={[client.consentPersonalData&&"Персональные данные",client.consentMarketing&&"Сообщения"].filter(Boolean).join(", ")} />
            <Info label="Создан" value={formatDate(client.createdAt)} />
            <Info label="Заметка" value={client.note ? <span className="text-xs text-muted-foreground whitespace-pre-wrap">{client.note}</span> : null} />
          </Panel>
          {customFields.length > 0 && (
            <Panel title="Поля клиники">
              {customFields.map((field) => {
                const value = client.customValues?.[String(field.id)] || "";
                return <Info key={field.id} label={field.name} value={field.fieldType === "boolean" ? (value === "1" ? "Да" : "Нет") : field.fieldType === "date" && value ? formatDate(value) : value} />;
              })}
            </Panel>
          )}

          <div className="lg:col-span-2">
            <Panel
              title={`Питомцы клиента (${pets.length})`}
              action={
                canManage ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-8 gap-1 text-xs"
                    onClick={() => {
                      setEditingPet(null);
                      setPetDialogOpen(true);
                    }}
                  >
                    <Plus className="size-3.5" />
                    Добавить
                  </Button>
                ) : undefined
              }
            >
              {pets.length > 0 ? (
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {pets.map((pet) => (
                    <div
                      key={pet.id}
                      onClick={() => onOpenPet(pet.id)}
                      className="group flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition hover:border-primary/40 hover:bg-muted/30"
                    >
                      <AnimalTypeIcon type={pet.type} className="size-10 shrink-0" iconClassName="size-5" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-1">
                          <span className="truncate text-sm font-semibold text-foreground group-hover:text-primary transition-colors">
                            {pet.alias}
                          </span>
                          {pet.sex && (
                            <span className="shrink-0 text-xs text-muted-foreground">
                              {pet.sex === "male" ? "Самец" : pet.sex === "female" ? "Самка" : ""}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 truncate text-xs text-muted-foreground">
                          {animalTypeLabel(pet.type)}{pet.breed ? ` · ${pet.breed}` : ""}
                        </p>
                        <div className="mt-2 flex items-center justify-between text-xs">
                          <span className="text-muted-foreground">
                            {pet.birthday ? petAgeLabel(pet.birthday) : "Возраст не указан"}
                          </span>
                          <span className="font-medium text-primary text-[11px] group-hover:underline">
                            Карта питомца →
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
                  У клиента пока нет зарегистрированных питомцев
                </p>
              )}
            </Panel>
          </div>
        </div>
      )}
      {tab === "admissions" && (
        <Panel title="История приемов">
          <TimelineTable
            headers={["Дата", "Питомец", "Филиал", "Врач", "Статус", "Сумма"]}
            rows={admissions.map((item) => [
              formatDate(item.appointmentAt),
              item.petName,
              item.branchName,
              item.doctorName,
              domainLabel("appointmentStatus",item.status),
              formatMoney(item.amount),
            ])}
            onRowClick={admissions.map(item=>()=>onNavigate(`/appointments/${item.id}`))}
            empty="Приемов пока нет"
          />
        </Panel>
      )}
      {tab === "finance" && (
        <div className="space-y-4">
        {canViewInvoices && <Panel title="Счета">
          <TimelineTable
            headers={[
              "Дата",
              "Питомец",
              "Филиал",
              "Сумма",
              "Оплачено",
              "Статус",
            ]}
            rows={invoices.map((item) => [
              formatDate(item.invoiceDate),
              item.petName,
              item.branchName,
              formatMoney(item.amount),
              formatMoney(item.paidAmount),
              domainLabel("invoiceStatus",item.status),
            ])}
            onRowClick={invoices.map(()=>()=>onNavigate("/billing"))}
            empty="Счетов пока нет"
          />
        </Panel>}
        {canViewPayments && <Panel title="Оплаты">
          <TimelineTable
            headers={["Дата", "Счет", "Филиал", "Способ", "Сумма"]}
            rows={payments.map((item) => [
              formatDate(item.paymentDate),
              `№${item.invoiceId}`,
              item.branchName,
              domainLabel("paymentMethod",item.method),
              formatMoney(item.amount),
            ])}
            onRowClick={payments.map(()=>()=>onNavigate("/billing"))}
            empty="Оплат пока нет"
          />
        </Panel>}
        </div>
      )}
      {tab === "medical" && (
        <Panel title="Медицинская карта">
          <MedicalRecordsTable
            records={medical}
            onOpenRecord={(id) => onNavigate(`/medical-records/${id}`)}
          />
        </Panel>
      )}
      {tab === "contacts" && (
        <Panel title="Контакты с клиентом">
          <TimelineTable
            headers={[
              "Дата",
              "Тип",
              "Результат",
              "Питомец",
              "Ответственный",
              "Комментарий",
            ]}
            rows={contacts.map((item) => [
              formatDate(item.contactedAt),
              domainLabel("contactType",item.type),
              domainLabel("contactResult",item.result),
              item.petName,
              item.responsibleName,
              item.comment,
            ])}
            empty="История контактов пока пуста"
          />
        </Panel>
      )}
      </RecordWorkspace>
      <ClientFormDialog
        open={clientDialogOpen}
        onOpenChange={setClientDialogOpen}
        branches={branches}
        customFields={customFields}
        initial={client}
        onSaved={(updated) => setClient(updated)}
      />
      <PetFormDialog
        open={petDialogOpen}
        onOpenChange={setPetDialogOpen}
        clientId={client.id}
        clientOptions={clientOptions}
        initial={editingPet}
        onSaved={load}
      />
      <ClientDocumentsDialog
        open={documentsOpen}
        onOpenChange={setDocumentsOpen}
        clientId={client.id}
        pets={pets}
      />
      <ArchiveRecordDialog
        open={archiveOpen}
        onOpenChange={(open) => {
          setArchiveOpen(open);
          if (!open) setArchiveImpact(null);
        }}
        title={`Переместить «${client.fullName}» в архив?`}
        description={`Будут архивированы клиент и ${archiveImpact?.activePets || 0} активных питомцев. ${archiveImpact?.futureAppointments || 0} будущих приёмов до начала будут отменены. Прошлые и завершённые приёмы, медкарты и документы сохранятся.`}
        loading={archiving}
        onConfirm={(reason) => changeArchiveStatus("archived", reason)}
      />
    </>
  );
}

function Panel({
  title,
  action,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-lg border border-border bg-card">
      <header className="flex h-11 items-center justify-between border-b px-4">
        <h2 className="text-sm font-semibold">{title}</h2>
        {action}
      </header>
      <div className="p-4">{children}</div>
    </section>
  );
}
function Info({
  label,
  value,
  children,
}: {
  label: string;
  value?: React.ReactNode;
  children?: React.ReactNode;
}) {
  const content = value ?? children;
  if (content === null || content === undefined || content === "") return null;
  return (
    <div className="grid grid-cols-[160px_1fr] sm:grid-cols-[180px_1fr] gap-3 border-b py-2 text-sm last:border-0 items-baseline">
      <span className="text-muted-foreground shrink-0">{label}</span>
      <div className="min-w-0 text-foreground">{content}</div>
    </div>
  );
}

function PhoneValue({
  phone,
  isPreferred,
  isMessenger,
}: {
  phone: string;
  isPreferred: boolean;
  isMessenger: boolean;
}) {
  const [copied, setCopied] = useState(false);

  const copyNumber = (e: React.MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard.writeText(phone);
    setCopied(true);
    toast.success("Номер телефона скопирован");
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <a
        href={`tel:${phone.replace(/[^\d+]/g, "")}`}
        className="font-medium hover:text-primary hover:underline transition-colors"
        title="Позвонить"
      >
        {phone}
      </a>
      <button
        type="button"
        onClick={copyNumber}
        className="text-muted-foreground hover:text-foreground p-0.5 rounded transition-colors"
        title="Скопировать номер"
      >
        {copied ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />}
      </button>
      {isPreferred && (
        <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
          Основной канал
        </span>
      )}
      {isMessenger && (
        <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
          WhatsApp / СМС
        </span>
      )}
    </div>
  );
}

function EmailValue({
  email,
  isPreferred,
}: {
  email: string;
  isPreferred: boolean;
}) {
  const [copied, setCopied] = useState(false);

  const copyEmail = (e: React.MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard.writeText(email);
    setCopied(true);
    toast.success("Email скопирован");
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <a
        href={`mailto:${email}`}
        className="hover:text-primary hover:underline transition-colors"
        title="Написать письмо"
      >
        {email}
      </a>
      <button
        type="button"
        onClick={copyEmail}
        className="text-muted-foreground hover:text-foreground p-0.5 rounded transition-colors"
        title="Скопировать email"
      >
        {copied ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />}
      </button>
      {isPreferred && (
        <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
          Основной канал
        </span>
      )}
    </div>
  );
}

interface ParsedDiagnosis {
  primary: string;
  comorbidities: string[];
  differentials: string[];
}

function parseClinicalDiagnosis(raw: string): ParsedDiagnosis {
  const clean = clinicalPreview(raw);
  if (!clean) {
    return { primary: "", comorbidities: [], differentials: [] };
  }

  const sectionPattern = /(основной(?:\s+диагноз)?|сопутствующ(?:ий|ие)(?:\s*\d+)?|дифференциальн(?:ый|ые)(?:\s*\d+)?)\s*:\s*/gi;
  const matches: Array<{ name: string; index: number; matchLength: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = sectionPattern.exec(clean)) !== null) {
    matches.push({ name: m[1], index: m.index, matchLength: m[0].length });
  }

  if (matches.length > 0) {
    let primary = "";
    const comorbidities: string[] = [];
    const differentials: string[] = [];

    for (let i = 0; i < matches.length; i++) {
      const current = matches[i];
      const start = current.index + current.matchLength;
      const end = i + 1 < matches.length ? matches[i + 1].index : clean.length;
      const text = clean.slice(start, end).trim().replace(/[.;,]\s*$/, "");
      if (!text) continue;

      const lower = current.name.toLowerCase();
      if (lower.includes("основн")) {
        primary = text;
      } else if (lower.includes("сопутств")) {
        comorbidities.push(text);
      } else if (lower.includes("дифференц")) {
        differentials.push(text);
      }
    }

    if (primary || comorbidities.length > 0 || differentials.length > 0) {
      return { primary: primary || clean, comorbidities, differentials };
    }
  }

  const lines = clean.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length > 1) {
    return {
      primary: lines[0],
      comorbidities: lines.slice(1),
      differentials: [],
    };
  }

  return {
    primary: clean,
    comorbidities: [],
    differentials: [],
  };
}

function ClinicalDateCell({ dateStr }: { dateStr: string }) {
  if (!dateStr) return <span className="text-muted-foreground">—</span>;
  const parsed = parseRecordDate(dateStr) || parseDate(dateStr);
  const dateText = formatDate(dateStr);
  const timeText = parsed
    ? new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit" }).format(parsed)
    : "";

  return (
    <div className="whitespace-nowrap">
      <span className="block font-medium text-foreground text-xs leading-tight">{dateText}</span>
      {timeText && timeText !== "00:00" ? (
        <span className="block text-[11px] text-muted-foreground mt-0.5">{timeText}</span>
      ) : null}
    </div>
  );
}

function ComplaintCell({ rawComplaint }: { rawComplaint: string }) {
  const [expanded, setExpanded] = useState(false);
  const text = clinicalPreview(rawComplaint);

  if (!text) return <span className="text-muted-foreground">—</span>;

  const isLong = text.length > 110;

  return (
    <div className="text-xs text-muted-foreground leading-relaxed max-w-[340px]">
      <p className={cn(isLong && !expanded && "line-clamp-2")}>{text}</p>
      {isLong && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setExpanded(!expanded);
          }}
          className="mt-1 inline-flex items-center gap-0.5 text-[11px] font-medium text-primary hover:underline focus:outline-none"
        >
          {expanded ? (
            <>
              Свернуть жалобы <ChevronUp className="size-3" />
            </>
          ) : (
            <>
              Развернуть <ChevronDown className="size-3" />
            </>
          )}
        </button>
      )}
    </div>
  );
}

function DiagnosisCell({ rawDiagnosis }: { rawDiagnosis: string }) {
  const [expanded, setExpanded] = useState(false);
  const parsed = useMemo(() => parseClinicalDiagnosis(rawDiagnosis), [rawDiagnosis]);

  if (!parsed.primary && !parsed.comorbidities.length && !parsed.differentials.length) {
    return <span className="text-muted-foreground">—</span>;
  }

  const isLongPrimary = parsed.primary.length > 140;

  return (
    <div className="space-y-1.5 py-0.5 max-w-md">
      <div>
        <span
          className={cn(
            "block font-semibold text-foreground text-sm leading-snug",
            isLongPrimary && !expanded && "line-clamp-2",
          )}
        >
          {parsed.primary}
        </span>
        {isLongPrimary && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setExpanded(!expanded);
            }}
            className="mt-0.5 inline-flex items-center gap-0.5 text-[11px] font-medium text-primary hover:underline focus:outline-none"
          >
            {expanded ? "Свернуть" : "Развернуть полностью"}
          </button>
        )}
      </div>

      {parsed.comorbidities.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {parsed.comorbidities.slice(0, expanded ? undefined : 2).map((item, idx) => (
            <span
              key={idx}
              className="inline-flex items-center gap-1 rounded border border-border/80 bg-muted/60 px-1.5 py-0.5 text-[11px] text-muted-foreground leading-tight"
              title={item}
            >
              <span className="font-semibold text-foreground/80">Соп.:</span>
              <span className="max-w-[280px] truncate">{item}</span>
            </span>
          ))}
          {parsed.comorbidities.length > 2 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setExpanded(!expanded);
              }}
              className="text-[11px] font-medium text-primary hover:underline"
            >
              {expanded ? "Свернуть" : `+${parsed.comorbidities.length - 2} еще`}
            </button>
          )}
        </div>
      )}

      {parsed.differentials.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {parsed.differentials.map((item, idx) => (
            <span
              key={idx}
              className="inline-flex items-center gap-1 rounded border border-dashed border-amber-500/40 bg-amber-500/5 px-1.5 py-0.5 text-[11px] text-muted-foreground leading-tight"
            >
              <span className="font-semibold text-amber-700 dark:text-amber-400">Дифф.:</span>
              <span className="max-w-[280px] truncate">{item}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function MedicalStatusBadge({ status }: { status: string }) {
  const label = domainLabel("medicalStatus", status);
  if (status === "completed") {
    return (
      <span className="inline-flex items-center rounded bg-emerald-500/10 px-2 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 border border-emerald-500/20 whitespace-nowrap">
        {label}
      </span>
    );
  }
  if (status === "draft") {
    return (
      <span className="inline-flex items-center rounded bg-amber-500/10 px-2 py-0.5 text-xs font-semibold text-amber-700 dark:text-amber-400 border border-amber-500/20 whitespace-nowrap">
        {label}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground border border-border whitespace-nowrap">
      {label}
    </span>
  );
}

function MedicalRecordsTable({
  records,
  onOpenRecord,
}: {
  records: MedicalRecord[];
  onOpenRecord: (id: number) => void;
}) {
  if (!records.length) return <Empty text="Медицинских записей пока нет" />;

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left text-xs text-muted-foreground">
            <th className="pb-2.5 pr-4 font-medium w-32 min-w-[120px] whitespace-nowrap">Дата</th>
            <th className="pb-2.5 pr-4 font-medium w-28 min-w-[100px]">Питомец</th>
            <th className="pb-2.5 pr-4 font-medium min-w-[200px] max-w-sm">Жалобы</th>
            <th className="pb-2.5 pr-4 font-medium min-w-[280px]">Диагноз</th>
            <th className="pb-2.5 pr-4 font-medium w-36 min-w-[120px]">Врач</th>
            <th className="pb-2.5 pr-4 font-medium w-28 min-w-[100px] text-right">Статус</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border/60">
          {records.map((item) => (
            <tr
              key={item.id}
              onClick={() => onOpenRecord(item.id)}
              className="cursor-pointer hover:bg-muted/40 transition-colors group"
            >
              <td className="py-3.5 pr-4 align-top">
                <ClinicalDateCell dateStr={item.created_at} />
              </td>
              <td className="py-3.5 pr-4 align-top">
                <span className="font-semibold text-foreground group-hover:text-primary transition-colors">
                  {item.petName}
                </span>
              </td>
              <td className="py-3.5 pr-4 align-top">
                <ComplaintCell rawComplaint={item.complaint} />
              </td>
              <td className="py-3.5 pr-4 align-top">
                <DiagnosisCell rawDiagnosis={item.diagnosis} />
              </td>
              <td className="py-3.5 pr-4 align-top text-xs text-muted-foreground">
                {item.doctor_name || "—"}
              </td>
              <td className="py-3.5 pr-4 align-top text-right">
                <MedicalStatusBadge status={item.status} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function Empty({ text }: { text: string }) {
  return (
    <div className="flex min-h-28 flex-col items-center justify-center rounded-lg border border-dashed text-sm text-muted-foreground">
      <Users className="mb-2 size-5" />
      {text}
    </div>
  );
}
function TimelineTable({
  headers,
  rows,
  empty,
  onRowClick,
}: {
  headers: string[];
  rows: string[][];
  empty: string;
  onRowClick?:Array<()=>void>;
}) {
  if (!rows.length) return <Empty text={empty} />;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left text-xs text-muted-foreground">
            {headers.map((header) => (
              <th key={header} className="pb-2 pr-4 font-medium">
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index} onClick={onRowClick?.[index]} className={cn("border-b last:border-0",onRowClick?.[index]&&"cursor-pointer hover:bg-muted/40")}>
              {row.map((cell, cellIndex) => (
                <td key={cellIndex} className="py-3 pr-4">
                  {cell || "—"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
