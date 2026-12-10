"""
CatalogIQ AI — FastAPI application entry point.

Starts the API server with:
- CORS for the origins in settings.allowed_origins (ALLOWED_ORIGINS; default
  config.DEFAULT_ALLOWED_ORIGINS: http://localhost:<port> and
  http://127.0.0.1:<port> for ports 8080, 5173, 3000 and 8000)
- MongoDB Atlas connection lifecycle
- Versioned router at /api
- Swagger UI at /docs
- Health probes: /health (legacy), /health/live, /health/ready
"""

import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.staticfiles import StaticFiles
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from config import settings
from core.logging_config import configure_logging
from core.request_context import RequestIdMiddleware, unhandled_exception_handler
from core.security_headers import SecurityHeadersMiddleware
from database.connection import connect_db, close_db, get_database
from search import (
    SearchUnavailableError,
    get_search_engine,
    load_search_engine,
)
from services.session_intent_service import session_intent_service
from services.user_indexes import ensure_user_indexes
from utils.validation_errors import request_validation_exception_handler

from api.v1 import (
    products,
    intent,
    recommend,
    auth,
    budget_optimizer,
    commerce,
    newsletter,
    account,
    payments,
    admin,
)
from routes import (
    semantic_search,
    copilot,
    visual_search,
    stylist,
    seasonal,
)


configure_logging(settings.log_format, settings.log_level)
logger = logging.getLogger("catalogiq")


@asynccontextmanager
async def lifespan(app: FastAPI):
    await connect_db()
    await session_intent_service._ensure_indexes()
    await ensure_user_indexes(get_database())

    # Load the semantic search model + FAISS index once, off the event loop.
    # A missing index no longer prevents startup; /health/ready reports it.
    engine = await asyncio.to_thread(load_search_engine)
    if not engine.ready:
        logger.error("Semantic search unavailable: %s", engine.error)

    try:
        yield
    finally:
        await close_db()


def create_app() -> FastAPI:

    app = FastAPI(
        title="CatalogIQ AI API",
        description="AI-powered commerce intelligence API",
        version="0.1.0",
        # Interactive docs only in development (WS-B3 B3-2).
        docs_url="/docs" if settings.is_development else None,
        redoc_url="/redoc" if settings.is_development else None,
        openapi_url="/openapi.json" if settings.is_development else None,
        lifespan=lifespan,
    )

    app.add_middleware(SecurityHeadersMiddleware)
    app.add_middleware(RequestIdMiddleware)

    # ---------------- CORS ----------------

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.allowed_origins,
        # Bearer tokens, not cookies: no credentialed CORS needed (WS-B3).
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type"],
        expose_headers=["Retry-After"],
    )

    # ---------------- ROUTERS ----------------

    PREFIX = "/api"

    app.include_router(products.router, prefix=PREFIX)
    app.include_router(intent.router, prefix=PREFIX)
    app.include_router(recommend.router, prefix=PREFIX)
    app.include_router(auth.router, prefix=PREFIX)
    app.include_router(stylist.router, prefix=PREFIX)
    app.include_router(seasonal.router, prefix=PREFIX)
    app.include_router(visual_search.router, prefix=PREFIX)
    app.include_router(budget_optimizer.router, prefix=PREFIX)
    app.include_router(commerce.router, prefix=PREFIX)
    app.include_router(commerce.admin_router, prefix=PREFIX)
    app.include_router(newsletter.router, prefix=PREFIX)
    app.include_router(account.router, prefix=PREFIX)
    app.include_router(payments.router, prefix=PREFIX)
    app.include_router(payments.admin_router, prefix=PREFIX)
    app.include_router(admin.router, prefix=PREFIX)
    # Admin-uploaded product images (re-encoded WebP with server-chosen
    # names). For multi-instance deployments use object storage instead.
    try:
        admin.UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    except OSError:
        logger.warning("Upload directory %s is not writable; image uploads will fail.", admin.UPLOAD_DIR)
    app.mount(f"{PREFIX}/uploads/products", StaticFiles(directory=admin.UPLOAD_DIR, check_dir=False), name="product-uploads")

    # Semantic Search Router
    app.include_router(semantic_search.router, prefix=PREFIX)
    # AI Copilot Router
    app.include_router(copilot.router, prefix=PREFIX)

    # ---------------- ERRORS ----------------

    # Same 422 body as FastAPI's default, but non-finite numbers in the echoed
    # input (Infinity, NaN) no longer turn the 422 into a 500.
    app.add_exception_handler(
        RequestValidationError, request_validation_exception_handler
    )
    # WS-I I-4: generic 500 body with a request ID; details only in the log.
    app.add_exception_handler(Exception, unhandled_exception_handler)

    @app.exception_handler(SearchUnavailableError)
    async def search_unavailable_handler(
        request: Request, exc: SearchUnavailableError
    ):
        return JSONResponse(
            status_code=503,
            content={
                "detail": "Semantic search is temporarily unavailable.",
            },
        )

    # ---------------- HEALTH ----------------

    @app.get("/health", tags=["Health"])
    async def health():
        # Unchanged legacy response (used by existing clients).
        return {
            "status": "ok",
            "version": app.version,
        }

    @app.get("/health/live", tags=["Health"])
    async def health_live():
        """Process is up. Does not touch dependencies."""
        return {"status": "ok", "version": app.version}

    @app.get("/health/ready", tags=["Health"])
    async def health_ready():
        """Dependencies are usable: MongoDB reachable and search loaded."""
        checks: dict = {}
        ready = True

        try:
            db = get_database()
            await db.command("ping")
            catalog_count = await db["catalog_products"].estimated_document_count()
            checks["mongodb"] = {"ok": True, "catalog_products": catalog_count}
            if catalog_count == 0:
                checks["mongodb"]["warning"] = (
                    "catalog_products is empty - check DATABASE_NAME"
                )
        except Exception as exc:  # noqa: BLE001
            ready = False
            checks["mongodb"] = {"ok": False, "error": type(exc).__name__}

        search_status = get_search_engine().status()
        checks["semantic_search"] = {
            "ok": search_status["ready"],
            **search_status,
        }
        if not search_status["ready"]:
            ready = False

        content = {
            "status": "ready" if ready else "not_ready",
            "version": app.version,
            "checks": checks,
        }
        if settings.is_development:
            content["environment"] = settings.app_env
        else:
            # B3-3 (S-08): status codes only; no counts, error text or paths.
            content["checks"] = {name: {"ok": c["ok"]} for name, c in checks.items()}
        return JSONResponse(status_code=200 if ready else 503, content=content)

    return app


app = create_app()