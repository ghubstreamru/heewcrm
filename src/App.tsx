import React, { Suspense, lazy } from 'react';
import { AuthProvider, useAuth } from '@/context/auth-context';
import { LoginForm } from '@/components/auth/login-form';
import { SuperAdminDashboard } from '@/components/dashboard/super-admin';
import { OwnerDashboard } from '@/components/dashboard/owner-dashboard';
import { Button } from '@/components/ui/button';
import { Toaster } from '@/components/ui/sonner';

// Портал владельца лениво подгружается только для роли client —
// так библиотека анимаций motion не попадает в общий бандл CRM.
const OwnerPortalPage = lazy(() => import('@/components/portal/owner-portal-page').then((m) => ({ default: m.OwnerPortalPage })));
const PortalActivationPage = lazy(() => import('@/components/portal/portal-activation-page').then((m) => ({ default: m.PortalActivationPage })));
const StatusPage = lazy(() => import('@/components/status/status-page').then((m) => ({ default: m.StatusPage })));
const PartnerDeveloperPortalPage = lazy(() => import('@/components/partners/partner-developer-portal-page').then((m) => ({ default: m.PartnerDeveloperPortalPage })));
const PartnerLandingPage = lazy(() => import('@/components/partners/partner-landing-page').then((m) => ({ default: m.PartnerLandingPage })));
const NotFoundPage = lazy(() => import('@/components/not-found-page').then((m) => ({ default: m.NotFoundPage })));
const PublicKnowledgeBase = lazy(() => import('@/components/knowledge-base/public-knowledge-base').then((m) => ({ default: m.PublicKnowledgeBase })));

import { matchRoute, isKnownPath, normalizePath as normPath } from '@/lib/router';

// Определение текущего портала по пути URL через паттерн-роутер
const getPortalType = (): 'admin' | 'client' | 'clinic' => {
  const path = normPath(window.location.pathname);
  if (matchRoute('/backoffice2/*', path)) return 'admin';
  if (matchRoute('/client-portal/*', path)) return 'client';
  return 'clinic'; // Путь '/' или любой другой — для владельцев и врачей
};

