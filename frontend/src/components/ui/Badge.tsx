import type { ReactNode } from "react";

export type BadgeTone =
  | "neutral"
  | "navy"
  | "blue"
  | "teal"
  | "violet"
  | "success"
  | "warning"
  | "error"
  | "amber"
  | "red";

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: "bg-[#F5F9FE] text-[#64748B] border-[#E2EAF3]",
  navy: "bg-[#EDF5FC] text-[#172B4D] border-[#DBEAFE]",
  blue: "bg-[#DBEAFE] text-[#1D4ED8] border-[#60A5FA]/40",
  teal: "bg-[#E6F7F6] text-[#0D8A85] border-[#0F9F9A]/30",
  violet: "bg-[#EEF2FF] text-[#4F46E5] border-[#6366F1]/25",
  success: "bg-[#ECFDF5] text-[#16A34A] border-[#BBF7D0]",
  warning: "bg-[#FFFBEB] text-[#D97706] border-[#FDE68A]",
  error: "bg-[#FEF2F2] text-[#DC2626] border-[#FECACA]",
  amber: "bg-[#FFFBEB] text-[#D97706] border-[#FDE68A]",
  red: "bg-[#FEF2F2] text-[#DC2626] border-[#FECACA]",
};

export interface BadgeProps {
  tone?: BadgeTone;
  className?: string;
  children: ReactNode;
}

export function Badge({ tone = "neutral", className = "", children }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium leading-5 whitespace-nowrap ${TONE_CLASSES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}
