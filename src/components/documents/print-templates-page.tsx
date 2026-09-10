import React, { useEffect, useMemo, useRef, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Table } from '@tiptap/extension-table';
import { TableRow } from '@tiptap/extension-table-row';
import { TableHeader } from '@tiptap/extension-table-header';
import { TableCell } from '@tiptap/extension-table-cell';
import { TextAlign } from '@tiptap/extension-text-align';
import { Underline } from '@tiptap/extension-underline';
import { Highlight } from '@tiptap/extension-highlight';
import { TextStyle } from '@tiptap/extension-text-style';
import { Color } from '@tiptap/extension-color';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  ArchiveRestore,
  ArrowLeft,
  ArrowRight,
  Bold,
  Check,
  CheckCircle2,
  Columns2,
  Copy,
  Download,
  Eye,
  FileEdit,
  FileText,
  Highlighter,
  History,
  Info,
  Italic,
  List,
  ListOrdered,
  Minus,
  Palette,
  Plus,
  Printer,
  Quote,
  Receipt,
  Redo2,
  Rows2,
  Save,
  Search,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Syringe,
  Table as TableIcon,
  Trash2,
  Underline as UnderlineIcon,
  Undo2,
  Upload,
  User,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { renderPrintDocumentHtml } from '@/lib/print-brand';
import { cn } from '@/lib/utils';

interface PrintSettings {
  legalName: string;
  inn: string;
  kpp: string;
  ogrn: string;
  legalAddress: string;
  phone: string;
  email: string;
  website: string;
  accentColor: string;
  logoDataUrl: string;
  headerText: string;
  footerText: string;
}

type FormType = 'client' | 'agreement' | 'consent' | 'invoice' | 'medical_record' | 'vaccination';
type DocumentFormat = 'html' | 'docx';
type ViewMode = 'editor' | 'preview';

interface DocumentTemplate {
  id: number;
  name: string;
  formType: FormType;
  contentHtml: string;
  format: DocumentFormat;
  docxTemplateBase64: string;
  isSystem: number;
  isActive: number;
  version: number;
  approvalStatus: 'draft' | 'approved' | 'archived';
  approvedVersion: number | null;
  approvedAt: string | null;
  issuedCount: number;
}

interface TemplateVersion {
  version: number;
  name: string;
  formType: FormType;
  format: DocumentFormat;
  approvalStatus: string;
  createdAt: string;
}

interface DocumentVariable {
  key: string;
  label: string;
  category: string;
  hint?: string;
}

const emptySettings: PrintSettings = {
  legalName: '',
  inn: '',
  kpp: '',
  ogrn: '',
  legalAddress: '',
  phone: '',
  email: '',
  website: '',
  accentColor: '#18181b',
  logoDataUrl: '',
  headerText: '',
  footerText: '',
};

const formTypesMeta: Array<{ type: FormType; label: string; groupLabel: string; icon: React.ComponentType<{ className?: string }> }> = [
  { type: 'agreement', label: 'Договор', groupLabel: 'Договоры и стационар', icon: FileText },
  { type: 'consent', label: 'Согласие', groupLabel: 'Информированные согласия', icon: ShieldCheck },
  { type: 'medical_record', label: 'Медицинская карта', groupLabel: 'Медицинские карты и выписки', icon: Stethoscope },
  { type: 'invoice', label: 'Счёт и акт', groupLabel: 'Финансы и счета', icon: Receipt },
  { type: 'vaccination', label: 'Вакцинация', groupLabel: 'Вакцинация и справки', icon: Syringe },
  { type: 'client', label: 'Карточка клиента', groupLabel: 'Регистрационные формы', icon: User },
];

const curatedColors: Array<{ hex: string; label: string }> = [
  { hex: '#18181b', label: 'Графит' },
  { hex: '#1e3a8a', label: 'Сапфир' },
  { hex: '#065f46', label: 'Изумруд' },
  { hex: '#3730a3', label: 'Индиго' },
  { hex: '#0e7490', label: 'Бирюзовый' },
  { hex: '#581c87', label: 'Фиолетовый' },
  { hex: '#881337', label: 'Бордо' },
  { hex: '#334155', label: 'Сланец' },
];

const fallbackVariables: DocumentVariable[] = [
  { key: 'document.date', label: 'Дата документа', category: 'Документ', hint: 'Текущая дата' },
  { key: 'clinic.name', label: 'Название клиники', category: 'Клиника' },
  { key: 'clinic.legal_name', label: 'Юридическое название', category: 'Клиника' },
  { key: 'clinic.requisites', label: 'Реквизиты одной строкой', category: 'Клиника', hint: 'ИНН, КПП, ОГРН, адрес' },
  { key: 'clinic.address', label: 'Адрес клиники', category: 'Клиника' },
  { key: 'clinic.phone', label: 'Телефон клиники', category: 'Клиника' },
  { key: 'clinic.email', label: 'Email клиники', category: 'Клиника' },
  { key: 'clinic.website', label: 'Сайт клиники', category: 'Клиника' },
  { key: 'client.id', label: 'Номер карты клиента', category: 'Клиент' },
  { key: 'client.full_name', label: 'ФИО владельца', category: 'Клиент' },
  { key: 'client.phone', label: 'Телефон владельца', category: 'Клиент' },
  { key: 'client.email', label: 'Email владельца', category: 'Клиент' },
  { key: 'client.address', label: 'Адрес владельца', category: 'Клиент' },
  { key: 'client.passport', label: 'Паспортные данные', category: 'Клиент' },
  { key: 'pet.alias', label: 'Кличка питомца', category: 'Питомец' },
  { key: 'pet.type', label: 'Вид питомца', category: 'Питомец' },
  { key: 'pet.breed', label: 'Порода питомца', category: 'Питомец' },
  { key: 'pet.sex', label: 'Пол питомца', category: 'Питомец' },
  { key: 'pet.birthday', label: 'Дата рождения', category: 'Питомец' },
];

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: 'same-origin', ...options });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || 'Ошибка запроса');
  return payload;
}

function formatLabel(value: DocumentFormat) {
  return value === 'docx' ? 'DOCX-шаблон' : 'Визуальный редактор';
}

function substituteTestData(html: string, data: Record<string, string>): string {
  return html.replace(/\{\{([a-zA-Z0-9_.-]+)\}\}/g, (match, key) => {
    return data[key]
      ? `<span class="heew-sub-val" style="font-weight: 600; color: #09090b; border-bottom: 1px dashed #71717a;" title="Тестовые данные: {{${key}}}">${data[key]}</span>`
      : match;
  });
}

