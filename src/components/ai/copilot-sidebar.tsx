import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AlertCircle,
  ArrowUp,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronRight,
  Compass,
  Expand,
  Flag,
  Loader2,
  Mic,
  MicOff,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShieldX,
  Sparkles,
  ThumbsUp,
  Trash2,
  WifiOff,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { format } from "date-fns";
import { ru } from "date-fns/locale";
import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  CatalogPicker,
  type CatalogType,
} from "@/components/pets/pet-anamnesis-editor";
import { cn } from "@/lib/utils";

function assistantInline(text: string) {
  return text.split(/(\*\*[^*]+?\*\*|\[\[record:[^\]]+\]\])/g).map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={index} className="font-semibold">
          {part.slice(2, -2)}
        </strong>
      );
    }
    const record = part.match(/^\[\[record:([^:\]]+):([^:\]]+):([^\]]*)\]\]$/);
    if (record) {
      const [, objectName, id, label] = record;
      const meta = SOURCE_META[objectName];
      const href = meta?.href?.(id);
      const caption = label || meta?.label || id;
      if (href) {
        return (
          <a key={index} href={href} className="font-medium text-[#0F766E] underline-offset-2 hover:underline">
            {caption}
          </a>
        );
      }
      return <span key={index} className="font-medium">{caption}</span>;
    }
    return <span key={index}>{part}</span>;
  });
}

function isTableSeparator(line: string) {
  return /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line);
}

function isTableLine(line: string) {
  return /^\s*\|/.test(line);
}

function tableCells(line: string) {
  let raw = line.trim();
  if (raw.startsWith("|")) raw = raw.slice(1);
  if (raw.endsWith("|")) raw = raw.slice(0, -1);
  return raw.split("|").map((cell) => cell.trim());
}

function markdownTable(lines: string[]) {
  const content = lines.filter((line) => line.trim() && !isTableSeparator(line));
  if (content.length < 2) return null;
  const width = tableCells(content[0]).length;
  if (width < 2) return null;
  const rows: string[][] = [];
  for (const line of content) {
    const cells = tableCells(line);
    const previous = rows[rows.length - 1];
    if (previous && previous.length < width) {
      previous.push(...cells);
      if (previous.length > width) previous.length = width;
      continue;
    }
    rows.push(cells.slice(0, width));
  }
  const body = rows.slice(1).filter((row) => row.some((cell) => cell));
  if (!body.length) return null;
  return { head: rows[0], body: body.map((row) => Array.from({ length: width }, (_, index) => row[index] || "")) };
}

