from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
import hashlib
import json
import re
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import desc, select
from sqlalchemy.orm import Session, selectinload

from app.core.rate_limit import agent_rate_limiter
from app.models.agent import AgentConversation, AgentMessage
from app.schemas.agent import (
    AIAgentStructuredPayload,
    AgentActionRecommendation,
    AgentChatRequest,
    AgentChatResponse,
    AgentComparisonRow,
    AgentConversationPublic,
    AgentConversationsResponse,
    AgentDocumentAnalysisItem,
    AgentFinancialImpact,
    AgentFinancialImpactItem,
    AgentFinalAssessment,
    AgentInlineFindingCard,
    AgentMessagePublic,
    AgentMissingEvidenceItem,
    AgentRiskAssessment,
    AgentSourceCitation,
    AgentSuggestionsResponse,
    AgentSummaryResponse,
    AgentTransactionSnapshot,
    AgentVerificationConclusion,
)
from app.services.agent_context_service import (
    AuthoritativeTransactionContext,
    _doc_review_url,
    _txn_url,
    build_transaction_agent_context,
)
from app.services.agent_llm_service import AgentProviderError, generate_agent_response
from app.services.agent_prompt_service import build_agent_prompts
from app.services.auth_service import SessionContext
from app.services.transaction_service import _get_business_transaction, _require_write_role


def _ground_citations(
    ai_payload: AIAgentStructuredPayload,
    auth_ctx: AuthoritativeTransactionContext,
) -> list[AgentSourceCitation]:
    """
    Post-validate AI-returned citations strictly against the authoritative transaction context.
    Drops any hallucinated document IDs, impossible page numbers, or non-existent rule codes.
    """
    grounded: list[AgentSourceCitation] = []
    seen: set[tuple[str | None, int | None, str | None, str | None]] = set()

    for raw_ref in ai_payload.cited_references:
        if not isinstance(raw_ref, dict):
            continue
        doc_id = raw_ref.get("document_id")
        if doc_id is not None:
            doc_id = str(doc_id).strip()
        if not doc_id or doc_id not in auth_ctx.valid_doc_map:
            continue

        doc_meta = auth_ctx.valid_doc_map[doc_id]
        raw_page = raw_ref.get("page_number")
        page_num: int | None = None
        if isinstance(raw_page, int) and 1 <= raw_page <= int(doc_meta["page_count"]):
            page_num = raw_page

        raw_field_key = raw_ref.get("field_key")
        field_key = str(raw_field_key).strip() if raw_field_key else None
        field_meta = doc_meta["fields"].get(field_key) if field_key else None
        if field_key and field_meta is None:
            field_key = None

        raw_rule = raw_ref.get("finding_rule_code")
        rule_code = str(raw_rule).strip() if raw_rule else None
        if rule_code and rule_code not in auth_ctx.valid_rule_codes:
            rule_code = None

        value_origin = (
            field_meta["value_origin"]
            if field_meta is not None
            else ("confirmed_finding" if rule_code else "extracted")
        )
        dedupe_key = (doc_id, page_num, field_key, rule_code)
        if dedupe_key in seen:
            continue
        seen.add(dedupe_key)

        resolved_page = page_num if page_num is not None else (field_meta["source_page"] if field_meta else None)
        grounded.append(
            AgentSourceCitation(
                document_id=doc_id,
                document_name=str(doc_meta["document_name"]),
                category=str(doc_meta["category"]),
                page_number=resolved_page,
                field_key=field_key,
                field_label=field_meta["field_label"] if field_meta else None,
                extracted_value=field_meta["effective_value"] if field_meta else (
                    str(raw_ref.get("extracted_value"))[:200] if raw_ref.get("extracted_value") else None
                ),
                value_origin=value_origin,  # type: ignore[arg-type]
                finding_rule_code=rule_code,
                target_url=_doc_review_url(doc_id, page=resolved_page, field_key=field_key),
            )
        )

    for doc_id in ai_payload.cited_document_ids:
        clean_id = str(doc_id).strip()
        if clean_id not in auth_ctx.valid_doc_map:
            continue
        if any(c.document_id == clean_id for c in grounded):
            continue
        doc_meta = auth_ctx.valid_doc_map[clean_id]
        grounded.append(
            AgentSourceCitation(
                document_id=clean_id,
                document_name=str(doc_meta["document_name"]),
                category=str(doc_meta["category"]),
                value_origin="extracted",
                target_url=str(doc_meta["review_url"]),
            )
        )

    return grounded


def _classify_finding_category(finding_type: str, rule_code: str) -> str:
    ft = finding_type.lower()
    rc = rule_code.upper()
    if "MISSING" in rc or "missing" in ft:
        return "Missing Evidence"
    if "DUPLICATE" in rc or "duplicate" in ft:
        return "Duplicate Evidence"
    if "DATE" in rc or "date" in ft:
        return "Date Inconsistency"
    if "AMOUNT" in rc or "PRIC" in rc or "TAX" in rc or "amount" in ft or "price" in ft or "pricing" in ft:
        return "Amount Inconsistency"
    if "QTY" in rc or "QUANTITY" in rc or "DELIVERY" in rc or "GRN" in rc or "partial" in ft or "quantity" in ft or "receipt" in ft:
        return "Quantity Inconsistency"
    if "UNCERTAIN" in rc or "incomplete" in ft or "uncertain" in ft:
        return "Incomplete Information"
    if "MISMATCH" in rc or "mismatch" in ft:
        return "Data Mismatch"
    return "Verification Check"


