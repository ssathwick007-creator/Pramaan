import { FolderKanban } from "lucide-react";
import { ModulePlaceholder } from "@/components/ui";

export function TransactionsPage() {
  return (
    <ModulePlaceholder
      title="Transactions"
      description="Manage MSME buyer payment-claim cases, invoice values, counterparties, and case status."
      icon={FolderKanban}
      plannedCapabilities={[
        "Create and filter payment-claim transaction cases by buyer and status",
        "Track invoice number, claimed amount, invoice date, and payment due date",
        "Link buyer counterparty GSTIN and payment terms",
        "Navigate directly into each case's evidence timeline and verification summary",
      ]}
    />
  );
}
