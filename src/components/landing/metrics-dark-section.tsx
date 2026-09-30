import React from "react";
import { MonitorSmartphone, Users } from "lucide-react";
import { VeterinarySilverIcon } from "./veterinary-silver-icon";

export const MetricsDarkSection: React.FC = () => {
  return (
    <section id="about" data-section="metrics" className="scroll-mt-24 overflow-hidden bg-white py-10 text-[#172B4D] sm:py-12 md:py-16">
      <div className="public-container">
        <div className="mb-8 max-w-[720px] text-left sm:mb-10">
          <h2 className="text-3xl font-bold leading-[1.08] tracking-[-0.03em] text-[#172B4D] sm:text-4xl md:text-[44px] lg:text-[50px]">
            Меньше хаоса. Больше времени на пациентов.
          </h2>
          <p className="mt-4 text-lg font-normal leading-relaxed text-[#626F86] sm:mt-5 sm:text-[1.2rem]">
            Единая цифровая среда для клинической работы, операционных процессов и развития клиники.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:gap-2.5 md:grid-cols-12">
          <article className="group relative flex min-h-[360px] flex-col justify-between overflow-hidden rounded-[24px] bg-[#E6EFFD] p-6 sm:p-7 md:col-span-6 md:row-span-2 md:min-h-[424px] md:p-8">
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-[#EAF1FC] via-[#E2EDFC] to-[#D5E5FB]" />
            <div className="pointer-events-none absolute bottom-[5%] right-[5%] size-[340px] rounded-full bg-gradient-to-br from-[#8FA7D6]/30 via-[#A4BDEB]/40 to-transparent blur-[65px] sm:size-[400px]" />
            <div className="pointer-events-none absolute bottom-[12%] right-[15%] size-[220px] rounded-full bg-white/50 blur-[45px]" />
            <div className="pointer-events-none absolute -bottom-8 -right-6 max-w-[58%] select-none transition-transform duration-500 group-hover:scale-[1.03] sm:-bottom-4 sm:right-0 sm:w-[320px] md:w-[360px]">
              <VeterinarySilverIcon className="h-auto w-full" />
            </div>
            <div className="relative z-10 max-w-[85%] sm:max-w-[70%]">
              <div className="mb-4 inline-flex items-center rounded-full bg-white/80 px-3 py-1 text-xs font-semibold text-[#334155] backdrop-blur-xs">
                Электронная медкарта
              </div>
              <h3 className="text-2xl font-bold leading-snug tracking-tight text-[#172B4D] sm:text-3xl md:text-[34px]">
                Структурированный приём
              </h3>
              <p className="mt-4 text-sm leading-relaxed text-[#475569] sm:text-base">
                Ведите SOAP-осмотр, показатели, назначения и вложения в единой медицинской карте.
              </p>
            </div>
          </article>

          <article className="group relative flex min-h-[200px] flex-col justify-between overflow-hidden rounded-[24px] bg-gradient-to-br from-[#EDF4FF] to-[#DBE9FE] p-6 sm:p-7 md:col-span-6 md:min-h-[212px] md:p-8">
            <div className="pointer-events-none absolute -bottom-2.5 right-4 opacity-10 transition-opacity duration-300 group-hover:opacity-20">
              <Users className="size-32 text-[#1D7AFC]" strokeWidth={1} />
            </div>
            <div className="relative z-10 w-full">
              <div className="mb-2 flex w-full items-center justify-between gap-4">
                <span className="text-2xl font-bold tracking-tight text-[#172B4D] sm:text-3xl">0 ₽</span>
                <span className="shrink-0 rounded-full bg-blue-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#1D7AFC]">Команда клиники</span>
              </div>
              <div className="max-w-[85%]">
                <h3 className="text-base font-bold leading-snug text-[#172B4D] sm:text-lg">Выгодная тарификация</h3>
                <p className="mt-2 text-xs leading-relaxed text-[#626F86] sm:text-sm">
                  Оплачивайте только места практикующих врачей — ассистенты, администраторы и бухгалтеры не увеличивают стоимость.
                </p>
              </div>
            </div>
          </article>

          <article className="flex min-h-[200px] flex-col justify-between rounded-[24px] bg-[#F7F8F9] p-6 sm:p-7 md:col-span-4 md:min-h-[204px]">
            <div>
              <span className="text-xs font-semibold text-[#1D7AFC]">Клиника в едином контуре</span>
              <h3 className="mt-2 text-[20px] font-bold leading-snug text-[#172B4D]">Связанные процессы</h3>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-[#626F86] sm:text-sm">
              Выполненные услуги и товары связаны со счетами, партиями и технологическими картами.
            </p>
          </article>

          <article className="flex min-h-[200px] flex-col justify-between rounded-[24px] bg-[#172B4D] p-6 text-white sm:p-7 md:col-span-2 md:min-h-[204px]">
            <div className="font-mono text-3xl font-bold tracking-tight text-white sm:text-4xl">60 дней</div>
            <div>
              <h3 className="text-[20px] font-bold leading-snug text-white">Пробный период</h3>
              <p className="mt-2 text-xs leading-relaxed text-white/70">Без привязки карты.</p>
            </div>
          </article>

          <article className="relative flex min-h-[190px] flex-col justify-between overflow-hidden rounded-[24px] bg-[#F7F8F9] p-6 sm:p-7 md:col-span-6">
            <MonitorSmartphone className="pointer-events-none absolute bottom-4 right-5 size-24 text-[#172B4D]/[0.06]" strokeWidth={1} />
            <div className="relative z-10 max-w-[82%]">
              <h3 className="text-[20px] font-bold leading-snug text-[#172B4D]">Работа в браузере</h3>
              <p className="mt-2.5 text-xs leading-relaxed text-[#626F86] sm:text-sm">
                Открывайте рабочие пространства на компьютере, планшете или смартфоне без установки отдельного приложения.
              </p>
            </div>
          </article>

          <article className="flex min-h-[190px] flex-col justify-between rounded-[24px] bg-[#E9F2FF] p-6 sm:p-7 md:col-span-6">
            <div>
              <h3 className="text-[20px] font-bold leading-snug text-[#172B4D]">Настройка под клинику</h3>
              <p className="mt-2.5 text-xs leading-relaxed text-[#44546F] sm:text-sm">
                Настраивайте объекты, поля, роли, представления и безопасные workflow без отдельной версии продукта.
              </p>
            </div>
          </article>
        </div>
      </div>
    </section>
  );
};
