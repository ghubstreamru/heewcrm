import { useEffect, useMemo, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Archive, ArchiveRestore, Bold, CheckCircle2, Copy, Download, Heading2, History, Italic, List, Plus, Redo2, Save, Trash2, Undo2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { renderPrintDocumentHtml } from '@/lib/print-brand';

interface PrintSettings {
  legalName: string; inn: string; kpp: string; ogrn: string; legalAddress: string; phone: string;
  email: string; website: string; accentColor: string; logoDataUrl: string; headerText: string; footerText: string;
}

type FormType = 'client' | 'agreement' | 'consent' | 'invoice' | 'medical_record' | 'vaccination';
type DocumentFormat = 'html' | 'docx';

interface DocumentTemplate {
  id: number; name: string; formType: FormType; contentHtml: string; format: DocumentFormat; docxTemplateBase64: string;
  isSystem: number; isActive: number; version: number; approvalStatus: 'draft' | 'approved' | 'archived';
  approvedVersion: number | null; approvedAt: string | null; issuedCount: number;
}

interface TemplateVersion { version: number; name: string; formType: FormType; format: DocumentFormat; approvalStatus: string; createdAt: string; }

interface DocumentVariable { key: string; label: string; category: string; hint?: string; }

const emptySettings: PrintSettings = {
  legalName: '', inn: '', kpp: '', ogrn: '', legalAddress: '', phone: '', email: '', website: '',
  accentColor: '#18181b', logoDataUrl: '', headerText: '', footerText: ''
};

const formTypes: Array<[FormType, string]> = [
  ['client', 'Карточка клиента'], ['agreement', 'Договор'], ['consent', 'Согласие'], ['invoice', 'Счет'],
  ['medical_record', 'Медицинская карта'], ['vaccination', 'Вакцинация']
];

const fallbackVariables: DocumentVariable[] = [
  { key: 'document.date', label: 'Дата документа', category: 'Документ', hint: 'Текущая дата' },
  { key: 'clinic.name', label: 'Название клиники', category: 'Клиника' },
  { key: 'clinic.legal_name', label: 'Юридическое название', category: 'Клиника' },
  { key: 'clinic.requisites', label: 'Реквизиты одной строкой', category: 'Клиника', hint: 'Название, ИНН, КПП, ОГРН, адрес' },
  { key: 'clinic.address', label: 'Адрес клиники', category: 'Клиника' },
  { key: 'clinic.phone', label: 'Телефон клиники', category: 'Клиника' },
  { key: 'clinic.email', label: 'Email клиники', category: 'Клиника' },
  { key: 'clinic.website', label: 'Сайт клиники', category: 'Клиника' },
  { key: 'client.id', label: 'Номер клиента', category: 'Клиент' },
  { key: 'client.full_name', label: 'ФИО владельца', category: 'Клиент' },
  { key: 'client.phone', label: 'Телефон владельца', category: 'Клиент' },
  { key: 'client.email', label: 'Email владельца', category: 'Клиент' },
  { key: 'client.address', label: 'Адрес владельца', category: 'Клиент' },
  { key: 'client.passport', label: 'Паспортные данные', category: 'Клиент' },
  { key: 'pet.alias', label: 'Кличка питомца', category: 'Питомец' },
  { key: 'pet.type', label: 'Вид питомца', category: 'Питомец' },
  { key: 'pet.breed', label: 'Порода', category: 'Питомец' },
  { key: 'pet.sex', label: 'Пол', category: 'Питомец' },
  { key: 'pet.birthday', label: 'Дата рождения', category: 'Питомец' },
];

const variableCategories = ['Документ', 'Клиника', 'Клиент', 'Питомец'];

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: 'same-origin', ...options });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || 'Ошибка запроса');
  return payload;
}

function formatLabel(value: DocumentFormat) { return value === 'docx' ? 'DOCX' : 'Визуальный редактор'; }
function typeLabel(value: FormType) { return formTypes.find(([key]) => key === value)?.[1] || value; }

