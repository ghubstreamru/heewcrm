import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Kanban,
  List,
  Loader2,
  MoreHorizontal,
  Pencil,
  Phone,
  RotateCcw,
  Search,
  UserRound,
  X,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/auth-context";
import { clinicTimezone, formatClinicDateTime } from "@/lib/clinic-time";
import { cn } from "@/lib/utils";
import { TaskCreateDialog, type EditableTaskData } from "@/components/tasks/task-create-dialog";
import { TaskSelect } from "@/components/tasks/task-select";
import { SavedViews } from "@/components/ui/saved-views";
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
import { Textarea } from "@/components/ui/textarea";

interface TaskItem extends EditableTaskData {
  status: "new" | "in_progress" | "completed" | "cancelled";
  assigneeName: string;
  appointmentAt: string | null;
  creatorName: string;
  createdAt: string;
}

interface TaskHistoryEntry {
  id: number;
  action: string;
  fromStatus: string;
  toStatus: string;
  note: string;
  createdAt: string;
  actorName: string;
}

interface Assignee {
  id: number;
  name: string;
  role: string;
}

interface TaskSummary {
  active: number;
  inProgress: number;
  overdue: number;
  today: number;
}

interface TasksResponse {
  items: TaskItem[];
  total: number;
  page: number;
  limit: number;
  summary: TaskSummary;
}

const STATUS_META: Record<
  TaskItem["status"],
  { label: string; dot: string; text: string }
> = {
  new: { label: "Новая", dot: "bg-[#98A2B3]", text: "text-[#525866]" },
  in_progress: { label: "В работе", dot: "bg-[#0F766E]", text: "text-[#0F766E]" },
  completed: { label: "Выполнена", dot: "bg-[#111318]", text: "text-[#111318]" },
  cancelled: { label: "Отменена", dot: "bg-[#B42318]", text: "text-[#B42318]" },
};

const PRIORITY_META: Record<
  TaskItem["priority"],
  { label: string; dot: string; text: string }
> = {
  low: { label: "Низкий", dot: "bg-[#98A2B3]", text: "text-[#525866]" },
  normal: { label: "Обычный", dot: "bg-[#525866]", text: "text-[#525866]" },
  high: { label: "Высокий", dot: "bg-[#0F766E]", text: "text-[#0F766E]" },
  urgent: { label: "Срочный", dot: "bg-[#B42318]", text: "text-[#B42318]" },
};

const ruPluralRules = new Intl.PluralRules("ru-RU");
function pluralRu(count: number, one: string, few: string, many: string) {
  const form = ruPluralRules.select(Math.abs(count));
  if (form === "one") return `${count} ${one}`;
  if (form === "few") return `${count} ${few}`;
  return `${count} ${many}`;
}

function cleanStaffName(name: string | null | undefined) {
  return String(name || "")
    .replace(/^Д-р\s+/i, "")
    .replace(/\s*\([^)]+\)\s*$/g, "")
    .trim();
}

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", ...options });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Ошибка запроса");
  return data;
}

function clinicDateKey(value: Date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: clinicTimezone(),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(value);
}

function isOverdueTask(item: TaskItem) {
  if (!item.dueAt || ["completed", "cancelled"].includes(item.status)) return false;
  const dueMs = new Date(item.dueAt).getTime();
  return !Number.isNaN(dueMs) && dueMs < Date.now();
}

