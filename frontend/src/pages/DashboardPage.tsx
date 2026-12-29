import {
  ArrowRight,
  Building2,
  FolderKanban,
  Plus,
  RefreshCw,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import attentionItemsIcon from "@/assets/icons/attention-items.png";
import readyForReviewIcon from "@/assets/icons/ready-for-review.png";
import { useAppHealth } from "@/components/layout/AppShell";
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
  DistributionBarChart,
  EmptyState,
  KpiStatCard,
  ProductIcon,
  ProgressMetricBar,
  Skeleton,
  TransactionActivityBarChart,
  VerificationStatusPill,
  type ProductIconName,
  type TableColumn,
} from "@/components/ui";
import { useAuth } from "@/features/auth/AuthContext";
import { TransactionStatusBadge } from "@/features/transactions/TransactionStatusBadge";
import {
  getReadinessOverview,
  getTransactionDashboardAnalytics,
} from "@/lib/api";
import { formatCurrency, formatDateTime } from "@/lib/formatters";
import { useI18n } from "@/lib/i18n";
import type {
  AdminOverviewRange,
  ReadinessOverviewResponse,
  TransactionDashboardAnalyticsResponse,
  TransactionSummary,
} from "@/types/api";

const RECENT_COLUMNS: TableColumn<TransactionSummary>[] = [
  {
    key: "transaction_code",
    header: "Case Ref",
    render: (row) => (
      <Link
        to={`/transactions/${row.id}`}
        className="font-mono text-xs font-bold text-[#2563EB] hover:text-[#1D4ED8] hover:underline"
      >
        {row.transaction_code}
      </Link>
    ),
  },
  {
    key: "buyer_name",
    header: "Buyer",
    render: (row) => <span className="text-xs font-semibold text-[#172B4D]">{row.buyer_name}</span>,
  },
  {
    key: "claimed_amount",
    header: "Claim Value",
    align: "right",
    render: (row) => (
      <span className="font-bold text-[#172B4D] tabular-nums">
        {formatCurrency(row.claimed_amount, row.currency)}
      </span>
    ),
  },
  {
    key: "status",
    header: "Status",
    render: (row) => <TransactionStatusBadge status={row.status} />,
  },
  {
    key: "updated_at",
    header: "Updated",
    render: (row) => (
      <span className="text-xs text-[#64748B] tabular-nums">{formatDateTime(row.updated_at)}</span>
    ),
  },
];

