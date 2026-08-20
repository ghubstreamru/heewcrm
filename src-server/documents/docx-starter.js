// Стартовый DOCX-шаблон печатной формы в фирменном стиле Heew.
// Минимальный корректный .docx без внешних зависимостей: клиника открывает его в Word,
// правит текст и загружает обратно; переменные в формате {{client.full_name}} подставляются сервером.
import PizZip from "pizzip";

const xml = (value) =>
  String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

function run(text, bold = false, size = null, color = null) {
  const props = [
    bold ? "<w:b/>" : "",
    size ? `<w:sz w:val="${size}"/><w:szCs w:val="${size}"/>` : "",
    color ? `<w:color w:val="${color}"/>` : "",
  ].join("");
  return `<w:r><w:rPr>${props}</w:rPr><w:t xml:space="preserve">${xml(text)}</w:t></w:r>`;
}

function paragraph(runs, options = {}) {
  const props = [];
  if (options.before) props.push(`<w:spacing w:before="${options.before}"/>`);
  if (options.after) props.push(`<w:spacing w:after="${options.after}"/>`);
  if (options.align) props.push(`<w:jc w:val="${options.align}"/>`);
  const pPr = props.length ? `<w:pPr>${props.join("")}</w:pPr>` : "";
  return `<w:p>${pPr}${runs}</w:p>`;
}

function buildStarterDocx({ branding = {} }) {
  const legalName = branding.legalName || branding.clinicName || "Ваша клиника";
  const legalAddress = branding.legalAddress || "";
  const contacts = [branding.phone, branding.email, branding.website]
    .filter(Boolean)
    .join(" · ");
  const headerLines = [
    paragraph([run(legalName, true, 32)], { after: 120 }),
    ...(legalAddress ? [paragraph([run(legalAddress, false, 22)], { after: 60 })] : []),
    ...(contacts ? [paragraph([run(contacts, false, 20)], { after: 40 })] : []),
  ];
  const body = [
    paragraph([run("Договор на оказание ветеринарных услуг", true, 32)], {
      after: 200,
      align: "center",
    }),
    paragraph([run("Место заключения: ", false, 22), run("{{clinic.address}}", false, 22)], { after: 80 }),
    paragraph([run("Дата: ", false, 22), run("{{document.date}}", false, 22)], { after: 200 }),
    paragraph([run("Владелец: ", true, 22), run("{{client.full_name}}", false, 22)], { after: 60 }),
    paragraph([run("Паспорт: ", false, 22), run("{{client.passport}}", false, 22)], { after: 60 }),
    paragraph([run("Телефон: ", false, 22), run("{{client.phone}}", false, 22)], { after: 60 }),
    paragraph([run("Адрес: ", false, 22), run("{{client.address}}", false, 22)], { after: 240 }),
    paragraph([run("Питомец: ", true, 22), run("{{pet.alias}}", false, 22)], { after: 60 }),
    paragraph([run("Вид: ", false, 22), run("{{pet.type}}", false, 22), run(" · Порода: ", false, 22), run("{{pet.breed}}", false, 22)], { after: 60 }),
    paragraph([run("Пол: ", false, 22), run("{{pet.sex}}", false, 22), run(" · Дата рождения: ", false, 22), run("{{pet.birthday}}", false, 22)], { after: 240 }),
    paragraph([run("1. Предмет договора", true, 24)], { after: 100 }),
    paragraph([run("Ветеринарная клиника оказывает услуги по диагностике, лечению и профилактике заболеваний питомца. Состав услуг, сроки и стоимость фиксируются в акте выполненных работ.", false, 22)], { after: 160 }),
    paragraph([run("2. Обязанности сторон", true, 24)], { after: 100 }),
    paragraph([run("Клиника обязуется проводить осмотры и назначения с согласия владельца. Владелец обязуется предоставлять достоверные данные о состоянии питомца и соблюдать рекомендации.", false, 22)], { after: 160 }),
    paragraph([run("3. Оплата", true, 24)], { after: 100 }),
    paragraph([run("Оплата услуг производится по прейскуранту клиники до или после оказания услуги. Стоимость указывается в чеке и счёте.", false, 22)], { after: 200 }),
    paragraph([run("Стороны договора:", true, 22)], { after: 240 }),
    paragraph([run("Клиника: ", false, 22), run("{{clinic.legal_name}}", false, 22)], { after: 320 }),
    paragraph([run("Владелец: ", false, 22), run("{{client.full_name}}", false, 22)], { after: 320 }),
    paragraph([run("Подпись клиники ______________________", false, 22)], { after: 80 }),
    paragraph([run("Подпись владельца ____________________", false, 22)], { after: 80 }),
  ];
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${headerLines.join("")}${body.join("")}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr></w:body></w:document>`;
  const zip = new PizZip();
  zip.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`);
  zip.file("_rels/.rels", `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`);
  zip.file("docProps/core.xml", `<?xml version="1.0" encoding="UTF-8"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>Шаблон печатной формы Heew</dc:title><dc:creator>Heew CRM</dc:creator></cp:coreProperties>`);
  zip.file("docProps/app.xml", `<?xml version="1.0" encoding="UTF-8"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Heew CRM</Application></Properties>`);
  zip.file("word/document.xml", documentXml);
  return zip.generate({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 6 } });
}

export { buildStarterDocx };