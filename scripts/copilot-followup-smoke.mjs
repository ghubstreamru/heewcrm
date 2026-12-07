import assert from "node:assert/strict";
import { open } from "sqlite";
import sqlite3 from "sqlite3";
import { createCopilot, initializeCopilot } from "../src-server/ai/copilot.js";
import { executeDomainCommand } from "../src-server/domain/domain-commands.js";

const db = await open({ filename: ":memory:", driver: sqlite3.Database });
let scenarios = 0;
const scenario = (condition, message) => { assert.ok(condition, message); scenarios += 1; };
const actor = { clinicId: 1, accountId: 10, membershipId: 100, role: "doctor", name: "Доктор", branchId: null, permissions: ["ai.use", "ai.clinical", "clients.view", "clients.manage", "sensitive_fields.view", "pets.view", "pets.manage", "medical_records.view", "medical_records.write", "appointments.view", "appointments.create", "appointments.update", "appointments.move", "appointments.cancel", "tasks.view", "tasks.create", "vaccinations.view", "vaccinations.manage"] };
const registrar = { ...actor, accountId: 11, membershipId: 101, role: "registrar", permissions: actor.permissions.filter((permission) => permission !== "medical_records.write") };

try {
  await db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE clinics(id INTEGER PRIMARY KEY,subdomain TEXT);
    CREATE TABLE accounts(id INTEGER PRIMARY KEY,name TEXT,is_banned INTEGER DEFAULT 0);
    CREATE TABLE memberships(id INTEGER PRIMARY KEY,account_id INTEGER,clinic_id INTEGER,role TEXT,is_banned INTEGER DEFAULT 0);
    CREATE TABLE audit_log(id INTEGER PRIMARY KEY AUTOINCREMENT,clinic_id INTEGER,account_id INTEGER,membership_id INTEGER,action TEXT,entity_type TEXT,entity_id TEXT,payload TEXT DEFAULT '{}',created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE clients(id INTEGER PRIMARY KEY AUTOINCREMENT,clinic_id INTEGER,full_name TEXT,phone TEXT DEFAULT '',email TEXT DEFAULT '',unsubscribe INTEGER DEFAULT 0,consent_marketing INTEGER DEFAULT 0,status TEXT DEFAULT 'active');
    CREATE TABLE pets(id INTEGER PRIMARY KEY AUTOINCREMENT,clinic_id INTEGER,client_id INTEGER,alias TEXT,type TEXT DEFAULT '',breed TEXT DEFAULT '',sex TEXT DEFAULT 'unknown',birthday DATE,weight REAL,color TEXT DEFAULT '',chip_number TEXT DEFAULT '',note TEXT DEFAULT '',reproductive_status TEXT DEFAULT 'unknown',passport_number TEXT DEFAULT '',blood_type TEXT DEFAULT '',coat_type TEXT DEFAULT '',size_category TEXT DEFAULT '',temperament TEXT DEFAULT '',status TEXT DEFAULT 'active',updated_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE pet_anamnesis(pet_id INTEGER PRIMARY KEY,clinic_id INTEGER,housing_type TEXT DEFAULT '',housing_comment TEXT DEFAULT '',nutrition_items_json TEXT DEFAULT '[]',nutrition_comment TEXT DEFAULT '',endoparasite_product TEXT DEFAULT '',endoparasite_date DATE,ectoparasite_product TEXT DEFAULT '',ectoparasite_date DATE,reproductive_history TEXT DEFAULT '',past_diseases TEXT DEFAULT '',surgeries TEXT DEFAULT '',current_medications TEXT DEFAULT '',travel_history TEXT DEFAULT '',infectious_risks TEXT DEFAULT '',family_history TEXT DEFAULT '',updated_by_account_id INTEGER,updated_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE pet_anamnesis_versions(id INTEGER PRIMARY KEY AUTOINCREMENT,clinic_id INTEGER,pet_id INTEGER,version INTEGER,snapshot_json TEXT,change_note TEXT,created_by_account_id INTEGER,UNIQUE(pet_id,version));
    CREATE TABLE pet_anamnesis_catalog_entries(id INTEGER PRIMARY KEY AUTOINCREMENT,clinic_id INTEGER,catalog_type TEXT,name TEXT,group_name TEXT,species TEXT);
    CREATE TABLE medical_records(id INTEGER PRIMARY KEY AUTOINCREMENT,clinic_id INTEGER,client_id INTEGER,pet_id INTEGER,complaint TEXT DEFAULT '',description TEXT DEFAULT '',diagnosis TEXT DEFAULT '',recommendation TEXT DEFAULT '',status TEXT DEFAULT 'draft');
    CREATE TABLE clinic_branches(id INTEGER PRIMARY KEY,subdomain TEXT,name TEXT,status TEXT DEFAULT 'active');
    CREATE TABLE appointment_reasons(id INTEGER PRIMARY KEY,clinic_id INTEGER,name TEXT,status TEXT DEFAULT 'active',default_duration_minutes INTEGER DEFAULT 30,allowed_doctor_ids TEXT DEFAULT '[]');
    CREATE TABLE doctor_schedule_intervals(id INTEGER PRIMARY KEY AUTOINCREMENT,clinic_id INTEGER,branch_id INTEGER,doctor_membership_id INTEGER,starts_at DATETIME,ends_at DATETIME,interval_type TEXT);
    CREATE TABLE clinic_appointments(id INTEGER PRIMARY KEY AUTOINCREMENT,subdomain TEXT,clinic_id INTEGER,canonical_client_id INTEGER,pet_id INTEGER,doctor_membership_id INTEGER,doctor_name TEXT,client_name TEXT,pet_name TEXT,appointment_at DATETIME,duration_minutes INTEGER,reason_id INTEGER,reason TEXT,notes TEXT,cancellation_note TEXT DEFAULT '',status TEXT,channel TEXT,confirmation_status TEXT,repeat_of_appointment_id INTEGER,amount REAL,updated_at DATETIME);
    CREATE TABLE appointment_move_history(id INTEGER PRIMARY KEY AUTOINCREMENT,clinic_id INTEGER,appointment_id INTEGER,from_appointment_at DATETIME,to_appointment_at DATETIME,from_branch_id INTEGER,to_branch_id INTEGER,from_doctor_membership_id INTEGER,to_doctor_membership_id INTEGER,from_doctor_name TEXT,to_doctor_name TEXT,moved_by_account_id INTEGER);
    CREATE TABLE clinic_tasks(id INTEGER PRIMARY KEY AUTOINCREMENT,clinic_id INTEGER,task_type TEXT,title TEXT,description TEXT,due_at DATETIME,priority TEXT,status TEXT,client_id INTEGER,pet_id INTEGER,appointment_id INTEGER,created_by_account_id INTEGER);
    CREATE TABLE clinic_task_history(id INTEGER PRIMARY KEY AUTOINCREMENT,clinic_id INTEGER,task_id INTEGER,action TEXT,from_status TEXT,to_status TEXT,note TEXT,actor_account_id INTEGER);
    CREATE TABLE vaccine_catalog(id INTEGER PRIMARY KEY AUTOINCREMENT,clinic_id INTEGER,name TEXT,species TEXT,status TEXT DEFAULT 'active',default_scheme TEXT DEFAULT '');
    CREATE TABLE vaccination_records(id INTEGER PRIMARY KEY AUTOINCREMENT,clinic_id INTEGER,vaccine_id INTEGER,pet_id INTEGER,client_id INTEGER,doctor_membership_id INTEGER,administered_at DATETIME,batch_number TEXT,expires_at DATE,dose TEXT,administration_route TEXT,scheme TEXT,next_due_at DATE,notes TEXT,created_by_account_id INTEGER);
    CREATE TABLE vaccination_reminders(id INTEGER PRIMARY KEY AUTOINCREMENT,clinic_id INTEGER,vaccination_id INTEGER,pet_id INTEGER,remind_at DATE);
    INSERT INTO clinics VALUES(1,'demo');
    INSERT INTO accounts(id,name) VALUES(10,'Доктор'),(11,'Регистратор');
    INSERT INTO memberships VALUES(100,10,1,'doctor',0),(101,11,1,'registrar',0);
    INSERT INTO clients(clinic_id,full_name,phone,email) VALUES(1,'Ковалев Дмитрий Игоревич','+7 (911) 234-56-78','d.kovalev.92@email.ru');
    INSERT INTO pets(clinic_id,client_id,alias,type,breed,sex,status) VALUES(1,1,'Марсель','dog','корги-кардиган','male','active');
    INSERT INTO clients(clinic_id,full_name,phone,email) VALUES(1,'Анна Петрова','+7 999 111-22-33','');
    INSERT INTO pets(clinic_id,client_id,alias,type,breed,sex,status) VALUES(1,2,'Ника','cat','','female','active');
    INSERT INTO clinic_branches VALUES(1,'demo','Главный филиал','active');
    INSERT INTO appointment_reasons VALUES(1,1,'Повторный приём','active',30,'[]');
    INSERT INTO vaccine_catalog(clinic_id,name,species,status,default_scheme) VALUES(1,'Рабикан','dog','active','Ежегодно');
    INSERT INTO clinic_appointments(subdomain,clinic_id,canonical_client_id,pet_id,doctor_membership_id,doctor_name,client_name,pet_name,appointment_at,duration_minutes,reason_id,reason,notes,status) VALUES('demo',1,2,2,100,'Доктор','Анна Петрова','Ника','2026-07-15T10:00:00.000Z',30,1,'Первичный приём','','completed');
    INSERT INTO medical_records(clinic_id,client_id,pet_id,complaint,description,diagnosis,recommendation,status) VALUES(1,2,2,'Снижение аппетита','Температура нормальная','Гастрит','Щадящая диета и контроль','completed');
    INSERT INTO doctor_schedule_intervals(clinic_id,branch_id,doctor_membership_id,starts_at,ends_at,interval_type) VALUES(1,1,100,'2026-07-18T08:00:00.000Z','2026-07-18T18:00:00.000Z','work');
  `);
  await initializeCopilot(db);

  const fullIntent = {
    action: "update",
    entities: ["client", "pet", "appointment"],
    owner: { fullName: "Ковалев Дмитрий Игоревич" },
    pet: { alias: "Марсель", species: "dog" },
    searchTerms: ["Ковалев Дмитрий Игоревич", "Марсель"],
    reply: "Нашёл Марселя у Дмитрия Игоревича и разложил сведения по полям.",
    planSteps: ["Обновить профиль Марселя", "Обновить анамнез и обработки", "Проверить повторный приём"],
    questions: ["Уточните конкретного ортопеда и филиал для проверки слота 24 июля в 18:00."],
    actions: [
      { type: "pet.update", values: { alias: "Марсель", species: "dog", breed: "вельш-корги кардиган", sex: "male", birthday: "2024-04-15", weight: 13.2, color: "триколор", reproductiveStatus: "neutered", passportNumber: "RU 1205543", bloodType: "DEA 1.1 положительная", coatType: "средняя с густым подшерстком", sizeCategory: "средняя", temperament: "спокойный и дружелюбный, но на приеме был зажатый из-за боли" } },
      { type: "pet_anamnesis.update", values: { housingType: "Домашнее, контролируемый выгул", housingComment: "Живет в квартире в городе, выгул двукратный на поводке, контактирует с собаками на площадке.", nutritionItems: ["Промышленный сухой рацион", "Royal Canin", "Сушёные субпродукты"], nutritionComment: "Royal Canin Medium Adult; лакомства — сушеные легкие говяжьи. Ест два раза в день; нормальный аппетит снизился сегодня из-за травмы.", endoparasiteProduct: "Мильбемакс", endoparasiteDate: "2026-05-10", ectoparasiteProduct: "Симпарика", ectoparasiteDate: "2026-07-01", pastDiseases: "Острая хромота задней левой конечности; растяжение связок коленного сустава под вопросом от 15.07.2026.", currentMedications: "Петкам, таблетки 1,5 мг: по 1/2 таблетки 1 раз в день строго после еды, курс 7 дней. Полный покой, исключить прыжки и ограничить активность.", travelHistory: "Регулярные выезды в Ленинградскую область на дачу по выходным.", changeNote: "Внесено после завершённого приёма по данным врача" } },
    ],
  };
  const copilot = createCopilot(db, { extractIntent: async () => fullIntent });
  const conversation = await copilot.create({ route: "/pets", title: "Отложенное заполнение" }, actor);
  const text = "Заполни карточку на собаку Марсель, владелец Ковалев Дмитрий Игоревич. Внеси профиль, содержание, питание, обработки, перенесенные заболевания, текущие назначения и поездки. И сразу запиши к нашему ортопеду 24 июля 2026 года на 18:00.";
  const response = await copilot.message(conversation.id, { text, route: "/pets" }, actor);
  const profile = response.proposal?.commands.find((command) => command.type === "pet.update");
  const anamnesis = response.proposal?.commands.find((command) => command.type === "pet_anamnesis.update");
  scenario(response.message.cards.some((card) => card.kind === "found" && card.candidates.some((candidate) => candidate.label === "Марсель")), "1: exact existing pet resolved");
  scenario((await db.get("SELECT COUNT(*) count FROM clients")).count === 2 && (await db.get("SELECT COUNT(*) count FROM pets")).count === 2, "2: no duplicate before approval");
  scenario(profile?.values.petId === 1 && profile.values.passportNumber === "RU 1205543" && profile.values.weight === 13.2, "3: complete profile proposal");
  scenario(anamnesis?.values.petId === 1 && anamnesis.values.nutritionItems.length === 3, "4: structured anamnesis proposal keeps arrays");
  scenario(response.message.cards.some((card) => card.kind === "clarification" && card.items.some((item) => item.includes("ортопед"))), "5: unresolved orthopedist is explicit");

  const confirmed = await copilot.confirm(response.proposal.id, { idempotencyKey: "marcel-followup", commands: response.proposal.commands }, actor);
  scenario(confirmed.results.map((item) => item.type).join(",") === "pet.update,pet_anamnesis.update", "6: profile and anamnesis execute atomically");
  const savedPet = await db.get("SELECT * FROM pets WHERE id=1 AND clinic_id=1");
  scenario(savedPet.birthday === "2024-04-15" && savedPet.reproductive_status === "neutered" && savedPet.blood_type === "DEA 1.1 положительная", "7: exact profile dates and medical fields persisted");
  const savedAnamnesis = await db.get("SELECT * FROM pet_anamnesis WHERE pet_id=1 AND clinic_id=1");
  scenario(savedAnamnesis.endoparasite_date === "2026-05-10" && savedAnamnesis.ectoparasite_date === "2026-07-01", "8: parasite products and dates persisted");
  scenario(savedAnamnesis.current_medications.includes("Петкам") && savedAnamnesis.nutrition_comment.includes("Royal Canin Medium Adult") && savedAnamnesis.travel_history.includes("Ленинградскую область"), "9: prescriptions, exact ration and travel persisted");
  scenario((await db.get("SELECT COUNT(*) count FROM pet_anamnesis_versions WHERE pet_id=1")).count === 1, "10: anamnesis version created");
  const replay = await copilot.confirm(response.proposal.id, { idempotencyKey: "marcel-followup", commands: response.proposal.commands }, actor);
  scenario(replay.replayed && (await db.get("SELECT COUNT(*) count FROM pet_anamnesis_versions WHERE pet_id=1")).count === 1, "11: retry is idempotent");

  const patchCopilot = createCopilot(db, { extractIntent: async () => ({ action: "update", entities: ["pet"], owner: { fullName: "Ковалев Дмитрий Игоревич" }, pet: { alias: "Марсель", species: "dog" }, searchTerms: ["Ковалев Дмитрий Игоревич", "Марсель"], actions: [{ type: "pet_anamnesis.update", values: { pastDiseases: "Дополнено: контрольная хромота уменьшилась.", changeNote: "Контроль" } }] }) });
  const patchConversation = await patchCopilot.create({ route: "/pets/1" }, actor);
  const patchResponse = await patchCopilot.message(patchConversation.id, { text: "Допиши контроль к заболеваниям Марселя", route: "/pets/1" }, actor);
  await assert.rejects(patchCopilot.confirm(patchResponse.proposal.id, { idempotencyKey: "denied-anamnesis", commands: patchResponse.proposal.commands }, registrar), (error) => error.status === 403);
  scenarios += 1;
  await patchCopilot.confirm(patchResponse.proposal.id, { idempotencyKey: "patch-anamnesis", commands: patchResponse.proposal.commands }, actor);
  const preserved = await db.get("SELECT housing_comment,nutrition_comment,past_diseases FROM pet_anamnesis WHERE pet_id=1");
  scenario(preserved.housing_comment.includes("квартире") && preserved.nutrition_comment.includes("Royal Canin") && preserved.past_diseases.includes("контрольная"), "13: partial update preserves unspecified fields");
  scenario((await db.get("SELECT COUNT(*) count FROM pet_anamnesis_versions WHERE pet_id=1")).count === 2, "14: subsequent update creates next version");
  await assert.rejects(executeDomainCommand(db, 1, { type: "pet_anamnesis.update", values: { petId: 1, endoparasiteProduct: "AI invented product" } }, actor), (error) => error.status === 400 && error.code === "invalid_catalog_value");
  scenarios += 1;
  scenario((await db.get("SELECT COUNT(*) count FROM pet_anamnesis_versions WHERE pet_id=1")).count === 2, "16: rejected catalog value creates no version");
  const degradedCopilot = createCopilot(db);
  const degradedConversation = await degradedCopilot.create({ route: "/pets/1" }, actor);
  const degradedText = "Заполни карточку на собаку по кличке Марсель, владелец у него Ковалев Дмитрий Игоревич. В основное занеси: порода вельш-корги кардиган, дата рождения пятнадцатое апреля две тысячи двадцать четвертого года, окрас триколор, кастрирован, вес тринадцать целых две десятых килограмма. Паспорт номер RU 1205543, группа крови DEA 1.1 положительная, тип шерсти средняя с густым подшерстком, размерная категория средняя, темперамент запиши как спокойный и дружелюбный. В поле содержание напиши, что живет в квартире в городе. В питание внеси Royal Canin Medium Adult. В комментарии к рациону пометь, что ест два раза в день. В обработках от паразитов: от эндопаразитов препарат Мильбемакс, дата обработки десятое мая две тысячи двадцать шестого года. От эктопаразитов препарат Симпарика, дата обработки первое июля две тысячи двадцать шестого года. Теперь по медицинской истории. В перенесенные заболевания пиши: острая хромота. В текущие препараты добавь: Петкам после еды. В поездки и регионы укажи регулярные выезды в Ленинградскую область. И сразу запиши к нашему ортопеду на двадцать четвертое июля две тысячи двадцать шестого года на шесть вечера.";
  const degraded = await degradedCopilot.message(degradedConversation.id, { text: degradedText, route: "/pets/1" }, actor);
  scenario(degraded.proposal?.commands.some((command) => command.type === "pet.update" && command.values.bloodType === "DEA 1.1 положительная") && degraded.proposal.commands.some((command) => command.type === "pet_anamnesis.update") && degraded.message.cards.some((card) => card.kind === "clarification"), "17: degraded mode keeps full update and asks for orthopedist");
  const futureDay = (days, hourUtc) => {
    const d = new Date(Date.now() + days * 86400000);
    d.setUTCHours(hourUtc, 0, 0, 0);
    return d.toISOString();
  };
  const nikaApptIso = futureDay(2, 13);
  const nikaTaskIso = futureDay(2, 9);
  await db.run("INSERT INTO doctor_schedule_intervals(clinic_id,branch_id,doctor_membership_id,starts_at,ends_at,interval_type) VALUES(1,1,100,?,?,'work')",[futureDay(2,8),futureDay(2,18)]);
  const nikaApptDayLabel = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", timeZone: "Europe/Moscow" }).format(new Date(nikaApptIso));
  const slotDayStartIso = futureDay(4, 8);
  const slotDayEndIso = futureDay(4, 18);
  const rescheduleIso = futureDay(4, 10);
  const nikaCopilot=createCopilot(db,{extractIntent:async()=>({action:"task",entities:["client","pet","appointment","medical_record","task"],owner:{fullName:"Анна Петрова"},pet:{alias:"Ника",species:"cat"},searchTerms:["Анна Петрова","Ника"],actions:[{type:"appointment.create",values:{appointmentAt:nikaApptIso,reason:"Повторный приём"}},{type:"task.create",values:{title:"Позвонить владельцу Ники",description:"Напомнить о повторном приёме",taskType:"call",dueAt:nikaTaskIso,priority:"normal"}}]} )});
  const exactText="Назначь Нике повторный приём на завтра в 16:00, в комментарии дай краткий отчет о пациенте и создай задачу позвонить владельцу Ники в 12:00 завтра.";const localCopilot=createCopilot(db);const localConversation=await localCopilot.create({route:"/appointments"},actor);const localResponse=await localCopilot.message(localConversation.id,{text:exactText,route:"/appointments"},actor);scenario(localResponse.proposal?.commands.map(command=>command.type).join(",")==="appointment.create,task.create"&&localResponse.proposal.commands.find(command=>command.type==="appointment.create")?.values.notes.includes("Снижение аппетита"),"18: exact phrase works in degraded mode with medical report");
  const nikaConversation=await nikaCopilot.create({route:"/appointments"},actor);
  const nikaResponse=await nikaCopilot.message(nikaConversation.id,{text:exactText,route:"/appointments"},actor);
  const appointmentCommand=nikaResponse.proposal?.commands.find(command=>command.type==="appointment.create");
  const taskCommand=nikaResponse.proposal?.commands.find(command=>command.type==="task.create");
  scenario(appointmentCommand?.values.petId===2&&appointmentCommand.values.branchId===1&&appointmentCommand.values.doctorId===100&&appointmentCommand.values.repeatOfAppointmentId===1,"19: repeat appointment inherits canonical branch, doctor and source visit");
  scenario(appointmentCommand?.values.notes.includes("Снижение аппетита")&&appointmentCommand.values.notes.includes("Щадящая диета"),"20: appointment comment uses permission-filtered medical summary");
  scenario(taskCommand?.values.appointmentRef==="appointment"&&taskCommand.values.clientId===2&&taskCommand.values.petId===2,"21: call task is linked to appointment result");
  const nikaConfirmed=await nikaCopilot.confirm(nikaResponse.proposal.id,{idempotencyKey:"nika-composite",commands:nikaResponse.proposal.commands},actor);
  scenario(nikaConfirmed.results.map(item=>item.type).join(",")==="appointment.create,task.create","21: appointment and task execute in one confirmed transaction");
  const savedTask=await db.get("SELECT appointment_id,due_at,task_type FROM clinic_tasks WHERE title='Позвонить владельцу Ники'");
  scenario(savedTask?.appointment_id===2&&savedTask.task_type==="call"&&savedTask.due_at===nikaTaskIso,"22: linked call reminder persisted with exact local-noon UTC time");
  const phoneCopilot=createCopilot(db);const phoneConversation=await phoneCopilot.create({route:"/pets"},actor);const phoneAnswer=await phoneCopilot.message(phoneConversation.id,{text:"Напомни номер хозяйки Ники",route:"/pets"},actor);
  scenario(phoneAnswer.message.content.includes("+7 999 111-22-33")&&!phoneAnswer.message.content.includes("перейдите")&&!phoneAnswer.proposal,"24: degraded owner phone question is answered directly without task or navigation");
  const nextAppointment=await phoneCopilot.message(phoneConversation.id,{text:"Когда повторный приём у Ники?",route:"/pets"},actor);scenario(nextAppointment.message.content.includes(nikaApptDayLabel)&&!nextAppointment.proposal,"25: degraded next appointment question returns the fact directly");
  const noAppointmentPermission={...actor,permissions:actor.permissions.filter(permission=>permission!=="appointments.create")};await assert.rejects(executeDomainCommand(db,1,{type:"appointment.create",values:{clientId:2,petId:2,branchId:1,doctorId:100,appointmentAt:futureDay(3,13),reason:"Повторный приём"}},noAppointmentPermission),(error)=>error.status===403&&error.code==="permission_denied");scenarios+=1;

  const turn=await db.get("SELECT steps_json,duration_ms,status FROM ai_copilot_turns WHERE conversation_id=? ORDER BY created_at DESC LIMIT 1",[phoneConversation.id]);
  scenario(Array.isArray(JSON.parse(turn.steps_json))&&JSON.parse(turn.steps_json).length<=8&&turn.duration_ms>=0,"27: bounded tool trace is persisted");
  await phoneCopilot.feedback({messageId:phoneAnswer.message.id,rating:"helpful"},actor);
  scenario((await db.get("SELECT rating FROM ai_copilot_feedback WHERE message_id=?",[phoneAnswer.message.id])).rating==="helpful","28: quick feedback is persisted");
  await assert.rejects(phoneCopilot.feedback({messageId:phoneAnswer.message.id,rating:"incorrect"},registrar),(error)=>error.status===404);scenarios+=1;

  await db.run("INSERT INTO doctor_schedule_intervals(clinic_id,branch_id,doctor_membership_id,starts_at,ends_at,interval_type) VALUES(1,1,100,?,?,'work')",[slotDayStartIso,slotDayEndIso]);
  const slotCopilot=createCopilot(db,{extractIntent:async()=>({action:"question",entities:["pet","appointment"],pet:{alias:"Ника",species:"cat"},searchTerms:["Ника"],questions:["Выберите удобное окно"],actions:[]})});
  const slotConversation=await slotCopilot.create({route:"/appointments"},actor);const slotResponse=await slotCopilot.message(slotConversation.id,{text:"Покажи свободные окна для Ники",route:"/appointments"},actor);
  scenario(slotResponse.message.cards.some(card=>card.kind==="slots"&&card.slots?.length>0),"30: available slots come from the real doctor schedule");
  scenario(slotResponse.message.cards.some(card=>card.kind==="patient_summary"),"31: unified patient summary accompanies the answer");

  let continuationCalls=0;const continuationCopilot=createCopilot(db,{extractIntent:async({text})=>{continuationCalls+=1;if(!text.includes("Уточнение пользователя"))return{action:"task",entities:["pet","task"],pet:{alias:"Ника",species:"cat"},searchTerms:["Ника"],questions:["На какое время поставить звонок?"],actions:[]};return{action:"task",entities:["pet","task"],pet:{alias:"Ника",species:"cat"},searchTerms:["Ника"],questions:[],actions:[{type:"task.create",values:{title:"Контрольный звонок владельцу Ники",taskType:"call",dueAt:"2026-07-20T09:00:00.000Z",priority:"normal"}}]};}});
  const continuationConversation=await continuationCopilot.create({route:"/tasks"},actor);const needsTime=await continuationCopilot.message(continuationConversation.id,{text:"Создай звонок владельцу Ники",route:"/tasks"},actor);const resumed=await continuationCopilot.message(continuationConversation.id,{text:"В понедельник в 12:00",route:"/tasks"},actor);
  scenario(needsTime.continuation&&resumed.proposal?.commands[0].type==="task.create"&&continuationCalls===2,"32: clarification resumes the original command instead of losing it");

  const subsetCopilot=createCopilot(db,{extractIntent:async()=>({action:"task",entities:["pet","task"],pet:{alias:"Ника",species:"cat"},searchTerms:["Ника"],actions:[{type:"task.create",values:{title:"Первое независимое действие",dueAt:"2026-07-21T09:00:00.000Z"}},{type:"task.create",values:{title:"Второе независимое действие",dueAt:"2026-07-21T10:00:00.000Z"}}]})});const subsetConversation=await subsetCopilot.create({route:"/tasks"},actor);const subsetProposal=await subsetCopilot.message(subsetConversation.id,{text:"Создай две задачи для Ники",route:"/tasks"},actor);await subsetCopilot.confirm(subsetProposal.proposal.id,{idempotencyKey:"subset-confirm",commands:[subsetProposal.proposal.commands[0]]},actor);
  scenario((await db.get("SELECT COUNT(*) count FROM clinic_tasks WHERE title LIKE '%независимое действие'")).count===1,"33: user can remove an action before confirmation");

  const followUp=await executeDomainCommand(db,1,{type:"follow_up.create",values:{clientId:2,petId:2,sourceAppointmentId:1,reason:"Контроль питания",dueFrom:"2026-07-25T09:00:00.000Z",dueTo:"2026-07-28T18:00:00.000Z",preferredBranchId:1,preferredDoctorId:100}},actor);
  await executeDomainCommand(db,1,{type:"follow_up.status",values:{followUpId:followUp.id,status:"contacted",reason:"Владелец предупреждён"}},actor);
  scenario((await db.get("SELECT status FROM follow_up_plans WHERE id=?",[followUp.id])).status==="contacted"&&(await db.get("SELECT COUNT(*) count FROM follow_up_plan_history WHERE follow_up_plan_id=?",[followUp.id])).count===2,"34: follow-up lifecycle is immutable and auditable");

  const vaccination=await executeDomainCommand(db,1,{type:"vaccination.create",values:{clientId:1,petId:1,vaccineId:1,doctorId:100,administeredAt:"2026-07-17T08:00:00.000Z",batchNumber:"RB-17",dose:"1 мл",administrationRoute:"подкожно",nextDueAt:"2027-07-17",notes:"Осмотр перед вакцинацией выполнен"}},actor);
  scenario(vaccination.object==="vaccination"&&(await db.get("SELECT COUNT(*) count FROM vaccination_reminders WHERE vaccination_id=?",[vaccination.id])).count===1,"35: vaccination and reminder are written together");
  const messageDraft=await executeDomainCommand(db,1,{type:"message_draft.create",values:{clientId:2,petId:2,channel:"sms",purpose:"service",body:"Напоминаем о контрольном визите Ники."}},actor);
  scenario(messageDraft.sent===false&&(await db.get("SELECT COUNT(*) count FROM ai_message_drafts WHERE id=?",[messageDraft.id])).count===1,"36: communication is prepared as a consent-aware draft and is not sent implicitly");

  await db.run("INSERT INTO clinic_tasks(clinic_id,task_type,title,description,due_at,priority,status,client_id,pet_id,created_by_account_id) VALUES(1,'call','Просроченный звонок','','2026-07-16T09:00:00.000Z','normal','new',2,2,10)");
  const proactiveCopilot=createCopilot(db,{extractIntent:async()=>({action:"question",entities:["pet","task","medical_record"],pet:{alias:"Ника",species:"cat"},searchTerms:["Ника"],questions:[],actions:[]})});const proactiveConversation=await proactiveCopilot.create({route:"/pets/2"},actor);const taskCountBefore=(await db.get("SELECT COUNT(*) count FROM clinic_tasks")).count;const proactiveResponse=await proactiveCopilot.message(proactiveConversation.id,{text:"Что важно по Нике?",route:"/pets/2"},actor);
  scenario(proactiveResponse.message.cards.some(card=>card.kind==="proactive")&&(await db.get("SELECT COUNT(*) count FROM clinic_tasks")).count===taskCountBefore,"37: proactive suggestions never perform an implicit write");

  const activeAppointment=await db.get("SELECT id FROM clinic_appointments WHERE pet_id=2 AND status='planned' ORDER BY id DESC LIMIT 1");
  await executeDomainCommand(db,1,{type:"appointment.reschedule",values:{appointmentId:activeAppointment.id,appointmentAt:rescheduleIso,branchId:1,doctorId:100,reason:"По просьбе владельца"}},actor);
  await executeDomainCommand(db,1,{type:"appointment.cancel",values:{appointmentId:activeAppointment.id,reason:"Владелец отменил визит"}},actor);
  scenario((await db.get("SELECT status,cancellation_note FROM clinic_appointments WHERE id=?",[activeAppointment.id])).status==="cancelled"&&(await db.get("SELECT COUNT(*) count FROM appointment_move_history WHERE appointment_id=?",[activeAppointment.id])).count===1,"38: reschedule and cancellation preserve history and reason");

  const pageCtxConv=await localCopilot.create({route:"/pets/2"},actor);
  const pageCtxRes=await localCopilot.message(pageCtxConv.id,{text:"Напомни телефон владельца",route:"/pets/2"},actor);
  scenario(pageCtxRes.context?.recordLabel==="Ника"&&pageCtxRes.message.content.includes("+7 999 111-22-33"),"39: open page context resolves pet and owner without repeating name");

  const rejectConv=await subsetCopilot.create({route:"/tasks"},actor);
  const rejectProp=await subsetCopilot.message(rejectConv.id,{text:"Создай задачу",route:"/tasks"},actor);
  const rejected=await subsetCopilot.reject(rejectProp.proposal.id,{reason:"Не актуально"},actor);
  scenario(rejected.status==="rejected","40: proposal can be rejected");
  await assert.rejects(subsetCopilot.confirm(rejectProp.proposal.id,{idempotencyKey:"rejected-confirm",commands:rejectProp.proposal.commands},actor),(error)=>error.status===409);scenarios+=1;

  const archived=await subsetCopilot.archive(rejectConv.id,actor);
  scenario(archived.status==="archived","41: conversation can be archived");
  await assert.rejects(subsetCopilot.get(rejectConv.id,actor),(error)=>error.status===404);scenarios+=1;

  await db.run("INSERT OR IGNORE INTO accounts(id,name,is_banned) VALUES(25,'Владелец Врач',0)");
  await db.run("INSERT OR IGNORE INTO memberships(id,account_id,clinic_id,role,is_banned) VALUES(250,25,1,'clinic_owner',0)");
  const ownerAppt=await executeDomainCommand(db,1,{type:"appointment.create",values:{clientId:2,petId:2,branchId:1,doctorId:250,appointmentAt:futureDay(5,11),reason:"Осмотр владельцем"}},actor);
  scenario(ownerAppt.object==="appointment"&&ownerAppt.id>0,"42: clinic_owner can be assigned as doctor in appointment.create");
  console.log(JSON.stringify({ ok: true, scenarios }));
} finally {
  await db.close();
}
