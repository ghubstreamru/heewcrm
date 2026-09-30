import React, { createContext, useContext, useState, useEffect } from 'react';
import { toast } from 'sonner';

export type UserRole =
  | 'super_admin'
  | 'tech_support_l1'
  | 'tech_support_l2'
  | 'tech_support_l3'
  | 'clinic_owner'
  | 'manager'
  | 'chief_doctor'
  | 'doctor'
  | 'hospital_doctor'
  | 'assistant'
  | 'laboratory'
  | 'registrar'
  | 'cashier'
  | 'groomer'
  | 'accountant'
  | 'inventory_manager'
  | 'client'
  | (string & {});

export interface User {
  id: number;
  account_id?: number;
  username: string;
  subdomain: string;
  role: UserRole;
  role_name?: string;
  name: string;
  avatarUrl?: string;
  clinic_name?: string;
  clinic_id?: number | null;
  is_sandbox?: number | boolean;
  workspace_name?: string;
  permissions: string[];
}

export interface WorkspaceOption extends User {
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
  allow_staff_sandboxes?: string;
  maintenance_mode: string;
  maintenance_message: string;
  smtp_host: string;
  smtp_port: string;
  smtp_user: string;
  taxpayer_status?: string;
  npd_rate_physical?: string;
  npd_rate_legal?: string;
  npd_year_limit_rub?: string;
  payment_gateway_configured?: string;
  payment_gateway_provider?: string;
  payment_gateway_shop_id_masked?: string;
  payment_gateway_has_secret?: boolean;
  payment_gateway_secret_masked?: string;
  yookassa_shop_id?: string;
  yookassa_receipts_enabled?: string;
  yookassa_tax_system_code?: string;
  yookassa_vat_code?: string;
  yookassa_payment_subject?: string;
  platform_tax_fio?: string;
  platform_tax_inn?: string;
  platform_tax_bank_name?: string;
  platform_tax_bik?: string;
  platform_tax_corr_account?: string;
  platform_tax_rs?: string;
}

interface AuthContextType {
  user: User | null;
  originalAdminUser: User | null;
  settings: PlatformSettings | null;
  isAuthLoading: boolean;
  availableWorkspaces: WorkspaceOption[];
  login: (identifier: string, password: string) => Promise<{ status: 'authenticated' } | { status: 'select_workspace'; workspaces: WorkspaceOption[] } | { status: 'failed' }>;
  selectWorkspace: (workspace: WorkspaceOption) => Promise<void>;
  switchWorkspace: (membershipId: number) => Promise<boolean>;
  fetchWorkspaces: () => Promise<WorkspaceOption[]>;
  provisionSandbox: (params?: { name?: string; subdomain?: string; targetAccountId?: number }) => Promise<{ success: boolean; clinic?: any; membership?: any }>;
  logout: () => Promise<void>;
  impersonateUser: (targetUserId: number) => Promise<void>;
  impersonateClinic: (clinicId: number) => Promise<boolean>;
  stopImpersonation: () => Promise<void>;
  refreshSettings: () => Promise<void>;
  refreshSession: () => Promise<void>;
  isImpersonating: boolean;
  isPlatformStaff: boolean;
  isSuperAdmin: boolean;
  isSupportL1: boolean;
  isSupportL2: boolean;
  isSupportL3: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [originalAdminUser, setOriginalAdminUser] = useState<User | null>(null);
  const [availableWorkspaces, setAvailableWorkspaces] = useState<WorkspaceOption[]>([]);
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [isAuthLoading, setIsAuthLoading] = useState(true);

  const fetchWorkspaces = async (): Promise<WorkspaceOption[]> => {
    try {
      const res = await fetch('/api/auth/workspaces', { credentials: 'same-origin' });
      if (res.ok) {
        const data = await res.json();
        const list = data.workspaces || [];
        setAvailableWorkspaces(list);
        return list;
      }
      return [];
    } catch {
      return [];
    }
  };

