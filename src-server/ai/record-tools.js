const FIND_DEFAULT_LIMIT = 10;
const FIND_MAX_LIMIT = 100;
const GROUP_DEFAULT_LIMIT = 50;
const SEARCH_DEFAULT_LIMIT = 10;

const OBJECTS = [
  {
    names: ["client", "clients"],
    code: "client",
    permission: "clients.view",
    label: "Клиент",
    from: "clients c",
    tenant: "c.clinic_id=?",
    args: (actor) => [actor.clinicId],
    id: "c.id",
    order: "c.id DESC",
    labelSql: "c.full_name",
    search: ["c.full_name", "c.city"],
    sensitiveSearch: ["c.phone", "c.email"],
    fields: {
      id: { sql: "c.id", type: "number" },
      fullName: { sql: "c.full_name", type: "text", group: true },
      phone: { sql: "c.phone", type: "text", sensitive: true },
      email: { sql: "c.email", type: "text", sensitive: true },
      status: { sql: "c.status", type: "text", group: true },
      city: { sql: "c.city", type: "text", group: true },
      address: { sql: "c.address", type: "text" },
      note: { sql: "c.note", type: "text" },
    },
  },
  {
    names: ["pet", "pets"],
    code: "pet",
    permission: "pets.view",
    label: "Питомец",
    from: "pets p JOIN clients c ON c.id=p.client_id AND c.clinic_id=p.clinic_id",
    tenant: "p.clinic_id=?",
    args: (actor) => [actor.clinicId],
    id: "p.id",
    order: "p.id DESC",
    labelSql: "p.alias",
    search: ["p.alias", "c.full_name", "p.breed"],
    fields: {
      id: { sql: "p.id", type: "number" },
      alias: { sql: "p.alias", type: "text" },
      species: { sql: "p.type", type: "text", group: true },
      breed: { sql: "p.breed", type: "text", group: true },
      sex: { sql: "p.sex", type: "text", group: true },
      status: { sql: "p.status", type: "text", group: true },
      clientId: { sql: "p.client_id", type: "number" },
      owner: { sql: "c.full_name", type: "text" },
    },
  },
  {
    names: ["appointment", "appointments"],
    code: "appointment",
    permission: "appointments.view",
    label: "Приём",
    from: "clinic_appointments a",
    tenant: "a.subdomain=?",
    args: (_actor, clinic) => [clinic.subdomain],
    id: "a.id",
    order: "datetime(a.appointment_at) DESC",
    labelSql: "a.pet_name",
    search: ["a.client_name", "a.pet_name", "a.doctor_name", "a.reason"],
    fields: {
      id: { sql: "a.id", type: "number" },
      appointmentAt: { sql: "a.appointment_at", type: "date", group: true },
      status: { sql: "a.status", type: "text", group: true },
      clientName: { sql: "a.client_name", type: "text" },
      petName: { sql: "a.pet_name", type: "text" },
      doctorName: { sql: "a.doctor_name", type: "text", group: true },
      reason: { sql: "a.reason", type: "text" },
      clientId: { sql: "a.canonical_client_id", type: "number" },
      petId: { sql: "a.pet_id", type: "number" },
    },
  },
  {
    names: ["invoice", "invoices"],
    code: "invoice",
    permission: "billing.invoices.view",
    label: "Счёт",
    from: "clinic_invoices i LEFT JOIN clients c ON c.id=i.canonical_client_id LEFT JOIN pets p ON p.id=i.pet_id",
    tenant: "i.subdomain=?",
    args: (_actor, clinic) => [clinic.subdomain],
    id: "i.id",
    order: "datetime(i.invoice_date) DESC",
    labelSql: "printf('Счёт %s', i.id)",
    search: ["c.full_name", "p.alias"],
    fields: {
      id: { sql: "i.id", type: "number" },
      invoiceDate: { sql: "i.invoice_date", type: "date", group: true },
      dueDate: { sql: "i.due_date", type: "date" },
      status: { sql: "i.status", type: "text", group: true },
      amount: { sql: "i.amount", type: "number", aggregate: true },
      paidAmount: { sql: "i.paid_amount", type: "number", aggregate: true },
      clientId: { sql: "i.canonical_client_id", type: "number" },
      petId: { sql: "i.pet_id", type: "number" },
      clientName: { sql: "c.full_name", type: "text" },
      petName: { sql: "p.alias", type: "text" },
    },
  },
  {
    names: ["payment", "payments"],
    code: "payment",
    permission: "billing.payments.view",
    label: "Платёж",
    from: "clinic_payments pay",
    tenant: "pay.subdomain=?",
    args: (_actor, clinic) => [clinic.subdomain],
    id: "pay.id",
    order: "datetime(pay.payment_date) DESC",
    labelSql: "printf('Платёж %s', pay.id)",
    search: ["pay.method"],
    fields: {
      id: { sql: "pay.id", type: "number" },
      invoiceId: { sql: "pay.invoice_id", type: "number", group: true },
      paymentDate: { sql: "pay.payment_date", type: "date", group: true },
      amount: { sql: "pay.amount", type: "number", aggregate: true },
      method: { sql: "pay.method", type: "text", group: true },
    },
  },
  {
    names: ["task", "tasks"],
    code: "task",
    permission: "tasks.view",
    label: "Задача",
    from: "clinic_tasks t LEFT JOIN pets p ON p.id=t.pet_id AND p.clinic_id=t.clinic_id LEFT JOIN clients c ON c.id=t.client_id AND c.clinic_id=t.clinic_id",
    tenant: "t.clinic_id=?",
    args: (actor) => [actor.clinicId],
    id: "t.id",
    order: "datetime(COALESCE(t.due_at, t.created_at)) DESC",
    labelSql: "t.title",
    search: ["t.title", "t.description", "p.alias", "c.full_name"],
    fields: {
      id: { sql: "t.id", type: "number" },
      title: { sql: "t.title", type: "text" },
      description: { sql: "t.description", type: "text" },
      status: { sql: "t.status", type: "text", group: true },
      priority: { sql: "t.priority", type: "text", group: true },
      dueAt: { sql: "t.due_at", type: "date", group: true },
      clientId: { sql: "t.client_id", type: "number" },
      petId: { sql: "t.pet_id", type: "number" },
      clientName: { sql: "c.full_name", type: "text" },
      petName: { sql: "p.alias", type: "text" },
    },
  },
  {
    names: ["vaccination", "vaccinations"],
    code: "vaccination",
    permission: "vaccinations.view",
    label: "Вакцинация",
    from: "vaccination_records v JOIN pets p ON p.id=v.pet_id AND p.clinic_id=v.clinic_id JOIN clients c ON c.id=v.client_id AND c.clinic_id=v.clinic_id JOIN vaccine_catalog vc ON vc.id=v.vaccine_id AND vc.clinic_id=v.clinic_id",
    tenant: "v.clinic_id=?",
    args: (actor) => [actor.clinicId],
    id: "v.id",
    order: "datetime(v.administered_at) DESC",
    labelSql: "vc.name",
    search: ["vc.name", "p.alias", "c.full_name"],
    fields: {
      id: { sql: "v.id", type: "number" },
      vaccine: { sql: "vc.name", type: "text", group: true },
      petId: { sql: "v.pet_id", type: "number" },
      petName: { sql: "p.alias", type: "text" },
      owner: { sql: "c.full_name", type: "text" },
      administeredAt: { sql: "v.administered_at", type: "date", group: true },
      nextDueAt: { sql: "v.next_due_at", type: "date" },
    },
  },
  {
    names: ["inventory", "stock", "stockItem", "stockItems"],
    code: "inventory",
    permission: "inventory.view",
    label: "Склад",
    from: "clinic_stock_items s",
    tenant: "s.subdomain=?",
    args: (_actor, clinic) => [clinic.subdomain],
    id: "s.id",
    order: "s.title",
    labelSql: "s.title",
    search: ["s.title"],
    fields: {
      id: { sql: "s.id", type: "number" },
      title: { sql: "s.title", type: "text" },
      quantity: { sql: "s.quantity", type: "number", aggregate: true, group: true },
      minQuantity: { sql: "s.min_quantity", type: "number" },
      unit: { sql: "s.unit", type: "text", group: true },
    },
  },
  {
    names: ["medicalRecord", "medicalRecords", "medical_record", "medical_records"],
    code: "medicalRecord",
    permission: "medical_records.view",
    label: "Медкарта",
    from: "medical_records m JOIN pets p ON p.id=m.pet_id AND p.clinic_id=m.clinic_id JOIN clients c ON c.id=m.client_id AND c.clinic_id=m.clinic_id",
    tenant: "m.clinic_id=?",
    args: (actor) => [actor.clinicId],
    id: "m.id",
    order: "datetime(COALESCE(m.updated_at, m.created_at)) DESC",
    labelSql: "p.alias",
    search: ["p.alias", "c.full_name", "m.complaint", "m.diagnosis"],
    fields: {
      id: { sql: "m.id", type: "number" },
      petId: { sql: "m.pet_id", type: "number" },
      clientId: { sql: "m.client_id", type: "number" },
      petName: { sql: "p.alias", type: "text" },
      owner: { sql: "c.full_name", type: "text" },
      complaint: { sql: "m.complaint", type: "text" },
      findings: { sql: "m.description", type: "text" },
      diagnosis: { sql: "m.diagnosis", type: "text" },
      recommendation: { sql: "m.recommendation", type: "text" },
      status: { sql: "m.status", type: "text", group: true },
      updatedAt: { sql: "COALESCE(m.updated_at, m.created_at)", type: "date", group: true },
    },
  },
  {
    names: ["laboratory", "laboratories", "lab", "labs"],
    code: "laboratory",
    permission: "laboratory.view",
    label: "Анализ",
    from: "laboratory_results r JOIN laboratory_reports rep ON rep.id=r.report_id AND rep.clinic_id=r.clinic_id AND rep.status!='superseded' JOIN laboratory_order_tests t ON t.id=rep.order_test_id AND t.clinic_id=rep.clinic_id JOIN laboratory_orders o ON o.id=t.order_id AND o.clinic_id=t.clinic_id JOIN pets p ON p.id=o.pet_id AND p.clinic_id=o.clinic_id",
    tenant: "r.clinic_id=?",
    args: (actor) => [actor.clinicId],
    id: "r.id",
    order: "datetime(rep.created_at) DESC",
    labelSql: "r.analyte_name_snapshot",
    search: ["p.alias", "t.test_name_snapshot", "r.analyte_name_snapshot"],
    fields: {
      id: { sql: "r.id", type: "number" },
      petId: { sql: "o.pet_id", type: "number" },
      petName: { sql: "p.alias", type: "text" },
      testName: { sql: "t.test_name_snapshot", type: "text", group: true },
      analyte: { sql: "r.analyte_name_snapshot", type: "text", group: true },
      numericValue: { sql: "r.numeric_value", type: "number", aggregate: true },
      textValue: { sql: "r.text_value", type: "text" },
      unit: { sql: "r.unit_snapshot", type: "text" },
      flag: { sql: "r.flag", type: "text", group: true },
      referenceLow: { sql: "r.reference_low", type: "number" },
      referenceHigh: { sql: "r.reference_high", type: "number" },
      reportedAt: { sql: "rep.created_at", type: "date", group: true },
    },
  },
];

