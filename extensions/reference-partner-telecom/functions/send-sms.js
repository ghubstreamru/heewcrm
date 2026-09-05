module.exports = async function(context, { crm, storage, console }) {
  console.info("Вызов sendSmsNotification для клиники:", context.clinicId);
  const payload = context.payload || {};
  const phone = payload.phone || "+79991234567";
  const message = payload.message || "Тестовое сообщение";

  // Сохраняем запись в кастомный объект telecom_sms_log через SDK
  let logRecord = null;
  if (crm?.records?.create) {
    logRecord = await crm.records.create("telecom_sms_log", {
      recipient_phone: phone,
      message_text: message,
      delivery_status: "delivered",
      cost: 2.5,
      sent_at: new Date().toISOString(),
    });
  }

  // Обновляем счетчик в KV хранилище
  const stats = (await storage.get("sms_stats")) || { totalSent: 0, totalCost: 0 };
  stats.totalSent += 1;
  stats.totalCost += 2.5;
  await storage.set("sms_stats", stats);

  return {
    success: true,
    messageId: `msg_${Date.now()}`,
    recipient: phone,
    status: "delivered",
    logRecordId: logRecord?.id || null,
  };
};
