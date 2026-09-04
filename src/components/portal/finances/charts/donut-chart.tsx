import { useState } from "react";
import { Activity } from "lucide-react";
import type { CategoryBreakdown } from "../../portal-types";
import { cn } from "@/lib/utils";

const DONUT_PASTEL_PALETTE = [
  "#76b3ad", // mint
  "#b8a5d6", // lilac
  "#e6cb85", // honey
  "#e59a68", // peach
  "#96b0ad", // soft sage
];

export function DonutChart({
  categories,
  totalSpent,
}: {
  categories: CategoryBreakdown[];
  totalSpent: number;
}) {
  const [hoverCat, setHoverCat] = useState<CategoryBreakdown | null>(null);

  const radius = 58;
  const strokeWidth = 14;
  const circumference = 2 * Math.PI * radius;

  let accumulatedPercent = 0;
  const segments = categories.map((cat, idx) => {
    const segColor = DONUT_PASTEL_PALETTE[idx % DONUT_PASTEL_PALETTE.length];
    const strokeDasharray = `${(cat.percentage / 100) * circumference} ${circumference}`;
    const strokeDashoffset = -((accumulatedPercent / 100) * circumference);
    accumulatedPercent += cat.percentage;
    return {
      ...cat,
      color: segColor,
      strokeDasharray,
      strokeDashoffset,
    };
  });

  return (
    <div className="rounded-[32px] bg-white p-6 shadow-xs border border-black/[0.04]">
      <div className="flex items-center gap-2">
        <div className="size-7 rounded-xl bg-[#eaf5f4] text-[#133c38] flex items-center justify-center">
          <Activity className="size-4" />
        </div>
        <p className="text-[11px] font-semibold uppercase tracking-[.16em] text-muted-foreground/80">
          Категории заботы
        </p>
      </div>
      <h3 className="mt-1.5 text-lg font-bold tracking-tight text-[#202326]">
        Структура расходов
      </h3>

      <div className="mt-6 flex flex-col items-center sm:flex-row sm:items-center sm:justify-around gap-6">
        <div className="relative size-44 shrink-0">
          <svg viewBox="0 0 160 160" className="size-full -rotate-90">
            <circle
              cx="80"
              cy="80"
              r={radius}
              fill="transparent"
              stroke="#f4f4f5"
              strokeWidth={strokeWidth}
            />
            {segments.map((seg) => (
              <circle
                key={seg.category}
                cx="80"
                cy="80"
                r={radius}
                fill="transparent"
                stroke={seg.color}
                strokeWidth={hoverCat?.category === seg.category ? strokeWidth + 4 : strokeWidth}
                strokeDasharray={seg.strokeDasharray}
                strokeDashoffset={seg.strokeDashoffset}
                strokeLinecap="round"
                className="transition-all duration-200 cursor-pointer"
                onMouseEnter={() => setHoverCat(seg)}
                onMouseLeave={() => setHoverCat(null)}
              />
            ))}
          </svg>

          <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-2">
            <span className="text-[11px] font-medium text-muted-foreground truncate max-w-[100px]">
              {hoverCat ? hoverCat.category : "Всего заботы"}
            </span>
            <span className="text-base font-bold tabular-nums text-[#202326]">
              {(hoverCat ? hoverCat.amount : totalSpent).toLocaleString("ru-RU")} ₽
            </span>
            {hoverCat && (
              <span className="text-[10px] font-bold text-[#202326] bg-[#f8f7f4] px-2 py-0.5 rounded-full border border-black/[0.04]">
                {hoverCat.percentage}%
              </span>
            )}
          </div>
        </div>

        <div className="space-y-2.5 w-full sm:max-w-[200px]">
          {segments.map((cat) => (
            <div
              key={cat.category}
              onMouseEnter={() => setHoverCat(cat)}
              onMouseLeave={() => setHoverCat(null)}
              className={cn(
                "flex items-center justify-between rounded-xl p-2 transition-colors cursor-pointer",
                hoverCat?.category === cat.category ? "bg-black/[0.04]" : "hover:bg-black/[0.02]"
              )}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="size-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: cat.color }}
                />
                <span className="text-xs font-medium text-[#202326] truncate">
                  {cat.category}
                </span>
              </div>
              <div className="text-right shrink-0">
                <span className="text-xs font-bold tabular-nums text-[#202326]">
                  {cat.amount.toLocaleString("ru-RU")} ₽
                </span>
                <span className="ml-1 text-[10px] text-muted-foreground">
                  ({cat.percentage}%)
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
