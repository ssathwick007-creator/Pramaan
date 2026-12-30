import { Badge } from "@/components/ui";
import { CopilotMarkdown } from "@/features/agent/CopilotMarkdown";

export interface ExecutiveSummaryCardProps {
  content: string;
  responseMode: "conversational" | "analytical";
  whyItMatters?: string | null;
}

export function ExecutiveSummaryCard({
  content,
  responseMode,
  whyItMatters,
}: ExecutiveSummaryCardProps) {
  return (
    <section aria-label={responseMode === "conversational" ? "Answer" : "Executive Summary"} className="space-y-2.5">
      <div className="space-y-1">
        <p className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#64748B]">
          {responseMode === "conversational" ? "Answer" : "Executive Summary"}
        </p>
        <CopilotMarkdown content={content} className="text-[#172B4D]" />
      </div>

      {whyItMatters ? (
        <div className="rounded-xl border border-[#DBEAFE] bg-[#EDF5FC]/70 px-3.5 py-2.5 text-xs space-y-1">
          <div className="flex items-center gap-1.5">
            <Badge tone="blue">Business Impact</Badge>
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#2563EB]">
              Why It Matters
            </span>
          </div>
          <p className="leading-relaxed text-[#172B4D]">{whyItMatters}</p>
        </div>
      ) : null}
    </section>
  );
}
