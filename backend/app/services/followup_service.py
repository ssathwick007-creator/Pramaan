from datetime import date
from fastapi import HTTPException, status
from sqlalchemy import desc, select
from sqlalchemy.orm import Session, selectinload

from app.core.security import utc_now
from app.models import PaymentFollowUp, Transaction, TransactionActivity
from app.schemas.followup import (
    PaymentFollowUpCreateRequest,
    PaymentFollowUpListResponse,
    PaymentFollowUpPublic,
    PaymentFollowUpUpdateRequest,
)
from app.services.auth_service import SessionContext
from app.services.transaction_service import _get_business_transaction, _require_write_role


def _to_public(item: PaymentFollowUp, *, today: date | None = None) -> PaymentFollowUpPublic:
    ref_today = today or utc_now().date()
    is_overdue = False
    days_overdue = 0
    if item.status == "pending" and item.next_reminder_date is not None:
        if item.next_reminder_date < ref_today:
            is_overdue = True
            days_overdue = (ref_today - item.next_reminder_date).days
    txn = item.transaction
    return PaymentFollowUpPublic(
        id=item.id,
        transaction_id=item.transaction_id,
        transaction_code=txn.transaction_code if txn is not None else "",
        buyer_name=txn.buyer_name if txn is not None else "",
        contact_person=item.contact_person,
        channel=item.channel,  # type: ignore[arg-type]
        subject=item.subject,
        notes=item.notes,
        followup_date=item.followup_date,
        next_reminder_date=item.next_reminder_date,
        status=item.status,  # type: ignore[arg-type]
        is_overdue=is_overdue,
        days_overdue=days_overdue,
        created_by_name_snapshot=item.created_by_name_snapshot,
        completed_at=item.completed_at,
        created_at=item.created_at,
        updated_at=item.updated_at,
    )


def _summarize_list(items: list[PaymentFollowUp]) -> PaymentFollowUpListResponse:
    today = utc_now().date()
    projected = [_to_public(item, today=today) for item in items]
    pending_count = sum(1 for p in projected if p.status == "pending")
    overdue_count = sum(1 for p in projected if p.is_overdue)
    completed_count = sum(1 for p in projected if p.status == "completed")
    return PaymentFollowUpListResponse(
        items=projected,
        total=len(projected),
        pending_count=pending_count,
        overdue_count=overdue_count,
        completed_count=completed_count,
    )


def list_transaction_followups(
    db: Session,
    ctx: SessionContext,
    transaction_id: str,
) -> PaymentFollowUpListResponse:
    """List payment follow-up records for a single business-isolated transaction."""
    txn = _get_business_transaction(db, ctx.business.id, transaction_id)
    rows = list(
        db.scalars(
            select(PaymentFollowUp)
            .options(selectinload(PaymentFollowUp.transaction))
            .where(
                PaymentFollowUp.business_id == ctx.business.id,
                PaymentFollowUp.transaction_id == txn.id,
            )
            .order_by(desc(PaymentFollowUp.followup_date), desc(PaymentFollowUp.created_at))
        ).all()
    )
    return _summarize_list(rows)


def list_business_followups(
    db: Session,
    ctx: SessionContext,
    *,
    status_filter: str | None = None,
    limit: int = 50,
) -> PaymentFollowUpListResponse:
    """List workspace-wide payment follow-ups (pending/overdue first) for Dashboard and Notifications."""
    stmt = (
        select(PaymentFollowUp)
        .options(selectinload(PaymentFollowUp.transaction))
        .where(PaymentFollowUp.business_id == ctx.business.id)
    )
    if status_filter in {"pending", "completed", "cancelled"}:
        stmt = stmt.where(PaymentFollowUp.status == status_filter)
    rows = list(
        db.scalars(
            stmt.order_by(
                PaymentFollowUp.next_reminder_date.asc().nulls_last(),
                desc(PaymentFollowUp.created_at),
            ).limit(limit)
        ).all()
    )
    return _summarize_list(rows)


