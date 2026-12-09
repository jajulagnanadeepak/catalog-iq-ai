from typing import Literal, Optional
from fastapi import APIRouter, HTTPException, Path, Query, status

from services.catalog import CatalogDataError, CatalogService
from services.product_service import ProductService

router = APIRouter(prefix="/products", tags=["Products"])


@router.get(
    "",
    summary="List products",
    description="Paginated, filtered and sorted store products.",
)
async def list_products(
    page: int = Query(1, ge=1, le=10_000, description="Page number (1-indexed)"),
    page_size: int = Query(8, ge=1, le=100, alias="pageSize"),
    category: Optional[str] = Query(None, max_length=60),
    min_price: Optional[float] = Query(None, alias="minPrice", ge=0, le=1_000_000),
    max_price: Optional[float] = Query(None, alias="maxPrice", ge=0, le=1_000_000),
    min_rating: Optional[float] = Query(None, alias="minRating", ge=0, le=5),
    sort: Optional[Literal["relevance", "price-asc", "price-desc", "rating", "newest", "popular", "discount"]] = None,
    q: Optional[str] = Query(None, max_length=100, description="Keyword search over name, brand, category, tags"),
    gender: Optional[Literal["men", "women", "unisex"]] = None,
    brand: Optional[str] = Query(None, max_length=400, description="Comma-separated brand names"),
    size: Optional[str] = Query(None, max_length=20),
    color: Optional[str] = Query(None, max_length=40),
    in_stock: Optional[bool] = Query(None, alias="inStock"),
    on_sale: Optional[bool] = Query(None, alias="onSale"),
    department: Optional[Literal["clothing"]] = None,
):
    brands = [b.strip() for b in brand.split(",") if b.strip()] if brand else None
    return await ProductService().list_products(
        page=page, page_size=page_size, sort=sort,
        category=category, min_price=min_price, max_price=max_price, min_rating=min_rating,
        q=q, gender=gender, brands=brands, size=size, color=color,
        in_stock=in_stock, on_sale=on_sale, department=department,
    )


@router.get("/facets", summary="Filter values with counts (brands, sizes, colours...)")
async def product_facets():
    return await ProductService().facets()


@router.get("/suggest", summary="Search autocomplete: products, brands and categories")
async def product_suggest(q: str = Query(..., min_length=1, max_length=100)):
    return await ProductService().suggest(q)


@router.get(
    "/{product_id}",
    summary="Get product by ID",
    description=(
        "Fetch one item from the unified catalogue (WS-C): a store product "
        "(price, stock, purchasable) or a reference-catalogue article from "
        "semantic search (no price; purchasable=false)."
    ),
)
async def get_product(product_id: str = Path(..., min_length=1, max_length=128)):
    try:
        item = await CatalogService().get_item(product_id)
    except CatalogDataError:
        item = None

    if item is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Product not found",
        )

    return item.model_dump()