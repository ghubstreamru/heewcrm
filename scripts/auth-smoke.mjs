import { spawn } from 'node:child_process';
import { mkdtemp, copyFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sqlite3 from 'sqlite3';
import { open } from 'sqlite';

const projectRoot = path.resolve(import.meta.dirname, '..');
const tempDir = await mkdtemp(path.join(os.tmpdir(), 'heew-auth-smoke-'));
const databasePath = path.join(tempDir, 'database.sqlite');
const port = 5099;
const baseUrl = `http://127.0.0.1:${port}`;

const sourceDatabase = process.env.AUTH_SMOKE_DATABASE || path.join(projectRoot, 'database.sqlite');
await copyFile(sourceDatabase, databasePath);

const legacyDb = await open({ filename: databasePath, driver: sqlite3.Database });
const owner = await legacyDb.get("SELECT * FROM users WHERE email IN ('demo@heew.ru', 'owner@ibolit.ru') OR role = 'clinic_owner' LIMIT 1");
const ownerEmail = owner?.email || 'demo@heew.ru';
if (owner) {
  await legacyDb.run(
    `INSERT OR IGNORE INTO users
     (username, subdomain, password, role, name, phone, email, clinic_name, city, address, staff_size)
     VALUES (?, 'secondclinic', ?, ?, ?, ?, ?, 'Вторая клиника', ?, ?, ?)`,
    [owner.username, owner.password, owner.role, owner.name, owner.phone, owner.email, owner.city, owner.address, owner.staff_size]
  );
}
await legacyDb.close();

const server = spawn(process.execPath, [path.join(projectRoot, 'server.js')], {
  cwd: tempDir,
  env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), NODE_ENV: 'test' },
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true
});

let stderr = '';
server.stderr.on('data', (chunk) => { stderr += chunk.toString(); });

