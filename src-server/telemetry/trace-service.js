import { DIALECTS } from '../db/dialect.js';
import { queryLogs } from './logger.js';

/**
 * Enterprise Distributed Trace Correlation & Inspection Service for Heew CRM
 * Implements D5.5.1: Request/Job/Workflow/AI/Audit trace correlation
 * Links all subsystems into a unified chronological timeline with strict tenant isolation.
 */

/**
 * Initializes necessary trace correlation schema columns and indexes
 * across audit_log, job_queue, and job_dead_letter_queue.
 * @param {import('../db/database-client.js').DatabaseClient} client
 */
export async function initializeTraceCorrelationSchema(client) {
  if (!client) throw new Error('[CRITICAL] Database client is required');

  // 1. audit_log correlation column and index
  try {
    await client.exec('ALTER TABLE audit_log ADD COLUMN correlation_id TEXT DEFAULT NULL');
  } catch {
    // Column may already exist
  }

  try {
    await client.exec('CREATE INDEX IF NOT EXISTS idx_audit_log_correlation ON audit_log(clinic_id, correlation_id)');
  } catch {
    // Index may already exist or table not yet created
  }

  // 2. job_queue correlation column and index
  try {
    await client.exec('ALTER TABLE job_queue ADD COLUMN correlation_id TEXT DEFAULT NULL');
  } catch {
    // Column may already exist
  }

  try {
    await client.exec('ALTER TABLE job_queue ADD COLUMN parent_job_id INTEGER DEFAULT NULL');
  } catch {
    // Column may already exist
  }

  try {
    await client.exec('CREATE INDEX IF NOT EXISTS idx_job_queue_correlation ON job_queue(clinic_id, correlation_id)');
  } catch {
    // Index may already exist
  }

  // 3. job_dead_letter_queue correlation column and index
  try {
    await client.exec('ALTER TABLE job_dead_letter_queue ADD COLUMN correlation_id TEXT DEFAULT NULL');
  } catch {
    // Column may already exist
  }

  try {
    await client.exec('CREATE INDEX IF NOT EXISTS idx_dlq_correlation ON job_dead_letter_queue(clinic_id, correlation_id)');
  } catch {
    // Index may already exist
  }
}

/**
 * Aggregates a comprehensive distributed trace timeline for a given correlationId
 * within the strict boundary of a clinic (Tenant Isolation).
 *
 * @param {object} options
 * @param {import('../db/database-client.js').DatabaseClient} options.client
 * @param {number|string} options.clinicId
 * @param {string} options.correlationId
 * @returns {Promise<object>} Trace timeline and summary
 */
