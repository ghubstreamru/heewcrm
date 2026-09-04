import fs from 'node:fs';
import path from 'node:path';

/**
 * SQLite vs PostgreSQL Dialect Category Definitions
 */
export const INVENTORY_CATEGORIES = {
  autoincrement: {
    id: 'autoincrement',
    title: 'AUTOINCREMENT Primary Keys',
    severity: 'P1',
    description: 'SQLite INTEGER PRIMARY KEY AUTOINCREMENT syntax',
    postgresEquivalent: 'BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY (или BIGSERIAL)',
    pattern: /\bAUTOINCREMENT\b/i,
  },
  last_insert_id: {
    id: 'last_insert_id',
    title: 'lastID / Insert ID Retrieval',
    severity: 'P0',
    description: 'Получение идентификатора вставленной строки через свойство lastID драйвера SQLite',
    postgresEquivalent: 'INSERT ... RETURNING id с чтением из res.rows[0].id',
    pattern: /\blastID\b|\blast_insert_rowid\s*\(/i,
  },
  upsert_sqlite: {
    id: 'upsert_sqlite',
    title: 'INSERT OR REPLACE / INSERT OR IGNORE',
    severity: 'P0',
    description: 'Диалектные конструкции SQLite для обработки конфликтов уникальности',
    postgresEquivalent: 'INSERT INTO ... ON CONFLICT (cols) DO UPDATE SET ... / DO NOTHING',
    pattern: /\bINSERT\s+OR\s+REPLACE\s+INTO\b|\bINSERT\s+OR\s+IGNORE\s+INTO\b/i,
  },
  pragma: {
    id: 'pragma',
    title: 'PRAGMA Statements',
    severity: 'P1',
    description: 'Команды PRAGMA для настройки параметров, WAL, проверки целостности и интроспекции',
    postgresEquivalent: 'Параметры сессии (SET ...), information_schema, pg_catalog, pg_tables',
    pattern: /\bPRAGMA\s+[a-z_]+/i,
  },
  datetime_functions: {
    id: 'datetime_functions',
    title: 'SQLite Date/Time Functions',
    severity: 'P1',
    description: 'Функции datetime(\'now\'), strftime(), date(\'now\'), julianday()',
    postgresEquivalent: 'NOW(), CURRENT_TIMESTAMP, to_char(), date_part(), INTERVAL-арифметика',
    pattern: /\b(?:strftime|datetime|julianday)\s*\(|\bdate\s*\(\s*['"]now['"]/i,
  },
  json_functions: {
    id: 'json_functions',
    title: 'SQLite JSON Functions',
    severity: 'P1',
    description: 'Функции json_extract, json_group_array, json_array, json_object, json_each',
    postgresEquivalent: 'JSONB операторы (->, ->>), jsonb_agg(), jsonb_build_object()',
    pattern: /\b(?:json_extract|json_group_array|json_array|json_object|json_each|json_tree|json_valid)\s*\(/i,
  },
  collate_nocase: {
    id: 'collate_nocase',
    title: 'COLLATE NOCASE',
    severity: 'P2',
    description: 'Регистронезависимое сравнение через SQLite-специфичный COLLATE NOCASE',
    postgresEquivalent: 'ILIKE, расширение CITEXT или функциональные индексы LOWER(col)',
    pattern: /\bCOLLATE\s+NOCASE\b/i,
  },
  sqlite_master: {
    id: 'sqlite_master',
    title: 'sqlite_master / sqlite_schema Tables',
    severity: 'P1',
    description: 'Прямые запросы к системным таблицам каталога схемы SQLite',
    postgresEquivalent: 'information_schema.tables, information_schema.columns, pg_tables',
    pattern: /\bsqlite_master\b|\bsqlite_schema\b/i,
  },
  locking_and_transactions: {
    id: 'locking_and_transactions',
    title: 'Locking & Transaction Assumptions',
    severity: 'P0',
    description: 'Предположения об однопоточной сериализации SQLite, BEGIN IMMEDIATE, checkpointing',
    postgresEquivalent: 'PostgreSQL MVCC (READ COMMITTED), SELECT ... FOR UPDATE для блокировок строк',
    pattern: /\bBEGIN\s+IMMEDIATE\b|\bSQLITE_BUSY\b|\bwal_checkpoint\b|\bwal_truncate\b/i,
  },
};

/**
 * Directories to exclude from analysis
 */
const EXCLUDED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  '.gemini',
  '.tempmediaStorage',
  '.user_uploaded',
  '.system_generated',
]);

/**
 * Scan a single file for SQLite-specific patterns
 */
export function scanFile(filePath) {
  const content = fs.readFileSync(filePath, 'utf8');
  const lines = content.split(/\r?\n/);
  const findings = [];

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const line = lines[lineIndex];
    const lineNum = lineIndex + 1;

    // Ignore single line comments if they are not SQL comments inside queries
    const trimmed = line.trim();
    if (trimmed.startsWith('//') && !trimmed.includes('SQL') && !trimmed.includes('PRAGMA') && !trimmed.includes('AUTOINCREMENT')) {
      continue;
    }

    for (const [catKey, catDef] of Object.entries(INVENTORY_CATEGORIES)) {
      if (catDef.pattern.test(line)) {
        findings.push({
          categoryId: catKey,
          categoryTitle: catDef.title,
          severity: catDef.severity,
          filePath,
          lineNum,
          lineText: trimmed.slice(0, 200),
          postgresEquivalent: catDef.postgresEquivalent,
        });
      }
    }
  }

  return findings;
}

/**
 * Recursively collect all JS/MJS/TS/SQL files in target directory
 */
export function collectTargetFiles(rootDir, currentDir = rootDir) {
  const files = [];
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });

  for (const entry of entries) {
    if (EXCLUDED_DIRS.has(entry.name)) {
      continue;
    }

    const fullPath = path.join(currentDir, entry.name);

    if (entry.isDirectory()) {
      files.push(...collectTargetFiles(rootDir, fullPath));
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      // Scan server-side JS, MJS, SQL and migration files
      if (ext === '.js' || ext === '.mjs' || ext === '.sql') {
        // Exclude test mocks or temporary scratch files
        if (!entry.name.includes('mock') && !entry.name.startsWith('temp_')) {
          files.push(fullPath);
        }
      }
    }
  }

  return files;
}

