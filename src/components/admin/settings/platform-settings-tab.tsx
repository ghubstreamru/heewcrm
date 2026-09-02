import React, { useEffect, useState } from 'react';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { toast } from 'sonner';
import { Globe, Shield, Server, Save, Mail, Settings, ShieldAlert } from 'lucide-react';
import { useAuth } from '@/context/auth-context';

export const PlatformSettingsTab: React.FC = () => {
  const { settings, refreshSettings } = useAuth();
  const [settingsForm, setSettingsForm] = useState({
    platform_name: '',
    seo_title: '',
    seo_description: '',
    seo_keywords: '',
    favicon_emoji: '',
    allow_owner_registration: true,
    allow_staff_sandboxes: true,
    maintenance_mode: false,
    maintenance_message: '',
    smtp_host: '',
    smtp_port: '',
    smtp_user: '',
  });
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (settings) {
      setSettingsForm({
        platform_name: settings.platform_name || '',
        seo_title: settings.seo_title || '',
        seo_description: settings.seo_description || '',
        seo_keywords: settings.seo_keywords || '',
        favicon_emoji: settings.favicon_emoji || '',
        allow_owner_registration: settings.allow_owner_registration === 'true',
        allow_staff_sandboxes: settings.allow_staff_sandboxes !== 'false',
        maintenance_mode: settings.maintenance_mode === 'true',
        maintenance_message: settings.maintenance_message || '',
        smtp_host: settings.smtp_host || '',
        smtp_port: settings.smtp_port || '',
        smtp_user: settings.smtp_user || '',
      });
    }
  }, [settings]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          ...settingsForm,
          allow_owner_registration: String(settingsForm.allow_owner_registration),
          allow_staff_sandboxes: String(settingsForm.allow_staff_sandboxes),
          maintenance_mode: String(settingsForm.maintenance_mode),
        }),
      });
      const data = await res.json();
      if (res.ok) {
        toast.success('Настройки платформы сохранены');
        refreshSettings();
      } else {
        toast.error(data.error || 'Ошибка при сохранении настроек');
      }
    } catch {
      toast.error('Ошибка сети при сохранении настроек');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <form onSubmit={handleSaveSettings} className="space-y-6 animate-fade-in">
      {/* Брендинг & SEO */}
      <Card className="border-border/60 shadow-xl bg-card rounded-2xl overflow-hidden">
        <CardHeader className="pb-4">
          <div className="flex items-center gap-2">
            <Globe className="h-5 w-5 text-primary" />
            <CardTitle className="text-lg font-bold">Брендинг & SEO настройки</CardTitle>
          </div>
          <CardDescription className="text-xs">
            Настройте имя и описание вашей платформы Heew. Эти данные влияют на страницу логина и индексацию поисковыми системами.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 px-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="platform_name" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Название платформы (Бренд)
              </Label>
              <Input
                id="platform_name"
                value={settingsForm.platform_name}
                onChange={(e) => setSettingsForm({ ...settingsForm, platform_name: e.target.value })}
                placeholder="Heew"
                className="bg-background/50 h-10 rounded-lg"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Фирменный знак</Label>
              <div className="flex h-10 items-center gap-3 rounded-lg border bg-background/50 px-3">
                <img src="/favicon.svg" alt="" className="h-6 w-auto" />
                <span className="text-xs text-muted-foreground">Единый логотип Heew</span>
              </div>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="seo_title" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              SEO Заголовок (Meta Title)
            </Label>
            <Input
              id="seo_title"
              value={settingsForm.seo_title}
              onChange={(e) => setSettingsForm({ ...settingsForm, seo_title: e.target.value })}
              placeholder="Heew — Облачная автоматизация ветклиник"
              className="bg-background/50 h-10 rounded-lg"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="seo_desc" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              SEO Описание (Meta Description)
            </Label>
            <Textarea
              id="seo_desc"
              value={settingsForm.seo_description}
              onChange={(e) => setSettingsForm({ ...settingsForm, seo_description: e.target.value })}
              placeholder="Краткое описание платформы для поисковиков..."
              rows={2}
              className="bg-background/50 rounded-lg text-xs"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="seo_keys" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              SEO Ключевые слова
            </Label>
            <Input
              id="seo_keys"
              value={settingsForm.seo_keywords}
              onChange={(e) => setSettingsForm({ ...settingsForm, seo_keywords: e.target.value })}
              placeholder="ветклиника, автоматизация, CRM, Heew"
              className="bg-background/50 h-10 rounded-lg"
            />
          </div>
        </CardContent>
      </Card>

      {/* Безопасность & Доступ */}
      <Card className="border-border/60 shadow-xl bg-card rounded-2xl overflow-hidden">
        <CardHeader className="pb-4">
          <div className="flex items-center gap-2">
            <Shield className="h-5 w-5 text-primary" />
            <CardTitle className="text-lg font-bold">Безопасность & Доступ к платформе</CardTitle>
          </div>
          <CardDescription className="text-xs">
            Управляйте возможностью регистрации новых владельцев, созданием тестовых песочниц для сотрудников и техническими работами.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 px-6">
          {/* Регистрация владельцев */}
          <div className="flex items-center justify-between p-4 rounded-xl border border-border/50 bg-muted/20">
            <div className="space-y-1">
              <Label htmlFor="allow_owner_reg" className="text-sm font-bold">
                Публичная регистрация владельцев клиник
              </Label>
              <p className="text-xs text-muted-foreground max-w-xl">
                Если выключено, регистрация на странице входа будет скрыта. Новые клиники сможет добавлять только Супер-администратор.
              </p>
            </div>
            <Switch
              id="allow_owner_reg"
              checked={settingsForm.allow_owner_registration}
              onCheckedChange={(checked) =>
                setSettingsForm({ ...settingsForm, allow_owner_registration: checked })
              }
              className="data-[state=checked]:bg-primary"
            />
          </div>

          {/* Тестовые кабинеты для сотрудников (Песочницы) */}
          <div className="flex items-center justify-between p-4 rounded-xl border border-border/50 bg-muted/20">
            <div className="space-y-1">
              <Label htmlFor="allow_sandboxes" className="text-sm font-bold">
                Личные тестовые клиники (Песочницы) для сотрудников CRM
              </Label>
              <p className="text-xs text-muted-foreground max-w-xl">
                Разрешает сотрудникам платформы (суперадминистраторам и техподдержке) создавать и использовать персональные тестовые клиники для обучения и проверки сценариев.
              </p>
            </div>
            <Switch
              id="allow_sandboxes"
              checked={settingsForm.allow_staff_sandboxes}
              onCheckedChange={(checked) =>
                setSettingsForm({ ...settingsForm, allow_staff_sandboxes: checked })
              }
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
              onCheckedChange={(checked) =>
                setSettingsForm({ ...settingsForm, maintenance_mode: checked })
              }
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
                className="bg-background/50 border-destructive/30 focus-visible:ring-destructive rounded-lg text-xs"
              />
            </div>
          )}
        </CardContent>
      </Card>

      {/* Почтовый сервер (SMTP) */}
      <Card className="border-border/60 shadow-xl bg-card rounded-2xl overflow-hidden">
        <CardHeader className="pb-4">
          <div className="flex items-center gap-2">
            <Server className="h-5 w-5 text-primary" />
            <CardTitle className="text-lg font-bold">Почтовый сервер (SMTP)</CardTitle>
          </div>
          <CardDescription className="text-xs">
            Конфигурация параметров отправки автоматических email-уведомлений о системных событиях и авторизации.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 md:grid-cols-3 gap-4 px-6 pb-6">
          <div className="space-y-1.5">
            <Label htmlFor="smtp_host" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              SMTP Хост
            </Label>
            <div className="relative">
              <Server className="absolute inset-y-0 left-3 my-auto h-4 w-4 text-muted-foreground pointer-events-none" />
              <Input
                id="smtp_host"
                value={settingsForm.smtp_host}
                onChange={(e) => setSettingsForm({ ...settingsForm, smtp_host: e.target.value })}
                placeholder="smtp.heew.com"
                className="pl-9 bg-background/50 h-10 rounded-lg"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="smtp_port" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              SMTP Порт
            </Label>
            <div className="relative">
              <Settings className="absolute inset-y-0 left-3 my-auto h-4 w-4 text-muted-foreground pointer-events-none" />
              <Input
                id="smtp_port"
                value={settingsForm.smtp_port}
                onChange={(e) => setSettingsForm({ ...settingsForm, smtp_port: e.target.value })}
                placeholder="587"
                className="pl-9 bg-background/50 h-10 rounded-lg"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="smtp_user" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Логин / Email отправителя
            </Label>
            <div className="relative">
              <Mail className="absolute inset-y-0 left-3 my-auto h-4 w-4 text-muted-foreground pointer-events-none" />
              <Input
                id="smtp_user"
                value={settingsForm.smtp_user}
                onChange={(e) => setSettingsForm({ ...settingsForm, smtp_user: e.target.value })}
                placeholder="noreply@heew.com"
                type="email"
                className="pl-9 bg-background/50 h-10 rounded-lg"
              />
            </div>
          </div>
        </CardContent>
        <CardFooter className="flex justify-end border-t border-border/40 bg-muted/20 px-6 py-4">
          <Button
            type="submit"
            className="bg-primary hover:bg-primary/95 text-primary-foreground font-bold h-10 px-6 active:scale-[0.98] shadow-md rounded-lg flex items-center gap-2"
            disabled={isSaving}
          >
            <Save className="h-4 w-4" />
            {isSaving ? 'Сохранение...' : 'Сохранить настройки'}
          </Button>
        </CardFooter>
      </Card>
    </form>
  );
};
