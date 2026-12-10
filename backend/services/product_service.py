"""
ProductService: filtering, sorting, paginating, facets and suggestions for the
store catalogue in MongoDB. No AI logic; pure database operations.

User input never reaches MongoDB as an operator: every filter value is a plain
string or number placed inside an operator this module chooses, and free text
is escaped before it is used in a regular expression.
"""

import re
from typing import Optional

from database.connection import get_database
from models.product import Product

CLOTHING_CATEGORIES = ["Outerwear", "Tops", "Dresses", "Trousers"]
GENDERS = {"men", "women", "unisex"}
SORTS = {"relevance", "price-asc", "price-desc", "rating", "newest", "popular", "discount"}
MAX_TEXT = 100


def _ci_exact(value: str) -> dict:
    return {"$regex": f"^{re.escape(value)}$", "$options": "i"}


def build_query(
    category: Optional[str] = None,
    min_price: Optional[float] = None,
    max_price: Optional[float] = None,
    min_rating: Optional[float] = None,
    q: Optional[str] = None,
    gender: Optional[str] = None,
    brands: Optional[list[str]] = None,
    size: Optional[str] = None,
    color: Optional[str] = None,
    in_stock: Optional[bool] = None,
    on_sale: Optional[bool] = None,
    department: Optional[str] = None,
) -> dict:
    """Pure: request filters -> MongoDB query. Tested without a database."""
    clauses: list[dict] = []
    if category and category.lower() != "all":
        clauses.append({"category": category})
    if department and department.lower() == "clothing":
        clauses.append({"category": {"$in": CLOTHING_CATEGORIES}})
    price: dict = {}
    if min_price is not None:
        price["$gte"] = min_price
    if max_price is not None:
        price["$lte"] = max_price
    if price:
        clauses.append({"price": price})
    if min_rating is not None:
        clauses.append({"rating": {"$gte": min_rating}})
    if gender and gender.lower() in GENDERS:
        g = gender.lower()
        # "Men" and "Women" include unisex items, as shoppers expect.
        clauses.append({"gender": {"$in": [g, "unisex"]} if g != "unisex" else "unisex"})
    if brands:
        clauses.append({"$or": [{"brand": _ci_exact(b)} for b in brands[:20]]})
    if size:
        clauses.append({"sizes": size})
    if color:
        clauses.append({"colors": {"$regex": re.escape(color), "$options": "i"}})
    if in_stock:
        clauses.append({"in_stock": {"$ne": False}})
    if on_sale:
        clauses.append({"$expr": {"$gt": [{"$ifNull": ["$original_price", 0]}, "$price"]}})
    if q and q.strip():
        words = [w for w in re.split(r"\s+", q.strip()[:MAX_TEXT]) if w][:8]
        for w in words:
            pattern = {"$regex": re.escape(w), "$options": "i"}
            clauses.append({"$or": [
                {"name": pattern}, {"brand": pattern}, {"category": pattern},
                {"tags": pattern}, {"product_type": pattern}, {"colors": pattern},
            ]})
    if not clauses:
        return {}
    return clauses[0] if len(clauses) == 1 else {"$and": clauses}


NOT_ARCHIVED = {"archived": {"$ne": True}}


def visible(query: dict) -> dict:
    """Storefront view: archived products (admin "delete") are hidden."""
    return {"$and": [query, NOT_ARCHIVED]} if query else dict(NOT_ARCHIVED)


def sort_spec(sort: Optional[str]) -> list[tuple[str, int]]:
    return {
        "price-asc": [("price", 1), ("_id", 1)],
        "price-desc": [("price", -1), ("_id", 1)],
        "rating": [("rating", -1), ("reviews", -1), ("_id", 1)],
        "newest": [("created_at", -1), ("_id", -1)],
        "popular": [("reviews", -1), ("rating", -1), ("_id", 1)],
    }.get(sort or "", [("name", 1), ("_id", 1)])


