// Единая палитра и дизайн-токены портала владельца Heew Care
// Соответствует стилю Главного экрана (PetsOverview)

export const PET_THEMES = {
  yellow: {
    card: "bg-[#ffe6a8] text-[#3d2f0a]",
    surface: "bg-white/80",
    visualBg: "bg-white/40",
    accent: "text-[#4a3b10]",
    pill: "bg-white/90 text-[#3d2f0a]",
    label: "Медовый",
    dot: "bg-[#ffe6a8] border-[#e6cb85]",
    hex: "#ffe6a8",
    darkHex: "#3d2f0a",
    strokeHex: "#d4a338",
  },
  lilac: {
    card: "bg-[#ddd0f1] text-[#341d57]",
    surface: "bg-white/80",
    visualBg: "bg-white/40",
    accent: "text-[#37215b]",
    pill: "bg-white/90 text-[#341d57]",
    label: "Лавандовый",
    dot: "bg-[#ddd0f1] border-[#c4b5dc]",
    hex: "#ddd0f1",
    darkHex: "#341d57",
    strokeHex: "#9d86c7",
  },
  mint: {
    card: "bg-[#d9ecea] text-[#133c38]",
    surface: "bg-white/80",
    visualBg: "bg-white/40",
    accent: "text-[#17423e]",
    pill: "bg-white/90 text-[#133c38]",
    label: "Мятный",
    dot: "bg-[#d9ecea] border-[#b8d6d3]",
    hex: "#d9ecea",
    darkHex: "#133c38",
    strokeHex: "#5da8a0",
  },
  peach: {
    card: "bg-[#fed7aa] text-[#4a2408]",
    surface: "bg-white/80",
    visualBg: "bg-white/40",
    accent: "text-[#5e2d0a]",
    pill: "bg-white/90 text-[#4a2408]",
    label: "Персиковый",
    dot: "bg-[#fed7aa] border-[#e5bc8c]",
    hex: "#fed7aa",
    darkHex: "#4a2408",
    strokeHex: "#e59a68",
  },
} as const;

export type ThemeKey = keyof typeof PET_THEMES;

export function getPetTheme(
  petOrAccent?:
    | { preferences?: { accent?: string }; accent?: string; theme?: string }
    | string
    | null,
  index = 0,
) {
  let chosen: string | undefined;
  if (typeof petOrAccent === "string") {
    chosen = petOrAccent;
  } else if (petOrAccent && typeof petOrAccent === "object") {
    chosen =
      petOrAccent.preferences?.accent ||
      petOrAccent.accent ||
      petOrAccent.theme;
  }

  if (chosen && chosen !== "auto" && PET_THEMES[chosen as ThemeKey]) {
    return PET_THEMES[chosen as ThemeKey];
  }

  const defaultKeys: ThemeKey[] = ["yellow", "lilac", "mint", "peach"];
  return PET_THEMES[defaultKeys[index % defaultKeys.length]];
}

// Статусные бейджи в пастельных тонах Heew Care (Zero-Emoji Standard)
export const PORTAL_BADGES = {
  // Положительные / завершённые / отличные статусы -> Мятный
  success: {
    pill: "bg-[#d9ecea] text-[#133c38] border border-[#b8d6d3]/60",
    dot: "bg-[#133c38]",
  },
  // Внимание / в процессе / нейтральные статусы -> Лавандовый или Медовый
  warning: {
    pill: "bg-[#ffe6a8] text-[#3d2f0a] border border-[#e6cb85]/60",
    dot: "bg-[#3d2f0a]",
  },
  neutral: {
    pill: "bg-[#ddd0f1] text-[#341d57] border border-[#c4b5dc]/60",
    dot: "bg-[#341d57]",
  },
  // Тревожные / требующие срочной оплаты / отклоненные -> Персиковый
  danger: {
    pill: "bg-[#fed7aa] text-[#4a2408] border border-[#e5bc8c]/60",
    dot: "bg-[#4a2408]",
  },
  // Архивные / отмененные
  muted: {
    pill: "bg-black/[0.05] text-[#202326]/70 border border-black/[0.05]",
    dot: "bg-black/40",
  },
} as const;
