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
  Layers,
  Plus,
  BookOpen,
  LineChart,
} from 'lucide-react';
import { PlatformOverviewTab } from './overview/platform-overview-tab';
import { ClinicsManagementTab } from './clinics/clinics-management-tab';
import { UsersManagementTab } from './users/users-management-tab';
import { AiPlatformSettings } from './ai-platform-settings';
import { SystemHealthTab } from './system/system-health-tab';
import { PlatformSettingsTab } from './settings/platform-settings-tab';
import { PlatformAuditTab } from './audit/platform-audit-tab';
import { BackgroundJobsTab } from './jobs/background-jobs-tab';
import { AdminWikiTab } from './wiki/admin-wiki-tab';
import { TelemetryTab } from './telemetry/telemetry-tab';
import { IncidentsTab } from './incidents/incidents-tab';
import { Zap } from 'lucide-react';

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

  // Ролевая фильтрация навигации
  const allNavSections = [
    {
      title: 'Управление платформой',
      items: [
        { id: 'overview', label: 'Сводка платформы', icon: LayoutDashboard, minRole: 'tech_support_l1' },
        { id: 'clinics', label: 'Клиники (Tenants)', icon: Building2, minRole: 'tech_support_l1' },
        { id: 'users', label: 'Пользователи и доступ', icon: Users, minRole: 'super_admin' },
      ],
    },
    {
      title: 'Инфраструктура и AI',
      items: [
        { id: 'incidents', label: 'Инциденты & Автохилинг', icon: Zap, minRole: 'tech_support_l1' },
        { id: 'telemetry', label: 'Метрики & Логи (Loki)', icon: LineChart, minRole: 'tech_support_l2' },
        { id: 'ai', label: 'AI Платформа & Модели', icon: Bot, minRole: 'tech_support_l3' },
        { id: 'jobs', label: 'Фоновые задачи & Очереди', icon: Layers, minRole: 'tech_support_l2' },
        { id: 'audit', label: 'Журнал аудита', icon: FileText, minRole: 'tech_support_l2' },
        { id: 'system', label: 'Здоровье БД & SQLite', icon: Activity, minRole: 'tech_support_l3' },
      ],
    },
    {
      title: 'Конфигурация и Справка',
      items: [
        { id: 'settings', label: 'Настройки платформы', icon: Settings2, minRole: 'super_admin' },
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
    ? 'Super Admin'
    : isSupportL3
    ? 'Support L3'
    : isSupportL2
    ? 'Support L2'
    : 'Support L1';

  return (
    <div className="min-h-screen overflow-x-hidden bg-zinc-50/60 dark:bg-background text-foreground">
      {/* Мобильная подложка */}
      {isMobileMenuOpen && (
        <button
          className="fixed inset-0 z-40 bg-black/50 lg:hidden backdrop-blur-sm transition-opacity"
          aria-label="Закрыть меню"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}

      {/* Фиксированный левый сайдбар */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-64 border-r border-border/80 bg-card flex flex-col justify-between transition-transform duration-200 lg:translate-x-0 ${
          isMobileMenuOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="flex flex-col h-full overflow-hidden">
          {/* Логотип и заголовок */}
          <div className="flex h-16 items-center justify-between border-b border-border/80 px-5 shrink-0 bg-card">
            <div className="flex items-center gap-3">
              <img src="/favicon.svg" alt="" className="size-8 shrink-0 drop-shadow-sm" />
              <div>
                <div className="flex items-center gap-1.5">
                  <p className="text-base font-black text-foreground tracking-tight">Heew</p>
                  <span className="px-1.5 py-0.2 text-[9px] font-black rounded bg-primary/10 text-primary border border-primary/20 uppercase tracking-widest">
                    {roleBadgeLabel}
                  </span>
                </div>
                <p className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider">
                  Control Plane
                </p>
              </div>
            </div>
            {isMobileMenuOpen && (
              <button
                onClick={() => setIsMobileMenuOpen(false)}
                className="lg:hidden p-1 rounded-lg text-muted-foreground hover:bg-muted"
                aria-label="Закрыть"
              >
                <X className="size-5" />
              </button>
            )}
          </div>

          {/* Быстрый доступ к тестовой клинике / песочнице */}
          <div className="p-3 border-b border-border/60 bg-muted/10">
            <Button
              variant="outline"
              size="sm"
              onClick={handleOpenOrCreateSandbox}
              disabled={isCreatingSandbox}
              className="w-full justify-start text-xs font-semibold gap-2 border-primary/30 text-primary hover:bg-primary/10 h-8.5 rounded-xl shadow-2xs"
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

          {/* Навигационное дерево */}
          <nav className="flex-1 space-y-5 overflow-y-auto p-3" aria-label="Основная навигация">
            {navSections.map((section) => (
              <div key={section.title} className="space-y-1">
                <p className="px-3 text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground/75 mb-1.5">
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
                        className={`flex min-h-9 w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold transition-all ${
                          isActive
                            ? 'bg-zinc-900 text-white shadow-sm dark:bg-zinc-100 dark:text-zinc-900'
                            : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground'
                        }`}
                      >
                        <Icon className={`size-4 shrink-0 ${isActive ? 'text-inherit' : 'text-primary'}`} />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>

          {/* Нижний блок: статус изоляции и профиль */}
          <div className="p-3 border-t border-border/80 bg-muted/20 space-y-3 shrink-0">
            <div className="px-3 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center gap-2">
              <ShieldCheck className="size-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <div className="min-w-0">
                <p className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300 truncate">
                  Изоляция активна
                </p>
                <p className="text-[9px] text-muted-foreground truncate">Строгий tenant-boundary</p>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 px-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className="size-8 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center text-primary font-bold text-xs shrink-0">
                  {user?.name?.[0] || 'A'}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-foreground truncate">{user?.name || 'Администратор'}</p>
                  <p className="text-[10px] text-muted-foreground font-mono truncate">@{user?.username}</p>
                </div>
              </div>

              <Button
                variant="ghost"
                size="sm"
                onClick={logout}
                title="Выйти из аккаунта"
                className="size-8 p-0 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-lg shrink-0"
              >
                <LogOut className="size-4" />
              </Button>
            </div>
          </div>
        </div>
      </aside>

      {/* Основная рабочая зона */}
      <div className="lg:pl-64 flex flex-col min-h-screen">
        {/* Верхняя шапка */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-border/80 bg-card/90 px-4 sm:px-8 backdrop-blur-md">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setIsMobileMenuOpen(true)}
              className="lg:hidden p-1.5 rounded-lg border border-border/60 text-muted-foreground hover:bg-muted"
              aria-label="Открыть меню"
            >
              <Menu className="size-5" />
            </button>
            <div>
              <div className="flex items-center gap-2 text-xs text-muted-foreground font-medium">
                <span>Платформа</span>
                <span>/</span>
                <span className="text-foreground font-bold">{getActiveTabTitle()}</span>
              </div>
              <h1 className="text-sm sm:text-base font-black text-foreground tracking-tight">
                {getActiveTabTitle()}
              </h1>
            </div>
          </div>

          {/* Быстрые действия в шапке */}
          <div className="flex items-center gap-2 sm:gap-3">
            <Button
              variant="outline"
              size="sm"
              onClick={handleOpenOrCreateSandbox}
              disabled={isCreatingSandbox}
              className="h-8 text-xs font-semibold gap-1.5 rounded-lg border-primary/30 text-primary hover:bg-primary/10"
            >
              <Building2 className="size-3.5" />
              <span className="hidden md:inline">
                {mySandboxWorkspace ? 'Тестовая клиника' : 'Создать тест-клинику'}
              </span>
              <span className="md:hidden">Клиника</span>
            </Button>

            <Button
              variant="outline"
              size="sm"
              onClick={() => setActiveTab('wiki')}
              className={`h-8 text-xs font-semibold gap-1.5 rounded-lg ${activeTab === 'wiki' ? 'bg-primary/10 text-primary border-primary/30' : ''}`}
            >
              <BookOpen className="size-3.5" />
              База знаний
            </Button>

            {isSuperAdmin && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setActiveTab('users');
                    setIsCreateUserOpen(true);
                  }}
                  className="h-8 text-xs font-semibold gap-1.5 rounded-lg hidden sm:inline-flex"
                >
                  <Plus className="size-3.5" />
                  Пользователь
                </Button>

                <Button
                  size="sm"
                  onClick={() => {
                    setActiveTab('clinics');
                    setIsCreateClinicOpen(true);
                  }}
                  className="h-8 text-xs font-bold gap-1.5 bg-primary text-primary-foreground rounded-lg shadow-sm hover:bg-primary/90"
                >
                  <Plus className="size-3.5" />
                  Новая клиника
                </Button>
              </>
            )}
          </div>
        </header>

        {/* Контент страницы */}
        <main className="flex-1 p-4 sm:p-8 w-full max-w-[1600px] mx-auto space-y-6">
          {activeTab === 'overview' && (
            <PlatformOverviewTab
              onNavigateTab={handleTabChange}
              onOpenCreateClinic={() => {
                setActiveTab('clinics');
                setIsCreateClinicOpen(true);
              }}
              onOpenCreateUser={() => {
                setActiveTab('users');
                setIsCreateUserOpen(true);
              }}
            />
          )}

          {activeTab === 'clinics' && (
            <ClinicsManagementTab
              onImpersonate={impersonateUser}
              isCreateOpen={isCreateClinicOpen}
              onCloseCreate={() => setIsCreateClinicOpen(false)}
            />
          )}

          {activeTab === 'users' && (
            <UsersManagementTab
              onImpersonate={impersonateUser}
              isCreateOpen={isCreateUserOpen}
              onCloseCreate={() => setIsCreateUserOpen(false)}
            />
          )}

          {activeTab === 'incidents' && <IncidentsTab onNavigateTab={handleTabChange} />}

          {activeTab === 'telemetry' && <TelemetryTab />}

          {activeTab === 'ai' && (
            <div className="space-y-6 animate-fade-in">
              <AiPlatformSettings />
            </div>
          )}

          {activeTab === 'audit' && <PlatformAuditTab />}

          {activeTab === 'jobs' && <BackgroundJobsTab />}

          {activeTab === 'system' && <SystemHealthTab />}

          {activeTab === 'settings' && <PlatformSettingsTab />}

          {activeTab === 'wiki' && <AdminWikiTab />}
        </main>
      </div>
    </div>
  );
};
