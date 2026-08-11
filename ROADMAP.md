# Дорожная карта Heew CRM

Актуализировано: 2026-07-16.

## Стратегия

Heew перестраивается из набора жестко заданных экранов в metadata-driven ветеринарную CRM. Клиника сможет без программиста создавать поля, связи, представления, объекты и автоматизации, а AI будет понимать эту модель и работать только в рамках выданных прав.

Twenty используется как ориентир платформенной гибкости. Vetmanager остается источником ветеринарных рабочих сценариев. Heew не копирует их код, не зависит от их API и сохраняет собственное защищенное клиническое и финансовое ядро.

`ROADMAP.md` — единственный продуктовый, архитектурный и технический источник истины. Правила исполнения находятся в `AGENTS.md`. README содержит только обзор и запуск.

## Внешние продуктовые ориентиры

- [Twenty Data Model](https://docs.twenty.com/getting-started/core-concepts/data-model) — объекты, поля и relations;
- [Twenty Layout](https://docs.twenty.com/getting-started/core-concepts/layout) — views и record layouts;
- [Twenty Workflows](https://docs.twenty.com/user-guide/workflows/overview) — triggers, actions, versions и runs;
- [Twenty AI](https://docs.twenty.com/getting-started/core-concepts/ai) — permission-aware chat и agents;
- [Twenty Permissions](https://docs.twenty.com/user-guide/permissions-access/capabilities/permissions) — object/field permissions;
- [Vetmanager](https://help.vetmanager.ru/) — только референс ветеринарных рабочих сценариев.

Исследования конкурентов не являются технической зависимостью. Импорт из другой CRM возможен только из файлов, переданных пользователем, или через отдельно согласованный нейтральный интеграционный контракт.

## Неподвижные принципы

1. Системные объекты `client`, `pet`, `appointment`, `medical_record`, `invoice`, `payment`, `vaccination`, `membership` и `audit` нельзя разрушить пользовательской настройкой.
2. Отображаемые названия изменяемы, опубликованные внутренние `code` и API identifiers неизменяемы.
3. Любое удаление проходит `deactivate → restore` и только затем отдельный `destroy` с отчетом о последствиях.
4. Связи хранят ID и кардинальность; имя сотрудника, клиента или питомца не копируется в текстовое поле.
5. UI, API, импорт, workflow и AI получают схему из одного metadata registry.
6. Пользовательский SQL и JavaScript не выполняются в основном приложении.
7. AI использует отдельную роль и типизированные инструменты; опасные действия требуют preview, diff и подтверждение.
8. Каждый запрос и фоновой процесс ограничен клиникой; права проверяются backend.
9. Медицинские решения, платежи, возвраты и юридически значимые документы подтверждаются человеком.
10. Production SQLite не заменяется при деплое; миграции обратимы или имеют проверенный план восстановления.

## Правило исполнения

Работа выполняется строго сверху вниз. Можно параллельно исправлять только P0-дефекты безопасности, потерю данных и поломки production. Новые специальные поля и отдельные конструкторы для конкретных экранов не создаются, если задачу должен решить общий metadata-слой.

Каждый пункт получает полный вертикальный срез: схема и миграция, backend, frontend, tenant isolation, permissions, аудит, empty/error states, smoke-тесты и браузерная проверка владельца и ограниченной роли.

## Текущая подтвержденная база продукта

Переделка начинается не с пустого проекта. Существующие рабочие сценарии сохраняются и постепенно подключаются к metadata registry:

- cookie-auth, memberships, tenant isolation, системные и пользовательские роли;
  - UX-дополнение 2026-07-24: страница авторизации получила двухколоночную desktop-композицию с локальным полноразмерным ветеринарным изображением без текстового наложения и отдельной рабочей областью формы; на узком экране изображение скрывается, а форма занимает доступную ширину без horizontal overflow. Контракт входа, выбор кабинета и разрешенная регистрация не изменялись. Проверены lint, production build, syntax, auth (17) и permissions (37); browser QA подтвердил desktop 1440 × 900 и mobile 390 × 844.
- backend permission guards, frontend route guards и tenant-scoped аудит;
- клиенты и питомцы как нормализованные сущности, архивирование и история владельцев;
- расширенные профили, согласия, документы, клиническая шапка и timeline питомца;
- приемы в календаре, kanban и списке, конфликты, переносы, результаты и повторный визит;
- графики врачей, шаблоны смен, отсутствия, кабинеты, оборудование и ресурсы;
  - Фактически 2026-07-20: управление графиками врачей вынесено из модального окна в самостоятельное рабочее место внутри расписания. Основной режим показывает фильтруемый и массово выбираемый список сотрудников рядом с горизонтальной матрицей на четыре недели, быстрый шаблон применяется через выбор ячейки, а точная настройка выполняется в контекстном desktop-инспекторе/mobile bottom sheet без модального окна. Отдельный режим покрытия показывает число врачей, ночные смены и приемы вне графика по дням. Permission-aware сценарий применения цикла атомарно создает дневные, ночные, 2/2, 5/2 и произвольные повторения на выбранный период с предварительным расчетом смен, tenant validation, overlap protection и аудитом.
  - UX/role-коррекция 2026-07-20: список специалистов и новые назначения/смены определяются по активной назначенной системной роли `owner` или `doctor`, а не по legacy-типу membership, поэтому владелец доступен в клиническом графике, а администраторы и сотрудники с пользовательскими ролями туда не попадают. Шапка рабочего места собрана в явные группы режима, филиала, периода, шаблона и действий; список получил достаточную ширину для длинных русских имен, более плотные строки и выровненный иконкой checkbox.
  - ADR: повторяющийся график материализуется в существующие `doctor_schedule_intervals`, а не становится вторым источником истины. Клиент передает рассчитанные UTC-интервалы в ограниченный `POST /api/doctor-schedules/pattern`; backend заново валидирует филиал, врачей, длительность и пересечения, затем создает весь набор одной транзакцией. Это сохраняет единый read/write contract календаря и допускает rollback отключением нового endpoint/UI без преобразования данных.
- медицинские карты, версии, дополнения, назначения, вложения и клинические шаблоны;
- задачи и звонки с ответственными, сроками, статусами и историей;
  - ADR UX-TASK-WORKQUEUE (2026-07-20): `clinic_tasks` остаётся единым write owner только для человеческих поручений с ответственным и сроком, которые не имеют собственного доменного lifecycle. Обращение регистратуры, appointment, follow-up plan, communication delivery и intervention плана лечения не дублируются задачей; задача допустима только как явная передача ручного действия между контурами. `/tasks` сохраняется как compatibility route, но пользовательская модель разделяется на личную очередь «Мои дела» и управленческий «Контроль поручений». Список получает server-side scope, точные агрегаты и pagination; рабочий день врача читает только назначенные ему активные поручения. DTO скрывает недоступный связанный контекст согласно permissions, а terminal статусы поручения не переоткрываются. Additive API можно откатить возвратом прежнего UI/обработчиков без миграции данных; новые статусы и история сохраняются.
  - Фактически 2026-07-21: раздел переосмыслен как очередь ручных действий: владелец получил «Контроль поручений» с областями «Мне поручено / Создано мной / Вся клиника», врач — персональные «Мои дела» без глобальной очереди по умолчанию. Точные active/overdue/today агрегаты, сроковые группы и pagination считаются backend-ом; отмена требует причины и сохраняет историю, terminal поручение нельзя переоткрыть. Назначение ограничено активными сотрудниками, callback без клиента отклоняется, связанный DTO очищается по permissions. Активные личные поручения встроены в рабочий день врача, а навигация и глобальный поиск используют предметные labels. Проверены lint, production build, syntax, tasks (17), auth (17), permissions (37), dashboard/layouts, telephony (13), clinical episodes/treatment plans (43), client operations и reception (18). Browser QA на изолированной копии БД подтвердил владельца, врача, empty/filled states, desktop и 390 px без horizontal overflow и чистую console; schema migration не потребовалась.
- услуги, цены, счета, оплаты, кассовые смены и базовые складские остатки;
- вакцинации, справочник вакцин и напоминания;
- печатные формы с версиями и неизменяемыми выданными снимками;
- управленческий дашборд на реальных tenant-scoped данных;
- глобальный поиск и сохраненные настройки ключевых таблиц;
- пилот типизированных пользовательских полей клиентов и настраиваемых колонок.

При миграции запрещено ухудшать эти сценарии или терять существующие данные. Если новый общий renderer пока слабее специализированного экрана, переключение остается под feature flag.

## Целевая архитектурная модель

### Control plane

- `object_definitions` — системные и пользовательские объекты;
- `field_definitions` — типы, источники, validation, defaults и lifecycle;
- `relation_definitions` — двусторонние связи и cardinality;
- `view_definitions` — table/kanban/calendar, filters, sort, group и sharing;
- `layout_definitions` — tabs, widgets и protected blocks карточки;
- `workflow_definitions` — versioned graph автоматизаций;
- `ai_agent_definitions` — роли, skills, tools и structured outputs;
- единый schema version и metadata audit log.

### Data plane

- защищенные медицинские и финансовые объекты продолжают использовать нативные таблицы;
- пользовательские объекты используют общий tenant-scoped storage;
- relation values всегда содержат IDs;
- typed values должны поддерживать фильтрацию, сортировку, uniqueness и индексацию;
- UI, API, import, workflow и AI читают одну опубликованную schema version;
- SQLite поддерживается на текущем этапе, но ADR обязан оставить проверяемый путь к PostgreSQL.

### Execution plane

- фоновые jobs выполняют импорт, workflow, отчеты, webhooks и AI runs;
- каждое выполнение имеет tenant, initiator, schema version, status, attempts и audit correlation ID;
- side effects идемпотентны;
- retries ограничены и не создают дубли;
- секреты не попадают в metadata, workflow payload, логи или frontend.

## Карта последовательных релизов

Оценка относительная и уточняется после ADR и технического spike. Этап не начинается целиком: внутри него задачи выполняются небольшими вертикальными срезами по указанному порядку.

| Релиз | Состав | Зависит от | Размер | Пользовательский результат |
|---|---|---|---|---|
| R0 | этап 0 | — | S | безопасно зафиксирован переход от пилота к новой архитектуре |
| R1 | этап 1 | R0 | L | единый registry системных объектов и полей |
| R2 | этап 2 | R1 | M/L | пилот мигрирован, «Менеджер клиента» работает как relation |
| R3 | этап 3 | R2 | XL | server-side views, table/kanban/calendar и layouts |
| R4 | этапы 4–5 | R3 | XL | пользовательские объекты, conditions, formulas и rollups |
| R5 | этапы 6–7 | R4 | XL | полевые права, импорт, API и webhooks динамической схемы |
| R6 | этап 8 | R5 | XL | визуальные workflow с версиями и журналом запусков |
| R7 | этап 9 | R6 | XL | permission-aware AI chat, builder и agents |
| R7.1 | этап 8.4 | R7 | L | понятный конструктор сценариев без программирования на существующих безопасных действиях |
| R7.2 | этап 9.5 | R7.1 | XL | глобальный AI Copilot на рабочих страницах с поиском и подтверждаемыми действиями |
| R7.3 | `D1.1`, `D1.6`, `D1.9` и расширение 8.4/9.5 | R7.2 | L/XL | внешние сообщения, согласия и полный lifecycle повторных визитов подключены как новые capabilities |
| R8 | этап 10 | R7.3 | XL | версионируемая extension platform |

Доменные потоки D1–D5 привязываются к первому релизу, который дает им нужный фундамент. Например, сообщение клиенту может быть выполнено до custom objects, но AI-routing сообщений — только после workflow и AI permissions.

## Этап 0 — остановить архитектурное расхождение

Цель: зафиксировать новый фундамент до дальнейшего расширения пилота.

- [x] `0.1` Провести сверку объектов, fields, relations, views, permissions, workflow, AI и Apps Twenty.
- [x] `0.2` Описать целевую metadata-driven модель Heew и ветеринарные ограничения.
- [x] `0.3` Реализовать пилот типизированных полей и видимых колонок клиентов.
- [x] `0.4` Консолидировать продуктовую документацию в единый `ROADMAP.md` и правила исполнения в `AGENTS.md`.
- [x] `0.5` Запретить дальнейшее расширение `client_custom_fields` специальными свойствами вне плана миграции.
  - Фактически: legacy API принимает только `name`, `fieldType`, `options` и скалярные значения; новые свойства, типы, изменение типа и структурированные значения отклоняются контрактными проверками без расширения схемы.
- [x] `0.6` Снять снимок текущих API-контрактов, таблиц и пользовательских значений для проверки будущей миграции.
  - Фактически: read-only CLI фиксирует версию legacy API, колонки, foreign keys и индексы обеих таблиц, tenant-scoped counts и детерминированные SHA-256 definitions/values; сырые имена полей и пользовательские значения в отчет не попадают.
- [x] `0.7` Описать ADR хранения метаданных и пользовательских значений: SQLite сейчас, совместимость с будущим PostgreSQL.

  **ADR 0.7 — metadata control plane и typed data plane. Статус: принято 2026-07-16.**

  **Контекст.** Системные медицинские и финансовые записи уже находятся в нормализованных таблицах, а пилот `client_custom_fields` использует отдельный EAV-контур. Новая модель должна дать одну опубликованную схему для UI/API/import/workflow/AI, не переносить защищенные сущности в универсальный JSON, поддерживать tenant isolation и позволить перейти с SQLite на PostgreSQL без смены публичных identifiers.

  **Решение.**

  - Metadata хранится в нормализованных tenant-scoped таблицах `metadata_schema_versions`, `object_definitions`, `field_definitions`, `relation_definitions` и `metadata_change_log`. У логической definition стабильный UUID и immutable `code`; изменяемые labels, presentation и допустимые настройки сохраняются ревизиями, привязанными к schema version. Runtime читает только одну атомарно опубликованную версию клиники, draft не влияет на рабочие данные.
  - Protected system definitions устанавливаются для каждой клиники из версионируемого code manifest. Они используют те же definitions, что custom objects, но их storage binding разрешается только серверным allowlisted adapter. Metadata не содержит произвольный SQL, имя таблицы или исполняемый код.
  - Нативные `clients`, `pets`, appointments, medical, finance, memberships и audit остаются владельцами своих данных. Registry описывает их поля, а adapter переводит immutable field code в заранее реализованное чтение/запись. Существующие числовые IDs и публичные API сохраняются.
  - Пользовательские записи хранятся в `custom_records` с обязательными `clinic_id`, `object_definition_id`, status, schema version, actor/timestamps и opaque UUID. Значения хранятся в `custom_record_values`; одна строка содержит `field_definition_id` и ровно один typed slot: text, scaled integer, boolean, date или UTC datetime. Произвольный JSON не является основным value storage.
  - `number`, `money` и `percent` используют масштабированное целое и фиксированный `numeric_scale` из опубликованной field revision. API принимает/возвращает каноническую decimal string, чтобы не зависеть от IEEE-754. Money дополнительно хранит currency policy поля/объекта. Date имеет формат `YYYY-MM-DD`, datetime нормализуется в UTC; timezone остается presentation/context настройкой.
  - Select хранит immutable option code, multi-select — отдельные строки membership, file — ссылку на файловую сущность. Actor и relation не маскируются под text: они используют отдельные relation values с target object/record ID. Backend перед записью проверяет существование, активность и одинаковый tenant обеих сторон.
  - Для фильтрации и сортировки создаются составные индексы `clinic_id + field_definition_id + typed value`. Уникальные поля получают nullable canonical `unique_key`, заполняемый только для definitions с uniqueness, и database unique index по tenant/field/key. Нормализация key выполняется одним backend-компонентом и одинаково тестируется для обоих диалектов.
  - Field с `no access` отсекается registry/query layer до формирования DTO, audit payload, export или AI context. Query builder принимает только опубликованные codes и allowlisted operators; пользовательский SQL запрещен.
  - Новые metadata IDs и custom record IDs являются UUID: SQLite хранит canonical UUID в `TEXT`, PostgreSQL — в `UUID`, публичный API всегда использует строку. Boolean адаптируется `INTEGER 0/1` ↔ `boolean`; scaled numbers — `INTEGER`/`BIGINT`; date/datetime проходят через типизированный repository и не зависят от SQLite-функций.
  - Domain repositories не используют `rowid`, `last_insert_rowid`, `INSERT OR REPLACE`, SQLite JSON-функции, `COLLATE NOCASE` или `PRAGMA` вне migration/introspection слоя. Parameterized queries, transaction boundaries и conflict handling имеют SQLite- и PostgreSQL-реализации с общими contract tests.

  **Миграция и rollback.**

  1. Expand: идемпотентно создать новые таблицы и индексы, не меняя legacy API/write owner; снять baseline `0.6` и backup.
  2. Backfill: перенести definitions/values tenant за tenant и сохранить явное соответствие legacy field ID → UUID; проверить counts, checksums, orphan records и контрольные выборки.
  3. Verify: legacy остается единственным write owner, новый adapter работает в shadow read и сравнивает нормализованный результат. Неконтролируемого dual write нет.
  4. Switch: после успешной reconciliation атомарно назначить новый adapter единственным write owner; старый публичный API продолжает работать через compatibility adapter. UI включается отдельным clinic feature flag.
  5. Contract: legacy-таблицы и adapter удаляются только после подтвержденного периода совместимости, повторного baseline и backup/restore rehearsal.
  6. До switch rollback выключает shadow read/UI и возвращает старый runtime без преобразования данных. После switch откат UI допустим, но write owner остается новым; возврат записи в legacy разрешен только через отдельно проверенную reverse migration, иначе новые значения будут потеряны.

  **Последствия.** Общий typed storage сложнее простого JSON и требует registry/query compiler, зато дает проверяемые permissions, индексы, uniqueness и переносимость. ADR определяет новые metadata-таблицы; полная миграция существующего приложения и SQLite-specific SQL остается отдельным этапом `D5.1`.
- [x] `0.8` Добавить feature flags для нового metadata UI и безопасного поэтапного переключения клиник.
  - Фактически: allowlisted `metadata_registry_read`, `metadata_shadow_read`, `metadata_ui` и `metadata_write` хранятся tenant-scoped и по умолчанию выключены; зависимости блокируют небезопасный порядок переключения, clinic staff читает только effective state, rollout доступен super admin с подтверждением, причиной и аудитом целевой клиники, а `HEEW_METADATA_KILL_SWITCH=1` выключает все effective flags без потери сохраненной конфигурации.

Критерий выхода: пилот стабилен, новые функции не увеличивают архитектурный долг, миграционный путь зафиксирован.

## Этап 1 — ядро метаданных

Цель: единый реестр объектов и полей для UI, API, workflow и AI.

### 1.1 Реестр объектов

- [x] `1.1.1` Создать `object_definitions` с tenant scope, типом `system/custom`, immutable code, labels, icon, description и lifecycle status.
  - Фактически: добавлена идемпотентная expand-миграция и tenant-scoped repository с UUID definitions, уникальным `clinic_id + code`, проверяемыми типами/status, изменяемой presentation и DB-trigger, запрещающим перенос definition между клиниками или изменение code. Legacy write owners не переключались; rollback выполняется отключением будущего registry read без удаления additive-таблицы. Контрактные smoke-тесты покрывают повторный запуск, tenant isolation, конфликт code, валидацию и immutable identity.
- [x] `1.1.2` Зарегистрировать системные объекты: клиент, питомец, прием, медкарта, счет, платеж, сотрудник, филиал и задача.
  - Фактически: версионируемый server-side manifest устанавливает девять системных definitions для каждой существующей клиники при старте и для новой клиники внутри её создания. Повторная установка обновляет только presentation системных definitions, не создаёт дубликаты и отклоняет конфликт с custom definition; UUID и строки остаются tenant-scoped, а нативные таблицы продолжают владеть рабочими данными.
- [x] `1.1.3` Пометить системные объекты и критические поля как protected.
  - ADR: protection является отдельным server-owned признаком definition, а не выводится только из `definition_type` или изменяемого label. Все записи системного manifest получают `is_protected = 1`; снять protection, сменить тип, деактивировать, destroy или удалить такую запись запрещают DB constraints/triggers независимо от будущего API. Критические поля задаются versioned server-side manifest по immutable object/field codes и при появлении `field_definitions` устанавливаются как protected тем же контрактом. Миграция additive и повторяемая; rollback — отключить registry read, не удаляя признак и защитные triggers.
  - Фактически: идемпотентная миграция добавляет `is_protected`, backfill системных definitions и DB-защиту от снятия флага, смены типа, destructive status и удаления; versioned manifest фиксирует critical field codes всех девяти системных объектов до материализации `field_definitions`. Отрицательные smoke-тесты проверяют защиту на уровне БД и tenant isolation.
- [x] `1.1.4` Добавить версии схемы и журнал изменений метаданных.
  - ADR: у каждой клиники хранится монотонная `metadata_schema_version`; каждая фактическая мутация definition в той же транзакции один раз увеличивает версию и добавляет append-only change event с entity type/id/code, action и безопасным JSON snapshot. Повторный system-manifest install без фактического изменения не создаёт версии. Это control-plane change log, а не замена пользовательского security audit из `1.3.5`; rollback — прекратить чтение журнала, сохранив additive-таблицы.
  - Фактически: DB-triggers атомарно ведут tenant-scoped `metadata_schema_versions` и append-only `metadata_change_log` для create/update/delete, repository выдаёт текущую версию и пагинируемый журнал, а повторный manifest install не создаёт ложных событий.
- [x] `1.1.5` Создать backend metadata registry с кешированием и явной инвалидизацией.
  - Фактически: object registry кеширует immutable snapshots по tenant, id, code и набору statuses, очищает tenant cache после собственных мутаций и предоставляет явные `invalidate(clinicId)`/`invalidateAll()` для внешних publish/install путей. Smoke-тест подтверждает управляемую stale-read границу и обновление после invalidation.

### 1.2 Реестр полей

- [x] `1.2.1` Создать `field_definitions`: owner object, code, label, description, data type, source, cardinality, default, validation, status.
  - ADR: `field_definitions` является tenant-scoped control-plane таблицей со стабильным UUID и уникальным `clinic + owner object + code`; composite foreign key запрещает привязать поле к объекту другой клиники. `default` и `validation` хранятся как проверяемые JSON-конфигурации, а не исполняемый код или пользовательский SQL. System critical fields идемпотентно материализуются из versioned manifest как `source = system`, `is_protected = 1`; legacy tables остаются единственным владельцем рабочих значений. Field create/update/delete атомарно используют общий `metadata_schema_version` и append-only change log; rollback до switch — отключение registry read без удаления additive-таблицы.
  - Фактически: additive schema хранит owner object, immutable code, presentation, data type, value source, cardinality, bounded JSON default/validation, protection и lifecycle status; composite FK и repository проверяют tenant обеих definitions. Critical fields девяти системных объектов устанавливаются для существующих и новых клиник, protected type/cardinality/source/status нельзя разрушить через SQL, повторная установка не создаёт ложных schema versions. Tenant-scoped registry кеширует immutable DTO и поддерживает явную invalidation; legacy data/write paths не переключались.
- [x] `1.2.2` Поддержать text, long text, number, money, percent, boolean, date, datetime, select и multi-select.
  - ADR: базовый type contract живёт в одном backend-компоненте и одинаково используется schema registry, будущими API/import/workflow adapters и тестами. `number`/`money`/`percent` принимают canonical decimal string и проверяемый scale без IEEE-754; `date` принимает реальную календарную дату `YYYY-MM-DD`, `datetime` требует timezone и нормализуется в UTC ISO. Select options имеют immutable code и изменяемый label/status, значение хранит code; multi-select хранит уникальный упорядоченный список codes. Default имеет только `none` или типизированный `constant`; неизвестные config keys и неподдерживаемые типы отклоняются backend-ом. Это пока control-plane/value-codec contract без переключения legacy write owner.
  - Фактически: единый backend codec нормализует definitions, typed defaults и входные значения десяти базовых типов; decimal scale, реальные даты, timezone, boolean, text limits и active select options проверяются без неявных преобразований. Field registry принимает только уже поддержанные базовые manual types, автоматически задаёт `many` для multi-select, сохраняет канонические configs и отклоняет phone/relation до следующих этапов. Контрактные тесты покрывают положительные и отрицательные значения, inactive/duplicate options, tenant-safe registry persistence и отсутствие изменений legacy данных.
- [x] `1.2.3` Поддержать phone, email, URL, file, actor и relation.
  - ADR: `phone` хранится только как явный E.164, `email` — как bounded canonical address, `url` — только абсолютный HTTP(S) URL без credentials. `file`, `actor` и `relation` хранят opaque record ID, никогда path/name/label; перед новой записью общий async reference codec требует server-side resolver, существование, active status и совпадение session clinic. Историческое чтение деактивированной ссылки разрешается отдельным флагом без разрешения нового выбора. Field definition не хранит target relation и пользовательский relation field нельзя создать через manual source до `relation_definitions` этапа `2.2`; системные native relations и codec используют тот же ID-контракт без переключения legacy write owner.
  - Фактически: общий backend codec канонизирует phone/email/URL и проверяет file/actor/relation через обязательный server-side resolver с tenant и active validation; отрицательные тесты закрывают чужую клинику, отсутствующую и деактивированную запись, неверный ID и небезопасный URL. Field registry принимает manual phone/email/URL/file/actor, но не позволяет обойти будущий relation engine ручным relation field; системные relation definitions используют тот же ID-контракт. Legacy значения и write paths не переключались.
- [x] `1.2.4` Разделить system, manual, dictionary, relation, formula и rollup sources.
  - ADR: source описывает владельца создания и способ получения значения отдельно от data type. `system` создаёт только server manifest и читает native storage; `manual` создаёт field registry и хранит введённое значение; `dictionary` создаёт dictionary engine и хранит option code; `relation` создаёт relation engine и хранит ID; `formula` и `rollup` создают только соответствующие безопасные expression engines и возвращают вычисляемое значение без constant default. Обычный field API не может выдавать себя за engine; до реализации engine его sources остаются валидируемым закрытым контрактом, а не декоративным write path. Additive DB-triggers закрепляют совместимость source, type, cardinality, default и protection; rollback — отключение нового registry path без изменения legacy values.
  - Фактически: единый immutable source registry фиксирует creation owner, value mode, допустимые data types/cardinality/default для всех шести sources. System manifest и manual registry используют этот контракт; dictionary/relation/formula/rollup отклоняются при попытке создания через manual API. DB-triggers не позволяют обойти правила прямым несовместимым INSERT/UPDATE, контрактные и интеграционные тесты покрывают все sources. Legacy write owner не переключался, пользовательские формулы и rollup runtime не включались.
- [x] `1.2.5` Добавить уникальность, обязательность и безопасные ограничения длины/диапазона.
  - ADR: `is_required` и `is_unique` являются отдельными опубликованными свойствами field definition, а не неявными правилами UI. Required запрещает `null` и пустые scalar/collection values через общий backend codec. Unique допустим только для одиночного сохраняемого значения; formula/rollup и cardinality `many` не могут объявляться unique. До появления общего data plane это проверяемый control-plane contract; при этапе `2.1`/custom records фактическая уникальность значений реализуется каноническим nullable `unique_key` и tenant-scoped database index согласно ADR `0.7`, а не frontend-проверкой. Text/long text используют hard limits и code-point length, numeric/money/percent — canonical decimal strings, scale и optional minimum/maximum со сравнением через scaled integer без IEEE-754. Миграция additive добавляет flags с безопасным `false` default и пересоздаёт только change-log triggers; rollback — отключить registry read, сохранив колонки и legacy values.
  - Фактически: идемпотентная миграция добавляет `is_required`/`is_unique`, DB-triggers блокируют несовместимые definitions и пустой required default, change log включает оба признака. Registry валидирует flags и диапазоны, общий value codec автоматически применяет required и типизированные ограничения; smoke-тесты покрывают null/empty, many+unique, numeric boundaries, прямой SQL bypass, tenant-safe persistence и schema snapshots. Legacy values/write owner не переключались.
- [x] `1.2.6` Ввести стабильные API names и проверку конфликтов/зарезервированных имен.
  - ADR: immutable `code` object/field definition является единственным canonical API name; отдельная изменяемая или дублирующая колонка `api_name` не создаётся. Registry DTO явно публикует `apiName = code`, а create contract принимает `apiName` и временно совместимый `code`; если переданы оба, они должны совпадать после canonical normalization. Custom object names проверяются против server-owned control-plane route names, custom field names — против обязательных record/envelope names; system manifest использует тот же синтаксический контракт, но имеет явный server-only bypass для зарезервированных системных definitions. DB-triggers дублируют reserved-name запрет для прямого custom INSERT. Конфликт canonical name ограничен текущим tenant для object и текущим tenant + owner object для field. Миграция additive и не меняет legacy API; rollback — прекратить публиковать alias `apiName`, сохранив immutable `code`.
  - Фактически: общий backend-модуль задаёт canonical syntax и server-owned reserved sets для object/field API names; object и field registry публикуют immutable `apiName`, принимают совместимые `apiName`/`code`, отклоняют mismatch и возвращают безопасную scoped conflict error до INSERT. System manifests проходят тот же validator с явным trusted bypass, а DB-triggers блокируют reserved custom names при прямом SQL. Smoke-тесты покрывают object tenant scope, field owner scope, system/custom conflicts, reserved names, compatibility input, immutable identity и DB bypass. Новая колонка и переключение legacy API/write owner не потребовались.

### 1.3 Жизненный цикл и безопасность

- [x] `1.3.1` Реализовать deactivate/restore для полей с сохранением значений.
  - ADR: lifecycle field definition использует status transition `active → deactivated → active`; transition меняет только `status`/`updated_at`, не меняет UUID, immutable API name, owner, type, configs и не удаляет definition или значения. Новая custom definition всегда создаётся active. Protected system field нельзя деактивировать, а `destroyed` является terminal и не участвует в restore; переход в него будет доступен только отдельному destroy use case `1.3.2`. Repository выполняет tenant-scoped conditional UPDATE, инвалидирует cache и возвращает обновлённый immutable snapshot; DB-trigger дублирует state machine для прямого SQL. Каждая успешная смена статуса создаёт обычную schema version/change-log запись; security audit с actor/reason добавляется в `1.3.5`. До миграции data plane сохранение значений означает отсутствие DELETE/перезаписи legacy/custom values; rollback — restore деактивированных definitions.
  - Фактически: field registry предоставляет tenant-scoped `deactivate`/`restore` с atomic status predicate, безопасными ошибками для wrong state/protected/terminal definition и явной cache invalidation. DB lifecycle triggers разрешают только active/deactivated round trip, требуют active при создании custom field и до `1.3.2` блокируют любой переход в destroyed. UUID, API name, owner, type, defaults, validation и constraint flags сохраняются; legacy/custom values не читаются и не изменяются. Smoke-тесты покрывают tenant isolation, protected field, повторные операции, active-only lists, сохранение snapshot/config, schema version/change log и прямой SQL bypass.
- [x] `1.3.2` Разрешить destroy только деактивированного пользовательского поля.
  - ADR: destroy field definition является необратимым status transition `deactivated → destroyed`, а не физическим `DELETE`. Он допустим только для tenant-scoped unprotected custom definition; active field сначала должно пройти явную deactivate, system/protected field отклоняется, destroyed definition terminal и не восстанавливается/не редактируется. UUID и API name остаются занятыми для истории, references и будущей reconciliation; definition/config и legacy/custom values не удаляются этим шагом. Repository использует conditional UPDATE и cache invalidation, DB lifecycle trigger разрешает только deactivated→destroyed, отдельный trigger запрещает физический DELETE любых field definitions. Impact report/confirmation добавляется в `1.3.3`, actor security audit — в `1.3.5`. Rollback самого destroy отсутствует; до вызова rollback заключается в restore деактивированного field.
  - Фактически: field registry получил tenant-scoped `destroy`, использующий общий atomic transition helper и разрешающий только deactivated unprotected definition. Lifecycle migration пересоздаёт прежний trigger идемпотентно, разрешает deactivated→destroyed, блокирует active→destroyed и любые изменения terminal definition; отдельный DB-trigger запрещает физический DELETE custom fields, protected DELETE остаётся запрещён существующей защитой. Destroyed API name нельзя использовать повторно, UUID/config/default/validation и change-log snapshots сохраняются, legacy/custom values не изменяются. Smoke-тесты покрывают wrong tenant/state, protected field, terminal restore/edit, name reuse, physical DELETE, direct SQL bypass и полную последовательность schema changes.
- [x] `1.3.3` Перед destroy показывать количество значений, views, workflow и relations, которые будут затронуты.
  - ADR: destroy выполняется только по свежему tenant-scoped impact report для deactivated custom field. Report содержит safe field identity/status, текущую metadata schema version, non-negative counts `values`, `relations`, `views`, `workflows`, total и opaque process-local HMAC confirmation token; record values, labels связанных сущностей и иные sensitive payloads не возвращаются. Источники counts подключаются через обязательный allowlisted inspector contract соответствующих модулей; пока data plane/relation/view/workflow tables не существуют, встроенные inspectors возвращают проверяемый ноль и не угадывают будущую схему. Destroy повторно строит report и сравнивает token: отсутствие token, рестарт процесса, изменение field/schema или counts делает preview stale и блокирует действие. Token подтверждает только свежесть preview, не заменяет session permission, human confirmation и security audit. Rollback до destroy — не выполнять подтверждение; после destroy отсутствует согласно `1.3.2`.
  - Фактически: field registry предоставляет `getDestroyImpact` с allowlisted injectable inspectors и безопасным immutable report: field identity, schema version, четыре counts, total, `canDestroy` и server-issued HMAC token. Counts валидируются как non-negative safe integers, неизвестные inspector categories отклоняются, wrong tenant возвращает null, active/protected/destroyed states блокируются. `destroy` повторно вычисляет report и требует совпадающий token; missing token и presentation/schema/count changes делают preview stale. Smoke-тесты покрывают ненулевые counts всех категорий, отсутствие raw dependency data, invalid inspector/count, frozen DTO, wrong tenant/status, missing/stale/fresh token и сохранение данных после terminal transition.
- [x] `1.3.4` Запретить destroy protected definitions.
  - Фактически: protected system object/field definitions защищены на всех слоях: registry impact/destroy отклоняет protected field до построения confirmation token, lifecycle repository не меняет status, DB triggers запрещают deactivated/destroyed status, снятие protection, смену system type/source и физический DELETE. System manifest остаётся единственным server-owned путём установки/обновления presentation и всегда восстанавливает active protected invariant. Отрицательные smoke-тесты покрывают object и field direct SQL destroy/delete, registry deactivate/impact/destroy, tenant isolation и terminal lifecycle custom definitions.
- [x] `1.3.5` Аудировать создание, изменение, деактивацию, восстановление и destroy.
  - ADR: пользовательская security audit trail остаётся в общем tenant-scoped `audit_log` и не объединяется с техническим `metadata_change_log`. Каждая custom object/field mutation требует явный server-owned actor context с clinic/account/membership и непустой причиной; membership повторно валидируется по tenant, account и active state внутри той же database transaction, что и mutation. События используют действия `create`, `update`, `deactivate`, `restore`, `destroy`, отдельные entity types object/field definition, текущую schema version и минимальные безопасные before/after snapshots без record values, field configs и confirmation token; destroy дополнительно сохраняет только агрегированный impact. Журнал append-only, а ошибка аудита откатывает mutation. System manifest install не маскируется под пользовательское действие. Миграция additive создаёт индекс и защитные triggers; rollback — отключить registry write path, сохранив уже записанный audit.
  - Фактически: object create/update и field create/update/deactivate/restore/destroy атомарно создают actor-attributed audit event; missing context, пустая причина, banned/wrong-account/cross-tenant membership и неуспешная mutation не оставляют ни изменения definition, ни ложного события. Audit API продолжает использовать существующий `audit.view` и tenant filter. Smoke-тесты покрывают оба типа definitions, пять lifecycle actions, before/after/schema version, безопасный destroy impact, отсутствие token/values, tenant isolation, rollback при подмене actor и запрет UPDATE/DELETE журнала.

Критерий выхода: системный объект клиента полностью описывается metadata registry, но продолжает использовать нативную таблицу данных.

## Этап 2 — миграция клиентского пилота и настоящие relations

Цель: доказать общую модель на работающем объекте без потери данных.

### 2.1 Миграция пилота

- [x] `2.1.1` Перенести определения `client_custom_fields` в общий `field_definitions`.
  - ADR: миграция выполняется по схеме expand → backfill → verify → switch → contract. Стабильная mapping-таблица связывает numeric legacy field ID с UUID общего field definition; существующие определения помечаются `legacy_backed`, новые после switch создаются только через metadata registry. Значения переносятся в типизированные nullable slots с инвариантом exactly-one, а внешний numeric API остаётся adapter-ом до contract. Write owner определяется сохранённым tenant flag и не возвращается на legacy при global kill switch, чтобы не возник dual write. Contract разрешён только после switch, минимум 14 дней совместимости, проверенного backup, успешной reconciliation и actor-attributed audit; rollback до contract — выключить metadata read, сохранив новые таблицы и единственного write owner.
- [x] `2.1.2` Перенести или совместимо связать существующие значения.
- [x] `2.1.3` Сохранить старые API-контракты через временный adapter.
- [x] `2.1.4` Добавить проверку количества и контрольных сумм до/после миграции.
- [ ] `2.1.5` После периода совместимости удалить legacy write path.
  - Фактически: additive migration, backfill, typed values, старый numeric DTO/API adapter, tenant-scoped count/checksum/orphan reconciliation и metadata write-owner path реализованы и покрыты legacy/metadata/kill-switch тестами. Contract gate реализован и протестирован на искусственно выдержанном окне, но фактический legacy write path намеренно не удалён: обязательные 14 дней совместимости в реальной среде ещё не прошли, backup и production switch не выполнялись.

### 2.2 Relation engine

- [x] `2.2.1` Создать `relation_definitions` с target object, обеими labels и кардинальностью.
  - ADR: relation definition хранит immutable code, source/target object UUID, labels обеих сторон, cardinality, status и protection. `many_to_one` читается с обратной стороны как `one_to_many`; `many_to_many` допустим только с явным опубликованным custom junction object и сохраняет UUID junction record. Полиморфные record references не получают ложные database FK: backend resolver allowlist проверяет tenant, существование и active status обеих сторон до записи. Deactivate relation value сохраняет историю; inactive target возвращается в историческом read, но запрещён для нового link. Protected definitions не меняются и не удаляются физически.
- [x] `2.2.2` Поддержать many-to-one и one-to-many как две стороны одной связи.
- [x] `2.2.3` Поддержать many-to-many через явный junction object.
- [x] `2.2.4` Валидировать tenant и существование связанной записи backend-ом.
- [x] `2.2.5` Сохранять историческую ссылку на деактивированную запись, но исключать ее из нового выбора.
  - Фактически: идемпотентные relation tables/registry реализуют обе стороны many-to-one, явный junction для many-to-many, tenant/existence/status validation, idempotent linking, historical deactivation и защищённые system relations. Smoke-тесты покрывают cardinality, cross-tenant/unknown/inactive targets, историю, junction и DB protection.

### 2.3 «Менеджер клиента»

- [x] `2.3.1` Создать relation клиента на `clinic_membership`.
  - ADR: «Менеджер клиента» является protected system relation `client → clinic_membership`, а не колонкой клиента и не копией имени. Read DTO собирает актуальные account/membership/role/avatar только при `clients.manager.view`; options включают лишь active non-client memberships текущей клиники. Изменение требует отдельного `clients.manager.manage`, tenant/status validation и audit. Default выбирает active creator, затем manager role, затем owner; обычный update клиента не меняет relation без явного manager field.
- [x] `2.3.2` Показывать только активных сотрудников текущей клиники.
- [x] `2.3.3` Настроить default: создатель клиента или менеджер филиала.
- [x] `2.3.4` Добавить отображение имени, роли и аватара без копирования текста.
- [x] `2.3.5` Проверить права чтения/изменения владельца, руководителя, регистратора и врача.
  - Фактически: backend routes, permissions и адаптивный блок карточки клиента показывают live имя/роль/avatar и archived состояние исторического manager; owner/manager/registrar могут назначать, doctor имеет read-only доступ. API negative tests проверяют запрещённое изменение и отсутствие скрытого manager DTO, browser QA подтверждает owner write, doctor read-only, узкий экран и чистую console.

Критерий выхода: «Менеджер клиента» работает как связь, а старые пользовательские значения пережили миграцию.

## Этап 3 — универсальные представления

Цель: отделить данные объекта от способа их отображения.

### 3.1 View definitions

- [x] `3.1.1` Создать `view_definitions`: object, type, owner, visibility, name, icon, position и status.
  - ADR: view definition получает tenant-scoped UUID и обязательные ссылки на опубликованный object definition и membership-владельца; object и renderer type (`table`, `kanban`, `calendar`) после создания неизменяемы, а owner, `personal/shared`, name, icon, position и lifecycle status изменяемы с новой schema version и actor-attributed audit. Таблица additive и не переключает существующие `user_table_preferences`/localStorage: до `3.1.5` они остаются write owner старых сохранённых наборов. Физическое удаление запрещено; rollback — отключить registry/API reads, сохранив таблицу и append-only историю. SQLite использует canonical UUID в `TEXT`, явные FK/check/index и repository-контракт без `rowid`, что сохраняет прямой путь к PostgreSQL UUID/check/index.
  - Фактически: идемпотентная migration и registry реализуют tenant/object/owner validation, три renderer type, presentation/position, `personal/shared`, deactivate/restore, schema version и два append-only audit-контура. API read возвращает shared и собственные personal views участника с object permission; shared mutation и чужой personal view требуют `views.manage`. Owner-сценарий и отрицательные doctor/cross-tenant сценарии покрыты HTTP и registry smoke-тестами; legacy saved views переключены через проверяемую миграцию `3.1.5`.
- [x] `3.1.2` Создать конфигурации колонок: order, width, visibility, frozen state.
- [x] `3.1.3` Добавить типизированные filters, multi-sort и grouping.
- [x] `3.1.4` Поддержать personal/shared views, favorites и pin в navigation.
- [x] `3.1.5` Мигрировать localStorage-настройки клиентов в серверные пользовательские views.
  - ADR 3.1.2–3.1.5: renderer-конфигурация хранится в `view_definitions` как bounded canonical JSON, но принимается и возвращается только через типизированный repository contract с проверкой immutable field codes, data types, operator allowlist, ширины, порядка, группировки и renderer-specific полей. Personal view доступен владельцу, shared — всем участникам tenant; shared mutation требует `views.manage`, favorite/pin входят в серверную навигацию. Legacy `user_table_preferences` мигрируются идемпотентно через mapping table, а browser localStorage однократно импортируется authenticated UI в personal view с marker; старый UI больше не является write owner. Rollback — отключить metadata renderer, не удаляя новые definitions и mapping.
  - Фактически: API schema/views, typed columns/filters/multi-sort/group, favorite/pin, server и localStorage migrations работают для опубликованных client/pet schemas; permissions smoke проверяет shared read ограниченной ролью и запрет shared create.

### 3.2 Renderers

- [x] `3.2.1` Универсальная таблица с resize, reorder, hide/show и массовым выбором.
- [x] `3.2.2` Kanban по select или допустимой relation.
- [x] `3.2.3` Calendar по date/datetime с выбранным title field.
- [x] `3.2.4` Сохранение фильтра, сортировки и группировки без перезагрузки.
- [x] `3.2.5` Быстрое создание поля из конца таблицы с preview.
  - Фактически: `UniversalRecordView` является общим permission-aware renderer для клиентов и питомцев, локально применяет опубликованные filter/sort/group без page reload и сохраняет конфигурацию на сервер; table поддерживает selection/reorder/width/visibility/frozen, kanban и calendar валидируют совместимые поля. Quick field action переиспользует compatibility API client custom fields и требует визуального preview перед подтверждением, не расширяя legacy write path relations/formulas/permissions.

### 3.3 Макеты карточек

- [x] `3.3.1` Создать `layout_definitions`, tabs и widgets.
- [x] `3.3.2` Добавлять блоки полей и связанных записей.
- [x] `3.3.3` Защитить обязательные клинические и финансовые виджеты.
- [x] `3.3.4` Настроить layouts по роли и при необходимости по филиалу.
- [x] `3.3.5` Добавить preview desktop/mobile до публикации.
  - ADR 3.3: layout control plane нормализован в tenant-scoped `layout_definitions` → `layout_tabs` → `layout_widgets`; draft является единственным editable состоянием, publish требует protected widgets и исключает второй custom layout для того же object/scope/role/branch target. Effective resolver выбирает role+branch → role → branch → global, затем custom перед system fallback. Protected medical/financial widgets имеют server-owned immutable identity и не могут быть удалены; физический DELETE definitions запрещён. Rollback — вернуть system layout как effective fallback, сохранив custom drafts/history.
  - Фактически: установлены system client/pet layouts, общий effective-layout hook используется карточками, builder поддерживает field/related/system blocks, role/branch targets, draft/save/publish и desktop/mobile preview. Owner и doctor browser QA подтвердили разрешённый read, запрет settings builder и отсутствие console warnings/errors; узкий экран проверен при 390 px.

Критерий выхода: клиент и питомец используют один renderer views и общий механизм layouts.

## Этап 4 — пользовательские объекты

Цель: клиника создает полноценную CRM-сущность без разработчика.

- ADR 4.0: пользовательские записи хранятся в общем tenant-scoped контуре `custom_object_records` → `custom_object_record_values`, где запись имеет UUID, lifecycle, автора, position и timestamps, а значения — типизированные слоты с единственным владельцем записи. Определения остаются в общих `object_definitions`/`field_definitions`; relations продолжают использовать `relation_definitions`/`relation_values`, поэтому custom↔system и custom↔custom не получают отдельного формата связей. Динамические object/field ACL хранятся по `clinic_role`, owner имеет server-enforced полный доступ, а API удаляет недоступные поля из DTO до сериализации. Создание объекта атомарно устанавливает защищённые system fields, стартовый view/layout и ACL; destroy возможен только после deactivate и подписанного impact report, физический DELETE записей и definitions запрещён. Экспорт имеет versioned JSON envelope и по выбору включает записи; импорт сначала валидирует весь envelope и создаёт новый объект без перезаписи существующего кода. Rollback — отключить navigation/API custom objects, сохранив definitions, records и audit; production SQLite не заменяется.

- [x] `4.1` Мастер объекта: singular/plural labels, code, icon, description.
- [x] `4.2` Автоматические system fields: id, createdAt, updatedAt, createdBy, position.
- [x] `4.3` Общий tenant-scoped storage для записей пользовательских объектов.
- [x] `4.4` Таблица, карточка, формы, поиск и navigation сразу после создания.
- [x] `4.5` Relations между custom и system/custom objects.
- [x] `4.6` Object-level и field-level permissions.
- [x] `4.7` Deactivate/restore/destroy объекта с impact report.
- [x] `4.8` Первый эталонный объект «Страховой случай» со связью на клиента и питомца.
- [x] `4.9` Экспорт и импорт определения объекта без данных и вместе с данными.

Фактически: реализованы общий типизированный storage, API и UI полного lifecycle пользовательских объектов, встроенный набор Lucide-иконок, relations, ACL с редактированием DTO по полям, эталон «Страховой случай» и versioned import/export. Изолированный smoke-тест покрывает 24 сценария; browser QA подтверждает работу владельца, запрет для врача, русские labels и адаптивность мастера на ширине 390 px.

Критерий выхода: владелец самостоятельно создает и использует «Страховые случаи» без изменения кода Heew.

## Этап 5 — условия, формулы и rollups

Цель: добавить зависимости без смешивания разных механизмов.

- ADR 5.0: условия и вычисления используют серверный JSON-AST expression language, а не пользовательский JavaScript/SQL. Узлы AST ограничены allowlist ссылок (`field`, `context`, `option`, `targetField`), операторов и чистых функций; валидатор ограничивает глубину/размер, проверяет ссылки и тип результата до публикации. Presentation-условия (`visibility`, `required`), расширенные defaults и option filters хранятся отдельно от value source в tenant-scoped `custom_field_behaviors`; formula/rollup остаются самостоятельными `value_source` и не получают stored write path. Formula graph строится по immutable field codes и отклоняет циклы атомарно. Rollup явно задаёт relation, направление, aggregate и target field, а вычисляется permission-aware при чтении; explanation возвращает безопасные источники без скрытых значений. Для EAV query path создаются covering indexes типизированных slots, а behavior хранит явный `is_indexed` для полей, участвующих в фильтрах, uniqueness и rollups. Rollback — отключить behavior/computed API и UI, сохранив additive definitions/config; ручные значения и production SQLite не удаляются.

- [x] `5.1` Декларативная видимость поля.
- [x] `5.2` Условная обязательность.
- [x] `5.3` Defaults из константы, текущего пользователя, филиала или связанной записи.
- [x] `5.4` Фильтрация вариантов relation/select.
- [x] `5.5` Безопасный expression language с allowlist операторов и функций.
- [x] `5.6` Formula fields с графом зависимостей и обнаружением циклов.
- [x] `5.7` Rollup count/sum/min/max по relations.
- [x] `5.8` Объяснение результата и источников вычисляемого значения.
- [x] `5.9` Индексация полей, участвующих в фильтрах, uniqueness и rollups.

Фактически: реализован серверный типизированный JSON-AST без JavaScript/SQL, отдельные настройки видимости, обязательности, defaults и фильтрации вариантов, formula fields с защитой от циклов, permission-aware rollups и объяснения вычислений. EAV storage получил covering indexes, а builder позволяет настраивать поведение без редактирования JSON. Изолированный smoke-тест покрывает 31 сценарий; browser QA подтверждает зависимую форму и живую формулу для владельца, серверную проверку обязательности, запрет динамического объекта для врача, адаптивность на ширине 390 px и отсутствие ошибок консоли.

Критерий выхода: пользователь строит зависимую форму и вычисляемые показатели без JavaScript/SQL.

## Этап 6 — permissions нового уровня

Цель: применить текущую сильную модель прав к динамической схеме.

- [x] `6.1` Global defaults для всех объектов роли.
  - ADR: глобальные object defaults хранятся tenant-scoped по immutable `clinic_role` и задают `view/create/update/deactivate/restore/destroy`. Они применяются только как fallback для динамических объектов: владелец всегда имеет полный server-enforced доступ, явный object/field grant имеет приоритет, затем действует global default, иначе deny. Существующие точечные ACL не перезаписываются; новые объекты наследуют defaults без массового backfill. Поля наследуют глобальные `view/update` только пока для объекта/поля нет явного ACL, поэтому скрытые значения не попадают в DTO. `destroy` сохраняется для общего контракта, но не создаёт физический DELETE записей и не обходит `objects.manage`/protected lifecycle. Изменения атомарны с ролью, tenant-validated и аудируются; rollback — прекратить чтение fallback-таблицы, сохранив additive настройки и существующие ACL.
  - Фактически: добавлены идемпотентная таблица global defaults, атомарное сохранение вместе с ролью и tenant-scoped audit; runtime динамических объектов применяет безопасный приоритет owner → explicit ACL → role defaults → deny, включая раздельные deactivate/restore и наследование видимости полей без утечки скрытых значений. Экран ролей показывает шесть доступных действий, предупреждает о destroy, сохраняет настройки и имеет loading/error/retry состояния. Permission smoke покрывает 26 сценариев, custom objects — 40; browser QA подтверждает владельца, запрет врача, сохранение после reload, ширину 390 px и чистую console.
- [x] `6.2` Object permissions: see, create, edit, deactivate, restore, destroy.
- [x] `6.3` Field permissions: see, edit, no access.
- [x] `6.4` Отдельные permissions управления schema, views, layouts, workflow и AI.
- [x] `6.5` Маскирование чувствительных полей в UI, API, export, audit payload и AI context.
- [x] `6.6` Проверка permissions для related records и rollups.
- [x] `6.7` Подготовить record-level policies; включать их только после формализации владельца записи, филиала и команды.
- [x] `6.8` Permission simulator «что увидит эта роль».

ADR этапа 6: явный object ACL хранит независимые `view/create/update/deactivate/restore/destroy/export`; field ACL нормализован в закрытый tri-state `none/view/edit`, где edit всегда включает view. Чувствительность является свойством опубликованного field definition, а право `sensitive_fields.view` снимает маску; без него один permission-aware redaction boundary используется API/export и подготовкой AI context, audit записывает только codes измененных полей. Formula с недоступной зависимостью исключается, related option/default и rollup проверяют право на целевой объект/поле до чтения. Control plane разделен на `schema.manage`, `views.manage`, `layouts.manage`, `workflow.manage`, `ai.manage`; `objects.manage` остается compatibility alias на период миграции. Additive `record_access_policies` допускает только выключенное состояние и режим `all`: включение запрещено DB constraint до отдельного ADR о record owner, branch и team. Rollback — перестать читать новые ACL-колонки/маску и compatibility permissions, сохранив additive данные; удаление колонок и таблицы не требуется.

Фактически: UI прав объекта показывает шесть lifecycle-действий и export, поля настраиваются как «нет доступа / просмотр / просмотр и изменение», sensitive-поля отмечаются в builder и не предзаполняются скрытым значением. Backend маскирует значение и производные state payload, не экспортирует no-access поля, блокирует relation options и rollup при отсутствии прав. Экран роли получил симулятор эффективного источника ACL, действий, доступных/маскированных полей и явно отключенной record policy. Custom objects smoke покрывает 53 сценария, включая tenant isolation, независимый restore, маску API/export/AI, запрет related records и tenant-scoped simulator; базовые permission/auth/client/appointment проверки и browser QA владельца, пустого simulator, ширины 390 px и console прошли.

Критерий выхода: динамические объекты и поля не ослабляют текущую backend-защиту.

## Этап 7 — импорт, экспорт, API и webhooks

ADR этапа 7: UI import и public REST используют опубликованную metadata schema и общий permission-aware record service. Import package проходит `uploaded → configured → previewed → confirmed → completed/rolled_back`; mapping хранит immutable field/relation codes, update/upsert разрешены только по явно unique ключу, preview не пишет данные, confirmation связывается с checksum файла и конфигурации, а batch хранит before/after snapshots только доступных импортёру полей. Компенсирующий rollback деактивирует созданные записи и восстанавливает обновлённые значения/relations, не выполняя физический DELETE. Bulk update использует тот же preview/confirmation и audit batch ID. Public `/api/v1` аутентифицирует только SHA-256 hash случайного bearer token, связывает service account с tenant role, проверяет scopes поверх object/field ACL, применяет rate/daily quotas и обязательный idempotency key для writes. Webhook subscription хранит secret только в server-encrypted виде, delivery подписывается HMAC-SHA256, имеет event/idempotency ID, SSRF allowlist, retry/backoff и tenant-scoped log. GraphQL на этапе 7 не вводится: до стабилизации REST он увеличит второй permission/query-cost surface без пользовательского результата. Rollback — отключить import/public/webhook routes и workers, отозвать tokens/subscriptions и сохранить additive audit/jobs/batches/deliveries; production SQLite и staging не заменяются.

### 7.1 Импорт и массовые операции

- [x] `7.1.1` CSV/XLSX upload как фоновая job.
  - ADR: исходный файл принимается отдельным permission `imports.manage`, проверяется по extension, MIME, magic/UTF-8 и лимиту 10 МБ, затем сохраняется под случайным server-side именем в tenant-разделенном локальном staging. Персистентная `import_jobs` хранит tenant, SHA-256, статус `queued/processing/completed/failed`, progress, безопасную ошибку, автора и срок хранения 7 дней; in-process worker восстанавливает незавершенные jobs после рестарта и асинхронно извлекает только структуру листов/заголовков без записи CRM-данных. Путь staging никогда не возвращается в DTO. Это первый adapter общей будущей очереди D5.3: при ее появлении API и таблица jobs сохраняются, а исполнитель заменяется. Antivirus/object storage обязательны перед зрелым внешним файловым контуром. Rollback — отключить routes/worker и перестать читать additive-таблицу, сохранив jobs до истечения retention; production-файлы и SQLite автоматически не удалять.
  - Фактически: добавлены tenant-scoped API загрузки/списка/status, локальный staging вне Git, персистентный worker с восстановлением jobs, безопасный CSV/XLSX structural parser и audit без содержимого строк. Путь staging и исходные строки не возвращаются клиенту; изолированный smoke покрывает CSV, XLSX, malformed input, permission denial, отсутствие пути в DTO/audit и tenant isolation.
- [x] `7.1.2` Mapping колонок на system/custom fields.
- [x] `7.1.3` Импорт relations и пользовательских объектов.
- [x] `7.1.4` Unique matching и режим create/update/upsert.
- [x] `7.1.5` Dry-run, ошибки по строкам, подтверждение и откат пакета.
- [x] `7.1.6` Массовое изменение с preview и audit batch ID.
  - Фактически `7.1.2–7.1.6`: мастер импорта читает одну permission-filtered schema для системных клиентов и пользовательских объектов, сопоставляет колонки с field/relation codes, поддерживает create/update/upsert только по unique field и relation lookup по ID либо разрешенному уникальному ключу. Dry-run повторно читает checksum-bound файл, нормализует типы и показывает create/update/error по строкам без записи; подтверждение выдает audited batch, а rollback деактивирует созданное и восстанавливает затронутые значения/relations. Массовое изменение пользовательских объектов ограничено 200 записями, использует отдельные preview/confirmation и тот же обратимый audit batch. UI содержит loading/empty/error, явные подтверждения и адаптивное сопоставление колонок.

### 7.2 Публичный контур

- [x] `7.2.1` Schema-driven REST для объектов и полей.
- [x] `7.2.2` OpenAPI, pagination, filters, sorting и idempotency keys.
- [x] `7.2.3` Service accounts и scoped API tokens.
- [x] `7.2.4` Webhooks create/update/deactivate с подписью, retry и журналом доставки.
- [x] `7.2.5` Rate limits, quotas и отзыв токена.
- [x] `7.2.6` GraphQL оценить после стабилизации REST; не делать обязательной зависимостью ранних этапов.
  - Фактически `7.2.1–7.2.6`: `/api/v1` публикует permission-filtered schema и CRUD/lifecycle пользовательских records, pagination, exact filters, sorting, стабильные error/request IDs и обязательную write-idempotency; OpenAPI доступен без токена. Service account привязан к tenant role, bearer secret показывается один раз и хранится как SHA-256 hash, scopes не расширяют object/field ACL, действуют минутный rate limit, суточная квота и немедленный revoke. Webhook create/update/deactivate events получают HMAC-SHA256 подпись, SSRF-защиту, до пяти попыток с backoff и журнал без secret; secret хранится AES-256-GCM и в production требует отдельный server key. Экран настроек управляет accounts, tokens, subscriptions и deliveries. GraphQL осознанно отложен до стабилизации REST/query-cost политики.

  - Проверено: lint, production build, syntax check, auth (17), permissions (26), clients (68), appointments (80), custom objects (53), import и public API smoke. Browser QA подтвердил владельца, пустые состояния, создание service account и одноразовую выдачу токена, запрет маршрута врачу, ширину 390 px без horizontal overflow и отсутствие console warnings/errors.

Критерий выхода: динамическая схема одинаково доступна UI, импорту и внешнему API.

## Этап 8 — workflow engine

Цель: владелец собирает процессы из безопасных блоков.

ADR этапа 8: опубликованный `workflow_versions.definition_json` является immutable typed DAG (`trigger`, `nodes`, `edges`) на immutable metadata codes; backend проверяет allowlist типов/config, достижимость, topological order, обязательные выходы branch и доступность переменных только из trigger/предыдущих шагов. Исполнение использует active permissions участника, опубликовавшего текущую версию, и общий permission-aware record adapter; потеря роли/прав останавливает run, а не расширяет доступ. Persistent `workflow_runs`/`workflow_run_steps` фиксируют schema/workflow version, correlation/idempotency keys, step input/output/error и состояния queue/retry/wait/pause/cancel/rerun; side effect повторно не выполняется при том же step key, record-updated ancestry/depth защищает от циклов. Test mode использует sample snapshot и симулирует side effects без production writes/HTTP. Publish показывает server-computed diff; rollback создаёт и публикует новую append-only версию из выбранного historical snapshot. Record/field/manual/schedule/signed-webhook triggers сводятся к одному tenant-scoped event envelope; schedule хранится в UTC после расчёта timezone клиники, inbound webhook требует HMAC timestamp/replay protection. HTTP action разрешает только HTTPS public destinations после DNS/redirect checks и получает headers только по ссылке на AES-256-GCM server-side vault secret; raw secret/JS/SQL в graph запрещены. In-process worker восстанавливает queued/running runs после рестарта и является заменяемым adapter будущей внешней очереди. Rollback приложения останавливает worker/routes/UI и возвращает предыдущий commit, сохраняя additive definitions, versions, secrets, runs и logs; production SQLite не заменяется и новые таблицы не удаляются.

### 8.1 Модель и редактор

- [x] `8.1.1` `workflow_definitions`, draft/published versions и status.
  - ADR: стабильная workflow definition хранит tenant, immutable после первой публикации code, presentation и указатели на текущие draft/published snapshots. Содержимое каждой версии хранится отдельно в `workflow_versions`; draft допускает изменение, published snapshot становится append-only. Новая редакция опубликованного workflow создаётся копированием в следующий draft, публикация атомарно переключает текущую published-версию, а deactivation сохраняет всю историю. Миграция только additive и idempotent; rollback приложения отключает новые route/UI, сохраняя таблицы и историю для последующего повторного включения без down/drop. Graph validation, test status, publish diff и rollback версии остаются в `8.1.2–8.1.5` и не меняют эту модель хранения.
  - Фактически: добавлены tenant-scoped `workflow_definitions`/`workflow_versions`, один изменяемый draft и append-only published history, immutable code после первой публикации, атомарные create/update/start-draft/publish/deactivate/restore, явные подтверждения опасных переходов, audit actor/reason/version snapshots и запрет физического удаления. REST `/api/workflows` защищён `workflow.manage`; экран настроек показывает loading, empty, error, forbidden и deactivated состояния, создаёт и редактирует draft, публикует версию, начинает следующую редакцию и управляет deactivation/restore.
  - Проверено: lint, production build, syntax check, workflow definitions smoke (34), auth (17), permissions (30), clients (68), appointments (80), `git diff --check`. Browser QA на изолированной копии БД подтвердил owner-сценарий empty → draft v1 → published v1 → draft v2 → deactivated, неизменяемый code, явные confirmation dialogs, ширину 390 px без horizontal overflow и отсутствие console warning/error; отрицательный доступ врача подтверждён API smoke.
- [x] `8.1.2` Визуальный graph editor с проверкой незамкнутых веток.
- [x] `8.1.3` Variable picker из trigger и предыдущих шагов.
- [x] `8.1.4` Test mode на sample record без production side effects.
- [x] `8.1.5` Publish diff и rollback к предыдущей версии.

### 8.2 Triggers

- [x] `8.2.1` Record created/updated/deactivated.
- [x] `8.2.2` Изменение выбранных полей.
- [x] `8.2.3` Manual global/single/bulk action.
- [x] `8.2.4` Schedule в часовом поясе клиники.
- [x] `8.2.5` Подписанный webhook.

### 8.3 Actions и выполнение

- [x] `8.3.1` Search/create/update record.
- [x] `8.3.2` Create task, notification и message draft.
- [x] `8.3.3` Filter, branch, iterator и delay.
- [x] `8.3.4` HTTP request через хранилище секретов и allowlist политики.
- [x] `8.3.5` Queue, retries, idempotency и защита от циклов.
- [x] `8.3.6` Run log по шагам, входам, выходам, ошибкам и стоимости.
- [x] `8.3.7` Pause, cancel и rerun с выбранного безопасного шага.

  - Фактически `8.1.2–8.3.7`: typed DAG editor валидирует типы/config, достижимость, циклы, обязательные branch/iterator выходы и ссылки только на trigger/предыдущие шаги; variable picker вставляет разрешённые пути. Test mode сохраняет draft и исполняет его в simulation run без writes/HTTP, publish показывает server diff, rollback создаёт новую append-only published version. Tenant-scoped event envelope поддерживает record lifecycle, selected fields, manual global/single/bulk, clinic-timezone schedule и HMAC webhook с timestamp/replay protection. Исполнитель реализует permission-aware search/create/update, task/notification/message draft, filter/branch/iterator/delay и HTTPS action через encrypted vault, DNS/redirect SSRF checks и production allowlist. Persistent queue восстанавливается после restart, применяет retry backoff, idempotency/loop protection, step input/output/error/attempt/cost logs, pause/cancel/resume и safe-step rerun. `workflow.run` отдельно от `workflow.manage` даёт ограниченной роли только каталог и запуск published manual actions без editor, run logs или secrets.

  - Проверено: lint, production build, syntax checks, workflows (47), auth (17), permissions (34), clients (68), appointments (80), custom objects (53), public API и tasks (13). Browser QA на изолированной БД подтвердил создание, test/publish/manual run и step log владельцем; врач с `workflow.run` увидел только manual action и поставил run в очередь; административные вкладки скрыты, API-denial покрыт smoke. На ширине 390 px нет horizontal overflow, свежих console warning/error нет.

### 8.4 Человекопонятный конструктор сценариев

**ADR 8.4 — sentence builder поверх typed DAG и отдельные доменные команды. Статус: принято 2026-07-16.**

**Контекст.** Базовый graph editor и исполнитель уже поддерживают безопасный typed DAG, но основной экран раскрывает клинике immutable codes, JSON-конфигурации и технические узлы. Формальная возможность собрать workflow без написания JavaScript не равна человекопонятному no-code продукту. Первый выпуск должен улучшить создание сценариев на уже безопасно реализованных действиях и не блокироваться отсутствующими внешними каналами. Полноценный повторный визит нельзя реализовывать универсальным `create_record`, а отправку сообщения нельзя называть доставкой без согласий, provider status и журнала попыток.

**Решение.** Основным UI становится вертикальный sentence builder: «Когда → Если → Сделать → Когда выполнить» с labels опубликованной metadata schema, готовыми ветеринарными шаблонами и формами конкретных действий. Он компилирует пользовательскую recipe в существующий typed DAG; backend остается единственным валидатором и write owner. Существующие технические definitions не переписываются и открываются без потери семантики в отдельном advanced-режиме с самостоятельным permission. Первый выпуск использует существующие task, internal notification, message draft, delay и permission-aware record actions; unavailable capabilities не показываются как рабочие. Приемы, планы повторного визита и внешние сообщения позднее подключаются к тому же action catalog через типизированные domain command adapters без переписывания конструктора. «Поставлено в очередь» или `message_draft` никогда не считаются доставкой.

**Миграция и rollback.** Recipe/presentation schema добавляется expand-миграцией к workflow version и не заменяет immutable `definition_json`. Для существующего DAG presentation может отсутствовать: тогда доступен совместимый advanced/read-only renderer. Откат UI выключает sentence builder и domain action catalog feature flags, сохраняя versions, follow-up plans, waits, delivery logs и runs; production data и опубликованные definitions не преобразуются обратно и не удаляются.

- [x] `8.4.1` Ввести versioned recipe/presentation contract и компилятор в существующий typed DAG; серверно проверять эквивалентность, доступные variables и permissions.
- [x] `8.4.2` Сделать библиотеку шаблонов на доступных capabilities: новый VIP-клиент, задача после изменения записи, внутренняя отсроченная задача/напоминание и черновик сообщения; шаблоны приема, внешней отправки и повторного визита добавлять при появлении соответствующих domain actions.
- [x] `8.4.3` Заменить JSON в основном режиме на формы события, условий, сроков, получателя и действий с object/field picker из опубликованной metadata schema.
- [x] `8.4.4` Собрать человекопонятные формы существующих task, internal notification, message draft, delay и permission-aware record actions; action catalog возвращает capability/status и не показывает недоступную функцию декоративной кнопкой.
- [x] `8.4.5` Сохранить существующие queue, delay, retry, idempotency и loop protection за sentence builder; отображать ожидание и повтор понятными датами и статусами.
- [x] `8.4.6` Подготовить стабильный extension contract для последующего подключения `appointment.completed`, `follow_up_plan` и consent-aware внешней отправки из `D1.1`, `D1.6`, `D1.9` без изменения recipe UI и опубликованных workflow.
- [x] `8.4.7` Добавить preview на выбранной записи, понятные предупреждения, test mode, publish diff и журнал фразами со ссылками на клиента, питомца, прием и сообщение.
- [x] `8.4.8` Скрыть codes/JSON/HTTP/secrets из обычного режима; advanced editor защитить отдельным permission и покрыть owner, ограниченную роль, denied API, desktop/mobile и keyboard QA.

  - Фактически: основной режим workflow стал sentence builder с published metadata picker, четырьмя готовыми шаблонами и типизированными формами доступных действий. Versioned recipe/presentation компилируется сервером в прежний DAG; queue, waits, retry, idempotency и loop protection не дублируются. Capability catalog отдельно сообщает будущие расширения, а codes/JSON/HTTP/secrets доступны только через `workflow.advanced`. Test/publish используют существующие preview/diff, журнал объясняет действия фразами и ведёт к созданным записям. UX-дополнение 2026-07-17 вынесло шаблоны прямо в первый экран и создание правила, автоматически формирует служебный code, переименовало раздел в «Автоматизации» и убрало из обычного пути термины draft, immutable и workflow engine.
  - Проверено: workflow recipes (20), workflows (47), permissions (37), lint, production build и syntax check. Browser QA на изолированной БД подтвердил шаблон VIP, успешный test mode, отсутствие advanced editor у врача и denied direct URL/API; desktop, keyboard и ширина 390 px проверены без новых console warning/error и horizontal overflow.

Критерий выхода 8.4: владелец клиники без знания программирования собирает и тестирует сценарий «событие записи → условия → отсрочка → задача/внутреннее уведомление/черновик сообщения»; каждый side effect проверяет права, не создаёт дубль и объясним в журнале. Сценарий «прием завершен → повторный визит → внешнее сообщение → напоминание» добавляется расширением action catalog после `D1.1`, `D1.6`, `D1.9`, а не блокирует выпуск конструктора.

Базовый критерий этапа 8 достигнут: процесс «новый VIP-клиент → задача менеджеру → черновик сообщения» создается без кода и полностью аудируется. Этап считается продуктово завершенным после `8.4`.

## Этап 9 — AI-платформа

Цель: AI понимает модель клиники и помогает действовать, не обходя права.

### 9.1 Безопасный фундамент

- [x] `9.1.1` Реестр моделей и провайдеров без хранения ключей в клиенте.

  **ADR 9.1.1/9 — platform-owned AI control plane, tenant catalog и credit billing. Статус: принято 2026-07-16, заменяет первоначальный tenant-scoped вариант.**

  **Контекст.** Следующие AI-срезы должны ссылаться на стабильные модели, не принимать произвольный provider/model из запроса и не передавать API keys обратно в браузер. Реестр должен поддерживать несколько провайдеров клиники, lifecycle, будущий audit/budget слой и безопасную смену ключа без зависимости от конкретного SDK.

  **Решение.** Провайдеры, endpoints, модели, credentials и закупочные цены принадлежат платформе и управляются только `super_admin`. Ключ хранится в отдельном AES-256-GCM vault с AAD provider и никогда не попадает в tenant API, DOM, audit или логи. Супер-админ публикует версионированные model offers: возможности, классы допустимых данных, качество/скорость, цены input/output и розничный credit multiplier. Клиника видит только опубликованный каталог, выбирает `auto` либо конкретную модель, задаёт месячный лимит и доступные агентам инструменты. Runtime маршрутизирует только в активную совместимую модель, резервирует credits до вызова, затем атомарно списывает фактическую стоимость в append-only ledger. Дорогие модели поэтому расходуют больше credits, а Auto выбирает минимальную по ожидаемой стоимости модель, удовлетворяющую capability и data-class policy.

  **Миграция и rollback.** Expand-миграция идемпотентно добавляет глобальный control plane и tenant runtime-таблицы, не удаляя первоначальные `ai_providers/ai_models`; старые tenant API отключаются, legacy-таблицы остаются только для безопасного rollback и удаляются отдельной contract-миграцией после backup. Production требует отдельный `HEEW_AI_ENCRYPTION_KEY`; без него credential нельзя записать или использовать. Смена ключа — отдельная контролируемая rotate-процедура. Откат приложения не удаляет credentials, price versions, ledger, runs или clinical drafts.

  - Фактически: global provider vault и model offers доступны только super-admin; tenant API не возвращает endpoint, key hint, provider model ID или закупочную цену. Клиника выбирает Auto/модель, credit limit и retention. Runtime проверяет data classes/capabilities, резервирует credits до вызова, списывает фактическую стоимость в append-only ledger и пишет permission-aware audit без raw secrets.
- [x] `9.1.2` AI roles и tool permissions.
- [x] `9.1.3` Контекст только из разрешенных объектов и полей.
- [x] `9.1.4` Полный audit: пользователь, агент, модель, tools, input records, output и стоимость.
- [x] `9.1.5` Redaction чувствительных данных и политика retention.
- [x] `9.1.6` Budget/quotas клиники и защита от prompt injection в данных.

### 9.2 AI chat

- [x] `9.2.1` Чат с контекстом текущей страницы и записи.
- [x] `9.2.2` Вопросы по records, relations и утвержденным metrics.
- [x] `9.2.3` Ответ с источниками: какие записи и поля использованы.
- [x] `9.2.4` Создание фильтра/view из естественного языка через preview.
- [x] `9.2.5` Запрет неявных write-действий из обычного вопроса.

### 9.3 Builder и agents

- [x] `9.3.1` Черновик поля, объекта, relation и workflow из запроса владельца.
- [x] `9.3.2` Schema diff, impact report и подтверждение перед публикацией.
- [x] `9.3.3` Skills, agent prompts и structured JSON outputs.
- [x] `9.3.4` AI action внутри workflow.
- [x] `9.3.5` Human approval nodes для медицинских, финансовых и массовых действий.
- [x] `9.3.6` Набор evaluation-сценариев и мониторинг качества/галлюцинаций.

### 9.4 Ветеринарные помощники

- [x] `9.4.1` Сводка хронологии питомца с аллергиями и красными флагами.
- [x] `9.4.2` Голосовой черновик структурированной медкарты.
- [x] `9.4.3` Черновик рекомендаций и сообщения владельцу.
- [x] `9.4.4` Проверка полноты записи, но не автономный диагноз или назначение.
- [x] `9.4.5` Обязательное подтверждение врача и сохранение авторства.

  - Фактически: реализованы AI permissions/agents с role grants и tool allowlist; server-built контекст клиентов, питомцев, владельцев, медкарт, red flags и утвержденных метрик; источники record/field; prompt-injection boundary; чат без implicit writes; builder structured preview/diff/impact/confirm; AI и human-approval workflow nodes; safety evaluations; клинические виды черновиков, браузерная диктовка и отдельное подтверждение врача.
  - Проверено: lint, production build, syntax check, AI platform smoke, workflow (47), auth (17), permissions (34), clients (68), pets (28), appointments (80), billing (15). Browser QA подтвердил super-admin control plane, отсутствие ключей/цен в tenant UI, owner и doctor states, отсутствие управляющих вкладок у врача, console errors/warnings и horizontal overflow на 390 px.

### 9.5 Глобальный AI Copilot и разговорные действия

**ADR 9.5 — глобальная рабочая панель, permission-aware resolver и подтверждаемые domain commands. Статус: принято 2026-07-16.**

**Контекст.** Текущий AI доступен как отдельная страница настроек и получает в основном заранее указанные record IDs. Для работы врача и регистратуры помощник должен присутствовать в контексте CRM, понимать свободную речь, находить клиента и питомца, безопасно разрешать неоднозначность и предлагать заполнение данных. Первый выпуск не зависит от внешних сообщений или полного контура повторных визитов. Прямой SQL, широкий database context и неявные writes неприемлемы; текст регистратора о диагнозе не может становиться подтвержденным клиническим решением.

**Решение.** Настройки использования, лимитов и безопасный конструктор остаются в `/settings/ai`, а Heew AI становится сворачиваемым правым сайдбаром app shell на всех разрешенных рабочих страницах; на узком экране используется полноэкранная панель/bottom sheet без потери состояния страницы. Выбор provider/model является платформенной маршрутизацией и не показывается клинике как рабочая настройка. Запрос получает только server-built context envelope: route, разрешенные record IDs, выбранный view/filter, филиал, роль и доступные поля. Модель извлекает intent/entities, но поиск и изменение выполняют детерминированные tenant-scoped tools. Resolver показывает кандидатов и confidence, не выбирает неоднозначное совпадение молча и использует правила `D1.7` для предупреждения дублей. Если записи нет, AI возвращает structured proposal с полями и diff; выполнение типизированных domain commands происходит транзакционно и идемпотентно только после явного подтверждения. Регистратор может создавать административные записи и сохранять медицинские слова как жалобу/«со слов клиента»; клинический черновик подтверждает врач, который остается его автором.

**Голос и данные.** Основной voice path использует защищенную серверную транскрибацию; браузерное распознавание допустимо только как progressive enhancement. До отправки показывается индикатор записи и назначение обработки. Аудио по умолчанию удаляется после успешной транскрибации либо по короткой configurable retention; transcript проходит те же permissions, redaction, audit и data-class routing, что текст. Conversation memory tenant-scoped, ограничена сроком и не является глобальной памятью модели.

**Rollback.** Sidebar, voice и write proposals включаются независимыми feature flags. Откат приложения скрывает новые entry points и отключает execution tools, но сохраняет conversation metadata, proposals, approvals, AI runs и audit; созданные domain records не удаляются и остаются доступны обычному UI.

- [x] `9.5.1` Встроить доступный по permission правый Copilot sidebar в app shell: collapse/resize на desktop, полноэкранный mobile state, сохранение состояния текущей страницы и отдельные loading/empty/error/forbidden/offline states.
- [x] `9.5.2` Добавить tenant-scoped conversations и server-built page context envelope без скрытых полей, произвольного frontend context и прямого database access.
- [x] `9.5.3` Реализовать текстовый и голосовой ввод, серверную транскрибацию, явный recording state, отмену, redaction и короткую audio retention.
- [x] `9.5.4` Реализовать resolver клиента, питомца, владельца, приема и разрешенного медицинского контекста с кандидатами, confidence, объяснением совпадения и защитой от дублей.
- [x] `9.5.5` Ввести structured action proposals и карточки «Найдено», «Неоднозначно», «Предлагаю создать», «Требует подтверждения» с editable fields, sources и diff.
- [x] `9.5.6` Подключить общий каталог доступных domain commands: создать клиента/питомца/owner relation, обновить разрешенные административные поля, создать задачу и медицинский draft; AI и workflow используют одинаковые validators. Прием, follow-up и внешнее сообщение подключаются позднее новыми capabilities.
- [x] `9.5.7` Выполнять подтвержденную группу команд транзакционно и идемпотентно, возвращать ссылки на результат; write, medical, finance, bulk, schema и workflow publish не выполнять неявно.
- [x] `9.5.8` Зафиксировать ролевую policy: регистратор не подтверждает диагноз/медкарту, врач подтверждает клинический draft и сохраняет авторство; все input records, tools, approvals, output, tokens/credits и status попадают в audit.
- [x] `9.5.9` Добавить evaluation/regression набор разговорных сценариев: найдено одно/несколько/ни одного совпадения, однофамильцы, новый клиент с питомцем, жалоба против диагноза, потеря permission, prompt injection в CRM, повторный submit и voice failure.

  - Фактически: permission-aware Copilot встроен только в правый app sidebar (левого пункта и маршрута `/ai` нет), сохраняет размер/состояние и становится полноэкранным на mobile. Tenant conversations получают только server-built route context; deterministic resolver возвращает кандидатов, confidence, причины и источники. Текст и удаляемое после транскрибации аудио приводят к редактируемым proposals; общий command layer валидирует client, pet, relation, task, административный update и medical draft, а подтверждение транзакционно, идемпотентно и аудируется. Клиническую запись подтверждает только врач с сохранением авторства.
  - Проверено: Copilot smoke (28), AI registry, auth (17), permissions (37), clients (68), pets (28), appointments (80), tasks (13), billing (15), lint, production build и syntax check. Browser QA подтвердил поиск питомца с источником/confidence владельцем, отсутствие workflow settings у врача, правый sidebar как единственный рабочий entry point, redirect старого `/ai`, mobile fullscreen на 390 px и отсутствие новых console warning/error.
  - Дополнение 2026-07-16: Copilot использует подключенную tenant-модель для structured intent/entity extraction, но модель не формирует команды и не получает SQL. Сервер передает ей только permission-filtered каталог опубликованных системных и пользовательских бизнес-объектов с видимыми полями; settings, roles, permissions, secrets и schema administration исключены. Детерминированный resolver ищет клиентов, питомцев, приемы, медкарты, задачи, вакцинации, счета, платежи, склад и custom records, а при недоступности провайдера сохраняет безопасный локальный fallback.
  - Связанный intake «новый владелец → питомец → жалоба» компилируется в одну подтверждаемую транзакцию с server-owned ссылками на результаты предыдущих команд. Жалоба сохраняется без автоматического диагноза; medical draft входит в группу только для врача, а для иной роли Copilot явно показывает необходимость клинического подтверждения. Regression-набор содержит точную фразу с ФИО, котом Барсиком и развернутой симптоматикой; Copilot smoke расширен до 35 проверок. Повторно прошли auth (17), permissions (37), clients (68), pets (28), lint, production build и syntax check.
  - Дополнение 2026-07-17: устранён разрыв вызова tenant-модели из-за обращения к отсутствующей колонке metadata; причина безопасного fallback теперь фиксируется в audit. Resolver выполняет ограниченную последовательность «владелец → питомец → клиническое предложение»: найденный владелец используется как scope следующего шага, отсутствующий питомец предлагается к созданию вместе с medical draft, а разные типы найденных сущностей не считаются неоднозначностью. Regression-набор содержит точную фразу «Есть клиент Иванов Инокентий с его котом Буся…» и подтверждает создание Буси и связанной медзаписи у существующего нечёткого совпадения владельца; Copilot smoke расширен до 40 проверок.
  - ADR-дополнение 2026-07-17 — capability Wiki и структурированный клинический intake. Агент получает формируемую сервером Wiki из опубликованной permission-filtered schema, доступных domain commands и клинических правил; отдельный Markdown-файл не является источником истины и не может расходиться с runtime. Контракт `medical_draft.create` расширен полями `complaint`, `findings`, `plan`, `diagnosis`: жалобы сохраняются отдельно от уже полученных результатов, план — отдельно от диагноза, а лабораторная формулировка не повышается до диагноза без явного указания. Permission `medical_records.intake` позволяет регистратору сохранить эти сведения только в черновик без диагноза; `ai.clinical` и обычное подтверждение медкарты остаются клинической границей врача. Подтверждение proposal атомарно создаёт владельца, питомца и заполненный черновик медкарты. Rollback перестаёт передавать Wiki модели, убирает intake grant у регистратора и игнорирует новые optional-поля команды; схема БД не меняется, уже сохранённые клинические данные остаются в штатных полях медкарты. Точная фраза про Манчикова Арслана, кота Мурзика, ОКАК, БАЛ и трахеобронхоскопию и отдельный registrar intake покрыты regression-тестом; Copilot smoke — 46 проверок.
  - Дополнение 2026-07-17 — permission-aware mutation planner. Capability Wiki публикует точные коды и поля доступных пользователю команд, модель возвращает business intent/actions без record IDs, а сервер самостоятельно разрешает target records и повторно валидирует tenant, permission и payload при подтверждении. Транзакционный каталог расширен до 14 безопасных команд: create/update/archive/restore клиента; create/update/status/transfer питомца; create/update/status задачи; create/update медицинского черновика и immutable addendum завершённой медкарты. Физический delete исключён. Приемы, вакцинации, счета, оплаты и склад остаются read/search capabilities до выделения общих canonical adapters с проверками расписания, врача, кассы и партий; прямой SQL-write Copilot для них запрещён. Regression покрывает lifecycle и версионирование; Copilot smoke — 82 проверки.
  - ADR-дополнение 2026-07-17 — переход от command parser к разговорному agent loop. Один turn состоит из server-built permission context, ограниченной истории диалога, model plan с кратким пользовательским объяснением (без раскрытия hidden chain-of-thought), детерминированных read tools, проверки недостающих/неоднозначных данных и proposal либо clarification. История передаётся модели только в пределах tenant/conversation и retention, а CRM-данные остаются недоверенными. Сбой провайдера больше не маскируется ответом «ничего не найдено»: UI получает явный degraded status, безопасный локальный разбор и список полей для проверки. Google использует нативный `systemInstruction`, остальные providers — штатный system contract. Первый вертикальный срез сохраняет естественный ответ, `plan`, `questions`, provider status и structured entities; расширяет create client/pet до уже существующих адресных и профильных полей и покрывает длинный intake Ковалева/Марселя. Возраст без точной даты рождения сохраняется текстом и не превращается в выдуманную дату; готовность владельца к рентгену не становится назначением врача. Следующие срезы: многократный tool loop с лимитом шагов; canonical write adapters приемов/вакцинаций/финансов/склада; resumable clarification state; agent evaluations по ролям и provider failover. Rollback отключает conversational planning отдельным feature flag и возвращает одношаговый resolver, не удаляя conversations, proposals, runs и созданные обычными командами записи.
  - Фактически по первому agent-loop срезу: planner получает до 12 последних redacted реплик, возвращает естественный `reply`, наблюдаемый `planSteps` и blocking `questions`; server resolver и approval boundary сохранены. Google payload разделяет `systemInstruction` и user contents, пустой provider output считается ошибкой. Degraded mode явно показывается в ответе и карточке, но продолжает безопасный локальный intake. Create-команды клиента и питомца сохраняют город, адрес, профильные поля и текстовые факты без выдуманной даты рождения. Regression-набор — 91 проверка. Прошли AI registry, auth (17), permissions (37), clients (68), pets (28), appointments (80), lint, build и syntax checks. Browser QA длинного текста Ковалева/Марселя подтвердил plan/degraded cards, отсутствие «Ничего не найдено», заполненные ФИО/контакты/город/адрес, породу/пол/кастрацию/возраст, полную жалобу, условный рентген-план, пустой диагноз и отсутствие console warning/error.

  - ADR-дополнение 2026-07-17 — отложенное заполнение существующего питомца. `pet.update` использует уже существующие системные колонки профиля и расширяется паспортом, репродуктивным статусом, группой крови, типом шерсти, размерной категорией и темпераментом. Новая capability `pet_anamnesis.update` пишет через тот же tenant-scoped и версионируемый контракт анамнеза, что и карточка питомца: содержание, питание, обработки, перенесённые заболевания, текущие препараты и поездки сохраняются только после preview/approval и требуют `medical_records.write`. Неуказанные поля не очищаются. Произвольные названия кормов и препаратов сохраняются в комментариях, а справочные selections проходят существующий species-aware каталог. Запрос «к нашему ортопеду» не превращается в выдуманного врача: appointment proposal появляется только после разрешения конкретного активного врача, филиала и реального слота; иначе agent возвращает один blocking clarification, сохраняя готовый diff остальных полей. Rollback убирает две capability из Wiki и command catalog; схема и уже сохранённые профиль/анамнез данные не меняются.
  - UX/contract-дополнение 2026-07-17 — proposal использует те же enum и species-aware catalog pickers, что и карточка питомца; создание нового элемента справочника из preview запрещено, потому что это отдельный side effect до общего подтверждения. На confirm backend повторно сверяет содержание, питание и препараты с системными и tenant-scoped справочниками. Большой клинический ввод оформлен как компактный composer с ограниченным auto-grow и отдельным расширенным редактором; голос и отправка находятся внутри поля. Вакцинации остаются read-only для Copilot до отдельной capability с проверкой вакцины, партии, врача и клинического контекста.
  - Фактически по срезу отложенного заполнения: длинный запрос на существующих Ковалева/Марселя разрешается без дублей в две атомарные команды — профиль питомца и версионированный анамнез. Preview показывает паспорт, точную дату рождения, вес, окрас, репродуктивный статус, группу крови, шерсть, размер, темперамент, содержание, рацион, обработки с датами, перенесённые заболевания, назначения и поездки. Частичный повторный update сохраняет остальные поля; idempotency не создаёт лишнюю версию; отсутствие `medical_records.write` блокирует подтверждение. Model и degraded path не превращают «перенесённые заболевания» в новый черновик медкарты. Запись к неуказанному ортопеду остаётся clarification до выбора врача, филиала и слота. Copilot regression: 91 базовая проверка + 15 сценариев среза; также прошли pets (28), permissions (37), auth (17), lint, build и syntax checks. Browser QA на локальной карточке подтвердил точные совпадения владельца/питомца, обе редактируемые команды, полный diff, даты обработок, отсутствие дубля/лишней медкарты и отдельное уточнение ортопеда даже при недоступном провайдере.
  - ADR-дополнение 2026-07-17 — подтверждаемый повторный приём и связанное напоминание. Capability `appointment.create` принимает только разрешённые server-resolved ID клиента, питомца, активного филиала и врача, точное время, длительность и причину; повторный приём может наследовать врача, филиал, длительность и причину только из последнего завершённого приёма того же питомца. Перед insert command adapter повторно проверяет tenant, owner relation, doctor/reason compatibility, рабочий интервал и пересечения врача/питомца. Permission-filtered краткая сводка доступной медкарты может попасть в `notes`, но не меняет клиническую запись. Следующая `task.create` связывается с созданным приёмом server-owned reference; оба результата выполняются одной idempotent-транзакцией только после preview/approval. Прямые вопросы по контактам, следующему приёму, медкартам, задачам, вакцинациям, финансам и складу получают фактический ответ из разрешённых полей без обязательной навигации в карточку; degraded parser отличает просьбу показать номер от создания напоминания и разрешает владельца через точное совпадение питомца. Rollback убирает `appointment.create` из capability catalog и перестаёт связывать новые задачи с результатом приёма; созданные domain records не удаляются. Regression содержит точную фразу про Нику, приём завтра в 16:00, медицинский комментарий и звонок в 12:00, а также вопросы о телефоне и следующем приёме без провайдера; Copilot — 91 + 26 проверок. Прошли appointments (80), tasks (13), permissions (37), auth (17), lint, build, syntax и `git diff --check`.
  - ADR-дополнение 2026-07-17 — ограниченный agent runtime и управляемая проактивность. Каждый turn получает server-owned budget до 8 наблюдаемых read/tool steps, сохраняет duration, mode, tool trace и result status, но не раскрывает hidden chain-of-thought. Blocking clarification сохраняет tenant/member-scoped continuation state с исходным запросом и разрешёнными кандидатами; следующий ответ продолжает intent, а не начинает независимую команду. Slot tool возвращает только реально свободные интервалы активных врачей/филиалов после проверки графика и конфликтов. Patient summary собирает permission-filtered клиническую хронологию, вакцинации, открытые задачи и будущие приёмы с датой актуальности и источниками. Write catalog расширяется только canonical preview/approval-командами: вакцинация с проверкой каталога/врача/партии, follow-up plan с immutable history, перенос/отмена приёма с причиной и message draft после service-consent/unsubscribe проверки; отправка сообщения, оплата и физическое списание склада не выполняются Copilot. Proposal позволяет исключить отдельное действие, не меняя типы остальных, и показывает warnings. User feedback хранится отдельно от clinical content и попадает в evaluation counters. Proactive suggestions являются read-only и никогда не создают side effects без нового proposal. Rollback feature flags отключают loop, continuation, proactive cards и новые commands; созданные domain records сохраняются, pending clarification истекает, а старый одношаговый resolver остаётся совместимым.
  - Фактически по срезу управляемого агента: turn trace и latency сохраняются отдельно, шаги ограничены восемью; clarification state продолжает исходный запрос, включая частично готовый proposal. UI показывает permission-filtered patient summary, реальные свободные окна, четыре быстрых вида feedback и позволяет исключить действие до confirm; технический tool trace сохраняется для аудита, но не выводится пользователю. Command catalog содержит создание/перенос/отмену приёма, follow-up lifecycle, вакцинацию, задачи и consent-aware message draft без фактической отправки; все writes проходят прежнюю preview/approval, tenant, permission, idempotency и audit границы. Вопросы и команды разведены: упоминание звонка внутри составной команды не превращается в справочный ответ о телефоне. Regression: Copilot 91 + 38 сценариев; прошли auth (17), permissions (37), clients (68), pets (28), appointments (80), tasks (13), vaccinations (4), lint, build и syntax checks. Browser QA подтвердил прямой ответ по телефону, sources/tool trace, сохранение feedback, partial proposal со сводкой и blocking clarification без implicit write; console errors отсутствуют.
  - UX/contract-дополнение 2026-07-17 — интерфейс переименован в Heew AI. Сайдбар восстанавливает последний активный диалог, показывает tenant/member-scoped историю и называет новый диалог по первому сообщению; архивный разговор больше не блокирует composer. Технические loading/diagnostic тексты скрыты, предупреждение об ошибках AI вынесено под ввод. `/settings/ai` больше не дублирует выбор модели, чат и клинический черновик: страница показывает месячные input/output tokens, количество runs, credits, 14-дневный тренд и распределение по purpose из tenant-scoped `ai_runs`, а Builder называется «Конструктор» и содержит ветеринарные примеры. Контракт каталога расширен optional-блоком `usage`; frontend показывает безопасное пустое состояние при rolling update со старым backend. Rollback может убрать агрегаты и новый UI без изменения таблиц или AI runs; существующие conversations и сообщения сохраняются. Прошли lint, build, syntax, auth (17), permissions (37), AI registry, Copilot 91 + 38. Browser QA подтвердил историю, desktop, полноэкранную панель и аналитику на 390 px, русские кейсы конструктора и отсутствие новых console errors после compatibility-fix.

Критерий выхода 9.5: врач или регистратор с любой рабочей страницы пишет либо диктует сведения о клиенте и питомце; AI находит разрешенные записи или предлагает создать недостающие, показывает источники и изменения, не допускает неоднозначный/запрещенный write и после подтверждения создаёт корректные связанные записи с аудитом. Отправка сообщений и другие новые возможности добавляются через capability catalog после первого выпуска.

Базовый критерий этапа 9 достигнут: AI полезен на динамических данных, объясняет источники и технически не может превысить роль. Этап считается продуктово завершенным после `9.5`.

## Этап 10 — extension platform (отложен до готовности продукта)

Этап не начинается до закрытия D2–D5 и gate `R1` ниже. Manifest нужен не текущим встроенным интеграциям, а install/upgrade/review lifecycle независимых пакетов; начинать его поверх незавершенного ядра означает стабилизировать speculative contract и затем переносить в него меняющиеся доменные ошибки. UniSender, Mango Office и Heew AI пока остаются модулями монолита с единым permission-aware экраном настроек. Первый manifest проектируется только после готовности продукта и утверждения реального installable extension/партнера.

- [ ] `10.1` Manifest приложения с version, permissions и dependencies.
- [ ] `10.2` Декларации objects, fields, relations, views, layouts и workflows.
- [ ] `10.3` Изолированные server functions с HTTP, schedule и record triggers.
- [ ] `10.4` Sandboxed UI widgets и command actions.
- [ ] `10.5` OAuth connections и безопасное хранилище secrets.
- [ ] `10.6` Install, upgrade, data migration, rollback и uninstall hooks.
- [ ] `10.7` Подписанные пакеты, внутренний каталог и review permissions.
- [ ] `10.8` SDK и тестовый стенд для партнеров.

Критерий выхода: новое расширение устанавливается как версионируемый пакет без ручного изменения ядра.

## Параллельные доменные потоки

Эти требования не исчезают, но выполняются после соответствующей платформенной зависимости или как P0-исправления.

### D1 — регистратура и коммуникации

- [x] `D1.1` Быстрое сообщение клиенту с шаблоном и журналом доставки.
  - [x] `D1.1.1` Выбрать канал из разрешенных согласиями клиента.
  - [x] `D1.1.2` Подставить клиентский, питомцевый и приемный контекст в шаблон.
  - [x] `D1.1.3` Показать preview адресата и текста до отправки.
  - [x] `D1.1.4` Сохранить provider ID, status, attempts, error и timestamps.
  - [x] `D1.1.5` Не считать «поставлено в очередь» успешной доставкой.
- [x] `D1.2` Статусы подтверждения приема.
  - [x] `D1.2.1` Состояния not_sent, sent, delivered, confirmed, declined и failed.
  - [x] `D1.2.2` История каждого перехода с actor/provider.
  - [x] `D1.2.3` Ответ клиента не меняет медицинский статус приема без явного правила.
  - [x] `D1.2.4` Фильтры регистратора по неподтвержденным и ошибкам доставки.
- [x] `D1.3` Лист ожидания освободившегося окна.
  - [x] `D1.3.1` Отдельная сущность запроса ожидания, не статус appointment.
  - [x] `D1.3.2` Причина приема, филиалы, врачи, диапазон времени и приоритет.
  - [x] `D1.3.3` Предложение окна нескольким клиентам без двойного бронирования.
  - [x] `D1.3.4` Expiration предложения и audit результата.
- [x] `D1.4` Повторяющиеся и групповые записи.
  - [x] `D1.4.1` Recurrence rule, исключения серии и изменение single/future/all.
  - [x] `D1.4.2` Несколько питомцев одного или связанных владельцев.
  - [x] `D1.4.3` Проверка конфликтов каждого occurrence.
  - [x] `D1.4.4` Независимый billing/medical lifecycle каждого визита.
- [x] `D1.5` Онлайн-запись и правила переноса/отмены.
  - [x] `D1.5.1` Реальные свободные slots из графика и ресурсов.
  - [x] `D1.5.2` Clinic-configured horizon, lead time и cancellation window.
  - [x] `D1.5.3` Identity verification владельца без раскрытия чужих данных.
  - [x] `D1.5.4` Предоплата для выбранных причин без дискриминационных правил.
- [x] `D1.6` Согласия, отписки и предпочтительные каналы.
  - [x] `D1.6.1` Раздельные service, marketing и legal consent purposes.
  - [x] `D1.6.2` Source, version, timestamp и actor каждого согласия.
  - [x] `D1.6.3` Немедленное применение unsubscribe ко всем массовым jobs.
  - [x] `D1.6.4` Export истории согласий для спорной ситуации.
- [x] `D1.7` Дубли клиентов и питомцев.
  - [x] `D1.7.1` Предупреждение по телефону, email, чипу и документам.
  - [x] `D1.7.2` Merge preview с выбором surviving values.
  - [x] `D1.7.3` Перепривязка relations без потери истории.
  - [x] `D1.7.4` Неизменяемый merge audit и возможность обнаружить происхождение.
- [x] `D1.8` Лояльность и клиентский баланс.
  - [x] `D1.8.1` Дисконтные карты и правила максимальной скидки.
  - [x] `D1.8.2` Бонусные начисления/списания отдельными движениями.
  - [x] `D1.8.3` Аванс, возврат аванса и прозрачный ledger.
  - [x] `D1.8.4` Запрет отрицательного/ручного изменения без permission и audit.
- [x] `D1.9` План повторного визита без фиктивного слота расписания.
  - [x] `D1.9.1` Отдельная tenant-scoped сущность `follow_up_plan`: исходный прием, клиент, питомец, причина, due window, предпочтительные филиал/врач и status.
  - [x] `D1.9.2` Состояния pending, contacted, booked и cancelled с неизменяемой историей переходов, actor и reason.
  - [x] `D1.9.3` Идемпотентная связь с фактически созданным appointment; повторное выполнение workflow не создаёт второй план или прием.
  - [x] `D1.9.4` Запись appointment только после выбора реального slot и полной проверки филиала, врача, ресурса и конфликтов; автоматический fallback создаёт задачу регистратуре.
  - [x] `D1.9.5` Перенос, отмена и завершение связанного приема корректно пересчитывают или закрывают ожидающие напоминания без потери audit.

**ADR D1-RECEPTION (2026-07-19).** Базовый процесс регистратуры не зависит от Mango или иной платной телефонии. Ручной звонок, визит за стойку, Mango, online и internal создают одну tenant-scoped сущность `reception_case`; интеграция может только автоматически передать источник, внешний ID, номер и timestamps. Клиент и питомец остаются master records и не получают статус очереди: обращение хранит введенные контактные данные до безопасного разрешения личности, затем ссылается на их ID. Лист ожидания свободного слота, follow-up и физическая очередь не смешиваются. Appointment создается только после выбора реального филиала, врача и времени; отсутствие врача ведет в очередь распределения. Все переходы имеют append-only event history, actor и optimistic version. Метрики выводятся из событий, показывают median/P90 и coverage источника; недоступные без провайдера метрики звонка не имитируются ручными данными. AI может подготовить редактируемый intake и кандидатов, но не подтверждает личность, диагноз, клинический приоритет или запись без человека. Expand-миграция additive; rollback скрывает route/UI и прекращает новые записи, сохраняя обращения и события.

- [x] `D1.10` Рабочее место регистратуры и универсальные обращения.
  - [x] `D1.10.1` Ручной звонок и визит за стойку работают без внешней интеграции; Mango является optional adapter.
  - [x] `D1.10.2` Поиск/связь клиента и питомца, безопасное прогрессивное создание карточек и предупреждение дублей.
  - [x] `D1.10.3` Очереди new, clarification, unassigned, waiting room, callback, scheduled и closed с actor/version/history.
  - [x] `D1.10.4` Назначение ответственного и врача tenant-scoped; appointment появляется только после реального slot validation.
- [x] `D1.11` Оперативные SLA и воронка регистратуры.
  - [x] `D1.11.1` Live WIP, oldest age, overdue, arrival-to-doctor и time-to-claim.
  - [x] `D1.11.2` Median/P90 по этапам, источникам, филиалам и исходам.
  - [x] `D1.11.3` Нагрузка смены без примитивного рейтинга сотрудников.
- [x] `D1.12` Продвинутая аналитика спроса и качества.
  - [x] `D1.12.1` Воронка contact → identified → scheduled → arrived → started → completed.
  - [x] `D1.12.2` Heatmap спроса, неудовлетворенный спрос и причины потерь.
  - [x] `D1.12.3` Полнота данных, дубли, reopen/transfer и coverage automatic/Heew/manual.

  - Фактически: добавлено отдельное permission-aware рабочее место `/reception` с ручным звонком и визитом за стойку без Mango, поиском и каноническим прогрессивным созданием клиента/питомца, живой очередью, callback/unassigned/clarification состояниями, назначением врача и запретом `scheduled` без связанного реального appointment. Additive таблицы `reception_cases` и append-only `reception_case_events` tenant-scoped; create идемпотентен, update требует optimistic version, transitions и ссылки повторно валидируются backend-ом, writes аудируются. Метрики 7/30/90 дней содержат live SLA, oldest WIP, funnel, median/P90 до взятия/врача/результата, разрезы источника/филиала/исхода, heatmap в timezone клиники, unmet demand, workload без рейтинга, completeness, duplicate risk, reopen/transfer и явную coverage automatic/Heew event.
  - Проверено: reception smoke (18), auth (17), permissions (37), clients (68), pets (28), appointments (80), dashboard/layouts, client operations, telephony (13), tasks (13), lint, production build и syntax check. Browser QA на изолированной БД подтвердил owner ручной звонок с созданием карточек, walk-in с обязательным филиалом, живую очередь, назначение врача, полный экран метрик, doctor denied UI/direct route, ширину 390 px без horizontal overflow и чистую console. Отдельный не затронутый Copilot follow-up regression остался time-dependent: fixture ожидает будущий приём 18 июля 2026, который на текущую дату 19 июля 2026 уже находится в прошлом; основной Copilot smoke (91) прошёл.

**ADR D1-COMMS (2026-07-18).** Внешние SMS и email отправляются через собственный аккаунт UniSender каждой клиники: клиника самостоятельно принимает оферту провайдера, пополняет баланс, регистрирует отправителей и контролирует расходы в личном кабинете UniSender. Heew хранит API-ключ зашифрованно на tenant-уровне, не выступает продавцом или платёжным посредником, сохраняет provider ID/статус/стоимость доставки и применяет согласия `D1.6` перед каждой отправкой. Массовые маркетинговые кампании остаются вне текущего scope; реализована индивидуальная сервисная отправка с preview, журналом, проверкой статуса и безопасным повтором.

Миграция additive и повторяемая: tenant-scoped настройки и индекс отчетов создаются через `IF NOT EXISTS`. Rollback к предыдущему коду не требует удаления таблицы/индекса и сохраняет зашифрованные настройки и журнал доставок; оперативный kill switch — `enabled=0`, после чего внешняя отправка и страница отчетов недоступны без потери истории.

- Фактический результат 2026-07-18: добавлен отдельный permission-aware отчет UniSender по tenant-scoped журналу доставок с периодами 7/30/90 дней, KPI доставки и стоимости, графиками динамики/каналов, списком ошибок и empty/error states. Навигация и прямой маршрут доступны только при активной настроенной интеграции; API не возвращает ключ или его hint пользователям с правом просмотра отчетов. Owner, denied role, inactive integration, desktop/mobile и console QA покрыты.

- UX-дополнение 2026-07-18: настройки UniSender перенесены из операционного экрана в единый раздел «Настройки → Интеграции» вместе с Mango Office и Heew AI. Вкладки permission-aware, старые `/settings/ai` и `/settings/telephony` сохранены как compatibility-входы, а «Клиентские операции» ведут администратора в новый раздел вместо дублирования формы. Owner/doctor, desktop/mobile и console QA пройдены без изменения backend-контрактов или хранения секретов.

  - UX/lifecycle-дополнение 2026-07-17: интерфейс явно предлагает удалить клиента и питомца через обратимое архивирование, задачу и приём — через отмену с сохранением истории. Для медкарты архивировать и восстанавливать можно только draft; completed запись backend отклоняет, физический DELETE клинических данных не добавлен. Все новые переходы tenant-scoped, permission-protected и аудируются; smoke покрывает restore, forbidden role и запрет архивации completed записи.

  - UX/navigation/lifecycle-дополнение 2026-07-20: сайдбар сгруппирован по рабочим контурам «Главное / Работа / Клиенты / Медицина / Учёт / Объекты клиники» и показывает только разрешённые роли пункты; технический «Склад» удалён из видимого меню до появления рабочего контура. В реестрах и карточках клиентов/питомцев добавлено единое меню действий с permission-aware архивированием и восстановлением. Архивация клиента теперь сначала показывает impact, затем одной транзакцией архивирует его активных питомцев и отменяет только будущие не начатые приёмы; прошлые, завершённые и начатые приёмы, медкарты, счета и документы сохраняются. Audit payload хранит точный список каскадно архивированных питомцев, поэтому восстановление возвращает только их и не переоткрывает отменённые приёмы. Причина обязательна, все затронутые сущности получают audit events; rollback к предыдущему коду не требует schema migration и сохраняет уже выставленные статусы и аудит. Проверены owner/doctor, desktop/390 px и console; smoke: clients 79, pets 32, appointments 80, auth 17, permissions 37, dashboard/layouts, tasks 13, clinical episodes/treatment plans 43 и client operations; lint, build и syntax check прошли.

### D2 — цельный клинический цикл

**ADR D2-EPISODE (2026-07-19).** Клинический эпизод является отдельной tenant-scoped сущностью с immutable UUID `episode_id` и ровно одним исходным приемом; это доменный correlation ID, который наследуют медкарта, оказанные услуги, счет, задачи и план повторного визита. Связи заполняются additive-миграцией и idempotent DB triggers для всех существующих и новых write paths; tenant каждой стороны повторно проверяется API. Готовность эпизода вычисляется из фактических записей и показывает врачу незавершенные обязательные шаги, но не блокирует клиническое решение. Оказанная услуга выбирается только из активного справочника, получает snapshot цены филиала и добавляется в неоплаченный draft-счет; API не выставляет счет, не проводит оплату и не меняет цену вручную. Контроль создается явным действием врача как follow-up plan либо задача с ответственным и сроком. Все episode writes транзакционны и аудируются с `episodeId`; завершенные медицинские и финансовые записи не переписываются. Rollback возвращает прежний UI/API, сохраняя additive IDs, ledger оказанных услуг и draft-счета; таблицы и колонки не удаляются.

- [x] `D2.1` Связать прием → медкарта → исследование/диагноз → назначение → счет → контроль.
  - [x] `D2.1.1` Единый correlation ID клинического эпизода.
  - [x] `D2.1.2` Видимость незавершенных обязательных шагов врачу.
  - [x] `D2.1.3` Добавление оказанных услуг в счет без скрытого автопроведения оплаты.
  - [x] `D2.1.4` Контрольный визит или задача из плана лечения.

  Фактический результат 2026-07-19: добавлены additive tenant-scoped `clinical_episodes`, ledger оказанных услуг и журнал episode actions; immutable UUID backfill и triggers связывают существующие и новые приемы, медкарты, счета, задачи и follow-up plans. Рабочее место врача показывает готовность шести шагов, позволяет добавить диагноз/исследование/назначение, провести услугу по snapshot цены филиала только в неоплаченный draft-счет и создать контроль как повторный визит либо задачу. Episode API проверяет tenant и permissions, защищает idempotency, запрещает запись после завершения и не дает generic-редактору счета молча удалить оказанную услугу; изменения аудируются с `episodeId`. Миграция прав отдельно обновляет существующие системные роли, включая врача.

  Проверено: `test:clinical-episodes` — 29 проверок; auth — 17, permissions — 37, clients — 68, pets — 28, appointments — 80, billing — 15, tasks — 13, client operations и reception; lint, build и syntax checks. Browser QA пройден для owner, существующего doctor и запрещенного client; desktop и 390 px без горизонтального переполнения, console warning/error отсутствуют.

  Перепроверено 2026-08-01: статус `D2.1` подтверждён кодом и актуальным `test:clinical-episodes` — 43 проверки. Episode correlation, readiness, draft-счёт без автоплаты, follow-up/task, tenant isolation и отрицательные permission-сценарии остаются рабочими; исправление checkbox не требуется.
- [x] `D2.2` Справочник диагнозов, синонимы и избранное.

  **ADR D2-DIAGNOSIS (2026-07-19).** Диагноз определяется tenant-scoped записью каталога с immutable UUID и immutable нормализованным `code`; изменяемыми остаются label, synonyms и species scope. Клиническая фиксация диагноза хранится отдельно от каталога и содержит snapshot code/label, статус `preliminary` или `confirmed`, автора и историю переходов, поэтому rename/deactivate каталога не переписывает старую медкарту. Подтверждение выполняет пользователь с клиническими правами только в draft-медкарте; completed запись изменяется лишь через существующий version/addendum lifecycle. Избранное принадлежит account внутри tenant и не меняет общий каталог. Lifecycle каталога: active → deactivated → restored; физический DELETE и каскадное удаление клинических ссылок запрещены. Миграция additive/idempotent, legacy свободный текст `medical_records.diagnosis` и старые `medical_record_items` остаются read-compatible; rollback отключает новый UI/API без удаления каталога, snapshots и истории.

  - [x] `D2.2.1` Codes, labels, synonyms, species scope и status.
  - [x] `D2.2.2` Предварительный и подтвержденный диагноз.
  - [x] `D2.2.3` Избранное пользователя без изменения общего справочника.
  - [x] `D2.2.4` Deactivate без разрушения старых medical records.

  Фактический результат 2026-07-19: добавлен additive tenant-scoped каталог диагнозов с immutable code, label, synonyms, species scope, статусами active/deactivated и audit refs; существующие системные роли получили `diagnoses.view/use/manage` без ручного пересоздания клиники. Медкарта хранит структурированные диагнозы отдельными snapshot-записями с code/label/status/note/author и history, поэтому rename/deactivate каталога не меняет старые клинические записи. Врач может искать, добавлять предварительный диагноз и подтверждать его в draft-медкарте; owner/manager управляет каталогом, архивирует и восстанавливает записи через явное подтверждение. Избранное персональное для account внутри tenant и сортирует каталог без изменения общего справочника. Legacy свободный текст диагноза и старые medical record items остаются read-compatible.

  Проверено: `test:diagnoses` — 34 проверки; `test:clinical-episodes` — 29, auth — 17, permissions — 37, clients — 68, pets — 28, appointments — 80, tasks — 13; lint, build и syntax checks. Browser QA пройден на изолированной копии базы для owner, doctor, запрещенного client и новой пустой клиники; подтверждены поиск по synonyms, персональное избранное, snapshot после rename/deactivate, восстановление, empty state, 390 px без горизонтального переполнения и отсутствие console warning/error.

  Перепроверено 2026-08-01: статус `D2.2` подтверждён кодом и всеми 34 актуальными проверками `test:diagnoses`; каталог, snapshots, избранное, deactivate/restore, tenant и role boundaries соответствуют roadmap, поэтому checkbox остаётся завершённым.
- [x] `D2.3` План лечения и контрольные точки.

  **ADR D2-TREATMENT-PLAN (2026-07-19).** План лечения является tenant-scoped защищённой сущностью клинического эпизода и draft-медкарты; он хранит проблему, цель и ответственного, а каждое intervention является отдельной исполняемой контрольной точкой со snapshot описания, расписанием, ответственным и приоритетом `required`, `recommended` или `optional`. Плановая и фактическая стоимость хранятся целыми копейками и агрегируются из контрольных точек; это клиническая оценка, она не создаёт и не изменяет счёт. Переход контрольной точки из `planned` в `in_progress`, `completed` или `deviated` append-only фиксирует actor, время, суммы и причину; для отклонения причина обязательна. План автоматически становится `completed` или `deviated`, когда все точки терминальны, и после этого не переписывается. Все связи с episode, medical record и membership повторно валидируются в одном tenant; физическое удаление плана, точек и истории запрещено. Миграция additive/idempotent; legacy назначения остаются read-compatible. Rollback скрывает новый UI/API и прекращает новые записи, сохраняя планы, snapshots, стоимость и историю.
  - [x] `D2.3.1` Проблема, цель, intervention, schedule и owner.
  - [x] `D2.3.2` Варианты «необходимо / желательно / опционально».
  - [x] `D2.3.3` Плановая и фактическая стоимость.
  - [x] `D2.3.4` Выполнение, отклонение и причина отклонения.

  Фактический результат 2026-07-19: добавлены tenant-scoped планы лечения и исполняемые interventions клинического эпизода с проблемой, целью, расписанием, сроком, ответственным и приоритетом required/recommended/optional. Плановые и фактические суммы хранятся в копейках и агрегируются отдельно от billing; контрольные точки проходят разрешённые переходы planned → in progress → completed/deviated, отклонение требует причины, а терминальный статус плана рассчитывается автоматически. Врач может создать план, добавить несколько точек, выполнить или отклонить их через подтверждение; completed эпизод/медкарта неизменяемы. Additive schema, tenant validation, системные права, append-only history и audit реализованы без изменения legacy назначений.

  Проверено: `test:treatment-plans`/clinical episodes — 43 проверки, diagnoses — 34, auth — 17, permissions — 37, clients — 68, pets — 28, appointments — 80, billing — 15, tasks — 13; lint, production build и syntax checks. Browser QA на изолированной БД подтвердил owner create/deviation flow, обязательную причину, readiness, empty state, 390 px без горизонтального переполнения и отсутствие console warning/error.

  UX-коррекция 2026-07-19: presentation layer D2.1–D2.3 больше не показывает врачу служебные API-коды как выбранные значения. Важность, статус диагноза, тип назначения и статусы счёта имеют явные русские labels; `Intervention`, `Schedule`, `snapshot` и `ID` заменены пользовательскими русскими формулировками. Внутренний immutable код диагноза скрыт из клинического выбора и остаётся явно помеченным только в административном управлении справочником.
- [x] `D2.4` Лабораторные заявки, образцы, результаты и критические значения.

  **ADR D2-LABORATORY (2026-07-21).** Лабораторный контур разделяет назначение, физический образец, выполнение исследования, опубликованный отчёт и клиническое ознакомление: у них независимые lifecycle и append-only history, а единый статус в UI является только вычисляемой сводкой. Каталог хранит immutable codes исследований, panels и показателей; требования к биоматериалу, контейнеру, методу, единицам, reference ranges и critical thresholds версионируются, а order/result сохраняют snapshots, поэтому изменение каталога не переписывает историю. Один order может содержать несколько исследований и образцов; barcode уникален внутри tenant, повторная печать аудируется, reject/recollect сохраняет исходную пробу и причину, каждое collection/transfer/receive событие фиксирует actor и время. Структурированные результаты являются источником данных, файл — проверенным приложением; ручной ввод и будущие instrument adapters входят через один idempotent adapter-neutral contract. Abnormal и critical различаются: critical report после лабораторного подтверждения создаёт отдельное неустранимое предупреждение, которое врач подтверждает с клиническим действием или обязательной причиной; открытие экрана не считается acknowledgment. Опубликованный результат не редактируется: correction создаёт новую версию с diff/reason/author, исходная версия сохраняется, а изменившееся critical значение требует нового acknowledgment. Связь со счётом добавляет услугу только в неоплаченный draft и не проводит оплату; отмена не переписывает issued/paid документы. Системные роли получают раздельные permissions на view/order/collect/result/verify/acknowledge/catalog; tenant всех patient, episode, provider, service и staff relations повторно проверяется backend. Миграция additive/idempotent; rollback скрывает UI/API и прекращает новые записи, сохраняя orders, specimens, reports, versions, acknowledgments, billing links и audit.
  - [x] `D2.4.1` Каталог исследований, panels и reference ranges по виду/возрасту/полу.
  - [x] `D2.4.2` Order из приема/медкарты и связь со счетом.
  - [x] `D2.4.3` Sample, container, barcode, collection и chain of custody.
  - [x] `D2.4.4` Статусы назначено/взято/отправлено/в работе/готово/подтверждено.
  - [x] `D2.4.5` Ручной ввод, файл и будущий instrument adapter.
  - [x] `D2.4.6` Critical flag и подтверждение ознакомления врачом.
  - [x] `D2.4.7` Версии исправленного результата без потери исходного.

  Фактический результат 2026-07-21: реализован tenant-scoped лабораторный вертикальный срез от назначения в активном клиническом эпизоде до подтверждённого результата и явного клинического acknowledgment. Добавлены versioned каталог исследований/панелей/показателей и reference ranges, providers, связь лабораторных услуг только с draft-счётом, образцы с tenant-unique barcode и append-only chain of custody, reject/recollect, вычисляемый lifecycle заявки, структурированный ручной ввод и проверенные PDF/JPEG/PNG-приложения, critical thresholds, раздельные permissions системных ролей, correction как новая версия и защита связанных строк счёта. UI содержит очередь, loading/empty/error/role-aware состояния, формы на компонентах общей дизайн-системы без нативных select, адаптивный layout и безопасные диалоги причин. Профильный smoke покрывает 45 положительных и отрицательных проверок, включая tenant/role границы, idempotency, snapshots диапазонов, critical acknowledgment и сохранение исходной версии результата; browser QA пройден для владельца и врача на desktop/390 px без горизонтального overflow и console warning/error.
- [x] `D2.5` Хирургический и анестезиологический протокол.
  **ADR D2-SURGERY (2026-07-31).** Хирургический протокол является отдельной tenant-scoped сущностью клинического эпизода и draft-медкарты с lifecycle `draft → in_progress → recovery → completed`; отмена допустима только до начала с обязательной причиной. Pre-op checklist, подтверждение согласия, риск, команда, введённые препараты, мониторинг, события, материалы, recovery observations и история переходов хранятся раздельно и append-only после фиксации. Обязательный пункт checklist можно отметить выполненным либо отклонённым только с клинической причиной; начало требует подтверждённого согласия, классификации риска, хирурга, анестезиолога и разрешённых обязательных пунктов. Препараты и показатели фиксируют snapshot, автора и время и не переписываются. Имплант/материал выбирается только из активной tenant-scoped номенклатуры и склада; backend атомарно распределяет количество по пригодным FEFO/FIFO партиям с учётом активных резервов, создаёт отрицательные движения общего append-only ledger и сохраняет batch/serial snapshot. Проведение требует одновременно `surgery.materials` и `inventory.manage`; дефицит отклоняет всю операцию. Завершение требует recovery observation и плана выписки, фиксирует осложнения и immutable завершённый snapshot; correction выполняется будущим дополнением, а не редактированием completed протокола. Rollback отключает routes/UI и новые записи, сохраняя протоколы, историю и ledger movements; проведённые списания не удаляются и исправляются компенсирующим складским процессом.
  - [x] `D2.5.1` Pre-op checklist, consent и risk classification.
  - [x] `D2.5.2` Команда, препараты, дозы, monitoring и events.
  - [x] `D2.5.3` Implant/material traceability и списание партий.
  - [x] `D2.5.4` Recovery, complications и discharge plan.

  Фактический результат 2026-08-01: реализован tenant-scoped хирургический протокол активного клинического эпизода с lifecycle draft → операция → восстановление → завершён, обязательным pre-op checklist, consent, ASA risk, хирургом и анестезиологом. Препараты, дозы, пути введения, мониторинг, события и recovery observations сохраняются append-only с автором и временем; отмена draft и отклонение обязательного пункта требуют причины. Материалы и импланты списываются атомарно из общего складского ledger по FEFO/FIFO с batch/serial snapshot, активными резервами и совместной проверкой `surgery.materials` + `inventory.manage`; дефицит отклоняет всю транзакцию. Завершение требует recovery, описания осложнений и плана выписки, после чего клинические записи неизменяемы. UI встроен в рабочее место врача и содержит loading, empty, error, read-only, completed/cancelled состояния и явные подтверждения опасных переходов.

  Проверено: `test:surgery` — 56 проверок; clinical episodes — 43, diagnoses — 34, laboratory — 45, inventory — 131, auth — 17, permissions — 37, clients — 79, appointments — 80; lint, production build и syntax check прошли. Browser QA на изолированной копии базы подтвердил owner workflow, doctor без складского списания, запрещённого client, desktop и 390 px без горизонтального overflow и отсутствие console warning/error.
- [x] `D2.6` Электронные подписи и неизменяемые юридически значимые версии.
  **ADR D2-SIGNATURES (2026-08-01).** Подписываемая версия является отдельным tenant-scoped append-only envelope поверх уже существующего источника документа: в первом срезе это завершённая медкарта и выданный клиентский документ. Envelope хранит канонический JSON snapshot, SHA-256 hash, тип и ID источника, последовательный номер, ссылку на предыдущую версию, причину коррекции, автора и время; UPDATE/DELETE версий и подписей запрещены database triggers. Завершение медкарты и выдача документа создают базовую версию, а дополнение к завершённой медкарте — новую версию, не изменяя подписанный snapshot. Подпись фиксирует snapshot личности сотрудника и его ролей, purpose, server timestamp, метод и отдельный proof hash; текущий метод — простая электронная подпись подтверждённым паролем внутри аутентифицированной сессии, он явно не объявляется квалифицированной электронной подписью. Просмотр и export каждый раз пересчитывают hash snapshot и proof каждой подписи; несовпадение показывается как нарушение целостности и не маскируется новой подписью. Доступ требует отдельного права подписи/просмотра и исходного object permission; tenant берётся только из session. Миграция additive/idempotent и backfill создаёт исходные envelopes для существующих завершённых медкарт и выданных документов. Rollback отключает routes/UI и новые envelope-записи, сохраняя snapshots, signatures и audit; удалять их при откате запрещено.
  - [x] `D2.6.1` Подписываемый snapshot и hash.
  - [x] `D2.6.2` Signer identity, method, timestamp и purpose.
  - [x] `D2.6.3` Correction только новой версией/дополнением.
  - [x] `D2.6.4` Проверка целостности при просмотре и export.

  Фактический результат 2026-08-01: реализован общий tenant-scoped append-only envelope для завершённых медкарт и выданных клиентских документов. Канонический snapshot включает содержимое документа, структурированные назначения/диагнозы, дополнения и hashes вложений; SHA-256, последовательный номер и цепочка previous version пересчитываются при каждом просмотре и export. Завершение медкарты и выдача документа создают базовую версию, клиническое дополнение — новую связанную версию без переноса старой подписи. Простая электронная подпись требует отдельного permission, подтверждения, текущего пароля и активной session и фиксирует signer/roles snapshot, method, purpose, server timestamp и proof hash; она явно не маркируется как КЭП. Database triggers запрещают UPDATE/DELETE version/signature, writes и exports аудируются, tenant и исходный object permission проверяются backend. Обычное открытие выданного документа читает проверенный immutable snapshot и блокируется при нарушении целостности. Additive/idempotent backfill сохраняет существующие завершённые медкарты и выданные экземпляры.

  UX: реестр медкарт получил компактные колонки, status badges, empty state и адаптивные строки; завершённая карта показывается как read-only документ без форм скрытого изменения и поздних вложений. Для каждой неизменяемой версии доступен просмотр фактически зафиксированных жалоб, осмотра, диагноза, рекомендаций, назначений и дополнений, а интерфейс объясняет связь версии, подписи и последующей коррекции. Browser QA подтверждён для владельца и врача, desktop и 390 px без horizontal overflow и console warning/error.

  Проверено: `test:document-signatures` — 30 проверок; auth — 17, permissions — 37, clients — 79, appointments — 80, clinical episodes/treatment plans — 43, diagnoses — 34, surgery — 56; lint, production build и syntax checks прошли.
- [x] `D2.7` Исполнимые клинические протоколы.
  **ADR D2-PROTOCOLS (2026-08-01).** Клинический протокол определяется tenant-scoped immutable code и набором неизменяемых опубликованных версий. Версия хранит applicability rules по виду пациента и контекстным терминам, а также ordered checklist со стабильными step codes и приоритетом `required` либо `recommended`; изменение создаёт следующую версию и не переписывает уже начатые исполнения. В клиническом эпизоде врач явно фиксирует применимость конкретной версии: `applicable` создаёт snapshot шагов, `not_applicable` требует клиническую причину и сохраняется как самостоятельное решение. Выполнение и отклонение шага append-only фиксируют actor, время и обязательную причину отклонения; протокол информирует, но не блокирует завершение медкарты или решение врача. Аналитика разделяет required/recommended и считает соблюдение только среди `applicable` исполнений, показывая исключённые `not_applicable` отдельно. Все patient, episode, medical record и protocol relations повторно проверяются в одном tenant; опубликованные версии и история защищены от UPDATE/DELETE. Миграция additive/idempotent; rollback отключает routes/UI и новые исполнения без удаления версий, клинических причин и истории.
  - [x] `D2.7.1` Versioned checklist по виду, проблеме и контексту.
  - [x] `D2.7.2` Обязательные и рекомендованные шаги.
  - [x] `D2.7.3` Отклонение с клинической причиной, без жесткой блокировки врача.
  - [x] `D2.7.4` Аналитика соблюдения только с учетом применимости протокола.

  Фактический результат 2026-08-01: реализован tenant-scoped каталог исполнимых клинических протоколов с immutable code, active/deactivated lifecycle и неизменяемыми опубликованными версиями. Каждая версия сохраняет snapshot названия, клинической проблемы, applicability rules по виду и контекстным терминам и ordered checklist со стабильными codes и важностью required/recommended; новая публикация не меняет уже начатое исполнение. В активном эпизоде врач явно выбирает `applicable` либо `not_applicable`: применимый протокол создаёт snapshot шагов, неприменимость и любое отклонение требуют клиническую причину. Решения и закрытие checklist имеют append-only history и audit, database triggers защищают версии, исполнения и историю от удаления/переписывания, а завершение медкарты не блокируется протоколом. Отчёт за период отдельно показывает required/recommended completion и исключает `not_applicable` исполнения из знаменателя, сохраняя их отдельным числом. Backend повторно проверяет tenant эпизода, медкарты и протокола; doctor/assistant могут просматривать и выполнять, owner/manager — публиковать версии, управлять lifecycle и видеть аналитику.

  UX встроен в рабочее место врача: loading/error/empty/read-only состояния, подбор по виду и контексту без показа внутренних UUID, явный выбор применимости, подтверждение причины отклонения, статус каждого шага, закрытый checklist, управление опубликованными и деактивированными версиями и объяснение методики аналитики. Browser QA на изолированной копии базы подтвердил полный owner flow publish → applicable → completed/deviated → analytics, ограниченного врача без manage/analytics, desktop и 390 px без horizontal overflow и console warning/error.

  Проверено: `test:clinical-protocols` — 31 проверка; auth — 17, permissions — 37, clients — 79, pets — 32, appointments — 80, clinical episodes/treatment plans — 43, diagnoses — 34, surgery — 56, document signatures — 30; lint, production build, syntax и `git diff --check` прошли.
- [x] `D2.8` Клиническая безопасность.
  **ADR D2-SAFETY (2026-08-11).** Клиническая безопасность рассчитывается сервером как permission-aware snapshot в контексте tenant-scoped клинического эпизода и не является диагнозом или автоматическим запретом лечения. Первая версия правил использует только проверяемые данные Heew: активные аллергии и хронические состояния пациента, активные назначения, заполненность дозы/кратности, последние измерения веса и неподтверждённые критические лабораторные результаты. Каждое предупреждение имеет стабильный fingerprint, код и версию правила, severity, понятное объяснение, фактические значения и ссылки на source object/record; неизвестные лекарственные взаимодействия не имитируются без отдельного нормализованного справочника. Acknowledge и override доступны только роли с отдельным клиническим permission, требуют причины для override и создают append-only решение со snapshot предупреждения, actor и временем; новое изменение исходных данных создаёт новый fingerprint и требует нового решения. Решение врача не скрывает предупреждение, а меняет его состояние. Database triggers запрещают UPDATE/DELETE решений. Миграция additive/idempotent; rollback отключает routes/UI и permission, сохраняя историю решений для повторного включения.
  - [x] `D2.8.1` Аллергии, хронические состояния и активные препараты в постоянной шапке.
  - [x] `D2.8.2` Красные флаги конфликтов, пропусков и опасной динамики.
  - [x] `D2.8.3` Объяснимый источник каждого предупреждения.
  - [x] `D2.8.4` Acknowledge/override врачом с причиной.

  Фактический результат 2026-08-11: постоянная клиническая шапка рабочего места врача и медкарты показывает активные аллергии, хронические состояния и назначения рядом с весом и вакцинациями. Новый tenant-scoped safety snapshot рассчитывает красные флаги по проверяемым структурированным данным: совпадение названия активного препарата с аллергией, отсутствие дозы/кратности, изменение веса не менее чем на 10% между двумя последними измерениями и финальный критический лабораторный результат без клинического ознакомления. Каждое предупреждение возвращает стабильный SHA-256 fingerprint, rule code/version, severity, объяснение, факты и source object/record/field; UI раскрывает provenance и явно сообщает, что предупреждение не заменяет решение врача. Неизвестные лекарственные взаимодействия не симулируются без нормализованного справочника.

  Врач с `clinical_safety.acknowledge` может зафиксировать ознакомление либо override; override требует клиническую причину. Решение хранит snapshot предупреждения, actor и время, остаётся видимым, уменьшает только число нерешённых предупреждений и не скрывает сам риск. Изменение источников меняет fingerprint и требует нового решения. История append-only защищена SQLite triggers от UPDATE/DELETE, дубликаты и stale fingerprints отклоняются, завершённый эпизод доступен только для чтения, все решения аудируются. `clinical_safety.view` отделён от права решения; owner/manager имеют оба permission, doctor — оба, assistant — только просмотр, роли без permission не получают safety DTO.

  UX-коррекция 2026-08-11: врачебный интерфейс больше не показывает UUID эпизода, внутренние rule/object/record/field identifiers и англоязычный `Override`. Объяснение риска сохраняет клинически понятный provenance без технических деталей, а общий безопасный label helper не позволяет неизвестным статусам появляться как API enum в рабочем дне врача, коммуникациях, телефонии и глобальном поиске; регистратура аналогично скрывает неизвестные source/outcome codes. Browser QA подтвердил предметные источники предупреждений и отсутствие технических значений в видимом тексте.

  Проверено: `test:clinical-safety` — 25 проверок; auth — 17, permissions — 37, clients — 79, pets — 32, appointments — 80, clinical episodes/treatment plans — 43, diagnoses — 34, laboratory — 45, clinical protocols — 31; lint, production build и syntax checks прошли. Browser QA на изолированной копии базы подтвердил doctor provenance → override с причиной, сохранение решения для owner, forbidden state клиентской роли, постоянную шапку, desktop и 390 px без horizontal overflow и console warning/error.

### D3 — операционный контур

- [x] `D3.1` Полный склад: номенклатура, поставщики, партии, сроки и движения.
  - **ADR D3.1 (2026-07-23).** Новый складской write owner создаётся как отдельный tenant-scoped модуль и не расширяет legacy `clinic_stock_items`: номенклатура хранит immutable code, категорию, раздельные storage/sale units и коэффициент пересчёта, barcode, налоговую ставку и признаки batch/serial tracking; склады могут быть связаны только с филиалом той же клиники и имеют явных materially responsible memberships; поставка проходит draft → posted либо cancelled, а проведение одной транзакцией создаёт/находит партии и добавляет receipt entries в append-only stock ledger. Фактический остаток всегда вычисляется как сумма ledger delta по item/warehouse/batch; API не предоставляет UPDATE/DELETE движений и проведённых строк. Исправление выполняется компенсирующим reversal movement, а не переписыванием истории. Серия уникальна для serial-tracked позиции в tenant, партия различается по item/warehouse/batch/expiry/purchase price. Legacy dashboard-остатки остаются read-only compatibility fallback до подтверждённого backfill и переключения dashboard; rollback отключает новые routes/UI без удаления новых таблиц и движений.
  - [x] `D3.1.1` Categories, units, barcodes, tax и sale/storage units.
  - [x] `D3.1.2` Warehouses и materially responsible memberships.
  - [x] `D3.1.3` Suppliers, purchase documents и purchase price.
  - [x] `D3.1.4` Batch, serial, expiry и traceability.
  - [x] `D3.1.5` Immutable stock ledger вместо прямого редактирования quantity.

  Фактический результат 2026-07-23: добавлен отдельный `/inventory` для `inventory.view` с номенклатурой, активным/деактивированным состоянием, поиском, минимальным и вычисляемым остатком, ближайшим сроком, справочниками категорий и единиц, складами/филиалами/материально ответственными, поставщиками, приходными документами и журналом движений. `inventory.manage` открывает создание справочников и позиций, начальные остатки, draft поставки, отдельное проведение/отмену и обязательное сторно с причиной; viewer получает только чтение. Позиция хранит immutable code, barcode, налог, storage/sale units и коэффициент, batch/serial flags; serial уникален в tenant. Проведение поставки атомарно создаёт партии и receipt movements, черновик остаток не меняет, повторное проведение запрещено. Остаток является суммой append-only ledger; `UPDATE`/`DELETE` запрещены и API, и SQLite triggers. Audit фиксирует codes/IDs, количество, стоимость и причины без секретов. Legacy `clinic_stock_items` не получает новый write path и остаётся fallback старого dashboard до отдельного backfill/switch.

  Проверено: inventory smoke — 31 проверка, auth — 17, permissions — 37, clients — 79, appointments — 80; lint, production build, syntax и `git diff --check`. Browser QA на изолированной базе подтвердил owner create category/item/opening flow, обязательные доступные labels, empty и populated states, doctor read-only без управляющих действий, 390 px без page overflow и отсутствие console warning/error. Production database, deploy и legacy stock data не изменялись.
- [x] `D3.2` FEFO/FIFO, резервы, перемещения и инвентаризации.
  - **ADR D3.2 (2026-07-23).** Стратегия списания задаётся на tenant-scoped категории и применяется ко всем её позициям: FEFO сначала выбирает пригодные партии с ближайшим сроком, затем партии без срока; FIFO выбирает по времени создания партии. В обоих случаях равенство разрешается immutable batch ID, нулевые остатки и истёкшие партии исключаются, а доступность вычисляется только из суммы append-only ledger. Первый срез предоставляет permission-aware read-only preview по позиции, складу и количеству с явным дефицитом; он не создаёт резерв или движение и поэтому не обещает блокировку остатка до D3.2.2. Изменение стратегии требует `inventory.manage`, аудируется и не меняет уже проведённые движения. Rollback отключает route/UI и возвращает прежнее значение стратегии, не изменяя ledger и партии.
  - [x] `D3.2.1` Настраиваемая стратегия списания по категории.
  - **ADR D3.2.2 (2026-07-23).** Резерв является отдельным tenant-scoped lifecycle-документом `active → released`, привязанным к одному складу и server-validated источнику `appointment` либо `order` (`clinic_invoices` как действующий order/billing adapter). Создание в `BEGIN IMMEDIATE` фиксирует requested quantity по позициям и immutable allocations по конкретным партиям в текущем FEFO/FIFO порядке; доступность партии равна append-only ledger balance минус allocations всех активных резервов. Нехватка любой строки отклоняет весь документ без частичного резерва. Один источник может иметь не более одного активного резерва на склад; после release разрешён новый документ. Источник проверяется в tenant session и требует соответствующего `appointments.view` либо `billing.invoices.view` вдобавок к `inventory.manage`; list DTO не раскрывает клиентские или медицинские поля. Release требует причины, аудируется, не удаляет строки/allocations и не создаёт движения. Rollback отключает routes/UI и вычитание резервов из preview, сохраняя документы для повторного включения; ledger остаётся write owner фактического остатка.
  - [x] `D3.2.2` Резерв под appointment/order и освобождение резерва.
  - **ADR D3.2.3 (2026-07-24).** Перемещение является tenant-scoped lifecycle-документом `draft → shipped → received` либо `draft → cancelled` между двумя разными активными складами одной клиники. Draft хранит requested quantities и не влияет на остаток; shipment в `BEGIN IMMEDIATE` повторно проверяет доступность с учётом активных резервов, фиксирует immutable FEFO/FIFO allocations по партиям и добавляет отрицательные transfer shipment entries в общий append-only ledger. Receipt выполняется один раз по тем же allocations и batch IDs, добавляет положительные entries целевого склада и immutable expected/received/variance rows; фактическое количество может быть от нуля до отправленного, а любое расхождение требует причины. Излишек сверх отправленного запрещён, потому что он не должен создавать запас без отдельной инвентаризационной корректировки. Batch ID является tenant-unique traceability identity и может иметь ledger balance в разных складах после перемещения; фактическое местоположение определяется warehouse ledger, а не origin `inventory_batches.warehouse_id`, поэтому резерв учитывается по паре warehouse/batch. Отправленное количество покидает доступный остаток сразу и до приёмки считается товаром в пути; отменять можно только draft, generic reversal transfer-движений запрещён, исправление закрытого transfer требует отдельного компенсирующего процесса. Все переходы и расхождения аудируются. Rollback отключает routes/UI, сохраняя expand-only документы и ledger entries; уже отправленные перемещения нельзя откатывать удалением или переписыванием движений.
  - [x] `D3.2.3` Transfer с отправкой, приемкой и расхождениями.
  - **ADR D3.2.4 (2026-07-24).** Инвентаризация является tenant-scoped документом одного активного склада с lifecycle `draft → counted → approved` либо `draft → cancelled`; из `counted` уполномоченный approver может запросить `recount_requested → counted`, не изменяя предыдущий результат. Создание фиксирует immutable набор item/batch lines из фактического складского ledger, каждый первичный или повторный подсчёт добавляет отдельный immutable round и значения counted/expected/variance. Expected snapshot снимается атомарно при отправке раунда, поэтому approval повторно сравнивает текущий batch balance с latest expected и при любом intervening movement отклоняется как stale до повторного пересчёта. Approval имеет отдельное `inventory.approve`, требует причины для ненулевой variance, запрещает подтверждать counted quantity ниже активных резервов и одной транзакцией добавляет компенсирующие inventory-count entries в общий append-only ledger; нулевая variance движения не создаёт. Серийная партия допускает только 0 или 1. Документ, раунды, строки и approval immutable, все переходы и причины аудируются; viewer получает read-only историю без управляющих controls. Rollback отключает routes/UI и новые approvals, сохраняя документы, rounds и уже добавленные ledger entries; проведённая variance не удаляется и исправляется новым документом инвентаризации.
  - [x] `D3.2.4` Inventory count, recount, variance и approval.
  - [x] `D3.2.5` Минимальные остатки, ожидаемые приходы и expiry alerts.
  - **ADR D3.2.5 (2026-07-24).** Минимальный остаток остаётся tenant-scoped атрибутом номенклатуры в storage units и сравнивается с фактическим clinic-wide балансом append-only ledger; его изменение требует `inventory.manage` и аудируется. Ожидаемый приход не прибавляется к фактическому или доступному остатку: draft purchase хранит отдельную optional плановую дату и количество строк, а отправленный, но не принятый transfer показывается отдельным in-transit источником. Alert read model доступен по `inventory.view`, рассчитывается при запросе только в tenant session и объединяет low-stock позиции, ожидаемые draft purchase lines, in-transit transfer allocations и партии с положительным warehouse balance, уже истёкшие либо истекающие в заданном ограниченном окне. Expiry alert сохраняет batch/serial traceability и warehouse, но не создаёт фоновое медицинское или внешнее уведомление. Rollback отключает route/UI и запись новых плановых дат; expand-only колонка и существующие draft документы сохраняются, ledger не изменяется.

  Фактический результат D3.2.1 2026-07-23: в справочнике категорий владелец склада переключает FEFO/FIFO с аудитом предыдущего и нового значения; пользователь с `inventory.view` видит стратегию, но не получает управляющий control. Новый tenant-scoped preview принимает позицию, склад и количество, рассчитывает доступность только по append-only ledger и возвращает детерминированный порядок партий, подобранное количество и явный дефицит. FEFO сначала расходует пригодные партии с ближайшим сроком, затем партии без срока; FIFO — партии по времени создания. Истёкшие и пустые партии исключаются. Preview доступен из строки остатка owner и viewer, не создаёт резервов или движений и явно сообщает об этом до D3.2.2.

  Проверено: inventory smoke — 44 проверки, включая FEFO/FIFO, истёкшую партию, дефицит, invalid strategy, viewer write denial, tenant-safe missing reference и audit; auth — 17, permissions — 37, clients — 79, appointments — 80; lint, production build и syntax. Browser QA на изолированной базе подтвердил owner strategy switch, owner/viewer preview, отсутствие управляющих действий у врача, явный дефицит, 390 px без page/dialog overflow и отсутствие console warning/error. Миграция с новыми таблицами не потребовалась; rollback отключает route/UI и возвращает значение категории, ledger не изменяется.

  Фактический результат D3.2.2 2026-07-23: добавлены tenant-scoped документы резерва, immutable строки и allocations по конкретным партиям. Owner/складской менеджер создаёт атомарный резерв для приёма или заказа, а также напрямую из открытого приёма с уже зафиксированным источником; активный резерв вычитается из доступности FEFO/FIFO preview, но не меняет фактический ledger. Нехватка отклоняет документ целиком, повторный активный резерв для того же source/warehouse запрещён. Освобождение требует причину, сохраняет allocations и audit history, повторный запрос идемпотентен. Viewer видит безопасный список без клиентских и медицинских полей, но не получает create/release actions. Форма начального остатка переведена в устойчивую одноколоночную компоновку для узких диалогов.

  Проверено: inventory smoke — 61 проверка, включая appointment/order sources, permission denial, overbooking, влияние active/released резерва на preview, неизменность ledger, tenant isolation, audit и SQLite immutability triggers; appointments — 80, auth — 17, permissions — 37, clients — 79, billing — 15; lint, production build и syntax. Browser QA на изолированной базе подтвердил owner create/release flow, immutable batch allocation, дефицит с учётом резерва, read-only режим врача, прямой вход в резерв из приёма, 390 px без overflow и отсутствие console warning/error. Rollback отключает routes/UI и вычитание резервов из preview; expand-only таблицы сохраняются, ledger не изменяется.

  Фактический результат D3.2.3 2026-07-24: добавлены tenant-scoped transfer documents, immutable requested lines, shipment allocations и receipt/variance rows. Черновик между разными складами остаток не меняет; отправка атомарно повторно проверяет FEFO/FIFO availability с учётом активных резервов, фиксирует партии и создаёт отрицательные ledger entries исходного склада. Приёмка один раз создаёт положительные entries целевого склада по тем же batch/serial identities; недостача от нуля до отправленного требует причины и сохраняется как variance, излишек запрещён. Товар между shipment и receipt виден как находящийся в пути. Generic reversal transfer-движений запрещён, draft cancellation требует причины, viewer получает read-only историю без управляющих controls. Резервы перенесённых batch identities изолированы по warehouse/batch и не уменьшают доступность другого склада.

  Проверено: inventory smoke — 89 проверок, включая viewer denial, одинаковые склады, draft/no-ledger, shipment/receipt single execution, товар в пути, обязательную причину расхождения, запрет излишка, warehouse-scoped reservations, serial traceability, tenant-safe DTO, audit и SQLite immutability triggers; auth — 17, permissions — 37, clients — 79, appointments — 80, billing — 15; lint, production build, syntax и `git diff --check`. Browser QA на изолированной базе подтвердил owner create item/opening → draft → ship → receive with discrepancy, read-only историю врача, обязательную причину, 390 px без page overflow и отсутствие console warning/error. Rollback отключает routes/UI; expand-only документы и append-only ledger сохраняются, отправленные движения не удаляются.

  Фактический результат D3.2.4 2026-07-24: добавлены tenant-scoped документы инвентаризации одного склада, immutable item/batch lines и append-only раунды первичного и повторного подсчёта. Черновик фиксирует набор партий без изменения ledger; каждый submit атомарно сохраняет expected, counted, reserved и variance snapshot. Отдельное `inventory.approve` позволяет подтвердить latest round либо запросить повторный пересчёт с причиной. Approval отклоняет stale snapshot после любого intervening movement и counted quantity ниже активного резерва, требует основание для ненулевой variance и одной транзакцией создаёт компенсирующие ledger entries; нулевое расхождение движений не создаёт. Серийная партия ограничена значением 0/1, generic reversal approval-движения запрещён, cancelled draft и все раунды остаются в read-only истории. Viewer видит безопасный DTO и результаты без create/count/approve controls.

  Проверено: inventory smoke — 119 проверок, включая три immutable раунда, stale-ledger denial, обязательную причину variance, reserved-floor denial/release, viewer create/approve denial, tenant-safe DTO, ledger result, audit и SQLite triggers; auth — 17, permissions — 37, clients — 79, appointments — 80, billing — 15; lint, production build, syntax и `git diff --check`. Browser QA на изолированной базе подтвердил owner item/opening → count → variance → approval flow и ledger movement, read-only историю врача без управляющих действий, empty inventory state, 390 px без page/dialog overflow и отсутствие console warning/error. Rollback отключает routes/UI и новые approvals; expand-only документы и проведённые ledger entries сохраняются, исправление выполняется новым документом инвентаризации.

  Фактический результат D3.2.5 2026-07-24: добавлен tenant-safe alert read model с тремя независимыми секциями: позиции с clinic-wide ledger balance не выше `min_stock`, ожидаемые строки draft-поставок и отправленных transfer, а также партии с положительным warehouse balance, уже истёкшие либо истекающие в ограниченном окне. Минимальный остаток теперь можно изменять из номенклатуры с `inventory.manage` и аудитом previous/new value. Draft purchase хранит отдельную optional плановую дату, отображает её в документах и alert center, но не прибавляет количество к фактическому либо доступному остатку. In-transit transfer показан отдельно до приёмки. Viewer с `inventory.view` видит безопасный контрольный экран без create/update controls; empty, low-stock, expected и expiry состояния имеют явные сообщения.

  Проверено: inventory smoke — 131 проверка, включая min-stock viewer denial, tenant-safe missing reference, audit, сохранение expected date, отсутствие влияния draft на ledger, expected purchase, shipped transfer и expiry только при положительном balance; auth — 17, permissions — 37, clients — 79, appointments — 80, billing — 15; lint, production build и syntax. Browser QA на изолированной базе подтвердил owner создание позиции, начальный ledger balance, изменение порога и draft expected receipt, read-only контроль врача без управляющих кнопок, empty и populated alert states, expiry batch, 390 px без page overflow и отсутствие console warning/error. Rollback отключает alert route/UI и запись новых плановых дат; expand-only колонка сохраняется, ledger не изменяется.
- [x] `D3.3` Автосписание из счета, вакцинации, медкарты и стационара.
  - **ADR D3.3.1 (2026-07-24).** Норма расхода услуги хранится отдельными tenant-scoped versioned definitions и не добавляется в mutable `clinic_services`: у услуги может быть не более одного draft и одной published-версии, новая версия получает последовательный номер, а публикация атомарно деактивирует предыдущую published-версию. Draft можно заменить целиком до публикации; published/deactivated header и строки immutable на уровне API и SQLite triggers. Строка ссылается на активную складскую позицию того же tenant, задаёт положительное количество строго в storage units, обязательность и допустимость замены; один item встречается в версии один раз. Read требует одновременно `billing.services.view` и `inventory.view`, write/publish/deactivate — `billing.services.manage` и `inventory.manage`; viewer видит только published/deactivated history, manager также draft. D3.3.1 не выбирает партии, не проверяет доступность, не резервирует и не создаёт ledger movements: эти side effects остаются за D3.3.2–D3.3.3. Rollback отключает routes/UI и сохраняет expand-only definitions; опубликованные нормы не удаляются, ledger не изменяется.
  - **ADR D3.3.2–D3.3.4 (2026-07-24).** Проведение нормы создаёт отдельный tenant-scoped immutable consumption document, service occurrence snapshots и allocations по фактическим партиям; прямое изменение остатка и пересчёт старого документа по новой версии нормы запрещены. Канонический service occurrence определяется источником (`invoice_item`, `clinical_episode_service`, `vaccination`, позднее `inpatient_execution`) и может быть проведён только один раз независимо от того, через какой adapter — счёт, медкарта, вакцинация или стационар — он был найден. Preview и post принимают склад текущей клиники, повторно разрешают опубликованную recipe version, умножают норму на фактическое количество услуги, агрегируют одинаковые материалы и используют текущий FEFO/FIFO с учётом активных резервов; собственный резерв источника доступен этому проведению и атомарно освобождается после успешного списания. Обязательная строка с дефицитом блокирует весь документ, необязательная списывается только в доступном объёме и явно остаётся warning; замена разрешена только для помеченной строки, выбирается пользователем явно и требует той же storage unit. Post всегда повторяет расчёт внутри `BEGIN IMMEDIATE`, поэтому preview не является блокировкой остатка. Каждая allocation создаёт отрицательное append-only ledger movement с unit cost фактической партии; себестоимость документа равна сумме `quantity × unit_cost`, revenue берётся snapshot из источника, margin вычисляется как revenue минус cost и не переписывается при будущих изменениях цены или нормы. Отмена/возврат создаёт ровно одно положительное compensating movement на каждое исходное движение через `reverses_movement_id`; DELETE, повторное сторно и сторно сторно запрещены. Выставление счёта и фиксация вакцинации автоматически проводят доступные опубликованные нормы при переданном складе, а отмена счёта автоматически сторнирует связанные списания; ручной preview/post/reversal остаётся permission-aware fallback для медкарты и будущего стационара. Read требует `inventory.view` плюс право просмотра источника, post/reversal — `inventory.manage` плюс право его изменения; audit хранит source IDs, recipe versions, allocations, cost/revenue/margin и причины без клинического текста. Rollback отключает adapters/routes/UI, сохраняя expand-only документы и ledger; уже проведённые движения не удаляются и при необходимости компенсируются штатным reversal.
  - [x] `D3.3.1` Service recipe/consumption norm.
  - [x] `D3.3.2` Preview партии и доступности до проведения.
  - [x] `D3.3.3` Reversal движений при отмене/возврате, не DELETE.
  - [x] `D3.3.4` Себестоимость и маржа из фактической партии.

  Фактический результат D3.3.1 2026-07-24: добавлены tenant-scoped versioned нормы расхода для активных услуг с отдельными immutable строками складских позиций. Менеджер создаёт и редактирует единственный draft, публикует его отдельным подтверждаемым действием, выпускает следующую версию из опубликованной и деактивирует норму с обязательной причиной; публикация новой версии атомарно сохраняет прежнюю в истории. Количество хранится строго в storage units, дубли позиции и cross-tenant/inactive references отклоняются, published/deactivated definitions защищены API и SQLite triggers. Чтение требует одновременно service и inventory permissions, управление — обе manage-permissions; viewer получает только опубликованную норму без draft и управляющих действий. Норма не выбирает партии, не проверяет доступность, не резервирует и не создаёт движений до D3.3.2–D3.3.3.

  Проверено: service recipes smoke — 25 проверок, включая permission intersection, draft/version uniqueness, публикацию и замену версии, tenant isolation, duplicate lines, immutable published definitions, deactivation reason и audit; inventory smoke — 131, auth — 17, permissions — 37, clients — 79, appointments — 80, billing — 15; lint, production build и syntax. Browser QA на изолированной базе подтвердил empty state, owner create draft → publish flow, read-only опубликованную норму врача без управляющих действий, 390 px без page overflow и отсутствие console warning/error. Rollback отключает routes/UI; expand-only definitions и история версий сохраняются, ledger не изменяется.

  Фактический результат D3.3.2–D3.3.4 2026-07-24: добавлен единый tenant-scoped контур фактического расхода с immutable документом, snapshot услуги и опубликованной версии нормы, material lines и allocations по партиям. Preview и атомарное проведение повторно считают FEFO/FIFO-доступность с учётом резервов и уже запланированных allocations одного документа, блокируют обязательный дефицит, сохраняют warning по необязательному расходу и разрешают только явную замену совместимой storage unit. Проведение создаёт append-only отрицательные ledger movements и фиксирует фактические unit cost, revenue с учётом invoice discount allocation и margin; повторный source occurrence не списывается через другой adapter. Сторно сохраняет исходный документ и создаёт единственные положительные compensating movements, generic partial reversal для таких движений запрещён. Выставление и отмена счёта, фиксация и отмена вакцинации подключены транзакционно; завершённая медкарта доступна через ручной permission-aware fallback. Контракт `inpatient_execution` подготовлен без фиктивного UI и будет подключён к факту выполнения назначения в D3.4.3.

  Проверено: service consumptions smoke — 44 проверки, включая FEFO/FIFO, optional shortage, required shortage atomicity, явную замену, конкурирующие occurrence без overbooking, собственный резерв, idempotency, canonical dedup между счётом и медкартой, автоматическое проведение/сторно счёта и вакцинации, cost/revenue/margin snapshots, immutable SQLite triggers, tenant/permission denial и audit; service recipes — 25, inventory — 131, auth — 17, permissions — 37, clients — 79, pets — 32, appointments — 80, billing — 15, vaccinations — 4; lint, production build, syntax и `git diff --check`. Browser QA на изолированной базе подтвердил empty state, owner preview фактической партии и экономики → post → compensating reversal, read-only/filtered журнал врача без управляющих действий и отсутствие console warning/error. Rollback отключает adapters/routes/UI; expand-only документы, snapshots и ledger history сохраняются, ошибочное проведение исправляется только штатным сторно.
- [x] `D3.4` Стационар: места, назначения, наблюдения, выполнение и выписка.
  - **ADR D3.4 (2026-08-11).** Стационар является самостоятельным tenant-scoped защищённым клиническим контуром, который может ссылаться на исходные appointment, clinical episode и медкарту, но не наследует их lifecycle: завершение амбулаторного приёма не завершает госпитализацию. Палата содержит отдельные физические места с immutable codes; capacity вычисляется из активных мест, а резервирование и фактическая занятость хранятся раздельными интервалами. Поступление, перевод, смена ответственного врача и передача смены добавляют события и не переписывают историю. Versioned назначение формирует структурированные occurrences в timezone клиники; completed/skipped/correction фиксируют actor и server time, а выполненная услуга подключается к подготовленному `inpatient_execution` общего складского ledger и к draft-счёту идемпотентно. Vitals, питание, intake/output и сестринские заметки типизированы и исправляются только новой записью. Размещение тарифицируется snapshot-сегментами по часу либо rolling 24h; текущая оценка не меняет счёт, синхронизация создаёт immutable charge periods. Выписка закрывает placement и будущие occurrences, фиксирует итоговый snapshot, рекомендации и follow-up; после завершения исправление возможно только новой версией. Клинический, census и финансовый DTO разделены permissions; все relation IDs повторно проверяются в tenant session. Миграция additive/idempotent; rollback отключает routes/UI и новые записи, сохраняя госпитализации, клинические факты, начисления, складские движения, выписки и аудит.
  - **Corrective ADR D3.4/филиалы (2026-08-12).** Immutable codes, enum values, UUID и hashes остаются внутренним контрактом и не выводятся как основной пользовательский текст: стационар отображает централизованные русские labels и безопасное нейтральное значение для неизвестного legacy code. Технический код палаты/места генерируется backend-ом из названия с tenant-scoped suffix при конфликте и не требуется от пользователя; hash подписанного snapshot доступен только как вторичная диагностическая деталь. Филиал остаётся существующей системной `clinic_branches`-сущностью в tenant текущей session. Создание и изменение выполняются только через `clinic_settings.manage`, валидируют название/контакты, аудитируются и не принимают tenant/subdomain из body. Используемый филиал не удаляется: lifecycle ограничен `active ↔ deactivated`; деактивированный филиал сохраняется в истории и исключается из новых operational selections. Rollback отключает write routes и UI управления, сохраняя созданные филиалы и ссылки существующих записей.
  - [x] `D3.4.1` Wards/cages, capacity, reservation и occupancy timeline.
  - [x] `D3.4.2` Admission, transfer, responsible doctor и shift handover.
  - [x] `D3.4.3` Medication/procedure schedule и факт выполнения с actor/time.
  - [x] `D3.4.4` Vitals, nutrition, diuresis и nursing notes.
  - [x] `D3.4.5` Почасовая/посуточная тарификация и текущая оценка стоимости.
  - [x] `D3.4.6` Discharge summary, recommendations и follow-up.

  Фактический результат 2026-08-11: реализован самостоятельный tenant-scoped стационар с палатами и физическими местами, вычисляемой capacity, конфликт-безопасными резервами и append-only occupancy timeline. Госпитализация сохраняет пациента, филиал, исходный клинический контекст, уровень ухода, ответственного врача и tariff snapshot; перевод атомарно закрывает прежнее место, смена ответственного и передача смены сохраняют историю. Versioned назначения поддерживают однократное, интервальное, суточное и PRN-расписание, материализуют отдельные выполнения и фиксируют completed/skipped с actor/time; выполненная услуга идемпотентно добавляется в draft-счёт и через `inpatient_execution` проводит опубликованную норму по фактическим партиям общего складского ledger. Типизированные vitals, питание, intake/output и nursing notes неизменяемы и поддерживают correction-ссылку. Почасовой и rolling-24h тарифы считают текущую оценку без записи, а явная синхронизация создаёт immutable charge periods. Выписка требует readiness, закрывает placement и будущие назначения, сохраняет SHA-256 snapshot, рекомендации и автоматически создаёт follow-up. UI `/hospital` содержит occupancy board, реестр, настройки, рабочую карточку пациента, лист выполнения, наблюдения, handover, экономику, выписку и role-aware loading/empty/error/read-only состояния.

  Проверено: inpatient smoke — 53 проверки, включая permission defaults, client denial, capacity, reservation conflict, двойное поступление, перевод и timeline, immutable observations/discharge, schedule occurrence, отказ врачу без `inventory.manage`, фактическое `inpatient_execution` списание, tariff estimate/charge sync, discharge hash и follow-up; auth — 17, permissions — 37, clients — 79, appointments — 80, billing — 15, pets — 32, inventory — 131, service recipes — 25, service consumptions — 44, clinical episodes/treatment plans — 43; lint, production build, syntax и `git diff --check`. Browser QA на изолированной копии базы подтвердил owner empty → ward/place → admission → observation, populated board/detail, permission-aware врача без настроек и финансов, 390 px без горизонтального overflow и чистую console. Rollback отключает inpatient routes/UI и новые записи, сохраняя expand-only clinical facts, charges, discharge snapshots, follow-up и складские ledger movements; ошибочные складские движения исправляются только штатным reversal.

  Корректирующий результат 2026-08-12: стационар больше не показывает внутренние enum values как пользовательский текст — общий `Pick` явно отображает русские labels, неизвестный legacy code получает нейтральную подпись, типы палат/мест и клинические статусы читаемы, а hash выписки перенесён в сворачиваемую проверку целостности. Поля ручного ввода codes удалены: backend генерирует tenant-unique immutable code из названия и случайного suffix. В `/settings/general` добавлен полный lifecycle филиалов: список с контактами и понятным статусом, создание, редактирование, деактивация с причиной и восстановление. Write routes используют только tenant текущей session, требуют `clinic_settings.manage`, нормализуют имя, блокируют case-insensitive дубли, cross-tenant доступ, деактивацию последнего филиала и филиала с активными записями/госпитализациями; деактивированные филиалы сохраняются в истории, но скрываются из operational selections. Expand-миграция добавляет контакты, normalized name и lifecycle timestamps с совместимым SQLite backfill.

  Проверено: clinic settings smoke — 22 проверки, inpatient — 54, auth — 17, permissions — 37, clients — 79, appointments — 80, billing — 15, pets — 32, inventory — 131; lint, production build, syntax и `git diff --check`. Browser QA на изолированной копии базы подтвердил owner create branch → create ward без code, русские labels вместо `general`/`cage`, запрет `/settings/general` и вкладки настроек врачу, 390 px без overflow и чистую console. Rollback отключает branch write routes/UI и возвращает прежнее отображение, сохраняя созданные филиалы, audit, связи и additive schema columns.
- [ ] `D3.5` Зарплата и мотивация с фиксацией периода и аудитом корректировок.
  - [ ] `D3.5.1` Ставки смены/часа, ночные и праздничные коэффициенты.
  - [ ] `D3.5.2` Проценты по услугам, товарам, категориям и прибыли.
  - [ ] `D3.5.3` Несколько исполнителей в одном счете.
  - [ ] `D3.5.4` Учет скидок, возвратов и отмен.
  - [ ] `D3.5.5` Draft calculation, approval, lock и employee self-view.
- [ ] `D3.6` Фискализация, возвраты, авансы и сверка кассы.
  - [ ] `D3.6.1` Fiscal provider adapter и статусы чека.
  - [ ] `D3.6.2` Full/partial refund со ссылкой на исходную оплату.
  - [ ] `D3.6.3` Cash shift open/close, внесение, изъятие и reconciliation.
  - [ ] `D3.6.4` Налоги, способы оплаты и расхождения.
  - [ ] `D3.6.5` Идемпотентность provider requests.

**ADR D3-PROFILE (2026-07-20).** Личный профиль является self-service представлением текущего `account` и его активного `membership` в выбранной клинике, а не новой сущностью сотрудника и не административным редактором роли. Имя, контакты и растровый аватар принадлежат account; клиника, роль, permissions и дата присоединения принадлежат membership; смена, ближайшие приемы и назначенные задачи вычисляются из существующих tenant-scoped контуров в timezone клиники. Любой профильный API определяет account, membership и clinic только из server session и не принимает их IDs из body/query. Пользователь самостоятельно меняет имя и аватар; роль, permissions и клинику изменяет только существующий административный контур. Email и телефон в первом срезе read-only: их изменение откладывается до подтверждаемого identity/recovery lifecycle и не имитируется непроверенной формой. Пароль меняется только после проверки текущего пароля; после успешной смены и по отдельному действию отзываются все остальные session текущего account. Profile DTO удаляет рабочие блоки без соответствующих permissions, а audit хранит только codes измененных полей, факт смены пароля и число отозванных сессий без персональных значений, паролей, hashes и tokens. Аватар принимает только декодируемые PNG/JPEG/WebP до 1 МБ, SVG запрещен. Миграция хранения не нужна: используются существующие `accounts.avatar_data_url`, memberships, roles, schedules, appointments, tasks и sessions. Rollback отключает `/profile` и self-service routes, сохраняя обновленное имя, аватар, пароль, аудит и уже отозванные сессии.

**UX/contract-дополнение D3-PROFILE (2026-07-20).** Профиль оформляется как плотный служебный раздел управления собственной учетной записью, а не как социальная карточка или операционный дашборд. Обложка, крупный аватар, декоративные permission badges и блок «Мой день» из `/profile` удаляются; расписание, приемы и задачи остаются в существующем permission-aware рабочем дне/дашборде. `GET /api/profile` больше не выполняет запросы рабочих контуров и возвращает только account/membership identity, читаемые области доступа и данные безопасности первого среза. В правом меню пользователя всегда доступны профиль и выход, а permission-aware «Настройки» ведут в первый разрешенный административный раздел; в левом сайдбаре отдельная карточка профиля не дублируется. Rollback может вернуть прежнюю композицию UI и вычисляемый `workday` DTO без изменения schema или сохраненных данных.

- [x] `D3.7` Личный профиль и безопасность сотрудника. По явному пользовательскому приоритету этот ограниченный срез выполнен до остального D3 и не разблокирует склад, зарплату или фискальный контур.
  - [x] `D3.7.1` Permission-aware шапка account/membership с именем, аватаром, клиникой, ролью и статусом доступа.
  - [x] `D3.7.2` Рабочий день не смешан с account profile: смена, приемы и задачи остаются в отдельном permission-aware рабочем экране/дашборде.
  - [x] `D3.7.3` Self-service изменение имени и безопасного аватара с аудитом без персональных значений.
  - [x] `D3.7.4` Смена пароля с текущим паролем и отзыв остальных сессий без раскрытия hashes/tokens.
  - [x] `D3.7.5` `/profile`, правое меню пользователя с permission-aware настройками, loading/error states, owner/ограниченная роль, desktop/mobile и negative API tests без дублирующей карточки в сайдбаре.

  Фактический результат 2026-07-20: `/profile` переделан в плотный служебный раздел «Профиль и безопасность» без социальной обложки, крупного круглого аватара, операционного дашборда и декоративных permission badges. Основные данные, membership/роль/статус, читаемые области доступа и безопасность представлены строками параметров с контекстными действиями; подробные области доступа открываются отдельным диалогом. Пользователь меняет только имя и валидированный PNG/JPEG/WebP-аватар до 1 МБ, видит read-only контакты, меняет пароль после проверки текущего и отзывает остальные account sessions. `GET /api/profile` больше не читает schedules, appointments и tasks; отдельный «Мой день» врача продолжает использовать свой permission-aware контракт. Все IDs выводятся из server session; role/clinic/body injection, клиентский membership, SVG и поддельный MIME отклоняются. Audit сохраняет только codes полей и счетчик отозванных сессий. Дублирующая карточка профиля удалена из левого сайдбара; правое меню содержит идентификацию, «Мой профиль», permission-aware «Настройки» с переходом в первый разрешенный раздел и выход.

  Проверено после UX-переработки: profile smoke — 25 проверок, auth — 17, permissions — 37, clients — 79, appointments — 80, tasks — 13, dashboard и dashboard layouts; lint, production build, syntax и `git diff --check`. Browser QA на изолированной копии базы подтвердил owner и doctor, плотную композицию профиля без обложки/«Моего дня», отсутствие карточки профиля слева, диалог областей доступа, корректные инициалы и permission-aware переход из правого меню: owner — в общие настройки, doctor — только в доступный Heew AI. Миграция schema не потребовалась; rollback затрагивает только код и DTO.

### D4 — аналитика и клиентский контур

- [ ] `D4.1` Конструктор отчетов из metadata fields и relations.
  - **ADR D4.1 (2026-07-23).** Конструктор принимает только версионируемый типизированный JSON DSL, собранный из опубликованных immutable object/field/relation codes; пользовательский SQL, имена таблиц и произвольные выражения в контракт не входят. Запрос имеет один явный root object, dimensions, несколько measures, рекурсивные allowlisted filters, group/sort и period comparison; relation traversal строится только по опубликованным definitions с проверкой cardinality и защитой от fan-out/double counting. Для каждого выбранного, фильтруемого, группируемого и сортируемого поля до планирования применяются object/field permissions текущего actor: поле с `no access` отклоняется и не попадает ни в result DTO, ни в job payload, cache, audit или export; маскирование не заменяет suppression. Значения всегда parameterized, SQL identifiers получаются только из server-owned storage adapters, агрегаты и операторы разрешаются матрицей по data type. Cost planner ограничивает число полей, filter nodes, relation hops, предполагаемые строки, время и размер результата: дешёвый preview выполняется синхронно, тяжёлый запрос становится tenant-scoped background job с owner membership, lease/idempotency, status lifecycle, cancellation без DELETE и ограниченным retention. Saved report хранит DSL и presentation settings отдельно от результата, имеет personal/shared ownership и не расширяет права читателя. Реализация остаётся модулем монолита с идемпотентным `initialize…()` и встроенным worker lifecycle; email, schedule и export относятся к D4.4. Rollback отключает routes/UI/worker, сохраняя definitions и завершённые job metadata до согласованного retention.
  - [ ] `D4.1.1` Dimensions, measures, filters, group и period comparison.
  - [ ] `D4.1.2` Только allowlisted aggregates, без SQL.
  - [ ] `D4.1.3` Permission-aware results и suppression скрытых полей.
  - [ ] `D4.1.4` Query cost limits и background execution.
- [ ] `D4.2` Dashboard → tabs → widgets, drag/resize и role-aware visibility.
  - ADR (управленческий pilot v3): до общего metadata-конструктора `/api/owner/dashboard` остаётся защищённым system-read API для `dashboard.manage`. Он принимает только allowlisted period (`today`, `week`, `month`), рассчитывает границы в timezone клиники, возвращает текущий и предыдущий сопоставимый период, tenant-scoped KPI, очереди и drill-down IDs. Конфигурация вкладок хранится в tenant-scoped `dashboard_tabs`: shared-вкладки доступны сотрудникам с `dashboard.manage`, personal — только автору; `dashboard_tab_favorites` принадлежит отдельному membership. Старая localStorage schema v2 используется как fallback и при первом открытии переносится на сервер: первая вкладка становится общей, остальные персональными. Rollback — вернуть локальный read/write UI, сохранив серверные таблицы для повторного включения; production SQLite не заменяется.
  - Фактически: управленческий экран получил единый period selector, сопоставимые KPI с предыдущим периодом, очередь просроченных счетов/задач и неподтверждённых записей, филиалы за тот же период, динамику денег, ближайшие записи со статусом подтверждения и список критичных остатков. Метрики и очереди читаются только в tenant текущей session; timezone применяется сервером и не выводится в UI. Виджеты одной строки теперь растягиваются до одинаковой высоты; browser QA подтвердил одинаковые 446 px у всех шести системных виджетов. KPI «Итогов периода» заполняют виджет сеткой 3×2, а динамика денег использует всю доступную высоту, ось и сетку; точные значения выставленного и оплаченного доступны по hover и keyboard focus. Пункт телефонии в основном меню и входящий звонок показываются только при включённой и настроенной интеграции; настройка интеграции остаётся доступной пользователю с `telephony.manage`.
  - Фактически (UI KPI): карточки «Итоги периода» получили усиленную визуальную иерархию с крупными tabular-значениями, единым ритмом отступов, семантическими индикаторами сравнения и адаптивной сеткой; для долга и неявок снижение трактуется как положительная динамика. Browser QA подтвердил сетку 3×2 и размер значений 36 px на desktop, одну колонку и 30 px на экране 390 px без выхода секции за viewport.
  - [x] `D4.2.1` Number, table, line, bar, pie и text widgets.
    - Фактически: библиотека управленческого дашборда содержит шесть полноценных permission-safe типов на allowlisted данных текущего API: standalone number со сравнением, точную table по статусам, интерактивный keyboard-accessible line по счетам, bar по оплатам филиалов, pie/donut со структурой приёмов и автоматически сформированный text-комментарий. У каждого типа есть отдельный preview, empty state и адаптивный renderer; выбор сохраняется локально после завершения гидратации без перезаписи стартовой конфигурацией. Browser QA подтвердил добавление всех типов, корректные значения/пустые состояния, сохранение после reload и ширину секций 351 px внутри viewport 390 px.
  - [x] `D4.2.2` Grid position, size, duplicate и version.
    - Фактически: локальная конфигурация управленческого дашборда переведена на versioned envelope schema v2 и отдельные экземпляры виджетов с immutable `instanceId`, типом, шириной (`half/full`), высотой (`compact/regular/tall`) и собственной версией. Старые массивы widget IDs безопасно мигрируют при чтении. Порядок меняется drag-наведением и доступными кнопками выше/ниже; экземпляр можно растянуть, изменить по высоте, продублировать и удалить независимо от других копий. Каждое изменение увеличивает видимую версию вкладки и сохраняется после reload. Browser QA подтвердил duplicate, individual remove, порядок, размеры 977/481 px и 448/608 px, версию 1→6, миграцию сохранённой конфигурации и toolbar шириной 202 px внутри мобильного виджета 351 px.
  - [x] `D4.2.3` Shared visibility и personal favorites.
    - Фактически: вкладки управленческого дашборда перенесены в versioned server-side layout storage с tenant FK/trigger guards и аудитом create/update/delete/visibility/favorite. Общие вкладки видны всем сотрудникам клиники с `dashboard.manage`, персональные — только автору; избранное сортирует вкладки индивидуально для membership и не меняет порядок коллег. Автор может переключать видимость, а другой руководитель не может скрыть чужую общую вкладку. Локальная schema v2 безопасно мигрирует при первом открытии и остаётся offline fallback. Библиотека виджетов полностью переделана в компактный каталог с поиском, фильтрами, отдельным preview, понятным primary action, empty state и мобильным действием без высоких пересекающихся карточек. API smoke подтвердил запрет доступа без permission, отсутствие cross-tenant и personal leakage, персональность favorite и аудит; Browser QA подтвердил фильтрацию, добавление виджета и сохранение раскладки/видимости/избранного после reload.
  - [ ] `D4.2.4` Явный timezone dashboard.
- [ ] `D4.3` Drill-down и объяснение формулы каждой метрики.
  - [ ] `D4.3.1` Source objects/fields и формула рядом с widget.
  - [ ] `D4.3.2` Переход к permission-filtered исходным records.
  - [ ] `D4.3.3` Same filters/timezone в aggregate и detail.
  - [ ] `D4.3.4` Контроль пустых и неполных данных.
- [ ] `D4.4` Расписание отчетов и экспорт.
  - [ ] `D4.4.1` CSV/XLSX/PDF jobs с progress.
  - [ ] `D4.4.2` Schedule в timezone клиники.
  - [ ] `D4.4.3` Delivery recipients ограничены permissions и policy.
  - [ ] `D4.4.4` Retention и безопасные download links.
- [ ] `D4.5` Личный кабинет владельца животного.
  - [ ] `D4.5.1` Identity, family access и consent на конкретного питомца.
  - [ ] `D4.5.2` Appointments, prescriptions, vaccinations и documents.
  - [ ] `D4.5.3` Invoices, payments и receipts без внутренних заметок.
  - [ ] `D4.5.4` Запись, перенос и отмена по правилам клиники.
- [ ] `D4.6` Домашний дневник, документы, счета и безопасный чат.
  - [ ] `D4.6.1` Symptoms, medication adherence, nutrition, measurements и media.
  - [ ] `D4.6.2` Связь записи дневника с treatment plan.
  - [ ] `D4.6.3` Triage queue и SLA ответа клиники.
  - [ ] `D4.6.4` Медиа tenant-scoped, antivirus-scanned и auditable.

### Контракты действующих системных метрик

До появления конструктора следующие показатели остаются защищенными system metrics:

| Метрика | Источник | Формула |
|---|---|---|
| Выставлено | `clinic_invoices` | сумма `amount` текущей клиники |
| Оплачено | `clinic_invoices` | сумма `paid_amount` |
| Долг | `clinic_invoices` | сумма `amount - paid_amount` |
| Средний чек | `clinic_invoices` | среднее `amount`, при отсутствии счетов 0 |
| Приемов сегодня | `clinic_appointments` | записи календарной даты пользователя/клиники |
| Приемов за 7 дней | `clinic_appointments` | сегодня…сегодня+6 включительно |
| Новые клиенты 30 дней | `clients` | active, created за последние 30 дней |
| Повторные клиенты 30 дней | `clients` + appointments | клиент старше 30 дней с завершенным приемом за период |
| Неоплаченные счета | `clinic_invoices` | `amount > paid_amount` |
| Просроченные счета | `clinic_invoices` | неоплачен и `due_date` раньше текущей даты |
| Критичные остатки | `clinic_stock_items` | `quantity <= min_quantity` до перехода на ledger |
| Свободные окна сегодня | schedules + appointments | будущие slots стандартной длительности внутри графика без пересечения с приемом/недоступностью |

Новая пустая клиника получает нули и пустые списки. Изменение формулы требует обновления `npm run test:dashboard` и объяснимого migration/compatibility решения.

### D5 — надежность платформы

- [ ] `D5.1` PostgreSQL migration strategy до роста динамических данных.
  - [ ] `D5.1.1` Инвентаризация SQLite-specific SQL и locking assumptions.
  - [ ] `D5.1.2` Dual-environment integration tests.
  - [ ] `D5.1.3` Backup, transfer, verification и rollback rehearsal.
  - [ ] `D5.1.4` Не совмещать database migration с первым включением workflow/AI.
- [ ] `D5.2` Объектное файловое хранилище, antivirus и quotas.
  - [ ] `D5.2.1` Metadata отдельно от binary object.
  - [ ] `D5.2.2` Tenant paths/keys, signed URLs и encryption.
  - [ ] `D5.2.3` MIME/size validation, quarantine и scan status.
  - [ ] `D5.2.4` Retention, legal hold и orphan cleanup.
- [ ] `D5.3` Общая очередь jobs и планировщик.
  - [ ] `D5.3.1` Job status, priority, attempts, progress и cancellation.
  - [ ] `D5.3.2` Tenant fairness и concurrency limits.
  - [ ] `D5.3.3` Idempotency и dead-letter handling.
  - [ ] `D5.3.4` Schedule timezone и missed-run policy.
- [ ] `D5.4` Backup, проверяемое restore и disaster recovery drill.
  - [ ] `D5.4.1` Encrypted automated backups и retention tiers.
  - [ ] `D5.4.2` Restore в изолированную среду с integrity checks.
  - [ ] `D5.4.3` RPO/RTO и документированный drill.
  - [ ] `D5.4.4` Backup metadata, files и secrets coordination.
- [ ] `D5.5` Monitoring, tracing, security log и alerts.
  - [ ] `D5.5.1` Request/job/workflow trace correlation.
  - [ ] `D5.5.2` Error rate, latency, queue depth и resource metrics.
  - [ ] `D5.5.3` Security events: auth, permissions, exports, destroy и secret access.
  - [ ] `D5.5.4` Alert routing, deduplication и runbooks.
- [ ] `D5.6` Политика retention и экспорт данных клиники.
  - [ ] `D5.6.1` Retention classes для medical, finance, audit, files и AI logs.
  - [ ] `D5.6.2` Legal hold и запрет очистки связанных данных.
  - [ ] `D5.6.3` Полный machine-readable export records + metadata + relations.
  - [ ] `D5.6.4` Проверяемое удаление разрешенных категорий после retention.

### R1 — готовность продукта к упаковке и публичному запуску

- [ ] `R1.1` Завершить и перепроверить функциональное ядро D2–D5 без декоративных кнопок, пустых write paths и документационных заявлений без кода.
- [ ] `R1.2` Провести сквозной regression/security audit: новая пустая клиника, действующая клиника, owner и ограниченные роли, tenant isolation, negative permissions, backup/restore и ключевые clinical/finance/operations сценарии.
- [ ] `R1.3` Создать детерминированный demo seed и безопасный reset только для demo/dev: клиника, филиалы, роли, клиенты, питомцы, приемы, медкарты, счета, склад, коммуникации, dashboard и AI-сценарии без production-данных и секретов.
- [ ] `R1.4` Подготовить пользовательскую и эксплуатационную документацию по фактически работающему продукту, включая onboarding, роли, backup/restore и интеграции.
- [ ] `R1.5` До публичного запуска определить позиционирование, лендинг, тарифы, лимиты, договорные условия, биллинг и подключить проверяемую оплату с audit/refund lifecycle.
- [ ] `R1.6` Только после `R1.1`–`R1.5` утвердить первый installable extension use case и разблокировать `10.1`; manifest, marketplace и SDK не входят в текущую разработку ядра.

## Ближайшая очередь без вариантов

1. `D2.6` — электронные подписи и неизменяемые юридически значимые версии.
2. `D2.7` — исполнимые клинические протоколы после стабилизации подписываемого snapshot.
3. Затем последовательно `D2.8` → `D3.4` → `D3.5` → `D3.6` → D4 → D5 → `R1`; этап `10` заблокирован до выполнения `R1.1`–`R1.6`. P0-исправления по-прежнему могут прервать очередь.

## Общий Definition of Done

- миграция повторяемая и безопасна на существующей базе;
- сохранены tenant isolation и backend permission checks;
- опасные изменения и AI/tool calls попадают в аудит;
- системные поля и объекты невозможно разрушить через UI или API;
- UI имеет loading, empty, error, forbidden и archived states;
- пройдены lint, build, `node --check`, базовые и профильные smoke-тесты;
- проверены владелец и минимум одна ограниченная роль;
- обновлен `ROADMAP.md`, включая статус, принятое решение и следующий пункт;
- отсутствуют временные базы, процессы, архивы и секреты;
- production не обновляется без явной задачи на деплой.