function visibleObjects(actor) {
  return OBJECTS.filter((object) => actor.permissions.includes(object.permission));
}

function findObject(actor, objectName) {
  const name = String(objectName || "").trim();
  return visibleObjects(actor).find((object) => object.names.includes(name)) || null;
}

function fail(message) {
  return JSON.stringify({ success: false, message });
}

function readableFields(actor, object) {
  const canSeeContacts = actor.permissions.includes("sensitive_fields.view");
  return Object.entries(object.fields).filter(([, field]) => canSeeContacts || !field.sensitive);
}

const CYRILLIC_UPPER = "АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ";
const CYRILLIC_LOWER = "абвгдеёжзийклмнопрстуфхцчшщъыьэюя";
function foldSql(expression) {
  let folded = `lower(${expression})`;
  for (let index = 0; index < CYRILLIC_UPPER.length; index += 1) {
    folded = `replace(${folded}, '${CYRILLIC_UPPER[index]}', '${CYRILLIC_LOWER[index]}')`;
  }
  return folded;
}
function foldText(value) {
  return String(value ?? "").toLocaleLowerCase("ru-RU");
}

function compileLeaf(field, operator, operand, params) {
  if (field.custom) return compileCustomLeaf(field, operator, operand, params);
  const column = field.type === "date" ? `datetime(${field.sql})` : field.sql;
  if (operator === "is") {
    if (operand === "NULL") return `${field.sql} IS NULL`;
    if (operand === "NOT_NULL") return `${field.sql} IS NOT NULL`;
    return null;
  }
  if (operator === "in") {
    const values = Array.isArray(operand) ? operand.slice(0, 50) : [];
    if (!values.length) return "0";
    params.push(...values);
    return `${column} IN (${values.map(() => "?").join(",")})`;
  }
  const value = field.type === "number" ? Number(operand) : String(operand ?? "").slice(0, 200);
  if (field.type === "number" && !Number.isFinite(value)) return null;
  const compare = { eq: "=", neq: "!=", gt: ">", gte: ">=", lt: "<", lte: "<=" }[operator];
  if (compare) {
    params.push(field.type === "date" ? value : value);
    return `${column} ${compare} ?`;
  }
  if (operator === "like" || operator === "ilike") {
    params.push(foldText(value));
    return `${foldSql(field.sql)} LIKE ?`;
  }
  if (operator === "startsWith") {
    params.push(`${foldText(value)}%`);
    return `${foldSql(field.sql)} LIKE ?`;
  }
  if (operator === "endsWith") {
    params.push(`%${foldText(value)}`);
    return `${foldSql(field.sql)} LIKE ?`;
  }
  return null;
}

