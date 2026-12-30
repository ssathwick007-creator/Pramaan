import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { DashboardPage } from "@/pages/DashboardPage";
import { RecentTransactionsCard } from "@/features/dashboard/RecentTransactionsCard";
import * as api from "@/lib/api";
import type { ReadinessOverviewItem, TransactionSummary } from "@/types/api";

vi.mock("@/components/layout/AppShell", () => ({
  useAppHealth: () => ({
    healthError: null,
    refreshHealth: vi.fn(),
  }),
}));

vi.mock("@/features/auth/AuthContext", () => ({
  useAuth: () => ({
    membershipRole: "owner",
    user: { id: "u-1", full_name: "Supplier Owner", email: "owner@example.com" },
    business: {
      id: "b-1",
      business_name: "Apex Precision Works",
      business_type: "Manufacturing",
      industry: "Engineering",
      gstin: "27AABCA1234F1Z5",
      address: "Pune, India",
    },
  }),
}));

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    getTransactionDashboardAnalytics: vi.fn(),
    getReadinessOverview: vi.fn(),
    getRiskRadar: vi.fn(),
  };
});

function makeTxn(overrides: Partial<TransactionSummary> & { id: string; transaction_code: string }): TransactionSummary {
  return {
    title: `Case ${overrides.transaction_code}`,
    buyer_name: "Bharat Heavy Components Ltd.",
    po_number: "PO-2026-01",
    invoice_number: "INV-2026-01",
    invoice_date: "2026-10-10",
    claimed_amount: "125000.00",
    currency: "INR",
    payment_due_date: null,
    status: "active",
    evidence_docs_present: 4,
    verification_status: "verified",
    created_at: "2026-10-10T09:00:00Z",
    updated_at: "2026-10-16T09:00:00Z",
    ...overrides,
  };
}

function makeReadinessItem(
  overrides: Partial<ReadinessOverviewItem> & { transaction_id: string; transaction_code: string },
): ReadinessOverviewItem {
  return {
    transaction_title: `Case ${overrides.transaction_code}`,
    buyer_name: "Bharat Heavy Components Ltd.",
    claimed_amount: "125000.00",
    currency: "INR",
    transaction_status: "active",
    readiness_status: "READY_FOR_REVIEW",
    headline: "Ready",
    verification_is_stale: false,
    has_verification_run: true,
    documents_count: 4,
    missing_evidence_count: 0,
    discrepancy_count: 0,
    uncertain_count: 0,
    assessed_at: "2026-10-16T09:00:00Z",
    latest_recorded_at: null,
    ...overrides,
  };
}

