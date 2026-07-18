import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Mail, MessageSquareText, RefreshCw, RussianRuble, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

type DailyPoint = { day: string; sms: number; email: number; delivered: number; failed: number; cost: number };
type Report = {
  periodDays: number;
  generatedAt: string;
  totals: { total: number; sent: number; delivered: number; failed: number; cost: number; deliveryRate: number | null };
  channels: { sms: number; email: number };
  currency: string;
  daily: DailyPoint[];
  failures: Array<{ id: string; channel: string; providerStatus: string; error: string; queuedAt: string; clientName: string }>;
};

const number = new Intl.NumberFormat("ru-RU");
const money = (value: number, currency: string) => currency === "MULTI" ? number.format(value) : new Intl.NumberFormat("ru-RU", { style: "currency", currency }).format(value);
const shortDate = (value: string) => new Intl.DateTimeFormat("ru-RU", { day: "2-digit", month: "short" }).format(new Date(`${value}T00:00:00Z`));
const dateTime = (value: string) => new Intl.DateTimeFormat("ru-RU", { dateStyle: "short", timeStyle: "short" }).format(new Date(value));

export function UnisenderReportsPage() {
  const [days, setDays] = useState(30);
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const response = await fetch(`/api/communication-integrations/unisender/reports?days=${days}`, { credentials: "same-origin" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Не удалось загрузить отчет UniSender");
      setReport(body);
    } catch (reason) { setReport(null); setError(reason instanceof Error ? reason.message : "Не удалось загрузить отчет"); }
    finally { setLoading(false); }
  }, [days]);
  useEffect(() => { void load(); }, [load]);

  if (loading && !report) return <State title="Загружаем отчет UniSender" description="Собираем доставку и расходы по журналу клиники." />;
  if (error && !report) return <State title="Отчет недоступен" description={error} action={<Button variant="outline" onClick={() => void load()}><RefreshCw className="size-4" />Повторить</Button>} />;
  if (!report) return null;
  return <div className="space-y-4">
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div><h1 className="text-xl font-semibold">Отчеты UniSender</h1><p className="text-sm text-muted-foreground">Доставка и стоимость сервисных сообщений текущей клиники.</p></div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-lg border bg-card p-1" aria-label="Период отчета">{[7,30,90].map((value) => <button key={value} type="button" onClick={() => setDays(value)} className={`rounded-md px-3 py-1.5 text-xs font-medium ${days === value ? "bg-zinc-900 text-white" : "text-muted-foreground hover:bg-muted"}`}>{value} дней</button>)}</div>
        <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}><RefreshCw className={loading ? "size-4 animate-spin" : "size-4"} />Обновить</Button>
      </div>
    </div>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
      <Metric icon={Send} title="Всего" value={number.format(report.totals.total)} note="принято к отправке" />
      <Metric icon={CheckCircle2} title="Доставлено" value={number.format(report.totals.delivered)} note={report.totals.deliveryRate === null ? "нет завершенных доставок" : `${report.totals.deliveryRate}% успешных`} />
      <Metric icon={AlertTriangle} title="Ошибки" value={number.format(report.totals.failed)} note="требуют внимания" danger={report.totals.failed > 0} />
      <Metric icon={RussianRuble} title="Стоимость" value={money(report.totals.cost, report.currency)} note="по данным провайдера" />
      <Metric icon={MessageSquareText} title="В обработке" value={number.format(report.totals.sent)} note="отправлено, статус уточняется" />
    </div>
    {report.totals.total === 0 ? <State title="Отправок пока нет" description={`За последние ${report.periodDays} дней через UniSender не отправлялись сообщения.`} /> : <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(280px,1fr)]">
      <Card><CardHeader><CardTitle className="text-sm">Динамика отправок</CardTitle><CardDescription>SMS и email по дням</CardDescription></CardHeader><CardContent><DailyBars points={report.daily} /></CardContent></Card>
      <Card><CardHeader><CardTitle className="text-sm">Каналы</CardTitle><CardDescription>Распределение за период</CardDescription></CardHeader><CardContent><ChannelShare sms={report.channels.sms} email={report.channels.email} /></CardContent></Card>
    </div>}
    <Card><CardHeader><CardTitle className="text-sm">Последние ошибки</CardTitle><CardDescription>До 20 неуспешных доставок за выбранный период</CardDescription></CardHeader><CardContent>{report.failures.length ? <div className="divide-y">{report.failures.map((item) => <div key={item.id} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:gap-3"><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{item.clientName}</p><p className="text-xs text-muted-foreground">{item.channel.toUpperCase()} · {dateTime(item.queuedAt)}</p></div><p className="text-xs text-destructive">{item.error || item.providerStatus || "Ошибка провайдера"}</p></div>)}</div> : <p className="py-8 text-center text-sm text-muted-foreground">Ошибок за период нет.</p>}</CardContent></Card>
  </div>;
}

function Metric({icon:Icon,title,value,note,danger}:{icon:typeof Send;title:string;value:string;note:string;danger?:boolean}) { return <Card><CardContent className="flex items-center gap-3 p-4"><span className={`rounded-lg p-2 ${danger ? "bg-red-50 text-red-700" : "bg-muted"}`}><Icon className="size-4" /></span><div className="min-w-0"><p className="text-xs text-muted-foreground">{title}</p><p className="truncate text-xl font-semibold">{value}</p><p className="truncate text-xs text-muted-foreground">{note}</p></div></CardContent></Card>; }
function State({title,description,action}:{title:string;description:string;action?:React.ReactNode}) { return <Card><CardContent className="flex min-h-56 flex-col items-center justify-center gap-3 p-6 text-center"><MessageSquareText className="size-8 text-muted-foreground" /><div><p className="font-medium">{title}</p><p className="mt-1 text-sm text-muted-foreground">{description}</p></div>{action}</CardContent></Card>; }

function DailyBars({points}:{points:DailyPoint[]}) {
  const visible = useMemo(() => points.filter((point) => point.sms + point.email > 0), [points]);
  const chart = visible.length ? visible : points.slice(-7), max = Math.max(1, ...chart.map((point) => point.sms + point.email));
  return <div className="flex h-64 items-end gap-1 overflow-x-auto pb-7 pt-2" role="img" aria-label="График отправок UniSender по дням">{chart.map((point) => { const total=point.sms+point.email; return <div key={point.day} className="group relative flex h-full min-w-8 flex-1 items-end justify-center"><div className="flex w-full max-w-10 flex-col-reverse overflow-hidden rounded-t" style={{height:`${Math.max(total ? 8 : 1,(total/max)*100)}%`}} title={`${shortDate(point.day)}: SMS ${point.sms}, email ${point.email}`}><div className="bg-sky-500" style={{height:`${total ? (point.sms/total)*100 : 0}%`}}/><div className="bg-violet-400" style={{height:`${total ? (point.email/total)*100 : 0}%`}}/></div><span className="absolute top-full mt-2 text-[10px] text-muted-foreground">{shortDate(point.day).replace(" ", "\u00a0")}</span></div>; })}</div>;
}
function ChannelShare({sms,email}:{sms:number;email:number}) { const total=sms+email,smsShare=total?Math.round(sms/total*100):0; return <div className="space-y-5"><div className="mx-auto size-40 rounded-full p-7" style={{background:`conic-gradient(#0ea5e9 0 ${smsShare}%, #a78bfa ${smsShare}% 100%)`}}><div className="flex size-full items-center justify-center rounded-full bg-card"><div className="text-center"><p className="text-2xl font-semibold">{number.format(total)}</p><p className="text-xs text-muted-foreground">сообщений</p></div></div></div><div className="grid grid-cols-2 gap-3"><Channel icon={MessageSquareText} color="bg-sky-500" label="SMS" value={sms} /><Channel icon={Mail} color="bg-violet-400" label="Email" value={email} /></div></div>; }
function Channel({icon:Icon,color,label,value}:{icon:typeof Mail;color:string;label:string;value:number}) { return <div className="rounded-lg border p-3"><div className="flex items-center gap-2 text-xs text-muted-foreground"><span className={`size-2 rounded-full ${color}`} /><Icon className="size-3" />{label}</div><p className="mt-1 text-lg font-semibold">{number.format(value)}</p></div>; }
