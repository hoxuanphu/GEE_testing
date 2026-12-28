"""Per-km² tasking pricing via live provider APIs (SkyFi, Planet, ICEYE, Umbra) with reference fallback."""

from __future__ import annotations

import logging
import math
import os
import time
from dataclasses import dataclass
from typing import Any

import requests
from shapely.geometry import shape
from shapely.geometry.base import BaseGeometry

from .ee_session import _load_dotenv, _load_extra_cas
from .provider_credentials import active_credentials


logger = logging.getLogger(__name__)

_SKYFI_PRICING_URL = "https://app.skyfi.com/platform-api/pricing"
_PLANET_PRICING_URL = "https://api.planet.com/tasking/v2/pricing/"
_ICEYE_TOKEN_URL = "https://auth.iceye.com/oauth2/token"
_ICEYE_PRICE_URL = "https://platform.iceye.com/api/tasking/v2/price"
_UMBRA_FEASIBILITY_URL = "https://api.canopy.umbra.space/tasking/feasibilities"

_HTTP_SESSION: requests.Session | None = None
_ICEYE_TOKEN: dict[str, Any] = {"token": None, "expires_at": 0.0}


@dataclass(frozen=True)
class ModeTariff:
    provider_id: str
    mode_id: str
    sensor: str
    label: str
    resolution_label: str
    price_per_km2: float
    min_area_km2: float
    max_area_km2: float | None
    is_open_data: bool = False
    is_default: bool = False
    skyfi_provider: str | None = None
    skyfi_product: str | None = None
    skyfi_resolution: str | None = None
    iceye_mode: str | None = None
    umbra_res_m: float | None = None
    planet_product: str | None = None


