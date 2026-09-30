import React, { useState, useMemo } from 'react';
import { Button } from '@/components/ui/button';
import {
  Check,
  Search,
  ArrowRight,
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
  ChevronDown,
  ChevronUp,
  X,
} from 'lucide-react';
import {
  COMPARISON_SYSTEMS,
  COMPARISON_CATEGORIES,
} from './comparison-data';
import type { ComparisonFeatureItem, ComparisonCategory } from './comparison-data';

interface RoutineComparisonSectionProps {
  onRegisterClick?: () => void;
  onDemoLoginClick?: () => void;
}

const HIGHLIGHT_PILLARS = [
  {
    title: 'Медкарта SOAP и Addendum',
    description: 'Завершённый приём защищён от правок задним числом. Все дополнения вносятся с фиксацией автора, защищая врача и клинику.',
    icon: Stethoscope,
  },
  {
    title: 'Партионный учёт по FEFO',
    description: 'Автоматический подбор серий медикаментов с ближайшим сроком годности по технологическим картам процедур.',
    icon: Package,
  },
  {
    title: 'No-Code архитектура',
    description: 'Настройка собственных полей, правил видимости, сущностей и ролевых доступов без привлечения программистов.',
    icon: Layers,
  },
  {
    title: 'Кабинет владельца 24/7',
    description: 'Онлайн-запись, назначения врача, анализы и дневник питомца доступны владельцу в браузере без установки приложений.',
    icon: Smartphone,
  },
];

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

