"""JWT helpers (PyJWT).

WS-B4: replaced python-jose (unmaintained; CVE-2024-33663/33664). Tokens are
the same HS256/384/512 JWS format, so tokens issued before the switch keep
verifying until they expire.
"""

import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional

import jwt

from config import settings
from models.schemas import TokenData


def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    """Create a signed JWT access token."""
    to_encode = data.copy()
    now = datetime.now(timezone.utc)
    expire = now + (expires_delta or timedelta(minutes=settings.jwt_expire_minutes))
    # iat/jti identify each token; tv ties it to the user's token_version.
    to_encode.update({"exp": expire, "iat": now, "jti": uuid.uuid4().hex})
    to_encode.setdefault("tv", 0)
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
    version = payload.get("tv", 0)
    if not isinstance(version, int) or isinstance(version, bool):
        return None
    return TokenData(user_id=user_id, email=payload.get("email"), token_version=version)
