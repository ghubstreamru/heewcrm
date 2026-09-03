import { normalizeWorkflowGraph } from "./workflow-graph.js";

const RECIPE_ACTIONS = Object.freeze({
  create_task: { label: "Создать задачу", capability: "task.create", permission: "tasks.create", nodeType: "create_task", status: "available" },
  notification: { label: "Внутреннее уведомление", capability: "notification.internal", permission: "workflow.manage", nodeType: "notification", status: "available" },
  message_draft: { label: "Подготовить черновик сообщения", capability: "message.draft", permission: "workflow.manage", nodeType: "message_draft", status: "available" },
  create_record: { label: "Создать запись", capability: "record.create", permission: null, nodeType: "create_record", status: "available" },
  update_record: { label: "Обновить запись", capability: "record.update", permission: null, nodeType: "update_record", status: "available" },
});

const EXTENSION_CAPABILITIES = Object.freeze([
  { code: "appointment.completed", label: "Приём завершён", status: "unavailable", reason: "Будет подключено через D1.9" },
  { code: "follow_up_plan", label: "План повторного визита", status: "unavailable", reason: "Будет подключено через D1.9" },
  { code: "message.external.send", label: "Отправить внешнее сообщение", status: "unavailable", reason: "Требуются согласия и delivery log из D1.6" },
]);

const TEMPLATES = Object.freeze([
  {
    code: "vip_client_created",
    name: "VIP-клиент клиники: персональное сопровождение",
    description: "При регистрации клиента с особым статусом поставить задачу управляющему и сформировать персональное приветствие.",
    recipe: { schemaVersion: 1, trigger: { type: "record_created", objectCode: "client" }, conditions: [{ field: "vip", operator: "eq", value: true }], timing: { mode: "immediate", seconds: 0 }, actions: [{ type: "create_task", title: "Связаться с VIP-клиентом", priority: "high" }, { type: "message_draft", channel: "sms", recipient: "{{trigger.record.fields.phone}}", body: "Здравствуйте! Рады приветствовать вас в ветеринарном центре Heew." }] },
  },
  {
    code: "record_changed_task",
    name: "Первичный приём: проверка документов и чипа",
    description: "При регистрации нового питомца поставить задачу администратору проверить ветпаспорт, микрочип и завести медкарту.",
    recipe: { schemaVersion: 1, trigger: { type: "field_changed", objectCode: "client", fieldCodes: ["phone"] }, conditions: [], timing: { mode: "immediate", seconds: 0 }, actions: [{ type: "create_task", title: "Первичный приём: проверить ветпаспорт и чип", priority: "normal" }] },
  },
  {
    code: "delayed_internal_reminder",
    name: "Контрольный звонок после приёма (24ч)",
    description: "Через 24 часа после сложного визита поставить задачу ассистенту узнать самочувствие пациента после процедуры.",
    recipe: { schemaVersion: 1, trigger: { type: "manual", scope: "single", objectCode: "client" }, conditions: [], timing: { mode: "delay", seconds: 86400 }, actions: [{ type: "notification", title: "Контрольный звонок", body: "Узнайте самочувствие пациента через сутки после визита" }] },
  },
  {
    code: "message_draft",
    name: "Напоминание о плановой ревакцинации",
    description: "Подготовить черновик сервисного напоминания владельцу о сроках плановой ревакцинации питомца.",
    recipe: { schemaVersion: 1, trigger: { type: "manual", scope: "single", objectCode: "client" }, conditions: [], timing: { mode: "immediate", seconds: 0 }, actions: [{ type: "message_draft", channel: "sms", recipient: "{{trigger.record.fields.phone}}", body: "Здравствуйте! Напоминаем о плановой ревакцинации вашего питомца в клинике Heew." }] },
  },
]);

