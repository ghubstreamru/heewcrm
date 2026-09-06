import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

async function capture() {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'edge-fullscreen-'));
  const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  const port = 9399;
  const edge = spawn(edgePath, [
    '--headless=new',
    '--remote-debugging-port=' + port,
    '--user-data-dir=' + tmpDir,
    '--window-size=1600,1000',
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

    await sendPage('Page.enable');
    await sendPage('Page.navigate', { url: 'http://localhost:5173/' });
    
    // Wait for #features to be present
    let found = false;
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 300));
      const res = await sendPage('Runtime.evaluate', {
        expression: `!!document.getElementById('features')`,
        returnByValue: true,
      });
      if (res.result?.value) {
        found = true;
        break;
      }
    }
    if (!found) throw new Error('Timeout waiting for #features');

    const posRes = await sendPage('Runtime.evaluate', {
      expression: `
        (() => {
          const el = document.getElementById('features');
          const rect = el.getBoundingClientRect();
          return {
            top: rect.top + window.scrollY,
            height: el.offsetHeight
          };
        })()
      `,
      returnByValue: true,
    });

    const pos = posRes.result?.value;
    console.log('Features pos:', pos);

    // 1. Capture Header above the slider
    await sendPage('Runtime.evaluate', {
      expression: `
        const el = document.getElementById('features');
        el.scrollIntoView({ behavior: 'instant', block: 'start' });
      `,
    });
    await new Promise((r) => setTimeout(r, 600));
    const shotHeader = await sendPage('Page.captureScreenshot', { format: 'png' });
    await writeFile('scripts/features-header.png', Buffer.from(shotHeader.data, 'base64'));
    console.log('Saved features header above slider');

    // 2. Scroll to #features-slider so it occupies 100% of the viewport (without header)
    await sendPage('Runtime.evaluate', {
      expression: `
        const slider = document.getElementById('features-slider');
        slider.scrollIntoView({ behavior: 'instant', block: 'start' });
      `,
    });
    await new Promise((r) => setTimeout(r, 600));

    // Slide 1 (100% viewport)
    await sendPage('Runtime.evaluate', {
      expression: `document.querySelectorAll('#features-slider button[aria-label^="Перейти к слайду"]')[0]?.click()`,
    });
    await new Promise((r) => setTimeout(r, 600));
    const shot1 = await sendPage('Page.captureScreenshot', { format: 'png' });
    await writeFile('scripts/fullscreen-slide-1.png', Buffer.from(shot1.data, 'base64'));
    console.log('Saved fullscreen slide 1');

    // Slide 2 (100% viewport)
    await sendPage('Runtime.evaluate', {
      expression: `document.querySelectorAll('#features-slider button[aria-label^="Перейти к слайду"]')[1]?.click()`,
    });
    await new Promise((r) => setTimeout(r, 600));
    const shot2 = await sendPage('Page.captureScreenshot', { format: 'png' });
    await writeFile('scripts/fullscreen-slide-2.png', Buffer.from(shot2.data, 'base64'));
    console.log('Saved fullscreen slide 2');

    // Slide 3 (100% viewport)
    await sendPage('Runtime.evaluate', {
      expression: `document.querySelectorAll('#features-slider button[aria-label^="Перейти к слайду"]')[2]?.click()`,
    });
    await new Promise((r) => setTimeout(r, 600));
    const shot3 = await sendPage('Page.captureScreenshot', { format: 'png' });
    await writeFile('scripts/fullscreen-slide-3.png', Buffer.from(shot3.data, 'base64'));
    console.log('Saved fullscreen slide 3');

    // Slide 4 (100% viewport)
    await sendPage('Runtime.evaluate', {
      expression: `document.querySelectorAll('#features-slider button[aria-label^="Перейти к слайду"]')[3]?.click()`,
    });
    await new Promise((r) => setTimeout(r, 600));
    const shot4 = await sendPage('Page.captureScreenshot', { format: 'png' });
    await writeFile('scripts/fullscreen-slide-4.png', Buffer.from(shot4.data, 'base64'));
    console.log('Saved fullscreen slide 4');

    pageWs.close();
    ws.close();
  } finally {
    edge.kill();
    try {
      await rm(tmpDir, { recursive: true, force: true });
    } catch {}
  }
}

capture().catch(console.error);
