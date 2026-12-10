"""WS-E3.26b: route tests for POST /api/visual-search (routes/visual_search.py).

A small app holds only this router. load_clip and image_embedding are replaced
(no CLIP download, no torch inference), the module's get_database is a local
fake (no MongoDB), and catalogue image downloads go through httpx.MockTransport
(no network). Images are tiny PNG/GIF files generated in memory with Pillow.
"""

import copy
from io import BytesIO

import httpx
import numpy as np
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image

from routes import visual_search as vs

RED = (255, 0, 0)
BLUE = (0, 0, 255)
PURPLE = (255, 0, 255)


def image_bytes(color=RED, fmt="PNG"):
    buffer = BytesIO()
    Image.new("RGB", (4, 4), color).save(buffer, format=fmt)
    return buffer.getvalue()


def fake_embedding(image, processor, model):
    """Unit vector of the image's mean colour: same colour = similarity 1."""
    mean = np.asarray(image.convert("RGB"), dtype=np.float32).reshape(-1, 3).mean(axis=0)
    return (mean / np.linalg.norm(mean)).astype(np.float32)


class FakeCursor:
    def __init__(self, docs):
        self._docs = docs
        self.limit_value = None

    def limit(self, value):
        self.limit_value = value
        return self

    async def to_list(self, length=None):
        return copy.deepcopy(self._docs)


class FakeCollection:
    def __init__(self, docs):
        self.docs = docs
        self.queries = []

    def find(self, query, projection=None):
        self.queries.append(query)
        self.cursor = FakeCursor(self.docs)
        return self.cursor


@pytest.fixture
def env(monkeypatch):
    """Isolated app; returns a setup(products, images) helper and call counters."""
    state = {"clip_calls": 0, "collection": FakeCollection([]), "images": {}}

    def failing_load_clip():
        state["clip_calls"] += 1
        raise AssertionError("load_clip must not be called")

    monkeypatch.setattr(vs, "load_clip", failing_load_clip)
    monkeypatch.setattr(vs, "image_embedding", fake_embedding)
    monkeypatch.setattr(vs, "get_database", lambda: {"products": state["collection"]})

    def handler(request):
        served = state["images"].get(str(request.url))
        if served is None:
            return httpx.Response(404)
        if isinstance(served, Exception):
            raise served
        return served

    real_client = httpx.AsyncClient
    monkeypatch.setattr(
        vs.httpx,
        "AsyncClient",
        lambda **kwargs: real_client(**{"transport": httpx.MockTransport(handler), **kwargs}),
    )

    def setup(products=(), images=None):
        state["collection"] = FakeCollection(list(products))

        def working_load_clip():
            state["clip_calls"] += 1
            return object(), object()

        monkeypatch.setattr(vs, "load_clip", working_load_clip)
        state["images"] = images or {}
        return state["collection"]

    app = FastAPI()
    app.include_router(vs.router, prefix="/api")
    return TestClient(app), setup, state


def png_response(color):
    return httpx.Response(200, headers={"content-type": "image/png"}, content=image_bytes(color))


def catalog_product(pid, color_name, **extra):
    doc = {
        "_id": pid,
        "name": f"{color_name} item",
        "price": 10.0,
        "image": f"https://img.test/{pid}.png",
    }
    doc.update(extra)
    return doc


def upload(client, data, content_type="image/png", filename="query.png"):
    return client.post("/api/visual-search", files={"image": (filename, data, content_type)})


# ---------------------------------------------------------------------------
# Upload validation: rejected before CLIP or MongoDB are touched
# ---------------------------------------------------------------------------

def assert_untouched(state):
    assert state["clip_calls"] == 0
    assert state["collection"].queries == []


def test_unsupported_content_type_returns_415(env):
    client, _, state = env
    response = upload(client, b"hello", content_type="text/plain", filename="a.txt")
    assert response.status_code == 415
    assert_untouched(state)


def test_empty_upload_returns_400(env):
    client, _, state = env
    response = upload(client, b"")
    assert response.status_code == 400
    assert response.json() == {"detail": "The uploaded image is empty."}
    assert_untouched(state)


def test_oversized_upload_returns_413(env, monkeypatch):
    client, _, state = env
    monkeypatch.setattr(vs, "MAX_IMAGE_BYTES", 10)  # avoid building an 8 MB payload
    response = upload(client, image_bytes())
    assert response.status_code == 413
    assert_untouched(state)


def test_invalid_image_content_returns_400(env):
    client, _, state = env
    response = upload(client, b"definitely not an image")
    assert response.status_code == 400
    assert response.json() == {"detail": "The uploaded file is not a valid image."}
    assert_untouched(state)


