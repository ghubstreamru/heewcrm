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

  return <div className="space-y-4 animate-fade-in">
    <Card className="border-border/80 shadow-xs rounded">
      <CardHeader className="pb-3 border-b border-border/60">
        <CardTitle className="text-xs font-bold uppercase tracking-wider flex items-center gap-2 text-foreground">
          <KeyRound className="size-3.5 text-primary" />
          Провайдеры и ключи платформы
        </CardTitle>
        <CardDescription className="text-xs">
          Credential шифруется на сервере. Клиники не видят endpoint, key hint, ciphertext или закупочную цену.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 p-3.5">
        <div className="grid gap-2 sm:grid-cols-5">
          <Input aria-label="Название провайдера" placeholder="Название" value={provider.name} onChange={e=>setProvider({...provider,name:e.target.value})} className="h-8 text-xs rounded bg-background" />
          <Input aria-label="Код провайдера" placeholder="code" value={provider.code} onChange={e=>setProvider({...provider,code:e.target.value})} className="h-8 text-xs rounded bg-background" />
          <select aria-label="Тип провайдера" className="h-8 rounded border border-border/80 bg-background px-2.5 text-xs" value={provider.type} onChange={e=>setProvider({...provider,type:e.target.value})}>{data.catalog.providerTypes.map(x=><option key={x.type} value={x.type}>{x.label}</option>)}</select>
          <Input aria-label="API key" type="password" autoComplete="new-password" placeholder="API key" value={provider.apiKey} onChange={e=>setProvider({...provider,apiKey:e.target.value})} className="h-8 text-xs rounded bg-background" />
          <Button disabled={busy||!provider.name||!provider.code||!provider.apiKey} onClick={()=>void run(async()=>{await request("/api/admin/ai/providers",json("POST",provider));setProvider({name:"",code:"",type:"openai",baseUrl:"",apiKey:""});await load();toast.success("Провайдер сохранён")})} className="h-8 text-xs font-semibold rounded"><Plus className="size-3" />Добавить</Button>
        </div>
        <div className="space-y-1.5 pt-1">
          {data.providers.map(x=><div key={x.id} className="flex items-center justify-between rounded border border-border/60 p-2.5 text-xs bg-muted/20"><span><b className="text-foreground">{x.name}</b> · <span className="text-muted-foreground">{x.type}</span></span><span className={`font-mono text-[11px] font-bold ${x.hasCredential?"text-emerald-600 dark:text-emerald-400":"text-destructive"}`}>{x.hasCredential?`Ключ ${x.keyHint}`:"Нет ключа"}</span></div>)}
        </div>
      </CardContent>
    </Card>

    <Card className="border-border/80 shadow-xs rounded">
      <CardHeader className="pb-3 border-b border-border/60">
        <CardTitle className="text-xs font-bold uppercase tracking-wider text-foreground">{editingId?"Редактирование модели":"Публикация моделей и тарификация"}</CardTitle>
        <CardDescription className="text-xs">Цены задаются в micro-USD за 1 млн токенов. Каждое изменение создаёт новую версию цены; multiplier 12500 означает наценку 25%.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 p-3.5">
        <div className="grid gap-2.5 sm:grid-cols-4">
          <div className="space-y-1"><Label className="text-[10px] font-bold uppercase text-muted-foreground">Провайдер</Label><select className="h-8 w-full rounded border border-border/80 bg-background px-2.5 text-xs" value={model.providerId} onChange={e=>setModel({...model,providerId:e.target.value})}><option value="">Выберите</option>{data.providers.filter(x=>x.hasCredential).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
          <div className="space-y-1"><Label className="text-[10px] font-bold uppercase text-muted-foreground">Название</Label><Input value={model.name} onChange={e=>setModel({...model,name:e.target.value})} className="h-8 text-xs rounded bg-background" /></div>
          <div className="space-y-1"><Label className="text-[10px] font-bold uppercase text-muted-foreground">Код</Label><Input value={model.code} onChange={e=>setModel({...model,code:e.target.value})} className="h-8 text-xs rounded bg-background" /></div>
          <div className="space-y-1"><Label className="text-[10px] font-bold uppercase text-muted-foreground">Provider model ID</Label><Input value={model.modelId} onChange={e=>setModel({...model,modelId:e.target.value})} className="h-8 text-xs rounded bg-background" /></div>
          <div className="space-y-1"><Label className="text-[10px] font-bold uppercase text-muted-foreground">Input micro-USD</Label><Input type="number" value={model.inputPrice} onChange={e=>setModel({...model,inputPrice:Number(e.target.value)})} className="h-8 text-xs rounded bg-background" /></div>
          <div className="space-y-1"><Label className="text-[10px] font-bold uppercase text-muted-foreground">Output micro-USD</Label><Input type="number" value={model.outputPrice} onChange={e=>setModel({...model,outputPrice:Number(e.target.value)})} className="h-8 text-xs rounded bg-background" /></div>
          <div className="space-y-1"><Label className="text-[10px] font-bold uppercase text-muted-foreground">Multiplier, bps</Label><Input type="number" value={model.creditMultiplierBps} onChange={e=>setModel({...model,creditMultiplierBps:Number(e.target.value)})} className="h-8 text-xs rounded bg-background" /></div>
          <div className="flex gap-2 self-end">
            <Button className="flex-1 h-8 text-xs font-semibold rounded" disabled={busy||!model.providerId||!model.name||!model.code||!model.modelId} onClick={()=>void saveModel()}>{editingId?"Сохранить":"Опубликовать"}</Button>
            {editingId&&<Button variant="outline" className="h-8 text-xs rounded" disabled={busy} onClick={resetModel}>Отмена</Button>}
          </div>
        </div>
        {data.models.length>0&&<div className="space-y-1.5 pt-2 border-t border-border/60">
          <div className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider px-0.5">Существующие модели ({data.models.length})</div>
          <div className="space-y-1">
            {data.models.map(m=><div key={m.id} className={`flex items-center justify-between rounded border border-border/60 p-2.5 text-xs transition-colors ${m.status==="deactivated"?"opacity-50 bg-muted/10":"bg-muted/20 hover:bg-muted/40"}`}>
              <div className="flex-1 min-w-0 flex items-center gap-2 flex-wrap">
                <b className="truncate text-foreground">{m.name}</b>
                <code className="text-[10px] bg-muted px-1.5 py-0.5 rounded text-muted-foreground font-mono">{m.code}</code>
                <span className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded ${m.status==="published"?"bg-emerald-500/10 text-emerald-600 border border-emerald-500/20":m.status==="draft"?"bg-amber-500/10 text-amber-600 border border-amber-500/20":"bg-muted text-muted-foreground"}`}>{m.status}</span>
                <span className="text-[11px] text-muted-foreground font-mono">in {m.inputPrice} / out {m.outputPrice} · {m.creditMultiplierBps} bps</span>
              </div>
              {m.status!=="deactivated"&&<div className="flex gap-1 shrink-0 ml-2">
                <Button variant="ghost" size="icon" className="h-7 w-7 rounded text-muted-foreground hover:text-foreground" title="Редактировать" disabled={busy} onClick={()=>startEdit(m)}><Pencil className="size-3.5"/></Button>
                <Button variant="ghost" size="icon" className="h-7 w-7 rounded text-destructive hover:text-destructive hover:bg-destructive/10" title="Деактивировать" disabled={busy} onClick={()=>setDeleteTarget(m)}><Trash2 className="size-3.5"/></Button>
              </div>}
            </div>)}
          </div>
        </div>}
      </CardContent>
    </Card>

    <div className="p-3 rounded border border-emerald-500/30 bg-emerald-500/10 text-emerald-950 dark:text-emerald-200 text-xs flex items-center gap-2.5">
      <ShieldCheck className="size-4 shrink-0 text-emerald-600" />
      <p className="leading-snug">Для production обязателен HEEW_AI_ENCRYPTION_KEY. Ротация ключей провайдера не меняет model offers и tenant-настройки.</p>
    </div>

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