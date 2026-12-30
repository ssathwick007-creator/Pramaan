from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
import math
import secrets
from typing import Any, Literal

from fastapi import HTTPException, status
from sqlalchemy import asc, desc, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.core.security import ensure_utc, utc_now
from app.models import (
    Document,
    DocumentExtractionRun,
    PaymentFollowUp,
    Transaction,
    TransactionActivity,
    User,
    VerificationRun,
)
from app.schemas.transaction import (
    CurrencyValueTotal,
    DocumentProcessingBreakdown,
    SortOrder,
    TransactionActivityPublic,
    TransactionAnalyticsPoint,
    TransactionCreateRequest,
    TransactionDashboardAnalyticsResponse,
    TransactionDetailResponse,
    TransactionListResponse,
    TransactionSortBy,
    TransactionStatusCounts,
    TransactionSummary,
    TransactionUpdateRequest,
)
from app.services.auth_service import SessionContext

WRITE_ROLES = {"owner", "admin"}


def _require_write_role(ctx: SessionContext) -> None:
    if ctx.membership.role not in WRITE_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only business owners or admins can create, edit, or archive transactions.",
        )


def _format_decimal(value: Decimal) -> str:
    return f"{Decimal(value):.2f}"


def _serialize_diff_value(val: Any) -> Any:
    if isinstance(val, Decimal):
        return f"{val:.2f}"
    if isinstance(val, (date, datetime)):
        return val.isoformat()
    return val


def _generate_transaction_code(db: Session, business_id: str) -> str:
    year = utc_now().year
    prefix = f"TXN-{year}-"
    existing_codes = db.scalars(
        select(Transaction.transaction_code).where(
            Transaction.business_id == business_id,
            Transaction.transaction_code.like(f"{prefix}%"),
        )
    ).all()

    max_seq = 0
    for code in existing_codes:
        suffix = code[len(prefix) :]
        if suffix.isdigit():
            max_seq = max(max_seq, int(suffix))

    return f"{prefix}{max_seq + 1:04d}"


def _to_summary(
    txn: Transaction,
    *,
    evidence_docs_present: int = 0,
    verification_status: str | None = None,
) -> TransactionSummary:
    return TransactionSummary(
        id=txn.id,
        transaction_code=txn.transaction_code,
        title=txn.title,
        buyer_name=txn.buyer_name,
        po_number=txn.po_number,
        invoice_number=txn.invoice_number,
        invoice_date=txn.invoice_date,
        claimed_amount=_format_decimal(txn.claimed_amount),
        currency=txn.currency,
        payment_due_date=txn.payment_due_date,
        status=txn.status,  # type: ignore[arg-type]
        evidence_docs_present=evidence_docs_present,
        verification_status=verification_status,
        created_at=txn.created_at,
        updated_at=txn.updated_at,
    )


def _to_detail(txn: Transaction, ctx: SessionContext, created_by_name: str | None) -> TransactionDetailResponse:
    summary = _to_summary(txn)
    activities = [
        TransactionActivityPublic(
            id=act.id,
            action=act.action,
            summary=act.summary,
            actor_name_snapshot=act.actor_name_snapshot,
            changes_json=act.changes_json,
            created_at=act.created_at,
        )
        for act in txn.activities
    ]
    return TransactionDetailResponse(
        **summary.model_dump(),
        buyer_gstin=txn.buyer_gstin,
        buyer_contact=txn.buyer_contact,
        po_date=txn.po_date,
        payment_terms=txn.payment_terms,
        notes=txn.notes,
        supplier_name=ctx.business.business_name,
        supplier_gstin=ctx.business.gstin,
        created_by_name=created_by_name,
        archived_at=txn.archived_at,
        activities=activities,
    )


def _get_business_transaction(
    db: Session,
    business_id: str,
    transaction_id: str,
) -> Transaction:
    txn = db.scalar(
        select(Transaction)
        .options(selectinload(Transaction.activities), selectinload(Transaction.created_by))
        .where(Transaction.id == transaction_id, Transaction.business_id == business_id)
    )
    if txn is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Transaction not found.",
        )
    return txn


