import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { format, parseISO } from "date-fns";
import { ru } from "date-fns/locale";
import type { DateRange } from "react-day-picker";
import { toast } from "sonner";
import {
  ArrowLeft,
  CalendarDays,
  CalendarPlus,
  ChevronDown,
  ChevronRight,
  Copy,
  CreditCard,
  Download,
  Eye,
  MessageSquare,
  Pencil,
  Phone,
  Printer,
  Plus,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Stethoscope,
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
import { TaskCreateDialog } from "@/components/tasks/task-create-dialog";
import { RecordContextSection, RecordFact } from "@/components/ui/record-workspace";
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
  vipOnly: boolean;
  hasDebtOnly: boolean;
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

interface ClientsSummary {
  activeCount: number;
  vipCount: number;
  recentCount: number;
  debtorCount: number;
  debtTotal: number;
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
  vipOnly: false,
  hasDebtOnly: false,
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

const ruPluralRules = new Intl.PluralRules("ru-RU");
function pluralRu(count: number, one: string, few: string, many: string) {
  const form = ruPluralRules.select(Math.abs(count));
  if (form === "one") return `${new Intl.NumberFormat("ru-RU").format(count)} ${one}`;
  if (form === "few") return `${new Intl.NumberFormat("ru-RU").format(count)} ${few}`;
  return `${new Intl.NumberFormat("ru-RU").format(count)} ${many}`;
}

const CLIENT_SOURCE_LABELS: Record<string, string> = {
  referral: "Рекомендация",
  site: "Сайт",
  website: "Сайт",
  search: "Поиск",
  social: "Соцсети",
  ads: "Реклама",
  walk_in: "Обратился лично",
  phone: "Звонок",
  vk: "ВКонтакте",
  telegram: "Telegram",
  instagram: "Instagram",
};
const formatClientSource = (value: string | null | undefined) => {
  const trimmed = String(value || "").trim();
  if (!trimmed) return "";
  return CLIENT_SOURCE_LABELS[trimmed.toLowerCase()] || trimmed;
};

const formatMoney = (value: number) =>
  `${new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 }).format(Math.round(Number(value) || 0))} ₽`;
const formatDate = (value: string | null | undefined) =>
  value ? formatClinicDate(value) : "—";
const formatDateTime = (value: string | null | undefined) => {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return formatClinicDate(value);
  return parsed.toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};
const parseDate = (value: string) => (value ? parseISO(value) : undefined);
const formatPickerDate = (value: Date) => format(value, "dd.MM.yyyy");
const formatApiDate = (value: Date) => format(value, "yyyy-MM-dd");
const clinicalPreview = (value: string) =>
  String(value || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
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
    : "Выберите даты";

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="outline"
            className="w-full justify-start overflow-hidden font-normal"
          />
        }
      >
        <CalendarDays className="size-4 shrink-0 text-muted-foreground" />
        <span className={cn("truncate", !selected?.from && "text-muted-foreground")}>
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
      toast.success("Документ сформирован и сохранён в истории клиента");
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
            Выберите утверждённый шаблон для печати. Сформированный документ
            автоматически сохранится в истории клиента.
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
  const [addFirstPet, setAddFirstPet] = useState(false);
  const [firstPet, setFirstPet] = useState<{
    alias: string;
    type: string;
    breed: string;
    sex: "male" | "female" | "unknown";
  }>({ alias: "", type: "Собака", breed: "", sex: "unknown" });
  const [showExtended, setShowExtended] = useState(false);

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
    setAddFirstPet(false);
    setFirstPet({ alias: "", type: "Собака", breed: "", sex: "unknown" });
    setShowExtended(false);
  }, [initial, open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onOpenChange(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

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
      let petCreated = false;
      if (!initial && addFirstPet && firstPet.alias.trim()) {
        try {
          await api(`/api/clients/${payload.client.id}/pets`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              alias: firstPet.alias.trim(),
              type: firstPet.type || "Собака",
              breed: firstPet.breed.trim(),
              sex: firstPet.sex,
            }),
          });
          petCreated = true;
        } catch (petError) {
          toast.error(
            petError instanceof Error
              ? `Клиент создан, но питомец не добавлен: ${petError.message}`
              : "Клиент создан, но не удалось добавить питомца",
          );
        }
      }
      toast.success(
        initial
          ? "Карточка клиента обновлена"
          : petCreated
            ? "Клиент и питомец добавлены"
            : "Клиент добавлен",
      );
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

  if (!open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#111318]/30"
      role="dialog"
      aria-modal="true"
      aria-labelledby="client-form-drawer-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) onOpenChange(false);
      }}
    >
      <form
        onSubmit={save}
        className="flex h-dvh max-h-dvh w-full max-w-[520px] flex-col border-l border-[#E4E7EC] bg-white"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-[#EEF0F3] px-6 py-4">
          <div className="min-w-0">
            <h2
              id="client-form-drawer-title"
              className="text-[17px] font-semibold tracking-[-0.02em] text-[#111318]"
              style={{ fontFamily: "var(--font-heading)" }}
            >
              {initial ? "Редактировать клиента" : "Новый клиент"}
            </h2>
            <p className="mt-0.5 text-xs text-[#525866]">
              Укажите ФИО и телефон или email. Остальные реквизиты можно заполнить позже.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label="Закрыть панель"
            className="grid size-8 shrink-0 place-items-center rounded-lg text-[#525866] transition-colors hover:bg-[#F2F4F7] hover:text-[#111318]"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
          <div className="grid gap-3.5 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Field label="ФИО владельца *">
                <Input
                  value={form.fullName}
                  onChange={(e) => update("fullName", e.target.value)}
                  placeholder="Иванова Мария Сергеевна"
                  required
                />
              </Field>
            </div>
            <Field label="Телефон">
              <Input
                value={form.phone}
                onChange={(e) => update("phone", e.target.value)}
                placeholder="+7 (999) 000-00-00"
              />
            </Field>
            <Field label="Email">
              <Input
                type="email"
                value={form.email}
                onChange={(e) => update("email", e.target.value)}
                placeholder="name@example.ru"
              />
            </Field>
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
            <Field label="Источник обращения">
              <Input
                value={form.source}
                onChange={(e) => update("source", e.target.value)}
                placeholder="Рекомендация, поиск, соцсети…"
              />
            </Field>
            <div className="sm:col-span-2 flex flex-wrap gap-5 pt-1">
              <label className="flex cursor-pointer items-center gap-2 text-[13px] text-[#111318]">
                <Switch
                  checked={form.vip}
                  onCheckedChange={(checked) => update("vip", checked)}
                />
                VIP-клиент
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-[13px] text-[#111318]">
                <Switch
                  checked={form.inBlacklist}
                  onCheckedChange={(checked) => update("inBlacklist", checked)}
                />
                Чёрный список
              </label>
            </div>
          </div>

          {!initial && (
            <div className="border-t border-[#EEF0F3] pt-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-[13px] font-semibold text-[#111318]">
                    Первый питомец
                  </h3>
                  <p className="text-xs text-[#525866]">
                    Можно добавить сразу вместе с владельцем
                  </p>
                </div>
                <Switch
                  checked={addFirstPet}
                  onCheckedChange={setAddFirstPet}
                  aria-label="Добавить первого питомца"
                />
              </div>
              {addFirstPet && (
                <div className="mt-3.5 grid gap-3.5 sm:grid-cols-2">
                  <Field label="Кличка *">
                    <Input
                      value={firstPet.alias}
                      onChange={(e) =>
                        setFirstPet((prev) => ({ ...prev, alias: e.target.value }))
                      }
                      placeholder="Барсик"
                      required={addFirstPet}
                    />
                  </Field>
                  <Field label="Вид">
                    <Select
                      value={normalizeAnimalType(firstPet.type)}
                      onValueChange={(value) =>
                        setFirstPet((prev) => ({
                          ...prev,
                          type:
                            animalTypeOptions.find((o) => o.value === value)
                              ?.label || "Другое",
                        }))
                      }
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue>{animalTypeLabel(firstPet.type)}</SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {animalTypeOptions.map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field label="Порода">
                    <Input
                      value={firstPet.breed}
                      onChange={(e) =>
                        setFirstPet((prev) => ({ ...prev, breed: e.target.value }))
                      }
                      placeholder="Британская, корги…"
                    />
                  </Field>
                  <Field label="Пол">
                    <Select
                      value={firstPet.sex}
                      onValueChange={(value) =>
                        setFirstPet((prev) => ({
                          ...prev,
                          sex: value as "male" | "female" | "unknown",
                        }))
                      }
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue>
                          {{ unknown: "Не указан", male: "Самец", female: "Самка" }[firstPet.sex]}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="unknown">Не указан</SelectItem>
                        <SelectItem value="male">Самец</SelectItem>
                        <SelectItem value="female">Самка</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                </div>
              )}
            </div>
          )}

          <div className="border-t border-[#EEF0F3] pt-4">
            <button
              type="button"
              onClick={() => setShowExtended((prev) => !prev)}
              className="flex w-full items-center justify-between py-1 text-left text-[13px] font-semibold text-[#111318] transition-colors hover:text-[#0F766E]"
            >
              <span>Подробные реквизиты, адрес и паспорт</span>
              {showExtended ? (
                <ChevronDown className="size-4 text-[#525866]" />
              ) : (
                <ChevronRight className="size-4 text-[#525866]" />
              )}
            </button>

            {showExtended && (
              <div className="mt-4 grid gap-3.5 sm:grid-cols-2">
                <Field label="Фамилия"><Input value={form.lastName} onChange={(e) => update("lastName", e.target.value)} /></Field>
                <Field label="Имя"><Input value={form.firstName} onChange={(e) => update("firstName", e.target.value)} /></Field>
                <Field label="Отчество"><Input value={form.middleName} onChange={(e) => update("middleName", e.target.value)} /></Field>
                <Field label="Дата рождения"><DatePicker value={form.birthDate} onChange={(value) => update("birthDate", value)} /></Field>
                <Field label="Пол"><Select value={form.gender} onValueChange={(value) => value && update("gender", value as ClientFormState["gender"])}><SelectTrigger className="w-full"><SelectValue>{{unknown:"Не указан",male:"Мужской",female:"Женский"}[form.gender]}</SelectValue></SelectTrigger><SelectContent><SelectItem value="unknown">Не указан</SelectItem><SelectItem value="male">Мужской</SelectItem><SelectItem value="female">Женский</SelectItem></SelectContent></Select></Field>
                <Field label="Тип клиента">
                  <Select
                    value={form.clientType}
                    onValueChange={(value) =>
                      update("clientType", value as ClientFormState["clientType"])
                    }
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue>
                        {form.clientType === "temporary" ? "Временный" : "Постоянный"}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="permanent">Постоянный</SelectItem>
                      <SelectItem value="temporary">Временный</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Домашний телефон"><Input value={form.homePhone} onChange={(e) => update("homePhone", e.target.value)} /></Field>
                <Field label="Рабочий телефон"><Input value={form.workPhone} onChange={(e) => update("workPhone", e.target.value)} /></Field>
                <Field label="Дополнительный email"><Input type="email" value={form.secondaryEmail} onChange={(e) => update("secondaryEmail", e.target.value)} /></Field>
                <Field label="Предпочтительный канал"><Select value={form.preferredContact} onValueChange={(value) => value && update("preferredContact", value as ClientFormState["preferredContact"])}><SelectTrigger className="w-full"><SelectValue>{{phone:"Телефон",email:"Email",messenger:"Мессенджер",any:"Любой"}[form.preferredContact]}</SelectValue></SelectTrigger><SelectContent><SelectItem value="phone">Телефон</SelectItem><SelectItem value="email">Email</SelectItem><SelectItem value="messenger">Мессенджер</SelectItem><SelectItem value="any">Любой</SelectItem></SelectContent></Select></Field>
                <Field label="Удобное время связи"><Input value={form.preferredContactTime} onChange={(e) => update("preferredContactTime", e.target.value)} placeholder="Например, после 18:00" /></Field>
                <Field label="Скидка, %">
                  <Input
                    type="number"
                    min="0"
                    max="100"
                    value={form.discount}
                    onChange={(e) => update("discount", e.target.value)}
                  />
                </Field>
                <Field label="Город"><Input value={form.city} onChange={(e) => update("city", e.target.value)} /></Field>
                <Field label="Адрес"><Input value={form.address} onChange={(e) => update("address", e.target.value)} /></Field>
                <Field label="Индекс"><Input value={form.zip} onChange={(e) => update("zip", e.target.value)} /></Field>
                <Field label="Квартира"><Input value={form.apartment} onChange={(e) => update("apartment", e.target.value)} /></Field>
                <Field label="Корпус / строение"><Input value={form.building} onChange={(e) => update("building", e.target.value)} /></Field>
                <Field label="Подъезд / этаж"><Input value={form.entrance} onChange={(e) => update("entrance", e.target.value)} /></Field>
                <Field label="Серия паспорта"><Input value={form.passportSeries} onChange={(e) => update("passportSeries", e.target.value)} /></Field>
                <Field label="Номер паспорта"><Input value={form.passportNumber} onChange={(e) => update("passportNumber", e.target.value)} /></Field>
                <div className="sm:col-span-2">
                  <Field label="Кем выдан"><Input value={form.passportIssuedBy} onChange={(e) => update("passportIssuedBy", e.target.value)} /></Field>
                </div>
                <Field label="Дата выдачи"><DatePicker value={form.passportIssuedAt} onChange={(value) => update("passportIssuedAt", value)} /></Field>
                <Field label="Карта лояльности"><Input value={form.loyaltyCardNumber} onChange={(e) => update("loyaltyCardNumber", e.target.value)} /></Field>
                <Field label="Экстренный контакт"><Input value={form.emergencyContactName} onChange={(e) => update("emergencyContactName", e.target.value)} /></Field>
                <Field label="Телефон экстренного контакта"><Input value={form.emergencyContactPhone} onChange={(e) => update("emergencyContactPhone", e.target.value)} /></Field>
                <Field label="Организация"><Input value={form.organizationName} onChange={(e) => update("organizationName", e.target.value)} /></Field>
                <Field label="ИНН организации"><Input value={form.organizationInn} onChange={(e) => update("organizationInn", e.target.value)} /></Field>
                <div className="sm:col-span-2">
                  <Field label="Заметка">
                    <Textarea value={form.note} onChange={(e) => update("note", e.target.value)} />
                  </Field>
                </div>
                <div className="sm:col-span-2 space-y-2.5 pt-1">
                  <label className="flex items-center gap-2 text-[13px] text-[#111318]">
                    <Switch checked={form.unsubscribe} onCheckedChange={(checked) => update("unsubscribe", checked)} />
                    Не получать рассылку
                  </label>
                  <label className="flex items-center gap-2 text-[13px] text-[#111318]">
                    <Switch checked={form.consentPersonalData} onCheckedChange={(checked) => update("consentPersonalData", checked)} />
                    Согласие на обработку персональных данных
                  </label>
                  <label className="flex items-center gap-2 text-[13px] text-[#111318]">
                    <Switch checked={form.consentMarketing} onCheckedChange={(checked) => update("consentMarketing", checked)} />
                    Согласие на информационные сообщения
                  </label>
                </div>
              </div>
            )}
          </div>

          {customFields.length > 0 && (
            <div className="border-t border-[#EEF0F3] pt-4">
              <h3 className="text-[13px] font-semibold text-[#111318]">Поля клиники</h3>
              <div className="mt-3 grid gap-3.5 sm:grid-cols-2">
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
                        <div className="flex h-9 items-center justify-between rounded-md border px-3">
                          <span className="text-sm text-[#525866]">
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
              </div>
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[#EEF0F3] bg-[#FAFBFB] px-6 py-3.5">
          <Button
            type="button"
            variant="outline"
            className="h-[34px] border-[#E4E7EC] bg-white text-[#111318]"
            onClick={() => onOpenChange(false)}
          >
            Отмена
          </Button>
          <Button
            type="submit"
            disabled={saving}
            className="h-[34px] bg-[#111318] text-white hover:bg-[#232732]"
          >
            {saving ? "Сохраняем…" : initial ? "Сохранить" : "Создать клиента"}
          </Button>
        </div>
      </form>
    </div>,
    document.body,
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
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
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
  onBookAppointment,
  onOpenPet,
}: {
  client: ClientListItem;
  canManage: boolean;
  canViewFinance: boolean;
  onClose: () => void;
  onOpen: () => void;
  onEdit: () => void;
  onBookAppointment: () => void;
  onOpenPet: (id: number) => void;
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const initials = client.fullName
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#111318]/25"
      role="dialog"
      aria-modal="true"
      aria-label={`Краткая карточка ${client.fullName}`}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <aside className="flex h-dvh max-h-dvh w-full max-w-[420px] flex-col border-l border-[#E4E7EC] bg-white">
        <div className="flex shrink-0 items-start gap-3 border-b border-[#EEF0F3] px-6 py-4">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[#111318] text-xs font-semibold text-white">
            {initials || "К"}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <h2
                className="truncate text-[17px] font-semibold tracking-[-0.02em] text-[#111318]"
                style={{ fontFamily: "var(--font-heading)" }}
              >
                {client.fullName}
              </h2>
              {client.vip ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#E6F4F2] px-2 py-0.5 text-[11px] font-medium text-[#0F766E]">
                  VIP
                </span>
              ) : null}
              {client.inBlacklist ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#FEF3F2] px-2 py-0.5 text-[11px] font-medium text-[#B42318]">
                  Чёрный список
                </span>
              ) : null}
              {client.status === "archived" && (
                <span className="rounded-full bg-[#F2F4F7] px-2 py-0.5 text-[11px] font-medium text-[#525866]">
                  Архив
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-[#868C98] tabular-nums">
              Клиент №{client.id}
              {client.branchName ? ` · ${client.branchName}` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть краткую карточку"
            className="grid size-8 shrink-0 place-items-center rounded-lg text-[#525866] transition-colors hover:bg-[#F2F4F7] hover:text-[#111318]"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              onClick={onBookAppointment}
              className="col-span-2 h-[36px] bg-[#111318] text-[13px] font-medium text-white hover:bg-[#232732]"
            >
              <CalendarPlus className="size-4" />
              Записать на приём
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={onOpen}
              className="h-[34px] border-[#E4E7EC] bg-white text-[13px] text-[#111318]"
            >
              <Eye className="size-4" />
              Открыть карту
            </Button>
            {canManage ? (
              <Button
                type="button"
                variant="outline"
                onClick={onEdit}
                className="h-[34px] border-[#E4E7EC] bg-white text-[13px] text-[#111318]"
              >
                <Pencil className="size-4" />
                Изменить
              </Button>
            ) : (
              <TaskCreateDialog
                context={{ clientId: client.id, clientName: client.fullName }}
                label="Новая задача"
              />
            )}
          </div>

          <div className="border-t border-[#EEF0F3] pt-3">
            <InspectorRow
              label="Телефон"
              value={
                client.phone ? (
                  <span className="inline-flex items-center justify-end gap-1.5 tabular-nums">
                    <a
                      href={`tel:${client.phone}`}
                      className="text-[#0F766E] hover:underline"
                    >
                      {client.phone}
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(client.phone);
                        toast.success("Телефон скопирован");
                      }}
                      aria-label="Скопировать телефон"
                      className="text-[#868C98] hover:text-[#111318]"
                    >
                      <Copy className="size-3.5" />
                    </button>
                  </span>
                ) : (
                  "Не указан"
                )
              }
            />
            <InspectorRow label="Email" value={client.email || "Не указан"} />
            <InspectorRow
              label="Питомцы"
              value={
                <ClientPets
                  pets={client.pets}
                  fallback={client.petNames || "Нет питомцев"}
                  compact
                  onOpenPet={onOpenPet}
                />
              }
            />
            <InspectorRow
              label="Филиал"
              value={client.branchName || "Не назначен"}
            />
            <InspectorRow
              label="Последний визит"
              value={<span className="tabular-nums">{formatDate(client.lastVisitAt)}</span>}
            />
            {canViewFinance && (
              <InspectorRow
                label="Задолженность"
                value={<span className="tabular-nums">{formatMoney(client.debt)}</span>}
                tone={client.debt > 0 ? "warning" : "default"}
              />
            )}
            <InspectorRow
              label="Менеджер"
              value={
                client.manager
                  ? `${client.manager.name} · ${client.manager.roleName}`
                  : "Не назначен"
              }
            />
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-[#EEF0F3] bg-[#FAFBFB] px-6 py-3.5">
          <div className="[&>button]:h-[34px]">
            <TaskCreateDialog
              context={{ clientId: client.id, clientName: client.fullName }}
              label="Новая задача"
            />
          </div>
          {client.phone && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                window.location.href = `tel:${client.phone}`;
              }}
              className="h-[34px] border-[#E4E7EC] bg-white text-[13px] text-[#111318]"
            >
              <Phone className="size-4" />
              Позвонить
            </Button>
          )}
        </div>
      </aside>
    </div>,
    document.body,
  );
}

function ClientPets({
  pets,
  fallback = "—",
  compact = false,
  onOpenPet,
}: {
  pets?: ClientPetSummary[];
  fallback?: string;
  compact?: boolean;
  onOpenPet?: (id: number) => void;
}) {
  if (!pets?.length) return <span className="text-[#868C98]">{fallback}</span>;
  return (
    <span className={cn("flex min-w-0 flex-wrap", compact ? "justify-end gap-1.5" : "gap-1.5")}>
      {pets.map((pet) => {
        const content = (
          <>
            <AnimalTypeIcon type={pet.type} className="size-5 shrink-0" iconClassName="size-3" />
            <span className="truncate text-[#111318]">
              {pet.alias}
              <span className="ml-1 font-normal text-[#868C98]">
                ({animalTypeLabel(pet.type)})
              </span>
            </span>
          </>
        );
        if (onOpenPet) {
          return (
            <span
              key={pet.id}
              role="link"
              tabIndex={0}
              onClick={(event) => {
                event.stopPropagation();
                onOpenPet(pet.id);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  event.stopPropagation();
                  onOpenPet(pet.id);
                }
              }}
              className="inline-flex min-w-0 cursor-pointer items-center gap-1.5 rounded-full border border-[#E4E7EC] bg-[#FAFBFB] py-0.5 pl-1 pr-2.5 text-xs font-medium transition-colors hover:border-[#0F766E]/40 hover:bg-[#E6F4F2]/50"
            >
              {content}
            </span>
          );
        }
        return (
          <span
            key={pet.id}
            className="inline-flex min-w-0 items-center gap-1.5 rounded-full border border-[#EEF0F3] bg-[#FAFBFB] py-0.5 pl-1 pr-2.5 text-xs font-medium"
          >
            {content}
          </span>
        );
      })}
    </span>
  );
}

function InspectorRow({ label, value, tone = "default" }: { label: string; value: React.ReactNode; tone?: "default" | "warning" }) {
  return <div className="grid grid-cols-[minmax(140px,42%)_minmax(0,1fr)] items-baseline gap-x-4 border-b border-[#EEF0F3] py-2.5 text-[13px] last:border-0">
    <span className="min-w-0 break-words text-[#868C98]">{label}</span>
    <span className={cn("min-w-0 break-words text-right font-medium text-[#111318]", tone === "warning" && "text-[#B42318]")}>{value}</span>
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
  const [summary, setSummary] = useState<ClientsSummary>({
    activeCount: 0,
    vipCount: 0,
    recentCount: 0,
    debtorCount: 0,
    debtTotal: 0,
  });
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
  const [fieldsOpen, setFieldsOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [customFields, setCustomFields] = useState<ClientCustomField[]>([]);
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
        if (key === "vipOnly") {
          if (value) params.set("vip", "true");
          return;
        }
        if (key === "hasDebtOnly") {
          if (value) params.set("hasDebt", "true");
          return;
        }
        if (key !== "status" && value && value !== "all")
          params.set(key, String(value));
      });
      const payload = await api<{
        items: ClientListItem[];
        total: number;
        summary?: ClientsSummary;
      }>(`/api/clients?${params}`);
      if (requestId === requestIdRef.current) {
        setItems(payload.items);
        setTotal(payload.total);
        if (payload.summary) setSummary(payload.summary);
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
      vipOnly: filters.vipOnly ? "VIP-клиенты" : undefined,
      hasDebtOnly: filters.hasDebtOnly ? "С задолженностью" : undefined,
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
              key === "status"
                ? "active"
                : key === "blacklist"
                  ? "all"
                  : key === "vipOnly" || key === "hasDebtOnly"
                    ? false
                    : "",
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

  const activeSegment: "all" | "debt" | "vip" | "archived" =
    filters.status === "archived"
      ? "archived"
      : filters.hasDebtOnly
        ? "debt"
        : filters.vipOnly
          ? "vip"
          : "all";

  const applySegment = (segment: "all" | "debt" | "vip" | "archived") => {
    setFilters((current) => ({
      ...current,
      status: segment === "archived" ? "archived" : "active",
      hasDebtOnly: segment === "debt",
      vipOnly: segment === "vip",
    }));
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
    <div className="w-full max-w-none space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1
          className="text-[21px] font-semibold tracking-[-0.02em] text-[#111318]"
          style={{ fontFamily: "var(--font-heading)" }}
        >
          Клиенты
        </h1>
        <div className="flex items-center gap-2">
          {canManage && (
            <RecordActionsMenu
              label="Управление"
              className="h-[34px] border-[#E4E7EC] bg-white px-3 text-[13px] font-medium text-[#111318] hover:bg-[#F9FAFB]"
              actions={[
                {
                  id: "fields",
                  label: "Поля клиентов",
                  onSelect: () => setFieldsOpen(true),
                },
              ]}
            />
          )}
          {canManage && (
            <Button
              className="h-[34px] bg-[#111318] px-3.5 text-[13px] font-medium text-white hover:bg-[#232732]"
              onClick={() => {
                setEditingClient(null);
                setClientDialogOpen(true);
              }}
            >
              <Plus className="size-4" />
              Новый клиент
            </Button>
          )}
        </div>
      </div>

      {/* Полноширинная KPI-лента в стиле ExecutiveDashboardView */}
      <div className="grid grid-cols-2 divide-y divide-[#EEF0F3] overflow-hidden rounded-[10px] border border-[#E4E7EC] bg-white lg:grid-cols-4 lg:divide-x lg:divide-y-0">
        <button
          type="button"
          onClick={() => applySegment("all")}
          className={cn(
            "px-4 py-3 text-left transition-colors hover:bg-[#FAFBFB]",
            activeSegment === "all" && "bg-[#FAFBFB]",
          )}
        >
          <div className="text-[12px] font-medium text-[#525866]">Активных клиентов</div>
          <div
            className="mt-1 text-[20px] font-semibold tracking-[-0.02em] text-[#111318] tabular-nums"
            style={{ fontFamily: "var(--font-heading)" }}
          >
            {new Intl.NumberFormat("ru-RU").format(summary.activeCount)}
          </div>
          <div className="mt-0.5 text-[11px] text-[#868C98]">Вся активная база</div>
        </button>

        {canViewFinance ? (
          <button
            type="button"
            onClick={() => applySegment(activeSegment === "debt" ? "all" : "debt")}
            className={cn(
              "px-4 py-3 text-left transition-colors hover:bg-[#FAFBFB]",
              activeSegment === "debt" && "bg-[#FEF3F2]/50",
            )}
          >
            <div className="text-[12px] font-medium text-[#525866]">С задолженностью</div>
            <div
              className={cn(
                "mt-1 text-[20px] font-semibold tracking-[-0.02em] tabular-nums",
                summary.debtTotal > 0 ? "text-[#B42318]" : "text-[#111318]",
              )}
              style={{ fontFamily: "var(--font-heading)" }}
            >
              {formatMoney(summary.debtTotal)}
            </div>
            <div className="mt-0.5 text-[11px] text-[#868C98] tabular-nums">
              {pluralRu(summary.debtorCount, "клиент", "клиента", "клиентов")}
            </div>
          </button>
        ) : (
          <div className="px-4 py-3 text-left">
            <div className="text-[12px] font-medium text-[#525866]">Филиалов</div>
            <div
              className="mt-1 text-[20px] font-semibold tracking-[-0.02em] text-[#111318] tabular-nums"
              style={{ fontFamily: "var(--font-heading)" }}
            >
              {branches.length}
            </div>
            <div className="mt-0.5 text-[11px] text-[#868C98]">Доступные подразделения</div>
          </div>
        )}

        <button
          type="button"
          onClick={() => applySegment(activeSegment === "vip" ? "all" : "vip")}
          className={cn(
            "px-4 py-3 text-left transition-colors hover:bg-[#FAFBFB]",
            activeSegment === "vip" && "bg-[#E6F4F2]/50",
          )}
        >
          <div className="text-[12px] font-medium text-[#525866]">VIP-клиенты</div>
          <div
            className="mt-1 text-[20px] font-semibold tracking-[-0.02em] text-[#0F766E] tabular-nums"
            style={{ fontFamily: "var(--font-heading)" }}
          >
            {new Intl.NumberFormat("ru-RU").format(summary.vipCount)}
          </div>
          <div className="mt-0.5 text-[11px] text-[#868C98]">Приоритетный сервис</div>
        </button>

        <button
          type="button"
          onClick={() => {
            applySegment("all");
            setSort("createdAt");
            setDirection("desc");
          }}
          className="px-4 py-3 text-left transition-colors hover:bg-[#FAFBFB]"
        >
          <div className="text-[12px] font-medium text-[#525866]">Новые за 30 дней</div>
          <div
            className="mt-1 text-[20px] font-semibold tracking-[-0.02em] text-[#111318] tabular-nums"
            style={{ fontFamily: "var(--font-heading)" }}
          >
            {new Intl.NumberFormat("ru-RU").format(summary.recentCount)}
          </div>
          <div className="mt-0.5 text-[11px] text-[#868C98]">По дате регистрации</div>
        </button>
      </div>

      {/* Единая компактная полоса поиска, сегментов и фильтров */}
      <div className="flex min-w-0 flex-wrap items-center gap-2 rounded-[10px] border border-[#E4E7EC] bg-white p-2.5">
        <div className="flex items-center rounded-lg bg-[#ECEEF2] p-0.5">
          {([
            ["all", "Все"],
            ...(canViewFinance ? ([["debt", "С долгом"]] as const) : []),
            ["vip", "VIP"],
            ["archived", "Архив"],
          ] as const).map(([segId, segLabel]) => (
            <button
              key={segId}
              type="button"
              onClick={() => applySegment(segId)}
              className={cn(
                "h-7 rounded-md px-2.5 text-[12px] font-medium transition-colors",
                activeSegment === segId
                  ? "bg-white text-[#111318]"
                  : "text-[#525866] hover:text-[#111318]",
              )}
            >
              {segLabel}
            </button>
          ))}
        </div>

        <div className="relative min-w-52 flex-1">
          <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-[#868C98]" />
          <Input
            className="h-8 border-[#E4E7EC] pl-8 text-[13px]"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Поиск по ФИО, телефону, email или кличке"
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
          <SelectTrigger className="h-8 w-44 border-[#E4E7EC] text-[13px]">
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
            <SelectItem value="lastVisitAt:desc">По последнему визиту</SelectItem>
            {canViewFinance && (
              <SelectItem value="debt:desc">По задолженности</SelectItem>
            )}
          </SelectContent>
        </Select>

        <Button
          variant={filtersOpen ? "secondary" : "outline"}
          className="h-8 border-[#E4E7EC] px-3 text-[13px]"
          onClick={() => setFiltersOpen((open) => !open)}
        >
          <SlidersHorizontal className="size-3.5" />
          Фильтры{activeFilters.length ? ` · ${activeFilters.length}` : ""}
        </Button>

        {activeFilters.length > 0 && (
          <div className="flex basis-full flex-wrap items-center gap-1.5 border-t border-[#EEF0F3] pt-2">
            {activeFilters.map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => removeFilter(key)}
                className="flex h-6 items-center gap-1 rounded-full bg-[#F2F4F7] px-2.5 text-[12px] text-[#111318] transition-colors hover:bg-[#E4E7EC]"
              >
                {label}
                <X className="size-3 text-[#525866]" />
              </button>
            ))}
            <button
              type="button"
              className="px-2 text-[12px] font-medium text-[#525866] hover:text-[#111318]"
              onClick={() => setFilters(defaultClientFilters)}
            >
              Сбросить все
            </button>
          </div>
        )}
      </div>

      {filtersOpen && (
        <InlineClientFilters
          branches={branches}
          value={filters}
          onChange={setFilters}
          loading={filtersPending}
          canViewFinance={canViewFinance}
        />
      )}

      <div className="min-w-0 space-y-3">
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
          renderValue={(fieldCode, _value, client) => {
            if (fieldCode === "full_name") {
              return (
                <div className="flex min-w-0 items-center gap-2">
                  <a
                    href={`/clients/${client.id}`}
                    onClick={(event) => {
                      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                      event.preventDefault();
                      event.stopPropagation();
                      onOpenClient(client.id);
                    }}
                    className="truncate font-medium text-[#111318] hover:text-[#0F766E] hover:underline"
                  >
                    {client.fullName}
                  </a>
                  {client.vip ? (
                    <span className="shrink-0 rounded-full bg-[#E6F4F2] px-1.5 py-0.5 text-[10px] font-medium text-[#0F766E]">
                      VIP
                    </span>
                  ) : null}
                  {client.inBlacklist ? (
                    <span className="shrink-0 rounded-full bg-[#FEF3F2] px-1.5 py-0.5 text-[10px] font-medium text-[#B42318]">
                      ЧС
                    </span>
                  ) : null}
                  {client.status === "archived" && (
                    <span className="shrink-0 rounded-full bg-[#F2F4F7] px-1.5 py-0.5 text-[10px] font-medium text-[#525866]">
                      Архив
                    </span>
                  )}
                </div>
              );
            }
            if (fieldCode === "pet_names") {
              return <ClientPets pets={client.pets} fallback={client.petNames || "—"} onOpenPet={onOpenPet} />;
            }
            if (fieldCode === "phone") {
              return <span className="whitespace-nowrap text-[#111318] tabular-nums">{client.phone || "—"}</span>;
            }
            if (fieldCode === "last_visit_at") {
              return <span className="whitespace-nowrap text-[#525866] tabular-nums">{formatDate(client.lastVisitAt)}</span>;
            }
            if (fieldCode === "debt") {
              return (
                <span className={cn("whitespace-nowrap font-medium tabular-nums", client.debt > 0 ? "text-[#B42318]" : "text-[#525866]")}>
                  {formatMoney(client.debt)}
                </span>
              );
            }
            return undefined;
          }}
          onOpenRecord={(client) => {
            window.dispatchEvent(new CustomEvent("heew:close-copilot"));
            setSelectedClientId(client.id);
          }}
          getRecordActions={(client) => [
            {
              id: "book",
              label: "Записать на приём",
              onSelect: () => onNavigate(`/appointments?new=1&clientId=${client.id}`),
            },
            {
              id: "open",
              label: "Открыть карточку",
              onSelect: () => onOpenClient(client.id),
            },
            ...(client.status === "archived"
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
              }] : []),
          ]}
          onQuickCreateField={canManage ? () => setFieldsOpen(true) : undefined}
          legacyStorageKey="heew_clients_columns"
          legacyColumnMap={{ client: "full_name", phone: "phone", email: "email", pets: "pet_names", branch: "primary_branch_id", lastVisit: "last_visit_at", debt: "debt", city: "city", clientType: "client_type", source: "source", discount: "discount", status: "status", createdAt: "created_at" }}
        />

        <div className="flex items-center justify-between rounded-[10px] border border-[#E4E7EC] bg-white px-4 py-2.5 text-xs text-[#525866] tabular-nums">
          <span>Показано {items.length} из {total}</span>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" className="h-7 border-[#E4E7EC]" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - limit))}>Назад</Button>
            <Button size="sm" variant="outline" className="h-7 border-[#E4E7EC]" disabled={offset + limit >= total} onClick={() => setOffset(offset + limit)}>Далее</Button>
          </div>
        </div>
      </div>

      {selectedClient && (
        <ClientQuickInspector
          client={selectedClient}
          canManage={canManage}
          canViewFinance={canViewFinance}
          onClose={() => setSelectedClientId(null)}
          onOpen={() => onOpenClient(selectedClient.id)}
          onEdit={() => void editSelectedClient()}
          onBookAppointment={() => onNavigate(`/appointments?new=1&clientId=${selectedClient.id}`)}
          onOpenPet={onOpenPet}
        />
      )}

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
  const [tab, setTab] = useState("timeline");
  const [timelineFilter, setTimelineFilter] = useState<"all" | "admissions" | "finance" | "medical" | "contacts">("all");
  const [contactType, setContactType] = useState<"note" | "call" | "sms" | "email">("note");
  const [contactComment, setContactComment] = useState("");
  const [savingContact, setSavingContact] = useState(false);
  const [loading, setLoading] = useState(true);
  const [clientDialogOpen, setClientDialogOpen] = useState(false);
  const [petDialogOpen, setPetDialogOpen] = useState(false);
  const [editingPet, setEditingPet] = useState<PetRecord | null>(null);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [archiveImpact, setArchiveImpact] = useState<ClientArchiveImpact | null>(null);
  const [archiving, setArchiving] = useState(false);
  const [documentsOpen, setDocumentsOpen] = useState(false);
  useEffectiveRecordLayout("client");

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

  const timelineEvents = useMemo(() => {
    type TimelineItem = {
      id: string;
      kind: "admissions" | "finance" | "medical" | "contacts";
      date: string;
      title: string;
      subtitle: string;
      badge?: string;
      tone?: "teal" | "danger" | "neutral";
      onClick?: () => void;
    };
    const items: TimelineItem[] = [];

    for (const a of admissions) {
      items.push({
        id: `adm-${a.id}`,
        kind: "admissions",
        date: a.appointmentAt,
        title: `Приём · ${a.petName || "Питомец"}`,
        subtitle: [a.doctorName, a.branchName].filter(Boolean).join(" · ") || "Без уточнения",
        badge: domainLabel("appointmentStatus", a.status),
        tone: a.status === "completed" || a.status === "confirmed" ? "teal" : a.status === "cancelled" || a.status === "no_show" ? "danger" : "neutral",
        onClick: () => onNavigate(`/appointments/${a.id}`),
      });
    }
    if (canViewInvoices) {
      for (const inv of invoices) {
        const debt = Math.max(0, Number(inv.amount) - Number(inv.paidAmount));
        items.push({
          id: `inv-${inv.id}`,
          kind: "finance",
          date: inv.invoiceDate,
          title: `Счёт №${inv.id} на ${formatMoney(inv.amount)}`,
          subtitle: [inv.petName, inv.branchName, debt > 0 ? `долг ${formatMoney(debt)}` : "оплачен"].filter(Boolean).join(" · "),
          badge: domainLabel("invoiceStatus", inv.status),
          tone: debt > 0 ? "danger" : "teal",
          onClick: () => onNavigate("/billing"),
        });
      }
    }
    if (canViewPayments) {
      for (const pay of payments) {
        items.push({
          id: `pay-${pay.id}`,
          kind: "finance",
          date: pay.paymentDate,
          title: `Оплата ${formatMoney(pay.amount)}`,
          subtitle: [`Счёт №${pay.invoiceId}`, domainLabel("paymentMethod", pay.method), pay.branchName].filter(Boolean).join(" · "),
          tone: "teal",
          onClick: () => onNavigate("/billing"),
        });
      }
    }
    for (const med of medical) {
      items.push({
        id: `med-${med.id}`,
        kind: "medical",
        date: med.created_at,
        title: `Медзапись · ${med.petName || "Питомец"}`,
        subtitle: clinicalPreview(med.diagnosis) || clinicalPreview(med.complaint) || med.doctor_name || "Осмотр",
        badge: domainLabel("medicalStatus", med.status),
        tone: "neutral",
        onClick: () => onNavigate(`/medical-records/${med.id}`),
      });
    }
    for (const c of contacts) {
      items.push({
        id: `cnt-${c.id}`,
        kind: "contacts",
        date: c.contactedAt,
        title: `${domainLabel("contactType", c.type)}${c.petName ? ` · ${c.petName}` : ""}`,
        subtitle: c.comment || domainLabel("contactResult", c.result) || c.responsibleName || "Контакт",
        badge: c.responsibleName || undefined,
        tone: "neutral",
      });
    }

    return items
      .filter((item) => timelineFilter === "all" || item.kind === timelineFilter)
      .sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime());
  }, [admissions, canViewInvoices, canViewPayments, contacts, invoices, medical, onNavigate, payments, timelineFilter]);

  const addContact = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!client || !contactComment.trim()) return;
    setSavingContact(true);
    try {
      const result = await api<{ contact: ClientContact }>(`/api/clients/${client.id}/contacts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: contactType, comment: contactComment.trim() }),
      });
      setContacts((current) => [result.contact, ...current]);
      setContactComment("");
      toast.success("Запись добавлена в ленту");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось сохранить запись");
    } finally {
      setSavingContact(false);
    }
  };

  if (loading || !client)
    return (
      <div className="flex h-64 items-center justify-center text-sm text-[#525866]">
        Загрузка карточки…
      </div>
    );

  const initials = client.fullName
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const addressLine = [
    client.zip,
    client.country,
    client.region,
    client.city,
    client.district,
    client.address,
    client.building && `д. ${client.building}`,
    client.apartment && `кв. ${client.apartment}`,
  ]
    .filter(Boolean)
    .join(", ");

  const tabs = [
    { id: "timeline", label: `Лента ${admissions.length + contacts.length + medical.length + (canViewInvoices ? invoices.length : 0) + (canViewPayments ? payments.length : 0)}` },
    { id: "admissions", label: `Приёмы ${admissions.length}` },
    { id: "medical", label: `Медицина ${medical.length}` },
    ...((canViewInvoices || canViewPayments) ? [{ id: "finance", label: `Финансы ${invoices.length + payments.length}` }] : []),
    { id: "profile", label: "Анкета" },
  ];

  return (
    <>
      <div className="w-full max-w-none space-y-4">
        {/* Верхняя полоса навигации и действий */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2 text-sm">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex h-[34px] items-center gap-1.5 rounded-lg border border-[#E4E7EC] bg-white px-3 text-[13px] font-medium text-[#111318] transition-colors hover:bg-[#F9FAFB]"
            >
              <ArrowLeft className="size-3.5 text-[#525866]" />
              Клиенты
            </button>
            <span className="text-[#868C98]">/</span>
            <span className="truncate text-[13px] font-medium text-[#525866]">
              {client.fullName}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <TaskCreateDialog
              context={{ clientId: client.id, clientName: client.fullName }}
              label="Новая задача"
            />
            {canManageDocuments && (
              <Button
                variant="outline"
                className="h-[34px] border-[#E4E7EC] bg-white px-3 text-[13px] font-medium text-[#111318] hover:bg-[#F9FAFB]"
                onClick={() => setDocumentsOpen(true)}
              >
                <Printer className="size-4 text-[#525866]" />
                Документы
              </Button>
            )}
            {canManage && (
              <Button
                variant="outline"
                className="h-[34px] border-[#E4E7EC] bg-white px-3 text-[13px] font-medium text-[#111318] hover:bg-[#F9FAFB]"
                onClick={() => setClientDialogOpen(true)}
              >
                <Pencil className="size-4 text-[#525866]" />
                Редактировать
              </Button>
            )}
            {(canManage ||
              (client.status === "archived" && canRestoreClients) ||
              (client.status !== "archived" && canArchiveClients)) && (
              <RecordActionsMenu
                compact
                label="Дополнительные действия"
                className="size-[34px] border border-[#E4E7EC] bg-white text-[#111318] hover:bg-[#F9FAFB]"
                actions={[
                  ...(canManage
                    ? [
                        {
                          id: "add-pet",
                          label: "Добавить питомца",
                          onSelect: () => {
                            setEditingPet(null);
                            setPetDialogOpen(true);
                          },
                        },
                      ]
                    : []),
                  ...((client.status === "archived" && canRestoreClients) ||
                  (client.status !== "archived" && canArchiveClients)
                    ? [
                        client.status === "archived"
                          ? {
                              id: "restore",
                              label: "Восстановить из архива",
                              onSelect: () => void changeArchiveStatus("active"),
                            }
                          : {
                              id: "archive",
                              label: "Переместить в архив",
                              destructive: true,
                              onSelect: () => void prepareArchive(),
                            },
                      ]
                    : []),
                ]}
              />
            )}
            <Button
              className="h-[34px] bg-[#111318] px-3.5 text-[13px] font-medium text-white hover:bg-[#232732]"
              onClick={() => onNavigate(`/appointments?new=1&clientId=${client.id}`)}
            >
              <CalendarPlus className="size-4" />
              Записать на приём
            </Button>
          </div>
        </div>

        {/* Единый верхний профиль + KPI-лента клиента */}
        <section className="overflow-hidden rounded-[10px] border border-[#E4E7EC] bg-white">
          <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
            <div className="flex min-w-0 items-center gap-3.5">
              <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#111318] text-sm font-semibold text-white">
                {initials || <UserRound className="size-5" />}
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1
                    className="truncate text-[21px] font-semibold tracking-[-0.02em] text-[#111318]"
                    style={{ fontFamily: "var(--font-heading)" }}
                  >
                    {client.fullName}
                  </h1>
                  {client.vip ? (
                    <span className="rounded-full bg-[#E6F4F2] px-2 py-0.5 text-[11px] font-medium text-[#0F766E]">
                      VIP
                    </span>
                  ) : null}
                  {client.inBlacklist ? (
                    <span className="rounded-full bg-[#FEF3F2] px-2 py-0.5 text-[11px] font-medium text-[#B42318]">
                      Чёрный список
                    </span>
                  ) : null}
                  {client.status === "archived" ? (
                    <span className="rounded-full bg-[#F2F4F7] px-2 py-0.5 text-[11px] font-medium text-[#525866]">
                      Архив
                    </span>
                  ) : null}
                </div>
                <p className="mt-0.5 text-xs text-[#525866] tabular-nums">
                  Клиент №{client.id} · {client.branchName || "Филиал не выбран"} ·{" "}
                  {client.clientType === "temporary" ? "Временный" : "Постоянный"} ·{" "}
                  с {formatDate(client.createdAt)}
                </p>
              </div>
            </div>

            {client.phone && (
              <div className="flex items-center gap-2">
                <a
                  href={`tel:${client.phone}`}
                  className="inline-flex h-[34px] items-center gap-2 rounded-lg border border-[#E4E7EC] bg-[#FAFBFB] px-3 text-[13px] font-medium text-[#0F766E] tabular-nums transition-colors hover:bg-[#E6F4F2]/60"
                >
                  <Phone className="size-3.5" />
                  {client.phone}
                </a>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(client.phone);
                    toast.success("Телефон скопирован");
                  }}
                  aria-label="Скопировать телефон"
                  className="grid size-[34px] place-items-center rounded-lg border border-[#E4E7EC] bg-white text-[#525866] transition-colors hover:bg-[#F9FAFB] hover:text-[#111318]"
                >
                  <Copy className="size-3.5" />
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 divide-y divide-[#EEF0F3] border-t border-[#EEF0F3] bg-[#FAFBFB] lg:grid-cols-4 lg:divide-x lg:divide-y-0">
            <div className="px-5 py-3">
              <div className="text-[11px] font-medium text-[#525866]">Питомцы</div>
              <div
                className="mt-0.5 text-[18px] font-semibold tracking-[-0.02em] text-[#111318] tabular-nums"
                style={{ fontFamily: "var(--font-heading)" }}
              >
                {pets.length}
              </div>
              <div className="mt-0.5 truncate text-[11px] text-[#868C98]">
                {pets.length ? pets.map((p) => p.alias).join(", ") : "Нет питомцев"}
              </div>
            </div>

            <div className="px-5 py-3">
              <div className="text-[11px] font-medium text-[#525866]">Визиты</div>
              <div
                className="mt-0.5 text-[18px] font-semibold tracking-[-0.02em] text-[#111318] tabular-nums"
                style={{ fontFamily: "var(--font-heading)" }}
              >
                {admissions.length}
              </div>
              <div className="mt-0.5 text-[11px] text-[#868C98] tabular-nums">
                {client.lastVisitAt
                  ? `Последний: ${formatDate(client.lastVisitAt)}`
                  : "Визитов не было"}
              </div>
            </div>

            {canViewInvoices ? (
              <>
                <div className="px-5 py-3">
                  <div className="text-[11px] font-medium text-[#525866]">
                    Выставлено и оплачено
                  </div>
                  <div
                    className="mt-0.5 text-[18px] font-semibold tracking-[-0.02em] text-[#111318] tabular-nums"
                    style={{ fontFamily: "var(--font-heading)" }}
                  >
                    {formatMoney(client.invoicedAmount)}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#0F766E] tabular-nums">
                    Оплачено: {formatMoney(client.paidAmount)}
                  </div>
                </div>

                <div className="px-5 py-3">
                  <div className="text-[11px] font-medium text-[#525866]">
                    {client.balance < 0
                      ? "Задолженность"
                      : client.balance > 0
                        ? "Аванс"
                        : "Баланс"}
                  </div>
                  <div
                    className={cn(
                      "mt-0.5 text-[18px] font-semibold tracking-[-0.02em] tabular-nums",
                      client.balance < 0
                        ? "text-[#B42318]"
                        : client.balance > 0
                          ? "text-[#0F766E]"
                          : "text-[#111318]",
                    )}
                    style={{ fontFamily: "var(--font-heading)" }}
                  >
                    {formatMoney(Math.abs(client.balance))}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#868C98] tabular-nums">
                    {client.nextVisitAt
                      ? `Следующий: ${formatDate(client.nextVisitAt)}`
                      : "Ближайших записей нет"}
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="px-5 py-3">
                  <div className="text-[11px] font-medium text-[#525866]">
                    Ближайший визит
                  </div>
                  <div
                    className="mt-0.5 text-[18px] font-semibold tracking-[-0.02em] text-[#111318] tabular-nums"
                    style={{ fontFamily: "var(--font-heading)" }}
                  >
                    {formatDate(client.nextVisitAt)}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#868C98]">
                    По расписанию
                  </div>
                </div>
                <div className="px-5 py-3">
                  <div className="text-[11px] font-medium text-[#525866]">Канал связи</div>
                  <div
                    className="mt-0.5 text-[18px] font-semibold tracking-[-0.02em] text-[#111318]"
                    style={{ fontFamily: "var(--font-heading)" }}
                  >
                    {{ phone: "Телефон", email: "Email", messenger: "Мессенджер", any: "Любой" }[client.preferredContact]}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#868C98]">
                    {client.preferredContactTime || "В любое время"}
                  </div>
                </div>
              </>
            )}
          </div>
        </section>

        {/* 2-колоночное рабочее пространство */}
        <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[310px_minmax(0,1fr)]">
          <aside className="min-w-0 space-y-4 rounded-[10px] border border-[#E4E7EC] bg-white p-4 lg:sticky lg:top-16">
            <RecordContextSection
              className="border-t-0 pt-0"
              title={`Питомцы · ${pets.length}`}
              action={
                canManage ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-xs text-[#0F766E]"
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
              <div className="divide-y divide-[#EEF0F3] border-t border-b border-[#EEF0F3]">
                {pets.map((pet) => (
                  <button
                    key={pet.id}
                    type="button"
                    className="flex w-full items-center gap-2.5 py-2.5 text-left transition-colors hover:bg-[#FAFBFB]"
                    onClick={() => onOpenPet(pet.id)}
                  >
                    <AnimalTypeIcon
                      type={pet.type}
                      className="size-8 shrink-0"
                      iconClassName="size-4"
                    />
                    <span className="min-w-0 flex-1">
                      <b className="block truncate text-[13px] font-medium text-[#111318]">
                        {pet.alias}
                      </b>
                      <span className="block truncate text-xs text-[#868C98]">
                        {animalTypeLabel(pet.type)}
                        {pet.breed ? ` · ${pet.breed}` : ""}
                      </span>
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-[#868C98]" />
                  </button>
                ))}
                {!pets.length && (
                  <p className="py-3 text-center text-xs text-[#868C98]">
                    Питомцев пока нет
                  </p>
                )}
              </div>
            </RecordContextSection>

            <RecordContextSection title="Контакты">
              <RecordFact label="Email" value={client.email || "Не указан"} />
              <RecordFact
                label="Канал связи"
                value={
                  {
                    phone: "Телефон",
                    email: "Email",
                    messenger: "Мессенджер",
                    any: "Любой",
                  }[client.preferredContact]
                }
              />
              {addressLine && <RecordFact label="Адрес" value={addressLine} />}
              {client.source && (
                <RecordFact
                  label="Источник"
                  value={formatClientSource(client.source)}
                />
              )}
              {client.discount > 0 && (
                <RecordFact label="Скидка" value={`${client.discount}%`} />
              )}
            </RecordContextSection>

            {canViewManager && (
              <RecordContextSection title="Менеджер">
                <div className="mb-2 flex min-w-0 items-center gap-2.5">
                  {client.manager?.avatarUrl ? (
                    <img
                      src={client.manager.avatarUrl}
                      alt=""
                      className="size-8 rounded-full object-cover"
                    />
                  ) : (
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[#F2F4F7] text-xs font-semibold text-[#111318]">
                      {(client.manager?.name || "—")
                        .split(/\s+/)
                        .map((part) => part[0])
                        .join("")
                        .slice(0, 2)}
                    </span>
                  )}
                  <span className="min-w-0">
                    <b className="block truncate text-[13px] font-medium text-[#111318]">
                      {client.manager?.name || "Не назначен"}
                    </b>
                    {client.manager && (
                      <span className="block text-xs text-[#868C98]">
                        {client.manager.roleName}
                        {client.manager.status === "deactivated"
                          ? " · деактивирован"
                          : ""}
                      </span>
                    )}
                  </span>
                </div>
                {canManageManager && (
                  <Select
                    value={client.manager ? String(client.manager.id) : null}
                    onValueChange={(value) => value && changeManager(value)}
                    disabled={managerSaving || managerOptions.length === 0}
                  >
                    <SelectTrigger
                      id="client-manager-select"
                      className="w-full border-[#E4E7EC]"
                    >
                      <SelectValue>
                        {managerSaving
                          ? "Сохранение…"
                          : client.manager?.name || "Выберите сотрудника"}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {managerOptions.map((manager) => (
                        <SelectItem key={manager.id} value={String(manager.id)}>
                          {manager.name} · {manager.roleName}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </RecordContextSection>
            )}
          </aside>

          <section className="min-w-0 overflow-hidden rounded-[10px] border border-[#E4E7EC] bg-white">
            <nav
              className="overflow-x-auto overflow-y-hidden border-b border-[#EEF0F3]"
              aria-label="Разделы карточки"
            >
              <div className="flex min-w-max px-3">
                {tabs.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTab(item.id)}
                    className={cn(
                      "border-b-2 px-3.5 py-2.5 text-[13px] transition-colors",
                      tab === item.id
                        ? "border-[#111318] font-semibold text-[#111318]"
                        : "border-transparent font-medium text-[#525866] hover:text-[#111318]",
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </nav>
            <div className="min-w-0 p-5">
      {tab === "timeline" && (
        <div className="space-y-4">
          {canManage && (
            <form onSubmit={addContact} className="flex flex-col gap-2 border-b border-[#EEF0F3] pb-4 sm:flex-row sm:items-center">
              <Select value={contactType} onValueChange={(v) => setContactType(v as "note" | "call" | "sms" | "email")}>
                <SelectTrigger className="h-8 w-full border-[#E4E7EC] text-[13px] sm:w-36">
                  <SelectValue>
                    {{ note: "Заметка", call: "Звонок", sms: "SMS", email: "Email" }[contactType]}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="note">Заметка</SelectItem>
                  <SelectItem value="call">Звонок</SelectItem>
                  <SelectItem value="sms">SMS</SelectItem>
                  <SelectItem value="email">Email</SelectItem>
                </SelectContent>
              </Select>
              <Input
                value={contactComment}
                onChange={(e) => setContactComment(e.target.value)}
                placeholder="Зафиксировать результат звонка или заметку по клиенту…"
                className="h-8 flex-1 border-[#E4E7EC] text-[13px]"
              />
              <Button
                type="submit"
                disabled={savingContact || !contactComment.trim()}
                className="h-8 bg-[#111318] px-3 text-[13px] text-white hover:bg-[#232732]"
              >
                {savingContact ? "Сохраняем…" : "Добавить"}
              </Button>
            </form>
          )}

          <div className="flex flex-wrap items-center gap-1.5">
            {([
              ["all", "Все события"],
              ["admissions", "Приёмы"],
              ...((canViewInvoices || canViewPayments) ? ([["finance", "Финансы"]] as const) : []),
              ["medical", "Медицина"],
              ["contacts", "Контакты и заметки"],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTimelineFilter(id)}
                className={cn(
                  "h-7 rounded-full px-3 text-xs font-medium transition-colors",
                  timelineFilter === id
                    ? "bg-[#111318] text-white"
                    : "bg-[#F2F4F7] text-[#525866] hover:text-[#111318]",
                )}
              >
                {label}
              </button>
            ))}
          </div>

          {timelineEvents.length === 0 ? (
            <Empty text="Событий по клиенту пока нет" />
          ) : (
            <div className="divide-y divide-[#EEF0F3]">
              {timelineEvents.map((item) => {
                const Icon =
                  item.kind === "admissions"
                    ? CalendarDays
                    : item.kind === "finance"
                      ? CreditCard
                      : item.kind === "medical"
                        ? Stethoscope
                        : MessageSquare;
                return (
                  <div
                    key={item.id}
                    onClick={item.onClick}
                    className={cn(
                      "flex items-start gap-3 py-3 transition-colors",
                      item.onClick && "cursor-pointer hover:bg-[#FAFBFB]",
                    )}
                  >
                    <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg bg-[#F2F4F7] text-[#525866]">
                      <Icon className="size-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[13px] font-medium text-[#111318]">{item.title}</span>
                        {item.badge && (
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#525866]">
                            <span
                              className={cn(
                                "size-1.5 rounded-full",
                                item.tone === "teal"
                                  ? "bg-[#0F766E]"
                                  : item.tone === "danger"
                                    ? "bg-[#B42318]"
                                    : "bg-[#98A2B3]",
                              )}
                            />
                            {item.badge}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 truncate text-xs text-[#525866]">{item.subtitle}</p>
                    </div>
                    <span className="shrink-0 text-xs text-[#868C98] tabular-nums">
                      {formatDateTime(item.date)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === "admissions" && (
        <TimelineTable
          headers={["Дата", "Питомец", "Филиал", "Врач", "Статус", "Сумма"]}
          rows={admissions.map((item) => [
            formatDateTime(item.appointmentAt),
            item.petName,
            item.branchName,
            item.doctorName,
            domainLabel("appointmentStatus", item.status),
            formatMoney(item.amount),
          ])}
          onRowClick={admissions.map((item) => () => onNavigate(`/appointments/${item.id}`))}
          empty="Приёмов пока нет"
        />
      )}

      {tab === "medical" && (
        <TimelineTable
          headers={["Дата", "Питомец", "Жалобы", "Диагноз", "Врач", "Статус"]}
          rows={medical.map((item) => [
            formatDate(item.created_at),
            item.petName,
            clinicalPreview(item.complaint),
            clinicalPreview(item.diagnosis),
            item.doctor_name,
            domainLabel("medicalStatus", item.status),
          ])}
          onRowClick={medical.map((item) => () => onNavigate(`/medical-records/${item.id}`))}
          empty="Медицинских записей пока нет"
        />
      )}

      {tab === "finance" && (
        <div className="space-y-6">
          {canViewInvoices && (
            <div className="grid grid-cols-3 divide-x divide-[#EEF0F3] overflow-hidden rounded-lg border border-[#E4E7EC] bg-[#FAFBFB]">
              <div className="px-4 py-2.5">
                <div className="text-[11px] font-medium text-[#525866]">Выставлено</div>
                <div className="mt-0.5 text-[16px] font-semibold text-[#111318] tabular-nums" style={{ fontFamily: "var(--font-heading)" }}>
                  {formatMoney(client.invoicedAmount)}
                </div>
              </div>
              <div className="px-4 py-2.5">
                <div className="text-[11px] font-medium text-[#525866]">Оплачено</div>
                <div className="mt-0.5 text-[16px] font-semibold text-[#0F766E] tabular-nums" style={{ fontFamily: "var(--font-heading)" }}>
                  {formatMoney(client.paidAmount)}
                </div>
              </div>
              <div className="px-4 py-2.5">
                <div className="text-[11px] font-medium text-[#525866]">
                  {client.balance < 0 ? "Задолженность" : client.balance > 0 ? "Аванс" : "Баланс"}
                </div>
                <div
                  className={cn(
                    "mt-0.5 text-[16px] font-semibold tabular-nums",
                    client.balance < 0 ? "text-[#B42318]" : client.balance > 0 ? "text-[#0F766E]" : "text-[#111318]",
                  )}
                  style={{ fontFamily: "var(--font-heading)" }}
                >
                  {formatMoney(Math.abs(client.balance))}
                </div>
              </div>
            </div>
          )}

          {canViewInvoices && (
            <section>
              <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#868C98]">Счета</h2>
              <TimelineTable
                headers={["Дата", "Питомец", "Филиал", "Сумма", "Оплачено", "Статус"]}
                rows={invoices.map((item) => [
                  formatDate(item.invoiceDate),
                  item.petName,
                  item.branchName,
                  formatMoney(item.amount),
                  formatMoney(item.paidAmount),
                  domainLabel("invoiceStatus", item.status),
                ])}
                onRowClick={invoices.map(() => () => onNavigate("/billing"))}
                empty="Счетов пока нет"
              />
            </section>
          )}

          {canViewPayments && (
            <section className="border-t border-[#EEF0F3] pt-4">
              <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#868C98]">Оплаты</h2>
              <TimelineTable
                headers={["Дата", "Счёт", "Филиал", "Способ", "Сумма"]}
                rows={payments.map((item) => [
                  formatDate(item.paymentDate),
                  `№${item.invoiceId}`,
                  item.branchName,
                  domainLabel("paymentMethod", item.method),
                  formatMoney(item.amount),
                ])}
                onRowClick={payments.map(() => () => onNavigate("/billing"))}
                empty="Оплат пока нет"
              />
            </section>
          )}
        </div>
      )}

      {tab === "profile" && (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-2">
            <section>
              <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#868C98]">Дополнительные контакты и адрес</h2>
              <div className="border-t border-[#EEF0F3]">
                <Info label="Домашний телефон" value={client.homePhone} />
                <Info label="Рабочий телефон" value={client.workPhone} />
                <Info label="Доп. email" value={client.secondaryEmail} />
                <Info label="Удобное время" value={client.preferredContactTime} />
                <Info label="Дата рождения" value={client.birthDate ? formatDate(client.birthDate) : ""} />
                <Info label="Адрес" value={addressLine} />
                <Info label="Источник" value={formatClientSource(client.source)} />
                <Info label="Экстренный контакт" value={[client.emergencyContactName, client.emergencyContactRelation, client.emergencyContactPhone].filter(Boolean).join(" · ")} />
              </div>
            </section>

            <section>
              <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#868C98]">Документы и статус</h2>
              <div className="border-t border-[#EEF0F3]">
                <Info label="Тип клиента" value={client.clientType === "temporary" ? "Временный" : "Постоянный"} />
                <Info label="Паспорт" value={[client.passportSeries, client.passportNumber].filter(Boolean).join(" ")} />
                <Info label="Кем выдан" value={client.passportIssuedBy} />
                <Info label="Дата выдачи" value={client.passportIssuedAt ? formatPickerDate(parseISO(client.passportIssuedAt)) : ""} />
                <Info label="Скидка" value={client.discount ? `${client.discount}%` : ""} />
                <Info label="Номер журнала" value={client.journalNumber} />
                <Info label="Лабораторный №" value={client.labNumber} />
                <Info label="Карта лояльности" value={client.loyaltyCardNumber} />
                <Info label="Организация" value={[client.organizationName, client.organizationInn && `ИНН ${client.organizationInn}`].filter(Boolean).join(" · ")} />
                <Info label="Согласия" value={[client.consentPersonalData && "Персональные данные", client.consentMarketing && "Сообщения"].filter(Boolean).join(", ")} />
                <Info label="Создан" value={formatDate(client.createdAt)} />
                <Info label="Заметка" value={client.note} />
              </div>
            </section>
          </div>

          {customFields.length > 0 && (
            <section className="border-t border-[#EEF0F3] pt-4">
              <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#868C98]">Поля клиники</h2>
              <div className="grid gap-x-6 lg:grid-cols-2">
                {customFields.map((field) => {
                  const value = client.customValues?.[String(field.id)] || "";
                  return (
                    <Info
                      key={field.id}
                      label={field.name}
                      value={
                        field.fieldType === "boolean"
                          ? value === "1"
                            ? "Да"
                            : value === "0"
                              ? "Нет"
                              : ""
                          : field.fieldType === "date" && value
                            ? formatDate(value)
                            : value
                      }
                    />
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}
            </div>
          </section>
        </div>
      </div>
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

function Info({
  label,
  value,
}: {
  label: string;
  value: string | null | undefined;
}) {
  if (value === null || value === undefined || value === "") return null;
  return (
    <div className="grid grid-cols-[minmax(165px,44%)_minmax(0,1fr)] items-baseline gap-x-4 border-b border-[#EEF0F3] py-2.5 text-[13px] last:border-0">
      <span className="min-w-0 break-words text-[#868C98]">{label}</span>
      <span className="min-w-0 break-words font-medium text-[#111318]">{value}</span>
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
