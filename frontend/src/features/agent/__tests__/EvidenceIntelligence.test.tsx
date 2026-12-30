import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AgentSourceCitations } from "@/features/agent/AgentSourceCitations";
import { ExtractionReviewPage } from "@/features/documents/ExtractionReviewPage";
import { EvidenceIntelligencePage } from "@/pages/EvidenceIntelligencePage";
import * as api from "@/lib/api";
import type {
  AgentChatResponse,
  AgentSummaryResponse,
  DocumentDetailResponse,
  ExtractionRunDetailResponse,
  TransactionSummary,
} from "@/types/api";

vi.mock("@/features/auth/AuthContext", () => ({
  useAuth: () => ({
    membershipRole: "owner",
    user: { id: "u-1", full_name: "Priya Sharma", email: "priya@example.com", status: "active" },
    business: { id: "b-1", business_name: "Zenith Forge", gstin: "27AABCZ1234F1Z5" },
  }),
}));

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    listTransactions: vi.fn(),
    getAgentSummary: vi.fn(),
    getAgentSuggestions: vi.fn(),
    listAgentConversations: vi.fn(),
    postAgentChat: vi.fn(),
    clearAgentConversation: vi.fn(),
    runTransactionVerification: vi.fn(),
    getDocumentDetail: vi.fn(),
    listDocumentExtractions: vi.fn(),
    getDocumentExtraction: vi.fn(),
  };
});

const SAMPLE_TXN: TransactionSummary = {
  id: "txn-1",
  transaction_code: "TXN-2026-101",
  title: "Precision Shafts Supply",
  buyer_name: "Acme Assemblies Ltd",
  po_number: "PO-2026-101",
  invoice_number: "INV-2026-101",
  invoice_date: "2026-10-15",
  claimed_amount: "118000.00",
  currency: "INR",
  payment_due_date: "2026-11-14",
  status: "active",
  created_at: "2026-10-01T10:00:00Z",
  updated_at: "2026-10-15T10:00:00Z",
};

function makeSummary(overrides: Partial<AgentSummaryResponse> = {}): AgentSummaryResponse {
  return {
    transaction_id: "txn-1",
    transaction_code: "TXN-2026-101",
    transaction_title: "Precision Shafts Supply",
    transaction_status: "active",
    buyer_name: "Acme Assemblies Ltd",
    supplier_name: "Zenith Forge",
    claimed_amount: "118000.00",
    currency: "INR",
    documents_total: 4,
    documents_processing_count: 0,
    documents_failed_count: 0,
    documents: [],
    has_verification_run: true,
    verification_run_id: "vrun-1",
    verification_status: "attention_required",
    verification_is_stale: false,
    open_findings_count: 2,
    missing_evidence_items: [
      {
        issue_key: "MISSING_DOC_GOODS_RECEIPT_NOTE",
        title: "Missing Goods Receipt Note",
        missing_or_incomplete: "No Goods Receipt Note has been uploaded.",
        why_required: "Records buyer acceptance.",
        likely_document: "Goods Receipt Note",
        suggested_action: "Upload GRN.",
        requires_human_review: true,
        citations: [],
      },
    ],
    finding_interpretations: [
      {
        rule_code: "CUMULATIVE_DELIVERY_VS_PO",
        finding_type: "partial_delivery",
        severity: "medium",
        status: "warning",
        title: "Partial delivery across 2 Delivery Challan(s)",
        what_was_detected: "Challans document 90 units out of 100 ordered.",
        expected_value: "100",
        actual_value: "90",
        why_it_matters: "10 units remain unaccounted in delivery evidence.",
        where_to_verify: "PO, DC-1, DC-2",
        recommended_next_step: "Upload remaining challan or confirm partial supply.",
        citations: [
          {
            document_id: "doc-dc1",
            document_name: "DC-1.pdf",
            category: "delivery_challan",
            page_number: 1,
            field_key: "total_delivered_quantity",
            field_label: "Total Delivered Quantity",
            extracted_value: "60",
            value_origin: "confirmed_finding",
            finding_rule_code: "CUMULATIVE_DELIVERY_VS_PO",
            target_url: "/documents/doc-dc1/review?page=1&field=total_delivered_quantity",
          },
        ],
      },
    ],
    uncertain_fields: [],
    human_corrected_fields: [],
    recommended_actions: [
      {
        priority: "high",
        title: "Upload missing Goods Receipt Note",
        reason: "Buyer receipt confirmation missing.",
        target_label: "Open Case",
        target_url: "/transactions/txn-1",
      },
    ],
    evidence_brief: {
      headline: "10 unit(s) unaccounted in delivery challans; 1 evidence gap(s).",
      verified_facts: [
        "Purchase Order records 100 total unit(s).",
        "2 Delivery Challan(s) document 90 cumulative dispatched unit(s).",
      ],
      system_findings: [
        "[WARNING] Partial delivery across 2 Delivery Challan(s): 90 of 100 documented.",
      ],
      assumptions_and_caveats: [
        "Evidence gaps do not constitute fraud; human review decides next steps.",
      ],
      quantity_reconciliation: {
        ordered_total: "100",
        invoiced_total: "100",
        delivered_total: "90",
        received_total: null,
        delivery_gap: "10",
        receipt_gap: null,
      },
    },
    ...overrides,
  };
}

