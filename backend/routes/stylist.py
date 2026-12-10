
import logging

from fastapi import APIRouter, Depends
from motor.motor_asyncio import AsyncIOMotorDatabase
from pydantic import BaseModel, Field
from itertools import product as cartesian_product

from dependencies import get_db
from utils.product_response import shape_product_document

logger = logging.getLogger("catalogiq.stylist")

router = APIRouter(prefix="/stylist", tags=["AI Stylist"])

# Notes phrases that ask for no bright colours, and the colours that count as
# bright. Compared after lower-casing (and stripping, for colours).
AVOID_BRIGHT_PHRASES = (
    "avoid bright", "no bright", "neutral colours", "neutral colors",
)
BRIGHT_COLORS = frozenset({
    "red", "crimson", "neon", "orange", "yellow",
    "hot pink", "lime", "bright green", "electric blue",
})


def wants_no_bright_colors(payload: "StylistPayload") -> bool:
    notes = payload.notes.lower()
    return any(phrase in notes for phrase in AVOID_BRIGHT_PHRASES)


def has_bright_color(product: dict) -> bool:
    return any(
        str(color).strip().lower() in BRIGHT_COLORS
        for color in product.get("colors", [])
    )


# WS-B2 input bounds. The frontend sends occasion, style and bodyType from
# fixed option lists (at most 13 characters); MAX_NOTES_LENGTH matches the
# copilot's message limit.
MAX_LABEL_LENGTH = 100
MAX_NOTES_LENGTH = 2000


class StylistPayload(BaseModel):
    occasion: str = Field(default="Everyday", max_length=MAX_LABEL_LENGTH)
    style: str = Field(default="Minimal", max_length=MAX_LABEL_LENGTH)
    bodyType: str | None = Field(default=None, max_length=MAX_LABEL_LENGTH)
    # allow_inf_nan=False: Infinity/NaN are rejected with 422.
    budget: float = Field(default=800, gt=0, allow_inf_nan=False)
    notes: str = Field(default="", max_length=MAX_NOTES_LENGTH)


def score_product(product: dict, payload: StylistPayload) -> int:
    text = " ".join([
        str(product.get("name", "")),
        str(product.get("category", "")),
        str(product.get("description", "")),
        " ".join(product.get("tags", [])),
        " ".join(product.get("colors", [])),
    ]).lower()

    score = int(float((product.get("rating") or 0)) * 2)
    occasion = payload.occasion.lower()
    style = payload.style.lower()

    if any(word in occasion for word in ["work", "office", "business"]):
        if any(word in text for word in [
            "formal", "work", "office", "leather", "knit",
            "outerwear", "smart-casual",
        ]):
            score += 5
        if any(word in text for word in ["sport", "running", "swim", "beach"]):
            score -= 5

    if any(word in occasion for word in ["evening", "wedding", "party"]):
        if any(word in text for word in [
            "formal", "premium", "leather", "classic",
        ]):
            score += 4

    if any(word in occasion for word in ["everyday", "travel"]):
        if any(word in text for word in [
            "everyday", "casual", "travel", "cotton", "waterproof",
        ]):
            score += 4

    if any(word in style for word in ["minimal", "classic"]):
        if any(word in text for word in [
            "neutral", "classic", "formal", "leather", "knit",
        ]):
            score += 3

    if any(word in style for word in ["street", "utility"]):
        if any(word in text for word in [
            "sport", "utility", "outdoor", "sneakers", "packable",
        ]):
            score += 3


    if wants_no_bright_colors(payload) and has_bright_color(product):
        score -= 8


    return score


def category_bonus(product: dict, payload: StylistPayload) -> int:
    category = str(product.get("category", "")).strip().lower()
    occasion = payload.occasion.lower()
    style = payload.style.lower()

    if any(word in occasion for word in ["work", "office", "business"]):
        preferred = ["tops", "trousers", "footwear", "bags", "outerwear"]
    elif any(word in occasion for word in ["evening", "wedding", "party"]):
        preferred = ["tops", "trousers", "footwear", "accessories", "outerwear"]
    elif "travel" in occasion:
        preferred = ["tops", "trousers", "footwear", "bags", "outerwear"]
    else:
        preferred = ["tops", "trousers", "footwear", "outerwear", "bags"]

    bonus = 4 if category in preferred else 0

    if category in {"electronics", "swimwear"} and any(
        word in occasion for word in ["work", "office", "business"]
    ):
        bonus -= 10

    if style == "utility" and category == "bags":
        bonus += 2

    return bonus


def category_key(product: dict) -> str:
    return str(product.get("category", "")).strip().lower()


def matches_color_preferences(product: dict, payload: StylistPayload) -> bool:
    if not wants_no_bright_colors(payload):
        return True

    return not has_bright_color(product)



# WS-H H-6 (P-02): the outfit search is a Cartesian product of three
# categories. Keep the best-scoring items plus the cheapest ones (so tight
# budgets still find outfits): at most 30 per category, 27,000 combinations.
TOP_PER_CATEGORY = 20
CHEAPEST_PER_CATEGORY = 10


