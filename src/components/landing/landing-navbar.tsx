import React from "react";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";

interface LandingNavbarProps {
  onLoginClick: () => void;
  onRegisterClick: () => void;
  onDemoLoginClick?: () => void;
}

export const LandingNavbar: React.FC<LandingNavbarProps> = ({
  onLoginClick,
  onRegisterClick,
  onDemoLoginClick: _onDemoLoginClick,
}) => {
  const navLinks = [
    { href: "#features", label: "Возможности" },
    { href: "#roles", label: "Сценарии" },
    { href: "#comparison", label: "Сравнение" },
    { href: "#pricing", label: "Тарифы" },
  ];

  return (
    <header className="sticky top-0 z-50 w-full border-b border-black/[0.06] bg-white/80 backdrop-blur-md dark:border-white/[0.08] dark:bg-zinc-950/80 transition-colors">
      <div className="mx-auto grid h-16 w-[95%] max-w-[1800px] grid-cols-[1fr_auto_1fr] items-center px-2 sm:px-4 lg:px-6">
        <a href="/" className="flex items-center gap-2.5 group shrink-0 justify-self-start">
          <img
            src="/favicon.svg"
            alt="Heew"
            className="size-7 object-contain transition-transform group-hover:scale-105"
          />
          <div className="flex flex-col">
            <span className="text-base font-bold tracking-tight text-zinc-900 dark:text-white leading-none">
              Heew
            </span>
            <span className="text-[10px] font-medium text-zinc-500 dark:text-zinc-400 mt-1">
              Ветеринарная CRM
            </span>
          </div>
        </a>

        <nav className="hidden xl:flex items-center gap-7 text-sm font-medium text-zinc-600 dark:text-zinc-400 justify-self-center">
          {navLinks.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="transition-colors hover:text-zinc-900 dark:hover:text-white"
            >
              {link.label}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-2 sm:gap-3 justify-self-end">
          <Button
            variant="ghost"
            size="sm"
            onClick={onLoginClick}
            className="text-xs sm:text-sm font-medium text-zinc-700 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white px-2.5 sm:px-3"
          >
            <span className="hidden sm:inline">Вход в систему</span>
            <span className="sm:hidden">Вход</span>
          </Button>
          <Button
            size="sm"
            onClick={onRegisterClick}
            className="text-xs sm:text-sm font-medium shadow-sm gap-1 sm:gap-1.5 rounded-xl bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-100 px-3.5 sm:px-4"
          >
            <span className="hidden sm:inline">Попробовать бесплатно</span>
            <span className="sm:hidden">Попробовать</span>
            <ArrowRight className="size-3.5" />
          </Button>
        </div>
      </div>
    </header>
  );
};
