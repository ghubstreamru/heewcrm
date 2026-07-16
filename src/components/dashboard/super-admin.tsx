import React, { useState, useEffect } from 'react';
import { useAuth } from '@/context/auth-context';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { toast } from 'sonner';
import { AiPlatformSettings } from '@/components/admin/ai-platform-settings';
import { 
  Users, 
  Settings, 
  Plus, 
  Trash2, 
  Edit, 
  UserMinus, 
  UserCheck, 
  Eye, 
  Save, 
  Globe, 
  Mail, 
  Server, 
  Settings2, 
  UserCircle2, 
  LogOut, 
  ShieldAlert, 
  Building2,
  Bot
} from 'lucide-react';

interface UserRecord {
  id: number;
  username: string;
  subdomain?: string;
  role: 'super_admin' | 'clinic_owner' | 'doctor' | 'client';
  name: string;
  is_banned: number;
  created_at: string;
}

export const SuperAdminDashboard: React.FC = () => {
  const { user, logout, impersonateUser, settings, refreshSettings } = useAuth();
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [isLoadingUsers, setIsLoadingUsers] = useState(false);

  // Состояния для диалогового окна создания/редактирования пользователя
  const [isUserDialogOpen, setIsUserDialogOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserRecord | null>(null);
  const [userForm, setUserForm] = useState({
    username: '',
    subdomain: '',
    password: '',
    name: '',
    role: 'client' as 'super_admin' | 'clinic_owner' | 'doctor' | 'client'
  });

  // Состояния для настроек платформы
  const [settingsForm, setSettingsForm] = useState({
    platform_name: '',
    seo_title: '',
    seo_description: '',
    seo_keywords: '',
    favicon_emoji: '🐾',
    allow_owner_registration: true,
    maintenance_mode: false,
    maintenance_message: '',
    smtp_host: '',
    smtp_port: '',
    smtp_user: ''
  });
  const [isSavingSettings, setIsSavingSettings] = useState(false);

  useEffect(() => {
    fetchUsers();
    if (settings) {
      setSettingsForm({
        platform_name: settings.platform_name || '',
        seo_title: settings.seo_title || '',
        seo_description: settings.seo_description || '',
        seo_keywords: settings.seo_keywords || '',
        favicon_emoji: settings.favicon_emoji || '🐾',
        allow_owner_registration: settings.allow_owner_registration === 'true',
        maintenance_mode: settings.maintenance_mode === 'true',
        maintenance_message: settings.maintenance_message || '',
        smtp_host: settings.smtp_host || '',
        smtp_port: settings.smtp_port || '',
        smtp_user: settings.smtp_user || ''
      });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings]);

  // Загрузка пользователей
  const fetchUsers = async () => {
    if (!user) return;
    setIsLoadingUsers(true);
    try {
      const res = await fetch('/api/users', { credentials: 'same-origin' });
      if (res.ok) {
        const data = await res.json();
        setUsers(data);
      } else {
        toast.error('Не удалось загрузить пользователей');
      }
    } catch {
      toast.error('Ошибка сети при загрузке пользователей');
    } finally {
      setIsLoadingUsers(false);
    }
  };

  // Удаление пользователя
  const handleDeleteUser = async (id: number) => {
    if (!confirm('Вы уверены, что хотите удалить этого пользователя?')) return;
    try {
      const res = await fetch(`/api/users/${id}`, {
        method: 'DELETE',
        credentials: 'same-origin'
      });
      const data = await res.json();
      if (res.ok) {
        toast.success('Пользователь успешно удален');
        fetchUsers();
      } else {
        toast.error(data.error || 'Ошибка удаления');
      }
    } catch {
      toast.error('Ошибка сети при удалении');
    }
  };

  // Блокировка/разблокировка
  const handleToggleBan = async (id: number) => {
    try {
      const res = await fetch(`/api/users/${id}/ban`, {
        method: 'POST',
        credentials: 'same-origin'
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

  // Открытие диалога для создания
  const handleOpenCreateDialog = () => {
    setEditingUser(null);
    setUserForm({
      username: '',
      subdomain: '',
      password: '',
      name: '',
      role: 'client'
    });
    setIsUserDialogOpen(true);
  };

  // Открытие диалога для редактирования
  const handleOpenEditDialog = (u: UserRecord) => {
    setEditingUser(u);
    setUserForm({
      username: u.username,
      subdomain: u.subdomain || '',
      password: '', // Пароль оставляем пустым при редактировании
      name: u.name,
      role: u.role
    });
    setIsUserDialogOpen(true);
  };

  // Сохранение пользователя (Создание или Редактирование)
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

    const method = editingUser ? 'PUT' : 'POST';
    const url = editingUser ? `/api/users/${editingUser.id}` : '/api/users';
    
    try {
      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json'
        },
        credentials: 'same-origin',
        body: JSON.stringify(userForm)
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
      toast.error('Ошибка сети');
    }
  };

  // Сохранение глобальных настроек
  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingSettings(true);
    try {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json'
        },
        credentials: 'same-origin',
        body: JSON.stringify({
          ...settingsForm,
          allow_owner_registration: String(settingsForm.allow_owner_registration),
          maintenance_mode: String(settingsForm.maintenance_mode)
        })
      });
      const data = await res.json();
      if (res.ok) {
        toast.success('Настройки платформы сохранены');
        refreshSettings();
      } else {
        toast.error(data.error || 'Ошибка при сохранении настроек');
      }
    } catch {
      toast.error('Ошибка сети');
    } finally {
      setIsSavingSettings(false);
    }
  };

  const getRoleBadge = (role: string) => {
    switch (role) {
      case 'super_admin': return <span className="px-2.5 py-1 text-xs font-bold rounded-lg bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-300">Супер Админ</span>;
      case 'clinic_owner': return <span className="px-2.5 py-1 text-xs font-bold rounded-lg bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300">Владелец</span>;
      case 'doctor': return <span className="px-2.5 py-1 text-xs font-bold rounded-lg bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300">Врач</span>;
      case 'client': return <span className="px-2.5 py-1 text-xs font-bold rounded-lg bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300">Клиент</span>;
      default: return <span className="px-2.5 py-1 text-xs font-bold rounded-lg bg-gray-100 text-gray-800 dark:bg-gray-950 dark:text-gray-300">{role}</span>;
    }
  };

  return (
    <div className="min-h-screen bg-background">
      {/* Шапка портала */}
      <header className="border-b border-border/50 bg-card/80 backdrop-blur-md px-6 py-4 flex justify-between items-center shadow-sm sticky top-0 z-50">
        <div className="flex items-center gap-3">
          <span className="text-3xl animate-pulse">{settingsForm.favicon_emoji}</span>
          <div>
            <h1 className="text-lg font-black text-foreground leading-tight tracking-tight">
              {settingsForm.platform_name || 'Heew'}
            </h1>
            <p className="text-[10px] text-primary font-bold uppercase tracking-wider">Панель управления платформой</p>
          </div>
        </div>
        <div className="flex items-center gap-4">
          <div className="text-right hidden sm:flex flex-col items-end">
            <p className="text-sm font-bold text-foreground flex items-center gap-1.5">
              <UserCircle2 className="h-4 w-4 text-primary" />
              {user?.name}
            </p>
            <p className="text-[10px] text-muted-foreground font-mono font-medium">@{user?.username} (Super Admin)</p>
          </div>
          <Button 
            variant="outline" 
            onClick={logout}
            className="border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive active:scale-[0.97] flex items-center gap-2 rounded-lg font-semibold"
          >
            <LogOut className="h-4 w-4" />
            Выйти
          </Button>
        </div>
      </header>

      {/* Основной контент */}
      <main className="max-w-7xl mx-auto p-4 sm:p-6 lg:p-8 space-y-8 animate-fade-in">
        <Tabs defaultValue="users" className="space-y-6">
          <div className="flex justify-between items-center flex-wrap gap-4 border-b border-border/30 pb-4">
            <TabsList className="bg-muted border border-border/50 p-1 rounded-xl h-11">
              <TabsTrigger value="users" className="data-[state=active]:bg-background data-[state=active]:shadow-sm rounded-lg h-9 px-4 flex items-center gap-2 font-semibold">
                <Users className="h-4 w-4" />
                Пользователи
              </TabsTrigger>
              <TabsTrigger value="settings" className="data-[state=active]:bg-background data-[state=active]:shadow-sm rounded-lg h-9 px-4 flex items-center gap-2 font-semibold">
                <Settings2 className="h-4 w-4" />
                Настройки платформы
              </TabsTrigger>
              <TabsTrigger value="ai" className="data-[state=active]:bg-background data-[state=active]:shadow-sm rounded-lg h-9 px-4 flex items-center gap-2 font-semibold"><Bot className="h-4 w-4"/>AI-платформа</TabsTrigger>
            </TabsList>

            <TabsContent value="users" className="m-0">
              <Button 
                onClick={handleOpenCreateDialog}
                className="bg-primary hover:bg-primary/95 text-primary-foreground font-semibold shadow-md active:scale-[0.98] flex items-center gap-2 h-10 rounded-lg px-4"
              >
                <Plus className="h-4.5 w-4.5 stroke-[2.5]" />
                Создать пользователя
              </Button>
            </TabsContent>
          </div>

          {/* Вкладка: Пользователи */}
          <TabsContent value="users" className="border-0 p-0 m-0 animate-fade-in">
            <Card className="border-border/60 shadow-xl bg-card rounded-2xl overflow-hidden">
              <CardHeader className="pb-4">
                <CardTitle className="text-xl font-bold">Список учетных записей</CardTitle>
                <CardDescription>
                  Просматривайте пользователей всех уровней доступа, блокируйте аккаунты или входите в систему от их имени.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0 sm:p-6 sm:pt-0">
                {isLoadingUsers ? (
                  <div className="flex justify-center items-center py-16">
                    <svg className="animate-spin h-8 w-8 text-primary" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                    </svg>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader className="bg-muted/40 border-b border-border/50">
                        <TableRow>
                          <TableHead className="font-bold py-3.5 text-foreground">Имя</TableHead>
                          <TableHead className="font-bold py-3.5 text-foreground">Логин</TableHead>
                          <TableHead className="font-bold py-3.5 text-foreground">Поддомен</TableHead>
                          <TableHead className="font-bold py-3.5 text-foreground">Роль</TableHead>
                          <TableHead className="font-bold py-3.5 text-foreground">Статус</TableHead>
                          <TableHead className="font-bold py-3.5 text-right text-foreground">Действия</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {users.map((u) => (
                          <TableRow key={u.id} className={`hover:bg-muted/40 transition-colors ${u.is_banned === 1 ? 'opacity-60 bg-muted/20' : ''}`}>
                            <TableCell className="font-semibold text-foreground py-3.5">{u.name}</TableCell>
                            <TableCell className="font-mono text-xs py-3.5">{u.username}</TableCell>
                            <TableCell className="font-mono text-xs text-muted-foreground py-3.5">{u.subdomain || '—'}</TableCell>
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
                              {/* Кнопка "Войти от имени" доступна для всех кроме самого себя */}
                              {u.username !== user?.username && u.is_banned !== 1 && (
                                <Button 
                                  variant="outline" 
                                  size="sm" 
                                  onClick={() => impersonateUser(u.id)}
                                  className="h-8 border-primary/20 text-primary hover:bg-primary/5 hover:text-primary font-semibold flex inline-flex items-center gap-1.5 active:scale-95"
                                >
                                  <Eye className="h-3.5 w-3.5" />
                                  Войти
                                </Button>
                              )}
                              <Button 
                                variant="outline" 
                                size="sm" 
                                onClick={() => handleOpenEditDialog(u)}
                                className="h-8 font-semibold flex inline-flex items-center gap-1.5 active:scale-95"
                              >
                                <Edit className="h-3.5 w-3.5" />
                                Ред.
                              </Button>
                              {u.username !== user?.username && (
                                <>
                                  <Button 
                                    variant="outline" 
                                    size="sm"
                                    onClick={() => handleToggleBan(u.id)}
                                    className={`h-8 font-semibold flex inline-flex items-center gap-1.5 active:scale-95 ${u.is_banned === 1 ? 'border-emerald-300 text-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/20' : 'border-amber-300 text-amber-700 hover:bg-amber-50 dark:hover:bg-amber-950/20'}`}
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
                                    className="h-8 border-destructive/20 text-destructive hover:bg-destructive/5 hover:text-destructive font-semibold flex inline-flex items-center gap-1.5 active:scale-95"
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
          </TabsContent>

          {/* Вкладка: Настройки платформы */}
          <TabsContent value="ai" className="border-0 p-0 m-0 animate-fade-in"><AiPlatformSettings /></TabsContent>
          <TabsContent value="settings" className="border-0 p-0 m-0 animate-fade-in">
            <form onSubmit={handleSaveSettings} className="space-y-6">
              
              {/* Секция: Брендинг & SEO */}
              <Card className="border-border/60 shadow-xl bg-card rounded-2xl overflow-hidden">
                <CardHeader className="pb-4">
                  <div className="flex items-center gap-2">
                    <Globe className="h-5 w-5 text-primary" />
                    <CardTitle className="text-lg font-bold">Брендинг & SEO настройки</CardTitle>
                  </div>
                  <CardDescription>
                    Настройте имя и описание вашей платформы Heew. Эти данные влияют на страницу логина и индексацию поисковыми системами.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4 px-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="platform_name" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Название платформы (Бренд)</Label>
                      <Input
                        id="platform_name"
                        value={settingsForm.platform_name}
                        onChange={(e) => setSettingsForm({ ...settingsForm, platform_name: e.target.value })}
                        placeholder="Heew"
                        className="bg-background/50 h-11 rounded-lg"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="favicon_emoji" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Иконка сайта (Favicon Emoji)</Label>
                      <Input
                        id="favicon_emoji"
                        value={settingsForm.favicon_emoji}
                        onChange={(e) => setSettingsForm({ ...settingsForm, favicon_emoji: e.target.value })}
                        placeholder="🐾"
                        className="bg-background/50 h-11 rounded-lg"
                      />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="seo_title" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">SEO Заголовок (Meta Title)</Label>
                    <Input
                      id="seo_title"
                      value={settingsForm.seo_title}
                      onChange={(e) => setSettingsForm({ ...settingsForm, seo_title: e.target.value })}
                      placeholder="Heew — Облачная автоматизация ветклиник"
                      className="bg-background/50 h-11 rounded-lg"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="seo_description" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">SEO Описание (Meta Description)</Label>
                    <Textarea
                      id="seo_description"
                      value={settingsForm.seo_description}
                      onChange={(e) => setSettingsForm({ ...settingsForm, seo_description: e.target.value })}
                      placeholder="Краткое описание платформы..."
                      rows={3}
                      className="bg-background/50 rounded-lg"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="seo_keywords" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Ключевые слова (Keywords)</Label>
                    <Input
                      id="seo_keywords"
                      value={settingsForm.seo_keywords}
                      onChange={(e) => setSettingsForm({ ...settingsForm, seo_keywords: e.target.value })}
                      placeholder="ветеринарная crm, софт для клиники"
                      className="bg-background/50 h-11 rounded-lg"
                    />
                  </div>
                </CardContent>
              </Card>

              {/* Секция: Системные правила */}
              <Card className="border-border/60 shadow-xl bg-card rounded-2xl overflow-hidden">
                <CardHeader className="pb-4">
                  <div className="flex items-center gap-2">
                    <Building2 className="h-5 w-5 text-primary" />
                    <CardTitle className="text-lg font-bold">Системные правила</CardTitle>
                  </div>
                  <CardDescription>
                    Управление доступом к функциям регистрации и доступностью платформы Heew.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-6 px-6">
                  {/* Разрешить регистрацию владельцев */}
                  <div className="flex items-center justify-between p-4 rounded-xl border border-border/50 bg-muted/20">
                    <div className="space-y-1">
                      <Label htmlFor="allow_owner_reg" className="text-sm font-bold text-foreground">
                        Регистрация владельцев клиник
                      </Label>
                      <p className="text-xs text-muted-foreground max-w-xl">
                        Разрешить новым пользователям самостоятельно регистрировать клиники на главной странице входа.
                      </p>
                    </div>
                    <Switch
                      id="allow_owner_reg"
                      checked={settingsForm.allow_owner_registration}
                      onCheckedChange={(checked) => setSettingsForm({ ...settingsForm, allow_owner_registration: checked })}
                      className="data-[state=checked]:bg-primary"
                    />
                  </div>

                  {/* Режим обслуживания */}
                  <div className="flex items-center justify-between p-4 rounded-xl border border-destructive/30 bg-destructive/5">
                    <div className="space-y-1">
                      <Label htmlFor="maint_mode" className="text-sm font-bold text-destructive">
                        Режим обслуживания (Maintenance Mode)
                      </Label>
                      <p className="text-xs text-muted-foreground max-w-xl">
                        Включает режим технических работ для всей платформы. Все роли, кроме Супер-админа, увидят сообщение-заглушку.
                      </p>
                    </div>
                    <Switch
                      id="maint_mode"
                      checked={settingsForm.maintenance_mode}
                      onCheckedChange={(checked) => setSettingsForm({ ...settingsForm, maintenance_mode: checked })}
                      className="data-[state=checked]:bg-destructive"
                    />
                  </div>

                  {settingsForm.maintenance_mode && (
                    <div className="space-y-2 animate-fade-in p-4 rounded-xl border border-destructive/20 bg-destructive/5">
                      <div className="flex items-center gap-1.5 text-destructive font-bold text-xs uppercase tracking-wider mb-1">
                        <ShieldAlert className="h-4 w-4" />
                        Сообщение о технических работах
                      </div>
                      <Textarea
                        id="maint_msg"
                        value={settingsForm.maintenance_message}
                        onChange={(e) => setSettingsForm({ ...settingsForm, maintenance_message: e.target.value })}
                        placeholder="Напишите причину и примерное время завершения работ..."
                        rows={2}
                        className="bg-background/50 border-destructive/30 focus-visible:ring-destructive rounded-lg"
                      />
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Секция: Почтовый сервер (SMTP) */}
              <Card className="border-border/60 shadow-xl bg-card rounded-2xl overflow-hidden">
                <CardHeader className="pb-4">
                  <div className="flex items-center gap-2">
                    <Server className="h-5 w-5 text-primary" />
                    <CardTitle className="text-lg font-bold">Почтовый сервер (SMTP)</CardTitle>
                  </div>
                  <CardDescription>
                    Конфигурация параметров отправки автоматических email-уведомлений о системных событиях и авторизации.
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid grid-cols-1 md:grid-cols-3 gap-4 px-6 pb-6">
                  <div className="space-y-2">
                    <Label htmlFor="smtp_host" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">SMTP Хост</Label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-muted-foreground">
                        <Server className="h-4 w-4" />
                      </div>
                      <Input
                        id="smtp_host"
                        value={settingsForm.smtp_host}
                        onChange={(e) => setSettingsForm({ ...settingsForm, smtp_host: e.target.value })}
                        placeholder="smtp.heew.com"
                        className="pl-10 bg-background/50 h-11 rounded-lg"
                      />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="smtp_port" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">SMTP Порт</Label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-muted-foreground">
                        <Settings className="h-4 w-4" />
                      </div>
                      <Input
                        id="smtp_port"
                        value={settingsForm.smtp_port}
                        onChange={(e) => setSettingsForm({ ...settingsForm, smtp_port: e.target.value })}
                        placeholder="587"
                        className="pl-10 bg-background/50 h-11 rounded-lg"
                      />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="smtp_user" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Логин/Email отправителя</Label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-muted-foreground">
                        <Mail className="h-4 w-4" />
                      </div>
                      <Input
                        id="smtp_user"
                        value={settingsForm.smtp_user}
                        onChange={(e) => setSettingsForm({ ...settingsForm, smtp_user: e.target.value })}
                        placeholder="noreply@heew.com"
                        type="email"
                        className="pl-10 bg-background/50 h-11 rounded-lg"
                      />
                    </div>
                  </div>
                </CardContent>
                <CardFooter className="flex justify-end border-t border-border/40 bg-muted/20 px-6 py-4">
                  <Button 
                    type="submit" 
                    className="bg-primary hover:bg-primary/95 text-primary-foreground font-bold h-11 px-6 active:scale-[0.98] shadow-md hover:shadow-lg rounded-lg flex items-center gap-2"
                    disabled={isSavingSettings}
                  >
                    <Save className="h-4 w-4" />
                    {isSavingSettings ? 'Сохранение...' : 'Сохранить настройки'}
                  </Button>
                </CardFooter>
              </Card>
            </form>
          </TabsContent>
        </Tabs>
      </main>

      {/* Диалог создания/редактирования пользователя */}
      <Dialog open={isUserDialogOpen} onOpenChange={setIsUserDialogOpen}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold">{editingUser ? 'Редактировать пользователя' : 'Создать нового пользователя'}</DialogTitle>
            <DialogDescription className="text-xs">
              Заполните поля ниже. Логин должен быть уникальным в пределах выбранного поддомена.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveUser}>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="dialog_name">Имя пользователя (ФИО)</Label>
                <Input
                  id="dialog_name"
                  value={userForm.name}
                  onChange={(e) => setUserForm({ ...userForm, name: e.target.value })}
                  placeholder="Иван Петров"
                  className="rounded-lg h-10"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="dialog_username">Логин (Username)</Label>
                <Input
                  id="dialog_username"
                  value={userForm.username}
                  onChange={(e) => setUserForm({ ...userForm, username: e.target.value })}
                  placeholder="ivan_petrov"
                  className="rounded-lg h-10"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="dialog_subdomain">Поддомен клиники (пусто для платформы)</Label>
                <Input
                  id="dialog_subdomain"
                  value={userForm.subdomain}
                  onChange={(e) => setUserForm({ ...userForm, subdomain: e.target.value.toLowerCase().replace(/\s+/g, '') })}
                  placeholder="myclinic"
                  className="rounded-lg h-10 font-mono text-sm"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="dialog_password">
                  Пароль {editingUser && <span className="text-muted-foreground text-xs">(оставьте пустым для сохранения старого)</span>}
                </Label>
                <Input
                  id="dialog_password"
                  value={userForm.password}
                  onChange={(e) => setUserForm({ ...userForm, password: e.target.value })}
                  placeholder="••••••••"
                  type="password"
                  className="rounded-lg h-10"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="dialog_role">Роль доступа</Label>
                <Select
                  value={userForm.role}
                  onValueChange={(val: any) => setUserForm({ ...userForm, role: val })}
                >
                  <SelectTrigger id="dialog_role" className="rounded-lg h-10">
                    <SelectValue placeholder="Выберите роль" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="super_admin">Супер Админ</SelectItem>
                    <SelectItem value="clinic_owner">Владелец клиники</SelectItem>
                    <SelectItem value="doctor">Врач</SelectItem>
                    <SelectItem value="client">Клиент клиники</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <DialogFooter className="gap-2 sm:gap-0">
              <Button type="button" variant="outline" onClick={() => setIsUserDialogOpen(false)} className="rounded-lg h-10">
                Отмена
              </Button>
              <Button type="submit" className="rounded-lg h-10">
                {editingUser ? 'Сохранить изменения' : 'Создать аккаунт'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};
