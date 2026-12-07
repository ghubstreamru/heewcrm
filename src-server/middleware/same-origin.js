const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

// OAuth/OIDC and server-to-server token/HMAC-authenticated endpoints are
// inherently cross-origin and not authenticated by session cookies.
// CSRF protection via Origin check does not apply here.
const CROSS_ORIGIN_EXEMPT = new Set([
  '/api/oauth/token',
  '/api/oauth/revoke',
  '/api/oauth/userinfo',
]);

const CROSS_ORIGIN_EXEMPT_PREFIXES = [
  '/api/v1/',
  '/api/telephony/mango/webhook/',
  '/api/workflow-hooks/',
];

export function createSameOriginMiddleware({ isProduction }) {
  return (req, res, next) => {
    if (!isProduction || !STATE_CHANGING_METHODS.has(req.method)) return next();
    if (
      CROSS_ORIGIN_EXEMPT.has(req.path) ||
      CROSS_ORIGIN_EXEMPT_PREFIXES.some((prefix) => req.path.startsWith(prefix))
    ) {
      return next();
    }

    const sourceHeader = req.headers.origin || req.headers.referer;
    if (!sourceHeader) {
      return res.status(403).json({ error: 'Отсутствует заголовок источника запроса' });
    }

    const expectedHost = String(req.get('host') || '').split(',')[0].trim();

    try {
      if (new URL(sourceHeader).host !== expectedHost) {
        return res.status(403).json({ error: 'Недопустимый источник запроса' });
      }
    } catch {
      return res.status(403).json({ error: 'Недопустимый источник запроса' });
    }

    return next();
  };
}
