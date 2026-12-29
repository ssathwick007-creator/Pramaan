import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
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
    getTransactionDashboardAnalytics: vi.fn(),
    getReadinessOverview: vi.fn(),
  };
});

describe("Dashboard KPI icons", () => {
  beforeEach(() => {
    vi.mocked(api.getTransactionDashboardAnalytics).mockResolvedValue({
      range_key: "30d",
      total_claims: 3,
      active_claims: 2,
      draft_claims: 1,
      archived_claims: 0,
      verified_claims: 1,
      pending_claims: 1,
      attention_claims: 1,
      document_processing: {
        total: 8,
        extracted: 6,
        needs_review: 1,
        processing: 0,
        failed: 0,
        not_extracted: 1,
      },
      activity_series: [
        { bucket_key: "2026-10-15", label: "Oct 15", count: 2, claimed_amount_total: "50000.00" },
        { bucket_key: "2026-10-16", label: "Oct 16", count: 1, claimed_amount_total: "25000.00" },
      ],
      recent_transactions: [],
    });
    vi.mocked(api.getReadinessOverview).mockResolvedValue({
      total_transactions: 3,
      ready_for_review_count: 1,
      action_required_count: 1,
      insufficient_information_count: 1,
      stale_count: 0,
      generated_at: "2026-10-16T10:00:00Z",
      items: [],
    });
  });

  it("renders Ready for Review and Attention Items with their new contain-fitted PNG assets while keeping the other two KPI icons unchanged", async () => {
    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );

    const kpiSection = await screen.findByLabelText("Workspace metrics");
    expect(kpiSection.className).toContain("sm:grid-cols-2");
    expect(kpiSection.className).toContain("xl:grid-cols-4");
    const kpi = within(kpiSection);
    expect(await kpi.findByText("8")).toBeInTheDocument();

    // 1. Active Claim Cases (unchanged ProductIcon transactions mask)
    const activeCard = kpi.getByText("Active Claim Cases").closest("div")?.parentElement;
    expect(activeCard).not.toBeNull();
    const activeMask = activeCard!.querySelector("[data-icon-src]");
    expect(activeMask?.getAttribute("data-icon-src")).toContain("transactions.png");

    // 2. Evidence Documents (unchanged ProductIcon documents mask)
    const docsCard = kpi.getByText("Evidence Documents").closest("div")?.parentElement;
    expect(docsCard).not.toBeNull();
    const docsMask = docsCard!.querySelector("[data-icon-src]");
    expect(docsMask?.getAttribute("data-icon-src")).toContain("documents.png");

    // 3. Ready for Review (new Ready for review PNG rendered directly with object-contain)
    const readyCard = kpi.getByText("Ready for Review").closest("div")?.parentElement;
    expect(readyCard).not.toBeNull();
    const readyImg = readyCard!.querySelector("img");
    expect(readyImg).not.toBeNull();
    expect(readyImg!.getAttribute("src")).toContain("ready-for-review.png");
    expect(readyImg!.className).toContain("object-contain");
    expect(readyImg!.className).toContain("h-[22px]");
    expect(readyImg!.className).toContain("w-[22px]");

    // 4. Attention Items (new Attention items PNG rendered directly with object-contain)
    const attentionCard = kpi.getByText("Attention Items").closest("div")?.parentElement;
    expect(attentionCard).not.toBeNull();
    const attentionImg = attentionCard!.querySelector("img");
    expect(attentionImg).not.toBeNull();
    expect(attentionImg!.getAttribute("src")).toContain("attention-items.png");
    expect(attentionImg!.className).toContain("object-contain");
    expect(attentionImg!.className).toContain("h-[22px]");
    expect(attentionImg!.className).toContain("w-[22px]");

    // Transaction Overview time-series chart & document processing badges
    expect(screen.getByText("Transaction Overview")).toBeInTheDocument();
    expect(screen.getByText("6 Extracted")).toBeInTheDocument();
    expect(screen.getByText("3 payment claims created in window")).toBeInTheDocument();
  });
});
