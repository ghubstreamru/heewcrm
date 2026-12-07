import { createRequire } from "node:module";
import pg from "pg";
import { COMPAT_FUNCTIONS, convertCreateTable, convertTrigger } from "../src-server/db/translate-sql.js";

const require = createRequire(new URL("../package.json", import.meta.url));
const sqlite3 = require("sqlite3");
const { open } = require("sqlite");
const connectionString = process.env.DATABASE_URL || "postgres://heew@127.0.0.1:5433/heew";
const sqlitePath = process.env.DATABASE_PATH || new URL("../database.sqlite", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

function quoteIdent(name) {
  return `"${String(name).replace(/"/g, "\"\"")}"`;
}

function convertIndex(sql) {
  return String(sql).replace(/\bCOLLATE\s+[A-Za-z0-9_]+/gi, "").trim();
}

async function ensureDatabase() {
  const url = new URL(connectionString);
  const database = url.pathname.replace(/^\//, "");
  url.pathname = "/postgres";
  const admin = new pg.Client({ connectionString: url.toString() });
  await admin.connect();
  const existing = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [database]);
  if (!existing.rowCount) await admin.query(`CREATE DATABASE ${quoteIdent(database)}`);
  await admin.end();
}

async function insertBatch(client, table, columns, rows) {
  if (!rows.length) return;
  const values = [];
  const params = [];
  let position = 1;
  for (const row of rows) {
    const slots = [];
    for (const column of columns) {
      slots.push(`$${position}`);
      position += 1;
      const value = row[column];
      params.push(value === undefined ? null : value);
    }
    values.push(`(${slots.join(",")})`);
  }
  await client.query(`INSERT INTO ${quoteIdent(table)} (${columns.map(quoteIdent).join(",")}) VALUES ${values.join(",")}`, params);
}

const sqlite = await open({ filename: sqlitePath, driver: sqlite3.Database });
await ensureDatabase();
const client = new pg.Client({ connectionString });
await client.connect();
await client.query("DROP SCHEMA public CASCADE");
await client.query("CREATE SCHEMA public");
await client.query(COMPAT_FUNCTIONS);

const tables = await sqlite.all("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND sql IS NOT NULL ORDER BY name");
const created = [];
const tableErrors = [];
for (const table of tables) {
  const columns = await sqlite.all(`PRAGMA table_info(${JSON.stringify(table.name)})`);
  const textColumns = [];
  for (const column of columns) {
    if (!/int|real|numeric|double/i.test(column.type || "")) continue;
    const kinds = await sqlite.all(`SELECT typeof(${quoteIdent(column.name)}) AS kind FROM ${quoteIdent(table.name)} WHERE ${quoteIdent(column.name)} IS NOT NULL GROUP BY 1`);
    if (kinds.some((kind) => kind.kind === "text" || kind.kind === "blob")) textColumns.push(column.name);
  }
  try {
    await client.query(convertCreateTable(table.sql, textColumns));
    created.push(table.name);
  } catch (error) {
    tableErrors.push({ name: table.name, message: error.message });
  }
}

let copied = 0;
for (const name of created) {
  const columns = await sqlite.all(`PRAGMA table_info(${JSON.stringify(name)})`);
  const names = columns.map((column) => column.name);
  if (!names.length) continue;
  const rows = await sqlite.all(`SELECT ${names.map((column) => `"${column.replace(/"/g, "\"\"")}"`).join(",")} FROM "${name.replace(/"/g, "\"\"")}"`);
  for (let offset = 0; offset < rows.length; offset += 200) {
    await insertBatch(client, name, names, rows.slice(offset, offset + 200));
  }
  copied += rows.length;
  const identity = columns.find((column) => /int/i.test(column.type) && column.pk === 1);
  if (identity && rows.length) {
    const sequence = await client.query("SELECT pg_get_serial_sequence($1, $2) AS name", [name, identity.name]);
    if (sequence.rows[0]?.name) {
      await client.query("SELECT setval($1, (SELECT MAX(" + quoteIdent(identity.name) + ") FROM " + quoteIdent(name) + "))", [sequence.rows[0].name]);
    }
  }
}

const indexes = await sqlite.all("SELECT name, sql FROM sqlite_master WHERE type = 'index' AND sql IS NOT NULL");
const indexErrors = [];
for (const index of indexes) {
  try {
    await client.query(convertIndex(index.sql));
  } catch (error) {
    indexErrors.push({ name: index.name, message: error.message });
  }
}

const triggers = await sqlite.all("SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND sql IS NOT NULL");
const triggerErrors = [];
let triggersCreated = 0;
for (const trigger of triggers) {
  const sql = convertTrigger(trigger.sql);
  if (!sql) {
    triggerErrors.push({ name: trigger.name, message: "форма не перенесена" });
    continue;
  }
  try {
    await client.query(sql);
    triggersCreated += 1;
  } catch (error) {
    triggerErrors.push({ name: trigger.name, message: error.message });
  }
}

const postgresTables = await client.query("SELECT count(*)::int AS count FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'");
await client.end();
await sqlite.close();
console.log(JSON.stringify({
  sqliteTables: tables.length,
  created: created.length,
  tableErrors: tableErrors.slice(0, 12),
  rows: copied,
  indexes: indexes.length - indexErrors.length,
  indexErrors: indexErrors.slice(0, 8),
  triggersCreated,
  triggerSkipped: triggerErrors.length,
  triggerErrors: triggerErrors.slice(0, 10),
  postgresTables: postgresTables.rows[0].count,
}, null, 2));
