import { useState, useEffect, useCallback } from "react";
import { Key, ShieldCheck, Trash2, Eye, EyeOff, Loader2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface ExtensionSecret {
  key: string;
  name: string;
  description: string | null;
  required: boolean;
  isSet: boolean;
  maskedValue: string | null;
  updatedAt: string | null;
}

interface ExtensionSecretsCardProps {
  extensionId: string;
  extensionName: string;
}

export function ExtensionSecretsCard({ extensionId, extensionName }: ExtensionSecretsCardProps) {
  const [secrets, setSecrets] = useState<ExtensionSecret[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Состояние диалога установки секрета
  const [editingSecret, setEditingSecret] = useState<ExtensionSecret | null>(null);
  const [secretValue, setSecretValue] = useState("");
  const [showSecretValue, setShowSecretValue] = useState(false);

  const loadSecrets = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/extensions/${encodeURIComponent(extensionId)}/secrets`, {
        credentials: "same-origin",
      });
      if (!res.ok) {
        throw new Error("Не удалось загрузить реестр секретов");
      }
      const data = await res.json();
      setSecrets(Array.isArray(data.secrets) ? data.secrets : []);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Ошибка загрузки секретов";
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [extensionId]);

  useEffect(() => {
    void loadSecrets();
  }, [loadSecrets]);

  const handleOpenEdit = (secret: ExtensionSecret) => {
    setEditingSecret(secret);
    setSecretValue("");
    setShowSecretValue(false);
    setError(null);
  };

  const handleSaveSecret = async () => {
    if (!editingSecret || !secretValue.trim()) return;

    setSaving(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/extensions/${encodeURIComponent(extensionId)}/secrets/${encodeURIComponent(editingSecret.key)}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({
            value: secretValue.trim(),
            name: editingSecret.name,
            description: editingSecret.description,
            isRequired: editingSecret.required,
          }),
        }
      );

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Не удалось сохранить секрет");
      }

      setEditingSecret(null);
      setSecretValue("");
      await loadSecrets();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Ошибка сохранения секрета";
      setError(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSecret = async (key: string) => {
    if (!confirm(`Удалить значение секрета ${key}?`)) return;

    setSaving(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/extensions/${encodeURIComponent(extensionId)}/secrets/${encodeURIComponent(key)}`,
        {
          method: "DELETE",
          credentials: "same-origin",
        }
      );

      if (!res.ok) {
        throw new Error("Не удалось удалить секрет");
      }

      await loadSecrets();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Ошибка удаления секрета";
      setError(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="shadow-sm">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Key className="size-5 text-amber-600" />
            <CardTitle className="text-base font-medium">Безопасное хранилище секретов</CardTitle>
          </div>
          <span className="text-xs text-muted-foreground">AES-256-GCM Vault</span>
        </div>
        <CardDescription className="text-xs">
          Защищенные API-ключи и учетные данные для расширения {extensionName}. Значения шифруются и не передаются в браузер в открытом виде.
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
            Загрузка защищенных параметров...
          </div>
        ) : secrets.length === 0 ? (
          <div className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
            Расширение не требует защищенных секретов
          </div>
        ) : (
          <div className="divide-y rounded-lg border bg-card">
            {secrets.map((sec) => (
              <div key={sec.key} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-foreground">{sec.key}</span>
                    {sec.required && (
                      <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-medium text-rose-700 border border-rose-200">
                        [ОБЯЗАТЕЛЬНО]
                      </span>
                    )}
                    {sec.isSet ? (
                      <span className="flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 border border-emerald-200">
                        <ShieldCheck className="size-3" />
                        [НАСТРОЕНО]
                      </span>
                    ) : (
                      <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-600 border border-zinc-200">
                        [НЕ ЗАДАНО]
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">{sec.name}</p>
                  {sec.description && (
                    <p className="text-[11px] text-muted-foreground/80">{sec.description}</p>
                  )}
                  {sec.isSet && sec.maskedValue && (
                    <p className="font-mono text-xs text-zinc-500">Значение: {sec.maskedValue}</p>
                  )}
                </div>

                <div className="flex items-center gap-1.5 self-end sm:self-auto">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs"
                    onClick={() => handleOpenEdit(sec)}
                    disabled={saving}
                  >
                    {sec.isSet ? "Обновить" : "Задать"}
                  </Button>
                  {sec.isSet && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-destructive hover:bg-destructive/10"
                      onClick={() => void handleDeleteSecret(sec.key)}
                      disabled={saving}
                      title="Удалить значение"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Диалог ввода секрета */}
        <Dialog open={Boolean(editingSecret)} onOpenChange={(open) => !open && setEditingSecret(null)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="text-base font-semibold">
                {editingSecret?.isSet ? "Обновление секрета" : "Установка секрета"}
              </DialogTitle>
              <DialogDescription className="text-xs">
                Ключ: <span className="font-mono font-semibold">{editingSecret?.key}</span> ({editingSecret?.name})
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3 py-2">
              <div className="space-y-1">
                <label className="text-xs font-medium text-foreground">Новое значение</label>
                <div className="relative">
                  <Input
                    type={showSecretValue ? "text" : "password"}
                    placeholder="Введите защищенное значение..."
                    value={secretValue}
                    onChange={(e) => setSecretValue(e.target.value)}
                    className="h-9 pr-9 font-mono text-xs"
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={() => setShowSecretValue(!showSecretValue)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    {showSecretValue ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Значение сохраняется в зашифрованном виде (AES-256-GCM) и доступно только доверенным серверным функциям расширения.
                </p>
              </div>
            </div>

            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setEditingSecret(null)}
                disabled={saving}
              >
                Отмена
              </Button>
              <Button
                size="sm"
                onClick={() => void handleSaveSecret()}
                disabled={saving || !secretValue.trim()}
              >
                {saving ? (
                  <>
                    <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                    Сохранение...
                  </>
                ) : (
                  "Зашифровать и сохранить"
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}
