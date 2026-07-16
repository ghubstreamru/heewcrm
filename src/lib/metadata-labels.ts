export const DATA_TYPE_LABELS: Record<string, string> = {
  text: "Текст", long_text: "Многострочный текст", number: "Число", money: "Деньги",
  percent: "Процент", date: "Дата", datetime: "Дата и время", boolean: "Да / нет",
  select: "Выбор из списка", multi_select: "Множественный выбор", phone: "Телефон",
  email: "Email", url: "Ссылка", file: "Файл", actor: "Сотрудник", relation: "Связь",
};
export const OBJECT_LABELS: Record<string, string> = { client: "Клиенты", pet: "Питомцы", appointment: "Приёмы", medical_record: "Медкарты", invoice: "Счета", payment: "Оплаты", task: "Задачи" };
export const LAYOUT_SCOPE_LABELS: Record<string, string> = { global: "Вся клиника", role: "Роль", branch: "Филиал", role_branch: "Роль и филиал" };
export const LIFECYCLE_STATUS_LABELS: Record<string, string> = { active: "Активно", draft: "Черновик", published: "Опубликовано", deactivated: "Деактивировано", destroyed: "Удалено безвозвратно" };
export const WIDGET_TYPE_LABELS: Record<string, string> = { fields: "Поля", related_records: "Связанные записи", timeline: "История", clinical_header: "Клиническая сводка", financial_summary: "Финансовая сводка", notes: "Заметки", attachments: "Файлы" };
export function metadataLabel(labels: Record<string, string>, code: string | null | undefined, fallback = "Не выбрано") { return code ? labels[code] || code : fallback; }
