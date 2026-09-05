module.exports = async function(context, { storage, console }) {
  console.info("Исполнение onUpgrade для ru.vetmed.telecom-sms до версии:", context.extensionVersion);
  const state = (await storage.get("telecom_state")) || {};
  state.upgradedAt = new Date().toISOString();
  state.version = context.extensionVersion;
  await storage.set("telecom_state", state);
  return { success: true };
};