def _compute_evidence_fingerprint(auth_ctx: AuthoritativeTransactionContext) -> str:
    """Compute a deterministic fingerprint of transaction evidence state to avoid redundant Gemini calls."""
    doc_parts = []
    for doc in auth_ctx.docs:
        ext = auth_ctx.latest_runs_by_doc.get(doc.id)
        doc_parts.append(
            {
                "id": doc.id,
                "ver": doc.current_version_number,
                "sha": doc.sha256_hash,
                "ext_id": ext.id if ext else None,
                "ext_status": ext.processing_status if ext else None,
                "ext_rev": ext.review_status if ext else None,
                "ext_upd": ext.updated_at.isoformat() if ext and ext.updated_at else None,
            }
        )
    raw = json.dumps(
        {
            "txn_upd": auth_ctx.txn.updated_at.isoformat() if auth_ctx.txn.updated_at else None,
            "docs": doc_parts,
            "ver_id": auth_ctx.latest_verification.id if auth_ctx.latest_verification else None,
            "ver_stale": auth_ctx.verification_is_stale,
            "readiness": auth_ctx.summary.readiness_status,
        },
        sort_keys=True,
    )
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:24]


def _try_parse_numeric(value: str | None) -> Decimal | None:
    if not value:
        return None
    cleaned = re.sub(r"[₹$€£,\s]", "", value.strip())
    if not re.fullmatch(r"[+-]?\d+(?:\.\d+)?", cleaned):
        return None
    try:
        return Decimal(cleaned)
    except InvalidOperation:
        return None


def _compute_difference_identified(
    expected_value: str | None,
    actual_value: str | None,
    variance_amount: Decimal | None,
    currency: str,
) -> str | None:
    """Format a deterministic difference summary strictly from stored verification values."""
    if variance_amount is not None:
        sign = "+" if variance_amount > Decimal("0") else "-" if variance_amount < Decimal("0") else ""
        return f"{sign}{currency} {format(abs(variance_amount), ',.2f')}"
    exp_num = _try_parse_numeric(expected_value)
    act_num = _try_parse_numeric(actual_value)
    if exp_num is not None and act_num is not None and exp_num != act_num:
        diff = act_num - exp_num
        sign = "+" if diff > Decimal("0") else "-"
        diff_str = format(abs(diff), "f").rstrip("0").rstrip(".") or "0"
        return f"{sign}{diff_str}"
    if expected_value and actual_value and expected_value.strip() != actual_value.strip():
        return "Values do not match"
    return None


def _build_grounded_finding_cards(
    ai_payload: AIAgentStructuredPayload,
    auth_ctx: AuthoritativeTransactionContext,
    grounded_citations: list[AgentSourceCitation],
) -> list[AgentInlineFindingCard]:
    """Attach server-verified finding cards (discrepancies + successful comparisons) strictly matching real rule codes."""
    all_findings_by_rule = {
        f.rule_code: f
        for f in (*auth_ctx.summary.verified_findings, *auth_ctx.summary.finding_interpretations)
    }
    requested_codes: list[str] = []
    seen_codes: set[str] = set()

    for code in ai_payload.cited_finding_rule_codes:
        clean = str(code).strip()
        if clean and clean in all_findings_by_rule and clean not in seen_codes:
            seen_codes.add(clean)
            requested_codes.append(clean)

    for cit in grounded_citations:
        if cit.finding_rule_code and cit.finding_rule_code in all_findings_by_rule:
            if cit.finding_rule_code not in seen_codes:
                seen_codes.add(cit.finding_rule_code)
                requested_codes.append(cit.finding_rule_code)

    if not requested_codes and ai_payload.response_mode == "analytical":
        for finding in auth_ctx.summary.finding_interpretations:
            if finding.status != "pass" and finding.rule_code not in seen_codes:
                seen_codes.add(finding.rule_code)
                requested_codes.append(finding.rule_code)

        # In general analytical fallback summaries, also include up to 2 key verified comparisons
        passed_sorted = sorted(
            auth_ctx.summary.verified_findings,
            key=lambda f: (1 if f.rule_code.startswith("COMPLETENESS_") else 0, f.rule_code),
        )
        added_passed = 0
        for finding in passed_sorted:
            if added_passed >= 2:
                break
            if finding.rule_code not in seen_codes:
                seen_codes.add(finding.rule_code)
                requested_codes.append(finding.rule_code)
                added_passed += 1

    raw_variance_by_rule: dict[str, Decimal | None] = {}
    if auth_ctx.latest_verification is not None:
        for vf in auth_ctx.latest_verification.findings:
            raw_variance_by_rule[vf.rule_code] = vf.variance_amount

    cards: list[AgentInlineFindingCard] = []
    for code in requested_codes[:6]:
        finding = all_findings_by_rule[code]
        primary_cit = finding.citations[0] if finding.citations else None
        diff_text = _compute_difference_identified(
            finding.expected_value,
            finding.actual_value,
            raw_variance_by_rule.get(code),
            auth_ctx.txn.currency,
        )
        cards.append(
            AgentInlineFindingCard(
                rule_code=finding.rule_code,
                finding_category=_classify_finding_category(finding.finding_type, finding.rule_code),
                title=finding.title,
                severity=finding.severity,
                status=finding.status,
                source_document=primary_cit.document_name if primary_cit else None,
                page_number=primary_cit.page_number if primary_cit else None,
                field_label=primary_cit.field_label if primary_cit else None,
                expected_value=finding.expected_value,
                actual_value=finding.actual_value,
                difference_identified=diff_text,
                explanation=finding.what_was_detected,
                recommended_action=finding.recommended_next_step,
                target_url=primary_cit.target_url if primary_cit else _txn_url(auth_ctx.txn.id),
            )
        )
    return cards


