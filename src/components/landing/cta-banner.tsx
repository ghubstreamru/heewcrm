import React from "react";
import { ArrowRight, CheckCircle2, Compass } from "lucide-react";
import { Button } from "@/components/ui/button";

interface CtaBannerProps {
  onRegisterClick: () => void;
  onDemoLoginClick?: () => void;
}

export const CtaBanner: React.FC<CtaBannerProps> = ({
  onRegisterClick,
  onDemoLoginClick,
}) => {
  return (
    <section className="py-16 lg:py-24 bg-zinc-50 dark:bg-zinc-950">
      <div className="mx-auto w-[95%] max-w-[1800px] px-2 sm:px-4 lg:px-6">
        <div className="relative overflow-hidden rounded-[32px] bg-gradient-to-br from-zinc-900 via-[#111215] to-zinc-950 p-8 sm:p-14 lg:p-20 text-white shadow-2xl border border-zinc-800">
          {/* Декоративное радиальное свечение */}
          <div className="absolute top-0 right-0 size-96 bg-indigo-500/15 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute bottom-0 left-1/4 size-80 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />

          <div className="relative z-10 max-w-3xl">
            <div className="inline-flex items-center gap-2 rounded-xl bg-zinc-800/80 px-3 py-1.5 text-xs font-semibold text-zinc-300 mb-6 border border-zinc-700/60">
              <img src="/favicon.svg" alt="Heew" className="size-4" />
              <span>Быстрый старт</span>
            </div>

            <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white leading-tight">
              Готовы освободить врачей от рутины и навести порядок?
            </h2>

            <p className="mt-4 text-base sm:text-lg text-zinc-300 leading-relaxed max-w-2xl">
              Создайте клинику за 30 секунд. Тестируйте полный функционал платформы
              60 дней бесплатно. Наш инженер поможет перенести базу без потери данных.
            </p>

            <div className="mt-8 flex flex-col sm:flex-row items-stretch sm:items-center gap-3.5">
              <Button
                size="lg"
                onClick={onRegisterClick}
                className="h-12 px-8 rounded-xl font-medium text-sm gap-2 bg-white text-zinc-900 hover:bg-zinc-100 shadow-md"
              >
                Создать клинику бесплатно
                <ArrowRight className="size-4" />
              </Button>
              {onDemoLoginClick && (
                <Button
                  size="lg"
                  variant="outline"
                  onClick={onDemoLoginClick}
                  className="h-12 px-7 rounded-xl font-medium text-sm gap-2 border-zinc-700 bg-zinc-800/80 hover:bg-zinc-700 text-white shadow-xs"
                >
                  <Compass className="size-4 text-violet-400" />
                  Посмотреть демо-клинику в 1 клик
                </Button>
              )}
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-zinc-400 font-medium">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="size-3.5 text-emerald-400" />
                60 дней без оплаты
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="size-3.5 text-emerald-400" />
                Без привязки карты
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="size-3.5 text-emerald-400" />
                Помощь в переносе базы
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
