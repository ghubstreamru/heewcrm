import { logger } from './logger.js';

let weeekConfig = {
  apiKey: process.env.HEEW_WEEEK_API_KEY || '',
  apiUrl: process.env.HEEW_WEEEK_API_URL || 'https://api.weeek.net/public/v1',
  projectId: process.env.HEEW_WEEEK_PROJECT_ID || '1',
  boardId: process.env.HEEW_WEEEK_BOARD_ID || '1',
  boardColumnId: process.env.HEEW_WEEEK_BOARD_COLUMN_ID || '4',
  emergencyColumnId: process.env.HEEW_WEEEK_EMERGENCY_COLUMN_ID || '4',
  postMortemColumnId: process.env.HEEW_WEEEK_POSTMORTEM_COLUMN_ID || '5',
  autoPostMortem: true,
  autoCriticalTask: true,
};

function formatWeeekDate(val) {
  if (!val) {
    const now = new Date();
    const d = String(now.getDate()).padStart(2, '0');
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const y = now.getFullYear();
    return `${d}.${m}.${y}`;
  }
  if (val instanceof Date) {
    const d = String(val.getDate()).padStart(2, '0');
    const m = String(val.getMonth() + 1).padStart(2, '0');
    const y = val.getFullYear();
    return `${d}.${m}.${y}`;
  }
  if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val)) {
    const [y, m, d] = val.split('-');
    return `${d}.${m}.${y}`;
  }
  return String(val);
}

/**
 * Инициализация конфигурации WEEEK из БД
 */
