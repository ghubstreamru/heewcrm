import { useState, useEffect, useCallback } from "react";
import { Package, ShieldCheck, RefreshCw, Loader2, FileCheck } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ExtensionSecretsCard } from "./extension-secrets-card";
import { ExtensionOAuthCard } from "./extension-oauth-card";
import { ExtensionLifecycleCard } from "./extension-lifecycle-card";
import { ExtensionReviewDialog } from "./extension-review-dialog";
import { ExtensionTestStandCard } from "./extension-test-stand-card";

interface InstalledExtension {
  id: string;
  extensionId: string;
  name: string;
  description: string;
  version: string;
  status: "active" | "disabled" | "updating";
  installedAt: string;
  manifest?: Record<string, unknown>;
}

export function ExtensionsSettingsTab() {
  const [extensions, setExtensions] = useState<InstalledExtension[]>([]);
  const [selectedExtId, setSelectedExtId] = useState<string | null>(null);
  const [reviewDialogOpen, setReviewDialogOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadInstalled = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/extensions/installed", {
        credentials: "same-origin",
      });
      if (!res.ok) {
        throw new Error("Не удалось загрузить список расширений");
      }
      const data = await res.json();
      const list = Array.isArray(data.installed) ? data.installed : [];
      setExtensions(list);
      if (list.length > 0 && !selectedExtId) {
        setSelectedExtId(list[0].extensionId);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Ошибка загрузки";
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [selectedExtId]);

  useEffect(() => {
    void loadInstalled();
  }, [loadInstalled]);

  const selectedExtension = extensions.find((e) => e.extensionId === selectedExtId) || extensions[0] || null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-foreground flex items-center gap-2">
            <Package className="size-5 text-emerald-600" />
            Платформа расширений и коннекторов
          </h2>
          <p className="text-xs text-muted-foreground">
            Управление установленными пакетами расширений, защищенным хранилищем секретов и авторизациями OAuth 2.0.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void loadInstalled()}
          disabled={loading}
          className="self-start sm:self-auto"
        >
          <RefreshCw className={`mr-1.5 size-3.5 ${loading ? "animate-spin" : ""}`} />
          Обновить
        </Button>
      </div>

      {error && (
        <div className="rounded-md bg-destructive/10 p-3 text-xs text-destructive">
          [ОШИБКА]: {error}
        </div>
      )}

      {loading && extensions.length === 0 ? (
        <div className="flex items-center justify-center py-12 text-xs text-muted-foreground">
          <Loader2 className="mr-2 size-5 animate-spin text-muted-foreground" />
          Загрузка каталога расширений...
        </div>
      ) : extensions.length === 0 ? (
        <Card className="shadow-sm">
          <CardContent className="py-10 text-center">
            <Package className="mx-auto size-10 text-muted-foreground/50" />
            <h3 className="mt-3 text-sm font-semibold text-foreground">Нет установленных расширений</h3>
            <p className="mt-1 text-xs text-muted-foreground">
              В клинике еще не активировано ни одно партнерское расширение платформы.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Левая колонка: список установленных расширений */}
          <div className="space-y-2 lg:col-span-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Установленные пакеты ({extensions.length})
            </h3>
            <div className="space-y-2">
              {extensions.map((ext) => {
                const isSelected = ext.extensionId === selectedExtension?.extensionId;
                return (
                  <button
                    key={ext.extensionId}
                    type="button"
                    onClick={() => setSelectedExtId(ext.extensionId)}
                    className={`w-full text-left rounded-lg border p-3 transition ${
                      isSelected
                        ? "border-emerald-500 bg-emerald-50/50 shadow-sm"
                        : "border-border bg-card hover:bg-muted/40"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-foreground">{ext.name}</span>
                      <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-medium text-emerald-800">
                        v{ext.version}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-[11px] text-muted-foreground">
                      {ext.description}
                    </p>
                    <div className="mt-2 flex items-center gap-2 text-[10px] text-muted-foreground">
                      <span className="font-mono text-[9px]">{ext.extensionId}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Правая колонка: управление секретами и OAuth для выбранного расширения */}
          {selectedExtension && (
            <div className="space-y-6 lg:col-span-8">
              <div className="rounded-lg border bg-card p-4 shadow-sm">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-semibold text-foreground">{selectedExtension.name}</h3>
                    <p className="text-xs text-muted-foreground font-mono">{selectedExtension.extensionId}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs gap-1.5"
                      onClick={() => setReviewDialogOpen(true)}
                    >
                      <FileCheck className="size-3.5 text-primary" />
                      Аудит прав и подписи
                    </Button>
                    <span className="flex items-center gap-1 rounded bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700 border border-emerald-200">
                      <ShieldCheck className="size-3.5" />
                      [АКТИВНО]
                    </span>
                  </div>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                  {selectedExtension.description}
                </p>
              </div>

              {/* Модальное окно аудита прав и подписи */}
              <ExtensionReviewDialog
                extensionId={selectedExtension.extensionId}
                open={reviewDialogOpen}
                onOpenChange={setReviewDialogOpen}
              />

              {/* Жизненный цикл, версии и миграции */}
              <ExtensionLifecycleCard
                extensionId={selectedExtension.extensionId}
                extensionName={selectedExtension.name}
                onVersionChanged={() => void loadInstalled()}
              />

              {/* Тестовый стенд и песочница разработчика */}
              <ExtensionTestStandCard
                extensionId={selectedExtension.extensionId}
                extensionName={selectedExtension.name}
                manifest={selectedExtension.manifest}
              />

              {/* Хранилище секретов */}
              <ExtensionSecretsCard
                extensionId={selectedExtension.extensionId}
                extensionName={selectedExtension.name}
              />

              {/* OAuth подключения */}
              <ExtensionOAuthCard
                extensionId={selectedExtension.extensionId}
                extensionName={selectedExtension.name}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
