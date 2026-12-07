import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  Activity,
  AlertTriangle,
  Archive,
  ArrowLeft,
  CalendarPlus,
  Clock,
  Download,
  ExternalLink,
  FileText,
  HeartPulse,
  Paperclip,
  PawPrint,
  Pencil,
  Plus,
  Search,
  Syringe,
  Upload,
  UserRound,
  Video,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ArchiveRecordDialog } from "@/components/ui/archive-record-dialog";
import { RecordActionsMenu } from "@/components/ui/record-actions-menu";
import { UniversalRecordView } from "@/components/metadata/universal-record-view";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { type ClinicalPetSummary } from "@/components/medical/clinical-pet-header";
import { ClinicalRichContent, ClinicalRichEditor } from "@/components/medical/clinical-rich-editor";
import { PetAnamnesisEditor } from "@/components/pets/pet-anamnesis-editor";
import { PetFormDrawer, type PetFormInitial } from "@/components/pets/pet-form-drawer";
import { PetQuickInspector, type QuickPetSummary } from "@/components/pets/pet-quick-inspector";
import { TaskCreateDialog } from "@/components/tasks/task-create-dialog";
import { RecordContextSection, RecordFact } from "@/components/ui/record-workspace";
import { AnimalTypeIcon } from "@/components/clients/animal-type-icon";
import { animalTypeLabel } from "@/components/clients/animal-type-data";
import { useAuth } from "@/context/auth-context";
import { formatClinicDate } from "@/lib/clinic-time";
import { domainLabel, fileTypeLabel, formatFileSize, type DomainLabelKind } from "@/lib/domain-labels";
import { cn } from "@/lib/utils";

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...options?.headers },
    ...options,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Не удалось выполнить запрос");
  return data;
}

interface PetListItem extends QuickPetSummary {
  color: string;
  reproductiveStatus: string;
}

interface PetDetail extends PetListItem {
  labNumber: string;
  note: string;
  deathDate: string | null;
  deathNote: string;
  passportNumber: string;
  insurancePolicy: string;
  distinguishingMarks: string;
  clientEmail: string;
  createdAt: string;
  tattooNumber: string;
  insuranceExpiresAt: string | null;
  chipImplantedAt: string | null;
  chipImplantLocation: string;
  bloodType: string;
  coatType: string;
  sizeCategory: string;
  temperament: string;
  acquiredAt: string | null;
  acquisitionSource: string;
  birthDateEstimated: number;
}

interface TimelineComment {
  id: number;
  comment: string;
  createdAt: string;
  authorName: string;
}

interface TimelineItem {
  kind: string;
  at: string;
  title: string;
  item: Record<string, unknown>;
  comments: TimelineComment[];
}

interface DetailResponse {
  pet: PetDetail;
  clinicalSummary: ClinicalPetSummary;
  anamnesis: Record<string, string>;
  timeline: TimelineItem[];
  medicalRecords: Array<Record<string, unknown>>;
  appointments: Array<Record<string, unknown>>;
  vaccinations: Array<Record<string, unknown>>;
  tasks: Array<Record<string, unknown>>;
  attachments: Array<Record<string, unknown>>;
  ownerHistory: Array<Record<string, unknown>>;
  invoices: Array<Record<string, unknown>>;
}

interface PetFile {
  id: number;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  contextType: string;
  contextId: string;
  caption: string;
  authorName: string;
  source: string;
  url: string;
}

type Navigate = (path: string) => void;

const statusLabels: Record<string, string> = {
  active: "Активные",
  deceased: "Умершие",
  archived: "В архиве",
};

function date(value: unknown) {
  return value ? formatClinicDate(String(value)) : "—";
}

function money(value: unknown) {
  return `${Number(value || 0).toLocaleString("ru-RU")} ₽`;
}

function displayValue(key: string, value: unknown) {
  const kinds: Record<string, DomainLabelKind> = {
    status: "appointmentStatus",
    channel: "appointmentChannel",
    priority: "taskPriority",
  };
  return kinds[key] ? domainLabel(kinds[key], value) : String(value ?? "—");
}

function hasRichContent(value: string) {
  return value.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, "").trim().length > 0 || /<(img|video)\b/i.test(value);
}

function age(birthday: string | null) {
  if (!birthday) return "Возраст не указан";
  const born = new Date(birthday);
  if (Number.isNaN(born.getTime())) return "Возраст не указан";
  const now = new Date();
  let months = (now.getFullYear() - born.getFullYear()) * 12 + now.getMonth() - born.getMonth();
  if (now.getDate() < born.getDate()) months--;
  return months < 12
    ? `${Math.max(months, 0)} мес.`
    : `${Math.floor(months / 12)} г. ${months % 12 ? `${months % 12} мес.` : ""}`.trim();
}

