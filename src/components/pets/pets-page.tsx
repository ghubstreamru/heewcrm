import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity, AlertTriangle, CalendarDays, Camera,
  FileText, HeartPulse, Archive, Download, ExternalLink, Paperclip,
  PawPrint, Search, Upload, UserRound, Video, Stethoscope, Clock, Syringe, Pencil,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ArchiveRecordDialog } from "@/components/ui/archive-record-dialog";
import { RecordActionsMenu } from "@/components/ui/record-actions-menu";
import { UniversalRecordView } from "@/components/metadata/universal-record-view";
import { useEffectiveRecordLayout } from "@/components/metadata/record-layout";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ClinicalPetHeader, type ClinicalPetSummary } from "@/components/medical/clinical-pet-header";
import { ClinicalRichContent, ClinicalRichEditor } from "@/components/medical/clinical-rich-editor";
import { PetAnamnesisEditor } from "@/components/pets/pet-anamnesis-editor";
import { TaskCreateDialog } from "@/components/tasks/task-create-dialog";
import { RecordContextSection, RecordFact, RecordWorkspace } from "@/components/ui/record-workspace";
import { AnimalTypeIcon } from "@/components/clients/animal-type-icon";
import { animalTypeLabel } from "@/components/clients/animal-type-data";
import { useAuth } from "@/context/auth-context";
import { formatClinicDate } from "@/lib/clinic-time";
import { domainLabel, fileTypeLabel, formatFileSize, type DomainLabelKind } from "@/lib/domain-labels";
import { cn } from "@/lib/utils";

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", headers: { "Content-Type": "application/json", ...options?.headers }, ...options });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Не удалось выполнить запрос");
  return data;
}

interface PetListItem {
  id: number; alias: string; type: string; breed: string; sex: string; birthday: string | null; weight: number | null;
  latestWeight: number | null; color: string; chipNumber: string; status: string; photoDataUrl: string;
  reproductiveStatus: string; clientId: number; clientName: string; clientPhone: string; lastVisitAt: string | null;
  nextVisitAt: string | null; alertsCount: number; nextVaccineAt: string | null;
}
interface PetDetail extends PetListItem {
  labNumber: string; note: string; deathDate: string | null; deathNote: string; passportNumber: string;
  insurancePolicy: string; distinguishingMarks: string; clientEmail: string; createdAt: string; tattooNumber: string;
  insuranceExpiresAt: string | null; chipImplantedAt: string | null; chipImplantLocation: string; bloodType: string;
  coatType: string; sizeCategory: string; temperament: string; acquiredAt: string | null; acquisitionSource: string;
  birthDateEstimated: number;
}
interface TimelineComment { id: number; comment: string; createdAt: string; authorName: string; }
interface TimelineItem { kind: string; at: string; title: string; item: Record<string, unknown>; comments: TimelineComment[]; }
interface DetailResponse {
  pet: PetDetail; clinicalSummary: ClinicalPetSummary; anamnesis: Record<string, string>; timeline: TimelineItem[];
  medicalRecords: Array<Record<string, unknown>>; appointments: Array<Record<string, unknown>>;
  vaccinations: Array<Record<string, unknown>>; tasks: Array<Record<string, unknown>>;
  attachments: Array<Record<string, unknown>>; ownerHistory: Array<Record<string, unknown>>; invoices: Array<Record<string, unknown>>;
}
interface PetFile { id: number; fileName: string; mimeType: string; sizeBytes: number; createdAt: string; contextType: string; contextId: string; caption: string; authorName: string; source: string; url: string; }
type Navigate = (path: string) => void;

const statusLabels: Record<string, string> = { active: "Активные", deceased: "Умершие", archived: "В архиве" };
function date(value: unknown) { return value ? formatClinicDate(String(value)) : "—"; }
function money(value: unknown) { return `${Number(value || 0).toLocaleString("ru-RU")} ₽`; }
function displayValue(key: string, value: unknown) {
  const kinds: Record<string, DomainLabelKind> = { status: "appointmentStatus", channel: "appointmentChannel", priority: "taskPriority" };
  return kinds[key] ? domainLabel(kinds[key], value) : String(value ?? "—");
}
function hasRichContent(value: string) { return value.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, "").trim().length > 0 || /<(img|video)\b/i.test(value); }
function age(birthday: string | null) {
  if (!birthday) return "Возраст не указан";
  const born = new Date(birthday); const now = new Date();
  let months = (now.getFullYear() - born.getFullYear()) * 12 + now.getMonth() - born.getMonth();
  if (now.getDate() < born.getDate()) months--;
  return months < 12 ? `${Math.max(months, 0)} мес.` : `${Math.floor(months / 12)} г. ${months % 12 ? `${months % 12} мес.` : ""}`.trim();
}

