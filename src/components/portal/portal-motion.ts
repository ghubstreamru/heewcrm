import type { Transition, Variants } from "motion/react";

export const motionSpring = {
  // Мягкая и упругая пружина для кнопок, табов и микро-отклика
  snappy: {
    type: "spring",
    stiffness: 420,
    damping: 30,
    mass: 0.8,
  } satisfies Transition,

  // Шелковистая кинематика выката мобильной шторки (нативная кривая iOS/Android Sheet)
  sheet: {
    type: "tween",
    duration: 0.28,
    ease: [0.32, 0.72, 0, 1],
  } satisfies Transition,

  // Мягкий и быстрый переход для десктопа (без рывков и наложений)
  desktopTransition: {
    type: "tween",
    duration: 0.2,
    ease: [0.16, 1, 0.3, 1],
  } satisfies Transition,

  // Пружина для карточек
  card: {
    type: "spring",
    stiffness: 340,
    damping: 26,
  } satisfies Transition,
} as const;

export const containerVariants: Variants = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: {
      staggerChildren: 0.04,
      delayChildren: 0.02,
    },
  },
};

export const itemVariants: Variants = {
  hidden: { opacity: 0, y: 10 },
  show: {
    opacity: 1,
    y: 0,
    transition: {
      duration: 0.26,
      ease: [0.16, 1, 0.3, 1],
    },
  },
};

export const cardGestures = {
  whileHover: { y: -3, transition: { duration: 0.2, ease: "easeOut" } },
  whileTap: { scale: 0.975, transition: { duration: 0.1 } },
} as const;

export const buttonGestures = {
  whileTap: { scale: 0.965, transition: { duration: 0.1 } },
} as const;

export function shouldDismissSheet(offsetY: number, velocityY: number): boolean {
  return offsetY > 100 || velocityY > 350;
}