function compileCustomLeaf(field, operator, operand, params) {
  const column = field.valueColumn;
  const typed = field.type === "number" ? `${column}::double precision` : column;
  if (operator === "is") {
    const presence = operand === "NULL"
      ? `NOT EXISTS (SELECT 1 FROM custom_object_record_values cv WHERE cv.clinic_id=r.clinic_id AND cv.record_id=r.id AND cv.field_definition_id=?)`
      : operand === "NOT_NULL"
        ? `EXISTS (SELECT 1 FROM custom_object_record_values cv WHERE cv.clinic_id=r.clinic_id AND cv.record_id=r.id AND cv.field_definition_id=?)`
        : null;
    if (!presence) return null;
    params.push(field.fieldId);
    return presence;
  }
  if (operator === "in") {
    const values = Array.isArray(operand) ? operand.slice(0, 50) : [];
    if (!values.length) return "0";
    params.push(field.fieldId, ...values);
    return `EXISTS (SELECT 1 FROM custom_object_record_values cv WHERE cv.clinic_id=r.clinic_id AND cv.record_id=r.id AND cv.field_definition_id=? AND ${typed} IN (${values.map(() => "?").join(",")}))`;
  }
  const value = field.type === "number" ? Number(operand) : String(operand ?? "").slice(0, 200);
  if (field.type === "number" && !Number.isFinite(value)) return null;
  const compare = { eq: "=", neq: "!=", gt: ">", gte: ">=", lt: "<", lte: "<=" }[operator];
  if (compare) {
    params.push(field.fieldId, value);
    return `EXISTS (SELECT 1 FROM custom_object_record_values cv WHERE cv.clinic_id=r.clinic_id AND cv.record_id=r.id AND cv.field_definition_id=? AND ${typed} ${compare} ?)`;
  }
  if (operator === "like" || operator === "ilike" || operator === "startsWith" || operator === "endsWith") {
    const pattern = operator === "startsWith" ? `${foldText(value)}%` : operator === "endsWith" ? `%${foldText(value)}` : `%${foldText(value)}%`;
    params.push(field.fieldId, pattern);
    return `EXISTS (SELECT 1 FROM custom_object_record_values cv WHERE cv.clinic_id=r.clinic_id AND cv.record_id=r.id AND cv.field_definition_id=? AND ${foldSql(`COALESCE(cv.${column},'')`)} LIKE ?)`;
  }
  return null;
}

