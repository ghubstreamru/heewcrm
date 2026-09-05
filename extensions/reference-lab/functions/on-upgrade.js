module.exports = async function(context, { storage, console }) {
  console.info("[LIFECYCLE] onUpgrade hook triggered for clinic:", context.clinicId, "from:", context.trigger?.fromVersion, "to:", context.trigger?.toVersion);
  await storage.set("upgrade_history", {
    upgradedAt: new Date().toISOString(),
    fromVersion: context.trigger?.fromVersion,
    toVersion: context.trigger?.toVersion,
  });
  return { success: true, upgraded: true };
};
