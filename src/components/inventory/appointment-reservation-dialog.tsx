import { useEffect, useState } from "react";
import { ChevronDown, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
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
import { Textarea } from "@/components/ui/textarea";

type WarehouseOption = {
  id: string;
  name: string;
  status: string;
};

type InventoryItem = {
  id: string;
  name: string;
  status: string;
  storageUnitSymbol: string;
};

type InventoryOptions = {
  warehouses: WarehouseOption[];
};

type ReservationLine = {
  itemId: string;
  quantity: number;
};

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", ...options });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || "Не удалось выполнить операцию");
  return body;
}

function NativeSelect({
  value,
  onChange,
  children,
  disabled,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  children: React.ReactNode;
  disabled?: boolean;
  label: string;
}) {
  return (
    <label className="block space-y-1.5 text-sm">
      <span className="block">{label}</span>
      <div className="relative inline-flex w-full items-center">
        <select
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          style={{ appearance: "none", WebkitAppearance: "none", MozAppearance: "none", backgroundImage: "none" }}
          className="h-[34px] w-full appearance-none rounded-lg border border-[#E4E7EC] bg-white bg-none py-0 pr-8 pl-3 text-[13px] text-[#111318] outline-none focus:border-[#111318] disabled:cursor-not-allowed disabled:bg-[#F9FAFB] disabled:opacity-50"
        >
          {children}
        </select>
        <ChevronDown className="pointer-events-none absolute right-2.5 size-4 text-[#868C98]" />
      </div>
    </label>
  );
}

export function AppointmentReservationDialog({
  appointmentId,
  appointmentLabel,
  open,
  onOpenChange,
}: {
  appointmentId: number;
  appointmentLabel: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [warehouses, setWarehouses] = useState<WarehouseOption[]>([]);
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [warehouseId, setWarehouseId] = useState("");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<ReservationLine[]>([{ itemId: "", quantity: 1 }]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setError("");
    setNote("");
    setLines([{ itemId: "", quantity: 1 }]);
    Promise.all([
      api<InventoryOptions>("/api/inventory/options"),
      api<{ items: InventoryItem[] }>("/api/inventory/items?limit=100&status=active&query="),
    ])
      .then(([nextOptions, nextItems]) => {
        if (!active) return;
        const activeWarehouses = nextOptions.warehouses.filter((entry) => entry.status === "active");
        setWarehouses(activeWarehouses);
        setItems(nextItems.items.filter((entry) => entry.status === "active"));
        setWarehouseId(activeWarehouses[0]?.id || "");
      })
      .catch((nextError) => {
        if (active) setError(nextError instanceof Error ? nextError.message : "Не удалось загрузить склад");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open]);

  const createReservation = async () => {
    setSaving(true);
    try {
      await api("/api/inventory/reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceType: "appointment",
          sourceId: appointmentId,
          warehouseId,
          note,
          lines,
        }),
      });
      toast.success("Резерв создан по выбранным партиям");
      onOpenChange(false);
    } catch (nextError) {
      toast.error(nextError instanceof Error ? nextError.message : "Не удалось создать резерв");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Резерв для приёма</DialogTitle>
          <DialogDescription>
            {appointmentLabel}. Партии подберутся автоматически без списания со склада.
          </DialogDescription>
        </DialogHeader>
        {loading ? (
          <div className="flex min-h-32 items-center justify-center text-sm text-muted-foreground">
            <Loader2 className="mr-2 size-4 animate-spin" />
            Загружаем склад…
          </div>
        ) : error ? (
          <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
            {error}
          </div>
        ) : (
          <>
            <div className="grid gap-4 md:grid-cols-2">
              <NativeSelect label="Склад" value={warehouseId} onChange={setWarehouseId}>
                <option value="">Выберите склад</option>
                {warehouses.map((warehouse) => (
                  <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>
                ))}
              </NativeSelect>
              <label className="block space-y-1.5 text-sm">
                <span className="block">Комментарий</span>
                <Textarea value={note} onChange={(event) => setNote(event.target.value)} />
              </label>
            </div>
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-sm font-semibold">Позиции резерва</h3>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={lines.length >= 100}
                  onClick={() => setLines([...lines, { itemId: "", quantity: 1 }])}
                >
                  <Plus />
                  Строка
                </Button>
              </div>
              {lines.map((line, index) => {
                const item = items.find((entry) => entry.id === line.itemId);
                return (
                  <div key={index} className="grid gap-3 rounded-lg border p-3 md:grid-cols-[1fr_160px_auto]">
                    <NativeSelect
                      label="Позиция"
                      value={line.itemId}
                      onChange={(value) => {
                        const nextLines = [...lines];
                        nextLines[index] = { ...line, itemId: value };
                        setLines(nextLines);
                      }}
                    >
                      <option value="">Выберите позицию</option>
                      {items.map((entry) => (
                        <option key={entry.id} value={entry.id}>{entry.name}</option>
                      ))}
                    </NativeSelect>
                    <label className="block space-y-1.5 text-sm">
                      <span className="block">Количество{item ? `, ${item.storageUnitSymbol}` : ""}</span>
                      <Input
                        type="number"
                        min="0.000001"
                        step="0.001"
                        value={line.quantity}
                        onChange={(event) => {
                          const nextLines = [...lines];
                          nextLines[index] = { ...line, quantity: Number(event.target.value) };
                          setLines(nextLines);
                        }}
                      />
                    </label>
                    <div className="flex items-end">
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={lines.length === 1}
                        onClick={() => setLines(lines.filter((_, lineIndex) => lineIndex !== index))}
                      >
                        Удалить
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
            {!warehouses.length || !items.length ? (
              <div role="status" className="rounded-lg border bg-muted/30 p-3 text-sm text-muted-foreground">
                {!warehouses.length ? "Нет активного склада." : "На складе пока нет активных позиций."}
              </div>
            ) : null}
          </>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Отмена</Button>
          <Button
            type="button"
            disabled={
              loading ||
              saving ||
              Boolean(error) ||
              !warehouseId ||
              !items.length ||
              lines.some((line) => !line.itemId || line.quantity <= 0)
            }
            onClick={() => void createReservation()}
          >
            {saving && <Loader2 className="animate-spin" />}
            Создать резерв
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
