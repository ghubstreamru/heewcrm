import sqlite3 from 'sqlite3';
import { open } from 'sqlite';

async function main() {
  const db = await open({ filename: 'database.sqlite', driver: sqlite3.Database });
  const row = await db.get(`SELECT sql FROM sqlite_master WHERE name = 'memberships'`);
  console.log(row.sql);
  await db.close();
}

main().catch(console.error);
