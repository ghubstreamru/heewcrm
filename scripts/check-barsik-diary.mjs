import sqlite3 from 'sqlite3';
import { open } from 'sqlite';

async function main() {
  const db = await open({ filename: 'database.sqlite', driver: sqlite3.Database });
  
  const rec = await db.get("SELECT * FROM medical_records WHERE pet_id=1 ORDER BY id DESC LIMIT 1");
  console.log('Latest medical record for Barsik:', rec);
  
  if (rec) {
    const items = await db.all("SELECT * FROM medical_record_items WHERE medical_record_id=?", [rec.id]);
    console.log('Items in record:', items);
  }
}

main().catch(console.error);
