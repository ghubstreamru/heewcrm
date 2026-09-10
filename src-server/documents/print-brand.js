// Heew Print — единый фирменный стиль печатных документов.
// Сдержанный клинический бренд: чёрный текст, белое поле, accent только структурно.
// Модуль не содержит секретов и данных клиники — только разметка и стили.
// Зеркало для редактора на фронте: src/lib/print-brand.ts (держите токены в синхроне).

export const PRINT_TOKENS = {
  ink: "#16181d",
  muted: "#6b7280",
  line: "#d4d4d8",
  surface: "#f4f5f7",
  success: "#15803d",
  warning: "#a16207",
  danger: "#b91c1c",
  accent: "#18181b",
  font: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
};

export function escapeHtml(value) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        character
      ],
  );
}

function normalizeAccent(value) {
  return /^#[0-9a-f]{6}$/i.test(String(value || ""))
    ? String(value)
    : PRINT_TOKENS.accent;
}

// Каталог переменных печатных форм: единый источник для пикера в редакторе
// и для подстановки на сервере. Ключи совпадают со словарём prepareClientDocument.
export const DOCUMENT_VARIABLES = [
  { key: "document.date", label: "Дата документа", category: "Документ", hint: "Текущая дата" },
  { key: "clinic.name", label: "Название клиники", category: "Клиника" },
  { key: "clinic.legal_name", label: "Юридическое название", category: "Клиника" },
  { key: "clinic.requisites", label: "Реквизиты одной строкой", category: "Клиника", hint: "Название, ИНН, КПП, ОГРН, адрес" },
  { key: "clinic.address", label: "Адрес клиники", category: "Клиника" },
  { key: "clinic.phone", label: "Телефон клиники", category: "Клиника" },
  { key: "clinic.email", label: "Email клиники", category: "Клиника" },
  { key: "clinic.website", label: "Сайт клиники", category: "Клиника" },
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
];

export function printCss(accentValue) {
  const accent = normalizeAccent(accentValue);
  const { ink, muted, line, surface, success, warning, danger, font } =
    PRINT_TOKENS;
  return `@page{size:A4;margin:20mm 16mm}*{box-sizing:border-box}html{-webkit-print-color-adjust:exact;print-color-adjust:exact}body{font:13.5px/1.6 ${font};color:${ink};margin:0;background:#fff}.heew-doc{max-width:180mm;margin:0 auto;padding-top:24px}@media print{.heew-doc{padding-top:0}}.heew-brand{display:flex;align-items:flex-start;gap:18px;border-bottom:2px solid ${accent};padding-bottom:14px;margin-bottom:24px}.heew-brand__logo{max-width:120px;max-height:64px;object-fit:contain;flex:none}.heew-brand__body{flex:1;min-width:0}.heew-brand__name{font-size:18px;font-weight:700;line-height:1.25;margin:0;color:${ink}}.heew-brand__sub{font-size:12px;color:${muted};margin-top:4px}.heew-brand__note{font-size:12px;color:${ink};margin-top:6px}.heew-content h1{font-size:19px;font-weight:700;color:${ink};line-height:1.35;margin:18px 0 10px}.heew-content h2{font-size:15px;font-weight:700;color:${ink};margin:22px 0 8px}.heew-content h3{font-size:13.5px;font-weight:600;color:${ink};margin:16px 0 6px}.heew-content p{margin:0 0 10px;line-height:1.6}.heew-content ul,.heew-content ol{margin:0 0 12px;padding-left:22px}.heew-content a{color:${accent};text-decoration:underline}.heew-content [style*="text-align: right"]{text-align:right}.heew-content [style*="text-align: center"]{text-align:center}.heew-content [style*="text-align: justify"]{text-align:justify}.heew-content [style*="text-align: left"]{text-align:left}.heew-content mark{background-color:#fef08a;border-radius:2px;padding:1px 3px;color:#854d0e}.heew-content blockquote{border-left:3px solid ${line};margin:12px 0;padding:4px 0 4px 14px;color:${muted};font-style:italic}.heew-content hr{border:none;border-top:1px solid ${line};margin:20px 0}.heew-content table{width:100%;border-collapse:collapse;margin:14px 0;font-size:12.5px;table-layout:fixed}.heew-content th{background:${surface};text-align:left;font-size:11px;text-transform:uppercase;letter-spacing:.03em;color:${muted};font-weight:600}.heew-content th,.heew-content td{border:1px solid ${line};padding:8px 10px;vertical-align:top;word-break:break-word}.heew-content td.num,.heew-content th.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}.heew-content tr.heew-total td{font-weight:700;background:${surface}}.heew-meta{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 28px;margin:0 0 20px}.heew-meta__item{display:flex;gap:12px;padding:6px 0;border-bottom:1px solid ${line}}.heew-meta__label{min-width:140px;max-width:180px;font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:${muted};padding-top:2px}.heew-meta__value{font-weight:500}.heew-badge{display:inline-block;border:1px solid ${line};border-radius:999px;padding:2px 8px;font-size:10.5px;color:${muted};white-space:nowrap}.heew-badge--success{color:${success};border-color:${success}66;background:${success}0d}.heew-badge--warning{color:${warning};border-color:${warning}66;background:${warning}0d}.heew-badge--danger{color:${danger};border-color:${danger}66;background:${danger}0d}.heew-note{border:1px solid ${line};border-left:3px solid ${accent};background:${surface};padding:10px 12px;font-size:12px;color:${muted};margin:0 0 14px}.heew-checklist{list-style:none;padding:0;margin:0 0 14px}.heew-checklist li{display:flex;gap:8px;margin-bottom:6px;align-items:flex-start}.heew-checklist li::before{content:"☐";font-size:14px;line-height:1.4;color:${accent}}.heew-signatures{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:32px;margin-top:36px}.heew-signatures--three{grid-template-columns:repeat(3,minmax(0,1fr))}.heew-signatures__label{font-size:11.5px;color:${muted};margin-bottom:28px}.heew-signatures__line{border-top:1px solid ${ink};height:0}.heew-signatures__caption{display:flex;justify-content:space-between;gap:10px;font-size:10.5px;color:${muted};margin-top:4px}.heew-footer{border-top:1px solid ${line};margin-top:36px;padding-top:8px;font-size:10.5px;color:${muted};display:flex;justify-content:space-between;gap:14px}.heew-footer__contacts{max-width:70%}`;
}

export function renderPrintDocument({ title, content, branding }) {
  const accent = normalizeAccent(branding?.accentColor);
  const legalName = branding?.legalName || branding?.clinicName || "";
  const legalAddress = branding?.legalAddress || "";
  const logo = branding?.logoDataUrl
    ? `<img class="heew-brand__logo" src="${escapeHtml(branding.logoDataUrl)}" alt="">`
    : "";
  const headerNote = branding?.headerText
    ? `<p class="heew-brand__note">${escapeHtml(branding.headerText)}</p>`
    : "";
  const footerContacts = escapeHtml(
    branding?.footerText ||
      [branding?.phone, branding?.email, branding?.website]
        .filter(Boolean)
        .join(" · "),
  );
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title><style>${printCss(accent)}</style></head><body><main class="heew-doc"><header class="heew-brand">${logo}<div class="heew-brand__body"><h1 class="heew-brand__name">${escapeHtml(legalName)}</h1>${legalAddress ? `<div class="heew-brand__sub">${escapeHtml(legalAddress)}</div>` : ""}${headerNote}</div></header><article class="heew-content">${content}</article><footer class="heew-footer"><span class="heew-footer__contacts">${footerContacts}</span><span>Heew</span></footer></main></body></html>`;
}