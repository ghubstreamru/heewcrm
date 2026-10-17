const crypto = require('crypto');
const sqlite3 = require('sqlite3');
const DB = '/opt/crm/database.sqlite';

const db = new sqlite3.Database(DB);
const run = (sql, p = []) => new Promise((res, rej) => db.run(sql, p, function (e) { e ? rej(e) : res(this); }));
const get = (sql, p = []) => new Promise((res, rej) => db.get(sql, p, (e, r) => (e ? rej(e) : res(r))));
const all = (sql, p = []) => new Promise((res, rej) => db.all(sql, p, (e, r) => (e ? rej(e) : res(r))));

(async () => {
  const old = await get("SELECT m.* FROM ai_platform_models m WHERE m.model_id='gemini-3.7-flash' AND m.status='published'");
  if (!old) { console.log('NOTHING TO DO: published gemini-3.7-flash model not found'); db.close(); return; }
  const dup = await get("SELECT id FROM ai_platform_models WHERE model_id='gemini-3.6-flash' AND status='published'");
  if (dup) { console.log('ALREADY MIGRATED: published gemini-3.6-flash exists:', dup.id); db.close(); return; }

  await run('BEGIN IMMEDIATE');
  try {
    const id = crypto.randomUUID();
    await run(
      "INSERT INTO ai_platform_models (id,provider_id,code,model_id,name,capabilities_json,data_classes_json,quality_tier,speed_tier,context_window,status) VALUES (?,?,?,?,?,?,?,?,?,?,'published')",
      [id, old.provider_id, 'gemini_36_flash', 'gemini-3.6-flash', 'Gemini 3.6 Flash', old.capabilities_json, old.data_classes_json, old.quality_tier, old.speed_tier, old.context_window]
    );
    const price = await get("SELECT input_micro_usd_per_million,output_micro_usd_per_million,credit_multiplier_bps FROM ai_model_prices WHERE model_id=? ORDER BY version DESC LIMIT 1", [old.id]);
    if (!price) throw new Error('no price row for old model');
    await run(
      "INSERT INTO ai_model_prices (id,model_id,version,input_micro_usd_per_million,output_micro_usd_per_million,credit_multiplier_bps) VALUES (?,?,1,?,?,?)",
      [crypto.randomUUID(), id, price.input_micro_usd_per_million, price.output_micro_usd_per_million, price.credit_multiplier_bps]
    );
    await run("UPDATE ai_platform_models SET status='deactivated',updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='published'", [old.id]);
    await run("UPDATE ai_tenant_settings SET default_model_id=?,updated_at=CURRENT_TIMESTAMP WHERE default_model_id=?", [id, old.id]);
    await run("INSERT INTO audit_log (clinic_id,account_id,membership_id,action,entity_type,entity_id,payload) VALUES (NULL,NULL,NULL,'ai_platform_model.create','ai_platform_model',?,?)", [id, JSON.stringify({ code: 'gemini_36_flash', modelId: 'gemini-3.6-flash', replaced: old.code, priceCopied: true })]);
    await run("INSERT INTO audit_log (clinic_id,account_id,membership_id,action,entity_type,entity_id,payload) VALUES (NULL,NULL,NULL,'ai_platform_model.update','ai_platform_model',?,?)", [old.id, JSON.stringify({ status: 'deactivated', reason: 'upstream latency/error; replaced by gemini-3.6-flash' })]);
    await run('COMMIT');
    console.log('MIGRATED new model id:', id);
  } catch (err) {
    await run('ROLLBACK');
    console.log('FAILED, rolled back:', err.message);
    db.close();
    process.exitCode = 1;
    return;
  }

  // Verify effective tenant catalog selection (auto routing, cheapest compatible for personal+medical, text+structured_output)
  const rows = await all(`SELECT m.id,m.code,m.model_id,m.status,m.data_classes_json,m.capabilities_json,pr.input_micro_usd_per_million,pr.output_micro_usd_per_million,pr.credit_multiplier_bps
    FROM ai_platform_models m JOIN ai_platform_providers p ON p.id=m.provider_id JOIN ai_platform_credentials c ON c.provider_id=p.id
    JOIN ai_model_prices pr ON pr.id=(SELECT id FROM ai_model_prices WHERE model_id=m.id AND effective_from<=CURRENT_TIMESTAMP AND (effective_to IS NULL OR effective_to>CURRENT_TIMESTAMP) ORDER BY version DESC LIMIT 1)
    WHERE m.status='published' AND p.status='active'`);
  const compatible = rows.filter((r) => {
    const classes = JSON.parse(r.data_classes_json); const caps = JSON.parse(r.capabilities_json);
    return ['personal', 'medical'].every((c) => classes.includes(c)) && ['text', 'structured_output'].every((c) => caps.includes(c));
  }).map((r) => ({ ...r, estimated: Math.max(1, Math.ceil(((r.input_micro_usd_per_million * 2000 + r.output_micro_usd_per_million * 500) / 1e6) * (r.credit_multiplier_bps || 12500) / 1e4 / 1000)) }))
    .sort((a, b) => a.estimated - b.estimated);
  console.log('published models:', rows.map((r) => `${r.code}(${r.model_id})`).join(', '));
  console.log('auto-routing pick for copilot:', compatible[0] ? `${compatible[0].code} (${compatible[0].model_id})` : 'NONE');
  db.close();
})();
