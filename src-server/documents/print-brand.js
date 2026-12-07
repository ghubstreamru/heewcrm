// Heew Print — единый фирменный стиль печатных документов.
// Поддерживает 3 пресета (clinical, official, compact), A4/A5, логотип, печать и факсимиле.
// Зеркало для редактора на фронте: src/lib/print-brand.ts (держите токены в синхроне).

export const PRINT_TOKENS = {
  ink: "#111318",
  secondary: "#525866",
  muted: "#6b7280",
  line: "#d4d7de",
  surface: "#f7f8fa",
  success: "#0f766e",
  warning: "#a16207",
  danger: "#b42318",
  accent: "#111318",
  fontSans:
    '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  fontSerif: 'Georgia, "Times New Roman", Times, serif',
};

export const PRINT_STYLE_PRESETS = new Set(["clinical", "official", "compact"]);
export const PRINT_PAPER_SIZES = new Set(["A4", "A5"]);

export function escapeHtml(value) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        character
      ],
  );
}

export function normalizeAccent(value) {
  return /^#[0-9a-f]{6}$/i.test(String(value || ""))
    ? String(value)
    : PRINT_TOKENS.accent;
}

export function normalizeStylePreset(value) {
  return PRINT_STYLE_PRESETS.has(String(value || ""))
    ? String(value)
    : "clinical";
}

export function normalizePaperSize(value) {
  return PRINT_PAPER_SIZES.has(String(value || "")) ? String(value) : "A4";
}

// Безопасные HTML-переменные, которые формируются строго на сервере с экранированием всех значений.
export const RAW_HTML_DOCUMENT_VARIABLES = new Set([
  "invoice.items_table",
  "invoice.payments_table",
  "clinic.stamp_signature",
]);

export const DOCUMENT_VARIABLES = [
  { key: "document.date", label: "Дата документа", category: "Документ", hint: "Текущая дата" },
  { key: "clinic.name", label: "Название клиники", category: "Клиника" },
  { key: "clinic.legal_name", label: "Юридическое название", category: "Клиника" },
  { key: "clinic.inn", label: "ИНН", category: "Клиника" },
  { key: "clinic.kpp", label: "КПП", category: "Клиника" },
  { key: "clinic.ogrn", label: "ОГРН / ОГРНИП", category: "Клиника" },
  { key: "clinic.requisites", label: "Реквизиты одной строкой", category: "Клиника", hint: "Название, ИНН, КПП, ОГРН, адрес" },
  { key: "clinic.bank_requisites", label: "Банковские реквизиты", category: "Клиника", hint: "Банк, БИК, р/с, к/с" },
  { key: "clinic.address", label: "Адрес клиники", category: "Клиника" },
  { key: "clinic.phone", label: "Телефон клиники", category: "Клиника" },
  { key: "clinic.email", label: "Email клиники", category: "Клиника" },
  { key: "clinic.website", label: "Сайт клиники", category: "Клиника" },
  { key: "clinic.director_title", label: "Должность руководителя", category: "Клиника" },
  { key: "clinic.director_name", label: "ФИО руководителя", category: "Клиника" },
  { key: "clinic.stamp_signature", label: "Блок печати и подписи", category: "Клиника", hint: "Подставляется если включено" },
  { key: "client.id", label: "Номер клиента", category: "Клиент" },
  { key: "client.full_name", label: "ФИО владельца", category: "Клиент" },
  { key: "client.phone", label: "Телефон владельца", category: "Клиент" },
  { key: "client.email", label: "Email владельца", category: "Клиент" },
  { key: "client.address", label: "Адрес владельца", category: "Клиент" },
  { key: "client.passport", label: "Паспортные данные", category: "Клиент" },
  { key: "pet.alias", label: "Кличка питомца", category: "Питомец" },
  { key: "pet.type", label: "Вид питомца", category: "Питомец" },
  { key: "pet.breed", label: "Порода", category: "Питомец" },
  { key: "pet.sex", label: "Пол", category: "Питомец" },
  { key: "pet.birthday", label: "Дата рождения", category: "Питомец" },
  { key: "invoice.id", label: "Номер счёта", category: "Счёт" },
  { key: "invoice.date", label: "Дата счёта", category: "Счёт" },
  { key: "invoice.due_date", label: "Срок оплаты", category: "Счёт" },
  { key: "invoice.status", label: "Статус счёта", category: "Счёт" },
  { key: "invoice.branch", label: "Филиал счёта", category: "Счёт" },
  { key: "invoice.doctor", label: "Врач", category: "Счёт" },
  { key: "invoice.amount", label: "Сумма счёта", category: "Счёт" },
  { key: "invoice.paid", label: "Оплачено", category: "Счёт" },
  { key: "invoice.debt", label: "Остаток к оплате", category: "Счёт" },
  { key: "invoice.amount_words", label: "Сумма прописью", category: "Счёт" },
  { key: "invoice.notes", label: "Комментарий к счёту", category: "Счёт" },
  { key: "invoice.items_table", label: "Таблица позиций счёта", category: "Счёт", hint: "Услуги, кол-во, цена, сумма" },
  { key: "invoice.payments_table", label: "Таблица оплат по счёту", category: "Счёт" },
  { key: "medical.date", label: "Дата приёма", category: "Медкарта" },
  { key: "medical.doctor", label: "Лечащий врач", category: "Медкарта" },
  { key: "medical.complaint", label: "Жалобы и анамнез", category: "Медкарта" },
  { key: "medical.description", label: "Результаты осмотра", category: "Медкарта" },
  { key: "medical.diagnosis", label: "Диагноз", category: "Медкарта" },
  { key: "medical.recommendation", label: "Назначения и рекомендации", category: "Медкарта" },
  { key: "medical.weight", label: "Вес", category: "Медкарта" },
  { key: "medical.temperature", label: "Температура", category: "Медкарта" },
  { key: "vaccination.date", label: "Дата вакцинации", category: "Вакцинация" },
  { key: "vaccination.vaccine", label: "Вакцина", category: "Вакцинация" },
  { key: "vaccination.batch", label: "Серия / партия", category: "Вакцинация" },
  { key: "vaccination.next_date", label: "Следующая ревакцинация", category: "Вакцинация" },
  { key: "vaccination.doctor", label: "Врач", category: "Вакцинация" },
];

