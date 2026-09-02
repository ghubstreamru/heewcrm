import { Plus, TrendingUp } from "lucide-react";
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
  BASIS_LABELS,
  formatDay,
  type CommissionRule,
  type PayrollContext,
  type StaffMember,
} from "./payroll-types";

interface PayrollRulesTabProps {
  rules: CommissionRule[];
  staff: StaffMember[];
  context: PayrollContext | null;
  canManage: boolean;
  onNewRule: () => void;
}

export function PayrollRulesTab({
  rules,
  staff,
  context,
  canManage,
  onNewRule,
}: PayrollRulesTabProps) {
  const staffName = (id: number) =>
    staff.find((item) => item.id === Number(id))?.name || "Сотрудник";

  const selectorName = (rule: CommissionRule) => {
    if (rule.selector_type === "all") return "Все подходящие позиции";
    if (rule.selector_type === "service") {
      return (
        context?.services.find((s) => String(s.id) === String(rule.selector_value))?.name ||
        `Услуга #${rule.selector_value}`
      );
    }
    if (rule.selector_type === "product") {
      return (
        context?.products.find((p) => String(p.id) === String(rule.selector_value))?.name ||
        `Товар #${rule.selector_value}`
      );
    }
    if (rule.selector_type === "inventory_category") {
      return (
        context?.categories.find((c) => String(c.id) === String(rule.selector_value))?.name ||
        `Категория #${rule.selector_value}`
      );
    }
    return rule.selector_value || "—";
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-foreground">
            Правила сдельной мотивации (Комиссии)
          </h2>
          <p className="text-xs text-muted-foreground">
            Начисление процентов от выполненных услуг, проданных товаров, товарных категорий и чистой прибыли.
          </p>
        </div>

        {canManage && (
          <Button onClick={onNewRule} className="gap-1.5 shadow-xs">
            <Plus className="size-4" />
            Добавить правило
          </Button>
        )}
      </div>

      <Card className="border-border/60">
        <CardContent className="p-0">
          {rules.length === 0 ? (
            <div className="py-16 text-center">
              <TrendingUp className="mx-auto size-8 text-muted-foreground/60" />
              <p className="mt-2 text-sm font-medium text-foreground">
                Правила мотивации не настроены
              </p>
              <p className="text-xs text-muted-foreground">
                Создайте правила начисления процентов врачам и ассистентам.
              </p>
              {canManage && (
                <Button onClick={onNewRule} size="sm" className="mt-4 gap-1.5">
                  <Plus className="size-4" />
                  Создать правило
                </Button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40">
                    <TableHead>Сотрудник</TableHead>
                    <TableHead>База расчёта</TableHead>
                    <TableHead>Область применения</TableHead>
                    <TableHead className="text-right">Ставка комиссии</TableHead>
                    <TableHead>Версия</TableHead>
                    <TableHead>Период действия</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rules.map((rule) => {
                    return (
                      <TableRow key={rule.id} className="transition-colors hover:bg-muted/30">
                        <TableCell className="font-semibold text-foreground">
                          {staffName(rule.membership_id)}
                        </TableCell>
                        <TableCell>
                          <span className="inline-flex items-center rounded-sm bg-muted px-2 py-0.5 text-xs font-medium text-foreground">
                            {BASIS_LABELS[rule.basis] || rule.basis}
                          </span>
                        </TableCell>
                        <TableCell className="text-sm font-medium text-foreground">
                          {selectorName(rule)}
                        </TableCell>
                        <TableCell className="text-right font-bold text-emerald-600 dark:text-emerald-400">
                          {rule.ratePercent}%
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          v{rule.version}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          с {formatDay(rule.effective_from)}
                          {rule.effective_to ? ` до ${formatDay(rule.effective_to)}` : " (бессрочно)"}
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
