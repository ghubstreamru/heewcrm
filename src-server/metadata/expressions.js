const MAX_DEPTH = 12;
const MAX_NODES = 64;

const NUMERIC_TYPES = new Set(["number", "money", "percent"]);
const TEXT_TYPES = new Set(["text", "long_text", "select", "phone", "email", "url", "date", "datetime"]);
const ORDERED_TYPES = new Set(["number", "money", "percent", "date", "datetime", "text", "select"]);
const CONTEXT_TYPES = Object.freeze({
  currentUserId: "text",
  currentBranchId: "number",
  today: "date",
  now: "datetime",
});
const OPTION_TYPES = Object.freeze({ code: "text", label: "text" });
const OPERATORS = new Set([
  "and", "or", "not", "eq", "ne", "gt", "gte", "lt", "lte",
  "add", "subtract", "multiply", "divide", "concat", "contains", "in", "is_empty",
]);
const FUNCTIONS = new Set(["lower", "upper", "length", "abs", "round", "coalesce"]);

function plainObject(value, name) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(`${name} must be an object`);
  }
  return value;
}

function literalType(value) {
  if (value === null) return "null";
  if (typeof value === "boolean") return "boolean";
  if (typeof value === "number") return "number";
  if (typeof value === "string") return "text";
  if (Array.isArray(value)) return "array";
  throw new TypeError("expression literal must be scalar or array");
}

function compatible(left, right) {
  if (left === "unknown" || right === "unknown" || left === "null" || right === "null") return true;
  if (left === right) return true;
  return (NUMERIC_TYPES.has(left) && NUMERIC_TYPES.has(right)) || (TEXT_TYPES.has(left) && TEXT_TYPES.has(right));
}

export function isExpressionResultCompatible(actual, expected) {
  if (!expected || expected === "unknown") return true;
  if (actual === expected) return true;
  if (NUMERIC_TYPES.has(actual) && NUMERIC_TYPES.has(expected)) return true;
  if (["text", "select", "phone", "email", "url", "long_text"].includes(expected) && actual === "text") return true;
  return actual === "null";
}

export function validateExpression(expression, environment = {}, options = {}) {
  const fields = environment.fields instanceof Map ? environment.fields : new Map(Object.entries(environment.fields || {}));
  const targetFields = environment.targetFields instanceof Map ? environment.targetFields : new Map(Object.entries(environment.targetFields || {}));
  let nodes = 0;
  const dependencies = new Set();

  function visit(raw, depth) {
    if (depth > MAX_DEPTH || ++nodes > MAX_NODES) throw new TypeError("expression is too complex");
    const node = plainObject(raw, "expression node");
    if (node.kind === "literal") return literalType(node.value);
    if (node.kind === "field") {
      const code = String(node.code || "").trim();
      if (!fields.has(code)) throw new TypeError(`unknown field in expression: ${code}`);
      dependencies.add(code);
      return fields.get(code);
    }
    if (node.kind === "targetField") {
      const code = String(node.code || "").trim();
      if (!targetFields.has(code)) throw new TypeError(`unknown target field in expression: ${code}`);
      return targetFields.get(code);
    }
    if (node.kind === "context") {
      if (!CONTEXT_TYPES[node.key]) throw new TypeError(`unsupported context value: ${node.key}`);
      return CONTEXT_TYPES[node.key];
    }
    if (node.kind === "option") {
      if (!OPTION_TYPES[node.key]) throw new TypeError(`unsupported option value: ${node.key}`);
      return OPTION_TYPES[node.key];
    }
    if (node.kind === "op") {
      if (!OPERATORS.has(node.operator)) throw new TypeError(`unsupported expression operator: ${node.operator}`);
      const args = Array.isArray(node.args) ? node.args : [];
      const expectedCount = ["not", "is_empty"].includes(node.operator) ? 1 : 2;
      if (args.length !== expectedCount) throw new TypeError(`${node.operator} expects ${expectedCount} arguments`);
      const types = args.map((arg) => visit(arg, depth + 1));
      if (["and", "or", "not"].includes(node.operator) && types.some((type) => type !== "boolean")) throw new TypeError(`${node.operator} expects boolean arguments`);
      if (["eq", "ne"].includes(node.operator) && !compatible(types[0], types[1])) throw new TypeError(`${node.operator} arguments are incompatible`);
      if (["gt", "gte", "lt", "lte"].includes(node.operator) && (!ORDERED_TYPES.has(types[0]) || !compatible(types[0], types[1]))) throw new TypeError(`${node.operator} expects comparable arguments`);
      if (["add", "subtract", "multiply", "divide"].includes(node.operator) && types.some((type) => !NUMERIC_TYPES.has(type))) throw new TypeError(`${node.operator} expects numeric arguments`);
      if (node.operator === "concat" && types.some((type) => !["text", "select", "null"].includes(type))) throw new TypeError("concat expects text arguments");
      if (node.operator === "contains" && !["text", "array", "multi_select"].includes(types[0])) throw new TypeError("contains expects text or list as first argument");
      if (node.operator === "in" && types[1] !== "array") throw new TypeError("in expects an array as second argument");
      if (["and", "or", "not", "eq", "ne", "gt", "gte", "lt", "lte", "contains", "in", "is_empty"].includes(node.operator)) return "boolean";
      if (node.operator === "concat") return "text";
      return types[0];
    }
    if (node.kind === "call") {
      if (!FUNCTIONS.has(node.function)) throw new TypeError(`unsupported expression function: ${node.function}`);
      const args = Array.isArray(node.args) ? node.args : [];
      if (!args.length || args.length > 8) throw new TypeError(`${node.function} expects 1-8 arguments`);
      const types = args.map((arg) => visit(arg, depth + 1));
      if (["lower", "upper"].includes(node.function) && types[0] !== "text") throw new TypeError(`${node.function} expects text`);
      if (["abs", "round"].includes(node.function) && !NUMERIC_TYPES.has(types[0])) throw new TypeError(`${node.function} expects a number`);
      if (node.function === "coalesce" && types.some((type) => !compatible(types[0], type))) throw new TypeError("coalesce arguments are incompatible");
      if (["lower", "upper"].includes(node.function)) return "text";
      if (node.function === "length") return "number";
      return types.find((type) => type !== "null") || "null";
    }
    throw new TypeError(`unsupported expression node: ${node.kind}`);
  }

  const type = visit(expression, 1);
  if (options.expectedType && !isExpressionResultCompatible(type, options.expectedType)) {
    throw new TypeError(`expression returns ${type}, expected ${options.expectedType}`);
  }
  return Object.freeze({ type, dependencies: Object.freeze([...dependencies]), nodes });
}

