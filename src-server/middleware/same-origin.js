const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function createSameOriginMiddleware({ isProduction }) {
  return (req, res, next) => {
    if (!isProduction || !STATE_CHANGING_METHODS.has(req.method)) return next();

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