def create_transaction(
    db: Session,
    ctx: SessionContext,
    payload: TransactionCreateRequest,
) -> TransactionDetailResponse:
    """Create a transaction and initial activity event in one atomic database transaction."""
    _require_write_role(ctx)

    business_id = ctx.business.id
    code = payload.transaction_code or _generate_transaction_code(db, business_id)

    duplicate_code = db.scalar(
        select(Transaction.id).where(
            Transaction.business_id == business_id,
            Transaction.transaction_code == code,
        )
    )
    if duplicate_code is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Transaction ID '{code}' already exists in your business workspace.",
        )

    duplicate_invoice = db.scalar(
        select(Transaction.id).where(
            Transaction.business_id == business_id,
            func.lower(Transaction.invoice_number) == payload.invoice_number.lower(),
        )
    )
    if duplicate_invoice is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"A transaction for invoice '{payload.invoice_number}' already exists in your business workspace.",
        )

    for attempt in range(2):
        try:
            txn = Transaction(
                business_id=business_id,
                transaction_code=code,
                title=payload.title,
                buyer_name=payload.buyer_name,
                buyer_gstin=payload.buyer_gstin,
                buyer_contact=payload.buyer_contact,
                po_number=payload.po_number,
                po_date=payload.po_date,
                invoice_number=payload.invoice_number,
                invoice_date=payload.invoice_date,
                claimed_amount=payload.claimed_amount,
                currency=payload.currency,
                payment_due_date=payload.payment_due_date,
                payment_terms=payload.payment_terms,
                notes=payload.notes,
                status=payload.status,
                created_by_user_id=ctx.user.id,
                updated_by_user_id=ctx.user.id,
            )
            db.add(txn)
            db.flush()

            activity = TransactionActivity(
                transaction_id=txn.id,
                business_id=business_id,
                actor_user_id=ctx.user.id,
                actor_name_snapshot=ctx.user.full_name,
                action="created",
                summary=f"Created {payload.status} payment claim {code} for {payload.buyer_name}.",
                changes_json={
                    "status": {"from": None, "to": payload.status},
                    "claimed_amount": {"from": None, "to": _format_decimal(payload.claimed_amount)},
                    "invoice_number": {"from": None, "to": payload.invoice_number},
                },
            )
            db.add(activity)
            db.commit()
            loaded = _get_business_transaction(db, business_id, txn.id)
            return _to_detail(loaded, ctx, ctx.user.full_name)
        except IntegrityError as exc:
            db.rollback()
            if payload.transaction_code is None and attempt == 0:
                code = f"TXN-{utc_now().year}-{secrets.token_hex(3).upper()}"
                continue
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Duplicate transaction or invoice identifier in your business workspace.",
            ) from exc
        except Exception:
            db.rollback()
            raise

    raise HTTPException(
        status_code=status.HTTP_409_CONFLICT,
        detail="Unable to allocate a unique transaction identifier. Please try again.",
    )


