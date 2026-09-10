import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  CalendarDays,
  Clock,
  Coins,
  Loader2,
  Plus,
  RefreshCw,
  Share2,
  TrendingUp,
} from "lucide-react";
import { useAuth } from "@/context/auth-context";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import {
  type PayrollContext,
  type PayrollRun,
  type PayrollRunDetail,
} from "./payroll-types";
import { PayrollKpiSummary } from "./payroll-kpi-summary";
import { PayrollRunsTab } from "./payroll-runs-tab";
import { PayrollRunDetailView } from "./payroll-run-detail-view";
import { PayrollRatesTab } from "./payroll-rates-tab";
import { PayrollRulesTab } from "./payroll-rules-tab";
import { PayrollAttributionsTab } from "./payroll-attributions-tab";
import { PayrollHolidaysTab } from "./payroll-holidays-tab";
import { PayrollSelfView } from "./payroll-self-view";

// Диалоговые окна
import { NewRunDialog } from "./dialogs/new-run-dialog";
import { AdjustmentDialog } from "./dialogs/adjustment-dialog";
import { NewRateDialog } from "./dialogs/new-rate-dialog";
import { NewRuleDialog } from "./dialogs/new-rule-dialog";
import { AttributionDialog } from "./dialogs/attribution-dialog";
import { HolidayDialog } from "./dialogs/holiday-dialog";

async function api(path: string, init?: RequestInit) {
  const response = await fetch(path, {
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
    ...init,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || "Не удалось выполнить запрос");
  }
  return data;
}

