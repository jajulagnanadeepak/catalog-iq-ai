from fastapi import APIRouter, Depends, HTTPException

from core.rate_limit import INTENT_EVENT_PER_IP, per_ip

from models.schemas import (
    IntentEventPayload,
)

from services.session_intent_service import (
    session_intent_service,
)


router = APIRouter(
    prefix="/intent",
    tags=["Intent"],
)

@router.post(
    "/event",
    summary="Record user behavior event",
    dependencies=[Depends(per_ip(INTENT_EVENT_PER_IP))],
)
async def record_intent_event(
    payload: IntentEventPayload,
):

    try:

        result = await session_intent_service.record_event(
            session_id=payload.session_id,
            event_type=payload.event_type,
            category=payload.category,
            product_id=payload.product_id,
        )

        return {
            "success": True,
            "event": {
                "type": payload.event_type,
                "category": payload.category,
                "product_id": payload.product_id,
            },
            "intent": result,
        }

    except ValueError as exc:

        raise HTTPException(
            status_code=400,
            detail=str(exc),
        )