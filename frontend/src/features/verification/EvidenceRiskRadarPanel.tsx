import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Radar,
  ShieldAlert,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  Skeleton,
  type BadgeTone,
} from "@/components/ui";
import { ApiRequestError, getRiskRadar } from "@/lib/api";
import { formatCurrency } from "@/lib/formatters";
import type { RiskRadarCategoryKey, RiskRadarResponse, RiskSeverity } from "@/types/api";

function severityTone(severity: RiskSeverity): BadgeTone {
  switch (severity) {
    case "critical":
    case "high":
      return "red";
    case "medium":
      return "amber";
    default:
      return "blue";
  }
}

export function EvidenceRiskRadarPanel() {
  const [data, setData] = useState<RiskRadarResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<RiskRadarCategoryKey | "all">("all");

  const loadRadar = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getRiskRadar();
      setData(res);
    } catch (err) {
      setError(
        err instanceof ApiRequestError
          ? err.message
          : "Unable to load Evidence Risk Radar.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRadar();
  }, [loadRadar]);

  const filteredRisks = useMemo(() => {
    if (!data) return [];
    if (selectedCategory === "all") return data.risk_items;
    return data.risk_items.filter((item) => item.category === selectedCategory);
  }, [data, selectedCategory]);

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Skeleton className="h-24 rounded-2xl" />
          <Skeleton className="h-24 rounded-2xl" />
          <Skeleton className="h-24 rounded-2xl" />
          <Skeleton className="h-24 rounded-2xl" />
        </div>
        <Skeleton className="h-64 rounded-2xl" />
      </div>
    );
  }

  if (error) {
    return (
      <AlertBanner
        tone="error"
        title="Could not load Evidence Risk Radar"
        description={error}
        action={
          <Button type="button" variant="secondary" size="sm" onClick={() => void loadRadar()}>
            Retry
          </Button>
        }
      />
    );
  }

  if (!data) return null;

  return (
    <div className="space-y-6">
      {/* Portfolio Risk Metrics */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="space-y-1">
            <span className="text-xs font-bold uppercase tracking-wider text-[#64748B]">
              Open Claims At Risk
            </span>
            <p className="text-2xl font-extrabold text-[#172B4D] tabular-nums">
              {data.transactions_at_risk}{" "}
              <span className="text-xs font-medium text-[#64748B]">
                / {data.total_open_transactions}
              </span>
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-1">
            <span className="text-xs font-bold uppercase tracking-wider text-[#64748B]">
              Active Risk Signals
            </span>
            <p className="text-2xl font-extrabold text-[#D97706] tabular-nums">
              {data.total_risk_signals}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-1">
            <span className="text-xs font-bold uppercase tracking-wider text-[#64748B]">
              Critical / High Severity
            </span>
            <p className="text-2xl font-extrabold text-[#DC2626] tabular-nums">
              {data.critical_or_high_count}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-1">
            <span className="text-xs font-bold uppercase tracking-wider text-[#64748B]">
              Overdue Payment Claims
            </span>
            <p className="text-2xl font-extrabold text-[#172B4D] tabular-nums">
              {data.overdue_claims_count}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Risk Category Radar Filter Cards */}
      <Card>
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Radar className="h-4.5 w-4.5 text-[#2563EB]" aria-hidden="true" />
              <span>Evidence Risk Radar by Category</span>
            </CardTitle>
            <CardDescription>
              Transparent rule-based risk signals across open payment claim dossiers. Click a
              category to filter findings below.
            </CardDescription>
          </div>
          {selectedCategory !== "all" ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setSelectedCategory("all")}
            >
              Show All Categories
            </Button>
          ) : null}
        </CardHeader>

        <CardContent className="space-y-4">
          {data.category_breakdown.length === 0 ? (
            <EmptyState
              icon={CheckCircle2}
              title="No active evidence risks detected"
              description="All active claim documents, verification checks, and extractions are clear."
            />
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {data.category_breakdown.map((cat) => {
                  const active = selectedCategory === cat.category;
                  return (
                    <button
                      key={cat.category}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        setSelectedCategory((prev) =>
                          prev === cat.category ? "all" : cat.category,
                        )
                      }
                      className={`rounded-xl border p-3.5 text-left transition-all cursor-pointer ${
                        active
                          ? "border-[#2563EB] bg-[#EDF5FC] ring-2 ring-[#2563EB]/25"
                          : "border-[#E2EAF3] bg-[#F8FAFC] hover:border-[#60A5FA]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <Badge tone={severityTone(cat.highest_severity)}>
                          {cat.highest_severity.toUpperCase()}
                        </Badge>
                        <span className="text-base font-extrabold text-[#172B4D] tabular-nums">
                          {cat.issue_count}
                        </span>
                      </div>
                      <p className="mt-2 text-xs font-bold text-[#172B4D]">{cat.label}</p>
                      <p className="mt-0.5 text-[11px] text-[#64748B]">
                        Across {cat.affected_transactions_count} claim
                        {cat.affected_transactions_count === 1 ? "" : "s"}
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="space-y-2.5">
                {filteredRisks.map((item) => (
                  <div
                    key={item.risk_id}
                    className="flex flex-col justify-between gap-3 rounded-xl border border-[#E2EAF3] bg-white p-3.5 sm:flex-row sm:items-start"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={severityTone(item.severity)}>
                          {item.severity.toUpperCase()}
                        </Badge>
                        <Badge tone="navy">{item.category_label}</Badge>
                        <span className="font-mono text-xs font-bold text-[#2563EB]">
                          {item.transaction_code}
                        </span>
                        <span className="text-xs font-semibold text-[#64748B] tabular-nums">
                          {item.buyer_name} ·{" "}
                          {formatCurrency(item.claimed_amount, item.currency)}
                        </span>
                      </div>
                      <p className="text-xs font-bold text-[#172B4D]">{item.title}</p>
                      <p className="text-xs text-[#475569]">{item.evidence_detail}</p>
                      <p className="text-[11px] font-medium text-[#0D8A85]">
                        Suggested resolution: {item.suggested_resolution}
                      </p>
                    </div>

                    <Link
                      to={item.target_url}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#E2EAF3] bg-[#F5F9FE] px-3 py-1.5 text-xs font-bold text-[#172B4D] hover:border-[#2563EB] hover:text-[#2563EB]"
                    >
                      <span>Resolve</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                ))}
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Payment Delay Intelligence */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <CalendarClock className="h-4.5 w-4.5 text-[#D97706]" aria-hidden="true" />
            <span>Payment Delay Intelligence</span>
          </CardTitle>
          <CardDescription>{data.disclaimer}</CardDescription>
        </CardHeader>
        <CardContent>
          {data.payment_delay_blockers.length === 0 ? (
            <EmptyState
              icon={ShieldAlert}
              title="No documented payment blockers"
              description="No open claims currently show overdue invoice dates, overdue follow-ups, or unresolved evidence discrepancies."
            />
          ) : (
            <div className="space-y-3">
              {data.payment_delay_blockers.map((blocker) => (
                <div
                  key={blocker.transaction_id}
                  className="rounded-xl border border-[#E2EAF3] bg-[#F8FAFC] p-4 space-y-2.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={severityTone(blocker.severity)}>
                          {blocker.severity.toUpperCase()}
                        </Badge>
                        <Link
                          to={blocker.target_url}
                          className="font-mono text-xs font-bold text-[#2563EB] hover:underline"
                        >
                          {blocker.transaction_code}
                        </Link>
                        <span className="text-xs font-bold text-[#172B4D]">
                          {blocker.buyer_name}
                        </span>
                        <span className="text-xs font-semibold text-[#172B4D] tabular-nums">
                          {formatCurrency(blocker.claimed_amount, blocker.currency)}
                        </span>
                        {blocker.days_past_due > 0 ? (
                          <Badge tone="red">
                            <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                            <span>{blocker.days_past_due}d past due</span>
                          </Badge>
                        ) : null}
                      </div>
                      <p className="text-xs text-[#475569]">{blocker.explanation}</p>
                    </div>

                    <Link
                      to={blocker.target_url}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                    >
                      <span>Inspect Case</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </div>

                  <ul className="flex flex-wrap gap-1.5">
                    {blocker.blocker_reasons.map((reason, idx) => (
                      <li
                        key={idx}
                        className="rounded-lg border border-[#E2EAF3] bg-white px-2.5 py-1 text-[11px] text-[#475569]"
                      >
                        {reason}
                      </li>
                    ))}
                  </ul>

                  <p className="text-[11px] font-semibold text-[#0D8A85]">
                    Next step: {blocker.recommended_action}
                  </p>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