export function PrintTemplatesPage() {
  const [settings, setSettings] = useState<PrintSettings>(emptySettings);
  const [templates, setTemplates] = useState<DocumentTemplate[]>([]);
  const [versions, setVersions] = useState<TemplateVersion[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [formType, setFormType] = useState<FormType>('client');
  const [format, setFormat] = useState<DocumentFormat>('html');
  const [docxTemplateBase64, setDocxTemplateBase64] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editorRevision, setEditorRevision] = useState(0);
  const [variableItems, setVariableItems] = useState<DocumentVariable[]>(fallbackVariables);
  const selected = templates.find((item) => item.id === selectedId) || null;

  const editor = useEditor({
    extensions: [StarterKit.configure({ heading: { levels: [1, 2, 3] } })],
    content: '<p>Выберите шаблон</p>',
    onUpdate: () => setEditorRevision((current) => current + 1),
    editorProps: { attributes: { class: 'tiptap min-h-[500px] p-8 outline-none' } }
  });

  const load = async (preferredId?: number) => {
    const [settingsData, templatesData, variablesData] = await Promise.all([
      api<{ settings: Partial<PrintSettings> }>('/api/print-settings'),
      api<{ items: DocumentTemplate[] }>('/api/document-templates'),
      api<{ items: DocumentVariable[] }>('/api/document-variables').catch(() => null)
    ]);
    setSettings({ ...emptySettings, ...settingsData.settings });
    setTemplates(templatesData.items);
    if (variablesData?.items?.length) setVariableItems(variablesData.items);
    setSelectedId((current) => {
      const target = preferredId ?? current;
      return templatesData.items.some((item) => item.id === target) ? target : templatesData.items.find((item) => item.isActive)?.id || templatesData.items[0]?.id || null;
    });
  };

  useEffect(() => { load().catch((error) => toast.error(error.message)); }, []);
  useEffect(() => {
    if (!selected || !editor) return;
    setName(selected.name); setFormType(selected.formType); setFormat(selected.format || 'html');
    setDocxTemplateBase64(selected.docxTemplateBase64 || '');
    editor.commands.setContent(selected.contentHtml || '<p></p>');
    editor.setEditable(!selected.isSystem && selected.isActive === 1 && selected.format !== 'docx');
    api<{ items: TemplateVersion[] }>(`/api/document-templates/${selected.id}/versions`).then((data) => setVersions(data.items)).catch(() => setVersions([]));
  }, [editor, selectedId, selected]);

  const previewHtml = useMemo(() => {
    void editorRevision;
    const content = editor?.getHTML() || '';
    return renderPrintDocumentHtml({ title: name || 'Предпросмотр', content, branding: settings });
  }, [editor, editorRevision, settings, name]);

  const saveSettings = async () => {
    setSaving(true);
    try { await api('/api/print-settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(settings) }); toast.success('Оформление печати сохранено'); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Ошибка сохранения'); }
    finally { setSaving(false); }
  };

  const saveTemplate = async () => {
    if (!selected || selected.isSystem || !editor) return;
    setSaving(true);
    try {
      await api(`/api/document-templates/${selected.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, formType, format, contentHtml: editor.getHTML(), docxTemplateBase64 }) });
      toast.success('Новая черновая версия сохранена'); await load(selected.id);
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Ошибка сохранения'); }
    finally { setSaving(false); }
  };

  const mutateTemplate = async (action: 'approve' | 'archive' | 'restore') => {
    if (!selected) return;
    try {
      await api(`/api/document-templates/${selected.id}/${action}`, { method: 'POST' });
      toast.success(action === 'approve' ? 'Версия утверждена клиникой' : action === 'archive' ? 'Форма перенесена в архив' : 'Форма восстановлена как черновик');
      await load(selected.id);
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Операция не выполнена'); }
  };

  const deleteTemplate = async () => {
    if (!selected) return;
    try { await api(`/api/document-templates/${selected.id}`, { method: 'DELETE' }); toast.success('Неиспользованная форма удалена'); await load(); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Не удалось удалить форму'); }
  };

  const duplicate = async () => {
    if (!selected) return;
    try { const result = await api<{ id: number }>(`/api/document-templates/${selected.id}/duplicate`, { method: 'POST' }); await load(result.id); setShowArchived(false); toast.success('Создана редактируемая копия'); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Ошибка копирования'); }
  };

  const createTemplate = async () => {
    try {
      const result = await api<{ id: number }>('/api/document-templates', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Новая печатная форма', formType: 'client', format: 'html', contentHtml: '<h1>Новый документ</h1><p>Начните вводить текст…</p>' }) });
      await load(result.id); setShowArchived(false);
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Ошибка создания'); }
  };

  const uploadDocx = async (file?: File) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.docx')) return toast.error('Выберите файл DOCX');
    if (file.size > 6 * 1024 * 1024) return toast.error('DOCX должен быть не больше 6 МБ');
    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
      reader.onerror = () => reject(new Error('Не удалось прочитать DOCX'));
      reader.readAsDataURL(file);
    });
    setDocxTemplateBase64(base64); toast.success('DOCX загружен. Сохраните новую версию.');
  };

  const downloadStarterDocx = async () => {
    try {
      const response = await fetch('/api/document-templates/starter-docx', { credentials: 'same-origin' });
      if (!response.ok) { const payload = await response.json().catch(() => null); throw new Error(payload?.error || 'Не удалось скачать шаблон'); }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'Heew-стартовый-шаблон.docx';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Не удалось скачать шаблон'); }
  };

  const visibleTemplates = templates.filter((item) => Boolean(item.isActive) !== showArchived);
  const canEdit = selected && !selected.isSystem && selected.isActive;

  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-xl font-semibold">Документы и печать</h1><p className="mt-1 text-sm text-muted-foreground">Шаблоны, утвержденные версии, DOCX и фирменное оформление клиники</p></div><Button onClick={createTemplate}><Plus />Новый шаблон</Button></div>
    <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">Базовые договоры и согласия — заготовки. Перед выдачей клиника проверяет текст с юристом и явно утверждает конкретную версию.</div>
    <Tabs defaultValue="templates">
      <TabsList><TabsTrigger value="templates">Шаблоны</TabsTrigger><TabsTrigger value="branding">Оформление клиники</TabsTrigger></TabsList>
      <TabsContent value="templates" className="mt-4">
        <div className="mb-3 flex gap-2"><Button size="sm" variant={!showArchived ? 'default' : 'outline'} onClick={() => setShowArchived(false)}>Действующие</Button><Button size="sm" variant={showArchived ? 'default' : 'outline'} onClick={() => setShowArchived(true)}><Archive />Архив</Button></div>
        <div className="grid gap-4 xl:grid-cols-[270px_minmax(0,1fr)_minmax(350px,0.75fr)]">
          <Card><CardHeader><CardTitle className="text-sm">Формы</CardTitle></CardHeader><CardContent className="space-y-1">{visibleTemplates.length ? visibleTemplates.map((template) => <button key={template.id} onClick={() => setSelectedId(template.id)} className={cn('w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-muted', template.id === selectedId && 'bg-muted')}><span className="block font-medium">{template.name}</span><span className="mt-1 flex flex-wrap gap-1 text-[11px] text-muted-foreground"><span>{typeLabel(template.formType)}</span><span>·</span><span>{formatLabel(template.format)}</span><span>·</span><span>{template.isSystem ? 'Базовый' : template.approvalStatus === 'approved' ? `Утверждена v${template.version}` : template.approvalStatus === 'archived' ? 'Архив' : `Черновик v${template.version}`}</span></span></button>) : <p className="py-8 text-center text-sm text-muted-foreground">Здесь пока пусто</p>}</CardContent></Card>
          <Card><CardHeader className="space-y-3"><div className="flex flex-wrap items-center gap-2"><Input className="min-w-56 flex-1" value={name} onChange={(event) => setName(event.target.value)} disabled={!canEdit} /><Button variant="outline" onClick={duplicate} disabled={!selected}><Copy />Копия</Button><Button onClick={saveTemplate} disabled={saving || !canEdit}><Save />Сохранить версию</Button></div>
            <div className="grid gap-3 sm:grid-cols-2"><div className="space-y-1.5"><Label>Тип формы</Label><Select value={formType} onValueChange={(value) => setFormType(value as FormType)} disabled={!canEdit}><SelectTrigger className="w-full"><SelectValue>{typeLabel(formType)}</SelectValue></SelectTrigger><SelectContent>{formTypes.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select></div><div className="space-y-1.5"><Label>Формат</Label><Select value={format} onValueChange={(value) => setFormat(value as DocumentFormat)} disabled={!canEdit}><SelectTrigger className="w-full"><SelectValue>{formatLabel(format)}</SelectValue></SelectTrigger><SelectContent><SelectItem value="html">Визуальный редактор</SelectItem><SelectItem value="docx">DOCX-шаблон</SelectItem></SelectContent></Select></div></div>
            {format === 'html' ? <><div className="flex flex-wrap gap-1"><Button size="icon-sm" variant="ghost" disabled={!canEdit} onClick={() => editor?.chain().focus().toggleBold().run()}><Bold /></Button><Button size="icon-sm" variant="ghost" disabled={!canEdit} onClick={() => editor?.chain().focus().toggleItalic().run()}><Italic /></Button><Button size="icon-sm" variant="ghost" disabled={!canEdit} onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}><Heading2 /></Button><Button size="icon-sm" variant="ghost" disabled={!canEdit} onClick={() => editor?.chain().focus().toggleBulletList().run()}><List /></Button><Button size="icon-sm" variant="ghost" disabled={!canEdit} onClick={() => editor?.chain().focus().undo().run()}><Undo2 /></Button><Button size="icon-sm" variant="ghost" disabled={!canEdit} onClick={() => editor?.chain().focus().redo().run()}><Redo2 /></Button></div><div className="flex flex-wrap gap-1">{variableCategories.flatMap((category) => {
            const items = variableItems.filter((item) => item.category === category);
            if (!items.length) return [];
            return [
              <span key={category} className="px-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{category}</span>,
              ...items.map((item) => <Button key={item.key} size="xs" variant="outline" disabled={!canEdit} title={item.hint} onClick={() => editor?.chain().focus().insertContent(`{{${item.key}}}`).run()}>{item.label}</Button>)
            ];
          })}</div></> : <div className="rounded-lg border border-dashed p-4"><Label htmlFor="docx-template" className="mb-2 block">Файл шаблона DOCX</Label><Input id="docx-template" type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" disabled={!canEdit} onChange={(event) => uploadDocx(event.target.files?.[0])} /><p className="mt-2 text-xs text-muted-foreground">До 6 МБ. Переменные пишутся как {'{{client.full_name}}'} прямо в Word. {docxTemplateBase64 ? 'Файл загружен.' : ''}</p><Button size="sm" variant="outline" className="mt-3" onClick={downloadStarterDocx}><Download />Скачать стартовый шаблон</Button></div>}
          </CardHeader><CardContent>{format === 'html' ? <div className="overflow-hidden rounded-lg border bg-white"><EditorContent editor={editor} /></div> : <div className="flex min-h-[260px] flex-col items-center justify-center rounded-lg border bg-muted/30 text-center"><Upload className="mb-3 size-8 text-muted-foreground"/><p className="font-medium">DOCX сохраняет оформление Word</p><p className="mt-1 max-w-sm text-sm text-muted-foreground">После подстановки данных пользователь получит новый DOCX. Выданный файл сохраняется неизменяемым снимком.</p></div>}
            {selected?.isSystem ? <p className="mt-2 text-xs text-muted-foreground">Базовый шаблон защищен. Создайте копию, чтобы изменить и утвердить его для клиники.</p> : null}
            {selected && !selected.isSystem ? <div className="mt-4 flex flex-wrap items-center gap-2 border-t pt-4">{selected.isActive ? <><Button variant="outline" onClick={() => mutateTemplate('approve')} disabled={selected.approvalStatus === 'approved'}><CheckCircle2 />{selected.approvalStatus === 'approved' ? 'Утверждено клиникой' : 'Утвердить версию'}</Button><Button variant="outline" onClick={() => mutateTemplate('archive')}><Archive />В архив</Button></> : <Button variant="outline" onClick={() => mutateTemplate('restore')}><ArchiveRestore />Восстановить</Button>}
              <AlertDialog><AlertDialogTrigger render={<Button variant="destructive" disabled={selected.issuedCount > 0}><Trash2 />Удалить</Button>} /><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Удалить форму без возможности восстановления?</AlertDialogTitle><AlertDialogDescription>Удаление разрешено только потому, что по этой форме еще не выдавались документы. Для использованных форм доступен только архив.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Отмена</AlertDialogCancel><AlertDialogAction onClick={deleteTemplate}>Удалить</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
              {selected.issuedCount > 0 ? <span className="text-xs text-muted-foreground">Выдано документов: {selected.issuedCount}; удаление заблокировано</span> : null}</div> : null}
          </CardContent></Card>
          <div className="space-y-4"><Card><CardHeader><CardTitle className="text-sm">{format === 'html' ? 'Предпросмотр A4' : 'Предпросмотр DOCX'}</CardTitle></CardHeader><CardContent>{format === 'html' ? <iframe title="Предпросмотр документа" sandbox="" srcDoc={previewHtml} className="h-[600px] w-full rounded-lg border bg-white" /> : <div className="flex h-56 items-center justify-center rounded-lg border bg-muted/30 text-center text-sm text-muted-foreground">DOCX проверяется после формирования тестового файла.</div>}</CardContent></Card>
            <Card><CardHeader><CardTitle className="flex items-center gap-2 text-sm"><History className="size-4"/>История версий</CardTitle></CardHeader><CardContent className="space-y-2">{versions.length ? versions.map((item) => <div key={item.version} className="flex items-center justify-between rounded-lg border px-3 py-2 text-xs"><span>Версия {item.version} · {formatLabel(item.format)}</span><span className={cn(item.approvalStatus === 'approved' ? 'text-emerald-700' : 'text-muted-foreground')}>{item.approvalStatus === 'approved' ? 'Утверждена' : 'Черновик'}</span></div>) : <p className="text-sm text-muted-foreground">Для базовых форм история начинается после создания копии.</p>}</CardContent></Card></div>
        </div>
      </TabsContent>
      <TabsContent value="branding" className="mt-4"><Card><CardHeader><CardTitle>Фирменное оформление</CardTitle></CardHeader><CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {([['legalName','Юридическое название'],['inn','ИНН'],['kpp','КПП'],['ogrn','ОГРН'],['legalAddress','Юридический адрес'],['phone','Телефон'],['email','Email'],['website','Сайт'],['logoDataUrl','Ссылка на логотип'],['headerText','Текст в шапке']] as Array<[keyof PrintSettings,string]>).map(([key,label]) => <div key={key} className="space-y-1.5"><Label>{label}</Label><Input value={settings[key]} onChange={(event) => setSettings((current) => ({ ...current, [key]: event.target.value }))} /></div>)}
        <div className="space-y-1.5"><Label>Фирменный цвет</Label><Input value={settings.accentColor} onChange={(event) => setSettings((current) => ({ ...current, accentColor: event.target.value }))} placeholder="#18181b" /></div>
        <div className="space-y-1.5 sm:col-span-2 lg:col-span-3"><Label>Подвал документов</Label><Textarea value={settings.footerText} onChange={(event) => setSettings((current) => ({ ...current, footerText: event.target.value }))} /></div>
        <div className="sm:col-span-2 lg:col-span-3"><Button onClick={saveSettings} disabled={saving}><Save />Сохранить оформление</Button></div>
      </CardContent></Card></TabsContent>
    </Tabs>
  </div>;
}
