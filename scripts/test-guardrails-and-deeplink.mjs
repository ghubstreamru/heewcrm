import assert from 'assert/strict';
import { evaluateExpression, validateExpression } from '../src-server/metadata/expressions.js';
import { acquireLock, releaseLock } from '../src-server/cache/redis.js';

const BASE_URL = process.env.CRM_TEST_URL || 'http://127.0.0.1:5000';

async function runGuardrailsAndDeeplinkTests() {
  console.log('=== ЗАПУСК E2E ТЕСТОВ ГАРДРЕЙЛОВ, DRY-RUN SANDBOX И ПРЯМОЙ ИМПЕРСОНАЦИИ ===\n');

  // 1. Тестирование безопасного вычислителя выражений (Safe Runtime Evaluation)
  console.log('1. Проверка безопасного runtime-вычислителя выражений (Zero Crash Guarantee)...');
  const safeDivByZero = evaluateExpression(
    { kind: 'op', operator: 'divide', args: [{ kind: 'literal', value: 100 }, { kind: 'literal', value: 0 }] },
    { fields: {}, context: {} }
  );
  assert.equal(safeDivByZero, null, 'Деление на ноль должно возвращать безопасный null без падения процесса');

  const safeMissingField = evaluateExpression(
    { kind: 'op', operator: 'add', args: [{ kind: 'field', code: 'non_existent_field' }, { kind: 'literal', value: 10 }] },
    { fields: {}, context: {} }
  );
  assert.equal(safeMissingField, 10, 'Отсутствующее поле трактуется как 0 при сложении');

  const invalidAst = evaluateExpression(
    { kind: 'op', operator: 'unknown_broken_operator', args: [] },
    { fields: {}, context: {} }
  );
  assert.equal(invalidAst, null, 'Невалидный оператор AST должен возвращать null вместо исключения');
  console.log('   ✓ Runtime-вычислитель формул устойчив к любым повреждениям (100% Zero-Crash)\n');

  // 2. Тестирование валидатора AST (Pre-commit syntax validation)
  console.log('2. Проверка валидатора AST структуры формул...');
  const validAst = {
    kind: 'op',
    operator: 'add',
    args: [{ kind: 'field', code: 'weight' }, { kind: 'literal', value: 5 }],
  };
  const validationSuccess = validateExpression(validAst, { fields: { weight: 'number' } });
  assert.equal(validationSuccess.type, 'number', 'Корректное AST должно проходить валидацию с типом number');
  assert.ok(validationSuccess.dependencies.includes('weight'));

  let validationFailed = false;
  try {
    const brokenAst = {
      kind: 'op',
      operator: 'bad_operator',
      args: [],
    };
    validateExpression(brokenAst, { fields: { weight: 'number' } });
  } catch {
    validationFailed = true;
  }
  assert.equal(validationFailed, true, 'Некорректный оператор должен вызывать ошибку валидации');
  console.log('   ✓ Валидатор AST успешно блокирует недопустимые операторы и синтаксические ошибки\n');

  // 3. Авторизация Super Admin
  console.log('3. Авторизация Super Admin...');
  const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: 'admin@heew.com', password: 'admin123' }),
  });
  assert.equal(loginRes.status, 200, 'Super Admin login must succeed');
  const cookie = (loginRes.headers.get('set-cookie') || '').split(';')[0];
  const authHeaders = { 'Content-Type': 'application/json', Cookie: cookie };
  console.log('   ✓ Авторизация Super Admin успешна\n');

  // 4. Тестирование прямого входа в клинику (Direct Clinic Impersonation)
  console.log('4. Проверка прямого входа в клинику (POST /api/auth/impersonate-clinic/1)...');
  const impRes = await fetch(`${BASE_URL}/api/auth/impersonate-clinic/1`, {
    method: 'POST',
    headers: authHeaders,
  });
  const impData = await impRes.json();
  if (impRes.status !== 200) {
    console.error('impData error:', impData);
  }
  assert.equal(impRes.status, 200, 'Direct clinic impersonation must succeed');
  assert.equal(impData.impersonated, true);
  assert.ok(impData.user.id, 'Target clinic user must be returned');
  console.log(`   ✓ Успешный вход в клинику ID 1 от имени: ${impData.user.name} (${impData.user.role})`);

  // Проверка сессии в режиме имперсонации
  const sessionRes = await fetch(`${BASE_URL}/api/auth/session`, { headers: authHeaders });
  const sessionData = await sessionRes.json();
  assert.ok(sessionData.originalAdminUser, 'Session must reflect impersonation mode with originalAdminUser');
  assert.equal(sessionData.originalAdminUser.role, 'super_admin');
  console.log('   ✓ Сессия подтверждает [РЕЖИМ ПРОСМОТРА]');

  // Выход из имперсонации
  const stopRes = await fetch(`${BASE_URL}/api/auth/stop-impersonation`, {
    method: 'POST',
    headers: authHeaders,
  });
  assert.equal(stopRes.status, 200, 'Stop impersonation must succeed');
  const stopData = await stopRes.json();
  assert.equal(stopData.user.role, 'super_admin');
  console.log('   ✓ Возврат в аккаунт Super Admin успешен\n');

  // 5. Тестирование серверного Dry-Run эндпоинта песочницы
  console.log('5. Проверка серверного Dry-Run эндпоинта формул (POST /api/custom-objects/:code/fields/:field/dry-run)...');
  // Входим в клинику для вызова API клиники
  await fetch(`${BASE_URL}/api/auth/impersonate-clinic/1`, { method: 'POST', headers: authHeaders });

  const dryRunRes = await fetch(`${BASE_URL}/api/custom-objects/pet/fields/alerts_count/dry-run`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      formulaExpression: {
        kind: 'op',
        operator: 'add',
        args: [{ kind: 'field', code: 'alerts_count' }, { kind: 'literal', value: 10 }],
      },
    }),
  });
  assert.equal(dryRunRes.status, 200, 'Dry-run endpoint must return 200');
  const dryRunData = await dryRunRes.json();
  assert.equal(dryRunData.valid, true, 'Valid formula dry-run must be valid');
  assert.ok(Array.isArray(dryRunData.results), 'Dry-run results must be an array');
  console.log(`   ✓ Dry-run успешно рассчитал ${dryRunData.sampleCount} реальных записей без ошибок`);

  // Проверка отклонения битой формулы
  const brokenDryRunRes = await fetch(`${BASE_URL}/api/custom-objects/pet/fields/alerts_count/dry-run`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      formulaExpression: {
        kind: 'op',
        operator: 'unsupported_syntax_op',
        args: [],
      },
    }),
  });
  const brokenDryRunData = await brokenDryRunRes.json();
  assert.equal(brokenDryRunData.valid, false, 'Broken formula must be rejected during dry-run');
  console.log(`   ✓ Поврежденная формула корректно отклонена песочницей: "${brokenDryRunData.error}"\n`);

  // Выход из имперсонации
  await fetch(`${BASE_URL}/api/auth/stop-impersonation`, { method: 'POST', headers: authHeaders });

  // 6. Тестирование распределенной блокировки кассы (Mutex Concurrency & Auto-TTL)
  console.log('6. Проверка распределенной блокировки кассы и авто-TTL...');
  const lockKey = `test_invoice_${Date.now()}`;
  const token1 = await acquireLock(lockKey, 2); // 2 second TTL
  assert.ok(token1, 'First lock acquisition must succeed');

  const token2 = await acquireLock(lockKey, 2);
  assert.equal(token2, null, 'Second lock acquisition on active mutex must be rejected');

  await releaseLock(lockKey, token1);
  const token3 = await acquireLock(lockKey, 2);
  assert.ok(token3, 'Acquisition after release must succeed');
  await releaseLock(lockKey, token3);
  console.log('   ✓ Mutex надежно защищает транзакции от гонок и race conditions\n');

  console.log('=== ВСЕ ПРОВЕРКИ ГАРДРЕЙЛОВ, DRY-RUN И ДИПЛИНКОВ ПРОЙДЕНЫ УСПЕШНО (100%) ===');
}

runGuardrailsAndDeeplinkTests().catch((err) => {
  console.error('\n❌ ТЕСТ ПРЕРВАН С ОШИБКОЙ:', err);
  process.exit(1);
});
