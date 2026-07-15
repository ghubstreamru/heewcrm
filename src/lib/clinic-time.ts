const KEY = "heew_clinic_timezone";
export const clinicTimezone = () =>
  localStorage.getItem(KEY) ||
  Intl.DateTimeFormat().resolvedOptions().timeZone ||
  "Europe/Moscow";
export const setClinicTimezone = (timezone: string) =>
  localStorage.setItem(KEY, timezone);
function normalized(value: string | Date) {
  if (value instanceof Date) return value;
  const text = String(value);
  return new Date(
    /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(text)
      ? `${text.replace(" ", "T")}Z`
      : text,
  );
}
export function formatClinicDateTime(value: string | Date) {
  const date = normalized(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : new Intl.DateTimeFormat("ru-RU", {
        timeZone: clinicTimezone(),
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }).format(date);
}
export function formatClinicDate(value: string | Date) {
  const date = normalized(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : new Intl.DateTimeFormat("ru-RU", {
        timeZone: clinicTimezone(),
        day: "2-digit",
        month: "short",
        year: "numeric",
      }).format(date);
}