def list_transactions(
    db: Session,
    ctx: SessionContext,
    *,
    page: int = 1,
    page_size: int = 20,
    search: str | None = None,
    status_filter: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    sort_by: TransactionSortBy = "created_at",
    sort_order: SortOrder = "desc",
) -> TransactionListResponse:
    """List transactions strictly scoped to the authenticated business with search, filters, and pagination."""
    business_id = ctx.business.id
    base_filter = [Transaction.business_id == business_id]

    if status_filter and status_filter != "all":
        base_filter.append(Transaction.status == status_filter)

    if search and search.strip():
        term = f"%{search.strip()}%"
        base_filter.append(
            or_(
                Transaction.transaction_code.ilike(term),
                Transaction.title.ilike(term),
                Transaction.buyer_name.ilike(term),
                Transaction.po_number.ilike(term),
                Transaction.invoice_number.ilike(term),
            )
        )

    if date_from is not None:
        base_filter.append(Transaction.invoice_date >= date_from)
    if date_to is not None:
        base_filter.append(Transaction.invoice_date <= date_to)

    sort_column_map = {
        "created_at": Transaction.created_at,
        "updated_at": Transaction.updated_at,
        "claimed_amount": Transaction.claimed_amount,
        "payment_due_date": Transaction.payment_due_date,
        "invoice_date": Transaction.invoice_date,
    }
    sort_col = sort_column_map[sort_by]
    order_clause = asc(sort_col) if sort_order == "asc" else desc(sort_col)

    total = db.scalar(select(func.count(Transaction.id)).where(*base_filter)) or 0
    total_pages = max(1, math.ceil(total / page_size)) if total > 0 else 1

    rows = list(
        db.scalars(
            select(Transaction)
            .where(*base_filter)
            .order_by(order_clause, desc(Transaction.created_at))
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).all()
    )

    page_txn_ids = [r.id for r in rows]
    doc_cats_by_txn: dict[str, set[str]] = {}
    ver_by_txn: dict[str, str] = {}
    if page_txn_ids:
        core_cats = {"purchase_order", "tax_invoice", "delivery_challan", "goods_receipt_note"}
        doc_cat_rows = db.execute(
            select(Document.transaction_id, Document.category)
            .where(
                Document.business_id == business_id,
                Document.transaction_id.in_(page_txn_ids),
                Document.deleted_at.is_(None),
                Document.category.in_(list(core_cats)),
            )
            .distinct()
        ).all()
        for tid, cat in doc_cat_rows:
            doc_cats_by_txn.setdefault(str(tid), set()).add(str(cat))

        ver_rows = db.execute(
            select(VerificationRun.transaction_id, VerificationRun.overall_status)
            .where(
                VerificationRun.business_id == business_id,
                VerificationRun.transaction_id.in_(page_txn_ids),
            )
            .order_by(VerificationRun.created_at.desc())
        ).all()
        for tid, v_st in ver_rows:
            if str(tid) not in ver_by_txn:
                ver_by_txn[str(tid)] = str(v_st)

    grouped_counts = db.execute(
        select(Transaction.status, func.count(Transaction.id))
        .where(Transaction.business_id == business_id)
        .group_by(Transaction.status)
    ).all()
    counts_map = {row_status: count for row_status, count in grouped_counts}
    draft_count = int(counts_map.get("draft", 0))
    active_count = int(counts_map.get("active", 0))
    archived_count = int(counts_map.get("archived", 0))

    return TransactionListResponse(
        items=[
            _to_summary(
                row,
                evidence_docs_present=len(doc_cats_by_txn.get(row.id, set())),
                verification_status=ver_by_txn.get(row.id),
            )
            for row in rows
        ],
        total=int(total),
        page=page,
        page_size=page_size,
        total_pages=total_pages,
        status_counts=TransactionStatusCounts(
            all=draft_count + active_count + archived_count,
            draft=draft_count,
            active=active_count,
            archived=archived_count,
        ),
    )


def get_transaction_detail(
    db: Session,
    ctx: SessionContext,
    transaction_id: str,
) -> TransactionDetailResponse:
    """Retrieve a single transaction strictly scoped to the authenticated business."""
    txn = _get_business_transaction(db, ctx.business.id, transaction_id)
    creator_name = txn.created_by.full_name if txn.created_by is not None else None
    return _to_detail(txn, ctx, creator_name)


