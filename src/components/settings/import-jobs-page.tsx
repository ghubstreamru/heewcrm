import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  CloudUpload,
  Download,
  FileSpreadsheet,
  FileText,
  HelpCircle,
  Layers,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Upload,
  Wand2,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

type Sheet = {
  name: string;
  rowCount: number;
  columnCount: number;
  headers: string[];
  sampleRows?: string[][];
};

type Preview = {
  totalRows: number;
  validRows?: number;
  createCount: number;
  updateCount: number;
  errorCount: number;
  errors: Array<{ rowNumber: number; code?: string; message: string }>;
};

type Mapping = {
  columnIndex: number;
  kind: "field" | "relation";
  fieldCode?: string;
  relationCode?: string;
};

type Job = {
  id: string;
  status: string;
  progress: number;
  fileName: string;
  sizeBytes: number;
  format: string;
  phase: string;
  targetObjectCode?: string;
  selectedSheet?: string;
  mode?: string;
  matchFieldCode?: string;
  mapping?: Mapping[];
  preview?: Preview | null;
  batchId?: string | null;
  result: { sheets: Sheet[] } | null;
  error: { message: string } | null;
  createdAt: string;
};

type Field = {
  code: string;
  label: string;
  dataType: string;
  isRequired?: boolean;
  isUnique?: boolean;
  isProtected?: boolean;
  valueSource?: string;
};

type Schema = {
  code: string;
  label: string;
  fields: Field[];
  relations: Array<{ code: string; label: string }>;
};

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", ...options });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || payload.message || "Ошибка запроса");
  return payload;
}

const selectClass =
  "h-9 w-full rounded-xl border border-input bg-background px-3 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer";

