import {
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileCheck2,
  FileUp,
  FolderOpen,
  RefreshCw,
  Search,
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
  DataTable,
  EmptyState,
  Modal,
  ProductIcon,
  Skeleton,
  type TableColumn,
} from "@/components/ui";
import { useAuth } from "@/features/auth/AuthContext";
import { DocumentCategoryBadge } from "@/features/documents/DocumentCategoryBadge";
import { DocumentQualityBadge } from "@/features/documents/DocumentQualityBadge";
import { ExtractionStatusBadge } from "@/features/documents/ExtractionStatusBadge";
import { VerificationOverallBadge } from "@/features/verification/VerificationStatusBadge";
import { DocumentPreviewModal } from "@/features/documents/DocumentPreviewModal";
import {
  DocumentUploadZone,
  type TransactionSelectOption,
} from "@/features/documents/DocumentUploadZone";
import { ReplaceDocumentModal } from "@/features/documents/ReplaceDocumentModal";
import { DOCUMENT_CATEGORIES } from "@/features/documents/documentMeta";
import {
  ApiRequestError,
  deleteDocument,
  getDocumentContentUrl,
  listBusinessDocuments,
  listTransactions,
} from "@/lib/api";
import { formatDateTime, formatFileSize } from "@/lib/formatters";
import type {
  DocumentCategory,
  DocumentListResponse,
  DocumentSummary,
} from "@/types/api";

