import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  ExternalLink,
  FileText,
  Filter as FilterIcon,
  HeartPulse,
  Loader2,
  MousePointerClick,
  Printer,
  Search,
  ShieldAlert,
  Stethoscope,
  Thermometer,
  Weight,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SavedViews } from "@/components/ui/saved-views";
import { AnimalTypeIcon } from "@/components/clients/animal-type-icon";
import { animalTypeLabel } from "@/components/clients/animal-type-data";
import { petAgeLabel, petSexLabel } from "@/components/medical/clinical-pet-header";
import { ClinicalRichContent, clinicalTextPreview } from "@/components/medical/clinical-rich-editor";
import { MedicalRecordDetail } from "@/components/medical/medical-record-detail";
import {
  MedicalRecordsList,
  buildListQuery,
  dateParam,
  listStatuses,
  readListParamsFromUrl,
} from "@/components/medical/medical-records-list";
import {
  api,
  cleanDoctorName,
  date,
  fileSize,
  invoiceStatuses,
  isImage,
  itemTypes,
  money,
  pluralRu,
  recordStatusBadge,
  recordTypes,
  type Detail,
  type MedicalRecordsSummary,
  type RecordRow,
} from "@/components/medical/medical-records-shared";
import { formatClinicDate } from "@/lib/clinic-time";
import { cn } from "@/lib/utils";

