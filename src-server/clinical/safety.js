import crypto from "node:crypto";

const RULE_VERSION = 1;
const DECISIONS = new Set(["acknowledged", "overridden"]);

function problem(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

function route(handler) {
  return async (req, res, next) => {
    try { await handler(req, res); } catch (error) { next(error); }
  };
}

function actor(req) {
  return {
    clinicId: req.currentUser.clinic_id,
    accountId: req.currentUser.account_id,
    membershipId: req.currentUser.id,
    subdomain: req.currentUser.subdomain,
  };
}

function requiredText(value, label, limit = 2000) {
  const normalized = String(value || "").trim();
  if (!normalized) throw problem(400, "invalid_input", `${label}: заполните поле`);
  return normalized.slice(0, limit);
}

function uuid(value, label) {
  const normalized = String(value || "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(normalized)) throw problem(400, "invalid_input", `${label}: некорректный ID`);
  return normalized;
}

function normalizedClinicalTerm(value) {
  return String(value || "").toLocaleLowerCase("ru-RU").replace(/ё/g, "е").replace(/[^a-zа-я0-9]+/gi, " ").trim();
}

function fingerprint(code, sources, facts) {
  const canonical = JSON.stringify({ code, version: RULE_VERSION, sources, facts });
  return crypto.createHash("sha256").update(canonical).digest("hex");
}

function warning(code, severity, title, explanation, sources, facts) {
  return { fingerprint: fingerprint(code, sources, facts), code, ruleVersion: RULE_VERSION, severity, title, explanation, sources, facts };
}

export async function initializeClinicalSafety(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS clinical_safety_decisions (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      episode_id TEXT NOT NULL REFERENCES clinical_episodes(id) ON DELETE RESTRICT,
      warning_fingerprint TEXT NOT NULL,
      warning_code TEXT NOT NULL,
      warning_snapshot_json TEXT NOT NULL,
      decision TEXT NOT NULL CHECK(decision IN ('acknowledged','overridden')),
      reason TEXT NOT NULL DEFAULT '',
      actor_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      actor_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id,episode_id,warning_fingerprint)
    );
    CREATE INDEX IF NOT EXISTS idx_clinical_safety_decisions_episode
      ON clinical_safety_decisions(clinic_id,episode_id,created_at);
    CREATE TRIGGER IF NOT EXISTS trg_clinical_safety_decisions_no_update
      BEFORE UPDATE ON clinical_safety_decisions BEGIN SELECT RAISE(ABORT,'clinical safety decisions are append-only'); END;
    CREATE TRIGGER IF NOT EXISTS trg_clinical_safety_decisions_no_delete
      BEFORE DELETE ON clinical_safety_decisions BEGIN SELECT RAISE(ABORT,'clinical safety decisions are append-only'); END;
    CREATE TRIGGER IF NOT EXISTS trg_clinical_safety_decisions_tenant_insert
      BEFORE INSERT ON clinical_safety_decisions
      WHEN NOT EXISTS (SELECT 1 FROM clinical_episodes e WHERE e.id=NEW.episode_id AND e.clinic_id=NEW.clinic_id)
        OR (NEW.actor_membership_id IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM memberships m WHERE m.id=NEW.actor_membership_id AND m.clinic_id=NEW.clinic_id
            AND (NEW.actor_account_id IS NULL OR m.account_id=NEW.actor_account_id)
        ))
      BEGIN SELECT RAISE(ABORT,'clinical safety tenant mismatch'); END;
  `);
}

async function episodeForRead(db, current, episodeId) {
  const episode = await db.get(`SELECT e.id,e.status,e.pet_id petId,a.subdomain,p.alias petName
    FROM clinical_episodes e JOIN clinic_appointments a ON a.id=e.appointment_id
    LEFT JOIN pets p ON p.id=e.pet_id AND p.clinic_id=e.clinic_id
    WHERE e.id=? AND e.clinic_id=? AND a.subdomain=?`, [uuid(episodeId, "Эпизод"), current.clinicId, current.subdomain]);
  if (!episode) throw problem(404, "episode_not_found", "Клинический эпизод не найден");
  if (!episode.petId) throw problem(409, "episode_without_patient", "В эпизоде не указан пациент");
  return episode;
}

async function safetySnapshot(db, current, episode) {
  const [conditions, medications, weights, criticalResults, decisions] = await Promise.all([
    db.all(`SELECT id,condition_type conditionType,name,details,updated_at updatedAt
      FROM pet_medical_conditions WHERE clinic_id=? AND pet_id=? AND status='active'
      ORDER BY condition_type,name,id`, [current.clinicId, episode.petId]),
    db.all(`SELECT mi.id,mi.medical_record_id medicalRecordId,mi.item_type itemType,mi.name,mi.details,
        mi.dosage,mi.frequency,mi.duration,mi.created_at createdAt
      FROM medical_record_items mi JOIN medical_records mr ON mr.id=mi.medical_record_id AND mr.clinic_id=mi.clinic_id
      WHERE mi.clinic_id=? AND mr.pet_id=? AND mi.status='active' AND mi.item_type IN ('prescription','medication')
      ORDER BY datetime(mi.created_at) DESC,mi.id DESC LIMIT 100`, [current.clinicId, episode.petId]),
    db.all(`SELECT id,weight,created_at recordedAt FROM medical_records
      WHERE clinic_id=? AND pet_id=? AND weight IS NOT NULL AND weight>0
      ORDER BY datetime(created_at) DESC,id DESC LIMIT 2`, [current.clinicId, episode.petId]),
    db.all(`SELECT lr.id reportId,lr.version,lr.verified_at verifiedAt,lres.id resultId,
        lres.analyte_code_snapshot analyteCode,lres.analyte_name_snapshot analyteName,
        lres.numeric_value numericValue,lres.text_value textValue,lres.unit_snapshot unit,lres.flag
      FROM laboratory_orders lo
      JOIN laboratory_order_tests lot ON lot.order_id=lo.id AND lot.clinic_id=lo.clinic_id
      JOIN laboratory_reports lr ON lr.order_test_id=lot.id AND lr.clinic_id=lot.clinic_id AND lr.status='final'
      JOIN laboratory_results lres ON lres.report_id=lr.id AND lres.clinic_id=lr.clinic_id AND lres.flag LIKE 'critical%'
      LEFT JOIN laboratory_report_acknowledgments la ON la.report_id=lr.id AND la.clinic_id=lr.clinic_id
      WHERE lo.clinic_id=? AND lo.pet_id=? AND lo.status!='cancelled' AND la.id IS NULL
      ORDER BY datetime(lr.verified_at) DESC,lres.id`, [current.clinicId, episode.petId]),
    db.all(`SELECT d.warning_fingerprint fingerprint,d.decision,d.reason,d.created_at createdAt,a.name actorName
      FROM clinical_safety_decisions d LEFT JOIN accounts a ON a.id=d.actor_account_id
      WHERE d.clinic_id=? AND d.episode_id=? ORDER BY datetime(d.created_at),d.id`, [current.clinicId, episode.id]),
  ]);

  const warnings = [];
  const allergies = conditions.filter((item) => item.conditionType === "allergy");
  for (const allergy of allergies) {
    const allergyTerm = normalizedClinicalTerm(allergy.name);
    if (allergyTerm.length < 3) continue;
    for (const medication of medications) {
      const medicationTerm = normalizedClinicalTerm(medication.name);
      if (!medicationTerm || !(medicationTerm.includes(allergyTerm) || allergyTerm.includes(medicationTerm))) continue;
      warnings.push(warning(
        "allergy_medication_name_match", "critical", "Возможный конфликт с аллергией",
        `Название активного препарата «${medication.name}» совпадает с зарегистрированной аллергией «${allergy.name}». Сверьте действующее вещество и реакцию до продолжения.`,
        [{ object: "pet_medical_condition", id: allergy.id, field: "name" }, { object: "medical_record_item", id: medication.id, field: "name" }],
        { allergy: allergy.name, medication: medication.name },
      ));
    }
  }

  for (const medication of medications) {
    const missing = [!String(medication.dosage || "").trim() && "доза", !String(medication.frequency || "").trim() && "кратность"].filter(Boolean);
    if (!missing.length) continue;
    warnings.push(warning(
      "medication_schedule_incomplete", "warning", "Неполное назначение препарата",
      `Для «${medication.name}» не заполнены: ${missing.join(", ")}. Уточните схему назначения.`,
      [{ object: "medical_record_item", id: medication.id, field: "dosage,frequency" }],
      { medication: medication.name, missing },
    ));
  }

  if (weights.length === 2) {
    const latest = Number(weights[0].weight), previous = Number(weights[1].weight);
    const percent = previous > 0 ? Math.round(Math.abs(latest - previous) * 1000 / previous) / 10 : 0;
    if (percent >= 10) warnings.push(warning(
      "weight_change_ge_10_percent", "warning", "Значимая динамика веса",
      `Вес изменился на ${percent.toLocaleString("ru-RU")}% между двумя последними измерениями (${previous} → ${latest} кг). Проверьте период, условия измерения и клиническую значимость.`,
      weights.map((item) => ({ object: "medical_record", id: item.id, field: "weight" })),
      { previousWeight: previous, latestWeight: latest, absolutePercent: percent, previousAt: weights[1].recordedAt, latestAt: weights[0].recordedAt },
    ));
  }

  for (const result of criticalResults) warnings.push(warning(
    "critical_laboratory_result_unacknowledged", "critical", "Критический лабораторный результат",
    `Результат «${result.analyteName}» помечен как ${result.flag} и ещё не имеет клинического ознакомления в лабораторном контуре.`,
    [{ object: "laboratory_report", id: result.reportId, field: "status" }, { object: "laboratory_result", id: result.resultId, field: "flag" }],
    { analyteCode: result.analyteCode, analyteName: result.analyteName, value: result.numericValue ?? result.textValue, unit: result.unit, flag: result.flag, reportVersion: result.version },
  ));

  const decisionByFingerprint = new Map(decisions.map((item) => [item.fingerprint, item]));
  return {
    patient: { id: episode.petId, name: episode.petName || "" },
    summary: { allergies, chronicConditions: conditions.filter((item) => item.conditionType === "chronic"), activeMedications: medications },
    warnings: warnings.map((item) => ({ ...item, decision: decisionByFingerprint.get(item.fingerprint) || null })),
    counts: {
      total: warnings.length,
      critical: warnings.filter((item) => item.severity === "critical").length,
      unresolved: warnings.filter((item) => !decisionByFingerprint.has(item.fingerprint)).length,
    },
  };
}

async function audit(db, req, action, episodeId, payload) {
  const current = actor(req);
  await db.run("INSERT INTO audit_log (clinic_id,account_id,membership_id,action,entity_type,entity_id,payload) VALUES (?,?,?,?,?,?,?)", [current.clinicId,current.accountId,current.membershipId,action,"clinical_safety_decision",episodeId,JSON.stringify(payload)]);
}

export function registerClinicalSafetyRoutes({ app, db, requirePermission }) {
  app.get("/api/clinical-episodes/:id/safety", ...requirePermission("clinical_safety.view"), route(async (req, res) => {
    const current = actor(req), episode = await episodeForRead(db, current, req.params.id);
    res.json({ ...(await safetySnapshot(db, current, episode)), capabilities: { canDecide: req.currentUser.permissions.includes("clinical_safety.acknowledge"), locked: episode.status !== "active" } });
  }));

  app.post("/api/clinical-episodes/:id/safety-decisions", ...requirePermission("clinical_safety.acknowledge"), route(async (req, res) => {
    const current = actor(req), episode = await episodeForRead(db, current, req.params.id);
    if (episode.status !== "active") throw problem(409, "clinical_safety_locked", "Решение можно зафиксировать только в активном клиническом эпизоде");
    const warningFingerprint = String(req.body.warningFingerprint || "").trim();
    const decision = String(req.body.decision || "").trim();
    if (!/^[a-f0-9]{64}$/.test(warningFingerprint) || !DECISIONS.has(decision)) throw problem(400, "invalid_input", "Некорректное решение по предупреждению");
    const reason = decision === "overridden" ? requiredText(req.body.reason, "Клиническая причина") : String(req.body.reason || "").trim().slice(0, 2000);
    const snapshot = await safetySnapshot(db, current, episode);
    const currentWarning = snapshot.warnings.find((item) => item.fingerprint === warningFingerprint);
    if (!currentWarning) throw problem(409, "clinical_warning_stale", "Предупреждение изменилось или больше не актуально. Обновите клиническую сводку");
    const id = crypto.randomUUID();
    try {
      await db.run(`INSERT INTO clinical_safety_decisions
        (id,clinic_id,episode_id,warning_fingerprint,warning_code,warning_snapshot_json,decision,reason,actor_account_id,actor_membership_id)
        VALUES (?,?,?,?,?,?,?,?,?,?)`, [id,current.clinicId,episode.id,warningFingerprint,currentWarning.code,JSON.stringify(currentWarning),decision,reason,current.accountId,current.membershipId]);
    } catch (error) {
      if (String(error?.message || "").includes("UNIQUE")) throw problem(409, "clinical_warning_already_decided", "Решение по этому предупреждению уже зафиксировано");
      throw error;
    }
    await audit(db, req, decision === "overridden" ? "clinical_safety_override" : "clinical_safety_acknowledge", episode.id, { decisionId: id, warningFingerprint, warningCode: currentWarning.code, reason });
    res.status(201).json({ id, warningFingerprint, decision, reason });
  }));
}
