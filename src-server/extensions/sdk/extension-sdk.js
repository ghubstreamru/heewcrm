import fs from "node:fs/promises";
import path from "node:path";
import { validateExtensionManifest } from "../extension-validator.js";
import { signExtensionManifest, verifyExtensionSignature } from "../extension-signer.js";
import { analyzeExtensionManifest } from "../extension-review-service.js";
import { createTestHarness } from "./test-harness.js";

/**
 * Инициализация нового проекта расширения
 * @param {object} params
 * @param {string} params.targetDir - Путь целевой папки
 * @param {string} params.id - Идентификатор расширения (например, ru.vetmed.sms-notifier)
 * @param {string} [params.name] - Название расширения
 * @param {string} [params.description] - Описание расширения
 * @param {string} [params.author] - Автор расширения
 */
export async function initPackage({
  targetDir,
  id,
  name = "New Heew Extension",
  description = "Custom extension for Heew CRM",
  author = "Partner Developer",
}) {
  if (!id || typeof id !== "string") {
    throw new Error("Параметр id обязателен для создания расширения");
  }
  const resolvedDir = path.resolve(targetDir || path.join(process.cwd(), id));

  // Создаем подкаталоги
  await fs.mkdir(resolvedDir, { recursive: true });
  await fs.mkdir(path.join(resolvedDir, "functions"), { recursive: true });
  await fs.mkdir(path.join(resolvedDir, "widgets"), { recursive: true });
  await fs.mkdir(path.join(resolvedDir, "migrations"), { recursive: true });
  await fs.mkdir(path.join(resolvedDir, "tests"), { recursive: true });

  // Манифест по умолчанию
  const manifest = {
    $schema: "https://heew.ru/schemas/extension-v1.json",
    id,
    version: "1.0.0",
    name,
    description,
    author,
    permissions: ["clients.view"],
    declarations: {
      serverFunctions: [
        {
          name: "mainFunction",
          entry: "functions/main.js",
          trigger: "http",
          timeoutMs: 3000,
          description: "Основная серверная функция",
        },
      ],
      uiWidgets: [
        {
          id: "main_widget",
          name: "Виджет расширения",
          entry: "widgets/index.html",
          placement: "record_card",
          targetObject: "pet",
          permissionsRequired: ["clients.view"],
        },
      ],
      lifecycleHooks: {
        onInstall: "onInstallHook",
        onUninstall: "onUninstallHook",
      },
    },
    lifecycleHooks: {
      onInstall: "onInstallHook",
      onUninstall: "onUninstallHook",
    },
    migrations: [],
  };

  // 1. Сохраняем heew-extension.json
  const manifestPath = path.join(resolvedDir, "heew-extension.json");
  await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2), "utf8");

  // 2. Создаем starter функцию functions/main.js
  const mainJsContent = `module.exports = async function(context, { crm, storage, secrets, http, console }) {
  console.info("Выполнение функции mainFunction для клиники:", context.clinicId);
  return {
    success: true,
    message: "Привет из расширения " + context.extensionId,
    timestamp: new Date().toISOString(),
  };
};
`;
  await fs.writeFile(path.join(resolvedDir, "functions", "main.js"), mainJsContent, "utf8");

  // 3. Создаем хуки functions/on-install.js и functions/on-uninstall.js
  const onInstallContent = `module.exports = async function(context, { storage, console }) {
  console.info("Установка расширения:", context.extensionId);
  await storage.set("install_info", {
    installedAt: new Date().toISOString(),
    version: context.extensionVersion,
  });
  return { success: true };
};
`;
  await fs.writeFile(path.join(resolvedDir, "functions", "on-install.js"), onInstallContent, "utf8");

  const onUninstallContent = `module.exports = async function(context, { storage, console }) {
  console.info("Деинсталляция расширения:", context.extensionId);
  await storage.set("uninstalled_at", new Date().toISOString());
  return { success: true };
};
`;
  await fs.writeFile(path.join(resolvedDir, "functions", "on-uninstall.js"), onUninstallContent, "utf8");

  // Добавляем функции хуков в декларации манифеста
  manifest.declarations.serverFunctions.push(
    {
      name: "onInstallHook",
      entry: "functions/on-install.js",
      trigger: "lifecycle",
      timeoutMs: 3000,
    },
    {
      name: "onUninstallHook",
      entry: "functions/on-uninstall.js",
      trigger: "lifecycle",
      timeoutMs: 3000,
    }
  );
  await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2), "utf8");

  // 4. Создаем стартовый виджет widgets/index.html
  const widgetHtml = `<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <title>${name}</title>
  <style>
    body {
      font-family: system-ui, -apple-system, sans-serif;
      margin: 0;
      padding: 16px;
      color: var(--text-foreground, #1e293b);
      background-color: var(--bg-background, #ffffff);
    }
    .card {
      border: 1px solid var(--border-color, #e2e8f0);
      border-radius: 8px;
      padding: 16px;
    }
    button {
      background: var(--primary, #3b82f6);
      color: white;
      border: none;
      padding: 8px 16px;
      border-radius: 6px;
      cursor: pointer;
    }
  </style>
</head>
<body>
  <div class="card">
    <h3>${name}</h3>
    <p>${description}</p>
    <button id="btnAction">Выполнить действие</button>
  </div>
  <script>
    document.getElementById('btnAction').addEventListener('click', () => {
      if (window.HeewExtensionBridge) {
        window.HeewExtensionBridge.showToast({
          message: 'Действие успешно запущено',
          variant: 'success'
        });
      }
    });
  </script>
</body>
</html>
`;
  await fs.writeFile(path.join(resolvedDir, "widgets", "index.html"), widgetHtml, "utf8");

  return {
    success: true,
    directory: resolvedDir,
    manifestPath,
    manifest,
    files: [
      "heew-extension.json",
      "functions/main.js",
      "functions/on-install.js",
      "functions/on-uninstall.js",
      "widgets/index.html",
    ],
  };
}

