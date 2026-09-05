import crypto from "node:crypto";
import { createCustomObjectService } from "../metadata/custom-objects.js";
import { createWorkflowDefinitionService } from "../workflows/workflow-definitions.js";

/**
 * Инициализация схемы отслеживания ресурсов расширений
 */
export async function initializeExtensionResources(db) {
  const tableSql = await db.get(
    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'clinic_extension_resources'"
  );

  if (tableSql && (
    !tableSql.sql.includes("'server_function'") ||
    !tableSql.sql.includes("'command_action'") ||
    !tableSql.sql.includes("'ui_widget'") ||
    !tableSql.sql.includes("'secret'") ||
    !tableSql.sql.includes("'oauth_connection'")
  )) {
    await db.exec(`
      CREATE TABLE clinic_extension_resources_new (
        id TEXT PRIMARY KEY,
        clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
        extension_id TEXT NOT NULL REFERENCES platform_extensions(id) ON DELETE CASCADE,
        resource_type TEXT NOT NULL CHECK (resource_type IN ('object', 'field', 'relation', 'view', 'layout', 'workflow', 'widget', 'ui_widget', 'server_function', 'command_action', 'secret', 'oauth_connection')),
        resource_id TEXT NOT NULL,
        resource_code TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'deactivated')),
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(clinic_id, extension_id, resource_type, resource_id)
      );

      INSERT INTO clinic_extension_resources_new (id, clinic_id, extension_id, resource_type, resource_id, resource_code, status, created_at, updated_at)
      SELECT id, clinic_id, extension_id, resource_type, resource_id, resource_code, status, created_at, updated_at
      FROM clinic_extension_resources;

      DROP TABLE clinic_extension_resources;
      ALTER TABLE clinic_extension_resources_new RENAME TO clinic_extension_resources;

      CREATE INDEX IF NOT EXISTS idx_extension_resources_lookup
        ON clinic_extension_resources(clinic_id, extension_id, resource_type, status);
    `);
  } else {
    await db.exec(`
      CREATE TABLE IF NOT EXISTS clinic_extension_resources (
        id TEXT PRIMARY KEY,
        clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
        extension_id TEXT NOT NULL REFERENCES platform_extensions(id) ON DELETE CASCADE,
        resource_type TEXT NOT NULL CHECK (resource_type IN ('object', 'field', 'relation', 'view', 'layout', 'workflow', 'widget', 'ui_widget', 'server_function', 'command_action', 'secret', 'oauth_connection')),
        resource_id TEXT NOT NULL,
        resource_code TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'deactivated')),
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(clinic_id, extension_id, resource_type, resource_id)
      );

      CREATE INDEX IF NOT EXISTS idx_extension_resources_lookup
        ON clinic_extension_resources(clinic_id, extension_id, resource_type, status);
    `);
  }
}

/**
 * Разрешение эффективного актора с membershipId клиники
 */
async function resolveEffectiveActor(db, clinicId, actor) {
  if (actor?.membershipId) {
    const valid = await db.get(
      "SELECT id FROM memberships WHERE id = ? AND clinic_id = ? AND is_banned = 0",
      [actor.membershipId, clinicId]
    );
    if (valid) return actor;
  }

  const ownerMembership = await db.get(
    `SELECT m.id AS membershipId, a.id AS accountId, 'clinic_owner' AS role, 'owner' AS roleCode
     FROM memberships m
     JOIN accounts a ON a.id = m.account_id
     WHERE m.clinic_id = ? AND m.role = 'clinic_owner' AND m.is_banned = 0
     ORDER BY m.id ASC LIMIT 1`,
    [clinicId]
  );
  if (ownerMembership) return ownerMembership;

  const anyMembership = await db.get(
    `SELECT m.id AS membershipId, a.id AS accountId, m.role, m.role AS roleCode
     FROM memberships m
     JOIN accounts a ON a.id = m.account_id
     WHERE m.clinic_id = ? AND m.is_banned = 0
     ORDER BY m.id ASC LIMIT 1`,
    [clinicId]
  );
  return anyMembership || { membershipId: 1, role: "clinic_owner", roleCode: "owner" };
}

