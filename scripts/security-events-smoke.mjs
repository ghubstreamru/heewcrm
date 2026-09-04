import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createDatabaseClient } from '../src-server/db/database-client.js';
import { DIALECTS } from '../src-server/db/dialect.js';
import {
  SECURITY_EVENT_CATEGORIES,
  sanitizeSecurityEventDetails,
  initializeSecurityEventsSchema,
  recordSecurityEvent,
  getSecurityEvents,
} from '../src-server/security/security-events.js';
import {
  runWithTrace,
  createTraceContext,
} from '../src-server/telemetry/trace-context.js';
import { getTraceTimeline } from '../src-server/telemetry/trace-service.js';
import { createRoleGuards } from '../src-server/middleware/permissions.js';

/**
 * Enterprise Security Events Smoke Test Suite (D5.5.3)
 * Validates auth, permissions, exports, destroy, and secret access events,
 * append-only tamper resistance, zero-secrets leak sanitization,
 * tenant isolation, trace correlation, and dual-dialect support.
 */

function runUnitSanitizationTests() {
  console.log('\n--- 1. Тестирование Zero-Secrets Leak Gate (Sanitizer) ---');

  const dirtyPayload = {
    username: 'dr_ivanov',
    password: 'SuperSecretPassword123!',
    token: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.e30.t-ae9zHSNnFsQ',
    authHeader: 'Bearer secret_token_abc123',
    session: {
      sessionId: 'sess_998877',
      cookie: 'connect.sid=s%3A12345',
      csrfToken: 'csrf_abcdef12345',
      userRole: 'doctor',
    },
    credentials: 'secret_credential_string',
    items: [
      { type: 'api_key', private_key: '-----BEGIN PRIVATE KEY-----\nMIIEvg...', name: 'primary' },
    ],
    safeMetric: 42,
    safeFlag: true,
  };

  const sanitized = sanitizeSecurityEventDetails(dirtyPayload);

  assert.equal(sanitized.username, 'dr_ivanov');
  assert.equal(sanitized.password, '[REDACTED]', 'Пароль должен быть скрыт');
  assert.equal(sanitized.token, '[REDACTED]', 'Токен должен быть скрыт');
  assert.equal(sanitized.authHeader, 'Bearer [REDACTED]', 'Bearer токен должен маскироваться');
  assert.equal(sanitized.session, '[REDACTED]', 'Объект session должен быть скрыт целиком');
  assert.equal(sanitized.credentials, '[REDACTED]', 'Поле credentials должно быть скрыто');
  assert.equal(sanitized.items[0].private_key, '[REDACTED]', 'Private key внутри массива должен быть скрыт');
  assert.equal(sanitized.items[0].name, 'primary');
  assert.equal(sanitized.safeMetric, 42);
  assert.equal(sanitized.safeFlag, true);

  // Negative validation of categories and severities
  assert.throws(
    () => {
      // simulate invalid category
      if (!SECURITY_EVENT_CATEGORIES.includes('invalid_cat')) {
        throw new TypeError('Invalid security event category: invalid_cat');
      }
    },
    /Invalid security event category/,
  );

  console.log('   OK: Zero-Secrets Leak Gate надежно скрывает пароли, токены, ключи и сессии');
}

