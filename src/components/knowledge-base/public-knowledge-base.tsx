import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, BookOpen, Check, ChevronDown, Clock3, Home, Menu, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

type ArticleStatus = 'draft' | 'published';
type ArticleSummary = { id: number; code: string; slug: string; title: string; summary: string; status: ArticleStatus };
type Category = { id: number; code: string; title: string; priority: string; articles: ArticleSummary[] };
type Article = ArticleSummary & { bodyMarkdown: string; categoryCode: string; categoryTitle: string; publishedAt: string | null; updatedAt: string | null };
type Heading = { id: string; title: string; level: number };

const normalizeText = (value: string) => value.toLocaleLowerCase('ru').replace(/[«»“”"'`*_()[\]]/g, '').trim();

function headingId(title: string, index: number) {
  const base = normalizeText(title).replace(/[^a-zа-яё0-9]+/giu, '-').replace(/^-|-$/g, '');
  return `${base || 'section'}-${index + 1}`;
}

function getHeadings(markdown: string): Heading[] {
  return markdown.split(/\r?\n/).flatMap((line) => {
    const match = line.match(/^(##|###)\s+(.+)$/);
    return match ? [{ id: '', title: match[2].replace(/\*\*/g, ''), level: match[1].length }] : [];
  }).map((heading, index) => ({ ...heading, id: headingId(heading.title, index) }));
}

function inlineMarkdown(text: string): React.ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).filter(Boolean).map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**')) return <strong key={index} className="font-semibold text-zinc-950">{part.slice(2, -2)}</strong>;
    if (part.startsWith('`') && part.endsWith('`')) return <code key={index} className="rounded-md border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 font-mono text-[.88em] text-zinc-800">{part.slice(1, -1)}</code>;
    return <React.Fragment key={index}>{part}</React.Fragment>;
  });
}

