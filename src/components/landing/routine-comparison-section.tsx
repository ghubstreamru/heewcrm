import React, { useState, useMemo } from 'react';
import {
  Check,
  Search,
  Sparkles,
  ArrowRight,
  ExternalLink,
  Layers,
  Users,
  Calendar,
  Stethoscope,
  FlaskConical,
  Bed,
  Package,
  DollarSign,
  MessageSquare,
  Smartphone,
  Tag,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  X,
} from 'lucide-react';
import {
  COMPARISON_SYSTEMS,
  COMPARISON_CATEGORIES,
  COMPARISON_SUMMARY,
} from './comparison-data';
import type { ComparisonFeatureItem, ComparisonCategory } from './comparison-data';

interface RoutineComparisonSectionProps {
  onRegisterClick?: () => void;
  onDemoLoginClick?: () => void;
}

const CATEGORY_ICON_MAP: Record<string, React.ElementType> = {
  Layers,
  Users,
  Calendar,
  Stethoscope,
  FlaskConical,
  Bed,
  Package,
  DollarSign,
  MessageSquare,
  Smartphone,
  Tag,
};

const CATEGORY_SHORT_NAMES: Record<string, string> = {
  platform: 'Платформа',
  reception: 'Регистратура',
  schedule: 'Расписание',
  medical: 'Медицина',
  lab: 'Лаборатория',
  hospital: 'Стационар',
  warehouse: 'Склад',
  finance: 'Финансы',
  crm: 'CRM и чаты',
  portal: 'Кабинет',
  pricing: 'Тарифы',
};

