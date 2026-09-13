import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Archive,
  Beaker,
  CheckCircle2,
  ChevronRight,
  CirclePause,
  CirclePlay,
  Clock,
  GitBranch,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  ShieldX,
  Sparkles,
  Square,
  Trash2,
  Workflow as WorkflowIcon,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/auth-context";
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
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

type WorkflowStatus = "draft" | "published" | "deactivated";
type Trigger = { type: string; config: Record<string, unknown> } | null;
type Node = {
  id: string;
  type: string;
  name: string;
  position: { x: number; y: number };
  config: Record<string, unknown>;
};
type Edge = {
  id: string;
  source: string;
  target: string;
  sourceHandle: string;
};
type Graph = {
  schemaVersion: 1;
  trigger: Trigger;
  nodes: Node[];
  edges: Edge[];
};
type WorkflowVersion = {
  id: string;
  number: number;
  status: "draft" | "published";
  createdAt: string;
  publishedAt: string | null;
  testStatus: "not_tested" | "passed" | "failed";
  testedAt: string | null;
  definition: Graph;
  recipe: Recipe | null;
};
type Workflow = {
  id: string;
  code: string;
  name: string;
  description: string;
  status: WorkflowStatus;
  draftVersion: WorkflowVersion | null;
  publishedVersion: WorkflowVersion | null;
  versions: WorkflowVersion[];
  updatedAt: string;
};
type WorkflowList = { items: Workflow[]; total: number };
type WorkflowAction = {
  id: string;
  code: string;
  name: string;
  description: string;
  scope: "global" | "single" | "bulk";
  objectCode: string | null;
};
type CatalogItem = { type: string; label: string };
type RecipeAction = { type: string; title?: string; description?: string; priority?: string; body?: string; recipient?: string; channel?: string; objectCode?: string; recordId?: string; values?: Record<string, unknown> };
type Recipe = { schemaVersion: 1; trigger: Record<string, unknown> & { type: string }; conditions: Array<{ field: string; operator: string; value: unknown }>; timing: { mode: "immediate" | "delay"; seconds: number }; actions: RecipeAction[] };
type RecipeTemplate = { code: string; name: string; description: string; recipe: Recipe };
type RecipeObject = { code: string; label: string };
type RecipeField = { code: string; label: string; dataType: string; isRequired?: boolean };
type Catalog = { triggers: CatalogItem[]; nodes: CatalogItem[]; advancedAllowed?: boolean; recipe?: { actions: Array<{ type: string; label: string; capability: string }>; templates: RecipeTemplate[]; extensions: Array<{ code: string; label: string; status: string; reason: string }> } };
type RunStep = {
  id: string;
  nodeId: string;
  nodeType: string;
  status: string;
  attempt: number;
  cost: number;
  error: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  input: unknown;
  output: unknown;
};
type WorkflowRun = {
  id: string;
  workflowId: string;
  workflowVersion: number;
  triggerType: string;
  status: string;
  totalCost: number;
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  steps?: RunStep[];
};
type Secret = { id: string; name: string; status: string; createdAt: string };
type PublishPreview = {
  diff: {
    triggerChanged: boolean;
    summary: { added: number; removed: number; changed: number };
    edgesChanged: boolean;
  };
};
type ConfirmAction = { workflow: Workflow; action: "deactivate" | "restore" };

const EMPTY_GRAPH: Graph = {
  schemaVersion: 1,
  trigger: null,
  nodes: [],
  edges: [],
};
const EMPTY_RECIPE: Recipe = { schemaVersion: 1, trigger: { type: "record_created", objectCode: "client" }, conditions: [], timing: { mode: "immediate", seconds: 0 }, actions: [{ type: "create_task", title: "Новая задача", priority: "normal", description: "" }] };

const RUN_LABEL: Record<string, string> = {
  queued: "В очереди",
  running: "Выполняется",
  waiting: "Ожидает",
  paused: "Приостановлен",
  cancelled: "Отменён",
  succeeded: "Успешно",
  failed: "Ошибка",
};

interface VeterinaryWorkflowStarter {
  code: string;
  name: string;
  badge: string;
  iconBg: string;
  iconColor: string;
  description: string;
  pipeline: {
    trigger: string;
    condition?: string;
    delay?: string;
    action: string;
  };
  templateIndex: number;
}

const VET_WORKFLOW_STARTERS: VeterinaryWorkflowStarter[] = [
  {
    code: "vip_client_created",
    name: "VIP-клиент: персональное сопровождение",
    badge: "Задача + SMS черновик",
    iconBg: "bg-blue-500/10 border-blue-500/20",
    iconColor: "text-blue-600 dark:text-blue-400",
    description: "При регистрации клиента с особым статусом поставить задачу управляющему и сформировать персональное приветствие.",
    pipeline: {
      trigger: "Создание: Клиент",
      condition: "vip = true",
      action: "Задача главврачу + SMS",
    },
    templateIndex: 0,
  },
  {
    code: "record_changed_task",
    name: "Первичный приём: проверка чипа и документов",
    badge: "Задача администратору",
    iconBg: "bg-emerald-500/10 border-emerald-500/20",
    iconColor: "text-emerald-600 dark:text-emerald-400",
    description: "При регистрации нового питомца поставить задачу администратору проверить ветпаспорт, микрочип и завести медкарту.",
    pipeline: {
      trigger: "Создание: Питомец",
      action: "Задача: Проверить чип и паспорт",
    },
    templateIndex: 1,
  },
  {
    code: "delayed_internal_reminder",
    name: "Контрольный звонок после приёма (24ч)",
    badge: "Отложенное напоминание",
    iconBg: "bg-purple-500/10 border-purple-500/20",
    iconColor: "text-purple-600 dark:text-purple-400",
    description: "Через 24 часа после сложного визита поставить задачу ассистенту узнать самочувствие пациента после процедуры.",
    pipeline: {
      trigger: "Ручной запуск / Визит",
      delay: "Через 24 часа",
      action: "Уведомление: Узнать самочувствие",
    },
    templateIndex: 2,
  },
  {
    code: "message_draft",
    name: "Напоминание о плановой ревакцинации",
    badge: "Сервисный черновик",
    iconBg: "bg-amber-500/10 border-amber-500/20",
    iconColor: "text-amber-600 dark:text-amber-400",
    description: "Подготовить черновик сервисного напоминания владельцу о сроках плановой ревакцинации питомца.",
    pipeline: {
      trigger: "Ручной запуск / Срок",
      action: "Черновик SMS клиенту",
    },
    templateIndex: 3,
  },
];

function getWorkflowPipeline(workflow: Workflow) {
  const recipe = workflow.publishedVersion?.recipe || workflow.draftVersion?.recipe;
  if (!recipe) {
    const nodeCount = workflow.publishedVersion?.definition.nodes.length || workflow.draftVersion?.definition.nodes.length || 0;
    return {
      trigger: "DAG Граф",
      condition: null,
      delay: null,
      actions: [`Узлов: ${nodeCount}`],
    };
  }
  const triggerLabels: Record<string, string> = {
    record_created: `Создание: ${recipe.trigger.objectCode === "client" ? "Клиенты" : recipe.trigger.objectCode === "pet" ? "Питомцы" : recipe.trigger.objectCode}`,
    record_updated: `Изменение: ${recipe.trigger.objectCode === "client" ? "Клиенты" : recipe.trigger.objectCode === "pet" ? "Питомцы" : recipe.trigger.objectCode}`,
    field_changed: `Смена поля: ${recipe.trigger.objectCode === "client" ? "Клиенты" : recipe.trigger.objectCode === "pet" ? "Питомцы" : recipe.trigger.objectCode}`,
    manual: "Ручной запуск",
    schedule: "По расписанию",
  };
  const trigger = triggerLabels[recipe.trigger.type] || recipe.trigger.type;

  let condition = null;
  if (recipe.conditions && recipe.conditions.length > 0) {
    const c = recipe.conditions[0];
    const opLabels: Record<string, string> = { eq: "=", neq: "≠", contains: "содержит", exists: "заполнено" };
    condition = `${c.field} ${opLabels[c.operator] || c.operator} ${c.value ?? ""}`.trim();
  }

  let delay = null;
  if (recipe.timing?.mode === "delay" && recipe.timing.seconds > 0) {
    const sec = recipe.timing.seconds;
    if (sec >= 86400) delay = `${Math.round(sec / 86400)} дн.`;
    else if (sec >= 3600) delay = `${Math.round(sec / 3600)} ч.`;
    else delay = `${Math.round(sec / 60)} мин.`;
  }

  const actions = (recipe.actions || []).map((a) => {
    if (a.type === "create_task") return `Задача: ${a.title || "Новая задача"}`;
    if (a.type === "notification") return `Уведомление: ${a.title || "Напоминание"}`;
    if (a.type === "message_draft") return `Черновик: ${a.channel?.toUpperCase() || "SMS"}`;
    if (a.type === "create_record") return `Создать: ${a.objectCode}`;
    if (a.type === "update_record") return `Обновить: ${a.objectCode}`;
    return a.type;
  });

  return { trigger, condition, delay, actions };
}

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...options?.headers },
    ...options,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(payload.error || "Операция с workflow не выполнена");
  return payload;
}

function formatDate(value?: string | null) {
  return value
    ? new Intl.DateTimeFormat("ru-RU", {
        dateStyle: "short",
        timeStyle: "short",
      }).format(new Date(value))
    : "—";
}

function JsonEditor({
  id,
  value,
  onChange,
  rows = 5,
}: {
  id: string;
  value: Record<string, unknown>;
  onChange: (value: Record<string, unknown>) => void;
  rows?: number;
}) {
  const [text, setText] = useState(() => JSON.stringify(value, null, 2));
  useEffect(() => setText(JSON.stringify(value, null, 2)), [value]);
  return (
    <Textarea
      id={id}
      rows={rows}
      className="font-mono text-xs"
      value={text}
      onChange={(event) => {
        setText(event.target.value);
        try {
          const parsed = JSON.parse(event.target.value);
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed))
            onChange(parsed);
        } catch {
          /* keep invalid draft visible */
        }
      }}
    />
  );
}

