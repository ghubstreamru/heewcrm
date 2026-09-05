import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import PizZip from 'pizzip';
import { createDatabaseClient } from '../src-server/db/database-client.js';
import { DIALECTS } from '../src-server/db/dialect.js';
import {
  initializeRetentionSchema,
  getRetentionPolicies,
  getEffectivePolicyForClass,
  setRetentionPolicy,
  evaluateRetentionStatus,
  RETENTION_CLASSES,
  DEFAULT_RF_RETENTION_POLICIES,
} from '../src-server/retention/retention-policy-service.js';
import {
  imposeLegalHold,
  releaseLegalHold,
  getActiveLegalHolds,
  isEntityUnderLegalHold,
  assertLegalHoldFree,
} from '../src-server/retention/legal-hold-service.js';
import {
  generateClinicExportBundle,
  getExportStatus,
  listClinicExports,
} from '../src-server/retention/clinic-export-service.js';
import {
  anonymizeClientPersonalData,
  purgeExpiredData,
  getDestructionActs,
} from '../src-server/retention/data-purge-service.js';
import { initializeSecurityEventsSchema } from '../src-server/security/security-events.js';

/**
 * Enterprise Retention Policies, Legal Hold & Export Smoke Test (D5.6)
 * Verifies Russian Federation 2026 statutory minimums (Hard Floor),
 * Legal Hold enforcement, portable export, and RKN Order 179 destruction acts
 * on both SQLite and PostgreSQL.
 */

