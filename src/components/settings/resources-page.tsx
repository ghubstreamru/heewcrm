import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Bone,
  Building2,
  Clock,
  Cpu,
  DoorOpen,
  Filter,
  FlaskConical,
  Layers,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  RotateCcw,
  Scan,
  Scissors,
  Search,
  Sparkles,
  Stethoscope,
  Trash2,
  Users,
  Wrench,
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
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

type ResourceStatus = 'available' | 'unavailable' | 'maintenance';

interface Resource {
  id: number;
  branchId: number;
  name: string;
  resourceType: string;
  description: string;
  capacity: number;
  status: 'active' | 'archived';
  operationalStatus: ResourceStatus;
  sortOrder: number;
}

interface Branch {
  id: number;
  name: string;
}

interface Interval {
  id: number;
  resourceId: number;
  startsAt: string;
  endsAt: string;
  intervalType: ResourceStatus;
  note: string;
}

type Form = Omit<Resource, 'id' | 'status'>;

interface ResourceTypeMeta {
  type: string;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  badgeClass: string;
}

const resourceTypesMeta: ResourceTypeMeta[] = [
  {
    type: 'room',
    label: 'Кабинет приёма',
    description: 'Терапевтический или процедурный смотровой кабинет',
    icon: DoorOpen,
    badgeClass: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20',
  },
  {
    type: 'operating_room',
    label: 'Операционная',
    description: 'Хирургический блок, операционный стол, наркозная зона',
    icon: Scissors,
    badgeClass: 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/20',
  },
  {
    type: 'ultrasound',
    label: 'Кабинет УЗИ',
    description: 'Ультразвуковой диагностический сканер и смотровая зона',
    icon: Scan,
    badgeClass: 'bg-sky-500/10 text-sky-700 dark:text-sky-400 border-sky-500/20',
  },
  {
    type: 'xray',
    label: 'Рентген-кабинет',
    description: 'Рентгеновская установка с защитным экраном',
    icon: Bone,
    badgeClass: 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20',
  },
  {
    type: 'laboratory',
    label: 'Лаборатория',
    description: 'Анализаторы крови, микроскопия, центрифуга',
    icon: FlaskConical,
    badgeClass: 'bg-purple-500/10 text-purple-700 dark:text-purple-400 border-purple-500/20',
  },
  {
    type: 'equipment',
    label: 'Оборудование',
    description: 'Мобильный аппарат, кардиомонитор, концентратор кислорода',
    icon: Cpu,
    badgeClass: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 border-indigo-500/20',
  },
  {
    type: 'other',
    label: 'Прочее',
    description: 'Вспомогательные помещения и посты клиники',
    icon: Building2,
    badgeClass: 'bg-zinc-500/10 text-zinc-700 dark:text-zinc-400 border-zinc-500/20',
  },
];

const typesRecord: Record<string, string> = Object.fromEntries(
  resourceTypesMeta.map((item) => [item.type, item.label]),
);

const statuses: Record<ResourceStatus, { label: string; badgeClass: string }> = {
  available: {
    label: 'Готов к приёму',
    badgeClass: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20',
  },
  maintenance: {
    label: 'Обслуживание / ТО',
    badgeClass: 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20',
  },
  unavailable: {
    label: 'Временно недоступен',
    badgeClass: 'bg-zinc-500/10 text-zinc-600 dark:text-zinc-400 border-zinc-500/20',
  },
};

const starterPack = [
  {
    name: 'Кабинет терапевтического приёма №1',
    resourceType: 'room',
    capacity: 1,
    description: 'Первичный и повторный прием животных, смотровой стол, весы',
    sortOrder: 10,
  },
  {
    name: 'Кабинет приёма №2 (Вакцинация)',
    resourceType: 'room',
    capacity: 1,
    description: 'Процедурный кабинет для вакцинации, чипирования и обработок',
    sortOrder: 20,
  },
  {
    name: 'Кабинет УЗИ-диагностики',
    resourceType: 'ultrasound',
    capacity: 1,
    description: 'УЗ-сканер экспертного класса с датчиками брюшной полости и сердца',
    sortOrder: 30,
  },
  {
    name: 'Операционный блок',
    resourceType: 'operating_room',
    capacity: 1,
    description: 'Стерильная хирургическая операционная с наркозно-дыхательным аппаратом',
    sortOrder: 40,
  },
  {
    name: 'Рентген-кабинет',
    resourceType: 'xray',
    capacity: 1,
    description: 'Цифровая рентгеновская установка со свинцовой защитой',
    sortOrder: 50,
  },
];

