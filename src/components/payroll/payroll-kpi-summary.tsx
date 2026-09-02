import { Banknote, Clock, FileCheck2, TrendingUp } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { formatMoneyInt, type PayrollRun, type PayrollRunDetail } from "./payroll-types";

interface PayrollKpiSummaryProps {
  runs: PayrollRun[];
  activeDetail?: PayrollRunDetail | null;
}

export function PayrollKpiSummary({ runs, activeDetail }: PayrollKpiSummaryProps) {
  const latestRun = activeDetail?.run || runs[0];

  const totalPayroll = activeDetail
    ? activeDetail.run.total
    : runs.reduce((acc, r) => acc + (r.total || 0), 0);

  const shiftsTotal = activeDetail
    ? activeDetail.employees.reduce((acc, e) => acc + (e.shift || 0), 0)
    : 0;

  const commissionTotal = activeDetail
    ? activeDetail.employees.reduce((acc, e) => acc + (e.commission || 0), 0)
    : 0;

  const shiftsShare = totalPayroll > 0 ? Math.round((shiftsTotal / totalPayroll) * 100) : 0;
  const commissionShare = totalPayroll > 0 ? Math.round((commissionTotal / totalPayroll) * 100) : 0;

  const draftCount = runs.filter((r) => r.status === "draft").length;
  const approvedCount = runs.filter((r) => r.status === "approved").length;
  const lockedCount = runs.filter((r) => r.status === "locked").length;

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Card className="border-border/60 shadow-xs transition-shadow hover:shadow-sm">
        <CardContent className="flex items-center justify-between p-4">
          <div className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground">
              {activeDetail ? "ФОТ ведомости" : "Сумма всех расчётов"}
            </p>
            <p className="text-2xl font-bold tracking-tight">
              {formatMoneyInt(totalPayroll)}
            </p>
            <p className="text-xs text-muted-foreground">
              {latestRun ? `Периодов: ${runs.length}` : "Нет данных"}
            </p>
          </div>
          <div className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Banknote className="size-5" />
          </div>
        </CardContent>
      </Card>

      <Card className="border-border/60 shadow-xs transition-shadow hover:shadow-sm">
        <CardContent className="flex items-center justify-between p-4">
          <div className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground">
              {activeDetail ? "Оклады и смены" : "Сменная часть"}
            </p>
            <p className="text-2xl font-bold tracking-tight">
              {activeDetail ? formatMoneyInt(shiftsTotal) : "—"}
            </p>
            <p className="text-xs text-muted-foreground">
              {activeDetail ? `${shiftsShare}% от фонда ведомости` : "Выберите расчёт"}
            </p>
          </div>
          <div className="flex size-10 items-center justify-center rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400">
            <Clock className="size-5" />
          </div>
        </CardContent>
      </Card>

      <Card className="border-border/60 shadow-xs transition-shadow hover:shadow-sm">
        <CardContent className="flex items-center justify-between p-4">
          <div className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground">
              {activeDetail ? "Мотивация (Чеки)" : "Сдельная часть"}
            </p>
            <p className="text-2xl font-bold tracking-tight">
              {activeDetail ? formatMoneyInt(commissionTotal) : "—"}
            </p>
            <p className="text-xs text-muted-foreground">
              {activeDetail ? `${commissionShare}% от фонда ведомости` : "Услуги и товары"}
            </p>
          </div>
          <div className="flex size-10 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
            <TrendingUp className="size-5" />
          </div>
        </CardContent>
      </Card>

      <Card className="border-border/60 shadow-xs transition-shadow hover:shadow-sm">
        <CardContent className="flex items-center justify-between p-4">
          <div className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground">Статусы ведомостей</p>
            <div className="flex items-center gap-2 pt-0.5">
              <span className="inline-flex items-center rounded-md bg-amber-500/10 px-2 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-400">
                {draftCount} черн.
              </span>
              <span className="inline-flex items-center rounded-md bg-blue-500/10 px-2 py-0.5 text-xs font-medium text-blue-700 dark:text-blue-400">
                {approvedCount} подтв.
              </span>
              <span className="inline-flex items-center rounded-md bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                {lockedCount} закр.
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              {lockedCount > 0 ? "Периоды закрыты от изменений" : "Активные расчёты"}
            </p>
          </div>
          <div className="flex size-10 items-center justify-center rounded-lg bg-purple-500/10 text-purple-600 dark:text-purple-400">
            <FileCheck2 className="size-5" />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
