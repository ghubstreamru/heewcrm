const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

// OAuth/OIDC token-endpoint calls are inherently cross-origin (the resource
// server contacts the IdP) and are authenticated by client credentials, not by
// the session cookie. CSRF protection via Origin check does not apply here.
const CROSS_ORIGIN_EXEMPT = new Set([
  '/api/oauth/token',
  '/api/oauth/revoke',
]);

export function createSameOriginMiddleware({ isProduction }) {
  return (req, res, next) => {
    if (!isProduction || !STATE_CHANGING_METHODS.has(req.method)) return next();
    if (CROSS_ORIGIN_EXEMPT.has(req.path)) return next();

    const origin = req.headers.origin;
    if (!origin) return next();

    const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
      .split(',')[0]
      .trim();

    try {
      if (new URL(origin).host !== expectedHost) {
        return res.status(403).json({ error: 'Недопустимый источник запроса' });
      }
    } catch {
      return res.status(403).json({ error: 'Недопустимый источник запроса' });
    }

    return next();
  };
}
