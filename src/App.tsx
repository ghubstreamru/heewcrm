import React from 'react';
import { AuthProvider, useAuth } from '@/context/auth-context';
import { LoginForm } from '@/components/auth/login-form';
import { SuperAdminDashboard } from '@/components/dashboard/super-admin';
import { OwnerDashboard } from '@/components/dashboard/owner-dashboard';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Toaster } from '@/components/ui/sonner';
import { User as UserIcon } from 'lucide-react';

// Определение текущего портала по пути URL
const getPortalType = (): 'admin' | 'client' | 'clinic' => {
  const path = window.location.pathname;
  if (path === '/backoffice2') return 'admin';
  if (path === '/client-portal') return 'client';
  return 'clinic'; // Путь '/' или любой другой — для владельцев и врачей
};

const AppContent: React.FC = () => {
  const {
    user,
    isAuthLoading,
    isImpersonating,
    stopImpersonation,
    logout,
    settings,
    isPlatformStaff,
    availableWorkspaces,
    switchWorkspace,
  } = useAuth();
  const portalType = getPortalType();

  // Платформенное рабочее пространство (если пользователь сотрудник платформы и сейчас находится в клинике)
  const platformWorkspace = availableWorkspaces.find(
    (w) => ['super_admin', 'tech_support_l1', 'tech_support_l2', 'tech_support_l3'].includes(w.role)
  );

  // Автоматический редирект и синхронизация URL в зависимости от роли пользователя
  React.useEffect(() => {
    if (!user || isAuthLoading || isImpersonating) return;

    const currentPath = window.location.pathname;
    let targetPath = '/';
    if (['super_admin', 'tech_support_l1', 'tech_support_l2', 'tech_support_l3'].includes(user.role)) {
      targetPath = '/backoffice2';
    } else if (user.role === 'client') {
      targetPath = '/client-portal';
    } else {
      targetPath = '/';
    }

    if (currentPath !== targetPath) {
      const isParamRelevant = currentPath === targetPath;
      const nextSearch = isParamRelevant ? window.location.search : '';
      window.history.replaceState(null, '', targetPath + nextSearch);
    }
  }, [user, isAuthLoading, isImpersonating]);

  if (isAuthLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">
        Проверяем сессию...
      </div>
    );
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
    doctor: 'Ветеринарный врач',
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
              Вы вошли от имени <strong>{user.name}</strong> ({roleNames[user.role] || user.role}) — {workspaceLabel}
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

        {/* Боевой экран клиники */}
        <div className="flex-1">
          <OwnerDashboard />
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
      <div className="min-h-screen bg-background flex flex-col">
        <header className="border-b border-border/40 bg-card px-6 py-4 flex justify-between items-center shadow-sm">
          <div className="flex items-center gap-3">
            <img src="/favicon.svg" alt="" className="h-10 w-auto shrink-0" />
            <div>
              <h1 className="text-lg font-bold text-foreground leading-tight">
                {settings?.platform_name || 'Heew'}
              </h1>
              <p className="text-xs text-muted-foreground font-medium uppercase tracking-wider">Кабинет клиента клиники</p>
            </div>
          </div>
          <Button variant="outline" onClick={logout} className="border-destructive/20 text-destructive hover:bg-destructive/10">
            Выйти
          </Button>
        </header>

        <main className="flex-grow flex items-center justify-center p-4 bg-radial from-muted/50 to-background animate-fade-in">
          <Card className="w-full max-w-lg border-border/50 shadow-lg text-center bg-card/90">
            <CardHeader className="space-y-2">
              <div className="inline-flex justify-center items-center w-16 h-16 rounded-full bg-primary/10 border border-primary/20 mx-auto shadow-sm">
                <UserIcon className="size-8 text-primary" />
              </div>
              <CardTitle className="text-2xl font-bold">{user.name}</CardTitle>
              <CardDescription className="text-sm">{workspaceLabel}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="p-4 rounded-xl border border-border/30 bg-muted/20">
                <p className="text-sm font-semibold text-muted-foreground uppercase tracking-wider mb-1">
                  Личный кабинет
                </p>
                <p className="text-lg font-bold text-primary">{roleNames[user.role] || user.role}</p>
              </div>
              <p className="text-sm text-muted-foreground px-4">
                Электронная медицинская карта, история визитов и назначения ваших питомцев в клинике {workspaceLabel}.
              </p>
            </CardContent>
            <CardFooter className="flex justify-center border-t border-border/40 bg-muted/20 px-6 py-4 rounded-b-xl">
              <Button onClick={logout} variant="destructive" className="font-semibold active:scale-[0.98]">
                Выйти из аккаунта
              </Button>
            </CardFooter>
          </Card>
        </main>
      </div>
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
              Кабинет клиники: <strong>{workspaceLabel}</strong> ({roleNames[user.role] || user.role})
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
