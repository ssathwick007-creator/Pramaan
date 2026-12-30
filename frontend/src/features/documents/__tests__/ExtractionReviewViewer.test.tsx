import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ExtractionReviewPage } from "@/features/documents/ExtractionReviewPage";
import * as api from "@/lib/api";
import type { DocumentDetailResponse, ExtractionRunDetailResponse } from "@/types/api";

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
    getDocumentDetail: vi.fn(),
    listDocumentExtractions: vi.fn(),
    getDocumentExtraction: vi.fn(),
    updateExtractedField: vi.fn(),
  };
});

function makeDoc(overrides: Partial<DocumentDetailResponse> = {}): DocumentDetailResponse {
  return {
    id: "doc-pdf-1",
    transaction_id: "txn-1",
    transaction_code: "TXN-2026-0001",
    transaction_title: "Precision Gears Supply",
    buyer_name: "Bharat Heavy Components",
    category: "tax_invoice",
    document_status: "extracted",
    title: "Tax Invoice #INV-501",
    notes: null,
    current_version_number: 1,
    original_filename: "inv_501.pdf",
    detected_mime_type: "application/pdf",
    file_size_bytes: 51200,
    sha256_hash: "deadbeef1234",
    uploaded_by_name: "Supplier Owner",
    latest_extraction_run_id: "run-1",
    latest_extraction_status: "completed",
    latest_extraction_review_status: "pending_review",
    latest_extraction_confidence: 0.94,
    created_at: "2026-10-15T10:00:00Z",
    updated_at: "2026-10-15T10:00:00Z",
    versions: [],
    activities: [],
    ...overrides,
  };
}

function makeRun(
  overrides: Partial<ExtractionRunDetailResponse> = {},
): ExtractionRunDetailResponse {
  return {
    id: "run-1",
    document_id: "doc-pdf-1",
    transaction_id: "txn-1",
    version_number: 1,
    document_category: "tax_invoice",
    processing_status: "completed",
    review_status: "pending_review",
    extraction_method: "pymupdf_text",
    ai_provider: "gemini",
    ai_model: "gemini-2.5-flash",
    page_count: 15,
    overall_confidence: 0.94,
    missing_fields: [],
    error_message: null,
    attempt_count: 1,
    started_at: "2026-10-15T10:00:00Z",
    completed_at: "2026-10-15T10:00:04Z",
    reviewed_at: null,
    created_at: "2026-10-15T10:00:00Z",
    updated_at: "2026-10-15T10:00:04Z",
    raw_extracted_text: "Page 12 Grand Total 118000.00",
    page_summaries: [
      { page: 1, method: "pymupdf_text", char_count: 400, preview: "Invoice header" },
      { page: 12, method: "pymupdf_text", char_count: 350, preview: "Totals" },
    ],
    fields: [
      {
        id: "f-inv-no",
        field_group: "header",
        field_key: "invoice_number",
        field_label: "Invoice Number",
        value_type: "string",
        extracted_value: "INV-501",
        corrected_value: null,
        effective_value: "INV-501",
        confidence: 0.97,
        source_page: 1,
        source_snippet: "Tax Invoice INV-501",
        review_status: "pending",
        review_note: null,
        reviewed_at: null,
        display_order: 1,
      },
      {
        id: "f-total",
        field_group: "amounts",
        field_key: "grand_total",
        field_label: "Grand Total",
        value_type: "decimal",
        extracted_value: "118000.00",
        corrected_value: null,
        effective_value: "118000.00",
        confidence: 0.92,
        source_page: 12,
        source_snippet: "Grand Total 118,000.00",
        review_status: "pending",
        review_note: null,
        reviewed_at: null,
        display_order: 2,
      },
    ],
    line_items: [],
    review_events: [],
    ...overrides,
  };
}

