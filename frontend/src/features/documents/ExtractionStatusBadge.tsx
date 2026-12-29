import { AlertTriangle, CheckCircle2, Clock, FileCheck2, XCircle } from "lucide-react";
import { Badge } from "@/components/ui";

export interface ExtractionStatusBadgeProps {
  processingStatus: string | null | undefined;
  reviewStatus: string | null | undefined;
  confidence?: number | null;
}

export function ExtractionStatusBadge({
  processingStatus,
  reviewStatus,
  confidence,
}: ExtractionStatusBadgeProps) {
  const confText =
    typeof confidence === "number" ? ` · ${Math.round(confidence * 100)}%` : "";

  if (!processingStatus) {
    return <Badge tone="neutral">Not Extracted</Badge>;
  }
  if (processingStatus === "processing" || processingStatus === "pending") {
    return (
      <Badge tone="blue">
        <Clock className="h-3 w-3" aria-hidden="true" />
        <span>Extracting…</span>
      </Badge>
    );
  }
  if (processingStatus === "failed") {
    return (
      <Badge tone="red">
        <XCircle className="h-3 w-3" aria-hidden="true" />
        <span>Extraction Failed</span>
      </Badge>
    );
  }
  if (reviewStatus === "accepted") {
    return (
      <Badge tone="teal">
        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
        <span>Reviewed{confText}</span>
      </Badge>
    );
  }
  if (reviewStatus === "rejected") {
    return (
      <Badge tone="red">
        <XCircle className="h-3 w-3" aria-hidden="true" />
        <span>Rejected</span>
      </Badge>
    );
  }
  if (reviewStatus === "needs_review") {
    return (
      <Badge tone="amber">
        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
        <span>Needs Review{confText}</span>
      </Badge>
    );
  }
  return (
    <Badge tone="blue">
      <FileCheck2 className="h-3 w-3" aria-hidden="true" />
      <span>Ready for Review{confText}</span>
    </Badge>
  );
}
