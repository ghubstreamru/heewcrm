import { useState, useEffect, useCallback } from "react";
import {
  ArrowUpCircle,
  RotateCcw,
  History,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";

interface MigrationRecord {
  version: string;
  description: string;
  status: "applied" | "failed" | "rolled_back";
  duration_ms: number | null;
  error: string | null;
  applied_at: string;
}

interface PendingMigration {
  version: string;
  description: string;
  function: string;
  downFunction?: string | null;
}

interface MigrationsResponse {
  extensionId: string;
  currentVersion: string | null;
  previousVersion: string | null;
  status: string;
  applied: MigrationRecord[];
  pending: PendingMigration[];
  availableVersions: string[];
  latestVersion: string | null;
}

interface ExtensionLifecycleCardProps {
  extensionId: string;
  extensionName: string;
  onVersionChanged?: () => void;
}

export function ExtensionLifecycleCard({
  extensionId,
  extensionName,
  onVersionChanged,
}: ExtensionLifecycleCardProps) {
  const [data, setData] = useState<MigrationsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [upgradeDialogOpen, setUpgradeDialogOpen] = useState(false);
  const [rollbackDialogOpen, setRollbackDialogOpen] = useState(false);

  const loadMigrations = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/extensions/${encodeURIComponent(extensionId)}/migrations`, {
        credentials: "same-origin",
      });
      if (!res.ok) {
        throw new Error("Не удалось загрузить данные жизненного цикла расширения");
      }
      const json = await res.json();
      setData(json);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Ошибка загрузки";
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [extensionId]);

  useEffect(() => {
    void loadMigrations();
  }, [loadMigrations]);

  const handleUpgrade = async () => {
    setActionLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/extensions/${encodeURIComponent(extensionId)}/upgrade`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ targetVersion: data?.latestVersion }),
      });
      const resData = await res.json();
      if (!res.ok) {
        throw new Error(resData.error || "Ошибка при обновлении расширения");
      }
      setUpgradeDialogOpen(false);
      await loadMigrations();
      onVersionChanged?.();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Ошибка обновления";
      setError(msg);
    } finally {
      setActionLoading(false);
    }
  };

  const handleRollback = async () => {
    if (!data?.previousVersion) return;
    setActionLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/extensions/${encodeURIComponent(extensionId)}/rollback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ targetVersion: data.previousVersion }),
      });
      const resData = await res.json();
      if (!res.ok) {
        throw new Error(resData.error || "Ошибка при откате расширения");
      }
      setRollbackDialogOpen(false);
      await loadMigrations();
      onVersionChanged?.();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Ошибка отката";
      setError(msg);
    } finally {
      setActionLoading(false);
    }
  };

  const hasUpgrade = Boolean(
    data?.latestVersion &&
    data?.currentVersion &&
    data.latestVersion !== data.currentVersion
  );

  const canRollback = Boolean(data?.previousVersion);

  return (
    <Card className="shadow-sm">
      <CardHeader className="pb-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-sm font-semibold tracking-tight text-foreground flex items-center gap-2">
              <History className="size-4 text-emerald-600" />
              Версионность и миграции данных
            </CardTitle>
            <CardDescription className="text-xs text-muted-foreground">
              Управление версиями расширения «{extensionName}», запуск миграций и безопасный откат.
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void loadMigrations()}
              disabled={loading}
              className="h-8 text-xs"
            >
              <RefreshCw className={`mr-1 size-3.5 ${loading ? "animate-spin" : ""}`} />
              Обновить
            </Button>
            {hasUpgrade && (
              <Button
                size="sm"
                onClick={() => setUpgradeDialogOpen(true)}
                className="h-8 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                <ArrowUpCircle className="mr-1.5 size-3.5" />
                Обновить до v{data?.latestVersion}
              </Button>
            )}
            {canRollback && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setRollbackDialogOpen(true)}
                className="h-8 text-xs border-amber-300 text-amber-900 hover:bg-amber-50"
              >
                <RotateCcw className="mr-1.5 size-3.5 text-amber-600" />
                Откатить до v{data?.previousVersion}
              </Button>
            )}
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-4 pt-1">
        {error && (
          <div className="rounded-md bg-destructive/10 p-3 text-xs text-destructive flex items-center gap-2">
            <AlertTriangle className="size-4 shrink-0" />
            <span>[ОШИБКА]: {error}</span>
          </div>
        )}

        {/* Текущий статус версии */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-lg border bg-muted/30 p-3">
            <span className="text-[11px] text-muted-foreground">Текущая версия</span>
            <div className="mt-1 flex items-center gap-2">
              <span className="font-mono text-sm font-semibold text-foreground">
                v{data?.currentVersion || "—"}
              </span>
              <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-medium text-emerald-800">
                [АКТИВНО]
              </span>
            </div>
          </div>

          <div className="rounded-lg border bg-muted/30 p-3">
            <span className="text-[11px] text-muted-foreground">Доступная в каталоге</span>
            <div className="mt-1 flex items-center gap-2">
              <span className="font-mono text-sm font-semibold text-foreground">
                v{data?.latestVersion || data?.currentVersion || "—"}
              </span>
              {hasUpgrade ? (
                <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-medium text-blue-800">
                  [ДОСТУПНО ОБНОВЛЕНИЕ]
                </span>
              ) : (
                <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                  [АКТУАЛЬНАЯ]
                </span>
              )}
            </div>
          </div>

          <div className="rounded-lg border bg-muted/30 p-3">
            <span className="text-[11px] text-muted-foreground">Предыдущая версия</span>
            <div className="mt-1 flex items-center gap-2">
              <span className="font-mono text-sm font-semibold text-foreground">
                {data?.previousVersion ? `v${data.previousVersion}` : "нет"}
              </span>
              {data?.previousVersion && (
                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                  [ДОСТУПЕН ОТКАТ]
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Журнал миграций */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              История миграций данных
            </h4>
            <span className="text-[11px] text-muted-foreground">
              Всего записей: {data?.applied.length || 0}
            </span>
          </div>

          {loading && !data ? (
            <div className="flex items-center justify-center py-6 text-xs text-muted-foreground">
              <Loader2 className="mr-2 size-4 animate-spin" />
              Загрузка истории...
            </div>
          ) : !data?.applied || data.applied.length === 0 ? (
            <div className="rounded-md border border-dashed py-6 text-center text-xs text-muted-foreground">
              История миграций пуста. Расширение установлено в базовой конфигурации.
            </div>
          ) : (
            <div className="overflow-hidden rounded-md border">
              <table className="w-full text-left text-xs">
                <thead className="bg-muted/50 text-[11px] uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-medium">Версия</th>
                    <th className="px-3 py-2 font-medium">Описание миграции</th>
                    <th className="px-3 py-2 font-medium">Статус</th>
                    <th className="px-3 py-2 font-medium">Время</th>
                    <th className="px-3 py-2 font-medium">Дата применения</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.applied.map((m) => {
                    const isSuccess = m.status === "applied";
                    const isRolledBack = m.status === "rolled_back";
                    return (
                      <tr key={m.version} className="hover:bg-muted/30">
                        <td className="px-3 py-2 font-mono font-medium text-foreground">
                          v{m.version}
                        </td>
                        <td className="px-3 py-2 text-muted-foreground">
                          {m.description || "—"}
                          {m.error && (
                            <div className="mt-0.5 text-[11px] text-destructive">
                              Ошибка: {m.error}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          {isSuccess ? (
                            <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 border border-emerald-200">
                              <CheckCircle2 className="size-3" />
                              [ПРИМЕНЕНО]
                            </span>
                          ) : isRolledBack ? (
                            <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-700 border border-amber-200">
                              <RotateCcw className="size-3" />
                              [ОТКАТАНО]
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded bg-destructive/10 px-2 py-0.5 text-[10px] font-medium text-destructive">
                              <AlertTriangle className="size-3" />
                              [ОШИБКА]
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px] text-muted-foreground">
                          {m.duration_ms !== null ? `${m.duration_ms} мс` : "—"}
                        </td>
                        <td className="px-3 py-2 text-muted-foreground flex items-center gap-1">
                          <Clock className="size-3 text-muted-foreground/60" />
                          {new Date(m.applied_at).toLocaleString("ru-RU")}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </CardContent>

      {/* Диалог обновления */}
      <Dialog open={upgradeDialogOpen} onOpenChange={setUpgradeDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold flex items-center gap-2">
              <ArrowUpCircle className="size-4 text-emerald-600" />
              Обновление расширения
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Вы собираетесь обновить «{extensionName}» с версии v{data?.currentVersion} до v{data?.latestVersion}.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs">
            <div className="rounded-md bg-muted/40 p-3 space-y-1">
              <span className="font-semibold text-foreground">Запланированные действия:</span>
              <ul className="list-disc list-inside text-muted-foreground space-y-0.5">
                <li>Выполнение миграций данных без блокировки CRM</li>
                <li>Автоматическое применение новых метаданных и полей</li>
                <li>Исполнение хука обновления onUpgrade</li>
                <li>Автоматический откат при обнаружении ошибок</li>
              </ul>
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setUpgradeDialogOpen(false)}
              disabled={actionLoading}
              className="text-xs"
            >
              Отмена
            </Button>
            <Button
              size="sm"
              onClick={() => void handleUpgrade()}
              disabled={actionLoading}
              className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              {actionLoading && <Loader2 className="mr-1.5 size-3.5 animate-spin" />}
              Подтвердить обновление
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Диалог отката */}
      <Dialog open={rollbackDialogOpen} onOpenChange={setRollbackDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold flex items-center gap-2 text-amber-700">
              <RotateCcw className="size-4 text-amber-600" />
              Откат версии расширения
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Вы собираетесь откатить расширение «{extensionName}» с версии v{data?.currentVersion} до v{data?.previousVersion}.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs">
            <div className="rounded-md bg-amber-50 p-3 text-amber-900 border border-amber-200">
              [ВНИМАНИЕ]: Будут вызваны процедуры отката (downFunction) для примененных миграций и восстановлен манифест целевой версии. Клинические данные не удаляются (Zero-Data-Loss).
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setRollbackDialogOpen(false)}
              disabled={actionLoading}
              className="text-xs"
            >
              Отмена
            </Button>
            <Button
              size="sm"
              onClick={() => void handleRollback()}
              disabled={actionLoading}
              className="text-xs bg-amber-600 hover:bg-amber-700 text-white"
            >
              {actionLoading && <Loader2 className="mr-1.5 size-3.5 animate-spin" />}
              Подтвердить откат
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