export function TasksPage({
  navigate,
  taskId,
}: {
  navigate: (path: string) => void;
  taskId?: number | null;
}) {
  const { user } = useAuth();
  const canManage = Boolean(user?.permissions.includes("tasks.manage"));
  const canComplete = Boolean(user?.permissions.includes("tasks.complete"));
  const canCall = Boolean(user?.permissions.includes("telephony.call"));
  const canSeeClinicScope = canManage || user?.role === "clinic_owner";

  const [viewMode, setViewMode] = useState<"list" | "board">("list");
  const [items, setItems] = useState<TaskItem[]>([]);
  const [assignees, setAssignees] = useState<Assignee[]>([]);
  const [summary, setSummary] = useState<TaskSummary>({
    active: 0,
    inProgress: 0,
    overdue: 0,
    today: 0,
  });
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("active");
  const [taskType, setTaskType] = useState("all");
  const [priority, setPriority] = useState("all");
  const [due, setDue] = useState("all");
  const [scope, setScope] = useState(canSeeClinicScope ? "all" : "mine");
  const [assigneeId, setAssigneeId] = useState("all");

  const [detail, setDetail] = useState<{
    task: TaskItem;
    history: TaskHistoryEntry[];
  } | null>(null);
  const [editingTask, setEditingTask] = useState<EditableTaskData | null>(null);
  const [cancelTarget, setCancelTarget] = useState<TaskItem | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [draggingId, setDraggingId] = useState<number | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<string | null>(null);

  const openTask = useCallback(async (id: number) => {
    try {
      setDetail(await api(`/api/tasks/${id}`));
    } catch (requestError) {
      toast.error(
        requestError instanceof Error ? requestError.message : "Не удалось открыть задачу",
      );
    }
  }, []);

  useEffect(() => {
    if (taskId) void openTask(taskId);
  }, [openTask, taskId]);

  const effectiveStatus = viewMode === "board" ? "all" : status;

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({
        status: effectiveStatus,
        scope,
        due,
        page: String(page),
        limit: viewMode === "board" ? "100" : "50",
      });
      if (taskType !== "all") params.set("taskType", taskType);
      if (priority !== "all") params.set("priority", priority);
      if (canSeeClinicScope && assigneeId !== "all") params.set("assigneeId", assigneeId);
      if (query.trim()) params.set("query", query.trim());

      const [tasks, options] = await Promise.all([
        api<TasksResponse>(`/api/tasks?${params}`),
        api<{ assignees: Assignee[] }>("/api/tasks/options"),
      ]);
      setItems(tasks.items);
      setSummary({
        active: tasks.summary.active || 0,
        inProgress: tasks.summary.inProgress || 0,
        overdue: tasks.summary.overdue || 0,
        today: tasks.summary.today || 0,
      });
      setTotal(tasks.total);
      setAssignees(options.assignees);
    } catch (requestError) {
      setError(
        requestError instanceof Error ? requestError.message : "Не удалось загрузить задачи",
      );
    } finally {
      setLoading(false);
    }
  }, [assigneeId, canSeeClinicScope, due, effectiveStatus, page, priority, query, scope, taskType, viewMode]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 200);
    return () => window.clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    setPage(1);
  }, [assigneeId, due, priority, query, scope, status, taskType, viewMode]);

  const refreshAll = useCallback(async () => {
    await load();
    if (detail?.task.id) {
      await openTask(detail.task.id);
    }
  }, [detail?.task.id, load, openTask]);

  const groups = useMemo(() => {
    const now = new Date();
    const today = clinicDateKey(now);
    const result: Array<{
      id: "overdue" | "today" | "upcoming" | "closed";
      label: string;
      items: TaskItem[];
    }> = [
      { id: "overdue", label: "Просрочено", items: [] },
      { id: "today", label: "Сегодня", items: [] },
      { id: "upcoming", label: "Дальше", items: [] },
      { id: "closed", label: "Завершённые", items: [] },
    ];
    for (const item of items) {
      const dueMs = item.dueAt ? new Date(item.dueAt).getTime() : Number.NaN;
      if (["completed", "cancelled"].includes(item.status)) result[3].items.push(item);
      else if (!Number.isNaN(dueMs) && dueMs < now.getTime()) result[0].items.push(item);
      else if (!Number.isNaN(dueMs) && clinicDateKey(new Date(dueMs)) === today) result[1].items.push(item);
      else result[2].items.push(item);
    }
    return result.filter((group) => group.items.length > 0);
  }, [items]);

  const boardColumns = useMemo(() => {
    return [
      {
        id: "new" as const,
        label: "Новые",
        dot: "bg-[#98A2B3]",
        items: items.filter((item) => item.status === "new"),
      },
      {
        id: "in_progress" as const,
        label: "В работе",
        dot: "bg-[#0F766E]",
        items: items.filter((item) => item.status === "in_progress"),
      },
      {
        id: "completed" as const,
        label: "Выполнено",
        dot: "bg-[#111318]",
        items: items.filter((item) => item.status === "completed"),
      },
    ];
  }, [items]);

  const hasActiveFilters =
    status !== "active" ||
    taskType !== "all" ||
    priority !== "all" ||
    due !== "all" ||
    (canSeeClinicScope && assigneeId !== "all") ||
    Boolean(query.trim());

  const resetFilters = () => {
    setQuery("");
    setStatus("active");
    setTaskType("all");
    setPriority("all");
    setDue("all");
    setAssigneeId("all");
  };

  const changeStatus = async (
    item: TaskItem,
    nextStatus: TaskItem["status"],
    note = "",
  ) => {
    if (item.status === nextStatus) return;
    try {
      await api(`/api/tasks/${item.id}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus, note }),
      });
      const successMessage =
        nextStatus === "completed"
          ? "Задача выполнена"
          : nextStatus === "cancelled"
            ? "Задача отменена"
            : nextStatus === "in_progress"
              ? "Задача взята в работу"
              : "Задача возвращена в новые";
      toast.success(successMessage);
      setCancelTarget(null);
      setCancelReason("");
      await refreshAll();
    } catch (requestError) {
      toast.error(
        requestError instanceof Error ? requestError.message : "Не удалось изменить статус",
      );
    }
  };

  const quickUpdateTask = async (
    item: TaskItem,
    patch: Partial<Pick<TaskItem, "assigneeId" | "priority">>,
  ) => {
    try {
      await api(`/api/tasks/${item.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      toast.success("Задача обновлена");
      await refreshAll();
    } catch (requestError) {
      toast.error(
        requestError instanceof Error ? requestError.message : "Не удалось обновить задачу",
      );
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
      await refreshAll();
    } catch (requestError) {
      toast.error(
        requestError instanceof Error ? requestError.message : "Не удалось начать звонок",
      );
    }
  };

  const handleDropOnColumn = async (targetStatus: "new" | "in_progress" | "completed") => {
    setDragOverColumn(null);
    if (!draggingId) return;
    const item = items.find((task) => task.id === draggingId);
    setDraggingId(null);
    if (!item || item.status === targetStatus) return;
    if (["completed", "cancelled"].includes(item.status)) {
      toast.error("Завершённую задачу нельзя переместить обратно");
      return;
    }
    if (targetStatus === "completed" && !canComplete) {
      toast.error("Нет прав на завершение задач");
      return;
    }
    if (targetStatus !== "completed" && !canManage) {
      toast.error("Нет прав на изменение статуса задачи");
      return;
    }
    await changeStatus(item, targetStatus);
  };

  return (
    <div className="w-full max-w-none space-y-4">
      {/* Row 1: Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1
            className="text-[21px] font-semibold tracking-[-0.02em] text-[#111318]"
            style={{ fontFamily: "var(--font-heading)" }}
          >
            Задачи
          </h1>
          <div
            className="inline-flex items-center rounded-lg bg-[#ECEEF2] p-0.5"
            role="tablist"
            aria-label="Режим отображения задач"
          >
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "list"}
              onClick={() => setViewMode("list")}
              className={cn(
                "inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium transition-colors",
                viewMode === "list"
                  ? "bg-white text-[#111318]"
                  : "text-[#525866] hover:text-[#111318]",
              )}
            >
              <List className="size-3.5" />
              Список
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "board"}
              onClick={() => setViewMode("board")}
              className={cn(
                "inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium transition-colors",
                viewMode === "board"
                  ? "bg-white text-[#111318]"
                  : "text-[#525866] hover:text-[#111318]",
              )}
            >
              <Kanban className="size-3.5" />
              Доска
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SavedViews
            pageKey="tasks"
            currentFilters={{ status, taskType, priority, assigneeId, scope, due }}
            currentColumns={[]}
            currentSortField=""
            currentSortDirection="asc"
            onApply={(view) => {
              const filters = view.filters as Record<string, string>;
              if (filters.status) setStatus(filters.status);
              if (filters.taskType) setTaskType(filters.taskType);
              if (filters.priority) setPriority(filters.priority);
              if (filters.assigneeId) setAssigneeId(filters.assigneeId);
              if (filters.scope && (canSeeClinicScope || filters.scope !== "all")) {
                setScope(filters.scope);
              }
              if (filters.due) setDue(filters.due);
            }}
          />
          <TaskCreateDialog label="Новая задача" variant="default" onCreated={refreshAll} />
        </div>
      </div>

      {/* Full-width KPI Ribbon (ExecutiveDashboardView style) */}
      <div className="grid grid-cols-2 divide-y divide-[#EEF0F3] overflow-hidden rounded-xl border border-[#E4E7EC] bg-white lg:grid-cols-4 lg:divide-x lg:divide-y-0">
        <KpiCell
          label={scope === "mine" ? "Мои активные" : "Активные"}
          value={summary.active}
          active={due === "all" && status === "active"}
          onClick={() => {
            setDue("all");
            setStatus("active");
          }}
        />
        <KpiCell
          label="Просрочено"
          value={summary.overdue}
          danger={summary.overdue > 0}
          active={due === "overdue"}
          onClick={() => {
            setStatus("active");
            setDue(due === "overdue" ? "all" : "overdue");
          }}
        />
        <KpiCell
          label="На сегодня"
          value={summary.today}
          accent={summary.today > 0}
          active={due === "today"}
          onClick={() => {
            setStatus("active");
            setDue(due === "today" ? "all" : "today");
          }}
        />
        <KpiCell
          label="В работе"
          value={summary.inProgress}
          active={status === "in_progress" && due === "all"}
          onClick={() => {
            setDue("all");
            setStatus(status === "in_progress" ? "active" : "in_progress");
          }}
        />
      </div>

      {/* Row 2: Compact Filter Bar */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#E4E7EC] bg-white px-3 py-2.5">
        <div className="inline-flex max-w-full overflow-x-auto rounded-lg bg-[#ECEEF2] p-0.5">
          <ScopeTab active={scope === "mine"} onClick={() => setScope("mine")}>
            Мои
          </ScopeTab>
          <ScopeTab active={scope === "created"} onClick={() => setScope("created")}>
            Созданные мной
          </ScopeTab>
          {canSeeClinicScope ? (
            <ScopeTab active={scope === "all"} onClick={() => setScope("all")}>
              Вся клиника
            </ScopeTab>
          ) : null}
        </div>

        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-[#868C98]" />
          <input
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Поиск по названию, клиенту или питомцу"
            className="h-8 w-full rounded-lg border border-[#E4E7EC] bg-[#FAFBFB] pl-8 pr-7 text-[13px] text-[#111318] placeholder:text-[#868C98] focus:border-[#111318] focus:bg-white focus:outline-none"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Очистить поиск"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-[#868C98] hover:text-[#111318]"
            >
              <X className="size-3.5" />
            </button>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {viewMode === "list" ? (
            <CompactSelect
              ariaLabel="Фильтр по статусу"
              value={status}
              onChange={setStatus}
              options={[
                { value: "active", label: "Активные" },
                { value: "all", label: "Все статусы" },
                { value: "new", label: "Новые" },
                { value: "in_progress", label: "В работе" },
                { value: "completed", label: "Выполненные" },
                { value: "cancelled", label: "Отменённые" },
              ]}
            />
          ) : null}

          <CompactSelect
            ariaLabel="Фильтр по типу"
            value={taskType}
            onChange={setTaskType}
            options={[
              { value: "all", label: "Все типы" },
              { value: "task", label: "Задачи" },
              { value: "call", label: "Звонки" },
            ]}
          />

          <CompactSelect
            ariaLabel="Фильтр по приоритету"
            value={priority}
            onChange={setPriority}
            options={[
              { value: "all", label: "Все приоритеты" },
              { value: "urgent", label: "Срочный" },
              { value: "high", label: "Высокий" },
              { value: "normal", label: "Обычный" },
              { value: "low", label: "Низкий" },
            ]}
          />

          {canSeeClinicScope && scope === "all" ? (
            <CompactSelect
              ariaLabel="Фильтр по ответственному"
              value={assigneeId}
              onChange={setAssigneeId}
              options={[
                { value: "all", label: "Все сотрудники" },
                ...assignees.map((item) => ({
                  value: String(item.id),
                  label: cleanStaffName(item.name),
                })),
              ]}
            />
          ) : null}

          {hasActiveFilters ? (
            <button
              type="button"
              onClick={resetFilters}
              className="h-8 rounded-lg px-2.5 text-xs font-medium text-[#525866] transition-colors hover:bg-[#F2F4F7] hover:text-[#111318]"
            >
              Сбросить
            </button>
          ) : null}
        </div>
      </div>

      {/* Main Content Area */}
      {loading ? (
        <div className="flex h-60 items-center justify-center rounded-xl border border-[#E4E7EC] bg-white">
          <Loader2 className="size-5 animate-spin text-[#868C98]" />
        </div>
      ) : error ? (
        <div className="flex h-60 flex-col items-center justify-center gap-3 rounded-xl border border-[#E4E7EC] bg-white px-4 text-center">
          <AlertCircle className="size-5 text-[#B42318]" />
          <div>
            <p className="text-sm font-medium text-[#111318]">Не удалось загрузить задачи</p>
            <p className="mt-0.5 text-xs text-[#525866]">{error}</p>
          </div>
          <button
            type="button"
            onClick={() => void load()}
            className="h-8 rounded-lg border border-[#E4E7EC] bg-white px-3 text-xs font-medium text-[#111318] hover:bg-[#F9FAFB]"
          >
            Повторить
          </button>
        </div>
      ) : viewMode === "board" ? (
        /* Board View */
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {boardColumns.map((column) => (
            <div
              key={column.id}
              onDragOver={(event) => {
                event.preventDefault();
                if (dragOverColumn !== column.id) setDragOverColumn(column.id);
              }}
              onDragLeave={() => {
                if (dragOverColumn === column.id) setDragOverColumn(null);
              }}
              onDrop={(event) => {
                event.preventDefault();
                void handleDropOnColumn(column.id);
              }}
              className={cn(
                "flex min-h-[420px] flex-col rounded-xl border bg-[#FAFBFB] transition-colors",
                dragOverColumn === column.id
                  ? "border-[#0F766E] bg-[#E6F4F2]/30"
                  : "border-[#E4E7EC]",
              )}
            >
              <div className="flex items-center justify-between border-b border-[#EEF0F3] px-3.5 py-2.5">
                <div className="flex items-center gap-2">
                  <span className={cn("size-1.5 rounded-full", column.dot)} />
                  <h2 className="text-[13px] font-semibold text-[#111318]">{column.label}</h2>
                </div>
                <span className="rounded-md bg-white px-1.5 py-0.5 text-xs font-medium tabular-nums text-[#525866] ring-1 ring-[#E4E7EC]">
                  {column.items.length}
                </span>
              </div>

              <div className="flex flex-1 flex-col gap-2 p-2.5">
                {column.items.length === 0 ? (
                  <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-[#E4E7EC] px-4 py-10 text-center text-xs text-[#868C98]">
                    Нет задач в колонке
                  </div>
                ) : (
                  column.items.map((item) => (
                    <BoardCard
                      key={item.id}
                      item={item}
                      selected={detail?.task.id === item.id}
                      onOpen={() => void openTask(item.id)}
                      onDragStart={() => setDraggingId(item.id)}
                      onDragEnd={() => {
                        setDraggingId(null);
                        setDragOverColumn(null);
                      }}
                      onAdvance={
                        item.status === "new" && canManage
                          ? () => void changeStatus(item, "in_progress")
                          : item.status === "in_progress" && canComplete
                            ? () => void changeStatus(item, "completed")
                            : undefined
                      }
                      advanceLabel={item.status === "new" ? "В работу" : "Выполнить"}
                    />
                  ))
                )}
              </div>
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        /* Empty List State */
        <div className="flex h-64 flex-col items-center justify-center gap-3 rounded-xl border border-[#E4E7EC] bg-white px-6 text-center">
          <div className="grid size-10 place-items-center rounded-full bg-[#F6F7F8] text-[#525866]">
            <CheckSquare className="size-5" />
          </div>
          <div>
            <p className="text-sm font-medium text-[#111318]">
              {hasActiveFilters
                ? "По выбранным фильтрам задач нет"
                : "В этой очереди всё выполнено"}
            </p>
            <p className="mt-1 max-w-md text-xs text-[#525866]">
              Создайте задачу вручную с привязкой к клиенту, питомцу или приёму — либо сбросьте
              фильтры, чтобы увидеть завершённые.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={resetFilters}
                className="h-[34px] rounded-lg border border-[#E4E7EC] bg-white px-3 text-[13px] font-medium text-[#111318] hover:bg-[#F9FAFB]"
              >
                Сбросить фильтры
              </button>
            ) : null}
            <TaskCreateDialog label="Создать задачу" variant="default" onCreated={refreshAll} />
          </div>
        </div>
      ) : (
        /* List View */
        <div className="overflow-hidden rounded-xl border border-[#E4E7EC] bg-white">
          {/* Column headers (desktop) */}
          <div className="hidden border-b border-[#EEF0F3] bg-[#FAFBFB] px-4 py-2 text-[11px] font-medium uppercase tracking-[0.04em] text-[#868C98] lg:grid lg:grid-cols-[minmax(280px,1fr)_210px_190px_148px] lg:gap-4">
            <span>Задача</span>
            <span>Клиент и контекст</span>
            <span>Срок и ответственный</span>
            <span className="text-right">Действия</span>
          </div>

          {groups.map((group, groupIndex) => (
            <section key={group.id}>
              <div
                className={cn(
                  "flex items-center justify-between border-b border-[#EEF0F3] px-4 py-2",
                  groupIndex > 0 && "border-t border-[#E4E7EC]",
                  group.id === "overdue" ? "bg-[#FEF3F2]/70" : "bg-[#FAFBFB]",
                )}
              >
                <div className="flex items-center gap-2">
                  <span
                    className={cn(
                      "size-1.5 rounded-full",
                      group.id === "overdue"
                        ? "bg-[#B42318]"
                        : group.id === "today"
                          ? "bg-[#0F766E]"
                          : "bg-[#98A2B3]",
                    )}
                  />
                  <h2
                    className={cn(
                      "text-xs font-semibold",
                      group.id === "overdue" ? "text-[#B42318]" : "text-[#111318]",
                    )}
                  >
                    {group.label}
                  </h2>
                </div>
                <span className="text-xs font-medium tabular-nums text-[#868C98]">
                  {pluralRu(group.items.length, "задача", "задачи", "задач")}
                </span>
              </div>

              <div className="divide-y divide-[#EEF0F3]">
                {group.items.map((item) => (
                  <TaskRow
                    key={item.id}
                    item={item}
                    selected={detail?.task.id === item.id}
                    navigate={navigate}
                    openTask={openTask}
                    onEdit={() => setEditingTask(item)}
                    changeStatus={changeStatus}
                    startMangoCall={startMangoCall}
                    cancel={() => setCancelTarget(item)}
                    canCall={canCall}
                    canManage={canManage}
                    canComplete={canComplete}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Pagination */}
      {viewMode === "list" && total > 50 ? (
        <div className="flex items-center justify-between pt-1">
          <p className="text-xs tabular-nums text-[#525866]">
            Показано {Math.min((page - 1) * 50 + 1, total)}–{Math.min(page * 50, total)} из {total}
          </p>
          <div className="flex gap-1.5">
            <button
              type="button"
              disabled={page === 1}
              onClick={() => setPage((value) => value - 1)}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#E4E7EC] bg-white px-2.5 text-xs font-medium text-[#111318] hover:bg-[#F9FAFB] disabled:opacity-40"
            >
              <ChevronLeft className="size-3.5" />
              Назад
            </button>
            <button
              type="button"
              disabled={page * 50 >= total}
              onClick={() => setPage((value) => value + 1)}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#E4E7EC] bg-white px-2.5 text-xs font-medium text-[#111318] hover:bg-[#F9FAFB] disabled:opacity-40"
            >
              Дальше
              <ChevronRight className="size-3.5" />
            </button>
          </div>
        </div>
      ) : null}

      {/* Detail Slide-Over Drawer */}
      {detail ? (
        <TaskDetailDrawer
          detail={detail}
          assignees={assignees}
          canManage={canManage}
          canComplete={canComplete}
          canCall={canCall}
          navigate={navigate}
          onClose={() => {
            setDetail(null);
            if (taskId) navigate("/tasks");
          }}
          onChangeStatus={changeStatus}
          onQuickUpdate={quickUpdateTask}
          onStartCall={startMangoCall}
          onEdit={() => setEditingTask(detail.task)}
          onCancel={() => setCancelTarget(detail.task)}
        />
      ) : null}

      {/* Edit Slide-Over Drawer */}
      <TaskCreateDialog
        hideTrigger
        open={Boolean(editingTask)}
        onOpenChange={(next) => {
          if (!next) setEditingTask(null);
        }}
        initialTask={editingTask}
        onCreated={refreshAll}
      />

      {/* Cancel Reason Dialog */}
      <AlertDialog
        open={Boolean(cancelTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setCancelTarget(null);
            setCancelReason("");
          }
        }}
      >
        <AlertDialogContent className="border-[#E4E7EC] bg-white">
          <AlertDialogHeader>
            <AlertDialogTitle
              className="text-[17px] font-semibold text-[#111318]"
              style={{ fontFamily: "var(--font-heading)" }}
            >
              Отменить задачу?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-[13px] text-[#525866]">
              Задача исчезнет из активной очереди, но останется в истории. Укажите причину, чтобы
              коллеги понимали контекст.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Textarea
            aria-label="Причина отмены"
            value={cancelReason}
            onChange={(event) => setCancelReason(event.target.value)}
            placeholder="Например: клиент сам перезвонил и перенёс визит"
            className="border-[#E4E7EC] text-sm focus-visible:ring-[#111318]"
          />
          <AlertDialogFooter>
            <AlertDialogCancel className="border-[#E4E7EC] bg-white text-[#111318] hover:bg-[#F9FAFB]">
              Не отменять
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={!cancelReason.trim()}
              onClick={() =>
                cancelTarget && void changeStatus(cancelTarget, "cancelled", cancelReason)
              }
              className="bg-[#B42318] text-white hover:bg-[#912018]"
            >
              Отменить задачу
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function KpiCell({
  label,
  value,
  danger,
  accent,
  active,
  onClick,
}: {
  label: string;
  value: number;
  danger?: boolean;
  accent?: boolean;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex flex-col items-start px-5 py-3.5 text-left transition-colors hover:bg-[#FAFBFB]",
        active && (danger ? "bg-[#FEF3F2]/70" : "bg-[#E6F4F2]/50"),
      )}
    >
      <span className="text-xs font-medium text-[#525866]">{label}</span>
      <span
        className={cn(
          "mt-1 text-[22px] font-semibold leading-tight tracking-[-0.02em] tabular-nums",
          danger ? "text-[#B42318]" : accent ? "text-[#0F766E]" : "text-[#111318]",
        )}
        style={{ fontFamily: "var(--font-heading)" }}
      >
        {value}
      </span>
    </button>
  );
}

function ScopeTab({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "h-7 whitespace-nowrap rounded-md px-2.5 text-[13px] font-medium transition-colors",
        active ? "bg-white text-[#111318]" : "text-[#525866] hover:text-[#111318]",
      )}
    >
      {children}
    </button>
  );
}

function CompactSelect({
  ariaLabel,
  value,
  onChange,
  options,
}: {
  ariaLabel: string;
  value: string;
  onChange: (next: string) => void;
  options: Array<{ value: string; label: string }>;
}) {
  return (
    <TaskSelect
      ariaLabel={ariaLabel}
      value={value}
      onChange={onChange}
      options={options}
      size="sm"
      className="min-w-[132px]"
    />
  );
}

function TaskRow({
  item,
  selected,
  navigate,
  openTask,
  onEdit,
  changeStatus,
  startMangoCall,
  cancel,
  canCall,
  canManage,
  canComplete,
}: {
  item: TaskItem;
  selected: boolean;
  navigate: (path: string) => void;
  openTask: (id: number) => void;
  onEdit: () => void;
  changeStatus: (item: TaskItem, status: TaskItem["status"], note?: string) => Promise<void>;
  startMangoCall: (item: TaskItem) => Promise<void>;
  cancel: () => void;
  canCall: boolean;
  canManage: boolean;
  canComplete: boolean;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const terminal = ["completed", "cancelled"].includes(item.status);
  const overdue = isOverdueTask(item);
  const context = [item.petName, item.clientName].filter(Boolean).join(" · ");
  const source = item.medicalRecordId
    ? `Медкарта №${item.medicalRecordId}`
    : item.appointmentId
      ? `Приём №${item.appointmentId}`
      : context
        ? "Карточка клиента"
        : "Общая задача";

  useEffect(() => {
    if (!menuOpen) return;
    const onOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, [menuOpen]);

  return (
    <div
      className={cn(
        "group grid gap-3 px-4 py-3 transition-colors hover:bg-[#FAFBFB] lg:grid-cols-[minmax(280px,1fr)_210px_190px_148px] lg:items-center lg:gap-4",
        selected && "bg-[#E6F4F2]/40",
      )}
    >
      {/* Col 1: Complete button + Title + Description */}
      <div className="flex min-w-0 items-start gap-3">
        {!terminal && canComplete ? (
          <button
            type="button"
            onClick={() => void changeStatus(item, "completed")}
            aria-label="Отметить выполненной"
            title="Отметить выполненной"
            className={cn(
              "group/check mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border transition-colors",
              item.status === "in_progress"
                ? "border-[#0F766E] bg-white hover:bg-[#0F766E]"
                : "border-[#CFD5DF] bg-white hover:border-[#0F766E] hover:bg-[#0F766E]",
            )}
          >
            {item.status === "in_progress" ? (
              <>
                <span className="size-2 rounded-full bg-[#0F766E] group-hover/check:hidden" />
                <Check className="hidden size-3 text-white group-hover/check:block" />
              </>
            ) : (
              <Check className="size-3 text-transparent group-hover/check:text-white" />
            )}
          </button>
        ) : (
          <span
            className={cn(
              "mt-0.5 grid size-5 shrink-0 place-items-center rounded-full",
              item.status === "completed"
                ? "bg-[#111318] text-white"
                : "bg-[#F2F4F7] text-[#868C98]",
            )}
          >
            {item.status === "completed" ? (
              <Check className="size-3" />
            ) : item.status === "cancelled" ? (
              <X className="size-3" />
            ) : item.taskType === "call" ? (
              <Phone className="size-3" />
            ) : (
              <CheckSquare className="size-3" />
            )}
          </span>
        )}

        <button
          type="button"
          onClick={() => openTask(item.id)}
          className="min-w-0 flex-1 text-left"
        >
          <div className="flex min-w-0 items-center gap-2">
            <span
              className={cn("size-1.5 shrink-0 rounded-full", PRIORITY_META[item.priority].dot)}
              title={`Приоритет: ${PRIORITY_META[item.priority].label}`}
            />
            <span
              className={cn(
                "truncate text-[13.5px] font-medium text-[#111318] group-hover:text-[#0F766E]",
                terminal && "text-[#868C98] line-through",
              )}
            >
              {item.title}
            </span>
            {item.taskType === "call" ? (
              <span className="inline-flex shrink-0 items-center gap-1 rounded bg-[#E6F4F2] px-1.5 py-0.5 text-[11px] font-medium text-[#0F766E]">
                <Phone className="size-2.5" />
                Звонок
              </span>
            ) : null}
          </div>
          {item.description ? (
            <p className="mt-0.5 line-clamp-1 text-xs text-[#525866]">{item.description}</p>
          ) : null}
        </button>
      </div>

      {/* Col 2: Context */}
      <div className="min-w-0 text-[13px]">
        {context ? (
          <button
            type="button"
            onClick={() =>
              item.petId
                ? navigate(`/pets/${item.petId}`)
                : item.clientId
                  ? navigate(`/clients/${item.clientId}`)
                  : openTask(item.id)
            }
            className="block max-w-full truncate text-left font-medium text-[#111318] hover:text-[#0F766E] hover:underline"
          >
            {context}
          </button>
        ) : (
          <span className="block truncate text-[#868C98]">Без привязки</span>
        )}
        <span className="block truncate text-xs text-[#868C98]">{source}</span>
      </div>

      {/* Col 3: Due date + Assignee */}
      <div className="min-w-0 text-[13px]">
        <div
          className={cn(
            "font-medium tabular-nums",
            overdue ? "text-[#B42318]" : "text-[#111318]",
          )}
        >
          {formatClinicDateTime(item.dueAt)}
        </div>
        <div className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-[#525866]">
          <UserRound className="size-3 shrink-0 text-[#868C98]" />
          <span className="truncate">{cleanStaffName(item.assigneeName)}</span>
        </div>
      </div>

      {/* Col 4: 1 Primary Action + More Menu */}
      <div className="flex items-center gap-1.5 lg:justify-end">
        {item.taskType === "call" && item.clientId && !terminal && canCall ? (
          <button
            type="button"
            onClick={() => void startMangoCall(item)}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-[#E4E7EC] bg-white px-2.5 text-xs font-medium text-[#111318] transition-colors hover:border-[#0F766E] hover:text-[#0F766E]"
          >
            <Phone className="size-3" />
            Позвонить
          </button>
        ) : item.status === "new" && canManage ? (
          <button
            type="button"
            onClick={() => void changeStatus(item, "in_progress")}
            className="inline-flex h-7 items-center rounded-md border border-[#E4E7EC] bg-white px-2.5 text-xs font-medium text-[#111318] transition-colors hover:bg-[#F2F4F7]"
          >
            В работу
          </button>
        ) : (
          <span className={cn("inline-flex items-center gap-1.5 text-xs", STATUS_META[item.status].text)}>
            <span className={cn("size-1.5 rounded-full", STATUS_META[item.status].dot)} />
            {STATUS_META[item.status].label}
          </span>
        )}

        <div ref={menuRef} className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-label="Дополнительные действия"
            className="grid size-7 place-items-center rounded-md text-[#868C98] transition-colors hover:bg-[#F2F4F7] hover:text-[#111318]"
          >
            <MoreHorizontal className="size-4" />
          </button>
          {menuOpen ? (
            <div className="absolute right-0 top-[calc(100%+4px)] z-20 w-44 rounded-lg border border-[#E4E7EC] bg-white py-1 shadow-md">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  openTask(item.id);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-[#111318] hover:bg-[#F6F7F8]"
              >
                <ExternalLink className="size-3.5 text-[#525866]" />
                Открыть карточку
              </button>
              {canManage ? (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onEdit();
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-[#111318] hover:bg-[#F6F7F8]"
                >
                  <Pencil className="size-3.5 text-[#525866]" />
                  Редактировать
                </button>
              ) : null}
              {item.status === "in_progress" && canManage ? (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    void changeStatus(item, "new");
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-[#111318] hover:bg-[#F6F7F8]"
                >
                  <RotateCcw className="size-3.5 text-[#525866]" />
                  Вернуть в новые
                </button>
              ) : null}
              {!terminal && canManage ? (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    cancel();
                  }}
                  className="flex w-full items-center gap-2 border-t border-[#EEF0F3] px-3 py-1.5 text-left text-xs text-[#B42318] hover:bg-[#FEF3F2]"
                >
                  <XCircle className="size-3.5" />
                  Отменить задачу
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function BoardCard({
  item,
  selected,
  onOpen,
  onDragStart,
  onDragEnd,
  onAdvance,
  advanceLabel,
}: {
  item: TaskItem;
  selected: boolean;
  onOpen: () => void;
  onDragStart: () => void;
  onDragEnd: () => void;
  onAdvance?: () => void;
  advanceLabel: string;
}) {
  const overdue = isOverdueTask(item);
  const context = [item.petName, item.clientName].filter(Boolean).join(" · ");

  return (
    <div
      draggable
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      className={cn(
        "group cursor-grab rounded-lg border bg-white p-3 transition-colors active:cursor-grabbing",
        selected
          ? "border-[#0F766E]"
          : "border-[#E4E7EC] hover:border-[#CFD5DF]",
      )}
    >
      <button type="button" onClick={onOpen} className="block w-full text-left">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <span
              className={cn("size-1.5 shrink-0 rounded-full", PRIORITY_META[item.priority].dot)}
            />
            <span className="truncate text-[13px] font-medium text-[#111318] group-hover:text-[#0F766E]">
              {item.title}
            </span>
          </div>
          {item.taskType === "call" ? (
            <Phone className="size-3.5 shrink-0 text-[#0F766E]" />
          ) : null}
        </div>

        {context ? (
          <p className="mt-1.5 truncate text-xs text-[#525866]">{context}</p>
        ) : item.description ? (
          <p className="mt-1.5 line-clamp-2 text-xs text-[#868C98]">{item.description}</p>
        ) : null}
      </button>

      <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#EEF0F3] pt-2.5">
        <div className="min-w-0">
          <div
            className={cn(
              "text-xs font-medium tabular-nums",
              overdue ? "text-[#B42318]" : "text-[#525866]",
            )}
          >
            {formatClinicDateTime(item.dueAt)}
          </div>
          <div className="mt-0.5 truncate text-[11px] text-[#868C98]">
            {cleanStaffName(item.assigneeName)}
          </div>
        </div>

        {onAdvance ? (
          <button
            type="button"
            onClick={onAdvance}
            className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-[#E4E7EC] bg-[#FAFBFB] px-2 text-[11px] font-medium text-[#111318] transition-colors hover:border-[#111318] hover:bg-white"
          >
            {advanceLabel}
            <ArrowRight className="size-3" />
          </button>
        ) : null}
      </div>
    </div>
  );
}

function TaskDetailDrawer({
  detail,
  assignees,
  canManage,
  canComplete,
  canCall,
  navigate,
  onClose,
  onChangeStatus,
  onQuickUpdate,
  onStartCall,
  onEdit,
  onCancel,
}: {
  detail: { task: TaskItem; history: TaskHistoryEntry[] };
  assignees: Assignee[];
  canManage: boolean;
  canComplete: boolean;
  canCall: boolean;
  navigate: (path: string) => void;
  onClose: () => void;
  onChangeStatus: (item: TaskItem, next: TaskItem["status"], note?: string) => Promise<void>;
  onQuickUpdate: (
    item: TaskItem,
    patch: Partial<Pick<TaskItem, "assigneeId" | "priority">>,
  ) => Promise<void>;
  onStartCall: (item: TaskItem) => Promise<void>;
  onEdit: () => void;
  onCancel: () => void;
}) {
  const item = detail.task;
  const terminal = ["completed", "cancelled"].includes(item.status);
  const overdue = isOverdueTask(item);

  useEffect(() => {
    window.dispatchEvent(new CustomEvent("heew:close-copilot"));
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        const activeTag = document.activeElement?.tagName;
        if (activeTag === "SELECT") return;
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const hasContextLinks = Boolean(
    item.petId || item.clientId || item.appointmentId || item.medicalRecordId,
  );

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#111318]/30"
      role="dialog"
      aria-modal="true"
      aria-label="Карточка задачи"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="flex h-dvh max-h-dvh w-full max-w-[460px] flex-col border-l border-[#E4E7EC] bg-white">
        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[#EEF0F3] px-6 py-4">
          <div className="min-w-0">
            <div className="mb-1.5 flex flex-wrap items-center gap-2.5 text-xs">
              <span className={cn("inline-flex items-center gap-1.5 font-medium", STATUS_META[item.status].text)}>
                <span className={cn("size-1.5 rounded-full", STATUS_META[item.status].dot)} />
                {STATUS_META[item.status].label}
              </span>
              <span className="text-[#E4E7EC]">|</span>
              <span className={cn("inline-flex items-center gap-1.5", PRIORITY_META[item.priority].text)}>
                <span className={cn("size-1.5 rounded-full", PRIORITY_META[item.priority].dot)} />
                {PRIORITY_META[item.priority].label} приоритет
              </span>
              {item.taskType === "call" ? (
                <>
                  <span className="text-[#E4E7EC]">|</span>
                  <span className="inline-flex items-center gap-1 font-medium text-[#0F766E]">
                    <Phone className="size-3" />
                    Звонок
                  </span>
                </>
              ) : null}
            </div>
            <h2
              className="text-[17px] font-semibold leading-snug tracking-[-0.02em] text-[#111318]"
              style={{ fontFamily: "var(--font-heading)" }}
            >
              {item.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть карточку"
            className="grid size-8 shrink-0 place-items-center rounded-lg text-[#525866] transition-colors hover:bg-[#F2F4F7] hover:text-[#111318]"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {/* Structured Metadata */}
          <div className="divide-y divide-[#EEF0F3] rounded-lg border border-[#E4E7EC] bg-[#FAFBFB]">
            <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-[13px]">
              <span className="text-[#525866]">Срок</span>
              <span
                className={cn(
                  "font-medium tabular-nums",
                  overdue ? "text-[#B42318]" : "text-[#111318]",
                )}
              >
                {formatClinicDateTime(item.dueAt)}
                {overdue ? " · просрочено" : ""}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3 px-3.5 py-2 text-[13px]">
              <span className="text-[#525866]">Ответственный</span>
              {canManage && !terminal ? (
                <TaskSelect
                  ariaLabel="Сменить ответственного"
                  value={String(item.assigneeId)}
                  onChange={(next) =>
                    void onQuickUpdate(item, { assigneeId: Number(next) })
                  }
                  options={assignees.map((assignee) => ({
                    value: String(assignee.id),
                    label: cleanStaffName(assignee.name),
                  }))}
                  size="xs"
                  align="right"
                  className="w-[210px]"
                />
              ) : (
                <span className="font-medium text-[#111318]">
                  {cleanStaffName(item.assigneeName)}
                </span>
              )}
            </div>

            <div className="flex items-center justify-between gap-3 px-3.5 py-2 text-[13px]">
              <span className="text-[#525866]">Приоритет</span>
              {canManage && !terminal ? (
                <TaskSelect
                  ariaLabel="Сменить приоритет"
                  value={item.priority}
                  onChange={(next) =>
                    void onQuickUpdate(item, {
                      priority: next as TaskItem["priority"],
                    })
                  }
                  options={[
                    { value: "low", label: "Низкий", dot: PRIORITY_META.low.dot },
                    { value: "normal", label: "Обычный", dot: PRIORITY_META.normal.dot },
                    { value: "high", label: "Высокий", dot: PRIORITY_META.high.dot },
                    { value: "urgent", label: "Срочный", dot: PRIORITY_META.urgent.dot },
                  ]}
                  size="xs"
                  align="right"
                  className="w-[150px]"
                />
              ) : (
                <span className="font-medium text-[#111318]">
                  {PRIORITY_META[item.priority].label}
                </span>
              )}
            </div>

            <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-[13px]">
              <span className="text-[#525866]">Создал</span>
              <span className="truncate text-[#111318]">
                {cleanStaffName(item.creatorName) || "Сотрудник"} ·{" "}
                <span className="tabular-nums text-[#868C98]">
                  {formatClinicDateTime(item.createdAt)}
                </span>
              </span>
            </div>
          </div>

          {/* Description */}
          <div>
            <h3 className="text-xs font-medium text-[#525866]">Описание</h3>
            <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-[#111318]">
              {item.description || (
                <span className="text-[#868C98]">Описание не заполнено</span>
              )}
            </p>
          </div>

          {/* Linked Context */}
          <div className="border-t border-[#EEF0F3] pt-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-medium text-[#525866]">Связанный контекст</h3>
              {canManage && !hasContextLinks ? (
                <button
                  type="button"
                  onClick={onEdit}
                  className="text-xs font-medium text-[#0F766E] hover:underline"
                >
                  Привязать
                </button>
              ) : null}
            </div>
            {hasContextLinks ? (
              <div className="mt-2 flex flex-wrap gap-2">
                {item.petId ? (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      navigate(`/pets/${item.petId}`);
                    }}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E4E7EC] bg-white px-3 text-xs font-medium text-[#111318] hover:border-[#0F766E] hover:text-[#0F766E]"
                  >
                    <ExternalLink className="size-3" />
                    Питомец: {item.petName || `№${item.petId}`}
                  </button>
                ) : null}
                {item.clientId ? (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      navigate(`/clients/${item.clientId}`);
                    }}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E4E7EC] bg-white px-3 text-xs font-medium text-[#111318] hover:border-[#0F766E] hover:text-[#0F766E]"
                  >
                    <ExternalLink className="size-3" />
                    Клиент: {item.clientName || `№${item.clientId}`}
                  </button>
                ) : null}
                {item.appointmentId ? (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      navigate(`/appointments/${item.appointmentId}`);
                    }}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E4E7EC] bg-white px-3 text-xs font-medium text-[#111318] hover:border-[#0F766E] hover:text-[#0F766E]"
                  >
                    <ExternalLink className="size-3" />
                    Приём №{item.appointmentId}
                  </button>
                ) : null}
                {item.medicalRecordId ? (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      navigate(`/medical-records/${item.medicalRecordId}`);
                    }}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E4E7EC] bg-white px-3 text-xs font-medium text-[#111318] hover:border-[#0F766E] hover:text-[#0F766E]"
                  >
                    <ExternalLink className="size-3" />
                    Медкарта №{item.medicalRecordId}
                  </button>
                ) : null}
              </div>
            ) : (
              <p className="mt-1.5 text-xs text-[#868C98]">
                Задача не привязана к клиенту или приёму
              </p>
            )}
          </div>

          {/* History Timeline */}
          <div className="border-t border-[#EEF0F3] pt-4">
            <h3 className="text-xs font-medium text-[#525866]">История изменений</h3>
            <div className="mt-3 space-y-4 border-l border-[#E4E7EC] pl-4">
              {detail.history.map((entry) => (
                <div key={entry.id} className="relative">
                  <span className="absolute -left-[21px] top-1.5 size-2 rounded-full border-2 border-white bg-[#98A2B3]" />
                  <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                    <span className="font-medium text-[#111318]">
                      {cleanStaffName(entry.actorName) || "Сотрудник"}
                    </span>
                    <span className="tabular-nums text-[#868C98]">
                      {formatClinicDateTime(entry.createdAt)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[13px] text-[#525866]">
                    {entry.action === "create"
                      ? "Задача создана"
                      : entry.action === "status"
                        ? `Статус: ${STATUS_META[entry.fromStatus as TaskItem["status"]]?.label || "—"} → ${STATUS_META[entry.toStatus as TaskItem["status"]]?.label || "—"}`
                        : "Параметры задачи обновлены"}
                  </p>
                  {entry.note ? (
                    <p className="mt-1 rounded-md bg-[#FAFBFB] px-2.5 py-1.5 text-xs text-[#525866] ring-1 ring-[#EEF0F3]">
                      {entry.note}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Sticky Action Footer */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[#EEF0F3] bg-[#FAFBFB] px-6 py-3.5">
          <div className="flex items-center gap-1.5">
            {canManage ? (
              <button
                type="button"
                onClick={onEdit}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E4E7EC] bg-white px-3 text-xs font-medium text-[#111318] hover:bg-[#F2F4F7]"
              >
                <Pencil className="size-3.5" />
                Изменить
              </button>
            ) : null}
            {!terminal && canManage ? (
              <button
                type="button"
                onClick={onCancel}
                className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-[#B42318] hover:bg-[#FEF3F2]"
              >
                Отменить
              </button>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            {item.taskType === "call" && item.clientId && !terminal && canCall ? (
              <button
                type="button"
                onClick={() => void onStartCall(item)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#0F766E] bg-white px-3 text-xs font-medium text-[#0F766E] hover:bg-[#E6F4F2]"
              >
                <Phone className="size-3.5" />
                Позвонить
              </button>
            ) : null}

            {item.status === "new" && canManage ? (
              <button
                type="button"
                onClick={() => void onChangeStatus(item, "in_progress")}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E4E7EC] bg-white px-3 text-xs font-medium text-[#111318] hover:bg-[#F2F4F7]"
              >
                В работу
              </button>
            ) : null}

            {!terminal && canComplete ? (
              <button
                type="button"
                onClick={() => void onChangeStatus(item, "completed")}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#111318] px-3.5 text-xs font-medium text-white hover:bg-[#232732]"
              >
                <Check className="size-3.5" />
                Выполнить
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
