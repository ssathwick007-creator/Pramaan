from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path
from typing import Literal

from fastapi import HTTPException, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.metrics import runtime_metrics
from app.core.security import ensure_utc, utc_now
from app.db.session import check_db_connection, engine
from app.models import (
    AdminAuditLog,
    AgentConversation,
    Business,
    BusinessMembership,
    Document,
    DocumentExtractionRun,
    ReadinessAssessment,
    Transaction,
    User,
    UserSession,
    VerificationRun,
)
from app.schemas.admin import (
    AdminActivityItem,
    AdminAiHealth,
    AdminAuditLogItem,
    AdminAuditLogListResponse,
    AdminBusinessDetailResponse,
    AdminBusinessItem,
    AdminBusinessListResponse,
    AdminDistributionSegment,
    AdminDocProcessingPoint,
    AdminGrowthSeriesPoint,
    AdminOverviewResponse,
    AdminPeriodDeltas,
    AdminPlatformDistributions,
    AdminSystemHealthResponse,
    AdminSystemPerformancePoint,
    AdminUserDetailResponse,
    AdminUserItem,
    AdminUserListResponse,
)
from app.services.auth_service import AdminSessionContext

OverviewRangeKey = Literal["7d", "30d", "90d", "12m"]


def _build_ai_health(db: Session) -> AdminAiHealth:
    settings = get_settings()
    row = db.execute(
        select(
            func.count(DocumentExtractionRun.id),
            func.count(DocumentExtractionRun.id).filter(
                DocumentExtractionRun.processing_status == "completed"
            ),
            func.count(DocumentExtractionRun.id).filter(
                DocumentExtractionRun.processing_status == "failed"
            ),
        )
    ).one()
    total_runs = int(row[0] or 0)
    completed_runs = int(row[1] or 0)
    failed_runs = int(row[2] or 0)
    conversations = int(db.scalar(select(func.count(AgentConversation.id))) or 0)

    configured = settings.has_gemini_api_key
    if not configured:
        status_label: Literal["healthy", "degraded", "unconfigured"] = "unconfigured"
    elif failed_runs > 0 and completed_runs == 0:
        status_label = "degraded"
    elif total_runs > 0 and failed_runs > completed_runs:
        status_label = "degraded"
    else:
        status_label = "healthy"

    return AdminAiHealth(
        configured=configured,
        provider="Google Gemini API",
        model=settings.gemini_model,
        total_extraction_runs=total_runs,
        completed_extractions=completed_runs,
        failed_extractions=failed_runs,
        agent_conversations=conversations,
        status_label=status_label,
    )


