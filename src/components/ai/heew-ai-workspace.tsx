import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Bot,
  Check,
  ChevronRight,
  Copy,
  ExternalLink,
  History,
  Info,
  Loader2,
  MessageSquare,
  Mic,
  MicOff,
  PawPrint,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  ThumbsUp,
  User,
  Users,
  Wallet,
  WifiOff,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { CatalogPicker, type CatalogType } from "@/components/pets/pet-anamnesis-editor";
import { cn } from "@/lib/utils";

export type Candidate = {
  entity: string;
  id: number | string;
  label: string;
  secondary: string;
  confidence: number;
  reason: string;
  href: string;
};

export type Command = {
  id: string;
  type: string;
  values: Record<string, unknown>;
  diff: Array<{ field: string; before: unknown; after: unknown }>;
  risk: string;
};

export type Proposal = {
  id: string;
  status: string;
  commands: Command[];
  requiresConfirmation: boolean;
  results?: Array<{ type: string; id: string | number; href?: string }>;
};

export type Card = {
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

function mergeProposalCard(
  cards: Card[] | null | undefined,
  proposal?: Proposal,
): Card[] {
  const uniqueCards: Card[] = [];
  const proposalIds = new Set<string>();

  for (const card of cards ?? []) {
    const proposalId = card.kind === "proposal" ? card.proposal?.id : undefined;
    if (proposalId && proposalIds.has(proposalId)) continue;
    if (proposalId) proposalIds.add(proposalId);
    uniqueCards.push(card);
  }

  if (proposal && !proposalIds.has(proposal.id)) {
    uniqueCards.push({
      kind: "proposal",
      title: "Предложенные действия",
      proposal,
    });
  }

  return uniqueCards;
}

export type Message = {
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

export type Conversation = {
  id: string;
  title: string;
  messages: Message[];
  nextCursor?: string | null;
};

export type ConversationSummary = {
  id: string;
  title: string;
  status: string;
  createdAt: string;
  updatedAt: string;
};

export type ActiveContext = {
  appointmentId?: number | null;
  petId?: number | null;
  clientId?: number | null;
  petName?: string;
  species?: string;
  breed?: string;
  weight?: string | number;
  age?: string;
  ownerName?: string;
  reason?: string;
  attachments?: Array<{ id: string | number; name: string; type?: string; url?: string }>;
};

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...options?.headers },
    ...options,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw Object.assign(new Error(payload.error || "Heew AI недоступен"), {
      status: response.status,
    });
  }
  return payload;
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

const CATALOG_FIELDS: Record<string, CatalogType | undefined> = {
  housingType: "housing",
  nutritionItems: "nutrition",
  endoparasiteProduct: "endoparasite",
  ectoparasiteProduct: "ectoparasite",
};

const toDateTimeLocal = (value: unknown) => {
  const date = new Date(String(value || ""));
  if (!Number.isFinite(date.getTime())) return "";
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
};

