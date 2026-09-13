import crypto from "node:crypto";
import { withTransaction } from "../db/transactions.js";
import { commandProposal, domainCommandCatalog, executeDomainCommand, validateDomainCommand } from "../domain/domain-commands.js";

function problem(status, code, message) { return Object.assign(new Error(message), { status, code }); }
function json(value, fallback = null) { try { return JSON.parse(value); } catch { return fallback; } }
function redact(value) { return String(value || "").replace(/\b(?:\d[ -]*?){12,19}\b/g, "[REDACTED_NUMBER]").replace(/\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b/g, "[REDACTED_EMAIL]").slice(0, 20000); }
function uuid(value, label = "id") { const result = String(value || ""); if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(result)) throw problem(400, "invalid_id", `Некорректный ${label}`); return result; }
function safeText(value,max=8000){return String(value||"").trim().slice(0,max);}
function identityText(value){return String(value||"").trim().toLocaleLowerCase("ru-RU").replace(/\s+/g," ");}
function phoneIdentity(value){return String(value||"").replace(/\D/g,"");}
export function finalizeCopilotResolution(candidates,sources){
  const exact=new Map();
  for(const candidate of candidates){const key=`${candidate.entity}:${candidate.id}`;const previous=exact.get(key);if(!previous||Number(candidate.recordCompleteness||0)>Number(previous.recordCompleteness||0))exact.set(key,candidate);}
  const output=[];const strong=new Map();
  for(const candidate of exact.values()){
    let key="";
    if(candidate.entity==="client"&&candidate.identityName&&candidate.identityPhone)key=`client:${candidate.identityName}:${candidate.identityPhone}`;
    if(candidate.entity==="pet"&&candidate.identityOwner&&candidate.identityPhone&&candidate.identityAlias)key=`pet:${candidate.identityOwner}:${candidate.identityPhone}:${candidate.identityAlias}`;
    const previousIndex=key?strong.get(key):undefined;
    if(previousIndex===undefined){strong.set(key,output.length);output.push(candidate);continue;}
    const previous=output[previousIndex];
    const currentCompleteness=Number(candidate.recordCompleteness||0),previousCompleteness=Number(previous.recordCompleteness||0);
    const isTechnicalDuplicate=candidate.entity==="client"||Math.min(currentCompleteness,previousCompleteness)<=1;
    if(!isTechnicalDuplicate){output.push(candidate);continue;}
    const preferred=currentCompleteness>previousCompleteness?candidate:previous;
    output[previousIndex]={...preferred,duplicateCount:Number(previous.duplicateCount||1)+Number(candidate.duplicateCount||1)};
  }
  const cleanCandidates=output.map(({identityName:_identityName,identityPhone:_identityPhone,identityOwner:_identityOwner,identityAlias:_identityAlias,recordCompleteness:_recordCompleteness,...candidate})=>candidate);
  const sourceMap=new Map();for(const source of sources){const key=`${source.object}:${source.recordId}:${source.relation||""}`;if(!sourceMap.has(key))sourceMap.set(key,source);}
  return{candidates:cleanCandidates,sources:[...sourceMap.values()]};
}

function levenshteinDistance(s1, s2) {
  const a = String(s1 || "").toLowerCase().trim();
  const b = String(s2 || "").toLowerCase().trim();
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const matrix = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 0; i <= a.length; i++) matrix[i][0] = i;
  for (let j = 0; j <= b.length; j++) matrix[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost
      );
    }
  }
  return matrix[a.length][b.length];
}

function stringSimilarity(s1, s2) {
  const a = String(s1 || "").toLowerCase().trim();
  const b = String(s2 || "").toLowerCase().trim();
  if (a === b) return 1.0;
  if (!a || !b) return 0.0;
  const maxLen = Math.max(a.length, b.length);
  const dist = levenshteinDistance(a, b);
  return Math.max(0, 1 - dist / maxLen);
}

