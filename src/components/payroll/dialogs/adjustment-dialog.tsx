import { useState, useEffect } from "react";
import { Scale } from "lucide-react";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { type RunEmployee } from "../payroll-types";

interface AdjustmentDialogProps {
  open: boolean;
  employees: RunEmployee[];
  defaultMembershipId?: number | null;
  onClose: () => void;
  onSubmit: (params: { membershipId: number; amount: number; reason: string }) => Promise<void>;
}

export function AdjustmentDialog({
  open,
  employees,
  defaultMembershipId,
  onClose,
  onSubmit,
}: AdjustmentDialogProps) {
  const [membershipId, setMembershipId] = useState<string>("");
  const [amount, setAmount] = useState<string>("");
  const [reason, setReason] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (defaultMembershipId) {
      setMembershipId(String(defaultMembershipId));
    } else if (employees.length > 0 && !membershipId) {
      setMembershipId(String(employees[0].membershipId));
    }
  }, [defaultMembershipId, employees, membershipId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const numAmount = parseFloat(amount);
    if (!membershipId || isNaN(numAmount) || numAmount === 0 || !reason.trim()) return;

    setSubmitting(true);
    try {
      await onSubmit({
        membershipId: Number(membershipId),
        amount: numAmount,
        reason: reason.trim(),
      });
      onClose();
      setAmount("");
      setReason("");
    } finally {
      setSubmitting(false);
    }
  };

  const numAmount = parseFloat(amount);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Scale className="size-5 text-primary" />
            Ручная корректировка начисления
          </DialogTitle>
          <DialogDescription>
            Запись корректировки является неизменяемой (append-only) и будет зафиксирована в журнале аудита с указанием автора.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label className="text-xs font-medium">Сотрудник</Label>
            <Select value={membershipId} onValueChange={(val) => setMembershipId(val || "")}>
              <SelectTrigger className="text-xs">
                <SelectValue placeholder="Выберите сотрудника" />
              </SelectTrigger>
              <SelectContent>
                {employees.map((emp) => (
                  <SelectItem key={emp.membershipId} value={String(emp.membershipId)}>
                    {emp.employeeName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="adj-amount" className="text-xs font-medium">
                Сумма корректировки, ₽
              </Label>
              {!isNaN(numAmount) && numAmount !== 0 && (
                <span
                  className={`text-xs font-semibold ${
                    numAmount > 0
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-red-600 dark:text-red-400"
                  }`}
                >
                  {numAmount > 0 ? "Премия / Доплата" : "Удержание / Штраф"}
                </span>
              )}
            </div>
            <Input
              id="adj-amount"
              type="number"
              step="0.01"
              placeholder="Например: 1500 или -500"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
              className="text-xs"
            />
            <p className="text-[11px] text-muted-foreground">
              Введите положительное число для надбавки или отрицательное со знаком минус для удержания.
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="adj-reason" className="text-xs font-medium">
              Обоснование / Причина
            </Label>
            <Input
              id="adj-reason"
              placeholder="Например: Премия за проведение ночной экстренной операции"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
              className="text-xs"
            />
          </div>

          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
              Отмена
            </Button>
            <Button
              type="submit"
              disabled={submitting || !membershipId || isNaN(numAmount) || numAmount === 0 || !reason.trim()}
              className="gap-1.5"
            >
              {submitting ? "Сохранение…" : "Внести корректировку"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
