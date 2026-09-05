import { useState, useEffect, useCallback } from "react";
import {
  ShieldCheck,
  AlertTriangle,
  FileCheck,
  KeyRound,
  Globe,
  Layers,
  Loader2,
  Lock,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

interface PermissionItem {
  code: string;
  label: string;
  risk: "high" | "medium" | "low";
  isKnown: boolean;
}

interface ReviewPermissionsData {
  extensionId: string;
  version: string;
  name: string;
  description: string;
  riskLevel: "high" | "medium" | "low";
  reviewStatus: string;
  isVerifiedPublisher: boolean;
  signature: {
    valid: boolean;
    reason?: string;
    keyId?: string;
    keyName?: string;
    canonicalDigest?: string;
    signedAt?: string;
    isOfficialRoot?: boolean;
  };
  permissions: PermissionItem[];
  highRiskItems: string[];
  declarationsSummary: {
    customObjectsCount: number;
    viewsCount: number;
    layoutsCount: number;
    serverFunctionsCount: number;
    hasHooks: boolean;
    networkAccess: string[];
  };
}

interface ExtensionReviewDialogProps {
  extensionId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ExtensionReviewDialog({
  extensionId,
  open,
  onOpenChange,
}: ExtensionReviewDialogProps) {
  const [data, setData] = useState<ReviewPermissionsData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!extensionId || !open) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/extensions/${extensionId}/review-permissions`, {
        credentials: "same-origin",
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || "Не удалось загрузить данные аудита расширения");
      }
      const json = await res.json();
      setData(json);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Ошибка загрузки аудита");
    } finally {
      setLoading(false);
    }
  }, [extensionId, open]);

  useEffect(() => {
    if (open) {
      void loadData();
    }
  }, [open, loadData]);

  const renderRiskBadge = (risk: "high" | "medium" | "low") => {
    if (risk === "high") {
      return (
        <span className="inline-flex items-center rounded border border-destructive/30 bg-destructive/10 px-2 py-0.5 text-[11px] font-medium text-destructive">
          [ВЫСОКИЙ РИСК]
        </span>
      );
    }
    if (risk === "medium") {
      return (
        <span className="inline-flex items-center rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-300">
          [СРЕДНИЙ РИСК]
        </span>
      );
    }
    return (
      <span className="inline-flex items-center rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
        [НИЗКИЙ РИСК]
      </span>
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <FileCheck className="size-5 text-primary" />
            <DialogTitle className="text-base font-semibold">
              Аудит полномочий и цифровая подпись
            </DialogTitle>
          </div>
          <DialogDescription className="text-xs text-muted-foreground">
            Проверка криптографической целостности пакета, доверия издателю и запрашиваемых CRM-прав.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center justify-center py-10 text-xs text-muted-foreground">
            <Loader2 className="mr-2 size-4 animate-spin" />
            Проверка подписи и аудит манифеста...
          </div>
        ) : error ? (
          <div className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
            [ОШИБКА]: {error}
          </div>
        ) : data ? (
          <div className="space-y-4 text-xs">
            {/* Карточка статуса и подписи */}
            <div className="rounded-lg border bg-muted/30 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="font-semibold text-foreground text-sm">{data.name}</h4>
                  <p className="font-mono text-[11px] text-muted-foreground">
                    {data.extensionId} v{data.version}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {renderRiskBadge(data.riskLevel)}
                  {data.signature?.valid ? (
                    <span className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                      <ShieldCheck className="size-3.5" />
                      [ПОДПИСАНО]
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded border border-destructive/30 bg-destructive/10 px-2 py-0.5 text-[11px] font-medium text-destructive">
                      <AlertTriangle className="size-3.5" />
                      [ПОДПИСЬ НЕ ДЕЙСТВИТЕЛЬНА]
                    </span>
                  )}
                  {data.isVerifiedPublisher && (
                    <span className="inline-flex items-center gap-1 rounded border border-sky-300 bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-800 dark:border-sky-700 dark:bg-sky-950 dark:text-sky-300">
                      <Lock className="size-3.5" />
                      [ПРОВЕРЕННЫЙ ИЗДАТЕЛЬ]
                    </span>
                  )}
                </div>
              </div>

              {/* Предупреждения высокого риска */}
              {data.highRiskItems && data.highRiskItems.length > 0 && (
                <div className="rounded border border-amber-300 bg-amber-50 p-2.5 dark:border-amber-700 dark:bg-amber-950/60">
                  <div className="flex items-center gap-1.5 text-amber-900 dark:text-amber-300 font-semibold mb-1">
                    <AlertTriangle className="size-4" />
                    <span>Факторы повышенного внимания ({data.highRiskItems.length}):</span>
                  </div>
                  <ul className="list-disc pl-5 space-y-0.5 text-amber-800 dark:text-amber-200 text-[11px]">
                    {data.highRiskItems.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {/* Сведения о цифровой подписи Ed25519 */}
            <div className="rounded-lg border bg-card p-3 space-y-2">
              <h5 className="font-semibold text-foreground flex items-center gap-1.5">
                <KeyRound className="size-4 text-emerald-600" />
                Криптографический конверт пакета
              </h5>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                <div>
                  <span className="text-muted-foreground">Алгоритм подписи: </span>
                  <span className="font-medium text-foreground">Ed25519 (RFC 8032)</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Идентификатор ключа: </span>
                  <span className="font-mono text-foreground">{data.signature?.keyId || "отсутствует"}</span>
                </div>
                <div className="sm:col-span-2">
                  <span className="text-muted-foreground">Издатель ключа: </span>
                  <span className="font-medium text-foreground">
                    {data.signature?.keyName || "Неизвестный источник"}
                  </span>
                </div>
                {data.signature?.canonicalDigest && (
                  <div className="sm:col-span-2">
                    <span className="text-muted-foreground">Контрольная сумма (SHA-256): </span>
                    <span className="font-mono text-[10px] break-all text-foreground">
                      {data.signature.canonicalDigest}
                    </span>
                  </div>
                )}
                {data.signature?.signedAt && (
                  <div>
                    <span className="text-muted-foreground">Дата подписания: </span>
                    <span className="text-foreground">
                      {new Date(data.signature.signedAt).toLocaleString("ru-RU")}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Запрашиваемые права доступа */}
            <div className="rounded-lg border bg-card p-3 space-y-2">
              <h5 className="font-semibold text-foreground flex items-center gap-1.5">
                <Layers className="size-4 text-primary" />
                Запрашиваемые права доступа ({data.permissions.length})
              </h5>
              {data.permissions.length === 0 ? (
                <p className="text-muted-foreground text-[11px]">Пакет не запрашивает системных прав CRM.</p>
              ) : (
                <div className="divide-y rounded border text-[11px]">
                  {data.permissions.map((perm) => (
                    <div
                      key={perm.code}
                      className="flex items-center justify-between p-2 hover:bg-muted/40 transition"
                    >
                      <div>
                        <span className="font-semibold text-foreground">{perm.label}</span>
                        <div className="font-mono text-[10px] text-muted-foreground">{perm.code}</div>
                      </div>
                      <div>{renderRiskBadge(perm.risk)}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Декларации расширения */}
            <div className="rounded-lg border bg-card p-3 space-y-2">
              <h5 className="font-semibold text-foreground flex items-center gap-1.5">
                <Globe className="size-4 text-sky-600" />
                Сводка деклараций манифеста
              </h5>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
                <div className="rounded bg-muted/40 p-2">
                  <span className="text-muted-foreground block">Объекты CRM:</span>
                  <span className="font-semibold text-foreground">
                    {data.declarationsSummary.customObjectsCount}
                  </span>
                </div>
                <div className="rounded bg-muted/40 p-2">
                  <span className="text-muted-foreground block">Представления:</span>
                  <span className="font-semibold text-foreground">
                    {data.declarationsSummary.viewsCount}
                  </span>
                </div>
                <div className="rounded bg-muted/40 p-2">
                  <span className="text-muted-foreground block">Макеты карточек:</span>
                  <span className="font-semibold text-foreground">
                    {data.declarationsSummary.layoutsCount}
                  </span>
                </div>
                <div className="rounded bg-muted/40 p-2">
                  <span className="text-muted-foreground block">Серверные функции:</span>
                  <span className="font-semibold text-foreground">
                    {data.declarationsSummary.serverFunctionsCount}
                  </span>
                </div>
                <div className="rounded bg-muted/40 p-2">
                  <span className="text-muted-foreground block">Хуки версий:</span>
                  <span className="font-semibold text-foreground">
                    {data.declarationsSummary.hasHooks ? "Присутствуют" : "Нет"}
                  </span>
                </div>
                <div className="rounded bg-muted/40 p-2">
                  <span className="text-muted-foreground block">Сетевой доступ:</span>
                  <span className="font-semibold text-foreground">
                    {data.declarationsSummary.networkAccess.length > 0
                      ? `${data.declarationsSummary.networkAccess.length} хост(ов)`
                      : "Локальный"}
                  </span>
                </div>
              </div>
            </div>
          </div>
        ) : null}

        <div className="flex justify-end pt-2">
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            Закрыть
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