/**
 * Загрузка манифеста из пути к файлу, директории или объекта
 */
export async function loadManifest(packagePathOrManifest) {
  if (typeof packagePathOrManifest === "object" && packagePathOrManifest !== null) {
    return {
      manifest: packagePathOrManifest,
      packageDir: null,
      manifestPath: null,
    };
  }

  const resolved = path.resolve(String(packagePathOrManifest));
  const stat = await fs.stat(resolved);
  let manifestPath = resolved;
  let packageDir = path.dirname(resolved);

  if (stat.isDirectory()) {
    packageDir = resolved;
    manifestPath = path.join(resolved, "heew-extension.json");
  }

  const raw = await fs.readFile(manifestPath, "utf8");
  const manifest = JSON.parse(raw);
  return { manifest, packageDir, manifestPath };
}

/**
 * Глубокая валидация структуры пакета расширения
 * @param {string|object} packagePathOrManifest
 * @param {object} [options]
 */
export async function validatePackage(packagePathOrManifest, options = {}) {
  const { manifest, packageDir } = await loadManifest(packagePathOrManifest);
  const errors = [];
  const warnings = [];

  // 1. Валидация схемы манифеста
  const schemaValidation = validateExtensionManifest(manifest);
  if (!schemaValidation.valid) {
    errors.push(...schemaValidation.errors);
  }

  // 2. Проверка существования файлов точек входа
  const baseDir = packageDir || options.baseDir || process.cwd();

  // Функции
  const funcs = manifest.declarations?.serverFunctions || [];
  for (const f of funcs) {
    if (f.entry) {
      const entryPath = path.resolve(baseDir, f.entry);
      try {
        await fs.access(entryPath);
      } catch {
        errors.push(`Файл функции entry «${f.entry}» (${f.name}) не найден по пути: ${entryPath}`);
      }
    } else if (!f.code) {
      errors.push(`Для функции «${f.name}» не указан ни entry, ни инлайн-код`);
    }
  }

  // Виджеты
  const widgets = manifest.declarations?.uiWidgets || [];
  for (const w of widgets) {
    if (w.entry) {
      const entryPath = path.resolve(baseDir, w.entry);
      try {
        await fs.access(entryPath);
      } catch {
        errors.push(`Файл виджета entry «${w.entry}» (${w.id}) не найден по пути: ${entryPath}`);
      }
    } else if (!w.html) {
      errors.push(`Для виджета «${w.id}» не указан ни entry, ни html-код`);
    }
  }

  // 3. Анализ рисков и безопасности полномочий
  let securityAnalysis = null;
  try {
    securityAnalysis = analyzeExtensionManifest(manifest);
    if (securityAnalysis.riskLevel === "high") {
      warnings.push(`Пакет классифицирован как высокий риск (факторы: ${securityAnalysis.highRiskItems.join(", ")})`);
    }
  } catch (err) {
    warnings.push(`Ошибка анализа безопасности: ${err.message}`);
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    manifest,
    packageDir,
    securityAnalysis,
  };
}

