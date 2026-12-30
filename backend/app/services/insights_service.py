from __future__ import annotations

from datetime import date, datetime, timezone
from decimal import Decimal, InvalidOperation
import re

from sqlalchemy import desc, select
from sqlalchemy.orm import Session, selectinload

from app.core.config import get_settings
from app.models.document import Document
from app.models.extraction import DocumentExtractionRun, ExtractedField, ExtractedLineItem
from app.models.followup import PaymentFollowUp
from app.models.transaction import Transaction
from app.models.verification import VerificationRun
from app.schemas.insights import (
    DocumentComparisonFieldRow,
    DocumentComparisonLineRow,
    DocumentComparisonOption,
    DocumentComparisonResponse,
    DocumentComparisonSide,
    EvidenceMapDocItem,
    EvidenceMapEdge,
    EvidenceMapFindingRef,
    EvidenceMapNode,
    EvidenceRelationshipMapResponse,
    PaymentDelayBlockerItem,
    RiskRadarCategoryKey,
    RiskRadarCategorySummary,
    RiskRadarFindingItem,
    RiskRadarResponse,
    RiskSeverity,
)
from app.services.auth_service import SessionContext
from app.services.transaction_service import _get_business_transaction
from app.services.verification_rules import _norm_code, _norm_ref, _norm_tokens, _parse_date
from app.services.verification_service import (
    _compute_is_stale,
    _load_active_txn_docs_and_runs,
    _load_business_evidence_bulk,
)

_CORE_STAGES: list[tuple[str, str]] = [
    ("purchase_order", "Purchase Order"),
    ("tax_invoice", "Tax Invoice"),
    ("delivery_challan", "Delivery Challan(s)"),
    ("goods_receipt_note", "Goods Receipt Note"),
]

_DOC_CATEGORY_LABELS: dict[str, str] = {
    "purchase_order": "Purchase Order",
    "tax_invoice": "Tax Invoice",
    "delivery_challan": "Delivery Challan",
    "goods_receipt_note": "Goods Receipt Note",
    "other": "Supporting Document",
}

_COMPARE_FIELDS: list[tuple[str, str, str]] = [
    ("document_number", "Document Number", "ref"),
    ("document_date", "Document Date", "date"),
    ("po_reference", "PO Reference", "ref"),
    ("invoice_reference", "Invoice Reference", "ref"),
    ("supplier_name", "Supplier Name", "text"),
    ("supplier_gstin", "Supplier GSTIN", "ref"),
    ("buyer_name", "Buyer Name", "text"),
    ("buyer_gstin", "Buyer GSTIN", "ref"),
    ("taxable_amount", "Taxable Amount", "money"),
    ("gst_total", "GST Total", "money"),
    ("grand_total", "Grand Total", "money"),
]

_RISK_CATEGORY_LABELS: dict[RiskRadarCategoryKey, str] = {
    "missing_documents": "Missing Documents & Fields",
    "quantity_mismatch": "Quantity & Delivery Mismatches",
    "price_amount_mismatch": "Price & Amount Mismatches",
    "tax_inconsistency": "Tax Calculation Inconsistencies",
    "identity_mismatch": "Supplier / Buyer Identity Issues",
    "date_chronology": "Date, Reference & Chronology",
    "uncertain_extraction": "Uncertain or Failed Extractions",
    "unresolved_verification": "Pending or Stale Verification",
}

_SEVERITY_RANK: dict[RiskSeverity, int] = {
    "critical": 0,
    "high": 1,
    "medium": 2,
    "low": 3,
}

_RULE_EDGE_MAP: dict[str, str] = {
    "PO_INV_REFERENCE_MATCH": "po_to_invoice",
    "INV_VS_PO_AMOUNT": "po_to_invoice",
    "PO_VS_INV_LINE_PRICING": "po_to_invoice",
    "SUPPLIER_IDENTITY_MATCH": "po_to_invoice",
    "BUYER_IDENTITY_MATCH": "po_to_invoice",
    "CHRONOLOGY_PO_VS_INVOICE": "po_to_invoice",
    "CUMULATIVE_DELIVERY_VS_PO": "po_to_challan",
    "CHALLAN_VS_GRN_RECEIPT": "challan_to_grn",
    "CHRONOLOGY_DELIVERY_GRN": "challan_to_grn",
    "INV_ARITHMETIC_CHECK": "invoice_to_claim",
    "INV_VS_CLAIMED_AMOUNT": "invoice_to_claim",
}


def _parse_money(value: str | None) -> Decimal | None:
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


def _dec_str(value: Decimal | None) -> str | None:
    if value is None:
        return None
    text = format(value, "f")
    if "." in text:
        text = text.rstrip("0").rstrip(".")
    return text or "0"


def _effective_field(field: ExtractedField | None) -> str | None:
    if field is None:
        return None
    return field.corrected_value if field.corrected_value is not None else field.extracted_value


