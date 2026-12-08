"""JWT helpers (PyJWT).

WS-B4: replaced python-jose (unmaintained; CVE-2024-33663/33664). Tokens are
the same HS256/384/512 JWS format, so tokens issued before the switch keep
verifying until they expire.
"""

from datetime import datetime, timedelta, timezone
from typing import Optional

import jwt

from config import settings
from models.schemas import TokenData


def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    """Create a signed JWT access token."""
    to_encode = data.copy()
    expire = datetime.now(timezone.utc) + (
        expires_delta or timedelta(minutes=settings.jwt_expire_minutes)
    )
    to_encode.update({"exp": expire})
    return jwt.encode(to_encode, settings.jwt_secret, algorithm=settings.jwt_algorithm)


def verify_token(token: str) -> Optional[TokenData]:
    """Decode and verify a JWT token. Returns None if invalid or expired."""
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret,
            # A single configured HMAC algorithm: "none" and asymmetric
            # algorithms are never accepted (no algorithm confusion).
            algorithms=[settings.jwt_algorithm],
            options={"require": ["exp", "sub"]},
        )
    except jwt.PyJWTError:
        return None
    user_id = payload.get("sub")
    if not isinstance(user_id, str) or not user_id:
        return None
    return TokenData(user_id=user_id, email=payload.get("email"))
