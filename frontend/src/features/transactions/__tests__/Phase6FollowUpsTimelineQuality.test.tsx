import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DocumentQualityBadge } from "@/features/documents/DocumentQualityBadge";
import { PaymentFollowUpsPanel } from "@/features/transactions/PaymentFollowUpsPanel";
import { TransactionTimelineCard } from "@/features/transactions/TransactionTimelineCard";
import { DashboardPage } from "@/pages/DashboardPage";
import * as api from "@/lib/api";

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
    listTransactionFollowUps: vi.fn(),
    createTransactionFollowUp: vi.fn(),
    updateTransactionFollowUp: vi.fn(),
    deleteTransactionFollowUp: vi.fn(),
    getTransactionTimeline: vi.fn(),
    getTransactionDashboardAnalytics: vi.fn(),
    getReadinessOverview: vi.fn(),
  };
});

describe("Phase 6 Follow-ups, Timeline, Quality & Dashboard Metrics", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders PaymentFollowUpsPanel, logs a follow-up, completes and deletes it", async () => {
    const user = userEvent.setup({ delay: null });
    vi.mocked(api.listTransactionFollowUps)
      .mockResolvedValueOnce({
        items: [
          {
            id: "fu-1",
            transaction_id: "txn-1",
            transaction_code: "TXN-2026-0001",
            buyer_name: "Kaveri Motors",
            subject: "Shared Invoice & GRN",
            channel: "email",
            contact_person: "Priya AP",
            notes: "Awaiting payment run confirmation",
            followup_date: "2026-10-10",
            next_reminder_date: "2026-10-12",
            status: "pending",
            is_overdue: true,
            days_overdue: 3,
            completed_at: null,
            created_by_name_snapshot: "Supplier Owner",
            created_at: "2026-10-10T09:00:00Z",
            updated_at: "2026-10-10T09:00:00Z",
          },
        ],
        total: 1,
        pending_count: 1,
        overdue_count: 1,
        completed_count: 0,
      })
      .mockResolvedValue({
        items: [],
        total: 0,
        pending_count: 0,
        overdue_count: 0,
        completed_count: 0,
      });

    vi.mocked(api.createTransactionFollowUp).mockResolvedValue({
      id: "fu-2",
      transaction_id: "txn-1",
      transaction_code: "TXN-2026-0001",
      buyer_name: "Kaveri Motors",
      subject: "Follow-up call with buyer AP",
      channel: "phone",
      contact_person: null,
      notes: null,
      followup_date: "2026-10-15",
      next_reminder_date: null,
      status: "pending",
      is_overdue: false,
      days_overdue: 0,
      completed_at: null,
      created_by_name_snapshot: "Supplier Owner",
      created_at: "2026-10-15T09:00:00Z",
      updated_at: "2026-10-15T09:00:00Z",
    });

    vi.mocked(api.updateTransactionFollowUp).mockResolvedValue({
      id: "fu-1",
      transaction_id: "txn-1",
      transaction_code: "TXN-2026-0001",
      buyer_name: "Kaveri Motors",
      subject: "Shared Invoice & GRN",
      channel: "email",
      contact_person: "Priya AP",
      notes: "Awaiting payment run confirmation",
      followup_date: "2026-10-10",
      next_reminder_date: "2026-10-12",
      status: "completed",
      is_overdue: false,
      days_overdue: 0,
      completed_at: "2026-10-15T10:00:00Z",
      created_by_name_snapshot: "Supplier Owner",
      created_at: "2026-10-10T09:00:00Z",
      updated_at: "2026-10-15T10:00:00Z",
    });

    vi.mocked(api.deleteTransactionFollowUp).mockResolvedValue({
      message: "Payment follow-up removed.",
    });

    render(
      <PaymentFollowUpsPanel
        transactionId="txn-1"
        transactionCode="TXN-2026-0001"
        buyerName="Kaveri Motors"
        canWrite={true}
        archived={false}
      />,
    );

    expect(await screen.findByText("Shared Invoice & GRN")).toBeInTheDocument();
    expect(screen.getByText("Overdue · 3d")).toBeInTheDocument();

    // Open form and create new follow-up
    await user.click(screen.getByRole("button", { name: /Log Follow-up/i }));
    await user.type(screen.getByLabelText(/Follow-up Subject/i), "Follow-up call with buyer AP");
    await user.selectOptions(screen.getByLabelText(/Channel/i), "phone");
    await user.click(screen.getByRole("button", { name: /Save Follow-up/i }));

    expect(api.createTransactionFollowUp).toHaveBeenCalledWith(
      "txn-1",
      expect.objectContaining({
        subject: "Follow-up call with buyer AP",
        channel: "phone",
        status: "pending",
      }),
    );
    expect(await screen.findByText("Payment follow-up recorded.")).toBeInTheDocument();
  });

  it("renders TransactionTimelineCard and filters by category", async () => {
    const user = userEvent.setup({ delay: null });
    vi.mocked(api.getTransactionTimeline).mockResolvedValue({
      transaction_id: "txn-1",
      transaction_code: "TXN-2026-0001",
      total_events: 2,
      events: [
        {
          id: "doc-1",
          timestamp: "2026-10-12T10:00:00Z",
          category: "document",
          event_type: "uploaded",
          actor: "Supplier Owner",
          summary: "Uploaded Tax Invoice (inv.pdf)",
          detail: "SHA-256 verified",
          status_label: "Uploaded",
        },
        {
          id: "fu-1",
          timestamp: "2026-10-14T11:00:00Z",
          category: "followup",
          event_type: "followup_pending",
          actor: "Supplier Owner",
          summary: "[Email] Sent invoice copy",
          detail: null,
          status_label: "Pending",
        },
      ],
    });

    render(<TransactionTimelineCard transactionId="txn-1" />);

    expect(await screen.findByText("Uploaded Tax Invoice (inv.pdf)")).toBeInTheDocument();
    expect(screen.getByText("[Email] Sent invoice copy")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Follow-ups" }));
    expect(screen.queryByText("Uploaded Tax Invoice (inv.pdf)")).not.toBeInTheDocument();
    expect(screen.getByText("[Email] Sent invoice copy")).toBeInTheDocument();
  });

  it("renders DocumentQualityBadge warnings and cross-transaction duplicate notices", () => {
    render(
      <DocumentQualityBadge
        assessment={{
          grade: "low_quality",
          reasons: [
            "Identical file hash also attached to TXN-2026-0002.",
            "Consider uploading a clearer scan or original digital PDF.",
          ],
          missing_mandatory_count: 3,
          low_confidence_count: 2,
          duplicate_in_other_transaction: true,
          duplicate_transaction_code: "TXN-2026-0002",
          reupload_recommended: true,
        }}
        showReasons
      />,
    );

    expect(screen.getByText("Low Quality · Re-upload Suggested")).toBeInTheDocument();
    expect(screen.getByText("Same file in TXN-2026-0002")).toBeInTheDocument();
    expect(screen.getByText(/Identical file hash also attached to TXN-2026-0002/)).toBeInTheDocument();
  });

  it("renders financial exposure, completeness, and follow-up metrics on DashboardPage", async () => {
    vi.mocked(api.getTransactionDashboardAnalytics).mockResolvedValue({
      range_key: "30d",
      total_claims: 2,
      active_claims: 2,
      draft_claims: 0,
      archived_claims: 0,
      verified_claims: 1,
      pending_claims: 1,
      attention_claims: 0,
      claimed_value_by_currency: [{ currency: "INR", total_amount: "125000.00", transaction_count: 2 }],
      overdue_claimed_amount_by_currency: [{ currency: "INR", total_amount: "50000.00", transaction_count: 1 }],
      evidence_completeness_pct: 75,
      pending_followups_count: 2,
      overdue_followups_count: 1,
      document_processing: {
        total: 6,
        extracted: 6,
        needs_review: 0,
        processing: 0,
        failed: 0,
        not_extracted: 0,
      },
      activity_series: [],
      recent_transactions: [],
    });
    vi.mocked(api.getReadinessOverview).mockResolvedValue({
      total_transactions: 2,
      ready_for_review_count: 1,
      action_required_count: 0,
      insufficient_information_count: 1,
      stale_count: 0,
      generated_at: "2026-10-16T10:00:00Z",
      items: [],
    });

    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );

    const exposureSection = await screen.findByLabelText(
      "Financial exposure and payment follow-up metrics",
    );
    const scoped = within(exposureSection);
    expect(await scoped.findByText("75%")).toBeInTheDocument();
    expect(scoped.getByText("2 Pending")).toBeInTheDocument();
    expect(scoped.getByText("1 overdue reminder(s)")).toBeInTheDocument();
    expect(scoped.getByText(/1,25,000\.00/)).toBeInTheDocument();
    expect(scoped.getByText(/50,000\.00/)).toBeInTheDocument();
  });
});
