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
  SlidersHorizontal,
  UserRound,
  X,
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
  const [filtersOpen, setFiltersOpen] = useState(false);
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

  const activeFilterCount = [status !== "active", taskType !== "all", due !== "all", isControlView && assigneeId !== "all"].filter(Boolean).length;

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
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">{isControlView ? "Контроль поручений" : "Мои дела"}</h1>
          <p className="text-sm text-muted-foreground">
            {isControlView ? "Ручные действия сотрудников, сроки и передача работы между разделами" : "Личные поручения по клиентам, пациентам, приёмам и медкартам"}
          </p>
        </div>
        <TaskCreateDialog label="Новое поручение" variant="default" onCreated={load} />
      </div>

      <div className="flex flex-wrap items-center gap-x-1 rounded-xl border bg-card p-1.5 shadow-sm">
        <Metric label={scope === "mine" ? "Мне поручено" : "Активные"} value={summary.active} icon={CheckSquare} />
        <Metric label="Просрочено" value={summary.overdue} icon={AlertCircle} tone={summary.overdue ? "warning" : "default"} onClick={() => setDue(due === "overdue" ? "all" : "overdue")} active={due === "overdue"} />
        <Metric label="Сегодня" value={summary.today} icon={Clock3} onClick={() => setDue(due === "today" ? "all" : "today")} active={due === "today"} />
      </div>

      <div className="space-y-2 rounded-xl border bg-card p-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <div className="no-scrollbar flex max-w-full overflow-x-auto rounded-lg bg-muted p-1">
            <ScopeButton active={scope === "mine"} onClick={() => setScope("mine")}>Мне поручено</ScopeButton>
            <ScopeButton active={scope === "created"} onClick={() => setScope("created")}>Создано мной</ScopeButton>
            {isControlView && <ScopeButton active={scope === "all"} onClick={() => setScope("all")}>Вся клиника</ScopeButton>}
          </div>
          <div className="relative min-w-52 flex-1"><Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" /><Input className="pl-9" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Название, клиент или питомец" /></div>
          <Button variant={filtersOpen || activeFilterCount ? "secondary" : "outline"} onClick={() => setFiltersOpen((value) => !value)}>
            <SlidersHorizontal />Фильтры{activeFilterCount ? <span className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-semibold text-primary-foreground">{activeFilterCount}</span> : null}
          </Button>
          <SavedViews pageKey="tasks" currentFilters={{ status, taskType, assigneeId, scope, due }} currentColumns={[]} currentSortField="" currentSortDirection="asc" onApply={(view) => { const filters = view.filters as Record<string, string>; if (filters.status) setStatus(filters.status); if (filters.taskType) setTaskType(filters.taskType); if (filters.assigneeId) setAssigneeId(filters.assigneeId); if (filters.scope && (isControlView || filters.scope !== "all")) setScope(filters.scope); if (filters.due) setDue(filters.due); }} />
        </div>
        {filtersOpen && <div className="flex flex-wrap gap-2 border-t pt-3">
          <Filter value={status} set={setStatus} items={{ active: "Нужно сделать", all: "Все статусы", new: "Новые", in_progress: "В работе", completed: "Выполненные", cancelled: "Отменённые" }} />
          <Filter value={taskType} set={setTaskType} items={{ all: "Все действия", task: "Поручения", call: "Перезвонить" }} />
          {isControlView && scope === "all" && <Select value={assigneeId} onValueChange={(value) => value && setAssigneeId(value)}><SelectTrigger className="w-48 max-w-full"><SelectValue>{assigneeId === "all" ? "Все ответственные" : assignees.find((item) => String(item.id) === assigneeId)?.name}</SelectValue></SelectTrigger><SelectContent><SelectItem value="all">Все ответственные</SelectItem>{assignees.map((item) => <SelectItem key={item.id} value={String(item.id)}>{item.name}</SelectItem>)}</SelectContent></Select>}
        </div>}
      </div>

      <div className={cn("grid min-w-0 gap-4", detail && "xl:grid-cols-[minmax(0,1fr)_380px]")}>
        <div className="min-w-0">
          {loading ? <div className="flex h-52 items-center justify-center rounded-xl border bg-card"><Loader2 className="animate-spin" /></div>
            : error ? <div className="flex h-52 flex-col items-center justify-center gap-3 rounded-xl border bg-card text-center"><AlertCircle className="size-6 text-destructive" /><div><p className="font-medium">Не удалось загрузить поручения</p><p className="text-sm text-muted-foreground">{error}</p></div><Button variant="outline" onClick={() => void load()}>Повторить</Button></div>
            : items.length === 0 ? <div className="flex h-52 flex-col items-center justify-center gap-2 rounded-xl border border-dashed bg-card text-center"><CheckSquare className="size-7 text-muted-foreground/60" /><p className="font-medium">{status === "active" ? "В этой очереди всё выполнено" : "Поручений не найдено"}</p><p className="max-w-md px-4 text-sm text-muted-foreground">Поручения появляются здесь из карточек клиента, пациента, приёма, медкарты или автоматического сценария.</p></div>
            : <div className="overflow-hidden rounded-xl border bg-card shadow-sm">{groups.map((group, groupIndex) => <section key={group.id}><div className={cn("sticky top-0 z-10 flex items-center justify-between border-b bg-muted/70 px-4 py-2.5 backdrop-blur", groupIndex > 0 && "border-t", group.tone === "danger" && "bg-rose-50/90")}><div className="flex items-center gap-2"><span className={cn("size-2 rounded-full bg-muted-foreground/40", group.tone === "danger" && "bg-rose-500", group.id === "today" && "bg-amber-500")} /><h2 className={cn("text-xs font-semibold uppercase tracking-wide", group.tone === "danger" && "text-rose-700")}>{group.label}</h2></div><span className="rounded-full bg-background/80 px-2 py-0.5 text-xs text-muted-foreground">{group.items.length}</span></div><div className="divide-y">{group.items.map((item) => <TaskRow key={item.id} item={item} groupId={group.id} selected={detail?.task.id === item.id} navigate={navigate} openTask={openTask} changeStatus={changeStatus} startMangoCall={startMangoCall} cancel={() => setCancelTarget(item)} canCall={Boolean(user?.permissions.includes("telephony.call"))} canManage={Boolean(user?.permissions.includes("tasks.manage"))} canComplete={Boolean(user?.permissions.includes("tasks.complete"))} />)}</div></section>)}</div>}
        </div>

        {detail && <TaskInspector detail={detail} navigate={navigate} close={() => { setDetail(null); if (taskId) navigate("/tasks"); }} />}
      </div>

      {total > 50 && <div className="flex items-center justify-between"><p className="text-sm text-muted-foreground">Показано {Math.min((page - 1) * 50 + 1, total)}–{Math.min(page * 50, total)} из {total}</p><div className="flex gap-2"><Button variant="outline" size="sm" disabled={page === 1} onClick={() => setPage((value) => value - 1)}><ChevronLeft />Назад</Button><Button variant="outline" size="sm" disabled={page * 50 >= total} onClick={() => setPage((value) => value + 1)}>Дальше<ChevronRight /></Button></div></div>}

      <AlertDialog open={Boolean(cancelTarget)} onOpenChange={(open) => { if (!open) { setCancelTarget(null); setCancelReason(""); } }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Отменить поручение?</AlertDialogTitle><AlertDialogDescription>Оно исчезнет из активной очереди, но останется в истории. Укажите причину, чтобы решение было понятно коллегам.</AlertDialogDescription></AlertDialogHeader><Textarea aria-label="Причина отмены" value={cancelReason} onChange={(event) => setCancelReason(event.target.value)} placeholder="Почему поручение больше не нужно" /><AlertDialogFooter><AlertDialogCancel>Не отменять</AlertDialogCancel><AlertDialogAction disabled={!cancelReason.trim()} onClick={() => cancelTarget && void changeStatus(cancelTarget, "cancelled", cancelReason)}>Отменить поручение</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
    </div>
  );
}