export function WorkflowsSettingsPage() {
  const { user } = useAuth();
  const canManage = user?.permissions.includes("workflow.manage") ?? false;
  const canRun = user?.permissions.includes("workflow.run") ?? false;
  const [tab, setTab] = useState("definitions");
  const [workflows, setWorkflows] = useState<Workflow[]>([]);
  const [actions, setActions] = useState<WorkflowAction[]>([]);
  const [catalog, setCatalog] = useState<Catalog>({ triggers: [], nodes: [] });
  const [runs, setRuns] = useState<WorkflowRun[]>([]);
  const [secrets, setSecrets] = useState<Secret[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState<RecipeTemplate | null>(null);
  const [editor, setEditor] = useState<Workflow | null>(null);
  const [advancedMode, setAdvancedMode] = useState(false);
  const [recipe, setRecipe] = useState<Recipe>(EMPTY_RECIPE);
  const [recipeObjects, setRecipeObjects] = useState<RecipeObject[]>([{ code: "client", label: "Клиент" }, { code: "pet", label: "Питомец" }]);
  const [recipeFields, setRecipeFields] = useState<RecipeField[]>([]);
  const [graph, setGraph] = useState<Graph>(EMPTY_GRAPH);
  const [selectedNode, setSelectedNode] = useState("");
  const [form, setForm] = useState({ name: "", code: "", description: "" });
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(
    null,
  );
  const [publishPreview, setPublishPreview] = useState<{
    workflow: Workflow;
    preview: PublishPreview;
  } | null>(null);
  const [testOpen, setTestOpen] = useState(false);
  const [testSample, setTestSample] = useState(
    '{\n  "record": {\n    "id": "sample-record",\n    "values": {}\n  }\n}',
  );
  const [runDetail, setRunDetail] = useState<WorkflowRun | null>(null);
  const [secretOpen, setSecretOpen] = useState(false);
  const [secretForm, setSecretForm] = useState({
    name: "",
    headers: '{\n  "Authorization": "Bearer …"\n}',
  });
  const [manualWorkflow, setManualWorkflow] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [manualPayload, setManualPayload] = useState('{\n  "input": {}\n}');
  const [webhookEndpoint, setWebhookEndpoint] = useState<{
    id: string;
    secret: string | null;
  } | null>(null);
  const [variablePath, setVariablePath] = useState("trigger.record.id");

  const load = useCallback(async () => {
    if (!canManage && !canRun) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      if (!canManage) {
        const actionData = await api<{ items: WorkflowAction[] }>(
          "/api/workflow-actions",
        );
        setActions(actionData.items);
        setError("");
        return;
      }
      const [definitions, catalogData, runData, secretData] = await Promise.all(
        [
          api<WorkflowList>("/api/workflows"),
          api<Catalog>("/api/workflows/catalog"),
          api<{ items: WorkflowRun[] }>("/api/workflow-runs?limit=100"),
          api<{ items: Secret[] }>("/api/workflow-secrets"),
        ],
      );
      setWorkflows(definitions.items);
      setCatalog(catalogData);
      setRuns(runData.items);
      setSecrets(secretData.items);
      setError("");
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Не удалось загрузить workflow",
      );
    } finally {
      setLoading(false);
    }
  }, [canManage, canRun]);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (!editor) return;
    void api<{ items: Array<{ code: string; singularLabel?: string; pluralLabel?: string }> }>("/api/custom-objects").then((result) => setRecipeObjects([{ code: "client", label: "Клиент" }, { code: "pet", label: "Питомец" }, ...result.items.map((item) => ({ code: item.code, label: item.singularLabel || item.pluralLabel || item.code }))])).catch(() => setRecipeObjects([{ code: "client", label: "Клиент" }, { code: "pet", label: "Питомец" }]));
  }, [editor]);
  useEffect(() => {
    if (!editor) return;
    const objectCode = String(recipe.trigger.objectCode || "client");
    void api<{ fields: RecipeField[] }>(`/api/metadata/schema/${objectCode}`).then((result) => setRecipeFields(result.fields || [])).catch(() => setRecipeFields([]));
  }, [editor, recipe.trigger.objectCode]);
  const selected = graph.nodes.find((node) => node.id === selectedNode) || null;
  const selectedIndex = graph.nodes.findIndex(
    (node) => node.id === selectedNode,
  );
  const availableVariables = [
    "trigger.eventType",
    "trigger.record.id",
    "trigger.record.values",
    "trigger.records",
    "trigger.input",
    ...graph.nodes
      .slice(0, Math.max(0, selectedIndex))
      .map((node) => `steps.${node.id}.output`),
    ...(selected?.type === "iterator" ? ["item"] : []),
  ];
  const catalogLabel = (type: string) =>
    catalog.nodes.find((item) => item.type === type)?.label || type;
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "published" | "draft" | "deactivated">("all");

  const stats = useMemo(
    () => ({
      total: workflows.length,
      published: workflows.filter((item) => item.status === "published").length,
      drafts: workflows.filter((item) => item.draftVersion).length,
      failures: runs.filter((item) => item.status === "failed").length,
    }),
    [runs, workflows],
  );

  const filteredWorkflows = useMemo(() => {
    return workflows.filter((item) => {
      if (statusFilter === "published" && item.status !== "published") return false;
      if (statusFilter === "draft" && !item.draftVersion) return false;
      if (statusFilter === "deactivated" && item.status !== "deactivated") return false;
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      return (
        item.name.toLowerCase().includes(q) ||
        item.code.toLowerCase().includes(q) ||
        (item.description && item.description.toLowerCase().includes(q))
      );
    });
  }, [workflows, searchQuery, statusFilter]);

  const deployTemplate = (template: RecipeTemplate) =>
    void perform(async () => {
      const code = `rule_${Date.now().toString(36)}`;
      const created = await api<{ workflow: Workflow }>("/api/workflows", {
        method: "POST",
        body: JSON.stringify({
          name: template.name,
          code,
          description: template.description,
          reason: `Развертывание ветеринарного шаблона «${template.name}»`,
        }),
      });
      const updated = await api<{ workflow: Workflow }>(`/api/workflows/${created.workflow.id}/draft`, {
        method: "PUT",
        body: JSON.stringify({
          recipe: template.recipe,
          reason: `Применение шаблона ${template.name}`,
        }),
      });
      toast.success(`Правило «${template.name}» создано`);
      await load();
      openEditor(updated.workflow);
    });

  const perform = async (operation: () => Promise<void>) => {
    setBusy(true);
    try {
      await operation();
    } catch (caught) {
      toast.error(
        caught instanceof Error ? caught.message : "Операция не выполнена",
      );
    } finally {
      setBusy(false);
    }
  };

  const openCreate = (template?: RecipeTemplate) => {
    const selected = template || null;
    setSelectedTemplate(selected);
    setForm({
      name: selected?.name || "",
      code: `rule_${Date.now().toString(36)}`,
      description: selected?.description || "",
    });
    setFormOpen(true);
  };
  const createWorkflow = () =>
    void perform(async () => {
      const created = await api<{ workflow: Workflow }>("/api/workflows", {
        method: "POST",
        body: JSON.stringify({ ...form, reason: "Создание автоматизации" }),
      });
      let workflow = created.workflow;
      if (selectedTemplate) {
        const updated = await api<{ workflow: Workflow }>(`/api/workflows/${workflow.id}/draft`, {
          method: "PUT",
          body: JSON.stringify({ recipe: selectedTemplate.recipe, reason: `Применение шаблона ${selectedTemplate.name}` }),
        });
        workflow = updated.workflow;
      }
      setFormOpen(false);
      setSelectedTemplate(null);
      toast.success("Правило создано — проверьте настройки");
      await load();
      openEditor(workflow);
    });
  const openEditor = (workflow: Workflow) => {
    setEditor(workflow);
    setAdvancedMode(false);
    setRecipe(structuredClone(workflow.draftVersion?.recipe || EMPTY_RECIPE));
    setGraph(structuredClone(workflow.draftVersion?.definition || EMPTY_GRAPH));
    setSelectedNode(workflow.draftVersion?.definition.nodes[0]?.id || "");
  };
  const saveRecipe = () => editor && void perform(async () => {
    await api(`/api/workflows/${editor.id}/draft`, { method: "PUT", body: JSON.stringify({ recipe, reason: "Редактирование человекопонятного сценария" }) });
    toast.success("Сценарий сохранён как draft"); setEditor(null); await load();
  });
  const testRecipe = () => editor && void perform(async () => {
    await api(`/api/workflows/${editor.id}/draft`, { method: "PUT", body: JSON.stringify({ recipe, reason: "Сохранение сценария перед test mode" }) });
    const result = await api<{ ok: boolean; run: WorkflowRun }>(`/api/workflows/${editor.id}/test`, { method: "POST", body: JSON.stringify({ sample: { record: { id: "sample-record", fields: {} } }, reason: "Test mode sentence builder" }) });
    toast.success(`Проверка завершена: ${result.run.steps?.length || 0} шагов, записи не изменялись`); await load();
  });
  const updateRecipeAction = (index: number, patch: Partial<RecipeAction>) => setRecipe((current) => ({ ...current, actions: current.actions.map((action, actionIndex) => actionIndex === index ? { ...action, ...patch } : action) }));
  const saveDraft = () =>
    editor &&
    void perform(async () => {
      await api(`/api/workflows/${editor.id}/draft`, {
        method: "PUT",
        body: JSON.stringify({
          definition: graph,
          reason: "Редактирование графа workflow",
        }),
      });
      toast.success("Draft-граф сохранён");
      setEditor(null);
      await load();
    });
  const startDraft = (workflow: Workflow) =>
    void perform(async () => {
      await api(`/api/workflows/${workflow.id}/draft`, {
        method: "POST",
        body: JSON.stringify({ reason: "Новая draft-версия workflow" }),
      });
      await load();
      toast.success("Новая draft-версия создана");
    });
  const addNode = (type: string) => {
    const id = `${type}_${Date.now().toString(36)}`;
    const defaults: Record<string, Record<string, unknown>> = {
      search_record: { objectCode: "client", limit: 20 },
      create_record: { objectCode: "client", values: {} },
      update_record: {
        objectCode: "client",
        recordId: "{{trigger.record.id}}",
        values: {},
      },
      create_task: { title: "Задача workflow", priority: "normal" },
      notification: { title: "Workflow", body: "" },
      message_draft: { channel: "sms", recipient: "", body: "" },
      filter: {
        condition: { left: "{{trigger.record.id}}", operator: "exists" },
      },
      branch: {
        condition: { left: "{{trigger.record.id}}", operator: "exists" },
      },
      iterator: { items: "{{trigger.records}}" },
      delay: { seconds: 60 },
      http_request: {
        method: "POST",
        url: "https://example.com/webhook",
        body: {},
      },
    };
    setGraph((current) => ({
      ...current,
      nodes: [
        ...current.nodes,
        {
          id,
          type,
          name: catalogLabel(type),
          position: { x: current.nodes.length * 260, y: 80 },
          config: defaults[type] || {},
        },
      ],
    }));
    setSelectedNode(id);
  };
  const removeNode = (id: string) => {
    setGraph((current) => ({
      ...current,
      nodes: current.nodes.filter((node) => node.id !== id),
      edges: current.edges.filter(
        (edge) => edge.source !== id && edge.target !== id,
      ),
    }));
    setSelectedNode("");
  };
  const addEdge = () => {
    if (graph.nodes.length < 2)
      return toast.error("Для связи нужны минимум два узла");
    const source = selected || graph.nodes[graph.nodes.length - 2];
    const target =
      graph.nodes.find(
        (node) =>
          node.id !== source.id &&
          !graph.edges.some(
            (edge) => edge.source === source.id && edge.target === node.id,
          ),
      ) || graph.nodes[graph.nodes.length - 1];
    const handle = ["branch", "filter"].includes(source.type)
      ? "true"
      : source.type === "iterator"
        ? "item"
        : "success";
    setGraph((current) => ({
      ...current,
      edges: [
        ...current.edges,
        {
          id: `edge_${Date.now().toString(36)}`,
          source: source.id,
          target: target.id,
          sourceHandle: handle,
        },
      ],
    }));
  };
  const previewPublish = (workflow: Workflow) =>
    void perform(async () => {
      const preview = await api<PublishPreview>(
        `/api/workflows/${workflow.id}/publish-preview`,
      );
      setPublishPreview({ workflow, preview });
    });
  const publish = () =>
    publishPreview &&
    void perform(async () => {
      await api(`/api/workflows/${publishPreview.workflow.id}/publish`, {
        method: "POST",
        body: JSON.stringify({
          confirm: true,
          reason: `Публикация workflow v${publishPreview.workflow.draftVersion?.number}`,
        }),
      });
      setPublishPreview(null);
      toast.success("Workflow опубликован");
      await load();
    });
  const testWorkflow = () =>
    editor &&
    void perform(async () => {
      let sample;
      try {
        sample = JSON.parse(testSample);
      } catch {
        throw new Error("Test payload должен быть валидным JSON");
      }
      await api(`/api/workflows/${editor.id}/draft`, {
        method: "PUT",
        body: JSON.stringify({
          definition: graph,
          reason: "Сохранение draft перед test mode",
        }),
      });
      const result = await api<{ ok: boolean; run: WorkflowRun }>(
        `/api/workflows/${editor.id}/test`,
        {
          method: "POST",
          body: JSON.stringify({ sample, reason: "Test mode workflow" }),
        },
      );
      toast.success(
        `Test mode: ${result.run.steps?.length || 0} шагов, side effects симулированы`,
      );
      setTestOpen(false);
      await load();
    });
  const lifecycle = () =>
    confirmAction &&
    void perform(async () => {
      const { workflow, action } = confirmAction;
      await api(`/api/workflows/${workflow.id}/lifecycle/${action}`, {
        method: "POST",
        body: JSON.stringify({
          confirm: true,
          reason:
            action === "deactivate"
              ? "Деактивация workflow"
              : "Восстановление workflow",
        }),
      });
      setConfirmAction(null);
      await load();
    });
  const rollback = (workflow: Workflow, version: WorkflowVersion) =>
    void perform(async () => {
      await api(`/api/workflows/${workflow.id}/rollback`, {
        method: "POST",
        body: JSON.stringify({
          confirm: true,
          versionNumber: version.number,
          reason: `Rollback на snapshot v${version.number}`,
        }),
      });
      toast.success(`Snapshot v${version.number} опубликован новой версией`);
      await load();
    });
  const loadRun = (id: string) =>
    void perform(async () => {
      const result = await api<{ run: WorkflowRun }>(
        `/api/workflow-runs/${id}`,
      );
      setRunDetail(result.run);
    });
  const controlRun = (run: WorkflowRun, action: string) =>
    void perform(async () => {
      await api(`/api/workflow-runs/${run.id}/${action}`, {
        method: "POST",
        body: JSON.stringify({ reason: `${action} workflow run` }),
      });
      await load();
    });
  const createSecret = () =>
    void perform(async () => {
      let headers;
      try {
        headers = JSON.parse(secretForm.headers);
      } catch {
        throw new Error("Headers должны быть валидным JSON-объектом");
      }
      await api("/api/workflow-secrets", {
        method: "POST",
        body: JSON.stringify({
          name: secretForm.name,
          headers,
          reason: "Добавление workflow secret",
        }),
      });
      setSecretOpen(false);
      setSecretForm({ name: "", headers: "{}" });
      toast.success("Secret зашифрован в server-side vault");
      await load();
    });

  const insertVariable = () => {
    if (!selected) return;
    const token = `{{${variablePath}}}`;
    setGraph((current) => ({
      ...current,
      nodes: current.nodes.map((node) => {
        if (node.id !== selected.id) return node;
        const config = { ...node.config };
        if (typeof config.body === "string")
          config.body = `${config.body}${config.body ? " " : ""}${token}`;
        else if (config.condition && typeof config.condition === "object")
          config.condition = { ...config.condition, left: token };
        else if (node.type === "iterator") config.items = token;
        else if (node.type === "update_record") config.recordId = token;
        else if (node.type === "create_task") config.title = token;
        else config.search = token;
        return { ...node, config };
      }),
    }));
  };
  const runManual = () =>
    manualWorkflow &&
    void perform(async () => {
      let payload;
      try {
        payload = JSON.parse(manualPayload);
      } catch {
        throw new Error("Manual payload должен быть валидным JSON");
      }
      await api(`/api/workflows/${manualWorkflow.id}/run`, {
        method: "POST",
        headers: { "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify(payload),
      });
      setManualWorkflow(null);
      if (canManage) setTab("runs");
      toast.success("Manual run поставлен в очередь");
      await load();
    });
  const createWebhookEndpoint = (workflow: Workflow) =>
    void perform(async () => {
      const result = await api<{
        endpoint: { id: string; secret: string | null };
      }>(`/api/workflows/${workflow.id}/webhook-endpoint`, {
        method: "POST",
        body: JSON.stringify({ reason: "Создание signed webhook endpoint" }),
      });
      setWebhookEndpoint(result.endpoint);
    });

  if (!canManage && !canRun)
    return (
      <Card>
        <CardContent className="flex min-h-64 flex-col items-center justify-center gap-3 text-center">
          <ShieldX className="size-8 text-muted-foreground" />
          <div>
            <p className="font-medium">Workflow недоступны</p>
            <p className="text-sm text-muted-foreground">
              Требуется полномочие workflow.manage или workflow.run.
            </p>
          </div>
        </CardContent>
      </Card>
    );
  if (!canManage) {
    if (loading && !actions.length)
      return (
        <Card>
          <CardContent className="flex min-h-64 items-center justify-center gap-2">
            <Loader2 className="size-4 animate-spin" />
            Загрузка доступных действий…
          </CardContent>
        </Card>
      );
    if (error && !actions.length)
      return (
        <Card>
          <CardContent className="flex min-h-64 flex-col items-center justify-center gap-3 text-center">
            <AlertCircle className="size-7 text-destructive" />
            <p>{error}</p>
            <Button variant="outline" onClick={() => void load()}>
              <RefreshCw />
              Повторить
            </Button>
          </CardContent>
        </Card>
      );
    return (
      <div className="min-w-0 space-y-4">
        <Card>
          <CardHeader>
            <CardTitle>Действия workflow</CardTitle>
            <CardDescription>
              Ручной запуск опубликованных процессов, доступных вашей роли.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {!actions.length ? (
              <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
                Нет опубликованных manual workflow.
              </div>
            ) : (
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {actions.map((action) => (
                  <Card key={action.id} className="shadow-none">
                    <CardHeader>
                      <CardTitle className="text-base">{action.name}</CardTitle>
                      <CardDescription>
                        {action.description || action.code}
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="flex items-center justify-between gap-3">
                      <span className="rounded-full bg-muted px-2.5 py-1 text-xs text-muted-foreground">
                        {action.scope}
                        {action.objectCode ? ` · ${action.objectCode}` : ""}
                      </span>
                      <Button
                        size="sm"
                        onClick={() => setManualWorkflow(action)}
                      >
                        <CirclePlay />
                        Запустить
                      </Button>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
        <Dialog
          open={Boolean(manualWorkflow)}
          onOpenChange={(open) => !open && setManualWorkflow(null)}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Manual run · {manualWorkflow?.name}</DialogTitle>
              <DialogDescription>
                Для single передайте record, для bulk — records (до 100). Global
                scope может использовать только input.
              </DialogDescription>
            </DialogHeader>
            <Textarea
              aria-label="Manual payload JSON"
              rows={12}
              className="font-mono text-xs"
              value={manualPayload}
              onChange={(event) => setManualPayload(event.target.value)}
            />
            <DialogFooter>
              <Button variant="outline" onClick={() => setManualWorkflow(null)}>
                Отмена
              </Button>
              <Button onClick={runManual} disabled={busy}>
                <CirclePlay />
                Поставить в очередь
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    );
  }
  if (loading && !workflows.length)
    return (
      <Card>
        <CardContent className="flex min-h-64 items-center justify-center gap-2">
          <Loader2 className="size-4 animate-spin" />
          Загрузка workflow…
        </CardContent>
      </Card>
    );
  if (error && !workflows.length)
    return (
      <Card>
        <CardContent className="flex min-h-64 flex-col items-center justify-center gap-3 text-center">
          <AlertCircle className="size-7 text-destructive" />
          <p>{error}</p>
          <Button variant="outline" onClick={() => void load()}>
            <RefreshCw />
            Повторить
          </Button>
        </CardContent>
      </Card>
    );

  return (
    <div className="min-w-0 space-y-6 pb-20">
      {/* 1. Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-foreground">Автоматизации и сценарии</h1>
          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
            Автоматические правила клиники: постановка задач персоналу, напоминания о визитах и маршрутизация пациентов без рутины
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => void load()}
            disabled={loading}
            className="h-8 text-xs gap-1.5 shadow-xs cursor-pointer"
          >
            <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
            Обновить
          </Button>
          <Button
            size="sm"
            onClick={() => openCreate()}
            className="h-8 text-xs gap-1.5 shadow-xs cursor-pointer"
          >
            <Plus className="size-3.5" />
            Новое правило
          </Button>
        </div>
      </div>

      {/* 2. Unified KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-border/70 bg-card p-4 shadow-xs flex items-center gap-3.5">
          <div className="size-10 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <WorkflowIcon className="size-5" />
          </div>
          <div>
            <div className="text-xl font-bold leading-none text-foreground">{stats.published}</div>
            <div className="text-xs text-muted-foreground mt-1">Активных правил (из {stats.total})</div>
          </div>
        </div>

        <div className="rounded-2xl border border-border/70 bg-card p-4 shadow-xs flex items-center gap-3.5">
          <div className="size-10 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            <Pencil className="size-5" />
          </div>
          <div>
            <div className="text-xl font-bold leading-none text-foreground">{stats.drafts}</div>
            <div className="text-xs text-muted-foreground mt-1">Черновиков на настройке</div>
          </div>
        </div>

        <div className="rounded-2xl border border-border/70 bg-card p-4 shadow-xs flex items-center gap-3.5">
          <div className={cn("size-10 rounded-xl flex items-center justify-center shrink-0", stats.failures > 0 ? "bg-rose-500/10 text-rose-600 dark:text-rose-400" : "bg-muted text-muted-foreground")}>
            <AlertCircle className="size-5" />
          </div>
          <div>
            <div className={cn("text-xl font-bold leading-none", stats.failures > 0 ? "text-destructive" : "text-foreground")}>{stats.failures}</div>
            <div className="text-xs text-muted-foreground mt-1">Ошибок выполнения</div>
          </div>
        </div>

        <div className="rounded-2xl border border-border/70 bg-card p-4 shadow-xs flex items-center gap-3.5">
          <div className="size-10 rounded-xl bg-purple-500/10 text-purple-600 dark:text-purple-400 flex items-center justify-center shrink-0">
            <ShieldCheck className="size-5" />
          </div>
          <div>
            <div className="text-xl font-bold leading-none text-foreground">Защищено</div>
            <div className="text-xs text-muted-foreground mt-1">Изоляция данных · Аудит</div>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-destructive/30 bg-destructive/5 p-4 text-xs text-destructive">
          {error}
        </div>
      )}

      {/* 3. Main Tabs */}
      <Tabs value={tab} onValueChange={(value) => setTab(String(value))}>
        <TabsList className="max-w-full overflow-x-auto bg-muted/50 p-1 rounded-xl">
          <TabsTrigger value="definitions" className="text-xs gap-1.5 rounded-lg data-[state=active]:shadow-xs">
            <WorkflowIcon className="size-3.5" />
            Правила клиники ({workflows.length})
          </TabsTrigger>
          <TabsTrigger value="runs" className="text-xs gap-1.5 rounded-lg data-[state=active]:shadow-xs">
            <CirclePlay className="size-3.5" />
            Журнал запусков ({runs.length})
          </TabsTrigger>
          {catalog.advancedAllowed && (
            <TabsTrigger value="secrets" className="text-xs gap-1.5 rounded-lg data-[state=active]:shadow-xs">
              <KeyRound className="size-3.5" />
              API-ключи вебхуков ({secrets.length})
            </TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="definitions" className="space-y-4 pt-2">
          {!workflows.length ? (
            /* Интеллектуальный Empty State с ветеринарными шаблонами */
            <div className="rounded-2xl border border-dashed border-border/80 bg-card/60 p-6 sm:p-10 space-y-8">
              <div className="text-center max-w-xl mx-auto space-y-2">
                <div className="size-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mx-auto mb-3 shadow-xs">
                  <Sparkles className="size-6" />
                </div>
                <h2 className="text-lg font-bold text-foreground tracking-tight">
                  Автоматизируйте клинические и сервисные процессы Heew CRM
                </h2>
                <p className="text-xs sm:text-sm text-muted-foreground">
                  Создавайте понятные сценарии: реакция на события в карте, напоминания владельцам о повторных визитах и постановка задач персоналу.
                </p>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Готовые ветеринарные шаблоны (развертывание в 1 клик):
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                  {VET_WORKFLOW_STARTERS.map((starter) => {
                    const tpl = catalog.recipe?.templates?.[starter.templateIndex];
                    return (
                      <div
                        key={starter.code}
                        className="rounded-2xl border border-border/70 bg-card p-4 flex flex-col justify-between hover:shadow-sm transition-all space-y-4"
                      >
                        <div className="space-y-3">
                          <div className="flex items-center justify-between">
                            <div className={cn("size-9 rounded-xl flex items-center justify-center border", starter.iconBg)}>
                              <Zap className={cn("size-4.5", starter.iconColor)} />
                            </div>
                            <span className="font-mono text-[10px] font-bold text-muted-foreground rounded bg-muted/60 px-1.5 py-0.5 border border-border/40">
                              {starter.badge}
                            </span>
                          </div>

                          <div>
                            <h3 className="font-bold text-sm text-foreground">{starter.name}</h3>
                            <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                              {starter.description}
                            </p>
                          </div>

                          <div className="rounded-lg bg-muted/40 p-2.5 text-[11px] space-y-1.5 border border-border/30">
                            <div className="flex items-center gap-1 text-muted-foreground">
                              <span className="font-semibold text-foreground shrink-0">Событие:</span>
                              <span className="truncate">{starter.pipeline.trigger}</span>
                            </div>
                            {starter.pipeline.condition && (
                              <div className="flex items-center gap-1 text-muted-foreground">
                                <span className="font-semibold text-foreground shrink-0">Если:</span>
                                <span className="truncate">{starter.pipeline.condition}</span>
                              </div>
                            )}
                            {starter.pipeline.delay && (
                              <div className="flex items-center gap-1 text-muted-foreground">
                                <span className="font-semibold text-foreground shrink-0">Срок:</span>
                                <span className="truncate">{starter.pipeline.delay}</span>
                              </div>
                            )}
                            <div className="flex items-center gap-1 text-muted-foreground">
                              <span className="font-semibold text-foreground shrink-0">Действие:</span>
                              <span className="truncate">{starter.pipeline.action}</span>
                            </div>
                          </div>
                        </div>

                        <Button
                          onClick={() => tpl && deployTemplate(tpl)}
                          disabled={busy || !tpl}
                          size="sm"
                          className="w-full text-xs font-semibold h-8 gap-1.5 shadow-xs cursor-pointer"
                        >
                          {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
                          Развернуть шаблон
                        </Button>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="pt-4 border-t border-border/40 flex items-center justify-center">
                <Button
                  variant="outline"
                  onClick={() => openCreate()}
                  size="sm"
                  className="text-xs gap-1.5 h-8 cursor-pointer"
                >
                  <Plus className="size-3.5" />
                  Собрать собственное правило с нуля в конструкторе
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Search and Filters Bar */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-card p-2.5 rounded-2xl border border-border/60 shadow-xs">
                <div className="relative flex-1 max-w-md">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
                  <Input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Поиск по названию или коду сценария..."
                    className="pl-9 h-8 text-xs bg-muted/30 border-border/50"
                  />
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setStatusFilter("all")}
                    className={cn(
                      "px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer",
                      statusFilter === "all" ? "bg-primary text-primary-foreground font-semibold shadow-xs" : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
                    )}
                  >
                    Все ({workflows.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setStatusFilter("published")}
                    className={cn(
                      "px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer",
                      statusFilter === "published" ? "bg-primary text-primary-foreground font-semibold shadow-xs" : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
                    )}
                  >
                    Работают ({stats.published})
                  </button>
                  <button
                    type="button"
                    onClick={() => setStatusFilter("draft")}
                    className={cn(
                      "px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer",
                      statusFilter === "draft" ? "bg-primary text-primary-foreground font-semibold shadow-xs" : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
                    )}
                  >
                    На настройке ({stats.drafts})
                  </button>
                  <button
                    type="button"
                    onClick={() => setStatusFilter("deactivated")}
                    className={cn(
                      "px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer",
                      statusFilter === "deactivated" ? "bg-primary text-primary-foreground font-semibold shadow-xs" : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
                    )}
                  >
                    Архив ({workflows.filter(w => w.status === "deactivated").length})
                  </button>
                </div>
              </div>

              {filteredWorkflows.length === 0 ? (
                <div className="rounded-2xl border border-dashed p-10 text-center text-muted-foreground bg-card">
                  <p className="text-sm font-medium">Ничего не найдено по запросу «{searchQuery}»</p>
                  <Button variant="outline" size="sm" onClick={() => { setSearchQuery(""); setStatusFilter("all"); }} className="mt-3 text-xs">
                    Сбросить фильтры
                  </Button>
                </div>
              ) : (
                /* Workflow Cards */
                <div className="grid gap-4">
                  {filteredWorkflows.map((workflow) => {
                    const pipe = getWorkflowPipeline(workflow);
                    return (
                      <article
                        key={workflow.id}
                        className={cn(
                          "rounded-2xl border border-border/70 bg-card p-5 shadow-xs flex flex-col justify-between space-y-4 hover:border-border transition-all",
                          workflow.status === "deactivated" && "opacity-75 bg-muted/20"
                        )}
                      >
                        <div className="space-y-3">
                          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                            <div className="flex items-start gap-3 min-w-0">
                              <span className="flex size-10 items-center justify-center rounded-xl bg-primary/10 border border-primary/20 text-primary shrink-0 mt-0.5">
                                <WorkflowIcon className="size-5" />
                              </span>
                              <div className="min-w-0">
                                <h2 className="truncate font-bold text-sm text-foreground">
                                  {workflow.name}
                                </h2>
                                <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                  <span className="font-mono text-[11px] text-muted-foreground bg-muted/60 px-1.5 py-0.2 rounded border border-border/40">
                                    {workflow.code}
                                  </span>
                                  <span className="font-mono text-[10px] font-bold text-muted-foreground bg-muted/40 px-1.5 py-0.2 rounded border border-border/40">
                                    v{workflow.publishedVersion?.number || workflow.draftVersion?.number || 1}
                                  </span>
                                  {workflow.status === "published" ? (
                                    <span className="font-mono text-[10px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-1.5 py-0.2 rounded">
                                      Активно
                                    </span>
                                  ) : workflow.status === "draft" ? (
                                    <span className="font-mono text-[10px] font-bold text-amber-600 dark:text-amber-400 bg-amber-500/10 border border-amber-500/20 px-1.5 py-0.2 rounded">
                                      Черновик
                                    </span>
                                  ) : (
                                    <span className="font-mono text-[10px] font-bold text-zinc-500 bg-zinc-500/10 border border-zinc-500/20 px-1.5 py-0.2 rounded">
                                      Деактивировано
                                    </span>
                                  )}
                                  {workflow.draftVersion?.testStatus === "passed" && (
                                    <span className="font-mono text-[10px] font-bold text-blue-600 dark:text-blue-400 bg-blue-500/10 border border-blue-500/20 px-1.5 py-0.2 rounded">
                                      Проверено
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              {workflow.draftVersion && workflow.status !== "deactivated" && (
                                <>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => openEditor(workflow)}
                                    className="text-xs h-7.5 gap-1 shadow-xs cursor-pointer"
                                  >
                                    <Pencil className="size-3" />
                                    Настроить правило
                                  </Button>
                                  <Button
                                    size="sm"
                                    onClick={() => previewPublish(workflow)}
                                    className="text-xs h-7.5 gap-1 font-semibold shadow-xs cursor-pointer"
                                  >
                                    <CheckCircle2 className="size-3" />
                                    Включить правило
                                  </Button>
                                </>
                              )}
                              {workflow.status === "published" && workflow.publishedVersion?.definition.trigger?.type === "manual" && (
                                <Button
                                  size="sm"
                                  onClick={() => setManualWorkflow(workflow)}
                                  className="text-xs h-7.5 gap-1 font-semibold shadow-xs cursor-pointer"
                                >
                                  <CirclePlay className="size-3" />
                                  Запустить
                                </Button>
                              )}
                              {workflow.status === "published" && !workflow.draftVersion && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => startDraft(workflow)}
                                  className="text-xs h-7.5 gap-1 cursor-pointer"
                                >
                                  <GitBranch className="size-3" />
                                  Изменить правило
                                </Button>
                              )}
                            </div>
                          </div>

                          {/* Visual Pipeline Flow */}
                          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground pt-1">
                            <span className="inline-flex items-center gap-1 rounded-md bg-muted/60 px-2 py-1 font-medium text-foreground border border-border/40 text-[11px]">
                              <Zap className="size-3 text-amber-500 shrink-0" />
                              <span>{pipe.trigger}</span>
                            </span>
                            {pipe.condition && (
                              <>
                                <ChevronRight className="size-3 text-muted-foreground/60 shrink-0" />
                                <span className="inline-flex items-center gap-1 rounded-md bg-muted/60 px-2 py-1 font-medium text-foreground border border-border/40 text-[11px]">
                                  <GitBranch className="size-3 text-blue-500 shrink-0" />
                                  <span>Если: {pipe.condition}</span>
                                </span>
                              </>
                            )}
                            {pipe.delay && (
                              <>
                                <ChevronRight className="size-3 text-muted-foreground/60 shrink-0" />
                                <span className="inline-flex items-center gap-1 rounded-md bg-muted/60 px-2 py-1 font-medium text-foreground border border-border/40 text-[11px]">
                                  <Clock className="size-3 text-purple-500 shrink-0" />
                                  <span>{pipe.delay}</span>
                                </span>
                              </>
                            )}
                            <ChevronRight className="size-3 text-muted-foreground/60 shrink-0" />
                            {pipe.actions.map((act, idx) => (
                              <span
                                key={idx}
                                className="inline-flex items-center gap-1 rounded-md bg-muted/60 px-2 py-1 font-medium text-foreground border border-border/40 text-[11px]"
                              >
                                <CheckCircle2 className="size-3 text-emerald-500 shrink-0" />
                                <span>{act}</span>
                              </span>
                            ))}
                          </div>

                          <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                            {workflow.description || "Описание автоматизации не задано."}
                          </p>
                        </div>

                        {/* Bottom Info and Secondary Actions */}
                        <div className="pt-3 border-t border-border/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                          <div className="flex flex-wrap items-center gap-3 text-muted-foreground text-[11px]">
                            <span>
                              <strong className="text-foreground font-semibold">{workflow.publishedVersion ? "Опубликовано:" : "Статус:"}</strong>{" "}
                              {workflow.publishedVersion ? `v${workflow.publishedVersion.number} · ${formatDate(workflow.publishedVersion.publishedAt)}` : "Черновик"}
                            </span>
                            <span>•</span>
                            <span>
                              <strong className="text-foreground font-semibold">Изменено:</strong> {formatDate(workflow.updatedAt)}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 ml-auto">
                            {workflow.status === "published" && workflow.publishedVersion?.definition.trigger?.type === "webhook" && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => createWebhookEndpoint(workflow)}
                                className="h-6 px-2 text-[11px]"
                              >
                                <KeyRound className="size-3 mr-1" />
                                Webhook
                              </Button>
                            )}
                            {workflow.versions.length > 1 && (
                              <details className="relative inline-block">
                                <summary className="cursor-pointer text-[11px] text-muted-foreground hover:text-foreground px-2 py-1 rounded">
                                  Версии ({workflow.versions.length})
                                </summary>
                                <div className="absolute right-0 bottom-full mb-1 z-30 min-w-56 rounded-xl border bg-popover p-2 shadow-md space-y-1">
                                  {workflow.versions.map((ver) => (
                                    <div key={ver.id} className="flex items-center justify-between gap-2 p-1 text-[11px]">
                                      <span>v{ver.number} · {ver.status}</span>
                                      {ver.status === "published" && ver.id !== workflow.publishedVersion?.id && !workflow.draftVersion && workflow.status !== "deactivated" && (
                                        <Button size="sm" variant="outline" className="h-5 text-[10px] px-1" onClick={() => rollback(workflow, ver)}>
                                          Откатить
                                        </Button>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              </details>
                            )}
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() =>
                                setConfirmAction({
                                  workflow,
                                  action: workflow.status === "deactivated" ? "restore" : "deactivate",
                                })
                              }
                              className={cn(
                                "h-6 px-2 text-[11px] cursor-pointer",
                                workflow.status === "deactivated" ? "text-primary" : "text-destructive/80 hover:text-destructive"
                              )}
                            >
                              {workflow.status === "deactivated" ? (
                                <>
                                  <RotateCcw className="size-3 mr-1" />
                                  Восстановить
                                </>
                              ) : (
                                <>
                                  <Archive className="size-3 mr-1" />
                                  Деактивировать
                                </>
                              )}
                            </Button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </TabsContent>
        <TabsContent value="runs">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Журнал запусков</CardTitle>
              <CardDescription>Здесь видно, когда правило сработало и чем закончилось выполнение.</CardDescription>
            </CardHeader>
            <CardContent>
              {!runs.length ? (
                <Empty
                  icon={<CirclePlay />}
                  title="Запусков пока нет"
                  text="Здесь появятся результаты после первого срабатывания правила."
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] text-sm">
                    <thead>
                      <tr className="border-b text-left text-muted-foreground">
                        <th className="p-2">Создан</th>
                        <th className="p-2">Workflow</th>
                        <th className="p-2">Trigger</th>
                        <th className="p-2">Статус</th>
                        <th className="p-2">Действия</th>
                      </tr>
                    </thead>
                    <tbody>
                      {runs.map((run) => (
                        <tr key={run.id} className="border-b">
                          <td className="p-2">{formatDate(run.createdAt)}</td>
                          <td className="p-2">
                            <code>{run.workflowId.slice(0, 8)}</code> · v
                            {run.workflowVersion}
                          </td>
                          <td className="p-2">{run.triggerType}</td>
                          <td className="p-2">
                            <RunBadge status={run.status} />
                            {run.error && (
                              <p className="mt-1 max-w-xs truncate text-xs text-destructive">
                                {run.error}
                              </p>
                            )}
                          </td>
                          <td className="p-2">
                            <div className="flex gap-1">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => loadRun(run.id)}
                              >
                                Log
                              </Button>
                              {["queued", "running", "waiting"].includes(
                                run.status,
                              ) && (
                                <Button
                                  size="icon-sm"
                                  variant="ghost"
                                  aria-label="Приостановить"
                                  onClick={() => controlRun(run, "pause")}
                                >
                                  <CirclePause />
                                </Button>
                              )}
                              {run.status === "paused" && (
                                <Button
                                  size="icon-sm"
                                  variant="ghost"
                                  aria-label="Продолжить"
                                  onClick={() => controlRun(run, "resume")}
                                >
                                  <CirclePlay />
                                </Button>
                              )}
                              {!["cancelled", "succeeded", "failed"].includes(
                                run.status,
                              ) && (
                                <Button
                                  size="icon-sm"
                                  variant="ghost"
                                  aria-label="Отменить"
                                  onClick={() => controlRun(run, "cancel")}
                                >
                                  <Square />
                                </Button>
                              )}
                              {["cancelled", "succeeded", "failed"].includes(
                                run.status,
                              ) && (
                                <Button
                                  size="icon-sm"
                                  variant="ghost"
                                  aria-label="Повторить"
                                  onClick={() => controlRun(run, "rerun")}
                                >
                                  <RotateCcw />
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
        {catalog.advancedAllowed && (
          <TabsContent value="secrets">
            <div className="rounded-2xl border border-border/70 bg-card p-5 shadow-xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-border/40">
                <div>
                  <h2 className="text-sm font-bold text-foreground">API-ключи внешних вебхуков</h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Защищённое хранилище токенов для отправки данных во внешние ветлаборатории и сторонние сервисы.
                  </p>
                </div>
                <Button
                  size="sm"
                  onClick={() => setSecretOpen(true)}
                  className="h-8 text-xs gap-1.5 shadow-xs cursor-pointer"
                >
                  <Plus className="size-3.5" />
                  Добавить ключ
                </Button>
              </div>

              {!secrets.length ? (
                <div className="rounded-xl border border-dashed border-border/80 p-8 text-center space-y-2">
                  <div className="size-9 rounded-xl bg-muted/60 text-muted-foreground flex items-center justify-center mx-auto">
                    <KeyRound className="size-4" />
                  </div>
                  <h3 className="text-xs font-semibold text-foreground">Ключей пока нет</h3>
                  <p className="text-xs text-muted-foreground max-w-md mx-auto">
                    Добавьте заголовок авторизации (например, Bearer токен или API-ключ), если сценарий автоматизации отправляет вебхуки во внешние системы.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {secrets.map((secret) => (
                    <div
                      key={secret.id}
                      className="flex items-center justify-between rounded-xl border border-border/60 bg-muted/20 p-3.5"
                    >
                      <div>
                        <p className="text-xs font-semibold text-foreground">{secret.name}</p>
                        <p className="text-[11px] text-muted-foreground mt-0.5">
                          {secret.status === "active" ? "Активен" : "Деактивирован"} · Создан {formatDate(secret.createdAt)}
                        </p>
                      </div>
                      {secret.status === "active" && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            void perform(async () => {
                              await api(
                                `/api/workflow-secrets/${secret.id}/deactivate`,
                                {
                                  method: "POST",
                                  body: JSON.stringify({
                                    confirm: true,
                                    reason: "Деактивация API-ключа",
                                  }),
                                },
                              );
                              await load();
                            })
                          }
                          className="h-7 text-xs text-destructive/80 hover:text-destructive cursor-pointer"
                        >
                          <Archive className="size-3 mr-1" />
                          Деактивировать
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </TabsContent>
        )}
      </Tabs>

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Новое правило</DialogTitle>
            <DialogDescription>
              Назовите правило так, чтобы коллегам сразу было понятно, зачем оно нужно. Все изменения можно проверить до включения.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <Field label="Название" id="workflow-name">
              <Input
                id="workflow-name"
                value={form.name}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    name: event.target.value,
                  }))
                }
              />
            </Field>
            {(catalog.recipe?.templates || []).length > 0 && (
              <Field label="Готовый вариант" id="workflow-template">
                <div id="workflow-template" className="grid gap-2 sm:grid-cols-2">
                  {(catalog.recipe?.templates || []).map((template) => (
                    <button key={template.code} type="button" className={cn("rounded-lg border p-3 text-left text-sm transition-colors", selectedTemplate?.code === template.code ? "border-primary bg-primary/5" : "hover:bg-muted/50")} onClick={() => { setSelectedTemplate(template); setForm((current) => ({ ...current, name: current.name || template.name, description: current.description || template.description })); }}>
                      <span className="block font-medium">{template.name}</span>
                      <span className="mt-1 block text-xs text-muted-foreground">{template.description}</span>
                    </button>
                  ))}
                </div>
              </Field>
            )}
            <Field label="Описание" id="workflow-description">
              <Textarea
                id="workflow-description"
                value={form.description}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    description: event.target.value,
                  }))
                }
              />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFormOpen(false)}>
              Отмена
            </Button>
            <Button
              disabled={busy || !form.name}
              onClick={createWorkflow}
            >
              {busy && <Loader2 className="animate-spin" />}Создать и настроить
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(editor && !advancedMode)} onOpenChange={(open) => !open && setEditor(null)}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Настройка · {editor?.name}</DialogTitle>
            <DialogDescription>Ответьте на три вопроса: когда запускать правило, при каком условии и что нужно сделать.</DialogDescription>
          </DialogHeader>
          <div className="space-y-5">
            <section className="rounded-xl border p-4">
              <p className="mb-3 text-sm font-semibold">Готовый шаблон</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {(catalog.recipe?.templates || []).map((template) => <button key={template.code} type="button" className="rounded-lg border p-3 text-left hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2" onClick={() => setRecipe(structuredClone(template.recipe))}><span className="block text-sm font-medium">{template.name}</span><span className="mt-1 block text-xs text-muted-foreground">{template.description}</span></button>)}
              </div>
            </section>
            <section className="rounded-xl border p-4">
              <p className="mb-3 text-sm font-semibold">Когда</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Событие" id="recipe-trigger"><select id="recipe-trigger" className="h-9 w-full rounded-lg border bg-background px-3 text-sm" value={recipe.trigger.type} onChange={(event) => setRecipe((current) => ({ ...current, trigger: { type: event.target.value, objectCode: "client", ...(event.target.value === "manual" ? { scope: "single" } : {}), ...(event.target.value === "field_changed" ? { fieldCodes: ["phone"] } : {}) } }))}><option value="record_created">Запись создана</option><option value="record_updated">Запись изменена</option><option value="field_changed">Изменилось поле</option><option value="record_deactivated">Запись деактивирована</option><option value="manual">Ручной запуск</option></select></Field>
                <Field label="Объект" id="recipe-object"><select id="recipe-object" className="h-9 w-full rounded-lg border bg-background px-3 text-sm" value={String(recipe.trigger.objectCode || "client")} onChange={(event) => setRecipe((current) => ({ ...current, trigger: { ...current.trigger, objectCode: event.target.value } }))}>{recipeObjects.map((object) => <option key={object.code} value={object.code}>{object.label}</option>)}</select></Field>
              </div>
            </section>
            <section className="rounded-xl border p-4">
              <div className="mb-3 flex items-center justify-between"><p className="text-sm font-semibold">Если</p><Button size="sm" variant="outline" disabled={!recipe.conditions.length && !recipeFields.length} onClick={() => setRecipe((current) => ({ ...current, conditions: current.conditions.length ? [] : [{ field: recipeFields[0]?.code || "id", operator: "eq", value: true }] }))}>{recipe.conditions.length ? "Убрать условие" : "Добавить условие"}</Button></div>
              {recipe.conditions.length ? <div className="grid gap-2 sm:grid-cols-3"><select aria-label="Поле условия" className="h-9 rounded-lg border bg-background px-3 text-sm" value={recipe.conditions[0].field} onChange={(event) => setRecipe((current) => ({ ...current, conditions: [{ ...current.conditions[0], field: event.target.value }] }))}>{recipeFields.map((field) => <option key={field.code} value={field.code}>{field.label}</option>)}</select><select aria-label="Оператор условия" className="h-9 rounded-lg border bg-background px-3 text-sm" value={recipe.conditions[0].operator} onChange={(event) => setRecipe((current) => ({ ...current, conditions: [{ ...current.conditions[0], operator: event.target.value }] }))}><option value="eq">равно</option><option value="neq">не равно</option><option value="contains">содержит</option><option value="exists">заполнено</option></select><Input aria-label="Значение условия" value={String(recipe.conditions[0].value ?? "")} onChange={(event) => setRecipe((current) => ({ ...current, conditions: [{ ...current.conditions[0], value: event.target.value }] }))}/></div> : <p className="text-sm text-muted-foreground">Без дополнительных условий.</p>}
            </section>
            <section className="rounded-xl border p-4">
              <div className="mb-3 flex items-center justify-between"><p className="text-sm font-semibold">Сделать</p><select aria-label="Добавить действие" className="h-9 rounded-lg border bg-background px-3 text-sm" value="" onChange={(event) => { const type = event.target.value; if (!type) return; const next: RecipeAction = type === "create_task" ? { type, title: "Новая задача", priority: "normal", description: "" } : type === "notification" ? { type, title: "Напоминание", body: "" } : type === "message_draft" ? { type, channel: "sms", recipient: "{{trigger.record.fields.phone}}", body: "" } : { type, objectCode: "client", values: {} }; setRecipe((current) => ({ ...current, actions: [...current.actions, next] })); }}><option value="">Добавить…</option>{(catalog.recipe?.actions || []).map((action) => <option key={action.type} value={action.type}>{action.label}</option>)}</select></div>
              <div className="space-y-3">{recipe.actions.map((action, index) => <div key={`${action.type}-${index}`} className="rounded-lg bg-muted/40 p-3"><div className="mb-2 flex items-center justify-between"><span className="text-sm font-medium">{catalog.recipe?.actions.find((item) => item.type === action.type)?.label || action.type}</span><Button size="icon-sm" variant="ghost" aria-label="Удалить действие" disabled={recipe.actions.length === 1} onClick={() => setRecipe((current) => ({ ...current, actions: current.actions.filter((_, actionIndex) => actionIndex !== index) }))}><Trash2 /></Button></div>{action.type === "create_task" ? <div className="grid gap-2 sm:grid-cols-2"><Input aria-label="Название задачи" value={action.title || ""} onChange={(event) => updateRecipeAction(index, { title: event.target.value })}/><select aria-label="Приоритет" className="h-9 rounded-lg border bg-background px-3 text-sm" value={action.priority || "normal"} onChange={(event) => updateRecipeAction(index, { priority: event.target.value })}><option value="normal">Обычный</option><option value="high">Высокий</option><option value="urgent">Срочный</option></select></div> : action.type === "notification" ? <div className="grid gap-2 sm:grid-cols-2"><Input aria-label="Заголовок уведомления" value={action.title || ""} onChange={(event) => updateRecipeAction(index, { title: event.target.value })}/><Input aria-label="Текст уведомления" value={action.body || ""} onChange={(event) => updateRecipeAction(index, { body: event.target.value })}/></div> : action.type === "message_draft" ? <div className="grid gap-2"><Input aria-label="Получатель черновика" value={action.recipient || ""} onChange={(event) => updateRecipeAction(index, { recipient: event.target.value })}/><Textarea aria-label="Текст черновика" value={action.body || ""} onChange={(event) => updateRecipeAction(index, { body: event.target.value })}/><p className="text-xs text-muted-foreground">Создаётся только черновик. Сообщение не считается отправленным.</p></div> : <div className="grid gap-2"><select aria-label="Объект действия" className="h-9 rounded-lg border bg-background px-3 text-sm" value={action.objectCode || String(recipe.trigger.objectCode || "client")} onChange={(event) => updateRecipeAction(index, { objectCode: event.target.value, values: {} })}>{recipeObjects.filter((object) => object.code !== "pet").map((object) => <option key={object.code} value={object.code}>{object.label}</option>)}</select>{action.type === "update_record" && <Input aria-label="ID изменяемой записи" value={action.recordId || "{{trigger.record.id}}"} onChange={(event) => updateRecipeAction(index, { recordId: event.target.value })}/>} {(action.objectCode || recipe.trigger.objectCode) === recipe.trigger.objectCode ? recipeFields.filter((field) => action.objectCode !== "client" || ["full_name", "phone", "email", "note", "source", "discount"].includes(field.code)).map((field) => <label key={field.code} className="text-xs text-muted-foreground">{field.label}{field.isRequired ? " *" : ""}<Input className="mt-1" value={String(action.values?.[field.code] ?? "")} onChange={(event) => updateRecipeAction(index, { values: { ...(action.values || {}), [field.code]: event.target.value } })}/></label>) : <p className="text-xs text-muted-foreground">Для выбора полей укажите тот же объект, что и в событии.</p>}</div>}</div>)}</div>
            </section>
            <section className="rounded-xl border p-4"><p className="mb-3 text-sm font-semibold">Когда выполнить</p><div className="grid gap-3 sm:grid-cols-2"><select aria-label="Срок выполнения" className="h-9 rounded-lg border bg-background px-3 text-sm" value={recipe.timing.mode} onChange={(event) => setRecipe((current) => ({ ...current, timing: { ...current.timing, mode: event.target.value as "immediate" | "delay" } }))}><option value="immediate">Сразу</option><option value="delay">Через заданное время</option></select>{recipe.timing.mode === "delay" && <Input aria-label="Задержка в минутах" type="number" min={1} max={10080} value={Math.max(1, Math.round(recipe.timing.seconds / 60))} onChange={(event) => setRecipe((current) => ({ ...current, timing: { mode: "delay", seconds: Number(event.target.value) * 60 } }))}/>}</div></section>
            {(catalog.recipe?.extensions || []).length ? <p className="text-xs text-muted-foreground">Будущие возможности подключаются без изменения сценария: {catalog.recipe?.extensions.map((item) => item.label).join(", ")}.</p> : null}
          </div>
          <DialogFooter className="flex-wrap">
            {catalog.advancedAllowed && <Button variant="ghost" onClick={() => setAdvancedMode(true)}><KeyRound />Расширенный редактор</Button>}
            <Button variant="outline" onClick={testRecipe} disabled={busy}><Beaker />Проверить без изменений</Button>
            <Button variant="outline" onClick={() => setEditor(null)}>Закрыть</Button>
            <Button onClick={saveRecipe} disabled={busy}><Save />Сохранить настройки</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(editor && advancedMode)}
        onOpenChange={(open) => !open && setEditor(null)}
      >
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-[1100px]">
          <DialogHeader>
            <DialogTitle>Расширенный graph editor · {editor?.name}</DialogTitle>
            <DialogDescription>
              Trigger и actions используют immutable metadata codes. Test mode
              не выполняет side effects.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 lg:grid-cols-[240px_minmax(0,1fr)_300px]">
            <div className="space-y-3">
              <p className="text-sm font-medium">Trigger</p>
              <select
                aria-label="Тип trigger"
                className="h-9 w-full rounded-lg border bg-background px-2 text-sm"
                value={graph.trigger?.type || ""}
                onChange={(event) =>
                  setGraph((current) => ({
                    ...current,
                    trigger: event.target.value
                      ? {
                          type: event.target.value,
                          config:
                            event.target.value === "manual"
                              ? { scope: "global" }
                              : event.target.value === "schedule"
                                ? {
                                    timezone: "Europe/Moscow",
                                    cadence: "daily",
                                    hour: 9,
                                    minute: 0,
                                    weekday: 1,
                                  }
                                : event.target.value === "webhook"
                                  ? { schema: {} }
                                  : { objectCode: "client" },
                        }
                      : null,
                  }))
                }
              >
                <option value="">Выберите trigger</option>
                {catalog.triggers.map((item) => (
                  <option key={item.type} value={item.type}>
                    {item.label}
                  </option>
                ))}
              </select>
              {graph.trigger && (
                <JsonEditor
                  id="trigger-config"
                  value={graph.trigger.config}
                  onChange={(config) =>
                    setGraph((current) => ({
                      ...current,
                      trigger: current.trigger
                        ? { ...current.trigger, config }
                        : null,
                    }))
                  }
                />
              )}
              <p className="text-sm font-medium">Actions</p>
              <div className="grid gap-1">
                {catalog.nodes.map((item) => (
                  <Button
                    key={item.type}
                    size="sm"
                    variant="outline"
                    className="justify-start"
                    onClick={() => addNode(item.type)}
                  >
                    <Plus />
                    {item.label}
                  </Button>
                ))}
              </div>
            </div>
            <div className="min-w-0 space-y-3">
              <div className="flex items-center justify-between">
                <p className="font-medium">Граф</p>
                <Button size="sm" variant="outline" onClick={addEdge}>
                  <GitBranch />
                  Добавить связь
                </Button>
              </div>
              <div className="min-h-56 overflow-x-auto rounded-xl border bg-muted/20 p-4">
                <div className="flex min-w-max items-center gap-2">
                  {graph.nodes.length ? (
                    graph.nodes.map((node, index) => (
                      <div key={node.id} className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedNode(node.id)}
                          className={cn(
                            "w-48 rounded-lg border bg-background p-3 text-left shadow-sm outline-none focus-visible:ring-2",
                            selectedNode === node.id &&
                              "border-primary ring-2 ring-primary/20",
                          )}
                        >
                          <span className="text-xs text-muted-foreground">
                            {catalogLabel(node.type)}
                          </span>
                          <span className="mt-1 block truncate font-medium">
                            {node.name}
                          </span>
                          <code className="mt-2 block truncate text-[11px]">
                            {node.id}
                          </code>
                        </button>
                        {index < graph.nodes.length - 1 && (
                          <ChevronRight className="text-muted-foreground" />
                        )}
                      </div>
                    ))
                  ) : (
                    <div className="flex w-full flex-col items-center justify-center py-12 text-center text-muted-foreground">
                      <WorkflowIcon className="mb-2 size-7" />
                      <p>Добавьте первый action из палитры</p>
                    </div>
                  )}
                </div>
              </div>
              <div className="rounded-lg border p-3">
                <p className="mb-2 font-medium">Связи</p>
                {!graph.edges.length ? (
                  <p className="text-sm text-muted-foreground">
                    Связей пока нет. У каждого publishable graph должен быть
                    один root и достижимые nodes.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {graph.edges.map((edge) => (
                      <div
                        key={edge.id}
                        className="grid items-center gap-2 rounded-md bg-muted/40 p-2 sm:grid-cols-[1fr_110px_1fr_auto]"
                      >
                        <select
                          aria-label="Источник связи"
                          className="h-8 rounded border bg-background px-2"
                          value={edge.source}
                          onChange={(event) =>
                            setGraph((current) => ({
                              ...current,
                              edges: current.edges.map((item) =>
                                item.id === edge.id
                                  ? { ...item, source: event.target.value }
                                  : item,
                              ),
                            }))
                          }
                        >
                          {graph.nodes.map((node) => (
                            <option key={node.id} value={node.id}>
                              {node.name}
                            </option>
                          ))}
                        </select>
                        <select
                          aria-label="Выход связи"
                          className="h-8 rounded border bg-background px-2"
                          value={edge.sourceHandle}
                          onChange={(event) =>
                            setGraph((current) => ({
                              ...current,
                              edges: current.edges.map((item) =>
                                item.id === edge.id
                                  ? {
                                      ...item,
                                      sourceHandle: event.target.value,
                                    }
                                  : item,
                              ),
                            }))
                          }
                        >
                          <option value="success">success</option>
                          <option value="true">true</option>
                          <option value="false">false</option>
                          <option value="item">item</option>
                          <option value="done">done</option>
                        </select>
                        <select
                          aria-label="Цель связи"
                          className="h-8 rounded border bg-background px-2"
                          value={edge.target}
                          onChange={(event) =>
                            setGraph((current) => ({
                              ...current,
                              edges: current.edges.map((item) =>
                                item.id === edge.id
                                  ? { ...item, target: event.target.value }
                                  : item,
                              ),
                            }))
                          }
                        >
                          {graph.nodes.map((node) => (
                            <option key={node.id} value={node.id}>
                              {node.name}
                            </option>
                          ))}
                        </select>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label="Удалить связь"
                          onClick={() =>
                            setGraph((current) => ({
                              ...current,
                              edges: current.edges.filter(
                                (item) => item.id !== edge.id,
                              ),
                            }))
                          }
                        >
                          <Trash2 />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="space-y-3 rounded-xl border p-3">
              {selected ? (
                <>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-medium">Настройка action</p>
                      <p className="text-xs text-muted-foreground">
                        {catalogLabel(selected.type)}
                      </p>
                    </div>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label="Удалить action"
                      onClick={() => removeNode(selected.id)}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                  <Field label="Название" id="node-name">
                    <Input
                      id="node-name"
                      value={selected.name}
                      onChange={(event) =>
                        setGraph((current) => ({
                          ...current,
                          nodes: current.nodes.map((node) =>
                            node.id === selected.id
                              ? { ...node, name: event.target.value }
                              : node,
                          ),
                        }))
                      }
                    />
                  </Field>
                  <Field label="Immutable node id" id="node-id">
                    <Input id="node-id" value={selected.id} disabled />
                  </Field>
                  <Field label="Конфигурация JSON" id="node-config">
                    <JsonEditor
                      id="node-config"
                      rows={12}
                      value={selected.config}
                      onChange={(config) =>
                        setGraph((current) => ({
                          ...current,
                          nodes: current.nodes.map((node) =>
                            node.id === selected.id
                              ? { ...node, config }
                              : node,
                          ),
                        }))
                      }
                    />
                  </Field>
                  <div className="rounded-lg bg-muted/50 p-2 text-xs text-muted-foreground">
                    <p className="font-medium text-foreground">Variables</p>
                    <div className="mt-2 flex gap-2">
                      <select
                        aria-label="Доступная variable"
                        className="h-8 min-w-0 flex-1 rounded-md border bg-background px-2 font-mono"
                        value={variablePath}
                        onChange={(event) =>
                          setVariablePath(event.target.value)
                        }
                      >
                        {availableVariables.map((path) => (
                          <option key={path} value={path}>
                            {path}
                          </option>
                        ))}
                      </select>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={insertVariable}
                      >
                        Вставить
                      </Button>
                    </div>
                    <p className="mt-1">
                      Future-step references и циклы блокируются
                      backend-валидацией.
                    </p>
                  </div>
                </>
              ) : (
                <div className="flex min-h-48 items-center justify-center text-center text-sm text-muted-foreground">
                  Выберите action в графе
                </div>
              )}
            </div>
          </div>
          <DialogFooter className="flex-wrap">
            <Button variant="ghost" onClick={() => setAdvancedMode(false)}>Обычный режим</Button>
            <Button
              variant="outline"
              onClick={() => setTestOpen(true)}
              disabled={!graph.nodes.length}
            >
              <Beaker />
              Test mode
            </Button>
            <Button variant="outline" onClick={() => setEditor(null)}>
              Закрыть
            </Button>
            <Button onClick={saveDraft} disabled={busy}>
              <Save />
              Сохранить draft
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={testOpen} onOpenChange={setTestOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Test mode</DialogTitle>
            <DialogDescription>
              Выполнит граф с sample payload;
              create/update/task/notification/message/HTTP будут только
              симулированы.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            rows={14}
            className="font-mono text-xs"
            value={testSample}
            onChange={(event) => setTestSample(event.target.value)}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setTestOpen(false)}>
              Отмена
            </Button>
            <Button onClick={testWorkflow} disabled={busy}>
              <Beaker />
              Запустить тест
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog
        open={Boolean(publishPreview)}
        onOpenChange={(open) => !open && setPublishPreview(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Опубликовать immutable snapshot?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {publishPreview && (
                <>
                  Trigger:{" "}
                  {publishPreview.preview.diff.triggerChanged
                    ? "изменён"
                    : "без изменений"}
                  ; nodes: +{publishPreview.preview.diff.summary.added} / −
                  {publishPreview.preview.diff.summary.removed} / Δ
                  {publishPreview.preview.diff.summary.changed}; edges:{" "}
                  {publishPreview.preview.diff.edgesChanged
                    ? "изменены"
                    : "без изменений"}
                  . Runs будут использовать права текущего публикатора.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction onClick={publish}>
              Опубликовать
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={Boolean(confirmAction)}
        onOpenChange={(open) => !open && setConfirmAction(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmAction?.action === "deactivate"
                ? "Деактивировать workflow?"
                : "Восстановить workflow?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmAction?.action === "deactivate"
                ? "Новые события перестанут создавать runs. Версии и журналы сохранятся."
                : "Последняя published-версия снова начнёт принимать события."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              variant={
                confirmAction?.action === "deactivate"
                  ? "destructive"
                  : "default"
              }
              onClick={lifecycle}
            >
              {confirmAction?.action === "deactivate"
                ? "Деактивировать"
                : "Восстановить"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <Dialog
        open={Boolean(runDetail)}
        onOpenChange={(open) => !open && setRunDetail(null)}
      >
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Execution log</DialogTitle>
            <DialogDescription>
              {runDetail?.id} · workflow v{runDetail?.workflowVersion} ·
              стоимость {runDetail?.totalCost || 0}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {runDetail?.steps?.map((step, index) => (
              <details
                key={step.id}
                className="rounded-lg border p-3"
                open={step.status === "failed"}
              >
                <summary className="cursor-pointer font-medium">
                  {index + 1}. {runStepSummary(step)} · {step.status} · попытка{" "}
                  {step.attempt} · стоимость {step.cost}
                </summary>
                {step.error && (
                  <p className="mt-2 text-sm text-destructive">{step.error}</p>
                )}
                {runStepHref(step) && (
                  <a
                    className="mt-2 inline-flex text-sm text-primary underline-offset-4 hover:underline"
                    href={runStepHref(step) || undefined}
                  >
                    Открыть связанную запись
                  </a>
                )}
                <pre className="mt-2 max-h-52 overflow-auto rounded bg-muted p-2 text-xs">
                  {JSON.stringify(
                    { input: step.input, output: step.output },
                    null,
                    2,
                  )}
                </pre>
              </details>
            ))}
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={secretOpen} onOpenChange={setSecretOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Новый API-ключ вебхука</DialogTitle>
            <DialogDescription>
              Укажите название внешнего сервиса и заголовок авторизации. Значения шифруются на сервере и никогда не передаются в браузер в открытом виде.
            </DialogDescription>
          </DialogHeader>
          <Field label="Название сервиса" id="secret-name">
            <Input
              id="secret-name"
              placeholder="Например: ВетЛаборатория Шанс Био"
              value={secretForm.name}
              onChange={(event) =>
                setSecretForm((current) => ({
                  ...current,
                  name: event.target.value,
                }))
              }
            />
          </Field>
          <Field label="Заголовки авторизации (HTTP Headers JSON)" id="secret-headers">
            <Textarea
              id="secret-headers"
              rows={5}
              placeholder='{ "Authorization": "Bearer ваш_токен_доступа" }'
              className="font-mono text-xs"
              value={secretForm.headers}
              onChange={(event) =>
                setSecretForm((current) => ({
                  ...current,
                  headers: event.target.value,
                }))
              }
            />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSecretOpen(false)}>
              Отмена
            </Button>
            <Button onClick={createSecret} disabled={!secretForm.name || busy}>
              <KeyRound className="size-3.5" />
              Сохранить ключ
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(manualWorkflow)}
        onOpenChange={(open) => !open && setManualWorkflow(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Manual run · {manualWorkflow?.name}</DialogTitle>
            <DialogDescription>
              Для single передайте record, для bulk — records (до 100). Global
              scope может использовать только input.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            aria-label="Manual payload JSON"
            rows={12}
            className="font-mono text-xs"
            value={manualPayload}
            onChange={(event) => setManualPayload(event.target.value)}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setManualWorkflow(null)}>
              Отмена
            </Button>
            <Button onClick={runManual} disabled={busy}>
              <CirclePlay />
              Поставить в очередь
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(webhookEndpoint)}
        onOpenChange={(open) => !open && setWebhookEndpoint(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Signed webhook endpoint</DialogTitle>
            <DialogDescription>
              Подписывайте строку timestamp.rawBody HMAC-SHA256 и передавайте
              X-Heew-Timestamp и X-Heew-Signature. Secret показывается только
              при создании.
            </DialogDescription>
          </DialogHeader>
          <Field label="Endpoint URL" id="webhook-url">
            <Input
              id="webhook-url"
              readOnly
              value={
                webhookEndpoint
                  ? `${window.location.origin}/api/workflow-hooks/${webhookEndpoint.id}`
                  : ""
              }
            />
          </Field>
          <Field label="One-time secret" id="webhook-secret">
            <Input
              id="webhook-secret"
              readOnly
              value={webhookEndpoint?.secret || "Уже был показан ранее"}
            />
          </Field>
        </DialogContent>
      </Dialog>
    </div>
  );
}



function runStepSummary(step: RunStep) {
  const output = (step.output && typeof step.output === "object"
    ? step.output
    : {}) as Record<string, unknown>;
  const simulated = output.simulated === true ? "Тест: " : "";
  const labels: Record<string, string> = {
    filter: output.matched === false ? "Условие не выполнено" : "Условие выполнено",
    delay: `Отложено на ${Number(output.delaySeconds || 0)} сек.`,
    create_task: "Создана задача",
    notification: "Создано внутреннее уведомление",
    message_draft: "Подготовлен черновик сообщения — отправка не выполнялась",
    create_record: "Создана запись",
    update_record: "Обновлена запись",
    end: "Сценарий завершён",
  };
  return `${simulated}${labels[step.nodeType] || step.nodeId}`;
}

function runStepHref(step: RunStep) {
  if (!step.output || typeof step.output !== "object") return null;
  const output = step.output as Record<string, unknown>;
  if (output.simulated === true || output.id == null) return null;
  if (step.nodeType === "create_task") return `/tasks/${output.id}`;
  if (!["create_record", "update_record"].includes(step.nodeType)) return null;
  const input = (step.input && typeof step.input === "object"
    ? step.input
    : {}) as Record<string, unknown>;
  const prefix = { client: "clients", pet: "pets", appointment: "appointments" }[
    String(input.objectCode || "")
  ];
  return prefix ? `/${prefix}/${output.id}` : null;
}

function RunBadge({ status }: { status: string }) {
  return (
    <span
      className={cn(
        "rounded-full px-2 py-1 text-xs",
        status === "succeeded"
          ? "bg-emerald-100 text-emerald-800"
          : status === "failed"
            ? "bg-red-100 text-red-800"
            : status === "running"
              ? "bg-sky-100 text-sky-800"
              : "bg-muted text-muted-foreground",
      )}
    >
      {RUN_LABEL[status] || status}
    </span>
  );
}
function Empty({
  icon,
  title,
  text,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  text: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex min-h-52 flex-col items-center justify-center gap-3 text-center">
      <span className="flex size-11 items-center justify-center rounded-full bg-muted text-muted-foreground">
        {icon}
      </span>
      <div>
        <p className="font-medium">{title}</p>
        <p className="mt-1 max-w-lg text-sm text-muted-foreground">{text}</p>
      </div>
      {action}
    </div>
  );
}
function Field({
  label,
  id,
  children,
}: {
  label: string;
  id: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}