const AppContent: React.FC = () => {
  const {
    user,
    logout,
    isAuthLoading,
    isImpersonating,
    stopImpersonation,
    isPlatformStaff,
    availableWorkspaces,
    switchWorkspace,
  } = useAuth();
  const portalType = getPortalType();

  // Публичная страница статуса: status.heew.ru или путь /status
  const isStatusPage =
    window.location.hostname === 'status.heew.ru' ||
    matchRoute('/status/*', window.location.pathname);

  // Портал разработчиков и партнёров: partner.heew.ru или путь /partner
  const isPartnerPage =
    window.location.hostname === 'partner.heew.ru' ||
    window.location.hostname.startsWith('partner.') ||
    matchRoute('/partner/*', window.location.pathname);

  const isPortalActivation = matchRoute('/portal/activate/*', window.location.pathname);
  const isDocsPage = matchRoute('/docs/*', window.location.pathname);
  const is404Page = matchRoute('/404', window.location.pathname);
  const isUnknownRoute = !isKnownPath(window.location.pathname);

  // Платформенное рабочее пространство (если пользователь сотрудник платформы и сейчас находится в клинике)
  const platformWorkspace = availableWorkspaces.find(
    (w) => ['super_admin', 'tech_support_l1', 'tech_support_l2', 'tech_support_l3'].includes(w.role)
  );

  // Запрет индексации партнёрского контура поисковыми системами
  React.useEffect(() => {
    if (isPartnerPage) {
      let meta = document.querySelector('meta[name="robots"]');
      if (!meta) {
        meta = document.createElement('meta');
        meta.setAttribute('name', 'robots');
        document.head.appendChild(meta);
      }
      meta.setAttribute('content', 'noindex, nofollow, noarchive');
    }
  }, [isPartnerPage]);

  // Автоматический редирект и синхронизация URL в зависимости от роли пользователя
  React.useEffect(() => {
    if (!user || isAuthLoading || isImpersonating) return;
    if (isPortalActivation) return;
    if (isPartnerPage) return;
    if (is404Page || isUnknownRoute || isDocsPage || normPath(window.location.pathname) === '/') return;

    const currentPath = window.location.pathname;
    if (['super_admin', 'tech_support_l1', 'tech_support_l2', 'tech_support_l3'].includes(user.role)) {
      if (currentPath === '/login') {
        window.history.replaceState(null, '', '/backoffice2');
      }
    } else if (user.role === 'client') {
      if (currentPath === '/login') {
        window.history.replaceState(null, '', '/client-portal');
      }
    } else {
      // Клинический персонал: если пользователь оказался на платформенных или клиентских путях
      if (currentPath === '/backoffice2' || currentPath.startsWith('/client-portal') || currentPath === '/login') {
        window.history.replaceState(null, '', '/dashboard');
      }
    }
  }, [user, isAuthLoading, isImpersonating, isPartnerPage, isPortalActivation, isDocsPage, is404Page, isUnknownRoute]);

  // Выделенная страница 404
  if (is404Page) {
    return (
      <Suspense fallback={<div className="flex min-h-screen items-center justify-center bg-white text-sm text-zinc-500">Загрузка...</div>}>
        <NotFoundPage />
      </Suspense>
    );
  }

  // Публичная страница статуса доступна без авторизации
  if (isStatusPage) {
    return (
      <Suspense fallback={<div className="flex min-h-screen items-center justify-center bg-[#f7f6f3] text-sm text-zinc-500">Загружаем состояние сервисов...</div>}>
        <StatusPage />
      </Suspense>
    );
  }

  // Страница самостоятельной активации кабинета владельца
  if (isPortalActivation) {
    return (
      <Suspense fallback={<div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">Загрузка формы активации...</div>}>
        <PortalActivationPage />
      </Suspense>
    );
  }

  // Выделенный портал разработчиков и партнёров (partner.heew.ru или /partner)
  if (isPartnerPage) {
    if (isAuthLoading) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">
          Проверяем авторизацию в партнёрском портале...
        </div>
      );
    }

    if (!user) {
      return (
        <Suspense fallback={<div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">Загрузка страницы...</div>}>
          <PartnerLandingPage />
        </Suspense>
      );
    }

    return (
      <div className="min-h-screen bg-background flex flex-col">
        <header className="sticky top-0 z-40 border-b border-border/80 bg-background/95 backdrop-blur px-4 sm:px-8 py-3 flex items-center justify-between shadow-xs">
          <div className="flex items-center gap-3">
            <a href="/" className="flex items-center gap-2">
              <img src="/favicon.svg" alt="Heew" className="size-6" />
              <span className="font-bold text-sm tracking-tight text-foreground">Heew</span>
            </a>
            <span className="h-4 w-px bg-border" />
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold text-foreground">Partners & Developers</span>
              <span className="px-1.5 py-0.2 rounded bg-primary/10 text-primary font-mono text-[10px] font-semibold">
                Portal
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden sm:flex flex-col text-right">
              <span className="text-xs font-semibold text-foreground leading-tight">{user.name}</span>
              <span className="text-[11px] text-muted-foreground font-mono">{user.username}</span>
            </div>

            <Button
              variant="outline"
              size="sm"
              onClick={() => void logout()}
              className="h-8 text-xs px-3"
            >
              Выйти
            </Button>
          </div>
        </header>

        <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6">
          <Suspense fallback={<div className="flex min-h-[40vh] items-center justify-center text-xs text-muted-foreground">Загрузка консоли разработчика...</div>}>
            <PartnerDeveloperPortalPage />
          </Suspense>
        </main>
      </div>
    );
  }

  if (isAuthLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">
        Проверяем сессию...
      </div>
    );
  }

  if (isUnknownRoute) {
    return (
      <Suspense fallback={<div className="flex min-h-screen items-center justify-center bg-white text-sm text-zinc-500">Загрузка...</div>}>
        <NotFoundPage />
      </Suspense>
    );
  }

  if (isDocsPage) {
    return (
      <Suspense fallback={<div className="flex min-h-screen items-center justify-center bg-white text-sm text-zinc-500">Загружаем документацию...</div>}>
        <PublicKnowledgeBase />
      </Suspense>
    );
  }

  // Главная и информационные страницы доступны также при действующей сессии.
  if (['/', '/pricing', '/comparison', '/about', '/features'].includes(normPath(window.location.pathname))) {
    return <LoginForm portalType="clinic" />;
  }

  // Если пользователь не авторизован
  if (!user) {
    return <LoginForm portalType={portalType} />;
  }

  // Роли: локализация
  const roleNames: Record<string, string> = {
    super_admin: 'Супер Администратор платформы',
    tech_support_l1: 'Техподдержка L1 (Базовый уровень)',
    tech_support_l2: 'Техподдержка L2 (Телеметрия и очереди)',
    tech_support_l3: 'Техподдержка L3 (Старший SRE)',
    clinic_owner: 'Владелец ветеринарной клиники',
    manager: 'Управляющий клиники',
    chief_doctor: 'Главный ветеринарный врач',
    doctor: 'Ветеринарный врач',
    hospital_doctor: 'Врач стационара',
    assistant: 'Ассистент ветеринарного врача',
    laboratory: 'Сотрудник лаборатории',
    registrar: 'Администратор (Регистратор)',
    cashier: 'Кассир',
    groomer: 'Грумер',
    accountant: 'Бухгалтер',
    inventory_manager: 'Заведующий складом',
    client: 'Клиент клиники',
  };

  const workspaceLabel = user.clinic_name || (user.subdomain ? `Клиника ${user.subdomain}` : 'Heew');

  // --- МАРШРУТИЗАЦИЯ ПО РОЛЯМ ---
  
  // Если мы в режиме имперсонации (вход Супер-админа от имени клиники)
  if (isImpersonating) {
    return (
      <div className="min-h-screen bg-background flex flex-col">
        {/* Премиальная панель имперсонации (Zero-Emoji Standard) */}
        <div className="w-full bg-amber-500 dark:bg-amber-600 text-amber-950 dark:text-amber-50 px-4 py-2 text-xs sm:text-sm font-semibold flex flex-col sm:flex-row justify-between items-center gap-2 border-b border-amber-600/20 shadow-md sticky top-0 z-50 animate-slide-down">
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded bg-amber-950/20 dark:bg-amber-50/20 font-mono font-bold text-[11px] uppercase tracking-wider">
              [РЕЖИМ ПРОСМОТРА]
            </span>
            <span>
              Вы вошли от имени <strong>{user.name}</strong> ({user.role_name || roleNames[user.role] || user.role}) — {workspaceLabel}
            </span>
          </div>
          <Button 
            size="sm" 
            variant="secondary" 
            onClick={stopImpersonation}
            className="bg-background text-foreground hover:bg-muted font-bold h-7 px-3 text-xs shadow active:scale-[0.97]"
          >
            Вернуться в панель Супер Админа
          </Button>
        </div>

        {/* Боевой экран клиники или кабинет клиента */}
        <div className="flex-1">
          {user.role === 'client' ? (
            <Suspense
              fallback={
                <div className="flex min-h-[50vh] items-center justify-center bg-[#f7f7f4] text-[#17191c]">
                  <div className="flex flex-col items-center gap-3 text-muted-foreground">
                    <img src="/favicon.svg" alt="Heew" className="size-8 animate-pulse" />
                    <span className="text-sm">Открываем кабинет…</span>
                  </div>
                </div>
              }
            >
              <OwnerPortalPage />
            </Suspense>
          ) : (
            <OwnerDashboard />
          )}
        </div>
      </div>
    );
  }

  // 1. Портал сотрудников платформы (Супер-администратор и Техподдержка L1-L3)
  if (isPlatformStaff) {
    return (
      <>
        <SuperAdminDashboard />
        <Toaster position="top-right" richColors />
      </>
    );
  }

  // 2. Портал клиентов клиники
  if (user.role === 'client') {
    return (
      <Suspense
        fallback={
          <div className="flex min-h-screen items-center justify-center bg-[#f7f7f4] text-[#17191c]">
            <div className="flex flex-col items-center gap-3 text-muted-foreground">
              <img src="/favicon.svg" alt="Heew" className="size-8 animate-pulse" />
              <span className="text-sm">Открываем кабинет…</span>
            </div>
          </div>
        }
      >
        <OwnerPortalPage />
      </Suspense>
    );
  }

  // 3. Рабочий кабинет ветеринарной клиники (Владелец, Врач, Администратор)
  // Если у пользователя есть платформенный доступ, отображаем панель быстрого возврата в админку
  if (platformWorkspace && platformWorkspace.id !== user.id) {
    return (
      <div className="min-h-screen bg-background flex flex-col">
        <div className="w-full bg-primary/10 dark:bg-primary/20 text-primary-foreground px-4 py-2 text-xs sm:text-sm font-semibold flex flex-col sm:flex-row justify-between items-center gap-2 border-b border-primary/30 shadow-sm sticky top-0 z-50">
          <div className="flex items-center gap-2 text-foreground">
            <span className="px-2 py-0.5 rounded bg-primary/20 text-primary font-mono font-bold text-[11px] uppercase tracking-wider">
              {user.is_sandbox ? '[ТЕСТОВАЯ ПЕСОЧНИЦА]' : '[РАБОЧИЙ КАБИНЕТ]'}
            </span>
            <span>
              Кабинет клиники: <strong>{workspaceLabel}</strong> ({user.role_name || roleNames[user.role] || user.role})
            </span>
          </div>
          <Button
            size="sm"
            variant="default"
            onClick={() => switchWorkspace(platformWorkspace.id)}
            className="font-bold h-7 px-3 text-xs shadow active:scale-[0.97]"
          >
            Вернуться в панель управления платформой
          </Button>
        </div>
        <div className="flex-1">
          <OwnerDashboard />
        </div>
      </div>
    );
  }

  return <OwnerDashboard />;
};

const App: React.FC = () => {
  return (
    <AuthProvider>
      <AppContent />
      <Toaster position="top-right" richColors />
    </AuthProvider>
  );
};

export default App;