/**
 * Run a full inventory scan over the codebase
 */
export function runInventoryScan(rootDir = process.cwd()) {
  const targetRoots = [
    path.join(rootDir, 'server.js'),
    path.join(rootDir, 'src-server'),
    path.join(rootDir, 'scripts'),
  ];

  const filesToScan = [];
  for (const target of targetRoots) {
    if (!fs.existsSync(target)) continue;
    const stat = fs.statSync(target);
    if (stat.isFile()) {
      filesToScan.push(target);
    } else if (stat.isDirectory()) {
      filesToScan.push(...collectTargetFiles(target));
    }
  }

  const allFindings = [];
  const scannedFilesCount = filesToScan.length;

  for (const file of filesToScan) {
    const fileFindings = scanFile(file);
    allFindings.push(...fileFindings);
  }

  // Aggregate findings by category
  const categoryCounts = {};
  for (const catKey of Object.keys(INVENTORY_CATEGORIES)) {
    categoryCounts[catKey] = 0;
  }

  const fileCounts = {};

  for (const finding of allFindings) {
    categoryCounts[finding.categoryId] = (categoryCounts[finding.categoryId] || 0) + 1;
    const relFile = path.relative(rootDir, finding.filePath).replace(/\\/g, '/');
    fileCounts[relFile] = (fileCounts[relFile] || 0) + 1;
  }

  return {
    scannedFilesCount,
    totalFindings: allFindings.length,
    categoryCounts,
    fileCounts,
    findings: allFindings,
  };
}

/**
 * Generate Markdown documentation report for D5.1.1
 */
