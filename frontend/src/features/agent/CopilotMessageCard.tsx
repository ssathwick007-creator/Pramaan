import { useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowUpRight,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Clock,
  Copy,
  FileText,
  HelpCircle,
  ShieldAlert,
  Sparkles,
  User,
} from "lucide-react";
import { Badge } from "@/components/ui";
import { AgentSourceCitations } from "@/features/agent/AgentSourceCitations";
import { CopilotMarkdown } from "@/features/agent/CopilotMarkdown";
import { formatCurrency, formatDateTime } from "@/lib/formatters";
import type {
  AgentComparisonRow,
  AgentInlineFindingCard,
  AgentMessagePublic,
  AgentReviewStatus,
} from "@/types/api";

function FindingStatusBadge({ status }: { status: string }) {
  const lower = status.toLowerCase();
  if (lower === "pass" || lower === "verified") {
    return (
      <Badge tone="success">
        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
        <span>Verified</span>
      </Badge>
    );
  }
  if (lower === "fail" || lower === "mismatch") {
    return (
      <Badge tone="error">
        <ShieldAlert className="h-3 w-3" aria-hidden="true" />
        <span>Discrepancy</span>
      </Badge>
    );
  }
  if (lower === "warning" || lower === "attention") {
    return (
      <Badge tone="warning">
        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
        <span>Attention</span>
      </Badge>
    );
  }
  return (
    <Badge tone="violet">
      <HelpCircle className="h-3 w-3" aria-hidden="true" />
      <span>{status}</span>
    </Badge>
  );
}

