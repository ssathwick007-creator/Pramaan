from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
import re

_MONEY_TOLERANCE = Decimal("1.00")
_PRICE_TOLERANCE = Decimal("0.01")
_QTY_TOLERANCE = Decimal("0.0001")


@dataclass(frozen=True)
class FieldEvidence:
    field_key: str
    field_label: str
    value: str | None
    confidence: float | None
    review_status: str
    source_page: int | None


@dataclass(frozen=True)
class LineItemEvidence:
    line_number: int
    product_code: str | None
    description: str | None
    quantity: Decimal | None
    unit: str | None
    unit_price: Decimal | None
    taxable_amount: Decimal | None
    gst_rate: Decimal | None
    gst_amount: Decimal | None
    total_amount: Decimal | None
    delivered_quantity: Decimal | None
    received_quantity: Decimal | None
    confidence: float | None
    review_status: str
    source_page: int | None


@dataclass(frozen=True)
class DocEvidence:
    document_id: str
    title: str
    category: str
    version_number: int
    extraction_run_id: str | None
    extraction_status: str | None  # None | pending | processing | completed | failed
    extraction_review_status: str | None
    overall_confidence: float | None
    fields: dict[str, FieldEvidence] = field(default_factory=dict)
    line_items: list[LineItemEvidence] = field(default_factory=list)


@dataclass(frozen=True)
class TransactionContextInput:
    transaction_id: str
    transaction_code: str
    po_number: str
    po_date: date | None
    invoice_number: str
    invoice_date: date
    buyer_name: str
    buyer_gstin: str | None
    supplier_name: str
    supplier_gstin: str | None
    claimed_amount: Decimal
    currency: str


@dataclass
class CitationInput:
    document_id: str | None
    title: str
    category: str
    version_number: int | None = None
    extraction_run_id: str | None = None
    source_page: int | None = None
    field_key: str | None = None
    field_label: str | None = None

    def to_dict(self) -> dict:
        return {
            "document_id": self.document_id,
            "title": self.title,
            "category": self.category,
            "version_number": self.version_number,
            "extraction_run_id": self.extraction_run_id,
            "source_page": self.source_page,
            "field_key": self.field_key,
            "field_label": self.field_label,
        }


@dataclass
class FindingDraft:
    rule_code: str
    finding_type: str
    severity: str
    status: str  # pass | warning | fail | missing | uncertain
    title: str
    expected_value: str | None
    actual_value: str | None
    variance_amount: Decimal | None
    affected_documents: list[CitationInput]
    explanation: str
    recommended_action: str


@dataclass
class LineComparisonDraft:
    line_key: str
    product_code: str | None
    description: str | None
    po_qty: Decimal | None
    po_unit_price: Decimal | None
    po_amount: Decimal | None
    invoiced_qty: Decimal | None
    invoiced_unit_price: Decimal | None
    invoiced_amount: Decimal | None
    cumulative_delivered_qty: Decimal | None
    grn_received_qty: Decimal | None
    match_status: str  # matched | mismatch | partial | missing | uncertain
    notes: str | None
    source_refs: list[CitationInput]


@dataclass
class VerificationEvaluationResult:
    overall_status: str
    findings: list[FindingDraft]
    line_comparisons: list[LineComparisonDraft]


def _dec_str(value: Decimal | None) -> str | None:
    if value is None:
        return None
    text = format(value, "f")
    if "." in text:
        text = text.rstrip("0").rstrip(".")
    return text or "0"


def _parse_decimal(value: str | None) -> Decimal | None:
    if not value:
        return None
    cleaned = re.sub(r"[₹$€£,\s]", "", value.strip())
    if not cleaned:
        return None
    try:
        dec = Decimal(cleaned)
        return dec if dec.is_finite() else None
    except (InvalidOperation, ValueError):
        return None


def _parse_date(value: str | None) -> date | None:
    if not value:
        return None
    text = value.strip()
    for fmt in (
        "%Y-%m-%d",
        "%d-%m-%Y",
        "%d/%m/%Y",
        "%Y/%m/%d",
        "%d %b %Y",
        "%d %B %Y",
        "%b %d, %Y",
        "%B %d, %Y",
    ):
        try:
            return datetime.strptime(text, fmt).date()
        except ValueError:
            continue
    return None


def _norm_code(value: str | None) -> str:
    if not value:
        return ""
    return re.sub(r"[^a-z0-9]", "", value.lower())


def _norm_tokens(value: str | None) -> set[str]:
    if not value:
        return set()
    return set(re.findall(r"[a-z0-9]+", value.lower()))


def _norm_ref(value: str | None) -> str:
    if not value:
        return ""
    return re.sub(r"[\s\-_/]+", "", value.strip().upper())


def _is_field_uncertain(f: FieldEvidence | None, threshold: float) -> bool:
    if f is None:
        return False
    if f.review_status == "rejected":
        return True
    if f.review_status in {"accepted", "corrected"}:
        return False
    if f.value is None:
        return False
    return f.confidence is None or f.confidence < threshold


def _is_item_uncertain(item: LineItemEvidence, threshold: float) -> bool:
    if item.review_status == "rejected":
        return True
    if item.review_status in {"accepted", "corrected"}:
        return False
    return item.confidence is None or item.confidence < threshold


def _doc_citation(doc: DocEvidence, field_key: str | None = None) -> CitationInput:
    fe = doc.fields.get(field_key) if field_key else None
    return CitationInput(
        document_id=doc.document_id,
        title=doc.title,
        category=doc.category,
        version_number=doc.version_number,
        extraction_run_id=doc.extraction_run_id,
        source_page=fe.source_page if fe else None,
        field_key=field_key,
        field_label=fe.field_label if fe else None,
    )


def _line_citation(doc: DocEvidence, item: LineItemEvidence, field_label: str) -> CitationInput:
    return CitationInput(
        document_id=doc.document_id,
        title=doc.title,
        category=doc.category,
        version_number=doc.version_number,
        extraction_run_id=doc.extraction_run_id,
        source_page=item.source_page,
        field_key=f"line_{item.line_number}",
        field_label=field_label,
    )


