import sqlite3 from 'sqlite3';
import { open } from 'sqlite';

async function main() {
  const db = await open({ filename: 'database.sqlite', driver: sqlite3.Database });
  const tables = await db.all("SELECT name, sql FROM sqlite_master WHERE type='table' AND (name LIKE '%role%' OR name LIKE '%member%')");
  console.log(tables);

  const memberships = await db.all("SELECT m.*, a.name, a.email FROM memberships m JOIN accounts a ON a.id = m.account_id");
  console.log('Memberships:', memberships);

  await db.close();
}

main().catch(console.error);
