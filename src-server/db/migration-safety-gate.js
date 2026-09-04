/**
 * Migration Safety Gate (D5.1.4)
 * Enforces mutual exclusion between database migration cutover phases and Workflow/AI execution.
 * Prevents compound failure modes and dirty cutovers.
 */

export const MIGRATION_PHASES = Object.freeze({
  IDLE: 'IDLE',
  PREPARING: 'PREPARING',
  TRANSFERRING: 'TRANSFERRING',
  VERIFYING: 'VERIFYING',
  CUTOVER: 'CUTOVER',
  COMPLETED: 'COMPLETED',
  ROLLED_BACK: 'ROLLED_BACK',
});

const ACTIVE_MIGRATION_PHASES = new Set([
  MIGRATION_PHASES.PREPARING,
  MIGRATION_PHASES.TRANSFERRING,
  MIGRATION_PHASES.VERIFYING,
  MIGRATION_PHASES.CUTOVER,
]);

export class MigrationSafetyGate {
  constructor() {
    this.phase = MIGRATION_PHASES.IDLE;
    this.metadata = null;
    this.lockedAt = null;
  }

  /**
   * Current migration phase
   */
  getPhase() {
    return this.phase;
  }

  /**
   * Whether migration is currently in an active, non-idle state
   */
  isMigrationActive() {
    return ACTIVE_MIGRATION_PHASES.has(this.phase);
  }

  /**
   * Sets migration phase with metadata
   * @param {string} phase - One of MIGRATION_PHASES
   * @param {object} [metadata]
   */
  setMigrationPhase(phase, metadata = {}) {
    if (!Object.values(MIGRATION_PHASES).includes(phase)) {
      throw new Error(`[CRITICAL] Неизвестная фаза миграции: ${phase}`);
    }

    this.phase = phase;
    this.metadata = {
      ...metadata,
      updatedAt: new Date().toISOString(),
    };

    if (this.isMigrationActive() && !this.lockedAt) {
      this.lockedAt = new Date().toISOString();
    } else if (!this.isMigrationActive()) {
      this.lockedAt = null;
    }
  }

  /**
   * Checks if migration cutover can be initiated.
   * Requires zero running/queued workflows and zero active AI runs.
   * @param {object} params
   * @param {number} params.activeWorkflowsCount - count of active/queued workflows
   * @param {number} params.activeAiRunsCount - count of active AI tool executions
   * @returns {{ allowed: boolean, status: number, error?: string }}
   */
  canInitiateMigrationCutover({ activeWorkflowsCount = 0, activeAiRunsCount = 0 } = {}) {
    if (activeWorkflowsCount > 0) {
      return {
        allowed: false,
        status: 409,
        error: `Запуск миграции БД заблокирован: обнаружено ${activeWorkflowsCount} активных задач Workflow. Дождитесь завершения очереди (quiescence).`,
      };
    }

    if (activeAiRunsCount > 0) {
      return {
        allowed: false,
        status: 409,
        error: `Запуск миграции БД заблокирован: выполняется ${activeAiRunsCount} активных запросов AI Copilot/Agents. Дождитесь завершения сессий.`,
      };
    }

    return { allowed: true, status: 200 };
  }

  /**
   * Asserts preconditions before initiating migration cutover
   */
  assertMigrationPreconditions(params) {
    const check = this.canInitiateMigrationCutover(params);
    if (!check.allowed) {
      const err = new Error(`[CRITICAL] ${check.error}`);
      err.status = check.status;
      throw err;
    }
  }

  /**
   * Checks if Workflow execution is allowed
   * @returns {{ allowed: boolean, status: number, error?: string }}
   */
  canExecuteWorkflow() {
    if (this.isMigrationActive()) {
      return {
        allowed: false,
        status: 409,
        error: `Выполнение автоматизаций Workflow заблокировано: база данных находится в фазе миграции [${this.phase}].`,
      };
    }

    return { allowed: true, status: 200 };
  }

  /**
   * Checks if autonomous AI execution / tool mutation is allowed
   * @returns {{ allowed: boolean, status: number, error?: string }}
   */
  canExecuteAiAgent() {
    if (this.isMigrationActive()) {
      return {
        allowed: false,
        status: 409,
        error: `Автономные действия AI Copilot/Agents заблокированы: база данных находится в фазе миграции [${this.phase}].`,
      };
    }

    return { allowed: true, status: 200 };
  }

  /**
   * Validates whether a feature flag transition is safe regarding migration
   * @param {string} flagCode - Feature flag code being modified
   * @param {boolean} targetEnabled - Whether flag is being enabled
   * @returns {{ allowed: boolean, status: number, error?: string }}
   */
  canToggleFeatureFlag(flagCode, targetEnabled) {
    const isWorkflowOrAiFlag =
      flagCode.startsWith('workflow') ||
      flagCode.startsWith('ai_') ||
      flagCode === 'copilot';

    if (targetEnabled && isWorkflowOrAiFlag && this.isMigrationActive()) {
      return {
        allowed: false,
        status: 409,
        error: `Первое включение флага [${flagCode}] запрещено во время активной фазы миграции базы данных [${this.phase}]. Завершите миграцию перед релизом новых подсистем.`,
      };
    }

    return { allowed: true, status: 200 };
  }

  /**
   * Returns current safety gate status report
   */
  getStatus() {
    return {
      phase: this.phase,
      isMigrationActive: this.isMigrationActive(),
      lockedAt: this.lockedAt,
      metadata: this.metadata,
      capabilities: {
        workflowAllowed: !this.isMigrationActive(),
        aiAllowed: !this.isMigrationActive(),
      },
    };
  }

  /**
   * Reset to idle
   */
  reset() {
    this.phase = MIGRATION_PHASES.IDLE;
    this.metadata = null;
    this.lockedAt = null;
  }
}

// Global singleton instance for system runtime
export const globalMigrationSafetyGate = new MigrationSafetyGate();