def _is_field_uncertain(field: ExtractedField | None, threshold: float) -> bool:
    if field is None:
        return False
    if field.review_status == "rejected":
        return True
    if field.review_status in {"accepted", "corrected"}:
        return False
    val = _effective_field(field)
    if val is None or not str(val).strip():
        return False
    return field.confidence is None or field.confidence < threshold


def _rule_to_risk_category(rule_code: str, finding_type: str) -> RiskRadarCategoryKey:
    rc = rule_code.upper()
    ft = finding_type.lower()
    if ft == "uncertain_extraction" or rc.startswith("EXTRACTION_READY_"):
        return "uncertain_extraction"
    if ft == "missing_evidence" or rc.startswith("MISSING_"):
        return "missing_documents"
    if rc in {"CUMULATIVE_DELIVERY_VS_PO", "CHALLAN_VS_GRN_RECEIPT"} or ft in {"delivery_match", "grn_receipt", "partial_delivery"}:
        return "quantity_mismatch"
    if rc == "INV_ARITHMETIC_CHECK" or "arithmetic" in ft:
        return "tax_inconsistency"
    if rc in {"INV_VS_PO_AMOUNT", "INV_VS_CLAIMED_AMOUNT", "PO_VS_INV_LINE_PRICING"} or "amount" in ft or "price" in ft:
        return "price_amount_mismatch"
    if rc in {"SUPPLIER_IDENTITY_MATCH", "BUYER_IDENTITY_MATCH"} or "identity" in ft:
        return "identity_mismatch"
    if rc in {"CHRONOLOGY_PO_VS_INVOICE", "CHRONOLOGY_DELIVERY_GRN", "PO_INV_REFERENCE_MATCH"} or "sequence" in ft or "reference" in ft:
        return "date_chronology"
    return "unresolved_verification"


