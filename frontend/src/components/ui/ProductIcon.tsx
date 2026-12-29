import {
  Activity,
  Bot,
  BrainCircuit,
  Building2,
  ChartNoAxesCombined,
  CircleAlert,
  CircleCheck,
  CircleHelp,
  CircleX,
  ClipboardList,
  CloudUpload,
  Download,
  FileChartColumnIncreasing,
  FileWarning,
  Files,
  LayoutDashboard,
  PackageCheck,
  ReceiptText,
  ScrollText,
  Search,
  Settings2,
  ShieldCheck,
  Truck,
  Users,
  type LucideIcon,
} from "lucide-react";
import { useState, type ComponentType } from "react";
import aiAgentIconUrl from "@/assets/icons/ai-agent.png";
import dashboardIconUrl from "@/assets/icons/dashboard.png";
import documentsIconUrl from "@/assets/icons/documents.png";
import intelligenceIconUrl from "@/assets/icons/evidence-intelligence.png";
import reportsIconUrl from "@/assets/icons/reports.png";
import transactionsIconUrl from "@/assets/icons/transactions.png";
import verificationIconUrl from "@/assets/icons/verification.png";

export type ProductIconTone =
  | "default"
  | "on-dark"
  | "on-dark-muted"
  | "on-light"
  | "on-light-muted"
  | "white"
  | "on-light-hover-invert";

export interface ProductIconComponentProps {
  className?: string;
  tone?: ProductIconTone;
  "aria-hidden"?: boolean;
  "aria-label"?: string;
}

const TONE_COLOR_CLASSES: Record<ProductIconTone, string> = {
  default: "",
  "on-dark": "text-[#20C4B2]",
  "on-dark-muted": "text-[#C7D2E3] group-hover:text-white",
  "on-light": "text-[#2563EB]",
  "on-light-muted": "text-[#64748B] group-hover:text-[#2563EB]",
  white: "text-white",
  "on-light-hover-invert": "text-[#172B4D] group-hover:text-white",
};

function createMaskedCustomIcon(src: string, FallbackIcon: LucideIcon) {
  return function CustomMaskedProductIcon({
    className = "h-[22px] w-[22px]",
    tone = "default",
    "aria-hidden": ariaHidden,
    "aria-label": ariaLabel,
  }: ProductIconComponentProps) {
    const [assetFailed, setAssetFailed] = useState(false);
    const toneClass = TONE_COLOR_CLASSES[tone];

    if (assetFailed) {
      return (
        <FallbackIcon
          className={`shrink-0 ${toneClass} ${className}`}
          aria-hidden={ariaLabel ? undefined : (ariaHidden ?? true)}
          aria-label={ariaLabel}
        />
      );
    }

    return (
      <>
        <img
          src={src}
          alt=""
          aria-hidden="true"
          onError={() => setAssetFailed(true)}
          className="hidden"
        />
        <span
          role={ariaLabel ? "img" : undefined}
          aria-label={ariaLabel}
          aria-hidden={ariaLabel ? undefined : (ariaHidden ?? true)}
          data-icon-src={src}
          style={{
            WebkitMaskImage: `url("${src}")`,
            maskImage: `url("${src}")`,
            WebkitMaskSize: "contain",
            maskSize: "contain",
            WebkitMaskRepeat: "no-repeat",
            maskRepeat: "no-repeat",
            WebkitMaskPosition: "center",
            maskPosition: "center",
          }}
          className={`inline-block shrink-0 bg-current transition-colors duration-150 select-none ${toneClass} ${className}`}
        />
      </>
    );
  };
}

export const CUSTOM_NAV_ICON_ASSETS = {
  dashboard: dashboardIconUrl,
  transactions: transactionsIconUrl,
  documents: documentsIconUrl,
  verification: verificationIconUrl,
  intelligence: intelligenceIconUrl,
  reports: reportsIconUrl,
} as const;

export const CUSTOM_PRODUCT_ASSETS = {
  ...CUSTOM_NAV_ICON_ASSETS,
  aiAgent: aiAgentIconUrl,
} as const;

/**
 * Centralized icon registry pairing PRAMAAN's seven custom assets
 * with Lucide utility/domain icons and automatic Lucide fallbacks on load failure.
 */
export const PRODUCT_ICONS = {
  dashboard: createMaskedCustomIcon(dashboardIconUrl, LayoutDashboard),
  transactions: createMaskedCustomIcon(transactionsIconUrl, ReceiptText),
  documents: createMaskedCustomIcon(documentsIconUrl, Files),
  purchaseOrder: ClipboardList,
  invoice: ReceiptText,
  deliveryChallan: Truck,
  goodsReceipt: PackageCheck,
  verification: createMaskedCustomIcon(verificationIconUrl, ShieldCheck),
  intelligence: createMaskedCustomIcon(intelligenceIconUrl, BrainCircuit),
  readiness: ChartNoAxesCombined,
  reports: createMaskedCustomIcon(reportsIconUrl, FileChartColumnIncreasing),
  aiAgent: createMaskedCustomIcon(aiAgentIconUrl, Bot),
  settings: Settings2,
  business: Building2,
  accounts: Users,
  systemHealth: Activity,
  auditTrail: ScrollText,
  search: Search,
  upload: CloudUpload,
  download: Download,
  success: CircleCheck,
  warning: CircleAlert,
  error: CircleX,
  missingEvidence: FileWarning,
  uncertain: CircleHelp,
} as const satisfies Record<string, LucideIcon | ComponentType<ProductIconComponentProps>>;

export type ProductIconName = keyof typeof PRODUCT_ICONS;

export const CUSTOM_NAV_ICON_NAMES = new Set<ProductIconName>([
  "dashboard",
  "transactions",
  "documents",
  "verification",
  "intelligence",
  "reports",
  "aiAgent",
]);

export function ProductIcon({
  name,
  className = "h-[22px] w-[22px]",
  tone = "default",
  label,
}: {
  name: ProductIconName;
  className?: string;
  tone?: ProductIconTone;
  label?: string;
}) {
  const Icon = PRODUCT_ICONS[name];
  if (CUSTOM_NAV_ICON_NAMES.has(name)) {
    const CustomIcon = Icon as ComponentType<ProductIconComponentProps>;
    return (
      <CustomIcon
        className={className}
        tone={tone}
        aria-hidden={label ? undefined : true}
        aria-label={label}
      />
    );
  }
  const LucideGlyph = Icon as LucideIcon;
  return (
    <LucideGlyph
      className={`shrink-0 ${className}`}
      aria-hidden={label ? undefined : true}
      aria-label={label}
    />
  );
}

export {
  Bot,
  LayoutDashboard,
  Files,
  BrainCircuit,
  FileChartColumnIncreasing,
  ShieldCheck,
  ReceiptText,
};
