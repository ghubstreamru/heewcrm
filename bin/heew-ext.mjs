#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import {
  initPackage,
  validatePackage,
  signPackage,
  verifyPackage,
  buildPackageBundle,
  createTestHarness,
  loadManifest,
} from "../src-server/extensions/sdk/extension-sdk.js";

const args = process.argv.slice(2);
const command = args[0];

function parseFlags(rawArgs) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < rawArgs.length; i++) {
    const arg = rawArgs[i];
    if (arg.startsWith("--")) {
      const key = arg.slice(2);
      const next = rawArgs[i + 1];
      if (next && !next.startsWith("--")) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      positional.push(arg);
    }
  }
  return { flags, positional };
}

async function runCli() {
  const { flags, positional } = parseFlags(args.slice(1));
  const isJson = Boolean(flags.json);

  const log = (level, message, data = null) => {
    if (isJson) return;
    const prefix = `[${level.toUpperCase()}]`;
    console.log(`${prefix} ${message}`);
    if (data) {
      console.log(typeof data === "object" ? JSON.stringify(data, null, 2) : data);
    }
  };

  const outputJson = (data) => {
    if (isJson) {
      console.log(JSON.stringify(data, null, 2));
    }
  };

  try {
    switch (command) {
      case "init": {
        const id = positional[0] || flags.id;
        if (!id) {
          throw new Error("Необходимо указать идентификатор расширения: heew-ext init <id>");
        }
        const targetDir = flags.dir || positional[1] || path.join(process.cwd(), id);
        const name = flags.name || id;

        log("info", `Инициализация нового расширения «${id}» в «${targetDir}»...`);
        const res = await initPackage({ targetDir, id, name, description: flags.description, author: flags.author });
        log("pass", `Расширение успешно инициализировано в каталоге: ${res.directory}`);
        outputJson({ success: true, ...res });
        break;
      }

      case "validate": {
        const target = positional[0] || flags.path || process.cwd();
        log("info", `Валидация пакета расширения по пути: ${target}...`);
        const result = await validatePackage(target);

        if (result.warnings.length > 0) {
          for (const w of result.warnings) {
            log("warning", w);
          }
        }

        if (!result.valid) {
          for (const err of result.errors) {
            log("fail", err);
          }
          outputJson({ success: false, ...result });
          process.exit(1);
        }

        log("pass", `Манифест и структура пакета «${result.manifest.id}» v${result.manifest.version} корректны`);
        outputJson({ success: true, ...result });
        break;
      }

      case "sign": {
        const target = positional[0] || flags.path || process.cwd();
        const keyPath = flags.key;
        if (!keyPath) {
          throw new Error("Необходимо указать путь к приватному ключу: --key <path-to-private-key.pem>");
        }
        const keyId = flags["key-id"] || "developer-key";
        const privateKeyPem = await fs.readFile(path.resolve(keyPath), "utf8");

        log("info", `Подписание пакета «${target}» ключом «${keyId}»...`);
        const signed = await signPackage(target, privateKeyPem, keyId);
        log("pass", `Пакет успешно подписан цифровой подписью Ed25519 (дайджест: ${signed.signature.canonicalDigest})`);
        outputJson({ success: true, signature: signed.signature });
        break;
      }

      case "verify": {
        const target = positional[0] || flags.path || process.cwd();
        let trustedKey = null;
        if (flags["public-key"] || flags.key) {
          const keyPath = flags["public-key"] || flags.key;
          trustedKey = await fs.readFile(path.resolve(keyPath), "utf8");
        }

        log("info", `Проверка цифровой подписи пакета по пути: ${target}...`);
        const check = await verifyPackage(target, trustedKey ? [{ public_key_pem: trustedKey, status: "active" }] : null);

        if (!check.valid) {
          log("fail", `Проверка подписи не пройдена: ${check.reason}`);
          outputJson({ success: false, ...check });
          process.exit(1);
        }

        log("pass", `Цифровая подпись пакета действительна (keyId: ${check.keyId || "custom"}, дайджест: ${check.canonicalDigest})`);
        outputJson({ success: true, ...check });
        break;
      }

      case "pack": {
        const target = positional[0] || flags.path || process.cwd();
        const out = flags.out || path.join(target, "bundle.json");

        log("info", `Сборка автономного bundle-пакета из: ${target}...`);
        const bundle = await buildPackageBundle(target, { outPath: out });
        log("pass", `Bundle успешно собран: ${out} (встроено файлов: ${Object.keys(bundle.files).length})`);
        outputJson({ success: true, bundleFile: out, filesCount: Object.keys(bundle.files).length });
        break;
      }

      case "test": {
        const target = positional[0] || flags.path || process.cwd();
        log("info", `Запуск партнерского тестового стенда для: ${target}...`);
        const { manifest, packageDir } = await loadManifest(target);
        const harness = createTestHarness({ manifest, packageDir });

        let passed = 0;
        let failed = 0;

        // 1. Тест хука onInstall
        log("info", "Тестирование хука жизненного цикла onInstall...");
        const installRes = await harness.runLifecycleHook("onInstall");
        if (installRes.status === "failed") {
          log("fail", `onInstall завершился с ошибкой: ${installRes.error}`);
          failed++;
        } else {
          log("pass", `onInstall выполнен успешно (${installRes.durationMs || 0} ms)`);
          passed++;
        }

        // 2. Тестирование серверных функций
        const funcs = manifest.declarations?.serverFunctions || [];
        for (const f of funcs) {
          if (f.trigger === "lifecycle") continue;
          log("info", `Выполнение функции «${f.name}» (триггер: ${f.trigger})...`);
          const fnRes = await harness.invokeFunction(f.name, {
            trigger: { type: f.trigger || "http" },
            payload: { test: true },
          });

          if (fnRes.status === "failed" || fnRes.status === "timed_out") {
            log("fail", `Функция «${f.name}» завершилась с ошибкой: ${fnRes.error}`);
            failed++;
          } else {
            log("pass", `Функция «${f.name}» выполнена успешно (${fnRes.durationMs} ms)`);
            passed++;
          }
        }

        // 3. Тест хука onUninstall
        log("info", "Тестирование хука жизненного цикла onUninstall...");
        const uninstallRes = await harness.runLifecycleHook("onUninstall");
        if (uninstallRes.status === "failed") {
          log("fail", `onUninstall завершился с ошибкой: ${uninstallRes.error}`);
          failed++;
        } else {
          log("pass", `onUninstall выполнен успешно (${uninstallRes.durationMs || 0} ms)`);
          passed++;
        }

        log("info", `Результаты локального тестирования: Пройдено ${passed}, Ошибок ${failed}`);
        outputJson({ success: failed === 0, passed, failed });
        if (failed > 0) {
          process.exit(1);
        }
        break;
      }

      default:
        console.log(`Использование: heew-ext <команда> [параметры]

Команды:
  init <id> [--name <name>] [--dir <path>]     Создать каркас нового расширения
  validate [<path>]                            Проверить манифест и целостность файлов
  sign [<path>] --key <pem> [--key-id <id>]    Подписать манифест ключом Ed25519
  verify [<path>] [--key <pem>]                Проверить цифровую подпись манифеста
  pack [<path>] [--out <file.json>]            Собрать автономный bundle-пакет
  test [<path>]                                Запустить функции в локальном Test Harness
`);
        process.exit(command ? 1 : 0);
    }
  } catch (err) {
    log("fail", err.message);
    if (isJson) {
      console.log(JSON.stringify({ success: false, error: err.message }, null, 2));
    }
    process.exit(1);
  }
}

runCli();
