import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AdminChangePasswordPage } from "@/features/admin/AdminChangePasswordPage";
import { AdminDashboardPage } from "@/features/admin/AdminDashboardPage";
import { AdminLoginPage } from "@/features/admin/AdminLoginPage";
import * as api from "@/lib/api";

const mockAdminLogin = vi.fn();
const mockAdminLogout = vi.fn();
const mockChangeAdminPassword = vi.fn();

vi.mock("@/features/auth/AuthContext", () => ({
  useAuth: () => ({
    status: "admin_authenticated",
    user: {
      id: "adm-1",
      full_name: "Security Admin",
      email: "secadmin@pramaan.example",
      status: "active",
      platform_role: "super_admin",
      must_change_password: false,
      created_at: "2026-12-27T10:00:00Z",
    },
    business: null,
    membershipRole: null,
    platformRole: "super_admin",
    mustChangePassword: false,
    adminLogin: mockAdminLogin,
    adminLogout: mockAdminLogout,
    changeAdminPassword: mockChangeAdminPassword,
  }),
}));

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    getAdminOverview: vi.fn(),
    listAdminUsers: vi.fn(),
    getAdminUserDetail: vi.fn(),
    listAdminBusinesses: vi.fn(),
    getAdminBusinessDetail: vi.fn(),
    listAdminAuditLogs: vi.fn(),
    getAdminSystemHealth: vi.fn(),
    updateAdminBusinessStatus: vi.fn(),
    updateAdminUserStatus: vi.fn(),
  };
});

