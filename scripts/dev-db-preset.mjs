import { copyFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const root = path.resolve(import.meta.dirname, "..");
const dbFile = path.join(root, "database.sqlite");

const preset = (process.argv[2] || "demo").toLowerCase().trim();

console.log(`\x1b[36m[INFO] Применение пресета базы данных: \x1b[1m${preset}\x1b[0m`);

if (!existsSync(dbFile)) {
  console.log("\x1b[33m[WARN] База данных не найдена, инициализируйте ее через server.js (npm run dev)\x1b[0m");
  process.exit(1);
}

const bakFile = path.join(root, "database.sqlite.bak");
await copyFile(dbFile, bakFile);

const db = new DatabaseSync(dbFile);

try {
  db.exec("PRAGMA foreign_keys = OFF");
  db.exec("BEGIN TRANSACTION");

  // Очищаем динамические данные (если таблицы существуют)
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((t) => t.name);

  if (tables.includes("pets")) db.exec("DELETE FROM pets WHERE client_id > 4");
  if (tables.includes("clients")) db.exec("DELETE FROM clients WHERE id > 4");
  if (tables.includes("clinic_appointments")) db.exec("DELETE FROM clinic_appointments WHERE id > 4");

  if (preset === "empty") {
    if (tables.includes("pets")) db.exec("DELETE FROM pets");
    if (tables.includes("clients")) db.exec("DELETE FROM clients");
    if (tables.includes("clinic_appointments")) db.exec("DELETE FROM clinic_appointments");
    db.exec("COMMIT");
    console.log("\x1b[32m[OK] Пресет [EMPTY] готов: чистая база без записей\x1b[0m");
  } else if (preset === "demo") {
    const accountsCount = tables.includes("accounts")
      ? Number(db.prepare("SELECT COUNT(*) as c FROM accounts").get()?.c || 0)
      : 0;
    if (accountsCount === 0) {
      db.exec("ROLLBACK");
      console.error("\x1b[31m[ERROR] В базе нет аккаунтов. Удалите database.sqlite и запустите сервер в dev-режиме (HEEW_DEMO_MODE=1 node server.js).\x1b[0m");
      process.exit(1);
    }
    db.exec("COMMIT");
    const clientCount = tables.includes("clients") ? Number(db.prepare("SELECT COUNT(*) as c FROM clients").get()?.c || 0) : 0;
    const petCount = tables.includes("pets") ? Number(db.prepare("SELECT COUNT(*) as c FROM pets").get()?.c || 0) : 0;
    console.log(`\x1b[32m[OK] Пресет [DEMO] готов: клиника 'myclinic' (${clientCount} клиентов, ${petCount} питомцев)\x1b[0m`);
  } else if (preset === "stress") {
    console.log("\x1b[33m[INFO] Генерация 1000 клиентов и 2000 питомцев для стресс-тестирования...\x1b[0m");
    
    const names = ["Иван", "Алексей", "Мария", "Елена", "Дмитрий", "Ольга", "Сергей", "Анна", "Михаил", "Татьяна"];
    const surnames = ["Иванов", "Смирнов", "Кузнецов", "Попов", "Васильев", "Петров", "Соколов", "Михайлов", "Новиков", "Федоров"];
    const petNames = ["Барсик", "Шарик", "Мурка", "Рекс", "Бобик", "Белла", "Макс", "Луна", "Чарли", "Рокки", "Локи", "Оскар"];
    const species = ["Кошка", "Собака", "Кролик", "Хомяк", "Попугай"];
    const breeds = ["Британская", "Мейн-кун", "Овчарка", "Лабрадор", "Корги", "Шпиц", "Дворовый", "Сиамская"];

    const clinic = db.prepare("SELECT id FROM clinics LIMIT 1").get();
    const clinicId = clinic ? clinic.id : 1;

    const insertClient = db.prepare(`
      INSERT INTO clients (clinic_id, full_name, first_name, last_name, phone, phone_normalized, email, address, discount, note, client_type, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')
    `);

    const insertPet = db.prepare(`
      INSERT INTO pets (clinic_id, client_id, alias, type, breed, birthday, sex, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'active')
    `);

    for (let i = 1; i <= 1000; i++) {
      const fn = names[i % names.length];
      const sn = surnames[(i * 3) % surnames.length];
      const fullName = `${sn} ${fn}`;
      const phone = `+7999${String(i).padStart(7, "0")}`;
      const email = `client_${i}@example.com`;

      const clientRes = insertClient.run(
        clinicId, fullName, fn, sn, phone, phone.replace(/\D/g, ""), email, `г. Москва, ул. Тестовая, д. ${i}`, (i % 3) * 5, `Стресс-тест клиент #${i}`, i % 5 === 0 ? "vip" : "permanent"
      );
      const clientId = clientRes.lastInsertRowid;

      for (let p = 1; p <= 2; p++) {
        const pName = petNames[(i + p) % petNames.length];
        const pSpec = species[(i + p) % species.length];
        const pBreed = breeds[(i * 2 + p) % breeds.length];
        const birthYear = 2018 + (i % 7);
        const sex = p % 2 === 0 ? "male" : "female";

        insertPet.run(clinicId, clientId, `${pName} ${i}-${p}`, pSpec, pBreed, `${birthYear}-05-12`, sex);
      }
    }

    db.exec("COMMIT");

    const clientCount = db.prepare("SELECT COUNT(*) as c FROM clients").get();
    const petCount = db.prepare("SELECT COUNT(*) as c FROM pets").get();
    console.log(`\x1b[32m[OK] Пресет [STRESS] готов: в базе ${clientCount.c} клиентов и ${petCount.c} питомцев!\x1b[0m`);
  }
} catch (err) {
  db.exec("ROLLBACK");
  console.error(`\x1b[31m[ERROR] Ошибка применения пресета: ${err.message}\x1b[0m`);
  process.exit(1);
} finally {
  db.exec("PRAGMA foreign_keys = ON");
  db.close();
}