import { useCallback, useEffect, useState } from "react";
import { Activity, CheckCircle2, ClipboardCheck, Loader2, Package, Plus, ShieldCheck, Stethoscope } from "lucide-react";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

type ProtocolStatus = "draft" | "in_progress" | "recovery" | "completed" | "cancelled";
interface Protocol {
  id: string;
  procedureName: string;
  preopAssessment: string;
  riskClass: string;
  consentStatus: "pending" | "confirmed";
  consentReference: string;
  consentPurpose: string;
  status: ProtocolStatus;
  complicationsSummary: string;
  dischargePlan: string;
  cancellationReason: string;
  checklist: Array<{ id: string; code: string; label: string; required: boolean; status: "pending" | "completed" | "deviated"; deviationReason: string }>;
  team: Array<{ id: string; role: string; membershipId: number; name: string }>;
  medications: Array<{ id: string; drugName: string; dose: number; doseUnit: string; route: string; administeredAt: string; note: string }>;
  monitoring: Array<{ id: string; observedAt: string; heartRate: number | null; respiratoryRate: number | null; temperature: number | null; spo2: number | null; systolicPressure: number | null; diastolicPressure: number | null; etco2: number | null; note: string }>;
  events: Array<{ id: string; eventType: string; severity: string; description: string; occurredAt: string }>;
  materials: Array<{ id: string; itemName: string; unit: string; batchNumber: string; serialNumber: string; expiresAt: string | null; quantity: number; implantIdentifier: string }>;
  recovery: Array<{ id: string; observedAt: string; consciousness: string; painScore: number | null; temperature: number | null; note: string }>;
  history: Array<{ id: string; fromStatus: string; toStatus: string; reason: string; createdAt: string }>;
}

interface Props {
  episodeId: string;
  canManage: boolean;
  canManageMaterials: boolean;
  canComplete: boolean;
}

const riskLabels: Record<string, string> = {
  asa_1: "ASA I — здоровый пациент",
  asa_2: "ASA II — лёгкое системное заболевание",
  asa_3: "ASA III — тяжёлое системное заболевание",
  asa_4: "ASA IV — постоянная угроза жизни",
  asa_5: "ASA V — крайне тяжёлое состояние",
  emergency: "Экстренная операция",
};
const statusLabels: Record<ProtocolStatus, string> = {
  draft: "Подготовка",
  in_progress: "Операция идёт",
  recovery: "Восстановление",
  completed: "Завершён",
  cancelled: "Отменён",
};
const roleLabels: Record<string, string> = { surgeon: "Хирург", anesthetist: "Анестезиолог", assistant: "Ассистент", observer: "Наблюдатель" };
const eventLabels: Record<string, string> = { anesthesia_start: "Начало анестезии", incision: "Разрез", procedure: "Этап операции", complication: "Осложнение", anesthesia_end: "Завершение анестезии", other: "Другое" };

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", ...options });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || "Не удалось выполнить действие");
  return body;
}
const json = (body: unknown, method = "POST"): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const dt = () => new Date().toISOString().slice(0, 16);

