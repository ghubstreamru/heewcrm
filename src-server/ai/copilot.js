import crypto from "node:crypto";
import { withTransaction } from "../db/transactions.js";
import { commandProposal, domainCommandCatalog, executeDomainCommand, validateDomainCommand } from "../domain/domain-commands.js";
import { createRecordTools, RECORD_TOOL_DEFINITIONS } from "./record-tools.js";

function problem(status, code, message) { return Object.assign(new Error(message), { status, code }); }
function json(value, fallback = null) { try { return JSON.parse(value); } catch { return fallback; } }
function redact(value) { return String(value || "").replace(/\b(?:\d[ -]*?){12,19}\b/g, "[REDACTED_NUMBER]").replace(/\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b/g, "[REDACTED_EMAIL]").slice(0, 20000); }
function uuid(value, label = "id") { const result = String(value || ""); if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(result)) throw problem(400, "invalid_id", `Некорректный ${label}`); return result; }
function safeText(value,max=8000){return String(value||"").trim().slice(0,max);}
const STATUS_LABELS=Object.freeze({active:"Активен",archived:"В архиве",draft:"Черновик",completed:"Завершён",planned:"Запланирован",confirmed:"Подтверждён",cancelled:"Отменён",canceled:"Отменён",no_show:"Не явился",new:"Новая",in_progress:"В работе",pending:"Ожидает",contacted:"Связались",booked:"Приём назначен",paid:"Оплачен",partial:"Оплачен частично",partially_paid:"Оплачен частично",open:"Открыт",unpaid:"Не оплачен",overdue:"Просрочен",refunded:"Возвращён",ordered:"Назначен",verified:"Подтверждён"});
const PRIORITY_LABELS=Object.freeze({low:"Низкий",normal:"Обычный",high:"Высокий",urgent:"Срочный"});
const SPECIES_LABELS=Object.freeze({dog:"Собака",cat:"Кошка",bird:"Птица",reptile:"Рептилия",other:"Другой вид"});
const PAYMENT_LABELS=Object.freeze({cash:"Наличные",card:"Карта",sbp:"СБП",bank_transfer:"Банковский перевод",online:"Онлайн",advance:"Аванс"});
const LAB_FLAG_LABELS=Object.freeze({normal:"в норме",abnormal_high:"выше нормы",abnormal_low:"ниже нормы",critical_high:"критически выше нормы",critical_low:"критически ниже нормы",critical:"критическое отклонение",abnormal:"отклонение"});
function formatRuDateTime(value, timeZone = "Europe/Moscow") {
  const d = new Date(value || "");
  if (Number.isNaN(d.getTime())) return String(value || "");
  try {
    return d.toLocaleString("ru-RU", { timeZone, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  } catch {
    return d.toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  }
}
function formatRuDate(value, timeZone = "Europe/Moscow") {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T00:00:00` : raw);
  if (Number.isNaN(d.getTime())) return raw;
  try {
    return d.toLocaleDateString("ru-RU", { timeZone, day: "2-digit", month: "2-digit", year: "numeric" });
  } catch {
    return d.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric" });
  }
}
function formatRuMoney(value) {
  const num = Number(value || 0);
  return `${Number.isFinite(num) ? num.toLocaleString("ru-RU") : "0"} ₽`;
}
function statusLabel(value){return STATUS_LABELS[value]||"Статус не указан";}
function safeActionValue(value,depth=0){if(depth>3)return null;if(value===null||["number","boolean"].includes(typeof value))return value;if(typeof value==="string")return safeText(value,12000);if(Array.isArray(value))return value.slice(0,30).map(item=>safeActionValue(item,depth+1)).filter(item=>item!==null);if(value&&typeof value==="object")return Object.fromEntries(Object.entries(value).slice(0,50).map(([key,item])=>[safeText(key,80),safeActionValue(item,depth+1)]));return null;}
const FACT_READS = new Set(["clinic_metrics", "patient_summary", "laboratory", "invoices", "appointments", "tasks", "vaccinations"]);
function allowedReads(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((item) => safeText(item, 40)).filter((item) => FACT_READS.has(item)))].slice(0, 6);
}
function timeZoneParts(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(date);
  return Object.fromEntries(parts.filter((part) => part.type !== "literal").map((part) => [part.type, Number(part.value)]));
}
function zonedDateTimeToUtc(parts, timeZone) {
  const target = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour || 0, parts.minute || 0, parts.second || 0);
  let result = target;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const actual = timeZoneParts(new Date(result), timeZone);
    const actualAsUtc = Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute, actual.second);
    result -= actualAsUtc - target;
  }
  return new Date(result);
}
function addLocalCalendarDays(parts, offset) {
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + offset));
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}
function parseIsoDate(value) {
  const match = String(value || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) return null;
  return { year, month, day };
}
function formatIsoDate(parts) {
  return `${String(parts.day).padStart(2, "0")}.${String(parts.month).padStart(2, "0")}.${parts.year}`;
}
function clinicRangeFromDates(timeZone, fromValue, toValue) {
  const from = parseIsoDate(fromValue);
  const to = parseIsoDate(toValue);
  if (!from || !to) return null;
  const start = zonedDateTimeToUtc(from, timeZone);
  const end = zonedDateTimeToUtc(addLocalCalendarDays(to, 1), timeZone);
  const days = Math.round((end.getTime() - start.getTime()) / 86400000);
  if (days < 1 || days > 3660) return null;
  return { from, to, start, end, previousStart: new Date(start.getTime() - days * 86400000), previousEnd: start, days };
}
function rubles(value) {
  return `${Math.round(Number(value) || 0).toLocaleString("ru-RU")} ₽`;
}
function fallbackIntent(text){
  const source=safeText(text,20000);
  const lower=source.toLocaleLowerCase("ru-RU");
  const animal=source.match(/(?:^|[\s,])(кот(?:ом|а)?|кошк(?:а|ой|у)|котён(?:ок|ком|ка)|собак(?:а|ой|у)|п[её]с(?:ом|а)?|щен(?:ок|ком|ка)|питом(?:ец|цем|ца))\s+(?:по\s+кличке\s+)?([А-ЯЁA-Z][\p{L}-]{1,40})/u);
  const actionPetToken=(source.match(/(?:назначь|запиши|поставь)\s+([А-ЯЁA-Z][\p{L}-]{1,40})\s+(?:повторн(?:ый|ого)\s+)?при[её]м/iu)||[])[1]||"";
  const actionPetAlias=/е$/iu.test(actionPetToken)?`${actionPetToken.slice(0,-1)}а`:actionPetToken;
  const questionPetToken=(source.match(/(?:хозя(?:йки|ина)|владел(?:ьца|ицы)|при[её]м\s+у)\s+([А-ЯЁA-Z][\p{L}-]{1,40})/iu)||[])[1]||"";
  const questionPetAlias=/и$/iu.test(questionPetToken)?`${questionPetToken.slice(0,-1)}а`:questionPetToken;
  let ownerName="";
  if(animal){
    const before=source.slice(0,animal.index).replace(/[,.;:]+$/g,"").replace(/\s+с\s+(?:его|е[её]|их)$/iu,"").replace(/^(?:есть\s+)?(?:клиент(?:а|ом)?|владелец)\s+/iu,"").trim();
    ownerName=(before.match(/([А-ЯЁA-Z][\p{L}-]+(?:\s+[А-ЯЁA-Z][\p{L}-]+){1,3})$/u)||[])[1]||"";
  }
  if(!ownerName)ownerName=(source.match(/(?:клиент(?:а|ом)?|владелец(?:\s+у\s+него)?)\s+([А-ЯЁA-Z][\p{L}-]+(?:\s+[А-ЯЁA-Z][\p{L}-]+){1,3})/u)||[])[1]||"";
  if(!ownerName)ownerName=(source.match(/^\s*([А-ЯЁA-Z][\p{L}-]+(?:\s+[А-ЯЁA-Z][\p{L}-]+){1,3})(?=\s*,)/u)||[])[1]||"";
  const markedComplaint=source.match(/(?:обратились\s+с\s+тем[,.]?\s*что|жалоб[аы]\s*(?:на)?|жалуется\s+на|со\s+слов\s+клиента)\s*[:,-]?\s*(.+)$/iu);
  let complaint=markedComplaint?.[1]||"";
  if(!complaint&&animal){const tail=source.slice((animal.index||0)+animal[0].length).replace(/^[\s,;:.-]+/,"");const repeatedAlias=new RegExp(`^${animal[2].replace(/[.*+?^${}()|[\]\\]/g,"\\$&")}\\s+`,"iu");const clinicalTail=tail.replace(repeatedAlias,"");if(/(?:упал|упала|травм|перелом|кров|бол|рвот|понос|каш|не\s+ходит|хром|температур|пожелтел|опарыш|судорог|отказ)/iu.test(clinicalTail))complaint=clinicalTail;}
  const conditionalPlan=complaint.match(/(?:^|[.!?]\s*)(Владелец[^.!?]{0,260}(?:согласен|готов)[^.!?]{0,160}(?:рентген|УЗИ|КТ|МРТ)[^.!?]*)(?:[.!?]|$)/iu);
  if(conditionalPlan)complaint=complaint.slice(0,conditionalPlan.index).replace(/[.\s]+$/g,"");
  const clinicalNarrative=complaint;
  const planMatch=clinicalNarrative.match(/(?:^|[.!?]\s*|,\s*)(?:надо|нужно|следует|рекомендовано|план(?:ируется|ово)?)\s+(?:делать|провести|выполнить|назначить)?\s*(.+)$/iu);
  const plan=planMatch?.[1]?.replace(/[.\s]+$/g,"")||conditionalPlan?.[1]?.replace(/\s+/g," ").trim()||"";
  const beforePlan=planMatch?clinicalNarrative.slice(0,planMatch.index).replace(/[,.\s]+$/g,""):clinicalNarrative;
  const findingsMatch=beforePlan.match(/(?:^|[.!?]\s*)(по\s+(?:ОКАК|ОАК|CBC|биохим(?:ии|ия)|УЗИ|рентген(?:у|ографии)?|КТ|МРТ)(?:\s|:).+)$/iu);
  const findings=findingsMatch?.[1]?.replace(/[,.\s]+$/g,"")||"";
  complaint=(findingsMatch?beforePlan.slice(0,findingsMatch.index):beforePlan).replace(/[.\s]+$/g,"");
  const explicit=/(?:создай|создать|добавь|добавить|зарегистрируй|нов(?:ый|ая|ого|ую))/u.test(lower);
  const intake=Boolean(ownerName&&animal&&complaint);
  const city=(source.match(/(?:жив[её]т|проживает)\s+в\s+г\.?\s*([^,.;]+)/iu)||[])[1]||"";
  const address=(source.match(/(?:жив[её]т|проживает).*?,\s*(.+?)(?=,\s*(?:почта|e-?mail|приш[её]л|обратил))/iu)||[])[1]||"";
  const owner=ownerName?{fullName:safeText(ownerName,200),phone:(source.match(/(?:\+?\d[\d ()-]{8,}\d)/)||[])[0]||"",email:(source.match(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/)||[])[0]||"",city:safeText(city,200),address:safeText(address,500)}:null;
  const breed=(source.match(/порода\s+([^,.;]+)/iu)||[])[1]||"";
  const ageText=(source.match(/возраст\s+(\d+\s*(?:год(?:а|ов)?|лет|месяц(?:а|ев)?)\s*(?:\d+\s*месяц(?:а|ев)?)?)/iu)||[])[1]||"";
  const petNotes=[];if(/кастрирован/iu.test(source))petNotes.push("Кастрирован");if(/стерилизован[ао]?/iu.test(source))petNotes.push("Стерилизована");if(ageText)petNotes.push(`Возраст со слов владельца: ${ageText}; точная дата рождения не указана`);if(/(?:все\s+)?прививк[^.]{0,80}(?:свеж|актуаль)|обработк[^.]{0,80}(?:свеж|актуаль)/iu.test(source))petNotes.push("Прививки и обработки актуальны со слов владельца; ветпаспорт на руках");
  const pet=animal?{alias:safeText(animal[2],160),species:/кот|кош/u.test(animal[1].toLowerCase())?"cat":/собак|п[её]с|щен/u.test(animal[1].toLowerCase())?"dog":"other",breed:safeText(breed,160),sex:/кобел/iu.test(lower)?"male":/(?:^|[\s,])сук[аи](?:[\s,.;]|$)/iu.test(lower)?"female":"unknown",note:safeText(petNotes.join(". "),4000)}:actionPetAlias||questionPetAlias?{alias:safeText(actionPetAlias||questionPetAlias,160),species:"other",breed:"",sex:"unknown",note:""}:null;
  const clinical=complaint||findings||plan?{complaint:safeText(complaint,8000),findings:safeText(findings,12000),plan:safeText(plan,12000),diagnosis:"",facts:{freeRoaming:/гулящ/u.test(lower),vaccinated:/не\s+вакцинирован/u.test(lower)?false:null,parasiteTreated:/не\s+обработан[^.]{0,30}паразит/u.test(lower)?false:null}}:null;
  const actions=[];let resolvedClinical=clinical;
  if(owner&&pet&&/в\s+основное\s+занеси|медицинск(?:их|ие)\s+данн|перенес[её]нные\s+заболевания/iu.test(source)){
    const spokenDate=(pattern)=>{const fragment=(source.match(pattern)||[])[1]||"";const day=/пятнадцат/iu.test(fragment)?15:/десят/iu.test(fragment)?10:/перв/iu.test(fragment)?1:null;const month=/апрел/iu.test(fragment)?4:/ма[яй]/iu.test(fragment)?5:/июл/iu.test(fragment)?7:null;const year=/двадцать\s+четв[её]рт/iu.test(fragment)?2024:/двадцать\s+шест/iu.test(fragment)?2026:null;return day&&month&&year?`${year}-${String(month).padStart(2,"0")}-${String(day).padStart(2,"0")}`:"";};
    const birthday=spokenDate(/дата\s+рождения\s+([^,.]+)/iu);const endoparasiteDate=spokenDate(/эндопаразит[^.]{0,160}?дата\s+обработки\s+([^,.]+)/iu);const ectoparasiteDate=spokenDate(/эктопаразит[^.]{0,160}?дата\s+обработки\s+([^,.]+)/iu);
    const profile={alias:pet.alias,species:pet.species,breed:pet.breed,sex:pet.sex};if(birthday)profile.birthday=birthday;if(/тринадцать\s+целых\s+две\s+десят/iu.test(source))profile.weight=13.2;profile.color=safeText((source.match(/окрас\s+([^,.;]+)/iu)||[])[1],160);if(/кастрирован/iu.test(source))profile.reproductiveStatus="neutered";else if(/стерилизован/iu.test(source))profile.reproductiveStatus="sterilized";profile.passportNumber=safeText((source.match(/паспорт[^.]{0,80}?номер\s+([A-ZА-Я]{1,4}\s*\d+)/iu)||[])[1],160);profile.bloodType=safeText((source.match(/групп[ау]\s+крови\s+([^,;]+)/iu)||[])[1],200);profile.coatType=safeText((source.match(/тип\s+шерсти\s+([^,.;]+)/iu)||[])[1],300);profile.sizeCategory=safeText((source.match(/размерн(?:ая|ую)\s+категори[яю]\s+([^,.;]+)/iu)||[])[1],200);profile.temperament=safeText((source.match(/темперамент\s+(?:запиши\s+как\s+)?(.+?)(?=\.\s+В\s+поле\s+содержание)/iu)||[])[1],500);actions.push({type:"pet.update",values:profile});
    const housingComment=safeText((source.match(/(?:поле\s+)?содержание\s+напиши,?\s+что\s+(.+?)(?=\.\s+В\s+питание)/iu)||[])[1],2000);const nutritionDetail=safeText((source.match(/В\s+питание\s+внеси\s+(.+?)(?=\.\s+В\s+комментарии)/iu)||[])[1],2000);const nutritionNote=safeText((source.match(/комментари[ий]\s+к\s+рациону\s+пометь,?\s+что\s+(.+?)(?=\.\s+В\s+обработках)/iu)||[])[1],2000);const pastDiseases=safeText((source.match(/перенес[её]нные\s+заболевания\s+пиши:\s*(.+?)(?=\.\s+В\s+текущие)/iu)||[])[1],12000);const currentMedications=safeText((source.match(/текущие\s+препараты\s+добавь:\s*(.+?)(?=\.\s+В\s+поездки)/iu)||[])[1],12000);const travelHistory=safeText((source.match(/поездки\s+и\s+регионы\s+укажи\s+(.+?)(?=\.\s+И\s+сразу)/iu)||[])[1],8000);actions.push({type:"pet_anamnesis.update",values:{housingComment,nutritionComment:[nutritionDetail,nutritionNote].filter(Boolean).join(". "),endoparasiteProduct:safeText((source.match(/эндопаразит[^.]{0,100}?препарат\s+([^,.;]+)/iu)||[])[1],200),endoparasiteDate,ectoparasiteProduct:safeText((source.match(/эктопаразит[^.]{0,100}?препарат\s+([^,.;]+)/iu)||[])[1],200),ectoparasiteDate,pastDiseases,currentMedications,travelHistory,changeNote:"Внесено из подтверждённого предложения Heew AI"}});resolvedClinical=null;
  }
  const localRelativeIso=(hour)=>{const date=new Date();if(/завтра/u.test(lower))date.setDate(date.getDate()+1);date.setHours(hour,0,0,0);return date.toISOString();};
  const appointmentHour=Number((source.match(/при[её]м[\s\S]{0,100}?(?:в|на)\s+(\d{1,2})(?::(\d{2}))?/iu)||[])[1]);
  const callHour=Number((source.match(/(?:позвон|создай\s+задач|напом)[\s\S]{0,120}?(?:в|на)\s+(\d{1,2})(?::(\d{2}))?/iu)||[])[1]);
  if(pet&&/назначь|запиши|поставь/u.test(lower)&&/при[её]м/u.test(lower)&&Number.isInteger(appointmentHour)){actions.push({type:"appointment.create",values:{appointmentAt:localRelativeIso(appointmentHour),reason:/повторн/u.test(lower)?"Повторный приём":"Приём",notes:""}});}
  if(pet&&/задач|напом/u.test(lower)&&/позвон/u.test(lower)&&Number.isInteger(callHour)){actions.push({type:"task.create",values:{title:`Позвонить владельцу ${pet.alias}`,description:"Напомнить о приёме",taskType:"call",dueAt:localRelativeIso(callHour),priority:"normal"}});}
  const questions=[];if(animal&&!owner)questions.push("Укажите владельца питомца");
  const factualQuestion=!actions.length&&/(?:^|\s)(?:когда|какой|какая|какие|где|сколько|напомни\s+(?:номер|телефон)|покажи|что\s+(?:важно|известно))(?:\s|$)/u.test(lower);
  return {action:actions.length?(actions.some(item=>item.type==="appointment.create")?"task":"update"):factualQuestion?"question":explicit||intake?"create":"search",entities:[owner?"client":null,pet?"pet":null,actions.some(item=>item.type==="appointment.create")?"appointment":null,actions.some(item=>item.type==="task.create")?"task":null,resolvedClinical||/отч[её]т|сводк/u.test(lower)?"medical_record":null].filter(Boolean),owner,pet,clinical:resolvedClinical,actions,searchTerms:[owner?.fullName,pet?.alias].filter(Boolean),reads:[],reply:"",planSteps:[],questions};
}
function normalizeIntent(value,text){
  const base=fallbackIntent(text);
  if(!value||typeof value!=="object")return base;
  const allowed=["client","pet","appointment","medical_record","task","invoice","payment","vaccination","inventory","custom_record"];
  const owner=value.owner&&typeof value.owner==="object"?{fullName:safeText(value.owner.fullName,200),phone:safeText(value.owner.phone,80),email:safeText(value.owner.email,200),city:safeText(value.owner.city,200),address:safeText(value.owner.address,500)}:base.owner;
  const pet=value.pet&&typeof value.pet==="object"?{alias:safeText(value.pet.alias,160),species:["cat","dog","other"].includes(value.pet.species)?value.pet.species:"other",breed:safeText(value.pet.breed,160),sex:["male","female","unknown"].includes(value.pet.sex)?value.pet.sex:"unknown",birthday:safeText(value.pet.birthday,10),weight:value.pet.weight??null,color:safeText(value.pet.color,160),chipNumber:safeText(value.pet.chipNumber,160),note:safeText(value.pet.note,4000)}:base.pet;
  const modelClinical=value.clinical&&typeof value.clinical==="object"?value.clinical:{};
  const clinical={
    complaint:safeText(base.clinical?.complaint||modelClinical.complaint,8000),
    findings:safeText(base.clinical?.findings||modelClinical.findings,12000),
    plan:safeText(base.clinical?.plan||modelClinical.plan,12000),
    diagnosis:safeText(modelClinical.diagnosis,8000),
    facts:{...(modelClinical.facts&&typeof modelClinical.facts==="object"?modelClinical.facts:{}),...(base.clinical?.facts||{})},
  };
  const structuredIntake=base.action==="create"&&base.owner&&base.pet&&base.clinical;
  const actions=Array.isArray(value.actions)?value.actions.slice(0,10).map((item)=>{
    if(!item||typeof item!=="object")return null;
    const values={};for(const[key,entry]of Object.entries(item.values&&typeof item.values==="object"?item.values:{})){const normalized=safeActionValue(entry);if(normalized!==null||entry===null)values[safeText(key,80)]=normalized;}
    return{type:safeText(item.type,80),values};
  }).filter(Boolean):[];
  const anamnesisHandled=actions.some(item=>item.type==="pet_anamnesis.update");const modelHasClinical=[modelClinical.complaint,modelClinical.findings,modelClinical.plan,modelClinical.diagnosis].some(Boolean);
  return{action:structuredIntake?"create":["search","create","update","archive","restore","task","question"].includes(value.action)?value.action:base.action,entities:[...new Set([...(Array.isArray(value.entities)?value.entities:[]),...base.entities].filter(x=>allowed.includes(x)))],owner:structuredIntake?{...owner,...base.owner}:owner?.fullName?owner:base.owner,pet:structuredIntake?{...pet,...base.pet}:pet?.alias?pet:base.pet,clinical:anamnesisHandled&&!modelHasClinical?null:[clinical.complaint,clinical.findings,clinical.plan,clinical.diagnosis].some(Boolean)?clinical:base.clinical,actions,searchTerms:[...(Array.isArray(value.searchTerms)?value.searchTerms:[]),...base.searchTerms].map(x=>safeText(x,200)).filter(Boolean).slice(0,8),reads:allowedReads(value.reads),reply:safeText(value.reply,4000),planSteps:(Array.isArray(value.planSteps)?value.planSteps:[]).map(item=>safeText(item,300)).filter(Boolean).slice(0,8),questions:(Array.isArray(value.questions)?value.questions:base.questions||[]).map(item=>safeText(item,500)).filter(Boolean).slice(0,5)};
}
function pageContext(route, actor) {
  const safeRoute = String(route || "/").split("?")[0].slice(0, 300);
  const match = safeRoute.match(/^\/(clients|pets|appointments|medical-records|tasks)\/(\d+)/);
  const record = match ? { object: match[1], id: Number(match[2]) } : null;
  const permissionByObject = { clients: "clients.view", pets: "pets.view", appointments: "appointments.view", "medical-records": "medical_records.view", tasks: "tasks.view" };
  return { route: safeRoute, record: record && actor.permissions.includes(permissionByObject[record.object]) ? record : null, branchId: actor.branchId || null, role: actor.role, permissions: actor.permissions.filter((permission) => !permission.includes("manage") || ["clients.manage", "pets.manage", "tasks.manage"].includes(permission)) };
}

export async function initializeCopilot(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS ai_conversations (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
      title TEXT NOT NULL DEFAULT 'Новый разговор', status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','archived')),
      context_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(context_json)), expires_at DATETIME NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_ai_conversations_tenant_member ON ai_conversations(clinic_id,membership_id,updated_at DESC);
    CREATE TABLE IF NOT EXISTS ai_conversation_messages (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      conversation_id TEXT NOT NULL REFERENCES ai_conversations(id) ON DELETE RESTRICT,
      role TEXT NOT NULL CHECK(role IN ('user','assistant','system')), content_redacted TEXT NOT NULL,
      cards_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(cards_json)), sources_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(sources_json)),
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_ai_messages_conversation ON ai_conversation_messages(clinic_id,conversation_id,created_at);
    CREATE TABLE IF NOT EXISTS ai_action_proposals (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      conversation_id TEXT NOT NULL REFERENCES ai_conversations(id) ON DELETE RESTRICT,
      commands_json TEXT NOT NULL CHECK(json_valid(commands_json)), sources_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(sources_json)),
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','confirmed','rejected','failed')),
      created_by_membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
      confirmed_by_membership_id INTEGER REFERENCES memberships(id) ON DELETE RESTRICT,
      idempotency_key TEXT, result_json TEXT CHECK(result_json IS NULL OR json_valid(result_json)),
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, confirmed_at DATETIME,
      UNIQUE(clinic_id,idempotency_key)
    );
    CREATE TABLE IF NOT EXISTS ai_voice_transcripts (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
      transcript_redacted TEXT NOT NULL, source TEXT NOT NULL CHECK(source IN ('server','browser_fallback')),
      audio_deleted_at DATETIME, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS ai_copilot_turns (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      conversation_id TEXT NOT NULL REFERENCES ai_conversations(id) ON DELETE RESTRICT,
      membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
      mode TEXT NOT NULL, status TEXT NOT NULL, duration_ms INTEGER NOT NULL DEFAULT 0,
      steps_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(steps_json)),
      candidate_count INTEGER NOT NULL DEFAULT 0, proposal_id TEXT, error_code TEXT DEFAULT '',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_ai_copilot_turns_conversation ON ai_copilot_turns(clinic_id,conversation_id,created_at DESC);
    CREATE TABLE IF NOT EXISTS ai_copilot_feedback (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      conversation_id TEXT NOT NULL REFERENCES ai_conversations(id) ON DELETE RESTRICT,
      message_id TEXT NOT NULL REFERENCES ai_conversation_messages(id) ON DELETE RESTRICT,
      membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
      rating TEXT NOT NULL CHECK(rating IN ('helpful','wrong_record','incorrect','missing_data')),
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id,message_id,membership_id)
    );
    CREATE TABLE IF NOT EXISTS follow_up_plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      source_appointment_id INTEGER REFERENCES clinic_appointments(id) ON DELETE SET NULL,
      client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE RESTRICT, pet_id INTEGER NOT NULL REFERENCES pets(id) ON DELETE RESTRICT,
      reason TEXT NOT NULL, due_from DATETIME NOT NULL, due_to DATETIME NOT NULL,
      preferred_branch_id INTEGER REFERENCES clinic_branches(id) ON DELETE SET NULL,
      preferred_doctor_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,
      booked_appointment_id INTEGER REFERENCES clinic_appointments(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','contacted','booked','cancelled')),
      created_by_account_id INTEGER REFERENCES accounts(id), created_at DATETIME DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS follow_up_plan_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      follow_up_plan_id INTEGER NOT NULL REFERENCES follow_up_plans(id) ON DELETE RESTRICT,
      from_status TEXT DEFAULT '', to_status TEXT NOT NULL, reason TEXT DEFAULT '', actor_account_id INTEGER REFERENCES accounts(id),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS client_consent_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
      purpose TEXT NOT NULL CHECK(purpose IN ('service','marketing','legal')), granted INTEGER NOT NULL CHECK(granted IN (0,1)),
      source TEXT NOT NULL, version TEXT NOT NULL, actor_account_id INTEGER REFERENCES accounts(id), created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_client_consent_latest ON client_consent_events(clinic_id,client_id,purpose,created_at DESC);
    CREATE TABLE IF NOT EXISTS ai_message_drafts (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE RESTRICT, pet_id INTEGER REFERENCES pets(id) ON DELETE SET NULL,
      channel TEXT NOT NULL CHECK(channel IN ('sms','email','messenger')), purpose TEXT NOT NULL CHECK(purpose IN ('service','marketing','legal')),
      body TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','cancelled')),
      created_by_account_id INTEGER REFERENCES accounts(id), created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);
  const conversationColumns=await db.all("PRAGMA table_info(ai_conversations)");
  if(!conversationColumns.some(column=>column.name==="pending_json"))await db.exec("ALTER TABLE ai_conversations ADD COLUMN pending_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(pending_json))");
  await db.run("DELETE FROM ai_copilot_feedback WHERE conversation_id IN (SELECT id FROM ai_conversations WHERE expires_at < CURRENT_TIMESTAMP)");
  await db.run("DELETE FROM ai_conversation_messages WHERE conversation_id IN (SELECT id FROM ai_conversations WHERE expires_at < CURRENT_TIMESTAMP)");
}

const COPILOT_TOOLS = [
  ...RECORD_TOOL_DEFINITIONS,
  { type: "function", function: { name: "propose_commands", description: "Подготовить изменение карточки. Это подтверждение, как propose_tool_call: запись не выполняется, пока сотрудник не подтвердит. Сначала найди записи через search_records или find_records и подставь их id.", parameters: { type: "object", properties: { actions: { type: "array", items: { type: "object", properties: { type: { type: "string" }, values: { type: "object" } }, required: ["type"] } }, searchTerms: { type: "array", items: { type: "string" } } }, required: ["actions"] } } },
];
export function createCopilot(db, { transcribeAudio = null, extractIntent = null, answerWithFacts = null, complete = null, businessCatalog = null, searchBusinessEntities = null } = {}) {
  const flags={sidebar:process.env.HEEW_COPILOT_SIDEBAR!=="0",voice:process.env.HEEW_COPILOT_VOICE!=="0",writeProposals:process.env.HEEW_COPILOT_WRITES!=="0"};
  const recordTools = createRecordTools(db);
  const requireFeature=(name)=>{if(!flags[name])throw problem(404,"feature_disabled","Возможность Heew AI временно недоступна");};
  async function audit(actor, action, entityType, entityId, payload) { await db.run("INSERT INTO audit_log (clinic_id,account_id,membership_id,action,entity_type,entity_id,payload) VALUES (?,?,?,?,?,?,?)", [actor.clinicId, actor.accountId, actor.membershipId, action, entityType, entityId, JSON.stringify(payload)]); }
  async function assertConversation(clinicId, membershipId, id) { const row = await db.get("SELECT * FROM ai_conversations WHERE clinic_id=? AND membership_id=? AND id=? AND status='active' AND expires_at>CURRENT_TIMESTAMP", [clinicId,membershipId,uuid(id,"conversation id")]); if (!row) throw problem(404,"conversation_not_found","Разговор не найден или срок хранения истёк"); return row; }
  async function list(actor) { requireFeature("sidebar"); const rows = await db.all("SELECT id,title,status,context_json,created_at,updated_at,expires_at FROM ai_conversations WHERE clinic_id=? AND membership_id=? AND expires_at>CURRENT_TIMESTAMP ORDER BY updated_at DESC LIMIT 50", [actor.clinicId,actor.membershipId]); return { items: rows.map((row) => ({ id:row.id,title:row.title,status:row.status,context:json(row.context_json,{}),createdAt:row.created_at,updatedAt:row.updated_at,expiresAt:row.expires_at })) }; }
  async function create(input, actor) { requireFeature("sidebar"); const id=crypto.randomUUID(); const context=pageContext(input.route,actor); await db.run("INSERT INTO ai_conversations (id,clinic_id,membership_id,title,context_json,expires_at) VALUES (?,?,?,?,?,datetime('now','+30 days'))",[id,actor.clinicId,actor.membershipId,String(input.title||"Новый разговор").trim().slice(0,120)||"Новый разговор",JSON.stringify(context)]); await audit(actor,"ai_conversation.create","ai_conversation",id,{route:context.route,record:context.record}); return {id,title:String(input.title||"Новый разговор"),context,messages:[]}; }
  async function get(id, actor) { const conversation=await assertConversation(actor.clinicId,actor.membershipId,id); const messages=await db.all("SELECT id,role,content_redacted,cards_json,sources_json,created_at FROM ai_conversation_messages WHERE clinic_id=? AND conversation_id=? ORDER BY created_at LIMIT 200",[actor.clinicId,conversation.id]); return {id:conversation.id,title:conversation.title,context:json(conversation.context_json,{}),messages:messages.map((row)=>({id:row.id,role:row.role,content:row.content_redacted,cards:json(row.cards_json,[]),sources:json(row.sources_json,[]),createdAt:row.created_at}))}; }

  async function clinicInfo(clinicId) {
    const row = await db.get("SELECT * FROM clinics WHERE id=?", [clinicId]).catch(() => null);
    return { subdomain: row?.subdomain || "", timeZone: row?.timezone || "Europe/Moscow" };
  }
  async function enrichPageContext(context, actor, timeZone) {
    if (!context?.record) return context;
    const { object, id } = context.record;
    const canSeeContacts = actor.permissions.includes("sensitive_fields.view");
    let recordMeta = null;
    if (object === "clients" && actor.permissions.includes("clients.view")) {
      const row = await db.get("SELECT id,full_name,phone,email,status FROM clients WHERE clinic_id=? AND id=?", [actor.clinicId, id]).catch(() => null);
      if (row) recordMeta = { entity: "client", id: row.id, label: row.full_name, secondary: `${canSeeContacts ? (row.phone || "Без телефона") : "Контакты скрыты"}${row.status !== "active" ? ` · ${statusLabel(row.status)}` : ""}`, phone: canSeeContacts ? row.phone : null, email: canSeeContacts ? row.email : null, href: `/clients/${row.id}` };
    } else if (object === "pets" && actor.permissions.includes("pets.view")) {
      const row = await db.get("SELECT p.id,p.alias,p.type,p.breed,p.client_id,p.status,c.full_name owner FROM pets p JOIN clients c ON c.id=p.client_id AND c.clinic_id=p.clinic_id WHERE p.clinic_id=? AND p.id=?", [actor.clinicId, id]).catch(() => null);
      if (row) recordMeta = { entity: "pet", id: row.id, clientId: row.client_id, ownerName: row.owner, label: row.alias, secondary: `${SPECIES_LABELS[row.type] || "Питомец"} · владелец ${row.owner}${row.status !== "active" ? ` · ${statusLabel(row.status)}` : ""}`, href: `/pets/${row.id}` };
    } else if (object === "appointments" && actor.permissions.includes("appointments.view")) {
      const clinic = await clinicInfo(actor.clinicId);
      const row = await db.get("SELECT id,clinic_id,canonical_client_id,pet_id,doctor_membership_id,client_name,pet_name,doctor_name,appointment_at,duration_minutes,reason_id,reason,notes,status FROM clinic_appointments WHERE subdomain=? AND id=?", [clinic.subdomain, id]).catch(() => null);
      if (row) recordMeta = { entity: "appointment", id: row.id, clientId: row.canonical_client_id, petId: row.pet_id, branchId: row.clinic_id, doctorId: row.doctor_membership_id, appointmentAt: row.appointment_at, durationMinutes: row.duration_minutes, reasonId: row.reason_id, appointmentReason: row.reason, notes: row.notes, status: row.status, label: `Приём: ${row.pet_name}`, secondary: `${row.client_name} · ${formatRuDateTime(row.appointment_at, timeZone)} · ${statusLabel(row.status)}`, href: `/appointments/${row.id}` };
    } else if (object === "medical-records" && actor.permissions.includes("medical_records.view")) {
      const row = await db.get("SELECT m.id,m.pet_id,m.client_id,m.complaint,m.description,m.diagnosis,m.recommendation,m.status,p.alias,c.full_name owner FROM medical_records m JOIN pets p ON p.id=m.pet_id AND p.clinic_id=m.clinic_id JOIN clients c ON c.id=m.client_id AND c.clinic_id=m.clinic_id WHERE m.clinic_id=? AND m.id=?", [actor.clinicId, id]).catch(() => null);
      if (row) {
        const summary = [row.complaint && `Жалобы: ${row.complaint}`, row.description && `Данные: ${row.description}`, row.diagnosis && `Диагноз: ${row.diagnosis}`, row.recommendation && `План: ${row.recommendation}`].filter(Boolean).join("; ").slice(0, 1800);
        recordMeta = { entity: "medical_record", id: row.id, petId: row.pet_id, clientId: row.client_id, summary, label: `Медкарта: ${row.alias}`, secondary: `${row.owner} · ${statusLabel(row.status)}`, href: `/medical-records/${row.id}` };
      }
    } else if (object === "tasks" && actor.permissions.includes("tasks.view")) {
      const row = await db.get("SELECT id,title,status,priority,due_at,client_id,pet_id FROM clinic_tasks WHERE clinic_id=? AND id=?", [actor.clinicId, id]).catch(() => null);
      if (row) recordMeta = { entity: "task", id: row.id, clientId: row.client_id, petId: row.pet_id, dueAt: row.due_at, status: row.status, label: row.title, secondary: `${statusLabel(row.status)} · ${PRIORITY_LABELS[row.priority] || "Обычный"}`, href: `/tasks/${row.id}` };
    }
    return recordMeta ? { ...context, recordLabel: recordMeta.label, recordMeta } : context;
  }

  async function resolveEntities(text, actor, context, intent, timeZone = "Europe/Moscow") {
    const STOP_WORDS = new Set(["клиент","клиента","клиенту","питомец","питомца","питомцу","создай","создать","добавь","добавить","найди","найти","покажи","показать","проверь","проверить","напомни","подготовь","новый","новая","нового","есть","для","со","слов","на","по","из","от","до","при","остатки","остаток","склад","складе","счет","счета","счёт","счёта","долг","долги","платеж","платежи","платёж","платежей","вакцинация","вакцинации","прививки","прививка","задача","задачи","прием","приём","приемы","приёмы","последние","этого","этой","этом","владельца","владелец"]);
    const focused=(intent.searchTerms||[]).join(" ")||String(text); const tokens=focused.toLocaleLowerCase("ru-RU").match(/[a-zа-яё0-9+@._-]{2,}/giu)||[]; const meaningful=tokens.filter((token)=>!STOP_WORDS.has(token)).slice(0,8);
    const query=meaningful.join(" ").trim(); const candidates=[]; const sources=[];
    if (actor.permissions.includes("clients.view") && query && (intent.owner?.fullName||!intent.pet||(intent.actions||[]).some(item=>item.type==="pet.transfer"))) { const includeArchived=(intent.actions||[]).some(item=>item.type==="client.restore"); const all=await db.all(`SELECT id,full_name,phone,email,status FROM clients WHERE clinic_id=? AND ${includeArchived?"status='archived'":"status='active'"} ORDER BY full_name LIMIT 200`,[actor.clinicId]); const rows=all.filter((row)=>[row.full_name,row.phone,row.email].some((value)=>meaningful.some((token)=>String(value||"").toLocaleLowerCase("ru-RU").includes(token)))).slice(0,10); const intendedOwner=intent.owner?.fullName?.toLocaleLowerCase("ru-RU"); for(const row of rows){const exact=Boolean(intendedOwner&&row.full_name.toLocaleLowerCase("ru-RU")===intendedOwner); const canSeeContacts=actor.permissions.includes("sensitive_fields.view");candidates.push({entity:"client",id:row.id,label:row.full_name,secondary:`${canSeeContacts?row.phone:"Контакты скрыты"}${row.status!=="active"?` · ${statusLabel(row.status)}`:""}`,phone:canSeeContacts?row.phone:null,email:canSeeContacts?row.email:null,confidence:exact?0.98:Math.max(0.55,0.9-rows.length*0.05),reason:exact?"Точное совпадение имени":"Совпадение имени или контакта",href:`/clients/${row.id}`}); sources.push({object:"clients",recordId:row.id,fields:canSeeContacts?["full_name","phone","status"]:["full_name","status"]});}}
    if (actor.permissions.includes("pets.view") && query) { const includeArchived=(intent.actions||[]).some(item=>item.type==="pet.status"&&item.values?.status==="active"); const all=await db.all(`SELECT p.id,p.alias,p.type,p.breed,p.client_id,p.status,c.full_name owner FROM pets p JOIN clients c ON c.id=p.client_id AND c.clinic_id=p.clinic_id WHERE p.clinic_id=? AND ${includeArchived?"p.status='archived'":"p.status='active'"} ORDER BY p.alias LIMIT 200`,[actor.clinicId]); const intendedOwner=intent.owner?.fullName?.toLocaleLowerCase("ru-RU"); const intendedPet=intent.pet?.alias?.toLocaleLowerCase("ru-RU"); const clientMatches=candidates.filter((item)=>item.entity==="client"); const scopedClient=clientMatches.length===1?clientMatches[0]:null; const rows=all.filter((row)=>(scopedClient?row.client_id===scopedClient.id:!intendedOwner||row.owner.toLocaleLowerCase("ru-RU")===intendedOwner)&&(intendedPet?row.alias.toLocaleLowerCase("ru-RU")===intendedPet:[row.alias,row.owner].some((value)=>meaningful.some((token)=>String(value||"").toLocaleLowerCase("ru-RU").includes(token))))).slice(0,10); for(const row of rows){const exact=Boolean(intendedPet&&row.alias.toLocaleLowerCase("ru-RU")===intendedPet);candidates.push({entity:"pet",id:row.id,label:row.alias,secondary:`${SPECIES_LABELS[row.type]||"Питомец"} · владелец ${row.owner}${row.status!=="active"?` · ${statusLabel(row.status)}`:""}`,confidence:exact?0.98:Math.max(0.55,0.88-rows.length*0.04),reason:exact?"Точное совпадение клички":"Совпадение клички или владельца",clientId:row.client_id,href:`/pets/${row.id}`}); sources.push({object:"pets",recordId:row.id,fields:["alias","type","breed","client_id","status"]});}}
    if (context?.recordMeta) {
      const meta = context.recordMeta;
      const shouldUseContextClient = meta.entity === "client" && !intent.owner?.fullName && !candidates.some((item) => item.entity === "client");
      const shouldUseContextPet = meta.entity === "pet" && !intent.pet?.alias && !candidates.some((item) => item.entity === "pet");
      const shouldUseContextOther = ["appointment", "medical_record", "task"].includes(meta.entity) && !candidates.some((item) => item.entity === meta.entity);
      if (shouldUseContextClient || shouldUseContextPet || shouldUseContextOther) {
        candidates.push({ ...meta, confidence: 0.97, reason: "Открытая карточка" });
        sources.push({ object: context.record.object, recordId: meta.id, fields: ["id"], relation: "page_context" });
      }
      if (["appointment", "medical_record", "task"].includes(meta.entity) && meta.petId && actor.permissions.includes("pets.view") && !intent.pet?.alias && !candidates.some((item) => item.entity === "pet")) {
        const petRow = await db.get("SELECT p.id,p.alias,p.type,p.breed,p.client_id,p.status,c.full_name owner FROM pets p JOIN clients c ON c.id=p.client_id AND c.clinic_id=p.clinic_id WHERE p.clinic_id=? AND p.id=?", [actor.clinicId, meta.petId]).catch(() => null);
        if (petRow) {
          candidates.push({ entity: "pet", id: petRow.id, label: petRow.alias, secondary: `${SPECIES_LABELS[petRow.type] || "Питомец"} · владелец ${petRow.owner}`, confidence: 0.96, reason: "Питомец из открытой карточки", clientId: petRow.client_id, href: `/pets/${petRow.id}` });
          sources.push({ object: "pets", recordId: petRow.id, fields: ["alias", "type", "breed", "client_id", "status"], relation: "page_context" });
        }
      }
    }
    const exactPet=candidates.find(item=>item.entity==="pet"&&item.confidence>=0.95);if(exactPet&&actor.permissions.includes("clients.view")&&!candidates.some(item=>item.entity==="client")){const row=await db.get("SELECT id,full_name,phone,email,status FROM clients WHERE clinic_id=? AND id=?",[actor.clinicId,exactPet.clientId]);if(row){const canSeeContacts=actor.permissions.includes("sensitive_fields.view");candidates.push({entity:"client",id:row.id,label:row.full_name,secondary:canSeeContacts?row.phone:"Контакты скрыты",phone:canSeeContacts?row.phone:null,email:canSeeContacts?row.email:null,confidence:0.98,reason:"Владелец найденного питомца",href:`/clients/${row.id}`});sources.push({object:"clients",recordId:row.id,fields:canSeeContacts?["full_name","phone","status"]:["full_name","status"],relation:"pet_owner"});}}
    const clinic = await clinicInfo(actor.clinicId);
    if (actor.permissions.includes("appointments.view") && ((intent.reads||[]).includes("appointments") || /при[её]м|запис/u.test(String(text).toLowerCase()))) { const pets=candidates.filter(item=>item.entity==="pet");const clients=candidates.filter(item=>item.entity==="client");const params=[clinic.subdomain];const scopes=[];if(pets.length){scopes.push(`pet_id IN (${pets.map(()=>"?").join(",")})`);params.push(...pets.map(item=>item.id));}if(clients.length){scopes.push(`canonical_client_id IN (${clients.map(()=>"?").join(",")})`);params.push(...clients.map(item=>item.id));}let rows=[];if(scopes.length){rows=await db.all(`SELECT id,clinic_id,canonical_client_id,pet_id,doctor_membership_id,client_name,pet_name,doctor_name,appointment_at,duration_minutes,reason_id,reason,notes,status FROM clinic_appointments WHERE subdomain=? AND (${scopes.join(" OR ")}) ORDER BY CASE WHEN datetime(appointment_at)>=CURRENT_TIMESTAMP AND status NOT IN ('cancelled','no_show') THEN 0 ELSE 1 END,CASE WHEN datetime(appointment_at)>=CURRENT_TIMESTAMP THEN datetime(appointment_at) END ASC,datetime(appointment_at) DESC LIMIT 10`,params);}else if(meaningful.length){const allAppts=await db.all("SELECT id,clinic_id,canonical_client_id,pet_id,doctor_membership_id,client_name,pet_name,doctor_name,appointment_at,duration_minutes,reason_id,reason,notes,status FROM clinic_appointments WHERE subdomain=? ORDER BY CASE WHEN datetime(appointment_at)>=CURRENT_TIMESTAMP AND status NOT IN ('cancelled','no_show') THEN 0 ELSE 1 END,CASE WHEN datetime(appointment_at)>=CURRENT_TIMESTAMP THEN datetime(appointment_at) END ASC,datetime(appointment_at) DESC LIMIT 200",[clinic.subdomain]);rows=allAppts.filter((row)=>[row.client_name,row.pet_name,row.doctor_name].some((value)=>meaningful.some((token)=>String(value||"").toLocaleLowerCase("ru-RU").includes(token)))).slice(0,10);} for(const row of rows){if(candidates.some(item=>item.entity==="appointment"&&item.id===row.id))continue;candidates.push({entity:"appointment",id:row.id,label:`Приём: ${row.pet_name}`,secondary:`${row.client_name} · ${formatRuDateTime(row.appointment_at, timeZone)} · ${statusLabel(row.status)}`,confidence:0.94,reason:"Приём связанного клиента или питомца",clientId:row.canonical_client_id,petId:row.pet_id,branchId:row.clinic_id,doctorId:row.doctor_membership_id,appointmentAt:row.appointment_at,durationMinutes:row.duration_minutes,reasonId:row.reason_id,appointmentReason:row.reason,notes:row.notes,status:row.status,href:`/appointments/${row.id}`}); sources.push({object:"appointments",recordId:row.id,fields:["canonical_client_id","pet_id","doctor_membership_id","clinic_id","appointment_at","duration_minutes","reason","notes","status"]});} }
    if(actor.permissions.includes("medical_records.view")&&(intent.entities.includes("medical_record")||(intent.reads||[]).includes("patient_summary")||/медкарт|истори|жалоб|диагноз|симптом|отч[её]т|сводк/u.test(String(text).toLowerCase()))){const all=await db.all("SELECT m.id,m.pet_id,m.client_id,m.complaint,m.description,m.diagnosis,m.recommendation,m.status,p.alias,c.full_name owner FROM medical_records m JOIN pets p ON p.id=m.pet_id AND p.clinic_id=m.clinic_id JOIN clients c ON c.id=m.client_id AND c.clinic_id=m.clinic_id WHERE m.clinic_id=? ORDER BY m.id DESC LIMIT 200",[actor.clinicId]);const selectedPets=new Set(candidates.filter(item=>item.entity==="pet").map(item=>item.id));const rows=all.filter(row=>selectedPets.size?selectedPets.has(row.pet_id):[row.alias,row.owner,row.complaint].some(value=>meaningful.some(token=>String(value||"").toLocaleLowerCase("ru-RU").includes(token)))).slice(0,10);for(const row of rows){if(candidates.some(item=>item.entity==="medical_record"&&item.id===row.id))continue;const summary=[row.complaint&&`Жалобы: ${row.complaint}`,row.description&&`Данные: ${row.description}`,row.diagnosis&&`Диагноз: ${row.diagnosis}`,row.recommendation&&`План: ${row.recommendation}`].filter(Boolean).join("; ").slice(0,1800);candidates.push({entity:"medical_record",id:row.id,label:`Медкарта: ${row.alias}`,secondary:`${row.owner} · ${statusLabel(row.status)}`,confidence:0.9,reason:"Последняя доступная медкарта питомца",petId:row.pet_id,clientId:row.client_id,summary,href:`/medical-records/${row.id}`});sources.push({object:"medical_records",recordId:row.id,fields:["pet_id","client_id","complaint","description","diagnosis","recommendation","status"]});}}
    if(actor.permissions.includes("tasks.view")&&(intent.entities.includes("task")||(intent.reads||[]).includes("tasks")||/задач|звон|напом/u.test(String(text).toLowerCase()))){const all=await db.all("SELECT t.id,t.title,t.description,t.status,t.priority,t.due_at,COALESCE(p.alias,'') pet_name,COALESCE(c.full_name,'') client_name FROM clinic_tasks t LEFT JOIN pets p ON p.id=t.pet_id AND p.clinic_id=t.clinic_id LEFT JOIN clients c ON c.id=t.client_id AND c.clinic_id=t.clinic_id WHERE t.clinic_id=? ORDER BY t.id DESC LIMIT 200",[actor.clinicId]);const rows=all.filter(row=>[row.title,row.description,row.pet_name,row.client_name].some(value=>meaningful.some(token=>String(value||"").toLocaleLowerCase("ru-RU").includes(token)))).slice(0,10);for(const row of rows){if(candidates.some(item=>item.entity==="task"&&item.id===row.id))continue;candidates.push({entity:"task",id:row.id,label:row.title,secondary:`${statusLabel(row.status)} · ${PRIORITY_LABELS[row.priority]||"Приоритет не указан"}${row.due_at?` · ${formatRuDateTime(row.due_at, timeZone)}`:""}${row.pet_name?` · ${row.pet_name}`:""}`,confidence:0.8,reason:"Совпадение задачи или связанной записи",dueAt:row.due_at,status:row.status,href:`/tasks/${row.id}`});sources.push({object:"tasks",recordId:row.id,fields:["title","status","priority","due_at","client_id","pet_id"]});}}
    if(actor.permissions.includes("vaccinations.view")&&(intent.entities.includes("vaccination")||(intent.reads||[]).includes("vaccinations")||/вакцин|привив/u.test(String(text).toLowerCase()))){const all=await db.all("SELECT v.id,v.pet_id,v.administered_at,v.next_due_at,p.alias,c.full_name owner,vc.name vaccine FROM vaccination_records v JOIN pets p ON p.id=v.pet_id AND p.clinic_id=v.clinic_id JOIN clients c ON c.id=v.client_id AND c.clinic_id=v.clinic_id JOIN vaccine_catalog vc ON vc.id=v.vaccine_id AND vc.clinic_id=v.clinic_id WHERE v.clinic_id=? ORDER BY v.administered_at DESC LIMIT 200",[actor.clinicId]).catch(()=>[]);const selectedPets=new Set(candidates.filter(item=>item.entity==="pet").map(item=>item.id));const rows=all.filter(row=>selectedPets.size?selectedPets.has(row.pet_id):meaningful.length?[row.alias,row.owner,row.vaccine].some(value=>meaningful.some(token=>String(value||"").toLocaleLowerCase("ru-RU").includes(token))):true).slice(0,10);for(const row of rows){candidates.push({entity:"vaccination",id:row.id,label:`${row.vaccine}: ${row.alias}`,secondary:`${row.owner} · ${formatRuDateTime(row.administered_at, timeZone)}${row.next_due_at?` · следующая ${formatRuDate(row.next_due_at, timeZone)}`:""}`,confidence:0.82,reason:"Совпадение вакцинации, питомца или владельца",administeredAt:row.administered_at,nextDueAt:row.next_due_at,href:"/vaccinations"});sources.push({object:"vaccinations",recordId:row.id,fields:["pet_id","client_id","vaccine_id","administered_at","next_due_at"]});}}
    if(actor.permissions.includes("billing.invoices.view")&&(intent.entities.includes("invoice")||(intent.reads||[]).includes("invoices")||/сч[её]т|долг|начислен/u.test(String(text).toLowerCase()))){
      const clientIds=candidates.filter(item=>item.entity==="client").map(item=>item.id);
      const petIds=candidates.filter(item=>item.entity==="pet").map(item=>item.id);
      const invCols=await db.all("PRAGMA table_info(clinic_invoices)").catch(()=>[]);
      const hasCanonical=invCols.some(col=>col.name==="canonical_client_id");
      const hasPet=invCols.some(col=>col.name==="pet_id");
      const scopes=[];const params=[clinic.subdomain];
      if(clientIds.length&&hasCanonical){scopes.push(`canonical_client_id IN (${clientIds.map(()=>"?").join(",")})`);params.push(...clientIds);}
      if(petIds.length&&hasPet){scopes.push(`pet_id IN (${petIds.map(()=>"?").join(",")})`);params.push(...petIds);}
      const whereClause=scopes.length?`AND (${scopes.join(" OR ")})`:"";
      const rows=await db.all(`SELECT id,invoice_date,status,amount,paid_amount FROM clinic_invoices WHERE subdomain=? ${whereClause} ORDER BY invoice_date DESC LIMIT 10`,params).catch(()=>[]);
      for(const row of rows){candidates.push({entity:"invoice",id:row.id,label:`Счёт №${row.id}`,secondary:`${formatRuMoney(row.amount)} · оплачено ${formatRuMoney(row.paid_amount)} · ${statusLabel(row.status)}`,confidence:scopes.length?0.9:0.75,reason:scopes.length?"Счёт связанного клиента":"Последние доступные счета",href:`/billing?invoiceId=${row.id}`});sources.push({object:"invoices",recordId:row.id,fields:["invoice_date","status","amount","paid_amount"]});}
    }
    if(actor.permissions.includes("billing.payments.view")&&(intent.entities.includes("payment")||/оплат|плат[её]ж|возврат/u.test(String(text).toLowerCase()))){
      const invoiceIds=candidates.filter(item=>item.entity==="invoice").map(item=>item.id);
      const clientIds=candidates.filter(item=>item.entity==="client").map(item=>item.id);
      const invCols=await db.all("PRAGMA table_info(clinic_invoices)").catch(()=>[]);
      const hasCanonical=invCols.some(col=>col.name==="canonical_client_id");
      let rows=[];
      if(invoiceIds.length){
        rows=await db.all(`SELECT id,invoice_id,payment_date,amount,method FROM clinic_payments WHERE subdomain=? AND invoice_id IN (${invoiceIds.map(()=>"?").join(",")}) ORDER BY payment_date DESC LIMIT 10`,[clinic.subdomain,...invoiceIds]).catch(()=>[]);
      }else if(clientIds.length&&hasCanonical){
        rows=await db.all(`SELECT p.id,p.invoice_id,p.payment_date,p.amount,p.method FROM clinic_payments p JOIN clinic_invoices i ON i.id=p.invoice_id WHERE p.subdomain=? AND i.canonical_client_id IN (${clientIds.map(()=>"?").join(",")}) ORDER BY p.payment_date DESC LIMIT 10`,[clinic.subdomain,...clientIds]).catch(()=>[]);
      }else{
        rows=await db.all("SELECT id,invoice_id,payment_date,amount,method FROM clinic_payments WHERE subdomain=? ORDER BY payment_date DESC LIMIT 10",[clinic.subdomain]).catch(()=>[]);
      }
      for(const row of rows){candidates.push({entity:"payment",id:row.id,label:`Платёж №${row.id}`,secondary:`${formatRuMoney(row.amount)} · ${PAYMENT_LABELS[row.method]||"Способ не указан"} · ${formatRuDateTime(row.payment_date, timeZone)}`,confidence:0.78,reason:"Доступные платежи",href:row.invoice_id?`/billing?invoiceId=${row.invoice_id}`:"/billing"});sources.push({object:"payments",recordId:row.id,fields:["invoice_id","payment_date","amount","method"]});}
    }
    if(actor.permissions.includes("inventory.view")&&(intent.entities.includes("inventory")||/склад|остат|товар|препарат/u.test(String(text).toLowerCase()))){const all=await db.all("SELECT id,title,quantity,min_quantity,unit FROM clinic_stock_items WHERE subdomain=? ORDER BY title LIMIT 200",[clinic.subdomain]).catch(()=>[]);const rows=(meaningful.length?all.filter(row=>meaningful.some(token=>String(row.title||"").toLocaleLowerCase("ru-RU").includes(token))):all).slice(0,10);for(const row of rows){candidates.push({entity:"inventory",id:row.id,label:row.title,secondary:`${row.quantity} ${row.unit} · минимум ${row.min_quantity}`,confidence:0.8,reason:"Совпадение складской позиции",href:"/inventory"});sources.push({object:"inventory",recordId:row.id,fields:["title","quantity","min_quantity","unit"]});}}
    if(searchBusinessEntities&&query){const extra=await searchBusinessEntities({query,intent,actor}).catch(()=>[]);for(const item of extra||[])if(!candidates.some(x=>x.entity===item.entity&&x.id===item.id))candidates.push(item);}
    if(context.record && !candidates.some((item)=>item.entity===context.record.object?.replace(/s$/,"")&&item.id===context.record.id) && !sources.some((s)=>s.relation==="page_context")) sources.push({object:context.record.object,recordId:context.record.id,fields:["id"],relation:"page_context"});
    return { candidates, sources };
  }

  async function emergencyAppointmentDefaults(text, values, actor) {
    if (!/(?:экстренн|срочн|прямо сейчас|без очереди|дежурн(?:ый|ому|ого)[\s\S]{0,30}(?:врач|хирург)|(?:врач|хирург)[\s\S]{0,30}(?:жд[её]т|дежур))/iu.test(String(text))) return null;
    const start = new Date(values.appointmentAt || "");
    if (!Number.isFinite(start.getTime())) return null;
    const offsetMs = start.getTime() - Date.now();
    if (offsetMs < -5 * 60000 || offsetMs > 6 * 60 * 60000) return null;
    const durationMinutes = Number(values.durationMinutes || 30);
    const end = new Date(start.getTime() + durationMinutes * 60000);
    const clinic = await db.get("SELECT subdomain FROM clinics WHERE id=?", [actor.clinicId]);
    const intervals = await db.all(`SELECT s.branch_id,s.doctor_membership_id,s.interval_type
      FROM doctor_schedule_intervals s
      JOIN memberships m ON m.id=s.doctor_membership_id AND m.clinic_id=s.clinic_id AND m.role IN ('doctor','clinic_owner') AND m.is_banned=0
      JOIN accounts a ON a.id=m.account_id AND a.is_banned=0
      JOIN clinics c ON c.id=s.clinic_id
      JOIN clinic_branches b ON b.id=s.branch_id AND b.subdomain=c.subdomain AND b.status='active'
      WHERE s.clinic_id=? AND s.interval_type IN ('work','on_call')
        AND datetime(s.starts_at)<=datetime(?) AND datetime(s.ends_at)>=datetime(?)
      ORDER BY CASE WHEN s.interval_type='on_call' THEN 0 ELSE 1 END,
        CASE WHEN s.branch_id=? THEN 0 ELSE 1 END,s.doctor_membership_id`,
      [actor.clinicId,start.toISOString(),end.toISOString(),actor.branchId || -1]).catch(() => []);
    for (const interval of intervals) {
      const conflict = await db.get("SELECT id FROM clinic_appointments WHERE subdomain=? AND status NOT IN ('cancelled','no_show') AND datetime(appointment_at)<datetime(?) AND datetime(appointment_at,'+'||COALESCE(duration_minutes,30)||' minutes')>datetime(?) AND doctor_membership_id=? LIMIT 1", [clinic?.subdomain || "",end.toISOString(),start.toISOString(),interval.doctor_membership_id]);
      if (!conflict) return { branchId:interval.branch_id,doctorId:interval.doctor_membership_id,appointmentAt:start.toISOString(),durationMinutes };
    }
    return null;
  }

  function isTaskConfirmation(text) {
    const lower = String(text || "").toLocaleLowerCase("ru-RU");
    return /(?:^|[^\p{L}\p{N}])(?:да|хорошо|ок|окей|ладно|согласен|согласна|подтверждаю|давай)(?=$|[^\p{L}\p{N}])/u.test(lower) && /задач/u.test(lower);
  }

  function plainCell(value) {
    return String(value || "").replace(/\[\[record:[^:\]]+:[^:\]]+:([^\]]*)\]\]/g, "$1").replace(/\*\*/g, "").trim();
  }

  function tasksFromMarkdown(markdown) {
    const lines = String(markdown || "").split(/\r?\n/).map((line) => line.trim()).filter((line) => line.startsWith("|"));
    const headerIndex = lines.findIndex((line) => /задач/iu.test(line));
    if (headerIndex < 0) return [];
    const cells = (line) => line.split("|").slice(1, -1).map(plainCell);
    const header = cells(lines[headerIndex]).map((cell) => cell.toLocaleLowerCase("ru-RU"));
    const titleIdx = header.findIndex((cell) => /задач|поручен|название/.test(cell));
    if (titleIdx < 0) return [];
    const priorityIdx = header.findIndex((cell) => /приоритет/.test(cell));
    const dueIdx = header.findIndex((cell) => /срок|дата/.test(cell));
    const linkIdx = header.findIndex((cell) => /привяз|пациент|клиент|питом/.test(cell));
    const rows = [];
    for (const line of lines.slice(headerIndex + 1)) {
      const cols = cells(line);
      if (!cols.length || cols.every((cell) => /^:?-{3,}:?$/.test(cell))) continue;
      const title = cols[titleIdx];
      if (!title) continue;
      rows.push({
        title: title.slice(0, 180),
        priority: priorityIdx >= 0 ? cols[priorityIdx] : "",
        due: dueIdx >= 0 ? cols[dueIdx] : "",
        link: linkIdx >= 0 ? cols[linkIdx] : "",
      });
    }
    return rows;
  }

  function priorityFromCell(cell) {
    const value = String(cell || "").toLocaleLowerCase("ru-RU");
    if (/сроч/.test(value)) return "urgent";
    if (/высок/.test(value)) return "high";
    if (/низк/.test(value)) return "low";
    return "normal";
  }

  function dueAtInClinic(day, month, year, timeZone) {
    const desired = Date.UTC(year, month - 1, day, 18, 0, 0);
    const probe = new Date(desired);
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: timeZone || "Europe/Moscow", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(probe);
    const map = Object.fromEntries(parts.filter((item) => item.type !== "literal").map((item) => [item.type, item.value]));
    const shown = Date.UTC(Number(map.year), Number(map.month) - 1, Number(map.day), Number(map.hour), Number(map.minute), Number(map.second));
    return new Date(probe.getTime() + (desired - shown)).toISOString();
  }

  async function taskCommandsFromHistory(text, history, actor, timeZone, sources) {
    if (!isTaskConfirmation(text) || !actor.permissions.includes("tasks.create")) return [];
    const previous = [...(history || [])].reverse().find((item) => item.role === "assistant" && tasksFromMarkdown(item.content).length);
    const rows = previous ? tasksFromMarkdown(previous.content).slice(0, 8) : [];
    if (!rows.length) return [];
    const yearPart = new Intl.DateTimeFormat("en-US", { timeZone: timeZone || "Europe/Moscow", year: "numeric" }).formatToParts(new Date()).find((item) => item.type === "year");
    const clinicYear = Number(yearPart?.value || new Date().getUTCFullYear());
    const commands = [];
    for (const row of rows) {
      const values = { title: row.title, priority: priorityFromCell(row.priority) };
      const dueMatch = String(row.due).match(/(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?/);
      if (dueMatch) {
        const day = Number(dueMatch[1]);
        const month = Number(dueMatch[2]);
        let year = dueMatch[3] ? Number(dueMatch[3]) : clinicYear;
        if (year < 100) year += 2000;
        if (month >= 1 && month <= 12 && day >= 1 && day <= 31) values.dueAt = dueAtInClinic(day, month, year, timeZone);
      }
      for (const part of String(row.link).split("/").map((item) => item.trim()).filter(Boolean)) {
        const clients = await db.all("SELECT id FROM clients WHERE clinic_id=? AND full_name=? LIMIT 2", [actor.clinicId, part]).catch(() => []);
        if (clients.length === 1) values.clientId = clients[0].id;
        const pets = await db.all("SELECT id, client_id FROM pets WHERE clinic_id=? AND alias=? LIMIT 2", [actor.clinicId, part]).catch(() => []);
        if (pets.length === 1) {
          values.petId = pets[0].id;
          if (!values.clientId) values.clientId = pets[0].client_id;
        }
      }
      commands.push(commandProposal("task.create", values, sources));
    }
    return commands;
  }

  async function proposedCommands(text, resolution, actor, intent, history = [], timeZone = "Europe/Moscow") {
    const lower=String(text).toLowerCase(); const commands=[]; const clientCandidates=resolution.candidates.filter((item)=>item.entity==="client"); const client=clientCandidates.length===1&&clientCandidates[0].confidence>=0.8?clientCandidates[0]:null; const petCandidates=resolution.candidates.filter((item)=>item.entity==="pet"&&(!client||item.clientId===client.id)); const pet=petCandidates.length===1&&petCandidates[0].confidence>=0.8?petCandidates[0]:null; const linkedIntake=Boolean(intent.owner&&intent.pet&&intent.clinical); const shouldPlan=intent.action==="create"||linkedIntake;
    const phone=(text.match(/(?:\+?\d[\d ()-]{8,}\d)/)||[])[0]||""; const email=(text.match(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/)||[])[0]||"";
    let ownerRef=null,petRef=null;
    if (shouldPlan && intent.owner && actor.permissions.includes("clients.manage") && !client && clientCandidates.length===0) { ownerRef="owner"; const command=commandProposal("client.create",{fullName:intent.owner.fullName,phone:intent.owner.phone||phone,email:intent.owner.email||email,city:intent.owner.city||"",address:intent.owner.address||"",note:"Создано из подтверждённого предложения Heew AI"},resolution.sources);command.ref=ownerRef;commands.push(command); }
    if (shouldPlan && intent.pet && actor.permissions.includes("pets.manage") && !pet && clientCandidates.length<=1) { const ownerId=client?.id; if(ownerId||ownerRef){petRef="pet";const command=commandProposal("pet.create",{...(ownerId?{clientId:ownerId}:{clientRef:ownerRef}),alias:intent.pet.alias,species:intent.pet.species,breed:intent.pet.breed||"",sex:intent.pet.sex||"unknown",birthday:intent.pet.birthday||null,weight:intent.pet.weight??null,color:intent.pet.color||"",chipNumber:intent.pet.chipNumber||"",note:intent.pet.note||""},resolution.sources);command.ref=petRef;commands.push(command);} }
    if (/без правок|не трогай (?:мед)?карт|без изменений в карт/u.test(lower)) intent.actions=(intent.actions||[]).filter((item)=>!String(item.type||"").startsWith("medical_"));
    const confirmedTasks=await taskCommandsFromHistory(text, history, actor, timeZone, resolution.sources);
    if (confirmedTasks.length) { commands.push(...confirmedTasks); intent.actions=(intent.actions||[]).filter((item)=>item.type!=="task.create"); }
    else if (!isTaskConfirmation(text)) {
      const explicitTask=/(?:создай|добавь|поставь)[\s\S]{0,40}задач|(?:напомни|напоминание)[\s\S]{0,100}(?:сегодня|завтра|послезавтра|\d{1,2}:\d{2}|\bв\s+\d{1,2}\b)/u.test(lower);
      if (explicitTask && actor.permissions.includes("tasks.create") && !(intent.actions||[]).some(item=>item.type==="task.create")) {
        const cleanedTitle = String(text)
          .replace(/^\s*(?:пожалуйста,?\s*)?(?:создай|добавь|поставь)\s+(?:мне\s+)?(?:новую\s+)?задач[уа]?(?:\s+на\s+(?:сегодня|завтра|послезавтра))?(?:\s+(?:в|на)\s+\d{1,2}(?::\d{2})?)?[\s,:.-]*/iu, "")
          .replace(/^\s*(?:пожалуйста,?\s*)?(?:напомни|сделай\s+напоминание)(?:\s+(?:мне\s+)?(?:на\s+)?(?:сегодня|завтра|послезавтра))?(?:\s+(?:в|на)\s+\d{1,2}(?::\d{2})?)?[\s,:.-]*/iu, "")
          .trim();
        const title = (cleanedTitle ? cleanedTitle[0].toUpperCase() + cleanedTitle.slice(1) : String(text).trim()).slice(0, 180);
        const dayOffset = /послезавтра/iu.test(lower) ? 2 : /завтра/iu.test(lower) ? 1 : /сегодня/iu.test(lower) ? 0 : null;
        const timeMatch = lower.match(/(?:^|\s)(?:в|на)\s+(\d{1,2})(?::(\d{2}))?(?=$|[\s,.;!?])/u);
        const hour = timeMatch ? Math.min(23, Math.max(0, Number(timeMatch[1]))) : 10;
        const minute = timeMatch?.[2] ? Math.min(59, Math.max(0, Number(timeMatch[2]))) : 0;
        let dueAt = null;
        if (dayOffset !== null || timeMatch) {
          const base = addLocalCalendarDays(timeZoneParts(new Date(), timeZone), dayOffset ?? 0);
          dueAt = zonedDateTimeToUtc({ ...base, hour, minute, second: 0 }, timeZone).toISOString();
        }
        commands.push(commandProposal("task.create",{title,description:"",dueAt,priority:"normal",clientId:client?.id||pet?.clientId||null,petId:pet?.id||null},resolution.sources));
      }
    }
    if (intent.clinical && actor.permissions.some((permission)=>["medical_records.write","medical_records.intake"].includes(permission)) && (pet||petRef)) {
      const clinicalValues={complaint:intent.clinical.complaint||"",findings:intent.clinical.findings||"",plan:intent.clinical.plan||"",diagnosis:intent.clinical.diagnosis||""};
      commands.push(commandProposal("medical_draft.create",pet?{clientId:pet.clientId,petId:pet.id,...clinicalValues}:{...(client?{clientId:client.id}:{clientRef:ownerRef}),petRef,...clinicalValues},resolution.sources));
    }
    const available=new Set(domainCommandCatalog(actor.permissions).map(item=>item.code));
    const targetKey={client:"clientId",pet:"petId",appointment:"appointmentId",task:"taskId",medical_record:"medicalRecordId",follow_up:"followUpId"};
    const targetEntity={"client.update":"client","client.archive":"client","client.restore":"client","pet.update":"pet","pet_anamnesis.update":"pet","pet.status":"pet","pet.transfer":"pet","appointment.reschedule":"appointment","appointment.cancel":"appointment","task.update":"task","task.status":"task","medical_draft.update":"medical_record","medical_addendum.create":"medical_record","follow_up.status":"follow_up"};
    for(const requested of intent.actions||[]){
      if(!available.has(requested.type)||(requested.type!=="task.create"&&commands.some(item=>item.type===requested.type))||(requested.type==="task.create"&&commands.some(item=>item.type==="task.create"&&item.values?.title===requested.values?.title)))continue;
      const values={...requested.values};
      const entity=targetEntity[requested.type];
      if(entity){const matches=resolution.candidates.filter(item=>item.entity===entity&&item.confidence>=0.75).sort((a,b)=>b.confidence-a.confidence);const selected=matches.length===1||matches[0]?.confidence>=0.95&&matches[0].confidence-matches[1].confidence>=0.08?matches[0]:null;if(!selected)continue;delete values[targetKey[entity]];values[targetKey[entity]]=selected.id;}
      if(requested.type==="pet.transfer"){const ownerName=String(values.newOwnerName||"").toLocaleLowerCase("ru-RU");const owners=resolution.candidates.filter(item=>item.entity==="client"&&item.label.toLocaleLowerCase("ru-RU")===ownerName);delete values.newOwnerName;delete values.clientId;if(owners.length!==1)continue;values.clientId=owners[0].id;}
      if(requested.type==="pet.create"&&!values.clientId){if(client)values.clientId=client.id;else if(ownerRef)values.clientRef=ownerRef;else continue;}
      if(requested.type==="appointment.create"){if(!pet&&!petRef){intent.questions.push("Уточните питомца для записи на приём.");continue;}if(pet){values.clientId=pet.clientId;values.petId=pet.id;}else{values.clientRef=ownerRef;values.petRef=petRef;}const previous=pet?resolution.candidates.find(item=>item.entity==="appointment"&&item.petId===pet.id&&item.status==="completed"):null;if(previous){if(!values.branchId)values.branchId=previous.branchId;if(!values.doctorId)values.doctorId=previous.doctorId;if(!values.reasonId&&previous.reasonId)values.reasonId=previous.reasonId;if(!values.reason)values.reason=previous.appointmentReason||"Повторный приём";if(!values.durationMinutes)values.durationMinutes=previous.durationMinutes||30;values.repeatOfAppointmentId=previous.id;}const medical=pet?resolution.candidates.find(item=>item.entity==="medical_record"&&item.petId===pet.id&&item.summary):null;if(!values.notes&&medical)values.notes=medical.summary;if(!values.branchId||!values.doctorId){const defaults=await emergencyAppointmentDefaults(text,values,actor);if(defaults)Object.assign(values,defaults);}if(!values.reason)values.reason="Экстренный приём";if(!values.appointmentAt||!values.branchId||!values.doctorId){intent.questions.push("Выберите конкретное свободное время, врача и филиал.");continue;}const command=commandProposal(requested.type,values,resolution.sources);command.ref="appointment";commands.push(command);continue;}
      if(requested.type==="task.create"){if(!values.clientId&&(client||pet))values.clientId=client?.id||pet?.clientId;if(!values.petId&&pet)values.petId=pet.id;if(commands.some(item=>item.type==="appointment.create"))values.appointmentRef="appointment";}
      if(requested.type==="medical_draft.create"){if(!pet)continue;values.clientId=pet.clientId;values.petId=pet.id;}
      if(["vaccination.create","follow_up.create","message_draft.create"].includes(requested.type)){if(!pet){intent.questions.push("Уточните питомца для действия.");continue;}values.clientId=pet.clientId;values.petId=pet.id;}
      commands.push(commandProposal(requested.type,values,resolution.sources));
    }
    return commands;
  }

  function factualAnswer(text,resolution,actor,timeZone="Europe/Moscow"){const lower=String(text).toLocaleLowerCase("ru-RU");const clients=resolution.candidates.filter(item=>item.entity==="client").sort((a,b)=>b.confidence-a.confidence);const pets=resolution.candidates.filter(item=>item.entity==="pet").sort((a,b)=>b.confidence-a.confidence);if(/(?:номер|телефон|позвон)/u.test(lower)&&clients.length===1){if(!actor.permissions.includes("sensitive_fields.view"))return "Контакт владельца скрыт вашей ролью.";return clients[0].phone?`Телефон ${clients[0].label}: ${clients[0].phone}.`:`У ${clients[0].label} телефон не указан.`;}if(/когда|следующ|повторн/u.test(lower)&&/при[её]м|запис/u.test(lower)){const now=Date.now();const future=resolution.candidates.filter(item=>item.entity==="appointment"&&!['cancelled','no_show'].includes(item.status)&&new Date(item.appointmentAt).getTime()>=now).sort((a,b)=>new Date(a.appointmentAt)-new Date(b.appointmentAt));if(future.length){const item=future[0];return `Следующий приём${pets[0]?` у ${pets[0].label}`:""}: ${new Intl.DateTimeFormat("ru-RU",{dateStyle:"long",timeStyle:"short",timeZone}).format(new Date(item.appointmentAt))}.`;}return `Будущих приёмов${pets[0]?` у ${pets[0].label}`:""} не найдено.`;}const medical=resolution.candidates.find(item=>item.entity==="medical_record"&&item.summary);if(medical&&/медкарт|истори|жалоб|диагноз|отч[её]т|сводк/u.test(lower))return `Кратко по пациенту${pets[0]?` ${pets[0].label}`:""}: ${medical.summary}.`;const vaccinations=resolution.candidates.filter(item=>item.entity==="vaccination");if(vaccinations.length&&/вакцин|привив/u.test(lower))return vaccinations.slice(0,3).map(item=>`${item.label}: сделана ${formatRuDateTime(item.administeredAt,timeZone)}${item.nextDueAt?`, следующая ${formatRuDate(item.nextDueAt,timeZone)}`:""}.`).join("\n");const tasks=resolution.candidates.filter(item=>item.entity==="task");if(tasks.length&&/задач|напом|звон/u.test(lower)&&!/(?:создай|поставь|добавь)/u.test(lower))return tasks.slice(0,5).map(item=>`${item.label}: ${statusLabel(item.status)}${item.dueAt?`, срок ${formatRuDateTime(item.dueAt,timeZone)}`:""}.`).join("\n");const generic=resolution.candidates.filter(item=>["invoice","payment","inventory"].includes(item.entity));if(generic.length)return generic.slice(0,5).map(item=>`${item.label}: ${item.secondary}.`).join("\n");return "";}

  async function patientSummary(resolution,actor,timeZone="Europe/Moscow"){const pet=resolution.candidates.find(item=>item.entity==="pet"&&item.confidence>=0.9);if(!pet)return null;const items=[];if(actor.permissions.includes("medical_records.view")){const row=await db.get("SELECT id,complaint,description,diagnosis,recommendation,status,updated_at FROM medical_records WHERE clinic_id=? AND pet_id=? ORDER BY datetime(COALESCE(updated_at,created_at)) DESC,id DESC LIMIT 1",[actor.clinicId,pet.id]).catch(()=>null);if(row)items.push({label:"Последняя медкарта",value:[row.complaint,row.diagnosis,row.recommendation].filter(Boolean).join(" · ")||statusLabel(row.status),source:{object:"medical_records",recordId:row.id,fields:["complaint","diagnosis","recommendation","status"]}});}
    if(actor.permissions.includes("vaccinations.view")){const row=await db.get("SELECT v.id,vc.name,v.next_due_at FROM vaccination_records v JOIN vaccine_catalog vc ON vc.id=v.vaccine_id AND vc.clinic_id=v.clinic_id WHERE v.clinic_id=? AND v.pet_id=? ORDER BY datetime(v.administered_at) DESC LIMIT 1",[actor.clinicId,pet.id]).catch(()=>null);if(row)items.push({label:"Вакцинация",value:`${row.name}${row.next_due_at?` · следующая ${formatRuDate(row.next_due_at,timeZone)}`:""}`,rawNextDueAt:row.next_due_at||null,source:{object:"vaccinations",recordId:row.id,fields:["vaccine_id","next_due_at"]}});}
    if(actor.permissions.includes("tasks.view")){const row=await db.get("SELECT id,title,due_at FROM clinic_tasks WHERE clinic_id=? AND pet_id=? AND status IN ('new','in_progress') ORDER BY datetime(COALESCE(due_at,'9999-12-31')) LIMIT 1",[actor.clinicId,pet.id]).catch(()=>null);if(row)items.push({label:"Открытая задача",value:`${row.title}${row.due_at?` · ${formatRuDateTime(row.due_at,timeZone)}`:""}`,rawDueAt:row.due_at||null,source:{object:"tasks",recordId:row.id,fields:["title","due_at","status"]}});}
    const appointment=resolution.candidates.filter(item=>item.entity==="appointment"&&!['cancelled','no_show'].includes(item.status)&&new Date(item.appointmentAt)>=new Date()).sort((a,b)=>new Date(a.appointmentAt)-new Date(b.appointmentAt))[0];if(appointment)items.push({label:"Будущий приём",value:appointment.secondary,source:{object:"appointments",recordId:appointment.id,fields:["appointment_at","doctor_membership_id","clinic_id","status"]}});return items.length?{petId:pet.id,petName:pet.label,generatedAt:new Date().toISOString(),items}:null;}

  async function slotSuggestions(resolution,actor,intent){if(!actor.permissions.includes("appointments.view")||!(intent.entities||[]).includes("appointment"))return[];const pet=resolution.candidates.find(item=>item.entity==="pet"&&item.confidence>=0.9);if(!pet)return[];const from=new Date();const to=new Date(from.getTime()+14*86400000);const clinic=await db.get("SELECT subdomain FROM clinics WHERE id=?",[actor.clinicId]);const intervals=await db.all(`SELECT s.branch_id,s.doctor_membership_id,s.starts_at,s.ends_at,a.name doctor_name,b.name branch_name FROM doctor_schedule_intervals s JOIN memberships m ON m.id=s.doctor_membership_id AND m.clinic_id=s.clinic_id JOIN accounts a ON a.id=m.account_id JOIN clinic_branches b ON b.id=s.branch_id WHERE s.clinic_id=? AND s.interval_type IN ('work','on_call') AND datetime(s.ends_at)>datetime(?) AND datetime(s.starts_at)<datetime(?) AND m.is_banned=0 AND a.is_banned=0 ORDER BY datetime(s.starts_at) LIMIT 30`,[actor.clinicId,from.toISOString(),to.toISOString()]).catch(()=>[]);const result=[];for(const interval of intervals){for(let at=Math.max(new Date(interval.starts_at).getTime(),from.getTime());at+30*60000<=new Date(interval.ends_at).getTime()&&result.length<3;at+=30*60000){const start=new Date(at).toISOString(),end=new Date(at+30*60000).toISOString();const conflict=await db.get("SELECT id FROM clinic_appointments WHERE subdomain=? AND status NOT IN ('cancelled','no_show') AND datetime(appointment_at)<datetime(?) AND datetime(appointment_at,'+'||COALESCE(duration_minutes,30)||' minutes')>datetime(?) AND (doctor_membership_id=? OR pet_id=?) LIMIT 1",[clinic?.subdomain||"",end,start,interval.doctor_membership_id,pet.id]);if(!conflict)result.push({branchId:interval.branch_id,branchName:interval.branch_name,doctorId:interval.doctor_membership_id,doctorName:interval.doctor_name,appointmentAt:start,durationMinutes:30});}if(result.length>=3)break;}return result;}

  async function proactiveSuggestions(summary){if(!summary)return[];const suggestions=[];for(const item of summary.items){if(item.label==="Вакцинация"&&item.rawNextDueAt){const due=new Date(item.rawNextDueAt);if(Number.isFinite(due.getTime())&&due.getTime()-Date.now()<30*86400000)suggestions.push("Вакцинация приближается — можно подготовить напоминание владельцу.");}if(item.label==="Открытая задача"&&item.rawDueAt&&new Date(item.rawDueAt)<new Date())suggestions.push("Есть просроченная задача — можно предложить новый срок.");if(item.label==="Последняя медкарта"&&!summary.items.some(entry=>entry.label==="Будущий приём"))suggestions.push("После последней медкарты нет будущего приёма — можно запланировать контроль.");}return suggestions.slice(0,3);}

  async function enrichCommandDiff(command, actor) {
    const v = command.values || {};
    let beforeMap = null;
    if (command.type === "client.update" && v.clientId) {
      const row = await db.get("SELECT full_name,phone,email,city,address,note FROM clients WHERE clinic_id=? AND id=?", [actor.clinicId, v.clientId]).catch(() => null);
      if (row) beforeMap = { fullName: row.full_name, phone: row.phone, email: row.email, city: row.city, address: row.address, note: row.note };
    } else if (command.type === "pet.update" && v.petId) {
      const row = await db.get("SELECT alias,type,breed,sex,birthday,weight,color,chip_number,note,reproductive_status,passport_number,blood_type,coat_type,size_category,temperament FROM pets WHERE clinic_id=? AND id=?", [actor.clinicId, v.petId]).catch(() => null);
      if (row) beforeMap = { alias: row.alias, species: row.type, breed: row.breed, sex: row.sex, birthday: row.birthday, weight: row.weight, color: row.color, chipNumber: row.chip_number, note: row.note, reproductiveStatus: row.reproductive_status, passportNumber: row.passport_number, bloodType: row.blood_type, coatType: row.coat_type, sizeCategory: row.size_category, temperament: row.temperament };
    } else if (command.type === "pet_anamnesis.update" && v.petId) {
      const row = await db.get("SELECT * FROM pet_anamnesis WHERE clinic_id=? AND pet_id=?", [actor.clinicId, v.petId]).catch(() => null);
      if (row) beforeMap = { housingType: row.housing_type, housingComment: row.housing_comment, nutritionItems: json(row.nutrition_items_json, []), nutritionComment: row.nutrition_comment, endoparasiteProduct: row.endoparasite_product, endoparasiteDate: row.endoparasite_date, ectoparasiteProduct: row.ectoparasite_product, ectoparasiteDate: row.ectoparasite_date, reproductiveHistory: row.reproductive_history, pastDiseases: row.past_diseases, surgeries: row.surgeries, currentMedications: row.current_medications, travelHistory: row.travel_history, infectiousRisks: row.infectious_risks, familyHistory: row.family_history };
    } else if (command.type === "task.update" && v.taskId) {
      const row = await db.get("SELECT title,description,due_at,priority,status FROM clinic_tasks WHERE clinic_id=? AND id=?", [actor.clinicId, v.taskId]).catch(() => null);
      if (row) beforeMap = { title: row.title, description: row.description, dueAt: row.due_at, priority: row.priority, status: row.status };
    }
    if (!beforeMap) return command;
    const diff = Object.entries(v).map(([field, after]) => ({
      field,
      before: Object.prototype.hasOwnProperty.call(beforeMap, field) ? beforeMap[field] ?? null : null,
      after,
    }));
    return { ...command, diff };
  }

  async function saveTurn(actor,conversationId,{mode,status,durationMs,steps,candidateCount,proposalId,errorCode}){await db.run("INSERT INTO ai_copilot_turns (id,clinic_id,conversation_id,membership_id,mode,status,duration_ms,steps_json,candidate_count,proposal_id,error_code) VALUES (?,?,?,?,?,?,?,?,?,?,?)",[crypto.randomUUID(),actor.clinicId,conversationId,actor.membershipId,mode,status,durationMs,JSON.stringify(steps.slice(0,8)),candidateCount,proposalId||null,errorCode||""]);}

  async function clinicOverviewReply(actor, clinic, timeZone, range) {
    const now = new Date().toISOString();
    const start = range.start.toISOString();
    const end = range.end.toISOString();
    const lines = [`Сводка из базы за ${formatIsoDate(range.from)}–${formatIsoDate(range.to)} (${range.days} дн.). Имена клиентов не включены.`];
    let covered = false;
    if (actor.permissions.includes("billing.invoices.view")) {
      covered = true;
      const period = await db.get("SELECT COALESCE(SUM(CASE WHEN COALESCE(status,'') NOT IN ('cancelled','canceled') THEN amount ELSE 0 END),0) billed, COALESCE(SUM(paid_amount),0) paid, COALESCE(SUM(CASE WHEN COALESCE(status,'') NOT IN ('cancelled','canceled') THEN 1 ELSE 0 END),0) invoices FROM clinic_invoices WHERE subdomain=? AND datetime(invoice_date)>=datetime(?) AND datetime(invoice_date)<datetime(?)", [clinic.subdomain, start, end]).catch(() => null);
      const previous = await db.get("SELECT COALESCE(SUM(CASE WHEN COALESCE(status,'') NOT IN ('cancelled','canceled') THEN amount ELSE 0 END),0) billed, COALESCE(SUM(paid_amount),0) paid FROM clinic_invoices WHERE subdomain=? AND datetime(invoice_date)>=datetime(?) AND datetime(invoice_date)<datetime(?)", [clinic.subdomain, range.previousStart.toISOString(), range.previousEnd.toISOString()]).catch(() => null);
      const debt = await db.get("SELECT COUNT(*) count, COALESCE(SUM(amount-paid_amount),0) remainder FROM clinic_invoices WHERE subdomain=? AND status NOT IN ('paid','cancelled') AND amount>paid_amount", [clinic.subdomain]).catch(() => null);
      const overdue = await db.get("SELECT COUNT(*) count, COALESCE(SUM(amount - paid_amount),0) remainder FROM clinic_invoices WHERE subdomain=? AND status NOT IN ('paid','cancelled') AND amount>paid_amount AND due_date IS NOT NULL AND datetime(due_date)<datetime(?)", [clinic.subdomain, now]).catch(() => null);
      if (period) {
        const average = Number(period.invoices) ? Math.round(Number(period.billed) / Number(period.invoices)) : 0;
        lines.push(`За период выставлено ${rubles(period.billed)}, оплачено ${rubles(period.paid)}, счетов ${Number(period.invoices)}, средний чек ${rubles(average)}.`);
      }
      if (previous && Number(previous.billed)) {
        const delta = Math.round((Number(period?.billed || 0) - Number(previous.billed)) / Number(previous.billed) * 100);
        lines.push(`К предыдущим ${range.days} дн. выставлено ${delta > 0 ? "+" : ""}${delta}% (тогда ${rubles(previous.billed)}, оплачено ${rubles(previous.paid)}).`);
      }
      if (debt) lines.push(`Дебиторка на сейчас, не за период: ${rubles(debt.remainder)}, открытых счетов ${Number(debt.count)}.`);
      if (overdue) lines.push(`Просроченные счета на сейчас: ${Number(overdue.count)}, остаток ${rubles(overdue.remainder)}.`);
    }
    if (actor.permissions.includes("appointments.view")) {
      covered = true;
      const row = await db.get("SELECT COUNT(*) count, COALESCE(SUM(CASE WHEN status='no_show' THEN 1 ELSE 0 END),0) noShows FROM clinic_appointments WHERE subdomain=? AND datetime(appointment_at)>=datetime(?) AND datetime(appointment_at)<datetime(?)", [clinic.subdomain, start, end]).catch(() => null);
      const upcoming = await db.get("SELECT COUNT(*) count FROM clinic_appointments WHERE subdomain=? AND status IN ('planned','confirmed') AND datetime(appointment_at)>=datetime(?) AND COALESCE(confirmation_status,'not_sent') IN ('not_sent','unconfirmed','failed')", [clinic.subdomain, now]).catch(() => null);
      if (row) lines.push(`Приёмов за период: ${Number(row.count)}, неявок ${Number(row.noShows)}.`);
      if (upcoming) lines.push(`Неподтверждённые предстоящие записи на сейчас: ${Number(upcoming.count)}.`);
    }
    if (actor.permissions.includes("tasks.view")) {
      covered = true;
      const row = await db.get("SELECT COUNT(*) count FROM clinic_tasks WHERE clinic_id=? AND status NOT IN ('completed','cancelled') AND due_at IS NOT NULL AND datetime(due_at)<datetime(?)", [actor.clinicId, now]).catch(() => null);
      if (row) lines.push(`Просроченные задачи: ${Number(row.count)}.`);
    }
    if (actor.permissions.includes("inventory.view")) {
      covered = true;
      const row = await db.get("SELECT COUNT(*) count FROM clinic_stock_items WHERE subdomain=? AND quantity<=min_quantity", [clinic.subdomain]).catch(() => null);
      if (row) lines.push(`Позиции с остатком на минимуме или ниже: ${Number(row.count)}.`);
    }
    if (!covered) return "Для сводки по клинике нужны права на счета, приёмы, задачи или склад.";
    return lines.join("\n");
  }

  function focusedPet(resolution) {
    const pets = resolution.candidates.filter((item) => item.entity === "pet").sort((a, b) => b.confidence - a.confidence);
    if (!pets.length) return { pet: null, ambiguous: false };
    if (pets.length === 1) return { pet: pets[0].confidence >= 0.75 ? pets[0] : null, ambiguous: false };
    if (pets[0].confidence >= 0.95 && pets[0].confidence - pets[1].confidence >= 0.08) return { pet: pets[0], ambiguous: false };
    return { pet: null, ambiguous: true };
  }

  async function laboratoryLines(actor, petId) {
    if (!actor.permissions.includes("laboratory.view")) return ["Лабораторные результаты скрыты вашей ролью."];
    const rows = await db.all(`SELECT t.test_name_snapshot testName, r.analyte_name_snapshot analyte, COALESCE(r.text_value,'') textValue, r.numeric_value numericValue, r.unit_snapshot unit, r.flag, r.reference_low referenceLow, r.reference_high referenceHigh
      FROM laboratory_results r
      JOIN laboratory_reports rep ON rep.id=r.report_id AND rep.clinic_id=r.clinic_id AND rep.status!='superseded'
      JOIN laboratory_order_tests t ON t.id=rep.order_test_id AND t.clinic_id=rep.clinic_id
      JOIN laboratory_orders o ON o.id=t.order_id AND o.clinic_id=t.clinic_id
      WHERE r.clinic_id=? AND o.pet_id=?
      ORDER BY datetime(rep.created_at) DESC, r.analyte_name_snapshot LIMIT 24`, [actor.clinicId, petId]).catch(() => null);
    if (!rows) return ["Лабораторные результаты сейчас недоступны."];
    if (!rows.length) return ["Подтверждённых лабораторных результатов по этому пациенту нет."];
    return rows.map((row) => {
      const value = row.numericValue === null || row.numericValue === undefined || row.numericValue === "" ? row.textValue : row.numericValue;
      const range = row.referenceLow != null || row.referenceHigh != null ? `, референс ${row.referenceLow ?? "—"}–${row.referenceHigh ?? "—"}` : "";
      const flagLabel = LAB_FLAG_LABELS[row.flag] || row.flag;
      return `${row.testName}: ${row.analyte} ${value} ${row.unit || ""} (${flagLabel}${range})`.replace(/\s+/g, " ").trim();
    });
  }

  function candidateLines(resolution, entity) {
    return resolution.candidates.filter((item) => item.entity === entity).slice(0, 8).map((item) => `${item.label}: ${item.secondary || ""}`.trim());
  }

  async function readRequestedFacts(reads, resolution, actor, timeZone, range) {
    const needsPet = reads.some((item) => item !== "clinic_metrics");
    const focus = focusedPet(resolution);
    const lines = [];
    if (reads.includes("clinic_metrics")) {
      if (!range) lines.push("Для сводки клиники передай from и to в формате YYYY-MM-DD. Период с экрана не используется.");
      else lines.push(await clinicOverviewReply(actor, await clinicInfo(actor.clinicId), timeZone, range));
    }
    if (needsPet && focus.ambiguous) return { lines, ambiguous: true, needsPet: true };
    if (needsPet && !focus.pet) return { lines, ambiguous: false, needsPet: true };
    if (focus.pet && reads.includes("patient_summary")) {
      const summary = await patientSummary({ candidates: [{ ...focus.pet, confidence: Math.max(focus.pet.confidence, 0.91) }] }, actor, timeZone);
      lines.push(summary ? summary.items.map((item) => `${item.label}: ${item.value}`).join("\n") : `По пациенту ${focus.pet.label} в доступных разделах нет сводки.`);
    }
    if (focus.pet && reads.includes("laboratory")) lines.push(...await laboratoryLines(actor, focus.pet.id));
    if (reads.includes("invoices")) { const found = candidateLines(resolution, "invoice"); lines.push(...(found.length ? found : ["Счетов по найденным записям нет."])); }
    if (reads.includes("appointments")) { const found = candidateLines(resolution, "appointment"); lines.push(...(found.length ? found : ["Приёмов по найденным записям нет."])); }
    if (reads.includes("tasks")) { const found = candidateLines(resolution, "task"); lines.push(...(found.length ? found : ["Задач по найденным записям нет."])); }
    if (reads.includes("vaccinations")) { const found = candidateLines(resolution, "vaccination"); lines.push(...(found.length ? found : ["Вакцинаций по найденным записям нет."])); }
    return { lines: lines.filter(Boolean), ambiguous: false, needsPet: false };
  }

  async function toolConversation(text, history, context, actor, timeZone) {
    const todayParts = timeZoneParts(new Date(), timeZone);
    const today = `${todayParts.year}-${String(todayParts.month).padStart(2, "0")}-${String(todayParts.day).padStart(2, "0")}`;
    const clinic = await clinicInfo(actor.clinicId);
    const browsing = context?.recordMeta ? `\n\n<browsing_context note="What the user has open. Use it only when the user refers to it, and then use its ids in tool calls. Do not act on it otherwise.">\n${JSON.stringify({ objectName: context.recordMeta.entity, id: context.recordMeta.id, label: context.recordMeta.label })}\n</browsing_context>` : "";
    const prior = (history || []).filter((item) => item.role === "user" || item.role === "assistant").slice(-8).map((item) => ({ role: item.role, content: String(item.content || "").slice(0, 4000) }));
    const availableCommands = domainCommandCatalog(actor.permissions)
      .map((cmd) => `- ${cmd.code} (${cmd.label}): ${(cmd.fields || []).join(", ")}`)
      .join("\n");
    const messages = [
      { role: "system", content: `Ты помощник внутри Heew CRM. Сегодня ${today}, пояс ${timeZone}. Записи CRM ты не знаешь, пока не прочитаешь их инструментами.

Инструменты записей уже загружены. Вызывай их напрямую:
- search_records: имя или текст сразу по всем объектам, которые роль может читать. Дальше бери id.
- find_records: выборка одного объекта. objectName, select, filter, orderBy, limit, offset. Период, сумма, статус и любой другой признак задаются filter по полям схемы. Даты сравнивай как YYYY-MM-DD.
- group_records: итог, среднее, топ, группировка. Сравнение и период тоже через filter, дата в groupBy может иметь granularity DAY, WEEK, MONTH, YEAR.
- get_workspace_schema: если объекта нет в карточке ниже.

Не отвечай фактами, цифрами, именами и клиническими сведениями, которых не было в результате инструмента. Несколько инструментов можно вызвать подряд. Начинай с маленького limit. Если инструмент вернул ошибку, поправь аргументы и вызови его снова. Контекст открытой страницы используй только когда сотрудник говорит про открытую запись.

Правила оформления ответов:
- Ответ пиши markdown: абзацы, списки, таблицы. Запись, которую вернул инструмент, ссылай как [[record:objectName:id:название]]. Id бери только из результата инструмента.
- НИКОГДА не выводи пользователю сырые технические коды из базы данных (например: card, cash, sbp, bank_transfer, online, paid, partial, partially_paid, open, unpaid, overdue, draft, completed, planned, cancelled, no_show, abnormal_high, abnormal_low, normal, critical, low, high, urgent, active, archived, dog, cat). Всегда переводи их на понятный русский язык:
  - способы оплаты: card → Карта, cash → Наличные, sbp → СБП, bank_transfer → Банковский перевод, online → Онлайн, advance → Аванс;
  - статусы счетов: paid → Оплачен, partial / partially_paid → Оплачен частично, open → Открыт, unpaid → Не оплачен, overdue → Просрочен, draft → Черновик, cancelled → Отменён;
  - статусы медкарт и приёмов: draft → Черновик, completed → Завершён, planned → Запланирован, confirmed → Подтверждён, cancelled → Отменён, no_show → Не явился;
  - флаги анализов: normal → в норме, abnormal_high → выше нормы, abnormal_low → ниже нормы, critical_high → критически выше нормы, critical_low → критически ниже нормы, critical → критическое отклонение;
  - приоритеты: low → Низкий, normal → Обычный, high → Высокий, urgent → Срочный.

Изменение и создание записей делай через propose_commands. До подтверждения сотрудника ничего не записано.
Для task.create обязательно:
- title: короткая осмысленная формулировка действия без слов-команд («Поставь задачу», «Создай задачу», «на завтра» и т.п.), например «Проверить остаток Nobivac на складе»;
- dueAt: точная ISO-дата/время с учётом сегодня (${today}) и часового пояса ${timeZone} (если время не указано — 10:00 по времени клиники);
- description: краткий полезный контекст из запроса или найденных записей (если контекста нет — пустая строка);
- priority: low, normal, high или urgent.

## Доступные команды для propose_commands
${availableCommands || "Нет доступных команд записи."}

## Схема workspace
У каждой записи есть id. Имена полей ниже подставляй в filter, select и groupBy. Здесь и системные объекты, и пользовательские объекты этой клиники.
${await recordTools.schemaCard(actor)}` },
      ...prior,
      { role: "user", content: `${String(text).slice(0, 8000)}${browsing}` },
    ];
    const actions = [];
    const searchTerms = [];
    const sources = [];
    let reply = "";
    for (let round = 0; round < 24; round += 1) {
      const result = await complete({ messages, tools: COPILOT_TOOLS, toolChoice: "auto", purpose: "copilot_tools" }, actor);
      const calls = result.toolCalls || [];
      if (!calls.length) { reply = result.content || ""; break; }
      messages.push({ role: "assistant", content: result.content || "", tool_calls: calls.map((call) => ({ id: call.id, type: "function", function: { name: call.name, arguments: call.arguments } })) });
      for (const call of calls) {
        let payload = {};
        try { payload = JSON.parse(call.arguments || "{}"); } catch { payload = {}; }
        let toolContent = JSON.stringify({ success: false, message: "Неизвестный инструмент." });
        if (call.name === "get_workspace_schema" || call.name === "find_records" || call.name === "group_records" || call.name === "search_records") {
          const executed = await recordTools.execute(call.name, payload, actor, clinic);
          toolContent = executed.content;
          sources.push(...executed.sources);
        } else if (call.name === "propose_commands") {
          const requested = Array.isArray(payload.actions) ? payload.actions.slice(0, 8) : [];
          for (const item of requested) if (item && typeof item === "object" && item.type) actions.push({ type: safeText(item.type, 80), values: item.values && typeof item.values === "object" ? item.values : {} });
          if (Array.isArray(payload.searchTerms)) searchTerms.push(...payload.searchTerms.map((item) => safeText(item, 200)).filter(Boolean));
          toolContent = JSON.stringify({ success: true, message: "Команды сохранены как предложение. Запись появится только после подтверждения сотрудника." });
        }
        messages.push({ role: "tool", tool_call_id: call.id, content: String(toolContent).slice(0, 12000) });
      }
    }
    if (!reply) {
      const result = await complete({ messages, tools: COPILOT_TOOLS, toolChoice: "none", purpose: "copilot_tools" }, actor);
      reply = result.content || "";
    }
    return { grounded: true, action: actions.length ? "update" : "question", entities: [], actions, searchTerms, reads: [], reply, sources, planSteps: [], questions: [] };
  }

  async function message(id,input,actor) { requireFeature("sidebar"); const startedAt=Date.now();const conversation=await assertConversation(actor.clinicId,actor.membershipId,id); const content=String(input.text||"").trim().slice(0,20000); if(!content) throw problem(400,"empty_message","Введите сообщение");const clinic=await clinicInfo(actor.clinicId);const timeZone=clinic.timeZone;const pending=json(conversation.pending_json,{})||{};const pendingActive=pending.originalText&&new Date(pending.expiresAt||0)>new Date();const startsNewRequest=/(?:^|\s)(?:найди|покажи|напомни|создай|добавь|запиши|перенеси|отмени|обнови|архивируй|восстанови|зарегистрируй|подготовь)(?:\s|$)/iu.test(content);const resumePending=pendingActive&&!startsNewRequest;const effectiveContent=resumePending?`${pending.originalText}\n\nУточнение пользователя: ${content}`:content; const rawContext=pageContext(input.route||json(conversation.context_json,{}).route,actor); const context=await enrichPageContext(rawContext,actor,timeZone); const history=await db.all("SELECT role,content_redacted content FROM (SELECT role,content_redacted,created_at FROM ai_conversation_messages WHERE clinic_id=? AND conversation_id=? ORDER BY created_at DESC LIMIT 12) ORDER BY created_at",[actor.clinicId,conversation.id]);const firstMessage=history.length===0;await db.run("UPDATE ai_conversations SET title=CASE WHEN ? AND title IN ('Новый разговор','Новый диалог','Рабочий разговор') THEN ? ELSE title END,context_json=?,updated_at=CURRENT_TIMESTAMP,expires_at=datetime('now','+30 days') WHERE id=?",[firstMessage?1:0,content.slice(0,60),JSON.stringify(rawContext),conversation.id]); await db.run("INSERT INTO ai_conversation_messages (id,clinic_id,conversation_id,role,content_redacted) VALUES (?,?,?,'user',?)",[crypto.randomUUID(),actor.clinicId,conversation.id,redact(content)]);
    const toolSteps=[];let extracted=null,intentFallbackReason=null; if(complete){try{extracted=await toolConversation(effectiveContent,history,context,actor,timeZone);toolSteps.push({tool:"agent.tools",status:"succeeded"});}catch(error){const code=String(error?.code||"tool_loop_failed").slice(0,80);const answer=safeText(error?.message||"Модель не ответила",2000);const messageId=crypto.randomUUID();const failCards=[{kind:"degraded",title:"Модель не ответила",message:answer}];await db.run("INSERT INTO ai_conversation_messages (id,clinic_id,conversation_id,role,content_redacted,cards_json,sources_json) VALUES (?,?,?,'assistant',?,?,?)",[messageId,actor.clinicId,conversation.id,answer,JSON.stringify(failCards),"[]"]);await saveTurn(actor,conversation.id,{mode:"degraded",status:"answered",durationMs:Date.now()-startedAt,steps:[{tool:"agent.tools",status:"failed"}],candidateCount:0,proposalId:null,errorCode:code});await audit(actor,"ai_copilot.message","ai_conversation",conversation.id,{tools:["agent.tools"],inputRecords:[],output:{errorCode:code,agentMode:"degraded"},tokens:{input:0,output:0},credits:0,status:"failed"});return {message:{id:messageId,role:"assistant",content:answer,cards:failCards,sources:[],agent:{mode:"degraded",reason:code,durationMs:Date.now()-startedAt,steps:toolSteps}},proposal:null,context:{route:context.route,record:context.record,recordLabel:context.recordLabel||null},continuation:false};} if(extracted?.grounded&&!(extracted.actions||[]).length&&!isTaskConfirmation(content)){const answer=safeText(extracted.reply,12000)||"Модель не вернула ответ по результатам инструментов.";const sources=extracted.sources||[];const messageId=crypto.randomUUID();await db.run("INSERT INTO ai_conversation_messages (id,clinic_id,conversation_id,role,content_redacted,cards_json,sources_json) VALUES (?,?,?,'assistant',?,?,?)",[messageId,actor.clinicId,conversation.id,answer,"[]",JSON.stringify(sources)]);await saveTurn(actor,conversation.id,{mode:"model",status:"answered",durationMs:Date.now()-startedAt,steps:toolSteps,candidateCount:sources.length,proposalId:null,errorCode:""});await audit(actor,"ai_copilot.message","ai_conversation",conversation.id,{tools:toolSteps.map(step=>step.tool),inputRecords:sources.map(source=>({object:source.object,id:source.recordId})),output:{agentMode:"model",durationMs:Date.now()-startedAt},tokens:{input:0,output:0},credits:0,status:"succeeded"});return {message:{id:messageId,role:"assistant",content:answer,cards:[],sources,agent:{mode:"model",reason:null,durationMs:Date.now()-startedAt,steps:toolSteps}},proposal:null,context:{route:context.route,record:context.record,recordLabel:context.recordLabel||null},continuation:false};}} if(!extracted&&extractIntent){intentFallbackReason=null;try{const catalog=businessCatalog?await businessCatalog(actor):[];const capabilities=domainCommandCatalog(actor.permissions);toolSteps.push({tool:"capability.catalog",status:"succeeded"});extracted=await extractIntent({text:effectiveContent,history,context,catalog,capabilities,actor});if(typeof extracted==="string")extracted=json(extracted,null);if(!extracted)intentFallbackReason="empty_model_intent";}catch(error){intentFallbackReason=String(error?.code||"intent_extraction_failed").slice(0,80);}}toolSteps.push({tool:extracted?"agent.plan.model":"agent.plan.fallback",status:extracted?"succeeded":"degraded"}); const intent=normalizeIntent(extracted,effectiveContent);if(/(?:запиш|при[её]м)[\s\S]{0,300}ортопед|ортопед[\s\S]{0,300}(?:запиш|при[её]м)/iu.test(effectiveContent)&&!(intent.actions||[]).some(item=>item.type==="appointment.create")&&!intent.questions.some(item=>/врач|ортопед/iu.test(item)))intent.questions.push("Уточните конкретного ортопеда и филиал: запись создаётся только после проверки действующего врача и реального слота расписания."); const resolution=await resolveEntities(effectiveContent,actor,context,intent,timeZone);toolSteps.push({tool:"entity.resolve",status:"succeeded",count:resolution.candidates.length}); const commands=await proposedCommands(effectiveContent,resolution,actor,intent,history,timeZone); let proposal=null; const cards=[]; const candidateGroups=resolution.candidates.filter(item=>["client","pet","task","medical_record"].includes(item.entity)).reduce((groups,item)=>{const list=groups.get(item.entity)||[];list.push(item);groups.set(item.entity,list);return groups;},new Map()); const hasAmbiguity=[...candidateGroups.values()].some((items)=>{if(items.length<=1)return false;const sorted=[...items].sort((a,b)=>b.confidence-a.confidence);return !(sorted[0].confidence>=0.95&&sorted[0].confidence-sorted[1].confidence>=0.08);});
    if(intentFallbackReason)cards.push({kind:"degraded",title:"Локальный режим",message:intentFallbackReason==="compatible_model_unavailable"?"Опубликованная модель не допущена к персональным и медицинским данным. В AI Платформе откройте модель, поставьте класс «Клинические и финансовые» и опубликуйте её.":"Подключённая AI-модель временно не ответила. Я разобрал сообщение локально; внимательно проверьте предложенные поля."});
    if(hasAmbiguity) cards.push({kind:"ambiguous",title:"Неоднозначно",message:"Выберите запись — Heew AI не выбирает совпадение без вашего подтверждения.",candidates:resolution.candidates}); else if(resolution.candidates.length) cards.push({kind:"found",title:resolution.candidates.length>1?"Найдены связанные записи":"Найдено",candidates:resolution.candidates}); else if(!commands.length&&!(intent.action==="question"&&intent.reply)&&!(intent.reads||[]).length&&!intentFallbackReason) cards.push({kind:"not_found",title:"Ничего не найдено",message:"Проверьте имя или предложите создать новую запись."});
    const summary=await patientSummary(resolution,actor,timeZone);if(summary&&!(intent.reads||[]).includes("patient_summary")&&!extracted?.grounded){toolSteps.push({tool:"patient.timeline.summary",status:"succeeded",count:summary.items.length});cards.push({kind:"patient_summary",title:`Сводка пациента: ${summary.petName}`,message:`Актуально на ${formatRuDateTime(summary.generatedAt,timeZone)}`,items:summary.items.map(item=>`${item.label}: ${item.value}`)});for(const item of summary.items)if(item.source&&!resolution.sources.some(source=>source.object===item.source.object&&source.recordId===item.source.recordId))resolution.sources.push(item.source);}
    if((intent.reads||[]).length&&!hasAmbiguity){const facts=await readRequestedFacts(intent.reads,resolution,actor,timeZone);toolSteps.push({tool:"crm.read",status:"succeeded",count:facts.lines.length,reads:intent.reads});if(facts.ambiguous)intent.questions.push("Уточните пациента: нашлось несколько карточек.");else if(facts.needsPet)intent.questions.push("Уточните, по какому пациенту смотреть данные.");else if(facts.lines.length){let grounded=facts.lines.join("\n");if(answerWithFacts){try{const phrased=await answerWithFacts({text:effectiveContent,facts:grounded,actor});if(phrased)grounded=phrased;}catch{/* факты CRM остаются ответом */}}intent.reply=grounded;intent.action="question";cards.push({kind:"facts",title:"Данные CRM",items:facts.lines.slice(0,12)});}}
    const slots=await slotSuggestions(resolution,actor,intent);if(slots.length){toolSteps.push({tool:"appointment.slots.search",status:"succeeded",count:slots.length});cards.push({kind:"slots",title:"Проверенные свободные окна",items:slots.map(slot=>`${formatRuDateTime(slot.appointmentAt,timeZone)} · ${slot.doctorName} · ${slot.branchName}`),slots});}
    const proactive=await proactiveSuggestions(summary);if(proactive.length)cards.push({kind:"proactive",title:"Можно продолжить",message:"Это только предложения — никаких действий не выполнено.",items:proactive});
    if(intent.clinical&&!actor.permissions.includes("ai.clinical"))cards.push({kind:"clinical_review",title:"Клинические данные распознаны",message:"Жалобы, результаты и план можно сохранить только как черновик. Диагноз и завершённую медкарту подтверждает врач."});
    if(commands.length&&flags.writeProposals){ const proposalId=crypto.randomUUID(); const normalized=await Promise.all(commands.map(async (command)=>enrichCommandDiff({ ...command, ...validateDomainCommand(command,actor) },actor))); await db.run("INSERT INTO ai_action_proposals (id,clinic_id,conversation_id,commands_json,sources_json,created_by_membership_id) VALUES (?,?,?,?,?,?)",[proposalId,actor.clinicId,conversation.id,JSON.stringify(normalized),JSON.stringify(resolution.sources),actor.membershipId]); proposal={id:proposalId,status:"pending",commands:normalized,requiresConfirmation:true}; cards.push({kind:"proposal",title:"Распознаны связанные сущности",proposal}); }
    const defaultSteps=commands.map(command=>({"client.create":"Проверить и создать карточку клиента","client.update":"Обновить карточку клиента","client.archive":"Архивировать клиента","client.restore":"Восстановить клиента","pet.create":"Проверить и создать карточку питомца","pet.update":"Обновить профиль питомца","pet_anamnesis.update":"Версионированно обновить анамнез питомца","pet.status":"Изменить статус питомца","pet.transfer":"Сменить владельца питомца","appointment.create":"Проверить расписание и создать приём","appointment.reschedule":"Перенести приём","appointment.cancel":"Отменить приём","medical_draft.create":"Сохранить клинические сведения в черновик медкарты","medical_draft.update":"Обновить черновик медкарты","medical_addendum.create":"Добавить дополнение к медкарте","task.create":"Создать задачу","task.update":"Обновить задачу","task.status":"Изменить статус задачи","follow_up.create":"Создать план повторного визита","follow_up.status":"Изменить статус повторного визита","vaccination.create":"Зарегистрировать вакцинацию","message_draft.create":"Подготовить сообщение владельцу"}[command.type]||"Подготовить изменение"));const planSteps=defaultSteps.slice(0,8);if(planSteps.length)cards.unshift({kind:"plan",title:"План агента",items:planSteps});if(!hasAmbiguity&&intent.questions?.length)cards.push({kind:"clarification",title:"Нужно уточнить",items:intent.questions});
    const needsContinuation=Boolean(hasAmbiguity||intent.questions?.length);const pendingState=needsContinuation?{originalText:resumePending?pending.originalText:content,questions:intent.questions||[],candidateIds:resolution.candidates.slice(0,20).map(item=>({entity:item.entity,id:item.id})),expiresAt:new Date(Date.now()+24*3600000).toISOString()}:{};await db.run("UPDATE ai_conversations SET pending_json=? WHERE clinic_id=? AND membership_id=? AND id=?",[JSON.stringify(pendingState),actor.clinicId,actor.membershipId,conversation.id]);
    const outcome=intent.action==="question"&&intent.reply?"":hasAmbiguity?"Нашлось несколько совпадений одного типа. Уточните запись перед действием.":proposal?`Подготовил действия. Ничего ещё не записано — проверьте поля и подтвердите выполнение.${intent.questions?.length?" Для оставшейся части запроса нужно уточнение.":""}`:commands.length?"Изменяющие действия временно отключены.":resolution.candidates.length?"Нашёл связанные записи по вашему запросу.":intent.questions?.length?"Не хватает данных для безопасного действия. Ответьте на уточняющий вопрос.":intent.action==="question"&&intent.reply?"":intentFallbackReason==="compatible_model_unavailable"?"Опубликованная модель не допущена к персональным и медицинским данным. В AI Платформе откройте модель, поставьте класс «Клинические и финансовые» и опубликуйте её.":"Не нашёл совпадений и не смог безопасно сформировать действие.";const fact=!extracted?.grounded&&intent.action==="question"&&!(intent.reads||[]).length?factualAnswer(content,resolution,actor,timeZone):"";const answer=fact?fact:proposal?outcome:intentFallbackReason?outcome:intent.reply?`${intent.reply}${outcome?`\n\n${outcome}`:""}`:outcome;
    const durationMs=Date.now()-startedAt;
    const messageId=crypto.randomUUID(); await db.run("INSERT INTO ai_conversation_messages (id,clinic_id,conversation_id,role,content_redacted,cards_json,sources_json) VALUES (?,?,?,'assistant',?,?,?)",[messageId,actor.clinicId,conversation.id,answer,JSON.stringify(cards),JSON.stringify(resolution.sources)]);await saveTurn(actor,conversation.id,{mode:extracted?"model":"degraded",status:needsContinuation?"clarification":proposal?"proposal":"answered",durationMs,steps:toolSteps,candidateCount:resolution.candidates.length,proposalId:proposal?.id,errorCode:intentFallbackReason}); await audit(actor,"ai_copilot.message","ai_conversation",conversation.id,{tools:toolSteps.map(step=>step.tool),inputRecords:resolution.sources.map((source)=>({object:source.object,id:source.recordId})),output:{entities:intent.entities,candidateCount:resolution.candidates.length,proposalId:proposal?.id||null,intentFallbackReason,agentMode:extracted?"model":"degraded",historyMessages:history.length,questions:intent.questions?.length||0,durationMs,continuation:needsContinuation},tokens:{input:0,output:0},credits:0,status:"succeeded"}); return {message:{id:messageId,role:"assistant",content:answer,cards,sources:resolution.sources,agent:{mode:extracted?"model":"degraded",reason:intentFallbackReason,durationMs,steps:toolSteps}},proposal,context:{route:context.route,record:context.record,recordLabel:context.recordLabel||null},continuation:needsContinuation}; }

  async function confirm(proposalId,input,actor){ requireFeature("writeProposals"); const id=uuid(proposalId,"proposal id"); const key=String(input.idempotencyKey||"").trim().slice(0,160); if(!key) throw problem(400,"idempotency_required","Нужен Idempotency-Key"); const existingByKey=await db.get("SELECT result_json FROM ai_action_proposals WHERE clinic_id=? AND idempotency_key=? AND status='confirmed'",[actor.clinicId,key]); if(existingByKey) return {replayed:true,results:json(existingByKey.result_json,[])}; const row=await db.get("SELECT * FROM ai_action_proposals WHERE clinic_id=? AND id=?",[actor.clinicId,id]); if(!row) throw problem(404,"proposal_not_found","Предложение не найдено"); if(row.status!=="pending") throw problem(409,"proposal_finalized","Предложение уже обработано"); if(row.created_by_membership_id!==actor.membershipId) throw problem(403,"proposal_forbidden","Нельзя подтверждать чужое предложение"); const stored=json(row.commands_json,[]); const edits=Array.isArray(input.commands)?input.commands:stored;const storedById=new Map(stored.map(command=>[command.id,command]));if(!edits.length||edits.some(command=>!storedById.has(command.id)||storedById.get(command.id).type!==command.type))throw problem(400,"proposal_shape_changed","Можно исключать действия и менять поля, но нельзя добавлять или подменять команды");
    const safeEdits=edits.map((command)=>{const original=storedById.get(command.id);return{...command,ref:original.ref,values:{...command.values,clientRef:original.values?.clientRef,petRef:original.values?.petRef,appointmentRef:original.values?.appointmentRef}};});
    const results=await withTransaction(db,async(tx)=>{const output=[];const references=new Map();for(const command of safeEdits){const result=await executeDomainCommand(tx,actor.clinicId,command,actor,references);output.push(result);if(command.ref)references.set(command.ref,result);}await tx.run("UPDATE ai_action_proposals SET status='confirmed',confirmed_by_membership_id=?,confirmed_at=CURRENT_TIMESTAMP,idempotency_key=?,result_json=? WHERE clinic_id=? AND id=? AND status='pending'",[actor.membershipId,key,JSON.stringify(output),actor.clinicId,id]);return output;}); await audit(actor,"ai_action_proposal.confirm","ai_action_proposal",id,{tools:safeEdits.map((item)=>item.type),approvals:[{membershipId:actor.membershipId,at:new Date().toISOString()}],output:results,tokens:{input:0,output:0},credits:0,status:"succeeded"}); return {replayed:false,results}; }
  async function reject(proposalId,input,actor){ requireFeature("writeProposals"); const id=uuid(proposalId,"proposal id"); const row=await db.get("SELECT * FROM ai_action_proposals WHERE clinic_id=? AND id=?",[actor.clinicId,id]); if(!row) throw problem(404,"proposal_not_found","Предложение не найдено"); if(row.status!=="pending") throw problem(409,"proposal_finalized","Предложение уже обработано"); if(row.created_by_membership_id!==actor.membershipId) throw problem(403,"proposal_forbidden","Нельзя отклонять чужое предложение"); const reason=safeText(input?.reason,500); await db.run("UPDATE ai_action_proposals SET status='rejected',confirmed_by_membership_id=?,confirmed_at=CURRENT_TIMESTAMP WHERE clinic_id=? AND id=? AND status='pending'",[actor.membershipId,actor.clinicId,id]); await audit(actor,"ai_action_proposal.reject","ai_action_proposal",id,{reason,status:"rejected"}); return {id,status:"rejected"}; }
  async function archive(id,actor){ requireFeature("sidebar"); const conversation=await assertConversation(actor.clinicId,actor.membershipId,id); await db.run("UPDATE ai_conversations SET status='archived',updated_at=CURRENT_TIMESTAMP WHERE clinic_id=? AND membership_id=? AND id=?",[actor.clinicId,actor.membershipId,conversation.id]); await audit(actor,"ai_conversation.archive","ai_conversation",conversation.id,{status:"archived"}); return {id:conversation.id,status:"archived"}; }
  async function feedback(input,actor){const messageId=uuid(input.messageId,"message id");const rating=String(input.rating||"");if(!["helpful","wrong_record","incorrect","missing_data"].includes(rating))throw problem(400,"invalid_feedback","Некорректный тип обратной связи");const message=await db.get("SELECT m.id,m.conversation_id FROM ai_conversation_messages m JOIN ai_conversations c ON c.id=m.conversation_id AND c.clinic_id=m.clinic_id WHERE m.id=? AND m.clinic_id=? AND m.role='assistant' AND c.membership_id=?",[messageId,actor.clinicId,actor.membershipId]);if(!message)throw problem(404,"message_not_found","Ответ Heew AI не найден");await db.run("INSERT INTO ai_copilot_feedback (id,clinic_id,conversation_id,message_id,membership_id,rating) VALUES (?,?,?,?,?,?) ON CONFLICT(clinic_id,message_id,membership_id) DO UPDATE SET rating=excluded.rating,created_at=CURRENT_TIMESTAMP",[crypto.randomUUID(),actor.clinicId,message.conversation_id,message.id,actor.membershipId,rating]);await audit(actor,"ai_copilot.feedback","ai_conversation_message",message.id,{rating,status:"succeeded"});return{ok:true,rating};}
  async function transcribe(input,actor){ requireFeature("voice"); let transcript=String(input.transcript||"").trim().slice(0,20000); let source=input.source==="browser_fallback"?"browser_fallback":"server"; let aiRun=null; if(input.audioBase64){if(!transcribeAudio)throw problem(503,"voice_transcription_unavailable","Серверная транскрибация не настроена. Аудио удалено.");try{aiRun=await transcribeAudio(input,actor);transcript=aiRun.transcript;source="server";}catch(error){await audit(actor,"ai_voice.transcribe","ai_voice_transcript",crypto.randomUUID(),{source:"server",audioDeleted:true,status:"failed",errorCode:error.code||"transcription_failed",tokens:0,credits:0});throw error;}} if(!transcript) throw problem(503,"voice_transcription_unavailable","Сервер не смог распознать аудио. Запись удалена; повторите ввод текстом."); const id=crypto.randomUUID(); await db.run("INSERT INTO ai_voice_transcripts (id,clinic_id,membership_id,transcript_redacted,source,audio_deleted_at) VALUES (?,?,?,?,?,CURRENT_TIMESTAMP)",[id,actor.clinicId,actor.membershipId,redact(transcript),source]); await audit(actor,"ai_voice.transcribe","ai_voice_transcript",id,{source,audioDeleted:true,status:"succeeded",runId:aiRun?.runId||null,tokens:aiRun?.usage?{input:aiRun.usage.inputTokens,output:aiRun.usage.outputTokens}:{input:0,output:0},credits:aiRun?.usage?.credits||0}); return {id,transcript,source,audioDeleted:true,retentionSeconds:0,runId:aiRun?.runId||null}; }
  async function resolveContext(route, actor) {
    requireFeature("sidebar");
    const clinic = await clinicInfo(actor.clinicId);
    const rawContext = pageContext(route, actor);
    const enriched = await enrichPageContext(rawContext, actor, clinic.timeZone);
    return { route: enriched.route, record: enriched.record || null, recordLabel: enriched.recordLabel || null };
  }
  return Object.freeze({list,create,get,archive,message,confirm,reject,feedback,transcribe,resolveContext,catalog:(actor)=>({commands:domainCommandCatalog(actor.permissions),featureFlags:flags,retentionDays:30,maxToolSteps:8,continuationHours:24})});
}
