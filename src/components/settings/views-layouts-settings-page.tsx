import { useCallback, useEffect, useMemo, useState } from "react";
import { Columns3, CopyPlus, Loader2, Monitor, Plus, Save, Send, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { RecordLayoutPreview, type LayoutDefinition, type LayoutWidgetDefinition } from "@/components/metadata/record-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LAYOUT_SCOPE_LABELS, LIFECYCLE_STATUS_LABELS, OBJECT_LABELS, metadataLabel } from "@/lib/metadata-labels";
import { cn } from "@/lib/utils";

interface ObjectSchema { object: { id: string; code: string; singularLabel: string; pluralLabel: string }; fields: Array<{ code: string; label: string }> }
interface LayoutTargets { roles: Array<{ id: number; name: string; code: string }>; branches: Array<{ id: number; name: string }> }

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", headers: { "Content-Type": "application/json", ...options?.headers }, ...options });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || "Не удалось выполнить запрос");
  return body;
}

export function ViewsLayoutsSettingsPage() {
  const [objectCode, setObjectCode] = useState("client");
  const [schema, setSchema] = useState<ObjectSchema | null>(null);
  const [items, setItems] = useState<LayoutDefinition[]>([]);
  const [targets, setTargets] = useState<LayoutTargets>({ roles: [], branches: [] });
  const [selectedId, setSelectedId] = useState("");
  const [draft, setDraft] = useState<LayoutDefinition | null>(null);
  const [preview, setPreview] = useState<"desktop" | "mobile">("desktop");
  const [loading, setLoading] = useState(true); const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const nextSchema = await api<ObjectSchema>(`/api/metadata/schema/${objectCode}`);
      const [result, nextTargets] = await Promise.all([
        api<{ items: LayoutDefinition[] }>(`/api/metadata/layouts?objectId=${nextSchema.object.id}`),
        api<LayoutTargets>("/api/metadata/layout-targets"),
      ]);
      setSchema(nextSchema); setItems(result.items); setTargets(nextTargets);
      setSelectedId((current) => result.items.some((item) => item.id === current) ? current : result.items[0]?.id || "");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Не удалось загрузить макеты"); }
    finally { setLoading(false); }
  }, [objectCode]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { const selected = items.find((item) => item.id === selectedId); setDraft(selected ? structuredClone(selected) : null); }, [items, selectedId]);

  const editable = Boolean(draft && !draft.isSystem && draft.status === "draft");
  const createDraft = async () => {
    if (!schema) return;
    const source = items.find((item) => item.status === "published") || items[0];
    const tabs = source?.tabs.map((tab) => ({ code: tab.code, label: tab.label, widgets: tab.widgets.map((widget) => ({ code: widget.code, type: widget.type, title: widget.title, fieldCodes: widget.fieldCodes, settings: widget.settings })) })) || [{ code: "overview", label: "Обзор", widgets: [{ code: objectCode === "pet" ? "clinical_header" : "identity", type: objectCode === "pet" ? "clinical_header" : "fields", title: "Основная информация", fieldCodes: schema.fields.slice(0, 6).map((field) => field.code), settings: {} }, ...(objectCode === "pet" ? [{ code: "medical_timeline", type: "timeline", title: "Медицинская история", fieldCodes: [], settings: {} }] : [])] }];
    setSaving(true);
    try {
      const result = await api<{ layout: LayoutDefinition }>("/api/metadata/layouts", { method: "POST", body: JSON.stringify({ objectId: schema.object.id, name: `Новый макет: ${schema.object.singularLabel}`, scope: "global", position: items.length, tabs, reason: "Создание черновика макета в builder" }) });
      await load(); setSelectedId(result.layout.id); toast.success("Черновик макета создан");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Не удалось создать макет"); }
    finally { setSaving(false); }
  };
  const updateTab = (tabCode: string, patch: { label?: string; widgets?: LayoutWidgetDefinition[] }) => setDraft((current) => current ? { ...current, tabs: current.tabs.map((tab) => tab.code === tabCode ? { ...tab, ...patch } : tab) } : current);
  const save = async () => {
    if (!draft) return false; setSaving(true);
    try {
      await api(`/api/metadata/layouts/${draft.id}`, { method: "PUT", body: JSON.stringify({ name: draft.name, scope: draft.scope, roleId: draft.roleId, branchId: draft.branchId, position: draft.position, tabs: draft.tabs, reason: "Сохранение макета из builder" }) });
      await load(); toast.success("Макет сохранён"); return true;
    } catch (error) { toast.error(error instanceof Error ? error.message : "Не удалось сохранить макет"); return false; }
    finally { setSaving(false); }
  };
  const publish = async () => {
    if (!draft) return; setSaving(true);
    try { if (!await save()) return; await api(`/api/metadata/layouts/${draft.id}/status`, { method: "PUT", body: JSON.stringify({ status: "published", confirm: true, reason: "Публикация проверенного макета" }) }); await load(); toast.success("Макет опубликован"); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Не удалось опубликовать макет"); }
    finally { setSaving(false); }
  };
  const fieldOptions = useMemo(() => schema?.fields || [], [schema]);
  const fieldLabels = useMemo(() => Object.fromEntries(fieldOptions.map((field) => [field.code, field.label])), [fieldOptions]);

  return <div className="min-w-0 space-y-5">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h1 className="text-xl font-semibold">Представления и макеты</h1><p className="mt-1 text-sm text-muted-foreground">Серверная конфигурация списков и карточек с предварительным просмотром перед публикацией.</p></div><Button onClick={createDraft} disabled={saving || loading}><CopyPlus />Новый макет</Button></div>
    <div className="grid gap-4 xl:grid-cols-[260px_minmax(0,1fr)]">
      <aside className="space-y-3 rounded-xl border bg-card p-3"><Select value={objectCode} onValueChange={(value) => { setObjectCode(value || "client"); setSelectedId(""); }}><SelectTrigger><SelectValue>{metadataLabel(OBJECT_LABELS, objectCode)}</SelectValue></SelectTrigger><SelectContent><SelectItem value="client">Клиенты</SelectItem><SelectItem value="pet">Питомцы</SelectItem></SelectContent></Select>{loading ? <div className="flex items-center p-3 text-sm text-muted-foreground"><Loader2 className="mr-2 size-4 animate-spin" />Загрузка…</div> : items.map((item) => <button key={item.id} type="button" onClick={() => setSelectedId(item.id)} className={cn("w-full rounded-lg border p-3 text-left", selectedId === item.id ? "border-foreground bg-muted/50" : "hover:bg-muted/30")}><div className="text-sm font-medium">{item.name}</div><div className="mt-1 text-xs text-muted-foreground">{metadataLabel(LIFECYCLE_STATUS_LABELS, item.status)} · {metadataLabel(LAYOUT_SCOPE_LABELS, item.scope)}{item.isSystem ? " · системный" : ""}</div></button>)}</aside>
      {!draft ? <div className="flex min-h-80 items-center justify-center rounded-xl border bg-card text-sm text-muted-foreground">Выберите или создайте макет</div> : <main className="space-y-4">
        <section className="rounded-xl border bg-card p-4"><div className="grid gap-3 md:grid-cols-3"><div><Label>Название</Label><Input className="mt-1.5" value={draft.name} disabled={!editable} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></div><div><Label>Область</Label><Select disabled={!editable} value={draft.scope} onValueChange={(value) => setDraft({ ...draft, scope: (value || "global") as LayoutDefinition["scope"], roleId: null, branchId: null })}><SelectTrigger className="mt-1.5"><SelectValue>{metadataLabel(LAYOUT_SCOPE_LABELS, draft.scope)}</SelectValue></SelectTrigger><SelectContent><SelectItem value="global">Вся клиника</SelectItem><SelectItem value="role">Роль</SelectItem><SelectItem value="branch">Филиал</SelectItem><SelectItem value="role_branch">Роль + филиал</SelectItem></SelectContent></Select></div><div className="grid grid-cols-2 gap-2">{draft.scope.includes("role") && <div><Label>Роль</Label><Select disabled={!editable} value={draft.roleId ? String(draft.roleId) : "none"} onValueChange={(value) => setDraft({ ...draft, roleId: value === "none" ? null : Number(value) })}><SelectTrigger className="mt-1.5"><SelectValue>{targets.roles.find((role) => role.id === draft.roleId)?.name || "Не выбрана"}</SelectValue></SelectTrigger><SelectContent><SelectItem value="none">Не выбрана</SelectItem>{targets.roles.map((role) => <SelectItem key={role.id} value={String(role.id)}>{role.name}</SelectItem>)}</SelectContent></Select></div>}{draft.scope.includes("branch") && <div><Label>Филиал</Label><Select disabled={!editable} value={draft.branchId ? String(draft.branchId) : "none"} onValueChange={(value) => setDraft({ ...draft, branchId: value === "none" ? null : Number(value) })}><SelectTrigger className="mt-1.5"><SelectValue>{targets.branches.find((branch) => branch.id === draft.branchId)?.name || "Не выбран"}</SelectValue></SelectTrigger><SelectContent><SelectItem value="none">Не выбран</SelectItem>{targets.branches.map((branch) => <SelectItem key={branch.id} value={String(branch.id)}>{branch.name}</SelectItem>)}</SelectContent></Select></div>}</div></div></section>
        {draft.tabs.map((tab) => <section key={tab.code} className="rounded-xl border bg-card p-4"><div className="flex items-center gap-2"><Columns3 className="size-4" /><Input value={tab.label} disabled={!editable} onChange={(event) => updateTab(tab.code, { label: event.target.value })} /></div><div className="mt-3 grid gap-2 md:grid-cols-2">{tab.widgets.map((widget) => <div key={widget.code} className="rounded-lg border p-3"><div className="flex items-center justify-between"><b className="text-sm">{widget.title}</b>{widget.isProtected && <span className="text-[10px] text-muted-foreground">Защищён</span>}</div><Select disabled={!editable || widget.isProtected} value={widget.fieldCodes[0] || "none"} onValueChange={(value) => updateTab(tab.code, { widgets: tab.widgets.map((item) => item.code === widget.code ? { ...item, fieldCodes: value === "none" ? [] : [String(value)] } : item) })}><SelectTrigger className="mt-2"><SelectValue>{widget.fieldCodes[0] ? fieldLabels[widget.fieldCodes[0]] || "Поле недоступно" : "Без поля"}</SelectValue></SelectTrigger><SelectContent><SelectItem value="none">Без поля</SelectItem>{fieldOptions.map((field) => <SelectItem key={field.code} value={field.code}>{field.label}</SelectItem>)}</SelectContent></Select></div>)}</div>{editable && <Button className="mt-3" size="sm" variant="outline" onClick={() => updateTab(tab.code, { widgets: [...tab.widgets, { id: `new-${Date.now()}`, code: `fields_${Date.now()}`, type: "fields", title: "Новый блок полей", fieldCodes: fieldOptions[0] ? [fieldOptions[0].code] : [], settings: {}, position: tab.widgets.length, isProtected: false }] })}><Plus />Добавить блок</Button>}</section>)}
        <section className="overflow-hidden rounded-xl border bg-muted/20"><div className="flex items-center justify-between border-b bg-card p-3"><b className="text-sm">Предпросмотр</b><div className="flex rounded-lg bg-muted p-0.5"><Button size="icon-sm" variant={preview === "desktop" ? "secondary" : "ghost"} onClick={() => setPreview("desktop")} aria-label="Предпросмотр на компьютере"><Monitor /></Button><Button size="icon-sm" variant={preview === "mobile" ? "secondary" : "ghost"} onClick={() => setPreview("mobile")} aria-label="Предпросмотр на телефоне"><Smartphone /></Button></div></div><RecordLayoutPreview layout={draft} compact={preview === "mobile"} fieldLabels={fieldLabels} /></section>
        {editable && <div className="flex justify-end gap-2"><Button variant="outline" onClick={save} disabled={saving}><Save />Сохранить</Button><Button onClick={publish} disabled={saving}><Send />Сохранить и опубликовать</Button></div>}
      </main>}
    </div>
  </div>;
}
