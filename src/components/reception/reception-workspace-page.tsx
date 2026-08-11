import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle, BarChart3, CalendarClock, CheckCircle2, Clock3, ExternalLink,
  Phone, PersonStanding, RefreshCw, Search, UserRoundCheck, UsersRound,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/auth-context";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

type ReceptionCase = {
  id: string; source: string; status: string; priority: number; branchId: number | null; branchName: string;
  contactName: string; phone: string; petName: string; clientId: number | null; petId: number | null;
  reason: string; complaint: string; outcome: string; closureReason: string; assignedMembershipId: number | null;
  assignedName: string; assignedDoctorId: number | null; doctorName: string; appointmentId: number | null;
  nextActionAt: string | null; createdAt: string; version: number; ageMinutes: number; slaBreached: boolean;
};

type Options = {
  branches: Array<{ id: number; name: string }>;
  staff: Array<{ id: number; name: string; role: string }>;
  doctors: Array<{ id: number; name: string }>;
};

type Metrics = {
  periodDays: number;
  live: { total: number; new: number; waitingRoom: number; unassigned: number; callbacks: number; overdue: number; oldestMinutes: number };
  funnel: { created: number; identified: number; scheduled: number; arrived: number; started: number; completed: number };
  timing: Record<"claim" | "resolution" | "waitingRoom" | "assignment", { median: number; p90: number; coverage: number }>;
  sources: Array<{ source: string; count: number; coverage: string }>;
  outcomes: Array<{ outcome: string; count: number }>;
  branches: Array<{ branch: string; count: number }>;
  staff: Array<{ name: string; total: number; active: number; closed: number; overdue: number }>;
  segments: Record<"sources" | "branches" | "outcomes", Array<{ label: string; count: number; claimMedian: number; claimP90: number; resolutionMedian: number; resolutionP90: number }>>;
  daily: Array<{ date: string; count: number }>;
  heatmap: Array<{ weekday: string; hour: number; count: number }>;
  quality: { missingPhone: number; unlinked: number; duplicateRisks: number; reopened: number; transfers: number; completenessPercent: number };
  unmetDemand: number;
};

type ClientCandidate = { id: number; fullName: string; phone: string };
type PetCandidate = { id: number; alias: string; type: string; clientId: number };

const sourceLabels: Record<string, string> = new Proxy(
  { phone_manual: "Обычный телефон", walk_in: "У стойки", mango: "Mango", online: "Онлайн", internal: "Внутреннее" },
  { get: (labels, key: string) => labels[key as keyof typeof labels] || "Источник не определён" },
);
const statusLabels: Record<string, string> = new Proxy(
  { new: "Новое", in_progress: "В работе", needs_clarification: "Нужно уточнить", unassigned: "Без врача", waiting_room: "Ожидает в клинике", callback: "Перезвонить", scheduled: "Записан", closed: "Закрыто", cancelled: "Отменено" },
  { get: (labels, key: string) => labels[key as keyof typeof labels] || "Статус не определён" },
);
const weekdayLabels: Record<string, string> = { Mon: "Пн", Tue: "Вт", Wed: "Ср", Thu: "Чт", Fri: "Пт", Sat: "Сб", Sun: "Вс" };

function presentReceptionOutcome(value: string) {
  if (value === "open") return "Открытые";
  if (value === "handled") return "Обработаны";
  return /^[a-z][a-z0-9_]*$/.test(value) ? "Другой результат" : value;
}

function presentReceptionMetrics(metrics: Metrics | null) {
  if (!metrics) return null;
  return {
    ...metrics,
    outcomes: metrics.outcomes.map((item) => ({ ...item, outcome: presentReceptionOutcome(item.outcome) })),
    segments: {
      ...metrics.segments,
      outcomes: metrics.segments.outcomes.map((item) => ({ ...item, label: presentReceptionOutcome(item.label) })),
    },
  };
}

