import React, { useEffect, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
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
import { toast } from 'sonner';
import {
  Building2,
  GitBranch,
  Users,
  Bot,
  Activity,
  Eye,
  RefreshCw,
  MapPin,
  Coins,
  Plus,
  Save,
  CreditCard,
  ShieldAlert,
  Clock3,
  History,
} from 'lucide-react';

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
    idempotency_key: string;
    created_at: string;
  }>;
}

interface ClinicDetailModalProps {
  clinicId: number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImpersonate: (membershipId: number) => void;
}

export const ClinicDetailModal: React.FC<ClinicDetailModalProps> = ({
  clinicId,
  open,
  onOpenChange,
  onImpersonate,
}) => {
  const [data, setData] = useState<ClinicDetailData | null>(null);
  const [aiData, setAiData] = useState<AiDetailsData | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingAi, setIsLoadingAi] = useState(false);

  // Форма настроек AI
  const [aiForm, setAiForm] = useState({
    monthly_credit_limit: 10000,
    default_model_id: 'auto',
    routing_mode: 'auto',
    retention_days: 30,
    enabled: true,
  });
  const [isSavingAi, setIsSavingAi] = useState(false);

  // Диалог пополнения кредитов
  const [isTopupOpen, setIsTopupOpen] = useState(false);
  const [topupAmount, setTopupAmount] = useState('5000');
  const [topupComment, setTopupComment] = useState('');
  const [isToppingUp, setIsToppingUp] = useState(false);

  // Форма выдачи обещанного платежа (траста)
  const [trustDays, setTrustDays] = useState('7');
  const [trustComment, setTrustComment] = useState('');
  const [isGrantingTrust, setIsGrantingTrust] = useState(false);

  // Форма смены тарифа клиники
  const [changePlanCode, setChangePlanCode] = useState('');
  const [changePlanReason, setChangePlanReason] = useState('');
  const [changePlanPolicy, setChangePlanPolicy] = useState('keep_indefinitely');
  const [isChangingPlan, setIsChangingPlan] = useState(false);
  const [availablePlansList, setAvailablePlansList] = useState<Array<{ code: string; name: string; isPublic: boolean; isArchived: boolean }>>([]);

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
    setIsLoadingAi(true);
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
    } finally {
      setIsLoadingAi(false);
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
    if (open && clinicId) {
      fetchDetails();
      fetchAiDetails();
      fetchPlans();
    } else {
      setData(null);
      setAiData(null);
      setTrustDays('7');
      setTrustComment('');
      setChangePlanCode('');
      setChangePlanReason('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, clinicId]);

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
    if (!clinicId) return;
    if (!changePlanCode) {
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
        toast.success(`Тариф клиники изменен на «${json.planName || changePlanCode}»`);
        setChangePlanReason('');
        setChangePlanCode('');
        fetchDetails();
      } else {
        toast.error(json.error || 'Не удалось изменить тариф клиники');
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
          ...aiForm,
          default_model_id: aiForm.default_model_id === 'auto' ? null : aiForm.default_model_id,
        }),
      });
      if (res.ok) {
        toast.success('Настройки AI клиники сохранены');
        fetchAiDetails();
      } else {
        toast.error('Ошибка сохранения настроек AI');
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
      toast.error('Укажите корректное положительное число кредитов');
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
        return <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300">Владелец</span>;
      case 'doctor':
        return <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">Врач</span>;
      case 'client':
        return <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300">Клиент</span>;
      default:
        return <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-muted text-muted-foreground">{role}</span>;
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-[750px] max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <div className="flex items-center gap-2">
              <div className="p-2 rounded-xl bg-primary/10 text-primary">
                <Building2 className="h-5 w-5" />
              </div>
              <div>
                <DialogTitle className="text-lg font-bold flex items-center gap-2">
                  {data?.clinic.name || 'Карточка клиники'}
                  <code className="text-xs bg-muted px-2 py-0.5 rounded text-muted-foreground font-mono">
                    {data?.clinic.subdomain}
                  </code>
                </DialogTitle>
                <DialogDescription className="text-xs">
                  ID клиники: #{data?.clinic.id} · Зарегистрирована: {data?.clinic.created_at ? new Date(data.clinic.created_at).toLocaleDateString() : '—'}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          {isLoading ? (
            <div className="flex justify-center py-16">
              <RefreshCw className="h-8 w-8 animate-spin text-primary opacity-60" />
            </div>
          ) : !data ? (
            <div className="text-center py-8 text-muted-foreground text-sm">Данные не найдены</div>
          ) : (
            <Tabs defaultValue="overview" className="space-y-4 pt-2">
              <TabsList className="bg-muted p-1 rounded-xl h-10 w-full justify-start">
                <TabsTrigger value="overview" className="rounded-lg text-xs font-semibold h-8 gap-1.5">
                  <Activity className="h-3.5 w-3.5" />
                  Сводка
                </TabsTrigger>
                <TabsTrigger value="branches" className="rounded-lg text-xs font-semibold h-8 gap-1.5">
                  <GitBranch className="h-3.5 w-3.5" />
                  Филиалы ({data.branches.length})
                </TabsTrigger>
                <TabsTrigger value="staff" className="rounded-lg text-xs font-semibold h-8 gap-1.5">
                  <Users className="h-3.5 w-3.5" />
                  Персонал ({data.members.length})
                </TabsTrigger>
                <TabsTrigger value="ai" className="rounded-lg text-xs font-semibold h-8 gap-1.5">
                  <Bot className="h-3.5 w-3.5" />
                  AI и Квоты
                </TabsTrigger>
                <TabsTrigger value="billing" className="rounded-lg text-xs font-semibold h-8 gap-1.5">
                  <CreditCard className="h-3.5 w-3.5" />
                  Биллинг & Траст
                </TabsTrigger>
              </TabsList>

              {/* Вкладка: Сводка */}
              <TabsContent value="overview" className="space-y-4 m-0">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 rounded-xl border bg-card text-center">
                    <p className="text-[10px] font-bold text-muted-foreground uppercase">Приемов</p>
                    <p className="text-xl font-black text-primary">{data.stats.appointmentsCount}</p>
                  </div>
                  <div className="p-3 rounded-xl border bg-card text-center">
                    <p className="text-[10px] font-bold text-muted-foreground uppercase">Счетов</p>
                    <p className="text-xl font-black text-foreground">{data.stats.invoicesCount}</p>
                  </div>
                  <div className="p-3 rounded-xl border bg-card text-center">
                    <p className="text-[10px] font-bold text-muted-foreground uppercase">Клиентов</p>
                    <p className="text-xl font-black text-foreground">{data.stats.clientsCount}</p>
                  </div>
                  <div className="p-3 rounded-xl border bg-card text-center">
                    <p className="text-[10px] font-bold text-muted-foreground uppercase">Питомцев</p>
                    <p className="text-xl font-black text-foreground">{data.stats.petsCount}</p>
                  </div>
                </div>

                <div className="p-4 rounded-xl border border-border/60 bg-muted/20 space-y-2 text-xs">
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <MapPin className="h-4 w-4 text-primary shrink-0" />
                    <span>
                      Адрес: <strong>{data.clinic.city ? `${data.clinic.city}, ` : ''}{data.clinic.address || 'Не указан'}</strong>
                    </span>
                  </div>
                </div>
              </TabsContent>

              {/* Вкладка: Филиалы */}
              <TabsContent value="branches" className="space-y-3 m-0">
                {data.branches.length === 0 ? (
                  <p className="text-center py-6 text-xs text-muted-foreground">Филиалы не созданы (используется главный офис)</p>
                ) : (
                  data.branches.map((b) => (
                    <div key={b.id} className="p-3 rounded-xl border bg-card flex items-center justify-between gap-3 text-xs">
                      <div>
                        <p className="font-bold text-foreground text-sm">{b.name}</p>
                        <p className="text-muted-foreground">{b.address || 'Адрес не указан'} {b.phone ? `· ${b.phone}` : ''}</p>
                      </div>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${b.status === 'active' || !b.status ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300' : 'bg-muted text-muted-foreground'}`}>
                        {b.status === 'active' || !b.status ? 'Активен' : 'Неактивен'}
                      </span>
                    </div>
                  ))
                )}
              </TabsContent>

              {/* Вкладка: Персонал */}
              <TabsContent value="staff" className="space-y-2 m-0 max-h-[300px] overflow-y-auto pr-1">
                {data.members.map((m) => (
                  <div key={m.id} className="p-3 rounded-xl border bg-card flex items-center justify-between gap-3 text-xs">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-foreground">{m.name}</span>
                        {getRoleBadge(m.role)}
                        {m.is_banned === 1 && (
                          <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-800 text-[10px] font-bold">Бан</span>
                        )}
                      </div>
                      <p className="text-muted-foreground font-mono text-[11px]">
                        @{m.username} {m.email ? `· ${m.email}` : ''} {m.phone ? `· ${m.phone}` : ''}
                      </p>
                    </div>
                    {m.is_banned !== 1 && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          onImpersonate(m.id);
                          onOpenChange(false);
                        }}
                        className="h-7 text-xs font-semibold gap-1 shrink-0"
                      >
                        <Eye className="h-3 w-3" />
                        Войти
                      </Button>
                    )}
                  </div>
                ))}
              </TabsContent>

              {/* Вкладка: AI и Квоты */}
              <TabsContent value="ai" className="space-y-4 m-0">
                {isLoadingAi ? (
                  <div className="flex justify-center py-12">
                    <RefreshCw className="h-6 w-6 animate-spin text-primary opacity-60" />
                  </div>
                ) : (
                  <>
                    {/* Баланс и быстрое пополнение */}
                    <div className="p-4 rounded-xl border border-primary/30 bg-primary/5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                      <div>
                        <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Текущий баланс AI-кредитов</p>
                        <div className="flex items-center gap-2 pt-1">
                          <Coins className="h-6 w-6 text-amber-500" />
                          <span className="text-2xl font-black font-mono text-foreground">
                            {aiData?.balance?.toLocaleString() || 0}
                          </span>
                          <span className="text-xs font-semibold text-muted-foreground">credits</span>
                        </div>
                      </div>
                      <Button
                        size="sm"
                        onClick={() => setIsTopupOpen(true)}
                        className="h-9 bg-primary text-primary-foreground font-bold gap-1.5 text-xs rounded-lg shadow-sm shrink-0"
                      >
                        <Plus className="h-4 w-4" />
                        Пополнить баланс
                      </Button>
                    </div>

                    {/* Настройки квот и модели */}
                    <form onSubmit={handleSaveAiSettings} className="p-4 rounded-xl border bg-card space-y-4">
                      <div className="flex items-center justify-between">
                        <div className="space-y-0.5">
                          <Label className="text-xs font-bold text-foreground">Включить AI для клиники</Label>
                          <p className="text-[11px] text-muted-foreground">Разрешить врачам клиники использовать AI-функции</p>
                        </div>
                        <Switch
                          checked={aiForm.enabled}
                          onCheckedChange={(checked) => setAiForm({ ...aiForm, enabled: checked })}
                          className="data-[state=checked]:bg-primary"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                        <div className="space-y-1">
                          <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                            Месячный лимит (credits)
                          </Label>
                          <Input
                            type="number"
                            value={aiForm.monthly_credit_limit}
                            onChange={(e) => setAiForm({ ...aiForm, monthly_credit_limit: Number(e.target.value) })}
                            className="h-9 text-xs rounded-lg"
                            required
                          />
                        </div>

                        <div className="space-y-1">
                          <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                            Модель по умолчанию
                          </Label>
                          <Select
                            value={aiForm.default_model_id}
                            onValueChange={(val) => setAiForm({ ...aiForm, default_model_id: val || 'auto' })}
                          >
                            <SelectTrigger className="h-9 text-xs rounded-lg">
                              <SelectValue placeholder="Выберите модель" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="auto">Auto (Автовыбор платформы)</SelectItem>
                              {aiData?.models?.map((m) => (
                                <SelectItem key={m.id} value={m.id}>
                                  {m.model_name} ({m.provider_id})
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>

                      <div className="flex justify-end pt-2">
                        <Button
                          type="submit"
                          disabled={isSavingAi}
                          size="sm"
                          className="h-8 text-xs font-bold gap-1.5 rounded-lg"
                        >
                          <Save className="h-3.5 w-3.5" />
                          {isSavingAi ? 'Сохранение...' : 'Сохранить параметры AI'}
                        </Button>
                      </div>
                    </form>

                    {/* История транзакций */}
                    <div className="space-y-2">
                      <p className="text-xs font-bold text-foreground">Последние операции с балансом ({aiData?.recentTransactions.length || 0})</p>
                      {aiData?.recentTransactions.length === 0 ? (
                        <p className="text-center py-4 text-xs text-muted-foreground">Транзакции отсутствуют</p>
                      ) : (
                        <div className="border rounded-xl overflow-hidden">
                          <Table>
                            <TableHeader className="bg-muted/40">
                              <TableRow>
                                <TableHead className="py-2 text-[11px] font-bold">Дата</TableHead>
                                <TableHead className="py-2 text-[11px] font-bold">Тип</TableHead>
                                <TableHead className="py-2 text-[11px] font-bold text-right">Кредиты</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {aiData?.recentTransactions.map((tx) => (
                                <TableRow key={tx.id} className="text-xs">
                                  <TableCell className="py-2 font-mono text-[10px] text-muted-foreground">
                                    {tx.created_at ? new Date(tx.created_at).toLocaleString() : '—'}
                                  </TableCell>
                                  <TableCell className="py-2">
                                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold font-mono ${
                                      tx.entry_type === 'grant' || tx.entry_type === 'topup'
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : 'bg-muted text-muted-foreground'
                                    }`}>
                                      {tx.entry_type}
                                    </span>
                                  </TableCell>
                                  <TableCell className={`py-2 text-right font-mono font-bold ${
                                    tx.credits > 0 ? 'text-emerald-600' : 'text-foreground'
                                  }`}>
                                    {tx.credits > 0 ? `+${tx.credits.toLocaleString()}` : tx.credits.toLocaleString()}
                                  </TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </TabsContent>

              {/* Вкладка: Биллинг, Тарифы и Траст */}
              <TabsContent value="billing" className="space-y-4 m-0">
                {/* Текущая подписка клиники */}
                <div className="p-4 rounded-xl border border-primary/30 bg-primary/5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Текущий тариф</p>
                      <div className="flex items-center gap-2 pt-0.5">
                        <span className="text-xl font-black text-foreground">
                          {data.subscription?.planName || data.subscription?.planCode || 'Не назначен'}
                        </span>
                        {data.subscription?.isArchived && (
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-zinc-200 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-300">
                            Архивный
                          </span>
                        )}
                        {!data.subscription?.isPublic && !data.subscription?.isArchived && (
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                            Скрытый VIP
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="text-left sm:text-right">
                      <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold ${
                        data.subscription?.status === 'active' ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' :
                        data.subscription?.status === 'trialing' ? 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300' :
                        'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300'
                      }`}>
                        {data.subscription?.status === 'active' ? 'Подписка активна' :
                         data.subscription?.status === 'trialing' ? 'Пробный доступ' : 'Требует оплаты'}
                      </span>
                      <p className="text-[11px] text-muted-foreground pt-1">
                        Осталось: <strong className="text-foreground">{data.subscription?.daysRemaining ?? 0} дн.</strong>
                      </p>
                    </div>
                  </div>

                  {/* Если есть активный траст */}
                  {data.subscription?.isTrustActive && (
                    <div className="p-2.5 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/40 text-xs flex items-center gap-2">
                      <Clock3 className="size-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      <div>
                        <span className="font-bold text-indigo-950 dark:text-indigo-200">
                          Активен обещанный платеж (осталось {data.subscription.trustDaysRemaining} дн.):
                        </span>{' '}
                        <span className="text-muted-foreground">
                          {data.subscription.trustComment || 'Без комментария'}
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                {/* Смена тарифа клиники (включая перевод на скрытые VIP/архивные) */}
                <form onSubmit={handleChangePlan} className="p-4 rounded-xl border bg-card space-y-3">
                  <div className="space-y-0.5">
                    <p className="text-xs font-bold text-foreground flex items-center gap-1.5">
                      <CreditCard className="size-3.5 text-primary" />
                      Перевод на другой тариф (VIP / Публичный / Архив)
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      Сотрудник техподдержки или супер-админ может перевести клинику на любой доступный тариф.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div className="space-y-1">
                      <Label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                        Целевой тариф *
                      </Label>
                      <Select value={changePlanCode} onValueChange={(val) => setChangePlanCode(val || '')}>
                        <SelectTrigger className="h-9 text-xs rounded-lg">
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
                        <SelectTrigger className="h-9 text-xs rounded-lg">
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
                      placeholder="Например: Перевод на закрытый тариф для сети клиник по согласованию с РОП"
                      className="h-9 text-xs rounded-lg"
                      required
                      minLength={5}
                    />
                  </div>

                  <div className="flex justify-end pt-1">
                    <Button
                      type="submit"
                      disabled={isChangingPlan || !changePlanCode || changePlanReason.trim().length < 5}
                      size="sm"
                      className="h-8 text-xs font-bold gap-1.5 rounded-lg"
                    >
                      <CreditCard className="size-3.5" />
                      {isChangingPlan ? 'Смена тарифа...' : 'Применить новый тариф'}
                    </Button>
                  </div>
                </form>

                {/* История смены тарифов */}
                {data.planHistory && data.planHistory.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-bold text-foreground flex items-center gap-1.5">
                      <History className="size-3.5 text-muted-foreground" />
                      История изменений тарифа ({data.planHistory.length})
                    </p>
                    <div className="border rounded-xl overflow-hidden max-h-40 overflow-y-auto">
                      <Table>
                        <TableHeader className="bg-muted/40">
                          <TableRow>
                            <TableHead className="py-2 text-[10px] font-bold">Дата</TableHead>
                            <TableHead className="py-2 text-[10px] font-bold">С тарифа</TableHead>
                            <TableHead className="py-2 text-[10px] font-bold">На тариф</TableHead>
                            <TableHead className="py-2 text-[10px] font-bold">Причина / Сотрудник</TableHead>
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
                  </div>
                )}

                {/* БЛОК В САМОМ НИЗУ: Выдача обещанного платежа (траста) */}
                <div className="p-4 rounded-xl border-2 border-indigo-200 dark:border-indigo-800 bg-indigo-50/40 dark:bg-indigo-950/20 space-y-3">
                  <div className="space-y-0.5">
                    <p className="text-xs font-bold text-indigo-950 dark:text-indigo-200 flex items-center gap-1.5">
                      <ShieldAlert className="size-4 text-indigo-600 dark:text-indigo-400" />
                      Выдача обещанного платежа (траста)
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      Продлевает полный доступ к CRM на выбранное число дней без триала. Можно выдавать повторно несколько раз подряд. Выдавать может только техподдержка (L2/L3) и супер-админ с обязательным комментарием.
                    </p>
                  </div>

                  <form onSubmit={handleGrantTrust} className="space-y-3 pt-1">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="space-y-1">
                        <Label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                          Количество дней * (1–90)
                        </Label>
                        <Input
                          type="number"
                          value={trustDays}
                          onChange={(e) => setTrustDays(e.target.value)}
                          placeholder="7"
                          min={1}
                          max={90}
                          className="h-9 text-xs font-bold rounded-lg bg-background"
                          required
                        />
                      </div>

                      <div className="sm:col-span-2 space-y-1">
                        <Label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                          Причина выдачи траста * (от 5 символов)
                        </Label>
                        <Input
                          value={trustComment}
                          onChange={(e) => setTrustComment(e.target.value)}
                          placeholder="Например: Задержка безналичного платежа по счету №4812 от юр.лица"
                          className="h-9 text-xs rounded-lg bg-background"
                          required
                          minLength={5}
                        />
                      </div>
                    </div>

                    <div className="flex justify-end pt-1">
                      <Button
                        type="submit"
                        disabled={isGrantingTrust || !trustDays || trustComment.trim().length < 5}
                        size="sm"
                        className="h-8 text-xs font-bold gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs"
                      >
                        <Clock3 className="size-3.5" />
                        {isGrantingTrust ? 'Выдача...' : 'Выдать обещанный платеж'}
                      </Button>
                    </div>
                  </form>

                  {/* История выдачи трастов клинике */}
                  {data.trustHistory && data.trustHistory.length > 0 && (
                    <div className="space-y-1.5 pt-2 border-t border-indigo-200/60 dark:border-indigo-800/60">
                      <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
                        История ранее выданных трастов ({data.trustHistory.length})
                      </p>
                      <div className="border rounded-lg overflow-hidden max-h-36 overflow-y-auto bg-card">
                        <Table>
                          <TableHeader className="bg-muted/40">
                            <TableRow>
                              <TableHead className="py-1.5 text-[10px] font-bold">Дата</TableHead>
                              <TableHead className="py-1.5 text-[10px] font-bold">Дней</TableHead>
                              <TableHead className="py-1.5 text-[10px] font-bold">Действовал до</TableHead>
                              <TableHead className="py-1.5 text-[10px] font-bold">Причина / Выдал</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {data.trustHistory.map((t) => (
                              <TableRow key={t.id} className="text-xs">
                                <TableCell className="py-1.5 font-mono text-[10px] text-muted-foreground whitespace-nowrap">
                                  {new Date(t.created_at).toLocaleDateString('ru-RU')}
                                </TableCell>
                                <TableCell className="py-1.5 font-bold text-indigo-600">
                                  +{t.days_granted} дн.
                                </TableCell>
                                <TableCell className="py-1.5 font-mono text-[10px] text-muted-foreground">
                                  {new Date(t.valid_until).toLocaleDateString('ru-RU')}
                                </TableCell>
                                <TableCell className="py-1.5">
                                  <p className="text-[11px] text-foreground font-medium">{t.comment}</p>
                                  <p className="text-[10px] text-muted-foreground">{t.granted_by_name}</p>
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    </div>
                  )}
                </div>
              </TabsContent>
            </Tabs>
          )}
        </DialogContent>
      </Dialog>

      {/* Диалог пополнения кредитов */}
      <Dialog open={isTopupOpen} onOpenChange={setIsTopupOpen}>
        <DialogContent className="sm:max-w-[400px]">
          <DialogHeader>
            <div className="flex items-center gap-2">
              <Coins className="h-5 w-5 text-amber-500" />
              <DialogTitle className="text-base font-bold">Пополнение баланса AI-кредитов</DialogTitle>
            </div>
            <DialogDescription className="text-xs">
              Начисление кредитов для клиники <strong>{data?.clinic.name}</strong>.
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
    </>
  );
};
