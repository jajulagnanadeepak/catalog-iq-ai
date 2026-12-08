# Deployment guide (WS-J J-3)

CatalogIQ AI is **not publicly deployed**. This guide describes how to run it
in a production-like way; nothing here provisions paid resources.

## Components

| Part | How it runs | Notes |
|---|---|---|
| Backend | `backend/Dockerfile` (Python 3.11, CPU torch, non-root uid 10001) or `uvicorn main:app` | One worker per container: rate limits, caches and ML models are per process |
| Frontend | `npm run build` → Nitro/Cloudflare-style server output in `.output/` (TanStack Start). Lovable hosts it when published there | Calls the API at `VITE_API_BASE_URL` (default `/api`, same origin) |
| Database | MongoDB (Atlas or `mongo:7` in compose) | Collections: `products`, `catalog_products`, `users`, `session_events`, `carts`, `orders`, `inventory` |
| Search artefacts | `backend/hm_products.index` (~155 MB) and `backend/hm_product_ids.pkl` | Not in git and not in the image; mount them read-only |
| Models | Downloaded from Hugging Face on first use into `HF_HOME` (`/models` in the image) | Mount a volume to avoid re-downloading |

## Local full stack

```bash
cp backend/.env.example backend/.env     # set JWT_SECRET; MONGODB_URL is overridden by compose
docker compose up --build                # MongoDB + backend on :8000
npm install && npm run dev               # frontend on :8080, proxies /api to :8000
```

Without the FAISS files the API still starts; `/health/ready` reports
`semantic_search` as not ready and `/api/semantic-search` returns `503`.
To build them: `python -m database.import_hm_catalog --apply` then
`python create_hm_embeddings.py` (see `backend/README.md`).

## Production environment

| Variable | Required | Value |
|---|---|---|
| `APP_ENV` | yes | `production` (enables the checks below) |
| `MONGODB_URL`, `DATABASE_NAME` | yes | From your secret store, never committed |
| `JWT_SECRET` | yes | ≥ 32 random chars (`openssl rand -base64 48`); startup fails otherwise |
| `ALLOWED_ORIGINS` | yes | The exact frontend origin(s); `*` is refused |
| `TRUST_PROXY_HEADERS` | behind a proxy | `true` only if the proxy overwrites `X-Forwarded-For` |
| `LOG_FORMAT` | recommended | `json` (default in the image) |

In production mode the API refuses weak secrets and `*` CORS, disables
`/docs`/`/openapi.json`, trims `/health/ready` and sends HSTS.

## Health probes

| Probe | Path | Meaning |
|---|---|---|
| Liveness | `GET /health/live` | Process is up (used by the Docker `HEALTHCHECK`) |
| Readiness | `GET /health/ready` | `200` when MongoDB and the search index are usable, else `503` |

## Before first start on an existing database

1. `python -m scripts.check_user_duplicates`: the API creates a unique email
   index at startup and refuses to start if duplicate accounts exist.
2. Optional: `python -m scripts.profile_catalog` (read-only).
3. Grant an operator admin: `python -m scripts.grant_admin you@example.com`.

## CI

`.github/workflows/ci.yml` runs backend tests, frontend lint/typecheck/tests/
build, a full-history gitleaks scan, `npm audit` and `pip-audit` (report only),
and builds the Docker image and smoke-tests it in production mode.

## Rollback

Images are immutable: redeploy the previous tag. Schema changes so far are
additive (new collections and indexes only); the optional `catalog_items`
migration is rolled back by dropping that collection.
