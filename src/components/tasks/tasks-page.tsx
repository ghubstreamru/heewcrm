import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, CheckSquare, Clock3, ExternalLink, Loader2, Phone, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/auth-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatClinicDateTime } from "@/lib/clinic-time";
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

const statusLabels = {
  new: "Новая",
  in_progress: "В работе",
  completed: "Выполнена",
  cancelled: "Отменена",
};
const priorityLabels = { low: "Низкий", normal: "Обычный", high: "Высокий", urgent: "Срочный" };

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", ...options });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Ошибка запроса");
  return data;
}

export function TasksPage({ navigate,taskId }: { navigate: (path: string) => void;taskId?:number|null }) {
  const { user } = useAuth();
  const [items, setItems] = useState<TaskItem[]>([]);
  const [assignees, setAssignees] = useState<Assignee[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("active");
  const [taskType, setTaskType] = useState("all");
  const [assigneeId, setAssigneeId] = useState("all");
  const [detail,setDetail]=useState<{task:TaskItem;history:Array<{id:number;action:string;fromStatus:string;toStatus:string;note:string;createdAt:string;actorName:string}>}|null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TaskItem | null>(null);
  const openTask=useCallback(async(id:number)=>{try{setDetail(await api(`/api/tasks/${id}`))}catch(error){toast.error(error instanceof Error?error.message:"Не удалось открыть задачу")}},[]);
  useEffect(()=>{if(taskId)void openTask(taskId)},[openTask,taskId]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (status !== "all" && status !== "active") params.set("status", status);
      if (taskType !== "all") params.set("taskType", taskType);
      if (assigneeId !== "all") params.set("assigneeId", assigneeId);
      if (query.trim()) params.set("query", query.trim());
      const [tasks, options] = await Promise.all([
        api<{ items: TaskItem[] }>(`/api/tasks?${params}`),
        api<{ assignees: Assignee[] }>("/api/tasks/options"),
      ]);
      setItems(status === "active" ? tasks.items.filter((item) => !["completed", "cancelled"].includes(item.status)) : tasks.items);
      setAssignees(options.assignees);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось загрузить задачи");
    } finally {
      setLoading(false);
    }
  }, [assigneeId, query, status, taskType]);

  useEffect(() => {
    const timer = window.setTimeout(load, 250);
    return () => window.clearTimeout(timer);
  }, [load]);

  const counts = useMemo(() => ({
    active: items.filter((item) => !["completed", "cancelled"].includes(item.status)).length,
    overdue: items.filter((item) => !["completed", "cancelled"].includes(item.status) && new Date(item.dueAt) < new Date()).length,
    calls: items.filter((item) => item.taskType === "call").length,
  }), [items]);

  const changeStatus = async (item: TaskItem, nextStatus: TaskItem["status"]) => {
    try {
      await api(`/api/tasks/${item.id}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      toast.success(nextStatus === "completed" ? "Задача выполнена" : nextStatus === "cancelled" ? "Задача удалена и сохранена в истории" : "Статус обновлен");
      if (nextStatus === "cancelled") setDeleteTarget(null);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось изменить статус");
    }
  };

  const startMangoCall = async (item: TaskItem) => {
    try {
      await api("/api/telephony/calls", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientId: item.clientId, taskId: item.id }),
      });
      toast.success("Mango набирает сотрудника, затем клиента");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось начать звонок");
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Задачи</h1>
          <p className="text-sm text-muted-foreground">Задачи и звонки по клиентам, питомцам, приемам и медкартам</p>
        </div>
        <TaskCreateDialog variant="default" onCreated={load} />
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Metric label="Активные" value={counts.active} icon={CheckSquare} />
        <Metric label="Просроченные" value={counts.overdue} icon={Clock3} tone={counts.overdue ? "warning" : "default"} />
        <Metric label="Звонки в выборке" value={counts.calls} icon={Phone} />
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-card p-3">
        <div className="relative min-w-56 flex-1"><Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" /><Input className="pl-9" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Задача, клиент или питомец" /></div>
        <Filter value={status} set={setStatus} items={{ active: "Активные", all: "Все статусы", new: "Новые", in_progress: "В работе", completed: "Выполненные", cancelled: "Отмененные" }} />
        <Filter value={taskType} set={setTaskType} items={{ all: "Все типы", task: "Задачи", call: "Звонки" }} />
        <Select value={assigneeId} onValueChange={(value) => value && setAssigneeId(value)}><SelectTrigger className="w-44"><SelectValue>{assigneeId === "all" ? "Все ответственные" : assignees.find((item) => String(item.id) === assigneeId)?.name}</SelectValue></SelectTrigger><SelectContent><SelectItem value="all">Все ответственные</SelectItem>{assignees.map((item) => <SelectItem key={item.id} value={String(item.id)}>{item.name}</SelectItem>)}</SelectContent></Select>
        <SavedViews
          pageKey="tasks"
          currentFilters={{ status, taskType, assigneeId }}
          currentColumns={[]}
          currentSortField=""
          currentSortDirection="asc"
          onApply={(view) => {
            const f = view.filters as Record<string, string>;
            if (f.status) setStatus(f.status);
            if (f.taskType) setTaskType(f.taskType);
            if (f.assigneeId) setAssigneeId(f.assigneeId);
          }}
        />
      </div>

      <div className="overflow-hidden rounded-lg border bg-card">
        {loading ? <div className="flex h-48 items-center justify-center"><Loader2 className="animate-spin" /></div> : items.length === 0 ? <div className="p-12 text-center text-sm text-muted-foreground">В этой выборке задач нет</div> : <div className="divide-y">{items.map((item) => {
          const overdue = !["completed", "cancelled"].includes(item.status) && new Date(item.dueAt) < new Date();
          return <div key={item.id} className="grid gap-3 p-4 lg:grid-cols-[minmax(260px,1.5fr)_180px_190px_minmax(220px,1fr)] lg:items-center">
            <button className="min-w-0 text-left" onClick={()=>navigate(`/tasks/${item.id}`)}><div className="flex items-center gap-2">{item.taskType === "call" ? <Phone className="size-4" /> : <CheckSquare className="size-4" />}<span className="font-medium hover:underline">{item.title}</span><span className={cn("rounded px-1.5 py-0.5 text-[10px] font-semibold", item.priority === "urgent" ? "bg-red-100 text-red-700" : item.priority === "high" ? "bg-amber-100 text-amber-700" : "bg-muted text-muted-foreground")}>{priorityLabels[item.priority]}</span></div><p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{item.description || "Без описания"}</p></button>
            <div className="text-sm"><div className={cn(overdue && "font-medium text-destructive")}>{formatClinicDateTime(item.dueAt)}</div><div className="text-xs text-muted-foreground">{statusLabels[item.status]}</div></div>
            <div className="text-sm"><div>{item.assigneeName}</div><div className="text-xs text-muted-foreground">Автор: {item.creatorName || "Сотрудник"}</div></div>
            <div className="flex flex-wrap items-center justify-between gap-2"><div className="min-w-0 text-sm"><button className="block truncate hover:underline" onClick={() => item.petId?navigate(`/pets/${item.petId}`):item.clientId&&navigate(`/clients/${item.clientId}`)}>{[item.petName, item.clientName].filter(Boolean).join(" · ") || "Без связи"}</button>{item.medicalRecordId?<button className="block text-xs text-primary hover:underline" onClick={()=>navigate(`/medical-records/${item.medicalRecordId}`)}>Медкарта №{item.medicalRecordId}</button>:item.appointmentId?<button className="block text-xs text-primary hover:underline" onClick={()=>navigate(`/appointments/${item.appointmentId}`)}>Приём №{item.appointmentId}</button>:<span className="block text-xs text-muted-foreground">Общая задача</span>}</div><div className="flex gap-1">{item.taskType === "call" && item.clientId && !["completed", "cancelled"].includes(item.status) && user?.permissions.includes("telephony.call") && <Button size="sm" variant="outline" onClick={() => startMangoCall(item)}><Phone />Позвонить</Button>}{item.status === "new" && user?.permissions.includes("tasks.manage") && <Button size="sm" variant="outline" onClick={() => changeStatus(item, "in_progress")}>В работу</Button>}{!["completed", "cancelled"].includes(item.status) && user?.permissions.includes("tasks.complete") && <Button size="icon-sm" onClick={() => changeStatus(item, "completed")} aria-label="Выполнить"><Check /></Button>}{!["completed", "cancelled"].includes(item.status) && user?.permissions.includes("tasks.manage") && <Button size="icon-sm" variant="ghost" className="text-destructive" onClick={() => setDeleteTarget(item)} aria-label="Удалить задачу"><Trash2 /></Button>}</div></div>
          </div>;
        })}</div>}
      </div>
      <Dialog open={Boolean(detail)} onOpenChange={open=>{if(!open){setDetail(null);if(taskId)navigate("/tasks")}}}><DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">{detail&&<><DialogHeader><DialogTitle>{detail.task.title}</DialogTitle><DialogDescription>{statusLabels[detail.task.status]} · {priorityLabels[detail.task.priority]} приоритет · {formatClinicDateTime(detail.task.dueAt)}</DialogDescription></DialogHeader><p className="whitespace-pre-wrap text-sm">{detail.task.description||"Описание не заполнено"}</p><div className="flex flex-wrap gap-2">{detail.task.petId&&<Button variant="outline" onClick={()=>navigate(`/pets/${detail.task.petId}`)}>Питомец</Button>}{detail.task.clientId&&<Button variant="outline" onClick={()=>navigate(`/clients/${detail.task.clientId}`)}>Владелец</Button>}{detail.task.appointmentId&&<Button variant="outline" onClick={()=>navigate(`/appointments/${detail.task.appointmentId}`)}><ExternalLink/>Приём</Button>}{detail.task.medicalRecordId&&<Button variant="outline" onClick={()=>navigate(`/medical-records/${detail.task.medicalRecordId}`)}><ExternalLink/>Медкарта</Button>}</div><div><h3 className="mb-2 text-sm font-semibold">История задачи</h3><div className="space-y-2">{detail.history.map(item=><div key={item.id} className="rounded-lg border p-3"><div className="flex justify-between gap-3 text-xs text-muted-foreground"><b className="text-foreground">{item.actorName||"Сотрудник"}</b><span>{formatClinicDateTime(item.createdAt)}</span></div><p className="mt-1 text-sm">{item.action==="create"?"Задача создана":item.action==="status"?`Статус изменён: ${statusLabels[item.fromStatus as keyof typeof statusLabels]||"не указан"} → ${statusLabels[item.toStatus as keyof typeof statusLabels]||"не указан"}`:"Задача обновлена"}</p>{item.note&&<p className="mt-1 text-sm text-muted-foreground">{item.note}</p>}</div>)}</div></div></>}</DialogContent></Dialog>
      <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Удалить задачу?</AlertDialogTitle><AlertDialogDescription>Задача перестанет быть активной, но останется в истории со статусом «Отменена».</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Отмена</AlertDialogCancel><AlertDialogAction onClick={() => deleteTarget && changeStatus(deleteTarget, "cancelled")}>Удалить задачу</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
    </div>
  );
}

function Filter({ value, set, items }: { value: string; set: (value: string) => void; items: Record<string, string> }) {
  return <Select value={value} onValueChange={(next) => next && set(next)}><SelectTrigger className="w-40 shrink-0"><SelectValue>{items[value]}</SelectValue></SelectTrigger><SelectContent>{Object.entries(items).map(([key, label]) => <SelectItem key={key} value={key}>{label}</SelectItem>)}</SelectContent></Select>;
}

function Metric({ label, value, icon: Icon, tone = "default" }: { label: string; value: number; icon: typeof CheckSquare; tone?: "default" | "warning" }) {
  return <div className={cn("rounded-lg border bg-card p-4", tone === "warning" && "border-amber-200 bg-amber-50")}><div className="flex items-center justify-between"><div><div className="text-xs text-muted-foreground">{label}</div><div className="mt-1 text-2xl font-semibold">{value}</div></div><Icon className="size-5 text-muted-foreground" /></div></div>;
}
