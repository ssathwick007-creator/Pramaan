import {
  Archive,
  ArrowLeft,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Edit3,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Modal,
  ProductIcon,
  Skeleton,
  type ProductIconName,
} from "@/components/ui";
import { useAuth } from "@/features/auth/AuthContext";
import { TransactionDocumentsPanel } from "@/features/documents/TransactionDocumentsPanel";
import { TransactionStatusBadge } from "@/features/transactions/TransactionStatusBadge";
import { TransactionVerificationPanel } from "@/features/verification/TransactionVerificationPanel";
import { ApiRequestError, archiveTransaction, getTransaction } from "@/lib/api";
import { formatCurrency, formatDate, formatDateTime } from "@/lib/formatters";
import type { TransactionDetailResponse } from "@/types/api";

interface DetailLocationState {
  notice?: string;
}

const CONNECTED_EVIDENCE_MODULES: Array<{
  key: string;
  title: string;
  desc: string;
  cta: string;
  to: (id: string) => string;
  iconName: ProductIconName;
}> = [
  {
    key: "agent",
    title: "Evidence Intelligence Agent",
    desc: "Ask document-grounded questions about missing evidence, quantity gaps, and corrective actions.",
    cta: "Open Intelligence Agent",
    to: (id: string) => `/evidence-intelligence/${id}`,
    iconName: "intelligence",
  },
  {
    key: "readiness",
    title: "Evidence Readiness Engine",
    desc: "Inspect rule-based readiness classification, 6-gate audit, and checkpoint history.",
    cta: "Open Evidence Readiness",
    to: (id: string) => `/readiness/${id}`,
    iconName: "readiness",
  },
  {
    key: "reports",
    title: "Evidence Readiness Dossier",
    desc: "Compile and download verifiable PDF and JSON dossiers with SHA-256 checksums.",
    cta: "Open Dossier & Export",
    to: (id: string) => `/reports/${id}`,
    iconName: "reports",
  },
];

