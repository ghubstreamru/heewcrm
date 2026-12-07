import { useEffect, useMemo, useState } from "react";
import { Loader2, ShieldCheck, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/auth-context";
import { CustomSelect } from "@/components/ui/custom-select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  SETTINGS_BTN_PRIMARY,
  SETTINGS_BTN_SECONDARY,
  SettingsPanel,
} from "@/components/settings/settings-ui";
import { cn } from "@/lib/utils";

type UsagePoint = {
  date: string;
  inputTokens: number;
  outputTokens: number;
  runs: number;
};
type PurposeUsage = {
  purpose: string;
  inputTokens: number;
  outputTokens: number;
  runs: number;
};
type CatalogModel = {
  id: string;
  name: string;
  qualityTier?: string;
};
type ClinicAgent = {
  id: string;
  code: string;
  name: string;
  systemPrompt?: string;
  tools: string[];
  dataClasses: string[];
  roleIds?: number[];
  status: "active" | "deactivated";
};
type ClinicRoleOption = {
  id: number;
  code: string;
  name: string;
};
type Catalog = {
  settings: {
    routingMode: "auto" | "manual";
    defaultModelId: string | null;
    monthlyCreditLimit: number;
    grantedCredits?: number;
    effectiveCreditLimit?: number;
    retentionDays: number;
    enabled: boolean;
    usedCredits: number;
  };
  models?: CatalogModel[];
  agents?: ClinicAgent[];
  roles?: ClinicRoleOption[];
  usage?: {
    inputTokens: number;
    outputTokens: number;
    runs: number;
    trend: UsagePoint[];
    purposes: PurposeUsage[];
  };
};
type BuilderKind = "field" | "view" | "workflow" | "object" | "relation";
type BuilderPreview = {
  id: string;
  status: string;
  kind: BuilderKind;
  proposal: unknown;
  nextStep?: string;
  impact: {
    creates?: string[];
    updates?: string[];
    destroys?: string[];
    warnings?: string[];
  };
};

const ruPlural = new Intl.PluralRules("ru-RU");
function pluralRu(count: number, one: string, few: string, many: string) {
  const form = ruPlural.select(Math.abs(count));
  if (form === "one") return `${count.toLocaleString("ru-RU")} ${one}`;
  if (form === "few") return `${count.toLocaleString("ru-RU")} ${few}`;
  return `${count.toLocaleString("ru-RU")} ${many}`;
}

