import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sqlite3 from 'sqlite3';
import { open } from 'sqlite';

async function seedDoctorData() {
  console.log('--- Подготовка репрезентативных данных рабочего дня врача ---');
  const db = await open({ filename: 'database.sqlite', driver: sqlite3.Database });

  const doctorMem = await db.get(
    `SELECT m.id as mem_id, a.id as acc_id, a.name, m.clinic_id 
     FROM memberships m 
     JOIN accounts a ON a.id = m.account_id 
     WHERE a.email = 'anna@ibolit.ru'`
  );
  if (!doctorMem) throw new Error('Врач anna@ibolit.ru не найден');

  const branch = await db.get(`SELECT id, name FROM clinic_branches WHERE subdomain = 'myclinic' AND is_primary = 1`)
    || await db.get(`SELECT id, name FROM clinic_branches WHERE subdomain = 'myclinic' LIMIT 1`);
  const branchId = branch?.id || 1;

  // Находим реальных уникальных клиентов и питомцев
  const pairs = await db.all(`
    SELECT c.id as client_id, c.full_name as client_name, p.id as pet_id, p.alias as pet_name, p.type as pet_type
    FROM clients c
    JOIN pets p ON p.client_id = c.id
    WHERE c.clinic_id = ? AND c.full_name != ''
    GROUP BY c.full_name
    ORDER BY c.id
  `, [doctorMem.clinic_id]);

  console.log(`Найдено уникальных пар клиент-питомец: ${pairs.length}`);

  // Очищаем старые приемы Анны за сегодняшнюю дату
  await db.run(`
    DELETE FROM clinic_appointments 
    WHERE doctor_membership_id = ? 
      AND datetime(appointment_at) >= datetime('2026-09-05 21:00:00')
      AND datetime(appointment_at) < datetime('2026-09-06 21:00:00')
  `, [doctorMem.mem_id]);

  const appts = [
    {
      pair: pairs.find(p => p.pet_name === 'Рекс') || pairs[0],
      timeUtc: '2026-09-06 06:00:00', // 09:00 MSK
      status: 'completed',
      duration: 40,
      reason: 'Плановая комплексная вакцинация Nobivac DHPPI + Lepto',
      room: 'Кабинет терапии 1',
    },
    {
      pair: pairs.find(p => p.pet_name === 'Арчи') || pairs[1],
      timeUtc: '2026-09-06 07:30:00', // 10:30 MSK
      status: 'completed',
      duration: 30,
      reason: 'Осмотр после антибиотикотерапии, контрольный забор крови',
      room: 'Кабинет терапии 1',
    },
    {
      pair: pairs.find(p => p.pet_name === 'Барсик') || pairs[2],
      timeUtc: '2026-09-06 09:00:00', // 12:00 MSK
      status: 'in_progress',
      duration: 45,
      reason: 'Первичный приём: периодическая рвота, отказ от корма',
      room: 'Кабинет терапии 1',
    },
    {
      pair: pairs.find(p => p.pet_name === 'Роджер') || pairs[3],
      timeUtc: '2026-09-06 10:30:00', // 13:30 MSK
      status: 'arrived',
      duration: 30,
      reason: 'Осмотр ротовой полости и коррекция длины резцов',
      room: 'Кабинет терапии 1',
    },
    {
      pair: pairs.find(p => p.pet_name === 'Майло') || pairs[4],
      timeUtc: '2026-09-06 12:00:00', // 15:00 MSK
      status: 'planned',
      duration: 45,
      reason: 'Профилактический чек-ап пожилой собаки и ЭКГ',
      room: 'Кабинет терапии 1',
    },
    {
      pair: pairs.find(p => p.pet_name === 'Локи') || pairs[5],
      timeUtc: '2026-09-06 14:00:00', // 17:00 MSK
      status: 'planned',
      duration: 30,
      reason: 'Дерматологический соскоб, зуд в области ушных раковин',
      room: 'Кабинет терапии 1',
    },
    {
      pair: pairs.find(p => p.pet_name === 'Бадди') || pairs[6],
      timeUtc: '2026-09-06 15:30:00', // 18:30 MSK
      status: 'planned',
      duration: 30,
      reason: 'Консультация по результатам УЗИ брюшной полости',
      room: 'Кабинет терапии 1',
    },
  ];

  for (const item of appts) {
    await db.run(`
      INSERT INTO clinic_appointments (
        subdomain, clinic_id, client_id, canonical_client_id, pet_id,
        doctor_membership_id, doctor_name, client_name, pet_name,
        appointment_at, status, duration_minutes, reason, room, channel, amount
      ) VALUES (
        'myclinic', ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?, ?, 'phone', 2500
      )
    `, [
      branchId, item.pair.client_id, item.pair.client_id, item.pair.pet_id,
      doctorMem.mem_id, doctorMem.name, item.pair.client_name, item.pair.pet_name,
      item.timeUtc, item.status, item.duration, item.reason, item.room
    ]);
  }

  // Очищаем и создаем черновики медицинских карт
  await db.run(`DELETE FROM medical_records WHERE clinic_id = ? AND author_account_id = ? AND status = 'draft'`, [doctorMem.clinic_id, doctorMem.acc_id]);

  const barsikPair = pairs.find(p => p.pet_name === 'Барсик') || pairs[0];
  const rodgerPair = pairs.find(p => p.pet_name === 'Роджер') || pairs[1];
  const archiePair = pairs.find(p => p.pet_name === 'Арчи') || pairs[2];
  const buddyPair = pairs.find(p => p.pet_name === 'Бадди') || pairs[3];
  
  await db.run(`
    INSERT INTO medical_records (
      clinic_id, client_id, pet_id, doctor_name, complaint, diagnosis, description, status, author_account_id, updated_at
    ) VALUES (
      ?, ?, ?, ?,
      'Вялость, периодическая рвота после сухого корма в течение 2 дней',
      'Острый гастрит алиментарного генеза (ICD-Vet K29.0). Назначена гастропротективная терапия.',
      'Первичный осмотр: пальпация брюшной стенки умеренно болезненна в эпигастрии.',
      'draft', ?, datetime('now', '-25 minutes')
    )
  `, [doctorMem.clinic_id, barsikPair.client_id, barsikPair.pet_id, doctorMem.name, doctorMem.acc_id]);

  await db.run(`
    INSERT INTO medical_records (
      clinic_id, client_id, pet_id, doctor_name, complaint, diagnosis, description, status, author_account_id, updated_at
    ) VALUES (
      ?, ?, ?, ?,
      'Затрудненный прием твердой пищи, слюнотечение',
      'Малокклюзия резцов 2 степени. Проведена механическая коррекция длины зубов.',
      'Осмотр ротовой полости кролика: крючки на молярах отсутствуют.',
      'draft', ?, datetime('now', '-90 minutes')
    )
  `, [doctorMem.clinic_id, rodgerPair.client_id, rodgerPair.pet_id, doctorMem.name, doctorMem.acc_id]);

  // Очищаем и создаем задачи врача
  await db.run(`DELETE FROM clinic_tasks WHERE clinic_id = ? AND assignee_membership_id = ? AND status IN ('new', 'in_progress')`, [doctorMem.clinic_id, doctorMem.mem_id]);

  await db.run(`
    INSERT INTO clinic_tasks (
      clinic_id, task_type, title, description, priority, status, assignee_membership_id, due_at, client_id, pet_id
    ) VALUES (
      ?, 'call',
      'Контрольный звонок Марии Орловой: динамика состояния Барсика после капельницы',
      'Уточнить сохранение аппетита и частоту рвоты',
      'high', 'in_progress', ?, datetime('2026-09-06 13:00:00'), ?, ?
    )
  `, [doctorMem.clinic_id, doctorMem.mem_id, barsikPair.client_id, barsikPair.pet_id]);

  await db.run(`
    INSERT INTO clinic_tasks (
      clinic_id, task_type, title, description, priority, status, assignee_membership_id, due_at, client_id, pet_id
    ) VALUES (
      ?, 'task',
      'Проверить результаты биохимического анализа крови собаки Арчи',
      'Оценить печеночные маркеры АЛТ/АСТ и креатинин',
      'normal', 'new', ?, datetime('2026-09-06 14:30:00'), ?, ?
    )
  `, [doctorMem.clinic_id, doctorMem.mem_id, archiePair.client_id, archiePair.pet_id]);

  await db.run(`
    INSERT INTO clinic_tasks (
      clinic_id, task_type, title, description, priority, status, assignee_membership_id, due_at, client_id, pet_id
    ) VALUES (
      ?, 'task',
      'Оформить выписку из стационара для собаки Бадди',
      'Подготовить протокол выписки и лист домашнего ухода',
      'normal', 'new', ?, datetime('2026-09-06 16:00:00'), ?, ?
    )
  `, [doctorMem.clinic_id, doctorMem.mem_id, buddyPair.client_id, buddyPair.pet_id]);

  await db.close();
  console.log('✅ Данные рабочего дня успешно обновлены!');
}