MODE_TARIFFS: dict[str, dict[str, ModeTariff]] = {
    "esa_optical": {
        "ms_10m": ModeTariff(
            "esa_optical", "ms_10m", "optical",
            "Đa phổ · 10 m", "10 m · Đa phổ (Copernicus)",
            0.0, 0.0, None, is_open_data=True, is_default=True,
        ),
    },
    "usgs": {
        "oli_30m": ModeTariff(
            "usgs", "oli_30m", "optical",
            "Đa phổ / Nhiệt · 30 m", "30 m · Đa phổ / Nhiệt",
            0.0, 0.0, None, is_open_data=True, is_default=True,
        ),
    },
    "planet": {
        "skysat_50cm": ModeTariff(
            "planet", "skysat_50cm", "optical",
            "SkySat · 50 cm", "50 cm class · SkySat",
            12.0, 25.0, 500.0, is_default=True,
            skyfi_provider="PLANET", skyfi_product="DAY", skyfi_resolution="HIGH",
            planet_product="skysat",
        ),
        "planetscope_3m": ModeTariff(
            "planet", "planetscope_3m", "optical",
            "PlanetScope · 3 m", "3 m class · SuperDove",
            2.5, 25.0, 1000.0,
            skyfi_provider="PLANET", skyfi_product="DAY", skyfi_resolution="MEDIUM",
            planet_product="planetscope",
        ),
    },
    "esa_sar": {
        "iw_10m": ModeTariff(
            "esa_sar", "iw_10m", "sar",
            "IW · 10 m", "10 m · C-band IW (Copernicus)",
            0.0, 0.0, None, is_open_data=True, is_default=True,
        ),
        "ew_40m": ModeTariff(
            "esa_sar", "ew_40m", "sar",
            "EW · 40 m", "40 m · C-band EW (Copernicus)",
            0.0, 0.0, None, is_open_data=True,
        ),
    },
    "iceye": {
        "spot_fine_25cm": ModeTariff(
            "iceye", "spot_fine_25cm", "sar",
            "Spot Fine · 25 cm", "25 cm class · Spot Fine X-band",
            40.0, 25.0, 100.0,
            skyfi_provider="ICEYE", skyfi_product="SAR", skyfi_resolution="SUPER HIGH",
            iceye_mode="SPOTLIGHT_EXTENDED_DWELL",
        ),
        "spot_50cm": ModeTariff(
            "iceye", "spot_50cm", "sar",
            "Spot · 50 cm", "50 cm class · Spot X-band",
            25.0, 25.0, 1000.0, is_default=True,
            skyfi_provider="ICEYE", skyfi_product="SAR", skyfi_resolution="VERY HIGH",
            iceye_mode="SPOTLIGHT_EXTENDED_AREA",
        ),
        "strip_3m": ModeTariff(
            "iceye", "strip_3m", "sar",
            "Strip · 3 m", "3 m class · Stripmap X-band",
            14.0, 25.0, 1000.0,
            skyfi_provider="ICEYE", skyfi_product="SAR", skyfi_resolution="HIGH",
            iceye_mode="STRIP",
        ),
        "scan_15m": ModeTariff(
            "iceye", "scan_15m", "sar",
            "Scan · 15 m", "15 m class · ScanSAR X-band",
            8.0, 100.0, 2500.0,
            skyfi_provider="ICEYE", skyfi_product="SAR", skyfi_resolution="MEDIUM",
            iceye_mode="SCAN",
        ),
    },
    "umbra": {
        "spot_25cm": ModeTariff(
            "umbra", "spot_25cm", "sar",
            "Spotlight · 25 cm", "25 cm class · Umbra Spotlight",
            45.0, 25.0, 100.0,
            skyfi_provider="UMBRA", skyfi_product="SAR", skyfi_resolution="SUPER HIGH",
            umbra_res_m=0.25,
        ),
        "spot_50cm": ModeTariff(
            "umbra", "spot_50cm", "sar",
            "Spotlight · 50 cm", "50 cm class · Umbra Spotlight",
            32.0, 25.0, 100.0,
            skyfi_provider="UMBRA", skyfi_product="SAR", skyfi_resolution="VERY HIGH",
            umbra_res_m=0.5,
        ),
        "spot_1m": ModeTariff(
            "umbra", "spot_1m", "sar",
            "Spotlight · 1 m", "1 m class · Umbra Spotlight",
            27.0, 25.0, 100.0, is_default=True,
            skyfi_provider="UMBRA", skyfi_product="SAR", skyfi_resolution="HIGH",
            umbra_res_m=1.0,
        ),
    },
    "synspective": {
        "sliding_spot_1m": ModeTariff(
            "synspective", "sliding_spot_1m", "sar",
            "Sliding Spot · 1 m", "1 m class · StriX Sliding Spotlight",
            24.0, 25.0, 500.0,
            skyfi_provider="SYNSPECTIVE", skyfi_product="SAR", skyfi_resolution="VERY HIGH",
        ),
        "stripmap_3m": ModeTariff(
            "synspective", "stripmap_3m", "sar",
            "Stripmap · 3 m", "3 m class · StriX Stripmap",
            16.0, 25.0, 1000.0, is_default=True,
            skyfi_provider="SYNSPECTIVE", skyfi_product="SAR", skyfi_resolution="HIGH",
        ),
    },
}

# Backwards-compatible default tariff map keyed by provider_id.
REFERENCE_TARIFFS: dict[str, ModeTariff] = {
    pid: next(t for t in modes.values() if t.is_default)
    for pid, modes in MODE_TARIFFS.items()
}


# Provider-specific supported SAR polarizations (first item is the default).
SAR_POLARIZATIONS: dict[str, tuple[str, ...]] = {
    "esa_sar": ("VV+VH", "HH+HV", "VV", "HH"),
    "iceye": ("VV", "HH"),
    "umbra": ("VV", "HH"),
    "synspective": ("VV", "HH"),
}

# Provider-specific supported SAR look directions (first item is the default).
SAR_LOOK_DIRECTIONS: dict[str, tuple[str, ...]] = {
    "esa_sar": ("right",),
    "iceye": ("any", "right", "left"),
    "umbra": ("any", "right", "left"),
    "synspective": ("any", "right", "left"),
}