def get_transaction_evidence_map(
    db: Session,
    ctx: SessionContext,
    transaction_id: str,
) -> EvidenceRelationshipMapResponse:
    """Build deterministic interactive PO -> Invoice -> Delivery Challan -> GRN relationship map."""
    txn = _get_business_transaction(db, ctx.business.id, transaction_id)
    docs, latest_runs = _load_active_txn_docs_and_runs(db, ctx.business.id, txn.id)

    vrun = db.scalar(
        select(VerificationRun)
        .options(
            selectinload(VerificationRun.findings),
            selectinload(VerificationRun.line_comparisons),
        )
        .where(
            VerificationRun.business_id == ctx.business.id,
            VerificationRun.transaction_id == txn.id,
        )
        .order_by(desc(VerificationRun.created_at))
        .limit(1)
    )
    is_stale = _compute_is_stale(vrun, docs, latest_runs) if vrun is not None else False

    docs_by_cat: dict[str, list[Document]] = {k: [] for k, _ in _CORE_STAGES}
    for doc in docs:
        if doc.category in docs_by_cat:
            docs_by_cat[doc.category].append(doc)

    findings_by_doc_id: dict[str, int] = {}
    findings_by_edge: dict[str, list[EvidenceMapFindingRef]] = {
        "po_to_invoice": [],
        "po_to_challan": [],
        "challan_to_grn": [],
        "invoice_to_claim": [],
    }
    if vrun is not None:
        for f in vrun.findings:
            if f.status in {"fail", "warning", "missing", "uncertain"}:
                for ref in (f.affected_documents_json or []):
                    if isinstance(ref, dict) and ref.get("document_id"):
                        did = str(ref["document_id"])
                        findings_by_doc_id[did] = findings_by_doc_id.get(did, 0) + 1
            edge_id = _RULE_EDGE_MAP.get(f.rule_code)
            if edge_id:
                findings_by_edge[edge_id].append(
                    EvidenceMapFindingRef(
                        rule_code=f.rule_code,
                        status=f.status,
                        severity=f.severity,
                        title=f.title,
                        expected_value=f.expected_value,
                        actual_value=f.actual_value,
                        explanation=f.explanation,
                        recommended_action=f.recommended_action,
                    )
                )

    nodes: list[EvidenceMapNode] = []
    primary_doc_by_stage: dict[str, Document | None] = {}
    stage_status_map: dict[str, str] = {}

    for stage_key, stage_label in _CORE_STAGES:
        cat_docs = docs_by_cat[stage_key]
        doc_items: list[EvidenceMapDocItem] = []
        extracted_docs: list[Document] = []
        open_issues = 0
        for d in cat_docs:
            run = latest_runs.get(d.id)
            open_issues += findings_by_doc_id.get(d.id, 0)
            if run is not None and run.processing_status == "completed":
                extracted_docs.append(d)
            doc_items.append(
                EvidenceMapDocItem(
                    document_id=d.id,
                    title=d.title,
                    filename=d.original_filename,
                    extraction_status=run.processing_status if run else None,
                    review_status=run.review_status if run else None,
                    confidence=run.overall_confidence if run else None,
                    version_number=d.current_version_number,
                )
            )

        primary = extracted_docs[0] if extracted_docs else (cat_docs[0] if cat_docs else None)
        primary_doc_by_stage[stage_key] = primary
        primary_run = latest_runs.get(primary.id) if primary else None

        fields_dict: dict[str, str] = {}
        line_count = 0
        if primary_run is not None and primary_run.processing_status == "completed":
            for f in primary_run.fields:
                val = _effective_field(f)
                if val is not None:
                    fields_dict[f.field_key] = val
            line_count = sum(
                len(latest_runs[d.id].line_items)
                for d in extracted_docs
                if d.id in latest_runs
            )

        if len(cat_docs) == 0:
            node_status = "missing"
        elif len(extracted_docs) == 0:
            node_status = "unextracted"
        elif vrun is None or is_stale:
            node_status = "unverified"
        elif any(
            ef.status == "fail"
            for eid, efs in findings_by_edge.items()
            for ef in efs
            if stage_key.split("_")[0] in eid or (stage_key == "delivery_challan" and "challan" in eid) or (stage_key == "goods_receipt_note" and "grn" in eid)
        ) and open_issues > 0:
            node_status = "mismatch"
        elif open_issues > 0:
            node_status = "warning"
        else:
            node_status = "verified"

        stage_status_map[stage_key] = node_status
        nodes.append(
            EvidenceMapNode(
                stage_key=stage_key,  # type: ignore[arg-type]
                label=stage_label,
                status=node_status,  # type: ignore[arg-type]
                document_count=len(cat_docs),
                extracted_count=len(extracted_docs),
                open_issues_count=open_issues,
                document_number=fields_dict.get("document_number"),
                document_date=fields_dict.get("document_date"),
                reference_number=fields_dict.get("po_reference") or fields_dict.get("invoice_reference"),
                party_name=fields_dict.get("buyer_name") or fields_dict.get("supplier_name"),
                grand_total=fields_dict.get("grand_total"),
                line_item_count=line_count,
                documents=doc_items,
            )
        )

    def _edge_status(
        left_stage: str | None,
        right_stage: str | None,
        edge_findings: list[EvidenceMapFindingRef],
    ) -> str:
        if left_stage and stage_status_map.get(left_stage) == "missing":
            return "missing"
        if right_stage and stage_status_map.get(right_stage) == "missing":
            return "missing"
        if any(f.status == "fail" for f in edge_findings):
            return "mismatch"
        if any(f.status in {"warning", "missing", "uncertain"} for f in edge_findings):
            return "warning"
        if vrun is None or is_stale:
            return "unverified"
        if any(f.status == "pass" for f in edge_findings):
            return "verified"
        return "unverified"

    def _edge_summary(status_val: str, edge_findings: list[EvidenceMapFindingRef], fallback_missing: str) -> str:
        if status_val == "missing":
            return fallback_missing
        priority = next(
            (f for f in edge_findings if f.status == "fail"),
            next((f for f in edge_findings if f.status in {"warning", "missing", "uncertain"}), None),
        )
        if priority is not None:
            return priority.title
        if status_val == "verified":
            return "Cross-document checks aligned."
        if is_stale:
            return "Documents changed since last verification; re-run verification."
        return "Run Cross-Document Verification to evaluate this connection."

    po_doc = primary_doc_by_stage["purchase_order"]
    inv_doc = primary_doc_by_stage["tax_invoice"]
    dc_doc = primary_doc_by_stage["delivery_challan"]
    grn_doc = primary_doc_by_stage["goods_receipt_note"]

    # Shared identifiers per edge
    po_inv_ids = [s for s in (f"PO {txn.po_number}", f"INV {txn.invoice_number}") if s.strip()]
    po_dc_ids = [f"PO {txn.po_number}"]
    dc_grn_ids = [f"{len(docs_by_cat['delivery_challan'])} Challan(s)"]
    inv_claim_ids = [f"INV {txn.invoice_number}", f"Claim {txn.claimed_amount} {txn.currency}"]

    edges_spec = [
        (
            "po_to_invoice",
            "purchase_order",
            "tax_invoice",
            "PO → Tax Invoice",
            po_inv_ids,
            po_doc.id if po_doc else None,
            inv_doc.id if inv_doc else None,
            "Upload both Purchase Order and Tax Invoice to validate pricing, PO reference, and GST identity.",
        ),
        (
            "po_to_challan",
            "purchase_order",
            "delivery_challan",
            "PO → Delivery Challan(s)",
            po_dc_ids,
            po_doc.id if po_doc else None,
            dc_doc.id if dc_doc else None,
            "Upload Delivery Challan(s) alongside the PO to reconcile cumulative dispatched quantities.",
        ),
        (
            "challan_to_grn",
            "delivery_challan",
            "goods_receipt_note",
            "Delivery Challan(s) → GRN",
            dc_grn_ids,
            dc_doc.id if dc_doc else None,
            grn_doc.id if grn_doc else None,
            "Upload buyer-signed GRN to confirm delivered goods were acknowledged without short receipt.",
        ),
        (
            "invoice_to_claim",
            "tax_invoice",
            "claim_ledger",
            "Tax Invoice → Claim Ledger",
            inv_claim_ids,
            inv_doc.id if inv_doc else None,
            None,
            "Upload Tax Invoice to verify printed taxable + GST totals against claimed amount.",
        ),
    ]

    edges: list[EvidenceMapEdge] = []
    for eid, src, tgt, lbl, shared_ids, l_id, r_id, missing_msg in edges_spec:
        efs = findings_by_edge[eid]
        st = _edge_status(
            src if src in stage_status_map else None,
            tgt if tgt in stage_status_map else None,
            efs,
        )
        edges.append(
            EvidenceMapEdge(
                edge_id=eid,
                source_stage=src,
                target_stage=tgt,
                label=lbl,
                status=st,  # type: ignore[arg-type]
                shared_identifiers=shared_ids,
                comparison_summary=_edge_summary(st, efs, missing_msg),
                left_doc_id=l_id,
                right_doc_id=r_id,
                findings=efs,
            )
        )

    attached_core = sum(1 for n in nodes if n.document_count > 0)
    if vrun is None:
        headline = f"{attached_core} of 4 core document stages attached; run verification to establish link status."
    elif is_stale:
        headline = "Documents changed after the last verification run. Re-run verification to refresh map links."
    else:
        headline = (
            f"Verification status: {vrun.overall_status.replace('_', ' ').title()} "
            f"({vrun.passed_count} passed, {vrun.failed_count} failed, {vrun.warning_count} warning, {vrun.missing_count} missing)."
        )

    return EvidenceRelationshipMapResponse(
        transaction_id=txn.id,
        transaction_code=txn.transaction_code,
        transaction_title=txn.title,
        buyer_name=txn.buyer_name,
        claimed_amount=str(txn.claimed_amount),
        currency=txn.currency,
        po_number=txn.po_number,
        invoice_number=txn.invoice_number,
        latest_verification_status=vrun.overall_status if vrun else None,
        verification_is_stale=is_stale,
        summary_headline=headline,
        nodes=nodes,
        edges=edges,
    )


