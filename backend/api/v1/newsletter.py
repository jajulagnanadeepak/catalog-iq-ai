"""Newsletter sign-up. Stores the address only; this demo sends no email."""

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, EmailStr, Field

from core.rate_limit import Limit, per_ip
from dependencies import get_db

NEWSLETTER_LIMIT = Limit("newsletter", 5, 3600)

router = APIRouter(tags=["Newsletter"])


class NewsletterBody(BaseModel):
    email: EmailStr = Field(max_length=254)


@router.post("/newsletter", status_code=status.HTTP_202_ACCEPTED, summary="Join the newsletter",
             dependencies=[Depends(per_ip(NEWSLETTER_LIMIT))])
async def subscribe(body: NewsletterBody, db=Depends(get_db)):
    email = body.email.strip().lower()
    # Idempotent upsert keyed by the address; the same reply whether or not it
    # was already subscribed, so the endpoint can't be used to test addresses.
    await db["newsletter_subscribers"].update_one(
        {"_id": email},
        {"$setOnInsert": {"subscribed_at": datetime.now(timezone.utc)}},
        upsert=True,
    )
    return {"status": "subscribed"}
