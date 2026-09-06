import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDatabaseClient } from '../src-server/db/database-client.js';
import {
  initializeRuntimeInfrastructure,
} from '../src-server/infrastructure/runtime-services.js';
import { enqueueJob, claimNextJob, completeJob } from '../src-server/jobs/job-queue.js';
import { registerWorker, sendWorkerHeartbeat } from '../src-server/jobs/worker-locking.js';
import { tickScheduler } from '../src-server/jobs/job-scheduler.js';
import {
  createEncryptedBackup,
  pruneExpiredBackups,
  getBackupDetails,
  BACKUP_TIERS,
  BACKUP_STATUS,
} from '../src-server/backup/backup-service.js';

/**
 * Runtime Infrastructure Wiring Smoke Test (D5.3/D5.4 activation)
 * Проверяет, что boot-инициализация создаёт все таблицы, воркер регистрируется
 * с heartbeat, очередь задач исполняется (claim -> complete), а шифрованный бэкап
 * создаётся и регистрируется в database_backups.
 */

async function main() {
  console.log('=== Тесты активации runtime-инфраструктуры D5.3/D5.4 ===');

  const testDir = fs.mkdtempSync(path.join(os.tmpdir(), 'heew-runtime-'));
  const tempDbFile = path.join(testDir, 'source.db');
  const backupDir = path.join(testDir, 'backups');

  process.env.HEEW_BACKUP_ENCRYPTION_KEY = `test-backup-key-${Date.now()}`;

  const client = await createDatabaseClient({ dialect: 'sqlite', connectionString: tempDbFile, filename: tempDbFile });

  try {
    // 1. Инициализация всех инфраструктурных схем
    console.log('1. initializeRuntimeInfrastructure создаёт таблицы D5.3/D5.4');
    await initializeRuntimeInfrastructure(client);
    const tables = await client.all(
      "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('job_queue','job_dead_letter_queue','worker_heartbeats','job_schedules','database_backups')"
    );
    const names = tables.map((r) => r.name).sort();
    assert.deepEqual(names, ['database_backups', 'job_dead_letter_queue', 'job_queue', 'job_schedules', 'worker_heartbeats'].sort());
    console.log('   OK: таблицы', names.join(', '));

    // 2. Регистрация воркера и heartbeat
    console.log('2. Регистрация воркера и heartbeat');
    await registerWorker({ client, workerId: 'platform-worker-test', pid: 9999 });
    await sendWorkerHeartbeat({ client, workerId: 'platform-worker-test', activeJobsCount: 0 });
    const hb = await client.get('SELECT worker_id, status, last_heartbeat_at FROM worker_heartbeats WHERE worker_id = ?', ['platform-worker-test']);
    assert.ok(hb, 'Heartbeat должен существовать');
    assert.equal(hb.status, 'alive');
    assert.ok(hb.last_heartbeat_at, 'Время последнего heartbeat заполнено');
    console.log('   OK: воркер жив, heartbeat актуален');

    // 3. Очередь задач: enqueue -> claim -> complete
    console.log('3. Очередь задач: enqueue -> claim -> complete');
    const enqueued = await enqueueJob({ client, clinicId: 101, jobType: 'test.job', payload: { ok: true } });
    const claimed = await claimNextJob({ client, workerId: 'platform-worker-test', clinicId: 101 });
    assert.equal(claimed.id, enqueued.id);
    assert.equal(claimed.status, 'running');
    const completed = await completeJob({ client, jobId: claimed.id, clinicId: 101, resultPayload: { done: true } });
    assert.equal(completed.status, 'completed');
    console.log('   OK: задача отработана до completed');

    // 4. Планировщик на пустых расписаниях
    console.log('4. tickScheduler на пустых расписаниях');
    const tick = await tickScheduler({ client });
    assert.deepEqual(tick.enqueuedJobs, []);
    assert.equal(tick.processedSchedulesCount, 0);
    console.log('   OK: планировщик безопасен без расписаний');

    // 5. Шифрованный бэкап и регистрация в реестре
    console.log('5. Создание шифрованного бэкапа (AES-256-GCM)');
    const backup = await createEncryptedBackup({
      client,
      backupDir,
      tier: BACKUP_TIERS.HOURLY,
      sourceFilePath: tempDbFile,
    });
    assert.ok(backup.backupId);
    assert.ok(fs.existsSync(backup.encryptedPath), 'Шифрованный файл создан');
    assert.ok(fs.existsSync(backup.manifestPath), 'Манифест создан');
    const entry = await getBackupDetails({ client, backupId: backup.backupId });
    assert.equal(entry.status, BACKUP_STATUS.COMPLETED);
    assert.equal(entry.tier, BACKUP_TIERS.HOURLY);
    console.log('   OK: бэкап', backup.backupId, 'зарегистрирован как completed');

    // 6. Prune не удаляет последнюю копию (минимум 1)
    console.log('6. pruneExpiredBackups сохраняет минимум одну копию');
    const pruned = await pruneExpiredBackups({ client, backupDir });
    assert.equal(pruned.prunedCount, 0);
    assert.ok(pruned.preservedCount >= 1, 'Минимум одна копия сохраняется');
    console.log('   OK: ротация безопасна');

    // 7. Повторная инициализация идемпотентна
    console.log('7. Повторная инициализация (идемпотентность)');
    await initializeRuntimeInfrastructure(client);
    await initializeRuntimeInfrastructure(client);
    console.log('   OK: повторные вызовы не падают');

    console.log('\n==============================================================');
    console.log('  ВСЕ ТЕСТЫ АКТИВАЦИИ RUNTIME-ИНФРАСТРУКТУРЫ УСПЕШНО ПРОЙДЕНЫ!');
    console.log('==============================================================\n');
  } finally {
    await client.close();
    try {
      fs.rmSync(testDir, { recursive: true, force: true });
    } catch {}
    delete process.env.HEEW_BACKUP_ENCRYPTION_KEY;
  }
}

main().catch((err) => {
  console.error('[CRITICAL] Ошибка выполнения тестов runtime-инфраструктуры:', err);
  process.exit(1);
});