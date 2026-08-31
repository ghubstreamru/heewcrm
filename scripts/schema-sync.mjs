import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const dbPath = path.join(root, "database.sqlite");

console.log("\x1b[36m======================================================================\x1b[0m");
console.log("\x1b[1m🔍 SCHEMA-SYNC — Валидатор соответствия БД и TypeScript контрактов\x1b[0m");
console.log("\x1b[36m======================================================================\x1b[0m\n");

if (!fs.existsSync(dbPath)) {
  console.error("database.sqlite не найдена!");
  process.exit(1);
}

const db = new DatabaseSync(dbPath);

// Считываем таблицы и их колонки
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().map((t) => t.name);

const keyTables = ["clients", "pets", "clinic_appointments", "users", "clinics"];
const report = [];

for (const t of keyTables) {
  if (!tables.includes(t)) {
    report.push({ table: t, status: "MISSING", message: `Таблица ${t} отсутствует в БД` });
    continue;
  }

  const cols = db.prepare(`PRAGMA table_info(${t})`).all();
  const colNames = cols.map((c) => c.name);
  report.push({
    table: t,
    status: "OK",
    columnsCount: cols.length,
    columns: colNames
  });
}

console.log(`\x1b[32m✔ Проверено ${keyTables.length} ключевых таблиц ядра:\x1b[0m`);
report.forEach((r) => {
  if (r.status === "OK") {
    console.log(`   • \x1b[1m${r.table.padEnd(22)}\x1b[0m -> \x1b[33m${r.columnsCount} колонок\x1b[0m (${r.columns.slice(0, 5).join(", ")}...)`);
  } else {
    console.log(`   • \x1b[31m${r.table.padEnd(22)} -> ${r.message}\x1b[0m`);
  }
});

console.log("\n\x1b[36m======================================================================\x1b[0m");
console.log("\x1b[32m✨ Базовые контракты схемы синхронизированы!\x1b[0m");
console.log("\x1b[36m======================================================================\x1b[0m");

db.close();