import { useState, useEffect, useCallback } from "react";
import { Link2, Unlink, RefreshCw, CheckCircle2, AlertCircle, ExternalLink, Loader2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

interface OAuthConnection {
  id: string;
  name: string;
  description: string | null;
  authType: string;
  scopes: string[];
  status: "not_connected" | "connected" | "expired" | "error" | "revoked";
  accountIdentifier: string | null;
  expiresAt: string | null;
  lastRefreshedAt: string | null;
}

interface ExtensionOAuthCardProps {
  extensionId: string;
  extensionName: string;
}

export function ExtensionOAuthCard({ extensionId, extensionName }: ExtensionOAuthCardProps) {
  const [connections, setConnections] = useState<OAuthConnection[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyConnId, setBusyConnId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadConnections = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/extensions/${encodeURIComponent(extensionId)}/oauth/connections`, {
        credentials: "same-origin",
      });
      if (!res.ok) {
        throw new Error("Не удалось загрузить OAuth-подключения");
      }
      const data = await res.json();
      setConnections(Array.isArray(data.connections) ? data.connections : []);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Ошибка загрузки подключений";
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [extensionId]);

  useEffect(() => {
    void loadConnections();
  }, [loadConnections]);

  // Слушатель события успешной OAuth авторизации из всплывающего окна
  useEffect(() => {
    const handleMessage = (e: MessageEvent) => {
      if (e.data?.type === "heew:oauth:success") {
        void loadConnections();
      }
    };
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [loadConnections]);

  const handleConnect = async (connId: string) => {
    setBusyConnId(connId);
    setError(null);
    try {
      const redirectUri = `${window.location.origin}/api/extensions/oauth/callback`;
      const res = await fetch(
        `/api/extensions/${encodeURIComponent(extensionId)}/oauth/${encodeURIComponent(connId)}/authorize`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ redirectUri }),
        }
      );

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Не удалось инициализировать авторизацию");
      }

      const { authorizationUrl } = await res.json();

      // Открытие всплывающего окна авторизации
      const width = 600;
      const height = 700;
      const left = window.screenX + (window.outerWidth - width) / 2;
      const top = window.screenY + (window.outerHeight - height) / 2;
      window.open(
        authorizationUrl,
        `heew_oauth_${connId}`,
        `width=${width},height=${height},left=${left},top=${top},status=no,resizable=yes`
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Ошибка подключения";
      setError(msg);
    } finally {
      setBusyConnId(null);
    }
  };

  const handleDisconnect = async (connId: string) => {
    if (!confirm("Отключить данную интеграцию и отозвать токены?")) return;

    setBusyConnId(connId);
    setError(null);
    try {
      const res = await fetch(
        `/api/extensions/${encodeURIComponent(extensionId)}/oauth/${encodeURIComponent(connId)}/disconnect`,
        {
          method: "POST",
          credentials: "same-origin",
        }
      );

      if (!res.ok) {
        throw new Error("Не удалось отключить интеграцию");
      }

      await loadConnections();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Ошибка отключения";
      setError(msg);
    } finally {
      setBusyConnId(null);
    }
  };

  const handleRefresh = async (connId: string) => {
    setBusyConnId(connId);
    setError(null);
    try {
      const res = await fetch(
        `/api/extensions/${encodeURIComponent(extensionId)}/oauth/${encodeURIComponent(connId)}/refresh`,
        {
          method: "POST",
          credentials: "same-origin",
        }
      );

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Не удалось обновить токен");
      }

      await loadConnections();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Ошибка обновления токена";
      setError(msg);
    } finally {
      setBusyConnId(null);
    }
  };

  return (
    <Card className="shadow-sm">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Link2 className="size-5 text-indigo-600" />
            <CardTitle className="text-base font-medium">OAuth 2.0 подключения</CardTitle>
          </div>
          <span className="text-xs text-muted-foreground">PKCE & Auto-Refresh</span>
        </div>
        <CardDescription className="text-xs">
          Внешние авторизованные сервисы для расширения {extensionName}. Токены доступа обновляются автоматически и защищены шифрованием.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {error && (
          <div className="rounded-md bg-destructive/10 p-2.5 text-xs text-destructive">
            [ОШИБКА]: {error}
          </div>
        )}

        {loading ? (
          <div className="flex items-center justify-center py-6 text-xs text-muted-foreground">
            <Loader2 className="mr-2 size-4 animate-spin" />
            Загрузка подключений...
          </div>
        ) : connections.length === 0 ? (
          <div className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
            Расширение не использует OAuth-подключений
          </div>
        ) : (
          <div className="divide-y rounded-lg border bg-card">
            {connections.map((conn) => {
              const isBusy = busyConnId === conn.id;
              const isConnected = conn.status === "connected";
              const isExpired = conn.status === "expired";

              return (
                <div key={conn.id} className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-foreground">{conn.name}</span>
                      {isConnected && (
                        <span className="flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 border border-emerald-200">
                          <CheckCircle2 className="size-3" />
                          [ПОДКЛЮЧЕНО]
                        </span>
                      )}
                      {isExpired && (
                        <span className="flex items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 border border-amber-200">
                          <AlertCircle className="size-3" />
                          [ИСТЕКЛО]
                        </span>
                      )}
                      {!isConnected && !isExpired && (
                        <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-600 border border-zinc-200">
                          [НЕ ПОДКЛЮЧЕНО]
                        </span>
                      )}
                    </div>
                    {conn.description && (
                      <p className="text-xs text-muted-foreground">{conn.description}</p>
                    )}
                    {conn.accountIdentifier && (
                      <p className="text-[11px] text-muted-foreground">
                        Аккаунт: <span className="font-medium text-foreground">{conn.accountIdentifier}</span>
                      </p>
                    )}
                    {isConnected && conn.expiresAt && (
                      <p className="text-[11px] text-muted-foreground">
                        Действует до: {new Date(conn.expiresAt).toLocaleString("ru-RU")}
                      </p>
                    )}
                    {conn.scopes.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {conn.scopes.map((s) => (
                          <span key={s} className="rounded bg-zinc-100 px-1 py-0.2 text-[9px] font-mono text-zinc-600">
                            {s}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 self-end sm:self-auto">
                    {isConnected ? (
                      <>
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 text-xs"
                          onClick={() => void handleRefresh(conn.id)}
                          disabled={isBusy}
                          title="Проверить и обновить токен"
                        >
                          <RefreshCw className={`mr-1 size-3 ${isBusy ? "animate-spin" : ""}`} />
                          Обновить
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 text-xs text-destructive hover:bg-destructive/10"
                          onClick={() => void handleDisconnect(conn.id)}
                          disabled={isBusy}
                        >
                          <Unlink className="mr-1 size-3" />
                          Отключить
                        </Button>
                      </>
                    ) : (
                      <Button
                        size="sm"
                        className="h-7 text-xs"
                        onClick={() => void handleConnect(conn.id)}
                        disabled={isBusy}
                      >
                        {isBusy ? (
                          <>
                            <Loader2 className="mr-1.5 size-3 animate-spin" />
                            Подключение...
                          </>
                        ) : (
                          <>
                            <ExternalLink className="mr-1 size-3" />
                            Подключить
                          </>
                        )}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