function decimal(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function evaluateExpression(expression, context = {}) {
  try {
    function read(node) {
      if (!node || typeof node !== "object") return null;
      if (node.kind === "literal") return node.value;
      if (node.kind === "field") return context.fields?.[node.code] ?? null;
      if (node.kind === "targetField") return context.targetFields?.[node.code] ?? null;
      if (node.kind === "context") return context.context?.[node.key] ?? null;
      if (node.kind === "option") return context.option?.[node.key] ?? null;
      if (node.kind === "op") {
        const args = (Array.isArray(node.args) ? node.args : []).map(read);
        switch (node.operator) {
          case "and": return Boolean(args[0]) && Boolean(args[1]);
          case "or": return Boolean(args[0]) || Boolean(args[1]);
          case "not": return !args[0];
          case "eq": return args[0] === args[1];
          case "ne": return args[0] !== args[1];
          case "gt": return args[0] > args[1];
          case "gte": return args[0] >= args[1];
          case "lt": return args[0] < args[1];
          case "lte": return args[0] <= args[1];
          case "add": return decimal(args[0]) === null || decimal(args[1]) === null ? null : decimal(args[0]) + decimal(args[1]);
          case "subtract": return decimal(args[0]) === null || decimal(args[1]) === null ? null : decimal(args[0]) - decimal(args[1]);
          case "multiply": return decimal(args[0]) === null || decimal(args[1]) === null ? null : decimal(args[0]) * decimal(args[1]);
          case "divide": return decimal(args[0]) === null || decimal(args[1]) === null || decimal(args[1]) === 0 ? null : decimal(args[0]) / decimal(args[1]);
          case "concat": return `${args[0] ?? ""}${args[1] ?? ""}`;
          case "contains": return Array.isArray(args[0]) ? args[0].includes(args[1]) : String(args[0] ?? "").includes(String(args[1] ?? ""));
          case "in": return Array.isArray(args[1]) && args[1].includes(args[0]);
          case "is_empty": return args[0] === null || args[0] === "" || (Array.isArray(args[0]) && args[0].length === 0);
        }
      }
      if (node.kind === "call") {
        const args = (Array.isArray(node.args) ? node.args : []).map(read);
        switch (node.function) {
          case "lower": return String(args[0] ?? "").toLocaleLowerCase("ru");
          case "upper": return String(args[0] ?? "").toLocaleUpperCase("ru");
          case "length": return Array.isArray(args[0]) ? args[0].length : [...String(args[0] ?? "")].length;
          case "abs": return Math.abs(decimal(args[0]));
          case "round": return Math.round(decimal(args[0]));
          case "coalesce": return args.find((value) => value !== null && value !== "") ?? null;
        }
      }
      return null;
    }
    return read(expression);
  } catch {
    return null;
  }
}

export function assertAcyclicFormulaGraph(formulas) {
  const graph = new Map(Object.entries(formulas || {}));
  const visiting = new Set();
  const visited = new Set();
  function visit(code) {
    if (visiting.has(code)) throw new TypeError(`formula dependency cycle detected at ${code}`);
    if (visited.has(code)) return;
    visiting.add(code);
    for (const dependency of graph.get(code) || []) if (graph.has(dependency)) visit(dependency);
    visiting.delete(code);
    visited.add(code);
  }
  for (const code of graph.keys()) visit(code);
}

export function expressionExplanation(expression) {
  const sources = { fields: new Set(), targetFields: new Set(), context: new Set(), options: new Set() };
  function visit(node) {
    if (!node || typeof node !== "object") return;
    if (node.kind === "field") sources.fields.add(node.code);
    if (node.kind === "targetField") sources.targetFields.add(node.code);
    if (node.kind === "context") sources.context.add(node.key);
    if (node.kind === "option") sources.options.add(node.key);
    for (const arg of node.args || []) visit(arg);
  }
  visit(expression);
  return Object.fromEntries(Object.entries(sources).map(([key, value]) => [key, [...value]]));
}
