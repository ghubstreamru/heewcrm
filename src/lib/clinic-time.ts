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
const TIMEZONE_LABELS_RU: Record<string, string> = {
  "Europe/Kaliningrad": "Калининград (UTC+2)",
  "Europe/Moscow": "Москва (UTC+3)",
  "Europe/Minsk": "Минск (UTC+3)",
  "Europe/Samara": "Самара (UTC+4)",
  "Asia/Yekaterinburg": "Екатеринбург (UTC+5)",
  "Asia/Almaty": "Алматы (UTC+5)",
  "Asia/Omsk": "Омск (UTC+6)",
  "Asia/Novosibirsk": "Новосибирск (UTC+7)",
  "Asia/Krasnoyarsk": "Красноярск (UTC+7)",
  "Asia/Irkutsk": "Иркутск (UTC+8)",
  "Asia/Yakutsk": "Якутск (UTC+9)",
  "Asia/Vladivostok": "Владивосток (UTC+10)",
  "Asia/Magadan": "Магадан (UTC+11)",
  "Asia/Kamchatka": "Камчатка (UTC+12)",
};

export function formatTimeZoneRu(timeZone: string, instant: string | Date = new Date()) {
  if (!timeZone) return "Москва (UTC+3)";
  if (TIMEZONE_LABELS_RU[timeZone]) return TIMEZONE_LABELS_RU[timeZone];
  try {
    const date = instant instanceof Date ? instant : new Date(instant);
    const offset = new Intl.DateTimeFormat("ru-RU", {
      timeZone,
      timeZoneName: "shortOffset",
    })
      .formatToParts(Number.isNaN(date.getTime()) ? new Date() : date)
      .find((part) => part.type === "timeZoneName")?.value;
    if (offset) return offset.replace("GMT", "UTC");
  } catch {
    // fallback below
  }
  return "Местное время клиники";
}

export function formatIsoDateRu(value: string | null | undefined) {
  if (!value) return "—";
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value).trim());
  if (match) return `${match[3]}.${match[2]}.${match[1]}`;
  const date = normalized(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: clinicTimezone(),
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

export function formatClinicDate(value: string | Date) {
  const date = normalized(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : new Intl.DateTimeFormat("ru-RU", {
        timeZone: clinicTimezone(),
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      }).format(date);
}
