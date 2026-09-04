import { useState } from "react";
import { Receipt, ChevronDown, Printer } from "lucide-react";
import { shortDate, type PortalInvoice } from "../portal-types";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function InvoiceCard({ invoice }: { invoice: PortalInvoice }) {
  const [open, setOpen] = useState(false);

  const isPaid = invoice.status === "paid";
  const isCancelled = invoice.status === "cancelled";
  const dateFormatted = shortDate(invoice.invoiceDate);

  return (
    <div className="overflow-hidden rounded-[28px] bg-white border border-black/[0.06] shadow-xs transition-all hover:border-black/15">
      <div
        onClick={() => setOpen(!open)}
        className="flex cursor-pointer items-center justify-between p-4 sm:p-5"
      >
        <div className="flex items-center gap-3.5 min-w-0">
          <div
            className={cn(
              "flex size-11 shrink-0 items-center justify-center rounded-2xl",
              isPaid
                ? "bg-[#d9ecea] text-[#133c38]"
                : isCancelled
                ? "bg-[#f8f7f4] text-neutral-400"
                : "bg-[#fed7aa] text-[#4a2408]"
            )}
          >
            <Receipt className="size-5" />
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p className="truncate text-sm font-bold text-[#202326]">{invoice.number}</p>
              <span className="text-xs text-muted-foreground">·</span>
              <p className="text-xs text-muted-foreground">{dateFormatted}</p>
            </div>
            <p className="text-xs text-muted-foreground truncate mt-0.5">
              {invoice.petName} · {invoice.branchName}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="text-right">
            <p className="text-sm font-bold tabular-nums text-[#202326]">
              {invoice.amount.toLocaleString("ru-RU")} ₽
            </p>
            <span
              className={cn(
                "inline-block rounded-full px-2.5 py-0.5 text-[10px] font-bold tracking-wider uppercase mt-0.5",
                isPaid
                  ? "bg-[#d9ecea] text-[#133c38]"
                  : isCancelled
                  ? "bg-black/[0.05] text-neutral-600"
                  : "bg-[#fed7aa] text-[#4a2408]"
              )}
            >
              {isPaid ? "[ОПЛАЧЕН]" : isCancelled ? "[ОТМЕНЁН]" : "[К ОПЛАТЕ]"}
            </span>
          </div>

          <ChevronDown
            className={cn(
              "size-4 text-muted-foreground transition-transform duration-200",
              open && "rotate-180"
            )}
          />
        </div>
      </div>

      {open && (
        <div className="border-t border-black/[0.04] bg-[#f8f7f4] p-4 sm:p-5 space-y-4">
          <div className="rounded-2xl bg-white border border-black/[0.04] overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-black/[0.04] bg-[#fbfbfa] text-muted-foreground">
                <tr>
                  <th className="p-3 font-semibold">Услуга / Препарат</th>
                  <th className="p-3 font-semibold text-center">Кол-во</th>
                  <th className="p-3 font-semibold text-right">Сумма</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.02]">
                {invoice.items.map((it) => (
                  <tr key={it.id}>
                    <td className="p-3 font-medium text-[#202326]">{it.name}</td>
                    <td className="p-3 text-center text-muted-foreground">{it.quantity}</td>
                    <td className="p-3 text-right font-bold text-[#202326]">
                      {it.total.toLocaleString("ru-RU")} ₽
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {invoice.payments.length > 0 && (
            <div className="text-xs space-y-1.5 rounded-2xl bg-white p-3.5 border border-black/[0.04]">
              <span className="font-semibold text-muted-foreground">Оплаты по счёту:</span>
              {invoice.payments.map((p) => (
                <div key={p.id} className="flex justify-between text-muted-foreground">
                  <span>{p.method === "card" ? "Банковская карта" : p.method === "cash" ? "Наличные" : "Безналичный платёж"}</span>
                  <span className="font-bold text-[#133c38]">{p.amount.toLocaleString("ru-RU")} ₽</span>
                </div>
              ))}
            </div>
          )}

          <div className="flex justify-end pt-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={(e) => {
                e.stopPropagation();
                window.open(`/api/portal/invoices/${invoice.id}/receipt?view=html`, "_blank");
              }}
              className="gap-2 rounded-xl text-xs font-semibold border-black/10 hover:bg-white"
            >
              <Printer className="size-3.5" />
              <span>Квитанция об оплате</span>
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