def _collect_recent_platform_activity(
    db: Session,
    *,
    category_filter: str | None = None,
    limit: int = 25,
    offset: int = 0,
) -> tuple[list[AdminActivityItem], int]:
    """Gather recent platform events newest first with category filtering & pagination."""
    per_source_limit = min(80, max(20, limit + offset))
    events: list[AdminActivityItem] = []

    biz_rows = db.execute(select(Business.id, Business.business_name)).all()
    biz_name_map = {str(bid): str(bname) for bid, bname in biz_rows}
    mem_rows = db.execute(
        select(BusinessMembership.user_id, BusinessMembership.business_id).order_by(
            BusinessMembership.created_at.asc()
        )
    ).all()
    user_biz_map: dict[str, str] = {}
    for uid, bid in mem_rows:
        if str(uid) not in user_biz_map and str(bid) in biz_name_map:
            user_biz_map[str(uid)] = biz_name_map[str(bid)]

    if not category_filter or category_filter == "user":
        recent_users = db.scalars(
            select(User).order_by(User.created_at.desc()).limit(per_source_limit)
        ).all()
        for usr in recent_users:
            events.append(
                AdminActivityItem(
                    id=f"usr-{usr.id}",
                    category="user",
                    title=f"Account registered: {usr.full_name}",
                    subtitle=usr.email,
                    workspace_name=user_biz_map.get(usr.id, "Platform"),
                    actor=usr.platform_role.replace("_", " ").title(),
                    status=usr.status,
                    created_at=ensure_utc(usr.created_at),
                )
            )

    if not category_filter or category_filter == "business":
        recent_businesses = db.scalars(
            select(Business).order_by(Business.created_at.desc()).limit(per_source_limit)
        ).all()
        for biz in recent_businesses:
            events.append(
                AdminActivityItem(
                    id=f"biz-{biz.id}",
                    category="business",
                    title=f"Workspace registered: {biz.business_name}",
                    subtitle=biz.industry or "MSME Supplier Workspace",
                    workspace_name=biz.business_name,
                    actor=biz.business_name,
                    status=biz.status,
                    created_at=ensure_utc(biz.created_at),
                )
            )

    if not category_filter or category_filter == "transaction":
        recent_txns = db.scalars(
            select(Transaction).order_by(Transaction.created_at.desc()).limit(per_source_limit)
        ).all()
        for txn in recent_txns:
            events.append(
                AdminActivityItem(
                    id=f"txn-{txn.id}",
                    category="transaction",
                    title=f"Claim created: {txn.transaction_code}",
                    subtitle=f"{txn.buyer_name} · {txn.currency} {txn.claimed_amount}",
                    workspace_name=biz_name_map.get(txn.business_id),
                    actor=txn.buyer_name,
                    status=txn.status,
                    created_at=ensure_utc(txn.created_at),
                )
            )

    if not category_filter or category_filter == "document":
        recent_docs = db.scalars(
            select(Document)
            .where(Document.deleted_at.is_(None))
            .order_by(Document.created_at.desc())
            .limit(per_source_limit)
        ).all()
        for doc in recent_docs:
            events.append(
                AdminActivityItem(
                    id=f"doc-{doc.id}",
                    category="document",
                    title=f"Document uploaded: {doc.title}",
                    subtitle=f"{doc.category.replace('_', ' ').title()} · {doc.original_filename}",
                    workspace_name=biz_name_map.get(doc.business_id),
                    actor=doc.category.replace("_", " ").title(),
                    status=doc.document_status,
                    created_at=ensure_utc(doc.created_at),
                )
            )

    if not category_filter or category_filter == "extraction":
        recent_runs = db.scalars(
            select(DocumentExtractionRun)
            .where(DocumentExtractionRun.processing_status.in_(["completed", "failed"]))
            .order_by(DocumentExtractionRun.created_at.desc())
            .limit(per_source_limit)
        ).all()
        for erun in recent_runs:
            cat_label = erun.document_category.replace("_", " ").title()
            is_ok = erun.processing_status == "completed"
            events.append(
                AdminActivityItem(
                    id=f"ext-{erun.id}",
                    category="extraction",
                    title=f"Document extraction {'completed' if is_ok else 'failed'} ({cat_label})",
                    subtitle=erun.error_message
                    or f"Version v{erun.version_number} · Review: {erun.review_status}",
                    workspace_name=biz_name_map.get(erun.business_id),
                    actor=cat_label,
                    status=erun.processing_status,
                    created_at=ensure_utc(erun.created_at),
                )
            )

    if not category_filter or category_filter == "verification":
        recent_verifications = db.scalars(
            select(VerificationRun).order_by(VerificationRun.created_at.desc()).limit(per_source_limit)
        ).all()
        for vrun in recent_verifications:
            events.append(
                AdminActivityItem(
                    id=f"ver-{vrun.id}",
                    category="verification",
                    title=f"Verification completed ({vrun.overall_status.replace('_', ' ')})",
                    subtitle=(
                        f"{vrun.passed_count} passed · {vrun.warning_count} warnings · "
                        f"{vrun.failed_count} failed"
                    ),
                    workspace_name=biz_name_map.get(vrun.business_id),
                    actor="Verification Engine",
                    status=vrun.overall_status,
                    created_at=ensure_utc(vrun.created_at),
                )
            )

    if not category_filter or category_filter == "admin":
        recent_admin_logs = db.scalars(
            select(AdminAuditLog).order_by(AdminAuditLog.created_at.desc()).limit(per_source_limit)
        ).all()
        for log in recent_admin_logs:
            events.append(
                AdminActivityItem(
                    id=f"adm-{log.id}",
                    category="admin",
                    title=log.summary,
                    subtitle=f"Action: {log.action}",
                    workspace_name=biz_name_map.get(log.target_id or "", "Platform"),
                    actor=log.admin_email_snapshot,
                    status="logged",
                    created_at=ensure_utc(log.created_at),
                )
            )

    events.sort(key=lambda item: item.created_at, reverse=True)
    total = len(events)
    return events[offset : offset + limit], total


def _pct_delta(current: int, previous: int) -> float | None:
    """Compute honest period-over-period % change; returns None when baseline is empty."""
    if previous <= 0:
        return None
    return round(((current - previous) / previous) * 100.0, 1)


def _month_shift(year: int, month: int, delta_months: int) -> tuple[int, int]:
    idx = (year * 12 + (month - 1)) + delta_months
    return idx // 12, (idx % 12) + 1


