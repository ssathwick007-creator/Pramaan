import { AlertTriangle, CheckCircle2, Clock, Copy, XCircle } from "lucide-react";
import { Badge } from "@/components/ui";
import type { DocumentQualityAssessment } from "@/types/api";

export interface DocumentQualityBadgeProps {
  assessment: DocumentQualityAssessment | null | undefined;
  showReasons?: boolean;
}

export function DocumentQualityBadge({
  assessment,
  showReasons = false,
}: DocumentQualityBadgeProps) {
  if (!assessment) {
    return null;
  }

  let badge = (
    <Badge tone="teal">
      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
      <span>Clear Evidence</span>
    </Badge>
  );

  if (assessment.grade === "pending") {
    badge = (
      <Badge tone="neutral">
        <Clock className="h-3 w-3" aria-hidden="true" />
        <span>Quality Pending</span>
      </Badge>
    );
  } else if (assessment.grade === "failed") {
    badge = (
      <Badge tone="red">
        <XCircle className="h-3 w-3" aria-hidden="true" />
        <span>Re-upload Required</span>
      </Badge>
    );
  } else if (assessment.grade === "low_quality") {
    badge = (
      <Badge tone="red">
        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
        <span>Low Quality · Re-upload Suggested</span>
      </Badge>
    );
  } else if (assessment.grade === "needs_review") {
    badge = (
      <Badge tone="amber">
        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
        <span>Check Fields</span>
      </Badge>
    );
  }

  const showDetailStrip =
    showReasons &&
    assessment.reasons.length > 0 &&
    (assessment.grade !== "good" || assessment.duplicate_in_other_transaction);

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-1.5">
        {badge}
        {assessment.duplicate_in_other_transaction ? (
          <Badge tone="amber">
            <Copy className="h-3 w-3" aria-hidden="true" />
            <span>
              Same file in {assessment.duplicate_transaction_code ?? "another case"}
            </span>
          </Badge>
        ) : null}
      </div>
      {showDetailStrip ? (
        <p className="text-[11px] leading-4 text-[#64748B]">
          {assessment.reasons.join(" ")}
        </p>
      ) : null}
    </div>
  );
}
