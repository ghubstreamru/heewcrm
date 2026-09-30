import React from "react";
import {
  FlaskConical,
  Layers,
  Database,
  Link2,
  ShieldCheck,
  Lock,
  Check,
  Boxes,
} from "lucide-react";

export interface FloatingPlatformCardProps {
  className?: string;
}

/**
 * FloatingPlatformCard — демонстрационная парящая интерфейсная карточка
 * No-code конструктора Heew CRM (Пользовательские объекты, поля, связи и права)
 * для лендинга возможностей.
 * Сверстана строго на основе реальных данных интерфейса:
 * сущности lab_referral и insurance_policy, 17 полей, 4 связи с ядром, жизненный цикл и Zero-Leakage ролевой доступ.
 */
export const FloatingPlatformCard: React.FC<FloatingPlatformCardProps> = ({
  className = "",
}) => {
  return (
    <div className={`relative w-full select-none ${className}`}>
      {/* Сцена парящих карточек с эффектом многослойной глубины */}
      <div className="relative min-h-[580px] sm:min-h-[640px]">
        {/* ======================================================== */}
        {/* КАРТОЧКА 1 (Слева сверху, z-10): Объект lab_referral     */}
        {/* ======================================================== */}
        <div className="relative sm:absolute top-0 left-0 w-full sm:w-[52%] z-10 bg-white rounded-2xl border border-black/[0.08] p-4 sm:p-5 shadow-[0_16px_40px_-12px_rgba(23,43,77,0.12)] transition-transform duration-300 hover:-translate-y-1">
          {/* Шапка объекта */}
          <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-3">
              <div className="size-11 sm:size-12 rounded-full bg-purple-50 border border-purple-100 flex items-center justify-center shrink-0 shadow-xs">
                <FlaskConical className="size-5 sm:size-6 text-[#7C3AED]" strokeWidth={2} />
              </div>
              <div>
                <h3 className="text-base font-bold text-[#172B4D]">
                  Направления в лабораторию
                </h3>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <span className="font-mono text-[10px] font-bold text-slate-700 bg-slate-100 px-1.5 py-0.2 rounded border border-slate-200">
                    lab_referral
                  </span>
                  <span className="inline-flex items-center px-1.5 py-0.2 rounded-full text-[10px] font-semibold bg-[#E6F8F2] text-[#0D9488]">
                    Активен
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Строки объекта со скриншота */}
          <div className="mt-3.5 space-y-2.5">
            <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50/80 border border-slate-100 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <div className="size-7 rounded-lg bg-purple-100 text-[#7C3AED] flex items-center justify-center shrink-0">
                  <Boxes className="size-3.5" strokeWidth={2} />
                </div>
                <div className="min-w-0">
                  <span className="font-semibold text-[#172B4D] block leading-tight truncate">
                    Полей: 5 · Связей: 2
                  </span>
                  <span className="text-[10px] text-[#626F86] truncate block">
                    Связи с ядром: Питомцы, Приёмы
                  </span>
                </div>
              </div>
              <span className="text-[10px] font-semibold text-purple-700 bg-purple-50 px-2 py-0.5 rounded border border-purple-200/60 shrink-0">
                Схема v2
              </span>
            </div>

            <div className="p-2.5 rounded-xl hover:bg-slate-50/80 border border-transparent transition-colors text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <div className="size-7 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                  <ShieldCheck className="size-3.5" strokeWidth={2} />
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] uppercase tracking-wider text-[#626F86] font-semibold block">
                    Жизненный цикл
                  </span>
                  <span className="font-semibold text-[#172B4D] truncate block">
                    Активен → В архив → Защита ядра
                  </span>
                </div>
              </div>
            </div>

            <div className="p-2.5 rounded-xl hover:bg-slate-50/80 border border-transparent transition-colors text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <div className="size-7 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                  <Lock className="size-3.5" strokeWidth={2} />
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] uppercase tracking-wider text-[#626F86] font-semibold block">
                    Управление сущностью
                  </span>
                  <span className="text-xs text-[#172B4D] font-medium truncate block">
                    Открыть реестр · Права · Условия
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* ======================================================== */}
        {/* КАРТОЧКА 2 (Справа сверху, z-10): 2x2 метрики платформы  */}
        {/* ======================================================== */}
        <div className="relative sm:absolute top-0 right-0 w-full sm:w-[43%] z-10 mt-3 sm:mt-0 grid grid-cols-2 gap-2.5">
          {/* Плитка 1: Объектов */}
          <div className="bg-white rounded-2xl border border-black/[0.08] p-3 sm:p-3.5 shadow-[0_12px_28px_-10px_rgba(23,43,77,0.10)] flex flex-col justify-between h-[82px] hover:border-slate-300 transition-all">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#626F86]">
                Объектов
              </span>
              <Layers className="size-4 text-purple-600" strokeWidth={2} />
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-xl font-extrabold text-[#172B4D] leading-tight">
                2
              </span>
              <span className="text-[10px] font-semibold text-purple-600">2 активных</span>
            </div>
          </div>

          {/* Плитка 2: Полей */}
          <div className="bg-white rounded-2xl border border-black/[0.08] p-3 sm:p-3.5 shadow-[0_12px_28px_-10px_rgba(23,43,77,0.10)] flex flex-col justify-between h-[82px] hover:border-slate-300 transition-all">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#626F86]">
                Полей
              </span>
              <Database className="size-4 text-emerald-500" strokeWidth={2} />
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-xl font-extrabold text-[#172B4D] leading-tight">
                17
              </span>
              <span className="text-[10px] font-semibold text-emerald-600">полей</span>
            </div>
          </div>

          {/* Плитка 3: Связей с ядром */}
          <div className="bg-white rounded-2xl border border-black/[0.08] p-3 sm:p-3.5 shadow-[0_12px_28px_-10px_rgba(23,43,77,0.10)] flex flex-col justify-between h-[82px] hover:border-slate-300 transition-all">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-blue-600">
                Связей с ядром
              </span>
              <Link2 className="size-4 text-blue-500" strokeWidth={2} />
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-xl font-extrabold text-[#172B4D] leading-tight">
                4
              </span>
              <span className="text-[10px] font-semibold text-blue-600">relations</span>
            </div>
          </div>

          {/* Плитка 4: Безопасность */}
          <div className="bg-white rounded-2xl border border-black/[0.08] p-3 sm:p-3.5 shadow-[0_12px_28px_-10px_rgba(23,43,77,0.10)] flex flex-col justify-between h-[82px] hover:border-slate-300 transition-all">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-600">
                Безопасность
              </span>
              <ShieldCheck className="size-4 text-emerald-500" strokeWidth={2} />
            </div>
            <div>
              <span className="text-xs font-bold text-[#172B4D] leading-tight">
                Защищено
              </span>
              <span className="text-[10px] text-[#626F86] block">Аудит связей</span>
            </div>
          </div>
        </div>

        {/* ======================================================== */}
        {/* КАРТОЧКА 3 (Справа по центру, z-20): Объект insurance_policy */}
        {/* ======================================================== */}
        <div className="relative sm:absolute top-0 sm:top-[176px] right-0 w-full sm:w-[58%] z-20 mt-3 sm:mt-0 bg-white rounded-2xl border border-black/[0.08] p-4 sm:p-5 shadow-[0_22px_50px_-15px_rgba(23,43,77,0.16)] transition-transform duration-300 hover:-translate-y-1">
          {/* Вкладки */}
          <div className="flex items-center justify-end gap-3 sm:gap-4 border-b border-black/[0.07] pb-2 text-[11px] font-semibold">
            <span className="text-[#172B4D] border-b-2 border-[#172B4D] pb-2 -mb-2.5 whitespace-nowrap">
              insurance_policy
            </span>
            <span className="text-[#626F86] hover:text-[#172B4D] cursor-pointer whitespace-nowrap">
              Полей: 12
            </span>
            <span className="text-[#626F86] hover:text-[#172B4D] cursor-pointer whitespace-nowrap">
              Связей: 2
            </span>
          </div>

          {/* Карточка объекта Страховые полисы */}
          <div className="mt-3.5 p-3 rounded-xl bg-slate-50/70 border border-slate-100">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="size-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                  <ShieldCheck className="size-4" strokeWidth={2} />
                </div>
                <div className="min-w-0">
                  <span className="font-bold text-xs text-[#172B4D] block truncate">
                    Страховые полисы
                  </span>
                  <p className="text-[10px] text-[#626F86] mt-0.5 truncate">
                    Учёт договоров добровольного страхования и полисов ДМС
                  </p>
                </div>
              </div>
              <span className="text-[10px] font-semibold text-[#0D9488] bg-[#E6F8F2] px-2 py-0.5 rounded-full shrink-0">
                Активен
              </span>
            </div>
          </div>

          {/* Связи с клиническим контуром */}
          <div className="mt-2.5 p-3 rounded-xl bg-slate-50/70 border border-slate-100 space-y-2 text-xs">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#626F86]">
              <span>Связи с клиническим контуром</span>
              <span className="text-blue-600 font-semibold">2 relation</span>
            </div>

            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#172B4D] font-medium truncate">
                Пациенты (питомцы)
              </span>
              <span className="font-mono text-[10px] text-slate-500 bg-white px-1.5 py-0.5 rounded border border-slate-200 shrink-0">
                Many-to-One
              </span>
            </div>

            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#172B4D] font-medium truncate">
                Страховые компании и счета
              </span>
              <span className="font-mono text-[10px] text-slate-500 bg-white px-1.5 py-0.5 rounded border border-slate-200 shrink-0">
                One-to-Many
              </span>
            </div>
          </div>
        </div>

        {/* ======================================================== */}
        {/* КАРТОЧКА 4 (Спереди по центру, z-30): Права объекта и полей */}
        {/* ======================================================== */}
        <div className="relative sm:absolute bottom-0 left-0 sm:left-[8%] w-full sm:w-[76%] z-30 mt-3 sm:mt-0 bg-white rounded-2xl sm:rounded-3xl border border-black/[0.08] p-5 sm:p-6 shadow-[0_28px_65px_-16px_rgba(23,43,77,0.22)] transition-transform duration-300 hover:-translate-y-1">
          {/* Заголовок прав со скриншота 2 */}
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <Lock className="size-4 text-[#7C3AED]" strokeWidth={2} />
              <span className="text-xs font-bold text-[#172B4D]">
                Права объекта и полей (Zero-Leakage)
              </span>
            </div>
            <span className="text-xs font-semibold text-purple-700 bg-purple-50 border border-purple-200/80 px-2.5 py-0.5 rounded-full">
              Ролевой доступ
            </span>
          </div>

          {/* Блок роли Врач клиники с тумблерами */}
          <div className="mt-3.5 p-3.5 rounded-2xl bg-purple-50/40 border border-purple-100/80">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold text-[#172B4D]">
                Роль: Врач клиники
              </span>
              <span className="text-[10px] text-[#7C3AED] font-semibold bg-white px-2 py-0.5 rounded-full border border-purple-200">
                Контроль колонок
              </span>
            </div>

            {/* Чекбоксы/тумблеры со скриншота 2 */}
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <div className="flex items-center gap-1.5">
                <span className="size-3.5 rounded-full bg-blue-600 flex items-center justify-center">
                  <Check className="size-2 text-white" strokeWidth={3.5} />
                </span>
                <span className="text-[#172B4D] font-medium text-[11px]">Просмотр</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="size-3.5 rounded-full bg-blue-600 flex items-center justify-center">
                  <Check className="size-2 text-white" strokeWidth={3.5} />
                </span>
                <span className="text-[#172B4D] font-medium text-[11px]">Создание</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="size-3.5 rounded-full bg-blue-600 flex items-center justify-center">
                  <Check className="size-2 text-white" strokeWidth={3.5} />
                </span>
                <span className="text-[#172B4D] font-medium text-[11px]">Изменение</span>
              </div>
              <div className="flex items-center gap-1.5 opacity-40">
                <span className="size-3.5 rounded-full bg-slate-300" />
                <span className="text-slate-600 text-[11px]">Деактивация</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="size-3.5 rounded-full bg-blue-600 flex items-center justify-center">
                  <Check className="size-2 text-white" strokeWidth={3.5} />
                </span>
                <span className="text-[#172B4D] font-medium text-[11px]">
                  Восстановление
                </span>
              </div>
            </div>
          </div>

          {/* Нижняя строка: цитата безопасности со скриншота 2 */}
          <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#626F86]">
            <div className="flex items-center gap-1.5">
              <span className="size-1.5 rounded-full bg-emerald-500" />
              <span>
                Поля без доступа{" "}
                <strong className="text-[#172B4D] font-medium">
                  не возвращаются сервером даже в скрытом JSON
                </strong>
              </span>
            </div>
            <div className="text-purple-700 font-medium flex items-center gap-1">
              <Check className="size-3 text-purple-600" strokeWidth={2.5} />
              <span>Владелец сохраняет полный доступ</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default FloatingPlatformCard;
