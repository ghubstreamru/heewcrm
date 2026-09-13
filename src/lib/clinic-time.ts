const KEY = "heew_clinic_timezone";
export const clinicTimezone = () =>
  localStorage.getItem(KEY) ||
  Intl.DateTimeFormat().resolvedOptions().timeZone ||
  "Europe/Moscow";
export const setClinicTimezone = (timezone: string) =>
  localStorage.setItem(KEY, timezone);

export function clinicDateTimeLocalToIso(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);
  if (!match) return "";
  const [, year, month, day, hour, minute] = match;
  const localAsUtc = Date.UTC(+year, +month - 1, +day, +hour, +minute);
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: clinicTimezone(), year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(new Date(localAsUtc));
  const values = Object.fromEntries(parts.filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
  const renderedAsUtc = Date.UTC(+values.year, +values.month - 1, +values.day, +values.hour, +values.minute, +values.second);
  return new Date(localAsUtc - (renderedAsUtc - localAsUtc)).toISOString();
}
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
