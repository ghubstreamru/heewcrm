const KEY = "heew_clinic_timezone";
export const clinicTimezone = () =>
  localStorage.getItem(KEY) ||
  Intl.DateTimeFormat().resolvedOptions().timeZone ||
  "Europe/Moscow";
export const setClinicTimezone = (timezone: string) =>
  localStorage.setItem(KEY, timezone);

export const TIMEZONE_NAMES_RU: Record<string, string> = {
  // Россия — все 11 часовых зон и их ключевые города
  "Europe/Kaliningrad": "Калининград",
  "Europe/Moscow": "Москва",
  "Europe/Kirov": "Киров",
  "Europe/Volgograd": "Волгоград",
  "Europe/Minsk": "Минск",
  "Europe/Simferopol": "Симферополь",
  "Europe/Astrakhan": "Астрахань",
  "Europe/Saratov": "Саратов",
  "Europe/Ulyanovsk": "Ульяновск",
  "Europe/Samara": "Самара",
  "Asia/Yekaterinburg": "Екатеринбург",
  "Asia/Omsk": "Омск",
  "Asia/Novosibirsk": "Новосибирск",
  "Asia/Barnaul": "Барнаул",
  "Asia/Tomsk": "Томск",
  "Asia/Novokuznetsk": "Новокузнецк",
  "Asia/Krasnoyarsk": "Красноярск",
  "Asia/Irkutsk": "Иркутск",
  "Asia/Chita": "Чита",
  "Asia/Yakutsk": "Якутск",
  "Asia/Khandyga": "Хандыга",
  "Asia/Vladivostok": "Владивосток",
  "Asia/Ust-Nera": "Усть-Нера",
  "Asia/Magadan": "Магадан",
  "Asia/Sakhalin": "Сахалин",
  "Asia/Srednekolymsk": "Среднеколымск",
  "Asia/Kamchatka": "Камчатка",
  "Asia/Anadyr": "Анадырь",

  // СНГ и ближнее зарубежье
  "Asia/Almaty": "Алматы",
  "Asia/Aqtau": "Актау",
  "Asia/Aqtobe": "Актобе",
  "Asia/Atyrau": "Атырау",
  "Asia/Oral": "Орал",
  "Asia/Qyzylorda": "Кызылорда",
  "Asia/Tashkent": "Ташкент",
  "Asia/Samarkand": "Самарканд",
  "Asia/Bishkek": "Бишкек",
  "Asia/Dushanbe": "Душанбе",
  "Asia/Ashgabat": "Ашхабад",
  "Asia/Baku": "Баку",
  "Asia/Yerevan": "Ереван",
  "Asia/Tbilisi": "Тбилиси",
  "Europe/Kyiv": "Киев",
  "Europe/Kiev": "Киев",
  "Europe/Chisinau": "Кишинёв",

  // Международные
  "Asia/Dubai": "Дубай",
  "Europe/London": "Лондон",
  "Europe/Berlin": "Берлин",
  "Europe/Paris": "Париж",
  "Europe/Rome": "Рим",
  "Europe/Madrid": "Мадрид",
  "Europe/Prague": "Прага",
  "Europe/Warsaw": "Варшава",
  "Europe/Belgrade": "Белград",
  "Europe/Istanbul": "Стамбул",
  "America/New_York": "Нью-Йорк",
  "UTC": "UTC",
};

export const ALL_RUSSIAN_TIMEZONES: [string, string, string][] = [
  ["Europe/Kaliningrad", "Калининград", "UTC+2"],
  ["Europe/Moscow", "Москва", "UTC+3"],
  ["Europe/Kirov", "Киров", "UTC+3"],
  ["Europe/Samara", "Самара", "UTC+4"],
  ["Europe/Saratov", "Саратов", "UTC+4"],
  ["Europe/Ulyanovsk", "Ульяновск", "UTC+4"],
  ["Europe/Astrakhan", "Астрахань", "UTC+4"],
  ["Asia/Yekaterinburg", "Екатеринбург", "UTC+5"],
  ["Asia/Omsk", "Омск", "UTC+6"],
  ["Asia/Novosibirsk", "Новосибирск", "UTC+7"],
  ["Asia/Barnaul", "Барнаул", "UTC+7"],
  ["Asia/Tomsk", "Томск", "UTC+7"],
  ["Asia/Novokuznetsk", "Новокузнецк", "UTC+7"],
  ["Asia/Krasnoyarsk", "Красноярск", "UTC+7"],
  ["Asia/Irkutsk", "Иркутск", "UTC+8"],
  ["Asia/Chita", "Чита", "UTC+9"],
  ["Asia/Yakutsk", "Якутск", "UTC+9"],
  ["Asia/Vladivostok", "Владивосток", "UTC+10"],
  ["Asia/Magadan", "Магадан", "UTC+11"],
  ["Asia/Sakhalin", "Сахалин", "UTC+11"],
  ["Asia/Kamchatka", "Камчатка", "UTC+12"],
  ["Asia/Anadyr", "Анадырь", "UTC+12"],
  ["Europe/Minsk", "Минск", "UTC+3"],
  ["Asia/Almaty", "Алматы", "UTC+5"],
  ["Asia/Tashkent", "Ташкент", "UTC+5"],
  ["Asia/Bishkek", "Бишкек", "UTC+6"],
  ["Asia/Yerevan", "Ереван", "UTC+4"],
  ["Asia/Baku", "Баку", "UTC+4"],
  ["Asia/Tbilisi", "Тбилиси", "UTC+4"],
  ["UTC", "UTC", "UTC+0"],
];

export function getTimeZoneCityRu(timeZone: string, instant?: string | Date): string {
  if (!timeZone) return "—";
  const cleanTz = timeZone.replace(/\s*\([^)]*\)/, "").trim();
  if (TIMEZONE_NAMES_RU[cleanTz]) {
    return TIMEZONE_NAMES_RU[cleanTz];
  }
  const date = instant ? (instant instanceof Date ? instant : new Date(instant)) : new Date();
  const validDate = Number.isNaN(date.getTime()) ? new Date() : date;
  try {
    const parts = new Intl.DateTimeFormat("ru-RU", {
      timeZone: cleanTz,
      timeZoneName: "shortGeneric",
    }).formatToParts(validDate);
    const genericName = parts.find((p) => p.type === "timeZoneName")?.value;
    if (genericName && !genericName.startsWith("GMT") && !genericName.startsWith("UTC")) {
      return genericName;
    }
  } catch {}
  return cleanTz.split("/").pop()?.replace(/_/g, " ") || cleanTz;
}

export function getTimeZoneOffset(timeZone: string, instant?: string | Date): string {
  if (!timeZone) return "";
  const cleanTz = timeZone.replace(/\s*\([^)]*\)/, "").trim();
  const date = instant ? (instant instanceof Date ? instant : new Date(instant)) : new Date();
  const validDate = Number.isNaN(date.getTime()) ? new Date() : date;
  try {
    const parts = new Intl.DateTimeFormat("ru-RU", {
      timeZone: cleanTz,
      timeZoneName: "shortOffset",
    }).formatToParts(validDate);
    const offsetPart = parts.find((part) => part.type === "timeZoneName")?.value;
    if (offsetPart) {
      return offsetPart.replace(/^GMT$/, "UTC+0").replace("GMT", "UTC");
    }
  } catch {}
  return "";
}

export function formatClinicTimeZone(timeZone: string, instant?: string | Date): string {
  if (!timeZone) return "—";
  const city = getTimeZoneCityRu(timeZone, instant);
  const offset = getTimeZoneOffset(timeZone, instant);
  return offset ? `${city} (${offset})` : city;
}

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
