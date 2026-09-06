import React, { useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  ArrowRight,
  CalendarCheck,
  CheckCircle2,
  Compass,
  CreditCard,
  ShieldCheck,
  Sparkles,
  Stethoscope,
} from "lucide-react";
import { Button } from "@/components/ui/button";

interface HeroSectionProps {
  onRegisterClick: () => void;
  onDemoLoginClick?: () => void;
}

interface AppointmentHotspot {
  id: string;
  xPercent: number;
  yPercent: number;
  time: string;
  pet: string;
  breed: string;
  owner: string;
  doctor: string;
  service: string;
  price: string;
  badge: string;
  supplies: string;
}

const hotspots: AppointmentHotspot[] = [
  {
    id: "barsik",
    xPercent: 74.8,
    yPercent: 52.8,
    time: "Пт, 4 сент. 10:30 – 11:15",
    pet: "Барсик (3 года)",
    breed: "Кошка · Британская короткошерстная",
    owner: "Мария Орлова",
    doctor: "Д-р Анна Смирнова · Кабинет 1",
    service: "Первичный терапевтический осмотр",
    price: "2 500 ₽ (Чек 54-ФЗ №1402, СБП)",
    badge: "Приём завершён",
    supplies: "Автосписание: смотровые перчатки (1 пара), антисептик 50мл, термометр",
  },
  {
    id: "kuzya",
    xPercent: 85.5,
    yPercent: 52.8,
    time: "Сб, 5 сент. 10:30 – 11:00",
    pet: "Кузя (1.5 года)",
    breed: "Кот · Европейский короткошерстный",
    owner: "Сергей Котов",
    doctor: "Д-р Михаил Васильев · Кабинет 2",
    service: "Вакцинация Мультифел-4 + бешенство",
    price: "1 750 ₽ (Оплачено картой)",
    badge: "Приём завершён",
    supplies: "Автосписание: Мультифел-4 (партия 0422, годен до 11.2027), шприц 2мл",
  },
];

