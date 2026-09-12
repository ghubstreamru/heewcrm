import React, { useState, useEffect, useCallback } from 'react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
  Blocks,
  ShieldCheck,
  ShieldAlert,
  Search,
  RefreshCw,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Archive,
  Loader2,
  FileCheck,
  Send,
  Sparkles,
  Trash2,
  Wallet,
  Clock,
} from 'lucide-react';
import { ExtensionReviewDialog } from '@/components/extensions/extension-review-dialog';

export type ExtensionsSubTab = 'catalog' | 'payouts';

export interface CatalogExtensionItem {
  id: string;
  version: string;
  name: string;
  description: string;
  isOfficial: boolean;
  reviewStatus: 'approved' | 'in_review' | 'rejected' | 'deprecated';
  isVerifiedPublisher: boolean;
  reviewedAt?: string;
  reviewNotes?: string;
  rejectionReason?: string;
  signature?: {
    algorithm?: string;
    keyId?: string;
    value?: string;
    canonicalDigest?: string;
    signedAt?: string;
  } | null;
  manifest: Record<string, unknown>;
}

export interface PartnerApplicationItem {
  id: number;
  accountId: number;
  companyName: string;
  partnerType: string;
  contactPhone: string;
  contactMessenger?: string;
  websiteUrl?: string;
  integrationGoals?: string;
  partnerEmail: string;
  accountName: string;
  payoutInn?: string;
  commissionPercent: number;
  referralCode: string;
  balanceRub: number;
  totalEarnedRub: number;
  status: 'pending_review' | 'active' | 'rejected' | 'suspended' | string;
  rejectionReason?: string;
  reviewedAt?: string;
  totalReferrals: number;
  activePayingClinics: number;
  createdAt: string;
}

export interface PayoutRequestItem {
  id: number;
  partnerId: number;
  companyName: string;
  partnerEmail: string;
  contactPhone: string;
  payoutInn: string;
  amountRub: number;
  status: 'pending' | 'approved' | 'rejected' | 'paid';
  payoutDetails: {
    bankName?: string;
    bik?: string;
    accountNumber?: string;
  };
  adminNotes?: string;
  requestedAt: string;
  processedAt?: string;
}

