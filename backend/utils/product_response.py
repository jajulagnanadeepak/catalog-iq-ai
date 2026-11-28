"""Shared product response shaping for routes that return raw MongoDB documents.

Used by the stylist, seasonal and budget optimizer routes, which previously
repeated these four lines.
"""


def shape_product_document(product: dict) -> dict:
    """Add the frontend fields to a raw product document, in place.

    - ``_id`` is removed and its string form stored as ``id``.
    - ``currency`` defaults to ``"USD"`` only when the key is missing.
    - ``inStock`` mirrors ``in_stock`` (``True`` when missing).
    - ``originalPrice`` mirrors ``original_price`` (``None`` when missing).

    The original snake_case fields are kept. Returns the same dict.
    """
    product["id"] = str(product.pop("_id"))
    product["currency"] = product.get("currency", "USD")
    product["inStock"] = product.get("in_stock", True)
    product["originalPrice"] = product.get("original_price")
    return product
