import assert from 'node:assert/strict';
import { openDatabase } from '../src-server/db/connection.js';
import {
  initializePlatformBilling,
  getPlans,
  createPlanAdmin,
  archivePlanAdmin,
  grantClinicTrust,
  getClinicTrustHistory,
  changeClinicPlan,
  getClinicPlanHistory,
  getClinicSubscription,
  getClinicsOnPlan,
} from '../src-server/platform-billing/platform-subscription-service.js';

const db = await openDatabase(':memory:');

try {
  await db.exec(`
    CREATE TABLE clinics (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      subdomain TEXT DEFAULT 'test',
      status TEXT DEFAULT 'active'
    );
    CREATE TABLE accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL
    );
    CREATE TABLE memberships (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER,
      account_id INTEGER,
      role TEXT,
      is_banned INTEGER DEFAULT 0
    );
    CREATE TABLE clinic_roles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER,
      code TEXT,
      status TEXT DEFAULT 'active'
    );
    CREATE TABLE membership_role_assignments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      membership_id INTEGER,
      role_id INTEGER
    );
    CREATE TABLE clinic_branches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      subdomain TEXT,
      name TEXT,
      status TEXT DEFAULT 'active'
    );
    CREATE TABLE audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER,
      account_id INTEGER,
      membership_id INTEGER,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      payload TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    INSERT INTO accounts (id, email) VALUES (99, 'support@example.com');
    INSERT INTO accounts (id, email) VALUES (100, 'admin@example.com');
    INSERT INTO clinics (id, name, subdomain, status) VALUES (1, 'Тестовая Клиника 1', 'clinic1', 'active');
    INSERT INTO clinics (id, name, subdomain, status) VALUES (2, 'Тестовая Клиника 2', 'clinic2', 'active');
  `);

  await initializePlatformBilling(db);
  console.log('[PASS] Tables and initial schema created');

  // 1. Проверяем планы по умолчанию
  const publicPlans = await getPlans(db);
  assert(publicPlans.length >= 3, 'Should have initial public plans');
  console.log('[PASS] Public plans count: ' + publicPlans.length);

  // 2. Создаем скрытый VIP-тариф
  const vipPlan = await createPlanAdmin(db, {
    code: 'vip_custom',
    name: 'VIP Индивидуальный',
    description: 'Индивидуальные условия для крупной сети',
    priceMonthlyRub: 19990,
    priceYearlyRub: 199900,
    isPublic: false,
    trialDays: 30,
    limits: {
      max_active_doctors: 50,
      max_branches: 10,
    },
    features: {
      inpatient: true,
      payroll: true,
      service_recipes: true,
      owner_portal: true,
      ai_copilot: true,
      external_labs: true,
      telephony: true,
    },
  });
  assert.equal(vipPlan.code, 'vip_custom');
  assert.equal(vipPlan.is_public, 0);
  assert.equal(vipPlan.trial_days, 30);
  assert.equal(vipPlan.trialDays, 30);

  // Скрытый тариф не должен быть в публичной выдаче getPlans
  const publicAfterVip = await getPlans(db);
  assert(!publicAfterVip.some(p => p.code === 'vip_custom'), 'VIP plan should not be public');

  // Но должен быть в выдаче для бэкофиса includeAll
  const allPlans = await getPlans(db, { includeAll: true });
  assert(allPlans.some(p => p.code === 'vip_custom'), 'VIP plan should be in includeAll list');
  console.log('[PASS] VIP hidden plan creation and visibility verified');

  // 3. Тестируем перевод клиники на VIP тариф
  const planChangeResult = await changeClinicPlan(db, {
    clinicId: 1,
    planCode: 'vip_custom',
    reason: 'Перевод по спецдоговору VIP-партнера',
    migrationPolicy: 'keep_indefinitely',
    actor: { accountId: 99, name: 'Алексей (Support L2)' },
  });
  assert.equal(planChangeResult.success, true);
  assert.equal(planChangeResult.toPlanCode, 'vip_custom');

  // Проверяем историю смены тарифа
  const planHistory = await getClinicPlanHistory(db, 1);
  assert.equal(planHistory.length, 1);
  assert.equal(planHistory[0].to_plan_code, 'vip_custom');
  assert.equal(planHistory[0].reason, 'Перевод по спецдоговору VIP-партнера');
  console.log('[PASS] Clinic plan change and history log verified');

  // Проверяем список клиник на тарифе vip_custom
  const clinicsOnVip = await getClinicsOnPlan(db, 'vip_custom');
  assert.equal(clinicsOnVip.length, 1);
  assert.equal(clinicsOnVip[0].id, 1);
  console.log('[PASS] getClinicsOnPlan verified');

  // 4. Тестируем валидацию выдачи обещанного платежа (траста)
  // 4.1 Ошибка без комментария
  let errComment = false;
  try {
    await grantClinicTrust(db, {
      clinicId: 1,
      days: 7,
      comment: '',
      actor: { accountId: 99, name: 'Алексей (Support L2)' },
    });
  } catch (e) {
    errComment = true;
    assert.equal(e.code, 'comment_required');
  }
  assert(errComment, 'Should throw comment_required error');

  // 4.2 Ошибка при недопустимом количестве дней
  let errDays = false;
  try {
    await grantClinicTrust(db, {
      clinicId: 1,
      days: 0,
      comment: 'Причина валидная',
      actor: { accountId: 99, name: 'Алексей (Support L2)' },
    });
  } catch (e) {
    errDays = true;
    assert.equal(e.code, 'invalid_days');
  }
  assert(errDays, 'Should throw invalid_days error');

  // 4.3 Успешная выдача траста на 5 дней
  const trust1 = await grantClinicTrust(db, {
    clinicId: 1,
    days: 5,
    comment: 'Ожидают согласования оплаты от бухгалтерии',
    actor: { accountId: 99, name: 'Алексей (Support L2)' },
  });
  assert.equal(trust1.success, true);
  assert.equal(trust1.daysGranted, 5);

  // Проверяем подписку клиники после траста
  const subAfterTrust1 = await getClinicSubscription(db, 1);
  assert.equal(subAfterTrust1.isTrustActive, true);
  assert(subAfterTrust1.trustDaysRemaining >= 4, 'Trust days remaining should be ~5');
  assert.equal(subAfterTrust1.features.inpatient, true);
  console.log('[PASS] Trust grant verified and active in subscription');

  // 4.4 Повторная выдача траста подряд (допустимо по ТЗ)
  const trust2 = await grantClinicTrust(db, {
    clinicId: 1,
    days: 10,
    comment: 'Продление: платежное поручение прислано на почту',
    actor: { accountId: 100, name: 'Супер Админ' },
  });
  assert.equal(trust2.success, true);
  assert.equal(trust2.daysGranted, 10);

  // Проверяем историю выдачи трастов
  const trustHistory = await getClinicTrustHistory(db, 1);
  assert.equal(trustHistory.length, 2);
  assert.equal(trustHistory[0].granted_by_name, 'Супер Админ');
  assert.equal(trustHistory[1].granted_by_name, 'Алексей (Support L2)');
  console.log('[PASS] Consecutive trust grants and history log verified');

  // 5. Тестируем архивацию тарифа
  const archiveResult = await archivePlanAdmin(db, 'clinic');
  assert.equal(archiveResult.success, true);
  assert.equal(archiveResult.isArchived, true);

  // Архивный тариф не отдается в публичном списке
  const publicAfterArchive = await getPlans(db);
  assert(!publicAfterArchive.some(p => p.code === 'clinic'), 'Archived plan must not be in public list');

  // Но отдается в includeAll с флагом isArchived
  const allAfterArchive = await getPlans(db, { includeAll: true });
  const archivedClinic = allAfterArchive.find(p => p.code === 'clinic');
  assert(archivedClinic, 'Archived plan must be in includeAll list');
  assert.equal(archivedClinic.is_archived, 1);
  console.log('[PASS] Plan archiving verified');

  console.log('\n--- ALL BILLING TESTS PASSED SUCCESSFULLY ---');
} finally {
  await db.close();
}
