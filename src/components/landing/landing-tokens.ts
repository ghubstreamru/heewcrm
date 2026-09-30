/**
 * Дизайн-токены публичных страниц Heew CRM.
 * Источник: docs/landing-audit-and-work-plan.md (раздел 14.3).
 */
export const LANDING_TOKENS = {
  container: "public-container",
  section: "py-16 sm:py-20 lg:py-28",
  introGap: "mb-10 sm:mb-14 lg:mb-16",
  colors: {
    primary: "#5B36E8",
    primaryHover: "#4A2AC9",
    primaryLight: "#F0EDFF",
    textDark: "#172B4D",
    textMuted: "#44546F",
    textSubtle: "#626F86",
    surfaceBg: "#FFFFFF",
    surfaceMuted: "#F7F8FA",
    surfaceSubtle: "#F1F2F4",
    borderSubtle: "rgba(9, 30, 66, 0.08)",
    borderStrong: "rgba(9, 30, 66, 0.14)",
  },
  radius: {
    stage: "rounded-[28px] sm:rounded-[32px] lg:rounded-[36px]",
    panel: "rounded-xl sm:rounded-2xl",
    pill: "rounded-full",
  },
  shadows: {
    stage: "shadow-[0_32px_80px_-24px_rgba(23,43,77,0.12)]",
    panel: "shadow-[0_16px_48px_-12px_rgba(23,43,77,0.10)]",
    floating: "shadow-[0_20px_50px_-16px_rgba(23,43,77,0.22)]",
  },
} as const;