def update_transaction(
    db: Session,
    ctx: SessionContext,
    transaction_id: str,
    payload: TransactionUpdateRequest,
) -> TransactionDetailResponse:
    """Update transaction fields and record field-level audit history atomically."""
    _require_write_role(ctx)
    txn = _get_business_transaction(db, ctx.business.id, transaction_id)

    if txn.status == "archived":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Archived transactions cannot be edited.",
        )

    provided = payload.model_fields_set
    if not provided:
        creator_name = txn.created_by.full_name if txn.created_by is not None else None
        return _to_detail(txn, ctx, creator_name)

    effective_po_date = payload.po_date if "po_date" in provided else txn.po_date
    effective_invoice_date = (
        payload.invoice_date
        if "invoice_date" in provided and payload.invoice_date is not None
        else txn.invoice_date
    )
    effective_due_date = (
        payload.payment_due_date if "payment_due_date" in provided else txn.payment_due_date
    )

    if effective_po_date is not None and effective_invoice_date < effective_po_date:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Invoice date cannot be earlier than the Purchase Order date.",
        )
    if effective_due_date is not None and effective_due_date < effective_invoice_date:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Payment due date cannot be earlier than the invoice date.",
        )

    if "invoice_number" in provided and payload.invoice_number is not None:
        duplicate_invoice = db.scalar(
            select(Transaction.id).where(
                Transaction.business_id == ctx.business.id,
                func.lower(Transaction.invoice_number) == payload.invoice_number.lower(),
                Transaction.id != txn.id,
            )
        )
        if duplicate_invoice is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"A transaction for invoice '{payload.invoice_number}' already exists in your business workspace.",
            )

    updatable_fields = [
        "title",
        "po_number",
        "po_date",
        "invoice_number",
        "invoice_date",
        "buyer_name",
        "buyer_gstin",
        "buyer_contact",
        "claimed_amount",
        "currency",
        "payment_due_date",
        "payment_terms",
        "notes",
        "status",
    ]
    non_nullable_fields = {
        "title",
        "po_number",
        "invoice_number",
        "invoice_date",
        "buyer_name",
        "claimed_amount",
        "currency",
        "status",
    }

    changes: dict[str, dict[str, Any]] = {}
    for field in updatable_fields:
        if field not in provided:
            continue
        new_val = getattr(payload, field)
        if field in non_nullable_fields and new_val is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=f"Field '{field}' cannot be null.",
            )
        old_val = getattr(txn, field)
        if old_val != new_val:
            changes[field] = {
                "from": _serialize_diff_value(old_val),
                "to": _serialize_diff_value(new_val),
            }
            setattr(txn, field, new_val)

    if changes:
        txn.updated_by_user_id = ctx.user.id
        action = "status_changed" if list(changes.keys()) == ["status"] else "updated"
        summary = (
            f"Changed status from {changes['status']['from']} to {changes['status']['to']}."
            if action == "status_changed"
            else f"Updated {', '.join(changes.keys())}."
        )
        db.add(
            TransactionActivity(
                transaction_id=txn.id,
                business_id=ctx.business.id,
                actor_user_id=ctx.user.id,
                actor_name_snapshot=ctx.user.full_name,
                action=action,
                summary=summary,
                changes_json=changes,
            )
        )
        try:
            db.commit()
        except IntegrityError as exc:
            db.rollback()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Duplicate invoice identifier in your business workspace.",
            ) from exc

    loaded = _get_business_transaction(db, ctx.business.id, txn.id)
    creator_name = loaded.created_by.full_name if loaded.created_by is not None else None
    return _to_detail(loaded, ctx, creator_name)


def archive_transaction(
    db: Session,
    ctx: SessionContext,
    transaction_id: str,
) -> TransactionDetailResponse:
    """Soft-archive a transaction so future evidence references are preserved."""
    _require_write_role(ctx)
    txn = _get_business_transaction(db, ctx.business.id, transaction_id)

    if txn.status == "archived":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Transaction is already archived.",
        )

    previous_status = txn.status
    txn.status = "archived"
    txn.archived_at = utc_now()
    txn.updated_by_user_id = ctx.user.id

    db.add(
        TransactionActivity(
            transaction_id=txn.id,
            business_id=ctx.business.id,
            actor_user_id=ctx.user.id,
            actor_name_snapshot=ctx.user.full_name,
            action="archived",
            summary=f"Archived transaction {txn.transaction_code}.",
            changes_json={"status": {"from": previous_status, "to": "archived"}},
        )
    )
    db.commit()

    loaded = _get_business_transaction(db, ctx.business.id, txn.id)
    creator_name = loaded.created_by.full_name if loaded.created_by is not None else None
    return _to_detail(loaded, ctx, creator_name)


def _shift_month(year: int, month: int, delta_months: int) -> tuple[int, int]:
    idx = (year * 12 + (month - 1)) + delta_months
    return idx // 12, (idx % 12) + 1


