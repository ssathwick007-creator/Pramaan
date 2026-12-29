import { Archive, Edit3, Eye, FolderKanban, Plus, Search, X } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  CardContent,
  DataTable,
  EmptyState,
  Modal,
  ProductIcon,
  Skeleton,
  type TableColumn,
} from "@/components/ui";
import { useAuth } from "@/features/auth/AuthContext";
import { TransactionStatusBadge } from "@/features/transactions/TransactionStatusBadge";
import { ApiRequestError, archiveTransaction, listTransactions } from "@/lib/api";
import { formatCurrency, formatDate, formatDateTime } from "@/lib/formatters";
import type {
  SortOrder,
  TransactionListResponse,
  TransactionSortBy,
  TransactionStatus,
  TransactionSummary,
} from "@/types/api";

export function TransactionsPage() {
  const { membershipRole } = useAuth();
  const navigate = useNavigate();

  const [data, setData] = useState<TransactionListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Query state
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<TransactionStatus | "all">("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [sortBy, setSortBy] = useState<TransactionSortBy>("created_at");
  const [sortOrder, setSortOrder] = useState<SortOrder>("desc");

  // Archive modal state
  const [archiveTarget, setArchiveTarget] = useState<TransactionSummary | null>(null);
  const [isArchiving, setIsArchiving] = useState(false);
  const [archiveError, setArchiveError] = useState<string | null>(null);

  const canWrite = membershipRole === "owner" || membershipRole === "admin";

  const fetchList = useCallback(async () => {
    setLoading(true);
    try {
      const response = await listTransactions({
        page,
        page_size: 10,
        search: appliedSearch || undefined,
        status: statusFilter === "all" ? undefined : statusFilter,
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
        sort_by: sortBy,
        sort_order: sortOrder,
      });
      setData(response);
      setError(null);
    } catch (err: unknown) {
      setError(
        err instanceof ApiRequestError ? err.message : "Failed to load transactions.",
      );
    } finally {
      setLoading(false);
    }
  }, [page, appliedSearch, statusFilter, dateFrom, dateTo, sortBy, sortOrder]);

  useEffect(() => {
    void fetchList();
  }, [fetchList]);

  const handleSearchSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setPage(1);
    setAppliedSearch(searchInput.trim());
  };

  const hasActiveFilters =
    Boolean(appliedSearch) || statusFilter !== "all" || Boolean(dateFrom) || Boolean(dateTo);

  const clearFilters = () => {
    setSearchInput("");
    setAppliedSearch("");
    setStatusFilter("all");
    setDateFrom("");
    setDateTo("");
    setSortBy("created_at");
    setSortOrder("desc");
    setPage(1);
  };

  const confirmArchive = async () => {
    if (!archiveTarget || isArchiving) return;
    setIsArchiving(true);
    setArchiveError(null);
    try {
      const updated = await archiveTransaction(archiveTarget.id);
      setArchiveTarget(null);
      setNotice(`Archived transaction ${updated.transaction_code}.`);
      await fetchList();
    } catch (err: unknown) {
      setArchiveError(
        err instanceof ApiRequestError ? err.message : "Unable to archive transaction.",
      );
    } finally {
      setIsArchiving(false);
    }
  };

  const columns: TableColumn<TransactionSummary>[] = [
    {
      key: "transaction_code",
      header: "Transaction ID",
      render: (row) => (
        <div className="min-w-40">
          <Link
            to={`/transactions/${row.id}`}
            className="font-mono text-xs font-bold text-[#142B55] hover:text-[#2563EB] hover:underline"
          >
            {row.transaction_code}
          </Link>
          <p className="mt-0.5 truncate max-w-56 text-xs font-semibold text-[#17243A]">
            {row.title}
          </p>
        </div>
      ),
    },
    {
      key: "buyer_name",
      header: "Buyer",
      render: (row) => (
        <span className="block max-w-44 truncate text-xs font-medium text-[#17243A]">
          {row.buyer_name}
        </span>
      ),
    },
    {
      key: "po_number",
      header: "PO Number",
      render: (row) => (
        <span className="font-mono text-xs font-medium text-[#17243A] whitespace-nowrap">
          {row.po_number}
        </span>
      ),
    },
    {
      key: "invoice_number",
      header: "Invoice Number",
      render: (row) => (
        <span className="font-mono text-xs font-medium text-[#17243A] whitespace-nowrap">
          {row.invoice_number}
        </span>
      ),
    },
    {
      key: "claimed_amount",
      header: "Claimed Amount",
      align: "right",
      render: (row) => (
        <span className="font-bold text-[#17243A] tabular-nums whitespace-nowrap">
          {formatCurrency(row.claimed_amount, row.currency)}
        </span>
      ),
    },
    {
      key: "payment_due_date",
      header: "Payment Due Date",
      render: (row) => (
        <span className="text-xs text-[#667085] tabular-nums whitespace-nowrap">
          {formatDate(row.payment_due_date)}
        </span>
      ),
    },
    {
      key: "evidence_completeness",
      header: "Evidence",
      render: (row) => {
        const count = row.evidence_docs_present ?? 0;
        const ver = row.verification_status;
        return (
          <div className="flex flex-wrap items-center gap-1.5 whitespace-nowrap">
            <Badge tone={count >= 4 ? "teal" : count > 0 ? "blue" : "neutral"}>
              {count}/4 docs
            </Badge>
            {ver ? (
              <Badge
                tone={
                  ver === "verified"
                    ? "success"
                    : ver === "mismatch_detected"
                      ? "error"
                      : ver === "attention_required"
                        ? "warning"
                        : "violet"
                }
              >
                {ver === "verified"
                  ? "Verified"
                  : ver === "mismatch_detected"
                    ? "Mismatch"
                    : ver === "attention_required"
                      ? "Attention"
                      : "Incomplete"}
              </Badge>
            ) : null}
          </div>
        );
      },
    },
    {
      key: "status",
      header: "Status",
      render: (row) => <TransactionStatusBadge status={row.status} />,
    },
    {
      key: "updated_at",
      header: "Last Updated",
      render: (row) => (
        <span className="text-xs text-[#667085] tabular-nums whitespace-nowrap">
          {formatDateTime(row.updated_at)}
        </span>
      ),
    },
    {
      key: "actions",
      header: "Actions",
      align: "right",
      render: (row) => (
        <div className="inline-flex items-center justify-end gap-1">
          <Link
            to={`/transactions/${row.id}`}
            aria-label={`View ${row.transaction_code}`}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#E3E8EF] bg-white px-2.5 text-xs font-semibold text-[#17243A] hover:bg-[#F5F7FA]"
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            <span>View</span>
          </Link>
          {canWrite && row.status !== "archived" ? (
            <>
              <Link
                to={`/transactions/${row.id}/edit`}
                aria-label={`Edit ${row.transaction_code}`}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E3E8EF] bg-white text-[#142B55] hover:bg-[#F5F7FA]"
              >
                <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
              <button
                type="button"
                aria-label={`Archive ${row.transaction_code}`}
                onClick={() => {
                  setArchiveError(null);
                  setArchiveTarget(row);
                }}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#FECACA] bg-white text-[#B91C1C] hover:bg-[#FEF2F2] cursor-pointer"
              >
                <Archive className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </>
          ) : null}
        </div>
      ),
    },
  ];

  const counts = data?.status_counts ?? { all: 0, draft: 0, active: 0, archived: 0 };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-[#E3E8EF] bg-white p-5 sm:p-6 pramaan-evidence-grid shadow-[0_1px_3px_rgba(20,43,85,0.04)]">
        <div className="flex items-start gap-3.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#2563EB]/20 bg-[#2563EB]/10 text-[#2563EB]">
            <ProductIcon name="transactions" className="h-[22px] w-[22px]" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-[-0.02em] text-[#17243A]">
              Transactions
            </h1>
            <p className="mt-1 text-sm text-[#667085] max-w-2xl">
              Manage supplier payment claim cases, Purchase Orders, Tax Invoices, and settlement
              timelines for your business workspace.
            </p>
          </div>
        </div>

        {canWrite ? (
          <Button variant="primary" size="md" onClick={() => navigate("/transactions/new")}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Create Transaction</span>
          </Button>
        ) : null}
      </div>

      {notice ? <AlertBanner tone="success" title={notice} /> : null}

      {/* Status Tabs */}
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter by status">
        {(
          [
            { key: "all", label: "All", count: counts.all },
            { key: "active", label: "Active", count: counts.active },
            { key: "draft", label: "Draft", count: counts.draft },
            { key: "archived", label: "Archived", count: counts.archived },
          ] as const
        ).map((tab) => {
          const active = statusFilter === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                setStatusFilter(tab.key);
                setPage(1);
              }}
              className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition-colors cursor-pointer ${
                active
                  ? "border-[#142B55] bg-[#142B55] text-white"
                  : "border-[#E3E8EF] bg-white text-[#17243A] hover:bg-[#F5F7FA]"
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`rounded-md px-1.5 py-0.5 text-[11px] tabular-nums ${
                  active ? "bg-white/20 text-white" : "bg-[#F5F7FA] text-[#667085]"
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Filters & Table Card */}
      <Card>
        <CardContent className="space-y-5">
          {/* Search & Filters Bar */}
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <search className="flex-1">
              <form onSubmit={handleSearchSubmit} className="flex flex-wrap gap-2">
                <div className="relative flex-1 min-w-0 sm:min-w-56">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#667085]"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    aria-label="Search transactions"
                    placeholder="Search title, buyer, PO #, invoice #, or ID…"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    className="min-h-10 w-full rounded-xl border border-[#E3E8EF] bg-[#F8FAFC] pl-9 pr-3 text-sm text-[#17243A] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:bg-white"
                  />
                </div>
                <Button type="submit" variant="secondary" size="sm" className="min-h-10 px-4">
                  Search
                </Button>
              </form>
            </search>

            <div className="flex flex-wrap items-end gap-2.5">
              <label className="flex flex-col gap-1 text-[11px] font-bold uppercase tracking-wider text-[#667085]">
                <span>Invoice From</span>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => {
                    setDateFrom(e.target.value);
                    setPage(1);
                  }}
                  className="min-h-10 rounded-xl border border-[#E3E8EF] bg-[#F8FAFC] px-2.5 text-xs font-medium text-[#17243A]"
                />
              </label>

              <label className="flex flex-col gap-1 text-[11px] font-bold uppercase tracking-wider text-[#667085]">
                <span>Invoice To</span>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => {
                    setDateTo(e.target.value);
                    setPage(1);
                  }}
                  className="min-h-10 rounded-xl border border-[#E3E8EF] bg-[#F8FAFC] px-2.5 text-xs font-medium text-[#17243A]"
                />
              </label>

              <label className="flex flex-col gap-1 text-[11px] font-bold uppercase tracking-wider text-[#667085]">
                <span>Sort By</span>
                <select
                  value={`${sortBy}:${sortOrder}`}
                  onChange={(e) => {
                    const [col, ord] = e.target.value.split(":") as [TransactionSortBy, SortOrder];
                    setSortBy(col);
                    setSortOrder(ord);
                    setPage(1);
                  }}
                  className="min-h-10 rounded-xl border border-[#E3E8EF] bg-[#F8FAFC] px-2.5 text-xs font-semibold text-[#17243A]"
                >
                  <option value="created_at:desc">Newest Created</option>
                  <option value="created_at:asc">Oldest Created</option>
                  <option value="claimed_amount:desc">Highest Amount</option>
                  <option value="claimed_amount:asc">Lowest Amount</option>
                  <option value="payment_due_date:asc">Earliest Due Date</option>
                  <option value="payment_due_date:desc">Latest Due Date</option>
                </select>
              </label>

              {hasActiveFilters ? (
                <Button variant="ghost" size="sm" onClick={clearFilters} className="min-h-10">
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reset</span>
                </Button>
              ) : null}
            </div>
          </div>

          {/* Content States */}
          {loading ? (
            <div className="space-y-3" aria-busy="true">
              <Skeleton className="h-11 w-full rounded-xl" />
              <Skeleton className="h-14 w-full rounded-xl" />
              <Skeleton className="h-14 w-full rounded-xl" />
              <Skeleton className="h-14 w-full rounded-xl" />
            </div>
          ) : error ? (
            <AlertBanner
              tone="error"
              title="Unable to load transactions"
              description={error}
              action={
                <Button variant="secondary" size="sm" onClick={() => void fetchList()}>
                  Retry
                </Button>
              }
            />
          ) : (
            <>
              <DataTable
                caption="Business payment claim transactions"
                columns={columns}
                rows={data?.items ?? []}
                rowKey={(row) => row.id}
                emptyState={
                  hasActiveFilters ? (
                    <EmptyState
                      icon={Search}
                      title="No transactions match your filters"
                      description="Try adjusting your search keywords, status tab, or invoice date range."
                      action={
                        <Button variant="secondary" size="sm" onClick={clearFilters}>
                          Clear Filters
                        </Button>
                      }
                    />
                  ) : (
                    <EmptyState
                      icon={FolderKanban}
                      title="No transactions recorded yet"
                      description="Create your first payment claim transaction with Purchase Order and Invoice details to establish an auditable evidence case."
                      action={
                        canWrite ? (
                          <Button
                            variant="primary"
                            size="md"
                            onClick={() => navigate("/transactions/new")}
                          >
                            <Plus className="h-4 w-4" aria-hidden="true" />
                            <span>Create First Transaction</span>
                          </Button>
                        ) : undefined
                      }
                    />
                  )
                }
              />

              {/* Pagination */}
              {data && data.total > 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E3E8EF] pt-4">
                  <p className="text-xs font-medium text-[#667085] tabular-nums">
                    Showing page <span className="font-bold text-[#17243A]">{data.page}</span> of{" "}
                    <span className="font-bold text-[#17243A]">{data.total_pages}</span> (
                    {data.total} {data.total === 1 ? "transaction" : "transactions"})
                  </p>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={data.page <= 1}
                      onClick={() => setPage((prev) => Math.max(1, prev - 1))}
                    >
                      Previous
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={data.page >= data.total_pages}
                      onClick={() => setPage((prev) => prev + 1)}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              ) : null}
            </>
          )}
        </CardContent>
      </Card>

      {/* Archive Confirmation Modal */}
      <Modal
        open={Boolean(archiveTarget)}
        onClose={() => !isArchiving && setArchiveTarget(null)}
        title={archiveTarget ? `Archive ${archiveTarget.transaction_code}?` : "Archive Transaction"}
        description="Archived records remain preserved for auditability and cannot be edited."
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setArchiveTarget(null)}
              disabled={isArchiving}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => void confirmArchive()}
              disabled={isArchiving}
            >
              {isArchiving ? "Archiving…" : "Confirm Archive"}
            </Button>
          </>
        }
      >
        {archiveTarget ? (
          <div className="space-y-3 text-sm text-[#17243A]">
            {archiveError ? <AlertBanner tone="error" title={archiveError} /> : null}
            <p>
              Archive <span className="font-bold">{archiveTarget.title}</span> for{" "}
              <span className="font-semibold">{archiveTarget.buyer_name}</span> (
              <span className="font-bold tabular-nums">
                {formatCurrency(archiveTarget.claimed_amount, archiveTarget.currency)}
              </span>
              )?
            </p>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
