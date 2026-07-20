import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Building2,
  CalendarDays,
  Camera,
  CheckCircle2,
  Clock3,
  KeyRound,
  ListTodo,
  Loader2,
  Mail,
  Phone,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/auth-context";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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

type ProfileData = {
  profile: {
    accountId: number;
    membershipId: number;
    name: string;
    avatarUrl: string;
    email: string;
    phone: string;
    username: string;
    accountCreatedAt: string;
    membershipCreatedAt: string;
    clinic: { name: string };
    role: { code: string; name: string };
    status: "active";
    accessAreas: Array<{ code: string; label: string }>;
    canManageStaff: boolean;
  };
  workday: {
    timezone: string;
    capabilities: { canViewSchedule: boolean; canViewAppointments: boolean; canViewTasks: boolean };
    schedule: Array<{ id: number; startsAt: string; endsAt: string; intervalType: string; note: string; branchId: number; branchName: string }>;
    appointments: Array<{ id: number; appointmentAt: string; durationMinutes: number; status: string; clientName: string; petName: string; branchId: number; branchName: string }>;
    tasks: Array<{ id: number; taskType: string; title: string; priority: string; status: string; dueAt: string; clientId: number | null; clientName: string; petId: number | null; petName: string }>;
    taskSummary: { total: number; overdue: number };
  };
};

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", ...options });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || "Не удалось выполнить запрос");
  return body;
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part.match(/[\p{L}\p{N}]/u)?.[0]?.toUpperCase()).filter(Boolean).join("") || "?";
}

function Avatar({ name, src, large = false }: { name: string; src: string; large?: boolean }) {
  const size = large ? "size-24 text-2xl" : "size-9 text-sm";
  return src ? (
    <img src={src} alt={`Аватар: ${name}`} className={`${size} shrink-0 rounded-full border object-cover`} />
  ) : (
    <span className={`${size} flex shrink-0 items-center justify-center rounded-full bg-zinc-900 font-semibold text-white`} aria-label={`Инициалы: ${initials(name)}`}>
      {initials(name)}
    </span>
  );
}

function profileDate(value: string) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric" }).format(new Date(value));
}

