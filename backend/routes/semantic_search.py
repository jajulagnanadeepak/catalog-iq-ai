from services.relevance import is_weak
from fastapi import APIRouter, Depends

from core.rate_limit import SEARCH_PER_IP, per_ip
from pydantic import BaseModel, Field

from config import settings
from search import semantic_search
from ai.intent_detector import IntentDetector
from ai.recommendation_engine import RecommendationEngine
from services.catalog_scope import classify as classify_scope
from services.semantic_reranker import SemanticReranker
from services.semantic_reranker_v2 import KIDS_PENALTY, SemanticRerankerV2
from services.session_intent_service import (
    session_intent_service,
)


router = APIRouter(tags=["Semantic Search"])

intent_detector = IntentDetector()
recommendation_engine = RecommendationEngine()
reranker = SemanticReranker()
reranker_v2 = SemanticRerankerV2()
reranker_v2_kids = SemanticRerankerV2(kids_penalty=KIDS_PENALTY)
reranker_v2_attr = SemanticRerankerV2(attribute_boost=True)
reranker_v2_kids_attr = SemanticRerankerV2(kids_penalty=KIDS_PENALTY, attribute_boost=True)

# (SEARCH_V2_KIDS_DOWNRANK, SEARCH_V2_ATTRIBUTE_BOOST) -> v2 instance
_V2_RERANKERS = {
    (False, False): reranker_v2,
    (True, False): reranker_v2_kids,
    (False, True): reranker_v2_attr,
    (True, True): reranker_v2_kids_attr,
}


def active_reranker():
    """v1 unless SEARCH_RERANK_VERSION=v2 (Phase 1, S1 + S2).

    With v2, SEARCH_V2_KIDS_DOWNRANK=true also enables S4 and
    SEARCH_V2_ATTRIBUTE_BOOST=true enables S3-lite, independently.
    """
    if settings.search_rerank_version == "v2":
        return _V2_RERANKERS[
            (bool(settings.search_v2_kids_downrank), bool(settings.search_v2_attribute_boost))
        ]
    return reranker


# WS-B2 input bounds. MAX_QUERY_LENGTH matches the copilot's message limit,
# which passes the same text to semantic search; MAX_SESSION_ID_LENGTH matches
# POST /api/intent/event and the copilot.
MAX_QUERY_LENGTH = 2000
MAX_SESSION_ID_LENGTH = 128


class SearchRequest(BaseModel):
    query: str = Field(min_length=1, max_length=MAX_QUERY_LENGTH)
    top_k: int = Field(default=10, ge=1, le=50)
    session_id: str | None = Field(default=None, max_length=MAX_SESSION_ID_LENGTH)


@router.post("/semantic-search", dependencies=[Depends(per_ip(SEARCH_PER_IP))])
async def search_products(request: SearchRequest):

    # --------------------------------------------------
    # 1. Detect user query intent
    # --------------------------------------------------

    intent = intent_detector.detect_intent(
        request.query
    )

    # --------------------------------------------------
    # 2. Get persistent session intent
    # --------------------------------------------------

    session_intent = None

    if request.session_id:
        session_intent = (
            await session_intent_service.get_session_intent(
                request.session_id
            )
        )

    # --------------------------------------------------
    # 2b. Out-of-catalogue queries (v2 + S5 flag only).
    #     Decided before retrieval; confirmed OOC skips FAISS.
    # --------------------------------------------------

    if (
        settings.search_rerank_version == "v2"
        and settings.search_v2_out_of_catalog
    ):
        scope = classify_scope(request.query)
        if scope.out_of_catalog:
            return {
                "success": True,
                "intent": intent,
                "session_intent": session_intent,
                "retrieved_candidates": 0,
                "count": 0,
                "products": [],
                "rerank_version": active_reranker().version,
                "low_confidence": False,
                "out_of_catalog": True,
                "ooc_reason": scope.reason,
            }

    # --------------------------------------------------
    # 3. Recommendation intent
    # --------------------------------------------------

    # --------------------------------------------------
    # 4. Retrieve candidate pool from FAISS
    # --------------------------------------------------

    candidates = await semantic_search(
        request.query,
        top_k=100,
    )

    # --------------------------------------------------
    # 4b. Recommendation intent (WS-H H-2): same retrieval and reranking
    #     (session-aware), then de-duplicated with reasons; honours top_k.
    # --------------------------------------------------

    if intent["intent"] == "recommendation":
        selected_reranker = active_reranker()
        reranked = selected_reranker.rerank(
            query=request.query,
            results=candidates,
            limit=min(request.top_k * 2, 100),
            max_category_ratio=0.35,
            session_intent=session_intent,
        )
        products = recommendation_engine.from_results(reranked, request.top_k)
        response = {
            "success": True,
            "intent": intent,
            "session_intent": session_intent,
            "retrieved_candidates": len(candidates),
            "count": len(products),
            "products": products,
        }
        if selected_reranker is not reranker:
            response["rerank_version"] = selected_reranker.version
        return response

    # --------------------------------------------------
    # 5. Personalized lightweight reranking
    # --------------------------------------------------

    selected_reranker = active_reranker()

    products = selected_reranker.rerank(
        query=request.query,
        results=candidates,
        limit=request.top_k,
        max_category_ratio=0.35,
        session_intent=session_intent,
    )

    # --------------------------------------------------
    # 6. Return final results
    # --------------------------------------------------

    response = {
        "success": True,
        "intent": intent,
        "session_intent": session_intent,
        "retrieved_candidates": len(candidates),
        "count": len(products),
        "products": products,
        # Weak matches are flagged, not hidden (see services/relevance.py).
        "low_confidence": is_weak(products),
    }

    # Additive, v2 only: lets clients and the eval confirm the version.
    if selected_reranker is not reranker:
        response["rerank_version"] = selected_reranker.version

    return response