function compileFilter(filter, actor, object, params, depth = 0) {
  if (!filter || typeof filter !== "object" || Array.isArray(filter)) return { sql: "1=1" };
  if (depth > 4) return { error: "Фильтр слишком глубокий." };
  if (Array.isArray(filter.and)) {
    const parts = [];
    for (const item of filter.and.slice(0, 20)) {
      const compiled = compileFilter(item, actor, object, params, depth + 1);
      if (compiled.error) return compiled;
      parts.push(compiled.sql);
    }
    return { sql: parts.length ? `(${parts.join(" AND ")})` : "1=1" };
  }
  if (Array.isArray(filter.or)) {
    const parts = [];
    for (const item of filter.or.slice(0, 20)) {
      const compiled = compileFilter(item, actor, object, params, depth + 1);
      if (compiled.error) return compiled;
      parts.push(compiled.sql);
    }
    return { sql: parts.length ? `(${parts.join(" OR ")})` : "1=1" };
  }
  if (filter.not && typeof filter.not === "object") {
    const compiled = compileFilter(filter.not, actor, object, params, depth + 1);
    if (compiled.error) return compiled;
    return { sql: `(NOT (${compiled.sql}))` };
  }
  const parts = [];
  for (const [name, value] of Object.entries(filter)) {
    if (["and", "or", "not"].includes(name)) continue;
    const field = object.fields[name];
    if (!field) return { error: `Поля ${name} нет у ${object.names[0]}. Доступные: ${readableFields(actor, object).map(([key]) => key).join(", ")}.` };
    if (field.sensitive && !actor.permissions.includes("sensitive_fields.view")) return { error: `Поле ${name} скрыто ролью.` };
    if (!value || typeof value !== "object" || Array.isArray(value)) return { error: `Фильтр ${name} должен быть объектом оператора.` };
    const [operator, operand] = Object.entries(value)[0] || [];
    const leaf = compileLeaf(field, operator, operand, params);
    if (!leaf) return { error: `Оператор ${operator || "пустой"} не поддерживается для ${name}.` };
    parts.push(leaf);
  }
  return { sql: parts.length ? parts.join(" AND ") : "1=1" };
}

