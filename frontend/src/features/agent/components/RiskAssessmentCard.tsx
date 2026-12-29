import { Badge } from "@/components/ui";
import type { AgentRiskAssessment } from "@/types/api";

export interface RiskAssessmentCardProps {
  risk: AgentRiskAssessment;
}

export function RiskAssessmentCard({ risk }: RiskAssessmentCardProps) {
  const isHigh = risk.level === "Critical" || risk.level === "High";
  const isMed = risk.level === "Medium";

  return (
    <section
      aria-label="Risk Assessment"
      className={`flex flex-wrap items-start justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
        isHigh
          ? "border-[#FCA5A5] bg-[#FEF2F2]/55"
          : isMed
            ? "border-[#FDE68A] bg-[#FFFBEB]/60"
            : "border-[#E3EAF2] bg-[#F5F8FC]"
      }`}
    >
      <div className="space-y-0.5 min-w-0 flex-1">
        <p className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#667085]">
          Risk Assessment
        </p>
        <p className="text-[#17243A] leading-relaxed">{risk.rationale}</p>
      </div>
      <Badge tone={isHigh ? "error" : isMed ? "warning" : "success"}>
        Risk: {risk.level}
      </Badge>
    </section>
  );
}
