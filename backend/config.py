
from pathlib import Path
from typing import Literal

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


BASE_DIR = Path(__file__).resolve().parent

# Environments in which the insecure development defaults are tolerated.
DEV_ENVIRONMENTS = {"development", "dev", "local", "test"}

# Placeholder secrets shipped in code or in .env.example. Never valid outside dev.
KNOWN_PLACEHOLDER_SECRETS = {
    "change-me-secret",
    "change-me-to-a-long-random-secret",
}

MIN_JWT_SECRET_LENGTH = 32

DEFAULT_ALLOWED_ORIGINS = ",".join(
    [
        "http://localhost:8080",
        "http://127.0.0.1:8080",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:8000",
        "http://127.0.0.1:8000",
    ]
)


def parse_origins(raw: str) -> list[str]:
    """
    Parse ALLOWED_ORIGINS.

    Accepts the comma-separated form documented in .env.example
    ("http://a,http://b") and, for backwards compatibility, a JSON list
    ('["http://a", "http://b"]'). Blank entries and trailing slashes are removed.
    """
    value = (raw or "").strip()

    if value.startswith("["):
        import json

        items = json.loads(value)
        if not isinstance(items, list):
            raise ValueError("ALLOWED_ORIGINS JSON value must be a list")
    else:
        items = value.split(",")

    origins = []
    for item in items:
        origin = str(item).strip().rstrip("/")
        if not origin:
            continue
        if origin != "*" and not origin.startswith(("http://", "https://")):
            raise ValueError(
                f"ALLOWED_ORIGINS entry {origin!r} must start with http:// or https://"
            )
        origins.append(origin)
    return origins


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(str(BASE_DIR / ".env"), ".env"),
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
        populate_by_name=True,
        # Never echo configuration values (secrets, DB URLs) in error messages.
        hide_input_in_errors=True,
    )

    # MongoDB
    mongodb_url: str = Field(
        default="mongodb://localhost:27017",
        alias="MONGODB_URL",
    )

    # NOTE: MongoDB database names are case-sensitive and Atlas refuses two
    # names that differ only by case. The code default is unchanged on purpose;
    # set DATABASE_NAME explicitly to the database that holds your data.
    database_name: str = Field(
        default="CatalogIQ",
        alias="DATABASE_NAME",
    )

    # JWT
    jwt_secret: str = Field(
        default="change-me-secret",
        alias="JWT_SECRET",
    )

    # HMAC only (S-10): any other value fails at startup in every environment.
    jwt_algorithm: Literal["HS256", "HS384", "HS512"] = Field(
        default="HS256", alias="JWT_ALGORITHM"
    )
    jwt_expire_minutes: int = Field(default=1440, alias="JWT_EXPIRE_MINUTES")

    # Logging (WS-J): "text" or "json" (one JSON object per line).
    log_format: Literal["text", "json"] = Field(default="text", alias="LOG_FORMAT")
    log_level: str = Field(default="INFO", alias="LOG_LEVEL")

    # Abuse protection (WS-B3)
    rate_limit_enabled: bool = Field(default=True, alias="RATE_LIMIT_ENABLED")
    # Use X-Forwarded-For for the client IP. Only behind a trusted proxy.
    trust_proxy_headers: bool = Field(default=False, alias="TRUST_PROXY_HEADERS")

    # Payments (WS-P4). Razorpay stays disabled until both keys are set.
    # Live keys (rzp_live_...) are refused unless RAZORPAY_ALLOW_LIVE=true.
    razorpay_key_id: str = Field(default="", alias="RAZORPAY_KEY_ID")
    razorpay_key_secret: str = Field(default="", alias="RAZORPAY_KEY_SECRET")
    razorpay_webhook_secret: str = Field(default="", alias="RAZORPAY_WEBHOOK_SECRET")
    razorpay_allow_live: bool = Field(default=False, alias="RAZORPAY_ALLOW_LIVE")
    # Demo checkout (no money moves). Disabled automatically in production.
    demo_checkout_enabled: bool = Field(default=True, alias="DEMO_CHECKOUT_ENABLED")
    store_currency: str = Field(default="USD", alias="STORE_CURRENCY")
    # Sales tax as a fraction (0.18 = 18%). 0 means tax is not configured.
    tax_rate: float = Field(default=0.0, ge=0, le=0.5, alias="TAX_RATE")

    # App
    app_env: str = Field(
        default="development",
        alias="APP_ENV",
    )

    # Stored as a raw string so the comma-separated form in .env.example
    # parses (pydantic-settings would otherwise require JSON for list fields).
    allowed_origins_raw: str = Field(
        default=DEFAULT_ALLOWED_ORIGINS,
        alias="ALLOWED_ORIGINS",
    )

    # Search reranker used by POST /api/semantic-search. "v1" is the baseline;
    # "v2" adds the catalogue category vocabulary and diversity backfill
    # (Phase 1, S1 + S2). Any other value fails at startup.
    # WS-H H-4: v2 with S3/S4/S5 is the default (eval/BASELINE.md §7:
    # NDCG@10 0.62 -> 0.87, out-of-catalogue 0/24 -> 24/24). v1 stays
    # selectable for comparison and rollback.
    search_rerank_version: Literal["v1", "v2"] = Field(
        default="v2",
        alias="SEARCH_RERANK_VERSION",
    )

    # v2 only (Phase 1, S4): soft downranking of children's products for
    # queries that are not about children. No effect when the version is v1.
    search_v2_kids_downrank: bool = Field(
        default=True,
        alias="SEARCH_V2_KIDS_DOWNRANK",
    )

    # v2 only (Phase 1, S3-lite): +0.25 for products matching an explicitly
    # requested pattern, and navy -> dark blue in colour matching.
    search_v2_attribute_boost: bool = Field(
        default=True,
        alias="SEARCH_V2_ATTRIBUTE_BOOST",
    )

    # v2 only (Phase 1, S5 hard tier): queries for product domains the
    # catalogue does not carry return no products and out_of_catalog=true,
    # decided before FAISS retrieval.
    search_v2_out_of_catalog: bool = Field(
        default=True,
        alias="SEARCH_V2_OUT_OF_CATALOG",
    )

    @property
    def allowed_origins(self) -> list[str]:
        return parse_origins(self.allowed_origins_raw)

    @property
    def is_development(self) -> bool:
        return self.app_env.strip().lower() in DEV_ENVIRONMENTS

    @model_validator(mode="after")
    def _validate_for_environment(self) -> "Settings":
        # Fail fast on malformed origins in every environment.
        origins = parse_origins(self.allowed_origins_raw)

        if self.is_development:
            return self

        problems = []

        if self.jwt_secret in KNOWN_PLACEHOLDER_SECRETS:
            problems.append("JWT_SECRET is a placeholder value")
        elif len(self.jwt_secret) < MIN_JWT_SECRET_LENGTH:
            problems.append(
                f"JWT_SECRET must be at least {MIN_JWT_SECRET_LENGTH} characters"
            )

        if "*" in origins:
            problems.append("ALLOWED_ORIGINS must not contain '*' outside development")

        if not origins:
            problems.append("ALLOWED_ORIGINS must list at least one origin")

        if problems:
            raise ValueError(
                f"Unsafe configuration for APP_ENV={self.app_env!r}: "
                + "; ".join(problems)
                + ". Generate a secret with: openssl rand -base64 48"
            )

        return self


settings = Settings()
