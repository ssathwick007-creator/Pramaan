import pramaanLogo from "@/assets/pramaan-logo.png";

export interface BrandMarkProps {
  theme?: "light" | "dark";
  compact?: boolean;
}

export function BrandMark({ theme = "dark", compact = false }: BrandMarkProps) {
  const titleColor = theme === "light" ? "text-white" : "text-[#172B4D]";
  const ringClass = theme === "light" ? "ring-white/25" : "ring-[#2563EB]/20";

  return (
    <div className="inline-flex items-center gap-3 min-w-0">
      <img
        src={pramaanLogo}
        alt="PRAMAAN logo"
        width={38}
        height={38}
        className={`h-9.5 w-9.5 rounded-full object-cover ring-1 ${ringClass} shrink-0`}
      />
      {!compact ? (
        <span
          className={`truncate text-[16px] font-extrabold tracking-[0.04em] leading-none ${titleColor}`}
        >
          PRAMAAN
        </span>
      ) : null}
    </div>
  );
}