function formatAge(minutes: number) {
  if (minutes < 60) return `${minutes} мин`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} ч ${minutes % 60} мин`;
  return `${Math.floor(minutes / 1440)} д`;
}

function dateTime(value: string | null) {
  return value ? new Intl.DateTimeFormat("ru-RU", { dateStyle: "short", timeStyle: "short" }).format(new Date(value.endsWith("Z") ? value : `${value}Z`)) : "—";
}

async function api<T>(url: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", ...options });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.message || body.error || "Не удалось выполнить запрос");
  return body as T;
}

const emptyForm = () => ({
  source: "phone_manual", branchId: "", contactName: "", phone: "", petName: "", petType: "",
  reason: "", complaint: "", priority: "50", clientId: "", petId: "", createProfiles: true,
});

export function ReceptionWorkspacePage({ navigate }: { navigate: (path: string) => void }) {
  const { user } = useAuth();
  const canManage = user?.permissions.includes("reception.manage") ?? false;
  const canMetrics = user?.permissions.includes("reception.metrics") ?? false;
  const [items, setItems] = useState<ReceptionCase[]>([]);
  const [options, setOptions] = useState<Options>({ branches: [], staff: [], doctors: [] });
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [period, setPeriod] = useState(30);
  const [view, setView] = useState<"queue" | "metrics">("queue");
  const [status, setStatus] = useState("active");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(emptyForm());
  const [clients, setClients] = useState<ClientCandidate[]>([]);
  const [pets, setPets] = useState<PetCandidate[]>([]);
  const [detail, setDetail] = useState<ReceptionCase | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const [casesBody, optionsBody, metricsBody] = await Promise.all([
        api<{ items: ReceptionCase[] }>(`/api/reception/cases?status=${encodeURIComponent(status)}&query=${encodeURIComponent(query)}`),
        api<Options>("/api/reception/options"),
        canMetrics ? api<Metrics>(`/api/reception/metrics?days=${period}`) : Promise.resolve(null),
      ]);
      setItems(casesBody.items); setOptions(optionsBody); setMetrics(presentReceptionMetrics(metricsBody));
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Ошибка загрузки"); }
    finally { setLoading(false); }
  }, [canMetrics, period, query, status]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const needle = `${form.contactName} ${form.phone}`.trim();
    if (!createOpen || form.clientId || needle.length < 3) { setClients([]); return; }
    const timeout = window.setTimeout(() => {
      void api<{ items: ClientCandidate[] }>(`/api/clients?query=${encodeURIComponent(needle)}&limit=8`)
        .then((body) => setClients(body.items.slice(0, 8))).catch(() => setClients([]));
    }, 250);
    return () => window.clearTimeout(timeout);
  }, [createOpen, form.clientId, form.contactName, form.phone]);

  const selectClient = async (client: ClientCandidate) => {
    setForm((current) => ({ ...current, clientId: String(client.id), contactName: client.fullName, phone: client.phone || current.phone, petId: "", createProfiles: false }));
    setClients([]);
    try {
      const body = await api<{ items: PetCandidate[] }>(`/api/pets?search=${encodeURIComponent(client.fullName)}&limit=100`);
      setPets(body.items.filter((pet) => pet.clientId === client.id));
    } catch { setPets([]); }
  };

  const patchCase = async (item: ReceptionCase, changes: Record<string, unknown>) => {
    try {
      const body = await api<{ case: ReceptionCase }>(`/api/reception/cases/${item.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...changes, version: item.version }),
      });
      setItems((current) => current.map((candidate) => candidate.id === item.id ? body.case : candidate).filter((candidate) => status !== "active" || !["closed", "cancelled"].includes(candidate.status)));
      setDetail((current) => current?.id === item.id ? body.case : current);
      toast.success("Обращение обновлено");
      void load();
    } catch (caught) { toast.error(caught instanceof Error ? caught.message : "Не удалось обновить обращение"); }
  };

  const createCase = async () => {
    setSaving(true);
    try {
      const created = await api<{ case: ReceptionCase; duplicates: ClientCandidate[] }>("/api/reception/cases", {
        method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({
          source: form.source, branchId: form.branchId || null, contactName: form.contactName, phone: form.phone,
          petName: form.petName, clientId: form.clientId || null, petId: form.petId || null, reason: form.reason,
          complaint: form.complaint, priority: Number(form.priority),
        }),
      });
      let currentCase = created.case;
      if (!form.clientId && form.createProfiles && form.contactName && form.phone) {
        try {
          const clientBody = await api<{ client: { id: number } }>("/api/clients", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ fullName: form.contactName, phone: form.phone, primaryBranchId: form.branchId || null, source: "reception" }),
          });
          let petId: number | null = null;
          if (form.petName) {
            const petBody = await api<{ id: number }>(`/api/clients/${clientBody.client.id}/pets`, {
              method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ alias: form.petName, type: form.petType }),
            });
            petId = petBody.id;
          }
          const linked = await api<{ case: ReceptionCase }>(`/api/reception/cases/${currentCase.id}`, {
            method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ version: currentCase.version, clientId: clientBody.client.id, petId }),
          });
          currentCase = linked.case;
        } catch (caught) {
          toast.warning("Обращение сохранено, но карточки требуют проверки", { description: caught instanceof Error ? caught.message : undefined });
        }
      } else if (form.clientId && !form.petId && form.createProfiles && form.petName) {
        try {
          const petBody = await api<{ id: number }>(`/api/clients/${form.clientId}/pets`, {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ alias: form.petName, type: form.petType }),
          });
          currentCase = (await api<{ case: ReceptionCase }>(`/api/reception/cases/${currentCase.id}`, {
            method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ version: currentCase.version, clientId: Number(form.clientId), petId: petBody.id }),
          })).case;
        } catch (caught) { toast.warning("Обращение сохранено, питомец требует проверки", { description: caught instanceof Error ? caught.message : undefined }); }
      }
      if (created.duplicates?.length && !form.clientId) toast.warning("Найден возможный дубль клиента", { description: created.duplicates.map((item) => item.fullName).join(", ") });
      toast.success(form.source === "walk_in" ? "Клиент добавлен в живую очередь" : "Обращение создано");
      setCreateOpen(false); setForm(emptyForm()); setPets([]); setClients([]); await load();
    } catch (caught) { toast.error(caught instanceof Error ? caught.message : "Не удалось создать обращение"); }
    finally { setSaving(false); }
  };

  const filteredMetrics = useMemo(() => metrics, [metrics]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h1 className="text-xl font-semibold">Регистратура</h1><p className="text-sm text-muted-foreground">Звонки, визиты за стойку, очередь распределения и измеримый путь до приёма.</p></div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => void load()} disabled={loading}><RefreshCw className={loading ? "animate-spin" : ""} />Обновить</Button>
          {canManage && <><Button variant="outline" onClick={() => { setForm({ ...emptyForm(), source: "walk_in" }); setCreateOpen(true); }}><PersonStanding />Пришёл без записи</Button><Button onClick={() => { setForm(emptyForm()); setCreateOpen(true); }}><Phone />Новый звонок</Button></>}
        </div>
      </div>

      <div className="flex flex-wrap gap-2 rounded-xl border bg-card p-2">
        <Button size="sm" variant={view === "queue" ? "default" : "ghost"} onClick={() => setView("queue")}><UsersRound />Рабочая очередь</Button>
        {canMetrics && <Button size="sm" variant={view === "metrics" ? "default" : "ghost"} onClick={() => setView("metrics")}><BarChart3 />Метрики и SLA</Button>}
      </div>

      {error ? <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-8 text-center"><AlertTriangle className="mx-auto mb-2 text-destructive" /><p className="text-sm">{error}</p><Button className="mt-3" variant="outline" onClick={() => void load()}>Повторить</Button></div>
        : view === "queue" ? <QueueView items={items} loading={loading} status={status} setStatus={setStatus} query={query} setQuery={setQuery} options={options} canManage={canManage} onPatch={patchCase} onDetail={setDetail} />
          : filteredMetrics && <><MetricsView metrics={filteredMetrics} period={period} setPeriod={setPeriod} /><SegmentTiming metrics={filteredMetrics} /></>}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader><DialogTitle>{form.source === "walk_in" ? "Пришёл без записи" : "Новое обращение"}</DialogTitle><DialogDescription>Ручной сценарий работает без Mango. Сначала обращение сохраняется, затем безопасно связывается с карточками.</DialogDescription></DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Источник"><select className="h-9 w-full rounded-md border bg-background px-3 text-sm" value={form.source} onChange={(event) => setForm({ ...form, source: event.target.value })}><option value="phone_manual">Обычный телефон</option><option value="walk_in">У стойки</option><option value="online">Онлайн</option><option value="internal">Внутреннее</option></select></Field>
            <Field label={form.source === "walk_in" ? "Филиал *" : "Филиал"}><select className="h-9 w-full rounded-md border bg-background px-3 text-sm" value={form.branchId} onChange={(event) => setForm({ ...form, branchId: event.target.value })}><option value="">Не выбран</option>{options.branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></Field>
            <div className="relative sm:col-span-2"><Field label="Клиент или телефон"><Input value={form.contactName} onChange={(event) => setForm({ ...form, contactName: event.target.value, clientId: "", petId: "" })} placeholder="ФИО клиента" /></Field>{clients.length > 0 && <div className="absolute z-20 mt-1 w-full rounded-lg border bg-popover p-1 shadow-lg">{clients.map((client) => <button key={client.id} type="button" className="flex w-full justify-between rounded-md px-3 py-2 text-left text-sm hover:bg-muted" onClick={() => void selectClient(client)}><span>{client.fullName}</span><span className="text-muted-foreground">{client.phone}</span></button>)}</div>}</div>
            <Field label="Телефон"><Input value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value, clientId: "", petId: "" })} placeholder="+7 ..." /></Field>
            <Field label="Питомец"><Input value={form.petName} onChange={(event) => setForm({ ...form, petName: event.target.value, petId: "" })} placeholder="Кличка" /></Field>
            {pets.length > 0 && <Field label="Выбрать существующего питомца"><select className="h-9 w-full rounded-md border bg-background px-3 text-sm" value={form.petId} onChange={(event) => { const pet = pets.find((item) => String(item.id) === event.target.value); setForm({ ...form, petId: event.target.value, petName: pet?.alias || form.petName, createProfiles: false }); }}><option value="">Не выбран</option>{pets.map((pet) => <option key={pet.id} value={pet.id}>{pet.alias}{pet.type ? ` · ${pet.type}` : ""}</option>)}</select></Field>}
            {!form.petId && <Field label="Вид питомца"><select className="h-9 w-full rounded-md border bg-background px-3 text-sm" value={form.petType} onChange={(event) => setForm({ ...form, petType: event.target.value })}><option value="">Не указан</option><option value="Кошка">Кошка</option><option value="Собака">Собака</option><option value="Другое">Другое</option></select></Field>}
            <Field label="Причина обращения *" className="sm:col-span-2"><Input value={form.reason} onChange={(event) => setForm({ ...form, reason: event.target.value })} placeholder="Осмотр, консультация, документы..." /></Field>
            <Field label="Жалоба со слов владельца" className="sm:col-span-2"><Textarea rows={4} value={form.complaint} onChange={(event) => setForm({ ...form, complaint: event.target.value })} placeholder="Не является диагнозом или клиническим приоритетом" /></Field>
            <Field label="Приоритет"><select className="h-9 w-full rounded-md border bg-background px-3 text-sm" value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value })}><option value="25">Низкий</option><option value="50">Обычный</option><option value="75">Высокий</option><option value="100">Срочный — передать врачу</option></select></Field>
            {!form.petId && <label className="flex items-center gap-2 self-end rounded-lg border p-3 text-sm"><input type="checkbox" checked={form.createProfiles} onChange={(event) => setForm({ ...form, createProfiles: event.target.checked })} />{form.clientId ? "Создать нового питомца" : "Создать карточки клиента и питомца"}</label>}
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setCreateOpen(false)}>Отмена</Button><Button disabled={saving || !form.reason || (form.source === "walk_in" && !form.branchId)} onClick={() => void createCase()}>{saving ? "Сохраняем…" : form.source === "walk_in" ? "Поставить в очередь" : "Создать обращение"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(detail)} onOpenChange={(open) => !open && setDetail(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">{detail && <><DialogHeader><DialogTitle>{detail.contactName || detail.phone || "Обращение"}</DialogTitle><DialogDescription>{sourceLabels[detail.source]} · {statusLabels[detail.status]} · создано {dateTime(detail.createdAt)}</DialogDescription></DialogHeader><div className="grid gap-3 sm:grid-cols-2"><Info label="Питомец" value={detail.petName || "Не определён"} /><Info label="Филиал" value={detail.branchName || "Не выбран"} /><Info label="Причина" value={detail.reason} /><Info label="Ответственный" value={detail.assignedName || "Не назначен"} /><Info label="Врач" value={detail.doctorName || "Не назначен"} /><Info label="Ожидание" value={formatAge(detail.ageMinutes)} danger={detail.slaBreached} /></div>{detail.complaint && <div><Label>Со слов владельца</Label><p className="mt-1 whitespace-pre-wrap rounded-lg bg-muted p-3 text-sm">{detail.complaint}</p></div>}<div className="flex flex-wrap gap-2">{detail.clientId && <Button variant="outline" onClick={() => navigate(`/clients/${detail.clientId}`)}><ExternalLink />Клиент</Button>}{detail.petId && <Button variant="outline" onClick={() => navigate(`/pets/${detail.petId}`)}><ExternalLink />Питомец</Button>}{detail.appointmentId && <Button variant="outline" onClick={() => navigate(`/appointments/${detail.appointmentId}`)}><ExternalLink />Приём</Button>}</div></>}</DialogContent>
      </Dialog>
    </div>
  );
}

