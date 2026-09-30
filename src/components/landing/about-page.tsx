import React from "react";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LandingNavbar } from "@/components/landing/landing-navbar";
import { LandingFooter } from "@/components/landing/landing-footer";
import colleaguesImg from "@/assets/landing/colleagues.jpg";

interface AboutPageProps {
  onLoginClick?: () => void;
  onRegisterClick?: () => void;
  onDemoLoginClick?: () => void;
}

export const AboutPage: React.FC<AboutPageProps> = ({
  onLoginClick = () => {
    window.location.href = "/login";
  },
  onRegisterClick = () => {
    window.location.href = "/login?register=true";
  },
  onDemoLoginClick,
}) => {
  return (
    <div className="min-h-screen bg-white text-zinc-900 flex flex-col antialiased selection:bg-teal-500/20 dark:bg-zinc-950 dark:text-white">
      {/* SVG-определение реверсивной геометрической маски Контура (аккуратные скругления ~22px и выемка под декор в левом нижнем углу) */}
      <svg
        className="absolute w-0 h-0 pointer-events-none"
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          <clipPath
            id="heew-shape-notch-reversed"
            clipPathUnits="objectBoundingBox"
          >
            <path d="M 0.02,0 H 0.98 Q 1,0 1,0.045 V 0.955 Q 1,1 0.98,1 H 0.18 Q 0.16,1 0.16,0.955 V 0.825 Q 0.16,0.78 0.14,0.78 H 0.02 Q 0,0.78 0,0.735 V 0.045 Q 0,0 0.02,0 Z" />
          </clipPath>
        </defs>
      </svg>

      <LandingNavbar
        onLoginClick={onLoginClick}
        onRegisterClick={onRegisterClick}
        onDemoLoginClick={onDemoLoginClick}
      />

      <main className="flex-1 py-10 sm:py-14 md:py-20">
        <div className="public-container">
          {/* Главный заголовок страницы: 80px на десктопе, выравнивание по левому краю */}
          <h1 className="text-left font-bold tracking-[-0.035em] leading-[1.04] text-zinc-950 dark:text-white text-[38px] sm:text-[54px] md:text-[68px] lg:text-[80px] mb-10 sm:mb-14 md:mb-18">
            С любовью создаём сервис для тысяч ветеринаров России
          </h1>

          {/* Полноразмерное изображение под заголовком с декоративной выемкой Контура */}
          <div className="relative w-full h-[400px] sm:h-[480px] md:h-[540px] mb-12 sm:mb-16 select-none flex items-center justify-center">
            <div
              className="w-full h-full overflow-hidden"
              style={{
                clipPath: "url(#heew-shape-notch-reversed)",
                WebkitClipPath: "url(#heew-shape-notch-reversed)",
              }}
            >
              <img
                src={colleaguesImg}
                alt="Ветеринарный врач на приёме с пациентом"
                className="w-full h-full object-cover object-[center_58%]"
                loading="eager"
              />
            </div>

            {/* Графический акцент: 2 зелёных полукруга (SVG) в левом нижнем углу в выемке */}
            <div
              className="absolute bottom-4 left-4 sm:bottom-5 sm:left-5 md:bottom-6 md:left-6 flex items-center gap-2 sm:gap-2.5 pointer-events-none"
              aria-hidden="true"
            >
              <svg
                className="w-6 sm:w-7 md:w-8 h-12 sm:h-14 md:h-16 drop-shadow-sm"
                viewBox="0 0 32 64"
                fill="none"
              >
                <path
                  d="M32 0 C14.33 0 0 14.33 0 32 C0 49.67 14.33 64 32 64 Z"
                  fill="#14b8a6"
                />
              </svg>
              <svg
                className="w-6 sm:w-7 md:w-8 h-12 sm:h-14 md:h-16 drop-shadow-sm"
                viewBox="0 0 32 64"
                fill="none"
              >
                <path
                  d="M32 0 C14.33 0 0 14.33 0 32 C0 49.67 14.33 64 32 64 Z"
                  fill="#0D7E73"
                />
              </svg>
            </div>
          </div>

          {/* Вводный текстовый блок: подзаголовок и история возникновения (на полную ширину блока) */}
          <div className="mb-14 sm:mb-20 text-left w-full">
            <h2 className="text-2xl sm:text-[28px] md:text-3xl lg:text-4xl font-bold text-zinc-950 dark:text-white leading-[1.24] tracking-tight mb-6 w-full">
              Платформа, созданная на стыке строгой инженерной архитектуры и реального опыта ветеринарной практики.
            </h2>
            <div className="space-y-4 sm:space-y-5 text-base sm:text-lg md:text-[18px] text-zinc-600 dark:text-zinc-400 font-normal leading-[1.7] w-full">
              <p>
                История Heew началась не с абстрактных гипотез, а с прямого столкновения с реальностью отечественной ветеринарии. На протяжении многих лет клиники оставались заложниками монолитных программ, спроектированных более десятилетия назад.
              </p>
              <p>
                Эти системы создавались по принципу закрытых и громоздких баз данных: десятки модальных окон для оформления одного пациента, перегруженные интерфейсы, медленная работа и главное - полная невозможность адаптировать программу под себя. Если клинике требовалось добавить нестандартное поле в карту, настроить протокол для узкого специалиста или изменить карточку пациента, приходилось либо отказываться от идеи, либо месяцами ждать дорогостоящих доработок от разработчиков. Программа не помогала врачу, а заставляла его подстраивать медицинские процессы под свои жесткие ограничения.
              </p>
            </div>
          </div>

          {/* Раздел: Разработка в союзе с практикующими врачами */}
          <section className="mb-14 sm:mb-20 text-left">
            <h3 className="text-2xl sm:text-[28px] md:text-3xl lg:text-4xl font-bold text-zinc-950 dark:text-white leading-[1.24] tracking-tight mb-4 sm:mb-5">
              Разработка в союзе с практикующими врачами
            </h3>
            <p className="text-base sm:text-lg text-zinc-600 dark:text-zinc-400 mb-8 w-full leading-relaxed">
              Архитектура Heew проектировалась в постоянном диалоге с практикующими ветеринарными врачами, ежедневно ведущими приёмы, операции и стационар. Каждое решение в системе стало прямым ответом на реальные клинические и административные боли:
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6 items-stretch">
              <div className="h-full rounded-[28px] bg-[#f8f8f8] p-7 text-left dark:bg-zinc-900/90 sm:rounded-[32px] sm:p-8 md:p-9">
                <h4 className="text-[22px] sm:text-[24px] md:text-[26px] font-bold leading-[1.2] tracking-[-0.03em] text-zinc-950 dark:text-white">
                  Рабочее место врача в едином окне приёма
                </h4>
                <p className="mt-3.5 sm:mt-4 text-[15px] sm:text-[16px] text-zinc-600 dark:text-zinc-400 font-normal leading-relaxed">
                  Мы избавили доктора от необходимости переключаться между пятью несвязанными разделами. Рабочее место приёма объединяет паспорт пациента, структурированный SOAP-осмотр, витальные показатели, лист назначений и выставление счёта.
                </p>
              </div>

              <div className="h-full rounded-[28px] bg-[#f8f8f8] p-7 text-left dark:bg-zinc-900/90 sm:rounded-[32px] sm:p-8 md:p-9">
                <h4 className="text-[22px] sm:text-[24px] md:text-[26px] font-bold leading-[1.2] tracking-[-0.03em] text-zinc-950 dark:text-white">
                  Честное версионирование медкарты
                </h4>
                <p className="mt-3.5 sm:mt-4 text-[15px] sm:text-[16px] text-zinc-600 dark:text-zinc-400 font-normal leading-relaxed">
                  Вместо ненадёжных записей, которые можно случайно стереть или изменить задним числом, в Heew действует строгий клинический стандарт. Завершённый осмотр защищён от фальсификаций, а любые последующие уточнения вносятся как официальные дополнения (Addendum), защищая врача и клинику.
                </p>
              </div>

              <div className="h-full rounded-[28px] bg-[#f8f8f8] p-7 text-left dark:bg-zinc-900/90 sm:rounded-[32px] sm:p-8 md:p-9">
                <h4 className="text-[22px] sm:text-[24px] md:text-[26px] font-bold leading-[1.2] tracking-[-0.03em] text-zinc-950 dark:text-white">
                  Автоматическое списание по техкартам (FEFO)
                </h4>
                <p className="mt-3.5 sm:mt-4 text-[15px] sm:text-[16px] text-zinc-600 dark:text-zinc-400 font-normal leading-relaxed">
                  Врач не должен тратить время приёма на ручной поиск партий медикаментов. Препараты и расходные материалы списываются со склада по технологическим картам процедур с автоматическим выбором партий с ближайшим сроком годности.
                </p>
              </div>

              <div className="h-full rounded-[28px] bg-[#f8f8f8] p-7 text-left dark:bg-zinc-900/90 sm:rounded-[32px] sm:p-8 md:p-9">
                <h4 className="text-[22px] sm:text-[24px] md:text-[26px] font-bold leading-[1.2] tracking-[-0.03em] text-zinc-950 dark:text-white">
                  Прозрачная связь приёма, кассы и зарплаты
                </h4>
                <p className="mt-3.5 sm:mt-4 text-[15px] sm:text-[16px] text-zinc-600 dark:text-zinc-400 font-normal leading-relaxed">
                  Оказанные на приёме услуги сразу формируют состав счёта для кассы 54-ФЗ и автоматически распределяют сдельную оплату труда между исполнителями без ручных расчётов в конце месяца.
                </p>
              </div>
            </div>
          </section>

          {/* Раздел: Философия No-Code */}
          <section className="mb-14 sm:mb-20 text-left">
            <h3 className="text-2xl sm:text-[28px] md:text-3xl lg:text-4xl font-bold text-zinc-950 dark:text-white leading-[1.24] tracking-tight mb-4 sm:mb-5">
              Философия No-Code: свобода настройки без программистов
            </h3>
            <p className="text-base sm:text-lg text-zinc-600 dark:text-zinc-400 leading-relaxed mb-4">
              Ветеринарная медицина разнообразна: приём хирурга-ортопеда, дерматолога, офтальмолога или ратолога требует принципиально разного набора данных и протоколов. Попытка навязать всем один неизменяемый шаблон приводит к тому, что врачи начинают вести записи в сторонних блокнотах.
            </p>
            <p className="text-base sm:text-lg text-zinc-600 dark:text-zinc-400 leading-relaxed mb-4">
              В Heew управление структурой данных передано самой клинике. Без привлечения программистов управляющий или главный врач могут:
            </p>
            <ul className="space-y-2.5 text-sm sm:text-base text-zinc-600 dark:text-zinc-400">
              <li className="flex items-start gap-2.5">
                <span className="w-1.5 h-1.5 rounded-full bg-teal-600 dark:bg-teal-400 mt-2 shrink-0" />
                <span>Создавать собственные поля любых типов (числа, списки, даты, флаги)</span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="w-1.5 h-1.5 rounded-full bg-teal-600 dark:bg-teal-400 mt-2 shrink-0" />
                <span>Настраивать карточки клиентов и питомцев, убирая лишнее и выводя важное</span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="w-1.5 h-1.5 rounded-full bg-teal-600 dark:bg-teal-400 mt-2 shrink-0" />
                <span>Задавать правила видимости и обязательности полей в зависимости от условий</span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="w-1.5 h-1.5 rounded-full bg-teal-600 dark:bg-teal-400 mt-2 shrink-0" />
                <span>Создавать новые CRM-сущности и выстраивать связи между ними</span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="w-1.5 h-1.5 rounded-full bg-teal-600 dark:bg-teal-400 mt-2 shrink-0" />
                <span>Настраивать права доступа к информации вплоть до конкретного поля</span>
              </li>
            </ul>
          </section>

          {/* Раздел: Безопасность и надёжность данных */}
          <section className="mb-14 sm:mb-20 text-left">
            <h3 className="text-2xl sm:text-[28px] md:text-3xl lg:text-4xl font-bold text-zinc-950 dark:text-white leading-[1.24] tracking-tight mb-4 sm:mb-5">
              Безопасность и надёжность данных
            </h3>
            <p className="text-base sm:text-lg text-zinc-600 dark:text-zinc-400 leading-relaxed mb-4">
              Гибкость настройки сочетается со строгой изоляцией данных и платформенной стабильностью:
            </p>
            <ul className="space-y-2.5 text-sm sm:text-base text-zinc-600 dark:text-zinc-400">
              <li className="flex items-start gap-2.5">
                <span className="w-1.5 h-1.5 rounded-full bg-teal-600 dark:bg-teal-400 mt-2 shrink-0" />
                <span>Полная изоляция данных на уровне клиники (tenant isolation)</span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="w-1.5 h-1.5 rounded-full bg-teal-600 dark:bg-teal-400 mt-2 shrink-0" />
                <span>Строгая ролевая модель доступа (владелец, врачи, ассистенты, администраторы)</span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="w-1.5 h-1.5 rounded-full bg-teal-600 dark:bg-teal-400 mt-2 shrink-0" />
                <span>Детальный сквозной аудит всех действий пользователей</span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="w-1.5 h-1.5 rounded-full bg-teal-600 dark:bg-teal-400 mt-2 shrink-0" />
                <span>Встроенная касса 54-ФЗ с поддержкой фискальных чеков и безналичных оплат</span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="w-1.5 h-1.5 rounded-full bg-teal-600 dark:bg-teal-400 mt-2 shrink-0" />
                <span>Защита критических медицинских и финансовых записей от случайного удаления</span>
              </li>
            </ul>
          </section>

          {/* Финальный призыв к действию (CTA) */}
          <div className="pt-6 sm:pt-10 pb-4 sm:pb-8 text-center flex flex-col items-center justify-center w-full">
            <h3 className="text-2xl sm:text-3xl md:text-4xl font-bold text-zinc-950 dark:text-white leading-[1.24] tracking-tight">
              Попробуйте Heew в работе
            </h3>
            <p className="mt-3.5 sm:mt-4 text-base sm:text-lg md:text-xl text-zinc-600 dark:text-zinc-400 max-w-2xl leading-relaxed">
              Добавьте клинику и приступайте к работе оставив операционку нам
            </p>
            <Button
              size="lg"
              onClick={onRegisterClick}
              className="mt-6 sm:mt-8 h-12 sm:h-13 px-8 rounded-full bg-zinc-950 hover:bg-zinc-800 text-white dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-100 font-semibold text-sm sm:text-base transition-all shadow-xs cursor-pointer inline-flex items-center gap-2"
            >
              <span>Начать бесплатно</span>
              <ArrowRight className="size-4" />
            </Button>
          </div>
        </div>
      </main>

      <LandingFooter />
    </div>
  );
};
