import React from 'react';
import { AuthProvider, useAuth } from '@/context/auth-context';
import { LoginForm } from '@/components/auth/login-form';
import { SuperAdminDashboard } from '@/components/dashboard/super-admin';
import { OwnerDashboard } from '@/components/dashboard/owner-dashboard';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Toaster } from '@/components/ui/sonner';

// Определение текущего портала по пути URL
const getPortalType = (): 'admin' | 'client' | 'clinic' => {
  const path = window.location.pathname;
  if (path === '/backoffice2') return 'admin';
  if (path === '/client-portal') return 'client';
  return 'clinic'; // Путь '/' или любой другой — для владельцев и врачей
};

const AppContent: React.FC = () => {
  const { user, isAuthLoading, isImpersonating, stopImpersonation, logout, settings } = useAuth();
  const portalType = getPortalType();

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
  const roleNames = {
    super_admin: 'Супер Администратор платформы',
    clinic_owner: 'Владелец ветеринарной клиники',
    doctor: 'Ветеринарный врач',
    client: 'Клиент клиники'
  };

  const getRoleIcon = (role: string) => {
    switch (role) {
      case 'clinic_owner': return '🏢';
      case 'doctor': return '🩺';
      case 'client': return '🐈';
      default: return '👤';
    }
  };

  const workspaceLabel = user.clinic_name || (user.subdomain ? `Клиника ${user.subdomain}` : 'Heew');

  // Вспомогательный экран: Доступ запрещен (неверная роль для текущего URL)
  const renderAccessDenied = (allowedPortal: string, allowedPortalName: string) => {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4 bg-radial from-muted/50 to-background animate-fade-in">
        <Card className="w-full max-w-md border-destructive/20 shadow-xl text-center bg-card">
          <CardHeader>
            <div className="text-4xl mx-auto mb-2 text-destructive">🚫</div>
            <CardTitle className="text-xl text-destructive font-bold">Доступ ограничен</CardTitle>
            <CardDescription>
              У вашей учетной записи нет прав для просмотра этого раздела.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Вы вошли как <strong>{user.name}</strong> с ролью <strong>{roleNames[user.role]}</strong>. 
              Этот портал доступен только для других категорий пользователей.
            </p>
            <div className="p-3 rounded-lg bg-muted text-xs font-medium">
              Пожалуйста, перейдите в ваш личный кабинет по адресу: <br/>
              <a href={allowedPortal} className="text-primary font-bold hover:underline block mt-1">
                {window.location.origin}{allowedPortal}
              </a>
            </div>
          </CardContent>
          <CardFooter className="flex flex-col gap-2">
            <Button 
              className="w-full bg-primary text-primary-foreground font-semibold"
              onClick={() => { window.location.href = allowedPortal; }}
            >
              Перейти в кабинет ({allowedPortalName})
            </Button>
            <Button variant="outline" className="w-full text-destructive hover:bg-destructive/10" onClick={logout}>
              Выйти из аккаунта
            </Button>
          </CardFooter>
        </Card>
      </div>
    );
  };

  // --- ЛОГИКА ПРОВЕРКИ ДОСТУПА ПО ПОРТАЛАМ ---
  
  // Если мы в режиме имперсонации (вход Супер-админа от чужого имени) — пропускаем проверки доступа
  if (isImpersonating) {
    // Показываем заглушку личного кабинета подменяемого пользователя
    return (
      <div className="min-h-screen bg-background flex flex-col">
        {/* Премиальная панель имперсонации */}
        <div className="w-full bg-amber-500 dark:bg-amber-600 text-amber-950 dark:text-amber-50 px-4 py-2 text-xs sm:text-sm font-semibold flex flex-col sm:flex-row justify-between items-center gap-2 border-b border-amber-600/20 shadow-md animate-slide-down">
          <div className="flex items-center gap-2">
            <span className="animate-pulse">👁️</span>
            <span>
              Режим просмотра: Вы вошли от имени <strong>{user.name}</strong> ({roleNames[user.role]})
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

        {/* Заглушка личного кабинета */}
        <main className="flex-grow flex items-center justify-center p-4 bg-radial from-muted/50 to-background">
          <Card className="w-full max-w-lg border-border/50 shadow-lg text-center bg-card/90">
            <CardHeader className="space-y-2">
              <div className="inline-flex justify-center items-center w-16 h-16 rounded-full bg-primary/10 border border-primary/20 text-4xl mx-auto shadow-sm">
                {getRoleIcon(user.role)}
              </div>
              <CardTitle className="text-2xl font-bold">{user.name}</CardTitle>
              <CardDescription className="text-sm">{workspaceLabel}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="p-4 rounded-xl border border-border/30 bg-muted/20">
                <p className="text-sm font-semibold text-muted-foreground uppercase tracking-wider mb-1">
                  Роль в системе
                </p>
                <p className="text-lg font-bold text-primary">{roleNames[user.role]}</p>
              </div>
              <p className="text-sm text-muted-foreground px-4">
                Раздел находится в разработке. В данный момент авторизация выполнена успешно и ваши права доступа подтверждены в базе данных SQLite.
              </p>
            </CardContent>
          </Card>
        </main>
      </div>
    );
  }

  // 1. Портал Супер-админа (/backoffice2)
  if (portalType === 'admin') {
    if (user.role !== 'super_admin') {
      // Обычный пользователь зашел в backoffice2
      const targetPortal = user.role === 'client' ? '/client-portal' : '/';
      const targetPortalName = user.role === 'client' ? 'Кабинет клиента' : 'Вход для клиник';
      return renderAccessDenied(targetPortal, targetPortalName);
    }

    return (
      <>
        <SuperAdminDashboard />
        <Toaster position="top-right" richColors />
      </>
    );
  }

  // 2. Портал клиентов (/client-portal)
  if (portalType === 'client') {
    if (user.role !== 'client') {
      // Врач или админ зашел в клиентский кабинет
      const targetPortal = user.role === 'super_admin' ? '/backoffice2' : '/';
      const targetPortalName = user.role === 'super_admin' ? 'Админ-панель' : 'Вход для клиник';
      return renderAccessDenied(targetPortal, targetPortalName);
    }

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
              <div className="inline-flex justify-center items-center w-16 h-16 rounded-full bg-primary/10 border border-primary/20 text-4xl mx-auto shadow-sm">
                🐈
              </div>
              <CardTitle className="text-2xl font-bold">{user.name}</CardTitle>
              <CardDescription className="text-sm">{workspaceLabel}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="p-4 rounded-xl border border-border/30 bg-muted/20">
                <p className="text-sm font-semibold text-muted-foreground uppercase tracking-wider mb-1">
                  Личный кабинет
                </p>
                <p className="text-lg font-bold text-primary">{roleNames[user.role]}</p>
              </div>
              <p className="text-sm text-muted-foreground px-4">
                Здравствуйте! Здесь будут отображаться медицинские карты ваших питомцев, назначения врачей и расписание записей. Раздел в разработке.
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

  // 3. Портал клиник и врачей (/)
  if (portalType === 'clinic') {
    if (user.role === 'super_admin') {
      // Супер-админ зашел на главную страницу клиники
      return renderAccessDenied('/backoffice2', 'Админ-панель Heew');
    }
    if (user.role === 'client') {
      // Клиент клиники пытается войти на служебный сайт
      return renderAccessDenied('/client-portal', 'Личный кабинет клиента');
    }

    return <OwnerDashboard />;
  }

  return null;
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
