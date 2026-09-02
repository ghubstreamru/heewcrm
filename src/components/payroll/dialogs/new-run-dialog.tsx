import React, { useState } from "react";
import { CalendarDays } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface NewRunDialogProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (params: { periodStart: string; periodEnd: string }) => Promise<void>;
}

export function NewRunDialog({ open, onClose, onSubmit }: NewRunDialogProps) {
  const [periodStart, setPeriodStart] = useState("");
  const [periodEnd, setPeriodEnd] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Вспомогательные функции для быстрых пресетов
  const setPreset = (preset: "advance" | "second_half" | "previous_month") => {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth();

    const pad = (n: number) => String(n).padStart(2, "0");
    const formatLocal = (d: Date) =>
      `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

    if (preset === "advance") {
      // 1-15 число текущего месяца
      const start = new Date(year, month, 1, 0, 0, 0);
      const end = new Date(year, month, 15, 23, 59, 0);
      setPeriodStart(formatLocal(start));
      setPeriodEnd(formatLocal(end));
    } else if (preset === "second_half") {
      // 16 число до конца прошлого месяца
      const lastMonth = month === 0 ? 11 : month - 1;
      const lastYear = month === 0 ? year - 1 : year;
      const daysInLastMonth = new Date(lastYear, lastMonth + 1, 0).getDate();
      const start = new Date(lastYear, lastMonth, 16, 0, 0, 0);
      const end = new Date(lastYear, lastMonth, daysInLastMonth, 23, 59, 0);
      setPeriodStart(formatLocal(start));
      setPeriodEnd(formatLocal(end));
    } else if (preset === "previous_month") {
      // Полный прошлый месяц
      const lastMonth = month === 0 ? 11 : month - 1;
      const lastYear = month === 0 ? year - 1 : year;
      const daysInLastMonth = new Date(lastYear, lastMonth + 1, 0).getDate();
      const start = new Date(lastYear, lastMonth, 1, 0, 0, 0);
      const end = new Date(lastYear, lastMonth, daysInLastMonth, 23, 59, 0);
      setPeriodStart(formatLocal(start));
      setPeriodEnd(formatLocal(end));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!periodStart || !periodEnd) return;
    setSubmitting(true);
    try {
      await onSubmit({ periodStart, periodEnd });
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  const isFutureEnd = periodEnd && new Date(periodEnd).getTime() > Date.now();

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CalendarDays className="size-5 text-primary" />
            Формирование расчёта зарплаты
          </DialogTitle>
          <DialogDescription>
            Расчёт формируется на основе фактических смен из расписания и проведённых оплат счетов клиники.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Быстрые пресеты */}
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">Быстрые периоды</Label>
            <div className="flex flex-wrap gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => setPreset("previous_month")}
                className="text-xs"
              >
                Прошлый месяц целиком
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => setPreset("advance")}
                className="text-xs"
              >
                Аванс (1–15)
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => setPreset("second_half")}
                className="text-xs"
              >
                Вторая половина (16–конец)
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="run-start" className="text-xs font-medium">
                Начало периода
              </Label>
              <Input
                id="run-start"
                type="datetime-local"
                value={periodStart}
                onChange={(e) => setPeriodStart(e.target.value)}
                required
                className="text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="run-end" className="text-xs font-medium">
                Окончание периода
              </Label>
              <Input
                id="run-end"
                type="datetime-local"
                value={periodEnd}
                onChange={(e) => setPeriodEnd(e.target.value)}
                required
                className="text-xs"
              />
            </div>
          </div>

          {isFutureEnd && (
            <div className="rounded-md border border-amber-500/20 bg-amber-500/10 p-2.5 text-xs text-amber-700 dark:text-amber-400">
              Внимание: окончание периода находится в будущем. Согласно правилам клиники расчёт доступен только после фактического завершения периода.
            </div>
          )}

          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
              Отмена
            </Button>
            <Button
              type="submit"
              disabled={submitting || !periodStart || !periodEnd || Boolean(isFutureEnd)}
              className="gap-1.5"
            >
              {submitting ? "Формирование…" : "Рассчитать ведомость"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
