import { withTransaction } from "../db/transactions.js";
import { uninstallExtensionDeclarations } from "./extension-declarations-service.js";

function problem(status, code, message) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

function parseJson(text, fallback = {}) {
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

async function tableExists(db, name) {
  const row = await db.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?", [name]);
  return Boolean(row);
}

function declaredObjectCodes(manifest) {
  const decls = manifest?.declarations || {};
  const arr = Array.isArray(decls.customObjects) ? decls.customObjects : [];
  return arr.map((o) => o?.code).filter((c) => typeof c === "string" && c.length > 0);
}

async function count(db, table, where, params) {
  if (!(await tableExists(db, table))) return 0;
  const row = await db.get(`SELECT COUNT(*) AS cnt FROM ${table} WHERE ${where}`, params);
  return Number(row?.cnt) || 0;
}

/**
 * Отчет о последствиях полного удаления пакета расширения из каталога платформы.
 * Ничего не меняет, только считает связанные строки.
 */
export async function getExtensionPurgeImpact(db, extensionId) {
  if (!extensionId || typeof extensionId !== "string") {
    throw problem(400, "invalid_extension_id", "Не указан идентификатор расширения");
  }
  const pkg = await db.get("SELECT * FROM platform_extensions WHERE id = ?", [extensionId]);
  if (!pkg) {
    throw problem(404, "extension_not_found", `Расширение «${extensionId}» не найдено в каталоге платформы`);
  }
  const manifest = parseJson(pkg.manifest_json);
  const versions = await count(db, "platform_extension_versions", "extension_id = ?", [extensionId]);
  const installs = await db.all("SELECT clinic_id, version, status FROM clinic_extensions WHERE extension_id = ?", [extensionId]);

  const perClinicTables = [
    ["clinic_extension_resources", "extension_id = ?"],
    ["clinic_extension_storage", "extension_id = ?"],
    ["clinic_extension_secrets", "extension_id = ?"],
    ["clinic_extension_oauth_connections", "extension_id = ?"],
    ["clinic_extension_oauth_states", "extension_id = ?"],
    ["clinic_extension_function_runs", "extension_id = ?"],
    ["clinic_extension_migrations", "extension_id = ?"],
  ];
  const perClinicCounts = {};
  for (const [table, where] of perClinicTables) {
    perClinicCounts[table] = await count(db, table, where, [extensionId]);
  }

  const codes = declaredObjectCodes(manifest);
  const declaredObjects = [];
  for (const code of codes) {
    const defs = (await tableExists(db, "object_definitions"))
      ? await db.all("SELECT clinic_id FROM object_definitions WHERE code = ?", [code])
      : [];
    let records = 0;
    if (await tableExists(db, "custom_object_records")) {
      for (const d of defs) {
        const objDef = await db.get("SELECT id FROM object_definitions WHERE clinic_id = ? AND code = ?", [d.clinic_id, code]);
        if (objDef) {
          records += await count(db, "custom_object_records", "clinic_id = ? AND object_definition_id = ?", [d.clinic_id, objDef.id]);
        }
      }
    }
    declaredObjects.push({ code, definitionClinics: defs.length, recordCount: records });
  }

  let oauthClients = 0;
  if (await tableExists(db, "oauth_clients")) {
    oauthClients = await count(db, "oauth_clients", "client_id = ? OR name = ?", [extensionId, extensionId]);
  }

  return {
    extensionId,
    version: pkg.version,
    reviewStatus: pkg.review_status || null,
    versions,
    installs,
    installCount: installs.length,
    perClinicCounts,
    declaredObjects,
    oauthClients,
  };
}

/**
 * Полное удаление пакета расширения из каталога платформы.
 * Безопасный порядок: деактивация деклараций в клиниках -> удаление операционных строк
 * клиник -> удаление версий и пакета -> чистка OAuth-клиентов. Все в одной транзакции.
 * Определения объектов/полей/связей/представлений и записи НЕ удаляются физически:
 * их защищает DB-триггер Zero-Data-Loss, они остаются деактивированными.
 * Флаг deleteData управляет удалением операционных данных расширения
 * (хранилище KV, секреты, OAuth-подключения, запуски функций, миграции).
 */
export async function purgePlatformExtension(db, { extensionId, confirm = false, deleteData = false, actor = null }) {
  if (!extensionId || typeof extensionId !== "string") {
    throw problem(400, "invalid_extension_id", "Не указан идентификатор расширения");
  }
  if (confirm !== true) {
    throw problem(400, "confirm_required", "Полное удаление расширения требует явного подтверждения (confirm: true)");
  }

  return withTransaction(db, async () => {
    const impact = await getExtensionPurgeImpact(db, extensionId);
    const manifestRow = await db.get("SELECT manifest_json FROM platform_extensions WHERE id = ?", [extensionId]);
    const manifest = parseJson(manifestRow?.manifest_json);
    const codes = declaredObjectCodes(manifest);

    const clinicIds = new Set(impact.installs.map((i) => i.clinic_id));
    if (await tableExists(db, "clinic_extension_resources")) {
      const extra = await db.all("SELECT DISTINCT clinic_id FROM clinic_extension_resources WHERE extension_id = ?", [extensionId]);
      for (const r of extra) clinicIds.add(r.clinic_id);
    }

    let uninstalledClinics = 0;
    let preservedRecords = 0;
    let preservedDefinitions = 0;

    for (const clinicId of clinicIds) {
      try {
        await uninstallExtensionDeclarations(db, { clinicId, extensionId });
        uninstalledClinics += 1;
      } catch {
        // Нетracked-ресурсов или уже деактивировано — продолжаем чистку строк
      }

      // Деактивируем все трекаемые определения независимо от их статуса
      // (трекер мог остаться в deactivated, а определение — в active после переустановки).
      // UPDATE разрешен триггерами Zero-Data-Loss, DELETE запрещен.
      const trackedAll = (await tableExists(db, "clinic_extension_resources"))
        ? await db.all(
            `SELECT resource_type, resource_id FROM clinic_extension_resources
             WHERE clinic_id = ? AND extension_id = ?`,
            [clinicId, extensionId]
          )
        : [];
      for (const t of trackedAll) {
        try {
          if (t.resource_type === "workflow" && (await tableExists(db, "workflow_definitions"))) {
            await db.run("UPDATE workflow_definitions SET status = 'deactivated', updated_at = CURRENT_TIMESTAMP WHERE clinic_id = ? AND id = ?", [clinicId, t.resource_id]);
          } else if (t.resource_type === "view" && (await tableExists(db, "view_definitions"))) {
            await db.run("UPDATE view_definitions SET status = 'deactivated', updated_at = CURRENT_TIMESTAMP WHERE clinic_id = ? AND id = ?", [clinicId, t.resource_id]);
          } else if (t.resource_type === "layout" && (await tableExists(db, "layout_definitions"))) {
            await db.run("UPDATE layout_definitions SET status = 'deactivated', updated_at = CURRENT_TIMESTAMP WHERE clinic_id = ? AND id = ?", [clinicId, t.resource_id]);
          } else if (t.resource_type === "relation" && (await tableExists(db, "relation_definitions"))) {
            await db.run("UPDATE relation_definitions SET status = 'deactivated' WHERE clinic_id = ? AND id = ?", [clinicId, t.resource_id]);
          } else if (t.resource_type === "field" && (await tableExists(db, "field_definitions"))) {
            await db.run("UPDATE field_definitions SET status = 'deactivated' WHERE clinic_id = ? AND id = ? AND is_protected = 0", [clinicId, t.resource_id]);
          } else if (t.resource_type === "object" && (await tableExists(db, "object_definitions"))) {
            const oid = t.resource_id;
            await db.run("UPDATE object_definitions SET status = 'deactivated', updated_at = CURRENT_TIMESTAMP WHERE clinic_id = ? AND id = ? AND is_protected = 0", [clinicId, oid]);
            await db.run("UPDATE field_definitions SET status = 'deactivated' WHERE clinic_id = ? AND object_definition_id = ? AND is_protected = 0", [clinicId, oid]);
          }
        } catch {
          // Строка уже отсутствует — не блокируем purge
        }
      }
      if (await tableExists(db, "clinic_extension_oauth_connections")) {
        try {
          await db.run("UPDATE clinic_extension_oauth_connections SET status = 'revoked', updated_at = CURRENT_TIMESTAMP WHERE clinic_id = ? AND extension_id = ?", [clinicId, extensionId]);
        } catch { /* ignore */ }
      }

      for (const code of codes) {
        const hasTrackedObject = await db.get(
          `SELECT id FROM clinic_extension_resources
           WHERE clinic_id = ? AND extension_id = ? AND resource_type = 'object' AND resource_code = ?`,
          [clinicId, extensionId, code]
        );
        if (!hasTrackedObject) continue;
        preservedDefinitions += 1;
        const objDef = await db.get("SELECT id FROM object_definitions WHERE clinic_id = ? AND code = ?", [clinicId, code]);
        if (objDef && (await tableExists(db, "custom_object_records"))) {
          preservedRecords += await count(db, "custom_object_records", "clinic_id = ? AND object_definition_id = ?", [clinicId, objDef.id]);
        }
      }

      const operationalDeletes = deleteData
        ? [
            "DELETE FROM clinic_extension_oauth_states WHERE extension_id = ? AND clinic_id = ?",
            "DELETE FROM clinic_extension_oauth_connections WHERE extension_id = ? AND clinic_id = ?",
            "DELETE FROM clinic_extension_secrets WHERE extension_id = ? AND clinic_id = ?",
            "DELETE FROM clinic_extension_storage WHERE extension_id = ? AND clinic_id = ?",
            "DELETE FROM clinic_extension_function_runs WHERE extension_id = ? AND clinic_id = ?",
            "DELETE FROM clinic_extension_migrations WHERE extension_id = ? AND clinic_id = ?",
            "DELETE FROM clinic_extension_resources WHERE extension_id = ? AND clinic_id = ?",
            "DELETE FROM clinic_extensions WHERE extension_id = ? AND clinic_id = ?",
          ]
        : [
            "DELETE FROM clinic_extension_resources WHERE extension_id = ? AND clinic_id = ?",
            "DELETE FROM clinic_extensions WHERE extension_id = ? AND clinic_id = ?",
          ];
      for (const sql of operationalDeletes) {
        const table = sql.split(" ")[2];
        if (!(await tableExists(db, table))) continue;
        try {
          await db.run(sql, [extensionId, clinicId]);
        } catch {
          // Отсутствующая таблица/строка — не блокируем purge
        }
      }
    }

    if (await tableExists(db, "oauth_clients")) {
      const clients = await db.all("SELECT client_id FROM oauth_clients WHERE client_id = ? OR name = ?", [extensionId, extensionId]);
      for (const c of clients) {
        if (await tableExists(db, "oauth_tokens")) {
          try {
            await db.run("DELETE FROM oauth_tokens WHERE client_id = ?", [c.client_id]);
          } catch { /* ignore */ }
        }
        if (await tableExists(db, "oauth_auth_codes")) {
          try {
            await db.run("DELETE FROM oauth_auth_codes WHERE client_id = ?", [c.client_id]);
          } catch { /* ignore */ }
        }
      }
      await db.run("DELETE FROM oauth_clients WHERE client_id = ? OR name = ?", [extensionId, extensionId]);
    }

    if (await tableExists(db, "platform_extension_versions")) {
      await db.run("DELETE FROM platform_extension_versions WHERE extension_id = ?", [extensionId]);
    }
    await db.run("DELETE FROM platform_extensions WHERE id = ?", [extensionId]);

    try {
      await db.run(
        `INSERT INTO audit_log (clinic_id, account_id, membership_id, action, entity_type, entity_id, payload)
         VALUES (?, ?, ?, 'extension_purge', 'platform_extension', NULL, ?)`,
        [
          impact.installs[0]?.clinic_id || null,
          actor?.accountId || null,
          actor?.membershipId || null,
          JSON.stringify({ extensionId, installCount: impact.installCount, preservedRecords, preservedDefinitions, deleteData }),
        ]
      );
    } catch {
      // Аудит не должен блокировать purge
    }

    return {
      success: true,
      extensionId,
      installCount: impact.installCount,
      uninstalledClinics,
      preservedRecords,
      preservedDefinitions,
      deleteData,
    };
  });
}