/**
 * Подписание пакета расширения Ed25519 ключом
 */
export async function signPackage(packagePathOrManifest, privateKeyPem, keyId) {
  const { manifest, manifestPath } = await loadManifest(packagePathOrManifest);

  const signedManifest = signExtensionManifest(manifest, privateKeyPem, keyId);

  if (manifestPath) {
    await fs.writeFile(manifestPath, JSON.stringify(signedManifest, null, 2), "utf8");
  }

  return {
    manifest: signedManifest,
    signature: signedManifest.signature,
    manifestPath,
  };
}

/**
 * Проверка цифровой подписи пакета
 */
export async function verifyPackage(packagePathOrManifest, trustedKeysOrDb) {
  const { manifest } = await loadManifest(packagePathOrManifest);
  return await verifyExtensionSignature(manifest, trustedKeysOrDb);
}

/**
 * Сборка автономного bundle-пакета расширения со всеми встроенными зависимостями
 */
export async function buildPackageBundle(packagePathOrManifest, { outPath = null, baseDir = null } = {}) {
  const { manifest, packageDir } = await loadManifest(packagePathOrManifest);
  const root = packageDir || baseDir || process.cwd();

  const bundleManifest = JSON.parse(JSON.stringify(manifest));
  const filesMap = {};

  // Встраиваем код серверных функций
  // Собираем код серверных функций в карту файлов
  if (bundleManifest.declarations?.serverFunctions) {
    for (const f of bundleManifest.declarations.serverFunctions) {
      if (f.entry) {
        const filePath = path.resolve(root, f.entry);
        try {
          const content = await fs.readFile(filePath, "utf8");
          filesMap[f.entry] = content;
        } catch {
          // Если файл не найден, оставляем как есть
        }
      }
    }
  }

  // Собираем код виджетов в карту файлов
  if (bundleManifest.declarations?.uiWidgets) {
    for (const w of bundleManifest.declarations.uiWidgets) {
      if (w.entry) {
        const filePath = path.resolve(root, w.entry);
        try {
          const content = await fs.readFile(filePath, "utf8");
          filesMap[w.entry] = content;
        } catch {
          // Игнорируем
        }
      }
    }
  }

  const bundle = {
    bundleFormat: "heew-extension-bundle-v1",
    id: bundleManifest.id,
    version: bundleManifest.version,
    builtAt: new Date().toISOString(),
    manifest: bundleManifest,
    files: filesMap,
  };

  if (outPath) {
    const targetFile = path.resolve(outPath);
    await fs.mkdir(path.dirname(targetFile), { recursive: true });
    await fs.writeFile(targetFile, JSON.stringify(bundle, null, 2), "utf8");
  }

  return bundle;
}

export {
  createTestHarness,
};
