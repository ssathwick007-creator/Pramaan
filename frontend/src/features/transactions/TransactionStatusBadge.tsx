import { Badge, type BadgeTone } from "@/components/ui";
import type { TransactionStatus } from "@/types/api";

const STATUS_META: Record<TransactionStatus, { label: string; tone: BadgeTone; dot: string }> = {
  draft: { label: "Draft", tone: "neutral", dot: "bg-[#667085]" },
  active: { label: "Active Claim", tone: "teal", dot: "bg-[#168C83]" },
  archived: { label: "Archived", tone: "amber", dot: "bg-[#D97706]" },
};

export function TransactionStatusBadge({ status }: { status: TransactionStatus }) {
  const meta = STATUS_META[status] ?? STATUS_META.draft;
  return (
    <Badge tone={meta.tone}>
      <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} aria-hidden="true" />
      <span>{meta.label}</span>
    </Badge>
  );
}
