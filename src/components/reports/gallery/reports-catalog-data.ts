import type { Ref, Measure, FilterCondition } from "../builder/types";
import type { DatePresetCode } from "../builder/date-presets";

export type ReportCategory = "appointments" | "finance" | "patients" | "registry";

export type ReportCardDefinition = {
  id: string;
  category: ReportCategory;
  name: string;
  subtitle: string;
  description: string;
  iconName: "Stethoscope" | "Building2" | "CalendarDays" | "CreditCard" | "Users" | "Dog" | "TrendingUp" | "FileText" | "Clock";
  mode: "aggregate" | "list";
  rootObject: string;
  columns?: Ref[];
  rowDimensions?: Ref[];
  columnDimension?: Ref | null;
  measures?: Measure[];
  defaultDatePreset: DatePresetCode;
  dateField?: Ref;
  defaultFilters?: FilterCondition[];
  supportedFilters: Array<"date" | "branch" | "doctor" | "status">;
  badge?: string;
};

export const REPORT_CATEGORIES = [
  { id: "all", label: "Все отчёты" },
  { id: "appointments", label: "Приёмы и смены" },
  { id: "finance", label: "Финансы и выручка" },
  { id: "patients", label: "Пациенты и клиенты" },
  { id: "registry", label: "Журналы и реестры" },
] as const;

export const CLINIC_REPORT_CARDS: ReportCardDefinition[] = [
  {
    id: "doctors_workload",
    category: "appointments",
    name: "Выработка врачей по филиалам",
    subtitle: "Приёмы, филиалы и загрузка специалистов",
    description: "Количество проведённых приёмов каждого врача клиники с детальной разбивкой по филиалам.",
    iconName: "Stethoscope",
    mode: "aggregate",
    rootObject: "appointment",
    rowDimensions: [
      { field: "branch_id", alias: "Филиал" },
      { field: "doctor_id", alias: "Врач" },
    ],
    columnDimension: null,
    measures: [{ field: "", aggregate: "count", alias: "Всего приёмов" }],
    defaultDatePreset: "this_month",
    dateField: { field: "starts_at", relation: null },
    supportedFilters: ["date", "branch", "doctor", "status"],
    badge: "Основной",
  },
  {
    id: "branch_workload",
    category: "appointments",
    name: "Загрузка по филиалам",
    subtitle: "Распределение потока по клиникам",
    description: "Сравнение общего количества обращений и приёмов между всеми филиалами сети.",
    iconName: "Building2",
    mode: "aggregate",
    rootObject: "appointment",
    rowDimensions: [{ field: "branch_id", alias: "Филиал" }],
    columnDimension: null,
    measures: [{ field: "", aggregate: "count", alias: "Приёмов" }],
    defaultDatePreset: "this_month",
    dateField: { field: "starts_at", relation: null },
    supportedFilters: ["date", "branch", "status"],
  },
  {
    id: "appointments_status_matrix",
    category: "appointments",
    name: "Статусы приёмов по филиалам и врачам",
    subtitle: "Завершённые, отменённые, в работе, неявки",
    description: "Разбивка визитов по филиалам и докторам в разрезе статусов визита.",
    iconName: "CalendarDays",
    mode: "aggregate",
    rootObject: "appointment",
    rowDimensions: [
      { field: "branch_id", alias: "Филиал" },
      { field: "doctor_id", alias: "Врач" },
    ],
    columnDimension: { field: "status", alias: "Статус" },
    measures: [{ field: "", aggregate: "count", alias: "Визитов" }],
    defaultDatePreset: "this_month",
    dateField: { field: "starts_at", relation: null },
    supportedFilters: ["date", "branch", "doctor", "status"],
  },
  {
    id: "cash_revenue",
    category: "finance",
    name: "Выручка и средний чек",
    subtitle: "Поступления по кассе и дням",
    description: "Сумма принятых оплат и средняя сумма платежа за выбранный период.",
    iconName: "CreditCard",
    mode: "aggregate",
    rootObject: "payment",
    rowDimensions: [{ field: "created_at", alias: "Дата оплаты" }],
    columnDimension: null,
    measures: [
      { field: "amount", aggregate: "sum", alias: "Сумма выручки" },
      { field: "", aggregate: "count", alias: "Количество платежей" },
      { field: "amount", aggregate: "avg", alias: "Средний платеж" },
    ],
    defaultDatePreset: "this_month",
    dateField: { field: "created_at", relation: null },
    supportedFilters: ["date"],
    badge: "Финансы",
  },
  {
    id: "invoices_summary",
    category: "finance",
    name: "Счета клиники",
    subtitle: "Выставленные счета и оплаты",
    description: "Общий объем выставленных счетов клиентам с разделением по статусам оплаты.",
    iconName: "TrendingUp",
    mode: "aggregate",
    rootObject: "invoice",
    rowDimensions: [{ field: "status", alias: "Статус счёта" }],
    columnDimension: null,
    measures: [
      { field: "total", aggregate: "sum", alias: "Общая сумма" },
      { field: "", aggregate: "count", alias: "Количество счетов" },
    ],
    defaultDatePreset: "this_month",
    dateField: { field: "created_at", relation: null },
    supportedFilters: ["date"],
  },
  {
    id: "pets_by_type",
    category: "patients",
    name: "Пациенты по видам животных",
    subtitle: "Собаки, кошки и другие питомцы",
    description: "Структура активной базы пациентов: распределение обращений по видам животных.",
    iconName: "Dog",
    mode: "aggregate",
    rootObject: "pet",
    rowDimensions: [{ field: "type", alias: "Вид животного" }],
    columnDimension: null,
    measures: [{ field: "", aggregate: "count", alias: "Пациентов" }],
    defaultDatePreset: "all_time",
    supportedFilters: ["date"],
  },
  {
    id: "appointments_journal",
    category: "registry",
    name: "Журнал приёмов (Реестр)",
    subtitle: "Хронологический список с филиалом и врачом",
    description: "Полный журнал приёмов: дата и время, филиал клиники, принимающий врач, клиент, питомец, статус и причина обращения.",
    iconName: "FileText",
    mode: "list",
    rootObject: "appointment",
    columns: [
      { field: "starts_at", relation: null, alias: "Дата и время" },
      { field: "branch_id", relation: null, alias: "Филиал" },
      { field: "doctor_id", relation: null, alias: "Врач" },
      { field: "client_id", relation: null, alias: "Владелец" },
      { field: "pet_id", relation: null, alias: "Питомец" },
      { field: "status", relation: null, alias: "Статус" },
      { field: "reason", relation: null, alias: "Причина визита" },
    ],
    defaultDatePreset: "this_month",
    dateField: { field: "starts_at", relation: null },
    supportedFilters: ["date", "branch", "doctor", "status"],
  },
  {
    id: "clients_registry",
    category: "registry",
    name: "Реестр клиентов",
    subtitle: "Контакты, филиалы и статус обслуживания",
    description: "Список клиентов клиники с телефонами, прикреплённым филиалом, городом и датой регистрации.",
    iconName: "Users",
    mode: "list",
    rootObject: "client",
    columns: [
      { field: "full_name", relation: null, alias: "ФИО клиента" },
      { field: "phone", relation: null, alias: "Телефон" },
      { field: "primary_branch_id", relation: null, alias: "Филиал" },
      { field: "city", relation: null, alias: "Город" },
      { field: "status", relation: null, alias: "Статус" },
      { field: "created_at", relation: null, alias: "Дата регистрации" },
    ],
    defaultDatePreset: "all_time",
    dateField: { field: "created_at", relation: null },
    supportedFilters: ["date"],
  },
];