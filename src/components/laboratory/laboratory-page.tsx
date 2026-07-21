import type React from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  FlaskConical,
  Loader2,
  PackageCheck,
  Plus,
  RefreshCw,
  ShieldAlert,
  TestTubes,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/auth-context";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

type ResultFlag =
  | "normal"
  | "abnormal_low"
  | "abnormal_high"
  | "abnormal"
  | "critical_low"
  | "critical_high"
  | "critical";
type Report = {
  id: string;
  version: number;
  status: string;
  source: string;
  conclusion: string;
  correctionReason: string;
  correctedFromId: string | null;
  attachment: { name: string; mimeType: string } | null;
  verifiedAt: string | null;
  createdAt: string;
  critical: boolean;
  results: Array<{
    id: string;
    code: string;
    name: string;
    valueType: string;
    numericValue: number | null;
    textValue: string;
    unit: string;
    method: string;
    referenceLow: number | null;
    referenceHigh: number | null;
    criticalLow: number | null;
    criticalHigh: number | null;
    flag: ResultFlag;
  }>;
  acknowledgment: {
    actionCode: string;
    note: string;
    actorName: string;
    createdAt: string;
  } | null;
};
type OrderTest = {
  id: string;
  testId: string;
  code: string;
  name: string;
  specimenType: string;
  container: string;
  status: string;
  kind: string;
  discipline: string;
  reports: Report[];
};
type Sample = {
  id: string;
  parentSampleId: string | null;
  barcode: string;
  specimenType: string;
  container: string;
  status: string;
  volume: string;
  qualityFlags: string[];
  rejectionReason: string;
  collectorName: string;
  collectedAt: string | null;
  createdAt: string;
  events: Array<{
    id: string;
    eventType: string;
    fromStatus: string;
    toStatus: string;
    location: string;
    note: string;
    actorName: string;
    createdAt: string;
  }>;
};
type Order = {
  id: string;
  episodeId: string;
  appointmentId: number;
  medicalRecordId: number;
  clientId: number;
  clientName: string;
  petId: number;
  petName: string;
  petType: string;
  priority: string;
  clinicalQuestion: string;
  status: string;
  displayStatus: string;
  providerId: string | null;
  providerName: string;
  invoiceId: number | null;
  createdAt: string;
  tests: OrderTest[];
  samples: Sample[];
  criticalPending: boolean;
};
type Analyte = {
  id: string;
  code: string;
  name: string;
  valueType: string;
  unit: string;
  method: string;
  position: number;
  ranges: Array<{
    id: string;
    version: number;
    species: string;
    sex: string;
    referenceLow: number | null;
    referenceHigh: number | null;
    criticalLow: number | null;
    criticalHigh: number | null;
    qualitativeNormal: string;
    status: string;
  }>;
};
type CatalogTest = {
  id: string;
  code: string;
  name: string;
  kind: string;
  discipline: string;
  specimenType: string;
  container: string;
  minimumVolume: string;
  preparation: string;
  storageInstructions: string;
  turnaroundMinutes: number;
  serviceId: number | null;
  status: string;
  analytes: Analyte[];
};
type Catalog = {
  providers: Array<{
    id: string;
    code: string;
    name: string;
    providerType: string;
    status: string;
  }>;
  tests: CatalogTest[];
  services: Array<{
    id: number;
    name: string;
    serviceGroup: string;
    basePrice: number;
  }>;
};

const statusLabels: Record<string, string> = {
  ordered: "Назначено",
  collected: "Проба взята",
  sent: "Отправлено",
  in_progress: "В работе",
  ready: "Готово к проверке",
  confirmed: "Подтверждено",
  cancelled: "Отменено",
  planned: "Ожидает забора",
  received: "Получено",
  rejected: "Отклонено",
  preliminary: "Предварительный",
  final: "Подтверждён",
  superseded: "Заменён",
};
const flagLabels: Record<ResultFlag, string> = {
  normal: "Норма",
  abnormal_low: "Ниже нормы",
  abnormal_high: "Выше нормы",
  abnormal: "Отклонение",
  critical_low: "Критически низко",
  critical_high: "Критически высоко",
  critical: "Критическое",
};
const dateTime = (value: string | null) =>
  value
    ? new Intl.DateTimeFormat("ru-RU", {
        dateStyle: "short",
        timeStyle: "short",
      }).format(new Date(value))
    : "—";

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      ...(options?.headers || {}),
    },
    ...options,
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(
      body.message || body.error || "Не удалось выполнить действие",
    );
  return body;
}
function json(method: string, body: unknown): RequestInit {
  return { method, body: JSON.stringify(body) };
}
async function attachmentPayload(file: File | null) {
  if (!file) return null;
  if (file.size > 8 * 1024 * 1024)
    throw new Error("Файл должен быть не больше 8 МБ");
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = () => reject(new Error("Не удалось прочитать файл"));
    reader.readAsDataURL(file);
  });
  return { name: file.name, mimeType: file.type, data };
}

