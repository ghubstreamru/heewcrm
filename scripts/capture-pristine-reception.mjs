import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const PORT = 5000;
const VITE_PORT = 5173;
const ORIGIN = `http://127.0.0.1:${PORT}`;

async function loginAndGetCookie(identifier, password) {
  const loginRes = await fetch(`${ORIGIN}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier, password }),
  });
  if (!loginRes.ok) {
    const txt = await loginRes.text();
    throw new Error(`Login failed for ${identifier}: ${loginRes.status} ${txt}`);
  }
  const rawCookie = loginRes.headers.get('set-cookie');
  if (!rawCookie) throw new Error('No cookie returned from login for ' + identifier);
  const cookieMatch = rawCookie.match(/^([^=]+)=([^;]+)/);
  return { name: cookieMatch[1], value: cookieMatch[2] };
}

async function capture() {
  const cookie = await loginAndGetCookie('melnikova@ibolit.ru', 'owner123');
  console.log('Melnikova logged in successfully. Cookie:', cookie.name);

  const cdpPort = 9398;
  const userDataDir = await mkdtemp(path.join(os.tmpdir(), 'edge-pristine-reception-'));
  const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

  const browser = spawn(edgePath, [
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    'about:blank',
  ], { stdio: 'ignore' });

  try {
    let wsUrl = null;
    for (let i = 0; i < 30; i++) {
      await new Promise((r) => setTimeout(r, 300));
      try {
        const vRes = await fetch(`http://127.0.0.1:${cdpPort}/json/version`);
        if (vRes.ok) {
          const vData = await vRes.json();
          wsUrl = vData.webSocketDebuggerUrl;
          break;
        }
      } catch {}
    }

    if (!wsUrl) throw new Error('Failed to connect to browser CDP');

    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = reject;
    });

    let idSeq = 1;
    const pending = new Map();
    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) reject(msg.error);
        else resolve(msg.result);
      }
    };

    function send(method, params = {}) {
      return new Promise((resolve, reject) => {
        const id = idSeq++;
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
      });
    }

    const targets = await send('Target.getTargets');
    const pageTarget = targets.targetInfos.find((t) => t.type === 'page');
    const pageWs = new WebSocket(`ws://127.0.0.1:${cdpPort}/devtools/page/${pageTarget.targetId}`);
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
    await sendPage('Network.enable');
    await sendPage('Runtime.enable');

    await sendPage('Network.clearBrowserCookies');
    await sendPage('Network.setCookie', {
      name: cookie.name,
      value: cookie.value,
      url: 'http://localhost:5173/',
    });

    // 1600x1000 with DPR 2 for ultra crisp Retina display
    await sendPage('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 2,
      mobile: false,
    });

    console.log('Navigating directly to /reception ...');
    await sendPage('Page.navigate', { url: `http://localhost:${VITE_PORT}/reception` });
    await new Promise((r) => setTimeout(r, 3500));

    // Wait until toasts disappear if any were fired on init
    await sendPage('Runtime.evaluate', {
      expression: `
        const toasts = document.querySelectorAll('[data-sonner-toast], [data-sonner-toaster]');
        toasts.forEach(t => t.remove());
      `,
    });
    await new Promise((r) => setTimeout(r, 500));

    const shot = await sendPage('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
    });

    const buf = Buffer.from(shot.data, 'base64');
    const publicPath = path.resolve('public/landing/06-reception-workspace.png');
    await writeFile(publicPath, buf);
    console.log('Pristine screenshot saved to:', publicPath);

    const artifactPath = 'C:\\Users\\heew\\.gemini\\antigravity\\brain\\857d21c3-f586-4316-852a-be155c553b4c\\.tempmediaStorage\\admin_reception_pristine.png';
    await writeFile(artifactPath, buf);
    console.log('Artifact screenshot saved to:', artifactPath);

    pageWs.close();
    ws.close();
  } finally {
    browser.kill('SIGKILL');
    await rm(userDataDir, { recursive: true, force: true }).catch(() => {});
  }
}

capture().catch((err) => {
  console.error(err);
  process.exit(1);
});