def _compare_values(left_val: str | None, right_val: str | None, kind: str) -> str:
    if not left_val and not right_val:
        return "both_missing"
    if not left_val:
        return "missing_left"
    if not right_val:
        return "missing_right"
    if kind == "money":
        ld = _parse_money(left_val)
        rd = _parse_money(right_val)
        if ld is not None and rd is not None:
            return "match" if abs(ld - rd) <= Decimal("1.00") else "mismatch"
    elif kind == "date":
        ldt = _parse_date(left_val)
        rdt = _parse_date(right_val)
        if ldt is not None and rdt is not None:
            return "match" if ldt == rdt else "mismatch"
    elif kind == "ref":
        return "match" if _norm_ref(left_val) == _norm_ref(right_val) else "mismatch"
    return "match" if " ".join(left_val.lower().split()) == " ".join(right_val.lower().split()) else "mismatch"


def _match_line_items_pair(
    left_items: list[ExtractedLineItem],
    right_items: list[ExtractedLineItem],
) -> list[tuple[ExtractedLineItem | None, ExtractedLineItem | None]]:
    used_right: set[str] = set()
    pairs: list[tuple[ExtractedLineItem | None, ExtractedLineItem | None]] = []

    for li in left_items:
        l_sku = _norm_code(li.product_code)
        l_tok = _norm_tokens(li.description)
        matched: ExtractedLineItem | None = None

        if l_sku:
            for ri in right_items:
                if ri.id in used_right:
                    continue
                if _norm_code(ri.product_code) == l_sku:
                    matched = ri
                    break

        if matched is None and l_tok:
            best_score = 0.0
            for ri in right_items:
                if ri.id in used_right:
                    continue
                r_tok = _norm_tokens(ri.description)
                if not r_tok:
                    continue
                union = l_tok | r_tok
                score = len(l_tok & r_tok) / len(union) if union else 0.0
                if score >= 0.45 and score > best_score:
                    best_score = score
                    matched = ri

        if matched is None:
            for ri in right_items:
                if ri.id not in used_right and ri.line_number == li.line_number:
                    matched = ri
                    break

        if matched is not None:
            used_right.add(matched.id)
        pairs.append((li, matched))

    for ri in right_items:
        if ri.id not in used_right:
            pairs.append((None, ri))

    return pairs


