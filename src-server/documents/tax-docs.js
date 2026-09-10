import { fileURLToPath } from "node:url";
import PDFDocument from "pdfkit";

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
  const isSelfEmployed = (platformSettings.taxpayer_status || "self_employed") === "self_employed";
  const supplierFio = platformSettings.platform_tax_fio || "Платформа Heew CRM (Самозанятый)";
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
  const colW1 = 160;
  const rowH = 18;

  doc.lineWidth(0.5).strokeColor("#a1a1aa");

  // Рамка таблицы реквизитов
  doc.rect(left, bankTableTop, pageWidth, rowH * 4).stroke();
  doc.moveTo(left + colW1, bankTableTop).lineTo(left + colW1, bankTableTop + rowH * 4).stroke();
  doc.moveTo(left, bankTableTop + rowH).lineTo(left + pageWidth, bankTableTop + rowH).stroke();
  doc.moveTo(left, bankTableTop + rowH * 2).lineTo(left + pageWidth, bankTableTop + rowH * 2).stroke();
  doc.moveTo(left, bankTableTop + rowH * 3).lineTo(left + pageWidth, bankTableTop + rowH * 3).stroke();

  // Тексты в таблице банка
  doc.fontSize(8).fillColor("#3f3f46");
  doc.text("Банк получателя:", left + 4, bankTableTop + 4);
  doc.font("NotoSans").text(supplierBank, left + 4, bankTableTop + 14);

  doc.text("БИК", left + colW1 + 4, bankTableTop + 4);
  doc.text(supplierBik, left + colW1 + 50, bankTableTop + 4);

  doc.text("Сч. №", left + colW1 + 4, bankTableTop + rowH + 4);
  doc.text(supplierCorr, left + colW1 + 50, bankTableTop + rowH + 4);

  doc.text(`ИНН ${supplierInn}`, left + 4, bankTableTop + rowH * 2 + 5);
  doc.text("КПП —", left + colW1 / 2, bankTableTop + rowH * 2 + 5);

  doc.text("Сч. №", left + colW1 + 4, bankTableTop + rowH * 2 + 5);
  doc.text(supplierRs, left + colW1 + 50, bankTableTop + rowH * 2 + 5);

  doc.text("Получатель:", left + 4, bankTableTop + rowH * 3 + 4);
  doc.fontSize(8.5).fillColor("#18181b").text(supplierFio, left + 65, bankTableTop + rowH * 3 + 4);

  doc.y = bankTableTop + rowH * 4 + 18;

  // 4. Заголовок документа
  const invoiceDate = new Date(invoice.created_at || Date.now()).toLocaleDateString("ru-RU");
  doc.fontSize(14).fillColor("#18181b").text(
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
  const supplierTaxNote = isSelfEmployed
    ? " (Самозанятый, применяет налог на профессиональный доход по 422-ФЗ)"
    : "";
  doc.fontSize(9).fillColor("#18181b").text(
    `${supplierFio}, ИНН ${supplierInn}${supplierTaxNote}`,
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
  const numW = 24;
  const qtyW = 40;
  const unitW = 40;
  const priceW = 70;
  const totalW = 80;
  const descW = pageWidth - (numW + qtyW + unitW + priceW + totalW);

  // Заголовок таблицы товаров/услуг
  doc.rect(left, itemsTop, pageWidth, 20).fillColor("#f4f4f5").fill();
  doc.rect(left, itemsTop, pageWidth, 20).strokeColor("#a1a1aa").lineWidth(0.5).stroke();

  doc.fontSize(8).fillColor("#3f3f46");
  doc.text("№", left + 4, itemsTop + 5, { width: numW, align: "center" });
  doc.text("Товары (работы, услуги)", left + numW + 4, itemsTop + 5, { width: descW });
  doc.text("Кол-во", left + numW + descW, itemsTop + 5, { width: qtyW, align: "right" });
  doc.text("Ед.", left + numW + descW + qtyW + 4, itemsTop + 5, { width: unitW, align: "center" });
  doc.text("Цена", left + numW + descW + qtyW + unitW, itemsTop + 5, { width: priceW, align: "right" });
  doc.text("Сумма", left + numW + descW + qtyW + unitW + priceW, itemsTop + 5, { width: totalW - 4, align: "right" });

  // Строка услуги
  const rowTop = itemsTop + 20;
  const periodText = invoice.billing_period === "yearly" ? "1 год (12 месяцев)" : "1 месяц";
  const itemDescription = `Предоставление неисключительной лицензии на использование ПО «Heew CRM» по тарифу «${plan?.name || invoice.plan_code}» (${periodText})`;
  const amountStr = Number(invoice.amount_rub || 0).toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  doc.rect(left, rowTop, pageWidth, 32).strokeColor("#a1a1aa").lineWidth(0.5).stroke();
  doc.fontSize(8.5).fillColor("#18181b");
  doc.text("1", left + 4, rowTop + 8, { width: numW, align: "center" });
  doc.text(itemDescription, left + numW + 4, rowTop + 5, { width: descW - 8 });
  doc.text("1", left + numW + descW, rowTop + 8, { width: qtyW, align: "right" });
  doc.text("усл.", left + numW + descW + qtyW + 4, rowTop + 8, { width: unitW, align: "center" });
  doc.text(`${amountStr} ₽`, left + numW + descW + qtyW + unitW, rowTop + 8, { width: priceW, align: "right" });
  doc.text(`${amountStr} ₽`, left + numW + descW + qtyW + unitW + priceW, rowTop + 8, { width: totalW - 4, align: "right" });

  doc.y = rowTop + 32 + 8;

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
  doc.fontSize(9).fillColor("#3f3f46").text("Исполнитель:", left, sigTop);
  doc.text("_______________________", left + 80, sigTop);
  doc.text(`( ${supplierFio} )`, left + 240, sigTop);

  doc.fontSize(7.5).fillColor("#a1a1aa").text(
    "Документ подписан простой электронной подписью в системе Heew CRM",
    left,
    sigTop + 24
  );

  // Подвал
  doc.fontSize(7.5).fillColor("#a1a1aa").text(
    `Heew CRM · Счёт ${invoice.invoice_number} · Сформирован автоматически`,
    left,
    doc.page.height - 24,
    { width: pageWidth, align: "center" }
  );

  doc.end();
  return done;
}