export function PayrollPage() {
  const { user } = useAuth();
  const canView = Boolean(user?.permissions.includes("payroll.view"));
  const canManage = Boolean(user?.permissions.includes("payroll.manage"));
  const canApprove = Boolean(user?.permissions.includes("payroll.approve"));

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [context, setContext] = useState<PayrollContext | null>(null);
  const [mine, setMine] = useState<PayrollRun[]>([]);
  const [detail, setDetail] = useState<PayrollRunDetail | null>(null);
  const [activeTab, setActiveTab] = useState<string>("runs");

  // Состояние открытого модального окна
  const [dialog, setDialog] = useState<
    "run" | "adjustment" | "rate" | "rule" | "attribution" | "holiday" | null
  >(null);
  const [targetEmployeeId, setTargetEmployeeId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      if (canView) {
        const data = await api("/api/payroll/context");
        setContext(data);
      } else {
        const data = await api("/api/payroll/me");
        setMine(data.items || []);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка загрузки");
    } finally {
      setLoading(false);
    }
  }, [canView]);

  useEffect(() => {
    void load();
  }, [load]);

  const openDetail = async (id: string, self = !canView) => {
    try {
      const data = await api(self ? `/api/payroll/me/${id}` : `/api/payroll/runs/${id}`);
      setDetail(data);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Ошибка загрузки детализации");
    }
  };

  const submit = async (path: string, body: unknown) => {
    try {
      await api(path, { method: "POST", body: JSON.stringify(body) });
      toast.success("Данные успешно сохранены");
      setDialog(null);
      await load();
      // Если обновляли внутри открытого детального расчёта, перезагрузим детализацию
      if (detail) {
        const updated = await api(
          !canView ? `/api/payroll/me/${detail.run.id}` : `/api/payroll/runs/${detail.run.id}`
        );
        setDetail(updated);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Ошибка сохранения");
      throw e;
    }
  };

  const handleDeleteHoliday = async (id: string) => {
    try {
      await api(`/api/payroll/holidays/${id}`, { method: "DELETE" });
      toast.success("Праздничный день удалён");
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Ошибка удаления");
    }
  };

  const handlePopulateRuHolidays = async (year?: number) => {
    try {
      const res = await api("/api/payroll/holidays/populate-ru", {
        method: "POST",
        body: JSON.stringify(year ? { year } : {}),
      });
      toast.success(
        res.addedCount > 0
          ? `Добавлено ${res.addedCount} праздников РФ (всего: ${res.totalCount})`
          : `Все праздники РФ уже добавлены (всего: ${res.totalCount})`
      );
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Ошибка заполнения праздников");
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[420px] items-center justify-center gap-2.5 text-sm text-muted-foreground">
        <Loader2 className="size-5 animate-spin text-primary" />
        Загрузка финансового модуля и зарплаты…
      </div>
    );
  }

  if (error) {
    return (
      <Card className="border-border/60">
        <CardHeader>
          <CardTitle className="text-base font-semibold text-destructive">
            Не удалось загрузить раздел
          </CardTitle>
          <CardDescription>{error}</CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="outline" onClick={() => void load()} className="gap-1.5">
            <RefreshCw className="size-4" />
            Повторить попытку
          </Button>
        </CardContent>
      </Card>
    );
  }

  // Режим сотрудника / врача ("Моя зарплата")
  if (!canView) {
    return (
      <PayrollSelfView
        runs={mine}
        detail={detail}
        onOpenDetail={(id) => void openDetail(id, true)}
        onCloseDetail={() => setDetail(null)}
      />
    );
  }

  // Если открыт детальный двухпанельный просмотр ведомости (Split View)
  if (detail) {
    return (
      <div className="space-y-4">
        <PayrollRunDetailView
          detail={detail}
          canManage={canManage}
          canApprove={canApprove}
          onBack={() => setDetail(null)}
          onAction={async (action) => {
            await submit(`/api/payroll/runs/${detail.run.id}/${action}`, {});
          }}
          onAdjust={(employeeId) => {
            setTargetEmployeeId(employeeId ?? null);
            setDialog("adjustment");
          }}
        />

        {dialog === "adjustment" && (
          <AdjustmentDialog
            open={true}
            employees={detail.employees}
            defaultMembershipId={targetEmployeeId}
            onClose={() => {
              setDialog(null);
              setTargetEmployeeId(null);
            }}
            onSubmit={async (params) => {
              await submit(`/api/payroll/runs/${detail.run.id}/adjustments`, params);
            }}
          />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Верхняя шапка раздела */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Зарплата и мотивация
          </h1>
          <p className="text-xs text-muted-foreground">
            Расчётные ведомости, версионируемые ставки, мотивационные комиссии и производственный календарь.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void load()}
            className="gap-1.5"
            aria-label="Обновить данные"
          >
            <RefreshCw className="size-4" />
            Обновить
          </Button>
          {canManage && (
            <Button
              size="sm"
              onClick={() => setDialog("run")}
              className="gap-1.5 shadow-xs"
            >
              <Plus className="size-4" />
              Сформировать расчёт
            </Button>
          )}
        </div>
      </div>

      {/* Верхний аналитический блок метрик (KPI) */}
      <PayrollKpiSummary runs={context?.runs || []} activeDetail={detail} />

      {/* Навигация по подсистемам расчёта зарплаты */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <TabsList className="h-auto flex-wrap gap-1 p-1 bg-muted/50 border border-border/40">
          <TabsTrigger value="runs" className="gap-1.5 text-xs py-1.5">
            <CalendarDays className="size-3.5" />
            Ведомости и расчёты ({context?.runs.length || 0})
          </TabsTrigger>
          <TabsTrigger value="rates" className="gap-1.5 text-xs py-1.5">
            <Clock className="size-3.5" />
            Ставки сотрудников ({context?.rates.length || 0})
          </TabsTrigger>
          <TabsTrigger value="rules" className="gap-1.5 text-xs py-1.5">
            <TrendingUp className="size-3.5" />
            Правила комиссий ({context?.rules.length || 0})
          </TabsTrigger>
          <TabsTrigger value="attributions" className="gap-1.5 text-xs py-1.5">
            <Share2 className="size-3.5" />
            Исполнители чеков ({context?.attributions.length || 0})
          </TabsTrigger>
          <TabsTrigger value="holidays" className="gap-1.5 text-xs py-1.5">
            <Coins className="size-3.5" />
            Праздничный календарь ({context?.holidays.length || 0})
          </TabsTrigger>
        </TabsList>

        {/* 1. Вкладка расчётов */}
        <TabsContent value="runs">
          <PayrollRunsTab
            runs={context?.runs || []}
            canManage={canManage}
            onOpenDetail={(id) => void openDetail(id)}
            onNewRun={() => setDialog("run")}
          />
        </TabsContent>

        {/* 2. Вкладка ставок */}
        <TabsContent value="rates">
          <PayrollRatesTab
            rates={context?.rates || []}
            staff={context?.staff || []}
            canManage={canManage}
            onNewRate={() => setDialog("rate")}
          />
        </TabsContent>

        {/* 3. Вкладка правил мотивации */}
        <TabsContent value="rules">
          <PayrollRulesTab
            rules={context?.rules || []}
            staff={context?.staff || []}
            context={context}
            canManage={canManage}
            onNewRule={() => setDialog("rule")}
          />
        </TabsContent>

        {/* 4. Вкладка распределения исполнителей */}
        <TabsContent value="attributions">
          <PayrollAttributionsTab
            attributions={context?.attributions || []}
            canManage={canManage}
            onNewAttribution={() => setDialog("attribution")}
          />
        </TabsContent>

        {/* 5. Вкладка праздников */}
        <TabsContent value="holidays">
          <PayrollHolidaysTab
            holidays={context?.holidays || []}
            canManage={canManage}
            onNewHoliday={() => setDialog("holiday")}
            onDeleteHoliday={handleDeleteHoliday}
            onPopulateRuHolidays={handlePopulateRuHolidays}
          />
        </TabsContent>
      </Tabs>

      {/* Диалоговые окна управления */}
      {dialog === "run" && (
        <NewRunDialog
          open={true}
          onClose={() => setDialog(null)}
          onSubmit={async (params) => {
            await submit("/api/payroll/runs", params);
          }}
        />
      )}

      {dialog === "rate" && (
        <NewRateDialog
          open={true}
          staff={context?.staff || []}
          onClose={() => setDialog(null)}
          onSubmit={async (params) => {
            await submit("/api/payroll/rates", params);
          }}
        />
      )}

      {dialog === "rule" && (
        <NewRuleDialog
          open={true}
          staff={context?.staff || []}
          context={context}
          onClose={() => setDialog(null)}
          onSubmit={async (params) => {
            await submit("/api/payroll/rules", params);
          }}
        />
      )}

      {dialog === "attribution" && (
        <AttributionDialog
          open={true}
          staff={context?.staff || []}
          invoices={context?.invoices || []}
          onClose={() => setDialog(null)}
          onSubmit={async (params) => {
            await submit("/api/payroll/attributions", params);
          }}
        />
      )}

      {dialog === "holiday" && (
        <HolidayDialog
          open={true}
          onClose={() => setDialog(null)}
          onSubmit={async (params) => {
            await submit("/api/payroll/holidays", params);
          }}
        />
      )}
    </div>
  );
}
