const TRIGGER_TYPES = Object.freeze([
  "record_created",
  "record_updated",
  "record_deactivated",
  "field_changed",
  "manual",
  "schedule",
  "webhook",
]);

const NODE_TYPES = Object.freeze([
  "search_record",
  "create_record",
  "update_record",
  "create_task",
  "notification",
  "message_draft",
  "filter",
  "branch",
  "iterator",
  "delay",
  "http_request",
  "ai_action",
  "human_approval",
  "end",
]);

const SIDE_EFFECT_NODE_TYPES = Object.freeze([
  "create_record",
  "update_record",
  "create_task",
  "notification",
  "message_draft",
  "http_request",
  "ai_action",
]);

const SAFE_RERUN_NODE_TYPES = Object.freeze([
  "search_record",
  "filter",
  "branch",
  "iterator",
  "delay",
]);

const NODE_LABELS = Object.freeze({
  search_record: "Найти записи",
  create_record: "Создать запись",
  update_record: "Обновить запись",
  create_task: "Создать задачу",
  notification: "Уведомление",
  message_draft: "Черновик сообщения",
  filter: "Фильтр",
  branch: "Ветка",
  iterator: "Итератор",
  delay: "Задержка",
  http_request: "HTTP request",
  ai_action: "AI action",
  human_approval: "Подтверждение человеком",
  end: "Завершить сценарий",
});

const TRIGGER_LABELS = Object.freeze({
  record_created: "Запись создана",
  record_updated: "Запись изменена",
  record_deactivated: "Запись деактивирована",
  field_changed: "Изменились выбранные поля",
  manual: "Ручной запуск",
  schedule: "Расписание",
  webhook: "Подписанный webhook",
});

function problem(message, details = {}) {
  return Object.assign(new Error(message), { status: 400, details });
}

function plainObject(value, name) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw problem(`${name} должен быть объектом`);
  }
  return value;
}

function code(value, name) {
  const normalized = String(value || "").trim().toLowerCase();
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(normalized)) {
    throw problem(`${name} должен быть immutable metadata code`);
  }
  return normalized;
}

function nodeId(value, name = "node id") {
  const normalized = String(value || "").trim();
  if (!/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(normalized)) {
    throw problem(`${name} должен содержать 1–64 латинских символа, цифры, _ или -`);
  }
  return normalized;
}

function smallObject(value, name, max = 20_000) {
  const object = value === undefined ? {} : plainObject(value, name);
  const serialized = JSON.stringify(object);
  if (serialized.length > max) throw problem(`${name} превышает допустимый размер`);
  return JSON.parse(serialized);
}

function validateTimezone(value) {
  const timezone = String(value || "").trim();
  try { new Intl.DateTimeFormat("ru-RU", { timeZone: timezone }).format(); }
  catch { throw problem("Укажите корректный IANA timezone для schedule"); }
  return timezone;
}

function normalizeTrigger(input, { strict }) {
  if (!input) {
    if (strict) throw problem("Добавьте trigger");
    return null;
  }
  const trigger = plainObject(input, "trigger");
  const type = String(trigger.type || "");
  if (!TRIGGER_TYPES.includes(type)) throw problem("Недопустимый trigger type");
  const config = smallObject(trigger.config, "trigger config");
  if (["record_created", "record_updated", "record_deactivated", "field_changed"].includes(type)) {
    config.objectCode = code(config.objectCode, "trigger objectCode");
  }
  if (type === "field_changed") {
    if (!Array.isArray(config.fieldCodes) || !config.fieldCodes.length || config.fieldCodes.length > 50) {
      throw problem("Field-changed trigger должен содержать 1–50 field codes");
    }
    config.fieldCodes = [...new Set(config.fieldCodes.map((item) => code(item, "trigger fieldCode")))];
  }
  if (type === "record_updated") {
    config.fieldCodes = Array.isArray(config.fieldCodes)
      ? [...new Set(config.fieldCodes.map((item) => code(item, "trigger fieldCode")))]
      : [];
    config.maxDepth = Math.min(10, Math.max(1, Number(config.maxDepth) || 3));
  }
  if (type === "manual") {
    const scope = String(config.scope || "single");
    if (!["global", "single", "bulk"].includes(scope)) throw problem("Некорректный manual scope");
    config.scope = scope;
    if (scope !== "global") config.objectCode = code(config.objectCode, "manual objectCode");
  }
  if (type === "schedule") {
    config.timezone = validateTimezone(config.timezone);
    config.cadence = String(config.cadence || "daily");
    if (!["hourly", "daily", "weekly"].includes(config.cadence)) throw problem("Некорректная schedule cadence");
    config.minute = Math.min(59, Math.max(0, Number(config.minute) || 0));
    config.hour = Math.min(23, Math.max(0, Number(config.hour) || 0));
    config.weekday = Math.min(6, Math.max(0, Number(config.weekday) || 1));
  }
  if (type === "webhook") config.schema = smallObject(config.schema, "webhook schema", 8_000);
  return { type, config };
}

