import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import crypto from 'node:crypto';

async function main() {
  const root = path.resolve(import.meta.dirname, '..');
  const artifactsDir = 'C:\\Users\\heew\\.gemini\\antigravity\\brain\\2c73ad75-a2c3-4c4d-a384-563c17ca9cda';

  // 1. Подготавливаем в БД токен для страницы активации
  const db = await open({ filename: path.join(root, 'database.sqlite'), driver: sqlite3.Database });
  const client = await db.get("SELECT id, full_name, email, phone FROM clients WHERE status = 'active' ORDER BY id ASC LIMIT 1");
  const clinic = await db.get("SELECT id FROM clinics LIMIT 1");
  const member = await db.get("SELECT id FROM memberships WHERE clinic_id = ? AND role = 'clinic_owner' LIMIT 1", [clinic.id]);

  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const expiresAt = new Date(Date.now() + 48 * 3600 * 1000).toISOString();

  await db.run(
    "INSERT INTO client_portal_invitations (clinic_id, client_id, token_hash, auth_mode, login_identifier, status, expires_at, created_by_membership_id) VALUES (?, ?, ?, 'link', ?, 'pending', ?, ?)",
    [clinic.id, client.id, tokenHash, client.email || client.phone || 'client@heew.test', expiresAt, member.id]
  );
  await db.close();

  // 2. Логинимся как владелец клиники
  const ownerLoginRes = await fetch('http://127.0.0.1:5000/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: 'owner@ibolit.ru', password: 'owner123' }),
  });
  const rawCookie = ownerLoginRes.headers.get('set-cookie');
  if (!rawCookie) throw new Error('No cookie returned from login');
  const cookieMatch = rawCookie.match(/^([^=]+)=([^;]+)/);
  const cookieName = cookieMatch[1];
  const cookieValue = cookieMatch[2];

  // 3. Запуск Edge
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'edge-portal-shot-'));
  const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  const port = 9349;
  const edge = spawn(edgePath, [
    '--headless=new',
    '--disable-gpu',
    '--remote-debugging-port=' + port,
    '--user-data-dir=' + tmpDir,
    '--window-size=1440,900',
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
    const { sessionId } = await send('Target.attachToTarget', {
      targetId: pageTarget.targetId,
      flatten: true,
    });

    const sendPage = (method, params = {}) =>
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
        ws.send(JSON.stringify({ id: msgId, sessionId, method, params }));
      });

    await sendPage('Page.enable');
    await sendPage('DOM.enable');

    // Устанавливаем cookie авторизации
    await sendPage('Network.setCookie', {
      name: cookieName,
      value: cookieValue,
      domain: 'localhost',
      path: '/',
    });

    // --- Скриншот 1: Карточка клиента с виджетом Heew Care ---
    console.log('Navigating to client card...');
    await sendPage('Page.navigate', { url: 'http://localhost:5173/?view=clients&clientId=' + client.id });
    await new Promise((r) => setTimeout(r, 3000));

    const shot1 = await sendPage('Page.captureScreenshot', { format: 'png' });
    const shot1Path = path.join(artifactsDir, 'portal-crm-client-card.png');
    await writeFile(shot1Path, Buffer.from(shot1.data, 'base64'));
    console.log('Saved portal-crm-client-card.png');

    // --- Скриншот 2: Открываем диалог выдачи доступа ---
    console.log('Clicking issue access or reset...');
    await sendPage('Runtime.evaluate', {
      expression: `
        (() => {
          const btns = Array.from(document.querySelectorAll('button'));
          const target = btns.find(b => b.textContent.includes('Предоставить доступ') || b.textContent.includes('Сбросить пароль'));
          if (target) target.click();
        })()
      `,
    });
    await new Promise((r) => setTimeout(r, 1200));
    const shot2 = await sendPage('Page.captureScreenshot', { format: 'png' });
    const shot2Path = path.join(artifactsDir, 'portal-issue-modal.png');
    await writeFile(shot2Path, Buffer.from(shot2.data, 'base64'));
    console.log('Saved portal-issue-modal.png');

    // --- Скриншот 3: Страница самостоятельной активации клиентом ---
    console.log('Navigating to activation page with token...');
    await sendPage('Network.clearBrowserCookies');
    await sendPage('Page.navigate', { url: 'http://localhost:5173/portal/activate?token=' + rawToken });
    await new Promise((r) => setTimeout(r, 2500));
    const shot3 = await sendPage('Page.captureScreenshot', { format: 'png' });
    const shot3Path = path.join(artifactsDir, 'portal-onboarding-screen.png');
    await writeFile(shot3Path, Buffer.from(shot3.data, 'base64'));
    console.log('Saved portal-onboarding-screen.png');

    // --- Скриншот 4: Настройки корпоративной почты (SMTP) ---
    console.log('Navigating to SMTP settings...');
    await sendPage('Network.setCookie', {
      name: cookieName,
      value: cookieValue,
      domain: 'localhost',
      path: '/',
    });
    await sendPage('Page.navigate', { url: 'http://localhost:5173/?view=settings&tab=integrations' });
    await new Promise((r) => setTimeout(r, 2500));
    // Переключаем на таб SMTP
    await sendPage('Runtime.evaluate', {
      expression: `
        (() => {
          const triggers = Array.from(document.querySelectorAll('[role="tab"]'));
          const smtpTab = triggers.find(t => t.textContent.includes('SMTP') || t.textContent.includes('Почта'));
          if (smtpTab) smtpTab.click();
        })()
      `,
    });
    await new Promise((r) => setTimeout(r, 1200));
    const shot4 = await sendPage('Page.captureScreenshot', { format: 'png' });
    const shot4Path = path.join(artifactsDir, 'portal-smtp-settings-view.png');
    await writeFile(shot4Path, Buffer.from(shot4.data, 'base64'));
    console.log('Saved portal-smtp-settings-view.png');

    ws.close();
  } finally {
    edge.kill();
    await new Promise((r) => edge.once('exit', r));
    await rm(tmpDir, { recursive: true, force: true });
  }
}

main().catch(console.error);
