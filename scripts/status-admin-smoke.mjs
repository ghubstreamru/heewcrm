import assert from "node:assert/strict";
import { getStatusConfig, updateStatusConfig, createManualStatusIncident, updateStatusIncident, resolveStatusIncident, getStatusSummary } from "../src-server/status/status-service.js";

const db = {
  settings: {},
  incidents: [],
  idSeq: 1,
  async get(query, params = []) {
    if (query.includes("FROM settings WHERE key = ?")) {
      const val = this.settings[params[0]];
      return val !== undefined ? { value: val } : undefined;
    }
    if (query.includes("FROM status_incidents WHERE id = ?")) {
      return this.incidents.find(i => i.id === params[0]);
    }
    return undefined;
  },
  async run(query, params = []) {
    if (query.includes("INSERT OR REPLACE INTO settings")) {
      this.settings[params[0]] = String(params[1]);
      return { changes: 1 };
    }
    if (query.includes("INSERT INTO status_incidents")) {
      const inc = {
        id: this.idSeq++,
        component: params[0],
        severity: params[1],
        title: params[2],
        message: params[3],
        started_at: params[4],
        status: "active",
        updated_at: params[5],
        created_at: new Date().toISOString()
      };
      this.incidents.push(inc);
      return { lastID: inc.id };
    }
    if (query.includes("UPDATE status_incidents")) {
      const id = params[params.length - 1];
      const inc = this.incidents.find(i => i.id === id);
      if (!inc) return { changes: 0 };
      if (query.includes("title = ?")) {
        inc.title = params[0];
        inc.message = params[1];
        inc.severity = params[2];
        inc.updated_at = params[3];
      } else if (query.includes("status = 'resolved'")) {
        inc.status = "resolved";
        inc.resolved_at = params[0];
        inc.message = params[1];
        inc.updated_at = params[2];
      }
      return { changes: 1 };
    }
    return { changes: 0 };
  },
  async all(query) {
    if (query.includes("FROM status_incidents WHERE status")) {
      return this.incidents.filter(i => i.status === "active");
    }
    if (query.includes("FROM status_incidents ORDER BY")) {
      return [...this.incidents].reverse();
    }
    if (query.includes("FROM status_checks")) {
      return [];
    }
    return [];
  }
};

async function run() {
  console.log("-> 1. Testing getStatusConfig default");
  const cfg1 = await getStatusConfig(db);
  assert.equal(cfg1.checkIntervalSeconds, 60);
  assert.equal(cfg1.outageThreshold, 3);

  console.log("-> 2. Testing updateStatusConfig valid");
  const updated = await updateStatusConfig(db, { checkIntervalSeconds: 120, outageThreshold: 5 });
  assert.equal(updated.checkIntervalSeconds, 120);
  assert.equal(updated.outageThreshold, 5);
  const cfg2 = await getStatusConfig(db);
  assert.equal(cfg2.checkIntervalSeconds, 120);
  assert.equal(cfg2.outageThreshold, 5);

  console.log("-> 3. Testing updateStatusConfig validation");
  await assert.rejects(async () => {
    await updateStatusConfig(db, { checkIntervalSeconds: 5 });
  }, /Интервал проверки/);

  await assert.rejects(async () => {
    await updateStatusConfig(db, { outageThreshold: 0 });
  }, /Порог сбоев/);

  console.log("-> 4. Testing createManualStatusIncident");
  const inc1 = await createManualStatusIncident(db, {
    component: "database",
    severity: "outage",
    title: "Плановые работы на БД",
    message: "Проводится регламентная оптимизация индексов."
  });
  assert.equal(inc1.component, "database");
  assert.equal(inc1.severity, "outage");
  assert.equal(inc1.title, "Плановые работы на БД");
  assert.equal(inc1.status, "active");

  console.log("-> 5. Testing updateStatusIncident");
  const updatedInc = await updateStatusIncident(db, inc1.id, {
    title: "Плановые работы на БД (фаза 2)",
    message: "Индексы перестроены, выполняется верификация.",
    severity: "degraded"
  });
  assert.equal(updatedInc.title, "Плановые работы на БД (фаза 2)");
  assert.equal(updatedInc.severity, "degraded");

  console.log("-> 6. Testing resolveStatusIncident");
  const resolved = await resolveStatusIncident(db, inc1.id, {
    message: "Работы успешно завершены, задержек не наблюдается."
  });
  assert.equal(resolved.status, "resolved");
  assert(resolved.resolvedAt || resolved.resolved_at);

  console.log("-> 7. Testing isolation of public overview");
  const pubOverview = await getStatusSummary(db);
  assert(pubOverview.overall);
  assert(Array.isArray(pubOverview.components));
  assert.equal(pubOverview.clinic_id, undefined);
  assert.equal(pubOverview.tenant, undefined);

  console.log("ALL STATUS ADMIN UNIT & INTEGRATION CHECKS PASSED!");
}

run().catch(err => {
  console.error("FAIL:", err);
  process.exit(1);
});
