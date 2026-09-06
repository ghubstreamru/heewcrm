// Source of truth: D:\Downloads\heew_feature_comparison_buyers_style.docx
// Srez: 6 сентября 2026 года (Buyer's Guide style)

export interface ComparisonSystem {
  id: 'heew' | 'vetmanager' | 'getwell' | 'vetais';
  name: string;
  badge?: string;
  tagline: string;
  highlight?: boolean;
}

export interface ComparisonFeatureItem {
  feature: string;
  heew: string;
  vetmanager: string;
  getwell: string;
  vetais: string;
}

export interface ComparisonCategory {
  id: string;
  name: string;
  iconName: string;
  items: ComparisonFeatureItem[];
}

export const COMPARISON_SYSTEMS: ComparisonSystem[] = [
  {
    id: 'heew',
    name: 'Heew CRM',
    badge: 'Beta',
    tagline: 'Облачная платформа нового поколения',
    highlight: true,
  },
  {
    id: 'vetmanager',
    name: 'Vetmanager',
    tagline: 'Зрелый облачный продукт (SaaS)',
  },
  {
    id: 'getwell',
    name: 'GetWell',
    badge: 'Beta',
    tagline: 'Современная облачная CRM',
  },
  {
    id: 'vetais',
    name: 'VetAIS',
    tagline: 'Модульный On-Premise / Cloud',
  },
];

