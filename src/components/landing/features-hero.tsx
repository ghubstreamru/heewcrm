import React from "react";
import { ArrowRight } from "lucide-react";
import { LANDING_TOKENS } from "./landing-tokens";

interface FeaturesHeroProps {
  onDemoClick?: () => void;
  onRegisterClick?: () => void;
}

export const FeaturesHero: React.FC<FeaturesHeroProps> = ({
  onDemoClick,
}) => {
  return (
    <div className="bg-white dark:bg-zinc-950">
      {/* 1. Главный экран возможностей: контейнер 1080px как на всех страницах */}
      <section className={`${LANDING_TOKENS.container} pt-12 pb-12 sm:pt-16 sm:pb-16 lg:pt-20 lg:pb-20`}>
        <div className="w-full text-left">
          
          {/* Главный заголовок */}
          <h1 className="text-left font-bold tracking-[-0.035em] leading-[1.05] text-zinc-950 dark:text-white text-[34px] sm:text-[46px] md:text-[56px] lg:text-[68px] max-w-[960px]">
            Операционная платформа для ветеринарного бизнеса
          </h1>

          {/* Текст под заголовком (как на странице о компании /about) */}
          <div className="mt-6 sm:mt-8 max-w-[900px]">
            <h2 className="text-xl sm:text-2xl md:text-[26px] font-bold text-zinc-950 dark:text-white leading-[1.28] tracking-tight">
              Платформа, созданная на стыке строгой инженерной архитектуры и реального опыта ветеринарной практики.
            </h2>
            <p className="mt-3.5 text-base sm:text-lg text-zinc-600 dark:text-zinc-400 font-normal leading-[1.65]">
              Приём врача, структурированная медкарта SOAP, склад партий с контролем FEFO, касса 54-ФЗ, лабораторные исследования и веб-кабинет владельца объединены в единую систему без разрозненных программ и ручных переносов.
            </p>
          </div>

          {/* Крупная синяя кнопка (как на главной карточке hero) */}
          <div className="mt-8 sm:mt-9">
            <button
              type="button"
              onClick={onDemoClick}
              className="inline-flex items-center justify-center gap-2.5 rounded-xl bg-[#2563eb] px-7 py-4 text-base sm:text-[17px] font-semibold text-white shadow-md transition-all duration-200 hover:bg-[#1d4ed8] hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] focus-visible:ring-offset-2 active:scale-[0.99]"
            >
              <span>Открыть демо-клинику</span>
              <ArrowRight className="size-5" aria-hidden="true" />
            </button>
          </div>

          {/* 2. Ряд из 4 многослойных карточек возможностей с оригинальной фирменной палитрой Heew */}
          <div className="mt-12 sm:mt-14">
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4 sm:gap-4">
              
              {/* Карточка 1: ЭМК И ПРИЁМ (Фирменный лавандово-ирисовый оттенок Heew Core) */}
              <div
                style={{
                  background: "linear-gradient(320deg, #EDE9FE 0%, #FAF8FF 100%)",
                }}
                className="group relative flex min-h-[300px] sm:min-h-[320px] flex-col justify-between overflow-hidden rounded-[24px] p-5 sm:p-6 transition-all duration-200 hover:-translate-y-1 hover:shadow-md"
              >
                {/* Векторный многослойный слой: точная геометрия card_bg_62.svg из RetailCRM */}
                <svg
                  className="pointer-events-none absolute inset-0 size-full object-cover"
                  viewBox="0 0 573 552"
                  fill="none"
                  preserveAspectRatio="xMidYMid slice"
                  aria-hidden="true"
                >
                  <g clipPath="url(#heew_emk_clip)">
                    <rect
                      x="323.521"
                      y="7.62988"
                      width="244.22"
                      height="244.22"
                      rx="122.11"
                      transform="rotate(92.9643 323.521 7.62988)"
                      fill="url(#heew_emk_p0)"
                    />
                    <rect
                      x="656.66"
                      y="319.951"
                      width="420.393"
                      height="420.393"
                      rx="210.196"
                      transform="rotate(131.207 656.66 319.951)"
                      fill="url(#heew_emk_p1)"
                    />
                    <rect
                      x="36.2793"
                      y="165.92"
                      width="244.22"
                      height="244.22"
                      rx="122.11"
                      transform="rotate(14.7744 36.2793 165.92)"
                      fill="url(#heew_emk_p2)"
                    />
                  </g>
                  <defs>
                    <linearGradient id="heew_emk_p0" x1="352.936" y1="7.62988" x2="455.641" y2="282.721" gradientUnits="userSpaceOnUse">
                      <stop stopColor="#DDD6FE" />
                      <stop offset="1" stopColor="#F5F3FF" />
                    </linearGradient>
                    <linearGradient id="heew_emk_p1" x1="707.293" y1="319.951" x2="884.086" y2="793.484" gradientUnits="userSpaceOnUse">
                      <stop stopColor="#C4B5FD" stopOpacity="0.7" />
                      <stop offset="1" stopColor="#EDE9FE" stopOpacity="0.3" />
                    </linearGradient>
                    <linearGradient id="heew_emk_p2" x1="65.6934" y1="165.92" x2="168.399" y2="441.011" gradientUnits="userSpaceOnUse">
                      <stop stopColor="#DDD6FE" />
                      <stop offset="1" stopColor="#FAF8FF" />
                    </linearGradient>
                    <clipPath id="heew_emk_clip">
                      <rect width="573" height="552" fill="white" />
                    </clipPath>
                  </defs>
                </svg>

                {/* Верхняя строка: модуль */}
                <div className="relative z-10">
                  <span className="text-xs font-bold tracking-wider text-[#172B4D]/80 uppercase">
                    ЭМК И ПРИЁМ
                  </span>
                </div>

                {/* Нижняя метрика и подпись */}
                <div className="relative z-10">
                  <div className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#172B4D] leading-none mb-2">
                    +40%
                  </div>
                  <p className="text-xs sm:text-[13px] font-medium text-[#44546F] leading-snug">
                    ускорили ведение приёма и протокола
                  </p>
                </div>
              </div>

              {/* Карточка 2: СКЛАД И FEFO (Теплый янтарно-медовый оттенок) */}
              <div
                style={{
                  background: "linear-gradient(320deg, #FEF3C7 0%, #FFFDF5 100%)",
                }}
                className="group relative flex min-h-[300px] sm:min-h-[320px] flex-col justify-between overflow-hidden rounded-[24px] p-5 sm:p-6 transition-all duration-200 hover:-translate-y-1 hover:shadow-md"
              >
                {/* Векторный многослойный слой: точная геометрия card_bg_49_783100.svg из RetailCRM */}
                <svg
                  className="pointer-events-none absolute inset-0 size-full object-cover"
                  viewBox="0 0 379 456"
                  fill="none"
                  preserveAspectRatio="xMidYMid slice"
                  aria-hidden="true"
                >
                  <g clipPath="url(#heew_inv_clip)">
                    <path
                      d="M319.437 21.1118C358.03 28.052 383.69 64.9641 376.75 103.557L361.619 187.695C354.679 226.288 317.767 251.947 279.174 245.007L187.168 228.462C148.575 221.521 122.915 184.609 129.855 146.016L144.986 61.8789C151.926 23.2858 188.838 -2.37401 227.431 4.56624L319.437 21.1118Z"
                      fill="url(#heew_inv_p0)"
                    />
                    <rect
                      x="320.113"
                      y="342.614"
                      width="266.85"
                      height="253.698"
                      rx="71"
                      transform="rotate(-175.647 320.113 342.614)"
                      fill="url(#heew_inv_p1)"
                    />
                    <rect
                      x="281.496"
                      y="144.985"
                      width="277.338"
                      height="292.41"
                      rx="71"
                      transform="rotate(81.4749 281.496 144.985)"
                      fill="url(#heew_inv_p2)"
                    />
                  </g>
                  <defs>
                    <linearGradient id="heew_inv_p0" x1="150.956" y1="1.05229" x2="381.698" y2="28.9605" gradientUnits="userSpaceOnUse">
                      <stop stopColor="#FDE68A" />
                      <stop offset="1" stopColor="#FEF9C3" />
                    </linearGradient>
                    <linearGradient id="heew_inv_p1" x1="591.642" y1="596.312" x2="319.114" y2="589.02" gradientUnits="userSpaceOnUse">
                      <stop stopColor="#FCD34D" stopOpacity="0.7" />
                      <stop offset="1" stopColor="#FEF3C7" stopOpacity="0.3" />
                    </linearGradient>
                    <linearGradient id="heew_inv_p2" x1="411.884" y1="96.9259" x2="619.732" y2="277.078" gradientUnits="userSpaceOnUse">
                      <stop stopColor="#FDE68A" />
                      <stop offset="1" stopColor="#FFFDF5" />
                    </linearGradient>
                    <clipPath id="heew_inv_clip">
                      <rect width="379" height="456" fill="white" />
                    </clipPath>
                  </defs>
                </svg>

                <div className="relative z-10">
                  <span className="text-xs font-bold tracking-wider text-[#172B4D]/80 uppercase">
                    СКЛАД И FEFO
                  </span>
                </div>

                <div className="relative z-10">
                  <div className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#172B4D] leading-none mb-2">
                    100%
                  </div>
                  <p className="text-xs sm:text-[13px] font-medium text-[#44546F] leading-snug">
                    контроль сроков годности и партий
                  </p>
                </div>
              </div>

              {/* Карточка 3: ЛАБОРАТОРИЯ (Чистый диагностический лазурно-небесный оттенок) */}
              <div
                style={{
                  background: "radial-gradient(circle, #FFFFFF 0%, #E0F2FE 100%)",
                }}
                className="group relative flex min-h-[300px] sm:min-h-[320px] flex-col justify-between overflow-hidden rounded-[24px] p-5 sm:p-6 transition-all duration-200 hover:-translate-y-1 hover:shadow-md"
              >
                {/* Векторный многослойный слой: точная геометрия card_bg_33_818936.svg из RetailCRM */}
                <svg
                  className="pointer-events-none absolute inset-0 size-full object-cover"
                  viewBox="0 0 632 556"
                  fill="none"
                  preserveAspectRatio="xMidYMid slice"
                  aria-hidden="true"
                >
                  <circle
                    cx="358.466"
                    cy="272.66"
                    r="208.043"
                    transform="rotate(112.931 358.466 272.66)"
                    fill="url(#heew_lab_p0)"
                  />
                  <circle
                    cx="111.49"
                    cy="444.133"
                    r="79.0466"
                    transform="rotate(139.192 111.49 444.133)"
                    fill="url(#heew_lab_p1)"
                  />
                  <defs>
                    <linearGradient id="heew_lab_p0" x1="291.867" y1="64.6174" x2="533.501" y2="141.97" gradientUnits="userSpaceOnUse">
                      <stop stopColor="#BAE6FD" />
                      <stop offset="1" stopColor="#F0F9FF" />
                    </linearGradient>
                    <linearGradient id="heew_lab_p1" x1="86.1852" y1="365.087" x2="177.995" y2="394.477" gradientUnits="userSpaceOnUse">
                      <stop stopColor="#7DD3FC" stopOpacity="0.7" />
                      <stop offset="1" stopColor="#E0F2FE" />
                    </linearGradient>
                  </defs>
                </svg>

                <div className="relative z-10">
                  <span className="text-xs font-bold tracking-wider text-[#172B4D]/80 uppercase">
                    ЛАБОРАТОРИЯ
                  </span>
                </div>

                <div className="relative z-10">
                  <div className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#172B4D] leading-none mb-2">
                    2 мин
                  </div>
                  <p className="text-xs sm:text-[13px] font-medium text-[#44546F] leading-snug">
                    бланк с референсами доступен врачу
                  </p>
                </div>
              </div>

              {/* Карточка 4: КАБИНЕТ ВЛАДЕЛЬЦА (Свежий мятно-изумрудный био-комфорт Heew Care) */}
              <div
                style={{
                  background: "linear-gradient(320deg, #D1FAE5 0%, #F0FDF4 100%)",
                }}
                className="group relative flex min-h-[300px] sm:min-h-[320px] flex-col justify-between overflow-hidden rounded-[24px] p-5 sm:p-6 transition-all duration-200 hover:-translate-y-1 hover:shadow-md"
              >
                {/* Векторный многослойный слой: зеркальное отражение точной геометрии card_bg_62.svg из RetailCRM */}
                <svg
                  className="pointer-events-none absolute inset-0 size-full object-cover scale-x-[-1]"
                  viewBox="0 0 573 552"
                  fill="none"
                  preserveAspectRatio="xMidYMid slice"
                  aria-hidden="true"
                >
                  <g clipPath="url(#heew_owner_clip)">
                    <rect
                      x="323.521"
                      y="7.62988"
                      width="244.22"
                      height="244.22"
                      rx="122.11"
                      transform="rotate(92.9643 323.521 7.62988)"
                      fill="url(#heew_owner_p0)"
                    />
                    <rect
                      x="656.66"
                      y="319.951"
                      width="420.393"
                      height="420.393"
                      rx="210.196"
                      transform="rotate(131.207 656.66 319.951)"
                      fill="url(#heew_owner_p1)"
                    />
                    <rect
                      x="36.2793"
                      y="165.92"
                      width="244.22"
                      height="244.22"
                      rx="122.11"
                      transform="rotate(14.7744 36.2793 165.92)"
                      fill="url(#heew_owner_p2)"
                    />
                  </g>
                  <defs>
                    <linearGradient id="heew_owner_p0" x1="352.936" y1="7.62988" x2="455.641" y2="282.721" gradientUnits="userSpaceOnUse">
                      <stop stopColor="#A7F3D0" />
                      <stop offset="1" stopColor="#ECFDF5" />
                    </linearGradient>
                    <linearGradient id="heew_owner_p1" x1="707.293" y1="319.951" x2="884.086" y2="793.484" gradientUnits="userSpaceOnUse">
                      <stop stopColor="#6EE7B7" stopOpacity="0.6" />
                      <stop offset="1" stopColor="#D1FAE5" stopOpacity="0.3" />
                    </linearGradient>
                    <linearGradient id="heew_owner_p2" x1="65.6934" y1="165.92" x2="168.399" y2="441.011" gradientUnits="userSpaceOnUse">
                      <stop stopColor="#A7F3D0" />
                      <stop offset="1" stopColor="#F0FDF4" />
                    </linearGradient>
                    <clipPath id="heew_owner_clip">
                      <rect width="573" height="552" fill="white" />
                    </clipPath>
                  </defs>
                </svg>

                <div className="relative z-10">
                  <span className="text-xs font-bold tracking-wider text-[#172B4D]/80 uppercase">
                    КАБИНЕТ ВЛАДЕЛЬЦА
                  </span>
                </div>

                <div className="relative z-10">
                  <div className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#172B4D] leading-none mb-2">
                    24/7
                  </div>
                  <p className="text-xs sm:text-[13px] font-medium text-[#44546F] leading-snug">
                    онлайн-запись и чеки в смартфоне
                  </p>
                </div>
              </div>
            </div>

            {/* Подвал-кнопка под карточками */}
            <div className="mt-5 sm:mt-6">
              <a
                href="#medical-record"
                className="flex w-full items-center justify-center gap-2.5 rounded-2xl bg-[#F4F5F7] py-4 sm:py-5 px-6 sm:px-8 text-center text-base sm:text-[17px] font-semibold text-[#172B4D] transition-all hover:bg-[#EBECF0] hover:text-[#2563eb] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]"
              >
                <span>Увидеть больше возможностей</span>
                <span className="text-lg sm:text-xl leading-none" aria-hidden="true">→</span>
              </a>
            </div>
          </div>

        </div>
      </section>
    </div>
  );
};

