import assert from 'node:assert/strict';
import {
  MigrationSafetyGate,
  MIGRATION_PHASES,
  globalMigrationSafetyGate,
} from '../src-server/db/migration-safety-gate.js';

console.log('=== Запуск тестов D5.1.4: Migration Safety Gate (Изоляция миграции от Workflow/AI) ===\n');

async function main() {
  const gate = new MigrationSafetyGate();

  // Contract 1: Initial Idle State
  console.log('1. Проверка исходного состояния (IDLE)');
  assert.equal(gate.getPhase(), MIGRATION_PHASES.IDLE);
  assert.equal(gate.isMigrationActive(), false);

  const wfIdleCheck = gate.canExecuteWorkflow();
  assert.equal(wfIdleCheck.allowed, true);
  assert.equal(wfIdleCheck.status, 200);

  const aiIdleCheck = gate.canExecuteAiAgent();
  assert.equal(aiIdleCheck.allowed, true);
  assert.equal(aiIdleCheck.status, 200);

  const flagWfCheck = gate.canToggleFeatureFlag('workflow_engine', true);
  assert.equal(flagWfCheck.allowed, true);

  const flagAiCheck = gate.canToggleFeatureFlag('ai_copilot', true);
  assert.equal(flagAiCheck.allowed, true);
  console.log('   OK: В исходном состоянии IDLE выполнение и переключение флагов разрешены');

  // Contract 2: Active Migration Phases Block Workflow & AI
  console.log('2. Проверка взаимного исключения в активных фазах миграции');
  const activePhases = [
    MIGRATION_PHASES.PREPARING,
    MIGRATION_PHASES.TRANSFERRING,
    MIGRATION_PHASES.VERIFYING,
    MIGRATION_PHASES.CUTOVER,
  ];

  for (const phase of activePhases) {
    gate.setMigrationPhase(phase, { initiatedBy: 'admin', targetDialect: 'postgres' });
    assert.equal(gate.isMigrationActive(), true);

    // Workflow check
    const wfCheck = gate.canExecuteWorkflow();
    assert.equal(wfCheck.allowed, false, `Workflow должен быть заблокирован в фазе ${phase}`);
    assert.equal(wfCheck.status, 409);
    assert.ok(wfCheck.error.includes(phase));

    // AI check
    const aiCheck = gate.canExecuteAiAgent();
    assert.equal(aiCheck.allowed, false, `AI Agent должен быть заблокирован в фазе ${phase}`);
    assert.equal(aiCheck.status, 409);
    assert.ok(aiCheck.error.includes(phase));

    // Feature flag toggle check
    const flagCheck = gate.canToggleFeatureFlag('workflow_engine', true);
    assert.equal(flagCheck.allowed, false, `Включение флага workflow должно быть заблокировано в фазе ${phase}`);
    assert.equal(flagCheck.status, 409);

    const flagAiToggle = gate.canToggleFeatureFlag('ai_copilot', true);
    assert.equal(flagAiToggle.allowed, false, `Включение флага AI должно быть заблокировано в фазе ${phase}`);
    assert.equal(flagAiToggle.status, 409);
  }
  console.log('   OK: Все активные фазы миграции строго блокируют выполнение и активацию Workflow/AI');

  // Contract 3: Precondition Gate — Blocking Migration Cutover when Workflows are Active
  console.log('3. Проверка блокировки старта Cutover при активной очереди Workflow');
  gate.reset();
  const wfBusyCheck = gate.canInitiateMigrationCutover({
    activeWorkflowsCount: 5,
    activeAiRunsCount: 0,
  });
  assert.equal(wfBusyCheck.allowed, false);
  assert.equal(wfBusyCheck.status, 409);
  assert.ok(wfBusyCheck.error.includes('5 активных задач Workflow'));

  assert.throws(
    () => {
      gate.assertMigrationPreconditions({ activeWorkflowsCount: 5, activeAiRunsCount: 0 });
    },
    (err) => err.status === 409 && err.message.includes('5 активных задач Workflow')
  );

  // When drained to 0
  const wfDrainedCheck = gate.canInitiateMigrationCutover({
    activeWorkflowsCount: 0,
    activeAiRunsCount: 0,
  });
  assert.equal(wfDrainedCheck.allowed, true);
  console.log('   OK: Cutover блокируется при наличии активных Workflow до полного дренажа очереди');

  // Contract 4: Precondition Gate — Blocking Migration Cutover when AI Runs are Active
  console.log('4. Проверка блокировки старта Cutover при активных запросах AI Copilot/Agents');
  const aiBusyCheck = gate.canInitiateMigrationCutover({
    activeWorkflowsCount: 0,
    activeAiRunsCount: 2,
  });
  assert.equal(aiBusyCheck.allowed, false);
  assert.equal(aiBusyCheck.status, 409);
  assert.ok(aiBusyCheck.error.includes('2 активных запросов AI'));

  assert.throws(
    () => {
      gate.assertMigrationPreconditions({ activeWorkflowsCount: 0, activeAiRunsCount: 2 });
    },
    (err) => err.status === 409 && err.message.includes('2 активных запросов AI')
  );

  // When AI finishes
  const aiDoneCheck = gate.canInitiateMigrationCutover({
    activeWorkflowsCount: 0,
    activeAiRunsCount: 0,
  });
  assert.equal(aiDoneCheck.allowed, true);
  console.log('   OK: Cutover блокируется при наличии активных сессий AI до их завершения');

  // Contract 5: Post-Migration Stabilization (COMPLETED Phase)
  console.log('5. Проверка состояния после успешного завершения миграции (COMPLETED)');
  gate.setMigrationPhase(MIGRATION_PHASES.COMPLETED, {
    completedAt: new Date().toISOString(),
    sourceDialect: 'sqlite',
    targetDialect: 'postgres',
  });
  assert.equal(gate.isMigrationActive(), false);
  assert.equal(gate.canExecuteWorkflow().allowed, true);
  assert.equal(gate.canExecuteAiAgent().allowed, true);
  assert.equal(gate.canToggleFeatureFlag('workflow_engine', true).allowed, true);
  assert.equal(gate.canToggleFeatureFlag('ai_copilot', true).allowed, true);
  console.log('   OK: После статуса COMPLETED подсистемы Workflow и AI могут безопасно активироваться');

  // Contract 6: Rollback Phase Handling (ROLLED_BACK)
  console.log('6. Проверка состояния при откате миграции (ROLLED_BACK)');
  gate.setMigrationPhase(MIGRATION_PHASES.ROLLED_BACK, {
    rolledBackAt: new Date().toISOString(),
    reason: 'Simulated failure rehearsal',
  });
  assert.equal(gate.isMigrationActive(), false);
  const status = gate.getStatus();
  assert.equal(status.phase, MIGRATION_PHASES.ROLLED_BACK);
  assert.equal(status.capabilities.workflowAllowed, true);
  assert.equal(status.capabilities.aiAllowed, true);
  console.log('   OK: При откате миграции состояние корректно возвращается в базовый режим');

  // Contract 7: Global Singleton Availability
  console.log('7. Проверка глобального синглтона globalMigrationSafetyGate');
  assert.ok(globalMigrationSafetyGate instanceof MigrationSafetyGate);
  assert.equal(typeof globalMigrationSafetyGate.canExecuteWorkflow, 'function');
  assert.equal(typeof globalMigrationSafetyGate.canExecuteAiAgent, 'function');
  console.log('   OK: Глобальный синглтон инициализирован и доступен');

  console.log('\n==============================================================');
  console.log('  ВСЕ 7 КОНТРАКТОВ MIGRATION SAFETY GATE (D5.1.4) ПРОЙДЕНЫ!   ');
  console.log('==============================================================\n');
}

main().catch((err) => {
  console.error('[CRITICAL] Ошибка при тестировании Migration Safety Gate:', err);
  process.exit(1);
});
