import React from "react";
import {
  Warehouse,
  Boxes,
  Package,
  ShieldCheck,
  Clock,
  Check,
  AlertTriangle,
  ArrowDownToLine,
  Syringe,
  Pill,
} from "lucide-react";

export interface FloatingInventoryCardProps {
  className?: string;
}

/**
 * FloatingInventoryCard — демонстрационная парящая интерфейсная карточка
 * складского и аптечного контура Heew CRM для лендинга возможностей.
 * Сверстана строго на основе реальных полей и данных интерфейса модуля «Склад и аптека»
 * в динамичной многослойной композиции из 4 парящих карточек с мягкими тенями.
 */
export const FloatingInventoryCard: React.FC<FloatingInventoryCardProps> = ({
  className = "",
}) => {
  return (
    <div className={`relative w-full select-none ${className}`}>
      {/* Сцена парящих карточек с эффектом многослойной глубины */}
      <div className="relative min-h-[580px] sm:min-h-[640px]">
        {/* ======================================================== */}
        {/* КАРТОЧКА 1 (Слева сверху, z-10): Обзор склада и ledger   */}
        {/* ======================================================== */}
        <div className="relative sm:absolute top-0 left-0 w-full sm:w-[52%] z-10 bg-white rounded-2xl border border-black/[0.08] p-4 sm:p-5 shadow-[0_16px_40px_-12px_rgba(23,43,77,0.12)] transition-transform duration-300 hover:-translate-y-1">
          {/* Шапка склада: Иконка, название, складской день */}
          <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-3">
              <div className="size-11 sm:size-12 rounded-full bg-amber-50 border border-amber-200/60 flex items-center justify-center shrink-0 shadow-xs">
                <Warehouse className="size-5 sm:size-6 text-amber-600" strokeWidth={2} />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-bold text-[#172B4D]">Склад и аптека</h3>
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200/80">
                    16 позиций
                  </span>
                </div>
                <p className="text-[11px] text-[#44546F] mt-0.5">
                  Складской день · 24.09.2026
                </p>
              </div>
            </div>
          </div>

          {/* Строки карточки склада со скриншота */}
          <div className="mt-3.5 space-y-2.5">
            <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50/80 border border-slate-100 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <div className="size-7 rounded-lg bg-amber-100/70 text-amber-800 flex items-center justify-center shrink-0">
                  <Boxes className="size-3.5" strokeWidth={2} />
                </div>
                <div className="min-w-0">
                  <span className="font-semibold text-[#172B4D] block leading-tight truncate">
                    Активных складов: 7
                  </span>
                  <span className="text-[10px] text-[#626F86] truncate block">
                    Центр, ОРИТ, Хирургия
                  </span>
                </div>
              </div>
              <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded shrink-0">
                В сети
              </span>
            </div>

            <div className="flex items-center justify-between p-2.5 rounded-xl hover:bg-slate-50/80 border border-transparent transition-colors text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <div className="size-7 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                  <ShieldCheck className="size-3.5" strokeWidth={2} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] uppercase tracking-wider text-[#626F86] font-semibold">
                      Неизменяемый ledger
                    </span>
                    <span className="text-[10px] text-slate-500 font-medium">· Аудит</span>
                  </div>
                  <span className="font-semibold text-[#172B4D] truncate block">
                    Планы не меняют остаток
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between p-2.5 rounded-xl hover:bg-slate-50/80 border border-transparent transition-colors text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <div className="size-7 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                  <Clock className="size-3.5" strokeWidth={2} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] uppercase tracking-wider text-[#626F86] font-semibold">
                      Партионный учёт
                    </span>
                    <span className="text-[10px] text-emerald-600 font-medium">· Активно</span>
                  </div>
                  <span className="font-semibold text-[#172B4D] truncate block">
                    Списание по FEFO и сериям
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* ======================================================== */}
        {/* КАРТОЧКА 2 (Справа сверху, z-10): 2x2 метрики склада     */}
        {/* ======================================================== */}
        <div className="relative sm:absolute top-0 right-0 w-full sm:w-[43%] z-10 mt-3 sm:mt-0 grid grid-cols-2 gap-2.5">
          {/* Плитка 1: Позиций всего */}
          <div className="bg-white rounded-2xl border border-black/[0.08] p-3 sm:p-3.5 shadow-[0_12px_28px_-10px_rgba(23,43,77,0.10)] flex flex-col justify-between h-[82px] hover:border-slate-300 transition-all">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#626F86]">
                Позиций всего
              </span>
              <Package className="size-4 text-slate-400" strokeWidth={2} />
            </div>
            <span className="text-xl font-extrabold text-[#172B4D] leading-tight">
              16
            </span>
          </div>

          {/* Плитка 2: Ниже минимума */}
          <div className="bg-white rounded-2xl border border-black/[0.08] p-3 sm:p-3.5 shadow-[0_12px_28px_-10px_rgba(23,43,77,0.10)] flex flex-col justify-between h-[82px] hover:border-slate-300 transition-all">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#626F86]">
                Ниже минимума
              </span>
              <Check className="size-4 text-emerald-500" strokeWidth={2.5} />
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-xl font-extrabold text-[#172B4D] leading-tight">
                0
              </span>
              <span className="text-[10px] font-semibold text-emerald-600">в норме</span>
            </div>
          </div>

          {/* Плитка 3: Истекает скоро */}
          <div className="bg-white rounded-2xl border border-black/[0.08] p-3 sm:p-3.5 shadow-[0_12px_28px_-10px_rgba(23,43,77,0.10)] flex flex-col justify-between h-[82px] hover:border-slate-300 transition-all">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-rose-600">
                Истекает скоро
              </span>
              <AlertTriangle className="size-4 text-rose-500" strokeWidth={2} />
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-xl font-extrabold text-rose-600 leading-tight">
                2
              </span>
              <span className="text-[10px] font-semibold text-rose-600 bg-rose-50 px-1 rounded">
                FEFO
              </span>
            </div>
          </div>

          {/* Плитка 4: Ожидаемые */}
          <div className="bg-white rounded-2xl border border-black/[0.08] p-3 sm:p-3.5 shadow-[0_12px_28px_-10px_rgba(23,43,77,0.10)] flex flex-col justify-between h-[82px] hover:border-slate-300 transition-all">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#626F86]">
                Ожидаемые
              </span>
              <ArrowDownToLine className="size-4 text-slate-400" strokeWidth={2} />
            </div>
            <span className="text-xl font-extrabold text-[#172B4D] leading-tight">
              0
            </span>
          </div>
        </div>

        {/* ======================================================== */}
        {/* КАРТОЧКА 3 (Справа по центру, z-20): Остатки номенклатуры */}
        {/* ======================================================== */}
        <div className="relative sm:absolute top-0 sm:top-[176px] right-0 w-full sm:w-[58%] z-20 mt-3 sm:mt-0 bg-white rounded-2xl border border-black/[0.08] p-4 sm:p-5 shadow-[0_22px_50px_-15px_rgba(23,43,77,0.16)] transition-transform duration-300 hover:-translate-y-1">
          {/* Вкладки */}
          <div className="flex items-center justify-end gap-3 sm:gap-4 border-b border-black/[0.07] pb-2 text-[11px] font-semibold">
            <span className="text-[#172B4D] border-b-2 border-[#172B4D] pb-2 -mb-2.5 whitespace-nowrap">
              Остатки (16)
            </span>
            <span className="text-[#626F86] hover:text-[#172B4D] cursor-pointer whitespace-nowrap">
              Движения (18)
            </span>
            <span className="text-[#626F86] hover:text-[#172B4D] cursor-pointer whitespace-nowrap">
              Справочники
            </span>
          </div>

          {/* Таблица остатков (реальные строки со скриншота) */}
          <div className="mt-3 divide-y divide-slate-100 text-xs">
            {/* Строка 1: Вакцина Nobivac DHPPI */}
            <div className="py-2.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="size-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                  <Syringe className="size-4" strokeWidth={2} />
                </div>
                <div className="min-w-0">
                  <span className="font-bold text-[#172B4D] block truncate">
                    Вакцина Nobivac DHPPI
                  </span>
                  <span className="text-[10px] text-[#626F86] block truncate">
                    Биопрепараты · партия L402A01
                  </span>
                </div>
              </div>
              <div className="text-right shrink-0">
                <span className="font-extrabold text-[#172B4D] block">92 доз</span>
                <span className="text-[10px] font-semibold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded">
                  до 30.09.2026
                </span>
              </div>
            </div>

            {/* Строка 2: Катетер венозный 24G */}
            <div className="py-2.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="size-8 rounded-lg bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
                  <Boxes className="size-4" strokeWidth={2} />
                </div>
                <div className="min-w-0">
                  <span className="font-bold text-[#172B4D] block truncate">
                    Катетер венозный 24G
                  </span>
                  <span className="text-[10px] text-[#626F86] block truncate">
                    Расходные материалы · партия CATH-24-01
                  </span>
                </div>
              </div>
              <div className="text-right shrink-0">
                <span className="font-extrabold text-[#172B4D] block">160 шт</span>
                <span className="text-[10px] text-[#626F86] block">
                  до 13.11.2028
                </span>
              </div>
            </div>

            {/* Строка 3: Золетил 100 */}
            <div className="py-2.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="size-8 rounded-lg bg-violet-50 text-violet-600 flex items-center justify-center shrink-0">
                  <Pill className="size-4" strokeWidth={2} />
                </div>
                <div className="min-w-0">
                  <span className="font-bold text-[#172B4D] block truncate">
                    Золетил 100 (флакон)
                  </span>
                  <span className="text-[10px] text-[#626F86] block truncate">
                    Наркоз и анестезия · партия Z-9018
                  </span>
                </div>
              </div>
              <div className="text-right shrink-0">
                <span className="font-extrabold text-[#172B4D] block">10 шт</span>
                <span className="text-[10px] text-[#626F86] block">
                  до 05.09.2027
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* ======================================================== */}
        {/* КАРТОЧКА 4 (Спереди по центру, z-30): Сроки партий FEFO   */}
        {/* ======================================================== */}
        <div className="relative sm:absolute bottom-0 left-0 sm:left-[8%] w-full sm:w-[76%] z-30 mt-3 sm:mt-0 bg-white rounded-2xl sm:rounded-3xl border border-black/[0.08] p-5 sm:p-6 shadow-[0_28px_65px_-16px_rgba(23,43,77,0.22)] transition-transform duration-300 hover:-translate-y-1">
          {/* Заголовок и бейдж FEFO */}
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <AlertTriangle className="size-4 text-amber-500" strokeWidth={2} />
              <span className="text-xs font-bold text-[#172B4D]">
                Сроки партий по FEFO
              </span>
            </div>
            <span className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200/80 px-2.5 py-0.5 rounded-full">
              2 партии на списание
            </span>
          </div>

          {/* Реальные партии со скриншота Сроки партий */}
          <div className="mt-3.5 space-y-3">
            {/* Партия 1: Nobivac DHPPI (6 дн.) */}
            <div className="p-3 rounded-xl bg-amber-50/50 border border-amber-100/80 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-[#172B4D] truncate">
                    Вакцина Nobivac DHPPI (собаки)
                  </span>
                  <span className="text-[10px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full shrink-0">
                    6 дн.
                  </span>
                </div>
                <p className="text-[11px] text-[#626F86] mt-0.5 truncate">
                  партия L402A01 · до 30.09.2026 · Основной аптечный склад (Центр)
                </p>
              </div>
              <div className="text-right shrink-0">
                <span className="text-base font-extrabold text-[#172B4D] block">
                  12 доз
                </span>
                <span className="text-[10px] text-amber-700 block font-medium">
                  Первая к списанию
                </span>
              </div>
            </div>

            {/* Партия 2: Пропофол 1% (21 дн.) */}
            <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-100 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-[#172B4D] truncate">
                    Пропофол 1% эмульсия 20 мл
                  </span>
                  <span className="text-[10px] font-bold text-slate-700 bg-slate-200/80 px-2 py-0.5 rounded-full shrink-0">
                    21 дн.
                  </span>
                </div>
                <p className="text-[11px] text-[#626F86] mt-0.5 truncate">
                  партия P1102 · до 15.10.2026 · Хирургический блок (Центр)
                </p>
              </div>
              <div className="text-right shrink-0">
                <span className="text-base font-extrabold text-[#172B4D] block">
                  60 мл
                </span>
                <span className="text-[10px] text-slate-500 block font-medium">
                  Следующая партия
                </span>
              </div>
            </div>
          </div>

          {/* Нижняя строка: неизменяемый ledger и FEFO алгоритм */}
          <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#626F86]">
            <div className="flex items-center gap-1.5">
              <span className="size-1.5 rounded-full bg-emerald-500" />
              <span>
                Журнал движений:{" "}
                <strong className="text-[#172B4D] font-medium">
                  18 неизменяемых проводок
                </strong>
              </span>
            </div>
            <div className="text-amber-800 font-medium flex items-center gap-1">
              <Check className="size-3 text-amber-600" strokeWidth={2.5} />
              <span>Автоподбор по алгоритму FEFO</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default FloatingInventoryCard;
