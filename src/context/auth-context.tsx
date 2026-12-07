import React, { createContext, useContext, useState, useEffect } from 'react';
import { toast } from 'sonner';

interface User {
  id: number;
  username: string;
  subdomain: string;
  role: 'super_admin' | 'clinic_owner' | 'doctor' | 'client';
  name: string;
  avatarUrl?: string;
  clinic_name?: string;
  permissions: string[];
}

interface WorkspaceOption extends User {
  workspace_name: string;
}

interface PlatformSettings {
  platform_name: string;
  seo_title: string;
  seo_description: string;
  seo_keywords: string;
  favicon_emoji: string;
  grafana_url: string;
  allow_owner_registration: string;
  maintenance_mode: string;
  maintenance_message: string;
  smtp_host: string;
  smtp_port: string;
  smtp_user: string;
}

interface AuthContextType {
  user: User | null;
  originalAdminUser: User | null;
  settings: PlatformSettings | null;
  isAuthLoading: boolean;
  login: (identifier: string, password: string) => Promise<{ status: 'authenticated' } | { status: 'select_workspace'; workspaces: WorkspaceOption[] } | { status: 'failed' }>;
  selectWorkspace: (workspace: WorkspaceOption) => Promise<void>;
  logout: () => Promise<void>;
  impersonateUser: (targetUserId: number) => Promise<void>;
  impersonateClinic: (clinicId: number) => Promise<boolean>;
  stopImpersonation: () => Promise<void>;
  refreshSettings: () => Promise<void>;
  refreshSession: () => Promise<void>;
  isImpersonating: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [originalAdminUser, setOriginalAdminUser] = useState<User | null>(null);
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [isAuthLoading, setIsAuthLoading] = useState(true);

  const refreshSession = async () => {
    const res = await fetch('/api/auth/session', { credentials: 'same-origin' });
    if (res.status === 401) {
      setUser(null);
      setOriginalAdminUser(null);
      return;
    }
    if (!res.ok) throw new Error('Не удалось восстановить сессию');
    const data = await res.json().catch(() => null);
    if (!data?.user) throw new Error('Некорректный ответ сервера');
    setUser(data.user);
    setOriginalAdminUser(data.originalAdminUser || null);
  };

  // Восстановление сессии при первой загрузке
  useEffect(() => {
    const restoreSession = async () => {
      try {
        await refreshSession();
      } catch (err) {
        console.error('Ошибка восстановления сессии:', err);
      } finally {
        setIsAuthLoading(false);
      }
    };

    restoreSession();
    refreshSettings();
  }, []);

