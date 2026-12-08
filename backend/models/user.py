from typing import Optional
from pydantic import BaseModel, EmailStr, Field
from datetime import datetime, timezone


def utc_now() -> datetime:
    """Timezone-aware UTC (datetime.utcnow() is deprecated; WS-I I-3)."""
    return datetime.now(timezone.utc)


class User(BaseModel):
    id: str = Field(alias="_id")
    email: EmailStr
    full_name: Optional[str] = None
    created_at: datetime = Field(default_factory=utc_now)
    is_active: bool = True

    model_config = {"populate_by_name": True}


class UserInDB(BaseModel):
    """Stored in MongoDB — includes hashed password."""

    email: str
    full_name: Optional[str] = None
    hashed_password: str
    created_at: datetime = Field(default_factory=utc_now)
    is_active: bool = True
    # Bumped by /auth/logout: every token with an older version stops working.
    token_version: int = 0
