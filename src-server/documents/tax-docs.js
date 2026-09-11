import { fileURLToPath } from "node:url";
import PDFDocument from "pdfkit";
import { getOfferContractText } from "./offer-text.js";


const PDF_FONT = fileURLToPath(new URL("../reports/assets/NotoSans-Regular.ttf", import.meta.url));

/**
 * Преобразование числа в сумму прописью на русском языке.
 * Поддерживает целые рубли до сотен миллионов.
 */
export function numberToWordsRu(amount) {
  const num = Math.floor(Math.abs(Number(amount) || 0));
  if (num === 0) return "Ноль рублей 00 копеек";

  const unitsM = ["", "один", "два", "три", "четыре", "пять", "шесть", "семь", "восемь", "девять"];
  const unitsF = ["", "одна", "две", "три", "четыре", "пять", "шесть", "семь", "восемь", "девять"];
  const teens = [
    "десять", "одиннадцать", "двенадцать", "тринадцать", "четырнадцать",
    "пятнадцать", "шестнадцать", "семнадцать", "восемнадцать", "девятнадцать",
  ];
  const tens = ["", "", "двадцать", "тридцать", "сорок", "пятьдесят", "шестьдесят", "семьдесят", "восемьдесят", "девяносто"];
  const hundreds = ["", "сто", "двести", "триста", "четыреста", "пятьсот", "шестьсот", "семьсот", "восемьсот", "девятьсот"];

  function formatGroup(n, isFemale, forms) {
    if (n === 0) return "";
    const h = Math.floor(n / 100);
    const t = Math.floor((n % 100) / 10);
    const u = n % 10;
    const parts = [];
    if (h > 0) parts.push(hundreds[h]);
    if (t === 1) {
      parts.push(teens[u]);
    } else {
      if (t > 1) parts.push(tens[t]);
      if (u > 0) parts.push(isFemale ? unitsF[u] : unitsM[u]);
    }

    let form = forms[2];
    if (t !== 1) {
      if (u === 1) form = forms[0];
      else if (u >= 2 && u <= 4) form = forms[1];
    }
    parts.push(form);
    return parts.join(" ");
  }

  const millions = Math.floor(num / 1000000);
  const thousands = Math.floor((num % 1000000) / 1000);
  const remainder = num % 1000;

  const words = [];
  if (millions > 0) words.push(formatGroup(millions, false, ["миллион", "миллиона", "миллионов"]));
  if (thousands > 0) words.push(formatGroup(thousands, true, ["тысяча", "тысячи", "тысяч"]));
  if (remainder > 0 || words.length === 0) words.push(formatGroup(remainder, false, ["рубль", "рубля", "рублей"]));

  const result = words.filter(Boolean).join(" ").trim();
  const capitalized = result.charAt(0).toUpperCase() + result.slice(1);
  return `${capitalized} 00 копеек`;
}

/**
 * Генерация официального PDF-счёта на оплату подписки Heew CRM.
 * Стандарт Heew Print: A4 portrait, шрифты Noto Sans (с поддержкой кириллицы),
 * таблица банковских реквизитов, спецификация, «Без налога (НДС)», сумма прописью.
 */
