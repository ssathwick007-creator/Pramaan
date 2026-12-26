import type { ReactNode } from "react";

export type BadgeTone = "neutral" | "navy" | "blue" | "teal" | "amber" | "red";

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: "bg-[#F1F5F9] text-[#334155] border-[#E2E8F0]",
  navy: "bg-[#142B55]/10 text-[#142B55] border-[#142B55]/20",
  blue: "bg-[#2563EB]/10 text-[#1D4ED8] border-[#2563EB]/20",
  teal: "bg-[#168C83]/10 text-[#116E67] border-[#168C83]/25",
  amber: "bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]",
  red: "bg-[#FEE2E2] text-[#991B1B] border-[#FECACA]",
};

export interface BadgeProps {
  tone?: BadgeTone;
  className?: string;
  children: ReactNode;
}

export function Badge({ tone = "neutral", className = "", children }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold leading-5 ${TONE_CLASSES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}