  const refreshSession = async () => {
    const res = await fetch('/api/auth/session', { credentials: 'same-origin' });
    if (res.status === 401) {
      setUser(null);
      setOriginalAdminUser(null);
      setAvailableWorkspaces([]);
      return;
    }
    if (!res.ok) throw new Error('Не удалось восстановить сессию');
    const data = await res.json();
    setUser(data.user);
    setOriginalAdminUser(data.originalAdminUser || null);
    await fetchWorkspaces();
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

    document.title = settings.seo_title || settings.platform_name || 'Heew';

    let metaDesc = document.querySelector('meta[name="description"]');
    if (!metaDesc) {
      metaDesc = document.createElement('meta');
      metaDesc.setAttribute('name', 'description');
      document.head.appendChild(metaDesc);
    }
    metaDesc.setAttribute('content', settings.seo_description);

    let metaKeywords = document.querySelector('meta[name="keywords"]');
    if (!metaKeywords) {
      metaKeywords = document.createElement('meta');
      metaKeywords.setAttribute('name', 'keywords');
      document.head.appendChild(metaKeywords);
    }
    metaKeywords.setAttribute('content', settings.seo_keywords);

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
      const res = await fetch('/api/settings');
      if (res.ok) {
        const data = await res.json();
        setSettings(data);
      }
    } catch (err) {
      console.error('Ошибка загрузки настроек:', err);
    }
  };

  const finishLogin = async (nextUser: User) => {
    if (['/', '/login', '/pricing', '/comparison', '/about', '/features'].includes(window.location.pathname.replace(/\/+$/, '') || '/')) {
      const destination = ['super_admin', 'tech_support_l1', 'tech_support_l2', 'tech_support_l3'].includes(nextUser.role)
        ? '/backoffice2'
        : nextUser.role === 'client' ? '/client-portal' : '/dashboard';
      window.history.replaceState(null, '', destination);
    }
    setUser(nextUser);
    await fetchWorkspaces();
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
        setAvailableWorkspaces(data.workspaces || []);
        return { status: 'select_workspace', workspaces: data.workspaces };
      }

      await finishLogin(data.user || data);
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
      await finishLogin(data.user);
    } catch {
      toast.error('Ошибка соединения с сервером');
    }
  };

  // Быстрое переключение рабочего пространства на лету
  const switchWorkspace = async (membershipId: number): Promise<boolean> => {
    try {
      const res = await fetch('/api/auth/switch-workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ membershipId })
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Не удалось переключить рабочее пространство');
        return false;
      }
      setUser(data.user);
      setOriginalAdminUser(null);
      await fetchWorkspaces();
      toast.success(`Переключено на: ${data.user.workspace_name || data.user.name}`);
      return true;
    } catch {
      toast.error('Ошибка соединения с сервером');
      return false;
    }
  };

  // Создание тестовой клиники (Песочницы)
  const provisionSandbox = async (params?: { name?: string; subdomain?: string; targetAccountId?: number }) => {
    try {
      const res = await fetch('/api/admin/sandboxes/provision', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(params || {})
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Не удалось создать тестовую клинику');
        return { success: false };
      }
      await fetchWorkspaces();
      toast.success(data.alreadyExists ? 'Тестовая клиника уже существует' : 'Тестовая клиника создана');
      return { success: true, clinic: data.clinic, membership: data.membership };
    } catch {
      toast.error('Ошибка соединения с сервером');
      return { success: false };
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
    setAvailableWorkspaces([]);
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

      const adminToSave = originalAdminUser || user;
      setOriginalAdminUser(adminToSave);
      setUser(data.user);
      if (typeof window !== 'undefined') {
        window.history.replaceState({}, '', '/dashboard');
      }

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
      setUser(data.user);
      if (typeof window !== 'undefined') {
        window.history.replaceState({}, '', '/');
      }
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
      await fetchWorkspaces();
      toast.success(`Вы вернулись в свой аккаунт: ${data.user.name}`);
    } catch {
      toast.error('Ошибка соединения с сервером');
    }
  };

  const role = user?.role;
  const isSuperAdmin = role === 'super_admin';
  const isSupportL1 = role === 'tech_support_l1';
  const isSupportL2 = role === 'tech_support_l2';
  const isSupportL3 = role === 'tech_support_l3';
  const isPlatformStaff = isSuperAdmin || isSupportL1 || isSupportL2 || isSupportL3;

  return (
    <AuthContext.Provider
      value={{
        user,
        originalAdminUser,
        settings,
        isAuthLoading,
        availableWorkspaces,
        login,
        selectWorkspace,
        switchWorkspace,
        fetchWorkspaces,
        provisionSandbox,
        logout,
        impersonateUser,
        impersonateClinic,
        stopImpersonation,
        refreshSettings,
        refreshSession,
        isImpersonating: !!originalAdminUser,
        isPlatformStaff,
        isSuperAdmin,
        isSupportL1,
        isSupportL2,
        isSupportL3,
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