def test_declared_type_mismatch_returns_415(env):
    client, _, state = env
    response = upload(client, image_bytes(fmt="GIF"), content_type="image/png")
    assert response.status_code == 415
    assert_untouched(state)


# ---------------------------------------------------------------------------
# Catalogue handling
# ---------------------------------------------------------------------------

def test_empty_catalogue_returns_503(env):
    client, setup, _ = env
    setup(products=[])

    response = upload(client, image_bytes())

    assert response.status_code == 503
    assert response.json() == {"detail": "No catalog products with images are available."}


def test_unavailable_catalogue_images_return_503(env):
    client, setup, _ = env
    setup(
        products=[catalog_product("p1", "Red"), catalog_product("p2", "Red")],
        images={  # p1: not an image content type; p2: not served (404)
            "https://img.test/p1.png": httpx.Response(200, headers={"content-type": "text/html"}, text="<html>"),
        },
    )

    response = upload(client, image_bytes())

    assert response.status_code == 503
    assert response.json() == {"detail": "Catalog images could not be loaded. Please try again later."}


def test_similarity_ranking_and_rounding(env):
    client, setup, _ = env
    collection = setup(
        products=[
            catalog_product("blue", "Blue"),
            catalog_product("red", "Red"),
            catalog_product("purple", "Purple"),
        ],
        images={
            "https://img.test/blue.png": png_response(BLUE),
            "https://img.test/red.png": png_response(RED),
            "https://img.test/purple.png": png_response(PURPLE),
        },
    )

    body = upload(client, image_bytes(RED)).json()

    assert [i["id"] for i in body["items"]] == ["red", "purple", "blue"]
    assert [i["similarity"] for i in body["items"]] == [1.0, 0.7071, 0.0]
    assert body["detected"] == []
    assert collection.queries == [{"image": {"$type": "string", "$ne": ""}}]
    assert collection.cursor.limit_value == vs.MAX_CATALOG_IMAGES


def test_failed_and_unreadable_catalogue_images_are_skipped(env):
    client, setup, _ = env
    setup(
        products=[
            catalog_product("ok", "Red"),
            catalog_product("missing", "Red"),      # 404
            catalog_product("html", "Red"),         # wrong content type
            catalog_product("garbage", "Red"),      # unreadable bytes
            catalog_product("down", "Red"),         # connection error
        ],
        images={
            "https://img.test/ok.png": png_response(RED),
            "https://img.test/html.png": httpx.Response(200, headers={"content-type": "text/html"}, text="x"),
            "https://img.test/garbage.png": httpx.Response(
                200, headers={"content-type": "image/png"}, content=b"not a png"
            ),
            "https://img.test/down.png": httpx.ConnectError("connection refused"),
        },
    )

    response = upload(client, image_bytes(RED))

    assert response.status_code == 200
    assert [i["id"] for i in response.json()["items"]] == ["ok"]


def test_invalid_catalogue_products_are_filtered(env):
    client, setup, _ = env
    setup(
        products=[
            catalog_product("noname", "Red", name=None),
            catalog_product("strprice", "Red", price="12"),
            catalog_product("titled", "Red", name=None, title="Titled item"),
            catalog_product("valid", "Blue"),
        ],
        images={
            "https://img.test/noname.png": png_response(RED),
            "https://img.test/strprice.png": png_response(RED),
            "https://img.test/titled.png": png_response(RED),
            "https://img.test/valid.png": png_response(BLUE),
        },
    )

    items = upload(client, image_bytes(RED)).json()["items"]

    # No name/title or a non-numeric price: dropped. A title stands in for a name.
    assert [i["id"] for i in items] == ["titled", "valid"]
    assert items[0]["name"] == "Titled item"


def test_response_shape_fallbacks_and_top_k(env):
    client, setup, _ = env
    products = [catalog_product(f"p{i}", "Red") for i in range(vs.TOP_K + 2)]
    setup(
        products=products,
        images={p["image"]: png_response(RED) for p in products},
    )

    items = upload(client, image_bytes(RED)).json()["items"]

    assert len(items) == vs.TOP_K
    item = items[0]
    assert set(item) == {
        "id", "name", "brand", "category", "description", "image", "price", "currency",
        "rating", "reviews", "colors", "sizes", "tags", "inStock", "similarity",
    }
    assert item["brand"] == "Unknown brand"
    assert item["category"] == "Uncategorized"
    # A product without ratings stays unrated (None), never an invented 0.
    assert (item["currency"], item["rating"], item["reviews"]) == ("USD", None, None)
    assert (item["colors"], item["sizes"], item["tags"]) == ([], [], [])
    assert item["inStock"] is True
    assert isinstance(item["id"], str)


