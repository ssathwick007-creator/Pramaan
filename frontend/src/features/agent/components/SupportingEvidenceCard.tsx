import { AgentSourceCitations } from "@/features/agent/AgentSourceCitations";
import type { AgentSourceCitation } from "@/types/api";

export interface SupportingEvidenceCardProps {
  verifiedFacts?: string[];
  confirmedFindingsSummary?: string[];
  missingOrUncertainNotes?: string[];
  caveat?: string | null;
  citations?: AgentSourceCitation[];
  showSupporting?: boolean;
  showLimitations?: boolean;
  onNavigate?: () => void;
}

export function SupportingEvidenceCard({
  verifiedFacts = [],
  confirmedFindingsSummary = [],
  missingOrUncertainNotes = [],
  caveat,
  citations = [],
  showSupporting = true,
  showLimitations = true,
  onNavigate,
}: SupportingEvidenceCardProps) {
  const hasSupporting =
    showSupporting && (verifiedFacts.length > 0 || confirmedFindingsSummary.length > 0 || citations.length > 0);
  const hasLimitations =
    showLimitations && (missingOrUncertainNotes.length > 0 || Boolean(caveat));

  if (!hasSupporting && !hasLimitations) {
    return null;
  }

  return (
    <div className="space-y-3">
      {showSupporting && verifiedFacts.length > 0 ? (
        <section
          aria-label="Verified Supporting Evidence"
          className="rounded-xl border border-[#168C83]/25 bg-[#E6F7F6]/45 p-3 text-xs space-y-1"
        >
          <p className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#168C83]">
            Verified Supporting Evidence
          </p>
          <ul className="list-disc pl-4 space-y-0.5 text-[#17243A]">
            {verifiedFacts.map((fact, idx) => (
              <li key={idx}>{fact}</li>
            ))}
          </ul>
        </section>
      ) : null}

      {showSupporting && confirmedFindingsSummary.length > 0 ? (
        <div className="rounded-xl border border-[#E3EAF2] bg-[#F5F8FC] p-3 text-xs space-y-1">
          <p className="font-bold uppercase tracking-[0.06em] text-[11px] text-[#17243A]">
            Confirmed Findings Referenced
          </p>
          <ul className="list-disc pl-4 space-y-0.5 text-[#475569]">
            {confirmedFindingsSummary.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {showLimitations && missingOrUncertainNotes.length > 0 ? (
        <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB]/75 p-3 text-xs space-y-1">
          <p className="font-bold uppercase tracking-[0.06em] text-[11px] text-[#B45309]">
            Missing or Uncertain Evidence
          </p>
          <ul className="list-disc pl-4 space-y-0.5 text-[#8E5910]">
            {missingOrUncertainNotes.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {showLimitations && caveat ? (
        <div className="rounded-xl border border-[#E3EAF2] bg-[#F5F8FC] px-3 py-2 text-xs text-[#667085]">
          <span className="font-bold text-[#17243A]">Confidence &amp; Limitations: </span>
          {caveat}
        </div>
      ) : null}

      {showSupporting && citations.length > 0 ? (
        <AgentSourceCitations citations={citations} onNavigate={onNavigate} />
      ) : null}
    </div>
  );
}
