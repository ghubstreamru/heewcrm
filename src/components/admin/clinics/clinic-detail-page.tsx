import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { toast } from 'sonner';
import {
  GitBranch,
  Users,
  Bot,
  Activity,
  Eye,
  RefreshCw,
  Coins,
  Plus,
  CreditCard,
  ShieldAlert,
  Clock3,
  History,
  ArrowLeft,
  Flag,
} from 'lucide-react';
import { ClinicFeatureFlagsDialog } from './clinic-feature-flags-dialog';

interface ClinicDetailData {
  clinic: {
    id: number;
    subdomain: string;
    name: string;
    city?: string;
    address?: string;
    created_at: string;
  };
  branches: Array<{
    id: number;
    name: string;
    address?: string;
    phone?: string;
    status?: string;
    created_at: string;
  }>;
  members: Array<{
    id: number;
    account_id: number;
    username: string;
    role: string;
    is_banned: number;
    name: string;
    email?: string;
    phone?: string;
    created_at: string;
  }>;
  stats: {
    appointmentsCount: number;
    invoicesCount: number;
    clientsCount: number;
    petsCount: number;
    staffCount: number;
  };
  subscription?: {
    id: string;
    clinicId: number;
    planCode: string;
    planName: string;
    planDescription: string;
    status: string;
    billingPeriod: string;
    daysRemaining: number;
    trustUntil: string | null;
    trustComment: string;
    isTrustActive: boolean;
    trustDaysRemaining: number;
    isArchived: boolean;
    isPublic: boolean;
    priceMonthlyRub: number;
    priceYearlyRub: number;
    features?: Record<string, boolean>;
    limits?: Record<string, number>;
  } | null;
  trustHistory?: Array<{
    id: string;
    days_granted: number;
    valid_until: string;
    comment: string;
    granted_by_name: string;
    created_at: string;
  }>;
  planHistory?: Array<{
    id: string;
    from_plan_code: string | null;
    to_plan_code: string;
    from_plan_name?: string;
    to_plan_name?: string;
    reason: string;
    changed_by_name: string;
    migration_policy: string;
    created_at: string;
  }>;
}

interface AiDetailsData {
  clinic: { id: number; subdomain: string; name: string };
  settings: {
    clinic_id: number;
    routing_mode: string;
    default_model_id: string | null;
    monthly_credit_limit: number;
    retention_days: number;
    enabled: number;
  };
  balance: number;
  models: Array<{ id: string; model_name: string; provider_id: string }>;
  recentTransactions: Array<{
    id: string;
    run_id: string | null;
    entry_type: string;
    credits: number;
    created_at: string;
  }>;
}

interface ClinicDetailPageProps {
  clinicId: number;
  onBack: () => void;
  onImpersonate: (membershipId: number) => void;
}

