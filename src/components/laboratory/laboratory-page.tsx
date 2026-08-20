import type React from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  FlaskConical,
  History,
  Loader2,
  PackageCheck,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  TestTubes,
  X,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/auth-context";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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
type AnalyteRange = {
  version: number;
  referenceLow: number | null;
  referenceHigh: number | null;
  criticalLow: number | null;
  criticalHigh: number | null;
  qualitativeNormal: string;
};
type ReportResult = {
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
};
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
  results: ReportResult[];
  acknowledgment: {
    actionCode: string;
    note: string;
    actorName: string;
    createdAt: string;
  } | null;
};
type OrderAnalyte = {
  id: string;
  code: string;
  name: string;
  valueType: string;
  unit: string;
  method: string;
  position: number;
  range: AnalyteRange | null;
};
type OrderTest = {
  id: string;
  testId: string;
  code: string;
  name: string;
  specimenType: string;
  container: string;
  turnaroundMinutes: number;
  status: string;
  kind: string;
  discipline: string;
  analytes: OrderAnalyte[];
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
const flagSummary = (results: ReportResult[]) => ({
  critical: results.filter((item) => item.flag.startsWith("critical")).length,
  abnormal: results.filter(
    (item) => !item.flag.startsWith("critical") && item.flag !== "normal",
  ).length,
});
type TimelineEntry = {
  id: string;
  at: string;
  label: string;
  detail?: string;
  actor?: string;
  note?: string;
  tone: "neutral" | "amber" | "sky" | "emerald" | "rose" | "muted";
};
const timelineTone: Record<TimelineEntry["tone"], string> = {
  neutral: "bg-muted-foreground/50",
  amber: "bg-amber-500",
  sky: "bg-sky-500",
  emerald: "bg-emerald-500",
  rose: "bg-rose-500",
  muted: "bg-muted-foreground/30",
};
const buildTimeline = (order: Order): TimelineEntry[] => {
  const entries: TimelineEntry[] = [
    { id: "created", at: order.createdAt, label: "Заявка создана", tone: "neutral" },
  ];
  for (const sample of order.samples) {
    for (const event of sample.events) {
      entries.push({
        id: event.id,
        at: event.createdAt,
        label: `${sample.barcode} · ${statusLabels[event.toStatus] || event.eventType}`,
        actor: event.actorName,
        note: event.note,
        tone:
          event.toStatus === "rejected"
            ? "rose"
            : ["collected", "received"].includes(event.toStatus)
              ? "amber"
              : event.toStatus === "sent"
                ? "sky"
                : "neutral",
      });
    }
  }
  for (const test of order.tests) {
    for (const report of test.reports) {
      const context = `${test.name} · версия ${report.version}`;
      entries.push({
        id: `report-${report.id}`,
        at: report.createdAt,
        label:
          report.version === 1
            ? `${test.name}: предварительный результат`
            : `${test.name}: исправление`,
        detail: report.correctionReason || context,
        tone: report.version === 1 ? "sky" : "amber",
      });
      if (report.verifiedAt) {
        entries.push({
          id: `verify-${report.id}`,
          at: report.verifiedAt,
          label: `${test.name}: результат подтверждён`,
          detail: context,
          tone: "emerald",
        });
      }
      if (report.acknowledgment) {
        entries.push({
          id: `ack-${report.id}`,
          at: report.acknowledgment.createdAt,
          label: `${test.name}: критический результат ознакомлен`,
          actor: report.acknowledgment.actorName,
          note: report.acknowledgment.note,
          tone: "rose",
        });
      }
    }
  }
  return entries.sort(
    (a, b) => new Date(a.at).getTime() - new Date(b.at).getTime(),
  );
};
const providerTypeLabels: Record<string, string> = {
  internal: "Внутренняя",
  external: "Внешняя",
  instrument: "Анализатор",
};
const speciesLabels: Record<string, string> = {
  all: "Все",
  cat: "Кошка",
  dog: "Собака",
  other: "Другой",
};
const sexLabels: Record<string, string> = {
  all: "Любой",
  male: "Самец",
  female: "Самка",
};
const pageSize = 50;
const dateTime = (value: string | null) =>
  value
    ? new Intl.DateTimeFormat("ru-RU", {
        dateStyle: "short",
        timeStyle: "short",
      }).format(new Date(value))
    : "—";
const durationText = (ms: number) => {
  const minutes = Math.max(1, Math.round(ms / 60000));
  if (minutes < 60) return `${minutes} мин`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ч${minutes % 60 ? ` ${minutes % 60} мин` : ""}`;
  return `${Math.floor(hours / 24)} дн`;
};
const dueInfo = (createdAt: string, turnaroundMinutes?: number | null) => {
  if (!turnaroundMinutes) return null;
  const dueAt = new Date(new Date(createdAt).getTime() + turnaroundMinutes * 60000);
  const overdueMs = Date.now() - dueAt.getTime();
  if (overdueMs > 0)
    return { overdue: true as const, label: `Просрочено на ${durationText(overdueMs)}` };
  return { overdue: false as const, label: `К готовности ${dateTime(dueAt.toISOString())}` };
};
const rangeText = (analyte: { valueType: string; unit: string; range: AnalyteRange | null }) => {
  const range = analyte.range;
  if (!range) return "Диапазон не задан";
  if (analyte.valueType === "number") {
    const parts: string[] = [];
    if (range.referenceLow !== null || range.referenceHigh !== null)
      parts.push(`норма ${range.referenceLow ?? "—"}–${range.referenceHigh ?? "—"}`);
    if (range.criticalLow !== null || range.criticalHigh !== null)
      parts.push(`крит. < ${range.criticalLow ?? "—"} / > ${range.criticalHigh ?? "—"}`);
    return parts.join(" · ") || "Диапазон не задан";
  }
  return range.qualitativeNormal ? `норма: «${range.qualitativeNormal}»` : "Норма не задана";
};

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
type LabelData = {
  barcode: string;
  petName: string;
  specimenType: string;
  container: string;
  collectedAt: string | null;
};
function printLabel(data: LabelData, context: { clientName?: string; volume?: string }) {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.position = "fixed";
  frame.style.right = "0";
  frame.style.bottom = "0";
  frame.style.width = "0";
  frame.style.height = "0";
  frame.style.border = "0";
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  if (!doc) {
    frame.remove();
    return;
  }
  doc.open();
  doc.write(`<!doctype html><html><head><meta charset="utf-8"><style>
    @page { size: 50mm auto; margin: 0 }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif; width: 50mm; box-sizing: border-box; margin: 0; padding: 2mm; color: #16181d; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .bar { height: 2px; background: #18181b; margin-bottom: 2mm; }
    .pet { font-size: 13px; font-weight: 700; margin: 0 0 1.5mm; }
    .meta { font-size: 9.5px; color: #6b7280; margin: 0 0 1mm; }
    .meta strong { color: #16181d; font-weight: 600; }
    .bc-wrap { margin-top: 2mm; border-top: 1px dashed #16181d; padding-top: 1.5mm; }
    .bc { font-family: "Courier New", monospace; font-size: 12px; font-weight: 700; letter-spacing: 0.5px; word-break: break-all; margin: 0; }
  </style></head><body>
    <div class="bar"></div>
    <p class="pet">${data.petName}</p>
    <p class="meta"><strong>${data.specimenType}</strong> · ${data.container}${context.volume ? ` · ${context.volume}` : ""}</p>
    ${context.clientName ? `<p class="meta">${context.clientName}</p>` : ""}
    ${data.collectedAt ? `<p class="meta">${dateTime(data.collectedAt)}</p>` : ""}
    <div class="bc-wrap"><p class="bc">${data.barcode}</p></div>
  </body></html>`);
  doc.close();
  window.setTimeout(() => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    window.setTimeout(() => frame.remove(), 1500);
  }, 250);
}

export function LaboratoryPage({
  navigate,
  orderId,
}: {
  navigate: (path: string) => void;
  orderId?: string | null;
}) {
  const { user } = useAuth();
  const [orders, setOrders] = useState<Order[]>([]),
    [catalog, setCatalog] = useState<Catalog | null>(null),
    [selectedId, setSelectedId] = useState<string | null>(null),
    [extraOrder, setExtraOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [scope, setScope] = useState("active"),
    [query, setQuery] = useState(""),
    [providerFilter, setProviderFilter] = useState("all"),
    [from, setFrom] = useState(""),
    [to, setTo] = useState(""),
    [page, setPage] = useState(1),
    [total, setTotal] = useState(0),
    [criticalTotal, setCriticalTotal] = useState(0),
    [catalogOpen, setCatalogOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false),
    [mobileDetailOpen, setMobileDetailOpen] = useState(false);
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
    [resultFile, setResultFile] = useState<File | null>(null),
    [correctionTarget, setCorrectionTarget] = useState<Report | null>(null),
    [correctionReason, setCorrectionReason] = useState("");
  const [ackTarget, setAckTarget] = useState<Report | null>(null),
    [ackAction, setAckAction] = useState("contacted_owner"),
    [ackNote, setAckNote] = useState("");
  const [reasonAction, setReasonAction] = useState<
    { kind: "reject"; sample: Sample } | { kind: "cancel" } | null
  >(null),
    [reason, setReason] = useState("");
  const [labelTarget, setLabelTarget] = useState<Sample | null>(null),
    [labelReason, setLabelReason] = useState("");
  const can = (permission: string) =>
    Boolean(user?.permissions.includes(permission));
  const filtersActive =
    Boolean(query.trim()) || providerFilter !== "all" || Boolean(from) || Boolean(to);
  const activeFilterCount =
    (providerFilter !== "all" ? 1 : 0) + (from ? 1 : 0) + (to ? 1 : 0);
  const load = useCallback(async () => {
    try {
      setError("");
      const params = new URLSearchParams({ scope, limit: String(pageSize), offset: String((page - 1) * pageSize) });
      if (query.trim()) params.set("query", query.trim());
      if (providerFilter !== "all") params.set("providerId", providerFilter);
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      const [queue, nextCatalog, critical] = await Promise.all([
        request<{ items: Order[]; total: number }>(`/api/laboratory/orders?${params}`),
        request<Catalog>("/api/laboratory/catalog"),
        scope === "critical"
          ? Promise.resolve({ total: 0 })
          : request<{ total: number }>("/api/laboratory/orders?scope=critical&limit=1"),
      ]);
      setOrders(queue.items);
      setTotal(queue.total);
      setCatalog(nextCatalog);
      setCriticalTotal(Number(critical.total) || 0);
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
  }, [scope, query, providerFilter, from, to, page]);
  useEffect(() => {
    const timer = setTimeout(load, 250);
    return () => clearTimeout(timer);
  }, [load]);
  useEffect(() => {
    if (orderId) {
      setSelectedId(orderId);
      setMobileDetailOpen(true);
    }
  }, [orderId]);
  useEffect(() => {
    if (!orderId) {
      setExtraOrder(null);
      return;
    }
    if (orders.some((item) => item.id === orderId)) {
      setExtraOrder(null);
      return;
    }
    if (extraOrder?.id === orderId) return;
    void request<Order>(`/api/laboratory/orders/${orderId}`)
      .then(setExtraOrder)
      .catch(() => setExtraOrder(null));
  }, [orderId, orders, extraOrder]);
  const selected =
    orders.find((item) => item.id === selectedId) ||
    (extraOrder && extraOrder.id === selectedId ? extraOrder : null);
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
  const openOrder = (id: string) => {
    setSelectedId(id);
    setMobileDetailOpen(true);
    navigate(`/laboratory/${id}`);
  };
  const closeDetail = () => {
    setSelectedId(null);
    setMobileDetailOpen(false);
    navigate("/laboratory");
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
    setResultTarget(test);
    setCorrectionTarget(null);
    setCorrectionReason("");
    setResultValues(
      Object.fromEntries(
        (test.analytes || []).map((item) => [
          item.id,
          { value: "", flag: "normal" as ResultFlag },
        ]),
      ),
    );
    setConclusion("");
    setResultFile(null);
  };
  const openCorrection = (test: OrderTest, report: Report) => {
    setResultTarget(test);
    setCorrectionTarget(report);
    setCorrectionReason("");
    setResultValues(
      Object.fromEntries(
        (test.analytes || []).map((item) => {
          const previous = report.results.find((result) => result.code === item.code);
          return [
            item.id,
            {
              value:
                previous == null
                  ? ""
                  : previous.numericValue != null
                    ? String(previous.numericValue)
                    : previous.textValue,
              flag: (previous?.flag as ResultFlag) || ("normal" as ResultFlag),
            },
          ];
        }),
      ),
    );
    setConclusion(report.conclusion || "");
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
      if (correctionTarget) {
        await request(
          `/api/laboratory/reports/${correctionTarget.id}/corrections`,
          json("POST", {
            correctionReason: correctionReason.trim(),
            results,
            conclusion,
            attachment: await attachmentPayload(resultFile),
          }),
        );
        setResultTarget(null);
        setCorrectionTarget(null);
        toast.success("Исправленная версия сохранена и ожидает подтверждения");
        return;
      }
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
  const printSampleLabel = (sample: Sample, reason = "") => {
    void (async () => {
      try {
        const data = await request<LabelData>(
          `/api/laboratory/samples/${sample.id}/label`,
          json("POST", { reason }),
        );
        printLabel(data, { clientName: selected?.clientName, volume: sample.volume });
        setLabelTarget(null);
        setLabelReason("");
        toast.success("Этикетка отправлена на печать");
      } catch (e) {
        if (
          e instanceof Error &&
          e.message.toLowerCase().includes("повторную печать")
        ) {
          setLabelTarget(sample);
          setLabelReason("");
          return;
        }
        toast.error(e instanceof Error ? e.message : "Не удалось напечатать этикетку");
      }
    })();
  };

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
        {can("laboratory.catalog.manage") && (
          <Button variant="outline" onClick={() => setCatalogOpen(true)}>
            <Plus />
            Справочник
          </Button>
        )}
      </div>
      <div className="space-y-2 rounded-xl border bg-card p-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <div className="no-scrollbar flex max-w-full overflow-x-auto rounded-lg bg-muted p-1">
            <ScopeButton
              active={scope === "active"}
              onClick={() => { setScope("active"); setPage(1); }}
            >
              В работе
            </ScopeButton>
            <ScopeButton
              active={scope === "ready"}
              onClick={() => { setScope("ready"); setPage(1); }}
            >
              Готовые
            </ScopeButton>
            <ScopeButton
              active={scope === "critical"}
              onClick={() => { setScope("critical"); setPage(1); }}
            >
              Критические{criticalTotal > 0 ? ` · ${criticalTotal}` : ""}
            </ScopeButton>
            <ScopeButton
              active={scope === "all"}
              onClick={() => { setScope("all"); setPage(1); }}
            >
              Все
            </ScopeButton>
          </div>
          <div className="relative min-w-52 flex-1">
            <Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" />
            <Input
              className="pl-9"
              value={query}
              onChange={(e) => { setQuery(e.target.value); setPage(1); }}
              placeholder="Штрих-код, питомец, клиент, исследование"
            />
          </div>
          <Button
            variant={filtersOpen || activeFilterCount ? "secondary" : "outline"}
            onClick={() => setFiltersOpen((value) => !value)}
          >
            <SlidersHorizontal />
            Фильтры{activeFilterCount ? <span className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-semibold text-primary-foreground">{activeFilterCount}</span> : null}
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => void load()}
            aria-label="Обновить"
            title="Обновить"
          >
            <RefreshCw />
          </Button>
        </div>
        {filtersOpen && (
          <div className="flex flex-wrap items-center gap-2 border-t pt-3">
            <Select
              value={providerFilter}
              onValueChange={(value) => { if (value) { setProviderFilter(value); setPage(1); } }}
            >
              <SelectTrigger className="w-52">
                <SelectValue>
                  {providerFilter === "all"
                    ? "Все лаборатории"
                    : catalog?.providers.find((item) => item.id === providerFilter)?.name || "Все лаборатории"}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Все лаборатории</SelectItem>
                {catalog?.providers
                  .filter((item) => item.status === "active")
                  .map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.name}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
            <Input
              type="date"
              className="w-40"
              value={from}
              max={to || undefined}
              onChange={(e) => { setFrom(e.target.value); setPage(1); }}
              aria-label="Заявки с даты"
              title="Заявки с даты"
            />
            <Input
              type="date"
              className="w-40"
              value={to}
              min={from || undefined}
              onChange={(e) => { setTo(e.target.value); setPage(1); }}
              aria-label="Заявки по дату"
              title="Заявки по дату"
            />
            {filtersActive && (
              <Button
                variant="ghost"
                onClick={() => { setQuery(""); setProviderFilter("all"); setFrom(""); setTo(""); setPage(1); }}
              >
                <X />
                Сбросить
              </Button>
            )}
          </div>
        )}
      </div>
      {total === 0 ? (
        <Card>
          <CardContent className="flex min-h-60 flex-col items-center justify-center text-center">
            <TestTubes className="mb-3 size-9 text-muted-foreground" />
            <p className="font-medium">
              {filtersActive
                ? "По заданным фильтрам заявок нет"
                : !catalog?.tests.length
                  ? "Лабораторных заявок пока нет"
                  : scope === "active"
                    ? "Активных заявок нет"
                    : "Лабораторных заявок пока нет"}
            </p>
            <p className="mt-1 max-w-md text-sm text-muted-foreground">
              {filtersActive
                ? "Попробуйте изменить условия поиска или сбросить фильтры."
                : "Врач назначает исследование внутри активного клинического эпизода. После этого заявка появится в рабочей очереди."}
            </p>
            {filtersActive ? (
              <Button
                variant="outline"
                size="sm"
                className="mt-4"
                onClick={() => { setQuery(""); setProviderFilter("all"); setFrom(""); setTo(""); setPage(1); }}
              >
                Сбросить фильтры
              </Button>
            ) : (
              !catalog?.tests.length &&
              can("laboratory.catalog.manage") && (
                <Button className="mt-4" onClick={() => setCatalogOpen(true)}>
                  Создать первое исследование
                </Button>
              )
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
          <div className="min-w-0">
            <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
              <div className="flex items-center justify-between border-b px-4 py-2.5">
                <h2 className="text-sm font-semibold">Очередь</h2>
                <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                  {total}
                </span>
              </div>
              <div className="divide-y">
                {orders.map((item) => (
                  <QueueRow
                    key={item.id}
                    item={item}
                    selected={selectedId === item.id}
                    onOpen={openOrder}
                  />
                ))}
                {!orders.length && (
                  <p className="bg-muted/30 p-4 text-sm text-muted-foreground">
                    В этой очереди нет заявок.
                  </p>
                )}
              </div>
              {total > pageSize && (
                <div className="flex items-center justify-between border-t px-4 py-2.5">
                  <p className="text-xs text-muted-foreground">
                    Показано {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} из {total}
                  </p>
                  <div className="flex gap-2">
                    <Button variant="outline" size="sm" disabled={page === 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>
                      <ChevronLeft />Назад
                    </Button>
                    <Button variant="outline" size="sm" disabled={page * pageSize >= total} onClick={() => setPage((value) => value + 1)}>
                      Дальше<ChevronRight />
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>
          {selected && (
            <div
              className={cn(
                "fixed inset-0 z-50 overflow-y-auto bg-background p-4 shadow-2xl xl:sticky xl:top-4 xl:z-0 xl:max-h-[calc(100vh-2rem)] xl:rounded-xl xl:border xl:p-5 xl:shadow-sm",
                !mobileDetailOpen && "hidden xl:block",
              )}
              aria-label="Карточка заявки"
            >
              <OrderDetail
                order={selected}
                can={can}
                busy={busy}
                navigate={navigate}
                onClose={closeDetail}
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
                onCorrection={openCorrection}
                onVerify={verify}
                onAck={setAckTarget}
                onLabel={printSampleLabel}
              />
            </div>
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
          if (!open) {
            setResultTarget(null);
            setCorrectionTarget(null);
          }
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>
              {correctionTarget
                ? `Исправление: ${resultTarget?.name} (версия ${correctionTarget.version})`
                : `Результат: ${resultTarget?.name}`}
            </DialogTitle>
            <DialogDescription>
              {correctionTarget
                ? "Предыдущая версия останется в истории с пометкой «Заменён»; новая версия потребует подтверждения."
                : "Значения сохранятся как предварительная версия; лабораторное подтверждение выполняется отдельно."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {(resultTarget?.analytes || []).map((analyte) => (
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
                  <p className="mt-1 text-xs text-muted-foreground">{rangeText(analyte)}</p>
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
                    Флаг рассчитается по диапазону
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
          {correctionTarget && (
            <Field label="Причина исправления">
              <Textarea
                value={correctionReason}
                onChange={(e) => setCorrectionReason(e.target.value)}
                rows={2}
                placeholder="Например, ошибка переноса с анализатора"
              />
            </Field>
          )}
          <Field label="PDF или изображение (необязательно)">
            <Input
              type="file"
              accept="application/pdf,image/png,image/jpeg"
              onChange={(e) => setResultFile(e.target.files?.[0] || null)}
            />
          </Field>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setResultTarget(null);
                setCorrectionTarget(null);
              }}
            >
              Отмена
            </Button>
            <Button
              disabled={
                busy ||
                !Object.values(resultValues).some((item) => item.value.trim()) ||
                (Boolean(correctionTarget) && !correctionReason.trim())
              }
              onClick={saveResult}
            >
              {correctionTarget
                ? "Сохранить исправленную версию"
                : "Сохранить предварительный результат"}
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
      <Dialog
        open={Boolean(labelTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setLabelTarget(null);
            setLabelReason("");
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Повторная печать этикетки</DialogTitle>
            <DialogDescription>
              Этикетка пробы {labelTarget?.barcode} уже печаталась. Причина
              повторной печати сохранится в истории передачи образца.
            </DialogDescription>
          </DialogHeader>
          <Field label="Причина повторной печати">
            <Textarea
              autoFocus
              rows={3}
              value={labelReason}
              onChange={(e) => setLabelReason(e.target.value)}
              placeholder="Например, этикетка повреждена"
            />
          </Field>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setLabelTarget(null);
                setLabelReason("");
              }}
            >
              Отмена
            </Button>
            <Button
              disabled={busy || !labelReason.trim()}
              onClick={() => labelTarget && printSampleLabel(labelTarget, labelReason.trim())}
            >
              <Printer />
              Напечатать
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
        reload={load}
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
function FlagBadge({ flag }: { flag: ResultFlag }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-xs font-medium",
        flag.startsWith("critical")
          ? "bg-rose-50 text-rose-700"
          : flag === "normal"
            ? "bg-emerald-50 text-emerald-700"
            : "bg-amber-50 text-amber-700",
      )}
    >
      {flagLabels[flag]}
    </span>
  );
}

const statusTone: Record<string, string> = {
  ordered: "bg-slate-100 text-slate-700",
  planned: "bg-slate-100 text-slate-700",
  collected: "bg-amber-50 text-amber-700",
  sent: "bg-amber-50 text-amber-700",
  received: "bg-amber-50 text-amber-700",
  in_progress: "bg-sky-50 text-sky-700",
  preliminary: "bg-sky-50 text-sky-700",
  ready: "bg-emerald-50 text-emerald-700",
  confirmed: "bg-emerald-50 text-emerald-700",
  final: "bg-emerald-50 text-emerald-700",
  cancelled: "bg-muted text-muted-foreground",
  rejected: "bg-muted text-muted-foreground",
  superseded: "bg-muted text-muted-foreground",
};
function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-xs font-medium",
        statusTone[status] || "bg-muted text-muted-foreground",
      )}
    >
      {statusLabels[status] || status}
    </span>
  );
}

function ScopeButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      className={cn(
        "whitespace-nowrap rounded-md px-3 py-1.5 text-sm",
        active
          ? "bg-background font-medium shadow-sm"
          : "text-muted-foreground hover:text-foreground",
      )}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function QueueRow({
  item,
  selected,
  onOpen,
}: {
  item: Order;
  selected: boolean;
  onOpen: (id: string) => void;
}) {
  const due = dueInfo(
    item.createdAt,
    item.tests.reduce(
      (max, test) => Math.max(max, test.turnaroundMinutes || 0),
      0,
    ) || null,
  );
  const showDue =
    due && !["confirmed", "cancelled", "ready"].includes(item.displayStatus);
  return (
    <div
      className={cn(
        "group relative px-4 py-3.5 transition-colors hover:bg-muted/35",
        selected && "bg-primary/5",
        item.criticalPending &&
          "before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-rose-500",
      )}
    >
      <button
        className="flex w-full min-w-0 items-start justify-between gap-3 text-left"
        onClick={() => onOpen(item.id)}
      >
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-2">
            {item.priority === "urgent" && (
              <span
                className="size-2 shrink-0 rounded-full bg-rose-500"
                title="Срочный заказ"
              />
            )}
            <span className="truncate font-medium group-hover:text-primary">
              {item.petName}
            </span>
          </div>
          <p className="mt-1 line-clamp-1 text-xs text-muted-foreground">
            {item.tests.map((test) => test.name).join(", ")}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
            <span>{dateTime(item.createdAt)}</span>
            {showDue && (
              <span
                className={cn(
                  "flex items-center gap-1",
                  due.overdue && "font-semibold text-red-700",
                )}
              >
                <Clock className="size-3" />
                {due.label}
              </span>
            )}
          </div>
          {item.criticalPending && (
            <p className="mt-1 flex items-center gap-1 text-xs font-semibold text-red-700">
              <ShieldAlert className="size-3.5" />
              Требуется действие врача
            </p>
          )}
        </div>
        <span className="shrink-0 pt-0.5">
          <StatusBadge status={item.displayStatus} />
        </span>
      </button>
    </div>
  );
}

function ReportDiff({ reports, report }: { reports: Report[]; report: Report }) {
  const index = reports.findIndex((item) => item.id === report.id);
  const previous = index > 0 ? reports[index - 1] : null;
  const diff = useMemo(() => {
    if (!previous) return null;
    const byCode = new Map(previous.results.map((item) => [item.code, item]));
    const notes: Array<{ kind: "added" | "removed" | "changed"; text: string }> = [];
    const valueText = (result?: ReportResult) =>
      result ? `${result.numericValue ?? result.textValue}${result.unit ? ` ${result.unit}` : ""}` : "—";
    const currentByCode = new Map(report.results.map((item) => [item.code, item]));
    for (const result of report.results) {
      const before = byCode.get(result.code);
      if (!before) {
        notes.push({ kind: "added", text: `Добавлен показатель: ${result.name} = ${valueText(result)}` });
      } else if (String(before.numericValue ?? before.textValue) !== String(result.numericValue ?? result.textValue)) {
        notes.push({ kind: "changed", text: `${result.name}: ${valueText(before)} → ${valueText(result)}` });
      }
      if (before && before.flag !== result.flag) {
        notes.push({
          kind: "changed",
          text: `${result.name}: ${flagLabels[before.flag]} → ${flagLabels[result.flag]}`,
        });
      }
    }
    for (const [code, result] of byCode) {
      if (!currentByCode.has(code))
        notes.push({ kind: "removed", text: `Удалён показатель: ${result.name} = ${valueText(result)}` });
    }
    if (previous.conclusion !== report.conclusion)
      notes.push({ kind: "changed", text: "Изменено заключение" });
    if (!previous.attachment && report.attachment)
      notes.push({ kind: "added", text: `Добавлен файл: ${report.attachment.name}` });
    return notes.length ? notes : null;
  }, [previous, report]);
  if (!previous) return null;
  return (
    <details className="mt-2 text-xs">
      <summary className="cursor-pointer text-muted-foreground">
        Отличия от версии {previous.version}
      </summary>
      {diff ? (
        <div className="mt-1 space-y-1">
          {diff.map((note, i) => (
            <p
              key={i}
              className={cn(
                "rounded px-2 py-1",
                note.kind === "added"
                  ? "bg-emerald-500/5 text-emerald-700"
                  : note.kind === "removed"
                    ? "bg-destructive/5 text-destructive"
                    : "bg-muted",
              )}
            >
              {note.kind === "added" ? "+ " : note.kind === "removed" ? "− " : "• "}
              {note.text}
            </p>
          ))}
        </div>
      ) : (
        <p className="mt-1 text-muted-foreground">Содержательных отличий нет.</p>
      )}
    </details>
  );
}

function OrderDetail({
  order,
  can,
  busy,
  navigate,
  onClose,
  onCancel,
  onCollect,
  onTransition,
  onResult,
  onCorrection,
  onVerify,
  onAck,
  onLabel,
}: {
  order: Order;
  can: (permission: string) => boolean;
  busy: boolean;
  navigate: (path: string) => void;
  onClose: () => void;
  onCancel: () => void;
  onCollect: () => void;
  onTransition: (sample: Sample, status: string) => void;
  onResult: (test: OrderTest) => void;
  onCorrection: (test: OrderTest, report: Report) => void;
  onVerify: (report: Report) => void;
  onAck: (report: Report) => void;
  onLabel: (sample: Sample) => void;
}) {
  const orderDue = dueInfo(
    order.createdAt,
    order.tests.reduce((max, test) => Math.max(max, test.turnaroundMinutes || 0), 0) || null,
  );
  const timeline = useMemo(() => buildTimeline(order), [order]);
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-start justify-between gap-3 border-b pb-4">
        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <StatusBadge status={order.displayStatus} />
            {order.priority === "urgent" && (
              <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-700">
                Срочный заказ
              </span>
            )}
            {order.criticalPending && (
              <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-medium text-red-700">
                Требует действия
              </span>
            )}
          </div>
          <h2 className="text-lg font-semibold leading-snug">{order.petName}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {order.clientName} · {dateTime(order.createdAt)}
            {order.providerName ? ` · ${order.providerName}` : ""}
          </p>
          {orderDue &&
            !["confirmed", "cancelled", "ready"].includes(order.displayStatus) && (
              <p
                className={cn(
                  "mt-1 flex items-center gap-1 text-xs",
                  orderDue.overdue
                    ? "font-semibold text-red-700"
                    : "text-muted-foreground",
                )}
              >
                <Clock className="size-3" />
                {orderDue.label}
              </p>
            )}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => navigate(`/appointments/${order.appointmentId}`)}
            >
              К приёму
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => navigate(`/medical-records/${order.medicalRecordId}`)}
            >
              Медкарта
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => navigate(`/pets/${order.petId}`)}
            >
              Питомец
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
        <Button
          size="icon-sm"
          variant="ghost"
          onClick={onClose}
          aria-label="Закрыть заявку"
          className="xl:hidden"
        >
          <X />
        </Button>
      </div>
      <div className="space-y-5 py-5">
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
              variant="destructive"
              onClick={onCancel}
            >
              <XCircle />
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
            <div className="divide-y overflow-hidden rounded-lg border">
              {order.samples.map((sample) => (
                <div
                  key={sample.id}
                  className={cn(
                    "p-3",
                    sample.status === "rejected" && "bg-red-50",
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
                    <StatusBadge status={sample.status} />
                  </div>
                  {sample.rejectionReason && (
                    <p className="mt-2 text-sm text-red-700">
                      {sample.rejectionReason}
                    </p>
                  )}
                  {can("laboratory.collect") && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {sample.status !== "rejected" && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => onLabel(sample)}
                        >
                          <Printer />
                          Этикетка
                        </Button>
                      )}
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
            {order.tests.map((test) => {
              const testDue = dueInfo(order.createdAt, test.turnaroundMinutes);
              return (
                <div key={test.id} className="overflow-hidden rounded-lg border">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/30 px-3 py-2.5">
                    <div>
                      <p className="font-medium">{test.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {test.specimenType} · {test.container}
                      </p>
                      {testDue &&
                        !["confirmed", "ready", "cancelled"].includes(test.status) && (
                          <p
                            className={cn(
                              "mt-1 flex items-center gap-1 text-xs",
                              testDue.overdue
                                ? "font-semibold text-red-700"
                                : "text-muted-foreground",
                            )}
                          >
                            <Clock className="size-3" />
                            {testDue.label}
                          </p>
                        )}
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={test.status} />
                      {can("laboratory.result") &&
                        order.samples.some(
                          (item) => item.status === "received",
                        ) &&
                        !test.reports.some(
                          (item) => item.status !== "superseded",
                        ) && (
                          <Button size="sm" onClick={() => onResult(test)}>
                            Ввести результат
                          </Button>
                        )}
                    </div>
                  </div>
                  {test.reports.length ? (
                    <div className="divide-y">
                  {test.reports.map((report) => {
                    const flags = flagSummary(report.results);
                    return (
                    <div
                      key={report.id}
                      className={cn(
                        "p-3",
                        report.status === "superseded" && "opacity-60",
                        report.critical &&
                          report.status === "final" &&
                          !report.acknowledgment &&
                          "bg-red-50",
                      )}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold">
                            Версия {report.version}
                          </span>
                          <StatusBadge status={report.status} />
                          {flags.critical > 0 && (
                            <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-700">
                              {flags.critical} крит.
                            </span>
                          )}
                          {flags.abnormal > 0 && (
                            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700">
                              {flags.abnormal} откл.
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {report.attachment &&
                            report.attachment.mimeType.startsWith("image/") && (
                              <a
                                href={`/api/laboratory/reports/${report.id}/attachment`}
                                target="_blank"
                                rel="noreferrer"
                                className="block overflow-hidden rounded-md border"
                                title={report.attachment.name}
                              >
                                <img
                                  src={`/api/laboratory/reports/${report.id}/attachment`}
                                  alt={report.attachment.name}
                                  loading="lazy"
                                  className="h-16 w-24 object-cover"
                                />
                              </a>
                            )}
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
                          {report.status === "final" &&
                            can("laboratory.result") && (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busy}
                                onClick={() => onCorrection(test, report)}
                              >
                                Исправить
                              </Button>
                            )}
                        </div>
                      </div>
                      <div className="mt-2 divide-y overflow-hidden rounded-lg border">
                        {report.results.map((result) => (
                          <div
                            key={result.id}
                            className={cn(
                              "flex items-start justify-between gap-3 px-3 py-2.5",
                              result.flag.startsWith("critical")
                                ? "bg-rose-50"
                                : result.flag !== "normal"
                                  ? "bg-amber-50"
                                  : undefined,
                            )}
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-medium">
                                {result.name}
                              </p>
                              <p className="mt-0.5 text-xs text-muted-foreground">
                                {result.referenceLow !== null ||
                                result.referenceHigh !== null
                                  ? `норма ${result.referenceLow ?? "—"}–${result.referenceHigh ?? "—"}`
                                  : "Диапазон не задан"}
                              </p>
                            </div>
                            <div className="flex shrink-0 flex-col items-end gap-1">
                              <p className="text-sm font-semibold tabular-nums">
                                {result.numericValue ?? result.textValue} {result.unit}
                              </p>
                              <FlagBadge flag={result.flag} />
                            </div>
                          </div>
                        ))}
                      </div>
                      {report.conclusion && (
                        <p className="mt-2 text-sm">{report.conclusion}</p>
                      )}
                      {report.correctionReason && (
                        <p className="mt-2 text-xs text-amber-700">
                          Причина исправления: {report.correctionReason}
                        </p>
                      )}
                      <ReportDiff reports={test.reports} report={report} />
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
                      );
                    })}
                    </div>
                  ) : (
                    <p className="bg-muted/30 p-3 text-sm text-muted-foreground">
                      Результатов ещё нет.
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </section>
        <section>
          <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
            <History className="size-4" />
            Хронология · {timeline.length}
          </h3>
          <div className="mt-3 border-l pl-4">
            {timeline.map((entry) => (
              <div key={entry.id} className="relative pb-5 last:pb-0">
                <span
                  className={cn(
                    "absolute -left-[21px] top-1 size-2.5 rounded-full border-2 border-background",
                    timelineTone[entry.tone],
                  )}
                />
                <div className="flex flex-wrap justify-between gap-2 text-xs">
                  <b>{entry.label}</b>
                  <span className="text-muted-foreground">
                    {dateTime(entry.at)}
                  </span>
                </div>
                {entry.detail && (
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {entry.detail}
                  </p>
                )}
                {entry.actor && (
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {entry.actor}
                  </p>
                )}
                {entry.note && (
                  <p className="mt-1 text-sm text-muted-foreground">
                    {entry.note}
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

type AnalyteRow = {
  code: string;
  name: string;
  valueType: string;
  unit: string;
  method: string;
};
const emptyAnalyteRow = (): AnalyteRow => ({
  code: "",
  name: "",
  valueType: "number",
  unit: "",
  method: "",
});

function CatalogDialog({
  open,
  onOpenChange,
  catalog,
  busy,
  run,
  reload,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  catalog: Catalog | null;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  reload: () => Promise<void>;
}) {
  const [mode, setMode] = useState<"test" | "provider" | "range" | "manage">("manage");
  const [editTestId, setEditTestId] = useState<string | null>(null);
  const [editProviderId, setEditProviderId] = useState<string | null>(null);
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
    minimumVolume: "",
    preparation: "",
    storageInstructions: "",
    turnaroundMinutes: "1440",
    serviceId: "",
  });
  const [analyteRows, setAnalyteRows] = useState<AnalyteRow[]>([emptyAnalyteRow()]);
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
  const startCreateTest = () => {
    setEditTestId(null);
    setTest({
      code: "",
      name: "",
      kind: "test",
      discipline: "",
      specimenType: "Кровь",
      container: "Пробирка",
      minimumVolume: "",
      preparation: "",
      storageInstructions: "",
      turnaroundMinutes: "1440",
      serviceId: "",
    });
    setAnalyteRows([emptyAnalyteRow()]);
    setMode("test");
  };
  const startEditTest = (item: CatalogTest) => {
    setEditTestId(item.id);
    setTest({
      code: item.code,
      name: item.name,
      kind: item.kind,
      discipline: item.discipline,
      specimenType: item.specimenType,
      container: item.container,
      minimumVolume: item.minimumVolume,
      preparation: item.preparation,
      storageInstructions: item.storageInstructions,
      turnaroundMinutes: String(item.turnaroundMinutes),
      serviceId: item.serviceId ? String(item.serviceId) : "",
    });
    setAnalyteRows([emptyAnalyteRow()]);
    setMode("test");
  };
  const startCreateProvider = () => {
    setEditProviderId(null);
    setProvider({ code: "", name: "", providerType: "internal" });
    setMode("provider");
  };
  const startEditProvider = (item: Catalog["providers"][number]) => {
    setEditProviderId(item.id);
    setProvider({ code: item.code, name: item.name, providerType: item.providerType });
    setMode("provider");
  };
  useEffect(() => {
    if (!open || !catalog || catalog.tests.length || mode !== "manage") return;
    setEditTestId(null);
    setTest({
      code: "",
      name: "",
      kind: "test",
      discipline: "",
      specimenType: "Кровь",
      container: "Пробирка",
      minimumVolume: "",
      preparation: "",
      storageInstructions: "",
      turnaroundMinutes: "1440",
      serviceId: "",
    });
    setAnalyteRows([emptyAnalyteRow()]);
    setMode("test");
  }, [open, catalog, mode]);
  const setStatus = (kind: "test" | "provider", id: string, status: string) =>
    void run(async () => {
      await request(
        `/api/laboratory/${kind === "test" ? "tests" : "providers"}/${id}/status`,
        json("PATCH", { status }),
      );
      toast.success(status === "active" ? "Восстановлено" : "Деактивировано");
      await reload();
    });
  const submit = () =>
    void run(async () => {
      if (mode === "provider") {
        if (editProviderId) {
          await request(
            `/api/laboratory/providers/${editProviderId}`,
            json("PATCH", { name: provider.name, providerType: provider.providerType }),
          );
          toast.success("Лаборатория обновлена");
        } else {
          await request("/api/laboratory/providers", json("POST", provider));
          toast.success("Лаборатория добавлена");
        }
        setProvider({ code: "", name: "", providerType: "internal" });
      } else if (mode === "test") {
        if (editTestId) {
          await request(
            `/api/laboratory/tests/${editTestId}`,
            json("PATCH", {
              name: test.name,
              discipline: test.discipline,
              specimenType: test.specimenType,
              container: test.container,
              minimumVolume: test.minimumVolume,
              preparation: test.preparation,
              storageInstructions: test.storageInstructions,
              turnaroundMinutes: Number(test.turnaroundMinutes),
              serviceId: test.serviceId ? Number(test.serviceId) : null,
            }),
          );
          for (const row of analyteRows.filter((item) => item.code.trim() && item.name.trim())) {
            await request(`/api/laboratory/tests/${editTestId}/analytes`, json("POST", row));
          }
          toast.success("Исследование обновлено");
        } else {
          await request(
            "/api/laboratory/tests",
            json("POST", {
              ...test,
              turnaroundMinutes: Number(test.turnaroundMinutes),
              serviceId: test.serviceId ? Number(test.serviceId) : null,
              analytes: analyteRows.filter(
                (item) => item.code.trim() && item.name.trim(),
              ),
            }),
          );
          toast.success("Исследование опубликовано");
        }
        startCreateTest();
      } else if (mode === "range") {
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
      await reload();
    });
  const analytes =
    catalog?.tests.flatMap((item) =>
      item.analytes.map((analyte) => ({ ...analyte, testName: item.name })),
    ) || [];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {mode === "manage"
              ? "Справочник лаборатории"
              : mode === "test"
                ? editTestId
                  ? `Исследование: ${test.name}`
                  : "Новое исследование"
                : mode === "provider"
                  ? editProviderId
                    ? `Лаборатория: ${provider.name}`
                    : "Новая лаборатория"
                  : "Новый диапазон"}
          </DialogTitle>
          <DialogDescription>
            {mode === "manage"
              ? "Коды immutable, диапазоны публикуются новыми версиями."
              : mode === "test"
                ? "Код immutable после публикации, существующие показатели не изменяются."
                : mode === "provider"
                  ? "Внутренняя, внешняя или анализатор."
                  : "Новая версия диапазона публикуется без перезаписи истории."}
          </DialogDescription>
        </DialogHeader>
        {mode === "manage" ? (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={startCreateTest}>
              <Plus />
              Новое исследование
            </Button>
            <Button size="sm" variant="outline" onClick={startCreateProvider}>
              <Plus />
              Новая лаборатория
            </Button>
            <Button size="sm" variant="outline" onClick={() => setMode("range")}>
              <Plus />
              Новый диапазон
            </Button>
          </div>
        ) : (
          <Button
            size="sm"
            variant="ghost"
            className="w-fit -ml-2"
            onClick={() => setMode("manage")}
          >
            <ChevronLeft />
            К списку
          </Button>
        )}
        {mode === "provider" ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Код">
              <Input
                value={provider.code}
                disabled={Boolean(editProviderId)}
                onChange={(e) =>
                  setProvider({ ...provider, code: e.target.value })
                }
                placeholder="Например, internal_lab"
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
                    {providerTypeLabels[provider.providerType]}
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
                disabled={Boolean(editTestId)}
                onChange={(e) => setTest({ ...test, code: e.target.value })}
                placeholder="Например, glucose_panel"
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
            <Field label="Минимальный объём">
              <Input
                value={test.minimumVolume}
                onChange={(e) =>
                  setTest({ ...test, minimumVolume: e.target.value })
                }
                placeholder="Например, 1 мл"
              />
            </Field>
            <Field label="Подготовка">
              <Input
                value={test.preparation}
                onChange={(e) =>
                  setTest({ ...test, preparation: e.target.value })
                }
                placeholder="Например, натощак"
              />
            </Field>
            <Field label="Хранение">
              <Input
                value={test.storageInstructions}
                onChange={(e) =>
                  setTest({ ...test, storageInstructions: e.target.value })
                }
                placeholder="Например, 2–8 °C"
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
              {editTestId && (
                <div className="mb-3">
                  <p className="mb-2 text-sm font-semibold">
                    Показатели исследования
                  </p>
                  <div className="space-y-1 text-sm text-muted-foreground">
                    {catalog?.tests
                      .find((item) => item.id === editTestId)
                      ?.analytes.map((item) => (
                        <p key={item.id}>
                          {item.name} · <span className="font-mono text-xs">{item.code}</span> · {item.unit || "без единицы"}
                        </p>
                      ))}
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">
                    Существующие показатели неизменяемы — их значения уже зафиксированы в результатах.
                  </p>
                </div>
              )}
              <div className="mb-2 flex items-center justify-between">
                <p className="text-sm font-semibold">
                  {editTestId ? "Новые показатели" : "Показатели"}
                </p>
                {!editTestId && (
                  <Button size="sm" variant="outline" onClick={() => setAnalyteRows([...analyteRows, emptyAnalyteRow()])}>
                    <Plus />
                    Показатель
                  </Button>
                )}
              </div>
              <div className="space-y-2">
                {analyteRows.map((row, index) => (
                  <div key={index} className="grid gap-2 rounded-lg border p-3 sm:grid-cols-2">
                    <Field label="Код">
                      <Input
                        value={row.code}
                        onChange={(e) =>
                          setAnalyteRows(
                            analyteRows.map((item, i) =>
                              i === index ? { ...item, code: e.target.value } : item,
                            ),
                          )
                        }
                        placeholder="Например, wbc"
                      />
                    </Field>
                    <Field label="Название">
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
                      />
                    </Field>
                    <Field label="Тип значения">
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
                        <SelectTrigger className="w-full">
                          <SelectValue>
                            {
                              (
                                {
                                  number: "Число",
                                  qualitative: "Качественный",
                                  text: "Текст",
                                } as Record<string, string>
                              )[row.valueType]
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
                        value={row.unit}
                        onChange={(e) =>
                          setAnalyteRows(
                            analyteRows.map((item, i) =>
                              i === index ? { ...item, unit: e.target.value } : item,
                            ),
                          )
                        }
                        placeholder="Например, г/л"
                      />
                    </Field>
                    <Field label="Метод">
                      <Input
                        value={row.method}
                        onChange={(e) =>
                          setAnalyteRows(
                            analyteRows.map((item, i) =>
                              i === index ? { ...item, method: e.target.value } : item,
                            ),
                          )
                        }
                      />
                    </Field>
                    <div className="flex items-end justify-end">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setAnalyteRows(analyteRows.filter((_, i) => i !== index))
                        }
                      >
                        <X />
                        Убрать
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
              {editTestId && (
                <Button
                  size="sm"
                  variant="outline"
                  className="mt-2"
                  onClick={() => setAnalyteRows([...analyteRows, emptyAnalyteRow()])}
                >
                  <Plus />
                  Добавить показатель
                </Button>
              )}
            </div>
          </div>
        ) : mode === "range" ? (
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
                  <SelectValue>{speciesLabels[range.species]}</SelectValue>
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
                  <SelectValue>{sexLabels[range.sex]}</SelectValue>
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
        ) : (
          <div className="space-y-4">
            <div>
              <p className="mb-2 text-sm font-semibold">Исследования</p>
              <div className="space-y-2">
                {catalog?.tests.map((item) => (
                  <div
                    key={item.id}
                    className={cn(
                      "flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm",
                      item.status === "deactivated" && "opacity-60",
                    )}
                  >
                    <div>
                      <p className="font-medium">
                        {item.name}
                        {item.status === "deactivated" && (
                          <span className="ml-2 text-xs text-muted-foreground">
                            деактивировано
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        <span className="font-mono">{item.code}</span> ·{" "}
                        {item.kind === "panel" ? "панель" : "исследование"} ·
                        показателей: {item.analytes.length} · срок{" "}
                        {Math.round(item.turnaroundMinutes / 60)} ч
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Button size="sm" variant="outline" onClick={() => startEditTest(item)}>
                        <Pencil />
                        Править
                      </Button>
                      <Button
                        size="sm"
                        variant={item.status === "active" ? "ghost" : "outline"}
                        className={item.status === "active" ? "text-destructive" : ""}
                        disabled={busy}
                        onClick={() =>
                          setStatus(
                            "test",
                            item.id,
                            item.status === "active" ? "deactivated" : "active",
                          )
                        }
                      >
                        {item.status === "active" ? "Деактивировать" : "Восстановить"}
                      </Button>
                    </div>
                  </div>
                ))}
                {!catalog?.tests.length && (
                  <p className="rounded-lg bg-muted/30 p-3 text-sm text-muted-foreground">
                    Исследования ещё не созданы.
                  </p>
                )}
              </div>
            </div>
            <div>
              <p className="mb-2 text-sm font-semibold">Лаборатории</p>
              <div className="space-y-2">
                {catalog?.providers.map((item) => (
                  <div
                    key={item.id}
                    className={cn(
                      "flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm",
                      item.status === "deactivated" && "opacity-60",
                    )}
                  >
                    <div>
                      <p className="font-medium">
                        {item.name}
                        {item.status === "deactivated" && (
                          <span className="ml-2 text-xs text-muted-foreground">
                            деактивирована
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        <span className="font-mono">{item.code}</span> ·{" "}
                        {providerTypeLabels[item.providerType]}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Button size="sm" variant="outline" onClick={() => startEditProvider(item)}>
                        <Pencil />
                        Править
                      </Button>
                      <Button
                        size="sm"
                        variant={item.status === "active" ? "ghost" : "outline"}
                        className={item.status === "active" ? "text-destructive" : ""}
                        disabled={busy}
                        onClick={() =>
                          setStatus(
                            "provider",
                            item.id,
                            item.status === "active" ? "deactivated" : "active",
                          )
                        }
                      >
                        {item.status === "active" ? "Деактивировать" : "Восстановить"}
                      </Button>
                    </div>
                  </div>
                ))}
                {!catalog?.providers.length && (
                  <p className="rounded-lg bg-muted/30 p-3 text-sm text-muted-foreground">
                    Лаборатории ещё не созданы.
                  </p>
                )}
              </div>
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Закрыть
          </Button>
          {mode !== "manage" && (
            <Button
              disabled={
                busy ||
                (mode === "provider"
                  ? editProviderId
                    ? !provider.name
                    : !provider.code || !provider.name
                  : mode === "test"
                    ? editTestId
                      ? !test.name
                      : !test.code ||
                        !test.name ||
                        !analyteRows.some((item) => item.code.trim() && item.name.trim())
                    : !range.analyteId)
              }
              onClick={submit}
            >
              Сохранить
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