def _build_growth_and_deltas(
    db: Session,
    range_key: OverviewRangeKey,
) -> tuple[list[AdminGrowthSeriesPoint], AdminPeriodDeltas]:
    now = utc_now()
    today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)

    buckets: list[tuple[str, str, datetime, datetime]] = []
    if range_key == "7d":
        window_start = today_start - timedelta(days=6)
        prev_start = window_start - timedelta(days=7)
        for i in range(7):
            b_start = window_start + timedelta(days=i)
            b_end = b_start + timedelta(days=1)
            buckets.append((b_start.strftime("%Y-%m-%d"), b_start.strftime("%b %d"), b_start, b_end))
    elif range_key == "30d":
        window_start = today_start - timedelta(days=29)
        prev_start = window_start - timedelta(days=30)
        for i in range(30):
            b_start = window_start + timedelta(days=i)
            b_end = b_start + timedelta(days=1)
            buckets.append((b_start.strftime("%Y-%m-%d"), b_start.strftime("%b %d"), b_start, b_end))
    elif range_key == "90d":
        # 13 weekly buckets covering last 91 days
        window_start = today_start - timedelta(days=90)
        prev_start = window_start - timedelta(days=91)
        for i in range(13):
            b_start = window_start + timedelta(days=i * 7)
            b_end = min(today_start + timedelta(days=1), b_start + timedelta(days=7))
            buckets.append((b_start.strftime("%Y-%m-%d"), b_start.strftime("%b %d"), b_start, b_end))
    else:
        # 12m: 12 monthly buckets ending current calendar month
        cur_y, cur_m = now.year, now.month
        start_y, start_m = _month_shift(cur_y, cur_m, -11)
        prev_y, prev_m = _month_shift(start_y, start_m, -12)
        window_start = datetime(start_y, start_m, 1, tzinfo=timezone.utc)
        prev_start = datetime(prev_y, prev_m, 1, tzinfo=timezone.utc)
        for i in range(12):
            m_y, m_m = _month_shift(start_y, start_m, i)
            n_y, n_m = _month_shift(m_y, m_m, 1)
            b_start = datetime(m_y, m_m, 1, tzinfo=timezone.utc)
            b_end = datetime(n_y, n_m, 1, tzinfo=timezone.utc)
            buckets.append((b_start.strftime("%Y-%m"), b_start.strftime("%b %y"), b_start, b_end))

    biz_ts = [ensure_utc(ts) for ts in db.scalars(select(Business.created_at).where(Business.created_at >= prev_start)).all()]
    user_ts = [ensure_utc(ts) for ts in db.scalars(select(User.created_at).where(User.created_at >= prev_start)).all()]
    txn_ts = [ensure_utc(ts) for ts in db.scalars(select(Transaction.created_at).where(Transaction.created_at >= prev_start)).all()]
    doc_ts = [
        ensure_utc(ts)
        for ts in db.scalars(
            select(Document.created_at).where(
                Document.deleted_at.is_(None),
                Document.created_at >= prev_start,
            )
        ).all()
    ]

    def _count_window(items: list[datetime], start: datetime, end: datetime) -> int:
        return sum(1 for ts in items if start <= ts < end)

    series: list[AdminGrowthSeriesPoint] = []
    for b_key, label, b_start, b_end in buckets:
        series.append(
            AdminGrowthSeriesPoint(
                bucket_key=b_key,
                label=label,
                workspaces=_count_window(biz_ts, b_start, b_end),
                users=_count_window(user_ts, b_start, b_end),
                transactions=_count_window(txn_ts, b_start, b_end),
                documents=_count_window(doc_ts, b_start, b_end),
            )
        )

    window_end = now + timedelta(seconds=1)
    deltas = AdminPeriodDeltas(
        users_pct=_pct_delta(
            _count_window(user_ts, window_start, window_end),
            _count_window(user_ts, prev_start, window_start),
        ),
        businesses_pct=_pct_delta(
            _count_window(biz_ts, window_start, window_end),
            _count_window(biz_ts, prev_start, window_start),
        ),
        transactions_pct=_pct_delta(
            _count_window(txn_ts, window_start, window_end),
            _count_window(txn_ts, prev_start, window_start),
        ),
        documents_pct=_pct_delta(
            _count_window(doc_ts, window_start, window_end),
            _count_window(doc_ts, prev_start, window_start),
        ),
    )
    return series, deltas


