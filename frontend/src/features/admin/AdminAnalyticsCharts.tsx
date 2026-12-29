import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui";
import type {
  AdminDistributionSegment,
  AdminDocProcessingPoint,
  AdminGrowthSeriesPoint,
  AdminOverviewRange,
  AdminPeriodDeltas,
  AdminSystemPerformancePoint,
} from "@/types/api";

const RANGE_OPTIONS: Array<{ key: AdminOverviewRange; label: string }> = [
  { key: "7d", label: "Last 7 Days" },
  { key: "30d", label: "Last 30 Days" },
  { key: "90d", label: "Last 90 Days" },
  { key: "12m", label: "Last 12 Months" },
];

type SeriesKey = "workspaces" | "users" | "transactions" | "documents";

const GROWTH_SERIES_META: Array<{ key: SeriesKey; label: string; color: string }> = [
  { key: "workspaces", label: "Workspaces", color: "#172B4D" },
  { key: "users", label: "Users", color: "#2563EB" },
  { key: "transactions", label: "Claim Transactions", color: "#0F9F9A" },
  { key: "documents", label: "Evidence Documents", color: "#60A5FA" },
];

function buildClampedSplinePath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0]!.x.toFixed(1)} ${points[0]!.y.toFixed(1)}`;
  // Horizontal-tangent cubic Bezier stays strictly within [min(prev.y, curr.y), max(prev.y, curr.y)]
  // so flat zero segments remain horizontal on the baseline without overshoot.
  let d = `M ${points[0]!.x.toFixed(1)} ${points[0]!.y.toFixed(1)}`;
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1]!;
    const curr = points[i]!;
    const cx = (prev.x + curr.x) / 2;
    d += ` C ${cx.toFixed(1)} ${prev.y.toFixed(1)}, ${cx.toFixed(1)} ${curr.y.toFixed(1)}, ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
  }
  return d;
}

function computeIntegerTicks(peak: number): { maxY: number; ticks: number[] } {
  const safePeak = Math.max(4, peak);
  const step = Math.max(1, Math.ceil(safePeak / 4));
  const maxY = step * 4;
  return { maxY, ticks: [0, step, step * 2, step * 3, maxY] };
}

