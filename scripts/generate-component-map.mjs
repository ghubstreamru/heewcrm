import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const srcDir = path.join(root, "src");
const outputFile = path.join(root, "component-map.json");

console.log("\x1b[36m🧩 Сканирование компонентов фронтенда...\x1b[0m");

const components = [];

function scanDir(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      scanDir(fullPath);
    } else if (entry.isFile() && (entry.name.endsWith(".tsx") || entry.name.endsWith(".jsx"))) {
      analyzeComponent(fullPath);
    }
  }
}

function analyzeComponent(filePath) {
  const relPath = path.relative(root, filePath).replace(/\\/g, "/");
  const content = fs.readFileSync(filePath, "utf8");
  const name = path.basename(filePath, path.extname(filePath));

  // 1. Определение типа компонента
  let type = "component";
  if (relPath.includes("/pages/") || relPath.endsWith("-page.tsx") || relPath.endsWith("Page.tsx")) {
    type = "page";
  } else if (relPath.includes("/modal") || relPath.endsWith("-modal.tsx")) {
    type = "modal";
  } else if (relPath.includes("/form") || relPath.endsWith("-form.tsx")) {
    type = "form";
  } else if (relPath.includes("/ui/")) {
    type = "ui-primitive";
  }

  // 2. Поиск используемых API эндпоинтов
  const apiMatches = content.match(/["'`]\/api\/[^"'`\s]+["'`]/g) || [];
  const apis = [...new Set(apiMatches.map((m) => m.replace(/["'`]/g, "")))];

  // 3. Поиск хуков
  const hookMatches = content.match(/\buse[A-Z][a-zA-Z0-9]+\b/g) || [];
  const hooks = [...new Set(hookMatches.filter((h) => !["useState", "useEffect", "useCallback", "useMemo", "useRef", "useId"].includes(h)))];

  // 4. Поиск роутов / страниц
  const routeMatch = content.match(/path:\s*["'`](\/[^"'`]*)["'`]/) || content.match(/<Route\s+path=["'`](\/[^"'`]*)["'`]/);
  const route = routeMatch ? routeMatch[1] : undefined;

  components.push({
    name,
    type,
    file: relPath,
    route,
    apis,
    customHooks: hooks,
    linesCount: content.split("\n").length
  });
}

scanDir(srcDir);

// Группировка
const pages = components.filter((c) => c.type === "page");
const modals = components.filter((c) => c.type === "modal");
const forms = components.filter((c) => c.type === "form");
const other = components.filter((c) => !["page", "modal", "form"].includes(c.type));

const map = {
  generatedAt: new Date().toISOString(),
  totalComponents: components.length,
  summary: {
    pages: pages.length,
    modals: modals.length,
    forms: forms.length,
    other: other.length
  },
  pages,
  modals,
  forms,
  all: components
};

fs.writeFileSync(outputFile, JSON.stringify(map, null, 2), "utf8");

console.log(`\x1b[32m✅ Просканировано ${components.length} компонентов!\x1b[0m`);
console.log(`   • Страниц (Pages):     ${pages.length}`);
console.log(`   • Модалок (Modals):    ${modals.length}`);
console.log(`   • Форм (Forms):        ${forms.length}`);
console.log(`   • Примитивов и виджетов: ${other.length}`);
console.log(`\x1b[32m💾 Карта сохранена в: ${outputFile}\x1b[0m`);