def _compute_distributions(
    db: Session,
) -> tuple[AdminPlatformDistributions, int, int]:
    """Compute real distributions and completed/pending verification totals without N+1 queries."""
    biz_rows = db.execute(
        select(Business.status, func.count(Business.id)).group_by(Business.status)
    ).all()
    biz_map = {str(row[0]): int(row[1]) for row in biz_rows}
    workspaces_by_status = [
        AdminDistributionSegment(key="active", label="Active", value=biz_map.get("active", 0)),
        AdminDistributionSegment(key="suspended", label="Suspended", value=biz_map.get("suspended", 0)),
    ]

    # Latest verification status per transaction in batched queries (no N+1)
    txn_rows = db.execute(select(Transaction.id, Transaction.status)).all()
    ver_rows = db.execute(
        select(VerificationRun.transaction_id, VerificationRun.overall_status).order_by(
            VerificationRun.created_at.desc()
        )
    ).all()
    latest_ver_by_txn: dict[str, str] = {}
    for txn_id, v_status in ver_rows:
        if txn_id not in latest_ver_by_txn:
            latest_ver_by_txn[txn_id] = str(v_status)

    ver_counts = {
        "verified": 0,
        "attention_required": 0,
        "mismatch_detected": 0,
        "incomplete": 0,
        "unverified": 0,
    }
    completed_verifications = 0
    pending_verifications = 0
    for txn_id, txn_status in txn_rows:
        v_stat = latest_ver_by_txn.get(txn_id, "unverified")
        if v_stat == "incomplete_evidence":
            v_stat = "incomplete"
        ver_counts[v_stat] = ver_counts.get(v_stat, 0) + 1
        if v_stat == "verified":
            completed_verifications += 1
        elif txn_status != "archived":
            pending_verifications += 1

    transactions_by_verification = [
        AdminDistributionSegment(key="verified", label="Verified", value=ver_counts["verified"]),
        AdminDistributionSegment(key="attention_required", label="Attention Required", value=ver_counts["attention_required"]),
        AdminDistributionSegment(key="mismatch_detected", label="Mismatch Detected", value=ver_counts["mismatch_detected"]),
        AdminDistributionSegment(key="incomplete", label="Incomplete", value=ver_counts["incomplete"]),
        AdminDistributionSegment(key="unverified", label="Unverified", value=ver_counts["unverified"]),
    ]

    doc_rows = db.execute(
        select(Document.category, func.count(Document.id))
        .where(Document.deleted_at.is_(None))
        .group_by(Document.category)
    ).all()
    doc_map = {str(row[0]): int(row[1]) for row in doc_rows}
    doc_labels = [
        ("purchase_order", "Purchase Orders"),
        ("tax_invoice", "Tax Invoices"),
        ("delivery_challan", "Delivery Challans"),
        ("goods_receipt_note", "Goods Receipt Notes"),
    ]
    documents_by_category = [
        AdminDistributionSegment(key=k, label=lbl, value=doc_map.get(k, 0))
        for k, lbl in doc_labels
    ]
    if doc_map.get("other", 0) > 0:
        documents_by_category.append(
            AdminDistributionSegment(key="other", label="Other Documents", value=doc_map["other"])
        )

    super_admins = int(
        db.scalar(select(func.count(User.id)).where(User.platform_role == "super_admin")) or 0
    )
    role_rows = db.execute(
        select(BusinessMembership.role, func.count(BusinessMembership.id)).group_by(
            BusinessMembership.role
        )
    ).all()
    role_map = {str(row[0]): int(row[1]) for row in role_rows}
    users_by_role = [
        AdminDistributionSegment(key="super_admin", label="Super Admin", value=super_admins),
        AdminDistributionSegment(key="owner", label="Business Owner", value=role_map.get("owner", 0)),
        AdminDistributionSegment(key="admin", label="Business Admin", value=role_map.get("admin", 0)),
        AdminDistributionSegment(key="member", label="Business Member", value=role_map.get("member", 0)),
    ]

    return (
        AdminPlatformDistributions(
            workspaces_by_status=workspaces_by_status,
            transactions_by_verification=transactions_by_verification,
            documents_by_category=documents_by_category,
            users_by_role=users_by_role,
        ),
        completed_verifications,
        pending_verifications,
    )


def get_admin_overview(
    db: Session,
    *,
    range_key: OverviewRangeKey = "30d",
    activity_category: str | None = None,
    activity_limit: int = 20,
    activity_offset: int = 0,
) -> AdminOverviewResponse:
    """Compute real platform metrics, growth trends, distributions, and activity from SQLite."""
    u_row = db.execute(
        select(
            func.count(User.id),
            func.count(User.id).filter(User.status == "active"),
            func.count(User.id).filter(User.status != "active"),
            func.count(User.id).filter(User.platform_role == "super_admin"),
        )
    ).one()
    b_row = db.execute(
        select(
            func.count(Business.id),
            func.count(Business.id).filter(Business.status == "active"),
            func.count(Business.id).filter(Business.status != "active"),
        )
    ).one()
    t_row = db.execute(
        select(
            func.count(Transaction.id),
            func.count(Transaction.id).filter(Transaction.status != "archived"),
        )
    ).one()

    total_documents = int(
        db.scalar(select(func.count(Document.id)).where(Document.deleted_at.is_(None))) or 0
    )
    total_verification_runs = int(db.scalar(select(func.count(VerificationRun.id))) or 0)
    total_readiness_assessments = int(db.scalar(select(func.count(ReadinessAssessment.id))) or 0)

    growth_series, period_deltas = _build_growth_and_deltas(db, range_key)
    distributions, completed_verifications, pending_verifications = _compute_distributions(db)
    recent_activity, recent_activity_total = _collect_recent_platform_activity(
        db,
        category_filter=activity_category,
        limit=activity_limit,
        offset=activity_offset,
    )

    return AdminOverviewResponse(
        range_key=range_key,
        total_users=int(u_row[0] or 0),
        active_users=int(u_row[1] or 0),
        suspended_users=int(u_row[2] or 0),
        super_admin_count=int(u_row[3] or 0),
        total_businesses=int(b_row[0] or 0),
        active_businesses=int(b_row[1] or 0),
        suspended_businesses=int(b_row[2] or 0),
        total_transactions=int(t_row[0] or 0),
        active_transactions=int(t_row[1] or 0),
        total_documents=total_documents,
        total_verification_runs=total_verification_runs,
        completed_verifications=completed_verifications,
        pending_verifications=pending_verifications,
        total_readiness_assessments=total_readiness_assessments,
        ai_health=_build_ai_health(db),
        period_deltas=period_deltas,
        growth_series=growth_series,
        distributions=distributions,
        recent_activity=recent_activity,
        recent_activity_total=recent_activity_total,
    )


