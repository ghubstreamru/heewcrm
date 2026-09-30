import React from "react";
import { ArrowRight } from "lucide-react";

export const KnowledgeSharingSection: React.FC = () => {
  return (
    <section className="py-10 sm:py-14 md:py-16 bg-white text-[#172B4D]">
      <div className="public-container">
        {/* Заголовок в стиле Контура */}
        <div className="mb-6 sm:mb-8">
          <h2 className="text-3xl sm:text-4xl md:text-[44px] font-bold text-[#172B4D] tracking-[-0.03em] leading-[1.1]">
            Делимся знаниями
          </h2>
        </div>

        {/* Сетка из 2 карточек (Телеграм #0088cc и ВКонтакте #0077FF) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
          {/* КАРТОЧКА 1: Телеграм (#0088cc) */}
          <div className="rounded-[28px] bg-[#0088cc] text-white p-6 sm:p-7 md:p-8 flex flex-col justify-between overflow-hidden relative h-[430px] sm:h-[460px]">
            <div className="relative z-10">
              <h3 className="text-2xl sm:text-[28px] font-bold tracking-tight text-white leading-snug">
                Телеграм
              </h3>
              <p className="mt-2.5 text-xs sm:text-sm text-white/90 leading-relaxed max-w-[400px]">
                Рассказываем об обновлениях сервиса, делимся ветеринарной практикой и кейсами эффективного управления клиникой.
              </p>
              <div className="mt-4 mb-2 sm:mb-4">
                <a
                  href="https://t.me/heew_ru"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-white hover:underline underline-offset-4 transition-colors"
                >
                  <span>Подробнее</span>
                  <ArrowRight className="size-3.5" />
                </a>
              </div>
            </div>

            {/* Мокап смартфона с увеличенным пространством сверху и вылетом снизу */}
            <div className="flex justify-center -mb-10 sm:-mb-12 md:-mb-14 pointer-events-none select-none">
              <div className="relative w-[260px] sm:w-[290px] h-[260px] sm:h-[280px] rounded-t-[32px] bg-[#1C1C1E] p-2 pb-0 shadow-[0_20px_50px_rgba(0,0,0,0.25)] border-t-2 border-x-2 border-zinc-700/60 overflow-hidden">
                {/* Динамический остров */}
                <div className="absolute top-2.5 left-1/2 -translate-x-1/2 w-24 h-3.5 bg-[#000000] rounded-full z-20 flex items-center justify-end px-2.5">
                  <div className="size-1.5 rounded-full bg-zinc-900 border border-zinc-800" />
                </div>
                {/* Экран телефона с постом */}
                <div className="rounded-t-[24px] overflow-hidden bg-[#181818] pt-6 h-full">
                  <img
                    src="/landing/telegram-post.jpg"
                    alt="Телеграм канал Heew CRM"
                    className="w-full h-auto object-top object-cover block"
                    loading="lazy"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* КАРТОЧКА 2: ВКонтакте (#0077FF) */}
          <div className="rounded-[28px] bg-[#0077FF] text-white p-6 sm:p-7 md:p-8 flex flex-col justify-between overflow-hidden relative h-[430px] sm:h-[460px]">
            <div className="relative z-10">
              <h3 className="text-2xl sm:text-[28px] font-bold tracking-tight text-white leading-snug">
                ВКонтакте
              </h3>
              <p className="mt-2.5 text-xs sm:text-sm text-white/90 leading-relaxed max-w-[400px]">
                Полезные статьи, разборы реальных ситуаций в клинике, вебинары и общение с ветеринарным сообществом.
              </p>
              <div className="mt-4 mb-2 sm:mb-4">
                <a
                  href="https://vk.ru/heewcrm"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-white hover:underline underline-offset-4 transition-colors"
                >
                  <span>Подробнее</span>
                  <ArrowRight className="size-3.5" />
                </a>
              </div>
            </div>

            {/* Мокап смартфона с увеличенным пространством сверху и вылетом снизу */}
            <div className="flex justify-center -mb-10 sm:-mb-12 md:-mb-14 pointer-events-none select-none">
              <div className="relative w-[260px] sm:w-[290px] h-[260px] sm:h-[280px] rounded-t-[32px] bg-[#1C1C1E] p-2 pb-0 shadow-[0_20px_50px_rgba(0,0,0,0.25)] border-t-2 border-x-2 border-zinc-700/60 overflow-hidden">
                {/* Динамический остров */}
                <div className="absolute top-2.5 left-1/2 -translate-x-1/2 w-24 h-3.5 bg-[#000000] rounded-full z-20 flex items-center justify-end px-2.5">
                  <div className="size-1.5 rounded-full bg-zinc-900 border border-zinc-800" />
                </div>
                {/* Экран телефона с постом */}
                <div className="rounded-t-[24px] overflow-hidden bg-[#181818] pt-6 h-full">
                  <img
                    src="/landing/vk-post.jpg"
                    alt="Сообщество ВКонтакте Heew CRM"
                    className="w-full h-auto object-top object-cover block"
                    loading="lazy"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
