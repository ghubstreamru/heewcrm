module.exports = async function(context, { storage, console }) {
  console.info("Исполнение onInstall для ru.vetmed.telecom-sms");
  await storage.set("telecom_state", {
    status: "initialized",
    installedVersion: context.extensionVersion || "1.0.0",
    installedAt: new Date().toISOString(),
  });
  return { success: true };
};
