import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BarChart3, BedDouble, CalendarDays, CreditCard, FileHeart, FlaskConical, Headset, Home, ListTodo, Package, PawPrint, PhoneCall, Search, Settings, Stethoscope, Syringe, User, Users, Wallet, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { safeLabel } from "@/lib/domain-labels";
import { animalTypeLabel } from "@/components/clients/animal-type-data";
import { useAuth } from "@/context/auth-context";

interface SearchResult {
  id: number;
  name: string;
  kind: "client" | "pet" | "appointment" | "task" | "medical" | "invoice" | "nav";
  route: string;
  status?: string;
  phone?: string;
  email?: string;
  chip?: string;
  type?: string;
  owner_name?: string;
  appointment_at?: string;
  task_type?: string;
  amount?: number;
  created_at?: string;
  subtitle?: string;
}

type TabKind = "all" | "nav" | "client" | "pet" | "appointment" | "task" | "medical" | "invoice";

const tabs: Array<{ id: TabKind; label: string }> = [
  { id: "all", label: "Все" },
  { id: "nav", label: "Разделы" },
  { id: "client", label: "Клиенты" },
  { id: "pet", label: "Питомцы" },
  { id: "appointment", label: "Приёмы" },
  { id: "task", label: "Поручения" },
  { id: "medical", label: "Медкарты" },
  { id: "invoice", label: "Счета" },
];

const kindMeta: Record<string, { label: string; icon: typeof User; color: string; bg: string }> = {
  client: { label: "Клиенты", icon: User, color: "text-blue-600", bg: "bg-blue-100" },
  pet: { label: "Питомцы", icon: PawPrint, color: "text-emerald-600", bg: "bg-emerald-100" },
  appointment: { label: "Приёмы", icon: CalendarDays, color: "text-violet-600", bg: "bg-violet-100" },
  task: { label: "Поручения", icon: ListTodo, color: "text-amber-600", bg: "bg-amber-100" },
  medical: { label: "Медкарты", icon: FileHeart, color: "text-rose-600", bg: "bg-rose-100" },
  invoice: { label: "Счета", icon: CreditCard, color: "text-slate-600", bg: "bg-slate-100" },
  nav: { label: "Разделы", icon: Home, color: "text-gray-600", bg: "bg-gray-100" },
};

const kindOrder = ["client", "pet", "appointment", "medical", "task", "invoice"];

const statusLabels: Record<string, string> = {
  planned: "Запланирован",
  confirmed: "Подтверждён",
  completed: "Завершён",
  cancelled: "Отменён",
  no_show: "Неявка",
  in_progress: "В работе",
  new: "Новая",
  overdue: "Просрочена",
  draft: "Черновик",
  paid: "Оплачен",
  unpaid: "Не оплачен",
  partial: "Частично",
};

const navLinks: Array<{ label: string; icon: typeof Home; route: string; permission?: string }> = [
  { label: "Дашборд", icon: Home, route: "/", permission: "dashboard.view" },
  { label: "Регистратура", icon: Headset, route: "/reception", permission: "reception.view" },
  { label: "Клиенты", icon: Users, route: "/clients", permission: "clients.view" },
  { label: "Питомцы", icon: PawPrint, route: "/pets", permission: "pets.view" },
  { label: "Приёмы", icon: CalendarDays, route: "/appointments", permission: "appointments.view" },
  { label: "Медкарты", icon: Stethoscope, route: "/medical-records", permission: "medical_records.view" },
  { label: "Стационар", icon: BedDouble, route: "/inpatient", permission: "inpatient.view" },
  { label: "Лаборатория", icon: FlaskConical, route: "/laboratory", permission: "laboratory.view" },
  { label: "Вакцинации", icon: Syringe, route: "/vaccinations", permission: "vaccinations.view" },
  { label: "Склад", icon: Package, route: "/inventory", permission: "inventory.view" },
  { label: "Поручения", icon: ListTodo, route: "/tasks", permission: "tasks.view" },
  { label: "Телефония", icon: PhoneCall, route: "/telephony", permission: "telephony.view" },
  { label: "Финансы", icon: CreditCard, route: "/billing", permission: "billing.invoices.view" },
  { label: "Зарплата", icon: Wallet, route: "/payroll", permission: "payroll.view" },
  { label: "Отчёты", icon: BarChart3, route: "/reports", permission: "reports.view" },
  { label: "Настройки", icon: Settings, route: "/settings", permission: "clinic_settings.manage" },
];

function Highlight({ text, query }: { text: string; query: string }) {
  if (!query || !text) return <>{text}</>;
  const idx = text.toLowerCase().indexOf(query.toLowerCase());
  if (idx === -1) return <>{text}</>;
  return <>{text.slice(0, idx)}<mark className="bg-yellow-200/70 rounded-sm px-0.5 font-medium">{text.slice(idx, idx + query.length)}</mark>{text.slice(idx + query.length)}</>;
}

