import { useCallback, useEffect, useState } from "react";
import { AlertCircle, CalendarDays, CheckCircle2, Clock3, FileHeart, ListTodo, Phone, Stethoscope } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { clinicTimezone, formatClinicDateTime } from "@/lib/clinic-time";
import { safeLabel } from "@/lib/domain-labels";

function clinicalPreview(value:string) { return String(value||"").replace(/<[^>]*>/g," ").replace(/&nbsp;/g," ").replace(/\s+/g," ").trim(); }

interface WorkdayAppointment {
  id: number;
  appointmentAt: string;
  durationMinutes: number;
  status: string;
  clientId: number | null;
  clientName: string;
  petName: string;
  petType: string;
  reason: string;
  branchName: string;
  resourceName: string;
}

interface WorkdayData {
  summary: {
    total: number;
    waiting: number;
    inProgress: number;
    completed: number;
    late: number;
    unfinishedRecords: number;
    activeTasks: number;
    overdueTasks: number;
  };
  nextAppointment: WorkdayAppointment | null;
  appointments: WorkdayAppointment[];
  unfinishedRecords: Array<{
    id: number;
    appointmentId: number | null;
    updatedAt: string;
    clientName: string;
    petName: string;
    complaint: string;
    diagnosis: string;
  }>;
  tasks: Array<{
    id: number;
    taskType: "task" | "call";
    title: string;
    priority: "low" | "normal" | "high" | "urgent";
    status: "new" | "in_progress";
    dueAt: string;
    clientName: string;
    petName: string;
  }>;
}

const statusLabels: Record<string, string> = {
  planned: "Запланирован",
  confirmed: "Подтвержден",
  arrived: "Ожидает",
  in_progress: "Идет прием",
  completed: "Завершен",
  cancelled: "Отменен",
  no_show: "Не явился",
};

