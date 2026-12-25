"""
Production Shopify Connector (Admin GraphQL 2026-01, Bulk Query, Cursor Pagination,
Multi-Variant Import, OAuth 2.0, Webhook Registration, and Safe Public Fallback).
"""
import asyncio
import hashlib
import hmac
import json
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import urlencode, urljoin
import httpx

from app.lib.money import to_poisha
from app.lib.security import is_safe_outbound_url, normalize_myshopify_domain

SHOPIFY_API_VERSION = "2026-01"

_BULK_PRODUCTS_QUERY = """
{
  products {
    edges {
      node {
        id
        legacyResourceId
        title
        status
        featuredMedia {
          preview {
            image {
              url
            }
          }
        }
        variants {
          edges {
            node {
              id
              legacyResourceId
              title
              sku
              price
              inventoryQuantity
              image {
                url
              }
              inventoryItem {
                unitCost {
                  amount
                  currencyCode
                }
              }
            }
          }
        }
      }
    }
  }
}
"""

_PAGINATED_PRODUCTS_QUERY = """
query PullProductsPage($first: Int!, $after: String) {
  shop {
    currencyCode
    myshopifyDomain
    primaryDomain {
      url
    }
  }
  products(first: $first, after: $after) {
    pageInfo {
      hasNextPage
      endCursor
    }
    edges {
      node {
        id
        legacyResourceId
        title
        status
        featuredMedia {
          preview {
            image {
              url
            }
          }
        }
        variants(first: 100) {
          pageInfo {
            hasNextPage
            endCursor
          }
          edges {
            node {
              id
              legacyResourceId
              title
              sku
              price
              inventoryQuantity
              image {
                url
              }
              inventoryItem {
                unitCost {
                  amount
                  currencyCode
                }
              }
            }
          }
        }
      }
    }
  }
}
"""

_VARIANTS_PAGE_QUERY = """
query PullProductVariants($productId: ID!, $after: String) {
  product(id: $productId) {
    variants(first: 100, after: $after) {
      pageInfo {
        hasNextPage
        endCursor
      }
      edges {
        node {
          id
          legacyResourceId
          title
          sku
          price
          inventoryQuantity
          image {
            url
          }
          inventoryItem {
            unitCost {
              amount
              currencyCode
            }
          }
        }
      }
    }
  }
}
"""


def _extract_legacy_id(gid_or_id: Any) -> str:
    s = str(gid_or_id or "").strip()
    if "/" in s:
        return s.rsplit("/", 1)[-1]
    return s


def build_variant_items_from_rest_product(
    product: Dict[str, Any],
    import_images: bool = True,
    public_storefront: bool = False,
) -> List[Dict[str, Any]]:
    """
    Expands every variant of a REST / Storefront / webhook Shopify product payload
    into normalized Gross Management catalog items.
    """
    prod_id = _extract_legacy_id(product.get("id"))
    prod_title = str(product.get("title") or "Shopify Product").strip()
    prod_status = str(product.get("status") or "active").lower()
    is_active = prod_status == "active"

    img_obj = product.get("image") or {}
    images = product.get("images") or []
    prod_img = None
    if import_images:
        if isinstance(img_obj, dict) and img_obj.get("src"):
            prod_img = img_obj["src"]
        elif images and isinstance(images, list):
            first_img = images[0]
            prod_img = first_img.get("src") if isinstance(first_img, dict) else str(first_img)

    variants = product.get("variants") or [{}]
    if not isinstance(variants, list) or len(variants) == 0:
        variants = [{}]

    multi_variant = len(variants) > 1 or (
        len(variants) == 1
        and str(variants[0].get("title") or "").strip().lower() not in ("", "default title")
    )

    items: List[Dict[str, Any]] = []
    for idx, v in enumerate(variants):
        v_id = _extract_legacy_id(v.get("id") or f"v{idx + 1}")
        v_title = str(v.get("title") or "").strip()
        full_name = f"{prod_title} — {v_title}" if (multi_variant and v_title) else prod_title
        sku = (v.get("sku") or "").strip() or (f"SH-{prod_id}-{v_id}" if prod_id else f"SH-{v_id}")
        raw_price = v.get("price") if v.get("price") is not None else "0"
        selling_poisha = to_poisha(str(raw_price))

        v_img = prod_img
        if import_images and v.get("image_id") and isinstance(images, list):
            for im in images:
                if isinstance(im, dict) and str(im.get("id")) == str(v.get("image_id")) and im.get("src"):
                    v_img = im["src"]
                    break

        stock_qty = None if public_storefront else int(v.get("inventory_quantity") or 0)
        ext_id = f"shopify_{prod_id}:{v_id}" if prod_id else f"shopify_{v_id}"
        items.append({
            "name": full_name,
            "sku": sku,
            "selling_price": selling_poisha,
            "stock_qty": stock_qty,
            "active": True if public_storefront else is_active,
            "external_id": ext_id,
            "shopify_product_id": prod_id,
            "source": "shopify",
            "image_url": v_img,
        })
    return items