function subtitleText(item: SearchResult): string {
  if (item.subtitle) return item.subtitle;
  switch (item.kind) {
    case "client": return [item.phone, item.email].filter(Boolean).join(" · ") || `Клиент #${item.id}`;
    case "pet": return [item.owner_name, item.chip && `чип ${item.chip}`, item.type && animalTypeLabel(item.type)].filter(Boolean).join(" · ") || "Питомец";
    case "appointment": return item.appointment_at ? new Date(item.appointment_at).toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "Приём";
    case "task": return [(item.type || item.task_type) === "call" ? "Звонок" : "Задача", item.status && safeLabel(statusLabels, item.status, item.status)].filter(Boolean).join(" · ");
    case "medical": return [item.status && safeLabel(statusLabels, item.status, item.status), item.created_at && new Date(item.created_at).toLocaleDateString("ru-RU")].filter(Boolean).join(" · ");
    case "invoice": return item.amount != null ? `${item.amount.toLocaleString("ru-RU")} ₽` : "Счёт";
    default: return "";
  }
}

function ResultItem({ item, query, isSelected, onSelect, onHover, idx }: {
  item: SearchResult; query: string; isSelected: boolean; onSelect: () => void; onHover: () => void; idx: number;
}) {
  const meta = kindMeta[item.kind];
  const Icon = meta.icon;
  return (
    <button
      data-idx={idx}
      onClick={onSelect}
      onMouseEnter={onHover}
      className={cn(
        "flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors",
        isSelected ? "bg-accent text-accent-foreground" : "hover:bg-muted/50",
      )}
    >
      <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg", meta.bg, meta.color)}>
        <Icon className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium"><Highlight text={item.name} query={query} /></div>
        <div className="truncate text-xs text-muted-foreground">{subtitleText(item)}</div>
      </div>
      {item.status && (
        <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">{safeLabel(statusLabels, item.status, "Статус не определён")}</span>
      )}
    </button>
  );
}