export function ProposalCard({
  proposal,
  busy,
  onConfirm,
}: {
  proposal: Proposal;
  busy: boolean;
  onConfirm: (proposal: Proposal) => void;
}) {
  const [commands, setCommands] = useState(() => structuredClone(proposal.commands));
  const proposedSpecies = String(
    commands.find((item) => item.type === "pet.update" || item.type === "pet.create")?.values.species || "",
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
      <div className="mt-3 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 p-3.5 text-sm text-emerald-900 dark:text-emerald-200">
        <div className="flex items-center gap-2 font-semibold">
          <Check className="size-4.5 text-emerald-600 dark:text-emerald-400" />
          Действия успешно применены
        </div>
        {proposal.results?.map((result) => (
          <p key={`${result.type}-${result.id}`} className="mt-1 pl-6 text-xs text-emerald-800 dark:text-emerald-300">
            {COMMAND_LABELS[result.type] || "Запись создана"} · №{result.id}
          </p>
        ))}
      </div>
    );
  }

  const species = proposedSpecies || recordSpecies || "other";

  return (
    <div className="mt-3 space-y-3 rounded-xl border border-border bg-card p-3.5 shadow-xs">
      <div className="flex items-center justify-between border-b border-border pb-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
          <Sparkles className="size-4 text-primary" />
          Подготовлены действия для согласования ({commands.length})
        </div>
        <span className="text-[11px] text-muted-foreground">Требуется подтверждение</span>
      </div>

      {commands.map((command, index) => (
        <div key={command.id} className="rounded-lg border border-border/60 bg-muted/30 p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-foreground">
              {COMMAND_LABELS[command.type] || "Действие Heew AI"}
            </p>
            <Button
              size="sm"
              variant="ghost"
              className="h-6 px-2 text-[11px] text-muted-foreground hover:text-destructive"
              disabled={busy || commands.length === 1}
              onClick={() =>
                setCommands((current) => current.filter((item) => item.id !== command.id))
              }
            >
              Исключить
            </Button>
          </div>

          <div className="mt-2.5 space-y-2">
            {Object.entries(command.values)
              .filter(([field]) => !field.endsWith("Ref") && !field.endsWith("Id"))
              .map(([field, value]) => {
                const catalogType = command.type.startsWith("pet") ? CATALOG_FIELDS[field] : undefined;

                return (
                  <div key={field} className="grid grid-cols-1 gap-1 sm:grid-cols-3 sm:items-center">
                    <label className="text-[11px] font-medium text-muted-foreground">
                      {FIELD_LABELS[field] || field}:
                    </label>
                    <div className="sm:col-span-2">
                      {catalogType ? (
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
                          placeholder="Выберите значение"
                          onChange={(next) =>
                            setCommands((current) =>
                              current.map((item, itemIndex) =>
                                itemIndex === index
                                  ? {
                                      ...item,
                                      values: { ...item.values, [field]: next },
                                    }
                                  : item,
                              ),
                            )
                          }
                        />
                      ) : field === "sex" ? (
                        <Select
                          value={String(value || "unknown")}
                          disabled={busy}
                          onValueChange={(next) =>
                            setCommands((current) =>
                              current.map((item, itemIndex) =>
                                itemIndex === index
                                  ? {
                                      ...item,
                                      values: { ...item.values, [field]: next },
                                    }
                                  : item,
                              ),
                            )
                          }
                        >
                          <SelectTrigger className="h-8 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="male">Самец</SelectItem>
                            <SelectItem value="female">Самка</SelectItem>
                            <SelectItem value="unknown">Не указан</SelectItem>
                          </SelectContent>
                        </Select>
                      ) : LONG_FIELDS.has(field) ? (
                        <Textarea
                          rows={2}
                          value={String(value || "")}
                          disabled={busy}
                          className="text-xs"
                          onChange={(event) =>
                            setCommands((current) =>
                              current.map((item, itemIndex) =>
                                itemIndex === index
                                  ? {
                                      ...item,
                                      values: {
                                        ...item.values,
                                        [field]: event.target.value,
                                      },
                                    }
                                  : item,
                              ),
                            )
                          }
                        />
                      ) : DATETIME_FIELDS.has(field) ? (
                        <Input
                          type="datetime-local"
                          value={toDateTimeLocal(value)}
                          disabled={busy}
                          className="h-8 text-xs"
                          onChange={(event) =>
                            setCommands((current) =>
                              current.map((item, itemIndex) =>
                                itemIndex === index
                                  ? {
                                      ...item,
                                      values: {
                                        ...item.values,
                                        [field]: event.target.value
                                          ? new Date(event.target.value).toISOString()
                                          : "",
                                      },
                                    }
                                  : item,
                              ),
                            )
                          }
                        />
                      ) : DATE_FIELDS.has(field) ? (
                        <Input
                          type="date"
                          value={String(value || "").slice(0, 10)}
                          disabled={busy}
                          className="h-8 text-xs"
                          onChange={(event) =>
                            setCommands((current) =>
                              current.map((item, itemIndex) =>
                                itemIndex === index
                                  ? {
                                      ...item,
                                      values: {
                                        ...item.values,
                                        [field]: event.target.value,
                                      },
                                    }
                                  : item,
                              ),
                            )
                          }
                        />
                      ) : (
                        <Input
                          value={String(value || "")}
                          disabled={busy}
                          className="h-8 text-xs"
                          onChange={(event) =>
                            setCommands((current) =>
                              current.map((item, itemIndex) =>
                                itemIndex === index
                                  ? {
                                      ...item,
                                      values: {
                                        ...item.values,
                                        [field]: event.target.value,
                                      },
                                    }
                                  : item,
                              ),
                            )
                          }
                        />
                      )}
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      ))}

      <div className="pt-1">
        <Button
          className="w-full"
          size="sm"
          disabled={busy || commands.length === 0}
          onClick={() => onConfirm({ ...proposal, commands })}
        >
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
          Подтвердить и выполнить изменения
        </Button>
      </div>
    </div>
  );
}

const PRESET_CATEGORIES = [
  {
    id: "clinical",
    label: "Клинические",
    icon: Stethoscope,
    items: [
      {
        title: "Расшифровать анализ (ОАК / БХ / Моча)",
        prompt: "Пожалуйста, расшифруй лабораторные показатели анализа крови/мочи. Укажи отклонения от нормы и их возможные клинические причины.",
      },
      {
        title: "Черновик медкарты (SOAP)",
        prompt: "Сформируй черновик приёма по структуре SOAP (Жалобы, Анамнез, Клинический осмотр, Предварительный диагноз, План лечения и диагностики).",
      },
      {
        title: "Проверить совместимость препаратов",
        prompt: "Проверь лекарственную совместимость следующих препаратов для животного с учётом вида и веса:",
      },
      {
        title: "Сводка анамнеза питомца",
        prompt: "Сделай краткое резюме истории болезни питомца, перенесённых заболеваний и прошлых назначений.",
      },
    ],
  },
  {
    id: "management",
    label: "Управление и касса",
    icon: Wallet,
    items: [
      {
        title: "Сводка выручки за смену",
        prompt: "Покажи сводку по выручке, способам оплат (нал/безнал) и среднему чеку за сегодня.",
      },
      {
        title: "Анализ отмен и неявок",
        prompt: "Проанализируй количество и причины отменённых приёмов и неявок за последнюю неделю.",
      },
      {
        title: "Остатки на складе: минимум",
        prompt: "Какие препараты и расходные материалы на складе подходят к критическому минимуму остатков?",
      },
    ],
  },
  {
    id: "reception",
    label: "Регистратура",
    icon: Users,
    items: [
      {
        title: "Подобрать окно для записи",
        prompt: "Найди ближайшие свободные слоты для терапевтического приёма на этой неделе.",
      },
      {
        title: "Черновик напоминания владельцу",
        prompt: "Подготовь текст напоминания владельцу о предстоящей вакцинации и обработке от паразитов.",
      },
    ],
  },
];

export function HeewAiWorkspacePage({
  route,
  navigate,
}: {
  route: string;
  navigate: (path: string) => void;
}) {
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [history, setHistory] = useState<ConversationSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [initializing, setInitializing] = useState(true);
  const [error, setError] = useState("");
  const [online, setOnline] = useState(navigator.onLine);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [searchFilter, setSearchFilter] = useState("");

  // Input & Voice State
  const [input, setInput] = useState("");
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Active Context (e.g. appointment or pet from previous route)
  const [activeContext, setActiveContext] = useState<ActiveContext | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  // Parse "from" query or route
  const backRoute = useMemo(() => {
    try {
      const url = new URL(window.location.href);
      const fromParam = url.searchParams.get("from");
      if (fromParam && fromParam !== "/ai") return fromParam;
    } catch {}
    return "/";
  }, []);

  // Detect context from URL params
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      const appointmentId = url.searchParams.get("appointmentId");
      const petId = url.searchParams.get("petId");
      const clientId = url.searchParams.get("clientId");

      if (appointmentId) {
        api<{ appointment: any }>(`/api/appointments/${appointmentId}`)
          .then((res) => {
            const app = res.appointment;
            if (app) {
              setActiveContext({
                appointmentId: Number(appointmentId),
                petId: app.pet_id,
                clientId: app.client_id,
                petName: app.pet_alias || app.pet_name,
                species: app.species || app.pet_species,
                breed: app.breed || app.pet_breed,
                ownerName: app.client_name || app.owner_name,
                reason: app.reason,
              });
            }
          })
          .catch(() => {});
      } else if (petId) {
        api<{ pet: any }>(`/api/pets/${petId}`)
          .then((res) => {
            const p = res.pet;
            if (p) {
              setActiveContext({
                petId: Number(petId),
                clientId: p.client_id,
                petName: p.alias,
                species: p.type,
                breed: p.breed,
                weight: p.weight,
                ownerName: p.client_name,
              });
            }
          })
          .catch(() => {});
      } else if (clientId) {
        api<{ client: any }>(`/api/clients/${clientId}`)
          .then((res) => {
            if (res.client) {
              setActiveContext({
                clientId: Number(clientId),
                ownerName: res.client.fullName || res.client.name,
              });
            }
          })
          .catch(() => {});
      }
    } catch {}
  }, []);

  // Online status listener
  useEffect(() => {
    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  // Auto scroll to bottom
  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [conversation?.messages, scrollToBottom]);

  // Load history & initial conversation
  const loadInitial = useCallback(async () => {
    setInitializing(true);
    setError("");
    try {
      const historyRes = await api<{ items: ConversationSummary[]; nextCursor: string | null }>(
        "/api/ai/copilot/conversations?limit=25",
      );
      setHistory(historyRes.items || []);

      if (historyRes.items && historyRes.items.length > 0) {
        const first = historyRes.items[0];
        const convRes = await api<{ conversation: Conversation }>(
          `/api/ai/copilot/conversations/${first.id}`,
        );
        setConversation(convRes.conversation);
      } else {
        // Create fresh conversation
        const newRes = await api<{ conversation: Conversation }>(
          "/api/ai/copilot/conversations",
          {
            method: "POST",
            body: JSON.stringify({
              title: "Новый диалог",
              route,
            }),
          },
        );
        setConversation(newRes.conversation);
        setHistory([
          {
            id: newRes.conversation.id,
            title: newRes.conversation.title,
            status: "active",
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        ]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось загрузить Heew AI");
    } finally {
      setInitializing(false);
    }
  }, [route]);

  useEffect(() => {
    void loadInitial();
  }, [loadInitial]);

  // Select conversation
  const selectConversation = async (id: string) => {
    if (conversation?.id === id) return;
    setLoading(true);
    try {
      const res = await api<{ conversation: Conversation }>(
        `/api/ai/copilot/conversations/${id}`,
      );
      setConversation(res.conversation);
    } catch {
      toast.error("Не удалось открыть диалог");
    } finally {
      setLoading(false);
    }
  };

  // Start new conversation
  const startNewConversation = async () => {
    setLoading(true);
    try {
      const title = activeContext?.petName
        ? `Приём: ${activeContext.petName}`
        : "Новый диалог";

      const res = await api<{ conversation: Conversation }>(
        "/api/ai/copilot/conversations",
        {
          method: "POST",
          body: JSON.stringify({ title, route }),
        },
      );
      setConversation(res.conversation);
      setHistory((prev) => [
        {
          id: res.conversation.id,
          title: res.conversation.title,
          status: "active",
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        ...prev,
      ]);
      toast.success("Создан новый диалог");
    } catch {
      toast.error("Не удалось создать диалог");
    } finally {
      setLoading(false);
    }
  };

  // Send message
  const sendMessage = async (textToSend?: string) => {
    const messageText = (textToSend !== undefined ? textToSend : input).trim();
    if (!messageText || loading) return;

    // Ensure conversation exists
    let convId = conversation?.id;
    if (!convId) {
      try {
        const newRes = await api<{ conversation: Conversation }>(
          "/api/ai/copilot/conversations",
          {
            method: "POST",
            body: JSON.stringify({
              title: messageText.slice(0, 30),
              route,
            }),
          },
        );
        convId = newRes.conversation.id;
        setConversation(newRes.conversation);
      } catch {
        toast.error("Не удалось начать диалог");
        return;
      }
    }

    // Optimistic user message
    const tempUserMsg: Message = {
      id: "temp-" + Date.now(),
      role: "user",
      content: messageText,
      cards: [],
      sources: [],
    };

    setConversation((prev) =>
      prev ? { ...prev, messages: [...prev.messages, tempUserMsg] } : null,
    );
    setInput("");
    setLoading(true);

    try {
      const res = await api<{
        message: Message;
        proposal?: Proposal;
      }>(`/api/ai/copilot/conversations/${convId}/messages`, {
        method: "POST",
        body: JSON.stringify({
          content: messageText,
          route,
          context: activeContext || undefined,
        }),
      });

      setConversation((prev) => {
        if (!prev) return null;
        // Replace temp message and append assistant
        const filtered = prev.messages.filter((m) => m.id !== tempUserMsg.id);
        const actualUserMsg: Message = {
          ...tempUserMsg,
          id: "u-" + Date.now(),
        };

        const assistantMsg: Message = {
          ...res.message,
          cards: mergeProposalCard(res.message.cards, res.proposal),
        };

        return {
          ...prev,
          messages: [...filtered, actualUserMsg, assistantMsg],
        };
      });

      // Update history title if needed
      setHistory((prev) =>
        prev.map((item) =>
          item.id === convId
            ? {
                ...item,
                title:
                  item.title === "Новый диалог"
                    ? messageText.slice(0, 35)
                    : item.title,
                updatedAt: new Date().toISOString(),
              }
            : item,
        ),
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Ошибка ответа Heew AI");
    } finally {
      setLoading(false);
    }
  };

  // Confirm proposal
  const handleConfirmProposal = async (proposal: Proposal) => {
    setLoading(true);
    try {
      const res = await api<{ replayed: boolean; results: any[] }>(
        `/api/ai/copilot/proposals/${proposal.id}/confirm`,
        {
          method: "POST",
          headers: { "Idempotency-Key": crypto.randomUUID() },
          body: JSON.stringify({ commands: proposal.commands }),
        },
      );

      // Update proposal card status in conversation state
      setConversation((prev) => {
        if (!prev) return null;
        return {
          ...prev,
          messages: prev.messages.map((msg) => ({
            ...msg,
            cards: msg.cards.map((card) =>
              card.proposal?.id === proposal.id
                ? {
                    ...card,
                    proposal: {
                      ...card.proposal,
                      status: "confirmed",
                      results: res.results,
                    },
                  }
                : card,
            ),
          })),
        };
      });

      toast.success("Изменения успешно применены к базе данных");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Не удалось подтвердить действие");
    } finally {
      setLoading(false);
    }
  };

  // Feedback handler
  const handleFeedback = async (messageId: string, rating: string) => {
    try {
      await api("/api/ai/copilot/feedback", {
        method: "POST",
        body: JSON.stringify({ messageId, rating }),
      });
      toast.success("Спасибо! Оценка сохранена");
    } catch {
      toast.error("Не удалось сохранить оценку");
    }
  };

  // Voice recording toggle
  const toggleRecording = async () => {
    if (recording) {
      // Stop
      mediaRecorderRef.current?.stop();
      setRecording(false);
      if (timerRef.current) clearInterval(timerRef.current);
    } else {
      // Start
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const mediaRecorder = new MediaRecorder(stream);
        mediaRecorderRef.current = mediaRecorder;
        audioChunksRef.current = [];

        mediaRecorder.ondataavailable = (event) => {
          if (event.data.size > 0) audioChunksRef.current.push(event.data);
        };

        mediaRecorder.onstop = async () => {
          stream.getTracks().forEach((track) => track.stop());
          const audioBlob = new Blob(audioChunksRef.current, { type: "audio/webm" });

          // Convert to base64
          const reader = new FileReader();
          reader.readAsDataURL(audioBlob);
          reader.onloadend = async () => {
            const base64Audio = reader.result?.toString().split(",")[1];
            if (!base64Audio) return;

            setLoading(true);
            try {
              const transRes = await api<{ transcript: string }>(
                "/api/ai/copilot/transcriptions",
                {
                  method: "POST",
                  body: JSON.stringify({ audioBase64: base64Audio }),
                },
              );
              if (transRes.transcript) {
                setInput((prev) => (prev ? prev + " " + transRes.transcript : transRes.transcript));
                toast.success("Голос распознан");
              }
            } catch {
              toast.error("Не удалось транскрибировать голос");
            } finally {
              setLoading(false);
            }
          };
        };

        mediaRecorder.start(250);
        setRecording(true);
        setRecordSeconds(0);
        timerRef.current = setInterval(() => {
          setRecordSeconds((s) => s + 1);
        }, 1000);
      } catch {
        toast.error("Нет доступа к микрофону");
      }
    }
  };

  // Insert patient context into prompt
  const insertPatientContext = () => {
    if (!activeContext) return;
    const details = [
      activeContext.petName ? `Пациент: ${activeContext.petName}` : null,
      activeContext.species ? `Вид: ${activeContext.species}` : null,
      activeContext.breed ? `Порода: ${activeContext.breed}` : null,
      activeContext.weight ? `Вес: ${activeContext.weight} кг` : null,
      activeContext.reason ? `Повод: ${activeContext.reason}` : null,
    ]
      .filter(Boolean)
      .join(", ");

    setInput((prev) => (prev ? `${prev}\n[${details}]` : `[${details}] `));
  };

  // Filtered history
  const filteredHistory = useMemo(() => {
    if (!searchFilter.trim()) return history;
    const lower = searchFilter.toLowerCase();
    return history.filter((item) => item.title.toLowerCase().includes(lower));
  }, [history, searchFilter]);

  if (initializing) {
    return (
      <div className="flex h-full min-h-0 flex-1 items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="size-8 animate-spin text-primary" />
          <p className="text-sm font-medium text-muted-foreground">Запуск Heew AI Workspace…</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex h-full min-h-0 flex-1 items-center justify-center">
        <div className="flex flex-col items-center gap-3 text-center">
          <p className="text-sm font-semibold text-destructive">{error}</p>
          <Button size="sm" onClick={() => void loadInitial()}>Повторить попытку</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-1 w-full flex-col overflow-hidden bg-background">
      {/* Top Workspace Header */}
      <header className="flex h-13 shrink-0 items-center justify-between border-b border-border bg-card px-4 sm:px-6">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate(backRoute)}
            className="gap-1.5 text-xs text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-4" />
            <span className="hidden sm:inline">Назад</span>
          </Button>

          <div className="h-4 w-px bg-border" />

          <div className="flex items-center gap-2.5">
            <span className="flex size-7 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-xs">
              <Bot className="size-4" />
            </span>
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-bold tracking-tight text-foreground">Heew AI</h1>
              <span className="inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                Активен
              </span>
            </div>
          </div>
        </div>

        {/* Header Right Actions */}
        <div className="flex items-center gap-2">
          {activeContext?.petName && (
            <div className="flex items-center gap-1.5 rounded-lg border border-primary/20 bg-primary/5 px-2.5 py-1 text-xs text-primary">
              <PawPrint className="size-3.5 shrink-0" />
              <span className="font-medium truncate max-w-36">{activeContext.petName}</span>
              {activeContext.breed && (
                <span className="text-[11px] opacity-75 hidden md:inline truncate max-w-28">
                  ({activeContext.breed})
                </span>
              )}
            </div>
          )}

          {/* History Popover Menu */}
          <Popover open={historyOpen} onOpenChange={setHistoryOpen}>
            <PopoverTrigger
              render={
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1.5 text-xs"
                  title="История диалогов"
                >
                  <History className="size-3.5 text-muted-foreground" />
                  <span className="hidden sm:inline">Диалоги</span>
                  {history.length > 0 && (
                    <span className="text-[10px] text-muted-foreground">({history.length})</span>
                  )}
                </Button>
              }
            />
            <PopoverContent align="end" className="w-80 p-0 shadow-lg">
              <div className="p-2.5 border-b border-border">
                <div className="relative">
                  <Search className="absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" />
                  <Input
                    placeholder="Поиск диалогов…"
                    value={searchFilter}
                    onChange={(e) => setSearchFilter(e.target.value)}
                    className="h-8 pl-8 text-xs bg-background"
                  />
                </div>
              </div>

              <div className="max-h-72 overflow-y-auto p-1.5 space-y-0.5">
                {filteredHistory.length === 0 ? (
                  <p className="px-3 py-6 text-center text-xs text-muted-foreground">
                    Нет сохранённых диалогов
                  </p>
                ) : (
                  filteredHistory.map((item) => (
                    <button
                      key={item.id}
                      onClick={() => {
                        selectConversation(item.id);
                        setHistoryOpen(false);
                      }}
                      className={cn(
                        "flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-xs transition-colors",
                        conversation?.id === item.id
                          ? "bg-accent text-accent-foreground font-semibold"
                          : "text-muted-foreground hover:bg-muted hover:text-foreground",
                      )}
                    >
                      <div className="flex items-center gap-2 truncate flex-1 min-w-0">
                        <MessageSquare className="size-3.5 shrink-0 opacity-60" />
                        <span className="truncate">{item.title || "Диалог"}</span>
                      </div>
                      <ChevronRight className="size-3 shrink-0 opacity-40 ml-2" />
                    </button>
                  ))
                )}
              </div>
            </PopoverContent>
          </Popover>

          {/* New Conversation Button */}
          <Button
            variant="default"
            size="sm"
            onClick={startNewConversation}
            className="h-8 gap-1.5 text-xs"
          >
            <Plus className="size-3.5" />
            <span className="hidden sm:inline">Новый диалог</span>
          </Button>
        </div>
      </header>

      {/* Main Clean 1-Column Canvas */}
      <main className="flex min-w-0 flex-1 flex-col bg-muted/10 overflow-hidden">
        {/* Offline notification */}
        {!online && (
          <div className="flex items-center justify-center gap-2 bg-amber-500/15 px-4 py-2 text-xs font-medium text-amber-800 dark:text-amber-300 border-b border-amber-500/20">
            <WifiOff className="size-4" />
            Подключение к сети отсутствует. Ответы модели временно недоступны.
          </div>
        )}

        {/* Messages Stream */}
        <div className="flex-1 overflow-y-auto px-4 py-6">
          <div className="mx-auto max-w-3xl space-y-6">
            {/* Empty state when starting new chat */}
            {(!conversation?.messages || conversation.messages.length === 0) && (
              <div className="py-16 text-center">
                <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary mb-3.5">
                  <Sparkles className="size-6" />
                </div>
                <h2 className="text-base font-bold text-foreground">Чем я могу помочь?</h2>
                <p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground">
                  Опишите пациента, случай или требуемое действие обычными словами. Heew AI сопоставит данные с базой клиники и подготовит изменения на ваше согласование.
                </p>

                {/* Clean inline suggestions */}
                <div className="mt-8 grid gap-2.5 sm:grid-cols-2 text-left">
                  {PRESET_CATEGORIES[0].items.slice(0, 4).map((preset, idx) => (
                    <button
                      key={idx}
                      onClick={() => void sendMessage(preset.prompt)}
                      className="rounded-xl border border-border bg-card p-3 text-left hover:border-primary/40 hover:bg-muted/40 transition-all shadow-2xs"
                    >
                      <p className="text-xs font-semibold text-foreground">{preset.title}</p>
                      <p className="mt-1 line-clamp-2 text-[11px] text-muted-foreground">{preset.prompt}</p>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Message Stream */}
            {conversation?.messages.map((msg, index) => {
              const isUser = msg.role === "user";

              return (
                <div
                  key={msg.id || index}
                  className={cn(
                    "flex gap-3",
                    isUser ? "justify-end" : "justify-start",
                  )}
                >
                  {!isUser && (
                    <div className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-xs">
                      <Bot className="size-4" />
                    </div>
                  )}

                  <div className={cn("max-w-[88%] space-y-2", isUser && "text-right")}>
                    {/* Text Bubble */}
                    <div
                      className={cn(
                        "rounded-2xl px-4 py-3 text-sm shadow-2xs leading-relaxed",
                        isUser
                          ? "bg-primary text-primary-foreground text-left"
                          : "bg-card border border-border text-card-foreground text-left",
                      )}
                    >
                      <p className="whitespace-pre-wrap">{msg.content}</p>

                      {/* Render Cards: Typo Alerts, Candidate links, Proposals */}
                      {mergeProposalCard(msg.cards).map((card, cIdx) => (
                        <div
                          key={card.proposal?.id ?? `${card.kind}-${cIdx}`}
                          className="mt-3 space-y-2.5"
                        >
                          {/* Typo Detected Notice */}
                          {card.kind === "typo_detected" && (
                            <div className="rounded-lg border border-amber-300 dark:border-amber-800/60 bg-amber-50/80 dark:bg-amber-950/30 p-2.5 text-xs text-amber-900 dark:text-amber-200">
                              <div className="flex items-center gap-1.5 font-semibold text-amber-800 dark:text-amber-300 mb-0.5">
                                <AlertTriangle className="size-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                                <span>{card.title}</span>
                              </div>
                              <p className="text-[11px] leading-relaxed text-amber-800/90 dark:text-amber-300/90">
                                {card.message}
                              </p>
                            </div>
                          )}

                          {/* Candidates List */}
                          {card.candidates && card.candidates.length > 0 && (
                            <div className="space-y-1.5 rounded-lg border border-border/80 bg-muted/40 p-2.5">
                              <p className="text-xs font-semibold text-foreground">{card.title}</p>
                              {card.candidates.map((cand) => (
                                <button
                                  key={`${cand.entity}:${cand.id}`}
                                  onClick={() => navigate(cand.href)}
                                  className="flex w-full items-center justify-between rounded-md bg-background p-2 text-left hover:bg-accent transition-colors"
                                >
                                  <div>
                                    <p className="text-xs font-medium text-primary">{cand.label}</p>
                                    <p className="text-[10px] text-muted-foreground">{cand.secondary}</p>
                                  </div>
                                  <ExternalLink className="size-3 text-muted-foreground" />
                                </button>
                              ))}
                            </div>
                          )}

                          {/* Proposals Card */}
                          {card.proposal && (
                            <ProposalCard
                              proposal={card.proposal}
                              busy={loading}
                              onConfirm={handleConfirmProposal}
                            />
                          )}
                        </div>
                      ))}
                    </div>

                    {/* Message Actions / Copy & Feedback */}
                    {!isUser && (
                      <div className="flex items-center gap-2 px-1 text-xs text-muted-foreground">
                        <button
                          onClick={() => {
                            navigator.clipboard.writeText(msg.content);
                            toast.success("Скопировано в буфер");
                          }}
                          className="flex items-center gap-1 hover:text-foreground transition-colors"
                          title="Скопировать ответ"
                        >
                          <Copy className="size-3" />
                          <span>Копировать</span>
                        </button>

                        <span className="opacity-40">·</span>

                        <button
                          onClick={() => handleFeedback(msg.id, "helpful")}
                          className="flex items-center gap-1 hover:text-foreground transition-colors"
                          title="Полезный ответ"
                        >
                          <ThumbsUp className="size-3" />
                          <span>Полезно</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {isUser && (
                    <div className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground border border-border shadow-xs">
                      <User className="size-4" />
                    </div>
                  )}
                </div>
              );
            })}

            {/* Loading indicator */}
            {loading && (
              <div className="flex items-center gap-3">
                <div className="flex size-8 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-xs">
                  <Bot className="size-4" />
                </div>
                <div className="flex items-center gap-2 rounded-2xl border border-border bg-card px-4 py-3 text-xs text-muted-foreground shadow-2xs">
                  <Loader2 className="size-3.5 animate-spin text-primary" />
                  <span>Heew AI анализирует данные и сопоставляет с базой клиники…</span>
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>
        </div>

        {/* Bottom Chat Input Box */}
        <div className="shrink-0 border-t border-border bg-card p-3 sm:p-4">
          <div className="mx-auto max-w-3xl space-y-2">
            {/* Context bar above input */}
            {activeContext?.petName && (
              <div className="flex items-center justify-between rounded-lg bg-muted/60 px-3 py-1.5 text-xs">
                <div className="flex items-center gap-2 text-muted-foreground min-w-0">
                  <Info className="size-3.5 text-primary shrink-0" />
                  <span className="truncate">
                    Контекст: <strong className="text-foreground">{activeContext.petName}</strong>
                    {activeContext.ownerName && ` (Владелец: ${activeContext.ownerName})`}
                  </span>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={insertPatientContext}
                  className="h-6 px-2 text-[11px] text-primary hover:text-primary shrink-0"
                >
                  Вставить данные в запрос
                </Button>
              </div>
            )}

            {/* Textarea Box */}
            <div className="relative flex items-end gap-2 rounded-xl border border-border bg-background p-2 shadow-xs focus-within:ring-1 focus-within:ring-primary">
              <Textarea
                value={input}
                disabled={loading}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void sendMessage();
                  }
                }}
                placeholder="Напишите задачу, симптомы пациента или вопрос (Enter для отправки)…"
                rows={2}
                className="min-h-[52px] max-h-36 resize-none border-0 p-1.5 text-sm shadow-none focus-visible:ring-0"
              />

              <div className="flex items-center gap-1 shrink-0 pb-1">
                {/* Voice input button */}
                <Button
                  type="button"
                  variant={recording ? "destructive" : "ghost"}
                  size="icon-sm"
                  onClick={toggleRecording}
                  title={recording ? `Остановить запись (${recordSeconds}с)` : "Голосовой ввод"}
                  className={cn(recording && "animate-pulse")}
                >
                  {recording ? <MicOff className="size-4" /> : <Mic className="size-4" />}
                </Button>

                {/* Send button */}
                <Button
                  type="button"
                  size="icon-sm"
                  disabled={!input.trim() || loading}
                  onClick={() => void sendMessage()}
                  title="Отправить сообщение"
                >
                  {loading ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
                </Button>
              </div>
            </div>

            {/* Privacy / Safety note */}
            <div className="flex items-center justify-between px-1 text-[11px] text-muted-foreground">
              <span className="flex items-center gap-1">
                <ShieldCheck className="size-3.5 text-emerald-600 shrink-0" />
                Все действия требуют подтверждения врачом перед сохранением в базу.
              </span>
              <span className="hidden sm:inline">Shift+Enter — перенос строки</span>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