def _hydrate_admin_users(db: Session, users: list[User]) -> list[AdminUserItem]:
    """Batch-load workspace memberships, businesses, and last login timestamps without N+1 queries."""
    if not users:
        return []
    user_ids = [u.id for u in users]
    rows = db.execute(
        select(BusinessMembership, Business)
        .join(Business, Business.id == BusinessMembership.business_id)
        .where(BusinessMembership.user_id.in_(user_ids))
        .order_by(BusinessMembership.created_at.asc())
    ).all()

    login_rows = db.execute(
        select(UserSession.user_id, func.max(UserSession.created_at))
        .where(UserSession.user_id.in_(user_ids))
        .group_by(UserSession.user_id)
    ).all()
    last_login_map = {str(uid): ensure_utc(ts) for uid, ts in login_rows if ts is not None}

    primary_by_user: dict[str, tuple[BusinessMembership, Business]] = {}
    for mem, biz in rows:
        if mem.user_id not in primary_by_user:
            primary_by_user[mem.user_id] = (mem, biz)

    items: list[AdminUserItem] = []
    for user in users:
        pair = primary_by_user.get(user.id)
        mem = pair[0] if pair else None
        biz = pair[1] if pair else None
        items.append(
            AdminUserItem(
                id=user.id,
                full_name=user.full_name,
                email=user.email,
                status=user.status,
                platform_role=user.platform_role,
                must_change_password=user.must_change_password,
                business_id=biz.id if biz else None,
                business_name=biz.business_name if biz else None,
                membership_role=mem.role if mem else None,
                last_login_at=last_login_map.get(user.id),
                created_at=user.created_at,
            )
        )
    return items


def list_admin_users(
    db: Session,
    search: str | None = None,
    status_filter: str | None = None,
    role_filter: str | None = None,
    limit: int = 50,
    offset: int = 0,
) -> AdminUserListResponse:
    """List platform users with their workspace role and account status (N+1 free)."""
    stmt = select(User)
    count_stmt = select(func.count(User.id))

    if search and search.strip():
        pattern = f"%{search.strip()}%"
        cond = or_(User.full_name.ilike(pattern), User.email.ilike(pattern))
        stmt = stmt.where(cond)
        count_stmt = count_stmt.where(cond)

    if status_filter and status_filter in {"active", "suspended"}:
        stmt = stmt.where(User.status == status_filter)
        count_stmt = count_stmt.where(User.status == status_filter)

    if role_filter:
        clean_role = role_filter.strip().lower()
        if clean_role == "super_admin":
            stmt = stmt.where(User.platform_role == "super_admin")
            count_stmt = count_stmt.where(User.platform_role == "super_admin")
        elif clean_role in {"owner", "admin", "member"}:
            subq = select(BusinessMembership.user_id).where(BusinessMembership.role == clean_role)
            cond = (User.platform_role != "super_admin") & User.id.in_(subq)
            stmt = stmt.where(cond)
            count_stmt = count_stmt.where(cond)

    total = int(db.scalar(count_stmt) or 0)
    users = list(
        db.scalars(stmt.order_by(User.created_at.desc()).offset(offset).limit(limit)).all()
    )
    return AdminUserListResponse(items=_hydrate_admin_users(db, users), total=total)


def get_admin_user_detail(db: Session, target_user_id: str) -> AdminUserDetailResponse:
    """Return user metadata, active session count, and governance activity without secrets."""
    target = db.get(User, target_user_id)
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")

    hydrated = _hydrate_admin_users(db, [target])[0]
    now = utc_now()
    active_sessions = int(
        db.scalar(
            select(func.count(UserSession.id)).where(
                UserSession.user_id == target.id,
                UserSession.revoked_at.is_(None),
                UserSession.expires_at > now,
            )
        )
        or 0
    )

    logs = db.scalars(
        select(AdminAuditLog)
        .where(
            or_(
                AdminAuditLog.target_id == target.id,
                AdminAuditLog.admin_user_id == target.id,
            )
        )
        .order_by(AdminAuditLog.created_at.desc())
        .limit(10)
    ).all()
    activity = [
        AdminActivityItem(
            id=f"adm-{log.id}",
            category="admin",
            title=log.summary,
            subtitle=f"Action: {log.action}",
            actor=log.admin_email_snapshot,
            status="logged",
            created_at=ensure_utc(log.created_at),
        )
        for log in logs
    ]
    return AdminUserDetailResponse(
        user=hydrated,
        active_sessions_count=active_sessions,
        recent_activity=activity,
    )


def update_user_status(
    db: Session,
    admin_ctx: AdminSessionContext,
    target_user_id: str,
    new_status: str,
    reason: str | None,
    client_ip: str,
) -> AdminUserItem:
    """Activate or suspend an account, revoking sessions on suspension and auditing."""
    target = db.get(User, target_user_id)
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")

    if target.id == admin_ctx.user.id and new_status != "active":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You cannot suspend your own active administrator account.",
        )

    previous_status = target.status
    target.status = new_status

    revoked_count = 0
    if new_status == "suspended":
        now = utc_now()
        active_sessions = db.scalars(
            select(UserSession).where(
                UserSession.user_id == target.id,
                UserSession.revoked_at.is_(None),
            )
        ).all()
        for sess in active_sessions:
            sess.revoked_at = now
            revoked_count += 1

    db.add(
        AdminAuditLog(
            admin_user_id=admin_ctx.user.id,
            admin_email_snapshot=admin_ctx.user.email,
            action="user_status_updated",
            target_type="user",
            target_id=target.id,
            summary=f"Changed user '{target.email}' status from {previous_status} to {new_status}.",
            details_json={
                "from_status": previous_status,
                "to_status": new_status,
                "sessions_revoked": revoked_count,
                "reason": reason,
            },
            ip_address=client_ip,
        )
    )
    db.commit()
    db.refresh(target)
    return _hydrate_admin_users(db, [target])[0]