export function LaboratoryPage({
  navigate,
}: {
  navigate: (path: string) => void;
}) {
  const { user } = useAuth();
  const [orders, setOrders] = useState<Order[]>([]),
    [catalog, setCatalog] = useState<Catalog | null>(null),
    [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [filter, setFilter] = useState("active"),
    [catalogOpen, setCatalogOpen] = useState(false);
  const [sampleOpen, setSampleOpen] = useState(false),
    [sampleForm, setSampleForm] = useState({
      specimenType: "",
      container: "",
      volume: "",
      barcode: "",
      parentSampleId: "",
    });
  const [resultTarget, setResultTarget] = useState<OrderTest | null>(null),
    [resultValues, setResultValues] = useState<
      Record<string, { value: string; flag: ResultFlag }>
    >({}),
    [conclusion, setConclusion] = useState(""),
    [resultFile, setResultFile] = useState<File | null>(null);
  const [ackTarget, setAckTarget] = useState<Report | null>(null),
    [ackAction, setAckAction] = useState("contacted_owner"),
    [ackNote, setAckNote] = useState("");
  const [reasonAction, setReasonAction] = useState<
      { kind: "reject"; sample: Sample } | { kind: "cancel" } | null
    >(null),
    [reason, setReason] = useState("");
  const can = (permission: string) =>
    Boolean(user?.permissions.includes(permission));
  const load = useCallback(async () => {
    try {
      setError("");
      const [queue, nextCatalog] = await Promise.all([
        request<{ items: Order[] }>("/api/laboratory/orders"),
        request<Catalog>("/api/laboratory/catalog"),
      ]);
      setOrders(queue.items);
      setCatalog(nextCatalog);
      setSelectedId((current) =>
        current && queue.items.some((item) => item.id === current)
          ? current
          : queue.items[0]?.id || null,
      );
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Не удалось загрузить лабораторию",
      );
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const selected = orders.find((item) => item.id === selectedId) || null;
  const visible = useMemo(
    () =>
      orders.filter((item) =>
        filter === "all"
          ? true
          : filter === "critical"
            ? item.criticalPending
            : filter === "ready"
              ? ["ready", "confirmed"].includes(item.displayStatus)
              : !["confirmed", "cancelled"].includes(item.displayStatus),
      ),
    [orders, filter],
  );
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
      await load();
    } catch (e) {
      toast.error(
        e instanceof Error ? e.message : "Не удалось выполнить действие",
      );
    } finally {
      setBusy(false);
    }
  };
  const collect = () =>
    run(async () => {
      if (!selected) return;
      await request(
        `/api/laboratory/orders/${selected.id}/samples`,
        json("POST", {
          ...sampleForm,
          parentSampleId: sampleForm.parentSampleId || null,
        }),
      );
      setSampleOpen(false);
      setSampleForm({
        specimenType: "",
        container: "",
        volume: "",
        barcode: "",
        parentSampleId: "",
      });
      toast.success("Проба зарегистрирована, событие забора сохранено");
    });
  const transition = (sample: Sample, status: string) => {
    if (status === "rejected") {
      setReason("");
      setReasonAction({ kind: "reject", sample });
      return;
    }
    void run(async () => {
      await request(
        `/api/laboratory/samples/${sample.id}/status`,
        json("PATCH", { status, location: "Лаборатория" }),
      );
      toast.success(statusLabels[status]);
    });
  };
  const cancelOrder = () => {
    if (!selected) return;
    setReason("");
    setReasonAction({ kind: "cancel" });
  };
  const confirmReason = () =>
    run(async () => {
      if (!reasonAction || !reason.trim()) return;
      if (reasonAction.kind === "reject") {
        await request(
          `/api/laboratory/samples/${reasonAction.sample.id}/status`,
          json("PATCH", {
            status: "rejected",
            reason: reason.trim(),
            location: "Лаборатория",
          }),
        );
        toast.success("Проба отклонена; требуется повторный забор");
      } else if (selected) {
        await request(
          `/api/laboratory/orders/${selected.id}/cancel`,
          json("POST", { reason: reason.trim() }),
        );
        toast.success("Заявка отменена; история сохранена");
      }
      setReasonAction(null);
      setReason("");
    });
  const openResult = (test: OrderTest) => {
    const testCatalog = catalog?.tests.find((item) => item.id === test.testId);
    setResultTarget(test);
    setResultValues(
      Object.fromEntries(
        (testCatalog?.analytes || []).map((item) => [
          item.id,
          { value: "", flag: "normal" as ResultFlag },
        ]),
      ),
    );
    setConclusion("");
    setResultFile(null);
  };
  const saveResult = () =>
    run(async () => {
      if (!resultTarget) return;
      const results = Object.entries(resultValues)
        .filter(([, value]) => value.value.trim())
        .map(([analyteId, value]) => ({
          analyteId,
          value: value.value,
          flag: value.flag,
        }));
      await request(
        `/api/laboratory/order-tests/${resultTarget.id}/reports`,
        json("POST", {
          results,
          conclusion,
          attachment: await attachmentPayload(resultFile),
        }),
      );
      setResultTarget(null);
      toast.success("Предварительный результат сохранён");
    });
  const verify = (report: Report) =>
    void run(async () => {
      await request(
        `/api/laboratory/reports/${report.id}/verify`,
        json("POST", {}),
      );
      toast.success(
        report.critical
          ? "Результат подтверждён; врачу требуется зафиксировать действие"
          : "Результат подтверждён",
      );
    });
  const acknowledge = () =>
    run(async () => {
      if (!ackTarget) return;
      await request(
        `/api/laboratory/reports/${ackTarget.id}/acknowledge`,
        json("POST", { actionCode: ackAction, note: ackNote }),
      );
      setAckTarget(null);
      setAckNote("");
      toast.success("Клиническое ознакомление зафиксировано");
    });

  if (loading)
    return (
      <div className="flex min-h-72 items-center justify-center">
        <Loader2 className="animate-spin" />
      </div>
    );
  if (error)
    return (
      <Card className="border-destructive/40">
        <CardContent className="flex min-h-40 flex-col items-center justify-center gap-3 text-sm text-destructive">
          <p>{error}</p>
          <Button variant="outline" onClick={() => void load()}>
            Повторить
          </Button>
        </CardContent>
      </Card>
    );
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Лаборатория</h1>
          <p className="text-sm text-muted-foreground">
            Заявки, образцы, результаты и клиническая реакция
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => void load()}>
            <RefreshCw />
            Обновить
          </Button>
          {can("laboratory.catalog.manage") && (
            <Button variant="outline" onClick={() => setCatalogOpen(true)}>
              <Plus />
              Справочник
            </Button>
          )}
        </div>
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {[
          ["active", "В работе"],
          ["ready", "Готовые"],
          ["critical", "Критические"],
          ["all", "Все"],
        ].map(([code, label]) => (
          <Button
            key={code}
            size="sm"
            variant={filter === code ? "default" : "outline"}
            onClick={() => setFilter(code)}
          >
            {label}
            {code === "critical" && orders.some((item) => item.criticalPending)
              ? ` · ${orders.filter((item) => item.criticalPending).length}`
              : ""}
          </Button>
        ))}
      </div>
      {!orders.length ? (
        <Card>
          <CardContent className="flex min-h-60 flex-col items-center justify-center text-center">
            <TestTubes className="mb-3 size-9 text-muted-foreground" />
            <p className="font-medium">Лабораторных заявок пока нет</p>
            <p className="mt-1 max-w-md text-sm text-muted-foreground">
              Врач назначает исследование внутри активного клинического эпизода.
              После этого заявка появится в рабочей очереди.
            </p>
            {!catalog?.tests.length && can("laboratory.catalog.manage") && (
              <Button className="mt-4" onClick={() => setCatalogOpen(true)}>
                Создать первое исследование
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 xl:grid-cols-[minmax(300px,0.8fr)_minmax(0,1.7fr)]">
          <Card className="h-fit">
            <CardHeader>
              <CardTitle className="text-sm">
                Очередь · {visible.length}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {visible.map((item) => (
                <button
                  key={item.id}
                  onClick={() => setSelectedId(item.id)}
                  className={cn(
                    "w-full rounded-xl border p-3 text-left",
                    selectedId === item.id && "border-zinc-900 bg-muted/40",
                    item.criticalPending && "border-red-400 bg-red-50",
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-medium">{item.petName}</p>
                      <p className="text-xs text-muted-foreground">
                        {item.clientName}
                      </p>
                    </div>
                    <Badge
                      variant={
                        item.priority === "urgent" ? "destructive" : "outline"
                      }
                    >
                      {item.priority === "urgent"
                        ? "Срочно"
                        : statusLabels[item.displayStatus]}
                    </Badge>
                  </div>
                  <p className="mt-2 line-clamp-2 text-sm">
                    {item.tests.map((test) => test.name).join(", ")}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {dateTime(item.createdAt)}
                    {item.providerName ? ` · ${item.providerName}` : ""}
                  </p>
                  {item.criticalPending && (
                    <p className="mt-2 flex items-center gap-1 text-xs font-semibold text-red-700">
                      <ShieldAlert className="size-3.5" />
                      Требуется действие врача
                    </p>
                  )}
                </button>
              ))}
              {!visible.length && (
                <p className="rounded-lg bg-muted/30 p-4 text-sm text-muted-foreground">
                  В этой очереди нет заявок.
                </p>
              )}
            </CardContent>
          </Card>
          {selected && (
            <OrderDetail
              order={selected}
              can={can}
              busy={busy}
              navigate={navigate}
              onCancel={cancelOrder}
              onCollect={() => {
                const first = selected.tests[0];
                setSampleForm({
                  specimenType: first?.specimenType || "",
                  container: first?.container || "",
                  volume: "",
                  barcode: "",
                  parentSampleId:
                    selected.samples.find((item) => item.status === "rejected")
                      ?.id || "",
                });
                setSampleOpen(true);
              }}
              onTransition={transition}
              onResult={openResult}
              onVerify={verify}
              onAck={setAckTarget}
            />
          )}
        </div>
      )}

      <Dialog open={sampleOpen} onOpenChange={setSampleOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Зарегистрировать забор</DialogTitle>
            <DialogDescription>
              Этикетка и событие chain of custody будут связаны с заявкой.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Биоматериал">
              <Input
                value={sampleForm.specimenType}
                onChange={(e) =>
                  setSampleForm({ ...sampleForm, specimenType: e.target.value })
                }
              />
            </Field>
            <Field label="Контейнер">
              <Input
                value={sampleForm.container}
                onChange={(e) =>
                  setSampleForm({ ...sampleForm, container: e.target.value })
                }
              />
            </Field>
            <Field label="Объём">
              <Input
                value={sampleForm.volume}
                onChange={(e) =>
                  setSampleForm({ ...sampleForm, volume: e.target.value })
                }
                placeholder="Например, 2 мл"
              />
            </Field>
            <Field label="Barcode (необязательно)">
              <Input
                value={sampleForm.barcode}
                onChange={(e) =>
                  setSampleForm({ ...sampleForm, barcode: e.target.value })
                }
                placeholder="Создастся автоматически"
              />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSampleOpen(false)}>
              Отмена
            </Button>
            <Button
              disabled={
                busy || !sampleForm.specimenType || !sampleForm.container
              }
              onClick={collect}
            >
              Подтвердить забор
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(resultTarget)}
        onOpenChange={(open) => {
          if (!open) setResultTarget(null);
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Результат: {resultTarget?.name}</DialogTitle>
            <DialogDescription>
              Значения сохранятся как предварительная версия; лабораторное
              подтверждение выполняется отдельно.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {catalog?.tests
              .find((item) => item.id === resultTarget?.testId)
              ?.analytes.map((analyte) => (
                <div
                  key={analyte.id}
                  className="grid gap-2 rounded-lg border p-3 sm:grid-cols-[minmax(160px,1fr)_minmax(160px,1fr)_180px]"
                >
                  <div>
                    <p className="text-sm font-medium">{analyte.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {analyte.unit || "Без единицы"}
                      {analyte.method ? ` · ${analyte.method}` : ""}
                    </p>
                  </div>
                  <Input
                    type={analyte.valueType === "number" ? "number" : "text"}
                    value={resultValues[analyte.id]?.value || ""}
                    onChange={(e) =>
                      setResultValues({
                        ...resultValues,
                        [analyte.id]: {
                          ...(resultValues[analyte.id] || { flag: "normal" }),
                          value: e.target.value,
                        },
                      })
                    }
                  />
                  {analyte.valueType === "number" ? (
                    <p className="self-center text-xs text-muted-foreground">
                      Флаг рассчитается по сохранённому диапазону
                    </p>
                  ) : (
                    <Select
                      value={resultValues[analyte.id]?.flag || "normal"}
                      onValueChange={(value) =>
                        value &&
                        setResultValues({
                          ...resultValues,
                          [analyte.id]: {
                            ...(resultValues[analyte.id] || { value: "" }),
                            flag: value as ResultFlag,
                          },
                        })
                      }
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue>
                          {
                            flagLabels[
                              resultValues[analyte.id]?.flag || "normal"
                            ]
                          }
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="normal">Норма</SelectItem>
                        <SelectItem value="abnormal">Отклонение</SelectItem>
                        <SelectItem value="critical">Критическое</SelectItem>
                      </SelectContent>
                    </Select>
                  )}
                </div>
              ))}
          </div>
          <Field label="Заключение">
            <Textarea
              value={conclusion}
              onChange={(e) => setConclusion(e.target.value)}
              rows={3}
            />
          </Field>
          <Field label="PDF или изображение (необязательно)">
            <Input
              type="file"
              accept="application/pdf,image/png,image/jpeg"
              onChange={(e) => setResultFile(e.target.files?.[0] || null)}
            />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => setResultTarget(null)}>
              Отмена
            </Button>
            <Button
              disabled={
                busy ||
                !Object.values(resultValues).some((item) => item.value.trim())
              }
              onClick={saveResult}
            >
              Сохранить предварительный результат
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(ackTarget)}
        onOpenChange={(open) => {
          if (!open) setAckTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Критический результат</DialogTitle>
            <DialogDescription>
              Открытие результата не считается ознакомлением. Зафиксируйте
              принятое клиническое действие.
            </DialogDescription>
          </DialogHeader>
          <Field label="Действие">
            <Select
              value={ackAction}
              onValueChange={(value) => value && setAckAction(value)}
            >
              <SelectTrigger className="w-full">
                <SelectValue>
                  {
                    (
                      {
                        contacted_owner: "Связался с владельцем",
                        urgent_visit: "Назначил срочный приём",
                        repeat_test: "Назначил повторное исследование",
                        treatment_changed: "Изменил план лечения",
                        hospitalized: "Госпитализация",
                        no_action: "Действие не требуется",
                      } as Record<string, string>
                    )[ackAction]
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="contacted_owner">
                  Связался с владельцем
                </SelectItem>
                <SelectItem value="urgent_visit">
                  Назначил срочный приём
                </SelectItem>
                <SelectItem value="repeat_test">
                  Назначил повторное исследование
                </SelectItem>
                <SelectItem value="treatment_changed">
                  Изменил план лечения
                </SelectItem>
                <SelectItem value="hospitalized">Госпитализация</SelectItem>
                <SelectItem value="no_action">Действие не требуется</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field label="Комментарий или клиническая причина">
            <Textarea
              rows={4}
              value={ackNote}
              onChange={(e) => setAckNote(e.target.value)}
            />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAckTarget(null)}>
              Отмена
            </Button>
            <Button disabled={busy || !ackNote.trim()} onClick={acknowledge}>
              Подтвердить ознакомление
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(reasonAction)}
        onOpenChange={(open) => {
          if (!open) {
            setReasonAction(null);
            setReason("");
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {reasonAction?.kind === "reject"
                ? "Отклонить пробу"
                : "Отменить заявку"}
            </DialogTitle>
            <DialogDescription>
              {reasonAction?.kind === "reject"
                ? "Причина сохранится в цепочке передачи. После отклонения потребуется зарегистрировать новый образец."
                : "Заявка станет недоступна для дальнейшей обработки, но останется в медицинской истории и аудите."}
            </DialogDescription>
          </DialogHeader>
          <Field label="Причина">
            <Textarea
              autoFocus
              rows={4}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder={
                reasonAction?.kind === "reject"
                  ? "Например, гемолиз или недостаточный объём"
                  : "Укажите клиническую или организационную причину"
              }
            />
          </Field>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setReasonAction(null);
                setReason("");
              }}
            >
              Назад
            </Button>
            <Button
              variant="destructive"
              disabled={busy || !reason.trim()}
              onClick={confirmReason}
            >
              {reasonAction?.kind === "reject"
                ? "Отклонить пробу"
                : "Отменить заявку"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <CatalogDialog
        open={catalogOpen}
        onOpenChange={setCatalogOpen}
        catalog={catalog}
        busy={busy}
        run={run}
      />
    </div>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <Label className="mb-1.5 block">{label}</Label>
      {children}
    </div>
  );
}
function Badge({
  variant = "outline",
  children,
}: {
  variant?: "outline" | "destructive" | "secondary";
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex rounded-full border px-2 py-0.5 text-xs font-medium",
        variant === "destructive"
          ? "border-red-200 bg-red-100 text-red-800"
          : variant === "secondary"
            ? "border-amber-200 bg-amber-100 text-amber-900"
            : "bg-background text-foreground",
      )}
    >
      {children}
    </span>
  );
}
function FlagBadge({ flag }: { flag: ResultFlag }) {
  return (
    <Badge
      variant={
        flag.startsWith("critical")
          ? "destructive"
          : flag === "normal"
            ? "outline"
            : "secondary"
      }
    >
      {flagLabels[flag]}
    </Badge>
  );
}

function OrderDetail({
  order,
  can,
  busy,
  navigate,
  onCancel,
  onCollect,
  onTransition,
  onResult,
  onVerify,
  onAck,
}: {
  order: Order;
  can: (permission: string) => boolean;
  busy: boolean;
  navigate: (path: string) => void;
  onCancel: () => void;
  onCollect: () => void;
  onTransition: (sample: Sample, status: string) => void;
  onResult: (test: OrderTest) => void;
  onVerify: (report: Report) => void;
  onAck: (report: Report) => void;
}) {
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle>
              {order.petName} ·{" "}
              {order.tests.map((item) => item.name).join(", ")}
            </CardTitle>
            <p className="mt-1 text-sm text-muted-foreground">
              {order.clientName} · {statusLabels[order.displayStatus]} ·{" "}
              {dateTime(order.createdAt)}
            </p>
          </div>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => navigate(`/appointments/${order.appointmentId}`)}
            >
              К приёму
            </Button>
            {order.invoiceId && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => navigate("/billing")}
              >
                Счёт №{order.invoiceId}
              </Button>
            )}
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        {order.criticalPending && (
          <div className="flex gap-3 rounded-xl border border-red-300 bg-red-50 p-4 text-red-900">
            <ShieldAlert className="mt-0.5 size-5 shrink-0" />
            <div>
              <p className="font-semibold">
                Критический результат не закрыт клиническим действием
              </p>
              <p className="text-sm">
                Ответственный врач должен явно подтвердить ознакомление.
              </p>
            </div>
          </div>
        )}
        {order.status === "ordered" && can("laboratory.order") && (
          <div className="flex justify-end">
            <Button
              size="sm"
              variant="ghost"
              className="text-destructive"
              onClick={onCancel}
            >
              Отменить заявку
            </Button>
          </div>
        )}
        {order.clinicalQuestion && (
          <div>
            <p className="text-xs font-semibold uppercase text-muted-foreground">
              Клинический вопрос
            </p>
            <p className="mt-1 text-sm">{order.clinicalQuestion}</p>
          </div>
        )}
        <section>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <PackageCheck className="size-4" />
              Образцы
            </h3>
            {can("laboratory.collect") && order.status === "ordered" && (
              <Button size="sm" onClick={onCollect}>
                <Plus />
                Забор
              </Button>
            )}
          </div>
          {!order.samples.length ? (
            <p className="rounded-lg bg-muted/30 p-3 text-sm text-muted-foreground">
              Ожидается забор материала.
            </p>
          ) : (
            <div className="space-y-2">
              {order.samples.map((sample) => (
                <div
                  key={sample.id}
                  className={cn(
                    "rounded-lg border p-3",
                    sample.status === "rejected" && "border-red-300 bg-red-50",
                  )}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-mono text-sm font-semibold">
                        {sample.barcode}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {sample.specimenType} · {sample.container}
                        {sample.volume ? ` · ${sample.volume}` : ""}
                      </p>
                    </div>
                    <Badge
                      variant={
                        sample.status === "rejected" ? "destructive" : "outline"
                      }
                    >
                      {statusLabels[sample.status]}
                    </Badge>
                  </div>
                  {sample.rejectionReason && (
                    <p className="mt-2 text-sm text-red-700">
                      {sample.rejectionReason}
                    </p>
                  )}
                  {can("laboratory.collect") && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {sample.status === "collected" && (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() => onTransition(sample, "sent")}
                          >
                            Отправить
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() => onTransition(sample, "received")}
                          >
                            Принять в работу
                          </Button>
                        </>
                      )}
                      {sample.status === "sent" && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => onTransition(sample, "received")}
                        >
                          Подтвердить получение
                        </Button>
                      )}
                      {["collected", "sent"].includes(sample.status) && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-destructive"
                          disabled={busy}
                          onClick={() => onTransition(sample, "rejected")}
                        >
                          Отклонить
                        </Button>
                      )}
                    </div>
                  )}
                  <details className="mt-2 text-xs text-muted-foreground">
                    <summary className="cursor-pointer">
                      История передачи · {sample.events.length}
                    </summary>
                    <div className="mt-2 space-y-1">
                      {sample.events.map((event) => (
                        <p key={event.id}>
                          {dateTime(event.createdAt)} · {event.actorName} ·{" "}
                          {statusLabels[event.toStatus] || event.eventType}
                          {event.note ? ` · ${event.note}` : ""}
                        </p>
                      ))}
                    </div>
                  </details>
                </div>
              ))}
            </div>
          )}
        </section>
        <section>
          <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
            <FlaskConical className="size-4" />
            Исследования и результаты
          </h3>
          <div className="space-y-3">
            {order.tests.map((test) => (
              <div key={test.id} className="rounded-xl border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-medium">{test.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {test.specimenType} · {test.container}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Badge variant="outline">{statusLabels[test.status]}</Badge>
                    {can("laboratory.result") &&
                      order.samples.some(
                        (item) => item.status === "received",
                      ) &&
                      !test.reports.some(
                        (item) => item.status === "preliminary",
                      ) && (
                        <Button size="sm" onClick={() => onResult(test)}>
                          Ввести результат
                        </Button>
                      )}
                  </div>
                </div>
                {test.reports.map((report) => (
                  <div
                    key={report.id}
                    className={cn(
                      "mt-3 rounded-lg border p-3",
                      report.status === "superseded" && "opacity-60",
                      report.critical &&
                        report.status === "final" &&
                        !report.acknowledgment &&
                        "border-red-300 bg-red-50",
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold">
                        Версия {report.version} · {statusLabels[report.status]}
                      </p>
                      <div className="flex gap-2">
                        {report.attachment && (
                          <Button size="sm" variant="ghost" asChild>
                            <a
                              href={`/api/laboratory/reports/${report.id}/attachment`}
                              target="_blank"
                              rel="noreferrer"
                            >
                              {report.attachment.name}
                            </a>
                          </Button>
                        )}
                        {report.status === "preliminary" &&
                          can("laboratory.verify") && (
                            <Button
                              size="sm"
                              disabled={busy}
                              onClick={() => onVerify(report)}
                            >
                              <CheckCircle2 />
                              Подтвердить
                            </Button>
                          )}
                      </div>
                    </div>
                    <div className="mt-2 overflow-x-auto">
                      <table className="w-full min-w-[520px] text-sm">
                        <tbody>
                          {report.results.map((result) => (
                            <tr key={result.id} className="border-t">
                              <td className="py-2 font-medium">
                                {result.name}
                              </td>
                              <td className="py-2">
                                {result.numericValue ?? result.textValue}{" "}
                                {result.unit}
                              </td>
                              <td className="py-2 text-xs text-muted-foreground">
                                {result.referenceLow !== null ||
                                result.referenceHigh !== null
                                  ? `${result.referenceLow ?? "—"}–${result.referenceHigh ?? "—"}`
                                  : "Диапазон не задан"}
                              </td>
                              <td className="py-2 text-right">
                                <FlagBadge flag={result.flag} />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {report.conclusion && (
                      <p className="mt-2 text-sm">{report.conclusion}</p>
                    )}
                    {report.correctionReason && (
                      <p className="mt-2 text-xs text-amber-700">
                        Причина исправления: {report.correctionReason}
                      </p>
                    )}
                    {report.acknowledgment ? (
                      <div className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">
                        <p className="font-medium">
                          Ознакомление подтверждено:{" "}
                          {report.acknowledgment.actorName}
                        </p>
                        <p>{report.acknowledgment.note}</p>
                        <p className="text-xs">
                          {dateTime(report.acknowledgment.createdAt)}
                        </p>
                      </div>
                    ) : (
                      report.critical &&
                      report.status === "final" &&
                      can("laboratory.acknowledge") && (
                        <Button
                          className="mt-3"
                          variant="destructive"
                          onClick={() => onAck(report)}
                        >
                          <AlertTriangle />
                          Зафиксировать действие врача
                        </Button>
                      )
                    )}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </section>
      </CardContent>
    </Card>
  );
}

function CatalogDialog({
  open,
  onOpenChange,
  catalog,
  busy,
  run,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  catalog: Catalog | null;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  const [mode, setMode] = useState<"test" | "provider" | "range">("test");
  const [provider, setProvider] = useState({
    code: "",
    name: "",
    providerType: "internal",
  });
  const [test, setTest] = useState({
    code: "",
    name: "",
    kind: "test",
    discipline: "",
    specimenType: "Кровь",
    container: "Пробирка",
    turnaroundMinutes: "1440",
    serviceId: "",
    analyteCode: "",
    analyteName: "",
    valueType: "number",
    unit: "",
    method: "",
  });
  const [range, setRange] = useState({
    analyteId: "",
    species: "all",
    sex: "all",
    minAgeDays: "",
    maxAgeDays: "",
    referenceLow: "",
    referenceHigh: "",
    criticalLow: "",
    criticalHigh: "",
    qualitativeNormal: "",
  });
  const submit = () =>
    void run(async () => {
      if (mode === "provider") {
        await request("/api/laboratory/providers", json("POST", provider));
        setProvider({ code: "", name: "", providerType: "internal" });
        toast.success("Лаборатория добавлена");
      } else if (mode === "test") {
        await request(
          "/api/laboratory/tests",
          json("POST", {
            ...test,
            turnaroundMinutes: Number(test.turnaroundMinutes),
            serviceId: test.serviceId ? Number(test.serviceId) : null,
            analytes: [
              {
                code: test.analyteCode,
                name: test.analyteName,
                valueType: test.valueType,
                unit: test.unit,
                method: test.method,
              },
            ],
          }),
        );
        toast.success("Исследование опубликовано");
      } else {
        await request(
          `/api/laboratory/analytes/${range.analyteId}/reference-ranges`,
          json(
            "POST",
            Object.fromEntries(
              Object.entries(range).map(([key, value]) => [
                key,
                [
                  "minAgeDays",
                  "maxAgeDays",
                  "referenceLow",
                  "referenceHigh",
                  "criticalLow",
                  "criticalHigh",
                ].includes(key)
                  ? value === ""
                    ? null
                    : Number(value)
                  : value,
              ]),
            ),
          ),
        );
        toast.success("Новая версия диапазона опубликована");
      }
    });
  const analytes =
    catalog?.tests.flatMap((item) =>
      item.analytes.map((analyte) => ({ ...analyte, testName: item.name })),
    ) || [];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Справочник лаборатории</DialogTitle>
          <DialogDescription>
            Коды immutable, диапазоны публикуются новыми версиями.
          </DialogDescription>
        </DialogHeader>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant={mode === "test" ? "default" : "outline"}
            onClick={() => setMode("test")}
          >
            Исследование
          </Button>
          <Button
            size="sm"
            variant={mode === "provider" ? "default" : "outline"}
            onClick={() => setMode("provider")}
          >
            Провайдер
          </Button>
          <Button
            size="sm"
            variant={mode === "range" ? "default" : "outline"}
            onClick={() => setMode("range")}
          >
            Диапазон
          </Button>
        </div>
        {mode === "provider" ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Код">
              <Input
                value={provider.code}
                onChange={(e) =>
                  setProvider({ ...provider, code: e.target.value })
                }
              />
            </Field>
            <Field label="Название">
              <Input
                value={provider.name}
                onChange={(e) =>
                  setProvider({ ...provider, name: e.target.value })
                }
              />
            </Field>
            <Field label="Тип">
              <Select
                value={provider.providerType}
                onValueChange={(value) =>
                  value && setProvider({ ...provider, providerType: value })
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue>
                    {
                      ({
                        internal: "Внутренняя",
                        external: "Внешняя",
                        instrument: "Анализатор",
                      } as Record<string, string>)[provider.providerType]
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="internal">Внутренняя</SelectItem>
                  <SelectItem value="external">Внешняя</SelectItem>
                  <SelectItem value="instrument">Анализатор</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          </div>
        ) : mode === "test" ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Код">
              <Input
                value={test.code}
                onChange={(e) => setTest({ ...test, code: e.target.value })}
              />
            </Field>
            <Field label="Название">
              <Input
                value={test.name}
                onChange={(e) => setTest({ ...test, name: e.target.value })}
              />
            </Field>
            <Field label="Тип">
              <Select
                value={test.kind}
                onValueChange={(value) =>
                  value && setTest({ ...test, kind: value })
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue>
                    {test.kind === "panel" ? "Панель" : "Исследование"}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="test">Исследование</SelectItem>
                  <SelectItem value="panel">Панель</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label="Дисциплина">
              <Input
                value={test.discipline}
                onChange={(e) =>
                  setTest({ ...test, discipline: e.target.value })
                }
              />
            </Field>
            <Field label="Биоматериал">
              <Input
                value={test.specimenType}
                onChange={(e) =>
                  setTest({ ...test, specimenType: e.target.value })
                }
              />
            </Field>
            <Field label="Контейнер">
              <Input
                value={test.container}
                onChange={(e) =>
                  setTest({ ...test, container: e.target.value })
                }
              />
            </Field>
            <Field label="Срок, минут">
              <Input
                type="number"
                value={test.turnaroundMinutes}
                onChange={(e) =>
                  setTest({ ...test, turnaroundMinutes: e.target.value })
                }
              />
            </Field>
            <Field label="Услуга">
              <Select
                value={test.serviceId || "none"}
                onValueChange={(value) =>
                  value &&
                  setTest({
                    ...test,
                    serviceId: value === "none" ? "" : value,
                  })
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue>
                    {test.serviceId
                      ? catalog?.services.find(
                          (item) => String(item.id) === test.serviceId,
                        )?.name
                      : "Без выставления в счёт"}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Без выставления в счёт</SelectItem>
                  {catalog?.services.map((item) => (
                    <SelectItem key={item.id} value={String(item.id)}>
                      {item.name} · {item.basePrice} ₽
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <div className="sm:col-span-2 mt-2 border-t pt-3">
              <p className="mb-3 text-sm font-semibold">Первый показатель</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Код показателя">
                  <Input
                    value={test.analyteCode}
                    onChange={(e) =>
                      setTest({ ...test, analyteCode: e.target.value })
                    }
                  />
                </Field>
                <Field label="Название показателя">
                  <Input
                    value={test.analyteName}
                    onChange={(e) =>
                      setTest({ ...test, analyteName: e.target.value })
                    }
                  />
                </Field>
                <Field label="Тип значения">
                  <Select
                    value={test.valueType}
                    onValueChange={(value) =>
                      value && setTest({ ...test, valueType: value })
                    }
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue>
                        {
                          ({
                            number: "Число",
                            qualitative: "Качественный",
                            text: "Текст",
                          } as Record<string, string>)[test.valueType]
                        }
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="number">Число</SelectItem>
                      <SelectItem value="qualitative">Качественный</SelectItem>
                      <SelectItem value="text">Текст</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Единица">
                  <Input
                    value={test.unit}
                    onChange={(e) => setTest({ ...test, unit: e.target.value })}
                  />
                </Field>
                <Field label="Метод">
                  <Input
                    value={test.method}
                    onChange={(e) =>
                      setTest({ ...test, method: e.target.value })
                    }
                  />
                </Field>
              </div>
            </div>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Показатель">
              <Select
                value={range.analyteId || undefined}
                onValueChange={(value) =>
                  value && setRange({ ...range, analyteId: value })
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Выберите показатель">
                    {analytes.find((item) => item.id === range.analyteId)
                      ? `${analytes.find((item) => item.id === range.analyteId)?.testName} · ${analytes.find((item) => item.id === range.analyteId)?.name}`
                      : undefined}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {analytes.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.testName} · {item.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Вид">
              <Select
                value={range.species}
                onValueChange={(value) =>
                  value && setRange({ ...range, species: value })
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue>
                    {
                      ({
                        all: "Все",
                        cat: "Кошка",
                        dog: "Собака",
                        other: "Другой",
                      } as Record<string, string>)[range.species]
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Все</SelectItem>
                  <SelectItem value="cat">Кошка</SelectItem>
                  <SelectItem value="dog">Собака</SelectItem>
                  <SelectItem value="other">Другой</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label="Пол">
              <Select
                value={range.sex}
                onValueChange={(value) =>
                  value && setRange({ ...range, sex: value })
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue>
                    {
                      (
                        {
                          all: "Любой",
                          male: "Самец",
                          female: "Самка",
                        } as Record<string, string>
                      )[range.sex]
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Любой</SelectItem>
                  <SelectItem value="male">Самец</SelectItem>
                  <SelectItem value="female">Самка</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            {[
              ["referenceLow", "Норма от"],
              ["referenceHigh", "Норма до"],
              ["criticalLow", "Критически ниже"],
              ["criticalHigh", "Критически выше"],
              ["minAgeDays", "Возраст от, дней"],
              ["maxAgeDays", "Возраст до, дней"],
            ].map(([key, label]) => (
              <Field key={key} label={label}>
                <Input
                  type="number"
                  value={range[key as keyof typeof range]}
                  onChange={(e) =>
                    setRange({ ...range, [key]: e.target.value })
                  }
                />
              </Field>
            ))}
            <Field label="Нормальное текстовое значение">
              <Input
                value={range.qualitativeNormal}
                onChange={(e) =>
                  setRange({ ...range, qualitativeNormal: e.target.value })
                }
              />
            </Field>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Закрыть
          </Button>
          <Button
            disabled={
              busy ||
              (mode === "provider"
                ? !provider.code || !provider.name
                : mode === "test"
                  ? !test.code ||
                    !test.name ||
                    !test.analyteCode ||
                    !test.analyteName
                  : !range.analyteId)
            }
            onClick={submit}
          >
            Сохранить
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