# ---------------------------------------------------------------------------
# WS-G (G-1): safety bounds and event-loop responsiveness
# ---------------------------------------------------------------------------

def test_upload_with_huge_dimensions_returns_413(env, monkeypatch):
    client, _, state = env
    monkeypatch.setattr(vs, "MAX_IMAGE_PIXELS", 15)  # the 4x4 test image has 16
    response = upload(client, image_bytes())
    assert response.status_code == 413
    assert response.json() == {"detail": "Image dimensions are too large."}
    assert_untouched(state)


def test_catalogue_redirects_are_not_followed(env):
    client, setup, _ = env
    setup(
        products=[catalog_product("moved", "Red"), catalog_product("ok", "Blue")],
        images={
            "https://img.test/moved.png": httpx.Response(
                302, headers={"location": "http://169.254.169.254/latest"}
            ),
            "https://img.test/ok.png": png_response(BLUE),
        },
    )
    assert [i["id"] for i in upload(client, image_bytes(RED)).json()["items"]] == ["ok"]


def test_oversized_and_non_http_catalogue_images_are_skipped(env, monkeypatch):
    client, setup, _ = env
    monkeypatch.setattr(vs, "MAX_CATALOG_IMAGE_BYTES", 10)
    setup(
        products=[
            catalog_product("big", "Red"),
            catalog_product("file", "Red", image="file:///etc/passwd"),
        ],
        images={"https://img.test/big.png": png_response(RED)},
    )
    response = upload(client, image_bytes(RED))
    assert response.status_code == 503


def test_catalogue_images_past_the_deadline_are_skipped(env, monkeypatch):
    import asyncio

    client, setup, _ = env
    monkeypatch.setattr(vs, "FETCH_DEADLINE_SECONDS", 0.2)
    setup(
        products=[catalog_product("slow", "Red"), catalog_product("fast", "Blue")],
        images={"https://img.test/fast.png": png_response(BLUE)},
    )
    real_fetch = vs.fetch_image_bytes

    async def fetch(client_, url):
        if url.endswith("slow.png"):
            await asyncio.sleep(5)
        return await real_fetch(client_, url)

    monkeypatch.setattr(vs, "fetch_image_bytes", fetch)
    assert [i["id"] for i in upload(client, image_bytes(RED)).json()["items"]] == ["fast"]


async def test_event_loop_stays_responsive_during_visual_search(env, monkeypatch):
    """Acceptance for G-1: a slow (blocking) embedding must not stall other requests."""
    import asyncio
    import time

    _, setup, _ = env
    setup(
        products=[catalog_product("p1", "Red")],
        images={"https://img.test/p1.png": png_response(RED)},
    )

    def slow_embedding(image, processor, model):
        time.sleep(0.5)
        return fake_embedding(image, processor, model)

    monkeypatch.setattr(vs, "image_embedding", slow_embedding)

    app = FastAPI()
    app.include_router(vs.router, prefix="/api")

    @app.get("/health/live")
    async def live():
        return {"status": "ok"}

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://t") as ac:
        search = asyncio.create_task(ac.post(
            "/api/visual-search",
            files={"image": ("q.png", image_bytes(RED), "image/png")},
        ))
        await asyncio.sleep(0.1)  # let the search reach the embedding
        started = time.perf_counter()
        probe = await ac.get("/health/live")
        elapsed = time.perf_counter() - started
        result = await search

    assert probe.status_code == 200
    assert elapsed < 0.3
    assert result.status_code == 200


def test_catalogue_embeddings_are_cached_between_searches(env, monkeypatch):
    """WS-G G-2: the second search downloads no catalogue images."""
    client, setup, _ = env
    fetched = []
    real_fetch = vs.fetch_image_bytes

    async def counting_fetch(c, url):
        fetched.append(url)
        return await real_fetch(c, url)

    monkeypatch.setattr(vs, "fetch_image_bytes", counting_fetch)
    setup(
        products=[catalog_product("blue", "Blue"), catalog_product("red", "Red")],
        images={
            "https://img.test/blue.png": png_response(BLUE),
            "https://img.test/red.png": png_response(RED),
        },
    )
    first = upload(client, image_bytes(RED)).json()
    second = upload(client, image_bytes(BLUE)).json()
    assert len(fetched) == 2
    assert [i["id"] for i in first["items"]] == ["red", "blue"]
    assert [i["id"] for i in second["items"]] == ["blue", "red"]


def test_embedding_cache_expires(monkeypatch):
    import numpy as np

    vs._store_embedding("u", np.ones(2))
    assert vs._cached_embedding("u") is not None
    monkeypatch.setattr(vs, "EMBEDDING_CACHE_TTL_SECONDS", -1)
    assert vs._cached_embedding("u") is None
