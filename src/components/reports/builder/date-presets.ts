export type DatePresetCode =
  | "all_time"
  | "today"
  | "yesterday"
  | "this_week"
  | "last_week"
  | "this_month"
  | "last_month"
  | "this_quarter"
  | "ytd"
  | "last_30_days"
  | "custom";

export type DatePreset = {
  code: DatePresetCode;
  label: string;
};

export const DATE_PRESETS: DatePreset[] = [
  { code: "all_time", label: "За всё время" },
  { code: "today", label: "Сегодня" },
  { code: "yesterday", label: "Вчера" },
  { code: "this_week", label: "Текущая неделя" },
  { code: "last_week", label: "Прошлая неделя" },
  { code: "this_month", label: "Текущий месяц" },
  { code: "last_month", label: "Прошлый месяц" },
  { code: "this_quarter", label: "Текущий квартал" },
  { code: "ytd", label: "С начала года" },
  { code: "last_30_days", label: "Последние 30 дней" },
  { code: "custom", label: "Свой диапазон" },
];

function pad(num: number): string {
  return String(num).padStart(2, "0");
}

function formatDate(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function calculateDateRange(preset: DatePresetCode, now = new Date()): { start: string; end: string } | null {
  if (preset === "all_time" || preset === "custom") {
    return null;
  }

  const year = now.getFullYear();
  const month = now.getMonth();
  const day = now.getDate();

  switch (preset) {
    case "today": {
      const todayStr = formatDate(now);
      const tomorrow = new Date(year, month, day + 1);
      return { start: todayStr, end: formatDate(tomorrow) };
    }
    case "yesterday": {
      const yest = new Date(year, month, day - 1);
      return { start: formatDate(yest), end: formatDate(now) };
    }
    case "this_week": {
      // Monday as first day of week
      const dayOfWeek = now.getDay() || 7;
      const monday = new Date(year, month, day - (dayOfWeek - 1));
      const nextMonday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 7);
      return { start: formatDate(monday), end: formatDate(nextMonday) };
    }
    case "last_week": {
      const dayOfWeek = now.getDay() || 7;
      const monday = new Date(year, month, day - (dayOfWeek - 1) - 7);
      const nextMonday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 7);
      return { start: formatDate(monday), end: formatDate(nextMonday) };
    }
    case "this_month": {
      const firstDay = new Date(year, month, 1);
      const nextMonth = new Date(year, month + 1, 1);
      return { start: formatDate(firstDay), end: formatDate(nextMonth) };
    }
    case "last_month": {
      const firstDay = new Date(year, month - 1, 1);
      const endDay = new Date(year, month, 1);
      return { start: formatDate(firstDay), end: formatDate(endDay) };
    }
    case "this_quarter": {
      const quarterStartMonth = Math.floor(month / 3) * 3;
      const firstDay = new Date(year, quarterStartMonth, 1);
      const nextQuarter = new Date(year, quarterStartMonth + 3, 1);
      return { start: formatDate(firstDay), end: formatDate(nextQuarter) };
    }
    case "ytd": {
      const firstDay = new Date(year, 0, 1);
      const tomorrow = new Date(year, month, day + 1);
      return { start: formatDate(firstDay), end: formatDate(tomorrow) };
    }
    case "last_30_days": {
      const thirtyDaysAgo = new Date(year, month, day - 30);
      const tomorrow = new Date(year, month, day + 1);
      return { start: formatDate(thirtyDaysAgo), end: formatDate(tomorrow) };
    }
    default:
      return null;
  }
}
