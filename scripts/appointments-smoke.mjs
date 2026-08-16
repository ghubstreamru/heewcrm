import { spawn } from "node:child_process";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const projectRoot = path.resolve(import.meta.dirname, "..");
const tempDir = await mkdtemp(
  path.join(os.tmpdir(), "heew-appointments-smoke-"),
);
await copyFile(
  process.env.APPOINTMENTS_SMOKE_DATABASE ||
    path.join(projectRoot, "database.sqlite"),
  path.join(tempDir, "database.sqlite"),
);

const port = 5200;
const baseUrl = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [path.join(projectRoot, "server.js")], {
  cwd: tempDir,
  env: {
    ...process.env,
    HOST: "127.0.0.1",
    PORT: String(port),
    NODE_ENV: "test",
  },
  stdio: ["ignore", "pipe", "pipe"],
  windowsHide: true,
});

let stderr = "";
server.stderr.on("data", (chunk) => {
  stderr += chunk.toString();
});

async function request(url, options = {}, cookie = "") {
  const headers = new Headers(options.headers || {});
  if (cookie) headers.set("Cookie", cookie);
  const response = await fetch(`${baseUrl}${url}`, { ...options, headers });
  const body = await response.json().catch(() => ({}));
  return { response, body };
}

async function waitForServer() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      if ((await fetch(`${baseUrl}/api/settings`)).ok) return;
    } catch {
      /* starting */
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Test server did not start. ${stderr}`);
}

async function login(identifier, password) {
  const result = await request("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identifier, password }),
  });
  if (!result.response.ok)
    throw new Error(`Login failed: ${JSON.stringify(result.body)}`);
  return (result.response.headers.get("set-cookie") || "").split(";")[0];
}

const json = (method, body) => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

try {
  await waitForServer();
  const ownerCookie = await login("owner@ibolit.ru", "owner123");
  const doctorCookie = await login("anna@ibolit.ru", "doctor123");
  const clientCookie = await login("maria@mail.ru", "client123");
  const options = await request("/api/appointments/options", {}, ownerCookie);
  if (
    !options.response.ok ||
    !options.body.branches.length ||
    !options.body.doctors.length ||
    options.body.reasons.length < 4
  )
    throw new Error("Appointment options/reasons failed");
  const client = options.body.clients.find((item) => item.pets.length);
  if (!client) throw new Error("Appointment client with pet is missing");

  const createdReason = await request(
    "/api/appointment-reasons",
    json("POST", {
      name: "Smoke диагностика",
      code: "smoke_diagnostics",
      defaultDurationMinutes: 45,
      color: "#123456",
      description: "Диагностический прием",
      sortOrder: 5,
      allowedSpecializations: ["Диагностика"],
      allowedDoctorIds: [options.body.doctors[0].id],
      requiredResources: ["УЗИ"],
      patientPreparation: "Не кормить 8 часов",
      internalInstructions: "Проверить направление",
      onlineBookingEnabled: true,
    }),
    ownerCookie,
  );
  if (
    createdReason.response.status !== 201 ||
    createdReason.body.item.defaultDurationMinutes !== 45 ||
    createdReason.body.item.requiredResources[0] !== "УЗИ"
  )
    throw new Error(
      `Appointment reason create failed: ${JSON.stringify(createdReason.body)}`,
    );
  const reasonId = createdReason.body.item.id;
  const updatedReason = await request(
    `/api/appointment-reasons/${reasonId}`,
    json("PUT", {
      ...createdReason.body.item,
      name: "Smoke УЗИ",
      defaultDurationMinutes: 50,
    }),
    ownerCookie,
  );
  if (
    !updatedReason.response.ok ||
    updatedReason.body.item.name !== "Smoke УЗИ" ||
    updatedReason.body.item.defaultDurationMinutes !== 50
  )
    throw new Error("Appointment reason update failed");
  const forbiddenReason = await request(
    "/api/appointment-reasons",
    json("POST", {
      name: "Запрещено",
      code: "forbidden",
      defaultDurationMinutes: 30,
      color: "#123456",
    }),
    doctorCookie,
  );
  if (forbiddenReason.response.status !== 403)
    throw new Error("Appointment reason permission protection failed");
  const invalidDoctorReason = await request(
    "/api/appointment-reasons",
    json("POST", {
      name: "Некорректный врач",
      code: "invalid_doctor",
      defaultDurationMinutes: 30,
      color: "#123456",
      allowedDoctorIds: [999999],
    }),
    ownerCookie,
  );
  if (invalidDoctorReason.response.status !== 400)
    throw new Error("Appointment reason doctor validation failed");

  const templates = await request(
    "/api/medical-record-templates",
    {},
    ownerCookie,
  );
  if (
    !templates.response.ok ||
    templates.body.items.length < 5 ||
    !templates.body.items.some((item) => item.target === "complaint")
  )
    throw new Error("System medical templates failed");
  const createdTemplate = await request(
    "/api/medical-record-templates",
    json("POST", {
      title: "Smoke анамнез",
      target: "complaint",
      content: "Жалобы smoke",
    }),
    ownerCookie,
  );
  if (createdTemplate.response.status !== 201)
    throw new Error("Medical template create failed");
  const updatedTemplate = await request(
    `/api/medical-record-templates/${createdTemplate.body.id}`,
    json("PUT", {
      title: "Smoke анамнез 2",
      target: "description",
      content: "Осмотр smoke",
    }),
    ownerCookie,
  );
  if (
    !updatedTemplate.response.ok ||
    updatedTemplate.body.target !== "description"
  )
    throw new Error("Medical template update failed");
  const deletedTemplate = await request(
    `/api/medical-record-templates/${createdTemplate.body.id}`,
    { method: "DELETE" },
    ownerCookie,
  );
  if (!deletedTemplate.response.ok)
    throw new Error("Medical template archive failed");

  const startsAt = new Date();
  startsAt.setUTCDate(startsAt.getUTCDate() + 100);
  startsAt.setUTCHours(7, 0, 0, 0);
  const scheduleFrom = new Date(startsAt);
  scheduleFrom.setUTCHours(6, 0, 0, 0);
  const scheduleTo = new Date(startsAt);
  scheduleTo.setUTCHours(10, 0, 0, 0);
  const scheduleWeek = new Date(startsAt);
  scheduleWeek.setUTCDate(
    scheduleWeek.getUTCDate() - ((scheduleWeek.getUTCDay() + 6) % 7),
  );
  scheduleWeek.setUTCHours(0, 0, 0, 0);
  const scheduleList = await request(
    `/api/doctor-schedules?from=${encodeURIComponent(scheduleWeek.toISOString())}&to=${encodeURIComponent(new Date(scheduleWeek.getTime() + 7 * 86400000).toISOString())}&branchId=${options.body.branches[0].id}`,
    {},
    ownerCookie,
  );
  if (!scheduleList.response.ok || scheduleList.body.templates.length < 4)
    throw new Error("Schedule list/templates failed");
  const customScheduleTemplate = await request(
    "/api/doctor-schedule-templates",
    json("POST", {
      name: "Smoke смена",
      startTime: "08:00",
      endTime: "14:00",
      intervalType: "work",
    }),
    ownerCookie,
  );
  if (
    customScheduleTemplate.response.status !== 201 ||
    customScheduleTemplate.body.template.isSystem !== 0
  )
    throw new Error("Schedule template create failed");
  const updatedScheduleTemplate = await request(
    `/api/doctor-schedule-templates/${customScheduleTemplate.body.template.id}`,
    json("PUT", {
      name: "Smoke дежурство",
      startTime: "14:00",
      endTime: "20:00",
      intervalType: "on_call",
    }),
    ownerCookie,
  );
  if (
    !updatedScheduleTemplate.response.ok ||
    updatedScheduleTemplate.body.template.intervalType !== "on_call"
  )
    throw new Error("Schedule template update failed");
  const archivedScheduleTemplate = await request(
    `/api/doctor-schedule-templates/${customScheduleTemplate.body.template.id}`,
    { method: "DELETE" },
    ownerCookie,
  );
  if (!archivedScheduleTemplate.response.ok)
    throw new Error("Schedule template archive failed");
  const scheduleCreated = await request(
    "/api/doctor-schedules",
    json("POST", {
      branchId: options.body.branches[0].id,
      doctorId: options.body.doctors[0].id,
      startsAt: scheduleFrom.toISOString(),
      endsAt: scheduleTo.toISOString(),
      intervalType: "work",
      note: "Smoke смена",
    }),
    ownerCookie,
  );
  if (scheduleCreated.response.status !== 201)
    throw new Error(
      `Schedule create failed: ${JSON.stringify(scheduleCreated.body)}`,
    );
  const bulkSchedule = await request(
    "/api/doctor-schedules/bulk",
    json("POST", {
      branchId: options.body.branches[0].id,
      doctorIds: [options.body.doctors[0].id],
      startsAt: new Date(scheduleFrom.getTime() + 86400000).toISOString(),
      endsAt: new Date(scheduleTo.getTime() + 86400000).toISOString(),
      intervalType: "work",
      note: "Smoke массовая смена",
    }),
    ownerCookie,
  );
  if (bulkSchedule.response.status !== 201 || bulkSchedule.body.created !== 1)
    throw new Error("Schedule bulk create failed");
  const patternSchedule = await request(
    "/api/doctor-schedules/pattern",
    json("POST", {
      branchId: options.body.branches[0].id,
      doctorIds: [options.body.doctors[0].id],
      intervals: [
        {
          startsAt: new Date(scheduleFrom.getTime() + 2 * 86400000).toISOString(),
          endsAt: new Date(scheduleTo.getTime() + 2 * 86400000).toISOString(),
        },
        {
          startsAt: new Date(scheduleFrom.getTime() + 3 * 86400000).toISOString(),
          endsAt: new Date(scheduleTo.getTime() + 3 * 86400000).toISOString(),
        },
      ],
      intervalType: "work",
      note: "Smoke цикл 2/2",
    }),
    ownerCookie,
  );
  if (patternSchedule.response.status !== 201 || patternSchedule.body.created !== 2)
    throw new Error("Schedule pattern create failed");
  const patternScheduleDenied = await request(
    "/api/doctor-schedules/pattern",
    json("POST", {
      branchId: options.body.branches[0].id,
      doctorIds: [options.body.doctors[0].id],
      intervals: [{
        startsAt: new Date(scheduleFrom.getTime() + 4 * 86400000).toISOString(),
        endsAt: new Date(scheduleTo.getTime() + 4 * 86400000).toISOString(),
      }],
      intervalType: "work",
    }),
    doctorCookie,
  );
  if (patternScheduleDenied.response.status !== 403)
    throw new Error("Schedule pattern permission protection failed");
  const scheduleOverlap = await request(
    "/api/doctor-schedules",
    json("POST", {
      branchId: options.body.branches[0].id,
      doctorId: options.body.doctors[0].id,
      startsAt: startsAt.toISOString(),
      endsAt: new Date(startsAt.getTime() + 3600000).toISOString(),
      intervalType: "on_call",
    }),
    ownerCookie,
  );
  if (scheduleOverlap.response.status !== 409)
    throw new Error("Schedule overlap protection failed");
  const doctorScheduleRead = await request(
    `/api/doctor-schedules?from=${encodeURIComponent(scheduleWeek.toISOString())}&to=${encodeURIComponent(new Date(scheduleWeek.getTime() + 7 * 86400000).toISOString())}&branchId=${options.body.branches[0].id}`,
    {},
    doctorCookie,
  );
  if (!doctorScheduleRead.response.ok)
    throw new Error("Doctor schedule read failed");
  const doctorScheduleWrite = await request(
    "/api/doctor-schedules",
    json("POST", {
      branchId: options.body.branches[0].id,
      doctorId: options.body.doctors[0].id,
      startsAt: new Date(startsAt.getTime() + 86400000).toISOString(),
      endsAt: new Date(startsAt.getTime() + 90000000).toISOString(),
      intervalType: "work",
    }),
    doctorCookie,
  );
  if (doctorScheduleWrite.response.status !== 403)
    throw new Error("Doctor schedule write protection failed");
  const createdResource = await request(
    "/api/resources",
    json("POST", {
      branchId: options.body.branches[0].id,
      name: "Smoke кабинет",
      resourceType: "room",
      description: "Тестовый ресурс",
      capacity: 2,
      operationalStatus: "available",
      sortOrder: 10,
    }),
    ownerCookie,
  );
  if (
    createdResource.response.status !== 201 ||
    createdResource.body.item.capacity !== 2
  )
    throw new Error(
      `Resource create failed: ${JSON.stringify(createdResource.body)}`,
    );
  const resourceId = createdResource.body.item.id;
  const updatedResource = await request(
    `/api/resources/${resourceId}`,
    json("PUT", {
      ...createdResource.body.item,
      name: "Smoke кабинет 2",
      operationalStatus: "available",
    }),
    ownerCookie,
  );
  if (
    !updatedResource.response.ok ||
    updatedResource.body.item.name !== "Smoke кабинет 2"
  )
    throw new Error("Resource update failed");
  const forbiddenResource = await request(
    "/api/resources",
    json("POST", {
      branchId: options.body.branches[0].id,
      name: "Запрещено",
      resourceType: "room",
      capacity: 1,
    }),
    doctorCookie,
  );
  if (forbiddenResource.response.status !== 403)
    throw new Error("Resource permission protection failed");
  const maintenanceStart = new Date(startsAt.getTime() + 2 * 3600000);
  const maintenanceEnd = new Date(maintenanceStart.getTime() + 3600000);
  const resourceInterval = await request(
    "/api/resource-schedules",
    json("POST", {
      resourceId,
      startsAt: maintenanceStart.toISOString(),
      endsAt: maintenanceEnd.toISOString(),
      intervalType: "maintenance",
      note: "Smoke обслуживание",
    }),
    ownerCookie,
  );
  if (resourceInterval.response.status !== 201)
    throw new Error("Resource schedule create failed");
  const resourceSchedule = await request(
    `/api/resource-schedules?resourceId=${resourceId}&from=${encodeURIComponent(scheduleFrom.toISOString())}&to=${encodeURIComponent(scheduleTo.toISOString())}`,
    {},
    ownerCookie,
  );
  if (
    !resourceSchedule.response.ok ||
    !resourceSchedule.body.items.some(
      (item) => item.id === resourceInterval.body.id,
    )
  )
    throw new Error("Resource schedule read failed");
  const payload = {
    clientId: client.id,
    petId: client.pets[0].id,
    doctorId: options.body.doctors[0].id,
    branchId: options.body.branches[0].id,
    appointmentAt: startsAt.toISOString(),
    reasonId,
    resourceId,
    reason: "Текст будет заменен справочником",
    room: "Smoke кабинет",
    escorterName: "Владелец smoke",
    referral: "Направление smoke",
    notes: "Проверка CRUD",
    status: "planned",
    channel: "phone",
  };
  if (
    !options.body.visitResults.some((item) => item.value === "follow_up") ||
    !options.body.cancellationReasons.some(
      (item) => item.value === "client_request",
    ) ||
    !options.body.noShowReasons.some((item) => item.value === "reason_unknown")
  )
    throw new Error("Structured appointment status options failed");

  const created = await request(
    "/api/appointments",
    json("POST", payload),
    ownerCookie,
  );
  if (
    created.response.status !== 201 ||
    created.body.appointment.reason !== "Smoke УЗИ" ||
    created.body.appointment.reasonId !== reasonId ||
    created.body.appointment.durationMinutes !== 50 ||
    created.body.appointment.escorterName !== payload.escorterName ||
    created.body.appointment.referral !== payload.referral
  )
    throw new Error(
      `Appointment create/reason failed: ${JSON.stringify(created.body)}`,
    );
  const appointmentId = created.body.appointment.id;
  if (
    created.body.appointment.resourceId !== resourceId ||
    created.body.appointment.resourceName !== "Smoke кабинет 2"
  )
    throw new Error("Appointment resource binding failed");
  const terminalStatusBypass = await request(
    `/api/appointments/${appointmentId}`,
    json("PUT", { ...payload, status: "cancelled" }),
    ownerCookie,
  );
  if (terminalStatusBypass.response.status !== 400)
    throw new Error("Structured terminal status bypass protection failed");
  const maintenanceBooking = await request(
    "/api/appointments",
    json("POST", { ...payload, appointmentAt: maintenanceStart.toISOString() }),
    ownerCookie,
  );
  if (
    maintenanceBooking.response.status !== 409 ||
    !String(maintenanceBooking.body.error).includes("обслуживание")
  )
    throw new Error("Resource maintenance protection failed");

  const scheduleImpactUpdate = await request(
    `/api/doctor-schedules/${scheduleCreated.body.interval.id}`,
    json("PUT", {
      branchId: options.body.branches[0].id,
      doctorId: options.body.doctors[0].id,
      startsAt: scheduleFrom.toISOString(),
      endsAt: new Date(startsAt.getTime() + 15 * 60000).toISOString(),
      intervalType: "work",
      note: "Сокращенная смена",
    }),
    ownerCookie,
  );
  if (
    scheduleImpactUpdate.response.status !== 409 ||
    !scheduleImpactUpdate.body.requiresConfirmation ||
    scheduleImpactUpdate.body.impactedAppointments.length !== 1
  )
    throw new Error("Schedule update appointment warning failed");
  const scheduleImpactDelete = await request(
    `/api/doctor-schedules/${scheduleCreated.body.interval.id}`,
    { method: "DELETE" },
    ownerCookie,
  );
  if (
    scheduleImpactDelete.response.status !== 409 ||
    !scheduleImpactDelete.body.requiresConfirmation ||
    scheduleImpactDelete.body.impactedAppointments.length !== 1
  )
    throw new Error("Schedule delete appointment warning failed");

  const outsideSchedule = await request(
    "/api/appointments",
    json("POST", {
      ...payload,
      appointmentAt: new Date(scheduleTo.getTime() + 3600000).toISOString(),
      reason: "Вне графика",
      room: "Другой кабинет",
    }),
    ownerCookie,
  );
  if (
    outsideSchedule.response.status !== 409 ||
    !String(outsideSchedule.body.error).includes("график")
  )
    throw new Error("Appointment schedule protection failed");
  const overrideWithoutReason = await request(
    "/api/appointments",
    json("POST", {
      ...payload,
      appointmentAt: new Date(scheduleTo.getTime() + 3600000).toISOString(),
      reason: "Вне графика",
      room: "Другой кабинет",
      overrideSchedule: true,
    }),
    ownerCookie,
  );
  if (
    overrideWithoutReason.response.status !== 400 ||
    !String(overrideWithoutReason.body.error).includes("причину")
  )
    throw new Error("Schedule override reason protection failed");
  const doctorOverride = await request(
    "/api/appointments",
    json("POST", {
      ...payload,
      appointmentAt: new Date(scheduleTo.getTime() + 3600000).toISOString(),
      reason: "Вне графика",
      room: "Другой кабинет",
      overrideSchedule: true,
      overrideReason: "Срочный прием",
    }),
    doctorCookie,
  );
  if (doctorOverride.response.status !== 403)
    throw new Error("Schedule override role protection failed");
  const ownerOverride = await request(
    "/api/appointments",
    json("POST", {
      ...payload,
      appointmentAt: new Date(scheduleTo.getTime() + 3600000).toISOString(),
      reason: "Вне графика",
      room: "Другой кабинет",
      overrideSchedule: true,
      overrideReason: "Срочный прием по решению владельца",
    }),
    ownerCookie,
  );
  if (ownerOverride.response.status !== 201)
    throw new Error(
      `Schedule override failed: ${JSON.stringify(ownerOverride.body)}`,
    );
  const conflictedSchedule = await request(
    `/api/doctor-schedules?from=${encodeURIComponent(scheduleWeek.toISOString())}&to=${encodeURIComponent(new Date(scheduleWeek.getTime() + 7 * 86400000).toISOString())}&branchId=${options.body.branches[0].id}`,
    {},
    ownerCookie,
  );
  if (
    !conflictedSchedule.response.ok ||
    !conflictedSchedule.body.conflicts.some(
      (item) => item.id === ownerOverride.body.appointment.id,
    )
  )
    throw new Error("Schedule visual conflict data failed");

  const copiedSchedule = await request(
    "/api/doctor-schedules/copy-week",
    json("POST", {
      branchId: options.body.branches[0].id,
      sourceFrom: scheduleWeek.toISOString(),
      targetFrom: new Date(scheduleWeek.getTime() + 7 * 86400000).toISOString(),
    }),
    ownerCookie,
  );
  if (!copiedSchedule.response.ok || copiedSchedule.body.created < 1)
    throw new Error("Schedule week copy failed");
  const clearTargetWarning = await request(
    "/api/doctor-schedules/copy-week",
    json("POST", {
      branchId: options.body.branches[0].id,
      sourceFrom: scheduleWeek.toISOString(),
      targetFrom: new Date(scheduleWeek.getTime() + 7 * 86400000).toISOString(),
      doctorIds: [options.body.doctors[0].id],
      clearTarget: true,
    }),
    ownerCookie,
  );
  if (
    clearTargetWarning.response.status !== 409 ||
    !clearTargetWarning.body.requiresClearConfirmation ||
    clearTargetWarning.body.targetIntervals < 1
  )
    throw new Error("Schedule target clear confirmation failed");
  const replacedSchedule = await request(
    "/api/doctor-schedules/copy-week",
    json("POST", {
      branchId: options.body.branches[0].id,
      sourceFrom: scheduleWeek.toISOString(),
      targetFrom: new Date(scheduleWeek.getTime() + 7 * 86400000).toISOString(),
      doctorIds: [options.body.doctors[0].id],
      clearTarget: true,
      confirmClear: true,
    }),
    ownerCookie,
  );
  if (
    !replacedSchedule.response.ok ||
    replacedSchedule.body.created < 1 ||
    replacedSchedule.body.removed < 1
  )
    throw new Error("Schedule target replace failed");
  const copiedDay = await request(
    "/api/doctor-schedules/copy-day",
    json("POST", {
      branchId: options.body.branches[0].id,
      sourceFrom: new Date(
        startsAt.getFullYear(),
        startsAt.getMonth(),
        startsAt.getDate(),
      ).toISOString(),
      targetFrom: new Date(
        scheduleWeek.getTime() + 21 * 86400000,
      ).toISOString(),
      doctorIds: [options.body.doctors[0].id],
    }),
    ownerCookie,
  );
  if (!copiedDay.response.ok || copiedDay.body.created < 1)
    throw new Error("Schedule day copy failed");

  const conflict = await request(
    "/api/appointments",
    json("POST", { ...payload, reason: "Пересечение" }),
    ownerCookie,
  );
  if (conflict.response.status !== 409)
    throw new Error("Doctor/pet overlap protection failed");

  const archivedReason = await request(
    `/api/appointment-reasons/${reasonId}`,
    { method: "DELETE" },
    ownerCookie,
  );
  if (!archivedReason.response.ok)
    throw new Error("Appointment reason archive failed");
  const archivedReasonCreate = await request(
    "/api/appointments",
    json("POST", {
      ...payload,
      appointmentAt: new Date(startsAt.getTime() + 3 * 86400000).toISOString(),
      room: "Архивная причина",
    }),
    ownerCookie,
  );
  if (
    archivedReasonCreate.response.status !== 400 ||
    !String(archivedReasonCreate.body.error).includes("архив")
  )
    throw new Error("Archived appointment reason protection failed");

  const movedAt = new Date(startsAt.getTime() + 60 * 60000).toISOString();
  const moved = await request(
    `/api/appointments/${appointmentId}/move`,
    json("POST", { appointmentAt: movedAt }),
    ownerCookie,
  );
  if (!moved.response.ok || moved.body.appointment.appointmentAt !== movedAt)
    throw new Error(`Appointment move failed: ${JSON.stringify(moved.body)}`);

  const firstMoveHistory = await request(
    `/api/appointments/${appointmentId}/moves`,
    {},
    ownerCookie,
  );
  if (
    !firstMoveHistory.response.ok ||
    firstMoveHistory.body.items.length !== 1 ||
    firstMoveHistory.body.items[0].fromAppointmentAt !== payload.appointmentAt ||
    firstMoveHistory.body.items[0].toAppointmentAt !== movedAt ||
    !firstMoveHistory.body.items[0].movedByName
  )
    throw new Error("Appointment move history creation failed");

  const updatedAt = new Date(startsAt.getTime() + 70 * 60000).toISOString();
  const updated = await request(
    `/api/appointments/${appointmentId}`,
    json("PUT", {
      ...payload,
      appointmentAt: updatedAt,
      reason: "Повторный smoke прием",
      durationMinutes: 45,
    }),
    ownerCookie,
  );
  if (
    !updated.response.ok ||
    updated.body.appointment.durationMinutes !== 45 ||
    updated.body.appointment.reason !== "Smoke УЗИ"
  )
    throw new Error(
      `Appointment update with archived reason failed: ${JSON.stringify(updated.body)}`,
    );

  const secondMoveHistory = await request(
    `/api/appointments/${appointmentId}/moves`,
    {},
    ownerCookie,
  );
  if (
    !secondMoveHistory.response.ok ||
    secondMoveHistory.body.items.length !== 2 ||
    secondMoveHistory.body.items[0].fromAppointmentAt !== movedAt ||
    secondMoveHistory.body.items[0].toAppointmentAt !== updatedAt
  )
    throw new Error(
      `Appointment update move history creation failed: ${JSON.stringify(secondMoveHistory.body)}`,
    );

  const listed = await request(
    `/api/appointments?from=${encodeURIComponent(new Date(startsAt.getTime() - 86400000).toISOString())}&to=${encodeURIComponent(new Date(startsAt.getTime() + 2 * 86400000).toISOString())}&query=${encodeURIComponent("Smoke УЗИ")}`,
    {},
    ownerCookie,
  );
  if (
    !listed.response.ok ||
    !listed.body.items.some((item) => item.id === appointmentId)
  )
    throw new Error("Appointment range/search failed");

  const arrived = await request(
    `/api/appointments/${appointmentId}/status`,
    json("POST", { status: "arrived" }),
    ownerCookie,
  );
  if (!arrived.response.ok || arrived.body.appointment.status !== "arrived")
    throw new Error("Appointment status failed");

  const started = await request(
    `/api/appointments/${appointmentId}/start`,
    { method: "POST" },
    ownerCookie,
  );
  if (
    !started.response.ok ||
    started.body.appointment.status !== "in_progress" ||
    !started.body.medicalRecordId
  )
    throw new Error("Appointment start failed");
  const workspace = await request(
    `/api/appointments/${appointmentId}/workspace`,
    {},
    ownerCookie,
  );
  if (
    !workspace.response.ok ||
    workspace.body.medicalRecord.id !== started.body.medicalRecordId
  )
    throw new Error("Doctor workspace load failed");
  const workspaceSaved = await request(
    `/api/appointments/${appointmentId}/workspace`,
    json("PUT", {
      complaint: "Жалоба smoke",
      description: "Осмотр smoke",
      diagnosis: "Диагноз smoke",
      recommendation: "Рекомендация smoke",
      weight: 4.2,
      temperature: 38.4,
      recordType: "consultation",
    }),
    ownerCookie,
  );
  if (!workspaceSaved.response.ok)
    throw new Error("Doctor workspace save failed");

  const medicalRecordId = started.body.medicalRecordId;
  const clinicalItem = await request(
    `/api/medical-records/${medicalRecordId}/items`,
    json("POST", {
      itemType: "medication",
      name: "Smoke препарат",
      dosage: "1 таблетка",
      frequency: "2 раза в день",
      duration: "5 дней",
    }),
    ownerCookie,
  );
  if (clinicalItem.response.status !== 201)
    throw new Error("Medical structured item failed");
  const medicalCondition = await request(
    `/api/medical-records/${medicalRecordId}/conditions`,
    json("POST", {
      conditionType: "allergy",
      name: "Smoke аллергия",
      details: "Тест",
    }),
    ownerCookie,
  );
  if (medicalCondition.response.status !== 201)
    throw new Error("Pet medical condition failed");
  const medicalAttachment = await request(
    `/api/medical-records/${medicalRecordId}/attachments`,
    json("POST", {
      fileName: "smoke.txt",
      mimeType: "text/plain",
      dataUrl: "data:text/plain;base64,c21va2U=",
    }),
    ownerCookie,
  );
  if (medicalAttachment.response.status !== 201)
    throw new Error("Medical attachment failed");

  const refreshedWorkspace = await request(
    `/api/appointments/${appointmentId}/workspace`,
    {},
    ownerCookie,
  );
  if (
    !refreshedWorkspace.response.ok ||
    refreshedWorkspace.body.clinicalSummary.pet.id !==
      refreshedWorkspace.body.appointment.petId ||
    refreshedWorkspace.body.clinicalSummary.weights[0]?.weight !== 4.2 ||
    !refreshedWorkspace.body.clinicalSummary.conditions.some(
      (item) => item.name === "Smoke аллергия",
    ) ||
    !refreshedWorkspace.body.clinicalSummary.prescriptions.some(
      (item) => item.name === "Smoke препарат",
    ) ||
    !Array.isArray(refreshedWorkspace.body.clinicalSummary.vaccinations)
  )
    throw new Error("Clinical pet header workspace summary failed");

  const completedWithoutResult = await request(
    `/api/appointments/${appointmentId}/status`,
    json("POST", { status: "completed" }),
    ownerCookie,
  );
  if (completedWithoutResult.response.status !== 400)
    throw new Error("Appointment result requirement failed");
  const repeatBeforeCompletion = await request(
    `/api/appointments/${appointmentId}/repeat`,
    json("POST", {
      appointmentAt: new Date(
        startsAt.getTime() + 7 * 86400000 + 70 * 60000,
      ).toISOString(),
    }),
    ownerCookie,
  );
  if (repeatBeforeCompletion.response.status !== 400)
    throw new Error("Repeat visit source status protection failed");
  const cancelledWithoutReason = await request(
    `/api/appointments/${appointmentId}/status`,
    json("POST", { status: "cancelled" }),
    ownerCookie,
  );
  if (cancelledWithoutReason.response.status !== 400)
    throw new Error("Appointment cancellation reason requirement failed");
  const cancelled = await request(
    `/api/appointments/${appointmentId}/status`,
    json("POST", {
      status: "cancelled",
      reasonCode: "client_request",
      note: "Smoke отмена",
    }),
    ownerCookie,
  );
  if (
    !cancelled.response.ok ||
    cancelled.body.appointment.cancellationReasonCode !== "client_request" ||
    cancelled.body.appointment.cancellationNote !== "Smoke отмена"
  )
    throw new Error("Structured cancellation failed");
  const noShow = await request(
    `/api/appointments/${appointmentId}/status`,
    json("POST", {
      status: "no_show",
      reasonCode: "reason_unknown",
      note: "Smoke неявка",
    }),
    ownerCookie,
  );
  if (
    !noShow.response.ok ||
    noShow.body.appointment.cancellationReasonCode !== "reason_unknown"
  )
    throw new Error("Structured no-show failed");
  const completed = await request(
    `/api/appointments/${appointmentId}/status`,
    json("POST", {
      status: "completed",
      resultCode: "follow_up",
      note: "Контроль через неделю",
    }),
    ownerCookie,
  );
  if (
    !completed.response.ok ||
    completed.body.appointment.status !== "completed" ||
    completed.body.appointment.visitResultCode !== "follow_up" ||
    completed.body.appointment.visitResultNote !== "Контроль через неделю"
  )
    throw new Error("Structured appointment completion failed");

  const repeatAt = new Date(
    startsAt.getTime() + 7 * 86400000 + 70 * 60000,
  ).toISOString();
  const repeated = await request(
    `/api/appointments/${appointmentId}/repeat`,
    json("POST", { appointmentAt: repeatAt }),
    ownerCookie,
  );
  if (
    repeated.response.status !== 201 ||
    repeated.body.appointment.status !== "planned" ||
    repeated.body.appointment.reason !== "Повторный прием" ||
    repeated.body.appointment.repeatOfAppointmentId !== appointmentId ||
    repeated.body.appointment.clientId !== payload.clientId ||
    repeated.body.appointment.petId !== payload.petId ||
    repeated.body.appointment.doctorId !== payload.doctorId ||
    repeated.body.appointment.resourceId !== null
  )
    throw new Error(
      `Repeat visit creation failed: ${JSON.stringify(repeated.body)}`,
    );
  const repeatOfPlanned = await request(
    `/api/appointments/${repeated.body.appointment.id}/repeat`,
    json("POST", {
      appointmentAt: new Date(
        startsAt.getTime() + 14 * 86400000 + 70 * 60000,
      ).toISOString(),
    }),
    ownerCookie,
  );
  if (repeatOfPlanned.response.status !== 400)
    throw new Error("Repeat visit chaining status protection failed");
  const forbiddenRepeat = await request(
    `/api/appointments/${appointmentId}/repeat`,
    json("POST", { appointmentAt: repeatAt }),
    clientCookie,
  );
  if (forbiddenRepeat.response.status !== 403)
    throw new Error("Repeat visit permission protection failed");

  const lockedMedicalRecord = await request(
    `/api/appointments/${appointmentId}/workspace`,
    json("PUT", {
      complaint: "Скрытая правка",
      diagnosis: "",
      description: "",
      recommendation: "",
    }),
    ownerCookie,
  );
  if (lockedMedicalRecord.response.status !== 409)
    throw new Error("Completed medical record lock failed");
  const addendum = await request(
    `/api/medical-records/${medicalRecordId}/addenda`,
    json("POST", { content: "Smoke дополнение после завершения" }),
    ownerCookie,
  );
  if (addendum.response.status !== 201)
    throw new Error("Medical addendum failed");
  const medicalDetail = await request(
    `/api/medical-records/${medicalRecordId}`,
    {},
    ownerCookie,
  );
  if (
    !medicalDetail.response.ok ||
    medicalDetail.body.record.status !== "completed" ||
    medicalDetail.body.versions.length < 2 ||
    medicalDetail.body.addenda.length !== 1 ||
    medicalDetail.body.items.length !== 1 ||
    medicalDetail.body.conditions.length !== 1 ||
    medicalDetail.body.attachments.length !== 1 ||
    medicalDetail.body.clinicalSummary.pet.id !== medicalDetail.body.record.petId ||
    medicalDetail.body.clinicalSummary.weights[0]?.weight !== 4.2
  )
    throw new Error("Medical record detail/timeline/clinical header failed");
  const medicalRegistry = await request(
    `/api/medical-records?query=${encodeURIComponent("Smoke")}&status=completed`,
    {},
    ownerCookie,
  );
  if (
    !medicalRegistry.response.ok ||
    !medicalRegistry.body.items.some((item) => item.id === medicalRecordId)
  )
    throw new Error("Medical registry search failed");
  const registryPagination = await request(
    `/api/medical-records?status=completed&limit=1&offset=0`,
    {},
    ownerCookie,
  );
  if (
    !registryPagination.response.ok ||
    registryPagination.body.items.length !== 1 ||
    typeof registryPagination.body.total !== "number" ||
    registryPagination.body.total < 1
  )
    throw new Error("Medical registry pagination failed");
  const registrySecondPage = await request(
    `/api/medical-records?status=completed&limit=1&offset=1`,
    {},
    ownerCookie,
  );
  if (
    !registrySecondPage.response.ok ||
    registrySecondPage.body.total !== registryPagination.body.total ||
    (registryPagination.body.total > 1 &&
      registrySecondPage.body.items[0]?.id ===
        registryPagination.body.items[0]?.id)
  )
    throw new Error("Medical registry offset failed");
  const registryByDescription = await request(
    `/api/medical-records?query=${encodeURIComponent("Осмотр smoke")}`,
    {},
    ownerCookie,
  );
  if (
    !registryByDescription.response.ok ||
    !registryByDescription.body.items.some((item) => item.id === medicalRecordId)
  )
    throw new Error("Medical registry description search failed");
  const ownerProfile = await request("/api/profile", {}, ownerCookie);
  const registryMine = await request(
    `/api/medical-records?mine=1`,
    {},
    ownerCookie,
  );
  if (
    !ownerProfile.response.ok ||
    !registryMine.response.ok ||
    !registryMine.body.items.every(
      (item) => item.authorName === ownerProfile.body.profile.name,
    )
  )
    throw new Error("Medical registry mine filter failed");
  const enrichedDetail = await request(
    `/api/medical-records/${medicalRecordId}`,
    {},
    ownerCookie,
  );
  if (
    !enrichedDetail.response.ok ||
    typeof enrichedDetail.body.record.episodeId !== "string" ||
    !Array.isArray(enrichedDetail.body.structuredDiagnoses) ||
    !("invoice" in enrichedDetail.body)
  )
    throw new Error("Medical record detail enrichment failed");
  const doctorDetail = await request(
    `/api/medical-records/${medicalRecordId}`,
    {},
    doctorCookie,
  );
  if (
    !doctorDetail.response.ok ||
    (doctorDetail.body.invoice !== null && doctorDetail.body.invoice !== undefined)
  )
    throw new Error("Doctor medical record invoice isolation failed");
  const addendumRole = await request(
    "/api/clinic/roles",
    json("POST", {
      name: "Smoke врач без вложений",
      description: "Проверка разделения прав на дополнения и файлы",
      permissions: [
        "medical_records.view",
        "medical_records.addenda",
        "document_signatures.view",
      ],
    }),
    ownerCookie,
  );
  if (addendumRole.response.status !== 201)
    throw new Error("Addendum-only role fixture create failed");
  const accessForAddendumRole = await request("/api/clinic/access", {}, ownerCookie);
  const doctorSystemRole = accessForAddendumRole.body.roles?.find(
    (role) => role.code === "doctor",
  );
  const doctorMemberForAddendum = accessForAddendumRole.body.members?.find(
    (member) =>
      member.account?.email === "anna@ibolit.ru" ||
      member.email === "anna@ibolit.ru",
  );
  if (!doctorMemberForAddendum || !doctorSystemRole)
    throw new Error("Addendum-only role member fixture is missing");
  const assignAddendumRole = await request(
    `/api/clinic/members/${doctorMemberForAddendum.id}/role`,
    json("PUT", { roleId: addendumRole.body.id }),
    ownerCookie,
  );
  if (!assignAddendumRole.response.ok)
    throw new Error("Addendum-only role assignment failed");
  const addendumWithoutFiles = await request(
    `/api/medical-records/${medicalRecordId}/addenda`,
    json("POST", { content: "Smoke дополнение без файлов ограниченной ролью" }),
    doctorCookie,
  );
  if (addendumWithoutFiles.response.status !== 201)
    throw new Error("Addendum-only role plain addendum failed");
  const addendumWithFilesDenied = await request(
    `/api/medical-records/${medicalRecordId}/addenda`,
    json("POST", {
      content: "Smoke попытка вложения ограниченной ролью",
      attachments: [
        {
          fileName: "denied.txt",
          mimeType: "text/plain",
          dataUrl: "data:text/plain;base64,ZGVuaWVk",
        },
      ],
    }),
    doctorCookie,
  );
  if (addendumWithFilesDenied.response.status !== 403)
    throw new Error("Addendum-only role attachment permission protection failed");
  const restoreDoctorAfterAddendum = await request(
    `/api/clinic/members/${doctorMemberForAddendum.id}/role`,
    json("PUT", { roleId: doctorSystemRole.id }),
    ownerCookie,
  );
  if (!restoreDoctorAfterAddendum.response.ok)
    throw new Error("Addendum-only role restore failed");
  const addendumWithFile = await request(
    `/api/medical-records/${medicalRecordId}/addenda`,
    json("POST", {
      content: "Smoke дополнение с файлом",
      attachments: [
        {
          fileName: "Осмотр.txt",
          mimeType: "text/plain",
          dataUrl: "data:text/plain;base64,0J7RgdC+0LPQviBzbW9rZQ==",
        },
      ],
    }),
    ownerCookie,
  );
  if (
    addendumWithFile.response.status !== 201 ||
    addendumWithFile.body.attachmentIds?.length !== 1
  )
    throw new Error("Medical addendum with attachment failed");
  const detailAfterFileAddendum = await request(
    `/api/medical-records/${medicalRecordId}`,
    {},
    ownerCookie,
  );
  if (
    !detailAfterFileAddendum.response.ok ||
    detailAfterFileAddendum.body.attachments.length !== 2
  )
    throw new Error("Medical addendum attachment registration failed");
  const envelopeAfterFileAddendum = await request(
    `/api/legal-documents/medical_record/${medicalRecordId}`,
    {},
    ownerCookie,
  );
  if (
    !envelopeAfterFileAddendum.response.ok ||
    envelopeAfterFileAddendum.body.versions[0]?.snapshot?.attachments?.length !== 2 ||
    envelopeAfterFileAddendum.body.integrity !== "valid"
  )
    throw new Error("Medical addendum legal version attachment snapshot failed");
  const completedArchive = await request(
    `/api/medical-records/${medicalRecordId}/archive`,
    json("POST", { reason: "Completed record protection smoke" }),
    ownerCookie,
  );
  if (completedArchive.response.status !== 409)
    throw new Error("Completed medical record archive protection failed");

  const draftVisit = await request(
    `/api/appointments/${repeated.body.appointment.id}/start`,
    { method: "POST" },
    ownerCookie,
  );
  if (!draftVisit.response.ok || !draftVisit.body.medicalRecordId)
    throw new Error("Draft medical record setup failed");
  const draftMedicalRecordId = draftVisit.body.medicalRecordId;
  const forbiddenDraftArchive = await request(
    `/api/medical-records/${draftMedicalRecordId}/archive`,
    json("POST", { reason: "Forbidden archive smoke" }),
    clientCookie,
  );
  if (forbiddenDraftArchive.response.status !== 403)
    throw new Error("Medical record archive permission protection failed");
  const archivedDraft = await request(
    `/api/medical-records/${draftMedicalRecordId}/archive`,
    json("POST", { reason: "Draft archive smoke" }),
    ownerCookie,
  );
  if (!archivedDraft.response.ok)
    throw new Error("Draft medical record archive failed");
  const archivedRegistry = await request(
    "/api/medical-records?status=archived",
    {},
    ownerCookie,
  );
  if (!archivedRegistry.body.items?.some((item) => item.id === draftMedicalRecordId))
    throw new Error("Archived medical record registry failed");
  const restoredDraft = await request(
    `/api/medical-records/${draftMedicalRecordId}/restore`,
    json("POST", { reason: "Draft restore smoke" }),
    ownerCookie,
  );
  if (!restoredDraft.response.ok)
    throw new Error("Draft medical record restore failed");
  const restoredDetail = await request(
    `/api/medical-records/${draftMedicalRecordId}`,
    {},
    ownerCookie,
  );
  if (restoredDetail.body.record?.status !== "draft")
    throw new Error("Restored medical record status failed");

  const accessBeforeRoleChange = await request("/api/clinic/access", {}, ownerCookie);
  const doctorMember = accessBeforeRoleChange.body.members?.find(
    (member) => member.id === options.body.doctors[0].id,
  );
  const systemDoctorRole = accessBeforeRoleChange.body.roles?.find(
    (role) => role.code === "doctor",
  );
  const ownerMember = accessBeforeRoleChange.body.members?.find(
    (member) => member.legacyRole === "clinic_owner",
  );
  if (!doctorMember || !systemDoctorRole || !ownerMember)
    throw new Error("Doctor role fixture is missing");
  if (!options.body.doctors.some((item) => item.id === ownerMember.id))
    throw new Error("Clinic owner is missing from clinical staff options");
  const administratorRole = await request(
    "/api/clinic/roles",
    json("POST", {
      name: "Smoke администратор",
      description: "Проверка отделения актуальной роли от legacy-типа",
      permissions: ["appointments.view", "schedules.view"],
    }),
    ownerCookie,
  );
  if (administratorRole.response.status !== 201)
    throw new Error("Administrative role fixture create failed");
  const assignedAdministratorRole = await request(
    `/api/clinic/members/${doctorMember.id}/role`,
    json("PUT", { roleId: administratorRole.body.id }),
    ownerCookie,
  );
  if (!assignedAdministratorRole.response.ok)
    throw new Error("Administrative role fixture assignment failed");
  const optionsAfterRoleChange = await request(
    "/api/appointments/options",
    {},
    ownerCookie,
  );
  if (
    !optionsAfterRoleChange.response.ok ||
    optionsAfterRoleChange.body.doctors.some((item) => item.id === doctorMember.id)
  )
    throw new Error("Assigned non-doctor role leaked into doctor options");
  const nonDoctorSchedule = await request(
    "/api/doctor-schedules",
    json("POST", {
      branchId: options.body.branches[0].id,
      doctorId: doctorMember.id,
      startsAt: new Date(scheduleFrom.getTime() + 180 * 86400000).toISOString(),
      endsAt: new Date(scheduleTo.getTime() + 180 * 86400000).toISOString(),
      intervalType: "work",
    }),
    ownerCookie,
  );
  if (nonDoctorSchedule.response.status !== 400)
    throw new Error("Assigned non-doctor role schedule protection failed");
  const restoredDoctorRole = await request(
    `/api/clinic/members/${doctorMember.id}/role`,
    json("PUT", { roleId: systemDoctorRole.id }),
    ownerCookie,
  );
  if (!restoredDoctorRole.response.ok)
    throw new Error("Doctor role fixture restore failed");

  const forbidden = await request(
    "/api/appointments/options",
    {},
    clientCookie,
  );
  if (forbidden.response.status !== 403)
    throw new Error("Client appointment staff API protection failed");

  const scheduleDeleted = await request(
    `/api/doctor-schedules/${scheduleCreated.body.interval.id}`,
    { method: "DELETE" },
    ownerCookie,
  );
  if (!scheduleDeleted.response.ok) throw new Error("Schedule delete failed");

  const restoredReason = await request(
    `/api/appointment-reasons/${reasonId}/restore`,
    { method: "POST" },
    ownerCookie,
  );
  if (!restoredReason.response.ok)
    throw new Error("Appointment reason restore failed");
  const reasonAudit = await request("/api/clinic/audit", {}, ownerCookie);
  if (
    !reasonAudit.response.ok ||
    !reasonAudit.body.items.some(
      (item) =>
        item.entityType === "appointment_reason" && item.action === "archive",
    )
  )
    throw new Error("Appointment reason audit failed");

  console.log("Appointments smoke passed: 80 checks.");
} finally {
  server.kill();
  await new Promise((resolve) => server.once("exit", resolve));
  await rm(tempDir, { recursive: true, force: true });
}
