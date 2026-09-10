import React, { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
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
  CreditCard,
  Plus,
  RefreshCw,
  Archive,
  CheckCircle2,
  Users,
  EyeOff,
  Building2,
  Receipt,
  Landmark,
  Eye,
  PlayCircle,
  AlertCircle,
  ExternalLink,
  Loader2,
  Sparkles,
  Save,
  Search,
} from 'lucide-react';
import { useAuth } from '@/context/auth-context';

interface BillingPlan {
  id: string;
  code: string;
  name: string;
  description: string;
  priceMonthlyRub: number;
  priceYearlyRub: number;
  monthlyEquivalentYearly: number;
  yearlySavingsRub: number;
  isPublic: boolean;
  isArchived: boolean;
  isActive: boolean;
  sortOrder: number;
  limits: {
    max_active_doctors: number;
    max_branches: number;
    max_storage_mb: number;
    max_ai_requests_per_month: number;
    has_inpatient: number;
    has_payroll: number;
    has_service_recipes: number;
    has_branded_portal: number;
    has_support_priority: number;
  };
  features?: Record<string, boolean>;
  trialDays?: number;
  trial_days?: number;
}

interface PlanClinicItem {
  id: number;
  subdomain: string;
  name: string;
  status: string;
  current_period_ends_at: string;
  trust_until: string | null;
  last_reason?: string;
  migration_policy?: string;
}

const CRM_FEATURE_MODULES = [
  { key: 'inpatient', label: 'Круглосуточный стационар' },
  { key: 'payroll', label: 'Сдельная зарплата и расчеты' },
  { key: 'service_recipes', label: 'Техкарты и автосписание услуг' },
  { key: 'owner_portal', label: 'Кабинет владельца питомца' },
  { key: 'ai_copilot', label: 'AI Копилот и транскрибация' },
  { key: 'external_labs', label: 'Интеграция с внешними лабораториями' },
  { key: 'telephony', label: 'Телефония и входящие звонки' },
];

interface SubscriptionInvoiceItem {
  id: string;
  invoice_number: string;
  clinic_id: number;
  clinic_name?: string;
  clinic_subdomain?: string;
  plan_code: string;
  plan_name?: string;
  billing_period: string;
  amount_rub: number;
  status: string;
  payment_method: string;
  due_at: string;
  created_at: string;
  payment_id?: string;
  payment_status?: string;
  payment_provider?: string;
  payment_url?: string;
}

