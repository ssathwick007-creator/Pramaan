import { ShieldCheck } from "lucide-react";
import { ModulePlaceholder } from "@/components/ui";

export function VerificationPage() {
  return (
    <ModulePlaceholder
      title="Cross-Document Verification"
      description="Run deterministic Python consistency rules across PO, Tax Invoice, Delivery Proof, and Ledger records."
      icon={ShieldCheck}
      plannedCapabilities={[
        "Validate GSTIN identity consistency across business profile, PO, and Tax Invoice",
        "Compare billed amounts, tax arithmetic, and PO limits deterministically",
        "Verify chronological sequence from PO issuance to dispatch, invoice, and due date",
        "Surface exact Pass, Warning, Fail, or Missing Input findings with document citations",
      ]}
    />
  );
}