def _build_analytical_dossier(
    auth_ctx: AuthoritativeTransactionContext,
) -> tuple[
    AgentTransactionSnapshot,
    list[AgentDocumentAnalysisItem],
    AgentRiskAssessment,
    AgentVerificationConclusion,
]:
    """Deterministically derive transaction snapshot, 4-doc analysis, risk assessment, and authoritative conclusion."""
    summary = auth_ctx.summary
    ver_map: dict[str | None, AgentVerificationConclusion] = {
        "verified": "Verified",
        "attention_required": "Attention Required",
        "mismatch_detected": "Mismatch Detected",
        "incomplete": "Incomplete Evidence",
        "incomplete_evidence": "Incomplete Evidence",
    }
    conclusion: AgentVerificationConclusion = ver_map.get(
        summary.verification_status, "Pending Verification"
    )
    if conclusion == "Verified" and auth_ctx.verification_is_stale:
        conclusion = "Attention Required"

    tx_snapshot = AgentTransactionSnapshot(
        transaction_code=summary.transaction_code,
        supplier_name=summary.supplier_name,
        buyer_name=summary.buyer_name,
        claimed_amount=summary.claimed_amount,
        currency=summary.currency,
        documents_count=summary.documents_total,
        verification_status=conclusion,
    )

    doc_analyses: list[AgentDocumentAnalysisItem] = []
    for cat_item in summary.category_statuses:
        parts: list[str] = []
        if cat_item.document_number:
            parts.append(f"Ref {cat_item.document_number}")
        if cat_item.document_date:
            parts.append(f"Date {cat_item.document_date}")
        if cat_item.total_amount:
            parts.append(f"Amount {summary.currency} {cat_item.total_amount}")
        if cat_item.total_quantity:
            parts.append(f"Qty {cat_item.total_quantity}")

        ext_label = (cat_item.extraction_status or "not extracted").replace("_", " ").title()
        val_label = (
            cat_item.outstanding_issues[0]
            if cat_item.outstanding_issues
            else (
                "Consistent with available evidence"
                if cat_item.verification_status == "verified"
                else cat_item.verification_status.replace("_", " ").title()
            )
        )
        doc_analyses.append(
            AgentDocumentAnalysisItem(
                category=cat_item.category,
                label=cat_item.label,
                availability="Uploaded" if cat_item.upload_status == "uploaded" else "Missing",
                extraction_status="Missing" if cat_item.upload_status == "missing" else ext_label,
                extracted_summary=" · ".join(parts) if parts else (
                    "No document uploaded yet" if cat_item.upload_status == "missing" else "Pending field extraction"
                ),
                validation_result=val_label,
                review_url=cat_item.review_url or cat_item.upload_url,
            )
        )

    open_findings = [f for f in summary.finding_interpretations if f.status != "pass"]
    high_findings = [f for f in open_findings if f.severity.lower() in {"high", "critical"}]
    missing_core_docs = [m for m in summary.missing_evidence_items if m.issue_key.startswith("MISSING_DOC_")]

    if conclusion == "Mismatch Detected" and len(high_findings) >= 2:
        risk = AgentRiskAssessment(
            level="Critical",
            rationale=f"{len(high_findings)} high-severity discrepancies detected across billing/quantity rules; immediate correction required before claim follow-up.",
        )
    elif high_findings or conclusion == "Mismatch Detected":
        risk = AgentRiskAssessment(
            level="High",
            rationale=f"{len(open_findings)} open discrepancy/verification issue(s) identified ({len(high_findings)} high severity) that may block buyer payment approval.",
        )
    elif missing_core_docs or summary.uncertain_fields or auth_ctx.verification_is_stale or conclusion != "Verified":
        risk_parts: list[str] = []
        if missing_core_docs:
            risk_parts.append(f"{len(missing_core_docs)} core document(s) missing")
        if summary.uncertain_fields:
            risk_parts.append(f"{len(summary.uncertain_fields)} field(s) need human review")
        if auth_ctx.verification_is_stale:
            risk_parts.append("verification requires re-run after recent edits")
        if not risk_parts:
            risk_parts.append("verification has not completed across all required documents")
        risk = AgentRiskAssessment(
            level="Medium",
            rationale="; ".join(risk_parts).capitalize() + ".",
        )
    else:
        risk = AgentRiskAssessment(
            level="Low",
            rationale="All core evidence documents are uploaded, verified with zero open discrepancies, and up to date.",
        )

    return tx_snapshot, doc_analyses, risk, conclusion


_ALLOWED_SECTIONS = (
    "executive_summary",
    "transaction_overview",
    "key_findings",
    "evidence_assessment",
    "discrepancies",
    "financial_impact",
    "risk_assessment",
    "recommended_actions",
    "supporting_evidence",
    "final_assessment",
    "limitations",
)


def _fmt_money(currency: str, val: Decimal) -> str:
    return f"{currency} {format(val, ',.2f')}"


def _fmt_signed_money(currency: str, diff: Decimal) -> str:
    sign = "+" if diff > Decimal("0") else "-" if diff < Decimal("0") else ""
    return f"{sign}{currency} {format(abs(diff), ',.2f')}"


