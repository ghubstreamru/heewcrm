import React from "react";
import {
  Settings,
  CreditCard,
  FileText,
  CalendarDays,
  Building2,
  Box,
  Columns3,
  GitBranch,
  FileUp,
  ShieldCheck,
  Plug,
  KeyRound,
  ArrowRight,
} from "lucide-react";

export interface SettingsHubItem {
  id: string;
  title: string;
  description: string;
  path: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
  visible: boolean;
}

export interface SettingsHubGroup {
  id: string;
  title: string;
  description: string;
  items: SettingsHubItem[];
}

interface SettingsHubPageProps {
  navigate: (path: string) => void;
  user: {
    role?: string;
    permissions: string[];
  } | null;
}

export function SettingsHubPage({ navigate, user }: SettingsHubPageProps) {
  const permissions = user?.permissions || [];
  const isOwner = user?.role === "clinic_owner";

  const groups: SettingsHubGroup[] = [
    {
      id: "clinic",
      title: "Организация и профиль",
      description: "Основные реквизиты клиники, филиалы, подписка и шаблоны документов",
      items: [
        {
          id: "general",
          title: "Профиль клиники",
          description: "Название, контакты, юридические реквизиты, часовой пояс и филиалы",
          path: "/settings/general",
          icon: Settings,
          visible: permissions.includes("clinic_settings.manage"),
        },
        {
          id: "subscription",
          title: "Подписка и тариф",
          description: "Текущий план, лимиты пользователей, продление и биллинг",
          path: "/settings/subscription",
          icon: CreditCard,
          visible: isOwner || permissions.includes("clinic_settings.manage"),
        },
        {
          id: "documents",
          title: "Шаблоны документов",
          description: "Печатные формы договоров, согласий, выписок и актов",
          path: "/settings/documents",
          icon: FileText,
          visible: permissions.includes("documents.manage"),
        },
      ],
    },
    {
      id: "clinical",
      title: "Клинические справочники",
      description: "Справочники для приёмов, расписания, кабинетов и оборудования",
      items: [
        {
          id: "appointment-reasons",
          title: "Причины приёма",
          description: "Длительность визитов, цветовая индикация и категории обращений",
          path: "/settings/appointment-reasons",
          icon: CalendarDays,
          visible: permissions.includes("appointment_reasons.manage"),
        },
        {
          id: "resources",
          title: "Кабинеты и ресурсы",
          description: "Операционные, смотровые, диагностическое оборудование и посты",
          path: "/settings/resources",
          icon: Building2,
          visible: permissions.includes("resources.manage"),
        },
      ],
    },
    {
      id: "platform",
      title: "Конструктор и данные",
      description: "Пользовательские сущности, макеты карточек, автоматизации и загрузка данных",
      items: [
        {
          id: "objects",
          title: "Пользовательские объекты",
          description: "Создание собственных сущностей CRM, настраиваемых полей и связей",
          path: "/settings/objects",
          icon: Box,
          visible: permissions.includes("objects.manage"),
        },
        {
          id: "views-layouts",
          title: "Макеты и виды",
          description: "Конструктор карточек, расположение полей, списки и фильтры",
          path: "/settings/views-layouts",
          icon: Columns3,
          visible: permissions.includes("views.manage") || permissions.includes("layouts.manage"),
        },
        {
          id: "workflows",
          title: "Автоматизации",
          description: "Триггеры, действия и сценарии работы без написания кода",
          path: "/settings/workflows",
          icon: GitBranch,
          visible: permissions.includes("workflow.manage") || permissions.includes("workflow.run"),
        },
        {
          id: "imports",
          title: "Импорт данных",
          description: "Пакетная загрузка клиентов, питомцев и прайс-листов из Excel/CSV",
          path: "/settings/imports",
          icon: FileUp,
          visible: permissions.includes("imports.manage"),
        },
      ],
    },
    {
      id: "access",
      title: "Доступ и интеграции",
      description: "Сотрудники, роли, внешние сервисы, телефония и интеграционный API",
      items: [
        {
          id: "access-roles",
          title: "Роли и полномочия",
          description: "Сотрудники, уровни доступа, назначение должностей и аудит действий",
          path: "/settings/access",
          icon: ShieldCheck,
          visible: permissions.includes("staff.manage"),
        },
        {
          id: "integrations",
          title: "Интеграции и телефония",
          description: "IP-телефония (Mango/MANGO OFFICE), UniSender, внешние вебхуки и AI",
          path: "/settings/integrations",
          icon: Plug,
          visible:
            permissions.includes("communications.manage") ||
            permissions.includes("telephony.manage") ||
            permissions.some((p) => ["ai.use", "ai.clinical", "ai.builder", "ai.manage"].includes(p)),
        },
        {
          id: "api",
          title: "Public API",
          description: "Ключи доступа, вебхуки, интеграционная документация REST API",
          path: "/settings/api",
          icon: KeyRound,
          visible: permissions.includes("api.manage"),
        },
      ],
    },
  ];

  const activeGroups = groups
    .map((g) => ({
      ...g,
      items: g.items.filter((item) => item.visible),
    }))
    .filter((g) => g.items.length > 0);

  return (
    <div className="w-full min-w-0 space-y-6 pb-12">
      {/* Шапка страницы */}
      <div className="border-b border-border/70 pb-4">
        <h1 className="text-xl font-bold tracking-tight text-foreground sm:text-2xl">
          Настройки клиники
        </h1>
        <p className="mt-1 text-xs text-muted-foreground sm:text-sm">
          Управление реквизитами организации, клиническими справочниками, конструктором сущностей и интеграциями
        </p>
      </div>

      {/* Сетка 2х2 из крупных блоков */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {activeGroups.map((group) => (
          <div
            key={group.id}
            className="flex flex-col rounded-2xl border border-border/80 bg-card p-6 shadow-xs transition-shadow duration-200 hover:shadow-md"
          >
            {/* Заголовок группы */}
            <div className="border-b border-border/60 pb-4">
              <h2 className="text-base font-semibold tracking-tight text-foreground">
                {group.title}
              </h2>
              <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
                {group.description}
              </p>
            </div>

            {/* Пункты группы в 1 колонку внутри карточки */}
            <div className="mt-4 flex flex-1 flex-col divide-y divide-border/40">
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.path)}
                    className="group flex items-center justify-between gap-4 py-3.5 px-2 -mx-2 rounded-xl text-left transition-all duration-150 hover:bg-muted/60 active:bg-muted"
                  >
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border/70 bg-muted/40 text-foreground transition-colors group-hover:border-primary/30 group-hover:bg-primary/10 group-hover:text-primary">
                        <Icon className="size-5" />
                      </div>
                      <div className="min-w-0 pt-0.5">
                        <div className="text-sm font-semibold text-foreground group-hover:text-primary transition-colors">
                          {item.title}
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground leading-relaxed line-clamp-1">
                          {item.description}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center pl-2 text-muted-foreground/30 transition-transform duration-150 group-hover:translate-x-1 group-hover:text-foreground">
                      <ArrowRight className="size-4" />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
