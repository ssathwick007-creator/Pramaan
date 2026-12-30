import { useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  HelpCircle,
  RotateCcw,
  ShieldAlert,
  User,
} from "lucide-react";
import { Badge } from "@/components/ui";
import {
  EvidenceStatusTable,
  ExecutiveSummaryCard,
  FinalAssessmentCard,
  FinancialImpactCard,
  FindingCard,
  RecommendationCard,
  RiskAssessmentCard,
  SupportingEvidenceCard,
  TransactionOverviewCard,
} from "@/features/agent/components";
import { formatDateTime } from "@/lib/formatters";
import type { AgentMessagePublic, AgentReviewStatus, AgentSectionKey } from "@/types/api";

function ReviewStatusBadge({ status }: { status: AgentReviewStatus }) {
  if (status === "verified") {
    return (
      <Badge tone="success">
        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
        <span>Review: Verified</span>
      </Badge>
    );
  }
  if (status === "uncertain") {
    return (
      <Badge tone="warning">
        <HelpCircle className="h-3 w-3" aria-hidden="true" />
        <span>Review: Uncertain</span>
      </Badge>
    );
  }
  if (status === "missing") {
    return (
      <Badge tone="neutral">
        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
        <span>Review: Missing Evidence</span>
      </Badge>
    );
  }
  return (
    <Badge tone="amber">
      <ShieldAlert className="h-3 w-3" aria-hidden="true" />
      <span>Review: Attention Required</span>
    </Badge>
  );
}

