import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ReadinessPage } from "@/pages/ReadinessPage";
import * as api from "@/lib/api";
import type {
  ReadinessOverviewResponse,
  TransactionReadinessResponse,
} from "@/types/api";

vi.mock("@/features/auth/AuthContext", () => ({
  useAuth: () => ({
    membershipRole: "owner",
    user: { id: "u-1", full_name: "Supplier Owner", email: "owner@example.com" },
    business: { id: "b-1", business_name: "Apex Precision Works" },
  }),
}));

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    getReadinessOverview: vi.fn(),
    getTransactionReadiness: vi.fn(),
    recordReadinessAssessment: vi.fn(),
  };
});

function makeOverview(
  overrides: Partial<ReadinessOverviewResponse> = {},
): ReadinessOverviewResponse {
  return {
    items: [
      {
        transaction_id: "txn-1",
        transaction_code: "TXN-2026-600",
        transaction_title: "Industrial Valves Batch 6",
        buyer_name: "Kaveri Heavy Engineering",
        claimed_amount: "118000.00",
        currency: "INR",
        transaction_status: "active",
        readiness_status: "ACTION_REQUIRED",
        headline: "Action required on TXN-2026-600: 1 confirmed verification discrepancy/discrepancies.",
        verification_is_stale: true,
        has_verification_run: true,
        documents_count: 3,
        missing_evidence_count: 1,
        discrepancy_count: 1,
        uncertain_count: 1,
        assessed_at: "2026-10-16T10:00:00Z",
        latest_recorded_at: "2026-10-16T09:50:00Z",
      },
      {
        transaction_id: "txn-2",
        transaction_code: "TXN-2026-601",
        transaction_title: "Precision Shafts",
        buyer_name: "Mehta Motors",
        claimed_amount: "59000.00",
        currency: "INR",
        transaction_status: "active",
        readiness_status: "READY_FOR_REVIEW",
        headline: "TXN-2026-601 evidence is complete, current, and consistent for human review.",
        verification_is_stale: false,
        has_verification_run: true,
        documents_count: 4,
        missing_evidence_count: 0,
        discrepancy_count: 0,
        uncertain_count: 0,
        assessed_at: "2026-10-16T10:00:00Z",
        latest_recorded_at: null,
      },
    ],
    total_transactions: 2,
    ready_for_review_count: 1,
    action_required_count: 1,
    insufficient_information_count: 0,
    stale_count: 1,
    generated_at: "2026-10-16T10:00:00Z",
    ...overrides,
  };
}

