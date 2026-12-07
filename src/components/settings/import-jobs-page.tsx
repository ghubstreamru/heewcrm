import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  FileSpreadsheet,
  Loader2,
  RefreshCw,
  RotateCcw,
  Upload,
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
} from "@/components/ui/alert-dialog";
import { CustomSelect } from "@/components/ui/custom-select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  SETTINGS_BTN_DANGER,
  SETTINGS_BTN_PRIMARY,
  SETTINGS_BTN_SECONDARY,
  SettingsPageHeader,
  SettingsPanel,
  SettingsStatusDot,
} from "@/components/settings/settings-ui";

type Sheet = {
  name: string;
  rowCount: number;
  columnCount: number;
  headers: string[];
};
type Preview = {
  totalRows: number;
  createCount: number;
  updateCount: number;
  errorCount: number;
  errors: Array<{ rowNumber: number; message: string }>;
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
  if (!response.ok)
    throw new Error(payload.error || payload.message || "Ошибка запроса");
  return payload;
}

const PHASES: Record<string, string> = {
  uploaded: "Файл готов",
  configured: "Настроен",
  previewed: "Проверен",
  completed: "Импортирован",
  rolled_back: "Откачен",
};

const MODE_OPTIONS = [
  { value: "create", label: "Создание новых записей" },
  { value: "update", label: "Обновление существующих" },
  { value: "upsert", label: "Создание и обновление" },
];

type ConfirmDialogState =
  | { kind: "import" }
  | { kind: "rollback"; batchId: string }
  | { kind: "bulk"; count: number };

