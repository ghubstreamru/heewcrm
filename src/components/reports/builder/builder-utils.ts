import type { ReportObject, Ref } from "./types";

export function getFieldLabel(object: ReportObject | undefined, ref: Ref): string {
  if (!object || !ref.field) return ref.alias || "Поле";
  if (!ref.relation) {
    return object.fields.find((f) => f.code === ref.field)?.label || ref.field;
  }
  const relation = object.relations.find((r) => r.code === ref.relation);
  const targetField = relation?.fields.find((f) => f.code === ref.field);
  return `${relation?.label || ref.relation} → ${targetField?.label || ref.field}`;
}