def _hydrate_admin_businesses(db: Session, businesses: list[Business]) -> list[AdminBusinessItem]:
    """Batch-aggregate member, transaction, and document counts across businesses without N+1."""
    if not businesses:
        return []
    biz_ids = [b.id for b in businesses]

    mem_rows = db.execute(
        select(BusinessMembership.business_id, func.count(BusinessMembership.id))
        .where(BusinessMembership.business_id.in_(biz_ids))
        .group_by(BusinessMembership.business_id)
    ).all()
    txn_rows = db.execute(
        select(Transaction.business_id, func.count(Transaction.id))
        .where(Transaction.business_id.in_(biz_ids))
        .group_by(Transaction.business_id)
    ).all()
    doc_rows = db.execute(
        select(Document.business_id, func.count(Document.id))
        .where(Document.business_id.in_(biz_ids), Document.deleted_at.is_(None))
        .group_by(Document.business_id)
    ).all()

    mem_map = {str(r[0]): int(r[1]) for r in mem_rows}
    txn_map = {str(r[0]): int(r[1]) for r in txn_rows}
    doc_map = {str(r[0]): int(r[1]) for r in doc_rows}

    return [
        AdminBusinessItem(
            id=biz.id,
            business_name=biz.business_name,
            business_type=biz.business_type,
            industry=biz.industry,
            gstin=biz.gstin,
            status=biz.status,
            onboarding_completed=biz.onboarding_completed,
            member_count=mem_map.get(biz.id, 0),
            transaction_count=txn_map.get(biz.id, 0),
            document_count=doc_map.get(biz.id, 0),
            created_at=biz.created_at,
        )
        for biz in businesses
    ]


def list_admin_businesses(
    db: Session,
    search: str | None = None,
    status_filter: str | None = None,
    onboarding_filter: str | None = None,
    limit: int = 50,
    offset: int = 0,
) -> AdminBusinessListResponse:
    """List registered MSME business workspaces with batched counts (N+1 free)."""
    stmt = select(Business)
    count_stmt = select(func.count(Business.id))

    if search and search.strip():
        pattern = f"%{search.strip()}%"
        cond = or_(
            Business.business_name.ilike(pattern),
            Business.industry.ilike(pattern),
            Business.gstin.ilike(pattern),
        )
        stmt = stmt.where(cond)
        count_stmt = count_stmt.where(cond)

    if status_filter and status_filter in {"active", "suspended"}:
        stmt = stmt.where(Business.status == status_filter)
        count_stmt = count_stmt.where(Business.status == status_filter)

    if onboarding_filter == "completed":
        stmt = stmt.where(Business.onboarding_completed.is_(True))
        count_stmt = count_stmt.where(Business.onboarding_completed.is_(True))
    elif onboarding_filter == "pending":
        stmt = stmt.where(Business.onboarding_completed.is_(False))
        count_stmt = count_stmt.where(Business.onboarding_completed.is_(False))

    total = int(db.scalar(count_stmt) or 0)
    businesses = list(
        db.scalars(stmt.order_by(Business.created_at.desc()).offset(offset).limit(limit)).all()
    )
    return AdminBusinessListResponse(items=_hydrate_admin_businesses(db, businesses), total=total)


