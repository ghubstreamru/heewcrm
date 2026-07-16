# Инструкция AI-агентам Heew CRM

Актуализировано: 2026-07-16.

Этот файл — единственная инструкция для AI-агентов проекта. Он отслеживается Git и не должен содержать пароли, приватные ключи, cookie, production database, токены или machine-specific реквизиты.

## 1. Цель продукта

Heew — самостоятельная metadata-driven CRM для ветеринарных клиник. Она сочетает:

- защищенное клиническое и финансовое ядро;
- настраиваемые объекты, поля, relations, views и layouts;
- безопасные no-code workflow;
- permission-aware AI chat, builder и agents;
- tenant isolation, аудит и управляемый lifecycle данных.

Twenty используется как ориентир платформенной гибкости. Vetmanager используется только как референс ветеринарных сценариев. Запрещено создавать техническую зависимость от их закрытых API, копировать production-данные или проектировать Heew как прокси конкурента.

## 2. Источники истины

1. `AGENTS.md` — правила работы и безопасности.
2. `ROADMAP.md` — единственная очередь, архитектура, задачи, цели и Definition of Done.
3. Код и миграции — источник фактически реализованного поведения.
4. `src-server/permissions/catalog.js` — источник существующих permission codes.
5. `package.json` — источник доступных команд проверок.
6. `README.md` — запуск и краткий обзор, но не очередь задач.

Если старый комментарий, commit message или иной текст противоречит roadmap, действует `ROADMAP.md`. Нельзя объявлять функцию реализованной только по документации: нужны код и проверки.

## 3. Порядок начала каждой задачи

1. Полностью прочитать `AGENTS.md` и релевантный раздел `ROADMAP.md`.
2. Найти первый незавершенный пункт в разделе «Ближайшая очередь без вариантов», если пользователь не указал другой пункт явно.
3. Проверить `git status --short`; чужие и несвязанные изменения не трогать.
4. Найти существующий код через `rg`/`rg --files` до проектирования нового слоя.
5. Проверить текущую схему, API, permissions, tests и UI выбранного домена.
6. Сформулировать вертикальный срез и его границы.
7. Если решение меняет модель хранения или публичный контракт, сначала добавить ADR непосредственно в соответствующий пункт `ROADMAP.md` либо в кодовую миграцию с пояснением. Отдельный MD не создавать.
8. Реализовать весь безопасный срез, а не оставлять пустые экраны или неиспользуемые таблицы.
9. Выполнить проверки пропорционально риску.
10. Обновить checkbox и фактический результат в `ROADMAP.md` только после успешной проверки.

## 4. Управление scope

- Пользовательская задача имеет приоритет над общей очередью, если она не нарушает безопасность и явно меняет приоритет.
- Исправления P0 — утечка данных, потеря данных, обход permissions, недоступность production — могут прерывать roadmap.
- Нельзя начинать несколько XL-модулей одновременно без явного решения пользователя.
- Нельзя добавлять object-specific no-code инфраструктуру, если задача должна решаться metadata registry.
- Текущий `client_custom_fields` — compatibility-пилот. До этапа миграции допустимы только bugfix, validation, безопасность и сохранение данных.
- Новый код не должен расширять legacy write path relations, formulas, conditional visibility или field-level permissions.

## 5. Архитектурные правила

### 5.1 Общая структура

- Backend остается модульным монолитом, пока roadmap явно не потребует разделения.
- Общая инфраструктура постепенно выносится из `server.js` в `src-server` без одновременной рискованной переписи продукта.
- Public API сохраняется через adapters во время миграций.
- UI, API, import, workflow и AI должны читать одну опубликованную metadata schema.
- Системные и пользовательские объекты используют общие definitions, но могут иметь разные data storage adapters.

### 5.2 Metadata

- У каждого object/field/relation есть immutable internal code после публикации.
- Labels, descriptions, icons и presentation settings можно менять.
- Protected system definitions нельзя destroy или преобразовать в несовместимый тип.
- Поле хранит data type отдельно от value source.
- Не смешивать relation, formula, rollup, visibility, required condition, default и workflow trigger.
- Пользовательский SQL и JavaScript в основном runtime запрещены.
- Expressions используют allowlist функций и операторов, имеют type checking и обнаружение циклов.

### 5.3 Relations

- Foreign reference хранит ID, а не имя.
- Backend валидирует tenant обеих записей.
- One-to-many является двумя сторонами одной relation definition.
- Many-to-many использует явный junction object.
- Деактивированная связанная запись сохраняется в истории, но не предлагается для нового выбора.
- Изменение label не ломает API code или существующую связь.

