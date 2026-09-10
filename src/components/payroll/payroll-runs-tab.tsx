import { useState, useMemo } from "react";
import {
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  FileText,
  LockKeyhole,
  Plus,
  Search,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Card, CardContent } from "@/components/ui/card";
import {
  formatDateTime,
  formatDay,
  formatMoney,
  type PayrollRun,
} from "./payroll-types";

interface PayrollRunsTabProps {
  runs: PayrollRun[];
  canManage: boolean;
  onOpenDetail: (runId: string) => void;
  onNewRun: () => void;
}

export function PayrollRunsTab({
  runs,
  canManage,
  onOpenDetail,
  onNewRun,
}: PayrollRunsTabProps) {
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");

  const filteredRuns = useMemo(() => {
    return runs.filter((run) => {
      if (statusFilter !== "all" && run.status !== statusFilter) return false;
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const startStr = formatDay(run.period_start || run.periodStart).toLowerCase();
        const endStr = formatDay(run.period_end || run.periodEnd).toLowerCase();
        if (!startStr.includes(query) && !endStr.includes(query)) return false;
      }
      return true;
    });
  }, [runs, statusFilter, searchQuery]);

  const statusBadge = (status: string) => {
    switch (status) {
      case "locked":
        return (
          <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
            <LockKeyhole className="size-3" />
            Закрыт
          </span>
        );
      case "approved":
        return (
          <span className="inline-flex items-center gap-1.5 rounded-md border border-blue-500/20 bg-blue-500/10 px-2 py-0.5 text-xs font-medium text-blue-700 dark:text-blue-400">
            <CheckCircle2 className="size-3" />
            Подтверждён
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/20 bg-amber-500/10 px-2 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-400">
            <FileText className="size-3" />
            Черновик
          </span>
        );
    }
  };

  return (
    <div className="space-y-4">
      {/* Панель управления и фильтров */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-64">
            <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
            <Input
              placeholder="Поиск по датам периода..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-8 text-xs"
            />
          </div>

          <div className="flex items-center gap-1 rounded-lg border border-border/60 bg-muted/20 p-1">
            <Button
              variant={statusFilter === "all" ? "secondary" : "ghost"}
              size="xs"
              onClick={() => setStatusFilter("all")}
              className="text-xs"
            >
              Все ({runs.length})
            </Button>
            <Button
              variant={statusFilter === "draft" ? "secondary" : "ghost"}
              size="xs"
              onClick={() => setStatusFilter("draft")}
              className="text-xs"
            >
              Черновики ({runs.filter((r) => r.status === "draft").length})
            </Button>
            <Button
              variant={statusFilter === "approved" ? "secondary" : "ghost"}
              size="xs"
              onClick={() => setStatusFilter("approved")}
              className="text-xs"
            >
              Подтверждённые ({runs.filter((r) => r.status === "approved").length})
            </Button>
            <Button
              variant={statusFilter === "locked" ? "secondary" : "ghost"}
              size="xs"
              onClick={() => setStatusFilter("locked")}
              className="text-xs"
            >
              Закрытые ({runs.filter((r) => r.status === "locked").length})
            </Button>
          </div>
        </div>

        {canManage && (
          <Button onClick={onNewRun} className="gap-1.5 shadow-xs">
            <Plus className="size-4" />
            Новый расчёт
          </Button>
        )}
      </div>

      {/* Таблица ведомостей */}
      <Card className="border-border/60">
        <CardContent className="p-0">
          {filteredRuns.length === 0 ? (
            <div className="py-16 text-center">
              <CalendarDays className="mx-auto size-8 text-muted-foreground/60" />
              <p className="mt-2 text-sm font-medium text-foreground">
                {runs.length === 0
                  ? "Расчётов зарплаты пока нет"
                  : "По выбранному фильтру ведомости не найдены"}
              </p>
              <p className="text-xs text-muted-foreground">
                {runs.length === 0
                  ? "Сформируйте расчёт за закрытый рабочий период клиники."
                  : "Попробуйте изменить параметры поиска или фильтр статуса."}
              </p>
              {canManage && runs.length === 0 && (
                <Button onClick={onNewRun} size="sm" className="mt-4 gap-1.5">
                  <Plus className="size-4" />
                  Создать первый расчёт
                </Button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40">
                    <TableHead>Расчётный период</TableHead>
                    <TableHead>Статус ведомости</TableHead>
                    <TableHead>Сформирован</TableHead>
                    <TableHead className="text-right">Сумма к выплате</TableHead>
                    <TableHead className="w-[50px]"></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredRuns.map((run) => {
                    const start = run.period_start || run.periodStart;
                    const end = run.period_end || run.periodEnd;
                    return (
                      <TableRow
                        key={run.id}
                        onClick={() => onOpenDetail(run.id)}
                        className="cursor-pointer transition-colors hover:bg-muted/50"
                      >
                        <TableCell className="font-semibold text-foreground">
                          {formatDay(start)} — {formatDay(end)}
                        </TableCell>
                        <TableCell>{statusBadge(run.status)}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {formatDateTime(run.created_at || run.createdAt)}
                        </TableCell>
                        <TableCell className="text-right text-base font-bold text-foreground">
                          {formatMoney(run.total)}
                        </TableCell>
                        <TableCell className="text-right text-muted-foreground">
                          <ChevronRight className="size-4" />
                        </TableCell>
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
