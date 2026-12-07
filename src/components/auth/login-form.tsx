import React, { useState } from 'react';
import { useAuth } from '@/context/auth-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import loginDog from '@/assets/login-dog.jpg';
import { RegisterWizard } from './register-wizard';
import { toast } from 'sonner';
import {
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Plus
} from 'lucide-react';

interface LoginFormProps {
  portalType: 'admin' | 'client' | 'clinic';
}

interface WorkspaceOption {
  id: number;
  username: string;
  subdomain: string;
  role: 'super_admin' | 'clinic_owner' | 'doctor' | 'client';
  name: string;
  clinic_name?: string;
  workspace_name: string;
  permissions: string[];
}

const roleNames = {
  super_admin: 'Администратор',
  clinic_owner: 'Владелец',
  doctor: 'Врач',
  client: 'Клиент'
};

const portalCopy = {
  admin: {
    title: 'Админ-панель',
    subtitle: 'Управление платформой',
    description: 'Войдите в рабочий кабинет Heew.',
    badge: 'Heew'
  },
  clinic: {
    title: 'Вход в Heew',
    subtitle: 'Для сотрудников и владельцев питомцев',
    description: 'Введите email или телефон — нужный кабинет определится автоматически.',
    badge: 'Клиника'
  },
  client: {
    title: 'Кабинет клиента',
    subtitle: 'Данные питомцев и записи',
    description: 'Войдите по email или телефону, который указан в клинике.',
    badge: 'Клиент'
  }
};

export const LoginForm: React.FC<LoginFormProps> = ({ portalType }) => {
  const { login, selectWorkspace, settings } = useAuth();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [workspaces, setWorkspaces] = useState<WorkspaceOption[] | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isRegistering, setIsRegistering] = useState(false);

  const copy = portalCopy[portalType];
  const platformName = settings?.platform_name || 'Heew';
  const allowRegistration = settings?.allow_owner_registration === 'true' && portalType === 'clinic';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!identifier.trim() || !password.trim()) {
      toast.error('Заполните email или телефон и пароль');
      return;
    }

    setIsLoading(true);
    const result = await login(identifier.trim(), password);
    setIsLoading(false);

    if (result.status === 'select_workspace') {
      setWorkspaces(result.workspaces);
    }
  };

  if (isRegistering) {
    return (
      <RegisterWizard
        onClose={() => setIsRegistering(false)}
        onSuccess={async (data) => {
          setIdentifier(data.email);
          setPassword(data.password);
          setWorkspaces(null);
          setIsRegistering(false);
          setIsLoading(true);
          const result = await login(data.email, data.password);
          setIsLoading(false);
          if (result.status === 'select_workspace') {
            setWorkspaces(result.workspaces);
          }
        }}
      />
    );
  }

  return (
    <main className="min-h-screen bg-background text-foreground lg:grid lg:grid-cols-2">
      <section className="relative hidden min-h-screen overflow-hidden bg-muted lg:block" aria-hidden="true">
        <img
          src={loginDog}
          alt=""
          className="absolute inset-0 size-full object-cover object-[58%_center]"
        />
      </section>

      <section className="flex min-h-screen items-center justify-center px-4 py-8 sm:px-8 lg:px-12">
        <div className="w-full max-w-[440px]">
          <div className="mb-10 flex items-center gap-3">
            <img src="/favicon.svg" alt="" className="h-11 w-auto shrink-0" />
            <div>
              <p className="text-lg font-semibold leading-none">{platformName}</p>
              <p className="mt-1.5 text-xs text-muted-foreground">{copy.subtitle}</p>
            </div>
          </div>

          <Card className="w-full rounded-2xl border-border/80 bg-card shadow-[0_8px_30px_rgba(15,23,42,0.06)]">
            <CardHeader className="space-y-2 px-6 pt-7 pb-4 sm:px-8">
                <div className="flex items-start justify-between gap-4">
                  <div>
                      <CardTitle className="text-2xl font-semibold tracking-[-0.02em]">
                        {workspaces ? 'Выберите кабинет' : copy.title}
                      </CardTitle>
                      <CardDescription className="mt-1.5 text-sm leading-6">
                        {workspaces ? 'У этого аккаунта несколько кабинетов.' : copy.description}
                      </CardDescription>
                  </div>
                </div>
            </CardHeader>

            <CardContent className="px-6 pt-2 pb-7 sm:px-8">
                {workspaces ? (
                  <div className="space-y-4">
                    <div className="grid gap-2">
                      {workspaces.map((workspace) => (
                        <button
                          key={workspace.id}
                          type="button"
                          onClick={() => selectWorkspace(workspace)}
                          className="flex w-full items-center justify-between rounded-md border border-border bg-background p-3 text-left transition-colors hover:bg-muted"
                        >
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-medium">{workspace.workspace_name}</span>
                            <span className="mt-1 block text-xs text-muted-foreground">
                              {roleNames[workspace.role]} · {workspace.name}
                            </span>
                          </span>
                          <ArrowRight className="size-4 text-muted-foreground" />
                        </button>
                      ))}
                    </div>

                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setWorkspaces(null)}
                      className="h-10 w-full rounded-md"
                    >
                      <ArrowLeft className="size-4" />
                      Назад
                    </Button>
                  </div>
                ) : (
                  <>
                    <form onSubmit={handleSubmit} className="space-y-4">
                      <div className="space-y-2">
                        <Label htmlFor="identifier" className="text-xs font-medium text-muted-foreground">
                          {portalType === 'admin' ? 'Логин или email' : 'Email или телефон'}
                        </Label>
                        <div className="relative">
                          <Mail className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                          <Input
                            id="identifier"
                            type="text"
                            placeholder={portalType === 'admin' ? 'admin или email' : 'name@example.com'}
                            value={identifier}
                            onChange={(e) => setIdentifier(e.target.value)}
                            className="h-10 rounded-lg bg-background pl-9"
                            disabled={isLoading}
                            autoComplete="username"
                          />
                        </div>
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="password" className="text-xs font-medium text-muted-foreground">
                          Пароль
                        </Label>
                        <div className="relative">
                          <Lock className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                          <Input
                            id="password"
                            type={showPassword ? 'text' : 'password'}
                            placeholder="Введите пароль"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            className="h-10 rounded-lg bg-background pl-9 pr-10"
                            disabled={isLoading}
                            autoComplete="current-password"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((prev) => !prev)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
                            aria-label={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
                          >
                            {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                          </button>
                        </div>
                      </div>

                      <Button type="submit" className="h-10 w-full rounded-lg font-medium" disabled={isLoading}>
                        {isLoading ? 'Проверяем доступ' : 'Войти'}
                        {!isLoading && <ArrowRight className="size-4" />}
                      </Button>
                    </form>

                    {allowRegistration && (
                      <div className="mt-5 flex items-center justify-between gap-3 border-t border-border/70 pt-5">
                        <div>
                          <p className="text-sm font-medium">Новая клиника?</p>
                          <p className="text-xs text-muted-foreground">Запуск за 1 минуту</p>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setIsRegistering(true)}
                          disabled={isLoading}
                          className="rounded-lg"
                        >
                          <Plus className="size-4" />
                          Создать кабинет
                        </Button>
                      </div>
                    )}

                  </>
                )}
            </CardContent>
          </Card>
        </div>
      </section>
    </main>
  );
};
