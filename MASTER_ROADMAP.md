# CatalogIQ AI — Master Roadmap

| | |
|---|---|
| **Audit date** | 2026-11-30 |
| **Audited commit** | `main` @ `60e2824` (merge of PR #42, WS-E3.36-S8) |
| **Baseline** | 833 backend tests passing · `tsc --noEmit` clean · ESLint 0 errors / 10 warnings · working tree clean |
| **Companion** | [`PROJECT_PROGRESS.md`](PROJECT_PROGRESS.md) holds status, test results, decisions and history |

This is the single prioritised backlog for the repository. It **supersedes the
open-items sections** of `CATALOGIQ_IMPLEMENTATION_ROADMAP.md` and
`PHASE1_PLAN.md`. Those documents (and the `CATALOGIQ_*_REVIEW.md` /
`CATALOGIQ_AUDIT.md` set from 2026-11-27) stay as historical records; finding
IDs from them (`C-xx`, `H-xx`, `SEC-xx`) are cited here so nothing is lost.
Items already resolved by WS-A, WS-F, WS-B (bcrypt), S10 and WS-E1…E3.36 are
**not** repeated as tasks.

---

## 1. Project overview

CatalogIQ AI is a fashion product-discovery demo: a TanStack Start (React 19)
frontend, generated and synced with Lovable, and a FastAPI backend on MongoDB
Atlas. Its distinguishing feature is semantic search over 105,542 H&M articles
(Sentence-Transformers `all-MiniLM-L6-v2` + FAISS) with a rule-based reranker
that has an offline evaluation harness. Around it sit rule-based features
(copilot, stylist, budget optimiser, seasonal picks), CLIP visual search, JWT
accounts and session-based personalisation.

**Deployment status:** not publicly deployed (owner-confirmed 2026-11-30).
Local development and testing only.

## 2. Current architecture

```text
Browser ── TanStack Start SSR app (Vite, Lovable config, Nitro/Wrangler output)
   │        state: TanStack Query · cart/wishlist + JWT in localStorage
   │        src/lib/api/services.ts → axios → /api  (falls back to mock data on ANY error)
   ▼
FastAPI (backend/main.py) — CORS only, no other middleware
   ├─ api/v1/  products · intent/event · recommend · auth · budget
   ├─ routes/  semantic-search · copilot · stylist · seasonal · visual-search
   ├─ search.py           MiniLM + FAISS IndexFlatL2, loaded in lifespan, inference off-loop
   ├─ services/           rerankers v1/v2, query parsers v1/v2, budget, recommendation,
   │                      session intent, taxonomy, catalogue scope/vocabulary, FX rates
   └─ ai/                 IntentDetector (regex/substring), ShoppingCopilot (router),
                          RecommendationEngine (thin wrapper over semantic_search)
        │
MongoDB: catalog_products (105,542 H&M, no price/image) · products (12 demo items)
         users · session_events (30-day TTL)
External: Hugging Face (model download) · api.frankfurter.dev (FX) · product image hosts
```

There is **no LLM** anywhere in the system. "AI Copilot", "AI Stylist" and the
intent detector are deterministic rules over search results; this is stated
honestly in the READMEs and is a design fact, not a defect.

## 3. Maturity / status

| Area | Maturity | Notes |
|---|---|---|
| Backend reproducibility & startup | **Good** | Pinned deps, lifespan loading, `/health/ready`, unsafe-config guard |
| Semantic search quality | **Good (behind flags)** | v2 + S3/S4/S5 reach NDCG@10 0.874 vs 0.622 offline, but every flag defaults **off** |
| Backend tests | **Good** | 833 tests, mocks/fakes only, collection-safe |
| Data-script safety | **Good** | Dry-run defaults, explicit destructive flags, production refusal |
| Auth | **Partial** | bcrypt fixed; no RBAC, no token revocation, no rate limits, no unique email index |
| API hardening | **Weak** | Unbounded inputs, no security headers, docs always on, debug `print()` |
| Frontend correctness/honesty | **Weak** | Silent mock fallback, wrong product on unknown ID, fabricated dashboard stats |
| Visual search | **Weak** | Blocks the event loop; downloads and embeds up to 100 images per request |
| Commerce (cart/checkout/orders) | **Absent** | Client-side cart only; checkout button is decorative |
| CI/CD, containers, monitoring | **Absent** | No `.github/`, no Dockerfile, `print()`-based logging |
| Frontend tests | **Absent** | No test runner configured |

## 4. Audit findings (summary)

Severity: **Crit** = wrong output or exploitable today · **High** · **Med** · **Low**.

### 4.1 Correctness bugs (verified)

| ID | Sev | Finding | Evidence |
|---|---|---|---|
| F-01 | Crit | `getProduct()` returns `PRODUCTS[0]` on **any** error, including a 404. Unknown IDs and every H&M ID from semantic search render the wrong product | `src/lib/api/services.ts:208-213` |
| F-02 | High | Every read path silently falls back to mock data on any error (C-05). Visual search fabricates similarity scores (0.92, 0.88…) for mock items | `src/lib/api/client.ts:30-41`, `services.ts:684-692` |
| F-03 | High | Dashboard shows hard-coded business metrics ("$412,980 assisted revenue", "128,410 products indexed") as fact (H-08) | `src/routes/dashboard.tsx:36-51` |
| F-04 | Med | `POST /api/budget` with `{"budget": Infinity}` passes validation and crashes response serialisation → 500 (verified). WS-B2 found more: `NaN`/`-Infinity` also returned 500 on `/budget` and `/stylist` (the default 422 body echoes the value and cannot be JSON-encoded), and `/recommend?max_price=inf` returned 500. Fixed in WS-B2 (PR #43, merged `41b6eed`) | `api/v1/budget_optimizer.py:12` |
| F-05 | Med | Intent detector uses raw substring matching: `"white trainers"` → `seasonal_search` (`rain`), `"knitwear"`/`"swimwear"` → `styling` (`wear`), `"bestseller dress"` → `recommendation` (`best`) — the last one **bypasses the reranker** in `/semantic-search` (verified) | `ai/intent_detector.py` |
| F-06 | Med | `/semantic-search` recommendation branch ignores `top_k` and the session, always returns ≤10 unreranked results | `routes/semantic_search.py:105-117` |
| F-07 | Low | Copilot always uses the v1 reranker regardless of `SEARCH_RERANK_VERSION` (known, BASELINE §7.5) | `ai/copilot.py:20` |
| F-08 | Low | Redundant condition in currency handling (`currency != "USD" and (… or currency != "USD")`) | `api/v1/recommend.py:28-30` |

### 4.2 Security findings

| ID | Sev | Finding | Prior ID |
|---|---|---|---|
| S-01 | High | No rate limiting on login/signup (brute force), AI endpoints or event ingestion | H-01 |
| S-02 | High | Unbounded inputs: `SearchRequest.query`, `session_id` (semantic search, recommend), recommend `query`/`category`, stylist `occasion`/`style`/`notes`/`bodyType`, budget `categories` (list length and item length), budget/stylist upper bound | WS-B plan |
| S-03 | High | Dependency advisories to confirm with `pip-audit`: `python-jose==3.3.0` (CVE-2024-33663 algorithm confusion, CVE-2024-33664 JWE DoS; project is unmaintained), `python-multipart==0.0.9` (CVE-2024-53981 DoS), `starlette==0.38.6` (CVE-2024-47874 multipart DoS), `ecdsa` (Minerva timing, no fix). Pinned via `fastapi==0.115.0` | SEC-xx |
| S-04 | High | No unique index on `users.email`. Signup is check-then-insert, so concurrent signups can create duplicate accounts; the `DuplicateKeyError` handler is dead code | H-02 |
| S-05 | Med | Deactivated users keep valid tokens until expiry (24 h): `get_required_user` never re-checks `is_active`; no `iat`/`jti`/`token_version`, no logout revocation | H-14 |
| S-06 | Med | `POST /api/intent/event` is unauthenticated and accepts `purchase` from clients; anyone can poison any `session_id`'s personalisation or flood `session_events` | H-03 |
| S-07 | Med | No security headers (CSP, `X-Content-Type-Options`, `Referrer-Policy`, frame options); Swagger/ReDoc/OpenAPI always public | SEC-xx |
| S-08 | Med | `/health/ready` publicly returns environment name, catalogue counts and raw search-engine exception text | PHASE1 risk |
| S-09 | Med | Visual search: no decompression-bomb guard (8 MB PNG can declare huge dimensions), follows redirects when fetching DB-stored image URLs | C-07 |
| S-10 | Low | `JWT_ALGORITHM` accepts any string; should be restricted to HS256/384/512 | — |
| S-11 | Low | Login skips bcrypt for unknown emails → timing-based account enumeration | — |
| S-12 | Low | `stylist` prints full request payloads; FX and DB modules use `print()` (unstructured, unredactable logs) | — |
| S-13 | Low | JWT in `localStorage` (XSS-reachable); frontend never handles 401/expiry | H-14 |
| S-14 | Info | `.env` files are gitignored and not tracked (verified). No secrets found in tracked files during this audit | — |

### 4.3 Performance & reliability

| ID | Sev | Finding |
|---|---|---|
| P-01 | High | Visual search runs CLIP **on the event loop**: first call downloads/loads CLIP synchronously; each call fetches up to 100 images sequentially (15 s timeout each) and embeds each one. One request can stall the whole API for minutes (C-07) |
| P-02 | Med | Stylist builds the full Cartesian product of tops × trousers × footwear (up to 500³) — fine for 12 demo items, explosive once `products` grows |
| P-03 | Med | Exchange rates fetched from `api.frankfurter.dev` on every non-USD request; no cache, no fallback |
| P-04 | Low | FAISS `IndexFlatL2` (exact, 162 MB) — acceptable at 105k vectors; revisit only if catalogue grows ×10 |
| P-05 | Low | `get_database()` silently recreates the Motor client when closed; masks lifecycle bugs |

### 4.4 Architecture & technical debt

| ID | Finding |
|---|---|
| T-01 | Two disconnected catalogues (`catalog_products` H&M without price/image vs. 12-item `products`). Search results cannot be opened, carted or budgeted (C-02, C-03). Root cause of F-01's visible impact |
| T-02 | Route handlers split across `api/v1/` and `routes/` for historical reasons only |
| T-03 | `semantic_reranker.py` is 1,312 lines; v1 and v2 rerankers and query parsers co-exist behind flags. Promote v2 or delete it — keeping both indefinitely doubles maintenance |
| T-04 | Business logic inside route handlers (`budget_optimizer.py`, `stylist.py`, `seasonal.py`, `visual_search.py`) instead of services; inline `import re` |
| T-05 | `datetime.utcnow()` (deprecated) in `utils/jwt.py`, `models/user.py` |
| T-06 | `services.ts` is 743 lines of defensive field-name guessing (`["price","selling_price","current_price"]`) — a symptom of no shared API contract. No generated types from OpenAPI |
| T-07 | `articles.csv` (36 MB) is tracked in git; three local virtualenvs and orphaned legacy `products.index`/`product_ids.pkl` (162 MB, ignored) in `backend/` |
| T-08 | Two frontend lockfiles (`package-lock.json`, `bun.lock`). Resolved 2026-12-08: npm is authoritative; `bun.lock` kept for Lovable |
| T-09 | ESLint: 10 `react-refresh/only-export-components` warnings, 6 files in shadcn-generated `src/components/ui/*` plus `auth-context.tsx`, `theme-provider.tsx`, `layout/sidebar.tsx` (low value; fix only the three app files) |

### 4.5 Documentation

| ID | Finding |
|---|---|
| DOC-01 | Ten planning/review documents at repo root with overlapping, partly stale content. `PHASE1_PLAN.md` §6 status is dated 2026-11-27 and says WS-E "not started" although E1–E3.36 are merged |
| DOC-02 | Root `README.md` "Current Progress" list is out of date and omits most delivered work |
| DOC-03 | No deployment, frontend architecture or contribution/PR-workflow documentation; no CHANGELOG / release notes despite two endpoint retirements |

## 5. Priority definitions

- **P0** — produces wrong results for users today, or blocks safe progress / any deployment.
- **P1** — high-priority security, reliability or correctness work; required before any public deployment.
- **P2** — medium: quality, maintainability, performance and feature completeness.
- **P3** — low: polish and long-term improvements.

🔒 marks tasks that need **explicit owner approval** under the mission's stop rules
(public API contract changes, auth behaviour changes, DB index/migration, feature removal,
new infrastructure, deployment).

## 6. Workstreams and tasks

Workstream IDs continue the Phase 1 scheme (WS-B, WS-C, WS-D, WS-E were planned
but not finished); new workstreams start at WS-G.

### Overview

| WS | Name | Priority | Risk | Depends on |
|---|---|---|---|---|
| WS-D | Frontend data honesty | P0 | Low–Med | — |
| WS-B2 | API input bounds & log hygiene | P1 | Low | — |
| WS-E4 | Continuous integration | P1 | Low | — |
| WS-B3 | Abuse protection (rate limits, headers, docs gating) | P1 | Med | WS-B2 |
| WS-B4 | Auth hardening & dependency upgrades | P1 | Med | WS-E4 |
| WS-G | Visual search performance & safety | P1 | Med | — |
| WS-H | Search/intent correctness | P2 | Low–Med | — |
| WS-C | Unified catalogue | P2 | **High** | WS-D, owner decisions |
| WS-I | Backend structure & tech debt | P2 | Low | WS-E4 |
| WS-J | Observability & deployment readiness | P2 | Med | WS-B3, WS-E4 |
| WS-K | Frontend quality & tests | P2 | Low | WS-E4 |
| WS-L | Documentation consolidation | P2 | Low | — |
| WS-M | Commerce & AI features (Phase 2/3) | P3 | High | WS-C |

---

### WS-D — Frontend data honesty (P0)

> **Status 2026-12-08:** ✅ Complete. D-1 … D-5 merged in PR #44 (`9b3895e`); D-2/D-3 approved by the owner. Details are in `PROJECT_PROGRESS.md` §3a.

**D-1 · Show "Product not found" instead of the wrong product** — P0
- **Problem:** F-01. `getProduct` falls back to `PRODUCTS[0]` on any failure, including 404s; H&M IDs from search always 404 on `/api/products/{id}`.
- **Solution:** Distinguish 404 (throw a typed `NotFoundError`) from network errors; render a not-found state in `product.$productId.tsx`; encode the ID with `encodeURIComponent`.
- **Impact:** Users stop seeing a different product than the one they clicked. **Risk:** Low. **Deps:** none (a test runner from K-1 is desirable).
- **Files:** `src/lib/api/services.ts`, `src/routes/product.$productId.tsx`.
- **Validation:** `tsc`, `eslint`, manual check with backend up (valid ID, unknown ID, H&M ID) and down.
- **Acceptance:** unknown ID shows not-found; valid demo ID unchanged; no `PRODUCTS[0]` fallback remains.

**D-2 · Mock fallback only when `VITE_USE_MOCKS=true`, with a visible "Demo data" badge** — P0 🔒(visible behaviour change)
- **Problem:** F-02 (C-05). Outages are invisible; visual search fabricates similarity scores.
- **Solution:** `requestWithFallback` falls back only when the flag is set; otherwise rethrows. Add real error/retry states to the affected routes. Remove fabricated similarity from the visual-search fallback.
- **Impact:** Honest UI; outages become diagnosable. **Risk:** Medium — with the backend down, pages show errors instead of a browsable demo (this is the intent). **Deps:** D-1.
- **Files:** `src/lib/api/client.ts`, `services.ts`, `mock.ts`, `src/routes/{index,search,dashboard,stylist,seasonal,visual-search}.tsx`, `.env` docs.
- **Validation:** backend down with flag off → error states; flag on → mock + badge.
- **Acceptance:** no silent fallback path remains; every fallback is flag-gated and labelled.

**D-3 · Remove or label fabricated dashboard/landing statistics** — P0 🔒(content removal)
- **Problem:** F-03 (H-08).
- **Solution:** Replace hard-coded KPIs with real values where an endpoint exists (product count from `/health/ready` is not suitable publicly — use `/api/products` `total`) or label the cards "Illustrative".
- **Risk:** Low. **Files:** `src/routes/dashboard.tsx`, `src/routes/index.tsx`, `src/routes/login.tsx`.
- **Acceptance:** no unlabelled invented business metric is displayed.

**D-4 · Handle 401/expired tokens in the client** — P1
- **Problem:** S-13. An expired token leaves the UI "logged in" with failing calls.
- **Solution:** Axios response interceptor clears the token and auth state on 401 from `/auth/*`.
- **Risk:** Low. **Files:** `src/lib/api/client.ts`, `src/components/auth-context.tsx`.

**D-5 · Remove production `console.log` in tracking** — P2
- **Files:** `src/lib/api/tracking.ts`. Log only in `import.meta.env.DEV`.

---

### WS-B2 — API input bounds & log hygiene (P1)

> **Status 2026-11-30:** B2-1 and B2-2 implemented and validated (942 tests passing), implementation approved by the owner, merged 2026-12-08 (PR #43, merge `41b6eed`). The limits were revised before implementation; the implemented values are in `PROJECT_PROGRESS.md` §3. The batch also found that `NaN`/`-Infinity` returned 500 on `/budget` and `/stylist`, and `max_price=inf` returned 500 on `/recommend`. All now return 422. B2-3 is not part of this batch.

**B2-1 · Bound every request field** — P1 🔒(tightens public validation: oversized input → 422)
- **Problem:** S-02, F-04.
- **Solution (original audit proposal, superseded; see the status note above for what was implemented):** semantic-search `query` ≤ 500 chars, `session_id` ≤ 128 (match `/intent/event`); recommend `query` ≤ 500, `category` ≤ 100, `session_id` ≤ 128; stylist `occasion`/`style`/`bodyType` ≤ 100, `notes` ≤ 1000, `budget` ≤ 1,000,000 and finite; budget `categories` ≤ 20 items × 100 chars, `priority` as a `Literal`, `budget` ≤ 1,000,000 and finite (`allow_inf_nan=False`).
- **Impact:** removes a 500 and a cheap CPU/memory abuse vector. **Risk:** Low — limits are generous; the batch must first confirm the frontend forms and `services.ts` never send more than each limit.
- **Files:** `routes/semantic_search.py`, `api/v1/recommend.py`, `routes/stylist.py`, `api/v1/budget_optimizer.py`, tests.
- **Validation:** new parametrised 422 tests per field; existing 833 pass.
- **Acceptance:** each bound has a boundary test (limit passes, limit+1 → 422); `Infinity`/`NaN` → 422.

**B2-2 · Replace `print()` with `logging`; stop logging stylist request payloads** — P1
- **Problem:** S-12. **Files:** `routes/stylist.py`, `services/exchange_rate_service.py`, `database/connection.py`.
- **Risk:** Low. **Acceptance:** no `print(` in runtime modules (a test can assert this, like the existing `*_retired` tests).

**B2-3 · Restrict `JWT_ALGORITHM` to `HS256|HS384|HS512`** — P2
- **Problem:** S-10. **Files:** `config.py`, `tests/test_settings.py`. **Risk:** Low (default unchanged).

---

### WS-E4 — Continuous integration (P1)

> **Status 2026-12-08:** E4-1, E4-2 (report-only audits; gitleaks blocking) and E4-4 implemented in `.github/workflows/ci.yml`; merged in PR #45 (`35582a1`), CI green on `main`. E4-3 (ruff) moved to WS-I. Details are in `PROJECT_PROGRESS.md` §3b.

**E4-1 · GitHub Actions: backend tests + frontend lint/typecheck/build** — P1 🔒(adds a remote workflow)
- **Problem:** No CI (`.github/` absent); every PR relies on a local run.
- **Solution:** `.github/workflows/ci.yml` — Python 3.11, `pip install -r requirements.txt -r requirements-dev.txt` (cache pip; CPU-only torch index to keep the job small), `pytest -q tests` from `backend/`; Node job: install with the chosen lockfile, `eslint .`, `tsc --noEmit`, `vite build`.
- **Impact:** regression net for all later work. **Risk:** Low (no runtime change). **Deps:** decision on npm vs bun (T-08).
- **Validation:** workflow green on a PR; deliberately failing test turns it red.
- **Acceptance:** required check on `main` (branch protection is the owner's setting).

**E4-2 · Secret scanning and dependency audit in CI** — P1
- `gitleaks` (full history once, then diff), `pip-audit -r requirements.txt`, `npm audit --omit=dev` (report-only at first).

**E4-3 · Ruff lint for the backend** — P2
- Start with a minimal rule set (pyflakes + import order) to avoid a mass reformat.

**E4-4 · Add a `typecheck` script to `package.json`** — P3

---

### WS-B3 — Abuse protection (P1)

> **Status 2026-12-08:** B3-1 (in-memory sliding-window limiter, `core/rate_limit.py`; login per IP 20/5 min + per email 10/15 min, signup 10/h, semantic search 60/min, copilot 30/min, visual search 10/min, intent events 120/min; 429 + `Retry-After`; `X-Forwarded-For` only with `TRUST_PROXY_HEADERS`), B3-2 (security headers, HSTS outside dev, docs/OpenAPI off outside dev), B3-3 (trimmed `/health/ready` outside dev), B3-4 (`purchase` events rejected) and explicit CORS (no credentials, listed methods/headers) merged in PR #53 (`95024cb`). **WS-B3 complete.**

**B3-1 · Rate limiting** — P1 🔒(new 429 responses)
- **Problem:** S-01, S-06. **Solution:** in-memory sliding-window limiter behind a small interface (Redis-ready, no new infrastructure now): strict on `/auth/login` and `/auth/signup` (per IP + per email), moderate on `/semantic-search`, `/copilot/chat`, `/visual-search`, `/intent/event`.
- **Risk:** Medium (proxy IP handling; must not throttle tests). **Files:** `backend/core/rate_limit.py` (new), routers, tests.
- **Acceptance:** N+1th login attempt in the window → 429 with `Retry-After`; other routes unaffected.

**B3-2 · Security headers middleware; disable docs when `APP_ENV=production`** — P1
- **Problem:** S-07. **Files:** `main.py`, tests. **Risk:** Low (API-only headers; the frontend CSP is a separate task in WS-J).

**B3-3 · Trim `/health/ready` outside development** — P2
- **Problem:** S-08. Keep status codes; drop raw error text and counts unless `is_development`.

**B3-4 · Stop accepting `purchase` events from clients** — P2 🔒(public contract change)
- **Problem:** S-06 (planned in WS-B). Purchases should come from a server-side order flow, which does not exist yet; until then `purchase` is client-forgeable signal.

---

### WS-B4 — Auth hardening & dependency upgrades (P1)

> **Status 2026-12-08:** B4-1 (python-jose → PyJWT; FastAPI 0.165.2 / Starlette 1.10 / multipart 0.0.34 / pymongo 4.20.2 and other pip-audit fixes; ecdsa/rsa/pyasn1 dropped), S-10 (HMAC-only `JWT_ALGORITHM`) and B4-4 (dummy-hash login) merged in PR #50 (`d376e88`), CI green on `main`; pip-audit clean except the runner's setuptools (upgraded in CI). B4-2 (unique `users.email` index; startup refuses on duplicates, read-only `scripts/check_user_duplicates.py`) and B4-3 (live `is_active`/existence check, `iat`/`jti`/`tv` claims, `POST /auth/logout` revokes all tokens) approved by the owner 2026-12-08 and merged in PR #52 (`6179a34`). **WS-B4 complete.** B4-5 deferred to WS-M.

**B4-1 · Replace `python-jose` with `PyJWT`; upgrade FastAPI/Starlette/python-multipart** — P1
- **Problem:** S-03. **Solution:** run `pip-audit` first to confirm; swap the JWT library (same HS256 tokens, so existing tokens stay valid); bump `fastapi` to a release that allows patched Starlette; bump `python-multipart`. Drop `ecdsa`/`rsa`/`pyasn1` if nothing else needs them.
- **Risk:** Medium (framework upgrade). **Deps:** E4-1 strongly recommended first.
- **Validation:** full suite; token created by old code verifies with new code (test).

**B4-2 · Unique index on `users.email`** — P1 🔒(DB index; fails if duplicates exist)
- **Problem:** S-04. **Solution:** read-only duplicate check script first; report; only then `create_index("email", unique=True)` at startup (idempotent). Never merges or deletes accounts.
- **Acceptance:** concurrent duplicate signup → 409; startup refuses loudly (does not crash-loop silently) if duplicates are found.

**B4-3 · Re-check `is_active` on authenticated requests; add `iat`/`jti`/`token_version`** — P1 🔒(auth behaviour)
- **Problem:** S-05. One extra `users` lookup per authenticated request (only `/auth/me` and `/auth/profile` today).

**B4-4 · Constant-time login for unknown emails** — P3
- **Problem:** S-11. Verify against a dummy hash when the user is missing.

**B4-5 · RBAC (`role` claim, `require_role`)** — P2 🔒(auth model)
- Only needed once an admin surface exists (WS-M). Admin grant via CLI only, as planned in WS-B.

---

### WS-G — Visual search performance & safety (P1)

> **Status 2026-12-08:** G-1 merged (PR #47, `5222578`, CI green on `main`) (CLIP load/inference and image decoding via `asyncio.to_thread`; catalogue fetches concurrent with a semaphore of 8, 5 s per-request timeout, 20 s total deadline, no redirects, http(s) only, 8 MB body cap; 40 MP dimension guard on upload (413) and catalogue images). G-2 done in reduced form (in-process cache; see below).

**G-1 · Move CLIP work off the event loop and bound it** — P1
- **Problem:** P-01. **Solution:** `asyncio.to_thread` for model load and embedding; fetch catalogue images concurrently with a bounded semaphore and a short total deadline; set `Image.MAX_IMAGE_PIXELS` and reject oversized dimensions (S-09); `follow_redirects=False` or same-host only.
- **Risk:** Low–Med. **Files:** `routes/visual_search.py`, tests.
- **Acceptance:** a concurrent `/health/live` request returns promptly while a visual search runs (test with a slow fake).

**G-2 · Precompute catalogue image embeddings** — P2

> **Reassessed 2026-12-09 (done in reduced form):** visual search compares against at most the 12 store products, so a precomputed artefact (build step, storage, invalidation when images change) is not justified. Instead `routes/visual_search.py` caches each catalogue image's CLIP embedding in process (keyed by URL, 1 h TTL, ≤ 1,000 entries): after the first search no catalogue images are downloaded. A stored artefact remains the right design if the store catalogue grows to thousands of items.
- **Solution:** offline script (dry-run default, like `create_hm_embeddings.py`) writes image vectors; the endpoint embeds only the upload. Removes per-request downloads entirely.
- **Deps:** G-1. **Risk:** Medium (new artefact).

---

### WS-H — Search & intent correctness (P2)

> **Status 2026-12-09:** H-1 (whole-word intent matching), H-2 (recommendation branch retrieves, reranks with session, honours `top_k`), H-3 (copilot uses `active_reranker()`), H-4 (**v2 + S3/S4/S5 are now the defaults**, decided on the §7 eval evidence: NDCG@10 0.62 → 0.87, OOC 24/24; v1 selectable via `SEARCH_RERANK_VERSION=v1`; v1 code kept for rollback, retirement left to WS-I), H-5 (1 h exchange-rate cache, last-good fallback ≤ 24 h marked `stale`), H-6 (stylist: top 20 by score + 10 cheapest per category) merged in PR #54 (`016fe12`). **WS-H complete.**

**H-1 · Word-boundary matching in `IntentDetector`** — P2
- **Problem:** F-05. Use `\b…\b` token matching; add the verified mis-classifications as regression tests. Re-run `eval/run_eval.py` to prove no regression.
- **Risk:** Low–Med (changes intent labels in responses; eval guards ranking).

**H-2 · Recommendation branch honours `top_k` and session** — P2 · F-06.

**H-3 · Copilot uses `active_reranker()`** — P2 · F-07. Behaviour only changes when v2 is enabled.

**H-4 · Decide on v2 promotion** — P2 🔒(changes default search results)
- Turn `SEARCH_RERANK_VERSION=v2` + S3/S4/S5 on by default after an owner review of `BASELINE.md` §7; then retire v1 (T-03). Largest single quality gain available.

**H-5 · Cache exchange rates (TTL ~1 h) with last-good fallback** — P2 · P-03.

**H-6 · Bound the stylist search space** — P2 · P-02. Pre-trim each category to its top N by score before combining.

---

### WS-C — Unified catalogue (P2, high risk)

> **Status 2026-12-09:** merged in PR #57 (`3c5b5bb`); C-2 `--apply` awaits owner review.
> - **Canonical schema + unified reads** (`services/catalog.py`): `CatalogItem` maps both `products` (store: real price/stock, purchasable) and `catalog_products` (H&M reference: `price`/`rating`/`image`/`in_stock` = null, `purchasable: false`). `GET /api/products/{id}` resolves either id space, so **search results can now be opened** (root cause of F-01). The frontend labels reference items "Catalogue reference item" and never shows invented rating, stock or price; Add to cart is disabled. No DB writes.
> - **C-1** `python -m scripts.profile_catalog` (read-only). Run 2026-12-09 on `CatalogIQ`: `products` 12 (100 % coverage); `catalog_products` 105,542 (price 0 %, image 0 %, description 99.6 %, 22,955 repeated names — expected for H&M colour variants).
> - **C-2** `python -m database.migrations.canonical_catalog_001`: dry run by default, additive upserts into the new `catalog_items` only, `--apply --confirm <hash>` must match a fresh dry run, source counts re-checked, rollback = drop `catalog_items`. Dry run 2026-12-09: 105,554 mapped, 0 invalid, 0 id collisions, **report hash `cd53893d24762ec4`**. **`--apply` awaits owner review** (roadmap dependency); nothing reads `catalog_items` yet.
> - **C-3** superseded: the unified read path above delivers its goal (openable search results) without switching collections.

**C-1 · Read-only catalogue profile script** — P2. Field coverage, counts, duplicates, DB-name check. No writes.

**C-2 · Additive canonical `catalog_items` collection (migration 001)** — P2 🔒(DB migration)
- As specified in `PHASE1_PLAN.md` WS-C: dry-run default, idempotent upserts into a new collection only, synthetic demo prices refused in production, source checksum unchanged.
- **Deps:** C-1, owner review of the profile and dry-run report.

**C-3 · Read paths switch behind `CATALOG_COLLECTION`** — P2 🔒. Default unchanged until approved. Makes search results openable (fixes the root cause behind F-01).

---

### WS-I — Backend structure & tech debt (P2)

> **Status 2026-12-09:** I-3 (timezone-aware `created_at`), I-4 (`X-Request-ID` on every response; unhandled errors → generic 500 `{detail, request_id}`, traceback logged with the ID), I-5 (on-demand client creation in `get_database()` logged as a warning) merged in PR #56 (`2bce5a2`). **I-1 and I-2 intentionally deferred:** both are pure file moves with no behaviour change, and the route tests patch module internals (`routes.visual_search.load_clip`, `routes.semantic_search.active_reranker`, …), so moving code would mostly rewrite tests for no user-visible gain. Revisit together with WS-C's catalogue service. T-03 (retire v1 reranker) kept: v1 is the documented rollback for the v2 default.

- **I-1** Move business logic out of `budget_optimizer.py`, `stylist.py`, `seasonal.py`, `visual_search.py` into services (T-04). No behaviour change; existing route tests are the guard.
- **I-2** Consolidate `api/v1/` and `routes/` into one package (T-02). Pure move; URLs unchanged.
- **I-3** Replace `datetime.utcnow()` with timezone-aware UTC (T-05).
- **I-4** Global exception handler that returns a generic 500 body and logs a request ID.
- **I-5** Remove the silent client recreation in `get_database()` or log it as a warning (P-05).

### WS-J — Observability & deployment readiness (P2)

> **Status 2026-12-09:** J-1 (`LOG_FORMAT=json`, request ID on every log line, `catalogiq.access` line per request with method/path/status/latency, no query strings), J-2 (`backend/Dockerfile`: Python 3.11, CPU torch, non-root, model cache volume, healthcheck, 1 worker; root `docker-compose.yml` with local MongoDB; CI job builds the image and smoke-tests production mode), J-4 (baseline SSR security headers; framing left open for the Lovable preview; full CSP left to the host) implemented on `ops/ws-j-deploy-readiness`. J-3 is delivered as `DEPLOYMENT.md` in WS-L. J-5 (`articles.csv` to LFS) **not done**: it rewrites history or the remote, which AGENTS.md forbids without the owner.

- **J-1** Structured JSON logging with request IDs and latency per route.
- **J-2** Backend `Dockerfile` (CPU torch, model cache volume, non-root user) and a `docker-compose.yml` with local MongoDB for development. 🔒(new infrastructure files; no hosted services)
- **J-3** Deployment guide: environment variables, index artefact delivery, health probes, CORS, secrets handling.
- **J-4** Frontend CSP and security headers at the SSR/edge layer.
- **J-5** Decide whether to move `articles.csv` to Git LFS or an external download (T-07). 🔒(history/remote impact)

### WS-K — Frontend quality & tests (P2)

> **Status 2026-12-09:** K-1 (Vitest 5 + Testing Library + jsdom, `npm test`, CI step) and K-2 (API layer unit tests) done; plus 40 page/journey tests that mount the **real route tree** in a memory router with a fake axios adapter: landing, login/signup/profile, dashboard, search (results, loading, empty, error + retry, open product), product details (not-found, error after retries, out-of-stock, add to cart + tracking), copilot, stylist, budget, seasonal, visual search, sidebar navigation and 404. Found and fixed: the profile form pre-filled invented preferences (`M`, `minimal, modern, neutral`) that saving would persist. K-3 (OpenAPI-generated types) and K-5 (Playwright against a live backend) deferred; K-4 partly covered (tests query by label/role). Merged in PR #55 (`f5b97d7`). **WS-K complete** (K-3/K-5 deferred).

- **K-1** Add Vitest + Testing Library (🔒 new dev dependencies; must respect the Lovable toolchain and the chosen lockfile).
- **K-2** Unit tests for `services.ts` mappers (`mapApiProduct`, `normalizeProduct`) and the not-found path from D-1.
- **K-3** Generate API types from the backend OpenAPI schema to replace field-name guessing (T-06).
- **K-4** Accessibility pass (labels, focus states, colour contrast) on forms and the product card.
- **K-5** Playwright smoke test for search → product → cart (needs a running backend; CI job optional).

### WS-L — Documentation consolidation (P2)

- **L-1** Move the 2026-11-27 review set (`CATALOGIQ_*.md`, `PHASE1_PLAN.md`) to `docs/history/` with a pointer from this file. 🔒(file moves)
- **L-2** Refresh the root `README.md` "Current Progress" section (DOC-02).
- **L-3** Add `CHANGELOG.md` recording the `/api/search` and `/api/intent` retirements (DOC-03).
- **L-4** Contributor guide describing the checkpoint workflow and Lovable constraints.

### WS-M — Commerce & AI features (P3, Phase 2/3)

> **Status 2026-12-09:** implemented on `feat/ws-m-commerce`.
> - **Done:** server-side cart (`GET/PUT /api/cart`, merged with the local cart at login), demo checkout (`POST /api/orders`; server prices only, store products only, `payment_status: not_charged_demo`, records a server-side `purchase` intent event), order history (`/api/orders`, `/orders` page), inventory (`inventory` collection, atomic conditional decrements, rollback on a failed order; untracked = unlimited while in stock), and **RBAC (B4-5)**: `role` read from the DB on every request (token claims ignored), `require_admin`, `/api/admin/{orders,inventory}`, `/admin` page, roles granted only by `python -m scripts.grant_admin <email>` (bumps `token_version`). 15 backend tests (mongomock-motor) + 4 frontend tests.
> - **Deferred:** LLM-backed copilot (needs a paid provider key and owner approval of cost limits; the rule-based copilot stays) and the online search-quality feedback loop (needs real traffic to evaluate).

Original scope: server-side cart and orders, inventory, checkout without real payments (demo only, per Phase 1 condition 10), admin catalogue tools behind RBAC, an optional LLM-backed copilot with a provider abstraction, timeouts, cost limits and output validation, and an online search-quality feedback loop. Each item needs its own design and owner approval.

### WS-P — Production commerce transformation (2026-12-10)
- P1 theme ✅ (#65) · P2 catalogue v2 ✅ (#66) · P3 account ✅ (#67)
- P4 payments & orders (Razorpay test mode, server pricing, coupons, lifecycle, refunds) ✅ (#68)
- AI audit fixes (copilot 500 on unrated products, honest small-talk / out-of-catalogue / weak-match answers) ✅ (#69)
- P5 admin: product CRUD + archive, image upload, users/roles/suspend, audit-log viewer, live metrics ✅ (#70). Review moderation deferred: there is no review-submission feature, so nothing to moderate (seeded ratings are labelled demo).
- P6: browser E2E suite ✅ (Playwright, 10 tests, local only); seasonal winter relevance fix ✅. Still open: server-persisted wishlist (localStorage today), email notifications (no provider configured), real Razorpay run (needs test keys)

## 7. Cross-cutting gap summaries

**Testing gaps.** Backend: no rate-limit, security-header or input-bound tests (none exist to test yet); visual search tested only with mocks; no load test. Frontend: zero automated tests. E2E: none. AI: eval harness exists for search ranking but not for intent detection or the copilot.

**Deployment gaps.** No CI, no container, no deployment config, no log aggregation, no metrics, no alerting, no backup policy for `users`, model/index artefacts delivered by hand.

**Performance opportunities.** P-01 (largest), P-02, P-03; cache `/api/products` responses for the static demo set; precompute image embeddings (G-2).

## 8. Execution sequence (set by the owner, 2026-11-30)

1. **WS-B2**: request hardening ✅ merged (PR #43, `41b6eed`); B2-3 still open
2. **WS-D**: frontend correctness and honest data (D-1 … D-5) ✅ merged (PR #44, `9b3895e`)
3. **WS-E4**: CI pipeline ✅ merged (PR #45, `35582a1`)
4. **WS-G**: visual search performance ✅ G-1 merged (PR #47, `5222578`); G-2 done in reduced form (in-process embedding cache, WS-L PR)
5. **WS-B4**: dependency and database security ✅ merged (PR #50 `d376e88`, PR #52 `6179a34`); B4-5 → WS-M ✅
6. **WS-B3**: rate limiting and security headers ✅ merged (PR #53, `95024cb`)
7. **WS-H**: search and intent quality ✅ merged (PR #54, `016fe12`)
8. **WS-K**: frontend automated tests ✅ merged (PR #55, `f5b97d7`)
9. **WS-I**: backend cleanup ✅ merged (PR #56, `2bce5a2`); I-1/I-2 deferred
10. **WS-L**: documentation ✅ this PR (README, backend/README, DEPLOYMENT.md, SECURITY.md)
11. **WS-C**: unified catalogue ✅ merged (PR #57, `3c5b5bb`); C-2 `--apply` awaits owner review
12. **WS-J**: deployment readiness ✅ merged (PR #58, `86e7000`); J-5 needs the owner
13. **WS-M**: advanced commerce ✅ merged (PR #59, `07af73c`); LLM copilot and feedback loop deferred
14. **WS-N**: complete e-commerce frontend redesign (branch `ui/complete-ecommerce-redesign`): storefront, account, cart/checkout, AI tools and admin. Follow-ups that need backend work: admin users API, product CRUD API, server-side wishlist, size/colour on order lines, brand/availability filters, multiple product images

Each workstream follows the checkpoint workflow in `PROJECT_PROGRESS.md` §9, with every git step individually approved. The audit's original order put WS-E4 before WS-D; the owner's order is used. The one dependency to handle is that WS-D comes before the frontend test framework (WS-K). See the WS-D scope for how it is validated in the meantime.
