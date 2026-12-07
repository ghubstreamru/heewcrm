// Heew Print — фронтенд-зеркало единого фирменного стиля печатных документов.
// Используется редактором печатных форм для живого предпросмотра A4/A5.
// Зеркало серверного модуля: src-server/documents/print-brand.js.

export const printTokens = {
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

export type PrintStylePreset = "clinical" | "official" | "compact";
export type PrintPaperSize = "A4" | "A5";

export interface PrintBranding {
  accentColor?: string;
  logoDataUrl?: string;
  legalName?: string;
  inn?: string;
  kpp?: string;
  ogrn?: string;
  legalAddress?: string;
  phone?: string;
  email?: string;
  website?: string;
  bankName?: string;
  bik?: string;
  settlementAccount?: string;
  correspondentAccount?: string;
  directorName?: string;
  directorTitle?: string;
  stampDataUrl?: string;
  signatureDataUrl?: string;
  stylePreset?: PrintStylePreset;
  paperSize?: PrintPaperSize;
  showStamp?: boolean;
  showFooterBrand?: boolean;
  headerText?: string;
  footerText?: string;
}

function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (ch) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        ch
      ] || ch,
  );
}

function normalizeAccent(value?: string): string {
  return /^#[0-9a-f]{6}$/i.test(String(value || ""))
    ? String(value)
    : printTokens.accent;
}

