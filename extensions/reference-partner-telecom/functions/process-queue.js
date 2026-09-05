module.exports = async function(context, { storage, console }) {
  console.info("Запуск регламентной обработки processOutboxQueue для клиники:", context.clinicId);
  const queue = (await storage.get("outbox_queue")) || [];
  const processedCount = queue.length;
  await storage.set("outbox_queue", []);
  await storage.set("last_queue_run", {
    timestamp: new Date().toISOString(),
    processedCount,
  });

  return {
    success: true,
    processedCount,
  };
};
