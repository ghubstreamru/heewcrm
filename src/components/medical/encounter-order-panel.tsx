import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Loader2, PackagePlus, RotateCcw, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Performer = { membershipId: number; name: string; sharePercent: number };
type Line = { id: string; itemType: "service" | "product"; name: string; unit: string; quantity: number; unitPrice: number; discountPercent: number; total: number; status: "planned" | "performed" | "cancelled" | "reversed"; invoiceId: number | null; warehouseId: string | null; warehouseName: string | null; cancelReason: string; reversalReason: string; performers: Performer[] };
type Data = {
  lines: Line[];
  appointmentStatus: string;
  options: {
    services: Array<{ id: number; name: string; serviceGroup: string; price: number }>;
    products: Array<{ id: string; name: string; price: number; taxRate: number; unit: string }>;
    warehouses: Array<{ id: string; name: string }>;
    staff: Array<{ id: number; name: string }>;
  };
  capabilities: { canManage: boolean; canPerform: boolean; canReverse: boolean; canDiscount: boolean; canChangePrice: boolean };
};

const statusLabels: Record<Line["status"], string> = { planned: "Запланировано", performed: "Выполнено", cancelled: "Отменено", reversed: "Отменено после выполнения" };
const money = (value: number) => new Intl.NumberFormat("ru-RU", { style: "currency", currency: "RUB" }).format(value || 0);

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "include", ...options });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || "Не удалось выполнить действие");
  return payload;
}

