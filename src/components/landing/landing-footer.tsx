import React from "react";
import { openCookieSettings } from "@/lib/cookie-consent";
import { CookieConsentBanner } from "./cookie-consent-banner";

export const LandingFooter: React.FC = () => {
  return (
    <footer id="contacts" className="bg-white dark:bg-zinc-950 text-zinc-600 dark:text-zinc-400 pt-6 pb-3 lg:pt-8 lg:pb-4">
      <div className="public-container">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-8 lg:gap-12 mb-12">
          {/* Колонка 1: Бренд */}
          <div className="md:col-span-1">
            <a
              href="/"
              className="inline-flex items-center gap-2 sm:gap-2.5 mb-3 group select-none"
            >
              <img
                src="/favicon.svg"
                alt="Heew"
                className="size-6 sm:size-6.5 md:size-7 object-contain transition-transform group-hover:scale-105"
              />
              <span className="text-lg sm:text-xl md:text-[23px] font-bold tracking-tight text-zinc-900 dark:text-white hover:opacity-95 transition-opacity">
                Heew
              </span>
            </a>
            <p className="text-[14px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
              Используем cookies для корректной работы сайта, персонализации пользователей и других целей, предусмотренных политикой обработки персональных данных.
            </p>
          </div>

          {/* Колонка 2: CRM */}
          <div>
            <h4 className="text-[13px] sm:text-sm font-bold uppercase tracking-wider text-zinc-900 dark:text-white mb-3.5">
              CRM
            </h4>
            <ul className="space-y-2.5 text-sm">
              <li>
                <a href="/about" className="hover:text-zinc-900 dark:hover:text-white transition-colors">
                  О компании
                </a>
              </li>
              <li>
                <a href="/features" className="hover:text-zinc-900 dark:hover:text-white transition-colors">
                  Возможности
                </a>
              </li>
              <li>
                <a href="/comparison" className="hover:text-zinc-900 dark:hover:text-white transition-colors">
                  Сравнение CRM
                </a>
              </li>
              <li>
                <a href="/pricing" className="hover:text-zinc-900 dark:hover:text-white transition-colors">
                  Тарифы
                </a>
              </li>
              <li>
                <a href="#contacts" className="hover:text-zinc-900 dark:hover:text-white transition-colors">
                  Контакты
                </a>
              </li>
            </ul>
          </div>

          {/* Колонка 3: Клиникам */}
          <div>
            <h4 className="text-[13px] sm:text-sm font-bold uppercase tracking-wider text-zinc-900 dark:text-white mb-3.5">
              Клиникам
            </h4>
            <ul className="space-y-2.5 text-sm">
              <li>
                <a href="/docs" className="hover:text-zinc-900 dark:hover:text-white transition-colors">
                  Документация
                </a>
              </li>
              <li>
                <button
                  type="button"
                  onClick={openCookieSettings}
                  className="hover:text-zinc-900 dark:hover:text-white transition-colors cursor-pointer text-left"
                >
                  Настройки cookie
                </button>
              </li>
              <li>
                <a href="/partner" className="hover:text-zinc-900 dark:hover:text-white transition-colors">
                  Реферальная программа
                </a>
              </li>
            </ul>
          </div>

          {/* Колонка 4: Статус и социальные сети */}
          <div className="flex flex-col gap-4 md:items-start">
            <a
              href="https://status.heew.ru"
              className="inline-flex items-center gap-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-900 px-3.5 py-2 text-xs sm:text-sm font-medium text-zinc-700 dark:text-zinc-300 border border-black/[0.04] dark:border-white/[0.06] transition-colors hover:bg-zinc-200 dark:hover:bg-zinc-800"
            >
              <span className="size-2 rounded-full bg-emerald-500" />
              <span>Все сервисы активны</span>
            </a>

            <div className="flex items-center gap-3">
              <a
                href="https://vk.ru/heewcrm"
                target="_blank"
                rel="noopener noreferrer"
                title="ВКонтакте"
                aria-label="ВКонтакте"
                className="size-10 sm:size-11 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-black/[0.04] dark:border-white/[0.06] flex items-center justify-center hover:bg-zinc-200 dark:hover:bg-zinc-800 transition-colors"
              >
                <svg className="size-5 sm:size-6" viewBox="0 0 256 256" fill="none" aria-hidden="true">
                  <path fill="#07F" d="M0 122.88C0 64.95 0 35.99 18 18 36 0 64.95 0 122.88 0h10.24C191.05 0 220.01 0 238 18c18 18 18 46.95 18 104.88v10.24c0 57.93 0 86.89-18 104.88-18 18-46.95 18-104.88 18h-10.24c-57.93 0-86.89 0-104.88-18C0 220 0 191.06 0 133.13v-10.24z" />
                  <path fill="#fff" d="M136.21 184.43c-58.34 0-91.62-40-93.01-106.56h29.23c.96 48.85 22.5 69.54 39.57 73.81V77.87h27.52V120c16.85-1.81 34.56-21.01 40.53-42.13h27.52c-4.58 26.02-23.78 45.22-37.44 53.12 13.66 6.4 35.52 23.14 43.84 53.44h-30.29c-6.5-20.27-22.72-35.95-44.16-38.08v38.08h-3.3z" />
                </svg>
              </a>
              <a
                href="https://t.me/heew_ru"
                target="_blank"
                rel="noopener noreferrer"
                title="Telegram"
                aria-label="Telegram"
                className="size-10 sm:size-11 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-black/[0.04] dark:border-white/[0.06] flex items-center justify-center hover:bg-zinc-200 dark:hover:bg-zinc-800 transition-colors"
              >
                <svg viewBox="0 0 256 256" className="size-5 sm:size-6" aria-hidden="true">
                  <defs>
                    <linearGradient id="telegram-gradient" x1="50%" x2="50%" y1="0%" y2="100%">
                      <stop offset="0%" stopColor="#2AABEE" />
                      <stop offset="100%" stopColor="#229ED9" />
                    </linearGradient>
                  </defs>
                  <path
                    fill="url(#telegram-gradient)"
                    d="M128 0C94.06 0 61.48 13.494 37.5 37.49A128.038 128.038 0 0 0 0 128c0 33.934 13.5 66.514 37.5 90.51C61.48 242.506 94.06 256 128 256s66.52-13.494 90.5-37.49c24-23.996 37.5-56.576 37.5-90.51 0-33.934-13.5-66.514-37.5-90.51C194.52 13.494 161.94 0 128 0Z"
                  />
                  <path
                    fill="#FFF"
                    d="M57.94 126.648c37.32-16.256 62.2-26.974 74.64-32.152 35.56-14.786 42.94-17.354 47.76-17.441 1.06-.017 3.42.245 4.96 1.49 1.28 1.05 1.64 2.47 1.82 3.467.16.996.38 3.266.2 5.038-1.92 20.24-10.26 69.356-14.5 92.026-1.78 9.592-5.32 12.808-8.74 13.122-7.44.684-13.08-4.912-20.28-9.63-11.26-7.386-17.62-11.982-28.56-19.188-12.64-8.328-4.44-12.906 2.76-20.386 1.88-1.958 34.64-31.748 35.26-34.45.08-.338.16-1.598-.6-2.262-.74-.666-1.84-.438-2.64-.258-1.14.256-19.12 12.152-54 35.686-5.1 3.508-9.72 5.218-13.88 5.128-4.56-.098-13.36-2.584-19.9-4.708-8-2.606-14.38-3.984-13.82-8.41.28-2.304 3.46-4.662 9.52-7.072Z"
                  />
                </svg>
              </a>
            </div>
          </div>
        </div>

        <div className="py-3 sm:py-3.5 flex items-center justify-center text-xs sm:text-sm text-zinc-400">
          <p>© 2026 Heew</p>
        </div>
      </div>
      <CookieConsentBanner />
    </footer>
  );
};
