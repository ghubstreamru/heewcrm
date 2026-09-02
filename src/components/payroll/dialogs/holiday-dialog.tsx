import React, { useState } from "react";
import { Calendar } from "lucide-react";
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

interface HolidayDialogProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (params: { date: string; name: string }) => Promise<void>;
}

export function HolidayDialog({ open, onClose, onSubmit }: HolidayDialogProps) {
  const [date, setDate] = useState("");
  const [name, setName] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!date || !name.trim()) return;

    setSubmitting(true);
    try {
      await onSubmit({ date, name: name.trim() });
      onClose();
      setDate("");
      setName("");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Calendar className="size-5 text-primary" />
            Добавление праздничного дня
          </DialogTitle>
          <DialogDescription>
            За работу в праздничные дни ставки сотрудников умножаются на праздничный коэффициент.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="hol-date" className="text-xs font-medium">
              Дата праздника
            </Label>
            <Input
              id="hol-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
              className="text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="hol-name" className="text-xs font-medium">
              Название праздника
            </Label>
            <Input
              id="hol-name"
              placeholder="Например: Новый год или День ветеринарного врача"
              value={name}
              onChange={(e) => setName(e.target.value)}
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
              disabled={submitting || !date || !name.trim()}
              className="gap-1.5"
            >
              {submitting ? "Сохранение…" : "Добавить дату"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
