import { Info, Plus, Share2 } from "lucide-react";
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
import { type InvoiceAttributionItem } from "./payroll-types";

interface PayrollAttributionsTabProps {
  attributions: InvoiceAttributionItem[];
  canManage: boolean;
  onNewAttribution: () => void;
}

export function PayrollAttributionsTab({
  attributions,
  canManage,
  onNewAttribution,
}: PayrollAttributionsTabProps) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-foreground">
            Распределение чеков и исполнители
          </h2>
          <p className="text-xs text-muted-foreground">
            Явное распределение долей (%) между врачами и ассистентами для сложных операций и совместных приёмов.
          </p>
        </div>

        {canManage && (
          <Button onClick={onNewAttribution} className="gap-1.5 shadow-xs">
            <Plus className="size-4" />
            Назначить исполнителя
          </Button>
        )}
      </div>

      {/* Информационный баннер правил атрибуции */}
      <div className="flex items-start gap-3 rounded-lg border border-blue-500/20 bg-blue-500/5 p-4 text-xs text-muted-foreground">
        <Info className="size-4 shrink-0 text-blue-600 dark:text-blue-400 mt-0.5" />
        <p className="leading-relaxed">
          Явные доли назначаются строкам уже проведённых или выставленных счетов клиники.
          Сумма долей всех исполнителей не может превышать 100%. Если строка услуги не имеет
          явного распределения, система автоматически учитывает 100% услуги за лечащим врачом счёта.
        </p>
      </div>

      <Card className="border-border/60">
        <CardContent className="p-0">
          {attributions.length === 0 ? (
            <div className="py-16 text-center">
              <Share2 className="mx-auto size-8 text-muted-foreground/60" />
              <p className="mt-2 text-sm font-medium text-foreground">
                Явных распределений пока нет
              </p>
              <p className="text-xs text-muted-foreground">
                По умолчанию все услуги начисляются врачу счёта в размере 100%.
              </p>
              {canManage && (
                <Button onClick={onNewAttribution} size="sm" className="mt-4 gap-1.5">
                  <Plus className="size-4" />
                  Распределить строку счёта
                </Button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40">
                    <TableHead className="w-[120px]">Номер счёта</TableHead>
                    <TableHead>Позиция в чеке</TableHead>
                    <TableHead>Исполнитель</TableHead>
                    <TableHead className="text-right">Доля участия</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {attributions.map((item) => (
                    <TableRow key={item.id} className="transition-colors hover:bg-muted/30">
                      <TableCell className="font-semibold text-primary">
                        Счёт №{item.invoice_id}
                      </TableCell>
                      <TableCell className="font-medium text-foreground">
                        {item.item_name}
                      </TableCell>
                      <TableCell className="text-foreground">
                        {item.employee_name}
                      </TableCell>
                      <TableCell className="text-right font-bold text-foreground">
                        {Number(item.share_bps) / 100}%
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