export function TransactionDetailPage() {
  const { transactionId } = useParams<{ transactionId: string }>();
  const { membershipRole } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const state = location.state as DetailLocationState | null;

  const [txn, setTxn] = useState<TransactionDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(state?.notice ?? null);
  const [archiveModalOpen, setArchiveModalOpen] = useState(false);
  const [isArchiving, setIsArchiving] = useState(false);
  const [archiveError, setArchiveError] = useState<string | null>(null);

  const loadDetail = useCallback(async () => {
    if (!transactionId) return;
    setLoading(true);
    try {
      const data = await getTransaction(transactionId);
      setTxn(data);
      setError(null);
      document.title = `${data.transaction_code} | PRAMAAN`;
    } catch (err: unknown) {
      setError(err instanceof ApiRequestError ? err.message : "Failed to load transaction.");
    } finally {
      setLoading(false);
    }
  }, [transactionId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const canWrite = membershipRole === "owner" || membershipRole === "admin";

  const handleArchive = async () => {
    if (!txn || isArchiving) return;
    setIsArchiving(true);
    setArchiveError(null);
    try {
      const updated = await archiveTransaction(txn.id);
      setTxn(updated);
      setNotice(`Transaction ${updated.transaction_code} has been archived.`);
      setArchiveModalOpen(false);
    } catch (err: unknown) {
      setArchiveError(
        err instanceof ApiRequestError ? err.message : "Unable to archive transaction.",
      );
    } finally {
      setIsArchiving(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-28 w-full rounded-2xl" />
        <div className="grid gap-4 sm:grid-cols-4">
          <Skeleton className="h-24 w-full rounded-2xl" />
          <Skeleton className="h-24 w-full rounded-2xl" />
          <Skeleton className="h-24 w-full rounded-2xl" />
          <Skeleton className="h-24 w-full rounded-2xl" />
        </div>
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    );
  }

  if (error || !txn) {
    return (
      <div className="space-y-4">
        <Link
          to="/transactions"
          className="inline-flex items-center gap-1.5 text-xs font-bold text-[#2563EB] hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Back to Transactions</span>
        </Link>
        <AlertBanner
          tone="error"
          title="Transaction unavailable"
          description={error ?? "The requested transaction could not be found."}
          action={
            <Button variant="secondary" size="sm" onClick={() => void loadDetail()}>
              Retry
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="rounded-2xl border border-[#E3E8EF] bg-white p-5 sm:p-6 pramaan-evidence-grid shadow-[0_1px_3px_rgba(20,43,85,0.04)]">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-2.5 min-w-0">
            <Link
              to="/transactions"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#2563EB] hover:underline"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Transactions</span>
            </Link>

            <div className="flex flex-wrap items-center gap-2.5">
              <span className="rounded-lg border border-[#E3E8EF] bg-[#F5F7FA] px-2.5 py-1 font-mono text-xs font-bold text-[#142B55]">
                {txn.transaction_code}
              </span>
              <TransactionStatusBadge status={txn.status} />
            </div>

            <h1 className="text-xl sm:text-2xl font-extrabold tracking-[-0.02em] text-[#17243A]">
              {txn.title}
            </h1>
            <p className="text-xs sm:text-sm text-[#667085]">
              Created {formatDateTime(txn.created_at)} • Last updated {formatDateTime(txn.updated_at)}
              {txn.archived_at ? ` • Archived ${formatDateTime(txn.archived_at)}` : ""}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Button
              variant="secondary"
              size="md"
              onClick={() => navigate(`/evidence-intelligence/${txn.id}`)}
            >
              <ProductIcon name="intelligence" className="h-4 w-4" />
              <span>Ask Intelligence Agent</span>
            </Button>
            <Button
              variant="secondary"
              size="md"
              onClick={() => navigate(`/readiness/${txn.id}`)}
            >
              <CheckCircle2 className="h-4 w-4 text-[#168C83]" aria-hidden="true" />
              <span>Evidence Readiness</span>
            </Button>
            <Button
              variant="secondary"
              size="md"
              onClick={() => navigate(`/reports/${txn.id}`)}
            >
              <ProductIcon name="reports" className="h-4 w-4" />
              <span>Evidence Report</span>
            </Button>
            {canWrite && txn.status !== "archived" ? (
              <>
                <Button
                  variant="secondary"
                  size="md"
                  onClick={() => navigate(`/transactions/${txn.id}/edit`)}
                >
                  <Edit3 className="h-4 w-4" aria-hidden="true" />
                  <span>Edit Transaction</span>
                </Button>
                <Button
                  variant="ghost"
                  size="md"
                  className="border border-[#FECACA] text-[#B91C1C] hover:bg-[#FEF2F2]"
                  onClick={() => {
                    setArchiveError(null);
                    setArchiveModalOpen(true);
                  }}
                >
                  <Archive className="h-4 w-4" aria-hidden="true" />
                  <span>Archive</span>
                </Button>
              </>
            ) : null}
          </div>
        </div>
      </div>

      {notice ? <AlertBanner tone="success" title={notice} /> : null}

      {/* Financial & Schedule Overview Strip */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardContent className="space-y-1.5">
            <p className="text-xs font-bold uppercase tracking-wider text-[#667085]">
              Claimed Amount
            </p>
            <p className="text-2xl font-extrabold text-[#142B55] tabular-nums">
              {formatCurrency(txn.claimed_amount, txn.currency)}
            </p>
            <p className="text-xs text-[#667085]">Currency: {txn.currency}</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-1.5">
            <p className="text-xs font-bold uppercase tracking-wider text-[#667085]">
              Invoice Reference
            </p>
            <p className="text-lg font-extrabold text-[#17243A] font-mono">{txn.invoice_number}</p>
            <p className="text-xs text-[#667085]">Dated {formatDate(txn.invoice_date)}</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-1.5">
            <p className="text-xs font-bold uppercase tracking-wider text-[#667085]">
              Purchase Order
            </p>
            <p className="text-lg font-extrabold text-[#17243A] font-mono">{txn.po_number}</p>
            <p className="text-xs text-[#667085]">
              {txn.po_date ? `Dated ${formatDate(txn.po_date)}` : "PO date not specified"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-1.5">
            <p className="text-xs font-bold uppercase tracking-wider text-[#667085]">
              Payment Due Date
            </p>
            <p className="text-lg font-extrabold text-[#17243A] tabular-nums">
              {formatDate(txn.payment_due_date)}
            </p>
            <p className="text-xs text-[#667085]">{txn.payment_terms ?? "Terms not specified"}</p>
          </CardContent>
        </Card>
      </div>

      {/* Main Details + Activity Timeline */}
      <div className="grid gap-6 lg:grid-cols-[1.25fr_1fr]">
        <div className="space-y-6">
          {/* Buyer & Supplier Parties */}
          <Card>
            <CardHeader>
              <CardTitle>Buyer &amp; Supplier Identity</CardTitle>
              <CardDescription>Counterparty and MSME supplier details for this claim</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-6 sm:grid-cols-2">
              <div className="space-y-2.5">
                <p className="text-xs font-bold uppercase tracking-wider text-[#667085]">
                  Buyer (Counterparty)
                </p>
                <p className="text-sm font-bold text-[#17243A]">{txn.buyer_name}</p>
                <dl className="space-y-1.5 text-xs">
                  <div className="flex justify-between gap-2">
                    <dt className="text-[#667085]">GSTIN</dt>
                    <dd className="font-mono font-semibold text-[#17243A]">
                      {txn.buyer_gstin ?? "Not provided"}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-[#667085]">Contact</dt>
                    <dd className="text-right font-medium text-[#17243A]">
                      {txn.buyer_contact ?? "Not provided"}
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="space-y-2.5 border-t border-[#E3E8EF] pt-4 sm:border-t-0 sm:border-l sm:pl-6 sm:pt-0">
                <p className="text-xs font-bold uppercase tracking-wider text-[#667085]">
                  Supplier (Your Business)
                </p>
                <p className="flex items-center gap-1.5 text-sm font-bold text-[#17243A]">
                  <Building2 className="h-4 w-4 text-[#168C83]" aria-hidden="true" />
                  <span>{txn.supplier_name}</span>
                </p>
                <dl className="space-y-1.5 text-xs">
                  <div className="flex justify-between gap-2">
                    <dt className="text-[#667085]">GSTIN</dt>
                    <dd className="font-mono font-semibold text-[#17243A]">
                      {txn.supplier_gstin ?? "Not added in profile"}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-[#667085]">Case Owner</dt>
                    <dd className="font-medium text-[#17243A]">
                      {txn.created_by_name ?? "Workspace User"}
                    </dd>
                  </div>
                </dl>
              </div>
            </CardContent>
          </Card>

          {/* Commercial & Notes */}
          <Card>
            <CardHeader>
              <CardTitle>Commercial Terms &amp; Notes</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <dl className="grid gap-3 text-xs sm:grid-cols-2">
                <div className="rounded-xl border border-[#E3E8EF] bg-[#F5F7FA]/60 p-3.5">
                  <dt className="font-bold uppercase tracking-wider text-[#667085]">
                    Payment Terms
                  </dt>
                  <dd className="mt-1 text-sm font-semibold text-[#17243A]">
                    {txn.payment_terms ?? "Not specified"}
                  </dd>
                </div>
                <div className="rounded-xl border border-[#E3E8EF] bg-[#F5F7FA]/60 p-3.5">
                  <dt className="font-bold uppercase tracking-wider text-[#667085]">
                    Record Timestamps
                  </dt>
                  <dd className="mt-1 flex items-center gap-1.5 text-xs font-medium text-[#17243A] tabular-nums">
                    <Calendar className="h-3.5 w-3.5 text-[#667085]" aria-hidden="true" />
                    <span>Updated {formatDateTime(txn.updated_at)}</span>
                  </dd>
                </div>
              </dl>

              <div className="rounded-xl border border-[#E3E8EF] bg-[#F5F7FA]/40 p-4">
                <p className="text-xs font-bold uppercase tracking-wider text-[#667085]">
                  Description / Notes
                </p>
                <p className="mt-1.5 whitespace-pre-wrap text-sm text-[#17243A]">
                  {txn.notes ?? "No notes recorded for this transaction."}
                </p>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Activity Timeline */}
        <Card className="h-fit">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Clock className="h-4.5 w-4.5 text-[#142B55]" aria-hidden="true" />
              Activity Timeline
            </CardTitle>
            <CardDescription>Immutable audit log of case updates</CardDescription>
          </CardHeader>
          <CardContent>
            {txn.activities.length === 0 ? (
              <p className="text-sm text-[#667085]">No activity recorded yet.</p>
            ) : (
              <ol className="space-y-4">
                {txn.activities.map((item) => (
                  <li
                    key={item.id}
                    className="relative rounded-xl border border-[#E3E8EF] bg-[#F5F7FA]/50 p-3.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Badge
                        tone={
                          item.action === "created"
                            ? "teal"
                            : item.action === "archived"
                              ? "amber"
                              : "blue"
                        }
                      >
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        <span className="capitalize">{item.action.replace("_", " ")}</span>
                      </Badge>
                      <span className="text-[11px] font-medium text-[#667085] tabular-nums">
                        {formatDateTime(item.created_at)}
                      </span>
                    </div>
                    <p className="mt-2 text-xs font-semibold text-[#17243A]">{item.summary}</p>
                    <p className="mt-1 text-[11px] text-[#667085]">By {item.actor_name_snapshot}</p>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Transaction-Specific Document Workspace */}
      <TransactionDocumentsPanel
        transaction={txn}
        canWrite={canWrite}
        onDocumentsChanged={() => {
          void loadDetail();
        }}
      />

      {/* Cross-Document Verification & 3-Way Matching */}
      <TransactionVerificationPanel
        transaction={txn}
        canWrite={canWrite}
        refreshSignal={txn.updated_at}
        onVerified={() => {
          void loadDetail();
        }}
      />

      {/* Connected Evidence, Readiness & Reporting Modules */}
      <Card>
        <CardHeader className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle>Intelligence, Readiness &amp; Dossier Workspace</CardTitle>
            <CardDescription>
              Direct case links to Evidence Intelligence, Readiness Audit, and Report Export
            </CardDescription>
          </div>
          <Badge tone="teal">Connected</Badge>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3.5 sm:grid-cols-3">
            {CONNECTED_EVIDENCE_MODULES.map(({ key, title, desc, cta, to, iconName }) => (
              <div
                key={key}
                className="flex flex-col justify-between gap-3 rounded-xl border border-[#E3E8EF] bg-[#F8FAFC] p-4"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex h-9 w-9 items-center justify-center rounded-[10px] border border-[#2563EB]/15 bg-[#2563EB]/8 text-[#142B4D]">
                      <ProductIcon name={iconName} className="h-[22px] w-[22px]" />
                    </div>
                    <Badge tone="teal">Active</Badge>
                  </div>
                  <h3 className="text-sm font-bold text-[#17243A]">{title}</h3>
                  <p className="text-xs leading-relaxed text-[#667085]">{desc}</p>
                </div>
                <Link
                  to={to(txn.id)}
                  className="inline-flex h-8.5 items-center justify-center rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-bold text-[#142B55] hover:border-[#2563EB] hover:text-[#2563EB]"
                >
                  {cta}
                </Link>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Archive Confirmation Modal */}
      <Modal
        open={archiveModalOpen}
        onClose={() => !isArchiving && setArchiveModalOpen(false)}
        title={`Archive ${txn.transaction_code}?`}
        description="Archived transactions remain preserved in your workspace history for auditability, and can no longer be edited."
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setArchiveModalOpen(false)}
              disabled={isArchiving}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => void handleArchive()}
              disabled={isArchiving}
            >
              {isArchiving ? "Archiving…" : "Confirm Archive"}
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-sm text-[#17243A]">
          {archiveError ? <AlertBanner tone="error" title={archiveError} /> : null}
          <p>
            You are about to archive <span className="font-bold">{txn.title}</span> (Invoice{" "}
            <span className="font-mono font-semibold">{txn.invoice_number}</span>,{" "}
            <span className="font-semibold tabular-nums">
              {formatCurrency(txn.claimed_amount, txn.currency)}
            </span>
            ).
          </p>
        </div>
      </Modal>
    </div>
  );
}
