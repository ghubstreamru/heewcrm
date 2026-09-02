import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Bot,
  Check,
  ChevronRight,
  Expand,
  Flag,
  History,
  Loader2,
  Mic,
  MicOff,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Send,
  ShieldX,
  ThumbsUp,
  Trash2,
  WifiOff,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
type Card = {
  kind: string;
  title: string;
  message?: string;
  items?: string[];
  candidates?: Candidate[];
  proposal?: Proposal;
  slots?: Array<{
    branchId: number;
    doctorId: number;
    appointmentAt: string;
  }>;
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
type Conversation = { id: string; title: string; messages: Message[]; nextCursor?: string | null };
type ConversationSummary = {
  id: string;
  title: string;
  status: string;
  createdAt: string;
  updatedAt: string;
};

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
}: {
  route: string;
  navigate: (path: string) => void;
}) {
  const [open, setOpen] = useState(
    () => localStorage.getItem("heew.copilot.open") === "true",
  );
  const [width, setWidth] = useState(() =>
    Math.min(
      560,
      Math.max(340, Number(localStorage.getItem("heew.copilot.width")) || 400),
    ),
  );
  const [loading, setLoading] = useState(false);
  const [initializing, setInitializing] = useState(false);
  const [error, setError] = useState("");
  const [forbidden, setForbidden] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [history, setHistory] = useState<ConversationSummary[]>([]);
  const [historyCursor, setHistoryCursor] = useState<string | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [text, setText] = useState("");
  const [recording, setRecording] = useState(false);
  const [confirming, setConfirming] = useState("");
  const [draftOpen, setDraftOpen] = useState(false);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const voiceStreamRef = useRef<MediaStream | null>(null);
  useEffect(() => {
    localStorage.setItem("heew.copilot.open", String(open));
  }, [open]);
  useEffect(() => {
    localStorage.setItem("heew.copilot.width", String(width));
  }, [width]);
  useEffect(() => {
    const on = () => setOnline(true),
      off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [conversation?.messages.length]);
  useEffect(() => {
    const composer = composerRef.current;
    if (!composer) return;
    composer.style.height = "auto";
    composer.style.height = `${Math.min(176, Math.max(68, composer.scrollHeight))}px`;
    composer.style.overflowY = composer.scrollHeight > 176 ? "auto" : "hidden";
  }, [text]);
  const startConversation = useCallback(async () => {
    setInitializing(true);
    setError("");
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
      const list = await api<{ items: ConversationSummary[]; nextCursor: string | null }>(
        "/api/ai/copilot/conversations",
      );
      const activeItems = list.items.filter((item) => item.status === "active");
      setHistory(activeItems);
      setHistoryCursor(list.nextCursor);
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
  const openConversation = async (id: string, opts: { older?: boolean; before?: string } = {}) => {
    if (id === conversation?.id && !opts.older) {
      setHistoryOpen(false);
      return;
    }
    const older = Boolean(opts.older);
    setInitializing(!older);
    setLoadingOlder(older);
    setError("");
    try {
      const result = await api<{ conversation: Conversation }>(
        `/api/ai/copilot/conversations/${id}${older && opts.before ? `?before=${encodeURIComponent(opts.before)}` : ""}`,
      );
      if (older) {
        setConversation((current) =>
          current
            ? {
                ...current,
                messages: [...(result.conversation.messages || []), ...(current.messages || [])],
                nextCursor: result.conversation.nextCursor ?? null,
              }
            : current,
        );
      } else {
        setConversation(result.conversation);
        setHistoryOpen(false);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Диалог не открылся");
    } finally {
      setInitializing(false);
      setLoadingOlder(false);
    }
  };
  const loadOlderMessages = () => {
    if (!conversation || !conversation.nextCursor || loadingOlder) return;
    void openConversation(conversation.id, { older: true, before: conversation.nextCursor ?? undefined });
  };
  const loadMoreHistory = async () => {
    if (!historyCursor || loadingHistory) return;
    setLoadingHistory(true);
    try {
      const list = await api<{ items: ConversationSummary[]; nextCursor: string | null }>(
        `/api/ai/copilot/conversations?before=${encodeURIComponent(historyCursor)}`,
      );
      const activeItems = list.items.filter((item) => item.status === "active");
      setHistory((current) => [...current, ...activeItems.filter((item) => !current.some((entry) => entry.id === item.id))]);
      setHistoryCursor(list.nextCursor);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось загрузить историю");
    } finally {
      setLoadingHistory(false);
    }
  };
  const send = async () => {
    const prompt = text.trim();
    if (!prompt || !conversation || loading || !online) return;
    const isFirstMessage = conversation.messages.length === 0;
    setText("");
    setLoading(true);
    setError("");
    setConversation((current) =>
      current
        ? {
            ...current,
            messages: [
              ...(current.messages || []),
              {
                id: crypto.randomUUID(),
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
      const result = await api<{ message: Message }>(
        `/api/ai/copilot/conversations/${conversation.id}/messages`,
        { method: "POST", body: JSON.stringify({ text: prompt, route }) },
      );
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
      setError(
        caught instanceof Error
          ? caught.message
          : "Не удалось отправить запрос",
      );
    } finally {
      setLoading(false);
    }
  };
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
      }>(
        `/api/ai/copilot/proposals/${proposal.id}/confirm`,
        {
          method: "POST",
          headers: { "Idempotency-Key": crypto.randomUUID() },
          body: JSON.stringify({ commands: proposal.commands }),
        },
      );
      toast.success("Подтверждённые действия выполнены");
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
        "Запись и браузерное распознавание недоступны. Введите сведения текстом.",
      );
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = "ru-RU";
    recognition.interimResults = false;
    recognition.onresult = async (event: any) => {
      const transcript = String(event.results?.[0]?.[0]?.transcript || "");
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
      } catch (caught) {
        setError(
          caught instanceof Error ? caught.message : "Голос не распознан",
        );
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
          setError(
            caught instanceof Error
              ? caught.message
              : "Сервер не распознал голос. Аудио удалено.",
          );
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
    const startX = event.clientX,
      startWidth = width;
    const move = (next: PointerEvent) =>
      setWidth(
        Math.min(560, Math.max(340, startWidth + (startX - next.clientX))),
      );
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  if (!open)
    return (
      <Button
        className="fixed bottom-5 right-5 z-40 rounded-xl px-4 shadow-lg"
        onClick={() => setOpen(true)}
        aria-label="Открыть Heew AI"
      >
        <Bot />
        Heew AI
        <PanelRightOpen />
      </Button>
    );
  return (
    <aside
      className="fixed inset-0 z-50 flex flex-col border-l bg-card shadow-2xl sm:inset-y-0 sm:left-auto"
      style={{ width: window.innerWidth >= 640 ? width : undefined }}
      aria-label="Heew AI"
    >
      <button
        className="absolute inset-y-0 -left-1 hidden w-2 cursor-col-resize sm:block"
        aria-label="Изменить ширину Heew AI"
        onPointerDown={resize}
      />
      <header className="flex h-12 shrink-0 items-center justify-between border-b px-3">
        <div className="flex items-center gap-2">
          <span className="flex size-7 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Bot className="size-4" />
          </span>
          <div>
            <p className="text-sm font-semibold">Heew AI</p>
            <p className="text-[10px] text-muted-foreground">
              Учитываю ваши права доступа
            </p>
          </div>
        </div>
        <div className="flex gap-1">
          <Button
            size="icon-sm"
            variant={historyOpen ? "secondary" : "ghost"}
            aria-label="История диалогов"
            aria-expanded={historyOpen}
            onClick={() => setHistoryOpen((current) => !current)}
          >
            <History />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Новый разговор"
            onClick={startConversation}
          >
            <Plus />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Свернуть Heew AI"
            onClick={() => setOpen(false)}
          >
            <PanelRightClose />
          </Button>
        </div>
      </header>
      {historyOpen && (
        <div
          className="absolute inset-x-3 top-14 z-20 max-h-[min(60vh,420px)] overflow-y-auto rounded-xl border bg-popover p-2 text-popover-foreground shadow-xl"
          onScroll={(event) => {
            const element = event.currentTarget;
            if (element.scrollTop + element.clientHeight >= element.scrollHeight - 80)
              void loadMoreHistory();
          }}
        >
          <div className="flex items-center justify-between px-2 py-1.5">
            <p className="text-sm font-semibold">История диалогов</p>
            <span className="text-xs text-muted-foreground">{history.length}</span>
          </div>
          <div className="space-y-1">
            {history.map((item) => (
              <button
                key={item.id}
                type="button"
                className={cn(
                  "w-full rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  item.id === conversation?.id && "bg-muted",
                )}
                onClick={() => void openConversation(item.id)}
              >
                <span className="block truncate text-sm font-medium">{item.title || "Диалог"}</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  {new Date(item.updatedAt).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                </span>
              </button>
            ))}
            {loadingHistory && (
              <div className="flex justify-center py-2">
                <Loader2 className="size-4 animate-spin text-muted-foreground" />
              </div>
            )}
            {!loadingHistory && history.length === 0 && (
              <p className="px-2 py-2 text-center text-xs text-muted-foreground">
                Диалогов пока нет
              </p>
            )}
            {!loadingHistory && history.length > 0 && !historyCursor && (
              <p className="px-2 py-2 text-center text-xs text-muted-foreground">
                Список показан полностью
              </p>
            )}
          </div>
        </div>
      )}
      <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto p-3" onScroll={(event) => {
              const element = event.currentTarget;
              if (element.scrollTop < 80) loadOlderMessages();
            }}>
        {!online && (
          <State
            icon={WifiOff}
            title="Нет сети"
            text="Черновик останется в поле ввода. Отправка возобновится после подключения."
          />
        )}
        {forbidden ? (
          <State
            icon={ShieldX}
            title="Heew AI недоступен"
            text="У вашей роли нет доступа к AI-помощнику."
          />
        ) : error && !conversation ? (
          <State
            icon={AlertCircle}
            title="Ошибка загрузки"
            text={error}
            action={
              <Button size="sm" variant="outline" onClick={startConversation}>
                Повторить
              </Button>
            }
          />
        ) : !conversation && initializing ? (
          <State
            icon={Loader2}
            title="Открываю Heew AI"
            text=""
            spin
          />
        ) : conversation?.messages?.length === 0 ? (
          <State
            icon={Bot}
            title="Чем помочь?"
            text="Найдите нужную запись, подготовьте изменения или продиктуйте сведения с приёма."
          />
        ) : null}
        {conversation?.nextCursor && (
          <div className="flex justify-center">
            <Button
              size="sm"
              variant="ghost"
              disabled={loadingOlder}
              onClick={loadOlderMessages}
            >
              {loadingOlder ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <span className="text-xs text-muted-foreground">
                  Показать более ранние сообщения
                </span>
              )}
            </Button>
          </div>
        )}
        {conversation?.messages?.map((message) => (
          <div
            key={message.id}
            className={cn("space-y-2", message.role === "user" && "ml-8")}
          >
            <div
              className={cn(
                "whitespace-pre-wrap rounded-xl px-3 py-2 text-sm",
                message.role === "user"
                  ? "bg-primary text-primary-foreground"
                  : "border bg-background",
              )}
            >
              {message.content}
            </div>
            {message.cards.filter((card) => card.kind !== "diagnostics").map((card, index) => (
              <div
                key={`${message.id}-${index}`}
                className={cn(
                  "rounded-xl border bg-background p-3",
                  card.kind === "degraded" &&
                    "border-amber-300 bg-amber-50/60 dark:bg-amber-950/20",
                )}
              >
                <p className="text-sm font-semibold">{card.kind === "degraded" ? "Проверьте результат" : card.title}</p>
                {card.message && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    {card.kind === "degraded" ? "Ответ может быть менее точным. Перед выполнением внимательно проверьте предложенные поля." : card.message}
                  </p>
                )}
                {card.items && card.items.length > 0 && (
                  <ol className="mt-2 list-decimal space-y-1 pl-4 text-xs text-muted-foreground">
                    {card.items.map((item, itemIndex) => (
                      <li key={`${itemIndex}-${item}`}>{item}</li>
                    ))}
                  </ol>
                )}
                {card.candidates?.map((candidate) => (
                  <button
                    key={`${candidate.entity}-${candidate.id}`}
                    className="mt-2 flex w-full items-center gap-2 rounded-lg border p-2 text-left hover:bg-muted/50"
                    onClick={() => navigate(candidate.href)}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">
                        {candidate.label}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {candidate.secondary}
                      </p>
                      <p className="mt-1 text-[10px] text-muted-foreground">
                        {Math.round(candidate.confidence * 100)}% ·{" "}
                        {candidate.reason}
                      </p>
                    </div>
                    <ChevronRight className="size-4" />
                  </button>
                ))}
                {card.proposal && (
                  <ProposalCard
                    proposal={card.proposal}
                    busy={confirming === card.proposal.id}
                    onConfirm={confirm}
                  />
                )}
              </div>
            ))}
            {message.sources.length > 0 && (
              <details className="px-1 text-xs text-muted-foreground">
                <summary className="cursor-pointer">
                  Источники: {message.sources.length}
                </summary>
                {message.sources.map((source) => (
                  <p key={`${source.object}-${source.recordId}`}>
                    {source.object} #{source.recordId}:{" "}
                    {source.fields.join(", ")}
                  </p>
                ))}
              </details>
            )}
            {message.role === "assistant" && (
              <FeedbackButtons messageId={message.id} />
            )}
          </div>
        ))}
        {loading && conversation && (
          <div className="flex items-center gap-1 px-1 text-muted-foreground" aria-label="Heew AI отвечает">
            <Loader2 className="size-4 animate-spin" />
          </div>
        )}
        {error && conversation && (
          <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-2 text-xs text-destructive">
            {error}
          </div>
        )}
      </div>
      {!forbidden && (
        <footer className="shrink-0 border-t p-3">
          <div className="relative rounded-xl border bg-background shadow-sm transition-shadow focus-within:ring-2 focus-within:ring-ring/30">
            <Textarea
              ref={composerRef}
              aria-label="Сообщение Heew AI"
              rows={2}
              value={text}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void send();
                }
              }}
              className="min-h-[68px] max-h-44 resize-none border-0 bg-transparent px-3 pb-11 pt-2.5 shadow-none focus-visible:ring-0"
              placeholder="Напишите сообщение…"
            />
            <div className="absolute inset-x-2 bottom-2 flex items-center justify-between">
              <span className={cn("pl-1 text-[10px] text-muted-foreground", !text.length && "hidden sm:inline")}>
                {text.length
                  ? `${text.length.toLocaleString("ru-RU")} зн.`
                  : "Shift+Enter — новая строка"}
              </span>
              <div className="flex items-center gap-1">
                {text.length > 240 && (
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label="Развернуть редактор"
                    onClick={() => setDraftOpen(true)}
                  >
                    <Expand />
                  </Button>
                )}
                <Button
                  size="icon-sm"
                  variant={recording ? "destructive" : "ghost"}
                  aria-label={recording ? "Остановить запись" : "Диктовать"}
                  onClick={() => {
                    if (recording) stopVoice();
                    else void startVoice();
                  }}
                >
                  {recording ? <MicOff /> : <Mic />}
                </Button>
                <Button
                  size="icon-sm"
                  className="rounded-full"
                  aria-label="Отправить"
                  disabled={!text.trim() || loading || !online}
                  onClick={send}
                >
                  <Send />
                </Button>
              </div>
            </div>
          </div>
          <div className="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
            {recording ? (
              <>
                <span className="size-2 animate-pulse rounded-full bg-red-500" />
                Идёт запись. Аудио удаляется после распознавания.
              </>
            ) : (
              "Heew — это ИИ. Он может ошибаться."
            )}
          </div>
          <Dialog open={draftOpen} onOpenChange={setDraftOpen}>
            <DialogContent className="flex h-[min(82vh,760px)] flex-col sm:max-w-3xl">
              <DialogHeader>
                <DialogTitle>Большой запрос для Heew AI</DialogTitle>
                <DialogDescription>
                  Проверьте клинические данные перед отправкой. Enter создаёт
                  новую строку; отправка выполняется только кнопкой.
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
                <span className="text-xs text-muted-foreground">
                  {text.length.toLocaleString("ru-RU")} знаков ·{" "}
                  {text.split(/\n/).length} строк
                </span>
                <div className="flex gap-2">
                  <Button variant="outline" onClick={() => setDraftOpen(false)}>
                    Продолжить в панели
                  </Button>
                  <Button
                    disabled={!text.trim() || loading || !online}
                    onClick={() => {
                      setDraftOpen(false);
                      void send();
                    }}
                  >
                    <Send />
                    Отправить Heew AI
                  </Button>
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
    <div className="flex min-h-64 flex-col items-center justify-center px-6 text-center">
      <Icon
        className={cn(
          "mb-3 size-8 text-muted-foreground",
          spin && "animate-spin",
        )}
      />
      <p className="font-medium">{title}</p>
      <p className="mt-1 text-sm text-muted-foreground">{text}</p>
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

const FEEDBACK_OPTIONS = [
  { value: "helpful", label: "Полезно", icon: ThumbsUp },
  { value: "wrong_record", label: "Не та запись", icon: Flag },
  { value: "incorrect", label: "Есть ошибка", icon: Flag },
  { value: "missing_data", label: "Не хватает данных", icon: Flag },
] as const;

function FeedbackButtons({ messageId }: { messageId: string }) {
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false);
  const sendFeedback = async (rating: string) => {
    setBusy(true);
    try {
      await api("/api/ai/copilot/feedback", {
        method: "POST",
        body: JSON.stringify({ messageId, rating }),
      });
      setSelected(rating);
      toast.success("Спасибо, оценка сохранена");
    } catch (caught) {
      toast.error(
        caught instanceof Error ? caught.message : "Не удалось сохранить оценку",
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-wrap gap-1 px-1" aria-label="Оценить ответ Heew AI">
      {FEEDBACK_OPTIONS.map(({ value, label, icon: Icon }) => (
        <Button
          key={value}
          type="button"
          size="sm"
          variant={selected === value ? "secondary" : "ghost"}
          className="h-7 px-2 text-[10px]"
          disabled={busy}
          aria-pressed={selected === value}
          onClick={() => void sendFeedback(value)}
        >
          <Icon className="size-3" />
          {label}
        </Button>
      ))}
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
const toDateTimeLocal = (value: unknown) => {
  const date = new Date(String(value || ""));
  if (!Number.isFinite(date.getTime())) return "";
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
};
function ProposalCard({
  proposal,
  busy,
  onConfirm,
}: {
  proposal: Proposal;
  busy: boolean;
  onConfirm: (proposal: Proposal) => void;
}) {
  const [commands, setCommands] = useState(() =>
    structuredClone(proposal.commands),
  );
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
  if (proposal.status === "confirmed")
    return (
      <div className="mt-2 space-y-1.5 text-sm text-emerald-700">
        <div className="flex items-center gap-2 font-medium">
          <Check className="size-4" />
          Изменения выполнены
        </div>
        {proposal.results?.map((result) => (
          <p key={`${result.type}-${result.id}`} className="pl-6 text-xs">
            {COMMAND_LABELS[result.type] || "Запись создана"} · №{result.id}
          </p>
        ))}
      </div>
    );
  const species = proposedSpecies || recordSpecies || "other";
  return (
    <div className="mt-2 space-y-3">
      {commands.map((command, index) => (
        <div key={command.id} className="rounded-lg bg-muted/40 p-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium">
              {COMMAND_LABELS[command.type] || "Действие Heew AI"}
            </p>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={`Исключить действие: ${COMMAND_LABELS[command.type] || "действие Heew AI"}`}
              disabled={busy || commands.length === 1}
              onClick={() =>
                setCommands((current) =>
                  current.filter((item) => item.id !== command.id),
                )
              }
            >
              <Trash2 />
            </Button>
          </div>
          {Object.entries(command.values)
            .filter(
              ([field]) =>
                !field.endsWith("Ref") &&
                !field.endsWith("Id") &&
                field !== "sourceLabel",
            )
            .map(([field, value]) => {
              const update = (next: unknown) =>
                setCommands((current) =>
                  current.map((item, itemIndex) =>
                    itemIndex === index
                      ? { ...item, values: { ...item.values, [field]: next } }
                      : item,
                  ),
                );
              const catalogType = CATALOG_FIELDS[field];
              const enumOptions = ENUM_FIELDS[field];
              return (
                <div
                  key={field}
                  className="mt-2 text-[11px] text-muted-foreground"
                >
                  <p>{FIELD_LABELS[field] || "Дополнительное значение"}</p>
                  {catalogType ? (
                    <div className="mt-1">
                      <CatalogPicker
                        type={catalogType}
                        species={species}
                        value={
                          field === "nutritionItems"
                            ? Array.isArray(value)
                              ? value.map(String)
                              : []
                            : String(value || "")
                        }
                        multiple={field === "nutritionItems"}
                        disabled={busy}
                        allowCreate={false}
                        placeholder="Выберите из справочника"
                        onChange={update}
                      />
                    </div>
                  ) : enumOptions ? (
                    <Select
                      value={String(value || "")}
                      onValueChange={(nextValue) => update(nextValue)}
                    >
                      <SelectTrigger className="mt-1">
                        <SelectValue placeholder="Выберите значение">
                          {
                            enumOptions.find(
                              (option) => option.value === String(value || ""),
                            )?.label
                          }
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {enumOptions.map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : LONG_FIELDS.has(field) ? (
                    <Textarea
                      aria-label={FIELD_LABELS[field] || "Дополнительное значение"}
                      className="mt-1 min-h-20 text-xs"
                      rows={3}
                      value={value == null ? "" : String(value)}
                      onChange={(event) => update(event.target.value)}
                    />
                  ) : (
                    <Input
                      aria-label={FIELD_LABELS[field] || "Дополнительное значение"}
                      className="mt-1 h-8 text-xs"
                      type={
                        DATETIME_FIELDS.has(field)
                          ? "datetime-local"
                          : DATE_FIELDS.has(field)
                            ? "date"
                            : undefined
                      }
                      value={
                        DATETIME_FIELDS.has(field)
                          ? toDateTimeLocal(value)
                          : value == null
                            ? ""
                            : String(value)
                      }
                      onChange={(event) =>
                        update(
                          DATETIME_FIELDS.has(field) && event.target.value
                            ? new Date(event.target.value).toISOString()
                            : event.target.value,
                        )
                      }
                    />
                  )}
                </div>
              );
            })}
        </div>
      ))}
      <Button
        size="sm"
        className="w-full"
        disabled={busy || !commands.length}
        onClick={() => onConfirm({ ...proposal, commands })}
      >
        {busy ? <Loader2 className="animate-spin" /> : <Check />}Проверил(а),
        выполнить выбранное
      </Button>
      <p className="text-[10px] text-muted-foreground">
        Можно исключить отдельное действие. Сервер повторно проверит права,
        связи, график и справочники.
      </p>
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