const phases: Record<string, { label: string; badgeClass: string }> = {
  uploaded: { label: "Загружен", badgeClass: "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300" },
  configured: { label: "Настроен", badgeClass: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300" },
  previewed: { label: "Проверен (Dry-run)", badgeClass: "border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300" },
  completed: { label: "Импортирован", badgeClass: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" },
  rolled_back: { label: "Откачен", badgeClass: "border-zinc-500/30 bg-zinc-500/10 text-zinc-600 dark:text-zinc-400" },
};

/** Синонимы колонок для автоматического сопоставления */
const COLUMN_ALIASES: Record<string, string[]> = {
  full_name: ["фио", "имя", "клиент", "владелец", "пациент/владелец", "fullname", "full_name", "name", "фио владельца", "фамилия имя"],
  phone: ["телефон", "тел", "моб", "phone", "mobile", "номер", "номер телефона", "тел.", "моб.", "сотовый"],
  email: ["email", "e-mail", "почта", "эл. почта", "эл.почта", "mail"],
  city: ["город", "city", "населенный пункт", "г.", "город проживания"],
  address: ["адрес", "address", "улица", "адрес проживания", "прописка"],
  discount: ["скидка", "скидка %", "дисконт", "discount", "процент скидки", "скидка, %", "% скидки"],
  source: ["источник", "откуда узнал", "реклама", "source", "канал", "откуда"],
  client_type: ["тип", "тип клиента", "категория", "статус клиента", "клиент тип"],
};

function formatFileSize(bytes: number): string {
  if (!bytes) return "0 КБ";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} МБ`;
}

function formatDate(dateStr: string): string {
  try {
    return new Date(dateStr).toLocaleString("ru-RU", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return dateStr;
  }
}

export function ImportJobsPage() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [schemas, setSchemas] = useState<Schema[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<string>("files");
  const [isDragging, setIsDragging] = useState(false);

  // Active Job Setup State
  const [activeId, setActiveId] = useState("");
  const [target, setTarget] = useState("");
  const [sheet, setSheet] = useState("");
  const [mode, setMode] = useState("create");
  const [matchField, setMatchField] = useState("");
  const [mapping, setMapping] = useState<Record<number, string>>({});
  const [autoMatchedCols, setAutoMatchedCols] = useState<Set<number>>(new Set());
  const [token, setToken] = useState("");

  // Bulk Operations State
  const [bulkObject, setBulkObject] = useState("");
  const [bulkIds, setBulkIds] = useState("");
  const [bulkField, setBulkField] = useState("");
  const [bulkValue, setBulkValue] = useState("");
  const [bulk, setBulk] = useState<{
    operationId: string;
    confirmationToken: string;
    preview: { recordCount: number };
  } | null>(null);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const [j, s] = await Promise.all([
        api<{ items: Job[] }>("/api/import-jobs?limit=30"),
        api<{ items: Schema[] }>("/api/import-schemas"),
      ]);
      setJobs(j.items);
      setSchemas(s.items);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось загрузить данные импорта");
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!jobs.some((job) => ["queued", "processing"].includes(job.status))) return;
    const timer = window.setInterval(() => void load(true), 1000);
    return () => clearInterval(timer);
  }, [jobs, load]);

  const active = jobs.find((job) => job.id === activeId);
  const schema = schemas.find((item) => item.code === target);
  const activeSheet =
    active?.result?.sheets.find((item) => item.name === sheet) || active?.result?.sheets[0];
  const bulkSchema = schemas.find((item) => item.code === bulkObject);

  const mapped = useMemo(() => {
    return Object.entries(mapping).flatMap(([columnIndex, value]) => {
      if (!value) return [];
      const [kind, code] = value.split(":");
      return [
        {
          columnIndex: Number(columnIndex),
          kind: kind as "field" | "relation",
          ...(kind === "relation"
            ? { relationCode: code, targetMatchField: "id" }
            : { fieldCode: code }),
        },
      ];
    });
  }, [mapping]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Операция не выполнена");
    } finally {
      setBusy(false);
    }
  };

  /** Авто-сопоставление столбцов таблицы с полями схемы */
  const runAutoMatch = useCallback(
    (targetSchema: Schema, headers: string[], currentMap: Record<number, string> = {}) => {
      const newMap: Record<number, string> = { ...currentMap };
      const matched = new Set<number>();

      headers.forEach((header, idx) => {
        if (newMap[idx]) return; // уже задано вручную
        const cleanHeader = header.trim().toLowerCase();

        // 1. Проверяем по справочнику синонимов
        for (const [fieldCode, aliases] of Object.entries(COLUMN_ALIASES)) {
          if (aliases.includes(cleanHeader)) {
            const hasField = targetSchema.fields.some((f) => f.code === fieldCode);
            if (hasField) {
              newMap[idx] = `field:${fieldCode}`;
              matched.add(idx);
              return;
            }
          }
        }

        // 2. Проверяем точное совпадение по label или code поля
        const directField = targetSchema.fields.find(
          (f) =>
            f.label.trim().toLowerCase() === cleanHeader ||
            f.code.trim().toLowerCase() === cleanHeader,
        );
        if (directField) {
          newMap[idx] = `field:${directField.code}`;
          matched.add(idx);
          return;
        }

        // 3. Проверяем связи
        const directRel = targetSchema.relations.find(
          (r) =>
            r.label.trim().toLowerCase() === cleanHeader ||
            r.code.trim().toLowerCase() === cleanHeader,
        );
        if (directRel) {
          newMap[idx] = `relation:${directRel.code}`;
          matched.add(idx);
        }
      });

      setMapping(newMap);
      setAutoMatchedCols(matched);
      if (matched.size > 0) {
        toast.success(`Автоматически сопоставлено колонок: ${matched.size}`);
      }
    },
    [],
  );

  const chooseJob = (job: Job) => {
    setActiveId(job.id);
    const targetCode = job.targetObjectCode || schemas[0]?.code || "";
    const sheetName = job.selectedSheet || job.result?.sheets[0]?.name || "";
    setTarget(targetCode);
    setSheet(sheetName);
    setMode(job.mode || "create");
    setMatchField(job.matchFieldCode || "");
    setToken("");

    const initialMap = Object.fromEntries(
      (job.mapping || []).map((item) => [
        item.columnIndex,
        `${item.kind}:${item.fieldCode || item.relationCode}`,
      ]),
    );

    const selectedSchema = schemas.find((s) => s.code === targetCode) || schemas[0];
    const targetSheet = job.result?.sheets.find((s) => s.name === sheetName) || job.result?.sheets[0];

    if (selectedSchema && targetSheet?.headers && (!job.mapping || job.mapping.length === 0)) {
      runAutoMatch(selectedSchema, targetSheet.headers, initialMap);
    } else {
      setMapping(initialMap);
      setAutoMatchedCols(new Set());
    }
  };

  const upload = (file?: File) =>
    void run(async () => {
      if (!file || !/\.(csv|xlsx)$/i.test(file.name)) {
        throw new Error("Выберите файл формата CSV или XLSX");
      }
      if (file.size > 10 * 1024 * 1024) {
        throw new Error("Размер файла не должен превышать 10 МБ");
      }
      const result = await api<{ job: Job }>("/api/import-jobs", {
        method: "POST",
        headers: {
          "Content-Type": file.type || "application/octet-stream",
          "X-File-Name": encodeURIComponent(file.name),
        },
        body: file,
      });
      setJobs((current) => [result.job, ...current]);
      toast.success(`Файл «${file.name}» поставлен в очередь обработки`);
      if (inputRef.current) inputRef.current.value = "";
    });

  const configure = () =>
    active &&
    void run(async () => {
      const result = await api<{ job: Job }>(`/api/import-jobs/${active.id}/configure`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetObjectCode: target,
          selectedSheet: sheet,
          mode,
          matchFieldCode: mode === "create" ? null : matchField,
          mapping: mapped,
        }),
      });
      setJobs((items) => items.map((item) => (item.id === result.job.id ? result.job : item)));
      setToken("");
      toast.success("Сопоставление колонок сохранено");
    });

  const preview = () =>
    active &&
    void run(async () => {
      const result = await api<{ job: Job; confirmationToken: string }>(
        `/api/import-jobs/${active.id}/preview`,
        { method: "POST" },
      );
      setJobs((items) => items.map((item) => (item.id === result.job.id ? result.job : item)));
      setToken(result.confirmationToken);
      toast.success("Тестовый прогон (Dry-run) завершён без изменения данных в CRM");
    });

  const confirm = () =>
    active &&
    token &&
    void run(async () => {
      const result = await api<{ created: number; updated: number }>(
        `/api/import-jobs/${active.id}/confirm`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ confirmationToken: token }),
        },
      );
      setToken("");
      await load(true);
      toast.success(`Импорт завершён! Создано: ${result.created}, обновлено: ${result.updated}`);
    });

  const rollback = (batchId?: string | null) =>
    batchId &&
    window.confirm("Откатить этот импорт? Все созданные записи будут деактивированы, а обновлённые — возвращены к исходным значениям.") &&
    void run(async () => {
      await api(`/api/import-batches/${batchId}/rollback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: true }),
      });
      await load(true);
      toast.success("Импорт успешно откачен");
    });

  const previewBulk = () =>
    void run(async () => {
      let value: unknown = bulkValue;
      try {
        value = JSON.parse(bulkValue);
      } catch {
        /* plain string */
      }
      const result = await api<typeof bulk>("/api/bulk-operations/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          objectCode: bulkObject,
          recordIds: bulkIds.split(/[\s,;]+/).filter(Boolean),
          changes: { [bulkField]: value },
        }),
      });
      setBulk(result);
      toast.success("Предпросмотр массового изменения сформирован");
    });

  const confirmBulk = () =>
    bulk &&
    window.confirm(`Применить массовое изменение для ${bulk.preview.recordCount} записей?`) &&
    void run(async () => {
      const result = await api<{ batchId: string; updated: number }>(
        `/api/bulk-operations/${bulk.operationId}/confirm`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ confirmationToken: bulk.confirmationToken }),
        },
      );
      setBulk(null);
      toast.success(`Массовое обновление завершено: обновлено ${result.updated} записей`);
    });

  /** Скачивание образца таблицы клиентов в CSV */
  const downloadSampleClientCsv = () => {
    const sampleContent =
      "\uFEFFФИО;Телефон;Email;Город;Адрес;Тип клиента;Скидка;Источник\n" +
      "Иванова Мария Сергеевна;+79991234567;ivanova@mail.ru;Москва;ул. Ленина, д. 12, кв. 34;Постоянный;5;Рекомендация знакомых\n" +
      "Петров Алексей Дмитриевич;+79997654321;petrov@gmail.com;Москва;пр-т Мира, д. 5;Постоянный;10;Яндекс Карты\n" +
      "Смирнова Елена Викторовна;+79165554433;;Красногорск;ул. Заводская, д. 8;Временный;0;Вывеска клиники\n";

    const blob = new Blob([sampleContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "shablon_klienty_heew_crm.csv";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast.success("Образец таблицы клиентов (.csv) скачан на ваш компьютер");
  };

  // Метрики
  const stats = useMemo(() => {
    let totalImported = 0;
    let completedCount = 0;
    let inProgressCount = 0;

    for (const job of jobs) {
      if (job.status === "completed" && job.phase === "completed" && job.preview) {
        totalImported += (job.preview.createCount || 0) + (job.preview.updateCount || 0);
        completedCount += 1;
      } else if (
        ["queued", "processing", "uploaded", "configured", "previewed"].includes(job.phase) ||
        ["queued", "processing"].includes(job.status)
      ) {
        inProgressCount += 1;
      }
    }

    return { totalImported, completedCount, inProgressCount };
  }, [jobs]);

  return (
    <div className="space-y-6">
      {/* 1. Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Импорт данных и миграция
          </h1>
          <p className="text-xs sm:text-sm text-muted-foreground mt-1 max-w-2xl">
            Безопасный перенос баз клиентов, пациентов и номенклатуры из Excel и внешних систем с предварительной проверкой и гарантией отката в 1 клик.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => void load()}
            disabled={loading}
            className="h-8 text-xs gap-1.5 shadow-xs cursor-pointer"
          >
            <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
            Обновить
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={downloadSampleClientCsv}
            className="h-8 text-xs gap-1.5 shadow-xs cursor-pointer"
          >
            <Download className="size-3.5" />
            Скачать образец .csv
          </Button>
          <Button
            size="sm"
            onClick={() => inputRef.current?.click()}
            disabled={busy}
            className="h-8 text-xs gap-1.5 shadow-xs cursor-pointer"
          >
            {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />}
            Загрузить файл
          </Button>
        </div>
      </div>

      <input
        ref={inputRef}
        className="hidden"
        type="file"
        accept=".csv,.xlsx"
        onChange={(e) => upload(e.target.files?.[0])}
      />

      {/* 2. Analytical KPI Panel */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-border/70 bg-card p-4 shadow-xs flex items-center gap-3.5">
          <div className="size-10 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <FileSpreadsheet className="size-5" />
          </div>
          <div>
            <div className="text-xl font-bold leading-none text-foreground">
              {stats.totalImported.toLocaleString("ru-RU")}
            </div>
            <div className="text-xs text-muted-foreground mt-1">Импортировано записей</div>
          </div>
        </div>

        <div className="rounded-2xl border border-border/70 bg-card p-4 shadow-xs flex items-center gap-3.5">
          <div className="size-10 rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
            <CheckCircle2 className="size-5" />
          </div>
          <div>
            <div className="text-xl font-bold leading-none text-foreground">
              {stats.completedCount} из {jobs.length}
            </div>
            <div className="text-xs text-muted-foreground mt-1">Обработано файлов</div>
          </div>
        </div>

        <div className="rounded-2xl border border-border/70 bg-card p-4 shadow-xs flex items-center gap-3.5">
          <div className="size-10 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            <Clock className="size-5" />
          </div>
          <div>
            <div className="text-xl font-bold leading-none text-foreground">
              {stats.inProgressCount}
            </div>
            <div className="text-xs text-muted-foreground mt-1">На проверке / в очереди</div>
          </div>
        </div>

        <div className="rounded-2xl border border-border/70 bg-card p-4 shadow-xs flex items-center gap-3.5">
          <div className="size-10 rounded-xl bg-purple-500/10 text-purple-600 dark:text-purple-400 flex items-center justify-center shrink-0">
            <ShieldCheck className="size-5" />
          </div>
          <div>
            <div className="text-xl font-bold leading-none text-foreground">Защищено</div>
            <div className="text-xs text-muted-foreground mt-1">Предпросмотр и откат изменений</div>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-destructive/30 bg-destructive/5 p-4 text-xs text-destructive flex items-center gap-2">
          <AlertCircle className="size-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* 3. Main Navigation Tabs */}
      <Tabs value={tab} onValueChange={(value) => setTab(String(value))}>
        <TabsList className="max-w-full overflow-x-auto bg-muted/50 p-1 rounded-xl">
          <TabsTrigger value="files" className="text-xs gap-1.5 rounded-lg data-[state=active]:shadow-xs">
            <FileSpreadsheet className="size-3.5" />
            Импорт файлов ({jobs.length})
          </TabsTrigger>
          <TabsTrigger value="bulk" className="text-xs gap-1.5 rounded-lg data-[state=active]:shadow-xs">
            <Layers className="size-3.5" />
            Пакетное обновление
          </TabsTrigger>
          <TabsTrigger value="migration" className="text-xs gap-1.5 rounded-lg data-[state=active]:shadow-xs">
            <HelpCircle className="size-3.5" />
            Памятка по миграции
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: Файловый импорт */}
        <TabsContent value="files" className="space-y-6 pt-2">
          {/* Drag and Drop Uploader Box */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const file = e.dataTransfer.files?.[0];
              if (file) upload(file);
            }}
            className={cn(
              "relative rounded-2xl border-2 border-dashed p-8 transition-all text-center flex flex-col items-center justify-center gap-3.5",
              isDragging
                ? "border-primary bg-primary/5 ring-4 ring-primary/10"
                : "border-border/80 bg-card/60 hover:bg-card/90",
            )}
          >
            <div className="size-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center shadow-xs">
              <CloudUpload className="size-6" />
            </div>
            <div className="max-w-md space-y-1">
              <h3 className="text-sm font-bold text-foreground">
                Перетащите файл таблицы сюда или нажмите кнопку выбора
              </h3>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Поддерживаются файлы Microsoft Excel (.xlsx) и CSV (.csv) в кодировке UTF-8 до 10 МБ. Первая строка должна содержать названия колонок.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <Button
                size="sm"
                onClick={() => inputRef.current?.click()}
                disabled={busy}
                className="h-8 text-xs gap-1.5 shadow-xs cursor-pointer"
              >
                {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />}
                Выбрать файл на компьютере
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={downloadSampleClientCsv}
                className="h-8 text-xs gap-1.5 shadow-xs cursor-pointer"
              >
                <Download className="size-3.5" />
                Скачать образец таблицы (.csv)
              </Button>
            </div>
          </div>

          {/* ACTIVE JOB SETUP WIZARD */}
          {active && activeSheet && (
            <div className="rounded-2xl border border-primary/30 bg-card p-5 sm:p-6 shadow-sm space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-border/60">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-primary">Мастер сопоставления</span>
                    <span className="text-xs text-muted-foreground">·</span>
                    <span className="text-xs font-medium text-foreground">{active.fileName}</span>
                  </div>
                  <h2 className="text-base font-bold text-foreground">
                    Лист «{activeSheet.name}» · {activeSheet.rowCount} строк · {activeSheet.columnCount} колонок
                  </h2>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      if (schema && activeSheet.headers) {
                        runAutoMatch(schema, activeSheet.headers, mapping);
                      }
                    }}
                    className="h-8 text-xs gap-1.5 shadow-xs cursor-pointer"
                  >
                    <Wand2 className="size-3.5" />
                    Авто-сопоставить
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setActiveId("")}
                    className="h-8 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    Свернуть
                  </Button>
                </div>
              </div>

              {/* Step 1: Base Configuration */}
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="space-y-1 text-xs font-medium text-foreground">
                  <span>Объект назначения в Heew CRM</span>
                  <select
                    className={selectClass}
                    value={target}
                    onChange={(e) => {
                      const newTarget = e.target.value;
                      setTarget(newTarget);
                      setMapping({});
                      setAutoMatchedCols(new Set());
                      const targetSch = schemas.find((s) => s.code === newTarget);
                      if (targetSch && activeSheet.headers) {
                        runAutoMatch(targetSch, activeSheet.headers, {});
                      }
                    }}
                  >
                    <option value="">Выберите объект</option>
                    {schemas.map((item) => (
                      <option key={item.code} value={item.code}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1 text-xs font-medium text-foreground">
                  <span>Лист таблицы</span>
                  <select
                    className={selectClass}
                    value={sheet}
                    onChange={(e) => {
                      const newSheetName = e.target.value;
                      setSheet(newSheetName);
                      setMapping({});
                      setAutoMatchedCols(new Set());
                      const nextSheet = active.result?.sheets.find((s) => s.name === newSheetName);
                      if (schema && nextSheet?.headers) {
                        runAutoMatch(schema, nextSheet.headers, {});
                      }
                    }}
                  >
                    {active.result?.sheets.map((item) => (
                      <option key={item.name} value={item.name}>
                        {item.name} ({item.rowCount} строк)
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1 text-xs font-medium text-foreground">
                  <span>Режим записи</span>
                  <select
                    className={selectClass}
                    value={mode}
                    onChange={(e) => setMode(e.target.value)}
                  >
                    <option value="create">Создание новых записей</option>
                    <option value="update">Обновление существующих</option>
                    <option value="upsert">Создание + обновление (Upsert)</option>
                  </select>
                </label>
              </div>

              {mode !== "create" && (
                <label className="block max-w-md space-y-1 text-xs font-medium text-foreground">
                  <span>Поле для поиска дубликатов (уникальный ключ)</span>
                  <select
                    className={selectClass}
                    value={matchField}
                    onChange={(e) => setMatchField(e.target.value)}
                  >
                    <option value="">Выберите уникальное поле</option>
                    {schema?.fields
                      .filter((f) => f.isUnique)
                      .map((field) => (
                        <option key={field.code} value={field.code}>
                          {field.label} ({field.code})
                        </option>
                      ))}
                  </select>
                </label>
              )}

              {/* Step 2: Mapping Grid with Live Sample Data */}
              <div className="space-y-2 pt-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-foreground uppercase tracking-wider">
                    Сопоставление колонок файла ({activeSheet.headers.length})
                  </h3>
                  <span className="text-[11px] text-muted-foreground">
                    Сопоставлено: {mapped.length} из {activeSheet.headers.length}
                  </span>
                </div>

                <div className="divide-y divide-border/60 rounded-xl border border-border/70 overflow-hidden bg-card">
                  {activeSheet.headers.map((header, index) => {
                    const sampleVal = activeSheet.sampleRows?.[0]?.[index];
                    const isAuto = autoMatchedCols.has(index);

                    return (
                      <div
                        key={`${index}-${header}`}
                        className="grid gap-3 p-3 text-xs sm:grid-cols-12 items-center hover:bg-muted/20 transition-colors"
                      >
                        {/* File Column info */}
                        <div className="sm:col-span-5 min-w-0 space-y-0.5">
                          <div className="flex items-center gap-1.5">
                            <span className="font-semibold text-foreground truncate">
                              {header || `Столбец ${index + 1}`}
                            </span>
                            {isAuto && (
                              <span className="rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider bg-primary/10 text-primary">
                                Автоматически
                              </span>
                            )}
                          </div>
                          {sampleVal !== undefined && sampleVal !== "" && (
                            <p className="text-[11px] text-muted-foreground truncate font-mono">
                              Пример: {sampleVal}
                            </p>
                          )}
                        </div>

                        {/* Arrow separator */}
                        <div className="hidden sm:flex sm:col-span-1 justify-center text-muted-foreground">
                          <ArrowRight className="size-3.5" />
                        </div>

                        {/* Target Field selector */}
                        <div className="sm:col-span-6">
                          <select
                            className={selectClass}
                            value={mapping[index] || ""}
                            onChange={(e) => {
                              const val = e.target.value;
                              setMapping((old) => ({ ...old, [index]: val }));
                              setAutoMatchedCols((prev) => {
                                const next = new Set(prev);
                                next.delete(index);
                                return next;
                              });
                            }}
                          >
                            <option value="">(Не импортировать этот столбец)</option>
                            <optgroup label="Поля объекта">
                              {schema?.fields.map((f) => (
                                <option key={f.code} value={`field:${f.code}`}>
                                  {f.label} {f.isRequired ? " *" : ""}
                                </option>
                              ))}
                            </optgroup>
                            {schema?.relations.length ? (
                              <optgroup label="Связи по ID">
                                {schema.relations.map((r) => (
                                  <option key={r.code} value={`relation:${r.code}`}>
                                    {r.label}
                                  </option>
                                ))}
                              </optgroup>
                            ) : null}
                          </select>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Step 3: Action Bar & Dry-Run */}
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/60">
                <Button
                  size="sm"
                  disabled={busy || !mapped.length}
                  onClick={configure}
                  className="h-8 text-xs gap-1.5 shadow-xs cursor-pointer"
                >
                  <Sparkles className="size-3.5" />
                  Сохранить сопоставление
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy || active.phase !== "configured"}
                  onClick={preview}
                  className="h-8 text-xs gap-1.5 shadow-xs cursor-pointer"
                >
                  <ShieldCheck className="size-3.5" />
                  Тестовый прогон (Dry-run)
                </Button>
                <Button
                  size="sm"
                  disabled={busy || !token || Boolean(active.preview?.errorCount)}
                  onClick={confirm}
                  className="h-8 text-xs gap-1.5 shadow-xs cursor-pointer"
                >
                  <CheckCircle2 className="size-3.5" />
                  Подтвердить и внести в CRM
                </Button>
              </div>

              {/* Dry-run results card */}
              {active.preview && (
                <div
                  className={cn(
                    "rounded-xl border p-4 text-xs space-y-3",
                    active.preview.errorCount
                      ? "border-amber-500/40 bg-amber-500/5 text-foreground"
                      : "border-emerald-500/40 bg-emerald-500/5 text-foreground",
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {active.preview.errorCount ? (
                        <AlertCircle className="size-4 text-amber-600 dark:text-amber-400" />
                      ) : (
                        <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />
                      )}
                      <span className="font-bold text-sm">
                        {active.preview.errorCount
                          ? "Тестовый прогон выявил ошибки валидации"
                          : "Тестовый прогон успешно пройден! Ошибок нет."}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs">
                      <span>Всего строк: <strong>{active.preview.totalRows}</strong></span>
                      <span className="text-emerald-600 dark:text-emerald-400">
                        Создать: <strong>{active.preview.createCount}</strong>
                      </span>
                      <span className="text-sky-600 dark:text-sky-400">
                        Обновить: <strong>{active.preview.updateCount}</strong>
                      </span>
                      {active.preview.errorCount > 0 && (
                        <span className="text-destructive">
                          Ошибок: <strong>{active.preview.errorCount}</strong>
                        </span>
                      )}
                    </div>
                  </div>

                  {active.preview.errors.length > 0 && (
                    <div className="max-h-48 overflow-y-auto space-y-1 pt-2 border-t border-border/40 font-mono text-[11px]">
                      {active.preview.errors.map((item, errIdx) => (
                        <div key={`${errIdx}-${item.rowNumber}`} className="text-destructive">
                          Строка {item.rowNumber}: {item.message}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* JOBS LIST */}
          <div className="rounded-2xl border border-border/70 bg-card p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-border/40">
              <div>
                <h2 className="text-sm font-bold text-foreground">Задания импорта</h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  История загруженных файлов с возможностью донастройки и гарантированного отката
                </p>
              </div>
              <span className="text-xs text-muted-foreground">Всего: {jobs.length}</span>
            </div>

            {loading ? (
              <div className="flex h-32 items-center justify-center">
                <Loader2 className="size-6 animate-spin text-muted-foreground" />
              </div>
            ) : jobs.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border/80 p-8 text-center space-y-2">
                <div className="size-10 rounded-xl bg-muted/60 text-muted-foreground flex items-center justify-center mx-auto">
                  <FileSpreadsheet className="size-5" />
                </div>
                <h3 className="text-xs font-semibold text-foreground">Загрузок пока нет</h3>
                <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                  Загрузите первый файл таблицы Excel или CSV, чтобы начать импорт клиентов или номенклатуры в клинику.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {jobs.map((job) => {
                  const phaseInfo = phases[job.phase] || {
                    label: job.phase || "В обработке",
                    badgeClass: "border-zinc-500/30 bg-zinc-500/10 text-zinc-600 dark:text-zinc-400",
                  };

                  return (
                    <div
                      key={job.id}
                      className={cn(
                        "rounded-xl border p-4 transition-all space-y-3",
                        activeId === job.id
                          ? "border-primary bg-primary/5 ring-1 ring-primary/20"
                          : "border-border/60 bg-muted/20 hover:border-border",
                      )}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="size-9 rounded-lg bg-background border border-border/60 flex items-center justify-center shrink-0 text-muted-foreground">
                            {job.format === "xlsx" ? (
                              <FileSpreadsheet className="size-4 text-emerald-600 dark:text-emerald-400" />
                            ) : (
                              <FileText className="size-4 text-sky-600 dark:text-sky-400" />
                            )}
                          </div>
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-xs font-bold text-foreground truncate">{job.fileName}</p>
                            <p className="text-[11px] text-muted-foreground">
                              {job.format.toUpperCase()} · {formatFileSize(job.sizeBytes)} · Загружен {formatDate(job.createdAt)}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <span
                            className={cn(
                              "rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
                              job.status === "failed"
                                ? "border-destructive/30 bg-destructive/10 text-destructive"
                                : phaseInfo.badgeClass,
                            )}
                          >
                            {job.status === "failed" ? "Ошибка" : phaseInfo.label}
                          </span>

                          {job.status === "completed" && (
                            <Button
                              size="sm"
                              variant={activeId === job.id ? "default" : "outline"}
                              onClick={() => chooseJob(job)}
                              className="h-7 text-xs px-2.5 cursor-pointer shadow-xs"
                            >
                              {activeId === job.id ? "Настраивается" : "Настроить"}
                            </Button>
                          )}

                          {job.phase === "completed" && job.batchId && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => rollback(job.batchId)}
                              className="h-7 text-xs px-2.5 text-destructive/80 hover:text-destructive cursor-pointer"
                            >
                              <RotateCcw className="size-3 mr-1" />
                              Откатить импорт
                            </Button>
                          )}
                        </div>
                      </div>

                      {job.error && (
                        <div className="rounded-lg bg-destructive/10 border border-destructive/20 p-2.5 text-xs text-destructive flex items-center gap-2">
                          <AlertCircle className="size-3.5 shrink-0" />
                          <span>{job.error.message}</span>
                        </div>
                      )}

                      {job.preview && (
                        <div className="flex flex-wrap items-center gap-3 pt-1 border-t border-border/40 text-[11px] text-muted-foreground">
                          <span>Строк: <strong>{job.preview.totalRows}</strong></span>
                          <span>Создано: <strong className="text-foreground">{job.preview.createCount}</strong></span>
                          <span>Обновлено: <strong className="text-foreground">{job.preview.updateCount}</strong></span>
                          {job.preview.errorCount > 0 && (
                            <span className="text-destructive font-semibold">
                              Ошибок: {job.preview.errorCount}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </TabsContent>

        {/* TAB 2: Пакетное обновление */}
        <TabsContent value="bulk" className="space-y-4 pt-2">
          <div className="rounded-2xl border border-border/70 bg-card p-5 sm:p-6 shadow-xs space-y-4">
            <div className="pb-3 border-b border-border/40 space-y-0.5">
              <h2 className="text-sm font-bold text-foreground">Пакетное обновление записей</h2>
              <p className="text-xs text-muted-foreground">
                Массовое изменение значения одного поля сразу у нескольких записей. Операция имеет обязательный предпросмотр и возможность мгновенного отката.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs font-medium text-foreground">
                <span>Объект Heew CRM</span>
                <select
                  aria-label="Объект массового изменения"
                  className={selectClass}
                  value={bulkObject}
                  onChange={(e) => {
                    setBulkObject(e.target.value);
                    setBulkField("");
                    setBulk(null);
                  }}
                >
                  <option value="">Выберите объект</option>
                  {schemas
                    .filter((item) => item.code !== "client")
                    .map((item) => (
                      <option key={item.code} value={item.code}>
                        {item.label}
                      </option>
                    ))}
                </select>
              </label>

              <label className="space-y-1 text-xs font-medium text-foreground">
                <span>Изменяемое поле</span>
                <select
                  aria-label="Поле массового изменения"
                  className={selectClass}
                  value={bulkField}
                  onChange={(e) => {
                    setBulkField(e.target.value);
                    setBulk(null);
                  }}
                >
                  <option value="">Выберите поле</option>
                  {bulkSchema?.fields
                    .filter(
                      (field) =>
                        !field.isProtected &&
                        !["formula", "rollup", "relation"].includes(field.valueSource || ""),
                    )
                    .map((field) => (
                      <option key={field.code} value={field.code}>
                        {field.label} ({field.code})
                      </option>
                    ))}
                </select>
              </label>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-foreground">
                Идентификаторы целевых записей (ID)
              </label>
              <textarea
                aria-label="ID записей"
                className="min-h-20 w-full rounded-xl border border-input bg-background p-3 text-xs font-mono outline-none focus-visible:ring-2 focus-visible:ring-ring"
                value={bulkIds}
                onChange={(e) => {
                  setBulkIds(e.target.value);
                  setBulk(null);
                }}
                placeholder="Вставьте ID записей через запятую, пробел или с новой строки..."
              />
            </div>

            <div className="space-y-1 max-w-md">
              <label className="text-xs font-medium text-foreground">Новое значение для поля</label>
              <Input
                aria-label="Новое значение"
                className="h-9 text-xs rounded-xl"
                value={bulkValue}
                onChange={(e) => {
                  setBulkValue(e.target.value);
                  setBulk(null);
                }}
                placeholder="Введите новое значение..."
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/40">
              <Button
                size="sm"
                variant="outline"
                disabled={busy || !bulkObject || !bulkField || !bulkIds.trim()}
                onClick={previewBulk}
                className="h-8 text-xs gap-1.5 shadow-xs cursor-pointer"
              >
                <ShieldCheck className="size-3.5" />
                Сформировать предпросмотр
              </Button>
              <Button
                size="sm"
                disabled={busy || !bulk}
                onClick={confirmBulk}
                className="h-8 text-xs gap-1.5 shadow-xs cursor-pointer"
              >
                <CheckCircle2 className="size-3.5" />
                Применить изменение
              </Button>
              {bulk && (
                <span className="text-xs text-muted-foreground ml-2">
                  Будет изменено записей: <strong>{bulk.preview.recordCount}</strong>
                </span>
              )}
            </div>
          </div>
        </TabsContent>

        {/* TAB 3: Памятка по миграции */}
        <TabsContent value="migration" className="space-y-4 pt-2">
          <div className="rounded-2xl border border-border/70 bg-card p-6 shadow-xs space-y-6">
            <div className="space-y-1 pb-4 border-b border-border/40">
              <h2 className="text-base font-bold text-foreground">
                Пошаговый переезд в Heew CRM без потери данных
              </h2>
              <p className="text-xs sm:text-sm text-muted-foreground">
                Как за несколько простых шагов перенести существующую базу клиники из Vetmanager, Инфовет, 1C или Excel.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="rounded-xl border border-border/60 bg-muted/20 p-4 space-y-2">
                <div className="size-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center font-bold text-xs">
                  1
                </div>
                <h3 className="text-xs font-bold text-foreground">Экспорт из старой программы</h3>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  В вашей старой CRM перейдите в раздел «Клиенты» или «Пациенты» и выгрузите базу в файл формата <strong>Excel (.xlsx)</strong> или <strong>CSV</strong>.
                </p>
              </div>

              <div className="rounded-xl border border-border/60 bg-muted/20 p-4 space-y-2">
                <div className="size-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center font-bold text-xs">
                  2
                </div>
                <h3 className="text-xs font-bold text-foreground">Загрузка и авто-маппинг</h3>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Перетащите файл в окно Heew CRM. Система автоматически определит колонки с номерами телефонов, именами клиентов и скидками.
                </p>
              </div>

              <div className="rounded-xl border border-border/60 bg-muted/20 p-4 space-y-2">
                <div className="size-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center font-bold text-xs">
                  3
                </div>
                <h3 className="text-xs font-bold text-foreground">Безопасный Dry-run и откат</h3>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Перед записью в базу CRM покажет точное количество новых и обновлённых записей. В любой момент результат можно <strong>откатить в 1 клик</strong>.
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-primary/20 bg-primary/5 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="size-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                  <Download className="size-4" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-foreground">Скачать готовый образец таблицы</h4>
                  <p className="text-xs text-muted-foreground">
                    Таблица содержит рекомендуемые колонки: ФИО, Телефон, Email, Город, Адрес, Скидка.
                  </p>
                </div>
              </div>
              <Button
                size="sm"
                onClick={downloadSampleClientCsv}
                className="h-8 text-xs gap-1.5 shadow-xs cursor-pointer shrink-0"
              >
                <Download className="size-3.5" />
                Скачать образец (.csv)
              </Button>
            </div>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