function problem(message, status = 400) { return Object.assign(new Error(message), { status }); }
function object(value, name) { if (!value || typeof value !== "object" || Array.isArray(value)) throw problem(`${name} должен быть объектом`); return value; }
function code(value, name) { const result = String(value || "").trim().toLowerCase(); if (!/^[a-z][a-z0-9_]{0,62}$/.test(result)) throw problem(`${name} должен быть metadata code`); return result; }
function shortText(value, name, max = 1000, optional = false) { const result = String(value ?? "").trim(); if ((!optional && !result) || result.length > max) throw problem(`${name}: допустимо ${optional ? `до ${max}` : `1–${max}`} символов`); return result; }

export function normalizeWorkflowRecipe(value) {
  const recipe = object(value, "Recipe");
  if (Number(recipe.schemaVersion || 1) !== 1) throw problem("Неподдерживаемая версия recipe");
  const rawTrigger = object(recipe.trigger, "Событие");
  const triggerType = String(rawTrigger.type || "");
  if (!["record_created", "record_updated", "record_deactivated", "field_changed", "manual", "schedule"].includes(triggerType)) throw problem("Это событие недоступно в обычном конструкторе");
  const trigger = { type: triggerType };
  if (triggerType.startsWith("record_") || triggerType === "field_changed") trigger.objectCode = code(rawTrigger.objectCode, "Объект события");
  if (triggerType === "field_changed") {
    if (!Array.isArray(rawTrigger.fieldCodes) || !rawTrigger.fieldCodes.length) throw problem("Выберите изменяемые поля");
    trigger.fieldCodes = [...new Set(rawTrigger.fieldCodes.map((item) => code(item, "Поле события")))].slice(0, 50);
  }
  if (triggerType === "manual") { trigger.scope = ["global", "single", "bulk"].includes(rawTrigger.scope) ? rawTrigger.scope : "single"; if (trigger.scope !== "global") trigger.objectCode = code(rawTrigger.objectCode, "Объект ручного запуска"); }
  if (triggerType === "schedule") { trigger.timezone = shortText(rawTrigger.timezone || "Europe/Moscow", "Часовой пояс", 80); trigger.cadence = ["hourly", "daily", "weekly"].includes(rawTrigger.cadence) ? rawTrigger.cadence : "daily"; trigger.hour = Math.min(23, Math.max(0, Number(rawTrigger.hour) || 0)); trigger.minute = Math.min(59, Math.max(0, Number(rawTrigger.minute) || 0)); trigger.weekday = Math.min(6, Math.max(0, Number(rawTrigger.weekday) || 1)); }
  const conditions = (Array.isArray(recipe.conditions) ? recipe.conditions : []).slice(0, 10).map((item) => { const condition = object(item, "Условие"); const operator = String(condition.operator || "eq"); if (!["eq", "neq", "contains", "gt", "gte", "lt", "lte", "exists"].includes(operator)) throw problem("Недопустимый оператор условия"); return { field: code(condition.field, "Поле условия"), operator, value: condition.value ?? "" }; });
  const rawTiming = recipe.timing && typeof recipe.timing === "object" ? recipe.timing : {};
  const timing = { mode: rawTiming.mode === "delay" ? "delay" : "immediate", seconds: Math.min(604800, Math.max(0, Number(rawTiming.seconds) || 0)) };
  const actions = (Array.isArray(recipe.actions) ? recipe.actions : []).slice(0, 20).map((item) => {
    const action = object(item, "Действие"); const type = String(action.type || ""); const descriptor = RECIPE_ACTIONS[type];
    if (!descriptor) throw problem("Действие недоступно в обычном конструкторе");
    if (type === "create_task") return { type, title: shortText(action.title, "Название задачи", 200), description: shortText(action.description, "Описание задачи", 4000, true), priority: ["low", "normal", "high", "urgent"].includes(action.priority) ? action.priority : "normal", assigneeMembershipId: action.assigneeMembershipId ? Number(action.assigneeMembershipId) : null };
    if (type === "notification") return { type, title: shortText(action.title || "Workflow", "Заголовок", 200), body: shortText(action.body, "Текст уведомления", 4000), recipientMembershipId: action.recipientMembershipId ? Number(action.recipientMembershipId) : null };
    if (type === "message_draft") return { type, channel: ["sms", "email", "messenger"].includes(action.channel) ? action.channel : "sms", recipient: shortText(action.recipient, "Получатель", 300), body: shortText(action.body, "Текст черновика", 8000) };
    return { type, objectCode: code(action.objectCode, "Объект действия"), recordId: action.recordId ?? null, values: object(action.values || {}, "Поля записи") };
  });
  if (!actions.length) throw problem("Добавьте хотя бы одно действие");
  return { schemaVersion: 1, trigger, conditions, timing, actions };
}

