import React, { useEffect, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { LandingNavbar } from "./landing-navbar";

interface HeroSectionProps {
  onLoginClick: () => void;
  onRegisterClick: () => void;
  onDemoLoginClick?: () => void;
}

const modules = [
  { id: "medical-record", title: "Электронная медкарта", tags: ["SOAP-осмотр", "Витальные показатели", "Назначения", "Клиническая история"] },
  { id: "inventory", title: "Склад и аптека", tags: ["FEFO и FIFO", "Партии и сроки", "Техкарты услуг", "Контроль остатков"] },
  { id: "owner-portal", title: "Кабинет владельца", tags: ["Веб-кабинет 24/7", "Онлайн-запись", "Дневник здоровья", "История и счета"] },
  { id: "finance", title: "Финансы клиники", tags: ["Счета и оплаты", "Возвраты", "Кассовые смены", "Расчёт зарплаты"] },
  { id: "laboratory", title: "Лаборатория и анализы", tags: ["Лабораторные заявки", "Образцы и штрихкоды", "Референсные значения", "PDF-результаты"] },
  { id: "platform", title: "No-code конструктор", tags: ["Свои объекты и поля", "Relations", "Views и layouts", "Workflow"] },
] as const;

const hotProducts = [
  { name: "Расписание врачей", color: "bg-[#2563eb]", letter: "Р" },
  { name: "Вакцинации", color: "bg-[#059669]", letter: "В" },
  { name: "Счета и оплаты", color: "bg-[#0284c7]", letter: "С" },
  { name: "Стационар", color: "bg-[#ea580c]", letter: "С" },
];

export const HeroSection: React.FC<HeroSectionProps> = ({ onLoginClick, onRegisterClick, onDemoLoginClick }) => {
  const [activeId, setActiveId] = useState<string>("platform");
  const [isScrolled, setIsScrolled] = useState(false);

  useEffect(() => {
    const handleScroll = () => setIsScrolled(window.scrollY > 120);
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const renderCell = (module: (typeof modules)[number], position: "left" | "center" | "right") => {
    const isActive = activeId === module.id;
    const cellPadding = position === "left" ? "p-2 sm:p-2.5 md:py-2 md:pl-0 md:pr-3" : position === "right" ? "p-2 sm:p-2.5 md:py-2 md:pl-3 md:pr-0" : "p-2 sm:p-2.5 md:py-2 md:px-2.5";
    const activeInset = position === "left" ? "inset-y-1 left-0 right-2" : position === "right" ? "inset-y-1 left-2 right-0" : "inset-y-1 inset-x-1.5";
    const contentPadding = position === "left" ? "p-4 sm:p-5 md:py-5 md:pl-5 md:pr-3" : position === "right" ? "p-4 sm:p-5 md:py-5 md:pl-4 md:pr-5" : "p-4 sm:p-5 md:py-5 md:px-4";

    return (
      <a
        href={`/features#${module.id}`}
        onMouseEnter={() => setActiveId(module.id)}
        onFocus={() => setActiveId(module.id)}
        className={`group relative flex h-full min-h-[175px] select-none flex-col justify-between rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#101010] sm:min-h-[185px] md:min-h-[195px] md:rounded-none ${cellPadding}`}
        aria-label={`${module.title}: подробнее`}
      >
        <div className={`pointer-events-none absolute hidden rounded-2xl bg-gradient-to-br from-[#2563eb] to-[#1d4ed8] shadow-xl transition-all duration-300 ease-out md:block ${activeInset} ${isActive ? "scale-100 opacity-100" : "scale-[0.98] opacity-0"}`} />
        <div className="pointer-events-none absolute inset-1.5 rounded-2xl border border-white/[0.08] bg-[#1e1e22] shadow-sm md:hidden" />
        <div className={`relative z-10 flex h-full flex-col justify-between ${contentPadding}`}>
          <div className="flex items-start justify-between gap-3">
            <h2 className="text-lg font-bold leading-snug tracking-tight text-white sm:text-xl md:text-[22px] lg:text-2xl">{module.title}</h2>
            <ArrowUpRight className="mt-1 size-4 shrink-0 text-zinc-500 transition-all group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-white group-focus-visible:text-white" />
          </div>
          <div className="flex flex-wrap gap-1.5 pt-3">
            {module.tags.map((tag) => (
              <span key={tag} className={`rounded-md border px-2.5 py-1 text-[11px] font-medium shadow-xs backdrop-blur-xs transition-colors sm:text-xs ${isActive ? "border-white/30 bg-white/20 text-white" : "border-white/10 bg-white/[0.08] text-zinc-300"}`}>{tag}</span>
            ))}
          </div>
        </div>
      </a>
    );
  };

  return (
    <section onMouseLeave={() => setActiveId("platform")} className="w-full bg-[#101010] p-0 md:bg-white md:px-[6px] md:pb-6 md:pt-[6px]">
      {isScrolled && <LandingNavbar onLoginClick={onLoginClick} onRegisterClick={onRegisterClick} onDemoLoginClick={onDemoLoginClick} isFixed />}
      <div className="relative w-full rounded-none bg-[#101010] pb-7 pt-1.5 text-white shadow-md sm:pb-8 sm:pt-2 md:rounded-[24px] md:pt-2.5">
        <div className="public-container flex min-h-[640px] flex-col justify-between">
          <LandingNavbar onLoginClick={onLoginClick} onRegisterClick={onRegisterClick} onDemoLoginClick={onDemoLoginClick} variant="dark" />
          <div className="grid grid-cols-1 gap-2.5 text-left md:grid-cols-3 md:gap-0">
            <div className="flex min-h-[160px] flex-col justify-center border-b border-[#222222] p-4 sm:p-5 md:col-span-3 md:h-[195px] md:py-3 md:pl-0 md:pr-4">
              <h1 className="text-3xl font-bold leading-[1.08] tracking-[-0.03em] text-white sm:text-4xl md:text-[44px] lg:text-[50px]">Операционная платформа для ветеринарного бизнеса</h1>
            </div>
            {modules.map((module, index) => {
              const position = index % 3 === 0 ? "left" : index % 3 === 2 ? "right" : "center";
              return (
                <div key={module.id} className={`min-h-[175px] border-[#222222] md:h-[195px] ${index < 3 ? "border-b" : index < 5 ? "border-b md:border-b-0" : ""} ${index % 3 !== 2 ? "md:border-r" : ""}`}>
                  {renderCell(module, position)}
                </div>
              );
            })}
          </div>
          <div className="mt-6 flex items-center justify-between gap-6 overflow-hidden border-t border-[#222222] pt-6 sm:mt-8 sm:pt-8">
            <div className="relative flex min-w-0 flex-1 items-center overflow-hidden select-none">
              <div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-8 bg-gradient-to-r from-[#101010] to-transparent" />
              <div className="pointer-events-none absolute inset-y-0 right-0 z-10 w-12 bg-gradient-to-l from-[#101010] to-transparent" />
              <div className="flex w-max items-center">
                {[false, true].map((duplicate) => (
                  <div key={String(duplicate)} className="animate-marquee-slow flex shrink-0 items-center gap-5 pr-5 sm:gap-6 sm:pr-6" aria-hidden={duplicate || undefined}>
                    {hotProducts.map((item) => (
                      <div key={item.name} className="flex h-[54px] shrink-0 items-center gap-3 px-4 py-3 text-zinc-300">
                        <div className={`flex size-[30px] shrink-0 items-center justify-center rounded-[8px] text-[1.175rem] font-bold text-white shadow-xs ${item.color}`}><span className="inline-block translate-y-[1.5px] leading-none">{item.letter}</span></div>
                        <span className="flex translate-y-[2px] items-center whitespace-nowrap text-[1.175rem] font-medium leading-none tracking-tight">{item.name}</span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
            <a href="/features" className="group flex h-[54px] shrink-0 items-center gap-2.5 rounded-[14px] bg-white px-6 py-3 text-sm font-bold text-[#1a1a1a] shadow-xs transition-all hover:bg-zinc-100 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#101010] sm:text-base">
              <span className="leading-none">Функционал платформы</span>
              <ArrowUpRight className="size-4.5 text-[#1a1a1a] transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 sm:size-5" />
            </a>
          </div>
        </div>
      </div>
    </section>
  );
};
