import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  FileWarning,
  HelpCircle,
  History,
  ListChecks,
} from "lucide-react";
import { useId, useRef, useState, type KeyboardEvent } from "react";
import { Link } from "react-router-dom";
import { Badge, EmptyState } from "@/components/ui";
import { AgentSourceCitations } from "@/features/agent/AgentSourceCitations";
import { ReadinessStatusBadge } from "@/features/readiness/ReadinessStatusBadge";
import { formatDateTime } from "@/lib/formatters";
import type { TransactionReadinessResponse } from "@/types/api";

type TabId = "actions" | "discrepancies" | "missing" | "uncertain" | "history";

export function ReadinessInspectorTabs({
  detail,
}: {
  detail: TransactionReadinessResponse;
}) {
  const [activeTab, setActiveTab] = useState<TabId>("actions");
  const baseId = useId();
  const tabRefs = useRef<Record<TabId, HTMLButtonElement | null>>({
    actions: null,
    discrepancies: null,
    missing: null,
    uncertain: null,
    history: null,
  });

  const tabs: Array<{ id: TabId; label: string; count: number }> = [
    { id: "actions", label: "Required Actions", count: detail.required_corrective_actions.length },
    { id: "discrepancies", label: "Discrepancies", count: detail.confirmed_discrepancies.length },
    { id: "missing", label: "Missing Evidence", count: detail.missing_evidence.length },
    { id: "uncertain", label: "Uncertain Fields", count: detail.uncertain_information.length },
    { id: "history", label: "Assessment History", count: detail.assessment_history.length },
  ];

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIdx: number | null = null;
    if (event.key === "ArrowRight") nextIdx = (index + 1) % tabs.length;
    else if (event.key === "ArrowLeft") nextIdx = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") nextIdx = 0;
    else if (event.key === "End") nextIdx = tabs.length - 1;

    if (nextIdx !== null) {
      event.preventDefault();
      const targetTab = tabs[nextIdx];
      if (targetTab) {
        setActiveTab(targetTab.id);
        tabRefs.current[targetTab.id]?.focus();
      }
    }
  };

  return (
    <div className="space-y-4">
      <div
        role="tablist"
        aria-label="Evidence readiness exception and history categories"
        className="flex items-center gap-1 overflow-x-auto border-b border-[#E3E8EF] pb-0.5"
      >
        {tabs.map((tab, idx) => {
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[tab.id] = el;
              }}
              id={`${baseId}-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={(e) => handleTabKeyDown(e, idx)}
              className={`relative flex shrink-0 items-center gap-2 px-3.5 py-2.5 text-xs font-bold transition-colors whitespace-nowrap ${
                isSelected
                  ? "text-[#142B55] after:absolute after:inset-x-0 after:bottom-0 after:border-b-[3px] after:border-[#168C83] after:content-['']"
                  : "text-[#667085] hover:text-[#17243A]"
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${
                  isSelected
                    ? "bg-[#142B55]/10 text-[#142B55]"
                    : "bg-[#F5F7FA] text-[#667085]"
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Tab 1: Required Corrective Actions */}
      <div
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-actions`}
        hidden={activeTab !== "actions"}
        tabIndex={activeTab === "actions" && detail.required_corrective_actions.length === 0 ? 0 : undefined}
      >
        {detail.required_corrective_actions.length === 0 ? (
          <EmptyState
            icon={CheckCircle2}
            title="No corrective actions outstanding"
            description="All documented evidence and cross-document checks are aligned for human review."
          />
        ) : (
          <ul className="space-y-2.5">
            {detail.required_corrective_actions.map((action, idx) => (
              <li
                key={`${action.title}-${idx}`}
                className="flex flex-col gap-3 rounded-xl border border-[#E3E8EF] bg-white p-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <ListChecks className="h-4 w-4 text-[#142B55] shrink-0" aria-hidden="true" />
                    <span className="text-xs font-bold text-[#17243A]">{action.title}</span>
                    <Badge
                      tone={
                        action.priority === "high"
                          ? "red"
                          : action.priority === "medium"
                            ? "amber"
                            : "neutral"
                      }
                      className="uppercase text-[10px]"
                    >
                      {action.priority}
                    </Badge>
                  </div>
                  <p className="text-xs leading-relaxed text-[#667085]">{action.reason}</p>
                </div>
                <Link
                  to={action.target_url}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-1.5 text-xs font-bold text-[#142B55] hover:border-[#2563EB] hover:text-[#2563EB]"
                >
                  <span>{action.target_label}</span>
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Tab 2: Confirmed Discrepancies */}
      <div
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-discrepancies`}
        hidden={activeTab !== "discrepancies"}
        tabIndex={activeTab === "discrepancies" && detail.confirmed_discrepancies.length === 0 ? 0 : undefined}
      >
        {detail.confirmed_discrepancies.length === 0 ? (
          <EmptyState
            icon={CheckCircle2}
            title="No confirmed discrepancies"
            description={
              detail.verification_freshness.has_verification_run
                ? "Cross-document rules found no mismatches or warnings across extracted documents."
                : "Run Cross-Document Verification to evaluate discrepancies across uploaded files."
            }
          />
        ) : (
          <div className="space-y-3">
            {detail.confirmed_discrepancies.map((disc) => (
              <div
                key={disc.rule_code}
                className="rounded-xl border border-[#FDE68A] bg-[#FFFDF7] p-4 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AlertTriangle
                      className={`h-4 w-4 shrink-0 ${
                        disc.status === "fail" ? "text-[#B91C1C]" : "text-[#B45309]"
                      }`}
                      aria-hidden="true"
                    />
                    <span className="text-sm font-bold text-[#17243A]">{disc.title}</span>
                  </div>
                  <Badge tone={disc.status === "fail" ? "red" : "amber"} className="uppercase text-[10px]">
                    {disc.status} · {disc.severity}
                  </Badge>
                </div>
                <p className="text-xs leading-relaxed text-[#17243A]">{disc.what_was_detected}</p>
                {(disc.expected_value || disc.actual_value) && (
                  <div className="grid gap-2 rounded-lg border border-[#E3E8EF] bg-white p-2.5 text-xs sm:grid-cols-2">
                    <div>
                      <span className="font-bold text-[#667085]">Expected: </span>
                      <span className="font-mono font-semibold text-[#17243A]">
                        {disc.expected_value ?? "—"}
                      </span>
                    </div>
                    <div>
                      <span className="font-bold text-[#667085]">Actual: </span>
                      <span className="font-mono font-semibold text-[#17243A]">
                        {disc.actual_value ?? "—"}
                      </span>
                    </div>
                  </div>
                )}
                <p className="text-xs text-[#475569]">
                  <span className="font-bold text-[#142B55]">Why it matters: </span>
                  {disc.why_it_matters}
                </p>
                <p className="text-xs text-[#0F6E67]">
                  <span className="font-bold">Next step: </span>
                  {disc.recommended_next_step}
                </p>
                <AgentSourceCitations citations={disc.citations} />
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Tab 3: Missing Evidence */}
      <div
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-missing`}
        hidden={activeTab !== "missing"}
        tabIndex={activeTab === "missing" && detail.missing_evidence.length === 0 ? 0 : undefined}
      >
        {detail.missing_evidence.length === 0 ? (
          <EmptyState
            icon={CheckCircle2}
            title="No missing evidence items"
            description="All core trade document categories and required fields are present."
          />
        ) : (
          <div className="space-y-3">
            {detail.missing_evidence.map((item) => (
              <div
                key={item.issue_key}
                className="rounded-xl border border-[#FECACA] bg-[#FFFBFB] p-4 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FileWarning className="h-4 w-4 text-[#B91C1C] shrink-0" aria-hidden="true" />
                    <span className="text-sm font-bold text-[#17243A]">{item.title}</span>
                  </div>
                  <Badge tone="neutral">{item.likely_document}</Badge>
                </div>
                <p className="text-xs text-[#17243A]">{item.missing_or_incomplete}</p>
                <p className="text-xs text-[#667085]">
                  <span className="font-bold text-[#142B55]">Why required: </span>
                  {item.why_required}
                </p>
                <p className="text-xs font-semibold text-[#142B55]">{item.suggested_action}</p>
                <AgentSourceCitations citations={item.citations} />
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Tab 4: Uncertain Extraction Fields */}
      <div
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-uncertain`}
        hidden={activeTab !== "uncertain"}
        tabIndex={activeTab === "uncertain" && detail.uncertain_information.length === 0 ? 0 : undefined}
      >
        {detail.uncertain_information.length === 0 ? (
          <EmptyState
            icon={CheckCircle2}
            title="Zero uncertain extractions"
            description="No low-confidence or rejected extraction items remain pending human confirmation."
          />
        ) : (
          <div className="space-y-2.5">
            {detail.uncertain_information.map((u, idx) => (
              <div
                key={`${u.document_id}-${u.field_key}-${idx}`}
                className="flex flex-col gap-2.5 rounded-xl border border-[#2563EB]/25 bg-[#F8FAFF] p-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <HelpCircle className="h-4 w-4 text-[#2563EB] shrink-0" aria-hidden="true" />
                    <span className="text-xs font-bold text-[#17243A]">
                      {u.field_label} — {u.document_name}
                    </span>
                    <Badge tone="blue" className="text-[10px]">
                      {u.confidence !== null ? `${Math.round(u.confidence * 100)}% confidence` : "Unscored"}
                    </Badge>
                  </div>
                  <p className="text-xs text-[#667085]">
                    Extracted value:{" "}
                    <span className="font-mono font-semibold text-[#17243A]">
                      {u.extracted_value ?? "Missing"}
                    </span>
                    {u.source_page ? ` • Page ${u.source_page}` : ""} • Review status:{" "}
                    <span className="font-semibold">{u.review_status}</span>
                  </p>
                </div>
                <Link
                  to={u.target_url}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#2563EB]/30 bg-white px-3 py-1.5 text-xs font-bold text-[#1D4ED8] hover:bg-[#EFF6FF]"
                >
                  <span>Verify in Document</span>
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Tab 5: Assessment History */}
      <div
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-history`}
        hidden={activeTab !== "history"}
        tabIndex={activeTab === "history" && detail.assessment_history.length === 0 ? 0 : undefined}
      >
        {detail.assessment_history.length === 0 ? (
          <EmptyState
            icon={History}
            title="No recorded checkpoints yet"
            description="Click 'Record Readiness Checkpoint' above to capture a timestamped audit snapshot for this transaction."
          />
        ) : (
          <ol className="space-y-3">
            {detail.assessment_history.map((entry, idx) => (
              <li
                key={entry.id}
                className="rounded-xl border border-[#E3E8EF] bg-white p-3.5 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <ReadinessStatusBadge status={entry.readiness_status} />
                    {idx === 0 ? <Badge tone="navy">Latest Checkpoint</Badge> : null}
                    {entry.verification_is_stale ? (
                      <Badge tone="amber">Stale at Assessment</Badge>
                    ) : null}
                  </div>
                  <span className="inline-flex items-center gap-1 text-[11px] text-[#667085] tabular-nums">
                    <Clock className="h-3 w-3" aria-hidden="true" />
                    {formatDateTime(entry.created_at)}
                  </span>
                </div>
                <p className="text-xs font-bold text-[#17243A]">{entry.headline}</p>
                <p className="text-xs text-[#667085]">{entry.explanation}</p>
                <div className="flex flex-wrap gap-3 text-[11px] text-[#667085]">
                  <span>Assessed by {entry.assessed_by_name}</span>
                  <span>• {entry.documents_present_count} doc(s)</span>
                  <span>• {entry.discrepancy_count} discrepancy/discrepancies</span>
                  <span>• {entry.missing_evidence_count} missing</span>
                  <span>• {entry.uncertain_count} uncertain</span>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
