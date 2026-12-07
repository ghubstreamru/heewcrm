const COMPAT_FUNCTIONS = `
CREATE OR REPLACE FUNCTION datetime(value text)
RETURNS text LANGUAGE plpgsql IMMUTABLE AS $fn$
DECLARE
  ts timestamp;
BEGIN
  IF value IS NULL OR btrim(value) = '' THEN
    RETURN NULL;
  END IF;
  IF lower(value) = 'now' THEN
    ts := now() AT TIME ZONE 'UTC';
  ELSE
    BEGIN
      ts := value::timestamp;
    EXCEPTION WHEN others THEN
      RETURN value;
    END;
  END IF;
  RETURN to_char(ts, 'YYYY-MM-DD HH24:MI:SS');
END
$fn$;

CREATE OR REPLACE FUNCTION datetime(value text, modifier text)
RETURNS text LANGUAGE plpgsql IMMUTABLE AS $fn$
DECLARE
  base timestamp;
  amount integer;
  unit text;
BEGIN
  IF value IS NULL THEN
    RETURN NULL;
  END IF;
  IF lower(value) = 'now' THEN
    base := now() AT TIME ZONE 'UTC';
  ELSE
    BEGIN
      base := value::timestamp;
    EXCEPTION WHEN others THEN
      RETURN value;
    END;
  END IF;
  IF modifier ILIKE 'start of month' THEN
    base := date_trunc('month', base);
  ELSIF modifier ILIKE 'start of day' OR modifier ILIKE 'start of year' THEN
    base := date_trunc(CASE WHEN modifier ILIKE '%year%' THEN 'year' ELSE 'day' END, base);
  ELSIF modifier ~ '^[+-][0-9]+' THEN
    amount := substring(modifier from '^[+-]?[0-9]+')::integer;
    unit := lower(regexp_replace(modifier, '^[+-]?[0-9]+[[:space:]]*', ''));
    IF unit LIKE 'day%' THEN base := base + make_interval(days => amount);
    ELSIF unit LIKE 'hour%' THEN base := base + make_interval(hours => amount);
    ELSIF unit LIKE 'minute%' THEN base := base + make_interval(mins => amount);
    ELSIF unit LIKE 'second%' THEN base := base + make_interval(secs => amount);
    ELSIF unit LIKE 'month%' THEN base := base + make_interval(months => amount);
    ELSIF unit LIKE 'year%' THEN base := base + make_interval(years => amount);
    END IF;
  END IF;
  RETURN to_char(base, 'YYYY-MM-DD HH24:MI:SS');
END
$fn$;

CREATE OR REPLACE FUNCTION datetime(value text, modifier1 text, modifier2 text)
RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
  SELECT datetime(datetime(value, modifier1), modifier2);
$fn$;

CREATE OR REPLACE FUNCTION datetime(value date)
RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
  SELECT datetime(to_char(value, 'YYYY-MM-DD'));
$fn$;

CREATE OR REPLACE FUNCTION datetime(value date, modifier text)
RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
  SELECT datetime(to_char(value, 'YYYY-MM-DD'), modifier);
$fn$;

CREATE OR REPLACE FUNCTION heew_date(value text)
RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
  SELECT CASE WHEN datetime(value) IS NULL THEN NULL ELSE left(datetime(value), 10) END;
$fn$;

CREATE OR REPLACE FUNCTION heew_date(value text, modifier text)
RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
  SELECT CASE WHEN datetime(value, modifier) IS NULL THEN NULL ELSE left(datetime(value, modifier), 10) END;
$fn$;

CREATE OR REPLACE FUNCTION heew_date(value text, modifier1 text, modifier2 text)
RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
  SELECT CASE WHEN datetime(value, modifier1, modifier2) IS NULL THEN NULL ELSE left(datetime(value, modifier1, modifier2), 10) END;
$fn$;

CREATE OR REPLACE FUNCTION heew_date(value date)
RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
  SELECT to_char(value, 'YYYY-MM-DD');
$fn$;

CREATE OR REPLACE FUNCTION heew_date(value date, modifier text)
RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
  SELECT heew_date(to_char(value, 'YYYY-MM-DD'), modifier);
$fn$;

CREATE OR REPLACE FUNCTION strftime(fmt text, value text)
RETURNS text LANGUAGE plpgsql IMMUTABLE AS $fn$
DECLARE
  ts timestamp;
BEGIN
  BEGIN
    ts := CASE WHEN lower(value) = 'now' THEN now() AT TIME ZONE 'UTC' ELSE value::timestamp END;
  EXCEPTION WHEN others THEN
    RETURN NULL;
  END;
  IF fmt = '%s' THEN RETURN floor(EXTRACT(EPOCH FROM ts))::bigint::text; END IF;
  IF fmt = '%Y-%m-%d' THEN RETURN to_char(ts, 'YYYY-MM-DD'); END IF;
  IF fmt = '%Y-%m' THEN RETURN to_char(ts, 'YYYY-MM'); END IF;
  IF fmt = '%Y' THEN RETURN to_char(ts, 'YYYY'); END IF;
  IF fmt IN ('%Y-W%W', '%Y-W%V') THEN RETURN to_char(ts, 'IYYY') || '-W' || to_char(ts, 'IW'); END IF;
  RETURN to_char(ts, 'YYYY-MM-DD HH24:MI:SS');
END
$fn$;

CREATE OR REPLACE FUNCTION strftime(fmt text, value date)
RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
  SELECT strftime(fmt, to_char(value, 'YYYY-MM-DD'));
$fn$;

CREATE OR REPLACE FUNCTION json_valid(data text)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE AS $fn$
BEGIN
  IF data IS NULL THEN RETURN false; END IF;
  PERFORM data::jsonb;
  RETURN true;
EXCEPTION WHEN others THEN
  RETURN false;
END
$fn$;

CREATE OR REPLACE FUNCTION json_type(data text)
RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
  SELECT CASE WHEN data IS NULL OR NOT json_valid(data) THEN NULL ELSE jsonb_typeof(data::jsonb) END;
$fn$;

CREATE OR REPLACE FUNCTION json_type(data text, path text)
RETURNS text LANGUAGE plpgsql IMMUTABLE AS $fn$
DECLARE
  target jsonb;
  key text;
BEGIN
  IF data IS NULL OR path IS NULL OR NOT json_valid(data) THEN RETURN NULL; END IF;
  key := regexp_replace(path, '^\\$\\.?', '');
  IF key = '' THEN RETURN jsonb_typeof(data::jsonb); END IF;
  target := data::jsonb #> string_to_array(key, '.');
  IF target IS NULL THEN RETURN NULL; END IF;
  RETURN jsonb_typeof(target);
EXCEPTION WHEN others THEN
  RETURN NULL;
END
$fn$;

CREATE OR REPLACE FUNCTION json_array_length(data text, path text DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql IMMUTABLE AS $fn$
DECLARE
  target jsonb;
  key text;
BEGIN
  IF data IS NULL OR NOT json_valid(data) THEN RETURN NULL; END IF;
  key := regexp_replace(COALESCE(path, '$'), '^\\$\\.?', '');
  target := CASE WHEN key = '' THEN data::jsonb ELSE data::jsonb #> string_to_array(key, '.') END;
  IF target IS NULL OR jsonb_typeof(target) <> 'array' THEN RETURN NULL; END IF;
  RETURN jsonb_array_length(target);
EXCEPTION WHEN others THEN
  RETURN NULL;
END
$fn$;

CREATE OR REPLACE FUNCTION "json"(data text)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE AS $fn$
BEGIN
  IF data IS NULL OR NOT json_valid(data) THEN RETURN NULL; END IF;
  RETURN data::jsonb;
EXCEPTION WHEN others THEN
  RETURN NULL;
END
$fn$;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE OR REPLACE FUNCTION randomblob(len integer)
RETURNS bytea LANGUAGE sql VOLATILE AS $fn$
  SELECT gen_random_bytes(GREATEST(len, 0));
$fn$;

CREATE OR REPLACE FUNCTION hex(data bytea)
RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
  SELECT encode(data, 'hex');
$fn$;

CREATE OR REPLACE FUNCTION substr(value text, start bigint)
RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
  SELECT substr(value, start::integer);
$fn$;

CREATE OR REPLACE FUNCTION substr(value text, start bigint, length integer)
RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
  SELECT substr(value, start::integer, length);
$fn$;

CREATE OR REPLACE FUNCTION instr(value text, search text)
RETURNS integer LANGUAGE sql IMMUTABLE AS $fn$
  SELECT CASE WHEN value IS NULL OR search IS NULL THEN NULL ELSE strpos(value, search) END;
$fn$;

CREATE OR REPLACE FUNCTION julianday(value text)
RETURNS double precision LANGUAGE sql IMMUTABLE AS $fn$
  SELECT EXTRACT(EPOCH FROM datetime(value)::timestamp) / 86400.0;
$fn$;

CREATE OR REPLACE FUNCTION julianday(value date)
RETURNS double precision LANGUAGE sql IMMUTABLE AS $fn$
  SELECT julianday(to_char(value, 'YYYY-MM-DD'));
$fn$;

CREATE OR REPLACE FUNCTION round(value double precision, scale integer)
RETURNS double precision LANGUAGE sql IMMUTABLE AS $fn$
  SELECT CASE WHEN value IS NULL THEN NULL ELSE round(value::numeric, scale)::double precision END;
$fn$;

CREATE OR REPLACE FUNCTION json_group_array_append(state jsonb, value jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE AS $fn$
  SELECT COALESCE(state, '[]'::jsonb) || jsonb_build_array(value);
$fn$;

CREATE OR REPLACE FUNCTION json_group_array_final(state jsonb)
RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
  SELECT COALESCE(state, '[]'::jsonb)::text;
$fn$;

DROP AGGREGATE IF EXISTS json_group_array(jsonb);
CREATE AGGREGATE json_group_array(jsonb) (
  SFUNC = json_group_array_append,
  STYPE = jsonb,
  FINALFUNC = json_group_array_final,
  INITCOND = '[]'
);

CREATE OR REPLACE FUNCTION json_extract(data text, path text)
RETURNS text LANGUAGE plpgsql IMMUTABLE AS $fn$
DECLARE
  cleaned text;
BEGIN
  IF data IS NULL OR path IS NULL THEN RETURN NULL; END IF;
  cleaned := regexp_replace(path, '^\\$\\.?', '');
  IF cleaned = '' THEN RETURN data; END IF;
  RETURN data::jsonb #>> string_to_array(cleaned, '.');
EXCEPTION WHEN others THEN
  RETURN NULL;
END
$fn$;

CREATE OR REPLACE FUNCTION printf(fmt text, arg anyelement)
RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
  SELECT replace(fmt, '%s', COALESCE(arg::text, ''));
$fn$;

DO $cast$
BEGIN
  CREATE CAST (text AS bigint) WITH INOUT AS IMPLICIT;
EXCEPTION WHEN duplicate_object THEN NULL;
END
$cast$;

DO $cast$
BEGIN
  CREATE CAST (text AS integer) WITH INOUT AS IMPLICIT;
EXCEPTION WHEN duplicate_object THEN NULL;
END
$cast$;

DO $cast$
BEGIN
  CREATE CAST (text AS double precision) WITH INOUT AS IMPLICIT;
EXCEPTION WHEN duplicate_object THEN NULL;
END
$cast$;

CREATE OR REPLACE VIEW sqlite_master AS
SELECT CASE c.relkind WHEN 'r' THEN 'table' WHEN 'i' THEN 'index' WHEN 'v' THEN 'view' ELSE c.relkind::text END AS type,
       c.relname AS name,
       c.relname AS tbl_name,
       NULL::text AS sql
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('r', 'i', 'v');
`;