def _variant_node_to_item(
    prod_id: str,
    prod_title: str,
    prod_active: bool,
    prod_img: Optional[str],
    v_node: Dict[str, Any],
    multi_variant: bool,
    import_images: bool,
    expected_currency: str = "BDT",
) -> Dict[str, Any]:
    v_id = _extract_legacy_id(v_node.get("legacyResourceId") or v_node.get("id"))
    v_title = str(v_node.get("title") or "").strip()
    full_name = (
        f"{prod_title} — {v_title}"
        if (multi_variant and v_title and v_title.lower() != "default title")
        else prod_title
    )
    sku = (v_node.get("sku") or "").strip() or f"SH-{prod_id}-{v_id}"
    selling_poisha = to_poisha(str(v_node.get("price") if v_node.get("price") is not None else "0"))
    stock = v_node.get("inventoryQuantity")
    stock_qty = int(stock) if stock is not None else 0

    purchase_poisha = None
    unit_cost = (v_node.get("inventoryItem") or {}).get("unitCost") if isinstance(v_node.get("inventoryItem"), dict) else None
    if isinstance(unit_cost, dict) and unit_cost.get("amount") is not None:
        uc_curr = str(unit_cost.get("currencyCode") or expected_currency).upper()
        if uc_curr == expected_currency:
            purchase_poisha = to_poisha(str(unit_cost["amount"]))

    v_img = prod_img
    if import_images:
        node_img = (v_node.get("image") or {}).get("url") if isinstance(v_node.get("image"), dict) else None
        if node_img:
            v_img = node_img

    return {
        "name": full_name,
        "sku": sku,
        "selling_price": selling_poisha,
        "purchase_price": purchase_poisha,
        "stock_qty": stock_qty,
        "active": prod_active,
        "external_id": f"shopify_{prod_id}:{v_id}",
        "shopify_product_id": prod_id,
        "source": "shopify",
        "image_url": v_img,
    }


def parse_bulk_jsonl(jsonl_text: str, import_images: bool = True, expected_currency: str = "BDT") -> List[Dict[str, Any]]:
    """Reconstructs Product -> ProductVariant rows from Shopify GraphQL Bulk Operation JSONL."""
    products_by_gid: Dict[str, Dict[str, Any]] = {}
    variants_by_parent: Dict[str, List[Dict[str, Any]]] = {}

    for line in jsonl_text.splitlines():
        line = line.strip()
        if not line:
            continue
        obj = json.loads(line)
        gid = str(obj.get("id") or "")
        parent_gid = obj.get("__parentId")
        if not parent_gid and "/Product/" in gid:
            products_by_gid[gid] = obj
            variants_by_parent.setdefault(gid, [])
        elif parent_gid and ("/ProductVariant/" in gid or "sku" in obj or "price" in obj):
            variants_by_parent.setdefault(parent_gid, []).append(obj)

    items: List[Dict[str, Any]] = []
    for p_gid, p_obj in products_by_gid.items():
        prod_id = _extract_legacy_id(p_obj.get("legacyResourceId") or p_gid)
        prod_title = str(p_obj.get("title") or "Shopify Product").strip()
        prod_active = str(p_obj.get("status") or "ACTIVE").upper() == "ACTIVE"
        feat_media = p_obj.get("featuredMedia") or {}
        prod_img = (
            ((feat_media.get("preview") or {}).get("image") or {}).get("url")
            if (import_images and isinstance(feat_media, dict))
            else None
        )
        v_list = variants_by_parent.get(p_gid) or []
        multi_variant = len(v_list) > 1 or (
            len(v_list) == 1 and str(v_list[0].get("title") or "").strip().lower() not in ("", "default title")
        )
        for v_node in v_list:
            items.append(
                _variant_node_to_item(
                    prod_id, prod_title, prod_active, prod_img, v_node, multi_variant, import_images, expected_currency
                )
            )
    return items


