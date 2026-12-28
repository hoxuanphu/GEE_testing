"""Public orbital elements and Sentinel acquisition plans for Tasking."""

from __future__ import annotations

import datetime as dt
import json
import math
import re
import time
from dataclasses import dataclass
from functools import lru_cache
from html.parser import HTMLParser
from threading import Lock
from urllib.parse import urlencode, urlsplit

import requests
from defusedxml import ElementTree
from sgp4 import omm
from sgp4.api import Satrec
from shapely.affinity import translate
from shapely.geometry import MultiPolygon, Polygon, box
from shapely.geometry.base import BaseGeometry

from .ee_session import _load_extra_cas


ESA = "https://sentinels.copernicus.eu"
CELESTRAK = "https://celestrak.org/NORAD/elements/gp.php"
KML = "{http://www.opengis.net/kml/2.2}"
DOWNLOAD_LOCKS = tuple(Lock() for _ in range(16))
MAX_SOURCE_BYTES = 18_000_000
MAX_EPOCH_AGE = dt.timedelta(days=7)


@dataclass(frozen=True)
class Satellite:
    name: str
    norad: int
    mission: str
    proximity_km: int
    provider: str = ""
    celestrak_query: tuple[tuple[str, str], ...] = ()


@dataclass(frozen=True)
class ProviderSpec:
    id: str
    name: str
    sensor: str  # "optical" or "sar"
    subtitle: str
    celestrak_query: tuple[tuple[str, str], ...] | None = None
    name_pattern: str | None = None
    proximity_km: int = 350


PROVIDERS: dict[str, ProviderSpec] = {
    "esa_optical": ProviderSpec("esa_optical", "ESA", "optical", "Sentinel-2"),
    "usgs": ProviderSpec("usgs", "USGS", "optical", "Landsat"),
    "planet": ProviderSpec(
        "planet", "Planet", "optical", "SkySat · Dove",
        celestrak_query=(("GROUP", "PLANET"),),
        name_pattern=r"^(?:SKYSAT|PELICAN|TANAGER|FLOCK|DOVE|SUPERDOVE)\b",
        proximity_km=120,
    ),
    "esa_sar": ProviderSpec("esa_sar", "ESA", "sar", "Sentinel-1"),
    "iceye": ProviderSpec(
        "iceye", "ICEYE", "sar", "ICEYE-X",
        celestrak_query=(("NAME", "ICEYE"),),
        name_pattern=r"^ICEYE\b",
        proximity_km=400,
    ),
    "umbra": ProviderSpec(
        "umbra", "Umbra", "sar", "Umbra SAR",
        celestrak_query=(("NAME", "UMBRA"),),
        name_pattern=r"^UMBRA\b",
        proximity_km=450,
    ),
    "synspective": ProviderSpec(
        "synspective", "Synspective", "sar", "StriX",
        celestrak_query=(("NAME", "STRIX"),),
        name_pattern=r"^STRIX\b",
        proximity_km=400,
    ),
}

DYNAMIC_PROVIDER_IDS = frozenset(pid for pid, spec in PROVIDERS.items() if spec.celestrak_query)
DYNAMIC_SATELLITE_RE = re.compile(r"^(planet|iceye|umbra|synspective):([1-9]\d{0,8})$")
_DEBRIS_RE = re.compile(r"\b(?:DEB|R/B)\b")
_NAT_NUM_RE = re.compile(r"(\d+)")


SATELLITES = {
    "s1c": Satellite("Sentinel-1C", 62261, "sentinel-1", 350, "esa_sar", (("CATNR", "62261"),)),
    "s1d": Satellite("Sentinel-1D", 66315, "sentinel-1", 350, "esa_sar", (("CATNR", "66315"),)),
    "s2a": Satellite("Sentinel-2A", 40697, "sentinel-2", 150, "esa_optical", (("GROUP", "resource"),)),
    "s2b": Satellite("Sentinel-2B", 42063, "sentinel-2", 150, "esa_optical", (("GROUP", "resource"),)),
    "s2c": Satellite("Sentinel-2C", 60989, "sentinel-2", 150, "esa_optical", (("GROUP", "resource"),)),
    "l8": Satellite("Landsat 8", 39084, "landsat", 100, "usgs", (("GROUP", "resource"),)),
    "l9": Satellite("Landsat 9", 49260, "landsat", 100, "usgs", (("GROUP", "resource"),)),
}


@dataclass(frozen=True)
class Acquisition:
    start: dt.datetime
    end: dt.datetime
    footprint: BaseGeometry
    mode: str


@dataclass(frozen=True)
class AcquisitionPlan:
    start: dt.datetime
    end: dt.datetime
    acquisitions: tuple[Acquisition, ...]


def utc(value: str) -> dt.datetime:
    stamp = dt.datetime.fromisoformat(value.strip())
    return stamp.replace(tzinfo=dt.UTC) if stamp.tzinfo is None else stamp.astimezone(dt.UTC)


