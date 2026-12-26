from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.orm import Session

from app.api.deps import get_db
from app.core.config import get_settings
from app.db.session import check_db_connection, engine
from app.schemas.health import DatabaseStatus, HealthResponse

router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthResponse, summary="Service and database health check")
def get_health(response: Response, db: Session = Depends(get_db)) -> HealthResponse:
    """Verify API availability and live SQLAlchemy database connectivity."""
    settings = get_settings()
    connected, db_error = check_db_connection(db)

    if not connected:
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE

    return HealthResponse(
        status="ok" if connected else "degraded",
        service=settings.app_name,
        version=settings.app_version,
        environment=settings.app_env,
        database=DatabaseStatus(
            dialect=engine.dialect.name,
            connected=connected,
            error=db_error,
        ),
        timestamp=datetime.now(timezone.utc),
    )