function dateTime(value: string, timezone: string) {
  return new Intl.DateTimeFormat("ru-RU", { timeZone: timezone, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

function time(value: string, timezone: string) {
  return new Intl.DateTimeFormat("ru-RU", { timeZone: timezone, hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

const intervalLabels: Record<string, string> = { work: "Смена", on_call: "Дежурство", unavailable: "Недоступность", absence: "Отсутствие" };
const appointmentLabels: Record<string, string> = { planned: "Запланирован", confirmed: "Подтверждён", in_progress: "Идёт приём", waiting: "Ожидает" };
const priorityLabels: Record<string, string> = { low: "Низкий", normal: "Обычный", high: "Высокий", urgent: "Срочный" };

export function ProfilePage({ navigate }: { navigate: (path: string) => void }) {
  const { refreshSession } = useAuth();
  const [data, setData] = useState<ProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [revokeOpen, setRevokeOpen] = useState(false);
  const [name, setName] = useState("");
  const [avatar, setAvatar] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [repeatPassword, setRepeatPassword] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const next = await api<ProfileData>("/api/profile");
      setData(next);
      setName(next.profile.name);
      setAvatar(next.profile.avatarUrl);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Не удалось загрузить профиль");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const chooseAvatar = (file?: File) => {
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) return toast.error("Выберите PNG, JPEG или WebP");
    if (file.size > 1024 * 1024) return toast.error("Размер аватара не должен превышать 1 МБ");
    const reader = new FileReader();
    reader.onload = () => setAvatar(String(reader.result || ""));
    reader.onerror = () => toast.error("Не удалось прочитать изображение");
    reader.readAsDataURL(file);
  };

  const saveProfile = async () => {
    setBusy(true);
    try {
      await api("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, avatarDataUrl: avatar }),
      });
      await refreshSession();
      await load();
      setEditOpen(false);
      toast.success("Профиль обновлён");
    } catch (saveError) {
      toast.error(saveError instanceof Error ? saveError.message : "Не удалось сохранить профиль");
    } finally {
      setBusy(false);
    }
  };

  const changePassword = async () => {
    if (newPassword !== repeatPassword) return toast.error("Новые пароли не совпадают");
    setBusy(true);
    try {
      const result = await api<{ revokedSessions: number }>("/api/profile/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword(""); setNewPassword(""); setRepeatPassword(""); setPasswordOpen(false);
      toast.success("Пароль изменён", { description: result.revokedSessions ? `Завершено других сессий: ${result.revokedSessions}` : "Других активных сессий не было" });
    } catch (passwordError) {
      toast.error(passwordError instanceof Error ? passwordError.message : "Не удалось изменить пароль");
    } finally {
      setBusy(false);
    }
  };

  const revokeSessions = async () => {
    setBusy(true);
    try {
      const result = await api<{ revokedSessions: number }>("/api/profile/revoke-other-sessions", { method: "POST" });
      setRevokeOpen(false);
      toast.success(result.revokedSessions ? `Завершено сессий: ${result.revokedSessions}` : "Других активных сессий нет");
    } catch (revokeError) {
      toast.error(revokeError instanceof Error ? revokeError.message : "Не удалось завершить сессии");
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <div className="flex min-h-80 items-center justify-center"><Loader2 className="size-6 animate-spin text-muted-foreground" aria-label="Загрузка профиля" /></div>;
  if (error || !data) return <Card><CardContent className="flex min-h-64 flex-col items-center justify-center gap-4 text-center"><UserRound className="size-10 text-muted-foreground" /><div><p className="font-medium">Профиль не загрузился</p><p className="mt-1 text-sm text-muted-foreground">{error}</p></div><Button variant="outline" onClick={() => void load()}><RefreshCw />Повторить</Button></CardContent></Card>;

  const { profile, workday } = data;
  const hasWorkBlocks = workday.capabilities.canViewSchedule || workday.capabilities.canViewAppointments || workday.capabilities.canViewTasks;
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <Card className="overflow-hidden">
        <div className="h-24 bg-gradient-to-r from-zinc-950 via-zinc-800 to-zinc-700" />
        <CardContent className="relative flex flex-col gap-4 pb-6 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex min-w-0 items-end gap-4">
            <div className="-mt-10 rounded-full bg-card p-1"><Avatar name={profile.name} src={profile.avatarUrl} large /></div>
            <div className="min-w-0 pb-1">
              <h1 className="truncate text-2xl font-semibold">{profile.name}</h1>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground"><span>{profile.role.name}</span><span aria-hidden>·</span><span>{profile.clinic.name}</span></p>
            </div>
          </div>
          <Button onClick={() => { setName(profile.name); setAvatar(profile.avatarUrl); setEditOpen(true); }}><Camera />Редактировать профиль</Button>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(320px,0.65fr)]">
        <div className="space-y-4">
          <Card>
            <CardHeader><CardTitle>Мой день</CardTitle><CardDescription>Смена, ближайшие приёмы и задачи в часовом поясе клиники.</CardDescription></CardHeader>
            <CardContent className="space-y-5">
              {!hasWorkBlocks && <Empty icon={ShieldCheck} title="Рабочая сводка недоступна" text="Ваша роль не имеет доступа к графикам, приёмам или задачам." />}
              {workday.capabilities.canViewSchedule && <WorkSection icon={Clock3} title="График на сегодня" actionLabel="Открыть расписание" onAction={() => navigate("/appointments")}>
                {workday.schedule.length ? workday.schedule.map((item) => <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm"><div><b>{intervalLabels[item.intervalType] || "Интервал"}</b><p className="text-muted-foreground">{item.branchName}{item.note ? ` · ${item.note}` : ""}</p></div><span className="font-medium tabular-nums">{time(item.startsAt, workday.timezone)}–{time(item.endsAt, workday.timezone)}</span></div>) : <p className="text-sm text-muted-foreground">На сегодня смена не указана.</p>}
              </WorkSection>}
              {workday.capabilities.canViewAppointments && <WorkSection icon={CalendarDays} title="Ближайшие приёмы" actionLabel="Все приёмы" onAction={() => navigate("/appointments")}>
                {workday.appointments.length ? workday.appointments.map((item) => <button key={item.id} type="button" onClick={() => navigate(`/appointments/${item.id}`)} className="flex w-full flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-left text-sm transition-colors hover:bg-muted/60"><div><b>{item.petName || "Питомец не указан"}</b><p className="text-muted-foreground">{item.clientName || "Владелец не указан"} · {item.branchName}</p></div><div className="text-right"><p className="font-medium tabular-nums">{time(item.appointmentAt, workday.timezone)}</p><p className="text-xs text-muted-foreground">{appointmentLabels[item.status] || item.status}</p></div></button>) : <p className="text-sm text-muted-foreground">До конца дня приёмов нет.</p>}
              </WorkSection>}
              {workday.capabilities.canViewTasks && <WorkSection icon={ListTodo} title={`Мои задачи · ${workday.taskSummary.total}`} actionLabel="Все задачи" onAction={() => navigate("/tasks")}>
                {workday.taskSummary.overdue > 0 && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">Просрочено: {workday.taskSummary.overdue}</p>}
                {workday.tasks.length ? workday.tasks.map((item) => <button key={item.id} type="button" onClick={() => navigate(`/tasks/${item.id}`)} className="flex w-full items-center justify-between gap-3 rounded-lg border p-3 text-left text-sm transition-colors hover:bg-muted/60"><div className="min-w-0"><b className="block truncate">{item.title}</b><p className="truncate text-muted-foreground">{[item.petName, item.clientName].filter(Boolean).join(" · ") || (item.taskType === "call" ? "Звонок" : "Задача")}</p></div><div className="shrink-0 text-right"><p>{dateTime(item.dueAt, workday.timezone)}</p><p className="text-xs text-muted-foreground">{priorityLabels[item.priority] || item.priority}</p></div></button>) : <p className="text-sm text-muted-foreground">Просроченных и сегодняшних задач нет.</p>}
              </WorkSection>}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          <Card><CardHeader><CardTitle>Работа в клинике</CardTitle></CardHeader><CardContent className="space-y-4">
            <Info icon={Building2} label="Клиника" value={profile.clinic.name} />
            <Info icon={ShieldCheck} label="Роль" value={profile.role.name} />
            <Info icon={CheckCircle2} label="Статус" value="Активный доступ" />
            <Info icon={CalendarDays} label="В клинике с" value={profileDate(profile.membershipCreatedAt)} />
            <div><p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Доступные направления</p><div className="flex flex-wrap gap-2">{profile.accessAreas.map((area) => <span key={area.code} className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium">{area.label}</span>)}</div></div>
            {profile.canManageStaff && <Button variant="outline" className="w-full" onClick={() => navigate("/settings/access")}><ShieldCheck />Управление сотрудниками</Button>}
          </CardContent></Card>

          <Card><CardHeader><CardTitle>Аккаунт и безопасность</CardTitle><CardDescription>Контакты для входа нельзя изменить без подтверждения личности.</CardDescription></CardHeader><CardContent className="space-y-4">
            <Info icon={Mail} label="Email" value={profile.email || "Не указан"} />
            <Info icon={Phone} label="Телефон" value={profile.phone || "Не указан"} />
            <Button variant="outline" className="w-full justify-start" onClick={() => setPasswordOpen(true)}><KeyRound />Изменить пароль</Button>
            <Button variant="outline" className="w-full justify-start" onClick={() => setRevokeOpen(true)}><RefreshCw />Завершить другие сессии</Button>
          </CardContent></Card>
        </div>
      </div>

      <Dialog open={editOpen} onOpenChange={setEditOpen}><DialogContent><DialogHeader><DialogTitle>Редактировать профиль</DialogTitle><DialogDescription>Имя и аватар общие для всех клиник, в которых используется этот аккаунт.</DialogDescription></DialogHeader>
        <div className="space-y-5"><div className="flex items-center gap-4"><Avatar name={name || profile.name} src={avatar} large /><div className="space-y-2"><input ref={fileRef} className="sr-only" type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => chooseAvatar(event.target.files?.[0])} /><Button type="button" variant="outline" onClick={() => fileRef.current?.click()}><Camera />Выбрать фото</Button>{avatar && <Button type="button" variant="ghost" onClick={() => setAvatar("")}><Trash2 />Удалить</Button>}<p className="text-xs text-muted-foreground">PNG, JPEG или WebP, до 1 МБ.</p></div></div><div className="space-y-2"><Label htmlFor="profile-name">Имя и фамилия</Label><Input id="profile-name" value={name} maxLength={120} onChange={(event) => setName(event.target.value)} /></div></div>
        <DialogFooter><Button variant="outline" onClick={() => setEditOpen(false)}>Отмена</Button><Button disabled={busy || name.trim().length < 2} onClick={() => void saveProfile()}>{busy && <Loader2 className="animate-spin" />}Сохранить</Button></DialogFooter>
      </DialogContent></Dialog>

      <Dialog open={passwordOpen} onOpenChange={setPasswordOpen}><DialogContent><DialogHeader><DialogTitle>Изменить пароль</DialogTitle><DialogDescription>После изменения пароля все остальные устройства выйдут из аккаунта.</DialogDescription></DialogHeader>
        <div className="space-y-4"><PasswordField id="current-password" label="Текущий пароль" value={currentPassword} onChange={setCurrentPassword} autoComplete="current-password" /><PasswordField id="new-password" label="Новый пароль" value={newPassword} onChange={setNewPassword} autoComplete="new-password" /><PasswordField id="repeat-password" label="Повторите новый пароль" value={repeatPassword} onChange={setRepeatPassword} autoComplete="new-password" /></div>
        <DialogFooter><Button variant="outline" onClick={() => setPasswordOpen(false)}>Отмена</Button><Button disabled={busy || !currentPassword || newPassword.length < 8 || !repeatPassword} onClick={() => void changePassword()}>{busy && <Loader2 className="animate-spin" />}Изменить пароль</Button></DialogFooter>
      </DialogContent></Dialog>

      <AlertDialog open={revokeOpen} onOpenChange={setRevokeOpen}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Завершить другие сессии?</AlertDialogTitle><AlertDialogDescription>Все другие браузеры и устройства потеряют доступ. Текущая сессия останется активной.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Отмена</AlertDialogCancel><AlertDialogAction disabled={busy} onClick={(event) => { event.preventDefault(); void revokeSessions(); }}>{busy && <Loader2 className="animate-spin" />}Завершить сессии</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
    </div>
  );
}

function WorkSection({ icon: Icon, title, actionLabel, onAction, children }: { icon: typeof Clock3; title: string; actionLabel: string; onAction: () => void; children: ReactNode }) {
  return <section className="space-y-2"><div className="flex items-center justify-between gap-3"><h2 className="flex items-center gap-2 text-sm font-semibold"><Icon className="size-4 text-muted-foreground" />{title}</h2><Button size="sm" variant="ghost" onClick={onAction}>{actionLabel}</Button></div><div className="space-y-2">{children}</div></section>;
}

function Info({ icon: Icon, label, value }: { icon: typeof Building2; label: string; value: string }) {
  return <div className="flex items-start gap-3"><span className="rounded-lg bg-muted p-2"><Icon className="size-4" /></span><div className="min-w-0"><p className="text-xs text-muted-foreground">{label}</p><p className="break-words text-sm font-medium">{value}</p></div></div>;
}

function Empty({ icon: Icon, title, text }: { icon: typeof ShieldCheck; title: string; text: string }) {
  return <div className="rounded-xl border border-dashed p-6 text-center"><Icon className="mx-auto size-8 text-muted-foreground" /><p className="mt-3 text-sm font-medium">{title}</p><p className="mt-1 text-sm text-muted-foreground">{text}</p></div>;
}

function PasswordField({ id, label, value, onChange, autoComplete }: { id: string; label: string; value: string; onChange: (value: string) => void; autoComplete: string }) {
  return <div className="space-y-2"><Label htmlFor={id}>{label}</Label><Input id={id} type="password" autoComplete={autoComplete} value={value} maxLength={128} onChange={(event) => onChange(event.target.value)} /></div>;
}
