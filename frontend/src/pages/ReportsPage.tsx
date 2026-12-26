import { FileCheck2 } from "lucide-react";
import { ModulePlaceholder } from "@/components/ui";

export function ReportsPage() {
  return (
    <ModulePlaceholder
      title="Reports"
      description="Generate traceable Evidence Dossiers and structured exports for internal review or escalation prep."
      icon={FileCheck2}
      plannedCapabilities={[
        "Compile verified transaction metadata, document index, and rule findings",
        "Include chronological evidence timeline and source-page citations",
        "Export deterministic PDF Evidence Dossier and structured JSON summary",
        "Embed clear provenance metadata and non-advisory compliance disclaimers",
      ]}
    />
  );
}
