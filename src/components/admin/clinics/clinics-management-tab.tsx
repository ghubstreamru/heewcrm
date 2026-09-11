import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
  Building2,
  Plus,
  Search,
  RefreshCw,
  Eye,
  Flag,
  Info,
  GitBranch,
  Users,
  MapPin,
} from 'lucide-react';
import { ClinicFeatureFlagsDialog } from './clinic-feature-flags-dialog';
import { ClinicDetailPage } from './clinic-detail-page';

export interface ClinicItem {
  id: number;
  subdomain: string;
  name: string;
  city: string;
  address: string;
  created_at: string;
  branchesCount: number;
  staffCount: number;
  clientsCount: number;
  appointmentsCount: number;
  aiBalance: number;
  planCode?: string;
  planName?: string;
  subscriptionStatus?: string;
  daysRemaining?: number;
  isPastDue?: boolean;
  owner: {
    id: number;
    username: string;
    name: string;
    email: string;
    phone?: string;
    is_banned: number;
  } | null;
}

interface ClinicsManagementTabProps {
  onImpersonate: (membershipId: number) => void;
  isCreateOpen?: boolean;
  onCloseCreate?: () => void;
}

export const ClinicsManagementTab: React.FC<ClinicsManagementTabProps> = ({
  onImpersonate,
  isCreateOpen,
  onCloseCreate,
}) => {
  const [clinics, setClinics] = useState<ClinicItem[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  // Диалоги
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [selectedFlagsClinic, setSelectedFlagsClinic] = useState<ClinicItem | null>(null);
  const [selectedDetailClinicId, setSelectedDetailClinicId] = useState<number | null>(null);

  // Форма создания клиники
  const [createForm, setCreateForm] = useState({
    name: '',
    subdomain: '',
    city: '',
    address: '',
    ownerName: '',
    ownerEmail: '',
    ownerPassword: '',
  });
  const [isCreating, setIsCreating] = useState(false);

  useEffect(() => {
    if (isCreateOpen) {
      setIsCreateDialogOpen(true);
    }
  }, [isCreateOpen]);

  const handleCloseCreateDialog = (open: boolean) => {
    setIsCreateDialogOpen(open);
    if (!open && onCloseCreate) {
      onCloseCreate();
    }
  };

  const fetchClinics = async () => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      const res = await fetch(`/api/admin/clinics?${params.toString()}`, {
        credentials: 'same-origin',
      });
      if (res.ok) {
        const data = await res.json();
        setClinics(data.items || []);
        setTotal(data.total || 0);
      } else {
        toast.error('Не удалось загрузить реестр клиник');
      }
    } catch {
      toast.error('Ошибка сети при загрузке клиник');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchClinics();
    }, 200);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  // Автоматическое открытие карточки клиники при переходе по прямой ссылке (id в URL)
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const clinicIdFromUrl = params.get('id');
      if (clinicIdFromUrl) {
        const num = Number(clinicIdFromUrl);
        if (!isNaN(num) && num > 0) {
          setSelectedDetailClinicId(num);
        }
      }
    }
  }, []);

  const handleCreateClinic = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createForm.name || !createForm.subdomain || !createForm.ownerEmail || !createForm.ownerName) {
      toast.error('Заполните все обязательные поля');
      return;
    }
    if (createForm.ownerPassword.length < 8) {
      toast.error('Пароль владельца должен содержать не менее 8 символов');
      return;
    }

    setIsCreating(true);
    try {
      const res = await fetch('/api/admin/clinics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(createForm),
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(`Клиника "${createForm.name}" успешно создана!`);
        setIsCreateDialogOpen(false);
        setCreateForm({
          name: '',
          subdomain: '',
          city: '',
          address: '',
          ownerName: '',
          ownerEmail: '',
          ownerPassword: '',
        });
        fetchClinics();
      } else {
        toast.error(data.error || 'Ошибка при создании клиники');
      }
    } catch {
      toast.error('Ошибка сети при создании клиники');
    } finally {
      setIsCreating(false);
    }
  };

  // Если выбрана клиника для детального просмотра, отображаем полноценную страницу клиники
  if (selectedDetailClinicId) {
    return (
      <ClinicDetailPage
        clinicId={selectedDetailClinicId}
        onBack={() => {
          setSelectedDetailClinicId(null);
          if (typeof window !== 'undefined') {
            const url = new URL(window.location.href);
            url.searchParams.delete('id');
            window.history.pushState({}, '', url.toString());
          }
        }}
        onImpersonate={onImpersonate}
      />
    );
  }

  return (
    <div className="space-y-4 animate-fade-in">
      {/* Компактный Command Bar раздела */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-card p-3 rounded border border-border/80">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
          <div className="relative w-full sm:w-72">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              placeholder="Поиск по названию или поддомену..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8 bg-background h-8 text-xs rounded border-border/70"
            />
          </div>

          <div className="flex items-center gap-1.5 text-xs text-muted-foreground font-mono px-2 py-1 rounded bg-muted/40">
            <span>Всего:</span>
            <strong className="text-foreground">{total}</strong>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="outline"
            size="sm"
            onClick={fetchClinics}
            disabled={isLoading}
            className="h-8 text-xs gap-1.5 rounded border-border/70"
          >
            <RefreshCw className={`h-3 w-3 ${isLoading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Обновить</span>
          </Button>

          <Button
            onClick={() => setIsCreateDialogOpen(true)}
            size="sm"
            className="bg-primary hover:bg-primary/95 text-primary-foreground font-semibold shadow-xs flex items-center gap-1.5 h-8 rounded text-xs px-3"
          >
            <Plus className="h-3.5 w-3.5" />
            Создать клинику
          </Button>
        </div>
      </div>

      {/* Таблица клиник (High-Density) */}
      <div className="rounded border border-border/80 bg-card overflow-hidden">
        {isLoading ? (
          <div className="flex justify-center items-center py-16">
            <RefreshCw className="h-6 w-6 animate-spin text-primary opacity-60" />
          </div>
        ) : clinics.length === 0 ? (
          <div className="text-center py-12 text-xs text-muted-foreground">
            {search ? 'Клиники по вашему запросу не найдены' : 'Клиники отсутствуют'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader className="bg-muted/30 border-b border-border/70">
                <TableRow className="hover:bg-transparent">
                  <TableHead className="font-semibold text-xs py-2.5 text-muted-foreground uppercase tracking-wider">Клиника / Поддомен</TableHead>
                  <TableHead className="font-semibold text-xs py-2.5 text-muted-foreground uppercase tracking-wider">Владелец</TableHead>
                  <TableHead className="font-semibold text-xs py-2.5 text-muted-foreground uppercase tracking-wider">Тариф & Подписка</TableHead>
                  <TableHead className="font-semibold text-xs py-2.5 text-muted-foreground uppercase tracking-wider">Филиалы</TableHead>
                  <TableHead className="font-semibold text-xs py-2.5 text-muted-foreground uppercase tracking-wider">Сотрудники</TableHead>
                  <TableHead className="font-semibold text-xs py-2.5 text-muted-foreground uppercase tracking-wider">Приемы</TableHead>
                  <TableHead className="font-semibold text-xs py-2.5 text-muted-foreground uppercase tracking-wider">AI Баланс</TableHead>
                  <TableHead className="font-semibold text-xs py-2.5 text-right text-muted-foreground uppercase tracking-wider">Действия</TableHead>
                </TableRow>
              </TableHeader>
                <TableBody>
                  {clinics.map((c) => (
                    <TableRow key={c.id} className="hover:bg-muted/40 transition-colors">
                      <TableCell className="py-3.5">
                        <div className="space-y-0.5">
                          <p className="font-bold text-foreground text-sm">{c.name}</p>
                          <div className="flex items-center gap-1.5">
                            <code className="text-xs font-mono font-bold bg-primary/10 text-primary px-1.5 py-0.2 rounded">
                              {c.subdomain}
                            </code>
                            {c.city && (
                              <span className="text-[11px] text-muted-foreground flex items-center gap-0.5">
                                <MapPin className="h-3 w-3" /> {c.city}
                              </span>
                            )}
                          </div>
                        </div>
                      </TableCell>

                      <TableCell className="py-3.5">
                        {c.owner ? (
                          <div className="space-y-0.5 text-xs">
                            <p className="font-semibold text-foreground">{c.owner.name}</p>
                            <p className="text-muted-foreground font-mono text-[11px]">{c.owner.email}</p>
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground italic">Не назначен</span>
                        )}
                      </TableCell>

                      <TableCell className="py-3.5">
                        <div className="space-y-1">
                          <span className="inline-flex items-center text-xs font-bold px-2 py-0.5 rounded bg-primary/10 text-primary border border-primary/20">
                            {c.planName || 'Старт'}
                          </span>
                          <div>
                            {c.isPastDue ? (
                              <span className="text-[11px] font-bold text-destructive">
                                Просрочка ({c.daysRemaining ?? 0} дн.)
                              </span>
                            ) : c.subscriptionStatus === 'active' ? (
                              <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                                Активна ({c.daysRemaining ?? 0} дн.)
                              </span>
                            ) : c.subscriptionStatus === 'trialing' ? (
                              <span className="text-[11px] font-medium text-blue-600 dark:text-blue-400">
                                Триал ({c.daysRemaining ?? 0} дн.)
                              </span>
                            ) : (
                              <span className="text-[11px] font-medium text-muted-foreground">
                                Отменена
                              </span>
                            )}
                          </div>
                        </div>
                      </TableCell>

                      <TableCell className="py-3.5">
                        <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-md bg-muted">
                          <GitBranch className="h-3 w-3 text-muted-foreground" />
                          {c.branchesCount || 1}
                        </span>
                      </TableCell>

                      <TableCell className="py-3.5">
                        <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-md bg-muted">
                          <Users className="h-3 w-3 text-muted-foreground" />
                          {c.staffCount}
                        </span>
                      </TableCell>

                      <TableCell className="py-3.5 text-xs font-bold text-foreground">
                        {c.appointmentsCount}
                      </TableCell>

                      <TableCell className="py-3.5">
                        <span className="text-xs font-mono font-semibold text-primary">
                          {c.aiBalance.toLocaleString()} cr.
                        </span>
                      </TableCell>

                      <TableCell className="text-right space-x-1.5 whitespace-nowrap py-3.5">
                        {/* 1-click Impersonate owner */}
                        {c.owner && c.owner.is_banned !== 1 && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => onImpersonate(c.owner!.id)}
                            className="h-8 border-primary/30 text-primary hover:bg-primary/10 font-semibold gap-1 inline-flex items-center active:scale-95"
                            title="Войти в клинику от имени владельца"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            Войти
                          </Button>
                        )}

                        {/* Feature Flags */}
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setSelectedFlagsClinic(c)}
                          className="h-8 font-semibold gap-1 inline-flex items-center active:scale-95"
                          title="Управление Feature Flags"
                        >
                          <Flag className="h-3.5 w-3.5 text-amber-600" />
                          Флаги
                        </Button>

                        {/* Clinic details */}
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setSelectedDetailClinicId(c.id)}
                          className="h-8 font-semibold gap-1 inline-flex items-center active:scale-95"
                          title="Подробная информация о клинике"
                        >
                          <Info className="h-3.5 w-3.5" />
                          Инфо
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>

      {/* Диалог создания клиники */}
      <Dialog open={isCreateDialogOpen} onOpenChange={handleCloseCreateDialog}>
        <DialogContent className="sm:max-w-[500px]">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold flex items-center gap-2">
              <Building2 className="h-5 w-5 text-primary" />
              Создание новой клиники
            </DialogTitle>
            <DialogDescription className="text-xs">
              Заполните данные клиники и аккаунта владельца. Системные метаданные и макеты будут установлены автоматически.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateClinic} className="space-y-4 py-2">
            <div className="space-y-3">
              <div className="space-y-1">
                <Label htmlFor="c_name" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Название клиники *
                </Label>
                <Input
                  id="c_name"
                  value={createForm.name}
                  onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
                  placeholder="Ветклиника «Айболит»"
                  className="rounded-lg h-9"
                  required
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="c_subdomain" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Поддомен (subdomain) *
                </Label>
                <Input
                  id="c_subdomain"
                  value={createForm.subdomain}
                  onChange={(e) =>
                    setCreateForm({
                      ...createForm,
                      subdomain: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''),
                    })
                  }
                  placeholder="aybolit"
                  className="rounded-lg h-9 font-mono text-sm"
                  required
                />
                <p className="text-[10px] text-muted-foreground">
                  Адрес будет доступен как: {createForm.subdomain || 'myclinic'}.heew.com
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label htmlFor="c_city" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Город
                  </Label>
                  <Input
                    id="c_city"
                    value={createForm.city}
                    onChange={(e) => setCreateForm({ ...createForm, city: e.target.value })}
                    placeholder="Москва"
                    className="rounded-lg h-9"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="c_address" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Адрес
                  </Label>
                  <Input
                    id="c_address"
                    value={createForm.address}
                    onChange={(e) => setCreateForm({ ...createForm, address: e.target.value })}
                    placeholder="ул. Ленина, 10"
                    className="rounded-lg h-9"
                  />
                </div>
              </div>

              <div className="border-t pt-3 space-y-2">
                <p className="text-xs font-bold text-foreground">Данные владельца (Главный врач / Управляющий)</p>
                <div className="space-y-2">
                  <Input
                    value={createForm.ownerName}
                    onChange={(e) => setCreateForm({ ...createForm, ownerName: e.target.value })}
                    placeholder="ФИО владельца (напр. Иван Иванов)"
                    className="rounded-lg h-9 text-xs"
                    required
                  />
                  <Input
                    type="email"
                    value={createForm.ownerEmail}
                    onChange={(e) => setCreateForm({ ...createForm, ownerEmail: e.target.value })}
                    placeholder="Email владельца (логин для входа)"
                    className="rounded-lg h-9 text-xs"
                    required
                  />
                  <Input
                    type="password"
                    value={createForm.ownerPassword}
                    onChange={(e) => setCreateForm({ ...createForm, ownerPassword: e.target.value })}
                    placeholder="Пароль владельца (мин. 8 символов)"
                    className="rounded-lg h-9 text-xs"
                    required
                  />
                </div>
              </div>
            </div>

            <DialogFooter className="gap-2 sm:gap-0 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => handleCloseCreateDialog(false)}
                disabled={isCreating}
                className="rounded-lg h-9 text-xs font-semibold"
              >
                Отмена
              </Button>
              <Button
                type="submit"
                disabled={isCreating}
                className="bg-primary text-primary-foreground rounded-lg h-9 text-xs font-bold"
              >
                {isCreating ? 'Создание...' : 'Создать клинику'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Диалог Feature Flags */}
      <ClinicFeatureFlagsDialog
        clinic={selectedFlagsClinic}
        open={!!selectedFlagsClinic}
        onOpenChange={(open) => !open && setSelectedFlagsClinic(null)}
      />

    </div>
  );
};