export function EncounterOrderPanel({ episodeId, onChanged }: { episodeId: string; onChanged?: () => Promise<void> | void }) {
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [itemType, setItemType] = useState<"service" | "product">("service");
  const [referenceId, setReferenceId] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [unitPrice, setUnitPrice] = useState(0);
  const [discountPercent, setDiscountPercent] = useState(0);
  const [warehouseId, setWarehouseId] = useState("");
  const [performers, setPerformers] = useState<Array<{ membershipId: string; sharePercent: number }>>([]);
  const [reasonFor, setReasonFor] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const [editQuantity, setEditQuantity] = useState(1);
  const [editPrice, setEditPrice] = useState(0);
  const [editDiscount, setEditDiscount] = useState(0);
  const [editWarehouseId, setEditWarehouseId] = useState("");

  const load = useCallback(async () => {
    try { setError(""); setData(await api<Data>(`/api/clinical-episodes/${episodeId}/order-lines`)); }
    catch (loadError) { setError(loadError instanceof Error ? loadError.message : "Не удалось загрузить состав приёма"); }
    finally { setLoading(false); }
  }, [episodeId]);
  useEffect(() => { void load(); }, [load]);

  const catalog = useMemo(() => itemType === "service" ? data?.options.services || [] : data?.options.products || [], [data, itemType]);
  const selected = catalog.find((item) => String(item.id) === referenceId);
  useEffect(() => { setReferenceId(""); setUnitPrice(0); }, [itemType]);
  useEffect(() => { if (selected) setUnitPrice(Number(selected.price || 0)); }, [selected]);

  const mutate = async (work: () => Promise<unknown>, success: string) => {
    setBusy(true);
    try { await work(); toast.success(success); setReasonFor(null); setReason(""); setEditingLineId(null); await load(); await onChanged?.(); }
    catch (mutationError) { toast.error(mutationError instanceof Error ? mutationError.message : "Не удалось выполнить действие"); }
    finally { setBusy(false); }
  };

  const performerPayload = performers.filter((item) => item.membershipId).map((item) => ({ membershipId: Number(item.membershipId), sharePercent: Number(item.sharePercent) }));
  const add = () => {
    if (!referenceId || quantity <= 0) return toast.error("Выберите позицию и количество");
    if (unitPrice < 0) return toast.error("Цена не может быть отрицательной");
    if (discountPercent < 0 || discountPercent > 100) return toast.error("Скидка должна быть от 0 до 100%");
    const totalShare = performerPayload.reduce((sum, item) => sum + (Number.isFinite(item.sharePercent) ? item.sharePercent : 0), 0);
    if (totalShare > 100.001) return toast.error("Сумма долей исполнителей не может превышать 100%");
    void mutate(() => api(`/api/clinical-episodes/${episodeId}/order-lines`, { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() }, body: JSON.stringify({ itemType, referenceId, quantity, unitPrice, discountPercent, warehouseId: itemType === "product" ? warehouseId || null : null, performers: performerPayload }) }), "Позиция добавлена в план приёма");
  };

  if (loading) return <div className="flex items-center gap-2 rounded-xl border p-4 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Загружаем состав приёма…</div>;
  if (error) return <div className="rounded-xl border border-destructive/40 p-4 text-sm"><p>{error}</p><Button className="mt-3" size="sm" variant="outline" onClick={() => void load()}>Повторить</Button></div>;
  if (!data) return null;

  const active = data.appointmentStatus === "in_progress";
  return <div className="rounded-xl border p-3">
    <div className="flex items-center gap-2 font-medium"><PackagePlus className="size-4" />Состав приёма</div>
    <p className="mt-1 text-xs text-muted-foreground">Сначала запланируйте услугу или товар. Счёт, исполнители и склад фиксируются только после нажатия «Выполнить».</p>

    {data.capabilities.canManage && active && <div className="mt-3 grid gap-2 lg:grid-cols-12">
      <div className="lg:col-span-2"><Label className="mb-1 block">Тип</Label><select className="h-9 w-full rounded-md border bg-background px-3 text-sm" value={itemType} onChange={(event) => setItemType(event.target.value as "service" | "product")}><option value="service">Услуга</option><option value="product">Товар</option></select></div>
      <div className="lg:col-span-4"><Label className="mb-1 block">Позиция</Label><select className="h-9 w-full rounded-md border bg-background px-3 text-sm" value={referenceId} onChange={(event) => setReferenceId(event.target.value)}><option value="">Выберите из каталога</option>{catalog.map((item) => <option key={item.id} value={String(item.id)}>{item.name} · {money(Number(item.price))}</option>)}</select></div>
      <div className="lg:col-span-2"><Label className="mb-1 block">Количество</Label><Input type="number" min="0.001" step="0.001" value={quantity} onChange={(event) => setQuantity(Number(event.target.value))} /></div>
      <div className="lg:col-span-2"><Label className="mb-1 block">Цена</Label><Input type="number" min="0" step="0.01" value={unitPrice} disabled={!data.capabilities.canChangePrice} onChange={(event) => setUnitPrice(Number(event.target.value))} /></div>
      <div className="lg:col-span-2"><Label className="mb-1 block">Скидка, %</Label><Input type="number" min="0" max="100" step="0.01" value={discountPercent} disabled={!data.capabilities.canDiscount} onChange={(event) => setDiscountPercent(Number(event.target.value))} /></div>
      {itemType === "product" && <div className="lg:col-span-4"><Label className="mb-1 block">Склад списания</Label><select className="h-9 w-full rounded-md border bg-background px-3 text-sm" value={warehouseId} onChange={(event) => setWarehouseId(event.target.value)}><option value="">Выберите при выполнении</option>{data.options.warehouses.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></div>}
      <div className="lg:col-span-8"><div className="mb-1 flex items-center justify-between"><Label>Исполнители</Label><Button type="button" size="sm" variant="ghost" onClick={() => setPerformers((items) => [...items, { membershipId: "", sharePercent: items.length ? 0 : 100 }])}>Добавить исполнителя</Button></div>{performers.length ? <div className="grid gap-2 sm:grid-cols-2">{performers.map((performer, index) => <div key={index} className="flex gap-2"><select aria-label={`Исполнитель ${index + 1}`} className="h-9 min-w-0 flex-1 rounded-md border bg-background px-3 text-sm" value={performer.membershipId} onChange={(event) => setPerformers((items) => items.map((item, itemIndex) => itemIndex === index ? { ...item, membershipId: event.target.value } : item))}><option value="">Выберите сотрудника</option>{data.options.staff.map((item) => <option key={item.id} value={String(item.id)}>{item.name}</option>)}</select><Input aria-label={`Доля исполнителя ${index + 1}`} className="w-24" type="number" min="0.01" max="100" step="0.01" value={performer.sharePercent} onChange={(event) => setPerformers((items) => items.map((item, itemIndex) => itemIndex === index ? { ...item, sharePercent: Number(event.target.value) } : item))}/><Button size="icon" variant="ghost" aria-label="Убрать исполнителя" onClick={() => setPerformers((items) => items.filter((_, itemIndex) => itemIndex !== index))}><X /></Button></div>)}</div> : <p className="text-xs text-muted-foreground">Можно назначить одного или нескольких сотрудников и распределить до 100%.</p>}</div>
      <div className="flex items-end justify-end lg:col-span-4"><Button onClick={add} disabled={busy || !referenceId}>{busy && <Loader2 className="animate-spin" />}Добавить в план</Button></div>
    </div>}

    {!active && (
      <p className="mt-3 rounded-md bg-muted/60 px-3 py-2 text-sm">
        {["completed", "done", "cancelled", "no_show"].includes(data.appointmentStatus)
          ? "Приём завершён: состав доступен только для просмотра."
          : "Нажмите «Начать приём», чтобы добавлять и выполнять услуги или товары."}
      </p>
    )}
    <div className="mt-4 space-y-2">
      {!data.lines.length && <p className="rounded-md bg-muted/40 px-3 py-4 text-center text-sm text-muted-foreground">В составе приёма пока нет позиций.</p>}
      {data.lines.map((line) => <div key={line.id} className="rounded-lg border p-3">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-medium">{line.name}</p><p className="text-xs text-muted-foreground">{line.itemType === "service" ? "Услуга" : "Товар"} · {line.quantity} {line.unit || "шт."} · {statusLabels[line.status]}{line.warehouseName ? ` · ${line.warehouseName}` : ""}</p>{line.performers.length > 0 && <p className="mt-1 text-xs text-muted-foreground">Исполнители: {line.performers.map((item) => `${item.name} — ${item.sharePercent}%`).join(", ")}</p>}</div><div className="text-right"><p className="font-semibold">{money(line.total)}</p>{line.discountPercent > 0 && <p className="text-xs text-muted-foreground">Скидка {line.discountPercent}%</p>}</div></div>
        {line.status === "planned" && active && <div className="mt-3 flex flex-wrap justify-end gap-2">{data.capabilities.canManage && <Button size="sm" variant="outline" onClick={() => { setEditingLineId(line.id); setEditQuantity(line.quantity); setEditPrice(line.unitPrice); setEditDiscount(line.discountPercent); setEditWarehouseId(line.warehouseId || ""); }}>Изменить</Button>}{data.capabilities.canPerform && <Button size="sm" onClick={() => void mutate(() => api(`/api/encounter-order-lines/${line.id}/perform`, { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() }, body: JSON.stringify({ warehouseId: line.itemType === "product" ? line.warehouseId || warehouseId || null : null }) }), "Позиция выполнена и добавлена в черновик счёта")} disabled={busy}><Check />Выполнить</Button>}<Button size="sm" variant="outline" onClick={() => { setReasonFor(line.id); setReason(""); }} disabled={busy}><X />Отменить план</Button></div>}
        {editingLineId === line.id && <div className="mt-3 grid gap-2 rounded-md bg-muted/40 p-3 sm:grid-cols-4"><div><Label className="mb-1 block">Количество</Label><Input type="number" min="0.001" step="0.001" value={editQuantity} onChange={(event)=>setEditQuantity(Number(event.target.value))}/></div><div><Label className="mb-1 block">Цена</Label><Input type="number" min="0" step="0.01" disabled={!data.capabilities.canChangePrice} value={editPrice} onChange={(event)=>setEditPrice(Number(event.target.value))}/></div><div><Label className="mb-1 block">Скидка, %</Label><Input type="number" min="0" max="100" step="0.01" disabled={!data.capabilities.canDiscount} value={editDiscount} onChange={(event)=>setEditDiscount(Number(event.target.value))}/></div><div className="flex items-end gap-2"><Button disabled={busy||editQuantity<=0||editPrice<0||editDiscount<0||editDiscount>100} onClick={()=>void mutate(()=>api(`/api/encounter-order-lines/${line.id}`,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({quantity:editQuantity,unitPrice:editPrice,discountPercent:editDiscount,warehouseId:line.itemType==="product"?editWarehouseId||null:null,performers:line.performers})}),"Позиция обновлена")}>Сохранить</Button><Button variant="ghost" onClick={()=>setEditingLineId(null)}>Отмена</Button></div></div>}
        {line.status === "performed" && data.capabilities.canReverse && active && <div className="mt-3 flex justify-end"><Button size="sm" variant="outline" onClick={() => { setReasonFor(line.id); setReason(""); }} disabled={busy}><RotateCcw />Отменить выполнение</Button></div>}
        {reasonFor === line.id && <div className="mt-3 flex flex-col gap-2 rounded-md bg-muted/40 p-3 sm:flex-row"><Input aria-label="Причина отмены" value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Обязательная причина"/><Button variant="destructive" disabled={busy || !reason.trim()} onClick={() => void mutate(() => api(`/api/encounter-order-lines/${line.id}/${line.status === "planned" ? "cancel" : "reverse"}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason }) }), line.status === "planned" ? "Плановая позиция отменена" : "Выполнение отменено компенсирующими записями")}>Подтвердить отмену</Button><Button variant="ghost" onClick={() => setReasonFor(null)}>Оставить</Button></div>}
        {(line.cancelReason || line.reversalReason) && <p className="mt-2 text-xs text-muted-foreground">Причина: {line.cancelReason || line.reversalReason}</p>}
      </div>)}
    </div>
  </div>;
}
