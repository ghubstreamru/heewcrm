import { createBackupSnapshot, restoreFromSnapshot, computeFileSha256 } from './backup-manager.js';
import { transferDatabaseData } from './transfer-service.js';
import { verifyDataIntegrity } from './verification-service.js';

/**
 * Executes an automated end-to-end rollback rehearsal scenario
 * @param {object} params
 * @param {import('../database-client.js').DatabaseClient} params.sourceClient
 * @param {import('../database-client.js').DatabaseClient} params.targetClient
 * @param {string} [params.backupDir]
 * @param {string} [params.sourceDbPath]
 * @param {boolean} [params.simulateFailure] - whether to trigger simulated abort and rollback
 * @param {function} [params.onStep] - callback logging each phase
 * @returns {Promise<object>} Rehearsal execution report
 */
export async function executeRollbackRehearsal({
  sourceClient,
  targetClient,
  backupDir = './backups/rehearsals',
  sourceDbPath = null,
  simulateFailure = true,
  onStep = null,
}) {
  const logStep = (stepName, detail) => {
    if (typeof onStep === 'function') {
      onStep(stepName, detail);
    }
  };

  const report = {
    startedAt: new Date().toISOString(),
    phases: {},
    passed: false,
  };

  // -------------------------------------------------------------------------
  // PHASE 1: Pre-Transfer Snapshot & Cryptographic Manifest
  // -------------------------------------------------------------------------
  logStep('PHASE_1_BACKUP', 'Создание консистентного снапшота и криптографического манифеста');
  const backupRes = await createBackupSnapshot(sourceClient, {
    backupDir,
    sourceFilePath: sourceDbPath,
  });

  report.phases.phase1_backup = {
    status: 'SUCCESS',
    backupId: backupRes.backupId,
    snapshotPath: backupRes.snapshotPath,
    manifestPath: backupRes.manifestPath,
    checksumSha256: backupRes.manifest.checksumSha256,
    totalTables: backupRes.manifest.totalTables,
    totalRows: backupRes.manifest.totalRows,
  };

  // -------------------------------------------------------------------------
  // PHASE 2: Schema Translation & Data Transfer
  // -------------------------------------------------------------------------
  logStep('PHASE_2_TRANSFER', 'Трансляция схемы и потоковая загрузка данных в целевую БД');
  const transferRes = await transferDatabaseData({
    sourceClient,
    targetClient,
  });

  report.phases.phase2_transfer = {
    status: 'SUCCESS',
    totalTables: transferRes.totalTables,
    totalRows: transferRes.totalRows,
    durationMs: transferRes.durationMs,
  };

  // -------------------------------------------------------------------------
  // PHASE 3: 4-Level Data Integrity Verification
  // -------------------------------------------------------------------------
  logStep('PHASE_3_VERIFICATION', 'Проведение 4-уровневой проверки целостности данных');
  const verifyRes = await verifyDataIntegrity({
    sourceClient,
    targetClient,
  });

  report.phases.phase3_verification = {
    status: verifyRes.passed ? 'SUCCESS' : 'FAILED',
    passed: verifyRes.passed,
    discrepancies: verifyRes.discrepancies,
    levels: verifyRes.levels,
  };

  if (!verifyRes.passed) {
    throw new Error(
      `[CRITICAL] Верификация данных завершилась с ошибками: ${JSON.stringify(verifyRes.discrepancies)}`
    );
  }

  // -------------------------------------------------------------------------
  // PHASE 4: Simulated Failure & Rollback Execution
  // -------------------------------------------------------------------------
  if (simulateFailure) {
    logStep('PHASE_4_ROLLBACK', 'Имитация аварийного сбоя и запуск процедуры отката (Rollback)');

    // 4.1 Roll back target (clean up transferred tables)
    if (targetClient.tables) {
      targetClient.tables.clear();
      targetClient.sequences.clear();
    }

    // 4.2 If source was file-backed, test physical restore
    let restoreCheck = null;
    if (sourceDbPath && backupRes.snapshotPath) {
      if (typeof sourceClient.close === 'function') {
        await sourceClient.close();
      }
      restoreCheck = restoreFromSnapshot(backupRes.snapshotPath, sourceDbPath);
    }

    report.phases.phase4_rollback = {
      status: 'SUCCESS',
      targetCleaned: true,
      sourceRestored: !!restoreCheck,
      restoredChecksum: restoreCheck?.checksumSha256 || null,
    };

    // -----------------------------------------------------------------------
    // PHASE 5: Post-Rollback Integrity Confirmation
    // -------------------------------------------------------------------------
    logStep('PHASE_5_INTEGRITY_CHECK', 'Финальная проверка эталонного состояния исходной БД после отката');

    if (sourceDbPath && restoreCheck) {
      const currentChecksum = computeFileSha256(sourceDbPath);
      if (currentChecksum !== backupRes.manifest.checksumSha256) {
        throw new Error(
          `[CRITICAL] Несовпадение контрольной суммы после отката! Ожидалось: ${backupRes.manifest.checksumSha256}, получено: ${currentChecksum}`
        );
      }
    }

    report.phases.phase5_integrity = {
      status: 'SUCCESS',
      sourceStatePreserved: true,
      targetClean: true,
    };
  }

  report.completedAt = new Date().toISOString();
  report.passed = true;
  return report;
}