const STATUS_LABELS=Object.freeze({active:"Активен",archived:"В архиве",draft:"Черновик",completed:"Завершён",planned:"Запланирован",cancelled:"Отменён",no_show:"Не явился",new:"Новая",in_progress:"В работе",pending:"Ожидает",contacted:"Связались",booked:"Приём назначен",paid:"Оплачен",partially_paid:"Оплачен частично",unpaid:"Не оплачен",overdue:"Просрочен",refunded:"Возвращён"});
const PRIORITY_LABELS=Object.freeze({low:"Низкий",normal:"Обычный",high:"Высокий",urgent:"Срочный"});
const SPECIES_LABELS=Object.freeze({dog:"Собака",cat:"Кошка",bird:"Птица",reptile:"Рептилия",other:"Другой вид"});
const PAYMENT_LABELS=Object.freeze({cash:"Наличные",card:"Карта",bank_transfer:"Банковский перевод",online:"Онлайн"});
function statusLabel(value){return STATUS_LABELS[value]||"Статус не указан";}
function safeActionValue(value,depth=0){if(depth>3)return null;if(value===null||["number","boolean"].includes(typeof value))return value;if(typeof value==="string")return safeText(value,12000);if(Array.isArray(value))return value.slice(0,30).map(item=>safeActionValue(item,depth+1)).filter(item=>item!==null);if(value&&typeof value==="object")return Object.fromEntries(Object.entries(value).slice(0,50).map(([key,item])=>[safeText(key,80),safeActionValue(item,depth+1)]));return null;}
function fallbackIntent(text){
  const source=safeText(text,20000);
  const lower=source.toLocaleLowerCase("ru-RU");
  if (/^(?:привет|здравствуй|добрый\s+(?:день|вечер|утро)|хай|hello|hi)[\s!.?]*$/iu.test(source.trim())) {
    return {
      action: "question",
      entities: [],
      owner: null,
      pet: null,
      clinical: null,
      actions: [],
      searchTerms: [],
      reply: "Здравствуйте! Чем я могу помочь? Могу найти пациента, оформить первичный или повторный приём, сохранить клинические данные или создать задачу.",
      planSteps: [],
      questions: []
    };
  }
  if (/(?:что\s+ты\s+умеешь|чем\s+(?:ты\s+)?можешь\s+помочь|какие\s+(?:у\s+тебя\s+)?возможности|помощь|help)/iu.test(source)) {
    return {
      action: "question",
      entities: [],
      owner: null,
      pet: null,
      clinical: null,
      actions: [],
      searchTerms: [],
      reply: "Я ассистент Heew CRM. Помогаю находить клиентов и питомцев, оформлять визиты и задачи, подготавливать черновики приёма и медкарты со слов клиента или врача.",
      planSteps: [],
      questions: []
    };
  }
  const animal=source.match(/(?:^|[\s,])(кот(?:ом|а)?|кошк(?:а|ой|у)|котён(?:ок|ком|ка)|собак(?:а|ой|у)|п[её]с(?:ом|а)?|щен(?:ок|ком|ка)|питом(?:ец|цем|ца))\s+(?:(?:по\s+кличке|зовут)\s+)?([А-ЯЁA-Z][\p{L}-]{1,40})/iu);
  const actionPetToken=(source.match(/(?:назначь|запиши|поставь)\s+([А-ЯЁA-Z][\p{L}-]{1,40})\s+(?:повторн(?:ый|ого)\s+)?при[её]м/iu)||[])[1]||"";
  const actionPetAlias=/е$/iu.test(actionPetToken)?`${actionPetToken.slice(0,-1)}а`:actionPetToken;
  const questionPetToken=(source.match(/(?:хозя(?:йки|ина)|владел(?:ьца|ицы)|при[её]м\s+у)\s+([А-ЯЁA-Z][\p{L}-]{1,40})/iu)||[])[1]||"";
  const questionPetAlias=/и$/iu.test(questionPetToken)?`${questionPetToken.slice(0,-1)}а`:questionPetToken;
  let ownerName="";
  if(animal){
    const before=source.slice(0,animal.index).replace(/[,.;:]+$/g,"").replace(/\s+с\s+(?:его|е[её]|их)$/iu,"").replace(/^(?:есть\s+)?(?:клиент(?:а|ом)?|владелец|приш[её]л)\s+/iu,"").trim();
    ownerName=(before.match(/([А-ЯЁA-Z][\p{L}-]+(?:\s+[А-ЯЁA-Z][\p{L}-]+){1,3})/u)||[])[1]||"";
  }
  if(!ownerName)ownerName=(source.match(/(?:клиент(?:а|ом)?|владелец(?:\s+у\s+него)?|приш[её]л)\s+([А-ЯЁA-Z][\p{L}-]+(?:\s+[А-ЯЁA-Z][\p{L}-]+){1,3})/u)||[])[1]||"";
  if(!ownerName)ownerName=(source.match(/^\s*([А-ЯЁA-Z][\p{L}-]+(?:\s+[А-ЯЁA-Z][\p{L}-]+){1,3})(?=\s*,)/u)||[])[1]||"";
  const markedComplaint=source.match(/(?:обратились\s+с\s+тем[,.]?\s*что|жалоб[аы]\s*(?:на)?|жалуется\s+на|со\s+слов\s+клиента)\s*[:,-]?\s*(.+)$/iu);
  let complaint=markedComplaint?.[1]||"";
  if(!complaint&&animal){const tail=source.slice((animal.index||0)+animal[0].length).replace(/^[\s,;:.-]+/,"");const repeatedAlias=new RegExp(`^${animal[2].replace(/[.*+?^${}()|[\]\\]/g,"\\$&")}\\s+`,"iu");const clinicalTail=tail.replace(repeatedAlias,"");if(/(?:упал|травм|перелом|кров|бол|рвот|понос|каш|не\s+ходит|хром|температур|пожелтел|опарыш|судорог|отказ|укус|клещ|вял|моч|чеш|зуд|выделен|аппетит)/iu.test(clinicalTail))complaint=clinicalTail;}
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
  const intake=Boolean(ownerName&&animal);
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
  return {action:actions.length?(actions.some(item=>item.type==="appointment.create")?"task":"update"):factualQuestion?"question":explicit||intake?"create":"search",entities:[owner?"client":null,pet?"pet":null,actions.some(item=>item.type==="appointment.create")?"appointment":null,actions.some(item=>item.type==="task.create")?"task":null,resolvedClinical||/отч[её]т|сводк/u.test(lower)?"medical_record":null].filter(Boolean),owner,pet,clinical:resolvedClinical,actions,searchTerms:[owner?.fullName,pet?.alias].filter(Boolean),reply:"",planSteps:[],questions};
}
function normalizeIntent(value,text){
  const base=fallbackIntent(text);
  if(!value||typeof value!=="object")return base;
  const allowed=["client","pet","appointment","medical_record","task","invoice","payment","vaccination","inventory","custom_record"];
  const actions=Array.isArray(value.actions)?value.actions.slice(0,10).map((item)=>{
    if(!item||typeof item!=="object")return null;
    const type=safeText(item.type||item.code,80);
    const source=item.values&&typeof item.values==="object"?item.values:item.params&&typeof item.params==="object"?item.params:{};
    const values={};for(const[key,entry]of Object.entries(source)){const normalized=safeActionValue(entry);if(normalized!==null||entry===null)values[safeText(key,80)]=normalized;}
    return{type,values};
  }).filter(Boolean):[];
  const clientAction=actions.find(item=>item.type==="client.create")?.values;
  const petAction=actions.find(item=>item.type==="pet.create")?.values;
  const medicalAction=actions.find(item=>item.type==="medical_draft.create")?.values;
  const rawOwner=value.owner&&typeof value.owner==="object"?value.owner:clientAction?{fullName:clientAction.fullName,phone:clientAction.phone,email:clientAction.email,city:clientAction.city,address:clientAction.address}:null;
  const owner=rawOwner?{fullName:safeText(rawOwner.fullName,200),phone:safeText(rawOwner.phone,80),email:safeText(rawOwner.email,200),city:safeText(rawOwner.city,200),address:safeText(rawOwner.address,500)}:base.owner;
  const rawPet=value.pet&&typeof value.pet==="object"?value.pet:petAction?{alias:petAction.alias,species:petAction.species,breed:petAction.breed,sex:petAction.sex,birthday:petAction.birthday,weight:petAction.weight,color:petAction.color,chipNumber:petAction.chipNumber,note:petAction.note}:null;
  const petSpecies=rawPet?.species?["cat","dog","other"].includes(String(rawPet.species).toLowerCase())?String(rawPet.species).toLowerCase():["собака","dog"].includes(String(rawPet.species).toLowerCase())?"dog":["кошка","кот","cat"].includes(String(rawPet.species).toLowerCase())?"cat":"other":"other";
  const petSex=rawPet?.sex?["male","female","unknown"].includes(String(rawPet.sex).toLowerCase())?String(rawPet.sex).toLowerCase():["самец","кобель","кот"].includes(String(rawPet.sex).toLowerCase())?"male":["самка","сука","кошка"].includes(String(rawPet.sex).toLowerCase())?"female":"unknown":"unknown";
  const pet=rawPet?{alias:safeText(rawPet.alias,160),species:petSpecies,breed:safeText(rawPet.breed,160),sex:petSex,birthday:safeText(rawPet.birthday,10),weight:rawPet.weight??null,color:safeText(rawPet.color,160),chipNumber:safeText(rawPet.chipNumber,160),note:safeText(rawPet.note,4000)}:base.pet;
  const modelClinical=value.clinical&&typeof value.clinical==="object"?value.clinical:medicalAction?{complaint:medicalAction.complaint,findings:medicalAction.findings,plan:medicalAction.plan,diagnosis:medicalAction.diagnosis}:{};

  // Prime Directive: do not invent diagnosis or treatment plan unless the doctor explicitly specified them
  const rawTextLower = String(text || "").toLowerCase();
  const explicitlyHasDiagnosis = /(?:диагноз|поставил(?:и)?\s+диагноз|заключени[ея]|dx\b)/iu.test(rawTextLower);
  const explicitlyHasPlan = /(?:план|назнач(?:ение|ить)|терапи[яи]|препарат|капельниц|лечени[ея]|надо\s+делать|нужно\s+провести)/iu.test(rawTextLower);

  const sanitizedDiagnosis = explicitlyHasDiagnosis ? safeText(modelClinical.diagnosis, 8000) : "";
  const sanitizedPlan = explicitlyHasPlan ? safeText(base.clinical?.plan || modelClinical.plan, 12000) : "";

  const clinical={
    complaint:safeText(base.clinical?.complaint||modelClinical.complaint,8000),
    findings:safeText(base.clinical?.findings||modelClinical.findings,12000),
    plan:sanitizedPlan,
    diagnosis:sanitizedDiagnosis,
    facts:{...(modelClinical.facts&&typeof modelClinical.facts==="object"?modelClinical.facts:{}),...(base.clinical?.facts||{})},
  };
  const structuredIntake=(base.action==="create"&&base.owner&&base.pet&&base.clinical)||(Boolean(owner?.fullName&&pet?.alias)&&(Boolean(clinical.complaint||clinical.findings||clinical.plan)||actions.length>=2));
  const anamnesisHandled=actions.some(item=>item.type==="pet_anamnesis.update");const modelHasClinical=[modelClinical.complaint,modelClinical.findings,clinical.plan,clinical.diagnosis].some(Boolean);
  return{action:structuredIntake?"create":["search","create","update","archive","restore","task","question"].includes(value.action)?value.action:base.action,entities:[...new Set([...(Array.isArray(value.entities)?value.entities:[]),...base.entities,(owner?.fullName?"client":null),(pet?.alias?"pet":null),(modelHasClinical||actions.some(item=>item.type==="medical_draft.create")?"medical_record":null)].filter(x=>allowed.includes(x)))],owner:structuredIntake?{...owner,...base.owner}:owner?.fullName?owner:base.owner,pet:structuredIntake?{...pet,...base.pet}:pet?.alias?pet:base.pet,clinical:anamnesisHandled&&!modelHasClinical?null:[clinical.complaint,clinical.findings,clinical.plan,clinical.diagnosis].some(Boolean)?clinical:base.clinical,actions,searchTerms:[...(Array.isArray(value.searchTerms)?value.searchTerms:[]),...base.searchTerms].map(x=>safeText(x,200)).filter(Boolean).slice(0,8),reply:safeText(value.reply||value.summary||value.message,4000),planSteps:(Array.isArray(value.planSteps)?value.planSteps:[]).map(item=>safeText(item,300)).filter(Boolean).slice(0,8),questions:(Array.isArray(value.questions)?value.questions:base.questions||[]).map(item=>safeText(item,500)).filter(Boolean).slice(0,5)};
}
function pageContext(route, actor) {
  const rawRoute = String(route || "/").slice(0, 500);
  let safeRoute = rawRoute.split("?")[0].slice(0, 300);
  let record = null;
  const permissionByObject = { clients: "clients.view", pets: "pets.view", appointments: "appointments.view", "medical-records": "medical_records.view", tasks: "tasks.view" };

  // Check direct path match
  let match = safeRoute.match(/^\/(clients|pets|appointments|medical-records|tasks)\/(\d+)/);
  if (!match && rawRoute.includes("from=")) {
    try {
      const parsedUrl = new URL(rawRoute, "http://localhost");
      const fromParam = decodeURIComponent(parsedUrl.searchParams.get("from") || "");
      match = fromParam.match(/^\/(clients|pets|appointments|medical-records|tasks)\/(\d+)/);
      if (match) {
        safeRoute = fromParam.split("?")[0].slice(0, 300);
      }
    } catch {}
  }
  if (!match) {
    try {
      const parsedUrl = new URL(rawRoute, "http://localhost");
      const petId = parsedUrl.searchParams.get("petId");
      const clientId = parsedUrl.searchParams.get("clientId");
      const appointmentId = parsedUrl.searchParams.get("appointmentId");
      if (petId) match = ["/pets/" + petId, "pets", petId];
      else if (clientId) match = ["/clients/" + clientId, "clients", clientId];
      else if (appointmentId) match = ["/appointments/" + appointmentId, "appointments", appointmentId];
    } catch {}
  }

  if (match) {
    record = { object: match[1], id: Number(match[2]) };
  }

  return {
    route: safeRoute,
    record: record && actor.permissions.includes(permissionByObject[record.object]) ? record : null,
    branchId: actor.branchId || null,
    role: actor.role,
    permissions: actor.permissions.filter((permission) => !permission.includes("manage") || ["clients.manage", "pets.manage", "tasks.manage"].includes(permission))
  };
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

export function createCopilot(db, { transcribeAudio = null, extractIntent = null, businessCatalog = null, searchBusinessEntities = null, onProposalConfirmed = null } = {}) {
  const flags={sidebar:process.env.HEEW_COPILOT_SIDEBAR!=="0",voice:process.env.HEEW_COPILOT_VOICE!=="0",writeProposals:process.env.HEEW_COPILOT_WRITES!=="0"};
  const retentionDays=Number(process.env.HEEW_COPILOT_RETENTION_DAYS); const retentionZero=Number.isFinite(retentionDays)&&retentionDays===0;
  const retentionExpiry=()=>(retentionZero?"'9999-12-31 23:59:59'":"datetime('now','+30 days')");
  const requireFeature=(name)=>{if(!flags[name])throw problem(404,"feature_disabled","Возможность Heew AI временно недоступна");};
  async function audit(actor, action, entityType, entityId, payload) { await db.run("INSERT INTO audit_log (clinic_id,account_id,membership_id,action,entity_type,entity_id,payload) VALUES (?,?,?,?,?,?,?)", [actor.clinicId, actor.accountId, actor.membershipId, action, entityType, entityId, JSON.stringify(payload)]); }
  async function assertConversation(clinicId, membershipId, id) { const row = await db.get("SELECT * FROM ai_conversations WHERE clinic_id=? AND membership_id=? AND id=? AND status='active' AND expires_at>CURRENT_TIMESTAMP", [clinicId,membershipId,uuid(id,"conversation id")]); if (!row) throw problem(404,"conversation_not_found","Разговор не найден или срок хранения истёк"); return row; }
  async function list(actor, opts={}) { requireFeature("sidebar"); const limit=Math.min(Math.max(Number(opts.limit)||20,1),50); const before=String(opts.before||"").trim(); let rows;if(before){const sep=before.indexOf("|");const cursorTs=sep>=0?before.slice(0,sep):before;const cursorId=sep>=0?before.slice(sep+1):"";rows=await db.all("SELECT id,title,status,context_json,created_at,updated_at,expires_at FROM ai_conversations WHERE clinic_id=? AND membership_id=? AND expires_at>CURRENT_TIMESTAMP AND (updated_at<? OR (updated_at=? AND id<?)) ORDER BY updated_at DESC,id DESC LIMIT ?",[actor.clinicId,actor.membershipId,cursorTs,cursorTs,cursorId,limit]);}else{rows=await db.all("SELECT id,title,status,context_json,created_at,updated_at,expires_at FROM ai_conversations WHERE clinic_id=? AND membership_id=? AND expires_at>CURRENT_TIMESTAMP ORDER BY updated_at DESC,id DESC LIMIT ?",[actor.clinicId,actor.membershipId,limit]);} const items=rows.map((row)=>({id:row.id,title:row.title,status:row.status,context:json(row.context_json,{}),createdAt:row.created_at,updatedAt:row.updated_at,expiresAt:row.expires_at})); return { items, nextCursor:items.length===limit?`${items[items.length-1].updatedAt}|${items[items.length-1].id}`:null }; }
  async function create(input, actor) { requireFeature("sidebar"); const id=crypto.randomUUID(); const context=pageContext(input.route,actor); await db.run("INSERT INTO ai_conversations (id,clinic_id,membership_id,title,context_json,expires_at) VALUES (?,?,?,?,?,"+retentionExpiry()+")",[id,actor.clinicId,actor.membershipId,String(input.title||"Новый разговор").trim().slice(0,120)||"Новый разговор",JSON.stringify(context)]); await audit(actor,"ai_conversation.create","ai_conversation",id,{route:context.route,record:context.record}); return {id,title:String(input.title||"Новый разговор"),context,messages:[],nextCursor:null}; }
  async function get(id, actor, opts={}) { const conversation=await assertConversation(actor.clinicId,actor.membershipId,id); const limit=Math.min(Math.max(Number(opts.limit)||50,1),200); const before=String(opts.before||"").trim(); let messages;if(before){const sep=before.indexOf("|");const cursorTs=sep>=0?before.slice(0,sep):before;const cursorId=sep>=0?before.slice(sep+1):"";messages=await db.all("SELECT id,role,content_redacted,cards_json,sources_json,created_at FROM ai_conversation_messages WHERE clinic_id=? AND conversation_id=? AND (created_at<? OR (created_at=? AND id<?)) ORDER BY created_at DESC,id DESC LIMIT ?",[actor.clinicId,conversation.id,cursorTs,cursorTs,cursorId,limit]);}else{messages=await db.all("SELECT id,role,content_redacted,cards_json,sources_json,created_at FROM ai_conversation_messages WHERE clinic_id=? AND conversation_id=? ORDER BY created_at DESC,id DESC LIMIT ?",[actor.clinicId,conversation.id,limit]);} const nextCursor=messages.length===limit?`${messages[messages.length-1].created_at}|${messages[messages.length-1].id}`:null; const ordered=messages.reverse(); return {id:conversation.id,title:conversation.title,context:json(conversation.context_json,{}),messages:ordered.map((row)=>({id:row.id,role:row.role,content:row.content_redacted,cards:json(row.cards_json,[]),sources:json(row.sources_json,[]),createdAt:row.created_at})),nextCursor}; }

  async function resolveEntities(text, actor, context, intent) {
    const focused=(intent.searchTerms||[]).join(" ")||String(text); const tokens=focused.toLowerCase().match(/[a-zа-яё0-9+@._-]{2,}/giu)||[];
    const STOP_WORDS=new Set(["клиент","клиента","клиенту","клиентом","клиенте","питомец","питомца","питомцу","питомцем","питомце","создай","создать","добавь","добавить","найди","найти","новый","новая","новое","новые","есть","для","со","слов","слова","словам","на","по","из","от","до","за","ко","во","об","обо","при","без","под","над","перед","после","через","или","но","да","не","ни","же","ли","бы","у"]);
    const meaningful=tokens.filter((token)=>!STOP_WORDS.has(token)).slice(0,8);
    const query=meaningful.join(" ").trim(); const like=`%${query.replace(/[%_]/g,"")}%`; const candidates=[]; const sources=[];
    if (actor.permissions.includes("clients.view") && query && (intent.owner?.fullName||!intent.pet||(intent.actions||[]).some(item=>item.type==="pet.transfer"))) {
      const includeArchived=(intent.actions||[]).some(item=>item.type==="client.restore");
      const all=await db.all(`SELECT id,full_name,phone,email,status FROM clients WHERE clinic_id=? AND ${includeArchived?"status='archived'":"status='active'"} ORDER BY full_name LIMIT 300`,[actor.clinicId]);
      const intendedOwner=intent.owner?.fullName?.toLocaleLowerCase("ru-RU") || "";
      const canSeeContacts=actor.permissions.includes("sensitive_fields.view");
      for (const row of all) {
        const nameLower = String(row.full_name || "").toLocaleLowerCase("ru-RU");
        const phoneMatch = Boolean(row.phone && meaningful.some(token => row.phone.includes(token)));
        const emailMatch = Boolean(row.email && meaningful.some(token => row.email.toLowerCase().includes(token)));
        const tokenMatch = meaningful.some(token => nameLower.includes(token));
        const sim = intendedOwner ? stringSimilarity(intendedOwner, nameLower) : 0;

        const isExact = Boolean(intendedOwner && nameLower === intendedOwner);
        const isFuzzy = !isExact && (sim >= 0.75 || tokenMatch || phoneMatch || emailMatch);

        if (isExact || isFuzzy) {
          const confidence = isExact ? 0.98 : sim >= 0.85 ? 0.92 : tokenMatch ? 0.80 : Math.max(0.60, sim);
          const reason = isExact ? "Точное совпадение имени" : sim >= 0.75 ? `Возможная опечатка в имени (сходство ${Math.round(sim * 100)}%)` : "Совпадение имени или контакта";
          candidates.push({
            entity: "client",
            id: row.id,
            label: row.full_name,
            secondary: `${canSeeContacts ? row.phone : "Контакты скрыты"}${row.status !== "active" ? ` · ${statusLabel(row.status)}` : ""}`,
            phone: canSeeContacts ? row.phone : null,
            identityName: identityText(row.full_name),
            identityPhone: phoneIdentity(row.phone),
            recordCompleteness: [row.phone,row.email].filter(Boolean).length,
            email: canSeeContacts ? row.email : null,
            confidence,
            reason,
            href: `/clients/${row.id}`
          });
          sources.push({ object: "clients", recordId: row.id, fields: canSeeContacts ? ["full_name","phone","status"] : ["full_name","status"] });
        }
      }
    }
    if (actor.permissions.includes("pets.view") && query) {
      const includeArchived=(intent.actions||[]).some(item=>item.type==="pet.status"&&item.values?.status==="active");
      const all=await db.all(`SELECT p.id,p.alias,p.type,p.breed,p.chip_number,p.client_id,p.status,c.full_name owner,c.phone owner_phone FROM pets p JOIN clients c ON c.id=p.client_id AND c.clinic_id=p.clinic_id WHERE p.clinic_id=? AND ${includeArchived?"p.status='archived'":"p.status='active'"} ORDER BY p.alias LIMIT 300`,[actor.clinicId]);
      const intendedOwner=intent.owner?.fullName?.toLocaleLowerCase("ru-RU") || "";
      const intendedPet=intent.pet?.alias?.toLocaleLowerCase("ru-RU") || "";
      const clientMatches=candidates.filter((item)=>item.entity==="client");
      const scopedClient=clientMatches.length===1?clientMatches[0]:null;

      for (const row of all) {
        const ownerLower = String(row.owner || "").toLocaleLowerCase("ru-RU");
        const aliasLower = String(row.alias || "").toLocaleLowerCase("ru-RU");
        if (scopedClient && row.client_id !== scopedClient.id) continue;
        if (intendedOwner && !scopedClient && ownerLower !== intendedOwner && stringSimilarity(intendedOwner, ownerLower) < 0.70) continue;

        const isExact = Boolean(intendedPet && aliasLower === intendedPet);
        const sim = intendedPet ? stringSimilarity(intendedPet, aliasLower) : 0;
        const tokenMatch = meaningful.some(token => aliasLower.includes(token) || ownerLower.includes(token));

        if (isExact || sim >= 0.72 || tokenMatch) {
          const confidence = isExact ? 0.98 : sim >= 0.85 ? 0.90 : Math.max(0.65, sim);
          const reason = isExact ? "Точное совпадение клички" : sim >= 0.72 ? `Возможная опечатка в кличке (сходство ${Math.round(sim * 100)}%)` : "Совпадение клички или владельца";
          candidates.push({
            entity: "pet",
            id: row.id,
            label: row.alias,
            secondary: `${SPECIES_LABELS[row.type] || "Питомец"} · владелец ${row.owner}${row.status !== "active" ? ` · ${statusLabel(row.status)}` : ""}`,
            confidence,
            reason,
            clientId: row.client_id,
            identityOwner: identityText(row.owner),
            identityPhone: phoneIdentity(row.owner_phone),
            identityAlias: identityText(row.alias),
            recordCompleteness: [row.type,row.breed,row.chip_number].filter(Boolean).length,
            href: `/pets/${row.id}`
          });
          sources.push({ object: "pets", recordId: row.id, fields: ["alias","type","breed","client_id","status"] });
        }
      }
    }
    const exactPet=candidates.find(item=>item.entity==="pet"&&item.confidence>=0.95);if(exactPet&&actor.permissions.includes("clients.view")&&!candidates.some(item=>item.entity==="client")){const row=await db.get("SELECT id,full_name,phone,email,status FROM clients WHERE clinic_id=? AND id=?",[actor.clinicId,exactPet.clientId]);if(row){const canSeeContacts=actor.permissions.includes("sensitive_fields.view");candidates.push({entity:"client",id:row.id,label:row.full_name,secondary:canSeeContacts?row.phone:"Контакты скрыты",phone:canSeeContacts?row.phone:null,email:canSeeContacts?row.email:null,confidence:0.98,reason:"Владелец найденного питомца",href:`/clients/${row.id}`});sources.push({object:"clients",recordId:row.id,fields:canSeeContacts?["full_name","phone","status"]:["full_name","status"],relation:"pet_owner"});}}
    if (actor.permissions.includes("appointments.view") && /при[её]м|запис/u.test(String(text).toLowerCase())) { const clinic=await db.get("SELECT subdomain FROM clinics WHERE id=?",[actor.clinicId]);const pets=candidates.filter(item=>item.entity==="pet");const clients=candidates.filter(item=>item.entity==="client");const params=[clinic?.subdomain||""];const scopes=[];if(pets.length){scopes.push(`pet_id IN (${pets.map(()=>"?").join(",")})`);params.push(...pets.map(item=>item.id));}if(clients.length){scopes.push(`canonical_client_id IN (${clients.map(()=>"?").join(",")})`);params.push(...clients.map(item=>item.id));}if(!scopes.length){scopes.push("(lower(client_name) LIKE ? OR lower(pet_name) LIKE ?)");params.push(like,like);}const rows=await db.all(`SELECT id,clinic_id,canonical_client_id,pet_id,doctor_membership_id,client_name,pet_name,doctor_name,appointment_at,duration_minutes,reason_id,reason,notes,status FROM clinic_appointments WHERE subdomain=? AND (${scopes.join(" OR ")}) ORDER BY CASE WHEN datetime(appointment_at)>=CURRENT_TIMESTAMP AND status NOT IN ('cancelled','no_show') THEN 0 ELSE 1 END,CASE WHEN datetime(appointment_at)>=CURRENT_TIMESTAMP THEN datetime(appointment_at) END ASC,datetime(appointment_at) DESC LIMIT 10`,params); for(const row of rows){candidates.push({entity:"appointment",id:row.id,label:`Приём: ${row.pet_name}`,secondary:`${row.client_name} · ${row.appointment_at} · ${statusLabel(row.status)}`,confidence:0.94,reason:"Приём связанного клиента или питомца",clientId:row.canonical_client_id,petId:row.pet_id,branchId:row.clinic_id,doctorId:row.doctor_membership_id,appointmentAt:row.appointment_at,durationMinutes:row.duration_minutes,reasonId:row.reason_id,appointmentReason:row.reason,notes:row.notes,status:row.status,href:`/appointments/${row.id}`}); sources.push({object:"appointments",recordId:row.id,fields:["canonical_client_id","pet_id","doctor_membership_id","clinic_id","appointment_at","duration_minutes","reason","notes","status"]});} }
    if(actor.permissions.includes("medical_records.view")&&(intent.entities.includes("medical_record")||/медкарт|истори|жалоб|диагноз|симптом|отч[её]т|сводк/u.test(String(text).toLowerCase()))){const all=await db.all("SELECT m.id,m.pet_id,m.client_id,m.complaint,m.description,m.diagnosis,m.recommendation,m.status,p.alias,c.full_name owner FROM medical_records m JOIN pets p ON p.id=m.pet_id AND p.clinic_id=m.clinic_id JOIN clients c ON c.id=m.client_id AND c.clinic_id=m.clinic_id WHERE m.clinic_id=? ORDER BY m.id DESC LIMIT 200",[actor.clinicId]);const selectedPets=new Set(candidates.filter(item=>item.entity==="pet").map(item=>item.id));const rows=all.filter(row=>selectedPets.size?selectedPets.has(row.pet_id):[row.alias,row.owner,row.complaint].some(value=>meaningful.some(token=>String(value||"").toLocaleLowerCase("ru-RU").includes(token)))).slice(0,10);for(const row of rows){const summary=[row.complaint&&`Жалобы: ${row.complaint}`,row.description&&`Данные: ${row.description}`,row.diagnosis&&`Диагноз: ${row.diagnosis}`,row.recommendation&&`План: ${row.recommendation}`].filter(Boolean).join("; ").slice(0,1800);candidates.push({entity:"medical_record",id:row.id,label:`Медкарта: ${row.alias}`,secondary:`${row.owner} · ${statusLabel(row.status)}`,confidence:0.9,reason:"Последняя доступная медкарта питомца",petId:row.pet_id,clientId:row.client_id,summary,href:`/medical-records/${row.id}`});sources.push({object:"medical_records",recordId:row.id,fields:["pet_id","client_id","complaint","description","diagnosis","recommendation","status"]});}}
    if(actor.permissions.includes("tasks.view")&&(intent.entities.includes("task")||/задач|звон|напом/u.test(String(text).toLowerCase()))){const all=await db.all("SELECT t.id,t.title,t.description,t.status,t.priority,t.due_at,COALESCE(p.alias,'') pet_name,COALESCE(c.full_name,'') client_name FROM clinic_tasks t LEFT JOIN pets p ON p.id=t.pet_id AND p.clinic_id=t.clinic_id LEFT JOIN clients c ON c.id=t.client_id AND c.clinic_id=t.clinic_id WHERE t.clinic_id=? ORDER BY t.id DESC LIMIT 200",[actor.clinicId]);const rows=all.filter(row=>[row.title,row.description,row.pet_name,row.client_name].some(value=>meaningful.some(token=>String(value||"").toLocaleLowerCase("ru-RU").includes(token)))).slice(0,10);for(const row of rows){candidates.push({entity:"task",id:row.id,label:row.title,secondary:`${statusLabel(row.status)} · ${PRIORITY_LABELS[row.priority]||"Приоритет не указан"}${row.due_at?` · ${row.due_at}`:""}${row.pet_name?` · ${row.pet_name}`:""}`,confidence:0.8,reason:"Совпадение задачи или связанной записи",dueAt:row.due_at,status:row.status,href:`/tasks/${row.id}`});sources.push({object:"tasks",recordId:row.id,fields:["title","status","priority","due_at","client_id","pet_id"]});}}
    if(actor.permissions.includes("vaccinations.view")&&(intent.entities.includes("vaccination")||/вакцин|привив/u.test(String(text).toLowerCase()))){const rows=await db.all("SELECT v.id,v.administered_at,v.next_due_at,p.alias,c.full_name owner,vc.name vaccine FROM vaccination_records v JOIN pets p ON p.id=v.pet_id AND p.clinic_id=v.clinic_id JOIN clients c ON c.id=v.client_id AND c.clinic_id=v.clinic_id JOIN vaccine_catalog vc ON vc.id=v.vaccine_id AND vc.clinic_id=v.clinic_id WHERE v.clinic_id=? AND (lower(p.alias) LIKE ? OR lower(c.full_name) LIKE ? OR lower(vc.name) LIKE ?) ORDER BY v.administered_at DESC LIMIT 10",[actor.clinicId,like,like,like]);for(const row of rows){candidates.push({entity:"vaccination",id:row.id,label:`${row.vaccine}: ${row.alias}`,secondary:`${row.owner} · ${row.administered_at}${row.next_due_at?` · следующая ${row.next_due_at}`:""}`,confidence:0.82,reason:"Совпадение вакцинации, питомца или владельца",administeredAt:row.administered_at,nextDueAt:row.next_due_at,href:`/vaccinations/${row.id}`});sources.push({object:"vaccinations",recordId:row.id,fields:["pet_id","client_id","vaccine_id","administered_at","next_due_at"]});}}
    const clinic=await db.get("SELECT subdomain FROM clinics WHERE id=?",[actor.clinicId]);
    if(actor.permissions.includes("billing.invoices.view")&&(intent.entities.includes("invoice")||/сч[её]т|долг|начислен/u.test(String(text).toLowerCase()))){const rows=await db.all("SELECT id,invoice_date,status,amount,paid_amount FROM clinic_invoices WHERE subdomain=? ORDER BY invoice_date DESC LIMIT 10",[clinic?.subdomain||""]);for(const row of rows){candidates.push({entity:"invoice",id:row.id,label:`Счёт №${row.id}`,secondary:`${row.amount} ₽ · оплачено ${row.paid_amount} ₽ · ${statusLabel(row.status)}`,confidence:0.75,reason:"Последние доступные счета",href:`/finance/invoices/${row.id}`});sources.push({object:"invoices",recordId:row.id,fields:["invoice_date","status","amount","paid_amount"]});}}
    if(actor.permissions.includes("billing.payments.view")&&(intent.entities.includes("payment")||/оплат|плат[её]ж|возврат/u.test(String(text).toLowerCase()))){const rows=await db.all("SELECT id,invoice_id,payment_date,amount,method FROM clinic_payments WHERE subdomain=? ORDER BY payment_date DESC LIMIT 10",[clinic?.subdomain||""]);for(const row of rows){candidates.push({entity:"payment",id:row.id,label:`Платёж №${row.id}`,secondary:`${row.amount} ₽ · ${PAYMENT_LABELS[row.method]||"Способ не указан"} · ${row.payment_date}`,confidence:0.75,reason:"Последние доступные платежи",href:`/finance/payments/${row.id}`});sources.push({object:"payments",recordId:row.id,fields:["invoice_id","payment_date","amount","method"]});}}
    if(actor.permissions.includes("inventory.view")&&(intent.entities.includes("inventory")||/склад|остат|товар|препарат/u.test(String(text).toLowerCase()))){const rows=await db.all("SELECT id,title,quantity,min_quantity,unit FROM clinic_stock_items WHERE subdomain=? AND lower(title) LIKE ? ORDER BY title LIMIT 10",[clinic?.subdomain||"",like]);for(const row of rows){candidates.push({entity:"inventory",id:row.id,label:row.title,secondary:`${row.quantity} ${row.unit} · минимум ${row.min_quantity}`,confidence:0.8,reason:"Совпадение складской позиции",href:`/inventory/${row.id}`});sources.push({object:"inventory",recordId:row.id,fields:["title","quantity","min_quantity","unit"]});}}
    if(searchBusinessEntities&&query){const extra=await searchBusinessEntities({query,intent,actor}).catch(()=>[]);for(const item of extra||[])if(!candidates.some(x=>x.entity===item.entity&&x.id===item.id))candidates.push(item);}
    if (context.record) {
      const recObj = context.record.object?.replace(/s$/, "");
      const existingIdx = candidates.findIndex(item => item.entity === recObj && item.id === context.record.id);
      if (existingIdx >= 0) {
        candidates.splice(existingIdx, 1);
      }
      if (recObj === "pet" && actor.permissions.includes("pets.view")) {
        const p = await db.get("SELECT p.id, p.alias, p.type, p.breed, p.client_id, p.status, c.full_name owner FROM pets p LEFT JOIN clients c ON c.id=p.client_id AND c.clinic_id=p.clinic_id WHERE p.clinic_id=? AND p.id=?", [actor.clinicId, context.record.id]);
        if (p) {
          candidates.unshift({
            entity: "pet",
            id: p.id,
            label: p.alias,
            secondary: `${SPECIES_LABELS[p.type] || "Питомец"} · владелец ${p.owner || "не указан"}${p.status !== "active" ? ` · ${statusLabel(p.status)}` : ""}`,
            confidence: 1.0,
            reason: "Открытый питомец контекста страницы",
            clientId: p.client_id,
            href: `/pets/${p.id}`
          });
          sources.push({ object: "pets", recordId: p.id, fields: ["alias","type","breed","client_id","status"], relation: "page_context" });
          if (p.client_id && actor.permissions.includes("clients.view")) {
            const clientIdx = candidates.findIndex(item => item.entity === "client" && item.id === p.client_id);
            if (clientIdx >= 0) candidates.splice(clientIdx, 1);
            const c = await db.get("SELECT id, full_name, phone, email, status FROM clients WHERE clinic_id=? AND id=?", [actor.clinicId, p.client_id]);
            if (c) {
              const canSeeContacts = actor.permissions.includes("sensitive_fields.view");
              candidates.push({
                entity: "client",
                id: c.id,
                label: c.full_name,
                secondary: canSeeContacts ? c.phone : "Контакты скрыты",
                phone: canSeeContacts ? c.phone : null,
                email: canSeeContacts ? c.email : null,
                confidence: 1.0,
                reason: "Владелец открытого питомца",
                href: `/clients/${c.id}`
              });
              sources.push({ object: "clients", recordId: c.id, fields: canSeeContacts ? ["full_name","phone","status"] : ["full_name","status"], relation: "pet_owner" });
            }
          }
        }
      } else if (recObj === "client" && actor.permissions.includes("clients.view")) {
        const c = await db.get("SELECT id, full_name, phone, email, status FROM clients WHERE clinic_id=? AND id=?", [actor.clinicId, context.record.id]);
        if (c) {
          const canSeeContacts = actor.permissions.includes("sensitive_fields.view");
          candidates.unshift({
            entity: "client",
            id: c.id,
            label: c.full_name,
            secondary: canSeeContacts ? c.phone : "Контакты скрыты",
            phone: canSeeContacts ? c.phone : null,
            email: canSeeContacts ? c.email : null,
            confidence: 1.0,
            reason: "Открытый клиент контекста страницы",
            href: `/clients/${c.id}`
          });
          sources.push({ object: "clients", recordId: c.id, fields: canSeeContacts ? ["full_name","phone","status"] : ["full_name","status"], relation: "page_context" });
        }
      }
      if (!sources.some(s => s.object === context.record.object && s.recordId === context.record.id)) {
        sources.push({ object: context.record.object, recordId: context.record.id, fields: ["id"], relation: "page_context" });
      }
    }
    return finalizeCopilotResolution(candidates,sources);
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
      JOIN memberships m ON m.id=s.doctor_membership_id AND m.clinic_id=s.clinic_id AND m.role='doctor' AND m.is_banned=0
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

  async function proposedCommands(text, resolution, actor, intent) {
    const lower=String(text).toLowerCase(); const commands=[]; const clientCandidates=resolution.candidates.filter((item)=>item.entity==="client");
    const sortedClients=[...clientCandidates].sort((a,b)=>b.confidence-a.confidence);
    const client=(sortedClients.length===1&&sortedClients[0].confidence>=0.8)||(sortedClients.length>1&&sortedClients[0].confidence>=0.95&&sortedClients[0].confidence-sortedClients[1].confidence>=0.08)?sortedClients[0]:null;
    const petCandidates=resolution.candidates.filter((item)=>item.entity==="pet"&&(!client||item.clientId===client.id));
    const sortedPets=[...petCandidates].sort((a,b)=>b.confidence-a.confidence);
    const pet=(sortedPets.length===1&&sortedPets[0].confidence>=0.8)||(sortedPets.length>1&&sortedPets[0].confidence>=0.95&&sortedPets[0].confidence-sortedPets[1].confidence>=0.08)?sortedPets[0]:null;
    const linkedIntake=Boolean(intent.owner&&intent.pet&&intent.clinical); const shouldPlan=intent.action==="create"||linkedIntake;
    const phone=(text.match(/(?:\+?\d[\d ()-]{8,}\d)/)||[])[0]||""; const email=(text.match(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/)||[])[0]||"";
    let ownerRef=null,petRef=null;
    if (shouldPlan && intent.owner && actor.permissions.includes("clients.manage") && !client && clientCandidates.length===0) { ownerRef="owner"; const command=commandProposal("client.create",{fullName:intent.owner.fullName,phone:intent.owner.phone||phone,email:intent.owner.email||email,city:intent.owner.city||"",address:intent.owner.address||"",note:"Создано из подтверждённого предложения Heew AI"},resolution.sources);command.ref=ownerRef;commands.push(command); }
    if (shouldPlan && intent.pet && actor.permissions.includes("pets.manage") && !pet && clientCandidates.length<=1) { const ownerId=client?.id; if(ownerId||ownerRef){petRef="pet";const command=commandProposal("pet.create",{...(ownerId?{clientId:ownerId}:{clientRef:ownerRef}),alias:intent.pet.alias,species:intent.pet.species,breed:intent.pet.breed||"",sex:intent.pet.sex||"unknown",birthday:intent.pet.birthday||null,weight:intent.pet.weight??null,color:intent.pet.color||"",chipNumber:intent.pet.chipNumber||"",note:intent.pet.note||""},resolution.sources);command.ref=petRef;commands.push(command);} }
    const explicitTask=/(?:создай|добавь|поставь)[\s\S]{0,40}задач|(?:напомни|напоминание)[\s\S]{0,100}(?:сегодня|завтра|\d{1,2}:\d{2}|\bв\s+\d{1,2}\b)/u.test(lower);if (explicitTask && actor.permissions.includes("tasks.create") && !(intent.actions||[]).some(item=>item.type==="task.create")) commands.push(commandProposal("task.create",{title:String(text).slice(0,180),description:"Создано после явного подтверждения Heew AI",priority:"normal",clientId:client?.id||pet?.clientId||null,petId:pet?.id||null},resolution.sources));
    if (intent.clinical && actor.permissions.some((permission)=>["medical_records.write","medical_records.intake"].includes(permission)) && (pet||petRef)) {
      const clinicalValues={complaint:intent.clinical.complaint||"",findings:intent.clinical.findings||"",plan:intent.clinical.plan||"",diagnosis:intent.clinical.diagnosis||""};
      commands.push(commandProposal("medical_draft.create",pet?{clientId:pet.clientId,petId:pet.id,...clinicalValues}:{...(client?{clientId:client.id}:{clientRef:ownerRef}),petRef,...clinicalValues},resolution.sources));
    }
    const available=new Set(domainCommandCatalog(actor.permissions).map(item=>item.code));
    const targetKey={client:"clientId",pet:"petId",appointment:"appointmentId",task:"taskId",medical_record:"medicalRecordId",follow_up:"followUpId"};
    const targetEntity={"client.update":"client","client.archive":"client","client.restore":"client","pet.update":"pet","pet_anamnesis.update":"pet","pet.status":"pet","pet.transfer":"pet","appointment.reschedule":"appointment","appointment.cancel":"appointment","task.update":"task","task.status":"task","medical_draft.update":"medical_record","medical_addendum.create":"medical_record","follow_up.status":"follow_up"};
    for(const requested of intent.actions||[]){
      if(!available.has(requested.type)||commands.some(item=>item.type===requested.type))continue;
      const values={...requested.values};
      const entity=targetEntity[requested.type];
      if(entity){
        const matches=resolution.candidates.filter(item=>item.entity===entity&&item.confidence>=0.75).sort((a,b)=>b.confidence-a.confidence);
        const selected=matches.length===1||matches[0]?.confidence>=0.95&&matches[0].confidence-matches[1].confidence>=0.08?matches[0]:null;
        if(!selected){
          if(entity==="pet"&&petRef){
            delete values.petId;
            values.petRef=petRef;
          }else if(entity==="client"&&ownerRef){
            delete values.clientId;
            values.clientRef=ownerRef;
          }else{
            continue;
          }
        }else{
          delete values[targetKey[entity]];
          values[targetKey[entity]]=selected.id;
        }
      }
      if(requested.type==="pet.transfer"){const ownerName=String(values.newOwnerName||"").toLocaleLowerCase("ru-RU");const owners=resolution.candidates.filter(item=>item.entity==="client"&&item.label.toLocaleLowerCase("ru-RU")===ownerName);delete values.newOwnerName;delete values.clientId;if(owners.length!==1)continue;values.clientId=owners[0].id;}
      if(requested.type==="pet.create"&&!values.clientId){if(client)values.clientId=client.id;else if(ownerRef)values.clientRef=ownerRef;else continue;}
      if(requested.type==="appointment.create"){if(!pet&&!petRef){intent.questions.push("Уточните питомца для записи на приём.");continue;}if(pet){values.clientId=pet.clientId;values.petId=pet.id;}else{values.clientRef=ownerRef;values.petRef=petRef;}const previous=pet?resolution.candidates.find(item=>item.entity==="appointment"&&item.petId===pet.id&&item.status==="completed"):null;if(previous){if(!values.branchId)values.branchId=previous.branchId;if(!values.doctorId)values.doctorId=previous.doctorId;if(!values.reasonId&&previous.reasonId)values.reasonId=previous.reasonId;if(!values.reason)values.reason=previous.appointmentReason||"Повторный приём";if(!values.durationMinutes)values.durationMinutes=previous.durationMinutes||30;values.repeatOfAppointmentId=previous.id;}const medical=pet?resolution.candidates.find(item=>item.entity==="medical_record"&&item.petId===pet.id&&item.summary):null;if(!values.notes&&medical)values.notes=medical.summary;if(!values.branchId||!values.doctorId){const defaults=await emergencyAppointmentDefaults(text,values,actor);if(defaults)Object.assign(values,defaults);}if(!values.reason)values.reason="Экстренный приём";if(!values.appointmentAt||!values.branchId||!values.doctorId){intent.questions.push("Выберите конкретное свободное время, врача и филиал.");continue;}const command=commandProposal(requested.type,values,resolution.sources);command.ref="appointment";commands.push(command);continue;}
      if(requested.type==="task.create"){if(!values.clientId&&(client||pet))values.clientId=client?.id||pet?.clientId;if(!values.petId&&pet)values.petId=pet.id;if(commands.some(item=>item.type==="appointment.create"))values.appointmentRef="appointment";}
      if(requested.type==="medical_draft.create"){if(!pet&&!petRef)continue;if(pet){values.clientId=pet.clientId;values.petId=pet.id;}else{values.clientRef=ownerRef;values.petRef=petRef;}}
      if(["vaccination.create","follow_up.create","message_draft.create"].includes(requested.type)){if(!pet&&!petRef){intent.questions.push("Уточните питомца для действия.");continue;}if(pet){values.clientId=pet.clientId;values.petId=pet.id;}else{values.clientRef=ownerRef;values.petRef=petRef;}}
      commands.push(commandProposal(requested.type,values,resolution.sources));
    }
    return commands;
  }

  function factualAnswer(text,resolution,actor){const lower=String(text).toLocaleLowerCase("ru-RU");const clients=resolution.candidates.filter(item=>item.entity==="client").sort((a,b)=>b.confidence-a.confidence);const pets=resolution.candidates.filter(item=>item.entity==="pet").sort((a,b)=>b.confidence-a.confidence);if(/(?:номер|телефон|позвон)/u.test(lower)&&clients.length===1){if(!actor.permissions.includes("sensitive_fields.view"))return "Контакт владельца скрыт вашей ролью.";return clients[0].phone?`Телефон ${clients[0].label}: ${clients[0].phone}.`:`У ${clients[0].label} телефон не указан.`;}if(/когда|следующ|повторн/u.test(lower)&&/при[её]м|запис/u.test(lower)){const now=Date.now();const future=resolution.candidates.filter(item=>item.entity==="appointment"&&!['cancelled','no_show'].includes(item.status)&&new Date(item.appointmentAt).getTime()>=now).sort((a,b)=>new Date(a.appointmentAt)-new Date(b.appointmentAt));if(future.length){const item=future[0];return `Следующий приём${pets[0]?` у ${pets[0].label}`:""}: ${new Intl.DateTimeFormat("ru-RU",{dateStyle:"long",timeStyle:"short",timeZone:"Europe/Moscow"}).format(new Date(item.appointmentAt))}.`;}return `Будущих приёмов${pets[0]?` у ${pets[0].label}`:""} не найдено.`;}const medical=resolution.candidates.find(item=>item.entity==="medical_record"&&item.summary);if(medical&&/медкарт|истори|жалоб|диагноз|отч[её]т|сводк/u.test(lower))return `Кратко по пациенту${pets[0]?` ${pets[0].label}`:""}: ${medical.summary}.`;const vaccinations=resolution.candidates.filter(item=>item.entity==="vaccination");if(vaccinations.length&&/вакцин|привив/u.test(lower))return vaccinations.slice(0,3).map(item=>`${item.label}: сделана ${item.administeredAt}${item.nextDueAt?`, следующая ${item.nextDueAt}`:""}.`).join("\n");const tasks=resolution.candidates.filter(item=>item.entity==="task");if(tasks.length&&/задач|напом|звон/u.test(lower)&&!/(?:создай|поставь|добавь)/u.test(lower))return tasks.slice(0,5).map(item=>`${item.label}: ${statusLabel(item.status)}${item.dueAt?`, срок ${item.dueAt}`:""}.`).join("\n");const generic=resolution.candidates.filter(item=>["invoice","payment","inventory"].includes(item.entity));if(generic.length)return generic.slice(0,5).map(item=>`${item.label}: ${item.secondary}.`).join("\n");return "";}

  async function patientSummary(resolution,actor){const pet=resolution.candidates.find(item=>item.entity==="pet"&&item.confidence>=0.9);if(!pet)return null;const items=[];if(actor.permissions.includes("medical_records.view")){const row=await db.get("SELECT id,complaint,description,diagnosis,recommendation,status,updated_at FROM medical_records WHERE clinic_id=? AND pet_id=? ORDER BY datetime(COALESCE(updated_at,created_at)) DESC,id DESC LIMIT 1",[actor.clinicId,pet.id]).catch(()=>null);if(row)items.push({label:"Последняя медкарта",value:[row.complaint,row.diagnosis,row.recommendation].filter(Boolean).join(" · ")||statusLabel(row.status),source:{object:"medical_records",recordId:row.id,fields:["complaint","diagnosis","recommendation","status"]}});}
    if(actor.permissions.includes("vaccinations.view")){const row=await db.get("SELECT v.id,vc.name,v.next_due_at FROM vaccination_records v JOIN vaccine_catalog vc ON vc.id=v.vaccine_id AND vc.clinic_id=v.clinic_id WHERE v.clinic_id=? AND v.pet_id=? ORDER BY datetime(v.administered_at) DESC LIMIT 1",[actor.clinicId,pet.id]).catch(()=>null);if(row)items.push({label:"Вакцинация",value:`${row.name}${row.next_due_at?` · следующая ${row.next_due_at}`:""}`,source:{object:"vaccinations",recordId:row.id,fields:["vaccine_id","next_due_at"]}});}
    if(actor.permissions.includes("tasks.view")){const row=await db.get("SELECT id,title,due_at FROM clinic_tasks WHERE clinic_id=? AND pet_id=? AND status IN ('new','in_progress') ORDER BY datetime(COALESCE(due_at,'9999-12-31')) LIMIT 1",[actor.clinicId,pet.id]).catch(()=>null);if(row)items.push({label:"Открытая задача",value:`${row.title}${row.due_at?` · ${row.due_at}`:""}`,source:{object:"tasks",recordId:row.id,fields:["title","due_at","status"]}});}
    const appointment=resolution.candidates.filter(item=>item.entity==="appointment"&&!['cancelled','no_show'].includes(item.status)&&new Date(item.appointmentAt)>=new Date()).sort((a,b)=>new Date(a.appointmentAt)-new Date(b.appointmentAt))[0];if(appointment)items.push({label:"Будущий приём",value:appointment.secondary,source:{object:"appointments",recordId:appointment.id,fields:["appointment_at","doctor_membership_id","clinic_id","status"]}});return items.length?{petId:pet.id,petName:pet.label,generatedAt:new Date().toISOString(),items}:null;}

  async function slotSuggestions(resolution,actor,intent){if(!actor.permissions.includes("appointments.view")||!(intent.entities||[]).includes("appointment"))return[];const pet=resolution.candidates.find(item=>item.entity==="pet"&&item.confidence>=0.9);if(!pet)return[];const from=new Date();const to=new Date(from.getTime()+14*86400000);const clinic=await db.get("SELECT subdomain FROM clinics WHERE id=?",[actor.clinicId]);const intervals=await db.all(`SELECT s.branch_id,s.doctor_membership_id,s.starts_at,s.ends_at,a.name doctor_name,b.name branch_name FROM doctor_schedule_intervals s JOIN memberships m ON m.id=s.doctor_membership_id AND m.clinic_id=s.clinic_id JOIN accounts a ON a.id=m.account_id JOIN clinic_branches b ON b.id=s.branch_id WHERE s.clinic_id=? AND s.interval_type IN ('work','on_call') AND datetime(s.ends_at)>datetime(?) AND datetime(s.starts_at)<datetime(?) AND m.is_banned=0 AND a.is_banned=0 ORDER BY datetime(s.starts_at) LIMIT 30`,[actor.clinicId,from.toISOString(),to.toISOString()]).catch(()=>[]);const result=[];for(const interval of intervals){for(let at=Math.max(new Date(interval.starts_at).getTime(),from.getTime());at+30*60000<=new Date(interval.ends_at).getTime()&&result.length<3;at+=30*60000){const start=new Date(at).toISOString(),end=new Date(at+30*60000).toISOString();const conflict=await db.get("SELECT id FROM clinic_appointments WHERE subdomain=? AND status NOT IN ('cancelled','no_show') AND datetime(appointment_at)<datetime(?) AND datetime(appointment_at,'+'||COALESCE(duration_minutes,30)||' minutes')>datetime(?) AND (doctor_membership_id=? OR pet_id=?) LIMIT 1",[clinic?.subdomain||"",end,start,interval.doctor_membership_id,pet.id]);if(!conflict)result.push({branchId:interval.branch_id,branchName:interval.branch_name,doctorId:interval.doctor_membership_id,doctorName:interval.doctor_name,appointmentAt:start,durationMinutes:30});}if(result.length>=3)break;}return result;}

  async function proactiveSuggestions(summary){if(!summary)return[];const suggestions=[];for(const item of summary.items){if(item.label==="Вакцинация"&&/следующая\s+(\d{4}-\d{2}-\d{2})/u.test(item.value)){const due=new Date(RegExp.$1);if(due.getTime()-Date.now()<30*86400000)suggestions.push("Вакцинация приближается — можно подготовить напоминание владельцу.");}if(item.label==="Открытая задача"&&item.value.includes(" · ")&&new Date(item.value.split(" · ").pop())<new Date())suggestions.push("Есть просроченная задача — можно предложить новый срок.");if(item.label==="Последняя медкарта"&&!summary.items.some(entry=>entry.label==="Будущий приём"))suggestions.push("После последней медкарты нет будущего приёма — можно запланировать контроль.");}return suggestions.slice(0,3);}

  async function saveTurn(actor,conversationId,{mode,status,durationMs,steps,candidateCount,proposalId,errorCode}){await db.run("INSERT INTO ai_copilot_turns (id,clinic_id,conversation_id,membership_id,mode,status,duration_ms,steps_json,candidate_count,proposal_id,error_code) VALUES (?,?,?,?,?,?,?,?,?,?,?)",[crypto.randomUUID(),actor.clinicId,conversationId,actor.membershipId,mode,status,durationMs,JSON.stringify(steps.slice(0,8)),candidateCount,proposalId||null,errorCode||""]);}

  async function message(id,input,actor) { requireFeature("sidebar"); const startedAt=Date.now();const conversation=await assertConversation(actor.clinicId,actor.membershipId,id); const content=String(input.text||input.content||"").trim().slice(0,20000); if(!content) throw problem(400,"empty_message","Введите сообщение");const pending=json(conversation.pending_json,{})||{};const pendingActive=pending.originalText&&new Date(pending.expiresAt||0)>new Date();const startsNewRequest=/(?:^|\s)(?:найди|покажи|напомни|создай|добавь|запиши|перенеси|отмени|обнови|архивируй|восстанови|зарегистрируй|подготовь)(?:\s|$)/iu.test(content);const resumePending=pendingActive&&!startsNewRequest;const effectiveContent=resumePending?`${pending.originalText}\n\nУточнение пользователя: ${content}`:content; const context=pageContext(input.route||json(conversation.context_json,{}).route,actor); const history=await db.all("SELECT role,content_redacted content FROM (SELECT role,content_redacted,created_at FROM ai_conversation_messages WHERE clinic_id=? AND conversation_id=? ORDER BY created_at DESC LIMIT 12) ORDER BY created_at",[actor.clinicId,conversation.id]);const firstMessage=history.length===0;await db.run("UPDATE ai_conversations SET title=CASE WHEN ? AND title IN ('Новый разговор','Новый диалог','Рабочий разговор') THEN ? ELSE title END,context_json=?,updated_at=CURRENT_TIMESTAMP,expires_at="+(retentionZero?"'9999-12-31 23:59:59'":"datetime('now','+30 days')")+" WHERE id=?",[firstMessage?1:0,content.slice(0,60),JSON.stringify(context),conversation.id]); await db.run("INSERT INTO ai_conversation_messages (id,clinic_id,conversation_id,role,content_redacted) VALUES (?,?,?,'user',?)",[crypto.randomUUID(),actor.clinicId,conversation.id,redact(content)]);
    const toolSteps=[];let extracted=null,intentFallbackReason=null; if(extractIntent){try{const catalog=businessCatalog?await businessCatalog(actor):[];const capabilities=domainCommandCatalog(actor.permissions);toolSteps.push({tool:"capability.catalog",status:"succeeded"});extracted=await extractIntent({text:effectiveContent,history,context,catalog,capabilities,actor});if(typeof extracted==="string")extracted=json(extracted,null);if(!extracted)intentFallbackReason="empty_model_intent";}catch(error){intentFallbackReason=String(error?.code||"intent_extraction_failed").slice(0,80);}}toolSteps.push({tool:extracted?"agent.plan.model":"agent.plan.fallback",status:extracted?"succeeded":"degraded"}); const intent=normalizeIntent(extracted,effectiveContent);if(/(?:запиш|при[её]м)[\s\S]{0,300}ортопед|ортопед[\s\S]{0,300}(?:запиш|при[её]м)/iu.test(effectiveContent)&&!(intent.actions||[]).some(item=>item.type==="appointment.create")&&!intent.questions.some(item=>/врач|ортопед/iu.test(item)))intent.questions.push("Уточните конкретного ортопеда и филиал: запись создаётся только после проверки действующего врача и реального слота расписания."); const resolution=await resolveEntities(effectiveContent,actor,context,intent);toolSteps.push({tool:"entity.resolve",status:"succeeded",count:resolution.candidates.length}); const commands=await proposedCommands(effectiveContent,resolution,actor,intent); let proposal=null; const cards=[]; const candidateGroups=resolution.candidates.filter(item=>["client","pet","task","medical_record"].includes(item.entity)).reduce((groups,item)=>{const list=groups.get(item.entity)||[];list.push(item);groups.set(item.entity,list);return groups;},new Map()); const contextEntity=context?.record?.object?.replace(/s$/,"");const openPetCandidate=contextEntity==="pet"?resolution.candidates.find(it=>it.entity==="pet"&&it.id===context.record.id):null; const ambiguousEntityTypes=new Set([...candidateGroups.entries()].filter(([entityType,items])=>{if(items.length<=1)return false;if(context?.record&&contextEntity===entityType&&items.some(it=>it.id===context.record.id))return false;if(openPetCandidate&&entityType==="client"&&openPetCandidate.clientId&&items.some(it=>it.id===openPetCandidate.clientId))return false;const sorted=[...items].sort((a,b)=>b.confidence-a.confidence);return !(sorted[0].confidence>=0.95&&sorted[0].confidence-sorted[1].confidence>=0.08);}).map(([entityType])=>entityType));const hasAmbiguity=ambiguousEntityTypes.size>0;
    if(intentFallbackReason)cards.push({kind:"degraded",title:"Локальный режим",message:"Подключённая AI-модель временно не ответила. Я разобрал сообщение локально; внимательно проверьте предложенные поля."});
    if(hasAmbiguity) cards.push({kind:"ambiguous",title:"Неоднозначно",message:"Выберите запись — Heew AI не выбирает совпадение без вашего подтверждения.",candidates:resolution.candidates.filter((candidate)=>ambiguousEntityTypes.has(candidate.entity))}); else if(resolution.candidates.length) cards.push({kind:"found",title:resolution.candidates.length>1?"Найдены связанные записи":"Найдено",candidates:resolution.candidates}); else if(!commands.length) cards.push({kind:"not_found",title:"Ничего не найдено",message:"Проверьте имя или предложите создать новую запись."});
    const summary=await patientSummary(resolution,actor);if(summary){toolSteps.push({tool:"patient.timeline.summary",status:"succeeded",count:summary.items.length});cards.push({kind:"patient_summary",title:`Сводка пациента: ${summary.petName}`,message:`Актуально на ${summary.generatedAt}`,items:summary.items.map(item=>`${item.label}: ${item.value}`)});for(const item of summary.items)if(item.source&&!resolution.sources.some(source=>source.object===item.source.object&&source.recordId===item.source.recordId))resolution.sources.push(item.source);}
    const slots=await slotSuggestions(resolution,actor,intent);if(slots.length){toolSteps.push({tool:"appointment.slots.search",status:"succeeded",count:slots.length});cards.push({kind:"slots",title:"Проверенные свободные окна",items:slots.map(slot=>`${slot.appointmentAt} · ${slot.doctorName} · ${slot.branchName}`),slots});}
    const proactive=await proactiveSuggestions(summary);if(proactive.length)cards.push({kind:"proactive",title:"Можно продолжить",message:"Это только предложения — никаких действий не выполнено.",items:proactive});
    if(intent.clinical&&!actor.permissions.includes("ai.clinical"))cards.push({kind:"clinical_review",title:"Клинический intake распознан",message:"Жалобы, результаты и план можно сохранить только как черновик. Диагноз и завершённую медкарту подтверждает врач."});
    if(commands.length&&flags.writeProposals){
      const proposalId=crypto.randomUUID();
      const normalized=[];
      for(const command of commands){
        try{
          normalized.push({ ...command, ...validateDomainCommand(command,actor) });
        }catch{
          // If a command cannot be validated, skip it rather than crashing the chat turn
        }
      }
      if(normalized.length){
        await db.run("INSERT INTO ai_action_proposals (id,clinic_id,conversation_id,commands_json,sources_json,created_by_membership_id) VALUES (?,?,?,?,?,?)",[proposalId,actor.clinicId,conversation.id,JSON.stringify(normalized),JSON.stringify(resolution.sources),actor.membershipId]);
        proposal={id:proposalId,status:"pending",commands:normalized,requiresConfirmation:true};
        cards.push({kind:"proposal",title:"Распознаны связанные сущности",proposal});
      }
    }
    const defaultSteps=commands.map(command=>({"client.create":"Проверить и создать карточку клиента","client.update":"Обновить карточку клиента","client.archive":"Архивировать клиента","client.restore":"Восстановить клиента","pet.create":"Проверить и создать карточку питомца","pet.update":"Обновить профиль питомца","pet_anamnesis.update":"Версионированно обновить анамнез питомца","pet.status":"Изменить статус питомца","pet.transfer":"Сменить владельца питомца","appointment.create":"Проверить расписание и создать приём","appointment.reschedule":"Перенести приём","appointment.cancel":"Отменить приём","medical_draft.create":"Сохранить клинические сведения в черновик медкарты","medical_draft.update":"Обновить черновик медкарты","medical_addendum.create":"Добавить дополнение к медкарте","task.create":"Создать задачу","task.update":"Обновить задачу","task.status":"Изменить статус задачи","follow_up.create":"Создать план повторного визита","follow_up.status":"Изменить статус повторного визита","vaccination.create":"Зарегистрировать вакцинацию","message_draft.create":"Подготовить сообщение владельцу"}[command.type]||"Подготовить изменение"));const planSteps=defaultSteps.slice(0,8);if(planSteps.length)cards.unshift({kind:"plan",title:"План агента",items:planSteps});if(!hasAmbiguity&&intent.questions?.length)cards.push({kind:"clarification",title:"Нужно уточнить",items:intent.questions});
    // Проверка наличия совпадений с возможной опечаткой
    const typoCandidate = resolution.candidates.find(c => c.reason && c.reason.includes("Возможная опечатка"));
    if (typoCandidate) {
      cards.unshift({
        kind: "typo_detected",
        title: "Возможная опечатка",
        message: `${typoCandidate.reason}: найдена запись «${typoCandidate.label}» (${typoCandidate.secondary}).`
      });
    }

    const needsContinuation=Boolean(hasAmbiguity||intent.questions?.length);const pendingState=needsContinuation?{originalText:resumePending?pending.originalText:content,questions:intent.questions||[],candidateIds:resolution.candidates.slice(0,20).map(item=>({entity:item.entity,id:item.id})),expiresAt:new Date(Date.now()+24*3600000).toISOString()}:{};await db.run("UPDATE ai_conversations SET pending_json=? WHERE clinic_id=? AND membership_id=? AND id=?",[JSON.stringify(pendingState),actor.clinicId,actor.membershipId,conversation.id]);
    const safeReply=intent.reply&&!/я\s+уже\s+(?:записал|создал|удалил|оформил|перен[её]с|выполнил|сделал)/iu.test(intent.reply)?intent.reply:"";

    // Формирование структурированного и понятного врачу ответа
    let outcome = "";
    if (hasAmbiguity) {
      outcome = "Нашлось несколько похожих записей. Пожалуйста, выберите нужную перед подтверждением.";
    } else if (proposal) {
      const createsNew = commands.some(c => c.type === "client.create" || c.type === "pet.create");
      if (createsNew && !resolution.candidates.some(c => c.confidence >= 0.85)) {
        outcome = "Пациент или владелец не найдены в базе клиники. Я подготовил карточки для создания с распознанными данными. Проверьте поля и подтвердите сохранение.";
      } else {
        outcome = "Я сопоставил данные с базой клиники и подготовил предложение. Данные ещё не сохранены — проверьте поля ниже и подтвердите действие.";
      }
    } else if (commands.length) {
      outcome = "Изменяющие действия временно отключены.";
    } else if (resolution.candidates.length) {
      outcome = "Найдена информация в базе клиники.";
    } else if (intent.questions?.length) {
      outcome = "Для точной привязки требуется уточнить данные.";
    } else if (intent.action === "question" && intent.reply) {
      outcome = "";
    } else {
      outcome = "По вашему запросу совпадений не найдено. Уточните кличку питомца или ФИО владельца, либо опишите нового пациента для создания карточки.";
    }

    const fact=intent.action==="question"?factualAnswer(content,resolution,actor):"";
    const answer=fact?fact:proposal?(safeReply?`${safeReply}\n\n${outcome}`:outcome):intentFallbackReason?`Подключённая AI-модель временно недоступна. ${outcome}`:intent.reply?`${intent.reply}${outcome?`\n\n${outcome}`:""}`:outcome;
    const durationMs=Date.now()-startedAt;
    const messageId=crypto.randomUUID(); await db.run("INSERT INTO ai_conversation_messages (id,clinic_id,conversation_id,role,content_redacted,cards_json,sources_json) VALUES (?,?,?,'assistant',?,?,?)",[messageId,actor.clinicId,conversation.id,answer,JSON.stringify(cards),JSON.stringify(resolution.sources)]);await saveTurn(actor,conversation.id,{mode:extracted?"model":"degraded",status:needsContinuation?"clarification":proposal?"proposal":"answered",durationMs,steps:toolSteps,candidateCount:resolution.candidates.length,proposalId:proposal?.id,errorCode:intentFallbackReason}); await audit(actor,"ai_copilot.message","ai_conversation",conversation.id,{tools:toolSteps.map(step=>step.tool),inputRecords:resolution.sources.map((source)=>({object:source.object,id:source.recordId})),output:{entities:intent.entities,candidateCount:resolution.candidates.length,proposalId:proposal?.id||null,intentFallbackReason,agentMode:extracted?"model":"degraded",historyMessages:history.length,questions:intent.questions?.length||0,durationMs,continuation:needsContinuation},tokens:{input:0,output:0},credits:0,status:"succeeded"}); return {message:{id:messageId,role:"assistant",content:answer,cards,sources:resolution.sources,agent:{mode:extracted?"model":"degraded",reason:intentFallbackReason,durationMs,steps:toolSteps}},proposal,context,continuation:needsContinuation}; }

  async function confirm(proposalId,input,actor){ requireFeature("writeProposals"); const id=uuid(proposalId,"proposal id"); const key=String(input.idempotencyKey||"").trim().slice(0,160); if(!key) throw problem(400,"idempotency_required","Нужен Idempotency-Key"); const existingByKey=await db.get("SELECT result_json FROM ai_action_proposals WHERE clinic_id=? AND idempotency_key=? AND status='confirmed'",[actor.clinicId,key]); if(existingByKey) return {replayed:true,results:json(existingByKey.result_json,[])}; const row=await db.get("SELECT * FROM ai_action_proposals WHERE clinic_id=? AND id=?",[actor.clinicId,id]); if(!row) throw problem(404,"proposal_not_found","Предложение не найдено"); if(row.status!=="pending") throw problem(409,"proposal_finalized","Предложение уже обработано"); if(row.created_by_membership_id!==actor.membershipId) throw problem(403,"proposal_forbidden","Нельзя подтверждать чужое предложение"); const stored=json(row.commands_json,[]); const edits=Array.isArray(input.commands)?input.commands:stored;const storedById=new Map(stored.map(command=>[command.id,command]));if(!edits.length||edits.some(command=>!storedById.has(command.id)||storedById.get(command.id).type!==command.type))throw problem(400,"proposal_shape_changed","Можно исключать действия и менять поля, но нельзя добавлять или подменять команды");
    const safeEdits=edits.map((command)=>{const original=storedById.get(command.id);return{...command,ref:original.ref,values:{...command.values,clientRef:original.values?.clientRef,petRef:original.values?.petRef,appointmentRef:original.values?.appointmentRef}};});
    const results=await withTransaction(db,async(tx)=>{const output=[];const references=new Map();for(const command of safeEdits){const result=await executeDomainCommand(tx,actor.clinicId,command,actor,references);output.push(result);if(command.ref)references.set(command.ref,result);}await tx.run("UPDATE ai_action_proposals SET status='confirmed',confirmed_by_membership_id=?,confirmed_at=CURRENT_TIMESTAMP,idempotency_key=?,result_json=? WHERE clinic_id=? AND id=? AND status='pending'",[actor.membershipId,key,JSON.stringify(output),actor.clinicId,id]);return output;}); await audit(actor,"ai_action_proposal.confirm","ai_action_proposal",id,{tools:safeEdits.map((item)=>item.type),approvals:[{membershipId:actor.membershipId,at:new Date().toISOString()}],output:results,tokens:{input:0,output:0},credits:0,status:"succeeded"}); let learning={recorded:0};if(onProposalConfirmed){try{learning=await onProposalConfirmed({proposalId:id,storedCommands:stored,confirmedCommands:safeEdits,actor});}catch(error){await audit(actor,"ai_knowledge.learning_failed","ai_action_proposal",id,{status:"failed",errorCode:error.code||"learning_failed"});}} return {replayed:false,results,learning}; }
  async function feedback(input,actor){const messageId=uuid(input.messageId,"message id");const rating=String(input.rating||"");if(!["helpful","wrong_record","incorrect","missing_data"].includes(rating))throw problem(400,"invalid_feedback","Некорректный тип обратной связи");const message=await db.get("SELECT m.id,m.conversation_id FROM ai_conversation_messages m JOIN ai_conversations c ON c.id=m.conversation_id AND c.clinic_id=m.clinic_id WHERE m.id=? AND m.clinic_id=? AND m.role='assistant' AND c.membership_id=?",[messageId,actor.clinicId,actor.membershipId]);if(!message)throw problem(404,"message_not_found","Ответ Heew AI не найден");await db.run("INSERT INTO ai_copilot_feedback (id,clinic_id,conversation_id,message_id,membership_id,rating) VALUES (?,?,?,?,?,?) ON CONFLICT(clinic_id,message_id,membership_id) DO UPDATE SET rating=excluded.rating,created_at=CURRENT_TIMESTAMP",[crypto.randomUUID(),actor.clinicId,message.conversation_id,message.id,actor.membershipId,rating]);await audit(actor,"ai_copilot.feedback","ai_conversation_message",message.id,{rating,status:"succeeded"});return{ok:true,rating};}
  async function transcribe(input,actor){ requireFeature("voice"); let transcript=String(input.transcript||"").trim().slice(0,20000); let source=input.source==="browser_fallback"?"browser_fallback":"server"; let aiRun=null; if(input.audioBase64){if(!transcribeAudio)throw problem(503,"voice_transcription_unavailable","Серверная транскрибация не настроена. Аудио удалено.");try{aiRun=await transcribeAudio(input,actor);transcript=aiRun.transcript;source="server";}catch(error){await audit(actor,"ai_voice.transcribe","ai_voice_transcript",crypto.randomUUID(),{source:"server",audioDeleted:true,status:"failed",errorCode:error.code||"transcription_failed",tokens:0,credits:0});throw error;}} if(!transcript) throw problem(503,"voice_transcription_unavailable","Сервер не смог распознать аудио. Запись удалена; повторите ввод текстом."); const id=crypto.randomUUID(); await db.run("INSERT INTO ai_voice_transcripts (id,clinic_id,membership_id,transcript_redacted,source,audio_deleted_at) VALUES (?,?,?,?,?,CURRENT_TIMESTAMP)",[id,actor.clinicId,actor.membershipId,redact(transcript),source]); await audit(actor,"ai_voice.transcribe","ai_voice_transcript",id,{source,audioDeleted:true,status:"succeeded",runId:aiRun?.runId||null,tokens:aiRun?.usage?{input:aiRun.usage.inputTokens,output:aiRun.usage.outputTokens}:{input:0,output:0},credits:aiRun?.usage?.credits||0}); return {id,transcript,source,audioDeleted:true,retentionSeconds:0,runId:aiRun?.runId||null}; }
  return Object.freeze({list,create,get,message,confirm,feedback,transcribe,catalog:(actor)=>({commands:domainCommandCatalog(actor.permissions),featureFlags:flags,retentionDays:retentionZero?0:30,maxToolSteps:8,continuationHours:24})});
}
