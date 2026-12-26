import { FileText } from "lucide-react";
import { ModulePlaceholder } from "@/components/ui";

export function DocumentsPage() {
  return (
    <ModulePlaceholder
      title="Documents"
      description="Upload, classify, and inspect supporting payment evidence with PyMuPDF rendering and OCR fallback."
      icon={FileText}
      plannedCapabilities={[
        "Upload Purchase Orders, Tax Invoices, Delivery Challans, E-Way Bills, and Ledgers",
        "Extract native PDF text via PyMuPDF with automatic OCR fallback for scans",
        "Human extraction review split-pane with confidence badges and field corrections",
        "Page-level preview with source quote and bounding-box traceability",
      ]}
    />
  );
}