export function generateMarkdownReport(scanSummary, rootDir = process.cwd()) {
  const { scannedFilesCount, totalFindings, categoryCounts, findings } = scanSummary;

  let md = `# Инвентаризация SQLite-специфичного SQL и Locking Assumptions (D5.1.1)

Дата формирования: ${new Date().toISOString().split('T')[0]}  
Статус: Завершено в рамках этапа D5.1.1  
Просканировано серверных файлов: **${scannedFilesCount}**  
Всего выявлено диалектных SQLite-конструкций: **${totalFindings}**  

---

## 1. Сводная матрица по категориям и критичности (Severity Matrix)

| Категория | Severity | Найдено вхождений | Эквивалент в PostgreSQL |
|---|:---:|:---:|---|
`;

  for (const [catKey, catDef] of Object.entries(INVENTORY_CATEGORIES)) {
    const count = categoryCounts[catKey] || 0;
    md += `| **${catDef.title}** | \`${catDef.severity}\` | **${count}** | ${catDef.postgresEquivalent} |\n`;
  }

  md += `
---

## 2. Анализ Locking Assumptions и модели параллелизма

SQLite и PostgreSQL принципиально отличаются по архитектуре многопоточности и блокировок:

### 2.1 Сериализация записи в SQLite vs MVCC в PostgreSQL

1. **SQLite (текущая модель)**:
   - Единый глобальный писатель (single-writer architecture). Даже в режиме WAL одновременно выполнять транзакцию на запись может ровно одно соединение.
   - В коде используется \`BEGIN IMMEDIATE\`, чтобы гарантировать захват \`RESERVED lock\` на старте транзакции и избежать ошибки \`SQLITE_BUSY (database is locked)\` при последующем \`UPGRADE\` блокировки.
   - Ограничение: долгие операции в транзакции блокируют все остальные пишущие HTTP-запросы клиники.
   - Вспомогательные механизмы: \`PRAGMA busy_timeout = 5000;\` и процедура \`wal_checkpoint(TRUNCATE)\` при автохилинге инцидентов.

2. **PostgreSQL (целевая модель)**:
   - Полноценный **MVCC (Multi-Version Concurrency Control)**.
   - Читатели никогда не блокируют писателей, а писатели не блокируют читателей.
   - Множество одновременных транзакций записи работают параллельно на уровне отдельных строк (**Row-Level Locks**).
   - \`BEGIN IMMEDIATE\` является недопустимым синтаксисом в PostgreSQL; заменяется на стандартный \`BEGIN\` с уровнем изоляции \`READ COMMITTED\` (по умолчанию).
   - Для предотвращения race conditions при одновременном изменении одной строки (например, списание остатка склада или подтверждение счета) в PostgreSQL используется пессимистичная блокировка строки:
     \`\`\`sql
     SELECT id, status, paid_amount FROM clinic_invoices WHERE id = $1 FOR UPDATE;
     \`\`\`

---

## 3. Детальный реестр вхождений по категориям

`;

  for (const [catKey, catDef] of Object.entries(INVENTORY_CATEGORIES)) {
    const catFindings = findings.filter((f) => f.categoryId === catKey);
    md += `### 3.${Object.keys(INVENTORY_CATEGORIES).indexOf(catKey) + 1}. ${catDef.title} (\`${catDef.severity}\`, всего: ${catFindings.length})\n\n`;
    md += `**Описание:** ${catDef.description}  \n`;
    md += `**Стратегия миграции на PostgreSQL:** ${catDef.postgresEquivalent}\n\n`;

    if (catFindings.length === 0) {
      md += `*Вхождений не обнаружено.*\n\n`;
      continue;
    }

    // Show top occurrences and file breakdown
    const fileMap = {};
    for (const f of catFindings) {
      const rel = path.relative(rootDir, f.filePath).replace(/\\/g, '/');
      if (!fileMap[rel]) fileMap[rel] = [];
      fileMap[rel].push(f);
    }

    md += `| Файл | Количество | Примеры строк |\n|---|:---:|---|\n`;
    for (const [fName, list] of Object.entries(fileMap)) {
      const lineNums = list.map((item) => item.lineNum).slice(0, 5).join(', ');
      const suffix = list.length > 5 ? ` (и ещё ${list.length - 5})` : '';
      const sample = list[0].lineText.replace(/\|/g, '\\|');
      md += `| \`${fName}\` | ${list.length} | Строки: ${lineNums}${suffix}<br><code>${sample.slice(0, 80)}</code> |\n`;
    }
    md += `\n`;
  }

  md += `
---

## 4. Архитектурный план перехода (D5.1.2 - D5.1.4)

1. **D5.1.2 (Dual-environment integration tests)**:
   - Внедрение абстракции \`src-server/db/dialect.js\` во все базовые репозитории (\`connection.js\`, \`transactions.js\`, CRUD-сервисы).
   - Запуск интеграционного тестового стенда с поддержкой переключения драйверов:
     \`DB_DIALECT=postgres DATABASE_URL=postgres://heew:pass@localhost:5432/heew_crm\`.
2. **D5.1.3 (Backup, transfer, verification и rollback rehearsal)**:
   - Скрипт трансляции схемы SQLite \`CREATE TABLE\` в PostgreSQL DDL с учётом \`BIGSERIAL\`, \`BOOLEAN\`, \`TIMESTAMPTZ\`.
   - Процесс двунаправленной выгрузки/загрузки данных с верификацией контрольных сумм и хешей записей.
3. **D5.1.4 (Изоляция от AI/Workflow)**:
   - Сохранение строгого запрета на объединение миграции движка БД с экспериментами AI или крупными рефакторингами бизнес-логики.
`;

  return md;
}
