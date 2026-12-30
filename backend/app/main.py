from contextlib import asynccontextmanager
import logging
import time
import uuid

from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.v1.router import api_router
from app.core.config import get_settings
from app.core.metrics import runtime_metrics
from app.db.session import SessionLocal
from app.services.auth_service import bootstrap_admin_account

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_: FastAPI):
    """Validate runtime configuration and run optional env-driven admin bootstrap."""
    settings = get_settings()
    settings.validate_runtime_security()

    bootstrap_email = settings.admin_bootstrap_email.strip()
    bootstrap_password = settings.admin_bootstrap_password.strip()
    if bootstrap_email and bootstrap_password:
        db = SessionLocal()
        try:
            _, created = bootstrap_admin_account(
                db=db,
                email=bootstrap_email,
                password=bootstrap_password,
                full_name=settings.admin_bootstrap_name,
                require_reset=settings.admin_bootstrap_require_reset,
            )
            if created:
                logger.info("Provisioned initial Super Admin account from environment.")
        except Exception as exc:
            logger.warning("Skipped env admin bootstrap: %s", exc)
        finally:
            db.close()
    yield


def create_app() -> FastAPI:
    """Create and configure the PRAMAAN FastAPI application."""
    settings = get_settings()

    application = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        lifespan=lifespan,
        docs_url=None if settings.is_production else "/docs",
        redoc_url=None if settings.is_production else "/redoc",
        openapi_url=None if settings.is_production else "/openapi.json",
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "Accept", settings.csrf_header_name],
    )

    @application.middleware("http")
    async def request_context_middleware(request: Request, call_next):
        request_id = request.headers.get("X-Request-ID") or uuid.uuid4().hex[:12]
        started = time.perf_counter()
        response = await call_next(request)
        duration_ms = round((time.perf_counter() - started) * 1000.0, 2)
        runtime_metrics.record_response(response.status_code, duration_ms=duration_ms)
        response.headers["X-Request-ID"] = request_id
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        # Log route path & timing only; never log cookies, auth headers, keys, or request bodies
        logger.info(
            "req_id=%s method=%s path=%s status=%s duration_ms=%s",
            request_id,
            request.method,
            request.url.path,
            response.status_code,
            duration_ms,
        )
        return response

    @application.exception_handler(RequestValidationError)
    async def validation_exception_handler(
        _: Request,
        exc: RequestValidationError,
    ) -> JSONResponse:
        sanitized_errors = []
        for err in exc.errors():
            msg = str(err.get("msg", "Invalid value."))
            if msg.startswith("Value error, "):
                msg = msg[len("Value error, ") :]
            sanitized_errors.append(
                {
                    "type": err.get("type"),
                    "loc": err.get("loc"),
                    "msg": msg,
                }
            )
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            content={"detail": sanitized_errors},
        )

    @application.exception_handler(Exception)
    async def unhandled_exception_handler(_: Request, exc: Exception) -> JSONResponse:
        runtime_metrics.record_exception(exc.__class__.__name__)
        logger.exception("Unhandled backend exception: %s", exc.__class__.__name__)
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={"detail": "Internal server error"},
        )

    application.include_router(api_router, prefix=settings.api_v1_prefix)

    @application.get("/", tags=["root"])
    def read_root() -> dict[str, str]:
        return {
            "service": settings.app_name,
            "version": settings.app_version,
            "health": f"{settings.api_v1_prefix}/health",
        }

    return application


app = create_app()
