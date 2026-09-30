import React, { useEffect, useState } from "react";
import { ArrowRight, ChevronDown } from "lucide-react";
import { LandingNavbar } from "./landing-navbar";
import { LandingFooter } from "./landing-footer";
import { FeaturesHero } from "./features-hero";
import { FloatingMedicalCard } from "./floating-medical-card";
import { FloatingInventoryCard } from "./floating-inventory-card";
import { FloatingOwnerPortalCard } from "./floating-owner-portal-card";
import { FloatingFinanceCard } from "./floating-finance-card";
import { FloatingLaboratoryCard } from "./floating-laboratory-card";
import { FloatingPlatformCard } from "./floating-platform-card";
import { Button } from "@/components/ui/button";

interface FeaturesPageProps {
  onLoginClick?: () => void;
  onRegisterClick?: () => void;
  onDemoLoginClick?: () => void;
}

interface FeatureAccordionItem {
  title: string;
  description: string;
}

interface FeatureSectionData {
  id: string;
  title: string;
  accent: string;
  activeColor: string;
  image: string;
  imageAlt: string;
  items: FeatureAccordionItem[];
}

const features: FeatureSectionData[] = [
  {
    id: "medical-record",
    title: "Электронная медкарта",
    accent: "from-[#EEF2FF] to-[#FAF8FF]",
    activeColor: "text-[#2563eb]",
    image: "/landing/features-medical-record.jpg",
    imageAlt: "Структурированная электронная медкарта Heew",
    items: [
      {
        title: "SOAP-осмотр и витальные показатели",
        description:
          "Врач ведёт структурированный приём в едином окне: вносит витальные показатели, заполняет разделы SOAP и проверяет итоговую запись перед сохранением.",
      },
      {
        title: "Диагнозы, назначения и процедуры",
        description:
          "Клинические диагнозы, медикаментозные схемы и выполненные процедуры фиксируются в едином клиническом контексте визита без разрозненных программ.",
      },
      {
        title: "Клинические дополнения (Addendum)",
        description:
          "Завершённая запись защищена от изменений задним числом, а любые последующие уточнения вносятся как официальные дополнения с сохранением автора.",
      },
      {
        title: "Рекомендации в кабинете владельца",
        description:
          "Подтверждённые врачом назначения, протоколы лечения и рекомендации автоматически отправляются в веб-кабинет владельца питомца.",
      },
    ],
  },
  {
    id: "inventory",
    title: "Склад и аптека",
    accent: "from-[#FEF3C7] to-[#FFFBEB]",
    activeColor: "text-[#D97706]",
    image: "/landing/03-fefo-inventory-stock.png",
    imageAlt: "Партии и остатки в складском контуре Heew",
    items: [
      {
        title: "Партионный учёт по FEFO и FIFO",
        description:
          "Медикаменты и расходные материалы учитываются по складам и сериям, а система автоматически предлагает к списанию партию с ближайшим сроком годности.",
      },
      {
        title: "Технологические карты и списания",
        description:
          "Списание препаратов происходит по готовым нормативам услуг с автоматическим подбором доступных партий и контролем замен.",
      },
      {
        title: "Предварительный просмотр списания",
        description:
          "Перед проведением процедуры сотрудник видит точный состав списания, остатки и стоимость позиций, исключая ошибки учёта.",
      },
      {
        title: "Неснижаемые остатки и история движений",
        description:
          "Система отслеживает минимальные запасы по филиалам и сохраняет прозрачный журнал всех приходов, перемещений и списаний.",
      },
    ],
  },
  {
    id: "owner-portal",
    title: "Кабинет владельца",
    accent: "from-[#FEE2E2] to-[#FEF2F2]",
    activeColor: "text-[#E11D48]",
    image: "/landing/05-b2c-client-portal-desktop.png",
    imageAlt: "Веб-кабинет владельца питомца Heew Care",
    items: [
      {
        title: "Онлайн-запись по правилам клиники",
        description:
          "Клиент выбирает филиал, услугу и свободное время приёма прямо в веб-кабинете без необходимости скачивать отдельное приложение.",
      },
      {
        title: "История визитов и назначения",
        description:
          "Владельцу доступна полная история обращений питомца с протоколами осмотров, рекомендациями и комментариями лечащего врача.",
      },
      {
        title: "Результаты анализов и счета",
        description:
          "Готовые бланки лабораторных исследований, заключения и детализированные счета за услуги сохраняются в личном профиле.",
      },
      {
        title: "Дневник здоровья питомца",
        description:
          "Возможность вести наблюдения за состоянием животного дома и передавать динамику восстановления врачу между визитами.",
      },
    ],
  },
  {
    id: "finance",
    title: "Финансы клиники",
    accent: "from-[#E0F2FE] to-[#F0F9FF]",
    activeColor: "text-[#0284C7]",
    image: "/landing/04-cashier-54fz-billing.png",
    imageAlt: "Счета и оплаты в финансовом контуре Heew",
    items: [
      {
        title: "Счета из фактически оказанных услуг",
        description:
          "Администратор формирует счёт на основе завершённых врачом процедур и списанных медикаментов без ручного дублирования.",
      },
      {
        title: "Кассовые смены и 54-ФЗ",
        description:
          "Приём наличных и безналичных оплат в рамках открытой смены с поддержкой фискальных чеков и автоматической сверкой расчётов.",
      },
      {
        title: "Возвраты и контроль задолженностей",
        description:
          "Учёт частичных оплат, история взаиморасчётов с клиентами и оформление ссылочных возвратов с самостоятельным аудитом.",
      },
      {
        title: "Расчёт сдельной оплаты исполнителей",
        description:
          "Автоматическое начисление вознаграждения врачам и ассистентам по подтверждённым строкам выполненных услуг.",
      },
    ],
  },
  {
    id: "laboratory",
    title: "Лаборатория и анализы",
    accent: "from-[#CCFBF1] to-[#F0FDFA]",
    activeColor: "text-[#0D9488]",
    image: "/landing/06-patients-pets-registry.png",
    imageAlt: "Лабораторный и пациентский контекст Heew",
    items: [
      {
        title: "Направления из приёма и штрихкоды",
        description:
          "Врач создаёт лабораторную заявку непосредственно в протоколе осмотра, а проба маркируется уникальным штрихкодом.",
      },
      {
        title: "Отслеживание движения образцов",
        description:
          "Регистрация приёма, перемещения и обработки биоматериала с фиксацией ответственных сотрудников на каждом этапе.",
      },
      {
        title: "Референсы и контроль критических значений",
        description:
          "Автоматическая проверка числовых показателей по видовым и возрастным нормам с визуальным предупреждением врача при отклонениях.",
      },
      {
        title: "Версионирование правок и PDF-бланк",
        description:
          "Сохранение исправлений в виде новых версий без затирания исходных данных и мгновенная выгрузка официального PDF-заключения.",
      },
    ],
  },
  {
    id: "platform",
    title: "No-code конструктор",
    accent: "from-[#F3E8FF] to-[#FAF5FF]",
    activeColor: "text-[#7C3AED]",
    image: "/landing/08-settings-portable-data-security.png",
    imageAlt: "Настройки metadata-driven платформы Heew",
    items: [
      {
        title: "Пользовательские поля и объекты",
        description:
          "Создавайте собственные типы полей, медицинские справочники и карточки без изменения основного кода продукта.",
      },
      {
        title: "Связи между сущностями",
        description:
          "Настраивайте отношения между пациентами, приемами, услугами и филиалами под уникальную специфику клиники.",
      },
      {
        title: "Экранные формы и ролевой доступ",
        description:
          "Управляйте структурой экранов (layouts), видимостью блоков и правами сотрудников вплоть до конкретного поля.",
      },
      {
        title: "Версионируемые безопасные workflow",
        description:
          "Настраивайте автоматические сценарии и цепочки действий с защитой от зацикливаний и предварительным тестированием.",
      },
    ],
  },
];

