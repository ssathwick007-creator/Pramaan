from functools import lru_cache
from pathlib import Path
from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_ROOT = Path(__file__).resolve().parents[2]
PLACEHOLDER_JWT_SECRETS = {"", "change-me-in-local-env", "secret", "changeme"}


class Settings(BaseSettings):
    """Application settings loaded from environment variables and .env."""

    model_config = SettingsConfigDict(
        env_file=".env",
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

    @property
    def is_production(self) -> bool:
        return self.app_env.strip().lower() == "production"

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
    def cors_origins(self) -> list[str]:
        """Parse comma-separated CORS origins cleanly."""
        return [origin.strip() for origin in self.cors_origins_raw.split(",") if origin.strip()]

    def validate_runtime_security(self) -> None:
        """Enforce non-placeholder security configuration in production."""
        if self.is_production and self.jwt_secret_key.strip() in PLACEHOLDER_JWT_SECRETS:
            raise RuntimeError(
                "JWT_SECRET_KEY must be set to a strong non-default secret when APP_ENV=production."
            )


@lru_cache
def get_settings() -> Settings:
    """Return cached application settings instance."""
    return Settings()
