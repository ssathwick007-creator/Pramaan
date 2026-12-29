import { ArrowLeft, FolderKanban } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "@/features/auth/AuthContext";
import { TransactionForm } from "@/features/transactions/TransactionForm";
import { AlertBanner } from "@/components/ui";
import { ApiRequestError, createTransaction } from "@/lib/api";
import type { TransactionCreatePayload } from "@/types/api";

export function CreateTransactionPage() {
  const { membershipRole } = useAuth();
  const navigate = useNavigate();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  useEffect(() => {
    document.title = "Create Transaction | PRAMAAN";
  }, []);

  const canWrite = membershipRole === "owner" || membershipRole === "admin";

  const handleCreate = async (payload: TransactionCreatePayload) => {
    setIsSubmitting(true);
    setServerError(null);
    try {
      const created = await createTransaction(payload);
      navigate(`/transactions/${created.id}`, {
        replace: true,
        state: { notice: `Transaction ${created.transaction_code} created.` },
      });
    } catch (err: unknown) {
      setServerError(
        err instanceof ApiRequestError
          ? err.message
          : "Unable to create transaction. Please review your details.",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <Link
            to="/transactions"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#2563EB] hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to Transactions</span>
          </Link>
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#DBEAFE] bg-[#EDF5FC] text-[#2563EB]">
              <FolderKanban className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-[-0.02em] text-[#172B4D]">
                Create Payment Claim Transaction
              </h1>
              <p className="text-sm text-[#667085]">
                Record Purchase Order, Invoice, and Buyer details for your supplier claim case.
              </p>
            </div>
          </div>
        </div>
      </div>

      {!canWrite ? (
        <AlertBanner
          tone="warning"
          title="Read-only membership"
          description="Only business owners or admins can create new transactions."
        />
      ) : (
        <TransactionForm
          mode="create"
          isSubmitting={isSubmitting}
          serverError={serverError}
          onCancel={() => navigate("/transactions")}
          onSubmitCreate={handleCreate}
        />
      )}
    </div>
  );
}