async function runRetentionSmokeTestsForDialect(dialect) {
  console.log(`\n--------------------------------------------------------------`);
  console.log(`  Тестирование Retention, Legal Hold & Export D5.6 [${dialect.toUpperCase()}]`);
  console.log(`--------------------------------------------------------------`);

  let dbPath = ':memory:';
  let tempFile = null;

  if (dialect === DIALECTS.SQLITE) {
    tempFile = path.join(process.cwd(), `test_retention_${Date.now()}_${Math.random().toString(36).slice(2)}.db`);
    dbPath = tempFile;
  }

  const client = await createDatabaseClient({ dialect, connectionString: dbPath, filename: dbPath });

  try {
    // 0. Setup prerequisite core tables for clients, pets, appointments, files, security_events
    const isPg = dialect === DIALECTS.POSTGRES;
    const idType = isPg ? 'BIGSERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';

    await client.exec(`
      CREATE TABLE IF NOT EXISTS clients (
        id ${idType},
        clinic_id INTEGER NOT NULL,
        full_name TEXT NOT NULL,
        phone TEXT,
        email TEXT,
        address TEXT,
        notes TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS pets (
        id ${idType},
        clinic_id INTEGER NOT NULL,
        client_id INTEGER NOT NULL,
        name TEXT NOT NULL,
        species TEXT NOT NULL,
        breed TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS appointments (
        id ${idType},
        clinic_id INTEGER NOT NULL,
        client_id INTEGER NOT NULL,
        pet_id INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'completed',
        reason TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS file_metadata (
        id ${idType},
        clinic_id INTEGER NOT NULL,
        storage_key TEXT NOT NULL,
        file_name TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        retention_class TEXT NOT NULL DEFAULT 'operational',
        retention_until TIMESTAMP DEFAULT NULL,
        is_legal_hold BOOLEAN NOT NULL DEFAULT 0,
        deleted_at TIMESTAMP DEFAULT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await initializeSecurityEventsSchema(client);

    // 1. Инициализация схем Retention, Legal Hold, Exports, Destruction Acts
    console.log(`1. [${dialect}] Инициализация таблиц retention_policies, legal_holds, data_exports, destruction_acts`);
    await initializeRetentionSchema(client);

    const defaultPolicies = await getRetentionPolicies(client, null);
    assert.equal(defaultPolicies.length, DEFAULT_RF_RETENTION_POLICIES.length, 'Все 9 базовых классов РФ должны быть загружены');
    console.log(`   OK: Инициализированы ${defaultPolicies.length} законодательных политик РФ`);

    // 2. Проверка законодательных минимумов РФ (Hard Floor)
    console.log(`2. [${dialect}] Проверка Hard-Floor минимумов (Запрет нарушать 402-ФЗ и ГК РФ)`);
    const finPolicy = await getEffectivePolicyForClass(client, { dataClass: RETENTION_CLASSES.FINANCIAL });
    assert.equal(finPolicy.retentionDays, 1825, 'Финансы должны храниться не менее 5 лет (1825 дней)');
    assert.equal(finPolicy.minHardFloorDays, 1825);

    // Попытка клиники снизить срок хранения финансов до 1 года (365 дней) ОБЯЗАНА вызвать ошибку
    let hardFloorRejected = false;
    try {
      await setRetentionPolicy(client, {
        clinicId: 101,
        dataClass: RETENTION_CLASSES.FINANCIAL,
        retentionDays: 365, // Нарушение 402-ФЗ!
        user: 'admin_violator',
      });
    } catch (err) {
      hardFloorRejected = true;
      assert.ok(err.message.includes('Нарушение законодательства РФ'), 'Ошибка должна ссылаться на закон РФ');
      assert.ok(err.message.includes('1825'));
    }
    assert.equal(hardFloorRejected, true, 'Система обязана отвергнуть снижение срока финансов ниже 5 лет');

    // Разрешенное увеличение срока (например, клиника хочет хранить карты 5 лет вместо 3)
    const updateRes = await setRetentionPolicy(client, {
      clinicId: 101,
      dataClass: RETENTION_CLASSES.MEDICAL_CORE,
      retentionDays: 1825, // 5 лет > hard floor 1095
      actionOnExpiry: 'archive',
      user: 'head_doctor@clinic101.ru',
    });
    assert.equal(updateRes.success, true);
    assert.equal(updateRes.retentionDays, 1825);

    const clinicPolicies = await getRetentionPolicies(client, 101);
    const medPolicy = clinicPolicies.find((p) => p.dataClass === RETENTION_CLASSES.MEDICAL_CORE);
    assert.equal(medPolicy.retentionDays, 1825, 'Клиника должна иметь кастомный срок 5 лет');
    assert.equal(medPolicy.isCustom, true);

    const otherClinicPolicies = await getRetentionPolicies(client, 202);
    const otherMedPolicy = otherClinicPolicies.find((p) => p.dataClass === RETENTION_CLASSES.MEDICAL_CORE);
    assert.equal(otherMedPolicy.retentionDays, 1095, 'Другая клиника сохраняет системный дефолт 3 года');

    // Проверка функции расчета статуса retention
    const evalExpired = evaluateRetentionStatus({
      createdAt: new Date(Date.now() - 40 * 86400000).toISOString(),
      dataClass: RETENTION_CLASSES.FILES_EPHEMERAL,
      policy: defaultPolicies.find((p) => p.dataClass === RETENTION_CLASSES.FILES_EPHEMERAL),
    });
    assert.equal(evalExpired.isExpired, true);
    assert.equal(evalExpired.actionOnExpiry, 'purge');
    console.log(`   OK: Законодательный Hard-Floor 402-ФЗ / ГК РФ строго защищен от занижения`);

    // 3. Тестирование иерархического Legal Hold (Мораторий на удаление)
    console.log(`3. [${dialect}] Тестирование иерархического Legal Hold и блокировки удаления (409 Conflict)`);
    // Создаем тестового клиента, питомца и прием
    const insClientSql = isPg
      ? `INSERT INTO clients (clinic_id, full_name, phone, email, address) VALUES ($1, $2, $3, $4, $5) RETURNING id`
      : `INSERT INTO clients (clinic_id, full_name, phone, email, address) VALUES (?, ?, ?, ?, ?)`;
    const cRes = await client.run(insClientSql, [101, 'Иванов Иван Иванович', '+79991112233', 'ivan@example.ru', 'Москва, ул. Ленина 1']);
    const clientId = cRes?.id || cRes?.lastID || 1;

    const insPetSql = isPg
      ? `INSERT INTO pets (clinic_id, client_id, name, species) VALUES ($1, $2, $3, $4) RETURNING id`
      : `INSERT INTO pets (clinic_id, client_id, name, species) VALUES (?, ?, ?, ?)`;
    const pRes = await client.run(insPetSql, [101, clientId, 'Барсик', 'cat']);
    const petId = pRes?.id || pRes?.lastID || 1;

    const insApptSql = isPg
      ? `INSERT INTO appointments (clinic_id, client_id, pet_id, status, reason) VALUES ($1, $2, $3, $4, $5) RETURNING id`
      : `INSERT INTO appointments (clinic_id, client_id, pet_id, status, reason) VALUES (?, ?, ?, ?, ?)`;
    const aRes = await client.run(insApptSql, [101, clientId, petId, 'completed', 'Плановый осмотр']);
    const apptId = aRes?.id || aRes?.lastID || 1;

    // До наложения холда: проверка assertLegalHoldFree проходит успешно
    await assertLegalHoldFree(client, { clinicId: 101, entityType: 'client', entityId: clientId });
    await assertLegalHoldFree(client, { clinicId: 101, entityType: 'pet', entityId: petId });
    await assertLegalHoldFree(client, { clinicId: 101, entityType: 'appointment', entityId: apptId });

    // Накладываем Legal Hold на клиента (например, в связи с досудебной претензией)
    const holdRes = await imposeLegalHold(client, {
      clinicId: 101,
      scopeType: 'client',
      scopeId: clientId,
      reason: 'Досудебная претензия по качеству оказанной ветеринарной помощи',
      docketNumber: 'ПРЕТ-2026-89',
      user: 'legal_counsel@clinic101.ru',
    });
    assert.equal(holdRes.success, true);
    assert.ok(holdRes.holdId);

    // Проверяем иерархическое наследование моратория
    const clientCheck = await isEntityUnderLegalHold(client, { clinicId: 101, entityType: 'client', entityId: clientId });
    assert.equal(clientCheck.isHeld, true);
    assert.equal(clientCheck.docketNumber, 'ПРЕТ-2026-89');

    const petCheck = await isEntityUnderLegalHold(client, { clinicId: 101, entityType: 'pet', entityId: petId });
    assert.equal(petCheck.isHeld, true, 'Питомец клиента под холдом обязан автоматически наследовать hold');
    assert.equal(petCheck.holdScope, 'client');

    const apptCheck = await isEntityUnderLegalHold(client, { clinicId: 101, entityType: 'appointment', entityId: apptId });
    assert.equal(apptCheck.isHeld, true, 'Прием питомца клиента под холдом обязан наследовать hold');

    // Попытка анонимизировать или удалить клиента под холдом ОБЯЗАНА падать с 409 Conflict
    let anonymizeBlocked = false;
    try {
      await anonymizeClientPersonalData(client, {
        clinicId: 101,
        clientId,
        reason: 'Запрос на удаление данных',
      });
    } catch (err) {
      anonymizeBlocked = true;
      assert.equal(err.statusCode, 409, 'Ошибка должна возвращать HTTP 409 Conflict');
      assert.ok(err.message.includes('юридическим мораторием'));
    }
    assert.equal(anonymizeBlocked, true, 'Анонимизация данных под Legal Hold строго заблокирована');
    console.log(`   OK: Иерархический Legal Hold успешно защищает клиента, питомца и приемы с кодом 409`);

    // 4. Снятие Legal Hold
    console.log(`4. [${dialect}] Снятие моратория (Release Legal Hold) с обязательным обоснованием`);
    const releaseRes = await releaseLegalHold(client, {
      holdId: holdRes.holdId,
      clinicId: 101,
      releaseReason: 'Претензия урегулирована подписанием мирового соглашения',
      user: 'legal_counsel@clinic101.ru',
    });
    assert.equal(releaseRes.success, true);

    const checkAfterRelease = await isEntityUnderLegalHold(client, { clinicId: 101, entityType: 'client', entityId: clientId });
    assert.equal(checkAfterRelease.isHeld, false, 'После снятия холда сущность должна быть свободна');
    console.log(`   OK: Мораторий успешно снят с фиксацией в аудите безопасности`);

    // 5. Обезличивание клиента по 152-ФЗ с сохранением бухгалтерских регистров по 402-ФЗ
    console.log(`5. [${dialect}] Обезличивание ПДн (152-ФЗ) и генерация Акта по Приказу РКН № 179`);
    const anonRes = await anonymizeClientPersonalData(client, {
      clinicId: 101,
      clientId,
      reason: 'Заявление об отзыве согласия на обработку ПДн',
      user: 'dpo@clinic101.ru',
      commissionMembers: ['Главный врач Соколов А.В.', 'Юрист Петров И.С.'],
    });
    assert.equal(anonRes.success, true);
    assert.ok(anonRes.actNumber.startsWith('АКТ-ОБЕЗЛ-'));

    // Проверяем, что в таблице clients персональные данные затерты, но сам клиент существует
    const anonClient = await client.get(
      isPg ? 'SELECT * FROM clients WHERE id = $1' : 'SELECT * FROM clients WHERE id = ?',
      [clientId]
    );
    assert.equal(anonClient.full_name, `Обезличенный субъект #${clientId}`);
    assert.equal(anonClient.phone, '[ОБЕЗЛИЧЕНО]');
    assert.equal(anonClient.email, '[ОБЕЗЛИЧЕНО]');

    // При этом приемы и питомец сохранены для выполнения 402-ФЗ и истории лечения
    const petAfterAnon = await client.get(
      isPg ? 'SELECT * FROM pets WHERE id = $1' : 'SELECT * FROM pets WHERE id = ?',
      [petId]
    );
    assert.equal(petAfterAnon.name, 'Барсик', 'История питомца не должна удаляться');
    console.log(`   OK: Персональные данные обезличены, регистры сохранены, сформирован Акт РКН: ${anonRes.actNumber}`);

    // 6. Полный машиночитаемый экспорт клиники (Machine-Readable Portable Export)
    console.log(`6. [${dialect}] Генерация полного переносимого архива клиники (D5.6.3 Portable Export)`);
    const exportResult = await generateClinicExportBundle({
      client,
      clinicId: 101,
      requestedBy: 'owner@clinic101.ru',
    });

    assert.equal(exportResult.status, 'completed');
    assert.ok(exportResult.exportId);
    assert.ok(exportResult.buffer.length > 0, 'Архив должен содержать байты');
    assert.ok(exportResult.totalRecords >= 3, 'Архив должен содержать выгруженные записи');

    // Проверяем целостность сгенерированного ZIP архива
    const zip = new PizZip(exportResult.buffer);
    const manifestFile = zip.file('manifest.json');
    assert.ok(manifestFile, 'Архив обязан содержать manifest.json');

    const manifestParsed = JSON.parse(manifestFile.asText());
    assert.equal(manifestParsed.compliance, 'RF_LAW_DATA_PORTABILITY_2026');
    assert.equal(manifestParsed.clinicId, 101);
    assert.ok(manifestParsed.checksums['manifest.json'] || manifestParsed.manifestChecksum);
    assert.ok(zip.file('data/clients.jsonl'), 'Архив должен содержать clients.jsonl');
    assert.ok(zip.file('data/pets.jsonl'), 'Архив должен содержать pets.jsonl');

    const exportStatus = await getExportStatus(client, { exportId: exportResult.exportId, clinicId: 101 });
    assert.equal(exportStatus.status, 'completed');
    assert.equal(exportStatus.totalRecords, exportResult.totalRecords);
    console.log(`   OK: Сформирован архив выгрузки [${exportResult.exportId}]: ${exportResult.totalRecords} записей, ${exportResult.totalBytes} байт`);

    // 7. Проверяемая очистка и генерация Актов уничтожения по Приказу РКН № 179
    console.log(`7. [${dialect}] Проверяемая очистка просроченных файлов и Акт уничтожения РКН № 179`);
    // Вставляем просроченный файл
    const oldDate = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000).toISOString(); // 40 дней назад (> 30 дн)
    const insFileSql = isPg
      ? `INSERT INTO file_metadata (clinic_id, storage_key, file_name, size_bytes, retention_class, created_at)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`
      : `INSERT INTO file_metadata (clinic_id, storage_key, file_name, size_bytes, retention_class, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`;
    await client.run(insFileSql, [101, 'temp/export_old.pdf', 'export_old.pdf', 10240, 'ephemeral', oldDate]);

    const purgeRes = await purgeExpiredData(client, {
      clinicId: 101,
      dataClass: RETENTION_CLASSES.FILES_EPHEMERAL,
      user: 'system_daemon',
      commissionMembers: ['Инженер безопасности', 'Архивариус'],
    });

    assert.ok(purgeRes.purgedCount >= 1, 'Просроченный эфемерный файл должен быть очищен');
    assert.ok(purgeRes.actNumber.startsWith('АКТ-УНИЧТ-'), 'Должен быть выпущен официальный Акт по Приказу № 179');

    const destructionActs = await getDestructionActs(client, { clinicId: 101 });
    assert.ok(destructionActs.length >= 2, 'В клинике должно быть минимум 2 сформированных акта уничтожения');
    const lastAct = destructionActs[0];
    assert.ok(lastAct.actNumber);
    assert.ok(lastAct.sha256Checksum);
    assert.ok(lastAct.commissionMembers.length >= 2);
    console.log(`   OK: Выпущен Акт уничтожения ${lastAct.actNumber} с контрольной суммой SHA-256`);

    // 8. Проверка строгой потенантной изоляции (Tenant Isolation)
    console.log(`8. [${dialect}] Проверка потенантной изоляции (Tenant Isolation)`);
    const clinic202Acts = await getDestructionActs(client, { clinicId: 202 });
    assert.equal(clinic202Acts.length, 0, 'Клиника 202 не должна видеть акты клиники 101');

    const clinic202Exports = await listClinicExports(client, { clinicId: 202 });
    assert.equal(clinic202Exports.length, 0, 'Клиника 202 не должна видеть выгрузки клиники 101');

    const clinic202Holds = await getActiveLegalHolds(client, { clinicId: 202 });
    assert.equal(clinic202Holds.length, 0, 'Клиника 202 не должна видеть моратории клиники 101');
    console.log(`   OK: Потенантная изоляция полностью соблюдена`);

  } finally {
    if (tempFile && fs.existsSync(tempFile)) {
      try {
        fs.unlinkSync(tempFile);
      } catch {}
    }
  }
}

async function run() {
  console.log('=== Запуск тестов D5.6: Retention Policies, Legal Hold & Clinic Export ===');
  await runRetentionSmokeTestsForDialect(DIALECTS.SQLITE);
  await runRetentionSmokeTestsForDialect(DIALECTS.POSTGRES);
  console.log('\n==============================================================');
  console.log('  ВСЕ ТЕСТЫ RETENTION, LEGAL HOLD & EXPORT (D5.6) УСПЕШНО ПРОЙДЕНЫ!');
  console.log('==============================================================\n');
}

run().catch((err) => {
  console.error('\n[CRITICAL FAILURE] Retention smoke test failed:', err);
  process.exit(1);
});
