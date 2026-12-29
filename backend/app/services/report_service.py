from __future__ import annotations

from datetime import datetime, timezone
import json
import textwrap

import pymupdf
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.models.document import DocumentActivity
from app.models.extraction import ExtractionReviewEvent
from app.models.transaction import TransactionActivity
from app.models.verification import VerificationRun
from app.schemas.report import (
    ReportDocumentEntry,
    ReportTimelineEvent,
    TransactionReportResponse,
)
from app.services.auth_service import SessionContext
from app.services.readiness_service import _compute_live_readiness


def _build_timeline(
    db: Session,
    business_id: str,
    transaction_id: str,
    doc_ids: list[str] | None = None,
) -> list[ReportTimelineEvent]:
    events: list[ReportTimelineEvent] = []

    txn_acts = db.scalars(
        select(TransactionActivity)
        .where(
            TransactionActivity.business_id == business_id,
            TransactionActivity.transaction_id == transaction_id,
        )
        .order_by(desc(TransactionActivity.created_at))
        .limit(40)
    ).all()
    for act in txn_acts:
        events.append(
            ReportTimelineEvent(
                timestamp=act.created_at,
                source="transaction",
                event_type=act.action,
                actor=act.actor_name_snapshot,
                summary=act.summary,
            )
        )

    doc_acts = db.scalars(
        select(DocumentActivity)
        .where(
            DocumentActivity.business_id == business_id,
            DocumentActivity.transaction_id == transaction_id,
        )
        .order_by(desc(DocumentActivity.created_at))
        .limit(40)
    ).all()
    for da in doc_acts:
        events.append(
            ReportTimelineEvent(
                timestamp=da.created_at,
                source="document",
                event_type=da.action,
                actor=da.actor_name_snapshot,
                summary=da.summary,
            )
        )

    vruns = db.scalars(
        select(VerificationRun)
        .where(
            VerificationRun.business_id == business_id,
            VerificationRun.transaction_id == transaction_id,
        )
        .order_by(desc(VerificationRun.created_at))
        .limit(20)
    ).all()
    for vr in vruns:
        events.append(
            ReportTimelineEvent(
                timestamp=vr.completed_at or vr.created_at,
                source="verification",
                event_type="verification_run",
                actor="Deterministic Verification Engine",
                summary=(
                    f"Verification finished ({vr.overall_status}): "
                    f"{vr.passed_count} passed, {vr.failed_count} failed, "
                    f"{vr.warning_count} warnings, {vr.missing_count} missing."
                ),
            )
        )

    if doc_ids:
        rev_events = db.scalars(
            select(ExtractionReviewEvent)
            .where(
                ExtractionReviewEvent.business_id == business_id,
                ExtractionReviewEvent.document_id.in_(doc_ids),
            )
            .order_by(desc(ExtractionReviewEvent.created_at))
            .limit(40)
        ).all()
        for re_ev in rev_events:
            events.append(
                ReportTimelineEvent(
                    timestamp=re_ev.created_at,
                    source="document",
                    event_type=re_ev.action,
                    actor=re_ev.actor_name_snapshot,
                    summary=re_ev.summary,
                )
            )

    events.sort(key=lambda e: e.timestamp, reverse=True)
    return events[:60]


