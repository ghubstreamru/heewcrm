import { useEffect, useMemo, useRef, useState } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import {
  Archive,
  ArchiveRestore,
  Bold,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  Eye,
  FileText,
  Heading2,
  History,
  Italic,
  List,
  Loader2,
  Palette,
  Pencil,
  Plus,
  Printer,
  Redo2,
  Save,
  Trash2,
  Undo2,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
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
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  renderPrintDocumentHtml,
  type PrintPaperSize,
  type PrintStylePreset,
} from "@/lib/print-brand";

interface PrintSettings {
  legalName: string;
  inn: string;
  kpp: string;
  ogrn: string;
  legalAddress: string;
  phone: string;
  email: string;
  website: string;
  bankName: string;
  bik: string;
  settlementAccount: string;
  correspondentAccount: string;
  directorName: string;
  directorTitle: string;
  accentColor: string;
  logoDataUrl: string;
  stampDataUrl: string;
  signatureDataUrl: string;
  stylePreset: PrintStylePreset;
  paperSize: PrintPaperSize;
  showStamp: boolean;
  showFooterBrand: boolean;
  headerText: string;
  footerText: string;
}

type FormType =
  | "client"
  | "agreement"
  | "consent"
  | "invoice"
  | "medical_record"
  | "vaccination";
type DocumentFormat = "html" | "docx";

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
  approvalStatus: "draft" | "approved" | "archived";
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
  legalName: "",
  inn: "",
  kpp: "",
  ogrn: "",
  legalAddress: "",
  phone: "",
  email: "",
  website: "",
  bankName: "",
  bik: "",
  settlementAccount: "",
  correspondentAccount: "",
  directorName: "",
  directorTitle: "Главный врач",
  accentColor: "#111318",
  logoDataUrl: "",
  stampDataUrl: "",
  signatureDataUrl: "",
  stylePreset: "clinical",
  paperSize: "A4",
  showStamp: true,
  showFooterBrand: true,
  headerText: "",
  footerText: "",
};

const formTypes: Array<[FormType, string]> = [
  ["invoice", "Счёт и акт"],
  ["agreement", "Договор"],
  ["consent", "Согласие"],
  ["medical_record", "Медкарта"],
  ["vaccination", "Вакцинация"],
  ["client", "Карточка клиента"],
];

const stylePresets: Array<{
  id: PrintStylePreset;
  label: string;
  description: string;
}> = [
  {
    id: "clinical",
    label: "Клинический строгий",
    description: "Чистые линии, современный шрифт, акцентная шапка",
  },
  {
    id: "official",
    label: "Официальный бланк",
    description: "Классическая типографика с засечками и двойной линией",
  },
  {
    id: "compact",
    label: "Компактный",
    description: "Плотная вёрстка с узкими полями для 1 страницы",
  },
];

const accentSwatches = [
  { color: "#111318", label: "Графит" },
  { color: "#0F766E", label: "Клинический teal" },
  { color: "#1E3A8A", label: "Классический синий" },
  { color: "#7C2D12", label: "Тёплый бордо" },
];

const primaryBtn =
  "inline-flex h-[34px] shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#111318] px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-[#232732] disabled:cursor-not-allowed disabled:opacity-45";
const outlineBtn =
  "inline-flex h-[34px] shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#E4E7EC] bg-white px-3 text-[13px] font-medium text-[#111318] transition-colors hover:bg-[#F9FAFB] disabled:cursor-not-allowed disabled:opacity-45";
const dangerBtn =
  "inline-flex h-[34px] shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#FECDCA] bg-[#FEF3F2] px-3 text-[13px] font-medium text-[#B42318] transition-colors hover:bg-[#FEE4E2] disabled:cursor-not-allowed disabled:opacity-45";

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", ...options });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || "Ошибка запроса");
  return payload;
}

function typeLabel(value: FormType) {
  return formTypes.find(([key]) => key === value)?.[1] || value;
}

function PrintSelect({
  value,
  onChange,
  options,
  ariaLabel,
  disabled,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("relative inline-flex w-full items-center", className)}>
      <select
        aria-label={ariaLabel}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        style={{
          appearance: "none",
          WebkitAppearance: "none",
          MozAppearance: "none",
          backgroundImage: "none",
        }}
        className="h-[34px] w-full truncate appearance-none rounded-lg border border-[#E4E7EC] bg-white py-0 pr-8 pl-3 text-[13px] whitespace-nowrap text-[#111318] outline-none focus:border-[#111318] disabled:bg-[#F9FAFB] disabled:text-[#868C98]"
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-2.5 size-4 text-[#868C98]" />
    </div>
  );
}

