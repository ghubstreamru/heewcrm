import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const serverFile = path.join(root, "server.js");
const outputFile = path.join(root, "api-catalog.json");

console.log("\x1b[36m🔍 Сканирование API маршрутов бэкенда...\x1b[0m");

const content = fs.readFileSync(serverFile, "utf8");
const lines = content.split("\n");

const routes = [];
const routeRegex = /app\.(get|post|put|delete|patch)\(\s*["'`]([^"'`]+)["'`]/i;
const permissionRegex = /requirePermission\(\s*["'`]([^"'`]+)["'`]\)|requireAnyPermission\(\s*([^)]+)\)/i;

for (let i = 0; i < lines.length; i++) {
  const line = lines[i];
  const match = line.match(routeRegex);
  if (match) {
    const method = match[1].toUpperCase();
    const endpoint = match[2];

    // Ищем permissions в текущей и следующих 3 строках
    const chunk = lines.slice(i, i + 4).join(" ");
    let permission = "public / session";
    const permMatch = chunk.match(permissionRegex);
    if (permMatch) {
      permission = permMatch[1] || permMatch[2].replace(/["'`\s]/g, "");
    } else if (chunk.includes("requireClinicUser")) {
      permission = "authenticated clinic user";
    }

    routes.push({
      method,
      endpoint,
      permission,
      line: i + 1
    });
  }
}

// Группируем по префиксам
const grouped = {};
for (const r of routes) {
  const prefix = r.endpoint.split("/")[2] || "root";
  if (!grouped[prefix]) grouped[prefix] = [];
  grouped[prefix].push(r);
}

const catalog = {
  generatedAt: new Date().toISOString(),
  totalEndpoints: routes.length,
  groupsCount: Object.keys(grouped).length,
  groups: grouped,
  allRoutes: routes
};

fs.writeFileSync(outputFile, JSON.stringify(catalog, null, 2), "utf8");

console.log(`\x1b[32m✅ Найдено ${routes.length} API эндпоинтов в ${Object.keys(grouped).length} модулях!\x1b[0m`);
console.log(`\x1b[32m💾 Каталог сохранен в: ${outputFile}\x1b[0m\n`);

console.log("\x1b[36m📊 Сводка по основным модулям API:\x1b[0m");
for (const [group, items] of Object.entries(grouped)) {
  console.log(`   • \x1b[1m/api/${group}\x1b[0m -> ${items.length} эндпоинтов`);
}