def _build_financial_impact(auth_ctx: AuthoritativeTransactionContext) -> AgentFinancialImpact:
    """Deterministically calculate exact monetary discrepancies from stored PO, Invoice, Claim, and line values."""
    currency = auth_ctx.txn.currency
    claimed_amt = Decimal(auth_ctx.txn.claimed_amount)

    def _category_grand_total(category: str) -> tuple[Decimal | None, bool]:
        for d in auth_ctx.docs:
            if d.category != category:
                continue
            fmeta = (auth_ctx.valid_doc_map.get(d.id) or {}).get("fields", {}).get("grand_total")
            if not fmeta or not fmeta.get("effective_value"):
                continue
            is_unc = fmeta.get("value_origin") == "uncertain_extraction"
            parsed = _try_parse_numeric(str(fmeta["effective_value"]))
            if parsed is not None:
                return parsed, is_unc
        return None, False

    po_total, po_unc = _category_grand_total("purchase_order")
    inv_total, inv_unc = _category_grand_total("tax_invoice")

    items: list[AgentFinancialImpactItem] = []
    primary_variance: Decimal | None = None

    if po_total is not None and inv_total is not None and not po_unc and not inv_unc:
        diff = inv_total - po_total
        if diff != Decimal("0"):
            primary_variance = abs(diff)
            items.append(
                AgentFinancialImpactItem(
                    label="Tax Invoice vs Purchase Order Total",
                    expected_amount=_fmt_money(currency, po_total),
                    actual_amount=_fmt_money(currency, inv_total),
                    difference_amount=_fmt_signed_money(currency, diff),
                    explanation=(
                        "Tax Invoice total exceeds the Purchase Order total."
                        if diff > Decimal("0")
                        else "Tax Invoice total is lower than the Purchase Order total."
                    ),
                )
            )

    if inv_total is not None and not inv_unc:
        claim_diff = claimed_amt - inv_total
        if claim_diff != Decimal("0"):
            if primary_variance is None:
                primary_variance = abs(claim_diff)
            items.append(
                AgentFinancialImpactItem(
                    label="Claimed Transaction Value vs Tax Invoice Total",
                    expected_amount=_fmt_money(currency, inv_total),
                    actual_amount=_fmt_money(currency, claimed_amt),
                    difference_amount=_fmt_signed_money(currency, claim_diff),
                    explanation="Transaction claimed amount differs from the extracted Tax Invoice grand total.",
                )
            )

    # Check deterministic finding variances (e.g., invoice arithmetic / line pricing)
    if auth_ctx.latest_verification is not None:
        for vf in auth_ctx.latest_verification.findings:
            if vf.variance_amount is None or vf.variance_amount == Decimal("0"):
                continue
            if vf.rule_code in {"PO_VS_INV_GRAND_TOTAL", "CLAIMED_VS_INV_TOTAL"}:
                continue
            if primary_variance is None:
                primary_variance = abs(vf.variance_amount)
            items.append(
                AgentFinancialImpactItem(
                    label=vf.title,
                    expected_amount=vf.expected_value,
                    actual_amount=vf.actual_value,
                    difference_amount=_fmt_signed_money(currency, vf.variance_amount),
                    explanation=vf.explanation,
                )
            )

        # Delivery / GRN short-receipt exposure when unambiguous unit price is present
        undelivered_exposure = Decimal("0")
        short_receipt_exposure = Decimal("0")
        for lc in auth_ctx.latest_verification.line_comparisons:
            unit_price = lc.po_unit_price if lc.po_unit_price is not None else lc.invoiced_unit_price
            if unit_price is None:
                continue
            if (
                lc.po_qty is not None
                and lc.cumulative_delivered_qty is not None
                and lc.po_qty > lc.cumulative_delivered_qty
            ):
                undelivered_exposure += (lc.po_qty - lc.cumulative_delivered_qty) * unit_price
            if (
                lc.cumulative_delivered_qty is not None
                and lc.grn_received_qty is not None
                and lc.cumulative_delivered_qty > lc.grn_received_qty
            ):
                short_receipt_exposure += (lc.cumulative_delivered_qty - lc.grn_received_qty) * unit_price

        if undelivered_exposure > Decimal("0"):
            items.append(
                AgentFinancialImpactItem(
                    label="Unaccounted Delivery Exposure (Pre-Tax Base)",
                    expected_amount=None,
                    actual_amount=None,
                    difference_amount=_fmt_money(currency, undelivered_exposure),
                    explanation="Base unit value of ordered items not yet backed by uploaded Delivery Challan quantities (excludes GST).",
                )
            )
        if short_receipt_exposure > Decimal("0"):
            items.append(
                AgentFinancialImpactItem(
                    label="Short-Receipt GRN Exposure (Pre-Tax Base)",
                    expected_amount=None,
                    actual_amount=None,
                    difference_amount=_fmt_money(currency, short_receipt_exposure),
                    explanation="Base unit value of dispatched goods not acknowledged as received on the buyer GRN (excludes GST).",
                )
            )

    has_clear_totals = po_total is not None and inv_total is not None and not po_unc and not inv_unc
    missing_reasons: list[str] = []
    if po_total is None:
        missing_reasons.append("Purchase Order total is not yet available")
    elif po_unc:
        missing_reasons.append("Purchase Order total requires human verification")
    if inv_total is None:
        missing_reasons.append("Tax Invoice total is not yet available")
    elif inv_unc:
        missing_reasons.append("Tax Invoice total requires human verification")

    if items:
        variance_str = _fmt_money(currency, primary_variance) if primary_variance is not None else None
        if has_clear_totals and variance_str:
            summary = f"Confirmed monetary variance of {variance_str} identified across primary totals."
        elif missing_reasons:
            summary = (
                f"{len(items)} partial exposure/variance item(s) quantified; complete billing impact cannot be finalized because "
                + "; ".join(missing_reasons)
                + "."
            )
        else:
            summary = (
                f"Confirmed monetary variance of {variance_str} identified across primary totals."
                if variance_str
                else f"{len(items)} quantity/pricing exposure item(s) quantified from stored unit rates."
            )
        return AgentFinancialImpact(
            currency=currency,
            sufficient_evidence=has_clear_totals,
            total_monetary_variance=variance_str,
            summary=summary,
            items=items[:6],
        )

    if has_clear_totals:
        return AgentFinancialImpact(
            currency=currency,
            sufficient_evidence=True,
            total_monetary_variance=_fmt_money(currency, Decimal("0")),
            summary="No monetary variance detected across Purchase Order, Tax Invoice, and claimed totals.",
            items=[],
        )

    return AgentFinancialImpact(
        currency=currency,
        sufficient_evidence=False,
        total_monetary_variance=None,
        summary=(
            "Insufficient verified total figures to calculate exact monetary variance: "
            + "; ".join(missing_reasons)
            + "."
        ),
        items=[],
    )


