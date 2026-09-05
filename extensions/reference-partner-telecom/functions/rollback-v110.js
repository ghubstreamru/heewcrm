module.exports = async function(context, { storage, console }) {
  console.info("Выполнение отката миграции rollbackV110 для ru.vetmed.telecom-sms");
  const stats = (await storage.get("sms_stats")) || { totalSent: 0, totalCost: 0 };
  delete stats.schemaVersion;
  delete stats.discountApplied;
  await storage.set("sms_stats", stats);
  return { success: true };
};