def build_transaction_report(
    db: Session,
    ctx: SessionContext,
    transaction_id: str,
) -> TransactionReportResponse:
    """Compile a deterministic, traceable Evidence Readiness Dossier for a transaction."""
    txn, readiness = _compute_live_readiness(db, ctx, transaction_id)
    now = datetime.now(timezone.utc)

    from app.services.verification_service import _load_active_txn_docs_and_runs

    docs, latest_runs = _load_active_txn_docs_and_runs(db, ctx.business.id, txn.id)
    doc_entries: list[ReportDocumentEntry] = []
    for doc in docs:
        ext_run = latest_runs.get(doc.id)
        doc_entries.append(
            ReportDocumentEntry(
                document_id=doc.id,
                title=doc.title,
                category=doc.category,
                version_number=doc.current_version_number,
                original_filename=doc.original_filename,
                detected_mime_type=doc.detected_mime_type,
                file_size_bytes=doc.file_size_bytes,
                sha256_prefix=doc.sha256_hash[:16],
                extraction_status=ext_run.processing_status if ext_run else None,
                extraction_review_status=ext_run.review_status if ext_run else None,
                overall_confidence=ext_run.overall_confidence if ext_run else None,
                uploaded_at=doc.created_at,
            )
        )

    timeline = _build_timeline(
        db,
        ctx.business.id,
        txn.id,
        doc_ids=[d.id for d in docs],
    )
    report_ref = f"RPT-{txn.transaction_code}-{now.strftime('%Y%m%d%H%M%S')}"

    return TransactionReportResponse(
        report_reference=report_ref,
        generated_at=now,
        transaction_id=txn.id,
        transaction_code=txn.transaction_code,
        transaction_title=txn.title,
        transaction_status=txn.status,
        po_number=txn.po_number,
        po_date=txn.po_date.isoformat() if txn.po_date else None,
        invoice_number=txn.invoice_number,
        invoice_date=txn.invoice_date.isoformat(),
        payment_due_date=txn.payment_due_date.isoformat() if txn.payment_due_date else None,
        payment_terms=txn.payment_terms,
        supplier_name=ctx.business.business_name,
        supplier_gstin=ctx.business.gstin,
        supplier_address=ctx.business.address,
        buyer_name=txn.buyer_name,
        buyer_gstin=txn.buyer_gstin,
        readiness_status=readiness.readiness_status,
        headline=readiness.headline,
        explanation=readiness.explanation,
        non_approval_disclaimer=readiness.non_approval_disclaimer,
        verification_freshness=readiness.verification_freshness,
        rule_checks=readiness.rule_checks,
        document_completeness=readiness.document_completeness,
        quantity_reconciliation=readiness.quantity_reconciliation,
        financial_summary=readiness.financial_summary,
        documents=doc_entries,
        confirmed_discrepancies=readiness.confirmed_discrepancies,
        missing_evidence=readiness.missing_evidence,
        uncertain_information=readiness.uncertain_information,
        human_corrected_fields=readiness.human_corrected_fields,
        required_corrective_actions=readiness.required_corrective_actions,
        assessment_history=readiness.assessment_history,
        timeline=timeline,
    )


def render_report_json_bytes(report: TransactionReportResponse) -> bytes:
    """Serialize report to clean, indented UTF-8 JSON bytes."""
    return json.dumps(report.model_dump(mode="json"), indent=2).encode("utf-8")


