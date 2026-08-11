const maps = {
  appointmentStatus: {
    planned: "Запланирован", scheduled: "Запланирован", confirmed: "Подтверждён", arrived: "Пациент прибыл",
    in_progress: "Идёт приём", completed: "Завершён", done: "Завершён", cancelled: "Отменён", no_show: "Неявка",
  },
  appointmentChannel: { phone: "Телефон", site: "Сайт", walk_in: "Без записи", messenger: "Мессенджер", other: "Другое" },
  invoiceStatus: { open: "Открыт", partial: "Частично оплачен", paid: "Оплачен", overdue: "Просрочен", cancelled: "Отменён" },
  paymentMethod: { cash: "Наличные", card: "Банковская карта", sbp: "СБП", bank_transfer: "Банковский перевод", other: "Другое" },
  medicalStatus: { draft: "Черновик", completed: "Завершена", cancelled: "Отменена" },
  taskStatus: { new: "Новая", in_progress: "В работе", completed: "Выполнена", cancelled: "Отменена" },
  taskPriority: { low: "Низкий", normal: "Обычный", high: "Высокий", urgent: "Срочный" },
  contactType: { phone: "Телефон", email: "Email", messenger: "Мессенджер", in_person: "Лично", other: "Другое" },
  contactResult: { reached: "Связались", no_answer: "Нет ответа", callback: "Перезвонить", completed: "Завершён", other: "Другое" },
  role: { clinic_owner: "Владелец клиники", owner: "Владелец клиники", doctor: "Врач", administrator: "Администратор", assistant: "Ассистент", manager: "Управляющий" },
  petStatus: { active: "Активен", deceased: "Умер", archived: "В архиве" },
  petSex: { male: "Самец", female: "Самка", unknown: "Пол не указан" },
  reproductiveStatus: { unknown: "Не указан", intact: "Интактный", neutered: "Кастрирован", sterilized: "Стерилизована" },
} as const;

export type DomainLabelKind = keyof typeof maps;

export function safeLabel(labels: Record<string, string>, value: unknown, fallback = "Неизвестное значение") {
  const key = String(value ?? "").trim();
  return key ? labels[key] || fallback : fallback;
}

export function domainLabel(kind: DomainLabelKind, value: unknown, fallback = "Не указано") {
  const key = String(value ?? "").trim();
  if (!key) return fallback;
  return safeLabel(maps[kind] as Record<string, string>, key);
}

export function fileTypeLabel(value: unknown) {
  const mime = String(value || "").toLowerCase();
  const exact: Record<string, string> = {
    "application/pdf": "Документ PDF",
    "application/dicom": "Снимок DICOM",
    "application/msword": "Документ Word",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "Документ Word",
    "text/plain": "Текстовый документ",
  };
  if (exact[mime]) return exact[mime];
  if (mime.startsWith("image/")) return `Изображение ${mime.split("/")[1].toUpperCase()}`;
  if (mime.startsWith("video/")) return `Видео ${mime.split("/")[1].toUpperCase()}`;
  return mime ? "Файл" : "Тип не указан";
}

export function formatFileSize(value: unknown) {
  const bytes = Math.max(0, Number(value) || 0);
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toLocaleString("ru-RU", { maximumFractionDigits: 1 })} КБ`;
  return `${(bytes / 1024 ** 2).toLocaleString("ru-RU", { maximumFractionDigits: 1 })} МБ`;
}
