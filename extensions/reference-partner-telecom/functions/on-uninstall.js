module.exports = async function(context, { storage, console }) {
  console.info("Исполнение onUninstall для ru.vetmed.telecom-sms");
  await storage.set("telecom_state", {
    status: "uninstalled",
    uninstalledAt: new Date().toISOString(),
  });
  return { success: true };
};