def resolve_polarization(provider_id: str, polarization: str | None = None) -> str | None:
    supported = SAR_POLARIZATIONS.get(provider_id)
    if not supported:
        if polarization:
            raise ValueError(f"Hãng quang học {provider_id} không dùng phân cực SAR.")
        return None
    if polarization is None:
        return supported[0]
    cleaned = polarization.strip().upper()
    if cleaned not in supported:
        raise ValueError(
            f"Phân cực '{polarization}' không được hỗ trợ cho {provider_id} (hỗ trợ: {', '.join(supported)})."
        )
    return cleaned


def resolve_look_direction(provider_id: str, look_direction: str | None = None) -> str | None:
    supported = SAR_LOOK_DIRECTIONS.get(provider_id)
    if not supported:
        if look_direction:
            raise ValueError(f"Hãng quang học {provider_id} không dùng hướng nhìn trái/phải SAR.")
        return None
    if look_direction is None:
        return supported[0]
    cleaned = look_direction.strip().lower()
    if cleaned not in supported:
        raise ValueError(
            f"Hướng nhìn '{look_direction}' không được hỗ trợ cho {provider_id} (hỗ trợ: {', '.join(supported)})."
        )
    return cleaned


def resolve_mode_tariff(provider_id: str, mode_id: str | None = None) -> ModeTariff:
    provider_modes = MODE_TARIFFS.get(provider_id)
    if not provider_modes:
        raise ValueError(f"Hãng không hợp lệ: {provider_id}")
    if mode_id is None:
        return REFERENCE_TARIFFS[provider_id]
    tariff = provider_modes.get(mode_id)
    if tariff is None:
        raise ValueError(f"Chế độ chụp / độ phân giải '{mode_id}' không hợp lệ cho hãng {provider_id}.")
    return tariff


def _session() -> requests.Session:
    global _HTTP_SESSION
    if _HTTP_SESSION is None:
        _load_extra_cas()
        session = requests.Session()
        session.headers["User-Agent"] = "SatelliteWorkspace/1.0 (Tasking pricing)"
        _HTTP_SESSION = session
    return _HTTP_SESSION


def _ring_area_m2(coords) -> float:
    """Spherical excess area on WGS84 mean radius (exact within ~0.3% globally)."""
    if len(coords) < 4:
        return 0.0
    radius = 6_371_008.8
    total = 0.0
    for i in range(len(coords) - 1):
        lon1, lat1 = math.radians(coords[i][0]), math.radians(coords[i][1])
        lon2, lat2 = math.radians(coords[i + 1][0]), math.radians(coords[i + 1][1])
        total += (lon2 - lon1) * (2.0 + math.sin(lat1) + math.sin(lat2))
    return abs(total * radius * radius / 2.0)


def geodesic_area_km2(geom: BaseGeometry | dict | None) -> float | None:
    """Compute geodesic surface area in km² for a WGS84 Polygon or MultiPolygon."""
    if geom is None:
        return None
    poly = shape(geom) if isinstance(geom, dict) else geom
    if poly.is_empty:
        return 0.0
    try:
        from pyproj import Geod  # noqa: PLC0415

        geod = Geod(ellps="WGS84")
        area_m2, _ = geod.geometry_area_perimeter(poly)
        return round(abs(float(area_m2)) / 1e6, 4)
    except Exception:
        pass
    polygons = [poly] if poly.geom_type == "Polygon" else list(getattr(poly, "geoms", ()))
    area_m2 = 0.0
    for item in polygons:
        if item.geom_type != "Polygon":
            continue
        area_m2 += _ring_area_m2(list(item.exterior.coords))
        for hole in item.interiors:
            area_m2 -= _ring_area_m2(list(hole.coords))
    return round(max(0.0, area_m2) / 1e6, 4)


def _credential(provider: str, field: str, env_var: str) -> str:
    _load_dotenv()
    saved = active_credentials(provider)
    if saved and saved.get(field):
        return str(saved[field]).strip()
    return os.getenv(env_var, "").strip()