### 5.4 Lifecycle

- По умолчанию: active → deactivated → restored или destroyed.
- Destroy разрешен только для уже деактивированного пользовательского объекта/поля/записи.
- Перед destroy рассчитывается impact report: values, relations, views, layouts, workflow, API dependencies.
- Protected medical, financial, issued document и audit data не удаляются пользовательским schema builder.
- Любое опасное действие имеет явное подтверждение и аудит.

### 5.5 Views и layouts

- Видимость поля в таблице принадлежит view, а не field definition.
- View хранит type, columns, widths, order, filters, sort, group, sharing, owner, favorite и position.
- Layout хранит tabs/widgets и может зависеть от роли.
- Обязательные клинические/финансовые блоки protected и не исчезают из всех layouts.
- Personal view не меняет shared view других сотрудников.

### 5.6 Workflow

- Workflow versioned: draft, tested, published, deactivated.
- Trigger и actions используют immutable metadata codes.
- Runs содержат schema version и step-by-step log.
- Side effects имеют idempotency key.
- Loop protection обязательна для record-updated triggers.
- HTTP actions используют секреты из server-side vault, а не из body workflow.
- Code node не включать до появления изолированного runtime и отдельного security review.

### 5.7 AI

- AI не получает прямой SQL или полный database access.
- Каждый агент имеет роль, object/field permissions и allowlist tools.
- Контекст страницы не отменяет permissions.
- Write/schema/workflow действия сначала возвращают preview и diff.
- Медицинские, финансовые, массовые и destructive действия требуют human approval.
- AI audit хранит initiator, agent, model, tools, input record IDs, output, tokens/cost и result status; чувствительный текст редактируется по retention policy.
- Врач остается автором подтвержденного диагноза, назначения и медкарты.
- Нужны evaluation datasets, regression checks и защита от prompt injection, содержащегося в CRM-данных.

## 6. Ветеринарные доменные инварианты

- Питомец и клиент — разные сущности; питомец может менять владельца с неизменяемой историей.
- Прием связан с клиникой, филиалом, клиентом, питомцем, временем и при необходимости врачом/ресурсом.
- Перенос приема сохраняет исходное и новое состояние, автора и причину.
- Медкарта, дополнение и выданный документ версионируются; старое содержимое не переписывается молча.
- Клиническое решение не подменяется AI-выводом.
- Счет, оплата, возврат и кассовая операция имеют самостоятельный audit trail.
- Склад после полноценной реализации строится на движениях и партиях, а не на редактировании одного остатка.
- Вакцинация связана с препаратом/партией, пациентом, врачом и датами, когда складской контур это поддержит.
- Деактивация сотрудника не уничтожает его исторические приемы, документы и relations.

## 7. Tenant isolation и permissions

- Tenant определяется только серверной session, не принимается доверенно из body/query.
- Каждый SELECT/UPDATE/DELETE динамических и системных данных ограничивается clinic ID.
- Relation validation проверяет обе стороны в одном tenant.
- UI-guard не заменяет backend permission check.
- Owner имеет гарантированный административный доступ и не может случайно лишить клинику последнего владельца.
- Object permissions и field permissions применяются к UI, API, import, export, workflow, dashboard и AI.
- Поле с `no access` не должно попадать даже в скрытый JSON, audit payload или AI prompt.
- Отрицательные permission tests обязательны.

## 8. Безопасность и секреты

- Не коммитить `.env`, SQLite, backup, SSH-ключи, пароли, cookie, API tokens и integration secrets.
- `AGENTS.md` остается обезличенным. Локальные production-реквизиты хранятся вне репозитория.
- Не печатать секреты в terminal output, логах, screenshots или финальном сообщении.
- Пароли хешируются bcrypt; session tokens хранятся только как SHA-256 hashes.
- Изменяющие production-запросы защищаются same-origin/CSRF-политикой.
- Upload проверяется по tenant, типу, размеру и правам; для зрелого файлового контура нужны antivirus и object storage.
- External webhooks подписываются, имеют replay protection, retry policy и delivery log.
- Никогда не использовать production database для smoke-тестов.

## 9. Работа с данными и миграциями

