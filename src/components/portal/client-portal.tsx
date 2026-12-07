import React, { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/context/auth-context";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { animalTypeAppearance, animalTypeLabel } from "@/components/clients/animal-type-data";
import {
  CalendarDays,
  Clock3,
  CreditCard,
  LogOut,
  MapPin,
  PawPrint,
  RefreshCw,
  Syringe,
} from "lucide-react";

interface PortalData {
  clinic: { id: number; name: string; city?: string; address?: string; subdomain: string } | null;
  client: { id: number; fullName: string; phone: string; email: string } | null;
  pets: Array<{
    id: number;
    alias: string;
    type: string;
    breed: string;
    sex: string;
    birthday: string | null;
    weight: number | null;
    chipNumber: string;
  }>;
  appointments: Array<{
    id: number;
    appointmentAt: string;
    status: string;
    reason: string;
    doctorName: string;
    petName: string;
    branchName: string;
  }>;
  vaccinations: Array<{
    id: number;
    petName: string;
    vaccineName: string;
    administeredAt: string;
    nextDueAt: string | null;
    status: string;
  }>;
  invoices: Array<{
    id: number;
    invoiceDate: string;
    amount: number;
    paidAmount: number;
    status: string;
    petName: string;
  }>;
}

const APPOINTMENT_STATUS: Record<string, { label: string; tone: string }> = {
  planned: { label: "Запланирован", tone: "bg-sky-50 text-sky-700 border-sky-200" },
  confirmed: { label: "Подтверждён", tone: "bg-indigo-50 text-indigo-700 border-indigo-200" },
  arrived: { label: "В клинике", tone: "bg-amber-50 text-amber-700 border-amber-200" },
  in_progress: { label: "На приёме", tone: "bg-violet-50 text-violet-700 border-violet-200" },
  completed: { label: "Завершён", tone: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  done: { label: "Завершён", tone: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  cancelled: { label: "Отменён", tone: "bg-muted text-muted-foreground border-border" },
  no_show: { label: "Неявка", tone: "bg-rose-50 text-rose-700 border-rose-200" },
};

const INVOICE_STATUS: Record<string, { label: string; tone: string }> = {
  draft: { label: "Черновик", tone: "bg-muted text-muted-foreground border-border" },
  open: { label: "К оплате", tone: "bg-amber-50 text-amber-700 border-amber-200" },
  issued: { label: "Выставлен", tone: "bg-amber-50 text-amber-700 border-amber-200" },
  partial: { label: "Оплачен частично", tone: "bg-amber-50 text-amber-700 border-amber-200" },
  paid: { label: "Оплачен", tone: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  cancelled: { label: "Отменён", tone: "bg-muted text-muted-foreground border-border" },
};

function cleanPersonName(name: string | undefined) {
  return String(name || "").replace(/\s*\([^)]*\)\s*$/, "").trim();
}

function formatDateTime(value: string | null) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString("ru-RU", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatDate(value: string | null) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString("ru-RU", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatMoney(value: number) {
  return `${Number(value || 0).toLocaleString("ru-RU", { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ₽`;
}

export const ClientPortal: React.FC = () => {
  const { user, logout, settings } = useAuth();
  const [data, setData] = useState<PortalData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/client-portal/overview", { credentials: "same-origin" });
      if (res.status === 401) {
        await logout();
        return;
      }
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || "Не удалось загрузить кабинет клиента");
      }
      setData(await res.json());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ошибка загрузки");
    } finally {
      setLoading(false);
    }
  }, [logout]);

  useEffect(() => {
    void load();
  }, [load]);

  const clinicTitle = data?.clinic?.name || user?.clinic_name || settings?.platform_name || "Ветеринарная клиника";
  const ownerName = cleanPersonName(data?.client?.fullName || user?.name) || "Клиент";

  const upcomingVisit = (data?.appointments || [])
    .filter((a) => ["planned", "confirmed", "arrived"].includes(a.status) && new Date(a.appointmentAt).getTime() >= Date.now() - 3600000)
    .sort((a, b) => new Date(a.appointmentAt).getTime() - new Date(b.appointmentAt).getTime())[0] || null;

  const totalDebt = (data?.invoices || []).reduce(
    (sum, inv) => sum + Math.max(0, Number(inv.amount || 0) - Number(inv.paidAmount || 0)),
    0,
  );

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <header className="sticky top-0 z-20 border-b border-border/80 bg-card/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <img src="/favicon.svg" alt="" className="size-8 shrink-0" />
            <div className="min-w-0">
              <h1 className="truncate text-sm font-semibold leading-tight">{clinicTitle}</h1>
              <p className="truncate text-xs text-muted-foreground">{ownerName}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => void load()} disabled={loading}>
              <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} />
              <span className="hidden sm:inline">Обновить</span>
            </Button>
            <Button variant="outline" size="sm" onClick={logout}>
              <LogOut className="size-4" />
              Выйти
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 space-y-6 px-4 py-6 sm:px-6">
        {/* Тёплый приветственный блок */}
        <section className="rounded-2xl border border-border/80 bg-card p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-primary">Личный кабинет</p>
              <h2 className="mt-1 text-2xl font-semibold tracking-[-0.02em]">Здравствуйте, {ownerName.split(" ")[0]}</h2>
              {data?.clinic?.address && (
                <p className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                  <MapPin className="size-3.5 shrink-0" />
                  {[data.clinic.city, data.clinic.address].filter(Boolean).join(", ")}
                </p>
              )}
            </div>
            {totalDebt > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-right">
                <p className="text-[11px] font-medium text-amber-800">К оплате по счетам</p>
                <p className="text-lg font-semibold tabular-nums text-amber-950">{formatMoney(totalDebt)}</p>
              </div>
            )}
          </div>

          {upcomingVisit && (
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/20 bg-primary/[0.04] px-4 py-3">
              <div className="flex items-center gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Clock3 className="size-4" />
                </span>
                <div>
                  <p className="text-xs font-semibold text-primary">Ближайший визит · {formatDateTime(upcomingVisit.appointmentAt)}</p>
                  <p className="text-sm font-medium">
                    {upcomingVisit.petName} · {upcomingVisit.reason || "Приём"}
                    {upcomingVisit.doctorName ? ` · ${cleanPersonName(upcomingVisit.doctorName)}` : ""}
                  </p>
                </div>
              </div>
              <span className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${(APPOINTMENT_STATUS[upcomingVisit.status] || APPOINTMENT_STATUS.planned).tone}`}>
                {(APPOINTMENT_STATUS[upcomingVisit.status] || APPOINTMENT_STATUS.planned).label}
              </span>
            </div>
          )}
        </section>

        {error && (
          <div className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
            {error}
          </div>
        )}

        {loading && !data ? (
          <div className="space-y-3">
            <div className="h-24 animate-pulse rounded-xl bg-muted/60" />
            <div className="h-32 animate-pulse rounded-xl bg-muted/60" />
          </div>
        ) : (
          <Tabs defaultValue="pets" className="space-y-4">
            <TabsList variant="line" className="w-full justify-start border-b border-border/80 pb-0">
              <TabsTrigger value="pets" className="px-3 pb-2.5">
                <PawPrint className="size-4" />
                Питомцы ({data?.pets.length ?? 0})
              </TabsTrigger>
              <TabsTrigger value="appointments" className="px-3 pb-2.5">
                <CalendarDays className="size-4" />
                Визиты ({data?.appointments.length ?? 0})
              </TabsTrigger>
              <TabsTrigger value="vaccinations" className="px-3 pb-2.5">
                <Syringe className="size-4" />
                Вакцинации ({data?.vaccinations.length ?? 0})
              </TabsTrigger>
              <TabsTrigger value="invoices" className="px-3 pb-2.5">
                <CreditCard className="size-4" />
                Счета ({data?.invoices.length ?? 0})
              </TabsTrigger>
            </TabsList>

            <TabsContent value="pets">
              {!data?.pets.length ? (
                <Card>
                  <CardContent className="p-8 text-center text-sm text-muted-foreground">
                    Питомцы пока не привязаны к вашему профилю. Обратитесь в регистратуру клиники.
                  </CardContent>
                </Card>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  {data.pets.map((pet) => {
                    const appearance = animalTypeAppearance(pet.type);
                    return (
                      <Card key={pet.id}>
                        <CardContent className="flex items-start gap-4 p-5">
                          <div className={`flex size-12 shrink-0 items-center justify-center rounded-xl ${appearance.background}`}>
                            <img src={appearance.src} alt="" className="size-7" />
                          </div>
                          <div className="min-w-0 flex-1 space-y-1">
                            <h3 className="truncate text-base font-semibold">{pet.alias}</h3>
                            <p className="text-sm text-muted-foreground">
                              {animalTypeLabel(pet.type)}
                              {pet.breed ? ` · ${pet.breed}` : ""}
                            </p>
                            <div className="flex flex-wrap gap-x-3 gap-y-1 pt-1 text-xs text-muted-foreground">
                              {pet.weight ? <span>Вес: {pet.weight} кг</span> : null}
                              {pet.birthday ? <span>Рождение: {formatDate(pet.birthday)}</span> : null}
                              {pet.chipNumber ? <span>Чип: {pet.chipNumber}</span> : null}
                            </div>
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              )}
            </TabsContent>

            <TabsContent value="appointments">
              {!data?.appointments.length ? (
                <Card>
                  <CardContent className="p-8 text-center text-sm text-muted-foreground">
                    История визитов пока пуста.
                  </CardContent>
                </Card>
              ) : (
                <Card>
                  <CardContent className="divide-y divide-border/70 p-0">
                    {data.appointments.map((appt) => {
                      const st = APPOINTMENT_STATUS[appt.status] || { label: appt.status, tone: "bg-muted text-muted-foreground border-border" };
                      return (
                        <div key={appt.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-sm font-medium">
                              {appt.petName || "Питомец"} · {appt.reason || "Приём"}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {formatDateTime(appt.appointmentAt)}
                              {appt.doctorName ? ` · Врач: ${cleanPersonName(appt.doctorName)}` : ""}
                              {appt.branchName ? ` · ${appt.branchName}` : ""}
                            </p>
                          </div>
                          <span className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${st.tone}`}>
                            {st.label}
                          </span>
                        </div>
                      );
                    })}
                  </CardContent>
                </Card>
              )}
            </TabsContent>

            <TabsContent value="vaccinations">
              {!data?.vaccinations.length ? (
                <Card>
                  <CardContent className="p-8 text-center text-sm text-muted-foreground">
                    Записей о вакцинациях пока нет.
                  </CardContent>
                </Card>
              ) : (
                <Card>
                  <CardContent className="divide-y divide-border/70 p-0">
                    {data.vaccinations.map((v) => (
                      <div key={v.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                        <div className="space-y-0.5">
                          <p className="text-sm font-medium">
                            {v.petName} · {v.vaccineName}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Проведена: {formatDate(v.administeredAt)}
                            {v.nextDueAt ? ` · Следующая: ${formatDate(v.nextDueAt)}` : ""}
                          </p>
                        </div>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              )}
            </TabsContent>

            <TabsContent value="invoices">
              {!data?.invoices.length ? (
                <Card>
                  <CardContent className="p-8 text-center text-sm text-muted-foreground">
                    Счетов пока нет.
                  </CardContent>
                </Card>
              ) : (
                <Card>
                  <CardContent className="divide-y divide-border/70 p-0">
                    {data.invoices.map((inv) => {
                      const st = INVOICE_STATUS[inv.status] || { label: inv.status, tone: "bg-muted text-muted-foreground border-border" };
                      return (
                        <div key={inv.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                          <div className="space-y-0.5">
                            <p className="text-sm font-medium">
                              Счёт №{inv.id}
                              {inv.petName ? ` · ${inv.petName}` : ""}
                            </p>
                            <p className="text-xs tabular-nums text-muted-foreground">
                              {formatDate(inv.invoiceDate)} · Оплачено {formatMoney(inv.paidAmount)} из {formatMoney(inv.amount)}
                            </p>
                          </div>
                          <span className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${st.tone}`}>
                            {st.label}
                          </span>
                        </div>
                      );
                    })}
                  </CardContent>
                </Card>
              )}
            </TabsContent>
          </Tabs>
        )}
      </main>
    </div>
  );
};