describe("Phase 3.5 Evidence Intelligence UI & Source Navigation", () => {
  beforeEach(() => {
    vi.mocked(api.listTransactions).mockResolvedValue({
      items: [SAMPLE_TXN],
      total: 1,
      page: 1,
      page_size: 100,
      total_pages: 1,
      status_counts: { all: 1, draft: 0, active: 1, archived: 0 },
    });
    vi.mocked(api.getAgentSuggestions).mockResolvedValue({
      transaction_id: "txn-1",
      suggestions: [
        {
          id: "delivery_summary",
          label: "Summarize delivery quantities",
          question: "Summarize ordered PO quantities versus cumulative Delivery Challan quantities.",
          category: "delivery",
        },
      ],
    });
    vi.mocked(api.listAgentConversations).mockResolvedValue({
      transaction_id: "txn-1",
      conversations: [],
    });
  });

  it("renders source citations with value origin badges and deep-link URLs", () => {
    render(
      <MemoryRouter>
        <AgentSourceCitations
          citations={[
            {
              document_id: "doc-inv-1",
              document_name: "Invoice.pdf",
              category: "tax_invoice",
              page_number: 2,
              field_key: "grand_total",
              field_label: "Grand Total",
              extracted_value: "118000.00",
              value_origin: "human_corrected",
              finding_rule_code: null,
              target_url: "/documents/doc-inv-1/review?page=2&field=grand_total",
            },
          ]}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText("Human Corrected")).toBeInTheDocument();
    const link = screen.getByRole("link");
    expect(link).toHaveAttribute("href", "/documents/doc-inv-1/review?page=2&field=grand_total");
    expect(link).toHaveTextContent("Invoice.pdf · Page 2 · Grand Total · = 118000.00");
  });

  it("renders empty transaction state when no transactions exist", async () => {
    vi.mocked(api.listTransactions).mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      page_size: 100,
      total_pages: 1,
      status_counts: { all: 0, draft: 0, active: 0, archived: 0 },
    });

    render(
      <MemoryRouter>
        <EvidenceIntelligencePage />
      </MemoryRouter>,
    );

    expect(await screen.findByText("No transaction selected")).toBeInTheDocument();
  });

  it("renders executive evidence brief, stale alert, grounded chat, new thread, and error retry", async () => {
    const user = userEvent.setup({ delay: null });
    vi.mocked(api.getAgentSummary).mockResolvedValue(
      makeSummary({ verification_is_stale: true }),
    );

    const chatReply: AgentChatResponse = {
      conversation_id: "conv-1",
      transaction_id: "txn-1",
      user_message: {
        id: "m-1",
        conversation_id: "conv-1",
        role: "user",
        content: "Summarize ordered PO quantities versus cumulative Delivery Challan quantities.",
        evidence_status: null,
        stale_verification_flag: true,
        confirmed_findings_summary: [],
        missing_or_uncertain_notes: [],
        recommended_next_steps: [],
        caveat: null,
        citations: [],
        ai_provider: null,
        ai_model: null,
        created_at: "2026-10-16T10:00:00Z",
      },
      assistant_message: {
        id: "m-2",
        conversation_id: "conv-1",
        role: "assistant",
        content: "PO specifies 100 units, Invoice 100 units, and 2 Delivery Challans total 90 units (10 unaccounted).",
        evidence_status: "grounded",
        stale_verification_flag: true,
        confirmed_findings_summary: ["10 units unaccounted in delivery challans."],
        missing_or_uncertain_notes: ["GRN missing."],
        recommended_next_steps: ["Upload remaining Delivery Challan or GRN."],
        caveat: "Verification results are stale.",
        citations: [
          {
            document_id: "doc-dc1",
            document_name: "DC-1.pdf",
            category: "delivery_challan",
            page_number: 1,
            field_key: "total_delivered_quantity",
            field_label: "Total Delivered Quantity",
            extracted_value: "60",
            value_origin: "confirmed_finding",
            finding_rule_code: "CUMULATIVE_DELIVERY_VS_PO",
            target_url: "/documents/doc-dc1/review?page=1&field=total_delivered_quantity",
          },
        ],
        ai_provider: "gemini",
        ai_model: "gemini-2.5-flash",
        created_at: "2026-10-16T10:00:02Z",
      },
    };
    vi.mocked(api.postAgentChat).mockResolvedValueOnce(chatReply);

    render(
      <MemoryRouter>
        <EvidenceIntelligencePage />
      </MemoryRouter>,
    );

    expect(
      await screen.findByText("10 unit(s) unaccounted in delivery challans; 1 evidence gap(s)."),
    ).toBeInTheDocument();
    expect(screen.getByText("Verification results are stale")).toBeInTheDocument();
    expect(screen.getByText("GRN Received")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Summarize delivery quantities/i }));
    expect(
      await screen.findByText(/2 Delivery Challans total 90 units/i),
    ).toBeInTheDocument();
    expect(screen.getByText("Grounded in Records")).toBeInTheDocument();

    // Error state + retry when provider fails
    vi.mocked(api.postAgentChat).mockRejectedValueOnce(
      new api.ApiRequestError("Gemini API key is not configured.", 503),
    );
    await user.click(screen.getByRole("button", { name: /New Thread/i }));
    const input = screen.getByLabelText("Ask Evidence Intelligence question");
    await user.type(input, "What is missing?");
    await user.click(screen.getByRole("button", { name: /Analyze/i }));

    expect(await screen.findByText("Gemini API key is not configured.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry Question" })).toBeInTheDocument();
    expect(api.postAgentChat).toHaveBeenLastCalledWith("txn-1", {
      question: "What is missing?",
      conversation_id: null,
      new_conversation: true,
    });
  });

  it("deep-links from citation query params into ExtractionReviewPage and highlights target field", async () => {
    const docDetail: DocumentDetailResponse = {
      id: "doc-inv-1",
      transaction_id: "txn-1",
      transaction_code: "TXN-2026-101",
      transaction_title: "Precision Shafts Supply",
      buyer_name: "Acme Assemblies Ltd",
      category: "tax_invoice",
      document_status: "extracted",
      title: "Tax Invoice #101",
      notes: null,
      current_version_number: 1,
      original_filename: "invoice.pdf",
      detected_mime_type: "application/pdf",
      file_size_bytes: 2048,
      sha256_hash: "abc",
      uploaded_by_name: "Priya",
      latest_extraction_run_id: "run-1",
      latest_extraction_status: "completed",
      latest_extraction_review_status: "pending_review",
      latest_extraction_confidence: 0.95,
      created_at: "2026-10-15T10:00:00Z",
      updated_at: "2026-10-15T10:00:00Z",
      versions: [],
      activities: [],
    };
    const extractionRun: ExtractionRunDetailResponse = {
      id: "run-1",
      document_id: "doc-inv-1",
      transaction_id: "txn-1",
      version_number: 1,
      document_category: "tax_invoice",
      processing_status: "completed",
      review_status: "pending_review",
      extraction_method: "pymupdf_text",
      ai_provider: "gemini",
      ai_model: "gemini-2.5-flash",
      page_count: 2,
      overall_confidence: 0.95,
      missing_fields: [],
      error_message: null,
      attempt_count: 1,
      started_at: "2026-10-15T10:00:00Z",
      completed_at: "2026-10-15T10:00:05Z",
      reviewed_at: null,
      created_at: "2026-10-15T10:00:00Z",
      updated_at: "2026-10-15T10:00:05Z",
      raw_extracted_text: "Page 2 Grand Total 118000.00",
      page_summaries: [],
      fields: [
        {
          id: "f-total",
          field_group: "amounts",
          field_key: "grand_total",
          field_label: "Grand Total",
          value_type: "decimal",
          extracted_value: "118000.00",
          corrected_value: null,
          effective_value: "118000.00",
          confidence: 0.96,
          source_page: 2,
          source_snippet: "Grand Total 118000.00",
          review_status: "pending",
          review_note: null,
          reviewed_at: null,
          display_order: 1,
        },
      ],
      line_items: [],
      review_events: [],
    };

    vi.mocked(api.getDocumentDetail).mockResolvedValue(docDetail);
    vi.mocked(api.listDocumentExtractions).mockResolvedValue({
      document_id: "doc-inv-1",
      runs: [],
    });
    vi.mocked(api.getDocumentExtraction).mockResolvedValue(extractionRun);

    render(
      <MemoryRouter initialEntries={["/documents/doc-inv-1/review?page=2&field=grand_total"]}>
        <Routes>
          <Route path="/documents/:documentId/review" element={<ExtractionReviewPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const highlighted = await screen.findByText("Grand Total");
    const row = highlighted.closest("[data-highlighted='true']");
    expect(row).not.toBeNull();
  });

  it("renders Copilot starter cards, structured finding/action cards, keyboard shortcuts, and drawer tabs", async () => {
    const user = userEvent.setup({ delay: null });
    const onNavigate = vi.fn();

    vi.mocked(api.getAgentSummary).mockResolvedValue(
      makeSummary({
        readiness_status: "ACTION_REQUIRED",
        readiness_headline: "1 unit price variance detected; GRN missing.",
      }),
    );
    vi.mocked(api.getAgentSuggestions).mockResolvedValueOnce({
      transaction_id: "txn-1",
      suggestions: [],
    });

    const structuredReply: AgentChatResponse = {
      conversation_id: "conv-copilot",
      transaction_id: "txn-1",
      user_message: {
        id: "m-u1",
        conversation_id: "conv-copilot",
        role: "user",
        content: "Compare Purchase Order, Tax Invoice, Delivery Challan, and GRN quantities, dates, and amounts.",
        evidence_status: null,
        stale_verification_flag: false,
        confirmed_findings_summary: [],
        missing_or_uncertain_notes: [],
        recommended_next_steps: [],
        caveat: null,
        citations: [],
        ai_provider: null,
        ai_model: null,
        created_at: "2026-10-16T10:00:00Z",
      },
      assistant_message: {
        id: "m-a1",
        conversation_id: "conv-copilot",
        role: "assistant",
        content: "**Invoice INV-2026-101** shows a unit rate difference.",
        evidence_status: "grounded",
        review_status: "attention_required",
        stale_verification_flag: false,
        why_it_matters: "Unexplained pricing variance delays buyer accounts-payable release.",
        verified_facts: ["PO-2026-101 ordered 100 units at 1,000.00 INR."],
        confirmed_findings_summary: ["Unit pricing variance on line 1."],
        missing_or_uncertain_notes: ["Goods Receipt Note not uploaded yet."],
        recommended_next_steps: ["Confirm unit rate amendment or issue revised invoice."],
        checklist_items: ["Upload buyer-signed GRN for this shipment."],
        transaction_snapshot: {
          transaction_code: "TXN-2026-101",
          supplier_name: "Zenith Forge",
          buyer_name: "Acme Assemblies Ltd",
          claimed_amount: "118000.00",
          currency: "INR",
          documents_count: 3,
          verification_status: "Attention Required",
        },
        document_analyses: [
          {
            category: "purchase_order",
            label: "Purchase Order",
            availability: "Uploaded",
            extraction_status: "Completed",
            extracted_summary: "Ref PO-2026-101 · Qty 100",
            validation_result: "Consistent with available evidence",
            review_url: "/documents/doc-po-1/review",
          },
          {
            category: "goods_receipt_note",
            label: "Goods Receipt Note",
            availability: "Missing",
            extraction_status: "Missing",
            extracted_summary: "No document uploaded yet",
            validation_result: "Missing document",
            review_url: "/transactions/txn-1",
          },
        ],
        risk_assessment: {
          level: "Medium",
          rationale: "1 core document(s) missing and delivery gap identified.",
        },
        verification_conclusion: "Attention Required",
        comparison_rows: [
          {
            dimension: "Total Quantity",
            po_value: "100",
            invoice_value: "100",
            challan_value: "90",
            grn_value: "Missing",
            status: "warning",
          },
        ],
        finding_cards: [
          {
            rule_code: "CUMULATIVE_DELIVERY_VS_PO",
            finding_category: "Quantity Inconsistency",
            title: "Partial delivery across 2 Delivery Challan(s)",
            severity: "medium",
            status: "warning",
            source_document: "DC-1.pdf",
            page_number: 1,
            field_label: "Total Delivered Quantity",
            expected_value: "100",
            actual_value: "90",
            difference_identified: "-10",
            explanation: "Challans document 90 units out of 100 ordered.",
            recommended_action: "Upload remaining challan or confirm partial supply.",
            target_url: "/documents/doc-dc1/review?page=1&field=total_delivered_quantity",
          },
        ],
        missing_evidence_details: [
          {
            issue_key: "MISSING_DOC_GOODS_RECEIPT_NOTE",
            title: "Missing Goods Receipt Note",
            missing_or_incomplete: "No Goods Receipt Note uploaded.",
            why_required: "Records buyer acceptance and inspected quantities.",
            likely_document: "Goods Receipt Note",
            suggested_action: "Upload GRN.",
            requires_human_review: true,
            citations: [],
          },
        ],
        action_links: [
          {
            priority: "high",
            title: "Inspect Tax Invoice Pricing",
            reason: "Review extracted line-item unit rate.",
            target_label: "Review Document",
            target_url: "/documents/doc-inv-1/review",
          },
        ],
        financial_impact: {
          currency: "INR",
          sufficient_evidence: true,
          total_monetary_variance: "INR 5,000.00",
          summary: "Confirmed monetary variance of INR 5,000.00 identified across primary totals.",
          items: [
            {
              label: "Tax Invoice vs Purchase Order Total",
              expected_amount: "INR 118,000.00",
              actual_amount: "INR 123,000.00",
              difference_amount: "+INR 5,000.00",
              explanation: "Tax Invoice total exceeds the Purchase Order total.",
            },
          ],
        },
        final_assessment: {
          classification: "Attention Required",
          readiness_status: "Action required before payment follow-up",
          reason: "Open pricing and delivery findings require confirmation.",
          can_establish_readiness: false,
        },
        relevant_sections: [
          "executive_summary",
          "transaction_overview",
          "evidence_assessment",
          "key_findings",
          "discrepancies",
          "financial_impact",
          "risk_assessment",
          "recommended_actions",
          "supporting_evidence",
          "final_assessment",
          "limitations",
        ],
        caveat: "AI explains verification rules; human review makes final decisions.",
        citations: [],
        ai_provider: "gemini",
        ai_model: "gemini-2.5-flash",
        created_at: "2026-10-16T10:00:02Z",
      },
    };
    vi.mocked(api.postAgentChat).mockResolvedValueOnce(structuredReply);
    vi.mocked(api.clearAgentConversation).mockResolvedValueOnce({ message: "Conversation cleared." });

    render(
      <MemoryRouter>
        <EvidenceIntelligencePage
          variant="drawer"
          initialTransactionId="txn-1"
          onNavigate={onNavigate}
        />
      </MemoryRouter>,
    );

    expect(await screen.findByText(/Evidence Analysis Ready/i)).toBeInTheDocument();
    expect(screen.getByText("Summarize my evidence")).toBeInTheDocument();
    expect(screen.getByText("What documents are missing?")).toBeInTheDocument();
    expect(screen.getByText("Compare my purchase order and invoice")).toBeInTheDocument();
    expect(screen.getByText("Explain all verification findings")).toBeInTheDocument();
    expect(screen.getByText("What should I fix first?")).toBeInTheDocument();
    expect(screen.getByText("Generate an evidence improvement checklist")).toBeInTheDocument();

    // Clicking a starter card triggers Copilot query and renders structured sections
    await user.click(screen.getByRole("button", { name: /Compare my purchase order and invoice/i }));

    expect(await screen.findByText("Review: Attention Required")).toBeInTheDocument();
    expect(screen.getByText("Conclusion: Attention Required")).toBeInTheDocument();
    expect(screen.getByText("Risk: Medium")).toBeInTheDocument();
    expect(screen.getByText("Transaction Information")).toBeInTheDocument();
    expect(screen.getByText("Evidence Analysis")).toBeInTheDocument();
    expect(screen.getByText("Quantity Inconsistency")).toBeInTheDocument();
    expect(screen.getByText("Document Evidence Comparison")).toBeInTheDocument();
    expect(screen.getByText("Evidence Improvement Checklist")).toBeInTheDocument();
    expect(screen.getByText("Upload buyer-signed GRN for this shipment.")).toBeInTheDocument();
    expect(screen.getByText("Why It Matters")).toBeInTheDocument();
    expect(
      screen.getByText("Unexplained pricing variance delays buyer accounts-payable release."),
    ).toBeInTheDocument();
    expect(screen.getByText("Verified Supporting Evidence")).toBeInTheDocument();
    expect(screen.getByText("Partial delivery across 2 Delivery Challan(s)")).toBeInTheDocument();
    expect(screen.getByText("-10")).toBeInTheDocument();
    expect(screen.getByText("Verification Results")).toBeInTheDocument();
    expect(screen.getByText("Financial Impact")).toBeInTheDocument();
    expect(screen.getByText("Monetary Variance: INR 5,000.00")).toBeInTheDocument();
    expect(screen.getByText("Tax Invoice vs Purchase Order Total")).toBeInTheDocument();
    expect(screen.getByText("Missing Evidence")).toBeInTheDocument();
    expect(screen.getByText(/Records buyer acceptance and inspected quantities\./i)).toBeInTheDocument();

    const actionLink = screen.getByRole("link", { name: /Inspect Tax Invoice Pricing/i });
    expect(actionLink).toHaveAttribute("href", "/documents/doc-inv-1/review");
    await user.click(actionLink);
    expect(onNavigate).toHaveBeenCalledTimes(1);

    // Copy response button works
    const copyBtn = screen.getByRole("button", { name: "Copy response" });
    await user.click(copyBtn);
    expect(await screen.findByText("Copied")).toBeInTheDocument();

    // Multi-line Shift+Enter does NOT submit; plain Enter submits
    vi.mocked(api.postAgentChat).mockResolvedValueOnce({
      ...structuredReply,
      user_message: { ...structuredReply.user_message, id: "m-u2", content: "Line 1 Line 2" },
      assistant_message: { ...structuredReply.assistant_message, id: "m-a2", content: "Follow-up answered." },
    });
    const textarea = screen.getByLabelText("Ask Evidence Intelligence question");
    await user.type(textarea, "Line 1{Shift>}{Enter}{/Shift}Line 2");
    expect(api.postAgentChat).toHaveBeenCalledTimes(1);
    await user.type(textarea, "{Enter}");
    expect(await screen.findByText("Follow-up answered.")).toBeInTheDocument();
    expect(api.postAgentChat).toHaveBeenCalledTimes(2);

    // Clear conversation opens confirmation dialog and deletes only after confirmation
    await user.click(screen.getByRole("button", { name: "Clear conversation" }));
    expect(await screen.findByText("Clear this conversation?")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Confirm Clear" }));
    expect(api.clearAgentConversation).toHaveBeenCalledWith("txn-1", "conv-copilot");

    // Drawer Summary & Gaps tab switch shows readiness / evidence brief
    await user.click(screen.getByRole("button", { name: /Summary & Gaps/i }));
    expect(
      await screen.findByText("10 unit(s) unaccounted in delivery challans; 1 evidence gap(s)."),
    ).toBeInTheDocument();
  });

  it("shows sign-in recovery prompt when Evidence Intelligence receives 401 Authentication required", async () => {
    vi.mocked(api.getAgentSummary).mockRejectedValueOnce(
      new api.ApiRequestError("Authentication required.", 401),
    );
    vi.mocked(api.getAgentSuggestions).mockResolvedValueOnce({
      transaction_id: "txn-1",
      suggestions: [],
    });
    vi.mocked(api.listAgentConversations).mockResolvedValueOnce({
      transaction_id: "txn-1",
      conversations: [],
    });

    render(
      <MemoryRouter>
        <EvidenceIntelligencePage />
      </MemoryRouter>,
    );

    expect(await screen.findByText("Unable to load Evidence Intelligence")).toBeInTheDocument();
    expect(
      screen.getByText(/Your workspace session has expired or needs re-authentication/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign In" })).toHaveAttribute("href", "/login");
  });

  it("clears previous conversation messages when switching transactions", async () => {
    const user = userEvent.setup({ delay: null });
    const txn2: TransactionSummary = {
      ...SAMPLE_TXN,
      id: "txn-2",
      transaction_code: "TXN-2026-202",
      title: "Copper Busbars Order",
      buyer_name: "Delta Switchgear",
    };
    vi.mocked(api.listTransactions).mockResolvedValue({
      items: [SAMPLE_TXN, txn2],
      total: 2,
      page: 1,
      page_size: 100,
      total_pages: 1,
      status_counts: { all: 2, draft: 0, active: 2, archived: 0 },
    });
    vi.mocked(api.getAgentSummary)
      .mockResolvedValueOnce(makeSummary())
      .mockResolvedValueOnce(
        makeSummary({
          transaction_id: "txn-2",
          transaction_code: "TXN-2026-202",
          transaction_title: "Copper Busbars Order",
          buyer_name: "Delta Switchgear",
        }),
      );
    vi.mocked(api.listAgentConversations)
      .mockResolvedValueOnce({
        transaction_id: "txn-1",
        conversations: [
          {
            id: "conv-1",
            transaction_id: "txn-1",
            title: "TXN-2026-101 Thread",
            created_at: "2026-10-16T10:00:00Z",
            updated_at: "2026-10-16T10:00:05Z",
            messages: [
              {
                id: "old-msg",
                conversation_id: "conv-1",
                role: "assistant",
                content: "Secret details from Transaction 1",
                evidence_status: "grounded",
                stale_verification_flag: false,
                confirmed_findings_summary: [],
                missing_or_uncertain_notes: [],
                recommended_next_steps: [],
                caveat: null,
                citations: [],
                ai_provider: "gemini",
                ai_model: "gemini-2.5-flash",
                created_at: "2026-10-16T10:00:05Z",
              },
            ],
          },
        ],
      })
      .mockResolvedValueOnce({ transaction_id: "txn-2", conversations: [] });

    render(
      <MemoryRouter>
        <EvidenceIntelligencePage />
      </MemoryRouter>,
    );

    expect(await screen.findByText("Secret details from Transaction 1")).toBeInTheDocument();

    const select = screen.getByLabelText("Active Claim Case");
    await user.selectOptions(select, "txn-2");

    expect(await screen.findByText(/Evidence Analysis Ready/i)).toBeInTheDocument();
    expect(screen.queryByText("Secret details from Transaction 1")).not.toBeInTheDocument();
  });

  it("renders Evidence Intelligence Panel categories, 6 findings filter tabs, expandable details, and Action Center Run Verification", async () => {
    const user = userEvent.setup({ delay: null });
    vi.mocked(api.runTransactionVerification).mockResolvedValueOnce({} as never);
    vi.mocked(api.getAgentSummary).mockResolvedValue(
      makeSummary({
        documents: [
          {
            document_id: "doc-po-1",
            title: "PO-2026-101.pdf",
            category: "purchase_order",
            version_number: 1,
            extraction_status: "completed",
            extraction_review_status: "accepted",
            overall_confidence: 0.96,
            review_url: "/documents/doc-po-1/review",
          },
        ],
        category_statuses: [
          {
            category: "purchase_order",
            label: "Purchase Order",
            upload_status: "uploaded",
            document_count: 1,
            extraction_status: "completed",
            verification_status: "verified",
            document_number: "PO-2026-101",
            document_date: "2026-10-01",
            total_amount: "118000.00",
            total_quantity: "100",
            outstanding_issues: [],
            primary_document_id: "doc-po-1",
            review_url: "/documents/doc-po-1/review",
            upload_url: "/transactions/txn-1",
          },
          {
            category: "tax_invoice",
            label: "Tax Invoice",
            upload_status: "uploaded",
            document_count: 1,
            extraction_status: "completed",
            verification_status: "mismatch",
            document_number: "INV-2026-101",
            document_date: "2026-10-15",
            total_amount: "128000.00",
            total_quantity: "100",
            outstanding_issues: ["Invoice total exceeds PO ceiling"],
            primary_document_id: "doc-inv-1",
            review_url: "/documents/doc-inv-1/review",
            upload_url: "/transactions/txn-1",
          },
          {
            category: "delivery_challan",
            label: "Delivery Challan",
            upload_status: "uploaded",
            document_count: 2,
            extraction_status: "completed",
            verification_status: "attention",
            document_number: "DC-1, DC-2",
            document_date: "2026-10-10",
            total_amount: null,
            total_quantity: "90",
            outstanding_issues: ["Partial delivery across 2 Delivery Challan(s)"],
            primary_document_id: "doc-dc-1",
            review_url: "/documents/doc-dc-1/review",
            upload_url: "/transactions/txn-1",
          },
          {
            category: "goods_receipt_note",
            label: "Goods Receipt Note",
            upload_status: "missing",
            document_count: 0,
            extraction_status: null,
            verification_status: "missing",
            document_number: null,
            document_date: null,
            total_amount: null,
            total_quantity: null,
            outstanding_issues: ["Upload Goods Receipt Note to complete evidence chain."],
            primary_document_id: null,
            review_url: null,
            upload_url: "/transactions/txn-1",
          },
        ],
        verified_findings: [
          {
            rule_code: "PO_NUMBER_PRESENT",
            finding_type: "reference_match",
            severity: "low",
            status: "pass",
            title: "PO Reference Verified",
            what_was_detected: "PO-2026-101 matches transaction PO reference.",
            expected_value: "PO-2026-101",
            actual_value: "PO-2026-101",
            why_it_matters: "Confirms invoice links to an authorized PO.",
            where_to_verify: "PO-2026-101.pdf",
            recommended_next_step: "No corrective action needed.",
            citations: [],
          },
        ],
      }),
    );

    render(
      <MemoryRouter>
        <EvidenceIntelligencePage />
      </MemoryRouter>,
    );

    expect(await screen.findByText("Evidence Intelligence Panel")).toBeInTheDocument();
    expect(screen.getByText("Purchase Order")).toBeInTheDocument();
    expect(screen.getByText("Tax Invoice")).toBeInTheDocument();
    expect(screen.getByText("Delivery Challan")).toBeInTheDocument();
    expect(screen.getByText("Goods Receipt Note")).toBeInTheDocument();

    // All 6 Findings filter tabs render
    expect(screen.getByRole("button", { name: /All Findings/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Missing Evidence/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Verified/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Potential Mismatches/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Confirmed Discrepancies/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Uncertain Extractions/i })).toBeInTheDocument();

    // Verified tab shows passed finding with expandable details
    await user.click(screen.getByRole("button", { name: /^Verified/i }));
    expect(await screen.findByText("PO Reference Verified")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Inspect details/i }));
    expect(screen.getByText(/Confirms invoice links to an authorized PO/i)).toBeInTheDocument();

    // Action Center Run Verification invokes runTransactionVerification
    await user.click(screen.getByRole("button", { name: /Run Verification/i }));
    expect(api.runTransactionVerification).toHaveBeenCalledWith("txn-1");
  });

  it("renders FinalAssessmentCard, zero-evidence guidance, regenerate action, empty input guard, and 503 AI unavailable state", async () => {
    const user = userEvent.setup({ delay: null });
    vi.mocked(api.getAgentSummary).mockResolvedValue(
      makeSummary({
        documents_total: 0,
        has_verification_run: false,
        verification_status: null,
        open_findings_count: 0,
        finding_interpretations: [],
      }),
    );

    const zeroDocReply: AgentChatResponse = {
      conversation_id: "conv-zero",
      transaction_id: "txn-1",
      user_message: {
        id: "m-zu1",
        conversation_id: "conv-zero",
        role: "user",
        content: "Analyze this transaction.",
        evidence_status: null,
        stale_verification_flag: false,
        confirmed_findings_summary: [],
        missing_or_uncertain_notes: [],
        recommended_next_steps: [],
        caveat: null,
        citations: [],
        ai_provider: null,
        ai_model: null,
        created_at: "2026-10-16T10:00:00Z",
      },
      assistant_message: {
        id: "m-za1",
        conversation_id: "conv-zero",
        role: "assistant",
        content: "Required supporting documents have not been uploaded yet.",
        evidence_status: "insufficient_evidence",
        response_mode: "analytical",
        review_status: "missing",
        stale_verification_flag: false,
        confirmed_findings_summary: [],
        missing_or_uncertain_notes: [],
        recommended_next_steps: ["Upload the Purchase Order."],
        final_assessment: {
          readiness_status: "Not established",
          reason: "Required supporting evidence is unavailable.",
          can_establish_readiness: false,
        },
        relevant_sections: [
          "executive_summary",
          "recommended_actions",
          "final_assessment",
        ],
        caveat: null,
        citations: [],
        ai_provider: "gemini",
        ai_model: "gemini-2.5-flash",
        created_at: "2026-10-16T10:00:01Z",
      },
    };
    vi.mocked(api.postAgentChat)
      .mockResolvedValueOnce(zeroDocReply)
      .mockRejectedValueOnce(
        new api.ApiRequestError(
          "Gemini API key is not configured. AI provider unavailable.",
          503,
        ),
      );

    render(
      <MemoryRouter>
        <EvidenceIntelligencePage />
      </MemoryRouter>,
    );

    expect(await screen.findByText("No supporting documents uploaded yet")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 1, name: "PRAMAAN Evidence Intelligence" }),
    ).toBeInTheDocument();

    const submitBtn = screen.getByRole("button", { name: /Analyze/i });
    expect(submitBtn).toBeDisabled();

    const textarea = screen.getByLabelText("Ask Evidence Intelligence question");
    await user.type(textarea, "   ");
    expect(submitBtn).toBeDisabled();

    await user.clear(textarea);
    await user.type(textarea, "Analyze this transaction.");
    await user.click(submitBtn);

    expect(await screen.findByText("Payment readiness: Not established")).toBeInTheDocument();
    expect(screen.getByText(/Required supporting evidence is unavailable/i)).toBeInTheDocument();

    // Regenerate triggers another call with force_refresh=true and skips extra listAgentConversations reload
    await user.click(screen.getByRole("button", { name: "Regenerate response" }));
    expect(api.postAgentChat).toHaveBeenCalledTimes(2);
    expect(api.postAgentChat).toHaveBeenLastCalledWith(
      "txn-1",
      expect.objectContaining({ force_refresh: true }),
    );
    expect(api.listAgentConversations).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("AI provider temporarily unavailable")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry Question" })).toBeInTheDocument();
  });

  it("recovers cleanly when an unrecognized initialTransactionId (such as a document ID) is passed", async () => {
    vi.mocked(api.getAgentSummary).mockResolvedValueOnce(makeSummary());
    vi.mocked(api.listAgentConversations).mockResolvedValueOnce({
      transaction_id: "txn-1",
      conversations: [],
    });

    render(
      <MemoryRouter>
        <EvidenceIntelligencePage
          variant="drawer"
          initialTransactionId="doc-id-not-a-txn"
          selectFirstTransaction
        />
      </MemoryRouter>,
    );

    expect(await screen.findByText(/Evidence Analysis Ready/i)).toBeInTheDocument();
    expect(api.getAgentSummary).toHaveBeenLastCalledWith("txn-1");
  });

  it("expands and collapses only the conversation history section without losing messages, draft text, or surrounding controls", async () => {
    const user = userEvent.setup({ delay: null });
    vi.mocked(api.getAgentSummary).mockResolvedValueOnce(makeSummary());
    vi.mocked(api.listAgentConversations).mockResolvedValueOnce({
      transaction_id: "txn-1",
      conversations: [
        {
          id: "conv-keep",
          transaction_id: "txn-1",
          title: "TXN-2026-101 Evidence Copilot",
          created_at: "2026-10-16T09:00:00Z",
          updated_at: "2026-10-16T09:00:05Z",
          messages: [
            {
              id: "m-u1",
              conversation_id: "conv-keep",
              role: "user",
              content: "Why is GRN marked missing?",
              evidence_status: null,
              stale_verification_flag: false,
              confirmed_findings_summary: [],
              missing_or_uncertain_notes: [],
              recommended_next_steps: [],
              caveat: null,
              citations: [],
              ai_provider: null,
              ai_model: null,
              created_at: "2026-10-16T09:00:00Z",
            },
            {
              id: "m-a1",
              conversation_id: "conv-keep",
              role: "assistant",
              content: "Buyer GRN has not been uploaded for this shipment.",
              evidence_status: "insufficient_evidence",
              response_mode: "analytical",
              stale_verification_flag: false,
              confirmed_findings_summary: [],
              missing_or_uncertain_notes: [],
              recommended_next_steps: ["Upload buyer-signed GRN."],
              caveat: null,
              citations: [],
              ai_provider: "gemini",
              ai_model: "gemini-2.5-flash",
              created_at: "2026-10-16T09:00:05Z",
            },
          ],
        },
      ],
    });

    render(
      <MemoryRouter>
        <EvidenceIntelligencePage variant="drawer" initialTransactionId="txn-1" />
      </MemoryRouter>,
    );

    expect(
      await screen.findByText("Buyer GRN has not been uploaded for this shipment."),
    ).toBeInTheDocument();

    const composer = screen.getByLabelText("Ask Evidence Intelligence question") as HTMLTextAreaElement;
    await user.type(composer, "Draft follow-up note");

    const expandBtn = screen.getByRole("button", { name: "Expand conversation" });
    expect(expandBtn).toHaveAttribute("title", "Expand conversation");
    await user.click(expandBtn);

    const collapseBtn = screen.getByRole("button", { name: "Collapse conversation" });
    expect(collapseBtn).toHaveAttribute("aria-pressed", "true");
    expect(collapseBtn).toHaveAttribute("title", "Collapse conversation");

    // Header, selector, tabs, New Thread, and composer all remain visible and state is preserved
    expect(screen.getByRole("button", { name: /New Thread/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Summary & Gaps/i })).toBeInTheDocument();
    expect(screen.getByText("Buyer GRN has not been uploaded for this shipment.")).toBeInTheDocument();
    expect(
      (screen.getByLabelText("Ask Evidence Intelligence question") as HTMLTextAreaElement).value,
    ).toBe("Draft follow-up note");

    await user.click(collapseBtn);
    expect(screen.getByRole("button", { name: "Expand conversation" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(screen.getByText("Buyer GRN has not been uploaded for this shipment.")).toBeInTheDocument();
    expect(
      (screen.getByLabelText("Ask Evidence Intelligence question") as HTMLTextAreaElement).value,
    ).toBe("Draft follow-up note");
  });
});
