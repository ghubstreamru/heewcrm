import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export async function capturePageScreenshot(urlPath, outputPath = 'C:\\Users\\heew\\AppData\\Local\\Temp\\crm_screen.png', actionCode = '') {
  // 1. Login
  let cookieName = '';
  let cookieValue = '';
  if (process.env.SCREENSHOT_SKIP_LOGIN !== '1') {
    const loginRes = await fetch('http://127.0.0.1:5000/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: process.env.SCREENSHOT_LOGIN_IDENTIFIER || 'owner@ibolit.ru',
        password: process.env.SCREENSHOT_LOGIN_PASSWORD || 'owner123',
      })
    });
    const rawCookie = loginRes.headers.get('set-cookie');
    if (!rawCookie) throw new Error('No cookie returned from login');
    try {
      const loginBody = await loginRes.clone().json();
      console.log('Screenshot login role:', loginBody?.user?.role, '| name:', loginBody?.user?.name);
    } catch { /* non-JSON login response */ }
    const cookieMatch = rawCookie.match(/^([^=]+)=([^;]+)/);
    cookieName = cookieMatch[1];
    cookieValue = cookieMatch[2];
  }

  // 2. Launch Edge headless
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'edge-shot-'));
  const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  const port = 9336;
  const edge = spawn(edgePath, [
    '--headless=new',
    '--disable-gpu',
    '--remote-debugging-port=' + port,
    '--user-data-dir=' + tmpDir,
    '--window-size=' + (process.env.SCREENSHOT_WIDTH || '1920') + ',' + (process.env.SCREENSHOT_HEIGHT || '1080'),
    'about:blank'
  ]);

  try {
    let wsUrl = '';
    for (let i = 0; i < 40; i++) {
      await new Promise(r => setTimeout(r, 150));
      try {
        const vRes = await fetch('http://127.0.0.1:' + port + '/json/version');
        const vData = await vRes.json();
        wsUrl = vData.webSocketDebuggerUrl;
        if (wsUrl) break;
      } catch {}
    }

    if (!wsUrl) throw new Error('Could not connect to Edge CDP');

    const ws = new WebSocket(wsUrl);
    await new Promise(r => ws.onopen = r);

    let id = 1;
    const send = (method, params = {}) => new Promise((resolve, reject) => {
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
    const pageTarget = targets.targetInfos.find(t => t.type === 'page');
    const pageWs = new WebSocket('ws://127.0.0.1:' + port + '/devtools/page/' + pageTarget.targetId);
    await new Promise(r => pageWs.onopen = r);

    let pId = 1;
    const sendPage = (method, params = {}) => new Promise((resolve, reject) => {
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

    if (cookieName) await sendPage('Network.setCookie', {
      name: cookieName,
      value: cookieValue,
      url: 'http://localhost:5173/'
    });

    const targetUrl = 'http://localhost:5173' + urlPath;
    await sendPage('Page.navigate', { url: targetUrl });
    await sendPage('Runtime.enable');

    const readyExpression = process.env.SCREENSHOT_EXPECT_AUTH === '1'
      ? 'Boolean(document.querySelector("h1") && (document.body.innerText.includes("Как поживают") || document.body.innerText.includes("Профиль питомца")))'
      : 'Boolean(document.querySelector("h1") && !document.body.innerText.includes("Проверяем сессию..."))';
    for (let i = 0; i < 50; i++) {
      await new Promise(r => setTimeout(r, 200));
      const evalRes = await sendPage('Runtime.evaluate', {
        expression: readyExpression
      });
      if (evalRes?.result?.value === true) {
        break;
      }
    }
    await new Promise(r => setTimeout(r, 800));

    if (actionCode) {
      const evalAction = await sendPage('Runtime.evaluate', {
        expression: `(async () => { ${actionCode} })()`,
        awaitPromise: true,
        returnByValue: true,
      });
      if (evalAction?.exceptionDetails) {
        console.error('actionCode exception:', evalAction.exceptionDetails);
      }
      await new Promise(r => setTimeout(r, 600));
    }

    const shot = await sendPage('Page.captureScreenshot', { format: 'png' });
    await writeFile(outputPath, Buffer.from(shot.data, 'base64'));

    const stateRes = await sendPage('Runtime.evaluate', {
      expression: 'JSON.stringify({url: location.href, h1: (document.querySelector("h1")||{}).innerText || "", scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth, scrollbars: document.querySelectorAll("*").length})',
      returnByValue: true
    });
    try {
      const state = JSON.parse(stateRes?.result?.value || '{}');
      state.pageOverflow = (state.scrollW || 0) > (state.clientW || 0);
      delete state.scrollbars;
      console.log('Screenshot page state:', JSON.stringify(state));
    } catch { /* state dump is best-effort */ }

    ws.close();
    pageWs.close();
    return outputPath;
  } finally {
    edge.kill();
    await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const urlPath = process.argv[2] || '/settings/documents';
  const out = process.argv[3] || 'C:\\Users\\heew\\AppData\\Local\\Temp\\crm_screen.png';
  capturePageScreenshot(urlPath, out)
    .then(p => console.log('Screenshot captured:', p))
    .catch(err => { console.error('Screenshot failed:', err); process.exit(1); });
}
