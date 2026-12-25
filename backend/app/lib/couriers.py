import os
from typing import Dict, Any, Optional

import httpx

from app.lib.security import decrypt_secret


class DisabledError(Exception):
    pass


PROVIDERS = {
    'steadfast': {'name': 'Steadfast', 'base_url': 'https://portal.steadfast.com.bd/api/v1'},
    'pathao': {'name': 'Pathao', 'base_url': 'https://api-hermes.pathao.com/aladdin/api/v1'},
    'redx': {'name': 'RedX', 'base_url': 'https://openapi.redx.com.bd/v1.0.0-beta'},
    'sa_paribahan': {'name': 'SA Paribahan', 'base_url': 'https://api.saparibahan.com/v1'},
}


def _safe_decrypt(value: Any) -> str:
    raw = str(value or '').strip()
    if not raw:
        return ''
    try:
        return decrypt_secret(raw)
    except Exception:
        return raw


def _creds(settings: Optional[Dict[str, Any]], code: str) -> Optional[Dict[str, Any]]:
    code = (code or '').lower().strip()
    if code not in PROVIDERS:
        return None
    s = settings or {}
    integ = s.get('integrations', {}) if isinstance(s.get('integrations'), dict) else {}
    couriers_map = integ.get('couriers', {}) if isinstance(integ.get('couriers'), dict) else {}
    legacy_web = integ.get('courier_website', {}) if isinstance(integ.get('courier_website'), dict) else {}
    legacy_courier = s.get('courier', {}) if isinstance(s.get('courier'), dict) else {}

    c: Dict[str, Any] = {}
    if isinstance(couriers_map.get(code), dict) and couriers_map[code]:
        c = couriers_map[code]
    elif isinstance(legacy_courier.get(code), dict):
        c = legacy_courier[code]
    elif legacy_web and ((legacy_web.get('provider') or '').lower() in ('', code)):
        c = legacy_web
    elif legacy_courier and ((legacy_courier.get('provider') or '').lower() in ('', code)):
        c = legacy_courier

    upper = code.upper()
    api_key = _safe_decrypt(
        c.get('api_key')
        or c.get('apiKey')
        or c.get('token')
        or c.get('client_id')
        or os.environ.get(f'COURIER_{upper}_TOKEN')
        or os.environ.get(f'{upper}_API_KEY')
        or os.environ.get(f'{upper}_CLIENT_ID')
        or os.environ.get('COURIER_TOKEN')
        or ''
    )
    api_secret = _safe_decrypt(
        c.get('api_secret')
        or c.get('secret_key')
        or c.get('secretKey')
        or c.get('client_secret')
        or os.environ.get(f'COURIER_{upper}_SECRET')
        or os.environ.get(f'{upper}_API_SECRET')
        or os.environ.get(f'{upper}_CLIENT_SECRET')
        or ''
    )
    username = str(
        c.get('username')
        or c.get('email')
        or os.environ.get(f'COURIER_{upper}_USERNAME')
        or os.environ.get(f'{upper}_USERNAME')
        or ''
    ).strip()
    password = _safe_decrypt(
        c.get('password')
        or os.environ.get(f'COURIER_{upper}_PASSWORD')
        or os.environ.get(f'{upper}_PASSWORD')
        or ''
    )
    access_token = _safe_decrypt(c.get('access_token') or '')

    if not api_key and not access_token:
        return None

    base_url = str(
        c.get('base_url')
        or os.environ.get(f'COURIER_{upper}_BASE_URL')
        or PROVIDERS[code]['base_url']
    ).strip().rstrip('/')

    return {
        'api_key': api_key,
        'api_secret': api_secret,
        'token': api_key or access_token,
        'username': username,
        'password': password,
        'access_token': access_token,
        'base_url': base_url,
    }


def get_provider(code: str) -> Dict[str, Any]:
    code = (code or '').lower()
    if code not in PROVIDERS:
        raise ValueError(f'unknown courier {code}')
    return PROVIDERS[code]


def has_live_auth(settings: Optional[Dict[str, Any]], code: str) -> bool:
    creds = _creds(settings, code)
    if not creds:
        return False
    code = (code or '').lower()
    if code == 'pathao':
        return bool(
            creds.get('access_token')
            or str(creds.get('api_key') or '').startswith('eyJ')
            or (creds.get('api_key') and creds.get('api_secret') and creds.get('username') and creds.get('password'))
        )
    if code == 'steadfast':
        return bool(creds.get('api_key') and creds.get('api_secret'))
    if code == 'redx':
        api_key = str(creds.get('api_key') or '')
        return len(api_key) >= 24 or api_key.startswith('eyJ')
    return bool(creds.get('api_key'))


async def _issue_pathao_token(client: httpx.AsyncClient, creds: Dict[str, Any]) -> str:
    if creds.get('access_token'):
        return creds['access_token']
    api_key = creds.get('api_key') or ''
    if api_key.startswith('eyJ') and not (creds.get('username') and creds.get('password')):
        return api_key
    if not (api_key and creds.get('api_secret') and creds.get('username') and creds.get('password')):
        raise DisabledError(
            'Pathao API requires Client ID (API Key), Client Secret, and Merchant Email + Password.'
        )
    url = f"{creds['base_url']}/issue-token"
    payload = {
        'client_id': api_key,
        'client_secret': creds['api_secret'],
        'username': creds['username'],
        'password': creds['password'],
        'grant_type': 'password',
    }
    resp = await client.post(url, json=payload, headers={'Accept': 'application/json'})
    resp.raise_for_status()
    body = resp.json() if resp.content else {}
    token = body.get('access_token') if isinstance(body, dict) else None
    if not token:
        raise ValueError('Pathao issue-token did not return an access_token')
    return token


