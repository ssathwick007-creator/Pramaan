import {
  CheckCircle2,
  Download,
  Eye,
  FileCheck2,
  FileUp,
  FolderOpen,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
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
  Modal,
  Skeleton,
} from "@/components/ui";
import { DocumentPreviewModal } from "@/features/documents/DocumentPreviewModal";
import { DocumentQualityBadge } from "@/features/documents/DocumentQualityBadge";
import { DocumentUploadZone } from "@/features/documents/DocumentUploadZone";
import { ExtractionStatusBadge } from "@/features/documents/ExtractionStatusBadge";
import { ReplaceDocumentModal } from "@/features/documents/ReplaceDocumentModal";
import { DOCUMENT_CATEGORIES } from "@/features/documents/documentMeta";
import {
  ApiRequestError,
  deleteDocument,
  getDocumentContentUrl,
  listTransactionDocuments,
} from "@/lib/api";
import { formatDateTime, formatFileSize } from "@/lib/formatters";
import type {
  DocumentCategory,
  DocumentListResponse,
  DocumentSummary,
  TransactionDetailResponse,
} from "@/types/api";

export interface TransactionDocumentsPanelProps {
  transaction: TransactionDetailResponse;
  canWrite: boolean;
  onDocumentsChanged?: () => void;
}