export function amountToWordsRu(amount) {
  const num = Math.max(0, Number(amount) || 0);
  const rub = Math.floor(num);
  const kop = Math.round((num - rub) * 100);
  const unitsM = ["", "один", "два", "три", "четыре", "пять", "шесть", "семь", "восемь", "девять"];
  const unitsF = ["", "одна", "две", "три", "четыре", "пять", "шесть", "семь", "восемь", "девять"];
  const teens = ["десять", "одиннадцать", "двенадцать", "тринадцать", "четырнадцать", "пятнадцать", "шестнадцать", "семнадцать", "восемнадцать", "девятнадцать"];
  const tens = ["", "", "двадцать", "тридцать", "сорок", "пятьдесят", "шестьдесят", "семьдесят", "восемьдесят", "девяносто"];
  const hundreds = ["", "сто", "двести", "триста", "четыреста", "пятьсот", "шестьсот", "семьсот", "восемьсот", "девятьсот"];
  const morph = (n, f1, f2, f5) => {
    const m100 = n % 100;
    const m10 = n % 10;
    if (m100 >= 11 && m100 <= 19) return f5;
    if (m10 === 1) return f1;
    if (m10 >= 2 && m10 <= 4) return f2;
    return f5;
  };
  const triad = (n, female) => {
    const h = Math.floor(n / 100);
    const t = Math.floor((n % 100) / 10);
    const u = n % 10;
    const parts = [];
    if (h) parts.push(hundreds[h]);
    if (t === 1) parts.push(teens[u]);
    else {
      if (t > 1) parts.push(tens[t]);
      if (u) parts.push((female ? unitsF : unitsM)[u]);
    }
    return parts.join(" ");
  };
  const words = [];
  if (rub === 0) words.push("ноль");
  else {
    const millions = Math.floor(rub / 1_000_000);
    const thousands = Math.floor((rub % 1_000_000) / 1_000);
    const rest = rub % 1_000;
    if (millions) words.push(`${triad(millions, false)} ${morph(millions, "миллион", "миллиона", "миллионов")}`);
    if (thousands) words.push(`${triad(thousands, true)} ${morph(thousands, "тысяча", "тысячи", "тысяч")}`);
    if (rest) words.push(triad(rest, false));
  }
  const rubWord = morph(rub, "рубль", "рубля", "рублей");
  const kopStr = String(kop).padStart(2, "0");
  const kopWord = morph(kop, "копейка", "копейки", "копеек");
  const sentence = `${words.join(" ")} ${rubWord} ${kopStr} ${kopWord}`;
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
}