def get_admin_business_detail(db: Session, business_id: str) -> AdminBusinessDetailResponse:
    """Return full workspace metadata, member accounts, and recent workspace activity."""
    biz = db.get(Business, business_id)
    if biz is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Business not found.")

    hydrated_biz = _hydrate_admin_businesses(db, [biz])[0]

    mem_rows = db.execute(
        select(User, BusinessMembership)
        .join(BusinessMembership, BusinessMembership.user_id == User.id)
        .where(BusinessMembership.business_id == biz.id)
        .order_by(BusinessMembership.created_at.asc())
    ).all()
    members = [
        AdminUserItem(
            id=usr.id,
            full_name=usr.full_name,
            email=usr.email,
            status=usr.status,
            platform_role=usr.platform_role,
            must_change_password=usr.must_change_password,
            business_id=biz.id,
            business_name=biz.business_name,
            membership_role=mem.role,
            created_at=usr.created_at,
        )
        for usr, mem in mem_rows
    ]

    activity: list[AdminActivityItem] = []
    for txn in db.scalars(
        select(Transaction)
        .where(Transaction.business_id == biz.id)
        .order_by(Transaction.created_at.desc())
        .limit(6)
    ).all():
        activity.append(
            AdminActivityItem(
                id=f"txn-{txn.id}",
                category="transaction",
                title=f"Claim created: {txn.transaction_code}",
                subtitle=f"{txn.buyer_name} · {txn.currency} {txn.claimed_amount}",
                actor=txn.buyer_name,
                status=txn.status,
                created_at=ensure_utc(txn.created_at),
            )
        )
    for doc in db.scalars(
        select(Document)
        .where(Document.business_id == biz.id, Document.deleted_at.is_(None))
        .order_by(Document.created_at.desc())
        .limit(6)
    ).all():
        activity.append(
            AdminActivityItem(
                id=f"doc-{doc.id}",
                category="document",
                title=f"Document uploaded: {doc.title}",
                subtitle=f"{doc.category.upper()} · {doc.original_filename}",
                actor=doc.category.replace("_", " ").title(),
                status=doc.document_status,
                created_at=ensure_utc(doc.created_at),
            )
        )
    for log in db.scalars(
        select(AdminAuditLog)
        .where(AdminAuditLog.target_id == biz.id)
        .order_by(AdminAuditLog.created_at.desc())
        .limit(5)
    ).all():
        activity.append(
            AdminActivityItem(
                id=f"adm-{log.id}",
                category="admin",
                title=log.summary,
                subtitle=f"Action: {log.action}",
                actor=log.admin_email_snapshot,
                status="logged",
                created_at=ensure_utc(log.created_at),
            )
        )

    activity.sort(key=lambda item: item.created_at, reverse=True)
    return AdminBusinessDetailResponse(
        business=hydrated_biz,
        address=biz.address,
        members=members,
        recent_activity=activity[:12],
    )


def update_business_status(
    db: Session,
    admin_ctx: AdminSessionContext,
    business_id: str,
    new_status: str,
    reason: str | None,
    client_ip: str,
) -> AdminBusinessItem:
    """Activate or suspend a business workspace and revoke active workspace sessions."""
    biz = db.get(Business, business_id)
    if biz is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Business not found.")

    previous_status = biz.status
    biz.status = new_status

    revoked_count = 0
    if new_status == "suspended":
        now = utc_now()
        active_sessions = db.scalars(
            select(UserSession).where(
                UserSession.business_id == biz.id,
                UserSession.revoked_at.is_(None),
            )
        ).all()
        for sess in active_sessions:
            sess.revoked_at = now
            revoked_count += 1

    db.add(
        AdminAuditLog(
            admin_user_id=admin_ctx.user.id,
            admin_email_snapshot=admin_ctx.user.email,
            action="business_status_updated",
            target_type="business",
            target_id=biz.id,
            summary=f"Changed workspace '{biz.business_name}' status from {previous_status} to {new_status}.",
            details_json={
                "from_status": previous_status,
                "to_status": new_status,
                "sessions_revoked": revoked_count,
                "reason": reason,
            },
            ip_address=client_ip,
        )
    )
    db.commit()
    db.refresh(biz)
    return _hydrate_admin_businesses(db, [biz])[0]


def list_admin_audit_logs(
    db: Session,
    *,
    search: str | None = None,
    action_filter: str | None = None,
    admin_email: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    limit: int = 50,
    offset: int = 0,
) -> AdminAuditLogListResponse:
    """List immutable administrative audit log entries newest first with filters."""
    stmt = select(AdminAuditLog)
    count_stmt = select(func.count(AdminAuditLog.id))

    if search and search.strip():
        pattern = f"%{search.strip()}%"
        cond = or_(
            AdminAuditLog.admin_email_snapshot.ilike(pattern),
            AdminAuditLog.action.ilike(pattern),
            AdminAuditLog.summary.ilike(pattern),
            AdminAuditLog.ip_address.ilike(pattern),
        )
        stmt = stmt.where(cond)
        count_stmt = count_stmt.where(cond)

    if action_filter and action_filter.strip():
        clean_action = action_filter.strip()
        stmt = stmt.where(AdminAuditLog.action == clean_action)
        count_stmt = count_stmt.where(AdminAuditLog.action == clean_action)

    if admin_email and admin_email.strip():
        clean_admin = admin_email.strip().lower()
        stmt = stmt.where(func.lower(AdminAuditLog.admin_email_snapshot) == clean_admin)
        count_stmt = count_stmt.where(func.lower(AdminAuditLog.admin_email_snapshot) == clean_admin)

    if date_from is not None:
        start_dt = datetime.combine(date_from, time.min, tzinfo=timezone.utc)
        stmt = stmt.where(AdminAuditLog.created_at >= start_dt)
        count_stmt = count_stmt.where(AdminAuditLog.created_at >= start_dt)

    if date_to is not None:
        end_dt = datetime.combine(date_to + timedelta(days=1), time.min, tzinfo=timezone.utc)
        stmt = stmt.where(AdminAuditLog.created_at < end_dt)
        count_stmt = count_stmt.where(AdminAuditLog.created_at < end_dt)

    total = int(db.scalar(count_stmt) or 0)
    logs = db.scalars(
        stmt.order_by(AdminAuditLog.created_at.desc()).offset(offset).limit(limit)
    ).all()
    distinct_actions = sorted(
        {str(a) for a in db.scalars(select(AdminAuditLog.action).distinct()).all() if a}
    )
    distinct_admins = sorted(
        {
            str(e)
            for e in db.scalars(select(AdminAuditLog.admin_email_snapshot).distinct()).all()
            if e
        }
    )
    items = [
        AdminAuditLogItem(
            id=log.id,
            admin_email_snapshot=log.admin_email_snapshot,
            action=log.action,
            target_type=log.target_type,
            target_id=log.target_id,
            summary=log.summary,
            details_json=log.details_json,
            ip_address=log.ip_address,
            created_at=log.created_at,
        )
        for log in logs
    ]
    return AdminAuditLogListResponse(
        items=items,
        total=total,
        distinct_actions=distinct_actions,
        distinct_admins=distinct_admins,
    )


