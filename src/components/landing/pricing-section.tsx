import React, { useEffect, useRef, useState } from "react";
import { ArrowRight, Info } from "lucide-react";
import { Button } from "@/components/ui/button";

interface PricingSectionProps {
  onRegisterClick?: () => void;
}

export const PricingSection: React.FC<PricingSectionProps> = ({
  onRegisterClick: _onRegisterClick,
}) => {
  return (
    <section
      id="pricing"
      className="scroll-mt-24 py-8 sm:py-10 md:py-12 bg-white overflow-hidden"
    >
      <div className="public-container text-left">
        {/* Заголовок блока калькулятора */}
        <div className="mb-8 sm:mb-10">
          <h2 className="text-3xl sm:text-4xl md:text-[44px] lg:text-[50px] font-bold text-zinc-950 tracking-[-0.03em] leading-[1.08]">
            Рассчитайте стоимость Heew CRM
          </h2>
          <p className="mt-4 sm:mt-5 text-[1.2rem] text-zinc-600 font-normal leading-relaxed">
            Укажите количество практикующих врачей, филиалов и планируемый объём работы с Heew AI.
          </p>
        </div>

        <PricingCalculator />
      </div>
    </section>
  );
};
const PricingCalculator: React.FC = () => {
  // Параметры калькулятора, привязанные к тарифной сетке Heew CRM:
  // Кабинет (до 2 врачей, 1 филиал, до 100 AI/мес.): 1 490 руб/мес (1 110 при годовой)
  // Клиника (до 6 врачей, 2 филиала, до 500 AI/мес.): 3 990 руб/мес (2 990 при годовой)
  // Госпиталь (до 15 врачей, 5 филиалов, до 2 000 AI/мес.): 7 990 руб/мес (5 990 при годовой)
  // Сеть клиник (неограниченно врачей и филиалов, до 10 000 AI/мес.): 14 900 руб/мес (11 170 при годовой)

  const [doctors, setDoctors] = useState<number>(3); // 1 - 30+
  const [branches, setBranches] = useState<number>(1); // 1 - 10+
  const [aiRequests, setAiRequests] = useState<number>(200); // 0 - 2 000+

  // Период: 12 месяцев (скидка 25%) или 1 месяц
  const [isCalcYearly, setIsCalcYearly] = useState<boolean>(true);
  const [isDoctorTooltipOpen, setIsDoctorTooltipOpen] = useState(false);
  const doctorTooltipRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (doctorTooltipRef.current && !doctorTooltipRef.current.contains(event.target as Node)) {
        setIsDoctorTooltipOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsDoctorTooltipOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown, { passive: true });
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  // Вычисляем рекомендуемый тариф платформы строго по тарифной сетке
  let recommendedPlan = {
    name: "Клиника",
    monthlyBase: 3990,
    yearlyBase: 2990,
  };

  if (doctors <= 2 && branches <= 1 && aiRequests <= 100) {
    recommendedPlan = {
      name: "Кабинет",
      monthlyBase: 1490,
      yearlyBase: 1110,
    };
  } else if (doctors <= 6 && branches <= 2 && aiRequests <= 500) {
    recommendedPlan = {
      name: "Клиника",
      monthlyBase: 3990,
      yearlyBase: 2990,
    };
  } else if (doctors <= 15 && branches <= 5 && aiRequests <= 2000) {
    recommendedPlan = {
      name: "Госпиталь",
      monthlyBase: 7990,
      yearlyBase: 5990,
    };
  } else {
    recommendedPlan = {
      name: "Сеть клиник",
      monthlyBase: 14900,
      yearlyBase: 11170,
    };
  }

  // Стоимость подписки строго равна стоимости тарифа без скрытых доплат
  const monthlyTotal = recommendedPlan.monthlyBase;
  const yearlyMonthlyPrice = recommendedPlan.yearlyBase;

  const currentMonthlyPrice = isCalcYearly ? yearlyMonthlyPrice : monthlyTotal;
  const savingPerMonth = monthlyTotal - yearlyMonthlyPrice;
  const savingPerYear = savingPerMonth * 12;

  const getPercent = (val: number, min: number, max: number) => {
    return Math.min(100, Math.max(0, ((val - min) / (max - min)) * 100));
  };

  const handleNumericInput = (
    valStr: string,
    min: number,
    max: number,
    setter: (n: number) => void,
  ) => {
    const cleaned = valStr.replace(/\D/g, "");
    if (!cleaned) {
      setter(min);
      return;
    }
    const num = parseInt(cleaned, 10);
    setter(Math.min(max, Math.max(min, num)));
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6 items-start">
      {/* ЛЕВАЯ ЧАСТЬ (8 колонок из 12): форма параметров в точном стиле RetailCRM */}
      <div className="lg:col-span-7 xl:col-span-8 flex flex-col gap-4">
        {/* Белая карточка со слайдерами (card-stroke ui-crn-32 card-pad-24) */}
        <div className="rounded-[28px] sm:rounded-[32px] bg-white dark:bg-zinc-950 border border-[#F1F2F4] dark:border-white/[0.08] shadow-[inset_0px_0px_0px_1px_rgba(241,242,244,1)] dark:shadow-none p-6 sm:p-8 flex flex-col gap-6 sm:gap-7">
          {/* 1. Практикующие врачи */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-1.5 text-[14px] font-medium text-[#758195] dark:text-zinc-400 sm:text-[15px]">
              <span>Практикующие врачи</span>
              <span
                ref={doctorTooltipRef}
                className="relative inline-flex"
                onMouseEnter={() => setIsDoctorTooltipOpen(true)}
                onMouseLeave={() => setIsDoctorTooltipOpen(false)}
              >
                <button
                  type="button"
                  aria-label="Кого учитывает тариф"
                  aria-describedby="doctor-pricing-tooltip"
                  aria-expanded={isDoctorTooltipOpen}
                  onClick={() => setIsDoctorTooltipOpen(true)}
                  onFocus={() => setIsDoctorTooltipOpen(true)}
                  onBlur={() => setIsDoctorTooltipOpen(false)}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") {
                      event.stopPropagation();
                      setIsDoctorTooltipOpen(false);
                    }
                  }}
                  className="inline-flex size-6 items-center justify-center rounded-full text-[#8F9CAE] outline-none transition-colors hover:bg-[#F1F2F4] hover:text-[#172B4D] focus-visible:ring-2 focus-visible:ring-[#1D7AFC]"
                >
                  <Info className="size-4" />
                </button>
                <span
                  id="doctor-pricing-tooltip"
                  role="tooltip"
                  className={`pointer-events-none absolute bottom-full left-1/2 z-20 mb-2 w-[min(270px,calc(100vw-32px))] -translate-x-1/2 rounded-xl bg-[#172B4D] px-3.5 py-3 text-left text-xs font-normal leading-relaxed text-white shadow-xl transition-opacity ${isDoctorTooltipOpen ? "opacity-100" : "opacity-0"}`}
                >
                  Ассистенты, администраторы, регистраторы и бухгалтеры не увеличивают стоимость подписки.
                </span>
              </span>
            </div>

            <div className="flex items-center gap-4 sm:gap-6">
              {/* Поле ввода */}
              <div className="w-24 sm:w-28 shrink-0">
                <input
                  type="text"
                  inputMode="numeric"
                  value={doctors}
                  onChange={(e) => handleNumericInput(e.target.value, 1, 30, setDoctors)}
                  className="w-full h-12 text-center font-medium text-[16px] text-[#172B4D] dark:text-white bg-white dark:bg-zinc-900 border border-[#E5E7EB] dark:border-white/[0.12] rounded-[16px] px-3 outline-none focus:border-[#1D7AFC] shadow-sm"
                />
              </div>

              {/* Контейнер слайдера */}
              <div className="flex-1 flex flex-col justify-center gap-1 min-w-0 pr-1 sm:pr-2">
                <div className="crm-calc-range-embed">
                  <span
                    className="crm-calc-range-fill"
                    style={{ width: `calc(44px + (100% - 44px) * ${getPercent(doctors, 1, 30) / 100})` }}
                  />
                  <input
                    type="range"
                    min="1"
                    max="30"
                    value={doctors}
                    onChange={(e) => setDoctors(parseInt(e.target.value, 10))}
                  />
                </div>

                <div className="text-xs text-[#8F9CAE] dark:text-zinc-500 font-medium px-1">
                  <span>1</span>
                </div>
              </div>
            </div>
          </div>

          {/* 2. Филиалы клиники */}
          <div className="flex flex-col gap-1.5">
            <span className="text-[14px] sm:text-[15px] font-medium text-[#758195] dark:text-zinc-400">
              Филиалы клиники
            </span>

            <div className="flex items-center gap-4 sm:gap-6">
              <div className="w-24 sm:w-28 shrink-0">
                <input
                  type="text"
                  inputMode="numeric"
                  value={branches}
                  onChange={(e) => handleNumericInput(e.target.value, 1, 10, setBranches)}
                  className="w-full h-12 text-center font-medium text-[16px] text-[#172B4D] dark:text-white bg-white dark:bg-zinc-900 border border-[#E5E7EB] dark:border-white/[0.12] rounded-[16px] px-3 outline-none focus:border-[#1D7AFC] shadow-sm"
                />
              </div>

              <div className="flex-1 flex flex-col justify-center gap-1 min-w-0 pr-1 sm:pr-2">
                <div className="crm-calc-range-embed">
                  <span
                    className="crm-calc-range-fill"
                    style={{ width: `calc(44px + (100% - 44px) * ${getPercent(branches, 1, 10) / 100})` }}
                  />
                  <input
                    type="range"
                    min="1"
                    max="10"
                    value={branches}
                    onChange={(e) => setBranches(parseInt(e.target.value, 10))}
                  />
                </div>

                <div className="text-xs text-[#8F9CAE] dark:text-zinc-500 font-medium px-1">
                  <span>1</span>
                </div>
              </div>
            </div>
          </div>

          {/* 3. Запросы Heew AI */}
          <div className="flex flex-col gap-1.5">
            <span className="text-[14px] sm:text-[15px] font-medium text-[#758195] dark:text-zinc-400">
              Запросы Heew AI
            </span>

            <div className="flex items-center gap-4 sm:gap-6">
              <div className="w-24 sm:w-28 shrink-0">
                <input
                  type="text"
                  inputMode="numeric"
                  value={aiRequests.toLocaleString("ru-RU")}
                  onChange={(e) => handleNumericInput(e.target.value, 0, 2000, setAiRequests)}
                  className="w-full h-12 text-center font-medium text-[16px] text-[#172B4D] dark:text-white bg-white dark:bg-zinc-900 border border-[#E5E7EB] dark:border-white/[0.12] rounded-[16px] px-3 outline-none focus:border-[#1D7AFC] shadow-sm"
                />
              </div>

              <div className="flex-1 flex flex-col justify-center gap-1 min-w-0 pr-1 sm:pr-2">
                <div className="crm-calc-range-embed">
                  <span
                    className="crm-calc-range-fill"
                    style={{ width: `calc(44px + (100% - 44px) * ${getPercent(aiRequests, 0, 2000) / 100})` }}
                  />
                  <input
                    type="range"
                    min="0"
                    max="2000"
                    step="50"
                    value={aiRequests}
                    onChange={(e) => setAiRequests(parseInt(e.target.value, 10))}
                  />
                </div>

                <div className="text-xs text-[#8F9CAE] dark:text-zinc-500 font-medium px-1">
                  <span>0</span>
                </div>
              </div>
            </div>
          </div>
        </div>

      </div>

      {/* ПРАВАЯ ЧАСТЬ (карточка расчета: card-solid card-pad-12 ui-crn-32) */}
      <div className="lg:col-span-5 xl:col-span-4 flex flex-col gap-3 lg:sticky lg:top-8">
        <div className="rounded-[28px] sm:rounded-[32px] bg-[#F7F8F9] dark:bg-zinc-900 border border-[#F1F2F4] dark:border-white/[0.08] p-3 flex flex-col gap-3">
          {/* Переключатель 12 месяцев / Месяц (.billing-tabs ui-crn-24 card-pad-8) */}
          <div className="p-1 rounded-[24px] bg-[#EAECEF] dark:bg-zinc-800/80 flex gap-1">
            <button
              type="button"
              onClick={() => setIsCalcYearly(true)}
              className={`flex-1 py-2.5 px-3 rounded-[16px] text-[14px] font-medium transition-all text-center flex items-center justify-center gap-1.5 cursor-pointer ${
                isCalcYearly
                  ? "bg-white dark:bg-zinc-950 text-[#172B4D] dark:text-white shadow-xs font-semibold"
                  : "text-[#626F86] dark:text-zinc-400 hover:text-zinc-900"
              }`}
            >
              <span>12 месяцев</span>
              <span className="text-emerald-600 dark:text-emerald-400 font-semibold text-xs">
                со скидкой 25%
              </span>
            </button>

            <button
              type="button"
              onClick={() => setIsCalcYearly(false)}
              className={`py-2.5 px-4 rounded-[16px] text-[14px] font-medium transition-all text-center cursor-pointer ${
                !isCalcYearly
                  ? "bg-white dark:bg-zinc-950 text-[#172B4D] dark:text-white shadow-xs font-semibold"
                  : "text-[#626F86] dark:text-zinc-400 hover:text-zinc-900"
              }`}
            >
              Месяц
            </button>
          </div>

          {/* Блок цены (.price-row) */}
          <div className="px-5 pt-3 pb-1 flex items-baseline gap-2">
            <div className="text-3xl sm:text-4xl font-bold text-[#172B4D] dark:text-white tracking-tight tabular-nums">
              {currentMonthlyPrice.toLocaleString("ru-RU")} ₽
            </div>
            <div className="text-[15px] font-medium text-[#758195] dark:text-zinc-400">
              в месяц
            </div>
          </div>

          {/* Белая сводная карточка (.summary-block card-white ui-crn-20 card-pad-24) */}
          <div className="rounded-[20px] bg-white dark:bg-zinc-950 border border-[#F1F2F4] dark:border-white/[0.08] p-5 flex flex-col gap-3">
            <div className="flex justify-between items-center text-[14px]">
              <span className="text-[#758195] dark:text-zinc-400 font-normal">
                Рекомендуемый тариф
              </span>
              <span className="font-semibold text-[#172B4D] dark:text-white">
                {recommendedPlan.name}
              </span>
            </div>

            <div className="flex justify-between items-center text-[14px]">
              <span className="text-[#758195] dark:text-zinc-400 font-normal">
                Практикующие врачи
              </span>
              <span className="font-semibold text-[#172B4D] dark:text-white">
                {doctors} {doctors === 1 ? "врач" : doctors < 5 ? "врача" : "врачей"}
              </span>
            </div>

            <div className="flex justify-between items-center text-[14px]">
              <span className="text-[#758195] dark:text-zinc-400 font-normal">
                Филиалы клиники
              </span>
              <span className="font-semibold text-[#172B4D] dark:text-white">
                {branches}
              </span>
            </div>

            <div className="flex justify-between items-center text-[14px]">
              <span className="text-[#758195] dark:text-zinc-400 font-normal">
                Запросы Heew AI
              </span>
              <span className="font-semibold text-[#172B4D] dark:text-white">
                {aiRequests.toLocaleString("ru-RU")} / мес.
              </span>
            </div>
          </div>

          {/* Блок экономии (.saving-wrapper card-white ui-crn-20 card-pad-24) */}
          {isCalcYearly && (
            <div className="rounded-[20px] bg-white dark:bg-zinc-950 border border-[#F1F2F4] dark:border-white/[0.08] p-5 flex flex-col gap-2">
              <div className="flex justify-between items-center text-[14px]">
                <span className="text-[#758195] dark:text-zinc-400 font-normal">
                  Экономия в месяц
                </span>
                <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                  {savingPerMonth.toLocaleString("ru-RU")} ₽
                </span>
              </div>
              <div className="flex justify-between items-center text-[14px]">
                <span className="text-[#758195] dark:text-zinc-400 font-normal">
                  Экономия в год
                </span>
                <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                  {savingPerYear.toLocaleString("ru-RU")} ₽
                </span>
              </div>
            </div>
          )}

          {/* Кнопка действия (.btn-acc ui-size-lg ui-crn-20) */}
          <Button
            asChild
            className="w-full h-12 sm:h-13 rounded-[20px] bg-[#1D7AFC] hover:bg-[#1569dc] text-white font-medium text-[16px] shadow-sm transition-all cursor-pointer flex items-center justify-center gap-2 mt-1"
          >
            <a href="/pricing">
              <span>Узнать подробнее</span>
              <ArrowRight className="size-4" />
            </a>
          </Button>
        </div>
      </div>
    </div>
  );
};