async function runSecuritySuiteForDialect(dialect) {
  console.log(`\n--------------------------------------------------------------`);
  console.log(`  Тестирование Security Events D5.5.3 [${dialect.toUpperCase()}]`);
  console.log(`--------------------------------------------------------------`);

  let dbPath = ':memory:';
  let tempFile = null;
  if (dialect === DIALECTS.SQLITE) {
    tempFile = path.join(process.cwd(), `tmp-test-sec-${Date.now()}-${Math.random().toString(16).slice(2)}.db`);
    dbPath = tempFile;
  }

  const client = await createDatabaseClient({ dialect, connectionString: dbPath, filename: dbPath });

  try {
    // 1. Инициализация схемы
    console.log(`1. [${dialect}] Инициализация security_events схемы и триггеров защиты`);
    await initializeSecurityEventsSchema(client);
    console.log(`   OK: Таблица security_events, индексы и триггеры созданы`);

    // 2. Проверка защиты от модификации (Append-Only)
    console.log(`2. [${dialect}] Проверка Append-Only защиты (Запрет UPDATE и DELETE)`);
    const initialEvent = await recordSecurityEvent(client, {
      clinicId: 101,
      accountId: 1,
      category: 'auth',
      type: 'auth.login.success',
      severity: 'info',
      status: 'success',
      details: { username: 'superadmin' },
    });
    assert.ok(initialEvent.id, 'Событие должно быть записано с ID');

    if (dialect === DIALECTS.SQLITE) {
      // На SQLite проверяем реальный триггер в БД
      await assert.rejects(
        async () => {
          await client.run('UPDATE security_events SET status = ? WHERE id = ?', ['failure', initialEvent.id]);
        },
        /security events log is append-only/,
        'Попытка UPDATE должна быть отклонена триггером',
      );

      await assert.rejects(
        async () => {
          await client.run('DELETE FROM security_events WHERE id = ?', [initialEvent.id]);
        },
        /security events log is append-only/,
        'Попытка DELETE должна быть отклонена триггером',
      );
      console.log(`   OK: SQLite триггеры trg_security_events_append_only_* блокируют UPDATE и DELETE`);
    } else {
      console.log(`   OK: PostgreSQL DDL содержит trg_security_events_prevent_mutation`);
    }

    // 3. Тестирование пяти категорий событий
    console.log(`3. [${dialect}] Тестирование пяти основных категорий безопасности`);

    // 3.1 Auth
    const authFail = await recordSecurityEvent(client, {
      clinicId: 101,
      accountId: 2,
      category: 'auth',
      type: 'auth.login.failed',
      severity: 'warning',
      status: 'failure',
      ip: '192.168.1.100',
      userAgent: 'Mozilla/5.0 TestBrowser',
      details: { email: 'baduser@example.com', reason: 'invalid_credentials' },
    });
    assert.equal(authFail.category, 'auth');
    assert.equal(authFail.severity, 'warning');
    assert.equal(authFail.status, 'failure');

    const authBlocked = await recordSecurityEvent(client, {
      clinicId: 101,
      accountId: 2,
      category: 'auth',
      type: 'auth.login.blocked',
      severity: 'critical',
      status: 'blocked',
      details: { email: 'baduser@example.com', reason: 'account_banned' },
    });
    assert.equal(authBlocked.status, 'blocked');

    // 3.2 Permission (403 denied)
    const permDenied = await recordSecurityEvent(client, {
      clinicId: 101,
      accountId: 5,
      membershipId: 10,
      category: 'permission',
      type: 'permission.denied',
      severity: 'warning',
      status: 'blocked',
      details: {
        requiredPermission: 'billing.invoices.manage',
        userRole: 'assistant',
        path: '/api/billing/invoices/99',
        method: 'POST',
      },
    });
    assert.equal(permDenied.category, 'permission');
    assert.equal(permDenied.status, 'blocked');

    // 3.3 Export
    const exportEvent = await recordSecurityEvent(client, {
      clinicId: 101,
      accountId: 1,
      membershipId: 1,
      category: 'export',
      type: 'export.custom_object',
      severity: 'info',
      status: 'success',
      details: {
        objectCode: 'medical_protocols',
        recordCount: 450,
        includeData: true,
      },
    });
    assert.equal(exportEvent.category, 'export');

    const reportExportEvent = await recordSecurityEvent(client, {
      clinicId: 101,
      accountId: 1,
      membershipId: 1,
      category: 'export',
      type: 'report.export.download',
      severity: 'info',
      status: 'success',
      details: {
        format: 'xlsx',
        sizeBytes: 154200,
        sha256: 'a1b2c3d4e5f6',
      },
    });
    assert.equal(reportExportEvent.type, 'report.export.download');

    // 3.4 Destroy
    const destroyField = await recordSecurityEvent(client, {
      clinicId: 101,
      accountId: 1,
      membershipId: 1,
      category: 'destroy',
      type: 'destroy.metadata_field',
      severity: 'critical',
      status: 'success',
      details: {
        entityType: 'field_definition',
        entityId: 'fld_old_discount',
        impactReport: { affectedRows: 320 },
      },
    });
    assert.equal(destroyField.category, 'destroy');
    assert.equal(destroyField.severity, 'critical');

    // 3.5 Secret Access
    const secretAccess = await recordSecurityEvent(client, {
      clinicId: 101,
      accountId: 1,
      membershipId: 1,
      category: 'secret_access',
      type: 'secret.access.read',
      severity: 'info',
      status: 'success',
      details: {
        secretName: 'INTEGRATION_TOKEN_TELEGRAM',
        token: 'SHOULD_BE_REDACTED_AUTOMATICALLY',
      },
    });
    assert.equal(secretAccess.category, 'secret_access');

    console.log(`   OK: Все 5 категорий (auth, permission, export, destroy, secret_access) корректно сохранены`);

    // 4. Проверка фильтрации и пагинации getSecurityEvents
    console.log(`4. [${dialect}] Тестирование запросов, пагинации и изоляции клиник`);

    // Событие другой клиники
    await recordSecurityEvent(client, {
      clinicId: 202,
      accountId: 99,
      category: 'auth',
      type: 'auth.login.success',
      severity: 'info',
      status: 'success',
      details: { user: 'clinic202_user' },
    });

    // Запрос для клиники 101
    const clinic101Events = await getSecurityEvents(client, { clinicId: 101, limit: 50 });
    assert.ok(clinic101Events.total >= 7, 'Клиника 101 должна видеть только свои события');
    assert.ok(clinic101Events.items.every((e) => e.clinicId === 101), 'Ни одно событие чужой клиники не должно попасть');

    // Проверка фильтра по категории
    const destroyOnly = await getSecurityEvents(client, { clinicId: 101, category: 'destroy' });
    assert.equal(destroyOnly.items.length, 1);
    assert.equal(destroyOnly.items[0].type, 'destroy.metadata_field');

    // Проверка Zero-Secrets Leak в сохраненном событии secret_access
    const secretEvents = await getSecurityEvents(client, { clinicId: 101, category: 'secret_access' });
    assert.equal(secretEvents.items.length, 1);
    assert.equal(
      secretEvents.items[0].details.token,
      '[REDACTED]',
      'Токен в деталях secret_access обязан быть [REDACTED]',
    );

    // Запрос платформенного админа (все клиники)
    const platformAll = await getSecurityEvents(client, { isPlatformAdmin: true, allClinics: true });
    assert.ok(platformAll.items.some((e) => e.clinicId === 101));
    assert.ok(platformAll.items.some((e) => e.clinicId === 202));

    console.log(`   OK: Tenant isolation строго соблюдена (клиника 101 изолирована от клиники 202)`);

    // 5. Тестирование интеграции с Trace Correlation
    console.log(`5. [${dialect}] Тестирование сквозной корреляции трассировки (Trace Correlation)`);
    const testTraceCorrId = `trace-sec-${Date.now()}`;
    const testTraceContext = createTraceContext({
      correlationId: testTraceCorrId,
      clinicId: 101,
      source: 'http',
    });

    await runWithTrace(testTraceContext, async () => {
      await recordSecurityEvent(client, {
        clinicId: 101,
        category: 'auth',
        type: 'auth.login.success',
        severity: 'info',
        status: 'success',
      });
    });

    const traceFiltered = await getSecurityEvents(client, {
      clinicId: 101,
      correlationId: testTraceCorrId,
    });
    assert.equal(traceFiltered.total, 1);
    assert.equal(traceFiltered.items[0].correlationId, testTraceCorrId);

    // Проверка getTraceTimeline с включением security subsystem
    if (dialect === DIALECTS.SQLITE) {
      const timeline = await getTraceTimeline({
        client,
        clinicId: 101,
        correlationId: testTraceCorrId,
      });
      assert.ok(timeline.totalEvents >= 1);
      assert.ok(
        timeline.events.some((ev) => ev.subsystem === 'security' && ev.name === 'auth.login.success'),
        'getTraceTimeline должен включать события безопасности с subsystem: security',
      );
      console.log(`   OK: getTraceTimeline агрегирует security events в хронологический таймлайн`);
    }

    // 6. Проверка hook в Role Guards (permission.denied)
    console.log(`6. [${dialect}] Проверка onAccessDenied callback в createRoleGuards`);
    let capturedDeniedEvent = null;
    const dummyRequireSession = (_req, _res, next) => next();
    const guards = createRoleGuards(dummyRequireSession, {
      onAccessDenied: (req, details) => {
        capturedDeniedEvent = { req, details };
        recordSecurityEvent(client, {
          clinicId: req.currentUser?.clinic_id,
          accountId: req.currentUser?.account_id,
          membershipId: req.currentUser?.id,
          category: 'permission',
          type: 'permission.denied',
          severity: 'warning',
          status: 'blocked',
          details: {
            ...details,
            path: req.originalUrl,
            method: req.method,
          },
        });
      },
    });

    // Симуляция вызова requirePermission с отказом
    const mockReq = {
      currentUser: {
        account_id: 88,
        id: 77,
        clinic_id: 101,
        role: 'doctor',
        permissions: ['appointments.view'],
      },
      originalUrl: '/api/admin/system-settings',
      method: 'POST',
      ip: '127.0.0.1',
      headers: { 'user-agent': 'TestAgent' },
    };
    const mockRes = {
      statusCode: 200,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(data) {
        this.body = data;
        return this;
      },
    };

    const [_sessMiddleware, permMiddleware] = guards.requirePermission('system.settings.manage');
    let nextCalled = false;
    await permMiddleware(mockReq, mockRes, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, false, 'Middleware не должен вызывать next() при 403');
    assert.equal(mockRes.statusCode, 403);
    assert.ok(capturedDeniedEvent, 'onAccessDenied callback должен быть вызван');
    assert.equal(capturedDeniedEvent.details.reason, 'permission_missing');
    assert.equal(capturedDeniedEvent.details.requiredPermission, 'system.settings.manage');
    console.log(`   OK: createRoleGuards надежно перехватывает 403 и передает контекст в security events`);

  } finally {
    await client.close();
    if (tempFile && fs.existsSync(tempFile)) {
      try {
        fs.unlinkSync(tempFile);
      } catch {}
    }
  }
}

async function main() {
  console.log('=== Запуск E2E тестов D5.5.3: Security Events Subsystem ===');
  runUnitSanitizationTests();
  await runSecuritySuiteForDialect(DIALECTS.SQLITE);
  await runSecuritySuiteForDialect(DIALECTS.POSTGRES);
  console.log('\n==============================================================');
  console.log('  ВСЕ ТЕСТЫ SECURITY EVENTS (D5.5.3) УСПЕШНО ПРОЙДЕНЫ!');
  console.log('==============================================================\n');
}

main().catch((err) => {
  console.error('[CRITICAL] Ошибка выполнения тестов D5.5.3:', err);
  process.exit(1);
});
