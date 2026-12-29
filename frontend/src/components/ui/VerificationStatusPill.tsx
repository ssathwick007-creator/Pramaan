import { AlertTriangle, CheckCircle2, Clock, FileWarning, Sparkles } from "lucide-react";

export type VerificationStatusKind =
  | "verified"
  | "warning"
  | "missing"
  | "uncertain"
  | "pending";

const STATUS_CONFIG: Record<
  VerificationStatusKind,
  { label: string; classes: string; dot: string; Icon: typeof CheckCircle2 }
> = {
  verified: {
    label: "Verified Check",
    classes: "border-[#ABEFC6] bg-[#ECFDF3] text-[#168653]",
    dot: "bg-[#168653]",
    Icon: CheckCircle2,
  },
  warning: {
    label: "Discrepancy Warning",
    classes: "border-[#F7D7A2] bg-[#FEF7EC] text-[#B37218]",
    dot: "bg-[#D18A27]",
    Icon: AlertTriangle,
  },
  missing: {
    label: "Missing Evidence",
    classes: "border-[#FECACA] bg-[#FEF2F2] text-[#D64545]",
    dot: "bg-[#D64545]",
    Icon: FileWarning,
  },
  uncertain: {
    label: "Needs Review",
    classes: "border-[#7057D9]/25 bg-[#F3F0FD] text-[#5B42C4]",
    dot: "bg-[#7057D9]",
    Icon: Sparkles,
  },
  pending: {
    label: "Awaiting Input",
    classes: "border-[#E3E8EF] bg-[#F5F7FA] text-[#667085]",
    dot: "bg-[#94A3B8]",
    Icon: Clock,
  },
};

export interface VerificationStatusPillProps {
  kind: VerificationStatusKind;
  label?: string;
}

export function VerificationStatusPill({ kind, label }: VerificationStatusPillProps) {
  const cfg = STATUS_CONFIG[kind];
  const Icon = cfg.Icon;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${cfg.classes}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{label ?? cfg.label}</span>
    </span>
  );
}