function normalizeNode(input, position) {
  const node = plainObject(input, `node ${position + 1}`);
  const id = nodeId(node.id);
  const type = String(node.type || "");
  if (!NODE_TYPES.includes(type)) throw problem(`Недопустимый node type: ${type}`);
  const config = smallObject(node.config, `config узла ${id}`);
  if (["search_record", "create_record", "update_record"].includes(type)) {
    config.objectCode = code(config.objectCode, `${id}.objectCode`);
  }
  if (type === "search_record") config.limit = Math.min(100, Math.max(1, Number(config.limit) || 20));
  if (type === "create_task") {
    config.priority = String(config.priority || "normal");
    if (!["low", "normal", "high", "urgent"].includes(config.priority)) throw problem(`Некорректный priority узла ${id}`);
  }
  if (type === "message_draft") {
    config.channel = String(config.channel || "sms");
    if (!["sms", "email", "messenger"].includes(config.channel)) throw problem(`Некорректный channel узла ${id}`);
  }
  if (["filter", "branch"].includes(type)) {
    const condition = plainObject(config.condition, `condition узла ${id}`);
    if (!["eq", "neq", "contains", "gt", "gte", "lt", "lte", "exists"].includes(condition.operator)) {
      throw problem(`Некорректный condition operator узла ${id}`);
    }
  }
  if (type === "iterator" && !config.items) throw problem(`Узел ${id} должен содержать items variable`);
  if (type === "delay") config.seconds = Math.min(604_800, Math.max(0, Number(config.seconds) || 0));
  if (type === "http_request") {
    config.method = String(config.method || "POST").toUpperCase();
    if (!["GET", "POST", "PUT", "PATCH", "DELETE"].includes(config.method)) throw problem(`Некорректный HTTP method узла ${id}`);
    if (!String(config.url || "").startsWith("https://")) throw problem(`HTTP URL узла ${id} должен использовать HTTPS`);
    if (config.secretId != null && !/^[0-9a-f-]{36}$/i.test(String(config.secretId))) throw problem(`Некорректный secretId узла ${id}`);
  }
  if (type === "ai_action") {
    config.prompt = String(config.prompt || "").trim();
    if (!config.prompt || config.prompt.length > 20_000) throw problem(`AI action ${id} должен содержать prompt до 20 000 символов`);
    config.dataClass = String(config.dataClass || "operational");
    if (!["general", "operational", "personal", "medical", "financial"].includes(config.dataClass)) throw problem(`Некорректный dataClass узла ${id}`);
  }
  if (type === "human_approval") {
    config.scope = String(config.scope || "general");
    if (!["general", "medical", "financial", "bulk", "destructive"].includes(config.scope)) throw problem(`Некорректный approval scope узла ${id}`);
    config.title = String(config.title || "Требуется подтверждение").slice(0, 160);
  }
  return {
    id,
    type,
    name: String(node.name || NODE_LABELS[type]).trim().slice(0, 120) || NODE_LABELS[type],
    position: {
      x: Number.isFinite(Number(node.position?.x)) ? Number(node.position.x) : position * 260,
      y: Number.isFinite(Number(node.position?.y)) ? Number(node.position.y) : 80,
    },
    config,
  };
}

