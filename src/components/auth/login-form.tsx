import React, { useState } from 'react';
import { useAuth } from '@/context/auth-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { RegisterWizard } from './register-wizard';
import { toast } from 'sonner';
import {
  ArrowLeft,
  ArrowRight,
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
    subtitle: 'Рабочий кабинет клиники',
    description: 'Введите email или телефон. Клиника определится автоматически.',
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
  const [workspaces, setWorkspaces] = useState<WorkspaceOption[] | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isRegistering, setIsRegistering] = useState(false);

  const copy = portalCopy[portalType];
  const platformName = settings?.platform_name || 'Heew';
  const emoji = settings?.favicon_emoji || '🐾';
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
        onSuccess={(data) => {
          setIdentifier(data.email);
          setPassword(data.password);
          setWorkspaces(null);
          setIsRegistering(false);
          toast.success('Данные подставлены в форму входа');
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <main className="mx-auto flex min-h-screen w-full max-w-6xl items-center justify-center px-4 py-6 sm:px-6 lg:px-8">
        <div className="grid w-full gap-6 lg:grid-cols-[minmax(0,1fr)_440px] lg:items-stretch">
          <section className="hidden rounded-md border border-border bg-card p-8 lg:flex lg:flex-col lg:justify-between">
            <div className="space-y-8">
              <div className="flex items-center gap-3">
                <div className="flex size-10 items-center justify-center rounded-md border border-border bg-background text-2xl">
                  {emoji}
                </div>
                <div>
                  <p className="text-lg font-semibold leading-none">{platformName}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{copy.subtitle}</p>
                </div>
              </div>

              <div className="max-w-lg space-y-3">
                <div className="inline-flex items-center rounded-md border border-border bg-muted px-2 py-1 text-xs font-medium text-muted-foreground">
                  {copy.badge}
                </div>
                <h1 className="text-3xl font-semibold leading-tight tracking-normal">{copy.title}</h1>
                <p className="text-sm leading-6 text-muted-foreground">{copy.description}</p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 border-t border-border pt-6 text-xs">
              <div>
                <p className="font-semibold">Один вход</p>
                <p className="mt-1 text-muted-foreground">Email или телефон</p>
              </div>
              <div>
                <p className="font-semibold">Кабинеты</p>
                <p className="mt-1 text-muted-foreground">Выбор при необходимости</p>
              </div>
              <div>
                <p className="font-semibold">Роли</p>
                <p className="mt-1 text-muted-foreground">Внутри аккаунта</p>
              </div>
            </div>
          </section>

          <section className="flex items-center justify-center">
            <Card className="w-full rounded-md border-border shadow-none">
              <CardHeader className="space-y-4 border-b border-border px-5 py-5">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="flex size-10 items-center justify-center rounded-md border border-border bg-muted text-2xl lg:hidden">
                      {emoji}
                    </div>
                    <div>
                      <CardTitle className="text-xl font-semibold tracking-normal">
                        {workspaces ? 'Выберите кабинет' : copy.title}
                      </CardTitle>
                      <CardDescription className="mt-1 text-sm">{platformName}</CardDescription>
                    </div>
                  </div>
                  <div className="rounded-md border border-border bg-muted px-2 py-1 text-xs font-medium text-muted-foreground">
                    {copy.badge}
                  </div>
                </div>
                <p className="text-sm leading-6 text-muted-foreground lg:hidden">
                  {workspaces ? 'У этого аккаунта несколько кабинетов.' : copy.description}
                </p>
              </CardHeader>

              <CardContent className="px-5 py-5">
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
                          Email или телефон
                        </Label>
                        <div className="relative">
                          <Mail className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                          <Input
                            id="identifier"
                            type="text"
                            placeholder="name@example.com"
                            value={identifier}
                            onChange={(e) => setIdentifier(e.target.value)}
                            className="h-10 rounded-md bg-background pl-9"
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
                            type="password"
                            placeholder="Введите пароль"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            className="h-10 rounded-md bg-background pl-9"
                            disabled={isLoading}
                            autoComplete="current-password"
                          />
                        </div>
                      </div>

                      <Button type="submit" className="h-10 w-full rounded-md font-medium" disabled={isLoading}>
                        {isLoading ? 'Проверяем доступ' : 'Войти'}
                        {!isLoading && <ArrowRight className="size-4" />}
                      </Button>
                    </form>

                    {allowRegistration && (
                      <div className="mt-4 rounded-md border border-border bg-muted/40 p-3">
                        <div className="flex items-center justify-between gap-3">
                          <div>
                            <p className="text-sm font-medium">Новая клиника</p>
                            <p className="mt-1 text-xs text-muted-foreground">Создайте кабинет владельца.</p>
                          </div>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setIsRegistering(true)}
                            disabled={isLoading}
                            className="rounded-md"
                          >
                            <Plus className="size-4" />
                            Регистрация
                          </Button>
                        </div>
                      </div>
                    )}

                  </>
                )}
              </CardContent>
            </Card>
          </section>
        </div>
      </main>
    </div>
  );
};
