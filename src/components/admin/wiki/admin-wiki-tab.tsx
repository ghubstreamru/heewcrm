import React, { useState, useMemo, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import {
  BookOpen,
  Activity,
  AlertTriangle,
  Bot,
  Search,
  Lock,
  Terminal,
  Server,
  HardDrive,
  Copy,
  Phone,
  Flag,
  Clock,
  Receipt,
  Stethoscope,
  Boxes,
  ShieldCheck,
  ExternalLink,
  MessageSquare,
  PlayCircle,
  RotateCcw,
  CheckCircle2,
  HelpCircle,
  ChevronRight,
  Compass,
  FileSpreadsheet,
  CheckSquare,
  AlertCircle,
  Layers,
  FlaskConical,
  Bed,
  Scissors,
  GitBranch,
  KeyRound,
  Mail,
  Database,
  CalendarDays,
  WalletCards,
  FileText,
  Users,
  Sparkles,
  Info,
  Table,
} from 'lucide-react';
import { RUNBOOKS_DATA, type RunbookData } from './wiki-content';
import { FUNCTIONAL_KB_DATA, type FunctionalGuideArticle } from './functional-kb';

interface WikiChapter {
  id: string;
  title: string;
  category: 'architecture' | 'logs' | 'runbooks' | 'data' | 'clinical' | 'handover';
  level: 'l1' | 'l2' | 'l3';
  levelLabel: string;
  categoryLabel: string;
  icon: React.ElementType;
  risk: 'low' | 'medium' | 'critical';
  mtta: string;
  summary: string;
  keywords: string[];
  hasTrainer?: boolean;
}

interface TrainerStep {
  question: string;
  options: {
    text: string;
    isCorrect: boolean;
    explanation: string;
  }[];
}

interface IncidentTrainerData {
  title: string;
  level: string;
  slaMinutes: number;
  scenario: string;
  clientContext: {
    clinic: string;
    branch: string;
    user: string;
    symptom: string;
  };
  mockLog: string;
  steps: TrainerStep[];
  remediationAction: string;
  remediationSuccessMsg: string;
  recommendedScript: string;
}

// Данные интерактивных тренажеров для ключевых инцидентов
const TRAINERS_DATA: Record<string, IncidentTrainerData> = {
  'runbook-5xx': {
    title: 'Тренажер: Всплеск 500 ошибок и высокая задержка API (>1000мс)',
    level: 'L3 SRE',
    slaMinutes: 3,
    scenario: 'Система мониторинга зафиксировала алерт [CRITICAL] High5xxErrorRate (более 8% запросов завершаются ошибкой HTTP 500, P95 Latency > 1400мс). Дежурный инженер получил уведомление в Loop/Ntfy.',
    clientContext: {
      clinic: 'Все клиники платформы (Platform-Wide)',
      branch: 'Все филиалы',
      user: 'Дежурный On-Call SRE',
      symptom: 'Алерт High5xxErrorRate, P99 задержка выросла до 2400мс',
    },
    mockLog: '[ERROR] Unhandled exception in middleware: V8 Heap out of memory (heap used: 1420MB / 1450MB)\n[FATAL] Worker thread unresponsive for 30000ms. Aborting event loop.',
    steps: [
      {
        question: 'Шаг 1: Что необходимо проверить в первую очередь по карте инцидента?',
        options: [
          {
            text: 'Открыть Grafana Golden Signals и проверить графики Memory (Heap) и CPU по процессам PM2.',
            isCorrect: true,
            explanation: 'Правильно! Golden Signals мгновенно показывают узкое место (память или процессор).',
          },
          {
            text: 'Написать всем клиентам платформы, что сервер выключен.',
            isCorrect: false,
            explanation: 'Неверно. Сначала нужно выполнить оперативное митигирование.',
          },
        ],
      },
      {
        question: 'Шаг 2: Какое оперативное действие восстановит доступность платформы за минимальное время (MTTR < 1 мин)?',
        options: [
          {
            text: 'Выполнить бесшовный перезапуск процессов через PM2 (`pm2 reload crm-backend`).',
            isCorrect: true,
            explanation: 'Правильно! Zero-downtime перезапуск немедленно освобождает память V8 и восстанавливает прием запросов.',
          },
          {
            text: 'Удалить базу данных SQLite и пересоздать схему заново.',
            isCorrect: false,
            explanation: 'Категорически запрещено! Это приведет к полной потере данных клиентов.',
          },
        ],
      },
    ],
    remediationAction: 'Выполнить Graceful Reload бэкенда (`pm2 reload crm-backend`)',
    remediationSuccessMsg: 'Процессы crm-backend перезапущены (Memory Heap снижен до 85MB). Задержка P95 нормализована (14мс).',
    recommendedScript: 'Здравствуйте! Мы зафиксировали кратковременную задержку в работе серверных служб и провели техническую оптимизацию. Пожалуйста, обновите страницу в браузере (нажмите Ctrl+F5). Сейчас все разделы работают стабильно.',
  },

  'runbook-sqlite-wal': {
    title: 'Тренажер: Блокировки SQLite (SQLITE_BUSY) и разрастание WAL (> 50 МБ)',
    level: 'L3 SRE',
    slaMinutes: 5,
    scenario: 'В логах Loki массово сыпятся ошибки SQLITE_BUSY: database is locked. Врачи клиники "ЗооВет" жалуются на зависание сохранения медицинских карт.',
    clientContext: {
      clinic: 'Ветцентр "ЗооВет" (ID: 4)',
      branch: 'Хирургия',
      user: 'Главврач (Сергей)',
      symptom: 'Ошибка SQLITE_BUSY при POST /api/medical-records',
    },
    mockLog: '[ERROR] SQLite driver error: SQLITE_BUSY: database is locked (wal size: 68MB, wal frames: 17400, uncheckpointed readers: 4)',
    steps: [
      {
        question: 'Шаг 1: Какое действие устраняет разрастание WAL и блокировку базы без перезагрузки сервера?',
        options: [
          {
            text: 'Выполнить принудительный WAL Checkpoint (TRUNCATE) в разделе "Здоровье БД".',
            isCorrect: true,
            explanation: 'Правильно! TRUNCATE Checkpoint сбрасывает страницы из WAL в основной файл базы за 20–30мс.',
          },
          {
            text: 'Удалить файл database.sqlite-wal из файловой системы вручную через rm.',
            isCorrect: false,
            explanation: 'Опасно! Удаление WAL на живом процессе приведет к повреждению БД и потере несохраненных приемов.',
          },
        ],
      },
    ],
    remediationAction: 'Запустить 1-Click WAL Checkpoint (TRUNCATE)',
    remediationSuccessMsg: 'WAL Checkpoint успешно завершен. Размер WAL снижен до 0 КБ. Блокировки сняты.',
    recommendedScript: 'Была выполнена плановая оптимизация дисковых индексов базы данных. Задержки при открытии карточек и поиске устранены. Можете продолжать работу.',
  },

  'runbook-integrations-dlq': {
    title: 'Тренажер: Сбои Телефонии Mango, Вебхуков и Очередь DLQ',
    level: 'L2 TECH',
    slaMinutes: 15,
    scenario: 'Регистратор клиники сообщает, что входящий звонок от владельца собаки "Рекс" не всплыл в CRM. Очередь DLQ зафиксировала сбой доставки из-за таймаута внешнего шлюза.',
    clientContext: {
      clinic: 'Ветклиника "ЗооДоктор" (ID: 2)',
      branch: 'Ресепшн',
      user: 'Регистратор (Ольга)',
      symptom: 'Пропущен вебхук входящего звонка от Mango Office',
    },
    mockLog: '[WARN] Mango webhook rejected: 504 Gateway Timeout on upstream. Payload moved to queue:webhooks_dlq (ID: 9182).',
    steps: [
      {
        question: 'Шаг 1: Как восстановить пропущенные звонки после восстановления связи с АТС?',
        options: [
          {
            text: 'В разделе "Фоновые задачи & Очереди" нажать кнопку "Повторить доставку всех сбойных (Retry All DLQ)".',
            isCorrect: true,
            explanation: 'Правильно! Воркер повторно передаст все накопленные события адресатам с сохранением временных меток.',
          },
          {
            text: 'Попросить клиента перезвонить в клинику заново.',
            isCorrect: false,
            explanation: 'Неверно. Все события уже сохранены в Dead Letter Queue.',
          },
        ],
      },
    ],
    remediationAction: 'Запустить повтор очереди DLQ (Retry All DLQ)',
    remediationSuccessMsg: 'Очередь DLQ успешно обработана. 12 событий звонков синхронизированы.',
    recommendedScript: 'Связь с сервером телефонии восстановлена, все пропущенные события звонков синхронизированы. Всплывающие карточки работают в штатном режиме.',
  },

  'runbook-billing-cash': {
    title: 'Тренажер: Кассовый Замок (Redis Mutex) и ошибки 54-ФЗ',
    level: 'L1 HELPDESK',
    slaMinutes: 3,
    scenario: 'Кассир клиники "Айболит" не может пробить чек: "Кассовая смена заблокирована другой операцией". Платеж в банке прошел, но окно зависло.',
    clientContext: {
      clinic: 'Ветклиника "Айболит" (ID: 1)',
      branch: 'Филиал Центральный',
      user: 'Кассир (Елена)',
      symptom: 'Зависание окна фискализации, ошибка lock:cash_shift:1_1',
    },
    mockLog: '[WARN] Cash shift mutex lock timeout (acquired 45s ago, TTL: 60s). Clinic: 1, Branch: 1, Invoice: 4891, Gateway: ATOL_USB\n[ERROR] Fiscalization gateway timeout (status=408). Printer did not respond.',
    steps: [
      {
        question: 'Шаг 1: Что необходимо сделать оператору поддержки?',
        options: [
          {
            text: 'В разделе "Инциденты" нажать действие Фазы 1: "Сбросить зависший Redis Mutex кассы".',
            isCorrect: true,
            explanation: 'Правильно! Снятие мьютекса освобождает кассу, позволяя повторить печать чека без задвоения оплаты.',
          },
          {
            text: 'Сказать кассиру пробить чек еще раз вручную.',
            isCorrect: false,
            explanation: 'Неверно! Это приведет к задвоению выручки в ОФД и налоговой.',
          },
        ],
      },
    ],
    remediationAction: 'Снять блокировку кассового мьютекса (Сброс lock:cash_shift)',
    remediationSuccessMsg: 'Мьютекс lock:cash_shift:1_1 успешно освобожден. Чек #4891 отправлен на печать.',
    recommendedScript: 'Блокировка кассового аппарата снята. Пожалуйста, обновите страницу кассы (Ctrl+F5) и проведите чек повторно. Чек будет напечатан.',
  },

  'runbook-lab-specimen': {
    title: 'Тренажер: Критический Показатель Лаборатории (Panic Alert)',
    level: 'L2 TECH',
    slaMinutes: 5,
    scenario: 'Лабораторный анализатор Mindray передал результат биохимии кота Барсика: Калий (K+) = 8.1 ммоль/л (норма: 3.5 - 5.5). Состояние критическое, угроза остановки сердца.',
    clientContext: {
      clinic: 'Ветцентр "МедВет" (ID: 6)',
      branch: 'Лаборатория',
      user: 'Лаборант (Анна)',
      symptom: 'Статус [CRITICAL_VALUE] в заявке LAB-20260901-042',
    },
    mockLog: '[WARN] LAB_CRITICAL_ALERT: Parameter K+ (Potassium) value 8.1 mmol/L exceeds panic threshold (7.5 mmol/L). Patient: Pet #142 (Cat), Order: LAB-20260901-042.',
    steps: [
      {
        question: 'Шаг 1: Какое системное действие должно выполниться при фиксации критического показателя?',
        options: [
          {
            text: 'Система должна мгновенно выставить бейдж [CRITICAL_VALUE] и направить приоритетное push-уведомление дежурному врачу ОРИТ.',
            isCorrect: true,
            explanation: 'Правильно! Автоматический Panic Alert информирует врача реанимации до закрытия общего лабораторного журнала.',
          },
          {
            text: 'Удалить анализ из базы данных и взять пробу повторно через 3 дня.',
            isCorrect: false,
            explanation: 'Категорически неверно! Промедление при гиперкалиемии смертельно опасно для пациента.',
          },
        ],
      },
    ],
    remediationAction: 'Подтвердить доставку Panic Alert дежурному реаниматологу',
    remediationSuccessMsg: 'Критическое уведомление доставлено дежурному врачу ОРИТ. Пациент переведен на кардиомониторинг.',
    recommendedScript: 'Результат анализа с критическим показателем передан дежурному врачу стационара. Карточка пациента обновлена.',
  },

  'runbook-workflows-loop': {
    title: 'Тренажер: Зацикливание Автоматизации Workflows (Event Loop Storm)',
    level: 'L2 TECH',
    slaMinutes: 3,
    scenario: 'В клинике создали сценарий: "При изменении статуса счета обновить комментарий клиента", который вызывает триггер "При изменении клиента обновить статус счета". За 1 минуту создано 12 000 запусков.',
    clientContext: {
      clinic: 'Клиника "БиоВет" (ID: 3)',
      branch: 'Все филиалы',
      user: 'Управляющий',
      symptom: 'Алерт WORKFLOW_LOOP_DETECTED, нагрузка CPU 98%',
    },
    mockLog: '[ERROR] WORKFLOW_LOOP_DETECTED: Workflow #18 "Sync Client Comment" recursion depth exceeded max (50). Pausing workflow executions for clinic_id: 3.',
    steps: [
      {
        question: 'Шаг 1: Как немедленно остановить шторм запусков без перезагрузки всего сервера?',
        options: [
          {
            text: 'В конструкторе Workflows деактивировать сбойный сценарий и нажать "Очистить зависшую очередь runs".',
            isCorrect: true,
            explanation: 'Правильно! Деактивация сценария останавливает порождение новых задач, а очистка очереди мгновенно снимает нагрузку на CPU.',
          },
          {
            text: 'Выключить сервер из розетки.',
            isCorrect: false,
            explanation: 'Неверно. Достаточно деактивировать один сбойный сценарий.',
          },
        ],
      },
    ],
    remediationAction: 'Деактивировать сбойный Workflow #18 и сбросить очередь runs',
    remediationSuccessMsg: 'Сценарий деактивирован. 11 400 зависших запусков удалены. Нагрузка на CPU снижена до 4%.',
    recommendedScript: 'Автоматический сценарий был временно приостановлен для оптимизации условий срабатывания. Нагрузка на систему нормализована.',
  },

  'runbook-disaster-recovery': {
    title: 'Тренажер: Аварийное Восстановление БД из Горячего Снимка (.sqlite.bak)',
    level: 'L3 SRE',
    slaMinutes: 5,
    scenario: 'В результате аппаратного сбоя дискового контроллера поврежден заголовок database.sqlite (Database disk image is malformed). Бэкенд не может выполнять транзакции.',
    clientContext: {
      clinic: 'Все клиники платформы',
      branch: 'Все филиалы',
      user: 'On-Call SRE',
      symptom: '500 Database disk image is malformed',
    },
    mockLog: '[FATAL] SQLite disk I/O error: database disk image is malformed at page 1042. Aborting all write transactions.',
    steps: [
      {
        question: 'Шаг 1: Каков безопасный порядок действий при восстановлении из резервной копии?',
        options: [
          {
            text: '1) Остановить бэкенд (pm2 stop); 2) Проверить integrity_check снимка .bak; 3) Заменить рабочий файл и удалить старые -wal/-shm; 4) Запустить сервер.',
            isCorrect: true,
            explanation: 'Правильно! Остановка предотвращает перезапись, удаление старых -wal файлов предотвращает конфликт версий страниц, а предварительная проверка гарантирует целостность бэкапа.',
          },
          {
            text: 'Поверх работающего сервера скопировать любой файл без остановки.',
            isCorrect: false,
            explanation: 'Опасно! Замена файла базы на лету при открытых дескрипторах приведет к немедленному падению процесса.',
          },
        ],
      },
    ],
    remediationAction: 'Восстановить базу из database.sqlite.bak и перезапустить процессы',
    remediationSuccessMsg: 'База данных успешно восстановлена из горячего снимка. Integrity Check = ok. Сервер запущен.',
    recommendedScript: 'Сервисы платформы успешно восстановлены из резервной копии. Все разделы клиники функционируют в штатном режиме, целостность данных подтверждена.',
  },
};

export const AdminWikiTab: React.FC = () => {
  // Режим просмотра: 'functional' (База знаний по функционалу), 'runbooks' (Ранбуки и аварии), 'architecture' (Архитектура)
  const [activeMainTab, setActiveMainTab] = useState<'functional' | 'runbooks' | 'architecture'>('functional');

  const [activeChapterId, setActiveChapterId] = useState<string>('kb-reception');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedLevel, setSelectedLevel] = useState<string>('all');
  const [viewMode, setViewMode] = useState<'runbook' | 'trainer'>('runbook');

  // Состояние интерактивных чек-листов (сохраняется в localStorage)
  const [checklists, setChecklists] = useState<Record<string, boolean[]>>(() => {
    try {
      const saved = localStorage.getItem('heew_wiki_checklists');
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  // Состояние активных тренажеров
  const [trainerStepIndex, setTrainerStepIndex] = useState<number>(0);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [hasAppliedRemediation, setHasAppliedRemediation] = useState<boolean>(false);

  const saveChecklists = (newChecklists: Record<string, boolean[]>) => {
    setChecklists(newChecklists);
    try {
      localStorage.setItem('heew_wiki_checklists', JSON.stringify(newChecklists));
    } catch {
      // Игнорируем ошибки квоты storage
    }
  };

  const toggleChecklistItem = (chapterId: string, index: number) => {
    const current = checklists[chapterId] ? [...checklists[chapterId]] : [];
    current[index] = !current[index];
    const updated = { ...checklists, [chapterId]: current };
    saveChecklists(updated);
  };

  const resetChecklist = (chapterId: string, count: number) => {
    const updated = { ...checklists, [chapterId]: new Array(count).fill(false) };
    saveChecklists(updated);
    toast.info('Чек-лист сброшен');
  };

  const copyToClipboard = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    toast.success(`Скопировано: ${label}`);
  };

  const chapters: WikiChapter[] = useMemo(
    () => [
      // 1. АРХИТЕКТУРА И ОБЗОРНЫЕ СТАТЬИ
      {
        id: 'topology',
        title: '01. Серверная Архитектура & Матрица Доступа',
        category: 'architecture',
        level: 'l1',
        levelLabel: 'L1 / L2 / L3',
        categoryLabel: 'Архитектура',
        icon: Server,
        risk: 'medium',
        mtta: 'Штатно',
        summary: 'Сервисы платформы, контрольные панели, сетевые порты (:5000, :3002, :9090, :3100, :6379) и трехуровневая матрица полномочий L1/L2/L3.',
        keywords: ['архитектура', 'порты', 'topology', 'caddy', 'pm2', 'сервисы', 'endpoints', 'control plane', 'rbac', 'уровни саппорта'],
      },
      {
        id: 'loki-playbook',
        title: '02. Диагностика по Логам в Grafana Loki: Руководство Оператора',
        category: 'logs',
        level: 'l2',
        levelLabel: 'L2 Tech',
        categoryLabel: 'Диагностика Логами',
        icon: Terminal,
        risk: 'medium',
        mtta: '< 5 мин',
        summary: 'Порядок работы с Grafana Explore, 5 рабочих LogQL-запросов, таблица типовых ошибок сервера и быстрые действия оператора.',
        keywords: ['loki', 'logql', 'логи', 'correlation_id', 'clinic_id', 'расследование', 'trace', 'ошибки', 'запросы'],
      },
      {
        id: 'shift-handover',
        title: '03. Регламент Дежурства & Чек-Лист Сдачи Смены',
        category: 'handover',
        level: 'l1',
        levelLabel: 'L1 / L2 / L3',
        categoryLabel: 'Регламент Смены',
        icon: CheckSquare,
        risk: 'low',
        mtta: 'По смене',
        summary: 'Стандарт Zero-Emoji, 5 обязательных контрольных точек сдачи смены (Инциденты, Доска WEEEK, Grafana SLO, Очереди Redis, Handover-отчет).',
        keywords: ['дежурство', 'сдача смены', 'чек-лист', 'handover', 'zero-emoji', 'loop.ru', 'weeek', 'slo'],
      },

      // 2. БОЕВЫЕ РАНБУКИ #1 - #23
      {
        id: 'runbook-5xx',
        title: 'Runbook #1: Всплеск 5xx ошибок & Высокая задержка API (>1000мс)',
        category: 'runbooks',
        level: 'l3',
        levelLabel: 'L3 SRE',
        categoryLabel: 'Инфраструктура & SRE',
        icon: AlertTriangle,
        risk: 'critical',
        mtta: '< 3 мин',
        summary: 'Zero-Downtime Reload бэкенда (`pm2 reload crm-backend`), очистка сессий, сброс кэша Redis и регламент эскалации при авариях.',
        keywords: ['500', '502', '503', 'авария', 'p95', 'p99', 'latency', 'heap', 'утечка памяти', 'pm2 reload', 'инцидент'],
        hasTrainer: true,
      },
      {
        id: 'runbook-sqlite-wal',
        title: 'Runbook #2: Блокировки SQLite (SQLITE_BUSY) & Разрастание WAL (> 50 МБ)',
        category: 'runbooks',
        level: 'l3',
        levelLabel: 'L3 SRE',
        categoryLabel: 'Базы Данных & Хранение',
        icon: HardDrive,
        risk: 'critical',
        mtta: '< 5 мин',
        summary: 'Устранение ошибок SQLITE_BUSY, 1-Click WAL Checkpoint (TRUNCATE) через Backoffice и консоль сервера без остановки клиник.',
        keywords: ['sqlite', 'wal', 'sqlite_busy', 'database is locked', 'checkpoint', 'truncate', 'размер бд', 'блокировки'],
        hasTrainer: true,
      },
      {
        id: 'runbook-fk-violations',
        title: 'Runbook #3: Нарушение ссылочной целостности Foreign Keys & Битые связи',
        category: 'runbooks',
        level: 'l3',
        levelLabel: 'L3 SRE',
        categoryLabel: 'Базы Данных & Хранение',
        icon: Activity,
        risk: 'critical',
        mtta: '< 10 мин',
        summary: 'Диагностика и 1-Click санация битых связей (Safe FK Repair) в картах пациентов и приемах без потери клинической истории.',
        keywords: ['foreign key', 'целостность', 'санация', 'битые связи', 'сироты', 'пациенты', 'медкарта', 'fk repair'],
      },
      {
        id: 'runbook-integrations-dlq',
        title: 'Runbook #4: Сбои Телефонии (Mango/Asterisk), Вебхуков & Очередь DLQ',
        category: 'runbooks',
        level: 'l2',
        levelLabel: 'L2 Tech',
        categoryLabel: 'Интеграции & Телефония',
        icon: Phone,
        risk: 'medium',
        mtta: '< 15 мин',
        summary: 'Восстановление интеграций с АТС Mango Office, повтор сбойных вебхуков из Dead Letter Queue (Retry All DLQ) с сохранением таймстампов.',
        keywords: ['телефония', 'mango', 'asterisk', 'вебхуки', 'dlq', 'dead letter queue', 'повтор', 'интеграции', 'доставка'],
        hasTrainer: true,
      },
      {
        id: 'runbook-security-isolation',
        title: 'Runbook #5: Экстренная изоляция клиники & Расследования безопасности',
        category: 'runbooks',
        level: 'l3',
        levelLabel: 'L3 SRE',
        categoryLabel: 'Безопасность & Доступ',
        icon: Lock,
        risk: 'critical',
        mtta: '< 3 мин',
        summary: 'Блокировка скомпрометированных сотрудников, экстренная инвалидация всех сессий (Force Logout) и экспорт журнала аудита.',
        keywords: ['безопасность', 'аудит', 'изоляция', 'взлом', 'утечка', 'имперсонация', 'блокировка', 'токены', 'сессии'],
      },
      {
        id: 'runbook-ai-quotas',
        title: 'Runbook #6: Исчерпание AI-квот & Сбои LLM-копилота',
        category: 'runbooks',
        level: 'l1',
        levelLabel: 'L1 Support',
        categoryLabel: 'AI & Копилот',
        icon: Bot,
        risk: 'medium',
        mtta: '< 10 мин',
        summary: 'Аудит баланса ai_credits_balance, выдача разового AI-гранта клинике (до 5000 кредитов) без перезагрузки бэкенда.',
        keywords: ['ai', 'копилот', 'токены', 'квота', 'ai_credit_ledger', 'грант', 'таймаут', 'claude', 'gpt'],
      },
      {
        id: 'runbook-nocode-killswitch',
        title: 'Runbook #7: Сбои No-Code Схемы & AST-Песочница (Kill-Switch)',
        category: 'runbooks',
        level: 'l2',
        levelLabel: 'L2 Tech',
        categoryLabel: 'No-Code & Схема',
        icon: Flag,
        risk: 'critical',
        mtta: '< 2 мин',
        summary: 'Мгновенный откат No-Code ядра (Kill-Switch), тестирование проблемных выражений в Dry-Run Sandbox и устранение AST_SYNTAX_ERROR.',
        keywords: ['feature flags', 'no-code', 'kill switch', 'ast', 'формулы', 'откат', 'метаданные', 'песочница', 'dry-run'],
      },
      {
        id: 'runbook-redis-queues',
        title: 'Runbook #8: Redis, Очереди & Управление Зависшими Блокировками',
        category: 'runbooks',
        level: 'l2',
        levelLabel: 'L2 Tech',
        categoryLabel: 'Базы Данных & Хранение',
        icon: HardDrive,
        risk: 'medium',
        mtta: '< 10 мин',
        summary: 'Поиск и снятие залипших ключей блокировки записи на прием lock:appointment:* в Redis через redis-cli без перезагрузки сервиса.',
        keywords: ['redis', 'очереди', 'llen', 'scard', 'zcard', 'блокировки', 'redlock', 'hit ratio', 'eviction', 'кэш'],
      },
      {
        id: 'runbook-billing-cash',
        title: 'Runbook #9: Кассовый Замок (Redis Mutex) & Ошибки 54-ФЗ',
        category: 'runbooks',
        level: 'l1',
        levelLabel: 'L1 Helpdesk',
        categoryLabel: 'Финансы & Касса',
        icon: Receipt,
        risk: 'critical',
        mtta: '< 3 мин',
        summary: 'Снятие зависшего кассового замка lock:cash_shift:*, диагностика ошибок ККТ (Атол/Штрих-М), смена > 24ч, исключение задвоения оплаты.',
        keywords: ['касса', 'счет', 'чек', 'фискализация', '54-фз', 'ккт', 'атол', 'штрих-м', 'сбп', 'mutex', 'рецепты услуг'],
        hasTrainer: true,
      },
      {
        id: 'runbook-clinical-emr',
        title: 'Runbook #10: Электронная Медкарта (SOAP) & Перенос Владельца Питомца',
        category: 'clinical',
        level: 'l1',
        levelLabel: 'L1 Support',
        categoryLabel: 'Клинический Контур',
        icon: Stethoscope,
        risk: 'medium',
        mtta: '< 15 мин',
        summary: 'Официальные ревизии (Addendum) подписанных протоколов SOAP, смена владельца с сохранением клинической истории и pet_owner_history.',
        keywords: ['медкарта', 'soap', 'пациент', 'питомец', 'перенос владельца', 'ревизии', 'вакцинации', 'электронная подпись'],
      },
      {
        id: 'runbook-sre-lifecycle',
        title: 'Runbook #11: SRE Инциденты, Двухфазное Устранение, Loop & WEEEK',
        category: 'runbooks',
        level: 'l3',
        levelLabel: 'L3 SRE',
        categoryLabel: 'Инфраструктура & SRE',
        icon: ShieldCheck,
        risk: 'critical',
        mtta: '< 3 мин',
        summary: 'Шестифазный цикл INC-номеров, Acknowledge (< 1 мин), Фаза 1 (Targeted Mitigation), Фаза 2 (Root Fix) и синхронизация задач в WEEEK.',
        keywords: ['sre', 'инциденты', 'decision matrix', 'mtta', 'mttr', 'loop', 'ntfy', 'weeek', 'постмортем', 'автохилинг'],
      },
      {
        id: 'runbook-inventory-fifo',
        title: 'Runbook #12: Складской Учет, Партии FIFO & Списание Расходников',
        category: 'data',
        level: 'l1',
        levelLabel: 'L1 Support',
        categoryLabel: 'Склад & Учет',
        icon: Boxes,
        risk: 'medium',
        mtta: '< 15 мин',
        summary: 'Устранение ошибок INSUFFICIENT_STOCK, партионный учет FIFO, перемещения между филиалами и списание расходных материалов по чекам.',
        keywords: ['склад', 'fifo', 'партии', 'инвентаризация', 'остатки', 'списания', 'транзакции', 'номенклатура'],
      },
      {
        id: 'runbook-data-migrations',
        title: 'Runbook #13: Миграции Данных & Импорт (Excel, CSV, Vetmanager)',
        category: 'data',
        level: 'l2',
        levelLabel: 'L2 Tech',
        categoryLabel: 'Управление Данными',
        icon: FileSpreadsheet,
        risk: 'medium',
        mtta: '< 20 мин',
        summary: 'Безопасный откат ошибочных партий импорта (Rollback Batch #id) без повреждения существующих клинических карт и счетов.',
        keywords: ['миграции', 'импорт', 'excel', 'csv', 'vetmanager', 'rollback', 'пакеты', 'откат'],
      },
      {
        id: 'runbook-lab-specimen',
        title: 'Runbook #14: Лабораторный Контур, 50-мм Штрихкодирование & Критические Анализы',
        category: 'clinical',
        level: 'l2',
        levelLabel: 'L2 Tech',
        categoryLabel: 'Клинический Контур',
        icon: FlaskConical,
        risk: 'critical',
        mtta: '< 5 мин',
        summary: 'Диагностика сбоев печати термоэтикеток проб (50 мм), обработка Panic Alerts критических показателей крови и отзыв анализов.',
        keywords: ['лаборатория', 'анализы', 'штрихкод', 'этикетки', 'термопечать', 'panic alert', 'калий', 'верификация'],
        hasTrainer: true,
      },
      {
        id: 'runbook-inpatient-census',
        title: 'Runbook #15: Стационар (ОРИТ), Лист Назначений & Конфликт Боксов',
        category: 'clinical',
        level: 'l1',
        levelLabel: 'L1 Helpdesk',
        categoryLabel: 'Клинический Контур',
        icon: Bed,
        risk: 'medium',
        mtta: '< 10 мин',
        summary: 'Разрешение коллизий занятости боксов, почасовой лист процедур, передача смен ординаторов и тарификация пребывания.',
        keywords: ['стационар', 'орит', 'боксы', 'палаты', 'госпитализация', 'лист назначений', 'выписка', 'тарификация'],
      },
      {
        id: 'runbook-surgery-anesthesia',
        title: 'Runbook #16: Хирургический Протокол, Мониторинг Анестезии & Учет Имплантов',
        category: 'clinical',
        level: 'l2',
        levelLabel: 'L2 Tech',
        categoryLabel: 'Клинический Контур',
        icon: Scissors,
        risk: 'medium',
        mtta: '< 15 мин',
        summary: 'Ведение протокола операции, интраоперационный мониторинг витальных функций, фиксация партий имплантов и экстренная отмена.',
        keywords: ['хирургия', 'операция', 'анестезия', 'мониторинг', 'импланты', 'пластины', 'протокол'],
      },
      {
        id: 'runbook-workflows-loop',
        title: 'Runbook #17: Движок Автоматизаций Workflows, Зацикливание & HTTP Webhooks',
        category: 'runbooks',
        level: 'l2',
        levelLabel: 'L2 Tech',
        categoryLabel: 'Автоматизации & Workflows',
        icon: GitBranch,
        risk: 'critical',
        mtta: '< 3 мин',
        summary: 'Детекция бесконечных циклов в автоматизациях, защита от шторма событий (Loop Protection), отладка шагов и HTTP-нод.',
        keywords: ['workflows', 'автоматизации', 'триггеры', 'зацикливание', 'loop protection', 'шторм', 'вебхуки'],
        hasTrainer: true,
      },
      {
        id: 'runbook-public-api',
        title: 'Runbook #18: Публичный REST API, Rate Limiting & Управление Токенами',
        category: 'runbooks',
        level: 'l2',
        levelLabel: 'L2 Tech',
        categoryLabel: 'Интеграции & API',
        icon: KeyRound,
        risk: 'medium',
        mtta: '< 10 мин',
        summary: 'Диагностика ошибок 429 Too Many Requests, ротация API-ключей виджетов онлайн-записи и проверка скоупов доступа.',
        keywords: ['api', 'rest api', 'rate limiting', '429', 'токены', 'онлайн-запись', 'виджеты', 'scopes'],
      },
      {
        id: 'runbook-unisender-sms',
        title: 'Runbook #19: Коммуникационный Хаб UniSender, Альфа-Имена & Доставка SMS',
        category: 'runbooks',
        level: 'l1',
        levelLabel: 'L1 Helpdesk',
        categoryLabel: 'Коммуникации & SMS',
        icon: Mail,
        risk: 'medium',
        mtta: '< 15 мин',
        summary: 'Регламент устранения проблем с модерацией буквенных имен отправителя, исчерпанием баланса SMS и задержками напоминаний.',
        keywords: ['unisender', 'sms', 'рассылки', 'напоминания', 'альфа-имя', 'баланс', 'доставка'],
      },
      {
        id: 'runbook-disaster-recovery',
        title: 'Runbook #20: Аварийное Восстановление БД (Disaster Recovery & Hot Backup)',
        category: 'data',
        level: 'l3',
        levelLabel: 'L3 SRE',
        categoryLabel: 'Базы Данных & Хранение',
        icon: Database,
        risk: 'critical',
        mtta: '< 5 мин',
        summary: 'Пошаговый регламент восстановления базы данных из горячего снимка .sqlite.bak, проверка целостности PRAGMA и защита от потери данных.',
        keywords: ['disaster recovery', 'бэкап', 'восстановление', 'sqlite.bak', 'integrity check', 'авария', 'rpo', 'rto'],
        hasTrainer: true,
      },
      {
        id: 'runbook-schedule-capacity',
        title: 'Runbook #21: Расписание Клиники, Матрица 4 Недель & Конфликты Ресурсов',
        category: 'clinical',
        level: 'l1',
        levelLabel: 'L1 Helpdesk',
        categoryLabel: 'Клинический Контур',
        icon: CalendarDays,
        risk: 'medium',
        mtta: '< 10 мин',
        summary: 'Устранение наложений смен врачей, бронирование кабинетов/УЗИ, контроль прав на запись вне графика и циклические шаблоны 2/2.',
        keywords: ['расписание', 'графики смен', 'матрица', 'узи', 'кабинеты', 'ресурсы', 'запись вне графика', 'override'],
      },
      {
        id: 'runbook-payroll-engine',
        title: 'Runbook #22: Расчет Заработной Платы, Процентные Ставки & Сторнирования',
        category: 'data',
        level: 'l2',
        levelLabel: 'L2 Tech',
        categoryLabel: 'Финансы & Касса',
        icon: WalletCards,
        risk: 'medium',
        mtta: '< 15 мин',
        summary: 'Аудит начислений врачам, расчет комиссий от услуг и аптеки, автоматический пересчет при возвратах чеков и закрытие периода.',
        keywords: ['зарплата', 'payroll', 'комиссии', 'проценты', 'сторнирование', 'возврат', 'ведомость'],
      },
      {
        id: 'runbook-doc-templates',
        title: 'Runbook #23: Генератор Печатных Форм DOCX/PDF & Цифровые Подписи Согласий',
        category: 'clinical',
        level: 'l1',
        levelLabel: 'L1 Helpdesk',
        categoryLabel: 'Документооборот',
        icon: FileText,
        risk: 'low',
        mtta: '< 15 мин',
        summary: 'Исправление синтаксических ошибок в Word-шаблонах (Docxtemplater), рендеринг согласий на эвтаназию/операцию и электронные подписи.',
        keywords: ['печать', 'docx', 'pdf', 'шаблоны', 'согласия', 'электронная подпись', 'docxtemplater', 'брендинг'],
      },
    ],
    []
  );

  // Фильтрация статей функциональной базы знаний
  const filteredFunctionalArticles = useMemo(() => {
    return FUNCTIONAL_KB_DATA.filter((art) => {
      const matchesSearch =
        searchQuery.trim() === '' ||
        art.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        art.summary.toLowerCase().includes(searchQuery.toLowerCase()) ||
        art.roles.some((r) => r.toLowerCase().includes(searchQuery.toLowerCase())) ||
        art.businessRules.some((b) => b.rule.toLowerCase().includes(searchQuery.toLowerCase())) ||
        art.faq.some((f) => f.question.toLowerCase().includes(searchQuery.toLowerCase()));

      return matchesSearch;
    });
  }, [searchQuery]);

  // Фильтрация ранбуков
  const filteredChapters = useMemo(() => {
    return chapters.filter((c) => {
      const matchesSearch =
        searchQuery.trim() === '' ||
        c.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        c.summary.toLowerCase().includes(searchQuery.toLowerCase()) ||
        c.keywords.some((k) => k.toLowerCase().includes(searchQuery.toLowerCase()));

      const matchesLevel =
        selectedLevel === 'all' ||
        (selectedLevel === 'trainers' && c.hasTrainer) ||
        c.level === selectedLevel;

      return matchesSearch && matchesLevel;
    });
  }, [chapters, searchQuery, selectedLevel]);

  const activeFunctionalArticle: FunctionalGuideArticle = useMemo(() => {
    return (
      FUNCTIONAL_KB_DATA.find((a) => a.id === activeChapterId) ||
      FUNCTIONAL_KB_DATA[0]
    );
  }, [activeChapterId]);

  const activeChapter = useMemo(() => {
    return chapters.find((c) => c.id === activeChapterId) || chapters[0];
  }, [chapters, activeChapterId]);

  const currentRunbook: RunbookData | null = useMemo(() => {
    return RUNBOOKS_DATA[activeChapter.id] || null;
  }, [activeChapter.id]);

  const currentTrainer = useMemo(() => {
    return TRAINERS_DATA[activeChapter.id] || null;
  }, [activeChapter.id]);

  // Сброс состояния тренажера при переключении статей
  useEffect(() => {
    setTrainerStepIndex(0);
    setSelectedOption(null);
    setHasAppliedRemediation(false);
  }, [activeChapterId]);

  return (
    <div className="space-y-6 animate-fade-in pb-16 max-w-[1600px] mx-auto">
      {/* 1. Верхний информационный блок и глобальный поиск */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-card/60 backdrop-blur-xl border border-border/80 p-5 rounded-2xl shadow-sm">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-primary/10 rounded-xl text-primary border border-primary/20">
            <BookOpen className="size-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-black text-foreground">
                Инженерная & Продуктовая База Знаний Heew CRM
              </h1>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-primary/10 text-primary border border-primary/20">
                18 Доменов • 23 Ранбука • Zero-Emoji Standard
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Единый операционный портал службы поддержки L1/L2/L3: руководство по функционалу клиники, бизнес-инварианты, диагностика по Loki и ликвидация аварий.
            </p>
          </div>
        </div>

        {/* Быстрый поиск */}
        <div className="relative w-full md:w-80">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Поиск по функции, роли, ошибке или API..."
            className="pl-9 bg-background/50 h-10 text-xs rounded-xl"
          />
        </div>
      </div>

      {/* 2. Верхний переключатель глобальных режимов */}
      <div className="flex flex-wrap items-center gap-2 p-1.5 bg-muted/40 border border-border/70 rounded-2xl">
        <button
          onClick={() => {
            setActiveMainTab('functional');
            setActiveChapterId('kb-reception');
          }}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all ${
            activeMainTab === 'functional'
              ? 'bg-card text-foreground shadow-sm border border-border/80 text-primary'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <Sparkles className="size-4" />
          <span>Функционал CRM (База Знаний для саппорта)</span>
          <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-primary/10 text-primary">
            {FUNCTIONAL_KB_DATA.length} модулей
          </span>
        </button>

        <button
          onClick={() => {
            setActiveMainTab('runbooks');
            setActiveChapterId('runbook-5xx');
          }}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all ${
            activeMainTab === 'runbooks'
              ? 'bg-card text-foreground shadow-sm border border-border/80 text-rose-500'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <AlertTriangle className="size-4" />
          <span>Аварии & Ранбуки (Incident Response)</span>
          <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-rose-500/10 text-rose-500">
            23 ранбука
          </span>
        </button>

        <button
          onClick={() => {
            setActiveMainTab('architecture');
            setActiveChapterId('topology');
          }}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all ${
            activeMainTab === 'architecture'
              ? 'bg-card text-foreground shadow-sm border border-border/80 text-foreground'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <Server className="size-4" />
          <span>Архитектура, Логи Loki & Сдача Смены</span>
        </button>
      </div>

      {/* 3. Двухколоночный лейаут */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Левая колонка: Каталог статей выбранного режима (4 из 12 колонок) */}
        <div className="lg:col-span-4 space-y-3">
          {/* Режим 1: Каталог модулей функциональной базы знаний */}
          {activeMainTab === 'functional' && (
            <div className="space-y-2 max-h-[calc(100vh-250px)] overflow-y-auto pr-1">
              {filteredFunctionalArticles.map((article) => {
                const isActive = activeChapterId === article.id;
                return (
                  <button
                    key={article.id}
                    onClick={() => setActiveChapterId(article.id)}
                    className={`w-full text-left p-3.5 rounded-xl border transition-all flex items-start gap-3 relative overflow-hidden ${
                      isActive
                        ? 'bg-card border-primary shadow-md ring-1 ring-primary/20'
                        : 'bg-card/60 hover:bg-card border-border/70 hover:border-border'
                    }`}
                  >
                    <div
                      className={`p-2 rounded-lg shrink-0 mt-0.5 ${
                        isActive ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'
                      }`}
                    >
                      <Sparkles className="size-4" />
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <span className="text-[9px] font-mono font-bold uppercase px-1.5 py-0.5 rounded bg-muted text-muted-foreground border border-border/60">
                          {article.categoryLabel}
                        </span>
                        <span className="text-[9px] font-mono text-muted-foreground">
                          #{article.number}
                        </span>
                      </div>

                      <h3
                        className={`text-xs font-bold truncate ${
                          isActive ? 'text-primary' : 'text-foreground'
                        }`}
                      >
                        {article.title}
                      </h3>
                      <p className="text-[11px] text-muted-foreground line-clamp-2 mt-0.5">
                        {article.summary}
                      </p>

                      <div className="flex flex-wrap gap-1 mt-2">
                        {article.roles.map((r, idx) => (
                          <span
                            key={idx}
                            className="text-[9px] px-1.5 py-0.2 rounded bg-muted/50 text-muted-foreground font-mono"
                          >
                            {r}
                          </span>
                        ))}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Режим 2 & 3: Каталог ранбуков и архитектурных статей */}
          {(activeMainTab === 'runbooks' || activeMainTab === 'architecture') && (
            <div className="space-y-3">
              {/* Фильтры уровней саппорта */}
              {activeMainTab === 'runbooks' && (
                <div className="flex flex-wrap gap-1.5 p-1.5 bg-muted/30 border border-border/60 rounded-xl">
                  <button
                    onClick={() => setSelectedLevel('all')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                      selectedLevel === 'all'
                        ? 'bg-card text-foreground shadow-sm border border-border/80'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    Все ({chapters.filter((c) => c.category === 'runbooks' || c.category === 'clinical' || c.category === 'data').length})
                  </button>
                  <button
                    onClick={() => setSelectedLevel('l1')}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                      selectedLevel === 'l1'
                        ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    L1 Helpdesk
                  </button>
                  <button
                    onClick={() => setSelectedLevel('l2')}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                      selectedLevel === 'l2'
                        ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    L2 Tech
                  </button>
                  <button
                    onClick={() => setSelectedLevel('l3')}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                      selectedLevel === 'l3'
                        ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    L3 SRE
                  </button>
                  <button
                    onClick={() => setSelectedLevel('trainers')}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors flex items-center gap-1 ${
                      selectedLevel === 'trainers'
                        ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <PlayCircle className="size-3" />
                    Тренажеры ({chapters.filter((c) => c.hasTrainer).length})
                  </button>
                </div>
              )}

              {/* Список статей */}
              <div className="space-y-2 max-h-[calc(100vh-250px)] overflow-y-auto pr-1">
                {filteredChapters
                  .filter((c) =>
                    activeMainTab === 'architecture'
                      ? c.category === 'architecture' || c.category === 'logs' || c.category === 'handover'
                      : c.category !== 'architecture' && c.category !== 'logs' && c.category !== 'handover'
                  )
                  .map((chapter) => {
                    const Icon = chapter.icon;
                    const isActive = activeChapterId === chapter.id;
                    const completedSteps = (checklists[chapter.id] || []).filter(Boolean).length;

                    return (
                      <button
                        key={chapter.id}
                        data-chapter-id={chapter.id}
                        onClick={() => {
                          setActiveChapterId(chapter.id);
                          setViewMode('runbook');
                        }}
                        className={`w-full text-left p-3.5 rounded-xl border transition-all flex items-start gap-3 relative overflow-hidden ${
                          isActive
                            ? 'bg-card border-primary shadow-md ring-1 ring-primary/20'
                            : 'bg-card/60 hover:bg-card border-border/70 hover:border-border'
                        }`}
                      >
                        <div
                          className={`p-2 rounded-lg shrink-0 mt-0.5 ${
                            isActive ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'
                          }`}
                        >
                          <Icon className="size-4" />
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-1 mb-1">
                            <span
                              className={`text-[9px] font-mono font-bold uppercase px-1.5 py-0.5 rounded ${
                                chapter.level === 'l1'
                                  ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20'
                                  : chapter.level === 'l2'
                                  ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20'
                                  : 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20'
                              }`}
                            >
                              {chapter.levelLabel}
                            </span>
                            {chapter.hasTrainer && (
                              <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 flex items-center gap-0.5">
                                <PlayCircle className="size-2.5" />
                                Тренажер
                              </span>
                            )}
                          </div>

                          <h3
                            className={`text-xs font-bold truncate ${
                              isActive ? 'text-primary' : 'text-foreground'
                            }`}
                          >
                            {chapter.title}
                          </h3>
                          <p className="text-[11px] text-muted-foreground line-clamp-2 mt-0.5">
                            {chapter.summary}
                          </p>

                          {completedSteps > 0 && (
                            <div className="flex items-center gap-1 mt-2 text-[10px] text-emerald-600 dark:text-emerald-400 font-mono">
                              <CheckCircle2 className="size-3" />
                              <span>Чек-лист: {completedSteps} шагов выполнено</span>
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })}
              </div>
            </div>
          )}
        </div>

        {/* Правая колонка: Содержимое выбранного раздела (8 из 12 колонок) */}
        <div className="lg:col-span-8 space-y-5">
          {/* КОНТЕНТ 1: ФУНКЦИОНАЛЬНАЯ СТАТЬЯ БАЗЫ ЗНАНИЙ */}
          {activeMainTab === 'functional' && activeFunctionalArticle && (
            <Card className="border-border/80 shadow-sm bg-card rounded-2xl overflow-hidden animate-fade-in">
              <CardHeader className="border-b border-border/60 pb-4 bg-muted/10">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-primary/10 text-primary border border-primary/20">
                      {activeFunctionalArticle.categoryLabel}
                    </span>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-muted text-muted-foreground border border-border/60">
                      Модуль #{activeFunctionalArticle.number}
                    </span>
                    <div className="flex items-center gap-1 text-[11px] text-muted-foreground ml-auto">
                      <Users className="size-3.5 text-primary" />
                      <span>Роли: {activeFunctionalArticle.roles.join(', ')}</span>
                    </div>
                  </div>
                  <CardTitle className="text-base sm:text-lg font-black text-foreground pt-1 flex items-center gap-2">
                    <Sparkles className="size-5 text-primary" />
                    {activeFunctionalArticle.title}
                  </CardTitle>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {activeFunctionalArticle.summary}
                  </p>
                </div>
              </CardHeader>

              <CardContent className="p-6 space-y-6 text-xs text-foreground">
                {/* 1. Пользовательские сценарии (User Journeys) */}
                <div className="space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center gap-2">
                    <Compass className="size-4 text-primary" />
                    1. Пользовательские сценарии (User Journeys)
                  </h3>
                  <div className="space-y-3">
                    {activeFunctionalArticle.userJourneys.map((journey, jIdx) => (
                      <div key={jIdx} className="p-4 rounded-xl border border-border/80 bg-muted/20 space-y-2.5">
                        <div className="flex items-center gap-2">
                          <span className="size-5 rounded-full bg-primary/20 text-primary flex items-center justify-center font-mono font-bold text-[10px]">
                            {jIdx + 1}
                          </span>
                          <h4 className="text-xs font-bold text-foreground">{journey.title}</h4>
                        </div>
                        <p className="text-[11px] text-muted-foreground">{journey.description}</p>
                        <ol className="space-y-1.5 pl-6 list-decimal text-[11px] text-foreground leading-relaxed">
                          {journey.steps.map((step, sIdx) => (
                            <li key={sIdx}>{step}</li>
                          ))}
                        </ol>
                      </div>
                    ))}
                  </div>
                </div>

                {/* 2. Бизнес-логика, правила и инварианты */}
                <div className="space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center gap-2">
                    <ShieldCheck className="size-4 text-primary" />
                    2. Бизнес-правила & Защищенные инварианты
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {activeFunctionalArticle.businessRules.map((br, bIdx) => (
                      <div key={bIdx} className="p-3.5 rounded-xl border border-border/80 bg-card space-y-1">
                        <span className="font-bold text-xs text-foreground flex items-center gap-1.5">
                          <Info className="size-3.5 text-primary" />
                          {br.rule}
                        </span>
                        <p className="text-[11px] text-muted-foreground leading-relaxed">
                          {br.details}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                {/* 3. Жизненный цикл и статусы */}
                {activeFunctionalArticle.statusLifecycle && (
                  <div className="space-y-2.5 p-4 rounded-xl border border-border/80 bg-muted/10">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center gap-2">
                      <Activity className="size-4 text-primary" />
                      3. Жизненный цикл & Статусные переходы
                    </h3>
                    <div className="p-3 rounded-lg bg-slate-950 text-emerald-400 font-mono text-xs border border-border/60 flex items-center justify-between">
                      <code>{activeFunctionalArticle.statusLifecycle.diagram}</code>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      {activeFunctionalArticle.statusLifecycle.description}
                    </p>
                  </div>
                )}

                {/* 4. Права доступа, БД и API */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Требуемые права */}
                  <div className="p-4 rounded-xl border border-border/80 bg-card space-y-2.5">
                    <h4 className="text-xs font-bold text-foreground flex items-center gap-2">
                      <Lock className="size-3.5 text-primary" />
                      Требуемые права доступа (Permissions)
                    </h4>
                    <div className="space-y-1.5">
                      {activeFunctionalArticle.permissions.map((perm, pIdx) => (
                        <div key={pIdx} className="text-[11px] flex items-start gap-2">
                          <code className="px-1.5 py-0.5 rounded bg-muted text-primary font-mono text-[10px] shrink-0">
                            {perm.code}
                          </code>
                          <span className="text-muted-foreground">{perm.description}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Таблицы БД и эндпоинты */}
                  <div className="p-4 rounded-xl border border-border/80 bg-card space-y-2.5">
                    <h4 className="text-xs font-bold text-foreground flex items-center gap-2">
                      <Table className="size-3.5 text-primary" />
                      Таблицы базы данных & API
                    </h4>
                    <div className="space-y-1.5 text-[11px]">
                      {activeFunctionalArticle.dbTables.map((t, tIdx) => (
                        <div key={tIdx} className="flex items-center justify-between">
                          <code className="font-mono text-emerald-600 dark:text-emerald-400">{t.table}</code>
                          <span className="text-muted-foreground text-[10px]">{t.description}</span>
                        </div>
                      ))}
                      <div className="pt-2 border-t border-border/60 space-y-1">
                        {activeFunctionalArticle.apiEndpoints.map((ep, epIdx) => (
                          <div key={epIdx} className="flex items-center gap-1.5 font-mono text-[10px]">
                            <span className="text-primary font-bold">{ep.method}</span>
                            <span className="text-foreground">{ep.path}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                {/* 5. Частые вопросы техподдержки (FAQ) */}
                <div className="space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center gap-2">
                    <HelpCircle className="size-4 text-primary" />
                    5. Частые вопросы клиник & Ответы саппорта (FAQ)
                  </h3>
                  <div className="space-y-2.5">
                    {activeFunctionalArticle.faq.map((item, fIdx) => (
                      <div key={fIdx} className="p-3.5 rounded-xl border border-border/80 bg-muted/20 space-y-1.5">
                        <p className="font-bold text-xs text-foreground">
                          В: {item.question}
                        </p>
                        <p className="text-[11px] text-muted-foreground leading-relaxed pl-3 border-l-2 border-primary/40">
                          О: {item.answer}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          {/* КОНТЕНТ 2 & 3: РАНБУКИ, АРХИТЕКТУРА И ТРЕНАЖЕРЫ */}
          {activeMainTab !== 'functional' && (
            <Card className="border-border/80 shadow-sm bg-card rounded-2xl overflow-hidden">
              <CardHeader className="border-b border-border/60 pb-4 bg-muted/10">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded ${
                          activeChapter.level === 'l1'
                            ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20'
                            : activeChapter.level === 'l2'
                            ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20'
                            : 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20'
                        }`}
                      >
                        {activeChapter.levelLabel}
                      </span>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-muted text-muted-foreground border border-border/60">
                        Норматив MTTA: {activeChapter.mtta}
                      </span>
                      <span
                        className={`text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded ${
                          activeChapter.risk === 'critical'
                            ? 'bg-rose-500/10 text-rose-600 border border-rose-500/20'
                            : activeChapter.risk === 'medium'
                            ? 'bg-amber-500/10 text-amber-600 border border-amber-500/20'
                            : 'bg-blue-500/10 text-blue-600 border border-blue-500/20'
                        }`}
                      >
                        Риск: {activeChapter.risk}
                      </span>
                    </div>
                    <CardTitle className="text-base sm:text-lg font-black text-foreground pt-1">
                      {activeChapter.title}
                    </CardTitle>
                  </div>

                  {/* Переключатель режима (Регламент / Тренажер) */}
                  {activeChapter.hasTrainer && (
                    <div className="flex items-center gap-1 p-1 bg-muted/40 border border-border/60 rounded-xl shrink-0 self-start">
                      <button
                        onClick={() => setViewMode('runbook')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                          viewMode === 'runbook'
                            ? 'bg-card text-foreground shadow-sm border border-border/80'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        Регламент
                      </button>
                      <button
                        onClick={() => setViewMode('trainer')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                          viewMode === 'trainer'
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 shadow-sm border border-emerald-500/30'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        <PlayCircle className="size-3.5" />
                        Интерактивный Тренажер
                      </button>
                    </div>
                  )}
                </div>
              </CardHeader>

              <CardContent className="p-6 space-y-6">
                {/* РЕЖИМ 1: ИНТЕРАКТИВНЫЙ ТРЕНАЖЕР */}
                {viewMode === 'trainer' && currentTrainer ? (
                  <div className="space-y-6 animate-fade-in">
                    <div className="p-4 rounded-xl border border-emerald-500/30 bg-emerald-500/5 space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-emerald-500/20 text-emerald-600 dark:text-emerald-400">
                            [РЕЖИМ_ОБУЧЕНИЯ]
                          </span>
                          <h4 className="text-xs font-bold text-foreground">{currentTrainer.title}</h4>
                        </div>
                        <span className="text-[11px] font-mono text-muted-foreground flex items-center gap-1">
                          <Clock className="size-3" />
                          SLA Регламент: {currentTrainer.slaMinutes} минут
                        </span>
                      </div>

                      <p className="text-xs text-muted-foreground leading-relaxed">
                        {currentTrainer.scenario}
                      </p>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-[11px] font-mono bg-background/50 p-2.5 rounded-lg border border-border/60">
                        <div>
                          <span className="text-muted-foreground">Клиника:</span>{' '}
                          <span className="font-bold text-foreground">{currentTrainer.clientContext.clinic}</span>
                        </div>
                        <div>
                          <span className="text-muted-foreground">Филиал:</span>{' '}
                          <span className="font-bold text-foreground">{currentTrainer.clientContext.branch}</span>
                        </div>
                        <div>
                          <span className="text-muted-foreground">Заявитель:</span>{' '}
                          <span className="font-bold text-foreground">{currentTrainer.clientContext.user}</span>
                        </div>
                        <div>
                          <span className="text-muted-foreground">Симптом:</span>{' '}
                          <span className="font-bold text-rose-500">{currentTrainer.clientContext.symptom}</span>
                        </div>
                      </div>
                    </div>

                    {/* Окно вывода логов симуляции */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-bold text-muted-foreground">
                        <span className="flex items-center gap-1.5">
                          <Terminal className="size-3.5 text-primary" />
                          Снимок логов инцидента (Grafana Loki Sandbox)
                        </span>
                      </div>
                      <pre className="p-3.5 rounded-xl bg-slate-950 text-slate-100 border border-border/80 font-mono text-[11px] overflow-x-auto leading-relaxed">
                        {currentTrainer.mockLog}
                      </pre>
                    </div>

                    {/* Вопрос тренажера */}
                    {currentTrainer.steps[trainerStepIndex] && (
                      <div className="space-y-3 p-4 rounded-xl border border-border/80 bg-muted/20">
                        <h4 className="text-xs font-bold text-foreground flex items-center gap-2">
                          <HelpCircle className="size-4 text-primary" />
                          {currentTrainer.steps[trainerStepIndex].question}
                        </h4>

                        <div className="space-y-2 pt-1">
                          {currentTrainer.steps[trainerStepIndex].options.map((option, optIdx) => {
                            const isSelected = selectedOption === optIdx;
                            return (
                              <button
                                key={optIdx}
                                onClick={() => setSelectedOption(optIdx)}
                                className={`w-full text-left p-3 rounded-lg border text-xs transition-all ${
                                  isSelected
                                    ? option.isCorrect
                                      ? 'bg-emerald-500/10 border-emerald-500 text-foreground font-bold'
                                      : 'bg-rose-500/10 border-rose-500 text-foreground'
                                    : 'bg-background hover:bg-muted/40 border-border/70 text-muted-foreground'
                                }`}
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <span>{option.text}</span>
                                  {isSelected && (
                                    <span
                                      className={`text-[10px] font-mono px-1.5 py-0.5 rounded shrink-0 ${
                                        option.isCorrect
                                          ? 'bg-emerald-500/20 text-emerald-600'
                                          : 'bg-rose-500/20 text-rose-600'
                                      }`}
                                    >
                                      {option.isCorrect ? '[ПРАВИЛЬНО]' : '[НЕВЕРНО]'}
                                    </span>
                                  )}
                                </div>

                                {isSelected && (
                                  <p className="text-[11px] mt-2 pt-2 border-t border-border/40 text-muted-foreground font-normal">
                                    {option.explanation}
                                  </p>
                                )}
                              </button>
                            );
                          })}
                        </div>

                        {/* Кнопка следующего шага */}
                        {selectedOption !== null && (
                          <div className="flex justify-end pt-2">
                            {trainerStepIndex < currentTrainer.steps.length - 1 ? (
                              <Button
                                size="sm"
                                onClick={() => {
                                  setTrainerStepIndex((prev) => prev + 1);
                                  setSelectedOption(null);
                                }}
                                className="text-xs font-bold"
                              >
                                Следующий вопрос
                                <ChevronRight className="size-3.5 ml-1" />
                              </Button>
                            ) : (
                              <div className="w-full space-y-3">
                                <div className="p-3.5 rounded-xl bg-card border border-primary/30 flex items-center justify-between">
                                  <div className="space-y-0.5">
                                    <span className="text-xs font-bold text-foreground">
                                      Практическое исправление:
                                    </span>
                                    <p className="text-[11px] text-muted-foreground">
                                      {currentTrainer.remediationAction}
                                    </p>
                                  </div>
                                  <Button
                                    size="sm"
                                    disabled={hasAppliedRemediation}
                                    onClick={() => {
                                      setHasAppliedRemediation(true);
                                      toast.success(currentTrainer.remediationSuccessMsg);
                                    }}
                                    className="text-xs font-bold"
                                  >
                                    {hasAppliedRemediation ? 'Исправление применено' : 'Применить (Симуляция)'}
                                  </Button>
                                </div>

                                {hasAppliedRemediation && (
                                  <div className="p-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 space-y-3">
                                    <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 font-bold text-xs">
                                      <CheckCircle2 className="size-4" />
                                      <span>[ТРЕНИРОВКА_ЗАВЕРШЕНА] Инцидент успешно ликвидирован!</span>
                                    </div>
                                    <p className="text-xs text-muted-foreground">
                                      Рекомендуемый скрипт ответа заявителю:
                                    </p>
                                    <div className="p-3 rounded-lg bg-background border border-border/80 text-xs text-foreground">
                                      {currentTrainer.recommendedScript}
                                    </div>
                                    <div className="flex justify-between items-center pt-1">
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        onClick={() => {
                                          setTrainerStepIndex(0);
                                          setSelectedOption(null);
                                          setHasAppliedRemediation(false);
                                        }}
                                        className="text-xs font-bold"
                                      >
                                        <RotateCcw className="size-3.5 mr-1" />
                                        Пройти заново
                                      </Button>
                                      <Button
                                        size="sm"
                                        onClick={() => copyToClipboard(currentTrainer.recommendedScript, 'Скрипт клиенту')}
                                        className="text-xs font-bold"
                                      >
                                        <Copy className="size-3.5 mr-1" />
                                        Скопировать скрипт клиенту
                                      </Button>
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  /* РЕЖИМ 2: ПОЛНЫЙ БОЕВОЙ РЕГЛАМЕНТ ПО ГЛАВАМ */
                  <div className="space-y-6 animate-fade-in text-xs leading-relaxed text-foreground">
                    {/* РАЗДЕЛ: СЕРВЕРНАЯ АРХИТЕКТУРА И МАТРИЦА ДОСТУПА */}
                    {activeChapter.id === 'topology' && (
                      <div className="space-y-6">
                        <div>
                          <h3 className="text-sm font-black text-foreground mb-3 flex items-center gap-2">
                            <Server className="size-4 text-primary" />
                            1.1. Сервисы платформы и контрольные панели
                          </h3>
                          <div className="overflow-x-auto rounded-xl border border-border/70 bg-card">
                            <table className="w-full text-left border-collapse text-xs">
                              <thead className="bg-muted/50 font-mono text-[11px] text-muted-foreground border-b border-border/70">
                                <tr>
                                  <th className="p-3">Сервис</th>
                                  <th className="p-3">Точка входа / Интерфейс</th>
                                  <th className="p-3">Назначение для техподдержки</th>
                                  <th className="p-3">Контрольные индикаторы</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-border/60">
                                <tr className="hover:bg-muted/20">
                                  <td className="p-3 font-bold text-foreground">Backoffice Super Admin</td>
                                  <td className="p-3 font-mono text-primary font-bold">https://crm.heew.ru/backoffice2</td>
                                  <td className="p-3 text-muted-foreground">Панель оператора: клиники, инциденты, здоровье БД, воркеры, аудит</td>
                                  <td className="p-3 font-mono text-emerald-600 dark:text-emerald-400 font-bold">Активные инциденты, статус БД, очереди DLQ</td>
                                </tr>
                                <tr className="hover:bg-muted/20">
                                  <td className="p-3 font-bold text-foreground">Grafana Monitoring</td>
                                  <td className="p-3 font-mono text-primary font-bold">https://grafana.heew.ru (или :3002)</td>
                                  <td className="p-3 text-muted-foreground">Единое окно метрик: Golden Signals, задержки API, дашборды, Loki</td>
                                  <td className="p-3 font-mono text-emerald-600 dark:text-emerald-400 font-bold">5xx Error Rate, P95/P99 Latency, CPU, RAM</td>
                                </tr>
                                <tr className="hover:bg-muted/20">
                                  <td className="p-3 font-bold text-foreground">Loki Log Engine</td>
                                  <td className="p-3 font-mono text-primary font-bold">Вкладка Explore в Grafana</td>
                                  <td className="p-3 text-muted-foreground">Полнотекстовый поиск и фильтрация JSON-логов по клиникам и трассировкам</td>
                                  <td className="p-3 font-mono text-emerald-600 dark:text-emerald-400 font-bold">Стек-трейсы, Correlation ID, ошибки ККТ</td>
                                </tr>
                                <tr className="hover:bg-muted/20">
                                  <td className="p-3 font-bold text-foreground">Prometheus TSDB</td>
                                  <td className="p-3 font-mono text-primary font-bold">https://prometheus.heew.ru (VPN/Internal)</td>
                                  <td className="p-3 text-muted-foreground">Сбор метрик с сервера (/metrics) с интервалом 10 секунд</td>
                                  <td className="p-3 font-mono text-emerald-600 dark:text-emerald-400 font-bold">Доступность скрапера, системные счетчики</td>
                                </tr>
                                <tr className="hover:bg-muted/20">
                                  <td className="p-3 font-bold text-foreground">Redis Server</td>
                                  <td className="p-3 font-mono text-primary font-bold">Внутренний порт :6379 (защищен паролем)</td>
                                  <td className="p-3 text-muted-foreground">L1 кэш, очереди исходящих вебхуков, распределенные замки касс</td>
                                  <td className="p-3 font-mono text-emerald-600 dark:text-emerald-400 font-bold">Ключи lock:*, размер очереди queue:webhooks_dlq</td>
                                </tr>
                                <tr className="hover:bg-muted/20">
                                  <td className="p-3 font-bold text-foreground">Node.js API Cluster</td>
                                  <td className="p-3 font-mono text-primary font-bold">https://crm.heew.ru/api</td>
                                  <td className="p-3 text-muted-foreground">Боевое ядро бэкенда под управлением супервизора процессов PM2</td>
                                  <td className="p-3 font-mono text-emerald-600 dark:text-emerald-400 font-bold">Статус процессов online, время аптайма</td>
                                </tr>
                              </tbody>
                            </table>
                          </div>
                        </div>

                        <div className="space-y-3">
                          <h3 className="text-sm font-black text-foreground mb-3 flex items-center gap-2">
                            <Layers className="size-4 text-primary" />
                            1.2. Матрица уровней доступа и полномочий саппорта
                          </h3>

                          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                            <div className="p-4 rounded-xl border border-blue-500/30 bg-blue-500/5 space-y-2">
                              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-blue-500/20 text-blue-600 dark:text-blue-400">
                                L1 SUPPORT (Первая линия)
                              </span>
                              <p className="text-xs text-foreground font-bold">Операторы обращений и чата поддержки</p>
                              <ul className="text-[11px] text-muted-foreground space-y-1.5 list-disc list-inside">
                                <li>Прием обращений от клиник, первичный сбор симптомов (клиника / чек / баг).</li>
                                <li>Поиск и фильтрация логов в Grafana Loki по ID клиники (clinic_id).</li>
                                <li>Консультация по штатному функционалу Heew CRM и типовым сценариям.</li>
                                <li>Проверка статусов отправки SMS-сообщений и доставок вебхуков.</li>
                                <li className="text-rose-500 font-bold">Запрещено: мутировать базу данных, применять Kill-Switch, менять тарифы.</li>
                              </ul>
                            </div>

                            <div className="p-4 rounded-xl border border-amber-500/30 bg-amber-500/5 space-y-2">
                              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-amber-500/20 text-amber-600 dark:text-amber-400">
                                L2 SUPPORT (Вторая линия)
                              </span>
                              <p className="text-xs text-foreground font-bold">Инженеры технической поддержки</p>
                              <ul className="text-[11px] text-muted-foreground space-y-1.5 list-disc list-inside">
                                <li>Вход в аккаунт клиники через Режим Имперсонации для воспроизведения бага.</li>
                                <li>Начисление аварийных пакетов AI-кредитов при исчерпании квот (до 5000).</li>
                                <li>Сброс зависших кассовых мьютексов (Redis Lock) при блокировках смен.</li>
                                <li>Запуск безопасного сброса журнала WAL (TRUNCATE Checkpoint) базы данных.</li>
                                <li>Запуск повторной доставки сбойных вебхуков из Dead Letter Queue (DLQ).</li>
                              </ul>
                            </div>

                            <div className="p-4 rounded-xl border border-rose-500/30 bg-rose-500/5 space-y-2">
                              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-rose-500/20 text-rose-600 dark:text-rose-400">
                                L3 / ON-CALL SRE (Дежурный инженер)
                              </span>
                              <p className="text-xs text-foreground font-bold">Разработчик платформы / SRE</p>
                              <ul className="text-[11px] text-muted-foreground space-y-1.5 list-disc list-inside">
                                <li>Круглосуточное реагирование на алерты [CRITICAL] в Loop.ru и Ntfy.</li>
                                <li>Мгновенное применение Фазы 1 (Targeted Mitigation / Kill-Switch).</li>
                                <li>Управление процессами на сервере через PM2 (`pm2 reload crm-backend`).</li>
                                <li>Выполнение безопасной санации битых внешних ключей (1-Click Safe FK).</li>
                                <li>Экстренная блокировка учетных записей и изоляция скомпрометированных баз.</li>
                                <li>Создание задач постмортема в таск-трекере WEEEK (Колонка 5).</li>
                              </ul>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* РАЗДЕЛ: ДИАГНОСТИКА ПО ЛОГАМ В GRAFANA LOKI */}
                    {activeChapter.id === 'loki-playbook' && (
                      <div className="space-y-6">
                        <div className="p-4 rounded-xl border border-border/80 bg-muted/20 space-y-2.5">
                          <h3 className="text-sm font-black text-foreground flex items-center gap-2">
                            <Terminal className="size-4 text-primary" />
                            2.1. Порядок работы с консолью Grafana Explore
                          </h3>
                          <ol className="text-xs text-muted-foreground space-y-1.5 list-decimal list-inside leading-relaxed">
                            <li>Авторизоваться в Grafana по адресу <a href="https://grafana.heew.ru" target="_blank" rel="noreferrer" className="text-primary font-mono underline font-bold">https://grafana.heew.ru</a> через кнопку Heew CRM SSO.</li>
                            <li>В левом боковом меню перейти в раздел <strong>«Explore»</strong> (иконка компаса).</li>
                            <li>В верхнем выпадающем списке выбора источника (Data Source) выбрать <strong>«Loki»</strong>.</li>
                            <li>Выставить временной интервал:
                              <span className="block pl-4 text-[11px] text-foreground font-mono mt-0.5">• Обращение прямо сейчас: «Last 15 minutes» или «Last 30 minutes».</span>
                              <span className="block pl-4 text-[11px] text-foreground font-mono">• Клиент указывает точное время: «Custom time range» (время инцидента ±15 минут).</span>
                            </li>
                            <li>Вставить соответствующий LogQL-запрос в поле редактора и нажать <strong>«Run query»</strong> (Shift + Enter).</li>
                            <li>Для наблюдения за входящими логами в реальном времени нажать кнопку <strong>«Live»</strong>.</li>
                          </ol>
                        </div>

                        <div className="space-y-4">
                          <h3 className="text-sm font-black text-foreground">
                            2.2. Разбор рабочих LogQL-запросов и действия оператора
                          </h3>

                          {/* ЗАПРОС 1 */}
                          <div className="p-4 rounded-xl border border-border/80 bg-card space-y-3">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-bold text-foreground">ЗАПРОС 1: Поиск всех серверных ошибок (HTTP 5xx) и исключений</span>
                              <button
                                onClick={() => copyToClipboard('{app="heew-crm"} |~ "status=5.." or {app="heew-crm"} |= "FATAL"', 'LogQL 5xx')}
                                className="text-primary hover:underline flex items-center gap-1 text-[11px] font-bold"
                              >
                                <Copy className="size-3" /> Копировать LogQL
                              </button>
                            </div>
                            <pre className="p-3 rounded-lg bg-slate-950 text-emerald-400 font-mono text-[11px] overflow-x-auto border border-border/60">
                              {`{app="heew-crm"} |~ "status=5.." or {app="heew-crm"} |= "FATAL"`}
                            </pre>
                            <div className="text-xs text-muted-foreground space-y-1.5">
                              <p><strong className="text-foreground">Как читать результат:</strong> Найти поле <code className="bg-muted px-1 py-0.5 rounded text-foreground font-mono">http.path</code> (маршрут сбоя), поле <code className="bg-muted px-1 py-0.5 rounded text-foreground font-mono">error</code> / <code className="bg-muted px-1 py-0.5 rounded text-foreground font-mono">stack</code> и <code className="bg-muted px-1 py-0.5 rounded text-foreground font-mono">clinic_id</code>.</p>
                              <p><strong className="text-foreground">Что делать оператору:</strong></p>
                              <ul className="list-disc list-inside space-y-1 pl-2">
                                <li>Если в ошибке указано <code className="text-rose-500 font-bold font-mono">SQLITE_BUSY</code> ➔ применить Runbook #2 (сброс WAL Checkpoint).</li>
                                <li>Если ошибка связана с парсингом формул ➔ применить Runbook #7 (No-Code Kill-Switch).</li>
                                <li>Если непредвиденная ошибка (TypeError, UnhandledPromise) ➔ скопировать correlation_id и стек, создать задачу в WEEEK на разработчиков.</li>
                              </ul>
                            </div>
                          </div>

                          {/* ЗАПРОС 2 */}
                          <div className="p-4 rounded-xl border border-border/80 bg-card space-y-3">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-bold text-foreground">ЗАПРОС 2: Полная изоляция действий конкретной клиники по ID</span>
                              <button
                                onClick={() => copyToClipboard('{app="heew-crm"} | json | clinic_id = 12', 'LogQL clinic_id')}
                                className="text-primary hover:underline flex items-center gap-1 text-[11px] font-bold"
                              >
                                <Copy className="size-3" /> Копировать LogQL
                              </button>
                            </div>
                            <pre className="p-3 rounded-lg bg-slate-950 text-emerald-400 font-mono text-[11px] overflow-x-auto border border-border/60">
                              {`{app="heew-crm"} | json | clinic_id = 12`}
                            </pre>
                          </div>

                          {/* ЗАПРОС 3 */}
                          <div className="p-4 rounded-xl border border-border/80 bg-card space-y-3">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-bold text-foreground">ЗАПРОС 3: Поиск медленных запросов к серверу и БД (&gt; 1000 мс)</span>
                              <button
                                onClick={() => copyToClipboard('{app="heew-crm"} | json | duration_ms > 1000', 'LogQL slow_requests')}
                                className="text-primary hover:underline flex items-center gap-1 text-[11px] font-bold"
                              >
                                <Copy className="size-3" /> Копировать LogQL
                              </button>
                            </div>
                            <pre className="p-3 rounded-lg bg-slate-950 text-emerald-400 font-mono text-[11px] overflow-x-auto border border-border/60">
                              {`{app="heew-crm"} | json | duration_ms > 1000`}
                            </pre>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* РАНБУКИ #1 - #23 */}
                    {currentRunbook && (
                      <div className="space-y-6">
                        {/* Скрипт ответа клиенту */}
                        <div className="p-4 rounded-xl border border-primary/30 bg-primary/5 space-y-2.5">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-primary flex items-center gap-1.5">
                              <MessageSquare className="size-4" />
                              3. Скрипт ответа клиенту (1-Click Copy)
                            </span>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => copyToClipboard(currentRunbook.clientScript, 'Скрипт клиенту')}
                              className="h-7 text-xs font-bold text-primary hover:bg-primary/10"
                            >
                              <Copy className="size-3 mr-1" />
                              Скопировать текст
                            </Button>
                          </div>
                          <div className="p-3 rounded-lg bg-card border border-border/80 text-foreground font-medium leading-relaxed">
                            «{currentRunbook.clientScript}»
                          </div>
                        </div>

                        {/* 1. Где проверять на сервере */}
                        <div className="p-4 rounded-xl border border-border/80 bg-card space-y-3">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center gap-2">
                            <Compass className="size-4 text-primary" />
                            1. Где проверять на сервере
                          </h3>
                          <div className="space-y-2 text-xs text-muted-foreground">
                            {currentRunbook.whereToCheck.map((item, idx) => (
                              <div key={idx} className="space-y-1.5">
                                <p className="text-foreground">{item.text}</p>
                                {item.links && (
                                  <div className="flex flex-wrap gap-2 pt-1">
                                    {item.links.map((lnk, lIdx) => (
                                      <a
                                        key={lIdx}
                                        href={lnk.url}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="inline-flex items-center gap-1 text-[11px] font-mono text-primary hover:underline"
                                      >
                                        <ExternalLink className="size-3" />
                                        {lnk.label}
                                      </a>
                                    ))}
                                  </div>
                                )}
                                {item.actions && (
                                  <div className="flex flex-wrap gap-2 pt-1">
                                    {item.actions.map((act, aIdx) => (
                                      <a
                                        key={aIdx}
                                        href={act.url}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-muted/40 border border-border text-[11px] font-bold text-primary hover:bg-muted/70"
                                      >
                                        <ExternalLink className="size-3" />
                                        {act.label}
                                      </a>
                                    ))}
                                  </div>
                                )}
                                {item.commands && (
                                  <div className="space-y-1 pt-1">
                                    {item.commands.map((cmd, cIdx) => (
                                      <div key={cIdx} className="flex items-center justify-between bg-slate-950 p-2.5 rounded-lg border border-border/60 font-mono text-[11px] text-slate-100">
                                        <code>{cmd}</code>
                                        <button
                                          onClick={() => copyToClipboard(cmd, 'Команда')}
                                          className="text-primary hover:underline text-[10px] ml-2 flex items-center gap-1 font-sans"
                                        >
                                          <Copy className="size-2.5" /> Копировать
                                        </button>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>

                        {/* 2. Пошаговые действия оператора */}
                        <div className="p-4 rounded-xl border border-border/80 bg-card space-y-3">
                          <div className="flex items-center justify-between">
                            <h3 className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center gap-2">
                              <CheckCircle2 className="size-4 text-primary" />
                              2. Пошаговые действия оператора
                            </h3>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => resetChecklist(activeChapter.id, currentRunbook.steps.length)}
                              className="h-6 text-[11px] text-muted-foreground hover:text-foreground"
                            >
                              <RotateCcw className="size-3 mr-1" />
                              Сбросить отметки
                            </Button>
                          </div>

                          <div className="space-y-3">
                            {currentRunbook.steps.map((step, idx) => {
                              const isDone = checklists[activeChapter.id]?.[idx] || false;
                              return (
                                <div
                                  key={idx}
                                  className={`p-3 rounded-xl border transition-all ${
                                    isDone
                                      ? 'bg-emerald-500/10 border-emerald-500/30'
                                      : 'bg-muted/20 border-border/70 hover:border-border'
                                  }`}
                                >
                                  <label className="flex items-start gap-2.5 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={isDone}
                                      onChange={() => toggleChecklistItem(activeChapter.id, idx)}
                                      className="mt-0.5 rounded border-border text-primary focus:ring-primary size-4"
                                    />
                                    <div className="space-y-1 flex-1">
                                      <span className={`text-xs font-bold block ${isDone ? 'line-through text-muted-foreground' : 'text-foreground'}`}>
                                        {step.title}
                                      </span>
                                      <p className="text-xs text-muted-foreground leading-relaxed">
                                        {step.description}
                                      </p>
                                    </div>
                                  </label>

                                  {step.command && (
                                    <div className="mt-2.5 flex items-center justify-between bg-slate-950 p-2.5 rounded-lg border border-border/60 font-mono text-[11px] text-emerald-400">
                                      <code>{step.command}</code>
                                      <button
                                        onClick={() => copyToClipboard(step.command!, 'Команда')}
                                        className="text-primary hover:underline text-[10px] ml-2 flex items-center gap-1 font-sans font-bold"
                                      >
                                        <Copy className="size-2.5" /> Копировать
                                      </button>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>

                        {/* 4. Критерии эскалации */}
                        <div className="p-4 rounded-xl border border-rose-500/30 bg-rose-500/5 space-y-2">
                          <h4 className="text-xs font-bold text-rose-600 dark:text-rose-400 flex items-center gap-2">
                            <AlertCircle className="size-4" />
                            4. Критерии эскалации и интеграция с WEEEK
                          </h4>
                          <p className="text-xs text-foreground">
                            <strong>Условие:</strong> {currentRunbook.escalation.criteria}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            <strong>Действие:</strong> {currentRunbook.escalation.action}
                          </p>
                          <div className="text-[11px] font-mono text-primary font-bold pt-1">
                            ➔ {currentRunbook.escalation.weeekColumn}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* РАЗДЕЛ: РЕГЛАМЕНТ ДЕЖУРСТВА И СДАЧИ СМЕНЫ */}
                    {activeChapter.id === 'shift-handover' && (
                      <div className="space-y-6">
                        <div className="p-4 rounded-xl border border-rose-500/30 bg-rose-500/5 space-y-2">
                          <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-rose-500/20 text-rose-600 dark:text-rose-400">
                            [ОБЯЗАТЕЛЬНЫЙ СТАНДАРТ]
                          </span>
                          <h4 className="text-xs font-bold text-foreground">4.1. Стандарт Zero-Emoji</h4>
                          <p className="text-xs text-muted-foreground leading-relaxed">
                            Категорически запрещено использование смайликов и эмодзи в интерфейсе, чатах поддержки, служебных логах, алертах и баг-репортах. Разрешены исключительно строгие текстовые бейджи:
                            <code className="block mt-1 font-mono text-primary font-bold">
                              [CRITICAL], [WARNING], [INFO], [AUTO_HEALED], [RESOLVED_MANUAL], [MITIGATED], [ACTIVE].
                            </code>
                          </p>
                        </div>

                        <div className="space-y-3">
                          <h3 className="text-sm font-black text-foreground flex items-center gap-2">
                            <CheckSquare className="size-4 text-primary" />
                            4.2. Чек-лист сдачи смены дежурного инженера
                          </h3>

                          <div className="space-y-2.5 bg-muted/20 p-4 rounded-xl border border-border/60">
                            {[
                              '1. ПРОВЕРКА ИНЦИДЕНТОВ: В панели /backoffice2?tab=incidents отсутствуют незакрытые инциденты со статусом [ACTIVE].',
                              '2. СВЕРКА ДОСКИ WEEEK (Project ID: 1, Board ID: 1): Колонка 4 («1. Экстренные аварии [CRITICAL]») = ровно 0 задач; Колонка 5 («3. Очередь Постмортемов») содержит задачи по всем инцидентам смены с дедлайном (+3 дня).',
                              '3. СВЕРКА SLO В GRAFANA ЗА 24 ЧАСА: Error Rate 5xx < 0.1% (SLO > 99.9%); P95 Latency API < 200 мс; Размер SQLite WAL < 25 МБ.',
                              '4. ПРОВЕРКА ОЧЕРЕДЕЙ И ПРОЦЕССОВ: Очередь DLQ (LLEN queue:webhooks_dlq) = 0; Процессы PM2 crm-backend в статусе online без постоянных рестартов.',
                              '5. ПЕРЕДАЧА СМЕНЫ: Сформировать текстовую сводку и опубликовать в рабочий канал Loop.ru (#sre-duty-handover).',
                            ].map((itemText, idx) => {
                              const isDone = checklists['shift-handover']?.[idx] || false;
                              return (
                                <label
                                  key={idx}
                                  className={`flex items-start gap-3 p-2.5 rounded-lg cursor-pointer transition-colors ${
                                    isDone ? 'bg-emerald-500/10 text-foreground font-bold' : 'hover:bg-muted/40 text-muted-foreground'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={isDone}
                                    onChange={() => toggleChecklistItem('shift-handover', idx)}
                                    className="mt-0.5 rounded border-border text-primary focus:ring-primary size-4"
                                  />
                                  <span className={isDone ? 'line-through text-muted-foreground font-normal' : ''}>
                                    {itemText}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
};