function limitOf(value, fallback, max) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1) return fallback;
  return Math.min(max, number);
}

function selectedFields(actor, object, select) {
  const readable = readableFields(actor, object);
  const requested = Array.isArray(select) ? select.map((item) => String(item)) : ["*"];
  if (!requested.length || requested.includes("*")) return readable;
  const picked = readable.filter(([name]) => requested.includes(name));
  if (!picked.some(([name]) => name === "id")) {
    const id = readable.find(([name]) => name === "id");
    if (id) picked.unshift(id);
  }
  return picked.length ? picked : readable;
}

function valueExpr(field) {
  if (!field?.custom) return field.sql;
  if (!["value_text", "value_number", "value_boolean", "value_date", "value_datetime"].includes(field.valueColumn)) return "NULL";
  if (!/^[0-9a-f-]{36}$/i.test(String(field.fieldId || ""))) return "NULL";
  const column = field.type === "number" ? `${field.valueColumn}::double precision` : field.valueColumn;
  return `(SELECT cv.${column} FROM custom_object_record_values cv WHERE cv.clinic_id=r.clinic_id AND cv.record_id=r.id AND cv.field_definition_id='${field.fieldId}' LIMIT 1)`;
}

function orderSql(object, orderBy) {
  if (!Array.isArray(orderBy) || !orderBy.length) return object.order;
  const parts = [];
  for (const item of orderBy.slice(0, 3)) {
    if (!item || typeof item !== "object") continue;
    const [name, direction] = Object.entries(item)[0] || [];
    const field = object.fields[name];
    if (!field) continue;
    const descending = String(direction || "").toLowerCase().startsWith("desc");
    parts.push(`${valueExpr(field)} ${descending ? "DESC" : "ASC"}`);
  }
  return parts.length ? parts.join(", ") : object.order;
}

function bucketSql(field, spec) {
  const granularity = spec && typeof spec === "object" ? spec.granularity : null;
  const source = valueExpr(field);
  if (field.type === "date" && granularity === "DAY") return `strftime('%Y-%m-%d', ${source})`;
  if (field.type === "date" && granularity === "WEEK") return `strftime('%Y-W%W', ${source})`;
  if (field.type === "date" && granularity === "MONTH") return `strftime('%Y-%m', ${source})`;
  if (field.type === "date" && granularity === "YEAR") return `strftime('%Y', ${source})`;
  return source;
}

const CUSTOM_VALUE_COLUMN = {
  number: "value_number",
  money: "value_number",
  percent: "value_number",
  boolean: "value_boolean",
  date: "value_date",
  datetime: "value_datetime",
};

function customFieldType(dataType) {
  if (["number", "money", "percent", "boolean"].includes(dataType)) return "number";
  if (dataType === "date" || dataType === "datetime") return "date";
  return "text";
}

