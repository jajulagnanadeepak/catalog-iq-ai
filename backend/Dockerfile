# CatalogIQ AI backend (WS-J J-2). CPU-only, non-root.
#
# The FAISS artefacts (hm_products.index, hm_product_ids.pkl; ~160 MB, not in
# git) are mounted at runtime, see docker-compose.yml / DEPLOYMENT.md. Without
# them the API starts and /health/ready reports semantic search as not ready.
FROM python:3.11-slim AS base

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    HF_HOME=/models \
    APP_ENV=production \
    LOG_FORMAT=json

WORKDIR /app

COPY requirements.txt ./
RUN pip install "setuptools>=84.1" \
 && pip install "torch==2.15.0" --index-url https://download.pytorch.org/whl/cpu \
 && pip install -r requirements.txt

RUN useradd --create-home --uid 10001 app \
 && mkdir -p /models \
 && mkdir -p /app/uploads/products \
 && chown app:app /models /app/uploads /app/uploads/products
COPY --chown=app:app . .

USER app
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=120s --retries=3 \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/health/live', timeout=4).status == 200 else 1)"

# One worker: rate limits, caches and the CLIP/sentence models are per process.
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1", "--no-server-header"]
