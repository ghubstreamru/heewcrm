import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  CheckSquare,
  Columns3,
  Eye,
  Layers,
  Layout,
  Loader2,
  Lock,
  Monitor,
  PawPrint,
  Plus,
  Receipt,
  Save,
  Search,
  Send,
  Smartphone,
  Sparkles,
  Stethoscope,
  Table,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { RecordLayoutPreview, type LayoutDefinition, type LayoutWidgetDefinition } from '@/components/metadata/record-layout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { LAYOUT_SCOPE_LABELS, metadataLabel } from '@/lib/metadata-labels';
import { cn } from '@/lib/utils';

interface ObjectSchema {
  object: {
    id: string;
    code: string;
    singularLabel: string;
    pluralLabel: string;
  };
  fields: Array<{
    code: string;
    label: string;
    dataType?: string;
  }>;
}

interface LayoutTargets {
  roles: Array<{ id: number; name: string; code: string }>;
  branches: Array<{ id: number; name: string }>;
}

interface ViewColumn {
  fieldCode: string;
  visible: boolean;
  width?: number;
  position?: number;
}

interface ViewDefinition {
  id: string;
  objectId: string;
  name: string;
  type: 'table' | 'kanban' | 'calendar';
  columns: ViewColumn[];
  filters: unknown[];
  sorts: Array<{ fieldCode: string; direction: 'asc' | 'desc' }>;
  visibility: 'personal' | 'shared' | 'system';
  status: 'active' | 'archived';
  isDefault?: boolean;
}

interface ObjectOption {
  code: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const objectOptions: ObjectOption[] = [
  { code: 'client', label: 'Клиенты', icon: User },
  { code: 'pet', label: 'Питомцы', icon: PawPrint },
  { code: 'appointment', label: 'Приёмы', icon: Calendar },
  { code: 'medical_record', label: 'Медицинские карты', icon: Stethoscope },
  { code: 'invoice', label: 'Счета и квитанции', icon: Receipt },
  { code: 'task', label: 'Задачи и поручения', icon: CheckSquare },
];

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...options?.headers },
    ...options,
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || 'Не удалось выполнить запрос');
  return body;
}

