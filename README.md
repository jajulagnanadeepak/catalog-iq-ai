# CatalogIQ AI

## Intelligent Multi-Intent Product Discovery & Recommendation Engine

CatalogIQ AI is an AI-powered e-commerce platform that delivers personalized product discovery by understanding **user intent**, **semantic meaning**, and **shopping behavior** instead of relying only on keyword matching or purchase history.

The platform combines **semantic search**, **recommendation intelligence**, and **AI-assisted shopping** to provide relevant, explainable recommendations.

---

# Features

* 🔍 Semantic Search using Sentence Transformers and FAISS
* 🧠 Intent Detection and session-based behavior tracking
* 🎯 Personalized, currency-aware Recommendations
* 🤖 AI Shopping Copilot
* 👔 AI Stylist
* 💰 Budget Optimizer
* 🌦️ Seasonal Recommendations
* 🖼️ Visual Search (CLIP image embeddings)
* 📈 Explainable Recommendations (each recommendation carries a reason)

---

# Technology Stack

## Frontend

* React
* TypeScript
* TanStack Start and TanStack Router (file-based routing)
* TanStack Query
* Vite
* Tailwind CSS
* shadcn/ui
* Axios

## Backend

* FastAPI
* Python 3.11
* Pydantic

## Database

* MongoDB Atlas

## AI & Search

* Sentence Transformers (all-MiniLM-L6-v2)
* FAISS Vector Search
* CLIP (openai/clip-vit-base-patch32) for visual search
* Rule-based intent detection and reranking

---

# System Architecture

```text
                        User
                          │
          React Frontend (TanStack Start + Vite)
                          │  /api
                   FastAPI Backend
                          │
      ┌──────────────┬────┴─────────┬──────────────┐
      │              │              │              │
Intent Detection  Semantic Search  AI Copilot   Visual Search
 + Session Events (Sentence           │          (CLIP)
      │           Transformers + FAISS)            │
      └──────────────┴──────┬───────┴──────────────┘
                            │
       Recommendations · AI Stylist · Budget Optimizer · Seasonal
                            │
                      MongoDB Atlas
```

Semantic search and the copilot use the H&M catalogue (`catalog_products`);
product pages, recommendations, stylist, budget, seasonal and visual search use
a small demo catalogue (`products`). See [backend/README.md](backend/README.md)
for details.

---

# Conceptual Recommendation Workflow

This diagram shows the overall recommendation concept across the platform's
features. It is **not** a description of any single endpoint: not every step or
ranking factor shown is implemented in `/api/recommend`.

```text
User Action
      │
      ▼
Intent Detection
      │
      ▼
Session Memory Update
      │
      ▼
Sentence Transformer Embedding
      │
      ▼
FAISS Semantic Search
      │
      ▼
Candidate Product Retrieval
      │
      ▼
Recommendation Ranking
(Intent + Similarity + Popularity + Budget + Season)
      │
      ▼
Explainability Engine
      │
      ▼
Personalized Recommendations
```

## What `/api/recommend` actually does

`GET /api/recommend` ranks in-stock products from the demo `products`
collection. It does not use embeddings, FAISS or season. Its score combines:

* keyword match against the optional `query`
* the session's primary category, when a `session_id` with recorded events is given
* product rating and review count
* fit within the optional `max_price` budget (converted from `INR`, `EUR` or `GBP` when needed)

Each result includes a `reason` text and a `ranking_score`. Semantic search
(Sentence Transformers + FAISS) is a separate endpoint, `/api/semantic-search`.
See [backend/README.md](backend/README.md) for every endpoint.

---

# Project Structure

```text
catalog-iq-ai/
│
├── src/                  # Frontend (TanStack Start)
│   ├── routes/           # File-based routes (one page per file)
│   ├── components/       # UI, layout and catalog components
│   ├── lib/              # API client, services, store, utilities
│   └── hooks/
│
├── backend/              # FastAPI backend (see backend/README.md)
│   ├── api/v1/  routes/  # Route handlers
│   ├── ai/               # Copilot, intent detector, recommendation engine
│   ├── services/         # Business logic
│   ├── models/  database/  utils/
│   ├── eval/             # Search-relevance evaluation
│   ├── scripts/          # Diagnostic scripts
│   └── tests/
│
├── public/
├── articles.csv          # H&M catalogue source data
└── README.md
```

---

# Getting Started

## Backend

See [backend/README.md](backend/README.md) for setup, data import, the search
index, environment variables and the API reference. In short:

```bash
cd backend
pip install -r requirements.txt -r requirements-dev.txt
cp .env.example .env      # then edit MONGODB_URL, DATABASE_NAME, JWT_SECRET
uvicorn main:app --reload --port 8000
```

## Frontend

Install the dependencies in `package.json` with your package manager, then use
its scripts:

| Script | Command |
|---|---|
| `dev` | `vite dev` (development server) |
| `build` | `vite build` |
| `build:dev` | `vite build --mode development` |
| `preview` | `vite preview` |
| `lint` | `eslint .` |
| `format` | `prettier --write .` |

In development, Vite proxies `/api` to the backend at `http://127.0.0.1:8000`.

---

# Current Progress

* ✅ Frontend UI Completed
* ✅ Backend Foundation Created
* ✅ MongoDB Integration
* ✅ Product Catalog Prepared
* ✅ Semantic Search using Sentence Transformers
* ✅ FAISS Vector Search

---

## Project Ownership

**CatalogIQ AI** is an independently developed, real-world AI-powered product discovery and recommendation project.

**Developer:** Jajula Gnana Deepak
