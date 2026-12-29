import { AlertTriangle, CheckCircle2, Clock } from "lucide-react";
import { Badge } from "@/components/ui";
import type { ReadinessStatus } from "@/types/api";

export function ReadinessStatusBadge({ status }: { status: ReadinessStatus }) {
  switch (status) {
    case "READY_FOR_REVIEW":
      return (
        <Badge tone="teal">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Ready for Review</span>
        </Badge>
      );
    case "ACTION_REQUIRED":
      return (
        <Badge tone="amber">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Action Required</span>
        </Badge>
      );
    default:
      return (
        <Badge tone="neutral">
          <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Insufficient Information</span>
        </Badge>
      );
  }
}