export function createRecordTools(db) {
  async function canViewCustom(actor, objectId) {
    if (actor.role === "clinic_owner") return true;
    const role = await db.get("SELECT mra.role_id AS roleId FROM membership_role_assignments mra JOIN clinic_roles cr ON cr.id=mra.role_id AND cr.clinic_id=? AND cr.status='active' WHERE mra.membership_id=? ORDER BY cr.is_system DESC, cr.id LIMIT 1", [actor.clinicId, actor.membershipId]);
    if (!role?.roleId) return false;
    const grant = await db.get("SELECT can_view FROM custom_object_role_permissions WHERE clinic_id=? AND object_definition_id=? AND role_id=?", [actor.clinicId, objectId, role.roleId]);
    if (grant) return Number(grant.can_view) === 1;
    const defaults = await db.get("SELECT can_view FROM role_object_defaults WHERE clinic_id=? AND role_id=?", [actor.clinicId, role.roleId]);
    return Number(defaults?.can_view) === 1;
  }

  async function customObjects(actor) {
    const rows = await db.all("SELECT id, code, singular_label FROM object_definitions WHERE clinic_id=? AND definition_type='custom' AND status='active' ORDER BY singular_label", [actor.clinicId]);
    const objects = [];
    for (const row of rows) {
      if (!(await canViewCustom(actor, row.id))) continue;
      const definitions = await db.all("SELECT id, code, data_type, is_sensitive FROM field_definitions WHERE clinic_id=? AND object_definition_id=? AND status='active' ORDER BY code", [actor.clinicId, row.id]);
      const fieldGrants = new Map();
      let inheritFieldView = true;
      if (actor.role !== "clinic_owner") {
        const role = await db.get("SELECT mra.role_id AS roleId FROM membership_role_assignments mra JOIN clinic_roles cr ON cr.id=mra.role_id AND cr.clinic_id=? AND cr.status='active' WHERE mra.membership_id=? ORDER BY cr.is_system DESC, cr.id LIMIT 1", [actor.clinicId, actor.membershipId]);
        const grants = role?.roleId ? await db.all("SELECT field_definition_id, can_view FROM custom_field_role_permissions WHERE clinic_id=? AND role_id=?", [actor.clinicId, role.roleId]) : [];
        for (const grant of grants) fieldGrants.set(grant.field_definition_id, Number(grant.can_view) === 1);
        const explicit = role?.roleId ? await db.get("SELECT 1 AS found FROM custom_object_role_permissions WHERE clinic_id=? AND object_definition_id=? AND role_id=?", [actor.clinicId, row.id, role.roleId]) : null;
        inheritFieldView = !explicit;
      }
      const fields = {
        id: { sql: "r.id", type: "text" },
        status: { sql: "r.status", type: "text", group: true },
        createdAt: { sql: "r.created_at", type: "date", group: true },
        updatedAt: { sql: "r.updated_at", type: "date", group: true },
      };
      const search = [];
      for (const definition of definitions) {
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(definition.code)) continue;
        if (actor.role !== "clinic_owner" && !(fieldGrants.has(definition.id) ? fieldGrants.get(definition.id) : inheritFieldView)) continue;
        const type = customFieldType(definition.data_type);
        fields[definition.code] = {
          custom: true,
          fieldId: definition.id,
          valueColumn: CUSTOM_VALUE_COLUMN[definition.data_type] || "value_text",
          type,
          sensitive: Number(definition.is_sensitive) === 1,
          group: type !== "number",
          aggregate: type === "number" && definition.data_type !== "boolean",
        };
        if (type === "text") search.push(definition);
      }
      objects.push({
        names: [row.code],
        code: row.code,
        label: row.singular_label || row.code,
        custom: true,
        objectId: row.id,
        from: "custom_object_records r",
        tenant: "r.clinic_id=? AND r.object_definition_id=? AND r.status='active'",
        args: (current) => [current.clinicId, row.id],
        id: "r.id",
        order: "datetime(r.updated_at) DESC",
        labelSql: "r.id",
        search,
        fields,
      });
    }
    return objects;
  }

  async function resolveObject(actor, objectName) {
    const system = findObject(actor, objectName);
    if (system) return system;
    const name = String(objectName || "").trim();
    const objects = await customObjects(actor);
    return objects.find((object) => object.names.includes(name)) || null;
  }

  async function workspaceSchema(actor) {
    const custom = await customObjects(actor);
    const objects = [...visibleObjects(actor), ...custom];
    if (!objects.length) return "Этой роли не доступен ни один объект CRM.";
    return objects.map((object) => {
      const fields = Object.entries(object.fields)
        .filter(([, field]) => !field.sensitive || actor.permissions.includes("sensitive_fields.view"))
        .map(([name, field]) => `${name} ${field.type}${field.aggregate ? " aggregate" : ""}`)
        .join(", ");
      return `- ${object.names[0]} (${object.label}): ${fields}`;
    }).join("\n");
  }

  async function findRecords(actor, clinic, payload) {
    const object = await resolveObject(actor, payload.objectName);
    if (!object) return { content: fail(`Объект «${payload.objectName || ""}» этой роли недоступен. Вызови get_workspace_schema.`), sources: [] };
    const params = object.args(actor, clinic);
    const compiled = compileFilter(payload.filter, actor, object, params);
    if (compiled.error) return { content: fail(compiled.error), sources: [] };
    const fields = selectedFields(actor, object, payload.select);
    const limit = limitOf(payload.limit, FIND_DEFAULT_LIMIT, FIND_MAX_LIMIT);
    const offset = Math.max(0, Math.min(10000, Number(payload.offset) || 0));
    params.push(limit, offset);
    let rows;
    try {
      rows = await db.all(`SELECT ${fields.map(([name, field]) => `${valueExpr(field)} AS ${name}`).join(", ")} FROM ${object.from} WHERE ${object.tenant} AND (${compiled.sql}) ORDER BY ${orderSql(object, payload.orderBy)} LIMIT ? OFFSET ?`, params);
    } catch {
      return { content: fail(`Чтение ${object.names[0]} не выполнилось.`), sources: [] };
    }
    const sources = rows.map((row) => ({ object: object.code, recordId: row.id, fields: fields.map(([name]) => name) }));
    return { content: JSON.stringify({ success: true, objectName: object.names[0], records: rows, count: rows.length }), sources };
  }

  async function groupRecords(actor, clinic, payload) {
    const object = await resolveObject(actor, payload.objectName);
    if (!object) return { content: fail(`Объект «${payload.objectName || ""}» этой роли недоступен. Вызови get_workspace_schema.`), sources: [] };
    const groupBy = Array.isArray(payload.groupBy) ? payload.groupBy.slice(0, 3) : [];
    if (!groupBy.length) return { content: fail("groupBy обязателен: одно поле или дата с granularity DAY, WEEK, MONTH, YEAR."), sources: [] };
    const buckets = [];
    for (const item of groupBy) {
      if (!item || typeof item !== "object") return { content: fail("Элемент groupBy должен быть объектом поля."), sources: [] };
      const [name, spec] = Object.entries(item)[0] || [];
      const field = object.fields[name];
      if (!field?.group) return { content: fail(`Поле ${name || "пустое"} нельзя использовать в groupBy у ${object.names[0]}.`), sources: [] };
      buckets.push({ name, sql: bucketSql(field, spec) });
    }
    const operation = String(payload.aggregateOperation || "COUNT").toUpperCase();
    if (!["COUNT", "SUM", "AVG", "MIN", "MAX"].includes(operation)) return { content: fail("aggregateOperation: COUNT, SUM, AVG, MIN или MAX."), sources: [] };
    let aggregateSql = "COUNT(*)";
    if (operation !== "COUNT") {
      const field = object.fields[String(payload.aggregateFieldName || "")];
      if (!field?.aggregate) return { content: fail("Для этой операции нужно числовое aggregateFieldName."), sources: [] };
      aggregateSql = `${operation}(${valueExpr(field)})`;
    }
    const params = object.args(actor, clinic);
    const compiled = compileFilter(payload.filter, actor, object, params);
    if (compiled.error) return { content: fail(compiled.error), sources: [] };
    const limit = limitOf(payload.limit, GROUP_DEFAULT_LIMIT, FIND_MAX_LIMIT);
    const direction = String(payload.orderBy || "DESC").toUpperCase() === "ASC" ? "ASC" : "DESC";
    params.push(limit);
    let rows;
    try {
      rows = await db.all(`SELECT ${buckets.map((bucket, index) => `${bucket.sql} AS bucket${index}`).join(", ")}, ${aggregateSql} AS value FROM ${object.from} WHERE ${object.tenant} AND (${compiled.sql}) GROUP BY ${buckets.map((bucket) => bucket.sql).join(", ")} ORDER BY value ${direction} LIMIT ?`, params);
    } catch {
      return { content: fail(`Агрегат ${object.names[0]} не выполнился.`), sources: [] };
    }
    const groups = rows.map((row) => ({
      ...Object.fromEntries(buckets.map((bucket, index) => [bucket.name, row[`bucket${index}`]])),
      [operation.toLowerCase()]: row.value,
    }));
    return { content: JSON.stringify({ success: true, objectName: object.names[0], aggregateOperation: operation, groups }), sources: [] };
  }

  async function searchRecords(actor, clinic, payload) {
    const query = String(payload.query || "").trim().slice(0, 200);
    if (!query) return { content: fail("query пустой."), sources: [] };
    const requested = Array.isArray(payload.objectNames) ? payload.objectNames.map((item) => String(item)) : [];
    const objects = [...visibleObjects(actor), ...await customObjects(actor)].filter((object) => !requested.length || object.names.some((name) => requested.includes(name)));
    const limit = limitOf(payload.limit, SEARCH_DEFAULT_LIMIT, FIND_MAX_LIMIT);
    const offset = Math.max(0, Math.min(10000, Number(payload.after) || 0));
    const canSeeContacts = actor.permissions.includes("sensitive_fields.view");
    const records = [];
    for (const object of objects) {
      const columns = object.custom ? [] : [...object.search, ...(canSeeContacts ? object.sensitiveSearch || [] : [])];
      if (!object.custom && !columns.length) continue;
      const params = [...object.args(actor, clinic)];
      let where = "0";
      if (object.custom) {
        const searchable = object.search.filter((field) => canSeeContacts || !Number(field.is_sensitive));
        if (!searchable.length) continue;
        params.push(...searchable.map((field) => field.id), ...searchable.map(() => `%${foldText(query)}%`));
        where = searchable.map(() => `EXISTS (SELECT 1 FROM custom_object_record_values cv WHERE cv.clinic_id=r.clinic_id AND cv.record_id=r.id AND cv.field_definition_id=? AND ${foldSql("COALESCE(cv.value_text,'')")} LIKE ?)`).join(" OR ");
      } else {
        params.push(...columns.map(() => `%${foldText(query)}%`));
        where = columns.map((column) => `${foldSql(`COALESCE(${column},'')`)} LIKE ?`).join(" OR ");
      }
      params.push(limit);
      let rows = [];
      try {
        rows = await db.all(`SELECT ${object.id} AS id, ${object.labelSql} AS label FROM ${object.from} WHERE ${object.tenant} AND (${where}) ORDER BY ${object.order} LIMIT ?`, params);
      } catch {
        rows = [];
      }
      for (const row of rows) records.push({ objectName: object.names[0], id: row.id, label: row.label || String(row.id) });
    }
    const page = records.slice(offset, offset + limit);
    const sources = page.map((row) => ({ object: row.objectName, recordId: row.id, fields: ["id", "label"] }));
    return {
      content: JSON.stringify({ success: true, records: page, hasNextPage: offset + limit < records.length, endCursor: String(offset + page.length) }),
      sources,
    };
  }

  async function execute(name, payload, actor, clinic) {
    if (name === "get_workspace_schema") return { content: JSON.stringify({ success: true, schema: await workspaceSchema(actor) }), sources: [] };
    if (name === "find_records") return findRecords(actor, clinic, payload || {});
    if (name === "group_records") return groupRecords(actor, clinic, payload || {});
    if (name === "search_records") return searchRecords(actor, clinic, payload || {});
    return { content: fail("Неизвестный инструмент."), sources: [] };
  }

  return { schemaCard: workspaceSchema, execute };
}