_HTTP_SESSION: requests.Session | None = None


def _session() -> requests.Session:
    global _HTTP_SESSION
    if _HTTP_SESSION is None:
        _load_extra_cas()
        session = requests.Session()
        session.headers["User-Agent"] = "SatelliteWorkspace/1.0 (Tasking preview)"
        _HTTP_SESSION = session
    return _HTTP_SESSION


@lru_cache(maxsize=24)
def _download(url: str, cache_period: int) -> bytes:
    deadline = time.monotonic() + 38
    last_error: Exception | None = None
    for attempt in range(2):
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise TimeoutError("Hết thời gian tải nguồn Tasking.")
        data = bytearray()
        try:
            with _session().get(url, stream=True, timeout=(min(10, remaining), min(25, remaining))) as response:
                response.raise_for_status()
                for chunk in response.iter_content(chunk_size=65536):
                    if time.monotonic() >= deadline:
                        raise TimeoutError("Hết thời gian tải nguồn Tasking.")
                    if not chunk:
                        continue
                    data.extend(chunk)
                    if len(data) > MAX_SOURCE_BYTES:
                        raise ValueError("Tệp nguồn vượt giới hạn 18 MB.")
                return bytes(data)
        except (requests.RequestException, TimeoutError) as exc:
            last_error = exc
            if attempt == 0 and time.monotonic() + 3 < deadline:
                time.sleep(0.4)
                continue
            raise OSError(str(exc)) from exc
    raise OSError(str(last_error))


