import { useCallback, useEffect, useState } from "react";
import {
  Check,
  Copy,
  KeyRound,
  Link2,
  Lock,
  Printer,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Unlock,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { formatClinicDate } from "@/lib/clinic-time";

interface ClientPortalAccessCardProps {
  clientId: number;
  clientFullName: string;
  clientEmail?: string;
  clientPhone?: string;
  canManage?: boolean;
}

interface PortalAccessStatus {
  status: "not_activated" | "active" | "suspended";
  client: {
    id: number;
    fullName: string;
    email: string;
    phone: string;
  };
  account: {
    email: string;
    phone: string;
    lastSeenAt: string | null;
    suspendedAt: string | null;
    suspensionReason: string;
  } | null;
  invitation: {
    authMode: string;
    loginIdentifier: string;
    status: string;
    expiresAt: string;
    isExpired: boolean;
  } | null;
}

function generateReadablePassword(): string {
  const words = ["care", "pet", "vet", "clinic", "health", "life", "star"];
  const word = words[Math.floor(Math.random() * words.length)];
  const num = Math.floor(1000 + Math.random() * 9000);
  return `${word}-${num}`;
}

export function ClientPortalAccessCard({
  clientId,
  clientFullName,
  clientEmail = "",
  clientPhone = "",
  canManage = true,
}: ClientPortalAccessCardProps) {
  const [data, setData] = useState<PortalAccessStatus | null>(null);
  const [loading, setLoading] = useState(true);

  // Диалоги
  const [issueDialogOpen, setIssueDialogOpen] = useState(false);
  const [issueTab, setIssueTab] = useState<"credentials" | "link">("credentials");
  const [identifierType, setIdentifierType] = useState<"email" | "phone">(clientEmail ? "email" : "phone");
  const [tempPassword, setTempPassword] = useState(generateReadablePassword());
  const [sendEmailNotify, setSendEmailNotify] = useState(Boolean(clientEmail));
  const [submitting, setSubmitting] = useState(false);

  // Результат генерации
  const [generatedInviteUrl, setGeneratedInviteUrl] = useState("");
  const [copied, setCopied] = useState(false);

  // Диалог сброса пароля
  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const [resetMode, setResetMode] = useState<"manual" | "link">("manual");
  const [resetNewPassword, setResetNewPassword] = useState(generateReadablePassword());
  const [resetSendEmail, setResetSendEmail] = useState(Boolean(clientEmail));

  // Диалог блокировки
  const [suspendDialogOpen, setSuspendDialogOpen] = useState(false);
  const [suspendReason, setSuspendReason] = useState("");

  const loadStatus = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch(`/api/clients/${clientId}/portal-access`, {
        headers: { Accept: "application/json" },
      });
      if (!res.ok) throw new Error("Не удалось загрузить статус ЛК");
      const json = await res.json();
      setData(json);
    } catch {
      // Игнорируем или тост
    } finally {
      setLoading(false);
    }
  }, [clientId]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  // Обработка выдачи доступа через логин и пароль
  const handleIssueCredentials = async () => {
    setSubmitting(true);
    try {
      const res = await fetch(`/api/clients/${clientId}/portal-access/credentials`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifierType,
          password: tempPassword,
          sendEmail: sendEmailNotify,
        }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || "Ошибка выдачи доступа");

      toast.success(
        result.emailSent
          ? "Доступ успешно открыт. Учётные данные отправлены клиенту на Email."
          : "Доступ успешно открыт. Передайте клиенту логин и пароль.",
      );
      setIssueDialogOpen(false);
      void loadStatus();
    } catch (err: any) {
      toast.error(err.message || "Ошибка выдачи доступа");
    } finally {
      setSubmitting(false);
    }
  };

  // Обработка генерации ссылки
  const handleIssueLink = async () => {
    setSubmitting(true);
    try {
      const res = await fetch(`/api/clients/${clientId}/portal-access/invite-link`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifierType,
          sendEmail: sendEmailNotify,
        }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || "Ошибка генерации ссылки");

      setGeneratedInviteUrl(result.fullInviteUrl || `http://${window.location.host}${result.inviteUrl}`);
      toast.success(
        result.emailSent
          ? "Ссылка активации создана и отправлена клиенту на Email"
          : "Одноразовая ссылка активации создана",
      );
      void loadStatus();
    } catch (err: any) {
      toast.error(err.message || "Ошибка создания ссылки");
    } finally {
      setSubmitting(false);
    }
  };

  // Сброс пароля
  const handleResetPassword = async () => {
    setSubmitting(true);
    try {
      const res = await fetch(`/api/clients/${clientId}/portal-access/reset-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: resetMode,
          newPassword: resetMode === "manual" ? resetNewPassword : undefined,
          sendEmail: resetSendEmail,
        }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || "Ошибка сброса пароля");

      if (resetMode === "link") {
        toast.success(result.emailSent ? "Ссылка для смены пароля отправлена клиенту" : "Ссылка для смены пароля создана");
      } else {
        toast.success("Пароль успешно изменён. Старые сессии клиента завершены.");
      }
      setResetDialogOpen(false);
      void loadStatus();
    } catch (err: any) {
      toast.error(err.message || "Ошибка сброса пароля");
    } finally {
      setSubmitting(false);
    }
  };

  // Блокировка / разблокировка
  const handleToggleSuspend = async (suspend: boolean) => {
    setSubmitting(true);
    try {
      const res = await fetch(`/api/clients/${clientId}/portal-access/toggle-suspend`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          suspend,
          reason: suspend ? suspendReason : undefined,
        }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || "Ошибка изменения статуса");

      toast.success(suspend ? "Доступ к кабинету заблокирован" : "Доступ к кабинету разблокирован");
      setSuspendDialogOpen(false);
      setSuspendReason("");
      void loadStatus();
    } catch (err: any) {
      toast.error(err.message || "Ошибка выполнения");
    } finally {
      setSubmitting(false);
    }
  };

  const copyToClipboard = (text: string) => {
    void navigator.clipboard.writeText(text);
    setCopied(true);
    toast.info("Скопировано в буфер обмена");
    setTimeout(() => setCopied(false), 2000);
  };

  const handlePrintHandout = () => {
    const printWindow = window.open("", "_blank");
    if (!printWindow) return;

    const chosenId = identifierType === "email" ? clientEmail : clientPhone;
    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <title>Памятка владельцу · Личный кабинет Heew Care</title>
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; padding: 40px; color: #18181b; max-width: 600px; margin: 0 auto; line-height: 1.5; }
          .title { font-size: 20px; font-weight: 700; margin-bottom: 8px; }
          .desc { font-size: 13px; color: #71717a; margin-bottom: 24px; }
          .box { border: 2px dashed #e4e4e7; border-radius: 12px; padding: 20px; background: #fafafa; margin-bottom: 24px; }
          .row { display: flex; justify-content: space-between; margin-bottom: 10px; font-size: 14px; }
          .val { font-family: monospace; font-weight: 700; background: #fff; padding: 2px 8px; border: 1px solid #e4e4e7; border-radius: 4px; }
          .instructions { font-size: 13px; color: #52525b; }
          .instructions li { margin-bottom: 6px; }
          @media print { .no-print { display: none; } body { padding: 0; } }
        </style>
      </head>
      <body>
        <div class="title">Личный кабинет питомца Heew Care</div>
        <div class="desc">Памятка для владельца: <strong>${clientFullName}</strong></div>
        <div class="box">
          <div class="row"><span>Адрес для входа:</span> <span class="val">http://${window.location.host}/login</span></div>
          <div class="row"><span>Логин:</span> <span class="val">${chosenId || "Уточните в клинике"}</span></div>
          <div class="row"><span>Временный пароль:</span> <span class="val">${tempPassword}</span></div>
        </div>
        <div class="instructions">
          <strong>Что доступно в личном кабинете:</strong>
          <ul>
            <li>Полная история приёмов и назначения лечащего врача</li>
            <li>Электронный паспорт прививок с датами ревакцинаций</li>
            <li>Счета, оплаты и официальные акты клиники</li>
            <li>Возможность онлайн-записи к специалистам</li>
          </ul>
        </div>
        <script>window.onload = function() { window.print(); }</script>
      </body>
      </html>
    `);
    printWindow.document.close();
  };

  if (loading && !data) {
    return (
      <div className="rounded-xl border bg-card p-4">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <RefreshCw className="size-3.5 animate-spin" />
          <span>Загрузка данных ЛК…</span>
        </div>
      </div>
    );
  }

  const status = data?.status || "not_activated";
  const account = data?.account;

  return (
    <div className="rounded-xl border bg-card p-4 text-card-foreground shadow-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex size-7 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
            <Smartphone className="size-4" />
          </span>
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Кабинет Heew Care
            </h4>
          </div>
        </div>

        {status === "active" && (
          <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
            <ShieldCheck className="size-3" />
            [АКТИВЕН]
          </span>
        )}
        {status === "suspended" && (
          <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/10 px-2 py-0.5 text-[11px] font-semibold text-amber-600 dark:text-amber-400">
            <ShieldAlert className="size-3" />
            [ЗАБЛОКИРОВАН]
          </span>
        )}
        {status === "not_activated" && (
          <span className="inline-flex items-center gap-1 rounded-md bg-zinc-500/10 px-2 py-0.5 text-[11px] font-semibold text-zinc-600 dark:text-zinc-400">
            [НЕ АКТИВИРОВАН]
          </span>
        )}
      </div>

      <div className="mt-3 text-xs">
        {status === "not_activated" && (
          <div className="space-y-3">
            <p className="text-muted-foreground">
              Кабинет владельца не подключен. Клиент не может просматривать медкарту и счета онлайн.
            </p>
            {canManage && (
              <Button
                size="sm"
                className="w-full bg-emerald-600 text-white hover:bg-emerald-700"
                onClick={() => {
                  setTempPassword(generateReadablePassword());
                  setGeneratedInviteUrl("");
                  setIssueDialogOpen(true);
                }}
              >
                <KeyRound className="size-3.5" />
                Предоставить доступ в кабинет
              </Button>
            )}
          </div>
        )}

        {status === "active" && account && (
          <div className="space-y-3">
            <div className="space-y-1.5 rounded-lg border bg-muted/20 p-2.5">
              <div className="flex justify-between text-muted-foreground">
                <span>Логин:</span>
                <span className="font-mono font-medium text-foreground">{account.email || account.phone || "—"}</span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>Последний вход:</span>
                <span className="text-foreground">
                  {account.lastSeenAt ? formatClinicDate(account.lastSeenAt) : "Ещё не входил"}
                </span>
              </div>
            </div>

            {canManage && (
              <div className="grid grid-cols-2 gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="w-full text-xs"
                  onClick={() => {
                    setResetNewPassword(generateReadablePassword());
                    setResetDialogOpen(true);
                  }}
                >
                  <RefreshCw className="size-3" />
                  Сбросить пароль
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="w-full border-destructive/30 text-xs text-destructive hover:bg-destructive/10"
                  onClick={() => setSuspendDialogOpen(true)}
                >
                  <Lock className="size-3" />
                  Заблокировать
                </Button>
              </div>
            )}
          </div>
        )}

        {status === "suspended" && account && (
          <div className="space-y-3">
            <div className="rounded-lg border border-amber-500/20 bg-amber-500/10 p-2.5 text-amber-700 dark:text-amber-300">
              <p className="font-semibold">Доступ приостановлен клиникой</p>
              {account.suspensionReason && (
                <p className="mt-1 text-[11px] text-amber-700/80 dark:text-amber-300/80">
                  Причина: {account.suspensionReason}
                </p>
              )}
            </div>

            {canManage && (
              <Button
                size="sm"
                className="w-full bg-emerald-600 text-white hover:bg-emerald-700"
                disabled={submitting}
                onClick={() => void handleToggleSuspend(false)}
              >
                <Unlock className="size-3.5" />
                Разблокировать доступ
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Диалог выдачи доступа */}
      <Dialog open={issueDialogOpen} onOpenChange={setIssueDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Предоставить доступ в Heew Care</DialogTitle>
            <DialogDescription>
              Клиент: <strong>{clientFullName}</strong>
            </DialogDescription>
          </DialogHeader>

          <div className="flex rounded-lg border bg-muted/30 p-1">
            <button
              type="button"
              className={`flex-1 rounded-md py-1.5 text-xs font-semibold transition ${
                issueTab === "credentials" ? "bg-background shadow-xs text-foreground" : "text-muted-foreground"
              }`}
              onClick={() => setIssueTab("credentials")}
            >
              Сразу логин и пароль
            </button>
            <button
              type="button"
              className={`flex-1 rounded-md py-1.5 text-xs font-semibold transition ${
                issueTab === "link" ? "bg-background shadow-xs text-foreground" : "text-muted-foreground"
              }`}
              onClick={() => setIssueTab("link")}
            >
              Одноразовая ссылка
            </button>
          </div>

          {issueTab === "credentials" && (
            <div className="space-y-4 pt-2">
              <div className="space-y-2">
                <Label className="text-xs">Логин для входа</Label>
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    variant={identifierType === "email" ? "default" : "outline"}
                    size="sm"
                    className="text-xs"
                    disabled={!clientEmail}
                    onClick={() => setIdentifierType("email")}
                  >
                    Email: {clientEmail || "нет"}
                  </Button>
                  <Button
                    type="button"
                    variant={identifierType === "phone" ? "default" : "outline"}
                    size="sm"
                    className="text-xs"
                    disabled={!clientPhone}
                    onClick={() => setIdentifierType("phone")}
                  >
                    Телефон: {clientPhone || "нет"}
                  </Button>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label className="text-xs">Сгенерированный пароль</Label>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-6 gap-1 text-[11px] text-muted-foreground"
                    onClick={() => setTempPassword(generateReadablePassword())}
                  >
                    <RefreshCw className="size-3" />
                    Обновить
                  </Button>
                </div>
                <div className="flex gap-2">
                  <Input
                    value={tempPassword}
                    readOnly
                    className="font-mono font-medium tracking-wide"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    onClick={() => {
                      const idVal = identifierType === "email" ? clientEmail : clientPhone;
                      copyToClipboard(`Логин: ${idVal}\nПароль: ${tempPassword}\nВход: http://${window.location.host}/login`);
                    }}
                  >
                    {copied ? <Check className="size-4 text-emerald-600" /> : <Copy className="size-4" />}
                  </Button>
                </div>
              </div>

              {clientEmail && (
                <div className="flex items-center justify-between rounded-lg border p-3">
                  <div className="space-y-0.5">
                    <Label className="text-xs">Отправить на Email</Label>
                    <p className="text-[11px] text-muted-foreground">
                      Выслать логин и пароль на {clientEmail}
                    </p>
                  </div>
                  <Switch checked={sendEmailNotify} onCheckedChange={setSendEmailNotify} />
                </div>
              )}

              <div className="flex justify-between gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-1 text-xs"
                  onClick={handlePrintHandout}
                >
                  <Printer className="size-3.5" />
                  Печать памятки
                </Button>
                <Button
                  type="button"
                  size="sm"
                  className="bg-emerald-600 text-white hover:bg-emerald-700"
                  disabled={submitting}
                  onClick={() => void handleIssueCredentials()}
                >
                  Выдать доступ
                </Button>
              </div>
            </div>
          )}

          {issueTab === "link" && (
            <div className="space-y-4 pt-2">
              <p className="text-xs text-muted-foreground leading-relaxed">
                Система создаст безопасную ссылку (срок 48 часов). Владелец перейдёт по ней, выберет удобный формат входа и установит свой пароль.
              </p>

              {!generatedInviteUrl ? (
                <div className="space-y-3">
                  {clientEmail && (
                    <div className="flex items-center justify-between rounded-lg border p-3">
                      <div className="space-y-0.5">
                        <Label className="text-xs">Отправить на Email</Label>
                        <p className="text-[11px] text-muted-foreground">
                          Отправить ссылку на {clientEmail}
                        </p>
                      </div>
                      <Switch checked={sendEmailNotify} onCheckedChange={setSendEmailNotify} />
                    </div>
                  )}

                  <Button
                    type="button"
                    className="w-full bg-emerald-600 text-white hover:bg-emerald-700"
                    disabled={submitting}
                    onClick={() => void handleIssueLink()}
                  >
                    <Link2 className="size-3.5" />
                    Сгенерировать ссылку
                  </Button>
                </div>
              ) : (
                <div className="space-y-3">
                  <Label className="text-xs text-emerald-600 font-semibold">Ссылка готова:</Label>
                  <div className="flex gap-2">
                    <Input
                      value={generatedInviteUrl}
                      readOnly
                      className="font-mono text-xs"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      onClick={() => copyToClipboard(generatedInviteUrl)}
                    >
                      {copied ? <Check className="size-4 text-emerald-600" /> : <Copy className="size-4" />}
                    </Button>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Скопируйте ссылку и отправьте клиенту в мессенджер (WhatsApp, Telegram) или SMS.
                  </p>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Диалог сброса пароля */}
      <Dialog open={resetDialogOpen} onOpenChange={setResetDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Сброс пароля клиента</DialogTitle>
            <DialogDescription>
              Выберите способ восстановления доступа для {clientFullName}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 pt-2">
            <div className="flex rounded-lg border bg-muted/30 p-1">
              <button
                type="button"
                className={`flex-1 rounded-md py-1.5 text-xs font-semibold transition ${
                  resetMode === "manual" ? "bg-background shadow-xs text-foreground" : "text-muted-foreground"
                }`}
                onClick={() => setResetMode("manual")}
              >
                Задать вручную
              </button>
              <button
                type="button"
                className={`flex-1 rounded-md py-1.5 text-xs font-semibold transition ${
                  resetMode === "link" ? "bg-background shadow-xs text-foreground" : "text-muted-foreground"
                }`}
                onClick={() => setResetMode("link")}
              >
                Ссылка на смену
              </button>
            </div>

            {resetMode === "manual" && (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <div className="flex justify-between">
                    <Label className="text-xs">Новый пароль</Label>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-5 gap-1 text-[11px] text-muted-foreground"
                      onClick={() => setResetNewPassword(generateReadablePassword())}
                    >
                      <RefreshCw className="size-3" />
                      Сгенерировать
                    </Button>
                  </div>
                  <Input
                    value={resetNewPassword}
                    onChange={(e) => setResetNewPassword(e.target.value)}
                    className="font-mono font-medium"
                  />
                </div>

                {clientEmail && (
                  <div className="flex items-center justify-between rounded-lg border p-3">
                    <div className="space-y-0.5">
                      <Label className="text-xs">Уведомить на Email</Label>
                      <p className="text-[11px] text-muted-foreground">{clientEmail}</p>
                    </div>
                    <Switch checked={resetSendEmail} onCheckedChange={setResetSendEmail} />
                  </div>
                )}
              </div>
            )}

            {resetMode === "link" && (
              <p className="text-xs text-muted-foreground leading-relaxed">
                Клиенту будет сформирована ссылка для самостоятельного ввода нового пароля.
              </p>
            )}
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setResetDialogOpen(false)}>
              Отмена
            </Button>
            <Button
              className="bg-emerald-600 text-white hover:bg-emerald-700"
              disabled={submitting}
              onClick={() => void handleResetPassword()}
            >
              Подтвердить смену
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Диалог блокировки */}
      <Dialog open={suspendDialogOpen} onOpenChange={setSuspendDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Блокировка доступа к кабинету</DialogTitle>
            <DialogDescription>
              Клиент <strong>{clientFullName}</strong> потеряет возможность входа в личный кабинет. Все активные сессии будут завершены.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 pt-2">
            <Label className="text-xs">Причина блокировки (необязательно)</Label>
            <Input
              placeholder="Например: Некорректное поведение, просьба клиента"
              value={suspendReason}
              onChange={(e) => setSuspendReason(e.target.value)}
            />
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setSuspendDialogOpen(false)}>
              Отмена
            </Button>
            <Button
              variant="destructive"
              disabled={submitting}
              onClick={() => void handleToggleSuspend(true)}
            >
              Заблокировать доступ
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
