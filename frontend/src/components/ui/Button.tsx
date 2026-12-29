import type { ButtonHTMLAttributes, ReactNode } from "react";

type ButtonVariant = "primary" | "accent" | "teal" | "violet" | "secondary" | "ghost" | "danger";
type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  loading?: boolean;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-[#2563EB] text-white hover:bg-[#1D4ED8] active:bg-[#1E40AF] shadow-[0_1px_2px_rgba(37,99,235,0.22)] border border-transparent",
  accent:
    "bg-[#172B4D] text-white hover:bg-[#1E3A8A] active:bg-[#0F172A] shadow-[0_1px_2px_rgba(23,43,77,0.18)] border border-transparent",
  teal:
    "bg-[#0F9F9A] text-white hover:bg-[#0D8A85] active:bg-[#0A6E6A] shadow-[0_1px_2px_rgba(15,159,154,0.22)] border border-transparent",
  violet:
    "bg-[#6366F1] text-white hover:bg-[#4F46E5] active:bg-[#4338CA] shadow-[0_1px_2px_rgba(99,102,241,0.22)] border border-transparent",
  secondary:
    "bg-white text-[#172B4D] border border-[#E2EAF3] hover:bg-[#EDF5FC] hover:border-[#60A5FA]/50 shadow-[0_1px_2px_rgba(23,43,77,0.04)]",
  ghost:
    "bg-transparent text-[#64748B] border border-transparent hover:bg-[#EDF5FC] hover:text-[#172B4D]",
  danger:
    "bg-[#DC2626] text-white hover:bg-[#B91C1C] active:bg-[#991B1B] shadow-xs border border-transparent",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "min-h-9 px-3.5 py-1.5 text-xs font-semibold rounded-lg gap-1.5",
  md: "min-h-10.5 px-4 py-2 text-sm font-semibold rounded-xl gap-2",
  lg: "min-h-12 px-5.5 py-3 text-sm font-bold rounded-xl gap-2",
};

export function Button({
  variant = "primary",
  size = "md",
  fullWidth = false,
  loading = false,
  disabled,
  type = "button",
  className = "",
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={Boolean(disabled || loading)}
      aria-busy={loading || undefined}
      className={`inline-flex items-center justify-center whitespace-nowrap transition-all duration-150 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${fullWidth ? "w-full" : ""} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
