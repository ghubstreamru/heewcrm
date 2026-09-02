import { useState } from "react";
import { Clock } from "lucide-react";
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
import { type StaffMember } from "../payroll-types";

interface NewRateDialogProps {
  open: boolean;
  staff: StaffMember[];
  onClose: () => void;
  onSubmit: (params: {
    membershipId: number;
    effectiveFrom: string;
    effectiveTo?: string | null;
    hourlyRate: number;
    shiftRate: number;
    nightStart: string;
    nightEnd: string;
    nightMultiplier: number;
    holidayMultiplier: number;
  }) => Promise<void>;
}

export function NewRateDialog({ open, staff, onClose, onSubmit }: NewRateDialogProps) {
  const [membershipId, setMembershipId] = useState<string>("");
  const [hourlyRate, setHourlyRate] = useState<string>("");
  const [shiftRate, setShiftRate] = useState<string>("");
  const [effectiveFrom, setEffectiveFrom] = useState<string>("");
  const [effectiveTo, setEffectiveTo] = useState<string>("");
  const [nightStart, setNightStart] = useState<string>("22:00");
  const [nightEnd, setNightEnd] = useState<string>("06:00");
  const [nightMultiplier, setNightMultiplier] = useState<string>("1.5");
  const [holidayMultiplier, setHolidayMultiplier] = useState<string>("1.5");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const hRate = parseFloat(hourlyRate) || 0;
    const sRate = parseFloat(shiftRate) || 0;
    if (!membershipId || !effectiveFrom || (hRate === 0 && sRate === 0)) return;

    setSubmitting(true);
    try {
      await onSubmit({
        membershipId: Number(membershipId),
        effectiveFrom: new Date(effectiveFrom).toISOString(),
        effectiveTo: effectiveTo ? new Date(effectiveTo).toISOString() : null,
        hourlyRate: hRate,
        shiftRate: sRate,
        nightStart,
        nightEnd,
        nightMultiplier: parseFloat(nightMultiplier) || 1,
        holidayMultiplier: parseFloat(holidayMultiplier) || 1,
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Clock className="size-5 text-primary" />
            Новая версия ставки сотрудника
          </DialogTitle>
          <DialogDescription>
            Ставка версионируется и применяется к расчёту рабочих смен в указанный период.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label className="text-xs font-medium">Сотрудник</Label>
            <Select value={membershipId} onValueChange={(val) => setMembershipId(val || "")}>
              <SelectTrigger className="text-xs">
                <SelectValue placeholder="Выберите сотрудника клиники" />
              </SelectTrigger>
              <SelectContent>
                {staff.map((member) => (
                  <SelectItem key={member.id} value={String(member.id)}>
                    {member.name} ({member.role})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="rate-hourly" className="text-xs font-medium">
                Ставка за час, ₽
              </Label>
              <Input
                id="rate-hourly"
                type="number"
                min="0"
                step="1"
                placeholder="0"
                value={hourlyRate}
                onChange={(e) => setHourlyRate(e.target.value)}
                className="text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="rate-shift" className="text-xs font-medium">
                Ставка за смену (фикс), ₽
              </Label>
              <Input
                id="rate-shift"
                type="number"
                min="0"
                step="1"
                placeholder="0"
                value={shiftRate}
                onChange={(e) => setShiftRate(e.target.value)}
                className="text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="rate-from" className="text-xs font-medium">
                Действует с
              </Label>
              <Input
                id="rate-from"
                type="datetime-local"
                value={effectiveFrom}
                onChange={(e) => setEffectiveFrom(e.target.value)}
                required
                className="text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="rate-to" className="text-xs font-medium">
                Действует до (необязательно)
              </Label>
              <Input
                id="rate-to"
                type="datetime-local"
                value={effectiveTo}
                onChange={(e) => setEffectiveTo(e.target.value)}
                className="text-xs"
              />
            </div>
          </div>

          <div className="rounded-lg border border-border/60 bg-muted/20 p-3 space-y-3">
            <p className="text-xs font-semibold text-foreground">Ночной и праздничный тарифы</p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="space-y-1">
                <Label htmlFor="rate-night-start" className="text-[11px] text-muted-foreground">
                  Ночь с
                </Label>
                <Input
                  id="rate-night-start"
                  type="time"
                  value={nightStart}
                  onChange={(e) => setNightStart(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="rate-night-end" className="text-[11px] text-muted-foreground">
                  Ночь до
                </Label>
                <Input
                  id="rate-night-end"
                  type="time"
                  value={nightEnd}
                  onChange={(e) => setNightEnd(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="rate-night-mult" className="text-[11px] text-muted-foreground">
                  Коэфф. ночи
                </Label>
                <Input
                  id="rate-night-mult"
                  type="number"
                  step="0.1"
                  min="0"
                  value={nightMultiplier}
                  onChange={(e) => setNightMultiplier(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="rate-hol-mult" className="text-[11px] text-muted-foreground">
                  Коэфф. праздника
                </Label>
                <Input
                  id="rate-hol-mult"
                  type="number"
                  step="0.1"
                  min="0"
                  value={holidayMultiplier}
                  onChange={(e) => setHolidayMultiplier(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Коэффициент 1.5 означает начисление +50% к базовой ставке за ночные часы или работу в праздничные дни.
            </p>
          </div>

          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
              Отмена
            </Button>
            <Button
              type="submit"
              disabled={submitting || !membershipId || !effectiveFrom || (!hourlyRate && !shiftRate)}
              className="gap-1.5"
            >
              {submitting ? "Сохранение…" : "Сохранить версию ставки"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
