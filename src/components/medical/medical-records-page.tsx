import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  ClipboardList,
  ExternalLink,
  FileText,
  Filter as FilterIcon,
  FlaskConical,
  HeartPulse,
  History,
  Loader2,
  MousePointerClick,
  Paperclip,
  Pill,
  Printer,
  Search,
  ShieldAlert,
  Stethoscope,
  Syringe,
  Thermometer,
  UserRound,
  Weight,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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
import { petAgeLabel, petSexLabel } from "@/components/medical/clinical-pet-header";
import { animalTypeLabel } from "@/components/clients/animal-type-data";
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
  date,
  fileSize,
  invoiceStatuses,
  isImage,
  itemTypes,
  money,
  recordStatusBadge,
  recordTypes,
  type Detail,
} from "@/components/medical/medical-records-shared";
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

  // Полная деталь открывается по прямому URL (/medical-records/:id),
  // в т.ч. по кнопке «Открыть полностью» из сводки сплита.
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

  return (
    <div className="space-y-4">
      {/* Поиск и фильтры — на всю ширину, над сплитом */}
      <Card className="shadow-xs">
        <CardContent className="space-y-3 p-3">
          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
            <div className="relative min-w-64 flex-1">
              <Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" />
              <Input
                autoFocus
                className="h-9 pl-9 text-sm"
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
                  className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground"
                >
                  <X className="size-4" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 overflow-x-auto">
              {statusPresets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handlePresetSelect(preset.id)}
                  className={cn(
                    "inline-flex h-8 items-center rounded-lg border px-3 text-xs font-medium transition-colors",
                    preset.active
                      ? "border-foreground bg-foreground text-background"
                      : "border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  {preset.label}
                </button>
              ))}

              <Button
                variant={showFilters ? "secondary" : "outline"}
                size="sm"
                className="h-8 gap-1.5 text-xs"
                onClick={() => setShowFilters(!showFilters)}
              >
                <FilterIcon className="size-3.5" />
                Фильтры
                {(recordType !== "all" || from || to) && (
                  <span className="size-1.5 rounded-full bg-primary" />
                )}
              </Button>

              {filtersActive && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 text-xs text-muted-foreground hover:text-foreground"
                  onClick={resetFilters}
                >
                  <X className="size-3.5" />
                  Сбросить
                </Button>
              )}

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
            </div>
          </div>

          {showFilters && (
            <div className="grid grid-cols-1 gap-2.5 border-t pt-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
                  Тип записи
                </label>
                <Select
                  value={recordType}
                  onValueChange={(v) => {
                    setRecordType(v || "all");
                    setPage(1);
                  }}
                >
                  <SelectTrigger className="h-8 w-full text-xs">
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
                <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
                  Период с
                </label>
                <Input
                  type="date"
                  className="h-8 text-xs"
                  value={from}
                  max={to || undefined}
                  onChange={(e) => {
                    setFrom(e.target.value);
                    setPage(1);
                  }}
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
                  Период по
                </label>
                <Input
                  type="date"
                  className="h-8 text-xs"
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
        </CardContent>
      </Card>

      {/* Master-detail сплит */}
      <div className="grid min-w-0 items-start gap-3 lg:grid-cols-[minmax(0,1.05fr)_minmax(400px,.95fr)]">
        <section className="min-w-0" aria-label="Список медицинских карт">
          <MedicalRecordsList
            navigate={navigate}
            selectedId={selectedId}
            onSelect={(row) => selectRow(row.id)}
            onReset={resetFilters}
            filters={filters}
            onFilters={{ setQuery, setStatus, setRecordType, setFrom, setTo, setMine, setPage }}
          />
        </section>

        <aside className="hidden min-w-0 lg:block" aria-label="Карточка выбранной записи">
          <div className="lg:sticky lg:top-16 lg:h-[calc(100vh-4rem)]">
            <RecordPreviewPanel key={selectedId ?? "empty"} recordId={selectedId} navigate={navigate} />
          </div>
        </aside>
      </div>
    </div>
  );
}

