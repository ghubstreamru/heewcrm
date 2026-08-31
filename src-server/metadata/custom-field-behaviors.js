import {
  assertAcyclicFormulaGraph,
  evaluateExpression,
  expressionExplanation,
  isExpressionResultCompatible,
  validateExpression,
} from "./expressions.js";
import { BASIC_FIELD_DATA_TYPES, normalizeBasicFieldValue } from "./field-types.js";

const parse = (value, fallback = null) => {
  try { return value ? JSON.parse(value) : fallback; } catch { return fallback; }
};
const bool = (value) => value === 1 || value === true;

export async function initializeCustomFieldBehaviors(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS custom_field_behaviors (
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      field_definition_id TEXT NOT NULL,
      visibility_expression_json TEXT CHECK(visibility_expression_json IS NULL OR json_valid(visibility_expression_json)),
      required_expression_json TEXT CHECK(required_expression_json IS NULL OR json_valid(required_expression_json)),
      default_config_json TEXT NOT NULL DEFAULT '{"kind":"none"}' CHECK(json_valid(default_config_json)),
      option_filter_expression_json TEXT CHECK(option_filter_expression_json IS NULL OR json_valid(option_filter_expression_json)),
      formula_expression_json TEXT CHECK(formula_expression_json IS NULL OR json_valid(formula_expression_json)),
      rollup_config_json TEXT CHECK(rollup_config_json IS NULL OR json_valid(rollup_config_json)),
      is_indexed INTEGER NOT NULL DEFAULT 0 CHECK(is_indexed IN (0,1)),
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY(clinic_id, field_definition_id),
      FOREIGN KEY(clinic_id, field_definition_id) REFERENCES field_definitions(clinic_id, id) ON DELETE RESTRICT
    );
    CREATE INDEX IF NOT EXISTS idx_custom_values_text_lookup ON custom_object_record_values(clinic_id, field_definition_id, value_text, record_id);
    CREATE INDEX IF NOT EXISTS idx_custom_values_number_lookup ON custom_object_record_values(clinic_id, field_definition_id, value_number, record_id);
    CREATE INDEX IF NOT EXISTS idx_custom_values_boolean_lookup ON custom_object_record_values(clinic_id, field_definition_id, value_boolean, record_id);
    CREATE INDEX IF NOT EXISTS idx_custom_values_date_lookup ON custom_object_record_values(clinic_id, field_definition_id, value_date, record_id);
    CREATE INDEX IF NOT EXISTS idx_custom_values_datetime_lookup ON custom_object_record_values(clinic_id, field_definition_id, value_datetime, record_id);
  `);
}

function mapBehavior(row) {
  return {
    visibilityExpression: parse(row?.visibility_expression_json),
    requiredExpression: parse(row?.required_expression_json),
    defaultConfig: parse(row?.default_config_json, { kind: "none" }),
    optionFilterExpression: parse(row?.option_filter_expression_json),
    formulaExpression: parse(row?.formula_expression_json),
    rollupConfig: parse(row?.rollup_config_json),
    isIndexed: bool(row?.is_indexed),
  };
}

function requirePlainObject(value, name) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError(`${name} must be an object`);
  return value;
}

function fieldDependencies(expression, result = new Set()) {
  if (!expression || typeof expression !== "object") return result;
  if (expression.kind === "field" && expression.code) result.add(String(expression.code));
  for (const arg of Array.isArray(expression.args) ? expression.args : []) fieldDependencies(arg, result);
  return result;
}

function targetFieldDependencies(expression, result = new Set()) {
  if (!expression || typeof expression !== "object") return result;
  if (expression.kind === "targetField" && expression.code) result.add(String(expression.code));
  for (const arg of Array.isArray(expression.args) ? expression.args : []) targetFieldDependencies(arg, result);
  return result;
}

function normalizeDefault(config, field) {
  const value = config ?? { kind: "none" };
  requirePlainObject(value, "defaultConfig");
  if (!["none", "constant", "current_user", "current_branch", "relation_field"].includes(value.kind)) throw new TypeError("unsupported default kind");
  if (value.kind === "constant") {
    const constant = value.value ?? null;
    const normalized = BASIC_FIELD_DATA_TYPES.includes(field.data_type)
      ? normalizeBasicFieldValue(field.data_type, constant, parse(field.validation_json, {}))
      : constant === null ? null : String(constant).trim();
    return { kind: value.kind, value: normalized };
  }
  if (value.kind === "relation_field") {
    const relationCode = String(value.relationCode || "").trim();
    const fieldCode = String(value.fieldCode || "").trim();
    if (!relationCode || !fieldCode) throw new TypeError("relation_field default requires relationCode and fieldCode");
    return { kind: value.kind, relationCode, fieldCode };
  }
  if (value.kind === "current_user" && !["text", "actor"].includes(field.data_type)) throw new TypeError("current_user default requires text or actor field");
  if (value.kind === "current_branch" && !["number", "text"].includes(field.data_type)) throw new TypeError("current_branch default requires number or text field");
  return { kind: value.kind };
}

export function createCustomFieldBehaviorService(db) {
  async function definitions(clinicId, objectId) {
    return db.all("SELECT * FROM field_definitions WHERE clinic_id=? AND object_definition_id=? AND status='active' ORDER BY created_at, code", [clinicId, objectId]);
  }

  async function behaviors(clinicId, objectId) {
    const rows = await db.all(`SELECT b.* FROM custom_field_behaviors b JOIN field_definitions f ON f.clinic_id=b.clinic_id AND f.id=b.field_definition_id
      WHERE b.clinic_id=? AND f.object_definition_id=? AND f.status='active'`, [clinicId, objectId]);
    return new Map(rows.map((row) => [row.field_definition_id, mapBehavior(row)]));
  }

  async function validateRollup(clinicId, objectId, config) {
    if (!config) return null;
    requirePlainObject(config, "rollupConfig");
    const relationCode = String(config.relationCode || "").trim();
    const direction = config.direction === "incoming" ? "incoming" : "outgoing";
    const aggregate = String(config.aggregate || "count");
    if (!["count", "sum", "min", "max"].includes(aggregate)) throw new TypeError("unsupported rollup aggregate");
    const relation = await db.get(`SELECT r.*, source.code AS source_object_code, target.code AS target_object_code
      FROM relation_definitions r JOIN object_definitions source ON source.clinic_id=r.clinic_id AND source.id=r.source_object_definition_id
      JOIN object_definitions target ON target.clinic_id=r.clinic_id AND target.id=r.target_object_definition_id
      WHERE r.clinic_id=? AND r.status='active' AND (r.code=? OR r.code LIKE ?) AND ${direction === "incoming" ? "r.target_object_definition_id" : "r.source_object_definition_id"}=?`,
      [clinicId, relationCode, `%_${relationCode}`, objectId]);
    if (!relation) throw new TypeError("rollup relation was not found for this object");
    const targetObjectId = direction === "incoming" ? relation.source_object_definition_id : relation.target_object_definition_id;
    const targetFieldCode = aggregate === "count" ? null : String(config.targetFieldCode || "").trim();
    let targetDataType = null;
    if (aggregate !== "count") {
      const targetField = await db.get("SELECT data_type FROM field_definitions WHERE clinic_id=? AND object_definition_id=? AND code=? AND status='active'", [clinicId, targetObjectId, targetFieldCode]);
      if (!targetField || !["number", "money", "percent", "date", "datetime"].includes(targetField.data_type)) throw new TypeError("rollup target field must be numeric or date-like");
      if (aggregate === "sum" && !["number", "money", "percent"].includes(targetField.data_type)) throw new TypeError("sum rollup requires a numeric target field");
      targetDataType = targetField.data_type;
    }
    return { relationId: relation.id, relationCode, direction, aggregate, targetFieldCode, targetObjectId, targetDataType };
  }

  async function assertFormulaGraph(clinicId, objectId, override = null) {
    const fieldRows = await definitions(clinicId, objectId);
    const behaviorRows = await behaviors(clinicId, objectId);
    if (override) behaviorRows.set(override.fieldId, override.behavior);
    const formulas = {};
    for (const field of fieldRows.filter((item) => item.value_source === "formula")) {
      const expression = behaviorRows.get(field.id)?.formulaExpression;
      formulas[field.code] = expression ? validateExpression(expression, { fields: new Map(fieldRows.map((item) => [item.code, item.data_type])) }, { expectedType: field.data_type }).dependencies : [];
    }
    assertAcyclicFormulaGraph(formulas);
  }

  return Object.freeze({
    async list(clinicId, objectId) {
      const fieldRows = await definitions(clinicId, objectId);
      const byId = await behaviors(clinicId, objectId);
      return Object.fromEntries(fieldRows.map((field) => [field.code, byId.get(field.id) || mapBehavior(null)]));
    },

    async save(clinicId, objectId, fieldCode, input) {
      const fieldRows = await definitions(clinicId, objectId);
      const field = fieldRows.find((item) => item.code === fieldCode);
      if (!field || field.is_protected) throw new TypeError("field behavior can only be configured for active custom fields");
      const environment = { fields: new Map(fieldRows.map((item) => [item.code, item.data_type])) };
      const visibilityExpression = input.visibilityExpression || null;
      const requiredExpression = input.requiredExpression || null;
      const optionFilterExpression = input.optionFilterExpression || null;
      const formulaExpression = input.formulaExpression || null;
      if (visibilityExpression) validateExpression(visibilityExpression, environment, { expectedType: "boolean" });
      if (requiredExpression) validateExpression(requiredExpression, environment, { expectedType: "boolean" });
      if (optionFilterExpression) {
        if (!["select", "multi_select", "relation"].includes(field.data_type)) throw new TypeError("option filters require select or relation field");
        let targetFields = new Map();
        if (field.data_type === "relation") {
          const relation = await db.get(`SELECT r.target_object_definition_id AS targetObjectId FROM relation_definitions r
            WHERE r.clinic_id=? AND r.source_object_definition_id=? AND r.status='active' AND (r.code=? OR r.code LIKE ?)`, [clinicId, objectId, field.code, `%_${field.code}`]);
          if (relation) {
            const rows = await db.all("SELECT code, data_type FROM field_definitions WHERE clinic_id=? AND object_definition_id=? AND status='active'", [clinicId, relation.targetObjectId]);
            targetFields = new Map(rows.map((item) => [item.code, item.data_type]));
          }
        }
        validateExpression(optionFilterExpression, { ...environment, targetFields }, { expectedType: "boolean" });
      }
      if (field.value_source === "formula") {
        if (!formulaExpression) throw new TypeError("formula field requires an expression");
        validateExpression(formulaExpression, environment, { expectedType: field.data_type });
      } else if (formulaExpression) throw new TypeError("formula expression requires formula value source");
      const rollupConfig = field.value_source === "rollup" ? await validateRollup(clinicId, objectId, input.rollupConfig) : null;
      if (field.value_source === "rollup" && !rollupConfig) throw new TypeError("rollup field requires configuration");
      if (rollupConfig?.aggregate === "count" && field.data_type !== "number") throw new TypeError("count rollup must produce a number field");
      if (rollupConfig?.targetDataType && !(["number", "money", "percent"].includes(rollupConfig.targetDataType) && ["number", "money", "percent"].includes(field.data_type)) && rollupConfig.targetDataType !== field.data_type) throw new TypeError("rollup result type must match its target field");
      if (field.value_source !== "rollup" && input.rollupConfig) throw new TypeError("rollup config requires rollup value source");
      const defaultConfig = normalizeDefault(input.defaultConfig, field);
      if (defaultConfig.kind === "relation_field") {
        const relation = await db.get(`SELECT r.target_object_definition_id AS targetObjectId FROM relation_definitions r
          WHERE r.clinic_id=? AND r.source_object_definition_id=? AND r.status='active' AND (r.code=? OR r.code LIKE ?)`, [clinicId, objectId, defaultConfig.relationCode, `%_${defaultConfig.relationCode}`]);
        const targetField = relation ? await db.get("SELECT data_type FROM field_definitions WHERE clinic_id=? AND object_definition_id=? AND code=? AND status='active'", [clinicId, relation.targetObjectId, defaultConfig.fieldCode]) : null;
        if (!targetField || !isExpressionResultCompatible(targetField.data_type, field.data_type)) throw new TypeError("related-record default type is incompatible with the field");
      }
      if (["formula", "rollup"].includes(field.value_source) && defaultConfig.kind !== "none") throw new TypeError("computed fields cannot have defaults");
      const behavior = { visibilityExpression, requiredExpression, optionFilterExpression, formulaExpression, rollupConfig, defaultConfig, isIndexed: input.isIndexed === true || field.is_unique === 1 || Boolean(optionFilterExpression) || field.value_source === "rollup" };
      await assertFormulaGraph(clinicId, objectId, { fieldId: field.id, behavior });
      await db.run(`INSERT INTO custom_field_behaviors
        (clinic_id, field_definition_id, visibility_expression_json, required_expression_json, default_config_json, option_filter_expression_json, formula_expression_json, rollup_config_json, is_indexed, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(clinic_id, field_definition_id) DO UPDATE SET visibility_expression_json=excluded.visibility_expression_json,
          required_expression_json=excluded.required_expression_json, default_config_json=excluded.default_config_json,
          option_filter_expression_json=excluded.option_filter_expression_json, formula_expression_json=excluded.formula_expression_json,
          rollup_config_json=excluded.rollup_config_json, is_indexed=excluded.is_indexed, updated_at=CURRENT_TIMESTAMP`,
        [clinicId, field.id, visibilityExpression ? JSON.stringify(visibilityExpression) : null, requiredExpression ? JSON.stringify(requiredExpression) : null,
          JSON.stringify(defaultConfig), optionFilterExpression ? JSON.stringify(optionFilterExpression) : null, formulaExpression ? JSON.stringify(formulaExpression) : null,
          rollupConfig ? JSON.stringify(rollupConfig) : null, behavior.isIndexed ? 1 : 0]);
      const dependencyCodes = new Set();
      for (const expression of [visibilityExpression, requiredExpression, optionFilterExpression, formulaExpression]) {
        if (expression) for (const code of fieldDependencies(expression)) dependencyCodes.add(code);
      }
      for (const dependency of fieldRows.filter((item) => dependencyCodes.has(item.code))) {
        await db.run(`INSERT INTO custom_field_behaviors (clinic_id, field_definition_id, is_indexed)
          VALUES (?, ?, 1) ON CONFLICT(clinic_id, field_definition_id) DO UPDATE SET is_indexed=1, updated_at=CURRENT_TIMESTAMP`, [clinicId, dependency.id]);
      }
      if (field.data_type === "relation" && optionFilterExpression) {
        const relation = await db.get(`SELECT r.target_object_definition_id AS targetObjectId FROM relation_definitions r
          WHERE r.clinic_id=? AND r.source_object_definition_id=? AND r.status='active' AND (r.code=? OR r.code LIKE ?)`, [clinicId, objectId, field.code, `%_${field.code}`]);
        for (const code of targetFieldDependencies(optionFilterExpression)) {
          const targetField = relation ? await db.get("SELECT id FROM field_definitions WHERE clinic_id=? AND object_definition_id=? AND code=? AND status='active'", [clinicId, relation.targetObjectId, code]) : null;
          if (targetField) await db.run(`INSERT INTO custom_field_behaviors (clinic_id, field_definition_id, is_indexed)
            VALUES (?, ?, 1) ON CONFLICT(clinic_id, field_definition_id) DO UPDATE SET is_indexed=1, updated_at=CURRENT_TIMESTAMP`, [clinicId, targetField.id]);
        }
      }
      if (rollupConfig?.targetFieldCode) {
        const targetField = await db.get("SELECT id FROM field_definitions WHERE clinic_id=? AND object_definition_id=? AND code=? AND status='active'", [clinicId, rollupConfig.targetObjectId, rollupConfig.targetFieldCode]);
        if (targetField) await db.run(`INSERT INTO custom_field_behaviors (clinic_id, field_definition_id, is_indexed)
          VALUES (?, ?, 1) ON CONFLICT(clinic_id, field_definition_id) DO UPDATE SET is_indexed=1, updated_at=CURRENT_TIMESTAMP`, [clinicId, targetField.id]);
      }
      return behavior;
    },

    evaluateForm(fieldRows, behaviorByCode, values, context) {
      const states = {};
      const nextValues = { ...(values || {}) };
      for (const field of fieldRows) {
        const behavior = behaviorByCode[field.code] || mapBehavior(null);
        const expressionContext = { fields: nextValues, context };
        if ((nextValues[field.code] === undefined || nextValues[field.code] === null || nextValues[field.code] === "") && behavior.defaultConfig?.kind !== "none") {
          if (behavior.defaultConfig.kind === "constant") nextValues[field.code] = behavior.defaultConfig.value;
          if (behavior.defaultConfig.kind === "current_user") nextValues[field.code] = context.currentUserId ?? null;
          if (behavior.defaultConfig.kind === "current_branch") nextValues[field.code] = ["number", "money", "percent"].includes(field.data_type || field.dataType) && context.currentBranchId !== null && context.currentBranchId !== undefined ? String(context.currentBranchId) : context.currentBranchId ?? null;
        }
        states[field.code] = {
          visible: behavior.visibilityExpression ? Boolean(evaluateExpression(behavior.visibilityExpression, expressionContext)) : true,
          required: behavior.requiredExpression ? Boolean(evaluateExpression(behavior.requiredExpression, expressionContext)) : field.is_required === 1 || field.isRequired === true,
          defaultValue: nextValues[field.code] ?? null,
          computed: ["formula", "rollup"].includes(field.value_source || field.valueSource),
        };
      }
      return { values: nextValues, states };
    },

    async computeRecord(clinicId, objectId, recordId, fieldRows, behaviorByCode, baseValues, context, options = {}) {
      const values = { ...baseValues };
      const explanations = {};
      const formulaFields = fieldRows.filter((field) => (field.value_source || field.valueSource) === "formula");
      const pending = new Set(formulaFields.map((field) => field.code));
      for (let pass = 0; pass <= formulaFields.length && pending.size; pass += 1) {
        for (const field of formulaFields) {
          if (!pending.has(field.code)) continue;
          const behavior = behaviorByCode[field.code];
          const dependencies = validateExpression(behavior.formulaExpression, { fields: new Map(fieldRows.map((item) => [item.code, item.data_type || item.dataType])) }).dependencies;
          if (dependencies.some((code) => pending.has(code))) continue;
          values[field.code] = evaluateExpression(behavior.formulaExpression, { fields: values, context });
          explanations[field.code] = { kind: "formula", sources: expressionExplanation(behavior.formulaExpression) };
          pending.delete(field.code);
        }
      }
      for (const field of fieldRows.filter((item) => (item.value_source || item.valueSource) === "rollup")) {
        const config = behaviorByCode[field.code]?.rollupConfig;
        if (!config || !recordId) { values[field.code] = config?.aggregate === "count" ? 0 : null; continue; }
        if (options.canReadRelatedField && !(await options.canReadRelatedField(config))) {
          values[field.code] = null;
          explanations[field.code] = { kind: "rollup", restricted: true };
          continue;
        }
        const rows = await db.all(`SELECT rv.${config.direction === "incoming" ? "source_record_id" : "target_record_id"} AS related_id
          FROM relation_values rv WHERE rv.clinic_id=? AND rv.relation_definition_id=? AND rv.${config.direction === "incoming" ? "target_record_id" : "source_record_id"}=? AND rv.status='active'`,
          [clinicId, config.relationId, String(recordId)]);
        let sourceValues = [];
        if (config.aggregate !== "count" && rows.length) {
          const targetField = await db.get("SELECT id, data_type FROM field_definitions WHERE clinic_id=? AND object_definition_id=? AND code=? AND status='active'", [clinicId, config.targetObjectId, config.targetFieldCode]);
          if (targetField) {
            const ids = rows.map((row) => row.related_id);
            const valueRows = await db.all(`SELECT * FROM custom_object_record_values WHERE clinic_id=? AND field_definition_id=? AND record_id IN (${ids.map(() => "?").join(",")})`, [clinicId, targetField.id, ...ids]);
            sourceValues = valueRows.map((row) => row.value_number ?? row.value_date ?? row.value_datetime).filter((value) => value !== null && value !== undefined);
          }
        }
        if (config.aggregate === "count") values[field.code] = rows.length;
        else if (!sourceValues.length) values[field.code] = null;
        else if (config.aggregate === "sum") values[field.code] = String(sourceValues.reduce((sum, value) => sum + Number(value), 0));
        else values[field.code] = sourceValues.reduce((best, value) => config.aggregate === "min" ? (value < best ? value : best) : (value > best ? value : best));
        explanations[field.code] = { kind: "rollup", relationCode: config.relationCode, direction: config.direction, aggregate: config.aggregate, targetFieldCode: config.targetFieldCode, relatedRecordCount: rows.length };
      }
      return { values, explanations };
    },

    async dryRun(clinicId, objectId, fieldCode, input) {
      const fieldRows = await definitions(clinicId, objectId);
      const field = fieldRows.find((item) => item.code === fieldCode);
      if (!field) throw new TypeError(`Поле ${fieldCode} не найдено`);

      const environment = { fields: new Map(fieldRows.map((item) => [item.code, item.data_type])) };
      const formulaExpression = input.formulaExpression || null;
      if (!formulaExpression) {
        return { valid: true, sampleCount: 0, results: [], message: "Формула не задана" };
      }

      // 1. Строгая AST валидация
      let validation;
      try {
        validation = validateExpression(formulaExpression, environment, { expectedType: field.data_type });
      } catch (err) {
        return {
          valid: false,
          error: err.message,
          expectedType: field.data_type,
          sampleCount: 0,
          results: [],
        };
      }

      // 2. Получение до 5 реальных записей объекта для изолированного прогона
      const sampleRecords = await db.all(
        `SELECT id, created_at FROM custom_object_records WHERE clinic_id = ? AND object_definition_id = ? AND status = 'active' ORDER BY id DESC LIMIT 5`,
        [clinicId, objectId]
      );

      const results = [];
      for (const rec of sampleRecords) {
        const valRows = await db.all(
          `SELECT f.code, v.value_text, v.value_number, v.value_boolean, v.value_date, v.value_datetime
           FROM custom_object_record_values v
           JOIN field_definitions f ON f.id = v.field_definition_id AND f.clinic_id = v.clinic_id
           WHERE v.clinic_id = ? AND v.record_id = ?`,
          [clinicId, rec.id]
        );
        const recordFields = {};
        for (const row of valRows) {
          recordFields[row.code] = row.value_number ?? row.value_text ?? row.value_boolean ?? row.value_date ?? row.value_datetime ?? null;
        }

        try {
          const evalResult = evaluateExpression(formulaExpression, {
            fields: recordFields,
            context: { currentBranchId: 1, currentUserId: '1', today: new Date().toISOString().slice(0, 10), now: new Date().toISOString() },
          });
          results.push({
            recordId: rec.id,
            inputSample: recordFields,
            outputResult: evalResult,
            success: true,
          });
        } catch (err) {
          results.push({
            recordId: rec.id,
            inputSample: recordFields,
            error: err.message,
            success: false,
          });
        }
      }

      const hasFailures = results.some((r) => !r.success);
      return {
        valid: !hasFailures,
        expectedType: field.data_type,
        sampleCount: results.length,
        dependencies: Array.from(validation.dependencies || []),
        results,
      };
    },
  });
}
