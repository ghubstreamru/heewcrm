module.exports = async function(context, { storage, console }) {
  console.info("[LIFECYCLE] onUninstall hook triggered for clinic:", context.clinicId, "version:", context.trigger?.version);
  await storage.set("uninstall_state", {
    uninstalledAt: new Date().toISOString(),
    version: context.trigger?.version || "1.0.0",
  });
  return { success: true, uninstalled: true };
};
