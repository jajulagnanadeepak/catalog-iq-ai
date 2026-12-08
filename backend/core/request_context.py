"""Request IDs and the global 500 handler (WS-I I-4).

Every response carries ``X-Request-ID`` (the client's value if it is a safe
token, otherwise a new one). Unhandled exceptions are logged with that ID and
the traceback, and the client gets only a generic body with the same ID, so a
report can be matched to the log without leaking internals.
"""

import logging
import re
import time
import uuid
from contextvars import ContextVar

from fastapi import Request
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

logger = logging.getLogger("catalogiq.errors")
access_logger = logging.getLogger("catalogiq.access")

REQUEST_ID_HEADER = "X-Request-ID"
_SAFE_ID = re.compile(r"^[A-Za-z0-9._-]{1,64}$")
request_id_var: ContextVar[str] = ContextVar("request_id", default="-")


class RequestIdMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        incoming = request.headers.get(REQUEST_ID_HEADER, "")
        request_id = incoming if _SAFE_ID.match(incoming) else uuid.uuid4().hex
        token = request_id_var.set(request_id)
        request.state.request_id = request_id
        started = time.perf_counter()
        status = 500
        try:
            response = await call_next(request)
            status = response.status_code
            response.headers[REQUEST_ID_HEADER] = request_id
            return response
        finally:
            # WS-J J-1: one access line per request (no query string or body).
            duration_ms = round((time.perf_counter() - started) * 1000, 1)
            access_logger.info(
                "%s %s %s %.1fms", request.method, request.url.path, status, duration_ms,
                extra={"method": request.method, "path": request.url.path,
                       "status": status, "duration_ms": duration_ms},
            )
            request_id_var.reset(token)


async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    request_id = getattr(request.state, "request_id", None) or uuid.uuid4().hex
    logger.error(
        "Unhandled error [%s] %s %s",
        request_id,
        request.method,
        request.url.path,
        exc_info=(type(exc), exc, exc.__traceback__),
    )
    return JSONResponse(
        status_code=500,
        content={"detail": "Internal server error.", "request_id": request_id},
        headers={REQUEST_ID_HEADER: request_id},
    )
