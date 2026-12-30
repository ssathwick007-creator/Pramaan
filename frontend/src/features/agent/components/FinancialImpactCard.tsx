import { Badge } from "@/components/ui";
import type { AgentFinancialImpact } from "@/types/api";

export interface FinancialImpactCardProps {
  impact: AgentFinancialImpact;
}

export function FinancialImpactCard({ impact }: FinancialImpactCardProps) {
  const hasVariance =
    impact.sufficient_evidence &&
    impact.total_monetary_variance !== null &&
    impact.items.length > 0;

  return (
    <section
      aria-label="Financial Impact"
      className={`rounded-xl border p-3.5 text-xs space-y-2.5 ${
        hasVariance
          ? "border-[#FCA5A5] bg-[#FEF2F2]/40"
          : impact.sufficient_evidence
            ? "border-[#E2EAF3] bg-[#F5F9FE]"
            : "border-[#FDE68A] bg-[#FFFBEB]/60"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#64748B]">
          Financial Impact
        </span>
        {impact.sufficient_evidence ? (
          <Badge tone={hasVariance ? "error" : "success"}>
            {impact.total_monetary_variance
              ? `Monetary Variance: ${impact.total_monetary_variance}`
              : "Quantified"}
          </Badge>
        ) : (
          <Badge tone="warning">Insufficient Financial Evidence</Badge>
        )}
      </div>

      <p className="leading-relaxed text-[#172B4D]">{impact.summary}</p>

      {impact.items.length > 0 ? (
        <div className="space-y-2">
          {impact.items.map((item, idx) => (
            <div
              key={`${item.label}-${idx}`}
              className="rounded-lg border border-[#E2EAF3] bg-white px-3 py-2 text-[11px] space-y-1"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-[#172B4D]">{item.label}</strong>
                <strong className="font-mono text-[#DC2626] tabular-nums">
                  {item.difference_amount}
                </strong>
              </div>
              {item.expected_amount || item.actual_amount ? (
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[#64748B] tabular-nums">
                  {item.expected_amount ? (
                    <span>
                      Expected: <strong className="text-[#172B4D]">{item.expected_amount}</strong>
                    </span>
                  ) : null}
                  {item.actual_amount ? (
                    <span>
                      Actual: <strong className="text-[#172B4D]">{item.actual_amount}</strong>
                    </span>
                  ) : null}
                </div>
              ) : null}
              <p className="text-[#475569]">{item.explanation}</p>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}
