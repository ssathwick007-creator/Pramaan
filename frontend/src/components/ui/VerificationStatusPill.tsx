import { AlertTriangle, CheckCircle2, Clock, FileWarning, HelpCircle } from "lucide-react";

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
    classes: "border-[#BBF7D0] bg-[#ECFDF5] text-[#16A34A]",
    dot: "bg-[#16A34A]",
    Icon: CheckCircle2,
  },
  warning: {
    label: "Discrepancy Warning",
    classes: "border-[#FDE68A] bg-[#FFFBEB] text-[#D97706]",
    dot: "bg-[#D97706]",
    Icon: AlertTriangle,
  },
  missing: {
    label: "Missing Evidence",
    classes: "border-[#FECACA] bg-[#FEF2F2] text-[#DC2626]",
    dot: "bg-[#DC2626]",
    Icon: FileWarning,
  },
  uncertain: {
    label: "Needs Review",
    classes: "border-[#60A5FA]/40 bg-[#EFF6FF] text-[#2563EB]",
    dot: "bg-[#2563EB]",
    Icon: HelpCircle,
  },
  pending: {
    label: "Awaiting Input",
    classes: "border-[#E2EAF3] bg-[#F5F9FE] text-[#64748B]",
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
