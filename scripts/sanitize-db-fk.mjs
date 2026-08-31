import sqlite3 from 'sqlite3';

function execute(db, sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
      if (err) reject(err);
      else resolve(this);
    });
  });
}

function queryAll(db, sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
}

export async function sanitizeDatabaseForeignKeys(filename = './database.sqlite') {
  const db = new sqlite3.Database(filename);

  try {
    // 1. Disable FK checks
    await execute(db, 'PRAGMA foreign_keys = OFF;');

    // 2. Fetch and drop all triggers
    const triggers = await queryAll(db, "SELECT name, sql FROM sqlite_master WHERE type = 'trigger'");
    for (const trg of triggers) {
      await execute(db, `DROP TRIGGER IF EXISTS "${trg.name}"`);
    }

    // 3. Iteratively delete all rows flagged by PRAGMA foreign_key_check
    let totalDeleted = 0;
    for (let iter = 0; iter < 100; iter++) {
      const issues = await queryAll(db, 'PRAGMA foreign_key_check;');
      if (issues.length === 0) break;

      for (const issue of issues) {
        try {
          const res = await execute(db, `DELETE FROM "${issue.table}" WHERE rowid = ?`, [issue.rowid]);
          totalDeleted += res.changes || 1;
        } catch (err) {
          console.warn(`Error deleting from ${issue.table} rowid ${issue.rowid}:`, err.message);
        }
      }
    }

    // 4. Recreate all triggers
    for (const trg of triggers) {
      if (trg.sql) {
        try {
          await execute(db, trg.sql);
        } catch (err) {
          console.warn(`Could not restore trigger ${trg.name}:`, err.message);
        }
      }
    }

    // 5. Re-enable FK checks
    await execute(db, 'PRAGMA foreign_keys = ON;');

    const finalIssues = await queryAll(db, 'PRAGMA foreign_key_check;');
    return { totalDeleted, remainingIssues: finalIssues };
  } finally {
    await new Promise((resolve) => db.close(resolve));
  }
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}`) {
  console.log('Sanitizing Foreign Keys in database.sqlite with awaited queries...');
  sanitizeDatabaseForeignKeys('C:\\Users\\heew\\OneDrive\\Рабочий стол\\CRM\\database.sqlite')
    .then((res) => {
      console.log(`Deleted orphaned records: ${res.totalDeleted}`);
      console.log(`Remaining FK issues count: ${res.remainingIssues.length}`);
      if (res.remainingIssues.length > 0) {
        console.error('Issues:', res.remainingIssues);
        process.exit(1);
      } else {
        console.log('✅ База данных полностью здорова: 0 нарушений Foreign Key!');
        process.exit(0);
      }
    })
    .catch((err) => {
      console.error('Sanitization failed:', err);
      process.exit(1);
    });
}
