import { Router } from "express";
import express from "express";
import { augmentServerClient } from "../db/client-augment.js";
import {
  registerFile,
  getFileMetadata,
  getFileBinary,
  listEntityFiles,
  deleteFile,
  createFileSignedUrl,
  updateFileScanStatus,
  applyLegalHold,
  releaseLegalHold,
  verifyFileSignedUrl,
} from "./file-metadata-service.js";

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
const QUOTA_BYTES = 10 * 1024 * 1024 * 1024;
const MAX_NAME_LENGTH = 255;
const MAX_ENTITY_ID_LENGTH = 80;
const VALID_RETENTION_CLASSES = ["medical", "financial", "operational", "ephemeral"];
const VALID_SCAN_STATUSES = ["clean", "pending", "infected", "quarantined"];

function toMeta(row) {
  return {
    id: row.id,
    fileName: row.file_name ?? row.fileName ?? "file",
    mimeType: row.mime_type ?? row.mimeType ?? "application/octet-stream",
    sizeBytes: Number(row.size_bytes ?? row.sizeBytes ?? 0),
    sha256: row.sha256,
    scanStatus: row.scan_status ?? row.scanStatus ?? "clean",
    quarantineReason: row.quarantine_reason ?? row.quarantineReason ?? "",
    linkedEntityType: row.linked_entity_type ?? row.linkedEntityType ?? "general",
    linkedEntityId: row.linked_entity_id ?? row.linkedEntityId ?? "",
    isEncrypted: Boolean(row.is_encrypted ?? row.isEncrypted),
    retentionClass: row.retention_class ?? row.retentionClass ?? "operational",
    retentionUntil: row.retention_until ?? row.retentionUntil ?? null,
    isLegalHold: Boolean(row.is_legal_hold ?? row.isLegalHold),
    legalHoldReason: row.legal_hold_reason ?? row.legalHoldReason ?? "",
    createdAt: row.created_at ?? row.createdAt ?? null,
  };
}

function mapStorageError(err) {
  const message = String(err?.message || "");
  if (message.includes("not found or access denied")) {
    err.status = 404;
  } else if (
    message.includes("quarantine") ||
    message.includes("legal hold") ||
    message.includes("quota exceeded")
  ) {
    err.status = 409;
  } else if (
    message.includes("limit exceeded") ||
    message.includes("executable") ||
    message.includes("empty") ||
    message.includes("Invalid") ||
    message.includes("prohibited")
  ) {
    err.status = 400;
  }
  return err;
}