function makeDetail(
  overrides: Partial<TransactionReadinessResponse> = {},
): TransactionReadinessResponse {
  return {
    transaction_id: "txn-1",
    transaction_code: "TXN-2026-600",
    transaction_title: "Industrial Valves Batch 6",
    transaction_status: "active",
    buyer_name: "Kaveri Heavy Engineering",
    supplier_name: "Apex Precision Works",
    readiness_status: "ACTION_REQUIRED",
    headline: "Action required on TXN-2026-600: 1 confirmed verification discrepancy/discrepancies.",
    explanation:
      "Deterministic checks identified 1 confirmed verification discrepancy and stale verification results.",
    non_approval_disclaimer:
      "Deterministic readiness reflects documented evidence completeness and rule consistency only.",
    assessed_at: "2026-10-16T10:00:00Z",
    verification_freshness: {
      has_verification_run: true,
      verification_run_id: "vrun-1",
      verification_overall_status: "attention_required",
      verification_completed_at: "2026-10-16T09:40:00Z",
      is_stale: true,
      freshness_label: "Stale Verification",
      freshness_reason: "Documents changed since the last verification run.",
    },
    supporting_evidence: ["3 of 4 core trade document categories extracted."],
    outstanding_issues: ["[CONFIRMED DISCREPANCY] Cumulative Delivery Challan qty (60) < PO qty (100)."],
    rule_checks: [
      {
        rule_id: "CORE_DOCUMENT_COMPLETENESS",
        label: "Core trade documents uploaded (PO, Invoice, Challan, GRN)",
        passed: false,
        severity: "insufficient",
        detail: "Missing required document category/categories: Goods Receipt Note.",
      },
      {
        rule_id: "VERIFICATION_FRESHNESS",
        label: "Deterministic cross-document verification current",
        passed: false,
        severity: "action",
        detail: "Documents changed since the last verification run.",
      },
    ],
    document_completeness: [
      {
        category: "purchase_order",
        label: "Purchase Order",
        required_for_readiness: true,
        uploaded_count: 1,
        completed_extraction_count: 1,
        failed_extraction_count: 0,
        pending_extraction_count: 0,
        status: "complete",
        document_ids: ["doc-po"],
        document_titles: ["PO-600.pdf"],
        primary_review_url: "/documents/doc-po/review",
      },
      {
        category: "goods_receipt_note",
        label: "Goods Receipt Note",
        required_for_readiness: true,
        uploaded_count: 0,
        completed_extraction_count: 0,
        failed_extraction_count: 0,
        pending_extraction_count: 0,
        status: "missing",
        document_ids: [],
        document_titles: [],
        primary_review_url: null,
      },
    ],
    quantity_reconciliation: {
      ordered_total: "100",
      invoiced_total: "100",
      delivered_total: "60",
      received_total: null,
      delivery_gap: "40",
      receipt_gap: null,
    },
    financial_summary: {
      currency: "INR",
      claimed_amount: "118000.00",
      po_documented_total: "118000",
      invoice_documented_total: "118000",
      po_vs_invoice_consistent: true,
      ordered_vs_billed_consistent: true,
    },
    confirmed_discrepancies: [
      {
        rule_code: "CUMULATIVE_DELIVERY_VS_PO",
        finding_type: "partial_delivery",
        severity: "medium",
        status: "warning",
        title: "Partial delivery coverage (60 vs 100 ordered)",
        what_was_detected: "Delivery Challans account for 60 of 100 ordered units.",
        expected_value: "100",
        actual_value: "60",
        why_it_matters: "40 units lack dispatch proof.",
        where_to_verify: "DC-1.pdf",
        recommended_next_step: "Upload remaining Delivery Challan.",
        citations: [
          {
            document_id: "doc-dc1",
            document_name: "DC-1.pdf",
            category: "delivery_challan",
            page_number: 1,
            field_key: "total_delivered_quantity",
            field_label: "Delivered Quantity",
            extracted_value: "60",
            value_origin: "confirmed_finding",
            finding_rule_code: "CUMULATIVE_DELIVERY_VS_PO",
            target_url: "/documents/doc-dc1/review?page=1&field=total_delivered_quantity",
          },
        ],
      },
    ],
    missing_evidence: [
      {
        issue_key: "MISSING_DOC_GOODS_RECEIPT_NOTE",
        title: "Missing Goods Receipt Note",
        missing_or_incomplete: "No Goods Receipt Note uploaded.",
        why_required: "Confirms buyer receipt.",
        likely_document: "Goods Receipt Note",
        suggested_action: "Upload buyer GRN.",
        requires_human_review: true,
        citations: [],
      },
    ],
    uncertain_information: [
      {
        document_id: "doc-inv",
        document_name: "INV-600.pdf",
        category: "tax_invoice",
        field_key: "po_reference",
        field_label: "PO Reference",
        extracted_value: "PO-2026-600",
        confidence: 0.48,
        source_page: 1,
        review_status: "pending",
        target_url: "/documents/doc-inv/review?page=1&field=po_reference",
      },
    ],
    human_corrected_fields: [],
    required_corrective_actions: [
      {
        priority: "high",
        title: "Re-run Verification (Evidence Updated)",
        reason: "Documents changed since last check.",
        target_label: "Open Transaction",
        target_url: "/transactions/txn-1",
      },
    ],
    source_references: [
      {
        document_id: "doc-dc1",
        document_name: "DC-1.pdf",
        category: "delivery_challan",
        page_number: 1,
        field_key: "total_delivered_quantity",
        field_label: "Delivered Quantity",
        extracted_value: "60",
        value_origin: "confirmed_finding",
        finding_rule_code: "CUMULATIVE_DELIVERY_VS_PO",
        target_url: "/documents/doc-dc1/review?page=1&field=total_delivered_quantity",
      },
    ],
    missing_evidence_count: 1,
    discrepancy_count: 1,
    uncertain_count: 1,
    human_corrected_count: 0,
    latest_recorded_assessment: null,
    assessment_history: [
      {
        id: "hist-1",
        transaction_id: "txn-1",
        readiness_status: "INSUFFICIENT_INFORMATION",
        headline: "Initial checkpoint missing GRN",
        explanation: "GRN not uploaded yet.",
        verification_run_id: null,
        verification_overall_status: null,
        verification_is_stale: false,
        documents_present_count: 2,
        missing_evidence_count: 2,
        discrepancy_count: 0,
        uncertain_count: 0,
        action_count: 2,
        assessed_by_name: "Supplier Owner",
        created_at: "2026-10-16T09:00:00Z",
      },
    ],
    ...overrides,
  };
}

