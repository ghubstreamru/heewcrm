import { fileURLToPath } from "node:url";
import PDFDocument from "pdfkit";
import PizZip from "pizzip";

const PDF_FONT = fileURLToPath(new URL("./assets/NotoSans-Regular.ttf", import.meta.url));

const xml = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");
const display = (value) => value === null || value === undefined || value === "" ? "—" : typeof value === "object" ? JSON.stringify(value) : String(value);
const csvValue = (value) => {
  let output = display(value);
  if (/^[=+\-@]/.test(output)) output = `'${output}`;
  return `"${output.replaceAll('"', '""')}"`;
};

function localDateTime(value, timeZone) {
  if (value === null || value === undefined || value === "") return null;
  const date = new Date(String(value).includes("T") ? value : `${String(value).replace(" ", "T")}Z`);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const map = Object.fromEntries(parts.filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
  return { date: `${map.year}-${map.month}-${map.day}`, time: `${map.hour}:${map.minute}`, ru: new Intl.DateTimeFormat("ru-RU", { timeZone, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date), ruDate: new Intl.DateTimeFormat("ru-RU", { timeZone, day: "2-digit", month: "2-digit", year: "numeric" }).format(date) };
}

// style: "pdf" — локальные строки; "csv"/"xlsx" — машинно-стабильные значения (даты локальные, числа сырые).
function formatValue(value, dataType, timeZone, style) {
  if (value === null || value === undefined || value === "") return value;
  if (dataType === "datetime") { const local = localDateTime(value, timeZone); return local ? (style === "pdf" ? local.ru : `${local.date} ${local.time}`) : String(value); }
  if (dataType === "date") { if (style === "pdf") { const local = localDateTime(value, timeZone); return local ? local.ruDate : String(value); } return value; }
  if (dataType === "money") return style === "pdf" ? `${new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(Number(value))} ₽` : value;
  if (dataType === "percent") return style === "pdf" ? `${new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(Number(value))}%` : value;
  if (dataType === "boolean") return value ? "Да" : "Нет";
  if (dataType === "number") return style === "pdf" ? new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(Number(value)) : value;
  return value;
}

const truncationNote = (result) => (result.truncated ? `Показаны первые ${result.rows.length} из ${result.sourceRows} строк. Добавьте условие, чтобы выгрузить все данные.` : null);

function csv(result, columns, timeZone) {
  const table = (rows) => [columns.map((column) => csvValue(column.label)).join(","), ...rows.map((row) => columns.map((column) => csvValue(formatValue(row[column.key], column.dataType, timeZone, "csv"))).join(","))];
  const lines = table(result.rows);
  if (result.comparison) lines.push("", csvValue("Сравниваемый период"), ...table(result.comparison.rows));
  const note = truncationNote(result);
  if (note) lines.push(csvValue(`Примечание: ${note}`));
  return Buffer.from(`\uFEFF${lines.join("\r\n")}\r\n`, "utf8");
}

function sheetXml(rows, columns) {
  const values = [Object.fromEntries(columns.map((column) => [column.key, column.label])), ...rows];
  const cell = (value, index) => {
    const ref = `${columnName(index + 1)}`;
    return typeof value === "number" && Number.isFinite(value)
      ? `<c r="${ref}" t="n"><v>${value}</v></c>`
      : `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xml(display(value))}</t></is></c>`;
  };
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${values.map((row, rowIndex) => `<row r="${rowIndex + 1}">${columns.map((column, columnIndex) => cell(row[column.key], columnIndex).replace(`r="${columnName(columnIndex + 1)}"`, `r="${columnName(columnIndex + 1)}${rowIndex + 1}"`)).join("")}</row>`).join("")}</sheetData></worksheet>`;
}

function columnName(index) {
  let name = "";
  while (index > 0) { index -= 1; name = String.fromCharCode(65 + (index % 26)) + name; index = Math.floor(index / 26); }
  return name;
}

function xlsx(result, columns, timeZone) {
  const sheets = [{ name: "Результат", rows: result.rows }, ...(result.comparison ? [{ name: "Сравнение", rows: result.comparison.rows }] : [])];
  const note = truncationNote(result);
  if (note) sheets.push({ name: "Примечания", rows: [{ note }] });
  const noteColumns = [{ key: "note", label: "Примечание", dataType: "text" }];
  const sheetOf = (sheet, columnsForSheet) => sheet.name === "Примечания" ? sheetXml(sheet.rows.map((row) => ({ note: formatValue(row.note, "text", timeZone, "xlsx") })), noteColumns) : sheetXml(sheet.rows.map((row) => Object.fromEntries(columnsForSheet.map((column) => [column.key, formatValue(row[column.key], column.dataType, timeZone, "xlsx")]))), columnsForSheet);
  const zip = new PizZip();
  zip.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`);
  zip.file("_rels/.rels", `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  zip.file("xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((sheet, index) => `<sheet name="${xml(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join("")}</sheets></workbook>`);
  zip.file("xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, index) => `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join("")}</Relationships>`);
  sheets.forEach((sheet, index) => zip.file(`xl/worksheets/sheet${index + 1}.xml`, sheetOf(sheet, columns)));
  return zip.generate({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 6 } });
}

function pdfTable(doc, title, rows, columns, timeZone) {
  doc.fontSize(12).text(title).moveDown(0.4);
  const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const width = pageWidth / Math.max(1, columns.length);
  const renderRow = (row, header = false) => {
    const height = 28;
    if (doc.y + height > doc.page.height - doc.page.margins.bottom) doc.addPage({ layout: "landscape", size: "A4", margin: 32 });
    const y = doc.y;
    columns.forEach((column, index) => {
      doc.rect(doc.page.margins.left + index * width, y, width, height).strokeColor("#d4d4d8").stroke();
      doc.fontSize(header ? 8 : 7).fillColor(header ? "#18181b" : "#3f3f46").text(header ? column.label : display(formatValue(row[column.key], column.dataType, timeZone, "pdf")), doc.page.margins.left + index * width + 4, y + 5, { width: width - 8, height: height - 8, ellipsis: true });
    });
    doc.y = y + height;
  };
  renderRow({}, true);
  rows.forEach((row) => renderRow(row));
  doc.moveDown(1);
}

function normalizeAccent(value) {
  return /^#[0-9a-f]{6}$/i.test(String(value || ""))
    ? String(value)
    : "#18181b";
}

function logoBuffer(logoDataUrl) {
  if (typeof logoDataUrl !== "string" || !logoDataUrl.startsWith("data:image/"))
    return null;
  const base64 = logoDataUrl.split(",")[1];
  if (!base64) return null;
  try {
    const buffer = Buffer.from(base64, "base64");
    return buffer.length ? buffer : null;
  } catch {
    return null;
  }
}

async function pdf(result, columns, reportName, timeZone, branding) {
  const doc = new PDFDocument({ layout: "landscape", size: "A4", margin: 32, bufferPages: true, info: { Title: reportName, Creator: "Heew CRM" } });
  doc.registerFont("Heew", PDF_FONT).font("Heew");
  const chunks = [];
  doc.on("data", (chunk) => chunks.push(chunk));
  const done = new Promise((resolve, reject) => { doc.on("end", () => resolve(Buffer.concat(chunks))); doc.on("error", reject); });
  const accent = normalizeAccent(branding?.accentColor);
  const legalName = branding?.legalName || branding?.clinicName || "Heew";
  const logo = logoBuffer(branding?.logoDataUrl);
  const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const drawHeader = () => {
    doc.save();
    doc.rect(0, 0, doc.page.width, 3).fillColor(accent).fill();
    if (logo) {
      try { doc.image(logo, doc.page.margins.left, 10, { width: 34, height: 34, fit: [34, 34] }); }
      catch { /* Логотип клиники некорректен — пропускаем изображение. */ }
    }
    doc.fontSize(10).fillColor("#16181d");
    doc.text(legalName, doc.page.margins.left + (logo ? 42 : 0), 14, { width: pageWidth - (logo ? 42 : 0) });
    doc.fontSize(8).fillColor("#6b7280").text(`Отчёт: ${reportName}`, doc.page.margins.left + (logo ? 42 : 0), 27, { width: pageWidth - (logo ? 42 : 0) });
    doc.restore();
  };
  const drawFooter = (pageNumber, totalPages) => {
    doc.save();
    doc.fontSize(8).fillColor("#6b7280");
    doc.text(`Сформировано: ${new Date(result.generatedAt).toLocaleString("ru-RU", { timeZone: "UTC" })} UTC · исходных записей: ${result.sourceRows}`, doc.page.margins.left, doc.page.height - 18, { width: pageWidth * 0.7 });
    doc.text(`стр. ${pageNumber} из ${totalPages}`, doc.page.margins.left + pageWidth * 0.7, doc.page.height - 18, { width: pageWidth * 0.3, align: "right" });
    doc.restore();
  };
  drawHeader();
  doc.moveDown(2);
  doc.fontSize(18).fillColor("#16181d").text(reportName).fontSize(9).fillColor("#6b7280").text(`Сформировано: ${new Date(result.generatedAt).toLocaleString("ru-RU", { timeZone: "UTC" })} UTC · исходных записей: ${result.sourceRows}`).moveDown(1);
  pdfTable(doc, "Результат", result.rows, columns, timeZone);
  if (result.comparison) pdfTable(doc, "Сравниваемый период", result.comparison.rows, columns, timeZone);
  const note = truncationNote(result);
  if (note) doc.moveDown(0.5).fontSize(8).fillColor("#a16207").text(`Примечание: ${note}`);
  const range = doc.bufferedPageRange();
  const total = range.count;
  for (let index = range.start; index < range.start + total; index += 1) {
    doc.switchToPage(index);
    drawHeader();
    drawFooter(index - range.start + 1, total);
  }
  doc.end();
  return done;
}

export async function renderReportExport({ format, result, columns, reportName, timeZone = "Europe/Moscow", branding = null }) {
  if (format === "csv") return { body: csv(result, columns, timeZone), mediaType: "text/csv; charset=utf-8", extension: "csv" };
  if (format === "xlsx") return { body: xlsx(result, columns, timeZone), mediaType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", extension: "xlsx" };
  if (format === "pdf") return { body: await pdf(result, columns, reportName, timeZone, branding), mediaType: "application/pdf", extension: "pdf" };
  throw Object.assign(new Error("Формат экспорта недоступен"), { status: 400, code: "invalid_export_format" });
}
