import React, { useEffect, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { Flag, ShieldAlert, AlertTriangle, RefreshCw, Lightbulb } from 'lucide-react';

interface FeatureFlagItem {
  code: string;
  label: string;
  description: string;
  risk: 'low' | 'medium' | 'critical';
  dependencies: string[];
  storedEnabled: boolean;
  enabled: boolean;
  reason?: string;
  updatedAt?: string;
}

interface ClinicFeatureFlagsDialogProps {
  clinic: {
    id: number;
    subdomain: string;
    name: string;
  } | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export const ClinicFeatureFlagsDialog: React.FC<ClinicFeatureFlagsDialogProps> = ({
  clinic,
  open,
  onOpenChange,
}) => {
  const [flags, setFlags] = useState<FeatureFlagItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [globallyDisabled, setGloballyDisabled] = useState(false);

  // Состояние для модального окна подтверждения смены флага
  const [confirmingFlag, setConfirmingFlag] = useState<{
    code: string;
    label: string;
    targetEnabled: boolean;
  } | null>(null);
  const [reason, setReason] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const fetchFlags = async () => {
    if (!clinic) return;
    setIsLoading(true);
    try {
      const res = await fetch(`/api/admin/clinics/${clinic.subdomain}/feature-flags`, {
        credentials: 'same-origin',
      });
      if (res.ok) {
        const data = await res.json();
        setFlags(data.items || []);
        setGloballyDisabled(data.globallyDisabled || false);
      } else {
        toast.error('Не удалось загрузить флаги клиники');
      }
    } catch {
      toast.error('Ошибка сети при загрузке флагов');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (open && clinic) {
      fetchFlags();
    } else {
      setFlags([]);
      setConfirmingFlag(null);
      setReason('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, clinic]);

  const handleToggleClick = (flag: FeatureFlagItem) => {
    setConfirmingFlag({
      code: flag.code,
      label: flag.label,
      targetEnabled: !flag.storedEnabled,
    });
    setReason('');
  };

  const handleConfirmFlagChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clinic || !confirmingFlag) return;
    const cleanReason = reason.trim();
    if (cleanReason.length < 10) {
      toast.error('Укажите причину изменения длиной не менее 10 символов');
      return;
    }

    setIsSaving(true);
    try {
      const res = await fetch(
        `/api/admin/clinics/${clinic.subdomain}/feature-flags/${confirmingFlag.code}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            enabled: confirmingFlag.targetEnabled,
            reason: cleanReason,
            confirm: true,
          }),
        },
      );
      const data = await res.json();
      if (res.ok) {
        toast.success(`Флаг "${confirmingFlag.label}" ${confirmingFlag.targetEnabled ? 'включен' : 'выключен'}`);
        setConfirmingFlag(null);
        setReason('');
        fetchFlags();
      } else {
        toast.error(data.error || 'Ошибка при изменении флага');
      }
    } catch {
      toast.error('Ошибка сети при сохранении флага');
    } finally {
      setIsSaving(false);
    }
  };

  const getRiskBadge = (risk: string) => {
    switch (risk) {
      case 'critical':
        return <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300">Критический риск</span>;
      case 'medium':
        return <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">Средний риск</span>;
      default:
        return <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">Низкий риск</span>;
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-[650px] max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <div className="flex items-center gap-2">
              <Flag className="h-5 w-5 text-primary" />
              <DialogTitle className="text-lg font-bold">Feature Flags клиники</DialogTitle>
            </div>
            <DialogDescription className="text-xs">
              Управление экспериментальными и платформенными возможностями для клиники <strong>{clinic?.name}</strong> (<code>{clinic?.subdomain}</code>).
            </DialogDescription>
          </DialogHeader>

          {globallyDisabled && (
            <div className="p-3 rounded-xl border border-destructive/30 bg-destructive/10 text-destructive text-xs flex items-center gap-2 font-medium">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>Внимание: На платформе активен глобальный Kill-Switch. Все флаги метаданных принудительно отключены.</span>
            </div>
          )}

          <div className="p-3 rounded-xl border border-primary/20 bg-primary/5 text-foreground text-xs flex items-start gap-2.5">
            <span className="p-1 rounded-lg bg-primary/10 text-primary text-xs shrink-0"><Lightbulb className="h-3.5 w-3.5" /></span>
            <div className="space-y-0.5 text-[11px] leading-relaxed">
              <p className="font-semibold text-primary">Безопасная цепочка зависимостей:</p>
              <p className="text-muted-foreground">
                1. <code>metadata_registry_read</code> → 2. <code>metadata_shadow_read</code> (или <code>metadata_ui</code>) → 3. <code>metadata_write</code>.
                Подробные сценарии и инструкции описаны во вкладке <strong>«База знаний & Wiki»</strong>.
              </p>
            </div>
          </div>

          <div className="py-2 space-y-3">
            {isLoading ? (
              <div className="flex justify-center py-12">
                <RefreshCw className="h-6 w-6 animate-spin text-primary opacity-60" />
              </div>
            ) : flags.length === 0 ? (
              <p className="text-center text-sm text-muted-foreground py-8">Флаги возможностей не найдены</p>
            ) : (
              flags.map((flag) => (
                <div
                  key={flag.code}
                  className={`p-4 rounded-xl border transition-colors ${
                    flag.storedEnabled
                      ? 'border-primary/30 bg-primary/5'
                      : 'border-border/60 bg-card hover:bg-muted/30'
                  }`}
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-sm text-foreground">{flag.label}</span>
                        <code className="text-[10px] bg-muted px-1.5 py-0.5 rounded text-muted-foreground font-mono">
                          {flag.code}
                        </code>
                        {getRiskBadge(flag.risk)}
                      </div>
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        {flag.description}
                      </p>
                      {flag.dependencies && flag.dependencies.length > 0 && (
                        <p className="text-[10px] text-muted-foreground font-medium pt-0.5">
                          Требует: {flag.dependencies.join(', ')}
                        </p>
                      )}
                    </div>
                    <Switch
                      checked={flag.storedEnabled}
                      onCheckedChange={() => handleToggleClick(flag)}
                      disabled={globallyDisabled}
                      className="data-[state=checked]:bg-primary shrink-0 mt-1"
                    />
                  </div>
                </div>
              ))
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)} className="rounded-lg h-9 text-xs font-semibold">
              Закрыть
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Диалог подтверждения переключения флага с обязательной причиной */}
      <Dialog open={!!confirmingFlag} onOpenChange={(open) => !open && setConfirmingFlag(null)}>
        <DialogContent className="sm:max-w-[450px]">
          <DialogHeader>
            <div className="flex items-center gap-2 text-amber-600">
              <AlertTriangle className="h-5 w-5" />
              <DialogTitle className="text-base font-bold">Подтверждение изменения</DialogTitle>
            </div>
            <DialogDescription className="text-xs">
              Вы собираетесь {confirmingFlag?.targetEnabled ? 'включить' : 'выключить'} флаг <strong>"{confirmingFlag?.label}"</strong> для клиники <strong>{clinic?.name}</strong>.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleConfirmFlagChange} className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="flag_reason" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Причина изменения (обязательно от 10 символов) *
              </Label>
              <Textarea
                id="flag_reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Например: Запрос владельца на тестирование конструктора метаданных..."
                rows={3}
                className="text-xs rounded-lg bg-background/50"
                required
              />
              <p className="text-[10px] text-muted-foreground">
                Введенных символов: {reason.trim().length} / 10 минимум
              </p>
            </div>

            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => setConfirmingFlag(null)}
                disabled={isSaving}
                className="h-9 text-xs rounded-lg font-semibold"
              >
                Отмена
              </Button>
              <Button
                type="submit"
                disabled={isSaving || reason.trim().length < 10}
                className={`h-9 text-xs rounded-lg font-bold ${
                  confirmingFlag?.targetEnabled ? 'bg-primary text-primary-foreground' : 'bg-destructive text-destructive-foreground'
                }`}
              >
                {isSaving ? 'Сохранение...' : confirmingFlag?.targetEnabled ? 'Включить флаг' : 'Выключить флаг'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
};