function fmtCompact(value: number) {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1).replace(/\.0$/, "")}k`;
  return String(Math.round(value));
}

const CASES: Array<{ title: string; text: string; kind: BuilderKind }> = [
  {
    title: "Пациенты с хроническими заболеваниями",
    text: "Создай представление питомцев с активными хроническими заболеваниями, просроченным контрольным визитом и телефоном владельца для обзвона.",
    kind: "view",
  },
  {
    title: "Напоминание после операции",
    text: "Подготовь автоматизацию: через два дня после завершённой операции создать задачу врачу проверить состояние питомца и связаться с владельцем.",
    kind: "workflow",
  },
  {
    title: "Поле для оценки боли",
    text: "Добавь в карточку приёма обязательное поле «Оценка боли» со значениями от 0 до 10 и понятной подсказкой для врача.",
    kind: "field",
  },
];

const PURPOSE_LABELS: Record<string, string> = {
  chat: "Ответы AI",
  builder: "Конструктор",
  clinical: "Клинические черновики",
  transcription: "Распознавание речи",
  copilot: "Heew AI",
  copilot_agent_plan: "Heew AI",
  workflow: "Автоматизации",
};

const KIND_LABELS: Record<BuilderKind, string> = {
  field: "Поле",
  view: "Представление",
  workflow: "Автоматизация",
  object: "Раздел данных",
  relation: "Связь данных",
};

const KIND_OPTIONS = Object.entries(KIND_LABELS).map(([value, label]) => ({
  value,
  label,
}));

const TOOL_LABELS: Record<string, string> = {
  "records.read": "Чтение записей CRM",
  "metrics.read": "Показатели клиники",
  "views.preview": "Черновики представлений",
  "schema.preview": "Черновики полей и разделов",
  "clinical.draft": "Клинические черновики",
};

const DATA_CLASS_LABELS: Record<string, string> = {
  general: "Общие справочники",
  operational: "Расписание и задачи",
  personal: "Контакты клиентов",
  medical: "Медицинские данные",
  financial: "Счета и оплаты",
};

const AGENT_PRESETS = [
  {
    name: "Клинический ассистент врача",
    code: "doctor_clinical_assistant",
    systemPrompt:
      "Помогай врачу структурировать жалобы, анамнез и сводку по пациенту. Не ставь автономный диагноз и не назначай лечение без подтверждения врача.",
    tools: ["records.read", "clinical.draft"],
    dataClasses: ["general", "operational", "personal", "medical"],
    roleCodeHint: "doctor",
  },
  {
    name: "Помощник регистратуры",
    code: "reception_assistant",
    systemPrompt:
      "Помогай администратору находить клиентов и питомцев, проверять свободные окна расписания и ставить задачи на звонок. Не давай клинических советов.",
    tools: ["records.read", "metrics.read"],
    dataClasses: ["general", "operational", "personal"],
    roleCodeHint: "registrar",
  },
];

const fmtNum = (value: number) => value.toLocaleString("ru-RU");

const api = async <T,>(url: string, options?: RequestInit): Promise<T> => {
  const response = await fetch(url, { credentials: "same-origin", ...options });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || "Операция не выполнена");
  return payload;
};

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

export function AiModelsSettingsPage() {
  const { user } = useAuth();
  const [subTab, setSubTab] = useState<"usage" | "builder" | "agents" | "settings">("usage");
  const [data, setData] = useState<Catalog | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [builder, setBuilder] = useState("");
  const [builderKind, setBuilderKind] = useState<BuilderKind>("field");
  const [preview, setPreview] = useState<BuilderPreview | null>(null);
  const [agentForm, setAgentForm] = useState<{
    id: string;
    name: string;
    code: string;
    systemPrompt: string;
    tools: string[];
    dataClasses: string[];
    roleIds: number[];
  }>({
    id: "",
    name: "",
    code: "",
    systemPrompt: "",
    tools: ["records.read"],
    dataClasses: ["general", "operational"],
    roleIds: [],
  });

  const canManage = Boolean(user?.permissions.includes("ai.manage"));
  const canBuilder = Boolean(user?.permissions.includes("ai.builder"));

  const load = async () => {
    try {
      setError("");
      setData(await api<Catalog>("/api/ai/catalog"));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Ошибка загрузки");
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Ошибка");
    } finally {
      setBusy(false);
    }
  };

  if (error) {
    return (
      <SettingsPanel
        title="Heew AI недоступен"
        description={error}
        actions={
          <button
            type="button"
            className={SETTINGS_BTN_SECONDARY}
            onClick={() => void load()}
          >
            Повторить
          </button>
        }
      >
        <p className="text-[13px] text-[#525866]">
          Не удалось получить данные AI-платформы. Повторите запрос позже.
        </p>
      </SettingsPanel>
    );
  }

  if (!data) {
    return (
      <div className="flex min-h-48 items-center justify-center gap-2 text-[13px] text-[#525866]">
        <Loader2 className="size-4 animate-spin" aria-label="Загрузка" />
        Загрузка Heew AI…
      </div>
    );
  }

  const usage = data.usage || {
    inputTokens: 0,
    outputTokens: 0,
    runs: 0,
    trend: [],
    purposes: [],
  };
  const totalTokens = usage.inputTokens + usage.outputTokens;
  const effectiveLimit =
    data.settings.effectiveCreditLimit ??
    data.settings.monthlyCreditLimit + (data.settings.grantedCredits || 0);
  const creditPercent =
    effectiveLimit > 0
      ? Math.min(100, Math.round((data.settings.usedCredits / effectiveLimit) * 100))
      : 0;
  const publishedModelsCount = data.models?.length || 0;
  const showSubTabs = canBuilder || canManage;

  const statusIndicator = !data.settings.enabled
    ? { dot: "bg-[#B42318]", text: "Heew AI отключён для клиники" }
    : publishedModelsCount > 0
      ? {
          dot: "bg-[#0F766E]",
          text: `Активен · подключено ${pluralRu(publishedModelsCount, "модель", "модели", "моделей")}`,
        }
      : {
          dot: "bg-[#98A2B3]",
          text: "Локальный режим · модели не опубликованы платформой",
        };

  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {showSubTabs ? (
          <div className="inline-flex rounded-lg border border-[#E4E7EC] bg-white p-0.5">
            <button
              type="button"
              onClick={() => setSubTab("usage")}
              className={cn(
                "rounded-md px-3 py-1 text-[12px] font-medium transition-colors",
                subTab === "usage"
                  ? "bg-[#F3F4F6] text-[#111318]"
                  : "text-[#525866] hover:text-[#111318]",
              )}
            >
              Использование
            </button>
            {canBuilder && (
              <button
                type="button"
                onClick={() => setSubTab("builder")}
                className={cn(
                  "rounded-md px-3 py-1 text-[12px] font-medium transition-colors",
                  subTab === "builder"
                    ? "bg-[#F3F4F6] text-[#111318]"
                    : "text-[#525866] hover:text-[#111318]",
                )}
              >
                Конструктор
              </button>
            )}
            {canManage && (
              <>
                <button
                  type="button"
                  onClick={() => setSubTab("agents")}
                  className={cn(
                    "rounded-md px-3 py-1 text-[12px] font-medium transition-colors",
                    subTab === "agents"
                      ? "bg-[#F3F4F6] text-[#111318]"
                      : "text-[#525866] hover:text-[#111318]",
                  )}
                >
                  Агенты и роли
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab("settings")}
                  className={cn(
                    "rounded-md px-3 py-1 text-[12px] font-medium transition-colors",
                    subTab === "settings"
                      ? "bg-[#F3F4F6] text-[#111318]"
                      : "text-[#525866] hover:text-[#111318]",
                  )}
                >
                  Лимиты и хранение
                </button>
              </>
            )}
          </div>
        ) : (
          <span />
        )}
        <div className="inline-flex items-center gap-2 text-[12px] text-[#525866]">
          <span className={cn("size-1.5 shrink-0 rounded-full", statusIndicator.dot)} />
          <span>{statusIndicator.text}</span>
        </div>
      </div>

      {subTab === "usage" && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 divide-x divide-[#EEF0F3] overflow-hidden rounded-xl border border-[#E4E7EC] bg-white lg:grid-cols-4">
            <KpiCell
              label="Токенов за месяц"
              value={fmtNum(totalTokens)}
              hint={pluralRu(usage.runs, "запрос", "запроса", "запросов")}
            />
            <KpiCell
              label="Входящие токены"
              value={fmtNum(usage.inputTokens)}
              hint="Запросы и контекст"
            />
            <KpiCell
              label="Исходящие токены"
              value={fmtNum(usage.outputTokens)}
              hint="Ответы Heew AI"
            />
            <KpiCell
              label="Лимит единиц"
              value={`${fmtNum(data.settings.usedCredits)} / ${fmtNum(effectiveLimit)}`}
              hint={
                data.settings.grantedCredits
                  ? `Использовано ${creditPercent}% · +${fmtNum(data.settings.grantedCredits)} бонусных`
                  : `Использовано ${creditPercent}%`
              }
            />
          </div>

          <div className="grid gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(260px,1fr)]">
            <SettingsPanel
              title="Токены за последние 14 дней"
              description="Входящие и исходящие токены по завершённым запросам."
            >
              <TokenChart points={usage.trend} />
            </SettingsPanel>
            <SettingsPanel
              title="Распределение по задачам"
              description="Расход за текущий месяц."
            >
              <PurposeBreakdown items={usage.purposes} />
            </SettingsPanel>
          </div>
        </div>
      )}

      {subTab === "builder" && canBuilder && (
        <SettingsPanel
          title="AI-конструктор для клиники"
          description="Опишите нужное изменение обычными словами. Heew AI подготовит черновик и покажет последствия — ничего не опубликуется автоматически."
        >
          <div className="space-y-5">
            <div>
              <p className="mb-2 text-[12px] font-medium text-[#525866]">
                Примеры запросов
              </p>
              <div className="grid gap-2.5 lg:grid-cols-3">
                {CASES.map((item) => (
                  <button
                    key={item.title}
                    type="button"
                    className="rounded-lg border border-[#E4E7EC] bg-[#FAFBFB] p-3 text-left transition-colors hover:border-[#111318]/30 hover:bg-white"
                    onClick={() => {
                      setBuilder(item.text);
                      setBuilderKind(item.kind);
                      setPreview(null);
                    }}
                  >
                    <span className="block text-[13px] font-medium text-[#111318]">
                      {item.title}
                    </span>
                    <span className="mt-1 block text-[12px] leading-5 text-[#525866]">
                      {item.text}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-[220px_1fr]">
              <div className="space-y-1.5">
                <Label className="text-[12px] font-medium text-[#525866]">
                  Что создать
                </Label>
                <CustomSelect
                  value={builderKind}
                  onChange={(value) => setBuilderKind(value as BuilderKind)}
                  options={KIND_OPTIONS}
                  ariaLabel="Тип создаваемого элемента"
                />
              </div>
              <div className="space-y-1.5">
                <Label
                  htmlFor="ai-builder-request"
                  className="text-[12px] font-medium text-[#525866]"
                >
                  Опишите результат
                </Label>
                <Textarea
                  id="ai-builder-request"
                  value={builder}
                  onChange={(event) => setBuilder(event.target.value)}
                  rows={4}
                  placeholder="Например: покажи пациентов, которым пора на повторный осмотр…"
                  className="border-[#E4E7EC] text-[13px]"
                />
              </div>
            </div>

            <button
              type="button"
              className={SETTINGS_BTN_PRIMARY}
              disabled={busy || !builder.trim()}
              onClick={() =>
                void run(async () =>
                  setPreview(
                    await api<BuilderPreview>(
                      "/api/ai/builder/preview",
                      json("POST", { kind: builderKind, prompt: builder }),
                    ),
                  ),
                )
              }
            >
              {busy ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Sparkles className="size-3.5" />
              )}
              Подготовить черновик
            </button>

            {preview && (
              <div className="space-y-3 rounded-xl border border-[#E4E7EC] bg-[#FAFBFB] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-[13px] font-semibold text-[#111318]">
                      Черновик готов · {KIND_LABELS[preview.kind]}
                    </p>
                    <p className="text-[12px] text-[#525866]">
                      Проверьте структуру и последствия перед подтверждением.
                    </p>
                  </div>
                  <button
                    type="button"
                    className={SETTINGS_BTN_PRIMARY}
                    disabled={preview.status === "confirmed" || busy}
                    onClick={() =>
                      void run(async () => {
                        const confirmed = await api<BuilderPreview>(
                          `/api/ai/builder/preview/${preview.id}/confirm`,
                          json("POST", {}),
                        );
                        setPreview({
                          ...confirmed,
                          kind: confirmed.kind || preview.kind,
                        });
                        toast.success("Черновик подтверждён");
                      })
                    }
                  >
                    <ShieldCheck className="size-3.5" />
                    {preview.status === "confirmed"
                      ? "Черновик подтверждён"
                      : "Подтвердить черновик"}
                  </button>
                </div>
                {preview.nextStep && (
                  <p className="text-[12px] text-[#0F766E]">{preview.nextStep}</p>
                )}
                {preview.impact.warnings?.map((warning) => (
                  <p key={warning} className="text-[12px] text-[#B42318]">
                    {warning
                      .replace(/preview/gi, "черновик")
                      .replace(/backend/gi, "серверной")}
                  </p>
                ))}
                <BuilderProposalSummary proposal={preview.proposal} />
                <details className="rounded-lg border border-[#E4E7EC] bg-white">
                  <summary className="cursor-pointer px-3 py-2 text-[12px] font-medium text-[#525866] hover:text-[#111318]">
                    Техническая структура черновика
                  </summary>
                  <pre className="max-h-72 overflow-auto border-t border-[#EEF0F3] p-3 text-[11px] text-[#111318]">
                    {JSON.stringify(preview.proposal, null, 2)}
                  </pre>
                </details>
              </div>
            )}
          </div>
        </SettingsPanel>
      )}

      {subTab === "agents" && canManage && (
        <div className="space-y-5">
          <SettingsPanel
            title="Настроенные AI-агенты"
            description="Ограничьте инструкции, инструменты и классы данных для разных ролей клиники. Права доступа роли всегда имеют приоритет."
          >
            {!data.agents?.length ? (
              <div className="rounded-lg border border-dashed border-[#E4E7EC] px-4 py-6 text-center text-[13px] text-[#525866]">
                Ролевые агенты пока не созданы. Выберите готовый шаблон ниже или настройте агента вручную.
              </div>
            ) : (
              <div className="divide-y divide-[#EEF0F3] rounded-lg border border-[#E4E7EC]">
                {data.agents.map((agent) => {
                  const assignedRoleNames = (agent.roleIds || [])
                    .map((id) => data.roles?.find((r) => r.id === id)?.name)
                    .filter(Boolean);
                  return (
                    <div
                      key={agent.id}
                      className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 text-[13px]"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-[#111318]">
                            {agent.name}
                          </span>
                          <span className="inline-flex items-center gap-1.5 text-[11.5px] text-[#525866]">
                            <span
                              className={cn(
                                "size-1.5 rounded-full",
                                agent.status === "active"
                                  ? "bg-[#0F766E]"
                                  : "bg-[#B42318]",
                              )}
                            />
                            {agent.status === "active" ? "Активен" : "Отключён"}
                          </span>
                        </div>
                        <p className="text-[12px] text-[#525866]">
                          Роли:{" "}
                          {assignedRoleNames.length > 0
                            ? assignedRoleNames.join(", ")
                            : "Все роли с правом доступа к AI"}
                        </p>
                        <p className="text-[11.5px] text-[#868C98]">
                          Данные:{" "}
                          {agent.dataClasses
                            .map((c) => DATA_CLASS_LABELS[c] || c)
                            .join(", ")}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            setAgentForm({
                              id: agent.id,
                              name: agent.name,
                              code: agent.code,
                              systemPrompt: agent.systemPrompt || "",
                              tools: agent.tools || ["records.read"],
                              dataClasses: agent.dataClasses || ["general", "operational"],
                              roleIds: agent.roleIds || [],
                            })
                          }
                          className={SETTINGS_BTN_SECONDARY}
                        >
                          Изменить
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void run(async () => {
                              const nextStatus =
                                agent.status === "active" ? "deactivated" : "active";
                              await api(
                                "/api/ai/agents",
                                json("POST", { id: agent.id, status: nextStatus }),
                              );
                              await load();
                              toast.success(
                                nextStatus === "active"
                                  ? "Агент включён"
                                  : "Агент отключён",
                              );
                            })
                          }
                          className={SETTINGS_BTN_SECONDARY}
                        >
                          {agent.status === "active" ? "Отключить" : "Включить"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </SettingsPanel>

          <SettingsPanel
            title={agentForm.id ? "Редактировать AI-агента" : "Новый AI-агент"}
            description="Выберите шаблон роли или задайте собственные ограничения."
            actions={
              agentForm.id ? (
                <button
                  type="button"
                  className={SETTINGS_BTN_SECONDARY}
                  onClick={() =>
                    setAgentForm({
                      id: "",
                      name: "",
                      code: "",
                      systemPrompt: "",
                      tools: ["records.read"],
                      dataClasses: ["general", "operational"],
                      roleIds: [],
                    })
                  }
                >
                  Создать нового
                </button>
              ) : undefined
            }
          >
            <div className="space-y-4">
              {!agentForm.id && (
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {AGENT_PRESETS.map((preset) => (
                    <button
                      key={preset.code}
                      type="button"
                      onClick={() => {
                        const matchingRole = data.roles?.find(
                          (r) => r.code === preset.roleCodeHint,
                        );
                        setAgentForm({
                          id: "",
                          name: preset.name,
                          code: preset.code,
                          systemPrompt: preset.systemPrompt,
                          tools: preset.tools,
                          dataClasses: preset.dataClasses,
                          roleIds: matchingRole ? [matchingRole.id] : [],
                        });
                      }}
                      className="rounded-lg border border-[#E4E7EC] bg-[#FAFBFB] p-3 text-left transition-colors hover:border-[#111318]/30 hover:bg-white"
                    >
                      <span className="block text-[13px] font-medium text-[#111318]">
                        {preset.name}
                      </span>
                      <span className="mt-1 block text-[12px] text-[#525866]">
                        {preset.systemPrompt.slice(0, 96)}…
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label className="text-[12px] font-medium text-[#525866]">
                    Название агента
                  </Label>
                  <Input
                    value={agentForm.name}
                    onChange={(e) =>
                      setAgentForm({ ...agentForm, name: e.target.value })
                    }
                    placeholder="Например, Клинический ассистент"
                    className="h-9 border-[#E4E7EC] text-[13px]"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-[12px] font-medium text-[#525866]">
                    Внутренний код (латиница)
                  </Label>
                  <Input
                    value={agentForm.code}
                    disabled={Boolean(agentForm.id)}
                    onChange={(e) =>
                      setAgentForm({ ...agentForm, code: e.target.value })
                    }
                    placeholder="doctor_assistant"
                    className="h-9 border-[#E4E7EC] text-[13px]"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-[12px] font-medium text-[#525866]">
                  Инструкция и границы поведения
                </Label>
                <Textarea
                  rows={3}
                  value={agentForm.systemPrompt}
                  onChange={(e) =>
                    setAgentForm({ ...agentForm, systemPrompt: e.target.value })
                  }
                  placeholder="Опишите, какие задачи агент решает и чего делать не должен…"
                  className="border-[#E4E7EC] text-[13px]"
                />
              </div>

              <div className="grid gap-4 lg:grid-cols-3">
                <div className="space-y-2">
                  <p className="text-[12px] font-medium text-[#525866]">
                    Разрешённые инструменты
                  </p>
                  <div className="space-y-1.5">
                    {Object.entries(TOOL_LABELS).map(([toolCode, label]) => {
                      const checked = agentForm.tools.includes(toolCode);
                      return (
                        <label
                          key={toolCode}
                          className="flex cursor-pointer items-center gap-2 text-[12.5px] text-[#111318]"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setAgentForm((prev) => ({
                                ...prev,
                                tools: checked
                                  ? prev.tools.filter((t) => t !== toolCode)
                                  : [...prev.tools, toolCode],
                              }))
                            }
                            className="size-3.5 accent-[#0F766E]"
                          />
                          <span>{label}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="text-[12px] font-medium text-[#525866]">
                    Классы данных
                  </p>
                  <div className="space-y-1.5">
                    {Object.entries(DATA_CLASS_LABELS).map(([clsCode, label]) => {
                      const checked = agentForm.dataClasses.includes(clsCode);
                      return (
                        <label
                          key={clsCode}
                          className="flex cursor-pointer items-center gap-2 text-[12.5px] text-[#111318]"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setAgentForm((prev) => ({
                                ...prev,
                                dataClasses: checked
                                  ? prev.dataClasses.filter((c) => c !== clsCode)
                                  : [...prev.dataClasses, clsCode],
                              }))
                            }
                            className="size-3.5 accent-[#0F766E]"
                          />
                          <span>{label}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="text-[12px] font-medium text-[#525866]">
                    Доступно ролям (пусто = всем)
                  </p>
                  <div className="max-h-36 space-y-1.5 overflow-y-auto">
                    {(data.roles || []).map((role) => {
                      const checked = agentForm.roleIds.includes(role.id);
                      return (
                        <label
                          key={role.id}
                          className="flex cursor-pointer items-center gap-2 text-[12.5px] text-[#111318]"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setAgentForm((prev) => ({
                                ...prev,
                                roleIds: checked
                                  ? prev.roleIds.filter((r) => r !== role.id)
                                  : [...prev.roleIds, role.id],
                              }))
                            }
                            className="size-3.5 accent-[#0F766E]"
                          />
                          <span>{role.name}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div>
                <button
                  type="button"
                  className={SETTINGS_BTN_PRIMARY}
                  disabled={
                    busy ||
                    !agentForm.name.trim() ||
                    (!agentForm.id && !agentForm.code.trim())
                  }
                  onClick={() =>
                    void run(async () => {
                      await api(
                        "/api/ai/agents",
                        json("POST", {
                          ...(agentForm.id ? { id: agentForm.id } : { code: agentForm.code }),
                          name: agentForm.name,
                          systemPrompt: agentForm.systemPrompt,
                          tools: agentForm.tools,
                          dataClasses: agentForm.dataClasses,
                          roleIds: agentForm.roleIds,
                        }),
                      );
                      setAgentForm({
                        id: "",
                        name: "",
                        code: "",
                        systemPrompt: "",
                        tools: ["records.read"],
                        dataClasses: ["general", "operational"],
                        roleIds: [],
                      });
                      await load();
                      toast.success(
                        agentForm.id ? "AI-агент обновлён" : "AI-агент создан",
                      );
                    })
                  }
                >
                  {busy && <Loader2 className="size-3.5 animate-spin" />}
                  {agentForm.id ? "Сохранить изменения" : "Создать агента"}
                </button>
              </div>
            </div>
          </SettingsPanel>
        </div>
      )}

      {subTab === "settings" && canManage && (
        <SettingsPanel
          title="Лимиты и срок хранения"
          description="Лимит защищает клинику от непредвиденного расхода. Текст AI-запросов автоматически очищается по истечении срока хранения."
        >
          <div className="space-y-5">
            <div className="flex items-center justify-between gap-4 border-b border-[#EEF0F3] pb-4">
              <div>
                <p className="text-[13px] font-medium text-[#111318]">
                  Использовать Heew AI в клинике
                </p>
                <p className="mt-0.5 text-[12px] text-[#525866]">
                  При отключении сотрудники не смогут отправлять новые запросы ассистенту и конструктору.
                </p>
              </div>
              <Switch
                aria-label="Включить Heew AI для клиники"
                checked={data.settings.enabled}
                onCheckedChange={(checked) =>
                  setData({
                    ...data,
                    settings: { ...data.settings, enabled: checked },
                  })
                }
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label
                  htmlFor="credit-limit"
                  className="text-[12px] font-medium text-[#525866]"
                >
                  Месячный лимит внутренних единиц
                </Label>
                <Input
                  id="credit-limit"
                  type="number"
                  min="0"
                  value={data.settings.monthlyCreditLimit}
                  onChange={(event) =>
                    setData({
                      ...data,
                      settings: {
                        ...data.settings,
                        monthlyCreditLimit: Math.max(0, Math.floor(Number(event.target.value) || 0)),
                      },
                    })
                  }
                  className="h-9 border-[#E4E7EC] text-[13px] tabular-nums"
                />
              </div>
              <div className="space-y-1.5">
                <Label
                  htmlFor="retention"
                  className="text-[12px] font-medium text-[#525866]"
                >
                  Срок хранения текста, дней (1–365)
                </Label>
                <Input
                  id="retention"
                  type="number"
                  min="1"
                  max="365"
                  value={data.settings.retentionDays}
                  onChange={(event) =>
                    setData({
                      ...data,
                      settings: {
                        ...data.settings,
                        retentionDays: Math.min(365, Math.max(1, Math.floor(Number(event.target.value) || 1))),
                      },
                    })
                  }
                  className="h-9 border-[#E4E7EC] text-[13px] tabular-nums"
                />
              </div>
              <div className="sm:col-span-2">
                <button
                  type="button"
                  className={SETTINGS_BTN_PRIMARY}
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      setData(
                        await api<Catalog>(
                          "/api/ai/settings",
                          json("PUT", data.settings),
                        ),
                      );
                      toast.success("Настройки Heew AI сохранены");
                    })
                  }
                >
                  {busy && <Loader2 className="size-3.5 animate-spin" />}
                  Сохранить
                </button>
              </div>
            </div>
          </div>
        </SettingsPanel>
      )}
    </div>
  );
}

function KpiCell({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint: string;
}) {
  return (
    <div className="px-5 py-4">
      <div className="text-[12px] text-[#525866]">{label}</div>
      <div className="mt-1 font-heading text-[20px] font-semibold tracking-[-0.02em] tabular-nums text-[#111318]">
        {value}
      </div>
      <div className="mt-0.5 text-[11px] text-[#868C98]">{hint}</div>
    </div>
  );
}

function BuilderProposalSummary({ proposal }: { proposal: unknown }) {
  if (!proposal || typeof proposal !== "object") return null;
  const obj = proposal as Record<string, unknown>;
  const entries = [
    ["Название", obj.name || obj.label || obj.title],
    ["Описание", obj.description],
    ["Объект", obj.object || obj.objectCode || obj.entity],
    ["Тип данных", obj.dataType || obj.type],
  ].filter(([, val]) => typeof val === "string" && val.trim().length > 0) as Array<
    [string, string]
  >;
  if (!entries.length) return null;
  return (
    <dl className="grid gap-1.5 rounded-lg border border-[#E4E7EC] bg-white px-3 py-2.5 text-[12px]">
      {entries.map(([label, val]) => (
        <div key={label} className="grid grid-cols-[110px_minmax(0,1fr)] gap-2">
          <dt className="text-[#868C98]">{label}</dt>
          <dd className="text-[#111318]">{val}</dd>
        </div>
      ))}
    </dl>
  );
}

function TokenChart({ points }: { points: UsagePoint[] }) {
  const width = 720;
  const height = 220;
  const padLeft = 46;
  const padRight = 18;
  const padY = 24;
  const max = Math.max(
    1,
    ...points.map((point) => point.inputTokens + point.outputTokens),
  );
  const path = useMemo(
    () =>
      points
        .map((point, index) => {
          const x =
            padLeft +
            index * ((width - padLeft - padRight) / Math.max(1, points.length - 1));
          const y =
            height -
            padY -
            ((point.inputTokens + point.outputTokens) / max) *
              (height - padY * 2);
          return `${index ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(" "),
    [points, max],
  );

  if (!points.some((point) => point.inputTokens + point.outputTokens > 0)) {
    return (
      <div className="flex h-48 items-center justify-center rounded-lg border border-dashed border-[#E4E7EC] text-[13px] text-[#525866]">
        Данных пока нет — график появится после первого запроса.
      </div>
    );
  }

  return (
    <div>
      <svg
        className="h-auto w-full"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="График расхода токенов за 14 дней"
      >
        <defs>
          <linearGradient id="token-area-v3" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#0F766E" stopOpacity="0.18" />
            <stop offset="1" stopColor="#0F766E" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 0.5, 1].map((ratio) => {
          const y = padY + ratio * (height - padY * 2);
          const tickVal = Math.round(max * (1 - ratio));
          return (
            <g key={ratio}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={y}
                y2={y}
                stroke="#EEF0F3"
                strokeDasharray="4 6"
              />
              <text
                x={padLeft - 8}
                y={y + 3.5}
                textAnchor="end"
                fontSize="10.5"
                fill="#868C98"
              >
                {fmtCompact(tickVal)}
              </text>
            </g>
          );
        })}
        <path
          d={`${path} L${width - padRight},${height - padY} L${padLeft},${height - padY} Z`}
          fill="url(#token-area-v3)"
        />
        <path
          d={path}
          fill="none"
          stroke="#0F766E"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {points.map((point, index) => {
          const x =
            padLeft +
            index * ((width - padLeft - padRight) / Math.max(1, points.length - 1));
          const y =
            height -
            padY -
            ((point.inputTokens + point.outputTokens) / max) *
              (height - padY * 2);
          return (
            <circle
              key={point.date}
              cx={x}
              cy={y}
              r="3.5"
              fill="#FFFFFF"
              stroke="#0F766E"
              strokeWidth="2"
            >
              <title>
                {new Date(`${point.date}T00:00:00`).toLocaleDateString("ru-RU")}:{" "}
                {fmtNum(point.inputTokens + point.outputTokens)} токенов
              </title>
            </circle>
          );
        })}
      </svg>
      <div className="mt-2 flex justify-between pl-11 text-[11px] tabular-nums text-[#868C98]">
        <span>
          {new Date(`${points[0]?.date}T00:00:00`).toLocaleDateString("ru-RU")}
        </span>
        <span>
          {new Date(`${points.at(-1)?.date}T00:00:00`).toLocaleDateString(
            "ru-RU",
          )}
        </span>
      </div>
    </div>
  );
}

function PurposeBreakdown({ items }: { items: PurposeUsage[] }) {
  const max = Math.max(
    1,
    ...items.map((item) => item.inputTokens + item.outputTokens),
  );
  if (!items.length) {
    return (
      <div className="flex min-h-44 items-center justify-center text-[13px] text-[#525866]">
        Расходов в этом месяце пока нет.
      </div>
    );
  }
  return (
    <div className="space-y-4">
      {items.map((item) => {
        const total = item.inputTokens + item.outputTokens;
        return (
          <div key={item.purpose}>
            <div className="mb-1.5 flex items-baseline justify-between gap-3">
              <span className="text-[13px] font-medium text-[#111318]">
                {PURPOSE_LABELS[item.purpose] || item.purpose}
              </span>
              <span className="text-[12px] tabular-nums text-[#525866]">
                {fmtNum(total)} · {fmtNum(item.runs)} зап.
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-[#EEF0F3]">
              <div
                className="h-full rounded-full bg-[#0F766E]"
                style={{ width: `${Math.max(3, (total / max) * 100)}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
