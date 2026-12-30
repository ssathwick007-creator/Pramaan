import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ReportsPage } from "@/pages/ReportsPage";
import { SettingsPage } from "@/pages/SettingsPage";
import * as api from "@/lib/api";
import type {
  ReadinessOverviewResponse,
  TransactionReportResponse,
} from "@/types/api";

const mockSaveBusinessProfile = vi.fn();

vi.mock("@/features/auth/AuthContext", () => ({
  useAuth: () => ({
    membershipRole: "owner",
    user: { id: "u-1", full_name: "Supplier Owner", email: "owner@example.com" },
    business: {
      id: "b-1",
      business_name: "Pramaan Precision Tools",
      business_type: "Private Limited",
      industry: "Manufacturing & Engineering",
      gstin: "27AABCU9603R1ZM",
      address: "Plot 12, Bhosari MIDC, Pune",
    },
    saveBusinessProfile: mockSaveBusinessProfile,
  }),
}));

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    getReadinessOverview: vi.fn(),
    getTransactionReport: vi.fn(),
    downloadTransactionReportFile: vi.fn(),
  };
});

function makeOverview(): ReadinessOverviewResponse {
  return {
    items: [
      {
        transaction_id: "txn-9",
        transaction_code: "TXN-2026-900",
        transaction_title: "Turbine Housings Lot 9",
        buyer_name: "Kaveri Heavy Engineering",
        claimed_amount: "118000.00",
        currency: "INR",
        transaction_status: "active",
        readiness_status: "READY_FOR_REVIEW",
        headline: "TXN-2026-900 evidence is complete, current, and consistent for human review.",
        verification_is_stale: false,
        has_verification_run: true,
        documents_count: 4,
        missing_evidence_count: 0,
        discrepancy_count: 0,
        uncertain_count: 0,
        assessed_at: "2026-10-16T10:00:00Z",
        latest_recorded_at: "2026-10-16T10:00:00Z",
      },
    ],
    total_transactions: 1,
    ready_for_review_count: 1,
    action_required_count: 0,
    insufficient_information_count: 0,
    stale_count: 0,
    generated_at: "2026-10-16T10:00:00Z",
  };
}

function makeReport(): TransactionReportResponse {
  return {
    report_reference: "RPT-TXN-2026-900-20261016100000",
    generated_at: "2026-10-16T10:00:00Z",
    transaction_id: "txn-9",
    transaction_code: "TXN-2026-900",
    transaction_title: "Turbine Housings Lot 9",
    transaction_status: "active",
    po_number: "PO-2026-900",
    po_date: "2026-10-01",
    invoice_number: "INV-2026-900",
    invoice_date: "2026-10-15",
    payment_due_date: null,
    payment_terms: "Net 30",
    supplier_name: "Pramaan Precision Tools",
    supplier_gstin: "27AABCU9603R1ZM",
    supplier_address: "Plot 12, Bhosari MIDC, Pune",
    buyer_name: "Kaveri Heavy Engineering",
    buyer_gstin: "27AABCK1234F1Z5",
    readiness_status: "READY_FOR_REVIEW",
    headline: "TXN-2026-900 evidence is complete, current, and consistent for human review.",
    explanation: "All core documents verified cleanly.",
    non_approval_disclaimer:
      "Deterministic readiness reflects documented evidence completeness and rule consistency only.",
    verification_freshness: {
      has_verification_run: true,
      verification_run_id: "vr-1",
      verification_overall_status: "verified",
      verification_completed_at: "2026-10-16T09:59:00Z",
      is_stale: false,
      freshness_label: "Current",
      freshness_reason: "Verification snapshot matches active documents.",
    },
    rule_checks: [],
    document_completeness: [],
    quantity_reconciliation: {
      ordered_total: "100",
      invoiced_total: "100",
      delivered_total: "100",
      received_total: "100",
      delivery_gap: "0",
      receipt_gap: "0",
    },
    financial_summary: {
      currency: "INR",
      claimed_amount: "118000.00",
      po_documented_total: "118000",
      invoice_documented_total: "118000",
      po_vs_invoice_consistent: true,
      ordered_vs_billed_consistent: true,
    },
    documents: [
      {
        document_id: "doc-1",
        title: "PO-900",
        category: "purchase_order",
        version_number: 1,
        original_filename: "po-900.pdf",
        detected_mime_type: "application/pdf",
        file_size_bytes: 20480,
        sha256_prefix: "a1b2c3d4e5f67890",
        extraction_status: "completed",
        extraction_review_status: "accepted",
        overall_confidence: 0.97,
        uploaded_at: "2026-10-16T09:30:00Z",
      },
    ],
    confirmed_discrepancies: [],
    missing_evidence: [],
    uncertain_information: [],
    human_corrected_fields: [
      {
        document_id: "doc-2",
        document_name: "INV-900",
        field_label: "PO Reference",
        original_ai_value: "PO-2026-90O",
        corrected_value: "PO-2026-900",
        source_page: 1,
        target_url: "/documents/doc-2/review?page=1&field=po_reference",
      },
    ],
    required_corrective_actions: [],
    assessment_history: [],
    timeline: [
      {
        timestamp: "2026-10-16T09:59:00Z",
        source: "verification",
        event_type: "verification_run",
        actor: "Deterministic Verification Engine",
        summary: "Verification finished (verified): 9 passed.",
      },
    ],
  };
}

