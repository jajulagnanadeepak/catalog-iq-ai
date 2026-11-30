import logging
from typing import Callable, Coroutine, Optional

from fastapi import APIRouter, Depends, Request, Response
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.routing import APIRoute
from motor.motor_asyncio import AsyncIOMotorDatabase
from starlette.exceptions import HTTPException as StarletteHTTPException

from dependencies import get_db
from models.schemas import SearchPayload
from services.search_service import SearchService

# ── Deprecation safeguards (WS-E3.36-S2) ─────────────────────────────────────
#
# POST /api/search is deprecated in favour of POST /api/semantic-search.
# Every response from this route carries RFC 9745 / RFC 8288 headers, and each
# call writes one allowlisted log line so usage can be counted before removal.

deprecation_logger = logging.getLogger("catalogiq.deprecation")

# RFC 9745 structured-field date: the WS-E3.36-S0 merge (2026-11-29T21:39:28Z).
DEPRECATION = "@1795988368"
SUCCESSOR_LINK = '</api/semantic-search>; rel="successor-version"'
# RFC 8594 HTTP-date. Deliberately unset: no retirement date has been approved.
# When one is, set it here; the header and its OpenAPI entry then appear.
SUNSET: Optional[str] = None


def deprecation_headers() -> dict[str, str]:
    headers = {"Deprecation": DEPRECATION, "Link": SUCCESSOR_LINK}
    if SUNSET is not None:
        headers["Sunset"] = SUNSET
    return headers


def _openapi_headers() -> dict:
    headers = {
        "Deprecation": {
            "description": "RFC 9745 date on which this endpoint was deprecated.",
            "schema": {"type": "string", "example": DEPRECATION},
        },
        "Link": {
            "description": "RFC 8288 link to the replacement endpoint, POST /api/semantic-search.",
            "schema": {"type": "string", "example": SUCCESSOR_LINK},
        },
    }
    if SUNSET is not None:
        headers["Sunset"] = {
            "description": "RFC 8594 date after which this endpoint will be removed.",
            "schema": {"type": "string", "example": SUNSET},
        }
    return headers


class DeprecatedRoute(APIRoute):
    """APIRoute that adds deprecation headers and logs each call.

    Used only as the route_class of the legacy search router below, so no
    other route is affected. Unhandled exceptions become a 500 outside the
    route (ServerErrorMiddleware), so those responses carry no headers.
    """

    def get_route_handler(self) -> Callable[[Request], Coroutine[None, None, Response]]:
        handler = super().get_route_handler()
        path = self.path  # route template, never the raw URL or query string

        async def deprecated_handler(request: Request) -> Response:
            try:
                response = await handler(request)
            except RequestValidationError as exc:
                # A 422 is normally rendered by the app-level exception handler,
                # after this route has returned, so headers could not be added.
                # Render it here with FastAPI's own default handler instead. The
                # app registers no custom RequestValidationError handler, so the
                # status, body and headers are exactly what clients got before.
                response = await request_validation_exception_handler(request, exc)
            except StarletteHTTPException as exc:
                # Keep the exception (and so the app's handler and body); just
                # add the headers to any it already carries.
                exc.headers = {**(exc.headers or {}), **deprecation_headers()}
                _log_call(request.method, path, exc.status_code)
                raise
            except Exception:
                _log_call(request.method, path, 500)
                raise

            response.headers.update(deprecation_headers())
            _log_call(request.method, path, response.status_code)
            return response

        return deprecated_handler


def _log_call(method: str, path: str, status_code: int) -> None:
    # Allowlist only: no body, query, query string, headers, client IP or
    # User-Agent.
    deprecation_logger.warning(
        "deprecated_endpoint_called method=%s path=%s status=%s",
        method,
        path,
        status_code,
        extra={
            "event": "deprecated_endpoint_called",
            "method": method,
            "path": path,
            "status_code": status_code,
        },
    )


router = APIRouter(prefix="/search", tags=["Search"], route_class=DeprecatedRoute)


@router.post(
    "",
    summary="Legacy keyword product search",
    deprecated=True,
    description=(
        "Deprecated legacy endpoint. Keyword search over the demo `products` collection: "
        "documents are scored by query-token overlap with name, brand, category, tags and "
        "description, with optional category, price and rating filters, sorting and pagination. "
        "Returns items with an interpretation string and per-item match scores. "
        "Use POST /api/semantic-search for semantic search."
    ),
    responses={
        200: {"headers": _openapi_headers()},
        # Declaring 422 here replaces FastAPI's automatic entry, so its
        # description and HTTPValidationError schema are restated unchanged.
        422: {
            "description": "Validation Error",
            "content": {
                "application/json": {
                    "schema": {"$ref": "#/components/schemas/HTTPValidationError"}
                }
            },
            "headers": _openapi_headers(),
        },
    },
)
async def search_products(
    payload: SearchPayload,
    db: AsyncIOMotorDatabase = Depends(get_db),
):
    service = SearchService(db)
    return await service.search(payload)
