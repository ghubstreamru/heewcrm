export interface CookieConsentPreferences {
  necessary: boolean;
  analytics: boolean;
  timestamp: string;
  version: number;
}

const STORAGE_KEY = 'heew_cookie_consent_v1';
const CURRENT_VERSION = 1;

export const OPEN_SETTINGS_EVENT = 'heew-open-cookie-settings';
export const CONSENT_UPDATED_EVENT = 'heew-cookie-consent-updated';

/**
 * Получить сохраненные настройки согласия пользователя из localStorage.
 */
export function getCookieConsent(): CookieConsentPreferences | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CookieConsentPreferences;
    if (parsed && typeof parsed === 'object' && parsed.version === CURRENT_VERSION) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Сохранить выбор пользователя в localStorage и оповестить подписчиков.
 */
export function saveCookieConsent(analytics: boolean): CookieConsentPreferences {
  const prefs: CookieConsentPreferences = {
    necessary: true,
    analytics: Boolean(analytics),
    timestamp: new Date().toISOString(),
    version: CURRENT_VERSION,
  };

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // Игнорируем ошибки квоты localStorage в приватных режимах
    }

    window.dispatchEvent(
      new CustomEvent<CookieConsentPreferences>(CONSENT_UPDATED_EVENT, { detail: prefs })
    );

    // Если согласие на аналитику дано, автоматически пробуем запустить Яндекс.Метрику
    if (prefs.analytics) {
      initYandexMetrika();
    }
  }

  return prefs;
}

/**
 * Проверить, выдано ли согласие на аналитические cookie (Яндекс.Метрика).
 */
export function hasAnalyticsConsent(): boolean {
  const prefs = getCookieConsent();
  return Boolean(prefs?.analytics);
}

/**
 * Открыть всплывающее окно настроек cookie (для вызова из футера и ссылок).
 */
export function openCookieSettings(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OPEN_SETTINGS_EVENT));
  }
}

declare global {
  interface Window {
    ym?: ((...args: unknown[]) => void) & { a?: unknown[]; l?: number };
    __heew_ym_initialized?: boolean;
  }
}

/**
 * Безопасная инициализация счетчика Яндекс.Метрики.
 * Запускается только при наличии явного согласия пользователя (152-ФЗ РФ).
 * @param counterId ID счетчика Яндекс.Метрики (если не передан, берется из import.meta.env.VITE_YANDEX_METRIKA_ID)
 */
export function initYandexMetrika(counterId?: string | number): void {
  if (typeof window === 'undefined') return;

  // Проверяем согласие пользователя
  if (!hasAnalyticsConsent()) {
    return;
  }

  const id = counterId || (import.meta.env ? (import.meta.env.VITE_YANDEX_METRIKA_ID as string) : undefined);
  if (!id) {
    // Счетчик еще не настроен — логика готова к моменту добавления ID
    return;
  }

  if (window.__heew_ym_initialized) {
    return;
  }
  window.__heew_ym_initialized = true;

  // Официальный загрузчик Яндекс.Метрики
  (function (m: Window, e: Document, t: string, r: string, i: 'ym') {
    m[i] =
      m[i] ||
      function () {
        // eslint-disable-next-line prefer-rest-params
        ((m[i]!.a = m[i]!.a || []) as unknown[]).push(arguments);
      };
    m[i]!.l = 1 * new Date().getTime();

    for (let j = 0; j < e.scripts.length; j++) {
      if (e.scripts[j].src === r) {
        return;
      }
    }

    const k = e.createElement(t) as HTMLScriptElement;
    const a = e.getElementsByTagName(t)[0];
    k.async = true;
    k.src = r;
    if (a && a.parentNode) {
      a.parentNode.insertBefore(k, a);
    } else {
      e.head.appendChild(k);
    }
  })(window, document, 'script', 'https://mc.yandex.ru/metrika/tag.js', 'ym');

  const numericId = Number(id);
  if (window.ym) {
    window.ym(numericId || id, 'init', {
      clickmap: true,
      trackLinks: true,
      accurateTrackBounce: true,
      webvisor: true,
    });
  }
}