export function ImportJobsPage() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [schemas, setSchemas] = useState<Schema[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [activeId, setActiveId] = useState("");
  const [target, setTarget] = useState("");
  const [sheet, setSheet] = useState("");
  const [mode, setMode] = useState("create");
  const [matchField, setMatchField] = useState("");
  const [mapping, setMapping] = useState<Record<number, string>>({});
  const [token, setToken] = useState("");
  const [bulkObject, setBulkObject] = useState("");
  const [bulkIds, setBulkIds] = useState("");
  const [bulkField, setBulkField] = useState("");
  const [bulkValue, setBulkValue] = useState("");
  const [bulk, setBulk] = useState<{
    operationId: string;
    confirmationToken: string;
    preview: { recordCount: number };
  } | null>(null);
  const [lastBulkBatchId, setLastBulkBatchId] = useState<string | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmDialogState | null>(
    null,
  );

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
      setError(e instanceof Error ? e.message : "Не удалось загрузить импорт");
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!jobs.some((job) => ["queued", "processing"].includes(job.status)))
      return;
    const timer = window.setInterval(() => void load(true), 1000);
    return () => clearInterval(timer);
  }, [jobs, load]);

  const active = jobs.find((job) => job.id === activeId);
  const schema = schemas.find((item) => item.code === target);
  const activeSheet =
    active?.result?.sheets.find((item) => item.name === sheet) ||
    active?.result?.sheets[0];
  const bulkSchema = schemas.find((item) => item.code === bulkObject);

  const mapped = useMemo(
    () =>
      Object.entries(mapping).flatMap(([columnIndex, value]) => {
        if (!value) return [];
        const [kind, code] = value.split(":");
        return [
          {
            columnIndex: Number(columnIndex),
            kind,
            ...(kind === "relation"
              ? { relationCode: code, targetMatchField: "id" }
              : { fieldCode: code }),
          },
        ];
      }),
    [mapping],
  );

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

  const chooseJob = (job: Job) => {
    setActiveId(job.id);
    setTarget(job.targetObjectCode || schemas[0]?.code || "");
    setSheet(job.selectedSheet || job.result?.sheets[0]?.name || "");
    setMode(job.mode || "create");
    setMatchField(job.matchFieldCode || "");
    setMapping(
      Object.fromEntries(
        (job.mapping || []).map((item) => [
          item.columnIndex,
          `${item.kind}:${item.fieldCode || item.relationCode}`,
        ]),
      ),
    );
    setToken("");
  };

  const upload = (file?: File) =>
    void run(async () => {
      if (!file || !/\.(csv|xlsx)$/i.test(file.name))
        throw new Error("Выберите файл CSV или XLSX");
      if (file.size > 10 * 1024 * 1024)
        throw new Error("Файл должен быть не больше 10 МБ");
      const result = await api<{ job: Job }>("/api/import-jobs", {
        method: "POST",
        headers: {
          "Content-Type": file.type || "application/octet-stream",
          "X-File-Name": encodeURIComponent(file.name),
        },
        body: file,
      });
      setJobs((current) => [result.job, ...current]);
      toast.success("Файл загружен и поставлен в очередь");
      if (inputRef.current) inputRef.current.value = "";
    });

  const configure = () =>
    active &&
    void run(async () => {
      const result = await api<{ job: Job }>(
        `/api/import-jobs/${active.id}/configure`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            targetObjectCode: target,
            selectedSheet: sheet,
            mode,
            matchFieldCode: mode === "create" ? null : matchField,
            mapping: mapped,
          }),
        },
      );
      setJobs((items) =>
        items.map((item) => (item.id === result.job.id ? result.job : item)),
      );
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
      setJobs((items) =>
        items.map((item) => (item.id === result.job.id ? result.job : item)),
      );
      setToken(result.confirmationToken);
      toast.success("Проверка завершена без изменения данных CRM");
    });

  const executeConfirmImport = () => {
    if (!active || !token) return;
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
      toast.success(
        `Импорт выполнен: создано ${result.created}, обновлено ${result.updated}`,
      );
    });
  };

  const executeRollback = (batchId: string) => {
    void run(async () => {
      await api(`/api/import-batches/${batchId}/rollback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: true }),
      });
      if (lastBulkBatchId === batchId) setLastBulkBatchId(null);
      await load(true);
      toast.success("Пакет изменений откачен");
    });
  };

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
      toast.success("Предпросмотр готов");
    });

  const executeConfirmBulk = () => {
    if (!bulk) return;
    const pending = bulk;
    void run(async () => {
      const result = await api<{ batchId: string; updated: number }>(
        `/api/bulk-operations/${pending.operationId}/confirm`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ confirmationToken: pending.confirmationToken }),
        },
      );
      setBulk(null);
      setLastBulkBatchId(result.batchId || null);
      toast.success(`Обновлено записей: ${result.updated}`);
    });
  };

  const schemaOptions = useMemo(
    () => schemas.map((item) => ({ value: item.code, label: item.label })),
    [schemas],
  );
  const sheetOptions = useMemo(
    () =>
      (active?.result?.sheets || []).map((item) => ({
        value: item.name,
        label: item.name,
      })),
    [active],
  );
  const uniqueFieldOptions = useMemo(
    () =>
      (schema?.fields || [])
        .filter((f) => f.isUnique)
        .map((f) => ({ value: f.code, label: f.label })),
    [schema],
  );
  const mappingOptions = useMemo(() => {
    const fields = (schema?.fields || []).map((field) => ({
      value: `field:${field.code}`,
      label: `${field.label}${field.isRequired ? " *" : ""}`,
    }));
    const relations = (schema?.relations || []).map((rel) => ({
      value: `relation:${rel.code}`,
      label: `Связь: ${rel.label}`,
    }));
    return [...fields, ...relations];
  }, [schema]);

  const bulkObjectOptions = useMemo(
    () =>
      schemas
        .filter((item) => item.code !== "client")
        .map((item) => ({ value: item.code, label: item.label })),
    [schemas],
  );
  const bulkFieldOptions = useMemo(
    () =>
      (bulkSchema?.fields || [])
        .filter(
          (field) =>
            !field.isProtected &&
            !["formula", "rollup", "relation"].includes(field.valueSource || ""),
        )
        .map((field) => ({ value: field.code, label: field.label })),
    [bulkSchema],
  );

  return (
    <div className="min-w-0 space-y-5">
      <SettingsPageHeader
        title="Импорт данных"
        description="Загрузка таблиц CSV и XLSX через предварительную проверку с возможностью отката изменений."
        actions={
          <>
            <button
              type="button"
              className={SETTINGS_BTN_SECONDARY}
              onClick={() => void load()}
            >
              <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} />
              Обновить
            </button>
            <button
              type="button"
              className={SETTINGS_BTN_PRIMARY}
              disabled={busy}
              onClick={() => inputRef.current?.click()}
            >
              {busy ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Upload className="size-3.5" />
              )}
              Загрузить файл
            </button>
            <input
              ref={inputRef}
              className="hidden"
              type="file"
              accept=".csv,.xlsx"
              onChange={(e) => upload(e.target.files?.[0])}
            />
          </>
        }
      />

      <SettingsPanel>
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-[#E4E7EC] bg-[#FAFBFB] p-4">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-[#E4E7EC] bg-white text-[#525866]">
            <FileSpreadsheet className="size-5" />
          </div>
          <div className="min-w-52 flex-1">
            <p className="text-[13px] font-medium text-[#111318]">
              Заголовки колонок должны быть в первой строке
            </p>
            <p className="mt-0.5 text-[12px] text-[#525866]">
              Поддерживаются UTF-8 CSV и XLSX до 10 МБ. Загруженные файлы хранятся 7 дней.
            </p>
          </div>
        </div>
      </SettingsPanel>

      <SettingsPanel
        title="История загрузок"
        description="Выберите загруженный файл, чтобы сопоставить колонки, проверить строки и применить импорт."
        contentClassName="p-0"
      >
        {loading ? (
          <div className="flex h-32 items-center justify-center gap-2 text-[13px] text-[#525866]">
            <Loader2 className="size-4 animate-spin" />
            Загрузка…
          </div>
        ) : error ? (
          <div className="m-5 flex items-center gap-2 rounded-lg border border-[#FECDCA] bg-[#FEF3F2] p-4 text-[13px] text-[#B42318]">
            <AlertCircle className="size-4 shrink-0" />
            {error}
          </div>
        ) : jobs.length === 0 ? (
          <div className="px-6 py-10 text-center text-[13px] text-[#525866]">
            Загрузок пока нет.
          </div>
        ) : (
          <div className="divide-y divide-[#EEF0F3]">
            {jobs.map((job) => (
              <div key={job.id} className="px-5 py-3.5 hover:bg-[#FAFBFB]">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-medium text-[#111318]">
                      {job.fileName}
                    </p>
                    <p className="mt-0.5 text-[12px] tabular-nums text-[#525866]">
                      {job.format.toUpperCase()} ·{" "}
                      {(job.sizeBytes / 1024).toFixed(1)} КБ ·{" "}
                      {new Date(job.createdAt).toLocaleString("ru-RU")}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <SettingsStatusDot
                      tone={
                        job.status === "failed"
                          ? "risk"
                          : job.phase === "completed"
                            ? "active"
                            : "neutral"
                      }
                      label={
                        job.status === "failed"
                          ? "Ошибка"
                          : job.status !== "completed"
                            ? "Обработка"
                            : PHASES[job.phase] || "Готов"
                      }
                    />
                    {job.status === "completed" && (
                      <button
                        type="button"
                        className={SETTINGS_BTN_SECONDARY}
                        onClick={() => chooseJob(job)}
                      >
                        Настроить
                      </button>
                    )}
                    {job.phase === "completed" && job.batchId && (
                      <button
                        type="button"
                        className={SETTINGS_BTN_DANGER}
                        onClick={() =>
                          setConfirmState({
                            kind: "rollback",
                            batchId: job.batchId!,
                          })
                        }
                      >
                        <RotateCcw className="size-3.5" />
                        Откатить
                      </button>
                    )}
                  </div>
                </div>
                {job.error && (
                  <p className="mt-2 text-[12px] text-[#B42318]">
                    {job.error.message}
                  </p>
                )}
                {job.preview && (
                  <div className="mt-2 flex flex-wrap items-center gap-4 text-[12px] tabular-nums text-[#525866]">
                    <span>Создать: {job.preview.createCount}</span>
                    <span>Обновить: {job.preview.updateCount}</span>
                    <span
                      className={
                        job.preview.errorCount ? "font-medium text-[#B42318]" : ""
                      }
                    >
                      Ошибки: {job.preview.errorCount}
                    </span>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </SettingsPanel>

      {active && activeSheet && (
        <SettingsPanel
          title="Сопоставление колонок"
          description={`${active.fileName} · лист «${activeSheet.name}»`}
        >
          <div className="space-y-4">
            <div className="grid gap-3 md:grid-cols-3">
              <div className="space-y-1.5">
                <Label className="text-[12px] font-medium text-[#525866]">
                  Раздел данных
                </Label>
                <CustomSelect
                  value={target}
                  onChange={(val) => {
                    setTarget(val);
                    setMapping({});
                  }}
                  options={schemaOptions}
                  placeholder="Выберите раздел"
                  ariaLabel="Раздел данных"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-[12px] font-medium text-[#525866]">
                  Лист таблицы
                </Label>
                <CustomSelect
                  value={sheet}
                  onChange={setSheet}
                  options={sheetOptions}
                  ariaLabel="Лист таблицы"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-[12px] font-medium text-[#525866]">
                  Режим импорта
                </Label>
                <CustomSelect
                  value={mode}
                  onChange={setMode}
                  options={MODE_OPTIONS}
                  ariaLabel="Режим импорта"
                />
              </div>
            </div>

            {mode !== "create" && (
              <div className="max-w-sm space-y-1.5">
                <Label className="text-[12px] font-medium text-[#525866]">
                  Уникальное поле для поиска совпадений
                </Label>
                <CustomSelect
                  value={matchField}
                  onChange={setMatchField}
                  options={uniqueFieldOptions}
                  placeholder="Выберите поле"
                  ariaLabel="Уникальное поле"
                />
              </div>
            )}

            <div className="divide-y divide-[#EEF0F3] rounded-lg border border-[#E4E7EC]">
              {activeSheet.headers.map((header, index) => (
                <div
                  key={`${index}-${header}`}
                  className="grid items-center gap-3 px-4 py-2.5 sm:grid-cols-2"
                >
                  <span className="truncate text-[13px] font-medium text-[#111318]">
                    {header || `Колонка ${index + 1}`}
                  </span>
                  <CustomSelect
                    size="sm"
                    value={mapping[index] || ""}
                    onChange={(val) =>
                      setMapping((old) => ({ ...old, [index]: val }))
                    }
                    options={mappingOptions}
                    placeholder="Не импортировать"
                    ariaLabel={`Сопоставление для ${header || index + 1}`}
                  />
                </div>
              ))}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={SETTINGS_BTN_SECONDARY}
                disabled={busy || !mapped.length}
                onClick={configure}
              >
                Сохранить сопоставление
              </button>
              <button
                type="button"
                className={SETTINGS_BTN_SECONDARY}
                disabled={busy || active.phase !== "configured"}
                onClick={preview}
              >
                Проверить без записи
              </button>
              <button
                type="button"
                className={SETTINGS_BTN_PRIMARY}
                disabled={busy || !token || Boolean(active.preview?.errorCount)}
                onClick={() => setConfirmState({ kind: "import" })}
              >
                Применить импорт
              </button>
            </div>

            {active.preview && (
              <div className="rounded-lg border border-[#E4E7EC] bg-[#FAFBFB] p-3.5 text-[13px]">
                <p className="tabular-nums text-[#111318]">
                  Всего строк: {active.preview.totalRows} · создать:{" "}
                  {active.preview.createCount} · обновить:{" "}
                  {active.preview.updateCount} · ошибок:{" "}
                  {active.preview.errorCount}
                </p>
                {active.preview.errors.map((item) => (
                  <p
                    className="mt-1 text-[12px] text-[#B42318]"
                    key={`${item.rowNumber}-${item.message}`}
                  >
                    Строка {item.rowNumber}: {item.message}
                  </p>
                ))}
              </div>
            )}
          </div>
        </SettingsPanel>
      )}

      <SettingsPanel
        title="Массовое изменение записей"
        description="До 200 записей пользовательского объекта. Изменение проходит через предпросмотр, журнал аудита и может быть откачено."
      >
        <div className="space-y-3">
          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-[12px] font-medium text-[#525866]">
                Объект
              </Label>
              <CustomSelect
                value={bulkObject}
                onChange={(val) => {
                  setBulkObject(val);
                  setBulkField("");
                  setBulk(null);
                }}
                options={bulkObjectOptions}
                placeholder="Выберите объект"
                ariaLabel="Объект массового изменения"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[12px] font-medium text-[#525866]">
                Поле
              </Label>
              <CustomSelect
                value={bulkField}
                onChange={(val) => {
                  setBulkField(val);
                  setBulk(null);
                }}
                options={bulkFieldOptions}
                placeholder="Выберите поле"
                ariaLabel="Поле массового изменения"
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label
              htmlFor="bulk-ids"
              className="text-[12px] font-medium text-[#525866]"
            >
              Идентификаторы записей
            </Label>
            <Textarea
              id="bulk-ids"
              rows={2}
              value={bulkIds}
              onChange={(e) => {
                setBulkIds(e.target.value);
                setBulk(null);
              }}
              placeholder="Через запятую или с новой строки"
              className="border-[#E4E7EC] text-[13px]"
            />
          </div>
          <div className="space-y-1.5">
            <Label
              htmlFor="bulk-value"
              className="text-[12px] font-medium text-[#525866]"
            >
              Новое значение
            </Label>
            <Input
              id="bulk-value"
              value={bulkValue}
              onChange={(e) => {
                setBulkValue(e.target.value);
                setBulk(null);
              }}
              placeholder="Введите значение"
              className="h-9 border-[#E4E7EC] text-[13px]"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              className={SETTINGS_BTN_SECONDARY}
              disabled={busy || !bulkObject || !bulkField}
              onClick={previewBulk}
            >
              Предпросмотр
            </button>
            <button
              type="button"
              className={SETTINGS_BTN_PRIMARY}
              disabled={busy || !bulk}
              onClick={() =>
                bulk &&
                setConfirmState({
                  kind: "bulk",
                  count: bulk.preview.recordCount,
                })
              }
            >
              Применить
            </button>
            {bulk && (
              <span className="text-[12px] tabular-nums text-[#525866]">
                Будет изменено записей: {bulk.preview.recordCount}
              </span>
            )}
            {lastBulkBatchId && (
              <button
                type="button"
                className={SETTINGS_BTN_DANGER}
                onClick={() =>
                  setConfirmState({
                    kind: "rollback",
                    batchId: lastBulkBatchId,
                  })
                }
              >
                <RotateCcw className="size-3.5" />
                Откатить последнее изменение
              </button>
            )}
          </div>
        </div>
      </SettingsPanel>

      <AlertDialog
        open={Boolean(confirmState)}
        onOpenChange={(isOpen) => !isOpen && setConfirmState(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmState?.kind === "import"
                ? "Применить проверенный импорт?"
                : confirmState?.kind === "rollback"
                  ? "Откатить пакет изменений?"
                  : `Изменить ${confirmState?.count ?? 0} записей?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmState?.kind === "import"
                ? "Проверенные строки будут записаны в CRM. При необходимости пакет можно откатить из истории загрузок."
                : confirmState?.kind === "rollback"
                  ? "Созданные записи будут деактивированы, а обновлённые — возвращены к прежним значениям."
                  : "Новое значение будет применено ко всем выбранным записям."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              variant={
                confirmState?.kind === "rollback" ? "destructive" : "default"
              }
              onClick={() => {
                if (!confirmState) return;
                const action = confirmState;
                setConfirmState(null);
                if (action.kind === "import") executeConfirmImport();
                else if (action.kind === "rollback")
                  executeRollback(action.batchId);
                else executeConfirmBulk();
              }}
            >
              {confirmState?.kind === "rollback" ? "Откатить" : "Подтвердить"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
