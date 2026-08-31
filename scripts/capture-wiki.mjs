import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';

async function main() {
  const loginRes = await fetch('http://127.0.0.1:5000/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: 'admin@heew.com', password: 'admin123' })
  });
  const cookieHeader = loginRes.headers.get('set-cookie') || '';
  const tokenMatch = cookieHeader.match(/heew_session=([^;]+)/);
  const token = tokenMatch ? tokenMatch[1] : '';

  const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  const edge = spawn(edgePath, [
    '--headless=new',
    '--remote-debugging-port=9222',
    '--disable-gpu',
    '--no-sandbox',
    '--window-size=1600,1100',
    '--user-data-dir=' + path.join(process.env.TEMP || '.', 'edge_debug_' + Date.now())
  ]);

  await new Promise(r => setTimeout(r, 2000));

  const verRes = await fetch('http://127.0.0.1:9222/json/version');
  const ver = await verRes.json();
  const ws = new WebSocket(ver.webSocketDebuggerUrl);
  await new Promise(resolve => { ws.onopen = resolve; });

  let reqId = 1;
  function send(method, params = {}) {
    return new Promise((resolve) => {
      const id = reqId++;
      const handler = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.id === id) {
          ws.removeEventListener('message', handler);
          resolve(msg.result);
        }
      };
      ws.addEventListener('message', handler);
      ws.send(JSON.stringify({ id, method, params }));
    });
  }

  const target = await send('Target.createTarget', { url: 'about:blank' });
  const pageWs = new WebSocket(`ws://127.0.0.1:9222/devtools/page/${target.targetId}`);
  await new Promise(r => pageWs.onopen = r);

  let pageReqId = 1;
  function sendPage(method, params = {}) {
    return new Promise((resolve) => {
      const id = pageReqId++;
      const handler = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.id === id) {
          pageWs.removeEventListener('message', handler);
          resolve(msg.result);
        }
      };
      pageWs.addEventListener('message', handler);
      pageWs.send(JSON.stringify({ id, method, params }));
    });
  }

  await sendPage('Network.enable');
  await sendPage('Page.enable');

  await sendPage('Network.setCookie', {
    name: 'heew_session',
    value: token,
    domain: 'crm.localhost',
    path: '/',
    httpOnly: true
  });
  await sendPage('Network.setCookie', {
    name: 'heew_session',
    value: token,
    domain: 'localhost',
    path: '/',
    httpOnly: true
  });

  const artifactDir = 'C:/Users/heew/.gemini/antigravity/brain/6f7438b0-538c-430c-bc38-d8fc36167808';

  // 1. Navigate
  console.log('Navigating to wiki...');
  await sendPage('Page.navigate', { url: 'http://crm.localhost/backoffice2?tab=wiki' });
  await new Promise(r => setTimeout(r, 3500));

  let shot = await sendPage('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(artifactDir, 'wiki_topology.png'), Buffer.from(shot.data, 'base64'));

  // 2. Click Loki
  console.log('Opening Loki Playbook...');
  await sendPage('Runtime.evaluate', {
    expression: `document.querySelector('[data-chapter-id="loki-playbook"]')?.click();`
  });
  await new Promise(r => setTimeout(r, 1500));
  shot = await sendPage('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(artifactDir, 'wiki_loki.png'), Buffer.from(shot.data, 'base64'));

  // 3. Click Runbook 1
  console.log('Opening Runbook #1...');
  await sendPage('Runtime.evaluate', {
    expression: `document.querySelector('[data-chapter-id="runbook-5xx"]')?.click();`
  });
  await new Promise(r => setTimeout(r, 1500));
  shot = await sendPage('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(artifactDir, 'wiki_runbook1.png'), Buffer.from(shot.data, 'base64'));

  // 4. Click Trainer on Runbook 1
  console.log('Opening Trainer on Runbook #1...');
  await sendPage('Runtime.evaluate', {
    expression: `
      const buttons = Array.from(document.querySelectorAll('button'));
      const b = buttons.find(btn => btn.innerText && btn.innerText.includes('Интерактивный Тренажер'));
      if (b) b.click();
    `
  });
  await new Promise(r => setTimeout(r, 1500));
  shot = await sendPage('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(artifactDir, 'wiki_trainer.png'), Buffer.from(shot.data, 'base64'));

  // 5. Click Runbook 9 (Cash Register)
  console.log('Opening Runbook #9 Cash Register...');
  await sendPage('Runtime.evaluate', {
    expression: `document.querySelector('[data-chapter-id="runbook-billing-cash"]')?.click();`
  });
  await new Promise(r => setTimeout(r, 1500));
  shot = await sendPage('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(artifactDir, 'wiki_runbook9.png'), Buffer.from(shot.data, 'base64'));

  // 6. Click Shift Handover
  console.log('Opening Shift Handover...');
  await sendPage('Runtime.evaluate', {
    expression: `document.querySelector('[data-chapter-id="shift-handover"]')?.click();`
  });
  await new Promise(r => setTimeout(r, 1500));
  shot = await sendPage('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(artifactDir, 'wiki_handover.png'), Buffer.from(shot.data, 'base64'));

  ws.close();
  pageWs.close();
  edge.kill();
  console.log('All screenshots captured successfully!');
}
main().catch(err => {
  console.error(err);
  process.exit(1);
});
