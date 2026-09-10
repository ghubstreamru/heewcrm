import { useState, useMemo } from "react";

export type TimelinePoint = {
  date: string;
  dayIndex: number;
  current: {
    revenue: number;
    appointments: number;
  };
  previous: {
    revenue: number;
    appointments: number;
  };
};

interface AnalyticsTimelineChartProps {
  data: TimelinePoint[];
  metric: "revenue" | "appointments";
  compareEnabled?: boolean;
  currencySymbol?: string;
  currentPeriodLabel?: string;
  previousPeriodLabel?: string;
}

export function AnalyticsTimelineChart({
  data,
  metric,
  compareEnabled = true,
  currencySymbol = "₽",
  currentPeriodLabel = "Текущий период",
  previousPeriodLabel = "Период сравнения",
}: AnalyticsTimelineChartProps) {
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const formatVal = (val: number) => {
    if (metric === "revenue") {
      return `${new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 }).format(val)} ${currencySymbol}`;
    }
    return `${val} приёмов`;
  };

  const formatDateLabel = (dateStr: string) => {
    if (!dateStr) return "";
    const parts = dateStr.split("-");
    if (parts.length === 3) {
      return `${parts[2]}.${parts[1]}`;
    }
    return dateStr;
  };

  const svgWidth = 900;
  const svgHeight = 240;
  const padLeft = 55;
  const padRight = 25;
  const padTop = 20;
  const padBottom = 30;
  const chartW = svgWidth - padLeft - padRight;
  const chartH = svgHeight - padTop - padBottom;

  const { maxVal, points, curPath, prevPath, curAreaPath, totalCur, totalPrev } = useMemo(() => {
    if (!data || data.length === 0) {
      return { maxVal: 100, points: [], curPath: "", prevPath: "", curAreaPath: "", totalCur: 0, totalPrev: 0 };
    }

    let max = 10;
    data.forEach((pt) => {
      const cur = pt.current[metric] || 0;
      const prev = compareEnabled ? pt.previous[metric] || 0 : 0;
      if (cur > max) max = cur;
      if (prev > max) max = prev;
    });

    const niceMax = Math.ceil((max * 1.15) / 10) * 10;
    const n = data.length;
    const stepX = n > 1 ? chartW / (n - 1) : chartW;

    const computedPoints = data.map((pt, i) => {
      const x = padLeft + (n > 1 ? i * stepX : chartW / 2);
      const curVal = pt.current[metric] || 0;
      const prevVal = pt.previous[metric] || 0;
      const curY = padTop + chartH - (curVal / niceMax) * chartH;
      const prevY = padTop + chartH - (prevVal / niceMax) * chartH;
      return {
        x,
        curY,
        prevY,
        curVal,
        prevVal,
        date: pt.date,
        dayIndex: pt.dayIndex,
      };
    });

    // Catmull-Rom with boundary clamping so lines never dip below zero or above max
    function getSplinePath(pts: Array<{ x: number; y: number }>) {
      if (pts.length === 0) return "";
      if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
      if (pts.length === 2) return `M ${pts[0].x} ${pts[0].y} L ${pts[1].x} ${pts[1].y}`;

      const maxY = padTop + chartH;
      const minY = padTop;

      let d = `M ${pts[0].x} ${pts[0].y}`;
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = i > 0 ? pts[i - 1] : pts[i];
        const p1 = pts[i];
        const p2 = pts[i + 1];
        const p3 = i !== pts.length - 2 ? pts[i + 2] : p2;

        const cp1x = p1.x + (p2.x - p0.x) / 6;
        let cp1y = p1.y + (p2.y - p0.y) / 6;
        const cp2x = p2.x - (p3.x - p1.x) / 6;
        let cp2y = p2.y - (p3.y - p1.y) / 6;

        // Clamping control points to avoid dipping below zero baseline or exceeding top
        cp1y = Math.min(maxY, Math.max(minY, cp1y));
        cp2y = Math.min(maxY, Math.max(minY, cp2y));

        d += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${p2.x} ${p2.y}`;
      }
      return d;
    }

    const curPts = computedPoints.map((p) => ({ x: p.x, y: p.curY }));
    const prevPts = computedPoints.map((p) => ({ x: p.x, y: p.prevY }));

    const curD = getSplinePath(curPts);
    const prevD = getSplinePath(prevPts);

    let curArea = "";
    if (computedPoints.length > 0) {
      const first = computedPoints[0];
      const last = computedPoints[computedPoints.length - 1];
      curArea = `${curD} L ${last.x} ${padTop + chartH} L ${first.x} ${padTop + chartH} Z`;
    }

    // Totals for default view
    let totalCur = 0;
    let totalPrev = 0;
    data.forEach((pt) => {
      totalCur += pt.current[metric] || 0;
      totalPrev += pt.previous[metric] || 0;
    });

    return {
      maxVal: niceMax,
      points: computedPoints,
      curPath: curD,
      prevPath: prevD,
      curAreaPath: curArea,
      totalCur,
      totalPrev,
    };
  }, [data, metric, compareEnabled, chartW, chartH, padLeft, padTop]);

  const xTickIndices = useMemo(() => {
    const count = points.length;
    if (count === 0) return [];
    if (count <= 7) return Array.from({ length: count }, (_, i) => i);
    const step = Math.floor(count / 6);
    const indices: number[] = [];
    for (let i = 0; i < count; i += step) {
      indices.push(i);
    }
    if (indices[indices.length - 1] !== count - 1) {
      indices.push(count - 1);
    }
    return indices;
  }, [points.length]);

  if (!data || data.length === 0) {
    return (
      <div className="flex h-56 items-center justify-center rounded-lg border border-dashed text-xs text-muted-foreground bg-white dark:bg-slate-900">
        Нет данных за выбранный диапазон
      </div>
    );
  }

  const yTicks = [0, 0.33, 0.66, 1].map((pct) => {
    const val = Math.round(maxVal * pct);
    const y = padTop + chartH - pct * chartH;
    return { val, y };
  });

  const activePoint = hoverIndex !== null && points[hoverIndex] ? points[hoverIndex] : null;

  return (
    <div className="relative w-full overflow-hidden">
      {/* Legend & Active Point Header (Fixed height to prevent jumping) */}
      <div className="mb-3 flex h-8 items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-5 text-xs">
          <div className="flex items-center gap-2 font-medium">
            <span className="inline-block h-1.5 w-6 rounded-full bg-blue-600 dark:bg-blue-500" />
            <span className="text-slate-900 font-semibold dark:text-slate-100">{currentPeriodLabel}</span>
          </div>
          {compareEnabled && (
            <div className="flex items-center gap-2 font-medium text-slate-500 dark:text-slate-400">
              <span className="inline-block h-0.5 w-6 border-t-2 border-dashed border-slate-400 dark:border-slate-500" />
              <span>{previousPeriodLabel}</span>
            </div>
          )}
        </div>

        {/* Data readout: shows hovered point, or summary total by default */}
        <div className="flex h-7 shrink-0 items-center justify-end gap-3 font-mono text-xs tabular-nums bg-slate-50 dark:bg-slate-800/80 px-2.5 py-1 rounded-md border border-slate-200/60 dark:border-slate-700">
          {activePoint ? (
            <>
              <span className="text-[11px] font-sans text-slate-500 font-normal">
                {formatDateLabel(activePoint.date)}:
              </span>
              <span className="font-bold text-blue-600 dark:text-blue-400">
                {formatVal(activePoint.curVal)}
              </span>
              {compareEnabled && (
                <span className="text-slate-500 dark:text-slate-400">
                  прошлый: {formatVal(activePoint.prevVal)}
                </span>
              )}
            </>
          ) : (
            <>
              <span className="text-[11px] font-sans text-slate-500 font-normal">
                Итого за период:
              </span>
              <span className="font-bold text-blue-600 dark:text-blue-400">
                {formatVal(totalCur)}
              </span>
              {compareEnabled && (
                <span className="text-slate-500 dark:text-slate-400">
                  прошлый: {formatVal(totalPrev)}
                </span>
              )}
            </>
          )}
        </div>
      </div>

      {/* SVG Chart Canvas */}
      <div className="relative w-full">
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="w-full h-auto overflow-visible select-none"
          onMouseLeave={() => setHoverIndex(null)}
        >
          <defs>
            <linearGradient id="insalesAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#2563eb" stopOpacity="0.14" />
              <stop offset="100%" stopColor="#2563eb" stopOpacity="0.00" />
            </linearGradient>
          </defs>

          {/* Horizontal Grid lines (Ultra-thin InSales Style) */}
          {yTicks.map((tick, i) => (
            <g key={i}>
              <line
                x1={padLeft}
                y1={tick.y}
                x2={padLeft + chartW}
                y2={tick.y}
                stroke="#e2e8f0"
                strokeWidth="1"
                strokeDasharray={i === 0 ? "0" : "4 4"}
                className="dark:stroke-slate-800"
              />
              <text
                x={padLeft - 10}
                y={tick.y + 3.5}
                textAnchor="end"
                className="fill-slate-400 dark:fill-slate-500 font-mono text-[10px] tabular-nums"
              >
                {metric === "revenue"
                  ? tick.val >= 1000
                    ? `${(tick.val / 1000).toFixed(0)}k`
                    : tick.val
                  : tick.val}
              </text>
            </g>
          ))}

          {/* Smooth Area fill */}
          {curAreaPath && <path d={curAreaPath} fill="url(#insalesAreaGrad)" />}

          {/* Previous period line (Dashed Smooth InSales Gray) */}
          {compareEnabled && prevPath && (
            <path
              d={prevPath}
              fill="none"
              stroke="#94a3b8"
              strokeWidth="2"
              strokeDasharray="6 5"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="opacity-80"
            />
          )}

          {/* Current period line (Solid Smooth InSales Vibrant Blue) */}
          {curPath && (
            <path
              d={curPath}
              fill="none"
              stroke="#2563eb"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* Hover Vertical Line */}
          {activePoint && (
            <line
              x1={activePoint.x}
              y1={padTop}
              x2={activePoint.x}
              y2={padTop + chartH}
              stroke="#3b82f6"
              strokeWidth="1.5"
              strokeDasharray="3 3"
              strokeOpacity="0.7"
            />
          )}

          {/* Only render dots when hovered or when active */}
          {activePoint && (
            <g>
              {compareEnabled && (
                <circle
                  cx={activePoint.x}
                  cy={activePoint.prevY}
                  r={4}
                  fill="#94a3b8"
                />
              )}
              <circle
                cx={activePoint.x}
                cy={activePoint.curY}
                r={6}
                fill="#ffffff"
                stroke="#2563eb"
                strokeWidth={3}
              />
            </g>
          )}

          {/* Hover trigger columns */}
          {points.map((pt, i) => {
            const colW = chartW / points.length;
            return (
              <rect
                key={`trigger-${i}`}
                x={pt.x - colW / 2}
                y={padTop}
                width={colW}
                height={chartH}
                fill="transparent"
                className="cursor-pointer"
                onMouseEnter={() => setHoverIndex(i)}
              />
            );
          })}

          {/* X-axis Labels */}
          {xTickIndices.map((idx) => {
            const pt = points[idx];
            if (!pt) return null;
            return (
              <text
                key={`xtick-${idx}`}
                x={pt.x}
                y={padTop + chartH + 18}
                textAnchor="middle"
                className="fill-slate-400 dark:fill-slate-500 font-mono text-[10px] tabular-nums font-medium"
              >
                {formatDateLabel(pt.date)}
              </text>
            );
          })}
        </svg>

        {/* Floating Tooltip InSales Card */}
        {activePoint && (
          <div
            className="pointer-events-none absolute z-20 rounded-lg border border-slate-200 bg-white/95 px-3 py-2 text-slate-800 shadow-lg backdrop-blur dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-100 transition-all duration-75"
            style={{
              left: `${(activePoint.x / svgWidth) * 100}%`,
              top: `${Math.max(10, (activePoint.curY / svgHeight) * 100 - 42)}%`,
              transform: "translate(-50%, -100%)",
            }}
          >
            <div className="font-mono text-[10px] font-semibold text-slate-400 dark:text-slate-500">
              {activePoint.date} (День {activePoint.dayIndex})
            </div>
            <div className="mt-1 flex items-center justify-between gap-4 text-xs font-bold text-blue-600 dark:text-blue-400">
              <span>{currentPeriodLabel}:</span>
              <span className="font-mono tabular-nums">{formatVal(activePoint.curVal)}</span>
            </div>
            {compareEnabled && (
              <div className="mt-0.5 flex items-center justify-between gap-4 text-[11px] text-slate-500 dark:text-slate-400">
                <span>{previousPeriodLabel}:</span>
                <span className="font-mono tabular-nums">{formatVal(activePoint.prevVal)}</span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