function daysUntil(dateStr: string | null): number | null {
  if (!dateStr) return null;
  const target = new Date(dateStr);
  const now = new Date();
  return Math.ceil((target.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
}

export function PetsPage({ petId, navigate }: { petId: number | null; navigate: Navigate }) {
  return petId ? <PetCard petId={petId} navigate={navigate} /> : <PetsRegistry navigate={navigate} />;
}

function PetsRegistry({ navigate }: { navigate: Navigate }) {
  const { user } = useAuth(); const canManage = Boolean(user?.permissions.includes("pets.manage"));
  const [items, setItems] = useState<PetListItem[]>([]); const [metrics, setMetrics] = useState({ total: 0, active: 0, deceased: 0, archived: 0 });
  const [types, setTypes] = useState<Array<{ type: string; count: number }>>([]); const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState(""); const [status, setStatus] = useState("active"); const [type, setType] = useState("all"); const [risk, setRisk] = useState("all"); const [loading, setLoading] = useState(true);
  const [archiveTarget, setArchiveTarget] = useState<PetListItem | null>(null); const [archiving, setArchiving] = useState(false);
  useEffect(() => { const timer = setTimeout(() => setDebounced(search), 250); return () => clearTimeout(timer); }, [search]);
  const load = useCallback(async () => { setLoading(true); try { const params = new URLSearchParams({ search: debounced, status }); if (type !== "all") params.set("type", type); if (risk !== "all") params.set("risk", risk); const data = await api<{ items: PetListItem[]; metrics: typeof metrics; types: typeof types }>(`/api/pets?${params}`); setItems(data.items); setMetrics(data.metrics); setTypes(data.types); } catch (error) { toast.error(error instanceof Error ? error.message : "Ошибка загрузки"); } finally { setLoading(false); } }, [debounced, status, type, risk]);
  useEffect(() => { load(); }, [load]);
  const changeArchiveStatus = async (pet: PetListItem, nextStatus: "active" | "archived", reason = "") => { setArchiving(true); try { await api(`/api/pets/${pet.id}/status`, { method: "POST", body: JSON.stringify({ status: nextStatus, reason }) }); toast.success(nextStatus === "archived" ? "Питомец перемещён в архив" : "Питомец восстановлен"); setArchiveTarget(null); await load(); } catch (error) { toast.error(error instanceof Error ? error.message : "Не удалось изменить статус питомца"); } finally { setArchiving(false); } };
  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h1 className="text-2xl font-semibold">Питомцы</h1><p className="text-sm text-muted-foreground">Единый клинический реестр пациентов клиники</p></div>{canManage && <Button onClick={() => navigate("/clients")}><UserRound className="size-4" />Добавить через владельца</Button>}</div>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Metric label="Всего пациентов" value={metrics.total} icon={PawPrint} /><Metric label="Активные" value={metrics.active} icon={Activity} /><Metric label="Умершие" value={metrics.deceased} icon={HeartPulse} /><Metric label="В архиве" value={metrics.archived} icon={FileText} /></div>
    <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3">
      <div className="relative min-w-56 flex-1"><Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" /><Input className="pl-9" value={search} onChange={e => setSearch(e.target.value)} placeholder="Кличка, владелец, телефон, чип…" /></div>
      <Filter value={status} onChange={setStatus} options={Object.entries(statusLabels)} />
      <AnimalTypeFilter value={type} onChange={setType} types={types} />
      <Filter value={risk} onChange={setRisk} options={[["all", "Все риски"], ["alerts", "Есть клинические риски"], ["vaccine_due", "Вакцинация ≤ 30 дней"]]} />
    </div>
    <UniversalRecordView
      objectCode="pet"
      records={items}
      loading={loading}
      defaultColumnCodes={["alias", "type", "breed", "client_id", "last_visit_at", "next_visit_at", "alerts_count"]}
      primaryFieldCode="alias"
      valueMap={(pet) => ({
        id: pet.id, alias: pet.alias, type: animalTypeLabel(pet.type), breed: pet.breed,
        sex: domainLabel("petSex", pet.sex), birthday: pet.birthday, client_id: pet.clientName,
        last_visit_at: pet.lastVisitAt, next_visit_at: pet.nextVisitAt,
        next_vaccine_at: pet.nextVaccineAt, alerts_count: pet.alertsCount,
        status: domainLabel("petStatus", pet.status),
      })}
      renderValue={(fieldCode, _value, pet) => fieldCode === "type" ? <span className="flex min-w-0 items-center gap-2"><AnimalTypeIcon type={pet.type} className="size-6" iconClassName="size-3.5" /><span className="truncate">{animalTypeLabel(pet.type)}</span></span> : undefined}
      onOpenRecord={(pet) => navigate(`/pets/${pet.id}`)}
      getRecordActions={canManage ? (pet) => [pet.status === "archived" ? {
        id: "restore", label: "Восстановить", onSelect: () => void changeArchiveStatus(pet, "active"),
      } : {
        id: "archive", label: "Переместить в архив", destructive: true, onSelect: () => setArchiveTarget(pet),
      }] : undefined}
    />
    <div className="hidden overflow-hidden rounded-xl border bg-card" aria-hidden="true">
      {loading ? <Empty text="Загружаем пациентов…" /> : items.length ? <div className="divide-y">{items.map(pet => <button key={pet.id} onClick={() => navigate(`/pets/${pet.id}`)} className="grid w-full gap-3 p-4 text-left hover:bg-muted/40 md:grid-cols-[minmax(230px,1.3fr)_minmax(180px,1fr)_150px_150px] md:items-center">
        <div className="flex min-w-0 items-center gap-3"><PetAvatar pet={pet} /><div className="min-w-0"><div className="flex items-center gap-2"><b className="truncate">{pet.alias}</b><span className="text-xs text-muted-foreground">№{pet.id}</span>{pet.alertsCount > 0 && <AlertTriangle className="size-4 text-red-600" />}</div><div className="truncate text-xs text-muted-foreground"><b className="text-foreground">{animalTypeLabel(pet.type)}</b>{[pet.breed, age(pet.birthday)].filter(Boolean).map(value => ` · ${value}`)}</div></div></div>
        <div><div className="truncate text-sm font-medium">{pet.clientName}</div><div className="text-xs text-muted-foreground">{pet.clientPhone || "Телефон не указан"}</div></div>
        <Small label="Последний визит" value={date(pet.lastVisitAt)} /><Small label="Ближайшее событие" value={pet.nextVisitAt ? date(pet.nextVisitAt) : pet.nextVaccineAt ? `Вакцина · ${date(pet.nextVisitAt)}` : "—"} />
      </button>)}</div> : <Empty text="По выбранным условиям питомцы не найдены" />}
    </div>
    <ArchiveRecordDialog
      open={Boolean(archiveTarget)}
      onOpenChange={(open) => !open && setArchiveTarget(null)}
      title={`Переместить «${archiveTarget?.alias || "питомца"}» в архив?`}
      description="Питомец исчезнет из активного реестра. Медкарты, приёмы и вся клиническая история сохранятся и будут доступны после восстановления."
      loading={archiving}
      onConfirm={(reason) => archiveTarget ? changeArchiveStatus(archiveTarget, "archived", reason) : undefined}
    />
  </div>;
}

/* ───────────────────── Smart Alerts ───────────────────── */

function SmartAlerts({ data }: { data: DetailResponse }) {
  const alerts: Array<{ icon: typeof AlertTriangle; text: string; tone: "warning" | "danger" | "info" }> = [];
  const { pet, clinicalSummary, vaccinations } = data;

  const lastWeight = clinicalSummary.weights[0];
  if (!lastWeight) {
    alerts.push({ icon: Activity, text: "Вес не измерялся ни разу", tone: "warning" });
  } else {
    const days = daysUntil(lastWeight.recordedAt);
    if (days !== null && days < -30) {
      alerts.push({ icon: Activity, text: `Вес не измерялся более ${Math.abs(days)} дней`, tone: "warning" });
    }
  }

  const nextVaccination = vaccinations
    .filter((v: Record<string, unknown>) => v.nextDueAt)
    .sort((a: Record<string, unknown>, b: Record<string, unknown>) => String(a.nextDueAt).localeCompare(String(b.nextDueAt)))[0];
  if (nextVaccination) {
    const days = daysUntil(String(nextVaccination.nextDueAt));
    if (days !== null && days < 0) {
      alerts.push({ icon: Syringe, text: `Вакцинация «${nextVaccination.vaccineName}» просрочена на ${Math.abs(days)} дн.`, tone: "danger" });
    } else if (days !== null && days <= 30) {
      alerts.push({ icon: Syringe, text: `Вакцинация «${nextVaccination.vaccineName}» через ${days} дн.`, tone: "info" });
    }
  }

  const allergies = clinicalSummary.conditions.filter((c) => c.conditionType === "allergy");
  if (allergies.length) {
    alerts.push({ icon: AlertTriangle, text: `Зарегистрированы аллергии: ${allergies.map((a) => a.name).join(", ")}`, tone: "danger" });
  }

  if (pet.status === "active" && !pet.lastVisitAt) {
    alerts.push({ icon: Stethoscope, text: "Ни одного визита пока не было", tone: "info" });
  }

  if (!alerts.length) return null;

  return (
    <div className="flex flex-wrap gap-2">
      {alerts.map((alert, i) => (
        <div
          key={i}
          className={cn(
            "flex items-center gap-2 rounded-lg border px-3 py-2 text-sm",
            alert.tone === "danger" && "border-red-200 bg-red-50 text-red-800",
            alert.tone === "warning" && "border-amber-200 bg-amber-50 text-amber-800",
            alert.tone === "info" && "border-blue-200 bg-blue-50 text-blue-800",
          )}
        >
          <alert.icon className="size-4 shrink-0" />
          <span>{alert.text}</span>
        </div>
      ))}
    </div>
  );
}


/* ───────────────────── Pet Card ───────────────────── */

function PetCard({ petId, navigate }: { petId: number; navigate: Navigate }) {
  const { user } = useAuth(); const canManage = Boolean(user?.permissions.includes("pets.manage")); const canWrite = Boolean(user?.permissions.includes("medical_records.write"));
  const [data, setData] = useState<DetailResponse | null>(null); const [loading, setLoading] = useState(true); const [tab, setTab] = useState("overview");
  const [archiveOpen, setArchiveOpen] = useState(false); const [archiving, setArchiving] = useState(false);
  const { layout } = useEffectiveRecordLayout("pet");
  const load = useCallback(async () => { setLoading(true); try { setData(await api<DetailResponse>(`/api/pets/${petId}`)); } catch (error) { toast.error(error instanceof Error ? error.message : "Ошибка загрузки"); } finally { setLoading(false); } }, [petId]); useEffect(() => { load(); }, [load]);
  if (loading || !data) return <Empty text="Загружаем карточку питомца…" />;
  const { pet } = data;
  const changeArchiveStatus = async (status: "active" | "archived", reason = "") => {
    setArchiving(true);
    try {
      await api(`/api/pets/${pet.id}/status`, { method: "POST", body: JSON.stringify({ status, reason }) });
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
  const nextVaccination = data.vaccinations.filter((item) => item.nextDueAt).sort((left, right) => String(left.nextDueAt).localeCompare(String(right.nextDueAt)))[0];
  const tabs = [
    { id: "overview", label: layout?.tabs[0]?.label || "Обзор" },
    { id: "diary", label: "Дневник" },
    { id: "timeline", label: `История ${data.timeline.length}` },
    { id: "visits", label: `Приёмы ${data.appointments.length}` },
    { id: "medicine", label: `Медицина ${data.medicalRecords.length}` },
    { id: "files", label: `Файлы ${data.attachments.length}` },
    { id: "profile", label: "Профиль" },
    ...(data.invoices.length ? [{ id: "finance", label: `Финансы ${data.invoices.length}` }] : []),
  ];

  return <>
    <RecordWorkspace
      backLabel="К реестру питомцев"
      onBack={() => navigate("/pets")}
      activeTab={tab}
      onTabChange={setTab}
      tabs={tabs}
      actions={<>
        <TaskCreateDialog context={{ clientId: pet.clientId, clientName: pet.clientName, petId: pet.id, petName: pet.alias }} />
        {canManage && <Button variant="outline" onClick={() => navigate(`/pets/${pet.id}/edit`)}><Pencil className="size-4" />Редактировать</Button>}
        <Button onClick={() => navigate("/appointments")}><CalendarDays className="size-4" />Расписание</Button>
        {canManage && <RecordActionsMenu actions={[pet.status === "archived" ? { id: "restore", label: "Восстановить", onSelect: () => void changeArchiveStatus("active") } : { id: "archive", label: "Переместить в архив", destructive: true, onSelect: () => setArchiveOpen(true) }]} />}
      </>}
      sidebar={<div className="space-y-4">
        <div className="flex items-start gap-3">
          <PetAvatar pet={pet} large />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-xl font-semibold">{pet.alias}</h1>
              <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", pet.status === "active" ? "bg-emerald-100 text-emerald-800" : "bg-muted text-muted-foreground")}>{domainLabel("petStatus", pet.status)}</span>
            </div>
            <p className="mt-1 text-sm font-medium">{animalTypeLabel(pet.type)}{pet.breed ? ` · ${pet.breed}` : ""}</p>
            <p className="text-xs text-muted-foreground">{age(pet.birthday)} · {domainLabel("petSex", pet.sex)}</p>
          </div>
        </div>

        <RecordContextSection title="Владелец">
          <button type="button" className="flex w-full items-center gap-3 rounded-lg border p-3 text-left transition hover:bg-muted/40" onClick={() => navigate(`/clients/${pet.clientId}`)}>
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted"><UserRound className="size-4" /></span>
            <span className="min-w-0 flex-1"><b className="block truncate text-sm">{pet.clientName}</b><span className="block truncate text-xs text-muted-foreground">{pet.clientPhone || pet.clientEmail || "Контакты не указаны"}</span></span>
            <ExternalLink className="size-4 text-muted-foreground" />
          </button>
        </RecordContextSection>

        <RecordContextSection title="Ключевые сведения">
          <RecordFact label="Вес" value={(pet.latestWeight || pet.weight) ? `${pet.latestWeight || pet.weight} кг` : "Не измерен"} />
          <RecordFact label="Чип" value={pet.chipNumber || "Не установлен"} />
          <RecordFact label="Паспорт" value={pet.passportNumber || "Не указан"} />
          <RecordFact label="Вакцинация" value={nextVaccination?.nextDueAt ? date(nextVaccination.nextDueAt) : "Не запланирована"} tone={(daysUntil(String(nextVaccination?.nextDueAt || "")) ?? 0) < 0 ? "danger" : "default"} />
          <RecordFact label="Последний визит" value={date(pet.lastVisitAt)} />
        </RecordContextSection>

        <RecordContextSection title="Клинический контекст">
          <RecordFact label="Аллергии" value={allergies.length ? allergies.map((item) => item.name).join(", ") : "Нет"} tone={allergies.length ? "danger" : "default"} />
          <RecordFact label="Хронические" value={chronic.length ? chronic.map((item) => item.name).join(", ") : "Нет"} tone={chronic.length ? "warning" : "default"} />
          <RecordFact label="Назначения" value={data.clinicalSummary.prescriptions.length || "Нет"} />
        </RecordContextSection>
      </div>}
    >
      {tab === "overview" && <div className="space-y-4"><ClinicalPetHeader summary={data.clinicalSummary} sticky={false} /><SmartAlerts data={data} /><Overview data={data} /></div>}
      {tab === "diary" && <PetDiaryCRMTab petId={pet.id} />}
      {tab === "timeline" && <Timeline petId={pet.id} items={data.timeline} canWrite={canWrite} navigate={navigate} onCommented={load} />}
      {tab === "visits" && <VisitsTab appointments={data.appointments} navigate={navigate} />}
      {tab === "medicine" && <div className="space-y-4"><Medicine data={data} navigate={navigate} /><PetAnamnesisEditor petId={pet.id} petType={pet.type} initial={data.anamnesis} canWrite={canWrite} onSaved={load} /><VaccinesTab vaccinations={data.vaccinations} /></div>}
      {tab === "files" && <Files petId={pet.id} items={data.attachments as unknown as PetFile[]} canWrite={canWrite || canManage} navigate={navigate} onChanged={load} />}
      {tab === "profile" && <ProfileTab pet={pet} />}
      {tab === "finance" && <Panel title="Финансы питомца"><Rows items={data.invoices} fields={[["invoiceDate", "Дата"], ["status", "Статус"], ["amount", "Сумма"], ["paidAmount", "Оплачено"]]} dateFields={["invoiceDate"]} labelKinds={{ status: "invoiceStatus" }} moneyFields={["amount", "paidAmount"]} /></Panel>}
    </RecordWorkspace>

    <ArchiveRecordDialog
      open={archiveOpen}
      onOpenChange={setArchiveOpen}
      title={`Переместить «${pet.alias}» в архив?`}
      description="Питомец исчезнет из активного реестра. Медкарты, приёмы и вся клиническая история сохранятся и будут доступны после восстановления."
      loading={archiving}
      onConfirm={(reason) => changeArchiveStatus("archived", reason)}
    />
  </>;
}

/* ───────────────────── Overview (reordered) ───────────────────── */

function Overview({ data }: { data: DetailResponse }) {
  const weights = [...data.clinicalSummary.weights].reverse();
  const temperatures = [...data.medicalRecords].filter(i => Number(i.temperature) > 0).reverse().slice(-12).map(i => Number(i.temperature));
  const pet = data.pet;
  const allergies = data.clinicalSummary.conditions.filter(c => c.conditionType === "allergy");
  const chronic = data.clinicalSummary.conditions.filter(c => c.conditionType === "chronic");

  return (
    <div className="grid gap-5 xl:grid-cols-2">
      {/* Risks — first, most important */}
      {(allergies.length > 0 || chronic.length > 0) && (
        <div className="xl:col-span-2">
          <Panel title="Клинические риски">
            <div className="grid gap-4 sm:grid-cols-2">
              {allergies.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-sm font-medium text-red-700">
                    <AlertTriangle className="size-4" />Аллергии
                  </div>
                  {allergies.map(i => (
                    <div key={i.id} className="rounded-lg border border-red-200 bg-red-50 p-3">
                      <b className="text-sm">{i.name}</b>
                      {i.details && <p className="text-xs text-muted-foreground">{i.details}</p>}
                    </div>
                  ))}
                </div>
              )}
              {chronic.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-sm font-medium text-amber-700">
                    <HeartPulse className="size-4" />Хронические состояния
                  </div>
                  {chronic.map(i => (
                    <div key={i.id} className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                      <b className="text-sm">{i.name}</b>
                      {i.details && <p className="text-xs text-muted-foreground">{i.details}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Panel>
        </div>
      )}

      {/* Weight + Temperature together */}
      <Panel title="Вес и температура">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <div className="mb-2 text-xs font-medium text-muted-foreground">Вес</div>
            <Sparkline values={weights.map(i => i.weight)} suffix="кг" />
          </div>
          <div>
            <div className="mb-2 text-xs font-medium text-muted-foreground">Температура</div>
            <Sparkline values={temperatures} suffix="°C" />
          </div>
        </div>
      </Panel>

      {/* Identification */}
      <Panel title="Идентификация">
        <div className="grid gap-3 sm:grid-cols-2">
          <Small label="Вид" value={animalTypeLabel(pet.type)} />
          <Small label="Порода" value={pet.breed || "Не указана"} />
          <Small label="Клеймо" value={pet.tattooNumber || "Не указано"} />
          <Small label="Чипирование" value={[pet.chipNumber, pet.chipImplantedAt && date(pet.chipImplantedAt), pet.chipImplantLocation].filter(Boolean).join(" · ") || "Не указано"} />
          <Small label="Паспорт" value={pet.passportNumber || "Не указан"} />
          <Small label="Страхование" value={[pet.insurancePolicy, pet.insuranceExpiresAt && `до ${date(pet.insuranceExpiresAt)}`].filter(Boolean).join(" · ") || "Не указано"} />
        </div>
      </Panel>

      {/* Characteristics */}
      <Panel title="Особенности пациента">
        <div className="grid gap-3 sm:grid-cols-2">
          <Small label="Группа крови" value={pet.bloodType || "Не указана"} />
          <Small label="Шерсть / покров" value={pet.coatType || "Не указан"} />
          <Small label="Размер" value={pet.sizeCategory || "Не указан"} />
          <Small label="Темперамент" value={pet.temperament || "Не указан"} />
          <Small label="Происхождение" value={[pet.acquisitionSource, pet.acquiredAt && date(pet.acquiredAt)].filter(Boolean).join(" · ") || "Не указано"} />
          <Small label="Особые приметы" value={pet.distinguishingMarks || "Не указаны"} />
        </div>
      </Panel>

      {/* Note */}
      {pet.note && (
        <div className="xl:col-span-2">
          <Panel title="Заметка о пациенте"><ClinicalRichContent html={pet.note} /></Panel>
        </div>
      )}
    </div>
  );
}

/* ───────────────────── Profile (read-only) ───────────────────── */

function ProfileTab({ pet }: { pet: PetDetail }) {
  return (
    <div className="space-y-5">
      <div className="rounded-xl border bg-card p-5">
        <div className="flex items-center gap-5">
          <PetAvatar pet={pet} large />
          <div className="space-y-1">
            <h2 className="text-xl font-semibold">{pet.alias}</h2>
            <p className="text-sm text-muted-foreground">
              <b className="text-foreground">{animalTypeLabel(pet.type)}</b>
              {[pet.breed, age(pet.birthday), domainLabel("petSex", pet.sex)].filter(Boolean).map(v => ` · ${v}`)}
            </p>
          </div>
        </div>
      </div>

      <div className="rounded-xl border bg-card overflow-hidden">
        <div className="px-5 py-3.5 text-sm font-semibold border-b">Основное</div>
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <Small label="Кличка" value={pet.alias || "—"} />
          <Small label="Вид" value={animalTypeLabel(pet.type)} />
          <Small label="Порода" value={pet.breed || "Не указана"} />
          <Small label="Пол" value={domainLabel("petSex", pet.sex)} />
          <Small label="Дата рождения" value={pet.birthday ? formatClinicDate(pet.birthday) : "Не указана"} />
          <Small label="Окрас" value={pet.color || "Не указан"} />
          <Small label="Репродуктивный статус" value={domainLabel("reproductiveStatus", pet.reproductiveStatus)} />
          <Small label="Вес" value={pet.weight ? `${pet.weight} кг` : "Не измерен"} />
        </div>
      </div>

      <div className="rounded-xl border bg-card overflow-hidden">
        <div className="px-5 py-3.5 text-sm font-semibold border-b">Документы и идентификация</div>
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <Small label="Номер чипа" value={pet.chipNumber || "Не установлен"} />
          <Small label="Дата чипирования" value={pet.chipImplantedAt ? formatClinicDate(pet.chipImplantedAt) : "Не указана"} />
          <Small label="Место установки чипа" value={pet.chipImplantLocation || "Не указано"} />
          <Small label="Клеймо" value={pet.tattooNumber || "Не указано"} />
          <Small label="Паспорт" value={pet.passportNumber || "Не указан"} />
          <Small label="Лабораторный №" value={pet.labNumber || "Не указан"} />
          <Small label="Страховой полис" value={pet.insurancePolicy || "Не указан"} />
          <Small label="Срок полиса" value={pet.insuranceExpiresAt ? formatClinicDate(pet.insuranceExpiresAt) : "Не указан"} />
        </div>
      </div>

      <div className="rounded-xl border bg-card overflow-hidden">
        <div className="px-5 py-3.5 text-sm font-semibold border-b">Медицинские данные</div>
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <Small label="Группа крови" value={pet.bloodType || "Не указана"} />
          <Small label="Тип шерсти" value={pet.coatType || "Не указан"} />
          <Small label="Размерная категория" value={pet.sizeCategory || "Не указана"} />
          <Small label="Темперамент" value={pet.temperament || "Не указан"} />
          <Small label="Особые приметы" value={pet.distinguishingMarks || "Не указаны"} />
          <Small label="Происхождение" value={pet.acquisitionSource || "Не указано"} />
          <Small label="Дата появления" value={pet.acquiredAt ? formatClinicDate(pet.acquiredAt) : "Не указана"} />
        </div>
      </div>

      <div className="rounded-xl border bg-card overflow-hidden">
        <div className="px-5 py-3.5 text-sm font-semibold border-b">Статус</div>
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <Small label="Статус" value={domainLabel("petStatus", pet.status)} />
          {pet.status === "deceased" && <>
            <Small label="Дата смерти" value={pet.deathDate ? formatClinicDate(pet.deathDate) : "—"} />
            <Small label="Причина" value={pet.deathNote || "—"} />
          </>}
        </div>
      </div>

      {pet.note && (
        <div className="rounded-xl border bg-card overflow-hidden">
          <div className="px-5 py-3.5 text-sm font-semibold border-b">Заметка</div>
          <div className="p-5"><ClinicalRichContent html={pet.note} /></div>
        </div>
      )}
    </div>
  );
}

/* ───────────────────── Timeline ───────────────────── */

function Timeline({ petId, items, canWrite, navigate, onCommented }: { petId: number; items: TimelineItem[]; canWrite: boolean; navigate: Navigate; onCommented: () => void }) {
  const [selected, setSelected] = useState<TimelineItem | null>(null); const [comment, setComment] = useState(""); const [saving, setSaving] = useState(false);
  const labels: Record<string, string> = { appointmentAt: "Дата приёма", administeredAt: "Дата вакцинации", nextDueAt: "Следующая вакцинация", createdAt: "Создано", updatedAt: "Обновлено", transferredAt: "Дата смены владельца", doctorName: "Врач", complaint: "Жалобы", diagnosis: "Диагноз", description: "Описание", recommendation: "Рекомендации", weight: "Вес", temperature: "Температура", status: "Статус", recordType: "Тип записи", branchName: "Филиал", channel: "Канал", amount: "Сумма", visitResultNote: "Результат", vaccineName: "Вакцина", disease: "Заболевание", batchNumber: "Серия", scheme: "Схема", reactions: "Реакции", notes: "Примечания", title: "Название", priority: "Приоритет", dueAt: "Срок", fromClientName: "Прежний владелец", toClientName: "Новый владелец", reason: "Причина", transferredBy: "Изменил" };
  const send = async () => { if (!selected || !hasRichContent(comment)) return; setSaving(true); try { await api(`/api/pets/${petId}/timeline/${selected.kind}/${selected.item.id}/comments`, { method: "POST", body: JSON.stringify({ comment }) }); toast.success("Комментарий добавлен в историю"); setComment(""); onCommented(); setSelected({ ...selected, comments: [...selected.comments, { id: Date.now(), comment, createdAt: new Date().toISOString(), authorName: "Вы" }] }); } catch (error) { toast.error(error instanceof Error ? error.message : "Ошибка комментария"); } finally { setSaving(false); } };
  const entityPath = selected ? ({ medical: `/medical-records/${selected.item.id}`, appointment: `/appointments/${selected.item.id}`, task: `/tasks/${selected.item.id}` }[selected.kind] || null) : null;
  const kindColor: Record<string, string> = { medical: "border-l-blue-500", appointment: "border-l-emerald-500", vaccination: "border-l-violet-500", task: "border-l-amber-500", owner: "border-l-zinc-400", file: "border-l-zinc-300" };

  return <>
    <Panel title="Единая история пациента">
      <div className="space-y-1">
        {items.map((item, index) => (
          <button key={`${item.kind}-${index}`} onClick={() => setSelected(item)} className={cn("grid w-full gap-1 border-l-2 py-3 pl-4 text-left hover:bg-muted/40 sm:grid-cols-[150px_1fr_auto]", kindColor[item.kind] || "border-l-zinc-300")}>
            <span className="text-xs text-muted-foreground">{date(item.at)}</span>
            <div>
              <b className="text-sm">{item.title}</b>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">{{ medical: "медкарта", appointment: "приём", vaccination: "вакцинация", task: "задача", owner: "владелец", file: "файл" }[item.kind] || "событие"}</p>
            </div>
            <span className="pr-3 text-xs text-muted-foreground">{item.comments.length ? `Комментарии · ${item.comments.length}` : "Подробнее"}</span>
          </button>
        ))}
        {!items.length && <Empty text="История пока пуста" />}
      </div>
    </Panel>

    <Dialog open={Boolean(selected)} onOpenChange={(open) => !open && setSelected(null)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{selected?.title}</DialogTitle>
          <DialogDescription>{selected ? `${date(selected.at)} · подробности события и комментарии команды` : ""}</DialogDescription>
        </DialogHeader>
        {selected && <>
          {entityPath && <div className="flex justify-end"><Button onClick={() => navigate(entityPath)}><ExternalLink />Открыть связанную карточку</Button></div>}
          <div className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2">
            {Object.entries(selected.item).filter(([key, value]) => !["id", "source", "url", "contextType", "contextId"].includes(key) && value !== null && value !== "").map(([key, value]) => (
              <div key={key} className={cn(["complaint", "diagnosis", "description", "recommendation", "notes", "visitResultNote", "caption"].includes(key) && "sm:col-span-2")}>
                <div className="text-xs text-muted-foreground">{labels[key] || ({ fileName: "Файл", mimeType: "Тип", sizeBytes: "Размер", authorName: "Добавил", caption: "Комментарий" } as Record<string, string>)[key] || "Сведения"}</div>
                {["complaint", "diagnosis", "description", "recommendation", "notes", "visitResultNote"].includes(key) ? <ClinicalRichContent html={String(value)} /> : <div className="whitespace-pre-wrap text-sm">{["appointmentAt", "administeredAt", "nextDueAt", "createdAt", "updatedAt", "transferredAt", "dueAt"].includes(key) ? date(value) : key === "status" ? domainLabel(selected.kind === "task" ? "taskStatus" : selected.kind === "medical" ? "medicalStatus" : "appointmentStatus", value) : key === "channel" ? domainLabel("appointmentChannel", value) : key === "priority" ? domainLabel("taskPriority", value) : key === "mimeType" ? fileTypeLabel(value) : key === "sizeBytes" ? formatFileSize(value) : String(value)}</div>}
              </div>
            ))}
          </div>
          {selected.kind !== "file" && (
            <div>
              <h3 className="mb-2 text-sm font-semibold">Комментарии врачей</h3>
              <div className="space-y-2">
                {selected.comments.map(item => (
                  <div key={item.id} className="rounded-lg bg-muted/60 p-3">
                    <div className="flex justify-between text-xs text-muted-foreground"><span>{item.authorName}</span><span>{date(item.createdAt)}</span></div>
                    <ClinicalRichContent html={item.comment} />
                  </div>
                ))}
                {!selected.comments.length && <p className="text-sm text-muted-foreground">Комментариев пока нет</p>}
              </div>
              {canWrite && (
                <div className="mt-3 space-y-2">
                  <ClinicalRichEditor value={comment} onChange={setComment} petId={petId} contextType={`timeline_${selected.kind}_${selected.item.id}`} minHeight="80px" placeholder="Добавить комментарий…" />
                  <div className="flex justify-end"><Button size="sm" disabled={saving || !hasRichContent(comment)} onClick={send}>{saving ? "Отправка…" : "Комментировать"}</Button></div>
                </div>
              )}
            </div>
          )}
        </>}
      </DialogContent>
    </Dialog>
  </>;
}

/* ───────────────────── Medicine ───────────────────── */

function Medicine({ data, navigate }: { data: DetailResponse; navigate: Navigate }) {
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <Panel title="Медицинские записи">
        <Rows items={data.medicalRecords} fields={[["createdAt", "Дата"], ["doctorName", "Врач"], ["diagnosis", "Диагноз"], ["status", "Статус"]]} dateFields={["createdAt"]} labelKinds={{ status: "medicalStatus" }} onOpen={item => navigate(`/medical-records/${item.id}`)} openLabel="Открыть медкарту" />
      </Panel>
      <Panel title="Активные назначения">
        <div className="space-y-2">
          {data.clinicalSummary.prescriptions.map(i => (
            <div key={i.id} className="rounded-lg border p-3">
              <b>{i.name}</b>
              <p className="text-sm text-muted-foreground">{[i.dosage, i.frequency, i.duration].filter(Boolean).join(" · ") || "Схема не указана"}</p>
            </div>
          ))}
          {!data.clinicalSummary.prescriptions.length && <Empty text="Активных назначений нет" />}
        </div>
      </Panel>
    </div>
  );
}

/* ───────────────────── Diary CRM Tab (D4.6) ───────────────────── */

function PetDiaryCRMTab({ petId }: { petId: number }) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await api<any>(`/api/clinical/pets/${petId}/diary-summary`);
      setData(res);
    } catch (err: any) {
      setError(err.message || "Не удалось загрузить данные дневника");
    } finally {
      setLoading(false);
    }
  }, [petId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) return <Empty text="Загружаем записи дневника владельца…" />;
  if (error) return <div className="p-4 text-sm text-destructive">{error}</div>;

  const compliance = data?.compliance;
  const recentAlerts = data?.recentAlerts || [];
  const weightHistory = data?.weightHistory || [];

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Соблюдение назначений (30 дней)</p>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold">
              {compliance?.complianceRate != null ? `${compliance.complianceRate}%` : "—"}
            </span>
            <span className="text-xs text-muted-foreground">
              {compliance ? `${compliance.takenCount} из ${compliance.totalLogged} доз` : ""}
            </span>
          </div>
        </div>

        <div className="rounded-xl border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Пропусков терапии</p>
          <p className="mt-1 text-2xl font-bold">
            {compliance?.skippedCount || 0}
          </p>
        </div>

        <div className="rounded-xl border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Побочных реакций на препараты</p>
          <p className={cn("mt-1 text-2xl font-bold", (compliance?.adverseCount || 0) > 0 ? "text-destructive" : "")}>
            {compliance?.adverseCount || 0}
          </p>
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Panel title="Тревожные отметки владельца">
          {recentAlerts.length > 0 ? (
            <div className="space-y-2.5">
              {recentAlerts.map((alert: any) => (
                <div
                  key={alert.id}
                  className={cn(
                    "rounded-xl border p-3.5 text-sm",
                    alert.triageLevel === "urgent" ? "border-red-200 bg-red-50/50 dark:bg-red-950/20" : "border-amber-200 bg-amber-50/50 dark:bg-amber-950/20"
                  )}
                >
                  <div className="flex items-center justify-between">
                    <span className={cn(
                      "rounded px-2 py-0.5 text-xs font-bold",
                      alert.triageLevel === "urgent" ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-800"
                    )}>
                      {alert.triageLevel === "urgent" ? "[CRITICAL]" : "[ATTENTION]"}
                    </span>
                    <span className="text-xs text-muted-foreground">{date(alert.entryDate)}</span>
                  </div>
                  {alert.notes && <p className="mt-2 text-xs leading-relaxed text-foreground">{alert.notes}</p>}
                  {alert.attachments && alert.attachments.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      {alert.attachments.map((att: any) => (
                        <a
                          key={att.id}
                          href={att.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="group inline-flex items-center gap-1.5 rounded-lg border bg-background/80 px-2.5 py-1 text-xs font-medium hover:bg-muted transition-colors shadow-2xs"
                        >
                          {att.mediaType === "video" ? (
                            <Video className="size-3.5 text-blue-600" />
                          ) : (
                            <Camera className="size-3.5 text-emerald-600" />
                          )}
                          <span className="truncate max-w-[150px]">{att.fileName}</span>
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <Empty text="Тревожных симптомов за последнее время не зафиксировано" />
          )}
        </Panel>

        <Panel title="Динамика веса (по замерам владельца)">
          {weightHistory.length > 0 ? (
            <div className="space-y-2">
              <div className="divide-y rounded-lg border">
                {weightHistory.slice(-6).map((item: any, idx: number) => (
                  <div key={idx} className="flex items-center justify-between p-2.5 text-xs">
                    <span className="text-muted-foreground">{date(item.date)}</span>
                    <span className="font-bold">{item.weight} кг</span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <Empty text="Замеров веса в дневнике пока нет" />
          )}
        </Panel>
      </div>
    </div>
  );
}

/* ───────────────────── Visits Tab ───────────────────── */

function VisitsTab({ appointments, navigate }: { appointments: Array<Record<string, unknown>>; navigate: Navigate }) {
  const next = appointments.find((a) => a.status === "scheduled" || a.status === "confirmed");
  return (
    <Panel title="Приёмы питомца">
      {next && (
        <div className="mb-4 flex items-center gap-3 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm">
          <Clock className="size-4 shrink-0 text-blue-600" />
          <span className="text-blue-800">
            Ближайший приём: <b>{date(next.appointmentAt)}</b>
            {String(next.doctorName || "") && <span className="text-blue-600"> · {String(next.doctorName)}</span>}
          </span>
          <Button size="sm" variant="ghost" className="ml-auto text-blue-700" onClick={() => navigate(`/appointments/${next.id}`)}>
            Открыть
          </Button>
        </div>
      )}
      <Rows items={appointments} fields={[["appointmentAt", "Дата"], ["doctorName", "Врач"], ["branchName", "Филиал"], ["status", "Статус"]]} dateFields={["appointmentAt"]} labelKinds={{ status: "appointmentStatus" }} onOpen={item => navigate(`/appointments/${item.id}`)} openLabel="Открыть приём" />
    </Panel>
  );
}

/* ───────────────────── Vaccines Tab ───────────────────── */

function VaccinesTab({ vaccinations }: { vaccinations: Array<Record<string, unknown>> }) {
  return (
    <Panel title="Вакцинации">
      {vaccinations.length > 0 && (() => {
        const nextVac = vaccinations
          .filter((v) => v.nextDueAt)
          .sort((a, b) => String(a.nextDueAt).localeCompare(String(b.nextDueAt)))[0];
        if (!nextVac) return null;
        const days = daysUntil(String(nextVac.nextDueAt));
        const isOverdue = days !== null && days < 0;
        const isSoon = days !== null && days <= 30;
        return (
          <div className={cn("mb-4 flex items-center gap-3 rounded-lg border p-3 text-sm", isOverdue ? "border-red-200 bg-red-50 text-red-800" : isSoon ? "border-amber-200 bg-amber-50 text-amber-800" : "border-blue-200 bg-blue-50 text-blue-800")}>
            <Syringe className="size-4 shrink-0" />
            <span>
              Следующая вакцинация: <b>{String(nextVac.vaccineName)}</b> — {date(nextVac.nextDueAt)}
              {isOverdue && <span className="ml-1 font-medium">· Просрочена</span>}
              {isSoon && !isOverdue && <span className="ml-1">· Через {days} дн.</span>}
            </span>
          </div>
        );
      })()}
      <Rows items={vaccinations} fields={[["administeredAt", "Дата"], ["vaccineName", "Вакцина"], ["batchNumber", "Серия"], ["nextDueAt", "Следующая"]]} dateFields={["administeredAt", "nextDueAt"]} />
    </Panel>
  );
}

/* ───────────────────── Files (drag & drop) ───────────────────── */

function Files({ petId, items, canWrite, navigate, onChanged }: { petId: number; items: PetFile[]; canWrite: boolean; navigate: Navigate; onChanged: () => void }) {
  const [file, setFile] = useState<File | null>(null); const [caption, setCaption] = useState(""); const [uploading, setUploading] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState<PetFile | null>(null); const [archiveReason, setArchiveReason] = useState(""); const [archiving, setArchiving] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const handleFiles = (fileList: FileList | null) => {
    const f = fileList?.[0];
    if (!f) return;
    if (f.size > 25 * 1024 * 1024) { toast.error("Файл должен быть не больше 25 МБ"); return; }
    setFile(f);
  };

  const upload = async () => {
    if (!file) return;
    setUploading(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result || "")); reader.onerror = () => reject(new Error("Не удалось прочитать файл")); reader.readAsDataURL(file); });
      await api(`/api/pets/${petId}/media`, { method: "POST", body: JSON.stringify({ fileName: file.name, mimeType: file.type || "application/octet-stream", dataUrl, contextType: "pet_file", caption }) });
      toast.success("Файл добавлен в историю питомца"); setFile(null); setCaption(""); onChanged();
    } catch (error) { toast.error(error instanceof Error ? error.message : "Ошибка загрузки"); }
    finally { setUploading(false); }
  };

  const confirmArchive = async () => {
    if (!archiveTarget || !archiveReason.trim()) return;
    setArchiving(true);
    try { await api(`/api/clinical-media/${archiveTarget.id}/archive`, { method: "POST", body: JSON.stringify({ reason: archiveReason }) }); toast.success("Файл перемещён в архив"); setArchiveTarget(null); setArchiveReason(""); onChanged(); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Ошибка архивирования"); }
    finally { setArchiving(false); }
  };

  return (
    <Panel title="Файлы и клинические медиа">
      {canWrite && (
        <div
          className={cn(
            "mb-4 flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-6 text-center transition-colors",
            dragOver ? "border-primary bg-primary/5" : "border-muted-foreground/25 hover:border-muted-foreground/40",
          )}
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => { e.preventDefault(); setDragOver(false); handleFiles(e.dataTransfer.files); }}
        >
          <Upload className="size-8 text-muted-foreground" />
          <div>
            <b className="text-sm">Перетащите файл сюда</b>
            <p className="text-xs text-muted-foreground">или нажмите для выбора · Фото, видео, PDF, Word, DICOM до 25 МБ</p>
          </div>
          <Label className="mt-1 inline-flex cursor-pointer items-center gap-2 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground">
            Выбрать файл
            <Input className="hidden" type="file" accept="image/*,video/*,.pdf,.doc,.docx,.dcm,.txt" onChange={event => handleFiles(event.target.files)} />
          </Label>
        </div>
      )}

      {file && (
        <div className="mb-4 grid gap-2 rounded-lg border bg-muted/20 p-3 sm:grid-cols-[minmax(0,1fr)_minmax(200px,1fr)_auto]">
          <div className="min-w-0"><b className="block truncate text-sm">{file.name}</b><span className="text-xs text-muted-foreground">{formatFileSize(file.size)}</span></div>
          <Input value={caption} onChange={event => setCaption(event.target.value)} placeholder="Комментарий к файлу" />
          <div className="flex gap-2"><Button disabled={uploading} onClick={upload}>{uploading ? "Загрузка…" : "Загрузить"}</Button><Button variant="ghost" onClick={() => setFile(null)}>Отмена</Button></div>
        </div>
      )}

      <div className="space-y-3">
        {items.map(item => {
          const context = fileContext(item);
          const isImage = item.mimeType.startsWith("image/");
          const isVideo = item.mimeType.startsWith("video/");
          return (
            <article key={`${item.source}-${item.id}`} className="grid gap-3 rounded-xl border p-3 sm:grid-cols-[96px_minmax(0,1fr)_auto]">
              <a href={item.url} target="_blank" rel="noreferrer" className="grid h-20 w-24 place-items-center overflow-hidden rounded-lg bg-muted">
                {isImage ? <img src={item.url} alt={item.fileName} className="h-full w-full object-cover" /> : isVideo ? <Video className="size-8 text-muted-foreground" /> : <Paperclip className="size-8 text-muted-foreground" />}
              </a>
              <div className="min-w-0">
                <a href={item.url} target="_blank" rel="noreferrer" className="block truncate text-sm font-medium hover:underline">{item.fileName}</a>
                <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                  <span>{formatFileSize(item.sizeBytes)}</span>
                  <span>·</span>
                  <span>{fileTypeLabel(item.mimeType)}</span>
                  <span>·</span>
                  <span>{date(item.createdAt)}</span>
                  {item.authorName && <><span>·</span><span>{item.authorName}</span></>}
                </div>
                {context.path ? (
                  <button onClick={() => navigate(context.path)} className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                    {context.label} <ExternalLink className="size-3" />
                  </button>
                ) : (
                  <span className="mt-1 block text-xs text-muted-foreground">{context.label}</span>
                )}
                {item.caption && <p className="mt-1 text-xs text-muted-foreground">{item.caption}</p>}
              </div>
              <div className="flex items-start gap-1">
                <a href={item.url} download={item.fileName} className="rounded-md p-1.5 text-muted-foreground hover:bg-muted"><Download className="size-4" /></a>
                {canWrite && <button onClick={() => setArchiveTarget(item)} className="rounded-md p-1.5 text-muted-foreground hover:bg-muted"><Archive className="size-4" /></button>}
              </div>
            </article>
          );
        })}
      </div>

      <AlertDialog open={Boolean(archiveTarget)} onOpenChange={(open) => !open && setArchiveTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Архивировать файл</AlertDialogTitle><AlertDialogDescription>{archiveTarget ? `«${archiveTarget.fileName}» будет перемещён в архив. Укажите причину.` : ""}</AlertDialogDescription></AlertDialogHeader>
          <Input value={archiveReason} onChange={e => setArchiveReason(e.target.value)} placeholder="Причина архивирования…" />
          <AlertDialogFooter><AlertDialogCancel disabled={archiving}>Отмена</AlertDialogCancel><AlertDialogAction disabled={archiving || !archiveReason.trim()} onClick={confirmArchive}>{archiving ? "Архивирование…" : "Архивировать"}</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Panel>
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

/* ───────────────────── Shared primitives ───────────────────── */

function Rows({ items, fields, moneyFields = [], dateFields = [], labelKinds = {}, onOpen, openLabel = "Открыть" }: { items: Array<Record<string, unknown>>; fields: string[][]; moneyFields?: string[]; dateFields?: string[]; labelKinds?: Record<string, DomainLabelKind>; onOpen?: (item: Record<string, unknown>) => void; openLabel?: string }) {
  return <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b text-left text-xs text-muted-foreground">{fields.map(([, label]) => <th key={label} className="px-3 py-2 font-medium">{label}</th>)}{onOpen && <th><span className="sr-only">Действия</span></th>}</tr></thead><tbody>{items.map((item, index) => <tr key={String(item.id || index)} className={cn("border-b last:border-0", onOpen && "hover:bg-muted/40")}>{fields.map(([key]) => <td key={key} className="px-3 py-3">{dateFields.includes(key) ? date(item[key]) : moneyFields.includes(key) ? money(item[key]) : labelKinds[key] ? domainLabel(labelKinds[key], item[key]) : displayValue(key, item[key])}</td>)}{onOpen && <td className="px-3 text-right"><Button size="sm" variant="ghost" onClick={() => onOpen(item)}><ExternalLink />{openLabel}</Button></td>}</tr>)}</tbody></table>{!items.length && <Empty text="Записей пока нет" />}</div>;
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="rounded-xl border bg-card p-5"><h2 className="mb-4 font-semibold">{title}</h2>{children}</section>;
}

function Metric({ label, value, icon: Icon }: { label: string; value: number; icon: typeof PawPrint }) {
  return <div className="rounded-xl border bg-card p-4"><div className="flex items-center justify-between text-sm text-muted-foreground"><span>{label}</span><Icon className="size-4" /></div><b className="mt-2 block text-2xl">{Number(value || 0)}</b></div>;
}

function Small({ label, value }: { label: string; value: string }) {
  return <div className="min-w-0"><div className="text-xs text-muted-foreground">{label}</div><div className="truncate text-sm font-medium" title={value}>{value}</div></div>;
}

function Empty({ text }: { text: string }) {
  return <div className="flex min-h-28 items-center justify-center p-6 text-sm text-muted-foreground">{text}</div>;
}

function Filter({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: string[][] }) {
  return <Select value={value} onValueChange={(next) => next && onChange(next)}><SelectTrigger className="w-40 shrink-0"><SelectValue>{options.find(([id]) => id === value)?.[1] || value}</SelectValue></SelectTrigger><SelectContent>{options.map(([id, label]) => <SelectItem key={id} value={id}>{label}</SelectItem>)}</SelectContent></Select>;
}

function AnimalTypeFilter({ value, onChange, types }: { value: string; onChange: (v: string) => void; types: Array<{ type: string; count: number }> }) {
  const selected = types.find(item => item.type === value);
  return <Select value={value} onValueChange={next => next && onChange(next)}><SelectTrigger className="w-44 shrink-0"><SelectValue>{value === "all" ? "Все виды" : <span className="flex items-center gap-2"><AnimalTypeIcon type={selected?.type} className="size-6" />{animalTypeLabel(selected?.type)}</span>}</SelectValue></SelectTrigger><SelectContent><SelectItem value="all"><span className="flex items-center gap-2"><span className="flex size-6 items-center justify-center rounded-full bg-muted"><PawPrint className="size-3.5" /></span>Все виды</span></SelectItem>{types.map(item => <SelectItem key={item.type} value={item.type}><span className="flex items-center gap-2"><AnimalTypeIcon type={item.type} className="size-6" /><span>{animalTypeLabel(item.type)} · {item.count}</span></span></SelectItem>)}</SelectContent></Select>;
}

function PetAvatar({ pet, large = false }: { pet: Pick<PetListItem, "alias" | "photoDataUrl" | "type">; large?: boolean }) {
  return pet.photoDataUrl ? <img src={pet.photoDataUrl} alt={pet.alias} className={cn("shrink-0 rounded-xl object-cover", large ? "size-20" : "size-12")} /> : <div className="shrink-0 text-center"><AnimalTypeIcon type={pet.type} className={large ? "size-20" : "size-12"} />{large && <div className="mt-1 text-[11px] font-medium text-muted-foreground">{animalTypeLabel(pet.type)}</div>}</div>;
}

function Sparkline({ values, suffix }: { values: number[]; suffix: string }) {
  const points = useMemo(() => {
    if (!values.length) return "";
    const min = Math.min(...values), max = Math.max(...values), range = max - min || 1;
    return values.map((v, i) => `${values.length === 1 ? 50 : (i / (values.length - 1)) * 100},${36 - ((v - min) / range) * 30}`).join(" ");
  }, [values]);
  return values.length ? <div><svg viewBox="0 0 100 40" className="h-32 w-full overflow-visible"><polyline points={points} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" className="text-primary" /></svg><div className="flex justify-between text-xs text-muted-foreground"><span>{values[0]} {suffix}</span><b className="text-foreground">{values.at(-1)} {suffix}</b></div></div> : <Empty text="Недостаточно измерений" />;
}
