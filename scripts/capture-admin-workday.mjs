import { spawn } from 'node:child_process';
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const PORT = 5000;
const VITE_PORT = 5173;
const ORIGIN = `http://127.0.0.1:${PORT}`;

async function loginAndGetCookie(identifier, password) {
  const loginRes = await fetch(`${ORIGIN}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier, password }),
  });
  if (!loginRes.ok) throw new Error('Login failed');
  const rawCookie = loginRes.headers.get('set-cookie');
  const cookieMatch = rawCookie.match(/^([^=]+)=([^;]+)/);
  return { name: cookieMatch[1], value: cookieMatch[2] };
}

async function capture() {
  console.log('1. Авторизация melnikova@ibolit.ru...');
  const cookie = await loginAndGetCookie('melnikova@ibolit.ru', 'owner123');

  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'edge-admin-workday-'));
  const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  const port = 9396;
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

    console.log('2. Переход на http://localhost:5173/workday ...');
    await sendPage('Page.navigate', { url: `http://localhost:${VITE_PORT}/workday` });

    await new Promise((r) => setTimeout(r, 4000));

    console.log('3. Захват скриншота...');
    const shot = await sendPage('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
    });

    const buf = Buffer.from(shot.data, 'base64');
    const artifactPath = path.resolve('C:\\Users\\heew\\.gemini\\antigravity\\brain\\857d21c3-f586-4316-852a-be155c553b4c\\.tempmediaStorage\\admin_workday_screen.png');
    await writeFile(artifactPath, buf);
    console.log(`✅ Скриншот "Мой день" сохранен: ${artifactPath}`);

    pageWs.close();
    ws.close();
  } finally {
    edge.kill();
  }
}

capture().catch(console.error);