export function printCss(
  accentValue?: string,
  options?: { stylePreset?: PrintStylePreset; paperSize?: PrintPaperSize },
): string {
  const accent = normalizeAccent(accentValue);
  const preset: PrintStylePreset =
    options?.stylePreset === "official" || options?.stylePreset === "compact"
      ? options.stylePreset
      : "clinical";
  const paper: PrintPaperSize = options?.paperSize === "A5" ? "A5" : "A4";
  const {
    ink,
    secondary,
    muted,
    line,
    surface,
    success,
    warning,
    danger,
    fontSans,
    fontSerif,
  } = printTokens;
  const margin = preset === "compact" ? "11mm" : "16mm";
  const maxWidth =
    paper === "A5" ? "126mm" : preset === "compact" ? "188mm" : "178mm";
  const baseFont = preset === "official" ? fontSerif : fontSans;
  const fontSize = preset === "compact" ? "12.5px" : "13.5px";
  const brandBorder =
    preset === "official" ? `3px double ${accent}` : `2px solid ${accent}`;
  const headingWeight = preset === "official" ? "700" : "600";
  const cellPad = preset === "compact" ? "5px 8px" : "8px 10px";

  return `@page{size:${paper};margin:${margin}}
*{box-sizing:border-box}
html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font:${fontSize}/1.52 ${baseFont};color:${ink};margin:0;background:#fff;padding:18px}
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

export function applySamplePreviewVariables(
  contentHtml: string,
  branding: PrintBranding,
): string {
  const legalName = branding.legalName || 'ООО «Ветеринарный центр Айболит»';
  const legalAddress =
    branding.legalAddress || "г. Москва, ул. Тверская, д. 14, стр. 1";
  const requisites = [
    legalName,
    branding.inn ? `ИНН ${branding.inn}` : "ИНН 7707123456",
    branding.kpp ? `КПП ${branding.kpp}` : "КПП 770701001",
    branding.ogrn ? `ОГРН ${branding.ogrn}` : "ОГРН 1187746000001",
    legalAddress,
  ]
    .filter(Boolean)
    .join(", ");
  const bankRequisites = [
    branding.bankName ? `Банк: ${branding.bankName}` : "АО «ТБанк»",
    branding.bik ? `БИК ${branding.bik}` : "БИК 044525974",
    branding.settlementAccount
      ? `р/с ${branding.settlementAccount}`
      : "р/с 40702810910000001234",
    branding.correspondentAccount
      ? `к/с ${branding.correspondentAccount}`
      : "к/с 30101810145250000974",
  ]
    .filter(Boolean)
    .join(", ");

  const stampHtml =
    branding.showStamp !== false
      ? [
          branding.signatureDataUrl
            ? `<img class="heew-sign-img" src="${escapeHtml(branding.signatureDataUrl)}" alt="">`
            : "",
          branding.stampDataUrl
            ? `<img class="heew-stamp-img" src="${escapeHtml(branding.stampDataUrl)}" alt="">`
            : "",
        ].join("")
      : "";

  const sampleItemsTable = `<table><thead><tr><th>№</th><th>Наименование услуги / позиции</th><th class="num">Кол-во</th><th class="num">Цена</th><th class="num">Сумма</th></tr></thead><tbody><tr><td>1</td><td>Первичный приём терапевта</td><td class="num">1</td><td class="num">2 200 ₽</td><td class="num">2 200 ₽</td></tr><tr><td>2</td><td>УЗИ брюшной полости</td><td class="num">1</td><td class="num">3 200 ₽</td><td class="num">3 200 ₽</td></tr><tr><td>3</td><td>Биохимический анализ крови расширенный</td><td class="num">1</td><td class="num">2 200 ₽</td><td class="num">2 200 ₽</td></tr><tr class="heew-total"><td colspan="4" class="num">Итого</td><td class="num">7 600 ₽</td></tr></tbody></table>`;
  const samplePaymentsTable = `<h3>История оплат</h3><table><thead><tr><th>Дата</th><th>Способ оплаты</th><th class="num">Сумма</th></tr></thead><tbody><tr><td>30.11.2026, 10:00</td><td>Наличные</td><td class="num">3 000 ₽</td></tr></tbody></table>`;

  const rawKeys = new Set([
    "invoice.items_table",
    "invoice.payments_table",
    "clinic.stamp_signature",
  ]);
  const vars: Record<string, string> = {
    "document.date": new Intl.DateTimeFormat("ru-RU").format(new Date()),
    "clinic.name": legalName,
    "clinic.legal_name": legalName,
    "clinic.inn": branding.inn || "7707123456",
    "clinic.kpp": branding.kpp || "770701001",
    "clinic.ogrn": branding.ogrn || "1187746000001",
    "clinic.requisites": requisites,
    "clinic.bank_requisites": bankRequisites,
    "clinic.address": legalAddress,
    "clinic.phone": branding.phone || "+7 (495) 123-45-67",
    "clinic.email": branding.email || "clinic@ibolit.ru",
    "clinic.website": branding.website || "https://ibolit.ru",
    "clinic.director_title": branding.directorTitle || "Главный врач",
    "clinic.director_name": branding.directorName || "Смирнова А. В.",
    "clinic.stamp_signature": stampHtml,
    "client.id": "2",
    "client.full_name": "Серов Антон Игоревич",
    "client.phone": "+7 (916) 555-01-42",
    "client.email": "serov@example.ru",
    "client.address": "г. Москва, ул. Покровка, д. 22, кв. 15",
    "client.passport": "45 14 678901, выдан ОУФМС г. Москвы",
    "pet.alias": "Ричи",
    "pet.type": "Собака",
    "pet.breed": "Вельш-корги пемброк",
    "pet.sex": "Самец",
    "pet.birthday": "14.05.2022",
    "invoice.id": "2",
    "invoice.date": "30.11.2026",
    "invoice.due_date": "07.12.2026",
    "invoice.status": "Частично оплачен",
    "invoice.branch": "Айболит Центр",
    "invoice.doctor": "Иван Кузнецов",
    "invoice.amount": "7 600 ₽",
    "invoice.paid": "3 000 ₽",
    "invoice.debt": "4 600 ₽",
    "invoice.amount_words": "Семь тысяч шестьсот рублей 00 копеек",
    "invoice.notes": "Рекомендован повторный осмотр через 7 дней.",
    "invoice.items_table": sampleItemsTable,
    "invoice.payments_table": samplePaymentsTable,
    "medical.date": "30.11.2026",
    "medical.doctor": "Анна Смирнова",
    "medical.complaint": "Снижение аппетита в течение 2 дней, однократная рвота.",
    "medical.description": "Слизистые розовые, живот мягкий, болезненность в эпигастрии.",
    "medical.diagnosis": "Острый гастрит (предварительный)",
    "medical.recommendation": "Щадящая диета 5 дней, Омез 10 мг 1 раз в день, контроль через 7 дней.",
    "medical.weight": "12.4 кг",
    "medical.temperature": "38.6 °C",
    "vaccination.date": "25.11.2026",
    "vaccination.vaccine": "Нобивак DHPPi + RL",
    "vaccination.batch": "A248B01",
    "vaccination.next_date": "25.11.2027",
    "vaccination.doctor": "Анна Смирнова",
  };

  return String(contentHtml || "").replace(
    /\{\{\s*([a-z0-9_.]+)\s*\}\}/gi,
    (_, key: string) => {
      const val = vars[key];
      if (val === undefined) return "";
      return rawKeys.has(key) ? val : escapeHtml(val);
    },
  );
}

export function renderPrintDocumentHtml({
  title,
  content,
  branding,
  withSampleData = false,
}: {
  title: string;
  content: string;
  branding: PrintBranding;
  withSampleData?: boolean;
}): string {
  const accent = normalizeAccent(branding.accentColor);
  const legalName = branding.legalName || "Название клиники";
  const legalAddress = branding.legalAddress || "";
  const logo = branding.logoDataUrl
    ? `<img class="heew-brand__logo" src="${escapeHtml(branding.logoDataUrl)}" alt="">`
    : "";
  const headerNote = branding.headerText
    ? `<p class="heew-brand__note">${escapeHtml(branding.headerText)}</p>`
    : "";
  const contactLines = [branding.phone, branding.email, branding.website]
    .filter(Boolean)
    .map((line) => `<div>${escapeHtml(line)}</div>`)
    .join("");
  const footerContacts = escapeHtml(
    branding.footerText ||
      [
        legalName,
        branding.inn && `ИНН ${branding.inn}`,
        branding.phone,
        branding.website,
      ]
        .filter(Boolean)
        .join(" · "),
  );
  const bodyContent = withSampleData
    ? applySamplePreviewVariables(content, branding)
    : content;
  const showFooterBrand = branding.showFooterBrand !== false;

  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title><style>${printCss(accent, { stylePreset: branding.stylePreset, paperSize: branding.paperSize })}</style></head><body><main class="heew-doc"><header class="heew-brand"><div class="heew-brand__left">${logo}<div class="heew-brand__body"><h1 class="heew-brand__name">${escapeHtml(legalName)}</h1>${legalAddress ? `<div class="heew-brand__sub">${escapeHtml(legalAddress)}</div>` : ""}${headerNote}</div></div>${contactLines ? `<div class="heew-brand__contacts">${contactLines}</div>` : ""}</header><article class="heew-content">${bodyContent}</article><footer class="heew-footer"><span class="heew-footer__contacts">${footerContacts}</span>${showFooterBrand ? "<span>Heew CRM</span>" : ""}</footer></main></body></html>`;
}
