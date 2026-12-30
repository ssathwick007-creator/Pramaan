import {
  AlertTriangle,
  Archive,
  ArrowRight,
  CheckCircle2,
  Clock,
  Eye,
  FileText,
  FileWarning,
  FolderKanban,
  History,
  Plus,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { useMemo } from "react";
import { Link, useNavigate } from "react-router-dom";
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
  Skeleton,
  type BadgeTone,
} from "@/components/ui";
import { formatCurrency, formatDateTime } from "@/lib/formatters";
import type { ReadinessOverviewItem, TransactionSummary } from "@/types/api";

export interface RecentTransactionsCardProps {
  title: string;
  transactions: TransactionSummary[];
  readinessItems: ReadinessOverviewItem[];
  loading: boolean;
  error: string | null;
  canWrite: boolean;
  onRetry?: () => void;
}

interface VerificationDisplayMeta {
  label: string;
  tone: BadgeTone;
  Icon: LucideIcon;
}

/**
 * Derive a deterministic verification status from persisted backend verification,
 * readiness staleness, and document completeness signals without inventing fake states.
 */
export function resolveRecentVerificationStatus(
  txn: TransactionSummary,
  readinessItem: ReadinessOverviewItem | undefined,
): VerificationDisplayMeta {
  const docsCount = txn.evidence_docs_present ?? readinessItem?.documents_count ?? 0;
  const rawVerStatus = txn.verification_status?.toLowerCase() ?? null;
  const isStale = Boolean(
    readinessItem?.has_verification_run && readinessItem.verification_is_stale,
  );

  if (isStale) {
    return { label: "Stale Verification", tone: "violet", Icon: History };
  }

  if (rawVerStatus === "verified") {
    return { label: "Verified", tone: "teal", Icon: CheckCircle2 };
  }

  if (rawVerStatus === "mismatch_detected") {
    return { label: "Attention Required", tone: "red", Icon: XCircle };
  }

  if (rawVerStatus === "attention_required") {
    return { label: "Attention Required", tone: "amber", Icon: AlertTriangle };
  }

  if (rawVerStatus === "incomplete" || rawVerStatus === "incomplete_evidence") {
    return { label: "Needs Documents", tone: "amber", Icon: FileWarning };
  }

  if (txn.status === "archived") {
    return { label: "Archived", tone: "neutral", Icon: Archive };
  }

  const missingCoreDocs = readinessItem
    ? readinessItem.missing_evidence_count > 0
    : docsCount < 4;

  if (docsCount === 0 || missingCoreDocs) {
    return { label: "Needs Documents", tone: "amber", Icon: FileWarning };
  }

  return { label: "Pending Verification", tone: "blue", Icon: Clock };
}

function resolveEffectiveUpdatedAt(
  txn: TransactionSummary,
  readinessItem: ReadinessOverviewItem | undefined,
): string {
  const txnMs = Date.parse(txn.updated_at);
  const checkpointMs = readinessItem?.latest_recorded_at
    ? Date.parse(readinessItem.latest_recorded_at)
    : Number.NaN;

  if (
    Number.isFinite(checkpointMs) &&
    (!Number.isFinite(txnMs) || checkpointMs > txnMs) &&
    readinessItem?.latest_recorded_at
  ) {
    return readinessItem.latest_recorded_at;
  }
  return txn.updated_at;
}

function getDocumentBadgeTone(docsCount: number): BadgeTone {
  if (docsCount >= 4) return "teal";
  if (docsCount > 0) return "blue";
  return "neutral";
}

