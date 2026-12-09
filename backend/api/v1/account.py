"""Account self-service: password, email, deletion and saved addresses (WS-P3).

Every route acts only on the authenticated user's own data. Sensitive
changes (password, email, deletion) require the current password. A password
or email change bumps ``token_version`` so every other session is signed out;
the caller gets a fresh token for this session.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Literal, Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Path, status
from pydantic import BaseModel, EmailStr, Field, field_validator, model_validator
from pymongo.errors import DuplicateKeyError

from core.rate_limit import LOGIN_PER_IP, enforce
from dependencies import get_db, get_required_user, user_query
from models.schemas import PHONE_PATTERN, TokenData, TokenResponse
from utils.jwt import create_access_token
from utils.security import BCRYPT_MAX_PASSWORD_BYTES, hash_password, password_byte_length, verify_password

router = APIRouter(prefix="/account", tags=["Account"])

MAX_ADDRESSES = 10


def _now() -> datetime:
    return datetime.now(timezone.utc)


async def _user_with_password(db, token: TokenData, password: str) -> dict:
    """Load the user and check the current password (uniform error)."""
    enforce(LOGIN_PER_IP, f"reauth:{token.user_id}")
    user = await db["users"].find_one(user_query(token.user_id))
    if not user or not verify_password(password, user.get("hashed_password", "")):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Current password is incorrect.")
    return user


def _fresh_token(user: dict, email: str, version: int) -> TokenResponse:
    return TokenResponse(access_token=create_access_token(
        {"sub": str(user["_id"]), "email": email, "tv": version}))


# ---- password & email ------------------------------------------------------

class PasswordChange(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)

    @field_validator("new_password")
    @classmethod
    def fits_bcrypt(cls, v: str) -> str:
        if password_byte_length(v) > BCRYPT_MAX_PASSWORD_BYTES:
            raise ValueError(f"Password must be at most {BCRYPT_MAX_PASSWORD_BYTES} bytes.")
        return v


@router.post("/password", response_model=TokenResponse, summary="Change password (signs out other sessions)")
async def change_password(body: PasswordChange, token: TokenData = Depends(get_required_user), db=Depends(get_db)):
    user = await _user_with_password(db, token, body.current_password)
    if verify_password(body.new_password, user["hashed_password"]):
        raise HTTPException(status_code=422, detail="The new password must be different.")
    version = int(user.get("token_version", 0)) + 1
    await db["users"].update_one(
        {"_id": user["_id"]},
        {"$set": {"hashed_password": hash_password(body.new_password), "token_version": version,
                  "password_changed_at": _now()}},
    )
    return _fresh_token(user, user["email"], version)


class EmailChange(BaseModel):
    new_email: EmailStr
    current_password: str = Field(min_length=1, max_length=128)

    @field_validator("new_email", mode="before")
    @classmethod
    def normalise(cls, v):
        return v.strip().lower() if isinstance(v, str) else v


@router.post("/email", response_model=TokenResponse, summary="Change email (signs out other sessions)")
async def change_email(body: EmailChange, token: TokenData = Depends(get_required_user), db=Depends(get_db)):
    user = await _user_with_password(db, token, body.current_password)
    email = str(body.new_email)
    if email == user["email"]:
        raise HTTPException(status_code=422, detail="That is already your email address.")
    version = int(user.get("token_version", 0)) + 1
    try:
        # The unique email index (WS-B4) makes this race-free.
        await db["users"].update_one({"_id": user["_id"]}, {"$set": {"email": email, "token_version": version}})
    except DuplicateKeyError:
        raise HTTPException(status_code=409, detail="That email address is already in use.")
    return _fresh_token(user, email, version)


# ---- deletion --------------------------------------------------------------

class DeleteAccount(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    confirm: Literal["DELETE"]


@router.post("/delete", status_code=status.HTTP_204_NO_CONTENT, summary="Permanently delete the account")
async def delete_account(body: DeleteAccount, token: TokenData = Depends(get_required_user), db=Depends(get_db)):
    user = await _user_with_password(db, token, body.current_password)
    if user.get("role") == "admin":
        # Avoid locking the store out of its last admin by accident.
        raise HTTPException(status_code=409, detail="Admin accounts must be demoted before deletion.")
    uid = str(user["_id"])
    await db["addresses"].delete_many({"user_id": uid})
    await db["carts"].delete_one({"_id": uid})
    # Orders are financial records: kept, but detached from personal data.
    await db["orders"].update_many(
        {"user_id": uid},
        {"$set": {"email": None, "customer_deleted": True, "shipping_address": None, "billing_address": None}},
    )
    await db["users"].delete_one({"_id": user["_id"]})


# ---- addresses -------------------------------------------------------------

class AddressIn(BaseModel):
    full_name: str = Field(min_length=2, max_length=100)
    phone: str = Field(pattern=PHONE_PATTERN, max_length=20)
    line1: str = Field(min_length=3, max_length=120)
    line2: Optional[str] = Field(default=None, max_length=120)
    city: str = Field(min_length=2, max_length=60)
    state: str = Field(min_length=2, max_length=60)
    postal_code: str = Field(min_length=3, max_length=12)
    country: str = Field(default="IN", pattern=r"^[A-Z]{2}$")
    is_default: bool = False

    @model_validator(mode="after")
    def check_postcode(self):
        code = self.postal_code.strip()
        if self.country == "IN" and not (len(code) == 6 and code.isdigit() and code[0] != "0"):
            raise ValueError("Indian PIN codes have 6 digits and do not start with 0.")
        if self.country != "IN" and not all(c.isalnum() or c in " -" for c in code):
            raise ValueError("Postal code may contain letters, digits, spaces and hyphens only.")
        self.postal_code = code
        return self


def serialise_address(doc: dict) -> dict:
    out = {k: v for k, v in doc.items() if k not in ("_id", "user_id")}
    out["id"] = str(doc["_id"])
    for key in ("created_at", "updated_at"):
        if isinstance(out.get(key), datetime):
            out[key] = out[key].isoformat()
    return out


async def _list(db, uid: str) -> list[dict]:
    docs = await db["addresses"].find({"user_id": uid}).sort("created_at", 1).to_list(length=MAX_ADDRESSES)
    return [serialise_address(d) for d in sorted(docs, key=lambda d: not d.get("is_default"))]


async def _set_default(db, uid: str, address_id: ObjectId) -> None:
    await db["addresses"].update_many({"user_id": uid, "_id": {"$ne": address_id}}, {"$set": {"is_default": False}})
    await db["addresses"].update_one({"_id": address_id, "user_id": uid}, {"$set": {"is_default": True}})


def _oid(address_id: str) -> ObjectId:
    if not ObjectId.is_valid(address_id):
        raise HTTPException(status_code=404, detail="Address not found.")
    return ObjectId(address_id)


@router.get("/addresses", summary="Saved addresses (default first)")
async def list_addresses(token: TokenData = Depends(get_required_user), db=Depends(get_db)):
    return await _list(db, token.user_id)


@router.post("/addresses", status_code=201, summary="Add an address")
async def add_address(body: AddressIn, token: TokenData = Depends(get_required_user), db=Depends(get_db)):
    uid = token.user_id
    count = await db["addresses"].count_documents({"user_id": uid})
    if count >= MAX_ADDRESSES:
        raise HTTPException(status_code=422, detail=f"You can save at most {MAX_ADDRESSES} addresses.")
    doc = {**body.model_dump(), "user_id": uid, "created_at": _now(), "_id": ObjectId()}
    doc["is_default"] = bool(body.is_default or count == 0)
    await db["addresses"].insert_one(doc)
    if doc["is_default"]:
        await _set_default(db, uid, doc["_id"])
    return await _list(db, uid)


@router.put("/addresses/{address_id}", summary="Edit an address")
async def edit_address(body: AddressIn, address_id: str = Path(max_length=40),
                       token: TokenData = Depends(get_required_user), db=Depends(get_db)):
    uid, oid = token.user_id, _oid(address_id)
    fields = body.model_dump()
    make_default = fields.pop("is_default")
    result = await db["addresses"].update_one({"_id": oid, "user_id": uid}, {"$set": {**fields, "updated_at": _now()}})
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Address not found.")
    if make_default:
        await _set_default(db, uid, oid)
    return await _list(db, uid)


@router.post("/addresses/{address_id}/default", summary="Make an address the default")
async def default_address(address_id: str = Path(max_length=40),
                          token: TokenData = Depends(get_required_user), db=Depends(get_db)):
    uid, oid = token.user_id, _oid(address_id)
    if await db["addresses"].find_one({"_id": oid, "user_id": uid}) is None:
        raise HTTPException(status_code=404, detail="Address not found.")
    await _set_default(db, uid, oid)
    return await _list(db, uid)


@router.delete("/addresses/{address_id}", summary="Delete an address")
async def delete_address(address_id: str = Path(max_length=40),
                         token: TokenData = Depends(get_required_user), db=Depends(get_db)):
    uid, oid = token.user_id, _oid(address_id)
    doc = await db["addresses"].find_one_and_delete({"_id": oid, "user_id": uid})
    if doc is None:
        raise HTTPException(status_code=404, detail="Address not found.")
    if doc.get("is_default"):
        nxt = await db["addresses"].find_one({"user_id": uid}, sort=[("created_at", 1)])
        if nxt:
            await _set_default(db, uid, nxt["_id"])
    return await _list(db, uid)
