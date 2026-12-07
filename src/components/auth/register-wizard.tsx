import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { toast } from 'sonner';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  Globe,
  Lock,
  Mail,
  MapPin,
  Phone,
  ShieldCheck,
  User
} from 'lucide-react';

const steps = [
  { id: 1, label: 'Контакты', title: 'Владелец клиники', description: 'Контактные данные главного администратора.' },
  { id: 2, label: 'Клиника', title: 'Данные клиники', description: 'Название, город и фактический адрес.' },
  { id: 3, label: 'Команда', title: 'Размер команды', description: 'Поможет настроить стартовый профиль клиники.' },
  { id: 4, label: 'Адрес', title: 'Адрес клиники', description: 'Короткое имя для страницы вашей клиники.' }
];

const staffOptions = [
  { value: '1-5', label: '1 - 5 сотрудников', description: 'Небольшая клиника или частный кабинет' },
  { value: '6-15', label: '6 - 15 сотрудников', description: 'Клиника с несколькими врачами' },
  { value: '16-30', label: '16 - 30 сотрудников', description: 'Ветеринарный центр среднего масштаба' },
  { value: '31+', label: '31+ сотрудник', description: 'Сеть клиник или крупный госпиталь' }
];

const formatPhoneNumber = (value: string) => {
  if (!value) return value;

  const phoneNumber = value.replace(/[^\d]/g, '');
  let digits = phoneNumber;

  if (phoneNumber[0] === '7' || phoneNumber[0] === '8') {
    digits = phoneNumber.substring(1);
  }

  const len = digits.length;
  if (len === 0) return '+7 (';
  if (len <= 3) return `+7 (${digits}`;
  if (len <= 6) return `+7 (${digits.slice(0, 3)}) ${digits.slice(3)}`;
  if (len <= 8) return `+7 (${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
  return `+7 (${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6, 8)}-${digits.slice(8, 10)}`;
};

interface RegisterWizardProps {
  onClose: () => void;
  onSuccess: (data: { email: string; username: string; password: string; subdomain: string }) => void;
}

export const RegisterWizard: React.FC<RegisterWizardProps> = ({ onClose, onSuccess }) => {
  const [step, setStep] = useState(1);
  const [isLoading, setIsLoading] = useState(false);
  const [copiedField, setCopiedField] = useState<'pass' | 'login' | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [formData, setFormData] = useState({
    name: '',
    phone: '',
    email: '',
    clinicName: '',
    city: '',
    address: '',
    staffSize: '1-5',
    subdomain: '',
    password: '',
    consent1: false,
    consent2: false
  });
  const [result, setResult] = useState<{ email: string; username: string; password: string; subdomain: string } | null>(null);

  const currentStep = steps.find((item) => item.id === step) || steps[0];
  const progress = step < 5 ? `${step}/4` : 'Готово';

  const validateStep = (): boolean => {
    switch (step) {
      case 1:
        if (!formData.name.trim()) {
          toast.error('Введите ФИО владельца');
          return false;
        }
        if (!formData.phone.trim()) {
          toast.error('Введите контактный телефон');
          return false;
        }
        if (formData.phone.length < 18) {
          toast.error('Телефон введен не полностью');
          return false;
        }
        if (!formData.email.trim() || !formData.email.includes('@')) {
          toast.error('Введите корректный email');
          return false;
        }
        return true;

      case 2:
        if (!formData.clinicName.trim()) {
          toast.error('Укажите название клиники');
          return false;
        }
        if (!formData.city.trim()) {
          toast.error('Введите город');
          return false;
        }
        if (!formData.address.trim()) {
          toast.error('Укажите адрес клиники');
          return false;
        }
        return true;

      case 3:
        if (!formData.staffSize) {
          toast.error('Выберите размер команды');
          return false;
        }
        return true;

      case 4: {
        const cleanSubdomain = formData.subdomain.trim().toLowerCase();

        if (!cleanSubdomain) {
          toast.error('Придумайте короткий адрес');
          return false;
        }
        if (!/^[a-z0-9-]+$/.test(cleanSubdomain)) {
          toast.error('Адрес может содержать только латинские буквы, цифры и дефисы');
          return false;
        }
        if (formData.password.trim() && formData.password.trim().length < 8) {
          toast.error('Пароль должен содержать минимум 8 символов');
          return false;
        }
        if (!formData.consent1 || !formData.consent2) {
          toast.error('Подтвердите согласия для регистрации');
          return false;
        }
        return true;
      }

      default:
        return true;
    }
  };

  const handleNext = () => {
    if (validateStep()) {
      setStep((value) => value + 1);
    }
  };

  const handleBack = () => {
    if (step > 1) {
      setStep((value) => value - 1);
      return;
    }

    onClose();
  };

  const handleRegister = async () => {
    if (!validateStep()) return;

    setIsLoading(true);

    try {
      const res = await fetch('/api/auth/register-owner', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData)
      });
      const data = await res.json().catch(() => ({}));

      if (res.ok) {
        setResult({
          email: data.email,
          username: data.username,
          password: data.password,
          subdomain: data.subdomain
        });
        setStep(5);
        toast.success('Клиника создана');
      } else {
        toast.error(data.error || 'Ошибка при регистрации');
      }
    } catch {
      toast.error('Не удалось связаться с сервером');
    } finally {
      setIsLoading(false);
    }
  };

  const handleFinish = () => {
    if (result) {
      onSuccess(result);
    } else {
      onClose();
    }
  };

  const copyToClipboard = async (text: string, type: 'pass' | 'login') => {
    await navigator.clipboard.writeText(text);
    setCopiedField(type);
    toast.success(type === 'pass' ? 'Пароль скопирован' : 'Email скопирован');
    window.setTimeout(() => setCopiedField(null), 1800);
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <main className="mx-auto flex min-h-screen w-full max-w-5xl items-center justify-center px-4 py-6 sm:px-6 lg:px-8">
        <Card className="w-full rounded-md border-border shadow-none">
          <CardHeader className="border-b border-border px-5 py-5">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div className="space-y-1">
                <CardTitle className="text-xl font-semibold tracking-normal">
                  {step === 5 ? 'Клиника зарегистрирована' : 'Регистрация клиники'}
                </CardTitle>
                <CardDescription>
                  {step === 5 ? 'Сохраните данные для первого входа.' : currentStep.description}
                </CardDescription>
              </div>

              <div className="flex items-center gap-2 rounded-md border border-border bg-muted px-2.5 py-1.5 text-xs font-medium text-muted-foreground">
                {step === 5 ? <CheckCircle2 className="size-4 text-primary" /> : <ShieldCheck className="size-4" />}
                {progress}
              </div>
            </div>

            {step < 5 && (
              <div className="mt-5 grid grid-cols-4 gap-2">
                {steps.map((item) => {
                  const isActive = item.id === step;
                  const isDone = item.id < step;

                  return (
                    <div
                      key={item.id}
                      className={`rounded-md border px-2.5 py-2 text-xs transition-colors ${
                        isActive
                          ? 'border-primary bg-primary/5 text-foreground'
                          : isDone
                            ? 'border-border bg-muted text-foreground'
                            : 'border-border bg-background text-muted-foreground'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`flex size-5 shrink-0 items-center justify-center rounded-sm border text-[10px] ${
                            isActive || isDone ? 'border-primary bg-primary text-primary-foreground' : 'border-border'
                          }`}
                        >
                          {isDone ? <Check className="size-3" /> : item.id}
                        </span>
                        <span className="truncate font-medium">{item.label}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardHeader>

          <CardContent className="px-5 py-5">
            {step < 5 && (
              <div className="mb-5">
                <h2 className="text-base font-semibold">{currentStep.title}</h2>
                <p className="mt-1 text-sm text-muted-foreground">{currentStep.description}</p>
              </div>
            )}

            {step === 1 && (
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2 md:col-span-2">
                  <Label htmlFor="reg_name" className="text-xs font-medium text-muted-foreground">
                    ФИО владельца
                  </Label>
                  <div className="relative">
                    <User className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="reg_name"
                      placeholder="Иванов Иван Иванович"
                      value={formData.name}
                      onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                      className="h-10 rounded-md bg-background pl-9"
                      autoComplete="name"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="reg_phone" className="text-xs font-medium text-muted-foreground">
                    Телефон
                  </Label>
                  <div className="relative">
                    <Phone className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="reg_phone"
                      placeholder="+7 (999) 123-45-67"
                      value={formData.phone}
                      onChange={(e) => {
                        const formatted = formatPhoneNumber(e.target.value);
                        if (formatted.length <= 18) {
                          setFormData({ ...formData, phone: formatted });
                        }
                      }}
                      type="tel"
                      className="h-10 rounded-md bg-background pl-9 font-mono text-sm"
                      autoComplete="tel"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="reg_email" className="text-xs font-medium text-muted-foreground">
                    Email
                  </Label>
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="reg_email"
                      placeholder="owner@myclinic.ru"
                      value={formData.email}
                      onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                      type="email"
                      className="h-10 rounded-md bg-background pl-9"
                      autoComplete="email"
                    />
                  </div>
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2 md:col-span-2">
                  <Label htmlFor="reg_clinic" className="text-xs font-medium text-muted-foreground">
                    Название клиники
                  </Label>
                  <div className="relative">
                    <Building2 className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="reg_clinic"
                      placeholder='Ветеринарный центр "Верные друзья"'
                      value={formData.clinicName}
                      onChange={(e) => setFormData({ ...formData, clinicName: e.target.value })}
                      className="h-10 rounded-md bg-background pl-9"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="reg_city" className="text-xs font-medium text-muted-foreground">
                    Город
                  </Label>
                  <div className="relative">
                    <MapPin className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="reg_city"
                      placeholder="Москва"
                      value={formData.city}
                      onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                      className="h-10 rounded-md bg-background pl-9"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="reg_address" className="text-xs font-medium text-muted-foreground">
                    Адрес
                  </Label>
                  <div className="relative">
                    <MapPin className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="reg_address"
                      placeholder="ул. Ленина, д. 10"
                      value={formData.address}
                      onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                      className="h-10 rounded-md bg-background pl-9"
                    />
                  </div>
                </div>
              </div>
            )}

            {step === 3 && (
              <div className="grid gap-3 md:grid-cols-2">
                {staffOptions.map((option) => {
                  const isSelected = formData.staffSize === option.value;

                  return (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setFormData({ ...formData, staffSize: option.value })}
                      className={`rounded-md border p-4 text-left transition-colors ${
                        isSelected ? 'border-primary bg-primary/5' : 'border-border bg-background hover:bg-muted'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <span
                          className={`mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-sm border ${
                            isSelected ? 'border-primary bg-primary text-primary-foreground' : 'border-border'
                          }`}
                        >
                          {isSelected && <Check className="size-3" />}
                        </span>
                        <span>
                          <span className="block text-sm font-medium">{option.label}</span>
                          <span className="mt-1 block text-xs leading-5 text-muted-foreground">{option.description}</span>
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {step === 4 && (
              <div className="space-y-5">
                <div className="space-y-2">
                  <Label htmlFor="reg_subdomain" className="text-xs font-medium text-muted-foreground">
                    Короткий адрес
                  </Label>
                  <div className="relative">
                    <Globe className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="reg_subdomain"
                      placeholder="myclinic"
                      value={formData.subdomain}
                      onChange={(e) => setFormData({ ...formData, subdomain: e.target.value.toLowerCase().replace(/\s+/g, '') })}
                      className="h-10 rounded-md bg-background pl-9 pr-24 font-mono text-sm"
                      disabled={isLoading}
                    />
                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-xs text-muted-foreground">
                      .heew.com
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Страница клиники: <span className="font-mono text-foreground">{formData.subdomain || 'myclinic'}.heew.com</span>
                  </p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="reg_password" className="text-xs font-medium text-muted-foreground">
                    Пароль для входа (необязательно)
                  </Label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="reg_password"
                      type={showPassword ? 'text' : 'password'}
                      placeholder="Минимум 8 символов или оставьте пустым для автогенерации"
                      value={formData.password}
                      onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                      className="h-10 rounded-md bg-background pl-9 pr-10"
                      disabled={isLoading}
                      autoComplete="new-password"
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

                <div className="grid gap-3 border-t border-border pt-5">
                  <label className="flex cursor-pointer items-start gap-3 rounded-md border border-border bg-background p-3 transition-colors hover:bg-muted">
                    <Switch
                      id="consent1"
                      checked={formData.consent1}
                      onCheckedChange={(value) => setFormData({ ...formData, consent1: value })}
                      disabled={isLoading}
                      className="mt-0.5 data-[state=checked]:bg-primary"
                    />
                    <span className="text-sm leading-5 text-muted-foreground">
                      Даю согласие на обработку персональных данных.
                    </span>
                  </label>

                  <label className="flex cursor-pointer items-start gap-3 rounded-md border border-border bg-background p-3 transition-colors hover:bg-muted">
                    <Switch
                      id="consent2"
                      checked={formData.consent2}
                      onCheckedChange={(value) => setFormData({ ...formData, consent2: value })}
                      disabled={isLoading}
                      className="mt-0.5 data-[state=checked]:bg-primary"
                    />
                    <span className="text-sm leading-5 text-muted-foreground">
                      Согласен с политикой обработки и защиты персональных данных.
                    </span>
                  </label>
                </div>
              </div>
            )}

            {step === 5 && result && (
              <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_280px]">
                <div className="space-y-3">
                  <div className="rounded-md border border-border bg-muted/40 p-4">
                    <p className="text-xs font-medium text-muted-foreground">Адрес клиники</p>
                    <p className="mt-1 break-all font-mono text-lg font-semibold">{result.subdomain}.heew.com</p>
                  </div>

                  <div className="rounded-md border border-border">
                    <div className="flex items-center justify-between gap-3 border-b border-border p-4">
                      <div>
                        <p className="text-xs font-medium text-muted-foreground">Email для входа</p>
                        <p className="mt-1 font-mono text-sm font-semibold">{result.email}</p>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        onClick={() => copyToClipboard(result.email, 'login')}
                        className="rounded-md"
                      >
                        {copiedField === 'login' ? <Check className="size-4 text-primary" /> : <Copy className="size-4" />}
                      </Button>
                    </div>

                    <div className="flex items-center justify-between gap-3 p-4">
                      <div>
                        <p className="text-xs font-medium text-muted-foreground">Сгенерированный пароль</p>
                        <p className="mt-1 font-mono text-sm font-semibold text-primary">{result.password}</p>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        onClick={() => copyToClipboard(result.password, 'pass')}
                        className="rounded-md"
                      >
                        {copiedField === 'pass' ? <Check className="size-4 text-primary" /> : <Copy className="size-4" />}
                      </Button>
                    </div>
                  </div>
                </div>

                <div className="rounded-md border border-border bg-background p-4">
                  <ShieldCheck className="size-5 text-primary" />
                  <p className="mt-3 text-sm font-medium">Кабинет клиники готов</p>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">
                    Сохраните данные доступа. Внутри вас ждёт пошаговый чеклист запуска: график врачей, стартовый прайс-лист, первый пациент и приём.
                  </p>
                </div>
              </div>
            )}
          </CardContent>

          <CardFooter className="flex items-center justify-between gap-3 border-t border-border bg-muted/30 px-5 py-4">
            {step === 5 ? (
              <Button onClick={handleFinish} className="ml-auto h-10 rounded-md">
                Войти в кабинет клиники
                <ArrowRight className="size-4" />
              </Button>
            ) : (
              <>
                <Button type="button" variant="outline" onClick={handleBack} disabled={isLoading} className="h-10 rounded-md">
                  <ArrowLeft className="size-4" />
                  {step === 1 ? 'Отмена' : 'Назад'}
                </Button>

                {step === 4 ? (
                  <Button type="button" onClick={handleRegister} disabled={isLoading} className="h-10 rounded-md">
                    {isLoading ? 'Создаем' : 'Создать клинику'}
                    {!isLoading && <Check className="size-4" />}
                  </Button>
                ) : (
                  <Button type="button" onClick={handleNext} className="h-10 rounded-md">
                    Далее
                    <ArrowRight className="size-4" />
                  </Button>
                )}
              </>
            )}
          </CardFooter>
        </Card>
      </main>
    </div>
  );
};