export const RoutineComparisonSection: React.FC<RoutineComparisonSectionProps> = ({
  onRegisterClick,
  onDemoLoginClick: _onDemoLoginClick,
}) => {
  const [viewMode, setViewMode] = useState<'differences' | 'all'>('differences');
  const [searchQuery, setSearchQuery] = useState<string>('');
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
      const filteredItems = cat.items.filter((item) => {
        const matchesSearch = !q || item.feature.toLowerCase().includes(q);
        const matchesDiff = viewMode === 'all' || isRowDifferent(item);
        return matchesSearch && matchesDiff;
      });

      if (filteredItems.length === 0) return null;

      return {
        ...cat,
        items: filteredItems,
      };
    }).filter(Boolean) as ComparisonCategory[];
  }, [viewMode, searchQuery]);

  // Рендер ячейки статуса
  const renderCellBadge = (val: string, isHeew = false) => {
    const v = val.trim();

    // Отсутствует
    if (v === '—') {
      return (
        <span className="text-zinc-300 dark:text-zinc-600 font-light text-base select-none">
          —
        </span>
      );
    }

    // Подтверждено галочкой (штатно)
    if (v === '✓' || v.startsWith('✓')) {
      if (isHeew) {
        return (
          <span
            className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-300/80 dark:border-emerald-700/80 shadow-2xs"
          >
            <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 stroke-[2.5]" />
          </span>
        );
      }
      return (
        <span
          className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400"
        >
          <Check className="w-3 h-3 text-zinc-500 dark:text-zinc-400 stroke-[2]" />
        </span>
      );
    }

    // Частично / Доп. / Расширения
    if (v.startsWith('Частично') || v.startsWith('Доп.') || v.startsWith('Через расширения')) {
      if (isHeew) {
        return (
          <span
            className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300/80 dark:border-amber-700/80 shadow-2xs"
            title={v}
          >
            <Check className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 stroke-[2.5]" />
          </span>
        );
      }
      return (
        <span
          className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-amber-50/70 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400 border border-amber-200/50"
          title={v}
        >
          <Check className="w-3 h-3 text-amber-600 dark:text-amber-400 stroke-[2]" />
        </span>
      );
    }

    // Скоро / Скоро*
    if (v.startsWith('Скоро')) {
      if (isHeew) {
        return (
          <span
            className="inline-flex items-center justify-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300 border border-sky-200 dark:border-sky-800 shadow-2xs"
          >
            Скоро
          </span>
        );
      }
      return (
        <span
          className="inline-flex items-center justify-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400"
        >
          Скоро
        </span>
      );
    }

    // Web / Web / Heew Care (функциональный веб-доступ)
    if (v.startsWith('Web')) {
      if (isHeew) {
        return (
          <span
            className="inline-flex items-center justify-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-300/80 shadow-2xs"
          >
            Web
          </span>
        );
      }
      return (
        <span
          className="inline-flex items-center justify-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"
        >
          Web
        </span>
      );
    }

    // Текстовые значения (в категории Тарифы: цены, дни триала, комиссии)
    return (
      <span
        className={`inline-flex items-center justify-center text-center text-xs font-semibold px-2.5 py-1 rounded-lg leading-snug ${
          isHeew
            ? 'bg-violet-100/90 text-violet-950 dark:bg-violet-950/80 dark:text-violet-200 border border-violet-200/80 dark:border-violet-800/60'
            : 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800/80 dark:text-zinc-300'
        }`}
      >
        {v}
      </span>
    );
  };

  return (
    <section
      id="comparison"
      className="py-10 sm:py-14 md:py-20 bg-white dark:bg-zinc-950"
    >
      <div className="public-container">
        {/* ЗАГОЛОВОК И ОПИСАНИЕ СРЕЗА */}
        <div className="w-full text-left mb-8 sm:mb-10 md:mb-12">
          <h1 className="text-left font-bold tracking-[-0.035em] leading-[1.05] text-zinc-950 dark:text-white text-[34px] sm:text-[46px] md:text-[56px] lg:text-[68px] max-w-[960px]">
            Честное сравнение ветеринарных CRM
          </h1>
          <p className="mt-3.5 sm:mt-4 text-base sm:text-lg text-zinc-600 dark:text-zinc-400 font-normal leading-[1.65] max-w-[900px]">
            Открыто показываем свои плюсы и минусы в стадии бета-тестирования. Закрываем 93% от функционала конкурентов.
          </p>
        </div>

        {/* КЛЮЧЕВЫЕ АРХИТЕКТУРНЫЕ ПРЕИМУЩЕСТВА (BENTO В СТИЛЕ СТРАНИЦЫ О НАС) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5 mb-10 sm:mb-14">
          {HIGHLIGHT_PILLARS.map((pillar) => {
            const Icon = pillar.icon;
            return (
              <div
                key={pillar.title}
                className="rounded-[28px] bg-[#f8f8f8] dark:bg-zinc-900/90 p-6 sm:p-7 border border-black/[0.04] dark:border-zinc-800/80 flex flex-col justify-between"
              >
                <div>
                  <div className="w-10 h-10 rounded-2xl bg-white dark:bg-zinc-800 text-violet-600 dark:text-violet-400 flex items-center justify-center shadow-2xs mb-5 border border-black/[0.04]">
                    <Icon className="w-5 h-5 stroke-[2.2]" />
                  </div>
                  <h3 className="text-base sm:text-[17px] font-bold text-zinc-950 dark:text-white leading-snug tracking-tight mb-2.5">
                    {pillar.title}
                  </h3>
                  <p className="text-xs sm:text-[13px] text-zinc-600 dark:text-zinc-400 font-normal leading-relaxed">
                    {pillar.description}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        {/* УПРАВЛЕНИЕ ТАБЛИЦЕЙ: СЕГМЕНТИРОВАННЫЙ КОНТРОЛ И ПОИСК */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3.5 mb-6">
          {/* Segmented Control */}
          <div className="inline-flex p-1 rounded-full bg-[#f4f4f5] dark:bg-zinc-800/80 border border-black/[0.04] dark:border-zinc-700/60 shrink-0">
            <button
              type="button"
              onClick={() => setViewMode('differences')}
              className={`px-4 py-2 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                viewMode === 'differences'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-white shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
              }`}
            >
              Ключевые отличия ({totalDifferencesCount})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('all')}
              className={`px-4 py-2 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                viewMode === 'all'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-white shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
              }`}
            >
              Все 128 возможностей
            </button>
          </div>

          {/* Поиск */}
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder="Поиск по возможностям..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-8 py-2 text-xs sm:text-sm rounded-full border border-black/[0.08] dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus:outline-hidden focus:ring-2 focus:ring-violet-500/20 focus:border-violet-500 transition-all shadow-2xs"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 rounded-full cursor-pointer"
                title="Очистить поиск"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* ТАБЛИЦА СРАВНЕНИЯ */}
        <div className="rounded-[28px] border border-black/[0.06] dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden shadow-[0_20px_50px_-20px_rgba(23,43,77,0.08)]">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm border-collapse min-w-[980px]">
              {/* ЗАГОЛОВОК ТАБЛИЦЫ С 4 СИСТЕМАМИ */}
              <thead className="sticky top-0 z-20 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md border-b border-black/[0.06] dark:border-zinc-800 shadow-xs">
                <tr>
                  <th className="p-4 sm:p-5 font-bold text-zinc-900 dark:text-white w-[36%] min-w-[280px]">
                    <span className="text-xs uppercase tracking-wider text-zinc-400 dark:text-zinc-500 font-semibold block mb-1">
                      Сравнение возможностей
                    </span>
                    <span className="text-sm sm:text-base font-bold text-zinc-900 dark:text-white">
                      Модули и функции
                    </span>
                  </th>
                  {COMPARISON_SYSTEMS.map((system) => {
                    const isHeew = system.id === 'heew';
                    return (
                      <th
                        key={system.id}
                        className={`p-4 sm:p-5 text-center align-top transition-colors ${
                          isHeew
                            ? 'bg-violet-50/70 dark:bg-violet-950/30 border-x border-violet-200/80 dark:border-violet-800/60 w-[18%]'
                            : 'w-[15%] text-zinc-700 dark:text-zinc-300 border-r border-black/[0.04] dark:border-zinc-800/50 last:border-r-0'
                        }`}
                      >
                        <div className="flex flex-col items-center gap-1.5">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`font-bold text-sm sm:text-base ${
                                isHeew
                                  ? 'text-violet-950 dark:text-violet-200 font-black'
                                  : 'text-zinc-800 dark:text-zinc-200'
                              }`}
                            >
                              {system.name}
                            </span>
                            {system.badge && (
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wide uppercase ${
                                  isHeew
                                    ? 'bg-violet-600 text-white shadow-2xs'
                                    : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300'
                                }`}
                              >
                                {system.badge}
                              </span>
                            )}
                          </div>
                          <span
                            className={`text-[11px] leading-tight ${
                              isHeew
                                ? 'text-violet-700/90 dark:text-violet-300/80 font-medium'
                                : 'text-zinc-400 dark:text-zinc-500 font-normal'
                            }`}
                          >
                            {system.tagline}
                          </span>
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>

              {/* ТЕЛО ТАБЛИЦЫ С РАЗДЕЛАМИ */}
              <tbody className="divide-y divide-black/[0.04] dark:divide-zinc-800/60">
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
                          className="bg-[#f8f8f8] hover:bg-[#f1f1f4] dark:bg-zinc-800/70 dark:hover:bg-zinc-800 border-y border-black/[0.05] dark:border-zinc-800 cursor-pointer select-none transition-colors"
                          title="Нажмите, чтобы свернуть или развернуть раздел"
                        >
                          <td
                            colSpan={5}
                            className="py-3 px-4 sm:px-6 font-bold text-xs sm:text-sm text-zinc-900 dark:text-zinc-100"
                          >
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2.5">
                                <div className="p-1.5 rounded-xl bg-white dark:bg-zinc-700 text-violet-600 dark:text-violet-300 shadow-2xs">
                                  <Icon className="w-4 h-4" />
                                </div>
                                <span className="font-bold text-zinc-950 dark:text-white tracking-tight">{category.name}</span>
                                <span className="text-xs font-normal text-zinc-400 dark:text-zinc-500">
                                  ({category.items.length}{' '}
                                  {category.items.length === 1
                                    ? 'параметр'
                                    : category.items.length < 5
                                    ? 'параметра'
                                    : 'параметров'}
                                  )
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-400 dark:text-zinc-500">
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
                                className="group hover:bg-[#fafafb] dark:hover:bg-zinc-800/40 transition-colors"
                              >
                                {/* Название возможности */}
                                <td className="py-3.5 px-4 sm:px-6 text-zinc-900 dark:text-zinc-100 font-medium text-xs sm:text-[13px]">
                                  <div className="flex items-center gap-2">
                                    <span>{item.feature}</span>
                                    {isDifferent && viewMode === 'differences' && (
                                      <span className="w-1.5 h-1.5 rounded-full bg-violet-500" title="Отличие" />
                                    )}
                                  </div>
                                </td>

                                {/* Heew CRM (выделенная колонка) */}
                                <td className="py-3 px-3 text-center align-middle bg-violet-50/40 dark:bg-violet-950/20 border-x border-violet-200/60 dark:border-violet-800/40 group-hover:bg-violet-50/70 transition-colors">
                                  {renderCellBadge(item.heew, true)}
                                </td>

                                {/* Vetmanager */}
                                <td className="py-3 px-3 text-center align-middle border-r border-black/[0.02] dark:border-zinc-800/40">
                                  {renderCellBadge(item.vetmanager, false)}
                                </td>

                                {/* GetWell */}
                                <td className="py-3 px-3 text-center align-middle border-r border-black/[0.02] dark:border-zinc-800/40">
                                  {renderCellBadge(item.getwell, false)}
                                </td>

                                {/* VetAIS */}
                                <td className="py-3 px-3 text-center align-middle">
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
          <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 py-3.5 px-4 text-xs text-zinc-500 dark:text-zinc-400 border-t border-black/[0.04] dark:border-zinc-800 bg-[#f8f8f8]/70 dark:bg-zinc-900/60">
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-300/80 dark:bg-emerald-950/80 dark:text-emerald-300 shrink-0">
                <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400 stroke-[2.5]" />
              </span>
              <span>Подтверждено</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-amber-50 text-amber-700 border border-amber-300/80 dark:bg-amber-950/80 dark:text-amber-300 shrink-0">
                <Check className="w-3 h-3 text-amber-600 dark:text-amber-400 stroke-[2.5]" />
              </span>
              <span>Частично</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200 dark:bg-sky-950/80 dark:text-sky-300 text-[10px] font-semibold shrink-0">
                Скоро
              </span>
              <span>Скоро</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-zinc-300 dark:text-zinc-600 font-light text-base select-none w-4 text-center shrink-0">—</span>
              <span>Отсутствует</span>
            </div>
          </div>
        </div>


        {/* Финальный призыв к действию (CTA) */}
        <div className="pt-10 sm:pt-14 pb-4 sm:pb-8 text-center flex flex-col items-center justify-center w-full">
          <h3 className="text-2xl sm:text-3xl md:text-4xl font-bold text-zinc-950 dark:text-white leading-[1.24] tracking-tight">
            Попробуйте Heew в работе
          </h3>
          <p className="mt-3.5 sm:mt-4 text-base sm:text-lg md:text-xl text-zinc-600 dark:text-zinc-400 max-w-2xl leading-relaxed">
            Добавьте клинику и приступайте к работе оставив операционку нам
          </p>
          <Button
            size="lg"
            onClick={onRegisterClick || (() => { window.location.href = "/login?register=true"; })}
            className="mt-6 sm:mt-8 h-12 sm:h-13 px-8 rounded-full bg-zinc-950 hover:bg-zinc-800 text-white dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-100 font-semibold text-sm sm:text-base transition-all shadow-xs cursor-pointer inline-flex items-center gap-2"
          >
            <span>Начать бесплатно</span>
            <ArrowRight className="size-4" />
          </Button>
        </div>
      </div>
    </section>
  );
};