const filterDescription = "Условия по имени поля: { поле: { eq | neq | in | gt | gte | lt | lte | like | ilike | startsWith | endsWith | is: \"NULL\" | \"NOT_NULL\" } }. Даты сравниваются как YYYY-MM-DD или ISO. Несколько условий: { and: [...] }, { or: [...] }, { not: {...} }.";

export const RECORD_TOOL_DEFINITIONS = [
  { type: "function", function: { name: "get_workspace_schema", description: "Объекты, которые эта роль может читать, с именами полей и типами. Схема также уже есть в системной инструкции.", parameters: { type: "object", properties: {} } } },
  { type: "function", function: { name: "search_records", description: "Найти запись по имени, телефону или другому тексту сразу по всем доступным объектам, как строка поиска. Дальше бери id и вызывай find_records.", parameters: { type: "object", properties: { query: { type: "string" }, objectNames: { type: "array", items: { type: "string" } }, limit: { type: "integer" }, after: { type: "string" } }, required: ["query"] } } },
  { type: "function", function: { name: "find_records", description: "Прочитать записи одного объекта. objectName в единственном или множественном числе. filter, orderBy, limit (по умолчанию 10, максимум 100) и offset задаёт модель. select — имена полей или [\"*\"].", parameters: { type: "object", properties: { objectName: { type: "string" }, select: { type: "array", items: { type: "string" } }, filter: { type: "object", description: filterDescription }, orderBy: { type: "array", items: { type: "object" } }, limit: { type: "integer" }, offset: { type: "integer" } }, required: ["objectName"] } } },
  { type: "function", function: { name: "group_records", description: "Группировка и агрегат COUNT, SUM, AVG, MIN, MAX. Для периода фильтруй поле даты. Для даты в groupBy передай { granularity: DAY | WEEK | MONTH | YEAR }.", parameters: { type: "object", properties: { objectName: { type: "string" }, groupBy: { type: "array", items: { type: "object" } }, aggregateOperation: { type: "string" }, aggregateFieldName: { type: "string" }, filter: { type: "object", description: filterDescription }, limit: { type: "integer" }, orderBy: { type: "string", enum: ["ASC", "DESC"] } }, required: ["objectName", "groupBy"] } } },
];