def bound_candidates(ranked: list[dict]) -> list[dict]:
    """Best-scoring items first, then the cheapest; order preserved by score."""
    keep = ranked[:TOP_PER_CATEGORY]
    seen = {id(p) for p in keep}
    for p in sorted(ranked, key=lambda p: float(p.get("price", 0))):
        if len(keep) >= TOP_PER_CATEGORY + CHEAPEST_PER_CATEGORY:
            break
        if id(p) not in seen:
            keep.append(p)
            seen.add(id(p))
    order = {id(p): i for i, p in enumerate(ranked)}
    return sorted(keep, key=lambda p: order[id(p)])


def no_outfit_summary(candidates: dict, categories: list[str]) -> str:
    """Why no first look was found, with the real cheapest total if any."""
    missing = [c for c in categories if not candidates.get(c)]
    if missing:
        return (
            "No complete outfit is possible: nothing in "
            + ", ".join(missing)
            + " fits this budget and your preferences."
        )
    cheapest = sum(
        min(float(p.get("price", 0)) for p in candidates[c]) for c in categories
    )
    return (
        "No complete outfit (top, trousers and footwear) fits this budget. "
        f"The cheapest available combination costs ${cheapest:,.2f}."
    )


def product_score(product: dict, payload: StylistPayload) -> tuple:
    return (
        score_product(product, payload) + category_bonus(product, payload),
        float((product.get("rating") or 0)),
    )


@router.post("", summary="Generate outfit recommendations")
async def generate_stylist_looks(
    payload: StylistPayload,
    db: AsyncIOMotorDatabase = Depends(get_db),
):
    products = await db["products"].find({
        "in_stock": {"$ne": False},
        "price": {"$gt": 0, "$lte": payload.budget},
    }).to_list(length=500)

    for product in products:
        shape_product_document(product)

    if not products:
        return [{
            "id": "look-1",
            "title": "No matching products",
            "summary": "No in-stock products fit this budget. Try increasing it.",
            "items": [],
            "total": 0,
        }]

    occasion = payload.occasion.lower()
    is_work = any(
        word in occasion for word in ["work", "office", "business"]
    )

    # Build a ranked catalog without changing the underlying dataset.
    ranked = sorted(
        products,
        key=lambda product: product_score(product, payload),
        reverse=True,
    )

    # Counts only: the request (notes, budget, body type) is user-provided
    # and is never logged.
    logger.debug("Stylist ranked %d in-budget products", len(ranked))


    looks = []

    required_categories = ["tops", "trousers", "footwear"]
    is_work = any(
        word in payload.occasion.lower()
        for word in ["work", "office", "business"]
    )

    # Create candidate lists for every core outfit category.
    category_candidates = {}

    for category in required_categories:
        ranked_in_category = sorted(
            [
                p for p in products
                if category_key(p) == category
                and float(p.get("price", 0)) > 0
                and matches_color_preferences(p, payload)
            ],
            key=lambda p: product_score(p, payload),
            reverse=True,
        )
        category_candidates[category] = bound_candidates(ranked_in_category)

    # Generate valid outfits by trying combinations, not greedily
    # selecting the most expensive top or trousers first.
    combinations = []

    if all(category_candidates[c] for c in required_categories):
        for top, trousers, footwear in cartesian_product(
            category_candidates["tops"],
            category_candidates["trousers"],
            category_candidates["footwear"],
        ):
            items = [top, trousers, footwear]
            total = sum(float(p.get("price", 0)) for p in items)

            if total > payload.budget:
                continue

            ids = [p["id"] for p in items]
            if len(ids) != len(set(ids)):
                continue

            score = sum(product_score(p, payload)[0] for p in items)
            combinations.append((score, total, items))

    combinations.sort(
        key=lambda entry: (entry[0], -entry[1]),
        reverse=True,
    )

    # Choose up to two distinct complete outfits.
    used_outfit_ids = set()

    for index in range(2):
        chosen_combination = next(
            (
                combination for combination in combinations
                if tuple(sorted(p["id"] for p in combination[2]))
                not in used_outfit_ids
            ),
            None,
        )

        if chosen_combination is None:
            looks.append({
                "id": f"look-{index + 1}",
                "title": (
                    f"Refined {payload.occasion} look"
                    if index == 0
                    else f"Alternative {payload.style} look"
                ),
                "summary": (
                    "No additional distinct complete outfit fits "
                    "your budget using the available products."
                    if index > 0
                    else no_outfit_summary(category_candidates, required_categories)
                ),
                "items": [],
                "total": 0,
            })
            continue

        _, total, selected = chosen_combination
        outfit_key = tuple(sorted(p["id"] for p in selected))
        used_outfit_ids.add(outfit_key)

        looks.append({
            "id": f"look-{index + 1}",
            "title": (
                f"Refined {payload.occasion} look"
                if index == 0
                else f"Alternative {payload.style} look"
            ),
            "summary": (
                "Complete outfit with a top, trousers, and footwear, "
                "selected from in-stock products within your budget."
            ),
            "items": selected,
            "total": round(total, 2),
        })

    return looks