export function CopilotMessageCard({
  msg,
  onNavigate,
  onRegenerate,
  isRegenerating = false,
}: {
  msg: AgentMessagePublic;
  onNavigate?: () => void;
  onRegenerate?: () => void;
  isRegenerating?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const isUser = msg.role === "user";

  const handleCopy = async () => {
    const parts = [`Summary:\n${msg.content}`];
    if (msg.why_it_matters) parts.push(`Why It Matters:\n${msg.why_it_matters}`);
    if ((msg.verified_facts ?? []).length > 0) {
      parts.push(`Supporting Evidence:\n- ${(msg.verified_facts ?? []).join("\n- ")}`);
    }
    if ((msg.checklist_items ?? []).length > 0) {
      parts.push(`Evidence Improvement Checklist:\n- ${(msg.checklist_items ?? []).join("\n- ")}`);
    }
    if (msg.recommended_next_steps.length > 0) {
      parts.push(`Recommended Actions:\n- ${msg.recommended_next_steps.join("\n- ")}`);
    }
    if (msg.financial_impact) {
      parts.push(`Financial Impact:\n${msg.financial_impact.summary}`);
    }
    if (msg.final_assessment) {
      parts.push(
        `Final Assessment:\n${msg.final_assessment.classification ? `${msg.final_assessment.classification} · ` : ""}Payment readiness: ${msg.final_assessment.readiness_status} — ${msg.final_assessment.reason}`,
      );
    }
    try {
      await navigator.clipboard.writeText(parts.join("\n\n"));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard denial in headless browsers
    }
  };

  if (isUser) {
    return (
      <div className="ml-auto max-w-[85%] rounded-2xl rounded-tr-sm border border-[#DBEAFE] bg-[#EFF6FF] px-4 py-3 text-[#17243A] shadow-[0_1px_2px_rgba(37,99,235,0.06)]">
        <div className="mb-1 flex items-center justify-between gap-3 text-[11px] text-[#667085]">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#2563EB]">
            <User className="h-3.5 w-3.5" aria-hidden="true" />
            <span>You</span>
          </span>
          <span className="tabular-nums">{formatDateTime(msg.created_at)}</span>
        </div>
        <p className="whitespace-pre-wrap text-sm leading-relaxed text-[#17243A]">
          {msg.content}
        </p>
      </div>
    );
  }

  const verifiedFacts = msg.verified_facts ?? [];
  const findingCards = msg.finding_cards ?? [];
  const missingEvidenceDetails = msg.missing_evidence_details ?? [];
  const actionLinks = msg.action_links ?? [];
  const comparisonRows = msg.comparison_rows ?? [];
  const checklistItems = msg.checklist_items ?? [];
  const docAnalyses = msg.document_analyses ?? [];

  const sectionSet =
    msg.relevant_sections && msg.relevant_sections.length > 0
      ? new Set<AgentSectionKey>(msg.relevant_sections)
      : null;
  const shouldShow = (key: AgentSectionKey) =>
    sectionSet === null || sectionSet.has(key);

  const showOverview = Boolean(msg.transaction_snapshot) && shouldShow("transaction_overview");
  const showEvidenceTable =
    (docAnalyses.length > 0 && shouldShow("evidence_assessment")) ||
    (comparisonRows.length > 0 && (shouldShow("evidence_assessment") || shouldShow("discrepancies")));
  const showMissingEvidence =
    missingEvidenceDetails.length > 0 &&
    (shouldShow("evidence_assessment") || shouldShow("limitations"));
  const showFindings =
    findingCards.length > 0 && (shouldShow("key_findings") || shouldShow("discrepancies"));
  const showFinancialImpact =
    Boolean(msg.financial_impact) &&
    (shouldShow("financial_impact") || shouldShow("discrepancies") || sectionSet === null);
  const showRisk = Boolean(msg.risk_assessment) && shouldShow("risk_assessment");
  const showRecommendations =
    shouldShow("recommended_actions") &&
    (msg.recommended_next_steps.length > 0 || checklistItems.length > 0 || actionLinks.length > 0);
  const showFinalAssessment =
    Boolean(msg.final_assessment) && shouldShow("final_assessment");

  return (
    <article className="mr-1 rounded-2xl border border-[#E2EAF3] bg-white p-4 sm:p-5 shadow-[0_1px_3px_rgba(23,43,77,0.04)] space-y-3.5">
      {/* Assistant Metadata Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2EAF3] pb-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-bold text-[#172B4D] mr-1">
            PRAMAAN Evidence Intelligence
          </span>
          {msg.evidence_status === "grounded" ? (
            <Badge tone="teal">
              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
              <span>Grounded in Records</span>
            </Badge>
          ) : null}
          {msg.evidence_status === "insufficient_evidence" ? (
            <Badge tone="amber">
              <HelpCircle className="h-3 w-3" aria-hidden="true" />
              <span>Insufficient Evidence</span>
            </Badge>
          ) : null}
          {msg.review_status ? <ReviewStatusBadge status={msg.review_status} /> : null}
          {msg.stale_verification_flag ? (
            <Badge tone="warning">
              <AlertTriangle className="h-3 w-3" aria-hidden="true" />
              <span>Stale Verification Context</span>
            </Badge>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5">
          <span className="text-[11px] text-[#64748B] tabular-nums mr-1">
            <Clock className="mr-1 inline h-3 w-3" aria-hidden="true" />
            {formatDateTime(msg.created_at)}
          </span>
          {onRegenerate ? (
            <button
              type="button"
              disabled={isRegenerating}
              onClick={onRegenerate}
              aria-label="Regenerate response"
              className="inline-flex items-center gap-1 rounded-lg border border-[#E2EAF3] bg-[#F5F9FE] px-2 py-1 text-[11px] font-semibold text-[#64748B] transition-colors hover:border-[#2563EB]/40 hover:bg-white hover:text-[#2563EB] disabled:opacity-50 cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Regenerate</span>
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => void handleCopy()}
            aria-label="Copy response"
            className="inline-flex items-center gap-1 rounded-lg border border-[#E2EAF3] bg-[#F5F9FE] px-2 py-1 text-[11px] font-semibold text-[#64748B] transition-colors hover:bg-white hover:text-[#172B4D] cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="h-3 w-3 text-[#0F9F9A]" aria-hidden="true" />
                <span className="text-[#0F9F9A]">Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" aria-hidden="true" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* 1. Executive Summary or Direct Answer */}
      <ExecutiveSummaryCard
        content={msg.content}
        responseMode={msg.response_mode === "conversational" ? "conversational" : "analytical"}
        whyItMatters={msg.why_it_matters}
      />

      {/* 2. Transaction Overview & Verification Conclusion */}
      {showOverview && msg.transaction_snapshot ? (
        <TransactionOverviewCard
          snapshot={msg.transaction_snapshot}
          conclusion={msg.verification_conclusion}
        />
      ) : null}

      {/* 3. Document Summary & Cross-Document Comparison */}
      {showEvidenceTable ? (
        <EvidenceStatusTable
          documentAnalyses={shouldShow("evidence_assessment") ? docAnalyses : []}
          comparisonRows={
            shouldShow("evidence_assessment") || shouldShow("discrepancies") ? comparisonRows : []
          }
          onNavigate={onNavigate}
        />
      ) : null}

      {/* 4. Verification Results */}
      {showFindings ? (
        <section aria-label="Verification Results" className="space-y-2">
          <p className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#64748B]">
            Verification Results
          </p>
          <div className="space-y-2">
            {findingCards.map((card, idx) => (
              <FindingCard
                key={card.rule_code}
                card={card}
                defaultExpanded={idx < 3}
                onNavigate={onNavigate}
              />
            ))}
          </div>
        </section>
      ) : null}

      {/* Missing Evidence (Explicit missing docs & rationale) */}
      {showMissingEvidence ? (
        <section
          aria-label="Missing Evidence"
          className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB]/65 p-3.5 text-xs space-y-2"
        >
          <p className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#B45309]">
            Missing Evidence
          </p>
          <ul className="space-y-1.5">
            {missingEvidenceDetails.map((item) => (
              <li key={item.issue_key} className="leading-snug text-[#172B4D]">
                <span className="font-bold">{item.title}: </span>
                <span className="text-[#475569]">{item.why_required}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* 5. Financial Impact */}
      {showFinancialImpact && msg.financial_impact ? (
        <FinancialImpactCard impact={msg.financial_impact} />
      ) : null}

      {/* 6. Risk Assessment */}
      {showRisk && msg.risk_assessment ? (
        <RiskAssessmentCard risk={msg.risk_assessment} />
      ) : null}

      {/* 6. Recommended Actions & Checklist */}
      {showRecommendations ? (
        <RecommendationCard
          recommendedSteps={msg.recommended_next_steps}
          checklistItems={checklistItems}
          actionLinks={actionLinks}
          onNavigate={onNavigate}
        />
      ) : null}

      {/* 7. Supporting Evidence, Uncertainties & Citations */}
      <SupportingEvidenceCard
        verifiedFacts={verifiedFacts}
        confirmedFindingsSummary={msg.confirmed_findings_summary}
        missingOrUncertainNotes={msg.missing_or_uncertain_notes}
        caveat={msg.caveat}
        citations={msg.citations}
        showSupporting={shouldShow("supporting_evidence")}
        showLimitations={shouldShow("limitations")}
        onNavigate={onNavigate}
      />

      {/* 8. Final Assessment */}
      {showFinalAssessment && msg.final_assessment ? (
        <FinalAssessmentCard assessment={msg.final_assessment} />
      ) : null}
    </article>
  );
}
