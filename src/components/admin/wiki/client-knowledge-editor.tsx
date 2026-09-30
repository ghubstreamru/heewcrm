import { useEffect, useMemo, useState } from 'react';
import { Archive, BookOpen, Eye, FilePenLine, RotateCcw, Save, Search } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/context/auth-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';

type Category = { id: number; title: string; priority: string };
type Article = {
  id: number;
  categoryId: number;
  code: string;
  slug: string;
  title: string;
  summary: string;
  bodyMarkdown: string;
  status: 'draft' | 'published' | 'archived';
  version: number;
  updatedAt: string;
};

const STATUS_LABELS = { draft: 'Черновик', published: 'Опубликовано', archived: 'В архиве' } as const;

async function request(url: string, options?: RequestInit) {
  const response = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...options });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Не удалось выполнить действие');
  return data;
}

export function ClientKnowledgeEditor() {
  const { isSuperAdmin } = useAuth();
  const [categories, setCategories] = useState<Category[]>([]);
  const [articles, setArticles] = useState<Article[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState({ title: '', summary: '', bodyMarkdown: '' });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = async (preferredId?: number) => {
    setLoading(true);
    setError('');
    try {
      const data = await request('/api/admin/knowledge');
      setCategories(data.categories || []);
      setArticles(data.articles || []);
      setSelectedId((current) => preferredId || current || data.articles?.[0]?.id || null);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Не удалось загрузить редактор');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);
  const selected = articles.find((article) => article.id === selectedId) || null;
  useEffect(() => {
    if (selected) setDraft({ title: selected.title, summary: selected.summary, bodyMarkdown: selected.bodyMarkdown });
  }, [selected]);

  const isDirty = Boolean(selected) && (
    draft.title !== selected?.title || draft.summary !== selected?.summary || draft.bodyMarkdown !== selected?.bodyMarkdown
  );
  const normalizedQuery = query.trim().toLocaleLowerCase('ru');
  const filtered = useMemo(() => articles.filter((article) => !normalizedQuery || `${article.code} ${article.title}`.toLocaleLowerCase('ru').includes(normalizedQuery)), [articles, normalizedQuery]);
  const counts = useMemo(() => ({
    published: articles.filter((article) => article.status === 'published').length,
    draft: articles.filter((article) => article.status === 'draft').length,
    archived: articles.filter((article) => article.status === 'archived').length,
  }), [articles]);

  const save = async () => {
    if (!selected) return;
    setSaving(true);
    try {
      await request(`/api/admin/knowledge/articles/${selected.id}`, { method: 'PUT', body: JSON.stringify(draft) });
      toast.success('Изменения сохранены');
      await load(selected.id);
    } catch (saveError) {
      toast.error(saveError instanceof Error ? saveError.message : 'Не удалось сохранить статью');
    } finally {
      setSaving(false);
    }
  };

  const action = async (name: 'publish' | 'archive' | 'restore') => {
    if (!selected) return;
    if (name === 'archive' && !window.confirm('Архивировать статью? Она исчезнет из публичной документации, но текст и история версий сохранятся.')) return;
    setSaving(true);
    try {
      if (isDirty) await request(`/api/admin/knowledge/articles/${selected.id}`, { method: 'PUT', body: JSON.stringify(draft) });
      await request(`/api/admin/knowledge/articles/${selected.id}/${name}`, { method: 'POST' });
      toast.success(name === 'publish' ? 'Статья опубликована' : name === 'archive' ? 'Статья перемещена в архив' : 'Статья восстановлена как черновик');
      await load(selected.id);
    } catch (actionError) {
      toast.error(actionError instanceof Error ? actionError.message : 'Не удалось выполнить действие');
    } finally {
      setSaving(false);
    }
  };

  if (loading && !articles.length) return <div className="flex min-h-[420px] items-center justify-center text-sm text-muted-foreground">Загружаем редакционный каталог...</div>;
  if (error) return <div className="rounded-xl border border-destructive/20 bg-destructive/5 p-6"><p className="font-medium">Редактор недоступен</p><p className="mt-2 text-sm text-muted-foreground">{error}</p><Button className="mt-4" variant="outline" onClick={() => void load()}>Повторить</Button></div>;

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border bg-card p-4"><p className="text-xs text-muted-foreground">Опубликовано</p><p className="mt-1 text-2xl font-semibold">{counts.published}</p></div>
        <div className="rounded-xl border bg-card p-4"><p className="text-xs text-muted-foreground">Черновики</p><p className="mt-1 text-2xl font-semibold">{counts.draft}</p></div>
        <div className="rounded-xl border bg-card p-4"><p className="text-xs text-muted-foreground">В архиве</p><p className="mt-1 text-2xl font-semibold">{counts.archived}</p></div>
      </div>

      {!isSuperAdmin && <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">Каталог доступен для просмотра. Редактировать и публиковать статьи может только супер-администратор.</div>}

      <div className="grid min-h-[680px] overflow-hidden rounded-2xl border bg-card lg:grid-cols-[340px_minmax(0,1fr)]">
        <aside className="border-b bg-muted/20 lg:border-b-0 lg:border-r">
          <div className="sticky top-0 border-b bg-card p-4"><div className="relative"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input aria-label="Поиск статьи в редакторе" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Код или название" className="pl-9" /></div></div>
          <div className="max-h-[620px] overflow-y-auto p-2">
            {categories.map((category) => {
              const categoryArticles = filtered.filter((article) => article.categoryId === category.id);
              if (!categoryArticles.length) return null;
              return <section key={category.id} className="mb-4"><div className="flex items-center justify-between px-2 py-2"><h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{category.title}</h3><span className="text-[11px] text-muted-foreground">{categoryArticles.length}</span></div><div className="space-y-1">{categoryArticles.map((article) => <button key={article.id} type="button" onClick={() => setSelectedId(article.id)} className={`w-full rounded-lg px-3 py-2.5 text-left transition-colors ${selectedId === article.id ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'}`}><span className={`block text-[10px] font-semibold ${selectedId === article.id ? 'text-primary-foreground/70' : 'text-muted-foreground'}`}>{article.code} · {STATUS_LABELS[article.status]}</span><span className="mt-0.5 block text-sm leading-5">{article.title}</span></button>)}</div></section>;
            })}
          </div>
        </aside>

        <section className="min-w-0 p-4 sm:p-6">
          {!selected ? <div className="flex min-h-[560px] flex-col items-center justify-center text-center"><BookOpen className="size-10 text-muted-foreground/30" /><p className="mt-4 font-medium">Выберите статью</p></div> : <div className="mx-auto max-w-4xl">
            <div className="mb-6 flex flex-col gap-4 border-b pb-5 sm:flex-row sm:items-start sm:justify-between"><div><div className="flex flex-wrap items-center gap-2"><span className="rounded-md bg-muted px-2 py-1 text-xs font-semibold">{selected.code}</span><span className="text-xs text-muted-foreground">{STATUS_LABELS[selected.status]} · версия {selected.version}</span></div><h2 className="mt-3 text-2xl font-semibold tracking-tight">Редактор статьи</h2></div><div className="flex flex-wrap gap-2"><Button asChild variant="outline" size="sm"><a href={`/docs/${selected.slug}`} target="_blank" rel="noreferrer"><Eye className="size-4" />Предпросмотр</a></Button>{isSuperAdmin && selected.status !== 'archived' && <Button size="sm" disabled={!isDirty || saving} onClick={() => void save()} className={!isDirty ? 'bg-muted text-muted-foreground shadow-none' : undefined}><Save className="size-4" />{saving ? 'Сохраняем...' : 'Сохранить'}</Button>}</div></div>

            <fieldset disabled={!isSuperAdmin || selected.status === 'archived' || saving} className="space-y-5 disabled:opacity-70">
              <div className="space-y-2"><label htmlFor="kb-title" className="text-sm font-medium">Название статьи</label><Input id="kb-title" value={draft.title} onChange={(event) => setDraft((value) => ({ ...value, title: event.target.value }))} maxLength={180} /></div>
              <div className="space-y-2"><label htmlFor="kb-summary" className="text-sm font-medium">Краткое описание</label><Textarea id="kb-summary" value={draft.summary} onChange={(event) => setDraft((value) => ({ ...value, summary: event.target.value }))} maxLength={500} rows={3} placeholder="Что получит читатель после выполнения инструкции" /></div>
              <div className="space-y-2"><div className="flex items-end justify-between gap-3"><label htmlFor="kb-body" className="text-sm font-medium">Текст статьи</label><span className="text-xs text-muted-foreground">Markdown · {draft.bodyMarkdown.length} символов</span></div><Textarea id="kb-body" value={draft.bodyMarkdown} onChange={(event) => setDraft((value) => ({ ...value, bodyMarkdown: event.target.value }))} rows={22} className="min-h-[430px] resize-y font-mono text-sm leading-6" placeholder="### Результат\n\nОпишите шаги для пользователя..." /></div>
            </fieldset>

            {isSuperAdmin && <div className="mt-6 flex flex-wrap items-center gap-2 border-t pt-5">{selected.status === 'draft' && <Button disabled={saving || !draft.bodyMarkdown.trim()} onClick={() => void action('publish')}><FilePenLine className="size-4" />Опубликовать</Button>}{selected.status !== 'archived' && <Button variant="outline" disabled={saving} onClick={() => void action('archive')} className="text-destructive hover:text-destructive"><Archive className="size-4" />В архив</Button>}{selected.status === 'archived' && <Button disabled={saving} onClick={() => void action('restore')}><RotateCcw className="size-4" />Восстановить черновик</Button>}<p className="text-xs text-muted-foreground sm:ml-auto">Сохранение создаёт новую версию статьи.</p></div>}
          </div>}
        </section>
      </div>
    </div>
  );
}
