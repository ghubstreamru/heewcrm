import { useEffect, useState } from "react";
import { addDays, format } from "date-fns";
import { CheckSquare, Loader2, Phone } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/auth-context";
import { Button } from "@/components/ui/button";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

interface Assignee {
  id: number;
  name: string;
  role: string;
}

export interface TaskContext {
  clientId?: number | null;
  clientName?: string;
  petId?: number | null;
  petName?: string;
  appointmentId?: number | null;
  medicalRecordId?: number | null;
}

export function TaskCreateDialog({
  context = {},
  label = "Новое поручение",
  variant = "outline",
  onCreated,
}: {
  context?: TaskContext;
  label?: string;
  variant?: "outline" | "secondary" | "default";
  onCreated?: () => void;
}) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [assignees, setAssignees] = useState<Assignee[]>([]);
  const [taskType, setTaskType] = useState("task");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState("normal");
  const [assigneeId, setAssigneeId] = useState("");
  const [dueAt, setDueAt] = useState(() =>
    format(addDays(new Date(), 1), "yyyy-MM-dd'T'10:00"),
  );

  useEffect(() => {
    if (!open) return;
    fetch("/api/tasks/options", { credentials: "same-origin" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Ошибка загрузки");
        setAssignees(data.assignees || []);
        setAssigneeId((current) =>
          current || String(data.assignees?.find((item: Assignee) => item.id === user?.id)?.id || data.assignees?.[0]?.id || ""),
        );
      })
      .catch((error) => toast.error(error.message));
  }, [open, user?.id]);

  const submit = async () => {
    if (!title.trim() || !assigneeId || !dueAt) {
      toast.error("Укажите название, ответственного и срок");
      return;
    }
    setLoading(true);
    try {
      const response = await fetch("/api/tasks", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          taskType,
          title,
          description,
          priority,
          assigneeId: Number(assigneeId),
          dueAt: new Date(dueAt).toISOString(),
          ...context,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Не удалось создать поручение");
      toast.success(taskType === "call" ? "Звонок добавлен в дела" : "Поручение создано");
      setOpen(false);
      setTitle("");
      setDescription("");
      onCreated?.();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось создать поручение");
    } finally {
      setLoading(false);
    }
  };

  if (!user?.permissions.includes("tasks.create")) return null;

  const contextLabel = [context.petName, context.clientName]
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      <Button variant={variant} onClick={() => setOpen(true)}>
        <CheckSquare />
        {label}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Новое поручение</DialogTitle>
            <DialogDescription>
              {contextLabel || "Ручное действие с ответственным и сроком"}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-2 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>Тип</Label>
              <Select value={taskType} onValueChange={(value) => value && setTaskType(value)}>
                <SelectTrigger className="w-full"><SelectValue>{taskType === "call" ? "Перезвонить" : "Поручение"}</SelectValue></SelectTrigger>
                <SelectContent>
                  <SelectItem value="task"><CheckSquare />Поручение</SelectItem>
                  {context.clientId && <SelectItem value="call"><Phone />Перезвонить клиенту</SelectItem>}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Приоритет</Label>
              <Select value={priority} onValueChange={(value) => value && setPriority(value)}>
                <SelectTrigger className="w-full"><SelectValue>{{ low: "Низкий", normal: "Обычный", high: "Высокий", urgent: "Срочный" }[priority]}</SelectValue></SelectTrigger>
                <SelectContent>
                  <SelectItem value="low">Низкий</SelectItem>
                  <SelectItem value="normal">Обычный</SelectItem>
                  <SelectItem value="high">Высокий</SelectItem>
                  <SelectItem value="urgent">Срочный</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label>Название</Label>
              <Input value={title} onChange={(event) => setTitle(event.target.value)} placeholder={taskType === "call" ? "Уточнить состояние питомца" : "Что нужно сделать"} />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label>Описание</Label>
              <Textarea rows={3} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Контекст и ожидаемый результат" />
            </div>
            <div className="space-y-2">
              <Label>Ответственный</Label>
              <Select value={assigneeId} onValueChange={(value) => value && setAssigneeId(value)}>
                <SelectTrigger className="w-full"><SelectValue placeholder="Выберите сотрудника">{assignees.find((item) => String(item.id) === assigneeId)?.name}</SelectValue></SelectTrigger>
                <SelectContent>
                  {assignees.map((item) => <SelectItem key={item.id} value={String(item.id)}>{item.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Срок</Label>
              <Input type="datetime-local" value={dueAt} onChange={(event) => setDueAt(event.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Отмена</Button>
            <Button onClick={submit} disabled={loading}>
              {loading && <Loader2 className="animate-spin" />}
              Создать
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