describe("Phase 3.6 Evidence Readiness Workspace", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("renders empty state when business has zero transactions", async () => {
    vi.mocked(api.getReadinessOverview).mockResolvedValueOnce(
      makeOverview({
        items: [],
        total_transactions: 0,
        ready_for_review_count: 0,
        action_required_count: 0,
        insufficient_information_count: 0,
        stale_count: 0,
      }),
    );

    render(
      <MemoryRouter initialEntries={["/readiness"]}>
        <Routes>
          <Route path="/readiness" element={<ReadinessPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText("No active transactions to assess")).toBeInTheDocument();
  });

  it("renders portfolio overview, stale alerts, missing vs discrepancy vs uncertain tabs, history, and checkpoint action", async () => {
    const user = userEvent.setup({ delay: null });
    vi.mocked(api.getReadinessOverview).mockResolvedValue(makeOverview());
    vi.mocked(api.getTransactionReadiness).mockResolvedValue(makeDetail());
    vi.mocked(api.recordReadinessAssessment).mockResolvedValueOnce(
      makeDetail({
        assessment_history: [
          {
            id: "hist-2",
            transaction_id: "txn-1",
            readiness_status: "ACTION_REQUIRED",
            headline: "Recorded current checkpoint",
            explanation: "Saved audit checkpoint.",
            verification_run_id: "vrun-1",
            verification_overall_status: "attention_required",
            verification_is_stale: true,
            documents_present_count: 3,
            missing_evidence_count: 1,
            discrepancy_count: 1,
            uncertain_count: 1,
            action_count: 1,
            assessed_by_name: "Supplier Owner",
            created_at: "2026-10-16T10:05:00Z",
          },
          ...makeDetail().assessment_history,
        ],
      }),
    );

    render(
      <MemoryRouter initialEntries={["/readiness"]}>
        <Routes>
          <Route path="/readiness" element={<ReadinessPage />} />
          <Route path="/readiness/:transactionId" element={<ReadinessPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText("Evidence Readiness Workspace")).toBeInTheDocument();
    expect(await screen.findByText("Verification results are stale")).toBeInTheDocument();
    expect(screen.getAllByText("Not Documented").length).toBeGreaterThanOrEqual(1);

    // Switch across accessible tabs
    await user.click(screen.getByRole("tab", { name: /Discrepancies/i }));
    expect(screen.getByText("Partial delivery coverage (60 vs 100 ordered)")).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: /Missing Evidence/i }));
    expect(screen.getByText("Missing Goods Receipt Note")).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: /Uncertain Fields/i }));
    const verifyLink = screen.getByRole("link", { name: /Verify in Document/i });
    expect(verifyLink).toHaveAttribute(
      "href",
      "/documents/doc-inv/review?page=1&field=po_reference",
    );

    await user.click(screen.getByRole("tab", { name: /Assessment History/i }));
    expect(screen.getByText("Initial checkpoint missing GRN")).toBeInTheDocument();

    // Record checkpoint
    await user.click(screen.getByRole("button", { name: /Record Readiness Checkpoint/i }));
    expect(api.recordReadinessAssessment).toHaveBeenCalledWith("txn-1");
    expect(await screen.findByText("Recorded current checkpoint")).toBeInTheDocument();
  });

  it("handles API failure with retry action", async () => {
    vi.mocked(api.getReadinessOverview).mockRejectedValueOnce(
      new api.ApiRequestError("Readiness service unavailable", 500),
    );

    render(
      <MemoryRouter initialEntries={["/readiness"]}>
        <Routes>
          <Route path="/readiness" element={<ReadinessPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText("Readiness service unavailable")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });
});
