import { useEffect, useState } from "react";
import { KeyRound, Loader2, Pencil, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Provider={id:string;name:string;code:string;type:string;hasCredential:boolean;keyHint:string|null};
type Model={id:string;name:string;code:string;providerId:string;modelId:string;status:string;inputPrice:number;outputPrice:number;creditMultiplierBps:number};
type Catalog={providers:Provider[];models:Model[];catalog:{providerTypes:{type:string;label:string}[];dataClasses:string[];capabilities:string[]}};

const request=async<T,>(url:string,options?:RequestInit):Promise<T>=>{const r=await fetch(url,{credentials:"same-origin",...options});const p=await r.json().catch(()=>({}));if(!r.ok)throw new Error(p.error||"Операция не выполнена");return p};const json=(method:string,body:any)=>({method,headers:{"content-type":"application/json"},body:JSON.stringify(body)});

const EMPTY_MODEL={providerId:"",name:"",code:"",modelId:"",inputPrice:0,outputPrice:0,creditMultiplierBps:12500};

export function AiPlatformSettings(){
  const[data,setData]=useState<Catalog|null>(null);
  const[busy,setBusy]=useState(false);
  const[provider,setProvider]=useState({name:"",code:"",type:"openai",baseUrl:"",apiKey:""});
  const[model,setModel]=useState({...EMPTY_MODEL,status:"published"});
  const[editingId,setEditingId]=useState<string|null>(null);
  const[deleteTarget,setDeleteTarget]=useState<Model|null>(null);

  const load=async()=>setData(await request("/api/admin/ai/catalog"));
  useEffect(()=>{void load().catch(e=>toast.error(e.message))},[]);

  const run=async(fn:()=>Promise<void>)=>{setBusy(true);try{await fn()}catch(e){toast.error(e instanceof Error?e.message:"Ошибка")}finally{setBusy(false)}};

  const resetModel=()=>{setEditingId(null);setModel({...EMPTY_MODEL,status:"published"})};

  const startEdit=(m:Model)=>{setEditingId(m.id);setModel({providerId:m.providerId,name:m.name,code:m.code,modelId:m.modelId,inputPrice:m.inputPrice,outputPrice:m.outputPrice,creditMultiplierBps:m.creditMultiplierBps,status:m.status});window.scrollTo({top:0,behavior:"smooth"})};

  const saveModel=()=>run(async()=>{
    if(editingId){await request(`/api/admin/ai/models/${editingId}`,json("PATCH",{...model,capabilities:["text","structured_output","tools"],dataClasses:["general","operational","personal","medical","financial"]}))}
    else{await request("/api/admin/ai/models",json("POST",{...model,capabilities:["text","structured_output","tools"],dataClasses:["general","operational","personal","medical","financial"],qualityTier:"balanced",speedTier:"balanced",status:"published"}))}
    resetModel();await load();toast.success(editingId?"Модель обновлена":"Модель опубликована")});

  const deactivateModel=()=>run(async()=>{
    if(!deleteTarget)return;
    const r=await request<{model:any}>(`/api/admin/ai/models/${deleteTarget.id}`,json("DELETE",{}));
    const reassigned=r.model?.reassignedTenants?.length;
    setDeleteTarget(null);resetModel();await load();
    toast.success(`Модель ${deleteTarget.name} деактивирована${reassigned?` (${reassigned} тенант(ов) переключено)`:""}`);
  });

  if(!data)return <div className="flex min-h-48 items-center justify-center"><Loader2 className="animate-spin"/></div>;

  return <div className="space-y-6">
    <Card>
      <CardHeader><CardTitle className="flex gap-2"><KeyRound/>Провайдеры и ключи платформы</CardTitle><CardDescription>Credential шифруется на сервере. Клиники не видят endpoint, key hint, ciphertext или закупочную цену.</CardDescription></CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 md:grid-cols-5">
          <Input aria-label="Название провайдера" placeholder="Название" value={provider.name} onChange={e=>setProvider({...provider,name:e.target.value})}/>
          <Input aria-label="Код провайдера" placeholder="code" value={provider.code} onChange={e=>setProvider({...provider,code:e.target.value})}/>
          <select aria-label="Тип провайдера" className="h-9 rounded-md border bg-background px-3 text-sm" value={provider.type} onChange={e=>setProvider({...provider,type:e.target.value})}>{data.catalog.providerTypes.map(x=><option key={x.type} value={x.type}>{x.label}</option>)}</select>
          <Input aria-label="API key" type="password" autoComplete="new-password" placeholder="API key" value={provider.apiKey} onChange={e=>setProvider({...provider,apiKey:e.target.value})}/>
          <Button disabled={busy||!provider.name||!provider.code||!provider.apiKey} onClick={()=>void run(async()=>{await request("/api/admin/ai/providers",json("POST",provider));setProvider({name:"",code:"",type:"openai",baseUrl:"",apiKey:""});await load();toast.success("Провайдер сохранён")})}><Plus/>Добавить</Button>
        </div>
        {data.providers.map(x=><div key={x.id} className="flex items-center justify-between rounded-lg border p-3 text-sm"><span><b>{x.name}</b> · {x.type}</span><span className={x.hasCredential?"text-emerald-700":"text-destructive"}>{x.hasCredential?`Ключ ${x.keyHint}`:"Нет ключа"}</span></div>)}
      </CardContent>
    </Card>

    <Card>
      <CardHeader><CardTitle>{editingId?"Редактирование модели":"Публикация моделей и тарификация"}</CardTitle><CardDescription>Цены задаются в micro-USD за 1 млн токенов. Каждое изменение создаёт новую версию цены; multiplier 12500 означает наценку 25%.</CardDescription></CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 md:grid-cols-4">
          <div className="space-y-1"><Label>Провайдер</Label><select className="h-9 w-full rounded-md border bg-background px-3 text-sm" value={model.providerId} onChange={e=>setModel({...model,providerId:e.target.value})}><option value="">Выберите</option>{data.providers.filter(x=>x.hasCredential).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
          <div className="space-y-1"><Label>Название</Label><Input value={model.name} onChange={e=>setModel({...model,name:e.target.value})}/></div>
          <div className="space-y-1"><Label>Код</Label><Input value={model.code} onChange={e=>setModel({...model,code:e.target.value})}/></div>
          <div className="space-y-1"><Label>Provider model ID</Label><Input value={model.modelId} onChange={e=>setModel({...model,modelId:e.target.value})}/></div>
          <div className="space-y-1"><Label>Input micro-USD</Label><Input type="number" value={model.inputPrice} onChange={e=>setModel({...model,inputPrice:Number(e.target.value)})}/></div>
          <div className="space-y-1"><Label>Output micro-USD</Label><Input type="number" value={model.outputPrice} onChange={e=>setModel({...model,outputPrice:Number(e.target.value)})}/></div>
          <div className="space-y-1"><Label>Multiplier, bps</Label><Input type="number" value={model.creditMultiplierBps} onChange={e=>setModel({...model,creditMultiplierBps:Number(e.target.value)})}/></div>
          <div className="flex gap-2 self-end">
            <Button className="flex-1" disabled={busy||!model.providerId||!model.name||!model.code||!model.modelId} onClick={()=>void saveModel()}>{editingId?"Сохранить":"Опубликовать"}</Button>
            {editingId&&<Button variant="outline" disabled={busy} onClick={resetModel}>Отмена</Button>}
          </div>
        </div>
        {data.models.length>0&&<div className="space-y-2 pt-2 border-t">
          <div className="text-xs font-medium text-muted-foreground uppercase tracking-wide px-1">Существующие модели</div>
          {data.models.map(m=><div key={m.id} className={`flex items-center gap-3 rounded-lg border p-3 text-sm ${m.status==="deactivated"?"opacity-50":"hover:bg-muted/50"}`}>
            <div className="flex-1 min-w-0"><b className="truncate">{m.name}</b><span className="ml-2 text-muted-foreground">{m.code}</span><span className={`ml-2 text-xs px-1.5 py-0.5 rounded-full ${m.status==="published"?"bg-emerald-100 text-emerald-800":m.status==="draft"?"bg-amber-100 text-amber-800":"bg-zinc-100 text-zinc-600"}`}>{m.status}</span><div className="text-xs text-muted-foreground mt-0.5">input {m.inputPrice} / output {m.outputPrice} · {m.creditMultiplierBps} bps</div></div>
            {m.status!=="deactivated"&&<div className="flex gap-1 shrink-0">
              <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-foreground" title="Редактировать" disabled={busy} onClick={()=>startEdit(m)}><Pencil className="h-4 w-4"/></Button>
              <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:text-destructive" title="Деактивировать" disabled={busy} onClick={()=>setDeleteTarget(m)}><Trash2 className="h-4 w-4"/></Button>
            </div>}
          </div>)}
        </div>}
      </CardContent>
    </Card>

    <Card className="border-emerald-200 bg-emerald-50/40"><CardContent className="flex gap-3 p-4 text-sm text-emerald-950"><ShieldCheck/><p>Для production обязателен HEEW_AI_ENCRYPTION_KEY. Ротация ключей провайдера не меняет model offers и tenant-настройки.</p></CardContent></Card>

    <AlertDialog open={deleteTarget!==null} onOpenChange={o=>{if(!o)setDeleteTarget(null)}}>
      <AlertDialogContent>
        <AlertDialogHeader><AlertDialogTitle>Деактивировать модель</AlertDialogTitle><AlertDialogDescription>Модель <b>{deleteTarget?.name}</b> будет деактивирована. Тенанты, использующие её как модель по умолчанию, будут переключены на доступную альтернативу или на авто-маршрутизацию. Действие обратимо через повторную публикацию.</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Отмена</AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={busy} onClick={()=>void deactivateModel()}>{busy?"Деактивация…":"Деактивировать"}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>;
}