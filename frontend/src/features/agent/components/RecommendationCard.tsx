import { ArrowUpRight, ClipboardCheck } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import type { AgentActionRecommendation } from "@/types/api";

export interface RecommendationCardProps {
  recommendedSteps?: string[];
  checklistItems?: string[];
  actionLinks?: AgentActionRecommendation[];
  onNavigate?: () => void;
}

export function RecommendationCard({
  recommendedSteps = [],
  checklistItems = [],
  actionLinks = [],
  onNavigate,
}: RecommendationCardProps) {
  const [checkedItems, setCheckedItems] = useState<Record<number, boolean>>({});

  if (
    recommendedSteps.length === 0 &&
    checklistItems.length === 0 &&
    actionLinks.length === 0
  ) {
    return null;
  }

  return (
    <div className="space-y-3">
      {checklistItems.length > 0 ? (
        <section
          aria-label="Evidence Improvement Checklist"
          className="rounded-xl border border-[#DBEAFE] bg-[#EFF6FF]/65 p-3.5 text-xs space-y-2"
        >
          <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.06em] text-[#2563EB]">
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
        </section>
      ) : null}

      {recommendedSteps.length > 0 || actionLinks.length > 0 ? (
        <section
          aria-label="Recommended Action"
          className="rounded-xl border border-[#168C83]/25 bg-[#168C83]/5 p-3.5 text-xs space-y-2"
        >
          <p className="font-bold uppercase tracking-[0.06em] text-[11px] text-[#0F6E67]">
            Recommended Action
          </p>
          {recommendedSteps.length > 0 ? (
            <ol className="list-decimal pl-4 space-y-1 text-[#17243A]">
              {recommendedSteps.map((step, idx) => (
                <li key={idx} className="leading-relaxed">
                  {step}
                </li>
              ))}
            </ol>
          ) : null}
          {actionLinks.length > 0 ? (
            <div className="flex flex-wrap gap-2 pt-1">
              {actionLinks.map((act, idx) => (
                <Link
                  key={`${act.target_url}-${idx}`}
                  to={act.target_url}
                  onClick={onNavigate}
                  title={act.reason}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#DBEAFE] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#17243A] transition-colors hover:border-[#2563EB] hover:text-[#2563EB]"
                >
                  <span>{act.title}</span>
                  <ArrowUpRight className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
                </Link>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
