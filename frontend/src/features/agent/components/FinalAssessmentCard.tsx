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
          ? "border-[#0F9F9A]/30 bg-[#E6F7F6]/60"
          : "border-[#E2EAF3] bg-[#F5F9FE]"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.06em] text-[#64748B]">
          {ready ? (
            <CheckCircle2 className="h-3.5 w-3.5 text-[#0F9F9A]" aria-hidden="true" />
          ) : assessment.readiness_status.toLowerCase().includes("action") ? (
            <ShieldAlert className="h-3.5 w-3.5 text-[#D97706]" aria-hidden="true" />
          ) : (
            <Info className="h-3.5 w-3.5 text-[#64748B]" aria-hidden="true" />
          )}
          <span>Final Assessment</span>
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          {assessment.classification ? (
            <Badge
              tone={
                assessment.classification === "Verified"
                  ? "success"
                  : assessment.classification === "Attention Required"
                    ? "warning"
                    : "neutral"
              }
            >
              {assessment.classification}
            </Badge>
          ) : null}
          <Badge tone={ready ? "success" : "amber"}>
            Payment readiness: {assessment.readiness_status}
          </Badge>
        </div>
      </div>
      <p className="leading-relaxed text-[#172B4D]">
        <span className="font-semibold text-[#64748B]">Reason: </span>
        {assessment.reason}
      </p>
    </section>
  );
}