export const BillingManagementTab: React.FC = () => {
  const { settings, refreshSettings } = useAuth();
  const [activeSubTab, setActiveSubTab] = useState<'plans' | 'invoices' | 'gateway'>('plans');

  const [plans, setPlans] = useState<BillingPlan[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  // Счета и оплаты подписок
  const [invoices, setInvoices] = useState<SubscriptionInvoiceItem[]>([]);
  const [isLoadingInvoices, setIsLoadingInvoices] = useState(false);
  const [invoiceSearch, setInvoiceSearch] = useState('');
  const [invoiceStatusFilter, setInvoiceStatusFilter] = useState('all');

  // Платёжный шлюз и налоги
  const [gatewayForm, setGatewayForm] = useState({
    taxpayer_status: 'self_employed',
    npd_rate_physical: '4',
    npd_rate_legal: '6',
    yookassa_shop_id: '',
    yookassa_secret_key: '',
    yookassa_receipts_enabled: false,
    yookassa_tax_system_code: '1',
    yookassa_vat_code: '1',
    yookassa_payment_subject: 'service',
    platform_tax_fio: '',
    platform_tax_inn: '',
    platform_tax_bank_name: '',
    platform_tax_bik: '',
    platform_tax_corr_account: '',
    platform_tax_rs: '',
  });
  const [isSavingGateway, setIsSavingGateway] = useState(false);
  const [showSecretKey, setShowSecretKey] = useState(false);
  const [isTestingPayment, setIsTestingPayment] = useState(false);
  const [testPaymentResult, setTestPaymentResult] = useState<{
    success: boolean;
    message: string;
    paymentId?: string;
    paymentUrl?: string;
  } | null>(null);

  const gatewayConfigured = settings?.payment_gateway_configured === 'true';
  const hasSecretKey = settings?.payment_gateway_has_secret === true;

  // Инициализация формы шлюза из контекста настроек
  useEffect(() => {
    if (settings) {
      setGatewayForm({
        taxpayer_status: settings.taxpayer_status || 'self_employed',
        npd_rate_physical: settings.npd_rate_physical || '4',
        npd_rate_legal: settings.npd_rate_legal || '6',
        yookassa_shop_id: settings.payment_gateway_shop_id_masked || settings.yookassa_shop_id || '',
        yookassa_secret_key: settings.payment_gateway_has_secret ? '••••••••••••••••' : '',
        yookassa_receipts_enabled: settings.yookassa_receipts_enabled === 'true',
        yookassa_tax_system_code: settings.yookassa_tax_system_code || '1',
        yookassa_vat_code: settings.yookassa_vat_code || '1',
        yookassa_payment_subject: settings.yookassa_payment_subject || 'service',
        platform_tax_fio: settings.platform_tax_fio || '',
        platform_tax_inn: settings.platform_tax_inn || '',
        platform_tax_bank_name: settings.platform_tax_bank_name || '',
        platform_tax_bik: settings.platform_tax_bik || '',
        platform_tax_corr_account: settings.platform_tax_corr_account || '',
        platform_tax_rs: settings.platform_tax_rs || '',
      });
    }
  }, [settings]);

  const fetchInvoices = async () => {
    setIsLoadingInvoices(true);
    try {
      const params = new URLSearchParams();
      if (invoiceStatusFilter !== 'all') params.append('status', invoiceStatusFilter);
      const res = await fetch(`/api/admin/billing/invoices?${params.toString()}`, { credentials: 'same-origin' });
      if (res.ok) {
        const json = await res.json();
        setInvoices(json.invoices || []);
      }
    } catch {
      toast.error('Не удалось загрузить реестр счетов');
    } finally {
      setIsLoadingInvoices(false);
    }
  };

  useEffect(() => {
    if (activeSubTab === 'invoices') {
      fetchInvoices();
    }
  }, [activeSubTab, invoiceStatusFilter]);

  const applyTaxPreset = (status: string) => {
    if (status === 'self_employed') {
      setGatewayForm((prev) => ({
        ...prev,
        taxpayer_status: 'self_employed',
        npd_rate_physical: '4',
        npd_rate_legal: '6',
        yookassa_vat_code: '1',
        yookassa_tax_system_code: '1',
      }));
      toast.info('Применены ставки НПД: 4% физлица, 6% юрлица, без НДС');
    } else if (status === 'ip') {
      setGatewayForm((prev) => ({
        ...prev,
        taxpayer_status: 'ip',
        npd_rate_physical: '6',
        npd_rate_legal: '6',
        yookassa_vat_code: '1',
        yookassa_tax_system_code: '2',
      }));
      toast.info('Применены ставки ИП (УСН): 6%, СНО Доходы, без НДС');
    } else if (status === 'legal') {
      setGatewayForm((prev) => ({
        ...prev,
        taxpayer_status: 'legal',
        npd_rate_physical: '20',
        npd_rate_legal: '20',
        yookassa_vat_code: '4',
        yookassa_tax_system_code: '1',
      }));
      toast.info('Применены параметры ОСНО (ООО): ставка 20%, НДС 20%');
    }
  };

  const handleSaveGateway = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingGateway(true);
    try {
      const payload: Record<string, any> = { ...gatewayForm };
      if (payload.yookassa_secret_key && payload.yookassa_secret_key.includes('••••')) {
        delete payload.yookassa_secret_key;
      }

      const res = await fetch('/api/admin/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        toast.success('Параметры эквайринга и налогов сохранены');
        refreshSettings();
      } else {
        const json = await res.json();
        toast.error(json.error || 'Ошибка при сохранении параметров');
      }
    } catch {
      toast.error('Сетевая ошибка при сохранении');
    } finally {
      setIsSavingGateway(false);
    }
  };

  const handleTestYookassa = async () => {
    setIsTestingPayment(true);
    setTestPaymentResult(null);
    try {
      const res = await fetch('/api/admin/payments/yookassa/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          shopId: gatewayForm.yookassa_shop_id || undefined,
          secretKey: gatewayForm.yookassa_secret_key || undefined,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setTestPaymentResult({
          success: true,
          message: data.message || 'Подключение к ЮKassa успешно проверено!',
          paymentId: data.paymentId,
          paymentUrl: data.paymentUrl,
        });
        toast.success('Тестовый платёж на 1.00 ₽ создан');
      } else {
        setTestPaymentResult({
          success: false,
          message: data.error || 'Ошибка при проверке подключения к ЮKassa',
        });
        toast.error(data.error || 'Проверка подключения не удалась');
      }
    } catch {
      setTestPaymentResult({
        success: false,
        message: 'Сетевая ошибка при проверке ЮKassa',
      });
      toast.error('Сетевая ошибка проверки подключения');
    } finally {
      setIsTestingPayment(false);
    }
  };

  // Создание / Редактирование тарифа
  const [isPlanModalOpen, setIsPlanModalOpen] = useState(false);
  const [editingPlanCode, setEditingPlanCode] = useState<string | null>(null);
  const [planForm, setPlanForm] = useState({
    code: '',
    name: '',
    description: '',
    priceMonthlyRub: 3990,
    priceYearlyRub: 35880,
    isPublic: true,
    isArchived: false,
    sortOrder: 1,
    trialDays: 60,
    max_active_doctors: 5,
    max_branches: 1,
    max_storage_mb: 10240,
    max_ai_requests_per_month: 500,
    features: {
      inpatient: false,
      payroll: true,
      service_recipes: true,
      owner_portal: true,
      ai_copilot: true,
      external_labs: false,
      telephony: false,
    } as Record<string, boolean>,
  });
  const [isSavingPlan, setIsSavingPlan] = useState(false);

  // Просмотр клиник на архивном/конкретном тарифе
  const [viewingPlanClinics, setViewingPlanClinics] = useState<BillingPlan | null>(null);
  const [planClinics, setPlanClinics] = useState<PlanClinicItem[]>([]);
  const [isLoadingClinics, setIsLoadingClinics] = useState(false);

  const fetchPlans = async () => {
    setIsLoading(true);
    try {
      const res = await fetch('/api/admin/billing/plans', { credentials: 'same-origin' });
      if (res.ok) {
        const json = await res.json();
        setPlans(json.plans || []);
      } else {
        toast.error('Не удалось загрузить список тарифов');
      }
    } catch {
      toast.error('Ошибка сети при загрузке тарифов');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchPlans();
  }, []);

  const handleOpenCreatePlan = () => {
    setEditingPlanCode(null);
    setPlanForm({
      code: '',
      name: '',
      description: '',
      priceMonthlyRub: 4990,
      priceYearlyRub: 44910,
      isPublic: true,
      isArchived: false,
      sortOrder: plans.length + 1,
      trialDays: 60,
      max_active_doctors: 6,
      max_branches: 2,
      max_storage_mb: 20480,
      max_ai_requests_per_month: 1000,
      features: {
        inpatient: false,
        payroll: true,
        service_recipes: true,
        owner_portal: true,
        ai_copilot: true,
        external_labs: false,
        telephony: false,
      },
    });
    setIsPlanModalOpen(true);
  };

  const handleOpenEditPlan = (plan: BillingPlan) => {
    setEditingPlanCode(plan.code);
    setPlanForm({
      code: plan.code,
      name: plan.name,
      description: plan.description,
      priceMonthlyRub: plan.priceMonthlyRub,
      priceYearlyRub: plan.priceYearlyRub,
      isPublic: plan.isPublic,
      isArchived: plan.isArchived,
      sortOrder: plan.sortOrder,
      trialDays: plan.trialDays ?? plan.trial_days ?? 60,
      max_active_doctors: plan.limits?.max_active_doctors ?? 5,
      max_branches: plan.limits?.max_branches ?? 1,
      max_storage_mb: plan.limits?.max_storage_mb ?? 10240,
      max_ai_requests_per_month: plan.limits?.max_ai_requests_per_month ?? 500,
      features: {
        inpatient: Boolean(plan.features?.inpatient ?? plan.limits?.has_inpatient),
        payroll: Boolean(plan.features?.payroll ?? plan.limits?.has_payroll),
        service_recipes: Boolean(plan.features?.service_recipes ?? plan.limits?.has_service_recipes),
        owner_portal: Boolean(plan.features?.owner_portal ?? plan.limits?.has_branded_portal),
        ai_copilot: Boolean(plan.features?.ai_copilot ?? true),
        external_labs: Boolean(plan.features?.external_labs ?? false),
        telephony: Boolean(plan.features?.telephony ?? false),
      },
    });
    setIsPlanModalOpen(true);
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!planForm.code.trim() || !planForm.name.trim()) {
      toast.error('Код и название тарифа обязательны');
      return;
    }

    setIsSavingPlan(true);
    try {
      const payload = {
        code: planForm.code.trim(),
        name: planForm.name.trim(),
        description: planForm.description.trim(),
        priceMonthlyRub: Number(planForm.priceMonthlyRub),
        priceYearlyRub: Number(planForm.priceYearlyRub),
        isPublic: planForm.isPublic,
        isArchived: planForm.isArchived,
        sortOrder: Number(planForm.sortOrder),
        trialDays: Math.max(0, Number(planForm.trialDays || 0)),
        limits: {
          max_active_doctors: Number(planForm.max_active_doctors),
          max_branches: Number(planForm.max_branches),
          max_storage_mb: Number(planForm.max_storage_mb),
          max_ai_requests_per_month: Number(planForm.max_ai_requests_per_month),
          has_inpatient: planForm.features.inpatient ? 1 : 0,
          has_payroll: planForm.features.payroll ? 1 : 0,
          has_service_recipes: planForm.features.service_recipes ? 1 : 0,
          has_branded_portal: planForm.features.owner_portal ? 1 : 0,
          has_support_priority: planForm.priceMonthlyRub >= 7990 ? 1 : 0,
        },
        features: planForm.features,
      };

      const url = editingPlanCode
        ? `/api/admin/billing/plans/${editingPlanCode}`
        : '/api/admin/billing/plans';
      const method = editingPlanCode ? 'PATCH' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
      });

      const json = await res.json();
      if (res.ok) {
        toast.success(editingPlanCode ? 'Тариф успешно обновлен' : 'Новый тариф создан');
        setIsPlanModalOpen(false);
        fetchPlans();
      } else {
        toast.error(json.error || 'Ошибка при сохранении тарифа');
      }
    } catch {
      toast.error('Ошибка сети при сохранении');
    } finally {
      setIsSavingPlan(false);
    }
  };

  const handleArchivePlan = async (code: string) => {
    if (!confirm(`Вы действительно хотите перевести тариф «${code}» в архив? Текущие подписчики останутся на тарифе с бейджем (Архив), а новые не смогут его выбрать.`)) {
      return;
    }
    try {
      const res = await fetch(`/api/admin/billing/plans/${code}/archive`, {
        method: 'POST',
        credentials: 'same-origin',
      });
      if (res.ok) {
        toast.success(`Тариф «${code}» успешно переведен в архив`);
        fetchPlans();
      } else {
        toast.error('Не удалось архивировать тариф');
      }
    } catch {
      toast.error('Ошибка сети при архивации');
    }
  };

  const handleViewPlanClinics = async (plan: BillingPlan) => {
    setViewingPlanClinics(plan);
    setIsLoadingClinics(true);
    try {
      const res = await fetch(`/api/admin/billing/plans/${plan.code}/clinics`, {
        credentials: 'same-origin',
      });
      if (res.ok) {
        const json = await res.json();
        setPlanClinics(json.clinics || []);
      }
    } catch {
      toast.error('Не удалось загрузить клиники на тарифе');
    } finally {
      setIsLoadingClinics(false);
    }
  };

  const filteredInvoices = invoices.filter((inv) => {
    if (!invoiceSearch.trim()) return true;
    const q = invoiceSearch.toLowerCase();
    return (
      inv.invoice_number?.toLowerCase().includes(q) ||
      inv.clinic_name?.toLowerCase().includes(q) ||
      inv.clinic_subdomain?.toLowerCase().includes(q) ||
      inv.plan_name?.toLowerCase().includes(q) ||
      inv.payment_provider?.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-4 animate-fade-in">
      {/* Компактный Command Bar раздела биллинга с переключателем вкладок */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-card p-2.5 rounded border border-border/80">
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-0.5 p-0.5 bg-muted rounded text-xs font-medium">
            <button
              type="button"
              onClick={() => setActiveSubTab('plans')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded transition-colors ${
                activeSubTab === 'plans'
                  ? 'bg-card text-foreground font-bold shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <CreditCard className="size-3.5 text-primary" />
              <span>Тарифные планы</span>
              <span className="px-1.5 py-0.2 rounded bg-muted-foreground/10 text-[10px] font-mono">
                {plans.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveSubTab('invoices')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded transition-colors ${
                activeSubTab === 'invoices'
                  ? 'bg-card text-foreground font-bold shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Receipt className="size-3.5 text-emerald-600" />
              <span>Реестр счетов и оплат</span>
              <span className="px-1.5 py-0.2 rounded bg-muted-foreground/10 text-[10px] font-mono">
                {invoices.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveSubTab('gateway')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded transition-colors ${
                activeSubTab === 'gateway'
                  ? 'bg-card text-foreground font-bold shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Landmark className="size-3.5 text-amber-600" />
              <span>Шлюз ЮKassa & Налоги</span>
              <span className={`size-1.5 rounded-full ${gatewayConfigured ? 'bg-emerald-500' : 'bg-amber-500'}`} />
            </button>
          </div>
        </div>

        {/* Экшены справа в зависимости от активной вкладки */}
        <div className="flex items-center gap-2 shrink-0">
          {activeSubTab === 'plans' && (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={fetchPlans}
                disabled={isLoading}
                className="h-8 gap-1.5 text-xs rounded border-border/70"
              >
                <RefreshCw className={`size-3 ${isLoading ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">Обновить</span>
              </Button>
              <Button
                onClick={handleOpenCreatePlan}
                size="sm"
                className="bg-primary hover:bg-primary/95 text-primary-foreground font-semibold shadow-xs h-8 text-xs rounded gap-1.5 px-3"
              >
                <Plus className="size-3.5" />
                Создать тариф
              </Button>
            </>
          )}

          {activeSubTab === 'invoices' && (
            <Button
              variant="outline"
              size="sm"
              onClick={fetchInvoices}
              disabled={isLoadingInvoices}
              className="h-8 gap-1.5 text-xs rounded border-border/70"
            >
              <RefreshCw className={`size-3 ${isLoadingInvoices ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Обновить</span>
            </Button>
          )}

          {activeSubTab === 'gateway' && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleTestYookassa}
              disabled={isTestingPayment || (!gatewayForm.yookassa_shop_id && !settings?.payment_gateway_shop_id_masked)}
              className="h-8 gap-1.5 text-xs font-semibold rounded border-primary/40 hover:bg-primary/10 text-primary"
            >
              {isTestingPayment ? <Loader2 className="size-3 animate-spin" /> : <PlayCircle className="size-3.5" />}
              {isTestingPayment ? 'Проверка...' : 'Проверить (1 ₽)'}
            </Button>
          )}
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 1. ПОДРАЗДЕЛ: ТАРИФНЫЕ ПЛАНЫ И КВОТЫ */}
      {/* ========================================================================= */}
      {activeSubTab === 'plans' && (
        <div className="rounded border border-border/80 bg-card overflow-hidden">
          {isLoading ? (
            <div className="flex justify-center items-center py-16">
              <RefreshCw className="h-6 w-6 animate-spin text-primary opacity-60" />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-muted/30 border-b border-border/70">
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="font-semibold text-xs py-2.5 text-muted-foreground uppercase tracking-wider">Тариф / Код</TableHead>
                    <TableHead className="font-semibold text-xs py-2.5 text-muted-foreground uppercase tracking-wider">Стоимость</TableHead>
                    <TableHead className="font-semibold text-xs py-2.5 text-muted-foreground uppercase tracking-wider">Квоты</TableHead>
                    <TableHead className="font-semibold text-xs py-2.5 text-muted-foreground uppercase tracking-wider">Модули</TableHead>
                    <TableHead className="font-semibold text-xs py-2.5 text-muted-foreground uppercase tracking-wider">Тип & Статус</TableHead>
                    <TableHead className="font-semibold text-xs py-2.5 text-right text-muted-foreground uppercase tracking-wider">Действия</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {plans.map((p) => (
                    <TableRow key={p.id} className="hover:bg-muted/40 transition-colors">
                      <TableCell className="py-3.5">
                        <div className="space-y-0.5">
                          <p className="font-bold text-foreground text-sm flex items-center gap-1.5">
                            {p.name}
                            {p.isArchived && (
                              <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-zinc-200 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-300">
                                (Архив)
                              </span>
                            )}
                          </p>
                          <code className="text-[11px] font-mono font-semibold bg-muted px-1.5 py-0.2 rounded text-muted-foreground">
                            {p.code}
                          </code>
                          <p className="text-[11px] text-muted-foreground line-clamp-1 max-w-xs">{p.description}</p>
                        </div>
                      </TableCell>

                      <TableCell className="py-3.5">
                        <div className="space-y-0.5 text-xs">
                          <p className="font-bold text-foreground font-mono">
                            {p.priceMonthlyRub.toLocaleString('ru-RU')} ₽ / мес.
                          </p>
                          <p className="text-[11px] text-muted-foreground font-mono">
                            {p.priceYearlyRub.toLocaleString('ru-RU')} ₽ / год
                          </p>
                          <div className="pt-0.5">
                            {(p.trialDays ?? p.trial_days ?? 60) > 0 ? (
                              <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/50">
                                Триал: {p.trialDays ?? p.trial_days ?? 60} дн.
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-semibold bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">
                                Без триала
                              </span>
                            )}
                          </div>
                        </div>
                      </TableCell>

                      <TableCell className="py-3.5 text-xs">
                        <div className="space-y-0.5">
                          <p className="text-foreground font-medium">
                            Врачи: <strong>{p.limits?.max_active_doctors === -1 ? 'Безлимит' : p.limits?.max_active_doctors}</strong> · Филиалы: <strong>{p.limits?.max_branches === -1 ? 'Безлимит' : p.limits?.max_branches}</strong>
                          </p>
                          <p className="text-muted-foreground text-[11px]">
                            Хранилище: {Math.round((p.limits?.max_storage_mb || 0) / 1024)} ГБ · AI: {p.limits?.max_ai_requests_per_month} зап./мес.
                          </p>
                        </div>
                      </TableCell>

                      <TableCell className="py-3.5">
                        <div className="flex flex-wrap gap-1 max-w-xs">
                          {p.features?.inpatient || p.limits?.has_inpatient ? (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300">
                              Стационар
                            </span>
                          ) : null}
                          {p.features?.payroll || p.limits?.has_payroll ? (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                              Зарплата
                            </span>
                          ) : null}
                          {p.features?.service_recipes || p.limits?.has_service_recipes ? (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                              Техкарты
                            </span>
                          ) : null}
                          {p.features?.owner_portal || p.limits?.has_branded_portal ? (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-300">
                              Портал
                            </span>
                          ) : null}
                        </div>
                      </TableCell>

                      <TableCell className="py-3.5">
                        <div className="flex flex-col gap-1 text-xs">
                          {p.isArchived ? (
                            <span className="inline-flex items-center gap-1 font-bold text-zinc-600 dark:text-zinc-400">
                              <Archive className="size-3" /> Архивный
                            </span>
                          ) : p.isPublic ? (
                            <span className="inline-flex items-center gap-1 font-bold text-emerald-600 dark:text-emerald-400">
                              <CheckCircle2 className="size-3" /> Публичный
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 font-bold text-amber-600 dark:text-amber-400">
                              <EyeOff className="size-3" /> Скрытый (VIP)
                            </span>
                          )}
                        </div>
                      </TableCell>

                      <TableCell className="text-right space-x-1.5 whitespace-nowrap py-3.5">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleViewPlanClinics(p)}
                          className="h-8 text-xs font-semibold gap-1"
                          title="Клиники на этом тарифе"
                        >
                          <Users className="size-3.5" />
                          Клиники
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleOpenEditPlan(p)}
                          className="h-8 text-xs font-semibold"
                        >
                          Изменить
                        </Button>
                        {!p.isArchived && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleArchivePlan(p.code)}
                            className="h-8 text-xs text-muted-foreground hover:text-destructive"
                            title="Отправить в архив"
                          >
                            <Archive className="size-3.5" />
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* 2. ПОДРАЗДЕЛ: РЕЕСТР СЧЕТОВ И ОПЛАТ ПОДПИСОК */}
      {/* ========================================================================= */}
      {activeSubTab === 'invoices' && (
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 bg-card p-2.5 rounded border border-border/80">
            <div className="relative flex-1 sm:max-w-xs">
              <Search className="absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" />
              <Input
                type="text"
                placeholder="Поиск по номеру счета, клинике..."
                value={invoiceSearch}
                onChange={(e) => setInvoiceSearch(e.target.value)}
                className="pl-8 h-8 text-xs rounded"
              />
            </div>

            <div className="flex items-center gap-2">
              <select
                value={invoiceStatusFilter}
                onChange={(e) => setInvoiceStatusFilter(e.target.value)}
                className="h-8 text-xs px-2.5 rounded border border-border/80 bg-background text-foreground"
              >
                <option value="all">Все статусы</option>
                <option value="paid">Оплачен (paid)</option>
                <option value="pending">Ожидает оплаты (pending)</option>
                <option value="refunded">Возврат (refunded)</option>
                <option value="canceled">Отменен (canceled)</option>
              </select>
            </div>
          </div>

          <div className="rounded border border-border/80 bg-card overflow-hidden">
            {isLoadingInvoices ? (
              <div className="flex justify-center items-center py-16">
                <RefreshCw className="h-6 w-6 animate-spin text-primary opacity-60" />
              </div>
            ) : filteredInvoices.length === 0 ? (
              <div className="text-center py-16 text-xs text-muted-foreground">
                <Receipt className="size-8 mx-auto mb-2 opacity-30 text-muted-foreground" />
                Счета на оплату подписок не найдены
              </div>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader className="bg-muted/30 border-b border-border/70">
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="font-semibold text-xs py-2.5 text-muted-foreground uppercase tracking-wider">Номер счёта</TableHead>
                      <TableHead className="font-semibold text-xs py-2.5 text-muted-foreground uppercase tracking-wider">Клиника</TableHead>
                      <TableHead className="font-semibold text-xs py-2.5 text-muted-foreground uppercase tracking-wider">Тариф и Период</TableHead>
                      <TableHead className="font-semibold text-xs py-2.5 text-muted-foreground uppercase tracking-wider">Сумма</TableHead>
                      <TableHead className="font-semibold text-xs py-2.5 text-muted-foreground uppercase tracking-wider">Статус</TableHead>
                      <TableHead className="font-semibold text-xs py-2.5 text-muted-foreground uppercase tracking-wider">Дата выставления</TableHead>
                      <TableHead className="font-semibold text-xs py-2.5 text-right text-muted-foreground uppercase tracking-wider">Действия</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredInvoices.map((inv) => (
                      <TableRow key={inv.id} className="hover:bg-muted/40 transition-colors text-xs">
                        <TableCell className="py-3 font-mono font-bold text-foreground">
                          {inv.invoice_number}
                        </TableCell>
                        <TableCell className="py-3">
                          <div className="space-y-0.5">
                            <p className="font-semibold text-foreground">{inv.clinic_name || `Клиника #${inv.clinic_id}`}</p>
                            {inv.clinic_subdomain && (
                              <code className="text-[10px] text-muted-foreground">{inv.clinic_subdomain}.heew.ru</code>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="py-3">
                          <span className="font-medium text-foreground">{inv.plan_name || inv.plan_code}</span>
                          <span className="text-muted-foreground text-[11px] ml-1.5">
                            ({inv.billing_period === 'yearly' ? '1 год' : '1 месяц'})
                          </span>
                        </TableCell>
                        <TableCell className="py-3 font-mono font-bold text-foreground">
                          {inv.amount_rub.toLocaleString('ru-RU')} ₽
                        </TableCell>
                        <TableCell className="py-3">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            inv.status === 'paid'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                              : inv.status === 'pending'
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                              : inv.status === 'refunded'
                              ? 'bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-300'
                              : 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'
                          }`}>
                            {inv.status === 'paid' ? 'Оплачен' :
                             inv.status === 'pending' ? 'Ожидает' :
                             inv.status === 'refunded' ? 'Возврат' : inv.status}
                          </span>
                        </TableCell>
                        <TableCell className="py-3 text-muted-foreground font-mono text-[11px]">
                          {inv.created_at ? new Date(inv.created_at).toLocaleString('ru-RU') : '—'}
                        </TableCell>
                        <TableCell className="py-3 text-right">
                          {inv.payment_url && inv.status === 'pending' && (
                            <a
                              href={inv.payment_url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
                            >
                              Оплатить <ExternalLink className="size-3" />
                            </a>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 3. ПОДРАЗДЕЛ: ШЛЮЗ ЮKASSA И НАЛОГИ */}
      {/* ========================================================================= */}
      {activeSubTab === 'gateway' && (
        <form onSubmit={handleSaveGateway} className="space-y-4">
          {/* Плашка статуса ЮKassa */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-3.5 bg-card rounded border border-border/80">
            <div className="flex items-center gap-2.5">
              <span className={`size-2.5 rounded-full ${gatewayConfigured ? 'bg-emerald-500' : 'bg-amber-500'}`} />
              <div>
                <p className="text-xs font-bold text-foreground">
                  {gatewayConfigured ? 'Платёжный шлюз ЮKassa подключен и активен' : 'Режим эмуляции платежей (Песочница / Mock)'}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Приём платежей по API v3, фискализация онлайн-чеков по 54-ФЗ и расчет налоговых параметров платформы.
                </p>
              </div>
            </div>

            <Button
              type="submit"
              disabled={isSavingGateway}
              className="h-8 px-4 text-xs font-bold bg-primary text-primary-foreground rounded gap-1.5 shadow-xs"
            >
              <Save className="size-3.5" />
              {isSavingGateway ? 'Сохранение...' : 'Сохранить настройки'}
            </Button>
          </div>

          {/* Результат теста подключения */}
          {testPaymentResult && (
            <div
              className={`p-3 rounded text-xs flex items-start gap-2.5 ${
                testPaymentResult.success
                  ? 'bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800'
                  : 'bg-destructive/10 text-destructive border border-destructive/20'
              }`}
            >
              {testPaymentResult.success ? (
                <CheckCircle2 className="size-4 mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <AlertCircle className="size-4 mt-0.5 shrink-0" />
              )}
              <div className="space-y-1">
                <p className="font-semibold">{testPaymentResult.message}</p>
                {testPaymentResult.paymentUrl && (
                  <div className="pt-0.5">
                    <a
                      href={testPaymentResult.paymentUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 underline font-bold hover:opacity-80"
                    >
                      Открыть форму оплаты 1.00 ₽ <ExternalLink className="size-3" />
                    </a>
                    <span className="text-muted-foreground ml-2 text-[11px] font-mono">(ID: {testPaymentResult.paymentId})</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Карточка реквизитов */}
          <div className="p-4 rounded bg-card border border-border/80 space-y-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Реквизиты мерчанта ЮKassa
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  Shop ID (Идентификатор магазина)
                </Label>
                <Input
                  value={gatewayForm.yookassa_shop_id}
                  onChange={(e) => setGatewayForm({ ...gatewayForm, yookassa_shop_id: e.target.value })}
                  placeholder="Например: 381920"
                  className="h-8 text-xs font-mono"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground flex items-center justify-between">
                  <span>Секретный ключ (API Key)</span>
                  {hasSecretKey && <span className="text-[10px] text-emerald-600 font-normal">Сохранён на сервере</span>}
                </Label>
                <div className="relative">
                  <Input
                    type={showSecretKey ? 'text' : 'password'}
                    value={gatewayForm.yookassa_secret_key}
                    onChange={(e) => setGatewayForm({ ...gatewayForm, yookassa_secret_key: e.target.value })}
                    placeholder={hasSecretKey ? '••••••••••••••••' : 'live_... или test_...'}
                    className="h-8 text-xs font-mono pr-8"
                  />
                  <button
                    type="button"
                    onClick={() => setShowSecretKey(!showSecretKey)}
                    className="absolute inset-y-0 right-0 pr-2.5 flex items-center text-muted-foreground hover:text-foreground"
                  >
                    {showSecretKey ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Фискализация и чеки 54-ФЗ */}
          <div className="p-4 rounded bg-card border border-border/80 space-y-3">
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label className="text-xs font-bold flex items-center gap-1.5">
                  <Receipt className="size-3.5 text-primary" />
                  Фискализация онлайн-чеков (54-ФЗ)
                </Label>
                <p className="text-[11px] text-muted-foreground">
                  Автоматическая передача состава подписки в онлайн-кассу ЮKassa при успешной оплате.
                </p>
              </div>
              <Switch
                checked={gatewayForm.yookassa_receipts_enabled}
                onCheckedChange={(checked) => setGatewayForm({ ...gatewayForm, yookassa_receipts_enabled: checked })}
              />
            </div>

            {gatewayForm.yookassa_receipts_enabled && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-border/60">
                <div className="space-y-1">
                  <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    СНО в чеке
                  </Label>
                  <select
                    value={gatewayForm.yookassa_tax_system_code}
                    onChange={(e) => setGatewayForm({ ...gatewayForm, yookassa_tax_system_code: e.target.value })}
                    className="h-8 w-full rounded border border-border/80 bg-background text-xs px-2"
                  >
                    <option value="1">ОСНО (Общая)</option>
                    <option value="2">УСН Доходы (6%)</option>
                    <option value="3">УСН Доходы минус Расходы (15%)</option>
                    <option value="5">ЕСХН</option>
                    <option value="6">Патент</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Ставка НДС
                  </Label>
                  <select
                    value={gatewayForm.yookassa_vat_code}
                    onChange={(e) => setGatewayForm({ ...gatewayForm, yookassa_vat_code: e.target.value })}
                    className="h-8 w-full rounded border border-border/80 bg-background text-xs px-2"
                  >
                    <option value="1">Без НДС (НПД / УСН)</option>
                    <option value="2">НДС 0%</option>
                    <option value="3">НДС 10%</option>
                    <option value="4">НДС 20%</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Предмет расчёта
                  </Label>
                  <select
                    value={gatewayForm.yookassa_payment_subject}
                    onChange={(e) => setGatewayForm({ ...gatewayForm, yookassa_payment_subject: e.target.value })}
                    className="h-8 w-full rounded border border-border/80 bg-background text-xs px-2"
                  >
                    <option value="service">Услуга (доступ к SaaS CRM)</option>
                    <option value="commodity">Товар</option>
                    <option value="payment">Платёж</option>
                  </select>
                </div>
              </div>
            )}
          </div>

          {/* Налоговые ставки платформы */}
          <div className="p-4 rounded bg-card border border-border/80 space-y-3">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Налоговый статус и ставки платформы Heew
              </Label>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => applyTaxPreset(gatewayForm.taxpayer_status)}
                className="h-6 text-[11px] text-primary px-2 font-semibold gap-1"
              >
                <Sparkles className="size-3" />
                Применить стандартные ставки
              </Button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Признак налогоплательщика
                </Label>
                <select
                  value={gatewayForm.taxpayer_status}
                  onChange={(e) => {
                    const val = e.target.value;
                    setGatewayForm((prev) => ({ ...prev, taxpayer_status: val }));
                    applyTaxPreset(val);
                  }}
                  className="h-8 w-full rounded border border-border/80 bg-background text-xs px-2"
                >
                  <option value="self_employed">Самозанятый (НПД)</option>
                  <option value="ip">Индивидуальный предприниматель (УСН)</option>
                  <option value="legal">Юридическое лицо (ООО)</option>
                </select>
              </div>

              <div className="space-y-1">
                <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Ставка для физлиц %
                </Label>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  step={0.1}
                  value={gatewayForm.npd_rate_physical}
                  onChange={(e) => setGatewayForm({ ...gatewayForm, npd_rate_physical: e.target.value })}
                  className="h-8 text-xs font-mono"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Ставка для юрлиц %
                </Label>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  step={0.1}
                  value={gatewayForm.npd_rate_legal}
                  onChange={(e) => setGatewayForm({ ...gatewayForm, npd_rate_legal: e.target.value })}
                  className="h-8 text-xs font-mono"
                />
              </div>
            </div>

            {/* Реквизиты для оплаты по счёту (bank_transfer) */}
            <div className="pt-2 border-t space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-bold text-foreground">Реквизиты для безналичных счетов (Оплата по счёту)</h4>
                  <p className="text-[11px] text-muted-foreground">
                    Указываются в официальном PDF-счёте на оплату подписки Heew CRM для юрлиц
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                <div className="space-y-1 sm:col-span-2">
                  <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Получатель (ФИО / Название)
                  </Label>
                  <Input
                    value={gatewayForm.platform_tax_fio}
                    onChange={(e) => setGatewayForm({ ...gatewayForm, platform_tax_fio: e.target.value })}
                    placeholder="Платформа Heew CRM (Самозанятый)"
                    className="h-8 text-xs"
                  />
                </div>

                <div className="space-y-1">
                  <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    ИНН получателя
                  </Label>
                  <Input
                    value={gatewayForm.platform_tax_inn}
                    onChange={(e) => setGatewayForm({ ...gatewayForm, platform_tax_inn: e.target.value })}
                    placeholder="770000000000"
                    className="h-8 text-xs font-mono"
                  />
                </div>

                <div className="space-y-1 sm:col-span-2">
                  <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Банк получателя
                  </Label>
                  <Input
                    value={gatewayForm.platform_tax_bank_name}
                    onChange={(e) => setGatewayForm({ ...gatewayForm, platform_tax_bank_name: e.target.value })}
                    placeholder="АО «ТБанк» г. Москва"
                    className="h-8 text-xs"
                  />
                </div>

                <div className="space-y-1">
                  <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    БИК банка
                  </Label>
                  <Input
                    value={gatewayForm.platform_tax_bik}
                    onChange={(e) => setGatewayForm({ ...gatewayForm, platform_tax_bik: e.target.value })}
                    placeholder="044525974"
                    className="h-8 text-xs font-mono"
                  />
                </div>

                <div className="space-y-1">
                  <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Расчётный счёт (р/с)
                  </Label>
                  <Input
                    value={gatewayForm.platform_tax_rs}
                    onChange={(e) => setGatewayForm({ ...gatewayForm, platform_tax_rs: e.target.value })}
                    placeholder="40817810000000000000"
                    className="h-8 text-xs font-mono"
                  />
                </div>

                <div className="space-y-1 sm:col-span-2">
                  <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Корреспондентский счёт (к/с)
                  </Label>
                  <Input
                    value={gatewayForm.platform_tax_corr_account}
                    onChange={(e) => setGatewayForm({ ...gatewayForm, platform_tax_corr_account: e.target.value })}
                    placeholder="30101810145250000974"
                    className="h-8 text-xs font-mono"
                  />
                </div>
              </div>
            </div>
          </div>
        </form>
      )}

      {/* Диалог Создания / Редактирования тарифа */}
      <Dialog open={isPlanModalOpen} onOpenChange={setIsPlanModalOpen}>
        <DialogContent className="sm:max-w-[650px] max-h-[88vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold flex items-center gap-2">
              <CreditCard className="size-5 text-primary" />
              {editingPlanCode ? `Редактирование тарифа «${editingPlanCode}»` : 'Создание нового тарифа'}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Задайте системный код, название, стоимость, лимиты ресурсов и подключаемые модули функционала.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSavePlan} className="space-y-4 py-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  Код тарифа * (латиница)
                </Label>
                <Input
                  value={planForm.code}
                  onChange={(e) => setPlanForm({ ...planForm, code: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '') })}
                  placeholder="enterprise_vip"
                  disabled={Boolean(editingPlanCode)}
                  className="h-9 text-xs font-mono font-bold"
                  required
                />
              </div>

              <div className="space-y-1">
                <Label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  Название тарифа *
                </Label>
                <Input
                  value={planForm.name}
                  onChange={(e) => setPlanForm({ ...planForm, name: e.target.value })}
                  placeholder="VIP Сеть клиник"
                  className="h-9 text-xs font-bold"
                  required
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Описание тарифа
              </Label>
              <Textarea
                value={planForm.description}
                onChange={(e) => setPlanForm({ ...planForm, description: e.target.value })}
                placeholder="Индивидуальный пакет с круглосуточной линией поддержки..."
                className="text-xs min-h-[60px]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  Цена / мес. (₽) *
                </Label>
                <Input
                  type="number"
                  value={planForm.priceMonthlyRub}
                  onChange={(e) => setPlanForm({ ...planForm, priceMonthlyRub: Number(e.target.value) })}
                  className="h-9 text-xs font-bold font-mono"
                  required
                  min={0}
                />
              </div>

              <div className="space-y-1">
                <Label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  Цена / год (₽) *
                </Label>
                <Input
                  type="number"
                  value={planForm.priceYearlyRub}
                  onChange={(e) => setPlanForm({ ...planForm, priceYearlyRub: Number(e.target.value) })}
                  className="h-9 text-xs font-bold font-mono"
                  required
                  min={0}
                />
              </div>

              <div className="space-y-1">
                <Label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  Порядок сортировки
                </Label>
                <Input
                  type="number"
                  value={planForm.sortOrder}
                  onChange={(e) => setPlanForm({ ...planForm, sortOrder: Number(e.target.value) })}
                  className="h-9 text-xs"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  Срок триала (дней)
                </Label>
                <Input
                  type="number"
                  value={planForm.trialDays}
                  onChange={(e) => setPlanForm({ ...planForm, trialDays: Math.max(0, Number(e.target.value)) })}
                  className="h-9 text-xs font-bold font-mono"
                  min={0}
                  placeholder="60 (0 - без триала)"
                />
              </div>
            </div>

            {/* Тип тарифа: Публичный / Скрытый VIP / Архив */}
            <div className="p-3 rounded-xl border bg-muted/20 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <Label className="text-xs font-bold text-foreground">Публичный тариф</Label>
                  <p className="text-[11px] text-muted-foreground">
                    Отображается на сайте и доступен для самостоятельного выбора клиниками
                  </p>
                </div>
                <Switch
                  checked={planForm.isPublic}
                  onCheckedChange={(checked) => setPlanForm({ ...planForm, isPublic: checked })}
                />
              </div>

              <div className="flex items-center justify-between border-t pt-2 border-border/50">
                <div>
                  <Label className="text-xs font-bold text-foreground">Архивный тариф</Label>
                  <p className="text-[11px] text-muted-foreground">
                    Новые клиенты не видят его; текущие клиенты остаются с пометкой (Архив)
                  </p>
                </div>
                <Switch
                  checked={planForm.isArchived}
                  onCheckedChange={(checked) => setPlanForm({ ...planForm, isArchived: checked })}
                />
              </div>
            </div>

            {/* Квоты ресурсов */}
            <div className="space-y-2">
              <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Квоты ресурсов (-1 для безлимита)
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="space-y-1">
                  <Label className="text-[10px] font-bold text-muted-foreground">Макс. врачей</Label>
                  <Input
                    type="number"
                    value={planForm.max_active_doctors}
                    onChange={(e) => setPlanForm({ ...planForm, max_active_doctors: Number(e.target.value) })}
                    className="h-8 text-xs font-mono font-bold"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[10px] font-bold text-muted-foreground">Макс. филиалов</Label>
                  <Input
                    type="number"
                    value={planForm.max_branches}
                    onChange={(e) => setPlanForm({ ...planForm, max_branches: Number(e.target.value) })}
                    className="h-8 text-xs font-mono font-bold"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[10px] font-bold text-muted-foreground">Хранилище (МБ)</Label>
                  <Input
                    type="number"
                    value={planForm.max_storage_mb}
                    onChange={(e) => setPlanForm({ ...planForm, max_storage_mb: Number(e.target.value) })}
                    className="h-8 text-xs font-mono font-bold"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[10px] font-bold text-muted-foreground">AI зап./мес.</Label>
                  <Input
                    type="number"
                    value={planForm.max_ai_requests_per_month}
                    onChange={(e) => setPlanForm({ ...planForm, max_ai_requests_per_month: Number(e.target.value) })}
                    className="h-8 text-xs font-mono font-bold"
                  />
                </div>
              </div>
            </div>

            {/* Фич-флаги модулей в тарифе */}
            <div className="space-y-2 border-t pt-3">
              <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Включенные модули CRM (Фич-флаги тарифа)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {CRM_FEATURE_MODULES.map((feat) => (
                  <div key={feat.key} className="flex items-center justify-between p-2 rounded-lg border bg-card text-xs">
                    <span className="font-medium text-foreground">{feat.label}</span>
                    <Switch
                      checked={Boolean(planForm.features[feat.key])}
                      onCheckedChange={(checked) =>
                        setPlanForm({
                          ...planForm,
                          features: { ...planForm.features, [feat.key]: checked },
                        })
                      }
                    />
                  </div>
                ))}
              </div>
            </div>

            <DialogFooter className="gap-2 sm:gap-0 pt-3">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsPlanModalOpen(false)}
                disabled={isSavingPlan}
                className="h-9 text-xs rounded-lg font-semibold"
              >
                Отмена
              </Button>
              <Button
                type="submit"
                disabled={isSavingPlan}
                className="bg-primary text-primary-foreground font-bold h-9 text-xs rounded-lg shadow-sm"
              >
                {isSavingPlan ? 'Сохранение...' : editingPlanCode ? 'Обновить тариф' : 'Создать тариф'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Диалог просмотра клиник на выбранном тарифе */}
      <Dialog open={!!viewingPlanClinics} onOpenChange={(open) => !open && setViewingPlanClinics(null)}>
        <DialogContent className="sm:max-w-[700px] max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              <Building2 className="size-4 text-primary" />
              Клиники на тарифе «{viewingPlanClinics?.name}» ({planClinics.length})
            </DialogTitle>
            <DialogDescription className="text-xs">
              Список подписчиков тарифа с информацией о текущем статусе и дате окончания доступа.
            </DialogDescription>
          </DialogHeader>

          <div className="py-2">
            {isLoadingClinics ? (
              <div className="flex justify-center py-10">
                <RefreshCw className="size-6 animate-spin text-primary opacity-60" />
              </div>
            ) : planClinics.length === 0 ? (
              <p className="text-center py-8 text-xs text-muted-foreground">Клиники на этом тарифе отсутствуют</p>
            ) : (
              <div className="border rounded-xl overflow-hidden">
                <Table>
                  <TableHeader className="bg-muted/40">
                    <TableRow>
                      <TableHead className="py-2 text-[11px] font-bold">Клиника</TableHead>
                      <TableHead className="py-2 text-[11px] font-bold">Поддомен</TableHead>
                      <TableHead className="py-2 text-[11px] font-bold">Оплачен до</TableHead>
                      <TableHead className="py-2 text-[11px] font-bold">Статус</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {planClinics.map((c) => (
                      <TableRow key={c.id} className="text-xs">
                        <TableCell className="py-2 font-bold text-foreground">{c.name}</TableCell>
                        <TableCell className="py-2 font-mono text-[11px] text-muted-foreground">{c.subdomain}</TableCell>
                        <TableCell className="py-2 font-mono text-[11px]">
                          {c.current_period_ends_at ? new Date(c.current_period_ends_at).toLocaleDateString('ru-RU') : '—'}
                        </TableCell>
                        <TableCell className="py-2">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            c.status === 'active' ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' :
                            c.status === 'trialing' ? 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300' :
                            'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300'
                          }`}>
                            {c.status}
                          </span>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};