def _build_final_assessment(
    auth_ctx: AuthoritativeTransactionContext,
    conclusion: AgentVerificationConclusion,
) -> AgentFinalAssessment:
    """Deterministically build the 3-state Final Assessment (Verified, Attention Required, Incomplete Evidence)."""
    summary = auth_ctx.summary
    if summary.documents_total == 0:
        return AgentFinalAssessment(
            classification="Incomplete Evidence",
            readiness_status="Not established",
            reason="Required supporting evidence is unavailable. Upload the Purchase Order, Tax Invoice, Delivery Challan, and Goods Receipt Note to begin verification.",
            can_establish_readiness=False,
        )
    missing_core = [m.likely_document for m in summary.missing_evidence_items if m.issue_key.startswith("MISSING_DOC_")]
    if missing_core:
        return AgentFinalAssessment(
            classification="Incomplete Evidence",
            readiness_status="Not established",
            reason=f"Missing mandatory supporting document(s): {', '.join(missing_core)}.",
            can_establish_readiness=False,
        )
    if not summary.has_verification_run:
        return AgentFinalAssessment(
            classification="Incomplete Evidence",
            readiness_status="Not established",
            reason="Uploaded documents have not been cross-verified yet. Run Cross-Document Verification to evaluate consistency.",
            can_establish_readiness=False,
        )
    if auth_ctx.verification_is_stale:
        return AgentFinalAssessment(
            classification="Attention Required",
            readiness_status="Not established (Verification Stale)",
            reason="Documents or extracted fields changed after the latest verification run. Re-run Cross-Document Verification before relying on prior results.",
            can_establish_readiness=False,
        )
    if summary.open_findings_count > 0 or conclusion in {"Mismatch Detected", "Attention Required"}:
        return AgentFinalAssessment(
            classification="Attention Required",
            readiness_status="Action required before payment follow-up",
            reason=f"{summary.open_findings_count} open verification finding(s) require resolution or supporting amendment proof.",
            can_establish_readiness=False,
        )
    if conclusion == "Incomplete Evidence":
        return AgentFinalAssessment(
            classification="Incomplete Evidence",
            readiness_status="Not established",
            reason="Supporting evidence checks remain incomplete and require additional documents or extraction.",
            can_establish_readiness=False,
        )
    if summary.uncertain_fields:
        return AgentFinalAssessment(
            classification="Attention Required",
            readiness_status="Human review required",
            reason=f"{len(summary.uncertain_fields)} extracted field(s) have low confidence and require human confirmation.",
            can_establish_readiness=False,
        )
    return AgentFinalAssessment(
        classification="Verified",
        readiness_status="Ready for review",
        reason="All mandatory evidence documents are present and consistent under deterministic checks. Final settlement decisions remain subject to human and buyer review.",
        can_establish_readiness=True,
    )


def _resolve_relevant_sections(
    question: str,
    ai_payload: AIAgentStructuredPayload,
    auth_ctx: AuthoritativeTransactionContext,
) -> list[str]:
    """Select only response sections pertinent to the user's prompt and transaction evidence."""
    valid_ai_sections = [
        str(s).strip()
        for s in ai_payload.relevant_sections
        if str(s).strip() in _ALLOWED_SECTIONS
    ]
    if valid_ai_sections:
        return valid_ai_sections

    q_lower = question.lower()
    if ai_payload.response_mode == "conversational":
        sections = ["executive_summary"]
        if ai_payload.verified_facts or ai_payload.cited_references or ai_payload.cited_document_ids:
            sections.append("supporting_evidence")
        if ai_payload.recommended_next_steps or ai_payload.action_targets:
            sections.append("recommended_actions")
        if ai_payload.caveat or auth_ctx.verification_is_stale:
            sections.append("limitations")
        return sections

    if any(kw in q_lower for kw in ("missing", "upload", "absent", "which document")):
        return [
            "executive_summary",
            "transaction_overview",
            "evidence_assessment",
            "recommended_actions",
            "final_assessment",
            "limitations",
        ]

    if any(kw in q_lower for kw in ("discrepanc", "mismatch", "compare", "comparison", "differ", "finding")):
        return [
            "executive_summary",
            "key_findings",
            "discrepancies",
            "evidence_assessment",
            "risk_assessment",
            "supporting_evidence",
            "recommended_actions",
            "limitations",
        ]

    if any(kw in q_lower for kw in ("next", "fix first", "checklist", "action")):
        return [
            "executive_summary",
            "key_findings",
            "recommended_actions",
            "supporting_evidence",
            "final_assessment",
        ]

    return list(_ALLOWED_SECTIONS)


