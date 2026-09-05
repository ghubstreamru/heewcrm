module.exports = async function(context, { storage, console }) {
  console.info("[LIFECYCLE] onRollback hook triggered for clinic:", context.clinicId, "from:", context.trigger?.fromVersion, "to:", context.trigger?.toVersion);
  await storage.set("rollback_history", {
    rolledBackAt: new Date().toISOString(),
    fromVersion: context.trigger?.fromVersion,
    toVersion: context.trigger?.toVersion,
    reason: context.trigger?.error || null,
  });
  return { success: true, rolledBack: true };
};
