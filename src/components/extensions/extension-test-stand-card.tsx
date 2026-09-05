import { useState } from "react";
import {
  Terminal,
  Play,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Loader2,
  Clock,
  Layers,
  Code2,
  Database,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

interface TestStage {
  id: string;
  name: string;
  status: "passed" | "warning" | "failed";
  durationMs: number;
  details: Record<string, unknown>;
  error: string | null;
}

interface SimulationSummary {
  totalStages: number;
  passed: number;
  warnings: number;
  failed: number;
}

interface SimulationResult {
  success: boolean;
  durationMs: number;
  summary: SimulationSummary;
  recommendation: string;
  stages: TestStage[];
}

interface FunctionInvokeResult {
  status: "success" | "failed" | "timed_out";
  result: unknown;
  error: string | null;
  durationMs: number;
  totalDurationMs: number;
  logs: Array<{ level: string; message: string; timestamp: string }>;
  storage: Record<string, unknown>;
}

interface ExtensionTestStandCardProps {
  extensionId: string;
  extensionName: string;
  manifest?: Record<string, unknown>;
}

export function ExtensionTestStandCard({
  extensionId,
  extensionName,
  manifest,
}: ExtensionTestStandCardProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<"simulation" | "invoker">("simulation");

  // Состояния симуляции
  const [simulating, setSimulating] = useState(false);
  const [simulationResult, setSimulationResult] = useState<SimulationResult | null>(null);
  const [expandedStages, setExpandedStages] = useState<Record<string, boolean>>({});
  const [simError, setSimError] = useState<string | null>(null);

  // Состояния интерактивного вызова
  const [selectedFunc, setSelectedFunc] = useState<string>("");
  const [payloadText, setPayloadText] = useState('{\n  "test": true\n}');
  const [invoking, setInvoking] = useState(false);
  const [invokeResult, setInvokeResult] = useState<FunctionInvokeResult | null>(null);
  const [invokeError, setInvokeError] = useState<string | null>(null);

  const serverFunctions = Array.isArray(
    (manifest?.declarations as Record<string, unknown>)?.serverFunctions
  )
    ? ((manifest?.declarations as Record<string, unknown>)?.serverFunctions as Array<{
        name: string;
        trigger?: string;
      }>)
    : [];

  const toggleStage = (stageId: string) => {
    setExpandedStages((prev) => ({ ...prev, [stageId]: !prev[stageId] }));
  };

  const runSimulation = async () => {
    setSimulating(true);
    setSimError(null);
    try {
      // Если у нас нет полного манифеста в пропсах, запрашиваем его из API
      let targetManifest = manifest;
      if (!targetManifest) {
        const revRes = await fetch(`/api/extensions/${extensionId}/review-permissions`, {
          credentials: "same-origin",
        });
        if (revRes.ok) {
          const revData = await revRes.json();
          targetManifest = revData.manifest;
        }
      }

      const res = await fetch("/api/admin/extensions/test-stand/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ manifest: targetManifest }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || "Ошибка запуска симуляции в песочнице");
      }

      const data: SimulationResult = await res.json();
      setSimulationResult(data);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Неизвестная ошибка";
      setSimError(msg);
    } finally {
      setSimulating(false);
    }
  };

  const invokeFunction = async () => {
    if (!selectedFunc) return;
    setInvoking(true);
    setInvokeError(null);
    setInvokeResult(null);

    try {
      let parsedPayload: unknown = null;
      try {
        parsedPayload = JSON.parse(payloadText);
      } catch {
        throw new Error("Некорректный JSON в поле входных данных payload");
      }

      const res = await fetch("/api/admin/extensions/test-stand/invoke", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          manifest,
          functionName: selectedFunc,
          payload: parsedPayload,
          trigger: { type: "test_stand" },
        }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || "Ошибка выполнения функции");
      }

      const data: FunctionInvokeResult = await res.json();
      setInvokeResult(data);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Ошибка вызова";
      setInvokeError(msg);
    } finally {
      setInvoking(false);
    }
  };

  return (
    <Card className="shadow-sm border-border">
      <CardHeader className="py-3 px-4 bg-muted/20 cursor-pointer" onClick={() => setIsOpen(!isOpen)}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Terminal className="size-4 text-emerald-600" />
            <CardTitle className="text-sm font-semibold">
              Тестовый стенд и песочница разработчика: {extensionName}
            </CardTitle>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-mono text-muted-foreground uppercase">
              [DEVELOPER_SANDBOX]
            </span>
            {isOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
          </div>
        </div>
      </CardHeader>

      {isOpen && (
        <CardContent className="p-4 space-y-4">
          <div className="flex items-center justify-between border-b pb-2">
            <div className="flex gap-2">
              <Button
                variant={activeTab === "simulation" ? "default" : "outline"}
                size="sm"
                className="h-7 text-xs"
                onClick={() => setActiveTab("simulation")}
              >
                <Layers className="mr-1.5 size-3.5" />
                Симуляция песочницы (8 этапов)
              </Button>
              <Button
                variant={activeTab === "invoker" ? "default" : "outline"}
                size="sm"
                className="h-7 text-xs"
                onClick={() => setActiveTab("invoker")}
              >
                <Code2 className="mr-1.5 size-3.5" />
                Интерактивный вызов функций
              </Button>
            </div>
            <span className="text-[11px] font-mono text-muted-foreground">ID: {extensionId}</span>
          </div>

          {/* ВКЛАДКА 1: Комплексная симуляция */}
          {activeTab === "simulation" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <p className="text-xs text-muted-foreground">
                  Автоматическая проверка манифеста, прав, подписи, деклараций, хуков установки/деинсталляции и миграций в изолированной песочнице.
                </p>
                <Button
                  size="sm"
                  onClick={() => void runSimulation()}
                  disabled={simulating}
                  className="h-8 text-xs gap-1.5"
                >
                  {simulating ? (
                    <>
                      <Loader2 className="size-3.5 animate-spin" />
                      Тестирование...
                    </>
                  ) : (
                    <>
                      <Play className="size-3.5" />
                      Запустить тест в песочнице
                    </>
                  )}
                </Button>
              </div>

              {simError && (
                <div className="rounded border border-destructive/20 bg-destructive/10 p-3 text-xs text-destructive">
                  [ОШИБКА]: {simError}
                </div>
              )}

              {simulationResult && (
                <div className="space-y-3 rounded-lg border bg-card p-3 text-xs">
                  <div className="flex items-center justify-between border-b pb-2">
                    <div className="flex items-center gap-2">
                      {simulationResult.success ? (
                        <span className="flex items-center gap-1 font-semibold text-emerald-700">
                          <CheckCircle2 className="size-4" />
                          [УСПЕШНО]: Все этапы пройдены
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 font-semibold text-destructive">
                          <XCircle className="size-4" />
                          [ОШИБКА]: Обнаружены критические несоответствия
                        </span>
                      )}
                      <span className="text-muted-foreground">
                        ({simulationResult.summary.passed}/{simulationResult.summary.totalStages} пройдено,{" "}
                        {simulationResult.summary.warnings} предупреждений)
                      </span>
                    </div>
                    <span className="flex items-center gap-1 font-mono text-[11px] text-muted-foreground">
                      <Clock className="size-3" />
                      {simulationResult.durationMs} ms
                    </span>
                  </div>

                  <p className="text-[11px] text-muted-foreground">{simulationResult.recommendation}</p>

                  <div className="space-y-1.5 pt-1">
                    {simulationResult.stages.map((stage) => {
                      const isExpanded = Boolean(expandedStages[stage.id]);
                      return (
                        <div key={stage.id} className="rounded border bg-muted/10 p-2">
                          <div
                            className="flex cursor-pointer items-center justify-between"
                            onClick={() => toggleStage(stage.id)}
                          >
                            <div className="flex items-center gap-2">
                              {stage.status === "passed" && (
                                <CheckCircle2 className="size-3.5 text-emerald-600" />
                              )}
                              {stage.status === "warning" && (
                                <AlertTriangle className="size-3.5 text-amber-500" />
                              )}
                              {stage.status === "failed" && (
                                <XCircle className="size-3.5 text-destructive" />
                              )}
                              <span className="font-medium text-foreground">{stage.name}</span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-[10px] text-muted-foreground">
                                {stage.durationMs} ms
                              </span>
                              {isExpanded ? (
                                <ChevronDown className="size-3.5 text-muted-foreground" />
                              ) : (
                                <ChevronRight className="size-3.5 text-muted-foreground" />
                              )}
                            </div>
                          </div>

                          {isExpanded && (
                            <div className="mt-2 space-y-1 border-t pt-2 font-mono text-[11px]">
                              {stage.error && (
                                <div className="text-destructive">[ОШИБКА]: {stage.error}</div>
                              )}
                              <pre className="overflow-x-auto rounded bg-muted/40 p-2 text-[10px]">
                                {JSON.stringify(stage.details, null, 2)}
                              </pre>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ВКЛАДКА 2: Интерактивный запуск функций */}
          {activeTab === "invoker" && (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-[11px] font-medium text-muted-foreground block mb-1">
                    Серверная функция для исполнения
                  </label>
                  <select
                    className="w-full rounded border bg-background px-2.5 py-1.5 text-xs"
                    value={selectedFunc}
                    onChange={(e) => setSelectedFunc(e.target.value)}
                  >
                    <option value="">-- Выберите функцию --</option>
                    {serverFunctions.map((fn) => (
                      <option key={fn.name} value={fn.name}>
                        {fn.name} ({fn.trigger || "manual"})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-end">
                  <Button
                    size="sm"
                    onClick={() => void invokeFunction()}
                    disabled={!selectedFunc || invoking}
                    className="h-8 text-xs gap-1.5 w-full sm:w-auto"
                  >
                    {invoking ? (
                      <>
                        <Loader2 className="size-3.5 animate-spin" />
                        Исполнение...
                      </>
                    ) : (
                      <>
                        <Play className="size-3.5" />
                        Выполнить в песочнице
                      </>
                    )}
                  </Button>
                </div>
              </div>

              <div>
                <label className="text-[11px] font-medium text-muted-foreground block mb-1">
                  Входные данные (Payload JSON)
                </label>
                <textarea
                  rows={4}
                  value={payloadText}
                  onChange={(e) => setPayloadText(e.target.value)}
                  className="w-full rounded border bg-background p-2 font-mono text-xs"
                  placeholder='{"key": "value"}'
                />
              </div>

              {invokeError && (
                <div className="rounded border border-destructive/20 bg-destructive/10 p-3 text-xs text-destructive">
                  [ОШИБКА ВЫЗОВА]: {invokeError}
                </div>
              )}

              {invokeResult && (
                <div className="space-y-2 rounded border bg-card p-3 text-xs">
                  <div className="flex items-center justify-between border-b pb-1.5">
                    <span className="font-semibold text-foreground">
                      Статус: [
                      {invokeResult.status === "success"
                        ? "УСПЕШНО"
                        : invokeResult.status === "timed_out"
                        ? "ТАЙМАУТ"
                        : "ОШИБКА"}
                      ]
                    </span>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      Длительность: {invokeResult.durationMs} ms
                    </span>
                  </div>

                  <div>
                    <span className="text-[11px] font-semibold text-muted-foreground">Результат (Return Value):</span>
                    <pre className="mt-1 max-h-32 overflow-y-auto rounded bg-muted/30 p-2 font-mono text-[10px]">
                      {JSON.stringify(invokeResult.result, null, 2)}
                    </pre>
                  </div>

                  {invokeResult.logs.length > 0 && (
                    <div>
                      <span className="text-[11px] font-semibold text-muted-foreground">Журнал консоли:</span>
                      <div className="mt-1 max-h-28 overflow-y-auto rounded bg-muted/40 p-2 font-mono text-[10px] space-y-1">
                        {invokeResult.logs.map((l, i) => (
                          <div key={i} className="text-muted-foreground">
                            [{l.level.toUpperCase()}] {l.message}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div>
                    <span className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
                      <Database className="size-3" />
                      Состояние хранилища (KV Storage):
                    </span>
                    <pre className="mt-1 max-h-24 overflow-y-auto rounded bg-muted/30 p-2 font-mono text-[10px]">
                      {JSON.stringify(invokeResult.storage, null, 2)}
                    </pre>
                  </div>
                </div>
              )}
            </div>
          )}
        </CardContent>
      )}
    </Card>
  );
}
