import { useState, useMemo } from "react";
import {
  Stethoscope,
  Building2,
  CalendarDays,
  CreditCard,
  Users,
  Dog,
  TrendingUp,
  FileText,
  Search,
  ArrowRight,
  Clock,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  CLINIC_REPORT_CARDS,
  REPORT_CATEGORIES,
  type ReportCardDefinition,
} from "./reports-catalog-data";

type Props = {
  onSelectReport: (report: ReportCardDefinition) => void;
};

const ICON_MAP = {
  Stethoscope,
  Building2,
  CalendarDays,
  CreditCard,
  Users,
  Dog,
  TrendingUp,
  FileText,
  Clock,
};

export function ReportsGallery({ onSelectReport }: Props) {
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");

  const filteredReports = useMemo(() => {
    return CLINIC_REPORT_CARDS.filter((card) => {
      const matchesCategory =
        selectedCategory === "all" || card.category === selectedCategory;
      const q = searchQuery.toLowerCase().trim();
      const matchesSearch =
        !q ||
        card.name.toLowerCase().includes(q) ||
        card.subtitle.toLowerCase().includes(q) ||
        card.description.toLowerCase().includes(q);
      return matchesCategory && matchesSearch;
    });
  }, [selectedCategory, searchQuery]);

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-lg border bg-gradient-to-r from-muted/40 via-muted/20 to-background p-4">
        <div>
          <h2 className="text-base font-semibold text-foreground tracking-tight flex items-center gap-2">
            <span>Каталог готовых ветеринарных отчётов</span>
            <span className="rounded-full border border-border/80 px-2 py-0.5 text-[11px] font-normal text-muted-foreground">
              {CLINIC_REPORT_CARDS.length} сценариев
            </span>
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Выберите требуемый клинический или финансовый срез. Все параметры и фильтры настраиваются внутри отчёта.
          </p>
        </div>

        {/* Search */}
        <div className="relative w-full sm:w-64">
          <Search className="absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Поиск отчёта..."
            className="h-8 pl-8 text-xs bg-background"
          />
        </div>
      </div>

      {/* Category Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {REPORT_CATEGORIES.map((cat) => {
          const isActive = selectedCategory === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setSelectedCategory(cat.id)}
              className={`shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-all ${
                isActive
                  ? "bg-primary text-primary-foreground shadow-2xs font-semibold"
                  : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              {cat.label}
            </button>
          );
        })}
      </div>

      {/* Cards Grid */}
      {filteredReports.length === 0 ? (
        <div className="rounded-lg border border-dashed p-8 text-center">
          <p className="text-xs text-muted-foreground">Отчётов по запросу «{searchQuery}» не найдено</p>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setSearchQuery("");
              setSelectedCategory("all");
            }}
            className="mt-2 text-xs"
          >
            Сбросить фильтры поиска
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {filteredReports.map((card) => {
            const Icon = ICON_MAP[card.iconName] || FileText;
            return (
              <div
                key={card.id}
                onClick={() => onSelectReport(card)}
                className="group relative flex flex-col justify-between rounded-lg border bg-card p-3.5 shadow-2xs hover:shadow-xs hover:border-primary/50 transition-all cursor-pointer"
              >
                <div>
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2">
                      <div className="flex size-7 items-center justify-center rounded-md border bg-muted/40 text-foreground group-hover:bg-primary group-hover:text-primary-foreground transition-colors">
                        <Icon className="size-4" />
                      </div>
                      <div>
                        <h3 className="text-xs font-semibold text-foreground group-hover:text-primary transition-colors">
                          {card.name}
                        </h3>
                        <p className="text-[11px] text-muted-foreground">{card.subtitle}</p>
                      </div>
                    </div>
                    {card.badge && (
                      <span className="rounded bg-primary/10 text-primary border border-primary/20 text-[10px] px-1.5 py-0 h-4 font-medium flex items-center">
                        {card.badge}
                      </span>
                    )}
                  </div>

                  <p className="text-[11px] text-muted-foreground leading-relaxed line-clamp-2 mt-1">
                    {card.description}
                  </p>
                </div>

                <div className="mt-3.5 pt-2 border-t flex items-center justify-between text-[11px] text-muted-foreground">
                  <span className="font-medium">
                    {card.mode === "aggregate" ? "Сводные итоги" : "Реестр записей"}
                  </span>
                  <span className="inline-flex items-center gap-1 font-semibold text-primary group-hover:translate-x-0.5 transition-transform">
                    Открыть отчёт
                    <ArrowRight className="size-3" />
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}