import React from "react";
import {
  FlaskConical,
  Package,
  FileText,
  Link,
  CheckCircle2,
  Barcode,
  FileCheck,
  Check,
} from "lucide-react";

export interface FloatingLaboratoryCardProps {
  className?: string;
}

/**
 * FloatingLaboratoryCard — демонстрационная парящая интерфейсная карточка
 * лабораторного контура Heew CRM для лендинга возможностей.
 * Сверстана строго на основе реальных данных из интерфейса лабораторных исследований:
 * заявка Барсика SMP-BARSIK-01, биохимический профиль на 12 показателей, хронология версий и клиническое заключение.
 */
export const FloatingLaboratoryCard: React.FC<FloatingLaboratoryCardProps> = ({
  className = "",
}) => {
  return (
    <div className={`relative w-full select-none ${className}`}>
      {/* Сцена парящих карточек с эффектом многослойной глубины */}
      <div className="relative min-h-[580px] sm:min-h-[640px]">
        {/* ======================================================== */}
        {/* КАРТОЧКА 1 (Слева сверху, z-10): Заявка и образец        */}
        {/* ======================================================== */}
        <div className="relative sm:absolute top-0 left-0 w-full sm:w-[52%] z-10 bg-white rounded-2xl border border-black/[0.08] p-4 sm:p-5 shadow-[0_16px_40px_-12px_rgba(23,43,77,0.12)] transition-transform duration-300 hover:-translate-y-1">
          {/* Шапка заявки */}
          <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-3">
              <div className="size-11 sm:size-12 rounded-full bg-teal-50 border border-teal-100 flex items-center justify-center shrink-0 shadow-xs">
                <FlaskConical className="size-5 sm:size-6 text-[#0D9488]" strokeWidth={2} />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-bold text-[#172B4D]">Барсик</h3>
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#E6F8F2] text-[#0D9488] border border-teal-200">
                    Готово к проверке
                  </span>
                </div>
                <p className="text-[11px] text-[#44546F] mt-0.5">
                  Мария Орлова · Внутренняя лаборатория
                </p>
              </div>
            </div>
          </div>

          {/* Строки заявки со скриншота */}
          <div className="mt-3.5 space-y-2.5">
            <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50/80 border border-slate-100 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <div className="size-7 rounded-lg bg-teal-100 text-[#0D9488] flex items-center justify-center shrink-0">
                  <Package className="size-3.5" strokeWidth={2} />
                </div>
                <div className="min-w-0">
                  <span className="font-mono font-bold text-[#172B4D] block leading-tight truncate">
                    SMP-BARSIK-01
                  </span>
                  <span className="text-[10px] text-[#626F86] truncate block">
                    Сыворотка крови · с активатором
                  </span>
                </div>
              </div>
              <span className="text-[10px] font-semibold text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200/60 shrink-0">
                Получено
              </span>
            </div>

            <div className="p-2.5 rounded-xl hover:bg-slate-50/80 border border-transparent transition-colors text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <div className="size-7 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                  <FileText className="size-3.5" strokeWidth={2} />
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] uppercase tracking-wider text-[#626F86] font-semibold block">
                    Клинический вопрос
                  </span>
                  <span className="font-semibold text-[#172B4D] truncate block">
                    Контроль профиля при гастрите
                  </span>
                </div>
              </div>
            </div>

            <div className="p-2.5 rounded-xl hover:bg-slate-50/80 border border-transparent transition-colors text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <div className="size-7 rounded-lg bg-slate-100 text-[#172B4D] flex items-center justify-center shrink-0">
                  <Link className="size-3.5" strokeWidth={2} />
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] uppercase tracking-wider text-[#626F86] font-semibold block">
                    Связанные документы
                  </span>
                  <span className="text-xs text-[#172B4D] font-medium truncate block">
                    К приёму · Медкарта · Счёт №197
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* ======================================================== */}
        {/* КАРТОЧКА 2 (Справа сверху, z-10): 2x2 метрики анализа    */}
        {/* ======================================================== */}
        <div className="relative sm:absolute top-0 right-0 w-full sm:w-[43%] z-10 mt-3 sm:mt-0 grid grid-cols-2 gap-2.5">
          {/* Плитка 1: Исследование */}
          <div className="bg-white rounded-2xl border border-black/[0.08] p-3 sm:p-3.5 shadow-[0_12px_28px_-10px_rgba(23,43,77,0.10)] flex flex-col justify-between h-[82px] hover:border-slate-300 transition-all">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#626F86]">
                Показателей
              </span>
              <FlaskConical className="size-4 text-[#0D9488]" strokeWidth={2} />
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-xl font-extrabold text-[#172B4D] leading-tight">
                12
              </span>
              <span className="text-[10px] font-semibold text-[#0D9488]">биохимия</span>
            </div>
          </div>

          {/* Плитка 2: Статус */}
          <div className="bg-white rounded-2xl border border-black/[0.08] p-3 sm:p-3.5 shadow-[0_12px_28px_-10px_rgba(23,43,77,0.10)] flex flex-col justify-between h-[82px] hover:border-slate-300 transition-all">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-600">
                Статус
              </span>
              <CheckCircle2 className="size-4 text-emerald-500" strokeWidth={2} />
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-xs font-bold text-[#172B4D] leading-tight">
                Готово
              </span>
              <span className="text-[10px] font-semibold text-emerald-600">к проверке</span>
            </div>
          </div>

          {/* Плитка 3: Образец */}
          <div className="bg-white rounded-2xl border border-black/[0.08] p-3 sm:p-3.5 shadow-[0_12px_28px_-10px_rgba(23,43,77,0.10)] flex flex-col justify-between h-[82px] hover:border-slate-300 transition-all">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#626F86]">
                Образец
              </span>
              <Barcode className="size-4 text-amber-500" strokeWidth={2} />
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-xs font-mono font-bold text-[#172B4D] leading-tight">
                SMP-01
              </span>
              <span className="text-[10px] text-[#626F86]">штрихкод</span>
            </div>
          </div>

          {/* Плитка 4: Версия */}
          <div className="bg-white rounded-2xl border border-black/[0.08] p-3 sm:p-3.5 shadow-[0_12px_28px_-10px_rgba(23,43,77,0.10)] flex flex-col justify-between h-[82px] hover:border-slate-300 transition-all">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-blue-600">
                Версия
              </span>
              <FileCheck className="size-4 text-blue-600" strokeWidth={2} />
            </div>
            <div>
              <span className="text-xs font-bold text-[#172B4D] leading-tight">
                Версия 1
              </span>
              <span className="text-[10px] text-emerald-600 font-semibold block">
                Подтверждён
              </span>
            </div>
          </div>
        </div>

        {/* ======================================================== */}
        {/* КАРТОЧКА 3 (Справа по центру, z-20): Исследования и аудит*/}
        {/* ======================================================== */}
        <div className="relative sm:absolute top-0 sm:top-[176px] right-0 w-full sm:w-[58%] z-20 mt-3 sm:mt-0 bg-white rounded-2xl border border-black/[0.08] p-4 sm:p-5 shadow-[0_22px_50px_-15px_rgba(23,43,77,0.16)] transition-transform duration-300 hover:-translate-y-1">
          {/* Вкладки */}
          <div className="flex items-center justify-end gap-3 sm:gap-4 border-b border-black/[0.07] pb-2 text-[11px] font-semibold">
            <span className="text-[#172B4D] border-b-2 border-[#172B4D] pb-2 -mb-2.5 whitespace-nowrap">
              Исследования (1)
            </span>
            <span className="text-[#626F86] hover:text-[#172B4D] cursor-pointer whitespace-nowrap">
              Хронология (3)
            </span>
            <span className="text-[#626F86] hover:text-[#172B4D] cursor-pointer whitespace-nowrap">
              Аудит версий
            </span>
          </div>

          {/* Карточка исследования со скриншота 2 */}
          <div className="mt-3.5 p-3 rounded-xl bg-slate-50/70 border border-slate-100">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <span className="font-bold text-xs text-[#172B4D] block truncate">
                  Биохимический профиль (12 показателей)
                </span>
                <span className="text-[10px] text-[#626F86] block mt-0.5 truncate">
                  Сыворотка крови · Пробирка с активатором свертывания
                </span>
              </div>
              <span className="text-[10px] font-semibold text-[#0D9488] bg-[#E6F8F2] px-2 py-0.5 rounded-full shrink-0">
                Готово к проверке
              </span>
            </div>
          </div>

          {/* Хронология со скриншота 2 */}
          <div className="mt-2.5 p-3 rounded-xl bg-slate-50/70 border border-slate-100 space-y-2 text-xs">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#626F86]">
              <span>Хронология анализа</span>
              <span className="text-[#0D9488] font-semibold">3 события</span>
            </div>

            <div className="flex items-start gap-2">
              <span className="size-2 rounded-full bg-emerald-500 mt-1 shrink-0" />
              <div className="min-w-0">
                <span className="font-semibold text-[#172B4D] block truncate">
                  Результат подтверждён (00:25)
                </span>
                <span className="text-[10px] text-[#626F86]">
                  Биохимический профиль · Версия 1
                </span>
              </div>
            </div>

            <div className="flex items-start gap-2">
              <span className="size-2 rounded-full bg-blue-500 mt-1 shrink-0" />
              <div className="min-w-0">
                <span className="font-semibold text-[#172B4D] block truncate">
                  Предварительный результат (01:25)
                </span>
                <span className="text-[10px] text-[#626F86]">
                  Анализатор крови · автоматический импорт
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* ======================================================== */}
        {/* КАРТОЧКА 4 (Спереди по центру, z-30): Результат анализа  */}
        {/* ======================================================== */}
        <div className="relative sm:absolute bottom-0 left-0 sm:left-[8%] w-full sm:w-[76%] z-30 mt-3 sm:mt-0 bg-white rounded-2xl sm:rounded-3xl border border-black/[0.08] p-5 sm:p-6 shadow-[0_28px_65px_-16px_rgba(23,43,77,0.22)] transition-transform duration-300 hover:-translate-y-1">
          {/* Заголовок исследования */}
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <FlaskConical className="size-4 text-[#0D9488]" strokeWidth={2} />
              <span className="text-xs font-bold text-[#172B4D]">
                Биохимический профиль (12 показателей)
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-2 py-0.5 rounded-full">
                Версия 1 · Подтверждён
              </span>
              <button
                type="button"
                className="text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 px-2.5 py-0.5 rounded-lg border border-slate-200 transition-colors"
              >
                Исправить
              </button>
            </div>
          </div>

          {/* Клиническое заключение со скриншота */}
          <div className="mt-3.5 p-3.5 rounded-2xl bg-teal-50/40 border border-teal-100/80">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#0D9488]">
                Клиническое заключение врача
              </span>
              <span className="text-[10px] text-slate-500 font-medium">
                Сыворотка крови · SMP-BARSIK-01
              </span>
            </div>
            <p className="text-xs text-[#172B4D] font-medium leading-relaxed">
              Умеренное повышение амилазы, печеночные и почечные маркеры в пределах
              физиологической нормы.
            </p>
          </div>

          {/* Нижняя строка: версионирование и PDF-выгрузка */}
          <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#626F86]">
            <div className="flex items-center gap-1.5">
              <span className="size-1.5 rounded-full bg-emerald-500" />
              <span>
                Защита правок:{" "}
                <strong className="text-[#172B4D] font-medium">
                  Предыдущие версии сохраняются как «Заменён»
                </strong>
              </span>
            </div>
            <div className="text-[#0D9488] font-medium flex items-center gap-1">
              <Check className="size-3 text-[#0D9488]" strokeWidth={2.5} />
              <span>PDF-бланк исследования сформирован</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default FloatingLaboratoryCard;
