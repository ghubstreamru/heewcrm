import path from "node:path";
import sqlite3 from "sqlite3";
import { open } from "sqlite";
import { seedDemoData } from "../src-server/demo/demo-seed-service.js";

const root = path.resolve(import.meta.dirname, "..");
const dbPath = process.env.CRM_DATABASE || path.join(root, "database.sqlite");

console.log("======================================================================");
console.log("HEEW CRM: DETERMINISTIC DEMO SEED");
console.log("======================================================================");
console.log(`[INFO] Target database: ${dbPath}`);

const db = await open({ filename: dbPath, driver: sqlite3.Database });

try {
  const result = await seedDemoData({ db });
  console.log("----------------------------------------------------------------------");
  console.log(`[SUCCESS] Demo seed completed for clinic ID ${result.clinicId} (${result.subdomain}):`);
  console.log(`  Branches:     ${result.branchesCount}`);
  console.log(`  Clients:      ${result.clientsCount}`);
  console.log(`  Pets:         ${result.petsCount}`);
  console.log(`  Appointments: ${result.appointmentsCount}`);
  console.log("======================================================================");
} catch (err) {
  console.error(`[ERROR] Demo seed failed: ${err.message}`);
  process.exit(1);
} finally {
  await db.close();
}
