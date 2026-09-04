import { useEffect, useState, type FormEvent } from "react";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  RefreshCw,
  ShieldCheck,
  UserRound,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AnimalTypeIcon } from "@/components/clients/animal-type-icon";

interface VerificationData {
  valid: boolean;
  client: {
    id: number;
    fullName: string;
    email: string;
    phone: string;
    loginIdentifier: string;
  };
  clinic: {
    id?: number;
    name: string;
    subdomain?: string;
    city?: string;
    address?: string;
    logoDataUrl?: string;
    accentColor?: string;
  };
  pets: Array<{
    id: number;
    alias: string;
    type: string;
    breed: string;
    photoDataUrl?: string;
  }>;
}

export function PortalActivationPage() {
  const [token, setToken] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<VerificationData | null>(null);

  // Форма активации
  const [chosenIdentifier, setChosenIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [activatedSuccess, setActivatedSuccess] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const rawToken = params.get("token") || "";
    setToken(rawToken);

    if (!rawToken) {
      setError("Токен активации не найден в ссылке. Проверьте адрес или обратитесь в клинику.");
      setLoading(false);
      return;
    }

    async function verify() {
      try {
        setLoading(true);
        setError(null);
        const res = await fetch(`/api/portal/activate/verify?token=${encodeURIComponent(rawToken)}`);
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json.error || "Ссылка активации недействительна или её срок истёк.");
        }
        setData(json);
        setChosenIdentifier(json.client.loginIdentifier || json.client.email || json.client.phone);
      } catch (err: any) {
        setError(err.message || "Не удалось проверить ссылку активации.");
      } finally {
        setLoading(false);
      }
    }

    void verify();
  }, []);

  const passwordMatch = password === passwordConfirm;
  const passwordLengthOk = password.length >= 6;
  const canSubmit = passwordLengthOk && passwordMatch && !submitting;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    setSubmitting(true);
    try {
      const res = await fetch("/api/portal/activate/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token,
          chosenIdentifier,
          password,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Ошибка завершения активации.");
      }

      setActivatedSuccess(true);
      setTimeout(() => {
        window.location.href = "/portal";
      }, 1500);
    } catch (err: any) {
      setError(err.message || "Ошибка активации кабинета.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-50 p-4 dark:bg-zinc-950">
        <div className="flex flex-col items-center gap-3 text-center">
          <RefreshCw className="size-6 animate-spin text-emerald-600" />
          <p className="text-sm text-muted-foreground font-medium">Проверяем ссылку активации…</p>
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-50 p-4 dark:bg-zinc-950">
        <div className="w-full max-w-md rounded-2xl border bg-card p-6 shadow-lg text-center">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive mb-4">
            <XCircle className="size-6" />
          </div>
          <h2 className="text-lg font-bold">Ссылка недействительна</h2>
          <p className="mt-2 text-sm text-muted-foreground leading-relaxed">{error}</p>
          <div className="mt-6">
            <Button className="w-full" onClick={() => (window.location.href = "/login")}>
              Перейти на страницу входа
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (activatedSuccess) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-50 p-4 dark:bg-zinc-950">
        <div className="w-full max-w-md rounded-2xl border bg-card p-8 shadow-lg text-center space-y-4">
          <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600">
            <CheckCircle2 className="size-8" />
          </div>
          <h2 className="text-xl font-bold">Кабинет успешно активирован!</h2>
          <p className="text-sm text-muted-foreground">
            Перенаправляем в личный кабинет Heew Care…
          </p>
        </div>
      </div>
    );
  }

  const { client, clinic, pets } = data!;

  return (
    <div className="flex min-h-screen items-center justify-center bg-zinc-50/70 p-4 py-8 dark:bg-zinc-950">
      <div className="w-full max-w-lg rounded-2xl border bg-card p-6 shadow-xl dark:border-zinc-800 sm:p-8">
        {/* Шапка клиники */}
        <div className="text-center">
          {clinic.logoDataUrl ? (
            <img src={clinic.logoDataUrl} alt={clinic.name} className="mx-auto h-12 object-contain mb-3" />
          ) : (
            <div className="mx-auto flex size-11 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 font-bold mb-3">
              <ShieldCheck className="size-6" />
            </div>
          )}
          <h1 className="text-xl font-bold tracking-tight text-foreground sm:text-2xl">
            Личный кабинет Heew Care
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Клиника <strong>{clinic.name}</strong>
          </p>
        </div>

        {/* Карточка клиента и питомцев */}
        <div className="mt-6 rounded-xl border bg-muted/25 p-4 space-y-3">
          <div className="flex items-center gap-3">
            <span className="flex size-9 items-center justify-center rounded-full bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900">
              <UserRound className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-xs text-muted-foreground">Пациент / Владелец:</p>
              <p className="text-sm font-bold truncate">{client.fullName}</p>
            </div>
          </div>

          {pets.length > 0 && (
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-2">
                Ваши питомцы в клинике:
              </p>
              <div className="flex flex-wrap gap-2">
                {pets.map((pet) => (
                  <span
                    key={pet.id}
                    className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-2.5 py-1 text-xs font-medium"
                  >
                    <AnimalTypeIcon type={pet.type} className="size-5" iconClassName="size-3" />
                    <span>{pet.alias}</span>
                    {pet.breed && <span className="text-muted-foreground">({pet.breed})</span>}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Форма создания пароля */}
        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold">Логин для входа</Label>
            <div className="flex gap-2">
              {client.email && (
                <button
                  type="button"
                  className={`flex-1 rounded-lg border py-2 px-3 text-xs text-left transition ${
                    chosenIdentifier === client.email
                      ? "border-emerald-600 bg-emerald-500/10 font-semibold text-emerald-700 dark:text-emerald-300"
                      : "border-border text-muted-foreground hover:bg-muted/50"
                  }`}
                  onClick={() => setChosenIdentifier(client.email)}
                >
                  <span className="block text-[10px] text-muted-foreground uppercase">Email:</span>
                  <span className="truncate block">{client.email}</span>
                </button>
              )}
              {client.phone && (
                <button
                  type="button"
                  className={`flex-1 rounded-lg border py-2 px-3 text-xs text-left transition ${
                    chosenIdentifier === client.phone
                      ? "border-emerald-600 bg-emerald-500/10 font-semibold text-emerald-700 dark:text-emerald-300"
                      : "border-border text-muted-foreground hover:bg-muted/50"
                  }`}
                  onClick={() => setChosenIdentifier(client.phone)}
                >
                  <span className="block text-[10px] text-muted-foreground uppercase">Телефон:</span>
                  <span className="truncate block">{client.phone}</span>
                </button>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-semibold">Придумайте пароль</Label>
            <div className="relative">
              <Input
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Минимум 6 символов"
                className="pr-10"
                required
              />
              <button
                type="button"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                onClick={() => setShowPassword(!showPassword)}
                tabIndex={-1}
              >
                {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-semibold">Подтвердите пароль</Label>
            <Input
              type={showPassword ? "text" : "password"}
              value={passwordConfirm}
              onChange={(e) => setPasswordConfirm(e.target.value)}
              placeholder="Повторите пароль"
              required
            />
            {passwordConfirm && !passwordMatch && (
              <p className="text-[11px] text-destructive">Пароли не совпадают</p>
            )}
          </div>

          <div className="rounded-lg bg-muted/20 p-3 text-[11px] text-muted-foreground space-y-1">
            <div className="flex items-center gap-1.5">
              <Check className={`size-3.5 ${passwordLengthOk ? "text-emerald-600" : "text-muted-foreground"}`} />
              <span>Не менее 6 символов</span>
            </div>
            <div className="flex items-center gap-1.5">
              <Check className={`size-3.5 ${passwordMatch && password.length > 0 ? "text-emerald-600" : "text-muted-foreground"}`} />
              <span>Пароли совпадают</span>
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-destructive/20 bg-destructive/10 p-3 text-xs text-destructive">
              {error}
            </div>
          )}

          <Button
            type="submit"
            className="w-full gap-2 bg-emerald-600 font-semibold text-white hover:bg-emerald-700 h-10"
            disabled={!canSubmit}
          >
            {submitting ? (
              <RefreshCw className="size-4 animate-spin" />
            ) : (
              <>
                <span>Активировать кабинет и войти</span>
                <ArrowRight className="size-4" />
              </>
            )}
          </Button>
        </form>
      </div>
    </div>
  );
}
