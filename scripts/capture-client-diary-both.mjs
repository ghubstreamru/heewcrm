import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

async function main() {
  const artifactsDir = 'C:\\Users\\heew\\.gemini\\antigravity\\brain\\857d21c3-f586-4316-852a-be155c553b4c';
  const publicDir = 'c:\\Users\\heew\\OneDrive\\Рабочий стол\\CRM\\public\\landing';

  // 1. Авторизация под Марией
  console.log('1. Авторизуемся как клиент...');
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
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'edge-client-diary-'));
  const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  const port = 9380;
  const edge = spawn(edgePath, [
    '--headless=new',
    '--disable-gpu',
    '--remote-debugging-port=' + port,
    '--user-data-dir=' + tmpDir,
    '--window-size=1440,960',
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

    // ==========================================
    // ЭТАП 1: ДЕСКТОПНЫЙ СКРИНШОТ (1440x920, DPR 2)
    // ==========================================
    console.log('2. Загружаем десктопную версию...');
    await sendPage('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 920,
      deviceScaleFactor: 2,
      mobile: false,
    });

    await sendPage('Page.navigate', { url: 'http://localhost:5173/client-portal' });

    for (let i = 0; i < 50; i++) {
      await new Promise((r) => setTimeout(r, 200));
      const evalRes = await sendPage('Runtime.evaluate', {
        expression: 'Boolean(document.querySelector("h1, header") && document.body.innerText.includes("Heew Care"))',
      });
      if (evalRes?.result?.value === true) break;
    }
    await new Promise((r) => setTimeout(r, 600));

    // Кликаем в таб "Дневник" в сайдбаре
    console.log('3. Переключаемся в таб Дневник...');
    await sendPage('Runtime.evaluate', {
      expression: `(() => {
        const buttons = Array.from(document.querySelectorAll('aside nav button, aside button'));
        const btn = buttons.find(b => b.innerText.includes('Дневник'));
        if (btn) {
          btn.click();
          return true;
        }
        return false;
      })()`,
    });

    // Ждем подгрузки данных дневника
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 200));
      const hasDiary = await sendPage('Runtime.evaluate', {
        expression: 'Boolean(document.body.innerText.includes("Дневник наблюдения") || document.body.innerText.includes("Самочувствие"))',
      });
      if (hasDiary?.result?.value === true) break;
    }
    await new Promise((r) => setTimeout(r, 1200));

    // Убираем любые toast/hover артефакты
    await sendPage('Runtime.evaluate', {
      expression: `(() => {
        document.querySelectorAll('[data-sonner-toaster], [data-radix-popper-content-wrapper]').forEach(el => el.remove());
      })()`,
    });
    await new Promise((r) => setTimeout(r, 300));

    const shotDesktop = await sendPage('Page.captureScreenshot', { format: 'png' });
    const desktopBuffer = Buffer.from(shotDesktop.data, 'base64');
    await writeFile(path.join(publicDir, '05-b2c-client-diary-desktop.png'), desktopBuffer);
    await writeFile(path.join(artifactsDir, '05-b2c-client-diary-desktop.png'), desktopBuffer);
    console.log('✅ Десктопный скриншот дневника сохранен в 05-b2c-client-diary-desktop.png');

    // ==========================================
    // ЭТАП 2: МОБИЛЬНЫЙ СКРИНШОТ (390x844, DPR 2)
    // ==========================================
    console.log('4. Переключаемся на мобильное разрешение (390x844)...');
    await sendPage('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
      hasTouch: true,
    });
    await new Promise((r) => setTimeout(r, 600));

    // Обновляем или кликаем в таб "Дневник" в нижнем мобильном меню
    await sendPage('Runtime.evaluate', {
      expression: `(() => {
        const buttons = Array.from(document.querySelectorAll('nav button, header button'));
        const btn = buttons.find(b => b.innerText.includes('Дневник'));
        if (btn) {
          btn.click();
          return true;
        }
        return false;
      })()`,
    });

    // Ждем полной загрузки данных на мобильном
    for (let i = 0; i < 50; i++) {
      await new Promise((r) => setTimeout(r, 200));
      const ready = await sendPage('Runtime.evaluate', {
        expression: `Boolean(document.body.innerText.includes("Всё отлично и спокойно") && !document.body.innerText.includes("Загрузка данных дневника"))`,
      });
      if (ready?.result?.value === true) break;
    }
    await new Promise((r) => setTimeout(r, 500));

    // Скроллим на мобильном так, чтобы в кадр идеально вошла карточка состояния и назначений
    await sendPage('Runtime.evaluate', {
      expression: `(() => {
        const heroCard = document.querySelector('.grid.grid-cols-1');
        if (heroCard) {
          const rect = heroCard.getBoundingClientRect();
          window.scrollTo(0, window.scrollY + rect.top - 65);
        }
      })()`,
    });
    await new Promise((r) => setTimeout(r, 600));

    // Убираем тосты
    await sendPage('Runtime.evaluate', {
      expression: `(() => {
        document.querySelectorAll('[data-sonner-toaster], [data-radix-popper-content-wrapper]').forEach(el => el.remove());
      })()`,
    });
    await new Promise((r) => setTimeout(r, 400));

    const shotMobile = await sendPage('Page.captureScreenshot', { format: 'png' });
    const mobileBuffer = Buffer.from(shotMobile.data, 'base64');
    await writeFile(path.join(publicDir, '05-b2c-client-diary-mobile.png'), mobileBuffer);
    await writeFile(path.join(artifactsDir, '05-b2c-client-diary-mobile.png'), mobileBuffer);
    console.log('✅ Мобильный скриншот дневника сохранен в 05-b2c-client-diary-mobile.png');

    pageWs.close();
    ws.close();
  } finally {
    edge.kill();
    await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

main().catch(console.error);
