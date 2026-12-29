import {
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Download,
  FileCheck2,
  FileJson,
  FileText,
  FolderKanban,
  RefreshCw,
} from "lucide-react";
import { useCallback, useEffect, useId, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  DataTable,
  EmptyState,
  ProductIcon,
  Skeleton,
  type TableColumn,
} from "@/components/ui";
import { ReadinessStatusBadge } from "@/features/readiness/ReadinessStatusBadge";
import {
  ApiRequestError,
  downloadTransactionReportFile,
  getReadinessOverview,
  getTransactionReport,
} from "@/lib/api";
import { formatCurrency, formatDateTime, formatFileSize } from "@/lib/formatters";
import type {
  ReadinessOverviewResponse,
  ReportDocumentEntry,
  TransactionReportResponse,
} from "@/types/api";

export function ReportsPage() {
  const { transactionId: routeTxnId } = useParams<{ transactionId?: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const initialTxnId = routeTxnId ?? searchParams.get("transactionId") ?? "";

  const [overview, setOverview] = useState<ReadinessOverviewResponse | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  const [selectedTxnId, setSelectedTxnId] = useState<string>(initialTxnId);
  const [report, setReport] = useState<TransactionReportResponse | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);

  const [exportingFormat, setExportingFormat] = useState<"pdf" | "json" | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const txnSelectId = useId();

  useEffect(() => {
    document.title = "Reports & Evidence Dossiers | PRAMAAN";
  }, []);

  useEffect(() => {
    const paramId = routeTxnId ?? searchParams.get("transactionId");
    if (paramId) setSelectedTxnId(paramId);
  }, [routeTxnId, searchParams]);

  const loadOverview = useCallback(async () => {
    setOverviewLoading(true);
    try {
      const res = await getReadinessOverview();
      setOverview(res);
      setOverviewError(null);
      setSelectedTxnId((prev) => {
        if (prev && res.items.some((item) => item.transaction_id === prev)) return prev;
        return res.items[0]?.transaction_id ?? "";
      });
    } catch (err) {
      setOverviewError(
        err instanceof ApiRequestError ? err.message : "Unable to load transactions for reports.",
      );
    } finally {
      setOverviewLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const loadReport = useCallback(async (txnId: string) => {
    if (!txnId) {
      setReport(null);
      return;
    }
    setReportLoading(true);
    setReportError(null);
    try {
      const data = await getTransactionReport(txnId);
      setReport(data);
    } catch (err) {
      setReport(null);
      setReportError(
        err instanceof ApiRequestError
          ? err.message
          : "Unable to compile Evidence Readiness Dossier.",
      );
    } finally {
      setReportLoading(false);
    }
  }, []);

  useEffect(() => {
    if (selectedTxnId) void loadReport(selectedTxnId);
  }, [selectedTxnId, loadReport]);

  const handleExport = async (format: "pdf" | "json") => {
    if (!report || exportingFormat) return;
    setExportingFormat(format);
    setExportError(null);
    setExportNotice(null);
    try {
      const ext = format === "pdf" ? "pdf" : "json";
      await downloadTransactionReportFile(
        report.transaction_id,
        format,
        `PRAMAAN-Dossier-${report.transaction_code}.${ext}`,
      );
      setExportNotice(
        `Downloaded ${format.toUpperCase()} Evidence Readiness Dossier for ${report.transaction_code}.`,
      );
    } catch (err) {
      setExportError(
        err instanceof ApiRequestError ? err.message : `Failed to export ${format.toUpperCase()} report.`,
      );
    } finally {
      setExportingFormat(null);
    }
  };

  const docColumns: TableColumn<ReportDocumentEntry>[] = [
    {
      key: "doc",
      header: "Document",
      render: (row) => (
        <div className="space-y-0.5">
          <Link
            to={`/documents/${row.document_id}/review`}
            className="text-xs font-bold text-[#142B55] hover:text-[#2563EB] hover:underline"
          >
            {row.title}
          </Link>
          <p className="text-[11px] text-[#667085]">
            {row.original_filename} • {formatFileSize(row.file_size_bytes)}
          </p>
        </div>
      ),
    },
    {
      key: "category",
      header: "Category",
      render: (row) => (
        <span className="text-xs font-semibold capitalize text-[#17243A]">
          {row.category.replaceAll("_", " ")}
        </span>
      ),
    },
    {
      key: "version",
      header: "Version",
      render: (row) => <Badge tone="navy">v{row.version_number}</Badge>,
    },
    {
      key: "checksum",
      header: "SHA-256 Prefix",
      render: (row) => (
        <span className="font-mono text-[11px] text-[#475569]">{row.sha256_prefix}…</span>
      ),
    },
    {
      key: "extraction",
      header: "Extraction Confidence",
      align: "right",
      render: (row) => (
        <span className="text-xs font-semibold text-[#17243A] tabular-nums">
          {row.overall_confidence !== null
            ? `${Math.round(row.overall_confidence * 100)}%`
            : row.extraction_status ?? "Not run"}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="rounded-2xl border border-[#E3E8EF] bg-white p-5 sm:p-6 pramaan-evidence-grid shadow-[0_1px_3px_rgba(20,43,85,0.04)]">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#2563EB]/20 bg-[#2563EB]/10 text-[#2563EB]">
              <ProductIcon name="reports" className="h-[22px] w-[22px]" />
            </div>
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="navy">Audit-Ready Exports</Badge>
                <Badge tone="teal">Verified Provenance</Badge>
              </div>
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-[-0.02em] text-[#17243A]">
                Evidence Readiness Reports &amp; Dossiers
              </h1>
              <p className="max-w-3xl text-xs sm:text-sm text-[#667085]">
                Compile verifiable Evidence Readiness dossiers combining transaction ledger facts,
                SHA-256 document checksums, cross-document discrepancies, and chronological timelines.
              </p>
            </div>
          </div>

          {overview && overview.items.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <label htmlFor={txnSelectId} className="visually-hidden">
                Select transaction for Evidence Readiness report
              </label>
              <select
                id={txnSelectId}
                value={selectedTxnId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedTxnId(id);
                  navigate(`/reports/${id}`, { replace: true });
                }}
                className="h-9.5 w-full max-w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#17243A] sm:w-auto sm:max-w-xs"
              >
                {overview.items.map((item) => {
                  const statusLabel =
                    item.readiness_status === "READY_FOR_REVIEW"
                      ? "Ready for Review"
                      : item.readiness_status === "ACTION_REQUIRED"
                        ? "Action Required"
                        : "Insufficient Info";
                  return (
                    <option key={item.transaction_id} value={item.transaction_id}>
                      {item.transaction_code} — {item.buyer_name} ({statusLabel})
                    </option>
                  );
                })}
              </select>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  void loadOverview();
                  if (selectedTxnId) void loadReport(selectedTxnId);
                }}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Refresh</span>
              </Button>
            </div>
          ) : null}
        </div>
      </div>

      {overviewLoading && !overview ? (
        <div className="space-y-4">
          <Skeleton className="h-36 rounded-2xl" />
          <Skeleton className="h-64 rounded-2xl" />
        </div>
      ) : overviewError ? (
        <AlertBanner
          tone="error"
          title="Unable to load reports workspace"
          description={overviewError}
          action={
            <Button type="button" size="sm" variant="secondary" onClick={() => void loadOverview()}>
              Retry
            </Button>
          }
        />
      ) : overview && overview.items.length === 0 ? (
        <Card>
          <CardContent className="py-10">
            <EmptyState
              icon={FolderKanban}
              title="No active transactions available for reporting"
              description="Create a transaction and attach supporting evidence documents before compiling an Evidence Readiness Dossier."
              action={
                <Link to="/transactions/new">
                  <Button type="button" size="sm">
                    Create Transaction
                  </Button>
                </Link>
              }
            />
          </CardContent>
        </Card>
      ) : null}

      <div aria-live="polite">
        {exportNotice ? <AlertBanner tone="success" title={exportNotice} /> : null}
        {exportError ? <AlertBanner tone="error" title={exportError} /> : null}
      </div>

      {reportLoading ? (
        <div className="space-y-4">
          <Skeleton className="h-40 rounded-2xl" />
          <Skeleton className="h-64 rounded-2xl" />
        </div>
      ) : reportError ? (
        <AlertBanner
          tone="error"
          title="Could not compile dossier"
          description={reportError}
          action={
            selectedTxnId ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => void loadReport(selectedTxnId)}
              >
                Retry
              </Button>
            ) : undefined
          }
        />
      ) : report ? (
        <div className="space-y-6">
          {/* Dossier Summary & Export Actions */}
          <Card>
            <CardContent className="space-y-4 pt-5">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div className="space-y-2 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-lg border border-[#E3E8EF] bg-[#F5F7FA] px-2.5 py-1 font-mono text-xs font-bold text-[#142B55]">
                      {report.report_reference}
                    </span>
                    <ReadinessStatusBadge status={report.readiness_status} />
                    <Badge tone={report.verification_freshness.is_stale ? "amber" : "neutral"}>
                      {report.verification_freshness.freshness_label}
                    </Badge>
                  </div>
                  <h2 className="text-lg sm:text-xl font-extrabold text-[#17243A]">
                    {report.transaction_code} — {report.transaction_title}
                  </h2>
                  <p className="text-xs sm:text-sm text-[#475569]">{report.explanation}</p>
                  <p className="text-[11px] text-[#667085]">
                    Compiled {formatDateTime(report.generated_at)} • Supplier:{" "}
                    <span className="font-semibold text-[#17243A]">{report.supplier_name}</span> •
                    Buyer: <span className="font-semibold text-[#17243A]">{report.buyer_name}</span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <Button
                    type="button"
                    size="sm"
                    disabled={exportingFormat !== null}
                    onClick={() => void handleExport("pdf")}
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{exportingFormat === "pdf" ? "Generating PDF…" : "Download PDF Dossier"}</span>
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={exportingFormat !== null}
                    onClick={() => void handleExport("json")}
                  >
                    <FileJson className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{exportingFormat === "json" ? "Exporting…" : "Download JSON"}</span>
                  </Button>
                  <Link
                    to={`/readiness/${report.transaction_id}`}
                    className="inline-flex h-8.5 items-center gap-1 rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-bold text-[#142B55] hover:border-[#2563EB] hover:text-[#2563EB]"
                  >
                    <span>Open Readiness</span>
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </div>
              </div>

              <div className="rounded-xl border border-[#E3E8EF] bg-[#F8FAFC] px-3.5 py-2.5 text-[11px] text-[#475569]">
                <span className="font-bold text-[#142B55]">Compliance Notice: </span>
                {report.non_approval_disclaimer}
              </div>
            </CardContent>
          </Card>

          {/* Financial & Quantity Dossier Snapshot */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Card>
              <CardContent className="space-y-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#667085]">
                  Claimed Amount
                </p>
                <p className="text-xl font-extrabold text-[#142B55] tabular-nums">
                  {formatCurrency(report.financial_summary.claimed_amount, report.financial_summary.currency)}
                </p>
                <p className="text-xs text-[#667085]">PO {report.po_number} • Inv {report.invoice_number}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="space-y-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#667085]">
                  Ordered / Invoiced Qty
                </p>
                <p className="text-xl font-extrabold text-[#17243A] tabular-nums">
                  {report.quantity_reconciliation.ordered_total ?? "Not Documented"} /{" "}
                  {report.quantity_reconciliation.invoiced_total ?? "Not Documented"}
                </p>
                <p className="text-xs text-[#667085]">Purchase Order vs. Tax Invoice</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="space-y-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#667085]">
                  Dispatched / Received Qty
                </p>
                <p className="text-xl font-extrabold text-[#17243A] tabular-nums">
                  {report.quantity_reconciliation.delivered_total ?? "Not Documented"} /{" "}
                  {report.quantity_reconciliation.received_total ?? "Not Documented"}
                </p>
                <p className="text-xs text-[#667085]">Delivery Challans vs. Buyer GRN</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="space-y-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#667085]">
                  Exceptions &amp; Gaps
                </p>
                <p className="text-xl font-extrabold text-[#17243A] tabular-nums">
                  {report.confirmed_discrepancies.length} mismatch • {report.missing_evidence.length} missing
                </p>
                <p className="text-xs text-[#667085]">{report.uncertain_information.length} uncertain field(s)</p>
              </CardContent>
            </Card>
          </div>

          {/* Evidence Document Index */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <FileText className="h-4 w-4 text-[#142B55]" aria-hidden="true" />
                <span>Document Evidence &amp; SHA-256 Provenance Index</span>
              </CardTitle>
              <CardDescription>
                Every active document included in this Evidence Readiness Dossier.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <DataTable
                caption="Evidence documents included in dossier"
                columns={docColumns}
                rows={report.documents}
                rowKey={(row) => row.document_id}
                emptyState={
                  <EmptyState
                    icon={FileCheck2}
                    compact
                    title="No documents attached yet"
                    description="Upload Purchase Order, Tax Invoice, Delivery Challans, and GRN files inside the transaction workspace."
                  />
                }
              />
            </CardContent>
          </Card>

          {/* Timeline & Human Corrections Summary */}
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Human Review &amp; Correction Provenance</CardTitle>
                <CardDescription>
                  Original AI extracted values preserved alongside human-verified overrides.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {report.human_corrected_fields.length === 0 ? (
                  <p className="text-xs text-[#667085]">
                    No manual field overrides recorded on active documents.
                  </p>
                ) : (
                  <ul className="space-y-2.5 text-xs">
                    {report.human_corrected_fields.map((hc, i) => (
                      <li
                        key={`${hc.document_id}-${i}`}
                        className="rounded-xl border border-[#E3E8EF] bg-[#F8FAFC] p-3 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-[#17243A]">
                            {hc.field_label} — {hc.document_name}
                          </span>
                          <Badge tone="teal">Human Corrected</Badge>
                        </div>
                        <p className="text-[#475569]">
                          AI: <span className="font-mono line-through">{hc.original_ai_value ?? "Null"}</span>{" "}
                          → Verified:{" "}
                          <span className="font-mono font-bold text-[#0F6E67]">
                            {hc.corrected_value ?? "Null"}
                          </span>
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Chronological Evidence Timeline</CardTitle>
                <CardDescription>
                  Audit events from transaction creation, uploads, verification, and readiness checks.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {report.timeline.length === 0 ? (
                  <p className="text-xs text-[#667085]">No timeline events recorded yet.</p>
                ) : (
                  <ol className="space-y-2.5">
                    {report.timeline.slice(0, 10).map((ev, idx) => (
                      <li
                        key={`${ev.timestamp}-${idx}`}
                        className="flex items-start justify-between gap-3 rounded-xl border border-[#E3E8EF] bg-white p-3 text-xs"
                      >
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex items-center gap-2">
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#168C83]" aria-hidden="true" />
                            <span className="font-bold text-[#17243A]">{ev.summary}</span>
                          </div>
                          <p className="text-[11px] text-[#667085]">
                            {ev.actor} • <span className="capitalize">{ev.source}</span>
                          </p>
                        </div>
                        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-[#667085] tabular-nums">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          {formatDateTime(ev.timestamp)}
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      ) : null}
    </div>
  );
}