def get_admin_system_health(db: Session) -> AdminSystemHealthResponse:
    """Collect real infrastructure, storage, AI, latency, and error telemetry for Super Admins."""
    settings = get_settings()
    connected, db_error = check_db_connection(db)

    storage_dir: Path = settings.resolved_document_storage_dir
    storage_ready = storage_dir.exists() and storage_dir.is_dir()
    file_count = 0
    total_bytes = 0
    if storage_ready:
        for path in storage_dir.rglob("*"):
            if path.is_file():
                file_count += 1
                try:
                    total_bytes += path.stat().st_size
                except OSError:
                    pass

    failed_runs = db.scalars(
        select(DocumentExtractionRun)
        .where(DocumentExtractionRun.processing_status == "failed")
        .order_by(DocumentExtractionRun.created_at.desc())
        .limit(10)
    ).all()
    failed_items = [
        AdminActivityItem(
            id=run.id,
            category="document",
            title=f"Extraction failed ({run.document_category})",
            subtitle=run.error_message or "Extraction returned failed status.",
            actor=run.ai_model,
            status=run.processing_status,
            created_at=ensure_utc(run.created_at),
        )
        for run in failed_runs
    ]

    # Real 7-day persisted document processing series
    now = utc_now()
    today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    doc_window_start = today_start - timedelta(days=6)
    run_rows = db.execute(
        select(DocumentExtractionRun.created_at, DocumentExtractionRun.processing_status).where(
            DocumentExtractionRun.created_at >= doc_window_start
        )
    ).all()
    doc_buckets: dict[str, dict[str, int]] = {}
    day_order: list[tuple[str, str]] = []
    for i in range(7):
        dt = doc_window_start + timedelta(days=i)
        key = dt.strftime("%Y-%m-%d")
        day_order.append((key, dt.strftime("%b %d")))
        doc_buckets[key] = {"completed": 0, "failed": 0, "processing": 0}
    for created_at, proc_status in run_rows:
        key = ensure_utc(created_at).strftime("%Y-%m-%d")
        if key in doc_buckets:
            if proc_status == "completed":
                doc_buckets[key]["completed"] += 1
            elif proc_status == "failed":
                doc_buckets[key]["failed"] += 1
            else:
                doc_buckets[key]["processing"] += 1
    doc_processing_series = [
        AdminDocProcessingPoint(
            label=lbl,
            completed=doc_buckets[key]["completed"],
            failed=doc_buckets[key]["failed"],
            processing=doc_buckets[key]["processing"],
        )
        for key, lbl in day_order
    ]

    ai_health = _build_ai_health(db)
    snap = runtime_metrics.snapshot()
    db_status: Literal["healthy", "critical"] = "healthy" if connected else "critical"
    storage_status: Literal["healthy", "critical"] = "healthy" if storage_ready else "critical"

    if not connected or not storage_ready or snap.server_error_responses > 0:
        overall_status: Literal["healthy", "warning", "critical", "unavailable"] = "critical"
    elif ai_health.status_label == "unconfigured":
        overall_status = "warning"
    elif ai_health.status_label == "degraded":
        overall_status = "warning"
    else:
        overall_status = "healthy"

    perf_series = [
        AdminSystemPerformancePoint(
            label=b.bucket_label,
            requests=b.requests,
            client_errors=b.client_errors,
            server_errors=b.server_errors,
            avg_latency_ms=b.avg_latency_ms,
        )
        for b in snap.buckets[-30:]
    ]

    return AdminSystemHealthResponse(
        environment=settings.app_env,
        database_dialect=engine.dialect.name,
        database_connected=connected,
        database_error=db_error,
        database_status=db_status,
        storage_directory_ready=storage_ready,
        storage_status=storage_status,
        overall_status=overall_status,
        stored_document_files=file_count,
        stored_document_bytes=total_bytes,
        ai_health=ai_health,
        uptime_started_at=snap.started_at,
        total_requests=snap.total_requests,
        client_error_responses=snap.client_error_responses,
        server_error_responses=snap.server_error_responses,
        avg_latency_ms=snap.avg_latency_ms,
        p95_latency_ms=snap.p95_latency_ms,
        last_server_error_at=snap.last_server_error_at,
        last_server_error_type=snap.last_server_error_type,
        performance_series=perf_series,
        document_processing_series=doc_processing_series,
        recent_failed_extractions=failed_items,
    )