def _map_api_status(code: str, raw: Any) -> Optional[str]:
    if not raw:
        return None
    clean = str(raw).replace('_', ' ').strip()
    from app.domain.courier_map import normalize_status
    norm = normalize_status(code, clean)
    if norm:
        return norm
    slug = clean.lower()
    if slug in ('delivered', 'delivered & paid', 'paid'):
        return 'delivered'
    if slug in ('partial delivery', 'exchange'):
        return 'partial'
    if slug in ('return', 'returned', 'paid return', 'return pending', 'returned to merchant'):
        return 'returned'
    if slug in ('cancelled', 'canceled', 'pickup failed', 'pickup cancel', 'pickup cancelled'):
        return 'cancelled'
    if slug in (
        'picked', 'in transit', 'at the sorting hub', 'received at last mile hub',
        'assigned for delivery', 'on the way to delivery hub', 'waiting for pickup',
        'pickup requested', 'assigned for pickup', 'pending', 'on hold', 'in_review',
    ):
        return 'in_transit'
    return None


async def verify_courier_connection(
    settings: Optional[Dict[str, Any]],
    code: str,
    client: Optional[httpx.AsyncClient] = None,
) -> Dict[str, Any]:
    code = (code or '').lower().strip()
    if code not in PROVIDERS:
        raise ValueError(f'unknown courier {code}')
    creds = _creds(settings, code)
    if not creds:
        raise DisabledError('courier not configured')

    owns_client = client is None
    c = client or httpx.AsyncClient(timeout=20.0)
    try:
        if code == 'pathao':
            token = await _issue_pathao_token(c, creds)
            resp = await c.get(
                f"{creds['base_url']}/stores?page=1",
                headers={'Authorization': f"Bearer {token}", 'Accept': 'application/json'},
            )
            resp.raise_for_status()
            body = resp.json() if resp.content else {}
            stores = ((body.get('data') or {}).get('data') if isinstance(body.get('data'), dict) else body.get('data')) or []
            return {'ok': True, 'provider': 'pathao', 'token': token, 'stores_count': len(stores) if isinstance(stores, list) else 0}

        if code == 'steadfast':
            headers = {'Api-Key': creds['api_key'], 'Secret-Key': creds.get('api_secret', ''), 'Accept': 'application/json'}
            resp = await c.get(f"{creds['base_url']}/get_balance", headers=headers)
            resp.raise_for_status()
            body = resp.json() if resp.content else {}
            return {'ok': True, 'provider': 'steadfast', 'balance': body.get('current_balance')}

        if code == 'redx':
            headers = {'API-ACCESS-TOKEN': f"Bearer {creds['api_key']}", 'Accept': 'application/json'}
            resp = await c.get(f"{creds['base_url']}/pickup/stores", headers=headers)
            resp.raise_for_status()
            return {'ok': True, 'provider': 'redx'}

        return {'ok': True, 'provider': code}
    finally:
        if owns_client:
            await c.aclose()


async def fetch_parcel_info(
    settings: Optional[Dict[str, Any]],
    code: str,
    consignment_id: str,
    client: Optional[httpx.AsyncClient] = None,
    token: Optional[str] = None,
) -> Dict[str, Any]:
    code = (code or '').lower().strip()
    if code not in PROVIDERS:
        raise ValueError(f'unknown courier {code}')
    creds = _creds(settings, code)
    if not creds:
        raise DisabledError('courier not configured')

    owns_client = client is None
    c = client or httpx.AsyncClient(timeout=20.0)
    try:
        payload: Dict[str, Any] = {}
        raw = None

        if code == 'pathao':
            bearer = token or await _issue_pathao_token(c, creds)
            resp = await c.get(
                f"{creds['base_url']}/orders/{consignment_id}/info",
                headers={'Authorization': f"Bearer {bearer}", 'Accept': 'application/json'},
            )
            resp.raise_for_status()
            body = resp.json() if resp.content else {}
            payload = body.get('data') if isinstance(body.get('data'), dict) else body
            raw = payload.get('order_status_slug') or payload.get('order_status') or payload.get('status')
        elif code == 'steadfast':
            resp = await c.get(
                f"{creds['base_url']}/status_by_cid/{consignment_id}",
                headers={'Api-Key': creds['api_key'], 'Secret-Key': creds.get('api_secret', ''), 'Accept': 'application/json'},
            )
            resp.raise_for_status()
            payload = resp.json() if resp.content else {}
            raw = payload.get('delivery_status') or payload.get('status')
        elif code == 'redx':
            resp = await c.get(
                f"{creds['base_url']}/parcel/info/{consignment_id}",
                headers={'API-ACCESS-TOKEN': f"Bearer {creds['api_key']}", 'Accept': 'application/json'},
            )
            resp.raise_for_status()
            body = resp.json() if resp.content else {}
            payload = body.get('parcel') if isinstance(body.get('parcel'), dict) else body
            raw = payload.get('status') or (body.get('status') if isinstance(body, dict) else None)
        else:
            resp = await c.get(
                f"{creds['base_url']}/consignments/{consignment_id}",
                headers={'Authorization': f"Bearer {creds['token']}"},
            )
            resp.raise_for_status()
            payload = resp.json() if resp.content else {}
            raw = payload.get('status') or payload.get('delivery_status') or payload.get('state')

        norm = _map_api_status(code, raw)
        return {'raw': raw, 'status': norm, 'data': payload}
    finally:
        if owns_client:
            await c.aclose()


async def fetch_status(
    settings: Optional[Dict[str, Any]],
    code: str,
    consignment_id: str,
    client: Optional[httpx.AsyncClient] = None,
    token: Optional[str] = None,
):
    info = await fetch_parcel_info(settings, code, consignment_id, client=client, token=token)
    return info.get('status') or info.get('raw')
