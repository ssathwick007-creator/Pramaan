import { useId } from "react";
import { ArrowUpRight } from "lucide-react";
import { Link } from "react-router-dom";
import { Badge } from "@/components/ui";
import type { AgentComparisonRow, AgentDocumentAnalysisItem } from "@/types/api";

function ComparisonStatusPill({ status }: { status: AgentComparisonRow["status"] }) {
  if (status === "match") return <Badge tone="success">Match</Badge>;
  if (status === "mismatch") return <Badge tone="error">Mismatch</Badge>;
  if (status === "warning") return <Badge tone="warning">Attention</Badge>;
  if (status === "uncertain") return <Badge tone="amber">Uncertain</Badge>;
  return <Badge tone="neutral">Missing</Badge>;
}

export interface EvidenceStatusTableProps {
  documentAnalyses?: AgentDocumentAnalysisItem[];
  comparisonRows?: AgentComparisonRow[];
  onNavigate?: () => void;
}

export function EvidenceStatusTable({
  documentAnalyses = [],
  comparisonRows = [],
  onNavigate,
}: EvidenceStatusTableProps) {
  const captionId = useId();
  if (documentAnalyses.length === 0 && comparisonRows.length === 0) {
    return null;
  }

  return (
    <div className="space-y-3">
      {documentAnalyses.length > 0 ? (
        <section aria-label="Evidence Analysis" className="space-y-1.5">
          <p className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#64748B]">
            Evidence Analysis
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            {documentAnalyses.map((docItem) => (
              <div
                key={docItem.category}
                className="rounded-xl border border-[#E2EAF3] bg-white p-3 text-[11px] space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[#172B4D]">{docItem.label}</span>
                  <Badge tone={docItem.availability === "Uploaded" ? "teal" : "amber"}>
                    {docItem.availability}
                  </Badge>
                </div>
                <p className="text-[#475569] leading-snug break-words">{docItem.extracted_summary}</p>
                <div className="flex items-center justify-between gap-2 text-[10px] text-[#64748B] pt-0.5">
                  <span>Extraction: {docItem.extraction_status}</span>
                  {docItem.review_url ? (
                    <Link
                      to={docItem.review_url}
                      onClick={onNavigate}
                      className="inline-flex items-center gap-0.5 font-semibold text-[#2563EB] hover:underline"
                    >
                      <span>Inspect</span>
                      <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                    </Link>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {comparisonRows.length > 0 ? (
        <section aria-label="Document Evidence Comparison" className="space-y-1.5">
          <p className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#64748B]">
            Document Evidence Comparison
          </p>
          <div
            tabIndex={0}
            role="region"
            aria-labelledby={captionId}
            className="overflow-x-auto rounded-xl border border-[#E2EAF3] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
          >
            <table className="w-full min-w-[480px] border-separate border-spacing-0 text-left text-xs">
              <caption id={captionId} className="sr-only">
                Cross-document evidence comparison across Purchase Order, Tax Invoice, Delivery Challans, and GRN
              </caption>
              <thead className="sticky top-0 z-10 bg-[#EDF5FC] text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                <tr>
                  <th scope="col" className="sticky left-0 z-20 bg-[#EDF5FC] px-3 py-2.5 border-b border-[#E2EAF3]">
                    Dimension
                  </th>
                  <th scope="col" className="px-3 py-2.5 border-b border-[#E2EAF3]">
                    PO
                  </th>
                  <th scope="col" className="px-3 py-2.5 border-b border-[#E2EAF3]">
                    Invoice
                  </th>
                  <th scope="col" className="px-3 py-2.5 border-b border-[#E2EAF3]">
                    Challans
                  </th>
                  <th scope="col" className="px-3 py-2.5 border-b border-[#E2EAF3]">
                    GRN
                  </th>
                  <th scope="col" className="px-3 py-2.5 border-b border-[#E2EAF3]">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody className="bg-white text-[11px]">
                {comparisonRows.map((row) => (
                  <tr key={row.dimension} className="hover:bg-[#F5F9FE] transition-colors">
                    <th
                      scope="row"
                      className="sticky left-0 bg-white px-3 py-2 font-semibold text-[#172B4D] text-left border-b border-[#E2EAF3]"
                    >
                      {row.dimension}
                    </th>
                    <td className="px-3 py-2 text-[#172B4D] tabular-nums border-b border-[#E2EAF3]">
                      {row.po_value ?? "—"}
                    </td>
                    <td className="px-3 py-2 text-[#172B4D] tabular-nums border-b border-[#E2EAF3]">
                      {row.invoice_value ?? "—"}
                    </td>
                    <td className="px-3 py-2 text-[#172B4D] tabular-nums border-b border-[#E2EAF3]">
                      {row.challan_value ?? "—"}
                    </td>
                    <td className="px-3 py-2 text-[#172B4D] tabular-nums border-b border-[#E2EAF3]">
                      {row.grn_value ?? "—"}
                    </td>
                    <td className="px-3 py-2 border-b border-[#E2EAF3]">
                      <ComparisonStatusPill status={row.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </div>
  );
}
