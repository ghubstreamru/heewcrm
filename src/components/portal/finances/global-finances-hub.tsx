import { useState } from "react";
import { Wallet, Check, Receipt } from "lucide-react";
import type { FinancesData } from "../portal-types";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { SplineAreaChart } from "./charts/spline-area-chart";
import { DonutChart } from "./charts/donut-chart";
import { MultiPetSplitBar } from "./charts/multi-pet-split-bar";
import { InvoiceCard } from "./invoice-card";

export function GlobalFinancesHub({
  finances,
  loading,
  error,
  onRefresh,
}: {
  finances: FinancesData | null;
  loading: boolean;
  error: string;
  onRefresh: () => void;
}) {
  const [filter, setFilter] = useState<"all" | "paid" | "unpaid">("all");
  const [period, setPeriod] = useState<"3m" | "6m" | "all">("6m");

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="owner-skeleton h-44 rounded-[32px]" />
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="owner-skeleton h-72 rounded-[32px]" />
          <div className="owner-skeleton h-72 rounded-[32px]" />
        </div>
      </div>
    );
  }

  if (error || !finances) {
    return (
      <div className="rounded-[32px] bg-white p-8 text-center shadow-xs border border-black/[0.04]">
        <Wallet className="mx-auto mb-3 size-10 text-muted-foreground/60" />
        <h3 className="text-lg font-bold text-[#202326]">Финансы временно недоступны</h3>
        <p className="mt-1 text-sm text-muted-foreground">{error || "Не удалось загрузить счета"}</p>
        <Button className="mt-4 rounded-xl" onClick={onRefresh}>Повторить попытку</Button>
      </div>
    );
  }

  const { summary, monthlyTrends, categoryBreakdown, petBreakdown, invoices } = finances;

  const filteredInvoices = Array.from(
    new Map(
      invoices
        .filter((inv) => {
          if (filter === "paid") return inv.status === "paid";
          if (filter === "unpaid") return inv.status === "issued" && inv.outstandingAmount > 0;
          return true;
        })
        .map((invoice) => [invoice.id, invoice]),
    ).values(),
  );

  return (
    <div className="space-y-6">
      {/* Шапка раздела в едином стиле Heew Care */}
      <div>
        <p className="text-xs font-semibold uppercase tracking-[.16em] text-muted-foreground/80">
          Финансы и квитанции
        </p>
        <h1 className="mt-1 text-3xl font-bold tracking-tight text-[#202326] sm:text-4xl">
          Расходы
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Прозрачная история заботы, электронные квитанции и баланс взаиморасчетов
        </p>
      </div>

      {/* Якорная карточка общих расходов в светлом стиле Heew Care */}
      <section className="rounded-[32px] bg-white p-6 sm:p-8 border border-black/[0.05] shadow-xs">
        <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-center">
          <div>
            <div className="flex items-center gap-2">
              <div className="flex size-8 items-center justify-center rounded-xl bg-[#f4f0fb] text-[#341d57]">
                <Wallet className="size-4" />
              </div>
              <span className="text-[11px] font-semibold uppercase tracking-[.16em] text-muted-foreground/80">
                Инвестиции в здоровье
              </span>
            </div>
            <h2 className="mt-3 text-3xl font-extrabold tracking-tight sm:text-4xl tabular-nums text-[#202326]">
              {summary.totalSpent.toLocaleString("ru-RU")} ₽
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Всего вложено в заботу и лечение за время обслуживания
            </p>
          </div>

          <div className="flex flex-col items-start sm:items-end gap-3">
            {summary.outstandingTotal === 0 ? (
              <div className="flex items-center gap-2 rounded-full bg-[#d9ecea] border border-[#b8d6d3]/60 px-4 py-1.5 text-xs font-bold text-[#133c38]">
                <Check className="size-3.5 text-[#133c38]" />
                <span>Все счета оплачены</span>
              </div>
            ) : (
              <div className="flex items-center gap-2 rounded-full bg-[#fed7aa] border border-[#e5bc8c]/60 px-4 py-1.5 text-xs font-bold text-[#4a2408]">
                <span>К оплате: {summary.outstandingTotal.toLocaleString("ru-RU")} ₽</span>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2.5 w-full sm:w-auto">
              <div className="rounded-2xl bg-[#f8f7f4] border border-black/[0.04] px-4 py-2.5 text-center sm:text-right">
                <p className="text-base font-bold text-[#202326] tabular-nums">{summary.paidInvoicesCount}</p>
                <p className="text-[10px] text-muted-foreground">закрытых счетов</p>
              </div>
              <div className="rounded-2xl bg-[#f8f7f4] border border-black/[0.04] px-4 py-2.5 text-center sm:text-right">
                <p className="text-base font-bold text-[#202326] tabular-nums">{summary.activeInvoicesCount}</p>
                <p className="text-[10px] text-muted-foreground">к оплате</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <SplineAreaChart
          data={monthlyTrends}
          period={period}
          onPeriodChange={setPeriod}
        />
        <DonutChart
          categories={categoryBreakdown}
          totalSpent={summary.totalSpent}
        />
      </div>

      <MultiPetSplitBar
        pets={petBreakdown}
        totalSpent={summary.totalSpent}
      />

      <section className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-lg font-bold text-[#202326]">История счетов и чеков</h3>
            <p className="text-xs text-muted-foreground">Электронные квитанции об оплате и акты услуг</p>
          </div>

          <div className="flex items-center gap-1.5 rounded-2xl bg-black/[0.04] p-1 self-start sm:self-auto">
            {(
              [
                { id: "all", label: "Все" },
                { id: "paid", label: "Оплаченные" },
                { id: "unpaid", label: "К оплате" },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={cn(
                  "rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-all",
                  filter === f.id
                    ? "bg-white text-[#202326] shadow-xs"
                    : "text-muted-foreground hover:text-[#202326]"
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {filteredInvoices.length === 0 ? (
          <div className="rounded-[32px] bg-white p-10 text-center border border-black/[0.06] shadow-xs">
            <div className="size-12 rounded-2xl bg-[#f8f7f4] flex items-center justify-center text-[#202326] mx-auto mb-2.5">
              <Receipt className="size-6 text-muted-foreground/60" />
            </div>
            <p className="text-sm font-bold text-[#202326]">Счетов не найдено</p>
            <p className="mt-1 text-xs text-muted-foreground">В выбранной категории нет оформленных счетов</p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredInvoices.map((inv) => (
              <InvoiceCard key={inv.id} invoice={inv} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
