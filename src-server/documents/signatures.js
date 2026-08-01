import crypto from "node:crypto";
import { withTransaction } from "../db/transactions.js";

const SOURCE_TYPES = new Set(["medical_record", "issued_document"]);
const PURPOSES = new Set(["author_approval", "clinical_correction", "document_issue"]);

function problem(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

function route(handler) {
  return async (req, res, next) => {
    try { await handler(req, res); } catch (error) { next(error); }
  };
}

function canonicalize(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalize(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function sha256(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function parseSource(sourceType, sourceId) {
  if (!SOURCE_TYPES.has(sourceType)) throw problem(400, "invalid_document_source", "Некорректный тип документа");
  const id = Number(sourceId);
  if (!Number.isSafeInteger(id) || id <= 0) throw problem(400, "invalid_document_id", "Некорректный ID документа");
  return { sourceType, sourceId: String(id), numericId: id };
}

async function buildMedicalSnapshot(connection, clinicId, id) {
  const record = await connection.get(
    `SELECT m.id,m.clinic_id clinicId,m.client_id clientId,m.pet_id petId,m.admission_id appointmentId,
      m.episode_id episodeId,m.invoice_id invoiceId,m.doctor_name doctorName,m.complaint,m.diagnosis,
      m.description,m.recommendation,m.weight,m.temperature,m.record_type recordType,m.status,
      m.created_at createdAt,m.completed_at completedAt,p.alias petName,c.full_name clientName
     FROM medical_records m JOIN pets p ON p.id=m.pet_id AND p.clinic_id=m.clinic_id
     JOIN clients c ON c.id=m.client_id AND c.clinic_id=m.clinic_id
     WHERE m.clinic_id=? AND m.id=?`,
    [clinicId, id],
  );
  if (!record) throw problem(404, "medical_record_not_found", "Медицинская запись не найдена");
  if (record.status !== "completed") throw problem(409, "medical_record_not_final", "Подписываемая версия создаётся только для завершённой медкарты");
  const [items, diagnoses, addenda, attachments] = await Promise.all([
    connection.all(`SELECT id,item_type itemType,name,details,dosage,frequency,duration,status,created_at createdAt
      FROM medical_record_items WHERE clinic_id=? AND medical_record_id=? ORDER BY id`, [clinicId, id]),
    connection.all(`SELECT id,diagnosis_code_snapshot code,diagnosis_label_snapshot label,diagnosis_status status,
      clinical_note clinicalNote,created_at createdAt,confirmed_at confirmedAt
      FROM medical_record_diagnoses WHERE clinic_id=? AND medical_record_id=? ORDER BY created_at,id`, [clinicId, id]),
    connection.all(`SELECT ma.id,ma.content,ma.created_at createdAt,a.name authorName
      FROM medical_record_addenda ma LEFT JOIN accounts a ON a.id=ma.created_by_account_id
      WHERE ma.clinic_id=? AND ma.medical_record_id=? ORDER BY ma.created_at,ma.id`, [clinicId, id]),
    connection.all(`SELECT id,file_name fileName,mime_type mimeType,size_bytes sizeBytes,data_url dataUrl,created_at createdAt
      FROM medical_record_attachments WHERE clinic_id=? AND medical_record_id=? ORDER BY id`, [clinicId, id]),
  ]);
  return {
    schema: "heew.medical-record.signed.v1",
    record,
    items,
    diagnoses,
    addenda,
    attachments: attachments.map(({ dataUrl, ...item }) => ({ ...item, contentHash: sha256(String(dataUrl || "")) })),
  };
}

async function buildIssuedSnapshot(connection, clinicId, id) {
  const document = await connection.get(
    `SELECT d.id,d.clinic_id clinicId,d.template_id templateId,d.template_version templateVersion,
      d.client_id clientId,d.pet_id petId,d.form_type formType,d.title,d.format,d.rendered_html renderedHtml,
      d.rendered_docx_base64 renderedDocxBase64,d.variables_json variablesJson,d.content_hash payloadHash,
      d.issued_at issuedAt,c.full_name clientName,p.alias petName
     FROM issued_documents d LEFT JOIN clients c ON c.id=d.client_id AND c.clinic_id=d.clinic_id
     LEFT JOIN pets p ON p.id=d.pet_id AND p.clinic_id=d.clinic_id WHERE d.clinic_id=? AND d.id=?`,
    [clinicId, id],
  );
  if (!document) throw problem(404, "issued_document_not_found", "Выданный документ не найден");
  let variables = {};
  try { variables = JSON.parse(document.variablesJson || "{}"); } catch { variables = {}; }
  delete document.variablesJson;
  return { schema: "heew.issued-document.signed.v1", document: { ...document, variables } };
}

async function buildSnapshot(connection, clinicId, sourceType, numericId) {
  return sourceType === "medical_record"
    ? buildMedicalSnapshot(connection, clinicId, numericId)
    : buildIssuedSnapshot(connection, clinicId, numericId);
}

async function roleSnapshot(connection, clinicId, membershipId) {
  const rows = await connection.all(
    `SELECT cr.code,cr.name FROM membership_role_assignments mra
     JOIN clinic_roles cr ON cr.id=mra.role_id AND cr.clinic_id=?
     WHERE mra.membership_id=? AND cr.status='active' ORDER BY cr.code`,
    [clinicId, membershipId],
  );
  return rows.map((row) => ({ code: row.code, name: row.name }));
}

async function signerSnapshot(connection, req) {
  const row = await connection.get(
    `SELECT a.id accountId,a.name,a.email,m.id membershipId,m.username,m.role legacyRole
     FROM memberships m JOIN accounts a ON a.id=m.account_id
     WHERE m.id=? AND m.account_id=? AND m.clinic_id=? AND m.is_banned=0 AND a.is_banned=0`,
    [req.currentUser.id, req.currentUser.account_id, req.currentUser.clinic_id],
  );
  if (!row) throw problem(403, "signer_unavailable", "Профиль подписанта недоступен");
  return { ...row, roles: await roleSnapshot(connection, req.currentUser.clinic_id, req.currentUser.id) };
}

async function audit(connection, req, action, entityId, payload) {
  await connection.run(
    "INSERT INTO audit_log (clinic_id,account_id,membership_id,action,entity_type,entity_id,payload) VALUES (?,?,?,?,?,?,?)",
    [req.currentUser.clinic_id, req.currentUser.account_id, req.currentUser.id, action, "legal_document_version", entityId, JSON.stringify(payload)],
  );
}

export async function initializeDocumentSignatures(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS legal_document_versions (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      source_type TEXT NOT NULL CHECK(source_type IN ('medical_record','issued_document')),
      source_id TEXT NOT NULL,
      version_number INTEGER NOT NULL CHECK(version_number > 0),
      previous_version_id TEXT REFERENCES legal_document_versions(id) ON DELETE RESTRICT,
      version_kind TEXT NOT NULL CHECK(version_kind IN ('final','correction')),
      correction_reason TEXT NOT NULL DEFAULT '',
      snapshot_json TEXT NOT NULL,
      snapshot_hash TEXT NOT NULL CHECK(length(snapshot_hash)=64),
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      UNIQUE(clinic_id,source_type,source_id,version_number)
    );
    CREATE INDEX IF NOT EXISTS idx_legal_document_source ON legal_document_versions(clinic_id,source_type,source_id,version_number DESC);
    CREATE TABLE IF NOT EXISTS legal_document_signatures (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      version_id TEXT NOT NULL REFERENCES legal_document_versions(id) ON DELETE RESTRICT,
      signer_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      signer_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,
      signer_snapshot_json TEXT NOT NULL,
      method TEXT NOT NULL CHECK(method='authenticated_session_password'),
      purpose TEXT NOT NULL CHECK(purpose IN ('author_approval','clinical_correction','document_issue')),
      signed_at TEXT NOT NULL,
      signature_proof TEXT NOT NULL CHECK(length(signature_proof)=64),
      UNIQUE(version_id,signer_membership_id,purpose)
    );
    CREATE INDEX IF NOT EXISTS idx_legal_signature_version ON legal_document_signatures(clinic_id,version_id,signed_at);
    CREATE TRIGGER IF NOT EXISTS trg_legal_versions_no_update BEFORE UPDATE ON legal_document_versions BEGIN SELECT RAISE(ABORT,'legal document versions are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_legal_versions_no_delete BEFORE DELETE ON legal_document_versions BEGIN SELECT RAISE(ABORT,'legal document versions are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_legal_signatures_no_update BEFORE UPDATE ON legal_document_signatures BEGIN SELECT RAISE(ABORT,'legal document signatures are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_legal_signatures_no_delete BEFORE DELETE ON legal_document_signatures BEGIN SELECT RAISE(ABORT,'legal document signatures are immutable'); END;
  `);
}

export function createDocumentSignatureService(db) {
  async function createVersion({ connection = db, clinicId, sourceType, sourceId, accountId = null, correctionReason = "" }) {
    const source = parseSource(sourceType, sourceId);
    const snapshot = await buildSnapshot(connection, clinicId, source.sourceType, source.numericId);
    const snapshotJson = canonicalize(snapshot);
    const latest = await connection.get(
      `SELECT id,version_number versionNumber,snapshot_hash snapshotHash FROM legal_document_versions
       WHERE clinic_id=? AND source_type=? AND source_id=? ORDER BY version_number DESC LIMIT 1`,
      [clinicId, source.sourceType, source.sourceId],
    );
    const snapshotHash = sha256(snapshotJson);
    if (latest?.snapshotHash === snapshotHash) return { id: latest.id, versionNumber: latest.versionNumber, snapshotHash, replayed: true };
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    await connection.run(
      `INSERT INTO legal_document_versions
       (id,clinic_id,source_type,source_id,version_number,previous_version_id,version_kind,correction_reason,snapshot_json,snapshot_hash,created_by_account_id,created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, clinicId, source.sourceType, source.sourceId, Number(latest?.versionNumber || 0) + 1, latest?.id || null,
        latest ? "correction" : "final", latest ? String(correctionReason || "Новая неизменяемая версия").trim().slice(0, 1000) : "",
        snapshotJson, snapshotHash, accountId, createdAt],
    );
    return { id, versionNumber: Number(latest?.versionNumber || 0) + 1, snapshotHash, replayed: false };
  }

  async function ensureVersion({ connection = db, clinicId, sourceType, sourceId, accountId = null }) {
    const source = parseSource(sourceType, sourceId);
    const latest = await connection.get(
      `SELECT id,version_number versionNumber,snapshot_hash snapshotHash FROM legal_document_versions
       WHERE clinic_id=? AND source_type=? AND source_id=? ORDER BY version_number DESC LIMIT 1`,
      [clinicId, source.sourceType, source.sourceId],
    );
    return latest || createVersion({ connection, clinicId, sourceType, sourceId, accountId });
  }

  async function envelope(clinicId, sourceType, sourceId) {
    const source = parseSource(sourceType, sourceId);
    const versions = await db.all(
      `SELECT v.id,v.version_number versionNumber,v.previous_version_id previousVersionId,v.version_kind versionKind,
       v.correction_reason correctionReason,v.snapshot_json snapshotJson,v.snapshot_hash snapshotHash,v.created_at createdAt,
       a.name createdBy FROM legal_document_versions v LEFT JOIN accounts a ON a.id=v.created_by_account_id
       WHERE v.clinic_id=? AND v.source_type=? AND v.source_id=? ORDER BY v.version_number DESC`,
      [clinicId, source.sourceType, source.sourceId],
    );
    const result = [];
    for (const version of versions) {
      const signatures = await db.all(
        `SELECT id,signer_snapshot_json signerSnapshotJson,method,purpose,signed_at signedAt,signature_proof signatureProof
         FROM legal_document_signatures WHERE clinic_id=? AND version_id=? ORDER BY signed_at,id`,
        [clinicId, version.id],
      );
      const snapshotHashActual = sha256(version.snapshotJson);
      const mappedSignatures = signatures.map((signature) => {
        let signer = {};
        try { signer = JSON.parse(signature.signerSnapshotJson); } catch { signer = {}; }
        const expectedProof = sha256(canonicalize({ method: signature.method, purpose: signature.purpose, signedAt: signature.signedAt, signer, versionHash: version.snapshotHash }));
        return { id: signature.id, signer, method: signature.method, purpose: signature.purpose, signedAt: signature.signedAt,
          signatureProof: signature.signatureProof, integrity: expectedProof === signature.signatureProof ? "valid" : "invalid" };
      });
      let snapshot = null;
      try { snapshot = JSON.parse(version.snapshotJson); } catch { snapshot = null; }
      result.push({ id: version.id, versionNumber: version.versionNumber, previousVersionId: version.previousVersionId,
        versionKind: version.versionKind, correctionReason: version.correctionReason, snapshotHash: version.snapshotHash,
        createdAt: version.createdAt, createdBy: version.createdBy, snapshot, signatures: mappedSignatures,
        integrity: snapshotHashActual === version.snapshotHash && mappedSignatures.every((item) => item.integrity === "valid") ? "valid" : "invalid" });
    }
    return { sourceType: source.sourceType, sourceId: source.sourceId, integrity: result.every((item) => item.integrity === "valid") ? "valid" : "invalid", versions: result };
  }

  return { createVersion, ensureVersion, envelope };
}

export async function backfillDocumentSignatures(db, service) {
  for (const row of await db.all("SELECT clinic_id clinicId,id,author_account_id accountId FROM medical_records WHERE status='completed' ORDER BY id")) {
    await service.ensureVersion({ clinicId: row.clinicId, sourceType: "medical_record", sourceId: row.id, accountId: row.accountId });
  }
  for (const row of await db.all("SELECT clinic_id clinicId,id,issued_by_account_id accountId FROM issued_documents ORDER BY id")) {
    await service.ensureVersion({ clinicId: row.clinicId, sourceType: "issued_document", sourceId: row.id, accountId: row.accountId });
  }
}

export function registerDocumentSignatureRoutes({ app, db, service, requirePermission, verifyPassword }) {
  async function assertSourcePermission(req, sourceType) {
    const permission = sourceType === "medical_record" ? "medical_records.view" : "clients.view";
    if (!req.currentUser.permissions.includes(permission)) throw problem(403, "permission_denied", "Нет доступа к исходному документу");
  }

  app.get("/api/legal-documents/:sourceType/:sourceId", ...requirePermission("document_signatures.view"), route(async (req, res) => {
    const source = parseSource(req.params.sourceType, req.params.sourceId);
    await assertSourcePermission(req, source.sourceType);
    await service.ensureVersion({ clinicId: req.currentUser.clinic_id, sourceType: source.sourceType, sourceId: source.sourceId, accountId: req.currentUser.account_id });
    res.json(await service.envelope(req.currentUser.clinic_id, source.sourceType, source.sourceId));
  }));

  app.post("/api/legal-documents/:sourceType/:sourceId/sign", ...requirePermission("document_signatures.sign"), route(async (req, res) => {
    const source = parseSource(req.params.sourceType, req.params.sourceId);
    await assertSourcePermission(req, source.sourceType);
    const purpose = String(req.body.purpose || "");
    if (!PURPOSES.has(purpose)) throw problem(400, "invalid_signature_purpose", "Укажите назначение подписи");
    if (req.body.confirmed !== true) throw problem(400, "signature_confirmation_required", "Подтвердите осознанное подписание неизменяемой версии");
    const password = String(req.body.password || "");
    const account = await db.get("SELECT id,password_hash FROM accounts WHERE id=? AND is_banned=0", [req.currentUser.account_id]);
    if (!account || !password || !await verifyPassword(account, password)) throw problem(401, "signature_credential_invalid", "Пароль не подтверждён");
    const signed = await withTransaction(db, async (tx) => {
      const latest = await service.ensureVersion({ connection: tx, clinicId: req.currentUser.clinic_id, sourceType: source.sourceType, sourceId: source.sourceId, accountId: req.currentUser.account_id });
      const signer = await signerSnapshot(tx, req);
      const method = "authenticated_session_password";
      const signedAt = new Date().toISOString();
      const signatureProof = sha256(canonicalize({ method, purpose, signedAt, signer, versionHash: latest.snapshotHash }));
      const id = crypto.randomUUID();
      try {
        await tx.run(`INSERT INTO legal_document_signatures
          (id,clinic_id,version_id,signer_account_id,signer_membership_id,signer_snapshot_json,method,purpose,signed_at,signature_proof)
          VALUES (?,?,?,?,?,?,?,?,?,?)`, [id, req.currentUser.clinic_id, latest.id, req.currentUser.account_id, req.currentUser.id,
          canonicalize(signer), method, purpose, signedAt, signatureProof]);
      } catch (error) {
        if (String(error.message || "").includes("UNIQUE")) throw problem(409, "signature_already_exists", "Эта версия уже подписана вами с указанным назначением");
        throw error;
      }
      await audit(tx, req, "sign", latest.id, { sourceType: source.sourceType, sourceId: source.sourceId, purpose, method, snapshotHash: latest.snapshotHash, signatureId: id });
      return { id, versionId: latest.id, signedAt, signatureProof };
    });
    res.status(201).json({ signature: signed, envelope: await service.envelope(req.currentUser.clinic_id, source.sourceType, source.sourceId) });
  }));

  app.get("/api/legal-documents/:sourceType/:sourceId/export", ...requirePermission("document_signatures.view"), route(async (req, res) => {
    const source = parseSource(req.params.sourceType, req.params.sourceId);
    await assertSourcePermission(req, source.sourceType);
    const envelope = await service.envelope(req.currentUser.clinic_id, source.sourceType, source.sourceId);
    if (!envelope.versions.length) throw problem(404, "signed_version_not_found", "Неизменяемая версия не найдена");
    await audit(db, req, "export", envelope.versions[0].id, { sourceType: source.sourceType, sourceId: source.sourceId, integrity: envelope.integrity });
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename=heew-${source.sourceType}-${source.sourceId}-verified.json`);
    res.send(JSON.stringify({ exportedAt: new Date().toISOString(), verification: { algorithm: "SHA-256", status: envelope.integrity }, ...envelope }, null, 2));
  }));
}

export const documentSignatureInternals = { canonicalize, sha256 };