def _build_grounded_action_links(
    ai_payload: AIAgentStructuredPayload,
    auth_ctx: AuthoritativeTransactionContext,
) -> list[AgentActionRecommendation]:
    """Convert AI action targets strictly into verified internal PRAMAAN routes."""
    links: list[AgentActionRecommendation] = []
    seen_urls: set[str] = set()

    for raw in ai_payload.action_targets:
        if not isinstance(raw, dict):
            continue
        action_type = str(raw.get("action_type") or "").strip()
        raw_doc_id = raw.get("document_id")
        doc_id = str(raw_doc_id).strip() if raw_doc_id else None
        priority_raw = str(raw.get("priority") or "medium").lower()
        priority = priority_raw if priority_raw in {"high", "medium", "low"} else "medium"
        title = str(raw.get("title") or "").strip()[:120]
        reason = str(raw.get("reason") or "").strip()[:240]
        if not title:
            continue

        target_url: str | None = None
        target_label = "Open Workspace"
        if action_type == "review_document" and doc_id and doc_id in auth_ctx.valid_doc_map:
            target_url = _doc_review_url(doc_id)
            target_label = "Review Document"
        elif action_type == "open_verification":
            target_url = _txn_url(auth_ctx.txn.id)
            target_label = "Open Verification"
        elif action_type == "open_readiness":
            target_url = f"/readiness/{auth_ctx.txn.id}"
            target_label = "Open Readiness"
        elif action_type == "open_transaction":
            target_url = _txn_url(auth_ctx.txn.id)
            target_label = "Open Transaction"

        if target_url is None:
            continue
        key = f"{target_url}::{title.lower()}"
        if key in seen_urls:
            continue
        seen_urls.add(key)

        links.append(
            AgentActionRecommendation(
                priority=priority,  # type: ignore[arg-type]
                title=title,
                reason=reason or "Inspect transaction records and resolve open evidence items.",
                target_label=target_label,
                target_url=target_url,
            )
        )

    return links[:4]


def _message_to_public(msg: AgentMessage) -> AgentMessagePublic:
    payload = msg.structured_payload_json or {}
    raw_citations = msg.citations_json or []
    citations = [
        AgentSourceCitation.model_validate(item)
        for item in raw_citations
        if isinstance(item, dict)
    ]
    raw_cards = payload.get("finding_cards") or []
    finding_cards = [
        AgentInlineFindingCard.model_validate(item)
        for item in raw_cards
        if isinstance(item, dict)
    ]
    raw_missing = payload.get("missing_evidence_details") or []
    missing_evidence_details = [
        AgentMissingEvidenceItem.model_validate(item)
        for item in raw_missing
        if isinstance(item, dict)
    ]
    raw_actions = payload.get("action_links") or []
    action_links = [
        AgentActionRecommendation.model_validate(item)
        for item in raw_actions
        if isinstance(item, dict)
    ]
    raw_comparison = payload.get("comparison_rows") or []
    comparison_rows = [
        AgentComparisonRow.model_validate(item)
        for item in raw_comparison
        if isinstance(item, dict)
    ]
    raw_tx_snap = payload.get("transaction_snapshot")
    tx_snapshot = (
        AgentTransactionSnapshot.model_validate(raw_tx_snap)
        if isinstance(raw_tx_snap, dict)
        else None
    )
    raw_doc_analyses = payload.get("document_analyses") or []
    doc_analyses = [
        AgentDocumentAnalysisItem.model_validate(item)
        for item in raw_doc_analyses
        if isinstance(item, dict)
    ]
    raw_risk = payload.get("risk_assessment")
    risk_assessment = (
        AgentRiskAssessment.model_validate(raw_risk)
        if isinstance(raw_risk, dict)
        else None
    )
    raw_fin = payload.get("financial_impact")
    financial_impact = (
        AgentFinancialImpact.model_validate(raw_fin)
        if isinstance(raw_fin, dict)
        else None
    )
    raw_final = payload.get("final_assessment")
    final_assessment = (
        AgentFinalAssessment.model_validate(raw_final)
        if isinstance(raw_final, dict)
        else None
    )
    relevant_sections = [
        str(s)
        for s in (payload.get("relevant_sections") or [])
        if str(s) in _ALLOWED_SECTIONS
    ]
    return AgentMessagePublic(
        id=msg.id,
        conversation_id=msg.conversation_id,
        role=msg.role,  # type: ignore[arg-type]
        content=msg.content,
        evidence_status=msg.evidence_status,  # type: ignore[arg-type]
        response_mode=payload.get("response_mode") or "analytical",  # type: ignore[arg-type]
        review_status=payload.get("review_status"),
        stale_verification_flag=msg.stale_verification_flag,
        why_it_matters=payload.get("why_it_matters"),
        verified_facts=list(payload.get("verified_facts") or []),
        confirmed_findings_summary=list(payload.get("confirmed_findings_summary") or []),
        missing_or_uncertain_notes=list(payload.get("missing_or_uncertain_notes") or []),
        recommended_next_steps=list(payload.get("recommended_next_steps") or []),
        checklist_items=list(payload.get("checklist_items") or []),
        transaction_snapshot=tx_snapshot,
        document_analyses=doc_analyses,
        financial_impact=financial_impact,
        risk_assessment=risk_assessment,
        verification_conclusion=payload.get("verification_conclusion"),
        comparison_rows=comparison_rows,
        finding_cards=finding_cards,
        missing_evidence_details=missing_evidence_details,
        action_links=action_links,
        final_assessment=final_assessment,
        relevant_sections=relevant_sections,
        caveat=payload.get("caveat"),
        citations=citations,
        ai_provider=msg.ai_provider,
        ai_model=msg.ai_model,
        created_at=msg.created_at,
    )