def configured_pricing_apis() -> list[str]:
    """Return commercial tasking pricing APIs that have credentials configured locally."""
    available = []
    if _credential("skyfi", "api_key", "SKYFI_API_KEY"):
        available.append("skyfi")
    if _credential("planet", "api_key", "PLANET_API_KEY"):
        available.append("planet")
    if (_credential("iceye", "client_id", "ICEYE_CLIENT_ID")
            and _credential("iceye", "client_secret", "ICEYE_CLIENT_SECRET")):
        available.append("iceye")
    if _credential("umbra", "api_token", "UMBRA_API_TOKEN"):
        available.append("umbra")
    return available


def _make_quote(
    tariff: ModeTariff,
    area_km2: float | None,
    *,
    polarization: str | None = None,
    look_direction: str | None = None,
    price_per_km2: float | None = None,
    min_area_km2: float | None = None,
    max_area_km2: float | None = None,
    total_usd: float | None = None,
    pricing_source: str = "reference",
    is_live: bool = False,
    source_label: str = "Bảng giá tham chiếu",
    warning: str | None = None,
) -> dict[str, Any]:
    rate = tariff.price_per_km2 if price_per_km2 is None else float(price_per_km2)
    min_a = tariff.min_area_km2 if min_area_km2 is None else float(min_area_km2)
    max_a = tariff.max_area_km2 if max_area_km2 is None else max_area_km2
    base = {
        "provider_id": tariff.provider_id,
        "mode_id": tariff.mode_id,
        "mode_label": tariff.label,
        "resolution_label": tariff.resolution_label,
        "polarization": polarization,
        "look_direction": look_direction,
        "currency": "USD",
    }
    if tariff.is_open_data:
        billable = area_km2 if area_km2 is not None else 0.0
        return {
            **base,
            "price_per_km2": 0.0,
            "billable_area_km2": round(billable, 2),
            "min_area_km2": 0.0,
            "max_area_km2": None,
            "total_usd": 0.0,
            "pricing_source": "open_data",
            "is_live": True,
            "source_label": "Dữ liệu mở (Miễn phí)",
            "warning": None,
        }
    billable = max(area_km2 or 0.0, min_a) if min_a > 0 else (area_km2 or 0.0)
    computed_total = total_usd if total_usd is not None else round(rate * billable, 2)
    effective_rate = rate if rate > 0 else (round(computed_total / billable, 2) if billable > 0 else 0.0)
    return {
        **base,
        "price_per_km2": round(effective_rate, 2),
        "billable_area_km2": round(billable, 2),
        "min_area_km2": round(min_a, 2),
        "max_area_km2": round(float(max_a), 2) if max_a is not None else None,
        "total_usd": round(float(computed_total), 2),
        "pricing_source": pricing_source,
        "is_live": is_live,
        "source_label": source_label,
        "warning": warning,
    }


def _extract_skyfi_rates(
    payload: dict,
    tariffs_by_provider: dict[str, ModeTariff] | None = None,
) -> dict[str, dict[str, float | None]]:
    """Extract per-provider tasking rate cards from a SkyFi /pricing JSON payload."""
    targets = tariffs_by_provider or REFERENCE_TARIFFS
    found: dict[str, dict[str, float | None]] = {}
    matched_exact: set[str] = set()
    product_types = payload.get("productTypes") if isinstance(payload, dict) else None
    if not isinstance(product_types, dict):
        return found

    for product_key, product_body in product_types.items():
        resolutions = product_body.get("resolutions") if isinstance(product_body, dict) else None
        if not isinstance(resolutions, dict):
            continue
        for res_key, res_body in resolutions.items():
            pricing_tiers = res_body.get("pricing") if isinstance(res_body, dict) else None
            if not isinstance(pricing_tiers, dict):
                continue
            tasking_block = pricing_tiers.get("tasking") or pricing_tiers.get("TASKING")
            if not isinstance(tasking_block, dict):
                continue
            providers = tasking_block.get("providers") or {}
            if isinstance(providers, dict):
                entries = list(providers.items())
            elif isinstance(providers, list):
                entries = [(item.get("provider") or item.get("name"), item) for item in providers if isinstance(item, dict)]
            else:
                entries = []
            for prov_name, entry in entries:
                if not prov_name or not isinstance(entry, dict):
                    continue
                rate = entry.get("priceForOneSquareKm")
                if rate is None:
                    rate = entry.get("price_per_sqkm")
                if rate is None:
                    continue
                upper = str(prov_name).upper()
                res_upper = str(res_key).upper()
                for pid, tariff in targets.items():
                    if tariff.skyfi_provider != upper:
                        continue
                    if tariff.skyfi_product and tariff.skyfi_product != str(product_key).upper():
                        continue
                    is_preferred = bool(tariff.skyfi_resolution and tariff.skyfi_resolution == res_upper)
                    if pid in matched_exact and not is_preferred:
                        continue
                    if pid not in found or is_preferred:
                        found[pid] = {
                            "price_per_km2": float(rate),
                            "min_area_km2": float(entry["minSqKm"]) if entry.get("minSqKm") is not None else tariff.min_area_km2,
                            "max_area_km2": float(entry["maxSqKm"]) if entry.get("maxSqKm") is not None else tariff.max_area_km2,
                        }
                        if is_preferred:
                            matched_exact.add(pid)
    return found


