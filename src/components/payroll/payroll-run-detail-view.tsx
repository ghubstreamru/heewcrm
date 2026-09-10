import { useState, useMemo } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  FileText,
  LockKeyhole,
  Scale,
  Search,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import {
  formatDay,
  formatMoney,
  type PayrollRunDetail,
} from "./payroll-types";
import { PayrollEmployeePayslip } from "./payroll-employee-payslip";

interface PayrollRunDetailViewProps {
  detail: PayrollRunDetail;
  canManage: boolean;
  canApprove: boolean;
  onBack: () => void;
  onAction: (action: "approve" | "lock") => Promise<void>;
  onAdjust: (employeeId?: number) => void;
}

export function PayrollRunDetailView({
  detail,
  canManage,
  canApprove,
  onBack,
  onAction,
  onAdjust,
}: PayrollRunDetailViewProps) {
  const [selectedMembershipId, setSelectedMembershipId] = useState<number | null>(
    detail.employees[0]?.membershipId ?? null
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [isProcessing, setIsProcessing] = useState(false);

  const filteredEmployees = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return detail.employees;
    return detail.employees.filter((emp) =>
      emp.employeeName.toLowerCase().includes(query)
    );
  }, [detail.employees, searchQuery]);

  const selectedEmployee = useMemo(() => {
    return (
      detail.employees.find((e) => e.membershipId === selectedMembershipId) ||
      detail.employees[0] ||
      null
    );
  }, [detail.employees, selectedMembershipId]);

  const handleAction = async (action: "approve" | "lock") => {
    setIsProcessing(true);
    try {
      await onAction(action);
    } finally {
      setIsProcessing(false);
    }
  };

  const run = detail.run;
  const statusBadge = (status: string) => {
    switch (status) {
      case "locked":
        return (
          <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/20 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
            <LockKeyhole className="size-3.5" />
            Закрыт
          </span>
        );
      case "approved":
        return (
          <span className="inline-flex items-center gap-1.5 rounded-md border border-blue-500/20 bg-blue-500/10 px-2.5 py-1 text-xs font-medium text-blue-700 dark:text-blue-400">
            <CheckCircle2 className="size-3.5" />
            Подтверждён
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/20 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-700 dark:text-amber-400">
            <FileText className="size-3.5" />
            Черновик
          </span>
        );
    }
  };

  return (
    <div className="space-y-4">
      {/* Верхняя панель ведомости */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-card p-4 shadow-xs">
        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="outline"
            size="sm"
            onClick={onBack}
            className="gap-1.5"
            aria-label="Вернуться к списку ведомостей"
          >
            <ArrowLeft className="size-4" />
            Назад к списку
          </Button>

          <div className="h-4 w-px bg-border hidden sm:block" />

          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold tracking-tight text-foreground sm:text-lg">
                Ведомость {formatDay(run.periodStart)} — {formatDay(run.periodEnd)}
              </h2>
              {statusBadge(run.status)}
            </div>
            <p className="text-xs text-muted-foreground">
              Всего сотрудников: {detail.employees.length} · Итоговая сумма:{" "}
              <span className="font-semibold text-foreground">
                {formatMoney(run.total)}
              </span>
            </p>
          </div>
        </div>

        {/* Действия согласования и закрытия */}
        <div className="flex flex-wrap items-center gap-2">
          {canManage && run.status !== "locked" && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => onAdjust(selectedEmployee?.membershipId)}
              className="gap-1.5"
            >
              <Scale className="size-4" />
              Корректировка
            </Button>
          )}

          {canApprove && run.status === "draft" && (
            <Button
              size="sm"
              onClick={() => void handleAction("approve")}
              disabled={isProcessing}
              className="gap-1.5 bg-blue-600 hover:bg-blue-700 text-white"
            >
              <CheckCircle2 className="size-4" />
              Подтвердить расчёт
            </Button>
          )}

          {canApprove && run.status === "approved" && (
            <Button
              size="sm"
              onClick={() => void handleAction("lock")}
              disabled={isProcessing}
              className="gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              <LockKeyhole className="size-4" />
              Закрыть период
            </Button>
          )}
        </div>
      </div>

      {/* Двухпанельная рабочая область */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Левая колонка: список сотрудников */}
        <div className="space-y-3 lg:col-span-4 xl:col-span-4">
          <div className="rounded-xl border border-border/70 bg-card p-3 shadow-xs">
            <div className="relative mb-2">
              <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
              <Input
                placeholder="Поиск сотрудника..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-8 text-xs"
              />
            </div>

            <div className="max-h-[600px] space-y-1.5 overflow-y-auto pr-1">
              {filteredEmployees.length === 0 ? (
                <div className="py-8 text-center text-xs text-muted-foreground">
                  Сотрудники не найдены
                </div>
              ) : (
                filteredEmployees.map((emp) => {
                  const isSelected = selectedEmployee?.membershipId === emp.membershipId;
                  return (
                    <button
                      key={emp.membershipId}
                      type="button"
                      onClick={() => setSelectedMembershipId(emp.membershipId)}
                      className={`flex w-full items-center justify-between rounded-lg border p-3 text-left transition-all ${
                        isSelected
                          ? "border-primary bg-primary/5 text-foreground shadow-2xs ring-1 ring-primary/20"
                          : "border-transparent bg-muted/20 hover:border-border hover:bg-muted/40 text-foreground"
                      }`}
                    >
                      <div className="min-w-0 pr-2">
                        <p className="truncate text-xs font-semibold">
                          {emp.employeeName}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          Смены: {formatMoney(emp.shift)} · Комиссии:{" "}
                          {formatMoney(emp.commission)}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-xs font-bold text-foreground">
                          {formatMoney(emp.total)}
                        </p>
                        {emp.adjustment !== 0 && (
                          <p
                            className={`text-[10px] ${
                              emp.adjustment > 0
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-red-600 dark:text-red-400"
                            }`}
                          >
                            {emp.adjustment > 0 ? "+" : ""}
                            {formatMoney(emp.adjustment)}
                          </p>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Правая колонка: детальный расчетный листок выбранного сотрудника */}
        <div className="lg:col-span-8 xl:col-span-8">
          {selectedEmployee ? (
            <PayrollEmployeePayslip
              employee={selectedEmployee}
              adjustments={detail.adjustments}
              periodStart={run.periodStart}
              periodEnd={run.periodEnd}
              runStatus={run.status}
              canManage={canManage}
              onAddAdjustment={() => onAdjust(selectedEmployee.membershipId)}
            />
          ) : (
            <Card className="border-border/60">
              <CardContent className="py-16 text-center text-sm text-muted-foreground">
                Выберите сотрудника слева для просмотра расчетного листка
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
