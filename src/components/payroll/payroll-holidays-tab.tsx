import { useState, useMemo } from "react";
import {
  Calendar,
  CalendarCheck,
  Loader2,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDay, type HolidayItem } from "./payroll-types";

interface PayrollHolidaysTabProps {
  holidays: HolidayItem[];
  canManage: boolean;
  onNewHoliday: () => void;
  onDeleteHoliday?: (id: string) => Promise<void>;
  onPopulateRuHolidays?: (year?: number) => Promise<void>;
}

const RU_OFFICIAL_NAMES = new Set([
  "Новый год",
  "Новогодние каникулы",
  "Рождество Христово",
  "День защитника Отечества",
  "Международный женский день",
  "Праздник Весны и Труда",
  "День Победы",
  "День России",
  "День народного единства",
  "День ветеринарного врача",
]);

export function PayrollHolidaysTab({
  holidays,
  canManage,
  onNewHoliday,
  onDeleteHoliday,
  onPopulateRuHolidays,
}: PayrollHolidaysTabProps) {
  const [selectedYear, setSelectedYear] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [populating, setPopulating] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Список доступных годов для быстрой фильтрации
  const availableYears = useMemo(() => {
    const years = new Set<string>(["2025", "2026", "2027"]);
    for (const h of holidays) {
      if (h.holiday_date) {
        const y = h.holiday_date.slice(0, 4);
        if (y) years.add(y);
      }
    }
    return Array.from(years).sort();
  }, [holidays]);

  // Фильтрация
  const filteredHolidays = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return holidays
      .filter((item) => {
        if (selectedYear !== "all") {
          if (!item.holiday_date.startsWith(selectedYear)) return false;
        }
        if (query) {
          const nameMatch = item.name.toLowerCase().includes(query);
          const dateMatch = item.holiday_date.includes(query) || formatDay(item.holiday_date).includes(query);
          if (!nameMatch && !dateMatch) return false;
        }
        return true;
      })
      .sort((a, b) => a.holiday_date.localeCompare(b.holiday_date));
  }, [holidays, selectedYear, searchQuery]);

  const handlePopulate = async () => {
    if (!onPopulateRuHolidays || populating) return;
    setPopulating(true);
    try {
      const year = selectedYear !== "all" ? Number(selectedYear) : undefined;
      await onPopulateRuHolidays(year);
    } finally {
      setPopulating(false);
    }
  };

  const handleDelete = async (item: HolidayItem) => {
    if (!onDeleteHoliday || deletingId) return;
    if (!window.confirm(`Удалить праздничный день «${item.name}» (${formatDay(item.holiday_date)})?`)) {
      return;
    }
    setDeletingId(item.id);
    try {
      await onDeleteHoliday(item.id);
    } finally {
      setDeletingId(null);
    }
  };

  const formatWeekday = (dateStr: string) => {
    try {
      const d = new Date(dateStr + "T00:00:00");
      const weekday = new Intl.DateTimeFormat("ru-RU", { weekday: "short" }).format(d);
      return weekday.charAt(0).toUpperCase() + weekday.slice(1);
    } catch {
      return "";
    }
  };

  return (
    <div className="space-y-4">
      {/* Шапка раздела */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-foreground">
            Праздничный производственный календарь
          </h2>
          <p className="text-xs text-muted-foreground">
            Официальные праздники РФ и локальные праздничные дни клиники. В эти дни ставки сотрудников умножаются на праздничный коэффициент.
          </p>
        </div>

        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            {onPopulateRuHolidays && (
              <Button
                variant="outline"
                size="sm"
                onClick={handlePopulate}
                disabled={populating}
                className="gap-1.5 shadow-xs"
              >
                {populating ? (
                  <Loader2 className="size-4 animate-spin text-primary" />
                ) : (
                  <CalendarCheck className="size-4 text-primary" />
                )}
                Заполнить праздники РФ
              </Button>
            )}
            <Button onClick={onNewHoliday} size="sm" className="gap-1.5 shadow-xs">
              <Plus className="size-4" />
              Добавить дату
            </Button>
          </div>
        )}
      </div>

      {/* Панель фильтров и поиска */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-64">
            <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
            <Input
              placeholder="Поиск по названию или дате..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-8 text-xs"
            />
          </div>

          <div className="flex items-center gap-1 rounded-lg border border-border/60 bg-muted/20 p-1">
            <Button
              variant={selectedYear === "all" ? "secondary" : "ghost"}
              size="xs"
              onClick={() => setSelectedYear("all")}
              className="text-xs"
            >
              Все годы
            </Button>
            {availableYears.map((yr) => (
              <Button
                key={yr}
                variant={selectedYear === yr ? "secondary" : "ghost"}
                size="xs"
                onClick={() => setSelectedYear(yr)}
                className="text-xs"
              >
                {yr}
              </Button>
            ))}
          </div>
        </div>

        <span className="text-xs text-muted-foreground">
          Показано: {filteredHolidays.length} из {holidays.length} праздников
        </span>
      </div>

      <Card className="border-border/60 shadow-xs">
        <CardContent className="p-0">
          {filteredHolidays.length === 0 ? (
            <div className="py-16 text-center">
              <Calendar className="mx-auto size-8 text-muted-foreground/60" />
              <p className="mt-2 text-sm font-medium text-foreground">
                {holidays.length === 0
                  ? "Праздничные дни пока не заданы"
                  : "По заданным фильтрам праздники не найдены"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {holidays.length === 0
                  ? "Заполните официальные праздники России в 1 клик или добавьте локальные дни клиники вручную."
                  : "Попробуйте изменить выбранный год или сбросить поисковый запрос."}
              </p>
              {canManage && holidays.length === 0 && (
                <div className="mt-4 flex items-center justify-center gap-2">
                  {onPopulateRuHolidays && (
                    <Button
                      onClick={handlePopulate}
                      disabled={populating}
                      size="sm"
                      className="gap-1.5"
                    >
                      {populating ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <CalendarCheck className="size-4" />
                      )}
                      Заполнить праздники РФ
                    </Button>
                  )}
                  <Button onClick={onNewHoliday} variant="outline" size="sm" className="gap-1.5">
                    <Plus className="size-4" />
                    Добавить вручную
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40">
                    <TableHead className="w-[180px]">Дата праздника</TableHead>
                    <TableHead className="w-[100px]">День недели</TableHead>
                    <TableHead>Название / Описание</TableHead>
                    <TableHead className="w-[170px]">Категория</TableHead>
                    {canManage && onDeleteHoliday && (
                      <TableHead className="w-[80px] text-right">Действия</TableHead>
                    )}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredHolidays.map((item) => {
                    const isFederal = RU_OFFICIAL_NAMES.has(item.name);
                    const weekday = formatWeekday(item.holiday_date);
                    return (
                      <TableRow key={item.id} className="transition-colors hover:bg-muted/30">
                        <TableCell className="font-semibold text-foreground">
                          {formatDay(item.holiday_date)}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {weekday}
                        </TableCell>
                        <TableCell className="font-medium text-foreground">
                          {item.name}
                        </TableCell>
                        <TableCell>
                          {isFederal ? (
                            <span className="inline-flex items-center rounded-sm border border-blue-500/20 bg-blue-500/10 px-2 py-0.5 text-[11px] font-medium text-blue-700 dark:text-blue-400">
                              Государственный (РФ)
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded-sm border border-purple-500/20 bg-purple-500/10 px-2 py-0.5 text-[11px] font-medium text-purple-700 dark:text-purple-400">
                              Праздник клиники
                            </span>
                          )}
                        </TableCell>
                        {canManage && onDeleteHoliday && (
                          <TableCell className="text-right">
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => handleDelete(item)}
                              disabled={deletingId === item.id}
                              className="size-8 text-muted-foreground transition-colors hover:text-destructive"
                              title="Удалить праздничный день"
                            >
                              {deletingId === item.id ? (
                                <Loader2 className="size-4 animate-spin text-destructive" />
                              ) : (
                                <Trash2 className="size-4" />
                              )}
                            </Button>
                          </TableCell>
                        )}
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