def download(url: str) -> bytes:
    with DOWNLOAD_LOCKS[hash(url) % len(DOWNLOAD_LOCKS)]:
        return _download(url, int(time.time() // 7200))


@lru_cache(maxsize=16)
def decode_elements(data: bytes) -> dict[int, dict]:
    rows = json.loads(data)
    if not isinstance(rows, list):
        raise ValueError("CelesTrak không trả danh sách OMM.")
    return {int(row["NORAD_CAT_ID"]): row for row in rows if "NORAD_CAT_ID" in row}


def _natural_sort_key(name: str):
    return [int(part) if part.isdigit() else part for part in _NAT_NUM_RE.split(name.upper())]


def _planet_rank(name: str) -> int:
    upper = name.upper()
    if upper.startswith("SKYSAT"):
        return 0
    if upper.startswith("PELICAN"):
        return 1
    if upper.startswith("TANAGER"):
        return 2
    return 3


def _proximity_for(provider_id: str, name: str) -> int:
    if provider_id == "planet":
        upper = name.upper()
        if upper.startswith(("SKYSAT", "PELICAN")):
            return 250
        if upper.startswith("TANAGER"):
            return 150
        return 80
    return PROVIDERS[provider_id].proximity_km


def _is_fresh_element(fields: dict, now: dt.datetime | None = None) -> bool:
    epoch = fields.get("EPOCH")
    if not epoch:
        return False
    ref = now or dt.datetime.now(dt.UTC)
    try:
        return ref - utc(epoch) <= MAX_EPOCH_AGE
    except ValueError:
        return False


def _celestrak_url(query: tuple[tuple[str, str], ...]) -> str:
    params = dict(query)
    params["FORMAT"] = "JSON"
    return f"{CELESTRAK}?{urlencode(params)}"


def list_provider_satellites(provider_id: str, *, now: dt.datetime | None = None) -> list[dict]:
    """Return available satellites for a provider (static or live CelesTrak OMM)."""
    spec = PROVIDERS.get(provider_id)
    if spec is None:
        raise ValueError(f"Hãng không hợp lệ: {provider_id}")
    if spec.celestrak_query is None:
        return [
            {"id": sid, "name": sat.name, "norad": sat.norad}
            for sid, sat in SATELLITES.items()
            if sat.provider == provider_id
        ]
    data = download(_celestrak_url(spec.celestrak_query))
    elements = decode_elements(data)
    pattern = re.compile(spec.name_pattern, re.IGNORECASE) if spec.name_pattern else None
    ref = now or dt.datetime.now(dt.UTC)
    items = []
    for norad, fields in elements.items():
        name = str(fields.get("OBJECT_NAME") or "").strip()
        if not name or _DEBRIS_RE.search(name):
            continue
        if pattern and not pattern.search(name):
            continue
        if not _is_fresh_element(fields, ref):
            continue
        items.append({"id": f"{provider_id}:{norad}", "name": name, "norad": norad})
    if provider_id == "planet":
        items.sort(key=lambda item: (_planet_rank(item["name"]), _natural_sort_key(item["name"])))
    else:
        items.sort(key=lambda item: _natural_sort_key(item["name"]))
    return items


def resolve_satellite(satellite_id: str) -> Satellite:
    """Resolve either a static catalog ID or a dynamic 'provider:norad' ID."""
    if satellite_id in SATELLITES:
        return SATELLITES[satellite_id]
    match = DYNAMIC_SATELLITE_RE.fullmatch(satellite_id)
    if not match:
        raise ValueError(f"Mã vệ tinh không hợp lệ: {satellite_id}")
    provider_id, norad_text = match.groups()
    norad = int(norad_text)
    spec = PROVIDERS[provider_id]
    name = f"{spec.name} #{norad}"
    try:
        fields = decode_elements(download(_celestrak_url(spec.celestrak_query))).get(norad)
        if fields and fields.get("OBJECT_NAME"):
            name = str(fields["OBJECT_NAME"]).strip()
    except (OSError, ValueError, KeyError, TypeError):
        pass
    return Satellite(
        name=name,
        norad=norad,
        mission=provider_id,
        proximity_km=_proximity_for(provider_id, name),
        provider=provider_id,
        celestrak_query=spec.celestrak_query or (("CATNR", str(norad)),),
    )


def load_orbit(satellite: Satellite) -> Satrec:
    if satellite.celestrak_query:
        query = dict(satellite.celestrak_query)
    else:
        query = {"CATNR": str(satellite.norad)} if satellite.mission == "sentinel-1" else {"GROUP": "resource"}
    data = download(f"{CELESTRAK}?{urlencode({**query, 'FORMAT': 'JSON'})}")
    fields = decode_elements(data)[satellite.norad]
    if not _is_fresh_element(fields):
        raise ValueError("Bộ phần tử quỹ đạo đã quá 7 ngày.")
    sat = Satrec()
    omm.initialize(sat, fields)
    return sat


class PlanLinks(HTMLParser):
    def __init__(self, satellite_id: str):
        super().__init__()
        self.prefix = f"/documents/d/sentinel/{satellite_id}_mp_"
        self.paths = []

    def handle_starttag(self, tag, attrs):
        if tag == "a":
            path = urlsplit(dict(attrs).get("href") or "").path.lower()
            if path.startswith(self.prefix) and re.fullmatch(r"/documents/d/sentinel/[a-z0-9_]+", path):
                self.paths.append(path)


def _footprint(coordinates: str) -> BaseGeometry | None:
    points = []
    for token in coordinates.split():
        lon, lat = map(float, token.split(",")[:2])
        if not (-180 <= lon <= 180 and -90 <= lat <= 90):
            return None
        if points:
            lon += 360 * round((points[-1][0] - lon) / 360)
        points.append((lon, lat))
    if len(points) < 4 or points[0] != points[-1]:
        return None
    polygon = Polygon(points)
    if not polygon.is_valid or polygon.is_empty:
        return None
    west, _, east, _ = polygon.bounds
    if -180 <= west and east <= 180:
        return polygon
    pieces = []
    for world in range(math.floor((west + 180) / 360), math.floor((east + 180) / 360) + 1):
        piece = polygon.intersection(box(world * 360 - 180, -90, world * 360 + 180, 90))
        if piece.geom_type == "Polygon" and not piece.is_empty:
            pieces.append(translate(piece, xoff=-360 * world))
        elif piece.geom_type == "MultiPolygon":
            pieces.extend(translate(part, xoff=-360 * world) for part in piece.geoms)
    return MultiPolygon(pieces) if pieces else None


@lru_cache(maxsize=12)
def parse_acquisitions(data: bytes) -> tuple[Acquisition, ...]:
    root = ElementTree.fromstring(data)
    rows = []
    for placemark in root.iter(KML + "Placemark"):
        span = placemark.find(KML + "TimeSpan")
        coords = placemark.findtext(f".//{KML}LinearRing/{KML}coordinates")
        if span is None or not coords:
            continue
        try:
            start = utc(span.findtext(KML + "begin", ""))
            end = utc(span.findtext(KML + "end", ""))
            footprint = _footprint(coords)
        except ValueError:
            continue
        if start >= end or footprint is None:
            continue
        mode = next((field.findtext(KML + "value", "") for field in placemark.iter(KML + "Data")
                     if "mode" in field.get("name", "").lower()), "")
        rows.append(Acquisition(start, end, footprint, mode))
    return tuple(rows)


def load_plan(satellite_id: str, satellite: Satellite, start: dt.datetime,
              end: dt.datetime) -> AcquisitionPlan | None:
    index = download(f"{ESA}/copernicus/{satellite.mission}/acquisition-plans")
    links = PlanLinks(satellite_id)
    links.feed(index.decode("utf-8"))
    for path in links.paths:
        dates = re.findall(r"\d{8}t\d{6}", path)
        if len(dates) != 2:
            continue
        first, last = (dt.datetime.strptime(value, "%Y%m%dt%H%M%S").replace(tzinfo=dt.UTC)
                       for value in dates)
        if first < end and last > start:
            entries = parse_acquisitions(download(f"{ESA}{path}?download=true"))
            if not entries:
                raise ValueError("Tệp KML không chứa vùng chụp có thời gian.")
            return AcquisitionPlan(first, last, entries)
    return None
