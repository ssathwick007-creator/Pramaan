from datetime import datetime
from typing import Literal

from pydantic import BaseModel


class DatabaseStatus(BaseModel):
    """Live database connectivity status."""

    dialect: str
    connected: bool
    error: str | None = None


class HealthResponse(BaseModel):
    """Health-check payload returned by /api/v1/health."""

    status: Literal["ok", "degraded"]
    service: str
    version: str
    environment: str
    database: DatabaseStatus
    timestamp: datetime
