import React, { useState, useEffect, useCallback } from "react";
import {
  Blocks,
  KeyRound,
  Sparkles,
  Copy,
  Check,
  TrendingUp,
  Wallet,
  ArrowUpRight,
  ShieldCheck,
  Plus,
  Loader2,
  RefreshCw,
  Code2,
  Terminal,
  AlertCircle,
  Building2,
  CheckCircle2,
  Clock,
  Send,
  ShieldAlert,
  Pencil,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { ExtensionTestStandCard } from "@/components/extensions/extension-test-stand-card";

export type PartnerTab = "apps" | "referrals" | "sandbox";

interface PartnerProfile {
  id: number;
  companyName: string;
  partnerType: string;
  contactPhone: string;
  contactMessenger?: string;
  websiteUrl?: string;
  integrationGoals?: string;
  payoutInn?: string;
  payoutDetails?: {
    bankName?: string;
    bik?: string;
    accountNumber?: string;
  };
  commissionPercent: number;
  referralCode: string;
  balanceRub: number;
  totalEarnedRub: number;
  status: "pending_review" | "active" | "rejected" | "suspended" | string;
  rejectionReason?: string;
  reviewedAt?: string;
  createdAt: string;
  metrics: {
    totalReferrals: number;
    activePayingClinics: number;
    totalRewardsAccrued: number;
  };
}

interface DeveloperApp {
  id: string;
  version: string;
  name: string;
  description: string;
  reviewStatus: "approved" | "in_review" | "rejected" | "deprecated";
  isVerifiedPublisher: boolean;
  oauthClientId?: string;
  oauthActive: boolean;
  redirectUris: string[];
  allowedScopes: string[];
  rejectionReason?: string;
  manifest: Record<string, unknown>;
  createdAt: string;
}

interface ReferralClinic {
  id: number;
  clinicId: number;
  clinicName: string;
  clinicCity: string;
  referralCode: string;
  status: string;
  attributedAt: string;
  totalRewardRub: number;
}

export function PartnerDeveloperPortalPage() {
  const [activeTab, setActiveTab] = useState<PartnerTab>("apps");
  const [profile, setProfile] = useState<PartnerProfile | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(true);

  // Registration state for non-partners
  const [isRegistering, setIsRegistering] = useState(false);
  const [regCompanyName, setRegCompanyName] = useState("");
  const [regContactPhone, setRegContactPhone] = useState("");
  const [regContactMessenger, setRegContactMessenger] = useState("");
  const [regWebsiteUrl, setRegWebsiteUrl] = useState("");
  const [regIntegrationGoals, setRegIntegrationGoals] = useState("");
  const [regCustomCode, setRegCustomCode] = useState("");
  const [isSubmittingReg, setIsSubmittingReg] = useState(false);

  // Edit profile state
  const [editOpen, setEditOpen] = useState(false);
  const [editCompanyName, setEditCompanyName] = useState("");
  const [editContactPhone, setEditContactPhone] = useState("");
  const [editContactMessenger, setEditContactMessenger] = useState("");
  const [editWebsiteUrl, setEditWebsiteUrl] = useState("");
  const [editIntegrationGoals, setEditIntegrationGoals] = useState("");
  const [editPayoutInn, setEditPayoutInn] = useState("");
  const [editReferralCode, setEditReferralCode] = useState("");
  const [editBankName, setEditBankName] = useState("");
  const [editBik, setEditBik] = useState("");
  const [editAccountNumber, setEditAccountNumber] = useState("");
  const [isSubmittingEdit, setIsSubmittingEdit] = useState(false);

  // Apps state
  const [apps, setApps] = useState<DeveloperApp[]>([]);
  const [loadingApps, setLoadingApps] = useState(false);
  const [createAppOpen, setCreateAppOpen] = useState(false);
  const [newAppId, setNewAppId] = useState("");
  const [newAppName, setNewAppName] = useState("");
  const [newAppDesc, setNewAppDesc] = useState("");
  const [newAppRedirectUri, setNewAppRedirectUri] = useState("");
  const [isSubmittingApp, setIsSubmittingApp] = useState(false);

  // One-time secret display dialog
  const [createdSecretDialog, setCreatedSecretDialog] = useState<{
    clientId: string;
    clientSecret: string;
  } | null>(null);

  // Referrals state
  const [referrals, setReferrals] = useState<ReferralClinic[]>([]);
  const [loadingReferrals, setLoadingReferrals] = useState(false);

  // Payout request dialog state
  const [payoutOpen, setPayoutOpen] = useState(false);
  const [payoutAmount, setPayoutAmount] = useState("");
  const [payoutBank, setPayoutBank] = useState("");
  const [payoutBik, setPayoutBik] = useState("");
  const [payoutAccount, setPayoutAccount] = useState("");
  const [isSubmittingPayout, setIsSubmittingPayout] = useState(false);

  // Copy helpers
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);

  // Sandbox selected app
  const [sandboxAppId, setSandboxAppId] = useState<string>("");

  const loadProfile = useCallback(async () => {
    setLoadingProfile(true);
    try {
      const res = await fetch("/api/partner/profile", { credentials: "same-origin" });
      if (res.ok) {
        const data = await res.json();
        setProfile(data.profile || null);
      }
    } catch {
      setProfile(null);
    } finally {
      setLoadingProfile(false);
    }
  }, []);

  const loadApps = useCallback(async () => {
    setLoadingApps(true);
    try {
      const res = await fetch("/api/partner/apps", { credentials: "same-origin" });
      if (res.ok) {
        const data = await res.json();
        setApps(data.apps || []);
        if (data.apps?.length > 0 && !sandboxAppId) {
          setSandboxAppId(data.apps[0].id);
        }
      }
    } catch {
      setApps([]);
    } finally {
      setLoadingApps(false);
    }
  }, [sandboxAppId]);

  const loadReferrals = useCallback(async () => {
    setLoadingReferrals(true);
    try {
      const res = await fetch("/api/partner/referrals", { credentials: "same-origin" });
      if (res.ok) {
        const data = await res.json();
        setReferrals(data.referrals || []);
      }
    } catch {
      setReferrals([]);
    } finally {
      setLoadingReferrals(false);
    }
  }, []);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  useEffect(() => {
    if (profile) {
      if (activeTab === "apps" || activeTab === "sandbox") {
        void loadApps();
      } else if (activeTab === "referrals") {
        void loadReferrals();
      }
    }
  }, [profile, activeTab, loadApps, loadReferrals]);

  const handleRegisterPartner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!regCompanyName.trim()) {
      toast.error("Укажите название компании, студии или имя разработчика");
      return;
    }
    if (!regContactPhone.trim()) {
      toast.error("Укажите контактный номер телефона");
      return;
    }
    if (!regContactMessenger.trim()) {
      toast.error("Укажите контактные данные в Telegram или VK");
      return;
    }
    if (!regIntegrationGoals.trim()) {
      toast.error("Опишите планируемые интеграции и решения");
      return;
    }

    setIsSubmittingReg(true);
    try {
      const res = await fetch("/api/partner/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyName: regCompanyName.trim(),
          contactPhone: regContactPhone.trim(),
          contactMessenger: regContactMessenger.trim(),
          websiteUrl: regWebsiteUrl.trim() || undefined,
          integrationGoals: regIntegrationGoals.trim(),
          customReferralCode: regCustomCode.trim() || undefined,
        }),
        credentials: "same-origin",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Ошибка при отправке заявки");
      }
      const data = await res.json();
      setProfile(data.profile);
      setIsRegistering(false);
      toast.success("Заявка успешно отправлена! Служба безопасности рассмотрит её в течение рабочего дня.");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Ошибка подачи заявки");
    } finally {
      setIsSubmittingReg(false);
    }
  };

  const openEditProfile = () => {
    if (!profile) return;
    setEditCompanyName(profile.companyName || "");
    setEditContactPhone(profile.contactPhone || "");
    setEditContactMessenger(profile.contactMessenger || "");
    setEditWebsiteUrl(profile.websiteUrl || "");
    setEditIntegrationGoals(profile.integrationGoals || "");
    setEditPayoutInn(profile.payoutInn || "");
    setEditReferralCode(profile.referralCode || "");
    setEditBankName(profile.payoutDetails?.bankName || "");
    setEditBik(profile.payoutDetails?.bik || "");
    setEditAccountNumber(profile.payoutDetails?.accountNumber || "");
    setEditOpen(true);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editCompanyName.trim()) {
      toast.error("Укажите название компании, студии или имя разработчика");
      return;
    }
    if (!editContactPhone.trim()) {
      toast.error("Укажите контактный номер телефона");
      return;
    }
    if (!editContactMessenger.trim()) {
      toast.error("Укажите контактные данные в Telegram или VK");
      return;
    }
    if (!editIntegrationGoals.trim()) {
      toast.error("Опишите планируемые интеграции и решения");
      return;
    }
    setIsSubmittingEdit(true);
    try {
      const res = await fetch("/api/partner/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyName: editCompanyName.trim(),
          contactPhone: editContactPhone.trim(),
          contactMessenger: editContactMessenger.trim(),
          websiteUrl: editWebsiteUrl.trim(),
          integrationGoals: editIntegrationGoals.trim(),
          payoutInn: editPayoutInn.trim(),
          customReferralCode: editReferralCode.trim() || undefined,
          payoutDetails: {
            bankName: editBankName.trim(),
            bik: editBik.trim(),
            accountNumber: editAccountNumber.trim(),
          },
        }),
        credentials: "same-origin",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Ошибка при сохранении профиля");
      }
      const data = await res.json();
      setProfile(data.profile);
      setEditOpen(false);
      toast.success("Профиль партнёра обновлён");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Ошибка сохранения");
    } finally {
      setIsSubmittingEdit(false);
    }
  };

  const handleCreateApp = async (e: React.FormEvent) => {    e.preventDefault();
    if (!newAppId.trim() || !newAppName.trim()) {
      toast.error("Заполните обязательные поля приложения");
      return;
    }
    setIsSubmittingApp(true);
    try {
      const res = await fetch("/api/partner/apps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          appId: newAppId.trim(),
          name: newAppName.trim(),
          description: newAppDesc.trim(),
          redirectUris: newAppRedirectUri.trim() ? [newAppRedirectUri.trim()] : [],
          scopes: ["medical_records.view", "pets.view", "clients.view"],
        }),
        credentials: "same-origin",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Ошибка при регистрации приложения");
      }
      const data = await res.json();
      setCreateAppOpen(false);
      setNewAppId("");
      setNewAppName("");
      setNewAppDesc("");
      setNewAppRedirectUri("");
      void loadApps();

      // Показываем диалог с одноразовым Client Secret
      if (data.oauthClientSecret) {
        setCreatedSecretDialog({
          clientId: data.oauthClientId,
          clientSecret: data.oauthClientSecret,
        });
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Ошибка регистрации");
    } finally {
      setIsSubmittingApp(false);
    }
  };

  const handleRequestPayout = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Number(payoutAmount);
    if (isNaN(amount) || amount < 1000) {
      toast.error("Минимальная сумма выплаты — 1 000 руб.");
      return;
    }
    if (profile && amount > profile.balanceRub) {
      toast.error("Сумма превышает доступный баланс");
      return;
    }
    setIsSubmittingPayout(true);
    try {
      const res = await fetch("/api/partner/payouts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amountRub: amount,
          payoutDetails: {
            bankName: payoutBank.trim(),
            bik: payoutBik.trim(),
            accountNumber: payoutAccount.trim(),
          },
        }),
        credentials: "same-origin",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Ошибка при отправке заявки");
      }
      toast.success("Заявка на выплату вознаграждения принята");
      setPayoutOpen(false);
      setPayoutAmount("");
      void loadProfile();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Ошибка создания заявки");
    } finally {
      setIsSubmittingPayout(false);
    }
  };

  const copyReferralLink = () => {
    if (!profile) return;
    const link = `https://heew.ru/register?ref=${profile.referralCode}`;
    void navigator.clipboard.writeText(link);
    setCopiedLink(true);
    toast.success("Партнёрская ссылка скопирована в буфер обмена");
    setTimeout(() => setCopiedLink(false), 2000);
  };

  if (loadingProfile) {
    return (
      <div className="flex items-center justify-center py-20 text-xs text-muted-foreground">
        <Loader2 className="size-6 animate-spin text-primary mr-2" />
        Загрузка портала разработчика и партнёрской программы...
      </div>
    );
  }

  // Если заявка на модерации или отклонена
  if (profile && (profile.status === "pending_review" || profile.status === "rejected" || profile.status === "suspended")) {
    return (
      <div className="max-w-2xl mx-auto py-12 px-4 space-y-6 animate-fade-in">
        <Card className={cn(
          "border shadow-sm",
          profile.status === "pending_review" && "border-amber-500/30 bg-amber-500/5",
          profile.status === "rejected" && "border-destructive/30 bg-destructive/5",
          profile.status === "suspended" && "border-destructive/40 bg-destructive/10"
        )}>
          <CardHeader className="text-center pb-2">
            <div className="mx-auto size-12 rounded-full flex items-center justify-center mb-2 bg-background border shadow-xs">
              {profile.status === "pending_review" && <Clock className="size-6 text-amber-500 animate-pulse" />}
              {profile.status === "rejected" && <AlertCircle className="size-6 text-destructive" />}
              {profile.status === "suspended" && <ShieldAlert className="size-6 text-destructive" />}
            </div>
            <CardTitle className="text-xl font-bold">
              {profile.status === "pending_review" && "Заявка находится на модерации"}
              {profile.status === "rejected" && "Заявка отклонена"}
              {profile.status === "suspended" && "Доступ к партнёрскому кабинету приостановлен"}
            </CardTitle>
            <CardDescription className="text-xs max-w-md mx-auto">
              {profile.status === "pending_review" && (
                "Мы получили вашу анкету разработчика и проверяем реквизиты. Обычно модерация занимает от 1 до 4 часов в рабочее время."
              )}
              {profile.status === "rejected" && (
                "Служба безопасности платформы отклонила заявку. Вы можете исправить данные и отправить анкету повторно."
              )}
              {profile.status === "suspended" && (
                "Ваш партнёрский профиль и интеграционные ключи временно заблокированы администратором платформы."
              )}
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4 pt-2">
            <div className="rounded-lg border bg-background/80 p-4 space-y-2 text-xs">
              <div className="flex justify-between border-b pb-1.5">
                <span className="text-muted-foreground">Компания / Разработчик:</span>
                <span className="font-semibold text-foreground">{profile.companyName}</span>
              </div>
              <div className="flex justify-between border-b pb-1.5">
                <span className="text-muted-foreground">Телефон:</span>
                <span className="font-mono text-foreground">{profile.contactPhone}</span>
              </div>
              {profile.contactMessenger && (
                <div className="flex justify-between border-b pb-1.5">
                  <span className="text-muted-foreground">Telegram / VK:</span>
                  <span className="font-mono text-foreground">{profile.contactMessenger}</span>
                </div>
              )}
              {profile.websiteUrl && (
                <div className="flex justify-between border-b pb-1.5">
                  <span className="text-muted-foreground">Сайт / Портфолио:</span>
                  <a href={profile.websiteUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline truncate max-w-[240px]">
                    {profile.websiteUrl}
                  </a>
                </div>
              )}
              {profile.integrationGoals && (
                <div className="space-y-1 pt-1">
                  <span className="text-muted-foreground block">Планируемые интеграции:</span>
                  <p className="text-[11px] text-foreground/90 bg-muted/40 p-2 rounded">
                    {profile.integrationGoals}
                  </p>
                </div>
              )}
              {profile.rejectionReason && (
                <div className="space-y-1 pt-2 border-t text-destructive">
                  <span className="font-semibold block">Причина отклонения:</span>
                  <p className="text-[11px] bg-destructive/10 p-2 rounded">
                    {profile.rejectionReason}
                  </p>
                </div>
              )}
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => void loadProfile()}
                disabled={loadingProfile}
                className="text-xs gap-1.5 w-full sm:w-auto"
              >
                <RefreshCw className={cn("size-3.5", loadingProfile && "animate-spin")} />
                Проверить статус заявки
              </Button>

              {profile.status === "rejected" && (
                <Button
                  variant="default"
                  size="sm"
                  onClick={() => {
                    setRegCompanyName(profile.companyName);
                    setRegContactPhone(profile.contactPhone);
                    setRegContactMessenger(profile.contactMessenger || "");
                    setRegWebsiteUrl(profile.websiteUrl || "");
                    setRegIntegrationGoals(profile.integrationGoals || "");
                    setProfile(null);
                    setIsRegistering(true);
                  }}
                  className="text-xs gap-1.5 w-full sm:w-auto"
                >
                  <Sparkles className="size-3.5" />
                  Подать заявку повторно
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  // Если пользователь ещё не подал заявку
  if (!profile && !isRegistering) {
    return (
      <div className="max-w-4xl mx-auto py-8 px-4 space-y-6 animate-fade-in">
        <div className="rounded-xl border border-primary/20 bg-gradient-to-br from-primary/5 via-card to-card p-8 shadow-sm">
          <div className="max-w-2xl space-y-4">
            <div className="inline-flex items-center gap-2 rounded-full bg-primary/10 border border-primary/20 px-3 py-1 text-xs font-semibold text-primary">
              <Sparkles className="size-3.5" />
              Экосистема Heew LiquidHub & Partners
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
              Кабинет разработчика & Закрытая партнёрская программа
            </h1>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Создавайте верифицированные расширения, виджеты и интеграции для сотен ветеринарных клиник. 
              Получайте доступ к песочнице, OAuth 2.0 API и 
              <strong> от 20% до 45% комиссии от оплат тарифов</strong> привлечённых клиник.
            </p>

            <div className="grid sm:grid-cols-3 gap-4 py-3">
              <div className="rounded-lg border bg-card/80 p-3.5 space-y-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                  <Code2 className="size-4 text-primary" />
                  Dev-песочница
                </div>
                <p className="text-[11px] text-muted-foreground">
                  OAuth2 Client Credentials, симулятор окружения и безопасная песочница node:vm
                </p>
              </div>

              <div className="rounded-lg border bg-card/80 p-3.5 space-y-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                  <Blocks className="size-4 text-emerald-600" />
                  Публикация в AppStore
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Официальный каталог Heew, верификация цифровой подписью Ed25519
                </p>
              </div>

              <div className="rounded-lg border bg-card/80 p-3.5 space-y-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                  <TrendingUp className="size-4 text-amber-500" />
                  20% – 45% комиссия
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Прогрессивная шкала выплат от всех оплат подписок подключенных клиник
                </p>
              </div>
            </div>

            <div className="pt-2">
              <Button onClick={() => setIsRegistering(true)} className="gap-2">
                Подать заявку на вступление
                <ArrowUpRight className="size-4" />
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Форма подачи заявки кандидата
  if (!profile && isRegistering) {
    return (
      <div className="max-w-xl mx-auto py-8 px-4 space-y-6 animate-fade-in">
        <Card className="shadow-sm">
          <CardHeader>
            <CardTitle className="text-lg">Заявка на подключение к партнёрской программе</CardTitle>
            <CardDescription className="text-xs">
              Заполните анкету для проверки службой безопасности Heew. После модерации вам откроется доступ к созданию приложений и выпуску OAuth-ключей.
            </CardDescription>
          </CardHeader>
          <form onSubmit={handleRegisterPartner}>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label className="text-xs font-medium">Название компании, студии или имя разработчика *</Label>
                <Input
                  type="text"
                  placeholder="VetDev Studio / ИП Иванов"
                  value={regCompanyName}
                  onChange={(e) => setRegCompanyName(e.target.value)}
                  className="h-8 text-xs"
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium">Номер телефона *</Label>
                  <Input
                    type="tel"
                    placeholder="+7 (999) 000-00-00"
                    value={regContactPhone}
                    onChange={(e) => setRegContactPhone(e.target.value)}
                    className="h-8 text-xs"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-medium">Telegram или VK для связи *</Label>
                  <Input
                    type="text"
                    placeholder="@username или vk.com/id"
                    value={regContactMessenger}
                    onChange={(e) => setRegContactMessenger(e.target.value)}
                    className="h-8 text-xs"
                    required
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-medium">Сайт или портфолио разработчика (необязательно)</Label>
                <Input
                  type="url"
                  placeholder="https://company.ru или github.com/username"
                  value={regWebsiteUrl}
                  onChange={(e) => setRegWebsiteUrl(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-medium">Описание планируемых интеграций *</Label>
                <Textarea
                  placeholder="Какие модули или сценарии планируете реализовать? Например: интеграция со сторонней лабораторией, IP-телефонией, виджет онлайн-записи или кастомный чат-бот."
                  value={regIntegrationGoals}
                  onChange={(e) => setRegIntegrationGoals(e.target.value)}
                  rows={3}
                  className="text-xs resize-none"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-medium">Желаемый реферальный промокод (опционально)</Label>
                <Input
                  type="text"
                  placeholder="например: vetdev"
                  value={regCustomCode}
                  onChange={(e) => setRegCustomCode(e.target.value)}
                  className="h-8 text-xs font-mono lowercase"
                />
                <p className="text-[10px] text-muted-foreground">
                  Будет использован в ссылке после одобрения: heew.ru/register?ref={regCustomCode || 'partner-xxx'}
                </p>
              </div>
            </CardContent>
            <CardFooter className="flex justify-between border-t pt-4">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setIsRegistering(false)}
                disabled={isSubmittingReg}
                className="text-xs"
              >
                Отмена
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={isSubmittingReg || !regCompanyName.trim() || !regContactPhone.trim() || !regContactMessenger.trim() || !regIntegrationGoals.trim()}
                className="text-xs gap-1.5"
              >
                {isSubmittingReg ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
                Отправить заявку
              </Button>
            </CardFooter>
          </form>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-fade-in pb-12">
      {/* Шапка кабинета партнёра */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border/70 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight text-foreground">
              Кабинет разработчика & Партнёрский портал
            </h1>
            <span className="inline-flex items-center gap-1 rounded bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 text-[11px] font-mono text-emerald-700 dark:text-emerald-400">
              <ShieldCheck className="size-3" />
              {profile?.companyName}
            </span>
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            Управление интеграциями, OAuth 2.0 Client Credentials, симулятор песочницы и реферальные начисления
          </p>
          <Button
            variant="ghost"
            size="sm"
            onClick={openEditProfile}
            className="h-7 text-xs gap-1.5 mt-2 px-2 text-muted-foreground hover:text-foreground"
          >
            <Pencil className="size-3.5" />
            Редактировать профиль
          </Button>
        </div>

        {/* Переключатель вкладок */}
        <div className="flex items-center gap-1 bg-muted/60 p-1 rounded-lg border border-border/60">
          <Button
            variant={activeTab === "apps" ? "default" : "ghost"}
            size="sm"
            onClick={() => setActiveTab("apps")}
            className="h-8 text-xs font-medium gap-1.5"
          >
            <Code2 className="size-3.5" />
            Мои приложения ({apps.length})
          </Button>

          <Button
            variant={activeTab === "referrals" ? "default" : "ghost"}
            size="sm"
            onClick={() => setActiveTab("referrals")}
            className="h-8 text-xs font-medium gap-1.5"
          >
            <TrendingUp className="size-3.5" />
            Реферальная программа ({profile?.commissionPercent}%)
          </Button>

          <Button
            variant={activeTab === "sandbox" ? "default" : "ghost"}
            size="sm"
            onClick={() => setActiveTab("sandbox")}
            className="h-8 text-xs font-medium gap-1.5"
          >
            <Terminal className="size-3.5" />
            Dev-песочница
          </Button>
        </div>
      </div>

      {/* KPI-виджеты партнёра */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="shadow-xs">
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
              <span>Доступно к выплате</span>
              <Wallet className="size-4 text-emerald-600" />
            </div>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="text-2xl font-bold tracking-tight text-foreground">
                {profile?.balanceRub.toLocaleString("ru-RU")} ₽
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPayoutOpen(true)}
                disabled={(profile?.balanceRub || 0) < 1000}
                className="h-7 text-xs px-2"
              >
                Вывести
              </Button>
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Всего заработано: {profile?.totalEarnedRub.toLocaleString("ru-RU")} ₽
            </p>
          </CardContent>
        </Card>

        <Card className="shadow-xs">
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
              <span>Привлечённые клиники</span>
              <Building2 className="size-4 text-primary" />
            </div>
            <div className="mt-2 text-2xl font-bold tracking-tight text-foreground">
              {profile?.metrics.activePayingClinics} <span className="text-xs font-normal text-muted-foreground">оплачивают</span>
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Всего регистраций: {profile?.metrics.totalReferrals}
            </p>
          </CardContent>
        </Card>

        <Card className="shadow-xs">
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
              <span>Партнёрская ставка</span>
              <Sparkles className="size-4 text-amber-500" />
            </div>
            <div className="mt-2 text-2xl font-bold tracking-tight text-foreground">
              {profile?.commissionPercent}%
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Промокод: <strong className="font-mono text-foreground">{profile?.referralCode}</strong>
            </p>
          </CardContent>
        </Card>
      </div>

      {/* ----------------- ВКЛАДКА 1: МОИ ПРИЛОЖЕНИЯ ----------------- */}
      {activeTab === "apps" && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-card p-3 rounded-lg border border-border/80">
            <div>
              <h2 className="text-xs font-semibold text-foreground">Зарегистрированные приложения разработчика</h2>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                Управление OAuth 2.0 ключами, манифестами и статусом модерации в каталоге AppStore
              </p>
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => void loadApps()}
                disabled={loadingApps}
                className="h-8 text-xs gap-1"
              >
                <RefreshCw className={cn("size-3.5", loadingApps && "animate-spin")} />
                Обновить
              </Button>

              <Button
                variant="default"
                size="sm"
                onClick={() => setCreateAppOpen(true)}
                className="h-8 text-xs gap-1"
              >
                <Plus className="size-3.5" />
                Создать приложение
              </Button>
            </div>
          </div>

          <div className="rounded-lg border border-border bg-card overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/30">
                  <TableHead className="text-xs font-medium">Приложение / ID</TableHead>
                  <TableHead className="text-xs font-medium w-28">Версия</TableHead>
                  <TableHead className="text-xs font-medium w-36">Статус модерации</TableHead>
                  <TableHead className="text-xs font-medium w-48">OAuth 2.0 Client ID</TableHead>
                  <TableHead className="text-xs font-medium text-right w-36">Действия</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loadingApps ? (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center py-10 text-muted-foreground text-xs">
                      <Loader2 className="size-5 animate-spin mx-auto mb-2 text-primary" />
                      Загрузка приложений...
                    </TableCell>
                  </TableRow>
                ) : apps.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center py-10 text-muted-foreground text-xs">
                      Вы ещё не создали ни одного приложения. Нажмите «Создать приложение» для получения OAuth ключей.
                    </TableCell>
                  </TableRow>
                ) : (
                  apps.map((app) => (
                    <TableRow key={app.id} className="hover:bg-muted/20">
                      <TableCell>
                        <div className="flex items-start gap-2.5">
                          <div className="size-8 rounded bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0 mt-0.5">
                            <Code2 className="size-4 text-primary" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-xs text-foreground truncate">
                                {app.name}
                              </span>
                            </div>
                            <p className="text-[11px] font-mono text-muted-foreground truncate">{app.id}</p>
                            {app.description && (
                              <p className="text-xs text-muted-foreground line-clamp-1 mt-0.5">
                                {app.description}
                              </p>
                            )}
                            {app.rejectionReason && app.reviewStatus === "rejected" && (
                              <div className="mt-1 p-1.5 rounded bg-destructive/10 border border-destructive/20 text-[11px] text-destructive">
                                <span className="font-semibold">Замечания модератора:</span> {app.rejectionReason}
                              </div>
                            )}
                          </div>
                        </div>
                      </TableCell>

                      <TableCell>
                        <span className="inline-flex items-center px-2 py-0.5 rounded bg-muted font-mono text-xs font-medium text-foreground">
                          v{app.version}
                        </span>
                      </TableCell>

                      <TableCell>
                        {app.reviewStatus === "approved" && (
                          <span className="inline-flex items-center gap-1 rounded bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="size-3" />
                            Одобрено
                          </span>
                        )}
                        {app.reviewStatus === "in_review" && (
                          <span className="inline-flex items-center gap-1 rounded bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-400">
                            <Clock className="size-3" />
                            На модерации
                          </span>
                        )}
                        {app.reviewStatus === "rejected" && (
                          <span className="inline-flex items-center gap-1 rounded bg-destructive/10 border border-destructive/20 px-2 py-0.5 text-xs font-medium text-destructive">
                            <AlertCircle className="size-3" />
                            Отклонено
                          </span>
                        )}
                      </TableCell>

                      <TableCell>
                        <span className="font-mono text-xs text-foreground bg-muted/60 px-2 py-0.5 rounded border border-border/60">
                          {app.oauthClientId || app.id}
                        </span>
                      </TableCell>

                      <TableCell className="text-right">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setSandboxAppId(app.id);
                            setActiveTab("sandbox");
                          }}
                          className="h-7 text-xs gap-1"
                        >
                          <Terminal className="size-3 text-primary" />
                          Тест-стенд
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      {/* ----------------- ВКЛАДКА 2: РЕФЕРАЛЬНАЯ ПРОГРАММА ----------------- */}
      {activeTab === "referrals" && (
        <div className="space-y-6">
          {/* Реферальная карточка с ссылкой */}
          <Card className="bg-gradient-to-r from-card via-card to-primary/5 border-primary/20">
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <Sparkles className="size-4 text-primary" />
                Ваша реферальная ссылка и промокод
              </CardTitle>
              <CardDescription className="text-xs">
                Делитесь ссылкой с владельцами ветеринарных клиник. Клиника закрепляется за вами бессрочно, 
                и вы получаете {profile?.commissionPercent}% от каждого оплаченного счета.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <div className="relative flex-1">
                  <Input
                    readOnly
                    value={`https://heew.ru/register?ref=${profile?.referralCode}`}
                    className="font-mono text-xs pr-20 bg-background"
                  />
                  <span className="absolute right-2.5 top-2 text-[10px] uppercase font-semibold text-primary">
                    {profile?.referralCode}
                  </span>
                </div>
                <Button onClick={copyReferralLink} size="sm" className="h-9 gap-1.5 shrink-0">
                  {copiedLink ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
                  {copiedLink ? "Скопировано!" : "Скопировать ссылку"}
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Список привлеченных клиник */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Привлечённые клиники ({referrals.length})
            </h3>
            <div className="rounded-lg border border-border bg-card overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/30">
                    <TableHead className="text-xs font-medium">Клиника / Город</TableHead>
                    <TableHead className="text-xs font-medium w-36">Дата регистрации</TableHead>
                    <TableHead className="text-xs font-medium w-36">Статус</TableHead>
                    <TableHead className="text-xs font-medium text-right w-40">Начислено комиссии</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loadingReferrals ? (
                    <TableRow>
                      <TableCell colSpan={4} className="text-center py-10 text-muted-foreground text-xs">
                        <Loader2 className="size-5 animate-spin mx-auto mb-2 text-primary" />
                        Загрузка списка рефералов...
                      </TableCell>
                    </TableRow>
                  ) : referrals.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={4} className="text-center py-10 text-muted-foreground text-xs">
                        По вашей ссылке ещё не зарегистрировались клиники. Разместите ссылку на сайте, в соцсетях или отправьте коллегам.
                      </TableCell>
                    </TableRow>
                  ) : (
                    referrals.map((r) => (
                      <TableRow key={r.id} className="hover:bg-muted/20">
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <Building2 className="size-4 text-primary shrink-0" />
                            <div>
                              <p className="text-xs font-semibold text-foreground">{r.clinicName}</p>
                              <p className="text-[11px] text-muted-foreground">{r.clinicCity || "Город не указан"}</p>
                            </div>
                          </div>
                        </TableCell>

                        <TableCell className="text-xs text-muted-foreground font-mono">
                          {r.attributedAt ? new Date(r.attributedAt).toLocaleDateString("ru-RU") : "—"}
                        </TableCell>

                        <TableCell>
                          {r.status === "subscribed" ? (
                            <span className="inline-flex items-center gap-1 rounded bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                              <CheckCircle2 className="size-3" />
                              Оплачивает
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded bg-muted border border-border px-2 py-0.5 text-xs font-medium text-muted-foreground">
                              Пробный период
                            </span>
                          )}
                        </TableCell>

                        <TableCell className="text-right font-semibold text-xs text-emerald-600">
                          {r.totalRewardRub > 0 ? `+${r.totalRewardRub.toLocaleString("ru-RU")} ₽` : "0 ₽"}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </div>
        </div>
      )}

      {/* ----------------- ВКЛАДКА 3: DEV-ПЕСОЧНИЦА ----------------- */}
      {activeTab === "sandbox" && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-card p-3 rounded-lg border border-border/80">
            <div>
              <h2 className="text-xs font-semibold text-foreground">Платформенная песочница и симулятор</h2>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                Проверка манифеста, 8-этапное тестирование хуков миграции и симуляция вызовов server functions
              </p>
            </div>

            <div className="flex items-center gap-2">
              <Label className="text-xs text-muted-foreground">Тестируемое приложение:</Label>
              <select
                value={sandboxAppId}
                onChange={(e) => setSandboxAppId(e.target.value)}
                className="h-8 rounded border border-border bg-background px-2.5 text-xs font-mono"
              >
                {apps.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.id})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {sandboxAppId && (
            <ExtensionTestStandCard
              extensionId={sandboxAppId}
              extensionName={apps.find((a) => a.id === sandboxAppId)?.name || sandboxAppId}
              manifest={apps.find((a) => a.id === sandboxAppId)?.manifest}
            />
          )}
        </div>
      )}

      {/* Диалог Создания Приложения */}
      <Dialog open={createAppOpen} onOpenChange={setCreateAppOpen}>
        <DialogContent className="sm:max-w-[500px]">
          <form onSubmit={handleCreateApp}>
            <DialogHeader>
              <DialogTitle className="text-base flex items-center gap-2">
                <Code2 className="size-4 text-primary" />
                Регистрация нового приложения
              </DialogTitle>
              <DialogDescription className="text-xs">
                При регистрации будут выпущены OAuth 2.0 Client ID и Client Secret для безопасной интеграции с CRM
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3 py-3">
              <div className="space-y-1">
                <Label className="text-xs font-medium">Идентификатор пакета (Reverse DNS) *</Label>
                <Input
                  type="text"
                  placeholder="com.mycompany.telephony"
                  value={newAppId}
                  onChange={(e) => setNewAppId(e.target.value)}
                  className="h-8 text-xs font-mono"
                  required
                />
                <p className="text-[10px] text-muted-foreground">Формат: com.компания.название_модуля</p>
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-medium">Название приложения *</Label>
                <Input
                  type="text"
                  placeholder="Умная телефония и карточки звонков"
                  value={newAppName}
                  onChange={(e) => setNewAppName(e.target.value)}
                  className="h-8 text-xs"
                  required
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-medium">Краткое описание</Label>
                <Textarea
                  placeholder="Опишите назначение и возможности вашего расширения..."
                  value={newAppDesc}
                  onChange={(e) => setNewAppDesc(e.target.value)}
                  rows={2}
                  className="text-xs resize-none"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-medium">OAuth 2.0 Redirect URI (Callback URL)</Label>
                <Input
                  type="url"
                  placeholder="https://myservice.ru/oauth/callback"
                  value={newAppRedirectUri}
                  onChange={(e) => setNewAppRedirectUri(e.target.value)}
                  className="h-8 text-xs font-mono"
                />
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setCreateAppOpen(false)}
                disabled={isSubmittingApp}
                className="text-xs"
              >
                Отмена
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={isSubmittingApp || !newAppId.trim() || !newAppName.trim()}
                className="text-xs gap-1.5"
              >
                {isSubmittingApp ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
                Создать и выпустить ключи
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Диалог Одноразового Показа Client Secret */}
      <Dialog open={Boolean(createdSecretDialog)} onOpenChange={() => setCreatedSecretDialog(null)}>
        <DialogContent className="sm:max-w-[500px]">
          <DialogHeader>
            <DialogTitle className="text-base flex items-center gap-2 text-emerald-600">
              <KeyRound className="size-4" />
              Ключи OAuth 2.0 успешно выпущены
            </DialogTitle>
            <DialogDescription className="text-xs">
              Сохраните ваш <strong>Client Secret</strong> сейчас. В целях безопасности он больше никогда не будет показан в открытом виде!
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2">
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">Client ID:</Label>
              <Input
                readOnly
                value={createdSecretDialog?.clientId || ""}
                className="h-8 text-xs font-mono bg-muted"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground font-semibold text-destructive">
                Client Secret (скопируйте сейчас):
              </Label>
              <div className="relative">
                <Input
                  readOnly
                  value={createdSecretDialog?.clientSecret || ""}
                  className="h-8 text-xs font-mono pr-20 bg-muted border-destructive/40"
                />
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    if (createdSecretDialog?.clientSecret) {
                      void navigator.clipboard.writeText(createdSecretDialog.clientSecret);
                      setCopiedSecret(true);
                      toast.success("Секрет скопирован в буфер");
                      setTimeout(() => setCopiedSecret(false), 2000);
                    }
                  }}
                  className="absolute right-1 top-1 h-6 text-xs px-2"
                >
                  {copiedSecret ? <Check className="size-3 text-emerald-600" /> : <Copy className="size-3" />}
                  {copiedSecret ? "Скопирован" : "Копировать"}
                </Button>
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button
              size="sm"
              onClick={() => setCreatedSecretDialog(null)}
              className="text-xs w-full"
            >
              Я сохранил Client Secret
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Диалог Заявки на Вывод Средств */}
      <Dialog open={payoutOpen} onOpenChange={setPayoutOpen}>
        <DialogContent className="sm:max-w-[440px]">
          <form onSubmit={handleRequestPayout}>
            <DialogHeader>
              <DialogTitle className="text-base flex items-center gap-2">
                <Wallet className="size-4 text-emerald-600" />
                Заявка на вывод вознаграждения
              </DialogTitle>
              <DialogDescription className="text-xs">
                Доступный баланс: <strong>{profile?.balanceRub.toLocaleString("ru-RU")} ₽</strong>. 
                Минимальная сумма заявки — 1 000 ₽.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3 py-2">
              <div className="space-y-1">
                <Label className="text-xs font-medium">Сумма к выводу (руб.) *</Label>
                <Input
                  type="number"
                  min="1000"
                  max={profile?.balanceRub || 1000}
                  placeholder="5000"
                  value={payoutAmount}
                  onChange={(e) => setPayoutAmount(e.target.value)}
                  className="h-8 text-xs"
                  required
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-medium">Банк получателя *</Label>
                <Input
                  type="text"
                  placeholder="Т-Банк / Сбербанк"
                  value={payoutBank}
                  onChange={(e) => setPayoutBank(e.target.value)}
                  className="h-8 text-xs"
                  required
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-medium">БИК банка *</Label>
                <Input
                  type="text"
                  placeholder="044525974"
                  value={payoutBik}
                  onChange={(e) => setPayoutBik(e.target.value)}
                  className="h-8 text-xs font-mono"
                  required
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-medium">Расчётный счёт или номер карты *</Label>
                <Input
                  type="text"
                  placeholder="40802810..."
                  value={payoutAccount}
                  onChange={(e) => setPayoutAccount(e.target.value)}
                  className="h-8 text-xs font-mono"
                  required
                />
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setPayoutOpen(false)}
                disabled={isSubmittingPayout}
                className="text-xs"
              >
                Отмена
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={isSubmittingPayout || !payoutAmount || Number(payoutAmount) < 1000}
                className="text-xs gap-1.5"
              >
                {isSubmittingPayout ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
                Отправить заявку
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Диалог редактирования профиля партнёра */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="sm:max-w-[560px] max-h-[85vh] overflow-y-auto">
          <form onSubmit={handleSaveEdit}>
            <DialogHeader>
              <DialogTitle className="text-base flex items-center gap-2">
                <Pencil className="size-4 text-primary" />
                Редактирование профиля партнёра
              </DialogTitle>
              <DialogDescription className="text-xs">
                Контакты, реквизиты и промокод. Статус заявки и комиссия меняются только модератором в бэкофисе.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3 py-3">
              <div className="space-y-1">
                <Label className="text-xs font-medium">Название компании / имя разработчика *</Label>
                <Input
                  type="text"
                  value={editCompanyName}
                  onChange={(e) => setEditCompanyName(e.target.value)}
                  className="h-8 text-xs"
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs font-medium">Телефон *</Label>
                  <Input
                    type="tel"
                    value={editContactPhone}
                    onChange={(e) => setEditContactPhone(e.target.value)}
                    className="h-8 text-xs"
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-medium">Telegram / VK *</Label>
                  <Input
                    type="text"
                    value={editContactMessenger}
                    onChange={(e) => setEditContactMessenger(e.target.value)}
                    className="h-8 text-xs"
                    required
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-medium">Сайт / портфолио</Label>
                <Input
                  type="url"
                  value={editWebsiteUrl}
                  onChange={(e) => setEditWebsiteUrl(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-medium">Промокод (3–24 символа латиницей)</Label>
                <Input
                  type="text"
                  value={editReferralCode}
                  onChange={(e) => setEditReferralCode(e.target.value)}
                  className="h-8 text-xs font-mono"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-medium">Планируемые интеграции *</Label>
                <Textarea
                  value={editIntegrationGoals}
                  onChange={(e) => setEditIntegrationGoals(e.target.value)}
                  rows={3}
                  className="text-xs resize-none"
                  required
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-medium">ИНН для выплат</Label>
                <Input
                  type="text"
                  value={editPayoutInn}
                  onChange={(e) => setEditPayoutInn(e.target.value)}
                  className="h-8 text-xs font-mono"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs font-medium">Банк</Label>
                  <Input
                    type="text"
                    value={editBankName}
                    onChange={(e) => setEditBankName(e.target.value)}
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-medium">БИК</Label>
                  <Input
                    type="text"
                    value={editBik}
                    onChange={(e) => setEditBik(e.target.value)}
                    className="h-8 text-xs font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-medium">Счёт / карта</Label>
                  <Input
                    type="text"
                    value={editAccountNumber}
                    onChange={(e) => setEditAccountNumber(e.target.value)}
                    className="h-8 text-xs font-mono"
                  />
                </div>
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setEditOpen(false)}
                disabled={isSubmittingEdit}
                className="text-xs"
              >
                Отмена
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={isSubmittingEdit}
                className="text-xs gap-1.5"
              >
                {isSubmittingEdit ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
                Сохранить
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
