import { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, CalendarClock, Clock3, Copy, Headphones, Loader2, PhoneCall, PhoneIncoming, PhoneMissed, PhoneOutgoing, RefreshCw, Save, Settings2, Users, Wifi, WifiOff } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/auth-context";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { formatClinicDateTime } from "@/lib/clinic-time";
import { safeLabel } from "@/lib/domain-labels";

interface Employee { id: number; name: string; role: string; extension: string }
interface SettingsData { enabled: boolean; apiKey: string; hasApiSalt: boolean; webhookUrl: string; employees: Employee[] }
interface CallItem {
  id: number; direction: "inbound" | "outbound"; status: string; fromNumber: string; toNumber: string;
  extension: string; employeeName: string; clientId: number | null; clientName: string; taskId: number | null;
  startedAt: string; durationSeconds: number;
}
interface TelephonyDashboard {
  integration: { enabled: boolean; configured: boolean; provider: string };
  metrics: { total: number; inbound: number; outbound: number; answered: number; missed: number; answerRate: number; averageDurationSeconds: number };
  hourly: Array<{ hour: string; inbound: number; outbound: number }>;
  weekly: Array<{ date: string; total: number; missed: number }>;
  staff: Array<{ id: number; name: string; role: string; extension: string; presence: "offline" | "later" | "scheduled" | "calling" | "busy"; shiftStart: string | null; shiftEnd: string | null }>;
  presenceSource: string;
  generatedAt: string;
}

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", ...options });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Ошибка запроса");
  return data;
}

const statusLabels: Record<string, string> = {
  created: "Создан", ringing: "Звонок", connected: "Разговор", completed: "Завершён", missed: "Пропущен", failed: "Ошибка",
};
const roleLabels:Record<string,string>={clinic_owner:"Владелец клиники",doctor:"Врач",administrator:"Администратор",assistant:"Ассистент",manager:"Управляющий"};

