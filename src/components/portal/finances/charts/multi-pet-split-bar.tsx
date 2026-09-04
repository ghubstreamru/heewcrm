import type { PetBreakdown } from "../../portal-types";
import { cn } from "@/lib/utils";

export function MultiPetSplitBar({
  pets,
}: {
  pets: PetBreakdown[];
  totalSpent?: number;
}) {
  if (pets.length <= 1) return null;

  return (
    <div className="rounded-[32px] bg-white p-6 shadow-xs border border-black/[0.04]">
      <p className="text-[11px] font-semibold uppercase tracking-[.16em] text-muted-foreground/80">
        Баланс внимания
      </p>
      <h3 className="mt-1 text-lg font-bold tracking-tight text-[#202326]">
        Расходы по питомцам
      </h3>

      <div className="mt-4 flex h-3.5 w-full overflow-hidden rounded-full bg-[#f8f7f4] border border-black/[0.04] p-0.5">
        {pets.map((p) => {
          const bgClass =
            p.accent === "mint"
              ? "bg-[#76b3ad]"
              : p.accent === "lilac"
              ? "bg-[#b8a5d6]"
              : p.accent === "peach"
              ? "bg-[#e59a68]"
              : "bg-[#e6cb85]";
          return (
            <div
              key={p.petId}
              style={{ width: `${Math.max(p.percentage, 4)}%` }}
              title={`${p.petName}: ${p.percentage}%`}
              className={cn("h-full rounded-full transition-all duration-300", bgClass)}
            />
          );
        })}
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {pets.map((p) => (
          <div
            key={p.petId}
            className="flex items-center justify-between rounded-2xl bg-[#f8f7f4] p-3.5 border border-black/[0.04]"
          >
            <div>
              <p className="text-xs font-semibold text-[#202326]">{p.petName}</p>
              <p className="text-[11px] text-muted-foreground">{p.percentage}% трат</p>
            </div>
            <p className="text-xs font-bold tabular-nums text-[#202326]">
              {p.amount.toLocaleString("ru-RU")} ₽
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}
