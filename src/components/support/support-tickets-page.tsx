import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { ArrowLeft, Building2, ChevronDown, Loader2, LockKeyhole, MessageSquare, Plus, Search, Send, UserRound } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/auth-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type Ticket = {
  id: number; public_code: string; clinic_name: string; requester_name: string; assigned_name?: string | null;
  category: string; subject: string; status: string; support_level: string; impact: string; priority: string;
  source_path?: string; first_response_due_at: string; resolution_due_at: string; first_responded_at?: string | null;
  last_message_at: string; created_at: string; replies_count?: number;
};
type Message = { id: number; message_type: "reply" | "internal_note"; body: string; created_at: string; author_name: string };

const labels: Record<string, string> = {
  access: "Доступ", incident: "Ошибка в работе", configuration: "Настройка", billing: "Оплата",
  integration: "Интеграция", question: "Вопрос", suggestion: "Предложение",
  new: "Новое", in_progress: "В работе", waiting_customer: "Ждём ответа", resolved: "Решено", closed: "Закрыто",
  l1: "Первая линия", l2: "Вторая линия", l3: "Третья линия",
  one_user: "Один сотрудник", many_users: "Несколько сотрудников", outage: "Работа остановлена", data_risk: "Риск для данных",
  low: "Низкий", normal: "Обычный", high: "Высокий", critical: "Критический",
};
const categories = ["incident", "access", "configuration", "billing", "integration", "question", "suggestion"];
const impacts = ["one_user", "many_users", "outage", "data_risk", "question"];
const statuses = ["new", "in_progress", "waiting_customer", "resolved", "closed"];
const levels = ["l1", "l2", "l3"];
const formatShortDate = (value: string) => new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
const slaText = (value: string) => {
  const minutes = Math.round((new Date(value).getTime() - Date.now()) / 60_000);
  const overdue = minutes < 0;
  const absolute = Math.abs(minutes);
  const text = absolute < 60 ? `${absolute} мин.` : absolute < 1440 ? `${Math.floor(absolute / 60)} ч. ${absolute % 60} мин.` : `${Math.floor(absolute / 1440)} дн.`;
  return { overdue, text: overdue ? `Просрочено на ${text}` : `Осталось ${text}` };
};

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", ...options, headers: { "Content-Type": "application/json", ...(options?.headers || {}) } });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || "Не удалось выполнить запрос");
  return payload;
}

