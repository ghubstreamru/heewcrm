import { Clock, Plus } from "lucide-react";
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
  type RateVersion,
  type StaffMember,
} from "./payroll-types";

interface PayrollRatesTabProps {
  rates: RateVersion[];
  staff: StaffMember[];
  canManage: boolean;
  onNewRate: () => void;
}

export function PayrollRatesTab({
  rates,
  staff,
  canManage,
  onNewRate,
}: PayrollRatesTabProps) {
  const staffName = (id: number) =>
    staff.find((item) => item.id === Number(id))?.name || "Сотрудник";

  const staffRole = (id: number) => {
    const role = staff.find((item) => item.id === Number(id))?.role;
    if (role === "doctor") return "Врач";
    if (role === "owner") return "Владелец";
    if (role === "manager") return "Управляющий";
    return role || "Сотрудник";
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-foreground">
            Ставки и правила расчета смен
          </h2>
          <p className="text-xs text-muted-foreground">
            Версионируемые тарифы сотрудников, коэффициенты ночных часов и праздничных смен.
          </p>
        </div>

        {canManage && (
          <Button onClick={onNewRate} className="gap-1.5 shadow-xs">
            <Plus className="size-4" />
            Добавить версию ставки
          </Button>
        )}
      </div>

      <Card className="border-border/60">
        <CardContent className="p-0">
          {rates.length === 0 ? (
            <div className="py-16 text-center">
              <Clock className="mx-auto size-8 text-muted-foreground/60" />
              <p className="mt-2 text-sm font-medium text-foreground">
                Ставки пока не настроены
              </p>
              <p className="text-xs text-muted-foreground">
                Задайте почасовые или сменные ставки сотрудникам клиники.
              </p>
              {canManage && (
                <Button onClick={onNewRate} size="sm" className="mt-4 gap-1.5">
                  <Plus className="size-4" />
                  Настроить ставку
                </Button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40">
                    <TableHead>Сотрудник</TableHead>
                    <TableHead>Версия</TableHead>
                    <TableHead className="text-right">Часовая ставка</TableHead>
                    <TableHead className="text-right">Ставка за смену</TableHead>
                    <TableHead>Ночной тариф</TableHead>
                    <TableHead>Праздничный тариф</TableHead>
                    <TableHead>Период действия</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rates.map((rate) => {
                    const nightMult = Number(rate.night_multiplier_bps) / 10000;
                    const holidayMult = Number(rate.holiday_multiplier_bps) / 10000;
                    return (
                      <TableRow key={rate.id} className="transition-colors hover:bg-muted/30">
                        <TableCell>
                          <div>
                            <span className="font-semibold text-foreground">
                              {staffName(rate.membership_id)}
                            </span>
                            <span className="ml-2 inline-flex items-center rounded-sm bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                              {staffRole(rate.membership_id)}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          v{rate.version}
                        </TableCell>
                        <TableCell className="text-right font-medium">
                          {rate.hourlyRate > 0 ? formatMoney(rate.hourlyRate) : "—"}
                        </TableCell>
                        <TableCell className="text-right font-medium">
                          {rate.shiftRate > 0 ? formatMoney(rate.shiftRate) : "—"}
                        </TableCell>
                        <TableCell className="text-xs">
                          <span className="text-muted-foreground">
                            {rate.night_start}—{rate.night_end}
                          </span>
                          <span className="ml-1.5 font-semibold text-purple-600 dark:text-purple-400">
                            ×{nightMult}
                          </span>
                        </TableCell>
                        <TableCell className="text-xs">
                          <span className="font-semibold text-blue-600 dark:text-blue-400">
                            ×{holidayMult}
                          </span>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          с {formatDay(rate.effective_from)}
                          {rate.effective_to ? ` до ${formatDay(rate.effective_to)}` : " (бессрочно)"}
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