def _fetch_skyfi_pricing(
    roi_wkt: str | None,
    tariffs_by_provider: dict[str, ModeTariff] | None = None,
) -> dict[str, dict[str, float | None]]:
    api_key = _credential("skyfi", "api_key", "SKYFI_API_KEY")
    if not api_key:
        return {}
    body = {"aoi": roi_wkt} if roi_wkt else {}
    response = _session().post(
        _SKYFI_PRICING_URL,
        json=body,
        headers={"X-Skyfi-Api-Key": api_key, "Accept": "application/json"},
        timeout=(6, 12),
    )
    response.raise_for_status()
    return _extract_skyfi_rates(response.json(), tariffs_by_provider)


def _fetch_planet_quote(
    roi_geojson: dict | None,
    area_km2: float | None,
    tariff: ModeTariff | None = None,
) -> dict[str, float | None] | None:
    api_key = _credential("planet", "api_key", "PLANET_API_KEY")
    if not api_key or not roi_geojson:
        return None
    active = tariff or REFERENCE_TARIFFS["planet"]
    plan_id = _credential("planet", "plan_id", "PLANET_TASKING_PLAN_ID")
    payload: dict[str, Any] = {"geometry": roi_geojson}
    if active.planet_product:
        payload["product"] = active.planet_product
    if plan_id:
        payload["pl_number"] = plan_id
    response = _session().post(
        _PLANET_PRICING_URL,
        json=payload,
        headers={"Authorization": f"api-key {api_key}", "Accept": "application/json"},
        timeout=(6, 12),
    )
    response.raise_for_status()
    data = response.json()
    total = data.get("total_price") or data.get("price") or data.get("cost")
    per_km2 = data.get("price_per_sqkm") or data.get("unit_price")
    if total is None and per_km2 is None:
        return None
    billable = max(area_km2 or 0.0, active.min_area_km2)
    return {
        "price_per_km2": float(per_km2) if per_km2 is not None else round(float(total) / max(billable, 1e-6), 2),
        "total_usd": float(total) if total is not None else None,
        "min_area_km2": float(data["min_area_sqkm"]) if data.get("min_area_sqkm") is not None else None,
        "max_area_km2": float(data["max_area_sqkm"]) if data.get("max_area_sqkm") is not None else None,
    }


def _iceye_access_token() -> str | None:
    client_id = _credential("iceye", "client_id", "ICEYE_CLIENT_ID")
    client_secret = _credential("iceye", "client_secret", "ICEYE_CLIENT_SECRET")
    if not client_id or not client_secret:
        return None
    now = time.monotonic()
    if _ICEYE_TOKEN["token"] and now < _ICEYE_TOKEN["expires_at"] - 30:
        return _ICEYE_TOKEN["token"]
    resp = _session().post(
        _ICEYE_TOKEN_URL,
        data={"grant_type": "client_credentials"},
        auth=(client_id, client_secret),
        timeout=(6, 12),
    )
    resp.raise_for_status()
    data = resp.json()
    token = data.get("access_token")
    if not token:
        raise ValueError("ICEYE OAuth không trả access_token.")
    _ICEYE_TOKEN["token"] = token
    _ICEYE_TOKEN["expires_at"] = now + float(data.get("expires_in", 300))
    return token


