module.exports = async function(context, { crm, storage, console }) {
  const body = context.trigger?.body || {};
  const barcode = String(body.barcode || "").trim();
  if (!barcode) {
    console.error("[RECEIVE_LAB_RESULTS] Missing required barcode in payload");
    return { success: false, error: "Barcode is required" };
  }

  console.info(`[RECEIVE_LAB_RESULTS] Processing lab results for barcode: ${barcode}`);

  // Находим направление с данным штрихкодом
  const referrals = await crm.records.find({
    objectCode: "lab_referral",
    limit: 10,
  });

  const matching = referrals.find((r) => r.values?.barcode === barcode);
  if (!matching) {
    console.warn(`[RECEIVE_LAB_RESULTS] Referral not found for barcode: ${barcode}`);
    return { success: false, error: "Referral not found" };
  }

  // Обновляем статус и заключение
  const resultSummary = body.result_summary || "Анализ завершен успешно. Патологических отклонений не выявлено.";
  await crm.records.update({
    objectCode: "lab_referral",
    id: matching.id,
    data: {
      referral_status: "completed",
      result_summary: resultSummary,
    },
  });

  // Сохраняем метку времени последней синхронизации в изолированное хранилище
  await storage.set(`last_result_${barcode}`, {
    processedAt: new Date().toISOString(),
    referralId: matching.id,
    status: "completed",
  });

  console.info(`[RECEIVE_LAB_RESULTS] Successfully updated referral ${matching.id} to completed`);

  return {
    success: true,
    referralId: matching.id,
    barcode,
    status: "completed",
  };
};
