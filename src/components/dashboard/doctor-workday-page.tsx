import { useCallback, useEffect, useState } from "react";
import { CalendarDays, Clock3, FileHeart, ListTodo, Phone, Stethoscope } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { animalTypeLabel } from "@/components/clients/animal-type-data";
import { petAgeLabel } from "@/components/medical/clinical-pet-header";
import { clinicTimezone, formatClinicDateTime } from "@/lib/clinic-time";
import { safeLabel } from "@/lib/domain-labels";

const EMPTY_TEMPLATE_LABELS = [
  "Причина обращения:",
  "Когда появились симптомы:",
  "Динамика состояния:",
  "Аппетит / вода / стул:",
  "Аппетит / жажда / стул:",
  "Перенесённые болезни / препараты:",
  "Перенесенные болезни / препараты:",
  "Общее состояние:",
  "Слизистые оболочки:",
  "Аускультация:",
  "Пальпация:",
];

function clinicalPreview(value: string) {
  let text = String(value || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return "";
  let stripped = text;
  for (const label of EMPTY_TEMPLATE_LABELS) {
    stripped = stripped.replaceAll(label, " ");
  }
  if (!stripped.replace(/[\s:;,.—–-]+/g, "").trim()) {
    return "";
  }
  return text;
}

function patientMetaLine(item: WorkdayAppointment) {
  const parts = [
    item.petType ? animalTypeLabel(item.petType) : "",
    item.petBreed || "",
    item.petBirthday ? petAgeLabel(item.petBirthday) : "",
    item.petWeight ? `${item.petWeight} кг` : "",
  ].filter(Boolean);
  return parts.join(" · ");
}

interface WorkdayAppointment {
  id: number;
  appointmentAt: string;
  durationMinutes: number;
  status: string;
  clientId: number | null;
  clientName: string;
  petName: string;
  petType: string;
  petBreed?: string;
  petBirthday?: string | null;
  petWeight?: number | null;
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
  currentAppointment?: WorkdayAppointment | null;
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
    return <div className="py-20 text-center text-sm text-[#868C98]">Загрузка рабочего дня…</div>;
  if (!data)
    return <div className="py-20 text-center text-sm text-[#868C98]">Не удалось загрузить рабочий день</div>;

  const currentAppointment =
    data.currentAppointment ||
    data.appointments.find((item) => item.status === "in_progress") ||
    null;

  const kpiMetrics = [
    {
      label: "Приёмов сегодня",
      value: data.summary.total,
      hint: `Завершено: ${data.summary.completed}`,
      icon: CalendarDays,
    },
    {
      label: "Ожидают",
      value: data.summary.waiting,
      hint: data.summary.inProgress > 0 ? `На приёме: ${data.summary.inProgress}` : "Очередь на ресепшене",
      icon: Clock3,
    },
    {
      label: "Черновики медкарт",
      value: data.summary.unfinishedRecords,
      hint: data.summary.unfinishedRecords > 0 ? "Требуют завершения" : "Все карты закрыты",
      icon: FileHeart,
    },
    {
      label: "Мои задачи",
      value: data.summary.activeTasks,
      hint: data.summary.overdueTasks > 0 ? `Просрочено: ${data.summary.overdueTasks}` : "Без просрочек",
      danger: data.summary.overdueTasks > 0,
      icon: ListTodo,
    },
  ];

  const plannedCount = data.appointments.filter(
    (item) => item.status === "planned" || item.status === "confirmed",
  ).length;
  const visualStatuses = [
    ["Запланировано", plannedCount, "bg-[#98A2B3]"],
    ["Ожидают", data.summary.waiting, "bg-[#525866]"],
    ["На приёме", data.summary.inProgress, "bg-[#0F766E]"],
    ["Завершено", data.summary.completed, "bg-[#111318]"],
    ["Просрочено", data.summary.late, "bg-[#B42318]"],
  ] as const;
  const visualStatusTotal = visualStatuses.reduce((sum, item) => sum + item[1], 0);
  const hours = Array.from({ length: 14 }, (_, index) => index + 8).map((hour) => ({
    hour,
    count: data.appointments.filter(
      (item) =>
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
    <div className="w-full max-w-none space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1
            className="text-[21px] font-semibold leading-tight tracking-[-0.02em] text-[#111318]"
            style={{ fontFamily: "var(--font-heading)" }}
          >
            Мой рабочий день
          </h1>
          <p className="mt-0.5 text-[13px] text-[#525866]">
            Очередь пациентов, черновики медкарт и задачи на сегодня
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={load}>
          Обновить
        </Button>
      </div>

      {/* Единая 4-колоночная KPI-лента v3 */}
      <section
        aria-label="Показатели смены"
        className="grid grid-cols-2 overflow-hidden rounded-[10px] border border-[#E4E7EC] bg-white md:grid-cols-4"
      >
        {kpiMetrics.map((metric, idx) => {
          const Icon = metric.icon;
          return (
            <div
              key={metric.label}
              className={`flex min-w-0 flex-col gap-1 px-5 py-4 ${idx < 3 ? "border-r border-[#EEF0F3]" : ""} border-b border-[#EEF0F3] md:border-b-0`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-[12px] font-medium text-[#525866]">{metric.label}</span>
                <Icon className="size-3.5 shrink-0 text-[#868C98]" />
              </div>
              <span
                className={`text-[23px] font-semibold leading-tight tracking-[-0.025em] tabular-nums ${metric.danger ? "text-[#B42318]" : "text-[#111318]"}`}
                style={{ fontFamily: "var(--font-heading)" }}
              >
                {metric.value}
              </span>
              <span className={`truncate text-[12px] tabular-nums ${metric.danger ? "text-[#B42318]" : "text-[#868C98]"}`}>
                {metric.hint}
              </span>
            </div>
          );
        })}
      </section>

      {/* Текущий активный приём */}
      {currentAppointment && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-[10px] border border-[#0F766E]/35 bg-[#E6F4F2]/55 px-5 py-4">
          <div className="min-w-0 space-y-1">
            <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#0F766E]">
              <Stethoscope className="size-3.5" />
              Идёт приём
            </span>
            <p className="text-[16px] font-semibold tracking-tight text-[#111318]">
              {currentAppointment.petName}
              <span className="font-normal text-[#525866]"> · {currentAppointment.clientName}</span>
            </p>
            <p className="text-[12.5px] text-[#525866]">
              {[
                patientMetaLine(currentAppointment),
                currentAppointment.reason,
                currentAppointment.branchName,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {currentAppointment.clientId && (
              <Button
                variant="outline"
                size="sm"
                className="bg-white"
                onClick={() => navigate(`/clients/${currentAppointment.clientId}`)}
              >
                Карточка клиента
              </Button>
            )}
            <Button
              size="sm"
              className="bg-[#0F766E] text-white hover:bg-[#0D625B]"
              onClick={() => navigate(`/appointments/${currentAppointment.id}`)}
            >
              Вернуться в приём
            </Button>
          </div>
        </div>
      )}

      {/* Следующий пациент */}
      {data.nextAppointment && data.nextAppointment.id !== currentAppointment?.id && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-[10px] border border-[#E4E7EC] bg-white px-5 py-4">
          <div className="min-w-0 space-y-1">
            <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#525866]">
              <span className="size-1.5 rounded-full bg-[#0F766E]" />
              Следующий пациент · {formatClinicDateTime(data.nextAppointment.appointmentAt)}
            </span>
            <p className="text-[16px] font-semibold tracking-tight text-[#111318]">
              {data.nextAppointment.petName}
              <span className="font-normal text-[#525866]"> · {data.nextAppointment.clientName}</span>
            </p>
            <p className="text-[12.5px] text-[#525866]">
              {[
                patientMetaLine(data.nextAppointment),
                data.nextAppointment.reason,
                data.nextAppointment.branchName,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {data.nextAppointment.clientId && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate(`/clients/${data.nextAppointment?.clientId}`)}
              >
                Карточка клиента
              </Button>
            )}
            <Button
              size="sm"
              className="bg-[#111318] text-white hover:bg-[#232732]"
              onClick={() => navigate(`/appointments/${data.nextAppointment?.id}`)}
            >
              Открыть приём
            </Button>
          </div>
        </div>
      )}

      {/* Основная рабочая сетка: очередь и карты слева (2fr), сводка и дела справа (1fr) */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          <Card className="border-[#E4E7EC] shadow-none">
            <CardHeader className="border-b border-[#EEF0F3] py-3">
              <CardTitle className="text-[14px] font-semibold text-[#111318]">
                Очередь на сегодня ({data.appointments.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {data.appointments.length === 0 ? (
                <p className="py-10 text-center text-sm text-[#868C98]">На сегодня приёмов нет</p>
              ) : (
                <div className="divide-y divide-[#EEF0F3]">
                  {data.appointments.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigate(`/appointments/${item.id}`)}
                      className="flex w-full items-center justify-between gap-4 px-4 py-3 text-left transition-colors hover:bg-[#F9FAFB]"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-[13.5px] font-medium text-[#111318]">
                          {item.petName}
                          <span className="font-normal text-[#525866]"> · {item.clientName}</span>
                        </p>
                        <p className="mt-0.5 truncate text-[12px] text-[#868C98]">
                          {[patientMetaLine(item), item.reason, item.branchName, item.resourceName]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-[13px] font-medium tabular-nums text-[#111318]">
                          {formatClinicDateTime(item.appointmentAt)}
                        </p>
                        <p className="text-[12px] text-[#525866]">
                          {safeLabel(statusLabels, item.status, "Статус не определён")}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="border-[#E4E7EC] shadow-none">
            <CardHeader className="border-b border-[#EEF0F3] py-3">
              <CardTitle className="text-[14px] font-semibold text-[#111318]">
                Незавершённые медкарты ({data.unfinishedRecords.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {data.unfinishedRecords.length === 0 ? (
                <p className="py-8 text-center text-sm text-[#868C98]">Все карты завершены</p>
              ) : (
                <div className="divide-y divide-[#EEF0F3]">
                  {data.unfinishedRecords.map((record) => {
                    const preview =
                      clinicalPreview(record.diagnosis) ||
                      clinicalPreview(record.complaint) ||
                      "Черновик без диагноза";
                    return (
                      <button
                        key={record.id}
                        type="button"
                        onClick={() => navigate(`/medical-records/${record.id}`)}
                        className="block w-full px-4 py-3 text-left transition-colors hover:bg-[#F9FAFB]"
                      >
                        <p className="text-[13.5px] font-medium text-[#111318]">
                          {record.petName}
                          <span className="font-normal text-[#525866]"> · {record.clientName}</span>
                        </p>
                        <p className="mt-0.5 line-clamp-2 text-[12px] text-[#868C98]">
                          {preview}
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          <Card className="border-[#E4E7EC] shadow-none">
            <CardHeader className="border-b border-[#EEF0F3] py-3">
              <CardTitle className="text-[14px] font-semibold text-[#111318]">Состояние очереди</CardTitle>
            </CardHeader>
            <CardContent className="pt-4">
              <div className="flex h-2 overflow-hidden rounded-full bg-[#ECEEF2]">
                {visualStatusTotal > 0 &&
                  visualStatuses.map(
                    ([label, value, color]) =>
                      value > 0 && (
                        <div
                          key={label}
                          className={color}
                          style={{ width: `${(value / visualStatusTotal) * 100}%` }}
                          title={`${label}: ${value}`}
                        />
                      ),
                  )}
              </div>
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
                {visualStatuses.map(([label, value, color]) => (
                  <div key={label} className="flex items-center gap-1.5 text-[12px]">
                    <span className={`size-2 rounded-full ${color}`} />
                    <span className="text-[#525866]">{label}</span>
                    <span className="font-semibold tabular-nums text-[#111318]">{value}</span>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card className="border-[#E4E7EC] shadow-none">
            <CardHeader className="border-b border-[#EEF0F3] py-3">
              <CardTitle className="text-[14px] font-semibold text-[#111318]">Загрузка по часам</CardTitle>
            </CardHeader>
            <CardContent className="pt-4">
              <div className="flex h-20 items-end gap-1">
                {hours.map((item) => (
                  <div key={item.hour} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1">
                    <span className="text-[10px] font-medium tabular-nums text-[#525866]">{item.count || ""}</span>
                    <div
                      className="w-full rounded-t bg-[#0F766E]"
                      style={{ height: `${item.count ? Math.max(10, (item.count / maxHourlyCount) * 52) : 2}px` }}
                    />
                    <span className="text-[9.5px] tabular-nums text-[#868C98]">{item.hour}</span>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card className={`border-[#E4E7EC] shadow-none ${data.summary.overdueTasks > 0 ? "border-[#B42318]/40" : ""}`}>
            <CardHeader className="flex-row items-center justify-between gap-2 border-b border-[#EEF0F3] py-3">
              <CardTitle className="text-[14px] font-semibold text-[#111318]">Мои задачи</CardTitle>
              <Button variant="ghost" size="sm" className="h-7 text-xs text-[#525866]" onClick={() => navigate("/tasks")}>
                Все задачи
              </Button>
            </CardHeader>
            <CardContent className="p-0">
              {data.tasks.length === 0 ? (
                <p className="py-6 text-center text-xs text-[#868C98]">Активных задач нет</p>
              ) : (
                <div className="divide-y divide-[#EEF0F3]">
                  {data.tasks.map((task) => {
                    const overdue = new Date(task.dueAt).getTime() < Date.now();
                    return (
                      <button
                        key={task.id}
                        type="button"
                        onClick={() => navigate(`/tasks/${task.id}`)}
                        className="flex w-full items-start gap-2.5 px-4 py-2.5 text-left transition-colors hover:bg-[#F9FAFB]"
                      >
                        {task.taskType === "call" ? (
                          <Phone className="mt-0.5 size-3.5 shrink-0 text-[#868C98]" />
                        ) : (
                          <ListTodo className="mt-0.5 size-3.5 shrink-0 text-[#868C98]" />
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[12.5px] font-medium text-[#111318]">{task.title}</span>
                          <span className="block truncate text-[11.5px] text-[#868C98]">
                            {[task.petName, task.clientName].filter(Boolean).join(" · ") || "Общая задача"}
                          </span>
                        </span>
                        <span
                          className={
                            overdue
                              ? "shrink-0 text-[11.5px] font-medium tabular-nums text-[#B42318]"
                              : "shrink-0 text-[11.5px] tabular-nums text-[#868C98]"
                          }
                        >
                          {formatClinicDateTime(task.dueAt)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