export async function getTraceTimeline({ client, clinicId, correlationId }) {
  if (!client) throw new Error('[CRITICAL] Database client is required');
  const tenantId = Number(clinicId);
  if (!Number.isInteger(tenantId) || tenantId <= 0) {
    throw new Error('[CRITICAL] Valid clinicId is required for tenant isolation');
  }
  const cleanCorrelationId = String(correlationId || '').trim();
  if (!cleanCorrelationId) {
    throw new Error('[CRITICAL] correlationId must be a non-empty string');
  }

  const isPg = client.dialect === DIALECTS.POSTGRES;
  const events = [];
  const subsystems = new Set();
  let hasErrors = false;

  // 1. Query In-Memory Structured Logs
  try {
    const logsResult = queryLogs({
      clinicId: tenantId,
      correlationId: cleanCorrelationId,
      limit: 200,
    });

    if (logsResult && Array.isArray(logsResult.items)) {
      for (const log of logsResult.items) {
        subsystems.add('http');
        if (log.levelNumber >= 50) hasErrors = true;
        events.push({
          id: `log_${log.id}`,
          subsystem: 'http',
          type: 'http_log',
          timestamp: log.timestamp,
          level: log.level,
          name: log.message,
          durationMs: log.durationMs,
          status: log.levelNumber >= 50 ? 'error' : (log.levelNumber >= 40 ? 'warning' : 'success'),
          details: {
            http: log.http,
            service: log.service,
            error: log.error,
            metadata: log.metadata,
          },
        });
      }
    }
  } catch {
    // Logging subsystem failure should not abort trace retrieval
  }

  // 2. Query Append-Only Audit Log
  try {
    const auditSql = isPg
      ? `SELECT id, clinic_id, account_id, membership_id, action, entity_type, entity_id, payload, correlation_id, created_at
         FROM audit_log WHERE clinic_id = $1 AND correlation_id = $2 ORDER BY id ASC`
      : `SELECT id, clinic_id, account_id, membership_id, action, entity_type, entity_id, payload, correlation_id, created_at
         FROM audit_log WHERE clinic_id = ? AND correlation_id = ? ORDER BY id ASC`;

    const auditRows = await client.all(auditSql, [tenantId, cleanCorrelationId]);
    if (auditRows && auditRows.length > 0) {
      subsystems.add('audit');
      for (const row of auditRows) {
        let parsedPayload = null;
        if (row.payload) {
          try {
            parsedPayload = typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload;
          } catch {
            parsedPayload = row.payload;
          }
        }
        events.push({
          id: `audit_${row.id}`,
          subsystem: 'audit',
          type: 'audit_event',
          timestamp: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
          level: 'INFO',
          name: `audit.${row.action}`,
          status: 'success',
          details: {
            action: row.action,
            entityType: row.entity_type,
            entityId: row.entity_id,
            accountId: row.account_id,
            membershipId: row.membership_id,
            payload: parsedPayload,
          },
        });
      }
    }
  } catch {
    // audit_log table or correlation_id column might not be queried if empty
  }

  // 3. Query Background Jobs (job_queue)
  try {
    const jobSql = isPg
      ? `SELECT * FROM job_queue WHERE clinic_id = $1 AND correlation_id = $2 ORDER BY id ASC`
      : `SELECT * FROM job_queue WHERE clinic_id = ? AND correlation_id = ? ORDER BY id ASC`;

    const jobRows = await client.all(jobSql, [tenantId, cleanCorrelationId]);
    if (jobRows && jobRows.length > 0) {
      subsystems.add('job');
      for (const job of jobRows) {
        if (job.status === 'failed') hasErrors = true;
        events.push({
          id: `job_${job.id}`,
          subsystem: 'job',
          type: 'job_queue',
          timestamp: job.created_at ? new Date(job.created_at).toISOString() : new Date().toISOString(),
          level: job.status === 'failed' ? 'ERROR' : 'INFO',
          name: `job.${job.job_type}`,
          status: job.status,
          details: {
            jobId: job.id,
            jobType: job.job_type,
            priority: job.priority,
            attempts: job.attempts,
            maxAttempts: job.max_attempts,
            progressPercent: job.progress_percent,
            progressMessage: job.progress_message,
            lastError: job.last_error,
            parentJobId: job.parent_job_id,
            scheduledFor: job.scheduled_for,
            startedAt: job.started_at,
            completedAt: job.completed_at,
          },
        });
      }
    }
  } catch {
    // job_queue might not exist in sandbox
  }

  // 4. Query Dead Letter Queue (job_dead_letter_queue)
  try {
    const dlqSql = isPg
      ? `SELECT * FROM job_dead_letter_queue WHERE clinic_id = $1 AND correlation_id = $2 ORDER BY id ASC`
      : `SELECT * FROM job_dead_letter_queue WHERE clinic_id = ? AND correlation_id = ? ORDER BY id ASC`;

    const dlqRows = await client.all(dlqSql, [tenantId, cleanCorrelationId]);
    if (dlqRows && dlqRows.length > 0) {
      subsystems.add('job');
      hasErrors = true;
      for (const dlq of dlqRows) {
        events.push({
          id: `dlq_${dlq.id}`,
          subsystem: 'job',
          type: 'job_dead_letter',
          timestamp: dlq.isolated_at ? new Date(dlq.isolated_at).toISOString() : new Date().toISOString(),
          level: 'ERROR',
          name: `job_dlq.${dlq.job_type}`,
          status: 'isolated',
          details: {
            dlqId: dlq.id,
            originalJobId: dlq.original_job_id,
            jobType: dlq.job_type,
            failureReason: dlq.failure_reason,
            errorDetails: dlq.error_details,
            poisonSeverity: dlq.poison_severity,
            replayStatus: dlq.replay_status,
          },
        });
      }
    }
  } catch {
    // dlq table might not exist
  }

  // 5. Query Workflow Runs & Steps (workflow_runs & workflow_run_steps)
  try {
    const wfSql = isPg
      ? `SELECT * FROM workflow_runs WHERE clinic_id = $1 AND correlation_id = $2 ORDER BY created_at ASC`
      : `SELECT * FROM workflow_runs WHERE clinic_id = ? AND correlation_id = ? ORDER BY created_at ASC`;

    const wfRows = await client.all(wfSql, [tenantId, cleanCorrelationId]);
    if (wfRows && wfRows.length > 0) {
      subsystems.add('workflow');
      for (const wf of wfRows) {
        if (wf.status === 'failed') hasErrors = true;
        events.push({
          id: `wf_run_${wf.id}`,
          subsystem: 'workflow',
          type: 'workflow_run',
          timestamp: wf.created_at ? new Date(wf.created_at).toISOString() : new Date().toISOString(),
          level: wf.status === 'failed' ? 'ERROR' : 'INFO',
          name: `workflow.run (${wf.trigger_type})`,
          status: wf.status,
          details: {
            runId: wf.id,
            workflowDefinitionId: wf.workflow_definition_id,
            triggerType: wf.trigger_type,
            errorMessage: wf.error_message,
            startedAt: wf.started_at,
            finishedAt: wf.finished_at,
          },
        });

        // Query steps for this workflow run
        try {
          const stepsSql = isPg
            ? `SELECT * FROM workflow_run_steps WHERE clinic_id = $1 AND run_id = $2 ORDER BY created_at ASC`
            : `SELECT * FROM workflow_run_steps WHERE clinic_id = ? AND run_id = ? ORDER BY created_at ASC`;
          const steps = await client.all(stepsSql, [tenantId, wf.id]);
          for (const step of steps || []) {
            if (step.status === 'failed') hasErrors = true;
            events.push({
              id: `wf_step_${step.id}`,
              subsystem: 'workflow',
              type: 'workflow_step',
              timestamp: step.created_at ? new Date(step.created_at).toISOString() : new Date().toISOString(),
              level: step.status === 'failed' ? 'ERROR' : 'INFO',
              name: `workflow.step.${step.node_type}`,
              status: step.status,
              details: {
                stepId: step.id,
                nodeId: step.node_id,
                nodeType: step.node_type,
                attempt: step.attempt,
                errorMessage: step.error_message,
                startedAt: step.started_at,
                finishedAt: step.finished_at,
              },
            });
          }
        } catch {
          // steps query failure
        }
      }
    }
  } catch {
    // workflow_runs table might not exist
  }

  // 6. Query AI Runs (ai_runs)
  try {
    const aiSql = isPg
      ? `SELECT * FROM ai_runs WHERE clinic_id = $1 AND correlation_id = $2 ORDER BY created_at ASC`
      : `SELECT * FROM ai_runs WHERE clinic_id = ? AND correlation_id = ? ORDER BY created_at ASC`;

    const aiRows = await client.all(aiSql, [tenantId, cleanCorrelationId]);
    if (aiRows && aiRows.length > 0) {
      subsystems.add('ai');
      for (const ai of aiRows) {
        if (ai.status === 'failed') hasErrors = true;
        events.push({
          id: `ai_${ai.id}`,
          subsystem: 'ai',
          type: 'ai_run',
          timestamp: ai.created_at ? new Date(ai.created_at).toISOString() : new Date().toISOString(),
          level: ai.status === 'failed' ? 'ERROR' : 'INFO',
          name: `ai.${ai.purpose}`,
          status: ai.status,
          details: {
            runId: ai.id,
            modelId: ai.model_id,
            agentId: ai.agent_id,
            purpose: ai.purpose,
            inputTokens: ai.input_tokens,
            outputTokens: ai.output_tokens,
            credits: ai.credits,
            errorCode: ai.error_code,
            finishedAt: ai.finished_at,
          },
        });
      }
    }
  } catch {
    // ai_runs table might not exist
  }

  // 7. Query Security Events (security_events)
  try {
    const secSql = isPg
      ? `SELECT * FROM security_events WHERE clinic_id = $1 AND correlation_id = $2 ORDER BY created_at ASC`
      : `SELECT * FROM security_events WHERE clinic_id = ? AND correlation_id = ? ORDER BY created_at ASC`;

    const secRows = await client.all(secSql, [tenantId, cleanCorrelationId]);
    if (secRows && secRows.length > 0) {
      subsystems.add('security');
      for (const sec of secRows) {
        if (sec.status === 'blocked' || sec.status === 'failure' || sec.severity === 'critical') {
          hasErrors = true;
        }
        let parsedDetails = {};
        if (sec.details_json) {
          try {
            parsedDetails = JSON.parse(sec.details_json);
          } catch {
            parsedDetails = { raw: sec.details_json };
          }
        }
        events.push({
          id: `sec_${sec.id}`,
          subsystem: 'security',
          type: 'security_event',
          timestamp: sec.created_at ? new Date(sec.created_at).toISOString() : new Date().toISOString(),
          level: sec.severity === 'critical' ? 'CRITICAL' : sec.severity === 'warning' ? 'WARNING' : 'INFO',
          name: sec.event_type,
          status: sec.status,
          details: {
            category: sec.event_category,
            severity: sec.severity,
            actorType: sec.actor_type,
            ip: sec.ip_address,
            userAgent: sec.user_agent,
            accountId: sec.account_id,
            membershipId: sec.membership_id,
            ...parsedDetails,
          },
        });
      }
    }
  } catch {
    // security_events table might not exist
  }

  // 8. Sort all events chronologically (earliest first)
  events.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

  const startedAt = events.length > 0 ? events[0].timestamp : null;
  const finishedAt = events.length > 0 ? events[events.length - 1].timestamp : null;
  const durationMs = (startedAt && finishedAt)
    ? Math.max(0, new Date(finishedAt).getTime() - new Date(startedAt).getTime())
    : 0;

  return {
    correlationId: cleanCorrelationId,
    clinicId: tenantId,
    totalEvents: events.length,
    subsystems: Array.from(subsystems),
    hasErrors,
    startedAt,
    finishedAt,
    durationMs,
    rootEvent: events.length > 0 ? events[0] : null,
    events,
  };
}
