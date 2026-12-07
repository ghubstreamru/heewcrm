import { clinicalTextPreview } from "@/components/medical/clinical-rich-editor";
import type { ClinicalPetSummary } from "@/components/medical/clinical-pet-header";
import { formatClinicDateTime } from "@/lib/clinic-time";

export interface RecordRow {
  id: number;
  clientId: number;
  petId: number;
  appointmentId: number | null;
  episodeId: string | null;
  clientName: string;
  petName: string;
  petType: string;
  petBreed: string;
  petBirthday: string | null;
  doctorName: string;
  authorName: string;
  recordType: string;
  complaint: string;
  diagnosis: string;
  status: "draft" | "completed" | "archived";
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  addendaCount: number;
  itemsCount: number;
  attachmentsCount: number;
  description: string;
  recommendation: string;
  weight: number | null;
  temperature: number | null;
}
export interface StructuredDiagnosis {
  id: string;
  diagnosisId: string;
  code: string;
  label: string;
  status: "preliminary" | "confirmed";
  clinicalNote: string;
  createdAt: string;
  confirmedAt: string | null;
  authorName: string | null;
  confirmedByName: string | null;
  catalogStatus: "active" | "deactivated" | null;
}
export interface InvoiceSummary {
  id: number;
  status: string;
  amount: number;
  paidAmount: number;
}
export interface Detail {
  record: RecordRow & {
    description: string;
    recommendation: string;
    weight: number | null;
    temperature: number | null;
  };
  versions: Array<{
    id: number;
    version: number;
    changeNote: string;
    createdAt: string;
    authorName: string;
    snapshot: Record<string, unknown>;
  }>;
  addenda: Array<{
    id: number;
    content: string;
    createdAt: string;
    authorName: string;
  }>;
  items: Array<{
    id: number;
    itemType: string;
    name: string;
    details: string;
    dosage: string;
    frequency: string;
    duration: string;
  }>;
  structuredDiagnoses: StructuredDiagnosis[];
  conditions: Array<{
    id: number;
    conditionType: string;
    name: string;
    details: string;
    status: string;
  }>;
  attachments: Array<{
    id: number;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    caption: string;
    createdAt: string;
  }>;
  clinicalSummary: ClinicalPetSummary;
  invoice: InvoiceSummary | null;
}
export type { ClinicalPetSummary };
export interface SnapshotRecord {
  complaint?: string;
  diagnosis?: string;
  description?: string;
  recommendation?: string;
  weight?: number | null;
  temperature?: number | null;
  recordType?: string;
}
export interface SnapshotItem {
  id?: number | string;
  itemType?: string;
  name?: string;
  details?: string;
  dosage?: string;
  frequency?: string;
  duration?: string;
}
export interface SnapshotDiagnosis {
  id?: number | string;
  code?: string;
  label?: string;
  status?: string;
}
export interface SnapshotAddendum {
  id?: number | string;
  content?: string;
  createdAt?: string;
  authorName?: string | null;
}
export interface SnapshotAttachment {
  id?: number | string;
  fileName?: string;
}
export interface LegalVersionSnapshot {
  record?: SnapshotRecord | null;
  items?: SnapshotItem[] | null;
  diagnoses?: SnapshotDiagnosis[] | null;
  addenda?: SnapshotAddendum[] | null;
  attachments?: SnapshotAttachment[] | null;
  document?: Record<string, unknown> | null;
}
export interface LegalEnvelope {
  integrity: "valid" | "invalid";
  versions: Array<{
    id: string;
    versionNumber: number;
    versionKind: "final" | "correction";
    correctionReason: string;
    snapshotHash: string;
    integrity: "valid" | "invalid";
    createdAt: string;
    snapshot: LegalVersionSnapshot | null;
    signatures: Array<{
      id: string;
      purpose: "author_approval" | "clinical_correction" | "document_issue";
      method: string;
      signedAt: string;
      integrity: "valid" | "invalid";
      signer: { membershipId?: number; name?: string; roles?: Array<{ name: string }> };
    }>;
  }>;
}
export interface MedicalRecordsSummary {
  totalActive: number;
  drafts: number;
  myDrafts: number;
  completed7d: number;
  archived: number;
}
export const recordTypes: Record<string, string> = {
  consultation: "Консультация",
  procedure: "Процедура",
  diagnostic: "Диагностика",
  laboratory: "Лаборатория",
  surgery: "Операция",
  vaccination: "Вакцинация",
  other: "Другое",
};
export const itemTypes: Record<string, string> = {
  diagnosis: "Диагноз",
  prescription: "Назначение",
  procedure: "Процедура",
  medication: "Препарат",
};
export const invoiceStatuses: Record<string, string> = {
  draft: "Черновик",
  open: "Выставлен",
  partial: "Частично оплачен",
  paid: "Оплачен",
  overdue: "Просрочен",
  cancelled: "Отменён",
};
export function recordStatusBadge(status: RecordRow["status"]) {
  if (status === "completed")
    return {
      label: "Завершена",
      dotClassName: "bg-[#0F766E]",
      textClassName: "text-[#0F766E]",
      className: "bg-[#E6F4F2] text-[#0F766E]",
    };
  if (status === "archived")
    return {
      label: "В архиве",
      dotClassName: "bg-[#98A2B3]",
      textClassName: "text-[#868C98]",
      className: "bg-[#F2F4F7] text-[#525866]",
    };
  return {
    label: "Черновик",
    dotClassName: "bg-[#98A2B3]",
    textClassName: "text-[#525866]",
    className: "bg-[#F2F4F7] text-[#111318]",
  };
}
const ruPluralRules = new Intl.PluralRules("ru-RU");
export function pluralRu(count: number, one: string, few: string, many: string) {
  const form = ruPluralRules.select(Math.abs(count));
  const formatted = new Intl.NumberFormat("ru-RU").format(count);
  if (form === "one") return `${formatted} ${one}`;
  if (form === "few") return `${formatted} ${few}`;
  return `${formatted} ${many}`;
}
export function cleanDoctorName(name: string | null | undefined) {
  return String(name || "")
    .replace(/^Д-р\s+/i, "")
    .replace(/\s*\([^)]*\)\s*$/, "")
    .trim();
}
export async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", ...options });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Ошибка запроса");
  return data;
}
export const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});
export const date = (value: string) => formatClinicDateTime(value);
export const money = (value: number) =>
  new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency: "RUB",
    maximumFractionDigits: 2,
  }).format(value || 0);
