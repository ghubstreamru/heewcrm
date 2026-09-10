import type { Ref, Measure } from "./types";
import type { DatePresetCode } from "./date-presets";

export type ReportTemplate = {
  id: string;
  name: string;
  description: string;
  mode: "aggregate" | "list";
  rootObject: string;
  columns?: Ref[];
  rowDimensions?: Ref[];
  columnDimension?: Ref | null;
  measures?: Measure[];
  datePreset: DatePresetCode;
  dateField?: Ref;
};

export const CLINIC_REPORT_TEMPLATES: ReportTemplate[] = [
  {
    id: "doctors_workload",
    name: "Выработка врачей",
    description: "Количество визитов по докторам за период",
    mode: "aggregate",
    rootObject: "appointment",
    rowDimensions: [{ field: "doctor_id", alias: "Врач" }],
    columnDimension: null,
    measures: [{ field: "", aggregate: "count", alias: "Приёмов" }],
    datePreset: "this_month",
    dateField: { field: "starts_at", relation: null },
  },
  {
    id: "branch_matrix",
    name: "Приёмы по филиалам и статусам",
    description: "Сводная матрица: филиалы по строкам, статусы по колонкам",
    mode: "aggregate",
    rootObject: "appointment",
    rowDimensions: [{ field: "branch_id", alias: "Филиал" }],
    columnDimension: { field: "status", alias: "Статус" },
    measures: [{ field: "", aggregate: "count", alias: "Количество" }],
    datePreset: "this_month",
    dateField: { field: "starts_at", relation: null },
  },
  {
    id: "appointments_registry",
    name: "Журнал приёмов (Реестр)",
    description: "Детальный список визитов: дата, врач, пациент, владелец",
    mode: "list",
    rootObject: "appointment",
    columns: [
      { field: "starts_at", relation: null, alias: "Дата приёма" },
      { field: "doctor_id", relation: null, alias: "Врач" },
      { field: "client_id", relation: null, alias: "Клиент" },
      { field: "pet_id", relation: null, alias: "Питомец" },
      { field: "status", relation: null, alias: "Статус" },
      { field: "reason", relation: null, alias: "Причина" },
    ],
    datePreset: "this_month",
    dateField: { field: "starts_at", relation: null },
  },
  {
    id: "cash_payments",
    name: "Оплаты и выручка",
    description: "Кассовые поступления и суммы оплат",
    mode: "aggregate",
    rootObject: "payment",
    rowDimensions: [{ field: "created_at", alias: "Дата" }],
    columnDimension: null,
    measures: [
      { field: "amount", aggregate: "sum", alias: "Сумма выручки" },
      { field: "", aggregate: "count", alias: "Количество оплат" },
    ],
    datePreset: "this_month",
    dateField: { field: "created_at", relation: null },
  },
  {
    id: "pets_registry",
    name: "Пациенты клиники",
    description: "Картотека питомцев с кличками, породами и владельцами",
    mode: "list",
    rootObject: "pet",
    columns: [
      { field: "alias", relation: null, alias: "Кличка" },
      { field: "type", relation: null, alias: "Вид" },
      { field: "breed", relation: null, alias: "Порода" },
      { field: "client_id", relation: null, alias: "Владелец" },
      { field: "status", relation: null, alias: "Статус" },
    ],
    datePreset: "all_time",
  },
];
