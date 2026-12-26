import { Activity, Database, FolderKanban, RefreshCw, ShieldCheck, Sparkles } from "lucide-react";
import { Link } from "react-router-dom";
import { useAppHealth } from "@/components/layout/AppShell";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui";
import { getApiBaseUrl } from "@/lib/api";

function formatUtcTimestamp(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) {
    return isoTimestamp;
  }
  return `${date.toLocaleString("en-GB", {
    timeZone: "UTC",
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  })} UTC`;
}

export function DashboardPage() {
  const { health, healthError: error, healthLoading: loading, refreshHealth } = useAppHealth();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-[-0.02em] text-[#0F172A]">
            PRAMAAN Command Overview
          </h1>
          <p className="mt-1 text-sm text-[#475569]">
            Phase 1 foundation active — live backend connectivity and navigation shell ready for
            domain modules.
          </p>
        </div>
        <Badge tone="navy">Phase 1 Foundation</Badge>
      </div>

      {/* Live Backend Health Verification Card */}
      <Card>
        <CardHeader className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Activity className="h-4.5 w-4.5 text-[#168C83]" aria-hidden="true" />
              Backend &amp; SQLite Health Check
            </CardTitle>
            <CardDescription>
              Live request to <code className="font-mono text-xs">/api/v1/health</code> via{" "}
              <span className="font-medium text-[#0F172A]">{getApiBaseUrl()}</span>
            </CardDescription>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void refreshHealth()}
            disabled={loading}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
            <span>{loading ? "Checking…" : "Re-check health"}</span>
          </Button>
        </CardHeader>
        <CardContent>
          {health ? (
            <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
                <dt className="text-xs font-semibold uppercase tracking-wider text-[#475569]">
                  API Status
                </dt>
                <dd className="mt-2">
                  <Badge tone={health.status === "ok" ? "teal" : "red"}>
                    {health.status.toUpperCase()}
                  </Badge>
                </dd>
              </div>
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
                <dt className="text-xs font-semibold uppercase tracking-wider text-[#475569]">
                  Service
                </dt>
                <dd className="mt-2 text-sm font-bold text-[#0F172A] tabular-nums">
                  {health.service} <span className="text-[#475569]">v{health.version}</span>
                </dd>
              </div>
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
                <dt className="text-xs font-semibold uppercase tracking-wider text-[#475569]">
                  Database
                </dt>
                <dd className="mt-2 flex items-center gap-2 text-sm font-bold text-[#0F172A]">
                  <Database className="h-4 w-4 text-[#168C83]" aria-hidden="true" />
                  <span>
                    {health.database.dialect} ({health.database.connected ? "connected" : "error"})
                  </span>
                </dd>
              </div>
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
                <dt className="text-xs font-semibold uppercase tracking-wider text-[#475569]">
                  Last Verified (UTC)
                </dt>
                <dd className="mt-2 text-xs font-semibold text-[#334155] tabular-nums">
                  {formatUtcTimestamp(health.timestamp)}
                </dd>
              </div>
            </dl>
          ) : error ? (
            <div
              role="alert"
              className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-4 text-sm text-[#991B1B]"
            >
              <p className="font-bold">Backend health check failed</p>
              <p className="mt-1">{error}</p>
            </div>
          ) : (
            <p className="text-sm text-[#475569]">Contacting FastAPI health endpoint…</p>
          )}
        </CardContent>
      </Card>

      {/* Phase 1 Navigation Quick Links (Zero Fake KPIs) */}
      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardContent className="space-y-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#142B55]/8 text-[#142B55]">
              <FolderKanban className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 className="text-base font-bold text-[#0F172A]">Transactions &amp; Documents</h2>
            <p className="text-sm text-[#475569]">
              Case workspace for purchase orders, tax invoices, delivery challans, and correspondence.
            </p>
            <Link
              to="/transactions"
              className="inline-block text-sm font-bold text-[#2563EB] hover:underline"
            >
              Open Transactions route →
            </Link>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#168C83]/12 text-[#168C83]">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 className="text-base font-bold text-[#0F172A]">Verification &amp; Readiness</h2>
            <p className="text-sm text-[#475569]">
              Deterministic Python rule checks and transparent evidence completeness scoring.
            </p>
            <Link
              to="/verification"
              className="inline-block text-sm font-bold text-[#2563EB] hover:underline"
            >
              Open Verification route →
            </Link>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#2563EB]/10 text-[#2563EB]">
              <Sparkles className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 className="text-base font-bold text-[#0F172A]">Evidence Intelligence</h2>
            <p className="text-sm text-[#475569]">
              Citation-grounded gap analysis and structured dossier reporting for MSME teams.
            </p>
            <Link
              to="/evidence-intelligence"
              className="inline-block text-sm font-bold text-[#2563EB] hover:underline"
            >
              Open Intelligence route →
            </Link>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
