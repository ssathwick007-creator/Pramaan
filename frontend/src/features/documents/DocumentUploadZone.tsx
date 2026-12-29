import { FileUp, Paperclip, UploadCloud, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type DragEvent, type FormEvent } from "react";
import { AlertBanner, Button, InputField } from "@/components/ui";
import {
  DOCUMENT_CATEGORIES,
  deriveTitleFromFilename,
  validateDocumentFileClient,
} from "@/features/documents/documentMeta";
import { ApiRequestError, uploadTransactionDocument } from "@/lib/api";
import { formatFileSize } from "@/lib/formatters";
import type { DocumentCategory, DocumentDetailResponse } from "@/types/api";

export interface TransactionSelectOption {
  id: string;
  transaction_code: string;
  title: string;
  buyer_name: string;
  status: string;
}

export interface DocumentUploadZoneProps {
  transactionId?: string;
  transactionOptions?: TransactionSelectOption[];
  defaultCategory?: DocumentCategory;
  maxFileSizeBytes?: number;
  disabledReason?: string | null;
  onUploaded: (doc: DocumentDetailResponse) => void;
  onCancel?: () => void;
}

const DEFAULT_MAX_BYTES = 10 * 1024 * 1024;

export function DocumentUploadZone({
  transactionId,
  transactionOptions,
  defaultCategory = "purchase_order",
  maxFileSizeBytes = DEFAULT_MAX_BYTES,
  disabledReason = null,
  onUploaded,
  onCancel,
}: DocumentUploadZoneProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const categorySelectId = useId();
  const txnSelectId = useId();
  const notesId = useId();

  const [selectedTransactionId, setSelectedTransactionId] = useState(
    transactionId ?? transactionOptions?.[0]?.id ?? "",
  );
  const [category, setCategory] = useState<DocumentCategory>(defaultCategory);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    if (transactionId) {
      setSelectedTransactionId(transactionId);
    } else if (!selectedTransactionId && transactionOptions && transactionOptions.length > 0) {
      setSelectedTransactionId(transactionOptions[0]?.id ?? "");
    }
  }, [transactionId, transactionOptions, selectedTransactionId]);

  useEffect(() => {
    setCategory(defaultCategory);
  }, [defaultCategory]);

  function handleFilePicked(file: File | null) {
    setSuccessMessage(null);
    if (!file) return;
    const validationError = validateDocumentFileClient(file, maxFileSizeBytes);
    if (validationError) {
      setErrorMessage(validationError);
      setSelectedFile(null);
      return;
    }
    setErrorMessage(null);
    setSelectedFile(file);
    if (!title.trim()) {
      setTitle(deriveTitleFromFilename(file.name));
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDragging(false);
    if (disabledReason || isSubmitting) return;
    const dropped = event.dataTransfer.files[0] ?? null;
    handleFilePicked(dropped);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabledReason || isSubmitting) return;

    const targetTxnId = transactionId ?? selectedTransactionId;
    if (!targetTxnId) {
      setErrorMessage("Select a transaction case before uploading an evidence document.");
      return;
    }
    if (!selectedFile) {
      setErrorMessage("Select a PDF, JPG, or PNG file to upload.");
      return;
    }

    const clientError = validateDocumentFileClient(selectedFile, maxFileSizeBytes);
    if (clientError) {
      setErrorMessage(clientError);
      return;
    }

    setIsSubmitting(true);
    setUploadProgress(0);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const created = await uploadTransactionDocument(
        targetTxnId,
        {
          file: selectedFile,
          category,
          title: title.trim() || undefined,
          notes: notes.trim() || undefined,
        },
        (pct) => setUploadProgress(pct),
      );
      setSelectedFile(null);
      setTitle("");
      setNotes("");
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      setSuccessMessage(`Uploaded '${created.title}' (v${created.current_version_number}) safely.`);
      onUploaded(created);
    } catch (err) {
      const message =
        err instanceof ApiRequestError
          ? err.message
          : "Unable to upload document right now. Please try again.";
      setErrorMessage(message);
    } finally {
      setIsSubmitting(false);
      setUploadProgress(null);
    }
  }

  if (disabledReason) {
    return <AlertBanner tone="info" title="Upload unavailable" description={disabledReason} />;
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {errorMessage ? <AlertBanner tone="error" title={errorMessage} /> : null}
      {successMessage ? <AlertBanner tone="success" title={successMessage} /> : null}

      <div className="grid gap-4 md:grid-cols-2">
        {!transactionId && transactionOptions ? (
          <div className="space-y-1.5">
            <label
              htmlFor={txnSelectId}
              className="block text-xs font-semibold uppercase tracking-wide text-[#17243A]"
            >
              Transaction Case <span className="text-[#DC2626]">*</span>
            </label>
            <select
              id={txnSelectId}
              value={selectedTransactionId}
              onChange={(e) => setSelectedTransactionId(e.target.value)}
              disabled={isSubmitting}
              className="h-10 w-full rounded-lg border border-[#E3E8EF] bg-white px-3 text-sm text-[#17243A] focus:border-[#2563EB] focus:outline-none focus:ring-3 focus:ring-[#2563EB]/15"
            >
              {transactionOptions.length === 0 ? (
                <option value="">No active transactions available</option>
              ) : (
                transactionOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.transaction_code} — {option.title} ({option.buyer_name})
                  </option>
                ))
              )}
            </select>
          </div>
        ) : null}

        <div className="space-y-1.5">
          <label
            htmlFor={categorySelectId}
            className="block text-xs font-semibold uppercase tracking-wide text-[#17243A]"
          >
            Evidence Category <span className="text-[#DC2626]">*</span>
          </label>
          <select
            id={categorySelectId}
            value={category}
            onChange={(e) => setCategory(e.target.value as DocumentCategory)}
            disabled={isSubmitting}
            className="h-10 w-full rounded-lg border border-[#E3E8EF] bg-white px-3 text-sm text-[#17243A] focus:border-[#2563EB] focus:outline-none focus:ring-3 focus:ring-[#2563EB]/15"
          >
            {DOCUMENT_CATEGORIES.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </div>

        <InputField
          label="Document Title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g., Signed Buyer PO #2026-884"
          maxLength={200}
          disabled={isSubmitting}
          hint="Optional — defaults to filename if left blank."
        />
      </div>

      {/* Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!isSubmitting) setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`relative rounded-xl border-2 border-dashed p-5 transition-colors ${
          isDragging
            ? "border-[#2563EB] bg-[#2563EB]/5"
            : selectedFile
              ? "border-[#168C83]/50 bg-[#168C83]/4"
              : "border-[#CBD5E1] bg-[#F8FAFC] hover:border-[#2563EB]/50"
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
          className="sr-only"
          disabled={isSubmitting}
          onChange={(e) => handleFilePicked(e.target.files?.[0] ?? null)}
        />

        {selectedFile ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#168C83]/12 text-[#0F6E67]">
                <Paperclip className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-[#17243A]">{selectedFile.name}</p>
                <p className="text-xs text-[#667085] tabular-nums">
                  {formatFileSize(selectedFile.size)} &middot;{" "}
                  {selectedFile.type || "Detected automatically"}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={isSubmitting}
                onClick={() => fileInputRef.current?.click()}
              >
                Change File
              </Button>
              <button
                type="button"
                aria-label="Clear selected file"
                disabled={isSubmitting}
                onClick={() => {
                  setSelectedFile(null);
                  if (fileInputRef.current) fileInputRef.current.value = "";
                }}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#667085] hover:bg-white hover:text-[#17243A] cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-[#E3E8EF] bg-white text-[#142B55] shadow-2xs">
              <UploadCloud className="h-5 w-5" aria-hidden="true" />
            </div>
            <p className="mt-2.5 text-sm font-semibold text-[#17243A]">
              Drag and drop a document here, or{" "}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="text-[#2563EB] underline underline-offset-2 hover:text-[#1D4ED8] cursor-pointer"
              >
                browse files
              </button>
            </p>
            <p className="mt-1 text-xs text-[#667085]">
              Accepted formats: PDF, JPG, PNG up to {formatFileSize(maxFileSizeBytes)}. Files are
              verified by signature before storage.
            </p>
          </div>
        )}
      </div>

      <div className="space-y-1.5">
        <label
          htmlFor={notesId}
          className="block text-xs font-semibold uppercase tracking-wide text-[#17243A]"
        >
          Evidence Notes <span className="font-normal text-[#667085]">(optional)</span>
        </label>
        <textarea
          id={notesId}
          rows={2}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          maxLength={2000}
          disabled={isSubmitting}
          placeholder="Add context such as partial batch number, signed stamp, or discrepancy notes..."
          className="w-full rounded-lg border border-[#E3E8EF] bg-white px-3 py-2 text-sm text-[#17243A] placeholder:text-[#98A2B3] focus:border-[#2563EB] focus:outline-none focus:ring-3 focus:ring-[#2563EB]/15"
        />
      </div>

      {uploadProgress !== null ? (
        <div className="space-y-1.5" aria-live="polite">
          <div className="flex items-center justify-between text-xs font-semibold text-[#142B55]">
            <span>Uploading and verifying file signature…</span>
            <span className="tabular-nums">{uploadProgress}%</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-[#E3E8EF]">
            <div
              className="h-full rounded-full bg-[#2563EB] transition-all duration-150"
              style={{ width: `${uploadProgress}%` }}
            />
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-end gap-2.5">
        {onCancel ? (
          <Button type="button" variant="secondary" size="sm" onClick={onCancel} disabled={isSubmitting}>
            Cancel
          </Button>
        ) : null}
        <Button type="submit" size="sm" disabled={isSubmitting || !selectedFile}>
          <FileUp className="h-4 w-4" aria-hidden="true" />
          <span>{isSubmitting ? "Uploading…" : "Upload Document"}</span>
        </Button>
      </div>
    </form>
  );
}