export function TransactionDocumentsPanel({
  transaction,
  canWrite,
  onDocumentsChanged,
}: TransactionDocumentsPanelProps) {
  const [data, setData] = useState<DocumentListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadCategory, setUploadCategory] = useState<DocumentCategory>("purchase_order");

  const [previewDocId, setPreviewDocId] = useState<string | null>(null);
  const [replaceTarget, setReplaceTarget] = useState<DocumentSummary | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DocumentSummary | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const isArchived = transaction.status === "archived";
  const canMutate = canWrite && !isArchived;

  const loadDocuments = useCallback(async () => {
    setLoading(true);
    try {
      const response = await listTransactionDocuments(transaction.id, { page_size: 100 });
      setData(response);
      setError(null);
    } catch (err) {
      setError(
        err instanceof ApiRequestError ? err.message : "Failed to load transaction documents.",
      );
    } finally {
      setLoading(false);
    }
  }, [transaction.id]);

  useEffect(() => {
    void loadDocuments();
  }, [loadDocuments]);

  const openUploadForCategory = (category: DocumentCategory) => {
    setUploadCategory(category);
    setUploadOpen(true);
    setNotice(null);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    setDeleteError(null);
    try {
      const res = await deleteDocument(deleteTarget.id);
      if (previewDocId === deleteTarget.id) {
        setPreviewDocId(null);
      }
      setDeleteTarget(null);
      setNotice(res.message);
      await loadDocuments();
      onDocumentsChanged?.();
    } catch (err) {
      setDeleteError(
        err instanceof ApiRequestError ? err.message : "Unable to remove document right now.",
      );
    } finally {
      setIsDeleting(false);
    }
  };

  const docs = data?.items ?? [];
  const counts = data?.category_counts;
  const attachedCoreCategories = counts
    ? [
        counts.purchase_order > 0,
        counts.tax_invoice > 0,
        counts.delivery_challan > 0,
        counts.goods_receipt_note > 0,
      ].filter(Boolean).length
    : 0;

  const coreCategories = DOCUMENT_CATEGORIES.filter((c) => c.coreEvidence);
  const otherCategory = DOCUMENT_CATEGORIES.find((c) => !c.coreEvidence);

  const disabledUploadReason = !canWrite
    ? "Your workspace role is read-only. Ask an owner or admin to upload or manage documents."
    : isArchived
      ? "This transaction is archived. Documents are locked in read-only audit mode."
      : null;

  const renderDocumentRow = (doc: DocumentSummary) => (
    <div
      key={doc.id}
      className="flex flex-col justify-between gap-3 rounded-xl border border-[#E3E8EF] bg-white p-3.5 transition-colors hover:border-[#CBD5E1] sm:flex-row sm:items-center"
    >
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setPreviewDocId(doc.id)}
            className="truncate text-left text-sm font-bold text-[#17243A] hover:text-[#2563EB] hover:underline cursor-pointer"
          >
            {doc.title}
          </button>
          <Badge tone="teal">v{doc.current_version_number}</Badge>
          <ExtractionStatusBadge
            processingStatus={doc.latest_extraction_status}
            reviewStatus={doc.latest_extraction_review_status}
            confidence={doc.latest_extraction_confidence}
          />
        </div>
        <DocumentQualityBadge assessment={doc.quality_assessment} showReasons />
        <p className="truncate text-xs text-[#667085]">
          {doc.original_filename} &middot;{" "}
          <span className="tabular-nums">{formatFileSize(doc.file_size_bytes)}</span> &middot;{" "}
          {doc.detected_mime_type === "application/pdf"
            ? "PDF"
            : doc.detected_mime_type === "image/png"
              ? "PNG"
              : "JPEG"}
        </p>
        <p className="text-[11px] text-[#667085]">
          Uploaded by {doc.uploaded_by_name ?? "Team Member"} &middot;{" "}
          <span className="tabular-nums">{formatDateTime(doc.updated_at)}</span>
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
        <Link
          to={`/documents/${doc.id}/review`}
          className="inline-flex h-8.5 items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
        >
          <FileCheck2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{doc.latest_extraction_run_id ? "Review" : "Extract"}</span>
        </Link>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => setPreviewDocId(doc.id)}
        >
          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Preview</span>
        </Button>
        <a
          href={getDocumentContentUrl(doc.id, { download: true })}
          className="inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-[#E2EAF3] bg-white px-2.5 text-xs font-semibold text-[#172B4D] hover:bg-[#EDF5FC]"
          aria-label={`Download ${doc.title}`}
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
        {canMutate ? (
          <>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={`Replace ${doc.title}`}
              onClick={() => setReplaceTarget(doc)}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={`Delete ${doc.title}`}
              className="text-[#B91C1C] hover:bg-[#FEF2F2]"
              onClick={() => {
                setDeleteError(null);
                setDeleteTarget(doc);
              }}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </>
        ) : null}
      </div>
    </div>
  );

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <CardTitle>Transaction Evidence Vault</CardTitle>
            {!loading && counts ? (
              <Badge tone={attachedCoreCategories === 4 ? "teal" : "blue"}>
                {attachedCoreCategories === 4 ? (
                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                ) : null}
                <span>{attachedCoreCategories} of 4 core evidence types attached</span>
              </Badge>
            ) : null}
          </div>
          <CardDescription>
            Organize Purchase Orders, Tax Invoices, Delivery Challans, Goods Receipt Notes, and
            supporting evidence for {transaction.transaction_code}.
          </CardDescription>
        </div>

        {canMutate ? (
          <Button
            type="button"
            variant={uploadOpen ? "secondary" : "primary"}
            size="sm"
            onClick={() => setUploadOpen((prev) => !prev)}
          >
            <FileUp className="h-4 w-4" aria-hidden="true" />
            <span>{uploadOpen ? "Hide Uploader" : "Upload Document"}</span>
          </Button>
        ) : null}
      </CardHeader>

      <CardContent className="space-y-5">
        {notice ? <AlertBanner tone="success" title={notice} /> : null}
        {error ? (
          <AlertBanner
            tone="error"
            title="Unable to load evidence documents"
            description={error}
            action={
              <Button variant="secondary" size="sm" onClick={() => void loadDocuments()}>
                Retry
              </Button>
            }
          />
        ) : null}

        {uploadOpen ? (
          <div className="rounded-2xl border border-[#2563EB]/25 bg-[#F8FAFC] p-4 sm:p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#142B55]">
                Attach Evidence to {transaction.transaction_code}
              </h3>
            </div>
            <DocumentUploadZone
              transactionId={transaction.id}
              defaultCategory={uploadCategory}
              maxFileSizeBytes={data?.max_file_size_bytes}
              disabledReason={disabledUploadReason}
              onUploaded={async (created) => {
                setNotice(`Uploaded '${created.title}' safely.`);
                await loadDocuments();
                onDocumentsChanged?.();
              }}
              onCancel={() => setUploadOpen(false)}
            />
          </div>
        ) : null}

        {loading ? (
          <div className="grid gap-4 lg:grid-cols-2">
            <Skeleton className="h-44 rounded-xl" />
            <Skeleton className="h-44 rounded-xl" />
            <Skeleton className="h-44 rounded-xl" />
            <Skeleton className="h-44 rounded-xl" />
          </div>
        ) : (
          <>
            {/* 4 Core Document Categories */}
            <div className="grid gap-4 lg:grid-cols-2">
              {coreCategories.map((cat) => {
                const Icon = cat.icon;
                const catDocs = docs.filter((d) => d.category === cat.value);
                return (
                  <div
                    key={cat.value}
                    className="flex flex-col justify-between rounded-xl border border-[#E3E8EF] bg-[#F8FAFC]/60 p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#E3E8EF] bg-white text-[#142B55]">
                          <Icon className="h-4.5 w-4.5" aria-hidden="true" />
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm font-bold text-[#17243A]">{cat.label}</h3>
                            <Badge tone={catDocs.length > 0 ? cat.tone : "neutral"}>
                              {catDocs.length} {catDocs.length === 1 ? "file" : "files"}
                            </Badge>
                          </div>
                          <p className="mt-0.5 text-xs text-[#667085]">{cat.description}</p>
                        </div>
                      </div>
                      {canMutate ? (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => openUploadForCategory(cat.value)}
                        >
                          <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Upload</span>
                        </Button>
                      ) : null}
                    </div>

                    {catDocs.length === 0 ? (
                      <EmptyState
                        compact
                        icon={Icon}
                        title={`No ${cat.label} attached`}
                        description={`Upload a verified PDF, JPG, or PNG ${cat.label.toLowerCase()} for this claim case.`}
                      />
                    ) : (
                      <div className="space-y-2.5">{catDocs.map(renderDocumentRow)}</div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Other Supporting Documents */}
            {otherCategory ? (
              <div className="rounded-xl border border-[#E3E8EF] bg-[#F8FAFC]/60 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#E3E8EF] bg-white text-[#142B55]">
                      <FolderOpen className="h-4.5 w-4.5" aria-hidden="true" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-bold text-[#17243A]">
                          {otherCategory.label}s
                        </h3>
                        <Badge tone="neutral">
                          {docs.filter((d) => d.category === "other").length}
                        </Badge>
                      </div>
                      <p className="text-xs text-[#667085]">{otherCategory.description}</p>
                    </div>
                  </div>
                  {canMutate ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => openUploadForCategory("other")}
                    >
                      <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Add Supporting File</span>
                    </Button>
                  ) : null}
                </div>

                {docs.filter((d) => d.category === "other").length === 0 ? (
                  <p className="text-xs text-[#667085]">
                    No additional supporting documents attached to this transaction.
                  </p>
                ) : (
                  <div className="grid gap-2.5 lg:grid-cols-2">
                    {docs.filter((d) => d.category === "other").map(renderDocumentRow)}
                  </div>
                )}
              </div>
            ) : null}
          </>
        )}
      </CardContent>

      {/* Preview Modal */}
      <DocumentPreviewModal
        documentId={previewDocId}
        open={previewDocId !== null}
        canMutate={canMutate}
        onClose={() => setPreviewDocId(null)}
        onRequestReplace={(doc) => {
          setPreviewDocId(null);
          setReplaceTarget(doc);
        }}
        onRequestDelete={(doc) => {
          setDeleteError(null);
          setDeleteTarget(doc);
        }}
      />

      {/* Replace Modal */}
      <ReplaceDocumentModal
        document={replaceTarget}
        open={replaceTarget !== null}
        maxFileSizeBytes={data?.max_file_size_bytes}
        onClose={() => setReplaceTarget(null)}
        onReplaced={async (updated) => {
          setNotice(`Updated '${updated.title}' to v${updated.current_version_number}.`);
          await loadDocuments();
          onDocumentsChanged?.();
        }}
      />

      {/* Delete Confirmation Modal */}
      <Modal
        open={deleteTarget !== null}
        onClose={() => !isDeleting && setDeleteTarget(null)}
        title={deleteTarget ? `Remove '${deleteTarget.title}'?` : "Remove Document"}
        description="Removing this document deletes its stored file versions from the private vault and records an audit entry on the transaction."
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={isDeleting}
              onClick={() => setDeleteTarget(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              size="sm"
              disabled={isDeleting}
              onClick={() => void handleConfirmDelete()}
            >
              {isDeleting ? "Removing…" : "Confirm Delete"}
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-sm text-[#17243A]">
          {deleteError ? <AlertBanner tone="error" title={deleteError} /> : null}
          {deleteTarget ? (
            <p>
              File <span className="font-semibold">{deleteTarget.original_filename}</span> (v
              {deleteTarget.current_version_number}) will no longer be accessible.
            </p>
          ) : null}
        </div>
      </Modal>
    </Card>
  );
}
