import { DIALECTS } from '../db/dialect.js';
import { logger } from '../telemetry/logger.js';
import { recordSecurityEvent } from '../security/security-events.js';

/**
 * Enterprise Retention Policies Service for Heew CRM
 * Implements D5.6.1: Retention classes for medical, finance, audit, files and AI logs
 * strictly adhering to Russian Federation legislation (2026):
 * - 402-FZ (Accounting): 5 years minimum for financial records
 * - 54-FZ (Cash registers): 5 years minimum
 * - Civil Code Art. 196 (Limitation period): 3 years for medical liability
 * - 152-FZ (Personal Data): Pseudonymization vs Physical deletion
 * - FSTEC Order 21: 1-3 years for security audit log
 */

export const RETENTION_CLASSES = Object.freeze({
  FINANCIAL: 'financial',
  MEDICAL_CORE: 'medical_core',
  MEDICAL_VACCINES: 'medical_vaccines',
  PERSONAL_DATA: 'personal_data',
  CLIENT_CONSENTS: 'client_consents',
  FILES_DIAGNOSTIC: 'files_diagnostic',
  FILES_EPHEMERAL: 'files_ephemeral',
  AUDIT_SECURITY: 'audit_security',
  AI_LOGS: 'ai_logs',
});

export const RETENTION_ACTIONS = Object.freeze({
  ARCHIVE: 'archive',
  ANONYMIZE: 'anonymize',
  PURGE: 'purge',
});

/**
 * Standard baseline policies under RF Law (2026)
 */
export const DEFAULT_RF_RETENTION_POLICIES = Object.freeze([
  {
    dataClass: RETENTION_CLASSES.FINANCIAL,
    name: 'Финансовый и кассовый контур',
    description: 'Счета, акты, кассовые чеки 54-ФЗ, оплаты и возвраты',
    retentionDays: 1825, // 5 years
    minHardFloorDays: 1825, // Absolute minimum under 402-FZ & 54-FZ
    actionOnExpiry: RETENTION_ACTIONS.ARCHIVE,
    isSystemMandatory: true,
    legalBasis: '402-ФЗ ст. 29, 54-ФЗ, НК РФ ст. 23 п. 1 пп. 8',
  },
  {
    dataClass: RETENTION_CLASSES.MEDICAL_CORE,
    name: 'Медицинские карты и первичные протоколы',
    description: 'Анамнез, приемы, диагнозы, протоколы операций и назначения',
    retentionDays: 1095, // 3 years
    minHardFloorDays: 1095, // Limitation period under Civil Code RF Art. 196
    actionOnExpiry: RETENTION_ACTIONS.ARCHIVE,
    isSystemMandatory: true,
    legalBasis: 'ГК РФ ст. 196 (общий срок исковой давности), ПП РФ № 898',
  },
  {
    dataClass: RETENTION_CLASSES.MEDICAL_VACCINES,
    name: 'Вакцинация и биопрепараты',
    description: 'Записи о вакцинациях против бешенства и особо опасных болезней',
    retentionDays: 3650, // 10 years / lifetime
    minHardFloorDays: 1825, // 5 years minimum
    actionOnExpiry: RETENTION_ACTIONS.ARCHIVE,
    isSystemMandatory: true,
    legalBasis: 'ВП 13.3.1103-96 (Бешенство), Приказы Минсельхоза РФ',
  },
  {
    dataClass: RETENTION_CLASSES.PERSONAL_DATA,
    name: 'Персональные данные владельцев',
    description: 'ФИО, телефоны, email, адреса и паспорта владельцев',
    retentionDays: 1095, // 3 years after active relationship
    minHardFloorDays: 30, // 30 days under 152-FZ Art. 21
    actionOnExpiry: RETENTION_ACTIONS.ANONYMIZE, // Pseudonymization protects accounting 402-FZ
    isSystemMandatory: false,
    legalBasis: '152-ФЗ «О персональных данных» ст. 5, ст. 21 ч. 5',
  },
  {
    dataClass: RETENTION_CLASSES.CLIENT_CONSENTS,
    name: 'Информированные согласия (ИДС)',
    description: 'Согласия на анестезию, операции, обработку персональных данных',
    retentionDays: 1095, // 3 years
    minHardFloorDays: 1095,
    actionOnExpiry: RETENTION_ACTIONS.PURGE,
    isSystemMandatory: true,
    legalBasis: 'ГК РФ ст. 196, 152-ФЗ ст. 9 (доказательство согласия)',
  },
  {
    dataClass: RETENTION_CLASSES.FILES_DIAGNOSTIC,
    name: 'Диагностические файлы и снимки',
    description: 'Рентген DICOM, УЗИ, КТ/МРТ, результаты лабораторных анализов',
    retentionDays: 1095, // 3 years
    minHardFloorDays: 1095,
    actionOnExpiry: RETENTION_ACTIONS.ARCHIVE,
    isSystemMandatory: false,
    legalBasis: 'ГК РФ ст. 196 (неотъемлемая часть медицинской документации)',
  },
  {
    dataClass: RETENTION_CLASSES.FILES_EPHEMERAL,
    name: 'Временные файлы и экспортные кэши',
    description: 'Временные PDF-выгрузки, превью, промежуточные кэши отчетов',
    retentionDays: 30, // 30 days
    minHardFloorDays: 1,
    actionOnExpiry: RETENTION_ACTIONS.PURGE,
    isSystemMandatory: false,
    legalBasis: 'Эксплуатационный регламент CRM',
  },
  {
    dataClass: RETENTION_CLASSES.AUDIT_SECURITY,
    name: 'Аудит безопасности и системные логи',
    description: 'Журнал security_events, аудит прав, входов и изменений',
    retentionDays: 1095, // 3 years
    minHardFloorDays: 365, // 1 year minimum for ISPDN
    actionOnExpiry: RETENTION_ACTIONS.ARCHIVE,
    isSystemMandatory: true,
    legalBasis: 'Приказ ФСТЭК России № 21 (ИСПДн), КоАП РФ ст. 13.11',
  },
  {
    dataClass: RETENTION_CLASSES.AI_LOGS,
    name: 'Телеметрия и промпты AI Copilot',
    description: 'Промпты врача, промежуточные ответы LLM, распознанные тексты',
    retentionDays: 90, // 90 days
    minHardFloorDays: 7,
    actionOnExpiry: RETENTION_ACTIONS.PURGE,
    isSystemMandatory: false,
    legalBasis: '152-ФЗ (принцип минимизации обработки данных)',
  },
]);

