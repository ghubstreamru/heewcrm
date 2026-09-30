import React from "react";
import {
  CreditCard,
  Check,
  AlertTriangle,
  TrendingUp,
  Calendar,
  Activity,
  Building2,
  Users,
  Bot,
  ArrowUpRight,
} from "lucide-react";

export interface FloatingOwnerCardProps {
  className?: string;
}

/**
 * FloatingOwnerCard — парящие интерфейсные карточки для роли «Владелец и управляющий»
 * на главной странице CRM (раздел «Единый центр для управления вашей клиникой»).
 *
 * Сверстано строго по эталонной многослойной композиции (4 парящие карточки с органичным
 * каскадным наложением друг на друга без пустот между блоками).
 *
 * Источник данных: 100% реальный интерфейс скриншота 07-owner-overview-dashboard.png
 * и эталонный реестр DEMO_OWNER_METRICS.
 * Строгий Zero-Emoji стандарт (только векторные Lucide-иконки).
 */
export const FloatingOwnerCard: React.FC<FloatingOwnerCardProps> = ({
  className = "",
}) => {
  return (
    <div className={`relative w-full max-w-[840px] mx-auto select-none ${className}`}>
      {/* Сцена парящих карточек с плотным органичным наложением слоев */}
      <div className="relative w-full min-h-[530px] sm:min-h-[540px]">
        {/* ======================================================== */}
        {/* КАРТОЧКА 1 (Слева сверху, z-10): Сводка сети и операции   */}
        {/* ======================================================== */}
        <div className="relative sm:absolute top-0 left-0 w-full sm:w-[58%] z-10 bg-white rounded-2xl sm:rounded-3xl border border-black/[0.08] p-4.5 sm:p-5 shadow-[0_4px_20px_rgba(23,43,77,0.06)] transition-transform duration-300 hover:-translate-y-0.5">
          {/* Шапка: Сеть клиник */}
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2.5">
              <div className="size-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold text-sm shrink-0">
                <Building2 className="size-4.5" strokeWidth={2} />
              </div>
              <div>
                <div className="font-bold text-sm text-[#172B4D] leading-tight">
                  Сеть «Айболит»
                </div>
                <div className="text-[11px] text-[#626F86] mt-0.5">
                  3 филиала · Москва (UTC+3)
                </div>
              </div>
            </div>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#E8F1FF] text-[#1D5FBF] border border-blue-200/60 shrink-0">
              Владелец сети
            </span>
          </div>

          {/* 3 строки операций со скриншота дашборда */}
          <div className="mt-3 space-y-2">
            {/* Строка 1: Выставлено */}
            <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50/70 border border-slate-100 text-xs">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="size-7.5 rounded-lg bg-blue-100 text-blue-600 flex items-center justify-center shrink-0">
                  <CreditCard className="size-3.5" strokeWidth={2} />
                </div>
                <div className="min-w-0">
                  <span className="font-bold text-[#172B4D] block truncate">
                    Счёт № 1042 · Айболит Центр
                  </span>
                  <span className="text-[10px] text-[#626F86] block truncate">
                    10 приёмов за период
                  </span>
                </div>
              </div>
              <div className="text-right shrink-0">
                <span className="font-extrabold text-[#172B4D] block text-xs">
                  14 200 ₽
                </span>
                <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.2 rounded">
                  Выставлено
                </span>
              </div>
            </div>

            {/* Строка 2: Оплачено */}
            <div className="flex items-center justify-between p-2.5 rounded-xl hover:bg-slate-50/70 border border-transparent transition-colors text-xs">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="size-7.5 rounded-lg bg-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
                  <Check className="size-3.5" strokeWidth={2.5} />
                </div>
                <div className="min-w-0">
                  <span className="font-bold text-[#172B4D] block truncate">
                    Оплата в кассу · 54-ФЗ
                  </span>
                  <span className="text-[10px] text-[#626F86] block truncate">
                    Кассовая смена № 35 закрыта
                  </span>
                </div>
              </div>
              <div className="text-right shrink-0">
                <span className="font-extrabold text-emerald-700 block text-xs">
                  9 400 ₽
                </span>
                <span className="text-[10px] text-[#626F86]">
                  Без расхождений
                </span>
              </div>
            </div>

            {/* Строка 3: Долг (сумма слева, чтобы всегда читалась при наложении) */}
            <div className="flex items-center justify-between p-2.5 rounded-xl hover:bg-amber-50/40 border border-transparent transition-colors text-xs">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="size-7.5 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                  <AlertTriangle className="size-3.5" strokeWidth={2} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-baseline gap-1.5">
                    <span className="font-bold text-[#172B4D] truncate">
                      Долг клиентов:
                    </span>
                    <span className="font-extrabold text-[#D97706]">
                      4 800 ₽
                    </span>
                  </div>
                  <span className="text-[10px] text-[#626F86] block truncate">
                    Счета на подтверждении
                  </span>
                </div>
              </div>
              <span className="text-[10px] font-semibold text-amber-800 bg-amber-100/70 px-1.5 py-0.2 rounded shrink-0">
                К доплате
              </span>
            </div>
          </div>
        </div>

        {/* ======================================================== */}
        {/* КАРТОЧКА 2 (Справа сверху, z-10): 2x2 метрики сети       */}
        {/* 1:1 по композиции референса (4 плитки)                  */}
        {/* ======================================================== */}
        <div className="relative sm:absolute top-1 right-0 w-full sm:w-[38%] z-10 mt-3 sm:mt-0 grid grid-cols-2 gap-2">
          {/* Плитка 1: Приёмов */}
          <div className="bg-white rounded-xl sm:rounded-2xl border border-black/[0.08] p-2.5 sm:p-3 shadow-[0_2px_12px_rgba(23,43,77,0.04)] flex flex-col justify-between h-[74px] sm:h-[78px] transition-transform duration-300 hover:-translate-y-0.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#626F86]">
                Приёмов
              </span>
              <Calendar className="size-3.5 text-blue-500" strokeWidth={2} />
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-lg sm:text-xl font-extrabold text-[#172B4D] leading-tight">
                12
              </span>
              <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-1 py-0.2 rounded">
                +12
              </span>
            </div>
          </div>

          {/* Плитка 2: Средний чек */}
          <div className="bg-white rounded-xl sm:rounded-2xl border border-black/[0.08] p-2.5 sm:p-3 shadow-[0_2px_12px_rgba(23,43,77,0.04)] flex flex-col justify-between h-[74px] sm:h-[78px] transition-transform duration-300 hover:-translate-y-0.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#626F86]">
                Средний чек
              </span>
              <TrendingUp className="size-3.5 text-emerald-500" strokeWidth={2} />
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-lg sm:text-xl font-extrabold text-[#172B4D] leading-tight">
                2 840 ₽
              </span>
              <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-1 py-0.2 rounded">
                +2 840 ₽
              </span>
            </div>
          </div>

          {/* Плитка 3: Неявок */}
          <div className="bg-white rounded-xl sm:rounded-2xl border border-black/[0.08] p-2.5 sm:p-3 shadow-[0_2px_12px_rgba(23,43,77,0.04)] flex flex-col justify-between h-[74px] sm:h-[78px] transition-transform duration-300 hover:-translate-y-0.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#626F86]">
                Неявок
              </span>
              <Activity className="size-3.5 text-rose-500" strokeWidth={2} />
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-lg sm:text-xl font-extrabold text-[#172B4D] leading-tight">
                0
              </span>
              <span className="text-[10px] font-medium text-slate-500">
                100% явка
              </span>
            </div>
          </div>

          {/* Плитка 4: Команда */}
          <div className="bg-white rounded-xl sm:rounded-2xl border border-black/[0.08] p-2.5 sm:p-3 shadow-[0_2px_12px_rgba(23,43,77,0.04)] flex flex-col justify-between h-[74px] sm:h-[78px] transition-transform duration-300 hover:-translate-y-0.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#626F86]">
                На смене
              </span>
              <Users className="size-3.5 text-purple-500" strokeWidth={2} />
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-lg sm:text-xl font-extrabold text-[#172B4D] leading-tight">
                4
              </span>
              <span className="text-[10px] font-semibold text-purple-700 bg-purple-50 px-1 py-0.2 rounded">
                врача
              </span>
            </div>
          </div>
        </div>

        {/* ======================================================== */}
        {/* КАРТОЧКА 3 (Справа по центру, z-20): Таблица филиалов     */}
        {/* Перекрывает правую часть карточки 1                      */}
        {/* ======================================================== */}
        <div className="relative sm:absolute top-[176px] right-0 w-full sm:w-[60%] z-20 mt-3 sm:mt-0 bg-white rounded-2xl sm:rounded-3xl border border-black/[0.08] p-4 sm:p-4.5 shadow-[0_4px_22px_rgba(23,43,77,0.06)] transition-transform duration-300 hover:-translate-y-0.5">
          {/* Шапка: Филиалы */}
          <div className="flex items-center justify-between pb-2 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <div className="size-6.5 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                <Building2 className="size-3.5" strokeWidth={2} />
              </div>
              <span className="text-xs font-bold text-[#172B4D]">
                Филиалы сети
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-semibold text-slate-700 bg-slate-100 px-2 py-0.2 rounded-full">
                3 клиники
              </span>
              <span className="text-[10px] font-semibold text-amber-700 bg-amber-50 border border-amber-200/60 px-2 py-0.2 rounded-full">
                FEFO контроль
              </span>
            </div>
          </div>

          {/* Таблица филиалов со скриншота CRM */}
          <div className="mt-2 divide-y divide-slate-100 text-xs">
            {/* Строка 1: Айболит Центр */}
            <div className="py-2 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <span className="font-bold text-[#172B4D] block truncate">
                  Айболит Центр
                </span>
                <span className="text-[10px] text-[#626F86] block truncate">
                  ул. Ленина, д. 10 · 3 врача · 10 приёмов
                </span>
              </div>
              <div className="text-right shrink-0">
                <span className="font-extrabold text-blue-600 block">
                  14 200 ₽
                </span>
                <span className="text-[10px] text-emerald-600 font-medium">
                  Оплачено: 9 400 ₽
                </span>
              </div>
            </div>

            {/* Строка 2: Айболит Север */}
            <div className="py-2 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <span className="font-bold text-[#172B4D] block truncate">
                  Айболит Север
                </span>
                <span className="text-[10px] text-[#626F86] block truncate">
                  пр-т Мира, д. 84 · 1 врач · 2 приёма
                </span>
              </div>
              <div className="text-right shrink-0">
                <span className="font-bold text-slate-700 block">
                  0 ₽
                </span>
                <span className="text-[10px] text-slate-400">
                  Долг: 0 ₽
                </span>
              </div>
            </div>

            {/* Строка 3: Айболит Юг (резерв смены) */}
            <div className="py-1.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <span className="font-semibold text-slate-500 block truncate">
                  Айболит Юг
                </span>
                <span className="text-[10px] text-slate-400 block truncate">
                  ул. Ленина, д. 10 · 0 врачей
                </span>
              </div>
              <span className="text-[10px] text-slate-500 font-medium bg-slate-100 px-2 py-0.2 rounded shrink-0">
                Резерв смены
              </span>
            </div>
          </div>
        </div>

        {/* ======================================================== */}
        {/* КАРТОЧКА 4 (Спереди по центру, z-30): Heew AI Аналитика   */}
        {/* Перекрывает карточки 1 и 3                               */}
        {/* ======================================================== */}
        <div className="relative sm:absolute top-[308px] left-0 sm:left-[6%] w-full sm:w-[82%] z-30 mt-3 sm:mt-0 bg-white rounded-2xl sm:rounded-3xl border border-black/[0.08] p-4 sm:p-5 shadow-[0_4px_22px_rgba(23,43,77,0.07)] transition-transform duration-300 hover:-translate-y-0.5">
          {/* Верхняя строка: 3 ключевых показателя сети */}
          <div className="grid grid-cols-3 gap-2.5 pb-3 border-b border-slate-100">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#626F86] block">
                Выставлено
              </span>
              <div className="flex items-baseline gap-1 mt-0.5">
                <span className="text-base sm:text-lg font-extrabold text-[#172B4D]">
                  14 200 ₽
                </span>
                <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-1 py-0.2 rounded">
                  +100%
                </span>
              </div>
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#626F86] block">
                Оплачено
              </span>
              <div className="flex items-baseline gap-1 mt-0.5">
                <span className="text-base sm:text-lg font-extrabold text-emerald-700">
                  9 400 ₽
                </span>
                <span className="text-[10px] font-medium text-slate-500">
                  66%
                </span>
              </div>
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#626F86] block">
                Долг сети
              </span>
              <div className="flex items-baseline gap-1 mt-0.5">
                <span className="text-base sm:text-lg font-extrabold text-[#D97706]">
                  4 800 ₽
                </span>
                <span className="text-[10px] font-medium text-amber-700">
                  34%
                </span>
              </div>
            </div>
          </div>

          {/* AI-анализ сети */}
          <div className="mt-2.5 flex items-start gap-2.5 p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-xs">
            <div className="size-7 rounded-lg bg-[#1B59F8] text-white flex items-center justify-center shadow-xs shrink-0 mt-0.5">
              <Bot className="size-4" strokeWidth={2.2} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-bold text-[#172B4D] text-xs">
                  Heew AI · Аналитика сети
                </span>
                <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded-full bg-blue-50 text-blue-700 text-[10px] font-semibold border border-blue-200/60">
                  <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  Онлайн
                </span>
              </div>
              <p className="mt-0.5 leading-relaxed text-[#172B4D] text-[11px] sm:text-xs">
                Выручка филиала «Айболит Центр» составила <strong className="font-extrabold">14 200 ₽</strong> (+100%). Препарат <strong className="font-semibold text-amber-800">Nobivac DHPPI</strong> достиг критического остатка (4 дозы) — сформируйте заказ на 12 доз.
              </p>
            </div>
          </div>

          {/* Нижняя панель действий */}
          <div className="mt-2.5 pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium text-amber-800 bg-amber-50 px-2 py-0.5 rounded-lg border border-amber-200/60 text-[11px]">
              <AlertTriangle className="size-3 text-amber-600" strokeWidth={2} />
              1 остаток и 1 задача требуют внимания
            </span>
            <div className="flex items-center gap-1 text-blue-600 font-semibold text-xs cursor-pointer hover:text-blue-700">
              <span>Сформировать заказ поставщику</span>
              <ArrowUpRight className="size-3.5" strokeWidth={2} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
