import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  ExternalLink,
  FileCheck2,
  FileSearch,
  FileText,
  History,
  Info,
  RefreshCw,
  X,
  XCircle,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  InputField,
  Skeleton,
} from "@/components/ui";
import { useAuth } from "@/features/auth/AuthContext";
import { DocumentCategoryBadge } from "@/features/documents/DocumentCategoryBadge";
import { ExtractionStatusBadge } from "@/features/documents/ExtractionStatusBadge";
import {
  ApiRequestError,
  applyBulkExtractionReview,
  extractDocument,
  getDocumentContentUrl,
  getDocumentDetail,
  getDocumentExtraction,
  getExtractionRun,
  listDocumentExtractions,
  updateExtractedField,
  updateExtractedLineItem,
} from "@/lib/api";
import { formatDateTime, formatFileSize } from "@/lib/formatters";
import type {
  DocumentDetailResponse,
  ExtractedFieldPublic,
  ExtractedLineItemPublic,
  ExtractionRunDetailResponse,
  ExtractionRunSummary,
} from "@/types/api";

type WorkspaceTab = "fields" | "line_items" | "raw_text" | "activity";

const FIELD_GROUP_LABELS: Record<string, string> = {
  header: "Document & References",
  parties: "Buyer & Supplier Details",
  amounts: "Monetary & GST Totals",
  logistics: "Delivery & Receipt Logistics",
};

const FIELD_GROUP_ORDER = ["header", "parties", "amounts", "logistics"];

