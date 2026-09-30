import React from "react";
import {
  Calendar,
  CheckCircle2,
  CreditCard,
  ShieldCheck,
  FileText,
  User,
  Heart,
  Check,
  ArrowRight,
} from "lucide-react";

export interface FloatingOwnerPortalCardProps {
  className?: string;
}

/**
 * FloatingOwnerPortalCard — демонстрационная парящая интерфейсная карточка
 * личного кабинета владельца питомца Heew Care для лендинга возможностей.
 * Сверстана строго на основе реальных данных из интерфейса клиентского портала:
 * онлайн-запись в клинику, паспорт питомца, счета, слоты и домашний мониторинг самочувствия.
 */
export const FloatingOwnerPortalCard: React.FC<FloatingOwnerPortalCardProps> = ({
  className = "",
}) => {
  return (
    <div className={`relative w-full select-none ${className}`}>
      {/* Сцена парящих карточек с эффектом многослойной глубины */}
      <div className="relative min-h-[580px] sm:min-h-[640px]">
        {/* ======================================================== */}
        {/* КАРТОЧКА 1 (Слева сверху, z-10): Питомец Барсик          */}
        {/* ======================================================== */}
        <div className="relative sm:absolute top-0 left-0 w-full sm:w-[52%] z-10 bg-white rounded-2xl border border-black/[0.08] p-4 sm:p-5 shadow-[0_16px_40px_-12px_rgba(23,43,77,0.12)] transition-transform duration-300 hover:-translate-y-1">
          {/* Шапка питомца: Аватар, кличка, бейдж записи */}
          <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-3">
              <div className="size-11 sm:size-12 rounded-full bg-[#FCE8ED] flex items-center justify-center shrink-0 shadow-xs">
                <svg
                  className="size-6 text-[#E11D48]"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  aria-hidden="true"
                >
                  <path d="M12 5c.67 0 1.35.09 2 .26 1.78-2 5.03-2.84 6.42-2.26 1.4.58-.42 7-.42 7 .57 1.07 1 2.24 1 3.44C21 17.9 16.97 21 12 21s-9-3.1-9-7.56c0-1.25.5-2.4 1-3.44 0 0-1.89-6.42-.5-7 1.39-.58 4.72.26 6.5 2.26.65-.17 1.33-.26 2-.26z" />
                </svg>
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-bold text-[#172B4D]">Барсик</h3>
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                    Запись активна
                  </span>
                </div>
                <p className="text-[11px] text-[#44546F] mt-0.5">
                  Кошка · Британская короткошерстная
                </p>
              </div>
            </div>
          </div>

          {/* Строки карточки питомца */}
          <div className="mt-3.5 space-y-2.5">
            <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50/80 border border-slate-100 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <div className="size-7 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                  <User className="size-3.5" strokeWidth={2} />
                </div>
                <div className="min-w-0">
                  <span className="font-semibold text-[#172B4D] block leading-tight truncate">
                    3 г. · 4.6 кг · Кот
                  </span>
                  <span className="text-[10px] text-[#626F86] truncate block">
                    Чип 643098100123457
                  </span>
                </div>
              </div>
              <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded shrink-0">
                Паспорт в норме
              </span>
            </div>

            <div className="p-2.5 rounded-xl hover:bg-slate-50/80 border border-transparent transition-colors text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <div className="size-7 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                  <Calendar className="size-3.5" strokeWidth={2} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] uppercase tracking-wider text-[#626F86] font-semibold">
                      Ближайший приём
                    </span>
                    <span className="text-[10px] text-amber-700 font-medium">
                      · Айболит Центр
                    </span>
                  </div>
                  <span className="font-semibold text-[#172B4D] truncate block">
                    24 сент., 03:55 (Четверг)
                  </span>
                </div>
              </div>
            </div>

            <div className="p-2.5 rounded-xl hover:bg-slate-50/80 border border-transparent transition-colors text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <div className="size-7 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                  <FileText className="size-3.5" strokeWidth={2} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] uppercase tracking-wider text-[#626F86] font-semibold">
                      Жалоба при записи
                    </span>
                    <span className="text-[10px] text-rose-600 font-medium">
                      · Врач уведомлен
                    </span>
                  </div>
                  <span className="font-semibold text-[#172B4D] truncate block">
                    Периодическая рвота после корма
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* ======================================================== */}
        {/* КАРТОЧКА 2 (Справа сверху, z-10): 2x2 метрики владельца  */}
        {/* ======================================================== */}
        <div className="relative sm:absolute top-0 right-0 w-full sm:w-[43%] z-10 mt-3 sm:mt-0 grid grid-cols-2 gap-2.5">
          {/* Плитка 1: Визиты */}
          <div className="bg-white rounded-2xl border border-black/[0.08] p-3 sm:p-3.5 shadow-[0_12px_28px_-10px_rgba(23,43,77,0.10)] flex flex-col justify-between h-[82px] hover:border-slate-300 transition-all">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#626F86]">
                Визиты
              </span>
              <CheckCircle2 className="size-4 text-emerald-500" strokeWidth={2} />
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-xl font-extrabold text-[#172B4D] leading-tight">
                1
              </span>
              <span className="text-[10px] font-semibold text-emerald-600">
                в истории
              </span>
            </div>
          </div>

          {/* Плитка 2: К оплате */}
          <div className="bg-white rounded-2xl border border-black/[0.08] p-3 sm:p-3.5 shadow-[0_12px_28px_-10px_rgba(23,43,77,0.10)] flex flex-col justify-between h-[82px] hover:border-slate-300 transition-all">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-600">
                К оплате
              </span>
              <CreditCard className="size-4 text-emerald-500" strokeWidth={2} />
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-xl font-extrabold text-[#172B4D] leading-tight">
                0 ₽
              </span>
              <span className="text-[10px] font-semibold text-emerald-600">
                оплачено
              </span>
            </div>
          </div>

          {/* Плитка 3: Вакцинация */}
          <div className="bg-white rounded-2xl border border-black/[0.08] p-3 sm:p-3.5 shadow-[0_12px_28px_-10px_rgba(23,43,77,0.10)] flex flex-col justify-between h-[82px] hover:border-slate-300 transition-all">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#626F86]">
                Вакцинация
              </span>
              <ShieldCheck className="size-4 text-blue-600" strokeWidth={2} />
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-xs font-bold text-[#172B4D] leading-tight">
                В норме
              </span>
              <span className="text-[10px] text-[#626F86]">по графику</span>
            </div>
          </div>

          {/* Плитка 4: Медкарта */}
          <div className="bg-white rounded-2xl border border-black/[0.08] p-3 sm:p-3.5 shadow-[0_12px_28px_-10px_rgba(23,43,77,0.10)] flex flex-col justify-between h-[82px] hover:border-slate-300 transition-all">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-blue-600">
                Медкарта
              </span>
              <span className="size-2 rounded-full bg-blue-500" />
            </div>
            <div>
              <span className="text-xs font-bold text-[#172B4D] leading-tight">
                2 питомца
              </span>
              <span className="text-[10px] text-[#626F86] block">
                Барсик · Мурка
              </span>
            </div>
          </div>
        </div>

        {/* ======================================================== */}
        {/* КАРТОЧКА 3 (Справа по центру, z-20): Онлайн-запись       */}
        {/* ======================================================== */}
        <div className="relative sm:absolute top-0 sm:top-[176px] right-0 w-full sm:w-[58%] z-20 mt-3 sm:mt-0 bg-white rounded-2xl border border-black/[0.08] p-4 sm:p-5 shadow-[0_22px_50px_-15px_rgba(23,43,77,0.16)] transition-transform duration-300 hover:-translate-y-1">
          {/* Шапка онлайн-записи */}
          <div className="flex items-center justify-between border-b border-black/[0.07] pb-2 text-[11px] font-semibold">
            <div className="flex items-center gap-2">
              <span className="size-2 rounded-full bg-emerald-500" />
              <span className="text-[#172B4D]">
                Айболит Центр · ул. Ленина, д. 10
              </span>
            </div>
            <span className="text-[#626F86]">24 Сентября · Окон: 20</span>
          </div>

          {/* Услуги со скриншота */}
          <div className="mt-3 space-y-2">
            {/* Выбранная услуга */}
            <div className="p-2.5 rounded-xl bg-slate-900 text-white flex items-center justify-between gap-3 text-xs shadow-xs">
              <div className="min-w-0">
                <span className="font-bold text-white block truncate">
                  Комплексная вакцинация
                </span>
                <span className="text-[10px] text-slate-300">
                  30 мин · Вакцина и клинический осмотр
                </span>
              </div>
              <span className="font-extrabold text-sm text-white shrink-0 bg-white/10 px-2 py-0.5 rounded-lg">
                2 200 ₽
              </span>
            </div>

            {/* Вторая услуга */}
            <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-between gap-3 text-xs">
              <div className="min-w-0">
                <span className="font-semibold text-[#172B4D] block truncate">
                  Прием дерматолога и соскоб
                </span>
                <span className="text-[10px] text-[#626F86]">
                  30 мин · Первичный прием врача
                </span>
              </div>
              <span className="font-bold text-xs text-[#172B4D] shrink-0">
                1 800 ₽
              </span>
            </div>
          </div>

          {/* Сетка слотов времени */}
          <div className="mt-3 pt-2.5 border-t border-slate-100">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#626F86] mb-2">
              <span>Свободное время</span>
              <span className="text-emerald-600 font-semibold">Шаг 30 мин</span>
            </div>
            <div className="grid grid-cols-5 gap-1.5 text-center text-xs">
              <span className="py-1.5 rounded-lg bg-slate-100 text-[#172B4D] font-medium">
                09:00
              </span>
              <span className="py-1.5 rounded-lg bg-slate-900 text-white font-bold shadow-xs">
                09:30
              </span>
              <span className="py-1.5 rounded-lg bg-slate-100 text-[#172B4D] font-medium">
                10:00
              </span>
              <span className="py-1.5 rounded-lg bg-slate-100 text-[#172B4D] font-medium">
                10:30
              </span>
              <span className="py-1.5 rounded-lg bg-slate-100 text-[#172B4D] font-medium">
                11:00
              </span>
            </div>
          </div>
        </div>

        {/* ======================================================== */}
        {/* КАРТОЧКА 4 (Спереди по центру, z-30): Домашний мониторинг */}
        {/* ======================================================== */}
        <div className="relative sm:absolute bottom-0 left-0 sm:left-[8%] w-full sm:w-[76%] z-30 mt-3 sm:mt-0 bg-white rounded-2xl sm:rounded-3xl border border-black/[0.08] p-5 sm:p-6 shadow-[0_28px_65px_-16px_rgba(23,43,77,0.22)] transition-transform duration-300 hover:-translate-y-1">
          {/* Заголовок мониторинга */}
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <Heart className="size-4 text-rose-500" strokeWidth={2} />
              <span className="text-xs font-bold text-[#172B4D]">
                Домашний мониторинг здоровья
              </span>
            </div>
            <span className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200/80 px-2.5 py-0.5 rounded-full">
              Как поживает Барсик?
            </span>
          </div>

          {/* Тело мониторинга со скриншота */}
          <div className="mt-3.5 p-3.5 rounded-2xl bg-amber-50/60 border border-amber-200/60 flex items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-amber-800">
                  Самочувствие сегодня
                </span>
                <span className="text-[10px] font-semibold text-slate-600 bg-white/80 px-2 py-0.5 rounded-full border border-black/[0.04]">
                  Вес: 4.6 кг
                </span>
              </div>
              <p className="text-xs text-[#172B4D] font-medium leading-relaxed">
                Отмечайте динамику в пару кликов — врач вовремя заметит скрытые
                изменения.
              </p>
            </div>
            <div className="shrink-0">
              <button
                type="button"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white text-xs font-bold text-[#172B4D] shadow-xs border border-slate-200 hover:bg-slate-50 transition-colors"
              >
                <span>+ Отметить день</span>
                <ArrowRight className="size-3 text-slate-500" strokeWidth={2.5} />
              </button>
            </div>
          </div>

          {/* Нижняя строка: комплаенс и синхронизация с врачом */}
          <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#626F86]">
            <div className="flex items-center gap-1.5">
              <span className="size-1.5 rounded-full bg-emerald-500" />
              <span>
                Курс назначений:{" "}
                <strong className="text-[#172B4D] font-medium">
                  100% комплаенс курса
                </strong>
              </span>
            </div>
            <div className="text-emerald-700 font-medium flex items-center gap-1">
              <Check className="size-3 text-emerald-600" strokeWidth={2.5} />
              <span>Контроль приёма · Данные доступны врачу</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default FloatingOwnerPortalCard;