const FeatureCardSection: React.FC<{
  feature: FeatureSectionData;
  index: number;
}> = ({ feature, index }) => {
  const [openIndex, setOpenIndex] = useState<number>(0);
  const reverse = index % 2 === 1;

  return (
    <section
      id={feature.id}
      tabIndex={-1}
      className="scroll-mt-24 py-12 outline-none sm:py-16 lg:py-20"
    >
      <div className="public-container grid grid-cols-1 items-center gap-9 lg:grid-cols-10 lg:gap-14">
        {/* Интерактивный аккордеон с заголовком (30%) */}
        <div className={`lg:col-span-3 ${reverse ? "lg:order-1" : "lg:order-2"}`}>
          <h2 className="text-3xl font-bold leading-[1.12] tracking-[-0.035em] text-[#172B4D] sm:text-4xl">
            {feature.title}
          </h2>

          <div className="mt-8 divide-y divide-black/[0.08] border-b border-black/[0.08]">
            {feature.items.map((item, itemIndex) => {
              const isOpen = openIndex === itemIndex;
              return (
                <div key={item.title} className="py-4 first:pt-2">
                  <button
                    type="button"
                    onClick={() => setOpenIndex(isOpen ? -1 : itemIndex)}
                    className="flex w-full items-center justify-between text-left font-semibold focus-visible:outline-none"
                    aria-expanded={isOpen}
                  >
                    <span
                      className={`text-base sm:text-[17px] font-semibold transition-colors ${
                        isOpen ? feature.activeColor : "text-[#172B4D] hover:text-[#2563eb]"
                      }`}
                    >
                      {item.title}
                    </span>
                    <ChevronDown
                      className={`size-5 shrink-0 transition-transform duration-200 ${
                        isOpen ? `rotate-180 ${feature.activeColor}` : "text-[#758195]"
                      }`}
                      aria-hidden="true"
                    />
                  </button>

                  {isOpen && (
                    <p className="mt-3 text-[15px] sm:text-base leading-relaxed text-[#44546F]">
                      {item.description}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Изображение или парящая интерфейсная карточка (70%) */}
        <div className={`lg:col-span-7 ${reverse ? "lg:order-2" : "lg:order-1"}`}>
          {feature.id === "medical-record" ? (
            <FloatingMedicalCard />
          ) : feature.id === "inventory" ? (
            <FloatingInventoryCard />
          ) : feature.id === "owner-portal" ? (
            <FloatingOwnerPortalCard />
          ) : feature.id === "finance" ? (
            <FloatingFinanceCard />
          ) : feature.id === "laboratory" ? (
            <FloatingLaboratoryCard />
          ) : feature.id === "platform" ? (
            <FloatingPlatformCard />
          ) : (
            <div className="overflow-hidden rounded-2xl sm:rounded-3xl border border-black/[0.08] bg-white shadow-[0_24px_70px_-30px_rgba(23,43,77,0.35)]">
              <img
                src={feature.image}
                alt={feature.imageAlt}
                className="aspect-[16/10] w-full object-cover object-top"
                loading={index < 2 ? "eager" : "lazy"}
              />
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

export const FeaturesPage: React.FC<FeaturesPageProps> = ({
  onLoginClick,
  onRegisterClick,
  onDemoLoginClick,
}) => {
  useEffect(() => {
    const scrollToHash = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      if (!id) return;
      const target = document.getElementById(id);
      if (!target) return;
      window.requestAnimationFrame(() => {
        target.scrollIntoView({ block: "start" });
        target.focus({ preventScroll: true });
      });
    };

    scrollToHash();
    window.addEventListener("hashchange", scrollToHash);
    return () => window.removeEventListener("hashchange", scrollToHash);
  }, []);

  const openDemo = () => {
    if (onDemoLoginClick) onDemoLoginClick();
    else window.location.href = "/login?demo=true";
  };

  return (
    <div className="min-h-screen bg-white text-[#172B4D] antialiased">
      <LandingNavbar
        onLoginClick={onLoginClick}
        onRegisterClick={onRegisterClick}
        onDemoLoginClick={onDemoLoginClick}
      />

      <main>
        <FeaturesHero onDemoClick={openDemo} onRegisterClick={onRegisterClick} />

        <div>
          {features.map((feature, index) => (
            <FeatureCardSection
              key={feature.id}
              feature={feature}
              index={index}
            />
          ))}
        </div>

        {/* Финальный призыв к действию (CTA) */}
        <section className="pt-8 sm:pt-14 pb-14 sm:pb-20 text-center flex flex-col items-center justify-center w-full">
          <div className="public-container text-center flex flex-col items-center justify-center">
            <h3 className="text-2xl sm:text-3xl md:text-4xl font-bold text-zinc-950 dark:text-white leading-[1.24] tracking-tight">
              Попробуйте Heew в работе
            </h3>
            <p className="mt-3.5 sm:mt-4 text-base sm:text-lg md:text-xl text-zinc-600 dark:text-zinc-400 max-w-2xl leading-relaxed">
              Добавьте клинику и приступайте к работе оставив операционку нам
            </p>
            <Button
              size="lg"
              onClick={onRegisterClick || (() => { window.location.href = "/login?register=true"; })}
              className="mt-6 sm:mt-8 h-12 sm:h-13 px-8 rounded-full bg-zinc-950 hover:bg-zinc-800 text-white dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-100 font-semibold text-sm sm:text-base transition-all shadow-xs cursor-pointer inline-flex items-center gap-2"
            >
              <span>Начать бесплатно</span>
              <ArrowRight className="size-4" />
            </Button>
          </div>
        </section>
      </main>

      <LandingFooter />
    </div>
  );
};