def render_report_pdf_bytes(report: TransactionReportResponse) -> bytes:
    """Render a deterministic, paginated PDF Evidence Readiness Dossier via PyMuPDF."""
    pdf = pymupdf.open()
    page_w, page_h = 595, 842  # A4 portrait
    margin = 42
    max_width_chars = 88

    navy = (20 / 255, 43 / 255, 85 / 255)
    teal = (22 / 255, 140 / 255, 131 / 255)
    ink = (23 / 255, 36 / 255, 58 / 255)
    muted = (102 / 255, 112 / 255, 133 / 255)
    amber = (180 / 255, 83 / 255, 9 / 255)
    border = (227 / 255, 232 / 255, 239 / 255)

    page = pdf.new_page(width=page_w, height=page_h)
    y = 0.0

    # Header banner on Page 1
    page.draw_rect(pymupdf.Rect(0, 0, page_w, 72), color=navy, fill=navy)
    page.insert_text(
        (margin, 30),
        "PRAMAAN — PAYMENT EVIDENCE READINESS DOSSIER",
        fontsize=13,
        color=(1, 1, 1),
    )
    page.insert_text(
        (margin, 49),
        f"Report Ref: {report.report_reference}  |  Generated: {report.generated_at.strftime('%Y-%m-%d %H:%M UTC')}",
        fontsize=9,
        color=(0.82, 0.88, 0.96),
    )
    y = 92.0

    def ensure_space(needed: float) -> None:
        nonlocal page, y
        if y + needed > page_h - 48:
            page = pdf.new_page(width=page_w, height=page_h)
            y = margin

    def write_section_title(title: str) -> None:
        nonlocal y
        ensure_space(32)
        y += 6
        page.insert_text((margin, y), title.upper(), fontsize=10, color=navy)
        y += 5
        page.draw_line(pymupdf.Point(margin, y), pymupdf.Point(page_w - margin, y), color=border, width=0.8)
        y += 14

    def write_wrapped(text: str, *, fontsize: float = 9.5, color: tuple = ink, indent: float = 0) -> None:
        nonlocal y
        chars = max(36, int(max_width_chars - indent / 5))
        lines = textwrap.wrap(text, width=chars) or [""]
        for line in lines:
            ensure_space(14)
            page.insert_text((margin + indent, y), line, fontsize=fontsize, color=color)
            y += 13

    # 1. Readiness Status & Overview
    status_color = (
        teal
        if report.readiness_status == "READY_FOR_REVIEW"
        else amber
        if report.readiness_status == "ACTION_REQUIRED"
        else muted
    )
    write_section_title("1. Readiness Classification & Verification Freshness")
    write_wrapped(f"Classification: {report.readiness_status}", fontsize=11, color=status_color)
    write_wrapped(f"Headline: {report.headline}", fontsize=9.5, color=ink)
    write_wrapped(report.explanation, fontsize=9, color=muted)
    write_wrapped(
        f"Verification Freshness: {report.verification_freshness.freshness_label} — {report.verification_freshness.freshness_reason}",
        fontsize=9,
        color=ink,
    )
    write_wrapped(f"Compliance Notice: {report.non_approval_disclaimer}", fontsize=8.5, color=muted)

    # 2. Transaction & Counterparty Summary
    write_section_title("2. Transaction & Counterparty Profile")
    write_wrapped(
        f"Case: {report.transaction_code} — {report.transaction_title} (Status: {report.transaction_status})"
    )
    write_wrapped(
        f"Supplier: {report.supplier_name}"
        + (f" | GSTIN: {report.supplier_gstin}" if report.supplier_gstin else "")
    )
    write_wrapped(
        f"Buyer: {report.buyer_name}"
        + (f" | GSTIN: {report.buyer_gstin}" if report.buyer_gstin else "")
    )
    write_wrapped(
        f"Purchase Order: {report.po_number} ({report.po_date or 'Date N/A'})  |  "
        f"Tax Invoice: {report.invoice_number} ({report.invoice_date})"
    )
    write_wrapped(
        f"Claimed Amount: {report.financial_summary.currency} {report.financial_summary.claimed_amount}  |  "
        f"PO Total: {report.financial_summary.po_documented_total or 'Not Documented'}  |  "
        f"Invoice Total: {report.financial_summary.invoice_documented_total or 'Not Documented'}"
    )

    # 3. Quantity Reconciliation (4-column KPI Strip)
    qr = report.quantity_reconciliation
    write_section_title("3. Documented Quantity Reconciliation")
    ensure_space(54)
    kpi_items = [
        ("PO ORDERED", qr.ordered_total or "Not Documented"),
        ("TAX INVOICED", qr.invoiced_total or "Not Documented"),
        ("DC DISPATCHED", qr.delivered_total or "Not Documented"),
        ("GRN RECEIVED", qr.received_total or "Not Documented"),
    ]
    box_gap = 8
    box_w = (page_w - 2 * margin - 3 * box_gap) / 4
    soft_bg = (248 / 255, 250 / 255, 252 / 255)
    for idx, (k_label, k_val) in enumerate(kpi_items):
        bx = margin + idx * (box_w + box_gap)
        page.draw_rect(pymupdf.Rect(bx, y, bx + box_w, y + 40), color=border, fill=soft_bg, width=0.8)
        page.insert_text((bx + 8, y + 14), k_label, fontsize=7.5, color=muted)
        page.insert_text((bx + 8, y + 30), str(k_val)[:18], fontsize=10.5, color=navy)
    y += 50

    # 4. Attached Evidence Documents & Integrity Checksums
    write_section_title(f"4. Evidence Document Index ({len(report.documents)} active)")
    if not report.documents:
        write_wrapped("No documents attached to this transaction.", color=muted)
    else:
        for idx, d in enumerate(report.documents, start=1):
            conf_str = (
                f"{round(d.overall_confidence * 100)}%"
                if d.overall_confidence is not None
                else "N/A"
            )
            write_wrapped(
                f"{idx}. [{d.category}] {d.title} (v{d.version_number}) — "
                f"File: {d.original_filename} | SHA256: {d.sha256_prefix}... | "
                f"Extraction: {d.extraction_status or 'not_run'} (Conf: {conf_str})"
            )

    # 5. Discrepancies, Missing Evidence, Uncertain Fields & Actions
    write_section_title("5. Exceptions, Missing Evidence & Uncertain Extractions")
    write_wrapped(f"Confirmed Discrepancies ({len(report.confirmed_discrepancies)}):", color=navy)
    if not report.confirmed_discrepancies:
        write_wrapped("- None detected.", color=muted, indent=10)
    else:
        for f in report.confirmed_discrepancies:
            write_wrapped(
                f"- [{f.status.upper()}] {f.title}: {f.what_was_detected} "
                f"(Expected: {f.expected_value or 'N/A'} | Actual: {f.actual_value or 'N/A'})",
                indent=10,
            )

    write_wrapped(f"Missing Evidence ({len(report.missing_evidence)}):", color=navy)
    if not report.missing_evidence:
        write_wrapped("- None.", color=muted, indent=10)
    else:
        for m in report.missing_evidence:
            write_wrapped(f"- {m.title}: {m.missing_or_incomplete}", indent=10)

    write_wrapped(f"Uncertain Extraction Items ({len(report.uncertain_information)}):", color=navy)
    if not report.uncertain_information:
        write_wrapped("- None.", color=muted, indent=10)
    else:
        for u in report.uncertain_information:
            write_wrapped(
                f"- {u.field_label} ({u.document_name}, Page {u.source_page or '?'}): "
                f"Value '{u.extracted_value or 'Missing'}'",
                indent=10,
            )

    write_wrapped(f"Human-Corrected Fields ({len(report.human_corrected_fields)}):", color=navy)
    if not report.human_corrected_fields:
        write_wrapped("- None.", color=muted, indent=10)
    else:
        for hc in report.human_corrected_fields:
            write_wrapped(
                f"- {hc.field_label} ({hc.document_name}): '{hc.original_ai_value or 'Null'}' -> '{hc.corrected_value or 'Null'}'",
                indent=10,
            )

    # 6. Required Actions & Chronological Timeline
    write_section_title("6. Recommended Corrective Actions & Timeline")
    for act in report.required_corrective_actions[:6]:
        write_wrapped(f"- [{act.priority.upper()}] {act.title}: {act.reason}", indent=8)

    if report.timeline:
        write_wrapped("Recent Evidence & Audit Timeline:", color=navy)
        for ev in report.timeline[:12]:
            write_wrapped(
                f"- {ev.timestamp.strftime('%Y-%m-%d %H:%M UTC')} [{ev.source}] {ev.summary} ({ev.actor})",
                fontsize=8.5,
                color=muted,
                indent=8,
            )

    total_pages = len(pdf)
    for page_idx in range(total_pages):
        p = pdf[page_idx]
        p.draw_line(
            pymupdf.Point(margin, page_h - 32),
            pymupdf.Point(page_w - margin, page_h - 32),
            color=border,
            width=0.6,
        )
        p.insert_text(
            (margin, page_h - 20),
            f"PRAMAAN Evidence Readiness Dossier  |  Ref: {report.report_reference}",
            fontsize=7.5,
            color=muted,
        )
        p.insert_text(
            (page_w - margin - 52, page_h - 20),
            f"Page {page_idx + 1} of {total_pages}",
            fontsize=7.5,
            color=muted,
        )

    raw_pdf = pdf.tobytes()
    pdf.close()
    return raw_pdf
