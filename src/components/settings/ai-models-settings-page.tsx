import { useEffect, useMemo, useState } from "react";
import { Activity, ArrowDownToLine, ArrowUpFromLine, Coins, Loader2, ShieldCheck, Sparkles, WandSparkles } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/auth-context";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

type UsagePoint = { date: string; inputTokens: number; outputTokens: number; runs: number };
type PurposeUsage = { purpose: string; inputTokens: number; outputTokens: number; runs: number };
type Catalog = {
  settings: { routingMode: "auto" | "manual"; defaultModelId: string | null; monthlyCreditLimit: number; retentionDays: number; enabled: boolean; usedCredits: number };
  usage?: { inputTokens: number; outputTokens: number; runs: number; trend: UsagePoint[]; purposes: PurposeUsage[] };
};
type BuilderKind = "field" | "view" | "workflow" | "object" | "relation";
type BuilderPreview = { id: string; status: string; kind: BuilderKind; proposal: unknown; impact: { creates?: string[]; updates?: string[]; destroys?: string[]; warnings?: string[] } };

const CASES: Array<{ title: string; text: string; kind: BuilderKind }> = [
  { title: "Контроль пациентов с хроническими заболеваниями", text: "Создай представление питомцев с активными хроническими заболеваниями, просроченным контрольным визитом и телефоном владельца для обзвона.", kind: "view" },
  { title: "Напоминание после операции", text: "Подготовь автоматизацию: через два дня после завершённой операции создать задачу врачу проверить состояние питомца и связаться с владельцем.", kind: "workflow" },
  { title: "Поле для оценки боли", text: "Добавь в карточку приёма обязательное поле «Оценка боли» со значениями от 0 до 10 и понятной подсказкой для врача.", kind: "field" },
];
const PURPOSE_LABELS: Record<string, string> = { chat: "Ответы AI", builder: "Конструктор", clinical: "Клинические черновики", transcription: "Распознавание речи", copilot: "Heew AI" };
const KIND_LABELS: Record<BuilderKind, string> = { field: "Поле", view: "Представление", workflow: "Автоматизация", object: "Раздел данных", relation: "Связь данных" };
const number = (value: number) => value.toLocaleString("ru-RU");
const api = async <T,>(url: string, options?: RequestInit): Promise<T> => { const response = await fetch(url, { credentials: "same-origin", ...options }); const payload = await response.json().catch(() => ({})); if (!response.ok) throw new Error(payload.error || "Операция не выполнена"); return payload; };
const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export function AiModelsSettingsPage() {
  const { user } = useAuth();
  const [data, setData] = useState<Catalog | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [builder, setBuilder] = useState("");
  const [builderKind, setBuilderKind] = useState<BuilderKind>("field");
  const [preview, setPreview] = useState<BuilderPreview | null>(null);
  const canManage = Boolean(user?.permissions.includes("ai.manage"));
  const canBuilder = Boolean(user?.permissions.includes("ai.builder"));
  const load = async () => { try { setError(""); setData(await api<Catalog>("/api/ai/catalog")); } catch (caught) { setError(caught instanceof Error ? caught.message : "Ошибка загрузки"); } };
  useEffect(() => { void load(); }, []);
  const run = async (action: () => Promise<void>) => { setBusy(true); try { await action(); } catch (caught) { toast.error(caught instanceof Error ? caught.message : "Ошибка"); } finally { setBusy(false); } };

  if (error) return <Card><CardHeader><CardTitle>Heew AI недоступен</CardTitle><CardDescription>{error}</CardDescription></CardHeader><CardContent><Button onClick={() => void load()}>Повторить</Button></CardContent></Card>;
  if (!data) return <div className="flex min-h-48 items-center justify-center"><Loader2 className="animate-spin" aria-label="Загрузка" /></div>;

  const usage = data.usage || { inputTokens: 0, outputTokens: 0, runs: 0, trend: [], purposes: [] };
  const totalTokens = usage.inputTokens + usage.outputTokens;
  const creditPercent = data.settings.monthlyCreditLimit > 0 ? Math.min(100, Math.round(data.settings.usedCredits / data.settings.monthlyCreditLimit * 100)) : 0;
  return <div className="space-y-6">
    <div><h1 className="text-2xl font-semibold">Heew AI</h1><p className="text-sm text-muted-foreground">Использование AI в вашей клинике и безопасный конструктор рабочих процессов.</p></div>
    <Tabs defaultValue="usage">
      <TabsList className="flex h-auto flex-wrap"><TabsTrigger value="usage">Использование</TabsTrigger>{canBuilder && <TabsTrigger value="builder">Конструктор</TabsTrigger>}{canManage && <TabsTrigger value="settings">Лимиты</TabsTrigger>}</TabsList>
      <TabsContent value="usage" className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard icon={Activity} label="Всего токенов за месяц" value={number(totalTokens)} hint={`${number(usage.runs)} запросов`} />
          <MetricCard icon={ArrowDownToLine} label="Входящие токены" value={number(usage.inputTokens)} hint="Запросы и разрешённый контекст" />
          <MetricCard icon={ArrowUpFromLine} label="Исходящие токены" value={number(usage.outputTokens)} hint="Ответы Heew AI" />
          <MetricCard icon={Coins} label="Внутренние единицы" value={`${number(data.settings.usedCredits)} / ${number(data.settings.monthlyCreditLimit)}`} hint={`Использовано ${creditPercent}% лимита`} />
        </div>
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(280px,1fr)]">
          <Card><CardHeader><CardTitle className="text-base">Токены за последние 14 дней</CardTitle><CardDescription>Входящие и исходящие токены по завершённым запросам.</CardDescription></CardHeader><CardContent><TokenChart points={usage.trend} /></CardContent></Card>
          <Card><CardHeader><CardTitle className="text-base">На что расходуются токены</CardTitle><CardDescription>Распределение за текущий месяц.</CardDescription></CardHeader><CardContent><PurposeBreakdown items={usage.purposes} /></CardContent></Card>
        </div>
      </TabsContent>
      {canBuilder && <TabsContent value="builder" className="space-y-4">
        <Card className="overflow-hidden"><CardHeader className="border-b bg-muted/30"><CardTitle className="flex items-center gap-2"><WandSparkles className="size-5" />Конструктор для клиники</CardTitle><CardDescription>Опишите нужное изменение обычными словами. Heew AI подготовит черновик и покажет последствия — ничего не опубликуется автоматически.</CardDescription></CardHeader><CardContent className="space-y-5 pt-5">
          <div><p className="mb-2 text-sm font-medium">Примеры задач врача и администратора</p><div className="grid gap-2 lg:grid-cols-3">{CASES.map((item) => <button key={item.title} type="button" className="rounded-xl border p-3 text-left transition-colors hover:border-primary/40 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => { setBuilder(item.text); setBuilderKind(item.kind); setPreview(null); }}><span className="text-sm font-medium">{item.title}</span><span className="mt-1 block text-xs leading-5 text-muted-foreground">{item.text}</span></button>)}</div></div>
          <div className="grid gap-4 sm:grid-cols-[220px_1fr]"><div className="space-y-2"><Label>Что создать</Label><Select value={builderKind} onValueChange={(value) => setBuilderKind(String(value) as BuilderKind)}><SelectTrigger><SelectValue>{KIND_LABELS[builderKind]}</SelectValue></SelectTrigger><SelectContent>{Object.entries(KIND_LABELS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select></div><div className="space-y-2"><Label htmlFor="ai-builder-request">Опишите результат</Label><Textarea id="ai-builder-request" value={builder} onChange={(event) => setBuilder(event.target.value)} rows={5} placeholder="Например: покажи пациентов, которым пора на повторный осмотр…" /></div></div>
          <Button disabled={busy || !builder.trim()} onClick={() => void run(async () => setPreview(await api<BuilderPreview>("/api/ai/builder/preview", json("POST", { kind: builderKind, prompt: builder }))))}>{busy ? <Loader2 className="animate-spin" /> : <Sparkles />}Подготовить черновик</Button>
          {preview && <div className="space-y-3 rounded-xl border bg-muted/20 p-4"><div><p className="font-medium">Черновик готов</p><p className="text-sm text-muted-foreground">Тип: {KIND_LABELS[preview.kind]}. Проверьте структуру и последствия перед дальнейшей настройкой.</p></div><pre className="max-h-80 overflow-auto rounded-lg bg-background p-4 text-xs">{JSON.stringify(preview.proposal, null, 2)}</pre>{preview.impact.warnings?.map((warning) => <p key={warning} className="text-sm text-amber-700 dark:text-amber-400">{warning.replace("preview", "черновик").replace("backend", "серверной")}</p>)}<Button variant="outline" disabled={preview.status === "confirmed" || busy} onClick={() => void run(async () => setPreview(await api<BuilderPreview>(`/api/ai/builder/preview/${preview.id}/confirm`, json("POST", {}))))}><ShieldCheck />{preview.status === "confirmed" ? "Черновик подтверждён" : "Подтвердить черновик"}</Button></div>}
        </CardContent></Card>
      </TabsContent>}
      {canManage && <TabsContent value="settings"><Card><CardHeader><CardTitle>Лимиты и хранение</CardTitle><CardDescription>Лимит защищает клинику от неожиданного расхода. Текст AI-запросов очищается по сроку хранения.</CardDescription></CardHeader><CardContent className="grid gap-4 sm:grid-cols-2"><div className="space-y-2"><Label htmlFor="credit-limit">Месячный лимит внутренних единиц</Label><Input id="credit-limit" type="number" min="0" value={data.settings.monthlyCreditLimit} onChange={(event) => setData({ ...data, settings: { ...data.settings, monthlyCreditLimit: Number(event.target.value) } })} /></div><div className="space-y-2"><Label htmlFor="retention">Хранение текста, дней</Label><Input id="retention" type="number" min="1" max="365" value={data.settings.retentionDays} onChange={(event) => setData({ ...data, settings: { ...data.settings, retentionDays: Number(event.target.value) } })} /></div><div className="sm:col-span-2"><Button disabled={busy} onClick={() => void run(async () => { setData(await api<Catalog>("/api/ai/settings", json("PUT", data.settings))); toast.success("Настройки Heew AI сохранены"); })}>Сохранить</Button></div></CardContent></Card></TabsContent>}
    </Tabs>
  </div>;
}

function MetricCard({ icon: Icon, label, value, hint }: { icon: React.ElementType; label: string; value: string; hint: string }) { return <Card><CardHeader className="space-y-3 pb-4"><div className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary"><Icon className="size-4" /></div><div><CardDescription>{label}</CardDescription><CardTitle className="mt-1 text-2xl tabular-nums">{value}</CardTitle><p className="mt-1 text-xs text-muted-foreground">{hint}</p></div></CardHeader></Card>; }

function TokenChart({ points }: { points: UsagePoint[] }) {
  const width = 720, height = 230, padding = 28;
  const max = Math.max(1, ...points.map((point) => point.inputTokens + point.outputTokens));
  const path = useMemo(() => points.map((point, index) => { const x = padding + index * ((width - padding * 2) / Math.max(1, points.length - 1)); const y = height - padding - ((point.inputTokens + point.outputTokens) / max) * (height - padding * 2); return `${index ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`; }).join(" "), [points, max]);
  if (!points.some((point) => point.inputTokens + point.outputTokens > 0)) return <div className="flex h-56 items-center justify-center rounded-lg border border-dashed text-sm text-muted-foreground">Данных пока нет — график появится после первого запроса.</div>;
  return <div><svg className="h-auto w-full" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="График расхода токенов за 14 дней"><defs><linearGradient id="token-area" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="currentColor" stopOpacity="0.24" /><stop offset="1" stopColor="currentColor" stopOpacity="0" /></linearGradient></defs>{[0, .5, 1].map((ratio) => <line key={ratio} x1={padding} x2={width - padding} y1={padding + ratio * (height - padding * 2)} y2={padding + ratio * (height - padding * 2)} className="stroke-border" strokeDasharray="4 6" />)}<path d={`${path} L${width - padding},${height - padding} L${padding},${height - padding} Z`} fill="url(#token-area)" className="text-primary" /><path d={path} fill="none" className="stroke-primary" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />{points.map((point, index) => { const x = padding + index * ((width - padding * 2) / Math.max(1, points.length - 1)); const y = height - padding - ((point.inputTokens + point.outputTokens) / max) * (height - padding * 2); return <circle key={point.date} cx={x} cy={y} r="3.5" className="fill-background stroke-primary" strokeWidth="2"><title>{new Date(`${point.date}T00:00:00`).toLocaleDateString("ru-RU")}: {number(point.inputTokens + point.outputTokens)} токенов</title></circle>; })}</svg><div className="mt-2 flex justify-between text-xs text-muted-foreground"><span>{new Date(`${points[0]?.date}T00:00:00`).toLocaleDateString("ru-RU", { day: "numeric", month: "short" })}</span><span>{new Date(`${points.at(-1)?.date}T00:00:00`).toLocaleDateString("ru-RU", { day: "numeric", month: "short" })}</span></div></div>;
}

function PurposeBreakdown({ items }: { items: PurposeUsage[] }) { const max = Math.max(1, ...items.map((item) => item.inputTokens + item.outputTokens)); if (!items.length) return <div className="flex min-h-48 items-center justify-center text-sm text-muted-foreground">Расходов в этом месяце пока нет.</div>; return <div className="space-y-4">{items.map((item) => { const total = item.inputTokens + item.outputTokens; return <div key={item.purpose}><div className="mb-1.5 flex items-baseline justify-between gap-3"><span className="text-sm font-medium">{PURPOSE_LABELS[item.purpose] || item.purpose}</span><span className="text-xs tabular-nums text-muted-foreground">{number(total)} · {number(item.runs)} запросов</span></div><div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(3, total / max * 100)}%` }} /></div></div>; })}</div>; }