def compare_transaction_documents(
    db: Session,
    ctx: SessionContext,
    transaction_id: str,
    *,
    left_doc_id: str | None = None,
    right_doc_id: str | None = None,
) -> DocumentComparisonResponse:
    """Compare extracted header fields and line items of two active documents side by side."""
    txn = _get_business_transaction(db, ctx.business.id, transaction_id)
    docs, latest_runs = _load_active_txn_docs_and_runs(db, ctx.business.id, txn.id)
    conf_threshold = get_settings().extraction_low_confidence_threshold

    options: list[DocumentComparisonOption] = []
    doc_by_id: dict[str, Document] = {}
    for d in docs:
        doc_by_id[d.id] = d
        run = latest_runs.get(d.id)
        options.append(
            DocumentComparisonOption(
                document_id=d.id,
                category=d.category,
                category_label=_DOC_CATEGORY_LABELS.get(d.category, d.category),
                title=d.title,
                original_filename=d.original_filename,
                extraction_status=run.processing_status if run else None,
                review_status=run.review_status if run else None,
                overall_confidence=run.overall_confidence if run else None,
            )
        )

    if len(options) < 2:
        return DocumentComparisonResponse(
            transaction_id=txn.id,
            transaction_code=txn.transaction_code,
            available_documents=options,
            left_document=options[0] if options else None,
            right_document=None,
            summary="Upload at least two documents on this transaction to compare extracted fields side by side.",
        )

    # Pick sensible defaults when caller didn't specify both IDs
    opt_by_id = {o.document_id: o for o in options}
    if left_doc_id and left_doc_id in opt_by_id:
        left_opt = opt_by_id[left_doc_id]
    else:
        left_opt = next((o for o in options if o.category == "purchase_order"), options[0])

    if right_doc_id and right_doc_id in opt_by_id and right_doc_id != left_opt.document_id:
        right_opt = opt_by_id[right_doc_id]
    else:
        right_opt = next(
            (o for o in options if o.document_id != left_opt.document_id and o.category == "tax_invoice"),
            next((o for o in options if o.document_id != left_opt.document_id), options[1]),
        )

    left_run = latest_runs.get(left_opt.document_id)
    right_run = latest_runs.get(right_opt.document_id)
    left_fields = {f.field_key: f for f in left_run.fields} if left_run and left_run.processing_status == "completed" else {}
    right_fields = {f.field_key: f for f in right_run.fields} if right_run and right_run.processing_status == "completed" else {}

    field_rows: list[DocumentComparisonFieldRow] = []
    matched_count = 0
    mismatched_count = 0
    missing_count = 0
    uncertain_count = 0

    for fkey, flabel, cmp_kind in _COMPARE_FIELDS:
        lf = left_fields.get(fkey)
        rf = right_fields.get(fkey)
        lval = _effective_field(lf)
        rval = _effective_field(rf)
        l_unc = _is_field_uncertain(lf, conf_threshold)
        r_unc = _is_field_uncertain(rf, conf_threshold)

        if l_unc or r_unc:
            row_status = "uncertain"
            uncertain_count += 1
            note = "Low-confidence or rejected field pending human confirmation."
        else:
            row_status = _compare_values(lval, rval, cmp_kind)
            if row_status == "match":
                matched_count += 1
                note = "Values align."
            elif row_status == "mismatch":
                mismatched_count += 1
                if cmp_kind == "money":
                    ld, rd = _parse_money(lval), _parse_money(rval)
                    diff = (rd - ld) if (ld is not None and rd is not None) else None
                    note = f"Difference: {_dec_str(diff)}" if diff is not None else "Monetary values differ."
                else:
                    note = "Extracted values differ."
            elif row_status in {"missing_left", "missing_right"}:
                missing_count += 1
                note = "Present on one document only."
            else:
                note = "Not extracted on either document."

        field_rows.append(
            DocumentComparisonFieldRow(
                field_key=fkey,
                field_label=flabel,
                status=row_status,  # type: ignore[arg-type]
                left=DocumentComparisonSide(
                    value=lval,
                    confidence=lf.confidence if lf else None,
                    review_status=lf.review_status if lf else None,
                    source_page=lf.source_page if lf else None,
                    is_uncertain=l_unc,
                ),
                right=DocumentComparisonSide(
                    value=rval,
                    confidence=rf.confidence if rf else None,
                    review_status=rf.review_status if rf else None,
                    source_page=rf.source_page if rf else None,
                    is_uncertain=r_unc,
                ),
                note=note,
            )
        )

    left_items = list(left_run.line_items) if left_run and left_run.processing_status == "completed" else []
    right_items = list(right_run.line_items) if right_run and right_run.processing_status == "completed" else []
    line_rows: list[DocumentComparisonLineRow] = []

    for idx, (li, ri) in enumerate(_match_line_items_pair(left_items, right_items), start=1):
        l_qty = li.delivered_quantity or li.received_quantity or li.quantity if li else None
        r_qty = ri.delivered_quantity or ri.received_quantity or ri.quantity if ri else None
        l_amt = (li.total_amount or li.taxable_amount) if li else None
        r_amt = (ri.total_amount or ri.taxable_amount) if ri else None

        if li is None:
            lstatus = "missing_left"
            lnote = "Item missing from left document."
        elif ri is None:
            lstatus = "missing_right"
            lnote = "Item missing from right document."
        elif (
            (li.confidence is not None and li.confidence < conf_threshold and li.review_status == "pending")
            or (ri.confidence is not None and ri.confidence < conf_threshold and ri.review_status == "pending")
        ):
            lstatus = "uncertain"
            lnote = "Line item has low extraction confidence."
        else:
            qty_diff = abs((l_qty or Decimal("0")) - (r_qty or Decimal("0"))) if (l_qty is not None and r_qty is not None) else None
            price_diff = abs((li.unit_price or Decimal("0")) - (ri.unit_price or Decimal("0"))) if (li.unit_price is not None and ri.unit_price is not None) else None
            if (qty_diff is not None and qty_diff > Decimal("0.001")) or (price_diff is not None and price_diff > Decimal("0.01")):
                lstatus = "mismatch"
                parts = []
                if qty_diff is not None and qty_diff > Decimal("0.001"):
                    parts.append(f"Qty {_dec_str(l_qty)} vs {_dec_str(r_qty)}")
                if price_diff is not None and price_diff > Decimal("0.01"):
                    parts.append(f"Unit price {_dec_str(li.unit_price)} vs {_dec_str(ri.unit_price)}")
                lnote = "; ".join(parts)
            else:
                lstatus = "match"
                lnote = "Line item quantities and rates align."

        line_rows.append(
            DocumentComparisonLineRow(
                line_key=f"row-{idx}",
                product_code=(li.product_code if li else None) or (ri.product_code if ri else None),
                description=(li.description if li else None) or (ri.description if ri else None),
                left_qty=_dec_str(l_qty),
                left_unit_price=_dec_str(li.unit_price if li else None),
                left_amount=_dec_str(l_amt),
                right_qty=_dec_str(r_qty),
                right_unit_price=_dec_str(ri.unit_price if ri else None),
                right_amount=_dec_str(r_amt),
                status=lstatus,  # type: ignore[arg-type]
                note=lnote,
            )
        )

    summary = (
        f"Comparing {left_opt.category_label} vs {right_opt.category_label}: "
        f"{matched_count} matched, {mismatched_count} mismatched, {missing_count} one-sided missing, {uncertain_count} uncertain."
    )
    if (left_run is None or left_run.processing_status != "completed") or (right_run is None or right_run.processing_status != "completed"):
        summary = "One or both selected documents do not have completed AI extraction yet."

    return DocumentComparisonResponse(
        transaction_id=txn.id,
        transaction_code=txn.transaction_code,
        available_documents=options,
        left_document=left_opt,
        right_document=right_opt,
        summary=summary,
        matched_fields_count=matched_count,
        mismatched_fields_count=mismatched_count,
        missing_fields_count=missing_count,
        uncertain_fields_count=uncertain_count,
        field_rows=field_rows,
        line_rows=line_rows,
    )


