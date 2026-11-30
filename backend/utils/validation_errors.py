"""Request-validation (422) responses that can always be serialised.

FastAPI's default handler echoes each rejected value in ``detail[].input``.
When that value is a non-finite float (``Infinity``, ``-Infinity``, ``NaN``),
encoding the 422 body as JSON fails and the client receives a 500 instead.

This handler builds the same body as FastAPI's default
(``{"detail": jsonable_encoder(exc.errors())}``, status 422) and replaces only
non-finite floats with their JSON-style names (``"Infinity"``, ``"-Infinity"``,
``"NaN"``). Every other 422 response is unchanged.
"""

import math
from typing import Any

from fastapi import Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.status import HTTP_422_UNPROCESSABLE_ENTITY


def _finite_safe(value: Any) -> Any:
    """Return ``value`` with non-finite floats replaced by strings, recursively."""
    if isinstance(value, float) and not math.isfinite(value):
        if math.isnan(value):
            return "NaN"
        return "Infinity" if value > 0 else "-Infinity"
    if isinstance(value, dict):
        return {key: _finite_safe(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [_finite_safe(item) for item in value]
    return value


async def request_validation_exception_handler(
    request: Request, exc: RequestValidationError
) -> JSONResponse:
    return JSONResponse(
        status_code=HTTP_422_UNPROCESSABLE_ENTITY,
        content={"detail": _finite_safe(jsonable_encoder(exc.errors()))},
    )
