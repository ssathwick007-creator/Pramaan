from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import desc, select
from sqlalchemy.orm import Session, selectinload

from app.core.security import ensure_utc
from app.models.document import Document, DocumentActivity
from app.models.extraction import ExtractionReviewEvent
from app.models.followup import PaymentFollowUp
from app.models.transaction import TransactionActivity
from app.models.verification import VerificationRun
from app.schemas.followup import TransactionTimelineEventPublic, TransactionTimelineResponse
from app.services.auth_service import SessionContext
from app.services.transaction_service import _get_business_transaction


def build_unified_timeline_events(
    db: Session,
    *,
    business_id: str,
    transaction_id: str,
    doc_ids: list[str] | None = None,
    limit: int = 80,
) -> list[TransactionTimelineEventPublic]:
    """Compile chronological timeline events from persisted transaction, document, verification, and follow-up records."""
    events: list[TransactionTimelineEventPublic] = []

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
        if act.action.startswith("followup_"):
            # Detailed follow-up records are merged directly below to avoid duplicate noise
            continue
        events.append(
            TransactionTimelineEventPublic(
                id=f"txn-{act.id}",
                timestamp=ensure_utc(act.created_at),
                category="transaction",
                event_type=act.action,
                actor=act.actor_name_snapshot,
                summary=act.summary,
                detail=None,
                status_label=act.action.replace("_", " ").title(),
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
            TransactionTimelineEventPublic(
                id=f"doc-{da.id}",
                timestamp=ensure_utc(da.created_at),
                category="document",
                event_type=da.action,
                actor=da.actor_name_snapshot,
                summary=da.summary,
                detail=None,
                status_label=da.action.replace("_", " ").title(),
            )
        )

    if doc_ids is None:
        doc_ids = list(
            db.scalars(
                select(Document.id).where(
                    Document.business_id == business_id,
                    Document.transaction_id == transaction_id,
                )
            ).all()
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
                TransactionTimelineEventPublic(
                    id=f"ext-{re_ev.id}",
                    timestamp=ensure_utc(re_ev.created_at),
                    category="document",
                    event_type=re_ev.action,
                    actor=re_ev.actor_name_snapshot,
                    summary=re_ev.summary,
                    detail=None,
                    status_label="Extraction / Review",
                )
            )

    vruns = db.scalars(
        select(VerificationRun)
        .options(selectinload(VerificationRun.findings))
        .where(
            VerificationRun.business_id == business_id,
            VerificationRun.transaction_id == transaction_id,
        )
        .order_by(desc(VerificationRun.created_at))
        .limit(20)
    ).all()
    for vr in vruns:
        open_titles = [f.title for f in vr.findings if f.status in {"fail", "warning"}][:3]
        detail_text = (
            "Flagged: " + "; ".join(open_titles)
            if open_titles
            else "All checked rules passed without discrepancy."
        )
        events.append(
            TransactionTimelineEventPublic(
                id=f"ver-{vr.id}",
                timestamp=ensure_utc(vr.completed_at or vr.created_at),
                category="verification",
                event_type="verification_run",
                actor="Deterministic Verification Engine",
                summary=(
                    f"Verification finished ({vr.overall_status.replace('_', ' ')}): "
                    f"{vr.passed_count} passed, {vr.failed_count} failed, "
                    f"{vr.warning_count} warnings, {vr.missing_count} missing."
                ),
                detail=detail_text,
                status_label=vr.overall_status.replace("_", " ").title(),
            )
        )

    followups = db.scalars(
        select(PaymentFollowUp)
        .where(
            PaymentFollowUp.business_id == business_id,
            PaymentFollowUp.transaction_id == transaction_id,
        )
        .order_by(desc(PaymentFollowUp.created_at))
        .limit(30)
    ).all()
    today = datetime.now(timezone.utc).date()
    for fu in followups:
        is_overdue = (
            fu.status == "pending"
            and fu.next_reminder_date is not None
            and fu.next_reminder_date < today
        )
        reminder_note = (
            f"Reminder due {fu.next_reminder_date.isoformat()}"
            if fu.next_reminder_date
            else None
        )
        detail_parts = [p for p in (fu.contact_person, reminder_note, fu.notes) if p]
        events.append(
            TransactionTimelineEventPublic(
                id=f"fu-{fu.id}",
                timestamp=ensure_utc(fu.completed_at or fu.created_at),
                category="followup",
                event_type=f"followup_{fu.status}",
                actor=fu.created_by_name_snapshot,
                summary=f"[{fu.channel.title()}] {fu.subject}",
                detail=" · ".join(detail_parts)[:240] if detail_parts else None,
                status_label="Overdue" if is_overdue else fu.status.title(),
            )
        )

    events.sort(key=lambda e: e.timestamp, reverse=True)
    return events[:limit]


def get_transaction_timeline(
    db: Session,
    ctx: SessionContext,
    transaction_id: str,
) -> TransactionTimelineResponse:
    """Return unified chronological timeline for an authorized business transaction."""
    txn = _get_business_transaction(db, ctx.business.id, transaction_id)
    events = build_unified_timeline_events(
        db,
        business_id=ctx.business.id,
        transaction_id=txn.id,
    )
    return TransactionTimelineResponse(
        transaction_id=txn.id,
        transaction_code=txn.transaction_code,
        events=events,
        total_events=len(events),
    )
