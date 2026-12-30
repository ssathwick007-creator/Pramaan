import { Menu, PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  NavLink,
  Outlet,
  useLocation,
  useNavigate,
  useOutletContext,
} from "react-router-dom";
import { GlobalHeaderControls } from "@/components/layout/GlobalHeaderControls";
import { Badge, BrandMark, ProductIcon, type ProductIconName } from "@/components/ui";
import { AgentLauncher } from "@/features/agent/AgentLauncher";
import { useAuth } from "@/features/auth/AuthContext";
import {
  fetchHealthStatus,
  getReadinessOverview,
  getTransactionDashboardAnalytics,
  listBusinessFollowUps,
} from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useNotifications, type AppNotificationItem } from "@/lib/notifications";
import type { HealthResponse } from "@/types/api";

interface NavItem {
  to: string;
  labelKey: string;
  fallbackLabel: string;
  iconName: ProductIconName;
}

interface NavGroup {
  headingKey: string;
  fallbackHeading: string;
  items: NavItem[];
}

export interface AppHealthContext {
  health: HealthResponse | null;
  healthError: string | null;
  healthLoading: boolean;
  refreshHealth: () => Promise<void>;
}

export function useAppHealth(): AppHealthContext {
  return useOutletContext<AppHealthContext>();
}

const NAV_GROUPS: NavGroup[] = [
  {
    headingKey: "nav.workspace",
    fallbackHeading: "Workspace",
    items: [
      {
        to: "/dashboard",
        labelKey: "nav.dashboard",
        fallbackLabel: "Dashboard",
        iconName: "dashboard",
      },
      {
        to: "/transactions",
        labelKey: "nav.transactions",
        fallbackLabel: "Transactions",
        iconName: "transactions",
      },
    ],
  },
  {
    headingKey: "nav.documentManagement",
    fallbackHeading: "Document Management",
    items: [
      {
        to: "/documents",
        labelKey: "nav.documents",
        fallbackLabel: "Evidence Documents",
        iconName: "documents",
      },
      {
        to: "/verification",
        labelKey: "nav.verification",
        fallbackLabel: "Document Verification",
        iconName: "verification",
      },
      {
        to: "/readiness",
        labelKey: "nav.readiness",
        fallbackLabel: "Missing Documents",
        iconName: "readiness",
      },
      {
        to: "/reports",
        labelKey: "nav.reports",
        fallbackLabel: "Reports",
        iconName: "reports",
      },
    ],
  },
  {
    headingKey: "nav.intelligence",
    fallbackHeading: "Intelligence",
    items: [
      {
        to: "/evidence-intelligence",
        labelKey: "nav.evidenceIntelligence",
        fallbackLabel: "Evidence Analysis",
        iconName: "intelligence",
      },
    ],
  },
  {
    headingKey: "nav.account",
    fallbackHeading: "Account",
    items: [
      {
        to: "/settings",
        labelKey: "nav.businessProfile",
        fallbackLabel: "Business Profile",
        iconName: "settings",
      },
    ],
  },
];

function resolveRouteMeta(pathname: string): { titleKey: string; fallbackTitle: string } {
  if (pathname.startsWith("/transactions")) {
    return { titleKey: "nav.transactions", fallbackTitle: "Transactions" };
  }
  if (pathname.startsWith("/documents")) {
    return { titleKey: "nav.documents", fallbackTitle: "Evidence Documents" };
  }
  if (pathname.startsWith("/verification")) {
    return { titleKey: "nav.verification", fallbackTitle: "Document Verification" };
  }
  if (pathname.startsWith("/evidence-intelligence")) {
    return { titleKey: "nav.evidenceIntelligence", fallbackTitle: "Evidence Analysis" };
  }
  if (pathname.startsWith("/readiness")) {
    return { titleKey: "nav.readiness", fallbackTitle: "Missing Documents" };
  }
  if (pathname.startsWith("/reports")) {
    return { titleKey: "nav.reports", fallbackTitle: "Reports" };
  }
  if (pathname.startsWith("/settings")) {
    return { titleKey: "nav.businessProfile", fallbackTitle: "Business Profile" };
  }
  return { titleKey: "nav.dashboard", fallbackTitle: "Dashboard" };
}

function extractTransactionContext(pathname: string): string | null {
  const match = pathname.match(
    /^\/(?:transactions|verification|evidence-intelligence|readiness|reports)\/([^/]+)/,
  );
  const candidate = match?.[1] ?? null;
  if (!candidate || candidate === "new") return null;
  return candidate;
}

