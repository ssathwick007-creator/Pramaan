import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  HelpCircle,
  ShieldAlert,
} from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Badge } from "@/components/ui";
import type { AgentInlineFindingCard } from "@/types/api";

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
    <Badge tone="neutral">
      <HelpCircle className="h-3 w-3" aria-hidden="true" />
      <span>{status}</span>
    </Badge>
  );
}

export interface FindingCardProps {
  card: AgentInlineFindingCard;
  defaultExpanded?: boolean;
  onNavigate?: () => void;
}

export function FindingCard({
  card,
  defaultExpanded = true,
  onNavigate,
}: FindingCardProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);

  const isCriticalOrFail =
    card.status.toLowerCase() === "fail" || card.severity.toLowerCase() === "high" || card.severity.toLowerCase() === "critical";

  return (
    <div
      className={`rounded-xl border p-3.5 text-xs space-y-2 transition-colors ${
        isCriticalOrFail
          ? "border-[#FCA5A5] bg-[#FEF2F2]/40"
          : "border-[#E2EAF3] bg-[#F5F9FE]"
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1 min-w-0 flex-1">
          <p className="font-bold text-[#172B4D] break-words">{card.title}</p>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#64748B]">
            <span className="rounded bg-white px-1.5 py-0.5 font-mono font-semibold border border-[#E2EAF3] text-[10px] text-[#2563EB]">
              {card.rule_code}
            </span>
            {card.finding_category ? (
              <span className="rounded bg-[#EDF5FC] px-1.5 py-0.5 font-semibold text-[#172B4D] border border-[#DBEAFE] text-[10px]">
                {card.finding_category}
              </span>
            ) : null}
            <span className="rounded bg-white px-1.5 py-0.5 font-semibold uppercase tracking-wide border border-[#E2EAF3] text-[10px]">
              Severity: {card.severity}
            </span>
            {card.source_document ? (
              <span className="inline-flex items-center gap-1 break-words">
                <FileText className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>
                  {card.source_document}
                  {card.page_number ? ` · Page ${card.page_number}` : ""}
                  {card.field_label ? ` · ${card.field_label}` : ""}
                </span>
              </span>
            ) : null}
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <FindingStatusBadge status={card.status} />
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
            aria-label={expanded ? `Collapse ${card.title}` : `Expand ${card.title}`}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#E2EAF3] bg-white text-[#64748B] hover:text-[#172B4D] cursor-pointer"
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
          <p className="leading-relaxed text-[#475569] break-words">{card.explanation}</p>

          {card.expected_value || card.actual_value || card.difference_identified ? (
            <div
              className={`grid grid-cols-1 gap-2 rounded-lg border border-[#E2EAF3] bg-white px-3 py-2 text-[11px] ${
                card.difference_identified ? "sm:grid-cols-3" : "sm:grid-cols-2"
              }`}
            >
              <div className="min-w-0 break-words">
                <span className="text-[#64748B]">Expected: </span>
                <strong className="text-[#172B4D] tabular-nums">{card.expected_value ?? "—"}</strong>
              </div>
              <div className="min-w-0 break-words">
                <span className="text-[#64748B]">Actual: </span>
                <strong className="text-[#172B4D] tabular-nums">{card.actual_value ?? "—"}</strong>
              </div>
              {card.difference_identified ? (
                <div className="min-w-0 break-words">
                  <span className="text-[#64748B]">Difference: </span>
                  <strong className="text-[#DC2626] tabular-nums">
                    {card.difference_identified}
                  </strong>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <p className="text-[11px] font-medium text-[#0F9F9A] break-words">
              <strong className="text-[#0F6E67]">Action: </strong>
              {card.recommended_action}
            </p>
            {card.target_url ? (
              <Link
                to={card.target_url}
                onClick={onNavigate}
                className="inline-flex items-center gap-1 rounded-lg border border-[#DBEAFE] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#2563EB] hover:bg-[#EDF5FC]"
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