function ImageUploadBox({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint: string;
  value: string;
  onChange: (dataUrl: string) => void;
}) {
  const handleFile = (file?: File) => {
    if (!file) return;
    if (file.size > 1_200_000) {
      toast.error("Файл слишком большой (максимум 1.2 МБ)");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => onChange(String(reader.result || ""));
    reader.readAsDataURL(file);
  };

  return (
    <div className="rounded-[10px] border border-[#E4E7EC] bg-[#FAFBFB] p-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-[12.5px] font-medium text-[#111318]">{label}</div>
          <div className="text-[11.5px] text-[#868C98]">{hint}</div>
        </div>
        {value && (
          <button
            type="button"
            onClick={() => onChange("")}
            aria-label={`Удалить ${label}`}
            className="inline-flex size-6 cursor-pointer items-center justify-center rounded-md text-[#868C98] hover:bg-[#EEF0F3] hover:text-[#B42318]"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>
      <div className="mt-2.5 flex items-center gap-3">
        {value ? (
          <img
            src={value}
            alt={label}
            className="h-12 max-w-[120px] rounded border border-[#E4E7EC] bg-white object-contain p-1"
          />
        ) : (
          <div className="flex h-12 w-24 items-center justify-center rounded border border-dashed border-[#D0D5DD] bg-white text-[11px] text-[#868C98]">
            Не загружен
          </div>
        )}
        <label className={cn(outlineBtn, "h-8 px-2.5 text-[12px]")}>
          <Upload className="size-3.5" />
          {value ? "Заменить" : "Загрузить"}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,image/svg+xml"
            className="hidden"
            onChange={(e) => handleFile(e.target.files?.[0])}
          />
        </label>
      </div>
    </div>
  );
}

export function PrintTemplatesPage() {
  const [activeTab, setActiveTab] = useState<"branding" | "templates">("branding");
  const [settings, setSettings] = useState<PrintSettings>(emptySettings);
  const [templates, setTemplates] = useState<DocumentTemplate[]>([]);
  const [versions, setVersions] = useState<TemplateVersion[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [previewSampleId, setPreviewSampleId] = useState<number>(0);
  const [name, setName] = useState("");
  const [formType, setFormType] = useState<FormType>("invoice");
  const [format, setFormat] = useState<DocumentFormat>("html");
  const [docxTemplateBase64, setDocxTemplateBase64] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [templateViewMode, setTemplateViewMode] = useState<"edit" | "preview">("preview");
  const [withSampleData, setWithSampleData] = useState(true);
  const [activeVarCategory, setActiveVarCategory] = useState("Счёт");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editorRevision, setEditorRevision] = useState(0);
  const [variableItems, setVariableItems] = useState<DocumentVariable[]>([]);

  const brandingPreviewIframeRef = useRef<HTMLIFrameElement | null>(null);
  const templatePreviewIframeRef = useRef<HTMLIFrameElement | null>(null);

  const selected = templates.find((item) => item.id === selectedId) || null;

  const editor = useEditor({
    extensions: [StarterKit.configure({ heading: { levels: [1, 2, 3] } })],
    content: "<p>Выберите шаблон</p>",
    onUpdate: () => setEditorRevision((current) => current + 1),
    editorProps: {
      attributes: {
        class: "tiptap min-h-[420px] p-6 text-[14px] leading-relaxed outline-none",
      },
    },
  });

  const load = async (preferredId?: number) => {
    const [settingsData, templatesData, variablesData] = await Promise.all([
      api<{ settings: Partial<PrintSettings> }>("/api/print-settings"),
      api<{ items: DocumentTemplate[] }>("/api/document-templates"),
      api<{ items: DocumentVariable[] }>("/api/document-variables").catch(
        () => null,
      ),
    ]);
    setSettings({ ...emptySettings, ...settingsData.settings });
    setTemplates(templatesData.items);
    if (variablesData?.items?.length) setVariableItems(variablesData.items);
    setSelectedId((current) => {
      const target = preferredId ?? current;
      return templatesData.items.some((item) => item.id === target)
        ? target
        : templatesData.items.find((item) => item.isActive)?.id ||
            templatesData.items[0]?.id ||
            null;
    });
    setPreviewSampleId((current) => {
      if (current && templatesData.items.some((t) => t.id === current)) {
        return current;
      }
      return (
        templatesData.items.find(
          (t) =>
            t.isSystem === 1 &&
            t.formType === "invoice" &&
            t.name.toLowerCase().startsWith("сч"),
        )?.id ||
        templatesData.items.find(
          (t) => t.isSystem === 1 && t.formType === "invoice",
        )?.id ||
        templatesData.items[0]?.id ||
        0
      );
    });
  };

  useEffect(() => {
    load()
      .catch((error) => toast.error(error.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!selected || !editor) return;
    setName(selected.name);
    setFormType(selected.formType);
    setFormat(selected.format || "html");
    setDocxTemplateBase64(selected.docxTemplateBase64 || "");
    editor.commands.setContent(selected.contentHtml || "<p></p>");
    const editable =
      !selected.isSystem && selected.isActive === 1 && selected.format !== "docx";
    editor.setEditable(editable);
    if (selected.isSystem) setTemplateViewMode("preview");
    setEditorRevision((current) => current + 1);
    api<{ items: TemplateVersion[] }>(
      `/api/document-templates/${selected.id}/versions`,
    )
      .then((data) => setVersions(data.items))
      .catch(() => setVersions([]));
  }, [editor, selectedId, selected]);

  const brandingPreviewTemplate =
    templates.find((t) => t.id === previewSampleId) || templates[0] || null;

  const brandingPreviewHtml = useMemo(() => {
    const content =
      brandingPreviewTemplate?.contentHtml ||
      "<h1>Пример документа</h1><p>Выберите шаблон для предпросмотра.</p>";
    return renderPrintDocumentHtml({
      title: brandingPreviewTemplate?.name || "Предпросмотр",
      content,
      branding: settings,
      withSampleData: true,
    });
  }, [brandingPreviewTemplate, settings]);

  const templatePreviewHtml = useMemo(() => {
    void editorRevision;
    const html = selected?.isSystem
      ? selected.contentHtml
      : editor?.getHTML() || selected?.contentHtml || "";
    return renderPrintDocumentHtml({
      title: name || "Предпросмотр",
      content: html,
      branding: settings,
      withSampleData,
    });
  }, [editor, editorRevision, settings, name, selected, withSampleData]);

  const variableCategories = useMemo(() => {
    const set = new Set<string>();
    for (const v of variableItems) set.add(v.category);
    return Array.from(set);
  }, [variableItems]);

  const visibleTemplates = useMemo(
    () =>
      templates.filter((t) => (showArchived ? true : t.isActive === 1)),
    [templates, showArchived],
  );

  const saveSettings = async () => {
    setSaving(true);
    try {
      await api("/api/print-settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      });
      toast.success("Настройки печати сохранены");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Ошибка сохранения");
    } finally {
      setSaving(false);
    }
  };

  const createTemplate = async () => {
    try {
      const created = await api<{ id: number }>("/api/document-templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Новая печатная форма",
          formType: "invoice",
          format: "html",
          contentHtml:
            "<h1>Заголовок документа</h1><p>Клиент: {{client.full_name}}</p><p>Питомец: {{pet.alias}}</p>",
        }),
      });
      await load(created.id);
      setTemplateViewMode("edit");
      toast.success("Создан черновик печатной формы");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось создать");
    }
  };

  const duplicateTemplate = async (sourceId: number) => {
    try {
      const copy = await api<{ id: number }>(
        `/api/document-templates/${sourceId}/duplicate`,
        { method: "POST" },
      );
      await load(copy.id);
      setTemplateViewMode("edit");
      toast.success("Создана редактируемая копия шаблона");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Ошибка копирования");
    }
  };

  const saveTemplate = async () => {
    if (!selected || selected.isSystem || !editor) return;
    setSaving(true);
    try {
      await api(`/api/document-templates/${selected.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          formType,
          format,
          contentHtml: editor.getHTML(),
          docxTemplateBase64,
        }),
      });
      toast.success("Версия шаблона сохранена");
      await load(selected.id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Ошибка сохранения");
    } finally {
      setSaving(false);
    }
  };

  const mutateTemplate = async (action: "approve" | "archive" | "restore") => {
    if (!selected) return;
    try {
      await api(`/api/document-templates/${selected.id}/${action}`, {
        method: "POST",
      });
      toast.success(
        action === "approve"
          ? "Версия утверждена клиникой"
          : action === "archive"
            ? "Форма перенесена в архив"
            : "Форма восстановлена",
      );
      await load(selected.id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Операция не выполнена");
    }
  };

  const deleteTemplate = async () => {
    if (!selected || selected.isSystem) return;
    try {
      await api(`/api/document-templates/${selected.id}`, { method: "DELETE" });
      toast.success("Форма удалена");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Ошибка удаления");
    }
  };

  const handleDocxUpload = (file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      setDocxTemplateBase64(result.includes(",") ? result.split(",")[1] : result);
      toast.success(`Файл «${file.name}» загружен — нажмите «Сохранить»`);
    };
    reader.readAsDataURL(file);
  };

  if (loading) {
    return (
      <div className="flex min-h-[320px] items-center justify-center">
        <Loader2 className="size-5 animate-spin text-[#868C98]" />
      </div>
    );
  }

  return (
    <div className="w-full max-w-none space-y-4">
      {/* 1-line Heew v3 header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4">
          <h1 className="font-heading text-[21px] leading-tight font-semibold tracking-[-0.025em] text-[#111318]">
            Печатные формы и бланк
          </h1>
          <div className="flex items-center gap-0.5 rounded-[10px] bg-[#ECEEF2] p-1">
            <button
              type="button"
              onClick={() => setActiveTab("branding")}
              className={cn(
                "flex h-7 cursor-pointer items-center gap-1.5 rounded-[7px] px-3 text-[13px] font-medium transition-colors",
                activeTab === "branding"
                  ? "bg-white text-[#111318] shadow-[0_1px_2px_rgba(16,24,40,0.06)]"
                  : "text-[#525866] hover:text-[#111318]",
              )}
            >
              <Palette className="size-3.5 opacity-75" />
              Оформление и реквизиты
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("templates")}
              className={cn(
                "flex h-7 cursor-pointer items-center gap-1.5 rounded-[7px] px-3 text-[13px] font-medium transition-colors",
                activeTab === "templates"
                  ? "bg-white text-[#111318] shadow-[0_1px_2px_rgba(16,24,40,0.06)]"
                  : "text-[#525866] hover:text-[#111318]",
              )}
            >
              <FileText className="size-3.5 opacity-75" />
              Шаблоны документов
              <span className="rounded bg-white/70 px-1.5 text-[11px] tabular-nums">
                {templates.length}
              </span>
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {activeTab === "branding" ? (
            <button
              type="button"
              className={primaryBtn}
              disabled={saving}
              onClick={() => void saveSettings()}
            >
              <Save className="size-4" />
              Сохранить настройки
            </button>
          ) : (
            <button
              type="button"
              className={primaryBtn}
              onClick={() => void createTemplate()}
            >
              <Plus className="size-4" />
              Новый шаблон
            </button>
          )}
        </div>
      </div>

      {/* TAB 1: BRANDING & REQUISITES */}
      {activeTab === "branding" && (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(420px,0.95fr)]">
          {/* Left Settings Form */}
          <div className="space-y-4">
            {/* Style Preset & Format */}
            <section className="rounded-[12px] border border-[#E4E7EC] bg-white p-4">
              <h2 className="font-heading text-[14.5px] font-semibold text-[#111318]">
                Стиль бланка и формат бумаги
              </h2>
              <div className="mt-3 grid gap-2.5 sm:grid-cols-3">
                {stylePresets.map((preset) => {
                  const active = settings.stylePreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() =>
                        setSettings({ ...settings, stylePreset: preset.id })
                      }
                      className={cn(
                        "cursor-pointer rounded-[10px] border p-3 text-left transition-colors",
                        active
                          ? "border-[#111318] bg-[#FAFBFB]"
                          : "border-[#E4E7EC] bg-white hover:bg-[#FAFBFB]",
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-semibold text-[#111318]">
                          {preset.label}
                        </span>
                        <span
                          className={cn(
                            "size-2 rounded-full",
                            active ? "bg-[#0F766E]" : "bg-[#E4E7EC]",
                          )}
                        />
                      </div>
                      <p className="mt-1 text-[11.5px] leading-snug text-[#868C98]">
                        {preset.description}
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="mt-4 grid gap-4 border-t border-[#EEF0F3] pt-4 sm:grid-cols-2">
                <div>
                  <span className="mb-1.5 block text-[12.5px] font-medium text-[#525866]">
                    Акцентный цвет
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    {accentSwatches.map((swatch) => (
                      <button
                        key={swatch.color}
                        type="button"
                        title={swatch.label}
                        onClick={() =>
                          setSettings({ ...settings, accentColor: swatch.color })
                        }
                        className={cn(
                          "size-7 cursor-pointer rounded-full border-2 transition-transform hover:scale-105",
                          settings.accentColor.toLowerCase() ===
                            swatch.color.toLowerCase()
                            ? "border-[#0F766E] ring-2 ring-[#0F766E]/25"
                            : "border-white ring-1 ring-[#E4E7EC]",
                        )}
                        style={{ backgroundColor: swatch.color }}
                      />
                    ))}
                    <input
                      type="color"
                      aria-label="Свой цвет акцента"
                      value={settings.accentColor}
                      onChange={(e) =>
                        setSettings({ ...settings, accentColor: e.target.value })
                      }
                      className="h-7 w-9 cursor-pointer rounded border border-[#E4E7EC] bg-white p-0.5"
                    />
                  </div>
                </div>
                <div>
                  <span className="mb-1.5 block text-[12.5px] font-medium text-[#525866]">
                    Формат листа по умолчанию
                  </span>
                  <div className="flex gap-2">
                    {(["A4", "A5"] as const).map((size) => (
                      <button
                        key={size}
                        type="button"
                        onClick={() =>
                          setSettings({ ...settings, paperSize: size })
                        }
                        className={cn(
                          "h-[34px] flex-1 cursor-pointer rounded-lg border text-[13px] font-medium transition-colors",
                          settings.paperSize === size
                            ? "border-[#111318] bg-[#111318] text-white"
                            : "border-[#E4E7EC] bg-white text-[#525866] hover:bg-[#FAFBFB]",
                        )}
                      >
                        {size}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap gap-4 border-t border-[#EEF0F3] pt-3.5 text-[13px] text-[#525866]">
                <label className="inline-flex cursor-pointer items-center gap-2 select-none">
                  <input
                    type="checkbox"
                    checked={settings.showStamp}
                    onChange={(e) =>
                      setSettings({ ...settings, showStamp: e.target.checked })
                    }
                    className="size-4 accent-[#111318]"
                  />
                  Отображать печать и подпись по умолчанию
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2 select-none">
                  <input
                    type="checkbox"
                    checked={settings.showFooterBrand}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        showFooterBrand: e.target.checked,
                      })
                    }
                    className="size-4 accent-[#111318]"
                  />
                  Показывать «Heew CRM» в подвале
                </label>
              </div>
            </section>

            {/* Logo, Stamp, Signature */}
            <section className="rounded-[12px] border border-[#E4E7EC] bg-white p-4">
              <h2 className="font-heading text-[14.5px] font-semibold text-[#111318]">
                Логотип, печать и факсимиле подписи
              </h2>
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                <ImageUploadBox
                  label="Логотип клиники"
                  hint="PNG / SVG для шапки"
                  value={settings.logoDataUrl}
                  onChange={(logoDataUrl) =>
                    setSettings({ ...settings, logoDataUrl })
                  }
                />
                <ImageUploadBox
                  label="Печать клиники"
                  hint="PNG с прозрачным фоном"
                  value={settings.stampDataUrl}
                  onChange={(stampDataUrl) =>
                    setSettings({ ...settings, stampDataUrl })
                  }
                />
                <ImageUploadBox
                  label="Подпись руководителя"
                  hint="PNG с прозрачным фоном"
                  value={settings.signatureDataUrl}
                  onChange={(signatureDataUrl) =>
                    setSettings({ ...settings, signatureDataUrl })
                  }
                />
              </div>
            </section>

            {/* Legal Requisites */}
            <section className="rounded-[12px] border border-[#E4E7EC] bg-white p-4">
              <h2 className="font-heading text-[14.5px] font-semibold text-[#111318]">
                Юридические реквизиты и подписант
              </h2>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[12.5px] font-medium text-[#525866]">
                    Юридическое название
                  </label>
                  <Input
                    className="h-[34px]"
                    value={settings.legalName}
                    onChange={(e) =>
                      setSettings({ ...settings, legalName: e.target.value })
                    }
                    placeholder="ООО «Ветеринарный центр Айболит»"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12.5px] font-medium text-[#525866]">
                    ИНН
                  </label>
                  <Input
                    className="h-[34px] tabular-nums"
                    value={settings.inn}
                    onChange={(e) =>
                      setSettings({ ...settings, inn: e.target.value })
                    }
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12.5px] font-medium text-[#525866]">
                    КПП
                  </label>
                  <Input
                    className="h-[34px] tabular-nums"
                    value={settings.kpp}
                    onChange={(e) =>
                      setSettings({ ...settings, kpp: e.target.value })
                    }
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12.5px] font-medium text-[#525866]">
                    ОГРН / ОГРНИП
                  </label>
                  <Input
                    className="h-[34px] tabular-nums"
                    value={settings.ogrn}
                    onChange={(e) =>
                      setSettings({ ...settings, ogrn: e.target.value })
                    }
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12.5px] font-medium text-[#525866]">
                    Телефон
                  </label>
                  <Input
                    className="h-[34px]"
                    value={settings.phone}
                    onChange={(e) =>
                      setSettings({ ...settings, phone: e.target.value })
                    }
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[12.5px] font-medium text-[#525866]">
                    Юридический адрес
                  </label>
                  <Input
                    className="h-[34px]"
                    value={settings.legalAddress}
                    onChange={(e) =>
                      setSettings({ ...settings, legalAddress: e.target.value })
                    }
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12.5px] font-medium text-[#525866]">
                    Email
                  </label>
                  <Input
                    className="h-[34px]"
                    value={settings.email}
                    onChange={(e) =>
                      setSettings({ ...settings, email: e.target.value })
                    }
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12.5px] font-medium text-[#525866]">
                    Сайт
                  </label>
                  <Input
                    className="h-[34px]"
                    value={settings.website}
                    onChange={(e) =>
                      setSettings({ ...settings, website: e.target.value })
                    }
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12.5px] font-medium text-[#525866]">
                    Должность подписанта
                  </label>
                  <Input
                    className="h-[34px]"
                    value={settings.directorTitle}
                    onChange={(e) =>
                      setSettings({ ...settings, directorTitle: e.target.value })
                    }
                    placeholder="Главный врач"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12.5px] font-medium text-[#525866]">
                    ФИО подписанта
                  </label>
                  <Input
                    className="h-[34px]"
                    value={settings.directorName}
                    onChange={(e) =>
                      setSettings({ ...settings, directorName: e.target.value })
                    }
                    placeholder="Смирнова А. В."
                  />
                </div>
              </div>
            </section>

            {/* Bank Requisites & Header/Footer */}
            <section className="rounded-[12px] border border-[#E4E7EC] bg-white p-4">
              <h2 className="font-heading text-[14.5px] font-semibold text-[#111318]">
                Банковские реквизиты и колонтитулы
              </h2>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[12.5px] font-medium text-[#525866]">
                    Наименование банка
                  </label>
                  <Input
                    className="h-[34px]"
                    value={settings.bankName}
                    onChange={(e) =>
                      setSettings({ ...settings, bankName: e.target.value })
                    }
                    placeholder="АО «ТБанк»"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12.5px] font-medium text-[#525866]">
                    БИК
                  </label>
                  <Input
                    className="h-[34px] tabular-nums"
                    value={settings.bik}
                    onChange={(e) =>
                      setSettings({ ...settings, bik: e.target.value })
                    }
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12.5px] font-medium text-[#525866]">
                    Расчётный счёт (р/с)
                  </label>
                  <Input
                    className="h-[34px] tabular-nums"
                    value={settings.settlementAccount}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        settlementAccount: e.target.value,
                      })
                    }
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12.5px] font-medium text-[#525866]">
                    Корреспондентский счёт (к/с)
                  </label>
                  <Input
                    className="h-[34px] tabular-nums"
                    value={settings.correspondentAccount}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        correspondentAccount: e.target.value,
                      })
                    }
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12.5px] font-medium text-[#525866]">
                    Текст под шапкой
                  </label>
                  <Textarea
                    rows={2}
                    value={settings.headerText}
                    onChange={(e) =>
                      setSettings({ ...settings, headerText: e.target.value })
                    }
                    placeholder="Например, Лицензия №ЛО-77-01-000000"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12.5px] font-medium text-[#525866]">
                    Текст в подвале
                  </label>
                  <Textarea
                    rows={2}
                    value={settings.footerText}
                    onChange={(e) =>
                      setSettings({ ...settings, footerText: e.target.value })
                    }
                    placeholder="По умолчанию подставляются реквизиты и контакты"
                  />
                </div>
              </div>
            </section>
          </div>

          {/* Right Sticky Live A4 Preview */}
          <div className="sticky top-4 overflow-hidden rounded-[12px] border border-[#E4E7EC] bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EEF0F3] px-4 py-3">
              <div className="flex items-center gap-2">
                <span className="font-heading text-[14px] font-semibold text-[#111318]">
                  Живой предпросмотр ({settings.paperSize})
                </span>
              </div>
              <div className="flex items-center gap-2">
                <PrintSelect
                  ariaLabel="Образец документа"
                  className="w-52"
                  value={previewSampleId ? String(previewSampleId) : ""}
                  onChange={(v) => setPreviewSampleId(Number(v))}
                  options={templates
                    .filter((t) => t.isActive === 1 && t.format === "html")
                    .map((t) => ({ value: String(t.id), label: t.name }))}
                />
                <button
                  type="button"
                  className={outlineBtn}
                  onClick={() => {
                    const win = brandingPreviewIframeRef.current?.contentWindow;
                    if (win) {
                      win.focus();
                      win.print();
                    }
                  }}
                >
                  <Printer className="size-3.5" />
                  Тест
                </button>
              </div>
            </div>
            <div className="max-h-[82vh] overflow-y-auto bg-[#ECEEF2] p-4">
              <div className="mx-auto overflow-hidden rounded-[6px] border border-[#D4D7DE] bg-white shadow-[0_6px_18px_rgba(16,24,40,0.08)]">
                <iframe
                  ref={brandingPreviewIframeRef}
                  title="Живой предпросмотр бланка"
                  srcDoc={brandingPreviewHtml}
                  className="block h-[820px] w-full bg-white"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: DOCUMENT TEMPLATES */}
      {activeTab === "templates" && (
        <div className="grid items-start gap-4 md:grid-cols-[260px_minmax(0,1fr)]">
          {/* Template List */}
          <aside className="overflow-hidden rounded-[12px] border border-[#E4E7EC] bg-white">
            <div className="flex items-center justify-between border-b border-[#EEF0F3] px-3.5 py-2.5">
              <span className="text-[12.5px] font-semibold text-[#111318]">
                Формы ({visibleTemplates.length})
              </span>
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11.5px] text-[#525866]">
                <input
                  type="checkbox"
                  checked={showArchived}
                  onChange={(e) => setShowArchived(e.target.checked)}
                  className="size-3.5 accent-[#111318]"
                />
                Архив
              </label>
            </div>
            <div className="max-h-[75vh] divide-y divide-[#EEF0F3] overflow-y-auto">
              {visibleTemplates.map((item) => {
                const active = item.id === selectedId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className={cn(
                      "w-full cursor-pointer px-3.5 py-2.5 text-left transition-colors",
                      active ? "bg-[#F4F5F7]" : "bg-white hover:bg-[#FAFBFB]",
                    )}
                  >
                    <div className="truncate text-[13px] font-medium text-[#111318]">
                      {item.name}
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2 text-[11.5px] text-[#868C98]">
                      <span>{typeLabel(item.formType)}</span>
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 font-medium",
                          item.isSystem
                            ? "text-[#0F766E]"
                            : item.approvalStatus === "approved"
                              ? "text-[#0F766E]"
                              : item.isActive === 0
                                ? "text-[#B42318]"
                                : "text-[#525866]",
                        )}
                      >
                        <span
                          className={cn(
                            "size-1.5 rounded-full",
                            item.isSystem || item.approvalStatus === "approved"
                              ? "bg-[#0F766E]"
                              : item.isActive === 0
                                ? "bg-[#B42318]"
                                : "bg-[#98A2B3]",
                          )}
                        />
                        {item.isSystem
                          ? "Базовая"
                          : item.isActive === 0
                            ? "Архив"
                            : item.approvalStatus === "approved"
                              ? `v${item.version} · Утв.`
                              : `v${item.version} · Черновик`}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Template Editor / Preview */}
          {selected ? (
            <div className="space-y-4">
              <div className="rounded-[12px] border border-[#E4E7EC] bg-white p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="grid flex-1 gap-3 sm:grid-cols-3">
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-[11.5px] font-medium text-[#868C98]">
                        Название шаблона
                      </label>
                      <Input
                        className="h-[34px]"
                        value={name}
                        disabled={Boolean(selected.isSystem)}
                        onChange={(e) => setName(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11.5px] font-medium text-[#868C98]">
                        Раздел / тип
                      </label>
                      <PrintSelect
                        ariaLabel="Тип формы"
                        value={formType}
                        disabled={Boolean(selected.isSystem)}
                        onChange={(v) => setFormType(v as FormType)}
                        options={formTypes.map(([value, label]) => ({
                          value,
                          label,
                        }))}
                      />
                    </div>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#EEF0F3] pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-0.5 rounded-lg bg-[#ECEEF2] p-0.5">
                      <button
                        type="button"
                        onClick={() => setTemplateViewMode("preview")}
                        className={cn(
                          "flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-[12.5px] font-medium",
                          templateViewMode === "preview"
                            ? "bg-white text-[#111318]"
                            : "text-[#525866]",
                        )}
                      >
                        <Eye className="size-3.5" />
                        Предпросмотр A4
                      </button>
                      {!selected.isSystem && (
                        <button
                          type="button"
                          onClick={() => setTemplateViewMode("edit")}
                          className={cn(
                            "flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-[12.5px] font-medium",
                            templateViewMode === "edit"
                              ? "bg-white text-[#111318]"
                              : "text-[#525866]",
                          )}
                        >
                          <Pencil className="size-3.5" />
                          Редактор
                        </button>
                      )}
                    </div>
                    {templateViewMode === "preview" && (
                      <label className="inline-flex cursor-pointer items-center gap-1.5 text-[12px] text-[#525866]">
                        <input
                          type="checkbox"
                          checked={withSampleData}
                          onChange={(e) => setWithSampleData(e.target.checked)}
                          className="size-3.5 accent-[#111318]"
                        />
                        С демо-данными
                      </label>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      className={outlineBtn}
                      onClick={() => void duplicateTemplate(selected.id)}
                    >
                      <Copy className="size-3.5" />
                      {selected.isSystem ? "Создать свою копию" : "Дублировать"}
                    </button>
                    {!selected.isSystem && selected.isActive === 1 && (
                      <>
                        <button
                          type="button"
                          className={outlineBtn}
                          onClick={() => void mutateTemplate("approve")}
                        >
                          <CheckCircle2 className="size-3.5 text-[#0F766E]" />
                          Утвердить
                        </button>
                        <button
                          type="button"
                          className={outlineBtn}
                          onClick={() => void mutateTemplate("archive")}
                        >
                          <Archive className="size-3.5" />
                          В архив
                        </button>
                        <button
                          type="button"
                          className={primaryBtn}
                          disabled={saving}
                          onClick={() => void saveTemplate()}
                        >
                          <Save className="size-3.5" />
                          Сохранить
                        </button>
                      </>
                    )}
                    {!selected.isSystem && selected.isActive === 0 && (
                      <button
                        type="button"
                        className={outlineBtn}
                        onClick={() => void mutateTemplate("restore")}
                      >
                        <ArchiveRestore className="size-3.5" />
                        Восстановить
                      </button>
                    )}
                    {!selected.isSystem && selected.issuedCount === 0 && (
                      <AlertDialog>
                        <AlertDialogTrigger
                          render={
                            <button type="button" className={dangerBtn}>
                              <Trash2 className="size-3.5" />
                            </button>
                          }
                        />
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Удалить шаблон?</AlertDialogTitle>
                            <AlertDialogDescription>
                              Шаблон «{selected.name}» будет удалён без
                              возможности восстановления.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Отмена</AlertDialogCancel>
                            <AlertDialogAction onClick={() => void deleteTemplate()}>
                              Удалить
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    )}
                  </div>
                </div>

                {selected.isSystem === 1 && (
                  <p className="mt-3 rounded-lg border border-[#E4E7EC] bg-[#FAFBFB] px-3 py-2 text-[12.5px] text-[#525866]">
                    Системный шаблон готов к печати «из коробки». Чтобы изменить
                    текст под свою клинику, нажмите «Создать свою копию».
                  </p>
                )}
              </div>

              {templateViewMode === "preview" ? (
                <div className="overflow-hidden rounded-[12px] border border-[#E4E7EC] bg-white">
                  <div className="flex items-center justify-between border-b border-[#EEF0F3] px-4 py-2.5">
                    <span className="text-[12.5px] font-medium text-[#525866]">
                      Предпросмотр документа ({settings.paperSize})
                    </span>
                    <button
                      type="button"
                      className={outlineBtn}
                      onClick={() => {
                        const win = templatePreviewIframeRef.current?.contentWindow;
                        if (win) {
                          win.focus();
                          win.print();
                        }
                      }}
                    >
                      <Printer className="size-3.5" />
                      Пробная печать
                    </button>
                  </div>
                  <div className="bg-[#ECEEF2] p-5">
                    <div className="mx-auto max-w-[820px] overflow-hidden rounded-[6px] border border-[#D4D7DE] bg-white shadow-[0_6px_18px_rgba(16,24,40,0.08)]">
                      <iframe
                        ref={templatePreviewIframeRef}
                        title="Предпросмотр шаблона"
                        srcDoc={templatePreviewHtml}
                        className="block h-[860px] w-full bg-white"
                      />
                    </div>
                  </div>
                </div>
              ) : format === "docx" ? (
                <div className="rounded-[12px] border border-[#E4E7EC] bg-white p-5">
                  <h3 className="font-heading text-[14.5px] font-semibold text-[#111318]">
                    Шаблон Microsoft Word (.docx)
                  </h3>
                  <p className="mt-1 text-[13px] text-[#525866]">
                    Скачайте стартовый файл, отредактируйте в Word с
                    переменными вида <code>{"{{client.full_name}}"}</code> и
                    загрузите обратно.
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <a
                      href="/api/document-templates/starter-docx"
                      className={outlineBtn}
                    >
                      <Download className="size-3.5" />
                      Скачать стартовый .docx
                    </a>
                    <label className={primaryBtn}>
                      <Upload className="size-3.5" />
                      Загрузить .docx
                      <input
                        type="file"
                        accept=".docx"
                        className="hidden"
                        onChange={(e) => handleDocxUpload(e.target.files?.[0])}
                      />
                    </label>
                  </div>
                </div>
              ) : (
                <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_280px]">
                  <div className="overflow-hidden rounded-[12px] border border-[#E4E7EC] bg-white">
                    <div className="flex flex-wrap items-center gap-1 border-b border-[#EEF0F3] bg-[#FAFBFB] px-3 py-2">
                      <button
                        type="button"
                        className="inline-flex size-7 cursor-pointer items-center justify-center rounded hover:bg-[#ECEEF2]"
                        onClick={() => editor?.chain().focus().toggleBold().run()}
                        title="Жирный"
                      >
                        <Bold className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        className="inline-flex size-7 cursor-pointer items-center justify-center rounded hover:bg-[#ECEEF2]"
                        onClick={() => editor?.chain().focus().toggleItalic().run()}
                        title="Курсив"
                      >
                        <Italic className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        className="inline-flex size-7 cursor-pointer items-center justify-center rounded hover:bg-[#ECEEF2]"
                        onClick={() =>
                          editor?.chain().focus().toggleHeading({ level: 2 }).run()
                        }
                        title="Заголовок"
                      >
                        <Heading2 className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        className="inline-flex size-7 cursor-pointer items-center justify-center rounded hover:bg-[#ECEEF2]"
                        onClick={() =>
                          editor?.chain().focus().toggleBulletList().run()
                        }
                        title="Список"
                      >
                        <List className="size-3.5" />
                      </button>
                      <span className="mx-1 h-4 w-px bg-[#E4E7EC]" />
                      <button
                        type="button"
                        className="inline-flex size-7 cursor-pointer items-center justify-center rounded hover:bg-[#ECEEF2]"
                        onClick={() => editor?.chain().focus().undo().run()}
                        title="Отменить"
                      >
                        <Undo2 className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        className="inline-flex size-7 cursor-pointer items-center justify-center rounded hover:bg-[#ECEEF2]"
                        onClick={() => editor?.chain().focus().redo().run()}
                        title="Повторить"
                      >
                        <Redo2 className="size-3.5" />
                      </button>
                    </div>
                    <EditorContent editor={editor} />
                  </div>

                  {/* Variable Picker */}
                  <div className="rounded-[12px] border border-[#E4E7EC] bg-white p-3.5">
                    <h3 className="font-heading text-[13.5px] font-semibold text-[#111318]">
                      Переменные подстановки
                    </h3>
                    <div className="mt-2 flex flex-wrap gap-1">
                      {variableCategories.map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setActiveVarCategory(cat)}
                          className={cn(
                            "cursor-pointer rounded-md px-2 py-1 text-[11.5px] font-medium",
                            activeVarCategory === cat
                              ? "bg-[#111318] text-white"
                              : "bg-[#F2F4F7] text-[#525866] hover:text-[#111318]",
                          )}
                        >
                          {cat}
                        </button>
                      ))}
                    </div>
                    <div className="mt-2.5 max-h-[380px] space-y-1.5 overflow-y-auto">
                      {variableItems
                        .filter((v) => v.category === activeVarCategory)
                        .map((v) => (
                          <button
                            key={v.key}
                            type="button"
                            onClick={() =>
                              editor
                                ?.chain()
                                .focus()
                                .insertContent(`{{${v.key}}}`)
                                .run()
                            }
                            className="w-full cursor-pointer rounded-lg border border-[#EEF0F3] bg-[#FAFBFB] px-2.5 py-2 text-left transition-colors hover:border-[#111318] hover:bg-white"
                          >
                            <div className="text-[12px] font-medium text-[#111318]">
                              {v.label}
                            </div>
                            <div className="font-mono text-[11px] text-[#0F766E]">
                              {`{{${v.key}}}`}
                            </div>
                          </button>
                        ))}
                    </div>
                  </div>
                </div>
              )}

              {versions.length > 0 && (
                <div className="rounded-[12px] border border-[#E4E7EC] bg-white p-4">
                  <div className="flex items-center gap-2 text-[13px] font-semibold text-[#111318]">
                    <History className="size-4 text-[#868C98]" />
                    История версий ({versions.length})
                  </div>
                  <div className="mt-2 divide-y divide-[#EEF0F3] text-[12.5px]">
                    {versions.slice(0, 6).map((ver) => (
                      <div
                        key={ver.version}
                        className="flex items-center justify-between py-2 text-[#525866]"
                      >
                        <span>
                          Версия {ver.version} · {ver.name}
                        </span>
                        <span className="text-[#868C98] tabular-nums">
                          {ver.approvalStatus === "approved"
                            ? "Утверждена"
                            : "Черновик"}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