export function createFileRouter({ db, driver, requirePermission }) {
  const router = Router();
  const fileDb = augmentServerClient(db);
  const canView = requirePermission("files.view");
  const canManage = requirePermission("files.manage");

  router.get("/", canView, async (req, res, next) => {
    try {
      const clinicId = req.currentUser.clinic_id;
      const { linkedEntityType, linkedEntityId } = req.query;
      let files;
      if (linkedEntityType && linkedEntityId) {
        files = await listEntityFiles({
          client: fileDb,
          clinicId,
          linkedEntityType: String(linkedEntityType).slice(0, 60),
          linkedEntityId: String(linkedEntityId).slice(0, MAX_ENTITY_ID_LENGTH),
        });
      } else {
        files = await fileDb.all(
          `SELECT id, clinic_id, storage_key, file_name, mime_type, size_bytes, sha256, storage_driver, scan_status,
                  quarantine_reason, linked_entity_type, linked_entity_id, is_encrypted, encryption_algo,
                  retention_class, retention_until, is_legal_hold, legal_hold_reason, created_at
           FROM file_metadata WHERE clinic_id = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 100`,
          [clinicId]
        );
      }
      res.json({ files: files.map(toMeta) });
    } catch (err) {
      next(mapStorageError(err));
    }
  });

  router.post("/", canManage, express.raw({ type: () => true, limit: "55mb" }), async (req, res, next) => {
    try {
      const clinicId = req.currentUser.clinic_id;
      const fileBuffer = req.body;
      if (!Buffer.isBuffer(fileBuffer) || fileBuffer.length === 0) {
        return res.status(400).json({ error: "Пустой файл. Передайте содержимое в теле запроса." });
      }

      const fileName = String(req.headers["x-file-name"] || "file").slice(0, MAX_NAME_LENGTH);
      const mimeType = String(req.headers["content-type"] || "application/octet-stream").slice(0, 120);
      const linkedEntityType = String(req.headers["x-linked-entity-type"] || "general").slice(0, 60);
      const linkedEntityId = String(req.headers["x-linked-entity-id"] || "").slice(0, MAX_ENTITY_ID_LENGTH);
      const rawRetention = String(req.headers["x-retention-class"] || "operational");
      const retentionClass = VALID_RETENTION_CLASSES.includes(rawRetention) ? rawRetention : "operational";

      const meta = await registerFile({
        client: fileDb,
        clinicId,
        fileBuffer,
        fileName,
        mimeType,
        linkedEntityType,
        linkedEntityId,
        createdByAccountId: req.currentUser.account_id,
        driver,
        encrypt: true,
        maxSizeBytes: MAX_UPLOAD_BYTES,
        maxQuotaBytes: QUOTA_BYTES,
        retentionClass,
      });

      res.status(201).json({ file: toMeta(meta) });
    } catch (err) {
      next(mapStorageError(err));
    }
  });

  router.get("/:id", canView, async (req, res, next) => {
    try {
      const clinicId = req.currentUser.clinic_id;
      const meta = await getFileMetadata({ client: fileDb, clinicId, fileId: Number(req.params.id) });
      if (!meta) return res.status(404).json({ error: "Файл не найден" });
      res.json({ file: toMeta(meta) });
    } catch (err) {
      next(mapStorageError(err));
    }
  });

  router.get("/:id/download", canView, async (req, res, next) => {
    try {
      const clinicId = req.currentUser.clinic_id;
      const fileId = Number(req.params.id);
      const result = await getFileBinary({ client: fileDb, clinicId, fileId, driver });
      res.setHeader("Content-Type", result.metadata.mime_type || "application/octet-stream");
      res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(result.metadata.file_name || "file")}`);
      res.setHeader("Content-Length", result.buffer.length);
      res.send(result.buffer);
    } catch (err) {
      next(mapStorageError(err));
    }
  });

  router.get("/:id/signed-url", canView, async (req, res, next) => {
    try {
      const clinicId = req.currentUser.clinic_id;
      const fileId = Number(req.params.id);
      const expiresInSeconds = Math.min(Math.max(Number(req.query.expires) || 900, 60), 86400);
      const url = await createFileSignedUrl({
        client: fileDb,
        clinicId,
        fileId,
        action: "download",
        expiresInSeconds,
      });
      res.json(url);
    } catch (err) {
      next(mapStorageError(err));
    }
  });

  router.delete("/:id", canManage, async (req, res, next) => {
    try {
      const clinicId = req.currentUser.clinic_id;
      const deleted = await deleteFile({ client: fileDb, clinicId, fileId: Number(req.params.id), driver });
      if (!deleted) return res.status(404).json({ error: "Файл не найден" });
      res.json({ success: true });
    } catch (err) {
      next(mapStorageError(err));
    }
  });

  router.post("/:id/scan-status", canManage, async (req, res, next) => {
    try {
      const clinicId = req.currentUser.clinic_id;
      const scanStatus = String(req.body?.scanStatus || "");
      if (!VALID_SCAN_STATUSES.includes(scanStatus)) {
        return res.status(400).json({ error: "Недопустимый статус проверки." });
      }
      const quarantineReason = String(req.body?.quarantineReason || "").slice(0, 500);
      await updateFileScanStatus({ client: fileDb, clinicId, fileId: Number(req.params.id), scanStatus, quarantineReason });
      res.json({ success: true });
    } catch (err) {
      next(mapStorageError(err));
    }
  });

  router.post("/:id/legal-hold", canManage, async (req, res, next) => {
    try {
      const clinicId = req.currentUser.clinic_id;
      const fileId = Number(req.params.id);
      const action = String(req.body?.action || "");
      if (action === "apply") {
        const reason = String(req.body?.reason || "").slice(0, 500);
        if (!reason) return res.status(400).json({ error: "Укажите причину правового моратория." });
        await applyLegalHold({ client: fileDb, clinicId, fileId, reason, accountId: req.currentUser.account_id });
      } else if (action === "release") {
        await releaseLegalHold({ client: fileDb, clinicId, fileId, accountId: req.currentUser.account_id });
      } else {
        return res.status(400).json({ error: "Допустимы действия apply или release." });
      }
      res.json({ success: true });
    } catch (err) {
      next(mapStorageError(err));
    }
  });

  return router;
}

export function createSignedDownloadHandler({ db, driver }) {
  const fileDb = augmentServerClient(db);
  return async (req, res, next) => {
    try {
      const clinicId = req.query.clinicId;
      const fileId = req.query.fileId;
      const storageKey = req.query.key;
      const action = req.query.action;
      const expires = req.query.expires;
      const signature = req.query.sig;

      const verified = await verifyFileSignedUrl({
        clinicId,
        fileId,
        storageKey,
        action,
        expires,
        signature,
      });
      if (!verified || !verified.valid) {
        return res.status(403).json({ error: "Недействительная или истёкшая ссылка на файл." });
      }

      const result = await getFileBinary({ client: fileDb, clinicId: Number(clinicId), fileId: Number(fileId), driver });
      res.setHeader("Content-Type", result.metadata.mime_type || "application/octet-stream");
      res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(result.metadata.file_name || "file")}`);
      res.setHeader("Content-Length", result.buffer.length);
      res.send(result.buffer);
    } catch (err) {
      next(mapStorageError(err));
    }
  };
}