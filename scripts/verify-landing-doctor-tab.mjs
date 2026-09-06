import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

async function verifyLandingTab() {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'edge-landing-check-'));
  const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  const port = 9399;
  const edge = spawn(edgePath, [
    '--headless=new',
    '--remote-debugging-port=' + port,
    '--user-data-dir=' + tmpDir,
    '--window-size=1600,1200',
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

    await sendPage('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 950,
      deviceScaleFactor: 2,
      mobile: false,
    });

    // Очищаем куки чтобы быть на публичном лендинге
    await sendPage('Network.clearBrowserCookies');

    console.log('1. Навигация на http://localhost:5173/ ...');
    await sendPage('Page.navigate', { url: 'http://localhost:5173/' });

    // Ждем загрузки лендинга
    for (let i = 0; i < 50; i++) {
      await new Promise((r) => setTimeout(r, 150));
      const res = await sendPage('Runtime.evaluate', {
        expression: 'Boolean(document.querySelector("#roles"))',
      });
      if (res?.result?.value) break;
    }

    // Скроллим к секции ролей и кликаем таб врача
    await sendPage('Runtime.evaluate', {
      expression: `(async () => {
        const rolesSection = document.querySelector("#roles");
        if (rolesSection) rolesSection.scrollIntoView({ behavior: 'instant', block: 'start' });
        await new Promise(r => setTimeout(r, 400));
        const buttons = Array.from(document.querySelectorAll('button'));
        const docBtn = buttons.find(b => b.innerText.includes('Ветеринарный врач'));
        if (docBtn) docBtn.click();
      })()`,
      awaitPromise: true,
    });

    // Пауза для анимации таба и загрузки картинки
    await new Promise((r) => setTimeout(r, 2000));

    console.log('2. Захват экрана блока врача на лендинге...');
    const shot = await sendPage('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: false,
    });

    const outPath = path.resolve('scripts/landing-doctor-tab-verification.png');
    await writeFile(outPath, Buffer.from(shot.data, 'base64'));
    console.log(`✅ Проверочный скриншот сохранен: ${outPath}`);

    ws.close();
    pageWs.close();
  } finally {
    edge.kill();
    await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

verifyLandingTab().catch((err) => {
  console.error('Ошибка:', err);
  process.exit(1);
});
