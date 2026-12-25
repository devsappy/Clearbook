"""
Universal Integrations Registry & Runtime Helpers.
Central catalog covering global storefronts/marketplaces, payment gateways,
shipping/3PL carriers, advertising platforms, and accounting/automation tools.
"""
from typing import Any, Dict, List, Optional

from app.domain.merchants import get_settings, update_settings
from app.lib.security import decrypt_secret, encrypt_secret


CATEGORY_LABELS: Dict[str, str] = {
    "store_orders": "Storefronts & Marketplaces",
    "payments": "Payments & Payouts",
    "courier": "Shipping & 3PL",
    "advertising": "Ads & Attribution",
    "accounting": "Accounting & Automation",
}


def _f(
    key: str,
    label: str,
    field_type: str = "text",
    *,
    required: bool = False,
    secret: bool = False,
    placeholder: str = "",
    helper: str = "",
    default: str = "",
    options: Optional[List[str]] = None,
) -> Dict[str, Any]:
    spec: Dict[str, Any] = {
        "key": key,
        "label": label,
        "type": field_type,
        "required": required,
        "secret": secret,
        "placeholder": placeholder,
    }
    if helper:
        spec["helper"] = helper
    if default:
        spec["default"] = default
    if options:
        spec["options"] = options
    return spec


