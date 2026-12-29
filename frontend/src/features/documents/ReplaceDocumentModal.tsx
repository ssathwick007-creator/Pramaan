import { RefreshCw, Upload } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { AlertBanner, Button, InputField, Modal } from "@/components/ui";
import { validateDocumentFileClient } from "@/features/documents/documentMeta";
import { ApiRequestError, replaceDocumentFile } from "@/lib/api";
import { formatFileSize } from "@/lib/formatters";
import type { DocumentDetailResponse, DocumentSummary } from "@/types/api";

export interface ReplaceDocumentModalProps {
  document: DocumentSummary | null;
  open: boolean;
  maxFileSizeBytes?: number;
  onClose: () => void;
  onReplaced: (updated: DocumentDetailResponse) => void;
}

export function ReplaceDocumentModal({
  document,
  open,
  maxFileSizeBytes = 10 * 1024 * 1024,
  onClose,
  onReplaced,
}: ReplaceDocumentModalProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [replaceReason, setReplaceReason] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (open && document) {
      setFile(null);
      setTitle(document.title);
      setReplaceReason("");
      setProgress(null);
      setErrorMessage(null);
    }
  }, [open, document]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!document || isSubmitting) return;
    if (!file) {
      setErrorMessage("Choose a replacement PDF, JPG, or PNG file.");
      return;
    }

    const clientError = validateDocumentFileClient(file, maxFileSizeBytes);
    if (clientError) {
      setErrorMessage(clientError);
      return;
    }

    setIsSubmitting(true);
    setProgress(0);
    setErrorMessage(null);

    try {
      const updated = await replaceDocumentFile(
        document.id,
        {
          file,
          title: title.trim() || undefined,
          replace_reason: replaceReason.trim() || undefined,
        },
        (pct) => setProgress(pct),
      );
      onReplaced(updated);
      onClose();
    } catch (err) {
      setErrorMessage(
        err instanceof ApiRequestError
          ? err.message
          : "Unable to replace this document right now.",
      );
    } finally {
      setIsSubmitting(false);
      setProgress(null);
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => !isSubmitting && onClose()}
      title={document ? `Replace '${document.title}'` : "Replace Document"}
      description="Previous file versions remain preserved in immutable version history for audit traceability."
      footer={
        <>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={onClose}
            disabled={isSubmitting}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            form="replace-document-form"
            size="sm"
            disabled={isSubmitting || !file}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isSubmitting ? "Replacing…" : "Upload New Version"}</span>
          </Button>
        </>
      }
    >
      <form id="replace-document-form" onSubmit={handleSubmit} className="space-y-4">
        {errorMessage ? <AlertBanner tone="error" title={errorMessage} /> : null}

        {document ? (
          <div className="rounded-xl border border-[#E3E8EF] bg-[#F8FAFC] p-3 text-xs text-[#475569]">
            Current active file:{" "}
            <span className="font-semibold text-[#17243A]">{document.original_filename}</span> (v
            {document.current_version_number}, {formatFileSize(document.file_size_bytes)})
          </div>
        ) : null}

        <div className="space-y-1.5">
          <label className="block text-xs font-semibold uppercase tracking-wide text-[#17243A]">
            New File (PDF, JPG, PNG) <span className="text-[#DC2626]">*</span>
          </label>
          <input
            ref={inputRef}
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
            disabled={isSubmitting}
            onChange={(e) => {
              const picked = e.target.files?.[0] ?? null;
              if (!picked) {
                setFile(null);
                return;
              }
              const err = validateDocumentFileClient(picked, maxFileSizeBytes);
              if (err) {
                setErrorMessage(err);
                setFile(null);
                return;
              }
              setErrorMessage(null);
              setFile(picked);
            }}
            className="hidden"
          />
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E3E8EF] bg-white px-3.5 py-2.5">
            <span className="truncate text-xs font-medium text-[#17243A]">
              {file ? `${file.name} (${formatFileSize(file.size)})` : "No replacement file chosen"}
            </span>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={isSubmitting}
              onClick={() => inputRef.current?.click()}
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Choose File</span>
            </Button>
          </div>
        </div>

        <InputField
          label="Document Title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={200}
          disabled={isSubmitting}
        />

        <InputField
          label="Reason for Replacement"
          value={replaceReason}
          onChange={(e) => setReplaceReason(e.target.value)}
          maxLength={255}
          disabled={isSubmitting}
          placeholder="e.g., Corrected GSTIN scan, buyer-signed GRN copy"
        />

        {progress !== null ? (
          <div className="space-y-1">
            <div className="flex justify-between text-xs font-semibold text-[#142B55]">
              <span>Uploading v{(document?.current_version_number ?? 1) + 1}…</span>
              <span className="tabular-nums">{progress}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-[#E3E8EF]">
              <div
                className="h-full rounded-full bg-[#2563EB] transition-all duration-150"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        ) : null}
      </form>
    </Modal>
  );
}
