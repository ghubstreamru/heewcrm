import { useState } from "react";
import {
  Clock,
  Printer,
  Receipt,
  Scale,
  UserCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  formatDateTime,
  formatDay,
  formatMoney,
  formatMoneyInt,
  formatTime,
  type AdjustmentItem,
  type RunEmployee,
} from "./payroll-types";

interface PayrollEmployeePayslipProps {
  employee: RunEmployee;
  adjustments?: AdjustmentItem[];
  periodStart?: string;
  periodEnd?: string;
  runStatus?: string;
  canManage?: boolean;
  onAddAdjustment?: () => void;
}

export function PayrollEmployeePayslip({
  employee,
  adjustments = [],
  periodStart,
  periodEnd,
  runStatus,
  canManage,
  onAddAdjustment,
}: PayrollEmployeePayslipProps) {
  const [activeTab, setActiveTab] = useState<"shifts" | "commissions" | "adjustments">("shifts");

  const shifts = employee.detail?.shiftDetails || [];
  const commissions = employee.detail?.commissionDetails || [];
  const employeeAdjustments = adjustments.filter(
    (a) => Number(a.membershipId) === Number(employee.membershipId)
  );

  const totalHours = shifts.reduce((acc, s) => acc + (s.hours || 0), 0);
  const totalWeightedHours = shifts.reduce((acc, s) => acc + (s.weightedHours || 0), 0);

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-4">
      {/* Шапка расчётного листка */}
      <div className="rounded-xl border border-border/80 bg-card p-5 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <div className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <UserCheck className="size-5" />
              </div>
              <div>
                <h3 className="text-lg font-semibold tracking-tight text-foreground">
                  {employee.employeeName}
                </h3>
                <p className="text-xs text-muted-foreground">
                  Расчётный период: {formatDay(periodStart)} — {formatDay(periodEnd)}
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handlePrint}
              className="gap-1.5"
              aria-label="Распечатать расчетный листок"
            >
              <Printer className="size-4" />
              Печать
            </Button>
            {canManage && runStatus !== "locked" && onAddAdjustment && (
              <Button
                variant="outline"
                size="sm"
                onClick={onAddAdjustment}
                className="gap-1.5"
              >
                <Scale className="size-4" />
                Корректировка
              </Button>
            )}
          </div>
        </div>

        {/* Сводные показатели сотрудника */}
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-lg border border-border/60 bg-muted/20 p-3">
            <p className="text-xs font-medium text-muted-foreground">Отработано смен</p>
            <p className="mt-1 text-xl font-bold tracking-tight text-foreground">
              {formatMoneyInt(employee.shift)}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {shifts.length} смен ({totalHours.toFixed(1)} ч)
            </p>
          </div>

          <div className="rounded-lg border border-border/60 bg-muted/20 p-3">
            <p className="text-xs font-medium text-muted-foreground">Комиссии с чеков</p>
            <p className="mt-1 text-xl font-bold tracking-tight text-foreground">
              {formatMoneyInt(employee.commission)}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {commissions.length} позиций услуг/товаров
            </p>
          </div>

          <div className="rounded-lg border border-border/60 bg-muted/20 p-3">
            <p className="text-xs font-medium text-muted-foreground">Корректировки</p>
            <p
              className={`mt-1 text-xl font-bold tracking-tight ${
                employee.adjustment > 0
                  ? "text-emerald-600 dark:text-emerald-400"
                  : employee.adjustment < 0
                  ? "text-red-600 dark:text-red-400"
                  : "text-foreground"
              }`}
            >
              {employee.adjustment > 0 ? "+" : ""}
              {formatMoneyInt(employee.adjustment)}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {employeeAdjustments.length} записей
            </p>
          </div>

          <div className="rounded-lg border border-primary/30 bg-primary/5 p-3">
            <p className="text-xs font-medium text-primary">Итого к выплате</p>
            <p className="mt-1 text-xl font-bold tracking-tight text-primary">
              {formatMoney(employee.total)}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {runStatus === "locked"
                ? "Зафиксировано [LOCKED]"
                : runStatus === "approved"
                ? "Утверждено [APPROVED]"
                : "Черновик [DRAFT]"}
            </p>
          </div>
        </div>
      </div>

      {/* Детальные вкладки: Смены / Комиссии / Корректировки */}
      <Tabs
        value={activeTab}
        onValueChange={(val) => setActiveTab(val as "shifts" | "commissions" | "adjustments")}
        className="w-full"
      >
        <TabsList className="grid w-full grid-cols-3">
          <TabsTrigger value="shifts" className="gap-2">
            <Clock className="size-4" />
            <span>Смены ({shifts.length})</span>
          </TabsTrigger>
          <TabsTrigger value="commissions" className="gap-2">
            <Receipt className="size-4" />
            <span>Комиссии ({commissions.length})</span>
          </TabsTrigger>
          <TabsTrigger value="adjustments" className="gap-2">
            <Scale className="size-4" />
            <span>Корректировки ({employeeAdjustments.length})</span>
          </TabsTrigger>
        </TabsList>

        {/* 1. Детализация смен */}
        <TabsContent value="shifts" className="mt-3">
          <Card className="border-border/60">
            <CardHeader className="p-4 pb-2">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-semibold">
                  Отработанные рабочие интервалы
                </CardTitle>
                <span className="text-xs text-muted-foreground">
                  Часов: {totalHours.toFixed(1)} (взвешенных: {totalWeightedHours.toFixed(1)})
                </span>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {shifts.length === 0 ? (
                <div className="py-8 text-center text-xs text-muted-foreground">
                  За данный расчётный период подтверждённых смен в расписании не найдено.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/40">
                        <TableHead className="w-[140px]">Дата</TableHead>
                        <TableHead>Время смены</TableHead>
                        <TableHead className="text-right">Часы (факт)</TableHead>
                        <TableHead className="text-right">Часы (ночь/праздник)</TableHead>
                        <TableHead className="text-right">Начислено</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {shifts.map((shift, idx) => (
                        <TableRow key={idx}>
                          <TableCell className="font-medium">
                            {formatDay(shift.startsAt)}
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {formatTime(shift.startsAt)} — {formatTime(shift.endsAt)}
                          </TableCell>
                          <TableCell className="text-right">
                            {shift.hours.toFixed(1)} ч
                          </TableCell>
                          <TableCell className="text-right">
                            {shift.weightedHours > shift.hours ? (
                              <span className="inline-flex items-center rounded-sm bg-purple-500/10 px-1.5 py-0.5 text-xs font-medium text-purple-700 dark:text-purple-400">
                                {shift.weightedHours.toFixed(1)} ч (коэфф.)
                              </span>
                            ) : (
                              `${shift.weightedHours.toFixed(1)} ч`
                            )}
                          </TableCell>
                          <TableCell className="text-right font-semibold">
                            {formatMoney(Number(shift.amountMinor) / 100)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* 2. Детализация комиссий */}
        <TabsContent value="commissions" className="mt-3">
          <Card className="border-border/60">
            <CardHeader className="p-4 pb-2">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-semibold">
                  Начисления по строкам счетов и услуг
                </CardTitle>
                <span className="text-xs text-muted-foreground">
                  Всего позиций: {commissions.length}
                </span>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {commissions.length === 0 ? (
                <div className="py-8 text-center text-xs text-muted-foreground">
                  Начислений по чекам и услугам в этом периоде не зафиксировано.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/40">
                        <TableHead className="w-[100px]">Счёт</TableHead>
                        <TableHead>Наименование позиции</TableHead>
                        <TableHead className="text-right">База начисления</TableHead>
                        <TableHead className="text-right">Доля</TableHead>
                        <TableHead className="text-right">Комиссия</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {commissions.map((comm, idx) => (
                        <TableRow key={idx}>
                          <TableCell className="font-medium text-primary">
                            №{comm.invoiceId}
                          </TableCell>
                          <TableCell>
                            <div>
                              <span className="font-medium text-foreground">
                                {comm.itemName}
                              </span>
                              <span className="ml-2 text-xs text-muted-foreground">
                                ({comm.itemType === "service" ? "услуга" : "товар"}
                                {comm.basis === "profit" ? ", маржа" : ""})
                              </span>
                            </div>
                          </TableCell>
                          <TableCell className="text-right">
                            {formatMoney(Number(comm.basisMinor) / 100)}
                          </TableCell>
                          <TableCell className="text-right text-muted-foreground">
                            {Number(comm.shareBps) / 100}%
                          </TableCell>
                          <TableCell className="text-right font-semibold text-emerald-600 dark:text-emerald-400">
                            +{formatMoney(Number(comm.amountMinor) / 100)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* 3. Детализация корректировок */}
        <TabsContent value="adjustments" className="mt-3">
          <Card className="border-border/60">
            <CardHeader className="p-4 pb-2">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-semibold">
                  Корректировки и ручные начисления
                </CardTitle>
                <span className="text-xs text-muted-foreground">
                  Append-only история
                </span>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {employeeAdjustments.length === 0 ? (
                <div className="py-8 text-center text-xs text-muted-foreground">
                  Ручных корректировок по сотруднику не производилось.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/40">
                        <TableHead className="w-[140px]">Дата</TableHead>
                        <TableHead>Причина / Обоснование</TableHead>
                        <TableHead>Автор</TableHead>
                        <TableHead className="text-right">Сумма</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {employeeAdjustments.map((adj) => (
                        <TableRow key={adj.id}>
                          <TableCell className="text-xs text-muted-foreground">
                            {formatDateTime(adj.created_at)}
                          </TableCell>
                          <TableCell className="font-medium text-foreground">
                            {adj.reason}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {adj.created_by || "Система"}
                          </TableCell>
                          <TableCell
                            className={`text-right font-semibold ${
                              adj.amount > 0
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-red-600 dark:text-red-400"
                            }`}
                          >
                            {adj.amount > 0 ? "+" : ""}
                            {formatMoney(adj.amount)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
