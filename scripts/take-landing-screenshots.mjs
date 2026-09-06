import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const TARGET_DIR = 'C:\\Users\\heew\\OneDrive\\Рабочий стол\\img ref';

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

async function captureScreenshots() {
  await mkdir(TARGET_DIR, { recursive: true });

  console.log('1. Получаем авторизационные cookie (Владелец и Клиент)...');
  const ownerCookie = await loginAndGetCookie('owner@ibolit.ru', 'owner123');
  const clientCookie = await loginAndGetCookie('maria@mail.ru', 'client123');

  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'edge-landing-shots-fresh-'));
  const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  const port = 9397;
  const edge = spawn(edgePath, [
    '--headless=new',
    '--remote-debugging-port=' + port,
    '--user-data-dir=' + tmpDir,
    '--window-size=1920,1080',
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

    async function takeShot({ url, cookie, width, height, dpr = 2, delay = 2500, filename, action, waitForSelector }) {
      console.log(`\n📸 Захват: ${filename} (URL: ${url}, ${width}x${height}@${dpr}x)...`);

      await sendPage('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: dpr,
        mobile: width < 600,
      });

      // Включаем эмуляцию фокуса окна, чтобы requestAnimationFrame и transition не засыпали
      await sendPage('Emulation.setFocusEmulationEnabled', { enabled: true });

      await sendPage('Network.clearBrowserCookies');
      await sendPage('Network.setCookie', {
        name: cookie.name,
        value: cookie.value,
        url: 'http://localhost:5173/',
      });

      await sendPage('Page.navigate', { url: 'http://localhost:5173' + url });

      // 1. Ждем исчезновения лоадера авторизации
      for (let i = 0; i < 50; i++) {
        await new Promise((r) => setTimeout(r, 150));
        const res = await sendPage('Runtime.evaluate', {
          expression: 'Boolean(!document.body.innerText.includes("Проверяем сессию...") && document.querySelector("main, [role=main], header"))',
        });
        if (res?.result?.value) break;
      }

      // 2. Если указан селектор, ждем его появления
      if (waitForSelector) {
        for (let i = 0; i < 40; i++) {
          await new Promise((r) => setTimeout(r, 150));
          const res = await sendPage('Runtime.evaluate', {
            expression: `Boolean(document.querySelector(${JSON.stringify(waitForSelector)}))`,
          });
          if (res?.result?.value) break;
        }
      }

      // 3. Выполняем предварительное действие
      if (action) {
        await sendPage('Runtime.evaluate', {
          expression: `(async () => { ${action} })()`,
          awaitPromise: true,
        });
      }

      // 4. Ждем, пока исчезнут скелетоны и лоадеры
      for (let i = 0; i < 40; i++) {
        await new Promise((r) => setTimeout(r, 150));
        const res = await sendPage('Runtime.evaluate', {
          expression: `Boolean(!document.querySelector('.owner-skeleton, .lucide-loader-2, [data-loading="true"]'))`,
        });
        if (res?.result?.value) break;
      }

      // 5. Ожидаем полной непрозрачности (opacity: 1) анимированных контейнеров Framer Motion
      await sendPage('Runtime.evaluate', {
        expression: `(async () => {
          for (let i = 0; i < 40; i++) {
            await new Promise(r => setTimeout(r, 100));
            const h1 = document.querySelector('h1');
            const mainBox = h1 ? (h1.closest('.space-y-8') || h1.parentElement) : null;
            if (mainBox) {
              const op = window.getComputedStyle(mainBox).opacity;
              if (op === '1') break;
            }
          }
        })()`,
        awaitPromise: true,
      });

      // 6. Финальная пауза для идеального оседания всех пружин и шрифтов
      await new Promise((r) => setTimeout(r, delay));

      const shot = await sendPage('Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: false,
      });

      const outPath = path.join(TARGET_DIR, filename);
      const buf = Buffer.from(shot.data, 'base64');
      for (let attempt = 0; attempt < 10; attempt++) {
        try {
          await writeFile(outPath, buf);
          break;
        } catch (err) {
          if (attempt === 9) throw err;
          await new Promise((r) => setTimeout(r, 600));
        }
      }
      console.log(`✅ Сохранено: ${outPath}`);
    }

    // 1. Главный экран: Расписание / Календарь на текущую неделю (с заполненными слотами по всем дням!)
    await takeShot({
      url: '/appointments',
      cookie: ownerCookie,
      width: 1600,
      height: 1000,
      dpr: 2,
      delay: 3000,
      waitForSelector: 'main',
      filename: '01-hero-appointments-calendar.png',
    });

    // 2. Детальная карточка приема & SOAP-протокол (переключаемся на вкладку "Рабочее место")
    await takeShot({
      url: '/appointments/1',
      cookie: ownerCookie,
      width: 1440,
      height: 900,
      dpr: 2,
      delay: 2500,
      action: `
        const buttons = Array.from(document.querySelectorAll('button'));
        const workspaceTab = buttons.find(b => b.innerText.trim() === 'Рабочее место');
        if (workspaceTab) workspaceTab.click();
      `,
      filename: '02-soap-clinical-record.png',
    });

    // 3. Склад FEFO и партии
    await takeShot({
      url: '/inventory',
      cookie: ownerCookie,
      width: 1440,
      height: 900,
      dpr: 2,
      delay: 2500,
      filename: '03-fefo-inventory-stock.png',
    });

    // 4. Финансы и касса 54-ФЗ
    await takeShot({
      url: '/billing',
      cookie: ownerCookie,
      width: 1440,
      height: 900,
      dpr: 2,
      delay: 2500,
      filename: '04-cashier-54fz-billing.png',
    });

    // 5. Личный кабинет владельца питомца (Mobile B2C) — ждем карточку питомца и полное оседание анимации
    await takeShot({
      url: '/client-portal',
      cookie: clientCookie,
      width: 390,
      height: 844,
      dpr: 3,
      delay: 3500,
      waitForSelector: 'button.group',
      filename: '05-b2c-client-portal-mobile.png',
    });

    // 6. База пациентов и питомцев (Картотека с уникальными животными)
    await takeShot({
      url: '/pets',
      cookie: ownerCookie,
      width: 1440,
      height: 900,
      dpr: 2,
      delay: 2500,
      filename: '06-patients-pets-registry.png',
    });

    // 7. Аналитические отчеты и выручка
    await takeShot({
      url: '/reports',
      cookie: ownerCookie,
      width: 1440,
      height: 900,
      dpr: 2,
      delay: 2500,
      filename: '07-reports-analytics-revenue.png',
    });

    // 8. Настройки безопасности и экспорт архива базы (100% Portable Data)
    await takeShot({
      url: '/settings/general',
      cookie: ownerCookie,
      width: 1440,
      height: 900,
      dpr: 2,
      delay: 2500,
      filename: '08-settings-portable-data-security.png',
    });

    console.log('\n Все скриншоты со свежими тест-данными успешно обновлены!');

    ws.close();
    pageWs.close();
  } finally {
    edge.kill();
    await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

captureScreenshots().catch((err) => {
  console.error('Ошибка:', err);
  process.exit(1);
});
