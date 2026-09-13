import { useState, useEffect, useCallback } from "react";
import { toast } from "sonner";
import {
  CreditCard,
  CheckCircle2,
  AlertCircle,
  Clock,
  Building2,
  Users,
  HardDrive,
  Sparkles,
  ShieldCheck,
  RefreshCw,
  ArrowUpRight,
  Receipt,
  FileText,
  Download,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

interface PlanLimits {
  max_active_doctors: number;
  max_branches: number;
  max_storage_mb: number;
  max_ai_requests_per_month: number;
  has_inpatient: number;
  has_payroll: number;
  has_service_recipes: number;
  has_branded_portal: number;
  has_support_priority: number;
}

interface Plan {
  id: string;
  code: string;
  name: string;
  description: string;
  price_monthly_rub: number;
  price_yearly_rub: number;
  limits: PlanLimits;
  features?: Record<string, boolean>;
}

interface SubscriptionUsage {
  activeDoctorsCount: number;
  branchesCount: number;
  storageMbUsed: number;
  aiRequestsThisMonth: number;
}

interface SubscriptionData {
  id: string;
  clinicId: number;
  planCode: string;
  planName: string;
  planDescription: string;
  status: "trialing" | "active" | "past_due" | "canceled";
  billingPeriod: "monthly" | "yearly";
  trialStartsAt: string | null;
  trialEndsAt: string | null;
  currentPeriodStartsAt: string;
  currentPeriodEndsAt: string;
  gracePeriodEndsAt: string | null;
  daysRemaining: number;
  isGracePeriodActive: boolean;
  isPastDue: boolean;
  isArchived?: boolean;
  isTrustActive?: boolean;
  trustDaysRemaining?: number;
  trustUntil?: string | null;
  trustComment?: string;
  priceMonthlyRub: number;
  priceYearlyRub: number;
  limits: PlanLimits;
  usage: SubscriptionUsage;
  canAddDoctor: boolean;
  canAddBranch: boolean;
}

interface InvoiceItem {
  id: string;
  invoice_number: string;
  plan_code: string;
  plan_name?: string;
  billing_period: "monthly" | "yearly";
  amount_rub: number;
  status: "pending" | "paid" | "canceled" | "refunded";
  payment_method: string;
  paid_at: string | null;
  created_at: string;
  npd_receipt_number?: string | null;
  npd_receipt_url?: string | null;
  npd_status?: string | null;
}


interface SubscriptionSettingsPageProps {
  navigate?: (path: string) => void;
}

export function SubscriptionSettingsPage({ navigate: _navigate }: SubscriptionSettingsPageProps) {
  const [loading, setLoading] = useState(true);
  const [subscription, setSubscription] = useState<SubscriptionData | null>(null);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [invoices, setInvoices] = useState<InvoiceItem[]>([]);
  const [billingCycle, setBillingCycle] = useState<"monthly" | "yearly">("monthly");
  
  // Checkout Dialog
  const [checkoutModalOpen, setCheckoutModalOpen] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState<Plan | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<"yookassa" | "bank_transfer">("yookassa");
  const [submittingInvoice, setSubmittingInvoice] = useState(false);
  const [pendingInvoice, setPendingInvoice] = useState<InvoiceItem | null>(null);
  const [pendingPaymentUrl, setPendingPaymentUrl] = useState<string | null>(null);
  const [paymentSucceeded, setPaymentSucceeded] = useState(false);

  const loadSubscriptionData = useCallback(async () => {
    try {
      setLoading(true);
      const [subRes, invRes] = await Promise.all([
        fetch("/api/platform/subscription"),
        fetch("/api/platform/subscription/invoices"),
      ]);

      if (subRes.ok) {
        const data = await subRes.json();
        setSubscription(data.subscription);
        if (data.availablePlans) {
          setPlans(data.availablePlans);
        }
        if (data.subscription?.billingPeriod) {
          setBillingCycle(data.subscription.billingPeriod);
        }
      } else {
        toast.error("Не удалось загрузить данные о подписке клиники");
      }

      if (invRes.ok) {
        const invData = await invRes.json();
        setInvoices(invData.invoices || []);
      }
    } catch (err: any) {
      console.error(err);
      toast.error("Сетевая ошибка при загрузке подписки");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSubscriptionData();
  }, [loadSubscriptionData]);

  const handleOpenUpgrade = (plan: Plan) => {
    setSelectedPlan(plan);
    setPendingInvoice(null);
    setPendingPaymentUrl(null);
    setPaymentSucceeded(false);
    setCheckoutModalOpen(true);
  };

  const handleOpenPayPendingInvoice = async (inv: InvoiceItem) => {
    setPendingInvoice(inv);
    setPaymentSucceeded(inv.status === "paid");
    setPendingPaymentUrl(null);
    setCheckoutModalOpen(true);

    // Если счёт ожидает оплаты через ЮKassa/онлайн, запрашиваем ссылку
    if (inv.status === "pending") {
      try {
        setSubmittingInvoice(true);
        const res = await fetch(`/api/platform/subscription/invoices/${inv.id}/checkout`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
        });
        if (res.ok) {
          const data = await res.json();
          if (data.payment?.paymentUrl) {
            setPendingPaymentUrl(data.payment.paymentUrl);
          }
          if (data.payment?.status === "succeeded" || data.invoice?.status === "paid") {
            setPaymentSucceeded(true);
            loadSubscriptionData();
          }
        }
      } catch (err) {
        console.error("Failed to fetch checkout link:", err);
      } finally {
        setSubmittingInvoice(false);
      }
    }
  };

  const handleCreateInvoice = async () => {
    if (!selectedPlan) return;
    try {
      setSubmittingInvoice(true);
      const res = await fetch("/api/platform/subscription/invoice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          planCode: selectedPlan.code,
          billingPeriod: billingCycle,
          paymentMethod,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Ошибка выставления счета");
      }

      const inv = data.invoice;
      setPendingInvoice(inv);
      const pay = inv?.payment;

      if (pay?.paymentUrl) {
        // ЮKassa: открываем платёжную форму и ждём webhook
        setPendingPaymentUrl(pay.paymentUrl);
      } else if (pay?.status === "succeeded") {
        // Песочница (mock): платёж сразу успешен, подписка активирована
        setPaymentSucceeded(true);
        toast.success("Оплата успешно зафиксирована. Подписка активирована!");
        loadSubscriptionData();
      } else {
        // Оплата по счёту (bank_transfer): ожидаем поступление средств
        toast.success(`Счет ${inv.invoice_number} сформирован`);
      }
      loadSubscriptionData();
    } catch (err: any) {
      toast.error(err.message || "Не удалось выставить счет");
    } finally {
      setSubmittingInvoice(false);
    }
  };

  // Поллинг статуса счёта после перехода на платёжную форму ЮKassa
  useEffect(() => {
    if (!pendingPaymentUrl || !pendingInvoice || pendingInvoice.status !== "pending") return;
    let cancelled = false;
    const timer = setInterval(async () => {
      try {
        const res = await fetch("/api/platform/subscription/invoices", { credentials: "same-origin" });
        if (!res.ok) return;
        const data = await res.json();
        const updated = (data.invoices || []).find((i: InvoiceItem) => i.id === pendingInvoice.id);
        if (updated && updated.status === "paid") {
          setPendingInvoice(updated);
          setPaymentSucceeded(true);
          setPendingPaymentUrl(null);
          toast.success("Оплата получена. Подписка активирована!");
          loadSubscriptionData();
          if (!cancelled) clearInterval(timer);
        }
      } catch {
        // временная ошибка сети — продолжаем опрос
      }
    }, 4000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingPaymentUrl, pendingInvoice?.id]);

  const handleSimulatePayment = async (invoiceId: string) => {
    try {
      setSubmittingInvoice(true);
      const idempotencyKey = `pay_sim_${invoiceId}_${Date.now()}`;
      const res = await fetch("/api/platform/subscription/pay", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({
          invoiceId,
          paymentProvider: "mock_provider",
          providerPaymentId: `mock_${Date.now()}`,
          paymentMethod: "bank_transfer",
          paidBy: "legal",
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Ошибка проведения платежа");
      }

      toast.success("Оплата успешно зафиксирована. Подписка активирована!");
      setCheckoutModalOpen(false);
      setPendingInvoice(null);
      setPendingPaymentUrl(null);
      setPaymentSucceeded(false);
      await loadSubscriptionData();
    } catch (err: any) {
      toast.error(err.message || "Сбой при оплате");
    } finally {
      setSubmittingInvoice(false);
    }
  };

  if (loading && !subscription) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <RefreshCw className="size-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const isTrial = subscription?.status === "trialing";
  const isGrace = subscription?.isGracePeriodActive;
  const isPastDue = subscription?.isPastDue;
  const daysLeft = subscription?.daysRemaining ?? 0;

  const formatDate = (dateStr?: string | null) => {
    if (!dateStr) return "—";
    return new Date(dateStr).toLocaleDateString("ru-RU", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  };

  return (
    <div className="space-y-6">
      {/* 1. Header & Status Banner */}
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Подписка и тарифы</h1>
          <p className="text-sm text-muted-foreground">
            Управление тарифным планом клиники, квотами врачей и закрывающими документами
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={loadSubscriptionData}>
            <RefreshCw className={cn("mr-2 size-4", loading && "animate-spin")} />
            Обновить данные
          </Button>
        </div>
      </div>

      {/* Subscription Status Card */}
      {subscription && (
        <Card className={cn(
          "border-2",
          isTrial ? "border-primary/40 bg-primary/5" :
          isGrace ? "border-amber-500/50 bg-amber-50/30 dark:bg-amber-950/20" :
          isPastDue ? "border-destructive/50 bg-destructive/5" :
          "border-emerald-500/30 bg-emerald-50/20 dark:bg-emerald-950/10"
        )}>
          <CardContent className="p-6">
            <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mr-1">
                    Текущий тариф:
                  </span>
                  {isTrial && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2.5 py-0.5 text-xs font-semibold text-primary">
                      <Clock className="size-3.5" />
                      Пробный доступ ({daysLeft} дн.)
                    </span>
                  )}
                  {subscription.status === "active" && !isPastDue && !isGrace && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-400">
                      <CheckCircle2 className="size-3.5" />
                      Активна ({daysLeft} дн.)
                    </span>
                  )}
                  {isGrace && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-950/50 dark:text-amber-400">
                      <AlertCircle className="size-3.5" />
                      Льготный период оплаты ({daysLeft} дн.)
                    </span>
                  )}
                  {isPastDue && !isGrace && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-semibold text-red-800 dark:bg-red-950/50 dark:text-red-400">
                      <AlertCircle className="size-3.5" />
                      Требуется продление
                    </span>
                  )}
                  {subscription.isTrustActive && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2.5 py-0.5 text-xs font-semibold text-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-400">
                      <Clock className="size-3.5" />
                      Обещанный платёж ({subscription.trustDaysRemaining} дн.)
                    </span>
                  )}
                  {subscription.isArchived && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-zinc-200 px-2.5 py-0.5 text-xs font-semibold text-zinc-800 dark:bg-zinc-800 dark:text-zinc-300">
                      Архив
                    </span>
                  )}
                </div>

                <div className="flex items-baseline gap-3">
                  <h2 className="text-3xl font-extrabold tracking-tight">
                    {subscription.planName} {subscription.isArchived && <span className="text-sm font-normal text-muted-foreground">(Архивный)</span>}
                  </h2>
                  <span className="text-sm text-muted-foreground">
                    {subscription.priceMonthlyRub.toLocaleString("ru-RU")} руб. / месяц
                  </span>
                </div>

                <p className="max-w-2xl text-sm text-muted-foreground">
                  {subscription.planDescription}
                </p>

                <div className="flex flex-wrap items-center gap-6 pt-2 text-xs text-muted-foreground">
                  <div>
                    {isTrial ? "Окончание пробного доступа: " : "Следующее списание: "}
                    <span className="font-semibold text-foreground">
                      {formatDate(subscription.currentPeriodEndsAt)}
                    </span>
                  </div>
                  <div>
                    Осталось дней:{" "}
                    <span className="font-semibold text-foreground">
                      {daysLeft} {daysLeft === 1 ? "день" : daysLeft > 1 && daysLeft < 5 ? "дня" : "дней"}
                    </span>
                  </div>
                  <div>
                    Цикл расчетов:{" "}
                    <span className="font-semibold text-foreground">
                      {subscription.billingPeriod === "yearly" ? "Годовой (со скидкой 25%)" : "Ежемесячный"}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-2.5 sm:flex-row lg:flex-col">
                <Button
                  onClick={() => {
                    const current = plans.find((p) => p.code === subscription.planCode) || plans[1] || plans[0];
                    handleOpenUpgrade(current);
                  }}
                  className="gap-2 font-medium"
                >
                  <CreditCard className="size-4" />
                  {isTrial ? "Продлить / Оплатить" : "Продлить подписку"}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    // Прокрутка к таблице тарифов
                    const el = document.getElementById("available-plans-grid");
                    el?.scrollIntoView({ behavior: "smooth" });
                  }}
                  className="gap-2"
                >
                  <ArrowUpRight className="size-4" />
                  Сменить тариф
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* 2. Resource Usage / Quota Enforcement Bars */}
      {subscription && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {/* Doctors Seat Limit */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
              <CardTitle className="text-sm font-medium">Практикующие врачи</CardTitle>
              <Users className="size-4 text-primary" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">
                {subscription.usage.activeDoctorsCount}{" "}
                <span className="text-sm font-normal text-muted-foreground">
                  / {subscription.limits.max_active_doctors === -1 ? "безлимит" : subscription.limits.max_active_doctors}
                </span>
              </div>
              <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className={cn(
                    "h-full rounded-full transition-all",
                    subscription.limits.max_active_doctors === -1
                      ? "bg-primary w-1/4"
                      : (subscription.usage.activeDoctorsCount / subscription.limits.max_active_doctors) >= 1
                      ? "bg-red-500 w-full"
                      : (subscription.usage.activeDoctorsCount / subscription.limits.max_active_doctors) >= 0.8
                      ? "bg-amber-500"
                      : "bg-primary"
                  )}
                  style={
                    subscription.limits.max_active_doctors !== -1
                      ? { width: `${Math.min(100, (subscription.usage.activeDoctorsCount / subscription.limits.max_active_doctors) * 100)}%` }
                      : undefined
                  }
                />
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Ассистенты и администраторы бесплатны без ограничений
              </p>
            </CardContent>
          </Card>

          {/* Branches Limit */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
              <CardTitle className="text-sm font-medium">Филиалы клиники</CardTitle>
              <Building2 className="size-4 text-primary" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">
                {subscription.usage.branchesCount}{" "}
                <span className="text-sm font-normal text-muted-foreground">
                  / {subscription.limits.max_branches === -1 ? "безлимит" : subscription.limits.max_branches}
                </span>
              </div>
              <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary transition-all"
                  style={
                    subscription.limits.max_branches !== -1
                      ? { width: `${Math.min(100, (subscription.usage.branchesCount / subscription.limits.max_branches) * 100)}%` }
                      : { width: "20%" }
                  }
                />
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Локации с индивидуальным графиком и кассами
              </p>
            </CardContent>
          </Card>

          {/* Storage Quota */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
              <CardTitle className="text-sm font-medium">Хранилище снимков и карт</CardTitle>
              <HardDrive className="size-4 text-primary" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">
                {subscription.usage.storageMbUsed}{" "}
                <span className="text-sm font-normal text-muted-foreground">
                  / {(subscription.limits.max_storage_mb / 1024).toFixed(0)} ГБ
                </span>
              </div>
              <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary transition-all"
                  style={{
                    width: `${Math.min(100, (subscription.usage.storageMbUsed / subscription.limits.max_storage_mb) * 100)}%`,
                  }}
                />
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Рентгены, УЗИ, анализы и сканы документов
              </p>
            </CardContent>
          </Card>

          {/* AI Copilot Requests */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
              <CardTitle className="text-sm font-medium">Запросы к AI-помощнику</CardTitle>
              <Sparkles className="size-4 text-primary" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">
                {subscription.usage.aiRequestsThisMonth}{" "}
                <span className="text-sm font-normal text-muted-foreground">
                  / {subscription.limits.max_ai_requests_per_month.toLocaleString("ru-RU")} в мес.
                </span>
              </div>
              <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary transition-all"
                  style={{
                    width: `${Math.min(100, (subscription.usage.aiRequestsThisMonth / subscription.limits.max_ai_requests_per_month) * 100)}%`,
                  }}
                />
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Транскрибация аудио, SOAP-заполнения и диагностика
              </p>
            </CardContent>
          </Card>
        </div>
      )}

      {/* 3. Available Plans Grid */}
      <div id="available-plans-grid" className="space-y-4 pt-4">
        <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-lg font-bold">Смена тарифного плана</h2>
            <p className="text-xs text-muted-foreground">
              Переход на более высокий тариф происходит мгновенно с перерасчетом неиспользованных дней
            </p>
          </div>

          <div className="flex items-center rounded-lg border bg-muted/50 p-1">
            <button
              onClick={() => setBillingCycle("monthly")}
              className={cn(
                "rounded-md px-3 py-1 text-xs font-medium transition-colors",
                billingCycle === "monthly"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              Ежемесячно
            </button>
            <button
              onClick={() => setBillingCycle("yearly")}
              className={cn(
                "flex items-center gap-1 rounded-md px-3 py-1 text-xs font-medium transition-colors",
                billingCycle === "yearly"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              Ежегодно
              <span className="rounded-full bg-emerald-500/10 px-1.5 py-0.2 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                -25%
              </span>
            </button>
          </div>
        </div>

        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-4">
          {plans.map((p) => {
            const isCurrent = subscription?.planCode === p.code;
            const price = billingCycle === "yearly"
              ? Math.round(p.price_yearly_rub / 12)
              : p.price_monthly_rub;

            return (
              <Card
                key={p.code}
                className={cn(
                  "relative flex flex-col justify-between transition-all pt-1",
                  isCurrent ? "border-primary shadow-sm ring-1 ring-primary/30" : "hover:border-border/80"
                )}
              >
                {isCurrent && (
                  <div className="absolute top-3 right-3 rounded-md bg-primary/10 border border-primary/20 px-2 py-0.5 text-[10px] font-bold text-primary">
                    Текущий тариф
                  </div>
                )}
                <CardHeader className="pr-24">
                  <CardTitle className="text-base font-bold">{p.name}</CardTitle>
                  <CardDescription className="min-h-[38px] text-xs">
                    {p.description}
                  </CardDescription>
                  <div className="pt-2">
                    <span className="text-2xl font-extrabold">{price.toLocaleString("ru-RU")} ₽</span>
                    <span className="text-xs text-muted-foreground"> / мес.</span>
                    {billingCycle === "yearly" && (
                      <p className="text-[11px] text-muted-foreground">
                        {p.price_yearly_rub.toLocaleString("ru-RU")} ₽ в год при оплате за 12 мес.
                      </p>
                    )}
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 text-xs">
                  <div className="space-y-2 border-t pt-3">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="size-3.5 text-emerald-600" />
                      <span>
                        До <strong>{p.limits.max_active_doctors === -1 ? "безлимита" : p.limits.max_active_doctors}</strong> практикующих врачей
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="size-3.5 text-emerald-600" />
                      <span>
                        <strong>Безлимит</strong> ассистентов и регистраторов
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="size-3.5 text-emerald-600" />
                      <span>
                        До <strong>{p.limits.max_branches === -1 ? "безлимита" : p.limits.max_branches}</strong> филиалов
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="size-3.5 text-emerald-600" />
                      <span>
                        Хранилище: <strong>{(p.limits.max_storage_mb / 1024).toFixed(0)} ГБ</strong>
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="size-3.5 text-emerald-600" />
                      <span>
                        AI-помощник: <strong>{p.limits.max_ai_requests_per_month.toLocaleString("ru-RU")}</strong> зап./мес.
                      </span>
                    </div>
                    {(p.features?.inpatient || p.limits.has_inpatient === 1) && (
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="size-3.5 text-emerald-600" />
                        <span>Круглосуточный стационар</span>
                      </div>
                    )}
                    {(p.features?.payroll || p.limits.has_payroll === 1) && (
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="size-3.5 text-emerald-600" />
                        <span>Модуль зарплаты и KPI</span>
                      </div>
                    )}
                    {p.features?.service_recipes && (
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="size-3.5 text-emerald-600" />
                        <span>Складской учёт и автосписания</span>
                      </div>
                    )}
                    {p.features?.owner_portal && (
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="size-3.5 text-emerald-600" />
                        <span>Личный кабинет владельца</span>
                      </div>
                    )}
                    {p.features?.telephony && (
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="size-3.5 text-emerald-600" />
                        <span>Интеграция IP-телефонии</span>
                      </div>
                    )}
                    {p.features?.external_labs && (
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="size-3.5 text-emerald-600" />
                        <span>Интеграция внешних лабораторий</span>
                      </div>
                    )}
                  </div>

                  <div className="pt-4">
                    <Button
                      variant={isCurrent ? "outline" : "default"}
                      size="sm"
                      className="w-full"
                      onClick={() => handleOpenUpgrade(p)}
                    >
                      {isCurrent ? "Продлить тариф" : "Выбрать этот тариф"}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </div>

      {/* 4. Invoices & Receipts Table */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-base font-bold">История счетов и платежей</CardTitle>
              <CardDescription className="text-xs">
                Все выставленные счета, закрывающие акты и чеки для бухгалтерии клиники
              </CardDescription>
            </div>
            <Receipt className="size-5 text-muted-foreground" />
          </div>
        </CardHeader>

        <CardContent>
          {invoices.length === 0 ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              Счетов на оплату еще не выставлялось.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b bg-muted/40 font-semibold text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2.5">Номер счета</th>
                    <th className="px-4 py-2.5">Дата</th>
                    <th className="px-4 py-2.5">Тариф</th>
                    <th className="px-4 py-2.5">Период</th>
                    <th className="px-4 py-2.5">Сумма</th>
                    <th className="px-4 py-2.5">Статус</th>
                    <th className="px-4 py-2.5 text-right">Действия</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {invoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-muted/30">
                      <td className="px-4 py-3 font-mono font-medium">{inv.invoice_number}</td>
                      <td className="px-4 py-3 text-muted-foreground">{formatDate(inv.created_at)}</td>
                      <td className="px-4 py-3">{inv.plan_name || inv.plan_code}</td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {inv.billing_period === "yearly" ? "12 месяцев" : "1 месяц"}
                      </td>
                      <td className="px-4 py-3 font-semibold">{inv.amount_rub.toLocaleString("ru-RU")} ₽</td>
                      <td className="px-4 py-3">
                        {inv.status === "paid" && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 font-medium text-emerald-800 dark:bg-emerald-950 dark:text-emerald-400">
                            Оплачен
                          </span>
                        )}
                        {inv.status === "pending" && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-400">
                            Ожидает оплаты
                          </span>
                        )}
                        {inv.status === "refunded" && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                            Возврат
                          </span>
                        )}
                        {inv.status === "canceled" && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 font-medium text-red-800 dark:bg-red-950 dark:text-red-400">
                            Отменен
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 gap-1 text-[11px]"
                            onClick={() => window.open(`/api/platform/subscription/invoices/${inv.id}/pdf`, "_blank")}
                            title="Скачать официальный счёт на оплату (PDF)"
                          >
                            <Download className="size-3" />
                            Счёт PDF
                          </Button>
                          {inv.status === "pending" && (
                            <Button
                              size="sm"
                              variant="default"
                              className="h-7 text-[11px]"
                              onClick={() => handleOpenPayPendingInvoice(inv)}
                              disabled={submittingInvoice}
                            >
                              Оплатить счет
                            </Button>
                          )}
                          {inv.status === "paid" && (
                            <>
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 gap-1 text-[11px]"
                                onClick={() => window.open(`/api/platform/subscription/invoices/${inv.id}/act`, "_blank")}
                                title="Скачать официальный акт об оказании услуг (PDF)"
                              >
                                <FileText className="size-3" />
                                Акт PDF
                              </Button>
                              {inv.npd_receipt_url ? (
                                <a
                                  href={inv.npd_receipt_url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium text-emerald-700 hover:bg-emerald-50 dark:text-emerald-400"
                                  title={`Чек НПД № ${inv.npd_receipt_number || ""}`}
                                >
                                  Чек НПД
                                </a>
                              ) : inv.npd_receipt_number ? (
                                <span
                                  className="inline-flex h-7 items-center rounded-md bg-muted/60 px-2 text-[10px] font-mono text-muted-foreground"
                                  title="Номер чека в приложении «Мой налог»"
                                >
                                  Чек №{inv.npd_receipt_number}
                                </span>
                              ) : null}
                            </>
                          )}

                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* 5. Checkout & Invoice Dialog */}
      <Dialog open={checkoutModalOpen} onOpenChange={setCheckoutModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Оформление подписки</DialogTitle>
            <DialogDescription>
              {pendingInvoice
                ? `Счет ${pendingInvoice.invoice_number} сформирован и готов к оплате`
                : selectedPlan
                ? `Подключение тарифа «${selectedPlan.name}»`
                : "Параметры платежа"}
            </DialogDescription>
          </DialogHeader>

          {selectedPlan && !pendingInvoice && (
            <div className="space-y-4 py-2">
              <div className="rounded-lg border bg-muted/40 p-3 space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Выбранный тариф:</span>
                  <span className="font-semibold">{selectedPlan.name}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Период:</span>
                  <span>{billingCycle === "yearly" ? "12 месяцев (-25%)" : "1 месяц"}</span>
                </div>
                <div className="flex justify-between border-t pt-2 text-base font-bold">
                  <span>Итого к оплате:</span>
                  <span className="text-primary">
                    {(billingCycle === "yearly"
                      ? selectedPlan.price_yearly_rub
                      : selectedPlan.price_monthly_rub
                    ).toLocaleString("ru-RU")} ₽
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold uppercase text-muted-foreground">
                  Способ оплаты
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPaymentMethod("yookassa")}
                    className={cn(
                      "flex flex-col items-center justify-center rounded-lg border p-2.5 text-xs transition-colors",
                      paymentMethod === "yookassa"
                        ? "border-primary bg-primary/5 font-semibold text-primary"
                        : "hover:bg-muted/50"
                    )}
                  >
                    <CreditCard className="mb-1 size-4" />
                    Картой онлайн (ЮKassa)
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentMethod("bank_transfer")}
                    className={cn(
                      "flex flex-col items-center justify-center rounded-lg border p-2.5 text-xs transition-colors",
                      paymentMethod === "bank_transfer"
                        ? "border-primary bg-primary/5 font-semibold text-primary"
                        : "hover:bg-muted/50"
                    )}
                  >
                    <FileText className="mb-1 size-4" />
                    По счёту (безнал)
                  </button>
                </div>
              </div>

              <div className="rounded-lg bg-emerald-500/10 p-3 text-xs text-emerald-800 dark:text-emerald-300">
                <div className="flex items-center gap-1.5 font-semibold">
                  <ShieldCheck className="size-4" />
                  Гарантия 90 дней возврата средств
                </div>
                <p className="mt-1 text-[11px] opacity-90">
                  Если платформа не подойдет клинике в течение первых 3 месяцев, мы вернем 100% средств без бюрократии.
                </p>
              </div>
            </div>
          )}

          {pendingInvoice && (
            <div className="space-y-4 py-2">
              <div className="rounded-lg border bg-muted/40 p-4 space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Номер счета:</span>
                  <span className="font-mono font-bold">{pendingInvoice.invoice_number}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Сумма к оплате:</span>
                  <span className="font-bold text-primary">{pendingInvoice.amount_rub.toLocaleString("ru-RU")} ₽</span>
                </div>
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>Статус:</span>
                  {paymentSucceeded || pendingInvoice.status === "paid" ? (
                    <span className="font-medium text-emerald-600">Оплачен</span>
                  ) : pendingInvoice.payment_method === "bank_transfer" ? (
                    <span className="font-medium text-amber-600">Ожидает поступления средств</span>
                  ) : (
                    <span className="font-medium text-amber-600">Ожидает оплаты</span>
                  )}
                </div>
              </div>

              {pendingPaymentUrl && !paymentSucceeded && pendingInvoice.status !== "paid" && (
                <div className="rounded-lg border border-primary/20 bg-primary/5 p-3 text-xs">
                  <p className="font-medium text-primary">Оплата через ЮKassa</p>
                  <p className="mt-1 text-muted-foreground text-[11px]">
                    Вы будете перенаправлены на защищённую платёжную форму ЮKassa. После оплаты статус счёта обновится автоматически.
                  </p>
                </div>
              )}

              {pendingInvoice.payment_method === "bank_transfer" && !paymentSucceeded && pendingInvoice.status !== "paid" && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs">
                  <p className="font-medium text-amber-700 dark:text-amber-400">Оплата по счёту</p>
                  <p className="mt-1 text-muted-foreground text-[11px]">
                    Счёт на оплату сформирован и доступен для безналичного перевода по реквизитам. Подписка активируется после поступления средств и подписания акта.
                  </p>
                </div>
              )}

              {paymentSucceeded && (
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs">
                  <div className="flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="size-4" />
                    Оплата получена
                  </div>
                  <p className="mt-1 text-[11px] opacity-90">Подписка активирована, закрывающие документы доступны в истории счетов.</p>
                </div>
              )}
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-0">
            {!pendingInvoice ? (
              <>
                <Button variant="outline" onClick={() => setCheckoutModalOpen(false)}>
                  Отмена
                </Button>
                <Button onClick={handleCreateInvoice} disabled={submittingInvoice}>
                  {submittingInvoice ? "Формирование…" : "Выставить счет"}
                </Button>
              </>
            ) : paymentSucceeded || pendingInvoice.status === "paid" ? (
              <Button
                onClick={() => {
                  setCheckoutModalOpen(false);
                  setPendingInvoice(null);
                  setPendingPaymentUrl(null);
                  setPaymentSucceeded(false);
                }}
              >
                Готово
              </Button>
            ) : pendingPaymentUrl ? (
              <>
                <Button variant="outline" onClick={() => setCheckoutModalOpen(false)}>
                  Позже
                </Button>
                <Button onClick={() => window.open(pendingPaymentUrl, "_blank", "noopener,noreferrer")} className="gap-1.5">
                  <CreditCard className="size-4" />
                  Перейти к оплате
                </Button>
              </>
            ) : (
              <>
                <Button variant="outline" onClick={() => setCheckoutModalOpen(false)}>
                  Закрыть
                </Button>
                {pendingInvoice.payment_method === "bank_transfer" && (
                  <Button
                    variant="outline"
                    onClick={() => window.open(`/api/platform/subscription/invoices/${pendingInvoice.id}/pdf`, "_blank")}
                    className="gap-1.5"
                  >
                    <Download className="size-4" />
                    Скачать счёт (PDF)
                  </Button>
                )}
                <Button
                  onClick={() => handleSimulatePayment(pendingInvoice.id)}
                  disabled={submittingInvoice}
                  className="gap-1.5"
                >
                  <CheckCircle2 className="size-4" />
                  {submittingInvoice ? "Обработка…" : "Отметить оплату (тест)"}
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
