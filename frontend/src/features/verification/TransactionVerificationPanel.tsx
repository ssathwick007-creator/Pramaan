import {
  AlertTriangle,
  ExternalLink,
  GitCompareArrows,
  Play,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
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
} from "@/components/ui";
import {
  FindingSeverityBadge,
  FindingStatusBadge,
  LineMatchBadge,
  VerificationOverallBadge,
} from "@/features/verification/VerificationStatusBadge";
import {
  ApiRequestError,
  getTransactionVerification,
  runTransactionVerification,
} from "@/lib/api";
import { formatDateTime } from "@/lib/formatters";
import type {
  FindingStatus,
  TransactionDetailResponse,
  VerificationRunDetailResponse,
} from "@/types/api";

export interface TransactionVerificationPanelProps {
  transaction: TransactionDetailResponse;
  canWrite: boolean;
  refreshSignal?: string;
  onVerified?: () => void;
}

type FindingFilter = "all" | "issues" | FindingStatus;

export function TransactionVerificationPanel({
  transaction,
  canWrite,
  refreshSignal,
  onVerified,
}: TransactionVerificationPanelProps) {
  const [run, setRun] = useState<VerificationRunDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [isRunning, setIsRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [hideMatchedLines, setHideMatchedLines] = useState(false);
  const [findingFilter, setFindingFilter] = useState<FindingFilter>("all");

  const loadVerification = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getTransactionVerification(transaction.id);
      setRun(data);
      setError(null);
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 404) {
        setRun(null);
        setError(null);
      } else {
        setError(
          err instanceof ApiRequestError
            ? err.message
            : "Unable to load verification results.",
        );
      }
    } finally {
      setLoading(false);
    }
  }, [transaction.id, refreshSignal]);

  useEffect(() => {
    void loadVerification();
  }, [loadVerification]);

  const handleRunVerification = async () => {
    if (isRunning) return;
    setIsRunning(true);
    setError(null);
    setNotice(null);
    try {
      const result = await runTransactionVerification(transaction.id);
      setRun(result);
      setNotice(
        `Verification completed (${result.passed_count} passed, ${result.failed_count} failed, ${result.warning_count} warnings).`,
      );
      onVerified?.();
    } catch (err) {
      setError(
        err instanceof ApiRequestError
          ? err.message
          : "Unable to execute cross-document verification.",
      );
    } finally {
      setIsRunning(false);
    }
  };

  const visibleLines = useMemo(() => {
    if (!run) return [];
    return hideMatchedLines
      ? run.line_comparisons.filter((line) => line.match_status !== "matched")
      : run.line_comparisons;
  }, [run, hideMatchedLines]);

  const visibleFindings = useMemo(() => {
    if (!run) return [];
    if (findingFilter === "all") return run.findings;
    if (findingFilter === "issues") {
      return run.findings.filter((f) => f.status !== "pass");
    }
    return run.findings.filter((f) => f.status === findingFilter);
  }, [run, findingFilter]);

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-4.5 w-4.5 text-[#142B55]" aria-hidden="true" />
              <span>Cross-Document Verification</span>
            </CardTitle>
            {run ? <VerificationOverallBadge status={run.overall_status} /> : null}
            {run?.is_stale ? (
              <Badge tone="amber">
                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                <span>Documents Changed · Re-run Recommended</span>
              </Badge>
            ) : null}
          </div>
          <CardDescription>
            Automated rule comparison across Purchase Order, Tax Invoice, Delivery Challans,
            and Goods Receipt Note using validated and human-corrected values.
          </CardDescription>
        </div>

        {canWrite && transaction.status !== "archived" ? (
          <Button
            type="button"
            variant={run ? "secondary" : "primary"}
            size="sm"
            disabled={isRunning}
            onClick={() => void handleRunVerification()}
          >
            {run ? (
              <RefreshCw
                className={`h-3.5 w-3.5 ${isRunning ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
            ) : (
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>
              {isRunning
                ? "Verifying…"
                : run
                  ? "Re-run Verification"
                  : "Run Verification"}
            </span>
          </Button>
        ) : null}
      </CardHeader>

      <CardContent className="space-y-5">
        {notice ? <AlertBanner tone="success" title={notice} /> : null}
        {error ? <AlertBanner tone="error" title={error} /> : null}

        {loading ? (
          <div className="space-y-3">
            <Skeleton className="h-20 rounded-xl" />
            <Skeleton className="h-40 rounded-xl" />
          </div>
        ) : !run ? (
          <EmptyState
            icon={GitCompareArrows}
            title="Cross-document verification not yet run"
            description="Upload and extract your Purchase Order, Tax Invoice, Delivery Challans, and GRN, then run automated verification to surface mismatches, partial deliveries, and missing evidence."
            action={
              canWrite && transaction.status !== "archived" ? (
                <Button type="button" size="sm" onClick={() => void handleRunVerification()}>
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Run Verification Checks</span>
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            {/* Run KPI Strip */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <div className="rounded-xl border border-[#E3E8EF] bg-[#F8FAFC] p-3">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#667085]">
                  Rules Checked
                </p>
                <p className="mt-1 text-xl font-extrabold text-[#17243A] tabular-nums">
                  {run.total_rules_checked}
                </p>
              </div>
              <div className="rounded-xl border border-[#168C83]/25 bg-[#168C83]/6 p-3">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#0F6E67]">
                  Passed
                </p>
                <p className="mt-1 text-xl font-extrabold text-[#0F6E67] tabular-nums">
                  {run.passed_count}
                </p>
              </div>
              <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#B45309]">
                  Warnings
                </p>
                <p className="mt-1 text-xl font-extrabold text-[#B45309] tabular-nums">
                  {run.warning_count}
                </p>
              </div>
              <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#B91C1C]">
                  Mismatches
                </p>
                <p className="mt-1 text-xl font-extrabold text-[#B91C1C] tabular-nums">
                  {run.failed_count}
                </p>
              </div>
              <div className="col-span-2 rounded-xl border border-[#E3E8EF] bg-[#F8FAFC] p-3 sm:col-span-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#667085]">
                  Missing / Uncertain
                </p>
                <p className="mt-1 text-xl font-extrabold text-[#142B55] tabular-nums">
                  {run.missing_count + run.uncertain_count}
                </p>
              </div>
            </div>

            {/* 3-Way Line-Item Matching Matrix */}
            {run.line_comparisons.length > 0 ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-[#17243A]">
                      3-Way Line-Item Matching ({run.line_comparisons.length})
                    </h3>
                    <p className="text-xs text-[#667085]">
                      Compares PO ordered items, Tax Invoice billed quantities &amp; rates,
                      cumulative Delivery Challan dispatches, and buyer GRN receipt.
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#475569] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={hideMatchedLines}
                      onChange={(e) => setHideMatchedLines(e.target.checked)}
                      className="h-4 w-4 rounded border-[#CBD5E1] text-[#142B55]"
                    />
                    <span>Hide matched items</span>
                  </label>
                </div>

                {visibleLines.length === 0 ? (
                  <p className="rounded-xl border border-[#E3E8EF] bg-[#F8FAFC] p-4 text-xs text-[#667085]">
                    All line items matched cleanly across attached documents.
                  </p>
                ) : (
                  <>
                    <div className="hidden overflow-x-auto rounded-xl border border-[#E3E8EF] md:block">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead className="bg-[#F5F7FA] text-[11px] font-bold uppercase tracking-wider text-[#667085]">
                          <tr>
                            <th className="border-b border-[#E3E8EF] px-3.5 py-2.5">Item</th>
                            <th className="border-b border-[#E3E8EF] px-3.5 py-2.5 text-right">
                              PO Qty / Rate
                            </th>
                            <th className="border-b border-[#E3E8EF] px-3.5 py-2.5 text-right">
                              Invoiced Qty / Rate
                            </th>
                            <th className="border-b border-[#E3E8EF] px-3.5 py-2.5 text-right">
                              Delivered (DCs)
                            </th>
                            <th className="border-b border-[#E3E8EF] px-3.5 py-2.5 text-right">
                              GRN Received
                            </th>
                            <th className="border-b border-[#E3E8EF] px-3.5 py-2.5">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E3E8EF] bg-white">
                          {visibleLines.map((line) => (
                            <tr key={line.id} className="align-top hover:bg-[#F8FAFC]">
                              <td className="px-3.5 py-3">
                                <div className="font-semibold text-[#17243A]">
                                  {line.description ?? "Unnamed Item"}
                                </div>
                                {line.product_code ? (
                                  <div className="font-mono text-[11px] text-[#667085]">
                                    {line.product_code}
                                  </div>
                                ) : null}
                                {line.notes ? (
                                  <p className="mt-1 text-[11px] text-[#667085]">{line.notes}</p>
                                ) : null}
                              </td>
                              <td className="px-3.5 py-3 text-right tabular-nums">
                                <div className="font-semibold text-[#17243A]">
                                  {line.po_qty ?? "—"}
                                </div>
                                <div className="text-[11px] text-[#667085]">
                                  {line.po_unit_price ? `@ ${line.po_unit_price}` : "—"}
                                </div>
                              </td>
                              <td className="px-3.5 py-3 text-right tabular-nums">
                                <div className="font-semibold text-[#17243A]">
                                  {line.invoiced_qty ?? "—"}
                                </div>
                                <div className="text-[11px] text-[#667085]">
                                  {line.invoiced_unit_price ? `@ ${line.invoiced_unit_price}` : "—"}
                                </div>
                              </td>
                              <td className="px-3.5 py-3 text-right font-semibold text-[#17243A] tabular-nums">
                                {line.cumulative_delivered_qty ?? "—"}
                              </td>
                              <td className="px-3.5 py-3 text-right font-semibold text-[#17243A] tabular-nums">
                                {line.grn_received_qty ?? "—"}
                              </td>
                              <td className="px-3.5 py-3">
                                <LineMatchBadge status={line.match_status} />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile cards */}
                    <div className="space-y-2.5 md:hidden">
                      {visibleLines.map((line) => (
                        <div
                          key={line.id}
                          className="rounded-xl border border-[#E3E8EF] bg-[#F8FAFC] p-3.5 space-y-2 text-xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="font-bold text-[#17243A]">
                                {line.description ?? "Unnamed Item"}
                              </p>
                              {line.product_code ? (
                                <p className="font-mono text-[11px] text-[#667085]">
                                  {line.product_code}
                                </p>
                              ) : null}
                            </div>
                            <LineMatchBadge status={line.match_status} />
                          </div>
                          <div className="grid grid-cols-2 gap-2 text-[11px] tabular-nums">
                            <div>PO: {line.po_qty ?? "—"} @ {line.po_unit_price ?? "—"}</div>
                            <div>Inv: {line.invoiced_qty ?? "—"} @ {line.invoiced_unit_price ?? "—"}</div>
                            <div>Delivered: {line.cumulative_delivered_qty ?? "—"}</div>
                            <div>GRN: {line.grn_received_qty ?? "—"}</div>
                          </div>
                          {line.notes ? <p className="text-[11px] text-[#667085]">{line.notes}</p> : null}
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            ) : null}

            {/* Verification Findings Inspector */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#17243A]">
                  Verification Findings ({visibleFindings.length})
                </h3>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { key: "all", label: "All" },
                      { key: "issues", label: "Issues & Warnings" },
                      { key: "fail", label: "Mismatches" },
                      { key: "pass", label: "Passed" },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setFindingFilter(tab.key)}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                        findingFilter === tab.key
                          ? "border-[#2563EB] bg-[#2563EB] text-white"
                          : "border-[#E2EAF3] bg-white text-[#64748B] hover:bg-[#EDF5FC] hover:text-[#172B4D]"
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5">
                {visibleFindings.map((finding) => (
                  <div
                    key={finding.id}
                    className="rounded-xl border border-[#E3E8EF] bg-white p-4 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <FindingStatusBadge status={finding.status} />
                        <FindingSeverityBadge severity={finding.severity} />
                        <span className="text-sm font-bold text-[#17243A]">{finding.title}</span>
                      </div>
                      <span className="font-mono text-[11px] text-[#667085]">{finding.rule_code}</span>
                    </div>

                    <p className="text-xs leading-relaxed text-[#475569]">{finding.explanation}</p>

                    {(finding.expected_value !== null || finding.actual_value !== null) ? (
                      <div className="grid gap-2 rounded-lg bg-[#F8FAFC] p-2.5 text-xs sm:grid-cols-3">
                        <div>
                          <span className="block text-[10px] font-bold uppercase text-[#667085]">
                            Expected
                          </span>
                          <span className="font-semibold text-[#17243A] tabular-nums">
                            {finding.expected_value ?? "—"}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] font-bold uppercase text-[#667085]">
                            Actual
                          </span>
                          <span className="font-semibold text-[#17243A] tabular-nums">
                            {finding.actual_value ?? "—"}
                          </span>
                        </div>
                        {finding.variance_amount !== null ? (
                          <div>
                            <span className="block text-[10px] font-bold uppercase text-[#667085]">
                              Variance
                            </span>
                            <span className="font-bold text-[#B91C1C] tabular-nums">
                              {finding.variance_amount}
                            </span>
                          </div>
                        ) : null}
                      </div>
                    ) : null}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {finding.affected_documents.map((ref, idx) => {
                          if (!ref.document_id) {
                            return (
                              <span
                                key={`ref-${idx}`}
                                className="rounded-md border border-[#E3E8EF] bg-[#F8FAFC] px-2 py-0.5 text-[11px] font-semibold text-[#475569]"
                              >
                                {ref.title}
                              </span>
                            );
                          }
                          const query = new URLSearchParams();
                          if (ref.source_page && ref.source_page >= 1) {
                            query.set("page", String(ref.source_page));
                          }
                          if (ref.field_key && !ref.field_key.startsWith("line_")) {
                            query.set("field", ref.field_key);
                          }
                          const qs = query.toString();
                          const reviewHref = `/documents/${ref.document_id}/review${qs ? `?${qs}` : ""}`;
                          return (
                            <Link
                              key={`${ref.document_id}-${idx}`}
                              to={reviewHref}
                              className="inline-flex items-center gap-1 rounded-md border border-[#E3E8EF] bg-[#F8FAFC] px-2 py-0.5 text-[11px] font-semibold text-[#2563EB] hover:bg-[#EFF6FF]"
                            >
                              <span>
                                {ref.title}
                                {ref.source_page ? ` · Page ${ref.source_page}` : ""}
                                {ref.field_label ? ` · ${ref.field_label}` : ""}
                              </span>
                              <ExternalLink className="h-3 w-3" aria-hidden="true" />
                            </Link>
                          );
                        })}
                      </div>

                      <span className="text-[11px] font-medium text-[#142B55]">
                        Action: {finding.recommended_action}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <p className="text-right text-[11px] text-[#667085] tabular-nums">
              Last verified {formatDateTime(run.completed_at ?? run.created_at)}
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