  // Динамическое обновление SEO при изменении настроек
  useEffect(() => {
    if (!settings) return;

    // Обновление заголовка страницы
    document.title = settings.seo_title || settings.platform_name || 'VetCRM';

    // Обновление мета-описания
    let metaDesc = document.querySelector('meta[name="description"]');
    if (!metaDesc) {
      metaDesc = document.createElement('meta');
      metaDesc.setAttribute('name', 'description');
      document.head.appendChild(metaDesc);
    }
    metaDesc.setAttribute('content', settings.seo_description);

    // Обновление ключевых слов
    let metaKeywords = document.querySelector('meta[name="keywords"]');
    if (!metaKeywords) {
      metaKeywords = document.createElement('meta');
      metaKeywords.setAttribute('name', 'keywords');
      document.head.appendChild(metaKeywords);
    }
    metaKeywords.setAttribute('content', settings.seo_keywords);

    // Фирменный знак Heew един для favicon и логотипов приложения.
    let link = document.querySelector("link[rel~='icon']") as HTMLLinkElement;
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      document.head.appendChild(link);
    }
    link.type = 'image/svg+xml';
    link.href = '/favicon.svg';
  }, [settings]);

  // Загрузка глобальных настроек с бэкенда
  const refreshSettings = async () => {
    try {
      const res = await fetch('/api/settings', { credentials: 'same-origin' });
      if (res.ok) {
        const data = await res.json().catch(() => null);
        if (data) setSettings(data);
      }
    } catch (err) {
      console.error('Ошибка загрузки настроек:', err);
    }
  };

  const finishLogin = (nextUser: User) => {
    setUser(nextUser);
    const cleanName = String(nextUser.name || '').replace(/\s*\([^)]*\)\s*$/, '').trim() || nextUser.name;
    toast.success(`Добро пожаловать, ${cleanName}!`);
  };

  // Обычный вход по email или телефону
  const login = async (identifier: string, password: string): Promise<{ status: 'authenticated' } | { status: 'select_workspace'; workspaces: WorkspaceOption[] } | { status: 'failed' }> => {
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ identifier, password })
      });

      const data = await res.json();

      if (!res.ok) {
        toast.error(data.error || 'Ошибка входа');
        return { status: 'failed' };
      }

      if (data.requiresWorkspaceSelection) {
        return { status: 'select_workspace', workspaces: data.workspaces };
      }

      finishLogin(data.user || data);
      return { status: 'authenticated' };
    } catch {
      toast.error('Ошибка соединения с сервером');
      return { status: 'failed' };
    }
  };

  const selectWorkspace = async (workspace: WorkspaceOption) => {
    try {
      const res = await fetch('/api/auth/select-workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ membershipId: workspace.id })
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Не удалось открыть кабинет');
        return;
      }
      finishLogin(data.user);
    } catch {
      toast.error('Ошибка соединения с сервером');
    }
  };

  // Выход
  const logout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    } catch {
      // Локальное состояние очищается даже при сетевой ошибке.
    }
    setUser(null);
    setOriginalAdminUser(null);
    if (window.location.pathname !== '/login' && !window.location.pathname.startsWith('/backoffice2')) {
      window.history.replaceState(null, '', '/login');
    }
    toast.success('Вы вышли из системы');
  };

  // Вход от имени (Имперсонация)
  const impersonateUser = async (targetUserId: number) => {
    if (!user || user.role !== 'super_admin') {
      toast.error('Только Супер Админ может входить от имени других пользователей');
      return;
    }

    try {
      const res = await fetch(`/api/auth/impersonate/${targetUserId}`, {
        method: 'POST',
        credentials: 'same-origin'
      });

      const data = await res.json();

      if (!res.ok) {
        toast.error(data.error || 'Ошибка имперсонации');
        return;
      }

      // Сохраняем оригинального админа, если это первая имперсонация
      const adminToSave = originalAdminUser || user;
      setOriginalAdminUser(adminToSave);

      // Сбрасываем путь /backoffice2 на /, чтобы OwnerDashboard не ругался на недоступный раздел
      window.history.replaceState(null, '', '/');

      // Переключаем текущего пользователя на целевого
      setUser(data.user);

      toast.success(`Вы вошли от имени пользователя: ${data.user.name}`);
    } catch {
      toast.error('Ошибка отправки запроса имперсонации');
    }
  };

  const impersonateClinic = async (clinicId: number): Promise<boolean> => {
    if (!user || user.role !== 'super_admin') {
      toast.error('Только Супер Админ может входить от имени клиники');
      return false;
    }

    try {
      const res = await fetch(`/api/auth/impersonate-clinic/${clinicId}`, {
        method: 'POST',
        credentials: 'same-origin'
      });

      const data = await res.json();

      if (!res.ok) {
        toast.error(data.error || 'Ошибка имперсонации клиники');
        return false;
      }

      const adminToSave = originalAdminUser || user;
      setOriginalAdminUser(adminToSave);
      window.history.replaceState(null, '', '/');
      setUser(data.user);
      toast.success(`[РЕЖИМ ПРОСМОТРА] Вход в клинику от имени: ${data.user.name}`);
      return true;
    } catch {
      toast.error('Ошибка отправки запроса имперсонации клиники');
      return false;
    }
  };

  // Возврат обратно к Супер Админу
  const stopImpersonation = async () => {
    if (!originalAdminUser) return;
    try {
      const res = await fetch('/api/auth/stop-impersonation', {
        method: 'POST',
        credentials: 'same-origin'
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Не удалось вернуться в аккаунт администратора');
        return;
      }
      setUser(data.user);
      setOriginalAdminUser(null);
      toast.success(`Вы вернулись в свой аккаунт: ${data.user.name}`);
    } catch {
      toast.error('Ошибка соединения с сервером');
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        originalAdminUser,
        settings,
        isAuthLoading,
        login,
        selectWorkspace,
        logout,
        impersonateUser,
        impersonateClinic,
        stopImpersonation,
        refreshSettings,
        refreshSession,
        isImpersonating: !!originalAdminUser
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

// eslint-disable-next-line react/only-export-components
export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
