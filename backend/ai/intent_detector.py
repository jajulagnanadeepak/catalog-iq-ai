import re


def _any_term(query: str, patterns: list[str]) -> bool:
    """True if any pattern matches as whole words (WS-H H-1, F-05).

    Substring matching misread "white trainers" (rain), "knitwear" (wear)
    and "bestseller dress" (best). Patterns are regexes wrapped in \\b.
    """
    return any(re.search(rf"\b(?:{p})\b", query) for p in patterns)


class IntentDetector:

    def detect_intent(self, query: str) -> dict:

        query = query.lower().strip()

        # -----------------------------------------------------
        # BUDGET
        # -----------------------------------------------------

        budget_pattern = (
            r"(?:"
            r"under|below|less than"
            r")\s*"
            r"(?:₹|\$|€|£|rs\.?|usd|eur|gbp|rupees?)?\s*"
            r"\d[\d,]*(?:\.\d+)?"
        )

        currency_pattern = (
            r"(?:₹|\$|€|£|rs\.?|usd|eur|gbp|rupees?)\s*"
            r"\d[\d,]*(?:\.\d+)?"
        )

        if (
            re.search(budget_pattern, query)
            or re.search(currency_pattern, query)
        ):
            return {
                "intent": "budget_search",
                "confidence": 0.95,
                "tool": "budget"
            }

        # -----------------------------------------------------
        # VISUAL SEARCH
        # -----------------------------------------------------

        if _any_term(query, [
            r"similar to this",
            r"similar products?",
            r"similar items?",
            r"like this",
            r"looks? like this",
        ]):
            return {
                "intent": "visual_search",
                "confidence": 0.94,
                "tool": "visual_search"
            }

        # -----------------------------------------------------
        # RECOMMENDATION
        # -----------------------------------------------------

        if _any_term(query, [
            r"recommend(?:s|ed|ation|ations)?",
            r"suggest(?:s|ed|ion|ions)?",
            r"best",
            r"most popular|popular",
        ]):
            return {
                "intent": "recommendation",
                "confidence": 0.92,
                "tool": "recommendation"
            }

        # -----------------------------------------------------
        # OCCASION
        # -----------------------------------------------------

        if _any_term(query, [
            r"office", r"formal", r"business", r"professional",
            r"casual", r"party", r"wedding", r"gym",
        ]):
            return {
                "intent": "occasion_search",
                "confidence": 0.90,
                "tool": "semantic_search"
            }

        # -----------------------------------------------------
        # SEASONAL
        # -----------------------------------------------------

        if _any_term(query, [
            r"summer", r"winter", r"rain(?:y|coat)?", r"monsoon",
        ]):
            return {
                "intent": "seasonal_search",
                "confidence": 0.90,
                "tool": "seasonal"
            }

        # -----------------------------------------------------
        # STYLING
        # -----------------------------------------------------

        if _any_term(query, [
            r"wear", r"outfits?", r"styl(?:e|ed|es|ing)", r"match(?:es|ing)?",
            r"pair (?:it|this|them|with)", r"pairing", r"goes with",
        ]):
            return {
                "intent": "styling",
                "confidence": 0.93,
                "tool": "stylist"
            }

        # -----------------------------------------------------
        # DEFAULT
        # -----------------------------------------------------

        return {
            "intent": "semantic_search",
            "confidence": 0.80,
            "tool": "semantic_search"
        }