class ProductService:

    @property
    def collection(self):
        """Always the current collection (survives a client reconnect)."""
        return get_database()["products"]

    async def list_products(
        self,
        page: int = 1,
        page_size: int = 8,
        sort: Optional[str] = None,
        **filters,
    ) -> dict:
        query = visible(build_query(**filters))
        total = await self.collection.count_documents(query)
        skip = (page - 1) * page_size

        if sort == "discount":
            pipeline = [
                {"$match": query},
                {"$addFields": {"_discount": {"$subtract": [
                    {"$ifNull": ["$original_price", "$price"]}, "$price"]}}},
                {"$sort": {"_discount": -1, "_id": 1}},
                {"$skip": skip},
                {"$limit": page_size},
            ]
            docs = await self.collection.aggregate(pipeline).to_list(length=page_size)
        else:
            cursor = self.collection.find(query).sort(sort_spec(sort)).skip(skip).limit(page_size)
            docs = await cursor.to_list(length=page_size)

        return {
            "items": [self._to_product(d).model_dump(by_alias=False) for d in docs],
            "page": page,
            "page_size": page_size,
            "total": total,
        }

    async def facets(self) -> dict:
        """Distinct values with counts, for the filter panel."""
        docs = await self.collection.find(
            dict(NOT_ARCHIVED), {"brand": 1, "category": 1, "sizes": 1, "colors": 1, "gender": 1, "price": 1}
        ).to_list(length=5000)

        def count(values):
            out: dict[str, int] = {}
            for v in values:
                if isinstance(v, str) and v.strip():
                    out[v] = out.get(v, 0) + 1
            return [{"value": k, "count": n} for k, n in sorted(out.items(), key=lambda kv: kv[0].lower())]

        prices = [d["price"] for d in docs if isinstance(d.get("price"), (int, float))]
        return {
            "brands": count(d.get("brand") for d in docs),
            "categories": count(d.get("category") for d in docs),
            "sizes": count(s for d in docs for s in d.get("sizes") or []),
            "colors": count(c for d in docs for c in d.get("colors") or []),
            "genders": count(d.get("gender") for d in docs),
            "price_range": {"min": min(prices), "max": max(prices)} if prices else None,
            "total": len(docs),
        }

    async def suggest(self, q: str, limit: int = 6) -> dict:
        """Autocomplete: matching products, brands and categories."""
        q = q.strip()[:MAX_TEXT]
        if not q:
            return {"products": [], "brands": [], "categories": []}
        pattern = {"$regex": re.escape(q), "$options": "i"}
        docs = await self.collection.find(
            visible({"$or": [{"name": pattern}, {"brand": pattern}, {"category": pattern},
                             {"tags": pattern}, {"product_type": pattern}]}),
            {"name": 1, "brand": 1, "category": 1, "image": 1, "price": 1, "currency": 1},
        ).limit(50).to_list(length=50)
        low = q.lower()
        brands = sorted({d["brand"] for d in docs if low in str(d.get("brand", "")).lower()})
        cats = sorted({d["category"] for d in docs if low in str(d.get("category", "")).lower()})
        ranked = sorted(docs, key=lambda d: (not str(d.get("name", "")).lower().startswith(low), d.get("name", "")))
        return {
            "products": [
                {"id": str(d["_id"]), "name": d.get("name"), "brand": d.get("brand"),
                 "category": d.get("category"), "image": d.get("image"),
                 "price": d.get("price"), "currency": d.get("currency", "USD")}
                for d in ranked[:limit]
            ],
            "brands": brands[:4],
            "categories": cats[:4],
        }

    async def get_product(self, product_id: str):
        doc = await self.collection.find_one({"_id": product_id})
        return None if doc is None else self._to_product(doc)

    @staticmethod
    def _to_product(doc: dict) -> Product:
        doc = dict(doc)
        doc["id"] = str(doc.pop("_id"))
        return Product(**doc)
