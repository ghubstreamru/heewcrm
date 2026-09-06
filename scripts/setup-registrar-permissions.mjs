import sqlite3 from 'sqlite3';
import { open } from 'sqlite';

async function testAdmin() {
  const db = await open({ filename: 'database.sqlite', driver: sqlite3.Database });

  // 1. Убедимся, что у роли 'Регистраторы' (id: 9) есть права регистратуры
  const receptionPerms = ['reception.view', 'reception.manage', 'reception.metrics'];
  for (const p of receptionPerms) {
    const existing = await db.get(`SELECT 1 FROM role_permissions WHERE role_id = 9 AND permission = ?`, [p]);
    if (!existing) {
      await db.run(`INSERT INTO role_permissions (role_id, permission) VALUES (9, ?)`, [p]);
      console.log(`Добавлено право ${p} для роли Регистраторы`);
    }
  }

  // 2. Проверяем пользователя melnikova@ibolit.ru
  const melnikova = await db.get(`
    SELECT a.id, a.name, a.email, m.id as mem_id, m.role 
    FROM accounts a 
    JOIN memberships m ON m.account_id = a.id 
    WHERE a.email = 'melnikova@ibolit.ru'
  `);
  console.log('Пользователь Мельникова:', melnikova);

  await db.close();
}

testAdmin().catch(console.error);