function normalizeEdge(input, position, nodes) {
  const edge = plainObject(input, `edge ${position + 1}`);
  const source = nodeId(edge.source, "edge source");
  const target = nodeId(edge.target, "edge target");
  if (!nodes.has(source) || !nodes.has(target)) throw problem("Edge ссылается на неизвестный node");
  if (source === target) throw problem("Self-loop запрещён");
  const sourceType = nodes.get(source).type;
  const allowedHandles = sourceType === "branch" || sourceType === "filter"
    ? ["true", "false"]
    : sourceType === "iterator" ? ["item", "done"] : ["success"];
  const sourceHandle = String(edge.sourceHandle || allowedHandles[0]);
  if (!allowedHandles.includes(sourceHandle)) throw problem(`Некорректный выход ${sourceHandle} узла ${source}`);
  return {
    id: String(edge.id || `edge_${position + 1}`).slice(0, 100),
    source,
    target,
    sourceHandle,
  };
}

function graphTopology(nodes, edges) {
  const indegree = new Map([...nodes.keys()].map((id) => [id, 0]));
  for (const edge of edges) indegree.set(edge.target, indegree.get(edge.target) + 1);
  const queue = [...indegree].filter(([, count]) => count === 0).map(([id]) => id);
  const order = [];
  while (queue.length) {
    const id = queue.shift();
    order.push(id);
    for (const edge of edges.filter((item) => item.source === id)) {
      indegree.set(edge.target, indegree.get(edge.target) - 1);
      if (indegree.get(edge.target) === 0) queue.push(edge.target);
    }
  }
  if (order.length !== nodes.size) throw problem("Workflow graph содержит цикл");
  return order;
}

function ancestorMap(order, edges) {
  const ancestors = new Map(order.map((id) => [id, new Set()]));
  for (const id of order) {
    for (const edge of edges.filter((item) => item.target === id)) {
      ancestors.get(id).add(edge.source);
      for (const ancestor of ancestors.get(edge.source)) ancestors.get(id).add(ancestor);
    }
  }
  return ancestors;
}

function references(value) {
  const found = [];
  const visit = (item) => {
    if (typeof item === "string") {
      for (const match of item.matchAll(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g)) found.push(match[1]);
    } else if (Array.isArray(item)) item.forEach(visit);
    else if (item && typeof item === "object") Object.values(item).forEach(visit);
  };
  visit(value);
  return found;
}

function validateReferences(nodes, ancestors) {
  for (const node of nodes.values()) {
    for (const reference of references(node.config)) {
      if (reference.startsWith("trigger.") || reference === "item" || reference.startsWith("item.")) continue;
      const match = reference.match(/^steps\.([a-zA-Z][a-zA-Z0-9_-]{0,63})\./);
      if (!match || !nodes.has(match[1])) throw problem(`Узел ${node.id} содержит неизвестную variable: ${reference}`);
      if (!ancestors.get(node.id).has(match[1])) throw problem(`Узел ${node.id} не может читать будущий шаг ${match[1]}`);
    }
  }
}

export function normalizeWorkflowGraph(value, { strict = true } = {}) {
  const graph = plainObject(value, "workflow graph");
  if (Number(graph.schemaVersion || 1) !== 1) throw problem("Неподдерживаемая schemaVersion workflow");
  const trigger = normalizeTrigger(graph.trigger, { strict });
  if (!Array.isArray(graph.nodes) || graph.nodes.length > 100 || (strict && !graph.nodes.length)) {
    throw problem(strict ? "Workflow должен содержать 1–100 nodes" : "Workflow может содержать не более 100 nodes");
  }
  const normalizedNodes = graph.nodes.map(normalizeNode);
  const nodes = new Map();
  for (const node of normalizedNodes) {
    if (nodes.has(node.id)) throw problem(`Node id должен быть уникальным: ${node.id}`);
    nodes.set(node.id, node);
  }
  if (!Array.isArray(graph.edges) || graph.edges.length > 300) throw problem("Workflow может содержать не более 300 edges");
  const edges = graph.edges.map((edge, index) => normalizeEdge(edge, index, nodes));
  if (new Set(edges.map((edge) => edge.id)).size !== edges.length) throw problem("Edge id должен быть уникальным");
  const order = graphTopology(nodes, edges);
  if (strict && nodes.size) {
    const roots = order.filter((id) => !edges.some((edge) => edge.target === id));
    if (roots.length !== 1) throw problem("Workflow должен иметь ровно один начальный node");
    const reachable = new Set([roots[0]]);
    for (const id of order) if (reachable.has(id)) for (const edge of edges.filter((item) => item.source === id)) reachable.add(edge.target);
    if (reachable.size !== nodes.size) throw problem("Workflow содержит недостижимые nodes");
    for (const node of nodes.values()) {
      const outgoing = edges.filter((edge) => edge.source === node.id);
      if (["branch", "filter"].includes(node.type) && !["true", "false"].every((handle) => outgoing.some((edge) => edge.sourceHandle === handle))) {
        throw problem(`Ветка ${node.id} должна иметь выходы true и false`);
      }
      if (node.type === "iterator" && !["item", "done"].every((handle) => outgoing.some((edge) => edge.sourceHandle === handle))) {
        throw problem(`Итератор ${node.id} должен иметь выходы item и done`);
      }
    }
  }
  const ancestors = ancestorMap(order, edges);
  validateReferences(nodes, ancestors);
  return { schemaVersion: 1, trigger, nodes: normalizedNodes, edges };
}

