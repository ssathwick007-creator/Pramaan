import {
  Activity,
  CheckCircle2,
  FileCheck2,
  FileText,
  FolderKanban,
  LayoutDashboard,
  LogIn,
  Menu,
  ShieldCheck,
  Sparkles,
  UserCircle2,
  X,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useOutletContext } from "react-router-dom";
import { Badge, BrandMark } from "@/components/ui";
import { fetchHealthStatus } from "@/lib/api";
import type { HealthResponse } from "@/types/api";

interface NavItem {
  label: string;
  to: string;
  icon: LucideIcon;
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

const NAV_ITEMS: NavItem[] = [
  { label: "Dashboard", to: "/dashboard", icon: LayoutDashboard },
  { label: "Transactions", to: "/transactions", icon: FolderKanban },
  { label: "Documents", to: "/documents", icon: FileText },
  { label: "Verification", to: "/verification", icon: ShieldCheck },
  { label: "Evidence Intelligence", to: "/evidence-intelligence", icon: Sparkles },
  { label: "Readiness", to: "/readiness", icon: CheckCircle2 },
  { label: "Reports", to: "/reports", icon: FileCheck2 },
];

const ROUTE_TITLES: Record<string, string> = {
  "/dashboard": "Dashboard",
  "/transactions": "Transactions",
  "/documents": "Documents",
  "/verification": "Cross-Document Verification",
  "/evidence-intelligence": "Evidence Intelligence",
  "/readiness": "Evidence Readiness",
  "/reports": "Reports",
};

export function AppShell() {
  const location = useLocation();
  const drawerRef = useRef<HTMLDialogElement>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);

  const pageTitle = ROUTE_TITLES[location.pathname] ?? "Workspace";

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

  const openDrawer = () => {
    const dialog = drawerRef.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
      setDrawerOpen(true);
    }
  };

  const closeDrawer = () => {
    const dialog = drawerRef.current;
    if (dialog?.open) {
      dialog.close();
    }
    setDrawerOpen(false);
  };

  const renderNavLinks = (onNavigate?: () => void) => (
    <ul className="space-y-1">
      {NAV_ITEMS.map(({ label, to, icon: Icon }) => (
        <li key={to}>
          <NavLink
            to={to}
            onClick={onNavigate}
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition-colors ${
                isActive
                  ? "bg-white/15 text-white shadow-xs"
                  : "text-white/75 hover:bg-white/10 hover:text-white"
              }`
            }
          >
            <Icon className="h-4.5 w-4.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{label}</span>
          </NavLink>
        </li>
      ))}
    </ul>
  );

  const renderUserProfile = (onNavigate?: () => void) => (
    <div className="border-t border-white/12 pt-4">
      <div className="flex items-center gap-3 rounded-xl bg-white/8 px-3 py-2.5">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#168C83] text-white">
          <UserCircle2 className="h-5 w-5" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-white">MSME Supplier</p>
          <p className="truncate text-xs text-white/70">Auth wired in Phase 2</p>
        </div>
      </div>
      <div className="mt-2.5 flex gap-2">
        <Link
          to="/login"
          onClick={onNavigate}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-white/90 hover:bg-white/12"
        >
          <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
          Sign in UI
        </Link>
        <Link
          to="/register"
          onClick={onNavigate}
          className="inline-flex flex-1 items-center justify-center rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-white/90 hover:bg-white/12"
        >
          Register UI
        </Link>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh bg-[#F5F7FA] text-[#0F172A] lg:grid lg:grid-cols-[264px_1fr]">
      <a
        href="#main-content"
        className="visually-hidden fixed left-3 top-3 z-50 rounded-lg bg-[#142B55] px-4 py-2 text-sm font-semibold text-white shadow-lg"
      >
        Skip to main content
      </a>

      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:justify-between bg-[#142B55] px-4 py-5 text-white sticky top-0 h-dvh overflow-y-auto">
        <div className="space-y-6">
          <div className="px-2">
            <Link to="/dashboard" className="inline-block rounded-lg">
              <BrandMark theme="light" />
            </Link>
          </div>
          <nav aria-label="Primary">{renderNavLinks()}</nav>
        </div>
        {renderUserProfile()}
      </aside>

      {/* Mobile Navigation Drawer */}
      <dialog
        ref={drawerRef}
        id="mobile-nav-drawer"
        aria-label="Primary navigation"
        onClose={() => setDrawerOpen(false)}
        onClick={(event) => {
          if (event.target === drawerRef.current) {
            closeDrawer();
          }
        }}
        className="m-0 h-dvh max-h-none w-72 max-w-[85dvw] border-0 bg-[#142B55] p-0 text-white backdrop:bg-slate-950/50 lg:hidden"
      >
        <div className="flex h-full flex-col justify-between overflow-y-auto px-4 py-5">
          <div className="space-y-6">
            <div className="flex items-center justify-between px-1">
              <BrandMark theme="light" />
              <button
                type="button"
                onClick={closeDrawer}
                aria-label="Close navigation menu"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-white/80 hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <nav aria-label="Mobile">{renderNavLinks(closeDrawer)}</nav>
          </div>
          {renderUserProfile(closeDrawer)}
        </div>
      </dialog>

      {/* Main Column */}
      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-20 flex min-h-16 items-center justify-between gap-4 border-b border-[#E2E8F0] bg-white/95 px-4 backdrop-blur-xs sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={openDrawer}
              aria-label="Open navigation menu"
              aria-expanded={drawerOpen}
              aria-controls="mobile-nav-drawer"
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#E2E8F0] text-[#142B55] hover:bg-[#F8FAFC] lg:hidden cursor-pointer"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-[#0F172A]">{pageTitle}</p>
              <p className="hidden truncate text-xs text-[#475569] sm:block">
                Payment Evidence Intelligence Workspace
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {health?.status === "ok" ? (
              <Badge tone="teal">
                <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                <span>API Connected</span>
              </Badge>
            ) : healthError ? (
              <Badge tone="red">
                <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                <span>API Offline</span>
              </Badge>
            ) : (
              <Badge tone="neutral">Checking API…</Badge>
            )}
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-6xl">
            <Outlet context={{ health, healthError, healthLoading, refreshHealth } satisfies AppHealthContext} />
          </div>
        </main>
      </div>
    </div>
  );
}
