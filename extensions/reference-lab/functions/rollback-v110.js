module.exports = async function(context, { storage, console }) {
  console.info("[MIGRATION_ROLLBACK] Running rollback for v1.1.0 in clinic:", context.clinicId);
  await storage.delete("migration_v110_stats");
  return { success: true, rolledBack: true };
};
