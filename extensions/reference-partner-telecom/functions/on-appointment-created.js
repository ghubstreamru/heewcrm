module.exports = async function(context, { storage, console }) {
  console.info("Событие записи на прием onAppointmentCreated:", context.payload);
  const appointment = context.payload || {};
  const reminder = {
    appointmentId: appointment.id || "app_mock",
    recipientPhone: appointment.clientPhone || "+79990001122",
    scheduledTime: appointment.appointmentTime || new Date().toISOString(),
    status: "queued",
  };

  const queue = (await storage.get("outbox_queue")) || [];
  queue.push(reminder);
  await storage.set("outbox_queue", queue);

  return {
    success: true,
    reminder,
  };
};
