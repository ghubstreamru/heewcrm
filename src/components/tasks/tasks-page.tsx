import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock3,
  ExternalLink,
  Loader2,
  Phone,
  Search,
  UserRound,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/auth-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { clinicTimezone, formatClinicDateTime } from "@/lib/clinic-time";
import { cn } from "@/lib/utils";
import { TaskCreateDialog } from "@/components/tasks/task-create-dialog";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SavedViews } from "@/components/ui/saved-views";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";

interface TaskItem {
  id: number;
  taskType: "task" | "call";
  title: string;
  description: string;
  priority: "low" | "normal" | "high" | "urgent";
  status: "new" | "in_progress" | "completed" | "cancelled";
  assigneeId: number;
  assigneeName: string;
  dueAt: string;
  clientId: number | null;
  clientName: string;
  petId: number | null;
  petName: string;
  appointmentId: number | null;
  appointmentAt: string | null;
  medicalRecordId: number | null;
  creatorName: string;
  createdAt: string;
}

interface Assignee { id: number; name: string; role: string }
interface TaskSummary { active: number; overdue: number; today: number }
interface TasksResponse { items: TaskItem[]; total: number; page: number; limit: number; summary: TaskSummary }

const statusLabels = { new: "Новое", in_progress: "В работе", completed: "Выполнено", cancelled: "Отменено" };
const priorityLabels = { low: "Низкий", normal: "Обычный", high: "Высокий", urgent: "Срочный" };

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", ...options });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Ошибка запроса");
  return data;
}

function clinicDateKey(value: Date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: clinicTimezone(), year: "numeric", month: "2-digit", day: "2-digit",
  }).format(value);
}

