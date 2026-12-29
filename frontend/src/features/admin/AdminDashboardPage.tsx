import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Activity,
  Building2,
  CheckCircle2,
  Database,
  Eye,
  FileText,
  HardDrive,
  RefreshCw,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { GlobalHeaderControls } from "@/components/layout/GlobalHeaderControls";
import { useI18n } from "@/lib/i18n";
import { useNotifications, type AppNotificationItem } from "@/lib/notifications";
import {
  AlertBanner,
  Badge,
  BrandMark,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  DataTable,
  EmptyState,
  KpiStatCard,
  Modal,
  Skeleton,
  type TableColumn,
} from "@/components/ui";
import { useAuth } from "@/features/auth/AuthContext";
import {
  CompactDonutCard,
  PlatformActivityChart,
  SystemPerformanceMonitoringChart,
} from "@/features/admin/AdminAnalyticsCharts";
import {
  BusinessDetailModal,
  UserDetailModal,
} from "@/features/admin/AdminDetailModals";
import {
  ApiRequestError,
  getAdminBusinessDetail,
  getAdminOverview,
  getAdminSystemHealth,
  getAdminUserDetail,
  listAdminAuditLogs,
  listAdminBusinesses,
  listAdminUsers,
  updateAdminBusinessStatus,
  updateAdminUserStatus,
} from "@/lib/api";
import type {
  AdminActivityItem,
  AdminAuditLogItem,
  AdminBusinessDetailResponse,
  AdminBusinessItem,
  AdminOverviewRange,
  AdminOverviewResponse,
  AdminSystemHealthResponse,
  AdminUserDetailResponse,
  AdminUserItem,
} from "@/types/api";

type AdminTab = "overview" | "businesses" | "users" | "system";

const OVERVIEW_PAGE_SIZE = 8;
const TABLE_PAGE_SIZE = 10;