def create_transaction_followup(
    db: Session,
    ctx: SessionContext,
    transaction_id: str,
    payload: PaymentFollowUpCreateRequest,
) -> PaymentFollowUpPublic:
    """Create a payment follow-up activity on a non-archived transaction."""
    _require_write_role(ctx)
    txn = _get_business_transaction(db, ctx.business.id, transaction_id)
    if txn.status == "archived":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Archived transactions cannot accept new payment follow-ups.",
        )

    now = utc_now()
    followup = PaymentFollowUp(
        transaction_id=txn.id,
        business_id=ctx.business.id,
        created_by_user_id=ctx.user.id,
        created_by_name_snapshot=ctx.user.full_name,
        contact_person=payload.contact_person,
        channel=payload.channel,
        subject=payload.subject,
        notes=payload.notes,
        followup_date=payload.followup_date,
        next_reminder_date=payload.next_reminder_date,
        status=payload.status,
        completed_at=now if payload.status == "completed" else None,
    )
    db.add(followup)
    db.add(
        TransactionActivity(
            transaction_id=txn.id,
            business_id=ctx.business.id,
            actor_user_id=ctx.user.id,
            actor_name_snapshot=ctx.user.full_name,
            action="followup_logged",
            summary=f"Logged {payload.channel} payment follow-up: {payload.subject}",
            changes_json={
                "channel": payload.channel,
                "status": payload.status,
                "next_reminder_date": (
                    payload.next_reminder_date.isoformat()
                    if payload.next_reminder_date
                    else None
                ),
            },
        )
    )
    db.commit()
    loaded = db.scalar(
        select(PaymentFollowUp)
        .options(selectinload(PaymentFollowUp.transaction))
        .where(PaymentFollowUp.id == followup.id)
    )
    assert loaded is not None
    return _to_public(loaded)


def update_transaction_followup(
    db: Session,
    ctx: SessionContext,
    transaction_id: str,
    followup_id: str,
    payload: PaymentFollowUpUpdateRequest,
) -> PaymentFollowUpPublic:
    """Update status, reminder date, or notes of a payment follow-up."""
    _require_write_role(ctx)
    txn = _get_business_transaction(db, ctx.business.id, transaction_id)
    if txn.status == "archived":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Archived transactions are read-only.",
        )

    followup = db.scalar(
        select(PaymentFollowUp)
        .options(selectinload(PaymentFollowUp.transaction))
        .where(
            PaymentFollowUp.id == followup_id,
            PaymentFollowUp.transaction_id == txn.id,
            PaymentFollowUp.business_id == ctx.business.id,
        )
    )
    if followup is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Payment follow-up not found.",
        )

    updates = payload.model_dump(exclude_unset=True)
    next_followup_date = updates.get("followup_date", followup.followup_date)
    next_reminder_date = updates.get("next_reminder_date", followup.next_reminder_date)
    if next_reminder_date is not None and next_reminder_date < next_followup_date:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Next reminder date cannot be earlier than the follow-up date.",
        )

    prev_status = followup.status
    for field, value in updates.items():
        setattr(followup, field, value)

    if "status" in updates:
        if followup.status == "completed":
            followup.completed_at = utc_now()
        else:
            followup.completed_at = None

    if updates:
        summary_msg = (
            f"Marked follow-up '{followup.subject}' as {followup.status}."
            if prev_status != followup.status
            else f"Updated payment follow-up: {followup.subject}"
        )
        db.add(
            TransactionActivity(
                transaction_id=txn.id,
                business_id=ctx.business.id,
                actor_user_id=ctx.user.id,
                actor_name_snapshot=ctx.user.full_name,
                action="followup_updated",
                summary=summary_msg,
                changes_json={"status": {"from": prev_status, "to": followup.status}},
            )
        )

    db.commit()
    db.refresh(followup)
    return _to_public(followup)


def delete_transaction_followup(
    db: Session,
    ctx: SessionContext,
    transaction_id: str,
    followup_id: str,
) -> None:
    """Remove a payment follow-up entry and log the action."""
    _require_write_role(ctx)
    txn = _get_business_transaction(db, ctx.business.id, transaction_id)
    if txn.status == "archived":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Archived transactions are read-only.",
        )

    followup = db.scalar(
        select(PaymentFollowUp).where(
            PaymentFollowUp.id == followup_id,
            PaymentFollowUp.transaction_id == txn.id,
            PaymentFollowUp.business_id == ctx.business.id,
        )
    )
    if followup is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Payment follow-up not found.",
        )

    subject = followup.subject
    db.delete(followup)
    db.add(
        TransactionActivity(
            transaction_id=txn.id,
            business_id=ctx.business.id,
            actor_user_id=ctx.user.id,
            actor_name_snapshot=ctx.user.full_name,
            action="followup_deleted",
            summary=f"Removed payment follow-up: {subject}",
        )
    )
    db.commit()