def get_agent_summary(
    db: Session,
    ctx: SessionContext,
    transaction_id: str,
) -> AgentSummaryResponse:
    """Return authoritative Evidence Intelligence summary for the selected transaction."""
    auth_ctx = build_transaction_agent_context(db, ctx, transaction_id)
    return auth_ctx.summary


def get_agent_suggestions(
    db: Session,
    ctx: SessionContext,
    transaction_id: str,
) -> AgentSuggestionsResponse:
    """Return context-aware suggested questions for the selected transaction."""
    auth_ctx = build_transaction_agent_context(db, ctx, transaction_id)
    return auth_ctx.suggestions


def list_agent_conversations(
    db: Session,
    ctx: SessionContext,
    transaction_id: str,
) -> AgentConversationsResponse:
    """List persisted Evidence Intelligence conversations strictly isolated by business & transaction."""
    txn = _get_business_transaction(db, ctx.business.id, transaction_id)
    convs = db.scalars(
        select(AgentConversation)
        .options(selectinload(AgentConversation.messages))
        .where(
            AgentConversation.business_id == ctx.business.id,
            AgentConversation.transaction_id == txn.id,
        )
        .order_by(desc(AgentConversation.updated_at))
    ).all()

    return AgentConversationsResponse(
        transaction_id=txn.id,
        conversations=[
            AgentConversationPublic(
                id=c.id,
                transaction_id=c.transaction_id,
                title=c.title,
                created_at=c.created_at,
                updated_at=c.updated_at,
                messages=[_message_to_public(m) for m in c.messages],
            )
            for c in convs
        ],
    )


