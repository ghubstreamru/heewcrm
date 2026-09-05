module.exports = async function(context, { crm, storage, console }) {
  console.info("[MIGRATION] Running migration migrateToV110 for clinic:", context.clinicId);
  // Находим существующие направления lab_referral и проставляем priority = 'standard'
  const referrals = await crm.records.find({
    objectCode: "lab_referral",
    limit: 100,
  });

  let updatedCount = 0;
  for (const ref of referrals) {
    if (!ref.values?.priority) {
      await crm.records.update({
        objectCode: "lab_referral",
        id: ref.id,
        data: { priority: "standard" },
      });
      updatedCount++;
    }
  }

  await storage.set("migration_v110_stats", {
    migratedAt: new Date().toISOString(),
    updatedCount,
  });

  console.info(`[MIGRATION] migrateToV110 completed. Updated ${updatedCount} referrals`);
  return { success: true, updatedCount };
};