export function workflowVariables(graph, { objectFields = [] } = {}) {
  const normalized = normalizeWorkflowGraph(graph, { strict: false });
  const nodes = new Map(normalized.nodes.map((node) => [node.id, node]));
  const order = graphTopology(nodes, normalized.edges);
  const ancestors = ancestorMap(order, normalized.edges);
  const triggerVariables = [
    { path: "trigger.eventType", label: "Тип события", type: "text" },
    { path: "trigger.record.id", label: "ID записи", type: "text" },
    ...objectFields.map((field) => ({ path: `trigger.record.fields.${field.code}`, label: field.label, type: field.dataType })),
  ];
  return Object.fromEntries(normalized.nodes.map((node) => [node.id, [
    ...triggerVariables,
    ...[...ancestors.get(node.id)].map((id) => ({ path: `steps.${id}.output`, label: `${nodes.get(id).name}: результат`, type: "json" })),
    ...(node.type === "iterator" ? [{ path: "item", label: "Текущий элемент", type: "json" }] : []),
  ]]));
}

function stableJson(value) {
  if (Array.isArray(value)) return value.map(stableJson);
  if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stableJson(value[key])]));
  return value;
}

export function workflowDiff(previous, next) {
  const before = previous ? normalizeWorkflowGraph(previous, { strict: false }) : null;
  const after = normalizeWorkflowGraph(next, { strict: false });
  const beforeNodes = new Map((before?.nodes || []).map((node) => [node.id, node]));
  const afterNodes = new Map(after.nodes.map((node) => [node.id, node]));
  const added = after.nodes.filter((node) => !beforeNodes.has(node.id)).map((node) => ({ id: node.id, type: node.type, name: node.name }));
  const removed = (before?.nodes || []).filter((node) => !afterNodes.has(node.id)).map((node) => ({ id: node.id, type: node.type, name: node.name }));
  const changed = after.nodes.filter((node) => beforeNodes.has(node.id) && JSON.stringify(stableJson(node)) !== JSON.stringify(stableJson(beforeNodes.get(node.id)))).map((node) => ({ id: node.id, type: node.type, name: node.name }));
  return {
    triggerChanged: JSON.stringify(stableJson(before?.trigger || null)) !== JSON.stringify(stableJson(after.trigger)),
    added,
    removed,
    changed,
    edgesChanged: JSON.stringify(stableJson(before?.edges || [])) !== JSON.stringify(stableJson(after.edges)),
    summary: { added: added.length, removed: removed.length, changed: changed.length },
  };
}

export const WORKFLOW_TRIGGER_TYPES = TRIGGER_TYPES;
export const WORKFLOW_NODE_TYPES = NODE_TYPES;
export const WORKFLOW_SIDE_EFFECT_NODE_TYPES = SIDE_EFFECT_NODE_TYPES;
export const WORKFLOW_SAFE_RERUN_NODE_TYPES = SAFE_RERUN_NODE_TYPES;
export const WORKFLOW_NODE_LABELS = NODE_LABELS;
export const WORKFLOW_TRIGGER_LABELS = TRIGGER_LABELS;
