import { useCallback, useEffect, useMemo, useState } from "react";
import { KeyRound, Loader2, Plus, RefreshCw, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { CustomSelect } from "@/components/ui/custom-select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

type Provider = {
  id: string;
  name: string;
  code: string;
  type: string;
  typeLabel?: string;
  baseUrl?: string;
  status: "active" | "deactivated";
  hasCredential: boolean;
  keyHint: string | null;
};

type Model = {
  id: string;
  name: string;
  code: string;
  providerId: string;
  provider?: string;
  modelId: string;
  status: "draft" | "published" | "deactivated";
  inputPrice: number;
  outputPrice: number;
  creditMultiplierBps: number;
  dataClasses?: string[];
  capabilities?: string[];
  priceUnit?: "minute" | "tokens";
};

type Catalog = {
  providers: Provider[];
  models: Model[];
  catalog: {
    providerTypes: { type: string; label: string }[];
    dataClasses: string[];
    capabilities: string[];
  };
};

const STATUS_LABELS: Record<string, { label: string; dot: string }> = {
  active: { label: "Активен", dot: "bg-[#0F766E]" },
  published: { label: "Опубликована", dot: "bg-[#0F766E]" },
  draft: { label: "Черновик", dot: "bg-[#98A2B3]" },
  deactivated: { label: "Отключён", dot: "bg-[#B42318]" },
};

const MODEL_STATUS_LABELS: Record<string, { label: string; dot: string }> = {
  published: { label: "Опубликована", dot: "bg-[#0F766E]" },
  draft: { label: "Черновик", dot: "bg-[#98A2B3]" },
  deactivated: { label: "Отключена", dot: "bg-[#B42318]" },
};

const request = async <T,>(url: string, options?: RequestInit): Promise<T> => {
  const response = await fetch(url, { credentials: "same-origin", ...options });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || "Операция не выполнена");
  }
  return payload;
};

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

function formatRubPerMillion(microUnits: number): string {
  const rub = Number(microUnits || 0) / 1_000_000;
  return rub.toLocaleString("ru-RU", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  });
}

const DATA_CLASS_PRESETS = [
  { value: "general", label: "Общие", classes: ["general", "operational"] },
  { value: "personal", label: "С персональными", classes: ["general", "operational", "personal"] },
  { value: "clinical", label: "Клинические и финансовые", classes: ["general", "operational", "personal", "medical", "financial"] },
];

function dataClassPreset(classes: string[] = []) {
  if (classes.includes("medical") || classes.includes("financial")) return "clinical";
  if (classes.includes("personal")) return "personal";
  return "general";
}

function bpsToMarginPercent(bps: number): number {
  return Math.round((Number(bps || 10000) - 10000) / 100);
}

function marginPercentToBps(raw: string): number {
  const parsed = Number(String(raw).replace(",", "."));
  if (!Number.isFinite(parsed)) return 12500;
  return Math.min(100000, Math.max(1000, Math.round((100 + parsed) * 100)));
}