/**
 * Initializes retention policies database schema (SQLite & PostgreSQL)
 */
export async function initializeRetentionSchema(client) {
  if (!client) throw new Error('[CRITICAL] Database client is required');

  const isPg = client.dialect === DIALECTS.POSTGRES || Boolean(client.isPostgres || client.pool);
  const idType = isPg ? 'BIGSERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';

  await client.exec(`
    CREATE TABLE IF NOT EXISTS retention_policies (
      id ${idType},
      clinic_id INTEGER DEFAULT NULL,
      data_class TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT,
      retention_days INTEGER NOT NULL,
      min_hard_floor_days INTEGER NOT NULL DEFAULT 0,
      action_on_expiry TEXT NOT NULL DEFAULT 'archive',
      is_system_mandatory BOOLEAN NOT NULL DEFAULT 0,
      legal_basis TEXT NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS legal_holds (
      id ${idType},
      clinic_id INTEGER NOT NULL,
      scope_type TEXT NOT NULL,
      scope_id TEXT NOT NULL,
      reason TEXT NOT NULL,
      docket_number TEXT DEFAULT NULL,
      imposed_by TEXT NOT NULL,
      imposed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      is_active BOOLEAN NOT NULL DEFAULT 1,
      released_by TEXT DEFAULT NULL,
      released_at TIMESTAMP DEFAULT NULL,
      release_reason TEXT DEFAULT NULL
    );

    CREATE TABLE IF NOT EXISTS data_exports (
      id ${idType},
      export_id TEXT NOT NULL UNIQUE,
      clinic_id INTEGER NOT NULL,
      requested_by TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      total_records INTEGER DEFAULT 0,
      total_files INTEGER DEFAULT 0,
      total_bytes INTEGER DEFAULT 0,
      manifest_json TEXT DEFAULT '{}',
      storage_key TEXT DEFAULT NULL,
      archive_path TEXT DEFAULT NULL,
      error_message TEXT DEFAULT NULL,
      expires_at TIMESTAMP NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      completed_at TIMESTAMP DEFAULT NULL
    );

    CREATE TABLE IF NOT EXISTS destruction_acts (
      id ${idType},
      act_number TEXT NOT NULL UNIQUE,
      clinic_id INTEGER NOT NULL,
      act_date TIMESTAMP NOT NULL,
      legal_basis TEXT NOT NULL,
      categories_json TEXT NOT NULL,
      records_count INTEGER NOT NULL DEFAULT 0,
      files_count INTEGER NOT NULL DEFAULT 0,
      responsible_person TEXT NOT NULL,
      commission_members_json TEXT NOT NULL DEFAULT '[]',
      sha256_checksum TEXT NOT NULL,
      details_json TEXT DEFAULT '{}',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_retention_policies_lookup ON retention_policies(clinic_id, data_class);
    CREATE INDEX IF NOT EXISTS idx_legal_holds_lookup ON legal_holds(clinic_id, scope_type, scope_id, is_active);
    CREATE INDEX IF NOT EXISTS idx_data_exports_clinic ON data_exports(clinic_id, status);
    CREATE INDEX IF NOT EXISTS idx_destruction_acts_clinic ON destruction_acts(clinic_id, act_date DESC);
  `);

  // Seed default Russian Federation baseline policies if empty
  const countRow = await client.get('SELECT COUNT(*) as total FROM retention_policies');
  const count = Number(countRow?.total || countRow?.count || 0);

  if (count === 0) {
    for (const p of DEFAULT_RF_RETENTION_POLICIES) {
      if (isPg) {
        await client.run(
          `INSERT INTO retention_policies (
             clinic_id, data_class, name, description, retention_days,
             min_hard_floor_days, action_on_expiry, is_system_mandatory, legal_basis
           ) VALUES (NULL, $1, $2, $3, $4, $5, $6, $7, $8)`,
          [
            p.dataClass,
            p.name,
            p.description,
            p.retentionDays,
            p.minHardFloorDays,
            p.actionOnExpiry,
            p.isSystemMandatory,
            p.legalBasis,
          ]
        );
      } else {
        await client.run(
          `INSERT INTO retention_policies (
             clinic_id, data_class, name, description, retention_days,
             min_hard_floor_days, action_on_expiry, is_system_mandatory, legal_basis
           ) VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            p.dataClass,
            p.name,
            p.description,
            p.retentionDays,
            p.minHardFloorDays,
            p.actionOnExpiry,
            p.isSystemMandatory ? 1 : 0,
            p.legalBasis,
          ]
        );
      }
    }
  }
}

/**
 * Returns all active retention policies for a clinic, merging custom overrides with RF defaults
 * @param {object} client
 * @param {number|null} clinicId
 * @returns {Promise<Array>}
 */
export async function getRetentionPolicies(client, clinicId = null) {
  let allPolicies = [];
  try {
    allPolicies = await client.all('SELECT * FROM retention_policies ORDER BY id ASC');
  } catch {
    allPolicies = [];
  }

  // Map defaults first
  const policyMap = new Map();
  for (const row of allPolicies) {
    if (row.clinic_id === null || row.clinic_id === undefined) {
      policyMap.set(row.data_class, {
        id: row.id,
        dataClass: row.data_class,
        name: row.name,
        description: row.description,
        retentionDays: Number(row.retention_days),
        minHardFloorDays: Number(row.min_hard_floor_days),
        actionOnExpiry: row.action_on_expiry,
        isSystemMandatory: Boolean(row.is_system_mandatory),
        legalBasis: row.legal_basis,
        isCustom: false,
      });
    }
  }

  // Fallback to constants if DB was empty
  if (policyMap.size === 0) {
    for (const p of DEFAULT_RF_RETENTION_POLICIES) {
      policyMap.set(p.dataClass, { ...p, isCustom: false });
    }
  }

  // Override with clinic custom policies if present
  if (clinicId !== null && clinicId !== undefined) {
    for (const row of allPolicies) {
      if (Number(row.clinic_id) === Number(clinicId)) {
        const base = policyMap.get(row.data_class);
        policyMap.set(row.data_class, {
          id: row.id,
          dataClass: row.data_class,
          name: row.name || base?.name,
          description: row.description || base?.description,
          retentionDays: Number(row.retention_days),
          minHardFloorDays: Number(base?.minHardFloorDays || row.min_hard_floor_days || 0),
          actionOnExpiry: row.action_on_expiry,
          isSystemMandatory: Boolean(base?.isSystemMandatory || row.is_system_mandatory),
          legalBasis: base?.legalBasis || row.legal_basis,
          isCustom: true,
        });
      }
    }
  }

  return Array.from(policyMap.values());
}

/**
 * Gets effective retention policy for a single data class
 */
export async function getEffectivePolicyForClass(client, { clinicId = null, dataClass } = {}) {
  const policies = await getRetentionPolicies(client, clinicId);
  const found = policies.find((p) => p.dataClass === dataClass);
  if (found) return found;

  // Fallback to default
  const fallback = DEFAULT_RF_RETENTION_POLICIES.find((p) => p.dataClass === dataClass);
  if (fallback) {
    return {
      ...fallback,
      isCustom: false,
    };
  }

  return null;
}

/**
 * Sets or updates a retention policy for a specific clinic.
 * Enforces Russian Federation Hard-Floor legal minimums.
 */
export async function setRetentionPolicy(client, {
  clinicId,
  dataClass,
  retentionDays,
  actionOnExpiry,
  user = 'ADMIN',
} = {}) {
  if (!clinicId) throw new Error('[CRITICAL] clinicId is required to set custom retention policy');
  if (!dataClass) throw new Error('[CRITICAL] dataClass is required');

  const parsedDays = parseInt(retentionDays, 10);
  if (isNaN(parsedDays) || parsedDays <= 0) {
    throw new Error('[CRITICAL] retentionDays must be a positive integer');
  }

  const defaultMeta = DEFAULT_RF_RETENTION_POLICIES.find((p) => p.dataClass === dataClass);
  if (!defaultMeta) {
    throw new Error(`[CRITICAL] Unknown dataClass: ${dataClass}`);
  }

  // Hard-floor validation: MUST NOT violate Russian Federation statutory minimums
  if (parsedDays < defaultMeta.minHardFloorDays) {
    const err = new Error(
      `[CRITICAL] Нарушение законодательства РФ: срок хранения для категории «${defaultMeta.name}» не может быть меньше ${defaultMeta.minHardFloorDays} дней (${defaultMeta.legalBasis})`
    );
    err.statusCode = 400;
    throw err;
  }

  const finalAction = actionOnExpiry || defaultMeta.actionOnExpiry;
  const isPg = client.dialect === DIALECTS.POSTGRES || Boolean(client.isPostgres || client.pool);

  // Check if clinic already has an override
  let allRows = [];
  try {
    allRows = await client.all('SELECT * FROM retention_policies WHERE data_class = ' + (isPg ? '$1' : '?'), [dataClass]);
  } catch {
    allRows = [];
  }
  const existing = allRows.find((r) => Number(r.clinic_id) === Number(clinicId));

  const nowIso = new Date().toISOString();

  if (existing) {
    const updateSql = isPg
      ? `UPDATE retention_policies
         SET retention_days = $1, action_on_expiry = $2, updated_at = $3
         WHERE id = $4`
      : `UPDATE retention_policies
         SET retention_days = ?, action_on_expiry = ?, updated_at = ?
         WHERE id = ?`;
    await client.run(updateSql, [parsedDays, finalAction, nowIso, existing.id]);
  } else {
    const insertSql = isPg
      ? `INSERT INTO retention_policies (
           clinic_id, data_class, name, description, retention_days,
           min_hard_floor_days, action_on_expiry, is_system_mandatory, legal_basis, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`
      : `INSERT INTO retention_policies (
           clinic_id, data_class, name, description, retention_days,
           min_hard_floor_days, action_on_expiry, is_system_mandatory, legal_basis, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
    await client.run(insertSql, [
      clinicId,
      dataClass,
      defaultMeta.name,
      defaultMeta.description,
      parsedDays,
      defaultMeta.minHardFloorDays,
      finalAction,
      isPg ? defaultMeta.isSystemMandatory : (defaultMeta.isSystemMandatory ? 1 : 0),
      defaultMeta.legalBasis,
      nowIso,
    ]);
  }

  await recordSecurityEvent(client, {
    clinicId,
    category: 'destroy',
    type: 'retention_policy_update',
    severity: 'warning',
    status: 'success',
    actorType: 'user',
    details: {
      dataClass,
      retentionDays: parsedDays,
      actionOnExpiry: finalAction,
      updatedBy: user,
      minHardFloorDays: defaultMeta.minHardFloorDays,
      legalBasis: defaultMeta.legalBasis,
    },
  });

  logger.info(`[RETENTION] Clinic #${clinicId} updated policy for [${dataClass}] to ${parsedDays} days (${finalAction})`);

  return {
    success: true,
    clinicId,
    dataClass,
    retentionDays: parsedDays,
    minHardFloorDays: defaultMeta.minHardFloorDays,
    actionOnExpiry: finalAction,
    updatedAt: nowIso,
  };
}

/**
 * Evaluates whether an entity is expired according to its date and data class policy
 */
export function evaluateRetentionStatus({ createdAt, dataClass, policy } = {}) {
  if (!createdAt || !policy) {
    return { isExpired: false, ageDays: 0, remainingDays: 0 };
  }

  const createdTime = new Date(createdAt).getTime();
  const now = Date.now();
  const ageMs = now - createdTime;
  const ageDays = Math.floor(ageMs / (24 * 60 * 60 * 1000));
  const retentionDays = Number(policy.retentionDays || policy.retention_days || 0);

  const isExpired = ageDays >= retentionDays;
  const remainingDays = Math.max(0, retentionDays - ageDays);

  return {
    isExpired,
    ageDays,
    remainingDays,
    dataClass,
    retentionDays,
    actionOnExpiry: policy.actionOnExpiry || policy.action_on_expiry || 'archive',
  };
}
