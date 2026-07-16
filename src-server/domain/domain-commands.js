import crypto from "node:crypto";

const COMMANDS = Object.freeze({
  "client.create": { label: "Создать клиента", permission: "clients.manage", risk: "write" },
  "pet.create": { label: "Создать питомца", permission: "pets.manage", risk: "write" },
  "client.update": { label: "Обновить данные клиента", permission: "clients.manage", risk: "write" },
  "task.create": { label: "Создать задачу", permission: "tasks.create", risk: "write" },
  "medical_draft.create": { label: "Создать клинический черновик", permission: "medical_records.write", risk: "medical" },
});

function problem(status, code, message) { return Object.assign(new Error(message), { status, code }); }
function text(value, label, max = 1000, optional = false) { const result = String(value ?? "").trim(); if ((!optional && !result) || result.length > max) throw problem(400, "invalid_command", `${label}: допустимо ${optional ? `до ${max}` : `1–${max}`} символов`); return result; }
function integer(value, label) { const result = Number(value); if (!Number.isInteger(result) || result <= 0) throw problem(400, "invalid_command", `${label} указан неверно`); return result; }

export function domainCommandCatalog(permissions = []) { return Object.entries(COMMANDS).map(([code, descriptor]) => ({ code, ...descriptor, available: permissions.includes(descriptor.permission) })).filter((item) => item.available); }

export function validateDomainCommand(input, actor) {
  const type = String(input?.type || ""); const descriptor = COMMANDS[type];
  if (!descriptor) throw problem(400, "unknown_command", "Неизвестная доменная команда");
  if (!(actor.permissions || []).includes(descriptor.permission)) throw problem(403, "permission_denied", `Нет права ${descriptor.permission}`);
  const values = input.values && typeof input.values === "object" && !Array.isArray(input.values) ? input.values : {};
  if (type === "client.create") return { type, values: { fullName: text(values.fullName, "ФИО клиента", 200), phone: text(values.phone, "Телефон", 80, true), email: text(values.email, "Email", 200, true), note: text(values.note, "Примечание", 4000, true) } };
  if (type === "pet.create") return { type, values: { clientId: integer(values.clientId, "Клиент"), alias: text(values.alias, "Кличка", 160), species: text(values.species, "Вид", 80, true), breed: text(values.breed, "Порода", 160, true), sex: ["male", "female", "unknown"].includes(values.sex) ? values.sex : "unknown" } };
  if (type === "client.update") { const allowed = {}; for (const key of ["phone", "email", "city", "address", "note"]) if (values[key] !== undefined) allowed[key] = text(values[key], key, key === "note" ? 4000 : 300, true); if (!Object.keys(allowed).length) throw problem(400, "invalid_command", "Нет разрешённых полей для изменения"); return { type, values: { clientId: integer(values.clientId, "Клиент"), ...allowed } }; }
  if (type === "task.create") return { type, values: { title: text(values.title, "Название задачи", 200), description: text(values.description, "Описание", 4000, true), dueAt: values.dueAt ? new Date(values.dueAt).toISOString() : null, priority: ["low", "normal", "high", "urgent"].includes(values.priority) ? values.priority : "normal", clientId: values.clientId ? integer(values.clientId, "Клиент") : null, petId: values.petId ? integer(values.petId, "Питомец") : null } };
  return { type, values: { clientId: integer(values.clientId, "Клиент"), petId: integer(values.petId, "Питомец"), complaint: text(values.complaint, "Жалоба", 8000), sourceLabel: "Со слов клиента" } };
}

