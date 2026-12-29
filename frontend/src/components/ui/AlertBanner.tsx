import { AlertCircle, AlertTriangle, CheckCircle2, Info } from "lucide-react";
import type { ReactNode } from "react";

export type AlertTone = "info" | "success" | "warning" | "error";

const ALERT_STYLES: Record<AlertTone, { container: string; iconColor: string; Icon: typeof Info }> = {
  info: {
    container: "border-[#60A5FA]/40 bg-[#EDF5FC] text-[#172B4D]",
    iconColor: "text-[#2563EB]",
    Icon: Info,
  },
  success: {
    container: "border-[#BBF7D0] bg-[#ECFDF5] text-[#14532D]",
    iconColor: "text-[#16A34A]",
    Icon: CheckCircle2,
  },
  warning: {
    container: "border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]",
    iconColor: "text-[#D97706]",
    Icon: AlertTriangle,
  },
  error: {
    container: "border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]",
    iconColor: "text-[#DC2626]",
    Icon: AlertCircle,
  },
};

export interface AlertBannerProps {
  tone?: AlertTone;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}

export function AlertBanner({
  tone = "info",
  title,
  description,
  action,
  className = "",
}: AlertBannerProps) {
  const { container, iconColor, Icon } = ALERT_STYLES[tone];
  const role = tone === "error" || tone === "warning" ? "alert" : "status";

  return (
    <div
      role={role}
      className={`flex flex-col gap-3 rounded-2xl border px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between ${container} ${className}`}
    >
      <div className="flex items-start gap-3 min-w-0">
        <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${iconColor}`} aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-sm font-semibold leading-snug">{title}</p>
          {description ? <p className="mt-0.5 text-xs leading-relaxed opacity-90">{description}</p> : null}
        </div>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
