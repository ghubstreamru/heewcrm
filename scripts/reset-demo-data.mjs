import path from "node:path";
import { resetDemoDatabase } from "../src-server/demo/demo-seed-service.js";

const root = path.resolve(import.meta.dirname, "..");
const dbPath = process.env.CRM_DATABASE || path.join(root, "database.sqlite");

console.log("======================================================================");
console.log("HEEW CRM: SAFE DEMO DATABASE RESET");
console.log("======================================================================");

if (process.env.NODE_ENV === "production") {
  console.error("[CRITICAL] Demo database reset is strictly forbidden in production environment!");
  process.exit(1);
}

try {
  await resetDemoDatabase({ dbPath, allowReset: true });
  console.log("======================================================================");
  console.log("[SUCCESS] Database reset and re-seeded cleanly.");
  console.log("======================================================================");
} catch (err) {
  console.error(`[ERROR] Database reset failed: ${err.message}`);
  process.exit(1);
}
