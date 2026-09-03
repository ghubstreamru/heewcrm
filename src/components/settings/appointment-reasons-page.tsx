import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Calendar,
  Check,
  Clock,
  Filter,
  Globe,
  Info,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Stethoscope,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

export interface AppointmentReason {
  id: number;
  name: string;
  code: string;
  defaultDurationMinutes: number;
  color: string;
  description: string;
  technicalCode?: string;
  status: 'active' | 'archived';
  sortOrder: number;
  allowedSpecializations: string[];
  allowedDoctorIds: number[];
  requiredResources: string[];
  patientPreparation: string;
  internalInstructions: string;
  onlineBookingEnabled: boolean;
}

interface Doctor {
  id: number;
  name: string;
}

interface ClinicResource {
  id: number;
  name: string;
  type?: string;
}

interface ReasonForm {
  name: string;
  code: string;
  defaultDurationMinutes: number;
  color: string;
  description: string;
  sortOrder: number;
  allowedDoctorIds: number[];
  allowedSpecializations: string[];
  requiredResources: string[];
  patientPreparation: string;
  internalInstructions: string;
  onlineBookingEnabled: boolean;
}

const emptyForm = (): ReasonForm => ({
  name: '',
  code: '',
  defaultDurationMinutes: 30,
  color: '#0f766e',
  description: '',
  sortOrder: 10,
  allowedDoctorIds: [],
  allowedSpecializations: [],
  requiredResources: [],
  patientPreparation: '',
  internalInstructions: '',
  onlineBookingEnabled: true,
});

const durationPresets = [15, 20, 30, 45, 60, 90, 120];

const durationLabels: Record<string, string> = {
  all: 'Все длительности',
  quick: 'До 20 минут',
  standard: '30 минут',
  long: 'От 45 минут',
};

const curatedColors: Array<{ hex: string; label: string }> = [
  { hex: '#0f766e', label: 'Тил' },
  { hex: '#2563eb', label: 'Сапфир' },
  { hex: '#16a34a', label: 'Изумруд' },
  { hex: '#d97706', label: 'Янтарь' },
  { hex: '#dc2626', label: 'Рубин' },
  { hex: '#7c3aed', label: 'Лаванда' },
  { hex: '#db2777', label: 'Малина' },
  { hex: '#0891b2', label: 'Морской' },
  { hex: '#475569', label: 'Сланец' },
  { hex: '#18181b', label: 'Графит' },
];

const availableSpecializations = [
  'Терапия',
  'Хирургия',
  'Дерматология',
  'Офтальмология',
  'Кардиология',
  'УЗИ-диагностика',
  'Рентгенология',
  'Стоматология',
  'Анестезиология',
  'Вакцинация',
  'Экстренная помощь',
];

const quickPreparationSnippets = [
  'Голодная диета 10-12 часов перед приемом (вода без ограничений).',
  'Натощак, без корма и воды за 2 часа до исследования.',
  'Не мочить шерсть и не обрабатывать поражения за 3 дня до соскоба.',
  'С собой иметь ветеринарный паспорт животного.',
  'Кошкам — в плотной переноске, собакам — на поводке и в наморднике.',
];

function slugify(text: string): string {
  const ru: Record<string, string> = {
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y',
    к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f',
    х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
  };
  return text
    .toLowerCase()
    .split('')
    .map((char) => ru[char] || char)
    .join('')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36);
}

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: 'same-origin', ...options });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || 'Ошибка запроса');
  return payload;
}

