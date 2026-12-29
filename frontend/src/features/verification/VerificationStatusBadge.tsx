import { AlertTriangle, CheckCircle2, Clock, HelpCircle, XCircle } from "lucide-react";
import { Badge } from "@/components/ui";
import type {
  FindingSeverity,
  FindingStatus,
  LineMatchStatus,
  VerificationOverallStatus,
} from "@/types/api";

export function VerificationOverallBadge({ status }: { status: VerificationOverallStatus }) {
  switch (status) {
    case "verified":
      return (
        <Badge tone="teal">
          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
          <span>Verified</span>
        </Badge>
      );
    case "mismatch_detected":
      return (
        <Badge tone="red">
          <XCircle className="h-3 w-3" aria-hidden="true" />
          <span>Mismatch Detected</span>
        </Badge>
      );
    case "attention_required":
      return (
        <Badge tone="amber">
          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
          <span>Attention Required</span>
        </Badge>
      );
    default:
      return (
        <Badge tone="neutral">
          <Clock className="h-3 w-3" aria-hidden="true" />
          <span>Incomplete Evidence</span>
        </Badge>
      );
  }
}

export function FindingStatusBadge({ status }: { status: FindingStatus }) {
  switch (status) {
    case "pass":
      return (
        <Badge tone="teal">
          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
          <span>Pass</span>
        </Badge>
      );
    case "fail":
      return (
        <Badge tone="red">
          <XCircle className="h-3 w-3" aria-hidden="true" />
          <span>Mismatch</span>
        </Badge>
      );
    case "warning":
      return (
        <Badge tone="amber">
          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
          <span>Warning</span>
        </Badge>
      );
    case "uncertain":
      return (
        <Badge tone="blue">
          <HelpCircle className="h-3 w-3" aria-hidden="true" />
          <span>Uncertain</span>
        </Badge>
      );
    default:
      return (
        <Badge tone="neutral">
          <Clock className="h-3 w-3" aria-hidden="true" />
          <span>Missing</span>
        </Badge>
      );
  }
}

export function FindingSeverityBadge({ severity }: { severity: FindingSeverity }) {
  switch (severity) {
    case "critical":
    case "high":
      return <Badge tone="red" className="uppercase text-[10px]">{severity}</Badge>;
    case "medium":
      return <Badge tone="amber" className="uppercase text-[10px]">{severity}</Badge>;
    case "low":
      return <Badge tone="blue" className="uppercase text-[10px]">{severity}</Badge>;
    default:
      return <Badge tone="neutral" className="uppercase text-[10px]">{severity}</Badge>;
  }
}

export function LineMatchBadge({ status }: { status: LineMatchStatus }) {
  switch (status) {
    case "matched":
      return <Badge tone="teal">Match</Badge>;
    case "mismatch":
      return <Badge tone="red">Mismatch</Badge>;
    case "partial":
      return <Badge tone="amber">Partial</Badge>;
    case "uncertain":
      return <Badge tone="blue">Uncertain</Badge>;
    default:
      return <Badge tone="neutral">Missing</Badge>;
  }
}
