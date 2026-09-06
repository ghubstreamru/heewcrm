import { spawn } from 'node:child_process';
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

async function main() {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'edge-landing-admin-'));
  const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  const port = 9397;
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

    await sendPage('Page.enable');
    await sendPage('Runtime.enable');

    await sendPage('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 2,
      mobile: false,
    });

    // Навигация на лендинг (без авторизации, т.к. лендинг открыт гостям)
    await sendPage('Page.navigate', { url: 'http://localhost:5173/' });
    await new Promise((r) => setTimeout(r, 2500));

    // Ждем загрузки лендинга
    for (let i = 0; i < 50; i++) {
      await new Promise((r) => setTimeout(r, 150));
      const res = await sendPage('Runtime.evaluate', {
        expression: 'Boolean(document.querySelector("#roles"))',
      });
      if (res?.result?.value) break;
    }

    // Скроллим к секции ролей и кликаем таб администратора
    await sendPage('Runtime.evaluate', {
      expression: `(async () => {
        const rolesSection = document.querySelector("#roles");
        if (rolesSection) rolesSection.scrollIntoView({ behavior: 'instant', block: 'start' });
        await new Promise(r => setTimeout(r, 400));
        const buttons = Array.from(document.querySelectorAll('button'));
        const adminBtn = buttons.find(b => b.innerText && b.innerText.includes('Администратор'));
        if (adminBtn) adminBtn.click();
      })()`,
      awaitPromise: true,
    });

    // Пауза для анимации таба и загрузки картинки
    await new Promise((r) => setTimeout(r, 2000));

    await new Promise((r) => setTimeout(r, 800));

    const shot = await sendPage('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
    });

    const buf = Buffer.from(shot.data, 'base64');
    const artifactPath = path.resolve('C:\\Users\\heew\\.gemini\\antigravity\\brain\\857d21c3-f586-4316-852a-be155c553b4c\\.tempmediaStorage\\landing_admin_tab_preview.png');
    await writeFile(artifactPath, buf);
    console.log(`✅ Скриншот вкладки лендинга сохранен: ${artifactPath}`);

    pageWs.close();
    ws.close();
  } finally {
    edge.kill();
  }
}

main().catch(console.error);
