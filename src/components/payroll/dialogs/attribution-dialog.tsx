import { useState } from "react";
import { Share2 } from "lucide-react";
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
import { formatMoney, type InvoiceContextItem, type StaffMember } from "../payroll-types";

interface AttributionDialogProps {
  open: boolean;
  staff: StaffMember[];
  invoices: InvoiceContextItem[];
  onClose: () => void;
  onSubmit: (params: {
    invoiceItemId: number;
    membershipId: number;
    sharePercent: number;
  }) => Promise<void>;
}

export function AttributionDialog({
  open,
  staff,
  invoices,
  onClose,
  onSubmit,
}: AttributionDialogProps) {
  const [invoiceItemId, setInvoiceItemId] = useState<string>("");
  const [membershipId, setMembershipId] = useState<string>("");
  const [sharePercent, setSharePercent] = useState<string>("50");
  const [submitting, setSubmitting] = useState(false);

  const selectedItem = invoices.find(
    (item) => String(item.invoice_item_id) === invoiceItemId
  );

  const availableShare = selectedItem
    ? 100 - Number(selectedItem.attributed_bps || 0) / 100
    : 100;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const percent = parseFloat(sharePercent);
    if (!invoiceItemId || !membershipId || isNaN(percent) || percent <= 0 || percent > 100) return;

    setSubmitting(true);
    try {
      await onSubmit({
        invoiceItemId: Number(invoiceItemId),
        membershipId: Number(membershipId),
        sharePercent: percent,
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Share2 className="size-5 text-primary" />
            Назначение доли исполнителя
          </DialogTitle>
          <DialogDescription>
            Закрепление процента вознаграждения за конкретным врачом или ассистентом в чеке.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label className="text-xs font-medium">Строка счёта</Label>
            <Select value={invoiceItemId} onValueChange={(val) => setInvoiceItemId(val || "")}>
              <SelectTrigger className="text-xs">
                <SelectValue placeholder="Выберите строку из выставленных счетов" />
              </SelectTrigger>
              <SelectContent className="max-h-56">
                {invoices.map((item) => {
                  const free = (100 - Number(item.attributed_bps || 0) / 100).toFixed(0);
                  return (
                    <SelectItem
                      key={item.invoice_item_id}
                      value={String(item.invoice_item_id)}
                      className="text-xs"
                    >
                      Счёт №{item.invoice_id} · {item.name} ({formatMoney(item.total)}) · свободно {free}%
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
            {selectedItem && (
              <p className="text-[11px] text-muted-foreground">
                Доступная для распределения доля: {availableShare.toFixed(1)}%
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-medium">Исполнитель</Label>
            <Select value={membershipId} onValueChange={(val) => setMembershipId(val || "")}>
              <SelectTrigger className="text-xs">
                <SelectValue placeholder="Выберите сотрудника" />
              </SelectTrigger>
              <SelectContent>
                {staff.map((member) => (
                  <SelectItem key={member.id} value={String(member.id)} className="text-xs">
                    {member.name} ({member.role})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="attr-share" className="text-xs font-medium">
              Доля участия, %
            </Label>
            <Input
              id="attr-share"
              type="number"
              min="0.01"
              max={availableShare}
              step="0.1"
              placeholder="Например: 50"
              value={sharePercent}
              onChange={(e) => setSharePercent(e.target.value)}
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
              disabled={submitting || !invoiceItemId || !membershipId || !sharePercent}
              className="gap-1.5"
            >
              {submitting ? "Назначение…" : "Закрепить долю"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
