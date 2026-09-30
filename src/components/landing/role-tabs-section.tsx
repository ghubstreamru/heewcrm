import React, { useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Activity,
  Bell,
  Building2,
  CalendarCheck,
  CheckCircle2,
  CircleDollarSign,
  ClipboardCheck,
  Clock3,
  FlaskConical,
  HeartPulse,
  MessageSquareText,
  Mic2,
  PackageSearch,
  PawPrint,
  PhoneCall,
  ReceiptText,
  Sparkles,
  Stethoscope,
  Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { FloatingOwnerCard } from "./floating-owner-card";

type RoleId = "owner" | "doctor" | "registrar" | "client";

interface SceneCard {
  title: string;
  value: string;
  detail: string;
  icon: LucideIcon;
  tone: "blue" | "teal" | "violet" | "amber" | "neutral";
  wide?: boolean;
}

interface RoleScene {
  id: RoleId;
  title: string;
  lead: string;
  highlights: string[];
  cards: SceneCard[];
}

const roles: RoleScene[] = [
  {
    id: "owner",
    title: "Владелец и управляющий",
    lead: "Финансы, команда, филиалы и склад в одном управленческом контуре.",
    highlights: ["Финансы без ручной сводки", "Контроль команды", "Единый контур филиалов"],
    cards: [
      { title: "Итоги периода", value: "14 200 ₽", detail: "Выставлено за 7 дней", icon: CircleDollarSign, tone: "blue", wide: true },
      { title: "Оплачено", value: "9 400 ₽", detail: "Долг — 4 800 ₽", icon: ReceiptText, tone: "teal" },
      { title: "Загрузка команды", value: "4 врача", detail: "12 приёмов за период", icon: Users, tone: "violet" },
      { title: "Критичный остаток", value: "4 из 8 доз", detail: "Nobivac DHPPI", icon: PackageSearch, tone: "amber" },
      { title: "Филиалы", value: "3 подразделения", detail: "Центр, Север и Юг", icon: Building2, tone: "neutral" },
      { title: "Heew AI", value: "Нужно внимание", detail: "1 остаток и 1 задача", icon: Sparkles, tone: "violet", wide: true },
    ],
  },
  {
    id: "doctor",
    title: "Ветеринарный врач",
    lead: "Рабочий день, медкарта, лаборатория и AI-черновики под контролем врача.",
    highlights: ["Меньше рутины", "Клинический контекст рядом", "Решение остаётся за врачом"],
    cards: [
      { title: "Текущий приём", value: "Барсик · 10:30", detail: "Мария Орлова · кабинет 1", icon: Stethoscope, tone: "blue", wide: true },
      { title: "SOAP", value: "Жалобы записаны", detail: "Осмотр и показатели", icon: ClipboardCheck, tone: "neutral" },
      { title: "Голосовой ввод", value: "02:14", detail: "Идёт расшифровка", icon: Mic2, tone: "teal" },
      { title: "AI-черновик", value: "Требует проверки", detail: "Не сохранён в медкарту", icon: Sparkles, tone: "violet" },
      { title: "Лаборатория", value: "Глюкоза 5,4", detail: "В пределах референса", icon: FlaskConical, tone: "teal" },
      { title: "Следующая задача", value: "Контрольный звонок", detail: "Сегодня в 16:30", icon: Clock3, tone: "amber", wide: true },
    ],
  },
  {
    id: "registrar",
    title: "Администратор",
    lead: "Звонок, расписание, подтверждение записи, счёт и кассовая смена без переключения систем.",
    highlights: ["Быстрее ответ клиенту", "Меньше потерянных обращений", "Расчёт в одном окне"],
    cards: [
      { title: "Входящий звонок", value: "Мария Орлова", detail: "Mango Office · найден Барсик", icon: PhoneCall, tone: "blue", wide: true },
      { title: "Ближайший слот", value: "Сегодня в 15:30", detail: "Д-р Анна Смирнова", icon: CalendarCheck, tone: "teal" },
      { title: "Подтверждение", value: "Ожидает ответа", detail: "SMS отправлено", icon: Bell, tone: "amber" },
      { title: "Перенос записи", value: "На 23 сентября", detail: "Причина сохранена", icon: Clock3, tone: "neutral" },
      { title: "Черновик счёта", value: "2 500 ₽", detail: "Осмотр и расходники", icon: ReceiptText, tone: "violet" },
      { title: "Кассовая смена", value: "Открыта", detail: "Сверка без расхождений", icon: CheckCircle2, tone: "teal", wide: true },
    ],
  },
  {
    id: "client",
    title: "Владелец питомца",
    lead: "Питомцы, запись, дневник, результаты и счета доступны в одном веб-кабинете.",
    highlights: ["История всегда рядом", "Запись без звонка", "Связь с клиникой"],
    cards: [
      { title: "Питомец", value: "Барсик · 3 года", detail: "Британская короткошёрстная", icon: PawPrint, tone: "blue", wide: true },
      { title: "Ближайший приём", value: "23 сентября", detail: "05:39 · Айболит Центр", icon: CalendarCheck, tone: "violet" },
      { title: "Дневник здоровья", value: "Аппетит в норме", detail: "Запись добавлена сегодня", icon: HeartPulse, tone: "teal" },
      { title: "Комментарий врача", value: "Продолжайте курс", detail: "Д-р Анна Смирнова", icon: MessageSquareText, tone: "neutral" },
      { title: "Результат", value: "Анализ готов", detail: "Доступен PDF-бланк", icon: FlaskConical, tone: "teal" },
      { title: "Счёт", value: "Оплачено", detail: "2 500 ₽ · история сохранена", icon: ReceiptText, tone: "blue", wide: true },
    ],
  },
];

const toneClasses = {
  blue: "bg-[#E8F1FF] text-[#1D5FBF]",
  teal: "bg-[#E7F7F3] text-[#0D7E73]",
  violet: "bg-[#F0EBFF] text-[#6842C2]",
  amber: "bg-[#FFF3DF] text-[#A85B00]",
  neutral: "bg-[#F1F3F6] text-[#44546F]",
};

export const RoleTabsSection: React.FC = () => {
  const [activeRole, setActiveRole] = useState<RoleId>("owner");
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const current = roles.find((role) => role.id === activeRole) ?? roles[0];

  const selectByIndex = (index: number) => {
    const role = roles[index];
    if (!role) return;
    setActiveRole(role.id);
    tabRefs.current[index]?.focus();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      selectByIndex((index + 1) % roles.length);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      selectByIndex((index - 1 + roles.length) % roles.length);
    } else if (event.key === "Home") {
      event.preventDefault();
      selectByIndex(0);
    } else if (event.key === "End") {
      event.preventDefault();
      selectByIndex(roles.length - 1);
    }
  };

  return (
    <section id="roles" data-section="roles" className="scroll-mt-24 overflow-hidden bg-white py-10 sm:py-12 md:py-16">
      <div className="public-container">
        <div className="max-w-[820px]">
          <h2 className="text-3xl font-bold leading-[1.08] tracking-[-0.03em] text-zinc-950 sm:text-4xl md:text-[44px] lg:text-[50px]">
            Единый центр для управления вашей клиникой
          </h2>
          <p className="mt-4 text-lg leading-relaxed text-zinc-600 sm:mt-5 sm:text-[1.2rem]">
            Одна платформа — разные рабочие пространства. Каждый сотрудник видит свои задачи, данные и действия в пределах назначенных прав.
          </p>
        </div>

        <div role="tablist" aria-label="Рабочие пространства Heew" className="mt-8 grid w-full grid-cols-2 gap-1 rounded-2xl bg-[#F2F4F7] p-1.5 sm:mt-10 sm:flex sm:w-fit sm:gap-2">
          {roles.map((role, index) => {
            const selected = role.id === activeRole;
            return (
              <button
                key={role.id}
                ref={(node) => { tabRefs.current[index] = node; }}
                id={`role-tab-${role.id}`}
                role="tab"
                type="button"
                aria-selected={selected}
                aria-controls={`role-panel-${role.id}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => setActiveRole(role.id)}
                onKeyDown={(event) => handleKeyDown(event, index)}
                className={`rounded-xl px-3 py-2.5 text-[13px] font-medium leading-tight transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B36E8] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F2F4F7] sm:whitespace-nowrap sm:px-5 sm:text-sm ${selected ? "bg-white text-[#172B4D] shadow-xs" : "text-[#626F86] hover:text-[#172B4D]"}`}
              >
                {role.title}
              </button>
            );
          })}
        </div>

        <div className="mt-8 sm:mt-10">
          <AnimatePresence mode="wait">
            {activeRole === "owner" ? (
              <motion.div
                key="owner"
                id="role-panel-owner"
                role="tabpanel"
                aria-labelledby="role-tab-owner"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.2 }}
                className="w-full"
              >
                <FloatingOwnerCard />
              </motion.div>
            ) : (
              <motion.div
                key={current.id}
                id={`role-panel-${current.id}`}
                role="tabpanel"
                aria-labelledby={`role-tab-${current.id}`}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.2 }}
                className="rounded-[28px] bg-[#F7F8FA] p-3 sm:p-4 md:p-5"
              >
                <div className="overflow-hidden rounded-[22px] bg-white">
                  <div className="border-b border-black/[0.06] px-5 py-5 sm:px-7 sm:py-6 md:flex md:items-end md:justify-between md:gap-8">
                    <div className="max-w-[650px]">
                      <div className="flex items-center gap-2 text-xs font-semibold text-[#6842C2]">
                        <Activity className="size-4" />
                        <span>Демо-данные</span>
                      </div>
                      <h3 className="mt-3 text-2xl font-bold tracking-[-0.02em] text-[#172B4D] sm:text-3xl">
                        {current.title}
                      </h3>
                      <p className="mt-2 text-sm leading-relaxed text-[#626F86] sm:text-base">
                        {current.lead}
                      </p>
                    </div>
                    <div className="mt-5 flex flex-wrap gap-2 md:mt-0 md:max-w-[330px] md:justify-end">
                      {current.highlights.map((highlight) => (
                        <span
                          key={highlight}
                          className="rounded-full bg-[#F2F4F7] px-3 py-1.5 text-xs font-medium text-[#44546F]"
                        >
                          {highlight}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-4">
                    {current.cards.map((card, index) => {
                      const Icon = card.icon;
                      return (
                        <article
                          key={`${current.id}-${card.title}`}
                          className={`relative min-h-[150px] overflow-hidden rounded-2xl border border-black/[0.06] bg-white p-4 shadow-[0_12px_30px_-24px_rgba(23,43,77,0.45)] ${card.wide ? "lg:col-span-2" : ""} ${index === 0 ? "sm:col-span-2 lg:col-span-2" : ""}`}
                        >
                          <div className="flex items-start justify-between gap-4">
                            <div
                              className={`flex size-9 shrink-0 items-center justify-center rounded-xl ${toneClasses[card.tone]}`}
                            >
                              <Icon className="size-4.5" strokeWidth={1.8} />
                            </div>
                            <span className="text-[11px] font-medium text-[#97A0AF]">
                              Heew
                            </span>
                          </div>
                          <div className="mt-7">
                            <p className="text-xs font-medium text-[#758195]">
                              {card.title}
                            </p>
                            <p className="mt-1 text-lg font-bold leading-tight text-[#172B4D] sm:text-xl">
                              {card.value}
                            </p>
                            <p className="mt-1.5 text-xs leading-relaxed text-[#626F86]">
                              {card.detail}
                            </p>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </section>
  );
};
