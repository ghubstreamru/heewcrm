import React, { useState } from 'react';
import { useAuth } from '@/context/auth-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import loginDog from '@/assets/login-dog.jpg';
import { RegisterWizard } from './register-wizard';
import { LandingPage } from '@/components/landing/landing-page';
import { PricingPage } from '@/components/landing/pricing-page';
import { ComparisonPage } from '@/components/landing/comparison-page';
import { AboutPage } from '@/components/landing/about-page';
import { FeaturesPage } from '@/components/landing/features-page';
import { toast } from 'sonner';
import {
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Plus,
  ShieldCheck,
} from 'lucide-react';

interface LoginFormProps {
  portalType: 'admin' | 'client' | 'clinic';
}

interface WorkspaceOption {
  id: number;
  username: string;
  subdomain: string;
  role: string;
  role_name?: string;
  name: string;
  clinic_name?: string;
  workspace_name: string;
  permissions: string[];
}

const roleNames: Record<string, string> = {
  super_admin: 'Супер Администратор',
  tech_support_l1: 'Техподдержка L1',
  tech_support_l2: 'Техподдержка L2',
  tech_support_l3: 'Техподдержка L3',
  clinic_owner: 'Владелец клиники',
  manager: 'Управляющий клиники',
  chief_doctor: 'Главный врач',
  doctor: 'Ветеринарный врач',
  hospital_doctor: 'Врач стационара',
  assistant: 'Ассистент врача',
  laboratory: 'Лаборант',
  registrar: 'Администратор (Регистратор)',
  cashier: 'Кассир',
  groomer: 'Грумер',
  accountant: 'Бухгалтер',
  inventory_manager: 'Заведующий складом',
  client: 'Клиент',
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
  const isDirectLogin = typeof window !== 'undefined' && (
    window.location.pathname === '/login' ||
    window.location.search.includes('login=true')
  );
  const [showLanding, setShowLanding] = useState(!isDirectLogin && portalType === 'clinic' && (window.location.pathname.replace(/\/+$/, '') || '/') === '/');

  const copy = portalCopy[portalType];
  const platformName = settings?.platform_name || 'Heew';
  const allowRegistration = settings?.allow_owner_registration === 'true' && portalType === 'clinic';

  const handleDemoLogin = async () => {
    setIsLoading(true);
    const toastId = toast.loading('Вход в демонстрационную клинику...');
    try {
      const result = await login('demo@heew.ru', 'owner123');
      if (result.status === 'authenticated') {
        toast.success('Добро пожаловать в демо-клинику!', { id: toastId });
        setShowLanding(false);
      } else if (result.status === 'select_workspace' && result.workspaces?.length) {
        await selectWorkspace(result.workspaces[0]);
        toast.success('Добро пожаловать в демо-клинику!', { id: toastId });
        setShowLanding(false);
      } else {
        toast.error('Не удалось войти в демо-аккаунт', { id: toastId });
      }
    } catch {
      toast.error('Ошибка входа в демо-аккаунт', { id: toastId });
    } finally {
      setIsLoading(false);
    }
  };

  const [acceptOffer, setAcceptOffer] = useState(true);

  const isPricingPage = typeof window !== 'undefined' && window.location.pathname.replace(/\/+$/, '') === '/pricing';
  const isComparisonPage = typeof window !== 'undefined' && window.location.pathname.replace(/\/+$/, '') === '/comparison';
  const isAboutPage = typeof window !== 'undefined' && window.location.pathname.replace(/\/+$/, '') === '/about';
  const isFeaturesPage = typeof window !== 'undefined' && window.location.pathname.replace(/\/+$/, '') === '/features';

  if (isFeaturesPage && portalType === 'clinic') {
    return (
      <FeaturesPage
        onLoginClick={() => setShowLanding(false)}
        onRegisterClick={() => {
          setIsRegistering(true);
          setShowLanding(false);
        }}
        onDemoLoginClick={handleDemoLogin}
      />
    );
  }

  if (isPricingPage && portalType === 'clinic') {
    return (
      <PricingPage
        onLoginClick={() => setShowLanding(false)}
        onRegisterClick={() => {
          setIsRegistering(true);
          setShowLanding(false);
        }}
        onDemoLoginClick={handleDemoLogin}
      />
    );
  }

  if (isComparisonPage && portalType === 'clinic') {
    return (
      <ComparisonPage
        onLoginClick={() => setShowLanding(false)}
        onRegisterClick={() => {
          setIsRegistering(true);
          setShowLanding(false);
        }}
        onDemoLoginClick={handleDemoLogin}
      />
    );
  }

  if (isAboutPage && portalType === 'clinic') {
    return (
      <AboutPage
        onLoginClick={() => setShowLanding(false)}
        onRegisterClick={() => {
          setIsRegistering(true);
          setShowLanding(false);
        }}
        onDemoLoginClick={handleDemoLogin}
      />
    );
  }

  if (showLanding && portalType === 'clinic') {
    return (
      <LandingPage
        onLoginClick={() => setShowLanding(false)}
        onRegisterClick={() => {
          setIsRegistering(true);
          setShowLanding(false);
        }}
        onDemoLoginClick={handleDemoLogin}
      />
    );
  }

  if (portalType === 'client') {
    return <ClientLoginForm />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!acceptOffer) {
      toast.error('Необходимо согласиться с условиями публичной оферты');
      return;
    }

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
          {portalType === 'clinic' && (
            <button
              type="button"
              onClick={() => setShowLanding(true)}
              className="mb-6 inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              О платформе, возможностях и тарифах
            </button>
          )}

          <a href="/" aria-label="На главную Heew" className="mb-10 flex w-fit items-center gap-3">
            <img src="/favicon.svg" alt="" className="h-11 w-auto shrink-0" />
            <div>
              <p className="text-lg font-semibold leading-none">{platformName}</p>
              <p className="mt-1.5 text-xs text-muted-foreground">{copy.subtitle}</p>
            </div>
          </a>

          <Card className="w-full rounded-xl border-border shadow-none">
            <CardHeader className="space-y-4 border-b border-border px-5 py-6 sm:px-7">
                <div className="flex items-start justify-between gap-4">
                  <div>
                      <CardTitle className="text-2xl font-semibold tracking-tight">
                        {workspaces ? 'Выберите кабинет' : copy.title}
                      </CardTitle>
                      <CardDescription className="mt-2 text-sm leading-6">
                        {workspaces ? 'У этого аккаунта несколько кабинетов.' : copy.description}
                      </CardDescription>
                  </div>
                  <div className="rounded-md border border-border bg-muted px-2 py-1 text-xs font-medium text-muted-foreground">
                    {copy.badge}
                  </div>
                </div>
            </CardHeader>

            <CardContent className="px-5 py-6 sm:px-7">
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
                              {workspace.role_name || roleNames[workspace.role] || workspace.role} · {workspace.name}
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

                      <div className="flex items-start gap-2.5 pt-1">
                        <input
                          id="clinic-offer"
                          type="checkbox"
                          checked={acceptOffer}
                          onChange={(e) => setAcceptOffer(e.target.checked)}
                          disabled={isLoading}
                          className="mt-0.5 size-4 rounded border-border text-primary accent-primary focus:ring-primary focus:ring-offset-background"
                        />
                        <label htmlFor="clinic-offer" className="cursor-pointer text-xs leading-relaxed text-muted-foreground select-none">
                          Я соглашаюсь с{' '}
                          <a
                            href="/api/platform/documents/offer/pdf"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-medium text-foreground underline decoration-muted-foreground underline-offset-4 transition-colors hover:text-primary hover:decoration-primary"
                          >
                            условиями публичной оферты
                          </a>
                        </label>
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
        </div>
      </section>
    </main>
  );
};

