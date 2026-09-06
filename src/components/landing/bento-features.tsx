import React, { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  Boxes,
  CreditCard,
  HeartPulse,
  Sparkles,
  Smartphone,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { cn } from "@/lib/utils";

interface SlideData {
  id: string;
  number: string;
  category: string;
  accentColor: string;
  badgeBg: string;
  badgeBorder: string;
  badgeText: string;
  glowColor: string;
  title: string;
  description: string;
  chips: string[];
  imageSrc: string;
  imageAlt: string;
  floatingBadge: {
    icon: React.ComponentType<{ className?: string }>;
    title: string;
    subtitle: string;
  };
  isMobileMockup?: boolean;
  mobileOverlaySrc?: string;
}

export const BentoFeatures: React.FC = () => {
  const desktopTrackRef = useRef<HTMLDivElement>(null);
  const mobileCarouselRef = useRef<HTMLDivElement>(null);
  const [activeIdx, setActiveIdx] = useState(0);
  const [mobileIdx, setMobileIdx] = useState(0);

  const slides: SlideData[] = [
    {
      id: "soap",
      number: "01",
      category: "Электронная медкарта",
      accentColor: "#10b981",
      badgeBg: "bg-emerald-50 dark:bg-emerald-950/60",
      badgeBorder: "border-emerald-200/80 dark:border-emerald-800/40",
      badgeText: "text-emerald-700 dark:text-emerald-400",
      glowColor: "from-emerald-500/20 via-teal-500/10 to-transparent",
      title: "Электронная медкарта и приём за 2 минуты",
      description:
        "Врач заполняет структурированный осмотр без бумажной рутины. Система автоматически пересчитывает дозировки препаратов по весу, списывает медикаменты со склада и передаёт счёт на кассу. Лист назначений сразу доступен владельцу.",
      chips: [
        "Осмотр и витальные показатели в едином окне",
        "Авторасчёт дозировок препаратов по весу питомца",
        "Лист назначений сразу в телефоне владельца и на печати",
      ],
      imageSrc: "/landing/02-soap-clinical-record.png",
      imageAlt: "Рабочее место ветеринарного врача Heew CRM",
      floatingBadge: {
        icon: HeartPulse,
        title: "Приём завершён",
        subtitle: "Назначения в карте и чеке",
      },
    },
    {
      id: "warehouse",
      number: "02",
      category: "Партионный учёт",
      accentColor: "#f59e0b",
      badgeBg: "bg-amber-50 dark:bg-amber-950/60",
      badgeBorder: "border-amber-200/80 dark:border-amber-800/40",
      badgeText: "text-amber-700 dark:text-amber-400",
      glowColor: "from-amber-500/20 via-orange-500/10 to-transparent",
      title: "Склад FEFO и списание по техкартам",
      description:
        "Автоматическое списание медикаментов с наименьшим остаточным сроком годности при оказании услуги на приёме. Полный контроль серий, партий и сроков защищает клинику от просрочки и бесконечных ревизий.",
      chips: [
        "FEFO-списание по партиям",
        "Техкарты процедур и операций",
        "Контроль критических остатков",
      ],
      imageSrc: "/landing/03-fefo-inventory-stock.png",
      imageAlt: "Учет партий и сроков годности FEFO Heew CRM",
      floatingBadge: {
        icon: Boxes,
        title: "FEFO-списание",
        subtitle: "Партия #2024-08 списана",
      },
    },
    {
      id: "cashier",
      number: "03",
      category: "Финансы и 54-ФЗ",
      accentColor: "#0284c7",
      badgeBg: "bg-sky-50 dark:bg-sky-950/60",
      badgeBorder: "border-sky-200/80 dark:border-sky-800/40",
      badgeText: "text-sky-700 dark:text-sky-400",
      glowColor: "from-sky-500/20 via-blue-500/10 to-transparent",
      title: "Касса 54-ФЗ, СБП и расчет зарплаты",
      description:
        "Мгновенная оплата по динамическому QR-коду СБП прямо с экрана терминала, банковские карты и наличные. Контроль смен, авансы, фискальные чеки ФФД 1.2 и автоматический расчет сдельной зарплаты врачей.",
      chips: [
        "Динамический QR-код СБП",
        "Фискализация чеков 54-ФЗ",
        "Авторасчет сдельной зарплаты",
      ],
      imageSrc: "/landing/04-cashier-54fz-billing.png",
      imageAlt: "Кассовый контур и счета 54-ФЗ Heew CRM",
      floatingBadge: {
        icon: CreditCard,
        title: "Оплата по СБП",
        subtitle: "Чек №1402 · 2 500 ₽ фискализирован",
      },
    },
    {
      id: "portal",
      number: "04",
      category: "Клиентский сервис",
      accentColor: "#8b5cf6",
      badgeBg: "bg-violet-50 dark:bg-violet-950/60",
      badgeBorder: "border-violet-200/80 dark:border-violet-800/40",
      badgeText: "text-violet-700 dark:text-violet-400",
      glowColor: "from-violet-500/20 via-purple-500/10 to-transparent",
      title: "Удобный кабинет владельца",
      description:
        "Электронный ветпаспорт, назначения врача, напоминания о плановых вакцинациях и онлайн-запись 24/7. Доступен в браузере на компьютере и в виде быстрого приложения PWA на смартфоне владельца.",
      chips: [
        "Доступ с компьютера и телефона 24/7",
        "Электронный ветпаспорт и лист назначений",
        "Онлайн-запись и напоминания о вакцинациях",
      ],
      imageSrc: "/landing/05-b2c-client-portal-desktop.png",
      imageAlt: "Кабинет владельца Heew Care — версия для компьютера",
      mobileOverlaySrc: "/landing/05-b2c-client-portal-mobile.png",
      floatingBadge: {
        icon: Smartphone,
        title: "Heew Care Web & PWA",
        subtitle: "Синхронизация ПК и смартфона",
      },
    },
  ];

  // Нативная скролл-привязка без перехвата колесика мыши (passive scroll + rAF)
  useEffect(() => {
    let ticking = false;

    const updateProgress = () => {
      if (!desktopTrackRef.current) return;
      const rect = desktopTrackRef.current.getBoundingClientRect();
      const scrollableDist = desktopTrackRef.current.offsetHeight - window.innerHeight;
      if (scrollableDist <= 0) return;

      const scrolled = -rect.top;
      const progress = Math.max(0, Math.min(0.9999, scrolled / scrollableDist));
      const nextIdx = Math.floor(progress * slides.length);
      setActiveIdx((prev) => (prev !== nextIdx ? nextIdx : prev));
      ticking = false;
    };

    const onScroll = () => {
      if (!ticking) {
        window.requestAnimationFrame(updateProgress);
        ticking = true;
      }
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    updateProgress();

    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [slides.length]);

  const handleSelectDesktopSlide = (index: number) => {
    if (!desktopTrackRef.current) return;
    const rect = desktopTrackRef.current.getBoundingClientRect();
    const scrollTop = window.scrollY || document.documentElement.scrollTop;
    const trackTop = rect.top + scrollTop;
    const trackHeight = desktopTrackRef.current.offsetHeight;
    const viewportHeight = window.innerHeight;
    const scrollableDist = trackHeight - viewportHeight;

    if (scrollableDist <= 0) return;

    const targetFraction = index / (slides.length - 1);
    const targetY = trackTop + targetFraction * scrollableDist;

    window.scrollTo({
      top: targetY,
      behavior: "smooth",
    });
    setActiveIdx(index);
  };

  const handleMobileScroll = () => {
    const container = mobileCarouselRef.current;
    if (!container) return;
    const scrollLeft = container.scrollLeft;
    const cardWidth = container.offsetWidth * 0.85;
    const newIdx = Math.round(scrollLeft / cardWidth);
    setMobileIdx(Math.max(0, Math.min(slides.length - 1, newIdx)));
  };

  const scrollToMobileSlide = (index: number) => {
    const container = mobileCarouselRef.current;
    if (!container) return;
    const card = container.children[index] as HTMLElement | undefined;
    if (card) {
      container.scrollTo({
        left: card.offsetLeft - 16,
        behavior: "smooth",
      });
      setMobileIdx(index);
    }
  };

  const current = slides[activeIdx];

  return (
    <section id="features" className="relative bg-white dark:bg-zinc-950">
      {/* 1. Блок заголовка НАД слайдером — обычный блок на странице */}
      <div className="relative pt-20 pb-14 sm:pt-24 sm:pb-18 lg:pt-32 lg:pb-24 px-4 sm:px-6 lg:px-8 text-center max-w-4xl mx-auto">
        <div className="inline-flex items-center gap-2 rounded-full border border-black/[0.08] bg-zinc-100/80 px-3.5 py-1 text-xs font-semibold text-zinc-800 dark:border-white/[0.1] dark:bg-zinc-900 dark:text-zinc-200 mb-4">
          <Sparkles className="size-3.5 text-indigo-500" />
          <span>Единый рабочий процесс</span>
        </div>
        <h2 className="text-3xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight text-zinc-900 dark:text-white leading-[1.12]">
          Меньше рутины — больше внимания пациентам
        </h2>
        <p className="mt-4 text-base sm:text-lg lg:text-xl text-zinc-600 dark:text-zinc-400 max-w-2xl mx-auto leading-relaxed">
          Система берёт на себя рутинные расчёты дозировок, списание партий
          со склада по срокам годности и формирование чеков на кассе,
          освобождая время врачей для клинической работы.
        </p>
      </div>

      {/* 2. ДЕСКТОПНЫЙ ВАРИАНТ: Нативный Sticky Scroll (>= lg) */}
      <div
        ref={desktopTrackRef}
        id="features-slider"
        className="relative hidden lg:block h-[340vh] w-full"
      >
        <div className="sticky top-0 h-screen w-full flex items-center justify-center overflow-hidden border-b border-black/[0.06] dark:border-white/[0.06]">
          {/* Динамический атмосферный фон (ambient glow) */}
          <div
            className={cn(
              "absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-[1500px] h-[600px] bg-gradient-to-tr opacity-55 blur-[200px] pointer-events-none transition-all duration-700 ease-out",
              current.glowColor
            )}
          />

          <div className="relative mx-auto w-[95%] max-w-[1800px] px-2 sm:px-4 lg:px-6 flex flex-col justify-center">
            <div className="w-full grid grid-cols-12 gap-8 lg:gap-12 xl:gap-14 items-center">
              {/* ЛЕВАЯ КОЛОНКА: Парящий текст (4 колонки) */}
              <div className="col-span-4 relative z-10 flex flex-col justify-center">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={`text-${current.id}`}
                    initial={{ opacity: 0, y: 14 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -14 }}
                    transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                    className="space-y-4 lg:space-y-5"
                  >
                    {/* Категория и индикаторы шагов */}
                    <div className="flex items-center justify-between gap-3">
                      <span
                        className={cn(
                          "text-xs font-bold uppercase tracking-wider px-3 py-1 rounded-xl border shadow-2xs transition-colors duration-300",
                          current.badgeBg,
                          current.badgeBorder,
                          current.badgeText
                        )}
                      >
                        {current.category}
                      </span>

                      {/* Черточки-индикаторы с плавным переходом */}
                      <div className="flex items-center gap-1.5">
                        {slides.map((s, idx) => (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => handleSelectDesktopSlide(idx)}
                            className="cursor-pointer py-2 focus:outline-hidden"
                            aria-label={`Перейти к слайду ${idx + 1}`}
                          >
                            <span
                              className={cn(
                                "block h-1.5 rounded-full transition-all duration-300 ease-out",
                                idx === activeIdx
                                  ? "w-8 bg-zinc-900 dark:bg-white shadow-xs"
                                  : "w-2 bg-zinc-300 dark:bg-zinc-700 hover:bg-zinc-400"
                              )}
                            />
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Заголовок */}
                    <h3 className="text-3xl lg:text-4xl xl:text-[40px] font-extrabold text-zinc-900 dark:text-white leading-[1.15] tracking-tight">
                      {current.title}
                    </h3>

                    {/* Описание */}
                    <p className="text-sm lg:text-base text-zinc-600 dark:text-zinc-400 leading-relaxed">
                      {current.description}
                    </p>

                    {/* Буллиты */}
                    <div className="space-y-2 pt-2">
                      {current.chips.map((chip, cIdx) => (
                        <div
                          key={cIdx}
                          className="flex items-start gap-2.5 text-sm font-medium text-zinc-800 dark:text-zinc-200"
                        >
                          <CheckCircle2 className="size-4 text-emerald-500 shrink-0 mt-0.5" />
                          <span>{chip}</span>
                        </div>
                      ))}
                    </div>
                  </motion.div>
                </AnimatePresence>
              </div>

              {/* ПРАВАЯ КОЛОНКА: Стек окон интерфейса CRM (8 колонок) */}
              <div className="col-span-8 relative flex items-center justify-center min-h-[580px]">
                {slides.map((s, idx) => {
                  const isActive = idx === activeIdx;
                  const FloatingIcon = s.floatingBadge.icon;

                  return (
                    <div
                      key={`visual-stack-${s.id}`}
                      className={cn(
                        "absolute inset-0 flex items-center justify-center transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]",
                        isActive
                          ? "opacity-100 scale-100 pointer-events-auto z-10"
                          : "opacity-0 scale-[0.97] pointer-events-none z-0"
                      )}
                    >
                      {/* Окно браузера для десктопных модулей */}
                      <div className="relative w-full rounded-2xl lg:rounded-3xl overflow-hidden border border-black/[0.1] dark:border-white/[0.12] shadow-[0_25px_70px_-15px_rgba(0,0,0,0.18)] dark:shadow-[0_25px_70px_-15px_rgba(0,0,0,0.7)] bg-white dark:bg-zinc-900">
                        <div className="flex h-9 items-center justify-between border-b border-black/[0.06] dark:border-white/[0.08] bg-zinc-100/95 dark:bg-zinc-800/95 px-4 text-xs text-zinc-400">
                          <div className="flex items-center gap-2">
                            <div className="size-2.5 rounded-full bg-rose-400/80" />
                            <div className="size-2.5 rounded-full bg-amber-400/80" />
                            <div className="size-2.5 rounded-full bg-emerald-400/80" />
                          </div>
                          <div className="rounded-lg bg-white/90 dark:bg-zinc-900/90 px-5 py-0.5 font-mono text-xs text-zinc-600 dark:text-zinc-400 border border-black/[0.05] dark:border-white/[0.05] shadow-2xs">
                            heew.ru/{s.id}
                          </div>
                          <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-600">
                            <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" />
                            <span>Онлайн</span>
                          </div>
                        </div>

                        <div className="overflow-hidden bg-zinc-50 dark:bg-zinc-950">
                          <img
                            src={s.imageSrc}
                            alt={s.imageAlt}
                            className="w-full max-h-[560px] object-cover object-top"
                            loading="lazy"
                          />
                        </div>
                      </div>

                      {/* Мокап смартфона рядом / внахлёст, если есть mobileOverlaySrc */}
                      {s.mobileOverlaySrc && (
                        <div className="absolute -right-3 lg:-right-6 -bottom-6 lg:-bottom-8 w-[170px] sm:w-[205px] lg:w-[225px] xl:w-[245px] rounded-[38px] lg:rounded-[44px] p-2 sm:p-2.5 bg-zinc-950 border-[3.5px] border-zinc-700/90 shadow-[0_30px_70px_-10px_rgba(0,0,0,0.5)] z-20 overflow-hidden transform-gpu">
                          {/* Островок камеры */}
                          <div className="absolute top-2.5 lg:top-3 left-1/2 -translate-x-1/2 w-16 lg:w-20 h-3 lg:h-3.5 bg-black rounded-full z-30" />
                          <div className="rounded-[28px] lg:rounded-[34px] overflow-hidden bg-white dark:bg-zinc-900 border border-black/10">
                            <img
                              src={s.mobileOverlaySrc}
                              alt="Мобильное приложение Heew Care"
                              className="w-full h-auto object-cover object-top"
                              loading="lazy"
                            />
                          </div>
                        </div>
                      )}

                      {/* Парящий бейдж статуса */}
                      <div
                        className={cn(
                          "absolute -bottom-4 left-0 lg:-left-4 rounded-2xl border border-black/[0.08] bg-white/95 dark:bg-zinc-900/95 p-3.5 shadow-xl backdrop-blur-md dark:border-white/[0.12] flex items-center gap-3 z-30 transition-all duration-400 ease-out",
                          isActive
                            ? "opacity-100 translate-y-0"
                            : "opacity-0 translate-y-2 pointer-events-none"
                        )}
                      >
                        <div
                          className="flex size-10 shrink-0 items-center justify-center rounded-xl text-white shadow-xs"
                          style={{ backgroundColor: s.accentColor }}
                        >
                          <FloatingIcon className="size-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-zinc-900 dark:text-white truncate">
                            {s.floatingBadge.title}
                          </div>
                          <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                            {s.floatingBadge.subtitle}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 3. МОБИЛЬНЫЙ ВАРИАНТ: Адаптивная карусель карточек (< lg) */}
      <div className="block lg:hidden px-4 pb-16">
        <div
          ref={mobileCarouselRef}
          onScroll={handleMobileScroll}
          className="flex gap-4 overflow-x-auto snap-x snap-mandatory scroll-smooth pb-6 pt-2 -mx-4 px-4 scrollbar-none"
        >
          {slides.map((s) => {
            const FloatingIcon = s.floatingBadge.icon;
            return (
              <div
                key={`mobile-${s.id}`}
                className="w-[86vw] max-w-[380px] shrink-0 snap-center rounded-3xl border border-black/[0.08] dark:border-white/[0.1] bg-zinc-50/80 dark:bg-zinc-900/80 p-5 shadow-lg flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <span
                      className={cn(
                        "text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-lg border shadow-2xs",
                        s.badgeBg,
                        s.badgeBorder,
                        s.badgeText
                      )}
                    >
                      {s.category}
                    </span>
                    <span className="text-xs font-mono text-zinc-400">
                      {s.number} / 04
                    </span>
                  </div>

                  <h3 className="text-xl font-bold text-zinc-900 dark:text-white leading-snug">
                    {s.title}
                  </h3>

                  <p className="mt-2 text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                    {s.description}
                  </p>

                  <div className="space-y-1.5 mt-3">
                    {s.chips.map((chip, cIdx) => (
                      <div
                        key={cIdx}
                        className="flex items-start gap-2 text-xs font-medium text-zinc-800 dark:text-zinc-200"
                      >
                        <CheckCircle2 className="size-3.5 text-emerald-500 shrink-0 mt-0.5" />
                        <span>{chip}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="mt-5 pt-3 border-t border-black/[0.06] dark:border-white/[0.08]">
                  <div className="rounded-xl overflow-hidden border border-black/[0.08] dark:border-white/[0.1] bg-white dark:bg-zinc-950 mb-3">
                    <img
                      src={s.imageSrc}
                      alt={s.imageAlt}
                      className="w-full h-44 object-cover object-top"
                      loading="lazy"
                    />
                  </div>

                  <div className="flex items-center gap-2.5 bg-white dark:bg-zinc-950 p-2.5 rounded-xl border border-black/[0.06] dark:border-white/[0.08]">
                    <div
                      className="flex size-7 shrink-0 items-center justify-center rounded-lg text-white"
                      style={{ backgroundColor: s.accentColor }}
                    >
                      <FloatingIcon className="size-3.5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-zinc-900 dark:text-white truncate">
                        {s.floatingBadge.title}
                      </div>
                      <div className="text-[10px] text-zinc-500 dark:text-zinc-400 truncate">
                        {s.floatingBadge.subtitle}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Индикаторы и навигация для мобильных */}
        <div className="flex items-center justify-between mt-2 pt-2 px-1">
          <div className="flex items-center gap-1.5">
            {slides.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                onClick={() => scrollToMobileSlide(idx)}
                className="cursor-pointer py-1.5 focus:outline-hidden"
                aria-label={`Слайд ${idx + 1}`}
              >
                <span
                  className={cn(
                    "block h-1.5 rounded-full transition-all duration-300",
                    idx === mobileIdx
                      ? "w-6 bg-zinc-900 dark:bg-white"
                      : "w-2 bg-zinc-300 dark:bg-zinc-700"
                  )}
                />
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={mobileIdx === 0}
              onClick={() => scrollToMobileSlide(mobileIdx - 1)}
              className="size-8 rounded-full border border-black/[0.08] dark:border-white/[0.1] flex items-center justify-center text-zinc-700 dark:text-zinc-300 disabled:opacity-30 disabled:pointer-events-none hover:bg-zinc-100 dark:hover:bg-zinc-800"
              aria-label="Предыдущий слайд"
            >
              <ChevronLeft className="size-4" />
            </button>
            <button
              type="button"
              disabled={mobileIdx === slides.length - 1}
              onClick={() => scrollToMobileSlide(mobileIdx + 1)}
              className="size-8 rounded-full border border-black/[0.08] dark:border-white/[0.1] flex items-center justify-center text-zinc-700 dark:text-zinc-300 disabled:opacity-30 disabled:pointer-events-none hover:bg-zinc-100 dark:hover:bg-zinc-800"
              aria-label="Следующий слайд"
            >
              <ChevronRight className="size-4" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};

