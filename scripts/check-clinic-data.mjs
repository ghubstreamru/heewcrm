import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import bcrypt from 'bcrypt';

async function main() {
  const db = await open({ filename: 'database.sqlite', driver: sqlite3.Database });
  console.log('Branches:', await db.all("SELECT id, name, subdomain FROM clinic_branches"));
  console.log('Clients:', await db.all("SELECT id, full_name, phone FROM clients WHERE clinic_id=1 LIMIT 10"));
  const acc = await db.get("SELECT id, name, email, password_hash FROM accounts WHERE email='melnikova@ibolit.ru'");
  console.log(acc.email, acc.name);
  console.log('Matches owner123?', await bcrypt.compare('owner123', acc.password_hash));
  console.log('Matches doctor123?', await bcrypt.compare('doctor123', acc.password_hash));
  console.log('Matches admin123?', await bcrypt.compare('admin123', acc.password_hash));
  console.log('Staff:', await db.all("SELECT m.id, a.name, m.role FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE m.clinic_id=1"));
  await db.close();
}

main().catch(console.error);