function AssistantTable({ head, body }: { head: string[]; body: string[][] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-[#e6e8ee]">
      <table className="w-full border-collapse text-left text-[12px]">
        <thead className="bg-[#f6f7f9] text-[#5c6370]">
          <tr>
            {head.map((cell, cellIndex) => (
              <th key={cellIndex} className="whitespace-normal px-2.5 py-1.5 font-medium">{assistantInline(cell)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {body.map((row, rowIndex) => (
            <tr key={rowIndex} className="border-t border-[#e6e8ee]">
              {row.map((cell, cellIndex) => (
                <td key={cellIndex} className="whitespace-normal px-2.5 py-1.5 align-top">{assistantInline(cell)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AssistantMessage({ text }: { text: string }) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let index = 0;
  let key = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) {
      index += 1;
      continue;
    }
    const heading = line.match(/^(#{1,4})\s+(.+?)\s*#*$/);
    if (heading) {
      const level = heading[1].length;
      const className = level <= 2
        ? "text-[15px] font-semibold tracking-[-0.01em] text-[#111318]"
        : "text-[13.5px] font-semibold text-[#111318]";
      const Tag = level <= 2 ? "h3" : "h4";
      blocks.push(<Tag key={key} className={className}>{assistantInline(heading[2])}</Tag>);
      key += 1;
      index += 1;
      continue;
    }
    if (isTableLine(line)) {
      const tableLines: string[] = [];
      while (index < lines.length && (isTableLine(lines[index]) || isTableSeparator(lines[index]))) {
        tableLines.push(lines[index]);
        index += 1;
      }
      const table = markdownTable(tableLines);
      if (table) {
        blocks.push(<AssistantTable key={key} head={table.head} body={table.body} />);
        key += 1;
        continue;
      }
      blocks.push(
        <p key={key} className="whitespace-pre-wrap">{assistantInline(tableLines.join("\n"))}</p>,
      );
      key += 1;
      continue;
    }
    if (/^\s*(?:[-*]|\d+\.)\s+/.test(line)) {
      const items: string[] = [];
      while (index < lines.length && /^\s*(?:[-*]|\d+\.)\s+/.test(lines[index])) {
        items.push(lines[index].replace(/^\s*(?:[-*]|\d+\.)\s+/, ""));
        index += 1;
      }
      blocks.push(
        <ul key={key} className="list-disc space-y-1 pl-4">
          {items.map((item, itemIndex) => <li key={itemIndex}>{assistantInline(item)}</li>)}
        </ul>,
      );
      key += 1;
      continue;
    }
    const paragraph: string[] = [];
    while (
      index < lines.length
      && lines[index].trim()
      && !/^(#{1,4})\s+/.test(lines[index])
      && !isTableLine(lines[index])
      && !/^\s*(?:[-*]|\d+\.)\s+/.test(lines[index])
    ) {
      paragraph.push(lines[index]);
      index += 1;
    }
    blocks.push(
      <p key={key} className="whitespace-pre-wrap">
        {assistantInline(paragraph.join("\n"))}
      </p>,
    );
    key += 1;
  }
  return <div className="space-y-2.5 text-[13.5px] leading-relaxed text-[#111318]">{blocks}</div>;
}
type Candidate = {
  entity: string;
  id: number | string;
  label: string;
  secondary: string;
  confidence: number;
  reason: string;
  href: string;
};
type Command = {
  id: string;
  type: string;
  values: Record<string, unknown>;
  diff: Array<{ field: string; before: unknown; after: unknown }>;
  risk: string;
};
type Proposal = {
  id: string;
  status: string;
  commands: Command[];
  requiresConfirmation: boolean;
  results?: Array<{ type: string; id: string | number; href?: string }>;
};
type SlotOption = {
  branchId: number;
  branchName?: string;
  doctorId: number;
  doctorName?: string;
  appointmentAt: string;
  durationMinutes?: number;
};
type Card = {
  kind: string;
  title: string;
  message?: string;
  items?: string[];
  candidates?: Candidate[];
  proposal?: Proposal;
  slots?: SlotOption[];
};
type Message = {
  id: string;
  role: string;
  content: string;
  cards: Card[];
  sources: Array<{
    object: string;
    recordId: number | string;
    fields: string[];
  }>;
};
type Conversation = { id: string; title: string; messages: Message[] };
type ConversationSummary = {
  id: string;
  title: string;
  status: string;
  createdAt: string;
  updatedAt: string;
};

function routeMeta(route: string): { label: string } {
  const clean = (route || "/").split("?")[0];
  if (/^\/pets\/\d+/.test(clean)) return { label: "Карточка питомца" };
  if (/^\/clients\/\d+/.test(clean)) return { label: "Карточка клиента" };
  if (clean.startsWith("/appointments")) return { label: "Расписание" };
  if (clean.startsWith("/medical-records")) return { label: "Медицинские карты" };
  if (clean.startsWith("/clients")) return { label: "Клиенты" };
  if (clean.startsWith("/pets")) return { label: "Питомцы" };
  if (clean.startsWith("/tasks")) return { label: "Задачи" };
  if (clean.startsWith("/billing")) return { label: "Финансы" };
  return { label: clean === "/" ? "Обзор клиники" : "Рабочий экран" };
}

const SOURCE_META: Record<
  string,
  { label: string; href?: (id: number | string) => string }
> = {
  client: { label: "Клиент", href: (id) => `/clients/${id}` },
  clients: { label: "Клиент", href: (id) => `/clients/${id}` },
  pet: { label: "Питомец", href: (id) => `/pets/${id}` },
  pets: { label: "Питомец", href: (id) => `/pets/${id}` },
  appointment: { label: "Приём", href: (id) => `/appointments/${id}` },
  appointments: { label: "Приём", href: (id) => `/appointments/${id}` },
  medical_records: { label: "Медкарта", href: (id) => `/medical-records/${id}` },
  "medical-records": { label: "Медкарта", href: (id) => `/medical-records/${id}` },
  pet_medical_conditions: { label: "Особые отметки пациента" },
  task: { label: "Задача", href: (id) => `/tasks/${id}` },
  tasks: { label: "Задача", href: (id) => `/tasks/${id}` },
  vaccination: { label: "Вакцинация", href: () => "/vaccinations" },
  vaccinations: { label: "Вакцинация", href: () => "/vaccinations" },
  invoice: { label: "Счёт", href: (id) => `/billing?invoiceId=${id}` },
  invoices: { label: "Счёт", href: (id) => `/billing?invoiceId=${id}` },
  payment: { label: "Платёж", href: () => "/billing" },
  payments: { label: "Платёж", href: () => "/billing" },
  medicalRecord: { label: "Медкарта", href: (id) => `/medical-records/${id}` },
  laboratory: { label: "Лаборатория", href: () => "/laboratory" },
  inventory: { label: "Склад", href: () => "/inventory" },
  approved_metrics: { label: "Показатель клиники" },
};

function formatSlotShort(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatTimer(seconds: number) {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...options?.headers },
    ...options,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok)
    throw Object.assign(new Error(payload.error || "Heew AI недоступен"), {
      status: response.status,
    });
  return payload;
}

export function CopilotSidebar({
  route,
  navigate,
  open: controlledOpen,
  onOpenChange,
  hideFloatingTrigger = false,
}: {
  route: string;
  navigate: (path: string) => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  hideFloatingTrigger?: boolean;
}) {
  const [internalOpen, setInternalOpen] = useState(
    () => localStorage.getItem("heew.copilot.open") === "true",
  );
  const open = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setOpen = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      const value = typeof next === "function" ? next(open) : next;
      if (controlledOpen === undefined) setInternalOpen(value);
      onOpenChange?.(value);
    },
    [controlledOpen, onOpenChange, open],
  );
  useEffect(() => {
    const closeHandler = () => setOpen(false);
    const openHandler = (event: Event) => {
      const detail = (event as CustomEvent<{ prompt?: string; autoSend?: boolean }>).detail;
      setOpen(true);
      if (detail?.prompt) {
        setPendingExternalPrompt({ prompt: detail.prompt, autoSend: detail.autoSend });
      }
    };
    window.addEventListener("heew:close-copilot", closeHandler);
    window.addEventListener("heew:open-copilot", openHandler);
    return () => {
      window.removeEventListener("heew:close-copilot", closeHandler);
      window.removeEventListener("heew:open-copilot", openHandler);
    };
  }, [setOpen]);

  const [width, setWidth] = useState(() =>
    Math.min(
      560,
      Math.max(360, Number(localStorage.getItem("heew.copilot.width")) || 420),
    ),
  );
  const [loading, setLoading] = useState(false);
  const [initializing, setInitializing] = useState(false);
  const [error, setError] = useState("");
  const [lastFailedPrompt, setLastFailedPrompt] = useState("");
  const [forbidden, setForbidden] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [history, setHistory] = useState<ConversationSummary[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historySearch, setHistorySearch] = useState("");
  const [contextRecordLabel, setContextRecordLabel] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [confirming, setConfirming] = useState("");
  const [rejecting, setRejecting] = useState("");
  const [draftOpen, setDraftOpen] = useState(false);
  const [pendingExternalPrompt, setPendingExternalPrompt] = useState<{
    prompt: string;
    autoSend?: boolean;
  } | null>(null);
  const [isDesktop, setIsDesktop] = useState(
    () => typeof window !== "undefined" && window.innerWidth >= 640,
  );
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const voiceStreamRef = useRef<MediaStream | null>(null);

  const screenMeta = useMemo(() => routeMeta(route), [route]);

  const groupedHistory = useMemo(() => {
    const q = historySearch.trim().toLocaleLowerCase("ru-RU");
    const filtered = q
      ? history.filter((item) =>
          (item.title || "Диалог").toLocaleLowerCase("ru-RU").includes(q),
        )
      : history;
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startOfYesterday = startOfToday - 86400000;
    const groups: Array<{ label: string; items: ConversationSummary[] }> = [
      { label: "Сегодня", items: [] },
      { label: "Вчера", items: [] },
      { label: "Ранее", items: [] },
    ];
    for (const item of filtered) {
      const ts = new Date(item.updatedAt).getTime();
      if (ts >= startOfToday) groups[0].items.push(item);
      else if (ts >= startOfYesterday) groups[1].items.push(item);
      else groups[2].items.push(item);
    }
    return groups.filter((group) => group.items.length > 0);
  }, [history, historySearch]);

  useEffect(() => {
    const onResize = () => setIsDesktop(window.innerWidth >= 640);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    setContextRecordLabel(null);
    if (!open || forbidden) return;
    const clean = (route || "/").split("?")[0];
    if (!/^\/(clients|pets|appointments|medical-records|tasks)\/\d+/.test(clean)) return;
    let cancelled = false;
    api<{ recordLabel?: string | null }>(
      `/api/ai/copilot/context?route=${encodeURIComponent(clean)}`,
    )
      .then((res) => {
        if (!cancelled && res.recordLabel) setContextRecordLabel(res.recordLabel);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [route, open, forbidden]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (draftOpen) return;
      if (historyOpen) {
        event.stopPropagation();
        setHistoryOpen(false);
        return;
      }
      setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, historyOpen, draftOpen, setOpen]);

  useEffect(() => {
    localStorage.setItem("heew.copilot.open", String(open));
  }, [open]);

  useEffect(() => {
    localStorage.setItem("heew.copilot.width", String(width));
  }, [width]);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  useEffect(() => {
    if (!recording) {
      setRecordSeconds(0);
      return;
    }
    const timer = window.setInterval(() => {
      setRecordSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [recording]);

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [conversation?.messages.length, loading]);

  useEffect(() => {
    const composer = composerRef.current;
    if (!composer) return;
    composer.style.height = "auto";
    composer.style.height = `${Math.min(168, Math.max(54, composer.scrollHeight))}px`;
    composer.style.overflowY = composer.scrollHeight > 168 ? "auto" : "hidden";
  }, [text]);

  const startConversation = useCallback(async () => {
    setInitializing(true);
    setError("");
    setLastFailedPrompt("");
    try {
      const result = await api<{ conversation: Conversation }>(
        "/api/ai/copilot/conversations",
        {
          method: "POST",
          body: JSON.stringify({ route, title: "Новый диалог" }),
        },
      );
      setConversation(result.conversation);
      setHistory((current) => [
        {
          id: result.conversation.id,
          title: result.conversation.title,
          status: "active",
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        ...current.filter((item) => item.id !== result.conversation.id),
      ]);
      setHistoryOpen(false);
    } catch (caught) {
      const status = (caught as { status?: number }).status;
      setForbidden(status === 403);
      setError(caught instanceof Error ? caught.message : "Heew AI недоступен");
    } finally {
      setInitializing(false);
    }
  }, [route]);

  const restoreConversation = useCallback(async () => {
    setInitializing(true);
    setError("");
    try {
      const list = await api<{ items: ConversationSummary[] }>(
        "/api/ai/copilot/conversations",
      );
      const activeItems = list.items.filter((item) => item.status === "active");
      setHistory(activeItems);
      if (activeItems[0]) {
        const result = await api<{ conversation: Conversation }>(
          `/api/ai/copilot/conversations/${activeItems[0].id}`,
        );
        setConversation(result.conversation);
      } else {
        const result = await api<{ conversation: Conversation }>(
          "/api/ai/copilot/conversations",
          {
            method: "POST",
            body: JSON.stringify({ route, title: "Новый диалог" }),
          },
        );
        setConversation(result.conversation);
        setHistory([
          {
            id: result.conversation.id,
            title: result.conversation.title,
            status: "active",
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        ]);
      }
    } catch (caught) {
      const status = (caught as { status?: number }).status;
      setForbidden(status === 403);
      setError(caught instanceof Error ? caught.message : "Heew AI недоступен");
    } finally {
      setInitializing(false);
    }
  }, [route]);

  useEffect(() => {
    if (open && !conversation && !initializing && !forbidden)
      void restoreConversation();
  }, [open, conversation, initializing, forbidden, restoreConversation]);

  const sendTextRef = useRef<(overrideText?: string) => Promise<void>>(null);

  useEffect(() => {
    if (!open || !pendingExternalPrompt || forbidden) return;
    if (pendingExternalPrompt.autoSend) {
      if (!conversation || loading || !online) return;
      const toSend = pendingExternalPrompt.prompt;
      setPendingExternalPrompt(null);
      void sendTextRef.current?.(toSend);
    } else {
      setText(pendingExternalPrompt.prompt);
      setPendingExternalPrompt(null);
      window.setTimeout(() => composerRef.current?.focus(), 60);
    }
  }, [open, pendingExternalPrompt, conversation, loading, online, forbidden]);

  const isLocalMode = useMemo(() => {
    const lastAssistant = [...(conversation?.messages || [])]
      .reverse()
      .find((m) => m.role === "assistant");
    return Boolean(lastAssistant?.cards?.some((c) => c.kind === "degraded"));
  }, [conversation?.messages]);

  const openConversation = async (id: string) => {
    if (id === conversation?.id) {
      setHistoryOpen(false);
      return;
    }
    setInitializing(true);
    setError("");
    setLastFailedPrompt("");
    try {
      const result = await api<{ conversation: Conversation }>(
        `/api/ai/copilot/conversations/${id}`,
      );
      setConversation(result.conversation);
      setHistoryOpen(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Диалог не открылся");
    } finally {
      setInitializing(false);
    }
  };

  const archiveConversation = async (id: string, event: React.MouseEvent) => {
    event.stopPropagation();
    try {
      await api(`/api/ai/copilot/conversations/${id}`, { method: "DELETE" });
      const remaining = history.filter((item) => item.id !== id);
      setHistory(remaining);
      toast.success("Диалог скрыт из истории");
      if (conversation?.id === id) {
        if (remaining[0]) {
          await openConversation(remaining[0].id);
        } else {
          await startConversation();
        }
      }
    } catch (caught) {
      toast.error(
        caught instanceof Error ? caught.message : "Не удалось удалить диалог",
      );
    }
  };

  const sendText = async (overrideText?: string) => {
    const prompt = (overrideText !== undefined ? overrideText : text).trim();
    if (!prompt || !conversation || loading || !online) return;
    const isFirstMessage = conversation.messages.length === 0;
    if (overrideText === undefined) setText("");
    setLoading(true);
    setError("");
    setLastFailedPrompt("");
    const optimisticId = crypto.randomUUID();
    setConversation((current) =>
      current
        ? {
            ...current,
            messages: [
              ...(current.messages || []),
              {
                id: optimisticId,
                role: "user",
                content: prompt,
                cards: [],
                sources: [],
              },
            ],
          }
        : current,
    );
    try {
      const result = await api<{
        message: Message;
        context?: { recordLabel?: string | null };
      }>(`/api/ai/copilot/conversations/${conversation.id}/messages`, {
        method: "POST",
        body: JSON.stringify({ text: prompt, route }),
      });
      if (result.context?.recordLabel) {
        setContextRecordLabel(result.context.recordLabel);
      }
      setConversation((current) =>
        current
          ? { ...current, messages: [...current.messages, result.message] }
          : current,
      );
      setHistory((current) =>
        current.map((item) =>
          item.id === conversation.id
            ? {
                ...item,
                title: isFirstMessage ? prompt.slice(0, 60) : item.title,
                updatedAt: new Date().toISOString(),
              }
            : item,
        ),
      );
      if (isFirstMessage)
        setConversation((current) =>
          current ? { ...current, title: prompt.slice(0, 60) } : current,
        );
    } catch (caught) {
      setLastFailedPrompt(prompt);
      setConversation((current) =>
        current
          ? {
              ...current,
              messages: current.messages.filter((m) => m.id !== optimisticId),
            }
          : current,
      );
      setError(
        caught instanceof Error
          ? caught.message
          : "Не удалось отправить запрос",
      );
    } finally {
      setLoading(false);
    }
  };
  sendTextRef.current = sendText;

  const confirm = async (proposal: Proposal) => {
    if (!conversation) return;
    setConfirming(proposal.id);
    try {
      const result = await api<{
        results: Array<{
          type: string;
          id: string | number;
          href?: string;
        }>;
      }>(`/api/ai/copilot/proposals/${proposal.id}/confirm`, {
        method: "POST",
        headers: { "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({ commands: proposal.commands }),
      });
      toast.success("Изменения применены");
      const href = result.results.find((item) => item.href)?.href;
      if (href) navigate(href);
      setConversation((current) =>
        current
          ? {
              ...current,
              messages: current.messages.map((message) => ({
                ...message,
                cards: message.cards.map((card) =>
                  card.proposal?.id === proposal.id
                    ? {
                        ...card,
                        title: "Выполнено",
                        proposal: {
                          ...proposal,
                          status: "confirmed",
                          results: result.results,
                        },
                      }
                    : card,
                ),
              })),
            }
          : current,
      );
    } catch (caught) {
      toast.error(
        caught instanceof Error ? caught.message : "Действие не выполнено",
      );
    } finally {
      setConfirming("");
    }
  };

  const rejectProposal = async (proposal: Proposal) => {
    if (!conversation) return;
    setRejecting(proposal.id);
    try {
      await api(`/api/ai/copilot/proposals/${proposal.id}/reject`, {
        method: "POST",
        body: JSON.stringify({ reason: "Отклонено пользователем" }),
      });
      toast.success("Предложение отклонено");
      setConversation((current) =>
        current
          ? {
              ...current,
              messages: current.messages.map((message) => ({
                ...message,
                cards: message.cards.map((card) =>
                  card.proposal?.id === proposal.id
                    ? {
                        ...card,
                        title: "Отклонено",
                        proposal: { ...proposal, status: "rejected" },
                      }
                    : card,
                ),
              })),
            }
          : current,
      );
    } catch (caught) {
      toast.error(
        caught instanceof Error ? caught.message : "Не удалось отклонить",
      );
    } finally {
      setRejecting("");
    }
  };

  const browserVoiceFallback = () => {
    const SpeechRecognition =
      (
        window as unknown as {
          SpeechRecognition?: new () => any;
          webkitSpeechRecognition?: new () => any;
        }
      ).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => any })
        .webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setError(
        "Голосовой ввод недоступен в этом браузере. Введите сведения текстом.",
      );
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = "ru-RU";
    recognition.interimResults = false;
    recognition.onresult = async (event: any) => {
      const transcript = String(event.results?.[0]?.[0]?.transcript || "");
      if (!transcript.trim()) return;
      try {
        const result = await api<{ transcript: string }>(
          "/api/ai/copilot/transcriptions",
          {
            method: "POST",
            body: JSON.stringify({ transcript, source: "browser_fallback" }),
          },
        );
        setText(
          (current) => `${current}${current ? " " : ""}${result.transcript}`,
        );
      } catch {
        setText((current) => `${current}${current ? " " : ""}${transcript}`);
      }
    };
    recognition.onerror = () =>
      setError("Не удалось распознать голос. Аудио не сохранено.");
    recognition.onend = () => setRecording(false);
    recognition.start();
    recognitionRef.current = recognition;
    setRecording(true);
  };

  const startVoice = async () => {
    setError("");
    if (
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      browserVoiceFallback();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      voiceStreamRef.current = stream;
      const preferred = MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : "audio/ogg";
      const recorder = new MediaRecorder(stream, { mimeType: preferred });
      const chunks: Blob[] = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      recorder.onerror = () => {
        setError("Не удалось записать аудио. Запись удалена.");
        setRecording(false);
        stream.getTracks().forEach((track) => track.stop());
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        setRecording(false);
        const blob = new Blob(chunks, { type: recorder.mimeType || preferred });
        try {
          const bytes = new Uint8Array(await blob.arrayBuffer());
          let binary = "";
          for (let index = 0; index < bytes.length; index += 32768)
            binary += String.fromCharCode(
              ...bytes.subarray(index, index + 32768),
            );
          const result = await api<{ transcript: string }>(
            "/api/ai/copilot/transcriptions",
            {
              method: "POST",
              body: JSON.stringify({
                audioBase64: btoa(binary),
                mimeType: blob.type,
              }),
            },
          );
          setText(
            (current) => `${current}${current ? " " : ""}${result.transcript}`,
          );
        } catch (caught) {
          const msg =
            caught instanceof Error
              ? caught.message
              : "Серверная транскрибация недоступна.";
          toast.info(
            `${msg} Нажмите на микрофон ещё раз для браузерной диктовки.`,
          );
          setError(msg);
        }
      };
      recorder.start();
      recorderRef.current = recorder;
      setRecording(true);
    } catch {
      browserVoiceFallback();
    }
  };

  const stopVoice = () => {
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    else recognitionRef.current?.stop();
    voiceStreamRef.current?.getTracks().forEach((track) => track.stop());
    setRecording(false);
  };

  const resize = (event: React.PointerEvent) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    const startX = event.clientX;
    const startWidth = width;
    const move = (next: PointerEvent) =>
      setWidth(
        Math.min(560, Math.max(360, startWidth + (startX - next.clientX))),
      );
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  if (!open) {
    if (hideFloatingTrigger) return null;
    return (
      <button
        type="button"
        className="fixed bottom-5 right-5 z-40 inline-flex h-10 items-center gap-2 rounded-full border border-[#111318] bg-[#111318] px-4 text-[13px] font-medium text-white shadow-[0_8px_24px_rgba(17,19,24,0.18)] transition-colors hover:bg-[#232732]"
        onClick={() => setOpen(true)}
        aria-label="Открыть Heew AI"
      >
        <Sparkles className="size-4 text-[#5EEAD4]" />
        <span>Heew AI</span>
        <PanelRightOpen className="size-3.5 text-white/70" />
      </button>
    );
  }

  return (
    <aside
      className="fixed inset-0 z-50 flex flex-col border-l border-[#E4E7EC] bg-white text-[#111318] sm:inset-y-0 sm:left-auto"
      style={{ width: isDesktop ? width : undefined }}
      aria-label="Heew AI"
    >
      <button
        type="button"
        className="absolute inset-y-0 -left-1 hidden w-2 cursor-col-resize sm:block"
        aria-label="Изменить ширину Heew AI"
        onPointerDown={resize}
      />

      {/* Single Compact 48px Header with Thread Switcher */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[#EEF0F3] bg-white px-3">
        <button
          type="button"
          onClick={() => {
            setHistorySearch("");
            setHistoryOpen((current) => !current);
          }}
          aria-expanded={historyOpen}
          title="Переключить диалог"
          className="group flex min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-[#F6F7F8]"
        >
          <Sparkles className="size-4 shrink-0 text-[#0F766E]" />
          <span
            className="truncate text-[13.5px] font-semibold tracking-[-0.015em] text-[#111318]"
            style={{ fontFamily: "var(--font-heading)" }}
          >
            {historyOpen
              ? "Все диалоги"
              : conversation?.title &&
                  !["Новый диалог", "Новый разговор"].includes(conversation.title)
                ? conversation.title
                : "Heew AI"}
          </span>
          <ChevronDown
            className={cn(
              "size-3.5 shrink-0 text-[#868C98] transition-transform group-hover:text-[#111318]",
              historyOpen && "rotate-180 text-[#111318]",
            )}
          />
        </button>

        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            className="inline-flex size-8 items-center justify-center rounded-lg text-[#525866] transition-colors hover:bg-[#F3F4F6] hover:text-[#111318]"
            aria-label="Новый диалог"
            title="Новый диалог"
            onClick={startConversation}
          >
            <Plus className="size-4" />
          </button>
          <button
            type="button"
            className="inline-flex size-8 items-center justify-center rounded-lg text-[#525866] transition-colors hover:bg-[#F3F4F6] hover:text-[#111318]"
            aria-label="Свернуть Heew AI"
            title="Свернуть (Ctrl+J)"
            onClick={() => setOpen(false)}
          >
            <PanelRightClose className="size-4" />
          </button>
        </div>
      </header>

      {/* Full-Panel Threads View OR Active Chat Stream */}
      {historyOpen ? (
        <div className="flex min-h-0 flex-1 flex-col bg-white">
          <div className="shrink-0 px-3.5 pb-2 pt-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[#98A2B3]" />
              <input
                type="text"
                value={historySearch}
                onChange={(event) => setHistorySearch(event.target.value)}
                placeholder="Поиск по диалогам…"
                aria-label="Поиск по диалогам"
                className="h-8 w-full rounded-lg bg-[#F6F7F8] pl-8 pr-3 text-[12.5px] text-[#111318] placeholder:text-[#98A2B3] focus:bg-[#F3F4F6] focus:outline-none"
              />
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
            {groupedHistory.length === 0 ? (
              <p className="px-3 py-10 text-center text-[12.5px] text-[#868C98]">
                {historySearch.trim()
                  ? "Ничего не найдено"
                  : "Сохранённых диалогов пока нет"}
              </p>
            ) : (
              <div className="space-y-4">
                {groupedHistory.map((group) => (
                  <div key={group.label}>
                    <p className="px-2.5 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#868C98]">
                      {group.label}
                    </p>
                    <div className="space-y-0.5">
                      {group.items.map((item) => (
                        <div
                          key={item.id}
                          className={cn(
                            "group flex items-center gap-1 rounded-lg px-2.5 py-2 transition-colors hover:bg-[#F6F7F8]",
                            item.id === conversation?.id && "bg-[#F3F4F6]",
                          )}
                        >
                          <button
                            type="button"
                            className="min-w-0 flex-1 text-left"
                            onClick={() => void openConversation(item.id)}
                          >
                            <span className="block truncate text-[13px] font-medium text-[#111318]">
                              {item.title || "Диалог"}
                            </span>
                            <span className="mt-0.5 block text-[11px] text-[#868C98]">
                              {new Date(item.updatedAt).toLocaleTimeString(
                                "ru-RU",
                                { hour: "2-digit", minute: "2-digit" },
                              )}
                            </span>
                          </button>
                          <button
                            type="button"
                            aria-label="Удалить диалог"
                            title="Скрыть диалог"
                            onClick={(event) =>
                              void archiveConversation(item.id, event)
                            }
                            className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-[#868C98] opacity-0 transition-opacity hover:bg-[#E4E7EC]/60 hover:text-[#B42318] group-hover:opacity-100 focus-visible:opacity-100"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div
          ref={scrollRef}
          className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4"
        >
        {!online && (
          <State
            icon={WifiOff}
            title="Нет подключения к сети"
            text="Черновик сохранится в поле ввода. Отправка возобновится после восстановления связи."
          />
        )}
        {forbidden ? (
          <State
            icon={ShieldX}
            title="Heew AI недоступен"
            text="У вашей роли нет разрешения на работу с AI-ассистентом."
          />
        ) : error && !conversation ? (
          <State
            icon={AlertCircle}
            title="Не удалось открыть Heew AI"
            text={error}
            action={
              <button
                type="button"
                onClick={startConversation}
                className="inline-flex h-8 items-center justify-center rounded-lg border border-[#E4E7EC] bg-white px-3 text-[12.5px] font-medium text-[#111318] transition-colors hover:border-[#CFD5DF] hover:bg-[#FAFBFB]"
              >
                Повторить
              </button>
            }
          />
        ) : !conversation && initializing ? (
          <State icon={Loader2} title="Подключаю Heew AI…" text="" spin />
        ) : conversation?.messages?.length === 0 ? (
          <div className="space-y-5 py-2">
            <div>
              <h3
                className="text-[16px] font-semibold tracking-[-0.02em] text-[#111318]"
                style={{ fontFamily: "var(--font-heading)" }}
              >
                Чем помочь?
              </h3>
              <p className="mt-1 text-[12.5px] leading-relaxed text-[#525866]">
                Спросите своими словами. Ассистент сам смотрит записи, которые
                доступны вашей роли, и отвечает только по ним. Изменение
                карточки выполняется после вашего подтверждения.
              </p>
            </div>

          </div>
        ) : null}

        {conversation?.messages?.map((message) => (
          <div
            key={message.id}
            className={cn(
              "space-y-3",
              message.role === "user" && "flex flex-col items-end",
            )}
          >
            {message.role === "user" ? (
              <div className="max-w-[88%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-[#F3F4F6] px-3.5 py-2.5 text-[13px] leading-relaxed text-[#111318]">
                {message.content}
              </div>
            ) : (
              <div className="w-full space-y-3">
                {message.content && <AssistantMessage text={message.content} />}

                {message.cards
                  .filter(
                    (card) =>
                      card.kind !== "diagnostics" && card.kind !== "degraded",
                  )
                  .map((card, index) => {
                    /* Proposal: single clean outer card, hairline dividers inside */
                    if (card.proposal) {
                      return (
                        <div
                          key={`${message.id}-${index}`}
                          className="overflow-hidden rounded-xl border border-[#E4E7EC] bg-white"
                        >
                          <div className="border-b border-[#EEF0F3] px-3.5 py-2.5">
                            <p className="text-[12.5px] font-semibold text-[#111318]">
                              {card.title}
                            </p>
                          </div>
                          <ProposalCard
                            proposal={card.proposal}
                            busy={confirming === card.proposal.id}
                            rejectBusy={rejecting === card.proposal.id}
                            onConfirm={confirm}
                            onReject={rejectProposal}
                          />
                        </div>
                      );
                    }

                    /* Free Slots: micro-label + single flat list */
                    if (card.kind === "slots" && card.slots && card.slots.length > 0) {
                      return (
                        <div key={`${message.id}-${index}`} className="space-y-1.5">
                          <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#868C98]">
                            <CalendarClock className="size-3 text-[#0F766E]" />
                            <span>{card.title}</span>
                          </div>
                          <div className="divide-y divide-[#EEF0F3] overflow-hidden rounded-xl border border-[#EEF0F3] bg-white">
                            {card.slots.map((slot, slotIdx) => (
                              <button
                                key={`${slot.appointmentAt}-${slot.doctorId}-${slotIdx}`}
                                type="button"
                                disabled={loading}
                                onClick={() =>
                                  void sendText(
                                    `Выбираю окно ${formatSlotShort(slot.appointmentAt)}${slot.doctorName ? `, врач ${slot.doctorName}` : ""}${slot.branchName ? `, филиал ${slot.branchName}` : ""}`,
                                  )
                                }
                                className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left transition-colors hover:bg-[#FAFBFB] disabled:opacity-60"
                              >
                                <div className="min-w-0">
                                  <p className="text-[12.5px] font-medium text-[#111318]">
                                    {formatSlotShort(slot.appointmentAt)}
                                  </p>
                                  <p className="truncate text-[11.5px] text-[#525866]">
                                    {[slot.doctorName, slot.branchName]
                                      .filter(Boolean)
                                      .join(" · ") || "Свободное окно"}
                                  </p>
                                </div>
                                <span className="shrink-0 text-[11.5px] font-medium text-[#0F766E]">
                                  Выбрать
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    }

                    /* Found / Ambiguous Candidates: micro-label + single flat list (no box-in-box!) */
                    if (card.candidates && card.candidates.length > 0) {
                      return (
                        <div key={`${message.id}-${index}`} className="space-y-1.5">
                          <p className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#868C98]">
                            {card.title}
                          </p>
                          {card.message && (
                            <p className="text-[12px] text-[#525866]">
                              {card.message}
                            </p>
                          )}
                          <div className="divide-y divide-[#EEF0F3] overflow-hidden rounded-xl border border-[#EEF0F3] bg-white">
                            {card.candidates.map((candidate) => (
                              <button
                                key={`${candidate.entity}-${candidate.id}`}
                                type="button"
                                className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-[#FAFBFB]"
                                onClick={() => navigate(candidate.href)}
                              >
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-[13px] font-medium text-[#111318]">
                                    {candidate.label}
                                  </p>
                                  <p className="truncate text-[11.5px] text-[#525866]">
                                    {candidate.secondary}
                                  </p>
                                </div>
                                <ChevronRight className="size-4 shrink-0 text-[#98A2B3]" />
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    }

                    /* Text / List Cards (plan, summary, proactive, clarification): clean typographic accent block */
                    return (
                      <div
                        key={`${message.id}-${index}`}
                        className={cn(
                          "border-l-2 py-0.5 pl-3",
                          card.kind === "patient_summary"
                            ? "border-[#0F766E]"
                            : "border-[#E4E7EC]",
                        )}
                      >
                        <p className="text-[12px] font-semibold text-[#111318]">
                          {card.title}
                        </p>
                        {card.message && (
                          <p className="mt-0.5 text-[11.5px] leading-snug text-[#525866]">
                            {card.message}
                          </p>
                        )}
                        {card.items && card.items.length > 0 && (
                          <ul className="mt-1.5 space-y-1 text-[12px] text-[#525866]">
                            {card.items.map((item, itemIndex) => (
                              <li
                                key={`${itemIndex}-${item}`}
                                className="flex items-start gap-2"
                              >
                                <span className="mt-1.5 size-1 shrink-0 rounded-full bg-[#98A2B3]" />
                                <span className="min-w-0 leading-snug">
                                  {item}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    );
                  })}

                {/* Quiet Sources & Icon Feedback Row */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {message.sources.length > 0 ? (
                    <details className="text-[11px] text-[#98A2B3]">
                      <summary className="cursor-pointer select-none hover:text-[#111318]">
                        Источники ({message.sources.length})
                      </summary>
                      <div className="mt-1 space-y-0.5 pl-2">
                        {message.sources.map((source) => {
                          const meta = SOURCE_META[source.object];
                          const label = meta ? meta.label : "Запись CRM";
                          const isNumeric = /^\d+$/.test(String(source.recordId));
                          const textLabel = isNumeric
                            ? `${label} №${source.recordId}`
                            : label;
                          const href = meta?.href?.(source.recordId);
                          return href ? (
                            <button
                              key={`${source.object}-${source.recordId}`}
                              type="button"
                              onClick={() => navigate(href)}
                              className="block text-left text-[#0F766E] hover:underline"
                            >
                              {textLabel}
                            </button>
                          ) : (
                            <p key={`${source.object}-${source.recordId}`}>
                              {textLabel}
                            </p>
                          );
                        })}
                      </div>
                    </details>
                  ) : (
                    <span />
                  )}
                  <FeedbackButtons messageId={message.id} />
                </div>
              </div>
            )}
          </div>
        ))}

        {loading && conversation && (
          <div
            className="flex items-center gap-2 py-1 text-[12.5px] text-[#525866]"
            aria-label="Heew AI отвечает"
          >
            <Loader2 className="size-3.5 animate-spin text-[#0F766E]" />
            <span>Проверяю данные клиники и готовлю ответ…</span>
          </div>
        )}

        {error && conversation && (
          <div className="flex items-center justify-between gap-2 rounded-lg bg-[#FEF3F2] px-3 py-2 text-[12px] text-[#B42318]">
            <span className="min-w-0">{error}</span>
            {lastFailedPrompt && (
              <button
                type="button"
                onClick={() => void sendText(lastFailedPrompt)}
                className="inline-flex shrink-0 items-center gap-1 rounded-md bg-white px-2 py-1 text-[11.5px] font-medium text-[#111318] hover:bg-[#FAFBFB]"
              >
                <RotateCcw className="size-3" />
                Повторить
              </button>
            )}
          </div>
        )}
      </div>
      )}

      {/* Composer Footer (hidden while browsing threads) */}
      {!forbidden && !historyOpen && (
        <footer className="shrink-0 border-t border-[#EEF0F3] bg-white px-3.5 pb-2.5 pt-2.5">
          <div className="rounded-xl bg-[#F6F7F8] transition-colors focus-within:bg-white focus-within:ring-1 focus-within:ring-[#111318]/20">
            {/* Context Chip inside Composer (Cursor / Notion AI pattern) */}
            <div className="flex items-center justify-between gap-2 px-3 pt-2 text-[11px]">
              <span className="inline-flex min-w-0 items-center gap-1.5 text-[#525866]">
                <Compass className="size-3 shrink-0 text-[#0F766E]" />
                <span className="truncate font-medium text-[#111318]">
                  {contextRecordLabel
                    ? `${screenMeta.label} · ${contextRecordLabel}`
                    : screenMeta.label}
                </span>
              </span>
              {isLocalMode && (
                <span
                  className="inline-flex shrink-0 items-center gap-1 text-[10.5px] font-medium text-[#B45309]"
                  title="AI-модель не подключена — запросы разбираются локально"
                >
                  <span className="size-1.5 rounded-full bg-[#D97706]" />
                  Локальный режим
                </span>
              )}
            </div>

            <Textarea
              ref={composerRef}
              aria-label="Сообщение Heew AI"
              rows={2}
              value={text}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void sendText();
                }
              }}
              className="min-h-[48px] max-h-[168px] resize-none border-0 bg-transparent px-3 pb-2 pt-1.5 text-[13px] text-[#111318] shadow-none placeholder:text-[#98A2B3] focus-visible:ring-0"
              placeholder="Спросите, найдите запись или продиктуйте приём…"
            />

            <div className="flex items-center justify-between px-2 pb-2">
              <div className="flex items-center gap-2 pl-1 text-[11px] text-[#98A2B3]">
                {recording ? (
                  <span className="inline-flex items-center gap-1.5 font-medium text-[#B42318]">
                    <span className="size-2 animate-pulse rounded-full bg-[#DC2626]" />
                    Запись {formatTimer(recordSeconds)}
                  </span>
                ) : text.length > 0 ? (
                  <span>{text.length.toLocaleString("ru-RU")} зн.</span>
                ) : null}
              </div>
              <div className="flex items-center gap-1">
                {text.length > 220 && (
                  <button
                    type="button"
                    className="inline-flex size-7 items-center justify-center rounded-lg text-[#525866] transition-colors hover:bg-[#E4E7EC]/70 hover:text-[#111318]"
                    aria-label="Развернуть редактор"
                    title="Развернуть редактор"
                    onClick={() => setDraftOpen(true)}
                  >
                    <Expand className="size-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  className={cn(
                    "inline-flex size-7 items-center justify-center rounded-lg transition-colors",
                    recording
                      ? "bg-[#FEF3F2] text-[#B42318] hover:bg-[#FEE4E2]"
                      : "text-[#525866] hover:bg-[#E4E7EC]/70 hover:text-[#111318]",
                  )}
                  aria-label={recording ? "Остановить запись" : "Диктовать"}
                  title={recording ? "Остановить запись" : "Голосовой ввод"}
                  onClick={() => {
                    if (recording) stopVoice();
                    else void startVoice();
                  }}
                >
                  {recording ? (
                    <MicOff className="size-3.5" />
                  ) : (
                    <Mic className="size-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  className="inline-flex size-7 items-center justify-center rounded-full bg-[#111318] text-white transition-colors hover:bg-[#232732] disabled:bg-[#E4E7EC] disabled:text-[#98A2B3]"
                  aria-label="Отправить"
                  disabled={!text.trim() || loading || !online}
                  onClick={() => void sendText()}
                >
                  <ArrowUp className="size-3.5" />
                </button>
              </div>
            </div>
          </div>

          <p className="mt-1.5 text-center text-[10.5px] text-[#98A2B3]">
            {recording
              ? "Аудио удаляется сразу после распознавания"
              : "Heew AI может ошибаться — проверяйте данные перед подтверждением"}
          </p>

          <Dialog open={draftOpen} onOpenChange={setDraftOpen}>
            <DialogContent className="flex h-[min(82vh,760px)] flex-col sm:max-w-3xl">
              <DialogHeader>
                <DialogTitle>Большой запрос для Heew AI</DialogTitle>
                <DialogDescription>
                  Проверьте клинические данные перед отправкой. Enter создаёт
                  новую строку; отправка выполняется кнопкой.
                </DialogDescription>
              </DialogHeader>
              <Textarea
                aria-label="Большой запрос Heew AI"
                value={text}
                onChange={(event) => setText(event.target.value)}
                className="min-h-0 flex-1 resize-none p-4 text-sm leading-6"
                placeholder="Вставьте выписку, назначения или данные для заполнения…"
              />
              <DialogFooter className="items-center sm:justify-between">
                <span className="text-[12px] tabular-nums text-[#868C98]">
                  {text.length.toLocaleString("ru-RU")} знаков ·{" "}
                  {text.split(/\n/).length} строк
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setDraftOpen(false)}
                    className="inline-flex h-8 items-center justify-center rounded-lg border border-[#E4E7EC] bg-white px-3 text-[12.5px] font-medium text-[#525866] transition-colors hover:border-[#CFD5DF] hover:text-[#111318]"
                  >
                    Продолжить в панели
                  </button>
                  <button
                    type="button"
                    disabled={!text.trim() || loading || !online}
                    onClick={() => {
                      setDraftOpen(false);
                      void sendText();
                    }}
                    className="inline-flex h-8 items-center justify-center rounded-lg bg-[#111318] px-3.5 text-[12.5px] font-medium text-white transition-colors hover:bg-[#232732] disabled:opacity-50"
                  >
                    Отправить Heew AI
                  </button>
                </div>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </footer>
      )}
    </aside>
  );
}

function State({
  icon: Icon,
  title,
  text,
  action,
  spin = false,
}: {
  icon: React.ElementType;
  title: string;
  text: string;
  action?: React.ReactNode;
  spin?: boolean;
}) {
  return (
    <div className="flex min-h-56 flex-col items-center justify-center px-6 text-center">
      <Icon
        className={cn(
          "mb-3 size-7 text-[#98A2B3]",
          spin && "animate-spin text-[#0F766E]",
        )}
      />
      <p className="text-[14px] font-medium text-[#111318]">{title}</p>
      {text && (
        <p className="mt-1 text-[12.5px] leading-relaxed text-[#525866]">
          {text}
        </p>
      )}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

const PROBLEM_OPTIONS = [
  { value: "wrong_record", label: "Не та запись" },
  { value: "incorrect", label: "Есть ошибка" },
  { value: "missing_data", label: "Не хватает данных" },
] as const;

function FeedbackButtons({ messageId }: { messageId: string }) {
  const [selected, setSelected] = useState("");
  const [problemOpen, setProblemOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const sendFeedback = async (rating: string) => {
    setBusy(true);
    try {
      await api("/api/ai/copilot/feedback", {
        method: "POST",
        body: JSON.stringify({ messageId, rating }),
      });
      setSelected(rating);
      setProblemOpen(false);
      toast.success("Оценка сохранена");
    } catch (caught) {
      toast.error(
        caught instanceof Error ? caught.message : "Не удалось сохранить оценку",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col items-end gap-1.5" aria-label="Оценить ответ Heew AI">
      <div className="flex items-center gap-0.5">
        <button
          type="button"
          disabled={busy}
          aria-pressed={selected === "helpful"}
          aria-label="Полезный ответ"
          title="Полезно"
          onClick={() => void sendFeedback("helpful")}
          className={cn(
            "inline-flex size-6 items-center justify-center rounded-md transition-colors",
            selected === "helpful"
              ? "bg-[#E6F4F2] text-[#0F766E]"
              : "text-[#98A2B3] hover:bg-[#F3F4F6] hover:text-[#111318]",
          )}
        >
          <ThumbsUp className="size-3" />
        </button>
        <button
          type="button"
          disabled={busy}
          aria-expanded={problemOpen}
          aria-label="Сообщить о проблеме"
          title={
            PROBLEM_OPTIONS.find((opt) => opt.value === selected)?.label ||
            "Сообщить о проблеме"
          }
          onClick={() => setProblemOpen((prev) => !prev)}
          className={cn(
            "inline-flex size-6 items-center justify-center rounded-md transition-colors",
            selected && selected !== "helpful"
              ? "bg-[#FEF3F2] text-[#B42318]"
              : "text-[#98A2B3] hover:bg-[#F3F4F6] hover:text-[#111318]",
          )}
        >
          <Flag className="size-3" />
        </button>
      </div>
      {problemOpen && (
        <div className="flex flex-wrap justify-end gap-1">
          {PROBLEM_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              disabled={busy}
              onClick={() => void sendFeedback(opt.value)}
              className="rounded-full bg-[#F3F4F6] px-2.5 py-0.5 text-[11px] text-[#525866] hover:bg-[#E4E7EC] hover:text-[#111318]"
            >
              {opt.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const COMMAND_LABELS: Record<string, string> = {
  "client.create": "Создать клиента",
  "client.update": "Обновить клиента",
  "client.archive": "Архивировать клиента",
  "client.restore": "Восстановить клиента",
  "pet.create": "Создать питомца",
  "pet.update": "Обновить профиль питомца",
  "pet_anamnesis.update": "Обновить анамнез питомца",
  "pet.status": "Изменить статус питомца",
  "pet.transfer": "Сменить владельца питомца",
  "appointment.create": "Создать приём",
  "appointment.reschedule": "Перенести приём",
  "appointment.cancel": "Отменить приём",
  "follow_up.create": "Создать план повторного визита",
  "follow_up.status": "Изменить повторный визит",
  "vaccination.create": "Зарегистрировать вакцинацию",
  "message_draft.create": "Подготовить сообщение владельцу",
  "task.create": "Создать задачу",
  "task.update": "Обновить задачу",
  "task.status": "Изменить статус задачи",
  "medical_draft.create": "Создать черновик медкарты",
  "medical_draft.update": "Обновить черновик медкарты",
  "medical_addendum.create": "Добавить дополнение к медкарте",
};

const FIELD_LABELS: Record<string, string> = {
  fullName: "ФИО",
  phone: "Телефон",
  email: "Email",
  city: "Город",
  address: "Адрес",
  note: "Примечание",
  reason: "Причина",
  alias: "Кличка",
  species: "Вид",
  breed: "Порода",
  sex: "Пол",
  birthday: "Дата рождения",
  weight: "Вес",
  color: "Окрас",
  chipNumber: "Номер чипа",
  reproductiveStatus: "Репродуктивный статус",
  passportNumber: "Паспорт",
  bloodType: "Группа крови",
  coatType: "Тип шерсти",
  sizeCategory: "Размерная категория",
  temperament: "Темперамент",
  housingType: "Тип содержания",
  housingComment: "Условия содержания",
  nutritionItems: "Категории питания",
  nutritionComment: "Рацион",
  endoparasiteProduct: "Препарат от эндопаразитов",
  endoparasiteDate: "Дата обработки от эндопаразитов",
  ectoparasiteProduct: "Препарат от эктопаразитов",
  ectoparasiteDate: "Дата обработки от эктопаразитов",
  reproductiveHistory: "Репродуктивный анамнез",
  pastDiseases: "Перенесённые заболевания",
  surgeries: "Операции",
  currentMedications: "Текущие препараты и назначения",
  travelHistory: "Поездки и регионы",
  infectiousRisks: "Инфекционные риски",
  familyHistory: "Семейный анамнез",
  newOwnerName: "Новый владелец",
  status: "Статус",
  deathDate: "Дата смерти",
  deathNote: "Примечание",
  title: "Название",
  description: "Описание",
  taskType: "Тип",
  priority: "Приоритет",
  dueAt: "Срок",
  appointmentAt: "Дата и время приёма",
  durationMinutes: "Длительность, мин",
  notes: "Комментарий к приёму",
  complaint: "Жалобы",
  findings: "Результаты исследований",
  plan: "План диагностики и лечения",
  diagnosis: "Диагноз",
  changeNote: "Причина изменения",
  content: "Текст дополнения",
  dueFrom: "Начало окна повторного визита",
  dueTo: "Конец окна повторного визита",
  administeredAt: "Дата и время вакцинации",
  batchNumber: "Номер партии",
  expiresAt: "Срок годности",
  dose: "Доза",
  administrationRoute: "Способ введения",
  scheme: "Схема вакцинации",
  nextDueAt: "Следующая вакцинация",
  channel: "Канал сообщения",
  purpose: "Назначение сообщения",
  body: "Текст сообщения",
};

const LONG_FIELDS = new Set([
  "note",
  "reason",
  "deathNote",
  "description",
  "complaint",
  "findings",
  "plan",
  "diagnosis",
  "changeNote",
  "content",
  "housingComment",
  "nutritionComment",
  "reproductiveHistory",
  "pastDiseases",
  "surgeries",
  "currentMedications",
  "travelHistory",
  "infectiousRisks",
  "familyHistory",
  "notes",
  "body",
]);
const DATETIME_FIELDS = new Set([
  "appointmentAt",
  "dueAt",
  "dueFrom",
  "dueTo",
  "administeredAt",
]);
const DATE_FIELDS = new Set([
  "birthday",
  "deathDate",
  "endoparasiteDate",
  "ectoparasiteDate",
  "expiresAt",
  "nextDueAt",
]);

function parsedDate(value: unknown) {
  const date = new Date(String(value || ""));
  return Number.isFinite(date.getTime()) ? date : null;
}

function withTime(date: Date, hours: number, minutes: number) {
  const next = new Date(date);
  next.setHours(hours, minutes, 0, 0);
  return next;
}

function RussianDateTimeField({
  value,
  withTime: showTime,
  onChange,
  label,
}: {
  value: unknown;
  withTime: boolean;
  onChange: (next: string) => void;
  label: string;
}) {
  const current = parsedDate(value);
  const [open, setOpen] = useState(false);
  const [time, setTime] = useState(() =>
    current
      ? `${String(current.getHours()).padStart(2, "0")}:${String(current.getMinutes()).padStart(2, "0")}`
      : "18:00",
  );
  const apply = (date: Date, clock = time) => {
    const match = clock.match(/^(\d{1,2}):(\d{2})$/);
    const hours = match ? Math.min(23, Number(match[1])) : 18;
    const minutes = match ? Math.min(59, Number(match[2])) : 0;
    const stamped = showTime ? withTime(date, hours, minutes) : withTime(date, 12, 0);
    onChange(showTime ? stamped.toISOString() : stamped.toISOString().slice(0, 10));
  };
  return (
    <div className="flex gap-1.5">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <button
              type="button"
              aria-label={label}
              className="inline-flex h-8 min-w-0 flex-1 items-center rounded-lg border border-[#E4E7EC] bg-white px-2.5 text-left text-[12px] text-[#111318]"
            />
          }
        >
          {current
            ? format(current, showTime ? "d MMMM yyyy" : "d MMMM yyyy", { locale: ru })
            : "Выберите дату"}
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="start" side="top">
          <Calendar
            mode="single"
            locale={ru}
            weekStartsOn={1}
            selected={current || undefined}
            onSelect={(date) => {
              if (!date) return;
              apply(date);
              if (!showTime) setOpen(false);
            }}
          />
        </PopoverContent>
      </Popover>
      {showTime && (
        <Input
          aria-label={`${label}, время`}
          className="h-8 w-[4.5rem] bg-white px-2 text-xs"
          inputMode="numeric"
          placeholder="18:00"
          value={time}
          onChange={(event) => {
            const next = event.target.value;
            setTime(next);
            if (current && /^\d{1,2}:\d{2}$/.test(next)) apply(current, next);
          }}
        />
      )}
    </div>
  );
}

function commandHeadline(command: Command) {
  const name = ["title", "alias", "fullName", "reason", "complaint", "body"]
    .map((field) => formatPreviewValue(field, command.values[field]))
    .find(Boolean);
  const when = formatPreviewValue("dueAt", command.values.dueAt)
    || formatPreviewValue("appointmentAt", command.values.appointmentAt);
  return [name, when].filter(Boolean).join(" · ");
}

function formatPreviewValue(field: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "";
  if (Array.isArray(value)) return value.join(", ");
  const enumOptions = ENUM_FIELDS[field];
  if (enumOptions) {
    return (
      enumOptions.find((opt) => opt.value === String(value))?.label ||
      String(value)
    );
  }
  if (DATETIME_FIELDS.has(field)) {
    return formatSlotShort(String(value));
  }
  return String(value);
}

function ProposalCard({
  proposal,
  busy,
  rejectBusy,
  onConfirm,
  onReject,
}: {
  proposal: Proposal;
  busy: boolean;
  rejectBusy: boolean;
  onConfirm: (proposal: Proposal) => void;
  onReject: (proposal: Proposal) => void;
}) {
  const [commands, setCommands] = useState(() =>
    structuredClone(proposal.commands),
  );
  const [detail, setDetail] = useState<null | "view" | "edit">(null);
  const proposedSpecies = String(
    commands.find(
      (item) => item.type === "pet.update" || item.type === "pet.create",
    )?.values.species || "",
  );
  const petId = commands.find((item) => item.values.petId)?.values.petId;
  const [recordSpecies, setRecordSpecies] = useState("");
  useEffect(() => setCommands(structuredClone(proposal.commands)), [proposal]);
  useEffect(() => {
    if (proposedSpecies || !petId) return;
    api<{ pet: { type?: string } }>(`/api/pets/${petId}`)
      .then((result) => setRecordSpecies(String(result.pet.type || "other")))
      .catch(() => setRecordSpecies("other"));
  }, [petId, proposedSpecies]);

  if (proposal.status === "confirmed") {
    return (
      <div className="space-y-1.5 bg-[#E6F4F2]/50 px-3.5 py-2.5 text-[12.5px] text-[#0F766E]">
        <div className="flex items-center gap-1.5 font-medium">
          <Check className="size-4 shrink-0" />
          Изменения применены
        </div>
        {proposal.results?.map((result) => (
          <p key={`${result.type}-${result.id}`} className="pl-5 text-[11.5px]">
            {COMMAND_LABELS[result.type] || "Запись создана"} · №{result.id}
          </p>
        ))}
      </div>
    );
  }

  if (proposal.status === "rejected") {
    return (
      <div className="flex items-center gap-1.5 bg-[#FAFBFB] px-3.5 py-2.5 text-[12px] text-[#525866]">
        <X className="size-3.5 shrink-0" />
        Предложение отклонено, данные не изменены
      </div>
    );
  }

  const species = proposedSpecies || recordSpecies || "other";
  const disabled = busy || rejectBusy;

  return (
    <div className="divide-y divide-[#EEF0F3]">
      {commands.map((command, index) => {
        const isDestructive = command.risk === "destructive";
        const isMedical = command.risk === "medical";

        return (
          <div
            key={command.id}
            className={cn(
              "px-3.5 py-3",
              isDestructive && "bg-[#FEF3F2]/35",
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <span
                  className={cn(
                    "inline-flex size-4 shrink-0 items-center justify-center rounded text-[10px] font-semibold text-white",
                    isDestructive ? "bg-[#B42318]" : "bg-[#111318]",
                  )}
                >
                  {index + 1}
                </span>
                <p className="truncate text-[12.5px] font-medium text-[#111318]">
                  {COMMAND_LABELS[command.type] || "Действие Heew AI"}
                </p>
                {isDestructive && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#FEF3F2] px-1.5 py-0.5 text-[10px] font-medium text-[#B42318]">
                    <span className="size-1.5 rounded-full bg-[#B42318]" />
                    Важное действие
                  </span>
                )}
                {isMedical && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#E6F4F2] px-1.5 py-0.5 text-[10px] font-medium text-[#0F766E]">
                    <span className="size-1.5 rounded-full bg-[#0F766E]" />
                    Черновик врача
                  </span>
                )}
              </div>
              {commands.length > 1 && (
                <button
                  type="button"
                  aria-label={`Исключить действие: ${COMMAND_LABELS[command.type] || "действие Heew AI"}`}
                  title="Исключить действие"
                  disabled={disabled}
                  onClick={() =>
                    setCommands((current) =>
                      current.filter((item) => item.id !== command.id),
                    )
                  }
                  className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-[#868C98] hover:bg-[#E4E7EC]/60 hover:text-[#B42318] disabled:opacity-40"
                >
                  <Trash2 className="size-3.5" />
                </button>
              )}
            </div>

            <p className="mt-1 line-clamp-2 text-[12px] leading-snug text-[#525866]">
              {commandHeadline(command)}
            </p>
          </div>
        );
      })}

      <div className="space-y-1.5 bg-[#FAFBFB] px-3.5 py-2.5">
        <button
          type="button"
          disabled={disabled}
          onClick={() => setDetail("view")}
          className="mb-1 text-[12px] font-medium text-[#0F766E] hover:underline disabled:opacity-50"
        >
          Подробнее
        </button>
        <button
          type="button"
          disabled={disabled || !commands.length}
          onClick={() => onConfirm({ ...proposal, commands })}
          className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-[#111318] px-3 text-[12.5px] font-medium text-white transition-colors hover:bg-[#232732] disabled:opacity-50"
        >
          {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
          Принять
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => setDetail("edit")}
          className="inline-flex h-8 w-full items-center justify-center gap-1 rounded-lg border border-[#E4E7EC] bg-white px-2.5 text-[12.5px] font-medium text-[#111318] transition-colors hover:border-[#CFD5DF] disabled:opacity-50"
        >
          <Pencil className="size-3" />
          Изменить
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => onReject(proposal)}
          className="inline-flex h-8 w-full items-center justify-center rounded-lg border border-[#E4E7EC] bg-white px-2.5 text-[12.5px] font-medium text-[#525866] transition-colors hover:border-[#FECDCA] hover:bg-[#FEF3F2] hover:text-[#B42318] disabled:opacity-50"
        >
          {rejectBusy ? <Loader2 className="size-3.5 animate-spin" /> : "Отменить"}
        </button>
      </div>
      <Dialog open={detail !== null} onOpenChange={(open) => { if (!open) setDetail(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{detail === "edit" ? "Изменить перед записью" : "Что будет сделано"}</DialogTitle>
            <DialogDescription>
              Запись в карточки выполнится только после кнопки «Принять».
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {commands.map((command, index) => {
              const visibleEntries = Object.entries(command.values).filter(
                ([field]) => !field.endsWith("Ref") && !field.endsWith("Id") && field !== "sourceLabel",
              );
              return (
                <section key={command.id} className="space-y-2">
                  <p className="text-[13px] font-medium text-[#111318]">
                    {index + 1}. {COMMAND_LABELS[command.type] || "Действие"}
                  </p>
                  {detail === "view" ? (
                    <dl className="space-y-1 text-[12.5px]">
                      {visibleEntries.filter(([, value]) => value !== null && value !== undefined && value !== "").map(([field, value]) => (
                        <div key={field} className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-2">
                          <dt className="text-[#868C98]">{FIELD_LABELS[field] || field}</dt>
                          <dd className="break-words text-[#111318]">{formatPreviewValue(field, value)}</dd>
                        </div>
                      ))}
                    </dl>
                  ) : (
                    visibleEntries.map(([field, value]) => {
                      const update = (next: unknown) => setCommands((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, values: { ...item.values, [field]: next } } : item));
                      const catalogType = CATALOG_FIELDS[field];
                      const enumOptions = ENUM_FIELDS[field];
                      return (
                        <label key={field} className="block text-[12px] text-[#525866]">
                          <span className="mb-1 block font-medium">{FIELD_LABELS[field] || field}</span>
                          {catalogType ? (
                            <CatalogPicker
                              type={catalogType}
                              species={species}
                              value={field === "nutritionItems" ? (Array.isArray(value) ? value : []) : String(value || "")}
                              multiple={field === "nutritionItems"}
                              disabled={disabled}
                              allowCreate={false}
                              placeholder="Выберите из справочника"
                              onChange={update}
                            />
                          ) : enumOptions ? (
                            <Select value={String(value || "")} onValueChange={update}>
                              <SelectTrigger className="h-8 bg-white text-xs">
                                <SelectValue placeholder="Выберите значение">{enumOptions.find((option) => option.value === String(value || ""))?.label}</SelectValue>
                              </SelectTrigger>
                              <SelectContent>
                                {enumOptions.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
                              </SelectContent>
                            </Select>
                          ) : DATETIME_FIELDS.has(field) || DATE_FIELDS.has(field) ? (
                            <RussianDateTimeField label={FIELD_LABELS[field] || "Дата"} value={value} withTime={DATETIME_FIELDS.has(field)} onChange={update} />
                          ) : LONG_FIELDS.has(field) ? (
                            <Textarea className="min-h-18 bg-white text-xs" rows={3} value={value == null ? "" : String(value)} onChange={(event) => update(event.target.value)} />
                          ) : (
                            <Input className="h-8 bg-white text-xs" value={value == null ? "" : String(value)} onChange={(event) => update(event.target.value)} />
                          )}
                        </label>
                      );
                    })
                  )}
                </section>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

const CATALOG_FIELDS: Record<string, CatalogType | undefined> = {
  housingType: "housing",
  nutritionItems: "nutrition",
  endoparasiteProduct: "endoparasite",
  ectoparasiteProduct: "ectoparasite",
};

const ENUM_FIELDS: Record<
  string,
  Array<{ value: string; label: string }> | undefined
> = {
  species: [
    { value: "dog", label: "Собака" },
    { value: "cat", label: "Кошка" },
    { value: "bird", label: "Птица" },
    { value: "reptile", label: "Рептилия" },
    { value: "other", label: "Другой вид" },
  ],
  sex: [
    { value: "male", label: "Самец" },
    { value: "female", label: "Самка" },
    { value: "unknown", label: "Не указан" },
  ],
  reproductiveStatus: [
    { value: "intact", label: "Не кастрирован / не стерилизована" },
    { value: "neutered", label: "Кастрирован / стерилизована" },
    { value: "sterilized", label: "Стерилизована" },
    { value: "unknown", label: "Не указан" },
  ],
  taskType: [
    { value: "task", label: "Задача" },
    { value: "call", label: "Звонок" },
  ],
  priority: [
    { value: "low", label: "Низкий" },
    { value: "normal", label: "Обычный" },
    { value: "high", label: "Высокий" },
    { value: "urgent", label: "Срочный" },
  ],
  channel: [
    { value: "sms", label: "СМС" },
    { value: "email", label: "Электронная почта" },
    { value: "messenger", label: "Мессенджер" },
  ],
  purpose: [
    { value: "service", label: "Сервисное сообщение" },
    { value: "marketing", label: "Маркетинговое сообщение" },
    { value: "legal", label: "Юридически значимое сообщение" },
  ],
  status: [
    { value: "active", label: "Активен" },
    { value: "archived", label: "В архиве" },
    { value: "deceased", label: "Умер" },
    { value: "new", label: "Новая" },
    { value: "in_progress", label: "В работе" },
    { value: "completed", label: "Выполнена" },
    { value: "cancelled", label: "Отменён" },
    { value: "pending", label: "Ожидает" },
    { value: "contacted", label: "Связались" },
    { value: "booked", label: "Приём назначен" },
  ],
};
