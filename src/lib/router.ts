/**
 * Декларативный роутер платформы Heew (Industry Standard Pattern Matching)
 * Поддерживает точные маршруты ('/pricing'), сегментные маски ('/docs/*') и wildcard ('*').
 */

export const normalizePath = (p: string): string => p.replace(/\/+$/, '') || '/';

export function matchRoute(pattern: string, path: string): boolean {
  if (pattern === '*') return true;
  const p = normalizePath(path);
  const pat = normalizePath(pattern);

  if (pat.endsWith('/*')) {
    const base = pat.slice(0, -2);
    return p === base || p.startsWith(base + '/');
  }

  return p === pat;
}

export const APP_ROUTES = [
  '/',
  '/dashboard',
  '/login',
  '/pricing',
  '/comparison',
  '/about',
  '/features',
  '/backoffice2',
  '/backoffice2/*',
  '/workday',
  '/appointments',
  '/appointments/*',
  '/reception',
  '/reception/*',
  '/clients',
  '/clients/*',
  '/pets',
  '/pets/*',
  '/medical-records',
  '/medical-records/*',
  '/tasks',
  '/billing',
  '/billing/*',
  '/inventory',
  '/inventory/*',
  '/hospital',
  '/hospital/*',
  '/laboratory',
  '/telephony',
  '/vaccinations',
  '/profile',
  '/settings',
  '/settings/*',
  '/reports',
  '/support',
  '/client-operations',
  '/unisender-reports',
  '/ai',
  '/custom-objects',
  '/custom-objects/*',
  '/objects/*',
  '/documents',
  '/docs',
  '/docs/*',
  '/status',
  '/status/*',
  '/partner',
  '/partner/*',
  '/portal/activate',
  '/portal/activate/*',
  '/client-portal',
  '/client-portal/*',
] as const;

export function isKnownPath(pathname: string): boolean {
  return APP_ROUTES.some((pattern) => matchRoute(pattern, pathname));
}