/**
 * Нормализация типов полей манифеста в типы ядра метаданных Heew CRM
 */
function normalizeFieldType(typeStr) {
  const t = String(typeStr || "text").toLowerCase();
  if (t === "string") return "text";
  if (t === "text") return "long_text";
  if (t === "enum") return "select";
  if (t === "file") return "text";
  return t;
}

/**
 * Нормализация иконки для UI-библиотеки метаданных
 */
function normalizeIcon(iconStr) {
  if (!iconStr) return "flask-conical";
  return String(iconStr)
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .toLowerCase();
}

/**
 * Установка и применение деклараций манифеста расширения
 */
export async function installExtensionDeclarations(db, { clinicId, extensionId, manifest, actor = null }) {
  const effectiveActor = await resolveEffectiveActor(db, clinicId, actor);
  const auditContext = {
    clinicId,
    accountId: effectiveActor.accountId || null,
    membershipId: effectiveActor.membershipId,
    permissions: effectiveActor.permissions || [
      "workflow.manage",
      "tasks.create",
      "clients.manage",
      "pets.manage",
      "objects.manage",
    ],
    reason: `Установка расширения ${extensionId}`,
  };

  const customObjectService = createCustomObjectService(db);
  const workflowService = createWorkflowDefinitionService(db);
  const declarations = manifest.declarations || {};

  const createdResources = [];

  // Вспомогательный метод трекинга ресурса
  async function trackResource(resourceType, resourceId, resourceCode) {
    const trackId = `res_${crypto.randomUUID()}`;
    await db.run(
      `INSERT INTO clinic_extension_resources (
         id, clinic_id, extension_id, resource_type, resource_id, resource_code, status, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, 'active', CURRENT_TIMESTAMP)
       ON CONFLICT(clinic_id, extension_id, resource_type, resource_id) DO UPDATE SET
         status = 'active',
         resource_code = excluded.resource_code,
         updated_at = CURRENT_TIMESTAMP`,
      [trackId, clinicId, extensionId, resourceType, String(resourceId), String(resourceCode)]
    );
    createdResources.push({ resourceType, resourceId, resourceCode });
  }

  // 1. Установка Custom Objects & Fields & Relations
  if (Array.isArray(declarations.customObjects)) {
    for (const objDecl of declarations.customObjects) {
      const existingObj = await db.get(
        "SELECT * FROM object_definitions WHERE clinic_id = ? AND code = ?",
        [clinicId, objDecl.code]
      );

      let objectId;
      if (existingObj) {
        objectId = existingObj.id;
        // Если объект был ранее деактивирован, восстанавливаем его
        if (existingObj.status === "deactivated") {
          await db.run(
            "UPDATE object_definitions SET status = 'active', updated_at = CURRENT_TIMESTAMP WHERE clinic_id = ? AND id = ?",
            [clinicId, objectId]
          );
        }
        await trackResource("object", objectId, objDecl.code);

        // Восстанавливаем связанные поля и связи
        await db.run(
          "UPDATE field_definitions SET status = 'active' WHERE clinic_id = ? AND object_definition_id = ? AND status = 'deactivated'",
          [clinicId, objectId]
        );
        await db.run(
          "UPDATE relation_definitions SET status = 'active' WHERE clinic_id = ? AND source_object_definition_id = ? AND status = 'deactivated'",
          [clinicId, objectId]
        );

        // Создаем новые поля из обновленного манифеста, если они еще не существуют в объекте
        const existingFields = await db.all(
          "SELECT id, code FROM field_definitions WHERE clinic_id = ? AND object_definition_id = ?",
          [clinicId, objectId]
        );
        const existingFieldMap = new Map(existingFields.map((f) => [f.code, f.id]));

        for (const f of objDecl.fields || []) {
          if (!existingFieldMap.has(f.code)) {
            const fieldId = crypto.randomUUID();
            const dataType = normalizeFieldType(f.type);
            const validation = {};
            if (dataType === "select" || dataType === "multi_select") {
              validation.options = Array.isArray(f.options)
                ? f.options.map((opt) => (typeof opt === "string" ? { code: opt, label: opt } : opt))
                : [];
            }
            const valueSource = ["select", "multi_select"].includes(dataType) ? "dictionary" : "manual";
            await db.run(
              `INSERT INTO field_definitions (
                 id, clinic_id, object_definition_id, code, label, description,
                 data_type, value_source, cardinality, default_config_json, validation_json,
                 is_required, is_unique, is_protected, is_sensitive, status
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'one', '{"kind":"none"}', ?, ?, ?, 0, ?, 'active')`,
              [
                fieldId,
                clinicId,
                objectId,
                f.code,
                f.label || f.name || f.code,
                f.description || "",
                dataType,
                valueSource,
                JSON.stringify(validation),
                f.required ? 1 : 0,
                f.unique ? 1 : 0,
                f.sensitive ? 1 : 0,
              ]
            );
            await trackResource("field", fieldId, f.code);
            existingFieldMap.set(f.code, fieldId);
          } else {
            await trackResource("field", existingFieldMap.get(f.code), f.code);
          }
        }

        // Создаем новые связи из обновленного манифеста, если они еще не существуют
        const existingRelations = await db.all(
          "SELECT id, code FROM relation_definitions WHERE clinic_id = ? AND source_object_definition_id = ?",
          [clinicId, objectId]
        );
        const existingRelMap = new Map(existingRelations.map((r) => [r.code, r.id]));

        for (const r of objDecl.relations || []) {
          const relCode = `${objDecl.code}_${r.code}`;
          if (!existingRelMap.has(relCode)) {
            const target = await db.get(
              "SELECT id, code, singular_label, plural_label FROM object_definitions WHERE clinic_id = ? AND code = ? AND status = 'active'",
              [clinicId, String(r.targetObject || r.targetObjectCode || "").trim().toLowerCase()]
            );
            if (target) {
              const relationId = crypto.randomUUID();
              await db.run(
                `INSERT INTO relation_definitions
                 (id, clinic_id, code, source_object_definition_id, target_object_definition_id, source_label, target_label, cardinality, status)
                 VALUES (?, ?, ?, ?, ?, ?, ?, 'many_to_one', 'active')`,
                [relationId, clinicId, relCode, objectId, target.id, r.label || r.code, r.reverseLabel || target.plural_label]
              );
              await db.run(
                `INSERT INTO field_definitions
                 (id, clinic_id, object_definition_id, code, label, description, data_type, value_source, cardinality,
                  default_config_json, validation_json, is_required, is_unique, is_protected, status)
                 VALUES (?, ?, ?, ?, ?, ?, 'relation', 'relation', 'one', '{"kind":"none"}', '{}', ?, 0, 0, 'active')`,
                [crypto.randomUUID(), clinicId, objectId, r.code, r.label || r.code, r.description || "", r.required ? 1 : 0]
              );
              await trackResource("relation", relationId, r.code);
              existingRelMap.set(relCode, relationId);
            }
          } else {
            await trackResource("relation", existingRelMap.get(relCode), r.code);
          }
        }
      } else {
        // Подготовка полей
        const fields = (objDecl.fields || []).map((f) => {
          const dataType = normalizeFieldType(f.type);
          const validation = {};
          if (dataType === "select" || dataType === "multi_select") {
            validation.options = Array.isArray(f.options)
              ? f.options.map((opt) => (typeof opt === "string" ? { code: opt, label: opt } : opt))
              : [];
          }
          return {
            code: f.code,
            label: f.label || f.code,
            dataType,
            isRequired: Boolean(f.required),
            isUnique: Boolean(f.unique),
            isSensitive: Boolean(f.sensitive),
            validation,
          };
        });

        // Подготовка связей
        const relations = (objDecl.relations || []).map((r) => ({
          code: r.code,
          label: r.label || r.code,
          reverseLabel: r.reverseLabel || objDecl.namePlural || objDecl.name,
          targetObjectCode: r.targetObject || r.targetObjectCode,
          isRequired: Boolean(r.required),
        }));

        const result = await customObjectService.createObject(
          clinicId,
          {
            code: objDecl.code,
            singularLabel: objDecl.name,
            pluralLabel: objDecl.namePlural || objDecl.name,
            icon: normalizeIcon(objDecl.icon),
            description: objDecl.description || "",
            fields,
            relations,
          },
          effectiveActor,
          auditContext
        );

        objectId = result?.id;
        await trackResource("object", objectId, objDecl.code);

        // Трекинг созданных полей (только пользовательских/незащищенных)
        const installedFields = await db.all(
          "SELECT id, code FROM field_definitions WHERE clinic_id = ? AND object_definition_id = ? AND is_protected = 0",
          [clinicId, objectId]
        );
        for (const f of installedFields) {
          await trackResource("field", f.id, f.code);
        }

        // Трекинг созданных связей
        const installedRelations = await db.all(
          "SELECT id, code FROM relation_definitions WHERE clinic_id = ? AND source_object_definition_id = ?",
          [clinicId, objectId]
        );
        for (const r of installedRelations) {
          await trackResource("relation", r.id, r.code);
        }
      }
    }
  }

  // 2. Установка Представлений (Views)
  if (Array.isArray(declarations.views)) {
    for (const viewDecl of declarations.views) {
      const targetObj = await db.get(
        "SELECT id FROM object_definitions WHERE clinic_id = ? AND code = ?",
        [clinicId, viewDecl.objectCode]
      );
      if (!targetObj) continue;

      const existingView = await db.get(
        "SELECT * FROM view_definitions WHERE clinic_id = ? AND object_definition_id = ? AND name = ?",
        [clinicId, targetObj.id, viewDecl.name]
      );

      if (existingView) {
        if (existingView.status === "deactivated") {
          await db.run(
            "UPDATE view_definitions SET status = 'active', updated_at = CURRENT_TIMESTAMP WHERE clinic_id = ? AND id = ?",
            [clinicId, existingView.id]
          );
        }
        await trackResource("view", existingView.id, viewDecl.name);
      } else {
        const viewId = crypto.randomUUID();
        const columnsJson = JSON.stringify(
          (viewDecl.columns || []).map((col, idx) => ({
            fieldCode: col.fieldCode,
            width: col.width || 180,
            visible: col.visible !== false,
            order: idx,
          }))
        );

        await db.run(
          `INSERT INTO view_definitions (
             id, clinic_id, object_definition_id, owner_membership_id, name, view_type,
             visibility, status, columns_json, filters_json, sorts_json, group_json, renderer_config_json
           ) VALUES (?, ?, ?, ?, ?, ?, 'shared', 'active', ?, '[]', '[]', '{}', '{}')`,
          [
            viewId,
            clinicId,
            targetObj.id,
            effectiveActor.membershipId,
            viewDecl.name,
            viewDecl.type || "table",
            columnsJson,
          ]
        );
        await trackResource("view", viewId, viewDecl.name);
      }
    }
  }

  // 3. Установка Макетов и Виджетов (Layouts)
  if (Array.isArray(declarations.layouts)) {
    for (const layoutDecl of declarations.layouts) {
      const targetObj = await db.get(
        "SELECT id FROM object_definitions WHERE clinic_id = ? AND code = ?",
        [clinicId, layoutDecl.objectCode]
      );
      if (!targetObj) continue;

      const existingLayout = await db.get(
        "SELECT * FROM layout_definitions WHERE clinic_id = ? AND object_definition_id = ? AND name = ?",
        [clinicId, targetObj.id, layoutDecl.name]
      );

      if (existingLayout) {
        if (existingLayout.status === "deactivated") {
          await db.run(
            "UPDATE layout_definitions SET status = 'published', updated_at = CURRENT_TIMESTAMP WHERE clinic_id = ? AND id = ?",
            [clinicId, existingLayout.id]
          );
        }
        await trackResource("layout", existingLayout.id, layoutDecl.name);
      } else {
        const layoutId = crypto.randomUUID();
        await db.run(
          `INSERT INTO layout_definitions (
             id, clinic_id, object_definition_id, owner_membership_id, name, scope, status, is_system
           ) VALUES (?, ?, ?, ?, ?, 'global', 'published', 0)`,
          [layoutId, clinicId, targetObj.id, effectiveActor.membershipId, layoutDecl.name]
        );

        for (const [tIdx, tab] of (layoutDecl.tabs || []).entries()) {
          const tabId = crypto.randomUUID();
          await db.run(
            `INSERT INTO layout_tabs (id, clinic_id, layout_definition_id, code, label, position)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [tabId, clinicId, layoutId, tab.code || `tab_${tIdx}`, tab.label || "Основное", tIdx]
          );

          for (const [wIdx, widget] of (tab.widgets || []).entries()) {
            const widgetId = crypto.randomUUID();
            await db.run(
              `INSERT INTO layout_widgets (
                 id, clinic_id, layout_definition_id, layout_tab_id, code, widget_type, title, field_codes_json, settings_json, position, is_protected
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '{}', ?, 0)`,
              [
                widgetId,
                clinicId,
                layoutId,
                tabId,
                widget.code || `widget_${wIdx}`,
                widget.type || "fields",
                widget.title || "",
                JSON.stringify(widget.fieldCodes || []),
                wIdx,
              ]
            );
          }
        }
        await trackResource("layout", layoutId, layoutDecl.name);
      }
    }
  }

  // 4. Установка Автоматизаций (Workflows)
  if (Array.isArray(declarations.workflows)) {
    for (const wfDecl of declarations.workflows) {
      const existingWf = await db.get(
        "SELECT * FROM workflow_definitions WHERE clinic_id = ? AND code = ?",
        [clinicId, wfDecl.code]
      );

      if (existingWf) {
        if (existingWf.status === "deactivated") {
          await db.run(
            "UPDATE workflow_definitions SET status = 'published', updated_at = CURRENT_TIMESTAMP WHERE clinic_id = ? AND id = ?",
            [clinicId, existingWf.id]
          );
        }
        await trackResource("workflow", existingWf.id, wfDecl.code);
      } else {
        try {
          const wf = await workflowService.create(
            clinicId,
            {
              code: wfDecl.code,
              name: wfDecl.name,
              description: wfDecl.description || "",
              recipe: wfDecl.recipe,
              definition: wfDecl.definition,
            },
            auditContext
          );

          // Публикуем созданный workflow
          await workflowService.publish(clinicId, wf.id, auditContext);
          await trackResource("workflow", wf.id, wfDecl.code);
        } catch (err) {
          console.warn(`[EXTENSION_DECLARATIONS] Не удалось создать workflow ${wfDecl.code}: ${err.message}`);
        }
      }
    }
  }

  // 6. Серверные функции (serverFunctions)
  if (declarations.serverFunctions && Array.isArray(declarations.serverFunctions)) {
    for (const fnDecl of declarations.serverFunctions) {
      if (fnDecl.name) {
        await trackResource("server_function", `fn_${fnDecl.name}`, fnDecl.name);
      }
    }
  }

  // 7. UI-виджеты (uiWidgets)
  if (declarations.uiWidgets && Array.isArray(declarations.uiWidgets)) {
    for (const wDecl of declarations.uiWidgets) {
      if (wDecl.id) {
        await trackResource("widget", `widget_${wDecl.id}`, wDecl.id);
      }
    }
  }

  // 8. Командные действия (commandActions)
  if (declarations.commandActions && Array.isArray(declarations.commandActions)) {
    for (const aDecl of declarations.commandActions) {
      if (aDecl.id) {
        await trackResource("command_action", `action_${aDecl.id}`, aDecl.id);
      }
    }
  }

  // 9. Защищенные секреты (secrets)
  if (declarations.secrets && Array.isArray(declarations.secrets)) {
    for (const sDecl of declarations.secrets) {
      if (sDecl.key) {
        await trackResource("secret", `sec_${sDecl.key}`, sDecl.key);
      }
    }
  }

  // 10. OAuth-подключения (oauthConnections)
  if (declarations.oauthConnections && Array.isArray(declarations.oauthConnections)) {
    for (const cDecl of declarations.oauthConnections) {
      if (cDecl.id) {
        await trackResource("oauth_connection", `oauth_${cDecl.id}`, cDecl.id);
      }
    }
  }

  return createdResources;
}

/**
 * Отзыв и деактивация декларативных ресурсов расширения при удалении
 * Соблюдение Zero-Data-Loss: клинические записи не удаляются, ресурсы переводятся в deactivated.
 */
export async function uninstallExtensionDeclarations(db, { clinicId, extensionId }) {
  const tracked = await db.all(
    `SELECT * FROM clinic_extension_resources
     WHERE clinic_id = ? AND extension_id = ? AND status = 'active'`,
    [clinicId, extensionId]
  );

  for (const item of tracked) {
    if (item.resource_type === "workflow") {
      await db.run(
        "UPDATE workflow_definitions SET status = 'deactivated', updated_at = CURRENT_TIMESTAMP WHERE clinic_id = ? AND id = ?",
        [clinicId, item.resource_id]
      );
    } else if (item.resource_type === "view") {
      await db.run(
        "UPDATE view_definitions SET status = 'deactivated', updated_at = CURRENT_TIMESTAMP WHERE clinic_id = ? AND id = ?",
        [clinicId, item.resource_id]
      );
    } else if (item.resource_type === "layout") {
      await db.run(
        "UPDATE layout_definitions SET status = 'deactivated', updated_at = CURRENT_TIMESTAMP WHERE clinic_id = ? AND id = ?",
        [clinicId, item.resource_id]
      );
    } else if (item.resource_type === "relation") {
      await db.run(
        "UPDATE relation_definitions SET status = 'deactivated' WHERE clinic_id = ? AND id = ?",
        [clinicId, item.resource_id]
      );
    } else if (item.resource_type === "field") {
      await db.run(
        "UPDATE field_definitions SET status = 'deactivated' WHERE clinic_id = ? AND id = ? AND is_protected = 0",
        [clinicId, item.resource_id]
      );
    } else if (item.resource_type === "object") {
      await db.run(
        "UPDATE object_definitions SET status = 'deactivated', updated_at = CURRENT_TIMESTAMP WHERE clinic_id = ? AND id = ? AND is_protected = 0",
        [clinicId, item.resource_id]
      );
    }
  }

  // Деактивируем активные OAuth-подключения
  await db.run(
    "UPDATE clinic_extension_oauth_connections SET status = 'revoked', updated_at = CURRENT_TIMESTAMP WHERE clinic_id = ? AND extension_id = ?",
    [clinicId, extensionId]
  );

  // Обновляем статус в реестре ресурсов
  await db.run(
    "UPDATE clinic_extension_resources SET status = 'deactivated', updated_at = CURRENT_TIMESTAMP WHERE clinic_id = ? AND extension_id = ?",
    [clinicId, extensionId]
  );

  return { deactivatedCount: tracked.length };
}

/**
 * Получение списка всех зарегистрированных ресурсов расширения в клинике
 */
export async function getClinicExtensionResources(db, clinicId, extensionId) {
  return db.all(
    `SELECT id, resource_type AS resourceType, resource_id AS resourceId,
            resource_code AS resourceCode, status, created_at AS createdAt, updated_at AS updatedAt
     FROM clinic_extension_resources
     WHERE clinic_id = ? AND extension_id = ?
     ORDER BY resource_type, created_at`,
    [clinicId, extensionId]
  );
}