export function TelephonyPage({ settingsOnly = false, navigate }: { settingsOnly?: boolean; navigate?: (path: string) => void }) {
  const { user } = useAuth();
  const canManage = user?.permissions.includes("telephony.manage") ?? false;
  const [settings, setSettings] = useState<SettingsData | null>(null);
  const [calls, setCalls] = useState<CallItem[]>([]);
  const [dashboard, setDashboard] = useState<TelephonyDashboard | null>(null);
  const [callFilter, setCallFilter] = useState("all");
  const [apiSalt, setApiSalt] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [settingsData, callsData, dashboardData] = await Promise.all([
        canManage ? api<SettingsData>("/api/telephony/settings") : Promise.resolve(null),
        settingsOnly ? Promise.resolve({ items: [] as CallItem[] }) : api<{ items: CallItem[] }>("/api/telephony/calls"),
        settingsOnly ? Promise.resolve(null) : api<TelephonyDashboard>("/api/telephony/dashboard"),
      ]);
      if (settingsData) setSettings({...settingsData,employees:settingsData.employees.map(item=>({...item,role:roleLabels[item.role]||"Сотрудник клиники"}))});
      setCalls(callsData.items);
      setDashboard(dashboardData);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось загрузить телефонию");
    } finally { setLoading(false); }
  }, [canManage, settingsOnly]);

  useEffect(() => { void load(); }, [load]);
  const filteredCalls = useMemo(() => calls.filter((call) => callFilter === "all" || call.status === callFilter || call.direction === callFilter), [callFilter, calls]);

  const save = async () => {
    if (!settings) return;
    setSaving(true);
    try {
      const result = await api<{ webhookUrl: string }>("/api/telephony/settings", {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled: settings.enabled, apiKey: settings.apiKey, apiSalt,
          extensions: settings.employees.filter((item) => item.extension.trim()).map((item) => ({ membershipId: item.id, extension: item.extension })),
        }),
      });
      setSettings({ ...settings, webhookUrl: result.webhookUrl, hasApiSalt: settings.hasApiSalt || Boolean(apiSalt) });
      setApiSalt("");
      toast.success("Настройки Mango сохранены");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Не удалось сохранить настройки"); }
    finally { setSaving(false); }
  };

  if (loading) return <div className="flex h-64 items-center justify-center"><Loader2 className="animate-spin" /></div>;

  if (settingsOnly) return settings && canManage ? (
    <div className="space-y-4">
      <Card>
        <CardHeader><CardTitle>Mango Office</CardTitle><CardDescription>Клиника подключает собственную виртуальную АТС Mango. Heew не продаёт телефонию и не хранит пароль от кабинета Mango.</CardDescription></CardHeader>
        <CardContent className="space-y-5">
          <div className="flex items-center justify-between rounded-lg border p-4"><div><Label htmlFor="mango-enabled">Интеграция включена</Label><p className="text-xs text-muted-foreground">Звонки станут доступны сотрудникам с внутренним номером.</p></div><Switch id="mango-enabled" checked={settings.enabled} onCheckedChange={(enabled) => setSettings({ ...settings, enabled })} /></div>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2"><Label>Ключ API (vpbx_api_key)</Label><Input value={settings.apiKey} onChange={(event) => setSettings({ ...settings, apiKey: event.target.value })} autoComplete="off" /></div>
            <div className="space-y-2"><Label>Соль API</Label><Input type="password" value={apiSalt} onChange={(event) => setApiSalt(event.target.value)} placeholder={settings.hasApiSalt ? "Сохранена — оставьте пустым без изменений" : "Введите соль API"} autoComplete="new-password" /></div>
          </div>
          <div className="space-y-2"><Label>Адрес для уведомлений Mango</Label><div className="flex gap-2"><Input readOnly value={settings.webhookUrl || "Появится после первого сохранения"} /><Button type="button" variant="outline" size="icon" disabled={!settings.webhookUrl} onClick={() => { void navigator.clipboard.writeText(settings.webhookUrl); toast.success("Адрес скопирован"); }}><Copy /></Button></div><p className="text-xs text-muted-foreground">Укажите этот адрес как внешний callback URL в коннекторе API Mango.</p></div>
          <div className="space-y-2"><Label>Внутренние номера сотрудников</Label><div className="overflow-hidden rounded-lg border divide-y">{settings.employees.map((employee) => <div key={employee.id} className="grid items-center gap-3 p-3 sm:grid-cols-[minmax(180px,1fr)_180px]"><div><div className="text-sm font-medium">{employee.name}</div><div className="text-xs text-muted-foreground">{employee.role}</div></div><Input inputMode="numeric" value={employee.extension} onChange={(event) => setSettings({ ...settings, employees: settings.employees.map((item) => item.id === employee.id ? { ...item, extension: event.target.value.replace(/\D/g, "").slice(0, 12) } : item) })} placeholder="Например, 101" /></div>)}</div></div>
          <Button onClick={save} disabled={saving}>{saving ? <Loader2 className="animate-spin" /> : <Save />}Сохранить</Button>
        </CardContent>
      </Card>
    </div>
  ) : <div className="rounded-lg border p-8 text-sm text-muted-foreground">Настройки телефонии доступны администратору клиники.</div>;

  if (!dashboard) return <div className="rounded-xl border bg-card p-10 text-center text-sm text-muted-foreground">Данные телефонии недоступны</div>;
  const maxHourly = Math.max(1, ...dashboard.hourly.map((item) => item.inbound + item.outbound));
  const maxWeekly = Math.max(1, ...dashboard.weekly.map((item) => item.total));
  const activeStaff = dashboard.staff.filter((item) => ["scheduled", "calling", "busy"].includes(item.presence)).length;

  return (
    <div className="space-y-4">
      <section className="overflow-hidden rounded-2xl border bg-gradient-to-br from-zinc-950 via-zinc-900 to-emerald-950 p-5 text-white shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div><div className="mb-2 flex items-center gap-2 text-xs font-medium text-emerald-300"><Activity className="size-4" />КОММУНИКАЦИОННЫЙ ЦЕНТР</div><h1 className="text-2xl font-semibold tracking-tight">Телефония</h1><p className="mt-1 max-w-2xl text-sm text-zinc-300">Звонки, доступность команды и качество ответа в одном рабочем пространстве.</p></div>
          <div className="flex flex-wrap gap-2">{canManage && <Button variant="secondary" onClick={() => navigate?.("/settings/telephony")}><Settings2 />Настройки Mango</Button>}<Button className="border-white/20 bg-white/10 text-white hover:bg-white/20" variant="outline" onClick={load}><RefreshCw />Обновить</Button></div>
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-white/10 pt-4 text-xs text-zinc-300">
          <span className="flex items-center gap-2">{dashboard.integration.enabled ? <Wifi className="size-4 text-emerald-400" /> : <WifiOff className="size-4 text-amber-400" />}<strong className="text-white">{dashboard.integration.provider}</strong>{dashboard.integration.enabled ? "подключена" : "ожидает подключения"}</span>
          <span className="flex items-center gap-2"><Users className="size-4" />В смене сейчас: <strong className="text-white">{activeStaff}</strong></span>
          <span className="flex items-center gap-2"><CalendarClock className="size-4" />Статусы смен — по графику Heew</span>
        </div>
      </section>

      {!dashboard.integration.configured && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4"><div><div className="text-sm font-semibold text-amber-950">Mango ещё не подключена</div><p className="text-xs text-amber-800">Экран уже работает на данных Heew. После ввода ключей здесь появятся реальные звонки и статусы разговоров.</p></div>{canManage && <Button size="sm" variant="outline" className="border-amber-300 bg-white" onClick={() => navigate?.("/settings/telephony")}>Открыть настройки</Button>}</div>}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard icon={PhoneCall} label="Звонки сегодня" value={dashboard.metrics.total} detail={`${dashboard.metrics.inbound} входящих · ${dashboard.metrics.outbound} исходящих`} tone="emerald" />
        <MetricCard icon={Headphones} label="Принято" value={`${dashboard.metrics.answerRate}%`} detail={`${dashboard.metrics.answered} соединений`} tone="blue" />
        <MetricCard icon={PhoneMissed} label="Пропущено" value={dashboard.metrics.missed} detail={dashboard.metrics.missed ? "Требуют обратного звонка" : "Необработанных нет"} tone={dashboard.metrics.missed ? "red" : "zinc"} />
        <MetricCard icon={Clock3} label="Средний разговор" value={formatDuration(dashboard.metrics.averageDurationSeconds)} detail="Без времени ожидания" tone="violet" />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(320px,0.75fr)]">
        <Card className="overflow-hidden"><CardHeader className="flex-row items-center justify-between"><div><CardTitle className="text-base">Нагрузка сегодня</CardTitle><CardDescription>Входящие и исходящие по часам</CardDescription></div><div className="flex gap-3 text-[11px] text-muted-foreground"><span className="flex items-center gap-1.5"><i className="size-2 rounded-full bg-emerald-500" />Входящие</span><span className="flex items-center gap-1.5"><i className="size-2 rounded-full bg-sky-500" />Исходящие</span></div></CardHeader><CardContent><div className="relative flex h-56 items-end gap-2 border-b border-dashed bg-[repeating-linear-gradient(to_bottom,transparent_0,transparent_54px,rgb(228_228_231/0.7)_55px)] pb-2">{dashboard.metrics.total === 0 && <div className="pointer-events-none absolute inset-x-0 top-20 text-center text-xs text-muted-foreground">График заполнится после первых звонков</div>}{dashboard.hourly.map((item) => <div key={item.hour} className="z-10 flex h-full min-w-0 flex-1 flex-col justify-end gap-1"><div className="flex h-[calc(100%-24px)] items-end justify-center gap-0.5"><div className="w-[38%] rounded-t bg-emerald-500 transition-all" style={{ height: `${item.inbound ? Math.max(8, (item.inbound / maxHourly) * 100) : 2}%` }} title={`Входящие: ${item.inbound}`} /><div className="w-[38%] rounded-t bg-sky-500 transition-all" style={{ height: `${item.outbound ? Math.max(8, (item.outbound / maxHourly) * 100) : 2}%` }} title={`Исходящие: ${item.outbound}`} /></div><div className="truncate text-center text-[10px] text-muted-foreground">{item.hour}</div></div>)}</div></CardContent></Card>

        <Card><CardHeader><CardTitle className="text-base">Команда на линии</CardTitle><CardDescription>Смена Heew и текущие звонки</CardDescription></CardHeader><CardContent className="space-y-2">{dashboard.staff.length === 0 ? <div className="py-10 text-center text-sm text-muted-foreground">Нет сотрудников</div> : dashboard.staff.slice(0, 7).map((employee) => <StaffRow key={employee.id} employee={employee} />)}<p className="pt-2 text-[11px] leading-relaxed text-muted-foreground">Точный статус Mango «На линии / Перерыв / Не беспокоить» включим после подключения API Контакт-центра.</p></CardContent></Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Card><CardHeader><CardTitle className="text-base">Динамика за 7 дней</CardTitle><CardDescription>Объём звонков и доля пропущенных</CardDescription></CardHeader><CardContent><div className="flex h-44 items-end gap-3">{dashboard.weekly.map((item) => <div key={item.date} className="flex h-full min-w-0 flex-1 flex-col justify-end"><div className="relative flex h-[calc(100%-22px)] items-end justify-center"><div className="relative w-full max-w-12 rounded-t-md bg-zinc-200" style={{ height: `${item.total ? Math.max(10, (item.total / maxWeekly) * 100) : 3}%` }}><div className="absolute inset-x-0 bottom-0 rounded-t-md bg-rose-400" style={{ height: `${item.total ? (item.missed / item.total) * 100 : 0}%` }} /></div></div><div className="mt-1 text-center text-[10px] text-muted-foreground">{item.date}</div></div>)}</div><div className="mt-3 flex gap-4 text-[11px] text-muted-foreground"><span className="flex items-center gap-1.5"><i className="size-2 rounded-full bg-zinc-300" />Все звонки</span><span className="flex items-center gap-1.5"><i className="size-2 rounded-full bg-rose-400" />Пропущенные</span></div></CardContent></Card>
        <Card><CardHeader><CardTitle className="text-base">Качество ответа</CardTitle><CardDescription>За текущий день</CardDescription></CardHeader><CardContent className="flex flex-col items-center"><div className="relative grid size-36 place-items-center rounded-full" style={{ background: `conic-gradient(rgb(16 185 129) 0 ${dashboard.metrics.answerRate}%, rgb(244 244 245) ${dashboard.metrics.answerRate}% 100%)` }}><div className="grid size-24 place-items-center rounded-full bg-card text-center"><div><div className="text-2xl font-semibold">{dashboard.metrics.answerRate}%</div><div className="text-[10px] text-muted-foreground">принято</div></div></div></div><div className="mt-4 grid w-full grid-cols-2 gap-2 text-center"><div className="rounded-lg bg-emerald-50 p-2"><div className="font-semibold text-emerald-700">{dashboard.metrics.answered}</div><div className="text-[10px] text-emerald-800">принято</div></div><div className="rounded-lg bg-rose-50 p-2"><div className="font-semibold text-rose-700">{dashboard.metrics.missed}</div><div className="text-[10px] text-rose-800">пропущено</div></div></div></CardContent></Card>
      </div>

      <Card className="overflow-hidden"><CardHeader className="flex-row flex-wrap items-center justify-between gap-3"><div><CardTitle className="text-base">Последние звонки</CardTitle><CardDescription>Клиент, сотрудник, результат и длительность</CardDescription></div><div className="flex rounded-lg bg-muted p-1">{[["all","Все"],["missed","Пропущенные"],["inbound","Входящие"],["outbound","Исходящие"]].map(([key,label]) => <button key={key} onClick={() => setCallFilter(key)} className={`rounded-md px-2.5 py-1 text-xs transition ${callFilter === key ? "bg-card font-medium shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>{label}</button>)}</div></CardHeader><CardContent className="p-0">{filteredCalls.length === 0 ? <div className="p-10 text-center text-sm text-muted-foreground"><PhoneCall className="mx-auto mb-2 size-7 opacity-40" />В этой выборке звонков пока нет</div> : <div className="divide-y">{filteredCalls.slice(0, 30).map((call) => <div key={call.id} className="grid gap-3 px-5 py-3 md:grid-cols-[36px_minmax(200px,1fr)_180px_130px_150px] md:items-center"><div className={`grid size-8 place-items-center rounded-full ${call.status === "missed" ? "bg-rose-100 text-rose-700" : call.direction === "inbound" ? "bg-emerald-100 text-emerald-700" : "bg-sky-100 text-sky-700"}`}>{call.direction === "inbound" ? <PhoneIncoming className="size-4" /> : <PhoneOutgoing className="size-4" />}</div><div><button className="font-medium hover:underline disabled:no-underline" disabled={!call.clientId} onClick={() => call.clientId && navigate?.(`/clients/${call.clientId}`)}>{call.clientName || (call.direction === "inbound" ? call.fromNumber : call.toNumber) || "Неизвестный номер"}</button><div className="text-xs text-muted-foreground">{call.direction === "inbound" ? call.fromNumber : call.toNumber}</div></div><div className="text-sm">{call.employeeName || `Внутренний ${call.extension || "—"}`}</div><div><span className={`rounded-full px-2 py-1 text-[11px] ${call.status === "missed" || call.status === "failed" ? "bg-rose-100 text-rose-700" : "bg-zinc-100 text-zinc-700"}`}>{safeLabel(statusLabels, call.status, "Статус звонка не определён")}</span></div><div className="text-xs text-muted-foreground"><div>{formatClinicDateTime(call.startedAt)}</div><div>{formatDuration(call.durationSeconds)}</div></div></div>)}</div>}</CardContent></Card>
    </div>
  );
}

function formatDuration(seconds: number) { if (!seconds) return "0:00"; const minutes = Math.floor(seconds / 60); return `${minutes}:${String(seconds % 60).padStart(2, "0")}`; }

function MetricCard({ icon: Icon, label, value, detail, tone }: { icon: typeof PhoneCall; label: string; value: number | string; detail: string; tone: "emerald" | "blue" | "red" | "violet" | "zinc" }) {
  const colors = { emerald: "bg-emerald-100 text-emerald-700", blue: "bg-sky-100 text-sky-700", red: "bg-rose-100 text-rose-700", violet: "bg-violet-100 text-violet-700", zinc: "bg-zinc-100 text-zinc-700" };
  return <Card><CardContent className="flex items-center gap-4 p-4"><div className={`grid size-11 shrink-0 place-items-center rounded-xl ${colors[tone]}`}><Icon className="size-5" /></div><div className="min-w-0"><div className="text-xs text-muted-foreground">{label}</div><div className="text-2xl font-semibold tracking-tight">{value}</div><div className="truncate text-[11px] text-muted-foreground">{detail}</div></div></CardContent></Card>;
}

const presenceMeta = { busy: ["Разговаривает", "bg-rose-500", "text-rose-700 bg-rose-50"], calling: ["Идёт вызов", "bg-amber-500", "text-amber-700 bg-amber-50"], scheduled: ["В смене", "bg-emerald-500", "text-emerald-700 bg-emerald-50"], later: ["Смена позже", "bg-sky-400", "text-sky-700 bg-sky-50"], offline: ["Не в смене", "bg-zinc-300", "text-zinc-600 bg-zinc-100"] } as const;
function StaffRow({ employee }: { employee: TelephonyDashboard["staff"][number] }) {
  const meta = presenceMeta[employee.presence];
  const initials = employee.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  return <div className="flex items-center gap-3 rounded-xl border p-2.5"><div className="relative grid size-9 shrink-0 place-items-center rounded-full bg-zinc-900 text-xs font-semibold text-white">{initials}<i className={`absolute -bottom-0.5 -right-0.5 size-3 rounded-full border-2 border-white ${meta[1]}`} /></div><div className="min-w-0 flex-1"><div className="truncate text-sm font-medium">{employee.name}</div><div className="truncate text-[11px] text-muted-foreground">{employee.extension ? `Внутренний ${employee.extension}` : "Номер Mango не назначен"}</div></div><span className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-medium ${meta[2]}`}>{meta[0]}</span></div>;
}