export function MedicalRecordsPage({
  recordId,
  navigate,
}: {
  recordId?: number | null;
  navigate?: (path: string) => void;
}) {
  const initial = useMemo(readListParamsFromUrl, []);
  const [query, setQuery] = useState(initial.query);
  const [status, setStatus] = useState(initial.status);
  const [recordType, setRecordType] = useState(initial.recordType);
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [mine, setMine] = useState(initial.mine);
  const [page, setPage] = useState(initial.page);
  const [showFilters, setShowFilters] = useState(
    Boolean(initial.from || initial.to || initial.recordType !== "all"),
  );
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [summary, setSummary] = useState<MedicalRecordsSummary | null>(null);

  const filters = useMemo(
    () => ({ query, status, recordType, from, to, mine, page }),
    [query, status, recordType, from, to, mine, page],
  );

  const queryString = useMemo(() => buildListQuery(filters), [filters]);

  useEffect(() => {
    if (!window.location.pathname.startsWith("/medical-records")) return;
    const url = `${window.location.pathname}${queryString ? `?${queryString}` : ""}`;
    if (window.location.pathname + window.location.search !== url) {
      window.history.replaceState({}, "", url);
    }
  }, [queryString]);

  const filtersActive =
    Boolean(query.trim()) ||
    status !== "all" ||
    recordType !== "all" ||
    Boolean(from) ||
    Boolean(to) ||
    mine;

  const extraFiltersCount =
    Number(recordType !== "all") + Number(Boolean(from)) + Number(Boolean(to));

  const resetFilters = () => {
    setQuery("");
    setStatus("all");
    setRecordType("all");
    setFrom("");
    setTo("");
    setMine(false);
    setPage(1);
    setShowFilters(false);
  };

  const handleListLoaded = useCallback(
    (payload: {
      items: RecordRow[];
      total: number;
      summary?: MedicalRecordsSummary;
    }) => {
      if (payload.summary) setSummary(payload.summary);
      if (typeof window === "undefined") return;
      if (!window.matchMedia("(min-width: 1024px)").matches) return;
      setSelectedId((current) => {
        if (payload.items.length === 0) return null;
        if (current != null && payload.items.some((item) => item.id === current)) {
          return current;
        }
        return payload.items[0].id;
      });
    },
    [],
  );

  // Полная деталь открывается по прямому URL (/medical-records/:id)
  if (recordId) {
    return <MedicalRecordDetail key={recordId} recordId={recordId} navigate={navigate} />;
  }

  const selectRow = (rowId: number) => {
    if (window.matchMedia("(min-width: 1024px)").matches) {
      setSelectedId(rowId);
    } else {
      navigate?.(`/medical-records/${rowId}`);
    }
  };

  const statusPresets = [
    { id: "all", label: "Все", active: !mine && status === "all" },
    { id: "mine_draft", label: "Мои черновики", active: mine && status === "draft" },
    { id: "draft", label: "Черновики", active: !mine && status === "draft" },
    { id: "completed", label: "Завершённые", active: !mine && status === "completed" },
    { id: "archived", label: "В архиве", active: !mine && status === "archived" },
  ];

  const handlePresetSelect = (id: string) => {
    setPage(1);
    if (id === "all") {
      setMine(false);
      setStatus("all");
    } else if (id === "mine_draft") {
      setMine(true);
      setStatus("draft");
    } else if (id === "draft") {
      setMine(false);
      setStatus("draft");
    } else if (id === "completed") {
      setMine(false);
      setStatus("completed");
    } else if (id === "archived") {
      setMine(false);
      setStatus("archived");
    }
  };

  const kpiCells = [
    {
      id: "all",
      label: "Активных медкарт",
      value: summary ? summary.totalActive : "—",
      active: !mine && status === "all",
    },
    {
      id: "mine_draft",
      label: "Мои черновики",
      value: summary ? summary.myDrafts : "—",
      active: mine && status === "draft",
      accent: Boolean(summary && summary.myDrafts > 0),
    },
    {
      id: "draft",
      label: "Все черновики",
      value: summary ? summary.drafts : "—",
      active: !mine && status === "draft",
    },
    {
      id: "completed",
      label: "Завершено за 7 дней",
      value: summary ? summary.completed7d : "—",
      active: !mine && status === "completed",
    },
  ];

  return (
    <div className="min-w-0 space-y-3.5">
      {/* Шапка экрана (1 чистая строка) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1
          className="text-[21px] font-semibold leading-tight tracking-[-0.02em] text-[#111318]"
          style={{ fontFamily: "var(--font-heading)" }}
        >
          Медкарты
        </h1>

        <div className="flex flex-wrap items-center gap-2">
          <SavedViews
            pageKey="medical_records"
            currentFilters={{ query, status, recordType, from, to, mine: mine ? "1" : "" }}
            currentColumns={[]}
            currentSortField=""
            currentSortDirection="asc"
            onApply={(view) => {
              const vf = view.filters as Record<string, string>;
              setQuery(vf.query || "");
              setStatus(listStatuses.includes(vf.status) ? vf.status : "all");
              setRecordType(vf.recordType in recordTypes ? vf.recordType : "all");
              setFrom(dateParam.test(vf.from || "") ? vf.from : "");
              setTo(dateParam.test(vf.to || "") ? vf.to : "");
              setMine(vf.mine === "1");
              setPage(1);
            }}
          />
          <Button
            size="sm"
            className="h-[34px] bg-[#111318] px-3.5 text-[13px] font-medium text-white hover:bg-[#232732]"
            onClick={() => navigate?.("/appointments")}
          >
            <Calendar className="size-3.5" />
            В расписание
          </Button>
        </div>
      </div>

      {/* Единая полноширинная KPI-лента v3 */}
      <div className="grid grid-cols-2 divide-x divide-y divide-[#EEF0F3] overflow-hidden rounded-[10px] border border-[#E4E7EC] bg-white sm:grid-cols-4 sm:divide-y-0">
        {kpiCells.map((cell) => (
          <button
            key={cell.id}
            type="button"
            onClick={() => handlePresetSelect(cell.id)}
            className={cn(
              "flex flex-col items-start px-4 py-3 text-left transition-colors hover:bg-[#FAFBFB] focus-visible:outline-none",
              cell.active && "bg-[#F5FAF9]",
            )}
          >
            <span className="text-[12px] font-medium text-[#525866]">{cell.label}</span>
            <span
              className={cn(
                "mt-1 text-[22px] font-semibold leading-none tracking-[-0.02em] tabular-nums",
                cell.active || cell.accent ? "text-[#0F766E]" : "text-[#111318]",
              )}
              style={{ fontFamily: "var(--font-heading)" }}
            >
              {typeof cell.value === "number"
                ? new Intl.NumberFormat("ru-RU").format(cell.value)
                : cell.value}
            </span>
          </button>
        ))}
      </div>

      {/* Полоса поиска и фильтров */}
      <div className="rounded-[10px] border border-[#E4E7EC] bg-white p-3">
        <div className="flex flex-col gap-2.5 xl:flex-row xl:items-center">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[#868C98]" />
            <Input
              className="h-[34px] border-[#E4E7EC] bg-white pl-9 pr-8 text-[13px] text-[#111318] placeholder:text-[#868C98]"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Поиск по питомцу, владельцу, врачу, диагнозу или жалобам..."
            />
            {query && (
              <button
                type="button"
                aria-label="Очистить поиск"
                onClick={() => {
                  setQuery("");
                  setPage(1);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#868C98] hover:text-[#111318]"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Сегментированный контрол статусов */}
            <div className="inline-flex max-w-full items-center overflow-x-auto rounded-lg bg-[#ECEEF2] p-0.5">
              {statusPresets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handlePresetSelect(preset.id)}
                  className={cn(
                    "whitespace-nowrap rounded-[6px] px-2.5 py-1 text-[12px] font-medium transition-colors",
                    preset.active
                      ? "bg-white text-[#111318]"
                      : "text-[#525866] hover:text-[#111318]",
                  )}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <Button
              variant="outline"
              size="sm"
              className={cn(
                "h-[34px] gap-1.5 border-[#E4E7EC] bg-white text-[12px] text-[#111318] hover:bg-[#FAFBFB]",
                showFilters && "border-[#111318] bg-[#FAFBFB]",
              )}
              onClick={() => setShowFilters(!showFilters)}
            >
              <FilterIcon className="size-3.5 text-[#525866]" />
              Фильтры
              {extraFiltersCount > 0 && (
                <span className="inline-flex size-4 items-center justify-center rounded-full bg-[#0F766E] text-[10px] font-semibold text-white tabular-nums">
                  {extraFiltersCount}
                </span>
              )}
            </Button>

            {/* Зафиксирована справа, не сдвигает контролы при активации */}
            <Button
              variant="ghost"
              size="sm"
              disabled={!filtersActive}
              className={cn(
                "h-[34px] px-2.5 text-[12px]",
                filtersActive
                  ? "text-[#525866] hover:bg-[#F2F4F7] hover:text-[#111318]"
                  : "pointer-events-none opacity-40",
              )}
              onClick={resetFilters}
            >
              <X className="size-3.5" />
              Сбросить
            </Button>
          </div>
        </div>

        {showFilters && (
          <div className="mt-3 grid grid-cols-1 gap-3 border-t border-[#EEF0F3] pt-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#525866]">
                Тип записи
              </label>
              <Select
                value={recordType}
                onValueChange={(v) => {
                  setRecordType(v || "all");
                  setPage(1);
                }}
              >
                <SelectTrigger className="h-[34px] w-full border-[#E4E7EC] bg-white text-[13px]">
                  <SelectValue>
                    {recordType === "all" ? "Все типы" : recordTypes[recordType]}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Все типы</SelectItem>
                  {Object.entries(recordTypes).map(([k, v]) => (
                    <SelectItem key={k} value={k}>
                      {v}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#525866]">
                Дата с
              </label>
              <Input
                type="date"
                className="h-[34px] border-[#E4E7EC] bg-white text-[13px] tabular-nums"
                value={from}
                max={to || undefined}
                onChange={(e) => {
                  setFrom(e.target.value);
                  setPage(1);
                }}
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#525866]">
                Дата по
              </label>
              <Input
                type="date"
                className="h-[34px] border-[#E4E7EC] bg-white text-[13px] tabular-nums"
                value={to}
                min={from || undefined}
                onChange={(e) => {
                  setTo(e.target.value);
                  setPage(1);
                }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Master-Detail сплит (46% / 54% на десктопе) */}
      <div className="grid min-w-0 items-start gap-3.5 lg:grid-cols-[minmax(0,46%)_minmax(0,54%)]">
        <section className="min-w-0" aria-label="Список медицинских карт">
          <MedicalRecordsList
            navigate={navigate}
            selectedId={selectedId}
            onSelect={(row) => selectRow(row.id)}
            onReset={resetFilters}
            onLoaded={handleListLoaded}
            filters={filters}
            onFilters={{ setQuery, setStatus, setRecordType, setFrom, setTo, setMine, setPage }}
          />
        </section>

        <aside className="hidden min-w-0 lg:block" aria-label="Предпросмотр выбранной медкарты">
          <div className="lg:sticky lg:top-16 lg:max-h-[calc(100vh-5rem)]">
            <RecordPreviewPanel
              key={selectedId ?? "empty"}
              recordId={selectedId}
              navigate={navigate}
              onSelectRecord={(nextId) => setSelectedId(nextId)}
            />
          </div>
        </aside>
      </div>
    </div>
  );
}

function RecordPreviewPanel({
  recordId,
  navigate,
  onSelectRecord,
}: {
  recordId: number | null;
  navigate?: (path: string) => void;
  onSelectRecord?: (id: number) => void;
}) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [client, setClient] = useState<ClientSummary | null>(null);
  const [history, setHistory] = useState<HistoryRecord[]>([]);
  const [loading, setLoading] = useState(Boolean(recordId));
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (recordId == null) {
      setDetail(null);
      setClient(null);
      setHistory([]);
      setLoading(false);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const detailData = await api<Detail>(`/api/medical-records/${recordId}`);
      setDetail(detailData);
      const clientId = detailData.record.clientId;
      if (clientId) {
        const [clientResp, historyResp] = await Promise.all([
          api<{ client: ClientSummary }>(`/api/clients/${clientId}`).catch(() => null),
          api<{ items: HistoryRecord[] }>(`/api/clients/${clientId}/medical-records`).catch(() => null),
        ]);
        setClient(clientResp?.client ?? null);
        setHistory((historyResp?.items ?? []).filter((item) => item.id !== recordId).slice(0, 8));
      } else {
        setClient(null);
        setHistory([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось загрузить запись");
      setDetail(null);
    } finally {
      setLoading(false);
    }
  }, [recordId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (recordId == null) {
    return (
      <div className="grid h-full min-h-80 place-items-center rounded-[10px] border border-[#E4E7EC] bg-white p-8 text-center">
        <div>
          <div className="mx-auto mb-3 flex size-10 items-center justify-center rounded-full bg-[#F6F7F8] text-[#868C98]">
            <MousePointerClick className="size-5" />
          </div>
          <p
            className="text-[15px] font-semibold text-[#111318]"
            style={{ fontFamily: "var(--font-heading)" }}
          >
            Выберите запись слева
          </p>
          <p className="mt-1 max-w-xs text-[13px] text-[#525866]">
            Сводка приёма, клинические риски, диагнозы и назначения появятся здесь.
          </p>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="grid h-full min-h-80 place-items-center rounded-[10px] border border-[#E4E7EC] bg-white">
        <Loader2 className="size-5 animate-spin text-[#868C98]" />
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="grid h-full min-h-80 place-items-center rounded-[10px] border border-[#E4E7EC] bg-white p-6 text-center">
        <div>
          <ShieldAlert className="mx-auto mb-3 size-7 text-[#B42318]" />
          <p className="text-[14px] font-semibold text-[#111318]">
            Не удалось открыть медкарту
          </p>
          <p className="mt-1 max-w-sm text-[13px] text-[#525866]">{error}</p>
        </div>
      </div>
    );
  }

  return (
    <RecordPreview
      detail={detail}
      client={client}
      history={history}
      navigate={navigate}
      onSelectRecord={onSelectRecord}
    />
  );
}

function RecordPreview({
  detail,
  client,
  history,
  navigate,
  onSelectRecord,
}: {
  detail: Detail;
  client: ClientSummary | null;
  history: HistoryRecord[];
  navigate?: (path: string) => void;
  onSelectRecord?: (id: number) => void;
}) {
  const row = detail.record;
  const badge = recordStatusBadge(row.status);
  const summary = detail.clinicalSummary;
  const allergies = detail.conditions.filter((item) => item.conditionType === "allergy");
  const chronic = detail.conditions.filter((item) => item.conditionType === "chronic");
  const currentWeight = summary?.weights[0];
  const sortedDiagnoses = [...detail.structuredDiagnoses].sort(
    (a, b) => Number(b.status === "confirmed") - Number(a.status === "confirmed"),
  );
  const invoice = detail.invoice;
  const vaccinations = summary?.vaccinations || [];
  const laboratory = summary?.laboratory || [];
  const pet = summary?.pet;
  const doctorName =
    cleanDoctorName(row.doctorName || row.authorName) || "Не указан";

  const petSubtitle = [
    animalTypeLabel(pet?.type || row.petType),
    pet?.breed || row.petBreed,
    petSexLabel(pet?.sex),
    row.petBirthday ? petAgeLabel(row.petBirthday) : "",
  ]
    .filter(Boolean)
    .join(" · ");

  const hasComplaint = Boolean(clinicalTextPreview(row.complaint));
  const hasDescription = Boolean(clinicalTextPreview(row.description));
  const hasDiagnosisText = Boolean(clinicalTextPreview(row.diagnosis));
  const hasRecommendation = Boolean(clinicalTextPreview(row.recommendation));

  return (
    <div className="flex max-h-[calc(100vh-5rem)] flex-col overflow-hidden rounded-[10px] border border-[#E4E7EC] bg-white">
      {/* Шапка пациента — фиксирована сверху */}
      <div className="shrink-0 border-b border-[#EEF0F3] px-5 py-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <AnimalTypeIcon
              type={pet?.type || row.petType}
              className="size-10 shrink-0"
              iconClassName="size-5"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  className="truncate text-[17px] font-semibold tracking-[-0.02em] text-[#111318]"
                  style={{ fontFamily: "var(--font-heading)" }}
                >
                  {row.petName}
                </h2>
                <span
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1.5 text-[12px] font-medium",
                    badge.textClassName,
                  )}
                >
                  <span className={cn("size-1.5 rounded-full", badge.dotClassName)} />
                  {badge.label}
                </span>
              </div>
              <p className="mt-0.5 truncate text-[12.5px] text-[#525866]">
                {petSubtitle || "Вид не указан"}
                {pet?.chipNumber ? ` · Чип ${pet.chipNumber}` : ""}
              </p>
            </div>
          </div>

          <span className="shrink-0 text-[12px] tabular-nums text-[#868C98]">
            № {row.id}
          </span>
        </div>

        {/* Метаданные визита + виталы в одну компактную полосу */}
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px] text-[#525866]">
          <span className="tabular-nums">{date(row.createdAt)}</span>
          <span>{recordTypes[row.recordType] || "Другое"}</span>
          <span>Врач: {doctorName}</span>
          {(row.weight != null || currentWeight) && (
            <span className="inline-flex items-center gap-1 font-medium tabular-nums text-[#111318]">
              <Weight className="size-3.5 text-[#868C98]" />
              {(row.weight ?? currentWeight?.weight)?.toLocaleString("ru-RU")} кг
              {row.weight == null && (
                <span className="font-normal text-[#868C98]">(ранее)</span>
              )}
            </span>
          )}
          {row.temperature != null && (
            <span className="inline-flex items-center gap-1 font-medium tabular-nums text-[#111318]">
              <Thermometer className="size-3.5 text-[#868C98]" />
              {row.temperature.toLocaleString("ru-RU")} °C
            </span>
          )}
        </div>
      </div>

      {/* Тело превью */}
      <div className="min-h-0 flex-1 divide-y divide-[#EEF0F3] overflow-y-auto px-5">
        {/* Клинические риски — сразу наверху */}
        {(allergies.length > 0 || chronic.length > 0) && (
          <div className="space-y-2 py-3.5">
            {allergies.length > 0 && (
              <div className="rounded-lg border border-[#FECACA] bg-[#FEF3F2] px-3 py-2">
                <p className="flex items-center gap-1.5 text-[12px] font-semibold text-[#B42318]">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  Аллергии: {allergies.map((a) => a.name).join(", ")}
                </p>
              </div>
            )}
            {chronic.length > 0 && (
              <div className="rounded-lg border border-[#E4E7EC] bg-[#FAFBFB] px-3 py-2">
                <p className="flex items-center gap-1.5 text-[12px] font-medium text-[#111318]">
                  <HeartPulse className="size-3.5 shrink-0 text-[#525866]" />
                  Хронические состояния: {chronic.map((c) => c.name).join(", ")}
                </p>
              </div>
            )}
          </div>
        )}

        {/* Диагнозы */}
        {(sortedDiagnoses.length > 0 || hasDiagnosisText) && (
          <div className="py-3.5">
            <PreviewSectionTitle title="Диагноз" />
            {sortedDiagnoses.length > 0 && (
              <ul className="divide-y divide-[#EEF0F3]">
                {sortedDiagnoses.map((item) => (
                  <li key={item.id} className="py-2 first:pt-0 last:pb-0">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="text-[13.5px] font-medium text-[#111318]">
                        {item.label || item.code || "Диагноз"}
                        {item.code && (
                          <span className="ml-1.5 text-[12px] tabular-nums text-[#868C98]">
                            {item.code}
                          </span>
                        )}
                      </p>
                      <span
                        className={cn(
                          "inline-flex shrink-0 items-center gap-1.5 text-[11.5px] font-medium",
                          item.status === "confirmed" ? "text-[#0F766E]" : "text-[#525866]",
                        )}
                      >
                        <span
                          className={cn(
                            "size-1.5 rounded-full",
                            item.status === "confirmed" ? "bg-[#0F766E]" : "bg-[#98A2B3]",
                          )}
                        />
                        {item.status === "confirmed" ? "Подтверждён" : "Предварительный"}
                      </span>
                    </div>
                    {item.clinicalNote && (
                      <p className="mt-0.5 text-[12.5px] text-[#525866]">{item.clinicalNote}</p>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {hasDiagnosisText && (
              <div className={cn(sortedDiagnoses.length > 0 && "mt-2 border-t border-[#EEF0F3] pt-2")}>
                <ClinicalRichContent html={row.diagnosis} className="text-[13.5px] text-[#111318]" />
              </div>
            )}
          </div>
        )}

        {/* Жалобы и анамнез */}
        {hasComplaint && (
          <div className="py-3.5">
            <PreviewSectionTitle title="Жалобы и анамнез" />
            <ClinicalRichContent html={row.complaint} className="text-[13.5px] text-[#111318]" />
          </div>
        )}

        {/* Объективный осмотр */}
        {hasDescription && (
          <div className="py-3.5">
            <PreviewSectionTitle title="Объективный осмотр" />
            <ClinicalRichContent html={row.description} className="text-[13.5px] text-[#111318]" />
          </div>
        )}

        {/* Рекомендации */}
        {hasRecommendation && (
          <div className="py-3.5">
            <PreviewSectionTitle title="Рекомендации владельцу" />
            <ClinicalRichContent html={row.recommendation} className="text-[13.5px] text-[#111318]" />
          </div>
        )}

        {/* Назначения */}
        {detail.items.length > 0 && (
          <div className="py-3.5">
            <PreviewSectionTitle title={`Назначения · ${detail.items.length}`} />
            <ul className="divide-y divide-[#EEF0F3]">
              {detail.items.map((item) => (
                <li key={item.id} className="py-2 first:pt-0 last:pb-0">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-[13.5px] font-medium text-[#111318]">
                      {item.name || "Без названия"}
                    </p>
                    <span className="shrink-0 text-[11.5px] text-[#868C98]">
                      {itemTypes[item.itemType] || item.itemType}
                    </span>
                  </div>
                  {(item.dosage || item.frequency || item.duration) && (
                    <p className="mt-0.5 text-[12.5px] text-[#525866]">
                      {[item.dosage, item.frequency, item.duration].filter(Boolean).join(" · ")}
                    </p>
                  )}
                  {item.details && (
                    <p className="mt-0.5 text-[12px] text-[#868C98]">{item.details}</p>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Если клиническая часть пуста (свежий черновик) */}
        {!sortedDiagnoses.length &&
          !hasDiagnosisText &&
          !hasComplaint &&
          !hasDescription &&
          !hasRecommendation &&
          !detail.items.length && (
            <div className="py-6 text-center">
              <Stethoscope className="mx-auto mb-2 size-5 text-[#868C98]" />
              <p className="text-[13px] font-medium text-[#111318]">
                Клинические поля ещё не заполнены
              </p>
              <p className="mt-0.5 text-[12px] text-[#525866]">
                Откройте приём или полную карточку, чтобы внести осмотр и назначения.
              </p>
            </div>
          )}

        {/* Владелец и счёт */}
        <div className="py-3.5">
          <PreviewSectionTitle title="Владелец и расчёт" />
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <button
                type="button"
                onClick={() => navigate?.(`/clients/${row.clientId}`)}
                className="truncate text-[13.5px] font-medium text-[#0F766E] hover:underline"
              >
                {client?.fullName || row.clientName}
              </button>
              {client && (
                <p className="mt-0.5 truncate text-[12px] text-[#525866]">
                  {[client.phone, client.email].filter(Boolean).join(" · ") || "Контакты не указаны"}
                </p>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-3 text-right tabular-nums">
              {client && client.debt > 0 && (
                <div>
                  <p className="text-[11px] text-[#868C98]">Долг</p>
                  <p className="text-[13px] font-semibold text-[#B42318]">
                    {money(client.debt)}
                  </p>
                </div>
              )}
              {invoice && (
                <div>
                  <p className="text-[11px] text-[#868C98]">
                    {invoiceStatuses[invoice.status] || "Счёт"}
                  </p>
                  <p className="text-[13px] font-semibold text-[#111318]">
                    {money(invoice.amount)}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Анамнез: вакцинации и лаборатория */}
        {(vaccinations.length > 0 || laboratory.length > 0) && (
          <div className="space-y-2.5 py-3.5">
            <PreviewSectionTitle title="Анамнез пациента" />
            {vaccinations.length > 0 && (
              <div>
                <p className="mb-1 text-[12px] font-medium text-[#525866]">
                  Вакцинации ({vaccinations.length})
                </p>
                <ul className="space-y-1 text-[12.5px]">
                  {vaccinations.slice(0, 3).map((item) => (
                    <li
                      key={item.id}
                      className="flex items-baseline justify-between gap-2 text-[#111318]"
                    >
                      <span className="truncate">{item.vaccineName}</span>
                      <span className="shrink-0 text-[12px] tabular-nums text-[#868C98]">
                        {formatClinicDate(item.administeredAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {laboratory.length > 0 && (
              <div>
                <p className="mb-1 text-[12px] font-medium text-[#525866]">
                  Лаборатория ({laboratory.length})
                </p>
                <ul className="space-y-1 text-[12.5px]">
                  {laboratory.slice(0, 3).map((item) => (
                    <li key={item.id} className="flex items-center justify-between gap-2">
                      <span className="truncate text-[#111318]">{item.testName}</span>
                      {item.criticalCount > 0 ? (
                        <span className="shrink-0 text-[11.5px] font-semibold text-[#B42318]">
                          {pluralRu(item.criticalCount, "отклонение", "отклонения", "отклонений")}
                        </span>
                      ) : (
                        <span className="shrink-0 text-[11.5px] font-medium text-[#0F766E]">
                          В норме
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {/* Дополнения */}
        {detail.addenda.length > 0 && (
          <div className="py-3.5">
            <PreviewSectionTitle title={`Дополнения · ${detail.addenda.length}`} />
            <ul className="space-y-2">
              {detail.addenda.slice(0, 3).map((item) => (
                <li key={item.id} className="text-[13px] text-[#111318]">
                  <ClinicalRichContent html={item.content} className="text-[13px]" />
                  <p className="mt-0.5 text-[11.5px] tabular-nums text-[#868C98]">
                    {cleanDoctorName(item.authorName) || "Сотрудник"} · {date(item.createdAt)}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Вложения */}
        {detail.attachments.length > 0 && (
          <div className="py-3.5">
            <PreviewSectionTitle title={`Вложения · ${detail.attachments.length}`} />
            <ul className="grid grid-cols-4 gap-2">
              {detail.attachments.slice(0, 8).map((item) => (
                <li key={item.id}>
                  <a
                    href={`/api/medical-records/${row.id}/attachments/${item.id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="group flex w-full flex-col items-center gap-1 rounded-lg border border-[#E4E7EC] bg-[#FAFBFB] p-1.5 text-center transition-colors hover:border-[#D0D5DD]"
                    title={`${item.fileName} · ${fileSize(item.sizeBytes)}`}
                  >
                    <span className="grid size-12 place-items-center overflow-hidden rounded bg-white">
                      {isImage(item.mimeType) ? (
                        <img
                          src={`/api/medical-records/${row.id}/attachments/${item.id}`}
                          alt={item.fileName}
                          loading="lazy"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <FileText className="size-4 text-[#868C98]" />
                      )}
                    </span>
                    <span className="w-full truncate text-[10.5px] text-[#525866]">
                      {item.fileName}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Прошлые приёмы клиента — переключают превью без ухода со сплита */}
        {history.length > 0 && (
          <div className="py-3.5">
            <PreviewSectionTitle title={`Прошлые записи · ${history.length}`} />
            <ul className="divide-y divide-[#EEF0F3]">
              {history.slice(0, 6).map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() =>
                      onSelectRecord
                        ? onSelectRecord(item.id)
                        : navigate?.(`/medical-records/${item.id}`)
                    }
                    className="flex w-full items-baseline justify-between gap-2 py-2 text-left transition-colors hover:text-[#0F766E]"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-medium text-[#111318]">
                        {item.petName} ·{" "}
                        <span className="font-normal text-[#525866]">
                          {clinicalTextPreview(item.diagnosis) ||
                            recordTypes[item.record_type] ||
                            "Без диагноза"}
                        </span>
                      </p>
                    </div>
                    <span className="shrink-0 text-[12px] tabular-nums text-[#868C98]">
                      {formatClinicDate(item.created_at)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* Sticky-футер действий */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[#EEF0F3] bg-[#FAFBFB] px-4 py-3">
        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant="outline"
            className="h-[34px] border-[#E4E7EC] bg-white px-2.5 text-[12.5px] text-[#111318] hover:bg-[#F2F4F7]"
            onClick={() => navigate?.(`/pets/${row.petId}`)}
          >
            <ExternalLink className="size-3.5 text-[#525866]" />
            Питомец
          </Button>
          {row.status === "completed" && (
            <Button
              asChild
              size="sm"
              variant="outline"
              className="h-[34px] border-[#E4E7EC] bg-white px-2.5 text-[12.5px] text-[#111318] hover:bg-[#F2F4F7]"
            >
              <a href={`/api/legal-documents/medical_record/${row.id}/export`} download>
                <Printer className="size-3.5 text-[#525866]" />
                Печать
              </a>
            </Button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {row.status === "draft" && row.appointmentId ? (
            <>
              <Button
                size="sm"
                variant="outline"
                className="h-[34px] border-[#E4E7EC] bg-white px-3 text-[12.5px] text-[#111318] hover:bg-[#F2F4F7]"
                onClick={() => navigate?.(`/medical-records/${row.id}`)}
              >
                Открыть карту
              </Button>
              <Button
                size="sm"
                className="h-[34px] bg-[#111318] px-3.5 text-[12.5px] font-medium text-white hover:bg-[#232732]"
                onClick={() => navigate?.(`/appointments/${row.appointmentId}`)}
              >
                Продолжить приём
                <ArrowRight className="size-3.5" />
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              className="h-[34px] bg-[#111318] px-3.5 text-[12.5px] font-medium text-white hover:bg-[#232732]"
              onClick={() => navigate?.(`/medical-records/${row.id}`)}
            >
              Открыть полностью
              <ArrowRight className="size-3.5" />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

function PreviewSectionTitle({ title }: { title: string }) {
  return (
    <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.04em] text-[#868C98]">
      {title}
    </p>
  );
}

interface ClientSummary {
  fullName: string;
  phone: string;
  email: string;
  debt: number;
  lastVisitAt: string | null;
}

interface HistoryRecord {
  id: number;
  petName: string;
  record_type: string;
  diagnosis: string;
  created_at: string;
}
