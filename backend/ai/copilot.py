from services.catalog_scope import classify as classify_scope
from services.relevance import COPILOT_HELP, is_small_talk, is_weak
from ai.intent_detector import IntentDetector
from ai.recommendation_engine import RecommendationEngine
from search import semantic_search
from services.session_intent_service import session_intent_service
from services.budget_service import BudgetService


class ShoppingCopilot:
    """
    AI Shopping Copilot.

    Routes user requests to the appropriate
    discovery/recommendation capability.
    """

    def __init__(self):
        self.recommender = RecommendationEngine()
        self.intent_detector = IntentDetector()
        self.budget_service = BudgetService()

    async def chat(
        self,
        message: str,
        session_id: str | None = None
    ):

        # -----------------------------------------------------
        # 1. DETECT USER INTENT
        # -----------------------------------------------------

        intent = self.intent_detector.detect_intent(message)

        session_intent = None

        if session_id:
            session_intent = (
                await session_intent_service.get_session_intent(
                    session_id
                )
            )

        intent_name = intent.get(
            "intent",
            "semantic_search"
        )

        tool = intent.get(
            "tool",
            "semantic_search"
        )

        # -----------------------------------------------------
        # 2. BUDGET SEARCH
        # -----------------------------------------------------

       
        # -----------------------------------------------------
        # 2. BUDGET SEARCH
        # -----------------------------------------------------

        if intent_name == "budget_search":

            result = await self.budget_service.search(
                message,
                page_size=5
            )

            if not result.get("success"):
                return {
                    "response": result.get(
                        "message",
                        "I couldn't process your budget request."
                    ),
                    "intent": intent,
                    "session_intent": session_intent,
                    "tool": "budget",
                    "recommendations": []
                }

            products = result.get("items", [])

            count = len(products)
            currency = result["currency"]
            budget = result["max_price"]

            symbols = {
                "USD": "$",
                "INR": "₹",
                "EUR": "€",
                "GBP": "£",
            }

            symbol = symbols.get(currency, f"{currency} ")
            formatted_budget = f"{symbol}{budget:,.2f}"

            noun = "product" if count == 1 else "products"

            response = (
                f"I found {count} {noun} within your budget "
                f"of {formatted_budget}."
            )

            return {
                "response": response,
                "intent": intent,
                "session_intent": session_intent,
                "tool": "budget",
                "budget": {
                    "currency": currency,
                    "max_price": budget
                },
                "recommendations": products
            }


        # -----------------------------------------------------
        # 3. RECOMMENDATION REQUEST
        # -----------------------------------------------------

        if intent_name == "recommendation":

            recommendations = await self.recommender.recommend(
                message,
                limit=5
            )

            response = (
                f"I found {len(recommendations)} "
                f"personalized recommendations for you."
            )

            return {
                "response": response,
                "intent": intent,
                "session_intent": session_intent,
                "tool": "recommendation",
                "recommendations": recommendations
            }

        # -----------------------------------------------------
        # 4. SEMANTIC / OCCASION SEARCH
        # -----------------------------------------------------

        # Small talk and out-of-catalogue requests get an honest answer
        # instead of the nearest (irrelevant) products.
        if is_small_talk(message):
            return {
                "response": COPILOT_HELP,
                "intent": intent,
                "session_intent": session_intent,
                "tool": "none",
                "recommendations": [],
            }
        scope = classify_scope(message)
        if scope.out_of_catalog:
            return {
                "response": (
                    "That isn't something this store sells. I can help with clothing, "
                    "footwear, bags and accessories."
                ),
                "intent": intent,
                "session_intent": session_intent,
                "tool": "none",
                "out_of_catalog": True,
                "recommendations": [],
            }

        candidates = await semantic_search(
            message,
            top_k=100
        )

        # WS-H H-3: same reranker as /semantic-search (v1 or v2 by config).
        from routes.semantic_search import active_reranker

        products = active_reranker().rerank(
            query=message,
            results=candidates,
            limit=5,
            max_category_ratio=0.35,
            session_intent=session_intent
        )

        # -----------------------------------------------------
        # 5. RESPONSE
        # -----------------------------------------------------

        weak = is_weak(products)

        if weak:

            response = (
                "I couldn't find a strong match. These are the closest products, "
                "but they may not be what you want. Try adding a product type, "
                "colour or occasion."
            )

        elif intent_name == "occasion_search":

            response = (
                f"I found {len(products)} products "
                f"that match your occasion and style."
            )

        else:

            response = (
                f"I found {len(products)} products "
                f"that best match your request."
            )

        return {
            "response": response,
            "intent": intent,
            "session_intent": session_intent,
            "tool": tool,
            "low_confidence": weak,
            "recommendations": products
        }