const waitForServer = async () => {
  for (let attempt = 0; attempt < 150; attempt += 1) {
    try {
      const response = await fetch(`${baseUrl}/api/settings`);
      if (response.ok) return;
    } catch {
      // Server is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Test server did not start. ${stderr}`);
};

const request = async (url, options = {}, cookie = '') => {
  const headers = new Headers(options.headers || {});
  if (cookie) headers.set('Cookie', cookie);
  const response = await fetch(`${baseUrl}${url}`, { ...options, headers });
  const body = await response.json().catch(() => ({}));
  return { response, body };
};

try {
  await waitForServer();

  const anonymousDashboard = await request('/api/owner/dashboard');
  if (anonymousDashboard.response.status !== 401) throw new Error('Anonymous dashboard access was not rejected');

  const ownerLogin = await request('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: ownerEmail, password: 'owner123' })
  });
  if (!ownerLogin.response.ok || !ownerLogin.body.requiresWorkspaceSelection || ownerLogin.body.workspaces.length !== 2) {
    throw new Error(`Workspace login failed: ${JSON.stringify(ownerLogin.body)}`);
  }
  const setCookie = ownerLogin.response.headers.get('set-cookie') || '';
  if (!setCookie.includes('HttpOnly') || !setCookie.includes('SameSite=Lax')) throw new Error('Secure cookie attributes are missing');
  const ownerCookie = setCookie.split(';')[0];

  const workspaceSelection = await request('/api/auth/select-workspace', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ membershipId: ownerLogin.body.workspaces[0].id })
  }, ownerCookie);
  if (!workspaceSelection.response.ok || workspaceSelection.body.user.role !== 'clinic_owner') {
    throw new Error(`Workspace selection failed: ${JSON.stringify(workspaceSelection.body)}`);
  }

  const restoredSession = await request('/api/auth/session', {}, ownerCookie);
  if (!restoredSession.response.ok || restoredSession.body.user.role !== 'clinic_owner') throw new Error('Session restoration failed');

  const dashboard = await request('/api/owner/dashboard', {}, ownerCookie);
  if (!dashboard.response.ok || !dashboard.body.summary) throw new Error('Authenticated dashboard request failed');

  const forbiddenAdminApi = await request('/api/users', {}, ownerCookie);
  if (forbiddenAdminApi.response.status !== 403) throw new Error('Role protection failed');

  const adminLogin = await request('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: 'admin@heew.com', password: 'admin123' })
  });
  if (!adminLogin.response.ok) throw new Error(`Admin login failed: ${JSON.stringify(adminLogin.body)}`);
  const adminCookie = (adminLogin.response.headers.get('set-cookie') || '').split(';')[0];
  const users = await request('/api/users', {}, adminCookie);
  if (!users.response.ok || !Array.isArray(users.body)) throw new Error('Admin users API failed');

  const ownerMembership = users.body.find((item) => item.role === 'clinic_owner');
  const impersonation = await request(`/api/auth/impersonate/${ownerMembership.id}`, { method: 'POST' }, adminCookie);
  if (!impersonation.response.ok || impersonation.body.user.role !== 'clinic_owner') throw new Error('Impersonation failed');
  const impersonatedSession = await request('/api/auth/session', {}, adminCookie);
  if (!impersonatedSession.body.originalAdminUser || impersonatedSession.body.user.role !== 'clinic_owner') throw new Error('Impersonated session was not restored');
  const stopImpersonation = await request('/api/auth/stop-impersonation', { method: 'POST' }, adminCookie);
  if (!stopImpersonation.response.ok || stopImpersonation.body.user.role !== 'super_admin') throw new Error('Stopping impersonation failed');

  const createdUser = await request('/api/users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: 'smoke.doctor@example.com',
      subdomain: 'myclinic',
      password: 'Secure123!',
      role: 'doctor',
      name: 'Smoke Doctor'
    })
  }, adminCookie);
  if (!createdUser.response.ok) throw new Error(`Admin user creation failed: ${JSON.stringify(createdUser.body)}`);
  const updatedUser = await request(`/api/users/${createdUser.body.id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: 'smoke.doctor@example.com',
      subdomain: 'myclinic',
      password: '',
      role: 'doctor',
      name: 'Updated Smoke Doctor'
    })
  }, adminCookie);
  if (!updatedUser.response.ok) throw new Error(`Admin user update failed: ${JSON.stringify(updatedUser.body)}`);
  const bannedUser = await request(`/api/users/${createdUser.body.id}/ban`, { method: 'POST' }, adminCookie);
  if (!bannedUser.response.ok || bannedUser.body.is_banned !== 1) throw new Error('Admin user ban failed');
  const deletedUser = await request(`/api/users/${createdUser.body.id}`, { method: 'DELETE' }, adminCookie);
  if (!deletedUser.response.ok) throw new Error('Admin user deletion failed');

  const logout = await request('/api/auth/logout', { method: 'POST' }, ownerCookie);
  if (!logout.response.ok) throw new Error('Logout failed');
  const expiredSession = await request('/api/auth/session', {}, ownerCookie);
  if (expiredSession.response.status !== 401) throw new Error('Logged out session is still active');

  const migratedDb = await open({ filename: databasePath, driver: sqlite3.Database });
  const migratedOwner = await migratedDb.get("SELECT password_hash FROM accounts WHERE email = ? LIMIT 1", [ownerEmail]);
  const counts = await migratedDb.get(`SELECT
    (SELECT COUNT(*) FROM accounts) AS accounts,
    (SELECT COUNT(*) FROM clinics) AS clinics,
    (SELECT COUNT(*) FROM memberships) AS memberships`);
  await migratedDb.close();
  if (!migratedOwner?.password_hash.startsWith('$2')) throw new Error('Legacy password was not upgraded to bcrypt');

  console.log(JSON.stringify({ ok: true, counts, checks: 17 }));
} finally {
  server.kill("SIGTERM");
  await Promise.race([
    new Promise((resolve) => server.once('exit', resolve)),
    new Promise((resolve) => setTimeout(resolve, 3000)),
  ]);
  await rm(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
}
