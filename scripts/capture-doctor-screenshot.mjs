import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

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

async function captureDoctor() {
  console.log('1. Авторизация врача anna@ibolit.ru...');
  const doctorCookie = await loginAndGetCookie('anna@ibolit.ru', 'doctor123');

  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'edge-doctor-shot-'));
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

    // Ждем исчезновения лоадеров рабочего дня ("Загрузка рабочего дня…")
    for (let i = 0; i < 50; i++) {
      await new Promise((r) => setTimeout(r, 150));
      const res = await sendPage('Runtime.evaluate', {
        expression: 'Boolean(!document.body.innerText.includes("Загрузка рабочего дня") && document.querySelector("h1"))',
      });
      if (res?.result?.value) break;
    }

    // Дополнительная пауза для отрисовки графиков и шрифтов
    await new Promise((r) => setTimeout(r, 2000));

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

captureDoctor().catch((err) => {
  console.error('Ошибка:', err);
  process.exit(1);
});