function InlineFindingCard({
  card,
  defaultExpanded = true,
  onNavigate,
}: {
  card: AgentInlineFindingCard;
  defaultExpanded?: boolean;
  onNavigate?: () => void;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);

  return (
    <div className="rounded-xl border border-[#E3E8EF] bg-[#F8FAFC] p-3.5 text-xs space-y-2">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1 min-w-0">
          <p className="font-bold text-[#17243A]">{card.title}</p>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#667085]">
            <span className="rounded bg-white px-1.5 py-0.5 font-mono font-semibold border border-[#E3E8EF] text-[10px] text-[#142B55]">
              {card.rule_code}
            </span>
            {card.finding_category ? (
              <span className="rounded bg-[#EEF2F6] px-1.5 py-0.5 font-semibold text-[#17243A] text-[10px]">
                {card.finding_category}
              </span>
            ) : null}
            <span className="rounded bg-white px-1.5 py-0.5 font-semibold uppercase tracking-wide border border-[#E3E8EF] text-[10px]">
              Severity: {card.severity}
            </span>
            {card.source_document ? (
              <span className="inline-flex items-center gap-1">
                <FileText className="h-3 w-3" aria-hidden="true" />
                {card.source_document}
                {card.page_number ? ` · Page ${card.page_number}` : ""}
                {card.field_label ? ` · ${card.field_label}` : ""}
              </span>
            ) : null}
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <FindingStatusBadge status={card.status} />
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
            aria-label={expanded ? `Collapse ${card.title}` : `Expand ${card.title}`}
            className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-[#E3E8EF] bg-white text-[#667085] hover:text-[#17243A] cursor-pointer"
          >
            {expanded ? (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {expanded ? (
        <>
          <p className="leading-relaxed text-[#475569]">{card.explanation}</p>

          {card.expected_value || card.actual_value ? (
            <div className="grid grid-cols-2 gap-2 rounded-lg border border-[#E3E8EF] bg-white px-2.5 py-2 text-[11px]">
              <div>
                <span className="text-[#667085]">Expected: </span>
                <strong className="text-[#17243A] tabular-nums">{card.expected_value ?? "—"}</strong>
              </div>
              <div>
                <span className="text-[#667085]">Actual: </span>
                <strong className="text-[#17243A] tabular-nums">{card.actual_value ?? "—"}</strong>
              </div>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <p className="text-[11px] font-medium text-[#168C83]">
              <strong className="text-[#0F6E67]">Action: </strong>
              {card.recommended_action}
            </p>
            {card.target_url ? (
              <Link
                to={card.target_url}
                onClick={onNavigate}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E3E8EF] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#2563EB] hover:border-[#2563EB]/40 hover:bg-[#EFF6FF]"
              >
                <span>Inspect</span>
                <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
              </Link>
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  );
}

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
      <Badge tone="violet">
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

function ComparisonStatusPill({ status }: { status: AgentComparisonRow["status"] }) {
  if (status === "match") return <Badge tone="success">Match</Badge>;
  if (status === "mismatch") return <Badge tone="error">Mismatch</Badge>;
  if (status === "warning") return <Badge tone="warning">Attention</Badge>;
  if (status === "uncertain") return <Badge tone="amber">Uncertain</Badge>;
  return <Badge tone="violet">Missing</Badge>;
}

export function CopilotMessageCard({
  msg,
  onNavigate,
}: {
  msg: AgentMessagePublic;
  onNavigate?: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [checkedItems, setCheckedItems] = useState<Record<number, boolean>>({});
  const isUser = msg.role === "user";

  const handleCopy = async () => {
    const parts = [`Finding:\n${msg.content}`];
    if (msg.why_it_matters) parts.push(`Explanation:\n${msg.why_it_matters}`);
    if ((msg.verified_facts ?? []).length > 0) {
      parts.push(`Evidence:\n- ${(msg.verified_facts ?? []).join("\n- ")}`);
    }
    if ((msg.checklist_items ?? []).length > 0) {
      parts.push(`Evidence Improvement Checklist:\n- ${(msg.checklist_items ?? []).join("\n- ")}`);
    }
    if (msg.recommended_next_steps.length > 0) {
      parts.push(`Recommended Action:\n- ${msg.recommended_next_steps.join("\n- ")}`);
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
      <div className="ml-auto max-w-[88%] rounded-2xl rounded-tr-sm bg-[#2563EB] px-4 py-3 text-white shadow-xs">
        <div className="mb-1 flex items-center justify-between gap-3 text-[11px] text-white/70">
          <span className="inline-flex items-center gap-1.5 font-semibold text-white">
            <User className="h-3.5 w-3.5" aria-hidden="true" />
            You
          </span>
          <span className="tabular-nums">{formatDateTime(msg.created_at)}</span>
        </div>
        <p className="whitespace-pre-wrap text-sm leading-relaxed text-white">{msg.content}</p>
      </div>
    );
  }

  const verifiedFacts = msg.verified_facts ?? [];
  const findingCards = msg.finding_cards ?? [];
  const actionLinks = msg.action_links ?? [];
  const comparisonRows = msg.comparison_rows ?? [];
  const checklistItems = msg.checklist_items ?? [];

  return (
    <article className="mr-1 rounded-2xl border border-[#E2EAF3] bg-white p-4 shadow-[0_1px_2px_rgba(37,99,235,0.05)] space-y-3">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1.5 font-bold text-[#172B4D] mr-1">
            <Bot className="h-4 w-4 text-[#0F9F9A]" aria-hidden="true" />
            <span>Evidence Intelligence Copilot</span>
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

        <div className="flex items-center gap-2">
          <span className="text-[11px] text-[#667085] tabular-nums">
            <Clock className="mr-1 inline h-3 w-3" aria-hidden="true" />
            {formatDateTime(msg.created_at)}
          </span>
          <button
            type="button"
            onClick={() => void handleCopy()}
            aria-label="Copy response"
            className="inline-flex items-center gap-1 rounded-lg border border-[#E3E8EF] bg-[#F8FAFC] px-2 py-1 text-[11px] font-semibold text-[#667085] transition-colors hover:bg-white hover:text-[#17243A] cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="h-3 w-3 text-[#168653]" aria-hidden="true" />
                <span className="text-[#168653]">Copied</span>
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

      {/* Executive Summary or Direct Answer */}
      <div className="space-y-1">
        <p className="text-[10px] font-bold uppercase tracking-wider text-[#667085]">
          {msg.response_mode === "conversational" ? "Answer" : "Executive Summary"}
        </p>
        <CopilotMarkdown content={msg.content} />
      </div>

      {/* 2. Transaction Information & Verification Conclusion Strip */}
      {msg.transaction_snapshot ? (
        <div className="rounded-xl border border-[#E2EAF3] bg-[#F5F9FE] p-3 text-xs space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
              Transaction Information
            </span>
            {msg.verification_conclusion ? (
              <Badge
                tone={
                  msg.verification_conclusion === "Verified"
                    ? "success"
                    : msg.verification_conclusion === "Mismatch Detected"
                      ? "error"
                      : msg.verification_conclusion === "Attention Required"
                        ? "warning"
                        : "violet"
                }
              >
                <span>Conclusion: {msg.verification_conclusion}</span>
              </Badge>
            ) : null}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-[11px]">
            <div>
              <span className="block text-[#64748B]">Transaction ID</span>
              <strong className="font-mono text-[#2563EB]">
                {msg.transaction_snapshot.transaction_code}
              </strong>
            </div>
            <div>
              <span className="block text-[#64748B]">Supplier</span>
              <strong className="text-[#172B4D]">{msg.transaction_snapshot.supplier_name}</strong>
            </div>
            <div>
              <span className="block text-[#64748B]">Claimed Amount</span>
              <strong className="text-[#172B4D] tabular-nums">
                {formatCurrency(
                  msg.transaction_snapshot.claimed_amount,
                  msg.transaction_snapshot.currency,
                )}
              </strong>
            </div>
            <div>
              <span className="block text-[#667085]">Available Docs</span>
              <strong className="text-[#17243A] tabular-nums">
                {msg.transaction_snapshot.documents_count} uploaded
              </strong>
            </div>
          </div>
        </div>
      ) : null}

      {/* 3. Evidence Analysis (PO / Invoice / Challan / GRN) */}
      {msg.document_analyses && msg.document_analyses.length > 0 ? (
        <div className="space-y-1.5">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#667085]">
            Evidence Analysis
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            {msg.document_analyses.map((docItem) => (
              <div
                key={docItem.category}
                className="rounded-xl border border-[#E3E8EF] bg-white p-2.5 text-[11px] space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[#172B4D]">{docItem.label}</span>
                  <Badge tone={docItem.availability === "Uploaded" ? "teal" : "amber"}>
                    {docItem.availability}
                  </Badge>
                </div>
                <p className="text-[#475569]">{docItem.extracted_summary}</p>
                <div className="flex items-center justify-between gap-2 text-[10px] text-[#667085]">
                  <span>Extraction: {docItem.extraction_status}</span>
                  {docItem.review_url ? (
                    <Link
                      to={docItem.review_url}
                      onClick={onNavigate}
                      className="font-semibold text-[#2563EB] hover:underline"
                    >
                      Inspect
                    </Link>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* Risk Assessment */}
      {msg.risk_assessment ? (
        <div className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-[#E3E8EF] bg-[#F8FAFC] px-3 py-2.5 text-xs">
          <div className="space-y-0.5 min-w-0 flex-1">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#667085]">
              Risk Assessment
            </p>
            <p className="text-[#17243A] leading-relaxed">{msg.risk_assessment.rationale}</p>
          </div>
          <Badge
            tone={
              msg.risk_assessment.level === "Critical" || msg.risk_assessment.level === "High"
                ? "error"
                : msg.risk_assessment.level === "Medium"
                  ? "warning"
                  : "success"
            }
          >
            Risk: {msg.risk_assessment.level}
          </Badge>
        </div>
      ) : null}

      {/* Deterministic Cross-Document Comparison Table */}
      {comparisonRows.length > 0 ? (
        <div className="space-y-1.5">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#667085]">
            Document Evidence Comparison
          </p>
          <div className="overflow-x-auto rounded-xl border border-[#E3E8EF]">
            <table className="w-full min-w-[440px] text-left text-xs">
              <thead className="bg-[#F8FAFC] text-[10px] font-bold uppercase tracking-wider text-[#667085]">
                <tr>
                  <th className="px-3 py-2">Dimension</th>
                  <th className="px-3 py-2">PO</th>
                  <th className="px-3 py-2">Invoice</th>
                  <th className="px-3 py-2">Challans</th>
                  <th className="px-3 py-2">GRN</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E8EF] bg-white text-[11px]">
                {comparisonRows.map((row) => (
                  <tr key={row.dimension}>
                    <td className="px-3 py-2 font-semibold text-[#142B55]">{row.dimension}</td>
                    <td className="px-3 py-2 text-[#17243A] tabular-nums">{row.po_value ?? "—"}</td>
                    <td className="px-3 py-2 text-[#17243A] tabular-nums">{row.invoice_value ?? "—"}</td>
                    <td className="px-3 py-2 text-[#17243A] tabular-nums">{row.challan_value ?? "—"}</td>
                    <td className="px-3 py-2 text-[#17243A] tabular-nums">{row.grn_value ?? "—"}</td>
                    <td className="px-3 py-2">
                      <ComparisonStatusPill status={row.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* Explanation / Why It Matters */}
      {msg.why_it_matters ? (
        <div className="rounded-xl border border-[#DBEAFE] bg-[#EDF5FC]/70 px-3.5 py-2.5 text-xs space-y-1">
          <p className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[#2563EB]">
            <Sparkles className="h-3 w-3" aria-hidden="true" />
            <span>Why It Matters</span>
          </p>
          <p className="leading-relaxed text-[#172B4D]">{msg.why_it_matters}</p>
        </div>
      ) : null}

      {/* Inline Finding Cards */}
      {findingCards.length > 0 ? (
        <div className="space-y-2">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#667085]">
            Key Findings
          </p>
          <div className="space-y-2">
            {findingCards.map((card, idx) => (
              <InlineFindingCard
                key={card.rule_code}
                card={card}
                defaultExpanded={idx < 2}
                onNavigate={onNavigate}
              />
            ))}
          </div>
        </div>
      ) : null}

      {/* Evidence Improvement Checklist */}
      {checklistItems.length > 0 ? (
        <div className="rounded-xl border border-[#2563EB]/20 bg-[#EFF6FF]/60 p-3 text-xs space-y-2">
          <p className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#1D4ED8]">
            <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Evidence Improvement Checklist</span>
          </p>
          <ul className="space-y-1.5">
            {checklistItems.map((item, idx) => {
              const isChecked = Boolean(checkedItems[idx]);
              return (
                <li key={idx}>
                  <label className="flex items-start gap-2 cursor-pointer text-[#17243A]">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() =>
                        setCheckedItems((prev) => ({ ...prev, [idx]: !prev[idx] }))
                      }
                      className="mt-0.5 h-3.5 w-3.5 rounded border-[#CBD5E1] text-[#2563EB] focus:ring-[#2563EB]"
                    />
                    <span className={isChecked ? "line-through text-[#667085]" : ""}>{item}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {/* Verified Facts */}
      {verifiedFacts.length > 0 ? (
        <div className="rounded-xl border border-[#168653]/25 bg-[#ECFDF3]/55 p-3 text-xs space-y-1">
          <p className="text-[10px] font-bold uppercase tracking-wide text-[#168653]">
            Verified Supporting Evidence
          </p>
          <ul className="list-disc pl-4 space-y-0.5 text-[#17243A]">
            {verifiedFacts.map((fact, idx) => (
              <li key={idx}>{fact}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* Confirmed Findings Summary */}
      {msg.confirmed_findings_summary.length > 0 ? (
        <div className="rounded-xl border border-[#E2EAF3] bg-[#F5F9FE] p-3 text-xs space-y-1">
          <p className="font-bold uppercase tracking-wide text-[10px] text-[#172B4D]">
            Confirmed Findings Referenced
          </p>
          <ul className="list-disc pl-4 space-y-0.5 text-[#475569]">
            {msg.confirmed_findings_summary.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* Missing / Uncertain Notes */}
      {msg.missing_or_uncertain_notes.length > 0 ? (
        <div className="rounded-xl border border-[#F7D7A2] bg-[#FEF7EC]/75 p-3 text-xs space-y-1">
          <p className="font-bold uppercase tracking-wide text-[10px] text-[#B37218]">
            Missing or Uncertain Evidence
          </p>
          <ul className="list-disc pl-4 space-y-0.5 text-[#8E5910]">
            {msg.missing_or_uncertain_notes.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* Recommended Next Actions */}
      {(msg.recommended_next_steps.length > 0 || actionLinks.length > 0) ? (
        <div className="rounded-xl border border-[#168C83]/25 bg-[#168C83]/5 p-3 text-xs space-y-2">
          <p className="font-bold uppercase tracking-wide text-[10px] text-[#0F6E67]">
            Recommended Action
          </p>
          {msg.recommended_next_steps.length > 0 ? (
            <ul className="list-disc pl-4 space-y-0.5 text-[#17243A]">
              {msg.recommended_next_steps.map((step, idx) => (
                <li key={idx}>{step}</li>
              ))}
            </ul>
          ) : null}
          {actionLinks.length > 0 ? (
            <div className="flex flex-wrap gap-2 pt-1">
              {actionLinks.map((act, idx) => (
                <Link
                  key={`${act.target_url}-${idx}`}
                  to={act.target_url}
                  onClick={onNavigate}
                  title={act.reason}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#DBEAFE] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#172B4D] transition-colors hover:border-[#2563EB] hover:text-[#2563EB]"
                >
                  <span>{act.title}</span>
                  <ArrowUpRight className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
                </Link>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Caveat / Confidence & Limitations */}
      {msg.caveat ? (
        <div className="rounded-xl border border-[#F7D7A2] bg-[#FEF7EC] px-3 py-2 text-xs text-[#8E5910]">
          <span className="font-bold">Confidence &amp; Limitations: </span>
          {msg.caveat}
        </div>
      ) : null}

      {/* Source Citations */}
      <AgentSourceCitations citations={msg.citations} />
    </article>
  );
}