describe("RecentTransactionsCard & Dashboard integration", () => {
  it("renders all 7 columns, formats INR, derives accurate verification statuses, and navigates cleanly", async () => {
    const user = userEvent.setup({ delay: null });

    const transactions: TransactionSummary[] = [
      makeTxn({
        id: "t-1",
        transaction_code: "TXN-2026-0001",
        buyer_name: "Kaveri Heavy Engineering",
        claimed_amount: "125000.00",
        evidence_docs_present: 4,
        verification_status: "verified",
        updated_at: "2026-10-16T08:00:00Z",
      }),
      makeTxn({
        id: "t-2",
        transaction_code: "TXN-2026-0002",
        buyer_name: "Riverbend Foods Ltd.",
        claimed_amount: "67968.00",
        evidence_docs_present: 3,
        verification_status: "attention_required",
        updated_at: "2026-10-16T11:30:00Z",
      }),
      makeTxn({
        id: "t-3",
        transaction_code: "TXN-2026-0003",
        buyer_name: "Deccan Forgings Pvt. Ltd.",
        claimed_amount: "210000.50",
        evidence_docs_present: 1,
        verification_status: null,
        updated_at: "2026-10-16T10:15:00Z",
      }),
      makeTxn({
        id: "t-4",
        transaction_code: "TXN-2026-0004",
        buyer_name: "Surya Precision Assemblies",
        claimed_amount: "84500.00",
        evidence_docs_present: 4,
        verification_status: null,
        updated_at: "2026-10-16T09:45:00Z",
      }),
      makeTxn({
        id: "t-5",
        transaction_code: "TXN-2026-0005",
        buyer_name: "Vindhya Industrial Valves",
        claimed_amount: "95000.00",
        evidence_docs_present: 4,
        verification_status: "verified",
        updated_at: "2026-10-16T12:00:00Z",
      }),
      makeTxn({
        id: "t-6",
        transaction_code: "TXN-2026-0006",
        buyer_name: "Older Overflow Buyer",
        claimed_amount: "10000.00",
        evidence_docs_present: 0,
        verification_status: null,
        updated_at: "2026-10-15T07:00:00Z",
      }),
    ];

    const readinessItems: ReadinessOverviewItem[] = [
      makeReadinessItem({
        transaction_id: "t-1",
        transaction_code: "TXN-2026-0001",
        verification_is_stale: false,
      }),
      makeReadinessItem({
        transaction_id: "t-2",
        transaction_code: "TXN-2026-0002",
        readiness_status: "ACTION_REQUIRED",
        discrepancy_count: 1,
      }),
      makeReadinessItem({
        transaction_id: "t-3",
        transaction_code: "TXN-2026-0003",
        has_verification_run: false,
        readiness_status: "INSUFFICIENT_INFORMATION",
        documents_count: 1,
        missing_evidence_count: 3,
      }),
      makeReadinessItem({
        transaction_id: "t-4",
        transaction_code: "TXN-2026-0004",
        has_verification_run: false,
        readiness_status: "INSUFFICIENT_INFORMATION",
        documents_count: 4,
        missing_evidence_count: 0,
      }),
      makeReadinessItem({
        transaction_id: "t-5",
        transaction_code: "TXN-2026-0005",
        has_verification_run: true,
        verification_is_stale: true,
      }),
    ];

    vi.mocked(api.getTransactionDashboardAnalytics).mockResolvedValue({
      range_key: "30d",
      total_claims: 6,
      active_claims: 6,
      draft_claims: 0,
      archived_claims: 0,
      verified_claims: 2,
      pending_claims: 2,
      attention_claims: 2,
      document_processing: {
        total: 16,
        extracted: 14,
        needs_review: 1,
        processing: 0,
        failed: 0,
        not_extracted: 1,
      },
      activity_series: [],
      recent_transactions: transactions,
    });
    vi.mocked(api.getReadinessOverview).mockResolvedValue({
      total_transactions: 6,
      ready_for_review_count: 1,
      action_required_count: 2,
      insufficient_information_count: 3,
      stale_count: 1,
      generated_at: "2026-10-16T12:00:00Z",
      items: readinessItems,
    });
    vi.mocked(api.getRiskRadar).mockResolvedValue(null as never);

    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <Routes>
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/transactions" element={<div>Transactions Ledger Route</div>} />
          <Route path="/transactions/:id" element={<div>Transaction Detail Route</div>} />
        </Routes>
      </MemoryRouter>,
    );

    const tableRegion = await screen.findByRole("region", {
      name: "Recent payment claim transactions",
    });
    const scoped = within(tableRegion);

    // 7 table columns present
    for (const colHeader of [
      "Transaction ID",
      "Buyer",
      "Transaction Amount",
      "Documents",
      "Verification Status",
      "Last Updated",
      "Action",
    ]) {
      expect(scoped.getByRole("columnheader", { name: colHeader })).toBeInTheDocument();
    }

    // Sorted by updated_at desc and capped at 5
    const dataRows = scoped.getAllByRole("row").slice(1);
    expect(dataRows).toHaveLength(5);
    const [firstRow, secondRow] = dataRows;
    if (!firstRow || !secondRow) {
      throw new Error("Expected at least 2 rendered transaction rows");
    }
    expect(within(firstRow).getByText("TXN-2026-0005")).toBeInTheDocument();
    expect(within(secondRow).getByText("TXN-2026-0002")).toBeInTheDocument();
    expect(scoped.queryByText("TXN-2026-0006")).not.toBeInTheDocument();

    // Non-wrapping transaction ID
    expect(scoped.getByRole("link", { name: "TXN-2026-0005" }).className).toContain(
      "whitespace-nowrap",
    );

    // Monetary formatting (INR)
    expect(scoped.getByText(/1,25,000\.00/)).toBeInTheDocument();
    expect(scoped.getByText(/67,968\.00/)).toBeInTheDocument();

    // Document counts
    expect(scoped.getByText("1 doc")).toBeInTheDocument();
    expect(scoped.getByText("3 docs")).toBeInTheDocument();
    expect(scoped.getAllByText("4 docs")).toHaveLength(3);

    // Accurate derived statuses
    expect(scoped.getByText("Stale Verification")).toBeInTheDocument();
    expect(scoped.getByText("Verified")).toBeInTheDocument();
    expect(scoped.getByText("Attention Required")).toBeInTheDocument();
    expect(scoped.getByText("Needs Documents")).toBeInTheDocument();
    expect(scoped.getByText("Pending Verification")).toBeInTheDocument();

    // View All link works
    const viewAllLink = screen.getByRole("link", { name: /View All Transactions/i });
    expect(viewAllLink).toHaveAttribute("href", "/transactions");

    // Clicking View navigates to transaction details
    await user.click(scoped.getByRole("link", { name: "View transaction TXN-2026-0002" }));
    expect(await screen.findByText("Transaction Detail Route")).toBeInTheDocument();
  });

  it("renders loading, error with retry, and empty states properly", async () => {
    const user = userEvent.setup({ delay: null });
    const onRetry = vi.fn();

    const { rerender } = render(
      <MemoryRouter>
        <RecentTransactionsCard
          title="Recent Transactions"
          transactions={[]}
          readinessItems={[]}
          loading
          error={null}
          canWrite
          onRetry={onRetry}
        />
      </MemoryRouter>,
    );
    expect(document.querySelector('[aria-busy="true"]')).toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <RecentTransactionsCard
          title="Recent Transactions"
          transactions={[]}
          readinessItems={[]}
          loading={false}
          error="API connection timed out"
          canWrite
          onRetry={onRetry}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText("Could not load recent transactions")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    rerender(
      <MemoryRouter>
        <RecentTransactionsCard
          title="Recent Transactions"
          transactions={[]}
          readinessItems={[]}
          loading={false}
          error={null}
          canWrite
          onRetry={onRetry}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText("No transaction cases recorded yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Create Transaction/i })).toHaveAttribute(
      "href",
      "/transactions/new",
    );
  });
});