export async function initializeWeeekConfig(db) {
  try {
    await db.run(`
      CREATE TABLE IF NOT EXISTS platform_settings (
        key TEXT PRIMARY KEY,
        value TEXT,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);

    const rows = await db.all(
      `SELECT key, value FROM platform_settings WHERE key IN (
        'weeek_api_key', 'weeek_api_url', 'weeek_project_id',
        'weeek_board_id', 'weeek_board_column_id',
        'weeek_emergency_column_id', 'weeek_postmortem_column_id',
        'weeek_auto_postmortem', 'weeek_auto_critical_task'
      )`
    );

    for (const r of rows) {
      if (r.key === 'weeek_api_key') weeekConfig.apiKey = r.value || weeekConfig.apiKey;
      if (r.key === 'weeek_api_url') weeekConfig.apiUrl = r.value || weeekConfig.apiUrl;
      if (r.key === 'weeek_project_id') weeekConfig.projectId = r.value || '1';
      if (r.key === 'weeek_board_id') weeekConfig.boardId = r.value || '1';
      if (r.key === 'weeek_board_column_id') weeekConfig.boardColumnId = r.value || '4';
      if (r.key === 'weeek_emergency_column_id') weeekConfig.emergencyColumnId = r.value || '4';
      if (r.key === 'weeek_postmortem_column_id') weeekConfig.postMortemColumnId = r.value || '5';
      if (r.key === 'weeek_auto_postmortem') weeekConfig.autoPostMortem = r.value !== '0';
      if (r.key === 'weeek_auto_critical_task') weeekConfig.autoCriticalTask = r.value !== '0';
    }
  } catch (err) {
    logger.error(`[WEEEK Init Error]: ${err.message}`);
  }
}

/**
 * Получение текущей конфигурации WEEEK
 */
export function getWeeekConfig() {
  const maskedKey = weeekConfig.apiKey
    ? `${weeekConfig.apiKey.slice(0, 8)}...${weeekConfig.apiKey.slice(-4)}`
    : '';

  return {
    configured: Boolean(weeekConfig.apiKey),
    apiKey: maskedKey,
    apiUrl: weeekConfig.apiUrl,
    projectId: weeekConfig.projectId,
    boardId: weeekConfig.boardId,
    boardColumnId: weeekConfig.boardColumnId,
    emergencyColumnId: weeekConfig.emergencyColumnId,
    postMortemColumnId: weeekConfig.postMortemColumnId,
    autoPostMortem: weeekConfig.autoPostMortem,
    autoCriticalTask: weeekConfig.autoCriticalTask,
  };
}

/**
 * Сохранение конфигурации WEEEK в БД
 */
export async function saveWeeekConfig(db, config) {
  try {
    await db.run(`
      CREATE TABLE IF NOT EXISTS platform_settings (
        key TEXT PRIMARY KEY,
        value TEXT,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
  } catch {}

  const effectiveApiKey = config.apiKey && !config.apiKey.includes('...')
    ? config.apiKey.trim()
    : weeekConfig.apiKey;

  const updates = [
    { key: 'weeek_api_key', value: effectiveApiKey },
    { key: 'weeek_api_url', value: (config.apiUrl || 'https://api.weeek.net/public/v1').trim() },
    { key: 'weeek_project_id', value: String(config.projectId || '1').trim() },
    { key: 'weeek_board_id', value: String(config.boardId || '1').trim() },
    { key: 'weeek_board_column_id', value: String(config.boardColumnId || '4').trim() },
    { key: 'weeek_emergency_column_id', value: String(config.emergencyColumnId || '4').trim() },
    { key: 'weeek_postmortem_column_id', value: String(config.postMortemColumnId || '5').trim() },
    { key: 'weeek_auto_postmortem', value: config.autoPostMortem ? '1' : '0' },
    { key: 'weeek_auto_critical_task', value: config.autoCriticalTask ? '1' : '0' },
  ];

  for (const u of updates) {
    await db.run(
      `INSERT INTO platform_settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`,
      [u.key, u.value]
    );
  }

  weeekConfig.apiKey = effectiveApiKey;
  weeekConfig.apiUrl = (config.apiUrl || 'https://api.weeek.net/public/v1').trim();
  weeekConfig.projectId = String(config.projectId || '1').trim();
  weeekConfig.boardId = String(config.boardId || '1').trim();
  weeekConfig.boardColumnId = String(config.boardColumnId || '4').trim();
  weeekConfig.emergencyColumnId = String(config.emergencyColumnId || '4').trim();
  weeekConfig.postMortemColumnId = String(config.postMortemColumnId || '5').trim();
  weeekConfig.autoPostMortem = Boolean(config.autoPostMortem);
  weeekConfig.autoCriticalTask = Boolean(config.autoCriticalTask);

  logger.info('[WEEEK Config] Настройки интеграции WEEEK обновлены');
  return getWeeekConfig();
}

/**
 * Базовый HTTP-клиент для вызова WEEEK REST API v1
 */
async function callWeeekApi(endpoint, options = {}) {
  if (!weeekConfig.apiKey) {
    throw new Error('WEEEK API Token не настроен');
  }

  const base = weeekConfig.apiUrl.replace(/\/+$/, '');
  const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  const url = `${base}${cleanEndpoint}`;

  const res = await fetch(url, {
    method: options.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${weeekConfig.apiKey}`,
      ...options.headers,
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errorMsg = data.message || (data.errors ? JSON.stringify(data.errors) : null) || data.error || `HTTP ${res.status}`;
    throw new Error(`WEEEK API Error [${endpoint}]: ${errorMsg}`);
  }

  return data;
}

/**
 * Получение списка проектов WEEEK
 */
export async function getWeeekProjects() {
  try {
    const data = await callWeeekApi('/tm/projects');
    return data.projects || data.result || data || [];
  } catch (err) {
    logger.warn(`[WEEEK Projects Error]: ${err.message}`);
    return [];
  }
}

/**
 * Получение списка колонок доски WEEEK
 */
export async function getWeeekBoardColumns(boardId) {
  try {
    const data = await callWeeekApi(`/tm/board-columns?boardId=${boardId || weeekConfig.boardId || 1}`);
    return data.boardColumns || data.result || [];
  } catch (err) {
    logger.warn(`[WEEEK Columns Error]: ${err.message}`);
    return [];
  }
}

/**
 * Создание задачи в WEEEK (POST /public/v1/tm/tasks)
 */
export async function createWeeekTask({
  title,
  description,
  day = null,
  projectId = null,
  boardId = null,
  boardColumnId = null,
  tags = ['#sre', '#heew_crm'],
  checklist = [],
}) {
  const targetProjectId = projectId || weeekConfig.projectId;
  const targetBoardId = boardId || weeekConfig.boardId;
  const targetBoardColumnId = boardColumnId || weeekConfig.boardColumnId;

  const locations = [];
  if (targetProjectId) {
    const loc = { projectId: Number(targetProjectId) };
    if (targetBoardId) loc.boardId = Number(targetBoardId);
    if (targetBoardColumnId) loc.boardColumnId = Number(targetBoardColumnId);
    locations.push(loc);
  }

  // Добавляем текстовый чек-лист в тело задачи
  let fullDescription = description || '';
  if (Array.isArray(checklist) && checklist.length > 0) {
    fullDescription += '\n\nЧЕК-ЛИСТ КАЧЕСТВА И ДОРАБОТОК:\n' + checklist.map((c) => `- [ ] ${c}`).join('\n');
  }

  const payload = {
    title,
    description: fullDescription,
    day: formatWeeekDate(day),
  };

  if (locations.length > 0) {
    payload.locations = locations;
  }

  if (Array.isArray(tags) && tags.length > 0) {
    payload.tags = tags;
  }

  const resData = await callWeeekApi('/tm/tasks', {
    method: 'POST',
    body: payload,
  });

  const task = resData.task || resData.result || resData;
  const taskId = task.id || task;

  logger.info(`[WEEEK Task Created] Задача #${taskId}: ${title}`);
  return {
    taskId,
    title,
    success: true,
  };
}

/**
 * Создание задачи SRE-Постмортема при закрытии инцидента
 */
export async function createPostMortemTask(incident, resolution = {}) {
  if (!weeekConfig.apiKey || !weeekConfig.autoPostMortem) return null;

  const durationSec = Math.round((resolution.durationMs || 0) / 1000);
  const title = `[SRE-POSTMORTEM] #${incident.incident_id || incident.id}: ${incident.title}`;

  const description = [
    `ОТЧЕТ ПОСТМОРТЕМА SRE / HEEW CRM`,
    `==================================================`,
    `Инцидент: #${incident.incident_id || incident.id} — ${incident.title}`,
    `Критичность: ${String(incident.severity || 'warning').toUpperCase()}`,
    `Масштаб: ${incident.clinic_id ? `Клиника ID ${incident.clinic_id}` : 'Глобальный (Все клиенты)'}`,
    `Локализация сбоя: ${incident.route || 'N/A'} (${incident.file_location || 'N/A'})`,
    `Время устранения (MTTR): ${durationSec} сек`,
    `Инженер/Оператор: ${resolution.resolvedBy || 'System Admin'}`,
    '',
    `ПЕРВОПРИЧИНА (ROOT CAUSE):`,
    resolution.postMortemNotes || incident.root_cause || 'Проблема устранена в источнике.',
    '',
    `ПРИМЕНЕННОЕ РЕШЕНИЕ В МОМЕНТЕ:`,
    incident.effective_auto_heal_action || 'Ручная стабилизация и изоляция AST.',
    '',
    `ССЫЛКА НА ИНЦИДЕНТ В CRM:`,
    `http://crm.localhost/backoffice2?tab=incidents&id=${incident.incident_id || incident.id}`,
    `==================================================`,
    `Задача создана автоматически Control Plane Heew CRM.`,
  ].join('\n');

  const checklist = [
    'Написать регрессионный E2E/Unit тест на упавший сценарий',
    'Провести код-ревью смежных модулей',
    'Внести дополнения в валидатор AST / гардрейлы системы',
    'Обновить базу знаний (Wiki) и регламенты дежурств',
  ];

  // Дедлайн постмортема — 3 рабочих дня
  const deadlineDate = new Date();
  deadlineDate.setDate(deadlineDate.getDate() + 3);

  return await createWeeekTask({
    title,
    description,
    day: deadlineDate,
    boardColumnId: weeekConfig.postMortemColumnId || '5',
    tags: ['#sre', '#postmortem', '#heew_crm', incident.severity === 'critical' ? '#critical' : '#incident'],
    checklist,
  });
}

/**
 * Создание экстренной задачи при неразрешенном критическом инциденте
 */
export async function createEmergencyIncidentTask(incident) {
  if (!weeekConfig.apiKey || !weeekConfig.autoCriticalTask) return null;

  const title = `[CRITICAL-SRE] Срочное реагирование: #${incident.incident_id || incident.id} ${incident.title}`;

  const description = [
    `ВНИМАНИЕ! КРИТИЧЕСКИЙ СБОЙ ТРЕБУЕТ РЕАГИРОВАНИЯ`,
    `==================================================`,
    `Инцидент: #${incident.incident_id || incident.id} — ${incident.title}`,
    `Локализация: ${incident.route || 'N/A'} (${incident.file_location || 'N/A'})`,
    `Первопричина: ${incident.root_cause || 'Требуется диагностика'}`,
    `Целевое действие: ${incident.action_required || 'Открыть инцидент и применить меры скорой помощи'}`,
    '',
    `ОТКРЫТЬ КАРТОЧКУ В BACKOFFICE:`,
    `http://crm.localhost/backoffice2?tab=incidents&id=${incident.incident_id || incident.id}`,
    `==================================================`,
  ].join('\n');

  return await createWeeekTask({
    title,
    description,
    day: new Date(),
    boardColumnId: weeekConfig.emergencyColumnId || '4',
    tags: ['#CRITICAL_SRE', '#emergency', '#heew_crm'],
    checklist: [
      'Подтвердить открытие инцидента (Acknowledge) в Backoffice',
      'Применить Фазу 1: Скорая помощь (Targeted Mitigation / Safe Mode)',
      'Устранить первопричину в источнике (Root Fix)',
    ],
  });
}

/**
 * Тестовая отправка диагностической задачи в WEEEK
 */
export async function testWeeekConnection() {
  const title = `[TEST-SRE] Проверка интеграции Heew CRM с WEEEK`;
  const description = [
    `ТЕСТОВОЕ ОПОВЕЩЕНИЕ ИНТЕГРАЦИИ SRE И WEEEK`,
    `==================================================`,
    `Данная задача создана платформой Heew CRM для проверки корректности API-ключа.`,
    `Время проверки: ${new Date().toLocaleTimeString('ru-RU')} МСК`,
    `Статус: Интеграция задач и постмортемов успешно настроена.`,
    `==================================================`,
  ].join('\n');

  return await createWeeekTask({
    title,
    description,
    tags: ['#test', '#sre', '#heew_crm'],
    checklist: [
      'Проверить отображение задачи в проекте WEEEK',
      'Удалить или завершить данную тестовую задачу',
    ],
  });
}
