import { spawn } from 'node:child_process';
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

async function run() {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'edge-bento-grid-'));
  const port = 9461;
  const edge = spawn('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', [
    '--headless=new',
    '--remote-debugging-port=' + port,
    '--user-data-dir=' + tmpDir,
    '--window-size=1920,1080',
    'about:blank'
  ]);
  await new Promise(r => setTimeout(r, 1500));
  const vRes = await fetch('http://127.0.0.1:' + port + '/json/version');
  const vData = await vRes.json();
  const ws = new WebSocket(vData.webSocketDebuggerUrl);
  await new Promise(r => ws.onopen = r);
  let id = 1;
  const send = (m, p={}) => new Promise((res, rej) => {
    const mid = id++;
    const h = (e) => {
      const d = JSON.parse(e.data);
      if (d.id === mid) { ws.removeEventListener('message', h); if (d.error) rej(d.error); else res(d.result); }
    };
    ws.addEventListener('message', h);
    ws.send(JSON.stringify({ id: mid, method: m, params: p }));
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

  await sendPage('Page.enable');
  await sendPage('Page.navigate', { url: 'http://localhost:5173/' });
  await new Promise(r => setTimeout(r, 3000));

  await sendPage('Runtime.evaluate', { expression: "document.getElementById('features').scrollIntoView()" });
  await new Promise(r => setTimeout(r, 800));

  const shot = await sendPage('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await writeFile('scripts/bento-current-grid-1.png', Buffer.from(shot.data, 'base64'));

  await sendPage('Runtime.evaluate', { expression: 'window.scrollBy(0, 650)' });
  await new Promise(r => setTimeout(r, 800));

  const shot2 = await sendPage('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await writeFile('scripts/bento-current-grid-2.png', Buffer.from(shot2.data, 'base64'));

  console.log('Saved bento grid screenshots');
  pageWs.close();
  ws.close();
  edge.kill();
}
run();