def _match_line_key(
    item: LineItemEvidence,
    buckets: dict[str, dict],
    fallback_idx: int,
) -> str:
    norm_sku = _norm_code(item.product_code)
    if len(norm_sku) >= 2:
        for existing_key, bucket in buckets.items():
            if bucket["norm_sku"] and bucket["norm_sku"] == norm_sku:
                return existing_key

    item_tokens = _norm_tokens(item.description)
    if item_tokens:
        best_key: str | None = None
        best_score = 0.0
        for existing_key, bucket in buckets.items():
            b_tokens = bucket["tokens"]
            if not b_tokens:
                continue
            union = item_tokens | b_tokens
            score = len(item_tokens & b_tokens) / len(union)
            if score >= 0.55 and score > best_score:
                best_score = score
                best_key = existing_key
        if best_key is not None:
            return best_key

    if norm_sku:
        return f"sku:{norm_sku}"
    if item.description:
        return f"desc:{'_'.join(sorted(item_tokens)[:6])}_{fallback_idx}"
    return f"line:{fallback_idx}"


def evaluate_cross_document_verification(
    txn: TransactionContextInput,
    docs: list[DocEvidence],
    *,
    confidence_threshold: float = 0.75,
) -> VerificationEvaluationResult:
    """
    Execute deterministic Python verification rules across PO, Tax Invoice,
    multiple Delivery Challans, GRN, and Transaction metadata.
    Never converts nulls to 0 or marks uncertain low-confidence pending extractions as mismatches.
    """
    findings: list[FindingDraft] = []
    line_comparisons: list[LineComparisonDraft] = []

    by_cat: dict[str, list[DocEvidence]] = {
        "purchase_order": [],
        "tax_invoice": [],
        "delivery_challan": [],
        "goods_receipt_note": [],
        "other": [],
    }
    for doc in docs:
        by_cat.setdefault(doc.category, []).append(doc)

    # 1. Core Evidence Completeness & Extraction Readiness
    core_labels = [
        ("purchase_order", "Purchase Order", "high"),
        ("tax_invoice", "Tax Invoice", "high"),
        ("delivery_challan", "Delivery Challan", "medium"),
        ("goods_receipt_note", "Goods Receipt Note", "medium"),
    ]
    ready_by_cat: dict[str, list[DocEvidence]] = {k: [] for k in by_cat}

    for cat, label, missing_sev in core_labels:
        cat_docs = by_cat[cat]
        if not cat_docs:
            findings.append(
                FindingDraft(
                    rule_code=f"COMPLETENESS_{cat.upper()}",
                    finding_type="missing_evidence",
                    severity=missing_sev,
                    status="missing",
                    title=f"{label} document missing",
                    expected_value=f"At least 1 extracted {label}",
                    actual_value="0 uploaded",
                    variance_amount=None,
                    affected_documents=[],
                    explanation=f"No active {label} has been uploaded for transaction {txn.transaction_code}.",
                    recommended_action=f"Upload and extract a verified {label} to complete 3-way payment verification.",
                )
            )
            continue

        completed_docs = [d for d in cat_docs if d.extraction_status == "completed"]
        unextracted_docs = [d for d in cat_docs if d.extraction_status != "completed"]
        ready_by_cat[cat] = completed_docs

        if not completed_docs:
            findings.append(
                FindingDraft(
                    rule_code=f"EXTRACTION_READY_{cat.upper()}",
                    finding_type="uncertain_extraction",
                    severity="medium",
                    status="uncertain",
                    title=f"{label} not yet extracted",
                    expected_value="Completed extraction run",
                    actual_value=", ".join(d.extraction_status or "not_extracted" for d in unextracted_docs),
                    variance_amount=None,
                    affected_documents=[_doc_citation(d) for d in unextracted_docs],
                    explanation=f"{label} file(s) exist on this transaction, but structured extraction has not completed.",
                    recommended_action=f"Open the {label} extraction review workspace and run AI extraction first.",
                )
            )
        else:
            findings.append(
                FindingDraft(
                    rule_code=f"COMPLETENESS_{cat.upper()}",
                    finding_type="completeness",
                    severity="info",
                    status="pass",
                    title=f"{label} attached and extracted",
                    expected_value=f">= 1 extracted {label}",
                    actual_value=f"{len(completed_docs)} extracted",
                    variance_amount=None,
                    affected_documents=[_doc_citation(d) for d in completed_docs],
                    explanation=f"{len(completed_docs)} {label} document(s) extracted cleanly and available for verification.",
                    recommended_action="No action required.",
                )
            )

    po_doc = ready_by_cat["purchase_order"][0] if ready_by_cat["purchase_order"] else None
    inv_doc = ready_by_cat["tax_invoice"][0] if ready_by_cat["tax_invoice"] else None
    dc_docs = ready_by_cat["delivery_challan"]
    grn_doc = ready_by_cat["goods_receipt_note"][0] if ready_by_cat["goods_receipt_note"] else None

    # 2. PO vs Invoice Reference Consistency
    if po_doc and inv_doc:
        po_num_f = po_doc.fields.get("document_number") or po_doc.fields.get("po_reference")
        inv_po_ref_f = inv_doc.fields.get("po_reference")
        po_val = po_num_f.value if po_num_f and po_num_f.value else txn.po_number
        inv_po_val = inv_po_ref_f.value if inv_po_ref_f else None

        if _is_field_uncertain(po_num_f, confidence_threshold) or _is_field_uncertain(inv_po_ref_f, confidence_threshold):
            findings.append(
                FindingDraft(
                    rule_code="PO_INV_REFERENCE_MATCH",
                    finding_type="uncertain_extraction",
                    severity="medium",
                    status="uncertain",
                    title="PO reference check requires human confirmation",
                    expected_value=po_val,
                    actual_value=inv_po_val,
                    variance_amount=None,
                    affected_documents=[
                        _doc_citation(po_doc, "document_number"),
                        _doc_citation(inv_doc, "po_reference"),
                    ],
                    explanation="One or both PO reference fields have low extraction confidence and have not been human-reviewed yet.",
                    recommended_action="Confirm or correct the extracted PO number on both documents before re-running verification.",
                )
            )
        elif not inv_po_val:
            findings.append(
                FindingDraft(
                    rule_code="PO_INV_REFERENCE_MATCH",
                    finding_type="missing_evidence",
                    severity="medium",
                    status="missing",
                    title="Invoice does not state PO reference",
                    expected_value=po_val,
                    actual_value=None,
                    variance_amount=None,
                    affected_documents=[_doc_citation(inv_doc, "po_reference")],
                    explanation="Tax Invoice extraction did not find a Purchase Order reference number.",
                    recommended_action="Check the original Tax Invoice PDF/image and enter the PO reference if printed.",
                )
            )
        elif _norm_ref(po_val) == _norm_ref(inv_po_val):
            findings.append(
                FindingDraft(
                    rule_code="PO_INV_REFERENCE_MATCH",
                    finding_type="reference_match",
                    severity="info",
                    status="pass",
                    title="Invoice PO reference matches Purchase Order",
                    expected_value=po_val,
                    actual_value=inv_po_val,
                    variance_amount=None,
                    affected_documents=[
                        _doc_citation(po_doc, "document_number"),
                        _doc_citation(inv_doc, "po_reference"),
                    ],
                    explanation=f"Tax Invoice PO reference ({inv_po_val}) matches Purchase Order ({po_val}).",
                    recommended_action="No action required.",
                )
            )
        else:
            findings.append(
                FindingDraft(
                    rule_code="PO_INV_REFERENCE_MATCH",
                    finding_type="reference_match",
                    severity="high",
                    status="fail",
                    title="Invoice PO reference mismatch",
                    expected_value=po_val,
                    actual_value=inv_po_val,
                    variance_amount=None,
                    affected_documents=[
                        _doc_citation(po_doc, "document_number"),
                        _doc_citation(inv_doc, "po_reference"),
                    ],
                    explanation=f"Tax Invoice cites PO '{inv_po_val}', which conflicts with Purchase Order '{po_val}'.",
                    recommended_action="Verify whether the wrong invoice or PO was attached to this transaction.",
                )
            )

    # 3. Party GSTIN Identity Consistency
    for party_key, party_label, txn_gstin in (
        ("buyer_gstin", "Buyer GSTIN", txn.buyer_gstin),
        ("supplier_gstin", "Supplier GSTIN", txn.supplier_gstin),
    ):
        collected: list[tuple[str, str, CitationInput, bool]] = []
        if txn_gstin:
            collected.append(
                (
                    _norm_ref(txn_gstin),
                    txn_gstin,
                    CitationInput(None, f"Transaction {txn.transaction_code}", "transaction"),
                    False,
                )
            )
        for doc in [d for d in (po_doc, inv_doc) if d is not None]:
            f = doc.fields.get(party_key)
            if f and f.value:
                collected.append((_norm_ref(f.value), f.value, _doc_citation(doc, party_key), _is_field_uncertain(f, confidence_threshold)))

        if len(collected) >= 2:
            if any(unc for _, _, _, unc in collected):
                findings.append(
                    FindingDraft(
                        rule_code=f"GSTIN_{party_key.upper()}",
                        finding_type="uncertain_extraction",
                        severity="low",
                        status="uncertain",
                        title=f"{party_label} requires review",
                        expected_value=collected[0][1],
                        actual_value=", ".join(raw for _, raw, _, _ in collected),
                        variance_amount=None,
                        affected_documents=[c for _, _, c, _ in collected if c.document_id],
                        explanation=f"Extracted {party_label} has low confidence pending human confirmation.",
                        recommended_action=f"Verify {party_label} digits in the document extraction review screen.",
                    )
                )
            else:
                distinct = {norm for norm, _, _, _ in collected}
                if len(distinct) == 1:
                    findings.append(
                        FindingDraft(
                            rule_code=f"GSTIN_{party_key.upper()}",
                            finding_type="identity_match",
                            severity="info",
                            status="pass",
                            title=f"{party_label} consistent across documents",
                            expected_value=collected[0][1],
                            actual_value=collected[-1][1],
                            variance_amount=None,
                            affected_documents=[c for _, _, c, _ in collected if c.document_id],
                            explanation=f"{party_label} ({collected[0][1]}) matches consistently.",
                            recommended_action="No action required.",
                        )
                    )
                else:
                    findings.append(
                        FindingDraft(
                            rule_code=f"GSTIN_{party_key.upper()}",
                            finding_type="identity_match",
                            severity="high",
                            status="fail",
                            title=f"{party_label} mismatch across records",
                            expected_value=collected[0][1],
                            actual_value=" vs ".join(raw for _, raw, _, _ in collected),
                            variance_amount=None,
                            affected_documents=[c for _, _, c, _ in collected if c.document_id],
                            explanation=f"Different {party_label} values were found across workspace records and documents.",
                            recommended_action=f"Reconcile the {party_label} mismatch before submitting this claim.",
                        )
                    )

    # 4. Tax Invoice Arithmetic & Claim / PO Amount Comparison
    if inv_doc:
        taxable_f = inv_doc.fields.get("taxable_amount")
        cgst_f = inv_doc.fields.get("cgst_amount")
        sgst_f = inv_doc.fields.get("sgst_amount")
        igst_f = inv_doc.fields.get("igst_amount")
        gst_total_f = inv_doc.fields.get("gst_total")
        grand_total_f = inv_doc.fields.get("grand_total")

        taxable_val = _parse_decimal(taxable_f.value if taxable_f else None)
        grand_val = _parse_decimal(grand_total_f.value if grand_total_f else None)
        gst_total_val = _parse_decimal(gst_total_f.value if gst_total_f else None)
        if gst_total_val is None:
            comp_vals = [
                _parse_decimal(f.value)
                for f in (cgst_f, sgst_f, igst_f)
                if f is not None and f.value is not None
            ]
            valid_comps = [c for c in comp_vals if c is not None]
            if valid_comps:
                gst_total_val = sum(valid_comps, Decimal("0"))

        if _is_field_uncertain(taxable_f, confidence_threshold) or _is_field_uncertain(grand_total_f, confidence_threshold):
            findings.append(
                FindingDraft(
                    rule_code="INV_ARITHMETIC_CHECK",
                    finding_type="uncertain_extraction",
                    severity="medium",
                    status="uncertain",
                    title="Invoice totals have low extraction confidence",
                    expected_value=None,
                    actual_value=grand_total_f.value if grand_total_f else None,
                    variance_amount=None,
                    affected_documents=[
                        _doc_citation(inv_doc, "taxable_amount"),
                        _doc_citation(inv_doc, "grand_total"),
                    ],
                    explanation="Invoice subtotal or grand total has low extraction confidence and needs human review before arithmetic verification.",
                    recommended_action="Confirm Invoice taxable amount, GST, and grand total in Extraction Review.",
                )
            )
        elif taxable_val is None or grand_val is None:
            findings.append(
                FindingDraft(
                    rule_code="INV_ARITHMETIC_CHECK",
                    finding_type="missing_evidence",
                    severity="medium",
                    status="missing",
                    title="Invoice monetary totals incomplete",
                    expected_value="Taxable Amount + GST = Grand Total",
                    actual_value=f"Taxable={_dec_str(taxable_val)}, Grand Total={_dec_str(grand_val)}",
                    variance_amount=None,
                    affected_documents=[
                        _doc_citation(inv_doc, "taxable_amount"),
                        _doc_citation(inv_doc, "grand_total"),
                    ],
                    explanation="Taxable amount or Grand Total could not be read from the Tax Invoice.",
                    recommended_action="Review and enter missing Tax Invoice totals in Extraction Review.",
                )
            )
        else:
            expected_grand = taxable_val + (gst_total_val or Decimal("0"))
            diff = abs(grand_val - expected_grand)
            if gst_total_val is None and grand_val > taxable_val:
                findings.append(
                    FindingDraft(
                        rule_code="INV_ARITHMETIC_CHECK",
                        finding_type="missing_evidence",
                        severity="low",
                        status="warning",
                        title="Invoice GST total missing for tax arithmetic check",
                        expected_value=_dec_str(grand_val),
                        actual_value=_dec_str(taxable_val),
                        variance_amount=grand_val - taxable_val,
                        affected_documents=[_doc_citation(inv_doc, "gst_total")],
                        explanation="Taxable value is smaller than Grand Total, but GST amount was not extracted to confirm the difference.",
                        recommended_action="Verify and populate the Tax Invoice GST amount in Extraction Review.",
                    )
                )
            elif diff <= _MONEY_TOLERANCE:
                findings.append(
                    FindingDraft(
                        rule_code="INV_ARITHMETIC_CHECK",
                        finding_type="arithmetic_check",
                        severity="info",
                        status="pass",
                        title="Tax Invoice subtotal + GST matches Grand Total",
                        expected_value=_dec_str(expected_grand),
                        actual_value=_dec_str(grand_val),
                        variance_amount=grand_val - expected_grand,
                        affected_documents=[
                            _doc_citation(inv_doc, "taxable_amount"),
                            _doc_citation(inv_doc, "grand_total"),
                        ],
                        explanation=f"Taxable ({_dec_str(taxable_val)}) + GST ({_dec_str(gst_total_val or Decimal('0'))}) equals Grand Total ({_dec_str(grand_val)}).",
                        recommended_action="No action required.",
                    )
                )
            else:
                findings.append(
                    FindingDraft(
                        rule_code="INV_ARITHMETIC_CHECK",
                        finding_type="arithmetic_error",
                        severity="high",
                        status="fail",
                        title="Tax Invoice arithmetic discrepancy",
                        expected_value=_dec_str(expected_grand),
                        actual_value=_dec_str(grand_val),
                        variance_amount=grand_val - expected_grand,
                        affected_documents=[
                            _doc_citation(inv_doc, "taxable_amount"),
                            _doc_citation(inv_doc, "grand_total"),
                        ],
                        explanation=f"Taxable ({_dec_str(taxable_val)}) + GST ({_dec_str(gst_total_val or Decimal('0'))}) = {_dec_str(expected_grand)}, which differs from printed Grand Total {_dec_str(grand_val)}.",
                        recommended_action="Re-check invoice taxes, discounts, or rounding adjustments before filing the claim.",
                    )
                )

            # Compare Invoice Grand Total vs Claimed Amount
            claim_diff = grand_val - txn.claimed_amount
            if abs(claim_diff) <= _MONEY_TOLERANCE:
                findings.append(
                    FindingDraft(
                        rule_code="INV_VS_CLAIMED_AMOUNT",
                        finding_type="amount_match",
                        severity="info",
                        status="pass",
                        title="Invoice total matches claimed transaction amount",
                        expected_value=_dec_str(txn.claimed_amount),
                        actual_value=_dec_str(grand_val),
                        variance_amount=claim_diff,
                        affected_documents=[_doc_citation(inv_doc, "grand_total")],
                        explanation=f"Tax Invoice Grand Total ({_dec_str(grand_val)}) aligns with claimed amount ({_dec_str(txn.claimed_amount)}).",
                        recommended_action="No action required.",
                    )
                )
            else:
                findings.append(
                    FindingDraft(
                        rule_code="INV_VS_CLAIMED_AMOUNT",
                        finding_type="amount_match",
                        severity="high",
                        status="fail",
                        title="Invoice total differs from claimed transaction amount",
                        expected_value=_dec_str(txn.claimed_amount),
                        actual_value=_dec_str(grand_val),
                        variance_amount=claim_diff,
                        affected_documents=[_doc_citation(inv_doc, "grand_total")],
                        explanation=f"Transaction claimed {_dec_str(txn.claimed_amount)} {txn.currency}, whereas Tax Invoice totals {_dec_str(grand_val)}.",
                        recommended_action="Update the transaction claimed amount or attach the correct Tax Invoice.",
                    )
                )

            # Compare Invoice Grand Total vs PO Grand Total
            if po_doc:
                po_total_f = po_doc.fields.get("grand_total")
                po_total_val = _parse_decimal(po_total_f.value if po_total_f else None)
                if _is_field_uncertain(po_total_f, confidence_threshold):
                    findings.append(
                        FindingDraft(
                            rule_code="INV_VS_PO_AMOUNT",
                            finding_type="uncertain_extraction",
                            severity="medium",
                            status="uncertain",
                            title="PO Grand Total uncertain for ceiling comparison",
                            expected_value=po_total_f.value if po_total_f else None,
                            actual_value=_dec_str(grand_val),
                            variance_amount=None,
                            affected_documents=[_doc_citation(po_doc, "grand_total")],
                            explanation="PO Grand Total extraction confidence is below threshold.",
                            recommended_action="Confirm PO Grand Total in Extraction Review.",
                        )
                    )
                elif po_total_val is None:
                    findings.append(
                        FindingDraft(
                            rule_code="INV_VS_PO_AMOUNT",
                            finding_type="missing_evidence",
                            severity="medium",
                            status="missing",
                            title="PO Grand Total missing for ceiling check",
                            expected_value=None,
                            actual_value=_dec_str(grand_val),
                            variance_amount=None,
                            affected_documents=[_doc_citation(po_doc, "grand_total")],
                            explanation="Purchase Order Grand Total was not extracted.",
                            recommended_action="Populate PO Grand Total in Extraction Review.",
                        )
                    )
                else:
                    po_diff = grand_val - po_total_val
                    if abs(po_diff) <= _MONEY_TOLERANCE:
                        findings.append(
                            FindingDraft(
                                rule_code="INV_VS_PO_AMOUNT",
                                finding_type="amount_match",
                                severity="info",
                                status="pass",
                                title="Invoice total matches PO authorized total",
                                expected_value=_dec_str(po_total_val),
                                actual_value=_dec_str(grand_val),
                                variance_amount=po_diff,
                                affected_documents=[
                                    _doc_citation(po_doc, "grand_total"),
                                    _doc_citation(inv_doc, "grand_total"),
                                ],
                                explanation=f"Invoice Grand Total ({_dec_str(grand_val)}) matches PO Grand Total ({_dec_str(po_total_val)}).",
                                recommended_action="No action required.",
                            )
                        )
                    elif po_diff > _MONEY_TOLERANCE:
                        findings.append(
                            FindingDraft(
                                rule_code="INV_VS_PO_AMOUNT",
                                finding_type="amount_match",
                                severity="critical",
                                status="fail",
                                title="Invoice exceeds Purchase Order amount",
                                expected_value=_dec_str(po_total_val),
                                actual_value=_dec_str(grand_val),
                                variance_amount=po_diff,
                                affected_documents=[
                                    _doc_citation(po_doc, "grand_total"),
                                    _doc_citation(inv_doc, "grand_total"),
                                ],
                                explanation=f"Tax Invoice total ({_dec_str(grand_val)}) exceeds Purchase Order ceiling ({_dec_str(po_total_val)}) by {_dec_str(po_diff)}.",
                                recommended_action="Attach a PO amendment/addendum or adjust the invoice amount.",
                            )
                        )
                    else:
                        findings.append(
                            FindingDraft(
                                rule_code="INV_VS_PO_AMOUNT",
                                finding_type="partial_delivery",
                                severity="low",
                                status="warning",
                                title="Invoice billed below PO authorized amount (partial billing)",
                                expected_value=_dec_str(po_total_val),
                                actual_value=_dec_str(grand_val),
                                variance_amount=po_diff,
                                affected_documents=[
                                    _doc_citation(po_doc, "grand_total"),
                                    _doc_citation(inv_doc, "grand_total"),
                                ],
                                explanation=f"Tax Invoice ({_dec_str(grand_val)}) is lower than PO total ({_dec_str(po_total_val)}), consistent with partial billing or short supply.",
                                recommended_action="Confirm whether this represents a partial milestone invoice.",
                            )
                        )

    # 5. 3-Way Line-Item Matching (PO vs Invoice vs Cumulative Challans vs GRN)
    buckets: dict[str, dict] = {}
    fallback_seq = 0

    def _ensure_bucket(doc: DocEvidence, item: LineItemEvidence) -> dict:
        nonlocal fallback_seq
        fallback_seq += 1
        key = _match_line_key(item, buckets, fallback_seq)
        if key not in buckets:
            buckets[key] = {
                "line_key": key,
                "norm_sku": _norm_code(item.product_code),
                "tokens": _norm_tokens(item.description),
                "product_code": item.product_code,
                "description": item.description,
                "po": None,
                "inv": None,
                "dcs": [],
                "grn": None,
                "refs": [],
                "uncertain": False,
            }
        bucket = buckets[key]
        if not bucket["product_code"] and item.product_code:
            bucket["product_code"] = item.product_code
            bucket["norm_sku"] = _norm_code(item.product_code)
        if not bucket["description"] and item.description:
            bucket["description"] = item.description
            bucket["tokens"] = _norm_tokens(item.description)
        if _is_item_uncertain(item, confidence_threshold):
            bucket["uncertain"] = True
        bucket["refs"].append(_line_citation(doc, item, item.description or f"Line {item.line_number}"))
        return bucket

    if po_doc:
        for item in po_doc.line_items:
            _ensure_bucket(po_doc, item)["po"] = item
    if inv_doc:
        for item in inv_doc.line_items:
            _ensure_bucket(inv_doc, item)["inv"] = item
    for dc in dc_docs:
        for item in dc.line_items:
            _ensure_bucket(dc, item)["dcs"].append((dc, item))
    if grn_doc:
        for item in grn_doc.line_items:
            _ensure_bucket(grn_doc, item)["grn"] = item

    if buckets:
        price_mismatches = 0
        delivery_mismatches = 0
        partial_deliveries = 0
        short_receipts = 0
        uncertain_lines = 0

        for bucket in buckets.values():
            po_item: LineItemEvidence | None = bucket["po"]
            inv_item: LineItemEvidence | None = bucket["inv"]
            dc_entries: list[tuple[DocEvidence, LineItemEvidence]] = bucket["dcs"]
            grn_item: LineItemEvidence | None = bucket["grn"]

            po_qty = po_item.quantity if po_item else None
            po_price = po_item.unit_price if po_item else None
            po_amt = (po_item.taxable_amount or po_item.total_amount) if po_item else None

            inv_qty = inv_item.quantity if inv_item else None
            inv_price = inv_item.unit_price if inv_item else None
            inv_amt = (inv_item.taxable_amount or inv_item.total_amount) if inv_item else None

            cum_delivered: Decimal | None = None
            if dc_entries:
                del_vals = [
                    (it.delivered_quantity if it.delivered_quantity is not None else it.quantity)
                    for _, it in dc_entries
                ]
                non_null_dels = [v for v in del_vals if v is not None]
                if non_null_dels:
                    cum_delivered = sum(non_null_dels, Decimal("0"))

            grn_received: Decimal | None = None
            if grn_item is not None:
                grn_received = (
                    grn_item.received_quantity
                    if grn_item.received_quantity is not None
                    else grn_item.quantity
                )

            row_notes: list[str] = []
            row_status = "matched"

            if bucket["uncertain"]:
                row_status = "uncertain"
                uncertain_lines += 1
                row_notes.append("Low-confidence line extraction awaiting human review.")
            else:
                if po_item and inv_item:
                    if po_price is not None and inv_price is not None and abs(inv_price - po_price) > _PRICE_TOLERANCE:
                        row_status = "mismatch"
                        price_mismatches += 1
                        row_notes.append(
                            f"Unit price mismatch: PO {_dec_str(po_price)} vs Invoice {_dec_str(inv_price)}."
                        )
                    if po_qty is not None and inv_qty is not None:
                        if inv_qty - po_qty > _QTY_TOLERANCE:
                            row_status = "mismatch"
                            row_notes.append(
                                f"Invoiced qty ({_dec_str(inv_qty)}) exceeds PO qty ({_dec_str(po_qty)})."
                            )
                        elif po_qty - inv_qty > _QTY_TOLERANCE:
                            if row_status == "matched":
                                row_status = "partial"
                            row_notes.append(
                                f"Partial invoice qty: {_dec_str(inv_qty)} of {_dec_str(po_qty)} ordered."
                            )
                elif inv_item and not po_item and po_doc:
                    row_status = "mismatch"
                    price_mismatches += 1
                    row_notes.append("Billed line item not found in Purchase Order.")

                if po_qty is not None and cum_delivered is not None:
                    if cum_delivered - po_qty > _QTY_TOLERANCE:
                        row_status = "mismatch"
                        delivery_mismatches += 1
                        row_notes.append(
                            f"Delivered qty ({_dec_str(cum_delivered)}) exceeds PO qty ({_dec_str(po_qty)})."
                        )
                    elif po_qty - cum_delivered > _QTY_TOLERANCE:
                        if row_status == "matched":
                            row_status = "partial"
                        partial_deliveries += 1
                        row_notes.append(
                            f"Partial dispatch across challans: {_dec_str(cum_delivered)} of {_dec_str(po_qty)} delivered."
                        )

                if cum_delivered is not None and grn_received is not None:
                    if cum_delivered - grn_received > _QTY_TOLERANCE:
                        row_status = "mismatch"
                        short_receipts += 1
                        row_notes.append(
                            f"Short receipt at buyer GRN: received {_dec_str(grn_received)} vs {_dec_str(cum_delivered)} delivered."
                        )
                    elif grn_received - cum_delivered > _QTY_TOLERANCE:
                        row_status = "mismatch"
                        short_receipts += 1
                        row_notes.append(
                            f"GRN received ({_dec_str(grn_received)}) exceeds challan delivery ({_dec_str(cum_delivered)})."
                        )
                elif po_qty is not None and grn_received is not None and cum_delivered is None:
                    if po_qty - grn_received > _QTY_TOLERANCE:
                        row_status = "mismatch"
                        short_receipts += 1
                        row_notes.append(
                            f"GRN received {_dec_str(grn_received)} vs {_dec_str(po_qty)} ordered."
                        )

                if row_status == "matched" and (
                    (po_doc and not po_item) or (inv_doc and not inv_item) or (dc_docs and cum_delivered is None and not po_item)
                ):
                    row_status = "missing"
                    row_notes.append("Item missing on one of the supporting documents.")

            line_comparisons.append(
                LineComparisonDraft(
                    line_key=bucket["line_key"],
                    product_code=bucket["product_code"],
                    description=bucket["description"],
                    po_qty=po_qty,
                    po_unit_price=po_price,
                    po_amount=po_amt,
                    invoiced_qty=inv_qty,
                    invoiced_unit_price=inv_price,
                    invoiced_amount=inv_amt,
                    cumulative_delivered_qty=cum_delivered,
                    grn_received_qty=grn_received,
                    match_status=row_status,
                    notes=" ".join(row_notes) if row_notes else "Quantities and pricing match across attached documents.",
                    source_refs=bucket["refs"],
                )
            )

        # Emit summary findings for line-level checks
        if uncertain_lines > 0:
            findings.append(
                FindingDraft(
                    rule_code="LINE_ITEM_CONFIDENCE",
                    finding_type="uncertain_extraction",
                    severity="medium",
                    status="uncertain",
                    title=f"{uncertain_lines} line item(s) have low extraction confidence",
                    expected_value="Human-reviewed or >=75% confidence lines",
                    actual_value=f"{uncertain_lines} pending low-confidence lines",
                    variance_amount=None,
                    affected_documents=[d for d in (_doc_citation(po_doc) if po_doc else None, _doc_citation(inv_doc) if inv_doc else None) if d is not None],
                    explanation="Some line items have low confidence and were excluded from hard mismatch flags until reviewed.",
                    recommended_action="Review flagged line items in Extraction Review before finalizing verification.",
                )
            )

        if po_doc and inv_doc:
            if price_mismatches == 0 and uncertain_lines == 0:
                findings.append(
                    FindingDraft(
                        rule_code="PO_VS_INV_LINE_PRICING",
                        finding_type="line_pricing",
                        severity="info",
                        status="pass",
                        title="PO and Invoice line-item pricing matches",
                        expected_value="All billed items match PO unit prices",
                        actual_value=f"{len(line_comparisons)} line item(s) verified",
                        variance_amount=Decimal("0"),
                        affected_documents=[_doc_citation(po_doc), _doc_citation(inv_doc)],
                        explanation="All matched line items between Purchase Order and Tax Invoice carry identical unit prices.",
                        recommended_action="No action required.",
                    )
                )
            elif price_mismatches > 0:
                findings.append(
                    FindingDraft(
                        rule_code="PO_VS_INV_LINE_PRICING",
                        finding_type="line_pricing",
                        severity="high",
                        status="fail",
                        title=f"{price_mismatches} line item price/SKU discrepancy detected",
                        expected_value="Invoice line prices match PO",
                        actual_value=f"{price_mismatches} mismatched line(s)",
                        variance_amount=None,
                        affected_documents=[_doc_citation(po_doc), _doc_citation(inv_doc)],
                        explanation="One or more billed line items differ in unit price or lack a matching PO item.",
                        recommended_action="Inspect the 3-Way Line-Item Comparison table below and reconcile rate variances.",
                    )
                )

        if po_doc and dc_docs:
            if delivery_mismatches > 0:
                findings.append(
                    FindingDraft(
                        rule_code="CUMULATIVE_DELIVERY_VS_PO",
                        finding_type="delivery_match",
                        severity="high",
                        status="fail",
                        title="Cumulative delivered quantity exceeds PO quantity",
                        expected_value="Cumulative DC qty <= PO qty",
                        actual_value=f"{delivery_mismatches} over-delivered item(s)",
                        variance_amount=None,
                        affected_documents=[_doc_citation(po_doc)] + [_doc_citation(d) for d in dc_docs],
                        explanation=f"Across {len(dc_docs)} Delivery Challan(s), delivered quantity exceeds the ordered PO quantity.",
                        recommended_action="Verify challan quantities or obtain buyer amendment for excess dispatch.",
                    )
                )
            elif partial_deliveries > 0:
                findings.append(
                    FindingDraft(
                        rule_code="CUMULATIVE_DELIVERY_VS_PO",
                        finding_type="partial_delivery",
                        severity="medium",
                        status="warning",
                        title=f"Partial delivery across {len(dc_docs)} Delivery Challan(s)",
                        expected_value="100% of PO quantities dispatched",
                        actual_value=f"{partial_deliveries} item(s) partially delivered",
                        variance_amount=None,
                        affected_documents=[_doc_citation(po_doc)] + [_doc_citation(d) for d in dc_docs],
                        explanation=f"Cumulative dispatched quantities across {len(dc_docs)} challan(s) are less than the PO ordered quantities.",
                        recommended_action="Attach remaining Delivery Challans if subsequent dispatches occurred, or adjust claim to delivered quantities.",
                    )
                )
            elif uncertain_lines == 0:
                findings.append(
                    FindingDraft(
                        rule_code="CUMULATIVE_DELIVERY_VS_PO",
                        finding_type="delivery_match",
                        severity="info",
                        status="pass",
                        title=f"Cumulative Delivery Challans ({len(dc_docs)}) fulfill PO quantities",
                        expected_value="Cumulative DC qty == PO qty",
                        actual_value="All PO items fully dispatched",
                        variance_amount=Decimal("0"),
                        affected_documents=[_doc_citation(po_doc)] + [_doc_citation(d) for d in dc_docs],
                        explanation=f"Summing {len(dc_docs)} Delivery Challan(s) reconciles cleanly with ordered PO line quantities.",
                        recommended_action="No action required.",
                    )
                )

        if dc_docs and grn_doc:
            if short_receipts > 0:
                findings.append(
                    FindingDraft(
                        rule_code="CHALLAN_VS_GRN_RECEIPT",
                        finding_type="grn_receipt",
                        severity="high",
                        status="fail",
                        title=f"GRN receipt discrepancy on {short_receipts} line item(s)",
                        expected_value="GRN received qty == Delivered challan qty",
                        actual_value=f"{short_receipts} item(s) with short/mismatched receipt",
                        variance_amount=None,
                        affected_documents=[_doc_citation(d) for d in dc_docs] + [_doc_citation(grn_doc)],
                        explanation="Buyer GRN accepted fewer units than dispatched on the Delivery Challan(s).",
                        recommended_action="Confirm credit note / shortage adjustment or re-check buyer GRN quantities before claiming full payment.",
                    )
                )
            elif uncertain_lines == 0:
                findings.append(
                    FindingDraft(
                        rule_code="CHALLAN_VS_GRN_RECEIPT",
                        finding_type="grn_receipt",
                        severity="info",
                        status="pass",
                        title="GRN receipt quantities match Delivery Challans",
                        expected_value="GRN received qty == Delivered qty",
                        actual_value="All delivered quantities acknowledged",
                        variance_amount=Decimal("0"),
                        affected_documents=[_doc_citation(d) for d in dc_docs] + [_doc_citation(grn_doc)],
                        explanation="Goods Receipt Note confirms receipt of all quantities dispatched in Delivery Challan(s).",
                        recommended_action="No action required.",
                    )
                )

    # 6. Chronological Evidence Date Check
    po_date = _parse_date(po_doc.fields["document_date"].value) if po_doc and "document_date" in po_doc.fields else txn.po_date
    inv_date = _parse_date(inv_doc.fields["document_date"].value) if inv_doc and "document_date" in inv_doc.fields else txn.invoice_date
    if po_date and inv_date:
        if inv_date < po_date:
            findings.append(
                FindingDraft(
                    rule_code="CHRONOLOGY_PO_VS_INVOICE",
                    finding_type="sequence_check",
                    severity="high",
                    status="fail",
                    title="Invoice date precedes Purchase Order date",
                    expected_value=f">= {po_date.isoformat()}",
                    actual_value=inv_date.isoformat(),
                    variance_amount=None,
                    affected_documents=[d for d in (_doc_citation(po_doc, "document_date") if po_doc else None, _doc_citation(inv_doc, "document_date") if inv_doc else None) if d],
                    explanation=f"Tax Invoice date ({inv_date.isoformat()}) is earlier than Purchase Order date ({po_date.isoformat()}).",
                    recommended_action="Verify document dates and correct OCR misreads if applicable.",
                )
            )
        else:
            findings.append(
                FindingDraft(
                    rule_code="CHRONOLOGY_PO_VS_INVOICE",
                    finding_type="sequence_check",
                    severity="info",
                    status="pass",
                    title="Chronological order verified (PO -> Invoice)",
                    expected_value=f">= {po_date.isoformat()}",
                    actual_value=inv_date.isoformat(),
                    variance_amount=None,
                    affected_documents=[d for d in (_doc_citation(po_doc, "document_date") if po_doc else None, _doc_citation(inv_doc, "document_date") if inv_doc else None) if d],
                    explanation=f"Purchase Order ({po_date.isoformat()}) precedes Tax Invoice ({inv_date.isoformat()}).",
                    recommended_action="No action required.",
                )
            )

    # Check Delivery Challan / GRN chronology when extracted dates exist
    for dc_doc in dc_docs:
        dc_date = _parse_date(dc_doc.fields["document_date"].value) if "document_date" in dc_doc.fields else None
        if po_date and dc_date and dc_date < po_date:
            findings.append(
                FindingDraft(
                    rule_code="CHRONOLOGY_DELIVERY_GRN",
                    finding_type="sequence_check",
                    severity="high",
                    status="fail",
                    title="Delivery Challan date precedes Purchase Order date",
                    expected_value=f">= {po_date.isoformat()}",
                    actual_value=dc_date.isoformat(),
                    variance_amount=None,
                    affected_documents=[d for d in (_doc_citation(po_doc, "document_date") if po_doc else None, _doc_citation(dc_doc, "document_date")) if d],
                    explanation=f"Delivery Challan '{dc_doc.title}' is dated {dc_date.isoformat()}, earlier than Purchase Order date {po_date.isoformat()}.",
                    recommended_action="Confirm dispatch date on the Delivery Challan and correct OCR misreads if needed.",
                )
            )
    if grn_doc and "document_date" in grn_doc.fields:
        grn_date = _parse_date(grn_doc.fields["document_date"].value)
        if grn_date:
            if po_date and grn_date < po_date:
                findings.append(
                    FindingDraft(
                        rule_code="CHRONOLOGY_DELIVERY_GRN",
                        finding_type="sequence_check",
                        severity="high",
                        status="fail",
                        title="Goods Receipt Note date precedes Purchase Order date",
                        expected_value=f">= {po_date.isoformat()}",
                        actual_value=grn_date.isoformat(),
                        variance_amount=None,
                        affected_documents=[d for d in (_doc_citation(po_doc, "document_date") if po_doc else None, _doc_citation(grn_doc, "document_date")) if d],
                        explanation=f"GRN date ({grn_date.isoformat()}) precedes Purchase Order date ({po_date.isoformat()}).",
                        recommended_action="Verify receipt date on the buyer GRN.",
                    )
                )
            else:
                dc_dates = [
                    d_dt
                    for dc_doc in dc_docs
                    if "document_date" in dc_doc.fields
                    for d_dt in [_parse_date(dc_doc.fields["document_date"].value)]
                    if d_dt is not None
                ]
                earliest_dc = min(dc_dates) if dc_dates else None
                if earliest_dc and grn_date < earliest_dc:
                    findings.append(
                        FindingDraft(
                            rule_code="CHRONOLOGY_DELIVERY_GRN",
                            finding_type="sequence_check",
                            severity="high",
                            status="fail",
                            title="GRN receipt date precedes earliest Delivery Challan dispatch date",
                            expected_value=f">= {earliest_dc.isoformat()}",
                            actual_value=grn_date.isoformat(),
                            variance_amount=None,
                            affected_documents=[_doc_citation(grn_doc, "document_date")] + [_doc_citation(d, "document_date") for d in dc_docs],
                            explanation=f"Buyer GRN date ({grn_date.isoformat()}) is earlier than Delivery Challan date ({earliest_dc.isoformat()}).",
                            recommended_action="Check dispatch and receipt dates across Delivery Challan(s) and GRN.",
                        )
                    )

    # Deduplicate identical findings cleanly while preserving rule order
    deduped_findings: list[FindingDraft] = []
    seen_finding_keys: set[tuple[str, str, str]] = set()
    for f in findings:
        fkey = (f.rule_code, f.status, f.title)
        if fkey in seen_finding_keys:
            continue
        seen_finding_keys.add(fkey)
        deduped_findings.append(f)
    findings = deduped_findings

    # Determine Overall Verification Status
    has_fail = any(f.status == "fail" for f in findings)
    has_warn = any(f.status == "warning" for f in findings)
    has_uncertain = any(f.status == "uncertain" for f in findings)
    has_missing = any(f.status == "missing" for f in findings)

    if has_fail:
        overall_status = "mismatch_detected"
    elif has_warn or has_uncertain:
        overall_status = "attention_required"
    elif has_missing:
        overall_status = "incomplete"
    else:
        overall_status = "verified"

    return VerificationEvaluationResult(
        overall_status=overall_status,
        findings=findings,
        line_comparisons=line_comparisons,
    )