function permissionFor(action) {
  if (action.type === "create_record" || action.type === "update_record") return action.objectCode === "client" ? "clients.manage" : action.objectCode === "pet" ? "pets.manage" : "objects.manage";
  return RECIPE_ACTIONS[action.type].permission;
}

export function compileWorkflowRecipe(value, { permissions = [] } = {}) {
  const recipe = normalizeWorkflowRecipe(value);
  for (const action of recipe.actions) { const required = permissionFor(action); if (required && !permissions.includes(required)) throw problem(`Для действия «${RECIPE_ACTIONS[action.type].label}» требуется право ${required}`, 403); }
  const triggerConfig = { ...recipe.trigger }; delete triggerConfig.type;
  const nodes = []; const edges = []; let previous = null;
  const append = (type, name, config, sourceHandle = "success") => { const id = `step_${nodes.length + 1}`; nodes.push({ id, type, name, position: { x: nodes.length * 260, y: 80 }, config }); if (previous) edges.push({ id: `edge_${edges.length + 1}`, source: previous, target: id, sourceHandle }); previous = id; return id; };
  if (recipe.conditions.length) {
    const condition = recipe.conditions[0];
    append("filter", "Если условие выполнено", { condition: { left: `{{trigger.record.fields.${condition.field}}}`, operator: condition.operator, right: condition.value } });
  }
  if (recipe.timing.mode === "delay" && recipe.timing.seconds > 0) append("delay", "Подождать", { seconds: recipe.timing.seconds }, recipe.conditions.length ? "true" : "success");
  for (const action of recipe.actions) { const descriptor = RECIPE_ACTIONS[action.type]; const config = { ...action }; delete config.type; append(descriptor.nodeType, descriptor.label, config, nodes.length === 1 && recipe.conditions.length ? "true" : "success"); }
  if (recipe.conditions.length) {
    const filter = nodes[0]; const endId = `step_${nodes.length + 1}`;
    nodes.push({ id: endId, type: "end", name: "Условие не выполнено", position: { x: 260, y: 240 }, config: {} });
    edges.push({ id: `edge_${edges.length + 1}`, source: filter.id, target: endId, sourceHandle: "false" });
  }
  const graph = normalizeWorkflowGraph({ schemaVersion: 1, trigger: { type: recipe.trigger.type, config: triggerConfig }, nodes, edges }, { strict: true });
  return { recipe, graph, equivalent: true };
}

export function workflowRecipeCatalog(permissions = []) {
  const actions = Object.entries(RECIPE_ACTIONS).map(([type, item]) => ({ type, ...item, available: !item.permission || permissions.includes(item.permission) })).filter((item) => item.available);
  return { schemaVersion: 1, actions, extensions: EXTENSION_CAPABILITIES, templates: TEMPLATES, contract: { adapterVersion: 1, recipeVersion: 1, statuses: ["available", "unavailable", "deactivated"], futureCapabilities: EXTENSION_CAPABILITIES.map((item) => item.code) } };
}

export const WORKFLOW_RECIPE_TEMPLATES = TEMPLATES;
