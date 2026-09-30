import React from "react";
import {
  Banknote,
  Receipt,
  TrendingUp,
  CheckCircle2,
  AlertCircle,
  RotateCcw,
  CreditCard,
  Smartphone,
  Coins,
  ShieldCheck,
  User,
  Check,
} from "lucide-react";

export interface FloatingFinanceCardProps {
  className?: string;
}

/**
 * FloatingFinanceCard — демонстрационная парящая интерфейсная карточка
 * финансового и кассового контура Heew CRM (54-ФЗ) для лендинга возможностей.
 * Сверстана строго на основе реальных данных из интерфейса модуля «Финансы»:
 * кассовая смена №35, выручка 9 400 ₽, журнал оплат (Карта, СБП, Нал), фискализация и выставленный счёт.
 */
export const FloatingFinanceCard: React.FC<FloatingFinanceCardProps> = ({
  className = "",
}) => {
  return (
    <div className={`relative w-full select-none ${className}`}>
      {/* Сцена парящих карточек с эффектом многослойной глубины */}
      <div className="relative min-h-[580px] sm:min-h-[640px]">
        {/* ======================================================== */}
        {/* КАРТОЧКА 1 (Слева сверху, z-10): Кассовая смена №35      */}
        {/* ======================================================== */}
        <div className="relative sm:absolute top-0 left-0 w-full sm:w-[52%] z-10 bg-white rounded-2xl border border-black/[0.08] p-4 sm:p-5 shadow-[0_16px_40px_-12px_rgba(23,43,77,0.12)] transition-transform duration-300 hover:-translate-y-1">
          {/* Шапка смены: Иконка, смена, статус */}
          <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-3">
              <div className="size-11 sm:size-12 rounded-full bg-sky-50 border border-sky-100 flex items-center justify-center shrink-0 shadow-xs">
                <Banknote className="size-5 sm:size-6 text-sky-600" strokeWidth={2} />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-bold text-[#172B4D]">Смена №35 открыта</h3>
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    Открыта
                  </span>
                </div>
                <p className="text-[11px] text-[#44546F] mt-0.5">
                  Финансовый день · 24 сент. 2026 г.
                </p>
              </div>
            </div>
          </div>

          {/* Строки карточки смены */}
          <div className="mt-3.5 space-y-2.5">
            <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50/80 border border-slate-100 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <div className="size-7 rounded-lg bg-sky-100 text-sky-700 flex items-center justify-center shrink-0">
                  <User className="size-3.5" strokeWidth={2} />
                </div>
                <div className="min-w-0">
                  <span className="font-semibold text-[#172B4D] block leading-tight truncate">
                    Ольга Мельникова · Кассир
                  </span>
                  <span className="text-[10px] text-[#626F86] truncate block">
                    Айболит Центр
                  </span>
                </div>
              </div>
              <span className="text-[10px] font-semibold text-sky-700 bg-sky-50 px-2 py-0.5 rounded shrink-0">
                В сети
              </span>
            </div>

            <div className="p-2.5 rounded-xl hover:bg-slate-50/80 border border-transparent transition-colors text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <div className="size-7 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                  <Coins className="size-3.5" strokeWidth={2} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] uppercase tracking-wider text-[#626F86] font-semibold">
                      Ожидаемый остаток
                    </span>
                    <span className="text-[10px] text-emerald-600 font-medium">
                      · В кассе
                    </span>
                  </div>
                  <span className="font-bold text-[#172B4D] text-sm block">
                    6 500,00 ₽
                  </span>
                </div>
              </div>
            </div>

            <div className="p-2.5 rounded-xl hover:bg-slate-50/80 border border-transparent transition-colors text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <div className="size-7 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                  <ShieldCheck className="size-3.5" strokeWidth={2} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] uppercase tracking-wider text-[#626F86] font-semibold">
                      Фискализация 54-ФЗ
                    </span>
                    <span className="text-[10px] text-emerald-600 font-medium">
                      · Чек продажи
                    </span>
                  </div>
                  <span className="font-semibold text-[#172B4D] truncate block">
                    ФР-284038 · Сформирован
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* ======================================================== */}
        {/* КАРТОЧКА 2 (Справа сверху, z-10): 2x2 метрики дня        */}
        {/* ======================================================== */}
        <div className="relative sm:absolute top-0 right-0 w-full sm:w-[43%] z-10 mt-3 sm:mt-0 grid grid-cols-2 gap-2.5">
          {/* Плитка 1: Выручка */}
          <div className="bg-white rounded-2xl border border-black/[0.08] p-3 sm:p-3.5 shadow-[0_12px_28px_-10px_rgba(23,43,77,0.10)] flex flex-col justify-between h-[82px] hover:border-slate-300 transition-all">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#626F86]">
                Выручка
              </span>
              <TrendingUp className="size-4 text-emerald-500" strokeWidth={2} />
            </div>
            <span className="text-lg font-extrabold text-[#172B4D] leading-tight">
              9 400 ₽
            </span>
          </div>

          {/* Плитка 2: Оплаченных счетов */}
          <div className="bg-white rounded-2xl border border-black/[0.08] p-3 sm:p-3.5 shadow-[0_12px_28px_-10px_rgba(23,43,77,0.10)] flex flex-col justify-between h-[82px] hover:border-slate-300 transition-all">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#626F86]">
                Оплачено
              </span>
              <CheckCircle2 className="size-4 text-emerald-500" strokeWidth={2} />
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-xl font-extrabold text-[#172B4D] leading-tight">
                3
              </span>
              <span className="text-[10px] font-semibold text-emerald-600">счёта</span>
            </div>
          </div>

          {/* Плитка 3: Задолженность */}
          <div className="bg-white rounded-2xl border border-black/[0.08] p-3 sm:p-3.5 shadow-[0_12px_28px_-10px_rgba(23,43,77,0.10)] flex flex-col justify-between h-[82px] hover:border-slate-300 transition-all">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-rose-600">
                Задолженность
              </span>
              <AlertCircle className="size-4 text-rose-500" strokeWidth={2} />
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-lg font-extrabold text-rose-600 leading-tight">
                4 800 ₽
              </span>
              <span className="text-[10px] font-semibold text-rose-600">1 счёт</span>
            </div>
          </div>

          {/* Плитка 4: Возвраты */}
          <div className="bg-white rounded-2xl border border-black/[0.08] p-3 sm:p-3.5 shadow-[0_12px_28px_-10px_rgba(23,43,77,0.10)] flex flex-col justify-between h-[82px] hover:border-slate-300 transition-all">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#626F86]">
                Возвраты
              </span>
              <RotateCcw className="size-4 text-slate-400" strokeWidth={2} />
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-xl font-extrabold text-[#172B4D] leading-tight">
                0 ₽
              </span>
              <span className="text-[10px] font-semibold text-emerald-600">чисто</span>
            </div>
          </div>
        </div>

        {/* ======================================================== */}
        {/* КАРТОЧКА 3 (Справа по центру, z-20): Журнал оплат        */}
        {/* ======================================================== */}
        <div className="relative sm:absolute top-0 sm:top-[176px] right-0 w-full sm:w-[58%] z-20 mt-3 sm:mt-0 bg-white rounded-2xl border border-black/[0.08] p-4 sm:p-5 shadow-[0_22px_50px_-15px_rgba(23,43,77,0.16)] transition-transform duration-300 hover:-translate-y-1">
          {/* Вкладки */}
          <div className="flex items-center justify-end gap-3 sm:gap-4 border-b border-black/[0.07] pb-2 text-[11px] font-semibold">
            <span className="text-[#172B4D] border-b-2 border-[#172B4D] pb-2 -mb-2.5 whitespace-nowrap">
              Оплаты (3)
            </span>
            <span className="text-[#626F86] hover:text-[#172B4D] cursor-pointer whitespace-nowrap">
              Способы оплаты
            </span>
            <span className="text-[#626F86] hover:text-[#172B4D] cursor-pointer whitespace-nowrap">
              Чеки 54-ФЗ
            </span>
          </div>

          {/* Таблица оплат со скриншота */}
          <div className="mt-3 divide-y divide-slate-100 text-xs">
            {/* Строка 1: Карта */}
            <div className="py-2.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="size-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                  <CreditCard className="size-4" strokeWidth={2} />
                </div>
                <div className="min-w-0">
                  <span className="font-bold text-[#172B4D] block truncate">
                    Мария Орлова · Мурка
                  </span>
                  <span className="text-[10px] text-[#626F86] block truncate">
                    Счёт №195 · Айболит Центр
                  </span>
                </div>
              </div>
              <div className="text-right shrink-0">
                <span className="font-extrabold text-[#172B4D] block">
                  5 500,00 ₽
                </span>
                <span className="text-[10px] font-semibold text-sky-700 bg-sky-50 px-1.5 py-0.5 rounded">
                  Карта
                </span>
              </div>
            </div>

            {/* Строка 2: СБП */}
            <div className="py-2.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="size-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                  <Smartphone className="size-4" strokeWidth={2} />
                </div>
                <div className="min-w-0">
                  <span className="font-bold text-[#172B4D] block truncate">
                    Анна Кузнецова · Бадди
                  </span>
                  <span className="text-[10px] text-[#626F86] block truncate">
                    Счёт №194 · Айболит Центр
                  </span>
                </div>
              </div>
              <div className="text-right shrink-0">
                <span className="font-extrabold text-[#172B4D] block">
                  2 400,00 ₽
                </span>
                <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                  СБП
                </span>
              </div>
            </div>

            {/* Строка 3: Наличные */}
            <div className="py-2.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="size-8 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                  <Coins className="size-4" strokeWidth={2} />
                </div>
                <div className="min-w-0">
                  <span className="font-bold text-[#172B4D] block truncate">
                    Иван Петров · Рекс
                  </span>
                  <span className="text-[10px] text-[#626F86] block truncate">
                    Счёт №196 · Айболит Центр
                  </span>
                </div>
              </div>
              <div className="text-right shrink-0">
                <span className="font-extrabold text-[#172B4D] block">
                  1 500,00 ₽
                </span>
                <span className="text-[10px] text-[#626F86] block">
                  Наличные
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* ======================================================== */}
        {/* КАРТОЧКА 4 (Спереди по центру, z-30): Ожидают расчёта    */}
        {/* ======================================================== */}
        <div className="relative sm:absolute bottom-0 left-0 sm:left-[8%] w-full sm:w-[76%] z-30 mt-3 sm:mt-0 bg-white rounded-2xl sm:rounded-3xl border border-black/[0.08] p-5 sm:p-6 shadow-[0_28px_65px_-16px_rgba(23,43,77,0.22)] transition-transform duration-300 hover:-translate-y-1">
          {/* Заголовок и бейдж */}
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <Receipt className="size-4 text-sky-600" strokeWidth={2} />
              <span className="text-xs font-bold text-[#172B4D]">
                Ожидают расчёта
              </span>
            </div>
            <span className="text-xs font-semibold text-sky-800 bg-sky-50 border border-sky-200/80 px-2.5 py-0.5 rounded-full">
              Счёт №197 · Выставлен
            </span>
          </div>

          {/* Карточка счета со скриншота */}
          <div className="mt-3.5 p-3.5 rounded-2xl bg-slate-50/90 border border-slate-200/80 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-[#172B4D] truncate">
                  Мария Орлова · Барсик
                </span>
                <span className="text-[10px] font-bold text-amber-700 bg-amber-100 px-2 py-0.5 rounded-full shrink-0">
                  К оплате
                </span>
              </div>
              <p className="text-[11px] text-[#626F86] mt-0.5 truncate">
                Приём и консультация · Айболит Центр · 24.09.2026
              </p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <span className="text-lg font-extrabold text-[#172B4D]">
                3 300,00 ₽
              </span>
              <button
                type="button"
                className="px-4 py-2 rounded-xl bg-[#2563eb] text-white text-xs font-bold hover:bg-blue-700 transition-colors shadow-xs"
              >
                Оплатить
              </button>
            </div>
          </div>

          {/* Нижняя строка: 54-ФЗ и смена */}
          <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#626F86]">
            <div className="flex items-center gap-1.5">
              <span className="size-1.5 rounded-full bg-emerald-500" />
              <span>
                Фискальный накопитель:{" "}
                <strong className="text-[#172B4D] font-medium">
                  ФР-онлайн готов к печати
                </strong>
              </span>
            </div>
            <div className="text-sky-800 font-medium flex items-center gap-1">
              <Check className="size-3 text-sky-600" strokeWidth={2.5} />
              <span>Кассир: Ольга Мельникова · Смена №35</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default FloatingFinanceCard;
