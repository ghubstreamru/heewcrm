import { useMemo, useState } from "react";
import {
  Building2,
  FlaskConical,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {
  LabField,
  LabSlideOver,
  LabStatusDot,
  formatTurnaround,
  labJson,
  labRequest,
  pluralizeRu,
  providerTypeLabels,
  sexLabels,
  slugifyCode,
  speciesLabels,
  type Catalog,
  type CatalogProvider,
  type CatalogTest,
} from "./lab-shared";

type AnalyteRow = {
  code: string;
  codeEdited: boolean;
  name: string;
  valueType: string;
  unit: string;
  method: string;
};

type TurnaroundUnit = "minutes" | "hours" | "days";

function minutesToUnit(minutes: number): { value: string; unit: TurnaroundUnit } {
  const safe = Math.max(1, Math.round(minutes || 1440));
  if (safe % 1440 === 0) return { value: String(safe / 1440), unit: "days" };
  if (safe % 60 === 0) return { value: String(safe / 60), unit: "hours" };
  return { value: String(safe), unit: "minutes" };
}

function unitToMinutes(value: string, unit: TurnaroundUnit): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return 1440;
  if (unit === "days") return Math.round(num * 1440);
  if (unit === "hours") return Math.round(num * 60);
  return Math.round(num);
}

const emptyAnalyteRow = (): AnalyteRow => ({
  code: "",
  codeEdited: false,
  name: "",
  valueType: "number",
  unit: "",
  method: "",
});