def get_transaction_dashboard_analytics(
    db: Session,
    ctx: SessionContext,
    *,
    range_key: Literal["7d", "30d", "90d", "12m"] = "30d",
) -> TransactionDashboardAnalyticsResponse:
    """Compute real business-scoped dashboard transaction time series, verification totals, and document processing breakdown."""
    business_id = ctx.business.id
    now = utc_now()
    today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)

    buckets: list[tuple[str, str, datetime, datetime]] = []
    if range_key == "7d":
        window_start = today_start - timedelta(days=6)
        for i in range(7):
            b_start = window_start + timedelta(days=i)
            b_end = b_start + timedelta(days=1)
            buckets.append((b_start.strftime("%Y-%m-%d"), b_start.strftime("%b %d"), b_start, b_end))
    elif range_key == "30d":
        window_start = today_start - timedelta(days=29)
        for i in range(30):
            b_start = window_start + timedelta(days=i)
            b_end = b_start + timedelta(days=1)
            buckets.append((b_start.strftime("%Y-%m-%d"), b_start.strftime("%b %d"), b_start, b_end))
    elif range_key == "90d":
        window_start = today_start - timedelta(days=90)
        for i in range(13):
            b_start = window_start + timedelta(days=i * 7)
            b_end = min(today_start + timedelta(days=1), b_start + timedelta(days=7))
            buckets.append((b_start.strftime("%Y-%m-%d"), b_start.strftime("%b %d"), b_start, b_end))
    else:
        cur_y, cur_m = now.year, now.month
        start_y, start_m = _shift_month(cur_y, cur_m, -11)
        for i in range(12):
            m_y, m_m = _shift_month(start_y, start_m, i)
            n_y, n_m = _shift_month(m_y, m_m, 1)
            b_start = datetime(m_y, m_m, 1, tzinfo=timezone.utc)
            b_end = datetime(n_y, n_m, 1, tzinfo=timezone.utc)
            buckets.append((b_start.strftime("%Y-%m"), b_start.strftime("%b %y"), b_start, b_end))

    all_txns = list(
        db.scalars(
            select(Transaction)
            .where(Transaction.business_id == business_id)
            .order_by(desc(Transaction.updated_at), desc(Transaction.created_at))
        ).all()
    )

    draft_claims = sum(1 for t in all_txns if t.status == "draft")
    active_claims = sum(1 for t in all_txns if t.status == "active")
    archived_claims = sum(1 for t in all_txns if t.status == "archived")
    total_claims = len(all_txns)

    # Latest verification status per transaction in one query
    ver_rows = db.execute(
        select(VerificationRun.transaction_id, VerificationRun.overall_status)
        .where(VerificationRun.business_id == business_id)
        .order_by(VerificationRun.created_at.desc())
    ).all()
    latest_ver_by_txn: dict[str, str] = {}
    for tid, v_status in ver_rows:
        if str(tid) not in latest_ver_by_txn:
            latest_ver_by_txn[str(tid)] = str(v_status)

    verified_claims = 0
    pending_claims = 0
    attention_claims = 0
    incomplete_claims = 0
    for t in all_txns:
        if t.status == "archived":
            continue
        v_stat = latest_ver_by_txn.get(t.id)
        if v_stat == "verified":
            verified_claims += 1
        elif v_stat in {"attention_required", "mismatch_detected"}:
            attention_claims += 1
        elif v_stat in {"incomplete", "incomplete_evidence"}:
            incomplete_claims += 1
            attention_claims += 1
        else:
            pending_claims += 1
            incomplete_claims += 1

    # Active document processing, core completeness, & review breakdown in batched queries
    doc_rows = db.execute(
        select(
            Document.id,
            Document.transaction_id,
            Document.current_version_number,
            Document.category,
        ).where(
            Document.business_id == business_id,
            Document.deleted_at.is_(None),
        )
    ).all()
    doc_version_map = {str(did): int(ver) for did, _tid, ver, _cat in doc_rows}
    doc_count_by_txn: dict[str, int] = {}
    core_cats_by_txn: dict[str, set[str]] = {}
    _core_cats = {"purchase_order", "tax_invoice", "delivery_challan", "goods_receipt_note"}
    for _did, tid, _ver, cat in doc_rows:
        s_tid = str(tid)
        doc_count_by_txn[s_tid] = doc_count_by_txn.get(s_tid, 0) + 1
        if str(cat) in _core_cats:
            core_cats_by_txn.setdefault(s_tid, set()).add(str(cat))
    latest_run_by_doc: dict[str, tuple[str, str]] = {}
    if doc_version_map:
        run_rows = db.execute(
            select(
                DocumentExtractionRun.document_id,
                DocumentExtractionRun.version_number,
                DocumentExtractionRun.processing_status,
                DocumentExtractionRun.review_status,
            )
            .where(
                DocumentExtractionRun.business_id == business_id,
                DocumentExtractionRun.document_id.in_(list(doc_version_map.keys())),
            )
            .order_by(DocumentExtractionRun.created_at.desc())
        ).all()
        for did, ver, proc_st, rev_st in run_rows:
            s_did = str(did)
            if s_did not in latest_run_by_doc and doc_version_map.get(s_did) == int(ver):
                latest_run_by_doc[s_did] = (str(proc_st), str(rev_st))

    extracted = 0
    needs_review = 0
    processing = 0
    failed = 0
    not_extracted = 0
    for did in doc_version_map:
        pair = latest_run_by_doc.get(did)
        if pair is None:
            not_extracted += 1
        else:
            proc_st, rev_st = pair
            if proc_st in {"pending", "processing"}:
                processing += 1
            elif proc_st == "failed":
                failed += 1
            elif rev_st in {"needs_review", "rejected"}:
                needs_review += 1
                extracted += 1
            else:
                extracted += 1

    # Activity time series aggregated strictly by Transaction.created_at
    activity_series: list[TransactionAnalyticsPoint] = []
    for b_key, label, b_start, b_end in buckets:
        bucket_txns = [
            t for t in all_txns if b_start <= ensure_utc(t.created_at) < b_end
        ]
        amt_total = sum((Decimal(t.claimed_amount) for t in bucket_txns), Decimal("0.00"))
        activity_series.append(
            TransactionAnalyticsPoint(
                bucket_key=b_key,
                label=label,
                count=len(bucket_txns),
                claimed_amount_total=_format_decimal(amt_total),
            )
        )

    # Real per-currency claimed values, due-date exposure, core completeness %, and follow-up counts
    today_date = now.date()
    non_archived = [t for t in all_txns if t.status != "archived"]
    currency_sums: dict[str, tuple[Decimal, int]] = {}
    overdue_sums: dict[str, tuple[Decimal, int]] = {}
    for t in non_archived:
        amt = Decimal(t.claimed_amount)
        cur_sum, cur_cnt = currency_sums.get(t.currency, (Decimal("0.00"), 0))
        currency_sums[t.currency] = (cur_sum + amt, cur_cnt + 1)
        if t.status == "active" and t.payment_due_date is not None and t.payment_due_date < today_date:
            od_sum, od_cnt = overdue_sums.get(t.currency, (Decimal("0.00"), 0))
            overdue_sums[t.currency] = (od_sum + amt, od_cnt + 1)

    claimed_value_by_currency = [
        CurrencyValueTotal(
            currency=cur,
            total_amount=_format_decimal(total_amt),
            transaction_count=cnt,
        )
        for cur, (total_amt, cnt) in sorted(currency_sums.items())
    ]
    overdue_claimed_amount_by_currency = [
        CurrencyValueTotal(
            currency=cur,
            total_amount=_format_decimal(total_amt),
            transaction_count=cnt,
        )
        for cur, (total_amt, cnt) in sorted(overdue_sums.items())
    ]

    if non_archived:
        completeness_ratio_sum = sum(
            len(core_cats_by_txn.get(t.id, set())) / 4.0 for t in non_archived
        )
        evidence_completeness_pct = round((completeness_ratio_sum / len(non_archived)) * 100)
    else:
        evidence_completeness_pct = 0

    fu_rows = db.execute(
        select(PaymentFollowUp.status, PaymentFollowUp.next_reminder_date).where(
            PaymentFollowUp.business_id == business_id,
            PaymentFollowUp.status == "pending",
        )
    ).all()
    pending_followups_count = len(fu_rows)
    overdue_followups_count = sum(
        1 for _st, rem_date in fu_rows if rem_date is not None and rem_date < today_date
    )

    return TransactionDashboardAnalyticsResponse(
        range_key=range_key,
        total_claims=total_claims,
        active_claims=active_claims,
        draft_claims=draft_claims,
        archived_claims=archived_claims,
        verified_claims=verified_claims,
        pending_claims=pending_claims,
        attention_claims=attention_claims,
        incomplete_claims=incomplete_claims,
        claimed_value_by_currency=claimed_value_by_currency,
        overdue_claimed_amount_by_currency=overdue_claimed_amount_by_currency,
        evidence_completeness_pct=evidence_completeness_pct,
        pending_followups_count=pending_followups_count,
        overdue_followups_count=overdue_followups_count,
        document_processing=DocumentProcessingBreakdown(
            total=len(doc_version_map),
            extracted=extracted,
            needs_review=needs_review,
            processing=processing,
            failed=failed,
            not_extracted=not_extracted,
        ),
        activity_series=activity_series,
        recent_transactions=[
            _to_summary(
                t,
                evidence_docs_present=doc_count_by_txn.get(t.id, 0),
                verification_status=latest_ver_by_txn.get(t.id),
            )
            for t in all_txns[:5]
        ],
    )
