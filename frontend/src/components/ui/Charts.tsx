import { useState, type ReactNode } from "react";

export interface DistributionSegment {
  key: string;
  label: string;
  value: number;
  color: string;
}

export interface DistributionBarChartProps {
  segments: DistributionSegment[];
  emptyLabel?: string;
  unitLabel?: string;
}

export function DistributionBarChart({
  segments,
  emptyLabel = "No recorded items yet.",
  unitLabel = "items",
}: DistributionBarChartProps) {
  const total = segments.reduce((acc, item) => acc + Math.max(0, item.value), 0);

  if (total === 0) {
    return (
      <div className="rounded-xl border border-dashed border-[#E3E8EF] bg-[#F5F7FA]/60 px-4 py-5 text-center text-xs font-medium text-[#667085]">
        {emptyLabel}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div
        className="flex h-3 w-full overflow-hidden rounded-full bg-[#F5F7FA] ring-1 ring-inset ring-[#E3E8EF]"
        role="img"
        aria-label={`Distribution across ${total} ${unitLabel}`}
      >
        {segments.map((seg) => {
          if (seg.value <= 0) return null;
          const pct = (seg.value / total) * 100;
          return (
            <div
              key={seg.key}
              style={{ width: `${pct}%`, backgroundColor: seg.color }}
              title={`${seg.label}: ${seg.value} (${Math.round(pct)}%)`}
              className="h-full transition-all duration-300 first:rounded-l-full last:rounded-r-full"
            />
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {segments.map((seg) => {
          const pct = total > 0 ? Math.round((seg.value / total) * 100) : 0;
          return (
            <div
              key={seg.key}
              className="flex items-center justify-between rounded-xl border border-[#E3E8EF] bg-[#F5F7FA]/50 px-3 py-2"
            >
              <span className="flex items-center gap-2 text-xs font-medium text-[#667085] min-w-0">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: seg.color }}
                  aria-hidden="true"
                />
                <span className="truncate">{seg.label}</span>
              </span>
              <span className="text-xs font-bold text-[#17243A] tabular-nums ml-2 shrink-0">
                {seg.value} <span className="font-medium text-[#667085]">({pct}%)</span>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export interface ProgressMetricBarProps {
  label: string;
  value: number;
  max: number;
  color?: string;
  rightText?: string;
}

export function ProgressMetricBar({
  label,
  value,
  max,
  color = "#2563EB",
  rightText,
}: ProgressMetricBarProps) {
  const safeMax = Math.max(max, 0);
  const pct = safeMax > 0 ? Math.min(100, Math.round((value / safeMax) * 100)) : 0;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-medium text-[#17243A] truncate">{label}</span>
        <span className="font-semibold text-[#667085] tabular-nums shrink-0">
          {rightText ?? `${value} / ${max} (${pct}%)`}
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-[#F5F7FA] ring-1 ring-inset ring-[#E3E8EF]">
        <div
          className="h-full rounded-full transition-all duration-300"
          style={{ width: `${pct}%`, backgroundColor: color }}
        />
      </div>
    </div>
  );
}

export interface KpiStatCardProps {
  label: string;
  value: string | number;
  helper: string;
  icon: ReactNode;
  accent?: "navy" | "blue" | "teal" | "violet" | "success" | "warning" | "error";
  badgeText?: string;
}

const ACCENT_MAP: Record<
  NonNullable<KpiStatCardProps["accent"]>,
  { iconBox: string; bar: string; badge: string }
> = {
  navy: {
    iconBox: "bg-[#142B55]/8 text-[#142B55] border-[#142B55]/15",
    bar: "bg-[#142B55]",
    badge: "text-[#142B55] bg-[#142B55]/8",
  },
  blue: {
    iconBox: "bg-[#2563EB]/10 text-[#2563EB] border-[#2563EB]/20",
    bar: "bg-[#2563EB]",
    badge: "text-[#1D4ED8] bg-[#2563EB]/10",
  },
  teal: {
    iconBox: "bg-[#168C83]/10 text-[#168C83] border-[#168C83]/20",
    bar: "bg-[#168C83]",
    badge: "text-[#0F6E67] bg-[#168C83]/10",
  },
  violet: {
    iconBox: "bg-[#7057D9]/10 text-[#7057D9] border-[#7057D9]/20",
    bar: "bg-[#7057D9]",
    badge: "text-[#5B42C4] bg-[#7057D9]/10",
  },
  success: {
    iconBox: "bg-[#ECFDF3] text-[#168653] border-[#ABEFC6]",
    bar: "bg-[#168653]",
    badge: "text-[#168653] bg-[#ECFDF3]",
  },
  warning: {
    iconBox: "bg-[#FEF7EC] text-[#D18A27] border-[#F7D7A2]",
    bar: "bg-[#D18A27]",
    badge: "text-[#B37218] bg-[#FEF7EC]",
  },
  error: {
    iconBox: "bg-[#FEF2F2] text-[#D64545] border-[#FECACA]",
    bar: "bg-[#D64545]",
    badge: "text-[#D64545] bg-[#FEF2F2]",
  },
};

export interface TransactionActivityPoint {
  bucket_key: string;
  label: string;
  count: number;
  claimed_amount_total: string;
}

export interface TransactionActivityBarChartProps {
  points: TransactionActivityPoint[];
  range: "7d" | "30d" | "90d" | "12m";
  onRangeChange: (next: "7d" | "30d" | "90d" | "12m") => void;
  loading?: boolean;
}

export function TransactionActivityBarChart({
  points,
  range,
  onRangeChange,
  loading = false,
}: TransactionActivityBarChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const ranges: Array<{ key: "7d" | "30d" | "90d" | "12m"; label: string }> = [
    { key: "7d", label: "7D" },
    { key: "30d", label: "30D" },
    { key: "90d", label: "90D" },
    { key: "12m", label: "12M" },
  ];

  const totalCreated = points.reduce((acc, p) => acc + p.count, 0);
  const peak = Math.max(4, ...points.map((p) => p.count));
  const step = Math.max(1, Math.ceil(peak / 4));
  const maxY = step * 4;
  const ticks = [0, step, step * 2, step * 3, maxY];

  const svgWidth = 680;
  const svgHeight = 205;
  const padLeft = 36;
  const padRight = 16;
  const padTop = 18;
  const padBottom = 30;
  const plotW = svgWidth - padLeft - padRight;
  const plotH = svgHeight - padTop - padBottom;
  const denom = Math.max(points.length - 1, 1);
  const getX = (idx: number) => padLeft + (idx / denom) * plotW;
  const getY = (val: number) => padTop + plotH - (val / maxY) * plotH;
  const labelStep = points.length <= 8 ? 1 : points.length <= 14 ? 2 : 5;

  const coords = points.map((pt, idx) => ({ x: getX(idx), y: getY(pt.count), pt }));
  let wavePath = "";
  if (coords.length === 1) {
    wavePath = `M ${coords[0]!.x.toFixed(1)} ${coords[0]!.y.toFixed(1)}`;
  } else if (coords.length > 1) {
    wavePath = `M ${coords[0]!.x.toFixed(1)} ${coords[0]!.y.toFixed(1)}`;
    for (let i = 1; i < coords.length; i++) {
      const prev = coords[i - 1]!;
      const curr = coords[i]!;
      const cx = (prev.x + curr.x) / 2;
      wavePath += ` C ${cx.toFixed(1)} ${prev.y.toFixed(1)}, ${cx.toFixed(1)} ${curr.y.toFixed(1)}, ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
    }
  }
  const areaPath =
    coords.length > 1
      ? `${wavePath} L ${coords[coords.length - 1]!.x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${coords[0]!.x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
      : "";
  const hovered = hoverIdx !== null && coords[hoverIdx] ? coords[hoverIdx]! : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-medium text-[#64748B]">
          <span className="h-2.5 w-2.5 rounded-full bg-[#2563EB]" aria-hidden="true" />
          <span>
            {totalCreated} payment claim{totalCreated === 1 ? "" : "s"} created in window
          </span>
        </div>
        <div
          role="group"
          aria-label="Transaction activity range"
          className="inline-flex rounded-xl border border-[#E2EAF3] bg-[#F5F9FE] p-0.5"
        >
          {ranges.map((r) => (
            <button
              key={r.key}
              type="button"
              onClick={() => {
                setHoverIdx(null);
                onRangeChange(r.key);
              }}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                range === r.key
                  ? "bg-[#2563EB] text-white shadow-2xs"
                  : "text-[#64748B] hover:text-[#172B4D]"
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {totalCreated === 0 && !loading ? (
        <div className="rounded-xl border border-dashed border-[#E2EAF3] bg-[#F5F9FE] px-4 py-8 text-center text-xs text-[#64748B]">
          No payment claim transactions recorded in this window. Activity waves reflect actual claim creation timestamps only.
        </div>
      ) : (
        <div className="relative w-full overflow-x-auto">
          <svg
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            role="img"
            aria-label="Transaction activity over time"
            className="h-44 w-full min-w-[440px] select-none"
            onMouseLeave={() => setHoverIdx(null)}
          >
            <defs>
              <linearGradient id="supplier-txn-wave" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#60A5FA" stopOpacity="0.34" />
                <stop offset="100%" stopColor="#2563EB" stopOpacity="0.02" />
              </linearGradient>
            </defs>
            {ticks.map((tick) => {
              const y = padTop + plotH - (tick / maxY) * plotH;
              return (
                <g key={tick}>
                  <line
                    x1={padLeft}
                    x2={svgWidth - padRight}
                    y1={y}
                    y2={y}
                    stroke="#E2EAF3"
                    strokeDasharray={tick === 0 ? undefined : "3 4"}
                  />
                  <text x={padLeft - 8} y={y + 4} textAnchor="end" fontSize="10" fill="#64748B">
                    {tick}
                  </text>
                </g>
              );
            })}
            {areaPath ? <path d={areaPath} fill="url(#supplier-txn-wave)" /> : null}
            {wavePath ? (
              <path
                d={wavePath}
                fill="none"
                stroke="#2563EB"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ) : null}
            {coords.map(({ x, y, pt }, idx) => (
              <g key={pt.bucket_key}>
                {hoverIdx === idx ? (
                  <>
                    <line
                      x1={x}
                      x2={x}
                      y1={padTop}
                      y2={padTop + plotH}
                      stroke="#60A5FA"
                      strokeDasharray="3 3"
                    />
                    <circle cx={x} cy={y} r="8" fill="#60A5FA" fillOpacity="0.22" />
                    <circle cx={x} cy={y} r="4.5" fill="#FFFFFF" stroke="#2563EB" strokeWidth="2.5" />
                  </>
                ) : pt.count > 0 && coords.length <= 14 ? (
                  <circle cx={x} cy={y} r="3" fill="#FFFFFF" stroke="#2563EB" strokeWidth="2" />
                ) : null}
                {(idx % labelStep === 0 || idx === points.length - 1) ? (
                  <text x={x} y={svgHeight - 8} textAnchor="middle" fontSize="10" fill="#64748B">
                    {pt.label}
                  </text>
                ) : null}
                <rect
                  x={x - plotW / Math.max(points.length, 1) / 2}
                  y={padTop}
                  width={Math.max(8, plotW / Math.max(points.length, 1))}
                  height={plotH}
                  fill="transparent"
                  onMouseEnter={() => setHoverIdx(idx)}
                />
              </g>
            ))}
          </svg>
          {hovered && hoverIdx !== null ? (
            <div
              role="status"
              className="pointer-events-none absolute top-2 z-10 rounded-xl border border-[#DBEAFE] bg-white/95 px-3 py-2 text-xs shadow-md"
              style={{
                left: `${Math.min(72, Math.max(6, (hoverIdx / denom) * 76))}%`,
              }}
            >
              <p className="font-bold text-[#172B4D]">{hovered.pt.label}</p>
              <p className="text-[#64748B] tabular-nums">
                <strong className="text-[#2563EB]">{hovered.pt.count}</strong> claim(s) · INR{" "}
                {hovered.pt.claimed_amount_total}
              </p>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

export function KpiStatCard({
  label,
  value,
  helper,
  icon,
  accent = "navy",
  badgeText,
}: KpiStatCardProps) {
  const style = ACCENT_MAP[accent];

  return (
    <div className="relative overflow-hidden rounded-2xl border border-[#E2EAF3] bg-white p-5 shadow-[0_1px_2px_rgba(23,43,77,0.04)] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#60A5FA]/60 hover:shadow-[0_8px_20px_rgba(37,99,235,0.08)]">
      <div className={`absolute inset-x-0 top-0 h-0.5 ${style.bar}`} aria-hidden="true" />
      <div className="flex items-start justify-between gap-3">
        <span className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">{label}</span>
        <span
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${style.iconBox}`}
          aria-hidden="true"
        >
          {icon}
        </span>
      </div>
      <div className="mt-3 flex items-baseline justify-between gap-2">
        <p className="text-2xl font-bold tracking-tight text-[#172B4D] tabular-nums">{value}</p>
        {badgeText ? (
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${style.badge}`}>
            {badgeText}
          </span>
        ) : null}
      </div>
      <p className="mt-1.5 text-xs text-[#64748B]">{helper}</p>
    </div>
  );
}
