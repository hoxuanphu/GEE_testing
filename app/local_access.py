"""Limit the desktop API to local clients and same-origin browser requests."""
from ipaddress import ip_address
import re
from urllib.parse import urlsplit

from starlette.datastructures import Headers
from starlette.responses import JSONResponse


_AUTHORITY = re.compile(r'(localhost|127\.0\.0\.1|\[::1\])(?::([0-9]{1,5}))?', re.IGNORECASE)
_FORWARDED = ('forwarded', 'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto')


def _loopback(peer):
    try:
        address = ip_address(peer[0])
    except (IndexError, TypeError, ValueError):
        return False
    return (getattr(address, 'ipv4_mapped', None) or address).is_loopback


def _local_origin(scheme, authority):
    match = _AUTHORITY.fullmatch(authority)
    if scheme not in ('http', 'https') or not match:
        return None
    host, optional_port = match.groups()
    port = int(optional_port) if optional_port else (443 if scheme == 'https' else 80)
    return (scheme, host.lower(), port) if 1 <= port <= 65535 else None


def _allowed(scope):
    headers = Headers(scope=scope)
    hosts = headers.getlist('host')
    if not _loopback(scope.get('client')) or len(hosts) != 1 or any(h in headers for h in _FORWARDED):
        return False
    origin = _local_origin(scope.get('scheme'), hosts[0])
    if origin is None or headers.getlist('sec-fetch-site') not in ([], ['same-origin'], ['none']):
        return False
    origins = headers.getlist('origin')
    if origins:
        scheme, separator, authority = origins[0].partition('://')
        return len(origins) == 1 and bool(separator) and _local_origin(scheme, authority) == origin
    referers = headers.getlist('referer')
    if not referers:
        return True
    try:
        referer = urlsplit(referers[0])
    except ValueError:
        return False
    return len(referers) == 1 and _local_origin(referer.scheme, referer.netloc) == origin


class LocalAccessMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        path = scope.get('path', '')
        if scope['type'] == 'http' and (path == '/api' or path.startswith('/api/')) and not _allowed(scope):
            response = JSONResponse({'detail': 'Chỉ nhận yêu cầu API từ ứng dụng cục bộ.'}, status_code=403)
            return await response(scope, receive, send)
        return await self.app(scope, receive, send)