export const COMPARISON_CATEGORIES: ComparisonCategory[] = [
  {
    "id": "platform",
    "name": "Система и платформа",
    "iconName": "Layers",
    "items": [
      {
        "feature": "Облачная работа",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Локальная / On-Premise установка",
        "heew": "—",
        "vetmanager": "—",
        "getwell": "—",
        "vetais": "✓"
      },
      {
        "feature": "Несколько филиалов / сеть клиник",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Роли и права доступа",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "История действий / аудит",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "REST API",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Публичная OpenAPI-спецификация",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "—",
        "vetais": "—"
      },
      {
        "feature": "Webhooks",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "—",
        "vetais": "—"
      },
      {
        "feature": "Сервисные API-ключи с ограниченными правами",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "—",
        "vetais": "—"
      },
      {
        "feature": "No-code пользовательские объекты",
        "heew": "✓",
        "vetmanager": "—",
        "getwell": "—",
        "vetais": "—"
      },
      {
        "feature": "Пользовательские поля / настраиваемые формы",
        "heew": "✓",
        "vetmanager": "Частично",
        "getwell": "Частично",
        "vetais": "Частично"
      },
      {
        "feature": "Table / Kanban / Calendar представления данных",
        "heew": "✓",
        "vetmanager": "—",
        "getwell": "—",
        "vetais": "Частично"
      },
      {
        "feature": "Визуальные автоматизации / workflow",
        "heew": "✓",
        "vetmanager": "—",
        "getwell": "—",
        "vetais": "—"
      },
      {
        "feature": "AI-помощник внутри CRM",
        "heew": "✓",
        "vetmanager": "—",
        "getwell": "—",
        "vetais": "—"
      },
      {
        "feature": "AI с учётом прав доступа и подтверждением действий",
        "heew": "✓",
        "vetmanager": "—",
        "getwell": "—",
        "vetais": "—"
      }
    ]
  },
  {
    "id": "reception",
    "name": "Клиенты, питомцы и регистратура",
    "iconName": "Users",
    "items": [
      {
        "feature": "Карточка владельца",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Карточка питомца",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "История посещений питомца",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Предупреждение о дублях клиентов",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "—",
        "vetais": "—"
      },
      {
        "feature": "Документы, договоры и согласия",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Печатные формы",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Рабочее место регистратуры",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Электронная / живая очередь",
        "heew": "✓",
        "vetmanager": "—",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Лист ожидания свободного окна",
        "heew": "✓",
        "vetmanager": "—",
        "getwell": "✓",
        "vetais": "—"
      },
      {
        "feature": "Call-центр / работа с обращениями",
        "heew": "✓",
        "vetmanager": "Частично",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Задачи и обратные звонки",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Контроль повторного контакта / follow-up",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      }
    ]
  },
  {
    "id": "schedule",
    "name": "Расписание и запись",
    "iconName": "Calendar",
    "items": [
      {
        "feature": "Календарь приёмов",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Расписание врачей",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Расписание отделений / кабинетов",
        "heew": "✓",
        "vetmanager": "Частично",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Подбор свободного врача / слота",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Проверка конфликтов записи",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Статусы записи / визита / no-show",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Подтверждение записи клиентом",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "Частично"
      },
      {
        "feature": "Онлайн-запись с сайта",
        "heew": "✓",
        "vetmanager": "Доп.",
        "getwell": "Доп.",
        "vetais": "—"
      },
      {
        "feature": "Запись на конкретного врача / услугу",
        "heew": "✓",
        "vetmanager": "Доп.",
        "getwell": "Доп.",
        "vetais": "✓"
      },
      {
        "feature": "Повторная запись после визита",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Экспорт календаря iCal / Google / Outlook",
        "heew": "✓",
        "vetmanager": "—",
        "getwell": "—",
        "vetais": "✓"
      }
    ]
  },
  {
    "id": "medical",
    "name": "Медицина",
    "iconName": "Stethoscope",
    "items": [
      {
        "feature": "Электронная медицинская карта",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Шаблоны медицинских записей",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Структурированные диагнозы",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Рекомендации и назначения",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "Скоро*",
        "vetais": "✓"
      },
      {
        "feature": "Рецепты",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "Частично",
        "vetais": "✓"
      },
      {
        "feature": "Планы лечения",
        "heew": "✓",
        "vetmanager": "Частично",
        "getwell": "Скоро*",
        "vetais": "✓"
      },
      {
        "feature": "Вакцинация",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "Частично",
        "vetais": "✓"
      },
      {
        "feature": "Схемы вакцинации",
        "heew": "✓",
        "vetmanager": "—",
        "getwell": "—",
        "vetais": "✓"
      },
      {
        "feature": "Чипирование",
        "heew": "Частично",
        "vetmanager": "—",
        "getwell": "—",
        "vetais": "✓"
      },
      {
        "feature": "Собственная база чипированных животных",
        "heew": "—",
        "vetmanager": "—",
        "getwell": "—",
        "vetais": "✓"
      },
      {
        "feature": "Эпизоотология / отчётность для госветорганов",
        "heew": "—",
        "vetmanager": "—",
        "getwell": "—",
        "vetais": "✓"
      },
      {
        "feature": "Ветпаспорт / идентификация пациента",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Дентальная карта",
        "heew": "—",
        "vetmanager": "—",
        "getwell": "✓",
        "vetais": "—"
      },
      {
        "feature": "Фото / файлы в медицинской истории",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "DICOM",
        "heew": "—",
        "vetmanager": "—",
        "getwell": "—",
        "vetais": "✓"
      },
      {
        "feature": "Отдельный хирургический протокол",
        "heew": "✓",
        "vetmanager": "—",
        "getwell": "—",
        "vetais": "Частично"
      },
      {
        "feature": "Отдельный анестезиологический протокол",
        "heew": "✓",
        "vetmanager": "—",
        "getwell": "—",
        "vetais": "—"
      }
    ]
  },
  {
    "id": "laboratory",
    "name": "Лаборатория",
    "iconName": "FlaskConical",
    "items": [
      {
        "feature": "Внутренняя лаборатория",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Заявка на исследование из медкарты",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Связь исследования со счётом",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Образцы / биоматериал / штрихкод",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "Частично",
        "vetais": "✓"
      },
      {
        "feature": "Статусы выполнения исследования",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Структурированные результаты",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Сравнение / графики результатов",
        "heew": "Частично",
        "vetmanager": "—",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Критические значения и подтверждение врачом",
        "heew": "✓",
        "vetmanager": "—",
        "getwell": "—",
        "vetais": "—"
      },
      {
        "feature": "Внешние лаборатории",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "—",
        "vetais": "✓"
      },
      {
        "feature": "API для лабораторного провайдера",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "—",
        "vetais": "—"
      },
      {
        "feature": "Интеграции с лабораторным оборудованием",
        "heew": "Через расширения",
        "vetmanager": "✓",
        "getwell": "—",
        "vetais": "—"
      }
    ]
  },
  {
    "id": "hospital",
    "name": "Стационар",
    "iconName": "Bed",
    "items": [
      {
        "feature": "Стационарный модуль",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓ базовый",
        "vetais": "✓"
      },
      {
        "feature": "Палаты / блоки / места",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "—",
        "vetais": "✓"
      },
      {
        "feature": "Бронирование и занятость мест",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "—",
        "vetais": "✓"
      },
      {
        "feature": "Назначения и манипуляции по времени",
        "heew": "✓",
        "vetmanager": "Частично",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Контроль исполнения назначений",
        "heew": "✓",
        "vetmanager": "Частично",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Кормление / nursing notes / наблюдения",
        "heew": "✓",
        "vetmanager": "—",
        "getwell": "—",
        "vetais": "✓"
      },
      {
        "feature": "Показатели состояния / vitals",
        "heew": "✓",
        "vetmanager": "—",
        "getwell": "—",
        "vetais": "Частично"
      },
      {
        "feature": "Передача смены / handover",
        "heew": "✓",
        "vetmanager": "—",
        "getwell": "—",
        "vetais": "Частично"
      },
      {
        "feature": "Почасовая / посуточная тарификация",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "—",
        "vetais": "—"
      },
      {
        "feature": "Выписка и рекомендации",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      }
    ]
  },
  {
    "id": "warehouse",
    "name": "Склад, товары и маркировка",
    "iconName": "Package",
    "items": [
      {
        "feature": "Каталог товаров и услуг",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Несколько складов",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Поставщики и приходы",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Перемещения между складами",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Инвентаризация",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Партии / серии",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Сроки годности",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "FEFO / FIFO",
        "heew": "✓",
        "vetmanager": "—",
        "getwell": "—",
        "vetais": "—"
      },
      {
        "feature": "Автоматическое списание материалов",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Штрихкоды",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Честный ЗНАК / маркировка",
        "heew": "—",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Продажа маркированных препаратов",
        "heew": "—",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Зоомагазин / розничная касса",
        "heew": "Частично",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      }
    ]
  },
  {
    "id": "finance",
    "name": "Финансы и управление",
    "iconName": "DollarSign",
    "items": [
      {
        "feature": "Счета",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Оплаты",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Авансы и долги",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Возвраты",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Кассовые смены",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "54-ФЗ / онлайн-касса",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Скидки",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Программа лояльности",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "Скоро",
        "vetais": "Частично"
      },
      {
        "feature": "Расчёт зарплаты",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "Скоро*",
        "vetais": "—"
      },
      {
        "feature": "Отчёты",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Дашборды",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "Скоро*",
        "vetais": "✓"
      },
      {
        "feature": "План-факт / управленческая аналитика",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Конструктор собственных отчётов",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓ SQL"
      }
    ]
  },
  {
    "id": "crm",
    "name": "CRM и коммуникации",
    "iconName": "MessageSquare",
    "items": [
      {
        "feature": "SMS-уведомления",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Email-уведомления",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Мессенджеры",
        "heew": "Частично",
        "vetmanager": "✓ интеграции",
        "getwell": "✓",
        "vetais": "—"
      },
      {
        "feature": "Сегментация клиентской базы",
        "heew": "✓",
        "vetmanager": "Частично",
        "getwell": "✓",
        "vetais": "Частично"
      },
      {
        "feature": "Акции / купоны / промокоды",
        "heew": "Частично",
        "vetmanager": "Частично",
        "getwell": "✓",
        "vetais": "—"
      },
      {
        "feature": "Массовые маркетинговые кампании",
        "heew": "—",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓ шаблоны"
      },
      {
        "feature": "Напоминания о визите",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Напоминания о вакцинации / профработах",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      },
      {
        "feature": "Журнал коммуникаций / доставки",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "✓",
        "vetais": "✓"
      }
    ]
  },
  {
    "id": "portal",
    "name": "Кабинет владельца и приложения",
    "iconName": "Smartphone",
    "items": [
      {
        "feature": "Личный кабинет владельца",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "Скоро",
        "vetais": "—"
      },
      {
        "feature": "История визитов в кабинете",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "Скоро",
        "vetais": "—"
      },
      {
        "feature": "Назначения и рецепты в кабинете",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "Скоро",
        "vetais": "—"
      },
      {
        "feature": "Паспорт вакцинаций в кабинете",
        "heew": "✓",
        "vetmanager": "✓",
        "getwell": "Скоро",
        "vetais": "—"
      },
      {
        "feature": "Счета / оплаты / чеки в кабинете",
        "heew": "✓",
        "vetmanager": "Частично",
        "getwell": "Скоро",
        "vetais": "—"
      },
      {
        "feature": "Онлайн-запись из кабинета",
        "heew": "✓",
        "vetmanager": "Доп.",
        "getwell": "Доп.",
        "vetais": "—"
      },
      {
        "feature": "Домашний дневник состояния питомца",
        "heew": "✓",
        "vetmanager": "—",
        "getwell": "—",
        "vetais": "—"
      },
      {
        "feature": "Контроль приёма лекарств владельцем",
        "heew": "✓",
        "vetmanager": "—",
        "getwell": "—",
        "vetais": "—"
      },
      {
        "feature": "Фото / видео из дома для клиники",
        "heew": "✓",
        "vetmanager": "—",
        "getwell": "—",
        "vetais": "—"
      },
      {
        "feature": "Мобильное приложение для врача",
        "heew": "Web",
        "vetmanager": "Доп.",
        "getwell": "Скоро",
        "vetais": "—"
      },
      {
        "feature": "Мобильное приложение для клиента",
        "heew": "Web / Heew Care",
        "vetmanager": "Доп.",
        "getwell": "Скоро",
        "vetais": "—"
      },
      {
        "feature": "Электронное подписание документов",
        "heew": "✓",
        "vetmanager": "—",
        "getwell": "Доп.",
        "vetais": "—"
      }
    ]
  },
  {
    "id": "pricing",
    "name": "Стоимость и условия",
    "iconName": "Tag",
    "items": [
      {
        "feature": "Бесплатный тестовый период",
        "heew": "60 дней",
        "vetmanager": "14 дней",
        "getwell": "14 дней",
        "vetais": "Демо / по заявке"
      },
      {
        "feature": "Принцип тарификации",
        "heew": "Только врачи",
        "vetmanager": "За пользователя",
        "getwell": "За пользователя + приложения",
        "vetais": "За рабочее место"
      },
      {
        "feature": "Неврачебные сотрудники без доплаты",
        "heew": "✓",
        "vetmanager": "—",
        "getwell": "—",
        "vetais": "✓ в рамках рабочего места"
      },
      {
        "feature": "Минимальная публичная цена",
        "heew": "1 490 ₽ в месяц за клинику",
        "vetmanager": "500 ₽ за сотрудника в мес.",
        "getwell": "599 ₽ за сотрудника в мес.",
        "vetais": "4 360 ₽ за рабочее место (на 3 мес.)"
      },
      {
        "feature": "Статус продукта",
        "heew": "Beta",
        "vetmanager": "Продукт",
        "getwell": "Beta",
        "vetais": "Продукт"
      }
    ]
  }
];

export const COMPARISON_SUMMARY = {
  totalParameters: 128,
  date: '6 сентября 2026 года',
  reference: 'Buyers CMS (buyers-cms.ru)',
  note: 'Знак «—» означает, что функция не подтверждена в изученных публичных офертах и материалах на момент сбора.',
  footnoteGetWell: 'GetWell: на текущей тарифной странице «Назначения», «Расчёт зарплат» и часть дашбордов отмечены как «скоро», хотя более свежие статьи базы знаний уже описывают отдельные сценарии этих функций. Для публичной таблицы оставлена более консервативная маркировка «Скоро».',
};
