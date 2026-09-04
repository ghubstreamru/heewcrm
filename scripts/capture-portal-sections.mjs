import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

async function main() {
  const artifactsDir = 'C:\\Users\\heew\\.gemini\\antigravity\\brain\\b7a24c36-47e0-485b-9e44-729ccff622c7';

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
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'edge-portal-shot-'));
  const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  const port = 9360;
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

    // 1. Дневник: кликаем "Дополнить или изменить отметку", чтобы увидеть форму с 3 тайлами
    await sendPage('Runtime.evaluate', {
      expression: `(() => {
        const buttons = Array.from(document.querySelectorAll('nav button, aside button'));
        const btn = buttons.find(b => b.innerText.includes('Дневник'));
        if (btn) btn.click();
      })()`,
    });
    await new Promise((r) => setTimeout(r, 1000));

    await sendPage('Runtime.evaluate', {
      expression: `(() => {
        const editBtn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('Дополнить или изменить'));
        if (editBtn) editBtn.click();
      })()`,
    });
    await new Promise((r) => setTimeout(r, 1000));

    const shotDiaryForm = await sendPage('Page.captureScreenshot', { format: 'png' });
    await writeFile(path.join(artifactsDir, 'portal-diary-form.png'), Buffer.from(shotDiaryForm.data, 'base64'));
    console.log('Saved portal-diary-form.png');

    // 2. Запись: переключаемся на Запись, выбираем слот времени и скроллим к сводке
    await sendPage('Runtime.evaluate', {
      expression: `(() => {
        const buttons = Array.from(document.querySelectorAll('nav button, aside button'));
        const btn = buttons.find(b => b.innerText.includes('Запись'));
        if (btn) btn.click();
      })()`,
    });
    await new Promise((r) => setTimeout(r, 1000));

    // Выбираем слот и скроллим вниз
    await sendPage('Runtime.evaluate', {
      expression: `(() => {
        const slotBtns = Array.from(document.querySelectorAll('button')).filter(b => b.innerText.includes(':00') || b.innerText.includes(':30'));
        if (slotBtns.length > 0) slotBtns[0].click();
        window.scrollTo(0, document.body.scrollHeight);
      })()`,
    });
    await new Promise((r) => setTimeout(r, 1000));

    const shotBookingSummary = await sendPage('Page.captureScreenshot', { format: 'png' });
    await writeFile(path.join(artifactsDir, 'portal-booking-summary.png'), Buffer.from(shotBookingSummary.data, 'base64'));
    console.log('Saved portal-booking-summary.png');

    // 3. Мобильный скриншот записи для проверки отсутствия пустоты в конце
    await sendPage('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
    });
    await new Promise((r) => setTimeout(r, 500));
    await sendPage('Runtime.evaluate', {
      expression: `window.scrollTo(0, document.body.scrollHeight);`,
    });
    await new Promise((r) => setTimeout(r, 800));

    const shotMobileBooking = await sendPage('Page.captureScreenshot', { format: 'png' });
    await writeFile(path.join(artifactsDir, 'portal-booking-mobile.png'), Buffer.from(shotMobileBooking.data, 'base64'));
    console.log('Saved portal-booking-mobile.png');

    pageWs.close();
    ws.close();
  } finally {
    edge.kill();
    await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

main().catch(console.error);
