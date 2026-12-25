"""
Universal money helpers: amounts are stored in integer minor units (100 minor units = 1 major unit). Never float.
Supports configurable currencies (USD, EUR, GBP, BDT, INR, AED, SAR, CAD, AUD, SGD, JPY) and multi-locale numerals.
"""
import re
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any, Dict, List, Optional, Union

DEFAULT_CURRENCY = "USD"

SUPPORTED_CURRENCIES: Dict[str, Dict[str, Any]] = {
    "USD": {"code": "USD", "symbol": "$", "name": "US Dollar", "decimals": 2, "grouping": "western"},
    "EUR": {"code": "EUR", "symbol": "€", "name": "Euro", "decimals": 2, "grouping": "western"},
    "GBP": {"code": "GBP", "symbol": "£", "name": "British Pound", "decimals": 2, "grouping": "western"},
    "BDT": {"code": "BDT", "symbol": "৳", "name": "Bangladeshi Taka", "decimals": 2, "grouping": "south_asian"},
    "INR": {"code": "INR", "symbol": "₹", "name": "Indian Rupee", "decimals": 2, "grouping": "south_asian"},
    "AED": {"code": "AED", "symbol": "AED ", "name": "UAE Dirham", "decimals": 2, "grouping": "western"},
    "SAR": {"code": "SAR", "symbol": "SAR ", "name": "Saudi Riyal", "decimals": 2, "grouping": "western"},
    "CAD": {"code": "CAD", "symbol": "C$", "name": "Canadian Dollar", "decimals": 2, "grouping": "western"},
    "AUD": {"code": "AUD", "symbol": "A$", "name": "Australian Dollar", "decimals": 2, "grouping": "western"},
    "SGD": {"code": "SGD", "symbol": "S$", "name": "Singapore Dollar", "decimals": 2, "grouping": "western"},
    "JPY": {"code": "JPY", "symbol": "¥", "name": "Japanese Yen", "decimals": 0, "grouping": "western"},
}

_SYMBOL_ALIASES = {
    "$": "USD",
    "US$": "USD",
    "€": "EUR",
    "£": "GBP",
    "৳": "BDT",
    "TK": "BDT",
    "TAKA": "BDT",
    "₹": "INR",
    "RS": "INR",
    "¥": "JPY",
    "C$": "CAD",
    "A$": "AUD",
    "S$": "SGD",
}

BN_DIGITS = '০১২৩৪৫৬৭৮৯'
DIGIT_MAP = {bn: str(i) for i, bn in enumerate(BN_DIGITS)}
REV_DIGIT_MAP = {str(i): bn for i, bn in enumerate(BN_DIGITS)}


def normalize_currency(code: Optional[str], default: str = DEFAULT_CURRENCY) -> str:
    if not code or not str(code).strip():
        return default
    raw = str(code).strip().upper()
    raw = _SYMBOL_ALIASES.get(raw, raw)
    return raw if raw in SUPPORTED_CURRENCIES else default


def is_supported_currency(code: Optional[str]) -> bool:
    if not code:
        return False
    raw = str(code).strip().upper()
    return _SYMBOL_ALIASES.get(raw, raw) in SUPPORTED_CURRENCIES


def currency_meta(code: Optional[str] = None) -> Dict[str, Any]:
    return SUPPORTED_CURRENCIES[normalize_currency(code)]


def currency_symbol(code: Optional[str] = None) -> str:
    return currency_meta(code)["symbol"]


def list_supported_currencies() -> List[Dict[str, Any]]:
    return [dict(v) for v in SUPPORTED_CURRENCIES.values()]


def bn_to_ascii_digits(s: str) -> str:
    return ''.join(DIGIT_MAP.get(c, c) for c in str(s))


def ascii_to_bn_digits(s: str) -> str:
    return ''.join(REV_DIGIT_MAP.get(c, c) for c in str(s))


def parse_minor_units(v: Union[str, int, float, Decimal, None]) -> int:
    """Parse a currency string or major amount into integer minor units using exact Decimal rounding."""
    if v is None:
        raise ValueError("amount required")
    if isinstance(v, bool):
        raise ValueError("invalid boolean amount")
    if isinstance(v, int):
        return v * 100
    if isinstance(v, Decimal):
        return int((v * Decimal("100")).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
    if isinstance(v, float):
        return int((Decimal(str(v)) * Decimal("100")).quantize(Decimal("1"), rounding=ROUND_HALF_UP))

    clean = bn_to_ascii_digits(str(v)).strip()
    clean = re.sub(r'^(?:USD|EUR|GBP|BDT|INR|AED|SAR|CAD|AUD|SGD|JPY|US\$|C\$|A\$|S\$)\s*', '', clean, flags=re.IGNORECASE)
    clean = re.sub(r'[,৳$€£₹¥\s]', '', clean)
    clean = re.sub(r'(usd|eur|gbp|bdt|inr|aed|sar|cad|aud|sgd|jpy|tk|taka|টাকা|\/-)$', '', clean, flags=re.IGNORECASE).strip()

    if not clean:
        raise ValueError("empty amount")

    if not re.match(r'^-?\d+(?:\.\d+)?$', clean):
        raise ValueError(f"invalid amount format: {v}")

    try:
        dec = Decimal(clean)
    except InvalidOperation:
        raise ValueError(f"invalid amount format: {v}")

    return int((dec * Decimal("100")).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def to_poisha(v: Union[str, int, float, Decimal, None]) -> int:
    """Backwards-compatible alias for parse_minor_units."""
    return parse_minor_units(v)


def _format_south_asian_int(n: int) -> str:
    s = str(n)
    if len(s) <= 3:
        return s
    last3 = s[-3:]
    rest = s[:-3]
    chunks = []
    while len(rest) > 2:
        chunks.insert(0, rest[-2:])
        rest = rest[:-2]
    if rest:
        chunks.insert(0, rest)
    return ','.join(chunks) + ',' + last3


def format_money(
    minor_units: Optional[int],
    currency: Optional[str] = DEFAULT_CURRENCY,
    show_decimals: bool = True,
    include_symbol: bool = True,
) -> str:
    """Format integer minor units into the merchant's currency string."""
    meta = currency_meta(currency)
    sym = meta["symbol"] if include_symbol else ""
    if minor_units is None:
        return f"{sym}0"
    sign = "-" if minor_units < 0 else ""
    p_abs = abs(int(minor_units))
    major = p_abs // 100
    sub = p_abs % 100

    if meta["grouping"] == "south_asian":
        formatted = _format_south_asian_int(major)
    else:
        formatted = f"{major:,}"

    if show_decimals and meta["decimals"] > 0 and sub > 0:
        return f"{sign}{sym}{formatted}.{sub:02d}"
    return f"{sign}{sym}{formatted}"


def format_taka(poisha: int, show_decimals: bool = True) -> str:
    """Format minor units into BDT string (e.g. ৳1,55,550)."""
    return format_money(poisha, currency="BDT", show_decimals=show_decimals)


def format_taka_bn(poisha: int) -> str:
    return ascii_to_bn_digits(format_taka(poisha))
