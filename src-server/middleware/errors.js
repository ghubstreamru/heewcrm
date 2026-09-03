export function apiErrorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);

  let status = Number(error.status || error.statusCode || 0);
  let message = error.message;
  let code = error.code;

  if (error.code === 'SQLITE_CONSTRAINT' || error.name === 'SqliteError') {
    const rawMsg = String(error.message || '');
    if (rawMsg.includes('UNIQUE constraint failed')) {
      status = 409;
      code = code || 'unique_conflict';
      message = 'Запись с такими уникальными данными уже существует';
    } else if (rawMsg.includes('FOREIGN KEY constraint failed')) {
      status = 400;
      code = code || 'foreign_key_violation';
      message = 'Связанная запись не найдена или используется в других объектах';
    } else if (rawMsg.includes('CHECK constraint failed')) {
      status = 400;
      code = code || 'check_violation';
      message = 'Значение не удовлетворяет условиям валидации данных';
    } else if (rawMsg.includes('NOT NULL constraint failed')) {
      status = 400;
      code = code || 'not_null_violation';
      message = 'Обязательное поле не заполнено';
    } else {
      status = 400;
      code = code || 'constraint_failed';
      message = 'Нарушено ограничение целостности данных';
    }
  }

  if (!status) status = 500;
  if (status >= 500) console.error('Необработанная ошибка API:', error);

  const isJsonSyntaxError = error.type === 'entity.parse.failed' ||
    (error instanceof SyntaxError && 'body' in error) ||
    (error.name === 'SyntaxError' && String(error.message || '').includes('JSON'));

  const userFacingMessage = status === 413
    ? 'Запрос превышает допустимый размер'
    : isJsonSyntaxError
    ? 'Некорректный JSON-запрос'
    : status >= 500
      ? 'Внутренняя ошибка сервера'
      : (message || 'Некорректный запрос');

  return res.status(status).json({ error: userFacingMessage, code });
}

