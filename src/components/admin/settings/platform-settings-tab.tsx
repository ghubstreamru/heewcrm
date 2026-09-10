import React, { useEffect, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { toast } from 'sonner';
import { Globe, Shield, Save, Mail, ShieldAlert } from 'lucide-react';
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
  const [committedSettings, setCommittedSettings] = useState<Record<string, unknown> | null>(null);
  const [isDirty, setIsDirty] = useState(false);

  // Реактивность формы: черновик сравнивается с подтверждённым сервером, а не мутирует эталон
  useEffect(() => {
    if (!committedSettings) return;
    const dirty =
      settingsForm.platform_name !== (committedSettings.platform_name || '') ||
      settingsForm.seo_title !== (committedSettings.seo_title || '') ||
      settingsForm.seo_description !== (committedSettings.seo_description || '') ||
      settingsForm.seo_keywords !== (committedSettings.seo_keywords || '') ||
      settingsForm.favicon_emoji !== (committedSettings.favicon_emoji || '') ||
      settingsForm.allow_owner_registration !== (committedSettings.allow_owner_registration === 'true') ||
      settingsForm.allow_staff_sandboxes !== (committedSettings.allow_staff_sandboxes !== 'false') ||
      settingsForm.maintenance_mode !== (committedSettings.maintenance_mode === 'true') ||
      settingsForm.maintenance_message !== (committedSettings.maintenance_message || '') ||
      settingsForm.smtp_host !== (committedSettings.smtp_host || '') ||
      settingsForm.smtp_port !== (committedSettings.smtp_port || '') ||
      settingsForm.smtp_user !== (committedSettings.smtp_user || '');
    setIsDirty(dirty);
  }, [settingsForm, committedSettings]);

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
      setCommittedSettings({ ...settings });
    }
  }, [settings]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isDirty) return;
    setIsSaving(true);
    try {
      const payload: Record<string, string> = {
        ...settingsForm,
        allow_owner_registration: String(settingsForm.allow_owner_registration),
        allow_staff_sandboxes: String(settingsForm.allow_staff_sandboxes),
        maintenance_mode: String(settingsForm.maintenance_mode),
      };

      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (res.ok) {
        toast.success('Настройки платформы сохранены');
        setSettingsForm((prev) => ({ ...prev, yookassa_secret_key: '' }));
        setCommittedSettings({ ...settingsForm, yookassa_secret_key: '' } as unknown as Record<string, unknown>);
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
    <form onSubmit={handleSaveSettings} className="space-y-4 animate-fade-in">
      {/* Брендинг & SEO */}
      <Card className="border-border/80 shadow-xs bg-card rounded overflow-hidden">
        <CardHeader className="pb-3 border-b border-border/60">
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-primary" />
            <CardTitle className="text-xs font-bold uppercase tracking-wider text-foreground">Брендинг & SEO настройки</CardTitle>
          </div>
          <CardDescription className="text-xs">
            Настройте имя и описание вашей платформы Heew. Эти данные влияют на страницу логина и индексацию поисковыми системами.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 p-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="platform_name" className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Название платформы (Бренд)
              </Label>
              <Input
                id="platform_name"
                value={settingsForm.platform_name}
                onChange={(e) => setSettingsForm({ ...settingsForm, platform_name: e.target.value })}
                placeholder="Heew"
                className="bg-background h-8 text-xs rounded"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Фирменный знак</Label>
              <div className="flex h-8 items-center gap-2.5 rounded border bg-background px-2.5">
                <img src="/favicon.svg" alt="" className="h-4 w-auto" />
                <span className="text-xs text-muted-foreground">Единый логотип Heew</span>
              </div>
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="seo_title" className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              SEO Заголовок (Meta Title)
            </Label>
            <Input
              id="seo_title"
              value={settingsForm.seo_title}
              onChange={(e) => setSettingsForm({ ...settingsForm, seo_title: e.target.value })}
              placeholder="Heew — Облачная автоматизация ветклиник"
              className="bg-background h-8 text-xs rounded"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="seo_desc" className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              SEO Описание (Meta Description)
            </Label>
            <Textarea
              id="seo_desc"
              value={settingsForm.seo_description}
              onChange={(e) => setSettingsForm({ ...settingsForm, seo_description: e.target.value })}
              placeholder="Краткое описание платформы для поисковиков..."
              rows={2}
              className="bg-background rounded text-xs"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="seo_keys" className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              SEO Ключевые слова
            </Label>
            <Input
              id="seo_keys"
              value={settingsForm.seo_keywords}
              onChange={(e) => setSettingsForm({ ...settingsForm, seo_keywords: e.target.value })}
              placeholder="ветклиника, автоматизация, CRM, Heew"
              className="bg-background h-8 text-xs rounded"
            />
          </div>
        </CardContent>
      </Card>

      {/* Безопасность & Доступ */}
      <Card className="border-border/80 shadow-xs bg-card rounded overflow-hidden">
        <CardHeader className="pb-3 border-b border-border/60">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-primary" />
            <CardTitle className="text-xs font-bold uppercase tracking-wider text-foreground">Безопасность & Доступ к платформе</CardTitle>
          </div>
          <CardDescription className="text-xs">
            Управляйте возможностью регистрации новых владельцев, созданием тестовых песочниц для сотрудников и техническими работами.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 p-4">
          <div className="flex items-center justify-between p-3 rounded border border-border/60 bg-muted/20">
            <div className="space-y-0.5">
              <Label htmlFor="allow_owner_reg" className="text-xs font-bold">
                Публичная регистрация владельцев клиник
              </Label>
              <p className="text-[11px] text-muted-foreground max-w-xl">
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

          <div className="flex items-center justify-between p-3 rounded border border-border/60 bg-muted/20">
            <div className="space-y-0.5">
              <Label htmlFor="allow_sandboxes" className="text-xs font-bold">
                Личные тестовые клиники (Песочницы) для сотрудников CRM
              </Label>
              <p className="text-[11px] text-muted-foreground max-w-xl">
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

          <div className="flex items-center justify-between p-3 rounded border border-destructive/30 bg-destructive/5">
            <div className="space-y-0.5">
              <Label htmlFor="maint_mode" className="text-xs font-bold text-destructive">
                Режим обслуживания (Maintenance Mode)
              </Label>
              <p className="text-[11px] text-muted-foreground max-w-xl">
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
            <div className="space-y-2 animate-fade-in p-3 rounded border border-destructive/20 bg-destructive/5">
              <div className="flex items-center gap-1.5 text-destructive font-bold text-xs uppercase tracking-wider mb-1">
                <ShieldAlert className="h-4 w-4" />
                Сообщение о технических работах
              </div>
              <Textarea
                id="maint_msg"
                value={settingsForm.maintenance_message}
                onChange={(e) =>
                  setSettingsForm({ ...settingsForm, maintenance_message: e.target.value })
                }
                placeholder="Сервис временно недоступен в связи с плановыми работами..."
                rows={2}
                className="bg-background rounded text-xs"
              />
            </div>
          )}
        </CardContent>
      </Card>

      {/* SMTP Настройки */}
      <Card className="border-border/80 shadow-xs bg-card rounded overflow-hidden">
        <CardHeader className="pb-3 border-b border-border/60">
          <div className="flex items-center gap-2">
            <Mail className="h-4 w-4 text-primary" />
            <CardTitle className="text-xs font-bold uppercase tracking-wider text-foreground">SMTP Настройки (Уведомления)</CardTitle>
          </div>
          <CardDescription className="text-xs">
            Параметры исходящей почты для транзакционных писем платформы (сброс пароля, подтверждение почты, алерты).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 p-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="space-y-1">
              <Label htmlFor="smtp_host" className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                SMTP Хост
              </Label>
              <Input
                id="smtp_host"
                value={settingsForm.smtp_host}
                onChange={(e) => setSettingsForm({ ...settingsForm, smtp_host: e.target.value })}
                placeholder="smtp.yandex.ru"
                className="bg-background h-8 text-xs rounded"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="smtp_port" className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                SMTP Порт
              </Label>
              <Input
                id="smtp_port"
                value={settingsForm.smtp_port}
                onChange={(e) => setSettingsForm({ ...settingsForm, smtp_port: e.target.value })}
                placeholder="465"
                className="bg-background h-8 text-xs rounded"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="smtp_user" className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                SMTP Пользователь / Email
              </Label>
              <Input
                id="smtp_user"
                value={settingsForm.smtp_user}
                onChange={(e) => setSettingsForm({ ...settingsForm, smtp_user: e.target.value })}
                placeholder="noreply@heew.ru"
                className="bg-background h-8 text-xs rounded"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Кнопка сохранения */}
      <div className="flex justify-end pt-2">
        <Button
          type="submit"
          disabled={isSaving || !isDirty}
          className="bg-primary hover:bg-primary/95 text-primary-foreground font-semibold shadow-xs flex items-center gap-1.5 h-8 rounded text-xs px-4"
        >
          <Save className="h-3.5 w-3.5" />
          {isSaving ? 'Сохранение...' : 'Сохранить настройки'}
        </Button>
      </div>
    </form>
  );
};