export const ClinicDetailPage: React.FC<ClinicDetailPageProps> = ({
  clinicId,
  onBack,
  onImpersonate,
}) => {
  const [data, setData] = useState<ClinicDetailData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [aiData, setAiData] = useState<AiDetailsData | null>(null);

  // Форма AI настроек
  const [aiForm, setAiForm] = useState({
    monthly_credit_limit: 10000,
    default_model_id: 'auto',
    routing_mode: 'auto',
    retention_days: 30,
    enabled: true,
  });
  const [isSavingAi, setIsSavingAi] = useState(false);

  // Пополнение баланса AI
  const [isTopupOpen, setIsTopupOpen] = useState(false);
  const [topupAmount, setTopupAmount] = useState('5000');
  const [topupComment, setTopupComment] = useState('');
  const [isToppingUp, setIsToppingUp] = useState(false);

  // Выдача обещанного платежа (Траста)
  const [trustDays, setTrustDays] = useState('7');
  const [trustComment, setTrustComment] = useState('');
  const [isGrantingTrust, setIsGrantingTrust] = useState(false);

  // Смена тарифа (VIP / Архивный)
  const [changePlanCode, setChangePlanCode] = useState('');
  const [changePlanReason, setChangePlanReason] = useState('');
  const [changePlanPolicy, setChangePlanPolicy] = useState('keep_indefinitely');
  const [isChangingPlan, setIsChangingPlan] = useState(false);
  const [availablePlansList, setAvailablePlansList] = useState<
    Array<{ code: string; name: string; isPublic: boolean; isArchived: boolean }>
  >([]);

  // Feature Flags Dialog
  const [isFlagsDialogOpen, setIsFlagsDialogOpen] = useState(false);

  const fetchDetails = async () => {
    if (!clinicId) return;
    setIsLoading(true);
    try {
      const res = await fetch(`/api/admin/clinics/${clinicId}`, {
        credentials: 'same-origin',
      });
      if (res.ok) {
        const json = await res.json();
        setData(json);
      } else {
        toast.error('Не удалось загрузить данные клиники');
      }
    } catch {
      toast.error('Ошибка сети при загрузке данных клиники');
    } finally {
      setIsLoading(false);
    }
  };

  const fetchAiDetails = async () => {
    if (!clinicId) return;
    try {
      const res = await fetch(`/api/admin/clinics/${clinicId}/ai`, {
        credentials: 'same-origin',
      });
      if (res.ok) {
        const json: AiDetailsData = await res.json();
        setAiData(json);
        setAiForm({
          monthly_credit_limit: json.settings.monthly_credit_limit || 10000,
          default_model_id: json.settings.default_model_id || 'auto',
          routing_mode: json.settings.routing_mode || 'auto',
          retention_days: json.settings.retention_days || 30,
          enabled: json.settings.enabled === 1,
        });
      }
    } catch {
      // ignore
    }
  };

  const fetchPlans = async () => {
    try {
      const res = await fetch('/api/admin/billing/plans', { credentials: 'same-origin' });
      if (res.ok) {
        const json = await res.json();
        setAvailablePlansList(json.plans || []);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (clinicId) {
      fetchDetails();
      fetchAiDetails();
      fetchPlans();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clinicId]);

  const handleGrantTrust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clinicId) return;
    const days = Number(trustDays);
    if (!days || days <= 0 || days > 90) {
      toast.error('Укажите количество дней от 1 до 90');
      return;
    }
    if (!trustComment.trim() || trustComment.trim().length < 5) {
      toast.error('Укажите причину выдачи обещанного платежа (от 5 символов)');
      return;
    }

    setIsGrantingTrust(true);
    try {
      const res = await fetch(`/api/admin/billing/clinics/${clinicId}/trust`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ days, comment: trustComment.trim() }),
      });
      const json = await res.json();
      if (res.ok) {
        toast.success(`Обещанный платеж на ${days} дн. успешно выдан!`);
        setTrustComment('');
        fetchDetails();
      } else {
        toast.error(json.error || 'Не удалось выдать обещанный платеж');
      }
    } catch {
      toast.error('Ошибка сети при выдаче обещанного платежа');
    } finally {
      setIsGrantingTrust(false);
    }
  };

  const handleChangePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clinicId || !changePlanCode) {
      toast.error('Выберите целевой тариф');
      return;
    }
    if (!changePlanReason.trim() || changePlanReason.trim().length < 5) {
      toast.error('Укажите обязательную причину смены тарифа (от 5 символов)');
      return;
    }

    setIsChangingPlan(true);
    try {
      const res = await fetch(`/api/admin/billing/clinics/${clinicId}/change-plan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          planCode: changePlanCode,
          reason: changePlanReason.trim(),
          migrationPolicy: changePlanPolicy,
        }),
      });
      const json = await res.json();
      if (res.ok) {
        toast.success(`Клиника успешно переведена на тариф «${json.toPlanName || changePlanCode}»!`);
        setChangePlanReason('');
        setChangePlanCode('');
        fetchDetails();
      } else {
        toast.error(json.error || 'Не удалось сменить тариф');
      }
    } catch {
      toast.error('Ошибка сети при смене тарифа');
    } finally {
      setIsChangingPlan(false);
    }
  };

  const handleSaveAiSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clinicId) return;
    setIsSavingAi(true);
    try {
      const res = await fetch(`/api/admin/clinics/${clinicId}/ai/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          monthly_credit_limit: Number(aiForm.monthly_credit_limit),
          default_model_id: aiForm.default_model_id,
          routing_mode: aiForm.routing_mode,
          retention_days: Number(aiForm.retention_days),
          enabled: aiForm.enabled ? 1 : 0,
        }),
      });
      if (res.ok) {
        toast.success('AI-настройки клиники сохранены');
        fetchAiDetails();
      } else {
        toast.error('Ошибка при сохранении настроек AI');
      }
    } catch {
      toast.error('Ошибка сети при сохранении');
    } finally {
      setIsSavingAi(false);
    }
  };

  const handleTopupCredits = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clinicId) return;
    const amount = Number(topupAmount);
    if (!amount || amount <= 0) {
      toast.error('Укажите положительное количество кредитов');
      return;
    }
    setIsToppingUp(true);
    try {
      const res = await fetch(`/api/admin/clinics/${clinicId}/ai/credits/topup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ amount, comment: topupComment }),
      });
      if (res.ok) {
        toast.success(`Баланс клиники успешно пополнен на +${amount.toLocaleString()} кредитов`);
        setIsTopupOpen(false);
        setTopupComment('');
        fetchAiDetails();
      } else {
        toast.error('Ошибка при пополнении баланса');
      }
    } catch {
      toast.error('Ошибка сети при пополнении');
    } finally {
      setIsToppingUp(false);
    }
  };

  const getRoleBadge = (role: string) => {
    switch (role) {
      case 'clinic_owner':
        return (
          <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300">
            Владелец
          </span>
        );
      case 'doctor':
        return (
          <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
            Врач
          </span>
        );
      case 'client':
        return (
          <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300">
            Клиент
          </span>
        );
      default:
        return (
          <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-muted text-muted-foreground">
            {role}
          </span>
        );
    }
  };

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center py-24 space-y-3">
        <RefreshCw className="h-8 w-8 animate-spin text-primary opacity-60" />
        <p className="text-xs text-muted-foreground font-semibold">Загрузка данных клиники...</p>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="text-center py-16 space-y-4">
        <p className="text-muted-foreground text-sm font-semibold">Клиника не найдена или произошла ошибка</p>
        <Button variant="outline" size="sm" onClick={onBack} className="gap-2 text-xs font-semibold">
          <ArrowLeft className="h-4 w-4" />
          Вернуться к списку клиник
        </Button>
      </div>
    );
  }

  const ownerMembership = data.members.find((m) => m.role === 'clinic_owner');

  return (
    <div className="space-y-6 animate-fade-in max-w-[1400px] mx-auto pb-12">
      {/* Верхняя навигация и шапка страницы */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border/70 pb-4">
        <div className="flex items-center gap-3">
          <Button
            variant="outline"
            size="sm"
            onClick={onBack}
            className="h-8 px-2.5 rounded border-border/80 gap-1.5 text-xs font-bold shrink-0"
          >
            <ArrowLeft className="h-4 w-4" />
            К списку клиник
          </Button>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-black text-foreground tracking-tight">
                {data.clinic.name}
              </h1>
              <code className="text-xs bg-primary/10 text-primary font-mono px-2 py-0.5 rounded font-bold">
                {data.clinic.subdomain}
              </code>
            </div>
            <p className="text-xs text-muted-foreground pt-0.5">
              ID: #{data.clinic.id} · Зарегистрирована:{' '}
              {data.clinic.created_at ? new Date(data.clinic.created_at).toLocaleDateString('ru-RU') : '—'}
            </p>
          </div>
        </div>

        {/* Быстрые действия */}
        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsFlagsDialogOpen(true)}
            className="h-8 font-bold gap-1.5 text-xs rounded border-amber-500/30 text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30"
          >
            <Flag className="h-4 w-4" />
            Feature Flags
          </Button>

          {ownerMembership && ownerMembership.is_banned !== 1 && (
            <Button
              size="sm"
              onClick={() => onImpersonate(ownerMembership.id)}
              className="h-8 font-bold gap-1.5 text-xs rounded bg-primary text-primary-foreground shadow-xs hover:bg-primary/95"
            >
              <Eye className="h-4 w-4" />
              Войти от имени владельца
            </Button>
          )}
        </div>
      </div>

      {/* 1. Блок аналитики и показателей клиники */}
      <div className="space-y-3">
        <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
          <Activity className="h-4 w-4 text-primary" />
          Аналитика и показатели
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div className="p-3.5 rounded border border-border/80 bg-card shadow-xs">
            <p className="text-[11px] font-bold text-muted-foreground uppercase">Приемов</p>
            <p className="text-2xl font-black text-primary pt-1">{data.stats.appointmentsCount}</p>
          </div>
          <div className="p-3.5 rounded border border-border/80 bg-card shadow-xs">
            <p className="text-[11px] font-bold text-muted-foreground uppercase">Счетов выставлено</p>
            <p className="text-2xl font-black text-foreground pt-1">{data.stats.invoicesCount}</p>
          </div>
          <div className="p-3.5 rounded border border-border/80 bg-card shadow-xs">
            <p className="text-[11px] font-bold text-muted-foreground uppercase">Клиентов</p>
            <p className="text-2xl font-black text-foreground pt-1">{data.stats.clientsCount}</p>
          </div>
          <div className="p-3.5 rounded border border-border/80 bg-card shadow-xs">
            <p className="text-[11px] font-bold text-muted-foreground uppercase">Питомцев</p>
            <p className="text-2xl font-black text-foreground pt-1">{data.stats.petsCount}</p>
          </div>
          <div className="p-3.5 rounded border border-border/80 bg-card shadow-xs">
            <p className="text-[11px] font-bold text-muted-foreground uppercase">Врачей и владельцев</p>
            <p className="text-2xl font-black text-emerald-600 dark:text-emerald-400 pt-1">
              {data.stats.staffCount}
            </p>
          </div>
        </div>
      </div>

      {/* 2. Блок филиалов и персонала */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Филиалы */}
        <div className="border border-border/80 rounded bg-card p-4 space-y-3 shadow-xs">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
              <GitBranch className="h-4 w-4 text-primary" />
              Филиалы сети ({data.branches.length})
            </h3>
          </div>
          {data.branches.length === 0 ? (
            <p className="text-xs text-muted-foreground py-4">Филиалы не созданы (используется главный офис)</p>
          ) : (
            <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
              {data.branches.map((b) => (
                <div
                  key={b.id}
                  className="p-2.5 rounded border border-border/60 bg-muted/20 flex items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <p className="font-bold text-foreground">{b.name}</p>
                    <p className="text-muted-foreground text-[11px]">
                      {b.address || 'Адрес не указан'} {b.phone ? `· ${b.phone}` : ''}
                    </p>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                      b.status === 'active' || !b.status
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'bg-muted text-muted-foreground'
                    }`}
                  >
                    {b.status === 'active' || !b.status ? 'Активен' : 'Неактивен'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Сотрудники */}
        <div className="border border-border/80 rounded bg-card p-4 space-y-3 shadow-xs">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
              <Users className="h-4 w-4 text-primary" />
              Персонал клиники ({data.members.length})
            </h3>
          </div>
          <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
            {data.members.map((m) => (
              <div
                key={m.id}
                className="p-2.5 rounded border border-border/60 bg-muted/20 flex items-center justify-between gap-3 text-xs"
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-foreground">{m.name}</span>
                    {getRoleBadge(m.role)}
                    {m.is_banned === 1 && (
                      <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-800 text-[10px] font-bold">Бан</span>
                    )}
                  </div>
                  <p className="text-muted-foreground font-mono text-[11px]">
                    @{m.username} {m.email ? `· ${m.email}` : ''}
                  </p>
                </div>
                {m.is_banned !== 1 && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => onImpersonate(m.id)}
                    className="h-7 text-xs font-semibold gap-1 shrink-0 rounded"
                  >
                    <Eye className="h-3 w-3" />
                    Войти
                  </Button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 3. AI и Квоты */}
      <div className="border border-border/80 rounded bg-card p-4 space-y-3 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
              <Bot className="h-4 w-4 text-primary" />
              AI Платформа, Квоты и Модели
            </h3>
            <p className="text-xs text-muted-foreground pt-0.5">
              Управление квотами нейросетей, лимитами и историей AI-потреблений клиники
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-2.5 py-1 rounded text-xs">
              <Coins className="h-3.5 w-3.5 text-amber-500" />
              <span className="text-xs font-black font-mono text-foreground">
                {aiData?.balance?.toLocaleString() || 0}
              </span>
              <span className="text-[10px] font-semibold text-muted-foreground">credits</span>
            </div>
            <Button
              size="sm"
              onClick={() => setIsTopupOpen(true)}
              className="h-7.5 bg-primary text-primary-foreground font-bold gap-1 text-xs rounded shadow-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              Пополнить
            </Button>
          </div>
        </div>

        <form onSubmit={handleSaveAiSettings} className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-border/50">
          <div className="space-y-1">
            <Label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Месячный лимит (credits)
            </Label>
            <Input
              type="number"
              value={aiForm.monthly_credit_limit}
              onChange={(e) => setAiForm({ ...aiForm, monthly_credit_limit: Number(e.target.value) })}
              className="h-8 text-xs rounded bg-background"
              min={0}
            />
          </div>

          <div className="space-y-1">
            <Label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Модель по умолчанию
            </Label>
            <Select
              value={aiForm.default_model_id}
              onValueChange={(val) => setAiForm({ ...aiForm, default_model_id: val || 'auto' })}
            >
              <SelectTrigger className="h-8 text-xs rounded bg-background">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="auto">Auto (Smart Router)</SelectItem>
                <SelectItem value="gemini-2.5-pro">Gemini 2.5 Pro (Google)</SelectItem>
                <SelectItem value="gemini-2.5-flash">Gemini 2.5 Flash (Быстрая)</SelectItem>
                <SelectItem value="claude-3-7-sonnet">Claude 3.7 Sonnet (Anthropic)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-end justify-between gap-3">
            <div className="flex items-center gap-2 pb-1">
              <Switch
                checked={aiForm.enabled}
                onCheckedChange={(checked) => setAiForm({ ...aiForm, enabled: checked })}
              />
              <Label className="text-xs font-semibold text-foreground">AI доступен клинике</Label>
            </div>
            <Button
              type="submit"
              disabled={isSavingAi}
              size="sm"
              className="h-8 text-xs font-bold rounded px-3"
            >
              {isSavingAi ? 'Сохранение...' : 'Сохранить AI'}
            </Button>
          </div>
        </form>
      </div>

      {/* 4. БЛОК В САМОМ НИЗУ: Тарифы, Смена тарифа и Выдача обещанного платежа (Траста) */}
      <div className="border border-border/80 rounded bg-card p-5 space-y-4 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border/60 pb-3">
          <div>
            <h2 className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-primary" />
              Подписка, Тарифный план и Обещанный платеж (Траст)
            </h2>
            <p className="text-xs text-muted-foreground pt-0.5">
              Управление биллингом тенанта: перевод на скрытые/архивные тарифы, продление и выдача траста
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="text-right">
              <div className="flex items-center gap-2">
                <span className="text-base font-bold text-foreground">
                  {data.subscription?.planName || data.subscription?.planCode || 'Не назначен'}
                </span>
                {data.subscription?.isArchived && (
                  <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-zinc-200 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-300">
                    Архивный
                  </span>
                )}
                {!data.subscription?.isPublic && !data.subscription?.isArchived && (
                  <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                    Скрытый VIP
                  </span>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground">
                Осталось: <strong className="text-foreground">{data.subscription?.daysRemaining ?? 0} дн.</strong>
              </p>
            </div>

            <span
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-bold ${
                data.subscription?.status === 'active'
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                  : data.subscription?.status === 'trialing'
                  ? 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300'
                  : 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300'
              }`}
            >
              {data.subscription?.status === 'active'
                ? 'Подписка активна'
                : data.subscription?.status === 'trialing'
                ? 'Пробный доступ'
                : 'Требует оплаты'}
            </span>
          </div>
        </div>

        {/* Если сейчас действует активный траст */}
        {data.subscription?.isTrustActive && (
          <div className="p-3 rounded border border-primary/30 bg-primary/5 text-xs flex items-center gap-2.5">
            <Clock3 className="size-4 text-primary shrink-0" />
            <div>
              <span className="font-bold text-foreground">
                Активен обещанный платеж (осталось {data.subscription.trustDaysRemaining} дн.):
              </span>{' '}
              <span className="text-muted-foreground">
                {data.subscription.trustComment || 'Без комментария'}
              </span>
            </div>
          </div>
        )}

        {/* Смена тарифа */}
        <form onSubmit={handleChangePlan} className="p-3.5 rounded border border-border/70 bg-muted/20 space-y-3">
          <div className="space-y-0.5">
            <p className="text-xs font-bold text-foreground flex items-center gap-1.5">
              <CreditCard className="size-3.5 text-primary" />
              Перевод клиники на другой тариф (включая скрытый VIP и архивные)
            </p>
            <p className="text-[11px] text-muted-foreground">
              Перевести может сотрудник техподдержки или супер-админ с обязательным обоснованием в аудите.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div className="space-y-1">
              <Label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Целевой тариф *
              </Label>
              <Select value={changePlanCode} onValueChange={(val) => setChangePlanCode(val || '')}>
                <SelectTrigger className="h-8 text-xs rounded bg-background">
                  <SelectValue placeholder="Выберите тариф" />
                </SelectTrigger>
                <SelectContent>
                  {availablePlansList.map((p) => (
                    <SelectItem key={p.code} value={p.code}>
                      {p.name} {p.isArchived ? '(Архив)' : !p.isPublic ? '(Скрытый VIP)' : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Политика миграции
              </Label>
              <Select value={changePlanPolicy} onValueChange={(val) => setChangePlanPolicy(val || 'keep_indefinitely')}>
                <SelectTrigger className="h-8 text-xs rounded bg-background">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="keep_indefinitely">Бессрочно на этом тарифе</SelectItem>
                  <SelectItem value="scheduled_transition">Запланировать переход</SelectItem>
                  <SelectItem value="temporary_trial">Временный промо-период</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1">
            <Label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Обязательная причина смены тарифа * (от 5 символов)
            </Label>
            <Input
              value={changePlanReason}
              onChange={(e) => setChangePlanReason(e.target.value)}
              placeholder="Например: Перевод на скрытый VIP-тариф для сети клиник по спецсогласованию"
              className="h-8 text-xs rounded bg-background"
              required
              minLength={5}
            />
          </div>

          <div className="flex justify-end pt-1">
            <Button
              type="submit"
              disabled={isChangingPlan || !changePlanCode || changePlanReason.trim().length < 5}
              size="sm"
              className="h-7.5 text-xs font-bold gap-1.5 rounded"
            >
              <CreditCard className="size-3.5" />
              {isChangingPlan ? 'Смена тарифа...' : 'Применить новый тариф'}
            </Button>
          </div>
        </form>

        {/* ФОРМА ВЫДАЧИ ТРАСТА (ОБЕЩАННОГО ПЛАТЕЖА) В САМОМ НИЗУ */}
        <div className="p-3.5 rounded border border-border/70 bg-muted/20 space-y-3">
          <div className="space-y-0.5">
            <p className="text-xs font-bold text-foreground flex items-center gap-1.5">
              <ShieldAlert className="size-3.5 text-primary" />
              Выдача обещанного платежа (траста)
            </p>
            <p className="text-[11px] text-muted-foreground">
              Продлевает полный доступ к CRM на указанное число дней. Можно брать несколько раз подряд. Выдавать может только сотрудник техподдержки и супер-админ с обязательным комментарием.
            </p>
          </div>

          <form onSubmit={handleGrantTrust} className="space-y-3 pt-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  Количество дней *
                </Label>
                <Select value={trustDays} onValueChange={(val) => setTrustDays(val || '7')}>
                  <SelectTrigger className="h-8 text-xs rounded bg-background">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="3">3 дня (Срочный)</SelectItem>
                    <SelectItem value="7">7 дней (Стандартный)</SelectItem>
                    <SelectItem value="14">14 дней (Расширенный)</SelectItem>
                    <SelectItem value="30">30 дней (VIP / Экстренный)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  Обязательный комментарий / обоснование *
                </Label>
                <Input
                  value={trustComment}
                  onChange={(e) => setTrustComment(e.target.value)}
                  placeholder="Например: Задержка банковского перевода по договору #123"
                  className="h-8 text-xs rounded bg-background"
                  required
                />
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <Button
                type="submit"
                disabled={isGrantingTrust || !trustComment.trim()}
                size="sm"
                className="h-7.5 text-xs font-bold gap-1.5 rounded"
              >
                <ShieldAlert className="size-3.5" />
                {isGrantingTrust ? 'Выдача...' : 'Выдать траст (обещанный платеж)'}
              </Button>
            </div>
          </form>
        </div>

        {/* История смены тарифов и выдачи трастов */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2">
          {/* История смены тарифа */}
          <div className="space-y-2">
            <p className="text-xs font-bold text-foreground flex items-center gap-1.5">
              <History className="size-3.5 text-muted-foreground" />
              История смены тарифов ({data.planHistory?.length || 0})
            </p>
            {(!data.planHistory || data.planHistory.length === 0) ? (
              <p className="text-xs text-muted-foreground py-2 italic">История смены тарифа отсутствует</p>
            ) : (
              <div className="border border-border/70 rounded-xl overflow-hidden max-h-48 overflow-y-auto">
                <Table>
                  <TableHeader className="bg-muted/40">
                    <TableRow>
                      <TableHead className="py-2 text-[10px] font-bold">Дата</TableHead>
                      <TableHead className="py-2 text-[10px] font-bold">С тарифа</TableHead>
                      <TableHead className="py-2 text-[10px] font-bold">На тариф</TableHead>
                      <TableHead className="py-2 text-[10px] font-bold">Причина / Автор</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.planHistory.map((h) => (
                      <TableRow key={h.id} className="text-xs">
                        <TableCell className="py-2 font-mono text-[10px] text-muted-foreground whitespace-nowrap">
                          {new Date(h.created_at).toLocaleString('ru-RU')}
                        </TableCell>
                        <TableCell className="py-2 text-muted-foreground">
                          {h.from_plan_name || h.from_plan_code || '—'}
                        </TableCell>
                        <TableCell className="py-2 font-bold text-foreground">
                          {h.to_plan_name || h.to_plan_code}
                        </TableCell>
                        <TableCell className="py-2">
                          <p className="text-[11px] text-foreground">{h.reason}</p>
                          <p className="text-[10px] text-muted-foreground">Сотрудник: {h.changed_by_name}</p>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>

          {/* История выдачи трастов */}
          <div className="space-y-2">
            <p className="text-xs font-bold text-foreground flex items-center gap-1.5">
              <History className="size-3.5 text-muted-foreground" />
              История обещанных платежей ({data.trustHistory?.length || 0})
            </p>
            {(!data.trustHistory || data.trustHistory.length === 0) ? (
              <p className="text-xs text-muted-foreground py-2 italic">Обещанные платежи ранее не выдавались</p>
            ) : (
              <div className="border border-border/70 rounded-xl overflow-hidden max-h-48 overflow-y-auto">
                <Table>
                  <TableHeader className="bg-muted/40">
                    <TableRow>
                      <TableHead className="py-2 text-[10px] font-bold">Дата</TableHead>
                      <TableHead className="py-2 text-[10px] font-bold">Дней</TableHead>
                      <TableHead className="py-2 text-[10px] font-bold">До даты</TableHead>
                      <TableHead className="py-2 text-[10px] font-bold">Комментарий / Сотрудник</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.trustHistory.map((t) => (
                      <TableRow key={t.id} className="text-xs">
                        <TableCell className="py-2 font-mono text-[10px] text-muted-foreground whitespace-nowrap">
                          {new Date(t.created_at).toLocaleString('ru-RU')}
                        </TableCell>
                        <TableCell className="py-2 font-bold text-indigo-600 dark:text-indigo-400">
                          +{t.days_granted} дн.
                        </TableCell>
                        <TableCell className="py-2 font-mono text-[10px] text-muted-foreground whitespace-nowrap">
                          {new Date(t.valid_until).toLocaleDateString('ru-RU')}
                        </TableCell>
                        <TableCell className="py-2">
                          <p className="text-[11px] text-foreground font-medium">{t.comment}</p>
                          <p className="text-[10px] text-muted-foreground">{t.granted_by_name}</p>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Диалог Feature Flags */}
      <ClinicFeatureFlagsDialog
        clinic={data.clinic}
        open={isFlagsDialogOpen}
        onOpenChange={setIsFlagsDialogOpen}
      />

      {/* Диалог пополнения кредитов */}
      <Dialog open={isTopupOpen} onOpenChange={setIsTopupOpen}>
        <DialogContent className="sm:max-w-[400px]">
          <DialogHeader>
            <div className="flex items-center gap-2">
              <Coins className="h-5 w-5 text-amber-500" />
              <DialogTitle className="text-base font-bold">Пополнение баланса AI-кредитов</DialogTitle>
            </div>
            <DialogDescription className="text-xs">
              Начисление кредитов для клиники <strong>{data.clinic.name}</strong>.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleTopupCredits} className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="topup_amt" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Количество кредитов *
              </Label>
              <Input
                id="topup_amt"
                type="number"
                value={topupAmount}
                onChange={(e) => setTopupAmount(e.target.value)}
                placeholder="5000"
                className="h-9 text-sm font-mono font-bold"
                required
                min={1}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="topup_comm" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Комментарий / Назначение
              </Label>
              <Input
                id="topup_comm"
                value={topupComment}
                onChange={(e) => setTopupComment(e.target.value)}
                placeholder="Оплата стартового пакета..."
                className="h-9 text-xs"
              />
            </div>

            <DialogFooter className="gap-2 sm:gap-0 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsTopupOpen(false)}
                disabled={isToppingUp}
                className="h-9 text-xs rounded-lg"
              >
                Отмена
              </Button>
              <Button
                type="submit"
                disabled={isToppingUp}
                className="bg-primary text-primary-foreground font-bold h-9 text-xs rounded-lg"
              >
                {isToppingUp ? 'Начисление...' : 'Начислить кредиты'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};