export function PrintTemplatesPage() {
  const [activeTab, setActiveTab] = useState<'templates' | 'branding'>('templates');
  const [settings, setSettings] = useState<PrintSettings>(emptySettings);
  const [templates, setTemplates] = useState<DocumentTemplate[]>([]);
  const [versions, setVersions] = useState<TemplateVersion[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);

  // Form Fields
  const [name, setName] = useState('');
  const [formType, setFormType] = useState<FormType>('agreement');
  const [format, setFormat] = useState<DocumentFormat>('html');
  const [contentHtml, setContentHtml] = useState('');
  const [docxTemplateBase64, setDocxTemplateBase64] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [saving, setSaving] = useState(false);

  // View Mode: 'editor' | 'preview'
  const [viewMode, setViewMode] = useState<ViewMode>('editor');

  // Preview options
  const [useTestData, setUseTestData] = useState(true);
  const previewIframeRef = useRef<HTMLIFrameElement>(null);

  // Search & Filter
  const [templateSearch, setTemplateSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('all');

  // Variable Picker
  const [variableItems, setVariableItems] = useState<DocumentVariable[]>(fallbackVariables);
  const [variableSearch, setVariableSearch] = useState('');
  const [selectedVariableCategory, setSelectedVariableCategory] = useState<string>('all');
  const [variablePopoverOpen, setVariablePopoverOpen] = useState(false);

  // Versions Modal
  const [versionsModalOpen, setVersionsModalOpen] = useState(false);

  const selected = templates.find((item) => item.id === selectedId) || null;

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] } }),
      Underline,
      Highlight.configure({ multicolor: true }),
      TextStyle,
      Color,
      TextAlign.configure({
        types: ['heading', 'paragraph'],
      }),
      Table.configure({
        resizable: true,
      }),
      TableRow,
      TableHeader,
      TableCell,
    ],
    content: '',
    onUpdate: ({ editor }) => {
      setContentHtml(editor.getHTML());
    },
    editorProps: {
      attributes: {
        class: 'tiptap min-h-[620px] p-8 sm:p-12 md:p-16 outline-none focus:outline-none text-foreground font-normal leading-relaxed text-sm max-w-none',
      },
    },
  });

  const load = async (preferredId?: number) => {
    const [settingsData, templatesData, variablesData] = await Promise.all([
      api<{ settings: Partial<PrintSettings> }>('/api/print-settings'),
      api<{ items: DocumentTemplate[] }>('/api/document-templates'),
      api<{ items: DocumentVariable[] }>('/api/document-variables').catch(() => null),
    ]);
    setSettings({ ...emptySettings, ...settingsData.settings });
    setTemplates(templatesData.items);
    if (variablesData?.items?.length) setVariableItems(variablesData.items);
    setSelectedId((current) => {
      if (preferredId) return preferredId;
      if (current && templatesData.items.some((item) => item.id === current)) return current;
      return null;
    });
  };

  useEffect(() => {
    load().catch((error) => toast.error(error.message));
  }, []);

  // Синхронизация выбранного шаблона с полями и редактором
  useEffect(() => {
    if (!selected) return;
    setName(selected.name);
    setFormType(selected.formType);
    setFormat(selected.format || 'html');
    const nextHtml = selected.contentHtml || '<p></p>';
    setContentHtml(nextHtml);
    setDocxTemplateBase64(selected.docxTemplateBase64 || '');

    if (editor) {
      editor.commands.setContent(nextHtml);
      editor.setEditable(!selected.isSystem && selected.isActive === 1 && selected.format !== 'docx');
    }

    api<{ items: TemplateVersion[] }>(`/api/document-templates/${selected.id}/versions`)
      .then((data) => setVersions(data.items))
      .catch(() => setVersions([]));
  }, [editor, selectedId, selected]);

  // Данные для тестовой подстановки на листе А4
  const sampleData: Record<string, string> = useMemo(() => {
    const legal = settings.legalName || 'ООО «Ветеринарный Центр Биоконтроль»';
    const city = settings.legalAddress || 'г. Москва, Ленинский проспект, д. 45';
    return {
      'document.date': new Date().toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }),
      'clinic.name': settings.legalName || 'Ветеринарная клиника «Биоконтроль»',
      'clinic.legal_name': legal,
      'clinic.requisites': [
        legal,
        settings.inn ? `ИНН ${settings.inn}` : 'ИНН 7701234567',
        settings.kpp ? `КПП ${settings.kpp}` : 'КПП 770101001',
        settings.ogrn ? `ОГРН ${settings.ogrn}` : 'ОГРН 1027700123456',
        city,
      ].join(', '),
      'clinic.address': city,
      'clinic.phone': settings.phone || '+7 (495) 123-45-67',
      'clinic.email': settings.email || 'info@clinic.ru',
      'clinic.website': settings.website || 'https://clinic.ru',
      'client.id': 'КЛ-4092',
      'client.full_name': 'Константинопольский Александр Владимирович',
      'client.phone': '+7 (999) 000-11-22',
      'client.email': 'alex.konstantin@example.com',
      'client.address': 'г. Москва, ул. Вавилова, д. 18, кв. 42',
      'client.passport': 'Паспорт РФ 45 12 № 890123, выдан ОВД «Гагаринский» г. Москвы, 15.03.2015',
      'pet.alias': 'Арчи',
      'pet.type': 'Собака',
      'pet.breed': 'Лабрадор-ретривер',
      'pet.sex': 'Самец',
      'pet.birthday': '12.04.2023 (3 года)',
    };
  }, [settings]);

  // Генерация HTML для предпросмотра на листе А4
  const previewHtml = useMemo(() => {
    const rawContent = contentHtml || '<p>Текст документа пуст.</p>';
    const finalContent = useTestData ? substituteTestData(rawContent, sampleData) : rawContent;
    return renderPrintDocumentHtml({
      title: name || 'Предпросмотр документа',
      content: finalContent,
      branding: settings,
    });
  }, [contentHtml, settings, name, useTestData, sampleData]);

  // Интерактивный образец фирменного бланка
  const sampleBrandingPreview = useMemo(() => {
    const sampleContent = `
      <h1>Договор на оказание ветеринарных услуг № 2026/089</h1>
      <p>Настоящий договор определяет порядок оказания лечебно-диагностических, хирургических и профилактических услуг пациентам ветеринарной клиники.</p>
      <div class="heew-meta">
        <div class="heew-meta__item"><span class="heew-meta__label">Владелец животного:</span><span class="heew-meta__value">Константинопольский Александр Владимирович</span></div>
        <div class="heew-meta__item"><span class="heew-meta__label">Контактный телефон:</span><span class="heew-meta__value">+7 (999) 000-11-22</span></div>
        <div class="heew-meta__item"><span class="heew-meta__label">Пациент:</span><span class="heew-meta__value">Арчи (Лабрадор-ретривер, 3 года)</span></div>
        <div class="heew-meta__item"><span class="heew-meta__label">Номер карты:</span><span class="heew-meta__value">#4092</span></div>
      </div>
      <h2>1. Предмет договора</h2>
      <p>Исполнитель обязуется оказать ветеринарные услуги надлежащего качества в соответствии с установленными клиническими протоколами и стандартами доказательной медицины.</p>
      <div class="heew-signatures">
        <div><div class="heew-signatures__label">От исполнителя (врач / администратор)</div><div class="heew-signatures__line"></div><div class="heew-signatures__caption"><span>Подпись</span><span>М.П.</span></div></div>
        <div><div class="heew-signatures__label">Заказчик (владелец животного)</div><div class="heew-signatures__line"></div><div class="heew-signatures__caption"><span>Подпись</span><span>Расшифровка</span></div></div>
      </div>
    `;
    return renderPrintDocumentHtml({
      title: 'Фирменный бланк клиники',
      content: sampleContent,
      branding: settings,
    });
  }, [settings]);

  const handlePrint = () => {
    try {
      const iframe = previewIframeRef.current;
      if (iframe && iframe.contentWindow) {
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
        return;
      }
    } catch {
      // Fallback below if direct iframe printing was restricted
    }

    // Надежный универсальный механизм печати: временный невидимый фрейм
    try {
      const printFrame = document.createElement('iframe');
      printFrame.style.position = 'fixed';
      printFrame.style.right = '0';
      printFrame.style.bottom = '0';
      printFrame.style.width = '0';
      printFrame.style.height = '0';
      printFrame.style.border = '0';
      document.body.appendChild(printFrame);

      const frameDoc = printFrame.contentWindow?.document;
      if (frameDoc) {
        frameDoc.open();
        frameDoc.write(previewHtml);
        frameDoc.close();
        setTimeout(() => {
          printFrame.contentWindow?.focus();
          printFrame.contentWindow?.print();
          setTimeout(() => {
            printFrame.remove();
          }, 1000);
        }, 250);
      }
    } catch (err) {
      toast.error('Не удалось открыть диалог печати');
    }
  };

  const saveSettings = async () => {
    setSaving(true);
    try {
      await api('/api/print-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      });
      toast.success('Оформление печатного бланка сохранено');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Ошибка сохранения');
    } finally {
      setSaving(false);
    }
  };

  const saveTemplate = async () => {
    if (!selected || selected.isSystem) return;
    setSaving(true);
    try {
      await api(`/api/document-templates/${selected.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          formType,
          format,
          contentHtml,
          docxTemplateBase64,
        }),
      });
      toast.success('Черновая версия сохранена');
      await load(selected.id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Ошибка сохранения');
    } finally {
      setSaving(false);
    }
  };

  const mutateTemplate = async (action: 'approve' | 'archive' | 'restore') => {
    if (!selected) return;
    try {
      await api(`/api/document-templates/${selected.id}/${action}`, { method: 'POST' });
      toast.success(
        action === 'approve'
          ? 'Версия утверждена для выдачи в клинике'
          : action === 'archive'
            ? 'Форма перенесена в архив'
            : 'Форма восстановлена как черновик',
      );
      await load(selected.id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Операция не выполнена');
    }
  };

  const deleteTemplate = async () => {
    if (!selected) return;
    try {
      await api(`/api/document-templates/${selected.id}`, { method: 'DELETE' });
      toast.success('Неиспользованный шаблон удалён');
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Не удалось удалить форму');
    }
  };

  const duplicate = async () => {
    if (!selected) return;
    try {
      const result = await api<{ id: number }>(`/api/document-templates/${selected.id}/duplicate`, {
        method: 'POST',
      });
      await load(result.id);
      setShowArchived(false);
      setViewMode('editor');
      toast.success('Создана редактируемая версия для клиники');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Ошибка копирования');
    }
  };

  const createTemplate = async () => {
    try {
      const result = await api<{ id: number }>('/api/document-templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Новая печатная форма',
          formType: 'agreement',
          format: 'html',
          contentHtml: '<h1>Новый документ</h1><p>Начните вводить текст договора или согласия…</p>',
        }),
      });
      await load(result.id);
      setShowArchived(false);
      setViewMode('editor');
      toast.success('Новый шаблон создан');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Ошибка создания');
    }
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
    setDocxTemplateBase64(base64);
    toast.success('Файл Word загружен. Сохраните версию для применения.');
  };

  const downloadStarterDocx = async () => {
    try {
      const response = await fetch('/api/document-templates/starter-docx', { credentials: 'same-origin' });
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.error || 'Не удалось скачать шаблон');
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'Heew-стартовый-шаблон.docx';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Не удалось скачать шаблон');
    }
  };

  // Фильтрация списка шаблонов
  const filteredTemplates = templates.filter((item) => {
    const matchesArchived = Boolean(item.isActive) !== showArchived;
    const matchesType = typeFilter === 'all' || item.formType === typeFilter;
    const matchesSearch =
      !templateSearch ||
      item.name.toLowerCase().includes(templateSearch.toLowerCase()) ||
      item.formType.toLowerCase().includes(templateSearch.toLowerCase());
    return matchesArchived && matchesType && matchesSearch;
  });

  // Группировка шаблонов по категориям для каталога
  const groupedTemplates = useMemo(() => {
    const groups: Array<{ meta: (typeof formTypesMeta)[0]; items: DocumentTemplate[] }> = [];
    for (const m of formTypesMeta) {
      const items = filteredTemplates.filter((t) => t.formType === m.type);
      if (items.length > 0) {
        groups.push({ meta: m, items });
      }
    }
    return groups;
  }, [filteredTemplates]);

  // Фильтрация переменных в меню
  const filteredVariables = variableItems.filter((item) => {
    const matchesCategory = selectedVariableCategory === 'all' || item.category === selectedVariableCategory;
    const matchesSearch =
      !variableSearch ||
      item.label.toLowerCase().includes(variableSearch.toLowerCase()) ||
      item.key.toLowerCase().includes(variableSearch.toLowerCase());
    return matchesCategory && matchesSearch;
  });

  const variableCategories = ['all', 'Питомец', 'Клиент', 'Клиника', 'Документ'];

  const canEdit = selected && !selected.isSystem && selected.isActive;

  return (
    <div className="space-y-4 pb-16">
      {/* 1. Верхняя панель: Заголовок и вкладки */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-foreground">Документы и печать</h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Юридические формы, согласия, DOCX-шаблоны и единый фирменный стиль печати
          </p>
        </div>

        <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as 'templates' | 'branding')}>
          <TabsList className="bg-muted/70 p-1 border border-border/50 h-9">
            <TabsTrigger value="templates" className="gap-1.5 text-xs font-semibold px-3 py-1">
              <FileEdit className="size-3.5" /> Шаблоны документов
            </TabsTrigger>
            <TabsTrigger value="branding" className="gap-1.5 text-xs font-semibold px-3 py-1">
              <Palette className="size-3.5" /> Фирменный бланк
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {/* 2. ВКЛАДКА: ШАБЛОНЫ ДОКУМЕНТОВ */}
      {activeTab === 'templates' && (
        !selected ? (
          /* ПОЛНОРАЗМЕРНЫЙ КАТАЛОГ ШАБЛОНОВ ПО КАТЕГОРИЯМ */
          <div className="space-y-6">
            {/* Панель поиска, фильтров и создания */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-4 rounded-2xl border border-border/70 bg-card shadow-xs">
              <div className="flex flex-1 items-center gap-3">
                {/* Поиск */}
                <div className="relative flex-1 max-w-md">
                  <Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" />
                  <Input
                    placeholder="Поиск по названию шаблона..."
                    value={templateSearch}
                    onChange={(e) => setTemplateSearch(e.target.value)}
                    className="h-9 pl-9 text-xs sm:text-sm bg-background"
                  />
                  {templateSearch && (
                    <button
                      onClick={() => setTemplateSearch('')}
                      className="absolute right-3 top-2.5 text-muted-foreground hover:text-foreground"
                    >
                      <X className="size-4" />
                    </button>
                  )}
                </div>

                {/* Фильтр по категории */}
                <Select value={typeFilter} onValueChange={(v) => v && setTypeFilter(v)}>
                  <SelectTrigger className="h-9 w-[180px] text-xs sm:text-sm bg-background shrink-0">
                    <SelectValue>
                      {typeFilter === 'all'
                        ? 'Все категории'
                        : formTypesMeta.find((m) => m.type === typeFilter)?.label || typeFilter}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all" className="text-xs sm:text-sm">
                      Все категории
                    </SelectItem>
                    {formTypesMeta.map((item) => (
                      <SelectItem key={item.type} value={item.type} className="text-xs sm:text-sm">
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                {/* Актив / Архив */}
                <div className="flex rounded-lg bg-muted p-1 text-xs border border-border/40 h-9">
                  <button
                    type="button"
                    onClick={() => setShowArchived(false)}
                    className={cn(
                      'px-3 py-1 rounded-md font-medium transition-colors text-center',
                      !showArchived ? 'bg-background shadow-xs text-foreground font-semibold' : 'text-muted-foreground',
                    )}
                  >
                    Активные ({templates.filter((t) => t.isActive).length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowArchived(true)}
                    className={cn(
                      'px-3 py-1 rounded-md font-medium transition-colors text-center',
                      showArchived ? 'bg-background shadow-xs text-foreground font-semibold' : 'text-muted-foreground',
                    )}
                  >
                    Архив ({templates.filter((t) => !t.isActive).length})
                  </button>
                </div>

                <Button onClick={createTemplate} size="sm" className="h-9 text-xs sm:text-sm px-4 gap-1.5 shadow-xs">
                  <Plus className="size-4" /> Создать шаблон
                </Button>
              </div>
            </div>

            {/* Витрина категорий и карточек */}
            {groupedTemplates.length === 0 ? (
              <div className="py-16 text-center rounded-2xl border border-dashed border-border/70 bg-card/50">
                <FileText className="size-10 text-muted-foreground/40 mx-auto mb-3" />
                <p className="text-sm font-semibold text-foreground">Шаблоны не найдены</p>
                <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
                  {templateSearch || typeFilter !== 'all'
                    ? 'Попробуйте изменить поисковый запрос или сбросить фильтр по типу.'
                    : 'В данном разделе пока нет созданных шаблонов документов.'}
                </p>
                {(templateSearch || typeFilter !== 'all') && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setTemplateSearch('');
                      setTypeFilter('all');
                    }}
                    className="mt-4 h-8 text-xs"
                  >
                    Сбросить фильтры
                  </Button>
                )}
              </div>
            ) : (
              <div className="space-y-8">
                {groupedTemplates.map((group) => (
                  <div key={group.meta.type} className="space-y-3">
                    {/* Заголовок группы */}
                    <div className="flex items-center justify-between pb-1 border-b border-border/40">
                      <div className="flex items-center gap-2">
                        <div className="size-7 rounded-lg bg-primary/10 text-primary grid place-items-center">
                          <group.meta.icon className="size-4" />
                        </div>
                        <div>
                          <h2 className="text-sm font-bold text-foreground">{group.meta.groupLabel}</h2>
                        </div>
                      </div>
                      <span className="text-xs font-semibold text-muted-foreground">
                        {group.items.length} {group.items.length === 1 ? 'шаблон' : group.items.length < 5 ? 'шаблона' : 'шаблонов'}
                      </span>
                    </div>

                    {/* Сетка карточек шаблонов */}
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                      {group.items.map((template) => {
                        const isApproved = template.approvalStatus === 'approved';
                        const isDraft = template.approvalStatus === 'draft';

                        return (
                          <div
                            key={template.id}
                            onClick={() => setSelectedId(template.id)}
                            className="group text-left rounded-2xl p-4 border border-border/70 bg-card hover:border-primary/50 hover:shadow-sm transition-all cursor-pointer flex flex-col justify-between space-y-3"
                          >
                            <div className="space-y-2">
                              <div className="flex items-start justify-between gap-2">
                                <span className="font-semibold text-sm text-foreground group-hover:text-primary transition-colors leading-snug line-clamp-2">
                                  {template.name}
                                </span>
                                <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-md bg-muted text-muted-foreground shrink-0 border border-border/40">
                                  {template.format === 'docx' ? 'DOCX' : 'HTML'}
                                </span>
                              </div>

                              {/* Статус и бейджи */}
                              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                                {template.isSystem ? (
                                  <span className="inline-flex items-center rounded-md bg-zinc-500/10 border border-zinc-500/20 px-2 py-0.5 text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                                    Базовый
                                  </span>
                                ) : isApproved ? (
                                  <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/10 border border-emerald-500/25 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                                    <span className="size-1.5 rounded-full bg-emerald-500" />
                                    Утвержден · v{template.version}
                                  </span>
                                ) : isDraft ? (
                                  <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/10 border border-amber-500/25 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                                    <span className="size-1.5 rounded-full bg-amber-500" />
                                    Черновик · v{template.version}
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center rounded-md bg-zinc-500/10 border border-zinc-500/20 px-2 py-0.5 text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                                    Архив
                                  </span>
                                )}

                                {template.issuedCount > 0 && (
                                  <span className="text-muted-foreground text-[11px]">
                                    · {template.issuedCount} выдач
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Нижняя плашка карточки */}
                            <div className="pt-2 border-t border-border/40 flex items-center justify-between text-xs text-muted-foreground">
                              <span>Нажмите для настройки</span>
                              <ArrowRight className="size-3.5 text-muted-foreground/60 group-hover:text-primary group-hover:translate-x-0.5 transition-all" />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          /* ПОЛНОРАЗМЕРНОЕ РАБОЧЕЕ ПРОСТРАНСТВО РЕДАКТИРОВАНИЯ И ПЕЧАТИ */
          <div className="space-y-4">
            <div className="space-y-4">
              {/* Верхний блок свойств документа (Notion-style properties) */}
              <div className="rounded-2xl border border-border/70 bg-card p-4 shadow-xs space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  {/* Кнопка возврата к каталогу и заголовок документа */}
                  <div className="flex items-center gap-2 flex-1 min-w-0">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setSelectedId(null)}
                      className="h-9 px-2.5 gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground shrink-0"
                      title="Вернуться ко всем шаблонам"
                    >
                      <ArrowLeft className="size-4" />
                      <span className="hidden sm:inline">Все шаблоны</span>
                    </Button>
                    <div className="h-4 w-px bg-border/60 shrink-0 hidden sm:block" />
                    <Input
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      disabled={!canEdit}
                      className="font-bold text-lg h-9 border-0 bg-transparent hover:bg-muted/40 focus-visible:ring-1 focus-visible:ring-primary/40 px-2 rounded-lg transition-colors shadow-none flex-1 min-w-0"
                      placeholder="Название печатной формы..."
                    />
                  </div>

                  {/* Кнопки действий */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setVersionsModalOpen(true)}
                      className="h-8 text-xs gap-1.5"
                    >
                      <History className="size-3.5" /> Версии ({versions.length})
                    </Button>

                    <Button
                      variant="outline"
                      size="sm"
                      onClick={duplicate}
                      className="h-8 text-xs gap-1.5"
                      title="Создать независимую редактируемую копию"
                    >
                      <Copy className="size-3.5" /> Копия
                    </Button>

                    {selected && !selected.isSystem && (
                      <>
                        {selected.isActive ? (
                          <>
                            <Button
                              variant={selected.approvalStatus === 'approved' ? 'outline' : 'default'}
                              size="sm"
                              onClick={() => mutateTemplate('approve')}
                              disabled={selected.approvalStatus === 'approved'}
                              className="h-8 text-xs gap-1.5"
                            >
                              <CheckCircle2 className="size-3.5" />
                              {selected.approvalStatus === 'approved' ? 'Утверждено клиники' : 'Утвердить версию'}
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => mutateTemplate('archive')}
                              className="h-8 text-xs text-muted-foreground hover:text-destructive"
                            >
                              В архив
                            </Button>
                          </>
                        ) : (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => mutateTemplate('restore')}
                            className="h-8 text-xs gap-1.5 text-emerald-600"
                          >
                            <ArchiveRestore className="size-3.5" /> Восстановить
                          </Button>
                        )}

                        <AlertDialog>
                          <AlertDialogTrigger
                            render={
                              <Button
                                variant="ghost"
                                size="sm"
                                disabled={selected.issuedCount > 0}
                                className="h-8 px-2 text-xs text-muted-foreground hover:text-destructive"
                                title={
                                  selected.issuedCount > 0
                                    ? 'Нельзя удалить: по этой форме уже выданы документы'
                                    : 'Удалить неиспользованную форму'
                                }
                              >
                                <Trash2 className="size-3.5" />
                              </Button>
                            }
                          />
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>Удалить шаблон «{selected.name}»?</AlertDialogTitle>
                              <AlertDialogDescription>
                                Удаление безвозвратно. Оно разрешено только потому, что по этой форме не выдано ни одного
                                документа.
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>Отмена</AlertDialogCancel>
                              <AlertDialogAction onClick={deleteTemplate}>Удалить</AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      </>
                    )}

                    <Button
                      size="sm"
                      onClick={saveTemplate}
                      disabled={saving || !canEdit}
                      className="h-8 text-xs gap-1.5 shadow-xs"
                    >
                      <Save className="size-3.5" /> Сохранить черновик
                    </Button>
                  </div>
                </div>

                {/* Строка мета-свойств: Категория, Формат, Статус */}
                <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-border/40 text-xs">
                  <div className="flex items-center gap-1.5">
                    <span className="text-muted-foreground">Категория:</span>
                    <Select
                      value={formType}
                      onValueChange={(v) => v && setFormType(v as FormType)}
                      disabled={!canEdit}
                    >
                      <SelectTrigger className="h-7 text-xs w-44">
                        <SelectValue>
                          {formTypesMeta.find((m) => m.type === formType)?.label || formType}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {formTypesMeta.map((item) => (
                          <SelectItem key={item.type} value={item.type} className="text-xs">
                            {item.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="text-muted-foreground">Формат:</span>
                    <Select
                      value={format}
                      onValueChange={(v) => v && setFormat(v as DocumentFormat)}
                      disabled={!canEdit}
                    >
                      <SelectTrigger className="h-7 text-xs w-48">
                        <SelectValue>
                          {formatLabel(format)}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="html" className="text-xs">
                          Визуальный редактор
                        </SelectItem>
                        <SelectItem value="docx" className="text-xs">
                          DOCX-шаблон
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {selected.isSystem ? (
                    <span className="rounded-md bg-zinc-500/10 border border-zinc-500/20 px-2 py-0.5 text-[11px] text-muted-foreground">
                      Базовый шаблон защищён от прямых изменений.
                    </span>
                  ) : null}
                </div>
              </div>

              {/* Умный онбординг-баннер для базовых шаблонов */}
              {selected.isSystem ? (
                <div className="rounded-2xl border border-primary/20 bg-primary/5 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="rounded-md bg-primary/15 border border-primary/25 px-2 py-0.5 text-[11px] font-semibold text-primary">
                        Базовый шаблон Heew
                      </span>
                      <span className="font-semibold text-xs text-foreground">Защищенный типовой шаблон</span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Этот шаблон доступен для ознакомления. Чтобы отредактировать текст под юристов вашей клиники и
                      утвердить его для выдачи на приёмах, создайте рабочую версию.
                    </p>
                  </div>
                  <Button
                    onClick={duplicate}
                    size="sm"
                    className="shrink-0 gap-1.5 font-semibold text-xs h-8 shadow-xs"
                  >
                    <Copy className="size-3.5" /> Создать версию клиники
                  </Button>
                </div>
              ) : null}

              {/* Тулбар редактора и переключатель режимов в стиле Word/Notion */}
              {format === 'html' ? (
                <div className="rounded-xl border border-border/70 bg-card p-2 shadow-xs flex flex-wrap items-center justify-between gap-2 sticky top-2 z-10 backdrop-blur-md bg-card/95">
                  {/* Группы инструментов Word */}
                  <div className="flex flex-wrap items-center gap-1">
                    {/* Выбор стиля абзаца / заголовка */}
                    <div className="flex items-center gap-1 bg-muted/60 p-0.5 rounded-lg border border-border/50">
                      <Button
                        size="sm"
                        variant={editor?.isActive('paragraph') ? 'secondary' : 'ghost'}
                        disabled={!canEdit}
                        onClick={() => editor?.chain().focus().setParagraph().run()}
                        className="h-7 text-xs px-2 font-medium"
                        title="Обычный текст"
                      >
                        Обычный
                      </Button>
                      <Button
                        size="sm"
                        variant={editor?.isActive('heading', { level: 1 }) ? 'secondary' : 'ghost'}
                        disabled={!canEdit}
                        onClick={() => editor?.chain().focus().toggleHeading({ level: 1 }).run()}
                        className="h-7 text-xs px-2 font-bold"
                        title="Заголовок документа (H1)"
                      >
                        H1
                      </Button>
                      <Button
                        size="sm"
                        variant={editor?.isActive('heading', { level: 2 }) ? 'secondary' : 'ghost'}
                        disabled={!canEdit}
                        onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}
                        className="h-7 text-xs px-2 font-bold"
                        title="Раздел (H2)"
                      >
                        H2
                      </Button>
                      <Button
                        size="sm"
                        variant={editor?.isActive('heading', { level: 3 }) ? 'secondary' : 'ghost'}
                        disabled={!canEdit}
                        onClick={() => editor?.chain().focus().toggleHeading({ level: 3 }).run()}
                        className="h-7 text-xs px-2 font-semibold"
                        title="Подраздел (H3)"
                      >
                        H3
                      </Button>
                    </div>

                    <div className="h-4 w-px bg-border/80 mx-1" />

                    {/* Начертание: Жирный, Курсив, Подчеркнутый, Выделитель */}
                    <div className="flex items-center gap-0.5">
                      <Button
                        size="sm"
                        variant={editor?.isActive('bold') ? 'secondary' : 'ghost'}
                        disabled={!canEdit}
                        onClick={() => editor?.chain().focus().toggleBold().run()}
                        className="size-7 p-0"
                        title="Жирный (Ctrl+B)"
                      >
                        <Bold className="size-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant={editor?.isActive('italic') ? 'secondary' : 'ghost'}
                        disabled={!canEdit}
                        onClick={() => editor?.chain().focus().toggleItalic().run()}
                        className="size-7 p-0"
                        title="Курсив (Ctrl+I)"
                      >
                        <Italic className="size-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant={editor?.isActive('underline') ? 'secondary' : 'ghost'}
                        disabled={!canEdit}
                        onClick={() => editor?.chain().focus().toggleUnderline().run()}
                        className="size-7 p-0"
                        title="Подчёркнутый (Ctrl+U)"
                      >
                        <UnderlineIcon className="size-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant={editor?.isActive('highlight') ? 'secondary' : 'ghost'}
                        disabled={!canEdit}
                        onClick={() => editor?.chain().focus().toggleHighlight().run()}
                        className="size-7 p-0"
                        title="Выделение маркером"
                      >
                        <Highlighter className="size-3.5" />
                      </Button>
                    </div>

                    <div className="h-4 w-px bg-border/80 mx-1" />

                    {/* Выравнивание текста Word */}
                    <div className="flex items-center gap-0.5">
                      <Button
                        size="sm"
                        variant={editor?.isActive({ textAlign: 'left' }) ? 'secondary' : 'ghost'}
                        disabled={!canEdit}
                        onClick={() => editor?.chain().focus().setTextAlign('left').run()}
                        className="size-7 p-0"
                        title="По левому краю"
                      >
                        <AlignLeft className="size-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant={editor?.isActive({ textAlign: 'center' }) ? 'secondary' : 'ghost'}
                        disabled={!canEdit}
                        onClick={() => editor?.chain().focus().setTextAlign('center').run()}
                        className="size-7 p-0"
                        title="По центру"
                      >
                        <AlignCenter className="size-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant={editor?.isActive({ textAlign: 'right' }) ? 'secondary' : 'ghost'}
                        disabled={!canEdit}
                        onClick={() => editor?.chain().focus().setTextAlign('right').run()}
                        className="size-7 p-0"
                        title="По правому краю"
                      >
                        <AlignRight className="size-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant={editor?.isActive({ textAlign: 'justify' }) ? 'secondary' : 'ghost'}
                        disabled={!canEdit}
                        onClick={() => editor?.chain().focus().setTextAlign('justify').run()}
                        className="size-7 p-0"
                        title="По ширине страницы"
                      >
                        <AlignJustify className="size-3.5" />
                      </Button>
                    </div>

                    <div className="h-4 w-px bg-border/80 mx-1" />

                    {/* Таблицы Word */}
                    <Popover>
                      <PopoverTrigger
                        render={
                          <Button
                            size="sm"
                            variant={editor?.isActive('table') ? 'secondary' : 'ghost'}
                            disabled={!canEdit}
                            className="h-7 text-xs gap-1 px-2 font-medium"
                            title="Работа с таблицами"
                          >
                            <TableIcon className="size-3.5" />
                            <span>Таблица ▾</span>
                          </Button>
                        }
                      />
                      <PopoverContent align="start" className="w-56 p-2 space-y-1 text-xs">
                        <span className="font-bold text-[11px] uppercase tracking-wider text-muted-foreground px-2 py-1 block">
                          Таблица Word
                        </span>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
                          className="w-full justify-start h-7 text-xs gap-2"
                        >
                          <Plus className="size-3" /> Вставить таблицу 3x3
                        </Button>
                        {editor?.isActive('table') && (
                          <div className="pt-1 border-t border-border/50 space-y-0.5">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => editor?.chain().focus().addRowAfter().run()}
                              className="w-full justify-start h-7 text-xs gap-2"
                            >
                              <Rows2 className="size-3" /> Добавить строку ниже
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => editor?.chain().focus().addColumnAfter().run()}
                              className="w-full justify-start h-7 text-xs gap-2"
                            >
                              <Columns2 className="size-3" /> Добавить столбец справа
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => editor?.chain().focus().deleteRow().run()}
                              className="w-full justify-start h-7 text-xs gap-2 text-muted-foreground hover:text-destructive"
                            >
                              <Trash2 className="size-3" /> Удалить строку
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => editor?.chain().focus().deleteColumn().run()}
                              className="w-full justify-start h-7 text-xs gap-2 text-muted-foreground hover:text-destructive"
                            >
                              <Trash2 className="size-3" /> Удалить столбец
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => editor?.chain().focus().deleteTable().run()}
                              className="w-full justify-start h-7 text-xs gap-2 text-destructive hover:text-destructive"
                            >
                              <Trash2 className="size-3" /> Удалить всю таблицу
                            </Button>
                          </div>
                        )}
                      </PopoverContent>
                    </Popover>

                    <div className="h-4 w-px bg-border/80 mx-1" />

                    {/* Списки и цитаты */}
                    <div className="flex items-center gap-0.5">
                      <Button
                        size="sm"
                        variant={editor?.isActive('bulletList') ? 'secondary' : 'ghost'}
                        disabled={!canEdit}
                        onClick={() => editor?.chain().focus().toggleBulletList().run()}
                        className="size-7 p-0"
                        title="Маркированный список"
                      >
                        <List className="size-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant={editor?.isActive('orderedList') ? 'secondary' : 'ghost'}
                        disabled={!canEdit}
                        onClick={() => editor?.chain().focus().toggleOrderedList().run()}
                        className="size-7 p-0"
                        title="Нумерованный список"
                      >
                        <ListOrdered className="size-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant={editor?.isActive('blockquote') ? 'secondary' : 'ghost'}
                        disabled={!canEdit}
                        onClick={() => editor?.chain().focus().toggleBlockquote().run()}
                        className="size-7 p-0"
                        title="Блок примечания / цитата"
                      >
                        <Quote className="size-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={!canEdit}
                        onClick={() => editor?.chain().focus().setHorizontalRule().run()}
                        className="size-7 p-0"
                        title="Горизонтальный разделитель страницы"
                      >
                        <Minus className="size-3.5" />
                      </Button>
                    </div>

                    <div className="h-4 w-px bg-border/80 mx-1" />

                    {/* История правок */}
                    <div className="flex items-center gap-0.5">
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={!canEdit}
                        onClick={() => editor?.chain().focus().undo().run()}
                        className="size-7 p-0"
                        title="Отменить (Ctrl+Z)"
                      >
                        <Undo2 className="size-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={!canEdit}
                        onClick={() => editor?.chain().focus().redo().run()}
                        className="size-7 p-0"
                        title="Повторить (Ctrl+Y)"
                      >
                        <Redo2 className="size-3.5" />
                      </Button>
                    </div>

                    <div className="h-4 w-px bg-border/80 mx-1" />

                    {/* Смарт-пикер переменных подстановки */}
                    <Popover open={variablePopoverOpen} onOpenChange={setVariablePopoverOpen}>
                      <PopoverTrigger
                        render={
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={!canEdit}
                            className="h-7 text-xs gap-1.5 px-2.5 font-medium border-primary/40 text-primary bg-primary/5 hover:bg-primary/10 shadow-xs"
                          >
                            <Sparkles className="size-3" />
                            <span>Вставить переменную ▾</span>
                          </Button>
                        }
                      />
                      <PopoverContent align="start" className="w-80 p-3 space-y-2.5 shadow-lg border-border/80">
                        <div>
                          <span className="font-bold text-xs uppercase tracking-wider text-muted-foreground block mb-1">
                            Поля автоподстановки
                          </span>
                          <div className="relative">
                            <Search className="absolute left-2.5 top-2 size-3 text-muted-foreground" />
                            <Input
                              placeholder="Поиск по переменным..."
                              value={variableSearch}
                              onChange={(e) => setVariableSearch(e.target.value)}
                              className="h-7 pl-7 text-xs"
                            />
                          </div>
                        </div>

                        <div className="flex gap-1 overflow-x-auto pb-1 text-[10px] no-scrollbar">
                          {variableCategories.map((cat) => (
                            <button
                              key={cat}
                              onClick={() => setSelectedVariableCategory(cat)}
                              className={cn(
                                'px-2 py-0.5 rounded-full border whitespace-nowrap font-medium transition-colors',
                                selectedVariableCategory === cat
                                  ? 'bg-primary/10 border-primary/30 text-primary'
                                  : 'border-border/60 text-muted-foreground hover:text-foreground',
                              )}
                            >
                              {cat === 'all' ? 'Все' : cat}
                            </button>
                          ))}
                        </div>

                        <div className="max-h-60 overflow-y-auto space-y-1 pr-1">
                          {filteredVariables.length === 0 ? (
                            <p className="text-center py-4 text-xs text-muted-foreground">Ничего не найдено</p>
                          ) : (
                            filteredVariables.map((item) => (
                              <button
                                key={item.key}
                                type="button"
                                onClick={() => {
                                  editor?.chain().focus().insertContent(`{{${item.key}}}`).run();
                                  setVariablePopoverOpen(false);
                                  toast.success(`Вставлено поле: {{${item.key}}}`);
                                }}
                                className="w-full text-left p-1.5 rounded-md hover:bg-muted text-xs transition-colors flex items-center justify-between group cursor-pointer"
                              >
                                <div>
                                  <span className="font-medium text-foreground block">{item.label}</span>
                                  <span className="font-mono text-[10px] text-muted-foreground group-hover:text-primary">
                                    &#123;&#123;{item.key}&#125;&#125;
                                  </span>
                                </div>
                                <Plus className="size-3.5 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" />
                              </button>
                            ))
                          )}
                        </div>
                      </PopoverContent>
                    </Popover>
                  </div>

                  {/* Переключатель режимов отображения: Редактор / Печатный лист А4 */}
                  <div className="flex rounded-lg bg-muted/80 p-0.5 text-xs font-medium border border-border/40 shrink-0">
                    <button
                      type="button"
                      onClick={() => setViewMode('editor')}
                      className={cn(
                        'flex items-center gap-1.5 px-3 py-1 rounded-md transition-colors',
                        viewMode === 'editor' ? 'bg-background shadow-xs text-foreground font-semibold' : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      <FileEdit className="size-3.5" />
                      <span>Редактор страницы</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('preview')}
                      className={cn(
                        'flex items-center gap-1.5 px-3 py-1 rounded-md transition-colors',
                        viewMode === 'preview' ? 'bg-background shadow-xs text-foreground font-semibold' : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      <Eye className="size-3.5" />
                      <span>Печатный бланк А4</span>
                    </button>
                  </div>
                </div>
              ) : null}

              {/* Холст документа */}
              {format === 'html' ? (
                <div>
                  {viewMode === 'editor' ? (
                    /* Режим 1: Полноразмерный Word-лист документа с отступами и мягкой тенью */
                    <div className="py-6 px-2 sm:px-4 bg-muted/30 rounded-2xl border border-border/60 flex justify-center shadow-inner">
                      <div className="w-full max-w-[850px] min-h-[750px] bg-background rounded-xl border border-border/70 shadow-md">
                        <EditorContent editor={editor} />
                      </div>
                    </div>
                  ) : (
                    /* Режим 2: Полноразмерный реалистичный лист А4 со смарт-панелью данных */
                    <div className="rounded-2xl border border-border/60 bg-muted/40 p-4 sm:p-8 flex flex-col items-center shadow-inner space-y-4">
                      {/* Панель управления предпросмотром А4 */}
                      <div className="w-full max-w-[820px] flex flex-wrap items-center justify-between gap-2 px-1 text-xs">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-foreground">Вид документа:</span>
                          <div className="flex rounded-lg bg-background p-0.5 border border-border/50 text-[11px]">
                            <button
                              type="button"
                              onClick={() => setUseTestData(true)}
                              className={cn(
                                'flex items-center gap-1 px-2.5 py-1 rounded-md font-medium transition-colors',
                                useTestData
                                  ? 'bg-primary/10 text-primary font-bold'
                                  : 'text-muted-foreground hover:text-foreground',
                              )}
                            >
                              <Sparkles className="size-3 text-primary" />
                              <span>Тестовые данные (Арчи, Лабрадор)</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setUseTestData(false)}
                              className={cn(
                                'px-2.5 py-1 rounded-md font-medium transition-colors',
                                !useTestData
                                  ? 'bg-primary/10 text-primary font-bold'
                                  : 'text-muted-foreground hover:text-foreground',
                              )}
                            >
                              <span>Теги шаблона &#123;&#123;...&#125;&#125;</span>
                            </button>
                          </div>
                        </div>

                        <Button
                          variant="outline"
                          size="sm"
                          onClick={handlePrint}
                          className="h-8 text-xs gap-1.5 shadow-xs bg-background hover:bg-muted"
                        >
                          <Printer className="size-3.5" /> Пробная печать
                        </Button>
                      </div>

                      {/* Лист А4 */}
                      <iframe
                        ref={previewIframeRef}
                        title="Предпросмотр печатного листа А4"
                        srcDoc={previewHtml}
                        className="w-full max-w-[820px] h-[950px] rounded-sm bg-white shadow-2xl border border-zinc-300"
                      />
                    </div>
                  )}
                </div>
              ) : (
                /* Режим для DOCX-шаблонов */
                <Card className="border-border/60 shadow-xs">
                  <CardHeader>
                    <CardTitle className="text-base font-semibold">Шаблон документа Microsoft Word (.DOCX)</CardTitle>
                    <CardDescription className="text-xs sm:text-sm">
                      Шаблон сохраняет точную верстку, колонтитулы, таблицы и шрифты вашего DOCX-файла. При печати Heew
                      подставляет данные пациента и формирует готовый документ.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-5">
                    <div className="rounded-2xl border-2 border-dashed border-border/80 bg-muted/30 p-8 text-center flex flex-col items-center justify-center space-y-3">
                      <div className="size-12 rounded-2xl bg-primary/10 text-primary grid place-items-center">
                        <Upload className="size-6" />
                      </div>
                      <div>
                        <p className="font-semibold text-sm text-foreground">
                          {docxTemplateBase64 ? 'DOCX-файл прикреплен к шаблону' : 'Загрузите файл шаблона DOCX'}
                        </p>
                        <p className="text-xs text-muted-foreground max-w-md mt-1">
                          Поддерживаются файлы до 6 МБ. Переменные в Word оформляются как{' '}
                          <code className="bg-muted px-1.5 py-0.5 rounded font-mono text-[11px] text-foreground">
                            &#123;&#123;client.full_name&#125;&#125;
                          </code>{' '}
                          или{' '}
                          <code className="bg-muted px-1.5 py-0.5 rounded font-mono text-[11px] text-foreground">
                            &#123;&#123;pet.alias&#125;&#125;
                          </code>
                          .
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 pt-2">
                        <Label
                          htmlFor="docx-upload-btn"
                          className="cursor-pointer inline-flex items-center justify-center rounded-lg font-semibold bg-primary text-primary-foreground hover:bg-primary/90 h-8 px-4 text-xs shadow-xs"
                        >
                          <Upload className="size-3.5 mr-1.5" /> Выбрать файл .docx
                        </Label>
                        <input
                          id="docx-upload-btn"
                          type="file"
                          accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                          disabled={!canEdit}
                          onChange={(e) => uploadDocx(e.target.files?.[0])}
                          className="hidden"
                        />
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={downloadStarterDocx}
                          className="h-8 text-xs gap-1.5"
                        >
                          <Download className="size-3.5" /> Скачать стартовый Word-шаблон
                        </Button>
                      </div>
                    </div>

                    {/* Шпаргалка тегов для Word */}
                    <div className="rounded-xl border border-border/60 bg-card p-4 space-y-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                        <Info className="size-3.5 text-primary" /> Шпаргалка тегов для разметки в Microsoft Word
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 pt-1 text-xs">
                        {fallbackVariables.slice(0, 8).map((v) => (
                          <div key={v.key} className="p-2 rounded-lg bg-muted/40 border border-border/40">
                            <span className="font-semibold block text-foreground">{v.label}</span>
                            <code className="text-[11px] font-mono text-primary">&#123;&#123;{v.key}&#125;&#125;</code>
                          </div>
                        ))}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )}
            </div>
          </div>
        )
      )}

      {/* 3. ВКЛАДКА: ФИРМЕННЫЙ БЛАНК КЛИНИКИ */}
      {activeTab === 'branding' && (
        <div className="grid grid-cols-1 lg:grid-cols-[440px_minmax(0,1fr)] gap-6 items-start">
          {/* Настройки оформления бланка */}
          <Card className="border-border/60 shadow-xs">
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-semibold">Оформление фирменного бланка</CardTitle>
              <CardDescription className="text-xs sm:text-sm">
                Единый стандарт Heew Print для всех выдаваемых договоров, согласий, медкарт и счетов.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Выбор цвета */}
              <div className="space-y-2">
                <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Фирменный акцентный цвет
                </Label>
                <div className="flex flex-wrap items-center gap-2">
                  {curatedColors.map((c) => {
                    const isSelected = settings.accentColor?.toLowerCase() === c.hex.toLowerCase();
                    return (
                      <button
                        key={c.hex}
                        type="button"
                        onClick={() => setSettings({ ...settings, accentColor: c.hex })}
                        style={{ backgroundColor: c.hex }}
                        className={cn(
                          'size-7 rounded-full transition-transform flex items-center justify-center cursor-pointer',
                          isSelected ? 'ring-2 ring-primary ring-offset-2 scale-110' : 'hover:scale-105',
                        )}
                        title={`${c.label} (${c.hex})`}
                      >
                        {isSelected && <Check className="size-3.5 text-white stroke-[3]" />}
                      </button>
                    );
                  })}
                  <Input
                    value={settings.accentColor}
                    onChange={(e) => setSettings({ ...settings, accentColor: e.target.value })}
                    placeholder="#18181b"
                    className="w-24 h-7 text-xs font-mono text-center ml-2"
                  />
                </div>
              </div>

              {/* Шапка и подвал */}
              <div className="space-y-1.5">
                <Label htmlFor="header-text" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Текст в шапке (Лицензия / Примечание)
                </Label>
                <Input
                  id="header-text"
                  value={settings.headerText}
                  onChange={(e) => setSettings({ ...settings, headerText: e.target.value })}
                  placeholder="Лицензия ЛО-77-01-000000 от 01.01.2024"
                  className="text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="footer-text" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Текст в подвале (Контакты / Справка)
                </Label>
                <Textarea
                  id="footer-text"
                  value={settings.footerText}
                  onChange={(e) => setSettings({ ...settings, footerText: e.target.value })}
                  placeholder="Круглосуточная ветеринарная помощь · Служба контроля качества: +7 (999) 000-00-00"
                  rows={2}
                  className="text-xs"
                />
              </div>

              {/* Реквизиты организации */}
              <div className="rounded-xl border border-border/60 bg-muted/20 p-3.5 space-y-2.5">
                <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground block">
                  Реквизиты клиники в бланке
                </span>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="col-span-2 space-y-1">
                    <Label className="text-[11px] text-muted-foreground">Юридическое наименование</Label>
                    <Input
                      value={settings.legalName}
                      onChange={(e) => setSettings({ ...settings, legalName: e.target.value })}
                      className="h-7 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] text-muted-foreground">ИНН</Label>
                    <Input
                      value={settings.inn}
                      onChange={(e) => setSettings({ ...settings, inn: e.target.value })}
                      className="h-7 text-xs font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] text-muted-foreground">ОГРН</Label>
                    <Input
                      value={settings.ogrn}
                      onChange={(e) => setSettings({ ...settings, ogrn: e.target.value })}
                      className="h-7 text-xs font-mono"
                    />
                  </div>
                  <div className="col-span-2 space-y-1">
                    <Label className="text-[11px] text-muted-foreground">Юридический адрес</Label>
                    <Input
                      value={settings.legalAddress}
                      onChange={(e) => setSettings({ ...settings, legalAddress: e.target.value })}
                      className="h-7 text-xs"
                    />
                  </div>
                </div>
              </div>

              <Button onClick={saveSettings} disabled={saving} className="w-full text-xs font-semibold gap-1.5 shadow-xs">
                <Save className="size-3.5" /> Сохранить фирменное оформление
              </Button>
            </CardContent>
          </Card>

          {/* Живой предпросмотр листа бланка */}
          <Card className="border-border/60 shadow-xs overflow-hidden">
            <CardHeader className="pb-2 flex flex-row items-center justify-between border-b border-border/40">
              <div>
                <CardTitle className="text-sm font-semibold">Интерактивный образец А4</CardTitle>
                <CardDescription className="text-xs">
                  Мгновенно отображает цвет акцентной полосы, шапку и подвал клиники
                </CardDescription>
              </div>
              <span className="rounded-full bg-primary/10 border border-primary/20 px-2.5 py-0.5 font-mono text-[10px] text-primary font-bold">
                [ЖИВОЙ ОБРАЗЕЦ]
              </span>
            </CardHeader>
            <CardContent className="p-4 sm:p-6 bg-muted/40 flex justify-center overflow-x-auto">
              <iframe
                title="Живой образец фирменного бланка"
                sandbox=""
                srcDoc={sampleBrandingPreview}
                className="w-full max-w-[760px] h-[750px] rounded-sm bg-white shadow-xl border border-zinc-200"
              />
            </CardContent>
          </Card>
        </div>
      )}

      {/* МОДАЛЬНОЕ ОКНО: ИСТОРИЯ ВЕРСИЙ */}
      <AlertDialog open={versionsModalOpen} onOpenChange={setVersionsModalOpen}>
        <AlertDialogContent className="sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base font-semibold flex items-center gap-2">
              <History className="size-4 text-primary" /> История версий шаблона
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs">
              Все изменения шаблона фиксируются версиями. Выданные пациентам документы сохраняют снимок версии на момент
              печати.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-2 py-2 max-h-72 overflow-y-auto pr-1">
            {versions.length === 0 ? (
              <p className="text-center py-6 text-xs text-muted-foreground">История версий пуста</p>
            ) : (
              versions.map((v) => (
                <div
                  key={v.version}
                  className="p-2.5 rounded-lg border border-border/60 bg-muted/20 flex items-center justify-between text-xs"
                >
                  <div>
                    <span className="font-semibold text-foreground block">
                      Версия {v.version} · {formatLabel(v.format)}
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      {v.createdAt ? new Date(v.createdAt).toLocaleString('ru-RU') : 'Ранее'}
                    </span>
                  </div>
                  <span
                    className={cn(
                      'px-2 py-0.5 rounded-md text-[11px] font-medium',
                      v.approvalStatus === 'approved'
                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25'
                        : 'bg-zinc-500/10 text-zinc-600 dark:text-zinc-400 border border-zinc-500/20',
                    )}
                  >
                    {v.approvalStatus === 'approved' ? 'Утверждена' : 'Черновик'}
                  </span>
                </div>
              ))
            )}
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setVersionsModalOpen(false)}>Закрыть</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