function TaskRow({ item, groupId, selected, navigate, openTask, changeStatus, startMangoCall, cancel, canCall, canManage, canComplete }: { item: TaskItem; groupId: string; selected: boolean; navigate: (path: string) => void; openTask: (id: number) => void; changeStatus: (item: TaskItem, status: TaskItem["status"], note?: string) => Promise<void>; startMangoCall: (item: TaskItem) => Promise<void>; cancel: () => void; canCall: boolean; canManage: boolean; canComplete: boolean }) {
  const terminal = ["completed", "cancelled"].includes(item.status);
  const context = [item.petName, item.clientName].filter(Boolean).join(" · ") || "Без привязки";
  const source = item.medicalRecordId ? `Медкарта №${item.medicalRecordId}` : item.appointmentId ? `Приём №${item.appointmentId}` : "Общее поручение";
  return <div className={cn("group relative grid gap-3 px-4 py-3.5 transition-colors hover:bg-muted/35 lg:grid-cols-[minmax(260px,1fr)_180px_170px_auto] lg:items-center", selected && "bg-primary/5", groupId === "overdue" && "before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-rose-500")}>
    <div className="flex min-w-0 items-start gap-3">
      {!terminal && canComplete ? <button className={cn("mt-0.5 grid size-6 shrink-0 place-items-center rounded-full border transition-colors hover:border-primary hover:bg-primary hover:text-primary-foreground", item.status === "in_progress" && "border-primary/40 bg-primary/10 text-primary")} onClick={() => void changeStatus(item, "completed")} aria-label="Выполнить поручение"><Check className="size-3.5 opacity-0 group-hover:opacity-100" /></button> : <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground">{terminal ? <Check className="size-3.5" /> : item.taskType === "call" ? <Phone className="size-3.5" /> : <CheckSquare className="size-3.5" />}</span>}
      <button className="min-w-0 text-left" onClick={() => openTask(item.id)}>
        <div className="flex min-w-0 items-center gap-2"><span className={cn("size-2 shrink-0 rounded-full", item.priority === "urgent" ? "bg-rose-500" : item.priority === "high" ? "bg-amber-500" : item.priority === "low" ? "bg-sky-400" : "bg-muted-foreground/30")} title={`${priorityLabels[item.priority]} приоритет`} /><span className="truncate font-medium group-hover:text-primary">{item.title}</span>{item.taskType === "call" && <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-medium text-sky-700">Звонок</span>}</div>
        <p className="mt-1 line-clamp-1 text-xs text-muted-foreground">{item.description || "Без описания"}</p>
      </button>
    </div>
    <div className="min-w-0 text-sm"><button className="block max-w-full truncate text-left hover:underline" onClick={() => item.petId ? navigate(`/pets/${item.petId}`) : item.clientId && navigate(`/clients/${item.clientId}`)}>{context}</button><span className="block truncate text-xs text-muted-foreground">{source}</span></div>
    <div className="text-sm"><div className={cn("font-medium", groupId === "overdue" && "text-rose-700", groupId === "today" && "text-amber-700")}>{formatClinicDateTime(item.dueAt)}</div><div className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-muted-foreground"><UserRound className="size-3.5 shrink-0" />{item.assigneeName}</div></div>
    <div className="flex flex-wrap items-center gap-1 lg:justify-end lg:opacity-70 lg:transition-opacity lg:group-hover:opacity-100 lg:group-focus-within:opacity-100">{item.taskType === "call" && item.clientId && !terminal && canCall && <Button size="sm" variant="outline" onClick={() => void startMangoCall(item)}><Phone />Позвонить</Button>}{item.status === "new" && canManage && <Button size="sm" variant="outline" onClick={() => void changeStatus(item, "in_progress")}>В работу</Button>}{!terminal && canManage && <Button size="icon-sm" variant="ghost" className="text-muted-foreground hover:text-destructive" onClick={cancel} aria-label="Отменить поручение"><XCircle /></Button>}</div>
  </div>;
}

function TaskInspector({ detail, navigate, close }: { detail: { task: TaskItem; history: Array<{ id: number; action: string; fromStatus: string; toStatus: string; note: string; createdAt: string; actorName: string }> }; navigate: (path: string) => void; close: () => void }) {
  const item = detail.task;
  return <aside className="fixed inset-0 z-50 overflow-y-auto bg-background p-4 shadow-2xl xl:sticky xl:top-4 xl:z-0 xl:max-h-[calc(100vh-2rem)] xl:rounded-xl xl:border xl:p-5 xl:shadow-sm" aria-label="Карточка поручения">
    <div className="flex items-start justify-between gap-3 border-b pb-4"><div className="min-w-0"><div className="mb-2 flex flex-wrap items-center gap-2"><span className={cn("rounded-full px-2 py-1 text-[11px] font-medium", item.status === "completed" ? "bg-emerald-50 text-emerald-700" : item.status === "cancelled" ? "bg-muted text-muted-foreground" : item.status === "in_progress" ? "bg-sky-50 text-sky-700" : "bg-amber-50 text-amber-700")}>{statusLabels[item.status]}</span><span className="text-xs text-muted-foreground">{priorityLabels[item.priority]} приоритет</span></div><h2 className="text-lg font-semibold leading-snug">{item.title}</h2></div><Button size="icon-sm" variant="ghost" onClick={close} aria-label="Закрыть карточку"><X /></Button></div>
    <div className="space-y-5 py-5">
      <div className={cn("rounded-lg bg-muted/50 p-3", new Date(item.dueAt).getTime() < Date.now() && !["completed", "cancelled"].includes(item.status) && "bg-rose-50 text-rose-800")}><div className="text-xs opacity-70">Срок</div><div className="mt-1 font-medium">{formatClinicDateTime(item.dueAt)}</div><div className="mt-1 flex items-center gap-1.5 text-xs opacity-75"><UserRound className="size-3.5" />{item.assigneeName}</div></div>
      <div><h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Описание</h3><p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">{item.description || "Описание не заполнено"}</p></div>
      <div><h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Связанный контекст</h3><div className="mt-2 flex flex-wrap gap-2">{item.petId && <Button size="sm" variant="outline" onClick={() => navigate(`/pets/${item.petId}`)}>Питомец</Button>}{item.clientId && <Button size="sm" variant="outline" onClick={() => navigate(`/clients/${item.clientId}`)}>Владелец</Button>}{item.appointmentId && <Button size="sm" variant="outline" onClick={() => navigate(`/appointments/${item.appointmentId}`)}><ExternalLink />Приём</Button>}{item.medicalRecordId && <Button size="sm" variant="outline" onClick={() => navigate(`/medical-records/${item.medicalRecordId}`)}><ExternalLink />Медкарта</Button>}</div></div>
      <div><h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">История поручения</h3><div className="mt-3 border-l pl-4">{detail.history.map((entry) => <div key={entry.id} className="relative pb-5 last:pb-0"><span className="absolute -left-[21px] top-1 size-2.5 rounded-full border-2 border-background bg-muted-foreground/50" /><div className="flex flex-wrap justify-between gap-2 text-xs"><b>{entry.actorName || "Сотрудник"}</b><span className="text-muted-foreground">{formatClinicDateTime(entry.createdAt)}</span></div><p className="mt-1 text-sm">{entry.action === "create" ? "Поручение создано" : entry.action === "status" ? `Статус: ${statusLabels[entry.fromStatus as keyof typeof statusLabels] || "не указан"} → ${statusLabels[entry.toStatus as keyof typeof statusLabels] || "не указан"}` : "Поручение обновлено"}</p>{entry.note && <p className="mt-1 text-sm text-muted-foreground">{entry.note}</p>}</div>)}</div></div>
    </div>
  </aside>;
}

function ScopeButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) { return <button className={cn("whitespace-nowrap rounded-md px-3 py-1.5 text-sm", active ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground")} onClick={onClick}>{children}</button>; }
function Filter({ value, set, items }: { value: string; set: (value: string) => void; items: Record<string, string> }) { return <Select value={value} onValueChange={(next) => next && set(next)}><SelectTrigger className="w-44 max-w-full shrink-0"><SelectValue>{items[value]}</SelectValue></SelectTrigger><SelectContent>{Object.entries(items).map(([key, label]) => <SelectItem key={key} value={key}>{label}</SelectItem>)}</SelectContent></Select>; }
function Metric({ label, value, icon: Icon, tone = "default", onClick, active }: { label: string; value: number; icon: typeof CheckSquare; tone?: "default" | "warning"; onClick?: () => void; active?: boolean }) { const Component = onClick ? "button" : "div"; return <Component onClick={onClick} className={cn("flex min-w-0 items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors", onClick && "hover:bg-muted", tone === "warning" && "text-rose-700", active && "bg-primary/10 text-primary")}><Icon className="size-4 shrink-0 opacity-70" /><span className="whitespace-nowrap text-muted-foreground">{label}</span><b className="tabular-nums">{value}</b></Component>; }