export function LabTestsTab({
  catalog,
  canManage,
  busy,
  run,
  createSignal,
}: {
  catalog: Catalog | null;
  canManage: boolean;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  createSignal: number;
}) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"active" | "all" | "deactivated">("active");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [lastSignal, setLastSignal] = useState(createSignal);
  const [editTestId, setEditTestId] = useState<string | null>(null);
  const [showAdvancedCode, setShowAdvancedCode] = useState(false);
  const [codeEdited, setCodeEdited] = useState(false);

  const [testForm, setTestForm] = useState({
    code: "",
    name: "",
    kind: "test",
    discipline: "",
    specimenType: "Кровь",
    container: "Пробирка",
    minimumVolume: "",
    preparation: "",
    storageInstructions: "",
    turnaroundValue: "24",
    turnaroundUnit: "hours" as TurnaroundUnit,
    serviceId: "",
  });
  const [analyteRows, setAnalyteRows] = useState<AnalyteRow[]>([emptyAnalyteRow()]);

  const [rangesTest, setRangesTest] = useState<CatalogTest | null>(null);
  const [rangeForm, setRangeForm] = useState({
    analyteId: "",
    species: "all",
    sex: "all",
    ageUnit: "days" as "days" | "months" | "years",
    minAge: "",
    maxAge: "",
    referenceLow: "",
    referenceHigh: "",
    criticalLow: "",
    criticalHigh: "",
    qualitativeNormal: "",
  });

  const startCreate = () => {
    setEditTestId(null);
    setCodeEdited(false);
    setShowAdvancedCode(false);
    setTestForm({
      code: "",
      name: "",
      kind: "test",
      discipline: "",
      specimenType: "Кровь",
      container: "Пробирка",
      minimumVolume: "",
      preparation: "",
      storageInstructions: "",
      turnaroundValue: "24",
      turnaroundUnit: "hours",
      serviceId: "",
    });
    setAnalyteRows([emptyAnalyteRow()]);
    setDrawerOpen(true);
  };

  if (createSignal !== lastSignal) {
    setLastSignal(createSignal);
    startCreate();
  }

  const startEdit = (item: CatalogTest) => {
    const tu = minutesToUnit(item.turnaroundMinutes);
    setEditTestId(item.id);
    setCodeEdited(true);
    setShowAdvancedCode(false);
    setTestForm({
      code: item.code,
      name: item.name,
      kind: item.kind,
      discipline: item.discipline,
      specimenType: item.specimenType,
      container: item.container,
      minimumVolume: item.minimumVolume,
      preparation: item.preparation,
      storageInstructions: item.storageInstructions,
      turnaroundValue: tu.value,
      turnaroundUnit: tu.unit,
      serviceId: item.serviceId ? String(item.serviceId) : "",
    });
    setAnalyteRows([]);
    setDrawerOpen(true);
  };

  const openRanges = (item: CatalogTest) => {
    setRangesTest(item);
    setRangeForm({
      analyteId: item.analytes[0]?.id || "",
      species: "all",
      sex: "all",
      ageUnit: "days",
      minAge: "",
      maxAge: "",
      referenceLow: "",
      referenceHigh: "",
      criticalLow: "",
      criticalHigh: "",
      qualitativeNormal: "",
    });
  };

  const serviceById = useMemo(
    () => new Map((catalog?.services || []).map((item) => [item.id, item])),
    [catalog?.services],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (catalog?.tests || []).filter((item) => {
      if (statusFilter !== "all" && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.discipline.toLowerCase().includes(q) ||
        item.specimenType.toLowerCase().includes(q)
      );
    });
  }, [catalog?.tests, search, statusFilter]);

  const effectiveTestCode = codeEdited
    ? testForm.code
    : slugifyCode(testForm.name, "test");

  const saveTest = () =>
    void run(async () => {
      const turnaroundMinutes = unitToMinutes(
        testForm.turnaroundValue,
        testForm.turnaroundUnit,
      );
      const preparedAnalytes = analyteRows
        .filter((row) => row.name.trim())
        .map((row, idx) => ({
          code: (row.codeEdited ? row.code : slugifyCode(row.name, `param_${idx + 1}`)).trim(),
          name: row.name.trim(),
          valueType: row.valueType,
          unit: row.unit.trim(),
          method: row.method.trim(),
        }));

      if (editTestId) {
        await labRequest(
          `/api/laboratory/tests/${editTestId}`,
          labJson("PATCH", {
            name: testForm.name,
            discipline: testForm.discipline,
            specimenType: testForm.specimenType,
            container: testForm.container,
            minimumVolume: testForm.minimumVolume,
            preparation: testForm.preparation,
            storageInstructions: testForm.storageInstructions,
            turnaroundMinutes,
            serviceId: testForm.serviceId ? Number(testForm.serviceId) : null,
          }),
        );
        for (const row of preparedAnalytes) {
          await labRequest(`/api/laboratory/tests/${editTestId}/analytes`, labJson("POST", row));
        }
        toast.success("Исследование обновлено");
      } else {
        await labRequest(
          "/api/laboratory/tests",
          labJson("POST", {
            code: effectiveTestCode,
            name: testForm.name,
            kind: testForm.kind,
            discipline: testForm.discipline,
            specimenType: testForm.specimenType,
            container: testForm.container,
            minimumVolume: testForm.minimumVolume,
            preparation: testForm.preparation,
            storageInstructions: testForm.storageInstructions,
            turnaroundMinutes,
            serviceId: testForm.serviceId ? Number(testForm.serviceId) : null,
            analytes: preparedAnalytes,
          }),
        );
        toast.success("Исследование добавлено в справочник");
      }
      setDrawerOpen(false);
    });

  const toggleStatus = (item: CatalogTest) =>
    void run(async () => {
      const nextStatus = item.status === "active" ? "deactivated" : "active";
      await labRequest(
        `/api/laboratory/tests/${item.id}/status`,
        labJson("PATCH", { status: nextStatus }),
      );
      toast.success(nextStatus === "active" ? "Исследование восстановлено" : "Исследование деактивировано");
    });

  const saveRange = () =>
    void run(async () => {
      if (!rangeForm.analyteId) return;
      const mult =
        rangeForm.ageUnit === "years" ? 365 : rangeForm.ageUnit === "months" ? 30 : 1;
      const toDays = (val: string) =>
        val.trim() === "" ? null : Math.round(Number(val) * mult);
      const toNum = (val: string) => (val.trim() === "" ? null : Number(val));
      await labRequest(
        `/api/laboratory/analytes/${rangeForm.analyteId}/reference-ranges`,
        labJson("POST", {
          species: rangeForm.species,
          sex: rangeForm.sex,
          minAgeDays: toDays(rangeForm.minAge),
          maxAgeDays: toDays(rangeForm.maxAge),
          referenceLow: toNum(rangeForm.referenceLow),
          referenceHigh: toNum(rangeForm.referenceHigh),
          criticalLow: toNum(rangeForm.criticalLow),
          criticalHigh: toNum(rangeForm.criticalHigh),
          qualitativeNormal: rangeForm.qualitativeNormal,
        }),
      );
      toast.success("Референсный диапазон сохранён");
      setRangeForm((prev) => ({
        ...prev,
        minAge: "",
        maxAge: "",
        referenceLow: "",
        referenceHigh: "",
        criticalLow: "",
        criticalHigh: "",
        qualitativeNormal: "",
      }));
    });

  const activeRangesTest = useMemo(
    () =>
      rangesTest
        ? catalog?.tests.find((item) => item.id === rangesTest.id) || rangesTest
        : null,
    [rangesTest, catalog?.tests],
  );
  const selectedRangeAnalyte = activeRangesTest?.analytes.find(
    (item) => item.id === rangeForm.analyteId,
  );
  const editingTest = editTestId
    ? catalog?.tests.find((item) => item.id === editTestId) || null
    : null;

  const canSaveTest =
    !busy &&
    Boolean(testForm.name.trim()) &&
    Boolean(testForm.specimenType.trim()) &&
    Boolean(testForm.container.trim()) &&
    (Boolean(editTestId) || analyteRows.some((row) => row.name.trim()));

  return (
    <div className="space-y-4">
      {/* Filter strip */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#E4E7EC] bg-white p-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg bg-[#ECEEF2] p-0.5 text-xs">
            {(
              [
                ["active", "Активные"],
                ["all", "Все"],
                ["deactivated", "Архив"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={cn(
                  "rounded-md px-3 py-1.5 font-medium transition-colors",
                  statusFilter === key
                    ? "bg-white text-[#111318]"
                    : "text-[#525866] hover:text-[#111318]",
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="relative w-64">
            <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-[#868C98]" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Поиск исследования или биоматериала"
              className="h-9 border-[#E4E7EC] pl-9 text-xs"
            />
          </div>
        </div>
        <span className="text-xs text-[#868C98] tabular-nums">
          {pluralizeRu(filtered.length, ["исследование", "исследования", "исследований"])}
        </span>
      </div>

      {/* Table */}
      {!filtered.length ? (
        <div className="flex min-h-60 flex-col items-center justify-center rounded-xl border border-[#E4E7EC] bg-white px-6 py-10 text-center">
          <FlaskConical className="size-8 text-[#868C98]" />
          <p className="mt-3 font-heading text-base font-semibold text-[#111318]">
            {search.trim()
              ? "По запросу ничего не найдено"
              : "Справочник исследований пуст"}
          </p>
          <p className="mt-1 max-w-md text-xs text-[#525866]">
            {search.trim()
              ? "Попробуйте изменить запрос или переключить фильтр статуса."
              : "Добавьте базовые исследования (ОАК, биохимия, анализ мочи), чтобы врачи могли назначать их на приёме."}
          </p>
          {!search.trim() && canManage ? (
            <Button
              size="sm"
              onClick={startCreate}
              className="mt-4 h-9 bg-[#111318] px-3.5 text-xs text-white hover:bg-[#232732]"
            >
              <Plus className="size-3.5" />
              Добавить исследование
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-[#E4E7EC] bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#EEF0F3] bg-[#FAFBFB] text-xs font-medium text-[#868C98]">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Исследование</th>
                  <th className="px-4 py-2.5 font-medium">Биоматериал</th>
                  <th className="px-4 py-2.5 font-medium">Показатели</th>
                  <th className="px-4 py-2.5 font-medium">Срок</th>
                  <th className="px-4 py-2.5 font-medium">Услуга прайса</th>
                  <th className="px-4 py-2.5 font-medium">Статус</th>
                  {canManage ? (
                    <th className="px-4 py-2.5 text-right font-medium">Действия</th>
                  ) : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF0F3]">
                {filtered.map((item) => {
                  const service = item.serviceId ? serviceById.get(item.serviceId) : null;
                  return (
                    <tr
                      key={item.id}
                      className={cn(
                        "transition-colors hover:bg-[#FAFBFB]",
                        item.status === "deactivated" && "opacity-60",
                      )}
                    >
                      <td className="px-4 py-3">
                        <p className="font-medium text-[#111318]">{item.name}</p>
                        <p className="text-xs text-[#868C98]">
                          {item.kind === "panel" ? "Панель" : "Исследование"}
                          {item.discipline ? ` · ${item.discipline}` : ""}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-xs text-[#525866]">
                        <p className="text-[#111318]">{item.specimenType}</p>
                        <p className="text-[#868C98]">{item.container}</p>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-[#525866] tabular-nums">
                        {pluralizeRu(item.analytes.length, [
                          "показатель",
                          "показателя",
                          "показателей",
                        ])}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-[#111318] tabular-nums">
                        {formatTurnaround(item.turnaroundMinutes)}
                      </td>
                      <td className="px-4 py-3 text-xs text-[#525866]">
                        {service ? (
                          <span className="tabular-nums">
                            {service.name} · {service.basePrice} ₽
                          </span>
                        ) : (
                          <span className="text-[#868C98]">Без привязки</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <LabStatusDot
                          status={item.status === "active" ? "active" : "deactivated"}
                          className="text-xs"
                        />
                      </td>
                      {canManage ? (
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => openRanges(item)}
                              className="h-7 border-[#E4E7EC] px-2.5 text-xs text-[#111318]"
                            >
                              <SlidersHorizontal className="size-3" />
                              Референсы
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => startEdit(item)}
                              className="h-7 border-[#E4E7EC] px-2.5 text-xs text-[#111318]"
                            >
                              <Pencil className="size-3" />
                              Править
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={busy}
                              onClick={() => toggleStatus(item)}
                              className={cn(
                                "h-7 px-2 text-xs",
                                item.status === "active"
                                  ? "text-[#B42318] hover:bg-[#FEF3F2] hover:text-[#B42318]"
                                  : "text-[#0F766E] hover:bg-[#E6F4F2]",
                              )}
                            >
                              {item.status === "active" ? "В архив" : "Восстановить"}
                            </Button>
                          </div>
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Test Create/Edit Drawer */}
      <LabSlideOver
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        widthClass="sm:max-w-[580px]"
        title={editTestId ? `Редактирование: ${testForm.name}` : "Новое исследование"}
        description="Укажите название, биоматериал, срок готовности и список измеряемых показателей."
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => setDrawerOpen(false)}
              className="h-9 border-[#E4E7EC] text-xs text-[#111318]"
            >
              Отмена
            </Button>
            <Button
              disabled={!canSaveTest}
              onClick={saveTest}
              className="h-9 bg-[#111318] text-xs text-white hover:bg-[#232732]"
            >
              {editTestId ? "Сохранить изменения" : "Сохранить исследование"}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid gap-3.5 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <LabField label="Название исследования">
                <Input
                  value={testForm.name}
                  onChange={(e) => setTestForm({ ...testForm, name: e.target.value })}
                  placeholder="Например, Общий анализ крови (ОАК)"
                />
              </LabField>
              {!editTestId ? (
                <button
                  type="button"
                  onClick={() => setShowAdvancedCode((v) => !v)}
                  className="mt-1 text-[11px] text-[#868C98] hover:text-[#525866]"
                >
                  {showAdvancedCode
                    ? "Скрыть системный код"
                    : `Системный код: ${effectiveTestCode} (изменить)`}
                </button>
              ) : null}
            </div>

            {showAdvancedCode && !editTestId ? (
              <div className="sm:col-span-2">
                <LabField
                  label="Системный код (латиница)"
                  hint="Задаётся один раз при создании и используется в API и истории."
                >
                  <Input
                    value={effectiveTestCode}
                    onChange={(e) => {
                      setCodeEdited(true);
                      setTestForm({ ...testForm, code: e.target.value });
                    }}
                    className="font-mono text-xs"
                  />
                </LabField>
              </div>
            ) : null}

            <LabField label="Тип">
              <Select
                value={testForm.kind}
                disabled={Boolean(editTestId)}
                onValueChange={(value) => value && setTestForm({ ...testForm, kind: value })}
              >
                <SelectTrigger className="w-full">
                  <SelectValue>
                    {testForm.kind === "panel" ? "Панель" : "Исследование"}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="test">Исследование</SelectItem>
                  <SelectItem value="panel">Панель</SelectItem>
                </SelectContent>
              </Select>
            </LabField>

            <LabField label="Раздел / дисциплина">
              <Input
                value={testForm.discipline}
                onChange={(e) => setTestForm({ ...testForm, discipline: e.target.value })}
                placeholder="Гематология, Биохимия"
              />
            </LabField>

            <LabField label="Биоматериал">
              <Input
                value={testForm.specimenType}
                onChange={(e) => setTestForm({ ...testForm, specimenType: e.target.value })}
                placeholder="Венозная кровь, Сыворотка"
              />
            </LabField>

            <LabField label="Контейнер">
              <Input
                value={testForm.container}
                onChange={(e) => setTestForm({ ...testForm, container: e.target.value })}
                placeholder="Пробирка с ЭДТА"
              />
            </LabField>

            <LabField label="Срок готовности">
              <div className="flex gap-2">
                <Input
                  type="number"
                  min={1}
                  value={testForm.turnaroundValue}
                  onChange={(e) =>
                    setTestForm({ ...testForm, turnaroundValue: e.target.value })
                  }
                  className="w-24 tabular-nums"
                />
                <Select
                  value={testForm.turnaroundUnit}
                  onValueChange={(value) =>
                    value &&
                    setTestForm({ ...testForm, turnaroundUnit: value as TurnaroundUnit })
                  }
                >
                  <SelectTrigger className="flex-1">
                    <SelectValue>
                      {testForm.turnaroundUnit === "days"
                        ? "Дней"
                        : testForm.turnaroundUnit === "hours"
                          ? "Часов"
                          : "Минут"}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="minutes">Минут</SelectItem>
                    <SelectItem value="hours">Часов</SelectItem>
                    <SelectItem value="days">Дней</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </LabField>

            <LabField label="Услуга из прайса">
              <Select
                value={testForm.serviceId || "none"}
                onValueChange={(value) =>
                  value &&
                  setTestForm({
                    ...testForm,
                    serviceId: value === "none" ? "" : value,
                  })
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue>
                    {testForm.serviceId
                      ? serviceById.get(Number(testForm.serviceId))?.name
                      : "Без привязки к счёту"}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Без привязки к счёту</SelectItem>
                  {(catalog?.services || []).map((item) => (
                    <SelectItem key={item.id} value={String(item.id)}>
                      {item.name} · {item.basePrice} ₽
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </LabField>

            <LabField label="Минимальный объём">
              <Input
                value={testForm.minimumVolume}
                onChange={(e) => setTestForm({ ...testForm, minimumVolume: e.target.value })}
                placeholder="Например, 1 мл"
              />
            </LabField>

            <LabField label="Хранение">
              <Input
                value={testForm.storageInstructions}
                onChange={(e) =>
                  setTestForm({ ...testForm, storageInstructions: e.target.value })
                }
                placeholder="Например, 2–8 °C"
              />
            </LabField>

            <div className="sm:col-span-2">
              <LabField label="Подготовка пациента">
                <Input
                  value={testForm.preparation}
                  onChange={(e) => setTestForm({ ...testForm, preparation: e.target.value })}
                  placeholder="Например, голодная диета 8–12 часов"
                />
              </LabField>
            </div>
          </div>

          {/* Analytes section */}
          <div className="border-t border-[#EEF0F3] pt-4">
            {editingTest ? (
              <div className="mb-3">
                <p className="text-xs font-semibold text-[#111318]">
                  Текущие показатели ({editingTest.analytes.length})
                </p>
                <div className="mt-1.5 divide-y divide-[#EEF0F3] rounded-lg border border-[#E4E7EC]">
                  {editingTest.analytes.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between px-3 py-2 text-xs"
                    >
                      <span className="font-medium text-[#111318]">{item.name}</span>
                      <span className="text-[#868C98]">
                        {item.unit || "без единицы"}
                      </span>
                    </div>
                  ))}
                </div>
                <p className="mt-1.5 text-[11px] text-[#868C98]">
                  Существующие показатели защищены от удаления, чтобы сохранялась история
                  результатов.
                </p>
              </div>
            ) : null}

            <div className="mb-2 flex items-center justify-between">
              <p className="text-xs font-semibold text-[#111318]">
                {editTestId ? "Добавить новые показатели" : "Показатели исследования"}
              </p>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setAnalyteRows([...analyteRows, emptyAnalyteRow()])}
                className="h-7 border-[#E4E7EC] px-2.5 text-xs text-[#111318]"
              >
                <Plus className="size-3" />
                Показатель
              </Button>
            </div>

            <div className="space-y-2.5">
              {analyteRows.map((row, index) => (
                <div
                  key={index}
                  className="rounded-lg border border-[#E4E7EC] bg-[#FAFBFB] p-3"
                >
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <LabField label="Название показателя">
                      <Input
                        value={row.name}
                        onChange={(e) =>
                          setAnalyteRows(
                            analyteRows.map((item, i) =>
                              i === index ? { ...item, name: e.target.value } : item,
                            ),
                          )
                        }
                        placeholder="Например, Лейкоциты"
                        className="bg-white"
                      />
                    </LabField>
                    <LabField label="Тип значения">
                      <Select
                        value={row.valueType}
                        onValueChange={(value) =>
                          value &&
                          setAnalyteRows(
                            analyteRows.map((item, i) =>
                              i === index ? { ...item, valueType: value } : item,
                            ),
                          )
                        }
                      >
                        <SelectTrigger className="w-full bg-white">
                          <SelectValue>
                            {row.valueType === "number"
                              ? "Число"
                              : row.valueType === "qualitative"
                                ? "Качественный"
                                : "Текст"}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="number">Число</SelectItem>
                          <SelectItem value="qualitative">Качественный</SelectItem>
                          <SelectItem value="text">Текст</SelectItem>
                        </SelectContent>
                      </Select>
                    </LabField>
                    <LabField label="Единица измерения">
                      <Input
                        value={row.unit}
                        onChange={(e) =>
                          setAnalyteRows(
                            analyteRows.map((item, i) =>
                              i === index ? { ...item, unit: e.target.value } : item,
                            ),
                          )
                        }
                        placeholder="Например, ммоль/л"
                        className="bg-white"
                      />
                    </LabField>
                    <LabField label="Метод (необязательно)">
                      <Input
                        value={row.method}
                        onChange={(e) =>
                          setAnalyteRows(
                            analyteRows.map((item, i) =>
                              i === index ? { ...item, method: e.target.value } : item,
                            ),
                          )
                        }
                        placeholder="Ферментативный"
                        className="bg-white"
                      />
                    </LabField>
                  </div>
                  {analyteRows.length > 1 || editTestId ? (
                    <div className="mt-2 flex justify-end">
                      <button
                        type="button"
                        onClick={() =>
                          setAnalyteRows(analyteRows.filter((_, i) => i !== index))
                        }
                        className="inline-flex items-center gap-1 text-xs text-[#868C98] hover:text-[#B42318]"
                      >
                        <X className="size-3" />
                        Убрать
                      </button>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        </div>
      </LabSlideOver>

      {/* Reference Ranges Drawer */}
      <LabSlideOver
        open={Boolean(activeRangesTest)}
        onClose={() => setRangesTest(null)}
        widthClass="sm:max-w-[540px]"
        title={`Референсные диапазоны: ${activeRangesTest?.name || ""}`}
        description="Границы нормы и критических значений для автоматической оценки результатов."
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => setRangesTest(null)}
              className="h-9 border-[#E4E7EC] text-xs text-[#111318]"
            >
              Закрыть
            </Button>
            <Button
              disabled={busy || !rangeForm.analyteId}
              onClick={saveRange}
              className="h-9 bg-[#111318] text-xs text-white hover:bg-[#232732]"
            >
              Опубликовать диапазон
            </Button>
          </>
        }
      >
        <div className="space-y-5">
          <LabField label="Показатель">
            <Select
              value={rangeForm.analyteId || undefined}
              onValueChange={(value) =>
                value && setRangeForm({ ...rangeForm, analyteId: value })
              }
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Выберите показатель">
                  {selectedRangeAnalyte?.name}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {(activeRangesTest?.analytes || []).map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.name}
                    {item.unit ? ` (${item.unit})` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </LabField>

          {selectedRangeAnalyte ? (
            <div>
              <p className="mb-2 text-xs font-semibold text-[#111318]">
                Действующие диапазоны
              </p>
              {selectedRangeAnalyte.ranges.filter((r) => r.status === "active").length ? (
                <div className="divide-y divide-[#EEF0F3] rounded-lg border border-[#E4E7EC]">
                  {selectedRangeAnalyte.ranges
                    .filter((r) => r.status === "active")
                    .map((r) => (
                      <div
                        key={r.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                      >
                        <span className="font-medium text-[#111318]">
                          {speciesLabels[r.species] || r.species} ·{" "}
                          {sexLabels[r.sex] || r.sex}
                        </span>
                        <span className="text-[#525866] tabular-nums">
                          {selectedRangeAnalyte.valueType === "number"
                            ? `норма ${r.referenceLow ?? "—"}–${r.referenceHigh ?? "—"}`
                            : r.qualitativeNormal || "—"}
                          {r.criticalLow !== null || r.criticalHigh !== null
                            ? ` · крит. < ${r.criticalLow ?? "—"} / > ${r.criticalHigh ?? "—"}`
                            : ""}
                        </span>
                      </div>
                    ))}
                </div>
              ) : (
                <p className="rounded-lg border border-dashed border-[#E4E7EC] px-3 py-2.5 text-xs text-[#868C98]">
                  Для этого показателя диапазоны ещё не заданы.
                </p>
              )}
            </div>
          ) : null}

          <div className="border-t border-[#EEF0F3] pt-4">
            <p className="mb-3 text-xs font-semibold text-[#111318]">
              Новая версия диапазона
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <LabField label="Вид животного">
                <Select
                  value={rangeForm.species}
                  onValueChange={(value) =>
                    value && setRangeForm({ ...rangeForm, species: value })
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue>{speciesLabels[rangeForm.species]}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Все виды</SelectItem>
                    <SelectItem value="cat">Кошка</SelectItem>
                    <SelectItem value="dog">Собака</SelectItem>
                    <SelectItem value="other">Другой вид</SelectItem>
                  </SelectContent>
                </Select>
              </LabField>
              <LabField label="Пол">
                <Select
                  value={rangeForm.sex}
                  onValueChange={(value) =>
                    value && setRangeForm({ ...rangeForm, sex: value })
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue>{sexLabels[rangeForm.sex]}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Любой пол</SelectItem>
                    <SelectItem value="male">Самец</SelectItem>
                    <SelectItem value="female">Самка</SelectItem>
                  </SelectContent>
                </Select>
              </LabField>
              {selectedRangeAnalyte?.valueType !== "number" ? (
                <div className="sm:col-span-2">
                  <LabField label="Нормальное текстовое значение">
                    <Input
                      value={rangeForm.qualitativeNormal}
                      onChange={(e) =>
                        setRangeForm({ ...rangeForm, qualitativeNormal: e.target.value })
                      }
                      placeholder="Например, Отрицательно"
                    />
                  </LabField>
                </div>
              ) : (
                <>
                  <LabField label="Норма от">
                    <Input
                      type="number"
                      step="any"
                      value={rangeForm.referenceLow}
                      onChange={(e) =>
                        setRangeForm({ ...rangeForm, referenceLow: e.target.value })
                      }
                      className="tabular-nums"
                    />
                  </LabField>
                  <LabField label="Норма до">
                    <Input
                      type="number"
                      step="any"
                      value={rangeForm.referenceHigh}
                      onChange={(e) =>
                        setRangeForm({ ...rangeForm, referenceHigh: e.target.value })
                      }
                      className="tabular-nums"
                    />
                  </LabField>
                  <LabField label="Критически ниже">
                    <Input
                      type="number"
                      step="any"
                      value={rangeForm.criticalLow}
                      onChange={(e) =>
                        setRangeForm({ ...rangeForm, criticalLow: e.target.value })
                      }
                      className="tabular-nums"
                    />
                  </LabField>
                  <LabField label="Критически выше">
                    <Input
                      type="number"
                      step="any"
                      value={rangeForm.criticalHigh}
                      onChange={(e) =>
                        setRangeForm({ ...rangeForm, criticalHigh: e.target.value })
                      }
                      className="tabular-nums"
                    />
                  </LabField>
                </>
              )}
              <LabField label="Возраст от (необязательно)">
                <Input
                  type="number"
                  min={0}
                  value={rangeForm.minAge}
                  onChange={(e) => setRangeForm({ ...rangeForm, minAge: e.target.value })}
                  className="tabular-nums"
                />
              </LabField>
              <LabField label="Возраст до (необязательно)">
                <div className="flex gap-2">
                  <Input
                    type="number"
                    min={0}
                    value={rangeForm.maxAge}
                    onChange={(e) => setRangeForm({ ...rangeForm, maxAge: e.target.value })}
                    className="flex-1 tabular-nums"
                  />
                  <Select
                    value={rangeForm.ageUnit}
                    onValueChange={(value) =>
                      value &&
                      setRangeForm({
                        ...rangeForm,
                        ageUnit: value as "days" | "months" | "years",
                      })
                    }
                  >
                    <SelectTrigger className="w-24">
                      <SelectValue>
                        {rangeForm.ageUnit === "years"
                          ? "Лет"
                          : rangeForm.ageUnit === "months"
                            ? "Мес"
                            : "Дн"}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="days">Дн</SelectItem>
                      <SelectItem value="months">Мес</SelectItem>
                      <SelectItem value="years">Лет</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </LabField>
            </div>
          </div>
        </div>
      </LabSlideOver>
    </div>
  );
}

export function LabProvidersTab({
  catalog,
  canManage,
  busy,
  run,
  createSignal,
}: {
  catalog: Catalog | null;
  canManage: boolean;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  createSignal: number;
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [lastSignal, setLastSignal] = useState(createSignal);
  const [editId, setEditId] = useState<string | null>(null);
  const [codeEdited, setCodeEdited] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const [form, setForm] = useState({
    code: "",
    name: "",
    providerType: "internal",
  });

  const startCreate = () => {
    setEditId(null);
    setCodeEdited(false);
    setShowCode(false);
    setForm({ code: "", name: "", providerType: "internal" });
    setDrawerOpen(true);
  };

  if (createSignal !== lastSignal) {
    setLastSignal(createSignal);
    startCreate();
  }

  const startEdit = (item: CatalogProvider) => {
    setEditId(item.id);
    setCodeEdited(true);
    setShowCode(false);
    setForm({ code: item.code, name: item.name, providerType: item.providerType });
    setDrawerOpen(true);
  };

  const effectiveCode = codeEdited ? form.code : slugifyCode(form.name, "lab");

  const saveProvider = () =>
    void run(async () => {
      if (editId) {
        await labRequest(
          `/api/laboratory/providers/${editId}`,
          labJson("PATCH", { name: form.name, providerType: form.providerType }),
        );
        toast.success("Лаборатория обновлена");
      } else {
        await labRequest(
          "/api/laboratory/providers",
          labJson("POST", {
            code: effectiveCode,
            name: form.name,
            providerType: form.providerType,
          }),
        );
        toast.success("Лаборатория добавлена");
      }
      setDrawerOpen(false);
    });

  const toggleStatus = (item: CatalogProvider) =>
    void run(async () => {
      const nextStatus = item.status === "active" ? "deactivated" : "active";
      await labRequest(
        `/api/laboratory/providers/${item.id}/status`,
        labJson("PATCH", { status: nextStatus }),
      );
      toast.success(
        nextStatus === "active" ? "Лаборатория восстановлена" : "Лаборатория деактивирована",
      );
    });

  const providers = catalog?.providers || [];

  return (
    <div className="space-y-4">
      {!providers.length ? (
        <div className="flex min-h-60 flex-col items-center justify-center rounded-xl border border-[#E4E7EC] bg-white px-6 py-10 text-center">
          <Building2 className="size-8 text-[#868C98]" />
          <p className="mt-3 font-heading text-base font-semibold text-[#111318]">
            Лаборатории не настроены
          </p>
          <p className="mt-1 max-w-md text-xs text-[#525866]">
            Добавьте внутреннюю лабораторию клиники, внешний центр или анализатор для
            маршрутизации заявок.
          </p>
          {canManage ? (
            <Button
              size="sm"
              onClick={startCreate}
              className="mt-4 h-9 bg-[#111318] px-3.5 text-xs text-white hover:bg-[#232732]"
            >
              <Plus className="size-3.5" />
              Добавить лабораторию
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-[#E4E7EC] bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#EEF0F3] bg-[#FAFBFB] text-xs font-medium text-[#868C98]">
              <tr>
                <th className="px-4 py-2.5 font-medium">Название</th>
                <th className="px-4 py-2.5 font-medium">Тип</th>
                <th className="px-4 py-2.5 font-medium">Статус</th>
                {canManage ? (
                  <th className="px-4 py-2.5 text-right font-medium">Действия</th>
                ) : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF0F3]">
              {providers.map((item) => (
                <tr
                  key={item.id}
                  className={cn(
                    "transition-colors hover:bg-[#FAFBFB]",
                    item.status === "deactivated" && "opacity-60",
                  )}
                >
                  <td className="px-4 py-3 font-medium text-[#111318]">{item.name}</td>
                  <td className="px-4 py-3 text-xs text-[#525866]">
                    {providerTypeLabels[item.providerType] || item.providerType}
                  </td>
                  <td className="px-4 py-3">
                    <LabStatusDot
                      status={item.status === "active" ? "active" : "deactivated"}
                    />
                  </td>
                  {canManage ? (
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => startEdit(item)}
                          className="h-7 border-[#E4E7EC] px-2.5 text-xs text-[#111318]"
                        >
                          <Pencil className="size-3" />
                          Править
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          onClick={() => toggleStatus(item)}
                          className={cn(
                            "h-7 px-2 text-xs",
                            item.status === "active"
                              ? "text-[#B42318] hover:bg-[#FEF3F2] hover:text-[#B42318]"
                              : "text-[#0F766E] hover:bg-[#E6F4F2]",
                          )}
                        >
                          {item.status === "active" ? "В архив" : "Восстановить"}
                        </Button>
                      </div>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <LabSlideOver
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        widthClass="sm:max-w-[440px]"
        title={editId ? `Лаборатория: ${form.name}` : "Новая лаборатория"}
        description="Внутренняя лаборатория клиники, внешний партнёр или прибор-анализатор."
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => setDrawerOpen(false)}
              className="h-9 border-[#E4E7EC] text-xs text-[#111318]"
            >
              Отмена
            </Button>
            <Button
              disabled={busy || !form.name.trim()}
              onClick={saveProvider}
              className="h-9 bg-[#111318] text-xs text-white hover:bg-[#232732]"
            >
              Сохранить
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <LabField label="Название">
              <Input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Например, Собственная лаборатория"
              />
            </LabField>
            {!editId ? (
              <button
                type="button"
                onClick={() => setShowCode((v) => !v)}
                className="mt-1 text-[11px] text-[#868C98] hover:text-[#525866]"
              >
                {showCode
                  ? "Скрыть системный код"
                  : `Системный код: ${effectiveCode} (изменить)`}
              </button>
            ) : null}
          </div>
          {showCode && !editId ? (
            <LabField label="Системный код (латиница)">
              <Input
                value={effectiveCode}
                onChange={(e) => {
                  setCodeEdited(true);
                  setForm({ ...form, code: e.target.value });
                }}
                className="font-mono text-xs"
              />
            </LabField>
          ) : null}
          <LabField label="Тип лаборатории">
            <Select
              value={form.providerType}
              onValueChange={(value) => value && setForm({ ...form, providerType: value })}
            >
              <SelectTrigger className="w-full">
                <SelectValue>{providerTypeLabels[form.providerType]}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="internal">Внутренняя</SelectItem>
                <SelectItem value="external">Внешняя</SelectItem>
                <SelectItem value="instrument">Анализатор</SelectItem>
              </SelectContent>
            </Select>
          </LabField>
        </div>
      </LabSlideOver>
    </div>
  );
}