export function AiPlatformSettings() {
  const [data, setData] = useState<Catalog | null>(null);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);

  const [provider, setProvider] = useState({
    name: "",
    code: "",
    apiKey: "",
  });

  const [model, setModel] = useState({
    providerId: "",
    name: "",
    code: "",
    modelId: "",
    marginPercent: "25",
  });

  const load = useCallback(async () => {
    try {
      setLoadError("");
      setData(await request<Catalog>("/api/admin/ai/catalog"));
    } catch (caught) {
      const msg =
        caught instanceof Error ? caught.message : "Не удалось загрузить каталог AI";
      setLoadError(msg);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Ошибка");
    } finally {
      setBusy(false);
    }
  };

  const activeProviderOptions = useMemo(
    () =>
      (data?.providers || [])
        .filter((item) => item.hasCredential && item.status === "active")
        .map((item) => ({ value: item.id, label: item.name })),
    [data],
  );

  if (loadError) {
    return (
      <div className="rounded-xl border border-[#E4E7EC] bg-white p-6">
        <p className="text-[14px] font-semibold text-[#111318]">
          Не удалось загрузить настройки AI-платформы
        </p>
        <p className="mt-1 text-[13px] text-[#525866]">{loadError}</p>
        <button
          type="button"
          onClick={() => void load()}
          className="mt-4 inline-flex h-8 items-center justify-center rounded-lg border border-[#E4E7EC] bg-white px-3 text-[12.5px] font-medium text-[#111318] transition-colors hover:border-[#CFD5DF] hover:bg-[#FAFBFB]"
        >
          Повторить
        </button>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex min-h-48 items-center justify-center gap-2 text-[13px] text-[#525866]">
        <Loader2 className="size-4 animate-spin text-[#0F766E]" />
        Загрузка AI-платформы…
      </div>
    );
  }

  const activeProvidersCount = data.providers.filter(
    (p) => p.status === "active" && p.hasCredential,
  ).length;
  const publishedModelsCount = data.models.filter(
    (m) => m.status === "published",
  ).length;

  const canCreateProvider =
    !busy &&
    Boolean(provider.name.trim()) &&
    Boolean(provider.code.trim()) &&
    Boolean(provider.apiKey.trim());

  const canCreateModel =
    !busy &&
    Boolean(model.providerId) &&
    Boolean(model.name.trim()) &&
    Boolean(model.code.trim()) &&
    Boolean(model.modelId.trim());

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 divide-x divide-[#EEF0F3] overflow-hidden rounded-xl border border-[#E4E7EC] bg-white sm:grid-cols-3">
        <div className="px-5 py-4">
          <div className="text-[12px] text-[#525866]">Активные провайдеры</div>
          <div
            className="mt-1 text-[20px] font-semibold tracking-[-0.02em] tabular-nums text-[#111318]"
            style={{ fontFamily: "var(--font-heading)" }}
          >
            {activeProvidersCount}
          </div>
          <div className="mt-0.5 text-[11px] text-[#868C98]">
            Всего подключений: {data.providers.length}
          </div>
        </div>
        <div className="px-5 py-4">
          <div className="text-[12px] text-[#525866]">Опубликованные модели</div>
          <div
            className="mt-1 text-[20px] font-semibold tracking-[-0.02em] tabular-nums text-[#111318]"
            style={{ fontFamily: "var(--font-heading)" }}
          >
            {publishedModelsCount}
          </div>
          <div className="mt-0.5 text-[11px] text-[#868C98]">
            Всего в каталоге: {data.models.length}
          </div>
        </div>
        <div className="col-span-2 border-t border-[#EEF0F3] px-5 py-4 sm:col-span-1 sm:border-t-0">
          <div className="text-[12px] text-[#525866]">Защита ключей</div>
          <div className="mt-1.5 flex items-center gap-1.5 text-[13px] font-medium text-[#0F766E]">
            <ShieldCheck className="size-4 shrink-0" />
            <span>Шифрование на сервере</span>
          </div>
          <div className="mt-0.5 text-[11px] text-[#868C98]">
            Клиники не видят ключи и закупочные цены
          </div>
        </div>
      </div>

      {/* Providers Panel */}
      <section className="rounded-xl border border-[#E4E7EC] bg-white">
        <div className="border-b border-[#EEF0F3] px-5 py-4">
          <div className="flex items-center gap-2">
            <KeyRound className="size-4 text-[#0F766E]" />
            <h2
              className="text-[15px] font-semibold tracking-[-0.015em] text-[#111318]"
              style={{ fontFamily: "var(--font-heading)" }}
            >
              Провайдеры и ключи доступа
            </h2>
          </div>
          <p className="mt-1 text-[12.5px] text-[#525866]">
            Единственный провайдер — ProxyAPI. Ключ шифруется на сервере, адрес фиксирован: https://api.proxyapi.ru/v1.
          </p>
        </div>

        <div className="space-y-4 p-5">
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            <div className="space-y-1">
              <Label className="text-[12px] font-medium text-[#525866]">
                Название
              </Label>
              <Input
                aria-label="Название провайдера"
                placeholder="Например, ProxyAPI"
                value={provider.name}
                onChange={(e) => setProvider({ ...provider, name: e.target.value })}
                className="h-9 border-[#E4E7EC] text-[13px]"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[12px] font-medium text-[#525866]">
                Внутренний код
              </Label>
              <Input
                aria-label="Внутренний код провайдера"
                placeholder="proxyapi"
                value={provider.code}
                onChange={(e) => setProvider({ ...provider, code: e.target.value })}
                className="h-9 border-[#E4E7EC] text-[13px]"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[12px] font-medium text-[#525866]">
                Ключ API
              </Label>
              <Input
                aria-label="Ключ API провайдера"
                type="password"
                autoComplete="new-password"
                placeholder="sk-..."
                value={provider.apiKey}
                onChange={(e) => setProvider({ ...provider, apiKey: e.target.value })}
                className="h-9 border-[#E4E7EC] text-[13px]"
              />
            </div>
            <div className="flex items-end">
              <button
                type="button"
                disabled={!canCreateProvider}
                onClick={() =>
                  void run(async () => {
                    await request("/api/admin/ai/providers", json("POST", { ...provider, type: "proxyapi" }));
                    setProvider({
                      name: "",
                      code: "",
                      apiKey: "",
                    });
                    await load();
                    toast.success("Провайдер добавлен");
                  })
                }
                className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-[#111318] px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-[#232732] disabled:opacity-50"
              >
                <Plus className="size-3.5" />
                Добавить
              </button>
            </div>
          </div>

          <p className="text-[12px] text-[#868C98]">Адрес запросов: https://api.proxyapi.ru/v1</p>

          {data.providers.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#E4E7EC] px-4 py-6 text-center text-[13px] text-[#525866]">
              Провайдеры пока не подключены. Добавьте первого провайдера, чтобы опубликовать модели для клиник.
            </div>
          ) : (
            <div className="divide-y divide-[#EEF0F3] rounded-lg border border-[#E4E7EC]">
              {data.providers.map((item) => {
                const st = STATUS_LABELS[item.status] || STATUS_LABELS.active;
                return (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-[13px]"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-[#111318]">{item.name}</span>
                        <span className="text-[12px] text-[#868C98]">
                          {item.typeLabel || item.type}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[12px] text-[#868C98]">
                        {item.hasCredential
                          ? `Ключ сохранён (${item.keyHint})`
                          : "Ключ не задан"}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="inline-flex items-center gap-1.5 text-[12px] text-[#525866]">
                        <span className={cn("size-1.5 rounded-full", st.dot)} />
                        {st.label}
                      </span>
                      <button
                        type="button"
                        disabled={busy || !item.hasCredential}
                        onClick={() =>
                          void run(async () => {
                            const result = await request<{ created: number; updated: number; skipped: number }>(
                              `/api/admin/ai/providers/${item.id}/sync-models`,
                              json("POST", { creditMultiplierBps: marginPercentToBps(model.marginPercent) }),
                            );
                            await load();
                            toast.success(`Каталог обновлён: новых ${result.created}, цены обновлены у ${result.updated}, без изменений ${result.skipped}`);
                          })
                        }
                        className="inline-flex h-7 items-center gap-1 rounded-md border border-[#E4E7EC] bg-white px-2.5 text-[12px] font-medium text-[#525866] transition-colors hover:border-[#CFD5DF] hover:text-[#111318] disabled:opacity-50"
                      >
                        <RefreshCw className="size-3" />
                        Загрузить модели
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            const nextStatus =
                              item.status === "active" ? "deactivated" : "active";
                            await request(
                              `/api/admin/ai/providers/${item.id}`,
                              json("PATCH", { name: item.name, status: nextStatus }),
                            );
                            await load();
                            toast.success(
                              nextStatus === "active"
                                ? "Провайдер включён"
                                : "Провайдер отключён",
                            );
                          })
                        }
                        className="inline-flex h-7 items-center rounded-md border border-[#E4E7EC] bg-white px-2.5 text-[12px] font-medium text-[#525866] transition-colors hover:border-[#CFD5DF] hover:text-[#111318] disabled:opacity-50"
                      >
                        {item.status === "active" ? "Отключить" : "Включить"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Models & Pricing Panel */}
      <section className="rounded-xl border border-[#E4E7EC] bg-white">
        <div className="border-b border-[#EEF0F3] px-5 py-4">
          <h2
            className="text-[15px] font-semibold tracking-[-0.015em] text-[#111318]"
            style={{ fontFamily: "var(--font-heading)" }}
          >
            Модели и тарификация
          </h2>
          <p className="mt-1 text-[12.5px] text-[#525866]">
            Модели и закупочные цены загружаются из каталога ProxyAPI. Для новых моделей применяется наценка ниже; у уже загруженных меняется только цена, наценка сохраняется. Класс данных и публикацию задаёт администратор.
          </p>
        </div>

        <div className="space-y-4 p-5">
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            <div className="space-y-1">
              <Label className="text-[12px] font-medium text-[#525866]">
                Провайдер
              </Label>
              <CustomSelect
                ariaLabel="Провайдер для модели"
                value={model.providerId}
                onChange={(value) => setModel({ ...model, providerId: value })}
                placeholder="Выберите провайдера"
                options={activeProviderOptions}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[12px] font-medium text-[#525866]">
                Название модели
              </Label>
              <Input
                placeholder="Например, Универсальная модель"
                value={model.name}
                onChange={(e) => setModel({ ...model, name: e.target.value })}
                className="h-9 border-[#E4E7EC] text-[13px]"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[12px] font-medium text-[#525866]">
                Внутренний код
              </Label>
              <Input
                placeholder="assistant_balanced"
                value={model.code}
                onChange={(e) => setModel({ ...model, code: e.target.value })}
                className="h-9 border-[#E4E7EC] text-[13px]"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[12px] font-medium text-[#525866]">
                Идентификатор у провайдера
              </Label>
              <Input
                placeholder="openai/gpt-5.4-mini"
                value={model.modelId}
                onChange={(e) => setModel({ ...model, modelId: e.target.value })}
                className="h-9 border-[#E4E7EC] text-[13px]"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[12px] font-medium text-[#525866]">
                Наценка для новых моделей, %
              </Label>
              <Input
                type="number"
                min="0"
                max="500"
                step="1"
                value={model.marginPercent}
                onChange={(e) =>
                  setModel({ ...model, marginPercent: e.target.value })
                }
                className="h-9 border-[#E4E7EC] text-[13px] tabular-nums"
              />
            </div>
            <div className="flex items-end">
              <button
                type="button"
                disabled={!canCreateModel}
                onClick={() =>
                  void run(async () => {
                    await request(
                      "/api/admin/ai/models",
                      json("POST", {
                        providerId: model.providerId,
                        name: model.name,
                        code: model.code,
                        modelId: model.modelId,
                        status: "published",
                        capabilities: ["text", "structured_output", "tools"],
                        dataClasses: [
                          "general",
                          "operational",
                          "personal",
                          "medical",
                          "financial",
                        ],
                        qualityTier: "balanced",
                        speedTier: "balanced",
                      }),
                    );
                    setModel((prev) => ({
                      ...prev,
                      name: "",
                      code: "",
                      modelId: "",
                    }));
                    await load();
                    toast.success("Модель опубликована");
                  })
                }
                className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-[#111318] px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-[#232732] disabled:opacity-50"
              >
                Опубликовать модель
              </button>
            </div>
          </div>

          {data.models.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#E4E7EC] px-4 py-6 text-center text-[13px] text-[#525866]">
              Опубликованных моделей пока нет. После подключения провайдера добавьте модель для работы Heew AI в клиниках.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-[#E4E7EC]">
              <table className="w-full border-collapse text-left text-[13px]">
                <thead>
                  <tr className="border-b border-[#EEF0F3] bg-[#FAFBFB] text-[11.5px] font-medium text-[#868C98]">
                    <th className="px-4 py-2.5">Модель</th>
                    <th className="px-4 py-2.5">Статус</th>
                    <th className="px-4 py-2.5 text-right">Цена ProxyAPI</th>
                    <th className="px-4 py-2.5">Данные</th>
                    <th className="px-4 py-2.5 text-right">Наценка</th>
                    <th className="px-4 py-2.5 text-right">Действие</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF0F3]">
                  {data.models.map((item) => {
                    const st =
                      MODEL_STATUS_LABELS[item.status] ||
                      MODEL_STATUS_LABELS.draft;
                    const margin = bpsToMarginPercent(item.creditMultiplierBps);
                    return (
                      <tr key={item.id} className="hover:bg-[#FAFBFB]">
                        <td className="px-4 py-3">
                          <div className="font-medium text-[#111318]">
                            {item.name}
                          </div>
                          <div className="text-[11.5px] text-[#868C98]">
                            {item.provider || "Провайдер"} · {item.modelId}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <span className="inline-flex items-center gap-1.5 text-[12px] text-[#525866]">
                            <span className={cn("size-1.5 rounded-full", st.dot)} />
                            {st.label}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-[#111318]">
                          {item.priceUnit === "minute"
                            ? `${formatRubPerMillion(item.inputPrice)} ₽/мин`
                            : `${formatRubPerMillion(item.inputPrice)} / ${formatRubPerMillion(item.outputPrice)} ₽/1 млн`}
                        </td>
                        <td className="px-4 py-3">
                          <CustomSelect
                            ariaLabel={`Класс данных модели ${item.name}`}
                            value={dataClassPreset(item.dataClasses)}
                            onChange={(value) => {
                              const preset = DATA_CLASS_PRESETS.find((itemPreset) => itemPreset.value === value);
                              if (!preset) return;
                              void run(async () => {
                                await request(`/api/admin/ai/models/${item.id}`, json("PATCH", { dataClasses: preset.classes }));
                                await load();
                              });
                            }}
                            options={DATA_CLASS_PRESETS.map((preset) => ({ value: preset.value, label: preset.label }))}
                          />
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Input
                            aria-label={`Наценка модели ${item.name}`}
                            type="number"
                            min="0"
                            max="500"
                            defaultValue={margin}
                            key={`${item.id}-${margin}`}
                            onBlur={(event) => {
                              const next = marginPercentToBps(event.target.value);
                              if (next === item.creditMultiplierBps) return;
                              void run(async () => {
                                await request(`/api/admin/ai/models/${item.id}`, json("PATCH", { creditMultiplierBps: next }));
                                await load();
                              });
                            }}
                            className="ml-auto h-8 w-20 border-[#E4E7EC] text-right text-[13px] tabular-nums"
                          />
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void run(async () => {
                                const nextStatus =
                                  item.status === "published"
                                    ? "deactivated"
                                    : "published";
                                await request(
                                  `/api/admin/ai/models/${item.id}`,
                                  json("PATCH", {
                                    name: item.name,
                                    status: nextStatus,
                                  }),
                                );
                                await load();
                                toast.success(
                                  nextStatus === "published"
                                    ? "Модель опубликована"
                                    : "Модель отключена",
                                );
                              })
                            }
                            className="inline-flex h-7 items-center rounded-md border border-[#E4E7EC] bg-white px-2.5 text-[12px] font-medium text-[#525866] transition-colors hover:border-[#CFD5DF] hover:text-[#111318] disabled:opacity-50"
                          >
                            {item.status === "published"
                              ? "Отключить"
                              : "Опубликовать"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
