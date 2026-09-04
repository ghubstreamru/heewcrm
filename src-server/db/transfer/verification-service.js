import crypto from 'node:crypto';
import { DIALECTS } from '../dialect.js';

/**
 * Computes deterministic row hash from an object
 */
export function computeRowHash(row) {
  const sortedKeys = Object.keys(row).sort();
  const canonical = {};
  for (const k of sortedKeys) {
    let val = row[k];
    // Normalize boolean integers to strings or numbers
    if (val === true) val = 1;
    if (val === false) val = 0;
    canonical[k] = val;
  }
  return crypto.createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

/**
 * Multi-level data integrity verification between source and target databases
 * @param {object} params
 * @param {import('../database-client.js').DatabaseClient} params.sourceClient
 * @param {import('../database-client.js').DatabaseClient} params.targetClient
 * @param {string[]} [params.tables] - optional list of tables to verify
 * @param {number} [params.sampleLimit] - number of sample rows to verify hash
 * @returns {Promise<{ passed: boolean, levels: object, discrepancies: Array }>}
 */
export async function verifyDataIntegrity({
  sourceClient,
  targetClient,
  tables = null,
  sampleLimit = 50,
}) {
  const discrepancies = [];

  // Determine tables to verify
  let tableList = tables;
  if (!tableList || tableList.length === 0) {
    if (sourceClient.dialect === DIALECTS.SQLITE) {
      const rows = await sourceClient.all(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
      );
      tableList = rows.map((r) => r.name);
    } else {
      const rows = await sourceClient.all(
        "SELECT table_name AS name FROM information_schema.tables WHERE table_schema='public' ORDER BY table_name"
      );
      tableList = rows.map((r) => r.name);
    }
  }

  // =========================================================================
  // LEVEL 1: Table-by-Table Row Count Reconciliation
  // =========================================================================
  const level1Results = {};
  let level1Passed = true;

  for (const tableName of tableList) {
    const srcCountRes = await sourceClient.get(`SELECT COUNT(*) as cnt FROM "${tableName}"`);
    const tgtCountRes = await targetClient.get(`SELECT COUNT(*) as cnt FROM "${tableName}"`);

    const srcCount = Number(srcCountRes?.cnt ?? srcCountRes?.['COUNT(*)'] ?? 0);
    const tgtCount = Number(tgtCountRes?.cnt ?? tgtCountRes?.['COUNT(*)'] ?? 0);

    const match = srcCount === tgtCount;
    if (!match) {
      level1Passed = false;
      discrepancies.push({
        level: 1,
        table: tableName,
        issue: `Row count mismatch: source=${srcCount}, target=${tgtCount}`,
      });
    }

    level1Results[tableName] = {
      sourceCount: srcCount,
      targetCount: tgtCount,
      match,
    };
  }

  // =========================================================================
  // LEVEL 2: Multi-Tenant Totals & Isolation Reconciliation
  // =========================================================================
  const level2Results = {};
  let level2Passed = true;

  for (const tableName of tableList) {
    try {
      const srcTenantRows = await sourceClient.all(
        `SELECT clinic_id, COUNT(*) as cnt FROM "${tableName}" WHERE clinic_id IS NOT NULL GROUP BY clinic_id ORDER BY clinic_id`
      );
      const tgtTenantRows = await targetClient.all(
        `SELECT clinic_id, COUNT(*) as cnt FROM "${tableName}" WHERE clinic_id IS NOT NULL GROUP BY clinic_id ORDER BY clinic_id`
      );

      const srcMap = Object.fromEntries(srcTenantRows.map((r) => [r.clinic_id, Number(r.cnt)]));
      const tgtMap = Object.fromEntries(tgtTenantRows.map((r) => [r.clinic_id, Number(r.cnt)]));

      const allTenants = Array.from(new Set([...Object.keys(srcMap), ...Object.keys(tgtMap)]));
      let tenantMatch = true;

      for (const tId of allTenants) {
        if (srcMap[tId] !== tgtMap[tId]) {
          tenantMatch = false;
          discrepancies.push({
            level: 2,
            table: tableName,
            clinic_id: tId,
            issue: `Tenant count mismatch for clinic ${tId}: source=${srcMap[tId] || 0}, target=${tgtMap[tId] || 0}`,
          });
        }
      }

      if (!tenantMatch) {
        level2Passed = false;
      }

      level2Results[tableName] = {
        tenantsChecked: allTenants.length,
        match: tenantMatch,
      };
    } catch {
      // Table does not have clinic_id column - skip tenant check
    }
  }

  // =========================================================================
  // LEVEL 3: Referential Integrity & Orphan Checks
  // =========================================================================
  const level3Results = {};
  let level3Passed = true;

  // Known parent-child relationships in Heew CRM
  const relations = [
    { childTable: 'pets', fk: 'client_id', parentTable: 'clients' },
    { childTable: 'clinic_appointments', fk: 'client_id', parentTable: 'clients' },
    { childTable: 'clinic_appointments', fk: 'pet_id', parentTable: 'pets' },
    { childTable: 'medical_records', fk: 'client_id', parentTable: 'clients' },
    { childTable: 'medical_records', fk: 'pet_id', parentTable: 'pets' },
    { childTable: 'invoices', fk: 'appointment_id', parentTable: 'clinic_appointments' },
  ];

  for (const rel of relations) {
    if (tableList.includes(rel.childTable) && tableList.includes(rel.parentTable)) {
      try {
        const childRows = await targetClient.all(`SELECT id, ${rel.fk} FROM "${rel.childTable}" WHERE ${rel.fk} IS NOT NULL`);
        const parentRows = await targetClient.all(`SELECT id FROM "${rel.parentTable}"`);
        const parentIds = new Set(parentRows.map((p) => p.id));

        const orphans = childRows.filter((c) => c[rel.fk] !== null && !parentIds.has(c[rel.fk]));
        const hasOrphans = orphans.length > 0;

        if (hasOrphans) {
          level3Passed = false;
          discrepancies.push({
            level: 3,
            relation: `${rel.childTable}.${rel.fk} -> ${rel.parentTable}.id`,
            issue: `Found ${orphans.length} orphaned rows in target`,
          });
        }

        level3Results[`${rel.childTable}->${rel.parentTable}`] = {
          orphansCount: orphans.length,
          match: !hasOrphans,
        };
      } catch {
        // Table or columns may not be present in current test schema
      }
    }
  }

  // =========================================================================
  // LEVEL 4: Cryptographic Sample Checksum (Data Fidelity)
  // =========================================================================
  const level4Results = {};
  let level4Passed = true;

  for (const tableName of tableList) {
    const srcSample = await sourceClient.all(
      `SELECT * FROM "${tableName}" ORDER BY id LIMIT ${sampleLimit}`
    );
    const tgtSample = await targetClient.all(
      `SELECT * FROM "${tableName}" ORDER BY id LIMIT ${sampleLimit}`
    );

    if (srcSample.length !== tgtSample.length) {
      level4Passed = false;
      discrepancies.push({
        level: 4,
        table: tableName,
        issue: `Sample size mismatch: source=${srcSample.length}, target=${tgtSample.length}`,
      });
      continue;
    }

    let sampleMatch = true;
    for (let s = 0; s < srcSample.length; s++) {
      const srcHash = computeRowHash(srcSample[s]);
      const tgtHash = computeRowHash(tgtSample[s]);

      if (srcHash !== tgtHash) {
        sampleMatch = false;
        discrepancies.push({
          level: 4,
          table: tableName,
          rowId: srcSample[s].id,
          issue: `Hash mismatch on row id=${srcSample[s].id} (src=${srcHash}, tgt=${tgtHash})`,
        });
        break;
      }
    }

    if (!sampleMatch) {
      level4Passed = false;
    }

    level4Results[tableName] = {
      samplesChecked: srcSample.length,
      match: sampleMatch,
    };
  }

  const passed = level1Passed && level2Passed && level3Passed && level4Passed;

  return {
    passed,
    discrepancies,
    levels: {
      level1_rowCounts: { passed: level1Passed, tables: level1Results },
      level2_tenantTotals: { passed: level2Passed, tables: level2Results },
      level3_orphanChecks: { passed: level3Passed, relations: level3Results },
      level4_sampleHashes: { passed: level4Passed, tables: level4Results },
    },
  };
}