function MarkdownArticle({ value, headings }: { value: string; headings: Heading[] }) {
  const blocks: React.ReactNode[] = [];
  const lines = value.split(/\r?\n/);
  let list: { ordered: boolean; items: string[] } | null = null;
  let headingIndex = 0;

  const flushList = () => {
    if (!list) return;
    const ListTag = list.ordered ? 'ol' : 'ul';
    blocks.push(
      <ListTag key={`list-${blocks.length}`} className={`my-5 space-y-2.5 pl-6 leading-7 text-zinc-700 ${list.ordered ? 'list-decimal marker:font-medium marker:text-zinc-500' : 'list-disc marker:text-zinc-400'}`}>
        {list.items.map((item, index) => {
          const checklist = item.match(/^\[ \]\s+(.+)$/);
          return checklist ? <li key={index} className="-ml-6 flex list-none items-start gap-3 rounded-lg py-1"><span className="mt-1 flex size-4 shrink-0 items-center justify-center rounded border border-zinc-300 bg-white" aria-hidden="true"><Check className="size-2.5 text-transparent" /></span><span>{inlineMarkdown(checklist[1])}</span></li> : <li key={index} className="pl-1">{inlineMarkdown(item)}</li>;
        })}
      </ListTag>,
    );
    list = null;
  };

  lines.forEach((line) => {
    const item = line.match(/^(-|\d+\.)\s+(.+)$/);
    if (item) {
      const ordered = item[1] !== '-';
      if (list && list.ordered !== ordered) flushList();
      list ||= { ordered, items: [] };
      list.items.push(item[2]);
      return;
    }
    flushList();
    if (!line.trim() || line === '---') return;
    if (line.startsWith('### ') || line.startsWith('## ')) {
      const heading = headings[headingIndex++];
      blocks.push(<h2 id={heading?.id} key={blocks.length} className="scroll-mt-24 border-t border-zinc-100 pt-9 first:border-0 first:pt-0 mt-11 mb-4 text-[24px] font-semibold leading-tight tracking-[-.025em] text-zinc-950">{inlineMarkdown(line.replace(/^#{2,3}\s+/, ''))}</h2>);
    } else if (line.startsWith('> ')) {
      blocks.push(<blockquote key={blocks.length} className="my-7 rounded-xl border border-violet-200 bg-violet-50/70 px-5 py-4 text-[15px] leading-7 text-violet-950"><span className="mb-1 block text-xs font-semibold uppercase tracking-[.12em] text-violet-700">Обратите внимание</span>{inlineMarkdown(line.slice(2))}</blockquote>);
    } else {
      blocks.push(<p key={blocks.length} className="my-4 text-[15px] leading-7 text-zinc-700 sm:text-base sm:leading-7">{inlineMarkdown(line)}</p>);
    }
  });
  flushList();
  return <div>{blocks}</div>;
}

function StatusMark({ status }: { status: ArticleStatus }) {
  return status === 'published' ? <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-emerald-500" aria-label="Опубликовано" /> : <span className="mt-1.5 size-1.5 shrink-0 rounded-full border border-zinc-300" aria-label="Готовится" />;
}

function DocsSidebar({ categories, currentSlug, query, setQuery, onNavigate }: { categories: Category[]; currentSlug: string; query: string; setQuery: (value: string) => void; onNavigate?: () => void }) {
  const [openCategories, setOpenCategories] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!categories.length) return;
    const currentCategory = categories.find((category) => category.articles.some((item) => item.slug === currentSlug));
    setOpenCategories((previous) => {
      if (currentCategory && previous.has(currentCategory.code)) return previous;
      if (!currentCategory && previous.size) return previous;
      const next = new Set(previous);
      next.add(currentCategory?.code || categories[0].code);
      return next;
    });
  }, [categories, currentSlug]);

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="border-b border-zinc-200 p-4 lg:hidden"><div className="relative"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-zinc-400" /><Input aria-label="Поиск по документации" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Поиск" className="h-10 rounded-lg border-zinc-200 bg-zinc-50 pl-9 shadow-none" /></div></div>
      <nav className="min-h-0 flex-1 overflow-y-auto px-3 py-5" aria-label="Разделы документации">
        <a href="/docs" onClick={onNavigate} className={`mb-4 flex h-9 items-center gap-2 rounded-lg px-3 text-sm font-medium ${!currentSlug ? 'bg-zinc-100 text-zinc-950' : 'text-zinc-600 hover:bg-zinc-50 hover:text-zinc-950'}`}><Home className="size-4" />Обзор документации</a>
        <p className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-[.14em] text-zinc-400">Руководства</p>
        <div className="space-y-0.5">{categories.map((category) => {
          return <details key={category.id} open={openCategories.has(category.code)} onToggle={(event) => { const isOpen = event.currentTarget.open; setOpenCategories((previous) => { const next = new Set(previous); if (isOpen) next.add(category.code); else next.delete(category.code); return next; }); }} className="group/details"><summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50 hover:text-zinc-950 [&::-webkit-details-marker]:hidden"><span>{category.title}</span><ChevronDown className="size-3.5 shrink-0 text-zinc-400 transition-transform group-open/details:rotate-180" /></summary><div className="mb-2 ml-3 border-l border-zinc-200 pl-2">{category.articles.map((item) => item.status === 'published' ? <a key={item.id} href={`/docs/${item.slug}`} onClick={onNavigate} className={`flex items-start gap-2 rounded-md px-3 py-2 text-[13px] leading-5 ${item.slug === currentSlug ? 'bg-violet-50 font-medium text-violet-800' : 'text-zinc-500 hover:bg-zinc-50 hover:text-zinc-900'}`}><StatusMark status={item.status} /><span>{item.title}</span></a> : <div key={item.id} className="flex items-start gap-2 px-3 py-2 text-[13px] leading-5 text-zinc-400"><StatusMark status={item.status} /><span>{item.title}</span></div>)}</div></details>;
        })}</div>
      </nav>
      <div className="border-t border-zinc-200 px-5 py-4 text-xs leading-5 text-zinc-500">Не нашли ответ?<br /><a href="/login" className="font-medium text-zinc-900 hover:underline">Войдите и напишите в поддержку</a></div>
    </div>
  );
}

