module.exports = async function(context, { storage, console }) {
  const trigger = context.trigger || {};
  const recordId = trigger.recordId;
  const record = trigger.record || {};
  const barcode = record.values?.barcode || "unknown";

  console.info(`[ON_REFERRAL_CREATED] New lab referral created: ${recordId}, barcode: ${barcode}`);

  // Фиксируем регистрацию направления в хранилище расширения
  await storage.set(`registered_${recordId}`, {
    registeredAt: new Date().toISOString(),
    barcode,
    clinicId: context.clinicId,
  });

  return {
    success: true,
    recordId,
    barcode,
    acknowledged: true,
  };
};
