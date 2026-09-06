import React from "react";
import {
  PhoneCall,
  Receipt,
  QrCode,
  MessageSquare,
  Mail,
  FlaskConical,
  Webhook,
  CreditCard,
} from "lucide-react";

export const LogoMarquee: React.FC = () => {
  const integrations = [
    {
      name: "Mango Office",
      category: "IP-телефония",
      icon: PhoneCall,
      color: "text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40",
    },
    {
      name: "Касса 54-ФЗ",
      category: "Фискальные чеки",
      icon: Receipt,
      color: "text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/40",
    },
    {
      name: "СБП (QR-код)",
      category: "Оплата по QR",
      icon: QrCode,
      color: "text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40",
    },
    {
      name: "SMS-шлюз",
      category: "Сервисные SMS",
      icon: MessageSquare,
      color: "text-sky-600 dark:text-sky-400 bg-sky-50 dark:bg-sky-950/40",
    },
    {
      name: "Unisender",
      category: "Email-уведомления",
      icon: Mail,
      color: "text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40",
    },
    {
      name: "Лаборатории (API)",
      category: "Бланки анализов",
      icon: FlaskConical,
      color: "text-violet-600 dark:text-violet-400 bg-violet-50 dark:bg-violet-950/40",
    },
    {
      name: "Webhooks & API",
      category: "Heew Extensions",
      icon: Webhook,
      color: "text-cyan-600 dark:text-cyan-400 bg-cyan-50 dark:bg-cyan-950/40",
    },
    {
      name: "Банковский эквайринг",
      category: "Безналичная оплата",
      icon: CreditCard,
      color: "text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/40",
    },
  ];

  // Дублируем элементы внутри каждого трека для непрерывного покрытия даже сверхшироких экранов
  const trackItems = [...integrations, ...integrations];

  const renderCard = (item: (typeof integrations)[0], idx: number | string) => {
    const Icon = item.icon;
    return (
      <div
        key={idx}
        className="flex items-center gap-3 rounded-xl border border-black/[0.07] bg-white/95 px-4 py-2.5 shadow-2xs backdrop-blur-xs transition-all hover:border-black/[0.16] hover:shadow-xs hover:-translate-y-0.5 dark:border-white/[0.08] dark:bg-zinc-900/90 dark:hover:border-white/[0.18] shrink-0 cursor-default"
      >
        <div
          className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${item.color}`}
        >
          <Icon className="size-4" />
        </div>
        <div className="text-left">
          <p className="text-xs font-semibold text-zinc-900 dark:text-white whitespace-nowrap">
            {item.name}
          </p>
          <p className="text-[10px] font-medium text-zinc-400 dark:text-zinc-500 whitespace-nowrap">
            {item.category}
          </p>
        </div>
      </div>
    );
  };

  return (
    <section className="relative border-y border-black/[0.06] bg-zinc-50/70 py-12 sm:py-14 dark:border-white/[0.06] dark:bg-zinc-950/50 overflow-hidden">
      <div className="mx-auto w-[95%] max-w-[1800px] px-2 sm:px-4 lg:px-6">
        <div className="text-center mb-6">
          <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 mb-2">
            Интеграции без программистов
          </p>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-zinc-900 dark:text-white">
            Связывает привычные сервисы клиники в один клик
          </h2>
        </div>
      </div>

      {/* Бесконечная плавная лента интеграций */}
      <div className="group relative w-full overflow-hidden">
        {/* Градиентные маски по краям */}
        <div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-16 sm:w-32 bg-gradient-to-r from-zinc-50/90 via-zinc-50/60 to-transparent dark:from-zinc-950/90 dark:via-zinc-950/60" />
        <div className="pointer-events-none absolute inset-y-0 right-0 z-10 w-16 sm:w-32 bg-gradient-to-l from-zinc-50/90 via-zinc-50/60 to-transparent dark:from-zinc-950/90 dark:via-zinc-950/60" />

        <div className="flex w-max py-1.5">
          <div className="animate-marquee flex shrink-0 items-center gap-3.5 pr-3.5">
            {trackItems.map((item, idx) => renderCard(item, `track1-${idx}`))}
          </div>
          <div
            className="animate-marquee flex shrink-0 items-center gap-3.5 pr-3.5"
            aria-hidden="true"
          >
            {trackItems.map((item, idx) => renderCard(item, `track2-${idx}`))}
          </div>
        </div>
      </div>
    </section>
  );
};
