module.exports = async function(context, { storage, console }) {
  console.info("Исполнение onRollback для ru.vetmed.telecom-sms к версии:", context.extensionVersion);
  const state = (await storage.get("telecom_state")) || {};
  state.rolledBackAt = new Date().toISOString();
  state.version = context.extensionVersion;
  await storage.set("telecom_state", state);
  return { success: true };
};