export function SurgeryProtocolPanel({ episodeId, canManage, canManageMaterials, canComplete }: Props) {
  const [protocol, setProtocol] = useState<Protocol | null>(null);
  const [staff, setStaff] = useState<Array<{ id: number; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [procedureName, setProcedureName] = useState("");
  const [preopAssessment, setPreopAssessment] = useState("");
  const [riskClass, setRiskClass] = useState("asa_1");
  const [consentReference, setConsentReference] = useState("");
  const [teamRole, setTeamRole] = useState("surgeon");
  const [teamMemberId, setTeamMemberId] = useState("");
  const [deviationReason, setDeviationReason] = useState("");
  const [drugName, setDrugName] = useState("");
  const [dose, setDose] = useState("");
  const [doseUnit, setDoseUnit] = useState("мг");
  const [route, setRoute] = useState("в/в");
  const [medicationAt, setMedicationAt] = useState(dt);
  const [monitorAt, setMonitorAt] = useState(dt);
  const [heartRate, setHeartRate] = useState("");
  const [respiratoryRate, setRespiratoryRate] = useState("");
  const [temperature, setTemperature] = useState("");
  const [spo2, setSpo2] = useState("");
  const [pressure, setPressure] = useState("");
  const [monitorNote, setMonitorNote] = useState("");
  const [eventType, setEventType] = useState("procedure");
  const [eventSeverity, setEventSeverity] = useState("info");
  const [eventDescription, setEventDescription] = useState("");
  const [materialOptions, setMaterialOptions] = useState<{ items: Array<{ id: string; name: string; unit: string }>; warehouses: Array<{ id: string; name: string }> }>({ items: [], warehouses: [] });
  const [materialItemId, setMaterialItemId] = useState("");
  const [warehouseId, setWarehouseId] = useState("");
  const [materialQuantity, setMaterialQuantity] = useState("1");
  const [implantIdentifier, setImplantIdentifier] = useState("");
  const [consciousness, setConsciousness] = useState("");
  const [painScore, setPainScore] = useState("0");
  const [recoveryTemperature, setRecoveryTemperature] = useState("");
  const [recoveryNote, setRecoveryNote] = useState("");
  const [complicationsSummary, setComplicationsSummary] = useState("");
  const [dischargePlan, setDischargePlan] = useState("");
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const result = await api<{ protocol: Protocol | null; staff: Array<{ id: number; name: string }> }>(`/api/clinical-episodes/${episodeId}/surgery-protocol`);
      setProtocol(result.protocol); setStaff(result.staff);
      setTeamMemberId((current) => current || String(result.staff[0]?.id || ""));
      if (result.protocol && canManageMaterials && ["in_progress", "recovery"].includes(result.protocol.status)) {
        const options = await api<typeof materialOptions>(`/api/surgery-protocols/${result.protocol.id}/material-options`);
        setMaterialOptions(options);
        setMaterialItemId((current) => current || options.items[0]?.id || "");
        setWarehouseId((current) => current || options.warehouses[0]?.id || "");
      }
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Не удалось загрузить хирургический протокол"); }
    finally { setLoading(false); }
  }, [episodeId, canManageMaterials]);
  useEffect(() => { void load(); }, [load]);

  const run = async (action: () => Promise<unknown>, success: string) => {
    setSaving(true);
    try { await action(); toast.success(success); await load(); }
    catch (caught) { toast.error(caught instanceof Error ? caught.message : "Действие не выполнено"); }
    finally { setSaving(false); }
  };

  if (loading) return <Card><CardContent className="flex items-center gap-2 py-8 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Загружаем хирургический протокол…</CardContent></Card>;
  if (error) return <Card><CardContent className="space-y-3 py-6"><p className="text-sm text-destructive">{error}</p><Button variant="outline" onClick={() => void load()}>Повторить</Button></CardContent></Card>;
  if (!protocol) return (
    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Stethoscope className="size-4" />Хирургический и анестезиологический протокол</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">Протокол ещё не создан. Он доступен только внутри активного приёма и черновика медкарты.</p>
        {canManage && <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Операция"><Input value={procedureName} onChange={(e) => setProcedureName(e.target.value)} placeholder="Название вмешательства" /></Field>
          <Field label="Риск"><Select value={riskClass} onValueChange={(v) => v && setRiskClass(v)}><SelectTrigger className="w-full"><SelectValue>{riskLabels[riskClass]}</SelectValue></SelectTrigger><SelectContent>{Object.entries(riskLabels).map(([value,label])=><SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select></Field>
          <Field label="Предоперационная оценка" wide><Textarea value={preopAssessment} onChange={(e)=>setPreopAssessment(e.target.value)} placeholder="Состояние, исследования, особенности анестезии" /></Field>
          <div className="flex justify-end sm:col-span-2"><Button disabled={saving || !procedureName.trim()} onClick={() => void run(() => api(`/api/clinical-episodes/${episodeId}/surgery-protocol`, json({ procedureName, preopAssessment, riskClass })), "Протокол создан")}>{saving && <Loader2 className="animate-spin" />}Создать протокол</Button></div>
        </div>}
      </CardContent>
    </Card>
  );

  const draft = protocol.status === "draft", active = protocol.status === "in_progress", recovery = protocol.status === "recovery";
  return <>
  <Card>
    <CardHeader><CardTitle className="flex flex-wrap items-center justify-between gap-2 text-base"><span className="flex items-center gap-2"><Stethoscope className="size-4" />{protocol.procedureName}</span><span className="rounded-full bg-muted px-2 py-1 text-xs">{statusLabels[protocol.status]}</span></CardTitle></CardHeader>
    <CardContent className="space-y-4">
      <div className="rounded-lg border bg-muted/20 p-3 text-sm"><b>{riskLabels[protocol.riskClass]}</b>{protocol.preopAssessment && <p className="mt-1 text-muted-foreground">{protocol.preopAssessment}</p>}</div>

      <Section icon={<ClipboardCheck />} title="Предоперационный чек-лист">
        <div className="space-y-2">{protocol.checklist.map((item)=><div key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2 text-sm"><span>{item.required && <b className="mr-1 text-[#B42318]">*</b>}{item.label}{item.deviationReason && <small className="ml-2 text-[#525866]">· {item.deviationReason}</small>}</span><span className="flex gap-1">{item.status === "pending" && draft && canManage ? <><Button size="sm" variant="outline" disabled={saving} onClick={()=>void run(()=>api(`/api/surgery-protocols/${protocol.id}/checklist/${item.id}/resolve`,json({status:"completed"})),"Пункт отмечен" )}><CheckCircle2 />Выполнено</Button><Button size="sm" variant="outline" disabled={saving} onClick={()=>void run(()=>api(`/api/surgery-protocols/${protocol.id}/checklist/${item.id}/resolve`,json({status:"deviated",reason:deviationReason.trim()||"Не требуется по показаниям"})),"Пункт пропущен")}>Пропустить</Button></> : <span className="text-xs text-muted-foreground">{item.status === "completed" ? "Выполнено" : item.status === "deviated" ? "Пропущено" : "Ожидает"}</span>}</span></div>)}</div>
        {draft && canManage && <Field label="Комментарий при пропуске (необязательно)"><Input value={deviationReason} onChange={(e)=>setDeviationReason(e.target.value)} placeholder="Например: экстренное вмешательство" /></Field>}
      </Section>

      <Section icon={<ShieldCheck />} title="Согласие и команда">
        <p className="text-sm">Согласие владельца: <b>{protocol.consentStatus === "confirmed" ? `получено${protocol.consentReference ? ` · ${protocol.consentReference}` : ""}` : "ожидает отметки"}</b></p>
        {draft && canManage && protocol.consentStatus !== "confirmed" && <div className="mt-2 flex flex-wrap items-center gap-2"><Input className="max-w-xs" value={consentReference} onChange={(e)=>setConsentReference(e.target.value)} placeholder="Номер документа (необязательно)" /><Button variant="outline" disabled={saving} onClick={()=>void run(()=>api(`/api/surgery-protocols/${protocol.id}/consent`,json({reference:consentReference.trim()||"Подписано владельцем",purpose:protocol.procedureName||"Операция и анестезия"})),"Согласие отмечено")}>Согласие получено</Button></div>}
        <div className="mt-3 flex flex-wrap gap-2">{protocol.team.map((member)=><span key={member.id} className="rounded-full border px-2 py-1 text-xs">{roleLabels[member.role]} · {member.name}</span>)}</div>
        {draft && canManage && <div className="mt-3 grid gap-2 sm:grid-cols-[180px_minmax(0,1fr)_auto]"><Select value={teamRole} onValueChange={(v)=>v&&setTeamRole(v)}><SelectTrigger className="w-full"><SelectValue>{roleLabels[teamRole]}</SelectValue></SelectTrigger><SelectContent>{Object.entries(roleLabels).map(([value,label])=><SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select><Select value={teamMemberId} onValueChange={(v)=>v&&setTeamMemberId(v)}><SelectTrigger className="w-full"><SelectValue>{staff.find((x)=>String(x.id)===teamMemberId)?.name}</SelectValue></SelectTrigger><SelectContent>{staff.map((member)=><SelectItem key={member.id} value={String(member.id)}>{member.name}</SelectItem>)}</SelectContent></Select><Button variant="outline" disabled={saving || !teamMemberId} onClick={()=>void run(()=>api(`/api/surgery-protocols/${protocol.id}/team`,json({role:teamRole,membershipId:Number(teamMemberId)})),"Сотрудник добавлен") }><Plus />Добавить</Button></div>}
        {draft && canManage && <div className="mt-3 flex justify-end"><Button disabled={saving} onClick={()=>void run(()=>api(`/api/surgery-protocols/${protocol.id}/start`,json({})),"Операция начата")}>Начать операцию</Button></div>}
      </Section>

      {(active || protocol.medications.length > 0) && <Section icon={<Activity />} title="Препараты, мониторинг и события">
        {protocol.medications.map((item)=><p key={item.id} className="rounded-md bg-muted/40 px-3 py-2 text-sm"><b>{item.drugName}</b> · {item.dose} {item.doseUnit} · {item.route}</p>)}
        {active && canManage && <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-5"><Input value={drugName} onChange={(e)=>setDrugName(e.target.value)} placeholder="Препарат" /><Input type="number" min="0.000001" step="any" value={dose} onChange={(e)=>setDose(e.target.value)} placeholder="Доза" /><Input value={doseUnit} onChange={(e)=>setDoseUnit(e.target.value)} placeholder="Единица" /><Input value={route} onChange={(e)=>setRoute(e.target.value)} placeholder="Путь" /><Input type="datetime-local" value={medicationAt} onChange={(e)=>setMedicationAt(e.target.value)} /><div className="flex justify-end lg:col-span-5"><Button variant="outline" disabled={saving || !drugName.trim() || !Number.isFinite(Number(dose)) || Number(dose) <= 0} onClick={()=>void run(async ()=>{await api(`/api/surgery-protocols/${protocol.id}/medications`,json({drugName:drugName.trim(),dose:Number(dose),doseUnit,route,administeredAt:medicationAt}));setDrugName("");setDose("");},"Введение препарата зафиксировано")}>Добавить препарат</Button></div></div>}
        <div className="mt-4 space-y-1">{protocol.monitoring.map((item)=><p key={item.id} className="text-xs text-muted-foreground">{new Date(item.observedAt).toLocaleString("ru-RU")} · ЧСС {item.heartRate ?? "—"} · ЧДД {item.respiratoryRate ?? "—"} · T {item.temperature ?? "—"} · SpO₂ {item.spo2 ?? "—"} · АД {item.systolicPressure ?? "—"}/{item.diastolicPressure ?? "—"}{item.note ? ` · ${item.note}` : ""}</p>)}</div>
        {(active || recovery) && canManage && <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4"><Input type="datetime-local" value={monitorAt} onChange={(e)=>setMonitorAt(e.target.value)} /><Input type="number" min="0" value={heartRate} onChange={(e)=>setHeartRate(e.target.value)} placeholder="ЧСС" /><Input type="number" min="0" value={respiratoryRate} onChange={(e)=>setRespiratoryRate(e.target.value)} placeholder="ЧДД" /><Input type="number" min="0" step="0.1" value={temperature} onChange={(e)=>setTemperature(e.target.value)} placeholder="Температура" /><Input type="number" min="0" max="100" value={spo2} onChange={(e)=>setSpo2(e.target.value)} placeholder="SpO₂" /><Input value={pressure} onChange={(e)=>setPressure(e.target.value)} placeholder="АД 120/80" /><Input className="lg:col-span-2" value={monitorNote} onChange={(e)=>setMonitorNote(e.target.value)} placeholder="Наблюдение" /><div className="flex justify-end lg:col-span-4"><Button variant="outline" disabled={saving || (!heartRate && !respiratoryRate && !temperature && !spo2 && !pressure.trim() && !monitorNote.trim())} onClick={()=>{const spo2Num=spo2?Number(spo2):null;if(spo2Num!==null&&(!Number.isFinite(spo2Num)||spo2Num<0||spo2Num>100)){toast.error("SpO₂ должен быть в диапазоне 0–100%");return;}const bpParts=pressure.trim()?pressure.split("/").map((v)=>v.trim()):[];const systolicPressure=bpParts[0]?Number(bpParts[0]):null;const diastolicPressure=bpParts[1]?Number(bpParts[1]):null;void run(async ()=>{await api(`/api/surgery-protocols/${protocol.id}/monitoring`,json({observedAt:monitorAt,heartRate:heartRate?Number(heartRate):null,respiratoryRate:respiratoryRate?Number(respiratoryRate):null,temperature:temperature?Number(temperature):null,spo2:spo2Num,systolicPressure:systolicPressure!==null&&Number.isFinite(systolicPressure)&&systolicPressure>0?systolicPressure:null,diastolicPressure:diastolicPressure!==null&&Number.isFinite(diastolicPressure)&&diastolicPressure>0?diastolicPressure:null,note:monitorNote.trim()}));setHeartRate("");setRespiratoryRate("");setTemperature("");setSpo2("");setPressure("");setMonitorNote("");},"Наблюдение сохранено");}}>Зафиксировать мониторинг</Button></div></div>}
        {protocol.events.map((event)=><p key={event.id} className="mt-2 rounded-md border px-3 py-2 text-sm"><b>{eventLabels[event.eventType]}</b> · {event.description} · {({info:"Обычное",warning:"Важное",critical:"Критическое"} as Record<string,string>)[event.severity] || event.severity}</p>)}
        {(active || recovery) && canManage && <div className="mt-3 grid gap-2 sm:grid-cols-[180px_160px_minmax(0,1fr)_auto]"><Select value={eventType} onValueChange={(v)=>v&&setEventType(v)}><SelectTrigger className="w-full"><SelectValue>{eventLabels[eventType]}</SelectValue></SelectTrigger><SelectContent>{Object.entries(eventLabels).map(([value,label])=><SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select><Select value={eventSeverity} onValueChange={(v)=>v&&setEventSeverity(v)}><SelectTrigger className="w-full"><SelectValue>{({info:"Обычное",warning:"Важное",critical:"Критическое"} as Record<string,string>)[eventSeverity] || eventSeverity}</SelectValue></SelectTrigger><SelectContent><SelectItem value="info">Обычное</SelectItem><SelectItem value="warning">Важное</SelectItem><SelectItem value="critical">Критическое</SelectItem></SelectContent></Select><Input value={eventDescription} onChange={(e)=>setEventDescription(e.target.value)} placeholder="Описание события" /><Button variant="outline" disabled={saving || !eventDescription.trim()} onClick={()=>void run(async ()=>{await api(`/api/surgery-protocols/${protocol.id}/events`,json({eventType,severity:eventSeverity,description:eventDescription.trim()}));setEventDescription("");},"Событие зафиксировано")}>Добавить</Button></div>}
      </Section>}

      {(active || protocol.materials.length > 0) && <Section icon={<Package />} title="Импланты и материалы">
        {protocol.materials.map((item)=><p key={item.id} className="rounded-md bg-muted/40 px-3 py-2 text-sm"><b>{item.itemName}</b> · {item.quantity} {item.unit} · партия {item.batchNumber || "без номера"}{item.serialNumber ? ` · серийный № ${item.serialNumber}` : ""}{item.implantIdentifier ? ` · имплант ${item.implantIdentifier}` : ""}</p>)}
        {active && canManageMaterials && <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4"><Select value={materialItemId} onValueChange={(v)=>v&&setMaterialItemId(v)}><SelectTrigger className="w-full"><SelectValue>{materialOptions.items.find((x)=>x.id===materialItemId)?.name}</SelectValue></SelectTrigger><SelectContent>{materialOptions.items.map((item)=><SelectItem key={item.id} value={item.id}>{item.name} · {item.unit}</SelectItem>)}</SelectContent></Select><Select value={warehouseId} onValueChange={(v)=>v&&setWarehouseId(v)}><SelectTrigger className="w-full"><SelectValue>{materialOptions.warehouses.find((x)=>x.id===warehouseId)?.name}</SelectValue></SelectTrigger><SelectContent>{materialOptions.warehouses.map((item)=><SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent></Select><Input type="number" min="0.000001" value={materialQuantity} onChange={(e)=>setMaterialQuantity(e.target.value)} placeholder="Количество" /><Input value={implantIdentifier} onChange={(e)=>setImplantIdentifier(e.target.value)} placeholder="ID импланта, если применимо" /><div className="flex justify-end lg:col-span-4"><Button variant="outline" disabled={saving || !materialItemId || !warehouseId} onClick={()=>void run(()=>api(`/api/surgery-protocols/${protocol.id}/materials`,json({itemId:materialItemId,warehouseId,quantity:Number(materialQuantity),implantIdentifier})),"Материал списан по партии")}>Списать материал</Button></div></div>}
        {active && !canManageMaterials && <p className="mt-2 text-xs text-muted-foreground">Списание доступно сотруднику одновременно с правами на хирургический протокол и управление складом.</p>}
      </Section>}

      {(recovery || protocol.recovery.length > 0) && <Section icon={<Activity />} title="Восстановление и выписка">
        {protocol.recovery.map((item)=><p key={item.id} className="rounded-md bg-muted/40 px-3 py-2 text-sm"><b>{item.consciousness}</b> · боль {item.painScore ?? "—"}/10 · T {item.temperature ?? "—"}{item.note ? ` · ${item.note}` : ""}</p>)}
        {recovery && canManage && <div className="mt-3 grid gap-2 sm:grid-cols-2"><Input value={consciousness} onChange={(e)=>setConsciousness(e.target.value)} placeholder="Сознание и рефлексы" /><Input type="number" min="0" max="10" value={painScore} onChange={(e)=>setPainScore(e.target.value)} placeholder="Боль 0–10" /><Input type="number" value={recoveryTemperature} onChange={(e)=>setRecoveryTemperature(e.target.value)} placeholder="Температура" /><Input value={recoveryNote} onChange={(e)=>setRecoveryNote(e.target.value)} placeholder="Наблюдение" /><div className="flex justify-end sm:col-span-2"><Button variant="outline" disabled={saving || !consciousness} onClick={()=>void run(()=>api(`/api/surgery-protocols/${protocol.id}/recovery`,json({consciousness,painScore:Number(painScore),temperature:recoveryTemperature||null,note:recoveryNote})),"Наблюдение восстановления сохранено")}>Добавить наблюдение</Button></div></div>}
        {recovery && canComplete && <div className="mt-4 grid gap-2"><div className="flex items-center justify-between gap-2"><span className="text-xs font-medium text-muted-foreground">Осложнения</span><button type="button" onClick={()=>setComplicationsSummary("Осложнений не отмечено")} className="text-xs font-medium text-[#0F766E] hover:underline">Осложнений не отмечено</button></div><Textarea value={complicationsSummary} onChange={(e)=>setComplicationsSummary(e.target.value)} placeholder="Опишите осложнения или нажмите «Осложнений не отмечено»" /><Textarea value={dischargePlan} onChange={(e)=>setDischargePlan(e.target.value)} placeholder="План выписки, контроль боли, ограничения и повторный осмотр" /><div className="flex justify-end"><Button disabled={saving || !dischargePlan.trim()} onClick={()=>void run(()=>api(`/api/surgery-protocols/${protocol.id}/complete`,json({complicationsSummary:complicationsSummary.trim()||"Осложнений не отмечено",dischargePlan})),"Хирургический протокол завершён")}>Завершить протокол</Button></div></div>}
      </Section>}

      {active && canManage && <div className="flex justify-end"><Button onClick={()=>void run(()=>api(`/api/surgery-protocols/${protocol.id}/recovery/start`,json({})),"Начато восстановление")}>Перейти к восстановлению</Button></div>}
      {protocol.status === "completed" && <div className="rounded-lg border border-[#CCFBF1] bg-[#F5FAF9] p-3 text-sm text-[#111318]"><b>Протокол завершён.</b><p className="mt-1">Осложнения: {protocol.complicationsSummary}</p><p>План выписки: {protocol.dischargePlan}</p></div>}
      {protocol.status === "cancelled" && <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">Протокол отменён: {protocol.cancellationReason}</div>}
      {draft && canComplete && <div className="flex justify-end"><Button variant="destructive" onClick={()=>setCancelOpen(true)}>Отменить протокол</Button></div>}
    </CardContent>
  </Card>
  <AlertDialog open={cancelOpen} onOpenChange={setCancelOpen}>
    <AlertDialogContent>
      <AlertDialogHeader><AlertDialogTitle>Отменить хирургический протокол?</AlertDialogTitle><AlertDialogDescription>История подготовки сохранится в карточке приёма.</AlertDialogDescription></AlertDialogHeader>
      <div className="space-y-2"><div className="flex flex-wrap gap-1.5">{["Отказ владельца","Перенос операции","Противопоказания"].map((preset)=><button key={preset} type="button" onClick={()=>setCancelReason(preset)} className="rounded-md border border-[#E4E7EC] bg-white px-2.5 py-1 text-xs text-[#525866] hover:bg-[#FAFBFB]">{preset}</button>)}</div><Label className="block">Причина отмены</Label><Textarea value={cancelReason} onChange={(event)=>setCancelReason(event.target.value)} placeholder="Почему операция отменена" /></div>
      <AlertDialogFooter><AlertDialogCancel>Вернуться</AlertDialogCancel><AlertDialogAction disabled={saving} onClick={()=>void run(()=>api(`/api/surgery-protocols/${protocol.id}/cancel`,json({reason:cancelReason.trim()||"Отменено врачом"})),"Протокол отменён")}>Подтвердить отмену</AlertDialogAction></AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
  </>;
}

function Field({ label, children, wide = false }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return <div className={wide ? "sm:col-span-2" : ""}><Label className="mb-2 block">{label}</Label>{children}</div>;
}
function Section({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return <section className="rounded-xl border p-3"><h3 className="mb-3 flex items-center gap-2 font-medium">{icon}{title}</h3>{children}</section>;
}
