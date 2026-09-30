import React from "react";
import {
  User,
  Scale,
  Thermometer,
  ShieldCheck,
  FileText,
  Stethoscope,
  Heart,
  Check,
} from "lucide-react";

export interface FloatingMedicalCardProps {
  className?: string;
}

/**
 * FloatingMedicalCard — демонстрационная парящая карточка электронной медкарты
 * для лендинга возможностей Heew CRM.
 * Сверстана строго на основе реальных полей интерфейса электронной медкарты
 * в динамичной многослойной композиции из 4 парящих карточек с мягкими тенями.
 */
export const FloatingMedicalCard: React.FC<FloatingMedicalCardProps> = ({
  className = "",
}) => {
  return (
    <div className={`relative w-full select-none ${className}`}>
      {/* Сцена парящих карточек с эффектом многослойной глубины */}
      <div className="relative min-h-[580px] sm:min-h-[640px]">
        {/* ======================================================== */}
        {/* КАРТОЧКА 1 (Слева сверху, z-10): Пациент и визит         */}
        {/* ======================================================== */}
        <div className="relative sm:absolute top-0 left-0 w-full sm:w-[52%] z-10 bg-white rounded-2xl border border-black/[0.08] p-4 sm:p-5 shadow-[0_16px_40px_-12px_rgba(23,43,77,0.12)] transition-transform duration-300 hover:-translate-y-1">
          {/* Пациент: Аватар, кличка, статус */}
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
                  <h3 className="text-base font-bold text-[#172B4D]">Мурка</h3>
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#E6F8F2] text-[#0D9488]">
                    Завершена
                  </span>
                </div>
                <p className="text-[11px] text-[#44546F] mt-0.5">
                  Кошка · Шотландская вислоухая
                </p>
              </div>
            </div>
          </div>

          {/* Строки карточки пациента */}
          <div className="mt-3.5 space-y-2.5">
            <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50/80 border border-slate-100 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <div className="size-7 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                  <User className="size-3.5" strokeWidth={2} />
                </div>
                <div className="min-w-0">
                  <span className="font-semibold text-[#172B4D] block leading-tight truncate">
                    2 г. 7 мес. · Самка
                  </span>
                  <span className="text-[10px] text-[#626F86] font-mono truncate block">
                    Чип 643098100123457
                  </span>
                </div>
              </div>
              <span className="text-[10px] font-semibold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded shrink-0">
                Здорова
              </span>
            </div>

            <div className="flex items-center justify-between p-2.5 rounded-xl hover:bg-slate-50/80 border border-transparent transition-colors text-xs">
              <div>
                <span className="text-[10px] uppercase tracking-wider text-[#626F86] font-semibold block">
                  Владелец
                </span>
                <span className="font-semibold text-[#172B4D]">Мария Орлова</span>
              </div>
              <button
                type="button"
                className="text-xs text-[#2563EB] hover:underline font-semibold"
              >
                Открыть
              </button>
            </div>

            <div className="flex items-center justify-between p-2.5 rounded-xl hover:bg-slate-50/80 border border-transparent transition-colors text-xs">
              <div>
                <span className="text-[10px] uppercase tracking-wider text-[#626F86] font-semibold block">
                  Приём
                </span>
                <span className="font-semibold text-[#172B4D]">
                  Д-р Алексей Кузнецов
                </span>
              </div>
              <span className="text-[11px] text-[#626F86]">Консультация</span>
            </div>
          </div>
        </div>

        {/* ======================================================== */}
        {/* КАРТОЧКА 2 (Справа сверху, z-10): 2x2 мини-плашки        */}
        {/* ======================================================== */}
        <div className="relative sm:absolute top-0 right-0 w-full sm:w-[43%] z-10 mt-3 sm:mt-0 grid grid-cols-2 gap-2.5">
          {/* Плашка 1: Вес */}
          <div className="bg-white rounded-2xl border border-black/[0.08] p-3 sm:p-3.5 shadow-[0_12px_28px_-10px_rgba(23,43,77,0.10)] flex flex-col justify-between h-[82px] hover:border-slate-300 transition-all">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#626F86]">
                Вес
              </span>
              <Scale className="size-4 text-blue-600" strokeWidth={2} />
            </div>
            <span className="text-xl font-extrabold text-[#172B4D] leading-tight">
              3,4 кг
            </span>
          </div>

          {/* Плашка 2: Температура */}
          <div className="bg-white rounded-2xl border border-black/[0.08] p-3 sm:p-3.5 shadow-[0_12px_28px_-10px_rgba(23,43,77,0.10)] flex flex-col justify-between h-[82px] hover:border-slate-300 transition-all">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#626F86]">
                Температура
              </span>
              <Thermometer className="size-4 text-amber-500" strokeWidth={2} />
            </div>
            <span className="text-xl font-extrabold text-[#172B4D] leading-tight">
              38,3 °C
            </span>
          </div>

          {/* Плашка 3: ЭП Врача */}
          <div className="bg-white rounded-2xl border border-black/[0.08] p-3 sm:p-3.5 shadow-[0_12px_28px_-10px_rgba(23,43,77,0.10)] flex flex-col justify-between h-[82px] hover:border-slate-300 transition-all">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-blue-600">
                ЭП Врача
              </span>
              <ShieldCheck className="size-4 text-blue-600" strokeWidth={2} />
            </div>
            <span className="text-xs font-bold text-[#172B4D] leading-tight">
              Подписано
            </span>
          </div>

          {/* Плашка 4: Номер записи */}
          <div className="bg-white rounded-2xl border border-black/[0.08] p-3 sm:p-3.5 shadow-[0_12px_28px_-10px_rgba(23,43,77,0.10)] flex flex-col justify-between h-[82px] hover:border-slate-300 transition-all">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-600">
                Запись
              </span>
              <span className="size-2 rounded-full bg-emerald-500" />
            </div>
            <div>
              <span className="text-xs font-bold text-[#172B4D] leading-tight">
                № 377
              </span>
              <span className="text-[10px] text-[#626F86] block">22.09.2026</span>
            </div>
          </div>
        </div>

        {/* ======================================================== */}
        {/* КАРТОЧКА 3 (Справа по центру, z-20): Протокол приёма     */}
        {/* ======================================================== */}
        <div className="relative sm:absolute top-0 sm:top-[176px] right-0 w-full sm:w-[58%] z-20 mt-3 sm:mt-0 bg-white rounded-2xl border border-black/[0.08] p-4 sm:p-5 shadow-[0_22px_50px_-15px_rgba(23,43,77,0.16)] transition-transform duration-300 hover:-translate-y-1">
          {/* Вкладки */}
          <div className="flex items-center justify-end gap-3 sm:gap-4 border-b border-black/[0.07] pb-2 text-[11px] font-semibold">
            <span className="text-[#172B4D] border-b-2 border-[#172B4D] pb-2 -mb-2.5 whitespace-nowrap">
              Протокол приёма
            </span>
            <span className="text-[#626F86] hover:text-[#172B4D] cursor-pointer whitespace-nowrap">
              Дополнения и версии
            </span>
            <span className="text-[#626F86] hover:text-[#172B4D] cursor-pointer whitespace-nowrap">
              Вложения
            </span>
          </div>

          {/* Раздел: Диагнозы */}
          <div className="mt-3.5 p-3 rounded-xl bg-slate-50/70 border border-slate-100">
            <div className="flex items-center gap-2 mb-1.5">
              <div className="size-5 rounded-md bg-sky-100 text-sky-600 flex items-center justify-center shrink-0">
                <Stethoscope className="size-3" strokeWidth={2} />
              </div>
              <span className="text-xs font-bold text-[#172B4D]">Диагнозы</span>
            </div>
            <div className="bg-white rounded-lg p-2.5 border border-slate-200/80 shadow-xs">
              <span className="text-[10px] text-[#626F86] font-semibold uppercase block">
                Диагноз
              </span>
              <p className="text-xs font-semibold text-[#172B4D] mt-0.5">
                Клинически здорова. Проведена овариогистерэктомия (Z98.8)
              </p>
            </div>
          </div>

          {/* Раздел: Объективный осмотр */}
          <div className="mt-2.5 p-3 rounded-xl bg-slate-50/70 border border-slate-100">
            <div className="flex items-center gap-2 mb-1">
              <div className="size-5 rounded-md bg-blue-100 text-blue-600 flex items-center justify-center shrink-0">
                <FileText className="size-3" strokeWidth={2} />
              </div>
              <span className="text-xs font-bold text-[#172B4D]">
                Объективный осмотр
              </span>
            </div>
            <p className="text-xs leading-relaxed text-[#44546F]">
              Анестезиологический риск I. Доступ по белой линии. Яичники и матка
              удалены лигатурами ПГА 3/0. Шов внутрикожный рассасывающийся.
            </p>
          </div>
        </div>

        {/* ======================================================== */}
        {/* КАРТОЧКА 4 (Спереди по центру, z-30): Рекомендации       */}
        {/* ======================================================== */}
        <div className="relative sm:absolute bottom-0 left-0 sm:left-[8%] w-full sm:w-[76%] z-30 mt-3 sm:mt-0 bg-white rounded-2xl sm:rounded-3xl border border-black/[0.08] p-5 sm:p-6 shadow-[0_28px_65px_-16px_rgba(23,43,77,0.22)] transition-transform duration-300 hover:-translate-y-1">
          {/* Заголовок и бейдж */}
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <Heart className="size-4 text-rose-500" strokeWidth={2} />
              <span className="text-xs font-bold text-[#172B4D]">
                Рекомендации владельцу
              </span>
            </div>
            <span className="text-xs font-semibold text-[#0D9488] bg-[#E6F8F2] px-2.5 py-0.5 rounded-full">
              Назначено на дом
            </span>
          </div>

          {/* Текст рекомендаций */}
          <p className="mt-3 text-xs leading-relaxed text-[#44546F]">
            Ношение защитной попоны 10 дней. Обработка шва хлоргексидином 1 раз в
            день. Снятие швов не требуется.
          </p>

          {/* Жалобы и анамнез */}
          <div className="mt-3 pt-3 border-t border-slate-100">
            <div className="flex items-center gap-1.5 mb-1">
              <FileText className="size-3.5 text-[#2563EB]" strokeWidth={2} />
              <span className="text-xs font-bold text-[#172B4D]">
                Жалобы и анамнез
              </span>
            </div>
            <p className="text-xs leading-relaxed text-[#44546F]">
              Плановая хирургическая стерилизация по желанию владельца. Голодная
              диета соблюдена.
            </p>
          </div>

          {/* Нижняя строка статусов */}
          <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#626F86]">
            <div className="flex items-center gap-1.5">
              <span className="size-1.5 rounded-full bg-slate-400" />
              <span>
                Аллергии и хронические состояния:{" "}
                <strong className="text-[#172B4D] font-medium">
                  не зарегистрированы
                </strong>
              </span>
            </div>
            <div className="text-[#0D9488] font-medium flex items-center gap-1">
              <Check className="size-3 text-[#0D9488]" strokeWidth={2.5} />
              <span>ЭП врача подтверждена</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
export default FloatingMedicalCard;
