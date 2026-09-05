module.exports = async function(context, { storage, console }) {
  console.info("[LIFECYCLE] onInstall hook triggered for clinic:", context.clinicId, "version:", context.trigger?.version);
  await storage.set("install_state", {
    installedAt: new Date().toISOString(),
    version: context.trigger?.version || "1.0.0",
    status: "initialized",
  });
  return { success: true, installed: true };
};
