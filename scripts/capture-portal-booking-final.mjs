import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

async function main() {
  const artifactsDir = 'C:\\Users\\heew\\.gemini\\antigravity\\brain\\391af11c-a11e-46b3-b70d-dacf7282f74f';

  // 1. Логинимся как клиент (Мария)
  const loginRes = await fetch('http://127.0.0.1:5000/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: 'maria@mail.ru', password: 'client123' }),
  });
  const rawCookie = loginRes.headers.get('set-cookie');
  if (!rawCookie) throw new Error('No cookie returned from login');
  const cookieMatch = rawCookie.match(/^([^=]+)=([^;]+)/);
  const cookieName = cookieMatch[1];
  const cookieValue = cookieMatch[2];

  // 2. Запуск Edge
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'edge-booking-final-'));
  const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  const port = 9374;
  const edge = spawn(edgePath, [
    '--headless=new',
    '--disable-gpu',
    '--remote-debugging-port=' + port,
    '--user-data-dir=' + tmpDir,
    '--window-size=1440,1100',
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
    if (!wsUrl) throw new Error('Could not connect to Edge CDP');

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

    await sendPage('Network.setCookie', {
      name: cookieName,
      value: cookieValue,
      url: 'http://localhost:5173/',
    });

    await sendPage('Page.navigate', { url: 'http://localhost:5173/' });

    for (let i = 0; i < 50; i++) {
      await new Promise((r) => setTimeout(r, 200));
      const evalRes = await sendPage('Runtime.evaluate', {
        expression: 'Boolean(document.querySelector("h1") && document.body.innerText.includes("Heew Care"))',
      });
      if (evalRes?.result?.value === true) break;
    }
    await new Promise((r) => setTimeout(r, 800));

    // Кликаем в таб "Запись"
    await sendPage('Runtime.evaluate', {
      expression: `(() => {
        const buttons = Array.from(document.querySelectorAll('nav button, aside button'));
        const btn = buttons.find(b => b.innerText.includes('Запись'));
        if (btn) btn.click();
      })()`,
    });
    await new Promise((r) => setTimeout(r, 1200));

    // Скриншот основного экрана записи
    const shotBookingMain = await sendPage('Page.captureScreenshot', { format: 'png' });
    await writeFile(path.join(artifactsDir, 'portal-booking-view-final.png'), Buffer.from(shotBookingMain.data, 'base64'));
    console.log('Saved portal-booking-view-final.png');

    // Кликаем на вкладку "Мои заявки"
    await sendPage('Runtime.evaluate', {
      expression: `(() => {
        const btns = Array.from(document.querySelectorAll('button'));
        const reqBtn = btns.find(b => b.innerText.includes('Мои заявки'));
        if (reqBtn) reqBtn.click();
      })()`,
    });
    await new Promise((r) => setTimeout(r, 800));

    // Скриншот вкладки "Мои заявки"
    const shotRequests = await sendPage('Page.captureScreenshot', { format: 'png' });
    await writeFile(path.join(artifactsDir, 'portal-booking-requests-final.png'), Buffer.from(shotRequests.data, 'base64'));
    console.log('Saved portal-booking-requests-final.png');

    pageWs.close();
    ws.close();
  } finally {
    edge.kill();
    await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

main().catch(console.error);