export async function generateSubscriptionInvoicePdf({
  invoice,
  clinic,
  plan,
  platformSettings = {},
}) {
  const doc = new PDFDocument({
    layout: "portrait",
    size: "A4",
    margin: 36,
    bufferPages: true,
    info: {
      Title: `Счет на оплату ${invoice.invoice_number}`,
      Creator: "Heew CRM",
      Producer: "Heew Platform Billing",
    },
  });

  doc.registerFont("NotoSans", PDF_FONT);
  doc.font("NotoSans");

  const chunks = [];
  doc.on("data", (chunk) => chunks.push(chunk));
  const done = new Promise((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const left = doc.page.margins.left;

  // Реквизиты исполнителя (платформы Heew)
  const supplierFio = platformSettings.platform_tax_fio || "Heew";
  const supplierInn = platformSettings.platform_tax_inn || "770000000000";
  const supplierBank = platformSettings.platform_tax_bank_name || "АО «ТБанк» г. Москва";
  const supplierBik = platformSettings.platform_tax_bik || "044525974";
  const supplierCorr = platformSettings.platform_tax_corr_account || "30101810145250000974";
  const supplierRs = platformSettings.platform_tax_rs || "40817810000000000000";

  // Реквизиты заказчика (клиники)
  const customerName = clinic.legal_name || clinic.name || `Клиника «${clinic.subdomain}»`;
  const customerInn = clinic.inn ? `ИНН ${clinic.inn}` : "";
  const customerAddress = clinic.address || clinic.legal_address || "";

  // 1. Акцентная полоса сверху
  doc.save();
  doc.rect(0, 0, doc.page.width, 4).fillColor("#18181b").fill();
  doc.restore();

  // 2. Вводное предупреждение о сроке
  doc.fontSize(8).fillColor("#6b7280").text(
    "Внимание! Оплата данного счета означает согласие с условиями публичной оферты и регламентом платформы Heew CRM. Уведомление об оплате обязательно.",
    left,
    18,
    { width: pageWidth }
  );

  doc.moveDown(1.5);

  // 3. Таблица банковских реквизитов (стандартный российский платёжный блок)
  const bankTableTop = doc.y;
  const colRightW = 200;
  const colLeftW = pageWidth - colRightW;
  const rowH = 24;
  const totalBankH = rowH * 4;

  doc.lineWidth(0.5).strokeColor("#a1a1aa");

  // Внешняя рамка
  doc.rect(left, bankTableTop, pageWidth, totalBankH).stroke();

  // Разделитель между левой и правой колонками
  doc.moveTo(left + colLeftW, bankTableTop).lineTo(left + colLeftW, bankTableTop + totalBankH).stroke();

  // Горизонтальные линии
  // Линия между строкой 1 и 2 (только в правой колонке для БИК и Корр. счёта)
  doc.moveTo(left + colLeftW, bankTableTop + rowH).lineTo(left + pageWidth, bankTableTop + rowH).stroke();
  // Линия между банком и получателем (на всю ширину таблицы)
  doc.moveTo(left, bankTableTop + rowH * 2).lineTo(left + pageWidth, bankTableTop + rowH * 2).stroke();
  // Линия между ИНН/КПП и наименованием получателя (только в левой колонке)
  doc.moveTo(left, bankTableTop + rowH * 3).lineTo(left + colLeftW, bankTableTop + rowH * 3).stroke();
  // Вертикальный разделитель между ИНН и КПП в левой колонке 3-й строки
  doc.moveTo(left + colLeftW / 2, bankTableTop + rowH * 2).lineTo(left + colLeftW / 2, bankTableTop + rowH * 3).stroke();

  // Содержимое левой колонки (Банк): строки 1-2
  doc.fontSize(7.5).fillColor("#71717a");
  doc.text("Банк получателя", left + 6, bankTableTop + 4);
  doc.fontSize(8.5).fillColor("#18181b").text(supplierBank, left + 6, bankTableTop + 16, { width: colLeftW - 12 });

  // Содержимое правой колонки (БИК): строка 1
  doc.fontSize(7.5).fillColor("#71717a").text("БИК", left + colLeftW + 6, bankTableTop + 7);
  doc.fontSize(8.5).fillColor("#18181b").text(supplierBik, left + colLeftW + 52, bankTableTop + 7);

  // Содержимое правой колонки (Корр. счёт): строка 2
  doc.fontSize(7.5).fillColor("#71717a").text("Сч. №", left + colLeftW + 6, bankTableTop + rowH + 7);
  doc.fontSize(8.5).fillColor("#18181b").text(supplierCorr, left + colLeftW + 52, bankTableTop + rowH + 7);

  // Содержимое левой колонки (ИНН и КПП): строка 3
  doc.fontSize(7.5).fillColor("#71717a").text("ИНН", left + 6, bankTableTop + rowH * 2 + 7);
  doc.fontSize(8.5).fillColor("#18181b").text(supplierInn, left + 36, bankTableTop + rowH * 2 + 7);

  doc.fontSize(7.5).fillColor("#71717a").text("КПП", left + colLeftW / 2 + 6, bankTableTop + rowH * 2 + 7);
  doc.fontSize(8.5).fillColor("#18181b").text("—", left + colLeftW / 2 + 36, bankTableTop + rowH * 2 + 7);

  // Содержимое правой колонки (Расчётный счёт): строки 3-4
  doc.fontSize(7.5).fillColor("#71717a").text("Сч. №", left + colLeftW + 6, bankTableTop + rowH * 2 + 7);
  doc.fontSize(8.5).fillColor("#18181b").text(supplierRs, left + colLeftW + 52, bankTableTop + rowH * 2 + 7);

  // Содержимое левой колонки (Получатель): строка 4
  doc.fontSize(7.5).fillColor("#71717a");
  doc.text("Получатель", left + 6, bankTableTop + rowH * 3 + 3);
  doc.fontSize(8.5).fillColor("#18181b").text(supplierFio, left + 6, bankTableTop + rowH * 3 + 13, { width: colLeftW - 12 });

  doc.y = bankTableTop + totalBankH + 16;

  // 4. Заголовок документа
  const invoiceDate = new Date(invoice.created_at || Date.now()).toLocaleDateString("ru-RU");
  doc.fontSize(13).fillColor("#18181b").text(
    `Счет на оплату № ${invoice.invoice_number} от ${invoiceDate} г.`,
    left,
    doc.y,
    { width: pageWidth }
  );

  doc.moveDown(0.3);
  doc.lineWidth(1).strokeColor("#18181b").moveTo(left, doc.y).lineTo(left + pageWidth, doc.y).stroke();
  doc.moveDown(0.8);

  // 5. Поставщик и Покупатель
  const infoTop = doc.y;
  doc.fontSize(9).fillColor("#71717a").text("Поставщик:", left, infoTop, { width: 80 });
  doc.fontSize(9).fillColor("#18181b").text(
    `${supplierFio}, ИНН ${supplierInn}`,
    left + 85,
    infoTop,
    { width: pageWidth - 85 }
  );

  doc.moveDown(0.6);
  const buyerTop = doc.y;
  doc.fontSize(9).fillColor("#71717a").text("Покупатель:", left, buyerTop, { width: 80 });
  const buyerInfo = [customerName, customerInn, customerAddress].filter(Boolean).join(", ");
  doc.fontSize(9).fillColor("#18181b").text(buyerInfo, left + 85, buyerTop, { width: pageWidth - 85 });

  doc.moveDown(0.6);
  const dueTop = doc.y;
  const dueDate = invoice.due_at ? new Date(invoice.due_at).toLocaleDateString("ru-RU") : "В течение 3 дней";
  doc.fontSize(9).fillColor("#71717a").text("Срок оплаты:", left, dueTop, { width: 80 });
  doc.fontSize(9).fillColor("#18181b").text(dueDate, left + 85, dueTop, { width: pageWidth - 85 });

  doc.moveDown(1.2);

  // 6. Спецификация услуг (Таблица)
  const itemsTop = doc.y;
  const numW = 28;
  const qtyW = 38;
  const unitW = 38;
  const priceW = 74;
  const totalW = 82;
  const descW = pageWidth - (numW + qtyW + unitW + priceW + totalW);

  // Заголовок таблицы товаров/услуг
  doc.rect(left, itemsTop, pageWidth, 22).fillColor("#f4f4f5").fill();
  doc.rect(left, itemsTop, pageWidth, 22).strokeColor("#a1a1aa").lineWidth(0.5).stroke();

  // Разделители колонок в шапке
  let hx = left;
  [numW, descW, qtyW, unitW, priceW].forEach((w) => {
    hx += w;
    doc.moveTo(hx, itemsTop).lineTo(hx, itemsTop + 22).stroke();
  });

  doc.fontSize(8).fillColor("#3f3f46");
  doc.text("№", left, itemsTop + 6, { width: numW, align: "center" });
  doc.text("Товары (работы, услуги)", left + numW + 6, itemsTop + 6, { width: descW - 12 });
  doc.text("Кол-во", left + numW + descW, itemsTop + 6, { width: qtyW, align: "center" });
  doc.text("Ед.", left + numW + descW + qtyW, itemsTop + 6, { width: unitW, align: "center" });
  doc.text("Цена", left + numW + descW + qtyW + unitW, itemsTop + 6, { width: priceW - 6, align: "right" });
  doc.text("Сумма", left + numW + descW + qtyW + unitW + priceW, itemsTop + 6, { width: totalW - 6, align: "right" });

  // Строка услуги
  const rowTop = itemsTop + 22;
  const periodText = invoice.billing_period === "yearly" ? "1 год (12 месяцев)" : "1 месяц";
  const itemDescription = `Предоставление неисключительной лицензии на использование ПО «Heew CRM» по тарифу «${plan?.name || invoice.plan_code}» (${periodText})`;
  const amountStr = Number(invoice.amount_rub || 0).toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  // Динамический расчет высоты строки с запасом для многострочного описания
  doc.fontSize(8.5);
  const textH = doc.heightOfString(itemDescription, { width: descW - 14 });
  const rowHeight = Math.max(38, Math.ceil(textH + 16));

  doc.rect(left, rowTop, pageWidth, rowHeight).strokeColor("#a1a1aa").lineWidth(0.5).stroke();

  // Разделители колонок в строке данных
  let rx = left;
  [numW, descW, qtyW, unitW, priceW].forEach((w) => {
    rx += w;
    doc.moveTo(rx, rowTop).lineTo(rx, rowTop + rowHeight).stroke();
  });

  doc.fontSize(8.5).fillColor("#18181b");
  doc.text("1", left, rowTop + 8, { width: numW, align: "center" });
  doc.text(itemDescription, left + numW + 6, rowTop + 8, { width: descW - 12 });
  doc.text("1", left + numW + descW, rowTop + 8, { width: qtyW, align: "center" });
  doc.text("усл.", left + numW + descW + qtyW, rowTop + 8, { width: unitW, align: "center" });
  doc.text(`${amountStr} ₽`, left + numW + descW + qtyW + unitW, rowTop + 8, { width: priceW - 6, align: "right" });
  doc.text(`${amountStr} ₽`, left + numW + descW + qtyW + unitW + priceW, rowTop + 8, { width: totalW - 6, align: "right" });

  doc.y = rowTop + rowHeight + 10;

  // 7. Итоги
  const totalBlockTop = doc.y;
  doc.fontSize(9).fillColor("#3f3f46");
  doc.text("Итого:", left + pageWidth - 200, totalBlockTop, { width: 100, align: "right" });
  doc.text(`${amountStr} ₽`, left + pageWidth - 90, totalBlockTop, { width: 90, align: "right" });

  doc.y += 14;
  doc.text("Без налога (НДС):", left + pageWidth - 200, doc.y, { width: 100, align: "right" });
  doc.text("—", left + pageWidth - 90, doc.y, { width: 90, align: "right" });

  doc.y += 14;
  doc.fontSize(10).fillColor("#18181b");
  doc.text("Всего к оплате:", left + pageWidth - 200, doc.y, { width: 100, align: "right" });
  doc.text(`${amountStr} ₽`, left + pageWidth - 90, doc.y, { width: 90, align: "right" });

  doc.moveDown(1.5);

  // 8. Всего наименований и сумма прописью
  doc.fontSize(8.5).fillColor("#18181b");
  doc.text(`Всего наименований 1, на сумму ${amountStr} руб.`, left, doc.y);
  doc.moveDown(0.3);
  doc.font("NotoSans").text(numberToWordsRu(invoice.amount_rub), left, doc.y);

  doc.moveDown(0.8);
  doc.lineWidth(0.5).strokeColor("#d4d4d8").moveTo(left, doc.y).lineTo(left + pageWidth, doc.y).stroke();
  doc.moveDown(1.5);

  // 9. Блок подписи
  const sigTop = doc.y;
  doc.fontSize(8.5).fillColor("#3f3f46").text("Руководитель / Исполнитель:", left, sigTop);
  doc.lineWidth(0.5).strokeColor("#71717a").moveTo(left + 150, sigTop + 10).lineTo(left + 290, sigTop + 10).stroke();
  doc.fontSize(8.5).fillColor("#18181b").text(`( ${supplierFio} )`, left + 300, sigTop);

  doc.fontSize(7.5).fillColor("#a1a1aa").text(
    "Документ подписан простой электронной подписью в системе Heew CRM",
    left,
    sigTop + 24
  );

  doc.end();
  return done;
}

/**
 * Генерация официального PDF-акта об оказанных услугах (предоставлении лицензии Heew CRM).
 * Формируется по нормам бухучёта РФ и 422-ФЗ для оплаченных счетов.
 */
export async function generateSubscriptionActPdf({
  invoice,
  clinic,
  plan,
  payment = {},
  platformSettings = {},
}) {
  const doc = new PDFDocument({
    layout: "portrait",
    size: "A4",
    margin: 36,
    bufferPages: true,
    info: {
      Title: `Акт об оказании услуг А-${invoice.invoice_number}`,
      Creator: "Heew CRM",
      Producer: "Heew Platform Billing",
    },
  });

  doc.registerFont("NotoSans", PDF_FONT);
  doc.font("NotoSans");

  const chunks = [];
  doc.on("data", (chunk) => chunks.push(chunk));
  const done = new Promise((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const left = doc.page.margins.left;

  // Реквизиты платформы Heew
  const isSelfEmployed = (platformSettings.taxpayer_status || "self_employed") === "self_employed";
  const supplierFio = platformSettings.platform_tax_fio || "Heew";
  const supplierInn = platformSettings.platform_tax_inn || "770000000000";
  const supplierBank = platformSettings.platform_tax_bank_name || "АО «ТБанк» г. Москва";
  const supplierBik = platformSettings.platform_tax_bik || "044525974";
  const supplierRs = platformSettings.platform_tax_rs || "40817810000000000000";

  // Реквизиты заказчика (клиники)
  const customerName = clinic.legal_name || clinic.name || `Клиника «${clinic.subdomain}»`;
  const customerInn = clinic.inn ? `ИНН ${clinic.inn}` : "";
  const customerAddress = clinic.address || clinic.legal_address || "";
  const buyerInfo = [customerName, customerInn, customerAddress].filter(Boolean).join(", ");

  // Даты
  const paidAtDate = payment.paid_at || invoice.paid_at || invoice.created_at || Date.now();
  const actDate = new Date(paidAtDate).toLocaleDateString("ru-RU");
  const invoiceDate = new Date(invoice.created_at || Date.now()).toLocaleDateString("ru-RU");

  // Акцентная полоса
  doc.save();
  doc.rect(0, 0, doc.page.width, 4).fillColor("#18181b").fill();
  doc.restore();

  doc.y = 28;

  // Заголовок Акта
  doc.fontSize(14).fillColor("#18181b").text(
    `Акт об оказании услуг № А-${invoice.invoice_number} от ${actDate} г.`,
    left,
    doc.y,
    { width: pageWidth }
  );

  doc.moveDown(0.3);
  doc.lineWidth(1).strokeColor("#18181b").moveTo(left, doc.y).lineTo(left + pageWidth, doc.y).stroke();
  doc.moveDown(0.8);

  // Исполнитель
  const infoTop = doc.y;
  doc.fontSize(9).fillColor("#71717a").text("Исполнитель:", left, infoTop, { width: 85 });
  doc.fontSize(9).fillColor("#18181b").text(
    `${supplierFio}, ИНН ${supplierInn}, ${supplierBank}, р/с ${supplierRs}, БИК ${supplierBik}`,
    left + 90,
    infoTop,
    { width: pageWidth - 90 }
  );

  doc.moveDown(0.6);
  const buyerTop = doc.y;
  doc.fontSize(9).fillColor("#71717a").text("Заказчик:", left, buyerTop, { width: 85 });
  doc.fontSize(9).fillColor("#18181b").text(buyerInfo, left + 90, buyerTop, { width: pageWidth - 90 });

  doc.moveDown(0.6);
  const basisTop = doc.y;
  doc.fontSize(9).fillColor("#71717a").text("Основание:", left, basisTop, { width: 85 });
  doc.fontSize(9).fillColor("#18181b").text(
    `Счет на оплату № ${invoice.invoice_number} от ${invoiceDate} г., Публичная лицензионная оферта Heew CRM`,
    left + 90,
    basisTop,
    { width: pageWidth - 90 }
  );

  doc.moveDown(1.2);

  // Таблица спецификации
  const tableTop = doc.y;
  const colW = { num: 25, name: 275, qty: 35, unit: 45, price: 70, total: 72 };

  doc.rect(left, tableTop, pageWidth, 20).fillColor("#f4f4f5").fill();
  doc.rect(left, tableTop, pageWidth, 20).strokeColor("#d4d4d8").lineWidth(0.5).stroke();

  doc.fontSize(8).fillColor("#3f3f46");
  let curX = left;
  doc.text("№", curX + 4, tableTop + 5, { width: colW.num - 8, align: "center" });
  curX += colW.num;
  doc.text("Товары (работы, услуги)", curX + 4, tableTop + 5, { width: colW.name - 8 });
  curX += colW.name;
  doc.text("Кол-во", curX + 2, tableTop + 5, { width: colW.qty - 4, align: "center" });
  curX += colW.qty;
  doc.text("Ед.", curX + 2, tableTop + 5, { width: colW.unit - 4, align: "center" });
  curX += colW.unit;
  doc.text("Цена", curX + 2, tableTop + 5, { width: colW.price - 4, align: "right" });
  curX += colW.price;
  doc.text("Сумма", curX + 2, tableTop + 5, { width: colW.total - 4, align: "right" });

  const rowTop = tableTop + 20;
  const rowHeight = 44;
  doc.rect(left, rowTop, pageWidth, rowHeight).strokeColor("#d4d4d8").lineWidth(0.5).stroke();

  const planName = plan?.name || `Тариф «${invoice.plan_code || "Pro"}»`;
  const amountStr = Number(invoice.amount_rub || 0).toLocaleString("ru-RU", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  const periodMonths = invoice.months_count || 1;
  const periodText = `Предоставление неисключительного права использования облачного сервиса Heew CRM (${planName}, срок: ${periodMonths} мес.) по счёту № ${invoice.invoice_number}`;

  doc.fontSize(8.5).fillColor("#18181b");
  curX = left;
  doc.text("1", curX + 4, rowTop + 8, { width: colW.num - 8, align: "center" });
  curX += colW.num;
  doc.text(periodText, curX + 4, rowTop + 8, { width: colW.name - 8 });
  curX += colW.name;
  doc.text("1", curX + 2, rowTop + 8, { width: colW.qty - 4, align: "center" });
  curX += colW.qty;
  doc.text("усл.", curX + 2, rowTop + 8, { width: colW.unit - 4, align: "center" });
  curX += colW.unit;
  doc.text(`${amountStr} ₽`, curX + 2, rowTop + 8, { width: colW.price - 4, align: "right" });
  curX += colW.price;
  doc.text(`${amountStr} ₽`, curX + 2, rowTop + 8, { width: colW.total - 4, align: "right" });

  doc.y = rowTop + rowHeight + 10;

  // Итоги
  const totalBlockTop = doc.y;
  doc.fontSize(9).fillColor("#3f3f46");
  doc.text("Итого:", left + pageWidth - 200, totalBlockTop, { width: 100, align: "right" });
  doc.text(`${amountStr} ₽`, left + pageWidth - 90, totalBlockTop, { width: 90, align: "right" });

  doc.y += 14;
  doc.text("Без налога (НДС):", left + pageWidth - 200, doc.y, { width: 100, align: "right" });
  doc.text("—", left + pageWidth - 90, doc.y, { width: 90, align: "right" });

  doc.y += 14;
  doc.fontSize(10).fillColor("#18181b");
  doc.text("Всего выполнено работ (услуг):", left + pageWidth - 250, doc.y, { width: 150, align: "right" });
  doc.text(`${amountStr} ₽`, left + pageWidth - 90, doc.y, { width: 90, align: "right" });

  doc.moveDown(1.2);

  // Всего наименований и сумма прописью
  doc.fontSize(8.5).fillColor("#18181b");
  doc.text(`Всего оказано услуг 1, на сумму ${amountStr} руб.`, left, doc.y);
  doc.moveDown(0.3);
  doc.font("NotoSans").text(numberToWordsRu(invoice.amount_rub), left, doc.y);

  doc.moveDown(0.8);
  doc.fontSize(8).fillColor("#52525b");
  doc.text(
    "Вышеперечисленные услуги оказаны полностью и в срок. Заказчик претензий по объему, качеству и срокам оказания услуг не имеет.",
    left,
    doc.y,
    { width: pageWidth }
  );

  if (isSelfEmployed) {
    doc.moveDown(0.4);
    doc.fontSize(7.5).fillColor("#71717a").text(
      "Исполнитель применяет специальный налоговый режим «Налог на профессиональный доход» (НПД) в соответствии с Федеральным законом от 27.11.2018 № 422-ФЗ. НДС не облагается.",
      left,
      doc.y,
      { width: pageWidth }
    );
  }

  doc.moveDown(1.2);
  doc.lineWidth(0.5).strokeColor("#d4d4d8").moveTo(left, doc.y).lineTo(left + pageWidth, doc.y).stroke();
  doc.moveDown(1.5);

  // Блок подписей в 2 колонки
  const sigTop = doc.y;
  const halfCol = (pageWidth - 20) / 2;

  // Исполнитель
  doc.fontSize(9).fillColor("#18181b").text("Исполнитель:", left, sigTop);
  doc.fontSize(8.5).fillColor("#52525b").text(supplierFio, left, sigTop + 14, { width: halfCol });
  doc.text("Подпись: ______________________ / (ПЭП)", left, sigTop + 36);

  // Заказчик
  doc.fontSize(9).fillColor("#18181b").text("Заказчик:", left + halfCol + 20, sigTop);
  doc.fontSize(8.5).fillColor("#52525b").text(customerName, left + halfCol + 20, sigTop + 14, { width: halfCol });
  doc.text("Подпись: ______________________", left + halfCol + 20, sigTop + 36);

  doc.fontSize(7.5).fillColor("#a1a1aa").text(
    "Документ сформирован автоматически и подписан простой электронной подписью в системе Heew CRM",
    left,
    sigTop + 62
  );

  // Подвал
  doc.fontSize(7.5).fillColor("#a1a1aa").text(
    `Heew CRM · Акт А-${invoice.invoice_number} от ${actDate} · Сформирован автоматически`,
    left,
    doc.page.height - 24,
    { width: pageWidth, align: "center" }
  );

  doc.end();
  return done;
}

/**
 * Генерация официального PDF-документа публичной оферты (лицензионного договора) Heew CRM.
 */
export async function generateSubscriptionOfferPdf({ platformSettings = {} } = {}) {
  const offerData = getOfferContractText(platformSettings);

  const doc = new PDFDocument({
    layout: "portrait",
    size: "A4",
    margin: 40,
    bufferPages: true,
    info: {
      Title: "Публичная оферта Heew CRM",
      Creator: "Heew CRM",
      Producer: "Heew Legal Framework",
    },
  });

  doc.registerFont("NotoSans", PDF_FONT);
  doc.font("NotoSans");

  const chunks = [];
  doc.on("data", (chunk) => chunks.push(chunk));
  const done = new Promise((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const left = doc.page.margins.left;

  // Заголовок
  doc.fontSize(13).fillColor("#18181b").text(offerData.title, left, doc.y, {
    width: pageWidth,
    align: "center",
  });
  doc.moveDown(0.3);
  doc.fontSize(9.5).fillColor("#52525b").text(offerData.subtitle, left, doc.y, {
    width: pageWidth,
    align: "center",
  });
  doc.moveDown(0.2);
  doc.fontSize(8).fillColor("#71717a").text(
    `Редакция от ${offerData.date} г. · Версия ${offerData.version}`,
    left,
    doc.y,
    { width: pageWidth, align: "center" }
  );

  doc.moveDown(1);
  doc.lineWidth(0.5).strokeColor("#d4d4d8").moveTo(left, doc.y).lineTo(left + pageWidth, doc.y).stroke();
  doc.moveDown(1);

  // Разделы оферты
  for (const section of offerData.sections) {
    if (doc.y > doc.page.height - 100) {
      doc.addPage();
    }
    doc.fontSize(10).fillColor("#18181b").text(`${section.number}. ${section.title}`, left, doc.y);
    doc.moveDown(0.4);

    for (const paragraph of section.content) {
      if (doc.y > doc.page.height - 80) {
        doc.addPage();
      }
      doc.fontSize(8.5).fillColor("#3f3f46").text(paragraph, left, doc.y, {
        width: pageWidth,
        lineGap: 2,
        align: "justify",
      });
      doc.moveDown(0.3);
    }
    doc.moveDown(0.6);
  }

  // Реквизиты Лицензиара
  if (doc.y > doc.page.height - 140) {
    doc.addPage();
  }
  doc.lineWidth(0.5).strokeColor("#d4d4d8").moveTo(left, doc.y).lineTo(left + pageWidth, doc.y).stroke();
  doc.moveDown(0.8);
  doc.fontSize(10).fillColor("#18181b").text("Адрес и банковские реквизиты Лицензиара", left, doc.y);
  doc.moveDown(0.4);
  const s = offerData.supplier;
  const requisites = [
    `Лицензиар: ${s.fio}`,
    `ИНН: ${s.inn}`,
    `Банк: ${s.bank}`,
    `Расчётный счёт: ${s.rs}`,
    `БИК: ${s.bik}`,
    `Корреспондентский счёт: ${s.corr}`,
    `Налоговый режим: ${s.taxRegimeText}`,
  ];
  for (const line of requisites) {
    doc.fontSize(8.5).fillColor("#3f3f46").text(line, left, doc.y, { width: pageWidth });
    doc.moveDown(0.2);
  }

  // Нумерация страниц в подвале
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc.fontSize(7.5).fillColor("#a1a1aa").text(
      `Heew CRM · Публичная лицензионная оферта v${offerData.version} · Страница ${i + 1} из ${range.count}`,
      left,
      doc.page.height - 25,
      { width: pageWidth, align: "center" }
    );
  }

  doc.end();
  return done;
}