function ConfidenceIndicator({ confidence }: { confidence: number | null }) {
  if (confidence === null || Number.isNaN(confidence)) {
    return <span className="text-[11px] font-medium text-[#98A2B3]">—</span>;
  }
  const pct = Math.round(confidence * 100);
  const colorClass =
    pct >= 85
      ? "text-[#0F6E67]"
      : pct >= 70
        ? "text-[#B45309]"
        : "text-[#B91C1C]";
  const dotClass =
    pct >= 85
      ? "bg-[#168C83]"
      : pct >= 70
        ? "bg-[#F59E0B]"
        : "bg-[#DC2626]";
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-bold tabular-nums ${colorClass}`}>
      <span className={`h-2 w-2 rounded-full ${dotClass}`} aria-hidden="true" />
      <span>{pct}%</span>
    </span>
  );
}

function methodLabel(method: string | null): string {
  switch (method) {
    case "pymupdf_text":
      return "PyMuPDF Digital Text + Vision";
    case "rapidocr_pdf":
      return "RapidOCR Scanned PDF + Vision";
    case "rapidocr_image":
      return "RapidOCR Image + Vision";
    default:
      return "Document Parsing Pipeline";
  }
}

export function ExtractionReviewPage() {
  const { documentId } = useParams<{ documentId: string }>();
  const [searchParams] = useSearchParams();
  const requestedPageParam = Number.parseInt(searchParams.get("page") ?? "", 10);
  const highlightedFieldKey = searchParams.get("field");
  const { membershipRole } = useAuth();
  const canWrite = membershipRole === "owner" || membershipRole === "admin";

  const [doc, setDoc] = useState<DocumentDetailResponse | null>(null);
  const [run, setRun] = useState<ExtractionRunDetailResponse | null>(null);
  const [runHistory, setRunHistory] = useState<ExtractionRunSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>("fields");
  const [activePage, setActivePage] = useState<number>(
    Number.isFinite(requestedPageParam) && requestedPageParam >= 1 ? requestedPageParam : 1,
  );
  const [zoomed, setZoomed] = useState(false);

  useEffect(() => {
    if (Number.isFinite(requestedPageParam) && requestedPageParam >= 1) {
      setActivePage(requestedPageParam);
    }
    if (highlightedFieldKey) {
      setActiveTab("fields");
    }
  }, [requestedPageParam, highlightedFieldKey]);

  useEffect(() => {
    if (!highlightedFieldKey || !run) return;
    const el = document.getElementById(`field-${highlightedFieldKey}`);
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [highlightedFieldKey, run]);

  const [isExtracting, setIsExtracting] = useState(false);
  const [isBulkReviewing, setIsBulkReviewing] = useState(false);

  // Field editing state
  const [editingFieldId, setEditingFieldId] = useState<string | null>(null);
  const [fieldDraft, setFieldDraft] = useState("");
  const [fieldNoteDraft, setFieldNoteDraft] = useState("");
  const [savingFieldId, setSavingFieldId] = useState<string | null>(null);

  // Line-item editing state
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const [lineDraft, setLineDraft] = useState<{
    product_code: string;
    description: string;
    quantity: string;
    unit: string;
    unit_price: string;
    taxable_amount: string;
    gst_rate: string;
    gst_amount: string;
    total_amount: string;
    delivered_quantity: string;
    received_quantity: string;
  } | null>(null);
  const [savingLineId, setSavingLineId] = useState<string | null>(null);

  const loadWorkspace = useCallback(async () => {
    if (!documentId) return;
    setLoading(true);
    try {
      const [docDetail, historyRes] = await Promise.all([
        getDocumentDetail(documentId),
        listDocumentExtractions(documentId),
      ]);
      setDoc(docDetail);
      setRunHistory(historyRes.runs);
      document.title = `Review: ${docDetail.title} | PRAMAAN`;
      setError(null);

      try {
        const latestRun = await getDocumentExtraction(documentId);
        setRun(latestRun);
      } catch (runErr) {
        if (runErr instanceof ApiRequestError && runErr.status === 404) {
          setRun(null);
        } else {
          throw runErr;
        }
      }
    } catch (err) {
      setError(
        err instanceof ApiRequestError ? err.message : "Failed to load extraction workspace.",
      );
    } finally {
      setLoading(false);
    }
  }, [documentId]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const handleRunExtraction = async (forceReprocess = false) => {
    if (!doc || isExtracting) return;
    setIsExtracting(true);
    setActionError(null);
    setNotice(null);
    try {
      const result = await extractDocument(doc.id, forceReprocess);
      setRun(result);
      const [updatedDoc, historyRes] = await Promise.all([
        getDocumentDetail(doc.id),
        listDocumentExtractions(doc.id),
      ]);
      setDoc(updatedDoc);
      setRunHistory(historyRes.runs);
      setNotice(
        forceReprocess
          ? "Reprocessed document and extracted updated structured fields."
          : "Document extraction completed and is ready for human review.",
      );
    } catch (err) {
      setActionError(
        err instanceof ApiRequestError ? err.message : "Unable to complete document extraction.",
      );
      // Reload run in case a failed diagnostic run was persisted
      try {
        const [latest, historyRes] = await Promise.all([
          getDocumentExtraction(doc.id),
          listDocumentExtractions(doc.id),
        ]);
        setRun(latest);
        setRunHistory(historyRes.runs);
      } catch {
        // ignore
      }
    } finally {
      setIsExtracting(false);
    }
  };

  const handleBulkDecision = async (decision: "accept_all" | "reject_run") => {
    if (!run || !doc || isBulkReviewing) return;
    setIsBulkReviewing(true);
    setActionError(null);
    setNotice(null);
    try {
      const updatedRun = await applyBulkExtractionReview(run.id, { decision });
      setRun(updatedRun);
      const updatedDoc = await getDocumentDetail(doc.id);
      setDoc(updatedDoc);
      setNotice(
        decision === "accept_all"
          ? "All pending extracted values marked as accepted."
          : "Extraction run rejected and flagged for reprocessing.",
      );
    } catch (err) {
      setActionError(err instanceof ApiRequestError ? err.message : "Failed to update review state.");
    } finally {
      setIsBulkReviewing(false);
    }
  };

  const startEditingField = (field: ExtractedFieldPublic) => {
    setEditingFieldId(field.id);
    setFieldDraft(field.effective_value ?? "");
    setFieldNoteDraft(field.review_note ?? "");
    setActionError(null);
  };

  const handleFieldAction = async (
    field: ExtractedFieldPublic,
    reviewStatus: "accepted" | "corrected" | "rejected",
    overrideValue?: string,
    overrideNote?: string,
  ) => {
    if (!run || savingFieldId) return;
    setSavingFieldId(field.id);
    setActionError(null);
    try {
      const updated = await updateExtractedField(run.id, field.id, {
        review_status: reviewStatus,
        corrected_value: reviewStatus === "corrected" ? (overrideValue ?? fieldDraft) : undefined,
        review_note: overrideNote ?? (reviewStatus === "corrected" ? fieldNoteDraft : undefined),
      });
      setRun(updated);
      setEditingFieldId(null);
      setNotice(`Updated '${field.field_label}' (${reviewStatus}).`);
    } catch (err) {
      setActionError(err instanceof ApiRequestError ? err.message : "Unable to save field review.");
    } finally {
      setSavingFieldId(null);
    }
  };

  const startEditingLineItem = (item: ExtractedLineItemPublic) => {
    setEditingLineId(item.id);
    setLineDraft({
      product_code: item.product_code ?? "",
      description: item.description ?? "",
      quantity: item.quantity ?? "",
      unit: item.unit ?? "",
      unit_price: item.unit_price ?? "",
      taxable_amount: item.taxable_amount ?? "",
      gst_rate: item.gst_rate ?? "",
      gst_amount: item.gst_amount ?? "",
      total_amount: item.total_amount ?? "",
      delivered_quantity: item.delivered_quantity ?? "",
      received_quantity: item.received_quantity ?? "",
    });
    setActionError(null);
  };

  const handleLineItemAction = async (
    item: ExtractedLineItemPublic,
    reviewStatus: "accepted" | "corrected" | "rejected",
  ) => {
    if (!run || savingLineId) return;
    setSavingLineId(item.id);
    setActionError(null);
    try {
      const payload =
        reviewStatus === "corrected" && lineDraft
          ? {
              product_code: lineDraft.product_code.trim() || null,
              description: lineDraft.description.trim() || null,
              quantity: lineDraft.quantity.trim() || null,
              unit: lineDraft.unit.trim() || null,
              unit_price: lineDraft.unit_price.trim() || null,
              taxable_amount: lineDraft.taxable_amount.trim() || null,
              gst_rate: lineDraft.gst_rate.trim() || null,
              gst_amount: lineDraft.gst_amount.trim() || null,
              total_amount: lineDraft.total_amount.trim() || null,
              delivered_quantity: lineDraft.delivered_quantity.trim() || null,
              received_quantity: lineDraft.received_quantity.trim() || null,
              review_status: "corrected" as const,
            }
          : { review_status: reviewStatus };

      const updated = await updateExtractedLineItem(run.id, item.id, payload);
      setRun(updated);
      setEditingLineId(null);
      setLineDraft(null);
      setNotice(`Line item #${item.line_number} marked as ${reviewStatus}.`);
    } catch (err) {
      setActionError(err instanceof ApiRequestError ? err.message : "Unable to update line item.");
    } finally {
      setSavingLineId(null);
    }
  };

  const groupedFields = useMemo(() => {
    if (!run) return [];
    return FIELD_GROUP_ORDER.map((groupKey) => ({
      groupKey,
      label: FIELD_GROUP_LABELS[groupKey] ?? groupKey,
      fields: run.fields.filter((f) => f.field_group === groupKey),
    })).filter((g) => g.fields.length > 0);
  }, [run]);

  if (loading) {
    return (
      <div className="space-y-5">
        <Skeleton className="h-24 rounded-2xl" />
        <div className="grid gap-5 lg:grid-cols-12">
          <Skeleton className="h-[68vh] rounded-2xl lg:col-span-6" />
          <Skeleton className="h-[68vh] rounded-2xl lg:col-span-6" />
        </div>
      </div>
    );
  }

  if (error || !doc) {
    return (
      <div className="space-y-4">
        <Link
          to="/documents"
          className="inline-flex items-center gap-1.5 text-xs font-bold text-[#2563EB] hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Back to Document Centre</span>
        </Link>
        <AlertBanner
          tone="error"
          title="Extraction workspace unavailable"
          description={error ?? "Document could not be loaded."}
          action={
            <Button variant="secondary" size="sm" onClick={() => void loadWorkspace()}>
              Retry
            </Button>
          }
        />
      </div>
    );
  }

  const inspectedVersion = run?.version_number ?? doc.current_version_number;
  const inspectedVersionMeta = doc.versions.find((v) => v.version_number === inspectedVersion);
  const inspectedMimeType = inspectedVersionMeta?.detected_mime_type ?? doc.detected_mime_type;
  const inspectedFilename = inspectedVersionMeta?.original_filename ?? doc.original_filename;
  const inspectedFileSize = inspectedVersionMeta?.file_size_bytes ?? doc.file_size_bytes;
  const isViewingHistoricalVersion =
    run !== null && run.version_number !== doc.current_version_number;

  const baseContentUrl = getDocumentContentUrl(doc.id, {
    version: inspectedVersion,
  });
  const pdfViewerUrl = `${baseContentUrl}#page=${activePage}`;
  const downloadUrl = getDocumentContentUrl(doc.id, {
    download: true,
    version: inspectedVersion,
  });

  const handleSelectRun = async (runId: string) => {
    if (!runId) {
      setRun(null);
      return;
    }
    setActionError(null);
    try {
      const selected = await getExtractionRun(runId);
      setRun(selected);
      setActivePage(1);
    } catch (err) {
      setActionError(
        err instanceof ApiRequestError ? err.message : "Unable to load selected extraction run.",
      );
    }
  };

  const isCompletedRun = run?.processing_status === "completed";
  const pageCount = run?.page_count ?? 1;

  return (
    <div className="space-y-5">
      {/* Header Toolbar */}
      <div className="rounded-2xl border border-[#E3E8EF] bg-white p-4 sm:p-5 pramaan-evidence-grid shadow-[0_1px_3px_rgba(20,43,85,0.04)]">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#667085]">
              <Link to={`/transactions/${doc.transaction_id}`} className="text-[#2563EB] hover:underline">
                {doc.transaction_code}
              </Link>
              <span>/</span>
              <Link to="/documents" className="hover:text-[#17243A] hover:underline">
                Documents
              </Link>
              <span>/</span>
              <span>Extraction Review</span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="truncate text-lg sm:text-xl font-extrabold text-[#17243A]">
                {doc.title}
              </h1>
              <DocumentCategoryBadge category={doc.category} />
              <Badge tone="neutral">v{run?.version_number ?? doc.current_version_number}</Badge>
              <ExtractionStatusBadge
                processingStatus={run?.processing_status}
                reviewStatus={run?.review_status}
                confidence={run?.overall_confidence}
              />
            </div>

            <p className="text-xs text-[#667085]">
              {inspectedFilename} &middot; {formatFileSize(inspectedFileSize)} &middot;{" "}
              {doc.buyer_name}
              {run?.extraction_method ? ` · ${methodLabel(run.extraction_method)}` : ""}
            </p>
            {runHistory.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                <label htmlFor="extraction-run-select" className="font-semibold text-[#667085]">
                  Run History:
                </label>
                <select
                  id="extraction-run-select"
                  value={run?.id ?? ""}
                  onChange={(e) => void handleSelectRun(e.target.value)}
                  className="h-7.5 rounded-lg border border-[#E3E8EF] bg-white px-2.5 text-xs font-semibold text-[#17243A]"
                >
                  {!run ? (
                    <option value="">v{doc.current_version_number} (Active · Not extracted yet)</option>
                  ) : null}
                  {runHistory.map((item) => (
                    <option key={item.id} value={item.id}>
                      v{item.version_number} · {item.processing_status} ({item.review_status}) ·{" "}
                      {formatDateTime(item.created_at)}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Link
              to={`/readiness/${doc.transaction_id}`}
              className="inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-[#E3E8EF] bg-white px-3 text-xs font-semibold text-[#142B55] hover:bg-[#F5F7FA]"
            >
              <span>Check Readiness</span>
            </Link>
            {canWrite ? (
              <>
                {run && !isViewingHistoricalVersion ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={isExtracting || isBulkReviewing}
                    onClick={() => void handleRunExtraction(true)}
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${isExtracting ? "animate-spin" : ""}`} aria-hidden="true" />
                    <span>{isExtracting ? "Reprocessing…" : "Reprocess"}</span>
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    disabled={isExtracting}
                    onClick={() => void handleRunExtraction(false)}
                  >
                    <FileCheck2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{isExtracting ? "Extracting…" : `Extract v${doc.current_version_number}`}</span>
                  </Button>
                )}

                {isCompletedRun ? (
                  <>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="border border-[#FECACA] text-[#B91C1C] hover:bg-[#FEF2F2]"
                      disabled={isBulkReviewing || isExtracting}
                      onClick={() => void handleBulkDecision("reject_run")}
                    >
                      <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Reject</span>
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      className="bg-[#168C83] hover:bg-[#11736B]"
                      disabled={isBulkReviewing || isExtracting}
                      onClick={() => void handleBulkDecision("accept_all")}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{isBulkReviewing ? "Saving…" : "Accept All"}</span>
                    </Button>
                  </>
                ) : null}
              </>
            ) : null}
          </div>
        </div>
      </div>

      {notice ? <AlertBanner tone="success" title={notice} /> : null}
      {actionError ? <AlertBanner tone="error" title={actionError} /> : null}
      {isViewingHistoricalVersion ? (
        <AlertBanner
          tone="info"
          title={`Viewing historical extraction run from v${run?.version_number}`}
          description={`The active file is v${doc.current_version_number}. Run extraction on v${doc.current_version_number} above or switch runs in Run History.`}
        />
      ) : null}

      {/* Split-Screen Review Workspace */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left: Original Document Viewer */}
        <Card className="lg:col-span-6 lg:sticky lg:top-20 h-fit">
          <CardHeader className="flex flex-wrap items-center justify-between gap-2 pb-3">
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
              <CardTitle className="text-sm">Original Document Viewer</CardTitle>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {inspectedMimeType === "application/pdf" && pageCount > 1 ? (
                <div className="flex items-center gap-1 rounded-lg border border-[#E2EAF3] bg-[#F5F9FE] px-2 py-1 text-xs">
                  <span className="text-[#64748B]">Page</span>
                  {Array.from({ length: Math.min(pageCount, 8) }, (_, idx) => idx + 1).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setActivePage(p)}
                      className={`h-5 min-w-5 rounded px-1 font-bold tabular-nums cursor-pointer ${
                        activePage === p
                          ? "bg-[#2563EB] text-white"
                          : "text-[#64748B] hover:bg-white hover:text-[#172B4D]"
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              ) : null}

              {inspectedMimeType.startsWith("image/") ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setZoomed((prev) => !prev)}
                >
                  {zoomed ? (
                    <>
                      <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Fit</span>
                    </>
                  ) : (
                    <>
                      <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Zoom</span>
                    </>
                  )}
                </Button>
              ) : null}

              <a
                href={baseContentUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Open original document in new tab"
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#E3E8EF] bg-white px-2.5 text-xs font-semibold text-[#17243A] hover:bg-[#F5F7FA]"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
              <a
                href={downloadUrl}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#E3E8EF] bg-white px-2.5 text-xs font-semibold text-[#17243A] hover:bg-[#F5F7FA]"
                aria-label="Download original document"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </div>
          </CardHeader>

          <CardContent className="pt-0">
            {inspectedMimeType === "application/pdf" ? (
              <iframe
                key={pdfViewerUrl}
                src={pdfViewerUrl}
                title={doc.title}
                className="h-[46vh] lg:h-[72vh] w-full rounded-xl border border-[#E3E8EF] bg-[#F8FAFC]"
              />
            ) : (
              <div className="flex h-[72vh] items-center justify-center overflow-auto rounded-xl border border-[#E3E8EF] bg-[#F8FAFC] p-3">
                <img
                  src={baseContentUrl}
                  alt={doc.title}
                  className={
                    zoomed
                      ? "max-w-none rounded-lg shadow-sm"
                      : "max-h-full max-w-full rounded-lg object-contain shadow-sm"
                  }
                />
              </div>
            )}
          </CardContent>
        </Card>

        {/* Right: Structured Extraction & Review Workspace */}
        <Card className="lg:col-span-6">
          <CardHeader className="space-y-3 border-b border-[#E3E8EF] pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Extraction inspection tabs">
                {(
                  [
                    { key: "fields", label: "Extracted Fields", count: run?.fields.length ?? 0 },
                    { key: "line_items", label: "Line Items", count: run?.line_items.length ?? 0 },
                    { key: "raw_text", label: "OCR / Text", count: run?.page_summaries.length ?? 0 },
                    { key: "activity", label: "Activity", count: run?.review_events.length ?? 0 },
                  ] as const
                ).map((tab) => {
                  const active = activeTab === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setActiveTab(tab.key)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                        active
                          ? "bg-[#2563EB] text-white"
                          : "bg-[#F5F9FE] text-[#64748B] hover:bg-[#EDF5FC] hover:text-[#172B4D]"
                      }`}
                    >
                      <span>{tab.label}</span>
                      <span
                        className={`rounded-full px-1.5 text-[10px] tabular-nums ${
                          active ? "bg-white/20 text-white" : "bg-white text-[#64748B]"
                        }`}
                      >
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {isCompletedRun ? (
              <div className="flex items-start gap-2.5 rounded-xl border border-[#168C83]/25 bg-[#168C83]/6 px-3.5 py-2.5 text-xs text-[#17243A]">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#168C83]" aria-hidden="true" />
                <div className="space-y-0.5">
                  <p className="font-semibold">
                    Every extracted field retains its extraction confidence score and source page reference.
                  </p>
                  {run.missing_fields.length > 0 ? (
                    <p className="text-[#B45309]">
                      Missing expected fields: {run.missing_fields.join(", ")} (kept null rather than
                      invented).
                    </p>
                  ) : null}
                </div>
              </div>
            ) : null}
          </CardHeader>

          <CardContent className="pt-4">
            {isExtracting ? (
              <div className="space-y-3 py-6">
                <div className="flex items-center gap-2.5 text-sm font-semibold text-[#142B55]">
                  <RefreshCw className="h-4 w-4 animate-spin text-[#2563EB]" aria-hidden="true" />
                  <span>Parsing document layout and extracting structured fields…</span>
                </div>
                <Skeleton className="h-14 rounded-xl" />
                <Skeleton className="h-14 rounded-xl" />
                <Skeleton className="h-14 rounded-xl" />
              </div>
            ) : !run ? (
              <EmptyState
                icon={FileSearch}
                title={`No extraction run for v${doc.current_version_number}`}
                description={
                  runHistory.length > 0
                    ? `Active version v${doc.current_version_number} has not been extracted yet. Run document field extraction below or choose a historical run from Run History above.`
                    : "Extract structured fields and line items from digital PDFs, scanned PDFs, or images into editable records for human review."
                }
                action={
                  canWrite ? (
                    <Button type="button" onClick={() => void handleRunExtraction(false)}>
                      <FileCheck2 className="h-4 w-4" aria-hidden="true" />
                      <span>Extract Document Fields</span>
                    </Button>
                  ) : undefined
                }
              />
            ) : run.processing_status === "failed" ? (
              <div className="space-y-4">
                <AlertBanner
                  tone="error"
                  title="Extraction run did not complete"
                  description={run.error_message ?? "Unknown processing error."}
                  action={
                    canWrite ? (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => void handleRunExtraction(true)}
                      >
                        Retry Extraction
                      </Button>
                    ) : undefined
                  }
                />
                {run.raw_extracted_text ? (
                  <div className="rounded-xl border border-[#E3E8EF] bg-[#F8FAFC] p-3.5">
                    <p className="text-xs font-bold uppercase tracking-wider text-[#667085]">
                      Recovered Local Text / OCR Output
                    </p>
                    <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap font-mono text-xs text-[#17243A]">
                      {run.raw_extracted_text}
                    </pre>
                  </div>
                ) : null}
              </div>
            ) : activeTab === "fields" ? (
              <div className="space-y-5">
                {groupedFields.map((group) => (
                  <div key={group.groupKey} className="space-y-2">
                    <h2 className="text-[11px] font-bold uppercase tracking-wider text-[#667085]">
                      {group.label}
                    </h2>
                    <div className="divide-y divide-[#E3E8EF] rounded-xl border border-[#E3E8EF] bg-white">
                      {group.fields.map((field) => {
                        const isEditing = editingFieldId === field.id;
                        const isHighlighted = highlightedFieldKey === field.field_key;
                        const isLowConf =
                          field.effective_value !== null &&
                          field.confidence !== null &&
                          field.confidence < 0.75;

                        return (
                          <div
                            key={field.id}
                            id={`field-${field.field_key}`}
                            data-highlighted={isHighlighted ? "true" : undefined}
                            className={`p-3.5 space-y-2 transition-colors ${
                              isHighlighted
                                ? "bg-[#EFF6FF]/75 ring-2 ring-inset ring-[#2563EB]"
                                : ""
                            }`}
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-xs font-bold text-[#17243A]">
                                    {field.field_label}
                                  </span>
                                  {field.source_page ? (
                                    <button
                                      type="button"
                                      onClick={() => setActivePage(field.source_page ?? 1)}
                                      className="rounded bg-[#EFF6FF] px-1.5 py-0.5 text-[10px] font-bold text-[#1D4ED8] hover:bg-[#DBEAFE] cursor-pointer"
                                      title={field.source_snippet ?? undefined}
                                    >
                                      Page {field.source_page}
                                    </button>
                                  ) : null}
                                  {field.review_status === "accepted" ? (
                                    <Badge tone="teal">Accepted</Badge>
                                  ) : field.review_status === "corrected" ? (
                                    <Badge tone="blue">Human Corrected</Badge>
                                  ) : field.review_status === "rejected" ? (
                                    <Badge tone="red">Rejected</Badge>
                                  ) : isLowConf ? (
                                    <Badge tone="amber">
                                      <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                                      <span>Low Confidence</span>
                                    </Badge>
                                  ) : null}
                                </div>

                                {!isEditing ? (
                                  <div className="space-y-0.5">
                                    {field.effective_value !== null ? (
                                      <p className="text-sm font-semibold text-[#17243A] break-words">
                                        {field.effective_value}
                                      </p>
                                    ) : (
                                      <p className="text-xs italic text-[#98A2B3]">
                                        Not present in document (null)
                                      </p>
                                    )}
                                    {field.corrected_value !== null &&
                                    field.extracted_value !== field.corrected_value ? (
                                      <p className="text-[11px] text-[#667085]">
                                        AI original: {field.extracted_value ?? "null"}
                                      </p>
                                    ) : null}
                                    {field.source_snippet ? (
                                      <p className="truncate text-[11px] text-[#667085]">
                                        Source: &ldquo;{field.source_snippet}&rdquo;
                                      </p>
                                    ) : null}
                                    {field.review_note ? (
                                      <p className="text-[11px] font-medium text-[#142B55]">
                                        Review note: {field.review_note}
                                      </p>
                                    ) : null}
                                  </div>
                                ) : null}
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <ConfidenceIndicator confidence={field.confidence} />
                                {canWrite && !isEditing ? (
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      aria-label={`Accept ${field.field_label}`}
                                      disabled={savingFieldId === field.id}
                                      onClick={() => void handleFieldAction(field, "accepted")}
                                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#E3E8EF] text-[#0F6E67] hover:bg-[#168C83]/10 cursor-pointer"
                                    >
                                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                    </button>
                                    <button
                                      type="button"
                                      aria-label={`Edit ${field.field_label}`}
                                      disabled={savingFieldId === field.id}
                                      onClick={() => startEditingField(field)}
                                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#E3E8EF] text-[#142B55] hover:bg-[#F5F7FA] cursor-pointer"
                                    >
                                      <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                                    </button>
                                    <button
                                      type="button"
                                      aria-label={`Reject ${field.field_label}`}
                                      disabled={savingFieldId === field.id}
                                      onClick={() => void handleFieldAction(field, "rejected")}
                                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#E3E8EF] text-[#B91C1C] hover:bg-[#FEF2F2] cursor-pointer"
                                    >
                                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                                    </button>
                                  </div>
                                ) : null}
                              </div>
                            </div>

                            {isEditing ? (
                              <div className="rounded-xl border border-[#2563EB]/25 bg-[#F8FAFC] p-3 space-y-2.5">
                                <InputField
                                  label={`Corrected ${field.field_label}`}
                                  value={fieldDraft}
                                  onChange={(e) => setFieldDraft(e.target.value)}
                                  placeholder="Enter verified value or leave blank for null"
                                />
                                <InputField
                                  label="Review Note (optional)"
                                  value={fieldNoteDraft}
                                  onChange={(e) => setFieldNoteDraft(e.target.value)}
                                  placeholder="Reason for correction"
                                />
                                <div className="flex justify-end gap-2">
                                  <Button
                                    type="button"
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => setEditingFieldId(null)}
                                  >
                                    Cancel
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    disabled={savingFieldId === field.id}
                                    onClick={() => void handleFieldAction(field, "corrected")}
                                  >
                                    {savingFieldId === field.id ? "Saving…" : "Save Correction"}
                                  </Button>
                                </div>
                              </div>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            ) : activeTab === "line_items" ? (
              run.line_items.length === 0 ? (
                <EmptyState
                  compact
                  icon={FileText}
                  title="No line items extracted"
                  description="No structured line items were identified in this document."
                />
              ) : (
                <div className="space-y-3">
                  {run.line_items.map((item) => {
                    const isEditing = editingLineId === item.id && lineDraft !== null;
                    return (
                      <div
                        key={item.id}
                        className="rounded-xl border border-[#E3E8EF] bg-white p-3.5 space-y-2.5"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge tone="navy">Line #{item.line_number}</Badge>
                              {item.product_code ? (
                                <span className="font-mono text-xs font-semibold text-[#475569]">
                                  {item.product_code}
                                </span>
                              ) : null}
                              {item.source_page ? (
                                <button
                                  type="button"
                                  onClick={() => setActivePage(item.source_page ?? 1)}
                                  className="rounded bg-[#EFF6FF] px-1.5 py-0.5 text-[10px] font-bold text-[#1D4ED8] cursor-pointer"
                                >
                                  Page {item.source_page}
                                </button>
                              ) : null}
                              {item.review_status === "accepted" ? (
                                <Badge tone="teal">Accepted</Badge>
                              ) : item.review_status === "corrected" ? (
                                <Badge tone="blue">Corrected</Badge>
                              ) : item.review_status === "rejected" ? (
                                <Badge tone="red">Rejected</Badge>
                              ) : null}
                            </div>
                            <p className="text-sm font-bold text-[#17243A]">
                              {item.description ?? "No item description"}
                            </p>
                          </div>

                          <div className="flex items-center gap-2">
                            <ConfidenceIndicator confidence={item.confidence} />
                            {canWrite && !isEditing ? (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  aria-label={`Accept line ${item.line_number}`}
                                  onClick={() => void handleLineItemAction(item, "accepted")}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#E3E8EF] text-[#0F6E67] hover:bg-[#168C83]/10 cursor-pointer"
                                >
                                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Edit line ${item.line_number}`}
                                  onClick={() => startEditingLineItem(item)}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#E3E8EF] text-[#142B55] hover:bg-[#F5F7FA] cursor-pointer"
                                >
                                  <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            ) : null}
                          </div>
                        </div>

                        {!isEditing ? (
                          <dl className="grid grid-cols-2 gap-2 rounded-lg bg-[#F8FAFC] p-2.5 text-xs sm:grid-cols-4">
                            <div>
                              <dt className="text-[#667085]">Qty / Unit</dt>
                              <dd className="font-semibold text-[#17243A] tabular-nums">
                                {item.quantity ?? "—"} {item.unit ?? ""}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-[#667085]">Unit Price</dt>
                              <dd className="font-semibold text-[#17243A] tabular-nums">
                                {item.unit_price ?? "—"}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-[#667085]">GST</dt>
                              <dd className="font-semibold text-[#17243A] tabular-nums">
                                {item.gst_amount ?? "—"}
                                {item.gst_rate ? ` (${item.gst_rate}%)` : ""}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-[#667085]">Line Total</dt>
                              <dd className="font-bold text-[#142B55] tabular-nums">
                                {item.total_amount ?? item.taxable_amount ?? "—"}
                              </dd>
                            </div>
                            {(item.delivered_quantity !== null || item.received_quantity !== null) ? (
                              <>
                                <div>
                                  <dt className="text-[#667085]">Delivered Qty</dt>
                                  <dd className="font-semibold text-[#17243A] tabular-nums">
                                    {item.delivered_quantity ?? "—"}
                                  </dd>
                                </div>
                                <div>
                                  <dt className="text-[#667085]">Received Qty</dt>
                                  <dd className="font-semibold text-[#17243A] tabular-nums">
                                    {item.received_quantity ?? "—"}
                                  </dd>
                                </div>
                              </>
                            ) : null}
                          </dl>
                        ) : (
                          <div className="rounded-xl border border-[#2563EB]/25 bg-[#F8FAFC] p-3 space-y-3">
                            <div className="grid gap-2.5 sm:grid-cols-2">
                              <InputField
                                label="Description"
                                value={lineDraft.description}
                                onChange={(e) =>
                                  setLineDraft({ ...lineDraft, description: e.target.value })
                                }
                              />
                              <InputField
                                label="Product / HSN Code"
                                value={lineDraft.product_code}
                                onChange={(e) =>
                                  setLineDraft({ ...lineDraft, product_code: e.target.value })
                                }
                              />
                              <InputField
                                label="Quantity"
                                value={lineDraft.quantity}
                                onChange={(e) =>
                                  setLineDraft({ ...lineDraft, quantity: e.target.value })
                                }
                              />
                              <InputField
                                label="Unit"
                                value={lineDraft.unit}
                                onChange={(e) =>
                                  setLineDraft({ ...lineDraft, unit: e.target.value })
                                }
                              />
                              <InputField
                                label="Unit Price"
                                value={lineDraft.unit_price}
                                onChange={(e) =>
                                  setLineDraft({ ...lineDraft, unit_price: e.target.value })
                                }
                              />
                              <InputField
                                label="Line Total"
                                value={lineDraft.total_amount}
                                onChange={(e) =>
                                  setLineDraft({ ...lineDraft, total_amount: e.target.value })
                                }
                              />
                              <InputField
                                label="Delivered Qty"
                                value={lineDraft.delivered_quantity}
                                onChange={(e) =>
                                  setLineDraft({ ...lineDraft, delivered_quantity: e.target.value })
                                }
                              />
                              <InputField
                                label="Received Qty"
                                value={lineDraft.received_quantity}
                                onChange={(e) =>
                                  setLineDraft({ ...lineDraft, received_quantity: e.target.value })
                                }
                              />
                            </div>
                            <div className="flex justify-end gap-2">
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() => {
                                  setEditingLineId(null);
                                  setLineDraft(null);
                                }}
                              >
                                Cancel
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                disabled={savingLineId === item.id}
                                onClick={() => void handleLineItemAction(item, "corrected")}
                              >
                                {savingLineId === item.id ? "Saving…" : "Save Line Item"}
                              </Button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )
            ) : activeTab === "raw_text" ? (
              <div className="space-y-4">
                <div className="grid gap-2 sm:grid-cols-2">
                  {run.page_summaries.map((pg) => (
                    <button
                      key={pg.page}
                      type="button"
                      onClick={() => setActivePage(pg.page)}
                      className="rounded-xl border border-[#E3E8EF] bg-[#F8FAFC] p-3 text-left hover:border-[#2563EB]/40 cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#142B55]">Page {pg.page}</span>
                        <Badge tone="neutral">{pg.method}</Badge>
                      </div>
                      <p className="mt-1 text-[11px] text-[#667085] tabular-nums">
                        {pg.char_count} characters extracted
                      </p>
                    </button>
                  ))}
                </div>
                <pre className="max-h-[55vh] overflow-auto rounded-xl border border-[#E3E8EF] bg-[#F8FAFC] p-3.5 whitespace-pre-wrap font-mono text-xs text-[#17243A]">
                  {run.raw_extracted_text || "No text output captured."}
                </pre>
              </div>
            ) : (
              <ol className="space-y-2.5">
                {run.review_events.map((evt) => (
                  <li
                    key={evt.id}
                    className="rounded-xl border border-[#E3E8EF] bg-[#F8FAFC]/60 p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Badge tone="navy">
                        <History className="h-3 w-3" aria-hidden="true" />
                        <span>{evt.action.replace("_", " ")}</span>
                      </Badge>
                      <span className="text-[11px] text-[#667085] tabular-nums">
                        <Clock className="mr-1 inline h-3 w-3" aria-hidden="true" />
                        {formatDateTime(evt.created_at)}
                      </span>
                    </div>
                    <p className="mt-1.5 font-semibold text-[#17243A]">{evt.summary}</p>
                    <p className="mt-0.5 text-[11px] text-[#667085]">By {evt.actor_name_snapshot}</p>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
