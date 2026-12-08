"""WS-B4: PyJWT migration, algorithm restriction and login timing (S-03, S-10, S-11)."""

import base64
import json
from datetime import timedelta

import jwt as pyjwt
import pytest
from fastapi import HTTPException
from pydantic import ValidationError

import api.v1.auth as auth_module
import utils.jwt as jwt_utils
from api.v1.auth import login
from config import Settings
from models.schemas import LoginRequest
from utils.jwt import create_access_token, verify_token

# Minted by the previous python-jose 3.3.0 code path (HS256, exp = 2100-01-01).
LEGACY_SECRET = "legacy-test-secret-0123456789abcdef0123"
LEGACY_JOSE_TOKEN = (
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9."
    "eyJzdWIiOiI1MDdmMWY3N2JjZjg2Y2Q3OTk0MzkwMTEiLCJlbWFpbCI6ImxlZ2FjeUBleGFtcGxlLmNvbSIsImV4cCI6NDEwMjQ0NDgwMH0."
    "pz7tGxGJlXjp-PAJfuJ182n1oUdRphTTmfq33-Jhklc"
)


@pytest.fixture
def secret(monkeypatch):
    monkeypatch.setattr(jwt_utils.settings, "jwt_secret", LEGACY_SECRET)
    monkeypatch.setattr(jwt_utils.settings, "jwt_algorithm", "HS256")
    return LEGACY_SECRET


def b64(obj):
    return base64.urlsafe_b64encode(json.dumps(obj).encode()).rstrip(b"=").decode()


def test_token_issued_by_python_jose_still_verifies(secret):
    data = verify_token(LEGACY_JOSE_TOKEN)
    assert data is not None
    assert data.user_id == "507f1f77bcf86cd799439011"
    assert data.email == "legacy@example.com"


def test_round_trip(secret):
    token = create_access_token({"sub": "u1", "email": "a@example.com"})
    data = verify_token(token)
    assert (data.user_id, data.email) == ("u1", "a@example.com")


def test_expired_token_rejected(secret):
    token = create_access_token({"sub": "u1"}, expires_delta=timedelta(seconds=-5))
    assert verify_token(token) is None


def test_wrong_secret_rejected(secret):
    token = pyjwt.encode({"sub": "u1", "exp": 4102444800}, "x" * 40, algorithm="HS256")
    assert verify_token(token) is None


def test_alg_none_rejected(secret):
    token = f"{b64({'alg': 'none', 'typ': 'JWT'})}.{b64({'sub': 'u1', 'exp': 4102444800})}."
    assert verify_token(token) is None


def test_other_hmac_algorithm_rejected(secret):
    token = pyjwt.encode({"sub": "u1", "exp": 4102444800}, secret * 2, algorithm="HS512")
    assert verify_token(token) is None


def test_missing_exp_or_sub_rejected(secret):
    assert verify_token(pyjwt.encode({"sub": "u1"}, secret, algorithm="HS256")) is None
    assert verify_token(pyjwt.encode({"exp": 4102444800}, secret, algorithm="HS256")) is None


def test_garbage_token_rejected(secret):
    assert verify_token("not.a.token") is None


@pytest.mark.parametrize("alg", ["none", "RS256", "ES256", "hs256"])
def test_non_hmac_jwt_algorithm_setting_refused(alg, monkeypatch):
    monkeypatch.setenv("JWT_ALGORITHM", alg)
    with pytest.raises(ValidationError):
        Settings()


@pytest.mark.parametrize("alg", ["HS256", "HS384", "HS512"])
def test_hmac_jwt_algorithm_setting_accepted(alg, monkeypatch):
    monkeypatch.setenv("JWT_ALGORITHM", alg)
    assert Settings().jwt_algorithm == alg


async def test_unknown_email_login_still_runs_a_bcrypt_check(mock_db_users, monkeypatch):
    calls = []
    monkeypatch.setattr(auth_module, "burn_password_check", lambda pw: calls.append(pw))
    mock_db_users.find_one.return_value = None

    with pytest.raises(HTTPException) as exc:
        await login(LoginRequest(email="nobody@example.com", password="StrongPassword123!"),
                    {"users": mock_db_users})

    assert exc.value.status_code == 401
    assert exc.value.detail == "Incorrect email or password."
    assert calls == ["StrongPassword123!"]


@pytest.fixture
def mock_db_users():
    from unittest.mock import AsyncMock, MagicMock
    col = MagicMock()
    col.find_one = AsyncMock()
    return col
