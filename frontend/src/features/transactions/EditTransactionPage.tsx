import { ArrowLeft, FolderKanban } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { AlertBanner, Card, CardContent, Skeleton } from "@/components/ui";
import { useAuth } from "@/features/auth/AuthContext";
import { TransactionForm } from "@/features/transactions/TransactionForm";
import { ApiRequestError, getTransaction, updateTransaction } from "@/lib/api";
import type { TransactionDetailResponse, TransactionUpdatePayload } from "@/types/api";

export function EditTransactionPage() {
  const { transactionId } = useParams<{ transactionId: string }>();
  const { membershipRole } = useAuth();
  const navigate = useNavigate();

  const [txn, setTxn] = useState<TransactionDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  useEffect(() => {
    document.title = "Edit Transaction | PRAMAAN";
  }, []);

  useEffect(() => {
    if (!transactionId) return;
    let active = true;
    setLoading(true);
    getTransaction(transactionId)
      .then((data) => {
        if (active) {
          setTxn(data);
          setLoadError(null);
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setLoadError(
            err instanceof ApiRequestError ? err.message : "Unable to load transaction.",
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [transactionId]);

  const canWrite = membershipRole === "owner" || membershipRole === "admin";

  const handleUpdate = async (payload: TransactionUpdatePayload) => {
    if (!transactionId) return;
    setIsSubmitting(true);
    setServerError(null);
    try {
      const updated = await updateTransaction(transactionId, payload);
      navigate(`/transactions/${updated.id}`, {
        replace: true,
        state: { notice: `Transaction ${updated.transaction_code} updated.` },
      });
    } catch (err: unknown) {
      setServerError(
        err instanceof ApiRequestError ? err.message : "Failed to save transaction updates.",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <Link
          to={transactionId ? `/transactions/${transactionId}` : "/transactions"}
          className="inline-flex items-center gap-1.5 text-xs font-bold text-[#2563EB] hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Back to Transaction Details</span>
        </Link>
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#DBEAFE] bg-[#EDF5FC] text-[#2563EB]">
            <FolderKanban className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-[-0.02em] text-[#172B4D]">
              {txn ? `Edit ${txn.transaction_code}` : "Edit Transaction"}
            </h1>
            <p className="text-sm text-[#64748B]">
              Update claim case details, buyer info, or payment terms. All changes are logged.
            </p>
          </div>
        </div>
      </div>

      {loading ? (
        <Card>
          <CardContent className="space-y-4">
            <Skeleton className="h-8 w-64" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </CardContent>
        </Card>
      ) : loadError ? (
        <AlertBanner tone="error" title="Could not load transaction" description={loadError} />
      ) : !txn ? null : !canWrite ? (
        <AlertBanner
          tone="warning"
          title="Read-only membership"
          description="Only business owners or admins can edit transactions."
        />
      ) : txn.status === "archived" ? (
        <AlertBanner
          tone="warning"
          title="Archived transaction is read-only"
          description="Archived transactions preserve historical evidence and cannot be modified."
        />
      ) : (
        <TransactionForm
          mode="edit"
          initialValues={{
            title: txn.title,
            transactionCode: txn.transaction_code,
            poNumber: txn.po_number,
            poDate: txn.po_date ?? "",
            invoiceNumber: txn.invoice_number,
            invoiceDate: txn.invoice_date,
            buyerName: txn.buyer_name,
            buyerGstin: txn.buyer_gstin ?? "",
            buyerContact: txn.buyer_contact ?? "",
            claimedAmount: txn.claimed_amount,
            currency: txn.currency,
            paymentDueDate: txn.payment_due_date ?? "",
            paymentTerms: txn.payment_terms ?? "",
            notes: txn.notes ?? "",
            status: txn.status === "draft" ? "draft" : "active",
          }}
          isSubmitting={isSubmitting}
          serverError={serverError}
          onCancel={() => navigate(`/transactions/${txn.id}`)}
          onSubmitEdit={handleUpdate}
        />
      )}
    </div>
  );
}
