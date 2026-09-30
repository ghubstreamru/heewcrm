import React, { useState, useEffect } from 'react';
import { useAuth } from '@/context/auth-context';
import { Button } from '@/components/ui/button';
import {
  LayoutDashboard,
  Building2,
  Users,
  Bot,
  Activity,
  Settings2,
  LogOut,
  Menu,
  X,
  ShieldCheck,
  FileText,
  BookOpen,
  LineChart,
  CreditCard,
  Zap,
  Blocks,
  HardDrive,
  LifeBuoy,
} from 'lucide-react';
import { PlatformOverviewTab } from './overview/platform-overview-tab';
import { ClinicsManagementTab } from './clinics/clinics-management-tab';
import { UsersManagementTab } from './users/users-management-tab';
import { BillingManagementTab } from './billing/billing-management-tab';
import { ExtensionsModerationTab } from './extensions/extensions-moderation-tab';
import { AiPlatformSettings } from './ai-platform-settings';
import { SystemHealthTab } from './system/system-health-tab';
import { PlatformSettingsTab } from './settings/platform-settings-tab';
import { PlatformAuditTab } from './audit/platform-audit-tab';
import { AdminKnowledgeHub } from './wiki/admin-knowledge-hub';
import { TelemetryTab } from './telemetry/telemetry-tab';
import { IncidentsTab } from './incidents/incidents-tab';
import { StatusManagementTab } from './status/status-management-tab';
import { SupportTicketsPage } from '@/components/support/support-tickets-page';

