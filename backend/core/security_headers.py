"""Security response headers for the JSON API (WS-B3 B3-2; S-07).

The frontend's own CSP is a WS-J deployment concern; these headers cover
the API responses. Swagger/ReDoc pages (development only) keep working
because the strict CSP is skipped for them.
"""

from starlette.middleware.base import BaseHTTPMiddleware

from config import settings

BASE_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Cross-Origin-Opener-Policy": "same-origin",
}
API_CSP = "default-src 'none'; frame-ancestors 'none'"
DOCS_PATHS = ("/docs", "/redoc", "/openapi.json")


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request, call_next):
        response = await call_next(request)
        headers = response.headers
        for name, value in BASE_HEADERS.items():
            headers.setdefault(name, value)
        if not request.url.path.startswith(DOCS_PATHS):
            headers.setdefault("Content-Security-Policy", API_CSP)
        if request.url.path.startswith("/api/auth"):
            headers["Cache-Control"] = "no-store"
        if not settings.is_development:
            headers.setdefault(
                "Strict-Transport-Security", "max-age=31536000; includeSubDomains"
            )
        return response
