import assert from 'node:assert';

const BASE = 'http://127.0.0.1:5000';

async function login(username, password) {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: username, password }),
  });
  const data = await res.json();
  const cookie = res.headers.get('set-cookie');
  return { status: res.status, data, cookie };
}

async function runTests() {
  console.log('--- TEST 1: Registrar Olga Melnikova login & isolation ---');
  const melnikova = await login('melnikova@ibolit.ru', 'owner123');
  assert.strictEqual(melnikova.status, 200, 'Melnikova should login successfully');
  console.log('User object:', {
    username: melnikova.data.user?.username,
    role: melnikova.data.user?.role,
    role_name: melnikova.data.user?.role_name,
  });
  assert.strictEqual(melnikova.data.user?.role, 'registrar', 'Melnikova effective role should be registrar');
  
  // Verify /api/doctor/workday is forbidden for registrar
  const workdayRes = await fetch(`${BASE}/api/doctor/workday`, {
    headers: { Cookie: melnikova.cookie },
  });
  console.log('/api/doctor/workday status for registrar:', workdayRes.status);
  assert.strictEqual(workdayRes.status, 403, 'Doctor workday must be 403 for registrar');

  // Verify appointments options does NOT list Olga Melnikova as a doctor
  const aptOptRes = await fetch(`${BASE}/api/appointments/options`, {
    headers: { Cookie: melnikova.cookie },
  });
  assert.strictEqual(aptOptRes.status, 200);
  const aptOpt = await aptOptRes.json();
  const doctorNames = (aptOpt.doctors || []).map((d) => d.name);
  console.log('Doctors in appointment options:', doctorNames);
  assert.ok(!doctorNames.some((name) => name.includes('Мельникова')), 'Melnikova must NOT be listed in doctors for appointments');

  // Verify reception options does NOT list Olga Melnikova as a doctor
  const recOptRes = await fetch(`${BASE}/api/reception/options`, {
    headers: { Cookie: melnikova.cookie },
  });
  assert.strictEqual(recOptRes.status, 200);
  const recOpt = await recOptRes.json();
  const recDoctorNames = (recOpt.doctors || []).map((d) => d.name);
  console.log('Doctors in reception options:', recDoctorNames);
  assert.ok(!recDoctorNames.some((name) => name.includes('Мельникова')), 'Melnikova must NOT be listed in doctors for reception');

  console.log('--- TEST 2: Doctor Anna login & workday access ---');
  const anna = await login('anna@ibolit.ru', 'doctor123');
  assert.strictEqual(anna.status, 200, 'Anna should login successfully');
  console.log('User object:', {
    username: anna.data.user?.username,
    role: anna.data.user?.role,
    role_name: anna.data.user?.role_name,
  });
  assert.strictEqual(anna.data.user?.role, 'doctor', 'Anna effective role should be doctor');

  const annaWorkdayRes = await fetch(`${BASE}/api/doctor/workday`, {
    headers: { Cookie: anna.cookie },
  });
  console.log('/api/doctor/workday status for doctor Anna:', annaWorkdayRes.status);
  assert.strictEqual(annaWorkdayRes.status, 200, 'Doctor workday must be 200 for doctor');

  console.log('--- TEST 3: Clinic Owner login ---');
  const owner = await login('owner@ibolit.ru', 'owner123');
  assert.strictEqual(owner.status, 200, 'Owner should login successfully');
  console.log('User object:', {
    username: owner.data.user?.username,
    role: owner.data.user?.role,
    role_name: owner.data.user?.role_name,
  });
  assert.strictEqual(owner.data.user?.role, 'clinic_owner');
  assert.ok(owner.data.user?.permissions.includes('dashboard.manage'), 'Owner must have dashboard.manage');

  console.log('ALL ROLE VERIFICATION TESTS PASSED SUCCESSFULLY!');
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
