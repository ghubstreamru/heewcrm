import ts from "typescript";
import path from "node:path";
import fs from "node:fs";

const root = path.resolve(import.meta.dirname, "..");
const tsConfigPath = path.join(root, "tsconfig.app.json");

const args = process.argv.slice(2);
if (args.length === 0 || args[0] === "--help" || args[0] === "-h") {
  console.log(`
\x1b[36m======================================================================\x1b[0m
\x1b[1m🧠 TS-Intel — TypeScript Code Intelligence CLI для AI (LSP)\x1b[0m
\x1b[36m======================================================================\x1b[0m

Использование:
  node ts-intel.mjs <команда> [аргументы] [опции]

Команды:
  errors [файл]               - Полная диагностика типов TypeScript (быстрее tsc)
  refs <символ> [файл]        - Найти ВСЕ места использования символа по проекту
  def <символ> [файл]         - Найти определение и сигнатуру символа
  inspect <файл>              - Экспортируемые типы, интерфейсы и функции файла

Опции:
  --json                      - Вывести результат в формате чистого JSON

Примеры:
  node ts-intel.mjs errors
  node ts-intel.mjs refs Client
  node ts-intel.mjs def useClient
  node ts-intel.mjs inspect src/types.ts --json
  `);
  process.exit(0);
}

const cmd = args[0].toLowerCase();
let targetSymbol = args[1];
let isJson = args.includes("--json");

// Читаем tsconfig
let fileNames = [];
let options = {
  target: ts.ScriptTarget.ESNext,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  jsx: ts.JsxEmit.ReactJSX,
  allowJs: true,
  noEmit: true
};

if (fs.existsSync(tsConfigPath)) {
  const configFile = ts.readConfigFile(tsConfigPath, ts.sys.readFile);
  const parsed = ts.parseJsonConfigFileContent(configFile.config, ts.sys, root);
  fileNames = parsed.fileNames;
  options = { ...options, ...parsed.options, noEmit: true };
} else {
  // Рекурсивный поиск ts/tsx
  function findFiles(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory() && !["node_modules", "dist", ".git"].includes(e.name)) findFiles(full);
      else if (e.isFile() && /\.(ts|tsx)$/.test(e.name)) fileNames.push(full);
    }
  }
  findFiles(path.join(root, "src"));
}

const program = ts.createProgram(fileNames, options);
const checker = program.getTypeChecker();

if (cmd === "errors") {
  const diagnostics = ts.getPreEmitDiagnostics(program);
  const errors = [];

  for (const d of diagnostics) {
    let file = "unknown";
    let line = 0;
    let col = 0;
    if (d.file) {
      const pos = d.file.getLineAndCharacterOfPosition(d.start);
      file = path.relative(root, d.file.fileName).replace(/\\/g, "/");
      line = pos.line + 1;
      col = pos.character + 1;
    }
    const message = ts.flattenDiagnosticMessageText(d.messageText, "\n");
    errors.push({ file, line, col, code: `TS${d.code}`, message });
  }

  if (isJson) {
    console.log(JSON.stringify(errors, null, 2));
  } else {
    console.log(`\x1b[36m======================================================================\x1b[0m`);
    console.log(`\x1b[1m🔍 ДИАГНОСТИКА ТИПОВ TYPESCRIPT (${errors.length} ошибок):\x1b[0m`);
    console.log(`\x1b[36m======================================================================\x1b[0m`);
    if (errors.length === 0) {
      console.log(`\x1b[32m✨ Ошибок типов не обнаружено! Все типы 100% валидны.\x1b[0m`);
    } else {
      errors.slice(0, 20).forEach((e) => {
        console.log(`\x1b[31m• [${e.code}] ${e.file}:${e.line}:${e.col}\x1b[0m\n  ${e.message}\n`);
      });
      if (errors.length > 20) console.log(`\x1b[90m...и еще ${errors.length - 20} ошибок\x1b[0m`);
    }
  }
  process.exit(errors.length === 0 ? 0 : 1);
}

if (cmd === "inspect") {
  const targetFile = args[1] ? path.resolve(root, args[1]) : fileNames[0];
  const sourceFile = program.getSourceFile(targetFile);
  if (!sourceFile) {
    console.error(`Файл не найден: ${targetFile}`);
    process.exit(1);
  }

  const exports = [];
  ts.forEachChild(sourceFile, (node) => {
    if (ts.isFunctionDeclaration(node) && node.name) {
      exports.push({ kind: "Function", name: node.name.text, line: sourceFile.getLineAndCharacterOfPosition(node.pos).line + 1 });
    } else if (ts.isInterfaceDeclaration(node)) {
      exports.push({ kind: "Interface", name: node.name.text, line: sourceFile.getLineAndCharacterOfPosition(node.pos).line + 1 });
    } else if (ts.isTypeAliasDeclaration(node)) {
      exports.push({ kind: "TypeAlias", name: node.name.text, line: sourceFile.getLineAndCharacterOfPosition(node.pos).line + 1 });
    } else if (ts.isVariableStatement(node)) {
      node.declarationList.declarations.forEach((d) => {
        if (d.name) exports.push({ kind: "Variable/Const", name: d.name.getText(sourceFile), line: sourceFile.getLineAndCharacterOfPosition(node.pos).line + 1 });
      });
    }
  });

  if (isJson) {
    console.log(JSON.stringify(exports, null, 2));
  } else {
    console.log(`\x1b[36m📄 Символы файла [${path.relative(root, targetFile)}]:\x1b[0m`);
    exports.forEach((e) => console.log(`   • \x1b[33m[${e.kind}]\x1b[0m \x1b[1m${e.name}\x1b[0m (строка ${e.line})`));
  }
  process.exit(0);
}

if (cmd === "refs" || cmd === "def") {
  const symName = targetSymbol;
  if (!symName) {
    console.error("Укажите имя символа (например: node ts-intel.mjs refs Client)");
    process.exit(1);
  }

  const matches = [];

  for (const sf of program.getSourceFiles()) {
    if (sf.isDeclarationFile || sf.fileName.includes("node_modules")) continue;

    function visit(node) {
      if (ts.isIdentifier(node) && node.text === symName) {
        const pos = sf.getLineAndCharacterOfPosition(node.getStart());
        const rel = path.relative(root, sf.fileName).replace(/\\/g, "/");
        const lineText = sf.text.split("\n")[pos.line].trim();
        matches.push({
          file: rel,
          line: pos.line + 1,
          col: pos.character + 1,
          snippet: lineText
        });
      }
      ts.forEachChild(node, visit);
    }
    visit(sf);
  }

  if (isJson) {
    console.log(JSON.stringify(matches, null, 2));
  } else {
    console.log(`\x1b[36m======================================================================\x1b[0m`);
    console.log(`\x1b[1m🔍 НАЙДЕНО ${matches.length} ССЫЛОК НА СИМВОЛ [${symName}]:\x1b[0m`);
    console.log(`\x1b[36m======================================================================\x1b[0m`);
    matches.forEach((m) => {
      console.log(`\x1b[33m${m.file}:${m.line}:${m.col}\x1b[0m -> \x1b[90m${m.snippet}\x1b[0m`);
    });
  }
}