import {
  Clock,
  Download,
  ExternalLink,
  FileText,
  History,
  RefreshCw,
  Shield,
  Trash2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AlertBanner, Badge, Button, Modal, Skeleton } from "@/components/ui";
import { DocumentCategoryBadge } from "@/features/documents/DocumentCategoryBadge";
import { getDocumentContentUrl, getDocumentDetail, ApiRequestError } from "@/lib/api";
import { formatDateTime, formatFileSize } from "@/lib/formatters";
import type { DocumentDetailResponse } from "@/types/api";

export interface DocumentPreviewModalProps {
  documentId: string | null;
  open: boolean;
  canMutate: boolean;
  onClose: () => void;
  onRequestReplace: (doc: DocumentDetailResponse) => void;
  onRequestDelete: (doc: DocumentDetailResponse) => void;
}

export function DocumentPreviewModal({
  documentId,
  open,
  canMutate,
  onClose,
  onRequestReplace,
  onRequestDelete,
}: DocumentPreviewModalProps) {
  const [detail, setDetail] = useState<DocumentDetailResponse | null>(null);
  const [selectedVersion, setSelectedVersion] = useState<number | undefined>(undefined);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [zoomed, setZoomed] = useState(false);

  useEffect(() => {
    if (!open || !documentId) {
      setDetail(null);
      setSelectedVersion(undefined);
      setErrorMessage(null);
      setZoomed(false);
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    setErrorMessage(null);

    getDocumentDetail(documentId)
      .then((res) => {
        if (cancelled) return;
        setDetail(res);
        setSelectedVersion(res.current_version_number);
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorMessage(
          err instanceof ApiRequestError
            ? err.message
            : "Unable to load document preview.",
        );
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, documentId]);

  const activeVersionMeta = detail?.versions.find(
    (v) => v.version_number === (selectedVersion ?? detail.current_version_number),
  );
  const previewMime = activeVersionMeta?.detected_mime_type ?? detail?.detected_mime_type ?? "";
  const previewFilename = activeVersionMeta?.original_filename ?? detail?.original_filename ?? "";
  const previewSize = activeVersionMeta?.file_size_bytes ?? detail?.file_size_bytes ?? 0;
  const previewSha = activeVersionMeta?.sha256_hash ?? detail?.sha256_hash ?? "";

  const inlineUrl = detail
    ? getDocumentContentUrl(detail.id, { version: selectedVersion })
    : "";
  const downloadUrl = detail
    ? getDocumentContentUrl(detail.id, { download: true, version: selectedVersion })
    : "";

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={detail?.title ?? "Document Preview"}
      description={
        detail
          ? `${detail.transaction_code} · ${detail.buyer_name} · ${previewFilename}`
          : "Loading authenticated document stream…"
      }
      footer={
        detail ? (
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {canMutate ? (
                <>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => onRequestReplace(detail)}
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Replace File</span>
                  </Button>
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => onRequestDelete(detail)}
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Delete</span>
                  </Button>
                </>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={inlineUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-[#E2EAF3] bg-white px-3 text-xs font-semibold text-[#172B4D] hover:bg-[#EDF5FC]"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Open in Tab</span>
              </a>
              <a
                href={downloadUrl}
                className="inline-flex h-8.5 items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Download</span>
              </a>
            </div>
          </div>
        ) : (
          <Button variant="secondary" size="sm" onClick={onClose}>
            Close
          </Button>
        )
      }
    >
      {isLoading ? (
        <div className="grid gap-4 lg:grid-cols-3">
          <Skeleton className="h-[55vh] rounded-xl lg:col-span-2" />
          <div className="space-y-3">
            <Skeleton className="h-28 rounded-xl" />
            <Skeleton className="h-40 rounded-xl" />
          </div>
        </div>
      ) : errorMessage ? (
        <AlertBanner tone="error" title={errorMessage} />
      ) : detail ? (
        <div className="grid gap-5 lg:grid-cols-3">
          {/* Left: Document Viewer */}
          <div className="space-y-2.5 lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <DocumentCategoryBadge category={detail.category} />
                <Badge tone="teal">v{selectedVersion ?? detail.current_version_number}</Badge>
                <span className="text-xs font-medium text-[#667085] tabular-nums">
                  {formatFileSize(previewSize)}
                </span>
              </div>
              {previewMime.startsWith("image/") ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setZoomed((prev) => !prev)}
                >
                  {zoomed ? (
                    <>
                      <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Fit View</span>
                    </>
                  ) : (
                    <>
                      <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Zoom In</span>
                    </>
                  )}
                </Button>
              ) : null}
            </div>

            {previewMime === "application/pdf" ? (
              <iframe
                key={inlineUrl}
                src={`${inlineUrl}#view=FitH&toolbar=0&navpanes=0`}
                title={detail.title}
                className="h-[58vh] w-full rounded-xl border border-[#E2EAF3] bg-[#F5F9FE]"
              />
            ) : previewMime.startsWith("image/") ? (
              <div className="flex h-[58vh] overflow-auto rounded-xl border border-[#E2EAF3] bg-[#F5F9FE] p-4">
                <img
                  key={inlineUrl}
                  src={inlineUrl}
                  alt={detail.title}
                  className={
                    zoomed
                      ? "m-auto max-w-none rounded-lg border border-[#E2EAF3] bg-white shadow-xs"
                      : "m-auto max-h-full max-w-full rounded-lg border border-[#E2EAF3] bg-white object-contain shadow-xs"
                  }
                />
              </div>
            ) : (
              <div className="flex h-[48vh] flex-col items-center justify-center rounded-xl border border-[#E2EAF3] bg-[#F5F9FE] p-6 text-center">
                <FileText className="h-8 w-8 text-[#64748B]" aria-hidden="true" />
                <p className="mt-2 text-sm font-semibold text-[#172B4D]">
                  Inline preview is unavailable for this format.
                </p>
                <a
                  href={downloadUrl}
                  className="mt-3 text-xs font-semibold text-[#2563EB] underline"
                >
                  Download file to inspect
                </a>
              </div>
            )}
          </div>

          {/* Right: Metadata, Versions, Activity */}
          <div className="max-h-[62vh] space-y-4 overflow-y-auto pr-1">
            <div className="rounded-xl border border-[#E3E8EF] bg-[#F8FAFC]/80 p-3.5 space-y-2.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#667085]">
                File Metadata
              </p>
              <dl className="space-y-2 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <dt className="text-[#667085]">Transaction</dt>
                  <dd className="text-right font-semibold text-[#17243A]">
                    <Link
                      to={`/transactions/${detail.transaction_id}`}
                      onClick={onClose}
                      className="text-[#2563EB] hover:underline"
                    >
                      {detail.transaction_code}
                    </Link>
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-2">
                  <dt className="text-[#667085]">Verified Type</dt>
                  <dd className="font-mono font-semibold text-[#17243A]">{previewMime}</dd>
                </div>
                <div className="flex items-start justify-between gap-2">
                  <dt className="text-[#667085]">Uploaded By</dt>
                  <dd className="text-right font-semibold text-[#17243A]">
                    {activeVersionMeta?.uploaded_by_name ?? detail.uploaded_by_name ?? "Team Member"}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-2">
                  <dt className="text-[#667085]">SHA-256</dt>
                  <dd
                    title={previewSha}
                    className="inline-flex items-center gap-1 font-mono text-[11px] text-[#475569]"
                  >
                    <Shield className="h-3 w-3 text-[#168C83]" aria-hidden="true" />
                    <span>{previewSha.slice(0, 12)}…</span>
                  </dd>
                </div>
              </dl>
              {detail.notes ? (
                <div className="border-t border-[#E3E8EF] pt-2">
                  <p className="text-[11px] font-semibold text-[#667085]">Notes</p>
                  <p className="mt-0.5 whitespace-pre-wrap text-xs text-[#17243A]">{detail.notes}</p>
                </div>
              ) : null}
            </div>

            {/* Version History */}
            <div className="rounded-xl border border-[#E3E8EF] bg-white p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#667085]">
                  <History className="h-3.5 w-3.5 text-[#142B55]" aria-hidden="true" />
                  <span>Version History ({detail.versions.length})</span>
                </p>
              </div>
              <ul className="space-y-2">
                {detail.versions.map((ver) => {
                  const isActivePreview =
                    (selectedVersion ?? detail.current_version_number) === ver.version_number;
                  return (
                    <li
                      key={ver.id}
                      className={`rounded-lg border p-2.5 text-xs ${
                        isActivePreview
                          ? "border-[#2563EB]/40 bg-[#2563EB]/5"
                          : "border-[#E3E8EF] bg-[#F8FAFC]/60"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <Badge tone={ver.version_number === detail.current_version_number ? "teal" : "neutral"}>
                            v{ver.version_number}
                          </Badge>
                          {ver.version_number === detail.current_version_number ? (
                            <span className="text-[10px] font-bold uppercase tracking-wide text-[#0F6E67]">
                              Current
                            </span>
                          ) : null}
                        </div>
                        <button
                          type="button"
                          onClick={() => setSelectedVersion(ver.version_number)}
                          className="text-[11px] font-semibold text-[#2563EB] hover:underline cursor-pointer"
                        >
                          {isActivePreview ? "Viewing" : "Inspect"}
                        </button>
                      </div>
                      <p className="mt-1 truncate font-medium text-[#17243A]">{ver.original_filename}</p>
                      {ver.replace_reason ? (
                        <p className="mt-0.5 text-[11px] text-[#475569]">
                          Reason: {ver.replace_reason}
                        </p>
                      ) : null}
                      <p className="mt-1 text-[10px] text-[#667085] tabular-nums">
                        {formatFileSize(ver.file_size_bytes)} &middot; {formatDateTime(ver.created_at)}
                      </p>
                    </li>
                  );
                })}
              </ul>
            </div>

            {/* Activity History */}
            <div className="rounded-xl border border-[#E3E8EF] bg-white p-3.5 space-y-2.5">
              <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#667085]">
                <Clock className="h-3.5 w-3.5 text-[#142B55]" aria-hidden="true" />
                <span>Document Audit Log</span>
              </p>
              <ol className="space-y-2">
                {detail.activities.map((act) => (
                  <li key={act.id} className="rounded-lg border border-[#E3E8EF] bg-[#F8FAFC]/60 p-2.5 text-xs">
                    <p className="font-semibold text-[#17243A]">{act.summary}</p>
                    <p className="mt-0.5 text-[11px] text-[#667085]">
                      {act.actor_name_snapshot} &middot; {formatDateTime(act.created_at)}
                    </p>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