function ClientLoginForm() {
  const { login } = useAuth();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [isOpening, setIsOpening] = useState(false);
  const [acceptOffer, setAcceptOffer] = useState(true);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!acceptOffer) {
      setError('Необходимо согласиться с условиями публичной оферты.');
      return;
    }
    if (!identifier.trim() || !password) {
      setError('Введите телефон или email и пароль.');
      return;
    }
    setError('');
    setIsLoading(true);
    const result = await login(identifier.trim(), password);
    if (result.status === 'authenticated') setIsOpening(true);
    else {
      setIsLoading(false);
      setError('Не удалось войти. Проверьте данные и попробуйте ещё раз.');
    }
  };

  return (
    <main className="owner-login h-[100svh] min-h-[600px] overflow-hidden bg-[#f6f5f1] text-[#17191c]">
      <div className="grid h-full lg:grid-cols-[minmax(360px,.94fr)_minmax(520px,1.06fr)]">
        <section className="owner-login-hero relative hidden overflow-hidden bg-[#e1d5f5] lg:block">
          <img src={loginDog} alt="" className="absolute inset-0 size-full object-cover object-[58%_center] mix-blend-multiply opacity-90" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#30263e]/85 via-transparent to-[#e1d5f5]/20" />
          <div className="relative flex min-h-screen flex-col justify-between p-10 xl:p-14">
            <a href="/" aria-label="На главную Heew" className="flex w-fit items-center gap-3 text-white"><img src="/favicon.svg" alt="Heew" className="size-9 object-contain" /><span className="text-xl font-semibold tracking-tight">Heew</span></a>
            <div className="max-w-md text-white"><p className="mb-4 text-xs font-semibold uppercase tracking-[.2em] text-white/70">Heew Care</p><h1 className="text-5xl font-semibold leading-[1.03] tracking-[-.04em] xl:text-6xl">Здоровье питомца всегда рядом</h1><p className="mt-6 max-w-sm text-base leading-7 text-white/75">Записи, назначения и важные документы в одном спокойном пространстве.</p></div>
          </div>
        </section>

        <section className="flex min-h-screen flex-col lg:justify-center">
          <div className="owner-login-mobile-hero relative h-[30svh] min-h-[185px] max-h-[245px] overflow-hidden bg-[#ffe5a6] lg:hidden">
            <img src={loginDog} alt="" className="absolute inset-0 size-full object-cover object-[58%_center] mix-blend-multiply opacity-90" />
            <div className="absolute inset-0 bg-gradient-to-b from-transparent via-transparent to-[#f6f5f1]" />
            <a href="/" aria-label="На главную Heew" className="relative flex w-fit items-center gap-3 p-5"><img src="/favicon.svg" alt="Heew" className="size-8 object-contain" /><span className="text-lg font-semibold">Heew</span></a>
          </div>
          <div className="owner-login-form-wrap relative z-10 -mt-8 min-h-0 flex-1 rounded-t-[32px] bg-[#f6f5f1] px-5 pb-4 pt-6 sm:mx-auto sm:w-full sm:max-w-[520px] sm:px-8 lg:mt-0 lg:flex-none lg:max-w-[500px] lg:px-10 lg:py-0 xl:max-w-[560px] xl:px-14">
            <div className="owner-login-stagger">
              <a href="/" aria-label="На главную Heew" className="mb-10 hidden w-fit items-center gap-3 lg:flex"><img src="/favicon.svg" alt="Heew" className="size-9 object-contain" /><span className="text-xl font-semibold tracking-tight">Heew</span></a>
              <p className="text-xs font-semibold uppercase tracking-[.2em] text-[#766d82]">Кабинет владельца</p>
              <h2 className="mt-3 text-4xl font-semibold leading-tight tracking-[-.04em] sm:text-5xl">Войти в Heew</h2>
              <p className="mt-3 max-w-md text-sm leading-6 text-muted-foreground">История здоровья и записи ваших питомцев в одном месте.</p>
              <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
                <div className="space-y-1.5"><Label htmlFor="owner-identifier" className="text-sm font-medium text-[#303337]">Телефон или email</Label><div className="relative"><Mail className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-[#8b8490]" /><Input id="owner-identifier" value={identifier} onChange={(event) => setIdentifier(event.target.value)} placeholder="name@example.com" autoComplete="username" disabled={isLoading} className="h-13 rounded-2xl border-black/10 bg-white pl-12 text-base shadow-none focus-visible:ring-[#8c78b5]" /></div></div>
                <div className="space-y-1.5"><Label htmlFor="owner-password" className="text-sm font-medium text-[#303337]">Пароль</Label><div className="relative"><Lock className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-[#8b8490]" /><Input id="owner-password" value={password} onChange={(event) => setPassword(event.target.value)} type={showPassword ? 'text' : 'password'} placeholder="Введите пароль" autoComplete="current-password" disabled={isLoading} className="h-13 rounded-2xl border-black/10 bg-white pl-12 pr-12 text-base shadow-none focus-visible:ring-[#8c78b5]" /><button type="button" aria-label={showPassword ? 'Скрыть пароль' : 'Показать пароль'} onClick={() => setShowPassword((value) => !value)} className="absolute right-3 top-1/2 flex size-10 -translate-y-1/2 items-center justify-center rounded-xl text-[#8b8490] hover:bg-black/5 hover:text-[#303337]">{showPassword ? <EyeOff className="size-5" /> : <Eye className="size-5" />}</button></div></div>
                {error && <div role="alert" className="rounded-2xl border border-[#d99a9a]/50 bg-[#fff0ef] px-4 py-3 text-sm leading-5 text-[#8b3434]">{error}</div>}

                <div className="flex items-start gap-2.5 px-1 pt-1">
                  <input
                    id="client-offer"
                    type="checkbox"
                    checked={acceptOffer}
                    onChange={(e) => setAcceptOffer(e.target.checked)}
                    disabled={isLoading || isOpening}
                    className="mt-0.5 size-4 rounded border-black/20 text-[#202326] accent-[#202326] focus:ring-[#8c78b5]"
                  />
                  <label htmlFor="client-offer" className="cursor-pointer text-xs leading-relaxed text-[#766d82] select-none">
                    Я соглашаюсь с{' '}
                    <a
                      href="/api/platform/documents/offer/pdf"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-medium text-[#202326] underline decoration-black/30 underline-offset-4 transition-colors hover:text-black hover:decoration-black"
                    >
                      условиями публичной оферты
                    </a>
                  </label>
                </div>

                <Button type="submit" disabled={isLoading || isOpening} className="h-13 w-full rounded-full bg-[#202326] text-base font-semibold text-white shadow-[0_10px_24px_rgba(32,35,38,.16)] transition hover:bg-[#303438] hover:shadow-[0_12px_28px_rgba(32,35,38,.22)] active:scale-[.99]">{isOpening ? 'Открываем кабинет…' : isLoading ? 'Проверяем данные…' : 'Войти в Heew'}{!isLoading && !isOpening && <ArrowRight className="size-5" />}</Button>
              </form>
              <div className="mt-5 flex items-start gap-3 border-t border-black/8 pt-4 text-xs leading-5 text-muted-foreground"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-[#766d82]" /><span>Данные питомцев доступны только подтверждённым владельцам и членам семьи.</span></div>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
