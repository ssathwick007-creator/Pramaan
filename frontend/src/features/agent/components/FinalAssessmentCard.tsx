import { CheckCircle2, Info, ShieldAlert } from "lucide-react";
import { Badge } from "@/components/ui";
import type { AgentFinalAssessment } from "@/types/api";

export interface FinalAssessmentCardProps {
  assessment: AgentFinalAssessment;
}

export function FinalAssessmentCard({ assessment }: FinalAssessmentCardProps) {
  const ready = assessment.can_establish_readiness;

  return (
    <section
      aria-label="Final Assessment"
      className={`rounded-xl border px-3.5 py-3 text-xs space-y-1.5 ${
        ready
          ? "border-[#168C83]/30 bg-[#E6F7F6]/60"
          : "border-[#E3EAF2] bg-[#F5F8FC]"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.06em] text-[#667085]">
          {ready ? (
            <CheckCircle2 className="h-3.5 w-3.5 text-[#168C83]" aria-hidden="true" />
          ) : assessment.readiness_status.toLowerCase().includes("action") ? (
            <ShieldAlert className="h-3.5 w-3.5 text-[#D99A32]" aria-hidden="true" />
          ) : (
            <Info className="h-3.5 w-3.5 text-[#667085]" aria-hidden="true" />
          )}
          <span>Final Assessment</span>
        </span>
        <Badge tone={ready ? "success" : "amber"}>
          Payment readiness: {assessment.readiness_status}
        </Badge>
      </div>
      <p className="leading-relaxed text-[#17243A]">
        <span className="font-semibold text-[#667085]">Reason: </span>
        {assessment.reason}
      </p>
    </section>
  );
}
