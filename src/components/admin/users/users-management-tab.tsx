import React, { useEffect, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
  Users,
  Plus,
  Search,
  RefreshCw,
  Eye,
  Edit,
  UserMinus,
  UserCheck,
  Trash2,
} from 'lucide-react';
import { useAuth } from '@/context/auth-context';

export interface UserRecord {
  id: number;
  account_id?: number;
  username: string;
  subdomain?: string;
  clinic_name?: string;
  role: 'super_admin' | 'tech_support_l1' | 'tech_support_l2' | 'tech_support_l3' | 'clinic_owner' | 'doctor' | 'client';
  name: string;
  email?: string;
  phone?: string;
  is_banned: number;
  is_sandbox?: number;
  sandbox_clinic_id?: number;
  sandbox_subdomain?: string;
  created_at: string;
}

interface UsersManagementTabProps {
  onImpersonate: (userId: number) => void;
  isCreateOpen?: boolean;
  onCloseCreate?: () => void;
}

export const UsersManagementTab: React.FC<UsersManagementTabProps> = ({
  onImpersonate,
  isCreateOpen,
  onCloseCreate,
}) => {
  const { user: currentAdmin, isSuperAdmin } = useAuth();
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'super_admin' | 'support' | 'clinic_owner' | 'doctor' | 'client'>('all');

  // Диалоги
  const [isUserDialogOpen, setIsUserDialogOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserRecord | null>(null);
  const [userForm, setUserForm] = useState({
    username: '',
    subdomain: '',
    password: '',
    name: '',
    email: '',
    role: 'tech_support_l1' as UserRecord['role'],
  });
  const [isSaving, setIsSaving] = useState(false);
  const [isSandboxActionLoading, setIsSandboxActionLoading] = useState<number | null>(null);

  useEffect(() => {
    if (isCreateOpen) {
      handleOpenCreateDialog();
    }
  }, [isCreateOpen]);

  const fetchUsers = async () => {
    setIsLoading(true);
    try {
      const res = await fetch('/api/users', { credentials: 'same-origin' });
      if (res.ok) {
        const data = await res.json();
        setUsers(data);
      } else {
        toast.error('Не удалось загрузить список пользователей');
      }
    } catch {
      toast.error('Ошибка сети при загрузке пользователей');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchUsers();
  }, []);

  const handleOpenCreateDialog = () => {
    setEditingUser(null);
    setUserForm({
      username: '',
      subdomain: '',
      password: '',
      name: '',
      email: '',
      role: 'tech_support_l1',
    });
    setIsUserDialogOpen(true);
  };

  const handleOpenEditDialog = (u: UserRecord) => {
    setEditingUser(u);
    setUserForm({
      username: u.username,
      subdomain: u.subdomain || '',
      password: '',
      name: u.name,
      email: u.email || '',
      role: u.role,
    });
    setIsUserDialogOpen(true);
  };

  const handleCloseDialog = (open: boolean) => {
    setIsUserDialogOpen(open);
    if (!open && onCloseCreate) {
      onCloseCreate();
    }
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userForm.username || !userForm.name) {
      toast.error('Пожалуйста, заполните логин и имя');
      return;
    }
    if (!editingUser && !userForm.password) {
      toast.error('Введите пароль для нового пользователя');
      return;
    }
    if (userForm.password && userForm.password.length < 8) {
      toast.error('Пароль должен содержать не менее 8 символов');
      return;
    }

    const method = editingUser ? 'PUT' : 'POST';
    const url = editingUser ? `/api/users/${editingUser.id}` : '/api/users';

    setIsSaving(true);
    try {
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(userForm),
      });
      const data = await res.json();

      if (res.ok) {
        toast.success(editingUser ? 'Пользователь обновлен' : 'Пользователь создан');
        setIsUserDialogOpen(false);
        fetchUsers();
      } else {
        toast.error(data.error || 'Ошибка сохранения пользователя');
      }
    } catch {
      toast.error('Ошибка сети при сохранении');
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleBan = async (id: number) => {
    try {
      const res = await fetch(`/api/users/${id}/ban`, {
        method: 'POST',
        credentials: 'same-origin',
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(data.message);
        fetchUsers();
      } else {
        toast.error(data.error || 'Ошибка изменения статуса');
      }
    } catch {
      toast.error('Ошибка сети при изменении блокировки');
    }
  };

  const handleDeleteUser = async (id: number) => {
    if (!confirm('Вы уверены, что хотите удалить этого пользователя?')) return;
    try {
      const res = await fetch(`/api/users/${id}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      const data = await res.json();
      if (res.ok) {
        toast.success('Пользователь удален');
        fetchUsers();
      } else {
        toast.error(data.error || 'Ошибка удаления');
      }
    } catch {
      toast.error('Ошибка сети при удалении');
    }
  };

  const handleProvisionUserSandbox = async (targetUser: UserRecord) => {
    if (!targetUser.account_id) return;
    setIsSandboxActionLoading(targetUser.id);
    try {
      const res = await fetch('/api/admin/sandboxes/provision', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ targetAccountId: targetUser.account_id }),
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(data.alreadyExists ? 'Песочница уже существует' : 'Песочница создана');
        fetchUsers();
      } else {
        toast.error(data.error || 'Не удалось создать песочницу');
      }
    } catch {
      toast.error('Ошибка сети при создании песочницы');
    } finally {
      setIsSandboxActionLoading(null);
    }
  };

  const handleToggleUserSandbox = async (clinicId: number, targetUserId: number) => {
    setIsSandboxActionLoading(targetUserId);
    try {
      const res = await fetch(`/api/admin/sandboxes/${clinicId}/toggle`, {
        method: 'POST',
        credentials: 'same-origin',
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(data.message || 'Статус песочницы изменен');
        fetchUsers();
      } else {
        toast.error(data.error || 'Не удалось изменить статус');
      }
    } catch {
      toast.error('Ошибка сети');
    } finally {
      setIsSandboxActionLoading(null);
    }
  };

  const getRoleBadge = (role: string) => {
    switch (role) {
      case 'super_admin':
        return <span className="px-2.5 py-0.5 text-xs font-bold rounded-lg bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-300">Супер Админ</span>;
      case 'tech_support_l3':
        return <span className="px-2.5 py-0.5 text-xs font-bold rounded-lg bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300">Поддержка L3 (SRE)</span>;
      case 'tech_support_l2':
        return <span className="px-2.5 py-0.5 text-xs font-bold rounded-lg bg-cyan-100 text-cyan-800 dark:bg-cyan-950 dark:text-cyan-300">Поддержка L2</span>;
      case 'tech_support_l1':
        return <span className="px-2.5 py-0.5 text-xs font-bold rounded-lg bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-300">Поддержка L1</span>;
      case 'clinic_owner':
        return <span className="px-2.5 py-0.5 text-xs font-bold rounded-lg bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300">Владелец</span>;
      case 'doctor':
        return <span className="px-2.5 py-0.5 text-xs font-bold rounded-lg bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300">Врач</span>;
      case 'client':
        return <span className="px-2.5 py-0.5 text-xs font-bold rounded-lg bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300">Клиент</span>;
      default:
        return <span className="px-2.5 py-0.5 text-xs font-bold rounded-lg bg-muted text-muted-foreground">{role}</span>;
    }
  };

  const isSupportRole = (role: string) => ['tech_support_l1', 'tech_support_l2', 'tech_support_l3'].includes(role);
  const isPlatformRole = (role: string) => role === 'super_admin' || isSupportRole(role);

  const filteredUsers = users.filter((u) => {
    if (roleFilter === 'support' && !isSupportRole(u.role)) return false;
    if (roleFilter !== 'all' && roleFilter !== 'support' && u.role !== roleFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const matchName = u.name.toLowerCase().includes(q);
      const matchUsername = u.username.toLowerCase().includes(q);
      const matchEmail = (u.email || '').toLowerCase().includes(q);
      const matchSubdomain = (u.subdomain || '').toLowerCase().includes(q);
      if (!matchName && !matchUsername && !matchEmail && !matchSubdomain) return false;
    }
    return true;
  });

  return (
    <div className="space-y-6 animate-fade-in">
      <Card className="border-border/60 shadow-xl bg-card rounded-2xl overflow-hidden">
        <CardHeader className="pb-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <CardTitle className="text-xl font-bold flex items-center gap-2">
                <Users className="h-5 w-5 text-primary" />
                Каталог пользователей платформы ({filteredUsers.length})
              </CardTitle>
              <CardDescription className="text-xs">
                Управление аккаунтами всех уровней: суперадминистраторы, техподдержка (L1-L3), владельцы клиник, врачи и тестовые песочницы.
              </CardDescription>
            </div>
            {isSuperAdmin && (
              <Button
                onClick={handleOpenCreateDialog}
                className="bg-primary hover:bg-primary/95 text-primary-foreground font-semibold shadow-md active:scale-[0.98] flex items-center gap-2 h-10 rounded-lg px-4 shrink-0"
              >
                <Plus className="h-4 w-4" />
                Создать пользователя
              </Button>
            )}
          </div>

          {/* Фильтры и поиск */}
          <div className="pt-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Поиск по имени, логину, email или поддомену..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9 bg-background/50 h-10 rounded-lg"
              />
            </div>

            {/* Сегментные фильтры ролей */}
            <div className="flex gap-1 p-1 bg-muted rounded-xl text-xs overflow-x-auto">
              <button
                onClick={() => setRoleFilter('all')}
                className={`px-3 py-1.5 rounded-lg font-semibold transition-colors shrink-0 ${
                  roleFilter === 'all' ? 'bg-background shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Все ({users.length})
              </button>
              <button
                onClick={() => setRoleFilter('super_admin')}
                className={`px-3 py-1.5 rounded-lg font-semibold transition-colors shrink-0 ${
                  roleFilter === 'super_admin' ? 'bg-background shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Супер Админы
              </button>
              <button
                onClick={() => setRoleFilter('support')}
                className={`px-3 py-1.5 rounded-lg font-semibold transition-colors shrink-0 ${
                  roleFilter === 'support' ? 'bg-background shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Техподдержка L1-L3
              </button>
              <button
                onClick={() => setRoleFilter('clinic_owner')}
                className={`px-3 py-1.5 rounded-lg font-semibold transition-colors shrink-0 ${
                  roleFilter === 'clinic_owner' ? 'bg-background shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Владельцы
              </button>
              <button
                onClick={() => setRoleFilter('doctor')}
                className={`px-3 py-1.5 rounded-lg font-semibold transition-colors shrink-0 ${
                  roleFilter === 'doctor' ? 'bg-background shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Врачи
              </button>
              <button
                onClick={() => setRoleFilter('client')}
                className={`px-3 py-1.5 rounded-lg font-semibold transition-colors shrink-0 ${
                  roleFilter === 'client' ? 'bg-background shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Клиенты
              </button>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {isLoading ? (
            <div className="flex justify-center items-center py-16">
              <RefreshCw className="h-8 w-8 animate-spin text-primary opacity-60" />
            </div>
          ) : filteredUsers.length === 0 ? (
            <div className="text-center py-12 text-sm text-muted-foreground">
              Пользователи не найдены
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-muted/40 border-b border-border/50">
                  <TableRow>
                    <TableHead className="font-bold py-3.5 text-foreground">Имя / Контакты</TableHead>
                    <TableHead className="font-bold py-3.5 text-foreground">Логин</TableHead>
                    <TableHead className="font-bold py-3.5 text-foreground">Кабинет / Песочница</TableHead>
                    <TableHead className="font-bold py-3.5 text-foreground">Роль</TableHead>
                    <TableHead className="font-bold py-3.5 text-foreground">Статус</TableHead>
                    <TableHead className="font-bold py-3.5 text-right text-foreground">Действия</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredUsers.map((u) => (
                    <TableRow
                      key={u.id}
                      className={`hover:bg-muted/40 transition-colors ${u.is_banned === 1 ? 'opacity-60 bg-muted/20' : ''}`}
                    >
                      <TableCell className="py-3.5">
                        <div className="space-y-0.5">
                          <p className="font-semibold text-foreground">{u.name}</p>
                          <p className="text-xs text-muted-foreground font-mono">
                            {u.email || u.phone || '—'}
                          </p>
                        </div>
                      </TableCell>

                      <TableCell className="font-mono text-xs py-3.5 text-foreground">
                        @{u.username}
                      </TableCell>

                      <TableCell className="text-xs py-3.5">
                        {u.subdomain ? (
                          <div className="space-y-1">
                            <span className="font-mono font-bold bg-muted px-2 py-0.5 rounded text-foreground">
                              {u.subdomain}
                            </span>
                            {u.is_sandbox === 1 && (
                              <span className="block text-[10px] text-amber-600 dark:text-amber-400 font-semibold uppercase">
                                [Песочница]
                              </span>
                            )}
                          </div>
                        ) : isPlatformRole(u.role) ? (
                          <div className="space-y-1">
                            <span className="text-muted-foreground font-semibold">Платформа</span>
                            {u.sandbox_subdomain ? (
                              <div className="flex items-center gap-1.5 text-[11px] text-emerald-600 dark:text-emerald-400 font-mono">
                                <span>Песочница: {u.sandbox_subdomain}</span>
                              </div>
                            ) : (
                              isSuperAdmin && (
                                <button
                                  type="button"
                                  onClick={() => handleProvisionUserSandbox(u)}
                                  disabled={isSandboxActionLoading === u.id}
                                  className="text-[10px] text-primary underline hover:text-primary/80 block font-medium"
                                >
                                  {isSandboxActionLoading === u.id ? 'Создаем...' : '+ Создать песочницу'}
                                </button>
                              )
                            )}
                          </div>
                        ) : (
                          <span className="text-muted-foreground italic">—</span>
                        )}
                      </TableCell>

                      <TableCell className="py-3.5">{getRoleBadge(u.role)}</TableCell>

                      <TableCell className="py-3.5">
                        {u.is_banned === 1 ? (
                          <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300">
                            Заблокирован
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                            Активен
                          </span>
                        )}
                      </TableCell>

                      <TableCell className="text-right space-x-1.5 whitespace-nowrap py-3.5">
                        {/* Войти от имени */}
                        {u.username !== currentAdmin?.username && u.is_banned !== 1 && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => onImpersonate(u.id)}
                            className="h-8 border-primary/20 text-primary hover:bg-primary/5 hover:text-primary font-semibold gap-1 inline-flex items-center active:scale-95"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            Войти
                          </Button>
                        )}

                        {/* Управление песочницей супер-админом */}
                        {isSuperAdmin && isPlatformRole(u.role) && u.sandbox_clinic_id && (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={isSandboxActionLoading === u.id}
                            onClick={() => handleToggleUserSandbox(u.sandbox_clinic_id!, u.id)}
                            title="Включить / отключить тестовый кабинет"
                            className="h-8 text-[11px] font-semibold gap-1 inline-flex items-center active:scale-95"
                          >
                            Песочница
                          </Button>
                        )}

                        {/* Редактировать (только Супер Админ) */}
                        {isSuperAdmin && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleOpenEditDialog(u)}
                            className="h-8 font-semibold gap-1 inline-flex items-center active:scale-95"
                          >
                            <Edit className="h-3.5 w-3.5" />
                            Ред.
                          </Button>
                        )}

                        {/* Бан/Разбан (только Супер Админ) */}
                        {isSuperAdmin && u.username !== currentAdmin?.username && (
                          <>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleToggleBan(u.id)}
                              className={`h-8 font-semibold gap-1 inline-flex items-center active:scale-95 ${
                                u.is_banned === 1
                                  ? 'border-emerald-300 text-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/20'
                                  : 'border-amber-300 text-amber-700 hover:bg-amber-50 dark:hover:bg-amber-950/20'
                              }`}
                            >
                              {u.is_banned === 1 ? (
                                <>
                                  <UserCheck className="h-3.5 w-3.5" />
                                  Разбан
                                </>
                              ) : (
                                <>
                                  <UserMinus className="h-3.5 w-3.5" />
                                  Бан
                                </>
                              )}
                            </Button>

                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleDeleteUser(u.id)}
                              className="h-8 border-destructive/20 text-destructive hover:bg-destructive/5 hover:text-destructive font-semibold gap-1 inline-flex items-center active:scale-95"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Удалить
                            </Button>
                          </>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Диалог создания/редактирования пользователя */}
      <Dialog open={isUserDialogOpen} onOpenChange={handleCloseDialog}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold">
              {editingUser ? 'Редактировать пользователя' : 'Создать нового пользователя'}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Заполните поля ниже. Для платформенных сотрудников (Супер Админ, Техподдержка L1-L3) поддомен указывать не требуется.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveUser}>
            <div className="space-y-3 py-3">
              <div className="space-y-1">
                <Label htmlFor="dialog_name" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Имя пользователя (ФИО) *</Label>
                <Input
                  id="dialog_name"
                  value={userForm.name}
                  onChange={(e) => setUserForm({ ...userForm, name: e.target.value })}
                  placeholder="Иван Петров"
                  className="rounded-lg h-9"
                  required
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="dialog_username" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Логин (Username) *</Label>
                <Input
                  id="dialog_username"
                  value={userForm.username}
                  onChange={(e) => setUserForm({ ...userForm, username: e.target.value })}
                  placeholder="ivan_petrov"
                  className="rounded-lg h-9"
                  required
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="dialog_subdomain" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Поддомен клиники {!['super_admin', 'tech_support_l1', 'tech_support_l2', 'tech_support_l3'].includes(userForm.role) ? '*' : '(не требуется для платформы)'}
                </Label>
                <Input
                  id="dialog_subdomain"
                  value={userForm.subdomain}
                  onChange={(e) =>
                    setUserForm({
                      ...userForm,
                      subdomain: e.target.value.toLowerCase().replace(/\s+/g, ''),
                    })
                  }
                  placeholder="myclinic"
                  className="rounded-lg h-9 font-mono text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="dialog_password" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Пароль {editingUser && <span className="text-muted-foreground text-xs font-normal">(пусто для сохранения старого)</span>}
                </Label>
                <Input
                  id="dialog_password"
                  value={userForm.password}
                  onChange={(e) => setUserForm({ ...userForm, password: e.target.value })}
                  placeholder="••••••••"
                  type="password"
                  className="rounded-lg h-9"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="dialog_role" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Роль доступа</Label>
                <Select
                  value={userForm.role}
                  onValueChange={(val: any) => setUserForm({ ...userForm, role: val })}
                >
                  <SelectTrigger id="dialog_role" className="rounded-lg h-9">
                    <SelectValue placeholder="Выберите роль" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="super_admin">Супер Админ</SelectItem>
                    <SelectItem value="tech_support_l3">Техподдержка L3 (Старший SRE)</SelectItem>
                    <SelectItem value="tech_support_l2">Техподдержка L2 (Телеметрия/Очереди)</SelectItem>
                    <SelectItem value="tech_support_l1">Техподдержка L1 (Базовый)</SelectItem>
                    <SelectItem value="clinic_owner">Владелец клиники</SelectItem>
                    <SelectItem value="doctor">Врач</SelectItem>
                    <SelectItem value="client">Клиент клиники</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <DialogFooter className="gap-2 sm:gap-0 pt-2">
              <Button type="button" variant="outline" onClick={() => handleCloseDialog(false)} className="rounded-lg h-9 text-xs font-semibold">
                Отмена
              </Button>
              <Button type="submit" disabled={isSaving} className="bg-primary text-primary-foreground rounded-lg h-9 text-xs font-bold">
                {isSaving ? 'Сохранение...' : editingUser ? 'Сохранить изменения' : 'Создать аккаунт'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};
