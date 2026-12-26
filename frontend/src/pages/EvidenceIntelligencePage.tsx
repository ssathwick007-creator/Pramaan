import { Sparkles } from "lucide-react";
import { ModulePlaceholder } from "@/components/ui";

export function EvidenceIntelligencePage() {
  return (
    <ModulePlaceholder
      title="Evidence Intelligence"
      description="Structured, citation-backed case intelligence highlighting gaps, conflicts, and next evidence steps."
      icon={Sparkles}
      plannedCapabilities={[
        "Structured gap and conflict briefs grounded strictly in verified document facts",
        "Clickable page and field citations linking directly to uploaded evidence",
        "Prioritized evidence collection checklist for missing or inconsistent records",
        "Clear non-advisory boundaries with zero payment-approval or guarantee claims",
      ]}
    />
  );
}