function replaceOutsideQuotes(sql, pattern, replacement) {
  let out = "";
  let quote = null;
  let chunk = "";
  const flush = () => {
    out += chunk.replace(pattern, replacement);
    chunk = "";
  };
  for (let cursor = 0; cursor < sql.length; cursor += 1) {
    const char = sql[cursor];
    if (quote) {
      out += char;
      if (char === quote) {
        if (sql[cursor + 1] === quote) {
          out += sql[cursor + 1];
          cursor += 1;
        } else quote = null;
      }
      continue;
    }
    if (char === "'") {
      flush();
      quote = char;
      out += char;
      continue;
    }
    chunk += char;
  }
  flush();
  return out;
}

export function convertCreateTable(sql, textColumns = []) {
  let text = String(sql);
  for (const name of textColumns) {
    const column = String(name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    text = text.replace(new RegExp(`\\b${column}\\s+INTEGER\\s+PRIMARY\\s+KEY\\s+AUTOINCREMENT\\b`, "i"), `${name} TEXT PRIMARY KEY`);
    text = text.replace(new RegExp(`\\b${column}\\s+INTEGER\\b`, "i"), `${name} TEXT`);
    text = text.replace(new RegExp(`\\b${column}\\s+REAL\\b`, "i"), `${name} TEXT`);
  }
  text = text.replace(/(\b[A-Za-z_][A-Za-z0-9_]*)\s+INTEGER\s+PRIMARY\s+KEY\s+AUTOINCREMENT\b/gi, "$1 BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY");
  text = text.replace(/\bAUTOINCREMENT\b/gi, "");
  text = text.replace(/\bWITHOUT\s+ROWID\b/gi, "");
  text = text.replace(/\bCOLLATE\s+[A-Za-z0-9_]+/gi, "");
  text = text.replace(/\bUNSIGNED\b/gi, "");
  text = replaceOutsideQuotes(text, /\bINTEGER\b(?!\s*\()/gi, "BIGINT");
  text = replaceOutsideQuotes(text, /\bREAL\b(?!\s*\()/gi, "DOUBLE PRECISION");
  text = replaceOutsideQuotes(text, /\bBLOB\b(?!\s*\()/gi, "BYTEA");
  text = replaceOutsideQuotes(text, /\bDATETIME\b(?!\s*\()/gi, "TEXT");
  text = replaceOutsideQuotes(text, /\bDATE\b(?!\s*\()/gi, "TEXT");
  text = replaceOutsideQuotes(text, /\bBOOLEAN\b(?!\s*\()/gi, "BIGINT");
  text = replaceOutsideQuotes(text, /(\([^()]+\s+IS\s+NOT\s+NULL\))(?=\s*\+)/gi, "(CASE WHEN $1 THEN 1 ELSE 0 END)");
  text = replaceOutsideQuotes(text, /(?<=\+)\s*(\([^()]+\s+IS\s+NOT\s+NULL\))/gi, "(CASE WHEN $1 THEN 1 ELSE 0 END)");
  text = text.replace(/\bREFERENCES\s+[A-Za-z0-9_."]+(?:\s*\([^)]*\))?(?:\s+ON\s+(?:DELETE|UPDATE)\s+(?:CASCADE|SET\s+NULL|SET\s+DEFAULT|RESTRICT|NO\s+ACTION))*/gi, "");
  text = text.replace(/,?\s*FOREIGN\s+KEY\s*\([^)]*\)(?:\s+REFERENCES\s+[A-Za-z0-9_."]+(?:\s*\([^)]*\))?)?(?:\s+ON\s+(?:DELETE|UPDATE)\s+(?:CASCADE|SET\s+NULL|SET\s+DEFAULT|RESTRICT|NO\s+ACTION))*/gi, "");
  text = text.replace(/,\s*\)/g, ")");
  text = text.replace(/\(\s*,/g, "(");
  return text.trim();
}

function rewriteSqliteIs(sql) {
  let text = replaceOutsideQuotes(sql, /\bIS\s+NOT\s+DISTINCT\s+FROM\b/gi, "HEEW_IS_NOT_DISTINCT");
  text = replaceOutsideQuotes(text, /\bIS\s+DISTINCT\s+FROM\b/gi, "HEEW_IS_DISTINCT");
  text = replaceOutsideQuotes(text, /\bIS\s+NOT\s+NULL\b/gi, "HEEW_IS_NOT_NULL");
  text = replaceOutsideQuotes(text, /\bIS\s+NULL\b/gi, "HEEW_IS_NULL");
  text = replaceOutsideQuotes(text, /\bIS\s+NOT\b/gi, "IS DISTINCT FROM");
  text = replaceOutsideQuotes(text, /\bIS\s+(?!DISTINCT\b)/gi, "IS NOT DISTINCT FROM ");
  return text
    .replaceAll("HEEW_IS_NOT_DISTINCT", "IS NOT DISTINCT FROM")
    .replaceAll("HEEW_IS_DISTINCT", "IS DISTINCT FROM")
    .replaceAll("HEEW_IS_NOT_NULL", "IS NOT NULL")
    .replaceAll("HEEW_IS_NULL", "IS NULL");
}

function translateTriggerBody(body) {
  let text = rewriteSqliteIs(String(body || "").trim());
  text = replaceOutsideQuotes(text, /\bdate\s*\(/gi, "heew_date(");
  text = text.replace(/SELECT\s+RAISE\s*\(\s*ABORT\s*,\s*'([^']*)'\s*\)\s*;?/gi, (_, message) => `RAISE EXCEPTION '${message.replace(/'/g, "''")}';`);
  text = text.replace(/INSERT\s+OR\s+IGNORE\s+INTO\b([\s\S]*?);/gi, "INSERT INTO$1 ON CONFLICT DO NOTHING;");
  text = replaceOutsideQuotes(text, /\bjson_object\s*\(/gi, "jsonb_build_object(");
  text = replaceOutsideQuotes(text, /\brandom\s*\(\s*\)/gi, "(floor(random()*2147483647))::bigint");
  text = qualifyConflictUpdates(text);
  if (text && !text.endsWith(";")) text += ";";
  return aliasSelectLists(text);
}

export function convertTrigger(sql) {
  const match = String(sql).match(/CREATE\s+TRIGGER\s+(?:IF\s+NOT\s+EXISTS\s+)?([A-Za-z_][A-Za-z0-9_]*)\s+(BEFORE|AFTER|INSTEAD\s+OF)\s+(INSERT|UPDATE|DELETE)(\s+OF\s+[A-Za-z0-9_,\s]+)?\s+ON\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:FOR\s+EACH\s+ROW\s*)?(?:WHEN\s+([\s\S]+?))?\s*BEGIN\s*([\s\S]*?)\s*END\s*;?\s*$/i);
  if (!match) return null;
  const [, name, timing, event, ofClause, table, whenClause, body] = match;
  const functionName = `heew_${name}_fn`;
  const passthrough = /^BEFORE$/i.test(timing) ? (/^DELETE$/i.test(event) ? "OLD" : "NEW") : "NULL";
  const guard = whenClause
    ? `IF NOT (${rewriteSqliteIs(whenClause.trim().replace(/;+\s*$/, ""))}) THEN RETURN ${passthrough}; END IF;`
    : "";
  const translated = translateTriggerBody(body);
  if (!translated) return null;
  return `
CREATE OR REPLACE FUNCTION ${functionName}() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  ${guard}
  ${translated}
  RETURN ${passthrough};
END
$fn$;
DROP TRIGGER IF EXISTS ${name} ON ${table};
CREATE TRIGGER ${name} ${timing} ${event}${ofClause || ""} ON ${table}
FOR EACH ROW
EXECUTE FUNCTION ${functionName}();
`.trim();
}

function replacePlaceholders(sql) {
  let out = "";
  let index = 0;
  let quote = null;
  for (let cursor = 0; cursor < sql.length; cursor += 1) {
    const char = sql[cursor];
    if (quote) {
      out += char;
      if (char === quote) {
        if (sql[cursor + 1] === quote) {
          out += sql[cursor + 1];
          cursor += 1;
        } else quote = null;
      }
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      out += char;
      continue;
    }
    if (char === "?") {
      index += 1;
      out += `$${index}`;
      continue;
    }
    out += char;
  }
  return out;
}

function substituteAliases(sql, aliases) {
  if (!aliases.size) return sql;
  let out = "";
  let quote = null;
  for (let cursor = 0; cursor < sql.length; cursor += 1) {
    const char = sql[cursor];
    if (quote) {
      out += char;
      if (char === quote) quote = null;
      continue;
    }
    if (char === "'" || char === '"') { quote = char; out += char; continue; }
    const ident = /^[A-Za-z_][A-Za-z0-9_]*/.exec(sql.slice(cursor));
    if (ident && aliases.has(ident[0]) && (cursor === 0 || !/[\w.]/.test(sql[cursor - 1]))) {
      out += `(${aliases.get(ident[0])})`;
      cursor += ident[0].length - 1;
      continue;
    }
    out += char;
  }
  return out;
}

function aliasSelectLists(sql) {
  const reserved = new Set(["from", "where", "limit", "group", "order", "having", "union", "join", "on", "left", "right", "inner", "outer", "cross", "full", "and", "or", "not", "case", "when", "then", "else", "end", "distinct", "all", "into", "window", "offset", "fetch", "returning"]);
  const aliases = new Map();
  let out = "";
  let cursor = 0;
  while (cursor < sql.length) {
    const match = /\bSELECT\b/i.exec(sql.slice(cursor));
    if (!match) {
      out += sql.slice(cursor);
      break;
    }
    const start = cursor + match.index + match[0].length;
    out += sql.slice(cursor, start);
    let depth = 0;
    let quote = null;
    let end = start;
    for (; end < sql.length; end += 1) {
      const char = sql[end];
      if (quote) {
        if (char === quote) quote = sql[end + 1] === quote ? (end += 1, quote) : null;
        continue;
      }
      if (char === "'" || char === '"') { quote = char; continue; }
      if (char === "(") { depth += 1; continue; }
      if (char === ")") { depth -= 1; continue; }
      const previous = end > start ? sql[end - 1] : "";
      if (depth === 0 && !/[\w$]/.test(previous) && /^(?:FROM|WHERE|GROUP|ORDER|LIMIT|UNION|HAVING|WINDOW|OFFSET|FETCH|RETURNING)\b/i.test(sql.slice(end))) {
        break;
      }
    }
    out += aliasSelectItems(sql.slice(start, end), reserved, aliases);
    cursor = end;
  }
  return substituteAliases(out, aliases);
}

function aliasSelectItems(list, reserved, aliases) {
  const items = [];
  let current = "";
  let depth = 0;
  let quote = null;
  for (let cursor = 0; cursor < list.length; cursor += 1) {
    const char = list[cursor];
    if (quote) {
      current += char;
      if (char === quote) quote = list[cursor + 1] === quote ? (current += list[++cursor], quote) : null;
      continue;
    }
    if (char === "'" || char === '"') { quote = char; current += char; continue; }
    if (char === "(") depth += 1;
    if (char === ")") depth -= 1;
    if (char === "," && depth === 0) {
      items.push(aliasSelectItem(current, reserved, aliases));
      current = "";
      continue;
    }
    current += char;
  }
  items.push(aliasSelectItem(current, reserved, aliases));
  return items.join(",");
}

function aliasSelectItem(item, reserved, aliases) {
  const leading = item.match(/^\s*/)?.[0] || "";
  const trailing = item.match(/\s*$/)?.[0] || "";
  const text = item.trim();
  if (!text) return item;
  const explicitAs = text.match(/^(.*\S)\s+AS\s+([A-Za-z_][A-Za-z0-9_]*)$/i);
  if (explicitAs) {
    const alias = explicitAs[2];
    if (/[A-Z]/.test(alias)) {
      return `${leading}${explicitAs[1]} AS "${alias}"${trailing}`;
    }
    return item;
  }
  if (/\bAS\s+"[^"]+"$/i.test(text)) return item;
  const match = text.match(/^(.*\S)\s+([A-Za-z_][A-Za-z0-9_]*)$/);
  if (!match || reserved.has(match[2].toLowerCase()) || match[2].startsWith('"')) return item;
  if (/[A-Z]/.test(match[2])) aliases.set(match[2], match[1].trim());
  return `${leading}${match[1]} AS "${match[2]}"${trailing}`;
}

function rewriteDoubleQuotedLiterals(sql) {
  let out = "";
  let quote = null;
  for (let cursor = 0; cursor < sql.length; cursor += 1) {
    const char = sql[cursor];
    if (quote === "'") {
      out += char;
      if (char === "'" && sql[cursor + 1] === "'") { out += sql[++cursor]; continue; }
      if (char === "'") quote = null;
      continue;
    }
    if (char === "'") { quote = "'"; out += char; continue; }
    if (char === '"') {
      const end = sql.indexOf('"', cursor + 1);
      if (end === -1) { out += char; continue; }
      const literal = sql.slice(cursor + 1, end);
      const previous = out.slice(0, out.length).trimEnd();
      const valuePosition = /(?:=|\(|,|\bIN|\bVALUES|\bLIKE|\bGLOB)$/i.test(previous);
      if (valuePosition && !literal.includes("'")) {
        out += `'${literal.replace(/'/g, "''")}'`;
        cursor = end;
        continue;
      }
    }
    out += char;
  }
  return out;
}

function qualifySetClause(source, table) {
  const keywords = new Set(["case", "when", "then", "else", "end", "and", "or", "not", "in", "is", "null", "true", "false", "excluded", "distinct", "from", "where", "select", "as", "between", "like", "ilike", "at", "time", "zone", "current_timestamp", "current_date", "localtimestamp"]);
  let set = "";
  let quote = null;
  let depth = 0;
  for (let cursor = 0; cursor < source.length; cursor += 1) {
    const char = source[cursor];
    if (quote) {
      set += char;
      if (char === quote) quote = null;
      continue;
    }
    if (char === "'") { quote = char; set += char; continue; }
    if (char === "(") depth += 1;
    if (char === ")") depth -= 1;
    const ident = /^[A-Za-z_][A-Za-z0-9_]*/.exec(source.slice(cursor));
    if (ident && (cursor === 0 || !/[\w.]/.test(source[cursor - 1]))) {
      const name = ident[0];
      const after = source.slice(cursor + name.length);
      const assignment = depth === 0 && /^\s*=/.test(after);
      if (!assignment && !/^\s*\(/.test(after) && !keywords.has(name.toLowerCase()) && name.toLowerCase() !== table.toLowerCase()) {
        set += `${table}.${name}`;
        cursor += name.length - 1;
        continue;
      }
    }
    set += char;
  }
  return set;
}

function statementEnd(sql, start) {
  let quote = null;
  let depth = 0;
  for (let cursor = start; cursor < sql.length; cursor += 1) {
    const char = sql[cursor];
    if (quote) {
      if (char === quote) quote = null;
      continue;
    }
    if (char === "'") { quote = char; continue; }
    if (char === "(") depth += 1;
    if (char === ")") depth -= 1;
    if (char === ";" && depth === 0) return cursor;
  }
  return sql.length;
}

function qualifyConflictUpdates(sql) {
  let out = "";
  let last = 0;
  for (const match of sql.matchAll(/\bINSERT\s+INTO\s+([A-Za-z_][A-Za-z0-9_]*)\b/gi)) {
    if (match.index < last) continue;
    const setMatch = /\bDO\s+UPDATE\s+SET\b/i.exec(sql.slice(match.index));
    if (!setMatch) continue;
    const between = sql.slice(match.index, match.index + setMatch.index);
    if (between.includes(";")) continue;
    const setStart = match.index + setMatch.index + setMatch[0].length;
    const setEnd = statementEnd(sql, setStart);
    out += sql.slice(last, setStart);
    out += qualifySetClause(sql.slice(setStart, setEnd), match[1]);
    last = setEnd;
  }
  return out + sql.slice(last);
}

function rewriteStatement(sql) {
  const original = String(sql || "").trim();
  if (!original) return { empty: true };
  if (/^PRAGMA\s+/i.test(original)) {
    const tableInfo = original.match(/^PRAGMA\s+table_info\s*\(\s*['"]?([A-Za-z_][A-Za-z0-9_]*)['"]?\s*\)\s*;?$/i);
    if (tableInfo) {
      return {
        sql: `SELECT (ordinal_position - 1)::int AS cid, column_name AS name, data_type AS type, CASE WHEN is_nullable = 'NO' THEN 1 ELSE 0 END AS notnull, column_default AS dflt_value, CASE WHEN column_name IN (SELECT kcu.column_name FROM information_schema.table_constraints tc JOIN information_schema.key_column_usage kcu ON kcu.constraint_name = tc.constraint_name AND kcu.table_schema = tc.table_schema WHERE tc.table_schema = 'public' AND tc.table_name = $1 AND tc.constraint_type = 'PRIMARY KEY') THEN 1 ELSE 0 END AS pk FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position`,
        params: [tableInfo[1]],
        pragma: true,
      };
    }
    return { empty: true };
  }
  let text = rewriteDoubleQuotedLiterals(original.replace(/;\s*$/, ""));
  if (/^BEGIN\b/i.test(text)) return { sql: "BEGIN" };
  if (/^COMMIT\b/i.test(text) || /^END\b/i.test(text)) return { sql: "COMMIT" };
  if (/^ROLLBACK\b/i.test(text)) return { sql: "ROLLBACK" };
  const ignore = /^INSERT\s+OR\s+IGNORE\s+INTO\b/i.test(text);
  const replace = /^INSERT\s+OR\s+REPLACE\s+INTO\b/i.test(text);
  if (ignore || replace) text = text.replace(/^INSERT\s+OR\s+(?:IGNORE|REPLACE)\s+INTO\b/i, "INSERT INTO");
  text = replaceOutsideQuotes(text, /\bCURRENT_TIMESTAMP\b/gi, "to_char(timezone('UTC', CURRENT_TIMESTAMP), 'YYYY-MM-DD HH24:MI:SS')");
  text = replaceOutsideQuotes(text, /\bCOLLATE\s+(?:NOCASE|RTRIM|BINARY)\b/gi, "");
  text = replaceOutsideQuotes(text, /\bdate\s*\(/gi, "heew_date(");
  text = replaceOutsideQuotes(text, /\bjson_object\s*\(/gi, "jsonb_build_object(");
  text = replaceOutsideQuotes(text, /\brandom\s*\(\s*\)/gi, "(floor(random()*2147483647))::bigint");
  text = text.replace(/\bIFNULL\s*\(/gi, "COALESCE(");
  text = text.replace(/\bGROUP_CONCAT\s*\(\s*([^(),]+)\s*,\s*'([^']*)'\s*\)/gi, "string_agg(($1)::text, '$2')");
  text = text.replace(/\bGROUP_CONCAT\s*\(\s*([^(),]+)\s*\)/gi, "string_agg(($1)::text, ',')");
  if (/^CREATE\s+TABLE\b/i.test(text)) text = convertCreateTable(text);
  if (/^CREATE\s+(?:UNIQUE\s+)?INDEX\b/i.test(text)) text = text.replace(/\bCOLLATE\s+[A-Za-z0-9_]+/gi, "");
  const dropTrigger = text.match(/^DROP\s+TRIGGER\s+(?:IF\s+EXISTS\s+)?["']?([A-Za-z_][A-Za-z0-9_]*)["']?\s*;?$/i);
  if (dropTrigger) {
    const triggerName = dropTrigger[1].replace(/'/g, "''");
    return {
      sql: `DO $drop$ DECLARE statement text; BEGIN SELECT format('DROP TRIGGER IF EXISTS %I ON %I.%I', t.tgname, n.nspname, c.relname) INTO statement FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace WHERE t.tgname = '${triggerName}' AND NOT t.tgisinternal LIMIT 1; IF statement IS NOT NULL THEN EXECUTE statement; END IF; END $drop$;`,
      multi: true,
    };
  }
  if (/^CREATE\s+TRIGGER\b/i.test(text)) {
    const trigger = convertTrigger(text);
    if (trigger) return { sql: trigger, multi: true };
    return { empty: true, skipped: original.slice(0, 120) };
  }
  text = rewriteSqliteIs(text);
  text = qualifyConflictUpdates(text);
  text = aliasSelectLists(text);
  if (ignore && !/\bON\s+CONFLICT\b/i.test(text)) text += " ON CONFLICT DO NOTHING";
  const insert = /^\s*INSERT\s+INTO\b/i.test(text) && !/\bRETURNING\b/i.test(text);
  return { sql: replacePlaceholders(text), returning: insert, conflictNothing: ignore };
}

export function translateStatement(sql, params = []) {
  const rewritten = rewriteStatement(sql);
  if (rewritten.pragma) return { ...rewritten, params: rewritten.params };
  if (rewritten.empty) return rewritten;
  return { ...rewritten, params };
}

export function splitStatements(sql) {
  const statements = [];
  let current = "";
  let quote = null;
  let inTrigger = false;
  for (let cursor = 0; cursor < sql.length; cursor += 1) {
    const char = sql[cursor];
    current += char;
    if (quote) {
      if (char === quote) {
        if (sql[cursor + 1] === quote) {
          current += sql[cursor + 1];
          cursor += 1;
        } else quote = null;
      }
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      continue;
    }
    if (!inTrigger && /\bCREATE\s+TRIGGER\b/i.test(current)) inTrigger = true;
    if (inTrigger) {
      if (/\bEND\s*;\s*$/i.test(current)) {
        statements.push(current);
        current = "";
        inTrigger = false;
      }
      continue;
    }
    if (char === ";") {
      if (current.trim()) statements.push(current);
      current = "";
    }
  }
  if (current.trim()) statements.push(current);
  return statements;
}

export { COMPAT_FUNCTIONS };