export function AppShell() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, business, membershipRole, logout } = useAuth();
  const { t } = useI18n();
  const { setSourceNotifications } = useNotifications();

  const drawerRef = useRef<HTMLDialogElement>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);

  const routeMeta = resolveRouteMeta(location.pathname);
  const pageTitle = t(routeMeta.titleKey, routeMeta.fallbackTitle);
  const transactionContext = useMemo(
    () => extractTransactionContext(location.pathname),
    [location.pathname],
  );

  useEffect(() => {
    document.title = `${pageTitle} | PRAMAAN`;
  }, [pageTitle]);

  const refreshHealth = useCallback(async () => {
    setHealthLoading(true);
    try {
      const res = await fetchHealthStatus();
      setHealth(res);
      setHealthError(null);
    } catch (err: unknown) {
      setHealth(null);
      setHealthError(err instanceof Error ? err.message : "Backend unreachable");
    } finally {
      setHealthLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshHealth();
  }, [refreshHealth]);

  useEffect(() => {
    if (!business?.id) {
      setSourceNotifications([]);
      return;
    }

    let cancelled = false;
    Promise.allSettled([
      getReadinessOverview(),
      listBusinessFollowUps({ status: "pending", limit: 20 }),
      getTransactionDashboardAnalytics("30d"),
    ])
      .then(([readinessRes, followupsRes, analyticsRes]) => {
        if (cancelled) return;
        const generated: AppNotificationItem[] = [];

        if (followupsRes.status === "fulfilled") {
          for (const fu of followupsRes.value.items) {
            if (fu.is_overdue) {
              generated.push({
                id: `followup-overdue-${fu.id}-${fu.days_overdue}`,
                title: `Overdue follow-up · ${fu.transaction_code}`,
                description: `${fu.subject} (${fu.days_overdue}d overdue · ${fu.buyer_name}).`,
                timestamp: fu.next_reminder_date ?? fu.followup_date,
                tone: "error",
                targetUrl: `/transactions/${fu.transaction_id}`,
              });
            } else if (fu.next_reminder_date) {
              generated.push({
                id: `followup-due-${fu.id}-${fu.next_reminder_date}`,
                title: `Follow-up reminder · ${fu.transaction_code}`,
                description: `${fu.subject} · Reminder ${fu.next_reminder_date} (${fu.buyer_name}).`,
                timestamp: fu.next_reminder_date,
                tone: "warning",
                targetUrl: `/transactions/${fu.transaction_id}`,
              });
            }
          }
        }

        if (analyticsRes.status === "fulfilled") {
          const failedDocs = analyticsRes.value.document_processing.failed;
          if (failedDocs > 0) {
            generated.push({
              id: `docs-failed-${failedDocs}`,
              title: `${failedDocs} document extraction${failedDocs === 1 ? "" : "s"} failed`,
              description: "Review failed files in Document Centre or upload clearer scans.",
              timestamp: new Date().toISOString(),
              tone: "error",
              targetUrl: "/documents",
            });
          }
        }

        if (readinessRes.status === "fulfilled") {
          for (const item of readinessRes.value.items) {
            if (item.verification_is_stale) {
              generated.push({
                id: `stale-${item.transaction_id}-${item.assessed_at}`,
                title: `Verification outdated · ${item.transaction_code}`,
                description: `${item.buyer_name} documents changed after the last verification run.`,
                timestamp: item.latest_recorded_at ?? item.assessed_at,
                tone: "warning",
                targetUrl: `/transactions/${item.transaction_id}`,
              });
            } else if (item.readiness_status === "ACTION_REQUIRED") {
              generated.push({
                id: `action-${item.transaction_id}-${item.discrepancy_count}`,
                title: `Discrepancy requires review · ${item.transaction_code}`,
                description: item.headline || `${item.discrepancy_count} finding(s) detected for ${item.buyer_name}.`,
                timestamp: item.latest_recorded_at ?? item.assessed_at,
                tone: "error",
                targetUrl: `/readiness/${item.transaction_id}`,
              });
            } else if (item.readiness_status === "INSUFFICIENT_INFORMATION") {
              generated.push({
                id: `missing-${item.transaction_id}-${item.missing_evidence_count}`,
                title: `Missing evidence · ${item.transaction_code}`,
                description: item.headline || `${item.missing_evidence_count} item(s) still missing for ${item.buyer_name}.`,
                timestamp: item.latest_recorded_at ?? item.assessed_at,
                tone: "info",
                targetUrl: `/transactions/${item.transaction_id}`,
              });
            }
          }
        }

        setSourceNotifications(generated.slice(0, 15));
      })
      .catch(() => {
        if (!cancelled) setSourceNotifications([]);
      });

    return () => {
      cancelled = true;
    };
  }, [business?.id, setSourceNotifications]);

  const openMobileDrawer = () => {
    const dialog = drawerRef.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
    }
  };

  const closeMobileDrawer = () => {
    const dialog = drawerRef.current;
    if (dialog?.open) {
      dialog.close();
    }
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await logout();
      setSourceNotifications([]);
      navigate("/login", { replace: true });
    } finally {
      setSigningOut(false);
    }
  };

  const renderNavGroups = (compact: boolean, onItemClick?: () => void) => (
    <div className="space-y-5">
      {NAV_GROUPS.map((group) => (
        <div key={group.headingKey}>
          {!compact ? (
            <p className="mb-2 px-3 text-[11px] font-bold uppercase tracking-[0.11em] text-[#64748B]">
              {t(group.headingKey, group.fallbackHeading)}
            </p>
          ) : null}
          <ul className="space-y-1">
            {group.items.map((item) => {
              const label = t(item.labelKey, item.fallbackLabel);
              return (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    onClick={onItemClick}
                    title={compact ? label : undefined}
                    className={({ isActive }) =>
                      `group flex items-center ${compact ? "justify-center px-2" : "gap-3 px-3"} h-11 rounded-xl text-[13px] transition-all duration-150 ${
                        isActive
                          ? "bg-[#EDF5FC] text-[#2563EB] font-bold border border-[#DBEAFE] shadow-[0_1px_2px_rgba(37,99,235,0.06)]"
                          : "text-[#475569] font-medium border border-transparent hover:bg-[#F5F9FE] hover:text-[#172B4D]"
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <span
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors ${
                            isActive
                              ? "bg-[#DBEAFE] text-[#2563EB]"
                              : "bg-transparent group-hover:bg-[#EDF5FC]"
                          }`}
                        >
                          <ProductIcon
                            name={item.iconName}
                            className="h-[20px] w-[20px]"
                            tone={isActive ? "on-light" : "on-light-muted"}
                          />
                        </span>
                        {!compact ? <span className="truncate">{label}</span> : null}
                      </>
                    )}
                  </NavLink>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );

  return (
    <div className="flex min-h-dvh bg-[#F5F9FE] text-[#172B4D]">
      {/* Desktop Light Collapsible Sidebar */}
      <aside
        aria-label="Primary navigation"
        className={`hidden lg:flex lg:flex-col lg:shrink-0 border-r border-[#E2EAF3] bg-white transition-[width] duration-200 ${
          sidebarCollapsed ? "lg:w-[82px]" : "lg:w-[260px]"
        }`}
      >
        <div
          className={`flex h-16 items-center border-b border-[#E2EAF3] ${
            sidebarCollapsed ? "justify-center px-2" : "justify-between px-4"
          }`}
        >
          <BrandMark theme="dark" compact={sidebarCollapsed} />
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            aria-label={sidebarCollapsed ? "Expand navigation" : "Collapse navigation"}
            aria-expanded={!sidebarCollapsed}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#64748B] hover:bg-[#EDF5FC] hover:text-[#2563EB] transition-colors cursor-pointer"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
            ) : (
              <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>

        <nav
          aria-label="Sidebar navigation"
          className="flex-1 overflow-y-auto px-3 py-5"
        >
          {renderNavGroups(sidebarCollapsed)}
        </nav>
      </aside>

      {/* Mobile Navigation Drawer */}
      <dialog
        ref={drawerRef}
        aria-label="Mobile navigation drawer"
        onClick={(e) => {
          if (e.target === drawerRef.current) {
            closeMobileDrawer();
          }
        }}
        className="m-0 h-dvh max-h-dvh w-[280px] max-w-[85vw] border-r border-[#E2EAF3] bg-white p-0 text-[#172B4D] shadow-2xl backdrop:bg-[#172B4D]/35 backdrop:backdrop-blur-[2px] lg:hidden"
      >
        <div className="flex h-full flex-col">
          <div className="flex h-16 items-center justify-between border-b border-[#E2EAF3] px-4">
            <BrandMark theme="dark" />
            <button
              type="button"
              onClick={closeMobileDrawer}
              aria-label="Close navigation menu"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-[#64748B] hover:bg-[#EDF5FC] hover:text-[#172B4D] cursor-pointer"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          <nav aria-label="Mobile navigation" className="flex-1 overflow-y-auto px-3 py-5">
            {renderNavGroups(false, closeMobileDrawer)}
          </nav>
        </div>
      </dialog>

      {/* Main Content Workspace */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-[#E2EAF3] bg-white/95 px-4 sm:px-6 lg:px-8 backdrop-blur-sm">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={openMobileDrawer}
              aria-label="Open navigation menu"
              className="inline-flex h-9.5 w-9.5 items-center justify-center rounded-xl border border-[#E2EAF3] bg-white text-[#172B4D] hover:bg-[#F5F9FE] lg:hidden cursor-pointer"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>

            <div className="lg:hidden">
              <BrandMark theme="dark" compact />
            </div>

            <div className="flex min-w-0 items-center gap-2.5">
              <h1 className="truncate text-base sm:text-lg font-extrabold tracking-[-0.015em] text-[#172B4D]">
                {pageTitle}
              </h1>
              {business?.business_name ? (
                <Badge tone="neutral" className="hidden sm:inline-flex">
                  {business.business_name}
                </Badge>
              ) : null}
            </div>
          </div>

          <GlobalHeaderControls
            userName={user?.full_name}
            userEmail={user?.email}
            businessName={business?.business_name}
            roleLabel={membershipRole}
            gstin={business?.gstin}
            settingsTo="/settings"
            onSignOut={() => void handleSignOut()}
            signingOut={signingOut}
          />
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <Outlet
            context={
              {
                health,
                healthError,
                healthLoading,
                refreshHealth,
              } satisfies AppHealthContext
            }
          />
        </main>
      </div>

      <AgentLauncher transactionId={transactionContext ?? undefined} />
    </div>
  );
}