UNIVERSAL_CONNECTORS: List[Dict[str, Any]] = [
    # --- Global Storefronts & Marketplaces ---
    {
        "key": "amazon",
        "name": "Amazon Seller Central",
        "category": "store_orders",
        "db_connector_type": "store",
        "badge": "AM",
        "accent": "#232F3E",
        "region": "Global",
        "tagline": "Amazon SP-API orders, FBA/FBM fees & settlement feeds.",
        "brings_in": "Orders, FBA fees & payouts",
        "writes": "Amazon orders, item SKUs, marketplace fees and settlements",
        "supports_webhooks": True,
        "fields": [
            _f("seller_id", "Selling Partner / Merchant ID", required=True, placeholder="A2EUQ1WTGCTBG2"),
            _f("marketplace", "Marketplace Region", "select", default="NA (US/CA/MX)", options=["NA (US/CA/MX)", "EU (UK/DE/FR/IT/ES)", "FE (JP/AU/SG)", "MENA (AE/SA)", "IN (India)"]),
            _f("lwa_client_id", "LWA Client ID", required=True, placeholder="amzn1.application-oa2-client...."),
            _f("lwa_client_secret", "LWA Client Secret", "password", required=True, secret=True, placeholder="amzn1.oa2-cs.v1...."),
            _f("refresh_token", "SP-API Refresh Token", "password", secret=True, placeholder="Atzr|IwEB..."),
            _f("webhook_secret", "Webhook Signing Secret", "password", secret=True, placeholder="whsec_..."),
        ],
    },
    {
        "key": "ebay",
        "name": "eBay Commerce",
        "category": "store_orders",
        "db_connector_type": "store",
        "badge": "EB",
        "accent": "#0064D2",
        "region": "Global",
        "tagline": "Fulfillment & Finances API order sync across eBay sites.",
        "brings_in": "Orders, final value fees & payouts",
        "writes": "eBay orders, buyer shipping details and marketplace fees",
        "supports_webhooks": True,
        "fields": [
            _f("seller_username", "eBay Seller Username", required=True, placeholder="brand-official-store"),
            _f("marketplace_id", "Site Marketplace", "select", default="EBAY_US", options=["EBAY_US", "EBAY_GB", "EBAY_DE", "EBAY_AU", "EBAY_CA", "EBAY_FR"]),
            _f("client_id", "App ID (Client ID)", required=True, placeholder="YourApp-PRD-..."),
            _f("client_secret", "Cert ID (Client Secret)", "password", required=True, secret=True, placeholder="PRD-..."),
            _f("refresh_token", "OAuth Refresh Token", "password", secret=True, placeholder="v^1.1#i^1#..."),
            _f("webhook_secret", "Verification Token", "password", secret=True, placeholder="ebay_verify_..."),
        ],
    },
    {
        "key": "etsy",
        "name": "Etsy Marketplace",
        "category": "store_orders",
        "db_connector_type": "store",
        "badge": "ET",
        "accent": "#F1641E",
        "region": "Global",
        "tagline": "Etsy Open API v3 shop receipts, listings & fee breakdowns.",
        "brings_in": "Receipts, SKUs & listing stock",
        "writes": "Etsy shop receipts, line items and transaction fee breakdowns",
        "supports_webhooks": True,
        "fields": [
            _f("shop_id", "Shop Name or ID", required=True, placeholder="CraftedGoodsStudio"),
            _f("api_key", "Open API Keystring", required=True, secret=True, placeholder="etsy_keystring_..."),
            _f("shared_secret", "Shared Secret", "password", secret=True, placeholder="etsy_secret_..."),
            _f("access_token", "OAuth Access Token", "password", secret=True, placeholder="Optional if using keystring"),
        ],
    },
    {
        "key": "tiktok_shop",
        "name": "TikTok Shop",
        "category": "store_orders",
        "db_connector_type": "store",
        "badge": "TT",
        "accent": "#111827",
        "region": "US / UK / SEA",
        "tagline": "Creator commerce orders, affiliate commissions & settlements.",
        "brings_in": "Shop orders, affiliate fees & payouts",
        "writes": "TikTok Shop orders, creator commissions and settled payouts",
        "supports_webhooks": True,
        "fields": [
            _f("shop_id", "Shop ID / Cipher", required=True, placeholder="7494..."),
            _f("region", "Region", "select", default="Global / US", options=["Global / US", "UK", "SEA (SG/MY/TH/VN/ID)"]),
            _f("app_key", "Partner App Key", required=True, placeholder="6a9b..."),
            _f("app_secret", "Partner App Secret", "password", required=True, secret=True, placeholder="tts_sec_..."),
            _f("access_token", "Shop Access Token", "password", secret=True, placeholder="TTP_..."),
        ],
    },
    {
        "key": "bigcommerce",
        "name": "BigCommerce",
        "category": "store_orders",
        "db_connector_type": "store",
        "badge": "BC",
        "accent": "#121118",
        "region": "Global",
        "tagline": "Headless & multi-storefront V3 catalog and order webhooks.",
        "brings_in": "Orders, SKUs & variant stock",
        "writes": "BigCommerce storefront orders, SKUs and multi-store inventory",
        "supports_webhooks": True,
        "fields": [
            _f("store_hash", "Store Hash", required=True, placeholder="ab12cd34ef"),
            _f("store_url", "Storefront URL", "url", placeholder="https://shop.example.com"),
            _f("client_id", "API Client ID", required=True, placeholder="bc_client_..."),
            _f("access_token", "X-Auth-Token", "password", required=True, secret=True, placeholder="bc_token_..."),
            _f("webhook_secret", "Webhook Signing Secret", "password", secret=True, placeholder="whsec_..."),
        ],
    },
    {
        "key": "magento",
        "name": "Adobe Commerce / Magento",
        "category": "store_orders",
        "db_connector_type": "store",
        "badge": "MG",
        "accent": "#EE672F",
        "region": "Global",
        "tagline": "Magento 2 REST orders, credit memos, invoices & stock sync.",
        "brings_in": "Orders, invoices & credit memos",
        "writes": "Magento orders, invoice totals, tax amounts and inventory",
        "supports_webhooks": True,
        "fields": [
            _f("store_url", "Store Base URL", "url", required=True, placeholder="https://store.example.com"),
            _f("store_code", "Store View Code", default="default", placeholder="default"),
            _f("integration_token", "Integration Access Token", "password", required=True, secret=True, placeholder="Bearer token..."),
            _f("webhook_secret", "Webhook Secret", "password", secret=True, placeholder="whsec_..."),
        ],
    },
    {
        "key": "squarespace",
        "name": "Squarespace Commerce",
        "category": "store_orders",
        "db_connector_type": "store",
        "badge": "SQS",
        "accent": "#222222",
        "region": "Global",
        "tagline": "Commerce API orders, fulfillments & live inventory counts.",
        "brings_in": "Online orders & stock counts",
        "writes": "Squarespace orders, customer contact details and inventory",
        "supports_webhooks": True,
        "fields": [
            _f("store_url", "Site URL", "url", required=True, placeholder="https://studio.squarespace.com"),
            _f("api_key", "Commerce API Key", "password", required=True, secret=True, placeholder="sqsp_..."),
            _f("webhook_secret", "Webhook Secret", "password", secret=True, placeholder="whsec_..."),
        ],
    },

    # --- Global Payment Gateways & Payouts ---
    {
        "key": "stripe",
        "name": "Stripe",
        "category": "payments",
        "db_connector_type": "mfs",
        "badge": "ST",
        "accent": "#635BFF",
        "region": "Global",
        "tagline": "Cards, Apple Pay, processing fees, refunds & bank payouts.",
        "brings_in": "Charges, Stripe fees & payouts",
        "writes": "Payment captures, gateway fees, refunds and payout batches",
        "supports_webhooks": True,
        "fields": [
            _f("account_id", "Stripe Account ID (Optional)", placeholder="acct_1N..."),
            _f("publishable_key", "Publishable Key", placeholder="pk_live_..."),
            _f("secret_key", "Restricted / Secret Key", "password", required=True, secret=True, placeholder="sk_live_... or rk_live_..."),
            _f("webhook_secret", "Webhook Signing Secret", "password", secret=True, placeholder="whsec_..."),
            _f("settlement_currency", "Default Payout Currency", "select", default="USD", options=["USD", "EUR", "GBP", "CAD", "AUD", "SGD", "AED", "JPY", "INR"]),
        ],
    },
    {
        "key": "paypal",
        "name": "PayPal Commerce",
        "category": "payments",
        "db_connector_type": "mfs",
        "badge": "PP",
        "accent": "#003087",
        "region": "Global",
        "tagline": "PayPal Checkout captures, disputes, fees & bank withdrawals.",
        "brings_in": "Captures, disputes & PayPal fees",
        "writes": "PayPal payment captures, transaction fees and withdrawals",
        "supports_webhooks": True,
        "fields": [
            _f("merchant_id", "PayPal Merchant ID", required=True, placeholder="M8Q9..."),
            _f("environment", "Environment", "select", default="live", options=["live", "sandbox"]),
            _f("client_id", "REST App Client ID", required=True, placeholder="AYSq3RDG..."),
            _f("client_secret", "REST App Secret", "password", required=True, secret=True, placeholder="EGnHDxD_qR..."),
            _f("webhook_secret", "Webhook Verification Secret", "password", secret=True, placeholder="whsec_..."),
        ],
    },
    {
        "key": "square",
        "name": "Square POS & Payments",
        "category": "payments",
        "db_connector_type": "mfs",
        "badge": "SQ",
        "accent": "#1B1B1B",
        "region": "US / UK / CA / AU / JP",
        "tagline": "In-person POS card swipes, online checkout & daily deposits.",
        "brings_in": "POS card payments & deposits",
        "writes": "Square POS receipts, card processing fees and bank deposits",
        "supports_webhooks": True,
        "fields": [
            _f("location_id", "Primary Location ID", required=True, placeholder="L9X4..."),
            _f("environment", "Environment", "select", default="production", options=["production", "sandbox"]),
            _f("application_id", "Application ID", required=True, placeholder="sq0idp-..."),
            _f("access_token", "Personal / OAuth Access Token", "password", required=True, secret=True, placeholder="EAAAE..."),
            _f("webhook_secret", "Webhook Signature Key", "password", secret=True, placeholder="sq_sig_..."),
        ],
    },
    {
        "key": "razorpay",
        "name": "Razorpay",
        "category": "payments",
        "db_connector_type": "mfs",
        "badge": "RZ",
        "accent": "#072654",
        "region": "India / SEA",
        "tagline": "UPI, domestic & international cards, GST fee & settlements.",
        "brings_in": "UPI/card captures & settlements",
        "writes": "Razorpay captures, MDR/GST deductions and bank settlements",
        "supports_webhooks": True,
        "fields": [
            _f("key_id", "API Key ID", required=True, placeholder="rzp_live_..."),
            _f("key_secret", "API Key Secret", "password", required=True, secret=True, placeholder="rzp_secret_..."),
            _f("webhook_secret", "Webhook Secret", "password", secret=True, placeholder="whsec_..."),
            _f("settlement_currency", "Settlement Currency", "select", default="INR", options=["INR", "USD", "SGD", "AED"]),
        ],
    },
    {
        "key": "wise",
        "name": "Wise Business",
        "category": "payments",
        "db_connector_type": "mfs",
        "badge": "WS",
        "accent": "#163300",
        "region": "Global",
        "tagline": "Multi-currency borderless accounts, FX rates & supplier wires.",
        "brings_in": "Multi-currency balances & FX",
        "writes": "Wise multi-currency inflows, supplier wires and FX fees",
        "supports_webhooks": True,
        "fields": [
            _f("profile_id", "Business Profile ID", required=True, placeholder="16849201"),
            _f("api_token", "Read/Write API Token", "password", required=True, secret=True, placeholder="wise_api_..."),
            _f("primary_currency", "Primary Balance Currency", "select", default="USD", options=["USD", "EUR", "GBP", "AUD", "CAD", "SGD", "JPY", "AED"]),
            _f("webhook_secret", "Webhook Signing Secret", "password", secret=True, placeholder="whsec_..."),
        ],
    },
    {
        "key": "payoneer",
        "name": "Payoneer",
        "category": "payments",
        "db_connector_type": "mfs",
        "badge": "PY",
        "accent": "#FF4800",
        "region": "Global",
        "tagline": "Marketplace payout receiving accounts & contractor payouts.",
        "brings_in": "Receiving account inflows & FX",
        "writes": "Cross-border marketplace inflows and supplier payout debits",
        "supports_webhooks": False,
        "fields": [
            _f("program_id", "Program / Account ID", required=True, placeholder="100049210"),
            _f("partner_username", "API Username", required=True, placeholder="finance_ops"),
            _f("api_password", "API Key / Password", "password", required=True, secret=True, placeholder="payoneer_key_..."),
            _f("settlement_currency", "Default Currency", "select", default="USD", options=["USD", "EUR", "GBP", "JPY", "CAD", "AUD"]),
        ],
    },
    {
        "key": "adyen",
        "name": "Adyen",
        "category": "payments",
        "db_connector_type": "mfs",
        "badge": "AD",
        "accent": "#0ABF53",
        "region": "Global Enterprise",
        "tagline": "Enterprise omnichannel acquiring, interchange++ & batch reports.",
        "brings_in": "Settlement detail reports & fees",
        "writes": "Adyen settlement batches, interchange fees and chargebacks",
        "supports_webhooks": True,
        "fields": [
            _f("merchant_account", "Merchant Account", required=True, placeholder="ClearbookRetailECOM"),
            _f("environment", "Environment", "select", default="live", options=["live", "test"]),
            _f("api_key", "Checkout / Settlement API Key", "password", required=True, secret=True, placeholder="AQEy..."),
            _f("webhook_secret", "HMAC Key", "password", secret=True, placeholder="Hex HMAC key..."),
        ],
    },
    {
        "key": "sslcommerz",
        "name": "SSLCommerz Gateway",
        "category": "payments",
        "db_connector_type": "mfs",
        "badge": "SS",
        "accent": "#1D4ED8",
        "region": "South Asia",
        "tagline": "Online cards, bKash, Nagad, Rocket & bank checkout IPN.",
        "brings_in": "Prepaid checkout & IPN validation",
        "writes": "Verified IPN online payments, gateway charges and payouts",
        "supports_webhooks": True,
        "fields": [
            _f("store_id", "Store ID", required=True, placeholder="mybrandlive"),
            _f("store_passwd", "Store Password", "password", required=True, secret=True, placeholder="sslc_passwd_..."),
            _f("environment", "Environment", "select", default="live", options=["live", "sandbox"]),
            _f("webhook_secret", "IPN Signing Secret", "password", secret=True, placeholder="Optional IPN secret"),
        ],
    },

    # --- Global Shipping & 3PL Carriers ---
    {
        "key": "dhl",
        "name": "DHL Express",
        "category": "courier",
        "db_connector_type": "courier",
        "badge": "DH",
        "accent": "#D40511",
        "region": "Global",
        "tagline": "International air waybill milestones, customs & freight bills.",
        "brings_in": "AWB statuses & freight charges",
        "writes": "International parcel delivery milestones and carrier charges",
        "supports_webhooks": True,
        "fields": [
            _f("account_number", "DHL Account Number", required=True, placeholder="950012345"),
            _f("api_key", "MyDHL API Key", required=True, placeholder="dhl_key_..."),
            _f("api_secret", "MyDHL API Secret", "password", required=True, secret=True, placeholder="dhl_sec_..."),
            _f("tracking_mode", "Service", "select", default="DHL Express", options=["DHL Express", "DHL eCommerce", "DHL Parcel"]),
            _f("webhook_secret", "Webhook Secret", "password", secret=True, placeholder="whsec_..."),
        ],
    },
    {
        "key": "fedex",
        "name": "FedEx",
        "category": "courier",
        "db_connector_type": "courier",
        "badge": "FX",
        "accent": "#4D148C",
        "region": "Global",
        "tagline": "FedEx Track API v1 milestones, POD & shipping invoices.",
        "brings_in": "Tracking milestones & freight fees",
        "writes": "Parcel transit/delivered events and FedEx shipping fees",
        "supports_webhooks": True,
        "fields": [
            _f("account_number", "FedEx Account Number", required=True, placeholder="740561073"),
            _f("environment", "Environment", "select", default="production", options=["production", "sandbox"]),
            _f("api_key", "Client ID (API Key)", required=True, placeholder="l7xx..."),
            _f("secret_key", "Client Secret", "password", required=True, secret=True, placeholder="fedex_secret_..."),
            _f("webhook_secret", "Webhook Secret", "password", secret=True, placeholder="whsec_..."),
        ],
    },
    {
        "key": "ups",
        "name": "UPS",
        "category": "courier",
        "db_connector_type": "courier",
        "badge": "UP",
        "accent": "#351C15",
        "region": "Global",
        "tagline": "UPS OAuth tracking webhooks, exception scans & billing.",
        "brings_in": "Tracking events & delivery fees",
        "writes": "UPS delivery confirmations, returns and carrier charges",
        "supports_webhooks": True,
        "fields": [
            _f("account_number", "UPS Shipper Number", required=True, placeholder="12345E"),
            _f("client_id", "OAuth Client ID", required=True, placeholder="ups_client_..."),
            _f("client_secret", "OAuth Client Secret", "password", required=True, secret=True, placeholder="ups_secret_..."),
            _f("billing_currency", "Billing Currency", "select", default="USD", options=["USD", "EUR", "GBP", "CAD"]),
            _f("webhook_secret", "Webhook Secret", "password", secret=True, placeholder="whsec_..."),
        ],
    },
    {
        "key": "usps",
        "name": "USPS",
        "category": "courier",
        "db_connector_type": "courier",
        "badge": "US",
        "accent": "#333366",
        "region": "United States",
        "tagline": "USPS v3 package tracking, Priority/Ground postage & returns.",
        "brings_in": "Label scans & postage spend",
        "writes": "USPS scan events, deliveries and return-to-sender statuses",
        "supports_webhooks": True,
        "fields": [
            _f("crid", "USPS CRID / MID", required=True, placeholder="90123456"),
            _f("client_id", "Consumer Key", required=True, placeholder="usps_key_..."),
            _f("client_secret", "Consumer Secret", "password", required=True, secret=True, placeholder="usps_secret_..."),
            _f("webhook_secret", "Webhook Secret", "password", secret=True, placeholder="whsec_..."),
        ],
    },
    {
        "key": "easypost",
        "name": "EasyPost Multi-Carrier",
        "category": "courier",
        "db_connector_type": "courier",
        "badge": "EP",
        "accent": "#1E3A8A",
        "region": "Global 100+ Carriers",
        "tagline": "Unified tracker & label aggregator for 100+ global couriers.",
        "brings_in": "100+ carrier trackers & label costs",
        "writes": "Normalized tracker milestones and multi-carrier postage costs",
        "supports_webhooks": True,
        "fields": [
            _f("environment", "Mode", "select", default="production", options=["production", "test"]),
            _f("api_key", "EasyPost API Key", "password", required=True, secret=True, placeholder="EZAK..."),
            _f("webhook_secret", "Webhook HMAC Secret", "password", secret=True, placeholder="whsec_..."),
        ],
    },
    {
        "key": "shippo",
        "name": "Shippo Shipping",
        "category": "courier",
        "db_connector_type": "courier",
        "badge": "SH",
        "accent": "#5A7D36",
        "region": "Global",
        "tagline": "Automated label purchasing, customs & live tracking webhooks.",
        "brings_in": "Shipping labels & tracking status",
        "writes": "Shipment tracking updates and postage expenses",
        "supports_webhooks": True,
        "fields": [
            _f("environment", "Mode", "select", default="live", options=["live", "test"]),
            _f("api_token", "Shippo API Token", "password", required=True, secret=True, placeholder="shippo_live_..."),
            _f("webhook_secret", "Webhook Signing Secret", "password", secret=True, placeholder="whsec_..."),
        ],
    },

    # --- Global Advertising & Attribution ---
    {
        "key": "google_ads",
        "name": "Google Ads",
        "category": "advertising",
        "db_connector_type": "meta_ads",
        "badge": "GA",
        "accent": "#1A73E8",
        "region": "Global",
        "tagline": "Search, Shopping & Performance Max daily spend & ROAS.",
        "brings_in": "Campaign spend & conversion cost",
        "writes": "Daily Google Ads spend converted cleanly to store currency",
        "supports_webhooks": False,
        "fields": [
            _f("customer_id", "Google Ads Customer ID", required=True, placeholder="123-456-7890"),
            _f("developer_token", "Developer Token", "password", required=True, secret=True, placeholder="dev_tok_..."),
            _f("client_id", "OAuth Client ID", placeholder="....apps.googleusercontent.com"),
            _f("refresh_token", "OAuth Refresh Token", "password", secret=True, placeholder="1//0g..."),
            _f("currency", "Billing Currency", "select", default="USD", options=["USD", "EUR", "GBP", "BDT", "INR", "AED", "SAR", "CAD", "AUD", "SGD", "JPY"]),
        ],
    },
    {
        "key": "tiktok_ads",
        "name": "TikTok Ads Manager",
        "category": "advertising",
        "db_connector_type": "meta_ads",
        "badge": "TA",
        "accent": "#0F172A",
        "region": "Global",
        "tagline": "Daily TikTok campaign spend, CPM & pixel attribution.",
        "brings_in": "Ad spend & campaign ROAS",
        "writes": "Daily TikTok campaign spend with billing currency and rate",
        "supports_webhooks": False,
        "fields": [
            _f("advertiser_id", "Advertiser ID", required=True, placeholder="71928374650123"),
            _f("access_token", "Marketing API Access Token", "password", required=True, secret=True, placeholder="tt_ads_..."),
            _f("currency", "Billing Currency", "select", default="USD", options=["USD", "EUR", "GBP", "SGD", "AED", "AUD", "CAD"]),
        ],
    },
    {
        "key": "snapchat_ads",
        "name": "Snapchat Ads",
        "category": "advertising",
        "db_connector_type": "meta_ads",
        "badge": "SN",
        "accent": "#CA8A04",
        "region": "US / MENA / EU",
        "tagline": "Snap Marketing API spend pull & e-commerce pixel attribution.",
        "brings_in": "Ad spend & swipe-up conversions",
        "writes": "Daily Snapchat campaign spend entries with FX conversion",
        "supports_webhooks": False,
        "fields": [
            _f("ad_account_id", "Ad Account UUID", required=True, placeholder="3f91a2c0-..."),
            _f("access_token", "OAuth Access Token", "password", required=True, secret=True, placeholder="snap_tok_..."),
            _f("currency", "Billing Currency", "select", default="USD", options=["USD", "AED", "SAR", "GBP", "EUR"]),
        ],
    },

    # --- Accounting, Messaging & Ops Automation ---
    {
        "key": "quickbooks",
        "name": "QuickBooks Online",
        "category": "accounting",
        "db_connector_type": "mfs",
        "badge": "QB",
        "accent": "#2CA01C",
        "region": "Global",
        "tagline": "Export balanced double-entry journals, COGS & tax summaries.",
        "brings_in": "Bidirectional GL journal export",
        "writes": "Read-only mirror of Clearbook balanced journals to Intuit QBO",
        "supports_webhooks": False,
        "fields": [
            _f("realm_id", "Company ID (Realm ID)", required=True, placeholder="913035..."),
            _f("environment", "Environment", "select", default="production", options=["production", "sandbox"]),
            _f("client_id", "Intuit Client ID", required=True, placeholder="AB12..."),
            _f("client_secret", "Intuit Client Secret", "password", required=True, secret=True, placeholder="qbo_secret_..."),
            _f("refresh_token", "OAuth Refresh Token", "password", secret=True, placeholder="AB11..."),
            _f("sync_mode", "Posting Granularity", "select", default="Daily Summary Journal", options=["Daily Summary Journal", "Per-Order Journal"]),
        ],
    },
    {
        "key": "xero",
        "name": "Xero Accounting",
        "category": "accounting",
        "db_connector_type": "mfs",
        "badge": "XR",
        "accent": "#13B5EA",
        "region": "UK / AU / NZ / Global",
        "tagline": "Push balanced revenue, COGS & fee journals into Xero GL.",
        "brings_in": "Manual journals & tax codes",
        "writes": "Balanced Clearbook GL journal batches synced to Xero Org",
        "supports_webhooks": False,
        "fields": [
            _f("tenant_id", "Xero Organisation Tenant ID", required=True, placeholder="7e819a21-..."),
            _f("client_id", "OAuth Client ID", required=True, placeholder="xero_client_..."),
            _f("client_secret", "OAuth Client Secret", "password", required=True, secret=True, placeholder="xero_secret_..."),
            _f("sales_account_code", "Sales GL Account Code", default="200", placeholder="200"),
            _f("cogs_account_code", "COGS GL Account Code", default="310", placeholder="310"),
        ],
    },
    {
        "key": "whatsapp_cloud",
        "name": "WhatsApp Cloud API",
        "category": "accounting",
        "db_connector_type": "whatsapp",
        "badge": "WA",
        "accent": "#16A34A",
        "region": "Global",
        "tagline": "Meta Cloud API bot for draft expenses, receipt OCR & alerts.",
        "brings_in": "Confirmed chat entries & alerts",
        "writes": "Only ledger drafts explicitly confirmed by the owner on WhatsApp",
        "supports_webhooks": True,
        "fields": [
            _f("phone_number_id", "Phone Number ID", required=True, placeholder="105938472910"),
            _f("business_account_id", "WhatsApp Business Account ID", placeholder="1092837465"),
            _f("access_token", "System User Access Token", "password", required=True, secret=True, placeholder="EAAB..."),
            _f("verify_token", "Webhook Verify Token", default="clearbook_verify_token", placeholder="clearbook_verify_token"),
        ],
    },
    {
        "key": "slack",
        "name": "Slack / Teams Alerts",
        "category": "accounting",
        "db_connector_type": "store",
        "badge": "SL",
        "accent": "#4A154B",
        "region": "Global",
        "tagline": "Instant anomaly alerts, stuck parcels & daily P&L digest.",
        "brings_in": "Real-time exception & P&L alerts",
        "writes": "Outbound notifications only (never modifies ledger entries)",
        "supports_webhooks": False,
        "fields": [
            _f("channel_name", "Target Channel", required=True, placeholder="#finance-ops"),
            _f("webhook_url", "Incoming Webhook URL", "url", required=True, secret=True, placeholder="https://hooks.slack.com/services/..."),
            _f("notify_on", "Alert Scope", "select", default="All Alerts & Daily P&L", options=["All Alerts & Daily P&L", "Critical Failures & Exceptions Only", "Daily Close Digest Only"]),
        ],
    },
    {
        "key": "zapier_webhook",
        "name": "Zapier / Make / Outbound Webhook",
        "category": "accounting",
        "db_connector_type": "store",
        "badge": "ZP",
        "accent": "#FF4F00",
        "region": "Global",
        "tagline": "Stream signed Clearbook events to Zapier, Make, n8n or ERP.",
        "brings_in": "Outbound signed event streams",
        "writes": "Emits signed JSON events when orders, statuses or journals change",
        "supports_webhooks": False,
        "fields": [
            _f("target_url", "Destination Webhook URL", "url", required=True, placeholder="https://hooks.zapier.com/hooks/catch/..."),
            _f("signing_secret", "HMAC Signing Secret", "password", secret=True, placeholder="whsec_..."),
            _f("events", "Subscribed Events", default="order.created,order.delivered,journal.posted", placeholder="order.created,order.delivered,journal.posted"),
        ],
    },
]

