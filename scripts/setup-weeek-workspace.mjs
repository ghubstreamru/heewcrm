const API_TOKEN = process.env.HEEW_WEEEK_API_KEY || (() => { throw new Error('HEEW_WEEEK_API_KEY не задан'); })();
const BASE_URL = 'https://api.weeek.net/public/v1';

async function callApi(path, options = {}) {
  const url = `${BASE_URL}${path.startsWith('/') ? path : `/${path}`}`;
  console.log(`[${options.method || 'GET'}] ${url}`);
  const res = await fetch(url, {
    method: options.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${API_TOKEN}`,
      ...options.headers,
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text.slice(0, 300) };
  }

  console.log(`   HTTP ${res.status}:`, JSON.stringify(json, null, 2));
  return { status: res.status, ok: res.ok, data: json };
}

function formatDateDMY(date) {
  const d = String(date.getDate()).padStart(2, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const y = date.getFullYear();
  return `${d}.${m}.${y}`;
}

async function run() {
  const todayStr = formatDateDMY(new Date());
  console.log(`=== Создание задачи в WEEEK на доске 1 в колонке 4 с датой ${todayStr} ===`);
  const _taskRes = await callApi('/tm/tasks', {
    method: 'POST',
    body: {
      title: '[CRITICAL-SRE] Срочное реагирование: #INC-2026-0831-023 Тестовая авария',
      description: 'Отчет об инциденте в Control Plane Heew CRM\n\nЧЕК-ЛИСТ КАЧЕСТВА:\n- [ ] Провести первичную диагностику (Acknowledge)\n- [ ] Применить Targeted Mitigation\n- [ ] Устранить первопричину в источнике (Root Fix)',
      day: todayStr,
      locations: [
        {
          projectId: 1,
          boardId: 1,
          boardColumnId: 4,
        },
      ],
    },
  });
}

run().catch((err) => console.error('FATAL:', err));
