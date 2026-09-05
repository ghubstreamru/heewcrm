module.exports = async function(context, { crm, storage, console }) {
  console.info("[SYNC_PENDING] Checking pending lab referrals for clinic:", context.clinicId);

  const referrals = await crm.records.find({
    objectCode: "lab_referral",
    limit: 100,
  });

  const pending = referrals.filter((r) =>
    r.values?.referral_status === "registered" ||
    r.values?.referral_status === "in_transit" ||
    r.values?.referral_status === "analyzing"
  );

  console.info(`[SYNC_PENDING] Found ${pending.length} pending referrals to sync`);

  const syncStats = {
    totalChecked: referrals.length,
    pendingCount: pending.length,
    syncedAt: new Date().toISOString(),
  };

  await storage.set("last_schedule_sync", syncStats);

  return {
    success: true,
    stats: syncStats,
  };
};