export function ViewsLayoutsSettingsPage() {
  const [activeMainTab, setActiveMainTab] = useState<'layouts' | 'views'>('layouts');
  const [objectCode, setObjectCode] = useState('client');
  const [schema, setSchema] = useState<ObjectSchema | null>(null);

  // Layouts State
  const [items, setItems] = useState<LayoutDefinition[]>([]);
  const [targets, setTargets] = useState<LayoutTargets>({ roles: [], branches: [] });
  const [selectedId, setSelectedId] = useState('');
  const [draft, setDraft] = useState<LayoutDefinition | null>(null);
  const [preview, setPreview] = useState<'desktop' | 'mobile'>('desktop');

  // Views State
  const [views, setViews] = useState<ViewDefinition[]>([]);
  const [selectedViewId, setSelectedViewId] = useState('');
  const [selectedView, setSelectedView] = useState<ViewDefinition | null>(null);
  const [viewSearch, setViewSearch] = useState('');

  // Loading / Saving
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const nextSchema = await api<ObjectSchema>(`/api/metadata/schema/${objectCode}`);
      setSchema(nextSchema);

      const [layoutsResult, nextTargets, viewsResult] = await Promise.all([
        api<{ items: LayoutDefinition[] }>(`/api/metadata/layouts?objectId=${nextSchema.object.id}`).catch(() => ({ items: [] })),
        api<LayoutTargets>('/api/metadata/layout-targets').catch(() => ({ roles: [], branches: [] })),
        api<{ items: ViewDefinition[] }>(`/api/metadata/views?objectId=${nextSchema.object.id}`).catch(() => ({ items: [] })),
      ]);

      setItems(layoutsResult.items || []);
      setTargets(nextTargets);
      setViews(viewsResult.items || []);

      // Selected Layout
      setSelectedId((current) => {
        const found = layoutsResult.items?.some((item) => item.id === current);
        return found ? current : '';
      });

      // Selected View
      setSelectedViewId((current) => {
        const found = viewsResult.items?.some((v) => v.id === current);
        return found ? current : '';
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Не удалось загрузить конфигурацию');
    } finally {
      setLoading(false);
    }
  }, [objectCode]);

  useEffect(() => {
    void load();
  }, [load]);

  // Sync draft layout
  useEffect(() => {
    const selected = items.find((item) => item.id === selectedId);
    setDraft(selected ? structuredClone(selected) : null);
  }, [items, selectedId]);

  // Sync selected view
  useEffect(() => {
    const v = views.find((item) => item.id === selectedViewId);
    setSelectedView(v ? structuredClone(v) : null);
  }, [views, selectedViewId]);

  const editable = Boolean(draft && !draft.isSystem && draft.status === 'draft');

  // Создание черновика макета (с поддержкой готовых ролевых сценариев)
  const createDraft = async (options?: { name?: string; roleCode?: string; tabs?: LayoutDefinition['tabs'] }) => {
    if (!schema) return;
    const source = items.find((item) => item.status === 'published') || items[0];
    const tabs = options?.tabs || source?.tabs.map((tab) => ({
      code: tab.code,
      label: tab.label,
      widgets: tab.widgets.map((widget) => ({
        code: widget.code,
        type: widget.type,
        title: widget.title,
        fieldCodes: widget.fieldCodes,
        settings: widget.settings,
      })),
    })) || [
      {
        code: 'overview',
        label: 'Обзор',
        widgets: [
          {
            code: objectCode === 'pet' ? 'clinical_header' : 'identity',
            type: objectCode === 'pet' ? 'clinical_header' : 'fields',
            title: 'Основная информация',
            fieldCodes: schema.fields.slice(0, 6).map((field) => field.code),
            settings: {},
          },
        ],
      },
    ];

    let targetRoleId: number | null = null;
    let targetScope: LayoutDefinition['scope'] = 'global';

    if (options?.roleCode) {
      const foundRole = targets.roles.find(
        (r) => r.code?.toLowerCase() === options.roleCode?.toLowerCase() || r.name.toLowerCase().includes(options.roleCode?.toLowerCase() || '')
      );
      if (foundRole) {
        targetRoleId = foundRole.id;
        targetScope = 'role';
      }
    }

    const defaultName = options?.name || `Рабочий макет: ${schema.object.singularLabel}`;

    setSaving(true);
    try {
      const result = await api<{ layout: LayoutDefinition }>('/api/metadata/layouts', {
        method: 'POST',
        body: JSON.stringify({
          objectId: schema.object.id,
          name: defaultName,
          scope: targetScope,
          roleId: targetRoleId,
          position: items.length,
          tabs,
          reason: 'Создание черновика макета в builder',
        }),
      });
      await load();
      setSelectedId(result.layout.id);
      toast.success(`Черновик «${defaultName}» готов к настройке`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Не удалось создать макет');
    } finally {
      setSaving(false);
    }
  };

  // Изменение вкладки макета
  const updateTab = (tabCode: string, patch: { label?: string; widgets?: LayoutWidgetDefinition[] }) => {
    setDraft((current) =>
      current
        ? {
            ...current,
            tabs: current.tabs.map((tab) => (tab.code === tabCode ? { ...tab, ...patch } : tab)),
          }
        : current,
    );
  };

  // Добавление поля в блок
  const addFieldToWidget = (tabCode: string, widgetCode: string, fieldCode: string) => {
    if (!draft) return;
    setDraft({
      ...draft,
      tabs: draft.tabs.map((tab) => {
        if (tab.code !== tabCode) return tab;
        return {
          ...tab,
          widgets: tab.widgets.map((w) => {
            if (w.code !== widgetCode) return w;
            if (w.fieldCodes.includes(fieldCode)) return w;
            return { ...w, fieldCodes: [...w.fieldCodes, fieldCode] };
          }),
        };
      }),
    });
  };

  // Удаление поля из блока
  const removeFieldFromWidget = (tabCode: string, widgetCode: string, fieldCode: string) => {
    if (!draft) return;
    setDraft({
      ...draft,
      tabs: draft.tabs.map((tab) => {
        if (tab.code !== tabCode) return tab;
        return {
          ...tab,
          widgets: tab.widgets.map((w) => {
            if (w.code !== widgetCode) return w;
            return { ...w, fieldCodes: w.fieldCodes.filter((c) => c !== fieldCode) };
          }),
        };
      }),
    });
  };

  // Добавление нового виджета в вкладку
  const addWidgetToTab = (tabCode: string, type: LayoutWidgetDefinition['type'], title: string) => {
    if (!draft || !schema) return;
    const defaultFields = schema.fields.slice(0, 4).map((f) => f.code);
    const newWidget: LayoutWidgetDefinition = {
      id: `new-${Date.now()}`,
      code: `widget_${Date.now()}`,
      type,
      title,
      fieldCodes: type === 'fields' ? defaultFields : [],
      settings: {},
      position: 99,
      isProtected: false,
    };

    updateTab(tabCode, {
      widgets: [...(draft.tabs.find((t) => t.code === tabCode)?.widgets || []), newWidget],
    });
  };

  // Удаление виджета
  const removeWidgetFromTab = (tabCode: string, widgetCode: string) => {
    if (!draft) return;
    updateTab(tabCode, {
      widgets: (draft.tabs.find((t) => t.code === tabCode)?.widgets || []).filter((w) => w.code !== widgetCode),
    });
  };

  // Сохранение макета
  const save = async () => {
    if (!draft) return false;
    setSaving(true);
    try {
      await api(`/api/metadata/layouts/${draft.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: draft.name,
          scope: draft.scope,
          roleId: draft.roleId,
          branchId: draft.branchId,
          position: draft.position,
          tabs: draft.tabs,
          reason: 'Сохранение макета из builder',
        }),
      });
      await load();
      toast.success('Макет карточки сохранён');
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Не удалось сохранить макет');
      return false;
    } finally {
      setSaving(false);
    }
  };

  // Публикация макета
  const publish = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      if (!(await save())) return;
      await api(`/api/metadata/layouts/${draft.id}/status`, {
        method: 'PUT',
        body: JSON.stringify({
          status: 'published',
          confirm: true,
          reason: 'Публикация проверенного макета',
        }),
      });
      await load();
      toast.success('Макет опубликован для клиники');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Не удалось опубликовать макет');
    } finally {
      setSaving(false);
    }
  };

  // Создание базового табличного представления в 1 клик
  const createDefaultView = async () => {
    if (!schema) return;
    setSaving(true);
    try {
      // Prioritize clinical/primary columns for default view
      const priorityCodes: Record<string, string[]> = {
        client: ["full_name", "pet_names", "phone", "primary_branch_id", "last_visit_at", "debt"],
        pet: ["alias", "type", "breed", "sex", "client_id", "last_visit_at"],
        appointment: ["starts_at", "client_id", "pet_id", "doctor_id", "branch_id", "status"],
      };
      const preferred = priorityCodes[objectCode] || [];
      const fieldMap = new Map(schema.fields.map((f) => [f.code, f]));
      const orderedFields: typeof schema.fields = [];
      const seen = new Set<string>();

      for (const code of preferred) {
        const field = fieldMap.get(code);
        if (field) {
          orderedFields.push(field);
          seen.add(code);
        }
      }
      for (const field of schema.fields) {
        if (!seen.has(field.code) && !["id", "clinic_id"].includes(field.code)) {
          orderedFields.push(field);
          seen.add(field.code);
        }
      }

      const columns = orderedFields.map((f, idx) => ({
        fieldCode: f.code,
        visible: idx < 6,
        width: idx === 0 ? 220 : 160,
        position: idx,
      }));

      const result = await api<{ view: ViewDefinition }>('/api/metadata/views', {
        method: 'POST',
        body: JSON.stringify({
          objectId: schema.object.id,
          name: `Все ${schema.object.pluralLabel.toLowerCase()}`,
          type: 'table',
          visibility: 'shared',
          columns,
          sorts: [],
          filters: [],
          position: views.length,
          reason: 'Создание базового табличного представления клиники',
        }),
      });

      await load();
      setSelectedViewId(result.view.id);
      toast.success(`Базовое представление «${result.view.name}» создано`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Не удалось создать представление');
    } finally {
      setSaving(false);
    }
  };

  // Сохранение колонок представления
  const toggleViewColumn = async (fieldCode: string) => {
    if (!selectedView) return;
    const currentCols = selectedView.columns || [];
    const exists = currentCols.some((c) => c.fieldCode === fieldCode);
    let updatedCols: ViewColumn[];

    if (exists) {
      updatedCols = currentCols.map((c) => (c.fieldCode === fieldCode ? { ...c, visible: !c.visible } : c));
    } else {
      updatedCols = [...currentCols, { fieldCode, visible: true, width: 160, position: currentCols.length }];
    }

    setSelectedView({ ...selectedView, columns: updatedCols });

    try {
      await api(`/api/metadata/views/${selectedView.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          columns: updatedCols,
          reason: 'Обновление колонок представления в настройках',
        }),
      });
      toast.success('Настройки колонок сохранены');
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Не удалось сохранить колонку');
    }
  };

  const fieldOptions = useMemo(() => schema?.fields || [], [schema]);
  const fieldLabels = useMemo(
    () => Object.fromEntries(fieldOptions.map((field) => [field.code, field.label])),
    [fieldOptions],
  );

  const filteredFields = useMemo(() => {
    if (!viewSearch.trim()) return fieldOptions;
    const q = viewSearch.toLowerCase().trim();
    return fieldOptions.filter(
      (f) => f.label.toLowerCase().includes(q) || f.code.toLowerCase().includes(q),
    );
  }, [fieldOptions, viewSearch]);

  const currentLayoutStatus = useMemo(() => {
    if (!draft) return null;
    if (draft.isSystem) return { label: 'Системный', color: 'bg-zinc-500/10 text-zinc-600 dark:text-zinc-400 border-zinc-500/20' };
    if (draft.status === 'published') return { label: 'Опубликован', color: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20', dot: 'bg-emerald-500' };
    return { label: 'Черновик', color: 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20', dot: 'bg-amber-500' };
  }, [draft]);

  return (
    <div className="min-w-0 space-y-5 pb-6">
      {/* 1. ВЕРХНЯЯ ПАНЕЛЬ: ЗАГОЛОВОК И ОСНОВНЫЕ ВКЛАДКИ */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border/70 pb-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-foreground">Внешний вид и экраны CRM</h1>
          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
            Настройка полей и структуры: как врачи и администраторы видят карточки и таблицы пациентов
          </p>
        </div>

        <div className="flex items-center gap-1.5 p-1 rounded-xl bg-muted/50 border border-border/60 text-xs font-medium">
          <button
            type="button"
            onClick={() => setActiveMainTab('layouts')}
            className={cn(
              'flex items-center gap-2 px-3.5 py-1.5 rounded-lg transition-all',
              activeMainTab === 'layouts'
                ? 'bg-background shadow-xs text-foreground font-semibold'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <Layout className="size-3.5" />
            <span>Макеты карточек</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveMainTab('views')}
            className={cn(
              'flex items-center gap-2 px-3.5 py-1.5 rounded-lg transition-all',
              activeMainTab === 'views'
                ? 'bg-background shadow-xs text-foreground font-semibold'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <Table className="size-3.5" />
            <span>Представления списков</span>
          </button>
        </div>
      </div>

      {/* 2. СЕЛЕКТОР ОБЪЕКТА CRM */}
      <div className="flex flex-wrap items-center gap-2 bg-card p-2.5 rounded-2xl border border-border/60 shadow-xs">
        <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground px-2 flex items-center gap-1.5">
          <Layers className="size-3.5 text-primary" /> Объект CRM:
        </span>
        <div className="flex flex-wrap gap-1.5">
          {objectOptions.map((opt) => {
            const isSelected = objectCode === opt.code;
            const Icon = opt.icon;
            return (
              <button
                key={opt.code}
                type="button"
                onClick={() => {
                  setObjectCode(opt.code);
                  setSelectedId('');
                  setSelectedViewId('');
                }}
                className={cn(
                  'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium transition-all cursor-pointer',
                  isSelected
                    ? 'bg-primary text-primary-foreground font-semibold shadow-xs'
                    : 'bg-muted/40 hover:bg-muted text-muted-foreground hover:text-foreground border border-border/40',
                )}
              >
                <Icon className="size-3.5" />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. ВКЛАДКА 1: МАКЕТЫ КАРТОЧЕК (RECORD LAYOUTS) */}
      {activeMainTab === 'layouts' && (
        !draft ? (
          /* КАТАЛОГ МАКЕТОВ ДЛЯ ВЫБРАННОГО ОБЪЕКТА */
          <div className="space-y-5">
            {/* Обучающий ориентир для владельца клиники */}
            <div className="rounded-2xl border border-primary/20 bg-gradient-to-r from-primary/5 via-primary/3 to-transparent p-4 sm:p-5 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 shadow-xs">
              <div className="space-y-1.5 max-w-2xl">
                <div className="flex items-center gap-2">
                  <span className="flex size-6 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Sparkles className="size-3.5" />
                  </span>
                  <h2 className="text-sm font-bold text-foreground">
                    Как настроить карточку {schema?.object.singularLabel.toLowerCase() || 'объекта'} под клинику
                  </h2>
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Стандартная карточка Heew сбалансирована для большинства клиник. Вы можете адаптировать её: скрыть лишние поля, переставить блоки или создать специализированный экран для регистратуры или врачей.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Button
                  onClick={() => void createDraft()}
                  size="sm"
                  className="h-9 text-xs sm:text-sm px-4 gap-1.5 shadow-xs font-semibold"
                  disabled={saving}
                >
                  <Plus className="size-4" /> Настроить свой макет
                </Button>
              </div>
            </div>

            {/* Быстрые готовые сценарии (пресеты в 1 клик) */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <Sparkles className="size-3 text-primary" /> Быстрые готовые шаблоны для ролей:
                </span>
                <span className="text-[11px] text-muted-foreground hidden sm:inline">
                  Создайте готовый экран за 1 секунду
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {/* Пресет: Для администраторов / регистратуры */}
                <div className="rounded-2xl border border-border/70 bg-card p-4 hover:border-primary/50 transition-all flex flex-col justify-between gap-3 shadow-2xs">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="flex size-7 items-center justify-center rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400">
                          <User className="size-4" />
                        </span>
                        <h3 className="font-semibold text-sm text-foreground">Для администраторов и ресепшен</h3>
                      </div>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-blue-500/10 text-blue-700 dark:text-blue-400 border border-blue-500/20">
                        Ресепшен
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Упор на быстрый поиск: телефон, канал связи, баланс, скидки и список питомцев для быстрой записи на приём.
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void createDraft({
                      name: `Экран регистратора: ${schema?.object.singularLabel || ''}`,
                      roleCode: 'reception',
                    })}
                    disabled={saving}
                    className="w-full h-8 text-xs font-semibold gap-1.5 hover:bg-primary/5 hover:text-primary hover:border-primary/40 transition-colors"
                  >
                    <Plus className="size-3.5" /> Использовать шаблон регистратора
                  </Button>
                </div>

                {/* Пресет: Для врачей и специалистов */}
                <div className="rounded-2xl border border-border/70 bg-card p-4 hover:border-primary/50 transition-all flex flex-col justify-between gap-3 shadow-2xs">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="flex size-7 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                          <Stethoscope className="size-4" />
                        </span>
                        <h3 className="font-semibold text-sm text-foreground">Для врачей-ветеринаров</h3>
                      </div>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                        Врачи
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Упор на клинический контекст: история визитов, связанные диагнозы, назначения и хронические особенности пациента.
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void createDraft({
                      name: `Клинический экран: ${schema?.object.singularLabel || ''}`,
                      roleCode: 'doctor',
                    })}
                    disabled={saving}
                    className="w-full h-8 text-xs font-semibold gap-1.5 hover:bg-primary/5 hover:text-primary hover:border-primary/40 transition-colors"
                  >
                    <Plus className="size-3.5" /> Использовать шаблон врача
                  </Button>
                </div>
              </div>
            </div>

            {/* Список всех макетов клиники */}
            <div className="space-y-3">
              <div className="flex items-center justify-between border-b border-border/50 pb-2">
                <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <Layout className="size-3.5 text-primary" /> Активные макеты ({items.length})
                </span>
                <span className="text-xs text-muted-foreground">
                  Нажмите на макет для просмотра и изменения
                </span>
              </div>

              {loading ? (
                <div className="py-16 text-center rounded-2xl border border-dashed border-border/70 bg-card/50">
                  <Loader2 className="size-8 animate-spin text-primary mx-auto mb-2" />
                  <p className="text-xs text-muted-foreground">Загружаем макеты карточек…</p>
                </div>
              ) : items.length === 0 ? (
                <div className="py-16 text-center rounded-2xl border border-dashed border-border/70 bg-card/50">
                  <Layout className="size-10 text-muted-foreground/40 mx-auto mb-3" />
                  <p className="text-sm font-semibold text-foreground">Макеты карточки не найдены</p>
                  <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
                    Нажмите «Настроить свой макет», чтобы сформировать персональный вид карточки объекта.
                  </p>
                  <Button onClick={() => void createDraft()} size="sm" className="mt-4 h-8 text-xs gap-1.5 shadow-xs" disabled={saving}>
                    <Plus className="size-3.5" /> Создать макет
                  </Button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {items.map((item) => {
                    const isPublished = item.status === 'published';
                    const widgetsCount = item.tabs?.reduce((acc, t) => acc + (t.widgets?.length || 0), 0) || 0;

                    return (
                      <div
                        key={item.id}
                        onClick={() => setSelectedId(item.id)}
                        className={cn(
                          'group text-left rounded-2xl p-4.5 border bg-card hover:border-primary/50 hover:shadow-sm transition-all cursor-pointer flex flex-col justify-between space-y-4',
                          item.isSystem ? 'border-border/80 bg-muted/5' : 'border-border/70'
                        )}
                      >
                        <div className="space-y-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="font-semibold text-sm text-foreground group-hover:text-primary transition-colors leading-snug">
                              {item.name}
                            </h3>
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-muted text-muted-foreground border border-border/40 shrink-0">
                              {metadataLabel(LAYOUT_SCOPE_LABELS, item.scope)}
                            </span>
                          </div>

                          {/* Понятное описание роли и статуса */}
                          <div className="flex flex-wrap items-center gap-1.5 text-xs">
                            {item.isSystem ? (
                              <span className="inline-flex items-center gap-1 rounded-md bg-zinc-500/10 border border-zinc-500/20 px-2 py-0.5 text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                                <Lock className="size-3" /> Базовый стандарт Heew
                              </span>
                            ) : isPublished ? (
                              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/10 border border-emerald-500/25 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                                <span className="size-1.5 rounded-full bg-emerald-500" />
                                Активен в клинике
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/10 border border-amber-500/25 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                                <span className="size-1.5 rounded-full bg-amber-500" />
                                Черновик
                              </span>
                            )}

                            <span className="text-muted-foreground text-[11px]">
                              · {item.tabs?.length || 0} вкл., {widgetsCount} блок.
                            </span>
                          </div>

                          <p className="text-[11px] text-muted-foreground line-clamp-2">
                            {item.isSystem
                              ? 'Используется для всех сотрудников по умолчанию, если не назначен специализированный макет.'
                              : item.scope === 'role'
                              ? 'Отображается только сотрудникам с выбранной ролью.'
                              : 'Персональная адаптация интерфейса для клиники.'}
                          </p>
                        </div>

                        {/* Нижняя плашка карточки */}
                        <div className="pt-2.5 border-t border-border/40 flex items-center justify-between text-xs text-muted-foreground">
                          <span className="font-medium">
                            {item.isSystem ? 'Посмотреть структуру' : 'Открыть настройки'}
                          </span>
                          <ArrowRight className="size-3.5 text-muted-foreground/60 group-hover:text-primary group-hover:translate-x-0.5 transition-all" />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : (
          /* ПОЛНОЭКРАННАЯ СТУДИЯ МАКЕТА КАРТОЧКИ С КНОПКОЙ «ВСЕ МАКЕТЫ» */
          <div className="space-y-4">
            {/* Верхняя панель макета (Notion-style свойства) */}
            <div className="rounded-2xl border border-border/70 bg-card p-4 shadow-xs space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                {/* Кнопка возврата к каталогу и название макета */}
                <div className="flex items-center gap-2.5 flex-1 min-w-0">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setSelectedId('')}
                    className="h-9 px-2.5 gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground shrink-0"
                    title="Вернуться ко всем макетам"
                  >
                    <ArrowLeft className="size-4" />
                    <span>Все макеты</span>
                  </Button>
                  <div className="h-4 w-px bg-border/60 shrink-0" />
                  <Input
                    value={draft.name}
                    disabled={!editable}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                    placeholder="Название макета..."
                    className="font-bold text-base h-9 border-0 bg-transparent hover:bg-muted/40 focus-visible:ring-1 focus-visible:ring-primary/40 px-2 rounded-lg transition-colors shadow-none flex-1 min-w-0"
                  />
                  {currentLayoutStatus && (
                    <span className={cn('inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border shrink-0', currentLayoutStatus.color)}>
                      {currentLayoutStatus.dot && <span className={cn('size-1.5 rounded-full', currentLayoutStatus.dot)} />}
                      {currentLayoutStatus.label}
                    </span>
                  )}
                </div>

                {/* Действия и переключатель превью */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <div className="flex rounded-lg bg-muted p-0.5 text-xs border border-border/50">
                    <button
                      type="button"
                      onClick={() => setPreview('desktop')}
                      className={cn(
                        'flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors',
                        preview === 'desktop' ? 'bg-background shadow-xs text-foreground font-semibold' : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      <Monitor className="size-3.5" />
                      <span>Компьютер</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreview('mobile')}
                      className={cn(
                        'flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors',
                        preview === 'mobile' ? 'bg-background shadow-xs text-foreground font-semibold' : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      <Smartphone className="size-3.5" />
                      <span>Телефон</span>
                    </button>
                  </div>

                  {editable ? (
                    <>
                      <Button variant="outline" size="sm" onClick={save} disabled={saving} className="h-8 text-xs gap-1.5">
                        <Save className="size-3.5" /> Сохранить черновик
                      </Button>
                      <Button size="sm" onClick={publish} disabled={saving} className="h-8 text-xs gap-1.5 shadow-xs">
                        <Send className="size-3.5" /> Опубликовать
                      </Button>
                    </>
                  ) : draft.isSystem ? (
                    <Button onClick={() => void createDraft()} size="sm" className="h-8 text-xs gap-1.5 shadow-xs">
                      <Sparkles className="size-3.5" /> Адаптировать под клинику
                    </Button>
                  ) : null}
                </div>
              </div>

              {/* Область видимости и целевые привязки */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2.5 border-t border-border/40 text-xs">
                <div>
                  <Label className="text-[11px] text-muted-foreground">Область видимости</Label>
                  <Select
                    disabled={!editable}
                    value={draft.scope}
                    onValueChange={(v) =>
                      setDraft({
                        ...draft,
                        scope: (v || 'global') as LayoutDefinition['scope'],
                        roleId: null,
                        branchId: null,
                      })
                    }
                  >
                    <SelectTrigger className="h-8 text-xs mt-1 bg-background">
                      <SelectValue>{metadataLabel(LAYOUT_SCOPE_LABELS, draft.scope)}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="global" className="text-xs">Вся клиника (Общий)</SelectItem>
                      <SelectItem value="role" className="text-xs">Для роли</SelectItem>
                      <SelectItem value="branch" className="text-xs">Для филиала</SelectItem>
                      <SelectItem value="role_branch" className="text-xs">Роль + филиал</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {draft.scope.includes('role') && (
                  <div>
                    <Label className="text-[11px] text-muted-foreground">Целевая роль</Label>
                    <Select
                      disabled={!editable}
                      value={draft.roleId ? String(draft.roleId) : 'none'}
                      onValueChange={(v) =>
                        setDraft({ ...draft, roleId: v === 'none' ? null : Number(v) })
                      }
                    >
                      <SelectTrigger className="h-8 text-xs mt-1 bg-background">
                        <SelectValue>
                          {targets.roles.find((r) => r.id === draft.roleId)?.name || 'Не выбрана'}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none" className="text-xs">Не выбрана</SelectItem>
                        {targets.roles.map((r) => (
                          <SelectItem key={r.id} value={String(r.id)} className="text-xs">
                            {r.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}

                {draft.scope.includes('branch') && (
                  <div>
                    <Label className="text-[11px] text-muted-foreground">Филиал</Label>
                    <Select
                      disabled={!editable}
                      value={draft.branchId ? String(draft.branchId) : 'none'}
                      onValueChange={(v) =>
                        setDraft({ ...draft, branchId: v === 'none' ? null : Number(v) })
                      }
                    >
                      <SelectTrigger className="h-8 text-xs mt-1 bg-background">
                        <SelectValue>
                          {targets.branches.find((b) => b.id === draft.branchId)?.name || 'Не выбран'}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none" className="text-xs">Не выбран</SelectItem>
                        {targets.branches.map((b) => (
                          <SelectItem key={b.id} value={String(b.id)} className="text-xs">
                            {b.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>
            </div>

            {/* Баннер защиты системного макета с понятным объяснением */}
            {draft.isSystem && (
              <div className="rounded-2xl border border-primary/20 bg-gradient-to-r from-primary/5 via-background to-background p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="flex size-6 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <Lock className="size-3.5" />
                    </span>
                    <span className="font-semibold text-xs text-foreground">
                      Базовый эталонный вид в Heew CRM
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed max-w-2xl">
                    Это защищённый стандартный вид карточки. Чтобы изменить порядок блоков или скрыть поля для вашей клиники, нажмите «Адаптировать под клинику» — система создаст рабочую версию, которую можно настроить и привязать к любой роли.
                  </p>
                </div>
                <Button onClick={() => void createDraft()} size="sm" className="shrink-0 gap-1.5 font-semibold text-xs h-9 px-4 shadow-xs">
                  <Sparkles className="size-3.5" /> Адаптировать под клинику
                </Button>
              </div>
            )}

            {/* Конструктор блоков и интерактивный предпросмотр */}
            <div className="grid gap-5 xl:grid-cols-12 items-start">
              {/* Конструктор вкладок и полей (7 колонок) */}
              <div className="xl:col-span-7 space-y-4">
                {draft.tabs.map((tab) => (
                  <section key={tab.code} className="rounded-2xl border border-border/70 bg-card p-4 shadow-xs space-y-3">
                    <div className="flex items-center justify-between gap-2 border-b border-border/40 pb-2">
                      <div className="flex items-center gap-2 flex-1 max-w-sm">
                        <Columns3 className="size-4 text-primary" />
                        <Input
                          value={tab.label}
                          disabled={!editable}
                          onChange={(e) => updateTab(tab.code, { label: e.target.value })}
                          className="h-7 text-xs font-semibold"
                          placeholder="Название вкладки карточки..."
                        />
                      </div>

                      {editable && (
                        <div className="flex items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => addWidgetToTab(tab.code, 'fields', 'Новый блок полей')}
                            className="h-7 text-xs gap-1"
                          >
                            <Plus className="size-3" /> Блок полей
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => addWidgetToTab(tab.code, 'timeline', 'Клиническая история')}
                            className="h-7 text-xs gap-1"
                          >
                            <Plus className="size-3" /> Хроника
                          </Button>
                        </div>
                      )}
                    </div>

                    {/* Виджеты внутри вкладки */}
                    <div className="grid gap-3 md:grid-cols-2">
                      {tab.widgets.map((widget) => (
                        <div key={widget.code} className="rounded-xl border border-border/60 bg-muted/20 p-3.5 space-y-2.5 flex flex-col justify-between">
                          <div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-xs text-foreground">{widget.title}</span>
                              <div className="flex items-center gap-1">
                                {widget.isProtected && (
                                  <span className="inline-flex items-center gap-1 rounded bg-zinc-500/10 border border-zinc-500/20 px-1.5 py-0.2 text-[10px] text-zinc-600 dark:text-zinc-400 font-medium">
                                    <Lock className="size-2.5" /> Защищён
                                  </span>
                                )}
                                {editable && !widget.isProtected && (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => removeWidgetFromTab(tab.code, widget.code)}
                                    className="size-6 p-0 text-muted-foreground hover:text-destructive cursor-pointer"
                                    title="Удалить блок"
                                  >
                                    <Trash2 className="size-3" />
                                  </Button>
                                )}
                              </div>
                            </div>

                            {/* Мультивыбор полей блока */}
                            {widget.type === 'fields' || widget.type === 'clinical_header' ? (
                              <div className="space-y-2 pt-1">
                                <div className="flex flex-wrap gap-1 min-h-[32px] p-2 rounded-lg bg-background border border-border/50">
                                  {widget.fieldCodes.length === 0 ? (
                                    <span className="text-[11px] text-muted-foreground self-center">Поля не выбраны</span>
                                  ) : (
                                    widget.fieldCodes.map((code) => (
                                      <span
                                        key={code}
                                        className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-[11px] font-medium border border-border/50 text-foreground"
                                      >
                                        <span>{fieldLabels[code] || code}</span>
                                        {editable && !widget.isProtected && (
                                          <button
                                            type="button"
                                            onClick={() => removeFieldFromWidget(tab.code, widget.code, code)}
                                            className="text-muted-foreground hover:text-destructive cursor-pointer ml-0.5"
                                          >
                                            <X className="size-3" />
                                          </button>
                                        )}
                                      </span>
                                    ))
                                  )}
                                </div>

                                {editable && !widget.isProtected && (
                                  <Select
                                    value=""
                                    onValueChange={(code) => {
                                      if (code && !widget.fieldCodes.includes(code)) {
                                        addFieldToWidget(tab.code, widget.code, code);
                                      }
                                    }}
                                  >
                                    <SelectTrigger className="h-7 text-xs w-full">
                                      <SelectValue placeholder="+ Добавить поле в блок..." />
                                    </SelectTrigger>
                                    <SelectContent>
                                      {fieldOptions
                                        .filter((f) => !widget.fieldCodes.includes(f.code))
                                        .map((f) => (
                                          <SelectItem key={f.code} value={f.code} className="text-xs">
                                            {f.label} ({f.code})
                                          </SelectItem>
                                        ))}
                                    </SelectContent>
                                  </Select>
                                )}
                              </div>
                            ) : (
                              <p className="text-xs text-muted-foreground pt-1">
                                Системный виджет: хроника визитов и связанные медицинские записи.
                              </p>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                ))}
              </div>

              {/* Предпросмотр карточки (5 колонок, sticky) */}
              <div className="xl:col-span-5 sticky top-16">
                <section className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-xs">
                  <div className="flex items-center justify-between border-b bg-muted/30 p-3">
                    <div className="flex items-center gap-2">
                      <Eye className="size-4 text-primary" />
                      <span className="font-bold text-xs">Живой предпросмотр карточки</span>
                    </div>
                    <span className="text-[11px] text-muted-foreground font-mono">
                      {preview === 'desktop' ? 'Десктоп' : 'Мобильный'}
                    </span>
                  </div>
                  <div className="p-4 bg-muted/10 max-h-[calc(100vh-14rem)] overflow-y-auto">
                    <RecordLayoutPreview layout={draft} compact={preview === 'mobile'} fieldLabels={fieldLabels} />
                  </div>
                </section>
              </div>
            </div>
          </div>
        )
      )}

      {/* 4. ВКЛАДКА 2: ПРЕДСТАВЛЕНИЯ СПИСКОВ (LIST VIEWS) */}
      {activeMainTab === 'views' && (
        !selectedView ? (
          /* КАТАЛОГ ПРЕДСТАВЛЕНИЙ СПИСКОВ */
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-4 rounded-2xl border border-border/70 bg-card shadow-xs">
              <div>
                <h2 className="text-sm font-bold text-foreground">Табличные реестры {schema?.object.pluralLabel.toLowerCase()}</h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Управляйте активными колонками по умолчанию для списков в кабинетах клиники
                </p>
              </div>

              <Button onClick={createDefaultView} size="sm" className="h-9 text-xs sm:text-sm px-4 gap-1.5 shadow-xs shrink-0" disabled={saving}>
                <Plus className="size-4" /> Создать представление
              </Button>
            </div>

            {loading ? (
              <div className="py-16 text-center rounded-2xl border border-dashed border-border/70 bg-card/50">
                <Loader2 className="size-8 animate-spin text-primary mx-auto mb-2" />
                <p className="text-xs text-muted-foreground">Загружаем представления…</p>
              </div>
            ) : views.length === 0 ? (
              <div className="py-16 text-center rounded-2xl border border-dashed border-border/70 bg-card/50">
                <Table className="size-10 text-muted-foreground/40 mx-auto mb-3" />
                <p className="text-sm font-semibold text-foreground">Таблицы не созданы</p>
                <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
                  Создайте базовую таблицу для настройки колонок реестра клиники.
                </p>
                <Button onClick={createDefaultView} size="sm" className="mt-4 h-8 text-xs gap-1.5 shadow-xs" disabled={saving}>
                  <Plus className="size-3.5" /> Создать базовую таблицу
                </Button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {views.map((v) => {
                  const colsCount = v.columns?.filter((c) => c.visible)?.length || 0;

                  return (
                    <div
                      key={v.id}
                      onClick={() => setSelectedViewId(v.id)}
                      className="group text-left rounded-2xl p-4.5 border border-border/70 bg-card hover:border-primary/50 hover:shadow-sm transition-all cursor-pointer flex flex-col justify-between space-y-4"
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="font-semibold text-sm text-foreground group-hover:text-primary transition-colors leading-snug">
                            {v.name}
                          </h3>
                          <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-md bg-muted text-muted-foreground shrink-0 border border-border/40">
                            {v.type === 'table' ? 'Таблица' : v.type === 'kanban' ? 'Канбан' : 'Календарь'}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="inline-flex items-center rounded-md bg-primary/10 border border-primary/20 px-2 py-0.5 text-[11px] font-medium text-primary">
                            {v.visibility === 'shared' ? 'Общая для всех' : v.visibility === 'system' ? 'Системная' : 'Персональная'}
                          </span>
                          <span className="text-muted-foreground text-[11px]">
                            · {colsCount} активных колонок
                          </span>
                        </div>
                      </div>

                      <div className="pt-2.5 border-t border-border/40 flex items-center justify-between text-xs text-muted-foreground">
                        <span>Нажмите для настройки колонок</span>
                        <ArrowRight className="size-3.5 text-muted-foreground/60 group-hover:text-primary group-hover:translate-x-0.5 transition-all" />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          /* ПОЛНОЭКРАННЫЙ РЕДАКТОР КОЛОНОК ТАБЛИЦЫ С КНОПКОЙ «ВСЕ ТАБЛИЦЫ» */
          <div className="space-y-4">
            <section className="rounded-2xl border border-border/70 bg-card p-4 shadow-xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-border/40">
                <div className="flex items-center gap-2.5">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setSelectedViewId('')}
                    className="h-9 px-2.5 gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground shrink-0"
                    title="Вернуться ко всем таблицам"
                  >
                    <ArrowLeft className="size-4" />
                    <span>Все таблицы</span>
                  </Button>
                  <div className="h-4 w-px bg-border/60 shrink-0" />
                  <div>
                    <h2 className="font-bold text-base text-foreground flex items-center gap-2">
                      <Table className="size-4 text-primary" />
                      <span>{selectedView.name}</span>
                    </h2>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Управление активными колонками реестра клиники.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <div className="relative w-full sm:w-64">
                    <Search className="absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" />
                    <Input
                      placeholder="Поиск по названию или коду..."
                      value={viewSearch}
                      onChange={(e) => setViewSearch(e.target.value)}
                      className="h-8 pl-8 text-xs bg-background"
                    />
                  </div>

                  <span className="text-xs font-semibold text-foreground px-2.5 py-1 rounded-md bg-muted shrink-0">
                    Активно: {selectedView.columns?.filter((c) => c.visible)?.length || 0} из {fieldOptions.length}
                  </span>
                </div>
              </div>

              {filteredFields.length === 0 ? (
                <div className="py-8 text-center text-xs text-muted-foreground">
                  По запросу «{viewSearch}» колонки не найдены.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5">
                  {filteredFields.map((field) => {
                    const col = selectedView.columns?.find((c) => c.fieldCode === field.code);
                    const isVisible = col ? col.visible : false;

                    return (
                      <div
                        key={field.code}
                        className={cn(
                          'p-3 rounded-xl border flex items-center justify-between gap-2.5 transition-all shadow-2xs',
                          isVisible ? 'bg-primary/5 border-primary/30 text-foreground' : 'bg-muted/20 border-border/50 text-muted-foreground',
                        )}
                      >
                        <div className="min-w-0 flex-1">
                          <span className="font-semibold text-xs text-foreground block truncate">
                            {field.label}
                          </span>
                          <span className="font-mono text-[10px] text-muted-foreground truncate block">
                            {field.code}
                          </span>
                        </div>

                        <Switch
                          checked={isVisible}
                          onCheckedChange={() => toggleViewColumn(field.code)}
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )
      )}
    </div>
  );
}
