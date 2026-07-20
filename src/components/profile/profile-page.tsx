import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Building2,
  Camera,
  Check,
  CheckCircle2,
  KeyRound,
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

function Avatar({ name, src, size = "regular" }: { name: string; src: string; size?: "regular" | "large" }) {
  const classes = size === "large" ? "size-20 text-xl" : "size-14 text-base";
  return src ? (
    <img src={src} alt={`Фото сотрудника: ${name}`} className={`${classes} shrink-0 rounded-lg border object-cover`} />
  ) : (
    <span className={`${classes} flex shrink-0 items-center justify-center rounded-lg border bg-muted font-semibold text-foreground`} aria-label={`Инициалы: ${initials(name)}`}>
      {initials(name)}
    </span>
  );
}

function profileDate(value: string) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric" }).format(new Date(value));
}

export function ProfilePage() {
  const { refreshSession } = useAuth();
  const [data, setData] = useState<ProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [accessOpen, setAccessOpen] = useState(false);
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
    if (file.size > 1024 * 1024) return toast.error("Размер фотографии не должен превышать 1 МБ");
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
      toast.success("Данные профиля обновлены");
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
      setCurrentPassword("");
      setNewPassword("");
      setRepeatPassword("");
      setPasswordOpen(false);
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

  const { profile } = data;
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Профиль и безопасность</h1>
        <p className="mt-1 text-sm text-muted-foreground">Личные данные, рабочий доступ и безопасность учётной записи.</p>
      </header>

      <Card>
        <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-4">
            <Avatar name={profile.name} src={profile.avatarUrl} />
            <div className="min-w-0">
              <p className="truncate text-lg font-semibold">{profile.name}</p>
              <p className="mt-0.5 truncate text-sm text-muted-foreground">{profile.role.name} · {profile.clinic.name}</p>
            </div>
          </div>
          <Button variant="outline" className="sm:shrink-0" onClick={() => { setName(profile.name); setAvatar(profile.avatarUrl); setEditOpen(true); }}><Camera />Изменить данные</Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Основные данные</CardTitle><CardDescription>Контакты для входа изменяются только после подтверждения личности.</CardDescription></CardHeader>
        <CardContent className="divide-y p-0">
          <DetailRow icon={<UserRound />} label="Имя сотрудника" value={profile.name} />
          <DetailRow icon={<Mail />} label="Email" value={profile.email || "Не указан"} hint={profile.email ? "Используется для входа" : undefined} />
          <DetailRow icon={<Phone />} label="Телефон" value={profile.phone || "Не указан"} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Работа и доступ</CardTitle><CardDescription>Роль и права назначаются администратором клиники.</CardDescription></CardHeader>
        <CardContent className="divide-y p-0">
          <DetailRow icon={<Building2 />} label="Клиника" value={profile.clinic.name} />
          <DetailRow icon={<ShieldCheck />} label="Роль" value={profile.role.name} />
          <DetailRow icon={<CheckCircle2 />} label="Статус" value="Активен" tone="success" />
          <DetailRow icon={<UserRound />} label="Сотрудник с" value={profileDate(profile.membershipCreatedAt)} />
          <DetailRow
            icon={<ShieldCheck />}
            label="Области доступа"
            value={profile.accessAreas.length ? `${profile.accessAreas.length} ${areaWord(profile.accessAreas.length)}` : "Дополнительные права не назначены"}
            action={profile.accessAreas.length ? <Button size="sm" variant="outline" onClick={() => setAccessOpen(true)}>Посмотреть права</Button> : undefined}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Безопасность</CardTitle><CardDescription>Управление паролем и доступом с других устройств.</CardDescription></CardHeader>
        <CardContent className="divide-y p-0">
          <DetailRow icon={<KeyRound />} label="Пароль" value="Пароль учётной записи" action={<Button size="sm" variant="outline" onClick={() => setPasswordOpen(true)}>Изменить пароль</Button>} />
          <DetailRow icon={<RefreshCw />} label="Активные сессии" value="Другие браузеры и устройства" action={<Button size="sm" variant="outline" onClick={() => setRevokeOpen(true)}>Завершить другие</Button>} />
        </CardContent>
      </Card>

      <Dialog open={editOpen} onOpenChange={setEditOpen}><DialogContent><DialogHeader><DialogTitle>Основные данные</DialogTitle><DialogDescription>Имя и фотография используются в рабочих разделах CRM.</DialogDescription></DialogHeader><div className="space-y-5"><div className="flex items-center gap-4"><Avatar name={name || profile.name} src={avatar} size="large" /><div className="space-y-2"><input ref={fileRef} className="sr-only" type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => chooseAvatar(event.target.files?.[0])} /><Button type="button" variant="outline" onClick={() => fileRef.current?.click()}><Camera />Выбрать фото</Button>{avatar && <Button type="button" variant="ghost" onClick={() => setAvatar("")}><Trash2 />Удалить</Button>}<p className="text-xs text-muted-foreground">PNG, JPEG или WebP, до 1 МБ.</p></div></div><div className="space-y-2"><Label htmlFor="profile-name">Имя и фамилия</Label><Input id="profile-name" value={name} maxLength={120} onChange={(event) => setName(event.target.value)} /></div></div><DialogFooter><Button variant="outline" onClick={() => setEditOpen(false)}>Отмена</Button><Button disabled={busy || name.trim().length < 2} onClick={() => void saveProfile()}>{busy && <Loader2 className="animate-spin" />}Сохранить</Button></DialogFooter></DialogContent></Dialog>

      <Dialog open={accessOpen} onOpenChange={setAccessOpen}><DialogContent><DialogHeader><DialogTitle>Области доступа</DialogTitle><DialogDescription>Сводка направлений, доступных вашей роли в этой клинике.</DialogDescription></DialogHeader><div className="divide-y rounded-lg border">{profile.accessAreas.map((area) => <div key={area.code} className="flex items-center gap-3 px-4 py-3 text-sm"><span className="flex size-7 items-center justify-center rounded-md bg-muted"><Check className="size-4" /></span><span className="font-medium">{area.label}</span></div>)}</div><DialogFooter><Button onClick={() => setAccessOpen(false)}>Закрыть</Button></DialogFooter></DialogContent></Dialog>

      <Dialog open={passwordOpen} onOpenChange={setPasswordOpen}><DialogContent><DialogHeader><DialogTitle>Изменить пароль</DialogTitle><DialogDescription>После изменения все другие сессии будут завершены.</DialogDescription></DialogHeader><div className="space-y-4"><PasswordField id="current-password" label="Текущий пароль" value={currentPassword} onChange={setCurrentPassword} autoComplete="current-password" /><PasswordField id="new-password" label="Новый пароль" value={newPassword} onChange={setNewPassword} autoComplete="new-password" /><PasswordField id="repeat-password" label="Повторите новый пароль" value={repeatPassword} onChange={setRepeatPassword} autoComplete="new-password" /><p className="text-xs text-muted-foreground">От 8 до 128 символов.</p></div><DialogFooter><Button variant="outline" onClick={() => setPasswordOpen(false)}>Отмена</Button><Button disabled={busy || !currentPassword || newPassword.length < 8 || !repeatPassword} onClick={() => void changePassword()}>{busy && <Loader2 className="animate-spin" />}Изменить пароль</Button></DialogFooter></DialogContent></Dialog>

      <AlertDialog open={revokeOpen} onOpenChange={setRevokeOpen}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Завершить другие сессии?</AlertDialogTitle><AlertDialogDescription>Все другие браузеры и устройства потеряют доступ. Текущая сессия останется активной.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Отмена</AlertDialogCancel><AlertDialogAction disabled={busy} onClick={(event) => { event.preventDefault(); void revokeSessions(); }}>{busy && <Loader2 className="animate-spin" />}Завершить сессии</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
    </div>
  );
}

