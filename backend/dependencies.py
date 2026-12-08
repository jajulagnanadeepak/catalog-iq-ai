"""
FastAPI dependency injection helpers.
- get_db: provides an AsyncIOMotorDatabase per request
- get_current_user: optional JWT auth (signature and expiry only)
- get_required_user: JWT auth plus a live account check (WS-B4 B4-3)
"""

from typing import Annotated, Optional

from bson import ObjectId
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from motor.motor_asyncio import AsyncIOMotorDatabase

from database.connection import get_database
from models.schemas import TokenData
from utils.jwt import verify_token

bearer_scheme = HTTPBearer(auto_error=False)


def get_db() -> AsyncIOMotorDatabase:
    """Inject the shared MongoDB database instance."""
    return get_database()


def user_query(user_id: str) -> dict:
    return {"_id": ObjectId(user_id)} if ObjectId.is_valid(user_id) else {"_id": user_id}


async def get_current_user(
    credentials: Annotated[Optional[HTTPAuthorizationCredentials], Depends(bearer_scheme)],
) -> Optional[TokenData]:
    """
    Optional auth dependency.
    Returns TokenData if a valid Bearer token is provided, otherwise None.
    Use `get_required_user` for protected endpoints.
    """
    if credentials is None:
        return None
    return verify_token(credentials.credentials)


def _unauthorized(detail: str = "Not authenticated") -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=detail,
        headers={"WWW-Authenticate": "Bearer"},
    )


async def get_required_user(
    token_data: Annotated[Optional[TokenData], Depends(get_current_user)],
    db: Annotated[AsyncIOMotorDatabase, Depends(get_db)],
) -> TokenData:
    """Require a valid token for an account that still exists, is active and
    has not been logged out since the token was issued (S-05)."""
    if token_data is None or not token_data.user_id:
        raise _unauthorized()

    user = await db["users"].find_one(
        user_query(token_data.user_id), {"is_active": 1, "token_version": 1, "role": 1}
    )
    if not user or user.get("token_version", 0) != token_data.token_version:
        raise _unauthorized("Session is no longer valid. Please log in again.")
    if not user.get("is_active", True):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account is inactive. Please contact support.",
        )
    role = user.get("role")
    return token_data.model_copy(update={"role": role if role in ROLES else "customer"})


ROLES = {"customer", "admin"}


async def require_admin(
    user: Annotated[TokenData, Depends(get_required_user)],
) -> TokenData:
    """WS-M / B4-5: admin-only routes. Roles are granted only via
    ``python -m scripts.grant_admin`` (never through the API)."""
    if user.role != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin access required.")
    return user
