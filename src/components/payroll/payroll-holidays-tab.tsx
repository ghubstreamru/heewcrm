import { Calendar, Plus } from "lucide-react";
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
import { formatDay, type HolidayItem } from "./payroll-types";

interface PayrollHolidaysTabProps {
  holidays: HolidayItem[];
  canManage: boolean;
  onNewHoliday: () => void;
}

export function PayrollHolidaysTab({
  holidays,
  canManage,
  onNewHoliday,
}: PayrollHolidaysTabProps) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-foreground">
            Праздничный производственный календарь
          </h2>
          <p className="text-xs text-muted-foreground">
            Даты официальных и локальных праздников клиники. За работу в эти дни автоматически применяется праздничный коэффициент ставки.
          </p>
        </div>

        {canManage && (
          <Button onClick={onNewHoliday} className="gap-1.5 shadow-xs">
            <Plus className="size-4" />
            Добавить дату
          </Button>
        )}
      </div>

      <Card className="border-border/60">
        <CardContent className="p-0">
          {holidays.length === 0 ? (
            <div className="py-16 text-center">
              <Calendar className="mx-auto size-8 text-muted-foreground/60" />
              <p className="mt-2 text-sm font-medium text-foreground">
                Праздничные дни пока не заданы
              </p>
              <p className="text-xs text-muted-foreground">
                Добавьте праздники для корректного автоматического начисления праздничных надбавок.
              </p>
              {canManage && (
                <Button onClick={onNewHoliday} size="sm" className="mt-4 gap-1.5">
                  <Plus className="size-4" />
                  Добавить праздник
                </Button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40">
                    <TableHead className="w-[180px]">Дата праздника</TableHead>
                    <TableHead>Название / Описание праздника</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {holidays.map((item) => (
                    <TableRow key={item.id} className="transition-colors hover:bg-muted/30">
                      <TableCell className="font-semibold text-foreground">
                        {formatDay(item.holiday_date)}
                      </TableCell>
                      <TableCell className="text-foreground">
                        {item.name}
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
