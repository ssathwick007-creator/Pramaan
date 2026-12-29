import {
  FileSpreadsheet,
  FileText,
  FolderOpen,
  PackageCheck,
  Truck,
  type LucideIcon,
} from "lucide-react";
import type { BadgeTone } from "@/components/ui";
import { formatFileSize } from "@/lib/formatters";
import type { DocumentCategory } from "@/types/api";

export interface DocumentCategoryMeta {
  value: DocumentCategory;
  label: string;
  shortLabel: string;
  description: string;
  tone: BadgeTone;
  icon: LucideIcon;
  coreEvidence: boolean;
}

export const DOCUMENT_CATEGORIES: DocumentCategoryMeta[] = [
  {
    value: "purchase_order",
    label: "Purchase Order",
    shortLabel: "PO",
    description: "Buyer-issued purchase order specifying line items, quantities, and price terms.",
    tone: "navy",
    icon: FileText,
    coreEvidence: true,
  },
  {
    value: "tax_invoice",
    label: "Tax Invoice",
    shortLabel: "Invoice",
    description: "GST tax invoice raised by the supplier matching the payment claim amount.",
    tone: "blue",
    icon: FileSpreadsheet,
    coreEvidence: true,
  },
  {
    value: "delivery_challan",
    label: "Delivery Challan",
    shortLabel: "Challan",
    description: "Dispatch challan, lorry receipt, or transport proof of shipment.",
    tone: "teal",
    icon: Truck,
    coreEvidence: true,
  },
  {
    value: "goods_receipt_note",
    label: "Goods Receipt Note",
    shortLabel: "GRN",
    description: "Buyer acknowledgment confirming receipt and inspection of delivered goods.",
    tone: "amber",
    icon: PackageCheck,
    coreEvidence: true,
  },
  {
    value: "other",
    label: "Supporting Document",
    shortLabel: "Other",
    description: "E-way bills, correspondence, weighbridge slips, or supplementary evidence.",
    tone: "neutral",
    icon: FolderOpen,
    coreEvidence: false,
  },
];

export const DOCUMENT_CATEGORY_MAP: Record<DocumentCategory, DocumentCategoryMeta> =
  DOCUMENT_CATEGORIES.reduce(
    (acc, item) => {
      acc[item.value] = item;
      return acc;
    },
    {} as Record<DocumentCategory, DocumentCategoryMeta>,
  );

const ALLOWED_EXTENSIONS = new Set([".pdf", ".jpg", ".jpeg", ".png"]);
const ALLOWED_MIME_TYPES = new Set(["application/pdf", "image/jpeg", "image/pjpeg", "image/png"]);

export function validateDocumentFileClient(file: File, maxSizeBytes: number): string | null {
  const dotIdx = file.name.lastIndexOf(".");
  const ext = dotIdx >= 0 ? file.name.slice(dotIdx).toLowerCase() : "";
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return "Unsupported file format. Please choose a PDF, JPG, or PNG file.";
  }
  if (file.type && !ALLOWED_MIME_TYPES.has(file.type.toLowerCase())) {
    return "Selected file MIME type is not supported. Upload PDF, JPG, or PNG files only.";
  }
  if (file.size <= 0) {
    return "Selected file is empty and cannot be uploaded.";
  }
  if (file.size > maxSizeBytes) {
    return `File exceeds the ${formatFileSize(maxSizeBytes)} upload limit.`;
  }
  return null;
}

export function deriveTitleFromFilename(filename: string): string {
  const dotIdx = filename.lastIndexOf(".");
  const base = dotIdx > 0 ? filename.slice(0, dotIdx) : filename;
  return base.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
}