export function RecentTransactionsCard({
  title,
  transactions,
  readinessItems,
  loading,
  error,
  canWrite,
  onRetry,
}: RecentTransactionsCardProps) {
  const navigate = useNavigate();

  const rows = useMemo(() => {
    const readinessByTxnId = new Map<string, ReadinessOverviewItem>();
    for (const item of readinessItems) {
      readinessByTxnId.set(item.transaction_id, item);
    }

    return transactions
      .map((txn) => {
        const readinessItem = readinessByTxnId.get(txn.id);
        const docsCount = txn.evidence_docs_present ?? readinessItem?.documents_count ?? 0;
        const effectiveUpdatedAt = resolveEffectiveUpdatedAt(txn, readinessItem);
        const updatedMs = Date.parse(effectiveUpdatedAt);
        return {
          txn,
          docsCount,
          effectiveUpdatedAt,
          updatedMs: Number.isFinite(updatedMs) ? updatedMs : 0,
          verification: resolveRecentVerificationStatus(txn, readinessItem),
        };
      })
      .sort((a, b) => b.updatedMs - a.updatedMs)
      .slice(0, 5);
  }, [transactions, readinessItems]);

  return (
    <Card>
      <CardHeader className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <CardTitle>{title}</CardTitle>
            {!loading && rows.length > 0 ? (
              <Badge tone="neutral">Latest {rows.length}</Badge>
            ) : null}
          </div>
          <CardDescription>
            Most recently updated supplier payment claims, document coverage, and verification state
          </CardDescription>
        </div>
        <Link
          to="/transactions"
          className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[#E2EAF3] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#2563EB] shadow-2xs transition-colors hover:border-[#60A5FA]/60 hover:bg-[#EDF5FC]"
        >
          <span>View All Transactions</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </CardHeader>

      <CardContent>
        {loading ? (
          <div className="space-y-3" aria-busy="true">
            <Skeleton className="h-10 w-full rounded-xl" />
            <Skeleton className="h-12 w-full rounded-xl" />
            <Skeleton className="h-12 w-full rounded-xl" />
            <Skeleton className="h-12 w-full rounded-xl" />
          </div>
        ) : error ? (
          <AlertBanner
            tone="error"
            title="Could not load recent transactions"
            description={error}
            action={
              onRetry ? (
                <Button variant="secondary" size="sm" onClick={onRetry}>
                  Retry
                </Button>
              ) : undefined
            }
          />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={FolderKanban}
            compact
            title="No transaction cases recorded yet"
            description="Create your first payment claim case with PO, invoice, and buyer details to start building traceable evidence."
            action={
              canWrite ? (
                <Link
                  to="/transactions/new"
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[#2563EB] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Create Transaction</span>
                </Link>
              ) : undefined
            }
          />
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-label="Recent payment claim transactions"
            className="pramaan-table-region overflow-x-auto rounded-xl border border-[#E2EAF3] bg-white"
          >
            <table className="pramaan-responsive-table w-full border-collapse text-left text-sm">
              <caption className="visually-hidden">Recent payment claim transactions</caption>
              <thead className="sticky top-0 z-10 bg-[#EDF5FC] text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                <tr>
                  <th scope="col" className="border-b border-[#E2EAF3] px-4 py-3 whitespace-nowrap">
                    Transaction ID
                  </th>
                  <th scope="col" className="border-b border-[#E2EAF3] px-4 py-3 whitespace-nowrap">
                    Buyer
                  </th>
                  <th
                    scope="col"
                    className="border-b border-[#E2EAF3] px-4 py-3 text-right whitespace-nowrap"
                  >
                    Transaction Amount
                  </th>
                  <th scope="col" className="border-b border-[#E2EAF3] px-4 py-3 whitespace-nowrap">
                    Documents
                  </th>
                  <th scope="col" className="border-b border-[#E2EAF3] px-4 py-3 whitespace-nowrap">
                    Verification Status
                  </th>
                  <th scope="col" className="border-b border-[#E2EAF3] px-4 py-3 whitespace-nowrap">
                    Last Updated
                  </th>
                  <th
                    scope="col"
                    className="border-b border-[#E2EAF3] px-4 py-3 text-right whitespace-nowrap"
                  >
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2EAF3] bg-white">
                {rows.map(({ txn, docsCount, effectiveUpdatedAt, verification }) => {
                  const VerIcon = verification.Icon;
                  return (
                    <tr
                      key={txn.id}
                      onClick={(event) => {
                        const target = event.target as HTMLElement | null;
                        if (target?.closest("a, button")) return;
                        navigate(`/transactions/${txn.id}`);
                      }}
                      className="group cursor-pointer transition-colors duration-150 hover:bg-[#F5F9FE]"
                    >
                      <td data-label="Transaction ID" className="px-4 py-3.5 whitespace-nowrap">
                        <Link
                          to={`/transactions/${txn.id}`}
                          className="inline-flex items-center font-mono text-xs font-bold text-[#2563EB] hover:text-[#1D4ED8] hover:underline whitespace-nowrap"
                        >
                          {txn.transaction_code}
                        </Link>
                      </td>

                      <td data-label="Buyer" className="px-4 py-3.5 max-w-[240px]">
                        <span
                          title={txn.buyer_name}
                          className="block truncate text-xs sm:text-[13px] font-semibold text-[#172B4D]"
                        >
                          {txn.buyer_name}
                        </span>
                      </td>

                      <td
                        data-label="Transaction Amount"
                        className="px-4 py-3.5 text-right whitespace-nowrap"
                      >
                        <span className="text-xs sm:text-[13px] font-bold text-[#172B4D] tabular-nums">
                          {formatCurrency(txn.claimed_amount, txn.currency)}
                        </span>
                      </td>

                      <td data-label="Documents" className="px-4 py-3.5 whitespace-nowrap">
                        <Badge tone={getDocumentBadgeTone(docsCount)}>
                          <FileText className="h-3 w-3" aria-hidden="true" />
                          <span className="tabular-nums">
                            {docsCount} {docsCount === 1 ? "doc" : "docs"}
                          </span>
                        </Badge>
                      </td>

                      <td
                        data-label="Verification Status"
                        className="px-4 py-3.5 whitespace-nowrap"
                      >
                        <Badge tone={verification.tone}>
                          <VerIcon className="h-3 w-3" aria-hidden="true" />
                          <span>{verification.label}</span>
                        </Badge>
                      </td>

                      <td data-label="Last Updated" className="px-4 py-3.5 whitespace-nowrap">
                        <span className="text-xs text-[#64748B] tabular-nums">
                          {formatDateTime(effectiveUpdatedAt)}
                        </span>
                      </td>

                      <td data-label="Action" className="px-4 py-3.5 text-right whitespace-nowrap">
                        <Link
                          to={`/transactions/${txn.id}`}
                          aria-label={`View transaction ${txn.transaction_code}`}
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E2EAF3] bg-white px-2.5 text-xs font-semibold text-[#172B4D] shadow-2xs transition-colors group-hover:border-[#60A5FA]/60 hover:bg-[#EDF5FC] hover:text-[#2563EB]"
                        >
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>View</span>
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
