import {
  ArrowUpRight,
  BookmarkCheck,
  CheckCircle2,
  Clock,
  FileCheck2,
  FileText,
  FolderKanban,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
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
  Skeleton,
  type TableColumn,
} from "@/components/ui";
import { AgentSourceCitations } from "@/features/agent/AgentSourceCitations";
import { useAuth } from "@/features/auth/AuthContext";
import { ReadinessInspectorTabs } from "@/features/readiness/ReadinessInspectorTabs";
import { ReadinessStatusBadge } from "@/features/readiness/ReadinessStatusBadge";
import {
  ApiRequestError,
  getReadinessOverview,
  getTransactionReadiness,
  recordReadinessAssessment,
} from "@/lib/api";
import { formatCurrency, formatDateTime } from "@/lib/formatters";
import type {
  ReadinessOverviewItem,
  ReadinessOverviewResponse,
  ReadinessStatus,
  TransactionReadinessResponse,
} from "@/types/api";

type ReadinessFilter = "all" | ReadinessStatus | "stale";

export function ReadinessPage() {
  const { transactionId: routeTxnId } = useParams<{ transactionId?: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { membershipRole } = useAuth();
  const canWrite = membershipRole === "owner" || membershipRole === "admin";

  const initialTxnId = routeTxnId ?? searchParams.get("transactionId") ?? "";

  const [overview, setOverview] = useState<ReadinessOverviewResponse | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  const [selectedTxnId, setSelectedTxnId] = useState<string>(initialTxnId);
  const [detail, setDetail] = useState<TransactionReadinessResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [recordingCheckpoint, setRecordingCheckpoint] = useState(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<ReadinessFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const searchId = useId();
  const selectTxnFieldId = useId();

  useEffect(() => {
    document.title = "Evidence Readiness | PRAMAAN";
  }, []);

  useEffect(() => {
    const paramId = routeTxnId ?? searchParams.get("transactionId");
    if (paramId) {
      setSelectedTxnId(paramId);
    }
  }, [routeTxnId, searchParams]);

  const loadOverview = useCallback(async () => {
    setOverviewLoading(true);
    try {
      const res = await getReadinessOverview();
      setOverview(res);
      setOverviewError(null);
      setSelectedTxnId((prev) => {
        if (prev && res.items.some((item) => item.transaction_id === prev)) {
          return prev;
        }
        return res.items[0]?.transaction_id ?? "";
      });
    } catch (err) {
      setOverviewError(
        err instanceof ApiRequestError
          ? err.message
          : "Unable to load portfolio evidence readiness.",
      );
    } finally {
      setOverviewLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const loadDetail = useCallback(async (txnId: string) => {
    if (!txnId) {
      setDetail(null);
      setDetailError(null);
      return;
    }
    setDetailLoading(true);
    setDetailError(null);
    try {
      const data = await getTransactionReadiness(txnId);
      setDetail(data);
    } catch (err) {
      setDetail(null);
      setDetailError(
        err instanceof ApiRequestError
          ? err.message
          : "Unable to evaluate transaction readiness.",
      );
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    if (selectedTxnId) {
      void loadDetail(selectedTxnId);
    }
  }, [selectedTxnId, loadDetail]);

  const handleSelectTransaction = (txnId: string) => {
    setActionNotice(null);
    setSelectedTxnId(txnId);
    navigate(`/readiness/${txnId}`, { replace: true });
  };

  const handleRecordCheckpoint = async () => {
    if (!selectedTxnId || recordingCheckpoint || !canWrite) return;
    setRecordingCheckpoint(true);
    setActionNotice(null);
    setDetailError(null);
    try {
      const updated = await recordReadinessAssessment(selectedTxnId);
      setDetail(updated);
      setActionNotice(
        `Recorded immutable readiness checkpoint (${updated.readiness_status.replaceAll("_", " ")}) at ${formatDateTime(updated.assessed_at)}.`,
      );
      await loadOverview();
    } catch (err) {
      setDetailError(
        err instanceof ApiRequestError
          ? err.message
          : "Unable to record readiness checkpoint.",
      );
    } finally {
      setRecordingCheckpoint(false);
    }
  };

  const filteredItems = useMemo(() => {
    const rows = overview?.items ?? [];
    const term = searchQuery.trim().toLowerCase();
    return rows.filter((item) => {
      if (statusFilter === "stale" && !item.verification_is_stale) return false;
      if (
        statusFilter !== "all" &&
        statusFilter !== "stale" &&
        item.readiness_status !== statusFilter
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

  const overviewColumns: TableColumn<ReadinessOverviewItem>[] = [
    {
      key: "transaction",
      header: "Case / Buyer",
      render: (row) => (
        <div className="space-y-0.5">
          <button
            type="button"
            onClick={() => handleSelectTransaction(row.transaction_id)}
            className={`font-mono text-xs font-bold hover:underline ${
              row.transaction_id === selectedTxnId ? "text-[#2563EB]" : "text-[#142B55]"
            }`}
          >
            {row.transaction_code}
          </button>
          <p className="max-w-[220px] truncate text-xs font-semibold text-[#17243A]">
            {row.transaction_title}
          </p>
          <p className="text-[11px] text-[#667085]">{row.buyer_name}</p>
        </div>
      ),
    },
    {
      key: "amount",
      header: "Claimed",
      align: "right",
      render: (row) => (
        <span className="font-bold text-[#17243A] tabular-nums">
          {formatCurrency(row.claimed_amount, row.currency)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Readiness",
      render: (row) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <ReadinessStatusBadge status={row.readiness_status} />
          {row.verification_is_stale ? (
            <Badge tone="amber" className="text-[10px]">
              Stale
            </Badge>
          ) : null}
        </div>
      ),
    },
    {
      key: "signals",
      header: "Issues Breakdown",
      render: (row) => (
        <div className="flex flex-wrap gap-2 text-[11px] text-[#667085] tabular-nums">
          <span>{row.documents_count} docs</span>
          <span>• {row.discrepancy_count} mismatch</span>
          <span>• {row.missing_evidence_count} missing</span>
          <span>• {row.uncertain_count} uncertain</span>
        </div>
      ),
    },
    {
      key: "action",
      header: "Inspect",
      align: "right",
      render: (row) => (
        <Button
          type="button"
          size="sm"
          variant={row.transaction_id === selectedTxnId ? "primary" : "secondary"}
          onClick={() => handleSelectTransaction(row.transaction_id)}
        >
          {row.transaction_id === selectedTxnId ? "Selected" : "Inspect"}
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-2xl border border-[#E3E8EF] bg-white p-5 sm:p-6 pramaan-evidence-grid shadow-[0_1px_3px_rgba(20,43,85,0.04)]">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="teal">Rule-Based Readiness</Badge>
              <Badge tone="navy">Human Review Required</Badge>
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-[-0.02em] text-[#17243A]">
              Evidence Readiness Workspace
            </h1>
            <p className="max-w-3xl text-xs sm:text-sm text-[#667085]">
              Structured readiness classification across Purchase Orders, Tax Invoices, Delivery Challans,
              Goods Receipt Notes, extraction confidence, and verification freshness.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                void loadOverview();
                if (selectedTxnId) void loadDetail(selectedTxnId);
              }}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Refresh Readiness</span>
            </Button>
          </div>
        </div>
      </div>

      {/* Portfolio KPI Summary */}
      {overviewLoading && !overview ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Skeleton className="h-24 rounded-2xl" />
          <Skeleton className="h-24 rounded-2xl" />
          <Skeleton className="h-24 rounded-2xl" />
          <Skeleton className="h-24 rounded-2xl" />
        </div>
      ) : overviewError ? (
        <AlertBanner
          tone="error"
          title="Unable to load portfolio readiness"
          description={overviewError}
          action={
            <Button type="button" size="sm" variant="secondary" onClick={() => void loadOverview()}>
              Retry
            </Button>
          }
        />
      ) : overview ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
          <Card>
            <CardContent className="space-y-1">
              <p className="text-xs font-bold uppercase tracking-wider text-[#667085]">
                Active Cases
              </p>
              <p className="text-2xl font-extrabold text-[#142B55] tabular-nums">
                {overview.total_transactions}
              </p>
              <p className="text-xs text-[#667085]">Evaluated live</p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="space-y-1">
              <p className="text-xs font-bold uppercase tracking-wider text-[#0F6E67]">
                Ready for Review
              </p>
              <p className="text-2xl font-extrabold text-[#0F6E67] tabular-nums">
                {overview.ready_for_review_count}
              </p>
              <p className="text-xs text-[#667085]">Complete &amp; verified</p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="space-y-1">
              <p className="text-xs font-bold uppercase tracking-wider text-[#B45309]">
                Action Required
              </p>
              <p className="text-2xl font-extrabold text-[#B45309] tabular-nums">
                {overview.action_required_count}
              </p>
              <p className="text-xs text-[#667085]">Discrepancy, stale, or uncertain</p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="space-y-1">
              <p className="text-xs font-bold uppercase tracking-wider text-[#475569]">
                Insufficient Info
              </p>
              <p className="text-2xl font-extrabold text-[#17243A] tabular-nums">
                {overview.insufficient_information_count}
              </p>
              <p className="text-xs text-[#667085]">Missing docs or verification</p>
            </CardContent>
          </Card>

          <Card className="sm:col-span-2 xl:col-span-1">
            <CardContent className="space-y-1">
              <p className="text-xs font-bold uppercase tracking-wider text-[#B91C1C]">
                Stale Verification
              </p>
              <p className="text-2xl font-extrabold text-[#B91C1C] tabular-nums">
                {overview.stale_count}
              </p>
              <p className="text-xs text-[#667085]">Updated since last check</p>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {/* Empty Workspace State */}
      {overview && overview.items.length === 0 ? (
        <Card>
          <CardContent className="py-10">
            <EmptyState
              icon={FolderKanban}
              title="No active transactions to assess"
              description="Create your first payment claim transaction and upload supporting trade documents to compute evidence readiness."
              action={
                <Link to="/transactions/new">
                  <Button type="button" size="sm">
                    Create Transaction
                  </Button>
                </Link>
              }
            />
          </CardContent>
        </Card>
      ) : null}

      {/* Portfolio Queue Table & Case Selector */}
      {overview && overview.items.length > 0 ? (
        <Card>
          <CardHeader className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <CardTitle>Transaction Readiness Queue</CardTitle>
              <CardDescription>
                Filter cases by readiness classification or select a transaction below to inspect
                document completeness, discrepancies, and historical checkpoints.
              </CardDescription>
            </div>

            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
              <div className="relative">
                <label htmlFor={searchId} className="visually-hidden">
                  Search readiness transactions
                </label>
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#667085]"
                  aria-hidden="true"
                />
                <input
                  id={searchId}
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search case, buyer..."
                  className="h-9 w-full rounded-lg border border-[#CBD5E1] bg-white pl-8.5 pr-3 text-xs font-medium text-[#17243A] sm:w-56"
                />
              </div>

              <div className="flex items-center gap-2 min-w-0">
                <label htmlFor={selectTxnFieldId} className="visually-hidden">
                  Select active transaction for readiness inspection
                </label>
                <select
                  id={selectTxnFieldId}
                  value={selectedTxnId}
                  onChange={(e) => handleSelectTransaction(e.target.value)}
                  className="h-9 w-full max-w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-xs font-semibold text-[#17243A] sm:w-auto sm:max-w-xs"
                >
                  {overview.items.map((item) => (
                    <option key={item.transaction_id} value={item.transaction_id}>
                      {item.transaction_code} — {item.buyer_name} ({item.readiness_status})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter readiness status">
              {(
                [
                  { id: "all", label: "All Cases" },
                  { id: "READY_FOR_REVIEW", label: "Ready for Review" },
                  { id: "ACTION_REQUIRED", label: "Action Required" },
                  { id: "INSUFFICIENT_INFORMATION", label: "Insufficient Info" },
                  { id: "stale", label: "Stale Only" },
                ] as const
              ).map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setStatusFilter(chip.id)}
                  className={`rounded-full border px-3 py-1 text-xs font-bold transition-colors ${
                    statusFilter === chip.id
                      ? "border-[#142B55] bg-[#142B55] text-white"
                      : "border-[#E3E8EF] bg-[#F8FAFC] text-[#475569] hover:border-[#CBD5E1]"
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>

            <div className="hidden md:block">
              <DataTable
                caption="Workspace transaction evidence readiness overview"
                columns={overviewColumns}
                rows={filteredItems}
                rowKey={(row) => row.transaction_id}
                emptyState={
                  <EmptyState
                    icon={Search}
                    title="No matching transactions"
                    description="Adjust your search term or status filter to inspect other workspace cases."
                  />
                }
              />
            </div>

            <div className="space-y-3 md:hidden">
              {filteredItems.length === 0 ? (
                <EmptyState
                  icon={Search}
                  title="No matching transactions"
                  description="Adjust your search term or status filter to inspect other workspace cases."
                />
              ) : (
                filteredItems.map((row) => (
                  <div
                    key={row.transaction_id}
                    className="rounded-xl border border-[#E3E8EF] bg-[#F8FAFC] p-3.5 space-y-2 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono font-bold text-[#142B55]">
                          {row.transaction_code}
                        </span>
                        <p className="font-semibold text-[#17243A]">{row.transaction_title}</p>
                        <p className="text-[#667085]">{row.buyer_name}</p>
                      </div>
                      <ReadinessStatusBadge status={row.readiness_status} />
                    </div>
                    <div className="flex items-center justify-between text-[#667085] tabular-nums">
                      <span className="font-bold text-[#17243A]">
                        {formatCurrency(row.claimed_amount, row.currency)}
                      </span>
                      <span>
                        {row.documents_count} docs • {row.discrepancy_count} mismatch •{" "}
                        {row.missing_evidence_count} missing
                      </span>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant={row.transaction_id === selectedTxnId ? "primary" : "secondary"}
                      className="w-full"
                      onClick={() => handleSelectTransaction(row.transaction_id)}
                    >
                      {row.transaction_id === selectedTxnId ? "Selected" : "Inspect Readiness"}
                    </Button>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* Live Notice & Selected Transaction Detail */}
      <div aria-live="polite">
        {actionNotice ? <AlertBanner tone="success" title={actionNotice} /> : null}
      </div>

      {detailLoading ? (
        <div className="space-y-4">
          <Skeleton className="h-36 rounded-2xl" />
          <Skeleton className="h-52 rounded-2xl" />
        </div>
      ) : detailError ? (
        <AlertBanner
          tone="error"
          title="Readiness evaluation unavailable"
          description={detailError}
          action={
            selectedTxnId ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => void loadDetail(selectedTxnId)}
              >
                Retry
              </Button>
            ) : undefined
          }
        />
      ) : detail ? (
        <div className="space-y-6">
          {/* Selected Transaction Status Banner */}
          <Card>
            <CardContent className="space-y-4 pt-5">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div className="space-y-2 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-lg border border-[#E3E8EF] bg-[#F5F7FA] px-2.5 py-1 font-mono text-xs font-bold text-[#142B55]">
                      {detail.transaction_code}
                    </span>
                    <ReadinessStatusBadge status={detail.readiness_status} />
                    <Badge
                      tone={
                        detail.verification_freshness.is_stale
                          ? "amber"
                          : detail.verification_freshness.has_verification_run
                            ? "teal"
                            : "neutral"
                      }
                    >
                      <Clock className="h-3 w-3" aria-hidden="true" />
                      <span>{detail.verification_freshness.freshness_label}</span>
                    </Badge>
                  </div>

                  <h2 className="text-lg sm:text-xl font-extrabold text-[#17243A]">
                    {detail.headline}
                  </h2>
                  <p className="text-xs sm:text-sm leading-relaxed text-[#475569]">
                    {detail.explanation}
                  </p>
                  <p className="text-[11px] text-[#667085]">
                    Buyer: <span className="font-semibold text-[#17243A]">{detail.buyer_name}</span> •
                    Assessed live: {formatDateTime(detail.assessed_at)}
                    {detail.verification_freshness.verification_completed_at
                      ? ` • Latest Verification: ${formatDateTime(detail.verification_freshness.verification_completed_at)}`
                      : ""}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {canWrite && detail.transaction_status !== "archived" ? (
                    <Button
                      type="button"
                      size="sm"
                      disabled={recordingCheckpoint}
                      onClick={() => void handleRecordCheckpoint()}
                    >
                      <BookmarkCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {recordingCheckpoint
                          ? "Recording…"
                          : "Record Readiness Checkpoint"}
                      </span>
                    </Button>
                  ) : null}
                  <Link
                    to={`/evidence-intelligence/${detail.transaction_id}`}
                    className="inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-bold text-[#142B55] hover:border-[#2563EB] hover:text-[#2563EB]"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-[#168C83]" aria-hidden="true" />
                    <span>Ask Evidence Agent</span>
                  </Link>
                  <Link
                    to={`/transactions/${detail.transaction_id}`}
                    className="inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-bold text-[#142B55] hover:border-[#2563EB] hover:text-[#2563EB]"
                  >
                    <span>Open Transaction</span>
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </div>
              </div>

              {detail.verification_freshness.is_stale ? (
                <AlertBanner
                  tone="warning"
                  title="Verification results are stale"
                  description={detail.verification_freshness.freshness_reason}
                  action={
                    <Link to={`/transactions/${detail.transaction_id}`}>
                      <Button type="button" size="sm" variant="secondary">
                        Re-run Verification
                      </Button>
                    </Link>
                  }
                />
              ) : null}

              <div className="rounded-xl border border-[#E3E8EF] bg-[#F8FAFC] px-3.5 py-2.5 text-[11px] font-medium text-[#475569]">
                <span className="font-bold text-[#142B55]">Compliance Notice: </span>
                {detail.non_approval_disclaimer}
              </div>
            </CardContent>
          </Card>

          {/* Document Completeness & Reconciliation Grid */}
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Readiness Gates */}
            <Card className="lg:col-span-5">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <ShieldCheck className="h-4 w-4 text-[#142B55]" aria-hidden="true" />
                  <span>Readiness Audit Gates</span>
                </CardTitle>
                <CardDescription>
                  Transparent rules determining the current classification.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2.5">
                  {detail.rule_checks.map((gate) => (
                    <li
                      key={gate.rule_id}
                      className="rounded-xl border border-[#E3E8EF] bg-[#F8FAFC] p-3"
                    >
                      <div className="flex items-start gap-2.5">
                        {gate.passed ? (
                          <CheckCircle2
                            className="mt-0.5 h-4 w-4 shrink-0 text-[#168C83]"
                            aria-hidden="true"
                          />
                        ) : gate.severity === "action" ? (
                          <XCircle
                            className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]"
                            aria-hidden="true"
                          />
                        ) : (
                          <Clock
                            className="mt-0.5 h-4 w-4 shrink-0 text-[#667085]"
                            aria-hidden="true"
                          />
                        )}
                        <div className="space-y-0.5 min-w-0">
                          <p className="text-xs font-bold text-[#17243A]">{gate.label}</p>
                          <p className="text-[11px] leading-relaxed text-[#667085]">
                            {gate.detail}
                          </p>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>

            {/* Completeness + Quantity & Financial Reconciliation */}
            <div className="space-y-6 lg:col-span-7">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <FileText className="h-4 w-4 text-[#142B55]" aria-hidden="true" />
                    <span>Document Completeness Overview</span>
                  </CardTitle>
                  <CardDescription>
                    Upload and extraction readiness across required and supporting categories.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {detail.document_completeness.map((cat) => (
                      <div
                        key={cat.category}
                        className="rounded-xl border border-[#E3E8EF] bg-white p-3.5 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-[#17243A]">{cat.label}</span>
                          <Badge
                            tone={
                              cat.status === "complete"
                                ? "teal"
                                : cat.status === "failed"
                                  ? "red"
                                  : cat.status === "missing"
                                    ? "amber"
                                    : "neutral"
                            }
                            className="text-[10px] capitalize"
                          >
                            {cat.status === "optional_empty" ? "Optional" : cat.status}
                          </Badge>
                        </div>
                        <p className="text-[11px] text-[#667085] tabular-nums">
                          {cat.uploaded_count} uploaded • {cat.completed_extraction_count} extracted
                          {cat.failed_extraction_count > 0
                            ? ` • ${cat.failed_extraction_count} failed`
                            : ""}
                        </p>
                        {cat.primary_review_url ? (
                          <Link
                            to={cat.primary_review_url}
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-[#2563EB] hover:underline"
                          >
                            <span>Inspect {cat.document_titles[0] ?? cat.label}</span>
                            <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                          </Link>
                        ) : (
                          <Link
                            to={`/transactions/${detail.transaction_id}`}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#667085] hover:text-[#142B55]"
                          >
                            <span>Upload in Transaction Vault</span>
                            <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                          </Link>
                        )}
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <FileCheck2 className="h-4 w-4 text-[#142B55]" aria-hidden="true" />
                    <span>Quantity &amp; Financial Reconciliation</span>
                  </CardTitle>
                  <CardDescription>
                    Missing figures remain marked &ldquo;Not Documented&rdquo; rather than zero.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {[
                      { label: "PO Ordered", value: detail.quantity_reconciliation.ordered_total },
                      { label: "Tax Invoiced", value: detail.quantity_reconciliation.invoiced_total },
                      {
                        label: "DC Dispatched",
                        value: detail.quantity_reconciliation.delivered_total,
                      },
                      {
                        label: "GRN Received",
                        value: detail.quantity_reconciliation.received_total,
                      },
                    ].map((metric) => (
                      <div
                        key={metric.label}
                        className="rounded-xl border border-[#E3E8EF] bg-[#F8FAFC] p-3"
                      >
                        <p className="text-[11px] font-bold uppercase tracking-wider text-[#667085]">
                          {metric.label}
                        </p>
                        <p className="mt-1 text-base font-extrabold text-[#142B55] tabular-nums">
                          {metric.value ?? "Not Documented"}
                        </p>
                      </div>
                    ))}
                  </div>

                  <div className="grid gap-3 rounded-xl border border-[#E3E8EF] bg-white p-3.5 text-xs sm:grid-cols-3">
                    <div>
                      <p className="font-bold text-[#667085]">Claimed Amount</p>
                      <p className="mt-0.5 font-extrabold text-[#17243A] tabular-nums">
                        {formatCurrency(
                          detail.financial_summary.claimed_amount,
                          detail.financial_summary.currency,
                        )}
                      </p>
                    </div>
                    <div>
                      <p className="font-bold text-[#667085]">PO Document Total</p>
                      <p className="mt-0.5 font-extrabold text-[#17243A] tabular-nums">
                        {detail.financial_summary.po_documented_total
                          ? formatCurrency(
                              detail.financial_summary.po_documented_total,
                              detail.financial_summary.currency,
                            )
                          : "Not Documented"}
                      </p>
                    </div>
                    <div>
                      <p className="font-bold text-[#667085]">Invoice Document Total</p>
                      <p className="mt-0.5 font-extrabold text-[#17243A] tabular-nums">
                        {detail.financial_summary.invoice_documented_total
                          ? formatCurrency(
                              detail.financial_summary.invoice_documented_total,
                              detail.financial_summary.currency,
                            )
                          : "Not Documented"}
                      </p>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>

          {/* Supporting Evidence vs Outstanding Issues */}
          <div className="grid gap-6 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Supporting Evidence Observed</CardTitle>
              </CardHeader>
              <CardContent>
                {detail.supporting_evidence.length === 0 ? (
                  <p className="text-xs text-[#667085]">
                    No verified supporting evidence observed yet.
                  </p>
                ) : (
                  <ul className="space-y-2 text-xs text-[#17243A]">
                    {detail.supporting_evidence.map((line, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <CheckCircle2
                          className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#168C83]"
                          aria-hidden="true"
                        />
                        <span>{line}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Outstanding Issues Breakdown</CardTitle>
              </CardHeader>
              <CardContent>
                {detail.outstanding_issues.length === 0 ? (
                  <p className="text-xs text-[#0F6E67] font-semibold">
                    Zero outstanding discrepancies, uncertain extractions, or missing evidence items.
                  </p>
                ) : (
                  <ul className="space-y-2 text-xs text-[#17243A]">
                    {detail.outstanding_issues.map((line, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <ShieldAlert
                          className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B45309]"
                          aria-hidden="true"
                        />
                        <span>{line}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Triaged Actions, Discrepancies, Missing Evidence, Uncertain Fields, & History */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Detailed Readiness Inspector &amp; Audit History
              </CardTitle>
              <CardDescription>
                Inspect discrepancies separately from missing evidence and uncertain extractions, and
                review recorded checkpoints over time.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <ReadinessInspectorTabs detail={detail} />

              {detail.source_references.length > 0 ? (
                <div className="border-t border-[#E3E8EF] pt-4">
                  <p className="mb-2 text-xs font-bold uppercase tracking-wider text-[#667085]">
                    Relevant Source Document References
                  </p>
                  <AgentSourceCitations citations={detail.source_references} />
                </div>
              ) : null}
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
