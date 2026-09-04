import fs from 'node:fs';
import path from 'node:path';
import {
  runInventoryScan,
  generateMarkdownReport,
  INVENTORY_CATEGORIES,
} from '../src-server/db/dialect-inventory.js';

async function main() {
  const rootDir = process.cwd();
  console.log('[INFO] Запуск инвентаризации SQLite-специфичного SQL и Locking Assumptions...');

  const startTime = Date.now();
  const summary = runInventoryScan(rootDir);
  const elapsed = Date.now() - startTime;

  console.log('\n================================================================');
  console.log('              СВОДКА ИНВЕНТАРИЗАЦИИ СУБД (D5.1.1)               ');
  console.log('================================================================');
  console.log(`Просканировано файлов: ${summary.scannedFilesCount}`);
  console.log(`Всего диалектных вхождений: ${summary.totalFindings}`);
  console.log(`Время сканирования: ${elapsed} мс`);
  console.log('----------------------------------------------------------------');
  console.log('| Severity | Категория                     | Количество вхождений |');
  console.log('|----------|-------------------------------|----------------------|');

  for (const [catKey, catDef] of Object.entries(INVENTORY_CATEGORIES)) {
    const count = summary.categoryCounts[catKey] || 0;
    const sev = `[${catDef.severity}]`.padEnd(8);
    const title = catDef.title.padEnd(29).slice(0, 29);
    const cntStr = String(count).padStart(20);
    console.log(`| ${sev} | ${title} | ${cntStr} |`);
  }
  console.log('================================================================\n');

  // Ensure docs/database folder exists
  const docsDir = path.join(rootDir, 'docs', 'database');
  if (!fs.existsSync(docsDir)) {
    fs.mkdirSync(docsDir, { recursive: true });
  }

  // Write markdown report
  const mdReport = generateMarkdownReport(summary, rootDir);
  const mdPath = path.join(docsDir, 'sqlite-to-postgres-inventory.md');
  fs.writeFileSync(mdPath, mdReport, 'utf8');
  console.log(`[OK] Отчёт сохранён в: ${path.relative(rootDir, mdPath)}`);

  // Write json summary
  const jsonPath = path.join(docsDir, 'sqlite-inventory.json');
  fs.writeFileSync(
    jsonPath,
    JSON.stringify(
      {
        scannedAt: new Date().toISOString(),
        scannedFilesCount: summary.scannedFilesCount,
        totalFindings: summary.totalFindings,
        categoryCounts: summary.categoryCounts,
        fileCounts: summary.fileCounts,
      },
      null,
      2
    ),
    'utf8'
  );
  console.log(`[OK] JSON-метрики сохранены в: ${path.relative(rootDir, jsonPath)}`);

  console.log('\n[INFO] Инвентаризация успешно завершена.');
}

main().catch((err) => {
  console.error('[CRITICAL] Ошибка при инвентаризации:', err);
  process.exit(1);
});
