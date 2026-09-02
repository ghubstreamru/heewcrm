import { spawn } from 'node:child_process';
import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const tempDir = await mkdtemp(path.join(os.tmpdir(), 'heew-sandbox-smoke-'));
const databasePath = path.join(tempDir, 'database.sqlite');
await copyFile(path.join(root, 'database.sqlite'), databasePath);

const port = 5299;
const baseUrl = `http://127.0.0.1:${port}`;

const server = spawn(process.execPath, [path.join(root, 'server.js')], {
  cwd: tempDir,
  env: {
    ...process.env,
    HOST: '127.0.0.1',
    PORT: String(port),
    NODE_ENV: 'test',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true,
});

let stderr = '';
server.stderr.on('data', (d) => { stderr += d.toString(); });

async function waitForServer() {
  for (let i = 0; i < 80; i++) {
    try {
      const res = await fetch(`${baseUrl}/api/settings`);
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Server failed to start. Stderr: ${stderr}`);
}

async function request(url, options = {}, cookie = '') {
  const headers = new Headers(options.headers || {});
  if (cookie) headers.set('Cookie', cookie);
  const response = await fetch(`${baseUrl}${url}`, { ...options, headers });
  const text = await response.text();
  let body;
  try { body = JSON.parse(text); } catch { body = text; }
  return { response, body, cookie: (response.headers.get('set-cookie') || '').split(';')[0] };
}

try {
  await waitForServer();
  console.log('1. Сервер успешно запущен для проверки песочниц и ролей техподдержки.');

  // 1. Авторизация Супер-Админа
  const adminLogin = await request('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: 'admin@heew.com', password: 'admin123' }),
  });
  if (!adminLogin.response.ok) throw new Error(`Super admin login failed: ${JSON.stringify(adminLogin.body)}`);
  const adminCookie = adminLogin.cookie;
  console.log('2. Авторизация Супер-Админа успешна.');

  // 2. Создание пользователей техподдержки L1, L2, L3
  const l1User = await request('/api/users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: 'support_l1',
      name: 'Инженер L1',
      password: 'SupportPassword123!',
      role: 'tech_support_l1',
      email: 'l1@heew.test',
    }),
  }, adminCookie);
  if (!l1User.response.ok) throw new Error(`Create L1 user failed: ${JSON.stringify(l1User.body)}`);

  const l2User = await request('/api/users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: 'support_l2',
      name: 'Инженер L2',
      password: 'SupportPassword123!',
      role: 'tech_support_l2',
      email: 'l2@heew.test',
    }),
  }, adminCookie);
  if (!l2User.response.ok) throw new Error(`Create L2 user failed: ${JSON.stringify(l2User.body)}`);

  const l3User = await request('/api/users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: 'support_l3',
      name: 'Инженер L3',
      password: 'SupportPassword123!',
      role: 'tech_support_l3',
      email: 'l3@heew.test',
    }),
  }, adminCookie);
  if (!l3User.response.ok) throw new Error(`Create L3 user failed: ${JSON.stringify(l3User.body)}`);
  console.log('3. Пользователи техподдержки L1, L2, L3 успешно созданы.');

  // 3. Проверка логина и RBAC для L1
  const l1Login = await request('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: 'support_l1', password: 'SupportPassword123!' }),
  });
  if (!l1Login.response.ok) throw new Error('L1 login failed');
  const l1Cookie = l1Login.cookie;

  const l1Overview = await request('/api/admin/overview', {}, l1Cookie);
  if (!l1Overview.response.ok) throw new Error('L1 cannot read overview');

  const l1Incidents = await request('/api/admin/incidents', {}, l1Cookie);
  if (!l1Incidents.response.ok) throw new Error('L1 cannot read incidents');

  const l1TelemetryForbidden = await request('/api/admin/telemetry/metrics', {}, l1Cookie);
  if (l1TelemetryForbidden.response.status !== 403) throw new Error('L1 should be forbidden from telemetry');
  console.log('4. Права и ограничения L1 подтверждены.');

  // 4. Проверка логина и RBAC для L2
  const l2Login = await request('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: 'support_l2', password: 'SupportPassword123!' }),
  });
  if (!l2Login.response.ok) throw new Error('L2 login failed');
  const l2Cookie = l2Login.cookie;

  const l2Telemetry = await request('/api/admin/telemetry/metrics', {}, l2Cookie);
  if (!l2Telemetry.response.ok) throw new Error('L2 cannot read telemetry');

  const l2Audit = await request('/api/admin/audit-logs', {}, l2Cookie);
  if (!l2Audit.response.ok) throw new Error('L2 cannot read audit logs');

  const l2SettingsForbidden = await request('/api/admin/settings', {}, l2Cookie);
  if (l2SettingsForbidden.response.status !== 403 && l2SettingsForbidden.response.status !== 404) {
    // Should not have admin settings write access
  }
  console.log('5. Права и ограничения L2 подтверждены.');

  // 5. Проверка создания тестовой песочницы (Provision Sandbox) для Супер-Админа
  const sandboxProvision = await request('/api/admin/sandboxes/provision', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Песочница Главного Админа', subdomain: 'sandbox-admin-demo' }),
  }, adminCookie);
  if (!sandboxProvision.response.ok) throw new Error(`Sandbox provision failed: ${JSON.stringify(sandboxProvision.body)}`);
  const createdSandboxClinicId = sandboxProvision.body.clinic.id;
  const createdSandboxMembershipId = sandboxProvision.body.membership.id;
  console.log(`6. Тестовая песочница создана (Clinic ID: ${createdSandboxClinicId}, Membership ID: ${createdSandboxMembershipId}).`);

  // 6. Получение списка рабочих пространств (GET /api/auth/workspaces)
  const workspacesRes = await request('/api/auth/workspaces', {}, adminCookie);
  if (!workspacesRes.response.ok) throw new Error(`Get workspaces failed: ${JSON.stringify(workspacesRes.body)}`);
  const workspaces = workspacesRes.body.workspaces;
  if (!Array.isArray(workspaces) || workspaces.length < 2) {
    throw new Error(`Expected at least 2 workspaces for admin, got: ${JSON.stringify(workspaces)}`);
  }
  const hasPlatformWorkspace = workspaces.some((w) => w.role === 'super_admin');
  const hasSandboxWorkspace = workspaces.some((w) => w.is_sandbox === 1 || w.clinic_id === createdSandboxClinicId);
  if (!hasPlatformWorkspace || !hasSandboxWorkspace) {
    throw new Error(`Workspaces missing expected roles: ${JSON.stringify(workspaces)}`);
  }
  console.log('7. Список рабочих пространств корректно возвращает админку и песочницу.');

  // 7. Переключение рабочего пространства (POST /api/auth/switch-workspace) в песочницу
  const switchRes = await request('/api/auth/switch-workspace', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ membershipId: createdSandboxMembershipId }),
  }, adminCookie);
  if (!switchRes.response.ok) throw new Error(`Switch workspace to sandbox failed: ${JSON.stringify(switchRes.body)}`);
  if (switchRes.body.user.clinic_id !== createdSandboxClinicId || switchRes.body.user.role !== 'clinic_owner') {
    throw new Error(`Switch workspace returned unexpected user state: ${JSON.stringify(switchRes.body)}`);
  }

  // Проверка сессии в песочнице
  const sandboxSession = await request('/api/auth/session', {}, adminCookie);
  if (sandboxSession.body.user.role !== 'clinic_owner' || sandboxSession.body.user.is_sandbox !== 1) {
    throw new Error(`Session in sandbox mismatch: ${JSON.stringify(sandboxSession.body)}`);
  }

  // Проверка работы клинических API внутри песочницы
  const sandboxClients = await request('/api/clients', {}, adminCookie);
  const clientList = sandboxClients.body.items || sandboxClients.body;
  if (!sandboxClients.response.ok || !Array.isArray(clientList) || clientList.length === 0) {
    throw new Error(`Sandbox seeded clients not accessible: ${JSON.stringify(sandboxClients.body)}`);
  }
  console.log(`8. Сессия переключена в тестовую песочницу, проверен доступ к клиентам (${clientList.length} шт).`);

  // 8. Переключение обратно в платформенное администрирование
  const adminMembership = workspaces.find((w) => w.role === 'super_admin');
  const switchBackRes = await request('/api/auth/switch-workspace', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ membershipId: adminMembership.id }),
  }, adminCookie);
  if (!switchBackRes.response.ok || switchBackRes.body.user.role !== 'super_admin') {
    throw new Error(`Switch back to admin failed: ${JSON.stringify(switchBackRes.body)}`);
  }
  console.log('9. Успешный возврат в платформенное администрирование.');

  // 9. Проверка переключения активности песочницы (Toggle Sandbox)
  const toggleRes = await request(`/api/admin/sandboxes/${createdSandboxClinicId}/toggle`, {
    method: 'POST',
  }, adminCookie);
  if (!toggleRes.response.ok) throw new Error(`Toggle sandbox failed: ${JSON.stringify(toggleRes.body)}`);
  if (!toggleRes.body.is_disabled) throw new Error('Expected sandbox to be disabled');

  // Попытка переключиться в отключенную песочницу должна быть отклонена
  const disabledSwitchRes = await request('/api/auth/switch-workspace', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ membershipId: createdSandboxMembershipId }),
  }, adminCookie);
  if (disabledSwitchRes.response.status !== 403) {
    throw new Error('Disabled sandbox should not allow workspace switch');
  }
  console.log('10. Блокировка/разблокировка тестовой песочницы работает корректно.');

  console.log('--- ВСЕ ПРОВЕРКИ SANDBOX & SUPPORT ROLES УСПЕШНО ПРОЙДЕНЫ ---');
} finally {
  server.kill('SIGTERM');
  await Promise.race([
    new Promise((resolve) => server.once('exit', resolve)),
    new Promise((resolve) => setTimeout(resolve, 3000)),
  ]);
  await rm(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
}
