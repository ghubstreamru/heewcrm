import { useState, useRef, useMemo, useCallback } from "react";
import { TrendingUp } from "lucide-react";
import type { MonthlyTrend } from "../../portal-types";
import { cn } from "@/lib/utils";

export function SplineAreaChart({
  data,
  period,
  onPeriodChange,
}: {
  data: MonthlyTrend[];
  period: "3m" | "6m" | "all";
  onPeriodChange: (p: "3m" | "6m" | "all") => void;
}) {
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const displayData = useMemo(() => {
    if (period === "3m") return data.slice(-3);
    if (period === "6m") return data.slice(-6);
    return data;
  }, [data, period]);

  const maxAmount = useMemo(() => {
    const max = Math.max(...displayData.map((d) => d.amount), 0);
    return max > 0 ? max * 1.25 : 10000;
  }, [displayData]);

  const width = 500;
  const height = 240;
  const paddingX = 35;
  const paddingBottom = 42;
  const paddingTop = 24;
  const chartWidth = width - paddingX * 2;
  const chartHeight = height - paddingTop - paddingBottom;

  const points = useMemo(() => {
    if (displayData.length === 0) return [];
    const step = displayData.length > 1 ? chartWidth / (displayData.length - 1) : chartWidth / 2;
    return displayData.map((item, index) => {
      const x = displayData.length > 1 ? paddingX + index * step : width / 2;
      const y = paddingTop + chartHeight - (item.amount / maxAmount) * chartHeight;
      return { x, y, ...item };
    });
  }, [displayData, chartWidth, chartHeight, maxAmount, width]);

  const splinePath = useMemo(() => {
    if (points.length === 0) return "";
    if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
    let d = `M ${points[0].x} ${points[0].y}`;
    for (let i = 0; i < points.length - 1; i++) {
      const p0 = points[i];
      const p1 = points[i + 1];
      const cpX = (p0.x + p1.x) / 2;
      d += ` C ${cpX} ${p0.y}, ${cpX} ${p1.y}, ${p1.x} ${p1.y}`;
    }
    return d;
  }, [points]);

  const areaPath = useMemo(() => {
    if (!splinePath || points.length === 0) return "";
    const lastX = points[points.length - 1].x;
    const firstX = points[0].x;
    const baseY = paddingTop + chartHeight;
    return `${splinePath} L ${lastX} ${baseY} L ${firstX} ${baseY} Z`;
  }, [splinePath, points, paddingTop, chartHeight]);

  const handlePointer = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      if (!svgRef.current || points.length === 0) return;
      const rect = svgRef.current.getBoundingClientRect();
      const clientX = e.clientX;
      const relativeX = ((clientX - rect.left) / rect.width) * width;
      let closestIdx = 0;
      let minDiff = Infinity;
      for (let i = 0; i < points.length; i++) {
        const diff = Math.abs(points[i].x - relativeX);
        if (diff < minDiff) {
          minDiff = diff;
          closestIdx = i;
        }
      }
      setHoverIndex(closestIdx);
    },
    [points, width],
  );

  const activePoint = hoverIndex != null && points[hoverIndex] ? points[hoverIndex] : points[points.length - 1];

  return (
    <div className="rounded-[32px] bg-white p-5 sm:p-6 shadow-xs border border-black/[0.04]">
      {/* Header & Period Controls */}
      <div className="flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <div className="size-7 rounded-xl bg-[#f4f0fb] text-[#341d57] flex items-center justify-center">
              <TrendingUp className="size-4" />
            </div>
            <p className="text-[11px] font-semibold uppercase tracking-[.16em] text-muted-foreground/80">
              Динамика заботы
            </p>
          </div>
          <h3 className="mt-1.5 text-lg font-bold tracking-tight text-[#202326]">
            Расходы по месяцам
          </h3>
        </div>

        <div className="grid grid-cols-3 sm:flex items-center gap-1 rounded-2xl bg-black/[0.04] p-1">
          {(
            [
              { id: "3m", label: "3 мес" },
              { id: "6m", label: "6 мес" },
              { id: "all", label: "Всё время" },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => onPeriodChange(t.id)}
              className={cn(
                "rounded-xl py-1.5 px-3 text-xs font-semibold transition-all text-center",
                period === t.id
                  ? "bg-white text-[#202326] shadow-xs"
                  : "text-muted-foreground hover:text-[#202326]"
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Interactive Tooltip Card */}
      {activePoint && (
        <div className="mt-4 flex items-center justify-between rounded-2xl bg-[#f8f7f4] p-4 border border-black/[0.04]">
          <div>
            <div className="flex items-center gap-1.5">
              <span className="inline-block size-2 rounded-full bg-[#341d57]" />
              <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                {activePoint.label} {activePoint.month.slice(0, 4)}
              </span>
            </div>
            <p className="mt-0.5 text-xl font-extrabold tabular-nums text-[#202326]">
              {activePoint.amount.toLocaleString("ru-RU")} ₽
            </p>
          </div>
          <div className="text-right">
            <span className="inline-flex items-center rounded-full bg-[#ddd0f1] px-3 py-1 text-xs font-bold text-[#341d57]">
              {activePoint.visitCount} {activePoint.visitCount === 1 ? "визит" : activePoint.visitCount > 1 && activePoint.visitCount < 5 ? "визита" : "визитов"}
            </span>
            <p className="mt-1 text-[10px] text-muted-foreground hidden sm:block">
              Проведите пальцем по графику
            </p>
          </div>
        </div>
      )}

      {/* Touch-scrubbable SVG Canvas */}
      <div className="mt-3 relative w-full overflow-hidden touch-none select-none">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto overflow-visible cursor-ew-resize"
          onPointerDown={handlePointer}
          onPointerMove={(e) => {
            if (e.buttons > 0 || e.pointerType === "touch") {
              handlePointer(e);
            }
          }}
          onPointerLeave={() => setHoverIndex(null)}
          onPointerUp={() => setHoverIndex(null)}
          onPointerCancel={() => setHoverIndex(null)}
        >
          <defs>
            <linearGradient id="splineGradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ddd0f1" stopOpacity="0.55" />
              <stop offset="100%" stopColor="#ddd0f1" stopOpacity="0.0" />
            </linearGradient>
          </defs>

          <line
            x1={paddingX}
            y1={paddingTop + chartHeight}
            x2={width - paddingX}
            y2={paddingTop + chartHeight}
            stroke="#ececeb"
            strokeWidth="1"
          />
          <line
            x1={paddingX}
            y1={paddingTop + chartHeight / 2}
            x2={width - paddingX}
            y2={paddingTop + chartHeight / 2}
            stroke="#f2f2f1"
            strokeDasharray="4 4"
            strokeWidth="1"
          />

          {areaPath && (
            <path
              d={areaPath}
              fill="url(#splineGradient)"
            />
          )}

          {splinePath && (
            <path
              d={splinePath}
              fill="none"
              stroke="#202326"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {activePoint && (
            <line
              x1={activePoint.x}
              y1={paddingTop}
              x2={activePoint.x}
              y2={paddingTop + chartHeight}
              stroke="#202326"
              strokeWidth="1.5"
              strokeDasharray="3 3"
              opacity="0.4"
            />
          )}

          {points.map((pt, idx) => {
            const isActive = activePoint && activePoint.month === pt.month;
            return (
              <g
                key={pt.month}
                className="cursor-pointer"
                onPointerDown={() => setHoverIndex(idx)}
              >
                <circle cx={pt.x} cy={pt.y} r="24" fill="transparent" />

                {isActive && (
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r="13"
                    fill="#ddd0f1"
                    opacity="0.6"
                    className="animate-pulse"
                  />
                )}

                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={isActive ? "6" : "4"}
                  fill="#ffffff"
                  stroke="#202326"
                  strokeWidth={isActive ? "3" : "2"}
                  className="transition-all duration-150"
                />

                <text
                  x={pt.x}
                  y={height - 12}
                  textAnchor="middle"
                  className={cn(
                    "text-[12px] font-semibold transition-colors fill-current",
                    isActive ? "text-[#202326] font-bold" : "text-muted-foreground/80"
                  )}
                >
                  {pt.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      <p className="mt-1 text-center text-[10px] text-muted-foreground sm:hidden">
        Проведите пальцем влево или вправо для просмотра динамики
      </p>
    </div>
  );
}