export function DoctorWorkdayPage({
  navigate,
}: {
  navigate: (path: string) => void;
}) {
  const [data, setData] = useState<WorkdayData | null>(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/doctor/workday", {
        credentials: "same-origin",
      });
      if (response.ok) setData(await response.json());
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  if (loading)
    return <div className="py-20 text-center text-sm text-muted-foreground">Загрузка рабочего дня…</div>;
  if (!data)
    return <div className="py-20 text-center text-sm text-muted-foreground">Не удалось загрузить рабочий день</div>;

  const summary = [
    ["Приемов сегодня", data.summary.total, CalendarDays],
    ["Ожидают", data.summary.waiting, Clock3],
    ["Идет прием", data.summary.inProgress, Stethoscope],
    ["Завершено", data.summary.completed, CheckCircle2],
    ["Просрочено", data.summary.late, AlertCircle],
    ["Черновики карт", data.summary.unfinishedRecords, FileHeart],
    ["Мои дела", data.summary.activeTasks, ListTodo],
  ] as const;
  const visualStatuses = [
    ["Ожидают", data.summary.waiting, "bg-amber-500"],
    ["На приеме", data.summary.inProgress, "bg-violet-500"],
    ["Завершено", data.summary.completed, "bg-emerald-500"],
    ["Просрочено", data.summary.late, "bg-red-500"],
  ] as const;
  const visualStatusTotal = visualStatuses.reduce((sum, item) => sum + item[1], 0);
  const hours = Array.from({ length: 14 }, (_, index) => index + 8).map((hour) => ({
    hour,
    count: data.appointments.filter((item) =>
      Number(
        new Intl.DateTimeFormat("en-GB", {
          timeZone: clinicTimezone(),
          hour: "2-digit",
          hourCycle: "h23",
        }).format(new Date(item.appointmentAt)),
      ) === hour,
    ).length,
  }));
  const maxHourlyCount = Math.max(1, ...hours.map((item) => item.count));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Мой рабочий день</h1>
          <p className="text-sm text-muted-foreground">Личная очередь, следующий пациент и незавершенные карты</p>
        </div>
        <Button variant="outline" onClick={load}>Обновить</Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-7">
        {summary.map(([label, value, Icon]) => (
          <Card key={label}>
            <CardContent className="flex items-center justify-between p-4">
              <div><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-2xl font-semibold">{value}</p></div>
              <Icon className="size-5 text-muted-foreground" />
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-sm">Состояние очереди</CardTitle></CardHeader>
          <CardContent>
            <div className="flex h-4 overflow-hidden rounded-full bg-muted">
              {visualStatusTotal > 0 && visualStatuses.map(([label, value, color]) => value > 0 && (
                <div key={label} className={color} style={{ width: `${(value / visualStatusTotal) * 100}%` }} title={`${label}: ${value}`} />
              ))}
            </div>
            <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2">
              {visualStatuses.map(([label, value, color]) => (
                <div key={label} className="flex items-center gap-2 text-xs"><span className={`size-2 rounded-full ${color}`} /><span className="text-muted-foreground">{label}</span><span className="font-semibold">{value}</span></div>
              ))}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-sm">Загрузка по часам</CardTitle></CardHeader>
          <CardContent>
            <div className="flex h-24 items-end gap-1.5">
              {hours.map((item) => (
                <div key={item.hour} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1">
                  <span className="text-[10px] font-medium">{item.count || ""}</span>
                  <div className="w-full rounded-t bg-sky-500/80" style={{ height: `${item.count ? Math.max(12, (item.count / maxHourlyCount) * 64) : 3}px` }} />
                  <span className="text-[9px] text-muted-foreground">{item.hour}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      {data.nextAppointment && (
        <Card className="border-sky-200 bg-sky-50/40">
          <CardHeader><CardTitle className="text-sm">Следующий пациент</CardTitle></CardHeader>
          <CardContent className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-lg font-semibold">{data.nextAppointment.petName} · {data.nextAppointment.clientName}</p>
              <p className="text-sm text-muted-foreground">
                {formatClinicDateTime(data.nextAppointment.appointmentAt)} · {data.nextAppointment.reason} · {data.nextAppointment.branchName}
              </p>
            </div>
            <div className="flex gap-2">
              {data.nextAppointment.clientId && <Button variant="outline" onClick={() => navigate(`/clients/${data.nextAppointment?.clientId}`)}>Карточка клиента</Button>}
              <Button onClick={() => navigate(`/appointments/${data.nextAppointment?.id}`)}>Открыть приём</Button>
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 xl:grid-cols-3">
        <Card>
          <CardHeader><CardTitle className="text-sm">Очередь на сегодня</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {data.appointments.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">На сегодня приемов нет</p>
            ) : data.appointments.map((item) => (
              <button key={item.id} onClick={() => navigate(`/appointments/${item.id}`)} className="flex w-full items-center justify-between gap-3 rounded-lg border p-3 text-left hover:bg-muted/50">
                <div><p className="font-medium">{item.petName} · {item.clientName}</p><p className="text-xs text-muted-foreground">{item.reason} · {item.branchName}{item.resourceName ? ` · ${item.resourceName}` : ""}</p></div>
                <div className="shrink-0 text-right"><p className="text-sm font-medium">{formatClinicDateTime(item.appointmentAt)}</p><p className="text-xs text-muted-foreground">{safeLabel(statusLabels, item.status, "Статус не определён")}</p></div>
              </button>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-sm">Незавершенные медкарты</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {data.unfinishedRecords.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">Все карты завершены</p>
            ) : data.unfinishedRecords.map((record) => (
              <button key={record.id} onClick={() => navigate(`/medical-records/${record.id}`)} className="w-full rounded-lg border p-3 text-left hover:bg-muted/50">
                <p className="font-medium">{record.petName} · {record.clientName}</p>
                <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{clinicalPreview(record.diagnosis || record.complaint) || "Черновик без диагноза"}</p>
              </button>
            ))}
          </CardContent>
        </Card>

        <Card className={data.summary.overdueTasks > 0 ? "border-amber-200" : ""}>
          <CardHeader className="flex-row items-center justify-between gap-3">
            <CardTitle className="text-sm">Мои дела</CardTitle>
            <Button variant="ghost" size="sm" onClick={() => navigate("/tasks")}>Все поручения</Button>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.tasks.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">Активных поручений нет</p>
            ) : data.tasks.map((task) => {
              const overdue = new Date(task.dueAt).getTime() < Date.now();
              return <button key={task.id} onClick={() => navigate(`/tasks/${task.id}`)} className="flex w-full items-start gap-3 rounded-lg border p-3 text-left hover:bg-muted/50">
                {task.taskType === "call" ? <Phone className="mt-0.5 size-4 shrink-0 text-muted-foreground" /> : <ListTodo className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
                <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{task.title}</span><span className="block truncate text-xs text-muted-foreground">{[task.petName, task.clientName].filter(Boolean).join(" · ") || "Общее поручение"}</span></span>
                <span className={overdue ? "shrink-0 text-xs font-medium text-destructive" : "shrink-0 text-xs text-muted-foreground"}>{formatClinicDateTime(task.dueAt)}</span>
              </button>;
            })}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
