from __future__ import annotations

import asyncio
import time
from io import BytesIO
from functools import lru_cache

import httpx
import numpy as np
import torch
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile

from core.rate_limit import VISUAL_SEARCH_PER_IP, per_ip
from PIL import Image, UnidentifiedImageError
from transformers import CLIPModel, CLIPProcessor

from database.connection import get_database


router = APIRouter(tags=["Visual Search"])

MODEL_NAME = "openai/clip-vit-base-patch32"
MAX_IMAGE_BYTES = 8 * 1024 * 1024
ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP"}
MAX_CATALOG_IMAGES = 100
TOP_K = 8
# Decompression-bomb guard (S-09): a small file can declare huge dimensions.
# Checked from the header before any pixel data is decoded.
MAX_IMAGE_PIXELS = 40_000_000
# Catalogue fetches (P-01): bounded concurrency, short per-request timeout,
# a total deadline for the whole batch, no redirects, capped body size.
FETCH_CONCURRENCY = 8
FETCH_TIMEOUT_SECONDS = 5.0
FETCH_DEADLINE_SECONDS = 20.0
MAX_CATALOG_IMAGE_BYTES = 8 * 1024 * 1024


class ImageTooLargeError(ValueError):
    """The image declares more pixels than MAX_IMAGE_PIXELS."""


def decode_image(data: bytes) -> Image.Image:
    """Decode bytes into an RGB image, refusing oversized dimensions first."""
    with Image.open(BytesIO(data)) as img:
        width, height = img.size
        if width * height > MAX_IMAGE_PIXELS:
            raise ImageTooLargeError(f"{width}x{height}")
        fmt = img.format
        img.load()
        rgb = img.convert("RGB")
    rgb.info["source_format"] = fmt
    return rgb


@lru_cache(maxsize=1)
def load_clip():
    processor = CLIPProcessor.from_pretrained(MODEL_NAME)
    model = CLIPModel.from_pretrained(MODEL_NAME)
    model.eval()
    return processor, model




def image_embedding(image: Image.Image, processor, model) -> np.ndarray:
    inputs = processor(
        images=image.convert("RGB"),
        return_tensors="pt",
    )

    with torch.inference_mode():
        vision_output = model.vision_model(
            pixel_values=inputs["pixel_values"]
        )

        # CLIP's pooled vision features are projected into the
        # shared image/text embedding space.
        pooled_features = vision_output.pooler_output
        features = model.visual_projection(pooled_features)

        # Normalize embeddings so dot product gives cosine similarity.
        features = features / features.norm(
            dim=-1, keepdim=True
        ).clamp(min=1e-12)

    return features.cpu().numpy()[0].astype(np.float32)




async def fetch_image_bytes(client: httpx.AsyncClient, url: str) -> bytes | None:
    """Download one catalogue image; None if it is unusable. Never follows redirects."""
    if not url.lower().startswith(("http://", "https://")):
        return None
    async with client.stream("GET", url) as response:
        if response.status_code != 200:
            return None
        if not response.headers.get("content-type", "").lower().startswith("image/"):
            return None
        declared = response.headers.get("content-length")
        if declared and declared.isdigit() and int(declared) > MAX_CATALOG_IMAGE_BYTES:
            return None
        chunks, size = [], 0
        async for chunk in response.aiter_bytes():
            size += len(chunk)
            if size > MAX_CATALOG_IMAGE_BYTES:
                return None
            chunks.append(chunk)
    return b"".join(chunks)


def embed_bytes(data: bytes, processor, model) -> np.ndarray:
    return image_embedding(decode_image(data), processor, model)


# WS-G G-2 (reassessed): an in-process cache of catalogue image embeddings,
# keyed by image URL, instead of a precomputed artefact. With the 12-item
# store catalogue this removes every repeat download after the first search
# without adding a stored file that could go stale. Bounded and time-limited.
EMBEDDING_CACHE_TTL_SECONDS = 3600
EMBEDDING_CACHE_MAX = 1000
_embedding_cache: dict[str, tuple[float, np.ndarray]] = {}


def _cached_embedding(url: str) -> np.ndarray | None:
    entry = _embedding_cache.get(url)
    if entry is None:
        return None
    stored_at, vector = entry
    if time.monotonic() - stored_at > EMBEDDING_CACHE_TTL_SECONDS:
        _embedding_cache.pop(url, None)
        return None
    return vector


def _store_embedding(url: str, vector: np.ndarray) -> None:
    if len(_embedding_cache) >= EMBEDDING_CACHE_MAX:
        _embedding_cache.pop(next(iter(_embedding_cache)))
    _embedding_cache[url] = (time.monotonic(), vector)


