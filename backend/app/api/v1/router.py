from fastapi import APIRouter

from app.api.v1.admin import router as admin_router
from app.api.v1.agent import router as agent_router
from app.api.v1.auth import router as auth_router
from app.api.v1.business import router as business_router
from app.api.v1.documents import router as documents_router
from app.api.v1.extractions import router as extractions_router
from app.api.v1.followups import router as followups_router
from app.api.v1.health import router as health_router
from app.api.v1.readiness import router as readiness_router
from app.api.v1.reports import router as reports_router
from app.api.v1.transactions import router as transactions_router
from app.api.v1.verification import router as verification_router

api_router = APIRouter()
api_router.include_router(health_router)
api_router.include_router(auth_router)
api_router.include_router(business_router)
api_router.include_router(transactions_router)
api_router.include_router(documents_router)
api_router.include_router(extractions_router)
api_router.include_router(followups_router)
api_router.include_router(verification_router)
api_router.include_router(agent_router)
api_router.include_router(readiness_router)
api_router.include_router(reports_router)
api_router.include_router(admin_router)