const blank = (branchId = 0): Form => ({
  branchId,
  name: '',
  resourceType: 'room',
  description: '',
  capacity: 1,
  operationalStatus: 'available',
  sortOrder: 10,
});

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: 'same-origin', ...options });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Ошибка запроса');
  return data;
}

export function ResourcesPage() {
  const [items, setItems] = useState<Resource[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [branchFilter, setBranchFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [showArchived, setShowArchived] = useState(false);

  // Dialog for create/edit
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Resource | null>(null);
  const [form, setForm] = useState<Form>(blank());
  const [saving, setSaving] = useState(false);
  const [creatingStarterPack, setCreatingStarterPack] = useState(false);

  // Maintenance schedule modal
  const [scheduleFor, setScheduleFor] = useState<Resource | null>(null);
  const [intervals, setIntervals] = useState<Interval[]>([]);
  const [loadingIntervals, setLoadingIntervals] = useState(false);
  const [interval, setInterval] = useState({
    startsAt: '',
    endsAt: '',
    intervalType: 'maintenance' as ResourceStatus,
    note: '',
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [resources, branchData] = await Promise.all([
        api<{ items: Resource[] }>('/api/resources?includeArchived=true'),
        api<{ items: Branch[] }>('/api/branches'),
      ]);
      setItems(resources.items || []);
      setBranches(branchData.items || []);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Не удалось загрузить ресурсы');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Вычисление KPI метрик
  const activeItems = useMemo(() => items.filter((i) => i.status === 'active'), [items]);
  const stats = useMemo(() => {
    const total = activeItems.length;
    const rooms = activeItems.filter((i) => i.resourceType === 'room').length;
    const spec = activeItems.filter((i) => ['operating_room', 'ultrasound', 'xray', 'laboratory', 'equipment'].includes(i.resourceType)).length;
    const maintenance = activeItems.filter((i) => i.operationalStatus === 'maintenance').length;
    return { total, rooms, spec, maintenance };
  }, [activeItems]);

  // Фильтрация списка ресурсов
  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      const matchesArchive = Boolean(item.status === 'archived') === showArchived;
      const matchesBranch = branchFilter === 'all' || String(item.branchId) === branchFilter;
      const matchesType = typeFilter === 'all' || item.resourceType === typeFilter;
      const matchesSearch =
        !searchQuery ||
        item.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.description?.toLowerCase().includes(searchQuery.toLowerCase());

      return matchesArchive && matchesBranch && matchesType && matchesSearch;
    });
  }, [items, showArchived, branchFilter, typeFilter, searchQuery]);

  const start = (item?: Resource) => {
    setEditing(item || null);
    setForm(
      item
        ? {
            branchId: item.branchId,
            name: item.name,
            resourceType: item.resourceType,
            description: item.description,
            capacity: item.capacity,
            operationalStatus: item.operationalStatus,
            sortOrder: item.sortOrder,
          }
        : blank(branches[0]?.id || 0),
    );
    setOpen(true);
  };

  const save = async () => {
    if (!form.name.trim()) {
      toast.error('Укажите название ресурса или кабинета');
      return;
    }
    if (!form.branchId) {
      toast.error('Выберите филиал клиники');
      return;
    }

    setSaving(true);
    try {
      await api(editing ? `/api/resources/${editing.id}` : '/api/resources', {
        method: editing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      toast.success(editing ? 'Ресурс обновлён' : 'Ресурс клиники создан');
      setOpen(false);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Не удалось сохранить ресурс');
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (item: Resource) => {
    try {
      if (item.status === 'active') {
        await api(`/api/resources/${item.id}`, { method: 'DELETE' });
        toast.success(`«${item.name}» перемещён в архив`);
      } else {
        await api(`/api/resources/${item.id}/restore`, { method: 'POST' });
        toast.success(`«${item.name}» восстановлен в клинике`);
      }
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Не удалось изменить статус');
    }
  };

  // Создание типового набора в 1 клик
  const createStarterPack = async () => {
    const targetBranchId = branches[0]?.id;
    if (!targetBranchId) {
      toast.error('Сначала создайте хотя бы один филиал клиники в настройках');
      return;
    }
    setCreatingStarterPack(true);
    try {
      for (const item of starterPack) {
        await api('/api/resources', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...item,
            branchId: targetBranchId,
            operationalStatus: 'available',
          }),
        });
      }
      toast.success('Создано 5 типовых ветеринарных кабинетов');
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Ошибка при создании стартового набора');
    } finally {
      setCreatingStarterPack(false);
    }
  };

  // Окно интервалов обслуживания
  const openSchedule = async (item: Resource) => {
    setScheduleFor(item);
    setLoadingIntervals(true);
    const from = new Date();
    from.setMonth(from.getMonth() - 1);
    const to = new Date();
    to.setFullYear(to.getFullYear() + 1);
    try {
      const data = await api<{ items: Interval[] }>(
        `/api/resource-schedules?resourceId=${item.id}&from=${from.toISOString()}&to=${to.toISOString()}`,
      );
      setIntervals(data.items || []);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Не удалось загрузить интервалы');
    } finally {
      setLoadingIntervals(false);
    }
  };

  // Быстрый пресет обслуживания
  const applyMaintenancePreset = (durationMinutes: number, note: string) => {
    const now = new Date();
    const end = new Date(now.getTime() + durationMinutes * 60000);
    // Format YYYY-MM-DDTHH:mm
    const toLocalIso = (d: Date) => {
      const pad = (n: number) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    };
    setInterval({
      startsAt: toLocalIso(now),
      endsAt: toLocalIso(end),
      intervalType: 'maintenance',
      note,
    });
  };

  const addInterval = async () => {
    if (!scheduleFor) return;
    if (!interval.startsAt || !interval.endsAt) {
      toast.error('Укажите дату и время начала и окончания');
      return;
    }
    try {
      await api('/api/resource-schedules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          resourceId: scheduleFor.id,
          startsAt: new Date(interval.startsAt).toISOString(),
          endsAt: new Date(interval.endsAt).toISOString(),
          intervalType: interval.intervalType,
          note: interval.note.trim(),
        }),
      });
      toast.success('Период обслуживания добавлен в расписание');
      setInterval({
        startsAt: '',
        endsAt: '',
        intervalType: 'maintenance',
        note: '',
      });
      await openSchedule(scheduleFor);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Не удалось добавить интервал');
    }
  };

  const removeInterval = async (id: number) => {
    if (!scheduleFor) return;
    try {
      await api(`/api/resource-schedules/${id}`, { method: 'DELETE' });
      toast.success('Интервал снят с расписания');
      await openSchedule(scheduleFor);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Не удалось удалить интервал');
    }
  };

  return (
    <div className="space-y-6 pb-20">
      {/* 1. ШАПКА РАЗДЕЛА */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-foreground">Кабинеты и ресурсы</h1>
          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
            Кабинеты приёма, хирургические блоки, аппараты УЗИ/рентген и периоды санитарной обработки
          </p>
        </div>
        <Button onClick={() => start()} size="sm" className="gap-1.5 shadow-xs self-start sm:self-auto">
          <Plus className="size-4" /> Добавить ресурс
        </Button>
      </div>

      {/* 2. ПАНЕЛЬ МЕТРИК КЛИНИКИ (KPI CARDS) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <Card className="border-border/60 shadow-xs bg-card/60">
          <CardContent className="p-4 flex items-center gap-3">
            <div className="size-10 rounded-xl bg-primary/10 text-primary grid place-items-center shrink-0">
              <Layers className="size-5" />
            </div>
            <div>
              <div className="text-2xl font-bold tracking-tight text-foreground">{stats.total}</div>
              <div className="text-xs text-muted-foreground">Всего ресурсов</div>
            </div>
          </CardContent>
        </Card>

        <Card className="border-border/60 shadow-xs bg-card/60">
          <CardContent className="p-4 flex items-center gap-3">
            <div className="size-10 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 grid place-items-center shrink-0">
              <DoorOpen className="size-5" />
            </div>
            <div>
              <div className="text-2xl font-bold tracking-tight text-foreground">{stats.rooms}</div>
              <div className="text-xs text-muted-foreground">Кабинетов приёма</div>
            </div>
          </CardContent>
        </Card>

        <Card className="border-border/60 shadow-xs bg-card/60">
          <CardContent className="p-4 flex items-center gap-3">
            <div className="size-10 rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400 grid place-items-center shrink-0">
              <Scan className="size-5" />
            </div>
            <div>
              <div className="text-2xl font-bold tracking-tight text-foreground">{stats.spec}</div>
              <div className="text-xs text-muted-foreground">Спец-аппараты и Оперблоки</div>
            </div>
          </CardContent>
        </Card>

        <Card className="border-border/60 shadow-xs bg-card/60">
          <CardContent className="p-4 flex items-center gap-3">
            <div className="size-10 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 grid place-items-center shrink-0">
              <Wrench className="size-5" />
            </div>
            <div>
              <div className="text-2xl font-bold tracking-tight text-foreground">{stats.maintenance}</div>
              <div className="text-xs text-muted-foreground">На обслуживании</div>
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
              placeholder="Поиск по названию или описанию..."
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
          {/* Фильтр по филиалу */}
          {branches.length > 1 && (
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <MapPin className="size-3.5" />
              <Select value={branchFilter} onValueChange={(v) => v && setBranchFilter(v)}>
                <SelectTrigger className="h-8 text-xs w-36">
                  <SelectValue>
                    {branchFilter === 'all'
                      ? 'Все филиалы'
                      : branches.find((b) => String(b.id) === branchFilter)?.name || branchFilter}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all" className="text-xs">Все филиалы</SelectItem>
                  {branches.map((b) => (
                    <SelectItem key={b.id} value={String(b.id)} className="text-xs">
                      {b.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {/* Фильтр по типу */}
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Filter className="size-3.5" />
            <Select value={typeFilter} onValueChange={(v) => v && setTypeFilter(v)}>
              <SelectTrigger className="h-8 text-xs w-36">
                <SelectValue>
                  {typeFilter === 'all' ? 'Все типы' : typesRecord[typeFilter] || typeFilter}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all" className="text-xs">Все типы</SelectItem>
                {resourceTypesMeta.map((t) => (
                  <SelectItem key={t.type} value={t.type} className="text-xs">
                    {t.label}
                  </SelectItem>
                ))}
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

      {/* 4. СПИСОК РЕСУРСОВ / КАРТОЧКИ */}
      {loading ? (
        <div className="flex h-44 items-center justify-center text-xs text-muted-foreground rounded-2xl border border-dashed">
          <Loader2 className="mr-2 size-4 animate-spin" /> Загрузка фонда ресурсов клиники…
        </div>
      ) : filteredItems.length === 0 ? (
        /* ИНТЕЛЛЕКТУАЛЬНЫЙ EMPTY STATE */
        <div className="rounded-2xl border border-dashed border-border/80 bg-muted/20 p-8 sm:p-12 text-center flex flex-col items-center justify-center space-y-4">
          <div className="size-14 rounded-2xl bg-primary/10 text-primary grid place-items-center shadow-xs">
            <Stethoscope className="size-7" />
          </div>
          <div className="max-w-md space-y-1">
            <h3 className="font-bold text-base text-foreground">
              {searchQuery || typeFilter !== 'all' || branchFilter !== 'all'
                ? 'Ресурсы не найдены'
                : showArchived
                  ? 'В архиве нет деактивированных ресурсов'
                  : 'Кабинеты и оборудование клиники ещё не настроены'}
            </h3>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {searchQuery || typeFilter !== 'all' || branchFilter !== 'all'
                ? 'Попробуйте сбросить параметры поиска и фильтрации.'
                : showArchived
                  ? 'Архивные ресурсы сохраняются в истории прошедших приёмов.'
                  : 'Ресурсы позволяют контролировать занятость кабинетов приёма, бронировать УЗИ и операционную без пересечений и автоматически учитывать санобработку.'}
            </p>
          </div>

          {!showArchived && !searchQuery && typeFilter === 'all' && branchFilter === 'all' && (
            <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
              <Button
                onClick={createStarterPack}
                disabled={creatingStarterPack}
                className="gap-2 text-xs font-semibold shadow-xs"
              >
                {creatingStarterPack ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Sparkles className="size-3.5" />
                )}
                Создать типовой комплект клиники
              </Button>
              <Button variant="outline" size="sm" onClick={() => start()} className="text-xs gap-1.5">
                <Plus className="size-3.5" /> Настроить вручную
              </Button>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredItems.map((item) => {
            const isArchived = item.status === 'archived';
            const typeMeta =
              resourceTypesMeta.find((t) => t.type === item.resourceType) || resourceTypesMeta[0];
            const TypeIcon = typeMeta.icon;
            const statusInfo = statuses[item.operationalStatus] || statuses.available;
            const branchName = branches.find((b) => b.id === item.branchId)?.name || 'Основной филиал';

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
                      {/* Иконка типа ресурса */}
                      <div className={cn('size-10 rounded-xl grid place-items-center shrink-0 border', typeMeta.badgeClass)}>
                        <TypeIcon className="size-5" />
                      </div>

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

                    {/* Быстрые действия */}
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => start(item)}
                        className="size-8 p-0 text-muted-foreground hover:text-foreground"
                        title="Редактировать параметры"
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => toggleStatus(item)}
                        className="size-8 p-0 text-muted-foreground hover:text-destructive"
                        title={isArchived ? 'Восстановить ресурс' : 'Отправить в архив'}
                      >
                        {isArchived ? <RotateCcw className="size-3.5" /> : <Archive className="size-3.5" />}
                      </Button>
                    </div>
                  </div>

                  {/* Бейджи оснащения и статуса */}
                  <div className="flex flex-wrap items-center gap-1.5 my-3 pt-1 border-t border-border/40 text-[11px]">
                    {/* Тип кабинета */}
                    <span className={cn('inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium border', typeMeta.badgeClass)}>
                      <span>{typeMeta.label}</span>
                    </span>

                    {/* Статус готовности */}
                    <span className={cn('inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium border', statusInfo.badgeClass)}>
                      <span className="size-1.5 rounded-full bg-current" />
                      <span>{statusInfo.label}</span>
                    </span>

                    {/* Филиал */}
                    <span className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-muted-foreground">
                      <MapPin className="size-3" />
                      <span>{branchName}</span>
                    </span>

                    {/* Вместимость */}
                    <span className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-muted-foreground">
                      <Users className="size-3" />
                      <span>
                        {item.capacity === 1 ? '1 пациент' : `${item.capacity} мест`}
                      </span>
                    </span>
                  </div>
                </div>

                {/* Подвал карточки: кнопка графика обслуживания и порядок */}
                <div className="flex items-center justify-between pt-2 border-t border-border/30 text-xs">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => openSchedule(item)}
                    className="h-7 text-xs gap-1.5 bg-background shadow-xs hover:bg-muted"
                  >
                    <Clock className="size-3 text-muted-foreground" />
                    <span>Санобработка и ТО</span>
                  </Button>

                  <span className="text-[10px] text-muted-foreground">
                    Порядок: {item.sortOrder}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 5. МОДАЛЬНОЕ ОКНО СОЗДАНИЯ / РЕДАКТИРОВАНИЯ РЕСУРСА */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editing ? `Редактировать: ${editing.name}` : 'Новый кабинет или оборудование'}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Настройка параметров рабочего пространства, вместимости и привязки к филиалу.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <Label htmlFor="res-name" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Название кабинета / оборудования *
              </Label>
              <Input
                id="res-name"
                placeholder="Кабинет приёма №1, Аппарат УЗИ Mindray..."
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="font-medium"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Филиал */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Филиал клиники *
                </Label>
                <Select
                  value={String(form.branchId || '')}
                  onValueChange={(v) => setForm({ ...form, branchId: Number(v) })}
                >
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue placeholder="Выберите филиал">
                      {branches.find((b) => b.id === form.branchId)?.name}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {branches.map((b) => (
                      <SelectItem key={b.id} value={String(b.id)} className="text-xs">
                        {b.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Тип ресурса */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Тип оснащения *
                </Label>
                <Select
                  value={form.resourceType}
                  onValueChange={(v) => v && setForm({ ...form, resourceType: v })}
                >
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue>
                      {typesRecord[form.resourceType] || form.resourceType}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {resourceTypesMeta.map((t) => (
                      <SelectItem key={t.type} value={t.type} className="text-xs">
                        {t.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Вместимость */}
              <div className="space-y-1.5">
                <Label htmlFor="res-cap" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Вместимость (пациентов)
                </Label>
                <Input
                  id="res-cap"
                  type="number"
                  min="1"
                  max="50"
                  value={form.capacity}
                  onChange={(e) => setForm({ ...form, capacity: Math.max(1, Number(e.target.value) || 1) })}
                  className="h-9 text-xs font-mono"
                />
              </div>

              {/* Эксплуатационный статус */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Текущий статус
                </Label>
                <Select
                  value={form.operationalStatus}
                  onValueChange={(v) => v && setForm({ ...form, operationalStatus: v as ResourceStatus })}
                >
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue>
                      {statuses[form.operationalStatus]?.label || form.operationalStatus}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="available" className="text-xs">Готов к приёму</SelectItem>
                    <SelectItem value="maintenance" className="text-xs">Обслуживание / ТО</SelectItem>
                    <SelectItem value="unavailable" className="text-xs">Временно недоступен</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Описание */}
            <div className="space-y-1.5">
              <Label htmlFor="res-desc" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Описание / Примечания
              </Label>
              <Textarea
                id="res-desc"
                placeholder="Оснащение кабинета, ограничения по видам животных, инвентарный номер..."
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                rows={2}
                className="text-xs"
              />
            </div>

            {/* Порядок сортировки */}
            <div className="space-y-1.5">
              <Label htmlFor="res-sort" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Порядок отображения в календаре
              </Label>
              <Input
                id="res-sort"
                type="number"
                value={form.sortOrder}
                onChange={(e) => setForm({ ...form, sortOrder: Number(e.target.value) || 0 })}
                className="w-24 h-8 text-xs font-mono"
              />
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0 pt-2 border-t">
            <Button variant="outline" onClick={() => setOpen(false)}>
              Отмена
            </Button>
            <Button onClick={save} disabled={saving || !form.name.trim()} className="gap-1.5 shadow-xs">
              {saving ? <Loader2 className="size-3.5 animate-spin" /> : null}
              {editing ? 'Сохранить изменения' : 'Создать ресурс'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 6. МОДАЛЬНОЕ ОКНО САНОБРАБОТКИ И ТЕХОБСЛУЖИВАНИЯ */}
      <Dialog open={Boolean(scheduleFor)} onOpenChange={(v) => !v && setScheduleFor(null)}>
        <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Wrench className="size-4 text-primary" />
              <span>Санобработка и ТО: {scheduleFor?.name}</span>
            </DialogTitle>
            <DialogDescription className="text-xs">
              В эти периоды кабинет блокируется в расписании, чтобы исключить запись пациентов во время кварцевания или ремонта.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 pt-2">
            {/* Быстрые заготовки в 1 клик */}
            <div className="space-y-2 p-3 rounded-xl border bg-muted/20">
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <Sparkles className="size-3 text-primary" /> Быстрые шаблоны блокировки:
              </span>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => applyMaintenancePreset(30, 'Кварцевание и проветривание кабинета')}
                  className="px-2.5 py-1 rounded-lg border border-border/60 bg-background hover:bg-muted text-xs font-medium text-foreground transition-colors shadow-xs"
                >
                  Кварцевание (30 мин)
                </button>
                <button
                  type="button"
                  onClick={() => applyMaintenancePreset(60, 'Влажная уборка и дезинфекция')}
                  className="px-2.5 py-1 rounded-lg border border-border/60 bg-background hover:bg-muted text-xs font-medium text-foreground transition-colors shadow-xs"
                >
                  Санобработка (1 час)
                </button>
                <button
                  type="button"
                  onClick={() => applyMaintenancePreset(180, 'Генеральная санобработка')}
                  className="px-2.5 py-1 rounded-lg border border-border/60 bg-background hover:bg-muted text-xs font-medium text-foreground transition-colors shadow-xs"
                >
                  Генеральная дезинфекция (3 ч)
                </button>
                <button
                  type="button"
                  onClick={() => applyMaintenancePreset(720, 'Плановое ТО и калибровка оборудования')}
                  className="px-2.5 py-1 rounded-lg border border-border/60 bg-background hover:bg-muted text-xs font-medium text-foreground transition-colors shadow-xs"
                >
                  Плановое ТО (весь день)
                </button>
              </div>
            </div>

            {/* Форма добавления интервала */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl border bg-card">
              <div className="space-y-1">
                <Label htmlFor="int-start" className="text-[11px] text-muted-foreground">Начало *</Label>
                <Input
                  id="int-start"
                  type="datetime-local"
                  value={interval.startsAt}
                  onChange={(e) => setInterval({ ...interval, startsAt: e.target.value })}
                  className="h-8 text-xs"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="int-end" className="text-[11px] text-muted-foreground">Окончание *</Label>
                <Input
                  id="int-end"
                  type="datetime-local"
                  value={interval.endsAt}
                  onChange={(e) => setInterval({ ...interval, endsAt: e.target.value })}
                  className="h-8 text-xs"
                />
              </div>

              <div className="sm:col-span-2 space-y-1">
                <Label htmlFor="int-note" className="text-[11px] text-muted-foreground">Причина / Примечание</Label>
                <div className="flex gap-2">
                  <Input
                    id="int-note"
                    placeholder="Плановая дезинфекция, замена датчика..."
                    value={interval.note}
                    onChange={(e) => setInterval({ ...interval, note: e.target.value })}
                    className="h-8 text-xs flex-1"
                  />
                  <Button size="sm" onClick={addInterval} className="h-8 text-xs px-3 shadow-xs shrink-0">
                    Добавить
                  </Button>
                </div>
              </div>
            </div>

            {/* Список запланированных интервалов */}
            <div className="space-y-2 pt-1">
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground block">
                Запланированные периоды ({intervals.length})
              </span>

              {loadingIntervals ? (
                <div className="py-6 text-center text-xs text-muted-foreground">
                  <Loader2 className="size-3.5 animate-spin mx-auto mb-1" /> Загрузка интервалов…
                </div>
              ) : intervals.length === 0 ? (
                <div className="py-6 text-center text-xs text-muted-foreground rounded-xl border border-dashed bg-muted/20">
                  В ближайшее время периодов санобработки не запланировано.
                </div>
              ) : (
                <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                  {intervals.map((item) => (
                    <div
                      key={item.id}
                      className="p-2.5 rounded-lg border border-border/60 bg-muted/30 flex items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <div className="font-semibold text-foreground flex items-center gap-1.5">
                          <span className="size-2 rounded-full bg-amber-500" />
                          <span>{item.note || 'Техническое обслуживание'}</span>
                        </div>
                        <div className="text-[11px] text-muted-foreground mt-0.5 font-mono">
                          {new Date(item.startsAt).toLocaleString('ru-RU')} —{' '}
                          {new Date(item.endsAt).toLocaleString('ru-RU')}
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => removeInterval(item.id)}
                        className="size-7 p-0 text-muted-foreground hover:text-destructive shrink-0"
                        title="Удалить период"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <DialogFooter className="pt-2 border-t">
            <Button variant="outline" onClick={() => setScheduleFor(null)}>
              Закрыть
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
