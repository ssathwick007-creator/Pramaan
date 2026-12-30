import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  GitCompareArrows,
  HelpCircle,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  Skeleton,
  type BadgeTone,
} from "@/components/ui";
import { ApiRequestError, compareTransactionDocuments } from "@/lib/api";
import type { DocumentComparisonResponse } from "@/types/api";

export interface SmartDocumentComparisonProps {
  transactionId: string;
  refreshTrigger?: number;
  selectedPair?: { leftDocId?: string; rightDocId?: string; nonce: number } | null;
}

function rowBadge(status: string): { tone: BadgeTone; label: string } {
  switch (status) {
    case "match":
      return { tone: "teal", label: "Matched" };
    case "mismatch":
      return { tone: "red", label: "Mismatch" };
    case "uncertain":
      return { tone: "amber", label: "Uncertain" };
    case "missing_left":
    case "missing_right":
      return { tone: "warning", label: "Missing on 1 Doc" };
    default:
      return { tone: "neutral", label: "Not Extracted" };
  }
}

export function SmartDocumentComparison({
  transactionId,
  refreshTrigger = 0,
  selectedPair,
}: SmartDocumentComparisonProps) {
  const baseId = useId();
  const [leftDocId, setLeftDocId] = useState<string>("");
  const [rightDocId, setRightDocId] = useState<string>("");
  const [diffsOnly, setDiffsOnly] = useState(false);

  const [data, setData] = useState<DocumentComparisonResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (selectedPair?.leftDocId && selectedPair?.rightDocId) {
      setLeftDocId(selectedPair.leftDocId);
      setRightDocId(selectedPair.rightDocId);
    }
  }, [selectedPair]);

  const loadComparison = useCallback(
    async (lId?: string, rId?: string) => {
      setLoading(true);
      setError(null);
      try {
        const res = await compareTransactionDocuments(transactionId, {
          left_doc_id: lId || undefined,
          right_doc_id: rId || undefined,
        });
        setData(res);
        if (res.left_document && !lId) setLeftDocId(res.left_document.document_id);
        if (res.right_document && !rId) setRightDocId(res.right_document.document_id);
      } catch (err) {
        setError(
          err instanceof ApiRequestError
            ? err.message
            : "Unable to load document comparison.",
        );
      } finally {
        setLoading(false);
      }
    },
    [transactionId],
  );

  useEffect(() => {
    void loadComparison(leftDocId || undefined, rightDocId || undefined);
  }, [loadComparison, leftDocId, rightDocId, refreshTrigger]);

  const visibleFieldRows = useMemo(() => {
    if (!data) return [];
    if (!diffsOnly) return data.field_rows;
    return data.field_rows.filter((r) => r.status !== "match" && r.status !== "both_missing");
  }, [data, diffsOnly]);

  const visibleLineRows = useMemo(() => {
    if (!data) return [];
    if (!diffsOnly) return data.line_rows;
    return data.line_rows.filter((r) => r.status !== "match");
  }, [data, diffsOnly]);

  return (
    <Card id="smart-document-comparison">
      <CardHeader className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="flex items-center gap-2">
              <GitCompareArrows className="h-4.5 w-4.5 text-[#0F9F9A]" aria-hidden="true" />
              <span>Side-by-Side Document Comparison</span>
            </CardTitle>
            {data && data.right_document ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge tone="teal">{data.matched_fields_count} Matched</Badge>
                {data.mismatched_fields_count > 0 ? (
                  <Badge tone="red">{data.mismatched_fields_count} Mismatched</Badge>
                ) : null}
                {data.missing_fields_count > 0 ? (
                  <Badge tone="amber">{data.missing_fields_count} Partial</Badge>
                ) : null}
                {data.uncertain_fields_count > 0 ? (
                  <Badge tone="warning">{data.uncertain_fields_count} Uncertain</Badge>
                ) : null}
              </div>
            ) : null}
          </div>
          <CardDescription>
            {data?.summary ??
              "Compare extracted header totals, GST details, and line items between any two documents."}
          </CardDescription>
        </div>

        {data && data.available_documents.length >= 2 ? (
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2 rounded-lg border border-[#E2EAF3] bg-[#F8FAFC] px-3 py-1.5 text-xs font-semibold text-[#172B4D] cursor-pointer">
              <input
                type="checkbox"
                checked={diffsOnly}
                onChange={(e) => setDiffsOnly(e.target.checked)}
                className="rounded border-[#CBD5E1] text-[#2563EB]"
              />
              <span>Differences only</span>
            </label>
          </div>
        ) : null}
      </CardHeader>

      <CardContent className="space-y-4">
        {loading ? (
          <div className="space-y-3">
            <Skeleton className="h-12 w-full rounded-xl" />
            <Skeleton className="h-36 w-full rounded-xl" />
          </div>
        ) : error ? (
          <AlertBanner
            tone="error"
            title="Could not compare documents"
            description={error}
            action={
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void loadComparison(leftDocId, rightDocId)}
              >
                Retry
              </Button>
            }
          />
        ) : !data || data.available_documents.length < 2 ? (
          <EmptyState
            icon={GitCompareArrows}
            title="Upload at least two documents to compare side by side"
            description="Attach two evidence files (for example, Purchase Order and Tax Invoice) to inspect field-by-field matches and variances."
          />
        ) : (
          <>
            {/* Document Pair Selectors */}
            <div className="grid gap-3 sm:grid-cols-2 rounded-xl border border-[#E2EAF3] bg-[#F5F9FE] p-3.5">
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor={`${baseId}-left`}
                    className="text-xs font-bold text-[#172B4D]"
                  >
                    Left Document (Baseline)
                  </label>
                  {data.left_document ? (
                    <Link
                      to={`/documents/${data.left_document.document_id}/review`}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2563EB] hover:underline"
                    >
                      <span>Open Source</span>
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </Link>
                  ) : null}
                </div>
                <select
                  id={`${baseId}-left`}
                  value={leftDocId}
                  onChange={(e) => setLeftDocId(e.target.value)}
                  className="h-9.5 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#172B4D] focus:border-[#2563EB] focus:outline-none"
                >
                  {data.available_documents.map((opt) => (
                    <option key={opt.document_id} value={opt.document_id}>
                      [{opt.category_label}] {opt.title}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor={`${baseId}-right`}
                    className="text-xs font-bold text-[#172B4D]"
                  >
                    Right Document (Compared Against)
                  </label>
                  {data.right_document ? (
                    <Link
                      to={`/documents/${data.right_document.document_id}/review`}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2563EB] hover:underline"
                    >
                      <span>Open Source</span>
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </Link>
                  ) : null}
                </div>
                <select
                  id={`${baseId}-right`}
                  value={rightDocId}
                  onChange={(e) => setRightDocId(e.target.value)}
                  className="h-9.5 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#172B4D] focus:border-[#2563EB] focus:outline-none"
                >
                  {data.available_documents.map((opt) => (
                    <option key={opt.document_id} value={opt.document_id}>
                      [{opt.category_label}] {opt.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Header Field Comparison Table */}
            <div className="overflow-x-auto rounded-xl border border-[#E2EAF3]">
              <table className="min-w-full divide-y divide-[#E2EAF3] text-xs">
                <caption className="sr-only">Side-by-side extracted header fields</caption>
                <thead className="bg-[#F8FAFC] text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                  <tr>
                    <th scope="col" className="px-3.5 py-2.5 text-left">
                      Field
                    </th>
                    <th scope="col" className="px-3.5 py-2.5 text-left">
                      {data.left_document?.category_label ?? "Left Document"}
                    </th>
                    <th scope="col" className="px-3.5 py-2.5 text-left">
                      {data.right_document?.category_label ?? "Right Document"}
                    </th>
                    <th scope="col" className="px-3.5 py-2.5 text-left">
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2EAF3] bg-white">
                  {visibleFieldRows.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-[#64748B]">
                        No field differences found for the selected documents.
                      </td>
                    </tr>
                  ) : (
                    visibleFieldRows.map((row) => {
                      const badge = rowBadge(row.status);
                      return (
                        <tr
                          key={row.field_key}
                          className={
                            row.status === "mismatch"
                              ? "bg-[#FEF2F2]/40"
                              : row.status === "uncertain"
                                ? "bg-[#FFFBEB]/40"
                                : ""
                          }
                        >
                          <td className="px-3.5 py-2.5 font-semibold text-[#172B4D] whitespace-nowrap">
                            {row.field_label}
                          </td>
                          <td className="px-3.5 py-2.5 text-[#172B4D]">
                            <div className="font-medium">
                              {row.left.value ?? (
                                <span className="italic text-[#94A3B8]">Missing</span>
                              )}
                            </div>
                            {row.left.confidence !== null || row.left.source_page !== null ? (
                              <div className="text-[10px] text-[#64748B] tabular-nums">
                                {row.left.confidence !== null
                                  ? `${Math.round(row.left.confidence * 100)}% conf`
                                  : ""}
                                {row.left.source_page !== null
                                  ? ` · p.${row.left.source_page}`
                                  : ""}
                              </div>
                            ) : null}
                          </td>
                          <td className="px-3.5 py-2.5 text-[#172B4D]">
                            <div className="font-medium">
                              {row.right.value ?? (
                                <span className="italic text-[#94A3B8]">Missing</span>
                              )}
                            </div>
                            {row.right.confidence !== null || row.right.source_page !== null ? (
                              <div className="text-[10px] text-[#64748B] tabular-nums">
                                {row.right.confidence !== null
                                  ? `${Math.round(row.right.confidence * 100)}% conf`
                                  : ""}
                                {row.right.source_page !== null
                                  ? ` · p.${row.right.source_page}`
                                  : ""}
                              </div>
                            ) : null}
                          </td>
                          <td className="px-3.5 py-2.5">
                            <div className="flex flex-col items-start gap-1">
                              <Badge tone={badge.tone}>
                                {row.status === "match" ? (
                                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                                ) : row.status === "mismatch" ? (
                                  <XCircle className="h-3 w-3" aria-hidden="true" />
                                ) : row.status === "uncertain" ? (
                                  <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                                ) : (
                                  <HelpCircle className="h-3 w-3" aria-hidden="true" />
                                )}
                                <span>{badge.label}</span>
                              </Badge>
                              {row.note && row.status !== "match" ? (
                                <span className="text-[11px] text-[#64748B]">{row.note}</span>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Line Items Comparison Table */}
            {visibleLineRows.length > 0 ? (
              <div className="space-y-2">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#64748B]">
                  Line-Item Comparison ({visibleLineRows.length})
                </h4>
                <div className="overflow-x-auto rounded-xl border border-[#E2EAF3]">
                  <table className="min-w-full divide-y divide-[#E2EAF3] text-xs">
                    <caption className="sr-only">Side-by-side extracted line items</caption>
                    <thead className="bg-[#F8FAFC] text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                      <tr>
                        <th scope="col" className="px-3.5 py-2.5 text-left">
                          Item / SKU
                        </th>
                        <th scope="col" className="px-3.5 py-2.5 text-right">
                          Left Qty / Rate
                        </th>
                        <th scope="col" className="px-3.5 py-2.5 text-right">
                          Right Qty / Rate
                        </th>
                        <th scope="col" className="px-3.5 py-2.5 text-left">
                          Comparison
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2EAF3] bg-white">
                      {visibleLineRows.map((line) => {
                        const badge = rowBadge(line.status);
                        return (
                          <tr key={line.line_key}>
                            <td className="px-3.5 py-2.5">
                              <p className="font-semibold text-[#172B4D]">
                                {line.description ?? "Unnamed line item"}
                              </p>
                              {line.product_code ? (
                                <p className="font-mono text-[11px] text-[#64748B]">
                                  SKU: {line.product_code}
                                </p>
                              ) : null}
                            </td>
                            <td className="px-3.5 py-2.5 text-right tabular-nums text-[#172B4D]">
                              {line.left_qty !== null ? (
                                <span>
                                  {line.left_qty} @ {line.left_unit_price ?? "—"}
                                </span>
                              ) : (
                                <span className="text-[#94A3B8]">—</span>
                              )}
                            </td>
                            <td className="px-3.5 py-2.5 text-right tabular-nums text-[#172B4D]">
                              {line.right_qty !== null ? (
                                <span>
                                  {line.right_qty} @ {line.right_unit_price ?? "—"}
                                </span>
                              ) : (
                                <span className="text-[#94A3B8]">—</span>
                              )}
                            </td>
                            <td className="px-3.5 py-2.5">
                              <div className="flex flex-col items-start gap-0.5">
                                <Badge tone={badge.tone}>{badge.label}</Badge>
                                {line.note ? (
                                  <span className="text-[11px] text-[#64748B]">
                                    {line.note}
                                  </span>
                                ) : null}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  );
}
