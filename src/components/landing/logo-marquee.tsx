import React from "react";
import vetAiExam from "@/assets/landing/vet-ai-exam.jpg";
import vetAiPuppyArms from "@/assets/landing/vet-ai-puppy-arms.jpg";
import vetAiPuppyKiss from "@/assets/landing/vet-ai-puppy-kiss.jpg";
import vetAiCat from "@/assets/landing/vet-ai-cat.jpg";

export const LogoMarquee: React.FC = () => {
  return (
    <section id="features" className="relative scroll-mt-24 bg-white pt-7 sm:pt-9 md:pt-10 pb-8 sm:pb-10 md:pb-12 dark:bg-zinc-950">
      {/* SVG-определения геометрических масок Контура */}
      <svg className="absolute w-0 h-0 pointer-events-none" aria-hidden="true" focusable="false">
        <defs>
          {/* Форма 1: Карточка с мягкой выемкой (notch) в правом нижнем углу */}
          <clipPath id="heew-shape-notch" clipPathUnits="objectBoundingBox">
            <path d="M 0.08,0 H 0.92 C 0.96,0 1,0.04 1,0.08 V 0.60 C 1,0.66 0.96,0.70 0.88,0.70 H 0.76 C 0.70,0.70 0.66,0.74 0.66,0.82 V 0.92 C 0.66,0.96 0.62,1 0.56,1 H 0.08 C 0.04,1 0,0.96 0,0.92 V 0.08 C 0,0.04 0.04,0 0.08,0 Z" />
          </clipPath>

          {/* Форма 2: Вертикальная двойная арка-капсула (бинокль) */}
          <clipPath id="heew-shape-double-arch" clipPathUnits="objectBoundingBox">
            <path d="M 0.25,0 C 0.38,0 0.46,0.07 0.5,0.15 C 0.54,0.07 0.62,0 0.75,0 C 0.89,0 1,0.11 1,0.25 V 0.75 C 1,0.89 0.89,1 0.75,1 C 0.62,1 0.54,0.93 0.5,0.85 C 0.46,0.93 0.38,1 0.25,1 C 0.11,1 0,0.89 0,0.75 V 0.25 C 0,0.11 0.11,0 0.25,0 Z" />
          </clipPath>

          {/* Форма 4: Горизонтальные плавные сопряжения с умеренными боковыми талиями */}
          <clipPath id="heew-shape-figure8" clipPathUnits="objectBoundingBox">
            <path d="M 0.08,0 H 0.92 C 0.96,0 1,0.04 1,0.08 V 0.35 C 1,0.42 0.95,0.46 0.95,0.50 C 0.95,0.54 1,0.58 1,0.65 V 0.92 C 1,0.96 0.96,1 0.92,1 H 0.08 C 0.04,1 0,0.96 0,0.92 V 0.65 C 0,0.58 0.05,0.54 0.05,0.50 C 0.05,0.46 0,0.42 0,0.35 V 0.08 C 0,0.04 0.04,0 0.08,0 Z" />
          </clipPath>
        </defs>
      </svg>

      <div className="public-container text-left">
        <h2 className="text-3xl sm:text-4xl md:text-[44px] lg:text-[50px] font-bold text-zinc-950 dark:text-white tracking-[-0.03em] leading-[1.08]">
          Heew AI помогает команде работать быстрее
        </h2>
        <p className="mt-4 sm:mt-5 md:mt-6 text-[1.2rem] text-zinc-600 dark:text-zinc-400 font-normal leading-relaxed">
          Голосовой ввод, сводка по пациенту и структурированные черновики сокращают рутину. AI работает только с доступными сотруднику данными, а клинические записи сохраняются после проверки врача.
        </p>

        {/* Сетка 3x3:
            Ряд 1: Текст 1 (Голосовые приёмы) | Слот 1 (Осмотр щенка с выемкой) | Текст 2 (Быстрый анамнез)
            Ряд 2: Слот 2 (Кот в двойной арке) | Текст 3 (Транскрипция звонков) | Слот 3 (Щенок в сквиркле со стрелкой)
            Ряд 3: Текст 4 (Умные напоминания) | Слот 4 (Поцелуй щенка в песочных часах) | Текст 5 (Полный контроль) */}
        <div className="mt-10 sm:mt-12 md:mt-14 grid grid-cols-1 md:grid-cols-3 gap-5 sm:gap-6 items-stretch">

          {/* РЯД 1 / КОЛОНКА 1: Текст 1 (Голосовые приёмы) */}
          <div className="h-full rounded-[28px] bg-[#f8f8f8] p-7 text-left dark:bg-zinc-900/90 sm:rounded-[32px] sm:p-8 md:p-9">
            <h3 className="text-[24px] font-bold leading-[1.15] tracking-[-0.03em] text-black dark:text-white sm:text-[26px] md:text-[28px]">
              Голосовой приём
            </h3>
            <p className="mt-3.5 sm:mt-4 text-[15px] sm:text-[16px] text-zinc-600 dark:text-zinc-400 font-normal leading-relaxed">
              Надиктуйте ход осмотра — Heew AI подготовит структурированный черновик для проверки врачом.
            </p>
          </div>

          {/* РЯД 1 / КОЛОНКА 2: Картинка 1 (Осмотр щенка на столике, выемка с двойным полукругом) */}
          <div className="relative w-full h-full min-h-[260px] sm:min-h-[280px] md:min-h-[300px] select-none group flex items-center justify-center">
            <div
              className="w-full h-full overflow-hidden transition-transform duration-500 ease-out group-hover:scale-[1.02]"
              style={{ clipPath: "url(#heew-shape-notch)", WebkitClipPath: "url(#heew-shape-notch)" }}
            >
              <img
                src={vetAiExam}
                alt="Врач осматривает щенка на приёме в клинике Heew"
                className="w-full h-full object-cover object-[center_30%]"
                loading="lazy"
              />
            </div>
            {/* Графический акцент Контура: сопряжённые полукруги D-shapes */}
            <div className="absolute bottom-1 right-1 sm:bottom-2 sm:right-2 flex items-center gap-1 sm:gap-1.5 pointer-events-none" aria-hidden="true">
              <div className="w-4 sm:w-5 h-8 sm:h-10 bg-[#0D7E73] rounded-r-full shadow-sm" />
              <div className="w-4 sm:w-5 h-8 sm:h-10 bg-[#14b8a6] rounded-r-full shadow-sm" />
            </div>
          </div>

          {/* РЯД 1 / КОЛОНКА 3: Текст 2 (Быстрый анамнез) */}
          <div className="h-full rounded-[28px] bg-[#f8f8f8] p-7 text-left dark:bg-zinc-900/90 sm:rounded-[32px] sm:p-8 md:p-9">
            <h3 className="text-[24px] font-bold leading-[1.15] tracking-[-0.03em] text-black dark:text-white sm:text-[26px] md:text-[28px]">
              Сводка пациента
            </h3>
            <p className="mt-3.5 sm:mt-4 text-[15px] sm:text-[16px] text-zinc-600 dark:text-zinc-400 font-normal leading-relaxed">
              Получите главное из истории визитов, диагнозов, показателей и рекомендаций перед приёмом.
            </p>
          </div>

          {/* РЯД 2 / КОЛОНКА 1: Картинка 2 (Доктор с котиком в двойной вертикальной арке) */}
          <div className="relative w-full h-full min-h-[260px] sm:min-h-[280px] md:min-h-[300px] select-none group flex items-center justify-center">
            <div
              className="w-full h-full overflow-hidden transition-transform duration-500 ease-out group-hover:scale-[1.02]"
              style={{ clipPath: "url(#heew-shape-double-arch)", WebkitClipPath: "url(#heew-shape-double-arch)" }}
            >
              <img
                src={vetAiCat}
                alt="Пациент клиники кот на руках у ветеринарного врача"
                className="w-full h-full object-cover object-[center_22%]"
                loading="lazy"
              />
            </div>
            {/* Геометрический 4-лучевой символ Контура в верхнем углу */}
            <div className="absolute top-2 right-2 sm:top-3 sm:right-3 w-8 h-8 sm:w-9 sm:h-9 rounded-2xl bg-[#0D7E73] text-white flex items-center justify-center shadow-md shadow-[#0D7E73]/25 pointer-events-none" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 2C12.5 7.5 16.5 11.5 22 12C16.5 12.5 12.5 16.5 12 22C11.5 16.5 7.5 12.5 2 12C7.5 11.5 11.5 7.5 12 2Z" />
              </svg>
            </div>
          </div>

          {/* РЯД 2 / КОЛОНКА 2: Текст 3 (Транскрипция звонков) */}
          <div className="h-full rounded-[28px] bg-[#f8f8f8] p-7 text-left dark:bg-zinc-900/90 sm:rounded-[32px] sm:p-8 md:p-9">
            <h3 className="text-[24px] font-bold leading-[1.15] tracking-[-0.03em] text-black dark:text-white sm:text-[26px] md:text-[28px]">
              Клинический черновик
            </h3>
            <p className="mt-3.5 sm:mt-4 text-[15px] sm:text-[16px] text-zinc-600 dark:text-zinc-400 font-normal leading-relaxed">
              Разделите жалобы, результаты осмотра и план, не превращая предположение в готовый диагноз.
            </p>
          </div>

          {/* РЯД 2 / КОЛОНКА 3: Картинка 3 (Щенок на весу в диагональном сквиркле со стрелкой Контура) */}
          <div className="relative w-full h-full min-h-[260px] sm:min-h-[280px] md:min-h-[300px] select-none group flex items-center justify-center">
            <div className="w-full h-full rounded-tl-[48px] sm:rounded-tl-[64px] rounded-br-[48px] sm:rounded-br-[64px] rounded-tr-[24px] rounded-bl-[24px] overflow-hidden transition-transform duration-500 ease-out group-hover:scale-[1.02]">
              <img
                src={vetAiPuppyArms}
                alt="Ветеринарный осмотр щенка"
                className="w-full h-full object-cover object-[center_28%]"
                loading="lazy"
              />
            </div>
            {/* Круглая плашка с чистой диагональной стрелкой Контура */}
            <div className="absolute top-3 right-3 sm:top-4 sm:right-4 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-[#0D7E73] text-white flex items-center justify-center shadow-lg shadow-[#0D7E73]/30 transition-transform duration-300 group-hover:scale-110 pointer-events-none" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <line x1="7" y1="17" x2="17" y2="7" />
                <polyline points="7 7 17 7 17 17" />
              </svg>
            </div>
          </div>

          {/* РЯД 3 / КОЛОНКА 1: Текст 4 (Умные напоминания) */}
          <div className="h-full rounded-[28px] bg-[#f8f8f8] p-7 text-left dark:bg-zinc-900/90 sm:rounded-[32px] sm:p-8 md:p-9">
            <h3 className="text-[24px] font-bold leading-[1.15] tracking-[-0.03em] text-black dark:text-white sm:text-[26px] md:text-[28px]">
              Помощник команды
            </h3>
            <p className="mt-3.5 sm:mt-4 text-[15px] sm:text-[16px] text-zinc-600 dark:text-zinc-400 font-normal leading-relaxed">
              Создавайте клиентов, питомцев, задачи и медицинские черновики через предварительный просмотр.
            </p>
          </div>

          {/* РЯД 3 / КОЛОНКА 2: Картинка 4 (Щенок целует доктора в мягкой горизонтальной геометрии) */}
          <div className="relative w-full h-full min-h-[260px] sm:min-h-[280px] md:min-h-[300px] select-none group flex items-center justify-center">
            <div
              className="w-full h-full overflow-hidden transition-transform duration-500 ease-out group-hover:scale-[1.02]"
              style={{ clipPath: "url(#heew-shape-figure8)", WebkitClipPath: "url(#heew-shape-figure8)" }}
            >
              <img
                src={vetAiPuppyKiss}
                alt="Щенок целует врача в клинике Heew"
                className="w-full h-full object-cover object-[center_35%]"
                loading="lazy"
              />
            </div>
          </div>

          {/* РЯД 3 / КОЛОНКА 3: Текст 5 (Полный контроль) */}
          <div className="h-full rounded-[28px] bg-[#f8f8f8] p-7 text-left dark:bg-zinc-900/90 sm:rounded-[32px] sm:p-8 md:p-9">
            <h3 className="text-[24px] font-bold leading-[1.15] tracking-[-0.03em] text-black dark:text-white sm:text-[26px] md:text-[28px]">
              Контроль действий
            </h3>
            <p className="mt-3.5 sm:mt-4 text-[15px] sm:text-[16px] text-zinc-600 dark:text-zinc-400 font-normal leading-relaxed">
              Проверяйте предлагаемые изменения до сохранения с учётом роли сотрудника и его прав доступа.
            </p>
          </div>

        </div>
      </div>
    </section>
  );
};