UNIVERSAL_BY_KEY: Dict[str, Dict[str, Any]] = {c["key"]: c for c in UNIVERSAL_CONNECTORS}


def get_universal_spec(provider: str) -> Optional[Dict[str, Any]]:
    return UNIVERSAL_BY_KEY.get((provider or "").strip().lower())


def get_universal_config(
    merchant_id: int,
    provider: str,
    settings: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Return raw stored universal config (may contain encrypted secrets)."""
    key = (provider or "").strip().lower()
    cfg = settings if settings is not None else get_settings(merchant_id)
    integ = cfg.get("integrations") or {}
    if key == "whatsapp_cloud":
        wa = integ.get("whatsapp_business") or {}
        uni = (integ.get("universal") or {}).get("whatsapp_cloud") or {}
        merged = {**wa, **uni}
        return merged
    return dict((integ.get("universal") or {}).get(key) or {})


def mask_universal_config(spec: Dict[str, Any], raw_cfg: Dict[str, Any]) -> Dict[str, Any]:
    """Strip secret values and return safe metadata + has_<secret> booleans."""
    out: Dict[str, Any] = {
        "key": spec["key"],
        "connected": bool(raw_cfg.get("connected")),
        "last_synced_at": raw_cfg.get("last_synced_at"),
        "last_tested_at": raw_cfg.get("last_tested_at"),
        "last_sync_summary": raw_cfg.get("last_sync_summary"),
        "webhook_path": f"/webhooks/universal/{spec['key']}" if spec.get("supports_webhooks") else None,
        "values": {},
        "has_secrets": {},
    }
    for f in spec.get("fields", []):
        fkey = f["key"]
        val = raw_cfg.get(fkey)
        if f.get("secret"):
            out["has_secrets"][fkey] = bool(val)
        else:
            out["values"][fkey] = val if val is not None else f.get("default", "")
    return out


def decrypt_universal_secrets(spec: Dict[str, Any], raw_cfg: Dict[str, Any]) -> Dict[str, str]:
    """Decrypt all secret fields for server-side outbound verification/calls."""
    secrets_map: Dict[str, str] = {}
    for f in spec.get("fields", []):
        if f.get("secret"):
            val = raw_cfg.get(f["key"])
            if val:
                try:
                    secrets_map[f["key"]] = decrypt_secret(str(val))
                except Exception:
                    secrets_map[f["key"]] = str(val)
    return secrets_map


def save_universal_config(
    merchant_id: int,
    spec: Dict[str, Any],
    incoming_values: Dict[str, Any],
    actor: str,
) -> Dict[str, Any]:
    """Merge, validate required fields, encrypt secrets, and persist universal config."""
    key = spec["key"]
    prev = get_universal_config(merchant_id, key)
    next_cfg: Dict[str, Any] = {**prev, "connected": True, "provider": key}

    for f in spec.get("fields", []):
        fkey = f["key"]
        raw_val = incoming_values.get(fkey)
        if f.get("secret"):
            if raw_val is not None and str(raw_val).strip() != "":
                next_cfg[fkey] = encrypt_secret(str(raw_val).strip())
            elif fkey in prev and prev[fkey]:
                next_cfg[fkey] = prev[fkey]
            elif f.get("required"):
                raise ValueError(f"{f['label']} is required")
        else:
            if raw_val is not None and str(raw_val).strip() != "":
                next_cfg[fkey] = str(raw_val).strip()
            elif fkey not in next_cfg or not str(next_cfg.get(fkey) or "").strip():
                default_val = f.get("default")
                if default_val:
                    next_cfg[fkey] = default_val
                elif f.get("required"):
                    raise ValueError(f"{f['label']} is required")

    patch: Dict[str, Any] = {"integrations": {"universal": {key: next_cfg}}}
    if key == "whatsapp_cloud":
        patch["integrations"]["whatsapp_business"] = {
            "connected": True,
            "phone_number_id": next_cfg.get("phone_number_id", ""),
            "business_account_id": next_cfg.get("business_account_id", ""),
            "access_token": next_cfg.get("access_token", ""),
            "verify_token": next_cfg.get("verify_token", "clearbook_verify_token"),
        }

    # Deep merge into merchant settings safely
    current = get_settings(merchant_id)
    cur_integ = dict(current.get("integrations") or {})
    cur_uni = dict(cur_integ.get("universal") or {})
    cur_uni[key] = next_cfg
    cur_integ["universal"] = cur_uni
    if "whatsapp_business" in patch["integrations"]:
        cur_integ["whatsapp_business"] = {
            **(cur_integ.get("whatsapp_business") or {}),
            **patch["integrations"]["whatsapp_business"],
        }
    update_settings(merchant_id, {"integrations": cur_integ}, actor)
    return next_cfg


def clear_universal_config(merchant_id: int, spec: Dict[str, Any], actor: str) -> None:
    """Disconnect a universal integration and clear stored secrets."""
    key = spec["key"]
    current = get_settings(merchant_id)
    cur_integ = dict(current.get("integrations") or {})
    cur_uni = dict(cur_integ.get("universal") or {})
    cur_cfg = dict(cur_uni.get(key) or {})
    cur_cfg["connected"] = False
    for f in spec.get("fields", []):
        if f.get("secret"):
            cur_cfg[f["key"]] = ""
    cur_uni[key] = cur_cfg
    cur_integ["universal"] = cur_uni
    if key == "whatsapp_cloud":
        wa = dict(cur_integ.get("whatsapp_business") or {})
        wa["connected"] = False
        wa["access_token"] = ""
        cur_integ["whatsapp_business"] = wa
    update_settings(merchant_id, {"integrations": cur_integ}, actor)


def list_all_universal_summaries(
    merchant_id: int,
    settings: Optional[Dict[str, Any]] = None,
) -> Dict[str, Dict[str, Any]]:
    """Return masked summaries for every universal connector for GET /api/integrations."""
    cfg = settings if settings is not None else get_settings(merchant_id)
    out: Dict[str, Dict[str, Any]] = {}
    for spec in UNIVERSAL_CONNECTORS:
        raw_cfg = get_universal_config(merchant_id, spec["key"], settings=cfg)
        out[spec["key"]] = mask_universal_config(spec, raw_cfg)
    return out
