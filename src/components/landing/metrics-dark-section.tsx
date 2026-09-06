import React from "react";
import { motion } from "motion/react";
import {
  ClipboardCheck,
  Users,
  Layers,
  Smartphone,
  MonitorSmartphone,
  ShieldCheck,
  Headphones,
} from "lucide-react";

export const MetricsDarkSection: React.FC = () => {
  const metrics = [
    {
      value: "В 1 клик",
      badge: "Электронная медкарта",
      label: "Готовые шаблоны и стандарты приёма",
      description:
        "Электронная медкарта по стандарту SOAP, быстрый расчёт дозировок по весу питомца, прикрепление снимков УЗИ/рентгена и готовых результатов анализов.",
      icon: ClipboardCheck,
    },
    {
      value: "0 ₽",
      badge: "Честная подписка",
      label: "Бесплатные места для всей команды",
      description:
        "Подключайте всю команду без скрытых расходов: администраторы, ассистенты и медсёстры работают бесплатно. Клиника платит только за практикующих врачей.",
      icon: Users,
    },
    {
      value: "100%",
      badge: "Автоматизация",
      label: "Связка приёма, склада и кассы",
      description:
        "Назначения врача автоматически формируют чек на кассе и списывают препараты со склада по техкартам. Всё готово к мгновенной оплате по СБП или картой.",
      icon: Layers,
    },
    {
      value: "24/7",
      badge: "Портал клиента",
      label: "Личный кабинет и онлайн-запись",
      description:
        "Онлайн-запись на приём, назначения врача, история прививок и результаты анализов в смартфоне владельца, а также заботливые напоминания о визитах.",
      icon: Smartphone,
    },
  ];

  const pillars = [
    {
      title: "Мгновенный доступ с любого устройства",
      desc: "Чистый современный интерфейс работает прямо в браузере — на компьютерах, планшетах или смартфонах без установки тяжелых устаревших программ.",
      icon: MonitorSmartphone,
    },
    {
      title: "Полный контроль и владение базой",
      desc: "Данные вашей клиники изолированы и принадлежат исключительно вам. Выгрузка полного архива пациентов, историй болезней и файлов доступна в 1 клик в любой момент.",
      icon: ShieldCheck,
    },
    {
      title: "Комфортный старт с поддержкой",
      desc: "60 дней бесплатного ознакомительного периода без привязки банковской карты и помощь команды Heew в настройке клиники под ваши привычные процессы.",
      icon: Headphones,
    },
  ];

  return (
    <section
      id="metrics"
      className="py-20 lg:py-32 bg-[#0a0a0c] text-white border-b border-zinc-800 relative overflow-hidden"
    >
      {/* Декоративное фоновое свечение в стиле Orderze */}
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 size-[600px] bg-indigo-600/10 rounded-full blur-[140px] pointer-events-none" />

      <div className="relative mx-auto w-[95%] max-w-[1800px] px-2 sm:px-4 lg:px-6">
        {/* Заголовок */}
        <div className="mx-auto max-w-3xl text-center mb-16 lg:mb-20">
          <span className="text-xs font-semibold text-indigo-400 block mb-3">
            Ощутимый результат
          </span>
          <h2 className="text-3xl font-extrabold tracking-tight sm:text-5xl text-white">
            Меньше хаоса. Больше вылеченных пациентов.
          </h2>
          <p className="mt-4 text-base sm:text-lg text-zinc-400">
            Современная цифровая среда, в которой врачам удобно лечить, администраторам — встречать гостей, а руководству — развивать клинику.
          </p>
        </div>

        {/* Сетка ключевых цифр (Orderze high-contrast style) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 mb-16">
          {metrics.map((m, idx) => {
            const Icon = m.icon;
            return (
              <motion.div
                key={idx}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: "-60px" }}
                transition={{ duration: 0.45, delay: idx * 0.1 }}
                className="rounded-2xl border border-zinc-800/80 bg-zinc-900/60 p-6 sm:p-7 backdrop-blur-xs flex flex-col justify-between hover:border-zinc-700 transition-colors"
              >
                <div>
                  <div className="flex items-center justify-between mb-4">
                    <span className="text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-white">
                      {m.value}
                    </span>
                    <div className="flex size-9 items-center justify-center rounded-xl bg-zinc-800 text-indigo-400">
                      <Icon className="size-4.5" />
                    </div>
                  </div>
                  <div className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-indigo-500/10 text-indigo-300 border border-indigo-500/20 mb-2.5">
                    {m.badge}
                  </div>
                  <h3 className="text-sm sm:text-base font-bold text-zinc-200">
                    {m.label}
                  </h3>
                </div>
                <p className="mt-3 text-xs sm:text-sm text-zinc-400 leading-relaxed">
                  {m.description}
                </p>
              </motion.div>
            );
          })}
        </div>

        {/* 3 фундаментальных столпа архитектуры */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-10 border-t border-zinc-800/80">
          {pillars.map((p, idx) => {
            const Icon = p.icon;
            return (
              <div key={idx} className="flex gap-4 items-start">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-zinc-800/80 text-indigo-400 border border-zinc-700/50">
                  <Icon className="size-5" />
                </div>
                <div>
                  <h4 className="text-base font-bold text-white mb-1.5">
                    {p.title}
                  </h4>
                  <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed">
                    {p.desc}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