- Миграция идемпотентна и безопасна при повторном запуске.
- Перед необратимым преобразованием должен существовать backup/restore plan.
- Production database нельзя заменять файлом из Git или локальной среды.
- Для крупных преобразований применять expand → backfill → dual-read verification → switch write owner → contract.
- Dual write без reconciliation и единственного write owner запрещен.
- Backfill проверяется count, tenant totals, orphan checks и контрольными выборками.
- Feature flag выключается без удаления новых данных.
- Удалять legacy schema можно только после подтвержденного периода совместимости.

## 10. Backend и API

- Использовать parameterized SQL.
- Валидация выполняется backend-ом независимо от frontend.
- API errors имеют стабильный безопасный формат и не раскрывают stack/SQL.
- Pagination и limits обязательны для списков.
- Bulk и external write используют idempotency keys.
- DTO не возвращает скрытые поля.
- Audit correlation ID связывает HTTP request, job, workflow и AI run.
- REST является первым schema-driven API; GraphQL не вводить до стабилизации metadata и permissions.

## 11. Frontend и UX

- Следовать существующей дизайн-системе и компонентам проекта.
- Не создавать новую визуальную парадигму для одного экрана.
- Обязательные состояния: loading, empty, error, forbidden, archived/deactivated.
- Destructive action объясняет последствия и требует подтверждения.
- Schema changes показывают preview и impact report.
- Формы доступны с клавиатуры, имеют labels и понятные validation messages.
- Таблицы не должны терять выбранные filters/views после обычного обновления данных.
- Проверять desktop и узкий экран, длинные русские labels и пустые значения.
- Не скрывать отсутствие backend-функции декоративной кнопкой.

## 12. Файлы и Git

- Для поиска сначала использовать `rg` и `rg --files`.
- Для ручных изменений использовать `apply_patch`.
- Не перезаписывать пользовательские изменения и не применять `git reset --hard`/`git checkout --` без явного запроса.
- Не коммитить и не пушить без запроса пользователя.
- После работы проверить `git diff --check` и `git status --short`.
- Временные database, archives, screenshots и dev processes удалить/остановить.
- Новые Markdown-файлы не создавать: постоянные продуктовые решения добавляются в `ROADMAP.md`, правила — в `AGENTS.md`, запуск — в `README.md`.

## 13. Проверки

### 13.1 Базовые

```bash
npm run lint
npm run build
node --check server.js
npm run test:auth
npm run test:permissions
```

### 13.2 Профильные

| Область | Команда |
|---|---|
| клиенты и custom fields | `npm run test:clients` |
| питомцы и клинический профиль | `npm run test:pets` |
| приемы и расписание | `npm run test:appointments` |
| счета, оплаты и касса | `npm run test:billing` |
| вакцинации | `npm run test:vaccinations` |
| dashboard и метрики | `npm run test:dashboard` |
| задачи и звонки | `npm run test:tasks` |
| телефония/webhooks | `npm run test:telephony` |

Запускать все тесты, затронутые изменением. Изменение общего metadata, permissions, session, migration или tenant helper требует базовых тестов плюс клиентов и минимум одного второго домена.

### 13.3 Browser QA

- Владелец: полный разрешенный сценарий.
- Ограниченная роль: разрешенный read/use сценарий.
- Отрицательный сценарий: запрещенное управление schema/данными.
- Новая пустая клиника.
- Клиника с существующими legacy/custom значениями.
- Console warning/error отсутствуют или объяснены.

## 14. Definition of Done

Задача не завершена, пока одновременно не выполнено:

- достигнут пользовательский результат пункта roadmap;
- schema/migration и rollback strategy готовы;
- backend и frontend используют согласованный контракт;
- tenant isolation и permissions покрыты отрицательными тестами;
- опасные действия аудируются;
- UI содержит все обязательные состояния;
- профильные проверки прошли;
- browser QA проведен пропорционально риску;
- roadmap обновлен фактами и checkbox;
- временные артефакты удалены;
- production не изменен без явного запроса.

## 15. Production

- Деплой выполняется только по явному запросу пользователя.
- Перед деплоем проверить рабочее дерево и состав файлов.
- Выполнить обязательные проверки из раздела 13.
- Создать backup по локальной production-инструкции, не помещая его в Git.
- Не заменять production SQLite.
- После деплоя проверить service status, HTTPS, API binding, миграции, ключевые роли и console.
- При ошибке остановиться, сохранить данные и применить согласованный rollback; не импровизировать destructive reset.

## 16. Формат итогового сообщения

1. Результат для пользователя.
2. Какие пункты roadmap завершены или продвинуты.
3. Какие проверки прошли.
4. Что не делалось: deploy, commit, внешние сообщения — если применимо.
5. Следующий конкретный пункт из roadmap.
