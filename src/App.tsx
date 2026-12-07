import React from 'react';
import { AuthProvider, useAuth } from '@/context/auth-context';
import { LoginForm } from '@/components/auth/login-form';
import { SuperAdminDashboard } from '@/components/dashboard/super-admin';
import { OwnerDashboard } from '@/components/dashboard/owner-dashboard';
import { ClientPortal } from '@/components/portal/client-portal';
import { Button } from '@/components/ui/button';
import { Toaster } from '@/components/ui/sonner';

// Определение текущего портала по пути URL
const getPortalType = (): 'admin' | 'client' | 'clinic' => {
  const path = window.location.pathname;
  if (path === '/backoffice2') return 'admin';
  if (path === '/client-portal') return 'client';
  return 'clinic'; // Путь '/' или любой другой — для владельцев и врачей
};

const AppContent: React.FC = () => {
  const { user, isAuthLoading, isImpersonating, stopImpersonation } = useAuth();
  const portalType = getPortalType();

  // Автоматический редирект и синхронизация URL в зависимости от роли пользователя
  React.useEffect(() => {
    if (!user || isAuthLoading || isImpersonating) return;

    const currentPath = window.location.pathname;
    const search = window.location.search;
    if (user.role === 'super_admin') {
      if (currentPath !== '/backoffice2') {
        window.history.replaceState(null, '', '/backoffice2' + search);
      }
      return;
    }
    if (user.role === 'client') {
      if (currentPath !== '/client-portal') {
        window.history.replaceState(null, '', '/client-portal' + search);
      }
      return;
    }
    // Для ролей клиники не затираем глубокие пути (/clients, /appointments и т.д.) и query-параметры
    if (currentPath === '/backoffice2' || currentPath === '/client-portal') {
      window.history.replaceState(null, '', '/' + search);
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

        {/* Боевой экран клиники или портала клиента */}
        <div className="flex-1">
          {user.role === 'client' ? <ClientPortal /> : <OwnerDashboard />}
        </div>
      </div>
    );
  }

  // 1. Портал Супер-администратора платформы
  if (user.role === 'super_admin') {
    return <SuperAdminDashboard />;
  }

  // 2. Портал клиентов клиники
  if (user.role === 'client') {
    return <ClientPortal />;
  }

  // 3. Рабочий кабинет ветеринарной клиники (Владелец, Врач, Администратор)
  return <OwnerDashboard />;
};

const App: React.FC = () => {
  return (
    <AuthProvider>
      <AppContent />
      <Toaster position="bottom-right" richColors />
    </AuthProvider>
  );
};

export default App;
