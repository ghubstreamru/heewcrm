import {
  ArrowLeft,
  Banknote,
  CheckCircle2,
  ChevronRight,
  Clock,
  LockKeyhole,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  formatDay,
  formatMoney,
  formatMoneyInt,
  type PayrollRun,
  type PayrollRunDetail,
} from "./payroll-types";
import { PayrollEmployeePayslip } from "./payroll-employee-payslip";

interface PayrollSelfViewProps {
  runs: PayrollRun[];
  detail: PayrollRunDetail | null;
  onOpenDetail: (runId: string) => void;
  onCloseDetail: () => void;
}

export function PayrollSelfView({
  runs,
  detail,
  onOpenDetail,
  onCloseDetail,
}: PayrollSelfViewProps) {
  const latestRun = runs[0];
  const totalEarned = runs.reduce((acc, r) => acc + (r.total || 0), 0);
  const lockedCount = runs.filter((r) => r.status === "locked").length;

  // Если выбран конкретный расчёт для просмотра
  if (detail) {
    const employeeData = detail.employees[0];
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-card p-4 shadow-xs">
          <div className="flex items-center gap-3">
            <Button
              variant="outline"
              size="sm"
              onClick={onCloseDetail}
              className="gap-1.5"
            >
              <ArrowLeft className="size-4" />
              Ко всем периодам
            </Button>
            <div>
              <h2 className="text-base font-bold tracking-tight text-foreground">
                Мой расчётный листок: {formatDay(detail.run.periodStart)} —{" "}
                {formatDay(detail.run.periodEnd)}
              </h2>
              <div className="flex items-center gap-2 pt-0.5 text-xs text-muted-foreground">
                <span>Статус периода:</span>
                {detail.run.status === "locked" ? (
                  <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                    <LockKeyhole className="size-3" />
                    Закрыт
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-md bg-blue-500/10 px-2 py-0.5 text-xs font-medium text-blue-700 dark:text-blue-400">
                    <CheckCircle2 className="size-3" />
                    Подтверждён
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        {employeeData ? (
          <PayrollEmployeePayslip
            employee={employeeData}
            adjustments={detail.adjustments}
            periodStart={detail.run.periodStart}
            periodEnd={detail.run.periodEnd}
            runStatus={detail.run.status}
          />
        ) : (
          <Card>
            <CardContent className="py-12 text-center text-sm text-muted-foreground">
              Данные расчетного листка не найдены.
            </CardContent>
          </Card>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Шапка кабинета сотрудника */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Моя зарплата и начисления
          </h1>
          <p className="text-xs text-muted-foreground">
            Персональные расчётные ведомости за подтверждённые и закрытые периоды.
            Данные коллег надёжно изолированы.
          </p>
        </div>
      </div>

      {/* KPI карточки сотрудника */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card className="border-border/60">
          <CardContent className="flex items-center justify-between p-4">
            <div className="space-y-1">
              <p className="text-xs font-medium text-muted-foreground">
                Последняя ведомость
              </p>
              <p className="text-2xl font-bold tracking-tight text-foreground">
                {latestRun ? formatMoneyInt(latestRun.total) : "—"}
              </p>
              <p className="text-xs text-muted-foreground">
                {latestRun
                  ? `${formatDay(latestRun.periodStart)} — ${formatDay(latestRun.periodEnd)}`
                  : "Расчётов пока нет"}
              </p>
            </div>
            <div className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Banknote className="size-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-border/60">
          <CardContent className="flex items-center justify-between p-4">
            <div className="space-y-1">
              <p className="text-xs font-medium text-muted-foreground">
                Всего начислено
              </p>
              <p className="text-2xl font-bold tracking-tight text-foreground">
                {formatMoneyInt(totalEarned)}
              </p>
              <p className="text-xs text-muted-foreground">
                За {runs.length} подтверждённых периодов
              </p>
            </div>
            <div className="flex size-10 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
              <UserCheck className="size-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-border/60">
          <CardContent className="flex items-center justify-between p-4">
            <div className="space-y-1">
              <p className="text-xs font-medium text-muted-foreground">
                Статус закрытия
              </p>
              <p className="text-2xl font-bold tracking-tight text-foreground">
                {lockedCount} из {runs.length}
              </p>
              <p className="text-xs text-muted-foreground">
                Периодов закрыто к окончательной выплате
              </p>
            </div>
            <div className="flex size-10 items-center justify-center rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400">
              <ShieldCheck className="size-5" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Список подтвержденных расчетных ведомостей */}
      <Card className="border-border/60">
        <CardContent className="p-0">
          {runs.length === 0 ? (
            <div className="py-16 text-center">
              <Clock className="mx-auto size-8 text-muted-foreground/60" />
              <p className="mt-2 text-sm font-medium text-foreground">
                Подтверждённых расчётов пока нет
              </p>
              <p className="text-xs text-muted-foreground">
                Расчётные листки появятся здесь сразу после согласования ведомости администратором.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40">
                    <TableHead>Расчётный период</TableHead>
                    <TableHead>Статус</TableHead>
                    <TableHead className="text-right">Сумма к выплате</TableHead>
                    <TableHead className="w-[50px]"></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {runs.map((run) => (
                    <TableRow
                      key={run.id}
                      onClick={() => onOpenDetail(run.id)}
                      className="cursor-pointer transition-colors hover:bg-muted/50"
                    >
                      <TableCell className="font-semibold text-foreground">
                        {formatDay(run.periodStart)} — {formatDay(run.periodEnd)}
                      </TableCell>
                      <TableCell>
                        {run.status === "locked" ? (
                          <span className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                            <LockKeyhole className="size-3" />
                            Закрыт
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 rounded-md bg-blue-500/10 px-2 py-0.5 text-xs font-medium text-blue-700 dark:text-blue-400">
                            <CheckCircle2 className="size-3" />
                            Подтверждён
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-right text-base font-bold text-foreground">
                        {formatMoney(run.total)}
                      </TableCell>
                      <TableCell className="text-right text-muted-foreground">
                        <ChevronRight className="size-4" />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
