import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
  compact?: boolean;
  className?: string;
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  compact = false,
  className = "",
}: EmptyStateProps) {
  return (
    <div
      className={`flex flex-col items-center justify-center rounded-xl border border-dashed border-[#CBD5E1] bg-[#F5F9FE] text-center ${
        compact ? "px-5 py-7" : "px-6 py-10"
      } ${className}`}
    >
      <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-[#E2EAF3] bg-white text-[#2563EB] shadow-2xs">
        <Icon className="h-5 w-5" aria-hidden="true" />
      </div>
      <h3 className="mt-3.5 text-sm font-bold text-[#172B4D]">{title}</h3>
      <p className="mt-1 max-w-md text-xs leading-relaxed text-[#64748B]">{description}</p>
      {action ? <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">{action}</div> : null}
    </div>
  );
}