export const RoutineComparisonSection: React.FC<RoutineComparisonSectionProps> = ({
  onRegisterClick,
  onDemoLoginClick,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [onlyDifferences, setOnlyDifferences] = useState<boolean>(false);
  const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>({});

  // Переключение сворачивания категории
  const toggleCategory = (id: string) => {
    setCollapsedCategories((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  // Проверка: отличаются ли значения в строке
  const isRowDifferent = (item: ComparisonFeatureItem): boolean => {
    const vals = [item.heew, item.vetmanager, item.getwell, item.vetais];
    return new Set(vals).size > 1;
  };

  // Общее количество отличающихся пунктов
  const totalDifferencesCount = useMemo(() => {
    let count = 0;
    COMPARISON_CATEGORIES.forEach((cat) => {
      cat.items.forEach((item) => {
        const vals = [item.heew, item.vetmanager, item.getwell, item.vetais];
        if (new Set(vals).size > 1) count++;
      });
    });
    return count;
  }, []);

  // Фильтрация данных
  const filteredCategories = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();

    return COMPARISON_CATEGORIES.map((cat) => {
      if (selectedCategory !== 'all' && cat.id !== selectedCategory) {
        return null;
      }

      const filteredItems = cat.items.filter((item) => {
        const matchesSearch = !q || item.feature.toLowerCase().includes(q);
        const matchesDiff = !onlyDifferences || isRowDifferent(item);
        return matchesSearch && matchesDiff;
      });

      if (filteredItems.length === 0) return null;

      return {
        ...cat,
        items: filteredItems,
      };
    }).filter(Boolean) as ComparisonCategory[];
  }, [selectedCategory, searchQuery, onlyDifferences]);

  const totalVisibleItems = useMemo(() => {
    return filteredCategories.reduce((acc, cat) => acc + cat.items.length, 0);
  }, [filteredCategories]);

  // Рендер ячейки статуса
  const renderCellBadge = (val: string, isHeew = false) => {
    const v = val.trim();

    // Отсутствует
    if (v === '—') {
      return (
        <span className="text-zinc-300 dark:text-zinc-600 font-medium text-base select-none">
          —
        </span>
      );
    }

    // Подтверждено галочкой (штатно)
    if (v === '✓' || v.startsWith('✓')) {
      return (
        <span
          className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700/80 shadow-2xs"
        >
          <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 stroke-[2.5]" />
        </span>
      );
    }

    // Частично / Доп. / Расширения (янтарная заливка)
    if (v.startsWith('Частично') || v.startsWith('Доп.') || v.startsWith('Через расширения')) {
      return (
        <span
          className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-950/80 dark:text-amber-300 border border-amber-300 dark:border-amber-700/80 shadow-2xs"
        >
          <Check className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 stroke-[2.5]" />
        </span>
      );
    }

    // Скоро / Скоро* (голубая заливка)
    if (v.startsWith('Скоро')) {
      return (
        <span
          className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-sky-100 text-sky-700 dark:bg-sky-950/80 dark:text-sky-300 border border-sky-300 dark:border-sky-700/80 shadow-2xs"
        >
          <Check className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 stroke-[2.5]" />
        </span>
      );
    }

    // Web / Web / Heew Care (функциональный веб-доступ)
    if (v.startsWith('Web')) {
      return (
        <span
          className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700/80 shadow-2xs"
        >
          <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 stroke-[2.5]" />
        </span>
      );
    }

    // Текстовые значения (в категории Тарифы: цены, дни триала, комиссии)
    return (
      <span
        className={`inline-flex items-center justify-center text-center text-xs font-semibold px-2 py-1 rounded-md leading-snug ${
          isHeew
            ? 'bg-violet-100/80 text-violet-900 dark:bg-violet-950/80 dark:text-violet-200'
            : 'bg-zinc-100 text-zinc-800 dark:bg-zinc-800/80 dark:text-zinc-200'
        }`}
      >
        {v}
      </span>
    );
  };

  return (
    <section
      id="comparison"
      className="py-20 bg-zinc-50 dark:bg-zinc-950 border-t border-zinc-200 dark:border-zinc-800"
    >
      <div className="mx-auto w-[95%] max-w-[1800px] px-2 sm:px-4 lg:px-6">
        {/* ЗАГОЛОВОК И ОПИСАНИЕ СРЕЗА */}
        <div className="text-center max-w-4xl mx-auto mb-10">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold bg-violet-100 text-violet-800 dark:bg-violet-950/70 dark:text-violet-300 border border-violet-200 dark:border-violet-800 mb-4">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Выбирайте лучшее</span>
          </div>
          <h2 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold text-zinc-900 dark:text-white tracking-tight">
            Честное сравнение ветеринарных CRM
          </h2>
          <p className="mt-4 text-base sm:text-lg text-zinc-600 dark:text-zinc-400 leading-relaxed">
            Открыто показываем свои плюсы и минусы в стадии бета-тестирования. Закрываем 93% от функционала конкурентов.
          </p>
        </div>

        {/* ПАНЕЛЬ УПРАВЛЕНИЯ: ВАРИАНТ 1 (КОМПАКТНЫЙ BAR) + 12 PILLS */}
        <div className="mb-6 p-3 sm:p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-xs space-y-3">
          {/* ВЕРХНЯЯ СТРОКА: ПОИСК + ТОЛЬКО ОТЛИЧИЯ + ОБОЗНАЧЕНИЯ + СЧЕТЧИК */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            {/* Поиск */}
            <div className="relative flex-1 min-w-[240px] max-w-md">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="Поиск по 128 возможностям (напр. касса, AI, склад)..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-8 py-2 text-xs sm:text-sm rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/80 text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus:outline-hidden focus:ring-2 focus:ring-violet-500 transition-all"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 rounded-md cursor-pointer"
                  title="Очистить поиск"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Легенда (4 статуса без поясняющего текста) + Действия справа */}
            <div className="flex flex-wrap items-center gap-3 sm:gap-4 justify-between sm:justify-end">
              {/* 4 статуса легенды без поясняющего текста */}
              <div className="flex flex-wrap items-center gap-3 sm:gap-4 text-xs font-medium text-zinc-600 dark:text-zinc-400">
                <div className="flex items-center gap-1.5">
                  <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-emerald-100 text-emerald-700 border border-emerald-300 dark:bg-emerald-950/80 dark:text-emerald-300 dark:border-emerald-700/80 shrink-0">
                    <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400 stroke-[2.5]" />
                  </span>
                  <span>Подтверждено</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-amber-100 text-amber-700 border border-amber-300 dark:bg-amber-950/80 dark:text-amber-300 dark:border-amber-700/80 shrink-0">
                    <Check className="w-3 h-3 text-amber-600 dark:text-amber-400 stroke-[2.5]" />
                  </span>
                  <span>Частично</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-sky-100 text-sky-700 border border-sky-300 dark:bg-sky-950/80 dark:text-sky-300 dark:border-sky-700/80 shrink-0">
                    <Check className="w-3 h-3 text-sky-600 dark:text-sky-400 stroke-[2.5]" />
                  </span>
                  <span>Скоро</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-zinc-400 dark:text-zinc-500 font-bold text-base select-none w-4 text-center shrink-0">—</span>
                  <span>Отсутствует</span>
                </div>
              </div>

              {/* Разделитель */}
              <div className="hidden sm:block w-px h-5 bg-zinc-200 dark:bg-zinc-700" />

              {/* Переключатель «Только отличия» */}
              <button
                type="button"
                onClick={() => setOnlyDifferences(!onlyDifferences)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                  onlyDifferences
                    ? 'bg-violet-50 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300 border-violet-300 dark:border-violet-700 shadow-2xs'
                    : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700 hover:bg-zinc-200/70 dark:hover:bg-zinc-700/70'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Только отличия ({totalDifferencesCount})</span>
              </button>

              {/* Счетчик */}
              <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400 px-3 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-700 shrink-0">
                Показано: <span className="font-bold text-zinc-900 dark:text-white">{totalVisibleItems}</span> из {COMPARISON_SUMMARY.totalParameters}
              </div>
            </div>
          </div>

          {/* НИЖНЯЯ СТРОКА: 12 PILLS В ОДИН СТИЛЬНЫЙ ГОРИЗОНТАЛЬНЫЙ СКРОЛЛ-ТРЕК */}
          <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800/80">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 scroll-smooth">
              <button
                onClick={() => setSelectedCategory('all')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                  selectedCategory === 'all'
                    ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900 shadow-2xs font-semibold'
                    : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200 dark:hover:bg-zinc-700 font-medium'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Все разделы</span>
                <span className="text-[11px] opacity-75">({COMPARISON_SUMMARY.totalParameters})</span>
              </button>
              {COMPARISON_CATEGORIES.map((cat) => {
                const Icon = CATEGORY_ICON_MAP[cat.iconName] || Layers;
                const isSelected = selectedCategory === cat.id;
                const shortName = CATEGORY_SHORT_NAMES[cat.id] || cat.name;
                return (
                  <button
                    key={cat.id}
                    onClick={() => setSelectedCategory(cat.id)}
                    title={cat.name}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900 shadow-2xs font-semibold'
                        : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200 dark:hover:bg-zinc-700 font-medium'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{shortName}</span>
                    <span className="text-[11px] opacity-75">({cat.items.length})</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* ТАБЛИЦА СРАВНЕНИЯ */}
        <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm border-collapse min-w-[980px]">
              {/* ЗАГОЛОВОК ТАБЛИЦЫ С 4 СИСТЕМАМИ */}
              <thead className="sticky top-0 z-20 bg-zinc-100/95 dark:bg-zinc-800/95 backdrop-blur-xs border-b border-zinc-200 dark:border-zinc-700/80 shadow-2xs">
                <tr>
                  <th className="p-4 font-bold text-zinc-900 dark:text-white w-[36%] min-w-[280px]">
                    Возможность / модуль
                  </th>
                  {COMPARISON_SYSTEMS.map((system) => {
                    const isHeew = system.id === 'heew';
                    return (
                      <th
                        key={system.id}
                        className={`p-4 text-center align-top ${
                          isHeew
                            ? 'bg-violet-600/10 dark:bg-violet-500/15 border-x-2 border-violet-500 dark:border-violet-400 w-[18%]'
                            : 'w-[15%] text-zinc-800 dark:text-zinc-200 border-r border-zinc-200/60 dark:border-zinc-700/40 last:border-r-0'
                        }`}
                      >
                        <div className="flex flex-col items-center gap-1">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`font-extrabold text-sm sm:text-base ${
                                isHeew
                                  ? 'text-violet-950 dark:text-violet-200 font-black'
                                  : 'text-zinc-900 dark:text-white'
                              }`}
                            >
                              {system.name}
                            </span>
                            {system.badge && (
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold tracking-wide uppercase ${
                                  isHeew
                                    ? 'bg-violet-600 text-white'
                                    : 'bg-zinc-200 text-zinc-700 dark:bg-zinc-700 dark:text-zinc-200'
                                }`}
                              >
                                {system.badge}
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] font-normal text-zinc-500 dark:text-zinc-400 leading-tight">
                            {system.tagline}
                          </span>
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>

              {/* ТЕЛО ТАБЛИЦЫ С РАЗДЕЛАМИ */}
              <tbody className="divide-y divide-zinc-200/70 dark:divide-zinc-800/70">
                {filteredCategories.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="p-12 text-center text-zinc-500 dark:text-zinc-400"
                    >
                      По вашему запросу ничего не найдено. Попробуйте изменить параметры поиска или сбросить фильтры.
                    </td>
                  </tr>
                ) : (
                  filteredCategories.map((category) => {
                    const Icon = CATEGORY_ICON_MAP[category.iconName] || Layers;
                    const isCollapsed = Boolean(collapsedCategories[category.id]) && !searchQuery;
                    return (
                      <React.Fragment key={category.id}>
                        {/* Разделитель категории со сворачиванием */}
                        <tr
                          onClick={() => toggleCategory(category.id)}
                          className="bg-zinc-100/90 hover:bg-zinc-200/80 dark:bg-zinc-800/90 dark:hover:bg-zinc-700/80 border-y border-zinc-200 dark:border-zinc-700 cursor-pointer select-none transition-colors"
                          title="Нажмите, чтобы свернуть или развернуть раздел"
                        >
                          <td
                            colSpan={5}
                            className="py-2.5 px-4 font-bold text-xs sm:text-sm text-zinc-900 dark:text-zinc-100"
                          >
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <div className="p-1 rounded-md bg-white dark:bg-zinc-700 text-violet-600 dark:text-violet-300 shadow-2xs">
                                  <Icon className="w-4 h-4" />
                                </div>
                                <span>{category.name}</span>
                                <span className="text-xs font-normal text-zinc-500 dark:text-zinc-400">
                                  ({category.items.length}{' '}
                                  {category.items.length === 1
                                    ? 'параметр'
                                    : category.items.length < 5
                                    ? 'параметра'
                                    : 'параметров'}
                                  )
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5 text-xs font-normal text-zinc-500 dark:text-zinc-400">
                                <span className="hidden sm:inline">
                                  {isCollapsed ? 'Развернуть' : 'Свернуть'}
                                </span>
                                {isCollapsed ? (
                                  <ChevronDown className="w-4 h-4" />
                                ) : (
                                  <ChevronUp className="w-4 h-4" />
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>

                        {/* Строки параметров категории */}
                        {!isCollapsed &&
                          category.items.map((item, rowIdx) => {
                            const isDifferent = isRowDifferent(item);
                            return (
                              <tr
                                key={`${category.id}-${rowIdx}`}
                                className="hover:bg-zinc-50/80 dark:hover:bg-zinc-800/40 transition-colors"
                              >
                                {/* Название возможности */}
                                <td className="p-3.5 pl-4 sm:pl-6 text-zinc-900 dark:text-zinc-100 font-medium">
                                  <div className="flex items-center gap-2">
                                    <span>{item.feature}</span>
                                    {isDifferent && onlyDifferences && (
                                      <span className="w-1.5 h-1.5 rounded-full bg-violet-500" title="Отличие" />
                                    )}
                                  </div>
                                </td>

                                {/* Heew CRM (выделенная колонка) */}
                                <td className="p-3 text-center align-middle bg-violet-50/20 dark:bg-violet-950/10 border-x-2 border-violet-500/50 dark:border-violet-400/40">
                                  {renderCellBadge(item.heew, true)}
                                </td>

                                {/* Vetmanager */}
                                <td className="p-3 text-center align-middle border-r border-zinc-100 dark:border-zinc-800/60">
                                  {renderCellBadge(item.vetmanager, false)}
                                </td>

                                {/* GetWell */}
                                <td className="p-3 text-center align-middle border-r border-zinc-100 dark:border-zinc-800/60">
                                  {renderCellBadge(item.getwell, false)}
                                </td>

                                {/* VetAIS */}
                                <td className="p-3 text-center align-middle">
                                  {renderCellBadge(item.vetais, false)}
                                </td>
                              </tr>
                            );
                          })}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* МИНИМАЛЬНАЯ СТРОКА ОБОЗНАЧЕНИЙ В ПОДВАЛЕ ТАБЛИЦЫ */}
          <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 py-3 px-4 text-xs text-zinc-500 dark:text-zinc-400 border-t border-zinc-100 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/50">
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-emerald-100 text-emerald-700 border border-emerald-300 dark:bg-emerald-950/80 dark:text-emerald-300 dark:border-emerald-700/80">
                <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400 stroke-[2.5]" />
              </span>
              <span>Подтверждено</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-amber-100 text-amber-700 border border-amber-300 dark:bg-amber-950/80 dark:text-amber-300 dark:border-amber-700/80">
                <Check className="w-3 h-3 text-amber-600 dark:text-amber-400 stroke-[2.5]" />
              </span>
              <span>Частично</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-sky-100 text-sky-700 border border-sky-300 dark:bg-sky-950/80 dark:text-sky-300 dark:border-sky-700/80">
                <Check className="w-3 h-3 text-sky-600 dark:text-sky-400 stroke-[2.5]" />
              </span>
              <span>Скоро</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-zinc-400 dark:text-zinc-500 font-bold text-base select-none w-4 text-center">—</span>
              <span>Отсутствует</span>
            </div>
          </div>
        </div>


        {/* ПРИЗЫВ К ТЕСТИРОВАНИЮ (КОМПАКТНЫЙ) */}
        <div className="mt-10 p-6 sm:p-8 rounded-3xl bg-gradient-to-r from-violet-900 via-indigo-950 to-zinc-950 text-white shadow-lg flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="space-y-1 text-center md:text-left">
            <h3 className="text-xl sm:text-2xl font-bold tracking-tight">
              Готовы оценить Heew CRM на практике вашей клиники?
            </h3>
            <p className="text-zinc-300 text-xs sm:text-sm">
              60 дней бесплатного полного доступа без привязки банковской карты. Поможем перенести базу и настроить процессы.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0 w-full sm:w-auto justify-center">
            <button
              onClick={onRegisterClick}
              className="w-full sm:w-auto px-5 py-2.5 rounded-xl font-bold text-xs sm:text-sm bg-white text-violet-950 hover:bg-zinc-100 transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>Попробовать 60 дней бесплатно</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              onClick={onDemoLoginClick}
              className="w-full sm:w-auto px-5 py-2.5 rounded-xl font-medium text-xs sm:text-sm bg-white/10 text-white hover:bg-white/20 border border-white/20 transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>Интерактивное демо</span>
              <ExternalLink className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};