export function DocumentsPage() {
  const { membershipRole } = useAuth();
  const canWrite = membershipRole === "owner" || membershipRole === "admin";

  const [docsData, setDocsData] = useState<DocumentListResponse | null>(null);
  const [txnOptions, setTxnOptions] = useState<TransactionSelectOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [categoryFilter, setCategoryFilter] = useState<DocumentCategory | "all">("all");
  const [verificationFilter, setVerificationFilter] = useState<string>("all");
  const [qualityFilter, setQualityFilter] = useState<string>("all");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [previewDocId, setPreviewDocId] = useState<string | null>(null);
  const [replaceTarget, setReplaceTarget] = useState<DocumentSummary | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DocumentSummary | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    let active = true;
    listTransactions({ page: 1, page_size: 100, sort_by: "updated_at", sort_order: "desc" })
      .then((txnsRes) => {
        if (!active) return;
        setTxnOptions(
          txnsRes.items
            .filter((t) => t.status !== "archived")
            .map((t) => ({
              id: t.id,
              transaction_code: t.transaction_code,
              title: t.title,
              buyer_name: t.buyer_name,
              status: t.status,
            })),
        );
      })
      .catch(() => {
        // Upload modal handles empty transaction list cleanly if fetch fails
      });
    return () => {
      active = false;
    };
  }, []);

  const loadDocuments = useCallback(async () => {
    setLoading(true);
    try {
      const docsRes = await listBusinessDocuments({
        category: categoryFilter === "all" ? undefined : categoryFilter,
        verification_status: verificationFilter === "all" ? undefined : verificationFilter,
        quality_grade: qualityFilter === "all" ? undefined : qualityFilter,
        search: debouncedSearch || undefined,
        page,
        page_size: 15,
      });
      setDocsData(docsRes);
      setError(null);
    } catch (err) {
      setError(
        err instanceof ApiRequestError
          ? err.message
          : "Unable to load workspace documents right now.",
      );
    } finally {
      setLoading(false);
    }
  }, [categoryFilter, verificationFilter, qualityFilter, debouncedSearch, page]);

  useEffect(() => {
    void loadDocuments();
  }, [loadDocuments]);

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
    } catch (err) {
      setDeleteError(
        err instanceof ApiRequestError ? err.message : "Unable to remove document.",
      );
    } finally {
      setIsDeleting(false);
    }
  };

  const counts = docsData?.category_counts;
  const items = docsData?.items ?? [];

  const columns: TableColumn<DocumentSummary>[] = [
    {
      key: "title",
      header: "Document",
      render: (row) => (
        <div className="min-w-0 max-w-xs space-y-0.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPreviewDocId(row.id)}
              className="truncate text-left font-bold text-[#172B4D] hover:text-[#2563EB] hover:underline cursor-pointer"
            >
              {row.title}
            </button>
            <Badge tone="teal">v{row.current_version_number}</Badge>
            <ExtractionStatusBadge
              processingStatus={row.latest_extraction_status}
              reviewStatus={row.latest_extraction_review_status}
              confidence={row.latest_extraction_confidence}
            />
          </div>
          <DocumentQualityBadge assessment={row.quality_assessment} showReasons />
          <p className="truncate text-xs text-[#64748B]">
            {row.original_filename} &middot;{" "}
            <span className="tabular-nums">{formatFileSize(row.file_size_bytes)}</span>
          </p>
        </div>
      ),
    },
    {
      key: "category",
      header: "Category",
      render: (row) => <DocumentCategoryBadge category={row.category} />,
    },
    {
      key: "transaction",
      header: "Transaction & Verification",
      render: (row) => (
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Link
              to={`/transactions/${row.transaction_id}`}
              className="font-mono text-xs font-bold text-[#2563EB] hover:text-[#1D4ED8] hover:underline"
            >
              {row.transaction_code}
            </Link>
            {row.verification_status ? (
              <VerificationOverallBadge status={row.verification_status as never} />
            ) : (
              <Badge tone="neutral">Not Verified</Badge>
            )}
          </div>
          <p className="truncate text-xs text-[#64748B] max-w-[200px]">{row.buyer_name}</p>
        </div>
      ),
    },
    {
      key: "uploaded_by",
      header: "Uploaded By",
      render: (row) => (
        <div className="space-y-0.5 text-xs">
          <p className="font-semibold text-[#172B4D]">{row.uploaded_by_name ?? "Team Member"}</p>
          <p className="text-[#64748B] tabular-nums">{formatDateTime(row.updated_at)}</p>
        </div>
      ),
    },
    {
      key: "actions",
      header: "Actions",
      align: "right",
      render: (row) => (
        <div className="inline-flex items-center justify-end gap-1">
          <Link
            to={`/documents/${row.id}/review`}
            className="inline-flex h-8.5 items-center gap-1 rounded-lg bg-[#2563EB] px-2.5 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
          >
            <FileCheck2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{row.latest_extraction_run_id ? "Review" : "Extract"}</span>
          </Link>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setPreviewDocId(row.id)}
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Preview</span>
          </Button>
          <a
            href={getDocumentContentUrl(row.id, { download: true })}
            className="inline-flex h-8.5 items-center gap-1 rounded-lg border border-[#E2EAF3] bg-white px-2.5 text-xs font-semibold text-[#172B4D] hover:bg-[#EDF5FC]"
            aria-label={`Download ${row.title}`}
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
          {canWrite ? (
            <>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={`Replace ${row.title}`}
                onClick={() => setReplaceTarget(row)}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={`Delete ${row.title}`}
                className="text-[#B91C1C] hover:bg-[#FEF2F2]"
                onClick={() => {
                  setDeleteError(null);
                  setDeleteTarget(row);
                }}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </>
          ) : null}
        </div>
      ),
    },
  ];

  const filterTabs: Array<{ key: DocumentCategory | "all"; label: string; count: number }> = [
    { key: "all", label: "All Documents", count: counts?.all ?? 0 },
    ...DOCUMENT_CATEGORIES.map((cat) => ({
      key: cat.value,
      label: cat.label,
      count: counts ? counts[cat.value] : 0,
    })),
  ];

  return (
    <div className="space-y-6">
      {/* Workspace Header */}
      <div className="rounded-2xl border border-[#E2EAF3] bg-white p-5 sm:p-6 shadow-[0_1px_3px_rgba(23,43,77,0.04)]">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#DBEAFE] bg-[#EDF5FC] text-[#2563EB]">
              <ProductIcon name="documents" className="h-[22px] w-[22px]" />
            </div>
            <div className="space-y-1">
              <h2 className="text-lg sm:text-xl font-extrabold tracking-[-0.02em] text-[#172B4D]">
                Document Centre
              </h2>
              <p className="max-w-2xl text-xs sm:text-sm text-[#64748B]">
                Manage Purchase Orders, Tax Invoices, Delivery Challans, Goods Receipt Notes, and
                supporting payment evidence across your business workspace.
              </p>
            </div>
          </div>

          {canWrite ? (
            <Button
              type="button"
              variant={uploadOpen ? "secondary" : "primary"}
              onClick={() => {
                setUploadOpen((prev) => !prev);
                setNotice(null);
              }}
            >
              <FileUp className="h-4 w-4" aria-hidden="true" />
              <span>{uploadOpen ? "Hide Uploader" : "Upload Document"}</span>
            </Button>
          ) : null}
        </div>
      </div>

      {notice ? <AlertBanner tone="success" title={notice} /> : null}
      {error ? (
        <AlertBanner
          tone="error"
          title="Could not load Document Centre"
          description={error}
          action={
            <Button variant="secondary" size="sm" onClick={() => void loadDocuments()}>
              Retry
            </Button>
          }
        />
      ) : null}

      {/* Upload Drawer Card */}
      {uploadOpen ? (
        <Card>
          <CardHeader>
            <CardTitle>Upload Payment Evidence Document</CardTitle>
            <CardDescription>
              Files are verified by binary signature (PDF, JPG, PNG), hashed with SHA-256, and
              isolated inside your workspace vault.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {txnOptions.length === 0 ? (
              <EmptyState
                compact
                icon={FolderOpen}
                title="Create an active or draft transaction first"
                description="Every evidence document must be linked to a payment claim transaction."
                action={
                  <Link
                    to="/transactions/new"
                    className="inline-flex h-9 items-center justify-center rounded-lg bg-[#2563EB] px-4 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                  >
                    Create Transaction
                  </Link>
                }
              />
            ) : (
              <DocumentUploadZone
                transactionOptions={txnOptions}
                maxFileSizeBytes={docsData?.max_file_size_bytes}
                onUploaded={async (created) => {
                  setNotice(`Uploaded '${created.title}' to ${created.transaction_code}.`);
                  await loadDocuments();
                }}
                onCancel={() => setUploadOpen(false)}
              />
            )}
          </CardContent>
        </Card>
      ) : null}

      {/* Filters + Search + Table */}
      <Card>
        <CardHeader className="space-y-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Document category filter">
              {filterTabs.map((tab) => {
                const active = categoryFilter === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setCategoryFilter(tab.key);
                      setPage(1);
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                      active
                        ? "border-[#2563EB] bg-[#2563EB] text-white"
                        : "border-[#E2EAF3] bg-white text-[#64748B] hover:bg-[#EDF5FC] hover:text-[#172B4D]"
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`rounded-full px-1.5 py-0.2 text-[10px] tabular-nums ${
                        active ? "bg-white/20 text-white" : "bg-[#F5F9FE] text-[#64748B]"
                      }`}
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative w-full lg:w-72">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#98A2B3]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search doc, TXN, PO/Inv #, buyer, GSTIN, amount…"
                  aria-label="Search documents and extracted values"
                  className="h-9.5 w-full rounded-lg border border-[#E2EAF3] bg-white pr-3 pl-9 text-xs text-[#172B4D] placeholder:text-[#98A2B3] focus:border-[#2563EB] focus:outline-none focus:ring-3 focus:ring-[#2563EB]/15"
                />
              </div>
              <select
                aria-label="Filter by verification status"
                value={verificationFilter}
                onChange={(e) => {
                  setVerificationFilter(e.target.value);
                  setPage(1);
                }}
                className="h-9.5 rounded-lg border border-[#E2EAF3] bg-white px-2.5 text-xs font-semibold text-[#172B4D] focus:border-[#2563EB] focus:outline-none"
              >
                <option value="all">All Verification</option>
                <option value="verified">Verified</option>
                <option value="mismatch_detected">Mismatch Detected</option>
                <option value="attention_required">Attention Required</option>
                <option value="incomplete">Incomplete</option>
                <option value="unverified">Not Verified</option>
              </select>
              <select
                aria-label="Filter by document quality"
                value={qualityFilter}
                onChange={(e) => {
                  setQualityFilter(e.target.value);
                  setPage(1);
                }}
                className="h-9.5 rounded-lg border border-[#E2EAF3] bg-white px-2.5 text-xs font-semibold text-[#172B4D] focus:border-[#2563EB] focus:outline-none"
              >
                <option value="all">All Quality</option>
                <option value="good">Clear Evidence</option>
                <option value="needs_review">Needs Review</option>
                <option value="low_quality">Low Quality</option>
                <option value="failed">Extraction Failed</option>
                <option value="pending">Pending Extraction</option>
              </select>
            </div>
          </div>
        </CardHeader>

        <CardContent>
          {loading ? (
            <div className="space-y-3">
              <Skeleton className="h-12 rounded-xl" />
              <Skeleton className="h-12 rounded-xl" />
              <Skeleton className="h-12 rounded-xl" />
            </div>
          ) : items.length === 0 ? (
            <EmptyState
              icon={FolderOpen}
              title={
                debouncedSearch || categoryFilter !== "all"
                  ? "No matching documents found"
                  : "No evidence documents uploaded yet"
              }
              description={
                debouncedSearch || categoryFilter !== "all"
                  ? "Try clearing your search query or switching to All Documents."
                  : "Upload Purchase Orders, Tax Invoices, Delivery Challans, or Goods Receipt Notes linked to a transaction."
              }
              action={
                debouncedSearch || categoryFilter !== "all" ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setSearchInput("");
                      setDebouncedSearch("");
                      setCategoryFilter("all");
                      setPage(1);
                    }}
                  >
                    Reset Filters
                  </Button>
                ) : canWrite ? (
                  <Button type="button" size="sm" onClick={() => setUploadOpen(true)}>
                    <FileUp className="h-4 w-4" aria-hidden="true" />
                    <span>Upload First Document</span>
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block">
                <DataTable
                  caption="Business evidence documents"
                  columns={columns}
                  rows={items}
                  rowKey={(row) => row.id}
                  emptyState={null}
                />
              </div>

              {/* Mobile Cards */}
              <div className="space-y-3 md:hidden">
                {items.map((row) => (
                  <div
                    key={row.id}
                    className="rounded-xl border border-[#E3E8EF] bg-[#F8FAFC]/60 p-4 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => setPreviewDocId(row.id)}
                          className="truncate text-left text-sm font-bold text-[#17243A] hover:text-[#2563EB]"
                        >
                          {row.title}
                        </button>
                        <p className="truncate text-xs text-[#667085]">{row.original_filename}</p>
                      </div>
                      <Badge tone="teal">v{row.current_version_number}</Badge>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <DocumentCategoryBadge category={row.category} />
                      <ExtractionStatusBadge
                        processingStatus={row.latest_extraction_status}
                        reviewStatus={row.latest_extraction_review_status}
                        confidence={row.latest_extraction_confidence}
                      />
                      <Link
                        to={`/transactions/${row.transaction_id}`}
                        className="font-mono text-xs font-bold text-[#2563EB]"
                      >
                        {row.transaction_code}
                      </Link>
                    </div>
                    <div className="flex items-center justify-between text-xs text-[#667085]">
                      <span className="tabular-nums">{formatFileSize(row.file_size_bytes)}</span>
                      <span className="tabular-nums">{formatDateTime(row.updated_at)}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <Link
                        to={`/documents/${row.id}/review`}
                        className="inline-flex h-8.5 items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                      >
                        <FileCheck2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{row.latest_extraction_run_id ? "Review" : "Extract"}</span>
                      </Link>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => setPreviewDocId(row.id)}
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Preview</span>
                      </Button>
                      <a
                        href={getDocumentContentUrl(row.id, { download: true })}
                        className="inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-[#E2EAF3] bg-white px-2.5 text-xs font-semibold text-[#172B4D] hover:bg-[#EDF5FC]"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Download</span>
                      </a>
                      {canWrite ? (
                        <>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setReplaceTarget(row)}
                          >
                            Replace
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="text-[#B91C1C]"
                            onClick={() => {
                              setDeleteError(null);
                              setDeleteTarget(row);
                            }}
                          >
                            Delete
                          </Button>
                        </>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>

              {/* Pagination */}
              {docsData && docsData.total_pages > 1 ? (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#E3E8EF] pt-4 text-xs text-[#667085]">
                  <span className="tabular-nums">
                    Page {docsData.page} of {docsData.total_pages} ({docsData.total} documents)
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Previous</span>
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={page >= docsData.total_pages}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      <span>Next</span>
                      <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              ) : null}
            </>
          )}
        </CardContent>
      </Card>

      {/* Preview Modal */}
      <DocumentPreviewModal
        documentId={previewDocId}
        open={previewDocId !== null}
        canMutate={canWrite}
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
        maxFileSizeBytes={docsData?.max_file_size_bytes}
        onClose={() => setReplaceTarget(null)}
        onReplaced={async (updated) => {
          setNotice(`Updated '${updated.title}' to v${updated.current_version_number}.`);
          await loadDocuments();
        }}
      />

      {/* Delete Confirmation Modal */}
      <Modal
        open={deleteTarget !== null}
        onClose={() => !isDeleting && setDeleteTarget(null)}
        title={deleteTarget ? `Remove '${deleteTarget.title}'?` : "Remove Document"}
        description="This removes the document and its stored versions from the vault while recording an audit event."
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
              Remove <span className="font-semibold">{deleteTarget.original_filename}</span> from{" "}
              <span className="font-mono font-semibold">{deleteTarget.transaction_code}</span>?
            </p>
          ) : null}
        </div>
      </Modal>
    </div>
  );
}
