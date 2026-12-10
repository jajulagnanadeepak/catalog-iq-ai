# CatalogIQ AI — Project Completion Report

**Date:** 2026-12-10 (updated) · **`main` before this update:** `0825f7a` · **Deployment:** not publicly deployed (owner decision)

## Verdict

**Complete for the agreed roadmap, with the owner decisions listed under "Still open" outstanding.** Every roadmap workstream is merged or explicitly deferred with a reason. The application was run end to end against the real MongoDB, the real FAISS index and the real CLIP model, and every major flow worked after fixing the issues that run exposed (PR #61). CI passes on `main`.

## Final verification 2026-12-11

Run against the real local stack: MongoDB Atlas, the FAISS index with 105,542 vectors, and the MiniLM and CLIP models.

- **CI on `main`:** green at `56d3053`, the merge of #71.
- **Health:** `/health` and `/health/ready` both return 200; MongoDB and semantic search report ready.
- **Routes:** all 31 frontend routes render over SSR, and unknown URLs return 404.
- **API journey (63 checks, all pass).** A scripted run with throwaway accounts, all deleted afterwards. It covered:
  - browse, filters, facets, suggestions and semantic search;
  - signup, duplicate signup and a bad password;
  - profile, phone validation and addresses;
  - server cart: size is required, and reference items are refused;
  - coupon: discount computed on the server; unknown code rejected; a price sent by the client is ignored;
  - Razorpay is refused with "keys are not configured" — no fake success;
  - demo order: idempotent, and its total matches the quote;
  - order history and detail, cancel and double-cancel;
  - refusal to refund a demo order;
  - admin fulfilment: shipping requires tracking, and illegal transitions are refused;
  - return request, and the status timeline;
  - 403 for customers and 401 for anonymous users on 6 admin endpoints;
  - no self-promotion to admin; no access to other users' orders;
  - admin product create, edit and archive;
  - suspension revokes sessions and blocks login;
  - audit log;
  - webhook with a bad signature is rejected.
- **Browser E2E (Playwright, new):** 10 tests pass on desktop and mobile (Pixel 7), twice in a row. They cover:
  - home with no console errors and no horizontal overflow;
  - shop and product page;
  - search, plus the out-of-catalogue message;
  - 404;
  - the full journey: signup, size validation, add to cart, demo checkout, order, order summary, cancel with a required reason, order history, and the customer blocked from `/admin` (UI, plus a 403 from the API);
  - Copilot small talk, and a real product request.

  Run them with `npm run test:e2e` (needs the backend running). Test accounts (`pw-e2e-*@example.com`) are deleted by the global teardown. They are not in CI, because they need the database and the models.
- **AI features (live):** semantic search, intent, recommendations, Copilot, stylist, budget, seasonal and visual search all returned valid real-catalogue results. Invalid input returns 422, 400, 413 or 415 as appropriate.
- **Bug fixed (seasonal):**
  - A short-sleeve summer resort shirt ranked in the winter top 5, because winter penalised only swimwear. Summer, resort and short-sleeve items are now penalised in winter.
  - "down" (as in a down jacket) no longer matches "button-down".
  - Regression tests added.
- **Payments:** Razorpay could not be tested against Razorpay itself because no test keys are configured. The integration's signature, webhook, idempotency and refund logic is covered by simulated backend tests. No real payment was made.
- **Tests:**
  - Backend: 1,126 passed.
  - Frontend unit: 97 passed.
  - Browser E2E: 10 passed.
  - Typecheck clean; lint 0 errors.

## Update 2026-12-10: verification and admin

- **New PRs since the first report:**
  - #64 redesign, #65 blue theme, #66 catalogue v2 (39 active store products), #67 account.
  - #68 Razorpay test mode and orders (`27ad0c9`).
  - #69 AI audit fixes (`8355900`).
  - #70 admin management (`0825f7a`).
- **Tests:**
  - Backend: 1,107 passed.
  - Frontend: 95 passed; tsc clean; lint 0 errors; build OK.
  - CI is green on #70, including the Docker smoke test.
- **AI audit:** every endpoint was probed live.
  - **Fixed:**
    - The copilot returned HTTP 500 when products had no rating.
    - The copilot answered small talk with "I found 5 products".
    - Gibberish searches got no weak-match warning.
    - `/recommend` returned nothing for "office wear".
    - Visual search showed a missing rating as 0.
  - **Latency:** semantic search 0.3–0.4 s warm; visual search ~1.5 s warm (~22 s cold, to load CLIP).
- **Admin:**
  - Product create, edit and archive.
  - Image upload, re-encoded to WebP.
  - User roles and suspension, with guards against self-change and losing the last admin.
  - Audit log viewer.
  - Dashboard metrics from live queries. Revenue counts only provider-verified payments.
- **Live probe:** run with throwaway accounts and products. Every record it created was deleted.
- **Still needs the owner:**
  - Razorpay test keys and a webhook secret, so a real sandbox payment can run.
  - Currency (USD vs INR).
  - Tax rate.
  - Email provider.
- **Not built:**
  - Server-side wishlist.
  - Review moderation (customers can't submit reviews yet).

## Overview

AI-assisted fashion product discovery: semantic search, intent detection, session-aware recommendations, a rule-based shopping copilot, stylist, budget optimizer, seasonal picks, image search, plus a demo commerce layer (cart, orders without payment, inventory, admin).

## Architecture

```
Browser ── TanStack Start (React 19, SSR, Vite 8) ── /api ──► FastAPI (Python 3.11)
                                                              ├─ MongoDB: products (12 store items), catalog_products (105,542 H&M reference
                                                              │           articles, no prices/images), users, session_events, carts, orders, inventory
                                                              ├─ sentence-transformers all-MiniLM-L6-v2 + FAISS (105,542 vectors)
                                                              └─ CLIP openai/clip-vit-base-patch32 (visual search)
```

Details: [README.md](README.md), [backend/README.md](backend/README.md), [DEPLOYMENT.md](DEPLOYMENT.md), [SECURITY.md](SECURITY.md).

## AI models and algorithms (all real; none mocked in production mode)

| Feature | Implementation |
|---|---|
| Semantic search | MiniLM embeddings → FAISS nearest neighbours → v2 reranker (category vocabulary, attribute boost, kids down-rank, out-of-catalogue detection, session intent) |
| Intent detection | Rule-based, whole-word matching; session intent aggregated from recorded events |
| Recommendations | Keyword, session category, rating and budget scoring over store products, with a reason per item |
| Copilot | Rule-based router over search/budget/seasonal tools (no LLM; an LLM copilot is deferred) |
| Stylist / Budget | Exhaustive bounded outfit search; budget allocation across categories, with currency conversion (frankfurter.dev) |
| Visual search | CLIP image embeddings, cosine similarity against store product images (embeddings cached per process) |

The frontend mock mode exists only with `VITE_USE_MOCKS=true` and shows a "demo mode" banner. Reference articles never get invented prices, ratings or stock.

## Workstreams

| WS | PR | Merge |
|---|---|---|
| WS-B2 request hardening | #43 | `41b6eed` |
| WS-D frontend data honesty | #44 | `9b3895e` |
| WS-E4 CI | #45 | `35582a1` |
| WS-G G-1 visual search performance | #47 | `5222578` |
| WS-B4 auth & dependencies | #50, #52 | `d376e88`, `6179a34` |
| WS-B3 API security | #53 | `95024cb` |
| WS-H search & intent quality | #54 | `016fe12` |
| WS-K frontend tests | #55 | `f5b97d7` |
| WS-I backend cleanup | #56 | `2bce5a2` |
| WS-C unified catalogue | #57 | `3c5b5bb` |
| WS-J deployment readiness | #58 | `86e7000` |
| WS-M commerce & RBAC | #59 | `07af73c` |
| WS-L documentation + WS-G G-2 (in-process form) | #60 | `ba1cc84` |
| Full-app run fixes | #61 | `96d6920` |
| npm advisories (final audit) | #62 | `08f85c3` |

Docs-only PRs: #46, #48, #51.

## Verification (actually executed)

- **Backend:** `pytest` **1061 passed** (local, Python 3.11 venv built from `requirements.txt`, plus CI).
- **Frontend:** Vitest **57 passed**; ESLint 0 errors (10 pre-existing warnings in generated `ui/` files); `tsc` clean; production build succeeds.
- **Security:** `pip-audit` reports no known vulnerabilities; `npm audit --omit=dev` reports 0 (12 fixed in #62); gitleaks (full history) and GitGuardian pass.
- **CI on `main`:** all six checks pass (backend tests, frontend lint/typecheck/tests/build, Docker image build + production smoke test, secret scan, npm audit, GitGuardian).
- **Live run** (2026-12-09, real MongoDB `CatalogIQ`, real FAISS, real CLIP):
  - `/health/ready` returns 200.
  - **Search:** semantic search ranks results and opens them (H&M result shown as "reference, not sold here"); out-of-catalogue queries are detected.
  - **AI features:** recommendations, copilot (budget in words), stylist (2 looks at $900; an honest explanation at $400), budget, seasonal, and visual search (3.9 s, real image downloads) all work.
  - **Accounts and commerce:**
    - signup, login, bad login (401) and `/me` work;
    - the cart works, and reference items are refused (422);
    - a demo order is placed with `not_charged_demo`;
    - a customer gets 403 on admin routes, and logout revokes the token (401).
  - **Frontend:** all 15 routes render over SSR (unknown route → 404), the `/api` proxy works, and the security headers are present.
- **Issues found by the live run and fixed (#61):**
  - The API failed to start because of a legacy email index name.
  - "coat" did not match "Overcoat".
  - The copilot ignored "100 dollars".
  - The stylist's explanation of an empty result was misleading.

## Run locally

```bash
# backend (needs backend/.env from .env.example; FAISS files in backend/ for semantic search)
cd backend
python -m venv .venv && . .venv/Scripts/activate      # Windows; use bin/activate elsewhere
pip install "torch==2.15.0" --index-url https://download.pytorch.org/whl/cpu
pip install -r requirements.txt -r requirements-dev.txt
uvicorn main:app --port 8000

# frontend
npm install && npm run dev                              # http://localhost:8080

# or MongoDB + backend in Docker
docker compose up --build
```

**Tests:**
- Backend: `cd backend && pytest -q`.
- Frontend: `npm test`, `npm run lint`, `npm run typecheck` and `npm run build`.

## External credentials needed

- **`MONGODB_URL`** (Atlas or local) and **`JWT_SECRET`**: required.
- **Hugging Face model downloads:** happen on first use; no key is needed.
- **frankfurter.dev exchange rates:** no key is needed.
- **No paid services are used.**

## Still open (need the owner)

1. **C-2 `--apply`:** copy both catalogues into `catalog_items`. The dry-run report hash is `cd53893d24762ec4`. The migration is additive, and its rollback is dropping the collection.
2. **J-5:** `articles.csv` to Git LFS or an external download. This rewrites history or changes the remote.
3. **LLM-backed copilot:** needs a paid provider key and cost limits.
4. **Branch protection:** make the CI jobs required checks.
5. **Test records from the 2026-12-09 live run:** one throwaway account `e2e-check-<timestamp>@example.com` and its demo order (`6b18671cae485b8fd21e268c`) are in the database. Delete them if unwanted.

## Remaining limitations

- Rate limits and caches are per process; with several replicas, put a shared limiter in front.
- The store catalogue has 39 active products (seeded demo data, labelled as such). The H&M catalogue has no prices or images, so it can be searched but not bought.
- There is no CSP from the app (it is set at the host); card payments use Razorpay test mode; demo checkout is disabled when `APP_ENV=production`.
- Deferred with reasons in `MASTER_ROADMAP.md`:
  - I-1/I-2 (router merge and package layout);
  - K-3/K-5;
  - retiring the v1 reranker;
  - the online search-feedback loop.