def _fetch_iceye_quote(
    roi_geojson: dict | None,
    area_km2: float | None,
    tariff: ModeTariff | None = None,
    look_direction: str | None = None,
) -> dict[str, float | None] | None:
    token = _iceye_access_token()
    if not token or not roi_geojson:
        return None
    active = tariff or REFERENCE_TARIFFS["iceye"]
    center = shape(roi_geojson).representative_point()
    body: dict[str, Any] = {
        "point": {"lat": center.y, "lon": center.x},
        "imagingMode": active.iceye_mode or "SPOTLIGHT_EXTENDED_AREA",
    }
    if look_direction in ("left", "right"):
        body["lookSide"] = look_direction.upper()
    response = _session().post(
        _ICEYE_PRICE_URL,
        json=body,
        headers={"Authorization": f"Bearer {token}", "Accept": "application/json"},
        timeout=(6, 12),
    )
    response.raise_for_status()
    data = response.json()
    amount = data.get("amount") or data.get("price") or (data.get("total") or {}).get("amount")
    if amount is None:
        return None
    total_usd = float(amount) / 100.0 if data.get("currency") == "USD" and float(amount) > 10_000 else float(amount)
    billable = max(area_km2 or 0.0, active.min_area_km2)
    return {
        "price_per_km2": round(total_usd / max(billable, 1e-6), 2),
        "total_usd": round(total_usd, 2),
    }


def _fetch_umbra_quote(
    roi_geojson: dict | None,
    area_km2: float | None,
    tariff: ModeTariff | None = None,
    polarization: str | None = None,
    look_direction: str | None = None,
) -> dict[str, float | None] | None:
    token = _credential("umbra", "api_token", "UMBRA_API_TOKEN")
    if not token or not roi_geojson:
        return None
    active = tariff or REFERENCE_TARIFFS["umbra"]
    center = shape(roi_geojson).representative_point()
    constraints: dict[str, Any] = {
        "geometry": {"type": "Point", "coordinates": [center.x, center.y]},
        "rangeResolutionMinMeters": active.umbra_res_m or 1.0,
        "multilookFactor": 1,
        "polarization": polarization or "VV",
    }
    if look_direction in ("left", "right"):
        constraints["lookDirection"] = look_direction.upper()
    response = _session().post(
        _UMBRA_FEASIBILITY_URL,
        json={
            "imagingMode": "SPOTLIGHT",
            "spotlightConstraints": constraints,
        },
        headers={"Authorization": f"Bearer {token}", "Accept": "application/json"},
        timeout=(6, 12),
    )
    response.raise_for_status()
    data = response.json()
    price = data.get("estimatedPriceUsd") or data.get("price") or data.get("totalPrice")
    if price is None:
        return None
    total_usd = float(price)
    billable = max(area_km2 or 0.0, active.min_area_km2)
    return {
        "price_per_km2": round(total_usd / max(billable, 1e-6), 2),
        "total_usd": round(total_usd, 2),
    }


