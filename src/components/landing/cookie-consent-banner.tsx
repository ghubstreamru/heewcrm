import React, { useState, useEffect } from 'react';
import { Cookie, Settings2, ShieldCheck, ChevronLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import {
  getCookieConsent,
  saveCookieConsent,
  OPEN_SETTINGS_EVENT,
  initYandexMetrika,
} from '@/lib/cookie-consent';

export const CookieConsentBanner: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [analyticsEnabled, setAnalyticsEnabled] = useState(true);

  useEffect(() => {
    // Проверяем существующее согласие
    const existing = getCookieConsent();
    if (!existing) {
      // Согласие еще не выдавалось — показываем баннер
      setIsOpen(true);
    } else {
      setAnalyticsEnabled(existing.analytics);
      // Если согласие уже было выдано ранее, инициализируем Яндекс.Метрику
      if (existing.analytics) {
        initYandexMetrika();
      }
    }

    // Слушатель для повторного открытия настроек из футера
    const handleOpenSettings = () => {
      const current = getCookieConsent();
      if (current) {
        setAnalyticsEnabled(current.analytics);
      }
      setIsSettingsOpen(true);
      setIsOpen(true);
    };

    window.addEventListener(OPEN_SETTINGS_EVENT, handleOpenSettings);
    return () => {
      window.removeEventListener(OPEN_SETTINGS_EVENT, handleOpenSettings);
    };
  }, []);

  if (!isOpen) return null;

  // Быстрое согласие («Замечательно») — принимаем условия и включаем аналитику
  const handleAcceptAll = () => {
    saveCookieConsent(true);
    setAnalyticsEnabled(true);
    setIsOpen(false);
    setIsSettingsOpen(false);
  };

  // Сохранение выбора после ручной настройки
  const handleSavePreferences = () => {
    saveCookieConsent(analyticsEnabled);
    setIsOpen(false);
    setIsSettingsOpen(false);
  };

  return (
    <div
      role="region"
      aria-label="Предупреждение об использовании файлов cookie"
      className="fixed bottom-4 left-4 sm:bottom-6 sm:left-6 z-50 w-[calc(100vw-2rem)] sm:w-[380px] max-w-sm rounded-2xl bg-white/95 dark:bg-zinc-900/95 p-5 shadow-2xl backdrop-blur-md border border-zinc-200/90 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 transition-all duration-300 animate-in fade-in slide-in-from-bottom-5"
    >
      {!isSettingsOpen ? (
        /* Свернутый вид по умолчанию */
        <div className="flex flex-col gap-3.5">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200">
              <Cookie className="size-4.5" />
            </div>
            <div className="flex flex-col gap-1 min-w-0">
              <h3 className="text-sm font-semibold tracking-tight text-zinc-900 dark:text-zinc-50 leading-snug">
                Мы используем файлы «куки»
              </h3>
              <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                Необходимые файлы обеспечивают работу сайта, а аналитические и маркетинговые используются только с вашего согласия.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsSettingsOpen(true)}
              className="flex-1 h-8 text-xs font-medium border-zinc-200 dark:border-zinc-750 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
            >
              <Settings2 className="mr-1.5 size-3.5" />
              Настроить
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleAcceptAll}
              className="flex-1 h-8 text-xs font-semibold bg-gradient-to-br from-[#2563eb] to-[#1d4ed8] hover:from-[#1d4ed8] hover:to-[#1e40af] text-white shadow-sm border-0 transition-all cursor-pointer"
            >
              Замечательно
            </Button>
          </div>
        </div>
      ) : (
        /* Развернутый вид: детальные настройки */
        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 pb-3">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200">
                <ShieldCheck className="size-4" />
              </div>
              <h3 className="text-sm font-semibold tracking-tight">Параметры cookie</h3>
            </div>
            <button
              type="button"
              onClick={() => setIsSettingsOpen(false)}
              className="inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200 transition-colors cursor-pointer"
            >
              <ChevronLeft className="size-3.5" />
              Назад
            </button>
          </div>

          <div className="space-y-3">
            {/* Категория 1: Необходимые (заблокировано) */}
            <div className="flex items-start justify-between gap-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/50 p-3 border border-zinc-200/60 dark:border-zinc-800">
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    Необходимые
                  </span>
                  <span className="rounded bg-zinc-200/80 dark:bg-zinc-700 px-1.5 py-0.2 text-[10px] font-medium text-zinc-700 dark:text-zinc-300">
                    Обязательно
                  </span>
                </div>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-snug">
                  Обеспечивают базовую работу сайта, безопасность и сохранение сессии.
                </p>
              </div>
              <Switch checked={true} disabled className="opacity-70 cursor-not-allowed mt-0.5" />
            </div>

            {/* Категория 2: Яндекс Метрика */}
            <div className="flex items-start justify-between gap-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/50 p-3 border border-zinc-200/60 dark:border-zinc-800">
              <div className="space-y-0.5">
                <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  Яндекс Метрика
                </span>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-snug">
                  Сбор обезличенной статистики посещаемости для улучшения сайта в соответствии с 152-ФЗ РФ.
                </p>
              </div>
              <Switch
                checked={analyticsEnabled}
                onCheckedChange={setAnalyticsEnabled}
                className="mt-0.5"
                aria-label="Включить Яндекс Метрику"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 pt-1 border-t border-zinc-200 dark:border-zinc-800">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsSettingsOpen(false)}
              className="h-8 text-xs font-medium flex-1 border-zinc-200 dark:border-zinc-750"
            >
              Отмена
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleSavePreferences}
              className="h-8 text-xs font-semibold flex-1 bg-gradient-to-br from-[#2563eb] to-[#1d4ed8] hover:from-[#1d4ed8] hover:to-[#1e40af] text-white shadow-sm border-0 transition-all cursor-pointer"
            >
              Сохранить выбор
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};
