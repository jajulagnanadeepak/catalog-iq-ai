from typing import Optional,Literal
from pydantic import BaseModel, EmailStr,Field, field_validator

from utils.security import BCRYPT_MAX_PASSWORD_BYTES, password_byte_length


# ── Auth schemas ────────────────────────────────────────────────────────────

class SignupRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    full_name: Optional[str] = Field(default=None, max_length=100)

    @field_validator("email", mode="before")
    @classmethod
    def normalize_email(cls, value):
        if isinstance(value, str):
            return value.strip().lower()
        return value

    @field_validator("password")
    @classmethod
    def password_fits_bcrypt(cls, value):
        # bcrypt uses at most 72 bytes; count UTF-8 bytes, not characters.
        if password_byte_length(value) > BCRYPT_MAX_PASSWORD_BYTES:
            raise ValueError(
                f"Password must be at most {BCRYPT_MAX_PASSWORD_BYTES} bytes "
                "when UTF-8 encoded."
            )
        return value


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)

    @field_validator("email", mode="before")
    @classmethod
    def normalize_email(cls, value):
        if isinstance(value, str):
            return value.strip().lower()
        return value


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"


class TokenData(BaseModel):
    user_id: Optional[str] = None
    email: Optional[str] = None
    # Token version (WS-B4 B4-3). Tokens issued before it existed count as 0.
    token_version: int = 0
    # Set by get_required_user from the users collection (WS-M / B4-5); a
    # role claim inside a token is never trusted.
    role: str = "customer"


class UserProfile(BaseModel):
    id: str
    email: EmailStr
    full_name: Optional[str] = None
    preferred_size: Optional[str] = None
    style_keywords: Optional[str] = None
    is_active: bool = True
    role: str = "customer"
    phone: Optional[str] = None


PHONE_PATTERN = r"^\+?[0-9][0-9 \-]{6,18}[0-9]$"


class UpdateProfileRequest(BaseModel):
    full_name: Optional[str] = Field(default=None, max_length=100)
    # Empty string clears the phone number.
    phone: Optional[str] = Field(default=None, max_length=20, pattern=r"^$|" + PHONE_PATTERN)
    preferred_size: Optional[str] = Field(default=None, max_length=50)
    style_keywords: Optional[str] = Field(default=None, max_length=200)



# ── Intent schemas ───────────────────────────────────────────────────────────

class IntentEventPayload(BaseModel):
    session_id: str = Field(min_length=1, max_length=128)
    # "purchase" is not accepted from clients (WS-B3 B3-4, S-06): it carries the
    # most weight and must come from a server-side order flow, not a request.
    event_type: Literal["view", "click", "wishlist", "cart"]
    category: Optional[str] = Field(default=None, max_length=100)
    product_id: Optional[str] = Field(default=None, max_length=128)

    @field_validator("session_id", mode="before")
    @classmethod
    def normalize_session_id(cls, value):
        if isinstance(value, str):
            value = value.strip()
            if not value:
                raise ValueError("Session ID cannot be empty")
        return value

    @field_validator("category", mode="before")
    @classmethod
    def normalize_category(cls, value):
        if isinstance(value, str):
            value = value.strip()
            return value or None
        return value

    @field_validator("product_id", mode="before")
    @classmethod
    def normalize_product_id(cls, value):
        if isinstance(value, str):
            value = value.strip()
            return value or None
        return value

