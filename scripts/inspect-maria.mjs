import sqlite3 from 'sqlite3';
import { open } from 'sqlite';

async function main() {
  const db = await open({ filename: 'database.sqlite', driver: sqlite3.Database });
  const tables = await db.all("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE '%diary%'");
  console.log('Diary tables:', tables);
  for (const t of tables) {
    const rows = await db.all(`SELECT * FROM ${t.name} LIMIT 5`);
    console.log(t.name, 'rows count:', rows.length, rows);
  }
}

main().catch(console.error);
