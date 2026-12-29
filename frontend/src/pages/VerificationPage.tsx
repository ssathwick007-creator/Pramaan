import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  DataTable,
  EmptyState,
  ProductIcon,
  Skeleton,
  type TableColumn,
} from "@/components/ui";
import { useAuth } from "@/features/auth/AuthContext";
import { VerificationOverallBadge } from "@/features/verification/VerificationStatusBadge";
import {
  ApiRequestError,
  getVerificationOverview,
  runTransactionVerification,
} from "@/lib/api";
import { formatCurrency, formatDateTime } from "@/lib/formatters";
import type {
  VerificationOverallStatus,
  VerificationOverviewItem,
  VerificationOverviewResponse,
} from "@/types/api";

type StatusFilter = "all" | "unverified" | VerificationOverallStatus;

export function VerificationPage() {
  const { membershipRole } = useAuth();
  const canWrite = membershipRole === "owner" || membershipRole === "admin";

  const [overview, setOverview] = useState<VerificationOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [runningTxnId, setRunningTxnId] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    document.title = "Cross-Document Verification | PRAMAAN";
  }, []);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getVerificationOverview();
      setOverview(res);
      setError(null);
    } catch (err) {
      setError(
        err instanceof ApiRequestError
          ? err.message
          : "Unable to load cross-document verification overview.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleRunVerify = async (item: VerificationOverviewItem) => {
    if (runningTxnId) return;
    setRunningTxnId(item.transaction_id);
    setError(null);
    setNotice(null);
    try {
      const result = await runTransactionVerification(item.transaction_id);
      setNotice(
        `Verified ${item.transaction_code}: ${result.passed_count} passed, ${result.failed_count} failed, ${result.warning_count} warnings.`,
      );
      await loadOverview();
    } catch (err) {
      setError(
        err instanceof ApiRequestError
          ? err.message
          : "Unable to verify selected transaction.",
      );
    } finally {
      setRunningTxnId(null);
    }
  };

  const filteredItems = useMemo(() => {
    const list = overview?.items ?? [];
    const term = searchQuery.trim().toLowerCase();
    return list.filter((item) => {
      if (statusFilter === "unverified" && item.latest_run !== null) return false;
      if (
        statusFilter !== "all" &&
        statusFilter !== "unverified" &&
        item.latest_run?.overall_status !== statusFilter
      ) {
        return false;
      }
      if (!term) return true;
      return (
        item.transaction_code.toLowerCase().includes(term) ||
        item.transaction_title.toLowerCase().includes(term) ||
        item.buyer_name.toLowerCase().includes(term)
      );
    });
  }, [overview, statusFilter, searchQuery]);

  const columns: TableColumn<VerificationOverviewItem>[] = [
    {
      key: "transaction",
      header: "Transaction",
      render: (row) => (
        <div className="space-y-0.5">
          <Link
            to={`/transactions/${row.transaction_id}`}
            className="font-mono text-xs font-bold text-[#142B55] hover:text-[#2563EB] hover:underline"
          >
            {row.transaction_code}
          </Link>
          <p className="truncate text-xs font-semibold text-[#17243A] max-w-[220px]">
            {row.transaction_title}
          </p>
          <p className="text-[11px] text-[#667085]">{row.buyer_name}</p>
        </div>
      ),
    },
    {
      key: "claim",
      header: "Claimed Amount",
      align: "right",
      render: (row) => (
        <span className="font-bold text-[#17243A] tabular-nums">
          {formatCurrency(row.claimed_amount, row.currency)}
        </span>
      ),
    },
    {
      key: "documents",
      header: "Evidence Readiness",
      render: (row) => (
        <div className="text-xs">
          <span className="font-semibold text-[#17243A] tabular-nums">
            {row.extracted_document_count} / {row.document_count} extracted
          </span>
        </div>
      ),
    },
    {
      key: "verification",
      header: "Verification Status",
      render: (row) =>
        row.latest_run ? (
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <VerificationOverallBadge status={row.latest_run.overall_status} />
              {row.latest_run.is_stale ? <Badge tone="amber">Stale</Badge> : null}
            </div>
            <p className="text-[11px] text-[#667085] tabular-nums">
              {row.latest_run.passed_count} pass &middot; {row.latest_run.failed_count} fail &middot;{" "}
              {row.latest_run.warning_count} warn &middot;{" "}
              {row.latest_run.missing_count + row.latest_run.uncertain_count} gap
            </p>
          </div>
        ) : (
          <Badge tone="neutral">Not Verified</Badge>
        ),
    },
    {
      key: "actions",
      header: "Actions",
      align: "right",
      render: (row) => (
        <div className="inline-flex items-center justify-end gap-1.5">
          {canWrite && row.transaction_status !== "archived" ? (
            <Button
              type="button"
              variant={row.latest_run ? "secondary" : "primary"}
              size="sm"
              disabled={runningTxnId !== null}
              onClick={() => void handleRunVerify(row)}
            >
              {row.latest_run ? (
                <RefreshCw
                  className={`h-3.5 w-3.5 ${runningTxnId === row.transaction_id ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
              ) : (
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>
                {runningTxnId === row.transaction_id
                  ? "Verifying…"
                  : row.latest_run
                    ? "Re-run"
                    : "Verify"}
              </span>
            </Button>
          ) : null}
          <Link
            to={`/transactions/${row.transaction_id}`}
            className="inline-flex h-8.5 items-center gap-1 rounded-lg border border-[#E3E8EF] bg-white px-2.5 text-xs font-semibold text-[#17243A] hover:bg-[#F5F7FA]"
          >
            <span>Workspace</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="rounded-2xl border border-[#E3E8EF] bg-white p-5 sm:p-6 pramaan-evidence-grid shadow-[0_1px_3px_rgba(20,43,85,0.04)]">
        <div className="flex items-start gap-3.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#168C83]/20 bg-[#168C83]/10 text-[#168C83]">
            <ProductIcon name="verification" className="h-[22px] w-[22px]" />
          </div>
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#142B55]/20 bg-[#142B55]/6 px-3 py-1 text-xs font-semibold text-[#142B55]">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Automated Verification Engine</span>
            </div>
            <h1 className="text-2xl font-extrabold tracking-[-0.02em] text-[#17243A]">
              Cross-Document Verification
            </h1>
            <p className="max-w-3xl text-sm text-[#667085]">
              Compare Purchase Orders, Tax Invoices, cumulative Delivery Challans, and Goods Receipt
              Notes with decimal arithmetic and exact document citations.
            </p>
          </div>
        </div>
      </div>

      {notice ? <AlertBanner tone="success" title={notice} /> : null}
      {error ? (
        <AlertBanner
          tone="error"
          title="Could not load verification queue"
          description={error}
          action={
            <Button variant="secondary" size="sm" onClick={() => void loadOverview()}>
              Retry
            </Button>
          }
        />
      ) : null}

      {/* Summary KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="space-y-1">
            <span className="text-xs font-bold uppercase tracking-wider text-[#667085]">
              Verified Cases
            </span>
            <div className="flex items-center gap-2 text-2xl font-extrabold text-[#0F6E67] tabular-nums">
              <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              <span>{loading ? "—" : (overview?.verified_count ?? 0)}</span>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-1">
            <span className="text-xs font-bold uppercase tracking-wider text-[#667085]">
              Attention Required
            </span>
            <div className="flex items-center gap-2 text-2xl font-extrabold text-[#B45309] tabular-nums">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
              <span>{loading ? "—" : (overview?.attention_count ?? 0)}</span>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-1">
            <span className="text-xs font-bold uppercase tracking-wider text-[#667085]">
              Mismatches Detected
            </span>
            <div className="flex items-center gap-2 text-2xl font-extrabold text-[#B91C1C] tabular-nums">
              <XCircle className="h-5 w-5" aria-hidden="true" />
              <span>{loading ? "—" : (overview?.mismatch_count ?? 0)}</span>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-1">
            <span className="text-xs font-bold uppercase tracking-wider text-[#667085]">
              Pending Verification
            </span>
            <div className="text-2xl font-extrabold text-[#17243A] tabular-nums">
              {loading ? "—" : (overview?.unverified_count ?? 0)}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Filter & Queue */}
      <Card>
        <CardHeader className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { key: "all", label: "All Cases" },
                { key: "mismatch_detected", label: "Mismatches" },
                { key: "attention_required", label: "Attention Required" },
                { key: "verified", label: "Verified" },
                { key: "unverified", label: "Not Verified" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  statusFilter === tab.key
                    ? "border-[#142B55] bg-[#142B55] text-white"
                    : "border-[#E3E8EF] bg-white text-[#475569] hover:bg-[#F5F7FA]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full lg:w-72">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#98A2B3]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search code, title, buyer…"
              aria-label="Search verification queue"
              className="h-9.5 w-full rounded-lg border border-[#E3E8EF] bg-white pr-3 pl-9 text-xs text-[#17243A] placeholder:text-[#98A2B3] focus:border-[#2563EB] focus:outline-none focus:ring-3 focus:ring-[#2563EB]/15"
            />
          </div>
        </CardHeader>

        <CardContent>
          {loading ? (
            <div className="space-y-3">
              <Skeleton className="h-12 rounded-xl" />
              <Skeleton className="h-12 rounded-xl" />
            </div>
          ) : filteredItems.length === 0 ? (
            <EmptyState
              icon={ShieldCheck}
              title="No matching transactions"
              description="Create a transaction and attach your Purchase Order, Tax Invoice, Delivery Challans, or GRN to run verification."
              action={
                <Link
                  to="/transactions"
                  className="inline-flex h-9 items-center justify-center rounded-lg bg-[#142B55] px-4 text-xs font-semibold text-white"
                >
                  Open Transactions
                </Link>
              }
            />
          ) : (
            <>
              <div className="hidden md:block">
                <DataTable
                  caption="Cross-document verification queue"
                  columns={columns}
                  rows={filteredItems}
                  rowKey={(row) => row.transaction_id}
                  emptyState={null}
                />
              </div>

              <div className="space-y-3 md:hidden">
                {filteredItems.map((row) => (
                  <div
                    key={row.transaction_id}
                    className="rounded-xl border border-[#E3E8EF] bg-[#F8FAFC] p-4 space-y-2.5 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <Link
                          to={`/transactions/${row.transaction_id}`}
                          className="font-mono font-bold text-[#142B55]"
                        >
                          {row.transaction_code}
                        </Link>
                        <p className="font-semibold text-[#17243A]">{row.transaction_title}</p>
                        <p className="text-[#667085]">{row.buyer_name}</p>
                      </div>
                      {row.latest_run ? (
                        <VerificationOverallBadge status={row.latest_run.overall_status} />
                      ) : (
                        <Badge tone="neutral">Not Verified</Badge>
                      )}
                    </div>
                    <div className="flex items-center justify-between text-[#667085] tabular-nums">
                      <span>{formatCurrency(row.claimed_amount, row.currency)}</span>
                      <span>
                        {row.extracted_document_count}/{row.document_count} extracted
                      </span>
                    </div>
                    {row.latest_run ? (
                      <p className="text-[11px] text-[#667085]">
                        Last run: {formatDateTime(row.latest_run.created_at)}
                      </p>
                    ) : null}
                    <div className="flex items-center gap-2 pt-1">
                      {canWrite && row.transaction_status !== "archived" ? (
                        <Button
                          type="button"
                          size="sm"
                          disabled={runningTxnId !== null}
                          onClick={() => void handleRunVerify(row)}
                        >
                          <span>
                            {runningTxnId === row.transaction_id
                              ? "Verifying…"
                              : row.latest_run
                                ? "Re-run"
                                : "Verify"}
                          </span>
                        </Button>
                      ) : null}
                      <Link
                        to={`/transactions/${row.transaction_id}`}
                        className="inline-flex h-8.5 items-center gap-1 rounded-lg border border-[#E3E8EF] bg-white px-3 text-xs font-semibold text-[#17243A]"
                      >
                        Workspace
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