export const HeroSection: React.FC<HeroSectionProps> = ({
  onRegisterClick,
  onDemoLoginClick,
}) => {
  const [activeHotspot, setActiveHotspot] = useState<string | null>(null);

  const headlineWords = [
    "Heew —",
    "ветеринарная",
    "CRM",
    "для",
    "клиник,",
    "где",
    "ценят",
    "порядок",
    "и",
    "время",
    "врачей",
  ];

  return (
    <section className="relative overflow-hidden pt-8 pb-28 sm:pb-36 lg:pt-14 lg:pb-40 bg-gradient-to-b from-zinc-50/80 via-white to-white dark:from-zinc-950 dark:via-zinc-900 dark:to-zinc-950">
      {/* Точечная сетка фона */}
      <div className="absolute inset-0 bg-[radial-gradient(#e5e7eb_1px,transparent_1px)] [background-size:24px_24px] opacity-40 dark:bg-[radial-gradient(#27272a_1px,transparent_1px)] pointer-events-none" />

      {/* Мягкие рассеянные ambient mesh-градиенты (Pipeliner / Webflow style) */}
      <div className="absolute -top-32 left-1/2 -translate-x-1/2 size-[850px] bg-gradient-to-b from-violet-500/15 via-purple-400/10 to-transparent rounded-full blur-[140px] pointer-events-none" />
      <div className="absolute top-1/4 -left-20 size-[500px] bg-indigo-500/10 rounded-full blur-[130px] pointer-events-none" />
      <div className="absolute top-1/3 -right-20 size-[500px] bg-purple-500/10 rounded-full blur-[130px] pointer-events-none" />

      <div className="relative mx-auto w-[95%] max-w-[1800px] px-2 sm:px-4 lg:px-6">
        <div className="mx-auto max-w-4xl text-center">
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4 }}
            className="inline-flex items-center gap-2 rounded-full border border-zinc-200/80 bg-white/80 px-3.5 py-1.5 text-xs font-semibold text-zinc-800 shadow-xs backdrop-blur-xs dark:border-zinc-800 dark:bg-zinc-900/80 dark:text-zinc-200 mb-5"
          >
            <Sparkles className="size-3.5 text-violet-500" />
            <span>Ветеринарная CRM</span>
            <span className="text-zinc-300 dark:text-zinc-700">·</span>
            <span className="font-medium text-zinc-600 dark:text-zinc-400">
              Новое поколение управления клиникой
            </span>
          </motion.div>

          <h1 className="text-4xl font-extrabold tracking-tight text-zinc-900 sm:text-6xl sm:leading-[1.14] dark:text-white">
            {headlineWords.map((word, index) => (
              <motion.span
                key={index}
                initial={{ opacity: 0, filter: "blur(8px)", y: 15 }}
                animate={{ opacity: 1, filter: "blur(0px)", y: 0 }}
                transition={{
                  duration: 0.4,
                  delay: index * 0.04,
                  ease: [0.16, 1, 0.3, 1],
                }}
                className="inline-block mr-[0.26em] last:mr-0"
              >
                {word}
              </motion.span>
            ))}
          </h1>

          <motion.p
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.4 }}
            className="mx-auto mt-5 max-w-2xl text-base sm:text-lg text-zinc-600 dark:text-zinc-400 font-normal leading-relaxed"
          >
            Быстрое оформление приёма без лишней писанины, склад с автосписанием
            расходников по технологическим картам, касса 54-ФЗ и портал для клиентов клиники.
            Без доплат за ассистентов и скрытых переплат.
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.5 }}
            className="mt-7 flex flex-col sm:flex-row items-center justify-center gap-3.5"
          >
            <Button
              size="lg"
              onClick={onRegisterClick}
              className="w-full sm:w-auto h-12 px-7 rounded-xl font-medium text-sm gap-2 shadow-md bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-100"
            >
              2 месяца бесплатно
              <ArrowRight className="size-4" />
            </Button>
            {onDemoLoginClick && (
              <Button
                size="lg"
                variant="outline"
                onClick={onDemoLoginClick}
                className="w-full sm:w-auto h-12 px-6 rounded-xl font-medium text-sm gap-2 border-violet-200/90 bg-violet-50/60 hover:bg-violet-100/80 text-violet-950 dark:border-violet-800 dark:bg-violet-950/40 dark:text-violet-200 dark:hover:bg-violet-900/60 shadow-xs"
              >
                <Compass className="size-4 text-violet-600 dark:text-violet-400" />
                Войти в демо-клинику
              </Button>
            )}
          </motion.div>

          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.5, delay: 0.6 }}
            className="mt-5 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-zinc-500 dark:text-zinc-400 font-medium"
          >
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400" />
              Без привязки карты
            </span>
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400" />
              Бесплатные ассистенты и администраторы
            </span>
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400" />
              Помощь с переносом базы
            </span>
          </motion.div>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 40, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.8, delay: 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="mt-10 lg:mt-12 relative [perspective:1400px]"
        >
          <div className="relative mx-auto w-full max-w-[1560px] rounded-2xl p-2 sm:p-3 bg-gradient-to-b from-zinc-200/70 via-zinc-100/50 to-white/30 dark:from-zinc-700/40 dark:via-zinc-800/30 dark:to-zinc-900/10 border border-black/[0.08] dark:border-white/[0.1] shadow-2xl [transform:rotateX(4deg)] transition-transform duration-500 hover:[transform:rotateX(0deg)]">
            <div className="relative rounded-xl overflow-hidden bg-white dark:bg-zinc-950 border border-black/5 dark:border-white/5 shadow-inner">
              <div className="flex h-10 items-center justify-between border-b border-black/[0.06] dark:border-white/[0.06] bg-zinc-50/90 dark:bg-zinc-900/90 px-4">
                <div className="flex items-center gap-1.5">
                  <div className="size-2.5 rounded-full bg-zinc-300 dark:bg-zinc-700" />
                  <div className="size-2.5 rounded-full bg-zinc-300 dark:bg-zinc-700" />
                  <div className="size-2.5 rounded-full bg-zinc-300 dark:bg-zinc-700" />
                </div>
                <div className="flex items-center gap-2 rounded-md bg-white dark:bg-zinc-950 px-3 py-1 text-[11px] font-medium text-zinc-500 dark:text-zinc-400 border border-black/[0.04] dark:border-white/[0.04]">
                  <span className="size-1.5 rounded-full bg-emerald-500" />
                  <span>heew.ru</span>
                </div>
                <div className="text-[11px] font-semibold text-zinc-400">
                  Heew CRM
                </div>
              </div>

              <div className="relative aspect-[16/10] w-full overflow-hidden bg-zinc-100 dark:bg-zinc-900">
                <img
                  src="/landing/01-hero-appointments-calendar.png"
                  alt="Интерфейс расписания клиники Heew CRM"
                  className="size-full object-cover object-top"
                  loading="eager"
                />

                {hotspots.map((h) => {
                  const isActive = activeHotspot === h.id;
                  return (
                    <div
                      key={h.id}
                      className="absolute z-20 -translate-x-1/2 -translate-y-1/2"
                      style={{ left: `${h.xPercent}%`, top: `${h.yPercent}%` }}
                    >
                      <button
                        type="button"
                        data-hotspot={h.id}
                        onClick={() => setActiveHotspot(activeHotspot === h.id ? null : h.id)}
                        onMouseEnter={() => setActiveHotspot(h.id)}
                        className="group relative flex size-6 items-center justify-center outline-none cursor-pointer"
                      >
                        <span className="absolute inline-flex size-full animate-ping rounded-full bg-indigo-500 opacity-60" />
                        <span className="relative inline-flex size-3.5 rounded-full bg-indigo-600 shadow-md ring-2 ring-white dark:ring-zinc-950 transition-transform group-hover:scale-125" />
                      </button>

                      <AnimatePresence>
                        {isActive && (
                          <motion.div
                            initial={{ opacity: 0, scale: 0.94, y: 8 }}
                            animate={{ opacity: 1, scale: 1, y: 0 }}
                            exit={{ opacity: 0, scale: 0.94, y: 6 }}
                            className="absolute right-0 bottom-8 z-30 w-72 sm:w-80 rounded-2xl border border-black/[0.08] dark:border-white/[0.12] bg-white/98 dark:bg-zinc-900/98 p-4 text-left shadow-2xl backdrop-blur-md"
                          >
                            <div className="flex items-center justify-between pb-2 border-b border-black/[0.06] dark:border-white/[0.06]">
                              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                                {h.badge}
                              </span>
                              <span className="text-[10px] text-zinc-400 font-mono">{h.time}</span>
                            </div>
                            <div className="mt-2.5">
                              <h4 className="text-sm font-bold text-zinc-900 dark:text-white">{h.pet}</h4>
                              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">{h.breed}</p>
                            </div>
                            <div className="mt-3 pt-2.5 border-t border-black/[0.06] dark:border-white/[0.06] space-y-2 text-[11px]">
                              <div className="flex items-start gap-2 text-zinc-700 dark:text-zinc-300">
                                <Stethoscope className="size-3.5 text-indigo-500 shrink-0 mt-0.5" />
                                <div>
                                  <span className="font-medium">{h.service}</span>
                                  <p className="text-[10px] text-zinc-400">{h.doctor}</p>
                                </div>
                              </div>
                              <div className="flex items-center gap-2 text-zinc-700 dark:text-zinc-300">
                                <CreditCard className="size-3.5 text-emerald-500 shrink-0" />
                                <span className="font-semibold text-zinc-900 dark:text-white">
                                  {h.price}
                                </span>
                              </div>
                              <div className="flex items-start gap-2 text-[10px] text-zinc-500 dark:text-zinc-400 pt-0.5">
                                <ShieldCheck className="size-3.5 text-zinc-400 shrink-0 mt-0.5" />
                                <span>{h.supplies}</span>
                              </div>
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  );
                })}
              </div>
            </div>

            <motion.div
              animate={{ y: [0, -9, 0] }}
              transition={{ duration: 4.4, repeat: Infinity, ease: "easeInOut" }}
              className="absolute -bottom-5 -left-11 sm:-left-7 z-20 flex items-center gap-3 rounded-2xl border border-black/[0.08] dark:border-white/[0.12] bg-white/95 dark:bg-zinc-900/95 p-3.5 shadow-xl backdrop-blur-md"
            >
              <div className="relative flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-400">
                <span className="absolute -top-1 -right-1 flex size-2.5">
                  <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex size-2.5 rounded-full bg-emerald-500" />
                </span>
                <CalendarCheck className="size-5" />
              </div>
              <div className="text-left">
                <p className="text-xs font-semibold text-zinc-900 dark:text-white">Идет прием: Барсик (3 г.)</p>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Д-р Анна Смирнова · Кабинет 1</p>
              </div>
            </motion.div>

            <motion.div
              animate={{ y: [0, 6, 0] }}
              transition={{ duration: 5.4, repeat: Infinity, ease: "easeInOut" }}
              className="absolute -top-10 -right-11 sm:-right-7 z-20 hidden sm:flex items-center gap-3 rounded-2xl border border-black/[0.08] dark:border-white/[0.12] bg-white/95 dark:bg-zinc-900/95 p-3.5 shadow-xl backdrop-blur-md"
            >
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/50 dark:text-indigo-400">
                <CreditCard className="size-5" />
              </div>
              <div className="text-left">
                <p className="text-xs font-semibold text-zinc-900 dark:text-white">Касса 54-ФЗ — Оплачено по СБП</p>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Фискальный чек №1402 · 2 500 ₽</p>
              </div>
            </motion.div>

            <motion.div
              animate={{ y: [0, -6, 0] }}
              transition={{ duration: 6.2, repeat: Infinity, ease: "easeInOut" }}
              className="absolute -bottom-6 right-8 sm:right-16 z-20 hidden md:flex items-center gap-2.5 rounded-xl border border-black/[0.06] dark:border-white/[0.08] bg-zinc-900/90 text-white px-3.5 py-2 shadow-lg backdrop-blur-md text-[11px] font-medium"
            >
              <ShieldCheck className="size-4 text-emerald-400" />
              <span>Склад: автосписание расходников по технологической карте</span>
            </motion.div>
          </div>
        </motion.div>
      </div>
    </section>
  );
};
