import React, { useState, useRef, useEffect } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  ChevronDown,
  Compass,
  ArrowRight,
  LogOut,
  UserRound,
} from "lucide-react";
import { useAuth } from "@/context/auth-context";

export interface LandingNavbarProps {
  onLoginClick?: () => void;
  onRegisterClick?: () => void;
  onDemoLoginClick?: () => void;
  isFixed?: boolean;
  variant?: "light" | "dark";
}

export const LandingNavbar: React.FC<LandingNavbarProps> = ({
  onLoginClick = () => {
    window.location.href = "/login";
  },
  onRegisterClick,
  onDemoLoginClick,
  isFixed = false,
  variant = "light",
}) => {
  const { user, logout } = useAuth();
  const [isAboutDropdownOpen, setIsAboutDropdownOpen] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isMobileAboutOpen, setIsMobileAboutOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);
  const dropdownTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isDark = variant === "dark";
  const workspaceHref = user?.role === "client"
    ? "/client-portal"
    : ['super_admin', 'tech_support_l1', 'tech_support_l2', 'tech_support_l3'].includes(user?.role || '')
      ? "/backoffice2"
      : "/dashboard";
  const displayName = user?.name?.trim() || user?.username || "Профиль";
  const initials = displayName.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toLocaleUpperCase("ru-RU");

  const currentPath =
    typeof window !== "undefined"
      ? window.location.pathname.replace(/\/+$/, "") || "/"
      : "/";
  const isHomePage = currentPath === "/";
  const isDocsPage = currentPath.startsWith("/docs");
  const isComparisonPage = currentPath === "/comparison";
  const isPricingPage = currentPath === "/pricing";
  const isAboutPage = currentPath === "/about";
  const isFeaturesPage = currentPath === "/features";

  // Закрытие выпадающего меню при клике снаружи
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsAboutDropdownOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(event.target as Node)) {
        setIsProfileOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleMouseEnter = () => {
    if (dropdownTimerRef.current) clearTimeout(dropdownTimerRef.current);
    setIsAboutDropdownOpen(true);
  };

  const handleMouseLeave = () => {
    dropdownTimerRef.current = setTimeout(() => {
      setIsAboutDropdownOpen(false);
    }, 150);
  };

  const aboutLinks = [
    { label: "О компании", href: "/about", isActive: isAboutPage },
    { label: "Возможности", href: "/features", isActive: isFeaturesPage },
    { label: "Сравнение CRM", href: "/comparison", isActive: isComparisonPage },
    { label: "Тарифы", href: isHomePage ? "#pricing" : "/pricing", isActive: isPricingPage },
    { label: "Контакты", href: isHomePage ? "#contacts" : "/#contacts" },
  ];

  // Стилизация для вариантов light и dark
  const headerClass = isDark
    ? "w-full bg-transparent border-b border-transparent relative z-30 transition-all duration-300"
    : `${isFixed ? "fixed top-0 left-0 right-0 z-50" : "sticky top-0 z-50"} w-full bg-white/80 backdrop-blur-md border-b border-black/[0.06] shadow-xs transition-all duration-300`;

  const logoTextClass = isDark ? "text-white" : "text-zinc-950";

  const navLinkClass = isDark
    ? "text-[16px] sm:text-[17px] font-bold text-white hover:text-zinc-200 transition-colors"
    : "text-[15px] font-medium text-zinc-600 hover:text-zinc-950 transition-colors";

  const activeNavLinkClass = isDark
    ? "text-[16px] sm:text-[17px] font-bold text-white transition-colors"
    : "text-[15px] font-bold text-zinc-950 transition-colors";

  const dropdownCardClass = isDark
    ? "absolute top-full left-0 mt-2 w-52 rounded-2xl bg-[#1a1a1a]/95 backdrop-blur-xl border border-white/10 p-1.5 shadow-2xl z-50"
    : "absolute top-full left-0 mt-2 w-52 rounded-2xl bg-white/95 backdrop-blur-xl border border-black/[0.08] p-1.5 shadow-xl ring-1 ring-black/5 z-50";

  const dropdownItemClass = isDark
    ? "block px-3.5 py-2 text-sm font-semibold text-zinc-200 hover:text-white hover:bg-white/[0.08] rounded-xl transition-colors"
    : "block px-3.5 py-2 text-sm font-medium text-zinc-700 hover:text-zinc-950 hover:bg-black/[0.04] rounded-xl transition-colors";

  const ctaButtonClass = isDark
    ? "rounded-full border-2 border-white/40 hover:border-white text-white px-7 py-2 text-[15px] sm:text-[16px] font-bold transition-all bg-transparent hover:bg-white/10 cursor-pointer"
    : "rounded-full bg-zinc-950 hover:bg-zinc-800 text-white px-5 sm:px-6 py-2 text-xs sm:text-sm font-bold transition-all shadow-xs cursor-pointer";

  const burgerBarClass = isDark ? "bg-white" : "bg-zinc-900";

  return (
    <header className={headerClass}>
      <div
        className={`${
          isDark
            ? "w-full pb-2 sm:pb-2.5 md:pb-3"
            : "public-container py-2.5 sm:py-3"
        } flex items-center justify-between`}
      >
        {/* Логотип Heew */}
        <a href="/" className="flex items-center gap-2 sm:gap-2.5 select-none group shrink-0">
          <img
            src="/favicon.svg"
            alt="Heew"
            className="size-5 sm:size-6 object-contain transition-transform group-hover:scale-105"
          />
          <span className={`text-base sm:text-lg font-bold tracking-tight ${logoTextClass}`}>
            Heew
          </span>
        </a>

        {/* Десктопное меню */}
        <div className="hidden md:flex items-center gap-7 sm:gap-8">
          {/* Выпадающее меню: О CRM */}
          <div
            ref={dropdownRef}
            className="relative"
            onMouseEnter={handleMouseEnter}
            onMouseLeave={handleMouseLeave}
          >
            <button
              type="button"
              onClick={() => setIsAboutDropdownOpen(!isAboutDropdownOpen)}
              className={`flex items-center gap-1.5 cursor-pointer ${navLinkClass}`}
              aria-expanded={isAboutDropdownOpen}
            >
              <span>О CRM</span>
              <ChevronDown
                className={`size-4 transition-transform duration-200 ${
                  isAboutDropdownOpen ? "rotate-180" : ""
                }`}
              />
            </button>

            <AnimatePresence>
              {isAboutDropdownOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 6, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 6, scale: 0.97 }}
                  transition={{ duration: 0.16, ease: "easeOut" }}
                  className={dropdownCardClass}
                >
                  {aboutLinks.map((item) => (
                    <a
                      key={item.label}
                      href={item.href}
                      onClick={() => setIsAboutDropdownOpen(false)}
                      className={`${dropdownItemClass} ${
                        item.isActive
                          ? isDark
                            ? "bg-white/10 text-white font-bold"
                            : "bg-black/[0.04] text-zinc-950 font-bold"
                          : ""
                      }`}
                    >
                      {item.label}
                    </a>
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Документация */}
          <a
            href="/docs"
            className={isDocsPage ? activeNavLinkClass : navLinkClass}
          >
            Документация
          </a>

          {/* Демо клиника */}
          {!user && onDemoLoginClick && (
            <button
              type="button"
              onClick={onDemoLoginClick}
              className={`flex items-center gap-2 cursor-pointer ${navLinkClass}`}
            >
              <Compass className={`size-4.5 ${isDark ? "text-white" : "text-zinc-900"}`} />
              <span>Демо клиника</span>
            </button>
          )}

          {user ? (
            <div ref={profileRef} className="relative">
              <button
                type="button"
                onClick={() => setIsProfileOpen((open) => !open)}
                aria-expanded={isProfileOpen}
                aria-label={`Профиль: ${displayName}`}
                className={`flex max-w-[220px] items-center gap-2 rounded-full border py-1.5 pl-1.5 pr-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 ${isDark ? "border-white/25 bg-white/10 text-white hover:bg-white/15 focus-visible:outline-white" : "border-zinc-200 bg-white text-zinc-950 hover:bg-zinc-50 focus-visible:outline-zinc-950"}`}
              >
                <span className={`flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-bold ${isDark ? "bg-white text-zinc-950" : "bg-zinc-950 text-white"}`}>{initials}</span>
                <span className="truncate text-sm font-semibold">{displayName}</span>
                <ChevronDown className={`size-3.5 shrink-0 transition-transform ${isProfileOpen ? "rotate-180" : ""}`} />
              </button>
              {isProfileOpen && (
                <div className={`absolute right-0 top-full z-50 mt-2 w-60 rounded-2xl border p-1.5 shadow-xl ${isDark ? "border-white/10 bg-[#1a1a1a] text-white" : "border-zinc-200 bg-white text-zinc-950"}`}>
                  <div className="min-w-0 px-3 py-2">
                    <p className="truncate text-sm font-semibold">{displayName}</p>
                    <p className={`truncate text-xs ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>{user.clinic_name || user.workspace_name || "Heew"}</p>
                  </div>
                  <a href={workspaceHref} className={`flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium ${isDark ? "hover:bg-white/10" : "hover:bg-zinc-100"}`}><UserRound className="size-4" /> Открыть кабинет</a>
                  <button type="button" onClick={() => void logout()} className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-medium ${isDark ? "hover:bg-white/10" : "hover:bg-zinc-100"}`}><LogOut className="size-4" /> Выйти</button>
                </div>
              )}
            </div>
          ) : (
            <button type="button" onClick={onLoginClick} className={ctaButtonClass}>Авторизация</button>
          )}
        </div>

        {/* Мобильная правая часть */}
        <div className="flex md:hidden items-center gap-2">
          {user ? <a href={workspaceHref} aria-label={`Открыть кабинет: ${displayName}`} className={`flex size-8 items-center justify-center rounded-full text-xs font-bold ${isDark ? "bg-white text-zinc-950" : "bg-zinc-950 text-white"}`}>{initials}</a> : <button
            type="button"
            onClick={onLoginClick}
            className={
              isDark
                ? "rounded-full border border-white/40 hover:border-white text-white px-3.5 py-1.5 text-xs font-bold transition-colors bg-white/[0.04]"
                : "rounded-full bg-zinc-950 text-white px-3.5 py-1.5 text-xs font-bold transition-colors cursor-pointer"
            }
          >
            Авторизация
          </button>}
          <button
            type="button"
            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            className={`size-8 rounded-full flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
              isDark
                ? "bg-white/10 hover:bg-white/15 active:bg-white/20"
                : "bg-black/[0.06] hover:bg-black/10 active:bg-black/15"
            }`}
            aria-label={isMobileMenuOpen ? "Закрыть меню" : "Открыть меню"}
          >
            <motion.span
              animate={isMobileMenuOpen ? { rotate: 45, y: 5.5 } : { rotate: 0, y: 0 }}
              transition={{ duration: 0.22, ease: "easeInOut" }}
              className={`w-4 h-0.5 rounded-full block origin-center ${burgerBarClass}`}
            />
            <motion.span
              animate={isMobileMenuOpen ? { opacity: 0, scale: 0.5 } : { opacity: 1, scale: 1 }}
              transition={{ duration: 0.18, ease: "easeInOut" }}
              className={`w-4 h-0.5 rounded-full block ${burgerBarClass}`}
            />
            <motion.span
              animate={isMobileMenuOpen ? { rotate: -45, y: -5.5 } : { rotate: 0, y: 0 }}
              transition={{ duration: 0.22, ease: "easeInOut" }}
              className={`w-4 h-0.5 rounded-full block origin-center ${burgerBarClass}`}
            />
          </button>
        </div>
      </div>

      {/* Выпадающее мобильное меню */}
      <AnimatePresence>
        {isMobileMenuOpen && (
          <motion.div
            initial={{ opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            className={`md:hidden absolute inset-x-0 top-full backdrop-blur-2xl shadow-2xl px-4 sm:px-6 py-4 flex flex-col gap-2 ${
              isDark
                ? "bg-[#1a1a1a]/98 border-b border-white/10 text-white"
                : "bg-white/95 border-b border-black/[0.06] text-zinc-900"
            }`}
          >
            {/* О CRM: Аккордеон */}
            <div>
              <button
                type="button"
                onClick={() => setIsMobileAboutOpen(!isMobileAboutOpen)}
                className={`w-full flex items-center justify-between p-2.5 rounded-xl text-sm font-semibold cursor-pointer ${
                  isDark ? "bg-white/[0.06] text-white" : "bg-black/[0.03] text-zinc-900"
                }`}
              >
                <span>О CRM</span>
                <ChevronDown
                  className={`size-4 transition-transform duration-200 ${
                    isMobileAboutOpen ? "rotate-180" : ""
                  }`}
                />
              </button>
              {isMobileAboutOpen && (
                <div
                  className={`pl-3 mt-1.5 space-y-1 border-l-2 ml-3 ${
                    isDark ? "border-white/15" : "border-zinc-200"
                  }`}
                >
                  {aboutLinks.map((item) => (
                    <a
                      key={item.label}
                      href={item.href}
                      onClick={() => setIsMobileMenuOpen(false)}
                      className={`block py-1.5 px-2 text-sm rounded-lg transition-colors ${
                        isDark
                          ? "text-zinc-300 hover:text-white hover:bg-white/[0.06]"
                          : "text-zinc-600 hover:text-zinc-950 hover:bg-black/[0.04]"
                      }`}
                    >
                      {item.label}
                    </a>
                  ))}
                </div>
              )}
            </div>

            {/* Документация */}
            <a
              href="/docs"
              onClick={() => setIsMobileMenuOpen(false)}
              className={`flex items-center gap-3 p-2.5 rounded-xl text-sm font-semibold transition-colors ${
                isDark ? "bg-white/[0.06] text-white" : "bg-black/[0.03] text-zinc-900"
              }`}
            >
              Документация
            </a>

            {/* Демо клиника */}
            {!user && onDemoLoginClick && (
              <button
                type="button"
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  onDemoLoginClick();
                }}
                className={`flex items-center gap-3 p-2.5 rounded-xl text-sm font-semibold transition-colors cursor-pointer text-left ${
                  isDark ? "bg-white/[0.06] text-white" : "bg-black/[0.03] text-zinc-900"
                }`}
              >
                <Compass className={`size-4.5 ${isDark ? "text-white" : "text-zinc-900"}`} />
                <span>Демо клиника</span>
              </button>
            )}

            {user ? (
              <>
                <div className={`px-2.5 py-1 text-xs ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>{displayName}</div>
                <a href={workspaceHref} className={`flex items-center gap-3 rounded-xl p-2.5 text-sm font-semibold ${isDark ? "bg-white/[0.06] text-white" : "bg-black/[0.03] text-zinc-900"}`}><UserRound className="size-4" /> Открыть кабинет</a>
                <button type="button" onClick={() => void logout()} className={`flex items-center gap-3 rounded-xl p-2.5 text-left text-sm font-semibold ${isDark ? "text-zinc-200 hover:bg-white/[0.06]" : "text-zinc-700 hover:bg-black/[0.03]"}`}><LogOut className="size-4" /> Выйти</button>
              </>
            ) : <button
              type="button"
              onClick={() => {
                setIsMobileMenuOpen(false);
                onLoginClick();
              }}
              className={`mt-2 flex items-center justify-center p-2.5 rounded-xl text-sm font-bold shadow-xs transition-colors ${
                isDark
                  ? "bg-white text-zinc-950 hover:bg-zinc-200"
                  : "bg-zinc-950 text-white hover:bg-zinc-800"
              }`}
            >
              Авторизация
            </button>}

            {!user && onRegisterClick && (
              <button
                type="button"
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  onRegisterClick();
                }}
                className="flex items-center justify-center gap-2 p-2 rounded-xl text-xs font-semibold text-zinc-400 hover:text-zinc-200"
              >
                <span>Регистрация</span>
                <ArrowRight className="size-3.5" />
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
};