function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  return new Date(value).toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function formatDateOnly(value: string | null | undefined): string {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatDeltaBadge(pct: number | null | undefined): string | undefined {
  if (typeof pct !== "number" || Number.isNaN(pct)) return undefined;
  const rounded = Math.round(pct * 10) / 10;
  return `${rounded > 0 ? "+" : ""}${rounded}% vs prior`;
}

function healthStatusLabel(status: string | undefined): "Healthy" | "Warning" | "Critical" {
  if (!status) return "Healthy";
  const lower = status.toLowerCase();
  if (lower === "critical" || lower === "unhealthy" || lower === "error") return "Critical";
  if (lower === "warning" || lower === "degraded") return "Warning";
  return "Healthy";
}

function healthBadgeTone(status: "Healthy" | "Warning" | "Critical"): "success" | "warning" | "error" {
  if (status === "Critical") return "error";
  if (status === "Warning") return "warning";
  return "success";
}

export function AdminDashboardPage() {
  const { user, adminLogout } = useAuth();
  const { t } = useI18n();
  const { setSourceNotifications } = useNotifications();
  const navigate = useNavigate();

  const [tab, setTab] = useState<AdminTab>("overview");
  const [loading, setLoading] = useState(true);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [overviewRange, setOverviewRange] = useState<AdminOverviewRange>("30d");
  const [activityCategory, setActivityCategory] = useState<string>("all");
  const [activityPage, setActivityPage] = useState(0);

  const [businesses, setBusinesses] = useState<AdminBusinessItem[]>([]);
  const [bizTotal, setBizTotal] = useState(0);
  const [bizSearch, setBizSearch] = useState("");
  const [bizStatusFilter, setBizStatusFilter] = useState("all");
  const [bizOnboardingFilter, setBizOnboardingFilter] = useState("all");
  const [bizPage, setBizPage] = useState(0);

  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [usersTotal, setUsersTotal] = useState(0);
  const [userSearch, setUserSearch] = useState("");
  const [userStatusFilter, setUserStatusFilter] = useState("all");
  const [userRoleFilter, setUserRoleFilter] = useState("all");
  const [userPage, setUserPage] = useState(0);

  const [auditLogs, setAuditLogs] = useState<AdminAuditLogItem[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [distinctAuditActions, setDistinctAuditActions] = useState<string[]>([]);
  const [distinctAuditAdmins, setDistinctAuditAdmins] = useState<string[]>([]);
  const [auditSearch, setAuditSearch] = useState("");
  const [auditActionFilter, setAuditActionFilter] = useState("all");
  const [auditAdminFilter, setAuditAdminFilter] = useState("all");
  const [auditDateFrom, setAuditDateFrom] = useState("");
  const [auditDateTo, setAuditDateTo] = useState("");
  const [auditPage, setAuditPage] = useState(0);

  const [systemHealth, setSystemHealth] = useState<AdminSystemHealthResponse | null>(null);

  const [detailBusinessOpen, setDetailBusinessOpen] = useState(false);
  const [detailBusinessLoading, setDetailBusinessLoading] = useState(false);
  const [detailBusiness, setDetailBusiness] = useState<AdminBusinessDetailResponse | null>(null);

  const [detailUserOpen, setDetailUserOpen] = useState(false);
  const [detailUserLoading, setDetailUserLoading] = useState(false);
  const [detailUser, setDetailUser] = useState<AdminUserDetailResponse | null>(null);

  const [confirmAction, setConfirmAction] = useState<{
    kind: "user" | "business";
    id: string;
    label: string;
    nextStatus: "active" | "suspended";
  } | null>(null);
  const [actionReason, setActionReason] = useState("");
  const [actionPending, setActionPending] = useState(false);

  const initializedRef = useRef(false);

  const loadAll = useCallback(async () => {
    setError(null);
    const [ov, biz, usr, logs, health] = await Promise.all([
      getAdminOverview({
        range: overviewRange,
        activity_category: activityCategory,
        activity_limit: OVERVIEW_PAGE_SIZE,
        activity_offset: activityPage * OVERVIEW_PAGE_SIZE,
      }),
      listAdminBusinesses({
        search: bizSearch.trim() || undefined,
        status: bizStatusFilter === "all" ? undefined : bizStatusFilter,
        onboarding: bizOnboardingFilter === "all" ? undefined : bizOnboardingFilter,
        limit: TABLE_PAGE_SIZE,
        offset: bizPage * TABLE_PAGE_SIZE,
      }),
      listAdminUsers({
        search: userSearch.trim() || undefined,
        status: userStatusFilter === "all" ? undefined : userStatusFilter,
        role: userRoleFilter === "all" ? undefined : userRoleFilter,
        limit: TABLE_PAGE_SIZE,
        offset: userPage * TABLE_PAGE_SIZE,
      }),
      listAdminAuditLogs({
        search: auditSearch.trim() || undefined,
        action: auditActionFilter === "all" ? undefined : auditActionFilter,
        admin_email: auditAdminFilter === "all" ? undefined : auditAdminFilter,
        date_from: auditDateFrom || undefined,
        date_to: auditDateTo || undefined,
        limit: TABLE_PAGE_SIZE,
        offset: auditPage * TABLE_PAGE_SIZE,
      }),
      getAdminSystemHealth(),
    ]);
    setOverview(ov);
    setBusinesses(biz.items);
    setBizTotal(biz.total);
    setUsers(usr.items);
    setUsersTotal(usr.total);
    setAuditLogs(logs.items);
    setAuditTotal(logs.total);
    setDistinctAuditActions(logs.distinct_actions ?? []);
    setDistinctAuditAdmins(logs.distinct_admins ?? []);
    setSystemHealth(health);
  }, [
    activityCategory,
    activityPage,
    auditActionFilter,
    auditAdminFilter,
    auditDateFrom,
    auditDateTo,
    auditPage,
    auditSearch,
    bizOnboardingFilter,
    bizPage,
    bizSearch,
    bizStatusFilter,
    overviewRange,
    userPage,
    userRoleFilter,
    userSearch,
    userStatusFilter,
  ]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        await loadAll();
        if (active) {
          initializedRef.current = true;
        }
      } catch (err) {
        if (active) {
          setError(err instanceof ApiRequestError ? err.message : "Failed to load admin console.");
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
    // Intentionally mount-only; slice effects handle subsequent targeted updates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!initializedRef.current) return;
    let active = true;
    setOverviewLoading(true);
    getAdminOverview({
      range: overviewRange,
      activity_category: activityCategory,
      activity_limit: OVERVIEW_PAGE_SIZE,
      activity_offset: activityPage * OVERVIEW_PAGE_SIZE,
    })
      .then((ov) => {
        if (active) setOverview(ov);
      })
      .catch((err) => {
        if (active) setError(err instanceof ApiRequestError ? err.message : "Failed to update overview analytics.");
      })
      .finally(() => {
        if (active) setOverviewLoading(false);
      });
    return () => {
      active = false;
    };
  }, [overviewRange, activityCategory, activityPage]);

  useEffect(() => {
    if (!initializedRef.current) return;
    let active = true;
    const timer = window.setTimeout(() => {
      listAdminBusinesses({
        search: bizSearch.trim() || undefined,
        status: bizStatusFilter === "all" ? undefined : bizStatusFilter,
        onboarding: bizOnboardingFilter === "all" ? undefined : bizOnboardingFilter,
        limit: TABLE_PAGE_SIZE,
        offset: bizPage * TABLE_PAGE_SIZE,
      })
        .then((biz) => {
          if (active) {
            setBusinesses(biz.items);
            setBizTotal(biz.total);
          }
        })
        .catch((err) => {
          if (active) setError(err instanceof ApiRequestError ? err.message : "Failed to filter businesses.");
        });
    }, 150);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [bizSearch, bizStatusFilter, bizOnboardingFilter, bizPage]);

  useEffect(() => {
    if (!initializedRef.current) return;
    let active = true;
    const timer = window.setTimeout(() => {
      listAdminUsers({
        search: userSearch.trim() || undefined,
        status: userStatusFilter === "all" ? undefined : userStatusFilter,
        role: userRoleFilter === "all" ? undefined : userRoleFilter,
        limit: TABLE_PAGE_SIZE,
        offset: userPage * TABLE_PAGE_SIZE,
      })
        .then((usr) => {
          if (active) {
            setUsers(usr.items);
            setUsersTotal(usr.total);
          }
        })
        .catch((err) => {
          if (active) setError(err instanceof ApiRequestError ? err.message : "Failed to filter accounts.");
        });
    }, 150);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [userSearch, userStatusFilter, userRoleFilter, userPage]);

  useEffect(() => {
    if (!initializedRef.current) return;
    let active = true;
    const timer = window.setTimeout(() => {
      listAdminAuditLogs({
        search: auditSearch.trim() || undefined,
        action: auditActionFilter === "all" ? undefined : auditActionFilter,
        admin_email: auditAdminFilter === "all" ? undefined : auditAdminFilter,
        date_from: auditDateFrom || undefined,
        date_to: auditDateTo || undefined,
        limit: TABLE_PAGE_SIZE,
        offset: auditPage * TABLE_PAGE_SIZE,
      })
        .then((logs) => {
          if (active) {
            setAuditLogs(logs.items);
            setAuditTotal(logs.total);
            setDistinctAuditActions(logs.distinct_actions ?? []);
            setDistinctAuditAdmins(logs.distinct_admins ?? []);
          }
        })
        .catch((err) => {
          if (active) setError(err instanceof ApiRequestError ? err.message : "Failed to filter audit logs.");
        });
    }, 150);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [auditSearch, auditActionFilter, auditAdminFilter, auditDateFrom, auditDateTo, auditPage]);

  useEffect(() => {
    if (!systemHealth) {
      setSourceNotifications([]);
      return;
    }
    const adminNotifications: AppNotificationItem[] = [];
    if (systemHealth.server_error_responses > 0) {
      adminNotifications.push({
        id: `admin-5xx-${systemHealth.server_error_responses}-${systemHealth.last_server_error_at ?? "now"}`,
        title: `${systemHealth.server_error_responses} server 5xx error(s) recorded`,
        description: systemHealth.last_server_error_type ?? "Inspect System Health & Audit logs.",
        timestamp: systemHealth.last_server_error_at ?? systemHealth.uptime_started_at,
        tone: "error",
      });
    }
    for (const failed of systemHealth.recent_failed_extractions ?? []) {
      adminNotifications.push({
        id: `admin-ext-fail-${failed.id}`,
        title: failed.title,
        description: failed.subtitle,
        timestamp: failed.created_at,
        tone: "warning",
      });
    }
    if (!systemHealth.database_connected || !systemHealth.storage_directory_ready) {
      adminNotifications.push({
        id: `admin-infra-${systemHealth.overall_status ?? "critical"}`,
        title: "Platform infrastructure degraded",
        description: systemHealth.database_error ?? "Check database connectivity or storage readiness.",
        timestamp: systemHealth.uptime_started_at,
        tone: "error",
      });
    }
    setSourceNotifications(adminNotifications.slice(0, 15));
    return () => {
      setSourceNotifications([]);
    };
  }, [systemHealth, setSourceNotifications]);

  async function handleRefresh() {
    setRefreshing(true);
    try {
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : "Refresh failed.");
    } finally {
      setRefreshing(false);
    }
  }

  async function handleOpenBusinessDetail(bizId: string) {
    setDetailBusinessOpen(true);
    setDetailBusinessLoading(true);
    setDetailBusiness(null);
    try {
      const detail = await getAdminBusinessDetail(bizId);
      setDetailBusiness(detail);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : "Unable to load workspace details.");
      setDetailBusinessOpen(false);
    } finally {
      setDetailBusinessLoading(false);
    }
  }

  async function handleOpenUserDetail(userId: string) {
    setDetailUserOpen(true);
    setDetailUserLoading(true);
    setDetailUser(null);
    try {
      const detail = await getAdminUserDetail(userId);
      setDetailUser(detail);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : "Unable to load account details.");
      setDetailUserOpen(false);
    } finally {
      setDetailUserLoading(false);
    }
  }

  async function handleConfirmStatusChange() {
    if (!confirmAction) return;
    setActionPending(true);
    setError(null);
    try {
      if (confirmAction.kind === "user") {
        await updateAdminUserStatus(confirmAction.id, {
          status: confirmAction.nextStatus,
          reason: actionReason.trim() || undefined,
        });
      } else {
        await updateAdminBusinessStatus(confirmAction.id, {
          status: confirmAction.nextStatus,
          reason: actionReason.trim() || undefined,
        });
      }
      setBanner(
        `${confirmAction.kind === "user" ? "Account" : "Workspace"} "${confirmAction.label}" is now ${confirmAction.nextStatus}.`,
      );
      setConfirmAction(null);
      setDetailBusinessOpen(false);
      setDetailUserOpen(false);
      setActionReason("");
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : "Unable to update status.");
    } finally {
      setActionPending(false);
    }
  }

  async function handleSignOut() {
    await adminLogout();
    navigate("/admin/login", { replace: true });
  }

  const businessColumns: TableColumn<AdminBusinessItem>[] = [
    {
      key: "name",
      header: "MSME Workspace",
      render: (b) => (
        <div>
          <p className="font-semibold text-[#17243A]">{b.business_name}</p>
          <p className="text-[11px] text-[#667085]">
            {b.business_type ?? "Supplier"} · {b.industry ?? "Unclassified"}
          </p>
        </div>
      ),
    },
    {
      key: "gstin",
      header: "GSTIN",
      render: (b) => (
        <span className="font-mono text-xs text-[#17243A]">{b.gstin ?? "Not added"}</span>
      ),
    },
    {
      key: "onboarding",
      header: "Onboarding",
      render: (b) => (
        <Badge tone={b.onboarding_completed ? "teal" : "warning"}>
          {b.onboarding_completed ? "Completed" : "Pending"}
        </Badge>
      ),
    },
    {
      key: "usage",
      header: "Usage",
      render: (b) => (
        <span className="text-xs text-[#17243A] tabular-nums">
          {b.member_count} users · {b.transaction_count} claims · {b.document_count} docs
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (b) => (
        <Badge tone={b.status === "active" ? "success" : "error"}>
          {b.status === "active" ? "Active" : "Suspended"}
        </Badge>
      ),
    },
    {
      key: "created",
      header: "Created",
      render: (b) => (
        <span className="text-xs text-[#667085] tabular-nums">{formatDateOnly(b.created_at)}</span>
      ),
    },
    {
      key: "actions",
      header: "Governance",
      align: "right",
      render: (b) => (
        <div className="inline-flex items-center justify-end gap-1.5">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => void handleOpenBusinessDetail(b.id)}
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            Details
          </Button>
          <Button
            size="sm"
            variant={b.status === "active" ? "secondary" : "primary"}
            onClick={() => {
              setActionReason("");
              setConfirmAction({
                kind: "business",
                id: b.id,
                label: b.business_name,
                nextStatus: b.status === "active" ? "suspended" : "active",
              });
            }}
          >
            {b.status === "active" ? "Suspend" : "Activate"}
          </Button>
        </div>
      ),
    },
  ];

  const userColumns: TableColumn<AdminUserItem>[] = [
    {
      key: "user",
      header: "Account",
      render: (u) => (
        <div>
          <p className="font-semibold text-[#17243A]">{u.full_name}</p>
          <p className="text-[11px] text-[#667085]">{u.email}</p>
        </div>
      ),
    },
    {
      key: "role",
      header: "Role",
      render: (u) =>
        u.platform_role === "super_admin" ? (
          <Badge tone="violet">Super Admin</Badge>
        ) : (
          <Badge tone="navy">
            {u.membership_role ? `Business ${u.membership_role}` : "User"}
          </Badge>
        ),
    },
    {
      key: "business",
      header: "Workspace",
      render: (u) => <span className="text-xs text-[#17243A]">{u.business_name ?? "Platform"}</span>,
    },
    {
      key: "status",
      header: "Status",
      render: (u) => (
        <Badge tone={u.status === "active" ? "success" : "error"}>
          {u.status === "active" ? "Active" : "Suspended"}
        </Badge>
      ),
    },
    {
      key: "last_login",
      header: "Last Login",
      render: (u) => (
        <span className="text-xs text-[#667085] tabular-nums">
          {u.last_login_at ? formatDateTime(u.last_login_at) : "Never"}
        </span>
      ),
    },
    {
      key: "created",
      header: "Registered",
      render: (u) => (
        <span className="text-xs text-[#667085] tabular-nums">{formatDateOnly(u.created_at)}</span>
      ),
    },
    {
      key: "actions",
      header: "Governance",
      align: "right",
      render: (u) => (
        <div className="inline-flex items-center justify-end gap-1.5">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => void handleOpenUserDetail(u.id)}
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            Details
          </Button>
          {u.id === user?.id ? (
            <Badge tone="navy">Current Admin</Badge>
          ) : (
            <Button
              size="sm"
              variant={u.status === "active" ? "secondary" : "primary"}
              onClick={() => {
                setActionReason("");
                setConfirmAction({
                  kind: "user",
                  id: u.id,
                  label: u.email,
                  nextStatus: u.status === "active" ? "suspended" : "active",
                });
              }}
            >
              {u.status === "active" ? "Suspend" : "Activate"}
            </Button>
          )}
        </div>
      ),
    },
  ];

  const auditColumns: TableColumn<AdminAuditLogItem>[] = [
    {
      key: "summary",
      header: "Administrative Event",
      render: (l) => (
        <div>
          <p className="font-semibold text-[#17243A]">{l.summary}</p>
          <p className="text-[11px] text-[#667085]">
            {l.target_type ?? "platform"} · {l.target_id ?? "—"}
          </p>
        </div>
      ),
    },
    {
      key: "action",
      header: "Action",
      render: (l) => <Badge tone="navy">{l.action}</Badge>,
    },
    {
      key: "actor",
      header: "Actor",
      render: (l) => (
        <span className="text-xs text-[#17243A]">{l.admin_email_snapshot ?? "System"}</span>
      ),
    },
    {
      key: "time",
      header: "Timestamp",
      render: (l) => (
        <span className="text-xs text-[#667085] tabular-nums">{formatDateTime(l.created_at)}</span>
      ),
    },
  ];

  const activityColumns: TableColumn<AdminActivityItem>[] = [
    {
      key: "category",
      header: "Category",
      render: (ev) => (
        <Badge
          tone={
            ev.category === "verification"
              ? "teal"
              : ev.category === "document" || ev.category === "extraction"
                ? "blue"
                : ev.category === "admin"
                  ? "violet"
                  : "navy"
          }
        >
          {ev.category}
        </Badge>
      ),
    },
    {
      key: "workspace",
      header: "Workspace",
      render: (ev) => (
        <span className="block max-w-36 truncate text-xs font-medium text-[#17243A]">
          {ev.workspace_name ?? "Platform"}
        </span>
      ),
    },
    {
      key: "event",
      header: "Description",
      render: (ev) => (
        <div>
          <p className="font-semibold text-[#17243A]">{ev.title}</p>
          <p className="text-[11px] text-[#667085]">{ev.subtitle}</p>
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (ev) => (
        <Badge
          tone={
            ev.status === "verified" || ev.status === "active" || ev.status === "completed" || ev.status === "logged"
              ? "success"
              : ev.status === "failed" || ev.status === "suspended" || ev.status === "mismatch_detected"
                ? "error"
                : "neutral"
          }
        >
          {ev.status.replaceAll("_", " ")}
        </Badge>
      ),
    },
    {
      key: "timestamp",
      header: "Timestamp",
      align: "right",
      render: (ev) => (
        <span className="text-xs text-[#667085] tabular-nums">{formatDateTime(ev.created_at)}</span>
      ),
    },
  ];

  const overallHealth = healthStatusLabel(
    systemHealth?.overall_status ?? (systemHealth?.server_error_responses ? "critical" : "healthy"),
  );
  const dbHealth = healthStatusLabel(
    systemHealth?.database_status ?? (systemHealth?.database_connected === false ? "critical" : "healthy"),
  );
  const storageHealth = healthStatusLabel(
    systemHealth?.storage_status ?? (systemHealth?.storage_directory_ready === false ? "critical" : "healthy"),
  );

  const activityTotal = overview?.recent_activity_total ?? overview?.recent_activity.length ?? 0;
  const activityTotalPages = Math.max(1, Math.ceil(activityTotal / OVERVIEW_PAGE_SIZE));
  const bizTotalPages = Math.max(1, Math.ceil(bizTotal / TABLE_PAGE_SIZE));
  const usersTotalPages = Math.max(1, Math.ceil(usersTotal / TABLE_PAGE_SIZE));
  const auditTotalPages = Math.max(1, Math.ceil(auditTotal / TABLE_PAGE_SIZE));

  return (
    <div className="min-h-screen bg-[#F5F9FE] text-[#172B4D]">
      {/* Enterprise Admin Header */}
      <header className="sticky top-0 z-20 border-b border-[#E2EAF3] bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3.5">
            <BrandMark theme="dark" />
            <span className="hidden h-5 w-px bg-[#E2EAF3] sm:inline-block" aria-hidden="true" />
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="blue">
                <ShieldCheck className="mr-1 h-3 w-3" aria-hidden="true" />
                {t("admin.console")}
              </Badge>
              {systemHealth ? (
                <Badge tone={healthBadgeTone(overallHealth)}>
                  Platform: {overallHealth}
                </Badge>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              variant="secondary"
              size="sm"
              loading={refreshing}
              onClick={() => void handleRefresh()}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Refresh
            </Button>
            <GlobalHeaderControls
              isAdminConsole
              userName={user?.full_name ?? "Super Admin"}
              userEmail={user?.email}
              roleLabel="SUPER ADMIN"
              onNavigateTab={(tabId) => setTab(tabId as AdminTab)}
              onSignOut={() => void handleSignOut()}
            />
          </div>
        </div>

        {/* Consistent Navigation Bar across all Admin pages */}
        <div className="border-t border-[#E2EAF3] bg-[#F5F9FE]/85">
          <nav
            aria-label="Admin console navigation"
            className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-1.5 px-4 py-2 sm:px-6 lg:px-8"
          >
            {(
              [
                { id: "overview", label: t("admin.overview"), icon: Activity },
                { id: "businesses", label: t("admin.businesses"), icon: Building2 },
                { id: "users", label: t("admin.accounts"), icon: Users },
                { id: "system", label: t("admin.systemHealth"), icon: Server },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? "bg-[#2563EB] text-white shadow-xs"
                      : "text-[#475569] hover:bg-white hover:text-[#172B4D]"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        {banner ? (
          <AlertBanner
            tone="success"
            title={banner}
            action={
              <Button size="sm" variant="ghost" onClick={() => setBanner(null)}>
                Dismiss
              </Button>
            }
          />
        ) : null}

        {error ? <AlertBanner tone="error" title="Admin Console Error" description={error} /> : null}

        {loading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-32 w-full rounded-2xl" />
            ))}
          </div>
        ) : null}

        {/* TAB 1: ANALYTICS-DRIVEN OVERVIEW */}
        {!loading && tab === "overview" && overview ? (
          <div className="space-y-6">
            {/* 6 Clickable Executive KPI Cards */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
              <button
                type="button"
                onClick={() => setTab("users")}
                className="w-full rounded-2xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              >
                <KpiStatCard
                  label={t("admin.registeredUsers")}
                  value={overview.total_users}
                  helper={`${overview.active_users} active · ${overview.suspended_users} suspended`}
                  badgeText={formatDeltaBadge(overview.period_deltas?.users_pct)}
                  accent="blue"
                  icon={<Users className="h-4 w-4" />}
                />
              </button>

              <button
                type="button"
                onClick={() => setTab("businesses")}
                className="w-full rounded-2xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              >
                <KpiStatCard
                  label={t("admin.msmeWorkspaces")}
                  value={overview.total_businesses}
                  helper={`${overview.active_businesses} active · ${overview.suspended_businesses} suspended`}
                  badgeText={formatDeltaBadge(overview.period_deltas?.businesses_pct)}
                  accent="navy"
                  icon={<Building2 className="h-4 w-4" />}
                />
              </button>

              <button
                type="button"
                onClick={() => setTab("businesses")}
                className="w-full rounded-2xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              >
                <KpiStatCard
                  label={t("admin.claimTransactions")}
                  value={overview.total_transactions}
                  helper={`${overview.active_transactions} active claims`}
                  badgeText={formatDeltaBadge(overview.period_deltas?.transactions_pct)}
                  accent="teal"
                  icon={<Activity className="h-4 w-4" />}
                />
              </button>

              <button
                type="button"
                onClick={() => setTab("system")}
                className="w-full rounded-2xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              >
                <KpiStatCard
                  label={t("admin.evidenceDocuments")}
                  value={overview.total_documents}
                  helper={`${overview.ai_health.completed_extractions} extracted · ${overview.ai_health.failed_extractions} failed`}
                  badgeText={formatDeltaBadge(overview.period_deltas?.documents_pct)}
                  accent="violet"
                  icon={<FileText className="h-4 w-4" />}
                />
              </button>

              <button
                type="button"
                onClick={() => setTab("system")}
                className="w-full rounded-2xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              >
                <KpiStatCard
                  label={t("admin.verificationActivity")}
                  value={overview.completed_verifications ?? overview.total_verification_runs}
                  helper={`${overview.total_verification_runs} runs · ${overview.pending_verifications ?? 0} pending claims`}
                  badgeText={
                    typeof overview.pending_verifications === "number"
                      ? `${overview.completed_verifications ?? 0} verified`
                      : undefined
                  }
                  accent="teal"
                  icon={<CheckCircle2 className="h-4 w-4" />}
                />
              </button>

              <button
                type="button"
                onClick={() => setTab("system")}
                className="w-full rounded-2xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              >
                <KpiStatCard
                  label={t("admin.platformHealth")}
                  value={overallHealth}
                  helper={
                    systemHealth
                      ? systemHealth.server_error_responses === 0
                        ? "Zero 5xx errors since startup"
                        : `${systemHealth.server_error_responses} server 5xx errors`
                      : "Checking services..."
                  }
                  badgeText={
                    typeof systemHealth?.avg_latency_ms === "number"
                      ? `${systemHealth.avg_latency_ms} ms avg`
                      : undefined
                  }
                  accent={overallHealth === "Critical" ? "error" : overallHealth === "Warning" ? "warning" : "success"}
                  icon={<Server className="h-4 w-4" />}
                />
              </button>
            </div>

            {/* Platform Activity & Growth Analytics Chart */}
            <PlatformActivityChart
              series={overview.growth_series ?? []}
              range={overviewRange}
              onRangeChange={(next) => {
                setOverviewRange(next);
              }}
              periodDeltas={overview.period_deltas}
              loading={overviewLoading}
            />

            {/* Platform Distribution Donut Charts */}
            <div className="space-y-3">
              <div>
                <h2 className="text-sm font-bold text-[#17243A]">Platform Distribution</h2>
                <p className="text-xs text-[#667085]">
                  Live workspace, claim verification, evidence category, and account role composition.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <CompactDonutCard
                  title="Workspaces by Status"
                  segments={overview.distributions?.workspaces_by_status ?? []}
                  emptyLabel="No workspaces registered yet."
                />
                <CompactDonutCard
                  title="Transactions by Verification"
                  segments={overview.distributions?.transactions_by_verification ?? []}
                  emptyLabel="No claim transactions recorded yet."
                />
                <CompactDonutCard
                  title="Documents by Category"
                  segments={overview.distributions?.documents_by_category ?? []}
                  emptyLabel="No evidence documents uploaded yet."
                />
                <CompactDonutCard
                  title="Users by Role"
                  segments={overview.distributions?.users_by_role ?? []}
                  emptyLabel="No platform accounts recorded yet."
                />
              </div>
            </div>

            {/* Platform Service Health & Filterable Platform Activity */}
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
              <Card className="xl:col-span-4">
                <CardHeader className="border-b border-[#E3E8EF]">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <CardTitle>Platform Service Health</CardTitle>
                      <CardDescription>Document processing provider & runtime status</CardDescription>
                    </div>
                    <Badge tone={overview.ai_health.configured ? "teal" : "warning"}>
                      {overview.ai_health.configured ? "Configured" : "Not Configured"}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 pt-4 text-xs">
                  <div className="flex items-center justify-between rounded-xl border border-[#E3E8EF] bg-[#F8FAFC] p-3">
                    <span className="flex items-center gap-2 font-semibold text-[#17243A]">
                      <Sparkles className="h-4 w-4 text-[#168C83]" aria-hidden="true" />
                      {overview.ai_health.provider}
                    </span>
                    <span className="font-semibold text-[#17243A]">
                      {overview.ai_health.model}
                    </span>
                  </div>
                  <div className="flex items-center justify-between rounded-xl border border-[#E3E8EF] bg-[#F8FAFC] p-3">
                    <span className="text-[#667085]">Completed Extractions</span>
                    <span className="font-bold text-[#17243A] tabular-nums">
                      {overview.ai_health.completed_extractions} / {overview.ai_health.total_extraction_runs}
                    </span>
                  </div>
                  <div className="flex items-center justify-between rounded-xl border border-[#E3E8EF] bg-[#F8FAFC] p-3">
                    <span className="text-[#667085]">Extraction Failures</span>
                    <Badge tone={overview.ai_health.failed_extractions > 0 ? "error" : "success"}>
                      {overview.ai_health.failed_extractions}
                    </Badge>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    className="w-full"
                    onClick={() => setTab("system")}
                  >
                    Open System Performance & Audit
                  </Button>
                </CardContent>
              </Card>

              <Card className="xl:col-span-8">
                <CardHeader className="border-b border-[#E3E8EF]">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <CardTitle>Recent Platform Activity</CardTitle>
                      <CardDescription>
                        Filter workspaces, accounts, transactions, document uploads, extractions, verifications, and admin events.
                      </CardDescription>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(
                        [
                          { id: "all", label: "All" },
                          { id: "business", label: "Workspaces" },
                          { id: "user", label: "Users" },
                          { id: "transaction", label: "Transactions" },
                          { id: "document", label: "Documents" },
                          { id: "extraction", label: "Extractions" },
                          { id: "verification", label: "Verification" },
                          { id: "admin", label: "Admin" },
                        ] as const
                      ).map((cat) => (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => {
                            setActivityCategory(cat.id);
                            setActivityPage(0);
                          }}
                          className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                            activityCategory === cat.id
                              ? "bg-[#2563EB] text-white"
                              : "border border-[#E2EAF3] bg-white text-[#475569] hover:bg-[#EDF5FC]"
                          }`}
                        >
                          {cat.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="pt-4">
                  <DataTable
                    caption="Recent platform activity across supplier workspaces"
                    columns={activityColumns}
                    rows={overview.recent_activity}
                    rowKey={(ev) => ev.id}
                    emptyState={
                      <EmptyState
                        icon={Activity}
                        title="No platform activity in this category"
                        description="Transaction creation, document uploads, and verification runs appear here automatically."
                      />
                    }
                  />
                  {activityTotal > OVERVIEW_PAGE_SIZE ? (
                    <div className="mt-3 flex items-center justify-between border-t border-[#E3E8EF] pt-3 text-xs text-[#667085]">
                      <span>
                        Showing {activityPage * OVERVIEW_PAGE_SIZE + 1}–
                        {Math.min((activityPage + 1) * OVERVIEW_PAGE_SIZE, activityTotal)} of{" "}
                        {activityTotal}
                      </span>
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={activityPage === 0}
                          onClick={() => setActivityPage((p) => Math.max(0, p - 1))}
                        >
                          Previous
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={activityPage + 1 >= activityTotalPages}
                          onClick={() => setActivityPage((p) => p + 1)}
                        >
                          Next
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            </div>
          </div>
        ) : null}

        {/* TAB 2: BUSINESSES GOVERNANCE */}
        {!loading && tab === "businesses" ? (
          <Card>
            <CardHeader className="border-b border-[#E3E8EF]">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div>
                  <CardTitle>MSME Workspaces</CardTitle>
                  <CardDescription>
                    Inspect supplier tenants, review usage telemetry, and govern workspace access.
                  </CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[#667085]" />
                    <input
                      type="text"
                      value={bizSearch}
                      onChange={(e) => {
                        setBizSearch(e.target.value);
                        setBizPage(0);
                      }}
                      placeholder="Search business, GSTIN, industry..."
                      aria-label="Search workspaces"
                      className="h-9 rounded-xl border border-[#E3E8EF] bg-white pl-8 pr-3 text-xs focus:border-[#2563EB] focus:outline-none"
                    />
                  </div>
                  <select
                    aria-label="Filter businesses by status"
                    value={bizStatusFilter}
                    onChange={(e) => {
                      setBizStatusFilter(e.target.value);
                      setBizPage(0);
                    }}
                    className="h-9 rounded-xl border border-[#E3E8EF] bg-white px-3 text-xs text-[#17243A] focus:border-[#2563EB] focus:outline-none"
                  >
                    <option value="all">All Statuses</option>
                    <option value="active">Active</option>
                    <option value="suspended">Suspended</option>
                  </select>
                  <select
                    aria-label="Filter businesses by onboarding"
                    value={bizOnboardingFilter}
                    onChange={(e) => {
                      setBizOnboardingFilter(e.target.value);
                      setBizPage(0);
                    }}
                    className="h-9 rounded-xl border border-[#E3E8EF] bg-white px-3 text-xs text-[#17243A] focus:border-[#2563EB] focus:outline-none"
                  >
                    <option value="all">All Onboarding</option>
                    <option value="completed">Onboarded</option>
                    <option value="pending">Pending</option>
                  </select>
                </div>
              </div>
            </CardHeader>
            <CardContent className="pt-4">
              <DataTable
                caption="Registered MSME supplier workspaces"
                columns={businessColumns}
                rows={businesses}
                rowKey={(b) => b.id}
                emptyState={
                  <EmptyState
                    icon={Building2}
                    title="No matching workspaces"
                    description="Adjust search terms or status/onboarding filters to inspect workspaces."
                  />
                }
              />
              {bizTotal > 0 ? (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#E3E8EF] pt-3 text-xs text-[#667085]">
                  <span>
                    Total {bizTotal} workspace(s) · Page {bizPage + 1} of {bizTotalPages}
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={bizPage === 0}
                      onClick={() => setBizPage((p) => Math.max(0, p - 1))}
                    >
                      Previous
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={bizPage + 1 >= bizTotalPages}
                      onClick={() => setBizPage((p) => p + 1)}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              ) : null}
            </CardContent>
          </Card>
        ) : null}

        {/* TAB 3: ACCOUNTS GOVERNANCE */}
        {!loading && tab === "users" ? (
          <Card>
            <CardHeader className="border-b border-[#E3E8EF]">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div>
                  <CardTitle>Registered Accounts</CardTitle>
                  <CardDescription>
                    Monitor supplier members and platform administrators, inspect metadata, and govern account access.
                  </CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[#667085]" />
                    <input
                      type="text"
                      value={userSearch}
                      onChange={(e) => {
                        setUserSearch(e.target.value);
                        setUserPage(0);
                      }}
                      placeholder="Search name or email..."
                      aria-label="Search accounts"
                      className="h-9 rounded-xl border border-[#E3E8EF] bg-white pl-8 pr-3 text-xs focus:border-[#2563EB] focus:outline-none"
                    />
                  </div>
                  <select
                    aria-label="Filter accounts by role"
                    value={userRoleFilter}
                    onChange={(e) => {
                      setUserRoleFilter(e.target.value);
                      setUserPage(0);
                    }}
                    className="h-9 rounded-xl border border-[#E3E8EF] bg-white px-3 text-xs text-[#17243A] focus:border-[#2563EB] focus:outline-none"
                  >
                    <option value="all">All Roles</option>
                    <option value="super_admin">Super Admin</option>
                    <option value="owner">Owner</option>
                    <option value="admin">Admin</option>
                    <option value="member">Member</option>
                  </select>
                  <select
                    aria-label="Filter accounts by status"
                    value={userStatusFilter}
                    onChange={(e) => {
                      setUserStatusFilter(e.target.value);
                      setUserPage(0);
                    }}
                    className="h-9 rounded-xl border border-[#E3E8EF] bg-white px-3 text-xs text-[#17243A] focus:border-[#2563EB] focus:outline-none"
                  >
                    <option value="all">All Statuses</option>
                    <option value="active">Active</option>
                    <option value="suspended">Suspended</option>
                  </select>
                </div>
              </div>
            </CardHeader>
            <CardContent className="pt-4">
              <DataTable
                caption="Registered platform and business user accounts"
                columns={userColumns}
                rows={users}
                rowKey={(u) => u.id}
                emptyState={
                  <EmptyState
                    icon={Users}
                    title="No matching user accounts"
                    description="Adjust your search or role/status filters."
                  />
                }
              />
              {usersTotal > 0 ? (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#E3E8EF] pt-3 text-xs text-[#667085]">
                  <span>
                    Total {usersTotal} account(s) · Page {userPage + 1} of {usersTotalPages}
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={userPage === 0}
                      onClick={() => setUserPage((p) => Math.max(0, p - 1))}
                    >
                      Previous
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={userPage + 1 >= usersTotalPages}
                      onClick={() => setUserPage((p) => p + 1)}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              ) : null}
            </CardContent>
          </Card>
        ) : null}

        {/* TAB 4: SYSTEM HEALTH & AUDIT */}
        {!loading && tab === "system" && systemHealth ? (
          <div className="space-y-6">
            {/* 4 Health & Telemetry KPI Cards */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <KpiStatCard
                label="Database Status"
                value={dbHealth}
                helper={
                  systemHealth.database_connected
                    ? `${systemHealth.database_dialect.toUpperCase()} engine reachable`
                    : systemHealth.database_error ?? "Database unreachable"
                }
                badgeText={dbHealth}
                accent={dbHealth === "Critical" ? "error" : "success"}
                icon={<Database className="h-4 w-4" />}
              />
              <KpiStatCard
                label="Vault Storage"
                value={storageHealth}
                helper={
                  systemHealth.storage_directory_ready
                    ? `Writable · ${Math.round(systemHealth.stored_document_bytes / 1024)} KB`
                    : "Storage write issue"
                }
                badgeText={`${systemHealth.stored_document_files} files`}
                accent={storageHealth === "Critical" ? "error" : "teal"}
                icon={<HardDrive className="h-4 w-4" />}
              />
              <KpiStatCard
                label="HTTP Requests"
                value={systemHealth.total_requests}
                helper={`4xx Client Errors: ${systemHealth.client_error_responses}`}
                badgeText={
                  typeof systemHealth.avg_latency_ms === "number"
                    ? `${systemHealth.avg_latency_ms} ms avg`
                    : "Unavailable"
                }
                accent="blue"
                icon={<Server className="h-4 w-4" />}
              />
              <KpiStatCard
                label="Server Errors (5xx)"
                value={systemHealth.server_error_responses}
                helper={
                  systemHealth.server_error_responses === 0
                    ? "Zero 5xx errors since startup"
                    : "Inspect backend server logs"
                }
                badgeText={
                  typeof systemHealth.p95_latency_ms === "number"
                    ? `P95 ${systemHealth.p95_latency_ms} ms`
                    : "Unavailable"
                }
                accent={systemHealth.server_error_responses > 0 ? "error" : "success"}
                icon={<ShieldAlert className="h-4 w-4" />}
              />
            </div>

            {/* System Performance Monitoring Graph */}
            <SystemPerformanceMonitoringChart
              runtimeSeries={systemHealth.performance_series ?? []}
              docSeries={systemHealth.document_processing_series ?? []}
              avgLatencyMs={systemHealth.avg_latency_ms}
              p95LatencyMs={systemHealth.p95_latency_ms}
            />

            {/* Recent Extraction Failures */}
            <Card>
              <CardHeader className="border-b border-[#E3E8EF]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle>Document Processing &amp; Service Health</CardTitle>
                    <CardDescription>
                      Provider model: {systemHealth.ai_health.model} · Uptime since{" "}
                      {formatDateTime(systemHealth.uptime_started_at)}
                    </CardDescription>
                  </div>
                  <Badge tone={systemHealth.ai_health.configured ? "teal" : "warning"}>
                    {systemHealth.ai_health.configured ? "Provider Configured" : "Provider Missing"}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="pt-4">
                {systemHealth.recent_failed_extractions.length === 0 ? (
                  <p className="text-xs text-[#667085]">No failed document extraction runs recorded.</p>
                ) : (
                  <ul className="space-y-2 text-xs">
                    {systemHealth.recent_failed_extractions.map((f) => (
                      <li
                        key={f.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2]/60 px-3 py-2"
                      >
                        <div>
                          <p className="font-semibold text-[#17243A]">{f.title}</p>
                          <p className="text-[11px] text-[#667085]">{f.subtitle}</p>
                        </div>
                        <span className="text-[#667085] tabular-nums">{formatDateTime(f.created_at)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>

            {/* Filterable & Paginated Administrative Audit Trail */}
            <Card>
              <CardHeader className="border-b border-[#E3E8EF]">
                <div className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <CardTitle>Administrative Audit Trail</CardTitle>
                      <CardDescription>
                        Immutable, chronological record of sign-ins and governance actions.
                      </CardDescription>
                    </div>
                    {(auditSearch || auditActionFilter !== "all" || auditAdminFilter !== "all" || auditDateFrom || auditDateTo) ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setAuditSearch("");
                          setAuditActionFilter("all");
                          setAuditAdminFilter("all");
                          setAuditDateFrom("");
                          setAuditDateTo("");
                          setAuditPage(0);
                        }}
                      >
                        Reset Filters
                      </Button>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[#667085]" />
                      <input
                        type="text"
                        value={auditSearch}
                        onChange={(e) => {
                          setAuditSearch(e.target.value);
                          setAuditPage(0);
                        }}
                        placeholder="Search summary, actor, target..."
                        aria-label="Search audit logs"
                        className="h-9 rounded-xl border border-[#E3E8EF] bg-white pl-8 pr-3 text-xs focus:border-[#2563EB] focus:outline-none"
                      />
                    </div>
                    <select
                      aria-label="Filter audit logs by action"
                      value={auditActionFilter}
                      onChange={(e) => {
                        setAuditActionFilter(e.target.value);
                        setAuditPage(0);
                      }}
                      className="h-9 rounded-xl border border-[#E3E8EF] bg-white px-3 text-xs text-[#17243A] focus:border-[#2563EB] focus:outline-none"
                    >
                      <option value="all">All Actions</option>
                      {distinctAuditActions.map((act) => (
                        <option key={act} value={act}>
                          {act}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Filter audit logs by administrator"
                      value={auditAdminFilter}
                      onChange={(e) => {
                        setAuditAdminFilter(e.target.value);
                        setAuditPage(0);
                      }}
                      className="h-9 rounded-xl border border-[#E3E8EF] bg-white px-3 text-xs text-[#17243A] focus:border-[#2563EB] focus:outline-none"
                    >
                      <option value="all">All Administrators</option>
                      {distinctAuditAdmins.map((adm) => (
                        <option key={adm} value={adm}>
                          {adm}
                        </option>
                      ))}
                    </select>
                    <input
                      type="date"
                      aria-label="Audit logs from date"
                      value={auditDateFrom}
                      onChange={(e) => {
                        setAuditDateFrom(e.target.value);
                        setAuditPage(0);
                      }}
                      className="h-9 rounded-xl border border-[#E3E8EF] bg-white px-2.5 text-xs text-[#17243A] focus:border-[#2563EB] focus:outline-none"
                    />
                    <input
                      type="date"
                      aria-label="Audit logs to date"
                      value={auditDateTo}
                      onChange={(e) => {
                        setAuditDateTo(e.target.value);
                        setAuditPage(0);
                      }}
                      className="h-9 rounded-xl border border-[#E3E8EF] bg-white px-2.5 text-xs text-[#17243A] focus:border-[#2563EB] focus:outline-none"
                    />
                  </div>
                </div>
              </CardHeader>
              <CardContent className="pt-4">
                <DataTable
                  caption="Platform administrative audit trail"
                  columns={auditColumns}
                  rows={auditLogs}
                  rowKey={(l) => l.id}
                  emptyState={
                    <EmptyState
                      icon={ShieldAlert}
                      title="No audit events match these filters"
                      description="Clear filters or wait for administrative events to be recorded."
                    />
                  }
                />
                {auditTotal > 0 ? (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#E3E8EF] pt-3 text-xs text-[#667085]">
                    <span>
                      Total {auditTotal} audit event(s) · Page {auditPage + 1} of {auditTotalPages}
                    </span>
                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={auditPage === 0}
                        onClick={() => setAuditPage((p) => Math.max(0, p - 1))}
                      >
                        Previous
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={auditPage + 1 >= auditTotalPages}
                        onClick={() => setAuditPage((p) => p + 1)}
                      >
                        Next
                      </Button>
                    </div>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          </div>
        ) : null}
      </main>

      {/* Workspace Details Modal */}
      <BusinessDetailModal
        open={detailBusinessOpen}
        loading={detailBusinessLoading}
        detail={detailBusiness}
        onClose={() => setDetailBusinessOpen(false)}
        onToggleStatus={(bizId, name, nextStatus) => {
          setActionReason("");
          setConfirmAction({
            kind: "business",
            id: bizId,
            label: name,
            nextStatus,
          });
        }}
      />

      {/* Account Details Modal */}
      <UserDetailModal
        open={detailUserOpen}
        loading={detailUserLoading}
        detail={detailUser}
        currentAdminId={user?.id}
        onClose={() => setDetailUserOpen(false)}
        onToggleStatus={(userId, email, nextStatus) => {
          setActionReason("");
          setConfirmAction({
            kind: "user",
            id: userId,
            label: email,
            nextStatus,
          });
        }}
      />

      {/* Governance Action Confirmation Modal */}
      <Modal
        open={Boolean(confirmAction)}
        title={
          confirmAction
            ? `${confirmAction.nextStatus === "suspended" ? "Suspend" : "Activate"} ${
                confirmAction.kind === "user" ? "Account" : "Workspace"
              }?`
            : ""
        }
        description={
          confirmAction
            ? `This will immediately mark "${confirmAction.label}" as ${confirmAction.nextStatus} and record the event in the platform audit log.`
            : ""
        }
        onClose={() => {
          if (!actionPending) setConfirmAction(null);
        }}
        footer={
          <>
            <Button
              variant="secondary"
              disabled={actionPending}
              onClick={() => setConfirmAction(null)}
            >
              Cancel
            </Button>
            <Button
              variant={confirmAction?.nextStatus === "suspended" ? "danger" : "primary"}
              loading={actionPending}
              onClick={() => void handleConfirmStatusChange()}
            >
              {confirmAction?.nextStatus === "suspended"
                ? "Confirm Suspension"
                : "Confirm Activation"}
            </Button>
          </>
        }
      >
        <div>
          <label className="mb-1.5 block text-xs font-semibold text-[#17243A]">
            Audit Note (optional)
          </label>
          <input
            type="text"
            value={actionReason}
            onChange={(e) => setActionReason(e.target.value)}
            placeholder="e.g., Compliance review requested"
            className="w-full rounded-xl border border-[#E3E8EF] bg-[#F8FAFC] px-3 py-2 text-xs text-[#17243A] focus:border-[#2563EB] focus:bg-white focus:outline-none"
          />
        </div>
      </Modal>
    </div>
  );
}