function areaWord(count: number) {
  const lastTwo = count % 100;
  const last = count % 10;
  if (lastTwo >= 11 && lastTwo <= 14) return "областей доступа";
  if (last === 1) return "область доступа";
  if (last >= 2 && last <= 4) return "области доступа";
  return "областей доступа";
}

function DetailRow({ icon, label, value, hint, action, tone }: { icon: ReactNode; label: string; value: string; hint?: string; action?: ReactNode; tone?: "success" }) {
  return <div className="grid gap-3 px-5 py-4 sm:grid-cols-[minmax(180px,0.65fr)_minmax(220px,1fr)_auto] sm:items-center"><div className="flex items-center gap-3 text-sm text-muted-foreground"><span className="[&>svg]:size-4">{icon}</span><span>{label}</span></div><div className="min-w-0"><p className={`break-words text-sm font-medium ${tone === "success" ? "text-emerald-700" : ""}`}>{value}</p>{hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}</div>{action && <div className="sm:justify-self-end">{action}</div>}</div>;
}

function PasswordField({ id, label, value, onChange, autoComplete }: { id: string; label: string; value: string; onChange: (value: string) => void; autoComplete: string }) {
  return <div className="space-y-2"><Label htmlFor={id}>{label}</Label><Input id={id} type="password" autoComplete={autoComplete} value={value} maxLength={128} onChange={(event) => onChange(event.target.value)} /></div>;
}
