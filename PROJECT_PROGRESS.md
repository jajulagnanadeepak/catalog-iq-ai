# CatalogIQ AI — Project Progress

Living status document. The prioritised backlog lives in
[`MASTER_ROADMAP.md`](MASTER_ROADMAP.md); this file records what has been
done, what is in progress, results, decisions and risks. Historical detail for
Phase 1 is in `PHASE1_PLAN.md` and `backend/eval/BASELINE.md`.

**Last updated:** 2026-12-10 · **Tests:** 1,061 backend + 82 frontend passing; npm/pip audits clean

---

## 1. Current state

| | |
|---|---|
| Branch | `main` @ `07af73c` (Merge PR #59, WS-M), CI green |
| Deployment | Not publicly deployed (owner-confirmed 2026-11-30) |
| Current workstream | WS-N frontend redesign (`ui/complete-ecommerce-redesign`) |
| Final report | `PROJECT_COMPLETION_REPORT.md` |

## 2. Verification results (2026-11-30, `main` @ `60e2824`)

| Check | Command | Result |
|---|---|---|
| Backend tests | `backend/.venv-p1` (Python 3.11.9): `pytest -q tests` | **833 passed**, 1 warning (pytest-asyncio/anyio deprecation notice), 62 s |
| Frontend types | `npx tsc --noEmit` | 0 errors |
| Frontend lint | `npx eslint .` | 0 errors, 10 warnings (`react-refresh/only-export-components`) |
| Frontend build | not run during the audit | — |
| Frontend tests | none exist | — |
| CI | none exists | — |
| Dependency audit | not run (no `pip-audit` installed; no network calls made) | Advisories listed in MASTER_ROADMAP S-03 need confirmation |

Ad-hoc verifications performed during the audit (no code changed):
- `{"budget": Infinity}` passes `BudgetPayload` validation and fails JSON serialisation → HTTP 500 (MASTER_ROADMAP F-04).
- `IntentDetector`: `"white trainers"` → `seasonal_search`, `"knitwear jumper"` / `"swimwear"` → `styling`, `"bestseller dress"` → `recommendation` (F-05).

## 3. Completed workstreams

All merged into `main` through pull requests; each PR was validated locally before merge.

| Workstream | Summary | PR(s) | Key commit |
|---|---|---|---|
| Initial audit | Production-readiness audit and Phase 1 roadmap (`CATALOGIQ_*.md`) | — | `e34bb99` |
| WS-A | Reproducible backend: UTF-8 requirements, pinned ML deps, safe config, lifespan loading, `/health/live` + `/health/ready` | #1 | `c10ee67` |
| WS-F | Search-quality eval harness; v2 reranker with S1, S2, S3-lite, S4, S5 behind flags (default off). NDCG@10 0.622 → 0.874 offline | #1 | merge `2d52823` |
| WS-B (partial) | Passlib removed, direct bcrypt 5, existing hashes preserved, 72-byte limit | #2 | `daa4f19` |
| S10 | Recommendation intent returned 0 results — fixed (nested search results) | #3 | `252f1b2` |
| Docs | Phase 1 stabilisation status | #4 | `f7000b0` |
| WS-E1 | Pytest collection made safe | #5 | `123326b` |
| WS-E2 / E2b | Tests moved to `backend/tests/`; diagnostics to `backend/scripts/` | #6, #7 | `7ab4f1a`, `9fd3230` |
| WS-E3 (data safety) | Dry-run defaults and explicit destructive flags for seed, H&M import and embedding build | #8–#10, #13 | `3829b16`, `b3902f8`, `72ee506`, `1d2d086` |
| WS-E3 (retirements) | Legacy embeddings, currency migration, image patch, inspection, verification, intent, root seed, catalogue/trousers diagnostics, backups, root seasonal route retired with retirement tests | #11, #12, #14–#24 | various |
| WS-E3 (coverage) | ProductService, BudgetService, service, route, taxonomy and recommendation tests | #25, #26, #28, #29 | various |
| WS-E3 (dead code) | Unused modules, schemas, placeholder packages, dead recommendation code, unused frontend code removed | #27, #32–#35 | various |
| WS-E3 (consolidation) | Product and stylist helpers consolidated | #30 | `810d7a5` |
| WS-E3.29 | Repository documentation refresh | #31 | `ee4503e` |
| WS-E3.34 | Backend excluded from ESLint scope | #36 | `bb67fe2` |
| WS-E3.35 | Frontend TypeScript diagnostics resolved | #37 | `6f36e5b` |
| WS-E3.36 | Legacy `/api/search` and `/api/intent` deprecation notice | #38 | `3b61ea7` |
| WS-E3.36-S2 | Deprecation headers and log line for `/api/search` | #39 | `9c23f05` |
| WS-E3.36-S5 | Owner retirement decision recorded | #40 | `d10fa11` |
| WS-E3.36-S6 | Legacy keyword search `POST /api/search` retired | #41 | `86c4bab` |
| WS-E3.36-S8 | Legacy `POST /api/intent` retired (see below) | #42 | merge `60e2824` |
| **WS-B2** | **API input bounds and non-finite number rejection** (see below) | **#43** | `05e0d35`, merge `41b6eed` |

### WS-E3.36-S8 — Retire legacy `POST /api/intent` ✅

- Retired legacy `POST /api/intent` (now `404 Not Found`; no compatible successor, documented in `backend/README.md`).
- Preserved `POST /api/intent/event`.
- Preserved semantic search and `IntentDetector` (`ai/intent_detector.py`, used internally by `/api/semantic-search` and the copilot).
- PR #42 merged; merge commit `60e282494f382ba2e9a6d9d221fa1fd7334f15fd`.
- Post-merge verification: **833 backend tests passing** (re-confirmed during this audit).

### WS-AUDIT-1 — Full project audit and master roadmap ✅ (accepted by the owner 2026-11-30; documents not yet committed)

- Established repository state (matches the expected S8 baseline exactly).
- Audited architecture, backend, frontend, AI/search, security, database, testing, DevOps and documentation.
- Created `MASTER_ROADMAP.md` (findings F/S/P/T/DOC, workstreams, tasks with acceptance criteria) and this file.
- No source code changed. No git operations other than read-only inspection (`status`, `log`, `rev-parse`, `ls-files`, `cat-file`, `count-objects`).

### WS-B2 — API input bounds & log hygiene ✅ (merged 2026-12-08)

- Commit `05e0d35`, PR #43, merge commit `41b6eed76bf4a780a77d268d7d4b903fe9da7416`.
- Post-merge verification (2026-12-08): `origin/main` at `41b6eed`; full backend suite on the merged tree **942 passed**; `tsc` 0 errors; production build succeeds. B2-3 (log hygiene) remains open.

Approved by the owner on 2026-11-30 with conditions (no silent truncation, 422 for invalid input, no DB, frontend or other contract changes).

| Endpoint | Field | Limit | Before |
|---|---|---|---|
| `POST /api/semantic-search` | `query` | 1–2000 chars | min 1, no max |
| | `session_id` | ≤ 128 chars (`""` and `null` still accepted) | unbounded |
| `GET /api/recommend` | `query` | ≤ 2000 chars | unbounded |
| | `category` | ≤ 100 chars | unbounded |
| | `session_id` | ≤ 128 chars | unbounded |
| | `max_price` | ≥ 0 and finite | `inf` → 500 |
| `POST /api/stylist` | `occasion`, `style`, `bodyType` | ≤ 100 chars | unbounded |
| | `notes` | ≤ 2000 chars | unbounded |
| | `budget` | > 0 and finite, no upper cap | `Infinity` accepted; `NaN`/`-Infinity` → 500 |
| `POST /api/budget` | `budget` | > 0 and finite, no upper cap | `Infinity`/`NaN`/`-Infinity` → 500 |
| | `categories` | ≤ 20 items, each ≤ 100 chars | unbounded |
| | `priority` | unchanged (invalid value → 400) | — |

- **Revised before implementation:** the proposed 500-char search query limit became 2000 (to match the copilot's existing `message` limit, so the same text is never accepted by one endpoint and rejected by another). The proposed 1,000,000 budget cap was dropped, because the frontend's free-text budget inputs could reach any cap; only non-finite values are rejected. `priority` was left as it is, so it keeps its existing 400 response.
- **Consistent 422s:** a new app-level validation handler (`utils/validation_errors.py`) returns FastAPI's default 422 body, byte for byte, except that non-finite numbers in the echoed `input` become `"Infinity"`, `"-Infinity"` or `"NaN"`. Without it, rejecting `NaN` still produced a 500.
- **Logging:** the `print()` calls in `routes/stylist.py`, `services/exchange_rate_service.py` and `database/connection.py` now go through `logging` (`catalogiq.stylist`, `catalogiq.exchange_rates`, `catalogiq.database`). The stylist no longer logs the request or product details, only a count at DEBUG level.
- **Tests:** `tests/test_ws_b2_input_bounds.py` and `tests/test_ws_b2_logging.py` add 109 tests (95 in the first pass, plus 14 stylist pass-through tests the owner requested in review: each of `occasion`, `style`, `bodyType` and `notes` is accepted at its limit and reaches the handler unchanged, including leading and trailing spaces and a non-ASCII character; one past the limit returns 422 with no database query and no scoring; non-finite budgets are rejected before processing). Full suite: **942 passed**. `tsc` and ESLint are unchanged from the baseline (0 errors, 10 warnings).
- **Final validation (2026-11-30, re-run at the start of the execution mission):** 942 passed (WS-B2 files: 109), OpenAPI generates (17 paths, new limits present), `tsc` 0 errors, ESLint 0 errors / 10 warnings, `vite build` succeeds (output in git-ignored `.output/`), `git diff --check` clean. Source diff unchanged since the owner's review (SHA-256 `f48c1d87…ad552`).

### 3a. WS-D — Frontend data honesty ✅ (merged 2026-12-08)

Commit `a9b85d9`, PR #44, merge commit `9b3895e`. D-2 and D-3 approved by the owner on 2026-12-08. Post-merge: `origin/main` at `9b3895e`; the merged tree is identical to `a9b85d9`. No CI existed at merge time. Lovable sync can't be checked from here.

| Task | Change | Files |
|---|---|---|
| D-1 | `getProduct` throws `NotFoundError` on 404 (no `PRODUCTS[0]` substitution); ID is URL-encoded; product page shows a "Product not found" state, doesn't retry 404s, and shows "Price unavailable" instead of $0 | `services.ts`, `errors.ts` (new), `product.$productId.tsx` |
| D-2 | `requestWithFallback` falls back only when `VITE_USE_MOCKS=true` **and** the backend is unreachable; HTTP errors are always rethrown. "Demo mode" banner on every page in mock mode. Malformed responses throw `InvalidResponseError` instead of silently returning mock data. Visual search no longer invents similarity scores; recommendations no longer invent reasons/scores; search results without a backend score stay unscored. Routes show error and retry states | `client.ts`, `services.ts`, `types.ts`, `demo-mode-banner.tsx` (new), `__root.tsx`, routes, cards |
| D-3 | Invented dashboard KPIs and charts removed; product count comes from `/api/products` `total`; landing/login/signup marketing claims (31% lift, 10k free queries, free delivery) removed; the landing chat example is labelled "Illustrative" | `dashboard.tsx`, `index.tsx`, `login.tsx`, `signup.tsx`, `product.$productId.tsx` |
| D-4 | Axios response interceptor: a 401 on a request that carried a token clears the token and dispatches `catalogiq:session-expired`; `AuthProvider` signs the user out in the UI | `client.ts`, `auth-context.tsx` |
| D-5 | Tracking no longer logs every event or success; failures are logged with `console.warn` only in development builds | `tracking.ts` |

Documentation: `VITE_USE_MOCKS` and the 401 behaviour documented in `backend/README.md` §8.

**Validation (2026-12-08):** `tsc --noEmit` 0 errors; ESLint 0 errors, 10 warnings (unchanged, generated `ui/` files); `vite build` succeeds; backend `pytest -q tests` **942 passed**; no `PRODUCTS[0]` fallback or `console.log` left in `src/`. Not performed: manual browser checks with the backend up and down (no frontend test runner until WS-K). These should be done in the Lovable preview after the merge.

### 3b. WS-E4 — Continuous integration ✅ merged (PR #45, `35582a1`)

All five checks green on the PR (backend tests, frontend lint/typecheck/build, gitleaks, npm audit, GitGuardian) and on `main` after the merge (run 48109867161, 2026-12-08).

Branch `ci/ws-e4-github-actions`. `.github/workflows/ci.yml` runs on pull requests, pushes to `main` and manual dispatch, with `permissions: contents: read` and `persist-credentials: false`:

| Job | What it does | Blocking |
|---|---|---|
| Backend tests | Python 3.11, pip cache, CPU-only `torch==2.15.0`, `pytest -q tests` (offline fakes; no DB or secrets) | yes |
| pip-audit (step) | Audits the installed backend environment | report only |
| Frontend | Node 22, `npm ci` (fails on lockfile drift), `npm run lint`, `npm run typecheck`, `npm run build` | yes |
| Secret scan | gitleaks 8.21.2 over the full history, redacted output | yes |
| npm audit | `npm audit --omit=dev` | report only |

Also: `typecheck` script added to `package.json` (E4-4). E4-3 (ruff) is deferred to WS-I so this PR stays free of code reformatting.

**Local validation (2026-12-08, clean worktree of `main` with no untracked files):** backend **942 passed**; `npm ci` succeeds; lint 0 errors / 10 warnings; typecheck 0 errors; build succeeds; workflow YAML parses. `npm audit` reports advisories in axios, follow-redirects, vite, @tanstack/react-start, @tanstack/start-server-core, seroval, js-yaml and source-map-js; these go to WS-B4. Not yet verified: the first run on GitHub, and gitleaks over the history (gitleaks and Docker aren't available locally).

**First CI run failed at `npm ci`: `Missing: lru-cache@11.5.4 from lock file`.** Root cause: `unstorage@2.0.0-alpha.7` (nested under `nitro`) has an optional peer dependency `lru-cache@^11.2.6`, but the lockfile only had the hoisted `lru-cache@5.1.1`, so the tree was invalid (`npm ls` reported `ELSPROBLEMS`). npm 11, used locally, tolerates this in `npm ci`; npm 10, which ships with Node 22 in CI, does not. Fix: commit `9bb3b54` (owner) adds `node_modules/nitro/node_modules/lru-cache@11.5.4` (optional peer) to the lockfile; this matches exactly what `npm@10.9.2 install --package-lock-only` generates (same integrity hash). No version upgrades; `package.json` and `bun.lock` unchanged. Verified from a clean worktree: `npm ci` passes under npm 10.9.2, `npm ls --all` is valid, lint 0 errors, typecheck 0 errors, build succeeds, backend 942 passed.

## 4. Workstream status

| WS | Name | Status |
|---|---|---|
| WS-B2 | Request hardening | ✅ PR #43 |
| WS-D | Frontend data honesty | ✅ PR #44 |
| WS-E4 | Continuous integration | ✅ PR #45 |
| WS-G | Visual search performance | ✅ G-1 PR #47; G-2 in-process embedding cache (WS-L PR) |
| WS-B4 | Auth hardening & dependencies | ✅ PRs #50, #52 (PyJWT, unique email index, token versioning, logout) |
| WS-B3 | Abuse protection | ✅ PR #53 (rate limits, headers, CORS, prod hardening) |
| WS-H | Search & intent quality | ✅ PR #54 (word-boundary intents, v2 default, copilot v2, top_k) |
| WS-K | Frontend tests | ✅ PR #55 (Vitest page tests in CI) |
| WS-I | Backend cleanup | ✅ PR #56 (request IDs, generic 500s); I-1/I-2 deferred |
| WS-C | Unified catalogue | ✅ PR #57 (CatalogItem, unified lookup, migration 001 dry-run only) |
| WS-J | Deployment readiness | ✅ PR #58 (JSON logs, Dockerfile, compose, CI image smoke test) |
| WS-M | Commerce & RBAC | ✅ PR #59 (cart, demo orders, inventory, admin) |
| WS-L | Documentation | ✅ PR #60 |
| — | Full-app run fixes | ✅ PR #61 (startup index conflict, coat/Overcoat, currency words, stylist reason) |
| — | npm advisories | ✅ PR #62 (12 → 0, incl. TanStack Start XSS) |
| — | Dev SSR timeout fix | ✅ `2db376a` (Vite watcher ignores backend virtualenvs) |
| WS-N | Complete e-commerce frontend redesign | 🔄 branch `ui/complete-ecommerce-redesign` (see §5a) |

## 5a. WS-N frontend redesign (2026-12-10)

Delivered: a new design system (warm neutral tokens, Fraunces + Inter, shared states and price components), a storefront (home, `/shop` with URL filters, search, product page), the account area (overview, orders, `/order/$orderId`, wishlist, profile and settings), `/cart`, a demo `/checkout` and confirmation page, redesigned AI tools, and a separate admin layout (`/admin`, `/admin/products`, `/admin/orders`, `/admin/customers`).

Honest limitations (the backend has no support for these):
- No users list, roles or account-status API for admins. `/admin/customers` is derived from orders, and the "Registered users" stat shows "Not available".
- No product create, edit or delete API. Admins can edit stock only.
- The wishlist lives in localStorage on one device. Size and colour are not recorded on order lines. There is one image per product, so the gallery has no thumbnails.
- No brand or availability filter on the storefront, because `/products` doesn't support them.
- Some seed product images don't match their product, for example p-001 "Mercer Wool Overcoat" shows a T-shirt. This is a catalogue data issue, not a frontend one.

## 5b. Production transformation workstreams (2026-12-10)

| Workstream | PR | Status |
|---|---|---|
| Blue-and-white theme | #65 | ✅ merged |
| Catalogue v2: 39 demo products, variants, facets, autocomplete, PDP gallery, homepage sections | #66 | ✅ merged |
| Account: password/email change, deletion, phone, saved addresses | #67 | ✅ merged |
| Payments & orders: server pricing, coupons, shipping abstraction, Razorpay (test mode), webhooks, refunds, order timeline, cancel/return, invoice, admin fulfilment, coupons admin | WS-P4 | ✅ #68 |
| AI audit: copilot 500 on null ratings, small-talk/out-of-catalogue/weak-match honesty, /recommend stop words | WS-P | ✅ #69 |
| Admin: product CRUD + archive, image upload, users/roles/suspend, audit log, live metrics | WS-P5 | ✅ #70 |
| Final verification: 31 routes, 63-check API journey, Playwright browser E2E (10 tests), seasonal winter relevance fix | WS-P6 | ✅ |

**External requirements (blocked on the owner):**
- Razorpay test keys (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`) and a webhook secret. Until they are set, card payment is shown as unavailable and only demo checkout works (never in production).
- The store prices are in USD. Razorpay accounts need international payments enabled for USD; otherwise set `STORE_CURRENCY=INR` and re-price the catalogue.
- No shipping carrier is integrated: the manual provider charges flat fees, shows no delivery estimates, and admins enter carrier and tracking numbers by hand.
- Tax is not configured (`TAX_RATE=0`), so totals show "Tax: Not charged".

## 5. Known issues

Carried forward from Phase 1 (`backend/eval/BASELINE.md` §7.5) and still open:
- Recommendation result quality not evaluated against the live backend (S10 validated with fakes only).
- Copilot uses the v1 reranker (roadmap H-3).
- Inherited gender-inference substring defect; retrieval gaps reranking cannot fix; hand-written S5 vocabulary; evaluation-set limitations.
- Deferred: S5b, S6–S8 search work, S9 (frontend display of `out_of_catalog`).

New from this audit (details and IDs in MASTER_ROADMAP §4):
- **F-01** product page shows the wrong product for unknown IDs. **F-02** silent mock fallback. **F-03** fabricated dashboard metrics.
- **F-04** non-finite budget → 500: fixed by WS-B2 (PR #43, merged). **F-05** intent substring misclassification. **F-06** recommendation branch ignores `top_k`.
- **S-01…S-13** security findings, notably no rate limiting, unbounded inputs, dependency advisories, no unique email index.
- **P-01** visual search blocks the event loop.

## 6. Decisions log

| Date | Decision | By |
|---|---|---|
| 2026-11-27 | Phase 1 conditions: additive DB changes only, dry-run first, Python 3.11, keep frontend toolchain, synthetic prices dev-only, H&M demo-only, no real payments | Owner |
| 2026-11-27 | All search v2 flags default off | Owner |
| 2026-11-28 | Replace Passlib with direct bcrypt; keep existing hashes | Owner |
| 2026-11-30 | Backend recorded as not publicly deployed | Owner |
| 2026-11-30 | Retire `POST /api/search` and `POST /api/intent`, accepting residual risk of unknown external consumers | Owner |
| 2026-11-30 | Keep earlier review documents as history; `MASTER_ROADMAP.md` becomes the single backlog | Audit (proposed) |
| 2026-11-30 | WS-B2 approved with conditions; limits revised (query 2000, no budget cap, priority unchanged) to avoid rejecting legitimate frontend input | Owner / implementation |
| 2026-11-30 | WS-B2 diff review accepted. Stylist pass-through tests added on request. Standalone scripts (`check_*`, `create_hm_embeddings`) losing the "MongoDB connected" line is accepted; no logging setup added to scripts | Owner |
| 2026-11-30 | Execution mission issued. Workstream order set by the owner: WS-B2 → WS-D → WS-E4 → WS-G → WS-B4 → WS-B3 → WS-H → WS-K → WS-I → WS-L → WS-C → WS-J → WS-M. Git checkpoints stay under the owner's explicit control for every step | Owner |
| 2026-12-08 | Autonomous execution mode issued: routine git steps (branch, commit, push, PR, CI fixes, merge when safety gates pass) no longer need per-step approval. Protected operations and open product decisions still go to the owner | Owner |
| 2026-12-08 | D-2 and D-3 approved (mock data only with `VITE_USE_MOCKS=true` and a Demo mode banner; fabricated metrics removed). Package manager: npm | Owner |
| 2026-12-08 | `bun.lock` kept (likely Lovable-maintained); `package-lock.json` is authoritative for CI | Implementation |
| 2026-11-30 | Continue Phase 1 workstream IDs (WS-B/C/D/E) for unfinished planned work; new workstreams start at WS-G | Audit (proposed) |

## 7. Open questions for the owner

1. ~~**Package manager:** npm or bun?~~ Answered 2026-12-08: **npm**.
2. ~~**Mock fallback:** approve D-2?~~ Answered 2026-12-08: D-2 and D-3 approved.
3. ~~**Input limits:** approve the B2-1 limits?~~ Answered 2026-11-30: approved with conditions (see §3 and §6).
4. **Search v2 default (H-4):** ready to review promoting v2 + flags to default?

## 8. Risks

| Risk | Likelihood | Mitigation |
|---|---|---|
| Lovable sync conflicts on frontend files | Medium | Small, single-purpose PRs; keep `main` working (AGENTS.md) |
| Framework upgrade (B4-1) breaks behaviour | Medium | Do it after CI exists; full suite plus token-compatibility test |
| Unique email index fails on existing duplicates | Low–Med | Read-only duplicate report first; never merge or delete accounts |
| Tightened validation rejects a real client | Low | Generous limits; check frontend payloads before merging |
| Dependency advisories are real but unconfirmed | Medium | Run `pip-audit` in WS-E4/B4 before acting |
| No CI: regressions depend on manual runs | Low once WS-E4 merges | CI runs on every PR; making it a required check is the owner's branch-protection setting |
| `bun.lock` drifts from `package-lock.json` | Medium | CI uses npm only; `bun.lock` is kept because Lovable appears to maintain it (`bunfig.toml`) |

## 9. Next tasks

1. Done: see `PROJECT_COMPLETION_REPORT.md`.
2. Owner decisions still open: C-2 `--apply` (report hash `cd53893d24762ec4`), J-5 (`articles.csv` to LFS), an LLM-backed copilot (paid provider), making the CI jobs required checks in branch protection.