describe("ExtractionReviewPage Document Viewer & Alignment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders fitted PDF viewer, full multi-page navigation, PDF zoom/fit controls, and field actions", async () => {
    const user = userEvent.setup({ delay: null });
    const run = makeRun();
    vi.mocked(api.getDocumentDetail).mockResolvedValue(makeDoc());
    vi.mocked(api.listDocumentExtractions).mockResolvedValue({
      document_id: "doc-pdf-1",
      runs: [],
    });
    vi.mocked(api.getDocumentExtraction).mockResolvedValue(run);
    vi.mocked(api.updateExtractedField).mockResolvedValue({
      ...run,
      fields: run.fields.map((f) =>
        f.id === "f-inv-no" ? { ...f, review_status: "accepted" } : f,
      ),
    });

    render(
      <MemoryRouter initialEntries={["/documents/doc-pdf-1/review"]}>
        <Routes>
          <Route path="/documents/:documentId/review" element={<ExtractionReviewPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const iframe = (await screen.findByTitle("Tax Invoice #INV-501")) as HTMLIFrameElement;
    expect(iframe.getAttribute("src")).toContain("#page=1&view=FitH&toolbar=0&navpanes=0");

    // Prev disabled on page 1, Next enabled on 15-page document
    const prevBtn = screen.getByRole("button", { name: "Previous page" });
    const nextBtn = screen.getByRole("button", { name: "Next page" });
    expect(prevBtn).toBeDisabled();
    expect(nextBtn).toBeEnabled();

    // Jump to page 12 via source page citation button on Grand Total
    await user.click(screen.getByRole("button", { name: "Page 12" }));
    const iframePage12 = screen.getByTitle("Tax Invoice #INV-501") as HTMLIFrameElement;
    expect(iframePage12.getAttribute("src")).toContain("#page=12&view=FitH&toolbar=0&navpanes=0");
    expect(prevBtn).toBeEnabled();

    // Select page 15 via page dropdown -> Next button disables cleanly
    const pageSelect = screen.getByLabelText("Select document page") as HTMLSelectElement;
    await user.selectOptions(pageSelect, "15");
    expect(pageSelect.value).toBe("15");
    expect(screen.getByRole("button", { name: "Next page" })).toBeDisabled();

    // Zoom In -> 125% -> Fit entire page -> Fit width
    await user.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(
      (screen.getByTitle("Tax Invoice #INV-501") as HTMLIFrameElement).getAttribute("src"),
    ).toContain("#page=15&zoom=125&toolbar=0&navpanes=0");

    await user.click(screen.getByRole("button", { name: "Fit entire page" }));
    expect(
      (screen.getByTitle("Tax Invoice #INV-501") as HTMLIFrameElement).getAttribute("src"),
    ).toContain("#page=15&view=Fit&toolbar=0&navpanes=0");

    await user.click(screen.getByRole("button", { name: "Fit document width" }));
    expect(
      (screen.getByTitle("Tax Invoice #INV-501") as HTMLIFrameElement).getAttribute("src"),
    ).toContain("#page=15&view=FitH&toolbar=0&navpanes=0");

    // Download and Open links remain present
    expect(screen.getByRole("link", { name: "Open original document in new tab" })).toHaveAttribute(
      "target",
      "_blank",
    );
    expect(screen.getByRole("link", { name: "Download original document" })).toBeInTheDocument();

    // Field acceptance calls backend cleanly
    await user.click(screen.getByRole("button", { name: "Accept Invoice Number" }));
    expect(api.updateExtractedField).toHaveBeenCalledWith("run-1", "f-inv-no", {
      review_status: "accepted",
      corrected_value: undefined,
      review_note: undefined,
    });
  });

  it("centers image documents and supports smooth stepped zoom without clipping", async () => {
    const user = userEvent.setup({ delay: null });
    vi.mocked(api.getDocumentDetail).mockResolvedValue(
      makeDoc({
        id: "doc-img-1",
        title: "Challan Scan",
        original_filename: "challan.png",
        detected_mime_type: "image/png",
      }),
    );
    vi.mocked(api.listDocumentExtractions).mockResolvedValue({
      document_id: "doc-img-1",
      runs: [],
    });
    vi.mocked(api.getDocumentExtraction).mockResolvedValue(
      makeRun({
        document_id: "doc-img-1",
        page_count: 1,
        extraction_method: "rapidocr_image",
      }),
    );

    render(
      <MemoryRouter initialEntries={["/documents/doc-img-1/review"]}>
        <Routes>
          <Route path="/documents/:documentId/review" element={<ExtractionReviewPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const img = (await screen.findByAltText("Challan Scan")) as HTMLImageElement;
    expect(img.className).toContain("object-contain");
    expect(img.className).toContain("m-auto");

    await user.click(screen.getByRole("button", { name: "Zoom in" }));
    expect((screen.getByAltText("Challan Scan") as HTMLImageElement).style.width).toBe("125%");

    await user.click(screen.getByRole("button", { name: "Fit document width" }));
    expect((screen.getByAltText("Challan Scan") as HTMLImageElement).className).toContain(
      "object-contain",
    );
  });
});
