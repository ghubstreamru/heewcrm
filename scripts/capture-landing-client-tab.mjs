import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

async function main() {
  const artifactsDir = 'C:\\Users\\heew\\.gemini\\antigravity\\brain\\857d21c3-f586-4316-852a-be155c553b4c';

  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'edge-landing-client-'));
  const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  const port = 9385;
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

    await sendPage('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 1100,
      deviceScaleFactor: 2,
      mobile: false,
    });

    await sendPage('Page.navigate', { url: 'http://localhost:5173/' });

    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 200));
      const evalRes = await sendPage('Runtime.evaluate', {
        expression: 'Boolean(document.querySelector("#roles"))',
      });
      if (evalRes?.result?.value === true) break;
    }
    await new Promise((r) => setTimeout(r, 800));

    // Кликаем в таб "Владелец питомца"
    await sendPage('Runtime.evaluate', {
      expression: `(() => {
        const buttons = Array.from(document.querySelectorAll('#roles button'));
        const clientBtn = buttons.find(b => b.innerText.includes('Владелец питомца'));
        if (clientBtn) clientBtn.click();
      })()`,
    });
    await new Promise((r) => setTimeout(r, 1000));

    // Скроллим к секции #roles
    await sendPage('Runtime.evaluate', {
      expression: `(() => {
        const sec = document.querySelector('#roles');
        if (sec) sec.scrollIntoView({ behavior: 'instant', block: 'center' });
      })()`,
    });
    await new Promise((r) => setTimeout(r, 600));

    const shot = await sendPage('Page.captureScreenshot', { format: 'png' });
    const shotBuffer = Buffer.from(shot.data, 'base64');
    await writeFile(path.join(artifactsDir, 'landing_client_tab_preview.png'), shotBuffer);
    console.log('Saved landing_client_tab_preview.png');

    pageWs.close();
    ws.close();
  } finally {
    edge.kill();
    await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

main().catch(console.error);