export function PublicKnowledgeBase() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [article, setArticle] = useState<Article | null>(null);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const slug = window.location.pathname.replace(/\/+$/, '').split('/')[2] || '';

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === '/' && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') { event.preventDefault(); searchRef.current?.focus(); }
      if (event.key === 'Escape') setQuery('');
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true); setError('');
      try {
        const catalogResponse = await fetch('/api/knowledge');
        if (!catalogResponse.ok) throw new Error('Не удалось загрузить документацию');
        const catalog = await catalogResponse.json();
        if (cancelled) return;
        setCategories(catalog.categories || []);
        if (slug) {
          const articleResponse = await fetch(`/api/knowledge/articles/${encodeURIComponent(slug)}`);
          if (!articleResponse.ok) throw new Error(articleResponse.status === 404 ? 'Статья ещё не опубликована' : 'Не удалось загрузить статью');
          const articleData = await articleResponse.json();
          if (!cancelled) setArticle(articleData.article);
        } else setArticle(null);
      } catch (loadError) {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : 'Не удалось загрузить документацию');
      } finally { if (!cancelled) setLoading(false); }
    };
    void load();
    return () => { cancelled = true; };
  }, [slug]);

  const allArticles = useMemo(() => categories.flatMap((category) => category.articles.map((item) => ({ ...item, categoryTitle: category.title }))), [categories]);
  const searchResults = useMemo(() => { const normalized = normalizeText(query); return normalized ? allArticles.filter((item) => normalizeText(`${item.code} ${item.title} ${item.categoryTitle}`).includes(normalized)).slice(0, 9) : []; }, [allArticles, query]);
  const headings = useMemo(() => getHeadings(article?.bodyMarkdown || ''), [article?.bodyMarkdown]);
  const publishedCount = allArticles.filter((item) => item.status === 'published').length;
  const firstArticle = allArticles.find((item) => item.code === 'KB-001');
  const readingMinutes = article ? Math.max(1, Math.ceil(article.bodyMarkdown.split(/\s+/).length / 180)) : 0;
  const currentIndex = article ? allArticles.findIndex((item) => item.id === article.id) : -1;
  const previousArticle = currentIndex > 0 ? allArticles.slice(0, currentIndex).reverse().find((item) => item.status === 'published') : undefined;
  const nextArticle = currentIndex >= 0 ? allArticles.slice(currentIndex + 1).find((item) => item.status === 'published') : undefined;

  return (
    <div className="min-h-screen bg-white text-zinc-950">
      <header className="fixed inset-x-0 top-0 z-50 h-14 border-b border-zinc-200 bg-white/95 backdrop-blur-xl"><div className="public-container flex h-full items-center"><a href="/" className="flex shrink-0 items-center gap-2" aria-label="На главную Heew"><img src="/favicon.svg" alt="" className="size-7" /><span className="text-sm font-semibold tracking-tight">Heew</span></a><span className="mx-3 h-4 w-px bg-zinc-200" /><a href="/docs" className="text-sm font-medium text-zinc-600 hover:text-zinc-950">Документация</a><div className="relative mx-auto hidden w-full max-w-[460px] lg:block"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-zinc-400" /><Input ref={searchRef} aria-label="Поиск по документации" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Поиск по документации" className="h-9 rounded-lg border-zinc-200 bg-zinc-50 pl-9 pr-12 text-sm shadow-none focus-visible:bg-white" /><span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-zinc-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-zinc-400">/</span></div><div className="ml-auto flex items-center gap-1"><a href="/status" className="hidden rounded-lg px-3 py-2 text-sm text-zinc-500 hover:bg-zinc-50 hover:text-zinc-950 sm:block">Статус</a><a href="/login" className="hidden rounded-lg px-3 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50 hover:text-zinc-950 sm:block">Войти</a><Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setMenuOpen(true)} aria-label="Открыть разделы"><Menu className="size-5" /></Button></div></div></header>

      {query && <div className="fixed left-1/2 top-[50px] z-[60] hidden w-[min(560px,calc(100vw-32px))] -translate-x-1/2 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-[0_18px_60px_rgba(0,0,0,.16)] lg:block"><div className="border-b border-zinc-100 px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[.12em] text-zinc-400">Результаты поиска</div>{searchResults.length ? <div className="p-1.5">{searchResults.map((item) => item.status === 'published' ? <a key={item.id} href={`/docs/${item.slug}`} className="flex items-start gap-3 rounded-lg px-3 py-3 hover:bg-zinc-50"><StatusMark status={item.status} /><span className="min-w-0"><span className="block text-sm font-medium text-zinc-900">{item.title}</span><span className="mt-0.5 block text-xs text-zinc-400">{item.categoryTitle} · {item.code}</span></span></a> : <div key={item.id} className="flex items-start gap-3 px-3 py-3"><StatusMark status={item.status} /><span><span className="block text-sm text-zinc-500">{item.title}</span><span className="mt-0.5 block text-xs text-zinc-400">Готовится · {item.code}</span></span></div>)}</div> : <div className="px-5 py-8 text-center text-sm text-zinc-500">По вашему запросу ничего не найдено</div>}</div>}

      {menuOpen && <div className="fixed inset-0 z-[70] lg:hidden"><button type="button" className="absolute inset-0 bg-black/25" onClick={() => setMenuOpen(false)} aria-label="Закрыть меню" /><aside className="absolute inset-y-0 left-0 flex w-[min(340px,88vw)] flex-col border-r border-zinc-200 bg-white shadow-2xl"><div className="flex h-14 items-center justify-between border-b border-zinc-200 px-4"><span className="text-sm font-semibold">Документация</span><Button variant="ghost" size="icon" onClick={() => setMenuOpen(false)} aria-label="Закрыть разделы"><X className="size-5" /></Button></div><DocsSidebar categories={categories} currentSlug={slug} query={query} setQuery={setQuery} onNavigate={() => setMenuOpen(false)} /></aside></div>}
      <aside className="fixed bottom-0 left-0 top-14 hidden w-[280px] border-r border-zinc-200 lg:block"><DocsSidebar categories={categories} currentSlug={slug} query={query} setQuery={setQuery} /></aside>

      <div className="pt-14 lg:pl-[280px]">
        {loading ? <div className="flex min-h-[calc(100vh-56px)] items-center justify-center text-sm text-zinc-500">Загружаем документацию...</div> : error ? <div className="mx-auto flex min-h-[calc(100vh-56px)] max-w-xl flex-col items-center justify-center px-5 text-center"><BookOpen className="mb-5 size-9 text-zinc-300" /><h1 className="text-2xl font-semibold">{error}</h1><p className="mt-3 text-sm leading-6 text-zinc-500">Откройте каталог, чтобы увидеть опубликованные инструкции и редакционный план.</p><Button asChild className="mt-6"><a href="/docs">Вернуться в каталог</a></Button></div> : article ? (
          <div className="public-container grid grid-cols-1 gap-12 py-10 xl:grid-cols-[minmax(0,760px)_220px] xl:justify-between xl:gap-20 xl:py-14">
            <main className="min-w-0"><div className="mb-7 flex items-center gap-2 text-xs text-zinc-500"><a href="/docs" className="hover:text-zinc-950">Документация</a><span>/</span><span>{article.categoryTitle}</span></div><header className="border-b border-zinc-200 pb-9"><div className="mb-4 flex items-center gap-3"><span className="rounded-md border border-zinc-200 bg-zinc-50 px-2 py-1 font-mono text-[11px] font-medium text-zinc-500">{article.code}</span><span className="flex items-center gap-1.5 text-xs text-zinc-400"><Clock3 className="size-3.5" />{readingMinutes} мин чтения</span></div><h1 className="max-w-3xl text-[36px] font-semibold leading-[1.13] tracking-[-.04em] sm:text-[46px]">{article.title}</h1>{article.summary && <p className="mt-5 max-w-2xl text-lg leading-8 text-zinc-500">{article.summary}</p>}</header><article className="pt-3"><MarkdownArticle value={article.bodyMarkdown} headings={headings} /></article><footer className="mt-14 border-t border-zinc-200 pt-7"><div className="grid gap-3 sm:grid-cols-2">{previousArticle ? <a href={`/docs/${previousArticle.slug}`} className="rounded-xl border border-zinc-200 p-4 transition hover:border-zinc-300 hover:bg-zinc-50"><span className="flex items-center gap-1 text-xs text-zinc-400"><ArrowLeft className="size-3" />Предыдущая</span><span className="mt-2 block text-sm font-medium">{previousArticle.title}</span></a> : <span />}{nextArticle && <a href={`/docs/${nextArticle.slug}`} className="rounded-xl border border-zinc-200 p-4 text-right transition hover:border-zinc-300 hover:bg-zinc-50"><span className="flex items-center justify-end gap-1 text-xs text-zinc-400">Следующая<ArrowRight className="size-3" /></span><span className="mt-2 block text-sm font-medium">{nextArticle.title}</span></a>}</div><p className="mt-10 text-xs text-zinc-400">Полная версия статьи: {article.bodyMarkdown.length.toLocaleString('ru-RU')} знаков · {headings.length} разделов</p></footer></main>
            <aside className="hidden xl:block"><div className="sticky top-24"><p className="mb-3 text-xs font-semibold text-zinc-500">На этой странице</p><nav className="space-y-2 border-l border-zinc-200 pl-4">{headings.map((heading) => <a key={heading.id} href={`#${heading.id}`} className="block text-[13px] leading-5 text-zinc-500 transition hover:text-zinc-950">{heading.title}</a>)}</nav></div></aside>
          </div>
        ) : (
          <main className="public-container py-12 lg:py-16"><section className="max-w-3xl border-b border-zinc-200 pb-12"><span className="text-xs font-semibold uppercase tracking-[.16em] text-violet-700">Heew Knowledge Base</span><h1 className="mt-4 text-[42px] font-semibold leading-[1.05] tracking-[-.045em] sm:text-[58px]">Документация для<br className="hidden sm:block" /> ветеринарных клиник</h1><p className="mt-6 max-w-2xl text-lg leading-8 text-zinc-500">Пошаговые инструкции по настройке Heew, ежедневной работе команды и контролю клиники.</p><div className="mt-7 flex flex-wrap gap-x-6 gap-y-2 text-sm text-zinc-400"><span>{categories.length} разделов</span><span>{allArticles.length} статей в плане</span><span>{publishedCount} опубликовано</span></div></section>
            {firstArticle && <a href={`/docs/${firstArticle.slug}`} className="group my-10 grid overflow-hidden rounded-2xl border border-zinc-200 bg-zinc-950 text-white transition hover:border-zinc-400 sm:grid-cols-[1fr_auto]"><div className="p-6 sm:p-8"><span className="text-xs font-medium text-zinc-400">Рекомендуем начать здесь · {firstArticle.code}</span><h2 className="mt-3 max-w-2xl text-2xl font-semibold tracking-[-.025em] sm:text-3xl">{firstArticle.title}</h2><p className="mt-3 max-w-xl text-sm leading-6 text-zinc-400">Полный маршрут первого запуска: профиль клиники, филиалы, роли, клиент, питомец, запись и проверка дашборда.</p></div><div className="flex items-end justify-end p-6 sm:p-8"><span className="flex size-10 items-center justify-center rounded-full bg-white text-zinc-950 transition-transform group-hover:translate-x-1"><ArrowRight className="size-4" /></span></div></a>}
            <div className="mb-5 flex items-end justify-between"><div><h2 className="text-2xl font-semibold tracking-tight">Все разделы</h2><p className="mt-1 text-sm text-zinc-500">Статьи с пустым индикатором уже стоят в редакционном плане.</p></div></div><div className="grid gap-x-10 border-t border-zinc-200 md:grid-cols-2 xl:grid-cols-3">{categories.map((category) => <section id={`category-${category.code}`} key={category.id} className="border-b border-zinc-200 py-7"><div className="mb-4 flex items-start justify-between gap-4"><div><span className="font-mono text-[10px] font-medium text-zinc-400">{category.code.slice(0, 2)}</span><h3 className="mt-1 text-base font-semibold">{category.title}</h3></div><span className="text-xs text-zinc-400">{category.articles.length}</span></div><div className="space-y-1">{category.articles.map((item) => item.status === 'published' ? <a key={item.id} href={`/docs/${item.slug}`} className="group flex items-start gap-2 rounded-lg py-2 text-sm leading-5 text-zinc-700 hover:text-violet-700"><StatusMark status={item.status} /><span>{item.title}</span></a> : <div key={item.id} className="flex items-start gap-2 py-2 text-sm leading-5 text-zinc-400"><StatusMark status={item.status} /><span>{item.title}</span></div>)}</div></section>)}</div></main>
        )}
      </div>
    </div>
  );
}
