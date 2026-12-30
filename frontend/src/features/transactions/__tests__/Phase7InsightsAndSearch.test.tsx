import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EvidenceRelationshipMap } from "@/features/transactions/EvidenceRelationshipMap";
import { SmartDocumentComparison } from "@/features/transactions/SmartDocumentComparison";
import { EvidenceRiskRadarPanel } from "@/features/verification/EvidenceRiskRadarPanel";
import { DocumentsPage } from "@/pages/DocumentsPage";
import * as api from "@/lib/api";

vi.mock("@/features/auth/AuthContext", () => ({
  useAuth: () => ({
    membershipRole: "owner",
    user: { id: "u-1", full_name: "Supplier Owner", email: "owner@example.com" },
    business: {
      id: "b-1",
      business_name: "Zenith Precision Ltd",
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
    getTransactionEvidenceMap: vi.fn(),
    compareTransactionDocuments: vi.fn(),
    getRiskRadar: vi.fn(),
    listBusinessDocuments: vi.fn(),
    listTransactions: vi.fn(),
  };
});

describe("Phase 7 Evidence Map, Comparison, Risk Radar & Intelligent Document Search", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders Interactive Evidence Relationship Map and triggers side-by-side comparison", async () => {
    const user = userEvent.setup({ delay: null });
    const onComparePair = vi.fn();

    vi.mocked(api.getTransactionEvidenceMap).mockResolvedValue({
      transaction_id: "txn-1",
      transaction_code: "TXN-2026-0001",
      transaction_title: "CNC Gear Assembly",
      buyer_name: "Bharat Heavy Equipments",
      claimed_amount: "75000.00",
      currency: "INR",
      po_number: "PO-ZEN-500",
      invoice_number: "INV-ZEN-77",
      latest_verification_status: "mismatch_detected",
      verification_is_stale: false,
      summary_headline: "Verification status: Mismatch Detected (3 passed, 1 failed).",
      nodes: [
        {
          stage_key: "purchase_order",
          label: "Purchase Order",
          status: "mismatch",
          document_count: 1,
          extracted_count: 1,
          open_issues_count: 1,
          document_number: "PO-ZEN-500",
          document_date: "2026-10-01",
          reference_number: null,
          party_name: "Bharat Heavy Equipments",
          grand_total: "75000.00",
          line_item_count: 1,
          documents: [
            {
              document_id: "doc-po",
              title: "PO Zenith 500",
              filename: "po500.pdf",
              extraction_status: "completed",
              review_status: "accepted",
              confidence: 0.96,
              version_number: 1,
            },
          ],
        },
        {
          stage_key: "tax_invoice",
          label: "Tax Invoice",
          status: "mismatch",
          document_count: 1,
          extracted_count: 1,
          open_issues_count: 1,
          document_number: "INV-ZEN-77",
          document_date: "2026-10-06",
          reference_number: "PO-ZEN-500",
          party_name: "Bharat Heavy Equipments",
          grand_total: "82000.00",
          line_item_count: 1,
          documents: [
            {
              document_id: "doc-inv",
              title: "Tax Invoice 77",
              filename: "inv77.pdf",
              extraction_status: "completed",
              review_status: "needs_review",
              confidence: 0.61,
              version_number: 1,
            },
          ],
        },
        {
          stage_key: "delivery_challan",
          label: "Delivery Challan(s)",
          status: "missing",
          document_count: 0,
          extracted_count: 0,
          open_issues_count: 0,
          document_number: null,
          document_date: null,
          reference_number: null,
          party_name: null,
          grand_total: null,
          line_item_count: 0,
          documents: [],
        },
        {
          stage_key: "goods_receipt_note",
          label: "Goods Receipt Note",
          status: "missing",
          document_count: 0,
          extracted_count: 0,
          open_issues_count: 0,
          document_number: null,
          document_date: null,
          reference_number: null,
          party_name: null,
          grand_total: null,
          line_item_count: 0,
          documents: [],
        },
      ],
      edges: [
        {
          edge_id: "po_to_invoice",
          source_stage: "purchase_order",
          target_stage: "tax_invoice",
          label: "PO → Tax Invoice",
          status: "mismatch",
          shared_identifiers: ["PO PO-ZEN-500", "INV INV-ZEN-77"],
          comparison_summary: "Invoice exceeds Purchase Order amount",
          left_doc_id: "doc-po",
          right_doc_id: "doc-inv",
          findings: [
            {
              rule_code: "INV_VS_PO_AMOUNT",
              status: "fail",
              severity: "critical",
              title: "Invoice exceeds Purchase Order amount",
              expected_value: "75000",
              actual_value: "82000",
              explanation: "Invoice total exceeds PO ceiling by 7000.",
              recommended_action: "Attach PO amendment.",
            },
          ],
        },
        {
          edge_id: "po_to_challan",
          source_stage: "purchase_order",
          target_stage: "delivery_challan",
          label: "PO → Delivery Challan(s)",
          status: "missing",
          shared_identifiers: ["PO PO-ZEN-500"],
          comparison_summary: "Upload Delivery Challan(s)",
          left_doc_id: "doc-po",
          right_doc_id: null,
          findings: [],
        },
        {
          edge_id: "challan_to_grn",
          source_stage: "delivery_challan",
          target_stage: "goods_receipt_note",
          label: "Delivery Challan(s) → GRN",
          status: "missing",
          shared_identifiers: ["0 Challan(s)"],
          comparison_summary: "Upload buyer-signed GRN",
          left_doc_id: null,
          right_doc_id: null,
          findings: [],
        },
        {
          edge_id: "invoice_to_claim",
          source_stage: "tax_invoice",
          target_stage: "claim_ledger",
          label: "Tax Invoice → Claim Ledger",
          status: "mismatch",
          shared_identifiers: ["INV INV-ZEN-77"],
          comparison_summary: "Invoice differs from claimed amount",
          left_doc_id: "doc-inv",
          right_doc_id: null,
          findings: [],
        },
      ],
    });

    render(
      <MemoryRouter>
        <EvidenceRelationshipMap transactionId="txn-1" onComparePair={onComparePair} />
      </MemoryRouter>,
    );

    expect(await screen.findByText("Interactive Evidence Relationship Map")).toBeInTheDocument();
    expect(await screen.findByText("PO → Tax Invoice")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Compare Side-by-Side/i }));
    expect(onComparePair).toHaveBeenCalledWith("doc-po", "doc-inv");
  });

  it("renders SmartDocumentComparison and filters to differences only", async () => {
    const user = userEvent.setup({ delay: null });

    vi.mocked(api.compareTransactionDocuments).mockResolvedValue({
      transaction_id: "txn-1",
      transaction_code: "TXN-2026-0001",
      available_documents: [
        {
          document_id: "doc-po",
          category: "purchase_order",
          category_label: "Purchase Order",
          title: "PO Zenith 500",
          original_filename: "po500.pdf",
          extraction_status: "completed",
          review_status: "accepted",
          overall_confidence: 0.96,
        },
        {
          document_id: "doc-inv",
          category: "tax_invoice",
          category_label: "Tax Invoice",
          title: "Tax Invoice 77",
          original_filename: "inv77.pdf",
          extraction_status: "completed",
          review_status: "needs_review",
          overall_confidence: 0.61,
        },
      ],
      left_document: {
        document_id: "doc-po",
        category: "purchase_order",
        category_label: "Purchase Order",
        title: "PO Zenith 500",
        original_filename: "po500.pdf",
        extraction_status: "completed",
        review_status: "accepted",
        overall_confidence: 0.96,
      },
      right_document: {
        document_id: "doc-inv",
        category: "tax_invoice",
        category_label: "Tax Invoice",
        title: "Tax Invoice 77",
        original_filename: "inv77.pdf",
        extraction_status: "completed",
        review_status: "needs_review",
        overall_confidence: 0.61,
      },
      summary: "Comparing Purchase Order vs Tax Invoice: 1 matched, 1 mismatched.",
      matched_fields_count: 1,
      mismatched_fields_count: 1,
      missing_fields_count: 0,
      uncertain_fields_count: 0,
      field_rows: [
        {
          field_key: "buyer_name",
          field_label: "Buyer Name",
          status: "match",
          left: { value: "Bharat Heavy", confidence: 0.95, review_status: "accepted", source_page: 1, is_uncertain: false },
          right: { value: "Bharat Heavy", confidence: 0.94, review_status: "accepted", source_page: 1, is_uncertain: false },
          note: "Values align.",
        },
        {
          field_key: "grand_total",
          field_label: "Grand Total",
          status: "mismatch",
          left: { value: "75000.00", confidence: 0.97, review_status: "accepted", source_page: 1, is_uncertain: false },
          right: { value: "82000.00", confidence: 0.93, review_status: "accepted", source_page: 1, is_uncertain: false },
          note: "Difference: 7000",
        },
      ],
      line_rows: [],
    });

    render(
      <MemoryRouter>
        <SmartDocumentComparison transactionId="txn-1" />
      </MemoryRouter>,
    );

    expect(await screen.findByText("Buyer Name")).toBeInTheDocument();
    expect(screen.getByText("Grand Total")).toBeInTheDocument();

    await user.click(screen.getByLabelText(/Differences only/i));
    expect(screen.queryByText("Buyer Name")).not.toBeInTheDocument();
    expect(screen.getByText("Grand Total")).toBeInTheDocument();
  });

  it("renders EvidenceRiskRadarPanel category filtering and Payment Delay Intelligence", async () => {
    const user = userEvent.setup({ delay: null });

    vi.mocked(api.getRiskRadar).mockResolvedValue({
      total_open_transactions: 2,
      transactions_at_risk: 1,
      total_risk_signals: 2,
      critical_or_high_count: 1,
      overdue_claims_count: 1,
      category_breakdown: [
        {
          category: "price_amount_mismatch",
          label: "Price & Amount Mismatches",
          issue_count: 1,
          affected_transactions_count: 1,
          highest_severity: "critical",
        },
        {
          category: "missing_documents",
          label: "Missing Documents & Fields",
          issue_count: 1,
          affected_transactions_count: 1,
          highest_severity: "medium",
        },
      ],
      risk_items: [
        {
          risk_id: "r-1",
          category: "price_amount_mismatch",
          category_label: "Price & Amount Mismatches",
          severity: "critical",
          transaction_id: "txn-1",
          transaction_code: "TXN-2026-0001",
          transaction_title: "CNC Gear Assembly",
          buyer_name: "Bharat Heavy Equipments",
          claimed_amount: "75000.00",
          currency: "INR",
          title: "Invoice exceeds PO amount",
          evidence_detail: "Invoice 82000 exceeds PO 75000.",
          suggested_resolution: "Attach PO amendment.",
          target_url: "/readiness/txn-1",
        },
        {
          risk_id: "r-2",
          category: "missing_documents",
          category_label: "Missing Documents & Fields",
          severity: "medium",
          transaction_id: "txn-1",
          transaction_code: "TXN-2026-0001",
          transaction_title: "CNC Gear Assembly",
          buyer_name: "Bharat Heavy Equipments",
          claimed_amount: "75000.00",
          currency: "INR",
          title: "Missing buyer-signed GRN",
          evidence_detail: "GRN not uploaded.",
          suggested_resolution: "Upload GRN.",
          target_url: "/transactions/txn-1",
        },
      ],
      payment_delay_blockers: [
        {
          transaction_id: "txn-1",
          transaction_code: "TXN-2026-0001",
          transaction_title: "CNC Gear Assembly",
          buyer_name: "Bharat Heavy Equipments",
          claimed_amount: "75000.00",
          currency: "INR",
          payment_due_date: "2026-10-10",
          days_past_due: 5,
          pending_followups_count: 1,
          overdue_followups_count: 1,
          discrepancy_count: 1,
          missing_docs_count: 2,
          uncertain_count: 1,
          severity: "critical",
          blocker_reasons: ["Invoice payment due date passed 5 day(s) ago."],
          explanation: "Documented payment blockers present.",
          recommended_action: "Resolve Invoice exceeds PO amount.",
          target_url: "/readiness/txn-1",
        },
      ],
      generated_at: "2026-10-15T10:00:00Z",
      disclaimer: "Reflects documented blockers only.",
    });

    render(
      <MemoryRouter>
        <EvidenceRiskRadarPanel />
      </MemoryRouter>,
    );

    expect(await screen.findByText("Invoice exceeds PO amount")).toBeInTheDocument();
    expect(screen.getByText("Missing buyer-signed GRN")).toBeInTheDocument();
    expect(screen.getByText("5d past due")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Price & Amount Mismatches/i }));
    expect(screen.getByText("Invoice exceeds PO amount")).toBeInTheDocument();
    expect(screen.queryByText("Missing buyer-signed GRN")).not.toBeInTheDocument();
  });

  it("supports verification and quality filters on DocumentsPage", async () => {
    const user = userEvent.setup({ delay: null });

    vi.mocked(api.listTransactions).mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      page_size: 100,
      total_pages: 1,
      status_counts: { all: 0, draft: 0, active: 0, archived: 0 },
    });
    vi.mocked(api.listBusinessDocuments).mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      page_size: 15,
      total_pages: 1,
      category_counts: {
        all: 0,
        purchase_order: 0,
        tax_invoice: 0,
        delivery_challan: 0,
        goods_receipt_note: 0,
        other: 0,
      },
      max_file_size_bytes: 10485760,
    });

    render(
      <MemoryRouter>
        <DocumentsPage />
      </MemoryRouter>,
    );

    await screen.findByText("Document Centre");
    await user.selectOptions(screen.getByLabelText("Filter by verification status"), "mismatch_detected");
    await user.selectOptions(screen.getByLabelText("Filter by document quality"), "low_quality");

    expect(api.listBusinessDocuments).toHaveBeenLastCalledWith(
      expect.objectContaining({
        verification_status: "mismatch_detected",
        quality_grade: "low_quality",
      }),
    );
  });
});