export function DashboardPage() {
  const { t } = useI18n();
  const { user, business, membershipRole } = useAuth();
  const { healthError: connectionError, refreshHealth } = useAppHealth();

  const [analytics, setAnalytics] = useState<TransactionDashboardAnalyticsResponse | null>(null);
  const [analyticsRange, setAnalyticsRange] = useState<AdminOverviewRange>("30d");
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [readinessOverview, setReadinessOverview] = useState<ReadinessOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const loadDashboard = useCallback(async (background = false) => {
    if (background) setRefreshing(true);
    else setLoading(true);
    try {
      const [analyticsRes, readyRes] = await Promise.all([
        getTransactionDashboardAnalytics(analyticsRange),
        getReadinessOverview(),
      ]);
      setAnalytics(analyticsRes);
      setReadinessOverview(readyRes);
      setLoadError(null);
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : "Unable to load workspace overview.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [analyticsRange]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const handleRangeChange = async (nextRange: AdminOverviewRange) => {
    setAnalyticsRange(nextRange);
    setAnalyticsLoading(true);
    try {
      const res = await getTransactionDashboardAnalytics(nextRange);
      setAnalytics(res);
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : "Unable to update transaction overview.");
    } finally {
      setAnalyticsLoading(false);
    }
  };

  // Real profile completeness derived directly from persisted Business fields
  const profileChecks = [
    { label: "Business name", done: Boolean(business?.business_name) },
    { label: "Business type", done: Boolean(business?.business_type) },
    { label: "Industry sector", done: Boolean(business?.industry) },
    { label: "GSTIN", done: Boolean(business?.gstin) },
    { label: "Registered address", done: Boolean(business?.address) },
  ];
  const completedProfileFields = profileChecks.filter((item) => item.done).length;
  const missingProfileLabels = profileChecks.filter((item) => !item.done).map((item) => item.label);

  const canWrite = membershipRole === "owner" || membershipRole === "admin";
  const activeCount = analytics?.active_claims ?? 0;
  const totalCasesCount = analytics?.total_claims ?? 0;
  const draftCount = analytics?.draft_claims ?? 0;
  const verifiedClaims = analytics?.verified_claims ?? 0;
  const pendingClaims = analytics?.pending_claims ?? 0;
  const attentionClaims = analytics?.attention_claims ?? 0;
  const incompleteClaims = analytics?.incomplete_claims ?? 0;
  const docProc = analytics?.document_processing;

  const readinessItems = readinessOverview?.items ?? [];
  const totalMissingEvidence = readinessItems.reduce(
    (sum, item) => sum + item.missing_evidence_count,
    0,
  );
  const totalUncertainFields = readinessItems.reduce((sum, item) => sum + item.uncertain_count, 0);
  const totalDiscrepancies = readinessItems.reduce(
    (sum, item) => sum + item.discrepancy_count,
    0,
  );
  const currentVerificationCases = readinessItems.filter(
    (item) => item.has_verification_run && !item.verification_is_stale,
  ).length;
  const completeFourDocCases = readinessItems.filter((item) => item.documents_count >= 4).length;

  const attentionQueue = readinessItems
    .filter(
      (item) =>
        item.readiness_status !== "READY_FOR_REVIEW" || item.verification_is_stale,
    )
    .slice(0, 4);

  return (
    <div className="space-y-6">
      {/* Workspace Header & Identity */}
      <section
        aria-label="Workspace welcome and business identity"
        className="rounded-2xl border border-[#E2EAF3] bg-white p-5 sm:p-6 pramaan-evidence-grid shadow-[0_1px_3px_rgba(37,99,235,0.05)]"
      >
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="blue">MSME Supplier Workspace</Badge>
              {membershipRole ? (
                <Badge tone="teal">{membershipRole.toUpperCase()}</Badge>
              ) : null}
              {business?.gstin ? (
                <Badge tone="neutral">
                  <span className="font-mono text-[11px]">GSTIN {business.gstin}</span>
                </Badge>
              ) : null}
            </div>

            <div>
              <h1 className="text-xl sm:text-2xl font-bold tracking-[-0.02em] text-[#172B4D]">
                {t("dashboard.welcome")}, {user?.full_name ?? "Supplier"}
              </h1>
              <p className="mt-1 text-sm text-[#64748B]">
                <span className="font-semibold text-[#172B4D]">
                  {business?.business_name ?? "Your Business"}
                </span>
                {business?.business_type ? ` · ${business.business_type}` : ""}
                {business?.industry ? ` · ${business.industry}` : ""}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Button
              variant="secondary"
              size="sm"
              loading={refreshing}
              onClick={() => void loadDashboard(true)}
              aria-label="Refresh dashboard metrics"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("dashboard.refresh")}</span>
            </Button>
            <Link
              to="/settings"
              className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-[#E2EAF3] bg-white px-4 py-2 text-xs sm:text-sm font-semibold text-[#172B4D] shadow-2xs hover:bg-[#F5F9FE] transition-colors"
            >
              <Building2 className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
              <span>{t("dashboard.workspaceSettings")}</span>
            </Link>
            {canWrite ? (
              <Link
                to="/transactions/new"
                className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[#2563EB] px-4 py-2 text-xs sm:text-sm font-semibold text-white shadow-xs hover:bg-[#1D4ED8] transition-colors"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>{t("dashboard.createTransaction")}</span>
              </Link>
            ) : (
              <Link
                to="/transactions"
                className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[#2563EB] px-4 py-2 text-xs sm:text-sm font-semibold text-white shadow-xs hover:bg-[#1D4ED8] transition-colors"
              >
                <FolderKanban className="h-4 w-4" aria-hidden="true" />
                <span>{t("dashboard.openTransactions")}</span>
              </Link>
            )}
          </div>
        </div>
      </section>

      {connectionError ? (
        <AlertBanner
          tone="error"
          title="Workspace connection interrupted"
          description={connectionError}
          action={
            <Button variant="secondary" size="sm" onClick={() => void refreshHealth()}>
              Reconnect
            </Button>
          }
        />
      ) : null}

      {/* Commercial KPI Row */}
      <section aria-label="Workspace metrics" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiStatCard
          label={t("dashboard.activeClaims")}
          value={loading ? "—" : activeCount}
          helper={
            loading
              ? "Loading claim ledger…"
              : totalCasesCount === 0
                ? "Create your first payment claim case"
                : `${totalCasesCount} total (${draftCount} draft)`
          }
          icon={<ProductIcon name="transactions" className="h-[22px] w-[22px]" />}
          accent="blue"
        />
        <KpiStatCard
          label={t("dashboard.evidenceDocs")}
          value={loading ? "—" : (docProc?.total ?? 0)}
          helper={
            loading
              ? "Loading document vault…"
              : `${docProc?.extracted ?? 0} processed · ${completeFourDocCases} claims with 4+ files`
          }
          icon={<ProductIcon name="documents" className="h-[22px] w-[22px]" />}
          accent="blue"
        />
        <KpiStatCard
          label={t("dashboard.readyForReview")}
          value={loading ? "—" : (readinessOverview?.ready_for_review_count ?? 0)}
          helper={
            loading
              ? "Calculating readiness…"
              : `${verifiedClaims} verified · ${pendingClaims} pending`
          }
          icon={
            <img
              src={readyForReviewIcon}
              alt=""
              aria-hidden="true"
              className="h-[22px] w-[22px] shrink-0 object-contain select-none"
            />
          }
          accent="teal"
        />
        <KpiStatCard
          label={t("dashboard.attentionItems")}
          value={
            loading
              ? "—"
              : (readinessOverview?.action_required_count ?? 0) +
              (readinessOverview?.insufficient_information_count ?? 0)
          }
          helper={
            loading
              ? "Checking open findings…"
              : `${totalDiscrepancies} discrepancies · ${totalUncertainFields} uncertain fields`
          }
          icon={
            <img
              src={attentionItemsIcon}
              alt=""
              aria-hidden="true"
              className="h-[22px] w-[22px] shrink-0 object-contain select-none"
            />
          }
          accent={totalDiscrepancies > 0 ? "warning" : "violet"}
        />
      </section>

      {/* Transaction Activity Time-Series Overview */}
      <Card>
        <CardHeader className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle>{t("dashboard.transactionOverview")}</CardTitle>
            <CardDescription>
              Historical payment claim creation volume and document processing health
            </CardDescription>
          </div>
          {!loading && docProc ? (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Badge tone="teal">{docProc.extracted} Extracted</Badge>
              {docProc.needs_review > 0 ? (
                <Badge tone="amber">{docProc.needs_review} Needs Review</Badge>
              ) : null}
              {docProc.not_extracted > 0 ? (
                <Badge tone="neutral">{docProc.not_extracted} Queued</Badge>
              ) : null}
              {docProc.failed > 0 ? (
                <Badge tone="error">{docProc.failed} Failed</Badge>
              ) : null}
            </div>
          ) : null}
        </CardHeader>
        <CardContent>
          {loading ? (
            <Skeleton className="h-44 w-full rounded-xl" />
          ) : (
            <TransactionActivityBarChart
              points={analytics?.activity_series ?? []}
              range={analyticsRange}
              onRangeChange={(next) => void handleRangeChange(next)}
              loading={analyticsLoading}
            />
          )}
        </CardContent>
      </Card>

      {/* Evidence Readiness Visualization + Breakdown */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>{t("dashboard.portfolioReadiness")}</CardTitle>
              <CardDescription>
                Live distribution of supplier claim dossiers across review readiness states
              </CardDescription>
            </div>
            <Link
              to="/readiness"
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:underline"
            >
              <span>Open Readiness</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </CardHeader>
          <CardContent className="space-y-5">
            {loading ? (
              <Skeleton className="h-28 w-full rounded-xl" />
            ) : (
              <>
                <DistributionBarChart
                  emptyLabel="Create a transaction and run verification to view live readiness breakdown."
                  unitLabel="claim cases"
                  segments={[
                    {
                      key: "ready",
                      label: "Ready for Review",
                      value: readinessOverview?.ready_for_review_count ?? 0,
                      color: "#168653",
                    },
                    {
                      key: "action",
                      label: "Action Required",
                      value: readinessOverview?.action_required_count ?? 0,
                      color: "#D18A27",
                    },
                    {
                      key: "insufficient",
                      label: "Insufficient Info",
                      value: readinessOverview?.insufficient_information_count ?? 0,
                      color: "#7057D9",
                    },
                  ]}
                />

                <div className="grid gap-4 border-t border-[#E3E8EF] pt-4 sm:grid-cols-2">
                  <ProgressMetricBar
                    label="Up-to-date Cross-Document Verification"
                    value={currentVerificationCases}
                    max={readinessItems.length}
                    color="#168C83"
                  />
                  <ProgressMetricBar
                    label="Business Identity Completeness"
                    value={completedProfileFields}
                    max={profileChecks.length}
                    color="#2563EB"
                  />
                </div>
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("dashboard.evidenceClassification")}</CardTitle>
            <CardDescription>Live case findings grouped by audit signal</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-center justify-between rounded-xl border border-[#E3E8EF] bg-[#F5F7FA]/60 px-3.5 py-2.5">
              <VerificationStatusPill kind="verified" label="Verified Claims" />
              <span className="text-base font-bold text-[#17243A] tabular-nums">
                {loading ? "—" : verifiedClaims}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-[#E3E8EF] bg-[#F5F7FA]/60 px-3.5 py-2.5">
              <VerificationStatusPill kind="uncertain" label="Pending Verification" />
              <span className="text-base font-bold text-[#17243A] tabular-nums">
                {loading ? "—" : pendingClaims}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-[#E3E8EF] bg-[#F5F7FA]/60 px-3.5 py-2.5">
              <VerificationStatusPill kind="warning" label="Claims Requiring Attention" />
              <span className="text-base font-bold text-[#17243A] tabular-nums">
                {loading ? "—" : attentionClaims}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-[#E3E8EF] bg-[#F5F7FA]/60 px-3.5 py-2.5">
              <VerificationStatusPill kind="missing" label="Incomplete Claims" />
              <span className="text-base font-bold text-[#17243A] tabular-nums">
                {loading ? "—" : incompleteClaims}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-[#E3E8EF] bg-[#F5F7FA]/60 px-3.5 py-2.5">
              <VerificationStatusPill kind="missing" label="Missing Evidence Gaps" />
              <span className="text-base font-bold text-[#17243A] tabular-nums">
                {loading ? "—" : totalMissingEvidence}
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Main Split: Recent Transactions + Attention Queue & Quick Actions */}
      <div className="grid gap-6 lg:grid-cols-[1.45fr_1fr]">
        <Card className="flex flex-col">
          <CardHeader className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>{t("dashboard.recentActivity")}</CardTitle>
              <CardDescription>Latest supplier payment claim cases and status</CardDescription>
            </div>
            <Link
              to="/transactions"
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:underline"
            >
              <span>All transactions</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </CardHeader>
          <CardContent className="flex-1">
            {loading ? (
              <div className="space-y-3">
                <Skeleton className="h-10 w-full rounded-xl" />
                <Skeleton className="h-12 w-full rounded-xl" />
                <Skeleton className="h-12 w-full rounded-xl" />
              </div>
            ) : loadError ? (
              <AlertBanner tone="error" title="Could not load recent transactions" description={loadError} />
            ) : (
              <DataTable
                caption="Recent payment claim transactions"
                columns={RECENT_COLUMNS}
                rows={analytics?.recent_transactions ?? []}
                rowKey={(row) => row.id}
                emptyState={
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
                }
              />
            )}
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>{t("dashboard.attentionQueue")}</CardTitle>
              <CardDescription>Claims awaiting verification, evidence, or profile details</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {missingProfileLabels.length > 0 ? (
                <AlertBanner
                  tone="warning"
                  title="Business profile has optional fields left"
                  description={`Missing: ${missingProfileLabels.join(", ")}. Completing GSTIN and address strengthens generated PDF dossiers.`}
                  action={
                    <Link
                      to="/settings"
                      className="inline-flex min-h-8 items-center rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                    >
                      Complete
                    </Link>
                  }
                />
              ) : null}

              {attentionQueue.length > 0 ? (
                <ul className="space-y-2.5">
                  {attentionQueue.map((item) => (
                    <li
                      key={item.transaction_id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-[#E2EAF3] bg-[#F5F9FE]/70 px-3.5 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold text-[#172B4D]">
                            {item.transaction_code}
                          </span>
                          <Badge
                            tone={
                              item.readiness_status === "ACTION_REQUIRED"
                                ? "warning"
                                : item.verification_is_stale
                                  ? "violet"
                                  : "blue"
                            }
                          >
                            {item.verification_is_stale
                              ? "Stale Check"
                              : item.readiness_status === "ACTION_REQUIRED"
                                ? "Action Required"
                                : "Needs Docs"}
                          </Badge>
                        </div>
                        <p className="mt-0.5 truncate text-xs text-[#64748B]">
                          {item.buyer_name} · {item.headline}
                        </p>
                      </div>
                      <Link
                        to={`/readiness/${item.transaction_id}`}
                        className="shrink-0 text-xs font-semibold text-[#2563EB] hover:underline"
                      >
                        Inspect →
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : missingProfileLabels.length === 0 ? (
                <AlertBanner
                  tone="success"
                  title="All checked items look clear"
                  description="Your business profile is complete and no open claims require urgent intervention."
                />
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t("dashboard.quickActions")}</CardTitle>
              <CardDescription>Navigate directly to core PRAMAAN workflows</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-1">
              {(
                [
                  {
                    to: "/transactions",
                    title: "Manage Transactions",
                    desc: "Create, filter, and review buyer payment claims",
                    iconName: "transactions",
                    boxClass:
                      "bg-[#EDF5FC] text-[#2563EB] group-hover:bg-[#2563EB] group-hover:text-white",
                  },
                  {
                    to: "/documents",
                    title: "Document Vault",
                    desc: "Upload & inspect POs, invoices & challans",
                    iconName: "documents",
                    boxClass:
                      "bg-[#EDF5FC] text-[#2563EB] group-hover:bg-[#2563EB] group-hover:text-white",
                  },
                  {
                    to: "/verification",
                    title: "Cross-Document Audit",
                    desc: "Run automated consistency & quantity checks",
                    iconName: "verification",
                    boxClass:
                      "bg-[#0F9F9A]/12 text-[#0F9F9A] group-hover:bg-[#0F9F9A] group-hover:text-white",
                  },
                  {
                    to: "/evidence-intelligence",
                    title: "Evidence Intelligence",
                    desc: "Citation-backed explanations & next actions",
                    iconName: "intelligence",
                    boxClass:
                      "bg-[#DBEAFE] text-[#2563EB] group-hover:bg-[#2563EB] group-hover:text-white",
                  },
                  {
                    to: "/reports",
                    title: "Evidence Dossiers",
                    desc: "Export audit-ready PDF & JSON summaries",
                    iconName: "reports",
                    boxClass:
                      "bg-[#EDF5FC] text-[#2563EB] group-hover:bg-[#2563EB] group-hover:text-white",
                  },
                ] satisfies Array<{
                  to: string;
                  title: string;
                  desc: string;
                  iconName: ProductIconName;
                  boxClass: string;
                }>
              ).map(({ to, title, desc, iconName, boxClass }) => (
                <Link
                  key={to}
                  to={to}
                  className="group flex items-center justify-between gap-3 rounded-xl border border-[#E2EAF3] bg-[#F5F9FE]/70 px-3.5 py-2.5 transition-colors duration-150 hover:border-[#60A5FA]/55 hover:bg-white focus:outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] transition-colors duration-150 ${boxClass}`}
                    >
                      <ProductIcon name={iconName} className="h-[22px] w-[22px]" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-[#172B4D]">{title}</p>
                      <p className="truncate text-[11px] text-[#64748B]">{desc}</p>
                    </div>
                  </div>
                  <ArrowRight
                    className="h-4 w-4 shrink-0 text-[#64748B] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[#2563EB]"
                    aria-hidden="true"
                  />
                </Link>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