export function ExtensionsModerationTab() {
  const [activeSubTab, setActiveSubTab] = useState<ExtensionsSubTab>('catalog');

  // Catalog State
  const [extensions, setExtensions] = useState<CatalogExtensionItem[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  // Review Dialog State
  const [reviewDialogOpen, setReviewDialogOpen] = useState(false);
  const [selectedExtIdForReview, setSelectedExtIdForReview] = useState<string | null>(null);

  // Reject Dialog State
  const [rejectDialogOpen, setRejectDialogOpen] = useState(false);
  const [rejectionExtId, setRejectionExtId] = useState<string | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [isSubmittingReject, setIsSubmittingReject] = useState(false);

  // Action Loading states
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);

  // Partner Applications & Moderation State
  const [partnerSubTab, setPartnerSubTab] = useState<'applications' | 'payouts'>('applications');
  const [applications, setApplications] = useState<PartnerApplicationItem[]>([]);
  const [loadingApplications, setLoadingApplications] = useState(false);
  const [actionPartnerId, setActionPartnerId] = useState<number | null>(null);
  const [rejectPartnerDialogOpen, setRejectPartnerDialogOpen] = useState(false);
  const [rejectPartnerId, setRejectPartnerId] = useState<number | null>(null);
  const [partnerRejectReason, setPartnerRejectReason] = useState('');
  const [isSubmittingPartnerReject, setIsSubmittingPartnerReject] = useState(false);

  // Partner Payouts State
  const [payouts, setPayouts] = useState<PayoutRequestItem[]>([]);
  const [loadingPayouts, setLoadingPayouts] = useState(false);
  const [actionPayoutId, setActionPayoutId] = useState<number | null>(null);

  // Load Catalog
  const loadCatalog = useCallback(async () => {
    setLoadingCatalog(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'all') {
        params.set('status', statusFilter);
      }
      if (catalogSearch.trim()) {
        params.set('search', catalogSearch.trim());
      }
      const query = params.toString() ? `?${params.toString()}` : '';
      const res = await fetch(`/api/admin/extensions/catalog${query}`, {
        credentials: 'same-origin',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Не удалось загрузить каталог расширений');
      }
      const data = await res.json();
      setExtensions(Array.isArray(data.extensions) ? data.extensions : []);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Ошибка при загрузке каталога');
    } finally {
      setLoadingCatalog(false);
    }
  }, [statusFilter, catalogSearch]);

  // Load Partner Applications & Partners
  const loadApplications = useCallback(async () => {
    setLoadingApplications(true);
    try {
      const res = await fetch('/api/admin/partners/applications', {
        credentials: 'same-origin',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Не удалось загрузить список партнёров');
      }
      const data = await res.json();
      setApplications(Array.isArray(data.applications) ? data.applications : []);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Ошибка при загрузке партнёров');
    } finally {
      setLoadingApplications(false);
    }
  }, []);

  // Load Partner Payout Requests
  const loadPayouts = useCallback(async () => {
    setLoadingPayouts(true);
    try {
      const res = await fetch('/api/admin/partners/payouts', {
        credentials: 'same-origin',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Не удалось загрузить список выплат');
      }
      const data = await res.json();
      setPayouts(Array.isArray(data.payouts) ? data.payouts : []);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Ошибка при загрузке выплат');
    } finally {
      setLoadingPayouts(false);
    }
  }, []);

  useEffect(() => {
    if (activeSubTab === 'catalog') {
      void loadCatalog();
    } else if (activeSubTab === 'payouts') {
      void loadApplications();
      void loadPayouts();
    }
  }, [activeSubTab, loadCatalog, loadApplications, loadPayouts]);

  const handleApproveApplication = async (partnerId: number) => {
    setActionPartnerId(partnerId);
    try {
      const res = await fetch(`/api/admin/partners/applications/${partnerId}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ commissionPercent: 20 }),
        credentials: 'same-origin',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Ошибка одобрения заявки');
      }
      toast.success('Заявка партнёра успешно одобрена! Доступ к API и созданию приложений открыт.');
      void loadApplications();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Ошибка при одобрении');
    } finally {
      setActionPartnerId(null);
    }
  };

  const handleRejectApplication = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectPartnerId) return;
    setIsSubmittingPartnerReject(true);
    try {
      const res = await fetch(`/api/admin/partners/applications/${rejectPartnerId}/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: partnerRejectReason.trim() }),
        credentials: 'same-origin',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Ошибка отклонения заявки');
      }
      toast.success('Заявка кандидата отклонена');
      setRejectPartnerDialogOpen(false);
      setRejectPartnerId(null);
      setPartnerRejectReason('');
      void loadApplications();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Ошибка при отклонении');
    } finally {
      setIsSubmittingPartnerReject(false);
    }
  };

  const handleSuspendPartner = async (partnerId: number) => {
    if (!confirm('Заблокировать доступ данному партнёру и отозвать все его OAuth 2.0 ключи?')) return;
    setActionPartnerId(partnerId);
    try {
      const res = await fetch(`/api/admin/partners/${partnerId}/suspend`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'Заблокировано администратором платформы' }),
        credentials: 'same-origin',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Ошибка блокировки партнёра');
      }
      toast.success('Партнёр заблокирован, все связанные OAuth-ключи отозваны');
      void loadApplications();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Ошибка при блокировке');
    } finally {
      setActionPartnerId(null);
    }
  };

  const handleProcessPayout = async (payoutId: number, action: 'approve' | 'reject') => {
    setActionPayoutId(payoutId);
    try {
      const res = await fetch(`/api/admin/partners/payouts/${payoutId}/process`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          adminNotes: action === 'approve' ? 'Выплата подтверждена и перечислена' : 'Отклонено администратором',
        }),
        credentials: 'same-origin',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Ошибка при обработке заявки');
      }
      toast.success(action === 'approve' ? 'Заявка на выплату одобрена' : 'Заявка отклонена, средства возвращены на баланс');
      void loadPayouts();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Ошибка обработки');
    } finally {
      setActionPayoutId(null);
    }
  };

  // Actions on Catalog
  const handleApprove = async (ext: CatalogExtensionItem) => {
    setActionLoadingId(ext.id);
    try {
      const res = await fetch(`/api/admin/extensions/${ext.id}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version: ext.version }),
        credentials: 'same-origin',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Ошибка при одобрении пакета');
      }
      toast.success(`Пакет «${ext.name}» успешно одобрен к публикации`);
      void loadCatalog();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Ошибка при одобрении');
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleOpenRejectDialog = (ext: CatalogExtensionItem) => {
    setRejectionExtId(ext.id);
    setRejectionReason('');
    setRejectDialogOpen(true);
  };

  const handleSubmitReject = async () => {
    if (!rejectionExtId) return;
    if (!rejectionReason.trim()) {
      toast.error('Укажите причину отклонения публикации пакета');
      return;
    }
    setIsSubmittingReject(true);
    try {
      const ext = extensions.find((e) => e.id === rejectionExtId);
      const res = await fetch(`/api/admin/extensions/${rejectionExtId}/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          version: ext?.version,
          rejectionReason: rejectionReason.trim(),
        }),
        credentials: 'same-origin',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Ошибка при отклонении пакета');
      }
      toast.success(`Пакет расширения отклонён`);
      setRejectDialogOpen(false);
      void loadCatalog();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Ошибка при отклонении');
    } finally {
      setIsSubmittingReject(false);
    }
  };

  const handleDeprecate = async (ext: CatalogExtensionItem) => {
    if (!confirm(`Вы действительно хотите перевести пакет «${ext.name}» в статус устаревшего (deprecated)? Новые установки будут заблокированы.`)) {
      return;
    }
    setActionLoadingId(ext.id);
    try {
      const res = await fetch(`/api/admin/extensions/${ext.id}/deprecate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'Архивация пакета модератором' }),
        credentials: 'same-origin',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Ошибка при архивации пакета');
      }
      toast.success(`Пакет «${ext.name}» переведен в статус устаревшего`);
      void loadCatalog();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Ошибка при архивации');
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleSignRoot = async (ext: CatalogExtensionItem) => {
    setActionLoadingId(ext.id);
    try {
      const res = await fetch(`/api/admin/extensions/${ext.id}/sign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version: ext.version }),
        credentials: 'same-origin',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Ошибка при подписании пакета');
      }
      toast.success(`Пакет «${ext.name}» успешно подписан корневым ключом платформы`);
      void loadCatalog();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Ошибка при подписании');
    } finally {
      setActionLoadingId(null);
    }
  };

  const handlePurge = async (ext: CatalogExtensionItem) => {
    if (!confirm(`Полностью удалить пакет «${ext.name}» (${ext.id}) из каталога платформы? Будут удалены версии, установки в клиниках и все данные расширения (записи, секреты, OAuth, запуски). Действие необратимо.`)) {
      return;
    }
    setActionLoadingId(ext.id);
    try {
      const res = await fetch(`/api/admin/extensions/${ext.id}/purge`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: true, deleteData: true }),
        credentials: 'same-origin',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Ошибка при удалении пакета');
      }
      toast.success(`Пакет «${ext.name}» полностью удален из каталога`);
      void loadCatalog();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Ошибка при удалении');
    } finally {
      setActionLoadingId(null);
    }
  };

  const renderStatusBadge = (status: CatalogExtensionItem['reviewStatus']) => {
    switch (status) {
      case 'approved':
        return (
          <span className="inline-flex items-center gap-1 rounded bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="size-3" />
            Одобрено
          </span>
        );
      case 'in_review':
        return (
          <span className="inline-flex items-center gap-1 rounded bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-400">
            <AlertTriangle className="size-3" />
            На модерации
          </span>
        );
      case 'rejected':
        return (
          <span className="inline-flex items-center gap-1 rounded bg-destructive/10 border border-destructive/20 px-2 py-0.5 text-xs font-medium text-destructive">
            <XCircle className="size-3" />
            Отклонено
          </span>
        );
      case 'deprecated':
        return (
          <span className="inline-flex items-center gap-1 rounded bg-muted border border-border px-2 py-0.5 text-xs font-medium text-muted-foreground">
            <Archive className="size-3" />
            Архив (устарело)
          </span>
        );
      default:
        return null;
    }
  };

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Шапка раздела */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border/70 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight text-foreground">
              Платформа Расширений и Безопасность
            </h1>
            <span className="inline-flex items-center gap-1 rounded bg-primary/10 border border-primary/20 px-2 py-0.5 text-[11px] font-mono text-primary">
              <ShieldCheck className="size-3" />
              Ed25519 & Sandboxed
            </span>
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            Модерация каталога приложений: аудит, проверка в песочнице, подпись и решение по публикации
          </p>
        </div>

        {/* Переключатель вкладок */}
        <div className="flex items-center gap-1 bg-muted/60 p-1 rounded-lg border border-border/60">
          <Button
            variant={activeSubTab === 'catalog' ? 'default' : 'ghost'}
            size="sm"
            onClick={() => setActiveSubTab('catalog')}
            className="h-8 text-xs font-medium gap-1.5"
          >
            <Blocks className="size-3.5" />
            Каталог и Модерация
          </Button>

          <Button
            variant={activeSubTab === 'payouts' ? 'default' : 'ghost'}
            size="sm"
            onClick={() => setActiveSubTab('payouts')}
            className="h-8 text-xs font-medium gap-1.5"
          >
            <Wallet className="size-3.5" />
            Партнёры & Выплаты ({payouts.filter(p => p.status === 'pending').length})
          </Button>
        </div>
      </div>

      {/* ----------------- ВКЛАДКА 1: КАТАЛОГ И МОДЕРАЦИЯ ----------------- */}
      {activeSubTab === 'catalog' && (
        <div className="space-y-4">
          {/* Фильтры и поиск */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-card p-3 rounded-lg border border-border/80">
            <div className="flex items-center gap-2 flex-1 max-w-md">
              <div className="relative flex-1">
                <Search className="absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" />
                <Input
                  type="text"
                  placeholder="Поиск по ID, названию или описанию..."
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  className="pl-8 h-8 text-xs"
                />
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1 bg-muted/40 p-0.5 rounded border border-border/60 text-xs">
                {(['all', 'in_review', 'approved', 'rejected', 'deprecated'] as const).map((st) => (
                  <button
                    key={st}
                    onClick={() => setStatusFilter(st)}
                    className={cn(
                      'px-2.5 py-1 rounded text-xs transition-colors font-medium',
                      statusFilter === st
                        ? 'bg-card text-foreground shadow-xs font-semibold'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {st === 'all' && 'Все'}
                    {st === 'in_review' && 'На ревью'}
                    {st === 'approved' && 'Одобрено'}
                    {st === 'rejected' && 'Отклонено'}
                    {st === 'deprecated' && 'В архиве'}
                  </button>
                ))}
              </div>

              <Button
                variant="outline"
                size="sm"
                onClick={() => void loadCatalog()}
                disabled={loadingCatalog}
                className="h-8 text-xs gap-1"
              >
                <RefreshCw className={cn('size-3.5', loadingCatalog && 'animate-spin')} />
                Обновить
              </Button>
            </div>
          </div>

          {/* Таблица пакетов */}
          <div className="rounded-lg border border-border bg-card overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/30">
                  <TableHead className="text-xs font-medium">Пакет расширения</TableHead>
                  <TableHead className="text-xs font-medium w-28">Версия</TableHead>
                  <TableHead className="text-xs font-medium w-36">Статус модерации</TableHead>
                  <TableHead className="text-xs font-medium w-44">Цифровая подпись</TableHead>
                  <TableHead className="text-xs font-medium text-right w-64">Действия модератора</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loadingCatalog ? (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center py-10 text-muted-foreground text-xs">
                      <Loader2 className="size-5 animate-spin mx-auto mb-2 text-primary" />
                      Загрузка каталога расширений...
                    </TableCell>
                  </TableRow>
                ) : extensions.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center py-10 text-muted-foreground text-xs">
                      Пакеты расширений по заданным критериям не найдены.
                    </TableCell>
                  </TableRow>
                ) : (
                  extensions.map((ext) => {
                    const isActionBusy = actionLoadingId === ext.id;
                    const hasSig = Boolean(ext.signature?.value);

                    return (
                      <TableRow key={ext.id} className="hover:bg-muted/20">
                        <TableCell>
                          <div className="flex items-start gap-2.5">
                            <div className="size-8 rounded bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0 mt-0.5">
                              <Blocks className="size-4 text-primary" />
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="font-semibold text-xs text-foreground truncate">
                                  {ext.name}
                                </span>
                                {ext.isOfficial && (
                                  <span className="inline-flex items-center px-1.5 py-0.2 rounded bg-primary/15 text-[10px] font-medium text-primary">
                                    Official
                                  </span>
                                )}
                                {ext.isVerifiedPublisher && (
                                  <span className="inline-flex items-center px-1.5 py-0.2 rounded bg-emerald-500/15 text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                                    Verified
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] font-mono text-muted-foreground truncate">{ext.id}</p>
                              {ext.description && (
                                <p className="text-xs text-muted-foreground line-clamp-1 mt-0.5">
                                  {ext.description}
                                </p>
                              )}
                              {ext.rejectionReason && ext.reviewStatus === 'rejected' && (
                                <div className="mt-1 p-1.5 rounded bg-destructive/10 border border-destructive/20 text-[11px] text-destructive">
                                  <span className="font-semibold">Причина отклонения:</span> {ext.rejectionReason}
                                </div>
                              )}
                            </div>
                          </div>
                        </TableCell>

                        <TableCell>
                          <span className="inline-flex items-center px-2 py-0.5 rounded bg-muted font-mono text-xs font-medium text-foreground">
                            v{ext.version}
                          </span>
                        </TableCell>

                        <TableCell>{renderStatusBadge(ext.reviewStatus)}</TableCell>

                        <TableCell>
                          {hasSig ? (
                            <div className="space-y-0.5">
                              <span className="inline-flex items-center gap-1 rounded bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 text-[11px] font-mono font-medium text-emerald-700 dark:text-emerald-400">
                                <ShieldCheck className="size-3" />
                                Ed25519 OK
                              </span>
                              <p className="text-[10px] font-mono text-muted-foreground truncate">
                                Key: {ext.signature?.keyId || 'root'}
                              </p>
                            </div>
                          ) : (
                            <div className="space-y-0.5">
                              <span className="inline-flex items-center gap-1 rounded bg-destructive/10 border border-destructive/20 px-2 py-0.5 text-[11px] font-mono font-medium text-destructive">
                                <ShieldAlert className="size-3" />
                                Без подписи
                              </span>
                            </div>
                          )}
                        </TableCell>

                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {/* Кнопка Аудита прав */}
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setSelectedExtIdForReview(ext.id);
                                setReviewDialogOpen(true);
                              }}
                              className="h-7 text-xs px-2 gap-1"
                              title="Инспекция полномочий, манифеста и подписи"
                            >
                              <FileCheck className="size-3 text-primary" />
                              Аудит
                            </Button>

                            {/* Кнопка Одобрить */}
                            {ext.reviewStatus !== 'approved' && (
                              <Button
                                variant="default"
                                size="sm"
                                onClick={() => void handleApprove(ext)}
                                disabled={isActionBusy}
                                className="h-7 text-xs px-2 gap-1 bg-emerald-600 hover:bg-emerald-700 text-white"
                                title="Одобрить публикацию расширения в каталоге"
                              >
                                {isActionBusy ? (
                                  <Loader2 className="size-3 animate-spin" />
                                ) : (
                                  <CheckCircle2 className="size-3" />
                                )}
                                Одобрить
                              </Button>
                            )}

                            {/* Кнопка Отклонить */}
                            {ext.reviewStatus !== 'rejected' && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => handleOpenRejectDialog(ext)}
                                disabled={isActionBusy}
                                className="h-7 text-xs px-2 gap-1 text-destructive hover:bg-destructive/10 border-destructive/30"
                                title="Отклонить версию пакета с указанием причины"
                              >
                                <XCircle className="size-3" />
                                Отклонить
                              </Button>
                            )}

                            {/* Кнопка Подписать Корневым Ключом */}
                            {!hasSig && (
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => void handleSignRoot(ext)}
                                disabled={isActionBusy}
                                className="h-7 text-xs px-2 gap-1"
                                title="Подписать манифест официальным корневым ключом Heew"
                              >
                                <Sparkles className="size-3 text-amber-500" />
                                Подписать
                              </Button>
                            )}

                            {/* Кнопка Архивации */}
                            {ext.reviewStatus !== 'deprecated' && (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => void handleDeprecate(ext)}
                                disabled={isActionBusy}
                                className="h-7 size-7 p-0 text-muted-foreground hover:text-foreground"
                                title="Перевести в архив (deprecated)"
                              >
                                <Archive className="size-3" />
                              </Button>
                            )}

                            {/* Кнопка полного удаления (только super_admin) */}
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => void handlePurge(ext)}
                              disabled={isActionBusy}
                              className="h-7 size-7 p-0 text-destructive hover:bg-destructive/10"
                              title="Полностью удалить пакет и все его данные (только суперадминистратор, необратимо)"
                            >
                              <Trash2 className="size-3" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      {/* ----------------- ВКЛАДКА 2: ПАРТНЁРЫ & ВЫПЛАТЫ ----------------- */}
      {activeSubTab === 'payouts' && (
        <div className="space-y-4">
          {/* Переключатель: Заявки партнёров / Заявки на выплаты */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-card p-3 rounded-lg border border-border/80">
            <div className="flex items-center gap-1 bg-muted/60 p-1 rounded-lg border border-border/60">
              <Button
                variant={partnerSubTab === 'applications' ? 'default' : 'ghost'}
                size="sm"
                onClick={() => setPartnerSubTab('applications')}
                className="h-7 text-xs font-medium gap-1.5"
              >
                <ShieldCheck className="size-3.5" />
                Партнёры & Заявки ({applications.filter(a => a.status === 'pending_review').length} новых)
              </Button>

              <Button
                variant={partnerSubTab === 'payouts' ? 'default' : 'ghost'}
                size="sm"
                onClick={() => setPartnerSubTab('payouts')}
                className="h-7 text-xs font-medium gap-1.5"
              >
                <Wallet className="size-3.5" />
                Заявки на выплату ({payouts.filter(p => p.status === 'pending').length})
              </Button>
            </div>

            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void loadApplications();
                void loadPayouts();
              }}
              disabled={loadingApplications || loadingPayouts}
              className="h-8 text-xs gap-1"
            >
              <RefreshCw className={cn('size-3.5', (loadingApplications || loadingPayouts) && 'animate-spin')} />
              Обновить
            </Button>
          </div>

          {/* ПОДВКЛАДКА А: ЗАЯВКИ И ПАРТНЁРЫ */}
          {partnerSubTab === 'applications' && (
            <div className="rounded-lg border border-border bg-card overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/30">
                    <TableHead className="text-xs font-medium">Компания / Контакты</TableHead>
                    <TableHead className="text-xs font-medium">Портфолио и цели интеграции</TableHead>
                    <TableHead className="text-xs font-medium w-28">Статус</TableHead>
                    <TableHead className="text-xs font-medium w-28">Рефералы</TableHead>
                    <TableHead className="text-xs font-medium w-32">Дата заявки</TableHead>
                    <TableHead className="text-xs font-medium text-right w-48">Модерация</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loadingApplications ? (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center py-10 text-muted-foreground text-xs">
                        <Loader2 className="size-5 animate-spin mx-auto mb-2 text-primary" />
                        Загрузка списка партнёров и кандидатов...
                      </TableCell>
                    </TableRow>
                  ) : applications.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center py-10 text-muted-foreground text-xs">
                        Заявок на участие в партнёрской программе пока нет.
                      </TableCell>
                    </TableRow>
                  ) : (
                    applications.map((app) => {
                      const isBusy = actionPartnerId === app.id;
                      return (
                        <TableRow key={app.id} className="hover:bg-muted/20">
                          <TableCell>
                            <div>
                              <p className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                                {app.companyName}
                                <span className="text-[10px] font-mono text-muted-foreground">({app.referralCode})</span>
                              </p>
                              <p className="text-[11px] text-muted-foreground">{app.partnerEmail}</p>
                              <div className="flex items-center gap-2 mt-0.5 text-[10px] font-mono text-muted-foreground">
                                <span>{app.contactPhone}</span>
                                {app.contactMessenger && (
                                  <span className="text-primary font-semibold">{app.contactMessenger}</span>
                                )}
                              </div>
                            </div>
                          </TableCell>

                          <TableCell>
                            <div className="space-y-1 max-w-sm">
                              {app.websiteUrl ? (
                                <a
                                  href={app.websiteUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-xs text-primary hover:underline font-medium block truncate"
                                >
                                  {app.websiteUrl}
                                </a>
                              ) : (
                                <span className="text-[11px] text-muted-foreground">Сайт не указан</span>
                              )}
                              {app.integrationGoals ? (
                                <p className="text-[11px] text-muted-foreground line-clamp-2 bg-muted/40 p-1.5 rounded">
                                  {app.integrationGoals}
                                </p>
                              ) : (
                                <span className="text-[10px] text-muted-foreground italic">Цели интеграции не заполнены</span>
                              )}
                              {app.rejectionReason && app.status === 'rejected' && (
                                <p className="text-[10px] text-destructive bg-destructive/10 p-1 rounded">
                                  Причина отказа: {app.rejectionReason}
                                </p>
                              )}
                            </div>
                          </TableCell>

                          <TableCell>
                            {app.status === 'pending_review' && (
                              <span className="inline-flex items-center gap-1 rounded bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-400">
                                <Clock className="size-3" />
                                На проверке
                              </span>
                            )}
                            {app.status === 'active' && (
                              <span className="inline-flex items-center gap-1 rounded bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                                <CheckCircle2 className="size-3" />
                                Одобрен ({app.commissionPercent}%)
                              </span>
                            )}
                            {app.status === 'rejected' && (
                              <span className="inline-flex items-center gap-1 rounded bg-destructive/10 border border-destructive/20 px-2 py-0.5 text-xs font-medium text-destructive">
                                <XCircle className="size-3" />
                                Отклонен
                              </span>
                            )}
                            {app.status === 'suspended' && (
                              <span className="inline-flex items-center gap-1 rounded bg-destructive/20 border border-destructive/30 px-2 py-0.5 text-xs font-medium text-destructive">
                                <ShieldAlert className="size-3" />
                                Заблокирован
                              </span>
                            )}
                          </TableCell>

                          <TableCell className="text-xs text-foreground font-mono">
                            <div>
                              <span>{app.totalReferrals} клиник</span>
                              <p className="text-[10px] text-emerald-600 font-sans">{app.activePayingClinics} платят</p>
                            </div>
                          </TableCell>

                          <TableCell className="text-xs text-muted-foreground font-mono">
                            {app.createdAt ? new Date(app.createdAt).toLocaleDateString('ru-RU') : '—'}
                          </TableCell>

                          <TableCell className="text-right">
                            {app.status === 'pending_review' && (
                              <div className="flex items-center justify-end gap-1.5">
                                <Button
                                  size="sm"
                                  onClick={() => void handleApproveApplication(app.id)}
                                  disabled={isBusy}
                                  className="h-7 text-xs px-2.5 bg-emerald-600 hover:bg-emerald-700 text-white"
                                >
                                  {isBusy ? <Loader2 className="size-3 animate-spin" /> : <CheckCircle2 className="size-3 mr-1" />}
                                  Одобрить
                                </Button>

                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => {
                                    setRejectPartnerId(app.id);
                                    setPartnerRejectReason('');
                                    setRejectPartnerDialogOpen(true);
                                  }}
                                  disabled={isBusy}
                                  className="h-7 text-xs px-2 text-destructive border-destructive/30 hover:bg-destructive/10"
                                >
                                  Отклонить
                                </Button>
                              </div>
                            )}

                            {app.status === 'active' && (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => void handleSuspendPartner(app.id)}
                                disabled={isBusy}
                                className="h-7 text-xs px-2 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                              >
                                Заблокировать
                              </Button>
                            )}

                            {app.status === 'rejected' && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => void handleApproveApplication(app.id)}
                                disabled={isBusy}
                                className="h-7 text-xs px-2 text-emerald-600 border-emerald-500/30"
                              >
                                Одобрить повторно
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>
          )}

          {/* ПОДВКЛАДКА Б: ВЫПЛАТЫ ВОЗНАГРАЖДЕНИЙ */}
          {partnerSubTab === 'payouts' && (
            <div className="rounded-lg border border-border bg-card overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/30">
                    <TableHead className="text-xs font-medium">Партнёр / Разработчик</TableHead>
                    <TableHead className="text-xs font-medium w-32">Сумма</TableHead>
                    <TableHead className="text-xs font-medium">Реквизиты для выплаты</TableHead>
                    <TableHead className="text-xs font-medium w-36">Статус заявки</TableHead>
                    <TableHead className="text-xs font-medium w-36">Дата запроса</TableHead>
                    <TableHead className="text-xs font-medium text-right w-44">Действия</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loadingPayouts ? (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center py-10 text-muted-foreground text-xs">
                        <Loader2 className="size-5 animate-spin mx-auto mb-2 text-primary" />
                        Загрузка заявок на выплату...
                      </TableCell>
                    </TableRow>
                  ) : payouts.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center py-10 text-muted-foreground text-xs">
                        Заявок на вывод средств пока нет.
                      </TableCell>
                    </TableRow>
                  ) : (
                    payouts.map((p) => {
                      const isBusy = actionPayoutId === p.id;
                      return (
                        <TableRow key={p.id} className="hover:bg-muted/20">
                          <TableCell>
                            <div>
                              <p className="text-xs font-semibold text-foreground">{p.companyName}</p>
                              <p className="text-[11px] text-muted-foreground">{p.partnerEmail}</p>
                              {p.contactPhone && (
                                <p className="text-[10px] text-muted-foreground font-mono">{p.contactPhone}</p>
                              )}
                            </div>
                          </TableCell>

                          <TableCell className="font-bold text-xs text-foreground">
                            {p.amountRub.toLocaleString('ru-RU')} ₽
                          </TableCell>

                          <TableCell className="text-xs text-muted-foreground font-mono">
                            <div className="space-y-0.5">
                              <p className="text-foreground font-sans font-medium">{p.payoutDetails.bankName || 'Банк не указан'}</p>
                              <p className="text-[11px]">БИК: {p.payoutDetails.bik || '—'}</p>
                              <p className="text-[11px]">Счёт: {p.payoutDetails.accountNumber || '—'}</p>
                            </div>
                          </TableCell>

                          <TableCell>
                            {p.status === 'pending' && (
                              <span className="inline-flex items-center gap-1 rounded bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-400">
                                <Clock className="size-3" />
                                Ожидает выплаты
                              </span>
                            )}
                            {p.status === 'paid' && (
                              <span className="inline-flex items-center gap-1 rounded bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                                <CheckCircle2 className="size-3" />
                                Выплачено
                              </span>
                            )}
                            {p.status === 'rejected' && (
                              <span className="inline-flex items-center gap-1 rounded bg-destructive/10 border border-destructive/20 px-2 py-0.5 text-xs font-medium text-destructive">
                                <XCircle className="size-3" />
                                Отклонено
                              </span>
                            )}
                          </TableCell>

                          <TableCell className="text-xs text-muted-foreground font-mono">
                            {p.requestedAt ? new Date(p.requestedAt).toLocaleDateString('ru-RU') : '—'}
                          </TableCell>

                          <TableCell className="text-right">
                            {p.status === 'pending' && (
                              <div className="flex items-center justify-end gap-1.5">
                                <Button
                                  size="sm"
                                  onClick={() => void handleProcessPayout(p.id, 'approve')}
                                  disabled={isBusy}
                                  className="h-7 text-xs px-2 bg-emerald-600 hover:bg-emerald-700 text-white"
                                >
                                  {isBusy ? <Loader2 className="size-3 animate-spin" /> : <CheckCircle2 className="size-3 mr-1" />}
                                  Одобрить
                                </Button>

                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => void handleProcessPayout(p.id, 'reject')}
                                  disabled={isBusy}
                                  className="h-7 text-xs px-2 text-destructive border-destructive/30 hover:bg-destructive/10"
                                >
                                  Отклонить
                                </Button>
                              </div>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      )}

      {/* Диалог Отклонения публикации */}
      <Dialog open={rejectDialogOpen} onOpenChange={setRejectDialogOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle className="text-base flex items-center gap-2">
              <XCircle className="size-4 text-destructive" />
              Отклонить публикацию пакета
            </DialogTitle>
            <DialogDescription className="text-xs">
              Укажите подробную причину отклонения. Автор пакета увидит это пояснение в кабинете разработчика и сможет устранить замечания.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs font-medium">Причина отклонения / Замечания безопасности</Label>
              <Textarea
                placeholder="Например: Обнаружен запрос избыточных прав 'clients.manage' без функционального обоснования в манифесте..."
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                rows={4}
                className="text-xs resize-none"
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setRejectDialogOpen(false)}
              disabled={isSubmittingReject}
              className="text-xs"
            >
              Отмена
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => void handleSubmitReject()}
              disabled={isSubmittingReject || !rejectionReason.trim()}
              className="text-xs gap-1"
            >
              {isSubmittingReject ? (
                <Loader2 className="size-3 animate-spin" />
              ) : (
                <Send className="size-3" />
              )}
              Отклонить публикацию
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Диалог детального аудита прав */}
      {selectedExtIdForReview && (
        <ExtensionReviewDialog
          extensionId={selectedExtIdForReview}
          open={reviewDialogOpen}
          onOpenChange={(open) => {
            setReviewDialogOpen(open);
            if (!open) setSelectedExtIdForReview(null);
          }}
          manifest={extensions.find((e) => e.id === selectedExtIdForReview)?.manifest}
          version={extensions.find((e) => e.id === selectedExtIdForReview)?.version}
          onActionCompleted={() => void loadCatalog()}
        />
      )}

      {/* Диалог Отклонения заявки партнёра */}
      <Dialog open={rejectPartnerDialogOpen} onOpenChange={setRejectPartnerDialogOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <form onSubmit={handleRejectApplication}>
            <DialogHeader>
              <DialogTitle className="text-base flex items-center gap-2">
                <XCircle className="size-4 text-destructive" />
                Отклонить заявку партнёра
              </DialogTitle>
              <DialogDescription className="text-xs">
                Укажите причину отклонения заявки. Кандидат увидит её в своём кабинете и сможет исправить реквизиты.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3 py-2">
              <div className="space-y-1.5">
                <Label className="text-xs font-medium">Причина отказа / Замечания безопасности *</Label>
                <Textarea
                  placeholder="Например: Не указан официальный сайт компании, либо планируемый функционал не соответствует правилам платформы..."
                  value={partnerRejectReason}
                  onChange={(e) => setPartnerRejectReason(e.target.value)}
                  rows={4}
                  className="text-xs resize-none"
                  required
                />
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setRejectPartnerDialogOpen(false)}
                disabled={isSubmittingPartnerReject}
                className="text-xs"
              >
                Отмена
              </Button>
              <Button
                type="submit"
                variant="destructive"
                size="sm"
                disabled={isSubmittingPartnerReject || !partnerRejectReason.trim()}
                className="text-xs gap-1"
              >
                {isSubmittingPartnerReject ? (
                  <Loader2 className="size-3 animate-spin" />
                ) : (
                  <Send className="size-3" />
                )}
                Подтвердить отказ
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