function daysUntil(dateStr: string | null): number | null {
  if (!dateStr) return null;
  const target = new Date(dateStr);
  if (Number.isNaN(target.getTime())) return null;
  const now = new Date();
  return Math.ceil((target.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
}

function statusDotClass(status: string) {
  if (status === "active") return "bg-[#0F766E]";
  if (status === "deceased") return "bg-[#B42318]";
  return "bg-[#98A2B3]";
}

export function PetsPage({ petId, navigate }: { petId: number | null; navigate: Navigate }) {
  return petId ? <PetCard petId={petId} navigate={navigate} /> : <PetsRegistry navigate={navigate} />;
}

/* ───────────────────── Registry (/pets) ───────────────────── */

function PetsRegistry({ navigate }: { navigate: Navigate }) {
  const { user } = useAuth();
  const canManage = Boolean(user?.permissions.includes("pets.manage"));
  const [items, setItems] = useState<PetListItem[]>([]);
  const [metrics, setMetrics] = useState({ total: 0, active: 0, deceased: 0, archived: 0 });
  const [types, setTypes] = useState<Array<{ type: string; count: number }>>([]);
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [status, setStatus] = useState("active");
  const [type, setType] = useState("all");
  const [risk, setRisk] = useState("all");
  const [loading, setLoading] = useState(true);

  const [inspectPet, setInspectPet] = useState<PetListItem | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingPet, setEditingPet] = useState<PetFormInitial | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<PetListItem | null>(null);
  const [archiving, setArchiving] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search), 250);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ search: debounced, status });
      if (type !== "all") params.set("type", type);
      if (risk !== "all") params.set("risk", risk);
      const data = await api<{ items: PetListItem[]; metrics: typeof metrics; types: typeof types }>(
        `/api/pets?${params}`,
      );
      setItems(data.items);
      setMetrics(data.metrics);
      setTypes(data.types);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Ошибка загрузки");
    } finally {
      setLoading(false);
    }
  }, [debounced, status, type, risk]);

  useEffect(() => {
    load();
  }, [load]);

  const changeArchiveStatus = async (pet: PetListItem, nextStatus: "active" | "archived", reason = "") => {
    setArchiving(true);
    try {
      await api(`/api/pets/${pet.id}/status`, {
        method: "POST",
        body: JSON.stringify({ status: nextStatus, reason }),
      });
      toast.success(nextStatus === "archived" ? "Питомец перемещён в архив" : "Питомец восстановлен");
      setArchiveTarget(null);
      if (inspectPet?.id === pet.id) setInspectPet(null);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось изменить статус питомца");
    } finally {
      setArchiving(false);
    }
  };

  const openCreateDrawer = () => {
    window.dispatchEvent(new CustomEvent("heew:close-copilot"));
    setEditingPet(null);
    setFormOpen(true);
  };

  const openEditDrawer = (pet: PetListItem) => {
    window.dispatchEvent(new CustomEvent("heew:close-copilot"));
    setInspectPet(null);
    setEditingPet({
      id: pet.id,
      alias: pet.alias,
      type: pet.type,
      breed: pet.breed,
      sex: pet.sex,
      birthday: pet.birthday,
      weight: pet.weight,
      color: pet.color,
      chipNumber: pet.chipNumber,
      reproductiveStatus: pet.reproductiveStatus,
      clientId: pet.clientId,
      clientName: pet.clientName,
    });
    setFormOpen(true);
  };

  const activeSegment: "all" | "alerts" | "vaccine_due" | "archived" =
    status === "archived"
      ? "archived"
      : risk === "alerts"
        ? "alerts"
        : risk === "vaccine_due"
          ? "vaccine_due"
          : "all";

  const applySegment = (segment: "all" | "alerts" | "vaccine_due" | "archived") => {
    if (segment === "archived") {
      setStatus("archived");
      setRisk("all");
      return;
    }
    if (segment === "alerts" || segment === "vaccine_due") {
      setStatus("active");
      setRisk(segment);
      return;
    }
    setStatus("all");
    setRisk("all");
  };

  return (
    <div className="w-full max-w-none space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1
          className="text-[21px] font-semibold leading-tight tracking-[-0.02em] text-[#111318]"
          style={{ fontFamily: "var(--font-heading)" }}
        >
          Питомцы
        </h1>
        {canManage && (
          <Button
            className="h-[34px] bg-[#111318] px-3.5 text-[13px] font-medium text-white hover:bg-[#232732]"
            onClick={openCreateDrawer}
          >
            <Plus className="size-4" />
            Новый питомец
          </Button>
        )}
      </div>

      <section
        aria-label="Показатели питомцев"
        className="grid grid-cols-2 divide-y divide-[#EEF0F3] overflow-hidden rounded-[10px] border border-[#E4E7EC] bg-white lg:grid-cols-4 lg:divide-x lg:divide-y-0"
      >
        {[
          { key: "all", label: "Всего пациентов", value: metrics.total, icon: PawPrint },
          { key: "active", label: "Активные", value: metrics.active, icon: Activity },
          { key: "deceased", label: "Умершие", value: metrics.deceased, icon: HeartPulse },
          { key: "archived", label: "В архиве", value: metrics.archived, icon: FileText },
        ].map((m) => {
          const Icon = m.icon;
          const activeFilter = status === m.key && risk === "all";
          return (
            <button
              key={m.label}
              type="button"
              onClick={() => {
                setStatus(m.key);
                setRisk("all");
              }}
              className={cn(
                "flex min-w-0 flex-col gap-1 px-4 py-3 text-left transition-colors hover:bg-[#FAFBFB]",
                activeFilter && "bg-[#FAFBFB]",
              )}
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className={cn("truncate text-[12px] font-medium", activeFilter ? "text-[#111318]" : "text-[#525866]")}>
                  {m.label}
                </span>
                <Icon className={cn("size-3.5 shrink-0", activeFilter ? "text-[#0F766E]" : "text-[#868C98]")} />
              </div>
              <span
                className="text-[20px] font-semibold leading-tight tracking-[-0.02em] tabular-nums text-[#111318]"
                style={{ fontFamily: "var(--font-heading)" }}
              >
                {m.value}
              </span>
            </button>
          );
        })}
      </section>

      <div className="flex min-w-0 flex-wrap items-center gap-2 rounded-[10px] border border-[#E4E7EC] bg-white p-2.5">
        <div className="flex items-center rounded-lg bg-[#ECEEF2] p-0.5">
          {([
            ["all", "Все"],
            ["alerts", "С рисками"],
            ["vaccine_due", "Вакцинация ≤30 дн."],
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
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Кличка, владелец, телефон, чип…"
          />
        </div>
        <Filter value={status} onChange={setStatus} options={[["all", "Все статусы"], ...Object.entries(statusLabels)]} />
        <AnimalTypeFilter value={type} onChange={setType} types={types} />
      </div>

      <UniversalRecordView
        objectCode="pet"
        fixedType="table"
        records={items}
        loading={loading}
        defaultColumnCodes={["alias", "client_id", "alerts_count", "last_visit_at", "next_visit_at"]}
        primaryFieldCode="alias"
        valueMap={(pet) => ({
          id: pet.id,
          alias: pet.alias,
          type: animalTypeLabel(pet.type),
          breed: pet.breed,
          sex: domainLabel("petSex", pet.sex),
          birthday: pet.birthday,
          client_id: pet.clientName,
          last_visit_at: pet.lastVisitAt,
          next_visit_at: pet.nextVisitAt || pet.nextVaccineAt,
          next_vaccine_at: pet.nextVaccineAt,
          alerts_count: pet.alertsCount,
          status: domainLabel("petStatus", pet.status),
        })}
        renderValue={(fieldCode, _value, pet) => {
          if (fieldCode === "alias") {
            return (
              <div className="flex min-w-0 items-center gap-2.5">
                {pet.photoDataUrl ? (
                  <img
                    src={pet.photoDataUrl}
                    alt={pet.alias}
                    className="size-8 shrink-0 rounded-lg border border-[#E4E7EC] object-cover"
                  />
                ) : (
                  <AnimalTypeIcon type={pet.type} className="size-8 shrink-0" iconClassName="size-4" />
                )}
                <div className="min-w-0">
                  <a
                    href={`/pets/${pet.id}`}
                    onClick={(event) => {
                      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                      event.preventDefault();
                      event.stopPropagation();
                      navigate(`/pets/${pet.id}`);
                    }}
                    className="block truncate font-medium text-[#111318] hover:text-[#0F766E] hover:underline"
                  >
                    {pet.alias}
                  </a>
                  <div className="truncate text-xs text-[#525866]">
                    {animalTypeLabel(pet.type)}
                    {pet.breed ? ` · ${pet.breed}` : ""}
                    {pet.birthday ? ` · ${age(pet.birthday)}` : ""}
                  </div>
                </div>
              </div>
            );
          }
          if (fieldCode === "client_id") {
            return (
              <div className="min-w-0">
                <a
                  href={`/clients/${pet.clientId}`}
                  onClick={(event) => {
                    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                    event.preventDefault();
                    event.stopPropagation();
                    navigate(`/clients/${pet.clientId}`);
                  }}
                  className="block truncate font-medium text-[#111318] hover:text-[#0F766E] hover:underline"
                >
                  {pet.clientName}
                </a>
                <div className="truncate text-xs text-[#525866] tabular-nums">
                  {pet.clientPhone || "Телефон не указан"}
                </div>
              </div>
            );
          }
          if (fieldCode === "alerts_count") {
            const vacDays = daysUntil(pet.nextVaccineAt);
            if (pet.alertsCount > 0) {
              return (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#B42318] tabular-nums">
                  <span className="size-1.5 rounded-full bg-[#B42318]" />
                  Риски · {pet.alertsCount}
                </span>
              );
            }
            if (vacDays !== null && vacDays < 0) {
              return (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#B42318]">
                  <span className="size-1.5 rounded-full bg-[#B42318]" />
                  Просрочена вакцина
                </span>
              );
            }
            if (vacDays !== null && vacDays <= 30) {
              return (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F766E] tabular-nums">
                  <span className="size-1.5 rounded-full bg-[#0F766E]" />
                  Вакцина через {vacDays} дн.
                </span>
              );
            }
            return (
              <span className="inline-flex items-center gap-1.5 text-xs text-[#525866]">
                <span className="size-1.5 rounded-full bg-[#0F766E]" />
                Стабилен
              </span>
            );
          }
          if (fieldCode === "next_visit_at") {
            if (pet.nextVisitAt) {
              return <span className="font-medium text-[#0F766E] tabular-nums">{date(pet.nextVisitAt)}</span>;
            }
            if (pet.nextVaccineAt) {
              return <span className="text-xs text-[#525866] tabular-nums">Вакцина · {date(pet.nextVaccineAt)}</span>;
            }
            return <span className="text-[#868C98]">—</span>;
          }
          if (fieldCode === "last_visit_at") {
            return <span className="tabular-nums text-[#525866]">{date(pet.lastVisitAt)}</span>;
          }
          if (fieldCode === "type") {
            return (
              <span className="flex min-w-0 items-center gap-2">
                <AnimalTypeIcon type={pet.type} className="size-6" iconClassName="size-3.5" />
                <span className="truncate">{animalTypeLabel(pet.type)}</span>
              </span>
            );
          }
          return undefined;
        }}
        onOpenRecord={(pet) => {
          window.dispatchEvent(new CustomEvent("heew:close-copilot"));
          setInspectPet(pet);
        }}
        getRecordActions={(pet) => [
          {
            id: "book",
            label: "Записать на приём",
            onSelect: () => navigate(`/appointments?new=1&clientId=${pet.clientId}&petId=${pet.id}`),
          },
          {
            id: "open",
            label: "Открыть карточку",
            onSelect: () => navigate(`/pets/${pet.id}`),
          },
          ...(canManage
            ? [
                {
                  id: "edit",
                  label: "Редактировать",
                  onSelect: () => openEditDrawer(pet),
                },
                pet.status === "archived"
                  ? {
                      id: "restore",
                      label: "Восстановить",
                      onSelect: () => void changeArchiveStatus(pet, "active"),
                    }
                  : {
                      id: "archive",
                      label: "Переместить в архив",
                      destructive: true,
                      onSelect: () => setArchiveTarget(pet),
                    },
              ]
            : []),
        ]}
      />

      {inspectPet && (
        <PetQuickInspector
          pet={inspectPet}
          canManage={canManage}
          onClose={() => setInspectPet(null)}
          onOpenCard={() => {
            const id = inspectPet.id;
            setInspectPet(null);
            navigate(`/pets/${id}`);
          }}
          onEdit={() => openEditDrawer(inspectPet)}
          onBookAppointment={() => {
            const { clientId, id } = inspectPet;
            setInspectPet(null);
            navigate(`/appointments?new=1&clientId=${clientId}&petId=${id}`);
          }}
          onOpenClient={(clientId) => {
            setInspectPet(null);
            navigate(`/clients/${clientId}`);
          }}
        />
      )}

      <PetFormDrawer
        open={formOpen}
        onOpenChange={setFormOpen}
        initial={editingPet}
        onSaved={() => {
          void load();
        }}
      />

      <ArchiveRecordDialog
        open={Boolean(archiveTarget)}
        onOpenChange={(open) => !open && setArchiveTarget(null)}
        title={`Переместить «${archiveTarget?.alias || "питомца"}» в архив?`}
        description="Питомец исчезнет из активного реестра. Медкарты, приёмы и вся клиническая история сохранятся и будут доступны после восстановления."
        loading={archiving}
        onConfirm={(reason) => (archiveTarget ? changeArchiveStatus(archiveTarget, "archived", reason) : undefined)}
      />
    </div>
  );
}

/* ───────────────────── Pet Card (/pets/:id) ───────────────────── */

function PetCard({ petId, navigate }: { petId: number; navigate: Navigate }) {
  const { user } = useAuth();
  const canManage = Boolean(user?.permissions.includes("pets.manage"));
  const canWrite = Boolean(user?.permissions.includes("medical_records.write"));
  const [data, setData] = useState<DetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState("overview");
  const [editDrawerOpen, setEditDrawerOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [archiving, setArchiving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await api<DetailResponse>(`/api/pets/${petId}`));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Ошибка загрузки");
    } finally {
      setLoading(false);
    }
  }, [petId]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading || !data) return <Empty text="Загружаем карточку питомца…" />;
  const { pet } = data;

  const changeArchiveStatus = async (status: "active" | "archived", reason = "") => {
    setArchiving(true);
    try {
      await api(`/api/pets/${pet.id}/status`, {
        method: "POST",
        body: JSON.stringify({ status, reason }),
      });
      toast.success(status === "archived" ? "Питомец перемещён в архив" : "Питомец восстановлен");
      setArchiveOpen(false);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось изменить статус питомца");
    } finally {
      setArchiving(false);
    }
  };

  const allergies = data.clinicalSummary.conditions.filter((item) => item.conditionType === "allergy");
  const chronic = data.clinicalSummary.conditions.filter((item) => item.conditionType === "chronic");
  const nextVaccination = data.vaccinations
    .filter((item) => item.nextDueAt)
    .sort((left, right) => String(left.nextDueAt).localeCompare(String(right.nextDueAt)))[0];
  const latestWeight = pet.latestWeight || pet.weight || data.clinicalSummary.weights[0]?.weight || null;
  const vacDays = nextVaccination?.nextDueAt ? daysUntil(String(nextVaccination.nextDueAt)) : null;

  const tabs = [
    { id: "overview", label: "Обзор" },
    { id: "timeline", label: `История · ${data.timeline.length}` },
    { id: "visits", label: `Приёмы · ${data.appointments.length}` },
    { id: "medicine", label: `Медицина · ${data.medicalRecords.length}` },
    { id: "files", label: `Файлы · ${data.attachments.length}` },
    { id: "profile", label: "Профиль" },
    ...(data.invoices.length ? [{ id: "finance", label: `Финансы · ${data.invoices.length}` }] : []),
  ];

  return (
    <>
      <div className="w-full max-w-none space-y-4">
        {/* Верхняя полоса навигации и действий */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2 text-sm">
            <button
              type="button"
              onClick={() => navigate("/pets")}
              className="inline-flex h-[34px] items-center gap-1.5 rounded-lg border border-[#E4E7EC] bg-white px-3 text-[13px] font-medium text-[#111318] transition-colors hover:bg-[#F9FAFB]"
            >
              <ArrowLeft className="size-3.5 text-[#525866]" />
              Питомцы
            </button>
            <span className="text-[#868C98]">/</span>
            <span className="truncate text-[13px] font-medium text-[#525866]">
              {pet.alias}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <TaskCreateDialog
              context={{
                clientId: pet.clientId,
                clientName: pet.clientName,
                petId: pet.id,
                petName: pet.alias,
              }}
              label="Новая задача"
            />
            {canManage && (
              <Button
                variant="outline"
                className="h-[34px] border-[#E4E7EC] bg-white px-3 text-[13px] font-medium text-[#111318] hover:bg-[#F9FAFB]"
                onClick={() => setEditDrawerOpen(true)}
              >
                <Pencil className="size-4 text-[#525866]" />
                Редактировать
              </Button>
            )}
            {canManage && (
              <RecordActionsMenu
                compact
                label="Дополнительные действия"
                className="size-[34px] border border-[#E4E7EC] bg-white text-[#111318] hover:bg-[#F9FAFB]"
                actions={[
                  {
                    id: "full-edit",
                    label: "Расширенная форма профиля",
                    onSelect: () => navigate(`/pets/${pet.id}/edit`),
                  },
                  pet.status === "archived"
                    ? {
                        id: "restore",
                        label: "Восстановить",
                        onSelect: () => void changeArchiveStatus("active"),
                      }
                    : {
                        id: "archive",
                        label: "Переместить в архив",
                        destructive: true,
                        onSelect: () => setArchiveOpen(true),
                      },
                ]}
              />
            )}
            <Button
              className="h-[34px] bg-[#111318] px-3.5 text-[13px] font-medium text-white hover:bg-[#232732]"
              onClick={() => navigate(`/appointments?new=1&clientId=${pet.clientId}&petId=${pet.id}`)}
            >
              <CalendarPlus className="size-4" />
              Записать на приём
            </Button>
          </div>
        </div>

        {/* Единый верхний профиль + KPI-лента питомца */}
        <section className="overflow-hidden rounded-[10px] border border-[#E4E7EC] bg-white">
          <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
            <div className="flex min-w-0 items-center gap-3.5">
              <PetAvatar pet={pet} large />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1
                    className="truncate text-[21px] font-semibold tracking-[-0.02em] text-[#111318]"
                    style={{ fontFamily: "var(--font-heading)" }}
                  >
                    {pet.alias}
                  </h1>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FAFBFB] px-2 py-0.5 text-[11px] font-medium text-[#525866] border border-[#E4E7EC]">
                    <span className={cn("size-1.5 rounded-full", statusDotClass(pet.status))} />
                    {domainLabel("petStatus", pet.status)}
                  </span>
                  {allergies.length > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#FEF3F2] px-2 py-0.5 text-[11px] font-medium text-[#B42318]">
                      Аллергия: {allergies.map((a) => a.name).join(", ")}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-[#525866]">
                  {animalTypeLabel(pet.type)}
                  {pet.breed ? ` · ${pet.breed}` : ""} · {age(pet.birthday)} · {domainLabel("petSex", pet.sex)}
                </p>
              </div>
            </div>

            <a
              href={`/clients/${pet.clientId}`}
              onClick={(event) => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                navigate(`/clients/${pet.clientId}`);
              }}
              className="inline-flex h-[34px] items-center gap-2 rounded-lg border border-[#E4E7EC] bg-[#FAFBFB] px-3 text-[13px] font-medium text-[#111318] transition-colors hover:bg-[#F2F4F7]"
            >
              <UserRound className="size-3.5 text-[#525866]" />
              <span className="truncate max-w-[200px]">{pet.clientName}</span>
              {pet.clientPhone && (
                <span className="text-xs font-normal text-[#525866] tabular-nums">
                  · {pet.clientPhone}
                </span>
              )}
            </a>
          </div>

          <div className="grid grid-cols-2 divide-y divide-[#EEF0F3] border-t border-[#EEF0F3] bg-[#FAFBFB] lg:grid-cols-4 lg:divide-x lg:divide-y-0">
            <div className="px-5 py-3">
              <div className="text-[11px] font-medium text-[#525866]">Текущий вес</div>
              <div
                className="mt-0.5 text-[18px] font-semibold tracking-[-0.02em] text-[#111318] tabular-nums"
                style={{ fontFamily: "var(--font-heading)" }}
              >
                {latestWeight ? `${latestWeight} кг` : "Не измерен"}
              </div>
              <div className="mt-0.5 text-[11px] text-[#868C98] tabular-nums">
                {data.clinicalSummary.weights[0]?.recordedAt
                  ? `Замер: ${date(data.clinicalSummary.weights[0].recordedAt)}`
                  : "Нет замеров в медкартах"}
              </div>
            </div>

            <div className="px-5 py-3">
              <div className="text-[11px] font-medium text-[#525866]">Визиты</div>
              <div
                className="mt-0.5 text-[18px] font-semibold tracking-[-0.02em] text-[#111318] tabular-nums"
                style={{ fontFamily: "var(--font-heading)" }}
              >
                {data.appointments.length}
              </div>
              <div className="mt-0.5 text-[11px] text-[#868C98] tabular-nums">
                {pet.lastVisitAt ? `Последний: ${date(pet.lastVisitAt)}` : "Визитов ещё не было"}
              </div>
            </div>

            <div className="px-5 py-3">
              <div className="text-[11px] font-medium text-[#525866]">Вакцинация</div>
              <div
                className={cn(
                  "mt-0.5 text-[18px] font-semibold tracking-[-0.02em] tabular-nums",
                  vacDays !== null && vacDays < 0
                    ? "text-[#B42318]"
                    : vacDays !== null && vacDays <= 30
                      ? "text-[#0F766E]"
                      : "text-[#111318]",
                )}
                style={{ fontFamily: "var(--font-heading)" }}
              >
                {nextVaccination?.nextDueAt ? date(nextVaccination.nextDueAt) : "Не задана"}
              </div>
              <div className="mt-0.5 truncate text-[11px] text-[#868C98]">
                {nextVaccination?.vaccineName
                  ? vacDays !== null && vacDays < 0
                    ? `${String(nextVaccination.vaccineName)} · просрочена`
                    : String(nextVaccination.vaccineName)
                  : "Нет запланированных прививок"}
              </div>
            </div>

            <div className="px-5 py-3">
              <div className="text-[11px] font-medium text-[#525866]">Назначения и риски</div>
              <div
                className="mt-0.5 text-[18px] font-semibold tracking-[-0.02em] text-[#111318] tabular-nums"
                style={{ fontFamily: "var(--font-heading)" }}
              >
                {data.clinicalSummary.prescriptions.length}
              </div>
              <div className="mt-0.5 text-[11px] text-[#868C98]">
                {chronic.length ? `Хроника: ${chronic.length}` : "Хронических не указано"}
              </div>
            </div>
          </div>
        </section>

        {/* 2-колоночное рабочее пространство */}
        <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[310px_minmax(0,1fr)]">
          <aside className="min-w-0 space-y-4 rounded-[10px] border border-[#E4E7EC] bg-white p-4 lg:sticky lg:top-16">
            <RecordContextSection className="border-t-0 pt-0" title="Владелец">
              <button
                type="button"
                className="flex w-full items-center gap-3 rounded-lg border border-[#E4E7EC] bg-[#FAFBFB] p-2.5 text-left transition-colors hover:bg-[#F2F4F7]"
                onClick={() => navigate(`/clients/${pet.clientId}`)}
              >
                <span className="grid size-8 shrink-0 place-items-center rounded-full border border-[#E4E7EC] bg-white text-[#525866]">
                  <UserRound className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <b className="block truncate text-[13px] font-medium text-[#111318]">{pet.clientName}</b>
                  <span className="block truncate text-xs text-[#525866] tabular-nums">
                    {pet.clientPhone || pet.clientEmail || "Контакты не указаны"}
                  </span>
                </span>
                <ExternalLink className="size-3.5 shrink-0 text-[#868C98]" />
              </button>
            </RecordContextSection>

            <RecordContextSection title="Идентификация и детали">
              <RecordFact label="Окрас" value={pet.color || "—"} />
              <RecordFact
                label="Репродукция"
                value={
                  pet.reproductiveStatus && pet.reproductiveStatus !== "unknown"
                    ? domainLabel("reproductiveStatus", pet.reproductiveStatus)
                    : "—"
                }
              />
              <RecordFact label="Чип" value={<span className="tabular-nums">{pet.chipNumber || "—"}</span>} />
              <RecordFact label="Паспорт" value={<span className="tabular-nums">{pet.passportNumber || "—"}</span>} />
              {pet.tattooNumber && <RecordFact label="Клеймо" value={pet.tattooNumber} />}
              {pet.labNumber && <RecordFact label="Лабораторный №" value={pet.labNumber} />}
            </RecordContextSection>
          </aside>

          <section className="min-w-0 overflow-hidden rounded-[10px] border border-[#E4E7EC] bg-white">
            <nav
              className="overflow-x-auto overflow-y-hidden border-b border-[#EEF0F3]"
              aria-label="Разделы карточки питомца"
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
              {tab === "overview" && <Overview data={data} navigate={navigate} />}
              {tab === "timeline" && (
                <Timeline
                  petId={pet.id}
                  items={data.timeline}
                  canWrite={canWrite}
                  navigate={navigate}
                  onCommented={load}
                />
              )}
              {tab === "visits" && <VisitsTab appointments={data.appointments} navigate={navigate} />}
              {tab === "medicine" && (
                <div className="space-y-6">
                  <Medicine data={data} navigate={navigate} />
                  <PetAnamnesisEditor
                    petId={pet.id}
                    petType={pet.type}
                    initial={data.anamnesis}
                    canWrite={canWrite}
                    onSaved={load}
                  />
                  <VaccinesTab vaccinations={data.vaccinations} />
                </div>
              )}
              {tab === "files" && (
                <Files
                  petId={pet.id}
                  items={data.attachments as unknown as PetFile[]}
                  canWrite={canWrite || canManage}
                  navigate={navigate}
                  onChanged={load}
                />
              )}
              {tab === "profile" && (
                <ProfileTab
                  pet={pet}
                  canManage={canManage}
                  onEdit={() => setEditDrawerOpen(true)}
                  onFullEdit={() => navigate(`/pets/${pet.id}/edit`)}
                />
              )}
              {tab === "finance" && (
                <SectionBlock title="Финансы питомца">
                  <Rows
                    items={data.invoices}
                    fields={[
                      ["invoiceDate", "Дата"],
                      ["status", "Статус"],
                      ["amount", "Сумма"],
                      ["paidAmount", "Оплачено"],
                    ]}
                    dateFields={["invoiceDate"]}
                    labelKinds={{ status: "invoiceStatus" }}
                    moneyFields={["amount", "paidAmount"]}
                    onOpen={() => navigate("/billing")}
                    openLabel="В счета"
                  />
                </SectionBlock>
              )}
            </div>
          </section>
        </div>
      </div>

      <PetFormDrawer
        open={editDrawerOpen}
        onOpenChange={setEditDrawerOpen}
        initial={{
          id: pet.id,
          alias: pet.alias,
          type: pet.type,
          breed: pet.breed,
          sex: pet.sex,
          birthday: pet.birthday,
          weight: pet.weight,
          color: pet.color,
          chipNumber: pet.chipNumber,
          reproductiveStatus: pet.reproductiveStatus,
          passportNumber: pet.passportNumber,
          clientId: pet.clientId,
          clientName: pet.clientName,
        }}
        onSaved={() => void load()}
      />

      <ArchiveRecordDialog
        open={archiveOpen}
        onOpenChange={setArchiveOpen}
        title={`Переместить «${pet.alias}» в архив?`}
        description="Питомец исчезнет из активного реестра. Медкарты, приёмы и вся клиническая история сохранятся и будут доступны после восстановления."
        loading={archiving}
        onConfirm={(reason) => changeArchiveStatus("archived", reason)}
      />
    </>
  );
}

/* ───────────────────── Overview (v3 flat, no duplication) ───────────────────── */

function Overview({ data, navigate }: { data: DetailResponse; navigate: Navigate }) {
  const weights = [...data.clinicalSummary.weights].reverse();
  const temperatures = [...data.medicalRecords]
    .filter((i) => Number(i.temperature) > 0)
    .reverse()
    .slice(-12)
    .map((i) => Number(i.temperature));
  const pet = data.pet;
  const allergies = data.clinicalSummary.conditions.filter((c) => c.conditionType === "allergy");
  const chronic = data.clinicalSummary.conditions.filter((c) => c.conditionType === "chronic");
  const nextAppointment = data.appointments.find((a) =>
    ["scheduled", "planned", "confirmed", "arrived"].includes(String(a.status)),
  );
  const prescriptions = data.clinicalSummary.prescriptions;

  return (
    <div className="space-y-6">
      {(allergies.length > 0 || chronic.length > 0) && (
        <SectionBlock title="Клинические риски">
          <div className="grid gap-4 sm:grid-cols-2">
            {allergies.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#B42318]">
                  <AlertTriangle className="size-3.5" />
                  Аллергии
                </div>
                <div className="divide-y divide-[#FECACA] rounded-lg border border-[#FECACA] bg-[#FEF3F2]">
                  {allergies.map((i) => (
                    <div key={i.id} className="px-3.5 py-2.5">
                      <b className="text-[13px] font-medium text-[#B42318]">{i.name}</b>
                      {i.details && <p className="mt-0.5 text-xs text-[#B42318]/80">{i.details}</p>}
                    </div>
                  ))}
                </div>
              </div>
            )}
            {chronic.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#525866]">
                  <HeartPulse className="size-3.5" />
                  Хронические состояния
                </div>
                <div className="divide-y divide-[#EEF0F3] rounded-lg border border-[#E4E7EC] bg-[#FAFBFB]">
                  {chronic.map((i) => (
                    <div key={i.id} className="px-3.5 py-2.5">
                      <b className="text-[13px] font-medium text-[#111318]">{i.name}</b>
                      {i.details && <p className="mt-0.5 text-xs text-[#525866]">{i.details}</p>}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </SectionBlock>
      )}

      <SectionBlock title="Динамика показателей">
        <div className="grid gap-6 sm:grid-cols-2 sm:gap-0 sm:divide-x sm:divide-[#EEF0F3]">
          <div className="sm:pr-6">
            <div className="mb-1.5 text-xs font-medium text-[#525866]">Вес</div>
            <Sparkline values={weights.map((i) => i.weight)} suffix="кг" />
          </div>
          <div className="sm:pl-6">
            <div className="mb-1.5 text-xs font-medium text-[#525866]">Температура</div>
            <Sparkline values={temperatures} suffix="°C" />
          </div>
        </div>
      </SectionBlock>

      <div className="grid gap-6 border-t border-[#EEF0F3] pt-5 xl:grid-cols-2">
        <div>
          <h2 className="mb-3 text-[13px] font-semibold text-[#111318]">Активные назначения</h2>
          {prescriptions.length > 0 ? (
            <div className="divide-y divide-[#EEF0F3] border-y border-[#EEF0F3]">
              {prescriptions.slice(0, 5).map((p) => (
                <div key={p.id} className="py-2.5">
                  <div className="text-[13px] font-medium text-[#111318]">{p.name}</div>
                  <div className="text-xs text-[#525866]">
                    {[p.dosage, p.frequency, p.duration].filter(Boolean).join(" · ") || "Схема не указана"}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[13px] text-[#868C98]">Активных назначений нет</p>
          )}
        </div>

        <div>
          <h2 className="mb-3 text-[13px] font-semibold text-[#111318]">Ближайший приём</h2>
          {nextAppointment ? (
            <div className="flex items-center justify-between gap-3 border-y border-[#EEF0F3] py-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-[13px] font-medium text-[#111318] tabular-nums">
                  <span className="size-1.5 rounded-full bg-[#0F766E]" />
                  {date(nextAppointment.appointmentAt)}
                </div>
                <div className="mt-0.5 truncate text-xs text-[#525866]">
                  {String(nextAppointment.doctorName || "Врач не назначен")}
                  {nextAppointment.branchName ? ` · ${String(nextAppointment.branchName)}` : ""}
                </div>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="h-8 shrink-0 border-[#E4E7EC] bg-white text-xs"
                onClick={() => navigate(`/appointments/${nextAppointment.id}`)}
              >
                Открыть
              </Button>
            </div>
          ) : (
            <p className="text-[13px] text-[#868C98]">Запланированных приёмов нет</p>
          )}
        </div>
      </div>

      {pet.note && (
        <SectionBlock title="Заметка о пациенте">
          <ClinicalRichContent html={pet.note} />
        </SectionBlock>
      )}
    </div>
  );
}

/* ───────────────────── Profile (hide empty fields by default) ───────────────────── */

function ProfileTab({
  pet,
  canManage,
  onEdit,
  onFullEdit,
}: {
  pet: PetDetail;
  canManage: boolean;
  onEdit: () => void;
  onFullEdit: () => void;
}) {
  const [showEmpty, setShowEmpty] = useState(false);

  const sections: Array<{ title: string; fields: Array<{ label: string; value: string; filled: boolean }> }> = [
    {
      title: "Основное",
      fields: [
        { label: "Кличка", value: pet.alias || "", filled: Boolean(pet.alias) },
        { label: "Вид", value: animalTypeLabel(pet.type), filled: Boolean(pet.type && pet.type !== "unknown") },
        { label: "Порода", value: pet.breed || "", filled: Boolean(pet.breed) },
        { label: "Пол", value: domainLabel("petSex", pet.sex), filled: Boolean(pet.sex && pet.sex !== "unknown") },
        { label: "Дата рождения", value: pet.birthday ? formatClinicDate(pet.birthday) : "", filled: Boolean(pet.birthday) },
        { label: "Окрас", value: pet.color || "", filled: Boolean(pet.color) },
        {
          label: "Репродуктивный статус",
          value: domainLabel("reproductiveStatus", pet.reproductiveStatus),
          filled: Boolean(pet.reproductiveStatus && pet.reproductiveStatus !== "unknown"),
        },
        { label: "Вес", value: pet.weight ? `${pet.weight} кг` : "", filled: Boolean(pet.weight) },
      ],
    },
    {
      title: "Документы и идентификация",
      fields: [
        { label: "Номер чипа", value: pet.chipNumber || "", filled: Boolean(pet.chipNumber) },
        {
          label: "Дата чипирования",
          value: pet.chipImplantedAt ? formatClinicDate(pet.chipImplantedAt) : "",
          filled: Boolean(pet.chipImplantedAt),
        },
        { label: "Место установки чипа", value: pet.chipImplantLocation || "", filled: Boolean(pet.chipImplantLocation) },
        { label: "Клеймо", value: pet.tattooNumber || "", filled: Boolean(pet.tattooNumber) },
        { label: "Паспорт", value: pet.passportNumber || "", filled: Boolean(pet.passportNumber) },
        { label: "Лабораторный №", value: pet.labNumber || "", filled: Boolean(pet.labNumber) },
        { label: "Страховой полис", value: pet.insurancePolicy || "", filled: Boolean(pet.insurancePolicy) },
        {
          label: "Срок полиса",
          value: pet.insuranceExpiresAt ? formatClinicDate(pet.insuranceExpiresAt) : "",
          filled: Boolean(pet.insuranceExpiresAt),
        },
      ],
    },
    {
      title: "Медицинские особенности",
      fields: [
        { label: "Группа крови", value: pet.bloodType || "", filled: Boolean(pet.bloodType) },
        { label: "Тип шерсти", value: pet.coatType || "", filled: Boolean(pet.coatType) },
        { label: "Размерная категория", value: pet.sizeCategory || "", filled: Boolean(pet.sizeCategory) },
        { label: "Темперамент", value: pet.temperament || "", filled: Boolean(pet.temperament) },
        { label: "Особые приметы", value: pet.distinguishingMarks || "", filled: Boolean(pet.distinguishingMarks) },
        { label: "Происхождение", value: pet.acquisitionSource || "", filled: Boolean(pet.acquisitionSource) },
        {
          label: "Дата появления",
          value: pet.acquiredAt ? formatClinicDate(pet.acquiredAt) : "",
          filled: Boolean(pet.acquiredAt),
        },
      ],
    },
  ];

  const emptyCount = sections.reduce(
    (sum, s) => sum + s.fields.filter((f) => !f.filled).length,
    0,
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] text-[#525866]">
          Показаны заполненные сведения профиля
          {emptyCount > 0 && !showEmpty ? ` · скрыто пустых полей: ${emptyCount}` : ""}
        </p>
        <div className="flex items-center gap-2">
          {emptyCount > 0 && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 border-[#E4E7EC] bg-white text-xs"
              onClick={() => setShowEmpty((v) => !v)}
            >
              {showEmpty ? "Скрыть пустые" : `Показать все поля (${emptyCount})`}
            </Button>
          )}
          {canManage && (
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 border-[#E4E7EC] bg-white text-xs"
                onClick={onEdit}
              >
                <Pencil className="size-3.5" />
                Быстрое редактирование
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-8 text-xs text-[#525866]"
                onClick={onFullEdit}
              >
                Полная форма
              </Button>
            </>
          )}
        </div>
      </div>

      {sections.map((section) => {
        const visibleFields = showEmpty ? section.fields : section.fields.filter((f) => f.filled);
        if (!visibleFields.length) return null;
        return (
          <SectionBlock key={section.title} title={section.title}>
            <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
              {visibleFields.map((field) => (
                <Small key={field.label} label={field.label} value={field.filled ? field.value : "Не указано"} />
              ))}
            </div>
          </SectionBlock>
        );
      })}

      {pet.status === "deceased" && (
        <SectionBlock title="Статус">
          <div className="grid gap-4 sm:grid-cols-3">
            <Small label="Статус" value={domainLabel("petStatus", pet.status)} />
            <Small label="Дата смерти" value={pet.deathDate ? formatClinicDate(pet.deathDate) : "—"} />
            <Small label="Причина" value={pet.deathNote || "—"} />
          </div>
        </SectionBlock>
      )}

      {pet.note && (
        <SectionBlock title="Заметка">
          <ClinicalRichContent html={pet.note} />
        </SectionBlock>
      )}
    </div>
  );
}

/* ───────────────────── Timeline (v3 + Drawer) ───────────────────── */

function Timeline({
  petId,
  items,
  canWrite,
  navigate,
  onCommented,
}: {
  petId: number;
  items: TimelineItem[];
  canWrite: boolean;
  navigate: Navigate;
  onCommented: () => void;
}) {
  const [kindFilter, setKindFilter] = useState("all");
  const [selected, setSelected] = useState<TimelineItem | null>(null);
  const [comment, setComment] = useState("");
  const [saving, setSaving] = useState(false);

  const labels: Record<string, string> = {
    appointmentAt: "Дата приёма",
    administeredAt: "Дата вакцинации",
    nextDueAt: "Следующая вакцинация",
    createdAt: "Создано",
    updatedAt: "Обновлено",
    transferredAt: "Дата смены владельца",
    doctorName: "Врач",
    complaint: "Жалобы",
    diagnosis: "Диагноз",
    description: "Описание",
    recommendation: "Рекомендации",
    weight: "Вес",
    temperature: "Температура",
    status: "Статус",
    recordType: "Тип записи",
    branchName: "Филиал",
    channel: "Канал",
    amount: "Сумма",
    visitResultNote: "Результат",
    vaccineName: "Вакцина",
    disease: "Заболевание",
    batchNumber: "Серия",
    scheme: "Схема",
    reactions: "Реакции",
    notes: "Примечания",
    title: "Название",
    priority: "Приоритет",
    dueAt: "Срок",
    fromClientName: "Прежний владелец",
    toClientName: "Новый владелец",
    reason: "Причина",
    transferredBy: "Изменил",
  };

  const kindLabel: Record<string, string> = {
    all: "Все события",
    medical: "Медкарты",
    appointment: "Приёмы",
    vaccination: "Вакцинации",
    task: "Задачи",
    owner: "Владельцы",
    file: "Файлы",
  };

  const filteredItems = useMemo(
    () => (kindFilter === "all" ? items : items.filter((i) => i.kind === kindFilter)),
    [items, kindFilter],
  );

  useEffect(() => {
    if (!selected) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelected(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selected]);

  const send = async () => {
    if (!selected || !hasRichContent(comment)) return;
    setSaving(true);
    try {
      await api(`/api/pets/${petId}/timeline/${selected.kind}/${selected.item.id}/comments`, {
        method: "POST",
        body: JSON.stringify({ comment }),
      });
      toast.success("Комментарий добавлен в историю");
      setComment("");
      onCommented();
      setSelected({
        ...selected,
        comments: [
          ...selected.comments,
          { id: Date.now(), comment, createdAt: new Date().toISOString(), authorName: "Вы" },
        ],
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Ошибка комментария");
    } finally {
      setSaving(false);
    }
  };

  const entityPath = selected
    ? {
        medical: `/medical-records/${selected.item.id}`,
        appointment: `/appointments/${selected.item.id}`,
        task: `/tasks/${selected.item.id}`,
      }[selected.kind] || null
    : null;

  return (
    <>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15px] font-semibold text-[#111318]">Единая история пациента</h2>
          <div className="flex flex-wrap gap-1 rounded-lg bg-[#ECEEF2] p-0.5">
            {Object.entries(kindLabel).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setKindFilter(k)}
                className={cn(
                  "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                  kindFilter === k ? "bg-white text-[#111318]" : "text-[#525866] hover:text-[#111318]",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="divide-y divide-[#EEF0F3] border-y border-[#EEF0F3]">
          {filteredItems.map((item, index) => (
            <button
              key={`${item.kind}-${index}`}
              type="button"
              onClick={() => setSelected(item)}
              className="grid w-full items-center gap-2 px-4 py-3 text-left transition-colors hover:bg-[#F9FAFB] sm:grid-cols-[120px_1fr_auto]"
            >
              <span className="text-xs text-[#868C98] tabular-nums">{date(item.at)}</span>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    className={cn(
                      "size-1.5 shrink-0 rounded-full",
                      item.kind === "medical" || item.kind === "vaccination"
                        ? "bg-[#0F766E]"
                        : "bg-[#98A2B3]",
                    )}
                  />
                  <b className="truncate text-[13px] font-medium text-[#111318]">{item.title}</b>
                </div>
                <p className="pl-3.5 text-xs text-[#525866]">
                  {{
                    medical: "Медкарта",
                    appointment: "Приём",
                    vaccination: "Вакцинация",
                    task: "Задача",
                    owner: "Смена владельца",
                    file: "Файл",
                  }[item.kind] || "Событие"}
                </p>
              </div>
              <span className="text-xs font-medium text-[#525866] tabular-nums">
                {item.comments.length ? `Комментарии · ${item.comments.length}` : "Подробнее"}
              </span>
            </button>
          ))}
          {!filteredItems.length && <Empty text="Событий по выбранному фильтру пока нет" />}
        </div>
      </div>

      {selected &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex justify-end bg-[#111318]/30"
            role="dialog"
            aria-modal="true"
            onClick={(e) => {
              if (e.target === e.currentTarget) setSelected(null);
            }}
          >
            <div className="flex h-dvh max-h-dvh w-full max-w-[520px] flex-col border-l border-[#E4E7EC] bg-white">
              <header className="flex shrink-0 items-start justify-between gap-3 border-b border-[#EEF0F3] px-6 py-4">
                <div className="min-w-0">
                  <h2
                    className="truncate text-[17px] font-semibold tracking-[-0.02em] text-[#111318]"
                    style={{ fontFamily: "var(--font-heading)" }}
                  >
                    {selected.title}
                  </h2>
                  <p className="mt-0.5 text-xs text-[#525866] tabular-nums">
                    {date(selected.at)} · подробности события
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  aria-label="Закрыть панель"
                  className="grid size-8 shrink-0 place-items-center rounded-lg text-[#525866] hover:bg-[#F2F4F7]"
                >
                  <X className="size-4" />
                </button>
              </header>

              <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
                {entityPath && (
                  <div className="flex justify-end">
                    <Button
                      size="sm"
                      className="h-8 bg-[#111318] text-xs text-white hover:bg-[#232732]"
                      onClick={() => {
                        setSelected(null);
                        navigate(entityPath);
                      }}
                    >
                      <ExternalLink className="size-3.5" />
                      Открыть связанную карточку
                    </Button>
                  </div>
                )}

                <div className="grid gap-3 rounded-[10px] border border-[#E4E7EC] bg-[#FAFBFB] p-4 sm:grid-cols-2">
                  {Object.entries(selected.item)
                    .filter(
                      ([key, value]) =>
                        !["id", "source", "url", "contextType", "contextId"].includes(key) &&
                        value !== null &&
                        value !== "",
                    )
                    .map(([key, value]) => (
                      <div
                        key={key}
                        className={cn(
                          ["complaint", "diagnosis", "description", "recommendation", "notes", "visitResultNote", "caption"].includes(
                            key,
                          ) && "sm:col-span-2",
                        )}
                      >
                        <div className="text-[11px] font-medium text-[#868C98]">
                          {labels[key] ||
                            ({
                              fileName: "Файл",
                              mimeType: "Тип",
                              sizeBytes: "Размер",
                              authorName: "Добавил",
                              caption: "Комментарий",
                            } as Record<string, string>)[key] ||
                            "Сведения"}
                        </div>
                        {["complaint", "diagnosis", "description", "recommendation", "notes", "visitResultNote"].includes(
                          key,
                        ) ? (
                          <ClinicalRichContent html={String(value)} />
                        ) : (
                          <div className="whitespace-pre-wrap text-[13px] text-[#111318]">
                            {["appointmentAt", "administeredAt", "nextDueAt", "createdAt", "updatedAt", "transferredAt", "dueAt"].includes(
                              key,
                            )
                              ? date(value)
                              : key === "status"
                                ? domainLabel(
                                    selected.kind === "task"
                                      ? "taskStatus"
                                      : selected.kind === "medical"
                                        ? "medicalStatus"
                                        : "appointmentStatus",
                                    value,
                                  )
                                : key === "channel"
                                  ? domainLabel("appointmentChannel", value)
                                  : key === "priority"
                                    ? domainLabel("taskPriority", value)
                                    : key === "mimeType"
                                      ? fileTypeLabel(value)
                                      : key === "sizeBytes"
                                        ? formatFileSize(value)
                                        : String(value)}
                          </div>
                        )}
                      </div>
                    ))}
                </div>

                {selected.kind !== "file" && (
                  <div className="space-y-3 border-t border-[#EEF0F3] pt-4">
                    <h3 className="text-[13px] font-semibold text-[#111318]">Комментарии врачей</h3>
                    <div className="space-y-2">
                      {selected.comments.map((item) => (
                        <div key={item.id} className="rounded-lg border border-[#EEF0F3] bg-[#FAFBFB] p-3">
                          <div className="flex justify-between text-xs text-[#868C98] tabular-nums">
                            <span>{item.authorName}</span>
                            <span>{date(item.createdAt)}</span>
                          </div>
                          <ClinicalRichContent html={item.comment} />
                        </div>
                      ))}
                      {!selected.comments.length && (
                        <p className="text-[13px] text-[#868C98]">Комментариев пока нет</p>
                      )}
                    </div>
                    {canWrite && (
                      <div className="space-y-2 pt-2">
                        <ClinicalRichEditor
                          value={comment}
                          onChange={setComment}
                          petId={petId}
                          contextType={`timeline_${selected.kind}_${selected.item.id}`}
                          minHeight="80px"
                          placeholder="Добавить комментарий…"
                        />
                        <div className="flex justify-end">
                          <Button
                            size="sm"
                            className="bg-[#111318] text-white hover:bg-[#232732]"
                            disabled={saving || !hasRichContent(comment)}
                            onClick={send}
                          >
                            {saving ? "Отправка…" : "Комментировать"}
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

/* ───────────────────── Medicine ───────────────────── */

function Medicine({ data, navigate }: { data: DetailResponse; navigate: Navigate }) {
  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <SectionBlock title="Медицинские записи">
        <Rows
          items={data.medicalRecords}
          fields={[
            ["createdAt", "Дата"],
            ["doctorName", "Врач"],
            ["diagnosis", "Диагноз"],
            ["status", "Статус"],
          ]}
          dateFields={["createdAt"]}
          labelKinds={{ status: "medicalStatus" }}
          onOpen={(item) => navigate(`/medical-records/${item.id}`)}
          openLabel="Открыть"
        />
      </SectionBlock>
      <SectionBlock title="Активные назначения">
        {data.clinicalSummary.prescriptions.length > 0 ? (
          <div className="divide-y divide-[#EEF0F3] border-y border-[#EEF0F3]">
            {data.clinicalSummary.prescriptions.map((i) => (
              <div key={i.id} className="py-2.5">
                <b className="text-[13px] font-medium text-[#111318]">{i.name}</b>
                <p className="text-xs text-[#525866]">
                  {[i.dosage, i.frequency, i.duration].filter(Boolean).join(" · ") || "Схема не указана"}
                </p>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-[13px] text-[#868C98]">Активных назначений нет</p>
        )}
      </SectionBlock>
    </div>
  );
}

/* ───────────────────── Visits Tab ───────────────────── */

function VisitsTab({ appointments, navigate }: { appointments: Array<Record<string, unknown>>; navigate: Navigate }) {
  const next = appointments.find((a) => ["scheduled", "planned", "confirmed", "arrived"].includes(String(a.status)));
  return (
    <SectionBlock title="Приёмы питомца">
      {next && (
        <div className="mb-4 flex items-center gap-3 rounded-lg border border-[#CCFBF1] bg-[#E6F4F2] px-3.5 py-2.5 text-[13px] text-[#0F766E]">
          <Clock className="size-4 shrink-0" />
          <span className="tabular-nums">
            Ближайший приём: <b>{date(next.appointmentAt)}</b>
            {String(next.doctorName || "") && <span> · {String(next.doctorName)}</span>}
          </span>
          <Button
            size="sm"
            variant="outline"
            className="ml-auto h-7 border-[#0F766E]/30 bg-white text-xs text-[#0F766E] hover:bg-[#FAFBFB]"
            onClick={() => navigate(`/appointments/${next.id}`)}
          >
            Открыть
          </Button>
        </div>
      )}
      <Rows
        items={appointments}
        fields={[
          ["appointmentAt", "Дата"],
          ["doctorName", "Врач"],
          ["branchName", "Филиал"],
          ["status", "Статус"],
        ]}
        dateFields={["appointmentAt"]}
        labelKinds={{ status: "appointmentStatus" }}
        onOpen={(item) => navigate(`/appointments/${item.id}`)}
        openLabel="Открыть"
      />
    </SectionBlock>
  );
}

/* ───────────────────── Vaccines Tab ───────────────────── */

function VaccinesTab({ vaccinations }: { vaccinations: Array<Record<string, unknown>> }) {
  return (
    <SectionBlock title="Вакцинации">
      {vaccinations.length > 0 &&
        (() => {
          const nextVac = vaccinations
            .filter((v) => v.nextDueAt)
            .sort((a, b) => String(a.nextDueAt).localeCompare(String(b.nextDueAt)))[0];
          if (!nextVac) return null;
          const days = daysUntil(String(nextVac.nextDueAt));
          const isOverdue = days !== null && days < 0;
          const isSoon = days !== null && days <= 30;
          return (
            <div
              className={cn(
                "mb-4 flex items-center gap-2.5 rounded-lg border px-3.5 py-2.5 text-[13px]",
                isOverdue
                  ? "border-[#FECACA] bg-[#FEF3F2] text-[#B42318]"
                  : isSoon
                    ? "border-[#CCFBF1] bg-[#E6F4F2] text-[#0F766E]"
                    : "border-[#E4E7EC] bg-[#FAFBFB] text-[#111318]",
              )}
            >
              <Syringe className="size-4 shrink-0" />
              <span className="tabular-nums">
                Следующая вакцинация: <b>{String(nextVac.vaccineName)}</b> — {date(nextVac.nextDueAt)}
                {isOverdue && <span className="ml-1 font-medium">· Просрочена</span>}
                {isSoon && !isOverdue && <span className="ml-1">· Через {days} дн.</span>}
              </span>
            </div>
          );
        })()}
      <Rows
        items={vaccinations}
        fields={[
          ["administeredAt", "Дата"],
          ["vaccineName", "Вакцина"],
          ["batchNumber", "Серия"],
          ["nextDueAt", "Следующая"],
        ]}
        dateFields={["administeredAt", "nextDueAt"]}
      />
    </SectionBlock>
  );
}

/* ───────────────────── Files (drag & drop) ───────────────────── */

function Files({
  petId,
  items,
  canWrite,
  navigate,
  onChanged,
}: {
  petId: number;
  items: PetFile[];
  canWrite: boolean;
  navigate: Navigate;
  onChanged: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [caption, setCaption] = useState("");
  const [uploading, setUploading] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState<PetFile | null>(null);
  const [archiveReason, setArchiveReason] = useState("");
  const [archiving, setArchiving] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const handleFiles = (fileList: FileList | null) => {
    const f = fileList?.[0];
    if (!f) return;
    if (f.size > 25 * 1024 * 1024) {
      toast.error("Файл должен быть не больше 25 МБ");
      return;
    }
    setFile(f);
  };

  const upload = async () => {
    if (!file) return;
    setUploading(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("Не удалось прочитать файл"));
        reader.readAsDataURL(file);
      });
      await api(`/api/pets/${petId}/media`, {
        method: "POST",
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type || "application/octet-stream",
          dataUrl,
          contextType: "pet_file",
          caption,
        }),
      });
      toast.success("Файл добавлен в историю питомца");
      setFile(null);
      setCaption("");
      onChanged();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Ошибка загрузки");
    } finally {
      setUploading(false);
    }
  };

  const confirmArchive = async () => {
    if (!archiveTarget || !archiveReason.trim()) return;
    setArchiving(true);
    try {
      await api(`/api/clinical-media/${archiveTarget.id}/archive`, {
        method: "POST",
        body: JSON.stringify({ reason: archiveReason }),
      });
      toast.success("Файл перемещён в архив");
      setArchiveTarget(null);
      setArchiveReason("");
      onChanged();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Ошибка архивирования");
    } finally {
      setArchiving(false);
    }
  };

  return (
    <SectionBlock title="Файлы и клинические медиа">
      {canWrite && (
        <div
          className={cn(
            "mb-4 flex flex-col items-center justify-center gap-2 rounded-[10px] border border-dashed p-5 text-center transition-colors",
            dragOver ? "border-[#0F766E] bg-[#E6F4F2]/40" : "border-[#D0D5DD] bg-[#FAFBFB] hover:border-[#98A2B3]",
          )}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            handleFiles(e.dataTransfer.files);
          }}
        >
          <Upload className="size-6 text-[#868C98]" />
          <div>
            <b className="text-[13px] font-medium text-[#111318]">Перетащите файл сюда</b>
            <p className="text-xs text-[#525866]">Фото, видео, PDF, Word, DICOM до 25 МБ</p>
          </div>
          <Label className="mt-1 inline-flex h-8 cursor-pointer items-center gap-2 rounded-md bg-[#111318] px-3 text-xs font-medium text-white hover:bg-[#232732]">
            Выбрать файл
            <Input
              className="hidden"
              type="file"
              accept="image/*,video/*,.pdf,.doc,.docx,.dcm,.txt"
              onChange={(event) => handleFiles(event.target.files)}
            />
          </Label>
        </div>
      )}

      {file && (
        <div className="mb-4 grid gap-2 rounded-lg border border-[#E4E7EC] bg-[#FAFBFB] p-3 sm:grid-cols-[minmax(0,1fr)_minmax(200px,1fr)_auto]">
          <div className="min-w-0">
            <b className="block truncate text-[13px] text-[#111318]">{file.name}</b>
            <span className="text-xs text-[#525866] tabular-nums">{formatFileSize(file.size)}</span>
          </div>
          <Input value={caption} onChange={(event) => setCaption(event.target.value)} placeholder="Комментарий к файлу" />
          <div className="flex gap-2">
            <Button className="bg-[#111318] text-white hover:bg-[#232732]" disabled={uploading} onClick={upload}>
              {uploading ? "Загрузка…" : "Загрузить"}
            </Button>
            <Button variant="ghost" onClick={() => setFile(null)}>
              Отмена
            </Button>
          </div>
        </div>
      )}

      <div className="divide-y divide-[#EEF0F3] border-y border-[#EEF0F3]">
        {items.map((item) => {
          const context = fileContext(item);
          const isImage = item.mimeType.startsWith("image/");
          const isVideo = item.mimeType.startsWith("video/");
          return (
            <article
              key={`${item.source}-${item.id}`}
              className="grid gap-3 p-3 sm:grid-cols-[80px_minmax(0,1fr)_auto]"
            >
              <a
                href={item.url}
                target="_blank"
                rel="noreferrer"
                className="grid h-16 w-20 place-items-center overflow-hidden rounded-lg border border-[#E4E7EC] bg-[#FAFBFB]"
              >
                {isImage ? (
                  <img src={item.url} alt={item.fileName} className="h-full w-full object-cover" />
                ) : isVideo ? (
                  <Video className="size-6 text-[#868C98]" />
                ) : (
                  <Paperclip className="size-6 text-[#868C98]" />
                )}
              </a>
              <div className="min-w-0">
                <a href={item.url} target="_blank" rel="noreferrer" className="block truncate text-[13px] font-medium text-[#111318] hover:underline">
                  {item.fileName}
                </a>
                <div className="flex flex-wrap items-center gap-x-2 text-xs text-[#525866] tabular-nums">
                  <span>{formatFileSize(item.sizeBytes)}</span>
                  <span>·</span>
                  <span>{fileTypeLabel(item.mimeType)}</span>
                  <span>·</span>
                  <span>{date(item.createdAt)}</span>
                  {item.authorName && (
                    <>
                      <span>·</span>
                      <span>{item.authorName}</span>
                    </>
                  )}
                </div>
                {context.path ? (
                  <button
                    type="button"
                    onClick={() => navigate(context.path)}
                    className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-[#0F766E] hover:underline"
                  >
                    {context.label} <ExternalLink className="size-3" />
                  </button>
                ) : (
                  <span className="mt-1 block text-xs text-[#868C98]">{context.label}</span>
                )}
                {item.caption && <p className="mt-1 text-xs text-[#525866]">{item.caption}</p>}
              </div>
              <div className="flex items-start gap-1">
                <a href={item.url} download={item.fileName} className="rounded-md p-1.5 text-[#525866] hover:bg-[#F2F4F7]">
                  <Download className="size-4" />
                </a>
                {canWrite && (
                  <button
                    type="button"
                    onClick={() => setArchiveTarget(item)}
                    className="rounded-md p-1.5 text-[#525866] hover:bg-[#F2F4F7]"
                  >
                    <Archive className="size-4" />
                  </button>
                )}
              </div>
            </article>
          );
        })}
        {!items.length && <Empty text="Файлов пока нет" />}
      </div>

      <AlertDialog open={Boolean(archiveTarget)} onOpenChange={(open) => !open && setArchiveTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Архивировать файл</AlertDialogTitle>
            <AlertDialogDescription>
              {archiveTarget ? `«${archiveTarget.fileName}» будет перемещён в архив. Укажите причину.` : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Input value={archiveReason} onChange={(e) => setArchiveReason(e.target.value)} placeholder="Причина архивирования…" />
          <AlertDialogFooter>
            <AlertDialogCancel disabled={archiving}>Отмена</AlertDialogCancel>
            <AlertDialogAction disabled={archiving || !archiveReason.trim()} onClick={confirmArchive}>
              {archiving ? "Архивирование…" : "Архивировать"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SectionBlock>
  );
}

function fileContext(item: PetFile) {
  if (item.contextType === "medical_record") return { label: `Медкарта №${item.contextId}`, path: `/medical-records/${item.contextId}` };
  if (item.contextType?.startsWith("timeline_appointment")) return { label: `Комментарий к приёму №${item.contextId}`, path: `/appointments/${item.contextId}` };
  if (item.contextType?.startsWith("timeline_medical")) return { label: `Комментарий к медкарте №${item.contextId}`, path: `/medical-records/${item.contextId}` };
  if (item.contextType?.startsWith("timeline_task")) return { label: `Комментарий к задаче №${item.contextId}`, path: `/tasks/${item.contextId}` };
  if (item.contextType === "medical_addendum") return { label: "Дополнение к медкарте", path: null };
  if (item.contextType?.startsWith("anamnesis_")) return { label: "Анамнез", path: null };
  if (item.contextType === "pet_note") return { label: "Заметка в профиле", path: null };
  return { label: "Файлы питомца", path: null };
}

/* ───────────────────── Shared v3 primitives ───────────────────── */

function Rows({
  items,
  fields,
  moneyFields = [],
  dateFields = [],
  labelKinds = {},
  onOpen,
  openLabel = "Открыть",
}: {
  items: Array<Record<string, unknown>>;
  fields: string[][];
  moneyFields?: string[];
  dateFields?: string[];
  labelKinds?: Record<string, DomainLabelKind>;
  onOpen?: (item: Record<string, unknown>) => void;
  openLabel?: string;
}) {
  return (
    <div className="overflow-x-auto border-y border-[#EEF0F3]">
      <table className="w-full text-[13px] tabular-nums">
        <thead className="border-b border-[#EEF0F3] bg-[#FAFBFB]">
          <tr className="text-left text-[11px] font-medium uppercase tracking-wider text-[#868C98]">
            {fields.map(([, label]) => (
              <th key={label} className="px-3.5 py-2.5 font-medium">
                {label}
              </th>
            ))}
            {onOpen && (
              <th className="w-24">
                <span className="sr-only">Действия</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody className="divide-y divide-[#EEF0F3]">
          {items.map((item, index) => (
            <tr
              key={String(item.id || index)}
              onClick={onOpen ? () => onOpen(item) : undefined}
              className={cn(onOpen && "cursor-pointer transition-colors hover:bg-[#F9FAFB]")}
            >
              {fields.map(([key]) => (
                <td key={key} className="px-3.5 py-2.5 text-[#111318]">
                  {dateFields.includes(key)
                    ? date(item[key])
                    : moneyFields.includes(key)
                      ? money(item[key])
                      : labelKinds[key]
                        ? domainLabel(labelKinds[key], item[key])
                        : displayValue(key, item[key])}
                </td>
              ))}
              {onOpen && (
                <td className="px-3 py-2 text-right">
                  <Button size="sm" variant="ghost" className="h-7 text-xs text-[#525866]" onClick={() => onOpen(item)}>
                    <ExternalLink className="size-3.5" />
                    {openLabel}
                  </Button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {!items.length && <Empty text="Записей пока нет" />}
    </div>
  );
}

function SectionBlock({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-[#EEF0F3] pt-5 first:border-t-0 first:pt-0">
      <h2 className="mb-3 text-[14px] font-semibold text-[#111318]">{title}</h2>
      {children}
    </section>
  );
}

function Small({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-[#868C98]">{label}</div>
      <div className="truncate text-[13px] font-medium text-[#111318] tabular-nums" title={value}>
        {value}
      </div>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <div className="flex min-h-24 items-center justify-center p-6 text-[13px] text-[#868C98]">{text}</div>;
}

function Filter({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: string[][] }) {
  return (
    <Select value={value} onValueChange={(next) => next && onChange(next)}>
      <SelectTrigger className="h-8 w-40 shrink-0 border-[#E4E7EC] bg-white text-[13px]">
        <SelectValue>{options.find(([id]) => id === value)?.[1] || value}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {options.map(([id, label]) => (
          <SelectItem key={id} value={id}>
            {label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function AnimalTypeFilter({
  value,
  onChange,
  types,
}: {
  value: string;
  onChange: (v: string) => void;
  types: Array<{ type: string; count: number }>;
}) {
  const selected = types.find((item) => item.type === value);
  return (
    <Select value={value} onValueChange={(next) => next && onChange(next)}>
      <SelectTrigger className="h-8 w-44 shrink-0 border-[#E4E7EC] bg-white text-[13px]">
        <SelectValue>
          {value === "all" ? (
            "Все виды"
          ) : (
            <span className="flex items-center gap-2">
              <AnimalTypeIcon type={selected?.type} className="size-5" />
              {animalTypeLabel(selected?.type)}
            </span>
          )}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">
          <span className="flex items-center gap-2">
            <span className="flex size-5 items-center justify-center rounded-full bg-[#F2F4F7]">
              <PawPrint className="size-3" />
            </span>
            Все виды
          </span>
        </SelectItem>
        {types.map((item) => (
          <SelectItem key={item.type} value={item.type}>
            <span className="flex items-center gap-2">
              <AnimalTypeIcon type={item.type} className="size-5" />
              <span>
                {animalTypeLabel(item.type)} · {item.count}
              </span>
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function PetAvatar({ pet, large = false }: { pet: Pick<PetListItem, "alias" | "photoDataUrl" | "type">; large?: boolean }) {
  return pet.photoDataUrl ? (
    <img
      src={pet.photoDataUrl}
      alt={pet.alias}
      className={cn("shrink-0 rounded-[10px] border border-[#E4E7EC] object-cover", large ? "size-16" : "size-11")}
    />
  ) : (
    <div className="shrink-0 text-center">
      <AnimalTypeIcon type={pet.type} className={large ? "size-16" : "size-11"} />
    </div>
  );
}

function Sparkline({ values, suffix }: { values: number[]; suffix: string }) {
  const points = useMemo(() => {
    if (values.length < 2) return "";
    const min = Math.min(...values);
    const max = Math.max(...values);
    const range = max - min || 1;
    return values
      .map((v, i) => `${(i / (values.length - 1)) * 100},${36 - ((v - min) / range) * 30}`)
      .join(" ");
  }, [values]);

  if (!values.length) {
    return <div className="text-[13px] text-[#868C98]">Нет измерений</div>;
  }

  if (values.length === 1) {
    return (
      <div>
        <div
          className="text-[22px] font-semibold leading-tight tracking-[-0.025em] text-[#111318] tabular-nums"
          style={{ fontFamily: "var(--font-heading)" }}
        >
          {values[0]} {suffix}
        </div>
        <div className="mt-1 text-xs text-[#868C98]">Одно измерение · график появится после следующего визита</div>
      </div>
    );
  }

  return (
    <div>
      <svg viewBox="0 0 100 40" className="h-20 w-full overflow-visible">
        <polyline
          points={points}
          fill="none"
          stroke="#0F766E"
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <div className="mt-1 flex justify-between text-xs text-[#868C98] tabular-nums">
        <span>
          {values[0]} {suffix}
        </span>
        <b className="text-[#111318]">
          {values.at(-1)} {suffix}
        </b>
      </div>
    </div>
  );
}