def run_agent_chat(
    db: Session,
    ctx: SessionContext,
    transaction_id: str,
    payload: AgentChatRequest,
) -> AgentChatResponse:
    """
    Answer a user's question strictly grounded in the authorized transaction's records,
    enforcing CSRF, write permissions, rate limiting, prompt-injection barriers, and citation grounding.
    """
    _require_write_role(ctx)
    allowed, retry_after = agent_rate_limiter.check_and_record(ctx.business.id, ctx.user.id)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Evidence Intelligence rate limit exceeded. Try again in {retry_after} seconds.",
            headers={"Retry-After": str(retry_after)},
        )

    auth_ctx = build_transaction_agent_context(db, ctx, transaction_id)

    conversation: AgentConversation | None = None
    if payload.conversation_id:
        conversation = db.scalar(
            select(AgentConversation)
            .options(selectinload(AgentConversation.messages))
            .where(
                AgentConversation.id == payload.conversation_id,
                AgentConversation.business_id == ctx.business.id,
                AgentConversation.transaction_id == auth_ctx.txn.id,
            )
        )
        if conversation is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Agent conversation not found for this transaction.",
            )
    elif not payload.new_conversation:
        # Reuse latest active thread for this transaction when omitted so workspace reloads stay cohesive
        conversation = db.scalar(
            select(AgentConversation)
            .options(selectinload(AgentConversation.messages))
            .where(
                AgentConversation.business_id == ctx.business.id,
                AgentConversation.transaction_id == auth_ctx.txn.id,
            )
            .order_by(desc(AgentConversation.updated_at))
        )

    evidence_fingerprint = _compute_evidence_fingerprint(auth_ctx)
    if (
        not payload.force_refresh
        and not payload.new_conversation
        and conversation is not None
        and len(conversation.messages) >= 2
    ):
        prev_user = conversation.messages[-2]
        prev_asst = conversation.messages[-1]
        prev_fp = (prev_asst.structured_payload_json or {}).get("evidence_fingerprint")
        if (
            prev_user.role == "user"
            and prev_asst.role == "assistant"
            and prev_user.content == payload.question
            and prev_fp == evidence_fingerprint
        ):
            return AgentChatResponse(
                conversation_id=conversation.id,
                transaction_id=auth_ctx.txn.id,
                user_message=_message_to_public(prev_user),
                assistant_message=_message_to_public(prev_asst),
            )

    recent_history: list[dict[str, str]] = []
    if conversation is not None:
        for prev in conversation.messages[-6:]:
            recent_history.append({"role": prev.role, "content": prev.content[:800]})

    system_prompt, user_prompt = build_agent_prompts(
        question=payload.question,
        llm_context=auth_ctx.llm_context,
        recent_history=recent_history,
    )

    try:
        ai_payload, model_name = generate_agent_response(
            system_prompt=system_prompt,
            user_prompt=user_prompt,
        )
    except AgentProviderError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    grounded_citations = _ground_citations(ai_payload, auth_ctx)
    finding_cards = _build_grounded_finding_cards(ai_payload, auth_ctx, grounded_citations)
    action_links = _build_grounded_action_links(ai_payload, auth_ctx)

    q_lower = payload.question.lower()
    attach_comparison = ai_payload.include_comparison_table or (
        ai_payload.response_mode != "conversational"
        and any(kw in q_lower for kw in ("compare", "comparison", "mismatch", "discrepanc", "summarize", "summary"))
    )
    comparison_rows = auth_ctx.comparison_rows if attach_comparison else []

    include_analytical_dossier = ai_payload.response_mode == "analytical" or attach_comparison
    if include_analytical_dossier:
        tx_snapshot, doc_analyses, risk_assessment, verification_conclusion = (
            _build_analytical_dossier(auth_ctx)
        )
        financial_impact = _build_financial_impact(auth_ctx)
        final_assessment = _build_final_assessment(auth_ctx, verification_conclusion)
    else:
        tx_snapshot, doc_analyses, financial_impact, risk_assessment, verification_conclusion = (
            None,
            [],
            None,
            None,
            None,
        )
        final_assessment = None

    relevant_sections = _resolve_relevant_sections(payload.question, ai_payload, auth_ctx)
    if (
        include_analytical_dossier
        and financial_impact is not None
        and "financial_impact" not in relevant_sections
        and ai_payload.response_mode == "analytical"
    ):
        relevant_sections.append("financial_impact")
    missing_evidence_details = (
        auth_ctx.summary.missing_evidence_items[:6]
        if (
            auth_ctx.summary.missing_evidence_items
            and ("evidence_assessment" in relevant_sections or "limitations" in relevant_sections)
        )
        else []
    )

    resolved_review_status = ai_payload.review_status
    if resolved_review_status is None:
        if auth_ctx.summary.missing_evidence_items and not auth_ctx.docs:
            resolved_review_status = "missing"
        elif auth_ctx.summary.uncertain_fields:
            resolved_review_status = "uncertain"
        elif auth_ctx.summary.open_findings_count > 0 or auth_ctx.summary.missing_evidence_items:
            resolved_review_status = "attention_required"
        else:
            resolved_review_status = "verified"

    caveat = ai_payload.caveat
    missing_notes = list(ai_payload.missing_or_uncertain_notes)
    if auth_ctx.verification_is_stale:
        stale_warning = (
            "Verification results are stale because transaction documents or extractions changed "
            "after the latest verification run. Re-run verification before relying on prior findings."
        )
        if stale_warning not in missing_notes and "stale" not in (caveat or "").lower():
            caveat = f"{stale_warning} {caveat}".strip() if caveat else stale_warning

    now = datetime.now(timezone.utc)
    if conversation is None:
        conversation = AgentConversation(
            business_id=ctx.business.id,
            transaction_id=auth_ctx.txn.id,
            created_by_user_id=ctx.user.id,
            title=f"{auth_ctx.txn.transaction_code} Evidence Copilot",
        )
        db.add(conversation)
        db.flush()

    user_msg = AgentMessage(
        conversation_id=conversation.id,
        business_id=ctx.business.id,
        transaction_id=auth_ctx.txn.id,
        role="user",
        content=payload.question,
        stale_verification_flag=auth_ctx.verification_is_stale,
        created_by_user_id=ctx.user.id,
        created_at=now,
    )
    assistant_msg = AgentMessage(
        conversation_id=conversation.id,
        business_id=ctx.business.id,
        transaction_id=auth_ctx.txn.id,
        role="assistant",
        content=ai_payload.answer,
        evidence_status=ai_payload.evidence_status,
        stale_verification_flag=auth_ctx.verification_is_stale,
        structured_payload_json={
            "response_mode": ai_payload.response_mode,
            "review_status": resolved_review_status,
            "why_it_matters": ai_payload.why_it_matters,
            "verified_facts": ai_payload.verified_facts,
            "confirmed_findings_summary": ai_payload.confirmed_findings_summary,
            "missing_or_uncertain_notes": missing_notes,
            "recommended_next_steps": ai_payload.recommended_next_steps,
            "checklist_items": [str(item).strip() for item in ai_payload.checklist_items if str(item).strip()][:12],
            "transaction_snapshot": tx_snapshot.model_dump() if tx_snapshot else None,
            "document_analyses": [d.model_dump() for d in doc_analyses],
            "financial_impact": financial_impact.model_dump() if financial_impact else None,
            "risk_assessment": risk_assessment.model_dump() if risk_assessment else None,
            "verification_conclusion": verification_conclusion,
            "comparison_rows": [row.model_dump() for row in comparison_rows],
            "finding_cards": [c.model_dump() for c in finding_cards],
            "missing_evidence_details": [m.model_dump() for m in missing_evidence_details],
            "action_links": [a.model_dump() for a in action_links],
            "final_assessment": final_assessment.model_dump() if final_assessment else None,
            "relevant_sections": relevant_sections,
            "evidence_fingerprint": evidence_fingerprint,
            "caveat": caveat,
        },
        citations_json=[c.model_dump() for c in grounded_citations],
        ai_provider="gemini",
        ai_model=model_name,
        created_by_user_id=ctx.user.id,
        created_at=now,
    )
    conversation.updated_at = now
    db.add(user_msg)
    db.add(assistant_msg)
    db.commit()
    db.refresh(user_msg)
    db.refresh(assistant_msg)

    return AgentChatResponse(
        conversation_id=conversation.id,
        transaction_id=auth_ctx.txn.id,
        user_message=_message_to_public(user_msg),
        assistant_message=_message_to_public(assistant_msg),
    )


def clear_agent_conversation(
    db: Session,
    ctx: SessionContext,
    transaction_id: str,
    conversation_id: str,
) -> None:
    """Delete a persisted conversation thread strictly within the authorized business & transaction."""
    _require_write_role(ctx)
    txn = _get_business_transaction(db, ctx.business.id, transaction_id)
    conversation = db.scalar(
        select(AgentConversation).where(
            AgentConversation.id == conversation_id,
            AgentConversation.business_id == ctx.business.id,
            AgentConversation.transaction_id == txn.id,
        )
    )
    if conversation is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Agent conversation not found for this transaction.",
        )
    db.delete(conversation)
    db.commit()