function RecordPreviewPanel({
  recordId,
  navigate,
}: {
  recordId: number | null;
  navigate?: (path: string) => void;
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
        setHistory((historyResp?.items ?? []).filter((item) => item.id !== recordId).slice(0, 10));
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
      <div className="grid min-h-80 place-items-center rounded-xl border bg-card p-8 text-center">
        <div>
          <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-full bg-muted">
            <MousePointerClick className="size-6 text-muted-foreground" />
          </div>
          <p className="font-medium">Выберите запись слева</p>
          <p className="mt-1 max-w-xs text-sm text-muted-foreground">
            Сводка записи, питомец, владелец и история откроются здесь — список и детали будут видны одновременно.
          </p>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="grid h-80 place-items-center rounded-xl border bg-card">
        <Loader2 className="size-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="grid h-80 place-items-center rounded-xl border bg-card p-6 text-center">
        <div>
          <ShieldAlert className="mx-auto mb-3 size-8 text-destructive" />
          <p className="font-medium">Не удалось открыть медкарту</p>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">{error}</p>
        </div>
      </div>
    );
  }

  return <RecordPreview detail={detail} client={client} history={history} navigate={navigate} />;
}

function RecordPreview({
  detail,
  client,
  history,
  navigate,
}: {
  detail: Detail;
  client: ClientSummary | null;
  history: HistoryRecord[];
  navigate?: (path: string) => void;
}) {
  const row = detail.record;
  const badge = recordStatusBadge(row.status);
  const summary = detail.clinicalSummary;
  const allergies = detail.conditions.filter((item) => item.conditionType === "allergy");
  const chronic = detail.conditions.filter((item) => item.conditionType === "chronic");
  const currentWeight = summary?.weights[0];
  const sortedDiagnoses = [...detail.structuredDiagnoses].sort((a, b) =>
    Number(b.status === "confirmed") - Number(a.status === "confirmed"),
  );
  const invoice = detail.invoice;
  const vaccinations = summary?.vaccinations || [];
  const laboratory = summary?.laboratory || [];
  const prescriptions = summary?.prescriptions || [];
  const pet = summary?.pet;

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-xl border bg-card">
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {/* Идентичность питомца */}
        <div className="flex min-w-0 items-center gap-3 rounded-xl bg-gradient-to-br from-muted/70 to-background p-3">
          <AnimalTypeIcon type={pet?.type} className="size-11 shrink-0" iconClassName="size-5.5" />
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-2">
              <h2 className="truncate text-base font-semibold tracking-tight">{row.petName}</h2>
              <span className={cn("shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold", badge.className)}>
                {badge.label}
              </span>
            </div>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              {[pet ? recordTypes[row.recordType] : "", petAgeLabel(row.petBirthday || pet?.birthday)].filter(Boolean).join(" · ") || "Вид не указан"}
            </p>
          </div>
        </div>

        {/* Питомец: порода, пол, чип */}
        <div className="grid grid-cols-2 gap-1.5 text-xs">
          <PreviewFact label="Вид" value={animalTypeLabel(pet?.type)} />
          <PreviewFact label="Порода" value={pet?.breed || "Не указана"} />
          <PreviewFact label="Пол" value={petSexLabel(pet?.sex)} />
          <PreviewFact label="Возраст" value={petAgeLabel(row.petBirthday || pet?.birthday)} />
          {pet?.chipNumber && <PreviewFact label="Чип" value={pet.chipNumber} />}
          <PreviewFact label="Питомец №" value={String(row.petId)} />
        </div>

        {/* Владелец: контакты, долг */}
        <div>
          <SectionTitle icon={UserRound} title="Владелец" />
          {client ? (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 rounded-lg border p-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{client.fullName}</p>
                  <p className="text-xs text-muted-foreground">
                    {[client.phone, client.email].filter(Boolean).join(" · ") || "Контакты не указаны"}
                  </p>
                </div>
                <Button size="sm" variant="ghost" className="h-7 shrink-0 px-2 text-xs" onClick={() => navigate?.(`/clients/${row.clientId}`)}>
                  <ExternalLink className="size-3.5" />
                  Открыть
                </Button>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <div className={cn("rounded-lg border p-2.5", client.debt > 0 ? "border-amber-200/70 bg-amber-50/60 dark:border-amber-900/40 dark:bg-amber-950/20" : "")}>
                  <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Долг</p>
                  <p className={cn("mt-0.5 text-base font-semibold", client.debt > 0 && "text-amber-700 dark:text-amber-400")}>
                    {money(client.debt)}
                  </p>
                </div>
                <div className="rounded-lg border p-2.5">
                  <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Посещение</p>
                  <p className="mt-0.5 truncate text-sm font-medium">
                    {client.lastVisitAt ? date(client.lastVisitAt) : "Не было"}
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2 rounded-lg border p-2.5">
              <span className="truncate text-sm font-medium">{row.clientName}</span>
              <Button size="sm" variant="ghost" className="h-7 shrink-0 px-2 text-xs" onClick={() => navigate?.(`/clients/${row.clientId}`)}>
                <ExternalLink className="size-3.5" />
                Открыть
              </Button>
            </div>
          )}
        </div>

        {/* Диагнозы */}
        {sortedDiagnoses.length > 0 && (
          <div>
            <SectionTitle icon={Stethoscope} title="Диагнозы" />
            <ul className="space-y-1.5">
              {sortedDiagnoses.map((item) => (
                <li
                  key={item.id}
                  className={cn(
                    "rounded-lg border p-2.5",
                    item.status === "confirmed"
                      ? "border-emerald-200/70 bg-emerald-50/60 dark:border-emerald-900/40 dark:bg-emerald-950/20"
                      : "border-muted bg-muted/30",
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 text-sm font-medium">
                      {item.label || item.code || "Диагноз"}
                      {item.code && <span className="ml-1 text-xs text-muted-foreground">({item.code})</span>}
                    </p>
                    <span className="shrink-0 rounded-full bg-background/80 px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                      {item.status === "confirmed" ? "Подтверждён" : "Предварительный"}
                    </span>
                  </div>
                  {item.clinicalNote && <p className="mt-1 text-xs text-muted-foreground">{item.clinicalNote}</p>}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Жалобы */}
        {(row.complaint || row.description) && (
          <div>
            <SectionTitle icon={FileText} title="Жалобы" />
            <p className="whitespace-pre-wrap text-sm">{row.complaint || row.description}</p>
          </div>
        )}

        {/* Описание осмотра */}
        {row.description && row.complaint && (
          <div>
            <SectionTitle icon={ClipboardList} title="Осмотр" />
            <p className="whitespace-pre-wrap text-sm text-muted-foreground">{row.description}</p>
          </div>
        )}

        {/* Рекомендации */}
        {row.recommendation && (
          <div>
            <SectionTitle icon={HeartPulse} title="Рекомендации" />
            <p className="whitespace-pre-wrap text-sm">{row.recommendation}</p>
          </div>
        )}

        {/* Назначения */}
        {detail.items.length > 0 && (
          <div>
            <SectionTitle icon={Pill} title={`Назначения · ${detail.items.length}`} />
            <ul className="space-y-1.5">
              {detail.items.map((item) => (
                <li key={item.id} className="rounded-lg border p-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 text-sm font-medium">{item.name || "Без названия"}</p>
                    <span className="shrink-0 rounded-full bg-muted/50 px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                      {itemTypes[item.itemType] || item.itemType}
                    </span>
                  </div>
                  {(item.dosage || item.frequency || item.duration) && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {[item.dosage, item.frequency, item.duration].filter(Boolean).join(" · ")}
                    </p>
                  )}
                  {item.details && <p className="mt-1 text-xs text-muted-foreground">{item.details}</p>}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Клинические риски */}
        {(allergies.length > 0 || chronic.length > 0) && (
          <div>
            <SectionTitle icon={AlertTriangle} title="Клинические риски" />
            {allergies.length > 0 && (
              <div className="mb-2 rounded-lg border border-red-200/70 bg-red-50/60 p-2.5 dark:border-red-900/40 dark:bg-red-950/20">
                <p className="mb-1 flex items-center gap-1 text-xs font-semibold text-red-700">
                  <AlertTriangle className="size-3.5" />
                  Аллергии
                </p>
                <ul className="space-y-1">
                  {allergies.map((item) => (
                    <li key={item.id} className="truncate text-sm font-medium text-red-800/90" title={item.details || item.name}>
                      {item.name}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {chronic.length > 0 && (
              <div className="rounded-lg border border-amber-200/70 bg-amber-50/60 p-2.5 dark:border-amber-900/40 dark:bg-amber-950/20">
                <p className="mb-1 flex items-center gap-1 text-xs font-semibold text-amber-700">
                  <HeartPulse className="size-3.5" />
                  Хронические состояния
                </p>
                <ul className="space-y-1">
                  {chronic.map((item) => (
                    <li key={item.id} className="truncate text-sm font-medium" title={item.details || item.name}>
                      {item.name}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {/* Анамнез: вакцинации, лаборатория, назначения из истории */}
        {(vaccinations.length > 0 || laboratory.length > 0 || prescriptions.length > 0) && (
          <div>
            <SectionTitle icon={History} title="Анамнез" />
            {vaccinations.length > 0 && (
              <div className="mb-2">
                <p className="mb-1 flex items-center gap-1 text-xs font-semibold text-muted-foreground">
                  <Syringe className="size-3.5" />
                  Вакцинации · {vaccinations.length}
                </p>
                <ul className="space-y-1">
                  {vaccinations.slice(0, 3).map((item) => (
                    <li key={item.id} className="rounded-lg bg-muted/40 p-2">
                      <p className="text-sm font-medium">{item.vaccineName}</p>
                      <p className="text-[10px] text-muted-foreground">
                        {date(item.administeredAt)}
                        {item.nextDueAt ? ` · следующая ${date(item.nextDueAt)}` : ""}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {laboratory.length > 0 && (
              <div className="mb-2">
                <p className="mb-1 flex items-center gap-1 text-xs font-semibold text-muted-foreground">
                  <FlaskConical className="size-3.5" />
                  Лаборатория · {laboratory.length}
                </p>
                <ul className="space-y-1">
                  {laboratory.slice(0, 3).map((item) => (
                    <li key={item.id} className="flex items-center justify-between gap-2 rounded-lg bg-muted/40 p-2">
                      <span className="truncate text-sm">{item.testName}</span>
                      {item.criticalCount > 0 ? (
                        <span className="shrink-0 rounded-full bg-red-500/10 px-2 py-0.5 text-[10px] font-semibold text-red-700 dark:text-red-400">
                          {item.criticalCount} крит.
                        </span>
                      ) : (
                        <span className="shrink-0 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                          Без отклонений
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {prescriptions.length > 0 && (
              <div>
                <p className="mb-1 flex items-center gap-1 text-xs font-semibold text-muted-foreground">
                  <Pill className="size-3.5" />
                  Назначения из истории · {prescriptions.length}
                </p>
                <ul className="space-y-1">
                  {prescriptions.slice(0, 3).map((item) => (
                    <li key={item.id} className="truncate rounded-lg bg-muted/40 p-2 text-sm">
                      {item.name}
                      {item.dosage ? ` · ${item.dosage}` : ""}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {/* Прошлые приёмы */}
        {history.length > 0 && (
          <div>
            <SectionTitle icon={CalendarClock} title={`Прошлые приёмы · ${history.length}`} />
            <ul className="space-y-1.5">
              {history.slice(0, 8).map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => navigate?.(`/medical-records/${item.id}`)}
                    className="w-full rounded-lg border p-2.5 text-left transition-colors hover:bg-muted/40"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="min-w-0 truncate text-sm font-medium">{item.petName}</span>
                      <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold", recordTypeTint(item.record_type))}>
                        {recordTypes[item.record_type] || "Другое"}
                      </span>
                    </div>
                    <p className="mt-1 truncate text-xs text-muted-foreground">{item.diagnosis || "Без диагноза"}</p>
                    <p className="mt-0.5 text-[10px] text-muted-foreground">{date(item.created_at)}</p>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Виталы визита */}
        {(row.weight != null || row.temperature != null || currentWeight) && (
          <div>
            <SectionTitle icon={Thermometer} title="Показатели визита" />
            <div className="grid grid-cols-2 gap-2">
              {row.weight != null && <VitalTile icon={Weight} label="Вес" value={`${row.weight.toLocaleString("ru-RU")} кг`} tone="sky" />}
              {row.temperature != null && (
                <VitalTile icon={Thermometer} label="Температура" value={`${row.temperature.toLocaleString("ru-RU")} °C`} tone="orange" />
              )}
              {currentWeight && row.weight == null && (
                <VitalTile icon={Weight} label="Последний вес" value={`${currentWeight.weight.toLocaleString("ru-RU")} кг`} tone="sky" muted />
              )}
            </div>
          </div>
        )}

        {/* Счёт */}
        {invoice && (
          <div>
            <SectionTitle icon={Printer} title="Счёт" />
            <div className="flex items-center justify-between gap-2 rounded-lg border p-2.5">
              <div className="min-w-0">
                <p className="text-sm font-semibold">{money(invoice.amount)}</p>
                <p className="text-xs text-muted-foreground">Оплачено {money(invoice.paidAmount)}</p>
              </div>
              <span className="shrink-0 rounded-full bg-muted/50 px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                {invoiceStatuses[invoice.status] || invoice.status}
              </span>
            </div>
          </div>
        )}

        {/* Контекст */}
        <div className="grid grid-cols-2 gap-1.5 text-xs">
          <PreviewFact label="Запись" value={`№ ${row.id}`} />
          <PreviewFact label="Приём" value={date(row.createdAt)} />
          <PreviewFact label="Врач" value={row.doctorName || row.authorName || "Не указан"} />
          <PreviewFact label="Владелец" value={row.clientName} />
        </div>

        {/* Дополнения */}
        {detail.addenda.length > 0 && (
          <div>
            <SectionTitle icon={FileText} title={`Дополнения · ${detail.addenda.length}`} />
            <ul className="space-y-1.5">
              {detail.addenda.slice(0, 3).map((item) => (
                <li key={item.id} className="rounded-lg bg-muted/40 p-2.5">
                  <p className="text-sm">{item.content}</p>
                  <p className="mt-1 text-[10px] text-muted-foreground">{item.authorName} · {date(item.createdAt)}</p>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Вложения */}
        {detail.attachments.length > 0 && (
          <div>
            <SectionTitle icon={Paperclip} title={`Вложения · ${detail.attachments.length}`} />
            <ul className="grid grid-cols-4 gap-2">
              {detail.attachments.slice(0, 12).map((item) => (
                <li key={item.id}>
                  <a
                    href={`/api/medical-records/${row.id}/attachments/${item.id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="group flex w-full flex-col items-center gap-1 rounded-lg border bg-muted/40 p-2 text-center transition-colors hover:bg-muted/70"
                    title={`${item.fileName} · ${fileSize(item.sizeBytes)}`}
                  >
                    <span className="grid size-14 place-items-center overflow-hidden rounded-md border bg-background">
                      {isImage(item.mimeType) ? (
                        <img
                          src={`/api/medical-records/${row.id}/attachments/${item.id}`}
                          alt={item.fileName}
                          loading="lazy"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <FileText className="size-5 text-muted-foreground" />
                      )}
                    </span>
                    <span className="w-full truncate text-[10px] text-muted-foreground">{item.fileName}</span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* Действия — фиксированы внизу */}
      <div className="border-t p-3">
        <Button className="w-full" onClick={() => navigate?.(`/medical-records/${row.id}`)}>
          Открыть полностью
          <ArrowRight className="size-4" />
        </Button>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <Button variant="outline" className="w-full" onClick={() => navigate?.(`/pets/${row.petId}`)}>
            <ExternalLink className="size-4" />
            Питомец
          </Button>
          <Button variant="outline" className="w-full" onClick={() => navigate?.(`/clients/${row.clientId}`)}>
            <ClipboardList className="size-4" />
            Клиент
          </Button>
        </div>
      </div>
    </div>
  );
}

function recordTypeTint(value: string) {
  return {
    consultation: "bg-sky-500/10 text-sky-700 dark:text-sky-400",
    procedure: "bg-violet-500/10 text-violet-700 dark:text-violet-400",
    diagnostic: "bg-cyan-500/10 text-cyan-700 dark:text-cyan-400",
    laboratory: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
    surgery: "bg-rose-500/10 text-rose-700 dark:text-rose-400",
    vaccination: "bg-amber-500/10 text-amber-700 dark:text-amber-400",
  }[value] || "bg-muted text-muted-foreground";
}

function SectionTitle({ icon: Icon, title }: { icon: typeof Stethoscope; title: string }) {
  return (
    <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
      <Icon className="size-3.5" />
      {title}
    </p>
  );
}

function VitalTile({
  icon: Icon,
  label,
  value,
  tone,
  muted,
}: {
  icon: typeof Weight;
  label: string;
  value: string;
  tone: "sky" | "orange";
  muted?: boolean;
}) {
  return (
    <div className={cn("rounded-lg border p-2.5", muted ? "border-dashed" : "")}>
      <p className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
        <Icon className={cn("size-3.5", tone === "sky" ? "text-sky-600 dark:text-sky-400" : "text-orange-600 dark:text-orange-400")} />
        {label}
      </p>
      <p className="mt-1 text-base font-semibold">{value}</p>
    </div>
  );
}

function PreviewFact({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md bg-muted/40 px-2.5 py-2">
      <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-0.5 truncate font-medium">{value}</p>
    </div>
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
