import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, copyFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sqlite3 from 'sqlite3';
import { open } from 'sqlite';

const PORT = 5000;
const VITE_PORT = 5173;
const ORIGIN = `http://127.0.0.1:${PORT}`;

async function loginAndGetCookie(identifier, password) {
  const loginRes = await fetch(`${ORIGIN}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier, password }),
  });
  if (!loginRes.ok) {
    const txt = await loginRes.text();
    throw new Error(`Login failed for ${identifier}: ${loginRes.status} ${txt}`);
  }
  const rawCookie = loginRes.headers.get('set-cookie');
  if (!rawCookie) throw new Error('No cookie returned from login for ' + identifier);
  const cookieMatch = rawCookie.match(/^([^=]+)=([^;]+)/);
  return { name: cookieMatch[1], value: cookieMatch[2], raw: rawCookie.split(';')[0] };
}

async function seedReceptionCases() {
  console.log('--- Подготовка репрезентативных данных регистратуры ---');
  const db = await open({ filename: 'database.sqlite', driver: sqlite3.Database });

  const owner = await db.get("SELECT a.id, m.clinic_id FROM accounts a JOIN memberships m ON m.account_id=a.id WHERE a.email='owner@ibolit.ru'");
  const branch = await db.get("SELECT id, name FROM clinic_branches WHERE subdomain='myclinic' AND status='active' ORDER BY id ASC LIMIT 1");
  const branchId = branch?.id || 1;

  // Найдем клиентов и питомцев
  const maria = await db.get("SELECT id, full_name, phone FROM clients WHERE full_name='Мария Орлова' AND clinic_id=1");
  const petBarsik = await db.get("SELECT id, alias FROM pets WHERE alias='Барсик' AND clinic_id=1");

  const ivan = await db.get("SELECT id, full_name, phone FROM clients WHERE full_name='Иван Петров' AND clinic_id=1");
  const petRex = await db.get("SELECT id, alias FROM pets WHERE alias='Рекс' AND clinic_id=1");

  const elena = await db.get("SELECT id, full_name, phone FROM clients WHERE full_name='Елена Смирнова' AND clinic_id=1");
  const petArchie = await db.get("SELECT id, alias FROM pets WHERE alias='Арчи' AND clinic_id=1");

  const konstantin = await db.get("SELECT id, full_name, phone FROM clients WHERE full_name='Константин Лебедев' AND clinic_id=1");
  const petRodger = await db.get("SELECT id, alias FROM pets WHERE alias='Роджер' AND clinic_id=1");

  const dmitry = await db.get("SELECT id, full_name, phone FROM clients WHERE full_name='Дмитрий Морозов' AND clinic_id=1");
  const petBuddy = await db.get("SELECT id, alias FROM pets WHERE alias='Бадди' AND clinic_id=1");

  const olga = await db.get("SELECT id, full_name, phone FROM clients WHERE full_name='Ольга Соколова' AND clinic_id=1");
  const petMilo = await db.get("SELECT id, alias FROM pets WHERE alias='Майло' AND clinic_id=1");

  // Доктора
  const docAnna = await db.get("SELECT m.id FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE a.email='anna@ibolit.ru'");
  const docMorozov = await db.get("SELECT m.id FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE a.email='morozov@ibolit.ru'");
  const regMelnikova = await db.get("SELECT m.id FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE a.email='melnikova@ibolit.ru'");

  // Очистим старые тестовые кейсы регистратуры
  await db.run("DELETE FROM reception_case_events WHERE clinic_id=1");
  await db.run("DELETE FROM reception_cases WHERE clinic_id=1");

  const now = new Date();
  const minsAgo = (m) => new Date(now.getTime() - m * 60 * 1000).toISOString();
  const minsFuture = (m) => new Date(now.getTime() + m * 60 * 1000).toISOString();

  const cases = [
    {
      id: 'case-001-barsik',
      branchId,
      source: 'walk_in',
      status: 'waiting_room',
      priority: 95,
      contactName: maria?.full_name || 'Мария Орлова',
      phone: maria?.phone || '+7 (999) 111-22-33',
      petName: petBarsik?.alias || 'Барсик',
      clientId: maria?.id || null,
      petId: petBarsik?.id || null,
      reason: 'Острый приступ: непрекращающаяся рвота, вялость',
      complaint: 'Кот вялый со вчерашнего вечера, отказывается от воды и корма, утренняя рвота с пеной',
      assignedMembershipId: regMelnikova?.id || null,
      assignedDoctorId: docAnna?.id || null,
      arrivedAt: minsAgo(14),
      createdAt: minsAgo(15),
    },
    {
      id: 'case-002-rex',
      branchId,
      source: 'phone_manual',
      status: 'in_progress',
      priority: 85,
      contactName: ivan?.full_name || 'Иван Петров',
      phone: ivan?.phone || '+7 (999) 222-33-44',
      petName: petRex?.alias || 'Рекс',
      clientId: ivan?.id || null,
      petId: petRex?.id || null,
      reason: 'Оформление на плановую вакцинацию и чипирование',
      complaint: 'Необходим международный ветпаспорт и чип для поездки, вакцинация Nobivac',
      assignedMembershipId: regMelnikova?.id || null,
      assignedDoctorId: docMorozov?.id || null,
      claimedAt: minsAgo(8),
      createdAt: minsAgo(22),
    },
    {
      id: 'case-003-archie',
      branchId,
      source: 'walk_in',
      status: 'waiting_room',
      priority: 75,
      contactName: elena?.full_name || 'Елена Смирнова',
      phone: elena?.phone || '+7 (999) 333-44-11',
      petName: petArchie?.alias || 'Арчи',
      clientId: elena?.id || null,
      petId: petArchie?.id || null,
      reason: 'Контрольный осмотр после курса терапии, снятие швов',
      complaint: 'Шов чистый и сухой, собака активна, нужно подтвердить снятие повязки',
      assignedMembershipId: regMelnikova?.id || null,
      assignedDoctorId: docAnna?.id || null,
      arrivedAt: minsAgo(6),
      createdAt: minsAgo(8),
    },
    {
      id: 'case-004-rodger',
      branchId,
      source: 'mango',
      status: 'new',
      priority: 70,
      contactName: konstantin?.full_name || 'Константин Лебедев',
      phone: konstantin?.phone || '+7 (999) 444-55-22',
      petName: petRodger?.alias || 'Роджер',
      clientId: konstantin?.id || null,
      petId: petRodger?.id || null,
      reason: 'Входящий звонок: консультация ратолога, отказ от сена',
      complaint: 'Кролик перестал есть гранулы и сено 12 часов назад, снижена активность ЖКТ',
      assignedMembershipId: null,
      assignedDoctorId: null,
      createdAt: minsAgo(4),
    },
    {
      id: 'case-005-buddy',
      branchId,
      source: 'phone_manual',
      status: 'callback',
      priority: 60,
      contactName: dmitry?.full_name || 'Дмитрий Морозов',
      phone: dmitry?.phone || '+7 (999) 777-88-55',
      petName: petBuddy?.alias || 'Бадди',
      clientId: dmitry?.id || null,
      petId: petBuddy?.id || null,
      reason: 'Согласовать время забора крови на голодный желудок',
      complaint: 'Владелец просит перезвонить после 14:00 для выбора удобного окна приема',
      assignedMembershipId: regMelnikova?.id || null,
      assignedDoctorId: null,
      nextActionAt: minsFuture(45),
      createdAt: minsAgo(35),
    },
    {
      id: 'case-006-milo',
      branchId,
      source: 'online',
      status: 'new',
      priority: 50,
      contactName: olga?.full_name || 'Ольга Соколова',
      phone: olga?.phone || '+7 (999) 555-66-33',
      petName: petMilo?.alias || 'Майло',
      clientId: olga?.id || null,
      petId: petMilo?.id || null,
      reason: 'Заявка с сайта: гигиеническая стрижка когтей и чистка ушей',
      complaint: 'Пожелание записаться на ближайшую субботу в первую половину дня',
      assignedMembershipId: null,
      assignedDoctorId: null,
      createdAt: minsAgo(18),
    },
  ];

  for (const c of cases) {
    await db.run(`
      INSERT INTO reception_cases (
        id, clinic_id, branch_id, source, status, priority,
        contact_name, phone, phone_normalized, pet_name, client_id, pet_id,
        reason, complaint, assigned_membership_id, assigned_doctor_membership_id,
        arrived_at, claimed_at, next_action_at, idempotency_key, version,
        created_by_account_id, created_at, updated_at
      ) VALUES (
        ?, 1, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?, 1,
        ?, ?, ?
      )
    `, [
      c.id, c.branchId, c.source, c.status, c.priority,
      c.contactName, c.phone, c.phone.replace(/\D/g, ''), c.petName, c.clientId, c.petId,
      c.reason, c.complaint, c.assignedMembershipId, c.assignedDoctorId,
      c.arrivedAt || null, c.claimedAt || null, c.nextActionAt || null, `seed-${c.id}`,
      owner?.id || 1, c.createdAt, c.createdAt
    ]);

    await db.run(`
      INSERT INTO reception_case_events (
        clinic_id, case_id, event_type, from_status, to_status, payload_json, created_at
      ) VALUES (
        1, ?, 'case.created', '', ?, '{}', ?
      )
    `, [c.id, c.status, c.createdAt]);

    if (c.arrivedAt) {
      await db.run(`
        INSERT INTO reception_case_events (
          clinic_id, case_id, event_type, from_status, to_status, payload_json, created_at
        ) VALUES (
          1, ?, 'client.arrived', ?, ?, '{}', ?
        )
      `, [c.id, c.status, c.status, c.arrivedAt]);
    }
  }

  await db.close();
  console.log('✅ 6 репрезентативных обращений регистратуры успешно созданы!');
}

async function capture() {
  await seedReceptionCases();

  console.log('1. Авторизация регистратора melnikova@ibolit.ru...');
  const cookie = await loginAndGetCookie('melnikova@ibolit.ru', 'owner123');

  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'edge-reception-'));
  const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  const port = 9398;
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
        const vRes = await fetch(`http://127.0.0.1:${port}/json/version`);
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
    const pageWs = new WebSocket(`ws://127.0.0.1:${port}/devtools/page/${pageTarget.targetId}`);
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
      name: cookie.name,
      value: cookie.value,
      url: 'http://localhost:5173/',
    });

    console.log('2. Переход на http://localhost:5173/reception ...');
    await sendPage('Page.navigate', { url: `http://localhost:${VITE_PORT}/reception` });

    // Ждем полной загрузки DOM и данных
    await new Promise((r) => setTimeout(r, 4000));

    // Кликаем по первой карточке в очереди (Барсик), чтобы открылась детальная панель рабочего места
    await sendPage('Runtime.evaluate', {
      expression: `(() => {
        const cards = Array.from(document.querySelectorAll('div, button')).filter(el => el.textContent && el.textContent.includes('Барсик') && el.textContent.includes('Острый приступ'));
        if (cards.length > 0) {
          cards[0].click();
          return 'clicked barsik card';
        }
        return 'no barsik card found';
      })()`
    });

    await new Promise((r) => setTimeout(r, 1500));

    console.log('3. Захват высококачественного скриншота рабочего места регистратуры...');
    const shot = await sendPage('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
    });

    const buf = Buffer.from(shot.data, 'base64');
    const outPath = path.resolve('public/landing/06-reception-workspace.png');
    await writeFile(outPath, buf);
    console.log(`✅ Скриншот сохранён: ${outPath} (${buf.length} байт)`);

    try {
      await copyFile(outPath, path.resolve('dist/landing/06-reception-workspace.png'));
      console.log('✅ Скопирован в dist/landing/06-reception-workspace.png');
    } catch {}

    const artifactPath = path.resolve('C:\\Users\\heew\\.gemini\\antigravity\\brain\\857d21c3-f586-4316-852a-be155c553b4c\\.tempmediaStorage\\reception_workspace_preview.png');
    await writeFile(artifactPath, buf);
    console.log(`✅ Скопирован в артефакты: ${artifactPath}`);

    pageWs.close();
    ws.close();
  } finally {
    edge.kill();
  }
}

capture().catch((err) => {
  console.error('Ошибка:', err);
  process.exit(1);
});
