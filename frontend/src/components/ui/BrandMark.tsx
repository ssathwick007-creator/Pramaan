import pramaanLogo from "@/assets/pramaan-logo.png";

export interface BrandMarkProps {
  theme?: "light" | "dark";
  compact?: boolean;
}

export function BrandMark({ theme = "dark", compact = false }: BrandMarkProps) {
  const titleColor = theme === "light" ? "text-white" : "text-[#142B55]";
  const subtitleColor = theme === "light" ? "text-white/75" : "text-[#475569]";

  return (
    <div className="inline-flex items-center gap-3">
      <img
        src={pramaanLogo}
        alt="PRAMAAN logo"
        width={40}
        height={40}
        className="h-10 w-10 rounded-full object-cover ring-1 ring-black/10 shrink-0"
      />
      {!compact ? (
        <div className="min-w-0">
          <div className={`text-base font-extrabold tracking-tight leading-tight ${titleColor}`}>
            PRAMAAN
          </div>
          <div className={`text-[11px] font-medium leading-tight ${subtitleColor}`}>
            Payment Evidence Intelligence
          </div>
        </div>
      ) : null}
    </div>
  );
}