def quote_tasking(
    sensor: str,
    *,
    roi: dict | None = None,
    area_km2: float | None = None,
    modes: dict[str, str] | None = None,
    polarizations: dict[str, str] | None = None,
    look_directions: dict[str, str] | None = None,
) -> dict[str, Any]:
    """Return per-km² and total pricing quotes for all providers of the requested sensor."""
    if sensor not in ("optical", "sar"):
        raise ValueError("sensor phải là 'optical' hoặc 'sar'.")
    requested_modes = modes or {}
    for pid, mid in requested_modes.items():
        resolve_mode_tariff(pid, mid)
    requested_pols = polarizations or {}
    for pid, pol in requested_pols.items():
        resolve_polarization(pid, pol)
    requested_looks = look_directions or {}
    for pid, look in requested_looks.items():
        resolve_look_direction(pid, look)

    tariffs: dict[str, ModeTariff] = {}
    resolved_pols: dict[str, str | None] = {}
    resolved_looks: dict[str, str | None] = {}
    for pid, default_tariff in REFERENCE_TARIFFS.items():
        if default_tariff.sensor != sensor:
            continue
        tariffs[pid] = resolve_mode_tariff(pid, requested_modes.get(pid))
        resolved_pols[pid] = resolve_polarization(pid, requested_pols.get(pid)) if sensor == "sar" else None
        resolved_looks[pid] = resolve_look_direction(pid, requested_looks.get(pid)) if sensor == "sar" else None

    geom = shape(roi) if roi is not None else None
    computed_area = geodesic_area_km2(geom) if geom is not None else (round(float(area_km2), 4) if area_km2 is not None else None)
    roi_wkt = geom.wkt if geom is not None else None
    configured = configured_pricing_apis()

    skyfi_rates: dict[str, dict[str, float | None]] = {}
    skyfi_error: str | None = None
    if "skyfi" in configured:
        try:
            skyfi_rates = _fetch_skyfi_pricing(roi_wkt, tariffs)
        except Exception as exc:
            logger.warning("SkyFi pricing API failed: %s", type(exc).__name__)
            skyfi_error = "Không kết nối được SkyFi Pricing API; đang hiển thị bảng giá tham chiếu."

    quotes: dict[str, dict[str, Any]] = {}
    for pid, tariff in tariffs.items():
        pol = resolved_pols.get(pid)
        look = resolved_looks.get(pid)
        if tariff.is_open_data:
            quotes[pid] = _make_quote(tariff, computed_area, polarization=pol, look_direction=look)
            continue

        direct_quote = None
        direct_label = None
        direct_source = None
        warning = skyfi_error

        # Prefer direct provider API if its own API key is configured.
        try:
            if pid == "planet" and "planet" in configured:
                direct_quote = _fetch_planet_quote(roi, computed_area, tariff)
                direct_source, direct_label = "planet_api", "Planet Tasking API"
            elif pid == "iceye" and "iceye" in configured:
                direct_quote = _fetch_iceye_quote(roi, computed_area, tariff, look_direction=look)
                direct_source, direct_label = "iceye_api", "ICEYE API"
            elif pid == "umbra" and "umbra" in configured:
                direct_quote = _fetch_umbra_quote(roi, computed_area, tariff, polarization=pol, look_direction=look)
                direct_source, direct_label = "umbra_api", "Umbra Canopy API"
        except Exception as exc:
            logger.warning("Direct pricing API failed for %s: %s", pid, type(exc).__name__)
            warning = f"API báo giá {pid.upper()} tạm lỗi; đang dùng giá tham chiếu."

        if direct_quote:
            quotes[pid] = _make_quote(
                tariff, computed_area,
                polarization=pol,
                look_direction=look,
                price_per_km2=direct_quote.get("price_per_km2"),
                min_area_km2=direct_quote.get("min_area_km2"),
                max_area_km2=direct_quote.get("max_area_km2"),
                total_usd=direct_quote.get("total_usd"),
                pricing_source=direct_source,
                is_live=True,
                source_label=direct_label,
            )
            continue

        # Fallback 2: SkyFi multi-provider live pricing API.
        if pid in skyfi_rates:
            sf = skyfi_rates[pid]
            quotes[pid] = _make_quote(
                tariff, computed_area,
                polarization=pol,
                look_direction=look,
                price_per_km2=sf.get("price_per_km2"),
                min_area_km2=sf.get("min_area_km2"),
                max_area_km2=sf.get("max_area_km2"),
                pricing_source="skyfi_api",
                is_live=True,
                source_label="SkyFi Pricing API",
            )
            continue

        # Fallback 3: Transparent per-km² reference tariff.
        quotes[pid] = _make_quote(
            tariff, computed_area,
            polarization=pol,
            look_direction=look,
            pricing_source="reference",
            is_live=False,
            source_label="Giá tham chiếu theo km²",
            warning=warning,
        )

    return {
        "sensor": sensor,
        "area_km2": computed_area,
        "configured_apis": configured,
        "quotes": quotes,
    }