def clear_embedding_cache() -> None:
    _embedding_cache.clear()


async def score_catalog(products, query_vector, processor, model):
    """Fetch and embed catalogue images concurrently, within a total deadline.

    Images that fail, are too large, or are not done by the deadline are
    skipped. Results keep catalogue order so ties rank deterministically.
    """
    semaphore = asyncio.Semaphore(FETCH_CONCURRENCY)

    async def score_one(client, product):
        async with semaphore:
            vector = _cached_embedding(product["image"])
            if vector is not None:
                return float(np.dot(query_vector, vector)), product
            try:
                data = await fetch_image_bytes(client, product["image"])
                if data is None:
                    return None
                vector = await asyncio.to_thread(embed_bytes, data, processor, model)
                _store_embedding(product["image"], vector)
            except (httpx.HTTPError, UnidentifiedImageError, OSError, ValueError,
                    Image.DecompressionBombError):
                return None
            return float(np.dot(query_vector, vector)), product

    async with httpx.AsyncClient(
        timeout=FETCH_TIMEOUT_SECONDS, follow_redirects=False
    ) as client:
        tasks = [asyncio.create_task(score_one(client, p)) for p in products]
        _, pending = await asyncio.wait(tasks, timeout=FETCH_DEADLINE_SECONDS)
        for task in pending:
            task.cancel()
        await asyncio.gather(*pending, return_exceptions=True)

    return [
        task.result() for task in tasks
        if task.done() and not task.cancelled() and task.result() is not None
    ]


@router.post("/visual-search", dependencies=[Depends(per_ip(VISUAL_SEARCH_PER_IP))])
async def visual_search(image: UploadFile = File(...)):
    content_type = (image.content_type or "").lower()
    if content_type not in {"image/jpeg", "image/png", "image/webp"}:
        raise HTTPException(
            status_code=415,
            detail="Upload a JPG, PNG, or WebP image.",
        )

    data = await image.read(MAX_IMAGE_BYTES + 1)
    if not data:
        raise HTTPException(status_code=400, detail="The uploaded image is empty.")
    if len(data) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=413, detail="Image must be 8 MB or smaller.")

    try:
        uploaded_image = await asyncio.to_thread(decode_image, data)
    except ImageTooLargeError:
        raise HTTPException(status_code=413, detail="Image dimensions are too large.")
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError):
        raise HTTPException(status_code=400, detail="The uploaded file is not a valid image.")
    if uploaded_image.info.get("source_format") not in ALLOWED_FORMATS:
        raise HTTPException(
            status_code=415,
            detail="Upload a JPG, PNG, or WebP image.",
        )

    # CLIP load and inference are CPU-bound: keep them off the event loop.
    processor, model = await asyncio.to_thread(load_clip)
    query_vector = await asyncio.to_thread(image_embedding, uploaded_image, processor, model)

    collection = get_database()["products"]
    products = await collection.find(
        {"image": {"$type": "string", "$ne": ""}},
        {
            "_id": 1,
            "name": 1,
            "title": 1,
            "category": 1,
            "price": 1,
            "image": 1,
            "brand": 1,
            "description": 1,
            "currency": 1,
            "rating": 1,
            "reviews": 1,
            "in_stock": 1,
        },
    ).limit(MAX_CATALOG_IMAGES).to_list(length=MAX_CATALOG_IMAGES)

    if not products:
        raise HTTPException(
            status_code=503,
            detail="No catalog products with images are available.",
        )

    candidates = await score_catalog(products, query_vector, processor, model)

    if not candidates:
        raise HTTPException(
            status_code=503,
            detail="Catalog images could not be loaded. Please try again later.",
        )

    candidates.sort(key=lambda item: item[0], reverse=True)

    items = []
    for score, product in candidates[:TOP_K]:
        product_id = str(product.get("_id", ""))
        name = product.get("name") or product.get("title")
        price = product.get("price")

        if not product_id or not name or not isinstance(price, (int, float)):
            continue

        items.append({
            "id": product_id,
            "name": name,
            "brand": product.get("brand", "Unknown brand"),
            "category": product.get("category", "Uncategorized"),
            "description": product.get("description", ""),
            "image": product.get("image", ""),
            "price": price,
            "currency": product.get("currency", "USD"),
            "rating": product.get("rating", 0),
            "reviews": product.get("reviews", 0),
            "colors": [],
            "sizes": [],
            "tags": [],
            "inStock": product.get("in_stock", True),
            "similarity": round(score, 4),
        })

    return {
        "detected": [],
        "items": items,
    }