async def _graphql_post(client: httpx.AsyncClient, endpoint: str, token: str, query: str, variables: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    res = await client.post(
        endpoint,
        json={"query": query, "variables": variables or {}},
        headers={
            "X-Shopify-Access-Token": token,
            "Content-Type": "application/json",
            "Accept": "application/json",
        },
    )
    if res.status_code in (401, 403):
        raise PermissionError(f"Shopify Admin API authentication failed (HTTP {res.status_code}). Reconnect Shopify via OAuth.")
    if not res.is_success:
        raise RuntimeError(f"Shopify Admin API returned HTTP {res.status_code}")
    payload = res.json()
    if payload.get("errors"):
        raise RuntimeError(f"Shopify GraphQL error: {payload['errors'][0].get('message', payload['errors'])}")
    return payload.get("data") or {}


async def _try_bulk_operation(client: httpx.AsyncClient, endpoint: str, token: str, import_images: bool) -> Optional[List[Dict[str, Any]]]:
    """Attempts Shopify GraphQL bulkOperationRunQuery for full catalog import; returns None if unavailable/busy."""
    mutation = f"""
    mutation {{
      bulkOperationRunQuery(
        query: \"\"\"{_BULK_PRODUCTS_QUERY}\"\"\"
      ) {{
        bulkOperation {{ id status }}
        userErrors {{ field message }}
      }}
    }}
    """
    data = await _graphql_post(client, endpoint, token, mutation)
    run_res = data.get("bulkOperationRunQuery")
    if not isinstance(run_res, dict) or run_res.get("userErrors"):
        return None
    op = run_res.get("bulkOperation") or {}
    op_id = op.get("id")
    if not op_id:
        return None

    poll_query = """
    query PollBulkOp($id: ID!) {
      node(id: $id) {
        ... on BulkOperation {
          id
          status
          errorCode
          url
        }
      }
    }
    """
    for _ in range(10):
        poll_data = await _graphql_post(client, endpoint, token, poll_query, {"id": op_id})
        node = poll_data.get("node") or {}
        status = str(node.get("status") or "").upper()
        if status == "COMPLETED":
            jsonl_url = node.get("url")
            if not jsonl_url:
                return []
            if not is_safe_outbound_url(jsonl_url):
                raise RuntimeError("Blocked unsafe bulk export URL from Shopify")
            dl_res = await client.get(jsonl_url)
            if not dl_res.is_success:
                raise RuntimeError(f"Failed downloading Shopify bulk JSONL (HTTP {dl_res.status_code})")
            return parse_bulk_jsonl(dl_res.text, import_images=import_images)
        if status in ("FAILED", "CANCELED", "EXPIRED"):
            return None
        await asyncio.sleep(0.5)
    return None


async def pull_shopify_admin_graphql(
    client: httpx.AsyncClient,
    myshopify_domain: str,
    access_token: str,
    import_images: bool = True,
    use_bulk: bool = True,
    expected_currency: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Full Shopify Admin catalog pull using API version 2026-01 GraphQL.
    - Reads and validates store currency.
    - Uses Bulk Operation when completed promptly, or cursor pagination across ALL products & variants.
    """
    from app.lib.money import is_supported_currency
    endpoint = f"https://{myshopify_domain}/admin/api/{SHOPIFY_API_VERSION}/graphql.json"
    if not is_safe_outbound_url(endpoint):
        raise ValueError(f"Blocked unsafe Shopify Admin URL: {endpoint}")

    # Check currency and primary domain via first page query (or shop check)
    first_data = await _graphql_post(client, endpoint, access_token, _PAGINATED_PRODUCTS_QUERY, {"first": 100, "after": None})
    shop_info = first_data.get("shop") or {}
    currency = str(shop_info.get("currencyCode") or "USD").upper()
    if expected_currency and currency != expected_currency.upper():
        raise ValueError(
            f"Shopify store currency is {currency}, expected {expected_currency.upper()}."
        )
    if not is_supported_currency(currency):
        raise ValueError(f"Unsupported Shopify store currency: {currency}")

    verified_myshopify = normalize_myshopify_domain(shop_info.get("myshopifyDomain")) or myshopify_domain
    primary_url = ((shop_info.get("primaryDomain") or {}).get("url") or "").rstrip("/")

    # If the store has more pages, try Bulk Query first for large catalogs
    prod_conn = first_data.get("products") or {}
    has_more_pages = bool((prod_conn.get("pageInfo") or {}).get("hasNextPage"))
    if use_bulk and has_more_pages:
        bulk_items = await _try_bulk_operation(client, endpoint, access_token, import_images)
        if bulk_items is not None:
            return {
                "items": bulk_items,
                "myshopify_domain": verified_myshopify,
                "primary_url": primary_url,
                "currency": currency,
                "sync_mode": "admin_graphql_bulk",
            }

    # Cursor-paginated GraphQL crawl over all products & variants
    all_items: List[Dict[str, Any]] = []
    page_data = first_data
    while True:
        products_block = page_data.get("products") or {}
        edges = products_block.get("edges") or []
        for edge in edges:
            p_node = edge.get("node") or {}
            prod_id = _extract_legacy_id(p_node.get("legacyResourceId") or p_node.get("id"))
            prod_title = str(p_node.get("title") or "Shopify Product").strip()
            prod_active = str(p_node.get("status") or "ACTIVE").upper() == "ACTIVE"
            feat_media = p_node.get("featuredMedia") or {}
            prod_img = (
                ((feat_media.get("preview") or {}).get("image") or {}).get("url")
                if (import_images and isinstance(feat_media, dict))
                else None
            )

            var_conn = p_node.get("variants") or {}
            var_edges = list(var_conn.get("edges") or [])
            var_page_info = var_conn.get("pageInfo") or {}
            while var_page_info.get("hasNextPage") and var_page_info.get("endCursor"):
                v_resp = await _graphql_post(
                    client,
                    endpoint,
                    access_token,
                    _VARIANTS_PAGE_QUERY,
                    {"productId": p_node["id"], "after": var_page_info["endCursor"]},
                )
                extra_conn = ((v_resp.get("product") or {}).get("variants") or {})
                var_edges.extend(extra_conn.get("edges") or [])
                var_page_info = extra_conn.get("pageInfo") or {}

            multi_variant = len(var_edges) > 1 or (
                len(var_edges) == 1
                and str((var_edges[0].get("node") or {}).get("title") or "").strip().lower() not in ("", "default title")
            )
            for v_edge in var_edges:
                v_node = v_edge.get("node") or {}
                all_items.append(
                    _variant_node_to_item(
                        prod_id, prod_title, prod_active, prod_img, v_node, multi_variant, import_images, currency
                    )
                )

        page_info = products_block.get("pageInfo") or {}
        if not page_info.get("hasNextPage") or not page_info.get("endCursor"):
            break
        page_data = await _graphql_post(
            client,
            endpoint,
            access_token,
            _PAGINATED_PRODUCTS_QUERY,
            {"first": 100, "after": page_info["endCursor"]},
        )

    return {
        "items": all_items,
        "myshopify_domain": verified_myshopify,
        "primary_url": primary_url,
        "currency": currency,
        "sync_mode": "admin_graphql",
    }


async def _get_safe_following_redirects(client: httpx.AsyncClient, start_url: str, max_hops: int = 3) -> httpx.Response:
    """Fetches URL following HTTP 301/302/307/308 redirects only when each hop passes SSRF validation."""
    current_url = start_url
    for _ in range(max_hops + 1):
        if not is_safe_outbound_url(current_url):
            raise RuntimeError(f"Blocked unsafe redirect target: {current_url}")
        res = await client.get(current_url)
        if res.status_code in (301, 302, 303, 307, 308) and res.headers.get("location"):
            next_url = urljoin(current_url, res.headers["location"])
            if "/password" in next_url.lower():
                raise ValueError("Shopify storefront is password-protected. Connect Shopify via OAuth to import catalog & stock.")
            current_url = next_url
            continue
        return res
    raise RuntimeError("Too many redirects while contacting Shopify storefront")


async def pull_shopify_public_storefront(
    client: httpx.AsyncClient,
    store_url: str,
    import_images: bool = True,
) -> Dict[str, Any]:
    """
    Public `/products.json` storefront fallback (no Admin token):
    - Follows safe redirects (myshopify.com -> custom primary domain)
    - Paginates `?limit=250&page={p}` through all pages
    - Imports ALL variants using Decimal `to_poisha`
    - Leaves stock_qty = None because public `/products.json` contains no inventory numbers.
    """
    items: List[Dict[str, Any]] = []
    base = store_url.rstrip("/")
    for page in range(1, 41):
        res = await _get_safe_following_redirects(client, f"{base}/products.json?limit=250&page={page}")
        if "/password" in str(res.url).lower() or res.status_code in (401, 403):
            raise ValueError("Shopify storefront is password-protected. Connect Shopify via OAuth to import catalog & stock.")
        if not res.is_success:
            raise RuntimeError(f"Shopify storefront returned HTTP {res.status_code}")
        ct = (res.headers.get("content-type") or "").lower()
        if "json" not in ct:
            raise ValueError("Storefront did not return JSON (store may be password-protected or not a Shopify storefront).")
        data = res.json()
        products = data.get("products") or []
        if not products:
            break
        for p in products:
            items.extend(build_variant_items_from_rest_product(p, import_images=import_images, public_storefront=True))
        if len(products) < 250:
            break

    return {
        "items": items,
        "sync_mode": "public_storefront",
        "data_quality": "public_no_stock",
    }


def build_oauth_authorize_url(
    myshopify_domain: str,
    client_id: str,
    redirect_uri: str,
    state: str,
    scopes: str = "read_products,read_orders,read_inventory",
) -> str:
    params = urlencode({
        "client_id": client_id,
        "scope": scopes,
        "redirect_uri": redirect_uri,
        "state": state,
    })
    return f"https://{myshopify_domain}/admin/oauth/authorize?{params}"


def verify_shopify_oauth_hmac(query_params: Dict[str, str], client_secret: str) -> bool:
    """Validates Shopify OAuth callback `hmac` parameter per Shopify's OAuth signing specification."""
    provided_hmac = query_params.get("hmac")
    if not provided_hmac or not client_secret:
        return False
    filtered = {k: v for k, v in query_params.items() if k not in ("hmac", "signature")}
    message = "&".join(f"{k}={filtered[k]}" for k in sorted(filtered.keys()))
    computed = hmac.new(client_secret.encode("utf-8"), message.encode("utf-8"), hashlib.sha256).hexdigest()
    return hmac.compare_digest(computed, provided_hmac)


async def register_shopify_webhooks(
    myshopify_domain: str,
    access_token: str,
    callback_url: str,
) -> List[str]:
    """Best-effort registration of Shopify order & product lifecycle webhooks on API 2026-01."""
    if not is_safe_outbound_url(f"https://{myshopify_domain}/admin/api/{SHOPIFY_API_VERSION}/graphql.json"):
        return []
    endpoint = f"https://{myshopify_domain}/admin/api/{SHOPIFY_API_VERSION}/graphql.json"
    topics = ["ORDERS_CREATE", "ORDERS_UPDATED", "PRODUCTS_CREATE", "PRODUCTS_UPDATE", "PRODUCTS_DELETE"]
    mutation = """
    mutation RegisterWebhook($topic: WebhookSubscriptionTopic!, $callbackUrl: URL!) {
      webhookSubscriptionCreate(
        topic: $topic
        webhookSubscription: { callbackUrl: $callbackUrl, format: JSON }
      ) {
        webhookSubscription { id topic }
        userErrors { field message }
      }
    }
    """
    registered: List[str] = []
    async with httpx.AsyncClient(timeout=8.0, verify=True, follow_redirects=False) as client:
        for t in topics:
            try:
                res = await _graphql_post(client, endpoint, access_token, mutation, {"topic": t, "callbackUrl": callback_url})
                sub = (res.get("webhookSubscriptionCreate") or {}).get("webhookSubscription")
                if sub:
                    registered.append(t)
            except Exception:
                pass
    return registered


_PAGINATED_ORDERS_QUERY = """
query PullOrdersPage($first: Int!, $after: String) {
  shop {
    currencyCode
    myshopifyDomain
  }
  orders(first: $first, after: $after, sortKey: CREATED_AT, reverse: true) {
    pageInfo {
      hasNextPage
      endCursor
    }
    edges {
      node {
        id
        legacyResourceId
        name
        createdAt
        cancelledAt
        displayFulfillmentStatus
        displayFinancialStatus
        phone
        subtotalPriceSet {
          shopMoney {
            amount
            currencyCode
          }
        }
        totalDiscountsSet {
          shopMoney {
            amount
          }
        }
        totalShippingPriceSet {
          shopMoney {
            amount
          }
        }
        totalPriceSet {
          shopMoney {
            amount
            currencyCode
          }
        }
        shippingAddress {
          name
          phone
          address1
          address2
          city
          province
          zip
        }
        lineItems(first: 100) {
          edges {
            node {
              title
              variantTitle
              quantity
              sku
              product {
                legacyResourceId
              }
              variant {
                legacyResourceId
                sku
              }
              originalUnitPriceSet {
                shopMoney {
                  amount
                  currencyCode
                }
              }
            }
          }
        }
      }
    }
  }
}
"""


def _map_shopify_order_status(node: Dict[str, Any]) -> str:
    if node.get("cancelledAt"):
        return "cancelled"
    fin = str(node.get("displayFinancialStatus") or "").upper()
    if fin in ("REFUNDED", "VOIDED"):
        return "returned"
    ful = str(node.get("displayFulfillmentStatus") or "").upper()
    if ful == "FULFILLED":
        return "delivered"
    if ful in ("PARTIALLY_FULFILLED", "IN_PROGRESS", "ON_HOLD", "OPEN"):
        return "in_transit"
    return "placed"


def _shopify_money_poisha(money_set: Optional[Dict[str, Any]]) -> int:
    shop_money = (money_set or {}).get("shopMoney") or {}
    amt = shop_money.get("amount")
    if amt is None:
        return 0
    return to_poisha(str(amt))


async def pull_shopify_orders_admin_graphql(
    client: httpx.AsyncClient,
    myshopify_domain: str,
    access_token: str,
    max_pages: int = 20,
) -> Dict[str, Any]:
    """
    Pulls Shopify orders via Admin GraphQL 2026-01 (`read_orders` scope, no `read_customers` PII needed).
    Gracefully returns an empty list if GraphQL response does not include `orders` (e.g. product-only mock).
    """
    endpoint = f"https://{myshopify_domain}/admin/api/{SHOPIFY_API_VERSION}/graphql.json"
    if not is_safe_outbound_url(endpoint):
        raise ValueError(f"Blocked unsafe Shopify Admin URL: {endpoint}")

    parsed_orders: List[Dict[str, Any]] = []
    after: Optional[str] = None

    for _ in range(max_pages):
        try:
            data = await _graphql_post(
                client,
                endpoint,
                access_token,
                _PAGINATED_ORDERS_QUERY,
                {"first": 100, "after": after},
            )
        except RuntimeError as err:
            msg = str(err)
            if "ACCESS_DENIED" in msg or "read_orders" in msg:
                return {"orders": [], "notice": "Shopify app lacks read_orders permission."}
            raise

        orders_conn = data.get("orders")
        if not isinstance(orders_conn, dict):
            break

        shop_curr = str(((data.get("shop") or {}).get("currencyCode")) or "USD").upper()
        from app.lib.money import is_supported_currency
        if not is_supported_currency(shop_curr):
            raise ValueError(f"Unsupported Shopify store currency: {shop_curr}")

        for edge in orders_conn.get("edges") or []:
            node = edge.get("node") or {}
            legacy_id = _extract_legacy_id(node.get("legacyResourceId") or node.get("id"))
            ext_id = str(node.get("name") or "").strip() or (f"SH-{legacy_id}" if legacy_id else "")
            if not ext_id:
                continue

            created_raw = str(node.get("createdAt") or "")
            order_date = created_raw[:10] if len(created_raw) >= 10 else None
            shipping = node.get("shippingAddress") or {}
            cust_name = str(shipping.get("name") or "").strip() or "Shopify Customer"
            cust_phone = str(shipping.get("phone") or node.get("phone") or "").strip()
            addr_parts = [
                shipping.get("address1"),
                shipping.get("address2"),
                shipping.get("city"),
                shipping.get("province"),
                shipping.get("zip"),
            ]
            address = ", ".join(str(p).strip() for p in addr_parts if p and str(p).strip())

            subtotal = _shopify_money_poisha(node.get("subtotalPriceSet"))
            discount = _shopify_money_poisha(node.get("totalDiscountsSet"))
            shipping_charge = _shopify_money_poisha(node.get("totalShippingPriceSet"))
            total = _shopify_money_poisha(node.get("totalPriceSet"))
            fin_status = str(node.get("displayFinancialStatus") or "").upper()
            advance_paid = total if fin_status == "PAID" else 0
            cod_amount = max(0, total - advance_paid)
            status = _map_shopify_order_status(node)

            mapped_items: List[Dict[str, Any]] = []
            for li_edge in ((node.get("lineItems") or {}).get("edges") or []):
                li = li_edge.get("node") or {}
                p_leg = _extract_legacy_id((li.get("product") or {}).get("legacyResourceId"))
                v_leg = _extract_legacy_id((li.get("variant") or {}).get("legacyResourceId"))
                ext_prod = (
                    f"shopify_{p_leg}:{v_leg}" if (p_leg and v_leg)
                    else (f"shopify_{p_leg}" if p_leg else None)
                )
                title = str(li.get("title") or "Shopify Product").strip()
                v_title = str(li.get("variantTitle") or "").strip()
                full_name = f"{title} ({v_title})" if v_title and v_title.lower() != "default title" else title
                sku = str(li.get("sku") or (li.get("variant") or {}).get("sku") or "").strip()
                qty = max(1, int(li.get("quantity") or 1))
                unit_price = _shopify_money_poisha(li.get("originalUnitPriceSet"))
                mapped_items.append({
                    "external_product_id": ext_prod,
                    "sku": sku or (f"SH-{v_leg or p_leg}" if (v_leg or p_leg) else ""),
                    "name": full_name,
                    "qty": qty,
                    "unit_price": unit_price,
                    "line_total": qty * unit_price,
                })

            if not mapped_items:
                continue

            parsed_orders.append({
                "external_id": ext_id,
                "order_date": order_date,
                "placed_at": created_raw or None,
                "customer_name": cust_name,
                "customer_phone": cust_phone,
                "address": address,
                "subtotal": subtotal or sum(it["line_total"] for it in mapped_items),
                "discount": discount,
                "shipping_charge": shipping_charge,
                "total": total or sum(it["line_total"] for it in mapped_items),
                "advance_paid": advance_paid,
                "cod_amount": cod_amount,
                "status": status,
                "items": mapped_items,
            })

        page_info = orders_conn.get("pageInfo") or {}
        if not page_info.get("hasNextPage") or not page_info.get("endCursor"):
            break
        after = page_info["endCursor"]

    return {"orders": parsed_orders, "notice": None}
