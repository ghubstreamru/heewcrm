import { writeFile } from "node:fs/promises";
import path from "node:path";
import sqlite3 from "sqlite3";
import { open } from "sqlite";
import { createLegacyClientCustomFieldsBaseline } from "../src-server/legacy/client-custom-fields-baseline.js";

function argumentValue(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const databasePath = path.resolve(
  argumentValue("--database") || process.env.HEEW_BASELINE_DATABASE || "database.sqlite",
);
const outputPath = argumentValue("--output");
const db = await open({
  filename: databasePath,
  driver: sqlite3.Database,
  mode: sqlite3.OPEN_READONLY,
});

try {
  const baseline = await createLegacyClientCustomFieldsBaseline(db);
  const serialized = `${JSON.stringify(baseline, null, 2)}\n`;
  if (outputPath) {
    await writeFile(path.resolve(outputPath), serialized, { flag: "wx" });
    console.log(JSON.stringify({ ok: true, output: path.resolve(outputPath) }));
  } else {
    process.stdout.write(serialized);
  }
} finally {
  await db.close();
}
