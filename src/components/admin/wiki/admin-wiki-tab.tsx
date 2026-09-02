import React, { useState, useMemo, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import {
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
  Check,
  ArrowLeft,
  ArrowRight,
  Filter,
} from 'lucide-react';
import { RUNBOOKS_DATA, type RunbookData } from './wiki-content';
import { FUNCTIONAL_KB_DATA } from './functional-kb';

interface UnifiedArticle {
  id: string;
  code: string;
  type: 'functional' | 'runbook' | 'architecture';
  number?: number | string;
  title: string;
  categoryGroup: 'clinical' | 'finances' | 'operations' | 'platform';
  categoryLabel: string;
  level: 'l1' | 'l2' | 'l3';
  levelLabel: string;
  icon: React.ElementType;
  risk: 'low' | 'medium' | 'critical';
  mtta?: string;
  summary: string;
  keywords: string[];
  roles?: string[];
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
  const [selectedArticleId, setSelectedArticleId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeFilterTab, setActiveFilterTab] = useState<'all' | 'functional' | 'runbooks' | 'trainers' | 'architecture'>('all');
  const [selectedLevel, setSelectedLevel] = useState<string>('all');
  const [viewMode, setViewMode] = useState<'runbook' | 'trainer'>('runbook');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [checklists, setChecklists] = useState<Record<string, boolean[]>>(() => {
    try {
      const saved = localStorage.getItem('heew_wiki_checklists');
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  const [trainerStepIndex, setTrainerStepIndex] = useState<number>(0);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [hasAppliedRemediation, setHasAppliedRemediation] = useState<boolean>(false);

  const saveChecklists = (newChecklists: Record<string, boolean[]>) => {
    setChecklists(newChecklists);
    try {
      localStorage.setItem('heew_wiki_checklists', JSON.stringify(newChecklists));
    } catch {
      // ignore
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

  const copyToClipboard = (text: string, label: string, key?: string) => {
    navigator.clipboard.writeText(text);
    if (key) {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    }
    toast.success(`Скопировано: ${label}`);
  };

  // =========================================================================
  // ЕДИНАЯ СТРУКТУРИРОВАННАЯ БАЗА ЗНАНИЙ С ПОСЛЕДОВАТЕЛЬНОЙ НУМЕРАЦИЕЙ 1.1 ... 4.18
  // =========================================================================
  const allArticles: UnifiedArticle[] = useMemo(() => {
    return [
      // -----------------------------------------------------------------------
      // РАЗДЕЛ 1: КЛИНИЧЕСКИЙ КОНТУР (1.1 - 1.14)
      // -----------------------------------------------------------------------
      {
        id: 'kb-clients-finances',
        code: '1.1',
        type: 'functional',
        number: 3,
        title: 'Клиенты, Владельцы & Профиль Семьи',
        categoryGroup: 'clinical',
        categoryLabel: 'Раздел 1: Клинический контур',
        level: 'l1',
        levelLabel: 'L1 / L2',
        icon: Users,
        risk: 'low',
        summary: 'Карточка клиента, мульти-владение питомцами, балансы счетов, история коммуникаций и семейные профили.',
        keywords: ['1.1', 'клиенты', 'владельцы', 'карточка клиента', 'профиль семьи', 'баланс'],
        roles: ['Администратор', 'Врач', 'Колл-центр'],
      },
      {
        id: 'kb-pets-anamnesis',
        code: '1.2',
        type: 'functional',
        number: 4,
        title: 'Питомцы, Паспорт & Клинический Анамнез',
        categoryGroup: 'clinical',
        categoryLabel: 'Раздел 1: Клинический контур',
        level: 'l1',
        levelLabel: 'L1 / L2',
        icon: Sparkles,
        risk: 'low',
        summary: 'Электронный паспорт животного, микрочипы, аллергии, хронические риски, вакцинальный статус и история смены владельца.',
        keywords: ['1.2', 'питомцы', 'паспорт', 'чип', 'аллергии', 'анамнез', 'пациент'],
        roles: ['Врач', 'Ассистент', 'Администратор'],
      },
      {
        id: 'kb-medical-records-soap',
        code: '1.3',
        type: 'functional',
        number: 5,
        title: 'Электронные Медкарты (SOAP) & Версионирование',
        categoryGroup: 'clinical',
        categoryLabel: 'Раздел 1: Клинический контур',
        level: 'l1',
        levelLabel: 'L1 / L2',
        icon: Stethoscope,
        risk: 'low',
        summary: 'Клинический редактор Tiptap, стандартизированный протокол SOAP, защита от фальсификаций и дополнения (Addenda).',
        keywords: ['1.3', 'soap', 'медкарта', 'протокол', 'тирпап', 'tiptap', 'addendum', 'подпись'],
        roles: ['Врач', 'Главврач'],
      },
      {
        id: 'kb-clinical-episodes-plans',
        code: '1.4',
        type: 'functional',
        number: 6,
        title: 'Клинические Эпизоды & Планы Лечения',
        categoryGroup: 'clinical',
        categoryLabel: 'Раздел 1: Клинический контур',
        level: 'l1',
        levelLabel: 'L1 / L2',
        icon: Activity,
        risk: 'low',
        summary: 'Объединение серии приемов, анализов и процедур в единый курс лечения (эпизод) с контролем динамики выздоровления.',
        keywords: ['1.4', 'эпизоды', 'план лечения', 'курс', 'динамика', 'хроника'],
        roles: ['Врач', 'Главврач'],
      },
      {
        id: 'kb-vaccinations-calendar',
        code: '1.5',
        type: 'functional',
        number: 11,
        title: 'Вакцинация & Календарь Профилактики',
        categoryGroup: 'clinical',
        categoryLabel: 'Раздел 1: Клинический контур',
        level: 'l1',
        levelLabel: 'L1 / L2',
        icon: Sparkles,
        risk: 'low',
        summary: 'Регистрация вакцин (бешенство, комплексные, лептоспироз), партий и серий препаратов, автоматический расчет даты ревакцинации.',
        keywords: ['1.5', 'вакцинация', 'бешенство', 'серии', 'партии', 'календарь', 'прививки'],
        roles: ['Врач', 'Ассистент', 'Администратор'],
      },
      {
        id: 'kb-laboratory-specimens',
        code: '1.6',
        type: 'functional',
        number: 8,
        title: 'Лабораторный Контур & Забор Проб',
        categoryGroup: 'clinical',
        categoryLabel: 'Раздел 1: Клинический контур',
        level: 'l1',
        levelLabel: 'L1 / L2',
        icon: FlaskConical,
        risk: 'low',
        summary: 'Журнал лабораторных исследований, печать штрихкодов 50 мм, видовые нормы референсов, Panic Alerts и верификация анализов.',
        keywords: ['1.6', 'лаборатория', 'биохимия', 'оак', 'штрихкоды', 'пробирки', 'panic alerts'],
        roles: ['Лаборант', 'Врач'],
      },
      {
        id: 'kb-surgery-anesthesia',
        code: '1.7',
        type: 'functional',
        number: 9,
        title: 'Хирургический Блок & Анестезия',
        categoryGroup: 'clinical',
        categoryLabel: 'Раздел 1: Клинический контур',
        level: 'l1',
        levelLabel: 'L1 / L2',
        icon: Scissors,
        risk: 'low',
        summary: 'Предоперационный чеклист безопасности, мониторинг витальных функций наркоза, учет партий остеосинтеза и протокол выписки.',
        keywords: ['1.7', 'хирургия', 'наркоз', 'анестезиология', 'импланты', 'операции'],
        roles: ['Хирург', 'Анестезиолог', 'Ассистент'],
      },
      {
        id: 'kb-inpatient-hospital',
        code: '1.8',
        type: 'functional',
        number: 10,
        title: 'Стационар (ОРИТ) & Лист Назначений',
        categoryGroup: 'clinical',
        categoryLabel: 'Раздел 1: Клинический контур',
        level: 'l1',
        levelLabel: 'L1 / L2',
        icon: Bed,
        risk: 'low',
        summary: 'Карта боксов и палат, суточный лист процедур по часам, мониторинг витальных функций, сдача смены и автоматическая тарификация.',
        keywords: ['1.8', 'стационар', 'орит', 'боксы', 'лист назначений', 'госпитализация', 'палаты'],
        roles: ['Врач ОРИТ', 'Ассистент стационара'],
      },
      {
        id: 'kb-encounter-orders',
        code: '1.9',
        type: 'functional',
        number: 7,
        title: 'Заказ-Наряды & Услуги Приема',
        categoryGroup: 'clinical',
        categoryLabel: 'Раздел 1: Клинический контур',
        level: 'l1',
        levelLabel: 'L1 / L2',
        icon: FileText,
        risk: 'low',
        summary: 'Привязка номенклатуры услуг, расходных материалов и медикаментов к приему врача с автоматическим расчетом стоимости.',
        keywords: ['1.9', 'заказ-наряд', 'услуги', 'номенклатура', 'прием врача', 'расходники'],
        roles: ['Администратор', 'Врач', 'Бухгалтер'],
      },
      {
        id: 'runbook-clinical-emr',
        code: '1.10',
        type: 'runbook',
        number: 'RB-10',
        title: 'Регламент: Медкарты SOAP & Перенос Владельца Питомца',
        categoryGroup: 'clinical',
        categoryLabel: 'Раздел 1: Клинический контур',
        level: 'l1',
        levelLabel: 'L1 Support',
        icon: Stethoscope,
        risk: 'medium',
        mtta: '< 15 мин',
        summary: 'Официальные ревизии (Addendum) подписанных карт SOAP, смена владельца с сохранением истории.',
        keywords: ['1.10', 'медкарта', 'soap', 'пациент', 'перенос владельца', 'ревизии', 'подпись'],
      },
      {
        id: 'runbook-lab-specimen',
        code: '1.11',
        type: 'runbook',
        number: 'RB-14',
        title: 'Регламент: Лабораторный Контур, Штрихкоды 50 мм & Panic Alerts',
        categoryGroup: 'clinical',
        categoryLabel: 'Раздел 1: Клинический контур',
        level: 'l2',
        levelLabel: 'L2 Tech',
        icon: FlaskConical,
        risk: 'critical',
        mtta: '< 5 мин',
        summary: 'Печать термоэтикеток 50 мм, обработка Panic Alerts критических показателей крови.',
        keywords: ['1.11', 'лаборатория', 'анализы', 'штрихкод', 'этикетки', 'panic alert', 'калий'],
        hasTrainer: true,
      },
      {
        id: 'runbook-inpatient-census',
        code: '1.12',
        type: 'runbook',
        number: 'RB-15',
        title: 'Регламент: Стационар (ОРИТ), Лист Назначений & Конфликт Боксов',
        categoryGroup: 'clinical',
        categoryLabel: 'Раздел 1: Клинический контур',
        level: 'l1',
        levelLabel: 'L1 Helpdesk',
        icon: Bed,
        risk: 'medium',
        mtta: '< 10 мин',
        summary: 'Разрешение коллизий занятости боксов, почасовой лист процедур, передача смен.',
        keywords: ['1.12', 'стационар', 'орит', 'боксы', 'палаты', 'госпитализация', 'выписка'],
      },
      {
        id: 'runbook-surgery-anesthesia',
        code: '1.13',
        type: 'runbook',
        number: 'RB-16',
        title: 'Регламент: Хирургический Протокол, Анестезия & Учет Имплантов',
        categoryGroup: 'clinical',
        categoryLabel: 'Раздел 1: Клинический контур',
        level: 'l2',
        levelLabel: 'L2 Tech',
        icon: Scissors,
        risk: 'medium',
        mtta: '< 15 мин',
        summary: 'Интраоперационный мониторинг витальных функций, фиксация партий имплантов и отмена.',
        keywords: ['1.13', 'хирургия', 'операция', 'анестезия', 'мониторинг', 'импланты'],
      },
      {
        id: 'runbook-doc-templates',
        code: '1.14',
        type: 'runbook',
        number: 'RB-23',
        title: 'Регламент: Генератор DOCX/PDF & Цифровые Подписи Согласий',
        categoryGroup: 'clinical',
        categoryLabel: 'Раздел 1: Клинический контур',
        level: 'l1',
        levelLabel: 'L1 Helpdesk',
        icon: FileText,
        risk: 'low',
        mtta: '< 15 мин',
        summary: 'Исправление синтаксических ошибок в Word-шаблонах (Docxtemplater) и согласия с подписью.',
        keywords: ['1.14', 'печать', 'docx', 'pdf', 'шаблоны', 'согласия', 'электронная подпись'],
      },

      // -----------------------------------------------------------------------
      // РАЗДЕЛ 2: ФИНАНСЫ, КАССА 54-ФЗ & СКЛАД (2.1 - 2.8)
      // -----------------------------------------------------------------------
      {
        id: 'kb-billing-fiscalization',
        code: '2.1',
        type: 'functional',
        number: 13,
        title: 'Касса, Счета & Фискализация 54-ФЗ',
        categoryGroup: 'finances',
        categoryLabel: 'Раздел 2: Финансы & Склад',
        level: 'l1',
        levelLabel: 'L1 / L2',
        icon: Receipt,
        risk: 'low',
        summary: 'Формирование счетов из приемов и стационара, смешанная оплата (карта/нал/депозит), авансовые депозиты, X/Z-отчеты и интеграция с ККТ (Атол, Штрих-М).',
        keywords: ['2.1', 'счета', 'оплата', 'чеки', 'авансы', 'депозиты', 'возвраты', '54-фз', 'касса'],
        roles: ['Кассир', 'Администратор', 'Бухгалтер'],
      },
      {
        id: 'kb-inventory-fifo',
        code: '2.2',
        type: 'functional',
        number: 12,
        title: 'Складской Учет & Партии FIFO',
        categoryGroup: 'finances',
        categoryLabel: 'Раздел 2: Финансы & Склад',
        level: 'l1',
        levelLabel: 'L1 / L2',
        icon: Boxes,
        risk: 'low',
        summary: 'Партионный учет медикаментов, себестоимость методом FIFO, контроль сроков годности, оприходование накладных и инвентаризация.',
        keywords: ['2.2', 'склад', 'партии', 'fifo', 'сроки годности', 'инвентаризация', 'остатки'],
        roles: ['Завскладом', 'Врач', 'Бухгалтер'],
      },
      {
        id: 'kb-payroll-commissions',
        code: '2.3',
        type: 'functional',
        number: 17,
        title: 'Расчет Заработной Платы & Мотивация',
        categoryGroup: 'finances',
        categoryLabel: 'Раздел 2: Финансы & Склад',
        level: 'l1',
        levelLabel: 'L1 / L2',
        icon: WalletCards,
        risk: 'low',
        summary: 'Модуль начисления мотивации: оклады, почасовые смены, индивидуальные проценты от выполненных услуг и продаж ветаптеки.',
        keywords: ['2.3', 'зарплата', 'payroll', 'мотивация', 'проценты', 'смены', 'комиссии'],
        roles: ['Управляющий', 'Бухгалтер'],
      },
      {
        id: 'runbook-billing-cash',
        code: '2.4',
        type: 'runbook',
        number: 'RB-9',
        title: 'Регламент: Кассовый Замок (Redis Mutex) & Ошибки 54-ФЗ',
        categoryGroup: 'finances',
        categoryLabel: 'Раздел 2: Финансы & Склад',
        level: 'l1',
        levelLabel: 'L1 Helpdesk',
        icon: Receipt,
        risk: 'critical',
        mtta: '< 3 мин',
        summary: 'Снятие зависшего кассового замка lock:cash_shift:*, диагностика ККТ Атол/Штрих-М.',
        keywords: ['2.4', 'касса', 'счет', 'чек', 'фискализация', '54-фз', 'ккт', 'атол', 'штрих-м'],
        hasTrainer: true,
      },
      {
        id: 'runbook-inventory-fifo',
        code: '2.5',
        type: 'runbook',
        number: 'RB-12',
        title: 'Регламент: Складской Учет, Партии FIFO & Дефицит Остатков',
        categoryGroup: 'finances',
        categoryLabel: 'Раздел 2: Финансы & Склад',
        level: 'l1',
        levelLabel: 'L1 Support',
        icon: Boxes,
        risk: 'medium',
        mtta: '< 15 мин',
        summary: 'Устранение ошибок INSUFFICIENT_STOCK, партионный учет FIFO и перемещения по филиалам.',
        keywords: ['2.5', 'склад', 'fifo', 'партии', 'инвентаризация', 'остатки', 'списания'],
      },
      {
        id: 'runbook-payroll-engine',
        code: '2.6',
        type: 'runbook',
        number: 'RB-22',
        title: 'Регламент: Расчет Заработной Платы & Сторнирования',
        categoryGroup: 'finances',
        categoryLabel: 'Раздел 2: Финансы & Склад',
        level: 'l2',
        levelLabel: 'L2 Tech',
        icon: WalletCards,
        risk: 'medium',
        mtta: '< 15 мин',
        summary: 'Аудит начислений врачам, комиссии от услуг/аптеки, пересчет при возвратах чеков.',
        keywords: ['2.6', 'зарплата', 'payroll', 'комиссии', 'проценты', 'сторнирование', 'возврат'],
      },

      // -----------------------------------------------------------------------
      // РАЗДЕЛ 3: ОПЕРАЦИИ, РАСПИСАНИЕ & КОММУНИКАЦИИ (3.1 - 3.9)
      // -----------------------------------------------------------------------
      {
        id: 'kb-reception',
        code: '3.1',
        type: 'functional',
        number: 1,
        title: 'Регистратура & Экспресс-Прием',
        categoryGroup: 'operations',
        categoryLabel: 'Раздел 3: Операции & Коммуникации',
        level: 'l1',
        levelLabel: 'L1 / L2',
        icon: Users,
        risk: 'low',
        summary: 'Интерфейс быстрой регистрации первичных клиентов, поиска повторных посетителей, оформления живой очереди и запуска приема без предварительной записи.',
        keywords: ['3.1', 'регистратура', 'экспресс прием', 'живая очередь', 'первичный клиент'],
        roles: ['Администратор', 'Регистратор', 'Врач'],
      },
      {
        id: 'kb-appointments-schedules',
        code: '3.2',
        type: 'functional',
        number: 2,
        title: 'Расписание Клиники & Матрица 4 Недель',
        categoryGroup: 'operations',
        categoryLabel: 'Раздел 3: Операции & Коммуникации',
        level: 'l1',
        levelLabel: 'L1 / L2',
        icon: CalendarDays,
        risk: 'low',
        summary: 'Сетка рабочих смен врачей, кабинетов и ресурсов (УЗИ/Рентген), 4-недельная матрица шаблонов, блокировка перерывов и запись на приемы.',
        keywords: ['3.2', 'расписание', 'график смен', 'кабинеты', 'ресурсы', 'слоты', 'запись'],
        roles: ['Администратор', 'Главврач', 'Управляющий'],
      },
      {
        id: 'kb-tasks-workqueue',
        code: '3.3',
        type: 'functional',
        number: 14,
        title: 'Задачи & Очередь Поручений',
        categoryGroup: 'operations',
        categoryLabel: 'Раздел 3: Операции & Коммуникации',
        level: 'l1',
        levelLabel: 'L1 / L2',
        icon: CheckSquare,
        risk: 'low',
        summary: 'Канбан-доска поручений внутри клиники: обзвон клиентов, заказ препаратов, подготовка операционной и контроль дедлайнов.',
        keywords: ['3.3', 'задачи', 'канбан', 'поручения', 'чек-лист', 'дедлайны'],
        roles: ['Администратор', 'Врач', 'Управляющий'],
      },
      {
        id: 'kb-telephony-calls',
        code: '3.4',
        type: 'functional',
        number: 15,
        title: 'Телефония & Журнал Звонков',
        categoryGroup: 'operations',
        categoryLabel: 'Раздел 3: Операции & Коммуникации',
        level: 'l1',
        levelLabel: 'L1 / L2',
        icon: Phone,
        risk: 'low',
        summary: 'Интеграция с Mango Office и Asterisk, всплывающая карточка клиента при входящем звонке, запись разговоров и click-to-call из карточки.',
        keywords: ['3.4', 'телефония', 'mango', 'asterisk', 'всплывающая карточка', 'звонки'],
        roles: ['Администратор', 'Колл-центр'],
      },
      {
        id: 'kb-engagement-retention',
        code: '3.5',
        type: 'functional',
        number: 16,
        title: 'Клиентские Коммуникации & UniSender',
        categoryGroup: 'operations',
        categoryLabel: 'Раздел 3: Операции & Коммуникации',
        level: 'l1',
        levelLabel: 'L1 / L2',
        icon: Mail,
        risk: 'low',
        summary: 'Отправка сервисных SMS перед визитом за 24ч и 2ч, напоминания о вакцинации и готовности анализов через шлюз UniSender.',
        keywords: ['3.5', 'sms', 'unisender', 'напоминания', 'уведомления', 'вакцинация'],
        roles: ['Администратор', 'Маркетолог'],
      },
      {
        id: 'runbook-schedule-capacity',
        code: '3.6',
        type: 'runbook',
        number: 'RB-21',
        title: 'Регламент: Расписание Клиники & Конфликты Ресурсов',
        categoryGroup: 'operations',
        categoryLabel: 'Раздел 3: Операции & Коммуникации',
        level: 'l1',
        levelLabel: 'L1 Helpdesk',
        icon: CalendarDays,
        risk: 'medium',
        mtta: '< 10 мин',
        summary: 'Устранение наложений смен врачей, бронирование кабинетов/УЗИ, запись вне графика.',
        keywords: ['3.6', 'расписание', 'графики смен', 'матрица', 'кабинеты', 'ресурсы', 'override'],
      },
      {
        id: 'runbook-integrations-dlq',
        code: '3.7',
        type: 'runbook',
        number: 'RB-4',
        title: 'Регламент: Сбои Телефонии (Mango/Asterisk) & Очередь DLQ',
        categoryGroup: 'operations',
        categoryLabel: 'Раздел 3: Операции & Коммуникации',
        level: 'l2',
        levelLabel: 'L2 Tech',
        icon: Phone,
        risk: 'medium',
        mtta: '< 15 мин',
        summary: 'Восстановление связи с АТС Mango Office, повтор событий из Dead Letter Queue (Retry All DLQ).',
        keywords: ['3.7', 'телефония', 'mango', 'asterisk', 'вебхуки', 'dlq', 'dead letter queue'],
        hasTrainer: true,
      },
      {
        id: 'runbook-unisender-sms',
        code: '3.8',
        type: 'runbook',
        number: 'RB-19',
        title: 'Регламент: Коммуникационный Хаб UniSender & Доставка SMS',
        categoryGroup: 'operations',
        categoryLabel: 'Раздел 3: Операции & Коммуникации',
        level: 'l1',
        levelLabel: 'L1 Helpdesk',
        icon: Mail,
        risk: 'medium',
        mtta: '< 15 мин',
        summary: 'Устранение задержек напоминаний, модерация альфа-имен отправителя, баланс SMS.',
        keywords: ['3.8', 'unisender', 'sms', 'рассылки', 'напоминания', 'альфа-имя', 'баланс'],
      },
      {
        id: 'runbook-public-api',
        code: '3.9',
        type: 'runbook',
        number: 'RB-18',
        title: 'Регламент: Публичный REST API, Rate Limiting & Токены',
        categoryGroup: 'operations',
        categoryLabel: 'Раздел 3: Операции & Коммуникации',
        level: 'l2',
        levelLabel: 'L2 Tech',
        icon: KeyRound,
        risk: 'medium',
        mtta: '< 10 мин',
        summary: 'Диагностика ошибок 429 Too Many Requests, ротация API-ключей виджетов онлайн-записи.',
        keywords: ['3.9', 'api', 'rest api', 'rate limiting', '429', 'токены', 'онлайн-запись'],
      },

      // -----------------------------------------------------------------------
      // РАЗДЕЛ 4: ПЛАТФОРМА, SRE, БЕЗОПАСНОСТЬ & БД (4.1 - 4.15)
      // -----------------------------------------------------------------------
      {
        id: 'topology',
        code: '4.1',
        type: 'architecture',
        number: 'SRE-1',
        title: 'Серверная Архитектура, Порты & Матрица Доступа',
        categoryGroup: 'platform',
        categoryLabel: 'Раздел 4: Платформа & SRE',
        level: 'l1',
        levelLabel: 'L1 / L2 / L3',
        icon: Server,
        risk: 'medium',
        mtta: 'Штатно',
        summary: 'Топология сервисов (:5000, :3002, :9090, :3100), RBAC/PBAC матрица прав и разграничение L1/L2/L3.',
        keywords: ['4.1', 'архитектура', 'порты', 'topology', 'caddy', 'pm2', 'rbac', 'уровни саппорта'],
      },
      {
        id: 'loki-playbook',
        code: '4.2',
        type: 'architecture',
        number: 'SRE-2',
        title: 'Диагностика по Логам в Grafana Loki: Руководство Оператора',
        categoryGroup: 'platform',
        categoryLabel: 'Раздел 4: Платформа & SRE',
        level: 'l2',
        levelLabel: 'L2 Tech',
        icon: Terminal,
        risk: 'medium',
        mtta: '< 5 мин',
        summary: 'Синтаксис LogQL, корреляция запросов через correlation_id и типовые фильтры ошибок.',
        keywords: ['4.2', 'loki', 'logql', 'логи', 'correlation_id', 'clinic_id', 'расследование', 'trace'],
      },
      {
        id: 'shift-handover',
        code: '4.3',
        type: 'architecture',
        number: 'SRE-3',
        title: 'Регламент Дежурства & Чек-Лист Сдачи Смены',
        categoryGroup: 'platform',
        categoryLabel: 'Раздел 4: Платформа & SRE',
        level: 'l1',
        levelLabel: 'L1 / L2 / L3',
        icon: CheckSquare,
        risk: 'low',
        mtta: 'По смене',
        summary: 'Стандарт Zero-Emoji, 5 обязательных контрольных точек дежурства и интеграция с доской WEEEK.',
        keywords: ['4.3', 'дежурство', 'сдача смены', 'чек-лист', 'handover', 'zero-emoji', 'weeek'],
      },
      {
        id: 'kb-nocode-engine',
        code: '4.4',
        type: 'functional',
        number: 18,
        title: 'No-Code Конструктор: Объекты, Поля, Представления & Workflows',
        categoryGroup: 'platform',
        categoryLabel: 'Раздел 4: Платформа & SRE',
        level: 'l2',
        levelLabel: 'L2 Tech',
        icon: Flag,
        risk: 'low',
        summary: 'Конструктор пользовательских объектов, полей и связей, AST-парсер формул без eval, аудит версионирования схемы.',
        keywords: ['4.4', 'no-code', 'схема', 'метаданные', 'формулы', 'ast', 'кастомные поля', 'workflows'],
        roles: ['Суперадмин', 'Инженер'],
      },
      {
        id: 'runbook-sre-lifecycle',
        code: '4.5',
        type: 'runbook',
        number: 'RB-11',
        title: 'Регламент: SRE Инциденты, Двухфазное Устранение, Loop & WEEEK',
        categoryGroup: 'platform',
        categoryLabel: 'Раздел 4: Платформа & SRE',
        level: 'l3',
        levelLabel: 'L3 SRE',
        icon: ShieldCheck,
        risk: 'critical',
        mtta: '< 3 мин',
        summary: 'Шестифазный цикл инцидентов INC, Acknowledge (< 1 мин), Фаза 1 Mitigation, Фаза 2 Root Fix.',
        keywords: ['4.5', 'sre', 'инциденты', 'mtta', 'mttr', 'loop', 'ntfy', 'weeek', 'постмортем'],
      },
      {
        id: 'runbook-5xx',
        code: '4.6',
        type: 'runbook',
        number: 'RB-1',
        title: 'Регламент: Всплеск 5xx ошибок & Высокая задержка API (>1000мс)',
        categoryGroup: 'platform',
        categoryLabel: 'Раздел 4: Платформа & SRE',
        level: 'l3',
        levelLabel: 'L3 SRE',
        icon: AlertTriangle,
        risk: 'critical',
        mtta: '< 3 мин',
        summary: 'Zero-Downtime Reload бэкенда (`pm2 reload crm-backend`), сброс V8 Heap и очистка сессий.',
        keywords: ['4.6', '500', '502', '503', 'авария', 'p95', 'latency', 'heap', 'pm2 reload'],
        hasTrainer: true,
      },
      {
        id: 'runbook-sqlite-wal',
        code: '4.7',
        type: 'runbook',
        number: 'RB-2',
        title: 'Регламент: Блокировки SQLite (SQLITE_BUSY) & Разрастание WAL (> 50 МБ)',
        categoryGroup: 'platform',
        categoryLabel: 'Раздел 4: Платформа & SRE',
        level: 'l3',
        levelLabel: 'L3 SRE',
        icon: HardDrive,
        risk: 'critical',
        mtta: '< 5 мин',
        summary: 'Устранение ошибок SQLITE_BUSY, 1-Click WAL Checkpoint (TRUNCATE) без остановки клиник.',
        keywords: ['4.7', 'sqlite', 'wal', 'sqlite_busy', 'database is locked', 'checkpoint', 'truncate'],
        hasTrainer: true,
      },
      {
        id: 'runbook-fk-violations',
        code: '4.8',
        type: 'runbook',
        number: 'RB-3',
        title: 'Регламент: Нарушение Foreign Keys & Битые связи',
        categoryGroup: 'platform',
        categoryLabel: 'Раздел 4: Платформа & SRE',
        level: 'l3',
        levelLabel: 'L3 SRE',
        icon: Activity,
        risk: 'critical',
        mtta: '< 10 мин',
        summary: 'Диагностика и 1-Click санация битых связей (Safe FK Repair) в медицинских картах.',
        keywords: ['4.8', 'foreign key', 'целостность', 'санация', 'битые связи', 'сироты', 'пациенты'],
      },
      {
        id: 'runbook-security-isolation',
        code: '4.9',
        type: 'runbook',
        number: 'RB-5',
        title: 'Регламент: Экстренная изоляция клиники & Расследования безопасности',
        categoryGroup: 'platform',
        categoryLabel: 'Раздел 4: Платформа & SRE',
        level: 'l3',
        levelLabel: 'L3 SRE',
        icon: Lock,
        risk: 'critical',
        mtta: '< 3 мин',
        summary: 'Блокировка скомпрометированных аккаунтов, сброс сессий (Force Logout) и экспорт аудита.',
        keywords: ['4.9', 'безопасность', 'аудит', 'изоляция', 'взлом', 'утечка', 'имперсонация'],
      },
      {
        id: 'runbook-ai-quotas',
        code: '4.10',
        type: 'runbook',
        number: 'RB-6',
        title: 'Регламент: Исчерпание AI-квот & Сбои LLM-копилота',
        categoryGroup: 'platform',
        categoryLabel: 'Раздел 4: Платформа & SRE',
        level: 'l1',
        levelLabel: 'L1 Support',
        icon: Bot,
        risk: 'medium',
        mtta: '< 10 мин',
        summary: 'Аудит ai_credits_balance, выдача разового гранта клинике (до 5000 кредитов).',
        keywords: ['4.10', 'ai', 'копилот', 'токены', 'квота', 'грант', 'claude', 'gpt'],
      },
      {
        id: 'runbook-nocode-killswitch',
        code: '4.11',
        type: 'runbook',
        number: 'RB-7',
        title: 'Регламент: Сбои No-Code Схемы & AST-Песочница (Kill-Switch)',
        categoryGroup: 'platform',
        categoryLabel: 'Раздел 4: Платформа & SRE',
        level: 'l2',
        levelLabel: 'L2 Tech',
        icon: Flag,
        risk: 'critical',
        mtta: '< 2 мин',
        summary: 'Мгновенный откат No-Code ядра (Kill-Switch) и тестирование выражений в Dry-Run Sandbox.',
        keywords: ['4.11', 'feature flags', 'no-code', 'kill switch', 'ast', 'формулы', 'откат'],
      },
      {
        id: 'runbook-redis-queues',
        code: '4.12',
        type: 'runbook',
        number: 'RB-8',
        title: 'Регламент: Redis, Очереди & Управление Блокировками',
        categoryGroup: 'platform',
        categoryLabel: 'Раздел 4: Платформа & SRE',
        level: 'l2',
        levelLabel: 'L2 Tech',
        icon: HardDrive,
        risk: 'medium',
        mtta: '< 10 мин',
        summary: 'Поиск и снятие залипших ключей lock:appointment:* в Redis без перезагрузки бэкенда.',
        keywords: ['4.12', 'redis', 'очереди', 'llen', 'блокировки', 'redlock', 'кэш'],
      },
      {
        id: 'runbook-data-migrations',
        code: '4.13',
        type: 'runbook',
        number: 'RB-13',
        title: 'Регламент: Миграции Данных & Импорт (Excel, CSV, Vetmanager)',
        categoryGroup: 'platform',
        categoryLabel: 'Раздел 4: Платформа & SRE',
        level: 'l2',
        levelLabel: 'L2 Tech',
        icon: FileSpreadsheet,
        risk: 'medium',
        mtta: '< 20 мин',
        summary: 'Безопасный откат ошибочных партий импорта (Rollback Batch #id) без потери карт.',
        keywords: ['4.13', 'миграции', 'импорт', 'excel', 'csv', 'vetmanager', 'rollback'],
      },
      {
        id: 'runbook-workflows-loop',
        code: '4.14',
        type: 'runbook',
        number: 'RB-17',
        title: 'Регламент: Движок Автоматизаций Workflows & Зацикливание',
        categoryGroup: 'platform',
        categoryLabel: 'Раздел 4: Платформа & SRE',
        level: 'l2',
        levelLabel: 'L2 Tech',
        icon: GitBranch,
        risk: 'critical',
        mtta: '< 3 мин',
        summary: 'Детекция бесконечных циклов в автоматизациях, защита от шторма событий (Loop Protection).',
        keywords: ['4.14', 'workflows', 'автоматизации', 'триггеры', 'зацикливание', 'loop protection'],
        hasTrainer: true,
      },
      {
        id: 'runbook-disaster-recovery',
        code: '4.15',
        type: 'runbook',
        number: 'RB-20',
        title: 'Регламент: Аварийное Восстановление БД (DR & Hot Backup)',
        categoryGroup: 'platform',
        categoryLabel: 'Раздел 4: Платформа & SRE',
        level: 'l3',
        levelLabel: 'L3 SRE',
        icon: Database,
        risk: 'critical',
        mtta: '< 5 мин',
        summary: 'Восстановление базы данных из горячего снимка .sqlite.bak, integrity check.',
        keywords: ['4.15', 'disaster recovery', 'бэкап', 'восстановление', 'sqlite.bak', 'integrity check'],
        hasTrainer: true,
      },
    ];
  }, []);

  const filteredArticles = useMemo(() => {
    return allArticles.filter((art) => {
      const matchesSearch =
        searchQuery.trim() === '' ||
        art.code.toLowerCase().includes(searchQuery.toLowerCase()) ||
        art.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        art.summary.toLowerCase().includes(searchQuery.toLowerCase()) ||
        art.keywords.some((k) => k.toLowerCase().includes(searchQuery.toLowerCase()));

      const matchesType =
        activeFilterTab === 'all' ||
        (activeFilterTab === 'functional' && art.type === 'functional') ||
        (activeFilterTab === 'runbooks' && art.type === 'runbook') ||
        (activeFilterTab === 'trainers' && art.hasTrainer) ||
        (activeFilterTab === 'architecture' && art.type === 'architecture');

      const matchesLevel = selectedLevel === 'all' || art.level === selectedLevel;

      return matchesSearch && matchesType && matchesLevel;
    });
  }, [allArticles, searchQuery, activeFilterTab, selectedLevel]);

  const groupedArticles = useMemo(() => {
    const groups: Record<'clinical' | 'finances' | 'operations' | 'platform', UnifiedArticle[]> = {
      clinical: [],
      finances: [],
      operations: [],
      platform: [],
    };

    for (const art of filteredArticles) {
      if (art.categoryGroup in groups) {
        groups[art.categoryGroup].push(art);
      } else {
        groups.platform.push(art);
      }
    }

    return groups;
  }, [filteredArticles]);

  const activeArticle = useMemo(() => {
    if (!selectedArticleId) return null;
    return allArticles.find((a) => a.id === selectedArticleId) || null;
  }, [allArticles, selectedArticleId]);

  const activeFunctionalData = useMemo(() => {
    if (!selectedArticleId) return null;
    return FUNCTIONAL_KB_DATA.find((f) => f.id === selectedArticleId) || null;
  }, [selectedArticleId]);

  const activeRunbookData: RunbookData | null = useMemo(() => {
    if (!selectedArticleId) return null;
    return RUNBOOKS_DATA[selectedArticleId] || null;
  }, [selectedArticleId]);

  const activeTrainerData: IncidentTrainerData | null = useMemo(() => {
    if (!selectedArticleId) return null;
    return TRAINERS_DATA[selectedArticleId] || null;
  }, [selectedArticleId]);

  useEffect(() => {
    setTrainerStepIndex(0);
    setSelectedOption(null);
    setHasAppliedRemediation(false);
    setViewMode('runbook');
  }, [selectedArticleId]);

  const { prevArticle, nextArticle } = useMemo(() => {
    if (!selectedArticleId) return { prevArticle: null, nextArticle: null };
    const currentIndex = allArticles.findIndex((a) => a.id === selectedArticleId);
    return {
      prevArticle: currentIndex > 0 ? allArticles[currentIndex - 1] : null,
      nextArticle: currentIndex < allArticles.length - 1 ? allArticles[currentIndex + 1] : null,
    };
  }, [allArticles, selectedArticleId]);

  return (
    <div className="space-y-6 font-sans text-foreground animate-fade-in pb-16 max-w-[1720px] mx-auto">
      {/* ========================================================================= */}
      {/* 1. ГЛАВНЫЙ ЭКРАН ПОРТАЛА (HUB OVERVIEW VIEW)                               */}
      {/* ========================================================================= */}
      {!selectedArticleId ? (
        <div className="space-y-6">
          {/* 1.1. Главный баннер портала & Полноразмерный поиск */}
          <div className="bg-card border border-border/80 p-6 sm:p-7 rounded-xl shadow-xs space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
              <div className="space-y-1.5 max-w-2xl">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-muted text-muted-foreground border border-border/80">
                    [ZERO-EMOJI STANDARD]
                  </span>
                  <span className="px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-muted text-foreground border border-border/80">
                    HEEW KNOWLEDGE BASE & OPERATIONS CENTER
                  </span>
                </div>
                <h1 className="text-2xl font-bold tracking-tight text-foreground">
                  База Знаний & Инженерный Центр
                </h1>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Единый пошаговый справочник 44 статей: 18 функциональных модулей CRM, 23 аварийных регламента с интерактивными тренажерами и регламент смены инженеров L1/L2/L3.
                </p>
              </div>

              {/* Метрики готовности платформы */}
              <div className="flex items-center gap-2.5 shrink-0">
                <div className="p-3.5 rounded-lg bg-muted/30 border border-border/70 text-center min-w-[90px]">
                  <span className="text-xl font-bold text-foreground font-mono">18</span>
                  <span className="block text-[10px] font-medium uppercase tracking-wider text-muted-foreground mt-0.5">
                    Модулей CRM
                  </span>
                </div>
                <div className="p-3.5 rounded-lg bg-muted/30 border border-border/70 text-center min-w-[90px]">
                  <span className="text-xl font-bold text-foreground font-mono">23</span>
                  <span className="block text-[10px] font-medium uppercase tracking-wider text-muted-foreground mt-0.5">
                    Ранбука
                  </span>
                </div>
                <div className="p-3.5 rounded-lg bg-muted/30 border border-border/70 text-center min-w-[90px]">
                  <span className="text-xl font-bold text-foreground font-mono">7</span>
                  <span className="block text-[10px] font-medium uppercase tracking-wider text-muted-foreground mt-0.5">
                    Тренажеров
                  </span>
                </div>
              </div>
            </div>

            {/* Omni-Search Поисковая строка во всю ширину */}
            <div className="relative">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Omni-Search: введите номер статьи (1.3, 2.1, 4.6), функцию, код ошибки (500, SQLITE_BUSY, 429) или симптом..."
                className="pl-10 pr-4 bg-background h-11 text-xs rounded-lg border-border/80 focus:border-foreground"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground hover:text-foreground font-mono"
                >
                  Очистить
                </button>
              )}
            </div>

            {/* Фильтры по категориям и уровням */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-border/60">
              <div className="flex flex-wrap items-center gap-1.5 p-1 bg-muted/30 border border-border/70 rounded-lg">
                <button
                  onClick={() => setActiveFilterTab('all')}
                  className={`px-3 py-1 rounded-md text-xs font-semibold transition-all ${
                    activeFilterTab === 'all'
                      ? 'bg-card text-foreground shadow-xs border border-border/80'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Все разделы ({allArticles.length})
                </button>
                <button
                  onClick={() => setActiveFilterTab('functional')}
                  className={`px-3 py-1 rounded-md text-xs font-semibold transition-all flex items-center gap-1.5 ${
                    activeFilterTab === 'functional'
                      ? 'bg-card text-foreground shadow-xs border border-border/80'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Sparkles className="size-3" />
                  Функционал CRM (18)
                </button>
                <button
                  onClick={() => setActiveFilterTab('runbooks')}
                  className={`px-3 py-1 rounded-md text-xs font-semibold transition-all flex items-center gap-1.5 ${
                    activeFilterTab === 'runbooks'
                      ? 'bg-card text-foreground shadow-xs border border-border/80'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <AlertTriangle className="size-3" />
                  Аварии & Ранбуки (23)
                </button>
                <button
                  onClick={() => setActiveFilterTab('trainers')}
                  className={`px-3 py-1 rounded-md text-xs font-semibold transition-all flex items-center gap-1.5 ${
                    activeFilterTab === 'trainers'
                      ? 'bg-card text-foreground shadow-xs border border-border/80'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <PlayCircle className="size-3" />
                  Тренажеры (7)
                </button>
                <button
                  onClick={() => setActiveFilterTab('architecture')}
                  className={`px-3 py-1 rounded-md text-xs font-semibold transition-all flex items-center gap-1.5 ${
                    activeFilterTab === 'architecture'
                      ? 'bg-card text-foreground shadow-xs border border-border/80'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Server className="size-3" />
                  Архитектура & SRE (3)
                </button>
              </div>

              {/* Уровни саппорта */}
              <div className="flex items-center gap-1 text-xs">
                <span className="text-muted-foreground font-semibold mr-1 flex items-center gap-1">
                  <Filter className="size-3" /> Уровень:
                </span>
                {['all', 'l1', 'l2', 'l3'].map((lvl) => (
                  <button
                    key={lvl}
                    onClick={() => setSelectedLevel(lvl)}
                    className={`px-2 py-0.5 rounded font-mono text-xs transition-colors ${
                      selectedLevel === lvl
                        ? 'bg-foreground text-background font-bold'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {lvl.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 1.2. Быстрый доступ к критическим авариям (Emergency Triage) */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
                <AlertCircle className="size-3.5 text-muted-foreground" />
                Критические ранбуки экстренного реагирования (MTTA &lt; 3-5 мин)
              </h2>
              <span className="text-[10px] font-mono text-muted-foreground">[EMERGENCY_TRIAGE]</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                { id: 'runbook-5xx', code: '4.6', title: '5xx Ошибки & Всплеск Latency', icon: AlertTriangle, mtta: '< 3 мин', tag: '[L3 SRE]' },
                { id: 'runbook-billing-cash', code: '2.4', title: 'Кассовый Замок 54-ФЗ (Redis Mutex)', icon: Receipt, mtta: '< 3 мин', tag: '[L1 HELPDESK]' },
                { id: 'runbook-sqlite-wal', code: '4.7', title: 'Блокировка SQLite (SQLITE_BUSY)', icon: HardDrive, mtta: '< 5 мин', tag: '[L3 SRE]' },
                { id: 'runbook-disaster-recovery', code: '4.15', title: 'Аварийное восстановление БД (DR)', icon: Database, mtta: '< 5 мин', tag: '[L3 SRE]' },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    onClick={() => setSelectedArticleId(item.id)}
                    className="p-3.5 rounded-lg border border-border/80 bg-card hover:bg-muted/30 hover:border-foreground/40 transition-all text-left space-y-2 group shadow-xs"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <span className="px-1.5 py-0.2 rounded text-[10px] font-mono font-bold bg-muted text-foreground border border-border/60">
                          {item.code}
                        </span>
                        <span className="px-1.5 py-0.2 rounded text-[10px] font-mono font-semibold bg-muted text-muted-foreground border border-border/60">
                          {item.tag}
                        </span>
                      </div>
                      <span className="text-[10px] font-mono text-muted-foreground">{item.mtta}</span>
                    </div>
                    <h3 className="text-xs font-semibold text-foreground group-hover:text-primary transition-colors flex items-center gap-2">
                      <Icon className="size-3.5 text-muted-foreground shrink-0" />
                      {item.title}
                    </h3>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 1.3. Тематические домены (Пронумерованные разделы 1, 2, 3, 4) */}
          <div className="space-y-7 pt-2">
            {[
              {
                key: 'clinical' as const,
                sectionNumber: 'Раздел 1',
                title: 'Клинический Контур (Пациенты, Медкарты SOAP, Стационар & Лаборатория)',
                range: '1.1 — 1.14',
                icon: Stethoscope,
              },
              {
                key: 'finances' as const,
                sectionNumber: 'Раздел 2',
                title: 'Финансы, Касса 54-ФЗ, Склад FIFO & Зарплатный Контур',
                range: '2.1 — 2.6',
                icon: Receipt,
              },
              {
                key: 'operations' as const,
                sectionNumber: 'Раздел 3',
                title: 'Операционные Процессы, Расписание, Телефония & Коммуникации',
                range: '3.1 — 3.9',
                icon: Phone,
              },
              {
                key: 'platform' as const,
                sectionNumber: 'Раздел 4',
                title: 'Платформа, Базы Данных SQLite, SRE, Безопасность & Инфраструктура',
                range: '4.1 — 4.15',
                icon: Server,
              },
            ].map((section) => {
              const articles = groupedArticles[section.key];
              if (articles.length === 0) return null;
              const SectionIcon = section.icon;

              return (
                <div key={section.key} className="space-y-3.5">
                  <div className="flex items-center justify-between pb-2 border-b border-border/60">
                    <div className="flex items-center gap-2.5">
                      <span className="px-2 py-0.5 rounded text-[11px] font-mono font-bold bg-muted text-foreground border border-border/80">
                        {section.sectionNumber}
                      </span>
                      <div className="flex items-center gap-2">
                        <SectionIcon className="size-4 text-muted-foreground" />
                        <h2 className="text-sm font-bold text-foreground">
                          {section.title}
                        </h2>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 text-xs font-mono text-muted-foreground">
                      <span className="hidden sm:inline">[{section.range}]</span>
                      <span>{articles.length} статей</span>
                    </div>
                  </div>

                  {/* Сетка строгих карточек */}
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                    {articles.map((art) => {
                      const Icon = art.icon;
                      return (
                        <button
                          key={art.id}
                          onClick={() => setSelectedArticleId(art.id)}
                          className="p-4 rounded-lg border border-border/80 bg-card hover:bg-muted/20 hover:border-foreground/30 transition-all text-left flex flex-col justify-between group space-y-3 shadow-xs"
                        >
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5">
                                <span className="text-[10px] font-mono font-bold px-1.5 py-0.2 rounded bg-muted text-foreground border border-border/70">
                                  {art.code}
                                </span>
                                <span className="text-[10px] font-mono font-semibold uppercase px-1.5 py-0.2 rounded bg-muted text-muted-foreground border border-border/60">
                                  {art.type === 'functional' ? 'Гайд' : art.type === 'architecture' ? 'SRE' : 'Ранбук'}
                                </span>
                              </div>

                              {art.hasTrainer && (
                                <span className="text-[10px] font-mono font-semibold px-1.5 py-0.2 rounded bg-muted text-foreground border border-border/60 flex items-center gap-1">
                                  <PlayCircle className="size-2.5" />
                                  Тренажер
                                </span>
                              )}
                            </div>

                            <h3 className="text-xs font-semibold text-foreground group-hover:text-primary transition-colors line-clamp-2 leading-snug flex items-start gap-1.5">
                              <Icon className="size-3.5 text-muted-foreground shrink-0 mt-0.5" />
                              <span>{art.title}</span>
                            </h3>

                            <p className="text-[11px] text-muted-foreground line-clamp-2 leading-relaxed">
                              {art.summary}
                            </p>
                          </div>

                          <div className="flex items-center justify-between pt-2.5 border-t border-border/50 text-[10px] text-muted-foreground font-mono">
                            <span>{art.levelLabel}</span>
                            <span className="text-foreground font-semibold group-hover:underline flex items-center gap-1">
                              Открыть <ChevronRight className="size-2.5" />
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* ========================================================================= */
        /* 2. ПОЛНОРАЗМЕРНЫЙ ЧИТАЛЬНЫЙ ЗАЛ (FULL-WIDTH READER & SIMULATOR)           */
        /* ========================================================================= */
        <div className="space-y-5 animate-fade-in">
          {/* 2.1. Панель навигации верхнего уровня: Назад + Хлебные крошки + Быстрые действия */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-lg bg-card border border-border/80 shadow-xs">
            <div className="flex items-center gap-2.5">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setSelectedArticleId(null)}
                className="rounded-md font-semibold text-xs h-8"
              >
                <ArrowLeft className="size-3.5 mr-1.5" />
                Назад в каталог
              </Button>

              <div className="text-xs text-muted-foreground hidden sm:flex items-center gap-1.5 font-mono">
                <span>База Знаний</span>
                <ChevronRight className="size-3" />
                <span className="font-semibold text-foreground">{activeArticle?.categoryLabel}</span>
                <ChevronRight className="size-3" />
                <span className="font-bold text-foreground">[{activeArticle?.code}]</span>
                <span className="font-semibold text-primary truncate max-w-xs">{activeArticle?.title}</span>
              </div>
            </div>

            {/* Быстрые действия в шапке статьи */}
            <div className="flex items-center gap-2 shrink-0">
              {/* Переключатель Регламент / Тренажер */}
              {activeArticle?.hasTrainer && (
                <div className="flex items-center gap-1 p-0.5 bg-muted/40 border border-border/60 rounded-md">
                  <button
                    onClick={() => setViewMode('runbook')}
                    className={`px-2.5 py-1 rounded text-xs font-semibold transition-all ${
                      viewMode === 'runbook'
                        ? 'bg-card text-foreground shadow-xs border border-border/80'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    Регламент
                  </button>
                  <button
                    data-testid="trainer-toggle-btn"
                    onClick={() => setViewMode('trainer')}
                    className={`px-2.5 py-1 rounded text-xs font-semibold transition-all flex items-center gap-1 ${
                      viewMode === 'trainer'
                        ? 'bg-foreground text-background shadow-xs'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <PlayCircle className="size-3" />
                    Тренажер
                  </button>
                </div>
              )}

              {/* 1-Click Скопировать готовый скрипт клиенту */}
              <Button
                onClick={() => copyToClipboard(
                  activeRunbookData?.clientScript || 'Здравствуйте! Обращение принято в работу. Мы проводим проверку данных.',
                  'Скрипт ответа клиенту',
                  'header-script'
                )}
                className="text-xs font-semibold h-8 rounded-md"
              >
                {copiedKey === 'header-script' ? (
                  <span className="flex items-center gap-1"><Check className="size-3.5" /> Скопировано</span>
                ) : (
                  <span className="flex items-center gap-1"><MessageSquare className="size-3" /> Скопировать скрипт</span>
                )}
              </Button>
            </div>
          </div>

          {/* 2.2. Полноразмерный контент статьи */}
          <div className="space-y-5">
            {/* ТРЕНАЖЕР СИМУЛЯТОРА */}
            {viewMode === 'trainer' && activeTrainerData ? (
              <Card className="border-border/80 bg-card rounded-xl p-6 sm:p-7 space-y-5 animate-fade-in shadow-xs">
                <div className="p-4 rounded-lg border border-border/80 bg-muted/20 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-muted text-foreground border border-border/60">
                      [ИНТЕРАКТИВНЫЙ_ТРЕНАЖЕР_ИНЦИДЕНТА]
                    </span>
                    <span className="text-xs font-mono text-muted-foreground flex items-center gap-1">
                      <Clock className="size-3" />
                      SLA MTTR: {activeTrainerData.slaMinutes} мин
                    </span>
                  </div>

                  <h2 className="text-base font-bold text-foreground">{activeTrainerData.title}</h2>
                  <p className="text-xs text-muted-foreground leading-relaxed">{activeTrainerData.scenario}</p>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-xs font-mono bg-background p-3 rounded-md border border-border/60">
                    <div>
                      <span className="text-muted-foreground">Клиника:</span>{' '}
                      <span className="font-semibold text-foreground">{activeTrainerData.clientContext.clinic}</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Филиал:</span>{' '}
                      <span className="font-semibold text-foreground">{activeTrainerData.clientContext.branch}</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Заявитель:</span>{' '}
                      <span className="font-semibold text-foreground">{activeTrainerData.clientContext.user}</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Симптом:</span>{' '}
                      <span className="font-semibold text-foreground">{activeTrainerData.clientContext.symptom}</span>
                    </div>
                  </div>
                </div>

                {/* Окно логов */}
                <div className="space-y-1.5">
                  <span className="text-xs font-bold text-muted-foreground flex items-center gap-1.5 uppercase tracking-wider font-mono">
                    <Terminal className="size-3.5" />
                    Снимок логов инцидента (Grafana Loki Sandbox)
                  </span>
                  <pre className="p-3.5 rounded-lg bg-slate-950 text-slate-100 border border-slate-800 font-mono text-xs overflow-x-auto leading-relaxed">
                    {activeTrainerData.mockLog}
                  </pre>
                </div>

                {/* Шаг тренажера */}
                {activeTrainerData.steps[trainerStepIndex] && (
                  <div className="space-y-3 p-5 rounded-lg border border-border/80 bg-muted/20">
                    <h3 className="text-xs font-bold text-foreground flex items-center gap-1.5">
                      <HelpCircle className="size-3.5" />
                      {activeTrainerData.steps[trainerStepIndex].question}
                    </h3>

                    <div className="space-y-2 pt-1">
                      {activeTrainerData.steps[trainerStepIndex].options.map((option, optIdx) => {
                        const isSelected = selectedOption === optIdx;
                        return (
                          <button
                            key={optIdx}
                            onClick={() => setSelectedOption(optIdx)}
                            className={`w-full text-left p-3 rounded-md border text-xs transition-all ${
                              isSelected
                                ? option.isCorrect
                                  ? 'bg-muted border-foreground text-foreground font-semibold'
                                  : 'bg-muted border-border text-muted-foreground'
                                : 'bg-background hover:bg-muted/40 border-border/70 text-muted-foreground'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <span>{option.text}</span>
                              {isSelected && (
                                <span className="text-[10px] font-mono px-1.5 py-0.2 rounded shrink-0 bg-muted text-foreground border border-border/60">
                                  {option.isCorrect ? '[ПРАВИЛЬНО]' : '[НЕВЕРНО]'}
                                </span>
                              )}
                            </div>

                            {isSelected && (
                              <p className="text-xs mt-2 pt-2 border-t border-border/40 text-muted-foreground font-normal">
                                {option.explanation}
                              </p>
                            )}
                          </button>
                        );
                      })}
                    </div>

                    {selectedOption !== null && (
                      <div className="flex justify-end pt-1">
                        {trainerStepIndex < activeTrainerData.steps.length - 1 ? (
                          <Button
                            size="sm"
                            onClick={() => {
                              setTrainerStepIndex((prev) => prev + 1);
                              setSelectedOption(null);
                            }}
                            className="text-xs font-semibold rounded-md"
                          >
                            Следующий вопрос
                            <ChevronRight className="size-3 ml-1" />
                          </Button>
                        ) : (
                          <div className="w-full space-y-3">
                            <div className="p-3.5 rounded-lg bg-card border border-border/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                              <div className="space-y-0.5">
                                <span className="text-xs font-bold text-foreground">
                                  Практическое исправление:
                                </span>
                                <p className="text-xs text-muted-foreground">
                                  {activeTrainerData.remediationAction}
                                </p>
                              </div>
                              <Button
                                size="sm"
                                disabled={hasAppliedRemediation}
                                onClick={() => {
                                  setHasAppliedRemediation(true);
                                  toast.success(activeTrainerData.remediationSuccessMsg);
                                }}
                                className="text-xs font-semibold rounded-md shrink-0"
                              >
                                {hasAppliedRemediation ? 'Исправление применено' : 'Применить (Симуляция)'}
                              </Button>
                            </div>

                            {hasAppliedRemediation && (
                              <div className="p-4 rounded-lg border border-border/80 bg-muted/20 space-y-1.5 text-xs">
                                <div className="flex items-center gap-1.5 font-bold text-xs">
                                  <CheckCircle2 className="size-4" />
                                  <span>[СИМУЛЯЦИЯ_УСПЕШНО_ЗАВЕРШЕНА] Инцидент устранен</span>
                                </div>
                                <p className="text-muted-foreground leading-relaxed">
                                  {activeTrainerData.recommendedScript}
                                </p>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </Card>
            ) : activeFunctionalData ? (
              /* ПОЛНОРАЗМЕРНЫЙ ФУНКЦИОНАЛЬНЫЙ ГАЙД */
              <div className="space-y-5">
                <Card className="border-border/80 bg-card rounded-xl overflow-hidden shadow-xs">
                  <CardHeader className="p-5 sm:p-6 border-b border-border/60 bg-muted/10">
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-muted text-foreground border border-border/70">
                          {activeArticle?.code}
                        </span>
                        <span className="px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-muted text-muted-foreground border border-border/60">
                          {activeArticle?.categoryLabel}
                        </span>
                        <div className="flex items-center gap-1 text-xs text-muted-foreground ml-auto font-mono">
                          <Users className="size-3.5" />
                          <span>Роли: {activeFunctionalData.roles.join(', ')}</span>
                        </div>
                      </div>

                      <CardTitle className="text-lg font-bold text-foreground pt-0.5 flex items-center gap-2">
                        <Sparkles className="size-4 text-muted-foreground shrink-0" />
                        <span>[{activeArticle?.code}] {activeFunctionalData.title}</span>
                      </CardTitle>
                      <p className="text-xs text-muted-foreground leading-relaxed max-w-4xl">
                        {activeFunctionalData.summary}
                      </p>
                    </div>
                  </CardHeader>

                  <CardContent className="p-5 sm:p-6 space-y-6 text-xs text-foreground">
                    {/* 1. Пользовательские сценарии */}
                    <div className="space-y-3">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center gap-1.5">
                        <Compass className="size-3.5" />
                        1. Пользовательские сценарии (User Journeys)
                      </h3>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {activeFunctionalData.userJourneys.map((journey, jIdx) => (
                          <div key={jIdx} className="p-4 rounded-lg border border-border/70 bg-muted/20 space-y-2">
                            <div className="flex items-center gap-2">
                              <span className="size-5 rounded bg-muted border border-border/70 text-foreground flex items-center justify-center font-mono font-semibold text-[10px]">
                                {jIdx + 1}
                              </span>
                              <h4 className="text-xs font-semibold text-foreground">{journey.title}</h4>
                            </div>
                            <p className="text-[11px] text-muted-foreground leading-relaxed">{journey.description}</p>
                            <ol className="space-y-1 pl-4 list-decimal text-[11px] text-foreground leading-relaxed">
                              {journey.steps.map((step, sIdx) => (
                                <li key={sIdx}>{step}</li>
                              ))}
                            </ol>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* 2. Бизнес-инварианты */}
                    <div className="space-y-3">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center gap-1.5">
                        <ShieldCheck className="size-3.5" />
                        2. Бизнес-правила & Защищенные инварианты
                      </h3>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {activeFunctionalData.businessRules.map((br, bIdx) => (
                          <div key={bIdx} className="p-4 rounded-lg border border-border/70 bg-card space-y-1 border-l-2 border-l-foreground shadow-xs">
                            <span className="font-semibold text-xs text-foreground flex items-center gap-1.5">
                              <Info className="size-3.5 text-muted-foreground shrink-0" />
                              {br.rule}
                            </span>
                            <p className="text-[11px] text-muted-foreground leading-relaxed pl-5">
                              {br.details}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* 3. Жизненный цикл статусов */}
                    {activeFunctionalData.statusLifecycle && (
                      <div className="space-y-2.5 p-4 rounded-lg border border-border/70 bg-muted/10">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center gap-1.5">
                          <Activity className="size-3.5" />
                          3. Жизненный цикл & Статусные переходы
                        </h3>
                        <div className="p-3 rounded-md bg-slate-950 text-slate-200 font-mono text-xs border border-slate-800 overflow-x-auto">
                          <code>{activeFunctionalData.statusLifecycle.diagram}</code>
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          {activeFunctionalData.statusLifecycle.description}
                        </p>
                      </div>
                    )}

                    {/* 4. Таблицы БД и API */}
                    <div className="p-4 rounded-lg border border-border/70 bg-card space-y-3 shadow-xs">
                      <h4 className="text-xs font-bold text-foreground flex items-center gap-1.5">
                        <Table className="size-3.5" />
                        4. Хранилище данных SQLite и маршруты API
                      </h4>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                        <div className="space-y-1.5">
                          <span className="text-muted-foreground font-semibold uppercase text-[10px] font-mono">Таблицы SQLite:</span>
                          {activeFunctionalData.dbTables.map((t, tIdx) => (
                            <div key={tIdx} className="flex items-center justify-between bg-muted/30 p-2 rounded-md border border-border/60 text-[11px]">
                              <code className="font-mono font-semibold text-foreground">{t.table}</code>
                              <span className="text-muted-foreground text-[10px]">{t.description}</span>
                            </div>
                          ))}
                        </div>
                        <div className="space-y-1.5">
                          <span className="text-muted-foreground font-semibold uppercase text-[10px] font-mono">API Эндпоинты:</span>
                          {activeFunctionalData.apiEndpoints.map((ep, epIdx) => (
                            <div key={epIdx} className="flex items-center gap-1.5 font-mono text-[10px] bg-muted/30 p-2 rounded-md border border-border/60">
                              <span className="px-1 py-0.2 rounded font-bold bg-muted text-foreground border border-border/60">
                                {ep.method}
                              </span>
                              <span className="text-foreground truncate">{ep.path}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* 5. FAQ */}
                    <div className="space-y-3">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center gap-1.5">
                        <HelpCircle className="size-3.5" />
                        5. Частые вопросы клиник (FAQ)
                      </h3>
                      <div className="space-y-2">
                        {activeFunctionalData.faq.map((item, fIdx) => (
                          <div key={fIdx} className="p-3.5 rounded-lg border border-border/70 bg-muted/20 space-y-1">
                            <p className="font-semibold text-xs text-foreground">
                              В: {item.question}
                            </p>
                            <p className="text-[11px] text-muted-foreground leading-relaxed pl-3 border-l-2 border-border">
                              О: {item.answer}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </div>
            ) : activeRunbookData ? (
              /* ПОЛНОРАЗМЕРНЫЙ РАНБУК АВАРИИ */
              <Card className="border-border/80 bg-card rounded-xl overflow-hidden shadow-xs">
                <CardHeader className="p-5 sm:p-6 border-b border-border/60 bg-muted/10">
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-muted text-foreground border border-border/70">
                        {activeArticle?.code}
                      </span>
                      <span className="text-[10px] font-mono font-semibold uppercase px-2 py-0.5 rounded bg-muted text-foreground border border-border/60">
                        {activeArticle?.levelLabel}
                      </span>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-muted text-muted-foreground border border-border/60">
                        MTTA: {activeArticle?.mtta}
                      </span>
                      <span className="text-[10px] font-mono font-semibold uppercase px-2 py-0.5 rounded bg-muted text-foreground border border-border/60">
                        Риск: {activeArticle?.risk}
                      </span>
                    </div>

                    <CardTitle className="text-lg font-bold text-foreground pt-0.5">
                      [{activeArticle?.code}] {activeArticle?.title}
                    </CardTitle>
                    <p className="text-xs text-muted-foreground leading-relaxed max-w-4xl">
                      {activeArticle?.summary}
                    </p>
                  </div>
                </CardHeader>

                <CardContent className="p-5 sm:p-6 space-y-6 text-xs text-foreground">
                  {/* Скрипт ответа клиенту в широком блоке */}
                  <div className="p-4 rounded-lg border border-border/80 bg-muted/20 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                        <MessageSquare className="size-3.5" />
                        Рекомендованный скрипт ответа заявителю
                      </span>
                      <span className="text-[10px] font-mono text-muted-foreground">[1-CLICK]</span>
                    </div>
                    <p className="text-xs text-foreground leading-relaxed font-medium bg-background p-3 rounded-md border border-border/60">
                      «{activeRunbookData.clientScript}»
                    </p>
                  </div>

                  {/* Пошаговые действия оператора с чек-листом */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center gap-1.5">
                        <CheckCircle2 className="size-3.5" />
                        Пошаговые действия оператора
                      </h3>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => resetChecklist(activeArticle?.id || '', activeRunbookData.steps.length)}
                        className="h-6 text-[11px] text-muted-foreground hover:text-foreground"
                      >
                        <RotateCcw className="size-3 mr-1" />
                        Сбросить отметки
                      </Button>
                    </div>

                    <div className="space-y-2.5">
                      {activeRunbookData.steps.map((step, idx) => {
                        const isDone = checklists[activeArticle?.id || '']?.[idx] || false;
                        return (
                          <div
                            key={idx}
                            className={`p-4 rounded-lg border transition-all ${
                              isDone
                                ? 'bg-muted/40 border-border'
                                : 'bg-muted/10 border-border/70 hover:border-border'
                            }`}
                          >
                            <label className="flex items-start gap-2.5 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={isDone}
                                onChange={() => toggleChecklistItem(activeArticle?.id || '', idx)}
                                className="mt-0.5 rounded border-border text-foreground focus:ring-foreground size-4"
                              />
                              <div className="space-y-1 flex-1">
                                <span className={`text-xs font-semibold block ${isDone ? 'line-through text-muted-foreground' : 'text-foreground'}`}>
                                  {step.title}
                                </span>
                                <p className="text-[11px] text-muted-foreground leading-relaxed">
                                  {step.description}
                                </p>
                              </div>
                            </label>

                            {step.command && (
                              <div className="mt-2.5 flex items-center justify-between bg-slate-950 p-2.5 rounded-md border border-slate-800 font-mono text-xs text-slate-100">
                                <code>{step.command}</code>
                                <button
                                  onClick={() => copyToClipboard(step.command!, 'Команда', `cmd-${idx}`)}
                                  className="text-muted-foreground hover:text-white text-[11px] ml-2 flex items-center gap-1 font-sans font-medium"
                                >
                                  {copiedKey === `cmd-${idx}` ? (
                                    <span className="text-white flex items-center gap-1"><Check className="size-3" /> Скопировано</span>
                                  ) : (
                                    <span className="flex items-center gap-1"><Copy className="size-2.5" /> Копировать</span>
                                  )}
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Где проверять на сервере */}
                  <div className="p-4 rounded-lg border border-border/70 bg-card space-y-3 shadow-xs">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center gap-1.5">
                      <Compass className="size-3.5" />
                      Где проверять на сервере
                    </h3>
                    <div className="space-y-2.5 text-xs text-muted-foreground">
                      {activeRunbookData.whereToCheck.map((item, idx) => (
                        <div key={idx} className="space-y-1.5">
                          <p className="text-foreground text-xs">{item.text}</p>
                          {item.commands && (
                            <div className="space-y-1 pt-0.5">
                              {item.commands.map((cmd, cIdx) => (
                                <div key={cIdx} className="flex items-center justify-between bg-slate-950 p-2.5 rounded-md border border-slate-800 font-mono text-xs text-slate-100">
                                  <code>{cmd}</code>
                                  <button
                                    onClick={() => copyToClipboard(cmd, 'Команда', `where-${idx}-${cIdx}`)}
                                    className="text-muted-foreground hover:text-white text-[11px] ml-2 flex items-center gap-1 font-sans"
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

                  {/* Критерии эскалации */}
                  <div className="p-4 rounded-lg border border-border/80 bg-muted/20 space-y-2">
                    <h4 className="text-xs font-bold text-foreground flex items-center gap-1.5">
                      <AlertCircle className="size-3.5" />
                      Критерии эскалации и интеграция с доской WEEEK
                    </h4>
                    <p className="text-xs text-foreground">
                      <strong>Условие:</strong> {activeRunbookData.escalation.criteria}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      <strong>Действие:</strong> {activeRunbookData.escalation.action}
                    </p>
                    <div className="text-xs font-mono text-foreground font-semibold pt-0.5">
                      ➔ {activeRunbookData.escalation.weeekColumn}
                    </div>
                  </div>
                </CardContent>
              </Card>
            ) : null}

            {/* 2.3. Нижний бар переключения между статьями (Prev / Next) */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-3 border-t border-border/60">
              {prevArticle ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setSelectedArticleId(prevArticle.id)}
                  className="rounded-md text-xs font-semibold w-full sm:w-auto"
                >
                  <ArrowLeft className="size-3.5 mr-1.5" />
                  [{prevArticle.code}] {prevArticle.title}
                </Button>
              ) : (
                <div />
              )}

              {nextArticle ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setSelectedArticleId(nextArticle.id)}
                  className="rounded-md text-xs font-semibold w-full sm:w-auto ml-auto"
                >
                  [{nextArticle.code}] {nextArticle.title}
                  <ArrowRight className="size-3.5 ml-1.5" />
                </Button>
              ) : (
                <div />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