export function AppointmentReasonsPage() {
  const [items, setItems] = useState<AppointmentReason[]>([]);
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [resources, setResources] = useState<ClinicResource[]>([]);
  const [loading, setLoading] = useState(true);

  // Search & Filter
  const [searchQuery, setSearchQuery] = useState('');
  const [durationFilter, setDurationFilter] = useState<'all' | 'quick' | 'standard' | 'long'>('all');
  const [showArchived, setShowArchived] = useState(false);

  // Dialog & Form
  const [open, setOpen] = useState(false);
  const [dialogTab, setDialogTab] = useState<'general' | 'staff' | 'instructions'>('general');
  const [editing, setEditing] = useState<AppointmentReason | null>(null);
  const [form, setForm] = useState<ReasonForm>(emptyForm());
  const [saving, setSaving] = useState(false);
  const [customResourceInput, setCustomResourceInput] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [reasonsData, optionsData, resourcesData] = await Promise.all([
        api<{ items: AppointmentReason[] }>('/api/appointment-reasons?includeArchived=true'),
        api<{ doctors: Doctor[] }>('/api/appointments/options').catch(() => ({ doctors: [] })),
        api<{ items: ClinicResource[] }>('/api/resources?includeArchived=true').catch(() => ({ items: [] })),
      ]);
      setItems(
        reasonsData.items.map((item) => ({
          ...item,
          technicalCode: item.code,
        })),
      );
      setDoctors(optionsData.doctors || []);
      setResources(resourcesData.items || []);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Не удалось загрузить причины приёма');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Вычисление KPI инсайтов
  const activeItems = useMemo(() => items.filter((i) => i.status === 'active'), [items]);
  const stats = useMemo(() => {
    const total = activeItems.length;
    const avgDuration = total
      ? Math.round(activeItems.reduce((acc, i) => acc + (i.defaultDurationMinutes || 0), 0) / total)
      : 0;
    const onlineCount = activeItems.filter((i) => i.onlineBookingEnabled).length;
    const prepCount = activeItems.filter((i) => Boolean(i.patientPreparation?.trim())).length;
    return { total, avgDuration, onlineCount, prepCount };
  }, [activeItems]);

  // Фильтрация списка причин
  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      const matchesArchive = Boolean(item.status === 'archived') === showArchived;
      const matchesSearch =
        !searchQuery ||
        item.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.description?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.code?.toLowerCase().includes(searchQuery.toLowerCase());

      let matchesDuration = true;
      if (durationFilter === 'quick') matchesDuration = item.defaultDurationMinutes <= 20;
      else if (durationFilter === 'standard') matchesDuration = item.defaultDurationMinutes === 30;
      else if (durationFilter === 'long') matchesDuration = item.defaultDurationMinutes >= 45;

      return matchesArchive && matchesSearch && matchesDuration;
    });
  }, [items, showArchived, searchQuery, durationFilter]);

  // Открытие создания
  const startCreate = () => {
    setEditing(null);
    setForm(emptyForm());
    setDialogTab('general');
    setCustomResourceInput('');
    setOpen(true);
  };

  // Открытие редактирования
  const startEdit = (item: AppointmentReason) => {
    setEditing(item);
    setForm({
      name: item.name,
      code: item.technicalCode || item.code,
      defaultDurationMinutes: item.defaultDurationMinutes || 30,
      color: item.color || '#0f766e',
      description: item.description || '',
      sortOrder: item.sortOrder || 10,
      allowedDoctorIds: Array.isArray(item.allowedDoctorIds) ? item.allowedDoctorIds : [],
      allowedSpecializations: Array.isArray(item.allowedSpecializations) ? item.allowedSpecializations : [],
      requiredResources: Array.isArray(item.requiredResources) ? item.requiredResources : [],
      patientPreparation: item.patientPreparation || '',
      internalInstructions: item.internalInstructions || '',
      onlineBookingEnabled: Boolean(item.onlineBookingEnabled),
    });
    setDialogTab('general');
    setCustomResourceInput('');
    setOpen(true);
  };

  // Автогенерация кода при вводе названия (только при создании)
  const handleNameChange = (name: string) => {
    if (!editing && (!form.code || form.code === slugify(form.name))) {
      setForm((prev) => ({ ...prev, name, code: slugify(name) }));
    } else {
      setForm((prev) => ({ ...prev, name }));
    }
  };

  // Добавление кастомного ресурса
  const handleAddCustomResource = () => {
    const trimmed = customResourceInput.trim();
    if (!trimmed) return;
    if (!form.requiredResources.includes(trimmed)) {
      setForm((prev) => ({ ...prev, requiredResources: [...prev.requiredResources, trimmed] }));
    }
    setCustomResourceInput('');
  };

  // Сохранение
  const save = async () => {
    if (!form.name.trim()) {
      toast.error('Укажите название причины приёма');
      return;
    }
    const finalCode = form.code.trim() || slugify(form.name) || 'appointment_reason';

    setSaving(true);
    try {
      const body = {
        name: form.name.trim(),
        code: finalCode,
        defaultDurationMinutes: Number(form.defaultDurationMinutes) || 30,
        color: form.color,
        description: form.description.trim(),
        sortOrder: Number(form.sortOrder) || 10,
        allowedDoctorIds: form.allowedDoctorIds,
        allowedSpecializations: form.allowedSpecializations,
        requiredResources: form.requiredResources,
        patientPreparation: form.patientPreparation.trim(),
        internalInstructions: form.internalInstructions.trim(),
        onlineBookingEnabled: form.onlineBookingEnabled,
      };

      await api(editing ? `/api/appointment-reasons/${editing.id}` : '/api/appointment-reasons', {
        method: editing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      toast.success(editing ? 'Причина приёма обновлена' : 'Причина приёма успешно создана');
      setOpen(false);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Не удалось сохранить причину');
    } finally {
      setSaving(false);
    }
  };

  // Архивация / Восстановление
  const changeStatus = async (item: AppointmentReason) => {
    try {
      await api(
        item.status === 'active'
          ? `/api/appointment-reasons/${item.id}`
          : `/api/appointment-reasons/${item.id}/restore`,
        { method: item.status === 'active' ? 'DELETE' : 'POST' },
      );
      toast.success(item.status === 'active' ? 'Причина отправлена в архив' : 'Причина восстановлена в расписании');
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Не удалось изменить статус');
    }
  };

  return (
    <div className="space-y-6 pb-20">
      {/* 1. ШАПКА РАЗДЕЛА */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-foreground">Причины приема</h1>
          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
            Диспетчер слотов расписания, таймингов приёма, бронирования кабинетов и памяток для владельцев
          </p>
        </div>
        <Button onClick={startCreate} size="sm" className="gap-1.5 shadow-xs self-start sm:self-auto">
          <Plus className="size-4" /> Новая причина
        </Button>
      </div>

      {/* 2. ПАНЕЛЬ МЕТРИК РАСПИСАНИЯ (KPI CARDS) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <Card className="border-border/60 shadow-xs bg-card/60">
          <CardContent className="p-4 flex items-center gap-3">
            <div className="size-10 rounded-xl bg-primary/10 text-primary grid place-items-center shrink-0">
              <Calendar className="size-5" />
            </div>
            <div>
              <div className="text-2xl font-bold tracking-tight text-foreground">{stats.total}</div>
              <div className="text-xs text-muted-foreground">Активных слотов</div>
            </div>
          </CardContent>
        </Card>

        <Card className="border-border/60 shadow-xs bg-card/60">
          <CardContent className="p-4 flex items-center gap-3">
            <div className="size-10 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 grid place-items-center shrink-0">
              <Clock className="size-5" />
            </div>
            <div>
              <div className="text-2xl font-bold tracking-tight text-foreground">{stats.avgDuration} мин</div>
              <div className="text-xs text-muted-foreground">Средний тайминг</div>
            </div>
          </CardContent>
        </Card>

        <Card className="border-border/60 shadow-xs bg-card/60">
          <CardContent className="p-4 flex items-center gap-3">
            <div className="size-10 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 grid place-items-center shrink-0">
              <Globe className="size-5" />
            </div>
            <div>
              <div className="text-2xl font-bold tracking-tight text-foreground">{stats.onlineCount}</div>
              <div className="text-xs text-muted-foreground">В онлайн-записи</div>
            </div>
          </CardContent>
        </Card>

        <Card className="border-border/60 shadow-xs bg-card/60">
          <CardContent className="p-4 flex items-center gap-3">
            <div className="size-10 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 grid place-items-center shrink-0">
              <Info className="size-5" />
            </div>
            <div>
              <div className="text-2xl font-bold tracking-tight text-foreground">{stats.prepCount}</div>
              <div className="text-xs text-muted-foreground">С памяткой подготовки</div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* 3. ПАНЕЛЬ ПОИСКА И ФИЛЬТРОВ */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-card p-3 rounded-2xl border border-border/60 shadow-xs">
        <div className="flex flex-1 items-center gap-2 max-w-md">
          <div className="relative w-full">
            <Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" />
            <Input
              placeholder="Поиск по названию, коду или памятке..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-9 pl-9 text-xs"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Фильтр по таймингу */}
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Filter className="size-3.5" />
            <Select
              value={durationFilter}
              onValueChange={(v) => v && setDurationFilter(v as typeof durationFilter)}
            >
              <SelectTrigger className="h-8 text-xs w-36">
                <SelectValue>
                  {durationLabels[durationFilter]}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all" className="text-xs">Все длительности</SelectItem>
                <SelectItem value="quick" className="text-xs">До 20 минут</SelectItem>
                <SelectItem value="standard" className="text-xs">30 минут</SelectItem>
                <SelectItem value="long" className="text-xs">От 45 минут</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Переключатель Активные / Архив */}
          <div className="flex rounded-lg bg-muted p-0.5 text-xs border border-border/40">
            <button
              type="button"
              onClick={() => setShowArchived(false)}
              className={cn(
                'px-3 py-1 rounded-md font-medium transition-colors',
                !showArchived ? 'bg-background shadow-xs text-foreground font-semibold' : 'text-muted-foreground',
              )}
            >
              Активные ({items.filter((i) => i.status === 'active').length})
            </button>
            <button
              type="button"
              onClick={() => setShowArchived(true)}
              className={cn(
                'px-3 py-1 rounded-md font-medium transition-colors',
                showArchived ? 'bg-background shadow-xs text-foreground font-semibold' : 'text-muted-foreground',
              )}
            >
              Архив ({items.filter((i) => i.status === 'archived').length})
            </button>
          </div>
        </div>
      </div>

      {/* 4. СПИСОК КЛИНИЧЕСКИХ КАРТОЧЕК */}
      {loading ? (
        <div className="flex h-44 items-center justify-center text-xs text-muted-foreground rounded-2xl border border-dashed">
          <Loader2 className="mr-2 size-4 animate-spin" /> Загрузка справочника причин приёма…
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="py-16 text-center text-xs text-muted-foreground rounded-2xl border border-dashed bg-muted/10 p-6">
          {searchQuery || durationFilter !== 'all'
            ? 'По заданным фильтрам причины не найдены. Сбросьте поиск.'
            : showArchived
              ? 'В архиве нет деактивированных причин приёма.'
              : 'Справочник пуст. Нажмите «Новая причина», чтобы настроить слоты приёма клиники.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredItems.map((item) => {
            const isArchived = item.status === 'archived';
            const hasPreparation = Boolean(item.patientPreparation?.trim());
            const hasInstructions = Boolean(item.internalInstructions?.trim());
            const doctorsCount = item.allowedDoctorIds?.length || 0;
            const resourcesCount = item.requiredResources?.length || 0;

            return (
              <div
                key={item.id}
                className={cn(
                  'rounded-2xl border p-4.5 flex flex-col justify-between transition-all bg-card',
                  isArchived
                    ? 'border-border/40 bg-muted/20 opacity-70'
                    : 'border-border/70 hover:border-primary/40 hover:shadow-xs',
                )}
              >
                <div>
                  {/* Верхняя строка карточки */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      {/* Цветовой маркер расписания */}
                      <span
                        className="mt-0.5 size-4 rounded-full shrink-0 ring-2 ring-offset-2 ring-offset-background"
                        style={{ backgroundColor: item.color }}
                        title={`Цвет слота в календаре: ${item.color}`}
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-bold text-sm text-foreground leading-tight">{item.name}</h3>
                          {isArchived && (
                            <span className="rounded px-1.5 py-0.2 bg-zinc-500/10 border border-zinc-500/20 font-mono text-[10px] text-zinc-600 dark:text-zinc-400 font-bold">
                              [В АРХИВЕ]
                            </span>
                          )}
                        </div>
                        {item.description ? (
                          <p className="text-xs text-muted-foreground line-clamp-2 mt-1">{item.description}</p>
                        ) : null}
                      </div>
                    </div>

                    {/* Кнопки действий */}
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => startEdit(item)}
                        className="size-8 p-0 text-muted-foreground hover:text-foreground"
                        title="Редактировать параметры слота"
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => changeStatus(item)}
                        className="size-8 p-0 text-muted-foreground hover:text-destructive"
                        title={isArchived ? 'Восстановить в расписании' : 'Отправить в архив'}
                      >
                        {isArchived ? <RotateCcw className="size-3.5" /> : <Archive className="size-3.5" />}
                      </Button>
                    </div>
                  </div>

                  {/* Клинические бейджи и теги */}
                  <div className="flex flex-wrap items-center gap-1.5 my-3 pt-1 border-t border-border/40 text-[11px]">
                    {/* Длительность слота */}
                    <span className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 font-medium text-foreground">
                      <Clock className="size-3 text-muted-foreground" />
                      <span>{item.defaultDurationMinutes} мин</span>
                    </span>

                    {/* Онлайн-запись */}
                    {item.onlineBookingEnabled ? (
                      <span className="inline-flex items-center gap-1 rounded-md bg-blue-500/10 border border-blue-500/20 px-2 py-0.5 font-medium text-blue-700 dark:text-blue-400">
                        <Globe className="size-3" />
                        <span>Онлайн-запись</span>
                      </span>
                    ) : null}

                    {/* Требуемые ресурсы / кабинеты */}
                    {resourcesCount > 0 ? (
                      <span className="inline-flex items-center gap-1 rounded-md bg-purple-500/10 border border-purple-500/20 px-2 py-0.5 font-medium text-purple-700 dark:text-purple-400">
                        <Stethoscope className="size-3" />
                        <span>{item.requiredResources.join(', ')}</span>
                      </span>
                    ) : null}

                    {/* Ограничение по докторам */}
                    <span className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-muted-foreground">
                      <Users className="size-3" />
                      <span>
                        {doctorsCount === 0
                          ? 'Все врачи'
                          : `${doctorsCount} ${doctorsCount === 1 ? 'врач' : doctorsCount < 5 ? 'врача' : 'врачей'}`}
                      </span>
                    </span>

                    {/* Метка памятки по подготовке */}
                    {hasPreparation && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 text-amber-700 dark:text-amber-400 font-medium">
                        <Info className="size-3" />
                        <span>Диета / Подготовка</span>
                      </span>
                    )}

                    {/* Метка инструкции для персонала */}
                    {hasInstructions && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-zinc-500/10 border border-zinc-500/20 px-2 py-0.5 text-zinc-600 dark:text-zinc-400 font-medium">
                        <span>Чек-лист</span>
                      </span>
                    )}
                  </div>

                  {/* Памятка для владельца (превью) */}
                  {hasPreparation ? (
                    <div className="rounded-xl bg-muted/30 border border-border/50 p-2.5 text-xs text-foreground/80 flex items-start gap-2 mb-2">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400 shrink-0 mt-0.5">
                        Памятка:
                      </span>
                      <span className="line-clamp-2 text-muted-foreground">{item.patientPreparation}</span>
                    </div>
                  ) : null}

                  {/* Инструкция для ассистента (превью) */}
                  {hasInstructions ? (
                    <div className="rounded-xl bg-muted/20 border border-border/40 p-2.5 text-xs text-foreground/80 flex items-start gap-2 mb-2">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 shrink-0 mt-0.5">
                        Регламент:
                      </span>
                      <span className="line-clamp-2 text-muted-foreground">{item.internalInstructions}</span>
                    </div>
                  ) : null}
                </div>

                {/* Подвал карточки: порядок и технический код */}
                <div className="flex items-center justify-between text-[10px] text-muted-foreground pt-2 border-t border-border/30">
                  <span className="font-mono">Код: {item.technicalCode || item.code}</span>
                  <span>Порядок в списке: {item.sortOrder}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 5. МОДАЛЬНОЕ ОКНО СОЗДАНИЯ / РЕДАКТИРОВАНИЯ С 3 ВКЛАДКАМИ */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editing ? `Редактировать: ${editing.name}` : 'Новая причина приёма'}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Настройка длительности визита, бронирования кабинетов и регламентов подготовки пациента.
            </DialogDescription>
          </DialogHeader>

          <Tabs value={dialogTab} onValueChange={(v) => setDialogTab(v as typeof dialogTab)} className="pt-1">
            <TabsList className="bg-muted/70 p-1 border border-border/40 w-full grid grid-cols-3 text-xs">
              <TabsTrigger value="general" className="text-xs py-1.5">
                Основные параметры
              </TabsTrigger>
              <TabsTrigger value="staff" className="text-xs py-1.5">
                Врачи и кабинеты
              </TabsTrigger>
              <TabsTrigger value="instructions" className="text-xs py-1.5">
                Памятки и чек-листы
              </TabsTrigger>
            </TabsList>

            {/* ВКЛАДКА 1: ОСНОВНЫЕ ПАРАМЕТРЫ */}
            <TabsContent value="general" className="space-y-4 pt-4">
              <div className="space-y-1.5">
                <Label htmlFor="reason-name" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Название причины приёма *
                </Label>
                <Input
                  id="reason-name"
                  placeholder="Первичный терапевтический приём"
                  value={form.name}
                  onChange={(e) => handleNameChange(e.target.value)}
                  className="font-medium"
                />
              </div>

              {/* Длительность визита с быстрыми пресетами */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="reason-duration" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Длительность приёма в расписании (мин) *
                  </Label>
                  <span className="font-mono text-xs font-bold text-primary">
                    {form.defaultDurationMinutes} мин
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {durationPresets.map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, defaultDurationMinutes: mins }))}
                      className={cn(
                        'px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors',
                        form.defaultDurationMinutes === mins
                          ? 'bg-primary text-primary-foreground border-primary font-semibold shadow-xs'
                          : 'border-border/60 hover:bg-muted text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {mins} мин
                    </button>
                  ))}
                  <Input
                    id="reason-duration"
                    type="number"
                    min="5"
                    max="480"
                    value={form.defaultDurationMinutes}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, defaultDurationMinutes: Number(e.target.value) || 30 }))
                    }
                    className="w-20 h-7 text-xs font-mono ml-auto"
                  />
                </div>
              </div>

              {/* Цвет карточки в расписании */}
              <div className="space-y-2">
                <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Цвет маркера в календаре
                </Label>
                <div className="flex flex-wrap items-center gap-2">
                  {curatedColors.map((c) => {
                    const isSelected = form.color.toLowerCase() === c.hex.toLowerCase();
                    return (
                      <button
                        key={c.hex}
                        type="button"
                        onClick={() => setForm((prev) => ({ ...prev, color: c.hex }))}
                        style={{ backgroundColor: c.hex }}
                        className={cn(
                          'size-7 rounded-full transition-transform flex items-center justify-center cursor-pointer',
                          isSelected ? 'ring-2 ring-primary ring-offset-2 scale-110' : 'hover:scale-105',
                        )}
                        title={`${c.label} (${c.hex})`}
                      >
                        {isSelected && <Check className="size-3.5 text-white stroke-[3]" />}
                      </button>
                    );
                  })}
                  <Input
                    value={form.color}
                    onChange={(e) => setForm((prev) => ({ ...prev, color: e.target.value }))}
                    className="w-24 h-7 text-xs font-mono text-center ml-2"
                    placeholder="#0f766e"
                  />
                </div>
              </div>

              {/* Описание */}
              <div className="space-y-1.5">
                <Label htmlFor="reason-desc" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Описание для персонала / клиентов
                </Label>
                <Textarea
                  id="reason-desc"
                  placeholder="Осмотр животного, сбор анамнеза, термометрия, назначение плана обследования..."
                  value={form.description}
                  onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
                  rows={2}
                  className="text-xs"
                />
              </div>

              {/* Онлайн запись и сортировка */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div className="rounded-xl border p-3 flex items-center justify-between gap-2 bg-muted/20">
                  <div>
                    <Label htmlFor="online-switch" className="text-xs font-medium cursor-pointer block">
                      Онлайн-запись
                    </Label>
                    <span className="text-[11px] text-muted-foreground">
                      Доступно на сайте и в виджете
                    </span>
                  </div>
                  <Switch
                    id="online-switch"
                    checked={form.onlineBookingEnabled}
                    onCheckedChange={(v) => setForm((prev) => ({ ...prev, onlineBookingEnabled: v }))}
                  />
                </div>

                <div className="rounded-xl border p-3 flex items-center justify-between gap-2 bg-muted/20">
                  <div>
                    <Label htmlFor="sort-order" className="text-xs font-medium block">
                      Порядок в списке
                    </Label>
                    <span className="text-[11px] text-muted-foreground">Приоритет в выпадающем меню</span>
                  </div>
                  <Input
                    id="sort-order"
                    type="number"
                    value={form.sortOrder}
                    onChange={(e) => setForm((prev) => ({ ...prev, sortOrder: Number(e.target.value) || 0 }))}
                    className="w-16 h-8 text-xs font-mono text-center"
                  />
                </div>
              </div>

              {/* Внутренний код */}
              <div className="space-y-1 pt-1">
                <Label htmlFor="reason-code" className="text-[11px] text-muted-foreground flex items-center justify-between">
                  <span>Системный код (идентификатор API)</span>
                  <span className="font-mono text-[10px] text-muted-foreground">a-z, 0-9, _</span>
                </Label>
                <Input
                  id="reason-code"
                  value={form.code}
                  onChange={(e) => setForm((prev) => ({ ...prev, code: e.target.value.toLowerCase() }))}
                  placeholder="primary_exam"
                  className="h-8 text-xs font-mono bg-muted/30"
                />
              </div>
            </TabsContent>

            {/* ВКЛАДКА 2: ВРАЧИ И КАБИНЕТЫ */}
            <TabsContent value="staff" className="space-y-4 pt-4">
              {/* Допустимые доктора */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Допущенные врачи
                  </Label>
                  <span className="text-[11px] text-muted-foreground">
                    {form.allowedDoctorIds.length === 0
                      ? 'Доступны все врачи клиники'
                      : `Выбрано: ${form.allowedDoctorIds.length}`}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5 p-3 rounded-xl border bg-muted/20 max-h-44 overflow-y-auto">
                  <button
                    type="button"
                    onClick={() => setForm((prev) => ({ ...prev, allowedDoctorIds: [] }))}
                    className={cn(
                      'px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors',
                      form.allowedDoctorIds.length === 0
                        ? 'bg-primary text-primary-foreground border-primary font-semibold shadow-xs'
                        : 'border-border/60 hover:bg-muted text-muted-foreground hover:text-foreground',
                    )}
                  >
                    Все врачи клиники
                  </button>
                  {doctors.map((doc) => {
                    const selected = form.allowedDoctorIds.includes(doc.id);
                    return (
                      <button
                        key={doc.id}
                        type="button"
                        onClick={() =>
                          setForm((prev) => ({
                            ...prev,
                            allowedDoctorIds: selected
                              ? prev.allowedDoctorIds.filter((id) => id !== doc.id)
                              : [...prev.allowedDoctorIds, doc.id],
                          }))
                        }
                        className={cn(
                          'px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors',
                          selected
                            ? 'bg-primary text-primary-foreground border-primary font-semibold shadow-xs'
                            : 'border-border/60 hover:bg-muted text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {doc.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Необходимые ресурсы и кабинеты */}
              <div className="space-y-2">
                <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Необходимые кабинеты и оснащение
                </Label>
                <p className="text-xs text-muted-foreground">
                  CRM не позволит записать прием, если требуемый кабинет уже занят другой процедурой.
                </p>

                {/* Выбор из справочника ресурсов */}
                <div className="flex flex-wrap gap-1.5 p-3 rounded-xl border bg-muted/20">
                  {resources.length > 0 ? (
                    resources.map((res) => {
                      const selected = form.requiredResources.includes(res.name);
                      return (
                        <button
                          key={res.id}
                          type="button"
                          onClick={() =>
                            setForm((prev) => ({
                              ...prev,
                              requiredResources: selected
                                ? prev.requiredResources.filter((r) => r !== res.name)
                                : [...prev.requiredResources, res.name],
                            }))
                          }
                          className={cn(
                            'px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors',
                            selected
                              ? 'bg-purple-600 text-white border-purple-600 font-semibold shadow-xs'
                              : 'border-border/60 hover:bg-muted text-muted-foreground hover:text-foreground',
                          )}
                        >
                          {res.name}
                        </button>
                      );
                    })
                  ) : (
                    <span className="text-xs text-muted-foreground">
                      Кабинеты не созданы в разделе «Кабинеты и ресурсы». Вы можете ввести название вручную ниже.
                    </span>
                  )}
                </div>

                {/* Добавление произвольного ресурса вручную */}
                <div className="flex items-center gap-2 pt-1">
                  <Input
                    placeholder="Добавить кабинет/оборудование вручную (например: УЗИ, Рентген)..."
                    value={customResourceInput}
                    onChange={(e) => setCustomResourceInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddCustomResource();
                      }
                    }}
                    className="h-8 text-xs"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleAddCustomResource}
                    className="h-8 text-xs shrink-0"
                  >
                    Добавить
                  </Button>
                </div>

                {/* Выбранные ресурсы */}
                {form.requiredResources.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-1">
                    {form.requiredResources.map((res) => (
                      <span
                        key={res}
                        className="inline-flex items-center gap-1 rounded-md bg-purple-500/10 border border-purple-500/20 px-2 py-0.5 text-xs text-purple-700 dark:text-purple-300 font-medium"
                      >
                        <span>{res}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setForm((prev) => ({
                              ...prev,
                              requiredResources: prev.requiredResources.filter((r) => r !== res),
                            }))
                          }
                          className="hover:text-destructive cursor-pointer"
                        >
                          <X className="size-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Специализации врачей */}
              <div className="space-y-2">
                <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Клинические специализации
                </Label>
                <div className="flex flex-wrap gap-1.5 p-3 rounded-xl border bg-muted/20">
                  {availableSpecializations.map((spec) => {
                    const selected = form.allowedSpecializations.includes(spec);
                    return (
                      <button
                        key={spec}
                        type="button"
                        onClick={() =>
                          setForm((prev) => ({
                            ...prev,
                            allowedSpecializations: selected
                              ? prev.allowedSpecializations.filter((s) => s !== spec)
                              : [...prev.allowedSpecializations, spec],
                          }))
                        }
                        className={cn(
                          'px-2 py-0.5 rounded-full border text-[11px] font-medium transition-colors',
                          selected
                            ? 'bg-primary/10 border-primary/40 text-primary font-semibold'
                            : 'border-border/60 hover:bg-muted text-muted-foreground',
                        )}
                      >
                        {spec}
                      </button>
                    );
                  })}
                </div>
              </div>
            </TabsContent>

            {/* ВКЛАДКА 3: ПАМЯТКИ И РЕГЛАМЕНТЫ */}
            <TabsContent value="instructions" className="space-y-4 pt-4">
              {/* Памятка владельцу */}
              <div className="space-y-2">
                <Label htmlFor="patient-prep" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground block">
                  Памятка для владельца пациента (Подготовка к визиту)
                </Label>
                <p className="text-xs text-muted-foreground">
                  Отправляется владельцу в подтверждении записи (SMS / WhatsApp) и отображается регистратору при звонке.
                </p>

                {/* Быстрые заготовки в 1 клик */}
                <div className="space-y-1.5">
                  <span className="text-[11px] font-medium text-muted-foreground flex items-center gap-1">
                    <Sparkles className="size-3 text-primary" /> Быстрые заготовки в 1 клик:
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {quickPreparationSnippets.map((snippet) => (
                      <button
                        key={snippet}
                        type="button"
                        onClick={() =>
                          setForm((prev) => ({
                            ...prev,
                            patientPreparation: prev.patientPreparation
                              ? `${prev.patientPreparation}\n${snippet}`
                              : snippet,
                          }))
                        }
                        className="text-left text-[10px] rounded-md border border-border/50 bg-muted/40 hover:bg-muted px-2 py-1 text-muted-foreground hover:text-foreground transition-colors"
                      >
                        + {snippet}
                      </button>
                    ))}
                  </div>
                </div>

                <Textarea
                  id="patient-prep"
                  placeholder="Голодная диета 10-12 часов. Допускается вода без ограничений. С собой иметь ветпаспорт..."
                  value={form.patientPreparation}
                  onChange={(e) => setForm((prev) => ({ ...prev, patientPreparation: e.target.value }))}
                  rows={3}
                  className="text-xs"
                />
              </div>

              {/* Внутренняя инструкция для ассистента */}
              <div className="space-y-1.5 pt-2">
                <Label htmlFor="internal-inst" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground block">
                  Инструкция для регистратора и ассистента врача
                </Label>
                <p className="text-xs text-muted-foreground">
                  Внутренний регламент: что приготовить на процедурный стол, кого предупредить в смене.
                </p>
                <Textarea
                  id="internal-inst"
                  placeholder="Подготовить стерильный лоток, машинку для стрижки шерсти, гель для УЗИ..."
                  value={form.internalInstructions}
                  onChange={(e) => setForm((prev) => ({ ...prev, internalInstructions: e.target.value }))}
                  rows={3}
                  className="text-xs"
                />
              </div>
            </TabsContent>
          </Tabs>

          <DialogFooter className="gap-2 sm:gap-0 pt-2 border-t">
            <Button variant="outline" onClick={() => setOpen(false)}>
              Отмена
            </Button>
            <Button onClick={save} disabled={saving || !form.name.trim()} className="gap-1.5 shadow-xs">
              {saving ? <Loader2 className="size-3.5 animate-spin" /> : null}
              {editing ? 'Сохранить изменения' : 'Создать причину приёма'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
