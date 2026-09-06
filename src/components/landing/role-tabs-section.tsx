import React, { useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  CheckCircle2,
  ShieldCheck,
  Stethoscope,
  UserCheck,
  Users,
} from "lucide-react";
import { cn } from "@/lib/utils";

interface RoleScenario {
  id: string;
  title: string;
  badge: string;
  icon: React.ElementType;
  headline: string;
  description: string;
  bullets: string[];
  image: string;
  mobileImage?: string;
}

export const RoleTabsSection: React.FC = () => {
  const [activeTab, setActiveTab] = useState<string>("owner");

  const roles: RoleScenario[] = [
    {
      id: "owner",
      title: "Владелец",
      badge: "Управление и аналитика",
      icon: ShieldCheck,
      headline: "Вся клиника на одном экране: ключевые показатели",
      description:
        "Интерактивная сводка «Обзор» объединяет аналитику клиники и конструктор рабочих панелей: создавайте персональные вкладки, настраивайте виджеты и контролируйте филиалы сети в реальном времени.",
      bullets: [
        "Конструктор дашбордов: свободная сетка, drag-and-drop и выбор размеров виджетов",
        "Готовые блоки: выручка, средний чек, оплаты, неявки и складские остатки",
        "Персональные и общие экраны для владельца, управляющего и главврача",
      ],
      image: "/landing/07-owner-overview-dashboard.png",
    },
    {
      id: "doctor",
      title: "Ветеринарный врач",
      badge: "Клиническая практика",
      icon: Stethoscope,
      headline: "Управляемый ритм приёма от первого пациента до выписки",
      description:
        "Интеллектуальный рабочий стол помогает доктору вести смену без задержек: оперативный вызов из зоны ожидания, быстрый доступ к медкарте и своевременные назначения.",
      bullets: [
        "Сводка смены в реальном времени: приёмы в процессе, ожидающие в холле и завершённые визиты",
        "Мгновенный переход к данным питомца и контактам владельца без лишних кликов",
        "Встроенный клинический трекер поручений с контролем времени выполнения",
      ],
      image: "/landing/02-doctor-workday.png",
    },
    {
      id: "admin",
      title: "Администратор",
      badge: "Регистратура и сервис",
      icon: UserCheck,
      headline: "От первого звонка до кабинета врача",
      description:
        "Регистратура работает как умный диспетчерский пункт: администратор быстро собирает первичный повод обращения, распределяет нагрузку между дежурными специалистами и передаёт врачу пациента с уже заполненными данными.",
      bullets: [
        "Равномерное распределение пациентов между терапевтами, хирургами и ассистентами",
        "Фиксация первичных симптомов и жалоб владельца ещё до входа в кабинет",
        "Непрерывный цикл обслуживания: звонок, встреча у стойки, приём у врача и расчёт",
      ],
      image: "/landing/06-reception-workspace.png",
    },
    {
      id: "client",
      title: "Владелец питомца",
      badge: "Heew Care · Увеличение LTV",
      icon: Users,
      headline: "От разового визита к регулярному доходу",
      description:
        "Цифровой дневник переводит клинику из режима экстренных разовых обращений в модель постоянного сопровождения. Владелец привыкает сверять здоровье питомца с вашей клиникой, увеличивая среднегодовую выручку с одного пациента в 1,5–2 раза.",
      bullets: [
        "Увеличение LTV пациента: регулярный мониторинг формирует привычку обращаться в клинику превентивно, а не в кризис",
        "Рост среднего чека без давления: владелец доверяет оцифрованной истории болезни и охотно соглашается на расширенные протоколы",
        "Своевременный апсейл услуг: система вовремя подсказывает плановые чек-апы, чистку зубов, вакцинации и сезонные обработки",
      ],
      image: "/landing/05-b2c-client-diary-desktop.png",
      mobileImage: "/landing/05-b2c-client-diary-mobile.png",
    },
  ];

  const currentRole = roles.find((r) => r.id === activeTab) || roles[0];

  return (
    <section
      id="roles"
      className="relative py-20 lg:py-32 bg-zinc-50 dark:bg-zinc-900/50 border-b border-black/[0.06] dark:border-white/[0.06] overflow-hidden"
    >
      {/* Рассеянные ambient-пятна */}
      <div className="absolute top-10 right-1/4 size-[550px] bg-violet-500/10 rounded-full blur-[140px] pointer-events-none" />
      <div className="absolute bottom-10 left-10 size-[450px] bg-indigo-500/8 rounded-full blur-[120px] pointer-events-none" />

      <div className="relative mx-auto w-[95%] max-w-[1800px] px-2 sm:px-4 lg:px-6">
        <div className="mx-auto max-w-3xl text-center mb-12">
          <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 mb-3">
            Ролевые сценарии
          </p>
          <h2 className="text-3xl font-bold tracking-tight text-zinc-900 sm:text-5xl dark:text-white">
            Каждая роль в клинике решает свои задачи
          </h2>
          <p className="mt-4 text-base sm:text-lg text-zinc-600 dark:text-zinc-400">
            Интерфейс адаптируется под специфику работы врача, администратора, руководителя
            и владельца питомца.
          </p>
        </div>

        {/* Интерактивные табы Pipeliner-style */}
        <div className="flex justify-center mb-12">
          <div className="inline-flex p-1.5 rounded-2xl bg-zinc-200/70 dark:bg-zinc-800/80 backdrop-blur-xs border border-black/[0.04] dark:border-white/[0.06] max-w-full overflow-x-auto">
            {roles.map((role) => {
              const Icon = role.icon;
              const isActive = activeTab === role.id;
              return (
                <button
                  key={role.id}
                  onClick={() => setActiveTab(role.id)}
                  className={cn(
                    "relative flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs sm:text-sm font-medium transition-colors shrink-0 outline-none",
                    isActive
                      ? "text-zinc-900 dark:text-white"
                      : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white",
                  )}
                >
                  {isActive && (
                    <motion.div
                      layoutId="active-role-tab"
                      className="absolute inset-0 rounded-xl bg-white shadow-xs dark:bg-zinc-950 border border-black/[0.04] dark:border-white/[0.08]"
                      transition={{ type: "spring", stiffness: 450, damping: 32 }}
                    />
                  )}
                  <span className="relative z-10 flex items-center gap-2">
                    <Icon className="size-4" />
                    <span>{role.title}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Карточка сценария с плавной анимацией */}
        <div className="rounded-3xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-zinc-950 p-6 sm:p-8 lg:p-10 xl:p-12 shadow-sm">
          <AnimatePresence mode="wait">
            <motion.div
              key={currentRole.id}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.3 }}
              className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 xl:gap-14 items-center"
            >
              {/* Текстовая колонка слева (4 колонки) */}
              <div className="lg:col-span-4 xl:col-span-4 flex flex-col justify-center">
                <span className="inline-block text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 mb-3">
                  {currentRole.badge}
                </span>
                <h3 className="text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-zinc-900 dark:text-white leading-[1.15]">
                  {currentRole.headline}
                </h3>
                <p className="mt-4 sm:mt-5 text-sm sm:text-base text-zinc-600 dark:text-zinc-400 leading-relaxed">
                  {currentRole.description}
                </p>

                <div className="mt-8 space-y-4 sm:space-y-4.5">
                  {currentRole.bullets.map((bullet, idx) => (
                    <div key={idx} className="flex items-start gap-3.5">
                      <CheckCircle2 className="size-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                      <span className="text-xs sm:text-sm font-medium text-zinc-700 dark:text-zinc-300 leading-snug">
                        {bullet}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Интерфейсный скриншот справа (8 колонок) */}
              <div className="lg:col-span-8 xl:col-span-8 flex justify-center items-center">
                {currentRole.id === "client" ? (
                  <div className="relative w-full pb-8 sm:pb-10 lg:pb-8">
                    {/* Десктопная версия дневника */}
                    <div className="w-full rounded-2xl overflow-hidden border border-black/[0.08] dark:border-white/[0.1] shadow-2xl bg-zinc-100 dark:bg-zinc-900">
                      <img
                        src={currentRole.image}
                        alt={currentRole.headline}
                        className="w-full object-cover object-top max-h-[580px] lg:max-h-[620px]"
                        loading="lazy"
                      />
                    </div>

                    {/* Мобильная версия смартфона внахлёст */}
                    {currentRole.mobileImage && (
                      <motion.div
                        initial={{ opacity: 0, y: 20, scale: 0.95 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        transition={{ duration: 0.4, delay: 0.2 }}
                        className="absolute -bottom-6 sm:-bottom-8 lg:-bottom-10 -right-2 sm:-right-4 lg:-right-6 w-[165px] sm:w-[195px] lg:w-[215px] xl:w-[235px] rounded-[36px] sm:rounded-[42px] p-2 sm:p-2.5 bg-zinc-950 border-[3.5px] border-zinc-700/90 shadow-[0_30px_70px_-10px_rgba(0,0,0,0.55)] z-20 overflow-hidden transform-gpu"
                      >
                        {/* Островок камеры */}
                        <div className="absolute top-2.5 lg:top-3 left-1/2 -translate-x-1/2 w-14 sm:w-16 h-3 bg-black rounded-full z-30" />
                        <div className="rounded-[26px] sm:rounded-[32px] overflow-hidden bg-white dark:bg-zinc-900 border border-black/10">
                          <img
                            src={currentRole.mobileImage}
                            alt="Мобильный дневник Heew Care"
                            className="w-full h-auto object-cover object-top"
                            loading="lazy"
                          />
                        </div>
                      </motion.div>
                    )}

                    {/* Парящее уведомление врача о проверке дневника */}
                    <motion.div
                      initial={{ opacity: 0, x: -15, y: -5 }}
                      animate={{ opacity: 1, x: 0, y: [0, -6, 0] }}
                      transition={{
                        opacity: { duration: 0.4, delay: 0.15 },
                        x: { duration: 0.4, delay: 0.15 },
                        y: { duration: 4.8, repeat: Infinity, ease: "easeInOut" },
                      }}
                      className="absolute -top-4 sm:-top-6 lg:-top-7 -left-2 sm:-left-6 lg:-left-8 z-30 w-[220px] sm:w-[260px] rounded-2xl border border-black/[0.08] dark:border-white/[0.12] bg-white/95 dark:bg-zinc-900/95 p-3 sm:p-3.5 shadow-xl backdrop-blur-md text-left"
                    >
                      <div className="flex items-center justify-between gap-1.5 mb-1.5">
                        <div className="flex items-center gap-1.5">
                          <div className="flex size-5 items-center justify-center rounded-md bg-emerald-100 dark:bg-emerald-950 text-emerald-600 dark:text-emerald-400">
                            <CheckCircle2 className="size-3" />
                          </div>
                          <span className="text-[11px] font-bold text-zinc-900 dark:text-white">Д-р Анна Смирнова</span>
                        </div>
                        <span className="text-[10px] text-zinc-400">02:45</span>
                      </div>
                      <p className="text-xs font-semibold text-zinc-900 dark:text-white leading-tight">
                        Запись в дневнике проверена
                      </p>
                      <p className="mt-1 text-[11px] text-zinc-600 dark:text-zinc-400 leading-snug">
                        «Отличная динамика! Продолжайте курс Омепразола ещё 5 дней»
                      </p>
                    </motion.div>
                  </div>
                ) : (
                  <div className="w-full rounded-2xl overflow-hidden border border-black/[0.08] dark:border-white/[0.1] shadow-2xl bg-zinc-100 dark:bg-zinc-900">
                    <img
                      src={currentRole.image}
                      alt={currentRole.headline}
                      className="w-full object-cover object-top max-h-[580px] lg:max-h-[620px]"
                      loading="lazy"
                    />
                  </div>
                )}
              </div>
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </section>
  );
};