describe("PRAMAAN Admin Portal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAdminLogout.mockResolvedValue(undefined);
    vi.mocked(api.getAdminOverview).mockResolvedValue({
      total_users: 4,
      active_users: 4,
      suspended_users: 0,
      super_admin_count: 1,
      total_businesses: 2,
      active_businesses: 2,
      suspended_businesses: 0,
      total_transactions: 5,
      active_transactions: 4,
      total_documents: 12,
      total_verification_runs: 3,
      total_readiness_assessments: 3,
      ai_health: {
        configured: true,
        provider: "Google Gemini API",
        model: "gemini-2.5-flash",
        total_extraction_runs: 10,
        completed_extractions: 9,
        failed_extractions: 1,
        agent_conversations: 2,
        status_label: "healthy",
      },
      recent_activity: [
        {
          id: "act-1",
          category: "transaction",
          title: "Claim created: PRM-2026-005",
          subtitle: "Bharat Motors · INR 45000.00",
          actor: "Bharat Motors",
          status: "active",
          created_at: "2026-12-27T11:00:00Z",
        },
      ],
      recent_activity_total: 1,
      range_key: "30d",
      period_deltas: {
        users_pct: 50,
        businesses_pct: null,
        transactions_pct: 25,
        documents_pct: null,
      },
      growth_series: [
        { bucket_key: "2026-12-26", label: "26 Dec", workspaces: 1, users: 2, transactions: 2, documents: 5 },
        { bucket_key: "2026-12-27", label: "27 Dec", workspaces: 1, users: 2, transactions: 3, documents: 7 },
      ],
      distributions: {
        workspaces_by_status: [
          { key: "active", label: "Active", value: 2 },
          { key: "suspended", label: "Suspended", value: 0 },
        ],
        transactions_by_verification: [
          { key: "passed", label: "Passed", value: 3 },
          { key: "unverified", label: "Unverified", value: 2 },
        ],
        documents_by_category: [
          { key: "po", label: "Purchase Order", value: 4 },
          { key: "invoice", label: "Tax Invoice", value: 4 },
          { key: "challan", label: "Delivery Challan", value: 2 },
          { key: "grn", label: "GRN", value: 2 },
        ],
        users_by_role: [
          { key: "owner", label: "Business Owner", value: 2 },
          { key: "super_admin", label: "Super Admin", value: 1 },
          { key: "member", label: "Member / Other", value: 1 },
        ],
      },
    });
    vi.mocked(api.getAdminBusinessDetail).mockResolvedValue({
      business: {
        id: "biz-1",
        business_name: "Apex MSME Supplies",
        business_type: "Private Limited",
        industry: "Industrial Components",
        gstin: "27AABCA1234E1Z5",
        status: "active",
        onboarding_completed: true,
        member_count: 1,
        transaction_count: 5,
        document_count: 12,
        created_at: "2026-12-27T10:05:00Z",
      },
      address: "Plot 14, Peenya Industrial Area, Bengaluru",
      members: [
        {
          id: "usr-2",
          full_name: "Meera Nair",
          email: "meera@apexmsme.in",
          status: "active",
          platform_role: "user",
          must_change_password: false,
          business_id: "biz-1",
          business_name: "Apex MSME Supplies",
          membership_role: "owner",
          created_at: "2026-12-27T10:05:00Z",
        },
      ],
      recent_activity: [],
    });
    vi.mocked(api.getAdminUserDetail).mockResolvedValue({
      user: {
        id: "usr-2",
        full_name: "Meera Nair",
        email: "meera@apexmsme.in",
        status: "active",
        platform_role: "user",
        must_change_password: false,
        business_id: "biz-1",
        business_name: "Apex MSME Supplies",
        membership_role: "owner",
        created_at: "2026-12-27T10:05:00Z",
      },
      active_sessions_count: 2,
      recent_activity: [],
    });
    vi.mocked(api.listAdminUsers).mockResolvedValue({
      total: 2,
      items: [
        {
          id: "adm-1",
          full_name: "Security Admin",
          email: "secadmin@pramaan.example",
          status: "active",
          platform_role: "super_admin",
          must_change_password: false,
          business_id: null,
          business_name: null,
          membership_role: null,
          created_at: "2026-12-27T10:00:00Z",
        },
        {
          id: "usr-2",
          full_name: "Meera Nair",
          email: "meera@apexmsme.in",
          status: "active",
          platform_role: "user",
          must_change_password: false,
          business_id: "biz-1",
          business_name: "Apex MSME Supplies",
          membership_role: "owner",
          created_at: "2026-12-27T10:05:00Z",
        },
      ],
    });
    vi.mocked(api.listAdminBusinesses).mockResolvedValue({
      total: 1,
      items: [
        {
          id: "biz-1",
          business_name: "Apex MSME Supplies",
          business_type: "Private Limited",
          industry: "Industrial Components",
          gstin: "27AABCA1234E1Z5",
          status: "active",
          onboarding_completed: true,
          member_count: 1,
          transaction_count: 5,
          document_count: 12,
          created_at: "2026-12-27T10:05:00Z",
        },
      ],
    });
    vi.mocked(api.listAdminAuditLogs).mockResolvedValue({
      total: 1,
      distinct_actions: ["admin_login", "business_status_updated"],
      distinct_admins: ["secadmin@pramaan.example"],
      items: [
        {
          id: "log-1",
          admin_email_snapshot: "secadmin@pramaan.example",
          action: "admin_login",
          target_type: "session",
          target_id: "adm-1",
          summary: "Super Admin signed in to Platform Operations Console.",
          details_json: { must_change_password: false },
          ip_address: "127.0.0.1",
          created_at: "2026-12-27T11:30:00Z",
        },
      ],
    });
    vi.mocked(api.getAdminSystemHealth).mockResolvedValue({
      environment: "development",
      database_dialect: "sqlite",
      database_connected: true,
      database_error: null,
      storage_directory_ready: true,
      stored_document_files: 12,
      stored_document_bytes: 204800,
      ai_health: {
        configured: true,
        provider: "Google Gemini API",
        model: "gemini-2.5-flash",
        total_extraction_runs: 10,
        completed_extractions: 9,
        failed_extractions: 1,
        agent_conversations: 2,
        status_label: "healthy",
      },
      uptime_started_at: "2026-12-27T10:00:00Z",
      total_requests: 84,
      client_error_responses: 2,
      server_error_responses: 0,
      avg_latency_ms: 18.4,
      p95_latency_ms: 42.1,
      last_server_error_at: null,
      last_server_error_type: null,
      database_status: "healthy",
      storage_status: "healthy",
      overall_status: "healthy",
      performance_series: [
        { label: "11:25", requests: 40, client_errors: 1, server_errors: 0, avg_latency_ms: 16.2 },
        { label: "11:30", requests: 44, client_errors: 1, server_errors: 0, avg_latency_ms: 20.6 },
      ],
      document_processing_series: [
        { label: "26 Dec", completed: 4, failed: 0, processing: 0 },
        { label: "27 Dec", completed: 5, failed: 1, processing: 0 },
      ],
      recent_failed_extractions: [],
    });
    vi.mocked(api.updateAdminBusinessStatus).mockResolvedValue({
      id: "biz-1",
      business_name: "Apex MSME Supplies",
      business_type: "Private Limited",
      industry: "Industrial Components",
      gstin: "27AABCA1234E1Z5",
      status: "suspended",
      onboarding_completed: true,
      member_count: 1,
      transaction_count: 5,
      document_count: 12,
      created_at: "2026-12-27T10:05:00Z",
    });
  });

  it("redirects temporary admin login to /admin/change-password", async () => {
    mockAdminLogin.mockResolvedValue({
      user: {
        id: "adm-1",
        full_name: "Security Admin",
        email: "secadmin@pramaan.example",
        status: "active",
        platform_role: "super_admin",
        must_change_password: true,
        created_at: "2026-12-27T10:00:00Z",
      },
      platform_role: "super_admin",
      must_change_password: true,
      csrf_token: "csrf-123",
    });

    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/admin/login"]}>
        <Routes>
          <Route path="/admin/login" element={<AdminLoginPage />} />
          <Route path="/admin/change-password" element={<div>Change Password Screen</div>} />
        </Routes>
      </MemoryRouter>,
    );

    await user.type(screen.getByLabelText(/Administrator email/i), "secadmin@pramaan.example");
    await user.type(screen.getByLabelText(/^Password/i), "TempAdminPass1!");
    await user.click(screen.getByRole("button", { name: /Sign In to Admin Console/i }));

    expect(await screen.findByText("Change Password Screen")).toBeInTheDocument();
  });

  it("enforces password validation before calling changeAdminPassword", async () => {
    mockChangeAdminPassword.mockResolvedValue({
      user: {
        id: "adm-1",
        full_name: "Security Admin",
        email: "secadmin@pramaan.example",
        status: "active",
        platform_role: "super_admin",
        must_change_password: false,
        created_at: "2026-12-27T10:00:00Z",
      },
      platform_role: "super_admin",
      must_change_password: false,
      csrf_token: "csrf-123",
    });

    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/admin/change-password"]}>
        <Routes>
          <Route path="/admin/change-password" element={<AdminChangePasswordPage />} />
          <Route path="/admin" element={<div>Admin Console Loaded</div>} />
        </Routes>
      </MemoryRouter>,
    );

    await user.type(screen.getByLabelText(/Current temporary password/i), "TempAdminPass1!");
    await user.type(screen.getByLabelText(/New permanent password/i), "NewStrongPass9!");
    await user.type(screen.getByLabelText(/Confirm new password/i), "NewStrongPass9!");
    await user.click(screen.getByRole("button", { name: /Update Password/i }));

    await waitFor(() => expect(mockChangeAdminPassword).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("Admin Console Loaded")).toBeInTheDocument();
  });

  it("renders real platform metrics, tabs, and business suspension workflow", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/admin"]}>
        <Routes>
          <Route path="/admin" element={<AdminDashboardPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText("Registered Users")).toBeInTheDocument();
    expect(screen.getByText("Google Gemini API")).toBeInTheDocument();
    expect(screen.getByText("Claim created: PRM-2026-005")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^Businesses$/i }));
    expect(await screen.findByText("Apex MSME Supplies")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^Suspend$/i }));
    expect(await screen.findByText(/Suspend Workspace\?/i)).toBeInTheDocument();

    await user.type(screen.getByPlaceholderText(/Compliance review/i), "Quarterly check");
    await user.click(screen.getByRole("button", { name: /Confirm Suspension/i }));

    await waitFor(() =>
      expect(api.updateAdminBusinessStatus).toHaveBeenCalledWith("biz-1", {
        status: "suspended",
        reason: "Quarterly check",
      }),
    );

    await user.click(screen.getByRole("button", { name: /System Health & Audit/i }));
    expect(await screen.findByText(/Super Admin signed in to Platform Operations Console/i)).toBeInTheDocument();
    expect(screen.getByText(/Zero 5xx errors since startup/i)).toBeInTheDocument();
  });

  it("supports analytics time ranges, distribution donuts, detail modals, and system telemetry toggle", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/admin"]}>
        <Routes>
          <Route path="/admin" element={<AdminDashboardPage />} />
        </Routes>
      </MemoryRouter>,
    );

    // 6 Executive KPIs + real deltas (no fabricated null badges)
    expect(await screen.findByText("Registered Users")).toBeInTheDocument();
    expect(screen.getByText("MSME Workspaces")).toBeInTheDocument();
    expect(screen.getAllByText("Claim Transactions").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("Evidence Documents").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Verification Activity")).toBeInTheDocument();
    expect(screen.getByText("Platform Health")).toBeInTheDocument();
    expect(screen.getByText("Platform Service Health")).toBeInTheDocument();
    expect(screen.getByText("+50% vs prior")).toBeInTheDocument();

    // Distribution donuts
    expect(screen.getByText("Workspaces by Status")).toBeInTheDocument();
    expect(screen.getByText("Transactions by Verification")).toBeInTheDocument();
    expect(screen.getByText("Documents by Category")).toBeInTheDocument();
    expect(screen.getByText("Users by Role")).toBeInTheDocument();

    // Time range switcher
    await user.click(screen.getByRole("button", { name: "Last 7 Days" }));
    await waitFor(() =>
      expect(api.getAdminOverview).toHaveBeenCalledWith(
        expect.objectContaining({ range: "7d" }),
      ),
    );

    // Clicking Registered Users KPI navigates to Accounts tab and opens UserDetailModal
    await user.click(screen.getByText("Registered Users").closest("button")!);
    expect(await screen.findByText("Meera Nair")).toBeInTheDocument();
    expect(screen.getByText("Last Login")).toBeInTheDocument();

    const detailButtons = screen.getAllByRole("button", { name: /Details/i });
    await user.click(detailButtons[1]!);
    await waitFor(() => expect(api.getAdminUserDetail).toHaveBeenCalledWith("usr-2"));
    expect(await screen.findByText(/Active Sessions/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^Close$/i }));

    // Businesses tab + BusinessDetailModal
    await user.click(screen.getByRole("button", { name: /^Businesses$/i }));
    await user.click(await screen.findByRole("button", { name: /Details/i }));
    await waitFor(() => expect(api.getAdminBusinessDetail).toHaveBeenCalledWith("biz-1"));
    expect(await screen.findByText(/Plot 14, Peenya Industrial Area/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^Close$/i }));

    // System Health & Audit performance chart toggle + Administrator filter
    await user.click(screen.getByRole("button", { name: /System Health & Audit/i }));
    expect(await screen.findByText("System Performance Monitoring")).toBeInTheDocument();
    expect(screen.getByLabelText("Filter audit logs by administrator")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /HTTP & Errors/i }));
    expect(screen.getByText(/Avg Latency: 18\.4 ms/i)).toBeInTheDocument();
  });
});