export function PlatformActivityChart({
  series,
  range,
  onRangeChange,
  periodDeltas,
  loading = false,
}: {
  series: AdminGrowthSeriesPoint[];
  range: AdminOverviewRange;
  onRangeChange: (next: AdminOverviewRange) => void;
  periodDeltas?: AdminPeriodDeltas | null;
  loading?: boolean;
}) {
  const [visible, setVisible] = useState<Record<SeriesKey, boolean>>({
    workspaces: true,
    users: true,
    transactions: true,
    documents: true,
  });
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const activeSeriesMeta = GROWTH_SERIES_META.filter((m) => visible[m.key]);

  const totals = useMemo(() => {
    return series.reduce(
      (acc, pt) => ({
        workspaces: acc.workspaces + pt.workspaces,
        users: acc.users + pt.users,
        transactions: acc.transactions + pt.transactions,
        documents: acc.documents + pt.documents,
      }),
      { workspaces: 0, users: 0, transactions: 0, documents: 0 },
    );
  }, [series]);

  const hasAnyData =
    totals.workspaces + totals.users + totals.transactions + totals.documents > 0;

  const svgWidth = 760;
  const svgHeight = 250;
  const padLeft = 40;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 34;
  const plotW = svgWidth - padLeft - padRight;
  const plotH = svgHeight - padTop - padBottom;

  const { maxY, ticks: yTicks } = useMemo(() => {
    let peak = 0;
    for (const pt of series) {
      for (const m of activeSeriesMeta) {
        if (pt[m.key] > peak) peak = pt[m.key];
      }
    }
    return computeIntegerTicks(peak);
  }, [series, activeSeriesMeta]);

  const xDenominator = Math.max(series.length - 1, 1);

  const getX = (idx: number) => padLeft + (idx / xDenominator) * plotW;
  const getY = (val: number) => padTop + plotH - (val / maxY) * plotH;

  const xLabelStep = series.length <= 8 ? 1 : series.length <= 14 ? 2 : 5;
  const activeHoverPoint =
    hoverIdx !== null && series[hoverIdx] ? series[hoverIdx] : null;

  const escapeCsvCell = (value: string | number): string => {
    const raw = String(value);
    const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return `"${neutralized.replace(/"/g, '""')}"`;
  };

  const handleDownloadCsv = () => {
    if (series.length === 0) return;
    const header = "bucket,label,workspaces,users,transactions,documents";
    const rows = series.map((p) =>
      [
        escapeCsvCell(p.bucket_key),
        escapeCsvCell(p.label),
        p.workspaces,
        p.users,
        p.transactions,
        p.documents,
      ].join(","),
    );
    const blob = new Blob([[header, ...rows].join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `pramaan-platform-growth-${range}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <Card>
      <CardHeader className="space-y-3 border-b border-[#E3E8EF]">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <CardTitle>Platform Activity &amp; Growth Analytics</CardTitle>
            <CardDescription>
              Persisted workspace registrations, user signups, claim transactions, and evidence uploads over time.
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Analytics time range"
              className="inline-flex rounded-xl border border-[#E2EAF3] bg-[#F5F9FE] p-1"
            >
              {RANGE_OPTIONS.map((opt) => {
                const active = range === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => onRangeChange(opt.key)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                      active
                        ? "bg-[#2563EB] text-white shadow-2xs"
                        : "text-[#64748B] hover:text-[#172B4D]"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={handleDownloadCsv}
              disabled={series.length === 0}
              className="inline-flex h-8.5 items-center gap-1.5 rounded-xl border border-[#E2EAF3] bg-white px-3 text-xs font-semibold text-[#172B4D] hover:bg-[#EDF5FC] hover:text-[#2563EB] disabled:opacity-45 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        {/* Interactive Legend */}
        <div className="flex flex-wrap items-center gap-2">
          {GROWTH_SERIES_META.map((item) => {
            const on = visible[item.key];
            return (
              <button
                key={item.key}
                type="button"
                aria-pressed={on}
                onClick={() =>
                  setVisible((prev) => ({ ...prev, [item.key]: !prev[item.key] }))
                }
                className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold transition-all cursor-pointer ${
                  on
                    ? "border-[#CBD5E1] bg-white text-[#17243A]"
                    : "border-[#E3E8EF] bg-[#F8FAFC] text-[#98A2B3] opacity-65"
                }`}
              >
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: item.color }}
                  aria-hidden="true"
                />
                <span>{item.label}</span>
                <span className="font-mono text-[11px] tabular-nums text-[#667085]">
                  {totals[item.key]}
                </span>
              </button>
            );
          })}
        </div>
      </CardHeader>

      <CardContent className="pt-5">
        {!hasAnyData && !loading ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#E3E8EF] bg-[#F8FAFC] px-6 py-12 text-center">
            <p className="text-sm font-bold text-[#17243A]">
              No activity recorded in this time window
            </p>
            <p className="mt-1 max-w-md text-xs text-[#667085]">
              Platform activity charts reflect actual database timestamps only. Switch to a wider window or wait for workspace activity to appear.
            </p>
          </div>
        ) : (
          <div className="relative space-y-3">
            <div className="w-full overflow-x-auto">
              <svg
                viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                role="img"
                aria-label="Platform Activity and Growth Analytics chart"
                className="h-56 w-full min-w-[520px] select-none"
                onMouseLeave={() => setHoverIdx(null)}
              >
                <defs>
                  {GROWTH_SERIES_META.map((m) => (
                    <linearGradient
                      key={m.key}
                      id={`grad-${m.key}`}
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <stop offset="0%" stopColor={m.color} stopOpacity="0.16" />
                      <stop offset="100%" stopColor={m.color} stopOpacity="0.0" />
                    </linearGradient>
                  ))}
                </defs>

                {/* Horizontal Grid & Y Labels */}
                {yTicks.map((tick) => {
                  const y = getY(tick);
                  return (
                    <g key={tick}>
                      <line
                        x1={padLeft}
                        x2={svgWidth - padRight}
                        y1={y}
                        y2={y}
                        stroke="#E3E8EF"
                        strokeDasharray={tick === 0 ? undefined : "3 4"}
                      />
                      <text
                        x={padLeft - 8}
                        y={y + 4}
                        textAnchor="end"
                        fontSize="10"
                        fill="#667085"
                      >
                        {tick}
                      </text>
                    </g>
                  );
                })}

                {/* X-axis Labels */}
                {series.map((pt, idx) => {
                  if (idx % xLabelStep !== 0 && idx !== series.length - 1) return null;
                  return (
                    <text
                      key={pt.bucket_key}
                      x={getX(idx)}
                      y={svgHeight - 10}
                      textAnchor="middle"
                      fontSize="10"
                      fill="#667085"
                    >
                      {pt.label}
                    </text>
                  );
                })}

                {/* Monotone Clamped Cubic Bezier Curves + Subtle Gradient Area Fills */}
                {activeSeriesMeta.map((m) => {
                  const coords = series.map((pt, idx) => ({
                    x: getX(idx),
                    y: getY(pt[m.key]),
                    val: pt[m.key],
                  }));
                  const linePath = buildClampedSplinePath(coords);
                  const areaPath =
                    coords.length > 0
                      ? `${linePath} L ${coords[coords.length - 1]!.x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${coords[0]!.x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
                      : "";
                  return (
                    <g key={m.key} className="transition-opacity duration-200">
                      {areaPath ? (
                        <path d={areaPath} fill={`url(#grad-${m.key})`} />
                      ) : null}
                      {linePath ? (
                        <path
                          d={linePath}
                          fill="none"
                          stroke={m.color}
                          strokeWidth="2.25"
                          strokeLinejoin="round"
                          strokeLinecap="round"
                        />
                      ) : null}
                      {coords.map((c, idx) =>
                        hoverIdx === idx ? (
                          <g key={idx}>
                            <circle cx={c.x} cy={c.y} r="8" fill={m.color} fillOpacity="0.16" />
                            <circle
                              cx={c.x}
                              cy={c.y}
                              r="4.25"
                              fill="#FFFFFF"
                              stroke={m.color}
                              strokeWidth="2.5"
                            />
                          </g>
                        ) : c.val > 0 && series.length <= 14 ? (
                          <circle
                            key={idx}
                            cx={c.x}
                            cy={c.y}
                            r="2.75"
                            fill="#FFFFFF"
                            stroke={m.color}
                            strokeWidth="2"
                          />
                        ) : null,
                      )}
                    </g>
                  );
                })}

                {/* Hover guide line */}
                {hoverIdx !== null && series[hoverIdx] ? (
                  <line
                    x1={getX(hoverIdx)}
                    x2={getX(hoverIdx)}
                    y1={padTop}
                    y2={padTop + plotH}
                    stroke="#64748B"
                    strokeDasharray="3 3"
                  />
                ) : null}

                {/* Hover hit columns */}
                {series.map((pt, idx) => {
                  const colW = plotW / Math.max(series.length, 1);
                  return (
                    <rect
                      key={pt.bucket_key}
                      x={getX(idx) - colW / 2}
                      y={padTop}
                      width={Math.max(colW, 8)}
                      height={plotH}
                      fill="transparent"
                      onMouseEnter={() => setHoverIdx(idx)}
                    />
                  );
                })}
              </svg>

              {/* Floating Hover Tooltip */}
              {activeHoverPoint && hoverIdx !== null ? (
                <div
                  role="status"
                  className="pointer-events-none absolute top-2 z-10 min-w-44 rounded-xl border border-[#CBD5E1] bg-white/95 p-3 text-xs shadow-lg backdrop-blur-xs transition-all duration-150"
                  style={{
                    left: `${Math.min(72, Math.max(4, (hoverIdx / Math.max(series.length - 1, 1)) * 78))}%`,
                  }}
                >
                  <p className="mb-1.5 font-bold text-[#172B4D]">{activeHoverPoint.label}</p>
                  <div className="space-y-1 tabular-nums">
                    {activeSeriesMeta.map((m) => (
                      <div key={m.key} className="flex items-center justify-between gap-4">
                        <span className="flex items-center gap-1.5 text-[#475569]">
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: m.color }}
                            aria-hidden="true"
                          />
                          {m.label}
                        </span>
                        <span className="font-bold text-[#17243A]">{activeHoverPoint[m.key]}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>

            {/* Live Period Totals & Honest Delta Strip */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2EAF3] bg-[#F5F9FE] px-3.5 py-2 text-xs">
              <span className="font-bold text-[#172B4D]">
                {activeHoverPoint
                  ? `Selected: ${activeHoverPoint.label}`
                  : `Period Totals (${RANGE_OPTIONS.find((r) => r.key === range)?.label})`}
              </span>
              <div className="flex flex-wrap items-center gap-4 tabular-nums">
                {GROWTH_SERIES_META.map((m) => {
                  const deltaKey = m.key === "workspaces" ? "businesses_pct" : (`${m.key}_pct` as keyof AdminPeriodDeltas);
                  const deltaVal = periodDeltas?.[deltaKey];
                  return (
                    <span key={m.key} className="inline-flex items-center gap-1.5 text-[#475569]">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: m.color }}
                        aria-hidden="true"
                      />
                      <span>{m.label}:</span>
                      <strong className="text-[#17243A]">
                        {activeHoverPoint ? activeHoverPoint[m.key] : totals[m.key]}
                      </strong>
                      {!activeHoverPoint && typeof deltaVal === "number" ? (
                        <span
                          className={`rounded px-1.5 py-0.2 text-[10px] font-semibold ${
                            deltaVal >= 0
                              ? "bg-[#ECFDF3] text-[#168653]"
                              : "bg-[#FEF2F2] text-[#D64545]"
                          }`}
                        >
                          {deltaVal > 0 ? `+${deltaVal}%` : `${deltaVal}%`}
                        </span>
                      ) : null}
                    </span>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

const COLOR_BY_SEGMENT_KEY: Record<string, string> = {
  active: "#16A34A",
  verified: "#16A34A",
  attention_required: "#D97706",
  mismatch_detected: "#DC2626",
  suspended: "#DC2626",
  incomplete_evidence: "#60A5FA",
  super_admin: "#2563EB",
  unverified: "#94A3B8",
  purchase_order: "#172B4D",
  tax_invoice: "#2563EB",
  delivery_challan: "#0F9F9A",
  goods_receipt_note: "#60A5FA",
  other: "#64748B",
  owner: "#172B4D",
  admin: "#2563EB",
  member: "#0F9F9A",
};

const DONUT_PALETTE = ["#2563EB", "#60A5FA", "#0F9F9A", "#16A34A", "#D97706", "#172B4D"];

export function CompactDonutCard({
  title,
  segments,
  emptyLabel = "No records yet",
}: {
  title: string;
  segments: AdminDistributionSegment[];
  emptyLabel?: string;
}) {
  const total = segments.reduce((sum, s) => sum + Math.max(0, s.value), 0);
  const nonZero = segments.filter((s) => s.value > 0);
  const radius = 32;
  const circumference = 2 * Math.PI * radius;

  let offsetAcc = 0;

  return (
    <Card className="h-full">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 pt-2">
        {total === 0 ? (
          <div className="rounded-xl border border-dashed border-[#E3E8EF] bg-[#F8FAFC] px-3 py-6 text-center text-xs text-[#667085]">
            {emptyLabel}
          </div>
        ) : (
          <div className="flex items-center gap-4">
            <svg viewBox="0 0 84 84" className="h-20 w-20 shrink-0" role="img" aria-label={title}>
              <circle
                cx="42"
                cy="42"
                r={radius}
                fill="none"
                stroke="#EEF2F6"
                strokeWidth="10"
              />
              {nonZero.map((seg, idx) => {
                const frac = seg.value / total;
                const dash = frac * circumference;
                const strokeDashoffset = -offsetAcc;
                offsetAcc += dash;
                const segColor =
                  COLOR_BY_SEGMENT_KEY[seg.key] ?? DONUT_PALETTE[idx % DONUT_PALETTE.length];
                return (
                  <circle
                    key={seg.key}
                    cx="42"
                    cy="42"
                    r={radius}
                    fill="none"
                    stroke={segColor}
                    strokeWidth="10"
                    strokeDasharray={`${dash} ${circumference - dash}`}
                    strokeDashoffset={strokeDashoffset}
                    transform="rotate(-90 42 42)"
                  />
                );
              })}
              <text
                x="42"
                y="46"
                textAnchor="middle"
                fontSize="14"
                fontWeight="700"
                fill="#17243A"
              >
                {total}
              </text>
            </svg>

            <ul className="min-w-0 flex-1 space-y-1.5 text-xs">
              {segments.map((seg, idx) => {
                const segColor =
                  seg.value > 0
                    ? (COLOR_BY_SEGMENT_KEY[seg.key] ??
                      DONUT_PALETTE[idx % DONUT_PALETTE.length])
                    : "#CBD5E1";
                const pct = total > 0 ? Math.round((seg.value / total) * 100) : 0;
                return (
                  <li key={seg.key} className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1.5 text-[#475569]">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: segColor }}
                        aria-hidden="true"
                      />
                      <span className="truncate">{seg.label}</span>
                    </span>
                    <span className="shrink-0 font-semibold text-[#17243A] tabular-nums">
                      {seg.value}{" "}
                      <span className="text-[11px] font-normal text-[#667085]">({pct}%)</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function SystemPerformanceMonitoringChart({
  runtimeSeries,
  docSeries,
  avgLatencyMs,
  p95LatencyMs,
}: {
  runtimeSeries: AdminSystemPerformancePoint[];
  docSeries: AdminDocProcessingPoint[];
  avgLatencyMs: number | null | undefined;
  p95LatencyMs: number | null | undefined;
}) {
  const [mode, setMode] = useState<"http" | "processing">("processing");
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const svgWidth = 720;
  const svgHeight = 220;
  const padLeft = 40;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 32;
  const plotW = svgWidth - padLeft - padRight;
  const plotH = svgHeight - padTop - padBottom;

  const activeData =
    mode === "http"
      ? runtimeSeries.map((r) => ({
          label: r.label,
          primary: r.requests,
          secondary: r.client_errors + r.server_errors,
          extra: r.avg_latency_ms !== null ? `${r.avg_latency_ms} ms` : "—",
        }))
      : docSeries.map((d) => ({
          label: d.label,
          primary: d.completed,
          secondary: d.failed,
          extra: `${d.processing} in progress`,
        }));

  const { maxY, ticks: perfYTicks } = computeIntegerTicks(
    Math.max(0, ...activeData.map((d) => Math.max(d.primary, d.secondary))),
  );
  const denom = Math.max(activeData.length - 1, 1);
  const getX = (i: number) => padLeft + (i / denom) * plotW;
  const getY = (v: number) => padTop + plotH - (v / maxY) * plotH;

  const primaryPath = buildClampedSplinePath(
    activeData.map((d, i) => ({ x: getX(i), y: getY(d.primary) })),
  );
  const secondaryPath = buildClampedSplinePath(
    activeData.map((d, i) => ({ x: getX(i), y: getY(d.secondary) })),
  );
  const hovered = hoverIdx !== null && activeData[hoverIdx] ? activeData[hoverIdx] : null;

  return (
    <Card>
      <CardHeader className="border-b border-[#E3E8EF]">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>System Performance Monitoring</CardTitle>
            <CardDescription>
              Real persisted 7-day document extraction activity and uptime-window HTTP request/error/latency telemetry.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="neutral">
              Avg Latency: {typeof avgLatencyMs === "number" ? `${avgLatencyMs} ms` : "Unavailable"}
            </Badge>
            <Badge tone="neutral">
              P95 Latency: {typeof p95LatencyMs === "number" ? `${p95LatencyMs} ms` : "Unavailable"}
            </Badge>
            <div className="inline-flex rounded-xl border border-[#E2EAF3] bg-[#F5F9FE] p-1">
              <button
                type="button"
                onClick={() => {
                  setMode("processing");
                  setHoverIdx(null);
                }}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                  mode === "processing" ? "bg-[#2563EB] text-white" : "text-[#64748B]"
                }`}
              >
                Document Processing (7d)
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("http");
                  setHoverIdx(null);
                }}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                  mode === "http" ? "bg-[#2563EB] text-white" : "text-[#64748B]"
                }`}
              >
                HTTP &amp; Errors (Uptime)
              </button>
            </div>
          </div>
        </div>
      </CardHeader>

      <CardContent className="pt-4">
        {activeData.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#E3E8EF] bg-[#F8FAFC] p-8 text-center text-xs text-[#667085]">
            {mode === "http"
              ? "No HTTP request buckets recorded in the current server uptime window yet."
              : "No document extraction runs recorded over the last 7 days."}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="w-full overflow-x-auto">
              <svg
                viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                role="img"
                aria-label="System Performance Monitoring chart"
                className="h-48 w-full min-w-[480px] select-none"
                onMouseLeave={() => setHoverIdx(null)}
              >
                {perfYTicks.map((t) => (
                  <g key={t}>
                    <line
                      x1={padLeft}
                      x2={svgWidth - padRight}
                      y1={getY(t)}
                      y2={getY(t)}
                      stroke="#E3E8EF"
                      strokeDasharray={t === 0 ? undefined : "3 4"}
                    />
                    <text x={padLeft - 8} y={getY(t) + 4} textAnchor="end" fontSize="10" fill="#667085">
                      {t}
                    </text>
                  </g>
                ))}
                {activeData.map((d, i) => {
                  const step = activeData.length <= 8 ? 1 : 3;
                  if (i % step !== 0 && i !== activeData.length - 1) return null;
                  return (
                    <text
                      key={`${d.label}-${i}`}
                      x={getX(i)}
                      y={svgHeight - 8}
                      textAnchor="middle"
                      fontSize="10"
                      fill="#667085"
                    >
                      {d.label}
                    </text>
                  );
                })}
                {primaryPath ? (
                  <path
                    d={primaryPath}
                    fill="none"
                    stroke="#2563EB"
                    strokeWidth="2.25"
                    strokeLinecap="round"
                  />
                ) : null}
                {secondaryPath ? (
                  <path
                    d={secondaryPath}
                    fill="none"
                    stroke="#DC2626"
                    strokeWidth="2"
                    strokeDasharray="4 3"
                    strokeLinecap="round"
                  />
                ) : null}
                {activeData.map((_, i) => {
                  const colW = plotW / Math.max(activeData.length, 1);
                  return (
                    <rect
                      key={`hit-${i}`}
                      x={getX(i) - colW / 2}
                      y={padTop}
                      width={Math.max(colW, 8)}
                      height={plotH}
                      fill="transparent"
                      onMouseEnter={() => setHoverIdx(i)}
                    />
                  );
                })}
              </svg>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2EAF3] bg-[#F5F9FE] px-3.5 py-2 text-xs">
              <span className="font-semibold text-[#172B4D]">
                {hovered ? `Window: ${hovered.label}` : mode === "http" ? "Current Server Uptime Buckets" : "Last 7 Days Persisted Runs"}
              </span>
              <div className="flex flex-wrap items-center gap-4 tabular-nums">
                <span className="text-[#2563EB] font-semibold">
                  {mode === "http" ? "Requests" : "Completed"}:{" "}
                  {hovered
                    ? hovered.primary
                    : activeData.reduce((s, d) => s + d.primary, 0)}
                </span>
                <span className="text-[#DC2626] font-semibold">
                  {mode === "http" ? "4xx/5xx Errors" : "Failed"}:{" "}
                  {hovered
                    ? hovered.secondary
                    : activeData.reduce((s, d) => s + d.secondary, 0)}
                </span>
                {hovered ? <span className="text-[#667085]">{hovered.extra}</span> : null}
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
