from functools import lru_cache
from pathlib import Path
from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_ROOT = Path(__file__).resolve().parents[2]
PLACEHOLDER_JWT_SECRETS = {"", "change-me-in-local-env", "secret", "changeme"}
PLACEHOLDER_GEMINI_KEYS = {"", "your-gemini-api-key-here", "changeme", "replace-me"}


class Settings(BaseSettings):
    """Application settings loaded from environment variables and .env."""

    model_config = SettingsConfigDict(
        env_file=str(BACKEND_ROOT / ".env"),
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    app_name: str = Field(default="PRAMAAN API")
    app_version: str = Field(default="0.1.0")
    app_env: str = Field(default="development")
    api_v1_prefix: str = Field(default="/api/v1")

    database_url: str = Field(default="sqlite:///./pramaan.db")
    cors_origins_raw: str = Field(
        default="http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173",
        alias="CORS_ORIGINS",
    )

    jwt_secret_key: str = Field(default="")
    gemini_api_key: str = Field(default="")

    session_cookie_name: str = Field(default="pramaan_session")
    csrf_cookie_name: str = Field(default="pramaan_csrf")
    admin_session_cookie_name: str = Field(default="pramaan_admin_session")
    admin_csrf_cookie_name: str = Field(default="pramaan_admin_csrf")
    csrf_header_name: str = Field(default="X-CSRF-Token")
    session_ttl_hours: int = Field(default=24)
    remember_me_ttl_days: int = Field(default=14)
    cookie_secure: bool | None = Field(default=None)

    login_rate_limit_max_attempts: int = Field(default=5)
    login_rate_limit_window_seconds: int = Field(default=900)

    document_storage_dir: str = Field(default="./storage/documents")
    max_document_size_mb: int = Field(default=10, ge=1, le=100)

    gemini_model: str = Field(default="gemini-2.5-flash")
    ai_extraction_timeout_seconds: int = Field(default=45, ge=5, le=180)
    ocr_max_pages: int = Field(default=12, ge=1, le=50)
    extraction_low_confidence_threshold: float = Field(default=0.75, ge=0.1, le=0.99)
    extraction_max_retries: int = Field(default=2, ge=0, le=5)
    agent_rate_limit_max_requests: int = Field(default=20, ge=1, le=200)
    agent_rate_limit_window_seconds: int = Field(default=300, ge=30, le=3600)

    # Optional one-time / env-driven initial Super Admin provisioning (never hardcoded)
    admin_bootstrap_email: str = Field(default="")
    admin_bootstrap_password: str = Field(default="")
    admin_bootstrap_name: str = Field(default="Platform Administrator")
    admin_bootstrap_require_reset: bool = Field(default=True)

    @property
    def normalized_gemini_api_key(self) -> str:
        key = self.gemini_api_key.strip().strip('"').strip("'")
        if key.lower().startswith("bearer "):
            key = key[7:].strip()
        return key

    @property
    def has_gemini_api_key(self) -> bool:
        key = self.normalized_gemini_api_key
        return bool(key) and key.lower() not in PLACEHOLDER_GEMINI_KEYS

    @property
    def is_production(self) -> bool:
        return self.app_env.strip().lower() == "production"

    @property
    def effective_cookie_secure(self) -> bool:
        if self.cookie_secure is not None:
            return self.cookie_secure
        return self.is_production

    @property
    def resolved_database_url(self) -> str:
        """Anchor relative SQLite paths to backend/ so CWD never creates stray DB files."""
        prefix = "sqlite:///./"
        if self.database_url.startswith(prefix):
            rel_path = self.database_url[len(prefix) :]
            abs_path = (BACKEND_ROOT / rel_path).resolve()
            return f"sqlite:///{abs_path.as_posix()}"
        return self.database_url

    @property
    def resolved_document_storage_dir(self) -> Path:
        """Resolve document storage directory outside the public frontend root."""
        raw = Path(self.document_storage_dir)
        return raw.resolve() if raw.is_absolute() else (BACKEND_ROOT / raw).resolve()

    @property
    def max_document_size_bytes(self) -> int:
        return self.max_document_size_mb * 1024 * 1024

    @property
    def cors_origins(self) -> list[str]:
        """Parse comma-separated CORS origins cleanly."""
        return [origin.strip() for origin in self.cors_origins_raw.split(",") if origin.strip()]

    def validate_runtime_security(self) -> None:
        """Enforce non-placeholder security configuration in production."""
        if self.is_production and self.jwt_secret_key.strip() in PLACEHOLDER_JWT_SECRETS:
            raise RuntimeError(
                "JWT_SECRET_KEY must be set to a strong non-default secret when APP_ENV=production."
            )
        if self.is_production and self.cookie_secure is False:
            raise RuntimeError(
                "COOKIE_SECURE cannot be false when APP_ENV=production."
            )


@lru_cache
def get_settings() -> Settings:
    """Return cached application settings instance."""
    return Settings()