export function GlobalSearch({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState(0);
  const [activeTab, setActiveTab] = useState<TabKind>("all");
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) { setQuery(""); setResults([]); setSelected(0); setActiveTab("all"); return; }
    setTimeout(() => inputRef.current?.focus(), 50);
  }, [open]);

  const search = useCallback(async (q: string) => {
    if (q.length < 2) { setResults([]); return; }
    setLoading(true);
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`, { credentials: "same-origin" });
      const data = await res.json();
      setResults(data.items || []);
      setSelected(0);
    } catch { setResults([]); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => search(query), 250);
    return () => clearTimeout(timer);
  }, [query, search]);

  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") { e.preventDefault(); onOpenChange(!open); }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [open, onOpenChange]);

  const navigate = (route: string) => {
    onOpenChange(false);
    window.history.pushState({}, "", route);
    window.dispatchEvent(new PopStateEvent("popstate"));
  };

  const { user } = useAuth();
  const userPermissions = user?.permissions;

  const navResults = useMemo<SearchResult[]>(() => {
    if (query.length < 2) return [];
    const q = query.toLowerCase();
    const perms = new Set(userPermissions || []);
    return navLinks
      .filter((l) => (!l.permission || perms.has(l.permission)) && l.label.toLowerCase().includes(q))
      .map((l) => ({
        id: 0,
        name: l.label,
        kind: "nav" as const,
        route: l.route,
        subtitle: "Раздел",
      }));
  }, [query, userPermissions]);

  const filteredSearch = activeTab === "all" ? results : results.filter(r => r.kind === activeTab);
  const showNav = activeTab === "all" || activeTab === "nav";

  const displayItems = useMemo(() => {
    const items: SearchResult[] = [];
    if (showNav) items.push(...navResults);
    items.push(...filteredSearch);
    return items;
  }, [showNav, navResults, filteredSearch]);

  const grouped = useMemo(() => {
    const g: Record<string, SearchResult[]> = {};
    const source = activeTab === "all" ? results : filteredSearch;
    source.forEach(item => { (g[item.kind] = g[item.kind] || []).push(item); });
    return g;
  }, [activeTab, results, filteredSearch]);

  const orderedKinds = kindOrder.filter(k => grouped[k]);
  const showEmpty = query.length >= 2 && !loading && displayItems.length === 0;

  useEffect(() => {
    if (!open) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onOpenChange(false);
      }
    };
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [open, onOpenChange]);

  const onKeydown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); onOpenChange(false); }
    else if (e.key === "ArrowDown") { e.preventDefault(); setSelected(s => Math.min(s + 1, displayItems.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setSelected(s => Math.max(s - 1, 0)); }
    else if (e.key === "Enter" && displayItems[selected]) { navigate(displayItems[selected].route); }
  };

  useEffect(() => {
    if (selected >= 0 && listRef.current) {
      const el = listRef.current.querySelector(`[data-idx="${selected}"]`) as HTMLElement;
      el?.scrollIntoView({ block: "nearest" });
    }
  }, [selected]);

  // Overlay + custom dialog (базовый Dialog ломает layout)
  if (!open) return null;

  let globalIdx = -1;
  const nextIdx = () => ++globalIdx;

  return createPortal(
    <>
      <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm" onClick={() => onOpenChange(false)} />
      <div className="pointer-events-none fixed inset-0 z-50 flex items-start justify-center px-4 pt-[12vh]">
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-label="Поиск по клинике"
          className="pointer-events-auto w-full max-w-[680px] rounded-xl border border-[#E4E7EC] bg-white shadow-xl"
        >
          {/* Search input */}
          <div className="flex items-center gap-3 border-b border-border/60 px-4 py-3.5">
            <Search className="size-5 shrink-0 text-muted-foreground" />
            <input
              ref={inputRef}
              value={query}
              onChange={e => { setQuery(e.target.value); setSelected(0); }}
              onKeyDown={onKeydown}
              placeholder="Найти клиента, питомца, приём, задачу…"
              className="flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted-foreground"
            />
            {loading && <div className="size-4 animate-spin rounded-full border-2 border-muted-foreground border-t-transparent" />}
            <button onClick={() => onOpenChange(false)} className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
              <X className="size-4" />
            </button>
          </div>

          {/* Tabs */}
          <div className="flex items-center gap-0.5 overflow-x-auto border-b border-border/60 px-3 py-1.5">
            {tabs.map(tab => (
              <button
                key={tab.id}
                onClick={() => { setActiveTab(tab.id); setSelected(0); }}
                className={cn(
                  "shrink-0 rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                  activeTab === tab.id ? "bg-muted text-foreground" : "text-muted-foreground hover:bg-muted/50 hover:text-foreground",
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Results */}
          <div ref={listRef} className="max-h-[24rem] overflow-y-auto p-1.5">
            {query.length < 2 ? (
              <div className="flex flex-col items-center gap-2 py-14 text-muted-foreground">
                <Search className="size-8 opacity-20" />
                <p className="text-sm">Введите минимум 2 символа</p>
              </div>
            ) : showEmpty ? (
              <div className="flex flex-col items-center gap-2 py-14 text-muted-foreground">
                <Search className="size-8 opacity-20" />
                <p className="text-sm">Ничего не найдено по «{query}»</p>
              </div>
            ) : (
              <>
                {showNav && navResults.length > 0 && (
                  <div className="mb-1">
                    <div className="flex items-center gap-2 px-2 py-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Разделы</div>
                    {navResults.map(item => (
                      <ResultItem key={item.route} item={item} query={query} isSelected={selected === nextIdx()} idx={globalIdx}
                        onSelect={() => navigate(item.route)} onHover={() => setSelected(globalIdx)} />
                    ))}
                  </div>
                )}
                {orderedKinds.map(kind => {
                  const meta = kindMeta[kind];
                  const items = grouped[kind];
                  const Icon = meta.icon;
                  return (
                    <div key={kind} className="mb-1">
                      <div className="flex items-center gap-2 px-2 py-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        <span className={cn("flex size-4 items-center justify-center rounded", meta.bg, meta.color)}><Icon className="size-2.5" /></span>
                        {meta.label} · {items.length}
                      </div>
                      {items.map(item => (
                        <ResultItem key={`${kind}-${item.id}`} item={item} query={query} isSelected={selected === nextIdx()} idx={globalIdx}
                          onSelect={() => navigate(item.route)} onHover={() => setSelected(globalIdx)} />
                      ))}
                    </div>
                  );
                })}
              </>
            )}
          </div>

          {/* Footer */}
          <div className="flex items-center gap-4 border-t border-border/60 px-4 py-2 text-[11px] text-muted-foreground">
            <span className="flex items-center gap-1"><kbd className="rounded border border-border bg-muted px-1 py-0.5 font-mono text-[10px]">↵</kbd> открыть</span>
            <span className="flex items-center gap-1"><kbd className="rounded border border-border bg-muted px-1 py-0.5 font-mono text-[10px]">Esc</kbd> закрыть</span>
            <span className="flex items-center gap-1"><kbd className="rounded border border-border bg-muted px-1 py-0.5 font-mono text-[10px]">↑↓</kbd> навигация</span>
          </div>
        </div>
      </div>
    </>,
    document.body,
  );
}
