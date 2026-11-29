from fastapi import APIRouter, Depends
from motor.motor_asyncio import AsyncIOMotorDatabase
from dependencies import get_db
from models.schemas import SearchPayload
from services.search_service import SearchService

router = APIRouter(prefix="/search", tags=["Search"])


@router.post(
    "",
    summary="Legacy keyword product search",
    deprecated=True,
    description=(
        "Deprecated legacy endpoint. Keyword search over the demo `products` collection: "
        "documents are scored by query-token overlap with name, brand, category, tags and "
        "description, with optional category, price and rating filters, sorting and pagination. "
        "Returns items with an interpretation string and per-item match scores. "
        "Use POST /api/semantic-search for semantic search."
    ),
)
async def search_products(
    payload: SearchPayload,
    db: AsyncIOMotorDatabase = Depends(get_db),
):
    service = SearchService(db)
    return await service.search(payload)
