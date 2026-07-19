import { useCallback, useEffect, useState } from "react";
import { addDays, format } from "date-fns";
import { CalendarClock, CheckCircle2, Circle, ListPlus, Loader2, ReceiptText } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

interface EpisodeData {
  episode: { id: string; status: string; appointmentStatus: string };
  readiness: { completed: number; total: number; steps: Array<{ code: string; label: string; complete: boolean }> };
  medicalRecord: { id: number; status: string } | null;
  clinicalItems: Array<{ id: number; itemType: string; name: string; status: string }>;
  performedServices: Array<{ id: number; name: string; quantity: number; total: number; invoiceId: number }>;
  invoices: Array<{ id: number; status: string; amount: number; paidAmount: number }>;
  controls: Array<{ actionType: string; entityType: string; entityId: number; createdAt: string }>;
  services: Array<{ id: number; name: string; serviceGroup: string; price: number }>;
  assignees: Array<{ id: number; name: string; role: string }>;
  capabilities: { canBillServices: boolean; canCreateControl: boolean; canWriteMedical: boolean };
}

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", ...options });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || "Не удалось выполнить действие");
  return body;
}

const money = (value: number) => new Intl.NumberFormat("ru-RU", { style: "currency", currency: "RUB", maximumFractionDigits: 2 }).format(value || 0);
const itemLabels: Record<string, string> = { diagnosis: "Диагноз", prescription: "Назначение", procedure: "Процедура", medication: "Препарат" };