export async function executeDomainCommand(tx, clinicId, command, actor) {
  const normalized = validateDomainCommand(command, actor); const values = normalized.values;
  if (normalized.type === "client.create") { const duplicate = values.phone ? await tx.get("SELECT id,full_name FROM clients WHERE clinic_id=? AND status='active' AND phone_normalized=replace(replace(replace(replace(replace(?, '+',''),' ',''),'-',''),'(',''),')','') LIMIT 1", [clinicId, values.phone]) : null; if (duplicate) throw problem(409, "possible_duplicate", `Возможный дубль: ${duplicate.full_name}`); const result = await tx.run("INSERT INTO clients (clinic_id,full_name,phone,phone_normalized,email,note,status) VALUES (?,?,?,?,?,?,'active')", [clinicId, values.fullName, values.phone, values.phone.replace(/\D/g, ""), values.email, values.note]); return { type: normalized.type, object: "client", id: result.lastID, href: `/clients/${result.lastID}` }; }
  if (normalized.type === "pet.create") { const owner = await tx.get("SELECT id FROM clients WHERE clinic_id=? AND id=? AND status='active'", [clinicId, values.clientId]); if (!owner) throw problem(404, "client_not_found", "Клиент не найден"); const duplicate = await tx.get("SELECT id FROM pets WHERE clinic_id=? AND client_id=? AND lower(alias)=lower(?) AND status='active'", [clinicId, values.clientId, values.alias]); if (duplicate) throw problem(409, "possible_duplicate", "У клиента уже есть питомец с такой кличкой"); const result = await tx.run("INSERT INTO pets (clinic_id,client_id,alias,type,breed,sex,status) VALUES (?,?,?,?,?,?,'active')", [clinicId, values.clientId, values.alias, values.species, values.breed, values.sex]); return { type: normalized.type, object: "pet", id: result.lastID, href: `/pets/${result.lastID}` }; }
  if (normalized.type === "client.update") { const existing = await tx.get("SELECT * FROM clients WHERE clinic_id=? AND id=? AND status='active'", [clinicId, values.clientId]); if (!existing) throw problem(404, "client_not_found", "Клиент не найден"); await tx.run("UPDATE clients SET phone=?,phone_normalized=?,email=?,city=?,address=?,note=?,updated_at=CURRENT_TIMESTAMP WHERE clinic_id=? AND id=?", [values.phone ?? existing.phone, (values.phone ?? existing.phone).replace(/\D/g, ""), values.email ?? existing.email, values.city ?? existing.city, values.address ?? existing.address, values.note ?? existing.note, clinicId, values.clientId]); return { type: normalized.type, object: "client", id: values.clientId, href: `/clients/${values.clientId}` }; }
  if (normalized.type === "task.create") { const result = await tx.run("INSERT INTO clinic_tasks (clinic_id,task_type,title,description,due_at,priority,status,client_id,pet_id,created_by_account_id) VALUES (?,'task',?,?,?,?, 'new',?,?,?)", [clinicId, values.title, values.description, values.dueAt, values.priority, values.clientId, values.petId, actor.accountId]); return { type: normalized.type, object: "task", id: result.lastID, href: `/tasks/${result.lastID}` }; }
  const pet = await tx.get("SELECT id,client_id FROM pets WHERE clinic_id=? AND id=? AND client_id=?", [clinicId, values.petId, values.clientId]); if (!pet) throw problem(404, "pet_not_found", "Питомец и владелец не найдены в клинике"); const result = await tx.run("INSERT INTO medical_records (clinic_id,client_id,pet_id,doctor_name,complaint,status,author_account_id) VALUES (?,?,?,?,?,'draft',?)", [clinicId, values.clientId, values.petId, actor.role === "doctor" ? actor.name || "Врач" : "", `${values.sourceLabel}: ${values.complaint}`, actor.accountId]); return { type: normalized.type, object: "medical_record", id: result.lastID, href: `/medical-records/${result.lastID}`, requiresDoctorConfirmation: true };
}

export function commandProposal(type, values, sources = []) { return { id: crypto.randomUUID(), type, values, sources, diff: Object.entries(values || {}).map(([field, after]) => ({ field, before: null, after })), risk: COMMANDS[type]?.risk || "write" }; }