export const AdminShell: React.FC = () => {
  const {
    user,
    logout,
    impersonateUser,
    availableWorkspaces,
    switchWorkspace,
    provisionSandbox,
    isSuperAdmin,
    isSupportL2,
    isSupportL3,
  } = useAuth();
  const [activeTab, setActiveTab] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      return params.get('tab') || 'overview';
    }
    return 'overview';
  });
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isCreatingSandbox, setIsCreatingSandbox] = useState(false);

  // Синхронизация таба при изменении URL
  useEffect(() => {
    const handlePopState = () => {
      const params = new URLSearchParams(window.location.search);
      const tabFromUrl = params.get('tab');
      if (tabFromUrl && tabFromUrl !== activeTab) {
        setActiveTab(tabFromUrl);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [activeTab]);

  // Состояния для быстрых действий
  const [isCreateClinicOpen, setIsCreateClinicOpen] = useState(false);
  const [isCreateUserOpen, setIsCreateUserOpen] = useState(false);

  // Поиск тестовой клиники сотрудника
  const mySandboxWorkspace = availableWorkspaces.find(
    (w) => (w.is_sandbox || w.role === 'clinic_owner' || w.role === 'doctor') && w.id !== user?.id
  );

  const handleOpenOrCreateSandbox = async () => {
    if (mySandboxWorkspace) {
      await switchWorkspace(mySandboxWorkspace.id);
    } else {
      setIsCreatingSandbox(true);
      const res = await provisionSandbox();
      setIsCreatingSandbox(false);
      if (res.success && res.membership) {
        await switchWorkspace(res.membership.id);
      }
    }
  };

  // Ролевая фильтрация навигации (4 логических блока Control Plane)
  const allNavSections = [
    {
      title: 'Тенанты и Бизнес',
      items: [
        { id: 'support', label: 'Обращения', icon: LifeBuoy, minRole: 'tech_support_l1' },
        { id: 'overview', label: 'Сводка платформы', icon: LayoutDashboard, minRole: 'tech_support_l1' },
        { id: 'clinics', label: 'Клиники', icon: Building2, minRole: 'tech_support_l1' },
        { id: 'billing', label: 'Биллинг и Финансы', icon: CreditCard, minRole: 'tech_support_l2' },
        { id: 'extensions', label: 'Расширения и ключи', icon: Blocks, minRole: 'tech_support_l2' },
        { id: 'directory', label: 'Пользователи клиник', icon: Users, minRole: 'tech_support_l1' },
      ],
    },
    {
      title: 'Инфраструктура & SRE',
      items: [
        { id: 'status', label: 'Страница статуса', icon: Activity, minRole: 'tech_support_l2' },
        { id: 'incidents', label: 'Инциденты & Алерты', icon: Zap, minRole: 'tech_support_l1' },
        { id: 'telemetry', label: 'Логи и Метрики', icon: LineChart, minRole: 'tech_support_l2' },
        { id: 'system', label: 'Система & Хранилище', icon: HardDrive, minRole: 'tech_support_l2' },
      ],
    },
    {
      title: 'ИИ и Безопасность',
      items: [
        { id: 'ai', label: 'AI Платформа', icon: Bot, minRole: 'tech_support_l3' },
        { id: 'staff', label: 'Команда платформы', icon: ShieldCheck, minRole: 'super_admin' },
        { id: 'audit', label: 'Журнал аудита', icon: FileText, minRole: 'tech_support_l2' },
      ],
    },
    {
      title: 'Платформа',
      items: [
        { id: 'settings', label: 'Системные настройки', icon: Settings2, minRole: 'super_admin' },
        { id: 'wiki', label: 'База знаний & Wiki', icon: BookOpen, minRole: 'tech_support_l1' },
      ],
    },
  ];

  const roleLevel = isSuperAdmin ? 4 : isSupportL3 ? 3 : isSupportL2 ? 2 : 1;
  const roleMinLevels: Record<string, number> = {
    tech_support_l1: 1,
    tech_support_l2: 2,
    tech_support_l3: 3,
    super_admin: 4,
  };

  const navSections = allNavSections
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => roleLevel >= (roleMinLevels[item.minRole] || 4)),
    }))
    .filter((section) => section.items.length > 0);

  const handleTabChange = (tabId: string, additionalParams?: Record<string, string>) => {
    setActiveTab(tabId);
    setIsMobileMenuOpen(false);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', tabId);
      if (additionalParams) {
        Object.entries(additionalParams).forEach(([k, v]) => url.searchParams.set(k, v));
      } else if (tabId !== 'incidents') {
        url.searchParams.delete('id');
      }
      window.history.pushState({}, '', url.toString());
    }
  };

  const getActiveTabTitle = () => {
    for (const section of navSections) {
      const found = section.items.find((i) => i.id === activeTab);
      if (found) return found.label;
    }
    return 'Управление платформой';
  };

  const roleBadgeLabel = isSuperAdmin
    ? 'Суперадминистратор'
    : isSupportL3
    ? 'Поддержка, уровень 3'
    : isSupportL2
    ? 'Поддержка, уровень 2'
    : 'Поддержка, уровень 1';

  return (
    <div className={`${activeTab === 'support' ? 'h-screen overflow-hidden' : 'min-h-screen overflow-x-hidden'} bg-slate-50/70 text-foreground flex dark:bg-zinc-950`}>
      {/* Мобильная подложка */}
      {isMobileMenuOpen && (
        <button
          className="fixed inset-0 z-40 bg-black/50 lg:hidden backdrop-blur-xs transition-opacity"
          aria-label="Закрыть меню"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}

      {/* Фиксированный левый сайдбар (High-Density Enterprise) */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-60 border-r border-border/80 bg-card flex flex-col justify-between transition-transform duration-200 lg:translate-x-0 ${
          isMobileMenuOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="flex flex-col h-full overflow-hidden">
          {/* Логотип и брендинг */}
          <div className="flex h-12 items-center justify-between border-b border-border/70 px-4 shrink-0 bg-card">
            <div className="flex items-center gap-2.5">
              <img src="/favicon.svg" alt="" className="size-6 shrink-0" />
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-bold tracking-tight text-foreground">Heew</span>
                <span className="text-[10px] font-mono text-muted-foreground font-semibold uppercase tracking-wider">
                  CP
                </span>
                <span className="px-1.5 py-0.5 text-[9px] font-mono font-bold rounded bg-primary/10 text-primary uppercase">
                  {roleBadgeLabel}
                </span>
              </div>
            </div>
            {isMobileMenuOpen && (
              <button
                onClick={() => setIsMobileMenuOpen(false)}
                className="lg:hidden p-1 rounded text-muted-foreground hover:bg-muted"
                aria-label="Закрыть"
              >
                <X className="size-4" />
              </button>
            )}
          </div>

          {/* Быстрый доступ к тестовой песочнице */}
          <div className="p-2 border-b border-border/60 bg-muted/20">
            <Button
              variant="outline"
              size="sm"
              onClick={handleOpenOrCreateSandbox}
              disabled={isCreatingSandbox}
              className="w-full justify-start text-[11px] font-medium gap-2 border-border/70 hover:bg-muted h-7 px-2 rounded"
            >
              <Building2 className="size-3.5 shrink-0 text-primary" />
              <span className="truncate">
                {isCreatingSandbox
                  ? 'Создаем песочницу...'
                  : mySandboxWorkspace
                  ? `Песочница: ${mySandboxWorkspace.clinic_name || mySandboxWorkspace.subdomain}`
                  : 'Создать тест-клинику'}
              </span>
            </Button>
          </div>

          {/* Навигационное дерево (High-Density) */}
          <nav className="flex-1 space-y-4 overflow-y-auto p-2" aria-label="Основная навигация">
            {navSections.map((section) => (
              <div key={section.title} className="space-y-0.5">
                <p className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70">
                  {section.title}
                </p>
                <div className="space-y-0.5">
                  {section.items.map((item) => {
                    const Icon = item.icon;
                    const isActive = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleTabChange(item.id)}
                        className={`flex h-7.5 w-full items-center gap-2 rounded px-2 text-left text-xs font-medium transition-colors ${
                          isActive
                            ? 'bg-primary/10 text-primary font-semibold border-l-2 border-primary pl-1.5'
                            : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                        }`}
                      >
                        <Icon className={`size-3.5 shrink-0 ${isActive ? 'text-primary' : 'text-muted-foreground'}`} />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>

          {/* Нижний блок: статус изоляции и профиль администратора */}
          <div className="p-2 border-t border-border/70 bg-card shrink-0 space-y-2">
            <div className="px-2 py-1 rounded bg-emerald-500/10 border border-emerald-500/20 flex items-center gap-1.5">
              <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
              <p className="text-[10px] font-mono text-emerald-700 dark:text-emerald-400 font-semibold truncate">
                Изоляция активна
              </p>
            </div>

            <div className="flex items-center justify-between gap-1.5 px-1 pt-1">
              <div className="flex items-center gap-2 min-w-0">
                <div className="size-6 rounded bg-primary/10 border border-primary/20 flex items-center justify-center text-primary font-bold text-[11px] shrink-0 font-mono">
                  {user?.name?.[0] || 'A'}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-foreground truncate">{user?.name || 'Администратор'}</p>
                  <p className="text-[10px] text-muted-foreground font-mono truncate">@{user?.username}</p>
                </div>
              </div>

              <Button
                variant="ghost"
                size="sm"
                onClick={logout}
                title="Выйти из аккаунта"
                className="size-7 p-0 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded shrink-0"
              >
                <LogOut className="size-3.5" />
              </Button>
            </div>
          </div>
        </div>
      </aside>

      {/* Основная рабочая зона */}
      <div className="lg:pl-60 flex-1 flex flex-col min-w-0">
        {/* Верхний Header (48px) */}
        <header className="sticky top-0 z-30 flex h-12 items-center justify-between border-b border-border/80 bg-card/95 px-4 sm:px-6 backdrop-blur-xs">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setIsMobileMenuOpen(true)}
              className="lg:hidden p-1 rounded border border-border/60 text-muted-foreground hover:bg-muted"
              aria-label="Открыть меню"
            >
              <Menu className="size-4" />
            </button>
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground truncate">
              <span>Платформа</span>
              <span>/</span>
              <span className="text-foreground font-semibold truncate">{getActiveTabTitle()}</span>
            </div>
          </div>

          {/* Системный статус и переключатель справочника */}
          <div className="flex items-center gap-3">
            <div className="hidden sm:flex items-center gap-1.5 px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 dark:text-emerald-400 text-[11px] font-mono">
              <span className="size-1.5 rounded-full bg-emerald-500" />
              <span>Все системы в норме</span>
            </div>

            <Button
              variant="outline"
              size="sm"
              onClick={() => handleTabChange('wiki')}
              className={`h-7 text-xs font-medium gap-1 px-2 rounded border-border/70 ${activeTab === 'wiki' ? 'bg-primary/10 text-primary border-primary/30' : ''}`}
            >
              <BookOpen className="size-3" />
              <span className="hidden sm:inline">База знаний</span>
            </Button>
          </div>
        </header>

        {/* Контентная область */}
        <main className={activeTab === 'support' ? 'h-[calc(100vh-3rem)] min-h-0 w-full overflow-hidden p-0' : 'flex-1 w-full p-4 sm:p-6'}>
          {activeTab === 'overview' && (
            <PlatformOverviewTab
              onNavigateTab={handleTabChange}
              onOpenCreateClinic={() => {
                setActiveTab('clinics');
                setIsCreateClinicOpen(true);
              }}
              onOpenCreateUser={() => {
                setActiveTab('staff');
                setIsCreateUserOpen(true);
              }}
            />
          )}

          {activeTab === 'support' && <SupportTicketsPage platform />}

          {activeTab === 'clinics' && (
            <ClinicsManagementTab
              onImpersonate={impersonateUser}
              isCreateOpen={isCreateClinicOpen}
              onCloseCreate={() => setIsCreateClinicOpen(false)}
            />
          )}

          {activeTab === 'billing' && <BillingManagementTab />}

          {activeTab === 'extensions' && <ExtensionsModerationTab />}

          {(activeTab === 'directory' || activeTab === 'users' || activeTab === 'staff') && (
            <UsersManagementTab
              onImpersonate={impersonateUser}
              isCreateOpen={isCreateUserOpen}
              onCloseCreate={() => setIsCreateUserOpen(false)}
              initialFilter={activeTab === 'staff' ? 'staff' : activeTab === 'directory' ? 'tenants' : 'all'}
            />
          )}

          {activeTab === 'incidents' && <IncidentsTab onNavigateTab={handleTabChange} />}

          {activeTab === 'status' && <StatusManagementTab />}

          {activeTab === 'telemetry' && <TelemetryTab />}

          {activeTab === 'ai' && (
            <div className="space-y-4 animate-fade-in">
              <AiPlatformSettings />
            </div>
          )}

          {activeTab === 'audit' && <PlatformAuditTab />}

          {activeTab === 'system' && <SystemHealthTab />}

          {activeTab === 'settings' && <PlatformSettingsTab />}

          {activeTab === 'wiki' && <AdminKnowledgeHub />}
        </main>
      </div>
    </div>
  );
};