def get_business_risk_radar(db: Session, ctx: SessionContext) -> RiskRadarResponse:
    """Compute portfolio-wide Evidence Risk Radar & Payment Delay Intelligence across open claims."""
    business_id = ctx.business.id
    txns = list(
        db.scalars(
            select(Transaction)
            .where(
                Transaction.business_id == business_id,
                Transaction.status != "archived",
            )
            .order_by(desc(Transaction.updated_at))
        ).all()
    )
    docs_by_txn, latest_ext_by_txn, latest_vrun_by_txn = _load_business_evidence_bulk(
        db,
        business_id,
        include_verification_details=True,
    )

    followups = list(
        db.scalars(
            select(PaymentFollowUp).where(
                PaymentFollowUp.business_id == business_id,
                PaymentFollowUp.status == "pending",
            )
        ).all()
    )
    today_date = datetime.now(timezone.utc).date()
    pending_fu_by_txn: dict[str, int] = {}
    overdue_fu_by_txn: dict[str, int] = {}
    for fu in followups:
        pending_fu_by_txn[fu.transaction_id] = pending_fu_by_txn.get(fu.transaction_id, 0) + 1
        if fu.next_reminder_date is not None and fu.next_reminder_date < today_date:
            overdue_fu_by_txn[fu.transaction_id] = overdue_fu_by_txn.get(fu.transaction_id, 0) + 1

    conf_threshold = get_settings().extraction_low_confidence_threshold
    risk_items: list[RiskRadarFindingItem] = []
    blockers: list[PaymentDelayBlockerItem] = []
    at_risk_txn_ids: set[str] = set()
    cat_txn_sets: dict[RiskRadarCategoryKey, set[str]] = {k: set() for k in _RISK_CATEGORY_LABELS}
    cat_counts: dict[RiskRadarCategoryKey, int] = {k: 0 for k in _RISK_CATEGORY_LABELS}
    cat_max_sev: dict[RiskRadarCategoryKey, RiskSeverity] = {}
    overdue_claims_count = 0

    def _add_risk(
        *,
        txn: Transaction,
        category: RiskRadarCategoryKey,
        severity: RiskSeverity,
        title: str,
        evidence_detail: str,
        suggested_resolution: str,
        target_url: str,
        suffix: str,
    ) -> None:
        at_risk_txn_ids.add(txn.id)
        cat_counts[category] = cat_counts.get(category, 0) + 1
        cat_txn_sets.setdefault(category, set()).add(txn.id)
        prev_sev = cat_max_sev.get(category)
        if prev_sev is None or _SEVERITY_RANK[severity] < _SEVERITY_RANK[prev_sev]:
            cat_max_sev[category] = severity
        risk_items.append(
            RiskRadarFindingItem(
                risk_id=f"{txn.id}-{category}-{suffix}",
                category=category,
                category_label=_RISK_CATEGORY_LABELS[category],
                severity=severity,
                transaction_id=txn.id,
                transaction_code=txn.transaction_code,
                transaction_title=txn.title,
                buyer_name=txn.buyer_name,
                claimed_amount=str(txn.claimed_amount),
                currency=txn.currency,
                title=title,
                evidence_detail=evidence_detail,
                suggested_resolution=suggested_resolution,
                target_url=target_url,
            )
        )

    for txn in txns:
        docs = docs_by_txn.get(txn.id, [])
        ext_map = latest_ext_by_txn.get(txn.id, {})
        vrun = latest_vrun_by_txn.get(txn.id)
        is_stale = _compute_is_stale(vrun, docs, ext_map) if vrun is not None else False

        present_cats = {d.category for d in docs}
        missing_core_labels = [
            label for cat, label in _CORE_STAGES if cat not in present_cats
        ]
        failed_docs = [
            d for d in docs if d.id in ext_map and ext_map[d.id].processing_status == "failed"
        ]
        unextracted_docs = [
            d
            for d in docs
            if d.id not in ext_map or ext_map[d.id].processing_status in {"pending", "processing"}
        ]
        uncertain_fields_count = 0
        for d in docs:
            run = ext_map.get(d.id)
            if run is not None and run.processing_status == "completed":
                uncertain_fields_count += sum(
                    1 for f in run.fields if _is_field_uncertain(f, conf_threshold)
                )

        if vrun is not None:
            discrepancies = [f for f in vrun.findings if f.status == "fail"]
            warnings = [f for f in vrun.findings if f.status in {"warning", "missing", "uncertain"}]
            for idx, f in enumerate(vrun.findings):
                if f.status == "pass":
                    continue
                rcat = _rule_to_risk_category(f.rule_code, f.finding_type)
                rsev: RiskSeverity = (
                    "critical"
                    if f.severity == "critical"
                    else ("high" if f.status == "fail" or f.severity == "high" else ("medium" if f.severity == "medium" else "low"))
                )
                _add_risk(
                    txn=txn,
                    category=rcat,
                    severity=rsev,
                    title=f.title,
                    evidence_detail=f.explanation,
                    suggested_resolution=f.recommended_action,
                    target_url=f"/readiness/{txn.id}",
                    suffix=f"f-{idx}",
                )
        else:
            discrepancies = []
            warnings = []
            if missing_core_labels:
                _add_risk(
                    txn=txn,
                    category="missing_documents",
                    severity="medium",
                    title=f"Missing {len(missing_core_labels)} core evidence document(s)",
                    evidence_detail=f"Absent categories: {', '.join(missing_core_labels)}.",
                    suggested_resolution=f"Upload missing {', '.join(missing_core_labels)} in the transaction workspace.",
                    target_url=f"/transactions/{txn.id}",
                    suffix="missing-core",
                )
            if docs:
                _add_risk(
                    txn=txn,
                    category="unresolved_verification",
                    severity="medium",
                    title="Cross-document verification not executed yet",
                    evidence_detail=f"{len(docs)} document(s) attached but verification has not been run.",
                    suggested_resolution="Run Cross-Document Verification to validate amounts, quantities, and dates.",
                    target_url=f"/transactions/{txn.id}",
                    suffix="unverified",
                )

        if vrun is not None and is_stale:
            _add_risk(
                txn=txn,
                category="unresolved_verification",
                severity="high",
                title="Verification results outdated after document/field update",
                evidence_detail="Uploaded files or reviewed fields changed after the last verification run.",
                suggested_resolution="Re-run Cross-Document Verification so findings reflect current evidence.",
                target_url=f"/transactions/{txn.id}",
                suffix="stale",
            )

        for fd in failed_docs:
            _add_risk(
                txn=txn,
                category="uncertain_extraction",
                severity="high",
                title=f"Extraction failed on {fd.title}",
                evidence_detail=f"File '{fd.original_filename}' could not be extracted cleanly.",
                suggested_resolution="Inspect the document and reprocess or upload a clearer scan/PDF.",
                target_url=f"/documents/{fd.id}/review",
                suffix=f"extfail-{fd.id}",
            )

        if vrun is None and uncertain_fields_count > 0:
            _add_risk(
                txn=txn,
                category="uncertain_extraction",
                severity="medium",
                title=f"{uncertain_fields_count} uncertain extracted field(s) need review",
                evidence_detail="Low-confidence fields have not been human-confirmed yet.",
                suggested_resolution="Confirm or correct uncertain values in Extraction Review.",
                target_url=f"/transactions/{txn.id}",
                suffix="unc-fields",
            )

        # Payment Delay Intelligence (strictly evidence-backed blockers only)
        days_past_due = 0
        if txn.status == "active" and txn.payment_due_date is not None and txn.payment_due_date < today_date:
            days_past_due = (today_date - txn.payment_due_date).days
            overdue_claims_count += 1

        pending_fu = pending_fu_by_txn.get(txn.id, 0)
        overdue_fu = overdue_fu_by_txn.get(txn.id, 0)

        blocker_reasons: list[str] = []
        if days_past_due > 0:
            blocker_reasons.append(f"Invoice payment due date passed {days_past_due} day(s) ago ({txn.payment_due_date.isoformat()}).")
        if len(discrepancies) > 0:
            blocker_reasons.append(f"{len(discrepancies)} unresolved cross-document discrepancy finding(s) (e.g., {discrepancies[0].title}).")
        if missing_core_labels:
            blocker_reasons.append(f"Missing core evidence: {', '.join(missing_core_labels)}.")
        if len(failed_docs) > 0 or len(unextracted_docs) > 0:
            blocker_reasons.append(f"{len(failed_docs) + len(unextracted_docs)} document(s) pending or failed extraction.")
        if uncertain_fields_count > 0:
            blocker_reasons.append(f"{uncertain_fields_count} low-confidence field(s) require human review.")
        if is_stale:
            blocker_reasons.append("Verification run is stale after recent evidence updates.")
        if overdue_fu > 0:
            blocker_reasons.append(f"{overdue_fu} overdue payment follow-up reminder(s) awaiting buyer contact.")

        if blocker_reasons:
            if days_past_due > 0 and (len(discrepancies) > 0 or len(missing_core_labels) > 0):
                b_sev: RiskSeverity = "critical"
            elif days_past_due > 0 or len(discrepancies) > 0 or overdue_fu > 0:
                b_sev = "high"
            elif missing_core_labels or is_stale:
                b_sev = "medium"
            else:
                b_sev = "low"

            explanation = (
                "Documented payment blockers present: " + " ".join(blocker_reasons[:3])
                + " Resolving these evidence gaps reduces buyer reconciliation friction."
            )
            if len(discrepancies) > 0:
                rec_action = f"Resolve '{discrepancies[0].title}' and re-run verification."
            elif missing_core_labels:
                rec_action = f"Upload missing {missing_core_labels[0]} and run verification."
            elif is_stale or vrun is None:
                rec_action = "Run Cross-Document Verification to establish readiness."
            elif overdue_fu > 0:
                rec_action = "Complete overdue follow-up outreach with the buyer AP team."
            else:
                rec_action = "Record a buyer payment follow-up and attach any pending clarifications."

            blockers.append(
                PaymentDelayBlockerItem(
                    transaction_id=txn.id,
                    transaction_code=txn.transaction_code,
                    transaction_title=txn.title,
                    buyer_name=txn.buyer_name,
                    claimed_amount=str(txn.claimed_amount),
                    currency=txn.currency,
                    payment_due_date=txn.payment_due_date.isoformat() if txn.payment_due_date else None,
                    days_past_due=days_past_due,
                    pending_followups_count=pending_fu,
                    overdue_followups_count=overdue_fu,
                    discrepancy_count=len(discrepancies),
                    missing_docs_count=len(missing_core_labels),
                    uncertain_count=uncertain_fields_count,
                    severity=b_sev,
                    blocker_reasons=blocker_reasons,
                    explanation=explanation,
                    recommended_action=rec_action,
                    target_url=f"/readiness/{txn.id}",
                )
            )

    risk_items.sort(key=lambda r: (_SEVERITY_RANK[r.severity], r.transaction_code))
    blockers.sort(key=lambda b: (_SEVERITY_RANK[b.severity], -b.days_past_due, -b.discrepancy_count))

    category_breakdown = [
        RiskRadarCategorySummary(
            category=cat_key,
            label=_RISK_CATEGORY_LABELS[cat_key],
            issue_count=cat_counts[cat_key],
            affected_transactions_count=len(cat_txn_sets[cat_key]),
            highest_severity=cat_max_sev.get(cat_key, "low"),
        )
        for cat_key in _RISK_CATEGORY_LABELS
        if cat_counts[cat_key] > 0
    ]
    category_breakdown.sort(key=lambda c: (-c.issue_count, _SEVERITY_RANK[c.highest_severity]))

    crit_high = sum(1 for r in risk_items if r.severity in {"critical", "high"})

    return RiskRadarResponse(
        total_open_transactions=len(txns),
        transactions_at_risk=len(at_risk_txn_ids),
        total_risk_signals=len(risk_items),
        critical_or_high_count=crit_high,
        overdue_claims_count=overdue_claims_count,
        category_breakdown=category_breakdown,
        risk_items=risk_items[:60],
        payment_delay_blockers=blockers[:30],
        generated_at=datetime.now(timezone.utc),
        disclaimer=(
            "Risk Radar and Payment Delay Intelligence reflect documented evidence gaps, "
            "deterministic verification discrepancies, and recorded due dates/follow-ups only. "
            "They do not assert unverified causation for buyer payment delays."
        ),
    )
