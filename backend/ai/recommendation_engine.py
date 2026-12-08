from search import semantic_search


class RecommendationEngine:
    """
    Semantic product recommendations using available catalog data.
    Avoids generating fake prices, ratings, reviews, or images.
    """

    async def recommend(self, query: str, limit: int = 10):
        products = await semantic_search(query)
        return self.from_results(products, limit)

    def from_results(self, products, limit: int = 10):
        """Annotate already-retrieved (and possibly reranked) results:
        de-duplicate by name and add a "reason" (WS-H H-2)."""
        recommendations = []
        seen_names = set()

        for item in products:
            if not isinstance(item, dict):
                continue

            # search.semantic_search() returns wrappers
            # {"rank", "article_id", "distance", "product": {...}}; flat
            # product dicts are still accepted. Copy to avoid modifying
            # the original search result.
            nested = item.get("product")
            product = dict(nested if isinstance(nested, dict) else item)

            name = str(product.get("name") or "").strip()

            if not name:
                continue

            # Remove duplicate names, ignoring case.
            name_key = name.casefold()

            if name_key in seen_names:
                continue

            seen_names.add(name_key)

            # Preserve actual catalog data.
            # Do not invent missing prices, ratings, reviews, or images.
            category = product.get("category")

            if category:
                product["reason"] = (
                    f"Recommended because it matches your search "
                    f"in the {category} category."
                )
            else:
                product["reason"] = (
                    "Recommended based on semantic similarity to your search."
                )

            recommendations.append(product)

            if len(recommendations) >= max(1, limit):
                break

        return recommendations
