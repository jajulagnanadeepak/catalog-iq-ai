from datetime import datetime
from typing import Optional

from pydantic import BaseModel, Field


class Product(BaseModel):
    id: str = Field(alias="_id")
    name: str
    brand: str
    category: str
    price: float
    currency: str = "USD"
    original_price: Optional[float] = None
    # Ratings exist only on the original seed products and are demo data;
    # products without a rating keep None (nothing is invented).
    rating: Optional[float] = None
    reviews: Optional[int] = None
    image: str
    images: list[str] = Field(default_factory=list)
    colors: list[str] = Field(default_factory=list)
    sizes: list[str] = Field(default_factory=list)
    tags: list[str] = Field(default_factory=list)
    description: str = ""
    in_stock: bool = True
    gender: Optional[str] = None
    product_type: Optional[str] = None
    sku: Optional[str] = None
    specs: dict[str, str] = Field(default_factory=dict)
    demo: bool = False
    created_at: Optional[datetime] = None

    model_config = {"populate_by_name": True, "extra": "ignore"}