function QueueView({ items, loading, status, setStatus, query, setQuery, options, canManage, onPatch, onDetail }: { items: ReceptionCase[]; loading: boolean; status: string; setStatus: (value: string) => void; query: string; setQuery: (value: string) => void; options: Options; canManage: boolean; onPatch: (item: ReceptionCase, changes: Record<string, unknown>) => Promise<void>; onDetail: (item: ReceptionCase) => void }) {
  return <><div className="flex flex-wrap gap-2"><div className="relative min-w-64 flex-1"><Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" /><Input className="pl-9" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Клиент, телефон, питомец или причина" /></div><select className="h-9 rounded-md border bg-background px-3 text-sm" value={status} onChange={(event) => setStatus(event.target.value)}><option value="active">Активные</option>{Object.entries(statusLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}<option value="all">Все</option></select></div>
    <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">{loading ? Array.from({ length: 6 }, (_, index) => <Card key={index} className="h-44 animate-pulse bg-muted/40" />) : items.length === 0 ? <div className="col-span-full rounded-xl border border-dashed p-12 text-center text-sm text-muted-foreground"><UserRoundCheck className="mx-auto mb-2 size-8 opacity-40" />В этой очереди обращений нет</div> : items.map((item) => <CaseCard key={item.id} item={item} options={options} canManage={canManage} onPatch={onPatch} onDetail={onDetail} />)}</div></>;
}

function CaseCard({ item, options, canManage, onPatch, onDetail }: { item: ReceptionCase; options: Options; canManage: boolean; onPatch: (item: ReceptionCase, changes: Record<string, unknown>) => Promise<void>; onDetail: (item: ReceptionCase) => void }) {
  return <Card className={item.slaBreached ? "border-amber-300" : ""}><CardHeader className="pb-2"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><CardTitle className="truncate text-base">{item.contactName || item.phone || "Неизвестный клиент"}</CardTitle><p className="truncate text-xs text-muted-foreground">{item.petName || "Питомец не определён"} · {sourceLabels[item.source]}</p></div><span className={`shrink-0 rounded-full px-2 py-1 text-[11px] ${item.status === "waiting_room" ? "bg-violet-100 text-violet-800" : item.slaBreached ? "bg-amber-100 text-amber-800" : "bg-muted text-muted-foreground"}`}>{statusLabels[item.status]}</span></div></CardHeader><CardContent className="space-y-3"><div><p className="line-clamp-2 text-sm font-medium">{item.reason}</p>{item.branchName && <p className="mt-1 text-xs text-muted-foreground">{item.branchName}{item.doctorName ? ` · ${item.doctorName}` : ""}</p>}</div><div className="flex items-center justify-between text-xs"><span className={item.slaBreached ? "flex items-center gap-1 font-medium text-amber-700" : "text-muted-foreground"}>{item.slaBreached && <AlertTriangle className="size-3" />}{formatAge(item.ageMinutes)}</span><button className="text-muted-foreground hover:text-foreground" onClick={() => onDetail(item)}>Подробнее</button></div>{canManage && <div className="flex flex-wrap gap-2 border-t pt-3">{item.status === "new" && <Button size="sm" onClick={() => void onPatch(item, { status: "in_progress", assignedMembershipId: undefined })}>В работу</Button>}{!["waiting_room", "closed", "cancelled", "scheduled"].includes(item.status) && <Button size="sm" variant="outline" onClick={() => void onPatch(item, { status: "unassigned" })}>Без врача</Button>}{item.status !== "callback" && !["closed", "cancelled", "scheduled"].includes(item.status) && <Button size="sm" variant="outline" onClick={() => void onPatch(item, { status: "callback", nextActionAt: new Date(Date.now() + 60 * 60 * 1000).toISOString() })}>Перезвонить</Button>}{item.status === "waiting_room" && options.doctors.length > 0 && <select aria-label="Назначить врача" className="h-8 max-w-40 rounded-md border bg-background px-2 text-xs" value={item.assignedDoctorId || ""} onChange={(event) => event.target.value && void onPatch(item, { assignedDoctorId: Number(event.target.value), status: "in_progress" })}><option value="">Назначить врача</option>{options.doctors.map((doctor) => <option key={doctor.id} value={doctor.id}>{doctor.name}</option>)}</select>}{!["closed", "cancelled"].includes(item.status) && <Button size="sm" variant="ghost" onClick={() => void onPatch(item, { status: "closed", outcome: item.appointmentId ? "scheduled" : "handled", closureReason: "Обработано регистратурой" })}><CheckCircle2 />Закрыть</Button>}</div>}</CardContent></Card>;
}

function MetricsView({ metrics, period, setPeriod }: { metrics: Metrics; period: number; setPeriod: (period: number) => void }) {
  const funnel = Object.entries(metrics.funnel) as Array<[keyof Metrics["funnel"], number]>;
  const funnelLabels = { created: "Обращения", identified: "Клиент и питомец", scheduled: "Записаны", arrived: "Прибыли", started: "Приём начат", completed: "Завершены" };
  const maxHeat = Math.max(1, ...metrics.heatmap.map((item) => item.count));
  return <div className="space-y-4"><div className="flex justify-end gap-1">{[7, 30, 90].map((days) => <Button key={days} size="sm" variant={period === days ? "default" : "outline"} onClick={() => setPeriod(days)}>{days} дней</Button>)}</div><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><MetricCard icon={UsersRound} label="В работе сейчас" value={metrics.live.total} note={`${metrics.live.new} новых`} /><MetricCard icon={PersonStanding} label="У стойки" value={metrics.live.waitingRoom} note={`старейшее: ${formatAge(metrics.live.oldestMinutes)}`} /><MetricCard icon={AlertTriangle} label="Нарушен SLA" value={metrics.live.overdue} note={`${metrics.live.unassigned} без врача`} danger={metrics.live.overdue > 0} /><MetricCard icon={CalendarClock} label="Неудовлетворённый спрос" value={metrics.unmetDemand} note={`${metrics.live.callbacks} обратных звонков`} /></div><div className="grid gap-4 xl:grid-cols-2"><Card><CardHeader><CardTitle className="text-base">Воронка обращения</CardTitle></CardHeader><CardContent className="space-y-3">{funnel.map(([key, value]) => <div key={key}><div className="mb-1 flex justify-between text-xs"><span>{funnelLabels[key]}</span><b>{value}</b></div><div className="h-2 rounded-full bg-muted"><div className="h-2 rounded-full bg-emerald-500" style={{ width: `${metrics.funnel.created ? Math.max(value ? 3 : 0, value / metrics.funnel.created * 100) : 0}%` }} /></div></div>)}</CardContent></Card><Card><CardHeader><CardTitle className="text-base">Скорость обработки, минут</CardTitle></CardHeader><CardContent className="grid gap-3 sm:grid-cols-2"><Timing label="До взятия" value={metrics.timing.claim} /><Timing label="До назначения врача" value={metrics.timing.assignment} /><Timing label="До результата" value={metrics.timing.resolution} /><Timing label="У стойки" value={metrics.timing.waitingRoom} /></CardContent></Card><Card><CardHeader><CardTitle className="text-base">Источники и достоверность</CardTitle></CardHeader><CardContent className="space-y-2">{metrics.sources.length ? metrics.sources.map((item) => <div key={item.source} className="flex items-center justify-between rounded-lg border p-3 text-sm"><span>{sourceLabels[item.source] || item.source}</span><span><b>{item.count}</b><small className="ml-2 text-muted-foreground">{item.coverage === "automatic" ? "автоматически" : "события Heew"}</small></span></div>) : <Empty text="За период обращений нет" />}</CardContent></Card><Card><CardHeader><CardTitle className="text-base">Качество данных</CardTitle></CardHeader><CardContent><div className="mb-4 flex items-end justify-between"><div><div className="text-3xl font-semibold">{metrics.quality.completenessPercent}%</div><div className="text-xs text-muted-foreground">связаны клиент и питомец</div></div><UserRoundCheck className="size-8 text-emerald-500" /></div><div className="grid grid-cols-5 gap-2 text-center text-xs"><Quality value={metrics.quality.unlinked} label="не связаны" /><Quality value={metrics.quality.duplicateRisks} label="дубли" /><Quality value={metrics.quality.missingPhone} label="без телефона" /><Quality value={metrics.quality.reopened} label="переоткрыты" /><Quality value={metrics.quality.transfers} label="передачи" /></div></CardContent></Card><BreakdownCard title="Нагрузка по филиалам" items={metrics.branches.map((item) => ({ label: item.branch, value: item.count }))} /><BreakdownCard title="Результаты обращений" items={metrics.outcomes.map((item) => ({ label: item.outcome === "open" ? "Открытые" : item.outcome === "handled" ? "Обработаны" : item.outcome, value: item.count }))} /><Card className="xl:col-span-2"><CardHeader><CardTitle className="text-base">Нагрузка смены без рейтинга</CardTitle></CardHeader><CardContent className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">{metrics.staff.map((item) => <div key={item.name} className="rounded-lg border p-3"><div className="font-medium">{item.name}</div><div className="mt-1 text-xs text-muted-foreground">Всего {item.total} · активных {item.active} · закрыто {item.closed}{item.overdue ? ` · SLA ${item.overdue}` : ""}</div></div>)}</CardContent></Card></div><Card><CardHeader><CardTitle className="text-base">Тепловая карта спроса</CardTitle></CardHeader><CardContent><div className="overflow-x-auto"><div className="grid min-w-[720px] grid-cols-[40px_repeat(12,minmax(44px,1fr))] gap-1 text-[10px]"><div />{Array.from({ length: 12 }, (_, index) => <div key={index} className="text-center text-muted-foreground">{index * 2}:00</div>)}{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].flatMap((day) => [<div key={`${day}-label`} className="py-2 text-muted-foreground">{weekdayLabels[day]}</div>, ...Array.from({ length: 12 }, (_, index) => { const count = metrics.heatmap.filter((item) => item.weekday === day && item.hour >= index * 2 && item.hour < index * 2 + 2).reduce((sum, item) => sum + item.count, 0); return <div key={`${day}-${index}`} title={`${weekdayLabels[day]} ${index * 2}:00 · ${count}`} className="grid h-8 place-items-center rounded" style={{ backgroundColor: count ? `rgb(16 185 129 / ${0.12 + count / maxHeat * .75})` : "rgb(244 244 245)" }}>{count || ""}</div>; })])}</div></div></CardContent></Card></div>;
}

function SegmentTiming({ metrics }: { metrics: Metrics }) {
  const groups = [
    { key: "sources" as const, title: "Скорость по источникам", label: (value: string) => sourceLabels[value] || value },
    { key: "branches" as const, title: "Скорость по филиалам", label: (value: string) => value },
    { key: "outcomes" as const, title: "Скорость по результатам", label: (value: string) => value === "open" ? "Открытые" : value === "handled" ? "Обработаны" : value },
  ];
  return <div className="grid gap-4 xl:grid-cols-3">{groups.map((group) => <Card key={group.key}><CardHeader><CardTitle className="text-base">{group.title}</CardTitle></CardHeader><CardContent className="overflow-x-auto"><div className="min-w-[360px] space-y-2">{metrics.segments[group.key].map((item) => <div key={item.label} className="grid grid-cols-[minmax(100px,1fr)_38px_64px_64px] items-center gap-2 border-b pb-2 text-xs last:border-0"><span className="truncate font-medium">{group.label(item.label)}</span><span className="text-right">n={item.count}</span><span className="text-right text-muted-foreground" title="Median до взятия">M {item.claimMedian}</span><span className="text-right text-muted-foreground" title="P90 до результата">P90 {item.resolutionP90}</span></div>)}</div></CardContent></Card>)}</div>;
}

function Field({ label, className = "", children }: { label: string; className?: string; children: React.ReactNode }) { return <div className={className}><Label className="mb-1.5 block">{label}</Label>{children}</div>; }
function Info({ label, value, danger }: { label: string; value: string; danger?: boolean }) { return <div className="rounded-lg border p-3"><div className="text-xs text-muted-foreground">{label}</div><div className={danger ? "mt-1 font-medium text-amber-700" : "mt-1 font-medium"}>{value}</div></div>; }
function MetricCard({ icon: Icon, label, value, note, danger }: { icon: typeof Clock3; label: string; value: number; note: string; danger?: boolean }) { return <Card><CardContent className="flex items-center gap-3 p-4"><div className={danger ? "rounded-lg bg-amber-100 p-2 text-amber-700" : "rounded-lg bg-muted p-2"}><Icon className="size-4" /></div><div><p className="text-xs text-muted-foreground">{label}</p><p className="text-xl font-semibold">{value}</p><p className="text-xs text-muted-foreground">{note}</p></div></CardContent></Card>; }
function Timing({ label, value }: { label: string; value: { median: number; p90: number; coverage: number } }) { return <div className="rounded-xl bg-muted p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-xl font-semibold">{value.median}</p><p className="text-xs text-muted-foreground">P90: {value.p90} · n={value.coverage}</p></div>; }
function Quality({ value, label }: { value: number; label: string }) { return <div className="rounded-lg bg-muted p-2"><b className="block text-base">{value}</b><span className="text-muted-foreground">{label}</span></div>; }
function BreakdownCard({ title, items }: { title: string; items: Array<{ label: string; value: number }> }) { const max = Math.max(1, ...items.map((item) => item.value)); return <Card><CardHeader><CardTitle className="text-base">{title}</CardTitle></CardHeader><CardContent className="space-y-3">{items.length ? items.map((item) => <div key={item.label}><div className="mb-1 flex justify-between text-xs"><span>{item.label}</span><b>{item.value}</b></div><div className="h-1.5 rounded-full bg-muted"><div className="h-1.5 rounded-full bg-sky-500" style={{ width: `${item.value / max * 100}%` }} /></div></div>) : <Empty text="Нет данных" />}</CardContent></Card>; }
function Empty({ text }: { text: string }) { return <p className="py-8 text-center text-sm text-muted-foreground">{text}</p>; }
