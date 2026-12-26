import { CheckCircle2 } from "lucide-react";
import { ModulePlaceholder } from "@/components/ui";

export function ReadinessPage() {
  return (
    <ModulePlaceholder
      title="Evidence Readiness"
      description="Deterministic readiness breakdown across order, delivery, billing, and follow-up documentation."
      icon={CheckCircle2}
      plannedCapabilities={[
        "Category-by-category completeness breakdown based on real uploaded & verified checks",
        "Transparent visibility into missing inputs and unresolved human-review items",
        "Chronological Evidence Timeline connecting trade events and verification audits",
        "Factual readiness indicators without automated payment approval claims",
      ]}
    />
  );
}