export function buildStampSignatureHtml({ stampDataUrl, signatureDataUrl, showStamp = true }) {
  if (!showStamp) return "";
  const parts = [];
  if (signatureDataUrl) {
    parts.push(`<img class="heew-sign-img" src="${escapeHtml(signatureDataUrl)}" alt="">`);
  }
  if (stampDataUrl) {
    parts.push(`<img class="heew-stamp-img" src="${escapeHtml(stampDataUrl)}" alt="">`);
  }
  return parts.join("");
}

export function printCss(accentValue, options = {}) {
  const accent = normalizeAccent(accentValue);
  const preset = normalizeStylePreset(options.stylePreset);
  const paper = normalizePaperSize(options.paperSize);
  const { ink, secondary, muted, line, surface, success, warning, danger, fontSans, fontSerif } =
    PRINT_TOKENS;
  const margin = preset === "compact" ? "11mm" : "16mm";
  const maxWidth = paper === "A5" ? "126mm" : preset === "compact" ? "188mm" : "178mm";
  const baseFont = preset === "official" ? fontSerif : fontSans;
  const fontSize = preset === "compact" ? "12.5px" : "13.5px";
  const brandBorder = preset === "official" ? `3px double ${accent}` : `2px solid ${accent}`;
  const headingWeight = preset === "official" ? "700" : "600";
  const cellPad = preset === "compact" ? "5px 8px" : "8px 10px";

  return `@page{size:${paper};margin:${margin}}
*{box-sizing:border-box}
html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font:${fontSize}/1.52 ${baseFont};color:${ink};margin:0;background:#fff}
.heew-doc{max-width:${maxWidth};margin:0 auto}
.heew-brand{display:flex;align-items:flex-start;justify-content:space-between;gap:18px;border-bottom:${brandBorder};padding-bottom:12px;margin-bottom:20px}
.heew-brand__left{display:flex;align-items:flex-start;gap:14px;min-width:0;flex:1}
.heew-brand__logo{max-width:110px;max-height:58px;object-fit:contain;flex:none}
.heew-brand__body{flex:1;min-width:0}
.heew-brand__name{font-size:17px;font-weight:700;line-height:1.25;margin:0;color:${ink}}
.heew-brand__sub{font-size:12px;color:${secondary};margin-top:3px}
.heew-brand__contacts{text-align:right;font-size:11.5px;color:${muted};line-height:1.45;flex:none;max-width:42%}
.heew-brand__note{font-size:12px;color:${secondary};margin:6px 0 0}
.heew-content h1{font-size:${preset === "compact" ? "18px" : "20px"};font-weight:${headingWeight};color:${accent};line-height:1.28;margin:0 0 14px;letter-spacing:-0.015em}
.heew-content h2{font-size:14.5px;font-weight:600;color:${ink};margin:20px 0 8px}
.heew-content h3{font-size:13.5px;font-weight:600;color:${ink};margin:14px 0 6px}
.heew-content p{margin:0 0 10px}
.heew-content ul,.heew-content ol{margin:0 0 12px;padding-left:20px}
.heew-content li{margin-bottom:4px}
.heew-content a{color:${accent}}
.heew-meta{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 24px;margin:0 0 18px}
.heew-meta__item{display:flex;gap:10px;padding:6px 0;border-bottom:1px solid ${line}}
.heew-meta__label{min-width:118px;max-width:140px;font-size:10.5px;text-transform:uppercase;letter-spacing:.04em;color:${muted};padding-top:2px;flex:none}
.heew-meta__value{font-weight:500;color:${ink};min-width:0}
.heew-content table{width:100%;border-collapse:collapse;margin:0 0 14px;font-size:${preset === "compact" ? "12px" : "12.5px"}}
.heew-content th{background:${surface};text-align:left;font-size:10.5px;text-transform:uppercase;letter-spacing:.03em;color:${muted};font-weight:600}
.heew-content th,.heew-content td{border:1px solid ${line};padding:${cellPad};vertical-align:top}
.heew-content td.num,.heew-content th.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.heew-content tr.heew-total td{font-weight:700;background:${surface};color:${ink}}
.heew-badge{display:inline-block;border:1px solid ${line};border-radius:999px;padding:2px 8px;font-size:11px;color:${muted};white-space:nowrap}
.heew-badge--success{color:${success};border-color:${success}66;background:${success}0d}
.heew-badge--warning{color:${warning};border-color:${warning}66;background:${warning}0d}
.heew-badge--danger{color:${danger};border-color:${danger}66;background:${danger}0d}
.heew-note{border:1px solid ${line};border-left:3px solid ${accent};background:${surface};padding:10px 12px;font-size:12.5px;color:${secondary};margin:0 0 14px}
.heew-checklist{list-style:none;padding:0;margin:0 0 14px}
.heew-checklist li{display:flex;gap:8px;margin-bottom:6px;align-items:flex-start}
.heew-checklist li::before{content:"☐";font-size:14px;line-height:1.35;color:${accent}}
.heew-signatures{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:32px;margin-top:30px;page-break-inside:avoid}
.heew-signatures--three{grid-template-columns:repeat(3,minmax(0,1fr))}
.heew-signatures__label{font-size:11.5px;color:${muted};margin-bottom:6px}
.heew-signatures__slot{position:relative;height:46px;display:flex;align-items:flex-end;gap:10px}
.heew-sign-img{max-height:42px;max-width:130px;object-fit:contain;position:relative;z-index:2;mix-blend-mode:multiply}
.heew-stamp-img{max-height:68px;max-width:68px;object-fit:contain;position:absolute;right:8px;bottom:-12px;opacity:.88;z-index:1;mix-blend-mode:multiply}
.heew-signatures__line{border-top:1px solid ${ink};height:0}
.heew-signatures__caption{display:flex;justify-content:space-between;gap:10px;font-size:10.5px;color:${muted};margin-top:5px}
.heew-footer{border-top:1px solid ${line};margin-top:28px;padding-top:8px;font-size:10.5px;color:${muted};display:flex;justify-content:space-between;gap:16px}
.heew-footer__contacts{max-width:75%}`;
}

