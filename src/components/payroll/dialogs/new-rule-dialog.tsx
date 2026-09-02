import { useState } from "react";
import { TrendingUp } from "lucide-react";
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
import { type PayrollContext, type StaffMember } from "../payroll-types";

interface NewRuleDialogProps {
  open: boolean;
  staff: StaffMember[];
  context: PayrollContext | null;
  onClose: () => void;
  onSubmit: (params: {
    membershipId: number;
    basis: string;
    selectorType: string;
    selectorValue: string;
    ratePercent: number;
    effectiveFrom: string;
    effectiveTo?: string | null;
  }) => Promise<void>;
}

export function NewRuleDialog({
  open,
  staff,
  context,
  onClose,
  onSubmit,
}: NewRuleDialogProps) {
  const [membershipId, setMembershipId] = useState<string>("");
  const [basis, setBasis] = useState<string>("service");
  const [selectorType, setSelectorType] = useState<string>("all");
  const [selectorValue, setSelectorValue] = useState<string>("");
  const [ratePercent, setRatePercent] = useState<string>("");
  const [effectiveFrom, setEffectiveFrom] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);

  // Доступные типы выбора в зависимости от базы
  const allowedSelectorTypes = () => {
    switch (basis) {
      case "service":
        return [
          { value: "all", label: "Все услуги" },
          { value: "service", label: "Конкретная услуга" },
          { value: "service_group", label: "Группа услуг" },
        ];
      case "product":
        return [
          { value: "all", label: "Все товары" },
          { value: "product", label: "Конкретный товар" },
          { value: "inventory_category", label: "Категория товаров" },
        ];
      case "category":
        return [
          { value: "service_group", label: "Группа услуг" },
          { value: "inventory_category", label: "Категория товаров" },
        ];
      case "profit":
      default:
        return [
          { value: "all", label: "Все позиции (маржа)" },
          { value: "service", label: "Конкретная услуга" },
          { value: "product", label: "Конкретный товар" },
          { value: "service_group", label: "Группа услуг" },
          { value: "inventory_category", label: "Категория товаров" },
        ];
    }
  };

  const handleBasisChange = (newBasis: string) => {
    setBasis(newBasis);
    if (newBasis === "category") {
      setSelectorType("service_group");
    } else {
      setSelectorType("all");
    }
    setSelectorValue("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const percent = parseFloat(ratePercent);
    if (!membershipId || !effectiveFrom || isNaN(percent) || percent <= 0) return;
    if (selectorType !== "all" && !selectorValue) return;

    setSubmitting(true);
    try {
      await onSubmit({
        membershipId: Number(membershipId),
        basis,
        selectorType,
        selectorValue: selectorType === "all" ? "" : selectorValue,
        ratePercent: percent,
        effectiveFrom: new Date(effectiveFrom).toISOString(),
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
            <TrendingUp className="size-5 text-primary" />
            Новое правило начисления комиссии
          </DialogTitle>
          <DialogDescription>
            Правило определяет процент вознаграждения сотрудника от выручки или маржинальной прибыли.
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
              <Label className="text-xs font-medium">База начисления</Label>
              <Select value={basis} onValueChange={(val) => handleBasisChange(val || "service")}>
                <SelectTrigger className="text-xs">
                  <SelectValue placeholder="Выберите базу" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="service">Оказанные услуги</SelectItem>
                  <SelectItem value="product">Проданные товары</SelectItem>
                  <SelectItem value="category">Категория / Группа</SelectItem>
                  <SelectItem value="profit">Чистая прибыль (Маржа)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-medium">Область применения</Label>
              <Select
                value={selectorType}
                onValueChange={(val) => {
                  setSelectorType(val || "all");
                  setSelectorValue("");
                }}
              >
                <SelectTrigger className="text-xs">
                  <SelectValue placeholder="Область применения" />
                </SelectTrigger>
                <SelectContent>
                  {allowedSelectorTypes().map((type) => (
                    <SelectItem key={type.value} value={type.value}>
                      {type.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Селектор конкретного объекта, если выбран не "all" */}
          {selectorType && selectorType !== "all" && (
            <div className="space-y-1.5">
              <Label className="text-xs font-medium">Конкретный объект правила</Label>
              <Select value={selectorValue} onValueChange={(val) => setSelectorValue(val || "")}>
                <SelectTrigger className="text-xs">
                  <SelectValue placeholder="Выберите из справочника клиники" />
                </SelectTrigger>
                <SelectContent>
                  {selectorType === "service" &&
                    context?.services.map((s) => (
                      <SelectItem key={s.id} value={String(s.id)}>
                        {s.name}
                      </SelectItem>
                    ))}
                  {selectorType === "product" &&
                    context?.products.map((p) => (
                      <SelectItem key={String(p.id)} value={String(p.id)}>
                        {p.name}
                      </SelectItem>
                    ))}
                  {selectorType === "service_group" &&
                    context?.serviceGroups.map((group) => (
                      <SelectItem key={group} value={group}>
                        {group}
                      </SelectItem>
                    ))}
                  {selectorType === "inventory_category" &&
                    context?.categories.map((c) => (
                      <SelectItem key={String(c.id)} value={String(c.id)}>
                        {c.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="rule-rate" className="text-xs font-medium">
                Процент комиссии, %
              </Label>
              <Input
                id="rule-rate"
                type="number"
                min="0.01"
                max="100"
                step="0.01"
                placeholder="Например: 15"
                value={ratePercent}
                onChange={(e) => setRatePercent(e.target.value)}
                required
                className="text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="rule-from" className="text-xs font-medium">
                Действует с
              </Label>
              <Input
                id="rule-from"
                type="datetime-local"
                value={effectiveFrom}
                onChange={(e) => setEffectiveFrom(e.target.value)}
                required
                className="text-xs"
              />
            </div>
          </div>

          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
              Отмена
            </Button>
            <Button
              type="submit"
              disabled={
                submitting ||
                !membershipId ||
                !ratePercent ||
                !effectiveFrom ||
                (selectorType !== "all" && !selectorValue)
              }
              className="gap-1.5"
            >
              {submitting ? "Сохранение…" : "Создать правило"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
