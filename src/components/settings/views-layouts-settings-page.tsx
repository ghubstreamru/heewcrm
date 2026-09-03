import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CheckSquare,
  Columns3,
  CopyPlus,
  Eye,
  Layers,
  Layout,
  Loader2,
  Monitor,
  PawPrint,
  Plus,
  Receipt,
  Save,
  Send,
  Smartphone,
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
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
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
        return found ? current : layoutsResult.items?.[0]?.id || '';
      });

      // Selected View
      setSelectedViewId((current) => {
        const found = viewsResult.items?.some((v) => v.id === current);
        return found ? current : viewsResult.items?.[0]?.id || '';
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

  // Создание черновика макета
  const createDraft = async () => {
    if (!schema) return;
    const source = items.find((item) => item.status === 'published') || items[0];
    const tabs = source?.tabs.map((tab) => ({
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

    setSaving(true);
    try {
      const result = await api<{ layout: LayoutDefinition }>('/api/metadata/layouts', {
        method: 'POST',
        body: JSON.stringify({
          objectId: schema.object.id,
          name: `Рабочий макет: ${schema.object.singularLabel}`,
          scope: 'global',
          position: items.length,
          tabs,
          reason: 'Создание черновика макета в builder',
        }),
      });
      await load();
      setSelectedId(result.layout.id);
      toast.success('Рабочий черновик макета создан');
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
      const columns = schema.fields.map((f, idx) => ({
        fieldCode: f.code,
        visible: idx < 6,
        width: 160,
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

  return (
    <div className="min-w-0 space-y-5 pb-20">
      {/* 1. ВЕРХНЯЯ ПАНЕЛЬ: ЗАГОЛОВОК И ОСНОВНЫЕ ВКЛАДКИ */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-foreground">Представления и макеты</h1>
          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
            Конфигурация детальных карточек объектов и табличных представлений реестров клиники
          </p>
        </div>

        <Tabs value={activeMainTab} onValueChange={(v) => setActiveMainTab(v as 'layouts' | 'views')}>
          <TabsList className="bg-muted/70 p-1 border border-border/50 h-9">
            <TabsTrigger value="layouts" className="gap-1.5 text-xs font-semibold px-3 py-1">
              <Layout className="size-3.5" /> Макеты карточек
            </TabsTrigger>
            <TabsTrigger value="views" className="gap-1.5 text-xs font-semibold px-3 py-1">
              <Table className="size-3.5" /> Представления списков
            </TabsTrigger>
          </TabsList>
        </Tabs>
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
        <div className="grid gap-4 xl:grid-cols-[280px_minmax(0,1fr)] items-start">
          {/* Левая панель: Каталог макетов выбранного объекта */}
          <div className="space-y-2 rounded-2xl border border-border/70 bg-card p-3 shadow-xs">
            <div className="flex items-center justify-between pb-2 border-b border-border/40">
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Макеты ({items.length})
              </span>
              <Button onClick={createDraft} size="sm" className="h-7 text-xs px-2.5 gap-1 shadow-xs">
                <Plus className="size-3.5" /> Новый макет
              </Button>
            </div>

            {loading ? (
              <div className="flex items-center justify-center p-6 text-xs text-muted-foreground">
                <Loader2 className="mr-2 size-3.5 animate-spin" /> Загрузка макетов…
              </div>
            ) : items.length === 0 ? (
              <div className="py-8 text-center text-xs text-muted-foreground">
                Нет макетов. Нажмите «Новый макет», чтобы создать карточку.
              </div>
            ) : (
              <div className="space-y-1.5">
                {items.map((item) => {
                  const isSelected = selectedId === item.id;
                  const isPublished = item.status === 'published';
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedId(item.id)}
                      className={cn(
                        'w-full text-left rounded-xl p-3 transition-all border block cursor-pointer',
                        isSelected
                          ? 'bg-primary/10 border-primary/40 shadow-xs'
                          : 'border-transparent hover:bg-muted/50 hover:border-border/60',
                      )}
                    >
                      <div className="font-semibold text-xs text-foreground leading-snug">{item.name}</div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1.5 text-[10px]">
                        {item.isSystem ? (
                          <span className="rounded bg-zinc-500/10 border border-zinc-500/20 px-1 py-0.2 font-mono font-bold text-zinc-600 dark:text-zinc-400">
                            [СИСТЕМНЫЙ]
                          </span>
                        ) : isPublished ? (
                          <span className="rounded bg-emerald-500/10 border border-emerald-500/20 px-1 py-0.2 font-mono font-bold text-emerald-700 dark:text-emerald-400">
                            [ОПУБЛИКОВАН]
                          </span>
                        ) : (
                          <span className="rounded bg-amber-500/10 border border-amber-500/20 px-1 py-0.2 font-mono font-bold text-amber-700 dark:text-amber-400">
                            [ЧЕРНОВИК]
                          </span>
                        )}
                        <span className="text-muted-foreground">·</span>
                        <span className="text-muted-foreground">
                          {metadataLabel(LAYOUT_SCOPE_LABELS, item.scope)}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Правая панель: Студия макета */}
          {!draft ? (
            <div className="flex min-h-80 items-center justify-center rounded-2xl border border-dashed bg-card text-xs text-muted-foreground">
              Выберите макет из каталога слева или создайте новый
            </div>
          ) : (
            <main className="space-y-4">
              {/* Свойства макета */}
              <section className="rounded-2xl border border-border/70 bg-card p-4 shadow-xs space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <Input
                      value={draft.name}
                      disabled={!editable}
                      onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                      placeholder="Название макета..."
                      className="font-bold text-base h-9 border-0 bg-transparent hover:bg-muted/40 focus-visible:ring-1 focus-visible:ring-primary/40 px-2 rounded-lg transition-colors shadow-none"
                    />
                  </div>

                  {editable && (
                    <div className="flex items-center gap-2 shrink-0">
                      <Button variant="outline" size="sm" onClick={save} disabled={saving} className="h-8 text-xs gap-1.5">
                        <Save className="size-3.5" /> Сохранить черновик
                      </Button>
                      <Button size="sm" onClick={publish} disabled={saving} className="h-8 text-xs gap-1.5 shadow-xs">
                        <Send className="size-3.5" /> Опубликовать
                      </Button>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-border/40 text-xs">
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
                      <SelectTrigger className="h-8 text-xs mt-1">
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
                        <SelectTrigger className="h-8 text-xs mt-1">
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
                        <SelectTrigger className="h-8 text-xs mt-1">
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
              </section>

              {/* Онбординг-баннер для защищенных системных макетов */}
              {draft.isSystem ? (
                <div className="rounded-2xl border border-primary/20 bg-primary/5 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-primary/20 px-2 py-0.5 font-mono text-[10px] font-bold text-primary uppercase">
                        [БАЗОВЫЙ МАКЕТ HEEW]
                      </span>
                      <span className="font-semibold text-xs text-foreground">Защищенный системный макет</span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Этот макет защищен от прямых правок. Чтобы изменить набор полей, порядок блоков или виджеты под регламенты вашей клиники, создайте рабочую версию.
                    </p>
                  </div>
                  <Button onClick={createDraft} size="sm" className="shrink-0 gap-1.5 font-semibold text-xs h-8 shadow-xs">
                    <CopyPlus className="size-3.5" /> Создать версию клиники
                  </Button>
                </div>
              ) : null}

              {/* Конструктор вкладок и блоков полей */}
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
                                <span className="rounded bg-zinc-500/10 border border-zinc-500/20 px-1.5 py-0.2 font-mono text-[9px] text-zinc-600 dark:text-zinc-400">
                                  [ЗАЩИЩЁН]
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

              {/* Живой предпросмотр карточки */}
              <section className="overflow-hidden rounded-2xl border border-border/70 bg-muted/20 shadow-xs">
                <div className="flex items-center justify-between border-b bg-card p-3">
                  <div className="flex items-center gap-2">
                    <Eye className="size-4 text-primary" />
                    <span className="font-bold text-xs">Предпросмотр карточки объекта</span>
                  </div>
                  <div className="flex rounded-lg bg-muted p-0.5 text-xs">
                    <Button
                      size="sm"
                      variant={preview === 'desktop' ? 'secondary' : 'ghost'}
                      onClick={() => setPreview('desktop')}
                      className="h-7 px-2.5 gap-1 text-xs cursor-pointer"
                    >
                      <Monitor className="size-3.5" /> Компьютер
                    </Button>
                    <Button
                      size="sm"
                      variant={preview === 'mobile' ? 'secondary' : 'ghost'}
                      onClick={() => setPreview('mobile')}
                      className="h-7 px-2.5 gap-1 text-xs cursor-pointer"
                    >
                      <Smartphone className="size-3.5" /> Телефон
                    </Button>
                  </div>
                </div>
                <div className="p-4 bg-muted/10">
                  <RecordLayoutPreview layout={draft} compact={preview === 'mobile'} fieldLabels={fieldLabels} />
                </div>
              </section>
            </main>
          )}
        </div>
      )}

      {/* 4. ВКЛАДКА 2: ПРЕДСТАВЛЕНИЯ СПИСКОВ (LIST VIEWS) */}
      {activeMainTab === 'views' && (
        <div className="grid gap-4 xl:grid-cols-[280px_minmax(0,1fr)] items-start">
          {/* Левая панель: Каталог представлений списков */}
          <div className="space-y-2 rounded-2xl border border-border/70 bg-card p-3 shadow-xs">
            <div className="flex items-center justify-between pb-2 border-b border-border/40">
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Представления ({views.length})
              </span>
              <Button onClick={createDefaultView} size="sm" className="h-7 text-xs px-2.5 gap-1 shadow-xs" disabled={saving}>
                <Plus className="size-3.5" /> Новая таблица
              </Button>
            </div>

            {loading ? (
              <div className="flex items-center justify-center p-6 text-xs text-muted-foreground">
                <Loader2 className="mr-2 size-3.5 animate-spin" /> Загрузка представлений…
              </div>
            ) : views.length === 0 ? (
              <div className="py-6 text-center text-xs text-muted-foreground space-y-3">
                <p>Нет сохранённых представлений для этого объекта.</p>
                <Button onClick={createDefaultView} size="sm" variant="outline" className="text-xs h-8 gap-1.5" disabled={saving}>
                  <Plus className="size-3.5" /> Создать базовую таблицу
                </Button>
              </div>
            ) : (
              <div className="space-y-1.5">
                {views.map((v) => {
                  const isSelected = selectedViewId === v.id;
                  const colsCount = v.columns?.filter((c) => c.visible)?.length || 0;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setSelectedViewId(v.id)}
                      className={cn(
                        'w-full text-left rounded-xl p-3 transition-all border block cursor-pointer',
                        isSelected
                          ? 'bg-primary/10 border-primary/40 shadow-xs'
                          : 'border-transparent hover:bg-muted/50 hover:border-border/60',
                      )}
                    >
                      <div className="font-semibold text-xs text-foreground leading-snug">{v.name}</div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1.5 text-[10px]">
                        <span className="rounded bg-muted px-1.5 py-0.2 font-mono uppercase text-muted-foreground">
                          [{v.type === 'table' ? 'ТАБЛИЦА' : v.type === 'kanban' ? 'КАНБАН' : 'КАЛЕНДАРЬ'}]
                        </span>
                        <span className="text-muted-foreground">·</span>
                        <span className="text-muted-foreground">{colsCount} колонок</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Правая панель: Инспектор колонок таблицы или Smart Empty State */}
          {!selectedView ? (
            <div className="rounded-2xl border border-dashed bg-card p-8 text-center flex flex-col items-center justify-center min-h-80 space-y-3">
              <div className="size-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center">
                <Table className="size-6" />
              </div>
              <div className="max-w-md space-y-1">
                <h3 className="font-bold text-sm text-foreground">Настройка представлений списков</h3>
                <p className="text-xs text-muted-foreground">
                  Представления определяют набор и порядок отображаемых колонок по умолчанию в реестрах пациентов, клиентов и приемов для всей клиники.
                </p>
              </div>
              <Button onClick={createDefaultView} size="sm" className="gap-1.5 text-xs shadow-xs" disabled={saving}>
                <Plus className="size-3.5" /> Создать базовое представление
              </Button>
            </div>
          ) : (
            <main className="space-y-4">
              <section className="rounded-2xl border border-border/70 bg-card p-4 shadow-xs space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h2 className="font-bold text-base text-foreground flex items-center gap-2">
                      <Table className="size-4 text-primary" />
                      <span>{selectedView.name}</span>
                    </h2>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Управление видимыми столбцами по умолчанию для всех врачей и администраторов клиники.
                    </p>
                  </div>
                  <span className="rounded-full bg-primary/10 border border-primary/20 px-2.5 py-0.5 font-mono text-[10px] text-primary font-bold self-start">
                    [{selectedView.visibility === 'shared' ? 'ОБЩЕЕ ДЛЯ ВСЕХ' : selectedView.visibility === 'system' ? 'СИСТЕМНОЕ' : 'ПЕРСОНАЛЬНОЕ'}]
                  </span>
                </div>

                <div className="pt-3 border-t border-border/40">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Колонки таблицы реестра ({fieldOptions.length} доступно)
                    </span>
                    <span className="text-xs text-muted-foreground font-medium">
                      Включено: {selectedView.columns?.filter((c) => c.visible)?.length || 0}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                    {fieldOptions.map((field) => {
                      const col = selectedView.columns?.find((c) => c.fieldCode === field.code);
                      const isVisible = col ? col.visible : false;

                      return (
                        <div
                          key={field.code}
                          className={cn(
                            'p-2.5 rounded-xl border flex items-center justify-between gap-2 transition-colors',
                            isVisible ? 'bg-primary/5 border-primary/30' : 'bg-muted/20 border-border/50 opacity-70',
                          )}
                        >
                          <div className="min-w-0">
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
                </div>
              </section>
            </main>
          )}
        </div>
      )}
    </div>
  );
}
