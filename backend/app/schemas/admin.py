from datetime import datetime
from typing import Literal

from pydantic import BaseModel, EmailStr, Field, model_validator

from app.schemas.auth import UserPublic, validate_password_strength


class AdminLoginRequest(BaseModel):
    """Super Admin authentication credentials payload."""

    email: EmailStr
    password: str = Field(min_length=1, max_length=128)
    remember_me: bool = False


class AdminPasswordChangeRequest(BaseModel):
    """Mandatory/voluntary Super Admin password rotation payload."""

    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)
    confirm_password: str = Field(min_length=8, max_length=128)

    @model_validator(mode="after")
    def validate_passwords(self) -> "AdminPasswordChangeRequest":
        validate_password_strength(self.new_password)
        if self.new_password != self.confirm_password:
            raise ValueError("New passwords do not match.")
        if self.new_password == self.current_password:
            raise ValueError("New password must be different from your current password.")
        return self


class AdminSessionResponse(BaseModel):
    """Authenticated Super Admin session projection."""

    user: UserPublic
    platform_role: str
    must_change_password: bool
    csrf_token: str


class AdminAiHealth(BaseModel):
    configured: bool
    provider: str
    model: str
    total_extraction_runs: int
    completed_extractions: int
    failed_extractions: int
    agent_conversations: int
    status_label: Literal["healthy", "degraded", "unconfigured"]


class AdminActivityItem(BaseModel):
    id: str
    category: Literal[
        "user", "business", "transaction", "document", "extraction", "verification", "admin"
    ]
    title: str
    subtitle: str
    workspace_name: str | None = None
    actor: str
    status: str
    created_at: datetime


class AdminGrowthSeriesPoint(BaseModel):
    bucket_key: str
    label: str
    workspaces: int
    users: int
    transactions: int
    documents: int


class AdminPeriodDeltas(BaseModel):
    """Real period-over-period % changes; null when the baseline period had 0 records."""

    users_pct: float | None = None
    businesses_pct: float | None = None
    transactions_pct: float | None = None
    documents_pct: float | None = None


class AdminDistributionSegment(BaseModel):
    key: str
    label: str
    value: int


class AdminPlatformDistributions(BaseModel):
    workspaces_by_status: list[AdminDistributionSegment]
    transactions_by_verification: list[AdminDistributionSegment]
    documents_by_category: list[AdminDistributionSegment]
    users_by_role: list[AdminDistributionSegment]


class AdminOverviewResponse(BaseModel):
    range_key: Literal["7d", "30d", "90d", "12m"] = "30d"
    total_users: int
    active_users: int
    suspended_users: int
    super_admin_count: int
    total_businesses: int
    active_businesses: int
    suspended_businesses: int
    total_transactions: int
    active_transactions: int
    total_documents: int
    total_verification_runs: int
    completed_verifications: int = 0
    pending_verifications: int = 0
    total_readiness_assessments: int
    ai_health: AdminAiHealth
    period_deltas: AdminPeriodDeltas | None = None
    growth_series: list[AdminGrowthSeriesPoint] = Field(default_factory=list)
    distributions: AdminPlatformDistributions | None = None
    recent_activity: list[AdminActivityItem]
    recent_activity_total: int = 0


class AdminUserItem(BaseModel):
    id: str
    full_name: str
    email: str
    status: str
    platform_role: str
    must_change_password: bool
    business_id: str | None
    business_name: str | None
    membership_role: str | None
    last_login_at: datetime | None = None
    created_at: datetime


class AdminUserListResponse(BaseModel):
    items: list[AdminUserItem]
    total: int


class AdminUserDetailResponse(BaseModel):
    user: AdminUserItem
    active_sessions_count: int
    recent_activity: list[AdminActivityItem]


class AdminUserStatusUpdateRequest(BaseModel):
    status: Literal["active", "suspended"]
    reason: str | None = Field(default=None, max_length=240)


class AdminBusinessItem(BaseModel):
    id: str
    business_name: str
    business_type: str | None
    industry: str | None
    gstin: str | None
    status: str
    onboarding_completed: bool
    member_count: int
    transaction_count: int
    document_count: int
    created_at: datetime


class AdminBusinessDetailResponse(BaseModel):
    business: AdminBusinessItem
    address: str | None
    members: list[AdminUserItem]
    recent_activity: list[AdminActivityItem]


class AdminBusinessListResponse(BaseModel):
    items: list[AdminBusinessItem]
    total: int


class AdminBusinessStatusUpdateRequest(BaseModel):
    status: Literal["active", "suspended"]
    reason: str | None = Field(default=None, max_length=240)


class AdminAuditLogItem(BaseModel):
    id: str
    admin_email_snapshot: str
    action: str
    target_type: str
    target_id: str | None
    summary: str
    details_json: dict | None
    ip_address: str | None
    created_at: datetime


class AdminAuditLogListResponse(BaseModel):
    items: list[AdminAuditLogItem]
    total: int
    distinct_actions: list[str] = Field(default_factory=list)
    distinct_admins: list[str] = Field(default_factory=list)


class AdminSystemPerformancePoint(BaseModel):
    label: str
    requests: int
    client_errors: int
    server_errors: int
    avg_latency_ms: float | None = None


class AdminDocProcessingPoint(BaseModel):
    label: str
    completed: int
    failed: int
    processing: int


class AdminSystemHealthResponse(BaseModel):
    environment: str
    database_dialect: str
    database_connected: bool
    database_error: str | None
    database_status: Literal["healthy", "critical"] = "healthy"
    storage_directory_ready: bool
    storage_status: Literal["healthy", "critical"] = "healthy"
    overall_status: Literal["healthy", "warning", "critical", "unavailable"] = "healthy"
    stored_document_files: int
    stored_document_bytes: int
    ai_health: AdminAiHealth
    uptime_started_at: datetime
    total_requests: int
    client_error_responses: int
    server_error_responses: int
    avg_latency_ms: float | None = None
    p95_latency_ms: float | None = None
    last_server_error_at: datetime | None
    last_server_error_type: str | None
    performance_series: list[AdminSystemPerformancePoint] = Field(default_factory=list)
    document_processing_series: list[AdminDocProcessingPoint] = Field(default_factory=list)
    recent_failed_extractions: list[AdminActivityItem]
