export function apiErrorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);

  const status = Number(error.status || error.statusCode || 500);
  if (status >= 500) console.error('Необработанная ошибка API:', error);

  const message = status === 413
    ? 'Запрос превышает допустимый размер'
    : status === 400
    ? 'Некорректный JSON-запрос'
    : status >= 500
      ? 'Внутренняя ошибка сервера'
      : error.message;

  return res.status(status).json({ error: message });
}