describe("Phase 3.7 Reports Dossier & Settings Workspace", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("renders Evidence Readiness Dossier, human corrections, timeline, and exports PDF/JSON", async () => {
    const user = userEvent.setup({ delay: null });
    vi.mocked(api.getReadinessOverview).mockResolvedValue(makeOverview());
    vi.mocked(api.getTransactionReport).mockResolvedValue(makeReport());
    vi.mocked(api.downloadTransactionReportFile).mockResolvedValue();

    render(
      <MemoryRouter initialEntries={["/reports"]}>
        <Routes>
          <Route path="/reports" element={<ReportsPage />} />
          <Route path="/reports/:transactionId" element={<ReportsPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText("RPT-TXN-2026-900-20261016100000")).toBeInTheDocument();
    expect(screen.getByText("a1b2c3d4e5f67890…")).toBeInTheDocument();
    expect(screen.getByText("Verification finished (verified): 9 passed.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Download PDF Dossier/i }));
    expect(api.downloadTransactionReportFile).toHaveBeenCalledWith(
      "txn-9",
      "pdf",
      "PRAMAAN-Dossier-TXN-2026-900.pdf",
    );
    expect(
      await screen.findByText("Downloaded PDF Evidence Readiness Dossier for TXN-2026-900."),
    ).toBeInTheDocument();
  });

  it("validates GSTIN and saves business settings cleanly", async () => {
    const user = userEvent.setup({ delay: null });
    mockSaveBusinessProfile.mockResolvedValueOnce({});

    render(
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>,
    );

    expect(screen.getByText("Business & Security Settings")).toBeInTheDocument();
    const gstinInput = screen.getByLabelText(/Supplier GSTIN/i);
    await user.clear(gstinInput);
    await user.type(gstinInput, "INVALID");
    await user.click(screen.getByRole("button", { name: /Save Business Settings/i }));
    expect(
      await screen.findByText("Enter a valid 15-character GSTIN (e.g. 27AABCU9603R1ZM)."),
    ).toBeInTheDocument();
    expect(mockSaveBusinessProfile).not.toHaveBeenCalled();

    // Typing a correction immediately clears the stale inline GSTIN error.
    await user.clear(gstinInput);
    expect(
      screen.queryByText("Enter a valid 15-character GSTIN (e.g. 27AABCU9603R1ZM)."),
    ).not.toBeInTheDocument();
    await user.type(gstinInput, "27AABCU9603R1ZM");
    await user.click(screen.getByRole("button", { name: /Save Business Settings/i }));
    expect(mockSaveBusinessProfile).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByText(
        "Business profile settings saved and applied to counterparty verification checks.",
      ),
    ).toBeInTheDocument();
  });
});