async function loginAndGetCookie(identifier, password) {
  const loginRes = await fetch('http://127.0.0.1:5000/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier, password }),
  });
  const rawCookie = loginRes.headers.get('set-cookie');
  if (!rawCookie) throw new Error('No cookie returned from login for ' + identifier);
  const cookieMatch = rawCookie.match(/^([^=]+)=([^;]+)/);
  return { name: cookieMatch[1], value: cookieMatch[2] };
}

async function capture() {
  await seedDoctorData();

  console.log('1. Авторизация врача anna@ibolit.ru...');
  const doctorCookie = await loginAndGetCookie('anna@ibolit.ru', 'doctor123');

  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'edge-doctor-fresh-'));
  const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  const port = 9399;
  const edge = spawn(edgePath, [
    '--headless=new',
    '--remote-debugging-port=' + port,
    '--user-data-dir=' + tmpDir,
    '--window-size=1600,1000',
    'about:blank',
  ]);

  try {
    let wsUrl = '';
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 150));
      try {
        const vRes = await fetch('http://127.0.0.1:' + port + '/json/version');
        const vData = await vRes.json();
        wsUrl = vData.webSocketDebuggerUrl;
        if (wsUrl) break;
      } catch {}
    }
    if (!wsUrl) throw new Error('Не удалось подключиться к Edge CDP');

    const ws = new WebSocket(wsUrl);
    await new Promise((r) => (ws.onopen = r));

    let id = 1;
    const send = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const msgId = id++;
        const handler = (e) => {
          const data = JSON.parse(e.data);
          if (data.id === msgId) {
            ws.removeEventListener('message', handler);
            if (data.error) reject(data.error);
            else resolve(data.result);
          }
        };
        ws.addEventListener('message', handler);
        ws.send(JSON.stringify({ id: msgId, method, params }));
      });

    const targets = await send('Target.getTargets');
    const pageTarget = targets.targetInfos.find((t) => t.type === 'page');
    const pageWs = new WebSocket('ws://127.0.0.1:' + port + '/devtools/page/' + pageTarget.targetId);
    await new Promise((r) => (pageWs.onopen = r));

    let pId = 1;
    const sendPage = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const msgId = pId++;
        const handler = (e) => {
          const data = JSON.parse(e.data);
          if (data.id === msgId) {
            pageWs.removeEventListener('message', handler);
            if (data.error) reject(data.error);
            else resolve(data.result);
          }
        };
        pageWs.addEventListener('message', handler);
        pageWs.send(JSON.stringify({ id: msgId, method, params }));
      });

    await sendPage('Network.enable');
    await sendPage('Page.enable');
    await sendPage('Runtime.enable');

    const width = 1440;
    const height = 900;
    const dpr = 2;

    await sendPage('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: dpr,
      mobile: false,
    });

    await sendPage('Emulation.setFocusEmulationEnabled', { enabled: true });

    await sendPage('Network.clearBrowserCookies');
    await sendPage('Network.setCookie', {
      name: doctorCookie.name,
      value: doctorCookie.value,
      url: 'http://localhost:5173/',
    });

    console.log('2. Навигация на http://localhost:5173/ ...');
    await sendPage('Page.navigate', { url: 'http://localhost:5173/' });

    // Ждем исчезновения лоадера сессии
    for (let i = 0; i < 50; i++) {
      await new Promise((r) => setTimeout(r, 150));
      const res = await sendPage('Runtime.evaluate', {
        expression: 'Boolean(!document.body.innerText.includes("Проверяем сессию...") && document.querySelector("main, [role=main], header"))',
      });
      if (res?.result?.value) break;
    }

    // Ждем исчезновения лоадеров рабочего дня
    for (let i = 0; i < 50; i++) {
      await new Promise((r) => setTimeout(r, 150));
      const res = await sendPage('Runtime.evaluate', {
        expression: 'Boolean(!document.body.innerText.includes("Загрузка рабочего дня") && document.querySelector("h1"))',
      });
      if (res?.result?.value) break;
    }

    // Пауза для полной анимации графиков и шрифтов
    await new Promise((r) => setTimeout(r, 2500));

    console.log('3. Захват скриншота...');
    const shot = await sendPage('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: false,
    });

    const outPath = path.resolve('public/landing/02-doctor-workday.png');
    const buf = Buffer.from(shot.data, 'base64');
    await writeFile(outPath, buf);
    console.log(`✅ Скриншот успешно сохранен: ${outPath}`);

    ws.close();
    pageWs.close();
  } finally {
    edge.kill();
    await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

capture().catch((err) => {
  console.error('Ошибка:', err);
  process.exit(1);
});
