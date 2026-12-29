import { ExternalLink } from "lucide-react";
import { Link } from "react-router-dom";
import type { AgentSourceCitation, ValueOriginType } from "@/types/api";

const ORIGIN_LABELS: Record<ValueOriginType, { label: string; style: string }> = {
  confirmed_finding: {
    label: "Confirmed Finding",
    style: "border-[#DBEAFE] bg-[#EFF6FF] text-[#2563EB]",
  },
  human_corrected: {
    label: "Human Corrected",
    style: "border-[#168C83]/30 bg-[#168C83]/10 text-[#0F6E67]",
  },
  uncertain_extraction: {
    label: "Uncertain Extraction",
    style: "border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]",
  },
  extracted: {
    label: "Extracted",
    style: "border-[#E3E8EF] bg-[#F8FAFC] text-[#475569]",
  },
  suggested_action: {
    label: "Action Target",
    style: "border-[#2563EB]/25 bg-[#EFF6FF] text-[#1D4ED8]",
  },
};

export function AgentSourceCitations({
  citations,
  onNavigate,
}: {
  citations: AgentSourceCitation[];
  onNavigate?: () => void;
}) {
  if (citations.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-1.5 pt-1">
      {citations.map((cit, idx) => {
        const origin = ORIGIN_LABELS[cit.value_origin] ?? ORIGIN_LABELS.extracted;
        const label = [
          cit.document_name,
          cit.page_number ? `Page ${cit.page_number}` : null,
          cit.field_label ?? cit.field_key ?? null,
          cit.extracted_value ? `= ${cit.extracted_value}` : null,
        ]
          .filter(Boolean)
          .join(" · ");

        const content = (
          <>
            <span className="text-[10px] font-bold uppercase tracking-wide opacity-80">
              {origin.label}
            </span>
            <span>&middot;</span>
            <span className="truncate max-w-[260px]">{label}</span>
            {cit.target_url ? <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" /> : null}
          </>
        );

        return cit.target_url ? (
          <Link
            key={`${cit.document_id ?? cit.document_name}-${idx}`}
            to={cit.target_url}
            onClick={onNavigate}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold transition-colors hover:opacity-85 ${origin.style}`}
          >
            {content}
          </Link>
        ) : (
          <span
            key={`${cit.document_name}-${idx}`}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${origin.style}`}
          >
            {content}
          </span>
        );
      })}
    </div>
  );
}