export function SupportTicketsPage({ platform = false }: { platform?: boolean }) {
  const { user } = useAuth();
  const initialId = Number(new URLSearchParams(window.location.search).get("id")) || null;
  const [items, setItems] = useState<Ticket[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(initialId);
  const [details, setDetails] = useState<{ ticket: Ticket; messages: Message[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ category: "incident", impact: "one_user", subject: "", body: "" });
  const [reply, setReply] = useState("");
  const [internal, setInternal] = useState(false);
  const [sending, setSending] = useState(false);
  const [statusFilter, setStatusFilter] = useState("");
  const [levelFilter, setLevelFilter] = useState("");
  const [queueScope, setQueueScope] = useState<"all" | "mine" | "unassigned">("all");
  const [search, setSearch] = useState("");

  const loadList = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const query = platform ? `?${new URLSearchParams({ ...(statusFilter && { status: statusFilter }), ...(levelFilter && { level: levelFilter }) })}` : "";
      const data = await api<{ items: Ticket[] }>(`/api/support/tickets${query}`);
      setItems(data.items);
      setSelectedId((current) => current && data.items.some((item) => item.id === current) ? current : data.items[0]?.id || null);
    } catch (e) { setError(e instanceof Error ? e.message : "Не удалось загрузить обращения"); }
    finally { setLoading(false); }
  }, [levelFilter, platform, statusFilter]);

  const loadDetails = useCallback(async (id: number) => {
    try { setDetails(await api(`/api/support/tickets/${id}`)); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Не удалось открыть обращение"); }
  }, []);

  useEffect(() => { void loadList(); }, [loadList]);
  useEffect(() => { if (selectedId) void loadDetails(selectedId); else setDetails(null); }, [selectedId, loadDetails]);

  const createTicket = async (event: FormEvent) => {
    event.preventDefault(); setCreating(true);
    try {
      const created = await api<Ticket>("/api/support/tickets", { method: "POST", body: JSON.stringify({ ...form, sourcePath: window.location.pathname, sourceVersion: import.meta.env.VITE_APP_VERSION || "web" }) });
      setForm({ category: "incident", impact: "one_user", subject: "", body: "" }); setShowForm(false); await loadList(); setSelectedId(created.id); toast.success("Обращение создано");
    } catch (e) { toast.error(e instanceof Error ? e.message : "Не удалось создать обращение"); }
    finally { setCreating(false); }
  };

  const sendMessage = async () => {
    if (!selectedId || !reply.trim()) return;
    setSending(true);
    try {
      await api(`/api/support/tickets/${selectedId}/messages`, { method: "POST", body: JSON.stringify({ body: reply, internal: platform && internal }) });
      setReply(""); setInternal(false); await Promise.all([loadDetails(selectedId), loadList()]);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Не удалось отправить сообщение"); }
    finally { setSending(false); }
  };

  const updateTicket = async (patch: Record<string, unknown>) => {
    if (!selectedId) return;
    try { await api(`/api/support/tickets/${selectedId}`, { method: "PATCH", body: JSON.stringify(patch) }); await Promise.all([loadDetails(selectedId), loadList()]); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Не удалось обновить обращение"); }
  };

  const ticket = details?.ticket;
  const finished = ticket?.status === "resolved" || ticket?.status === "closed";
  const visibleItems = items.filter((item) => {
    if (queueScope === "mine" && item.assigned_name !== user?.name) return false;
    if (queueScope === "unassigned" && item.assigned_name) return false;
    const query = search.trim().toLocaleLowerCase("ru-RU");
    return !query || `${item.public_code} ${item.subject} ${item.clinic_name} ${item.requester_name}`.toLocaleLowerCase("ru-RU").includes(query);
  });
  const newCount = items.filter((item) => item.status === "new").length;
  const overdueCount = items.filter((item) => !item.first_responded_at && new Date(item.first_response_due_at) < new Date()).length;

  const createPanel = <main className="min-w-0 flex-1 overflow-y-auto bg-muted/20 p-5 sm:p-8"><form onSubmit={createTicket} className="mx-auto grid max-w-2xl gap-5 rounded-2xl border bg-card p-5 shadow-sm sm:p-7"><div><h2 className="text-xl font-semibold">Новое обращение</h2><p className="mt-1 text-sm text-muted-foreground">Расскажите, что произошло. Контекст страницы добавится автоматически.</p></div><div className="grid gap-4 sm:grid-cols-2"><label className="grid gap-1.5 text-sm font-medium">Категория<select className="h-10 rounded-md border bg-background px-3 font-normal" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{categories.map((value) => <option key={value} value={value}>{labels[value]}</option>)}</select></label><label className="grid gap-1.5 text-sm font-medium">Кого затронула проблема<select className="h-10 rounded-md border bg-background px-3 font-normal" value={form.impact} onChange={(e) => setForm({ ...form, impact: e.target.value })}>{impacts.map((value) => <option key={value} value={value}>{labels[value]}</option>)}</select></label></div><label className="grid gap-1.5 text-sm font-medium">Тема<Input maxLength={160} required value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} placeholder="Кратко опишите вопрос" /></label><label className="grid gap-1.5 text-sm font-medium">Описание<textarea className="min-h-40 rounded-md border bg-background p-3 font-normal" maxLength={8000} required value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} placeholder="Что произошло, что ожидали увидеть и как повторить проблему" /></label><div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setShowForm(false)}>Отмена</Button><Button type="submit" disabled={creating}>{creating && <Loader2 className="size-4 animate-spin" />}Создать обращение</Button></div></form></main>;

  return <div className="flex h-full min-h-0 min-w-0 overflow-hidden bg-background">
    <aside className={cn("w-full shrink-0 flex-col border-r bg-card md:w-[300px]", ticket ? "hidden md:flex" : "flex")}>
      <div className="space-y-3 border-b p-4">
        <div className="flex items-center justify-between"><div><h1 className="text-lg font-semibold tracking-tight">{platform ? "Обращения" : "Поддержка"}</h1><p className="text-xs text-muted-foreground">{platform ? "Рабочая очередь поддержки" : "Ваши обращения в Heew"}</p></div><span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary">{items.length}</span></div>
        {!platform && <Button className="w-full" onClick={() => setShowForm(true)}><Plus className="size-4" />Новое обращение</Button>}
        <label className="relative block"><Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" /><Input aria-label="Поиск обращений" className="h-9 pl-9" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Номер, тема или клиника" /></label>
        {platform && <div className="grid grid-cols-3 rounded-lg bg-muted p-1 text-xs">
          {([['all', 'Все'], ['mine', 'Мои'], ['unassigned', 'Без оператора']] as const).map(([value, label]) => <button key={value} type="button" onClick={() => setQueueScope(value)} className={cn("min-h-8 rounded-md px-2 font-medium transition", queueScope === value ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>{label}</button>)}
        </div>}
        {platform && <div className="flex flex-wrap gap-2 text-xs"><button type="button" onClick={() => setStatusFilter(statusFilter === 'new' ? '' : 'new')} className={cn("whitespace-nowrap rounded-full border px-2.5 py-1.5", statusFilter === 'new' && "border-blue-300 bg-blue-50 text-blue-700")}>Новые {newCount}</button><button type="button" className={cn("whitespace-nowrap rounded-full border px-2.5 py-1.5", overdueCount > 0 && "border-red-200 bg-red-50 text-red-700")}>Просрочены {overdueCount}</button><label className="flex items-center whitespace-nowrap rounded-full border px-2.5"><span className="sr-only">Линия</span><select className="max-w-24 bg-transparent py-1.5 outline-none" value={levelFilter} onChange={(e) => setLevelFilter(e.target.value)}><option value="">Все линии</option>{levels.map((value) => <option key={value} value={value}>{labels[value]}</option>)}</select><ChevronDown className="ml-1 size-3" /></label></div>}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">{loading ? <div className="flex h-40 items-center justify-center"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div> : error ? <div className="m-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</div> : visibleItems.length === 0 ? <div className="p-8 text-center text-sm text-muted-foreground">В этой очереди нет обращений</div> : visibleItems.map((item) => {
        const responseSla = slaText(item.first_response_due_at); return <button key={item.id} type="button" onClick={() => setSelectedId(item.id)} className={cn("w-full border-b p-4 text-left transition hover:bg-muted/60", selectedId === item.id && "bg-blue-50/70 shadow-[inset_3px_0_0_0_var(--color-primary)]")}><div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold text-primary">{item.public_code}</span><span className={cn("text-[11px] font-medium", responseSla.overdue ? "text-red-700" : "text-muted-foreground")}>{item.first_responded_at ? labels[item.status] : responseSla.text}</span></div><p className="mt-1.5 line-clamp-2 text-sm font-semibold leading-5">{item.subject}</p><p className="mt-1 truncate text-xs text-muted-foreground">{item.clinic_name} · {item.requester_name}</p><div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground"><span>{labels[item.priority]} приоритет</span><span>{formatShortDate(item.last_message_at)}</span></div></button>;
      })}</div>
    </aside>

    {showForm && !platform ? createPanel : !ticket ? <main className="flex min-w-0 flex-1 items-center justify-center bg-muted/20"><div className="text-center"><MessageSquare className="mx-auto size-8 text-muted-foreground/60" /><p className="mt-3 text-sm font-medium">{items.length ? "Выберите обращение" : "Обращений пока нет"}</p><p className="mt-1 text-xs text-muted-foreground">{items.length ? "Переписка появится здесь" : "Создайте обращение, если потребуется помощь"}</p></div></main> : <>
      <main className="flex min-w-0 flex-1 flex-col bg-muted/20">
        <header className="border-b bg-card px-5 py-4"><Button type="button" size="sm" variant="ghost" className="mb-2 -ml-2 md:hidden" onClick={() => { setSelectedId(null); setDetails(null); }}><ArrowLeft className="size-4" />К очереди</Button><div className="flex flex-wrap items-center gap-2 text-xs"><span className="font-semibold text-primary">{ticket.public_code}</span><span className="rounded-full bg-blue-50 px-2 py-1 font-medium text-blue-700">{labels[ticket.status]}</span>{ticket.priority === 'critical' || ticket.priority === 'high' ? <span className="rounded-full bg-red-50 px-2 py-1 font-medium text-red-700">{labels[ticket.priority]} приоритет</span> : null}</div><h2 className="mt-2 truncate text-xl font-semibold tracking-tight">{ticket.subject}</h2><p className="mt-1 text-sm text-muted-foreground">{ticket.clinic_name} · {ticket.requester_name}</p></header>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">{details?.messages.map((message) => <article key={message.id} className={cn("max-w-[82%]", message.message_type === "internal_note" ? "mx-auto max-w-full" : message.author_name === ticket.requester_name ? "mr-auto" : "ml-auto")}><div className={cn("rounded-2xl border px-4 py-3 shadow-xs", message.message_type === "internal_note" ? "border-amber-200 bg-amber-50" : message.author_name === ticket.requester_name ? "rounded-tl-md bg-card" : "rounded-tr-md border-blue-100 bg-blue-50")}><div className="flex items-center justify-between gap-4 text-xs"><span className="flex items-center gap-1.5 font-medium">{message.message_type === "internal_note" && <LockKeyhole className="size-3.5 text-amber-700" />}{message.author_name}{message.message_type === "internal_note" ? " · внутренняя заметка" : ""}</span><time className="whitespace-nowrap text-muted-foreground">{formatShortDate(message.created_at)}</time></div><p className="mt-2 whitespace-pre-wrap text-sm leading-6">{message.body}</p></div></article>)}</div>
        <footer className="border-t bg-card p-4">{finished ? <p className="rounded-lg bg-muted p-3 text-center text-sm text-muted-foreground">Обращение завершено. Для продолжения потребуется новое обращение.</p> : <>{platform && <div className="mb-2 inline-flex rounded-lg bg-muted p-1 text-xs"><button type="button" onClick={() => setInternal(false)} className={cn("rounded-md px-3 py-1.5 font-medium", !internal ? "bg-background shadow-sm" : "text-muted-foreground")}>Ответ клиенту</button><button type="button" onClick={() => setInternal(true)} className={cn("rounded-md px-3 py-1.5 font-medium", internal ? "bg-amber-50 text-amber-800 shadow-sm" : "text-muted-foreground")}>Внутренняя заметка</button></div>}<textarea aria-label="Сообщение" className={cn("min-h-24 w-full resize-none rounded-xl border p-3 text-sm outline-none focus:ring-2 focus:ring-primary/20", platform && internal ? "border-amber-200 bg-amber-50/60" : "bg-background")} value={reply} onChange={(e) => setReply(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void sendMessage(); } }} placeholder={platform && internal ? "Эту заметку увидит только команда поддержки" : "Напишите сообщение"} /><div className="mt-2 flex items-center justify-between"><span className="text-xs text-muted-foreground">Отправка: Ctrl + Enter</span><Button size="sm" disabled={sending || !reply.trim()} onClick={() => void sendMessage()}>{sending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}Отправить</Button></div></>}</footer>
      </main>

      {platform && <aside className="hidden w-[292px] shrink-0 border-l bg-card p-5 2xl:block">
        <div className="flex items-center justify-between"><h3 className="text-sm font-semibold">Детали обращения</h3><span className="text-xs text-muted-foreground">{labels[ticket.support_level]}</span></div>
        <div className="mt-5 space-y-4"><div className={cn("rounded-xl border p-3", slaText(ticket.first_response_due_at).overdue && !ticket.first_responded_at ? "border-red-200 bg-red-50" : "bg-muted/30")}><p className="text-xs text-muted-foreground">Первый ответ</p><p className={cn("mt-1 text-sm font-semibold", slaText(ticket.first_response_due_at).overdue && !ticket.first_responded_at && "text-red-700")}>{ticket.first_responded_at ? "Ответ отправлен" : slaText(ticket.first_response_due_at).text}</p><p className="mt-1 text-xs text-muted-foreground">до {formatShortDate(ticket.first_response_due_at)}</p></div><div className="rounded-xl border bg-muted/30 p-3"><p className="text-xs text-muted-foreground">Решение</p><p className="mt-1 text-sm font-semibold">{finished ? labels[ticket.status] : slaText(ticket.resolution_due_at).text}</p><p className="mt-1 text-xs text-muted-foreground">до {formatShortDate(ticket.resolution_due_at)}</p></div></div>
        <div className="mt-6 space-y-4 border-t pt-5"><label className="grid gap-1.5 text-xs text-muted-foreground">Статус<select className="h-9 rounded-md border bg-background px-2 text-sm text-foreground" value={ticket.status} disabled={ticket.status === 'closed'} onChange={(e) => void updateTicket({ status: e.target.value })}>{statuses.map((value) => <option key={value} value={value}>{labels[value]}</option>)}</select></label><label className="grid gap-1.5 text-xs text-muted-foreground">Линия поддержки<select className="h-9 rounded-md border bg-background px-2 text-sm text-foreground" value={ticket.support_level} disabled={ticket.status === 'closed'} onChange={(e) => void updateTicket({ level: e.target.value })}>{levels.map((value) => <option key={value} value={value}>{labels[value]}</option>)}</select></label><div><p className="text-xs text-muted-foreground">Ответственный</p><Button className="mt-1.5 w-full justify-start" variant="outline" disabled={ticket.status === 'closed'} onClick={() => void updateTicket({ assignedAccountId: user?.account_id })}><UserRound className="size-4" />{ticket.assigned_name || "Назначить на меня"}</Button></div></div>
        <div className="mt-6 space-y-3 border-t pt-5 text-sm"><div className="flex items-start gap-2"><Building2 className="mt-0.5 size-4 text-muted-foreground" /><div><p className="text-xs text-muted-foreground">Клиника</p><p className="font-medium">{ticket.clinic_name}</p></div></div><div className="flex items-start gap-2"><UserRound className="mt-0.5 size-4 text-muted-foreground" /><div><p className="text-xs text-muted-foreground">Автор</p><p className="font-medium">{ticket.requester_name}</p></div></div><div><p className="text-xs text-muted-foreground">Категория</p><p className="mt-1 font-medium">{labels[ticket.category]}</p></div><div><p className="text-xs text-muted-foreground">Влияние</p><p className="mt-1 font-medium">{labels[ticket.impact]}</p></div>{ticket.source_path && <div><p className="text-xs text-muted-foreground">Страница возникновения</p><p className="mt-1 break-all font-mono text-xs">{ticket.source_path}</p></div>}</div>
      </aside>}
    </>}
  </div>;

}
