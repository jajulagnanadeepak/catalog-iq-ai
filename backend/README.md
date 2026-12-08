# CatalogIQ AI — FastAPI Backend

AI-powered commerce intelligence API.

## Quick Start

### 1. Prerequisites
- **Python 3.11** (the pinned versions in `requirements.txt` were verified on Python 3.11.9)
- MongoDB Atlas cluster (or local MongoDB)
- About 3 GB free RAM for the embedding model, FAISS index and (on first visual search) CLIP
- Network access on first use: the embedding model and CLIP are downloaded from Hugging Face

### 2. Setup

```bash
cd backend

# Create and activate a virtual environment
python3.11 -m venv .venv
source .venv/bin/activate          # macOS/Linux
# .venv\Scripts\activate          # Windows

pip install --upgrade pip
pip install -r requirements.txt -r requirements-dev.txt

# Environment file
cp .env.example .env               # Windows: copy .env.example .env
# Edit .env: MONGODB_URL, DATABASE_NAME (exact, case-sensitive), JWT_SECRET
```

Install both requirements files completely: several tests import modules that
need `pandas` (for example `database/import_hm_catalog.py`) and fail at
collection time if it is missing.

### 3. Data and search index

The backend reads two separate product collections; see
[Two catalogues](#two-catalogues) below.

The H&M catalog (105,542 articles, **demo data only**) lives in the
`catalog_products` collection. The semantic search index is a generated
artefact and is not in git (`hm_products.index`, `hm_product_ids.pkl`).

> ⚠️ `python -m database.import_hm_catalog` is a **dry run** by default: it
> validates `articles.csv` and reports the plan without changing anything.
> `--apply` imports into an empty `catalog_products`. If the collection already
> holds documents, a real run **deletes every one of them** and re-imports the
> CSV; that needs `--apply --i-understand-this-replaces-catalog` plus typing
> `yes` at the prompt. `APP_ENV=production` is refused unless you also pass
> `--allow-production`. Do **not** replace a catalog you still need.

If the catalog is already in MongoDB, build the index only (reads the DB, writes local files):

```bash
python create_hm_embeddings.py           # dry run: reports the plan and the current artefacts
python create_hm_embeddings.py --apply   # first build
python create_hm_embeddings.py --apply --i-understand-this-overwrites-index   # rebuild
```

The artefacts are written next to `create_hm_embeddings.py` (where `search.py`
loads them), first as `*.tmp` files that are validated before replacing the live
pair; the previous pair is kept as `*.bak`. `APP_ENV=production` is refused
unless you also pass `--allow-production`.

`create_hm_embeddings.py` is the only supported embedding builder. The legacy
`create_embeddings.py` (which built `products.index` / `product_ids.pkl` from
the old `Products` collection, files `search.py` never loads) was retired in
Phase 1 WS-E3.4; git history keeps it.

The 12 demo products (`p-001` to `p-012`, the `products` collection used by
product pages, recommendations, budget, stylist, seasonal and visual search)
come from `database/seed.py`:

```bash
python -m database.seed            # dry run: database name, existing count, planned insert
python -m database.seed --apply    # insert, only if `products` is empty
```

It never updates, deletes or overwrites documents; a non-empty collection is
left untouched. `APP_ENV=production` is always refused (no override).

### 4. Start the API server

```bash
uvicorn main:app --reload --port 8000
```

The API starts even if the search index is missing; semantic search then
returns `503` and readiness reports why.

### 5. Health checks

| Endpoint | Meaning |
|---|---|
| `GET /health` | Legacy liveness response (unchanged) |
| `GET /health/live` | Process is up |
| `GET /health/ready` | MongoDB reachable, `catalog_products` count, search index loaded. `503` if not ready |

If `/health/ready` shows `catalog_products: 0`, `DATABASE_NAME` is almost certainly wrong.

### 6. Tests

```bash
pytest -q tests
```

All backend tests live in `backend/tests/`. They use in-memory fakes or mocks:
no MongoDB, network or index needed. Run pytest from `backend/`: from the
repository root `backend/pytest.ini` is not applied, so nothing unsafe is
collected but async tests without an explicit `@pytest.mark.asyncio` (which
rely on `asyncio_mode = auto`) fail with "async def functions are not natively
supported".

There is no CI pipeline in this repository; run the suite locally before
opening a pull request.

> The legacy manual scripts that used to be named `test_*.py` (`test_budget.py`
> was collected as a test and called MongoDB and the exchange-rate API) now live
> in `scripts/` with non-`test_` names, so pytest no longer collects them
> (Phase 1 WS-E, step E1). `manual_multicurrency_budget` uses MongoDB and the
> exchange-rate API, and `manual_exchange_rates` uses the exchange-rate API.
> Run one deliberately from
> `backend/` with `python -m scripts.<name>`, for example
> `python -m scripts.manual_exchange_rates`. The intent-detection checks are
> now covered by `tests/test_intent_detector.py`. A bare `pytest` run from
> `backend/` collects only `tests/`. (`tests/test_config.py` used to print the
> MongoDB URL and JWT secret; it is now a plain assertion test that prints
> nothing.)

#### Diagnostic scripts (`scripts/`)

Read-only checks, moved out of the backend root in Phase 1 WS-E (step E2b).
They write nothing, but most need your `.env` (MongoDB) or the network, and
they are not part of the test suite. Run one deliberately from `backend/`:
`python -m scripts.<name>` (for example `python -m scripts.check_hm_catalog`).

| Script | Reads |
|---|---|
| `check_catalog` | MongoDB `products`: image fields of 15 products |
| `check_hm_catalog` | MongoDB `catalog_products`: count and one sample |
| `check_image_urls` | MongoDB `products`, then an HTTP GET of every image URL |
| `check_search_relevance` | FAISS index + MongoDB `catalog_products`; loads the embedding model (may download it into the model cache) |

#### Search evaluation (`eval/`)

Offline relevance evaluation of the semantic-search rerankers (v1 vs v2). See
`eval/README.md` and `eval/BASELINE.md`.

### 7. API documentation

- Swagger UI: **http://localhost:8000/docs**
- ReDoc: **http://localhost:8000/redoc**
- OpenAPI schema: **http://localhost:8000/openapi.json**

### 8. Connecting the frontend

The frontend's API client uses `VITE_API_BASE_URL` if set, otherwise `/api`
(`src/lib/api/client.ts`). In development, `vite.config.ts` proxies `/api` to
`http://127.0.0.1:8000`, so the default needs no CORS setup. If you point
`VITE_API_BASE_URL` directly at the backend, the frontend's origin must be in
`ALLOWED_ORIGINS`.

If the backend can't be reached or returns an error, pages show an error state
with a retry button. To explore the UI without a backend, set
`VITE_USE_MOCKS=true`: requests that cannot reach the server then return
built-in sample data, and a "Demo mode" banner is shown on every page. HTTP
errors such as 404 or 422 are always shown as errors, even in mock mode. Leave
the flag unset in any real deployment.

A 401 response to a request that carried a login token clears the token and
signs the user out in the UI.

---

## API Endpoints

The table below matches the routers mounted in `main.py` (and `/openapi.json` in development). API routes are mounted
under `/api`; the health probes and the documentation pages are not.

**Auth** column: *None* means authentication is not required; *Bearer* means
a valid JWT is required (`401` otherwise); *Admin* means a JWT for a user whose
`role` in the database is `admin` (`403` otherwise). Rate-limited endpoints
return `429` with `Retry-After` (see [SECURITY.md](../SECURITY.md)).

### Used by the frontend

| Method | Path | Auth | Reads | Description |
|---|---|---|---|---|
| `GET` | `/api/products` | None | `products` | List products. Query: `page`, `pageSize` (1–100), `category`, `minPrice`, `maxPrice`, `minRating`, `sort` |
| `GET` | `/api/products/{product_id}` | None | `products`, then `catalog_products` | Single item in the unified `CatalogItem` shape. H&M reference articles have `price`, `rating`, `image` and `in_stock` set to `null` and `purchasable: false` |
| `POST` | `/api/semantic-search` | None | FAISS index + `catalog_products`, `session_events` | Semantic search. Body: `query`, `top_k` (1–50, default 10), optional `session_id`. `503` if the index is not loaded |
| `GET` | `/api/recommend` | None | `products`, `session_events` | Recommendations. Query: `limit` (1–20), `query`, `max_price`, `currency` (`USD`, `INR`, `EUR`, `GBP`), `category`, `session_id` |
| `POST` | `/api/intent/event` | None | writes `session_events` | Record a behaviour event (`view`, `click`, `wishlist`, `cart`) for a `session_id`. `purchase` is recorded only by the server at checkout |
| `POST` | `/api/copilot/chat` | None | FAISS index + `catalog_products`, `products`, `session_events` | Shopping copilot. Body: `message` (1–2000 chars), optional `session_id` |
| `POST` | `/api/stylist` | None | `products` | Outfit suggestions. Body: `occasion`, `style`, `bodyType`, `budget`, `notes` |
| `POST` | `/api/budget` | None | `products` | Budget optimizer. Body: `budget`, `categories`, `priority` |
| `GET` | `/api/seasonal` | None | `products` | Seasonal picks. Query: `season` (required: Spring, Summer, Autumn or Winter) |
| `POST` | `/api/visual-search` | None | `products` | Image search with CLIP. Multipart field `image` (JPG, PNG or WebP, ≤ 8 MB) |
| `POST` | `/api/auth/signup` | None | `users` | Create an account; returns `201` with `{access_token, token_type}`. `409` if the email exists |
| `POST` | `/api/auth/login` | None | `users` | Log in; returns `{access_token, token_type}` |
| `GET` | `/api/auth/me` | **Bearer** | `users` | Current user's profile |
| `PUT` | `/api/auth/profile` | **Bearer** | `users` | Update `full_name`, `preferred_size`, `style_keywords` |
| `POST` | `/api/auth/logout` | **Bearer** | `users` | `204`; revokes every token of the user (bumps `token_version`) |
| `GET`, `PUT` | `/api/cart` | **Bearer** | `carts`, `products` | Server-side cart. Body: `items: [{product_id, quantity}]` (≤ 50 lines, ≤ 20 each). Store products only |
| `POST` | `/api/orders` | **Bearer** | `products`, `inventory`; writes `orders` | **Demo** checkout: prices from the server, stock decremented atomically, no payment (`payment_status: "not_charged_demo"`). `201`; `409` out of stock; `422` not purchasable |
| `GET` | `/api/orders`, `/api/orders/{id}` | **Bearer** | `orders` | The caller's own orders |
| `GET` | `/api/admin/orders` | **Admin** | `orders` | All orders |
| `GET` | `/api/admin/inventory` | **Admin** | `products`, `inventory` | Store products with tracked stock (`quantity: null` = untracked) |
| `PUT` | `/api/admin/inventory/{product_id}` | **Admin** | writes `inventory` | Set tracked stock. Body: `{quantity}` |

### Retired: `POST /api/intent`

`POST /api/intent`, the rule-based query classifier (`IntentService`), was
deprecated on 2026-11-29 UTC and has been **retired**. Requests to it now
return `404 Not Found`. `POST /api/intent/event` is a separate endpoint and
remains active.

**There is no compatible successor.** The intent detector in
`ai/intent_detector.py` is used internally by `/api/semantic-search` and the
copilot; it is not exposed as its own endpoint, and its contract differs:

| | `POST /api/intent` (retired) | `ai/intent_detector.py` (`intent` field of `/api/semantic-search`) |
|---|---|---|
| Input | `{query}`, empty string allowed | Internal call only; `/api/semantic-search` requires `query` of at least 1 character |
| Output | `{intent, confidence, entities: [{label, value}]}` | `{intent, confidence, tool}`; no entities |
| Labels | `product_discovery`, `price_inquiry`, `style_advice`, `category_browse`, `comparison`, `general_browse` | `budget_search`, `visual_search`, `recommendation`, `occasion_search`, `seasonal_search`, `styling`, `semantic_search` |
| Confidence | `0.55 + 0.12` per keyword hit, capped at `0.96`; `0.55` for `general_browse` | Fixed per label (`0.80`–`0.95`) |
| Availability | No dependencies | Through `/api/semantic-search` only, which needs the FAISS index (`503` when it is not loaded) |

The labels do not map onto each other, and the two classify the same query
differently. A caller that relied on `POST /api/intent` must implement its own
classification.

#### Retirement decision: `POST /api/intent`

Recorded on 2026-11-30 by the project owner.

- **Deployment status: Not publicly deployed / owner-confirmed** (local
  development and testing only). No internal consumer calls the endpoint.
- **Residual risk accepted.** Unknown external consumers may exist. Any
  external caller that depends on `POST /api/intent` receives `404` after
  retirement, and no compatible replacement is provided. This is an explicit
  acceptance of that risk, not proof that no consumers exist.
- **No observation period.** As for `POST /api/search`, deployment
  verification, telemetry and an observation period do not apply because the
  backend is not publicly deployed.
- **Rollback.** Reverting the retirement PR restores the endpoint. It read and
  wrote no data, so no data migration or restore is needed.

### Retired: `POST /api/search`

`POST /api/search`, the legacy keyword search over the demo `products`
collection, was deprecated on 2026-11-29 UTC and has been **retired**.
Requests to it now return `404 Not Found`. Use `POST /api/semantic-search`
instead.

While deprecated, its responses carried `Deprecation: @1795988368` and
`Link: </api/semantic-search>; rel="successor-version"` headers, and each call
wrote one `deprecated_endpoint_called` line to the `catalogiq.deprecation`
logger. Both were removed with the endpoint. No production observation period
applied (see [Retirement decision](#retirement-decision)).

The migration notes and the retirement decision below are kept as historical
and rollback documentation.

**Migrating to `POST /api/semantic-search`.** It is not a drop-in replacement:

| | `POST /api/search` (retired) | `POST /api/semantic-search` |
|---|---|---|
| Request | `query` (required), `page`, `page_size`, `category`, `min_price`, `max_price`, `min_rating`, `sort` | `query` (min 1 char), `top_k` (1–50, default 10), optional `session_id` |
| Filtering | Category, price and rating applied by the server | No filter fields; filter the returned products on the client |
| Pagination and sorting | `page`/`page_size`; `sort` = `price-asc`, `price-desc` or `rating` | None: returns up to `top_k` results in relevance order |
| Response | `{items, page, page_size, total, interpretation, matches}` | `{success, intent, session_intent, count, products, ...}` (extra fields depend on the reranker settings); `503` if the index is not loaded |
| Catalogue | Demo `products` collection (12 products), keyword scoring | FAISS index + `catalog_products` (H&M catalogue), embedding similarity, so results differ |
| Product IDs | Demo IDs (`p-001`…) that resolve through `GET /api/products/{id}` | H&M catalogue IDs. These **may not resolve** through `GET /api/products/{id}`, which reads the demo `products` collection |

#### Retirement decision

Recorded on 2026-11-30 by the project owner.

- **Deployment status: Not publicly deployed / owner-confirmed.** The backend
  is used for local development and testing only. No public backend URL has
  knowingly been shared, and no external consumers are currently known.
- **Residual risk accepted.** The owner cannot guarantee that unknown external
  consumers do not exist. This decision is an explicit acceptance of that
  residual risk, not proof that no consumers exist.
- **Observation criteria replaced.** Because there is no verified public
  deployment, deployment verification, production telemetry, the 30-day
  observation period and the usage review do not apply. They are replaced by
  this owner decision. The deprecation headers and the `catalogiq.deprecation`
  log line stayed in place until the endpoint was retired.
- **Retirement.** The endpoint was removed after separate owner approval,
  knowingly accepting the residual risk above.

Requirements recorded for the removal:

1. **Internal migration rechecked** immediately before removal: no frontend,
   script, test or documentation in this repository may still call the
   endpoint (tests of the deprecated route itself excepted).
2. **Separate approval** for the API removal. This decision does not
   authorise it.
3. **Release notes** that name the successor, `POST /api/semantic-search`, and
   the breaking differences in the migration table above (request and
   response schemas, filtering, pagination, catalogue and product IDs).
4. **A single revertible pull request** for the removal.
5. **Rollback.** Reverting the removal PR restores the endpoint. It only reads
   the demo `products` collection, so no data migration or restore is needed.
   Keep this migration documentation until a rollback is no longer expected.

### Health

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/health`, `/health/live`, `/health/ready` | None | Health probes (see [Health checks](#5-health-checks)) |

---

## Authentication

JWT bearer tokens (`HS256` by default, PyJWT), signed with `JWT_SECRET` and
valid for `JWT_EXPIRE_MINUTES`. Tokens carry `sub`, `exp`, `iat`, `jti` and a
token version `tv`.

1. `POST /api/auth/signup` with `{"email", "password" (8–128 chars), "full_name" (optional)}`,
   or `POST /api/auth/login` with `{"email", "password"}`.
2. Both return `{"access_token": "...", "token_type": "bearer"}`.
3. Send `Authorization: Bearer <access_token>` on protected requests.

On every protected request the user is looked up: a missing user or a stale
token version gives `401`, an inactive account `403`. `POST /api/auth/logout`
revokes all of the user's tokens. Roles (`customer`, `admin`) are read from the
`users` collection, never from the token; grant one with
`python -m scripts.grant_admin <email>` (`--revoke` to undo). Emails are unique
(index `email_unique`, created at startup; the API refuses to start if
duplicates exist, see `scripts/check_user_duplicates.py`). Passwords are hashed
with `bcrypt`. Search and recommendation endpoints remain anonymous and are
personalised by a client `session_id`.

---

## Architecture

### Two catalogues

The backend reads two separate product collections that do not share IDs:

| Collection | Contents | Loaded by | Used by |
|---|---|---|---|
| `catalog_products` | H&M catalogue, 105,542 articles (no price or image fields) | `database/import_hm_catalog.py` | `/api/semantic-search` and the copilot, through the FAISS index built by `create_hm_embeddings.py` |
| `products` | 12 demo products `p-001`–`p-012` with price, rating and images | `database/seed.py` | `/api/products`, `/api/recommend`, `/api/stylist`, `/api/budget`, `/api/seasonal`, `/api/visual-search` |

Other collections: `users` (accounts), `session_events` (behaviour events,
30-day TTL index created at startup by `services/session_intent_service.py`),
`carts`, `orders` and `inventory` (WS-M commerce). `services/catalog.py` maps
both catalogues to one `CatalogItem` schema for product detail pages. The
optional migration `database/migrations/canonical_catalog_001.py` (dry run by
default) can copy both into a `catalog_items` collection; nothing reads it yet.

### Request flow

- Route handlers live in `api/v1/` and `routes/`; both are mounted under `/api`
  in `main.py`. The split is historical; there is no behavioural difference.
- `search.py` loads the sentence-transformer model (`all-MiniLM-L6-v2`) and the
  FAISS index once at startup, off the event loop.
- Semantic search reranks FAISS results with `services/semantic_reranker.py`
  (v1) or `services/semantic_reranker_v2.py` (v2, default), chosen by
  `SEARCH_RERANK_VERSION`.
- Session personalisation: `/api/intent/event` records events;
  `/api/recommend`, `/api/semantic-search` and the copilot read the aggregated
  session intent.

### External network calls

- Hugging Face: the embedding model (at startup, only when the index files exist) and CLIP
  (`openai/clip-vit-base-patch32`, on the first visual search) are downloaded
  if not already cached.
- `api.frankfurter.dev`: exchange rates, fetched by `/api/recommend` when
  `currency` is not `USD`, and by the copilot when it handles a budget request.
- `/api/visual-search` fetches product image URLs over HTTP to compare them.

---

## Folder Structure

```
backend/
├── main.py                   # FastAPI app: CORS, routers, health probes, lifespan
├── config.py                 # Pydantic-settings (reads .env)
├── dependencies.py           # DI: get_db, JWT auth guards
├── search.py                 # Semantic search engine: model + FAISS index loading
├── create_hm_embeddings.py   # Builds the FAISS index from catalog_products
├── api/v1/                   # Route handlers
│   ├── auth.py
│   ├── budget_optimizer.py
│   ├── intent.py
│   ├── products.py
│   └── recommend.py
├── routes/                   # Route handlers (mounted under /api like api/v1)
│   ├── copilot.py
│   ├── seasonal.py
│   ├── semantic_search.py
│   ├── stylist.py
│   └── visual_search.py
├── ai/                       # Copilot, intent detector, recommendation engine
├── services/                 # Business logic: products, recommendations,
│                             # budget, exchange rates, session intent,
│                             # query parsing, reranking (v1/v2), taxonomy,
│                             # catalogue scope/vocabulary
├── models/                   # Pydantic schemas
│   ├── product.py
│   ├── user.py
│   └── schemas.py
├── database/                 # MongoDB connection, H&M import, demo seed
│   ├── connection.py
│   ├── import_hm_catalog.py
│   └── seed.py
├── utils/                    # JWT, password hashing, product response shaping
├── eval/                     # Offline search-relevance evaluation
├── scripts/                  # Read-only diagnostics and manual scripts
└── tests/                    # pytest suite
```

---

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `MONGODB_URL` | `mongodb://localhost:27017` | MongoDB Atlas connection string |
| `DATABASE_NAME` | `CatalogIQ` | Database name (case-sensitive; must match Atlas exactly) |
| `JWT_SECRET` | dev placeholder | ≥32 chars; required outside development |
| `JWT_ALGORITHM` | `HS256` | JWT algorithm |
| `JWT_EXPIRE_MINUTES` | `1440` | Token lifetime (24h) |
| `LOG_FORMAT` | `text` | `text` or `json` (one object per line, with `request_id`) |
| `LOG_LEVEL` | `INFO` | Root log level |
| `RATE_LIMIT_ENABLED` | `true` | Per-IP/per-email limits on login, signup, search, copilot, visual search and intent events |
| `TRUST_PROXY_HEADERS` | `false` | Use `X-Forwarded-For` for the client IP. Enable only behind a proxy you control |
| `APP_ENV` | `development` | `development`, `dev`, `local` and `test` allow dev defaults; anything else enforces a strong `JWT_SECRET` and forbids `*` in `ALLOWED_ORIGINS` |
| `ALLOWED_ORIGINS` | localhost dev ports | Comma-separated CORS origins (a JSON list is also accepted). Default: `http://localhost:8080`, `http://127.0.0.1:8080`, `http://localhost:5173`, `http://127.0.0.1:5173`, `http://localhost:3000`, `http://127.0.0.1:3000`, `http://localhost:8000`, `http://127.0.0.1:8000` |
| `SEARCH_RERANK_VERSION` | `v2` | Semantic-search reranker: `v1` (baseline) or `v2` (S1 category vocabulary + S2 diversity backfill). Responses in v2 mode include `"rerank_version": "v2"` |
| `SEARCH_V2_KIDS_DOWNRANK` | `true` | v2 only (S4): children's products get a soft 0.10 score penalty for queries that aren't about children. Nothing is removed |
| `SEARCH_V2_ATTRIBUTE_BOOST` | `true` | v2 only (S3-lite): +0.25 for products whose name/description matches a pattern the query names (floral, striped, check, …), only when a category is detected; `navy` matches Dark Blue |
| `SEARCH_V2_OUT_OF_CATALOG` | `true` | v2 only (S5 hard tier): a query with no fashion category, no catalogue product-type/accessory phrase and an explicit unsupported-domain phrase (laptop, sofa, …) skips retrieval and returns `products: []`, `out_of_catalog: true`, `ooc_reason: "unsupported_domain:<domain>"` |

---

## Deployment

See [DEPLOYMENT.md](../DEPLOYMENT.md): Docker image, `docker-compose.yml`,
environment, index artefacts and health probes. With `APP_ENV` set to a
non-development value the API refuses a weak `JWT_SECRET` or `*` CORS, hides
`/docs` and `/openapi.json`, trims `/health/ready` and sends HSTS.

**Deployment status: not publicly deployed** (owner-confirmed 2026-11-30).