export function TasksPage({ navigate, taskId }: { navigate: (path: string) => void; taskId?: number | null }) {
  const { user } = useAuth();
  const isControlView = user?.role === "clinic_owner";
  const [items, setItems] = useState<TaskItem[]>([]);
  const [assignees, setAssignees] = useState<Assignee[]>([]);
  const [summary, setSummary] = useState<TaskSummary>({ active: 0, overdue: 0, today: 0 });
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("active");
  const [taskType, setTaskType] = useState("all");
  const [due, setDue] = useState("all");
  const [scope, setScope] = useState(isControlView ? "all" : "mine");
  const [assigneeId, setAssigneeId] = useState("all");
  const [detail, setDetail] = useState<{ task: TaskItem; history: Array<{ id: number; action: string; fromStatus: string; toStatus: string; note: string; createdAt: string; actorName: string }> } | null>(null);
  const [cancelTarget, setCancelTarget] = useState<TaskItem | null>(null);
  const [cancelReason, setCancelReason] = useState("");

  const openTask = useCallback(async (id: number) => {
    try { setDetail(await api(`/api/tasks/${id}`)); }
    catch (requestError) { toast.error(requestError instanceof Error ? requestError.message : "Не удалось открыть поручение"); }
  }, []);
  useEffect(() => { if (taskId) void openTask(taskId); }, [openTask, taskId]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ status, scope, due, page: String(page), limit: "50" });
      if (taskType !== "all") params.set("taskType", taskType);
      if (isControlView && assigneeId !== "all") params.set("assigneeId", assigneeId);
      if (query.trim()) params.set("query", query.trim());
      const [tasks, options] = await Promise.all([
        api<TasksResponse>(`/api/tasks?${params}`),
        api<{ assignees: Assignee[] }>("/api/tasks/options"),
      ]);
      setItems(tasks.items);
      setSummary(tasks.summary);
      setTotal(tasks.total);
      setAssignees(options.assignees);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось загрузить поручения");
    } finally { setLoading(false); }
  }, [assigneeId, due, isControlView, page, query, scope, status, taskType]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 250);
    return () => window.clearTimeout(timer);
  }, [load]);
  useEffect(() => setPage(1), [assigneeId, due, query, scope, status, taskType]);

  const groups = useMemo(() => {
    const now = new Date();
    const today = clinicDateKey(now);
    const result: Array<{ id: string; label: string; items: TaskItem[]; tone?: "danger" }> = [
      { id: "overdue", label: "Просрочено", items: [], tone: "danger" },
      { id: "today", label: "Сегодня", items: [] },
      { id: "upcoming", label: "Дальше", items: [] },
      { id: "closed", label: "Завершённые", items: [] },
    ];
    for (const item of items) {
      if (["completed", "cancelled"].includes(item.status)) result[3].items.push(item);
      else if (new Date(item.dueAt).getTime() < now.getTime()) result[0].items.push(item);
      else if (clinicDateKey(new Date(item.dueAt)) === today) result[1].items.push(item);
      else result[2].items.push(item);
    }
    return result.filter((group) => group.items.length > 0);
  }, [items]);

  const changeStatus = async (item: TaskItem, nextStatus: TaskItem["status"], note = "") => {
    try {
      await api(`/api/tasks/${item.id}/status`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: nextStatus, note }),
      });
      toast.success(nextStatus === "completed" ? "Поручение выполнено" : nextStatus === "cancelled" ? "Поручение отменено" : "Поручение взято в работу");
      setCancelTarget(null);
      setCancelReason("");
      await load();
    } catch (requestError) { toast.error(requestError instanceof Error ? requestError.message : "Не удалось изменить статус"); }
  };

  const startMangoCall = async (item: TaskItem) => {
    try {
      await api("/api/telephony/calls", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clientId: item.clientId, taskId: item.id }),
      });
      toast.success("Mango набирает сотрудника, затем клиента");
      await load();
    } catch (requestError) { toast.error(requestError instanceof Error ? requestError.message : "Не удалось начать звонок"); }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">{isControlView ? "Контроль поручений" : "Мои дела"}</h1>
          <p className="text-sm text-muted-foreground">
            {isControlView ? "Ручные действия сотрудников, сроки и передача работы между разделами" : "Личные поручения по клиентам, пациентам, приёмам и медкартам"}
          </p>
        </div>
        <TaskCreateDialog label="Новое поручение" variant="default" onCreated={load} />
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Metric label={scope === "mine" ? "Мне поручено" : "Активные"} value={summary.active} icon={CheckSquare} />
        <Metric label="Просрочено" value={summary.overdue} icon={AlertCircle} tone={summary.overdue ? "warning" : "default"} onClick={() => setDue(due === "overdue" ? "all" : "overdue")} active={due === "overdue"} />
        <Metric label="На сегодня" value={summary.today} icon={Clock3} onClick={() => setDue(due === "today" ? "all" : "today")} active={due === "today"} />
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3">
        <div className="flex rounded-lg bg-muted p-1">
          <ScopeButton active={scope === "mine"} onClick={() => setScope("mine")}>Мне поручено</ScopeButton>
          <ScopeButton active={scope === "created"} onClick={() => setScope("created")}>Создано мной</ScopeButton>
          {isControlView && <ScopeButton active={scope === "all"} onClick={() => setScope("all")}>Вся клиника</ScopeButton>}
        </div>
        <div className="relative min-w-56 flex-1"><Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" /><Input className="pl-9" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Название, клиент или питомец" /></div>
        <Filter value={status} set={setStatus} items={{ active: "Нужно сделать", all: "Все статусы", new: "Новые", in_progress: "В работе", completed: "Выполненные", cancelled: "Отменённые" }} />
        <Filter value={taskType} set={setTaskType} items={{ all: "Все действия", task: "Поручения", call: "Перезвонить" }} />
        {isControlView && scope === "all" && <Select value={assigneeId} onValueChange={(value) => value && setAssigneeId(value)}><SelectTrigger className="w-48"><SelectValue>{assigneeId === "all" ? "Все ответственные" : assignees.find((item) => String(item.id) === assigneeId)?.name}</SelectValue></SelectTrigger><SelectContent><SelectItem value="all">Все ответственные</SelectItem>{assignees.map((item) => <SelectItem key={item.id} value={String(item.id)}>{item.name}</SelectItem>)}</SelectContent></Select>}
        <SavedViews pageKey="tasks" currentFilters={{ status, taskType, assigneeId, scope, due }} currentColumns={[]} currentSortField="" currentSortDirection="asc" onApply={(view) => { const filters = view.filters as Record<string, string>; if (filters.status) setStatus(filters.status); if (filters.taskType) setTaskType(filters.taskType); if (filters.assigneeId) setAssigneeId(filters.assigneeId); if (filters.scope && (isControlView || filters.scope !== "all")) setScope(filters.scope); if (filters.due) setDue(filters.due); }} />
      </div>

      {loading ? <div className="flex h-52 items-center justify-center rounded-xl border bg-card"><Loader2 className="animate-spin" /></div>
        : error ? <div className="flex h-52 flex-col items-center justify-center gap-3 rounded-xl border bg-card text-center"><AlertCircle className="size-6 text-destructive" /><div><p className="font-medium">Не удалось загрузить поручения</p><p className="text-sm text-muted-foreground">{error}</p></div><Button variant="outline" onClick={() => void load()}>Повторить</Button></div>
        : items.length === 0 ? <div className="flex h-52 flex-col items-center justify-center gap-2 rounded-xl border bg-card text-center"><CheckSquare className="size-7 text-muted-foreground" /><p className="font-medium">{status === "active" ? "В этой очереди всё выполнено" : "Поручений не найдено"}</p><p className="max-w-md text-sm text-muted-foreground">Поручения появляются здесь из карточек клиента, пациента, приёма, медкарты или автоматического сценария.</p></div>
        : <div className="space-y-4">{groups.map((group) => <section key={group.id} className="overflow-hidden rounded-xl border bg-card"><div className="flex items-center justify-between border-b bg-muted/30 px-4 py-2.5"><h2 className={cn("text-sm font-semibold", group.tone === "danger" && "text-destructive")}>{group.label}</h2><span className="text-xs text-muted-foreground">{group.items.length}</span></div><div className="divide-y">{group.items.map((item) => <TaskRow key={item.id} item={item} navigate={navigate} openTask={openTask} changeStatus={changeStatus} startMangoCall={startMangoCall} cancel={() => setCancelTarget(item)} canCall={Boolean(user?.permissions.includes("telephony.call"))} canManage={Boolean(user?.permissions.includes("tasks.manage"))} canComplete={Boolean(user?.permissions.includes("tasks.complete"))} />)}</div></section>)}</div>}

      {total > 50 && <div className="flex items-center justify-between"><p className="text-sm text-muted-foreground">Показано {Math.min((page - 1) * 50 + 1, total)}–{Math.min(page * 50, total)} из {total}</p><div className="flex gap-2"><Button variant="outline" size="sm" disabled={page === 1} onClick={() => setPage((value) => value - 1)}><ChevronLeft />Назад</Button><Button variant="outline" size="sm" disabled={page * 50 >= total} onClick={() => setPage((value) => value + 1)}>Дальше<ChevronRight /></Button></div></div>}

      <Dialog open={Boolean(detail)} onOpenChange={(open) => { if (!open) { setDetail(null); if (taskId) navigate("/tasks"); } }}><DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">{detail && <><DialogHeader><DialogTitle>{detail.task.title}</DialogTitle><DialogDescription>{statusLabels[detail.task.status]} · {priorityLabels[detail.task.priority]} приоритет · {formatClinicDateTime(detail.task.dueAt)}</DialogDescription></DialogHeader><p className="whitespace-pre-wrap text-sm">{detail.task.description || "Описание не заполнено"}</p><div className="flex flex-wrap gap-2">{detail.task.petId && <Button variant="outline" onClick={() => navigate(`/pets/${detail.task.petId}`)}>Питомец</Button>}{detail.task.clientId && <Button variant="outline" onClick={() => navigate(`/clients/${detail.task.clientId}`)}>Владелец</Button>}{detail.task.appointmentId && <Button variant="outline" onClick={() => navigate(`/appointments/${detail.task.appointmentId}`)}><ExternalLink />Приём</Button>}{detail.task.medicalRecordId && <Button variant="outline" onClick={() => navigate(`/medical-records/${detail.task.medicalRecordId}`)}><ExternalLink />Медкарта</Button>}</div><div><h3 className="mb-2 text-sm font-semibold">История поручения</h3><div className="space-y-2">{detail.history.map((entry) => <div key={entry.id} className="rounded-lg border p-3"><div className="flex justify-between gap-3 text-xs text-muted-foreground"><b className="text-foreground">{entry.actorName || "Сотрудник"}</b><span>{formatClinicDateTime(entry.createdAt)}</span></div><p className="mt-1 text-sm">{entry.action === "create" ? "Поручение создано" : entry.action === "status" ? `Статус изменён: ${statusLabels[entry.fromStatus as keyof typeof statusLabels] || "не указан"} → ${statusLabels[entry.toStatus as keyof typeof statusLabels] || "не указан"}` : "Поручение обновлено"}</p>{entry.note && <p className="mt-1 text-sm text-muted-foreground">{entry.note}</p>}</div>)}</div></div></>}</DialogContent></Dialog>

      <AlertDialog open={Boolean(cancelTarget)} onOpenChange={(open) => { if (!open) { setCancelTarget(null); setCancelReason(""); } }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Отменить поручение?</AlertDialogTitle><AlertDialogDescription>Оно исчезнет из активной очереди, но останется в истории. Укажите причину, чтобы решение было понятно коллегам.</AlertDialogDescription></AlertDialogHeader><Textarea aria-label="Причина отмены" value={cancelReason} onChange={(event) => setCancelReason(event.target.value)} placeholder="Почему поручение больше не нужно" /><AlertDialogFooter><AlertDialogCancel>Не отменять</AlertDialogCancel><AlertDialogAction disabled={!cancelReason.trim()} onClick={() => cancelTarget && void changeStatus(cancelTarget, "cancelled", cancelReason)}>Отменить поручение</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
    </div>
  );
}