export function renderPrintDocument({ title, content, branding }) {
  const accent = normalizeAccent(branding?.accentColor);
  const stylePreset = normalizeStylePreset(branding?.stylePreset);
  const paperSize = normalizePaperSize(branding?.paperSize);
  const legalName = branding?.legalName || branding?.clinicName || "";
  const legalAddress = branding?.legalAddress || "";
  const logo = branding?.logoDataUrl
    ? `<img class="heew-brand__logo" src="${escapeHtml(branding.logoDataUrl)}" alt="">`
    : "";
  const headerNote = branding?.headerText
    ? `<p class="heew-brand__note">${escapeHtml(branding.headerText)}</p>`
    : "";
  const contactLines = [branding?.phone, branding?.email, branding?.website]
    .filter(Boolean)
    .map((line) => `<div>${escapeHtml(line)}</div>`)
    .join("");
  const footerContacts = escapeHtml(
    branding?.footerText ||
      [
        legalName,
        branding?.inn && `ИНН ${branding.inn}`,
        branding?.phone,
        branding?.website,
      ]
        .filter(Boolean)
        .join(" · "),
  );
  const showFooterBrand = branding?.showFooterBrand !== false;
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title><style>${printCss(accent, { stylePreset, paperSize })}</style></head><body><main class="heew-doc"><header class="heew-brand"><div class="heew-brand__left">${logo}<div class="heew-brand__body"><h1 class="heew-brand__name">${escapeHtml(legalName)}</h1>${legalAddress ? `<div class="heew-brand__sub">${escapeHtml(legalAddress)}</div>` : ""}${headerNote}</div></div>${contactLines ? `<div class="heew-brand__contacts">${contactLines}</div>` : ""}</header><article class="heew-content">${content}</article><footer class="heew-footer"><span class="heew-footer__contacts">${footerContacts}</span>${showFooterBrand ? "<span>Heew CRM</span>" : ""}</footer></main></body></html>`;
}
