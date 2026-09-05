module.exports = async function(context, { crm, storage, secrets, connections, console }) {
  console.info("[SYNC_PENDING] Checking pending lab referrals for clinic:", context.clinicId);

  // Доступ к защищенному секрету или OAuth-подключению
  const apiKey = (await secrets?.get("VETUNION_API_KEY")) || null;
  const oauthConn = (await connections?.get("vetunion_oauth")) || null;
  const hasAuth = Boolean(apiKey || oauthConn?.accessToken);

  const referrals = await crm.records.find({
    objectCode: "lab_referral",
    limit: 100,
  });

  const pending = referrals.filter((r) =>
    r.values?.referral_status === "registered" ||
    r.values?.referral_status === "in_transit" ||
    r.values?.referral_status === "analyzing"
  );

  console.info(`[SYNC_PENDING] Found ${pending.length} pending referrals to sync (auth: ${hasAuth ? "configured" : "pending"})`);

  const syncStats = {
    totalChecked: referrals.length,
    pendingCount: pending.length,
    hasAuth,
    syncedAt: new Date().toISOString(),
  };

  await storage.set("last_schedule_sync", syncStats);

  return {
    success: true,
    stats: syncStats,
  };
};