function TaskRow({ item, navigate, openTask, changeStatus, startMangoCall, cancel, canCall, canManage, canComplete }: { item: TaskItem; navigate: (path: string) => void; openTask: (id: number) => void; changeStatus: (item: TaskItem, status: TaskItem["status"], note?: string) => Promise<void>; startMangoCall: (item: TaskItem) => Promise<void>; cancel: () => void; canCall: boolean; canManage: boolean; canComplete: boolean }) {
  const terminal = ["completed", "cancelled"].includes(item.status);
  return <div className="grid gap-3 p-4 lg:grid-cols-[minmax(260px,1.5fr)_170px_180px_minmax(220px,1fr)] lg:items-center"><button className="min-w-0 text-left" onClick={() => openTask(item.id)}><div className="flex items-center gap-2">{item.taskType === "call" ? <Phone className="size-4" /> : <CheckSquare className="size-4" />}<span className="font-medium hover:underline">{item.title}</span><span className={cn("rounded px-1.5 py-0.5 text-[10px] font-semibold", item.priority === "urgent" ? "bg-red-100 text-red-700" : item.priority === "high" ? "bg-amber-100 text-amber-700" : "bg-muted text-muted-foreground")}>{priorityLabels[item.priority]}</span></div><p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{item.description || "Без описания"}</p></button><div className="text-sm"><div>{formatClinicDateTime(item.dueAt)}</div><div className="text-xs text-muted-foreground">{statusLabels[item.status]}</div></div><div className="text-sm"><div className="flex items-center gap-1.5"><UserRound className="size-3.5 text-muted-foreground" />{item.assigneeName}</div><div className="mt-1 text-xs text-muted-foreground">Поставил: {item.creatorName || "Сотрудник"}</div></div><div className="flex flex-wrap items-center justify-between gap-2"><div className="min-w-0 text-sm"><button className="block truncate hover:underline" onClick={() => item.petId ? navigate(`/pets/${item.petId}`) : item.clientId && navigate(`/clients/${item.clientId}`)}>{[item.petName, item.clientName].filter(Boolean).join(" · ") || "Без привязки"}</button>{item.medicalRecordId ? <button className="block text-xs text-primary hover:underline" onClick={() => navigate(`/medical-records/${item.medicalRecordId}`)}>Медкарта №{item.medicalRecordId}</button> : item.appointmentId ? <button className="block text-xs text-primary hover:underline" onClick={() => navigate(`/appointments/${item.appointmentId}`)}>Приём №{item.appointmentId}</button> : <span className="block text-xs text-muted-foreground">Общее поручение</span>}</div><div className="flex gap-1">{item.taskType === "call" && item.clientId && !terminal && canCall && <Button size="sm" variant="outline" onClick={() => void startMangoCall(item)}><Phone />Позвонить</Button>}{item.status === "new" && canManage && <Button size="sm" variant="outline" onClick={() => void changeStatus(item, "in_progress")}>В работу</Button>}{!terminal && canComplete && <Button size="icon-sm" onClick={() => void changeStatus(item, "completed")} aria-label="Выполнить поручение"><Check /></Button>}{!terminal && canManage && <Button size="icon-sm" variant="ghost" className="text-muted-foreground hover:text-destructive" onClick={cancel} aria-label="Отменить поручение"><XCircle /></Button>}</div></div></div>;
}

function ScopeButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) { return <button className={cn("rounded-md px-3 py-1.5 text-sm", active ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground")} onClick={onClick}>{children}</button>; }
function Filter({ value, set, items }: { value: string; set: (value: string) => void; items: Record<string, string> }) { return <Select value={value} onValueChange={(next) => next && set(next)}><SelectTrigger className="w-44 shrink-0"><SelectValue>{items[value]}</SelectValue></SelectTrigger><SelectContent>{Object.entries(items).map(([key, label]) => <SelectItem key={key} value={key}>{label}</SelectItem>)}</SelectContent></Select>; }
function Metric({ label, value, icon: Icon, tone = "default", onClick, active }: { label: string; value: number; icon: typeof CheckSquare; tone?: "default" | "warning"; onClick?: () => void; active?: boolean }) { const Component = onClick ? "button" : "div"; return <Component onClick={onClick} className={cn("rounded-xl border bg-card p-4 text-left", tone === "warning" && "border-amber-200 bg-amber-50", active && "ring-2 ring-primary/30")}><div className="flex items-center justify-between"><div><div className="text-xs text-muted-foreground">{label}</div><div className="mt-1 text-2xl font-semibold">{value}</div></div><Icon className="size-5 text-muted-foreground" /></div></Component>; }