export const isImage = (mimeType: string) => mimeType.startsWith("image/");
export const fileSize = (bytes: number) =>
  bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} МБ`
    : `${Math.max(1, Math.round(bytes / 1024))} КБ`;
export const readAsDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(`Не удалось прочитать ${file.name}`));
    reader.readAsDataURL(file);
  });

export interface VersionDiff {
  fieldDiffs: Array<{ label: string; before: string; after: string }>;
  notes: Array<{ kind: "added" | "removed" | "changed"; text: string }>;
}
const snapshotText = (value: unknown) =>
  clinicalTextPreview(typeof value === "string" ? value : value == null ? "" : String(value));
export function buildVersionDiff(
  current: LegalVersionSnapshot | null,
  previous: LegalVersionSnapshot | null,
): VersionDiff | null {
  if (!previous) return null;
  const fieldLabels: Array<[keyof SnapshotRecord, string]> = [
    ["complaint", "Жалобы"],
    ["description", "Осмотр"],
    ["diagnosis", "Диагноз"],
    ["recommendation", "Рекомендации"],
    ["weight", "Вес"],
    ["temperature", "Температура"],
    ["recordType", "Тип записи"],
  ];
  const fieldDiffs = fieldLabels
    .filter(([key]) => {
      const before = current?.record?.[key];
      const after = previous.record?.[key];
      return String(before ?? "") !== String(after ?? "");
    })
    .map(([key, label]) => ({
      label,
      before:
        key === "recordType"
          ? recordTypes[String(previous.record?.[key] || "")] || "—"
          : key === "weight"
            ? previous.record?.[key] != null
              ? `${previous.record?.[key]} кг`
              : "—"
            : key === "temperature"
              ? previous.record?.[key] != null
                ? `${previous.record?.[key]} °C`
                : "—"
              : snapshotText(previous.record?.[key]) || "—",
      after:
        key === "recordType"
          ? recordTypes[String(current?.record?.[key] || "")] || "—"
          : key === "weight"
            ? current?.record?.[key] != null
              ? `${current?.record?.[key]} кг`
              : "—"
            : key === "temperature"
              ? current?.record?.[key] != null
                ? `${current?.record?.[key]} °C`
                : "—"
              : snapshotText(current?.record?.[key]) || "—",
    }));
  const notes: VersionDiff["notes"] = [];
  const byId = <T extends { id?: number | string }>(list: T[] | null | undefined) =>
    new Map((list || []).map((item) => [String(item.id ?? ""), item] as const));
  const currentItemMap = byId(current?.items);
  const previousItemMap = byId(previous.items);
  for (const [id, item] of currentItemMap) {
    const before = previousItemMap.get(id);
    if (!before) {
      notes.push({ kind: "added", text: `Добавлено назначение: ${snapshotText(item?.name) || "без названия"}` });
    } else if (
      ["name", "details", "dosage", "frequency", "duration"].some(
        (field) => String((item as Record<string, unknown>)?.[field] ?? "") !== String((before as Record<string, unknown>)?.[field] ?? ""),
      )
    ) {
      notes.push({ kind: "changed", text: `Изменено назначение: ${snapshotText(item?.name) || "без названия"}` });
    }
  }
  for (const [id, item] of previousItemMap) {
    if (!currentItemMap.has(id))
      notes.push({ kind: "removed", text: `Удалено назначение: ${snapshotText(item?.name) || "без названия"}` });
  }
  const currentDiagnosisMap = byId(current?.diagnoses);
  const previousDiagnosisMap = byId(previous.diagnoses);
  for (const [id, item] of currentDiagnosisMap) {
    const before = previousDiagnosisMap.get(id);
    if (!before) {
      notes.push({ kind: "added", text: `Добавлен диагноз: ${snapshotText(item?.label) || snapshotText(item?.code) || "без названия"}` });
    } else if (String(item?.status || "") !== String(before?.status || "")) {
      notes.push({
        kind: "changed",
        text: `Диагноз «${snapshotText(item?.label) || "без названия"}»: ${before?.status === "confirmed" ? "подтверждённый" : "предварительный"} → ${item?.status === "confirmed" ? "подтверждённый" : "предварительный"}`,
      });
    }
  }
  for (const [id, item] of previousDiagnosisMap) {
    if (!currentDiagnosisMap.has(id))
      notes.push({ kind: "removed", text: `Удалён диагноз: ${snapshotText(item?.label) || snapshotText(item?.code) || "без названия"}` });
  }
  const currentAddenda = byId(current?.addenda);
  const previousAddenda = byId(previous.addenda);
  const newAddenda = [...currentAddenda.keys()].filter((id) => !previousAddenda.has(id));
  if (newAddenda.length)
    notes.push({ kind: "added", text: `Добавлено дополнений: ${newAddenda.length}` });
  const currentAttachments = byId(current?.attachments);
  const previousAttachments = byId(previous.attachments);
  for (const [id, item] of currentAttachments) {
    if (!previousAttachments.has(id))
      notes.push({ kind: "added", text: `Добавлен файл: ${snapshotText(item?.fileName) || "без имени"}` });
  }
  for (const [id, item] of previousAttachments) {
    if (!currentAttachments.has(id))
      notes.push({ kind: "removed", text: `Удалён файл: ${snapshotText(item?.fileName) || "без имени"}` });
  }
  if (!fieldDiffs.length && !notes.length) return null;
  return { fieldDiffs, notes };
}