export function ClinicalEpisodePanel({ appointmentId, revision = 0 }: { appointmentId: number; revision?: number }) {
  const [data, setData] = useState<EpisodeData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [serviceId, setServiceId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [itemType, setItemType] = useState("prescription");
  const [itemName, setItemName] = useState("");
  const [itemDetails, setItemDetails] = useState("");
  const [controlKind, setControlKind] = useState("follow_up");
  const [reason, setReason] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  const [dueFrom, setDueFrom] = useState(() => format(addDays(new Date(), 7), "yyyy-MM-dd'T'10:00"));
  const [dueTo, setDueTo] = useState(() => format(addDays(new Date(), 14), "yyyy-MM-dd'T'18:00"));

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const next = await request<EpisodeData>(`/api/clinical-episodes/appointments/${appointmentId}`);
      setData(next);
      setServiceId((current) => current || String(next.services[0]?.id || ""));
      setAssigneeId((current) => current || String(next.assignees[0]?.id || ""));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Не удалось загрузить эпизод");
    } finally {
      setLoading(false);
    }
  }, [appointmentId]);

  useEffect(() => { void revision; void load(); }, [load, revision]);

  const addService = async () => {
    if (!data || !serviceId || Number(quantity) <= 0) return toast.error("Выберите услугу и количество");
    setSaving(true);
    try {
      await request(`/api/clinical-episodes/${data.episode.id}/services`, {
        method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({ serviceId: Number(serviceId), quantity: Number(quantity) }),
      });
      toast.success("Услуга добавлена в черновик счёта. Оплата не проводилась.");
      await load();
    } catch (saveError) {
      toast.error(saveError instanceof Error ? saveError.message : "Не удалось добавить услугу");
    } finally { setSaving(false); }
  };

  const addClinicalItem = async () => {
    if (!data?.medicalRecord || !itemName.trim()) return toast.error("Укажите клиническое назначение");
    setSaving(true);
    try {
      await request(`/api/medical-records/${data.medicalRecord.id}/items`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ itemType, name: itemName, details: itemDetails }),
      });
      setItemName(""); setItemDetails("");
      toast.success("Клиническое назначение добавлено");
      await load();
    } catch (saveError) {
      toast.error(saveError instanceof Error ? saveError.message : "Не удалось добавить назначение");
    } finally { setSaving(false); }
  };

  const addControl = async () => {
    if (!data || !reason.trim()) return toast.error("Укажите причину контроля");
    if (controlKind === "task" && !assigneeId) return toast.error("Выберите ответственного");
    const startsAt = new Date(dueFrom), endsAt = new Date(dueTo);
    if (!Number.isFinite(startsAt.getTime()) || (controlKind === "follow_up" && !Number.isFinite(endsAt.getTime()))) return toast.error("Проверьте срок контроля");
    setSaving(true);
    try {
      await request(`/api/clinical-episodes/${data.episode.id}/control`, {
        method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify(controlKind === "follow_up" ? {
          kind: controlKind, reason, dueFrom: startsAt.toISOString(), dueTo: endsAt.toISOString(),
        } : { kind: controlKind, reason, dueAt: startsAt.toISOString(), assigneeId: Number(assigneeId) }),
      });
      setReason("");
      toast.success(controlKind === "follow_up" ? "План повторного визита создан" : "Контрольная задача создана");
      await load();
    } catch (saveError) {
      toast.error(saveError instanceof Error ? saveError.message : "Не удалось создать контроль");
    } finally { setSaving(false); }
  };

  if (loading) return <Card><CardContent className="flex h-28 items-center justify-center"><Loader2 className="animate-spin" /></CardContent></Card>;
  if (error) return <Card className="border-destructive/40"><CardContent className="p-4 text-sm text-destructive">{error}<Button className="ml-3" variant="outline" size="sm" onClick={load}>Повторить</Button></CardContent></Card>;
  if (!data) return <Card><CardContent className="p-4 text-sm text-muted-foreground">Клинический эпизод пока не создан.</CardContent></Card>;

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><CardTitle className="text-sm">Клинический эпизод</CardTitle><p className="mt-1 text-xs text-muted-foreground">ID {data.episode.id} · единая связь приёма, медкарты, счёта и контроля</p></div>
          <span className="rounded-full bg-muted px-3 py-1 text-xs font-medium">Готово {data.readiness.completed} из {data.readiness.total}</span>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {data.readiness.steps.map((step) => <div key={step.code} className={`flex items-center gap-2 rounded-lg border p-2 text-sm ${step.complete ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "bg-amber-50 text-amber-950"}`}>{step.complete ? <CheckCircle2 className="size-4 shrink-0" /> : <Circle className="size-4 shrink-0" />}{step.label}</div>)}
        </div>

        {data.capabilities.canWriteMedical && data.medicalRecord && <div className="rounded-xl border p-3">
          <div className="flex items-center gap-2 font-medium"><ListPlus className="size-4" />Диагнозы и назначения</div>
          <div className="mt-3 space-y-1">{data.clinicalItems.filter((item) => item.status === "active").map((item) => <div key={item.id} className="rounded-md bg-muted/50 px-3 py-2 text-sm"><b>{itemLabels[item.itemType] || item.itemType}:</b> {item.name}</div>)}</div>
          {data.medicalRecord.status === "draft" && <div className="mt-3 grid gap-2 sm:grid-cols-[180px_minmax(0,1fr)]">
            <Select value={itemType} onValueChange={(value) => value && setItemType(value)}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="diagnosis">Диагноз</SelectItem><SelectItem value="prescription">Назначение</SelectItem><SelectItem value="procedure">Процедура</SelectItem><SelectItem value="medication">Препарат</SelectItem></SelectContent></Select>
            <Input value={itemName} onChange={(event) => setItemName(event.target.value)} placeholder="Название" />
            <Input className="sm:col-span-2" value={itemDetails} onChange={(event) => setItemDetails(event.target.value)} placeholder="Подробности, схема или ожидаемый результат" />
            <div className="flex justify-end sm:col-span-2"><Button variant="outline" onClick={addClinicalItem} disabled={saving}>Добавить назначение</Button></div>
          </div>}
        </div>}

        {data.capabilities.canBillServices && <div className="rounded-xl border p-3">
          <div className="flex items-center gap-2 font-medium"><ReceiptText className="size-4" />Оказанные услуги</div>
          <p className="mt-1 text-xs text-muted-foreground">Цена берётся из справочника филиала. Создаётся только черновик счёта — выставление и оплата выполняются отдельно.</p>
          <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_100px_auto]">
            <Select value={serviceId} onValueChange={(value) => value && setServiceId(value)}><SelectTrigger className="w-full"><SelectValue placeholder="Выберите услугу">{data.services.find((item) => String(item.id) === serviceId)?.name}</SelectValue></SelectTrigger><SelectContent>{data.services.map((item) => <SelectItem key={item.id} value={String(item.id)}>{item.name} · {money(item.price)}</SelectItem>)}</SelectContent></Select>
            <Input aria-label="Количество услуг" type="number" min="0.01" max="100" step="0.01" value={quantity} onChange={(event) => setQuantity(event.target.value)} />
            <Button onClick={addService} disabled={saving || data.episode.appointmentStatus !== "in_progress"}>{saving && <Loader2 className="animate-spin" />}Добавить</Button>
          </div>
          {!data.services.length && <p className="mt-3 text-sm text-muted-foreground">В справочнике нет активных услуг.</p>}
          <div className="mt-3 space-y-1">{data.performedServices.map((item) => <div key={item.id} className="flex justify-between gap-3 rounded-md bg-muted/50 px-3 py-2 text-sm"><span>{item.name} × {item.quantity}</span><span>{money(item.total)} · счёт №{item.invoiceId}</span></div>)}</div>
          {data.invoices.map((invoice) => <p key={invoice.id} className="mt-2 text-xs text-muted-foreground">Счёт №{invoice.id}: {money(invoice.amount)} · {invoice.status === "draft" ? "черновик, оплата не проведена" : invoice.status}</p>)}
        </div>}

        {data.capabilities.canCreateControl && <div className="rounded-xl border p-3">
          <div className="flex items-center gap-2 font-medium"><CalendarClock className="size-4" />Контроль после лечения</div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div><Label className="mb-2 block">Формат</Label><Select value={controlKind} onValueChange={(value) => value && setControlKind(value)}><SelectTrigger className="w-full"><SelectValue>{controlKind === "follow_up" ? "План повторного визита" : "Задача сотруднику"}</SelectValue></SelectTrigger><SelectContent><SelectItem value="follow_up">План повторного визита</SelectItem><SelectItem value="task">Задача сотруднику</SelectItem></SelectContent></Select></div>
            {controlKind === "task" && <div><Label className="mb-2 block">Ответственный</Label><Select value={assigneeId} onValueChange={(value) => value && setAssigneeId(value)}><SelectTrigger className="w-full"><SelectValue placeholder="Выберите сотрудника">{data.assignees.find((item) => String(item.id) === assigneeId)?.name}</SelectValue></SelectTrigger><SelectContent>{data.assignees.map((item) => <SelectItem key={item.id} value={String(item.id)}>{item.name}</SelectItem>)}</SelectContent></Select></div>}
            <div><Label className="mb-2 block">{controlKind === "follow_up" ? "Начало окна" : "Срок"}</Label><Input type="datetime-local" value={dueFrom} onChange={(event) => setDueFrom(event.target.value)} /></div>
            {controlKind === "follow_up" && <div><Label className="mb-2 block">Конец окна</Label><Input type="datetime-local" value={dueTo} onChange={(event) => setDueTo(event.target.value)} /></div>}
            <div className="sm:col-span-2"><Label className="mb-2 block">Причина и ожидаемый результат</Label><Textarea value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Например: контроль состояния и результатов терапии" /></div>
          </div>
          <div className="mt-3 flex justify-end"><Button variant="outline" onClick={addControl} disabled={saving}>{saving && <Loader2 className="animate-spin" />}Создать контроль</Button></div>
          {data.controls.length > 0 && <p className="mt-2 text-xs text-muted-foreground">Создано контрольных действий: {data.controls.length}</p>}
        </div>}
      </CardContent>
    </Card>
  );
}
