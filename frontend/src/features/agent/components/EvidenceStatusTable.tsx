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
  if (documentAnalyses.length === 0 && comparisonRows.length === 0) {
    return null;
  }

  return (
    <div className="space-y-3">
      {documentAnalyses.length > 0 ? (
        <section aria-label="Evidence Analysis" className="space-y-1.5">
          <p className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#667085]">
            Evidence Analysis
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            {documentAnalyses.map((docItem) => (
              <div
                key={docItem.category}
                className="rounded-xl border border-[#E3EAF2] bg-white p-3 text-[11px] space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[#17243A]">{docItem.label}</span>
                  <Badge tone={docItem.availability === "Uploaded" ? "teal" : "amber"}>
                    {docItem.availability}
                  </Badge>
                </div>
                <p className="text-[#475569] leading-snug">{docItem.extracted_summary}</p>
                <div className="flex items-center justify-between gap-2 text-[10px] text-[#667085] pt-0.5">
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
          <p className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#667085]">
            Document Evidence Comparison
          </p>
          <div
            tabIndex={0}
            role="region"
            aria-label="Document Evidence Comparison table"
            className="overflow-x-auto rounded-xl border border-[#E3EAF2] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
          >
            <table className="w-full min-w-[480px] border-collapse text-left text-xs">
              <thead className="sticky top-0 bg-[#F5F8FC] text-[10px] font-bold uppercase tracking-wider text-[#667085]">
                <tr>
                  <th scope="col" className="px-3 py-2.5 border-b border-[#E3EAF2]">
                    Dimension
                  </th>
                  <th scope="col" className="px-3 py-2.5 border-b border-[#E3EAF2]">
                    PO
                  </th>
                  <th scope="col" className="px-3 py-2.5 border-b border-[#E3EAF2]">
                    Invoice
                  </th>
                  <th scope="col" className="px-3 py-2.5 border-b border-[#E3EAF2]">
                    Challans
                  </th>
                  <th scope="col" className="px-3 py-2.5 border-b border-[#E3EAF2]">
                    GRN
                  </th>
                  <th scope="col" className="px-3 py-2.5 border-b border-[#E3EAF2]">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3EAF2] bg-white text-[11px]">
                {comparisonRows.map((row) => (
                  <tr key={row.dimension} className="hover:bg-[#F5F8FC]/65 transition-colors">
                    <th scope="row" className="px-3 py-2 font-semibold text-[#17243A] text-left">
                      {row.dimension}
                    </th>
                    <td className="px-3 py-2 text-[#17243A] tabular-nums">{row.po_value ?? "—"}</td>
                    <td className="px-3 py-2 text-[#17243A] tabular-nums">
                      {row.invoice_value ?? "—"}
                    </td>
                    <td className="px-3 py-2 text-[#17243A] tabular-nums">
                      {row.challan_value ?? "—"}
                    </td>
                    <td className="px-3 py-2 text-[#17243A] tabular-nums">
                      {row.grn_value ?? "—"}
                    </td>
                    <td className="px-3 py-2">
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
