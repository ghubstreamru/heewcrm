import { useState, useEffect } from "react";
import { Wallet, Receipt } from "lucide-react";
import { api, type FinancesData } from "../portal-types";
import { InvoiceCard } from "./invoice-card";

export function PetFinancesView({
  petId,
  petName,
}: {
  petId: number;
  petName: string;
}) {
  const [data, setData] = useState<FinancesData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const res = await api<FinancesData>(`/api/portal/finances?petId=${petId}`);
        if (!cancelled) setData(res);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Не удалось загрузить счета");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => { cancelled = true; };
  }, [petId]);

  if (loading) {
    return (
      <div className="space-y-3">
        <div className="owner-skeleton h-28 rounded-2xl" />
        <div className="owner-skeleton h-20 rounded-2xl" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-2xl bg-white p-6 text-center border border-black/[0.04]">
        <Wallet className="mx-auto mb-2 size-8 text-muted-foreground/60" />
        <p className="text-sm font-semibold text-[#202326]">Финансы питомца недоступны</p>
        <p className="mt-1 text-xs text-muted-foreground">{error || "Информация о счетах скрыта"}</p>
      </div>
    );
  }

  const { summary, invoices } = data;
  const uniqueInvoices = Array.from(new Map(invoices.map((invoice) => [invoice.id, invoice])).values());

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between rounded-2xl bg-[#202326] p-5 text-white shadow-xs">
        <div>
          <span className="text-[11px] font-semibold text-white/60 uppercase tracking-[.16em]">
            Расходы на {petName}
          </span>
          <p className="text-xl font-bold tabular-nums text-white mt-0.5">
            {summary.totalSpent.toLocaleString("ru-RU")} ₽
          </p>
        </div>
        {summary.outstandingTotal > 0 ? (
          <span className="rounded-full bg-[#fed7aa] px-3 py-1 text-xs font-bold text-[#4a2408]">
            К оплате: {summary.outstandingTotal.toLocaleString("ru-RU")} ₽
          </span>
        ) : (
          <span className="rounded-full bg-[#d9ecea] px-3 py-1 text-xs font-bold text-[#133c38]">
            Все счета закрыты
          </span>
        )}
      </div>

      {uniqueInvoices.length === 0 ? (
        <div className="rounded-2xl bg-white p-8 text-center border border-black/[0.04]">
          <Receipt className="mx-auto mb-2 size-8 text-muted-foreground/50" />
          <p className="text-sm font-semibold text-[#202326]">Счетов пока нет</p>
          <p className="mt-1 text-xs text-muted-foreground">После визита в клинику здесь появятся квитанции</p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {uniqueInvoices.map((inv) => (
            <InvoiceCard key={inv.id} invoice={inv} />
          ))}
        </div>
      )}
    </div>
  );
}
